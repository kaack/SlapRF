package network

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const (
	srw1HeaderLen        = 16
	srwcHeaderLen        = 16
	// Uplink keepalive at 25 Hz (40 ms, ~300 B/s) refreshes the Hub's 5 s subscriber lease and keeps
	// client OS Wi-Fi drivers (802.11 PSM) in Continuous Active Mode (PM=0) without 102–205 ms DTIM naps.
	udpKeepaliveInterval = 40 * time.Millisecond
	udpSilenceTimeout    = 4500 * time.Millisecond
	udpCmdRetryInterval  = 35 * time.Millisecond
	// 24 attempts (~840 ms) at 35 ms retry cadence so control/OSD commands retry on the very next 20 ms superframe.
	udpCmdMaxAttempts = 24
)

var (
	srw1Magic = []byte("SRW1")
	srwcMagic = []byte("SRWC")
)

type srwcAssembly struct {
	fragCnt  uint16
	received int
	parts    [][]byte
	updated  time.Time
}

type udpSerialPort struct {
	conn     net.Conn
	endpoint string
	ifIndex  int
	nonce    string

	closeOnce sync.Once
	closedCh  chan struct{}

	mu           sync.Mutex
	readCond     *sync.Cond
	readTimeout  time.Duration
	streamBuf    bytes.Buffer
	asyncLineBuf []byte
	fatalErr     error

	// Telemetry link stats (from SRW1 dgram_seq)
	hasDgramSeq bool
	lastDgram   uint32
	rxDgrams    uint64
	lostDgrams  uint64
	maxBurst    uint32

	// Hub clock anchor (unwrapped 32-bit esp_timer us -> host engine us)
	clockMu       sync.Mutex
	hasHubClock   bool
	lastHubUs32   uint32
	hubUsHigh     uint64
	lastHubFullUs uint64
	lastArrivalUs int64
	baseOffsetUs  int64
	winStartUs    int64
	winMinOffUs   int64

	// Reliable CMD sequence & fragment reassembly
	writeMu       sync.Mutex
	nextSeq       uint32
	scanLive      atomic.Bool
	cmdMu         sync.Mutex
	assemblies    map[uint32]*srwcAssembly
	deliveredRing [32]uint32
	deliveredIdx  int
	cmdWaiters    map[uint32]chan struct{}
}

func randomHexNonce() string {
	var b [4]byte
	if _, err := rand.Read(b[:]); err != nil {
		binary.LittleEndian.PutUint32(b[:], uint32(time.Now().UnixNano()))
	}
	return strings.ToUpper(hex.EncodeToString(b[:]))
}

