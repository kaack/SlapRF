package tracker

import (
	"math"
	"testing"

	"slaprf/internal/domain"
)

// Default track: G1 start/finish -> G2 -> G3 -> G4 -> G1.

type crossingRig struct {
	t     *testing.T
	e     *Engine
	pilot domain.PilotSlot
}

func newRig(t *testing.T) *crossingRig {
	e := NewEngine()
	return &crossingRig{t: t, e: e, pilot: e.pilots[0]}
}

// pass feeds one detection at gate `gateID`, `atSec` seconds into the session.
func (r *crossingRig) pass(gateID uint8, atSec float64) crossingOutcome {
	r.t.Helper()
	return r.passWithHold(gateID, atSec, 0, 0)
}

func (r *crossingRig) passWithHold(gateID uint8, atSec float64, holdMs float64, areaDbSec float64) crossingOutcome {
	r.t.Helper()
	r.e.mu.Lock()
	defer r.e.mu.Unlock()
	var gate domain.TrackGate
	for _, g := range r.e.gates {
		if g.GateID == gateID {
			gate = g
		}
	}
	ev := domain.GateCrossingEvent{
		GateID:      gateID,
		SlotIndex:   r.pilot.SlotIndex,
		TimestampUs: uint64(atSec * 1e6),
	}
	if holdMs > 0 || areaDbSec > 0 {
		ev.PeakRSSIDbm = -42
		ev.HoldMs = holdMs
		ev.AboveEnterMs = holdMs * 0.8
		ev.PassAreaDbSec = areaDbSec
		ev.BeamwidthMs = holdMs
	}
	out := r.e.applyCrossingLocked(r.pilot, gate, ev)
	if out.rejected == nil {
		if out.supersededEventID != 0 {
			r.e.removeCrossingByIDLocked(out.supersededEventID)
		}
		r.e.nextEventID++
		ev.EventID = r.e.nextEventID
		r.e.crossings = append(r.e.crossings, ev)
	}
	if out.lap != nil {
		r.e.laps = append(r.e.laps, *out.lap)
	}
	return out
}

func (r *crossingRig) passEvent(ev domain.GateCrossingEvent) crossingOutcome {
	r.t.Helper()
	r.e.mu.Lock()
	defer r.e.mu.Unlock()
	var gate domain.TrackGate
	for _, g := range r.e.gates {
		if g.GateID == ev.GateID {
			gate = g
		}
	}
	ev.SlotIndex = r.pilot.SlotIndex
	out := r.e.applyCrossingLocked(r.pilot, gate, ev)
	if out.rejected == nil {
		if out.supersededEventID != 0 {
			r.e.removeCrossingByIDLocked(out.supersededEventID)
		}
		r.e.nextEventID++
		ev.EventID = r.e.nextEventID
		r.e.crossings = append(r.e.crossings, ev)
	}
	if out.lap != nil {
		r.e.laps = append(r.e.laps, *out.lap)
	}
	return out
}

func (r *crossingRig) expectAccepted(out crossingOutcome) {
	r.t.Helper()
	if out.rejected != nil {
		r.t.Fatalf("expected accepted, got %s: %s", out.rejected.Reason, out.rejected.Detail)
	}
}

func (r *crossingRig) expectFiltered(out crossingOutcome, reason domain.FilterReason) {
	r.t.Helper()
	if out.rejected == nil {
		r.t.Fatalf("expected %s, but the detection was accepted", reason)
	}
	if out.rejected.Reason != reason {
		r.t.Fatalf("expected %s, got %s (%s)", reason, out.rejected.Reason, out.rejected.Detail)
	}
}

func TestCleanLapIsRecordedWithEverySection(t *testing.T) {
	r := newRig(t)
	r.expectAccepted(r.pass(1, 10))
	r.expectAccepted(r.pass(2, 13))
	r.expectAccepted(r.pass(3, 16))
	r.expectAccepted(r.pass(4, 20))
	out := r.pass(1, 24)
	r.expectAccepted(out)
	if out.lap == nil || out.lap.LapTimeSec != 14 || len(out.lap.Sectors) != 4 {
		t.Fatalf("expected a 14 s lap with 4 sections, got %+v", out.lap)
	}
}

