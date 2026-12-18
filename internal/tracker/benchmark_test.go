package tracker_test

import (
	"math"
	"testing"

	"slaprf/internal/domain"
	"slaprf/internal/tracker"
)

func TestBenchmarkCoordinator_MatchedLapsAndMisses(t *testing.T) {
	prim := tracker.NewRealEngine()
	bc := tracker.NewBenchmarkCoordinator(prim)

	en := true
	refMode := domain.HardwareModeLapRF
	snap := bc.SetConfig(&en, &refMode)
	if !snap.Enabled || snap.ReferenceMode != domain.HardwareModeLapRF {
		t.Fatalf("unexpected initial benchmark config: %+v", snap)
	}

	// Register Gate 1 on primary (SlapRF H1) and Gate 1 on reference (LapRF L1).
	if _, err := prim.RegisterTimerHello("A1B2C3D4", true, "H1"); err != nil {
		t.Fatalf("RegisterTimerHello: %v", err)
	}
	prim.EnsureSingleBenchmarkGate()
	bc.RefEngine().EnsureLapRFTimerRegistered(2, "L1", 12100, true)

	// Threshold updates on reference must NOT mutate primary pilot thresholds.
	newLaprfThr := float32(950)
	bc.UpdateThresholds(1, nil, nil, &newLaprfThr, nil, nil)
	primPilots, _, _, _, _ := prim.StateSnapshot()
	refPilots, _, _, _, _ := bc.RefEngine().StateSnapshot()
	if primPilots[0].LapRFThreshold == 950 {
		t.Fatalf("expected primary LapRFThreshold untouched, got %v", primPilots[0].LapRFThreshold)
	}
	if refPilots[0].LapRFThreshold != 950 {
		t.Fatalf("expected reference LapRFThreshold=950, got %v", refPilots[0].LapRFThreshold)
	}

	// Mirroring frequency edits from primary must preserve reference custom threshold (950).
	updatedPilot := primPilots[0]
	updatedPilot.Channel = 2
	updatedPilot.FrequencyMHz = 5695
	if err := prim.UpdatePilotSlot(updatedPilot); err != nil {
		t.Fatalf("UpdatePilotSlot: %v", err)
	}
	refPilotsAfter, _, _, _, _ := bc.RefEngine().StateSnapshot()
	if refPilotsAfter[0].FrequencyMHz != 5695 || refPilotsAfter[0].LapRFThreshold != 950 {
		t.Fatalf("expected mirrored freq 5695 and preserved threshold 950, got %+v", refPilotsAfter[0])
	}

	// Simulate 3 passes:
	// Pass 1 (Holeshot): Primary @ 10.000s, Reference @ 10.004s (trigger delta = -4.0 ms)
	// Pass 2 (Lap 1):    Primary @ 18.500s (8.500s), Reference @ 18.506s (8.502s) -> Lap delta = -2.0 ms
	// Pass 3 (Only A):   Primary @ 27.000s, Reference misses!
	// Pass 4 (After miss): Primary @ 35.500s, Reference @ 35.505s -> matched trigger, but NO bogus 2-lap vs 1-lap LapDeltaMs!
	injectPrimPass := func(centerUs uint64) {
		var rssi [domain.MaxPilotPoolSize]float32
		for i := range rssi {
			rssi[i] = -90
		}
		// Smooth 50 Hz Gaussian bell curve around centerUs (-90 dBm floor -> -30 dBm peak)
		for step := -20; step <= 20; step++ {
			dtSec := float64(step) * 0.02
			ts := uint64(int64(centerUs) + int64(step)*20_000)
			rssi[0] = float32(-90.0 + 60.0*math.Exp(-(dtSec*dtSec)/(0.14*0.14)))
			prim.IngestTelemetryFrame(domain.TimerTelemetryFrame{
				TimerID:       1,
				SeqNum:        uint32(ts / 20_000),
				TimestampUs:   ts,
				RSSI:          rssi,
				NoiseFloorDbm: -90,
			})
		}
	}

	injectPrimPass(10_000_000)
	bc.RefEngine().InjectExternalLapRFCrossing(2, 1, 10_004_000, 2400, 1)

	injectPrimPass(18_500_000)
	bc.RefEngine().InjectExternalLapRFCrossing(2, 1, 18_506_000, 2500, 2)

	injectPrimPass(27_000_000) // Missed by Reference!

	injectPrimPass(35_500_000)
	bc.RefEngine().InjectExternalLapRFCrossing(2, 1, 35_505_000, 2450, 3)

	final := bc.Snapshot()
	if len(final.Pairs) != 4 {
		_, gs, _, crs, _ := prim.StateSnapshot()
		t.Fatalf("expected 4 benchmark pairs, got %d: %+v\nprimGates=%+v\nprimCrossings=%+v\nprimFiltered=%+v",
			len(final.Pairs), final.Pairs, gs, crs, prim.FilteredSnapshot())
	}
	if final.Stats.MatchedPasses != 3 || final.Stats.OnlyAPasses != 1 || final.Stats.OnlyBPasses != 0 {
		t.Fatalf("unexpected stats counts: %+v", final.Stats)
	}
	if final.Pairs[1].LapDeltaMs == nil {
		t.Fatalf("expected Lap 1 LapDeltaMs to be computed")
	}
	if math.Abs(*final.Pairs[1].LapDeltaMs - (-2.0)) > 60.0 {
		t.Fatalf("expected Lap 1 LapDeltaMs near -2ms, got %v", *final.Pairs[1].LapDeltaMs)
	}
	if final.Pairs[2].Status != "only_a" {
		t.Fatalf("expected pass 3 status=only_a, got %q", final.Pairs[2].Status)
	}
	if final.Pairs[3].Status != "matched" || final.Pairs[3].LapDeltaMs != nil {
		t.Fatalf("expected pass 4 after missed pass to have nil LapDeltaMs, got %+v", final.Pairs[3])
	}
}