func openUDPSerialPort(ctx context.Context, endpoint string, candIfaces []int) (*udpSerialPort, int, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	tryIfaces := make([]int, 0, len(candIfaces)+1)
	seen := make(map[int]bool)
	for _, idx := range candIfaces {
		if idx > 0 && !seen[idx] {
			seen[idx] = true
			tryIfaces = append(tryIfaces, idx)
		}
	}
	tryIfaces = append(tryIfaces, 0)

	nonce := randomHexNonce()
	subMsg := []byte("SUB " + nonce + "\n")

	var lastErr error
	for _, ifIdx := range tryIfaces {
		if ctx.Err() != nil {
			return nil, 0, ctx.Err()
		}
		d := net.Dialer{
			Timeout: 400 * time.Millisecond,
			Control: bindInterfaceControl(ifIdx, false),
		}
		conn, err := d.DialContext(ctx, "udp4", endpoint)
		if err != nil {
			lastErr = err
			continue
		}

		p := &udpSerialPort{
			conn:        conn,
			endpoint:    endpoint,
			ifIndex:     ifIdx,
			nonce:       nonce,
			closedCh:    make(chan struct{}),
			readTimeout: 120 * time.Millisecond,
			assemblies:  make(map[uint32]*srwcAssembly),
			cmdWaiters:  make(map[uint32]chan struct{}),
		}
		p.readCond = sync.NewCond(&p.mu)

		// Perform initial SUB handshake (Hub services UDP RX in Gap 1 every 20 ms).
		handshakeOK := false
		buf := make([]byte, 2048)
		attempts := 5
		if len(tryIfaces) > 1 && ifIdx > 0 {
			attempts = 3
		}
		for attempt := 0; attempt < attempts; attempt++ {
			if ctx.Err() != nil {
				_ = conn.Close()
				return nil, 0, ctx.Err()
			}
			_ = conn.SetWriteDeadline(time.Now().Add(80 * time.Millisecond))
			if _, wErr := conn.Write(subMsg); wErr != nil {
				lastErr = wErr
				break
			}
			waitEnd := time.Now().Add(85 * time.Millisecond)
			for time.Now().Before(waitEnd) {
				_ = conn.SetReadDeadline(waitEnd)
				n, rErr := conn.Read(buf)
				if rErr != nil {
					break
				}
				if n <= 0 {
					continue
				}
				pkt := buf[:n]
				if bytesHasBusyError(pkt) {
					peer := extractBusyPeer(pkt)
					_ = conn.Close()
					if peer != "" {
						return nil, 0, fmt.Errorf("Wi-Fi Hub %s is already in use by %s", endpoint, peer)
					}
					return nil, 0, fmt.Errorf("Wi-Fi Hub %s is already in use by another client", endpoint)
				}
				if (n >= srw1HeaderLen && bytes.Equal(pkt[:4], srw1Magic)) ||
					(n >= srwcHeaderLen && bytes.Equal(pkt[:4], srwcMagic)) ||
					strings.Contains(string(pkt), `"t":"sub"`) {
					handshakeOK = true
					p.ingestUDPPacket(pkt)
					break
				}
			}
			if handshakeOK {
				break
			}
		}

		if !handshakeOK {
			_ = conn.Close()
			if lastErr == nil {
				lastErr = fmt.Errorf("Wi-Fi Hub at %s did not respond to UDP handshake", endpoint)
			}
			continue
		}

		_ = conn.SetDeadline(time.Time{})
		go p.readLoop()
		go p.keepaliveLoop()
		return p, ifIdx, nil
	}

	if lastErr == nil {
		lastErr = fmt.Errorf("could not open Wi-Fi Hub at %s", endpoint)
	}
	return nil, 0, lastErr
}

func (p *udpSerialPort) keepaliveLoop() {
	ticker := time.NewTicker(udpKeepaliveInterval)
	defer ticker.Stop()
	msg := []byte("SUB " + p.nonce + "\n")
	var tick uint32
	for {
		select {
		case <-p.closedCh:
			return
		case <-ticker.C:
			p.mu.Lock()
			dead := p.fatalErr != nil
			p.mu.Unlock()
			if dead {
				return
			}
			tick++
			_ = p.conn.SetWriteDeadline(time.Now().Add(150 * time.Millisecond))
			// Every 25 keepalive ticks (1.0 s), poll STATUS? via the reliable fragmented SRWC CMD channel
			// (3.5 KB capacity, multi-fragment reassembled) so >1.5 KB multi-Spoke status lines never truncate.
			// Use TryLock on writeMu so an active Write("ELRSOSD ...") round-trip never has its single
			// Hub SRWC reply slot clobbered mid-flight by a background STATUS? poll.
			if tick%25 == 0 && !p.scanLive.Load() {
				if p.writeMu.TryLock() {
					p.cmdMu.Lock()
					busy := len(p.cmdWaiters) > 0
					p.cmdMu.Unlock()
					if !busy {
						seq := atomic.AddUint32(&p.nextSeq, 1)
						if seq == 0 {
							seq = atomic.AddUint32(&p.nextSeq, 1)
						}
						_ = p.conn.SetWriteDeadline(time.Now().Add(150 * time.Millisecond))
						_, _ = p.conn.Write([]byte(fmt.Sprintf("CMD %d\nSTATUS?\n", seq)))
						p.writeMu.Unlock()
						continue
					}
					p.writeMu.Unlock()
				}
			}
			_, _ = p.conn.Write(msg)
		}
	}
}