func TestTimersActIndependentlyWithoutCrossGateRejection(t *testing.T) {
	r := newRig(t)
	r.expectAccepted(r.pass(1, 10.0))
	// G2 only 0.2 s after G1: accepted because forward sequential gates have no artificial min-section lockout.
	r.expectAccepted(r.pass(2, 10.2))
	// G3 at 12.0 s advances forward in track order cleanly.
	r.expectAccepted(r.pass(3, 12.0))
	// G2 at 16.0 s (>= 5 s after G2's 10.2 s pass, but before Start/Finish G1) is out of sequential track order
	// and skipped so return-lane proximity cannot corrupt the final section or arm G2's MinLapSec!
	r.expectFiltered(r.pass(2, 16.0), domain.FilterOutOfOrder)
	// Finish Lap 1 at G1 (17.5 s), then hit G2 on Lap 2 (19.0 s, only 3.0 s after the skipped out-of-order G2):
	// G2 MUST be accepted because the skipped out-of-order detection did not arm MinLapSec!
	r.expectAccepted(r.pass(1, 17.5))
	r.expectAccepted(r.pass(2, 19.0))
	// Same-gate minimum lap time still guards G2 against immediate repeat triggers.
	r.expectFiltered(r.pass(2, 19.8), domain.FilterMinLap)
}

func TestMinimumCrossingTimeRejectsShortSpikes(t *testing.T) {
	r := newRig(t)
	// Default MinCrossingSec is 0.12 s (120 ms): a 65 ms RF spike is rejected.
	r.expectFiltered(r.passWithHold(1, 10.0, 65, 3.0), domain.FilterSpike)
	// A genuine 220 ms pass with healthy dB*s area is accepted.
	r.expectAccepted(r.passWithHold(1, 10.5, 220, 4.5))
}

func TestMinimumLapTime(t *testing.T) {
	r := newRig(t)
	r.pass(1, 10)
	// Pilot crashes right after the start gate and the quad bounces back through it.
	r.expectFiltered(r.pass(1, 13), domain.FilterMinLap)
	if len(r.e.laps) != 0 {
		t.Fatal("no lap should be recorded")
	}
}

func TestOverlongLapIsNotCountedAndRestarts(t *testing.T) {
	r := newRig(t)
	r.pass(1, 10)
	r.pass(2, 13)
	// Crash, walk of shame, keep flying: next start/finish crossing well past max lap.
	r.pass(3, 80)
	out := r.pass(1, 10+r.e.rules.MaxLapSec+5)
	r.expectAccepted(out)
	if out.lap != nil || out.note == nil || out.note.Reason != domain.FilterLapTooLong {
		t.Fatalf("expected the lap to be dropped with a LAP_TOO_LONG note, got lap=%+v note=%+v", out.lap, out.note)
	}
	// The crossing started a new lap, which completes normally.
	r.pass(2, 148)
	r.pass(3, 151)
	r.pass(4, 155)
	if lap := r.pass(1, 159).lap; lap == nil {
		t.Fatal("the lap after the restart should count")
	}
}

func TestMissedSectorGateStillCompletesLap(t *testing.T) {
	r := newRig(t)
	r.pass(1, 10)
	r.pass(2, 13)
	// G3 missed (timer blocked / offline).
	r.pass(4, 20)
	out := r.pass(1, 24)
	if out.lap == nil || len(out.lap.Sectors) != 3 {
		t.Fatalf("expected a lap with 3 sections (G2->G4 spans the miss), got %+v", out.lap)
	}
}

