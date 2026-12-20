package tracker

import (
	"errors"
	"testing"

	"slaprf/internal/domain"
)

func TestGateThresholdOverridesPilotDefault(t *testing.T) {
	e := NewEngine()
	pilot := e.pilots[0] // enter -58, exit -68 by default
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{GateID: 2, SlotIndex: pilot.SlotIndex, EnterDbm: -50}}); err != nil {
		t.Fatal(err)
	}
	g2 := gateByID(t, e, 2)
	enter, exit := thresholdsFor(&g2, 0, pilot)
	if enter != -50 || exit != -50-(pilot.EnterThreshold-pilot.ExitThreshold) {
		t.Fatalf("gate 2: got enter %v exit %v", enter, exit)
	}
	// Other gates keep the pilot's own threshold.
	g1 := gateByID(t, e, 1)
	if enter, _ := thresholdsFor(&g1, 0, pilot); enter != pilot.EnterThreshold {
		t.Fatalf("gate 1 should use the pilot default, got %v", enter)
	}
}

func TestGateThresholdClearAndClamp(t *testing.T) {
	e := NewEngine()
	slot := e.pilots[1].SlotIndex
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{GateID: 3, SlotIndex: slot, EnterDbm: -5}}); err != nil {
		t.Fatal(err)
	}
	if got := gateByID(t, e, 3).EnterThresholds[1]; got != domain.MaxThresholdDbm {
		t.Fatalf("expected clamp to %v, got %v", domain.MaxThresholdDbm, got)
	}
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{GateID: 3, SlotIndex: slot, EnterDbm: 0}}); err != nil {
		t.Fatal(err)
	}
	if got := gateByID(t, e, 3).EnterThresholds[1]; got != 0 {
		t.Fatalf("expected override cleared, got %v", got)
	}
}

func TestGateThresholdsAllOrNothing(t *testing.T) {
	e := NewEngine()
	slot := e.pilots[0].SlotIndex
	err := e.SetGateThresholds([]domain.GateThresholdUpdate{
		{GateID: 1, SlotIndex: slot, EnterDbm: -40},
		{GateID: 99, SlotIndex: slot, EnterDbm: -40},
	})
	if !errors.Is(err, ErrUnknownGate) {
		t.Fatalf("expected ErrUnknownGate, got %v", err)
	}
	if got := gateByID(t, e, 1).EnterThresholds[0]; got != 0 {
		t.Fatalf("nothing should be applied when one update is invalid, got %v", got)
	}
}

func TestGateDualEnterAndExitThresholds(t *testing.T) {
	e := NewEngine()
	pilot := e.pilots[0]
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    1,
		SlotIndex: pilot.SlotIndex,
		EnterDbm:  -52,
		ExitDbm:   -64,
	}}); err != nil {
		t.Fatal(err)
	}
	g1 := gateByID(t, e, 1)
	enter, exit := thresholdsFor(&g1, 0, pilot)
	if enter != -52 || exit != -64 {
		t.Fatalf("expected enter -52 exit -64, got enter %v exit %v", enter, exit)
	}

	// Exit threshold above (enter - 2 dB) is clamped to maintain hysteresis.
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    1,
		SlotIndex: pilot.SlotIndex,
		EnterDbm:  -52,
		ExitDbm:   -50,
	}}); err != nil {
		t.Fatal(err)
	}
	g1 = gateByID(t, e, 1)
	enter, exit = thresholdsFor(&g1, 0, pilot)
	if enter != -52 || exit != -54 {
		t.Fatalf("expected clamped exit -54, got enter %v exit %v", enter, exit)
	}
}

func TestRotorHazardDbmThresholdScaling(t *testing.T) {
	if got := dbmToRHEnter(-58); got != 95 {
		t.Fatalf("dbmToRHEnter(-58) = %v, want 95", got)
	}
	if got := dbmToRHExit(-68, 95); got != 70 {
		t.Fatalf("dbmToRHExit(-68, 95) = %v, want 70", got)
	}

	// Pilot with custom dBm thresholds and no explicit RH thresholds scales into 0..255.
	pilot := domain.PilotSlot{
		SlotIndex:      1,
		EnterThreshold: -50, // 95 + (-50+58)*2.5 = 115
		ExitThreshold:  -60, // 95 + (-60+58)*2.5 = 90
	}
	enter, exit := rhThresholdsFor(nil, 0, pilot)
	if enter != 115 || exit != 90 {
		t.Fatalf("rhThresholdsFor scaled dBm = (%v, %v), want (115, 90)", enter, exit)
	}

	// SetGateThresholds in RotorHazard mode scales negative dBm inputs to 0..255.
	e := NewEngine()
	e.SetTimingHardwareMode(domain.HardwareModeRotorHazard, true)
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    1,
		SlotIndex: pilot.SlotIndex,
		EnterDbm:  -52, // 95 + 6*2.5 = 110
		ExitDbm:   -62, // 95 - 4*2.5 = 85
	}}); err != nil {
		t.Fatal(err)
	}
	g1 := gateByID(t, e, 1)
	enter, exit = rhThresholdsFor(&g1, 0, pilot)
	if enter != 110 || exit != 85 {
		t.Fatalf("expected RH scaled gate thresholds (110, 85), got (%v, %v)", enter, exit)
	}
}

