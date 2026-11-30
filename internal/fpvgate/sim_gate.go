package fpvgate

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"slaprf/internal/domain"
)

const (
	SimGateLinkTimeoutUs    int64 = 15_000_000 // 15 s `/api/rh/clock` keepalive matching FPVGate `rhLinkCurrent`
	SimGateExitHoldWindowUs int64 = 300_000    // 300 ms below ExitAt hold before finalizing peak pass
)

// SimSSEFrame captures a discrete SSE message emitted by SimGate for deterministic simulator stepping.
type SimSSEFrame struct {
	Event string
	Data  string
}

// SimGateConfig configures a virtual FPVGate S3 timing unit (`FPVGateC5MKAIO` or `SeeedXIAOESP32S3` RX5808).
type SimGateConfig struct {
	FirmwareVersion string
	Board           string
	Radio           int    // 2 = 8-pilot ESP32-C5 (`rawMax=1023`), 1 = 1-pilot RX5808 (`rssiMax=255`)
	BootOffsetUs    int64  // Added to `NowUs()` to simulate independent gate boot clock (`esp_timer_get_time()`)
	NowUs           func() uint64
}

type simNodeState struct {
	Frequency      uint16
	Enter          uint8
	Exit           uint8
	Name           string
	CurRaw         uint16 // 0..1023
	PeakRaw        uint16 // Peak since last `rhRssi` emit
	FirstUs        int64
	LastUs         int64
	Inside         bool
	PassActive     bool
	PassPeakRaw    uint16
	PassPeakUs     int64
	BelowExitSince int64
}

type sseSubscriber struct {
	ch chan string
}

// SimGate emulates an FPVGate S3 timer's `/api/rh/*` and `/timer/*` HTTP + SSE server in memory
// (usable both via `RoundTripper()` in WASM/unit tests and as an `http.Handler` on TCP).
type SimGate struct {
	mu              sync.Mutex
	nowUsFn         func() uint64
	bootOffsetUs    int64
	firmwareVersion string
	board           string
	radio           int
	nodeCount       int
	minMHz          uint16
	maxMHz          uint16
	rawMax          int
	lastClockPollUs int64
	hasClockPoll    bool

	nodes          [domain.MaxPilotSlots]simNodeState
	mirrorRunning  bool
	mirroredStarts uint64
	mirroredStops  uint64
	mirroredClears uint64

	pendingFrames []SimSSEFrame
	subs          map[*sseSubscriber]struct{}
}

var defaultSimRaceband = [domain.MaxPilotSlots]uint16{
	5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917,
}

// NewSimGate creates an in-memory FPVGate S3 hardware emulator.
func NewSimGate(cfg SimGateConfig) *SimGate {
	fw := strings.TrimSpace(cfg.FirmwareVersion)
	if fw == "" {
		fw = "1.9.0-Multi-Alpha-6"
	}
	board := strings.TrimSpace(cfg.Board)
	if board == "" {
		board = "FPVGateC5MKAIO"
	}
	radio := cfg.Radio
	if radio == 0 {
		radio = FPVGateRadioC5
	}
	nc := 1
	minMHz := uint16(DefaultRX5808MinMHz)
	maxMHz := uint16(DefaultRX5808MaxMHz)
	rawMax := 0
	if radio == FPVGateRadioC5 {
		nc = domain.MaxPilotSlots
		minMHz = DefaultC5MinMHz
		maxMHz = DefaultC5MaxMHz
		rawMax = 1023
	}
	g := &SimGate{
		nowUsFn:         cfg.NowUs,
		bootOffsetUs:    cfg.BootOffsetUs,
		firmwareVersion: fw,
		board:           board,
		radio:           radio,
		nodeCount:       nc,
		minMHz:          minMHz,
		maxMHz:          maxMHz,
		rawMax:          rawMax,
		subs:            make(map[*sseSubscriber]struct{}),
	}
	nowGate := g.gateNowUsLocked()
	for i := 0; i < domain.MaxPilotSlots; i++ {
		g.nodes[i] = simNodeState{
			Frequency: defaultSimRaceband[i],
			Enter:     120,
			Exit:      92,
			Name:      fmt.Sprintf("Pilot %d", i+1),
			FirstUs:   nowGate,
			LastUs:    nowGate,
		}
	}
	return g
}