func TestApproachJitterNearEnterThresholdDoesNotBlockRealPeakPass(t *testing.T) {
	r := newRig(t)
	// Configure gate thresholds matching field telemetry (-75 dBm enter, -83 dBm exit).
	r.e.mu.Lock()
	for gi := range r.e.gates {
		r.e.gates[gi].EnterThresholds[0] = -75
		r.e.gates[gi].ExitThresholds[0] = -83
	}
	r.e.mu.Unlock()

	// Start lap at G1, clean pass at G2.
	r.expectAccepted(r.passWithHold(1, 10.0, 620, 12.0))
	r.expectAccepted(r.passWithHold(2, 13.8, 590, 13.5))

	// Approach jitter at G3 (t=14.88s): barely crosses -75 dBm enter (-70.82 dBm), lingers in the
	// -83..-75 hysteresis band (hold=662 ms, passAreaDbSec=2.51 dB*s above exit), but only has
	// 117.7 ms / 0.19 dB*s above enterThreshold. Must be rejected as SPIKE!
	r.expectFiltered(r.passEvent(domain.GateCrossingEvent{
		GateID:              3,
		TimestampUs:         14_880_000,
		PeakRSSIDbm:         -70.82,
		HoldMs:              662.1,
		AboveEnterMs:        117.7,
		AboveEnterAreaDbSec: 0.19,
		PassAreaDbSec:       2.51,
		BeamwidthMs:         430.4,
	}), domain.FilterSpike)

	// 2.08 s later (t=16.96s, < 5.0 s MinLapSec), the real strong G3 pass (-59.86 dBm) arrives and MUST be accepted!
	r.expectAccepted(r.passEvent(domain.GateCrossingEvent{
		GateID:              3,
		TimestampUs:         16_960_000,
		PeakRSSIDbm:         -59.86,
		HoldMs:              640.0,
		AboveEnterMs:        510.0,
		AboveEnterAreaDbSec: 5.40,
		PassAreaDbSec:       11.20,
		BeamwidthMs:         360.0,
	}))

	// Wide cross-talk wobble on G2 (t=19.52s) while flying from G4 toward G1: rejected as OUT_OF_ORDER
	// so it neither adds a bogus split nor blinds G2 on the next lap 4.67 s later!
	r.expectAccepted(r.passWithHold(4, 18.60, 610, 12.8))
	r.expectFiltered(r.passEvent(domain.GateCrossingEvent{
		GateID:              2,
		TimestampUs:         19_520_000,
		PeakRSSIDbm:         -71.06,
		HoldMs:              2121.2,
		AboveEnterMs:        449.0,
		AboveEnterAreaDbSec: 0.88,
		PassAreaDbSec:       9.66,
		BeamwidthMs:         1441.4,
	}), domain.FilterOutOfOrder)

	// Finish Lap 1 at G1 (t=21.86s): all 4 genuine sections must be intact!
	lap1 := r.passWithHold(1, 21.86, 630, 13.1)
	r.expectAccepted(lap1)
	if lap1.lap == nil || len(lap1.lap.Sectors) != 4 {
		t.Fatalf("expected clean 4-section lap 1 without jitter corruption, got %+v", lap1.lap)
	}
	if lap1.lap.Sectors[1].SplitSeconds != 3.16 {
		t.Fatalf("expected G2->G3 split to use the real peak at 16.96s (3.16s), got %.3fs", lap1.lap.Sectors[1].SplitSeconds)
	}

	// On Lap 2, real G2 pass at t=24.19s (4.67 s after the rejected 19.52s cross-talk wobble) is accepted!
	r.expectAccepted(r.passWithHold(2, 24.19, 600, 13.0))
}