func (p *udpSerialPort) readLoop() {
	buf := make([]byte, 2048)
	lastRx := time.Now()
	for {
		select {
		case <-p.closedCh:
			return
		default:
		}
		_ = p.conn.SetReadDeadline(time.Now().Add(250 * time.Millisecond))
		n, err := p.conn.Read(buf)
		if n > 0 {
			lastRx = time.Now()
			if !p.ingestUDPPacket(buf[:n]) {
				return
			}
		}
		if err != nil {
			select {
			case <-p.closedCh:
				return
			default:
			}
			var netErr net.Error
			if errors.As(err, &netErr) && netErr.Timeout() {
				if time.Since(lastRx) > udpSilenceTimeout {
					p.failWithError(io.EOF)
					return
				}
				continue
			}
			p.failWithError(err)
			return
		}
	}
}

func (p *udpSerialPort) failWithError(err error) {
	p.mu.Lock()
	if p.fatalErr == nil {
		p.fatalErr = err
	}
	p.readCond.Broadcast()
	p.mu.Unlock()

	p.cmdMu.Lock()
	for seq, ch := range p.cmdWaiters {
		close(ch)
		delete(p.cmdWaiters, seq)
	}
	p.cmdMu.Unlock()
}

func (p *udpSerialPort) appendStreamBytes(data []byte) {
	if len(data) == 0 {
		return
	}
	p.mu.Lock()
	_, _ = p.streamBuf.Write(data)
	p.readCond.Signal()
	p.mu.Unlock()
}

// appendAsyncConsoleBytes buffers unsolicited SRWC (cmdSeq == 0) chunks until a newline arrives so
// 50 Hz SRW1 binary 0x1E records never interleave into the middle of a multi-packet @JSON status line.
// If a prior unnumbered UDP fragment was dropped before its trailing '\n', resynchronize cleanly at
// the start of the next `@{"t":` JSON record so the fresh line still parses.
func (p *udpSerialPort) appendAsyncConsoleBytes(data []byte) {
	if len(data) == 0 {
		return
	}
	p.mu.Lock()
	if len(p.asyncLineBuf) > 0 && bytes.HasPrefix(data, []byte(`@{"t":`)) && !bytes.Contains(p.asyncLineBuf, []byte{'\n'}) {
		p.asyncLineBuf = p.asyncLineBuf[:0]
	}
	p.asyncLineBuf = append(p.asyncLineBuf, data...)
	if lastNL := bytes.LastIndexByte(p.asyncLineBuf, '\n'); lastNL >= 0 {
		chunk := p.asyncLineBuf[:lastNL+1]
		// Strip any truncated half-JSON prefix glued ahead of a fresh `@{"t":` record.
		var start int
		for start < len(chunk) {
			nl := bytes.IndexByte(chunk[start:], '\n')
			if nl < 0 {
				break
			}
			line := chunk[start : start+nl+1]
			if restart := bytes.LastIndex(line, []byte(`@{"t":`)); restart > 0 {
				line = line[restart:]
			}
			trimmed := bytes.TrimSpace(line)
			if len(trimmed) > 0 && !bytes.HasPrefix(trimmed, []byte(`@{`)) && bytes.HasSuffix(trimmed, []byte(`}`)) && bytes.Contains(trimmed, []byte(`":`)) {
				// Drop truncated tail of an oversized unnumbered async @JSON line so it never pollutes Live log.
				start += nl + 1
				continue
			}
			_, _ = p.streamBuf.Write(line)
			start += nl + 1
		}
		rem := len(p.asyncLineBuf) - (lastNL + 1)
		if rem > 0 {
			copy(p.asyncLineBuf, p.asyncLineBuf[lastNL+1:])
		}
		p.asyncLineBuf = p.asyncLineBuf[:rem]
		p.readCond.Signal()
	} else if len(p.asyncLineBuf) > 16384 {
		_, _ = p.streamBuf.Write(p.asyncLineBuf)
		p.asyncLineBuf = p.asyncLineBuf[:0]
		p.readCond.Signal()
	}
	p.mu.Unlock()
}