func (g *SimGate) gateNowUsLocked() int64 {
	var host uint64
	if g.nowUsFn != nil {
		host = g.nowUsFn()
	} else {
		host = uint64(time.Now().UnixMicro())
	}
	v := int64(host) + g.bootOffsetUs
	if v < 1000 {
		v = 1000
	}
	return v
}

func (g *SimGate) isLinkedLocked(nowGateUs int64) bool {
	if !g.hasClockPoll {
		return false
	}
	age := nowGateUs - g.lastClockPollUs
	return age >= 0 && age < SimGateLinkTimeoutUs
}

// SimulateReboot jumps the gate's internal `esp_timer_get_time()` clock back near zero to test reboot recovery.
func (g *SimGate) SimulateReboot(newGateUptimeUs int64) {
	g.mu.Lock()
	var host uint64
	if g.nowUsFn != nil {
		host = g.nowUsFn()
	} else {
		host = uint64(time.Now().UnixMicro())
	}
	g.bootOffsetUs = newGateUptimeUs - int64(host)
	nowGate := g.gateNowUsLocked()
	for i := range g.nodes {
		g.nodes[i].FirstUs = nowGate
		g.nodes[i].LastUs = nowGate
	}
	g.mu.Unlock()
}

// MirroredStats returns counts of `/timer/{start,stop,clearLaps}` calls received by the simulated gate.
func (g *SimGate) MirroredStats() (running bool, starts, stops, clears uint64) {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.mirrorRunning, g.mirroredStarts, g.mirroredStops, g.mirroredClears
}

// CloseSubscribers disconnects all active SSE streams (simulating a Wi-Fi drop or power-off).
func (g *SimGate) CloseSubscribers() {
	g.mu.Lock()
	subs := make([]*sseSubscriber, 0, len(g.subs))
	for s := range g.subs {
		subs = append(subs, s)
		delete(g.subs, s)
	}
	g.mu.Unlock()
	for _, s := range subs {
		close(s.ch)
	}
}

// NodeStates returns the simulated gate's stored `(frequency, enter, exit)` tuples.
func (g *SimGate) NodeStates() (freqs [domain.MaxPilotSlots]uint16, enter, exit [domain.MaxPilotSlots]uint8) {
	g.mu.Lock()
	defer g.mu.Unlock()
	for i := 0; i < g.nodeCount; i++ {
		freqs[i] = g.nodes[i].Frequency
		enter[i] = g.nodes[i].Enter
		exit[i] = g.nodes[i].Exit
	}
	return freqs, enter, exit
}

// StepPhysics feeds one 50 Hz simulated RF sample vector (`raw1023` in 0..1023 units) into the gate's
// onboard EnterAt/ExitAt + 300 ms multipath-hold crossing state machine, emitting `rhPass` on completed
// peaks and `rhRssi` when `emitRssi` is true.
func (g *SimGate) StepPhysics(raw1023 [domain.MaxPilotSlots]uint16, emitRssi bool) {
	var inside [domain.MaxPilotSlots]bool
	type readyPass struct {
		node int
		us   int64
		peak uint16
	}
	var completed []readyPass

	g.mu.Lock()
	nowGate := g.gateNowUsLocked()
	for i := 0; i < g.nodeCount; i++ {
		n := &g.nodes[i]
		v := raw1023[i]
		if v > 1023 {
			v = 1023
		}
		if n.Frequency == 0 {
			n.PassActive = false
			n.BelowExitSince = 0
			inside[i] = false
			continue
		}
		enterRaw := uint16(n.Enter) * 4
		exitRaw := uint16(n.Exit) * 4
		if enterRaw == 0 {
			enterRaw = 120 * 4
		}
		if exitRaw == 0 || exitRaw >= enterRaw {
			if enterRaw > 80 {
				exitRaw = enterRaw - 80
			} else {
				exitRaw = enterRaw / 2
			}
		}

		if !n.PassActive {
			if v >= enterRaw {
				n.PassActive = true
				n.PassPeakRaw = v
				n.PassPeakUs = nowGate
				n.BelowExitSince = 0
			}
		} else {
			if v > n.PassPeakRaw {
				n.PassPeakRaw = v
				n.PassPeakUs = nowGate
			}
			if v >= enterRaw {
				n.BelowExitSince = 0
			} else if v < exitRaw {
				if n.BelowExitSince == 0 {
					n.BelowExitSince = nowGate
				} else if nowGate-n.BelowExitSince >= SimGateExitHoldWindowUs {
					completed = append(completed, readyPass{
						node: i,
						us:   n.PassPeakUs,
						peak: n.PassPeakRaw,
					})
					n.PassActive = false
					n.BelowExitSince = 0
				}
			}
		}
		inside[i] = n.PassActive && n.BelowExitSince == 0
	}
	g.mu.Unlock()

	for _, p := range completed {
		g.EmitPass(p.node, p.us, p.peak)
	}
	g.FeedSamples(raw1023, inside, emitRssi)
}