func TestStrongerRealPassSupersedesBorderlinePrematureBumpWithinMinLap(t *testing.T) {
	r := newRig(t)
	r.e.mu.Lock()
	for gi := range r.e.gates {
		r.e.gates[gi].EnterThresholds[0] = -75
		r.e.gates[gi].ExitThresholds[0] = -83
	}
	r.e.mu.Unlock()

	r.expectAccepted(r.passWithHold(1, 10.0, 600, 12.0))
	r.expectAccepted(r.passWithHold(2, 13.0, 600, 12.5))

	// Borderline pre-hump at G3 (-67.5 dBm, +7.5 dB above enter, 2.2 dB*s) gets accepted at 14.1s.
	r.expectAccepted(r.passEvent(domain.GateCrossingEvent{
		GateID:              3,
		TimestampUs:         14_100_000,
		PeakRSSIDbm:         -67.5,
		HoldMs:              480.0,
		AboveEnterMs:        260.0,
		AboveEnterAreaDbSec: 1.55,
		PassAreaDbSec:       2.20,
		BeamwidthMs:         310.0,
	}))

	// 2.1 s later (t=16.2s, inside 5.0 s MinLapSec), the true gate pass (-56.0 dBm, +11.5 dB stronger,
	// 12.4 dB*s area) supersedes the premature bump and replaces the premature G2->G3 split!
	realG3 := r.passEvent(domain.GateCrossingEvent{
		GateID:              3,
		TimestampUs:         16_200_000,
		PeakRSSIDbm:         -56.0,
		HoldMs:              680.0,
		AboveEnterMs:        520.0,
		AboveEnterAreaDbSec: 6.80,
		PassAreaDbSec:       12.40,
		BeamwidthMs:         350.0,
	})
	r.expectAccepted(realG3)
	if realG3.supersededEventID == 0 || realG3.note == nil || realG3.note.Reason != domain.FilterSpike {
		t.Fatalf("expected premature G3 bump to be superseded with SPIKE note, got %+v", realG3)
	}

	r.expectAccepted(r.passWithHold(4, 20.0, 600, 12.0))
	fin := r.passWithHold(1, 24.0, 600, 12.0)
	r.expectAccepted(fin)
	if fin.lap == nil || len(fin.lap.Sectors) != 4 {
		t.Fatalf("expected 4 sections on completed lap, got %+v", fin.lap)
	}
	if fin.lap.Sectors[1].SplitSeconds != 3.2 || fin.lap.Sectors[2].SplitSeconds != 3.8 {
		t.Fatalf("expected superseded G2->G3=3.2s and G3->G4=3.8s, got %+v", fin.lap.Sectors)
	}
}