func TestGlobalAllVsPilotCustomThresholdInheritanceAndReset(t *testing.T) {
	e := NewEngine()
	p0 := e.pilots[0]
	p1 := e.pilots[1]

	// 1. Set gate-wide "All pilots" threshold (`SlotIndex == 0`): applies to every pilot, no custom flags.
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    1,
		SlotIndex: 0,
		EnterDbm:  -44,
		ExitDbm:   -58,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(All): %v", err)
	}
	g1 := gateByID(t, e, 1)
	if en0, ex0 := thresholdsFor(&g1, 0, p0); en0 != -44 || ex0 != -58 {
		t.Fatalf("expected p0 on All (-44, -58), got (%v, %v)", en0, ex0)
	}
	if en1, ex1 := thresholdsFor(&g1, 1, p1); en1 != -44 || ex1 != -58 {
		t.Fatalf("expected p1 on All (-44, -58), got (%v, %v)", en1, ex1)
	}
	if g1.PilotCustomThresholds[0] || g1.PilotCustomThresholds[1] {
		t.Fatalf("expected zero custom flags after All update, got %v", g1.PilotCustomThresholds[:4])
	}

	// 2. Override p1 individually -> p1 uses (-50, -62) & gets custom flag, while p0 stays on (-44, -58).
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    1,
		SlotIndex: p1.SlotIndex,
		EnterDbm:  -50,
		ExitDbm:   -62,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(p1 custom): %v", err)
	}
	g1 = gateByID(t, e, 1)
	if !g1.PilotCustomThresholds[1] || g1.PilotCustomThresholds[0] {
		t.Fatalf("expected only p1 custom=true, got p0=%v p1=%v", g1.PilotCustomThresholds[0], g1.PilotCustomThresholds[1])
	}
	if en0, ex0 := thresholdsFor(&g1, 0, p0); en0 != -44 || ex0 != -58 {
		t.Fatalf("expected p0 still on All (-44, -58), got (%v, %v)", en0, ex0)
	}
	if en1, ex1 := thresholdsFor(&g1, 1, p1); en1 != -50 || ex1 != -62 {
		t.Fatalf("expected p1 custom (-50, -62), got (%v, %v)", en1, ex1)
	}

	// 3. Reset p1 (`EnterDbm: 0, ExitDbm: 0`) -> clears custom flag and falls right back to global All (-44, -58)!
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    1,
		SlotIndex: p1.SlotIndex,
		EnterDbm:  0,
		ExitDbm:   0,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(p1 reset to All): %v", err)
	}
	g1 = gateByID(t, e, 1)
	if g1.PilotCustomThresholds[1] {
		t.Fatalf("expected p1 custom=false after Reset to All")
	}
	if en1, ex1 := thresholdsFor(&g1, 1, p1); en1 != -44 || ex1 != -58 {
		t.Fatalf("expected p1 restored to All (-44, -58), got (%v, %v)", en1, ex1)
	}

	// 4. Customize p1 again, then adjust All (`SlotIndex == 0`) -> updates non-custom p0 while preserving p1's custom override!
	_ = e.SetGateThresholds([]domain.GateThresholdUpdate{{GateID: 1, SlotIndex: p1.SlotIndex, EnterDbm: -51, ExitDbm: -63}})
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    1,
		SlotIndex: 0,
		EnterDbm:  -42,
		ExitDbm:   -56,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(All override): %v", err)
	}
	g1 = gateByID(t, e, 1)
	if !g1.PilotCustomThresholds[1] {
		t.Fatalf("expected All adjustment to preserve p1 custom flag")
	}
	if en0, ex0 := thresholdsFor(&g1, 0, p0); en0 != -42 || ex0 != -56 {
		t.Fatalf("expected non-custom p0 updated by All (-42, -56), got (%v, %v)", en0, ex0)
	}
	if en1, ex1 := thresholdsFor(&g1, 1, p1); en1 != -51 || ex1 != -63 {
		t.Fatalf("expected custom p1 preserved (-51, -63), got (%v, %v)", en1, ex1)
	}
}