func (p *udpSerialPort) ingestUDPPacket(pkt []byte) bool {
	if len(pkt) == 0 {
		return true
	}
	if bytesHasBusyError(pkt) {
		peer := extractBusyPeer(pkt)
		var err error
		if peer != "" {
			err = fmt.Errorf("Wi-Fi Hub %s is already in use by %s", p.endpoint, peer)
		} else {
			err = fmt.Errorf("Wi-Fi Hub %s is already in use by another client", p.endpoint)
		}
		p.failWithError(err)
		return false
	}

	// 1. Telemetry datagram ("SRW1")
	if len(pkt) >= srw1HeaderLen && bytes.Equal(pkt[:4], srw1Magic) {
		dgramSeq := binary.LittleEndian.Uint32(pkt[4:8])
		hubUs32 := binary.LittleEndian.Uint32(pkt[8:12])
		p.noteHubClock(hubUs32)

		p.mu.Lock()
		p.rxDgrams++
		if !p.hasDgramSeq {
			p.hasDgramSeq = true
			p.lastDgram = dgramSeq
		} else {
			diff := int32(dgramSeq - p.lastDgram)
			if diff > 0 {
				if diff > 1 {
					gap := uint32(diff - 1)
					p.lostDgrams += uint64(gap)
					if gap > p.maxBurst {
						p.maxBurst = gap
					}
				}
				p.lastDgram = dgramSeq
			}
		}
		if len(pkt) > srw1HeaderLen {
			_, _ = p.streamBuf.Write(pkt[srw1HeaderLen:])
			p.readCond.Signal()
		}
		p.mu.Unlock()
		return true
	}

	// 2. Console / command reply fragment ("SRWC")
	if len(pkt) >= srwcHeaderLen && bytes.Equal(pkt[:4], srwcMagic) {
		cmdSeq := binary.LittleEndian.Uint32(pkt[4:8])
		fragIdx := binary.LittleEndian.Uint16(pkt[8:10])
		fragCnt := binary.LittleEndian.Uint16(pkt[10:12])
		hubUs32 := binary.LittleEndian.Uint32(pkt[12:16])
		p.noteHubClock(hubUs32)
		payload := pkt[srwcHeaderLen:]

		if fragCnt == 0 {
			fragCnt = 1
		}
		if fragIdx >= fragCnt || fragCnt > 64 {
			return true
		}

		if cmdSeq == 0 && fragCnt == 1 {
			p.appendAsyncConsoleBytes(payload)
			return true
		}

		var completeBytes []byte
		var waiterToClose chan struct{}

		p.cmdMu.Lock()
		now := time.Now()
		for k, old := range p.assemblies {
			if now.Sub(old.updated) > 5*time.Second {
				delete(p.assemblies, k)
			}
		}
		as := p.assemblies[cmdSeq]
		if as == nil || as.fragCnt != fragCnt {
			as = &srwcAssembly{
				fragCnt: fragCnt,
				parts:   make([][]byte, fragCnt),
				updated: now,
			}
			p.assemblies[cmdSeq] = as
		}
		as.updated = now
		if as.parts[fragIdx] == nil {
			cp := make([]byte, len(payload))
			copy(cp, payload)
			as.parts[fragIdx] = cp
			as.received++
		}
		if as.received == int(fragCnt) {
			delete(p.assemblies, cmdSeq)
			alreadyDelivered := false
			if cmdSeq != 0 {
				for _, prev := range p.deliveredRing {
					if prev == cmdSeq {
						alreadyDelivered = true
						break
					}
				}
				if !alreadyDelivered {
					p.deliveredRing[p.deliveredIdx] = cmdSeq
					p.deliveredIdx = (p.deliveredIdx + 1) % len(p.deliveredRing)
				}
				if ch, ok := p.cmdWaiters[cmdSeq]; ok {
					waiterToClose = ch
					delete(p.cmdWaiters, cmdSeq)
				}
			}
			if !alreadyDelivered {
				total := 0
				for _, part := range as.parts {
					total += len(part)
				}
				if total > 0 {
					completeBytes = make([]byte, 0, total)
					for _, part := range as.parts {
						completeBytes = append(completeBytes, part...)
					}
				}
			}
		}
		p.cmdMu.Unlock()

		if len(completeBytes) > 0 {
			p.appendStreamBytes(completeBytes)
		}
		if waiterToClose != nil {
			close(waiterToClose)
		}
		return true
	}

	return true
}