func TestReturnLaneOutOfOrderPassPreservesS4AndSubsequentS1S2(t *testing.T) {
	r := newRig(t)

	// Sector gate hit before Start/Finish begins Lap 1 is skipped as OUT_OF_ORDER without arming MinLapSec.
	r.expectFiltered(r.passWithHold(2, 8.70, 800, 10.0), domain.FilterOutOfOrder)

	// Replay the 6-lap field trajectory (H1=G1, T1=G2, T2=G3, T3=G4) where the return lane from T3->H1
	// passes near T1 ~1.3 s before H1 on every lap:
	// Lap 1 (T2 & T3 missed, return-lane T1 skipped):
	r.expectAccepted(r.passWithHold(1, 10.000, 600, 20.9))
	r.expectAccepted(r.passWithHold(2, 11.681, 600, 15.4))
	r.expectFiltered(r.passWithHold(2, 20.905, 800, 10.6), domain.FilterOutOfOrder)
	lap1 := r.passWithHold(1, 22.202, 600, 45.7)
	r.expectAccepted(lap1)

	// Lap 2:
	r.expectAccepted(r.passWithHold(2, 26.283, 600, 11.0))
	r.expectAccepted(r.passWithHold(3, 28.624, 600, 16.2))
	r.expectAccepted(r.passWithHold(4, 30.865, 600, 19.4))
	r.expectFiltered(r.passWithHold(2, 33.885, 800, 11.3), domain.FilterOutOfOrder)
	lap2 := r.passWithHold(1, 35.119, 600, 47.3)
	r.expectAccepted(lap2)

	// Lap 3 (real T1 arrives 2.769 s into Lap 3 = 4.003 s after the skipped return-lane T1):
	r.expectAccepted(r.passWithHold(2, 37.888, 600, 14.0))
	r.expectAccepted(r.passWithHold(3, 41.670, 600, 25.7))
	r.expectAccepted(r.passWithHold(4, 44.261, 600, 22.1))
	r.expectFiltered(r.passWithHold(2, 47.280, 800, 21.2), domain.FilterOutOfOrder)
	lap3 := r.passWithHold(1, 48.590, 600, 35.1)
	r.expectAccepted(lap3)

	// Lap 4 (real T1 arrives 4.062 s after the skipped return-lane T1):
	r.expectAccepted(r.passWithHold(2, 51.342, 600, 18.0))
	r.expectAccepted(r.passWithHold(3, 54.504, 600, 27.3))
	r.expectAccepted(r.passWithHold(4, 56.969, 600, 22.0))
	r.expectFiltered(r.passWithHold(2, 59.822, 800, 20.4), domain.FilterOutOfOrder)
	lap4 := r.passWithHold(1, 61.876, 600, 40.5)
	r.expectAccepted(lap4)

	// Lap 5 (real T1 arrives 4.641 s after the skipped return-lane T1):
	r.expectAccepted(r.passWithHold(2, 64.463, 600, 17.5))
	r.expectAccepted(r.passWithHold(3, 67.141, 600, 22.2))
	r.expectAccepted(r.passWithHold(4, 69.537, 600, 21.3))
	r.expectFiltered(r.passWithHold(2, 72.189, 800, 15.5), domain.FilterOutOfOrder)
	lap5 := r.passWithHold(1, 73.741, 600, 35.3)
	r.expectAccepted(lap5)

	// Lap 6:
	r.expectAccepted(r.passWithHold(2, 78.093, 600, 16.0))
	r.expectAccepted(r.passWithHold(3, 81.121, 600, 17.4))
	r.expectAccepted(r.passWithHold(4, 83.644, 600, 17.3))
	r.expectFiltered(r.passWithHold(2, 86.732, 800, 10.9), domain.FilterOutOfOrder)
	lap6 := r.passWithHold(1, 87.640, 600, 73.4)
	r.expectAccepted(lap6)

	for idx, out := range []crossingOutcome{lap2, lap3, lap4, lap5, lap6} {
		lapNum := idx + 2
		if out.lap == nil || len(out.lap.Sectors) != 4 {
			t.Fatalf("Lap %d: expected 4 canonical sections (S1..S4), got %+v", lapNum, out.lap)
		}
		wantPairs := [4][2]uint8{{1, 2}, {2, 3}, {3, 4}, {4, 1}}
		for si, wp := range wantPairs {
			got := out.lap.Sectors[si]
			if got.FromGateID != wp[0] || got.ToGateID != wp[1] || got.SplitSeconds <= 0 {
				t.Fatalf("Lap %d S%d: expected %d->%d > 0s, got %+v", lapNum, si+1, wp[0], wp[1], got)
			}
		}
	}
}

func TestMalformedSplicedFingerprintIsRejected(t *testing.T) {
	e := NewRealEngine()
	if id, err := e.RegisterTimerHello("53E01C4D9C", false, "T2"); err == nil || id != 0 {
		t.Fatalf("expected 10-hex spliced BLE fingerprint to be rejected, got id=%d err=%v", id, err)
	}
}