// DrainPendingFrames pops queued SSE events for deterministic synchronous simulator stepping.
func (g *SimGate) DrainPendingFrames() []SimSSEFrame {
	g.mu.Lock()
	defer g.mu.Unlock()
	if len(g.pendingFrames) == 0 {
		return nil
	}
	out := make([]SimSSEFrame, len(g.pendingFrames))
	copy(out, g.pendingFrames)
	g.pendingFrames = g.pendingFrames[:0]
	return out
}

// FeedSamples updates current 0..1023 raw RSSI readings across active nodes and optionally emits a `20 Hz` `rhRssi` SSE frame.
func (g *SimGate) FeedSamples(raw1023 [domain.MaxPilotSlots]uint16, inside [domain.MaxPilotSlots]bool, emitSSE bool) {
	g.mu.Lock()
	nowGate := g.gateNowUsLocked()
	for i := 0; i < g.nodeCount; i++ {
		v := raw1023[i]
		if v > 1023 {
			v = 1023
		}
		n := &g.nodes[i]
		n.CurRaw = v
		n.Inside = inside[i]
		if v > n.PeakRaw || n.PeakRaw == 0 {
			n.PeakRaw = v
			n.FirstUs = nowGate
			n.LastUs = nowGate
		} else if v == n.PeakRaw {
			n.LastUs = nowGate
		}
	}
	if !emitSSE || !g.isLinkedLocked(nowGate) {
		g.mu.Unlock()
		return
	}

	rssi := make([]uint8, g.nodeCount)
	var raw []uint16
	var peakAge []uint32
	if g.radio == FPVGateRadioC5 {
		raw = make([]uint16, g.nodeCount)
		peakAge = make([]uint32, 2*g.nodeCount)
	}
	var inMask uint8
	for i := 0; i < g.nodeCount; i++ {
		n := &g.nodes[i]
		pk := n.PeakRaw
		if pk == 0 {
			pk = n.CurRaw
		}
		lvl := pk / 4
		if lvl > 255 {
			lvl = 255
		}
		rssi[i] = uint8(lvl)
		if n.Inside {
			inMask |= uint8(1 << i)
		}
		if g.radio == FPVGateRadioC5 {
			raw[i] = pk
			a0 := nowGate - n.FirstUs
			a1 := nowGate - n.LastUs
			if a0 < 0 {
				a0 = 0
			}
			if a1 < 0 {
				a1 = 0
			}
			peakAge[2*i] = uint32(a0)
			peakAge[2*i+1] = uint32(a1)
		}
		// Reset peak-hold window for next 50 ms `rhRssi` frame
		n.PeakRaw = n.CurRaw
		n.FirstUs = nowGate
		n.LastUs = nowGate
	}

	msg := rhRssiMessage{
		RSSI:    rssi,
		Raw:     raw,
		Us:      &nowGate,
		PeakAge: peakAge,
		In:      inMask,
	}
	rawJSON, _ := json.Marshal(msg)
	g.broadcastEventLocked("rhRssi", string(rawJSON))
	g.mu.Unlock()
}

// EmitPass broadcasts an `rhPass` SSE event if the gate is currently linked via `/api/rh/clock`.
func (g *SimGate) EmitPass(nodeIdx int, gateTimeUs int64, rawPeak1023 uint16) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	if nodeIdx < 0 || nodeIdx >= g.nodeCount {
		return false
	}
	nowGate := g.gateNowUsLocked()
	if gateTimeUs <= 0 {
		gateTimeUs = nowGate
	}
	if !g.isLinkedLocked(nowGate) {
		return false
	}
	if rawPeak1023 > 1023 {
		rawPeak1023 = 1023
	}
	peak255 := uint8(rawPeak1023 / 4)
	if peak255 == 0 && rawPeak1023 > 0 {
		peak255 = 1
	}
	msg := rhPassMessage{
		Node:    nodeIdx,
		Us:      gateTimeUs,
		Peak:    peak255,
		LevelUs: gateTimeUs,
	}
	if g.radio == FPVGateRadioC5 {
		msg.RawPeak = rawPeak1023
	}
	rawJSON, _ := json.Marshal(msg)
	g.broadcastEventLocked("rhPass", string(rawJSON))
	return true
}