func TestGateThresholdsRemainStaticDuringLivePasses(t *testing.T) {
	e := NewEngine()
	p0 := e.pilots[0]
	p1 := e.pilots[1]

	// Set a one-click Calibrate threshold (`Auto: true`) on p1 while leaving p0 at default (-58 / -68).
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    1,
		SlotIndex: p1.SlotIndex,
		EnterDbm:  -52,
		ExitDbm:   -62,
		Auto:      true,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(p1 auto): %v", err)
	}

	gBefore := gateByID(t, e, 1)
	timerID := gBefore.AssignedTimerID

	// Stream 60 seconds of 50 Hz telemetry containing weak (-66 dBm) passes on p0 and loud (-34 dBm)
	// passes on p1; neither default nor calibrated Enter/Exit thresholds may drift in the background.
	var seq uint32
	for ms := uint64(0); ms <= 60_000; ms += 20 {
		seq++
		var rssi [domain.MaxPilotPoolSize]float32
		for i := range rssi {
			rssi[i] = -92
		}
		cycleMs := ms % 8_000
		if cycleMs >= 1_800 && cycleMs <= 2_400 {
			rssi[0] = -66 // weak non-gate pass below default -58 dBm
			rssi[1] = -34 // loud close pass above calibrated -52 dBm
		}
		e.IngestTelemetryFrame(domain.TimerTelemetryFrame{
			TimerID:       timerID,
			SeqNum:        seq,
			TimestampUs:   ms * 1000,
			NoiseFloorDbm: -92,
			RSSI:          rssi,
		})
	}

	gAfter := gateByID(t, e, 1)
	if gAfter.EnterThresholds[0] != 0 || gAfter.ExitThresholds[0] != 0 {
		t.Fatalf("expected p0 thresholds to stay unset (0/0), got (%v, %v)", gAfter.EnterThresholds[0], gAfter.ExitThresholds[0])
	}
	if en0, ex0 := thresholdsFor(&gAfter, 0, p0); en0 != p0.EnterThreshold || ex0 != p0.ExitThreshold {
		t.Fatalf("expected p0 effective thresholds (%v, %v), got (%v, %v)", p0.EnterThreshold, p0.ExitThreshold, en0, ex0)
	}
	if en1, ex1 := thresholdsFor(&gAfter, 1, p1); en1 != -52 || ex1 != -62 {
		t.Fatalf("expected p1 one-click calibrated thresholds to remain static at (-52, -62), got (%v, %v)", en1, ex1)
	}
}