func TestPowerOnNearStartGateFirstPassAndHoverSupersede(t *testing.T) {
	// 1. Reproduce the exact Session 1 first pass at H1 (-60.44 dBm, 1.27 dB*s above enter):
	// must be accepted cleanly (never rejected as SPIKE) so Lap 1 counts immediately!
	r := newRig(t)
	r.e.mu.Lock()
	r.e.gates[0].EnterThresholds[0] = -65
	r.e.gates[0].ExitThresholds[0] = -73
	r.e.mu.Unlock()

	r.expectAccepted(r.passEvent(domain.GateCrossingEvent{
		GateID:              1,
		IsStartFinish:       true,
		TimestampUs:         175_726_508_000,
		PeakRSSIDbm:         -60.44,
		HoldMs:              980.0,
		AboveEnterMs:        540.0,
		AboveEnterAreaDbSec: 1.27,
		PassAreaDbSec:       8.40,
		BeamwidthMs:         420.0,
	}))
	r.expectAccepted(r.passWithHold(2, 175728.169, 600, 14.0))
	r.expectAccepted(r.passWithHold(3, 175731.421, 600, 15.0))
	r.expectAccepted(r.passWithHold(4, 175734.051, 600, 14.5))
	lap1 := r.passWithHold(1, 175738.322, 800, 16.8)
	r.expectAccepted(lap1)
	if lap1.lap == nil || math.Abs(lap1.lap.LapTimeSec-11.814) > 0.01 || len(lap1.lap.Sectors) != 4 {
		t.Fatalf("expected Lap 1 (11.814s, 4 sections) counted from first pass, got %+v", lap1.lap)
	}

	// 2. Power-on hover bump near H1 (-66 dBm) followed 2.8 s later (< MinLapSec) by the takeoff-loop
	// start pass (-54 dBm) before any sector gate is crossed: must supersede the hover bump and
	// anchor Lap 1's start time to the real pass!
	r2 := newRig(t)
	r2.e.mu.Lock()
	r2.e.gates[0].EnterThresholds[0] = -68
	r2.e.gates[0].ExitThresholds[0] = -76
	r2.e.mu.Unlock()

	hoverBump := domain.GateCrossingEvent{
		GateID:              1,
		IsStartFinish:       true,
		StartedLap:          true,
		TimestampUs:         10_000_000,
		PeakRSSIDbm:         -65.5,
		HoldMs:              1400.0,
		AboveEnterMs:        420.0,
		AboveEnterAreaDbSec: 0.65,
		PassAreaDbSec:       4.20,
		BeamwidthMs:         900.0,
	}
	outHover := r2.passEvent(hoverBump)
	r2.expectAccepted(outHover)
	r2.e.mu.Lock()
	r2.e.crossings[len(r2.e.crossings)-1].StartedLap = true
	r2.e.mu.Unlock()

	realStart := r2.passEvent(domain.GateCrossingEvent{
		GateID:              1,
		IsStartFinish:       true,
		TimestampUs:         12_800_000,
		PeakRSSIDbm:         -54.1,
		HoldMs:              1180.0,
		AboveEnterMs:        880.0,
		AboveEnterAreaDbSec: 4.60,
		PassAreaDbSec:       16.80,
		BeamwidthMs:         400.0,
	})
	r2.expectAccepted(realStart)
	if realStart.supersededEventID == 0 || realStart.note == nil || realStart.note.Reason != domain.FilterSpike {
		t.Fatalf("expected hover bump at H1 to be superseded with SPIKE note, got %+v", realStart)
	}

	r2.expectAccepted(r2.passWithHold(2, 15.5, 600, 14.0))
	r2.expectAccepted(r2.passWithHold(3, 18.0, 600, 15.0))
	r2.expectAccepted(r2.passWithHold(4, 20.5, 600, 14.5))
	fin := r2.passWithHold(1, 24.3, 700, 16.0)
	r2.expectAccepted(fin)
	if fin.lap == nil || math.Abs(fin.lap.LapTimeSec-11.5) > 0.01 {
		t.Fatalf("expected Lap 1 anchored to 12.8s start pass (11.5s lap), got %+v", fin.lap)
	}
}