func (g *SimGate) broadcastEventLocked(event, rawJSON string) {
	if len(g.pendingFrames) < 256 {
		g.pendingFrames = append(g.pendingFrames, SimSSEFrame{Event: event, Data: rawJSON})
	}
	frame := fmt.Sprintf("event: %s\ndata: %s\n\n", event, rawJSON)
	for s := range g.subs {
		select {
		case s.ch <- frame:
		default:
		}
	}
}

// ServeHTTP implements FPVGate S3's HTTP + SSE routes (`webserver.cpp`).
func (g *SimGate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.Method == http.MethodGet && r.URL.Path == "/api/rh/info":
		g.mu.Lock()
		nodes := make([]rhInfoNode, g.nodeCount)
		for i := 0; i < g.nodeCount; i++ {
			nodes[i] = rhInfoNode{
				Frequency: g.nodes[i].Frequency,
				Enter:     g.nodes[i].Enter,
				Exit:      g.nodes[i].Exit,
				Name:      g.nodes[i].Name,
			}
		}
		resp := InfoResponse{
			API:     2,
			Version: g.firmwareVersion,
			Board:   g.board,
			Radio:   g.radio,
			RSSIMax: 255,
			RawMax:  g.rawMax,
			MinMHz:  g.minMHz,
			MaxMHz:  g.maxMHz,
			Nodes:   nodes,
			Us:      g.gateNowUsLocked(),
		}
		g.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(resp)

	case r.Method == http.MethodGet && r.URL.Path == "/api/rh/clock":
		g.mu.Lock()
		nowGate := g.gateNowUsLocked()
		g.lastClockPollUs = nowGate
		g.hasClockPoll = true
		g.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, `{"us":%d}`, nowGate)

	case r.Method == http.MethodPost && r.URL.Path == "/api/rh/node":
		var req rhNodeRequest
		if err := json.NewDecoder(io.LimitReader(r.Body, 2048)).Decode(&req); err != nil {
			http.Error(w, `{"error":"invalid json"}`, http.StatusBadRequest)
			return
		}
		g.mu.Lock()
		if req.Node < 0 || req.Node >= g.nodeCount {
			g.mu.Unlock()
			http.Error(w, `{"error":"no such node"}`, http.StatusBadRequest)
			return
		}
		n := &g.nodes[req.Node]
		if req.Frequency != nil {
			f := *req.Frequency
			if g.radio == FPVGateRadioC5 {
				if f == 0 {
					n.Frequency = 0
				} else if f >= g.minMHz && f <= g.maxMHz {
					n.Frequency = f
				} else {
					n.Frequency = 0
				}
			} else if f >= g.minMHz && f <= g.maxMHz {
				n.Frequency = f
			}
		}
		if req.Enter != nil {
			n.Enter = *req.Enter
		}
		if req.Exit != nil {
			n.Exit = *req.Exit
		}
		out := rhNodeResponse{
			Node:      req.Node,
			Frequency: n.Frequency,
			Enter:     n.Enter,
			Exit:      n.Exit,
		}
		g.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(out)

	case r.Method == http.MethodPost && r.URL.Path == "/api/rh/testPass":
		nodeIdx, err := strconv.Atoi(r.URL.Query().Get("node"))
		if err != nil {
			nodeIdx = -1
		}
		g.mu.Lock()
		nc := g.nodeCount
		nowGate := g.gateNowUsLocked()
		linked := g.isLinkedLocked(nowGate)
		var enter uint8
		if nodeIdx >= 0 && nodeIdx < nc {
			enter = g.nodes[nodeIdx].Enter
		}
		g.mu.Unlock()
		if nodeIdx < 0 || nodeIdx >= nc {
			http.Error(w, `{"error":"no such node"}`, http.StatusBadRequest)
			return
		}
		if !linked {
			http.Error(w, `{"error":"RotorHazard plugin not connected"}`, http.StatusConflict)
			return
		}
		rawPeak := uint16(enter)*4 + 64
		if rawPeak > 1023 {
			rawPeak = 1023
		}
		g.EmitPass(nodeIdx, 0, rawPeak)
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"status":"OK"}`)

	case r.Method == http.MethodGet && (r.URL.Path == "/api/rh/events" || r.URL.Path == "/events"):
		if !strings.Contains(strings.ToLower(r.Header.Get("Accept")), "text/event-stream") {
			http.NotFound(w, r)
			return
		}
		sub := &sseSubscriber{ch: make(chan string, 64)}
		g.mu.Lock()
		g.subs[sub] = struct{}{}
		g.mu.Unlock()
		defer func() {
			g.mu.Lock()
			delete(g.subs, sub)
			g.mu.Unlock()
		}()

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.WriteHeader(http.StatusOK)
		if fl, ok := w.(http.Flusher); ok {
			fl.Flush()
		}

		for {
			select {
			case <-r.Context().Done():
				return
			case frame, ok := <-sub.ch:
				if !ok {
					return
				}
				if _, err := io.WriteString(w, frame); err != nil {
					return
				}
				if fl, ok := w.(http.Flusher); ok {
					fl.Flush()
				}
			}
		}

	case r.Method == http.MethodPost && r.URL.Path == "/timer/start":
		g.mu.Lock()
		g.mirrorRunning = true
		g.mirroredStarts++
		g.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"ok":true}`)

	case r.Method == http.MethodPost && r.URL.Path == "/timer/stop":
		g.mu.Lock()
		g.mirrorRunning = false
		g.mirroredStops++
		g.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"ok":true}`)

	case r.Method == http.MethodPost && (r.URL.Path == "/timer/clearLaps" || r.URL.Path == "/timer/countdown"):
		g.mu.Lock()
		if r.URL.Path == "/timer/clearLaps" {
			g.mirroredClears++
		}
		g.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"ok":true}`)

	default:
		http.NotFound(w, r)
	}
}

