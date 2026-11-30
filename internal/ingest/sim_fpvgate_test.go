package ingest

import (
	"testing"

	"slaprf/internal/domain"
	"slaprf/internal/tracker"
)

func TestSimFPVGateNetworkAndUSBLifecycleAndLapScoring(t *testing.T) {
	eng := tracker.NewEngine()
	sim := NewTrackSimulator(eng)
	eng.SetTimingHardwareMode(domain.HardwareModeFPVGate, true)
	sim.SyncHardwareMode()

	snap := sim.Snapshot()
	if len(snap.FPVGateUnits) != 2 {
		t.Fatalf("expected 2 default FPVGate units (F1, F2), got %d", len(snap.FPVGateUnits))
	}
	if snap.FPVGateUnits[0].Label != "F1" || snap.FPVGateUnits[0].Connected || !snap.FPVGateUnits[0].MirrorRace {
		t.Fatalf("expected F1 disconnected with MirrorRace=true by default, got %+v", snap.FPVGateUnits[0])
	}
	if snap.FPVGateUnits[1].Label != "F2" || snap.FPVGateUnits[1].Connected || snap.FPVGateUnits[1].MirrorRace {
		t.Fatalf("expected F2 disconnected with MirrorRace=false by default, got %+v", snap.FPVGateUnits[1])
	}

	found := sim.DiscoverSimFPVGateUnits()
	if len(found) != 2 {
		t.Fatalf("expected 2 discovered FPVGate units, got %d", len(found))
	}

	// Connect F1 (192.168.7.1:80, 8-node 10-bit C5) and F2 (192.168.1.102:80), bind F2 to Split gate
	if _, err := sim.ApplyFPVGateAction(SimFPVGateActionRequest{
		Action: "connect-host",
		Host:   "192.168.7.1",
		Port:   80,
	}); err != nil {
		t.Fatalf("connect-host F1 failed: %v", err)
	}
	if _, err := sim.ApplyFPVGateAction(SimFPVGateActionRequest{
		Action: "connect-host",
		Host:   "192.168.1.102",
		Port:   80,
	}); err != nil {
		t.Fatalf("connect-host F2 failed: %v", err)
	}
	if _, err := eng.AddGate("Back Split", 3); err != nil {
		t.Fatalf("AddGate(F2) failed: %v", err)
	}

	eng.SetRaceArmed(true)
	for i := 0; i < 1250; i++ {
		eng.AdvanceVirtualClockUs(20_000)
		sim.step(0.020)
	}

	_, gates, laps, _, _ := eng.StateSnapshot()
	if len(gates) != 2 || gates[0].LastRSSI[0] < 10 || gates[0].LastRSSI[0] > 255 {
		t.Fatalf("expected 0..255 RSSI on F1 Gate 1, got %+v", gates)
	}
	if len(laps) == 0 {
		t.Fatalf("expected simulated drones to score multi-gate laps through F1+F2")
	}
	if len(laps[0].Sectors) != 2 {
		t.Fatalf("expected 2 sector splits across F1 + F2, got %+v", laps[0].Sectors)
	}

	// Switch to FPVGate (USB) C5MK serial mode and verify SIM-FG-USB1 scores laps & supports 0..255 scan
	eng.SetTimingHardwareMode(domain.HardwareModeFPVGateUSB, true)
	sim.SyncHardwareMode()
	if _, err := sim.ApplyFPVGateAction(SimFPVGateActionRequest{
		Action:   "connect-port",
		PortName: "SIM-FG-USB1",
	}); err != nil {
		t.Fatalf("connect-port SIM-FG-USB1 failed: %v", err)
	}

	eng.SetRaceArmed(true)
	for i := 0; i < 1250; i++ {
		eng.AdvanceVirtualClockUs(20_000)
		sim.step(0.020)
	}
	_, _, usbLaps, _, _ := eng.StateSnapshot()
	if len(usbLaps) == 0 {
		t.Fatalf("expected FPVGate USB mode to score laps cleanly")
	}
}
