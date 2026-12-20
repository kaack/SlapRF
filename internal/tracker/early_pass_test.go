package tracker

import (
	"strings"
	"testing"

	"slaprf/internal/domain"
)

func TestLingeringIndoorPassFlashesOpcodeCrossImmediatelyBeforeLapCompletes(t *testing.T) {
	e := NewEngine()
	var sent []string
	e.SetELRSHubSender(func(cmd string) bool {
		sent = append(sent, cmd)
		return true
	})

	// Bind the Start/Finish gate to Timer 1 and configure Pilot #4 (Tomy) with 0% Indoor Whoop thresholds.
	pilots, gates, _, _, _ := e.StateSnapshot()
	var sfGate domain.TrackGate
	for _, g := range gates {
		if g.Role == domain.GateRoleStartFinish {
			sfGate = g
			break
		}
	}
	timer1 := uint8(1)
	enterThr := float32(-83.8)
	exitThr := float32(-86.9)
	if err := e.UpdateGate(domain.GateUpdate{
		GateID:          sfGate.GateID,
		Name:            sfGate.Name,
		Role:            domain.GateRoleStartFinish,
		AssignedTimerID: &timer1,
	}); err != nil {
		t.Fatalf("UpdateGate failed: %v", err)
	}

	for _, p := range pilots {
		if p.SlotIndex == 4 {
			p.Callsign = "Tomy"
			p.Enabled = true
			p.Band = domain.BandRaceband
			p.Channel = 7
			p.FrequencyMHz = 5880
			p.EnterThreshold = enterThr
			p.ExitThreshold = exitThr
			p.ELRSGogglesUID = "44F381E29B0D"
			if err := e.UpdatePilotSlot(p); err != nil {
				t.Fatalf("UpdatePilotSlot(4) failed: %v", err)
			}
		} else if p.Enabled {
			p.Enabled = false
			_ = e.UpdatePilotSlot(p)
		}
	}
	// Pin per-pilot custom thresholds on the Start/Finish gate.
	e.mu.Lock()
	for gi := range e.gates {
		if e.gates[gi].GateID == sfGate.GateID {
			e.gates[gi].EnterThresholds[3] = enterThr
			e.gates[gi].ExitThresholds[3] = exitThr
			e.gates[gi].PilotCustomThresholds[3] = true
		}
	}
	e.mu.Unlock()

	rules := e.Rules()
	rules.MinLapSec = 5.0
	rules.MinCrossingSec = 0.12
	rules.BeepMode = domain.BeepModePeak
	rules.BeepOnCross = true
	rules.RfSensitivityPct = 0
	e.SetRules(rules)

	feedFrame := func(tsUs uint64, rssiDbm float32) {
		var r [domain.MaxPilotPoolSize]float32
		for i := range r {
			r[i] = -95.0
		}
		r[3] = rssiDbm
		e.IngestTelemetryFrame(domain.TimerTelemetryFrame{
			TimerID:     1,
			TimestampUs: tsUs,
			RSSI:        r,
		})
	}

	// Warm baseline at -89 dBm for 300 ms.
	ts := uint64(1_000_000)
	for step := 0; step < 30; step++ {
		feedFrame(ts, -89.0)
		ts += 10_000
	}
	sent = nil

	// Pass 0 (starts lap clock): climbs to -73.8 dBm in 120 ms, turns down, then lingers 1.1 s above exit (-86.9 dBm).
	pass0FlashStep := -1
	for step := 0; step < 140; step++ {
		var dbm float32
		switch {
		case step < 12:
			dbm = -84.0 + float32(step)*0.9
		case step < 18:
			dbm = -73.8 - float32(step-12)*0.7
		case step < 120:
			dbm = -78.0 - float32(step-18)*0.03 // slow indoor reflection plateau above -81.1 dBm until step 120
		default:
			dbm = -89.0
		}
		before := len(sent)
		feedFrame(ts, dbm)
		if pass0FlashStep < 0 && len(sent) > before {
			for _, cmd := range sent[before:] {
				if cmd == "ELRSOSD 08 07" {
					pass0FlashStep = step
				}
			}
		}
		ts += 10_000
	}
	if pass0FlashStep < 0 || pass0FlashStep > 30 {
		t.Fatalf("expected instant OpcodeCross (ELRSOSD 08 07) within first 300ms of lingering Pass 0, got step=%d (sent=%v)", pass0FlashStep, sent)
	}
	crossCount := 0
	for _, cmd := range sent {
		if cmd == "ELRSOSD 08 07" {
			crossCount++
		}
	}
	if crossCount != 1 {
		t.Fatalf("expected exactly 1 OpcodeCross on Pass 0 (no duplicate on exit), got %d (%v)", crossCount, sent)
	}

	// Short pass 2.5 s later (< 5.0 s MinLapSec): MUST NOT send OpcodeCross!
	for step := 0; step < 110; step++ {
		feedFrame(ts, -89.0)
		ts += 10_000
	}
	sent = nil
	for step := 0; step < 45; step++ {
		dbm := float32(-89.0)
		if step >= 5 && step < 25 {
			dbm = -74.0
		}
		feedFrame(ts, dbm)
		ts += 10_000
	}
	for _, cmd := range sent {
		if strings.HasSuffix(cmd, " 07") {
			t.Fatalf("short pass (< MinLapSec) must NOT send OpcodeCross, got %v", sent)
		}
	}

	// Advance past 5.0 s MinLapSec + shallow < +1.8 dB ripple (-82.8 dBm vs -83.8 enter): MUST NOT send OpcodeCross!
	for step := 0; step < 450; step++ {
		feedFrame(ts, -89.0)
		ts += 10_000
	}
	sent = nil
	for step := 0; step < 30; step++ {
		dbm := float32(-89.0)
		if step >= 5 && step < 20 {
			dbm = -82.8
		}
		feedFrame(ts, dbm)
		ts += 10_000
	}
	if len(sent) != 0 {
		t.Fatalf("shallow +1.0 dB noise ripple must NOT send OpcodeCross, got %v", sent)
	}

	// Lap 1 lingering indoor pass (~1.3 s above exit): regular laps MUST NOT flash `ELRSOSD 08 07`,
	// and MUST emit `ELRSOSD 08 20 ...` directly!
	sent = nil
	flashStep := -1
	lapStep := -1
	for step := 0; step < 145; step++ {
		var dbm float32
		switch {
		case step < 12:
			dbm = -84.0 + float32(step)*0.9
		case step < 18:
			dbm = -73.8 - float32(step-12)*0.7
		case step < 120:
			dbm = -78.0 - float32(step-18)*0.03 // slow indoor reflection plateau above -81.1 dBm until step 120
		default:
			dbm = -89.0
		}
		before := len(sent)
		feedFrame(ts, dbm)
		for _, cmd := range sent[before:] {
			if cmd == "ELRSOSD 08 07" && flashStep < 0 {
				flashStep = step
			}
			if strings.HasPrefix(cmd, "ELRSOSD 08 20 ") && lapStep < 0 {
				lapStep = step
			}
		}
		ts += 10_000
	}
	if flashStep >= 0 {
		t.Fatalf("regular Lap 1 must NOT send OpcodeCross (ELRSOSD 08 07), got flashStep=%d (sent=%v)", flashStep, sent)
	}
	if lapStep < 0 {
		t.Fatalf("expected Lap 1 OpcodeLap (ELRSOSD 08 20 ...), got sent=%v", sent)
	}

	// Lap 2 realistic +4.3 dB pass (-79.5 dBm peak, ~245 ms above enter, ~1.7 dB*s area, matching ev=1010):
	// MUST emit ONLY OpcodeLap (0x20), with NO OpcodeCross (0x07)!
	for step := 0; step < 520; step++ {
		feedFrame(ts, -89.0)
		ts += 10_000
	}
	sent = nil
	for step := 0; step < 55; step++ {
		var dbm float32 = -89.0
		switch {
		case step >= 5 && step < 15:
			dbm = -83.5 + float32(step-5)*0.44 // climbs to -79.5 dBm
		case step >= 15 && step < 32:
			dbm = -79.5 - float32(step-15)*0.22 // holds above enter ~240 ms (> 1.44 dB*s)
		case step >= 32 && step < 42:
			dbm = -83.3 - float32(step-32)*0.45 // exits below -86.9 dBm
		}
		feedFrame(ts, dbm)
		ts += 10_000
	}
	hasCross := false
	hasLap := false
	for _, cmd := range sent {
		if cmd == "ELRSOSD 08 07" {
			hasCross = true
		}
		if strings.HasPrefix(cmd, "ELRSOSD 08 20 00") {
			hasLap = true
		}
	}
	if hasCross || !hasLap {
		t.Fatalf("regular Lap 2 must emit ONLY OpcodeLap (no OpcodeCross), got %v", sent)
	}

	// Lap 3 brisk pass where candidate completes without tripping early_pass energy gate first
	// (reproduces Lap #209/#210 engine.go fallback bug): MUST STILL emit ONLY OpcodeLap, zero OpcodeCross!
	for step := 0; step < 520; step++ {
		feedFrame(ts, -89.0)
		ts += 10_000
	}
	sent = nil
	for step := 0; step < 32; step++ {
		var dbm float32 = -89.0
		if step >= 4 && step < 17 {
			// +2.3 dB pass (~130 ms above enter, ~0.58 dB*s early area < 0.72 dB*s early gate, full area > 1.44 dB*s)
			dbm = -81.4
		} else if step >= 17 && step < 25 {
			dbm = -85.0
		}
		feedFrame(ts, dbm)
		ts += 10_000
	}
	for _, cmd := range sent {
		if cmd == "ELRSOSD 08 07" {
			t.Fatalf("brisk regular Lap 3 must NEVER emit fallback OpcodeCross in engine.go, got %v", sent)
		}
	}
}