func TestBenchmarkCoordinator_RebindsOfflineReferenceGateToOnlineLapRF(t *testing.T) {
	prim := tracker.NewRealEngine()
	bc := tracker.NewBenchmarkCoordinator(prim)

	en := true
	refMode := domain.HardwareModeLapRF
	bc.SetConfig(&en, &refMode)

	// Initial offline timer L1 (timerId=2) bound to Gate 1.
	bc.RefEngine().EnsureLapRFTimerRegistered(2, "L1", 0, true)
	bc.RefEngine().SetDetectedTimerOnline(2, false)
	if snap := bc.Snapshot(); snap.ReferenceOnline {
		t.Fatalf("expected initial L1 offline, got %+v", snap)
	}

	// Physical LapRF 8-Way connects as L2 (timerId=3) and becomes online.
	bc.RefEngine().EnsureLapRFTimerRegistered(3, "L2", 11380, false)
	bc.RefEngine().SetDetectedTimerOnline(3, true)

	snapOnline := bc.Snapshot()
	if !snapOnline.ReferenceOnline || snapOnline.ReferenceLabel != "L2" {
		t.Fatalf("expected Gate 1 auto-rebound to online L2, got online=%v label=%q gates=%+v",
			snapOnline.ReferenceOnline, snapOnline.ReferenceLabel, snapOnline.ReferenceGates)
	}

	// Incoming 0xDA09 passing record on timerId=3 must record cleanly instead of being dropped.
	bc.RefEngine().InjectExternalLapRFCrossing(3, 1, 12_500_000, 2240, 1)
	snapAfterPass := bc.Snapshot()
	if len(snapAfterPass.Pairs) != 1 || snapAfterPass.Pairs[0].ReferencePeak != 2240 {
		t.Fatalf("expected L2 crossing recorded in benchmark pairs, got %+v", snapAfterPass.Pairs)
	}
}

func TestBenchmarkCoordinator_MeanLapDeltaUsesAbsoluteError(t *testing.T) {
	prim := tracker.NewRealEngine()
	bc := tracker.NewBenchmarkCoordinator(prim)

	en := true
	refMode := domain.HardwareModeLapRF
	bc.SetConfig(&en, &refMode)
	if _, err := prim.RegisterTimerHello("A1B2C3D4", true, "H1"); err != nil {
		t.Fatalf("RegisterTimerHello: %v", err)
	}
	prim.EnsureSingleBenchmarkGate()
	bc.RefEngine().EnsureLapRFTimerRegistered(2, "L1", 12000, true)

	injectPrimPass := func(centerUs uint64) {
		var rssi [domain.MaxPilotPoolSize]float32
		for i := range rssi {
			rssi[i] = -90
		}
		for step := -20; step <= 20; step++ {
			dtSec := float64(step) * 0.02
			ts := uint64(int64(centerUs) + int64(step)*20_000)
			rssi[0] = float32(-90.0 + 60.0*math.Exp(-(dtSec*dtSec)/(0.14*0.14)))
			prim.IngestTelemetryFrame(domain.TimerTelemetryFrame{
				TimerID:       1,
				SeqNum:        uint32(ts / 20_000),
				TimestampUs:   ts,
				RSSI:          rssi,
				NoiseFloorDbm: -90,
			})
		}
	}

	// Inject 3 matched crossings producing alternating -120 ms and +120 ms lap deltas.
	// Signed averaging would cancel out to ~0.0 ms; MeanLapDeltaMs must report ~120.0 ms MAE.
	injectPrimPass(10_000_000)
	bc.RefEngine().InjectExternalLapRFCrossing(2, 1, 10_000_000, 2200, 1)

	injectPrimPass(19_880_000) // 9.880s vs 10.000s -> -120 ms
	bc.RefEngine().InjectExternalLapRFCrossing(2, 1, 20_000_000, 2200, 2)

	injectPrimPass(30_000_000) // 10.120s vs 10.000s -> +120 ms
	bc.RefEngine().InjectExternalLapRFCrossing(2, 1, 30_000_000, 2200, 3)

	snap := bc.Snapshot()
	if snap.Stats.MatchedLaps != 2 {
		t.Fatalf("expected 2 matched laps, got %d", snap.Stats.MatchedLaps)
	}
	if math.Abs(snap.Stats.MeanLapDeltaMs-120.0) > 5.0 {
		t.Fatalf("expected MeanLapDeltaMs near 120.0 ms (mean |lapA - lapB|), got %.1f ms", snap.Stats.MeanLapDeltaMs)
	}
	if math.Abs(snap.Stats.StdLapDeltaMs-120.0) > 5.0 {
		t.Fatalf("expected StdLapDeltaMs near 120.0 ms, got %.1f ms", snap.Stats.StdLapDeltaMs)
	}
}