func TestSupersedeCompletedStartFinishPassKeeps0_10_20(t *testing.T) {
	r := newRig(t)
	// Single-gate Start/Finish track (disable G2..G4 so 0s -> 9s -> 10s -> 20s tests pure SF laps)
	r.e.mu.Lock()
	r.e.gates = r.e.gates[:1]
	r.e.rules.MinLapSec = 5.0
	r.e.mu.Unlock()

	// 0.0s: clean Start pass (-34 dBm)
	out0 := r.passEvent(domain.GateCrossingEvent{
		GateID:              1,
		IsStartFinish:       true,
		TimestampUs:         10_000_000,
		PeakRSSIDbm:         -34.0,
		HoldMs:              650.0,
		AboveEnterMs:        520.0,
		AboveEnterAreaDbSec: 6.2,
		PassAreaDbSec:       18.5,
		BeamwidthMs:         420.0,
	})
	r.expectAccepted(out0)

	// 9.0s: weaker adjacent-lane graze (-55.0 dBm) >= MinLapSec after 0s -> completes premature 9.0s lap
	out9 := r.passEvent(domain.GateCrossingEvent{
		GateID:              1,
		IsStartFinish:       true,
		TimestampUs:         19_000_000,
		PeakRSSIDbm:         -55.0,
		HoldMs:              420.0,
		AboveEnterMs:        240.0,
		AboveEnterAreaDbSec: 0.75,
		PassAreaDbSec:       3.6,
		BeamwidthMs:         280.0,
	})
	r.expectAccepted(out9)
	if out9.lap == nil || math.Abs(out9.lap.LapTimeSec-9.0) > 0.01 {
		t.Fatalf("expected temporary 9.0s lap at 9s, got %+v", out9.lap)
	}

	// 10.0s: pilot's true Start/Finish pass (-32.0 dBm, +23 dB stronger) arrives 1.0s (< MinLapSec) later ->
	// must supersede 9.0s and emit the true 10.0s Lap 1!
	out10 := r.passEvent(domain.GateCrossingEvent{
		GateID:              1,
		IsStartFinish:       true,
		TimestampUs:         20_000_000,
		PeakRSSIDbm:         -32.0,
		HoldMs:              680.0,
		AboveEnterMs:        540.0,
		AboveEnterAreaDbSec: 6.8,
		PassAreaDbSec:       19.4,
		BeamwidthMs:         430.0,
	})
	r.expectAccepted(out10)
	if out10.supersededEventID == 0 || out10.note == nil || out10.note.Reason != domain.FilterSpike {
		t.Fatalf("expected 10.0s pass to supersede 9.0s weak pass, got %+v", out10)
	}
	if out10.lap == nil || math.Abs(out10.lap.LapTimeSec-10.0) > 0.01 || out10.lap.LapNumber != 1 {
		t.Fatalf("expected replacement Lap 1 = 10.0s, got %+v", out10.lap)
	}

	// 11.0s: an only-slightly-stronger reflection (-29.5 dBm, < +5 dB over -32.0 dBm) must NOT supersede 10.0s!
	out11 := r.passEvent(domain.GateCrossingEvent{
		GateID:              1,
		IsStartFinish:       true,
		TimestampUs:         21_000_000,
		PeakRSSIDbm:         -29.5,
		HoldMs:              680.0,
		AboveEnterMs:        540.0,
		AboveEnterAreaDbSec: 7.1,
		PassAreaDbSec:       20.0,
		BeamwidthMs:         430.0,
	})
	if out11.rejected == nil || out11.rejected.Reason != domain.FilterMinLap {
		t.Fatalf("expected 11.0s reflection (< +5 dB diff) to be rejected by MinLap, got %+v", out11)
	}

	// 20.0s: next clean lap (-33.0 dBm) -> Lap 2 = 10.0s (20s - 10s, NOT 11.0s from 9s!)
	out20 := r.passEvent(domain.GateCrossingEvent{
		GateID:              1,
		IsStartFinish:       true,
		TimestampUs:         30_000_000,
		PeakRSSIDbm:         -33.0,
		HoldMs:              660.0,
		AboveEnterMs:        530.0,
		AboveEnterAreaDbSec: 6.4,
		PassAreaDbSec:       18.9,
		BeamwidthMs:         420.0,
	})
	r.expectAccepted(out20)
	if out20.lap == nil || math.Abs(out20.lap.LapTimeSec-10.0) > 0.01 || out20.lap.LapNumber != 2 {
		t.Fatalf("expected Lap 2 = 10.0s anchored to 10.0s pass, got %+v", out20.lap)
	}

	r.e.mu.RLock()
	defer r.e.mu.RUnlock()
	if len(r.e.crossings) != 3 ||
		r.e.crossings[0].TimestampUs != 10_000_000 ||
		r.e.crossings[1].TimestampUs != 20_000_000 ||
		r.e.crossings[2].TimestampUs != 30_000_000 {
		t.Fatalf("expected crossings kept at 0/10/20 (10s, 20s, 30s), got %+v", r.e.crossings)
	}
	if len(r.e.laps) != 2 ||
		math.Abs(r.e.laps[0].LapTimeSec-10.0) > 0.01 ||
		math.Abs(r.e.laps[1].LapTimeSec-10.0) > 0.01 {
		t.Fatalf("expected two 10.0s laps, got %+v", r.e.laps)
	}
}