func TestAllTimersThresholdsOverrideAndResetPerTimer(t *testing.T) {
	e := NewEngine()
	p0 := e.pilots[0]
	p1 := e.pilots[1]

	// 1. Pre-customize individual timer 2 (`GateID == 2`, `SlotIndex == 0`).
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    2,
		SlotIndex: 0,
		EnterDbm:  -52,
		ExitDbm:   -62,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(gate 2 initial): %v", err)
	}
	if !gateByID(t, e, 2).ThresholdsOverridden {
		t.Fatalf("expected gate 2 ThresholdsOverridden=true before All timers override")
	}

	// 2. Set All timers + All pilots (`GateID == 0`, `SlotIndex == 0`) -> overwrites every timer and clears override flags.
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    0,
		SlotIndex: 0,
		EnterDbm:  -60,
		ExitDbm:   -70,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(All timers + All pilots): %v", err)
	}
	rules := e.Rules()
	if rules.GlobalEnterThreshold != -60 || rules.GlobalExitThreshold != -70 {
		t.Fatalf("expected track-wide baseline (-60, -70) on rules, got (%v, %v)", rules.GlobalEnterThreshold, rules.GlobalExitThreshold)
	}
	for _, g := range e.gates {
		if g.GlobalEnterThreshold != -60 || g.GlobalExitThreshold != -70 {
			t.Fatalf("gate %d expected (-60, -70), got (%v, %v)", g.GateID, g.GlobalEnterThreshold, g.GlobalExitThreshold)
		}
		if g.ThresholdsOverridden {
			t.Fatalf("gate %d expected ThresholdsOverridden=false after All timers set", g.GateID)
		}
	}

	// 3. Updating non-threshold timing rules (`MinLapSec`) preserves the All timers threshold baseline.
	updatedRules := e.SetRules(domain.TimingRules{
		MinLapSec:        8,
		MaxLapSec:        120,
		MinCrossingSec:   0.14,
		BeepMode:         domain.BeepModePeak,
		RfSensitivityPct: 50,
	})
	if updatedRules.GlobalEnterThreshold != -60 || updatedRules.GlobalExitThreshold != -70 {
		t.Fatalf("expected SetRules to preserve track-wide baseline (-60, -70), got (%v, %v)", updatedRules.GlobalEnterThreshold, updatedRules.GlobalExitThreshold)
	}

	// 4. Fine-tune individual timer 2 (`GateID == 2`, `SlotIndex == 0`) -> sets ThresholdsOverridden=true only on gate 2.
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    2,
		SlotIndex: 0,
		EnterDbm:  -54,
		ExitDbm:   -64,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(gate 2 override): %v", err)
	}
	if !gateByID(t, e, 2).ThresholdsOverridden {
		t.Fatalf("expected gate 2 ThresholdsOverridden=true after per-timer override")
	}
	if gateByID(t, e, 1).ThresholdsOverridden {
		t.Fatalf("expected gate 1 ThresholdsOverridden=false")
	}

	// 5. Reset individual timer 2 (`EnterDbm == 0, ExitDbm == 0`) -> restores gate 2 to All timers (-60 / -70) and clears override!
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    2,
		SlotIndex: 0,
		EnterDbm:  0,
		ExitDbm:   0,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(gate 2 reset to All timers): %v", err)
	}
	g2Restored := gateByID(t, e, 2)
	if g2Restored.ThresholdsOverridden {
		t.Fatalf("expected gate 2 ThresholdsOverridden=false after reset to All timers")
	}
	if g2Restored.GlobalEnterThreshold != -60 || g2Restored.GlobalExitThreshold != -70 {
		t.Fatalf("expected gate 2 restored to All timers (-60, -70), got (%v, %v)", g2Restored.GlobalEnterThreshold, g2Restored.GlobalExitThreshold)
	}

	// 6. Override timer 2 again, then set All timers + All pilots to (-62, -72) -> overwrites timer 2 and clears override.
	_ = e.SetGateThresholds([]domain.GateThresholdUpdate{{GateID: 2, SlotIndex: 0, EnterDbm: -50, ExitDbm: -60}})
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    0,
		SlotIndex: 0,
		EnterDbm:  -62,
		ExitDbm:   -72,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(All timers overwrite): %v", err)
	}
	g2Overwritten := gateByID(t, e, 2)
	if g2Overwritten.ThresholdsOverridden || g2Overwritten.GlobalEnterThreshold != -62 || g2Overwritten.GlobalExitThreshold != -72 {
		t.Fatalf("expected gate 2 overwritten to (-62, -72) with ThresholdsOverridden=false, got %+v", g2Overwritten)
	}

	// 7. Single-pilot (`p1`) All timers (`GateID == 0`) -> per-timer override (`GateID == 2`) -> reset (`GateID == 2`).
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    0,
		SlotIndex: p1.SlotIndex,
		EnterDbm:  -55,
		ExitDbm:   -65,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(All timers + p1): %v", err)
	}
	if gateByID(t, e, 2).PilotThresholdsOverridden[1] {
		t.Fatalf("expected PilotThresholdsOverridden[1]=false after All timers set for p1")
	}
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    2,
		SlotIndex: p1.SlotIndex,
		EnterDbm:  -48,
		ExitDbm:   -58,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(gate 2 + p1 override): %v", err)
	}
	g2P1 := gateByID(t, e, 2)
	if !g2P1.PilotThresholdsOverridden[1] {
		t.Fatalf("expected gate 2 PilotThresholdsOverridden[1]=true after per-timer override")
	}
	if en0, ex0 := thresholdsFor(&g2P1, 0, p0); en0 != -62 || ex0 != -72 {
		t.Fatalf("expected p0 unaffected at (-62, -72), got (%v, %v)", en0, ex0)
	}
	if err := e.SetGateThresholds([]domain.GateThresholdUpdate{{
		GateID:    2,
		SlotIndex: p1.SlotIndex,
		EnterDbm:  0,
		ExitDbm:   0,
	}}); err != nil {
		t.Fatalf("SetGateThresholds(gate 2 + p1 reset): %v", err)
	}
	g2P1Reset := gateByID(t, e, 2)
	if g2P1Reset.PilotThresholdsOverridden[1] {
		t.Fatalf("expected gate 2 PilotThresholdsOverridden[1]=false after reset")
	}
	if en1, ex1 := thresholdsFor(&g2P1Reset, 1, p1); en1 != -55 || ex1 != -65 {
		t.Fatalf("expected p1 at gate 2 restored to p1 All timers (-55, -65), got (%v, %v)", en1, ex1)
	}
}