func (p *udpSerialPort) noteHubClock(hubUs32 uint32) {
	nowHostUs := time.Now().UnixMicro()
	p.clockMu.Lock()
	defer p.clockMu.Unlock()

	if !p.hasHubClock {
		p.hasHubClock = true
		p.lastHubUs32 = hubUs32
		p.hubUsHigh = 0
		p.lastHubFullUs = uint64(hubUs32)
		p.lastArrivalUs = nowHostUs
		return
	}
	diff := int32(hubUs32 - p.lastHubUs32)
	if diff < -500_000_000 {
		// Hub rebooted or counter jumped far backward: re-seed unwrap
		p.lastHubUs32 = hubUs32
		p.hubUsHigh = 0
		p.lastHubFullUs = uint64(hubUs32)
		p.lastArrivalUs = nowHostUs
		p.baseOffsetUs = 0
		return
	}
	if hubUs32 < p.lastHubUs32 && (p.lastHubUs32-hubUs32) > (1<<31) {
		p.hubUsHigh += 1 << 32
	}
	if diff >= 0 || (p.lastHubUs32-hubUs32) > (1<<31) {
		p.lastHubUs32 = hubUs32
		p.lastHubFullUs = p.hubUsHigh + uint64(hubUs32)
		p.lastArrivalUs = nowHostUs
	}
}

// PacketTimestampUs implements slaprf.PacketTimestampProvider, anchoring bursty Wi-Fi UDP arrivals
// to the Hub's monotonic microsecond hardware clock (`hub_us`) via a smooth lower-envelope offset.
func (p *udpSerialPort) PacketTimestampUs(hostNowUs uint64) uint64 {
	p.clockMu.Lock()
	defer p.clockMu.Unlock()

	if !p.hasHubClock || time.Now().UnixMicro()-p.lastArrivalUs > 1_000_000 {
		return hostNowUs
	}
	hubUs := int64(p.lastHubFullUs)
	hostUs := int64(hostNowUs)
	curOff := hostUs - hubUs

	if p.baseOffsetUs == 0 {
		p.baseOffsetUs = curOff
		p.winStartUs = hostUs
		p.winMinOffUs = curOff
		return hostNowUs
	}

	if curOff < p.baseOffsetUs {
		// Fast packet arrived after an initially stalled packet: follow the lower envelope down gently
		// (max 250 us step) so HubFrameDecoder never sees a backward jump > earlyToleranceUs.
		delta := p.baseOffsetUs - curOff
		if delta > 500_000 {
			p.baseOffsetUs = curOff
		} else if delta > 250 {
			p.baseOffsetUs -= 250
		} else {
			p.baseOffsetUs = curOff
		}
	}
	if curOff < p.winMinOffUs {
		p.winMinOffUs = curOff
	}
	if hostUs-p.winStartUs >= 1_000_000 {
		if p.winMinOffUs > p.baseOffsetUs {
			// Positive clock drift: step gently upward toward the window's minimum offset.
			drift := p.winMinOffUs - p.baseOffsetUs
			if drift > 500_000 {
				p.baseOffsetUs = p.winMinOffUs
			} else if drift > 500 {
				p.baseOffsetUs += 500
			} else {
				p.baseOffsetUs = p.winMinOffUs
			}
		}
		p.winStartUs = hostUs
		p.winMinOffUs = curOff
	}

	anchored := hubUs + p.baseOffsetUs
	if anchored <= 0 {
		return hostNowUs
	}
	return uint64(anchored)
}

// SynthesizeLiveFromBinary implements slaprf.LiveSynthesisProvider.
func (p *udpSerialPort) SynthesizeLiveFromBinary() bool { return true }

// ApplyStatusExtras implements slaprf.StatusExtrasProvider.
func (p *udpSerialPort) ApplyStatusExtras(st map[string]any) {
	if st == nil {
		return
	}
	st["transport"] = "wifi"

	p.mu.Lock()
	rx := p.rxDgrams
	lost := p.lostDgrams
	maxBurst := p.maxBurst
	p.mu.Unlock()

	lossPct := 0.0
	if rx+lost > 0 {
		lossPct = math.Round((float64(lost)*100.0/float64(rx+lost))*100) / 100
	}

	oldWifi, _ := st["wifi"].(map[string]any)
	wifiMap := make(map[string]any, len(oldWifi)+4)
	for k, v := range oldWifi {
		wifiMap[k] = v
	}
	wifiMap["rxDgrams"] = rx
	wifiMap["lostDgrams"] = lost
	wifiMap["lossPct"] = lossPct
	wifiMap["maxBurst"] = maxBurst
	st["wifi"] = wifiMap
}