// RoundTripper returns an in-memory `http.RoundTripper` (supporting long-lived streaming SSE responses
// with zero OS TCP sockets so it works identically in native Go and Browser WASM).
func (g *SimGate) RoundTripper() http.RoundTripper {
	return simHandlerRoundTripper{handler: g}
}

type simHandlerRoundTripper struct {
	handler http.Handler
}

type pipeResponseWriter struct {
	header    http.Header
	pw        *io.PipeWriter
	readyCh   chan int
	wroteOnce sync.Once
	code      int
}

func (w *pipeResponseWriter) Header() http.Header { return w.header }

func (w *pipeResponseWriter) WriteHeader(statusCode int) {
	w.wroteOnce.Do(func() {
		w.code = statusCode
		w.readyCh <- statusCode
	})
}

func (w *pipeResponseWriter) Write(p []byte) (int, error) {
	w.WriteHeader(http.StatusOK)
	return w.pw.Write(p)
}

func (w *pipeResponseWriter) Flush() {}

func (rt simHandlerRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	if err := req.Context().Err(); err != nil {
		return nil, err
	}
	pr, pw := io.Pipe()
	rw := &pipeResponseWriter{
		header:  make(http.Header),
		pw:      pw,
		readyCh: make(chan int, 1),
	}

	reqCopy := req.Clone(req.Context())
	go func() {
		defer func() {
			rw.WriteHeader(http.StatusOK)
			_ = pw.Close()
		}()
		rt.handler.ServeHTTP(rw, reqCopy)
	}()

	// Close pipe reader if caller cancels request context while waiting or streaming.
	go func() {
		<-req.Context().Done()
		_ = pr.CloseWithError(req.Context().Err())
	}()

	select {
	case <-req.Context().Done():
		_ = pr.CloseWithError(req.Context().Err())
		return nil, req.Context().Err()
	case code := <-rw.readyCh:
		hdrCopy := make(http.Header, len(rw.header))
		for k, vv := range rw.header {
			hdrCopy[k] = append([]string(nil), vv...)
		}
		return &http.Response{
			Status:        fmt.Sprintf("%d %s", code, http.StatusText(code)),
			StatusCode:    code,
			Proto:         "HTTP/1.1",
			ProtoMajor:    1,
			ProtoMinor:    1,
			Header:        hdrCopy,
			Body:          pr,
			ContentLength: -1,
			Request:       req,
		}, nil
	}
}
