package fpvgate

import (
	"context"
	"math"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"slaprf/internal/domain"
)

func TestClient_C5MultiPilot_10BitRawScalingAndSplitClockSync(t *testing.T) {
	var hostNowUs atomic.Uint64
	hostNowUs.Store(10_000_000) // 10.000000 s on SlapRF host monotonic clock

	// Gate 1 (Start/Finish) booted 500 s before SlapRF; Gate 2 (Split 1) booted 3 s after SlapRF.
	gate1 := NewSimGate(SimGateConfig{
		FirmwareVersion: "1.9.0-Multi-Alpha-6",
		Board:           "FPVGateC5MKAIO",
		Radio:           FPVGateRadioC5,
		BootOffsetUs:    500_000_000,
		NowUs:           hostNowUs.Load,
	})
	gate2 := NewSimGate(SimGateConfig{
		FirmwareVersion: "1.9.0-Multi-Alpha-6",
		Board:           "FPVGateC5MKAIO",
		Radio:           FPVGateRadioC5,
		BootOffsetUs:    -3_000_000,
		NowUs:           hostNowUs.Load,
	})

	var mu sync.Mutex
	var g1Heartbeats []HeartbeatEvent
	var g1Passes []PassEvent
	var g2Passes []PassEvent

	c1 := NewClient(ClientConfig{
		BaseURL:              "http://192.168.7.1",
		MirrorRace:           true,
		Transport:            gate1.RoundTripper(),
		ClockStartupInterval: 10 * time.Millisecond,
		ClockPollInterval:    100 * time.Millisecond,
		ReconnectDelay:       20 * time.Millisecond,
		Hooks: ClientHooks{
			NowUs: hostNowUs.Load,
			OnHeartbeat: func(ev HeartbeatEvent) {
				mu.Lock()
				g1Heartbeats = append(g1Heartbeats, ev)
				mu.Unlock()
			},
			OnPass: func(ev PassEvent) {
				mu.Lock()
				g1Passes = append(g1Passes, ev)
				mu.Unlock()
			},
		},
	})
	c2 := NewClient(ClientConfig{
		BaseURL:              "http://192.168.1.102",
		MirrorRace:           false,
		Transport:            gate2.RoundTripper(),
		ClockStartupInterval: 10 * time.Millisecond,
		ClockPollInterval:    100 * time.Millisecond,
		ReconnectDelay:       20 * time.Millisecond,
		Hooks: ClientHooks{
			NowUs: hostNowUs.Load,
			OnPass: func(ev PassEvent) {
				mu.Lock()
				g2Passes = append(g2Passes, ev)
				mu.Unlock()
			},
		},
	})

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	ready1 := make(chan error, 1)
	ready2 := make(chan error, 1)
	go func() { _ = c1.Run(ctx, func(err error) { ready1 <- err }) }()
	go func() { _ = c2.Run(ctx, func(err error) { ready2 <- err }) }()

	if err := <-ready1; err != nil {
		t.Fatalf("gate1 connect failed: %v", err)
	}
	if err := <-ready2; err != nil {
		t.Fatalf("gate2 connect failed: %v", err)
	}

	st1 := c1.Snapshot()
	if !st1.Connected || !st1.ClockSynced || st1.NodeCount != 8 || st1.RawMax != 1023 || st1.Board != "FPVGateC5MKAIO" {
		t.Fatalf("unexpected gate1 snapshot: %+v", st1)
	}

	// Push 2 active pilots + 1 out-of-range E8 (5945 MHz > 5917 MHz C5 max) and arm both gates.
	var desired [domain.MaxPilotSlots]NodeConfig
	desired[0] = NodeConfig{Enabled: true, FrequencyMHz: 5658, EnterAtLevel: 130, ExitAtLevel: 96}
	desired[1] = NodeConfig{Enabled: true, FrequencyMHz: 5945, EnterAtLevel: 128, ExitAtLevel: 94} // Out of C5 range
	c1.SyncNodesAndArm(desired, true)
	c2.SyncNodesAndArm(desired, true)

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		freqs, enters, exits := gate1.NodeStates()
		running, starts, _, clears := gate1.MirroredStats()
		if freqs[0] == 5658 && enters[0] == 130 && exits[0] == 96 && freqs[1] == 0 && running && starts == 1 && clears == 1 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	freqs, enters, exits := gate1.NodeStates()
	if freqs[0] != 5658 || enters[0] != 130 || exits[0] != 96 {
		t.Fatalf("expected node 0 tuned to 5658/130/96, got freq=%d enter=%d exit=%d", freqs[0], enters[0], exits[0])
	}
	if st := c1.Snapshot(); st.FreqErrors[1] == "" {
		t.Fatalf("expected out-of-range frequency warning on node 2 (5945 MHz > 5917 MHz)")
	}
	if running, starts, _, _ := gate2.MirroredStats(); running || starts != 0 {
		t.Fatalf("expected split gate2 mirrorRace=false to skip /timer/start")
	}

	// Stream a 10-bit C5 sample (731 / 4.0 = 182.75) and verify fractional precision + inside flag.
	hostNowUs.Store(12_000_000)
	var rawSamples [domain.MaxPilotSlots]uint16
	var inside [domain.MaxPilotSlots]bool
	rawSamples[0] = 731
	inside[0] = true
	gate1.FeedSamples(rawSamples, inside, true)

	deadline = time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		n := len(g1Heartbeats)
		mu.Unlock()
		if n > 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	mu.Lock()
	if len(g1Heartbeats) == 0 {
		mu.Unlock()
		t.Fatalf("expected rhRssi heartbeat from gate1")
	}
	hb := g1Heartbeats[len(g1Heartbeats)-1]
	mu.Unlock()
	if math.Abs(float64(hb.SlotRSSI[0]-182.75)) > 0.001 || !hb.CrossingFlag[0] {
		t.Fatalf("expected 182.75 10-bit RSSI with CrossingFlag=true, got rssi=%.2f flag=%v", hb.SlotRSSI[0], hb.CrossingFlag[0])
	}

	// Emit a Start/Finish pass on Gate 1 at host t = 15.000000 s (gate1 clock = 515.000000 s),
	// followed by a multipath fragment 220 ms later (should be ignored),
	// and a Split 1 pass on Gate 2 exactly 3.456789 s later (host t = 18.456789 s, gate2 clock = 15.456789 s).
	hostNowUs.Store(15_250_000)
	gate1.EmitPass(0, 515_000_000, 811) // 811 / 4 = 202.75
	gate1.EmitPass(0, 515_220_000, 790) // < 500 ms fragment -> ignored!
	hostNowUs.Store(18_600_000)
	gate2.EmitPass(0, 15_456_789, 760) // 760 / 4 = 190.00

	deadline = time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		ok := len(g1Passes) == 1 && len(g2Passes) == 1
		mu.Unlock()
		if ok {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}

	mu.Lock()
	if len(g1Passes) != 1 || len(g2Passes) != 1 {
		mu.Unlock()
		t.Fatalf("expected 1 pass per gate (fragment filtered), got g1=%d g2=%d", len(g1Passes), len(g2Passes))
	}
	p1 := g1Passes[0]
	p2 := g2Passes[0]
	mu.Unlock()

	if p1.HostTimeUs != 15_000_000 {
		t.Fatalf("expected gate1 pass mapped to 15_000_000 us, got %d", p1.HostTimeUs)
	}
	if p2.HostTimeUs != 18_456_789 {
		t.Fatalf("expected gate2 pass mapped to 18_456_789 us, got %d", p2.HostTimeUs)
	}
	splitDeltaUs := p2.HostTimeUs - p1.HostTimeUs
	if splitDeltaUs != 3_456_789 {
		t.Fatalf("expected exact split time 3_456_789 us across heterogeneous boot clocks, got %d", splitDeltaUs)
	}
	if math.Abs(float64(p1.PeakRSSI-202.75)) > 0.001 {
		t.Fatalf("expected 10-bit scaled peak 202.75, got %.2f", p1.PeakRSSI)
	}

	// Simulate Gate 1 rebooting its MCU clock back to 1.5 s uptime and verify clock resync + disarm stop.
	hostNowUs.Store(25_000_000)
	gate1.SimulateReboot(1_500_000)
	if err := c1.sampleClock(ctx); err != nil {
		t.Fatalf("sampleClock after reboot failed: %v", err)
	}
	if err := c1.TriggerTestPass(ctx, 0); err != nil {
		t.Fatalf("TriggerTestPass failed: %v", err)
	}
	deadline = time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		n := len(g1Passes)
		mu.Unlock()
		if n == 2 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	mu.Lock()
	postRebootPass := g1Passes[1]
	mu.Unlock()
	if postRebootPass.HostTimeUs != 25_000_000 {
		t.Fatalf("expected post-reboot pass mapped to 25_000_000 us, got %d", postRebootPass.HostTimeUs)
	}

	c1.SyncNodesAndArm(desired, false)
	deadline = time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		running, _, stops, _ := gate1.MirroredStats()
		if !running && stops == 1 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if running, _, stops, _ := gate1.MirroredStats(); running || stops != 1 {
		t.Fatalf("expected disarm to mirror /timer/stop (running=%v stops=%d)", running, stops)
	}
}