func (p *udpSerialPort) Read(b []byte) (int, error) {
	p.mu.Lock()
	defer p.mu.Unlock()

	if p.streamBuf.Len() > 0 {
		return p.streamBuf.Read(b)
	}
	if p.fatalErr != nil {
		return 0, p.fatalErr
	}
	select {
	case <-p.closedCh:
		return 0, io.EOF
	default:
	}

	tmo := p.readTimeout
	if tmo <= 0 {
		tmo = 120 * time.Millisecond
	}
	timedOut := false
	timer := time.AfterFunc(tmo, func() {
		p.mu.Lock()
		timedOut = true
		p.readCond.Broadcast()
		p.mu.Unlock()
	})
	defer timer.Stop()

	for p.streamBuf.Len() == 0 && p.fatalErr == nil && !timedOut {
		select {
		case <-p.closedCh:
			return 0, io.EOF
		default:
		}
		p.readCond.Wait()
	}

	if p.streamBuf.Len() > 0 {
		return p.streamBuf.Read(b)
	}
	if p.fatalErr != nil {
		return 0, p.fatalErr
	}
	return 0, nil
}

func (p *udpSerialPort) Write(b []byte) (int, error) {
	select {
	case <-p.closedCh:
		return 0, io.ErrClosedPipe
	default:
	}
	clean := strings.TrimSpace(strings.ReplaceAll(string(b), "\r\n", "\n"))
	if clean == "" {
		return len(b), nil
	}
	upper := strings.ToUpper(clean)
	if strings.Contains(upper, "SCAN LIVE") {
		p.scanLive.Store(true)
	} else if strings.Contains(upper, "SCAN STOP") {
		p.scanLive.Store(false)
	}

	p.writeMu.Lock()
	defer p.writeMu.Unlock()

	seq := atomic.AddUint32(&p.nextSeq, 1)
	if seq == 0 {
		seq = atomic.AddUint32(&p.nextSeq, 1)
	}
	waitCh := make(chan struct{})
	p.cmdMu.Lock()
	p.cmdWaiters[seq] = waitCh
	p.cmdMu.Unlock()

	defer func() {
		p.cmdMu.Lock()
		delete(p.cmdWaiters, seq)
		p.cmdMu.Unlock()
	}()

	pkt := []byte(fmt.Sprintf("CMD %d\n%s\n", seq, clean))
	for attempt := 0; attempt < udpCmdMaxAttempts; attempt++ {
		p.mu.Lock()
		fErr := p.fatalErr
		p.mu.Unlock()
		if fErr != nil {
			return 0, fErr
		}
		_ = p.conn.SetWriteDeadline(time.Now().Add(100 * time.Millisecond))
		if _, err := p.conn.Write(pkt); err != nil {
			return 0, err
		}
		timer := time.NewTimer(udpCmdRetryInterval)
		select {
		case <-waitCh:
			timer.Stop()
			return len(b), nil
		case <-p.closedCh:
			timer.Stop()
			return 0, io.ErrClosedPipe
		case <-timer.C:
		}
	}
	return len(b), nil
}

func (p *udpSerialPort) SetDTR(bool) error         { return nil }
func (p *udpSerialPort) SetRTS(bool) error         { return nil }
func (p *udpSerialPort) SetDTRRTS(bool, bool) error { return nil }
func (p *udpSerialPort) ResetInputBuffer() error   { return nil }

func (p *udpSerialPort) SetReadTimeout(d time.Duration) error {
	p.mu.Lock()
	p.readTimeout = d
	p.mu.Unlock()
	return nil
}

func (p *udpSerialPort) Close() error {
	var closeErr error
	p.closeOnce.Do(func() {
		close(p.closedCh)
		_ = p.conn.SetWriteDeadline(time.Now().Add(40 * time.Millisecond))
		_, _ = p.conn.Write([]byte("UNSUB " + p.nonce + "\n"))
		closeErr = p.conn.Close()
		p.failWithError(io.EOF)
	})
	return closeErr
}
