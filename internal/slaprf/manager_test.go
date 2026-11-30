package slaprf

import (
	"context"
	"encoding/binary"
	"testing"

	"slaprf/internal/domain"
	"slaprf/internal/firmware"
	"slaprf/internal/ingest"
	"slaprf/internal/tracker"
)

type stubTransport struct{}

func (stubTransport) Name() string                                          { return "usb" }
func (stubTransport) Traits() Traits                                        { return Traits{DefaultSweepHz: 100} }
func (stubTransport) ValidateTarget(raw string) (string, error)             { return raw, nil }
func (stubTransport) TargetFingerprint(string) (string, bool)               { return "", false }
func (stubTransport) CanonicalTarget(string) string                         { return "" }
func (stubTransport) Discover(context.Context, bool) ([]PortInfo, error)    { return nil, nil }
func (stubTransport) Open(context.Context, string, func(string)) (firmware.SerialPort, error) {
	return nil, nil
}

func TestHealHubChannelsIfDrifted(t *testing.T) {
	eng := tracker.NewRealEngine()
	// Configure only Pilot 1 on R7 (5880 MHz), slots 2..8 disabled.
	for slot := 1; slot <= 4; slot++ {
		en := slot == 1
		ch := uint8(0)
		if slot == 1 {
			ch = 7
		}
		if err := eng.UpdatePilotSlot(domain.PilotSlot{
			SlotIndex: slot,
			Band:      domain.BandRaceband,
			Channel:   ch,
			Enabled:   en,
		}); err != nil {
			t.Fatalf("UpdatePilotSlot(%d): %v", slot, err)
		}
	}

	hubRx := ingest.NewHubFrameDecoder(eng)
	mgr := NewManager(Config{
		Transport:       stubTransport{},
		Timers:          NewKnownTimerRegistry(nil),
		Engine:          eng,
		HubRx:           hubRx,
		SkipHubOutbound: true,
	})
	defer mgr.Close()
	mgr.SetActive(true, false)

	var pushed [][8]uint16
	hubRx.SetOutboundSender(func(pkt []byte) {
		if len(pkt) == ingest.ChannelsFrameLen && pkt[0] == 0xC5 && pkt[1] == 0x5E {
			var freqs [8]uint16
			for i := 0; i < 8; i++ {
				freqs[i] = binary.LittleEndian.Uint16(pkt[2+i*2 : 4+i*2])
			}
			pushed = append(pushed, freqs)
		}
	})

	slot0 := mgr.slots[0]

	// 1. Matching STATUS? (chanMask=1, freqs[0]=5880, rf.enabled=true) must NOT re-push.
	mgr.healHubChannelsIfDrifted(slot0, map[string]any{
		"role":           1,
		"scanLive":       false,
		"freqsTemporary": false,
		"chanMask":       1,
		"freqs":          []any{5880, 5695, 5732, 5769, 5806, 5843, 5880, 5917},
		"rf":             map[string]any{"enabled": true},
	}, 10_000)
	if len(pushed) != 0 {
		t.Fatalf("expected 0 pushes on matching status, got %d", len(pushed))
	}

	// 2. Temporary console override or live spectrum scan must NOT be overwritten.
	mgr.healHubChannelsIfDrifted(slot0, map[string]any{
		"role":           1,
		"scanLive":       false,
		"freqsTemporary": true,
		"chanMask":       255,
		"freqs":          []any{5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917},
	}, 11_000)
	mgr.healHubChannelsIfDrifted(slot0, map[string]any{
		"role":           1,
		"scanLive":       true,
		"freqsTemporary": false,
		"chanMask":       255,
		"freqs":          []any{5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917},
	}, 12_000)
	if len(pushed) != 0 {
		t.Fatalf("expected 0 pushes during freqsTemporary/scanLive, got %d", len(pushed))
	}

	// 3. Rebooted or drifted Hub reporting default flash frequencies (chanMask=255, freqs[0]=5658)
	// must self-heal immediately and throttle within 1500 ms.
	driftedStatus := map[string]any{
		"role":           1,
		"scanLive":       false,
		"freqsTemporary": false,
		"chanMask":       255,
		"freqs":          []any{5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917},
		"rf":             map[string]any{"enabled": true},
	}
	mgr.healHubChannelsIfDrifted(slot0, driftedStatus, 15_000)
	if len(pushed) != 1 || pushed[0][0] != 5880 || pushed[0][1] != 0 {
		t.Fatalf("expected 1 corrective push of [5880,0,...], got %v", pushed)
	}
	mgr.healHubChannelsIfDrifted(slot0, driftedStatus, 15_500)
	if len(pushed) != 1 {
		t.Fatalf("expected heal throttle within 1500 ms, got %d pushes", len(pushed))
	}
	mgr.healHubChannelsIfDrifted(slot0, driftedStatus, 17_000)
	if len(pushed) != 2 {
		t.Fatalf("expected second heal after 1500 ms when still drifted, got %d pushes", len(pushed))
	}
}
