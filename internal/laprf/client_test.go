package laprf_test

import (
	"math"
	"net"
	"sync"
	"testing"
	"time"

	"slaprf/internal/domain"
	"slaprf/internal/laprf"
	"slaprf/internal/tracker"
)

func TestClientAgainstServerOverPipe(t *testing.T) {
	puckEngine := tracker.NewEngine()
	puckServer := laprf.NewServer(puckEngine)

	srvConn, cliConn := net.Pipe()
	defer srvConn.Close()
	defer cliConn.Close()

	go puckServer.ServeConn(srvConn)

	var mu sync.Mutex
	var gotStatuses []laprf.ClientStatusEvent
	var gotPassings []laprf.ClientPassingEvent

	boot := time.Now().Add(-5 * time.Second)
	hostNowUs := func() uint64 {
		return uint64(time.Since(boot).Microseconds())
	}

	client := laprf.NewClient(laprf.ClientHooks{
		NowUs: hostNowUs,
		OnStatus: func(ev laprf.ClientStatusEvent) {
			mu.Lock()
			gotStatuses = append(gotStatuses, ev)
			mu.Unlock()
		},
		OnPassing: func(ev laprf.ClientPassingEvent) {
			mu.Lock()
			gotPassings = append(gotPassings, ev)
			mu.Unlock()
		},
	})
	go client.RunConn(cliConn)

	// Push 8-slot RF setup and arm the puck
	var slots [domain.MaxPilotSlots]laprf.SlotRFConfig
	slots[0] = laprf.SlotRFConfig{
		Enabled:      true,
		Band:         domain.BandRaceband,
		Channel:      1,
		FrequencyMHz: 5658,
		Threshold:    950,
		Gain:         59,
	}
	slots[1] = laprf.SlotRFConfig{
		Enabled:      true,
		Band:         domain.BandRaceband,
		Channel:      3,
		FrequencyMHz: 5732,
		Threshold:    820,
		Gain:         58,
	}
	client.SyncRFSetup(slots)
	client.SyncSettings(4000, 100)
	client.SetArmed(true)

	// Wait for dual-sample RTC sync + at least one 10 Hz STATUS heartbeat
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		st, _, _ := client.Snapshot()
		mu.Lock()
		nStatus := len(gotStatuses)
		mu.Unlock()
		if st.RTCSynced && nStatus > 0 {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}

	st, _, _ := client.Snapshot()
	if !st.RTCSynced {
		t.Fatalf("expected client RTC clock to synchronize with laprf.Server")
	}
	if st.VoltageMv < 11500 {
		t.Fatalf("expected valid voltageMv from laprf.Server, got %d", st.VoltageMv)
	}
	if !st.GateArmed {
		t.Fatalf("expected GateArmed=true in status")
	}

	// Verify RF setup reached puckEngine
	pilots, _, _, _, _ := puckEngine.StateSnapshot()
	if len(pilots) < 2 || !pilots[0].Enabled || pilots[0].FrequencyMHz != 5658 || !pilots[1].Enabled || pilots[1].FrequencyMHz != 5732 {
		t.Fatalf("RF setup did not apply to puckEngine: %+v", pilots[:2])
	}

	// Emit a Start/Finish crossing from puckServer and verify client receives mapped HostTimeUs
	beforeHostUs := hostNowUs()
	puckNowUs := puckEngine.NowUs()
	puckServer.OnGateCrossing(domain.GateCrossingEvent{
		IsStartFinish:   true,
		SlotIndex:       2,
		TimestampUs:     puckNowUs,
		PassingNumber:   7,
		LapRFPeakHeight: 1840,
	})

	deadline = time.Now().Add(1 * time.Second)
	for time.Now().Before(deadline) {
		mu.Lock()
		nPass := len(gotPassings)
		mu.Unlock()
		if nPass > 0 {
			break
		}
		time.Sleep(15 * time.Millisecond)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(gotPassings) != 1 {
		t.Fatalf("expected 1 passing event, got %d", len(gotPassings))
	}
	p := gotPassings[0]
	if p.SlotIndex != 2 || p.PassingNumber != 7 || p.PeakHeight != 1840 {
		t.Fatalf("unexpected passing event fields: %+v", p)
	}
	diffMs := math.Abs(float64(int64(p.HostTimeUs)-int64(beforeHostUs))) / 1000.0
	if diffMs > 50.0 {
		t.Fatalf("mapped HostTimeUs drifted by %.2f ms (got %d vs host %d)", diffMs, p.HostTimeUs, beforeHostUs)
	}
}

func TestClientDecodesPhysicalLapRFDetectionFieldOrder(t *testing.T) {
	// Physical LapRF 8-Way firmware places RTC_TIME (0x02) BEFORE DETECTION_NUMBER (0x21)
	// and DETECTION_PEAK_HEIGHT (0x22, uint16) inside 0xDA09 packets.
	var got []laprf.ClientPassingEvent
	cli := laprf.NewClient(laprf.ClientHooks{
		NowUs: func() uint64 { return 5_000_000 },
		OnPassing: func(ev laprf.ClientPassingEvent) {
			got = append(got, ev)
		},
	})

	pkt := &laprf.Packet{Type: laprf.RecordDetection}
	pkt.AppendUint8(0x01, 2)           // PILOT_ID = slot 2
	pkt.AppendUint32(0x20, 0x12345678) // DECODER_ID
	pkt.AppendUint64(0x02, 4_950_000)  // RTC_TIME before 0x21 & 0x22
	pkt.AppendUint32(0x21, 19)         // DETECTION_NUMBER
	pkt.AppendUint16(0x22, 1345)       // DETECTION_PEAK_HEIGHT (uint16)
	pkt.AppendUint16(0x23, 0)          // DETECTION_FLAGS

	cli.Feed(pkt.Encode())

	if len(got) != 1 {
		t.Fatalf("expected 1 decoded passing event, got %d", len(got))
	}
	if got[0].SlotIndex != 2 || got[0].PassingNumber != 19 || got[0].PeakHeight != 1345 {
		t.Fatalf("unexpected decoded passing fields: %+v", got[0])
	}
}