func TestClient_SingleNodeRX5808AndHTTPProbe(t *testing.T) {
	gate := NewSimGate(SimGateConfig{
		FirmwareVersion: "1.9.0-Solo",
		Board:           "FPVGateSolo",
		Radio:           1, // Single-pilot RX5808
	})
	srv := httptest.NewServer(gate)
	defer srv.Close()

	host, portStr, err := net.SplitHostPort(srv.Listener.Addr().String())
	if err != nil {
		t.Fatalf("SplitHostPort: %v", err)
	}
	port, _ := strconv.Atoi(portStr)

	dev, ok := ProbeInfo(context.Background(), &http.Client{Timeout: time.Second}, host, port)
	if !ok || dev.NodeCount != 1 || dev.Board != "FPVGateSolo" {
		t.Fatalf("unexpected ProbeInfo result: ok=%v dev=%+v", ok, dev)
	}

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	c := NewClient(ClientConfig{
		BaseURL:              srv.URL,
		ClockStartupInterval: 10 * time.Millisecond,
		ClockPollInterval:    100 * time.Millisecond,
	})
	ready := make(chan error, 1)
	go func() { _ = c.Run(ctx, func(err error) { ready <- err }) }()
	if err := <-ready; err != nil {
		t.Fatalf("RX5808 gate connect failed: %v", err)
	}

	var desired [domain.MaxPilotSlots]NodeConfig
	desired[0] = NodeConfig{Enabled: true, FrequencyMHz: 5806, EnterAtLevel: 140, ExitAtLevel: 105}
	desired[1] = NodeConfig{Enabled: true, FrequencyMHz: 5843, EnterAtLevel: 140, ExitAtLevel: 105}
	c.SyncNodesAndArm(desired, true)

	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		freqs, enters, _ := gate.NodeStates()
		if freqs[0] == 5806 && enters[0] == 140 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	freqs, enters, exits := gate.NodeStates()
	if freqs[0] != 5806 || enters[0] != 140 || exits[0] != 105 {
		t.Fatalf("expected RX5808 slot 0 tuned to 5806/140/105, got %d/%d/%d", freqs[0], enters[0], exits[0])
	}
	if st := c.Snapshot(); st.NodeCount != 1 || st.RawMax != 0 {
		t.Fatalf("expected 1-node RX5808 snapshot, got %+v", st)
	}
}
