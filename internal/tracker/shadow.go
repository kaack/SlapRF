package tracker

import (
	"sort"
	"time"

	"slaprf/internal/domain"
)

// NewShadowEngine constructs a lightweight single-gate reference Engine ("Timer B") that shares
// `primary.NowUs()` bit-for-bit so co-located gate crossings and 50 Hz RSSI traces share an
// identical monotonic microsecond timeline without double-counting laps in `primary`.
func NewShadowEngine(primary *Engine) *Engine {
	e := NewRealEngine()
	e.clockPrimary = primary
	e.isSimEngine = primary != nil && primary.isSimEngine
	return e
}

// MirrorPilotsAndRulesFrom synchronizes active pilot frequencies/callsigns/colors and minimum lap
// rules from `primary` onto this shadow reference Engine while preserving this shadow Engine's own
// per-pilot crossing thresholds (`EnterThreshold`, `ExitThreshold`, `LapRFThreshold`,
// `RHEnterThreshold`, `RHExitThreshold`, `AttenuationGain`).
func (e *Engine) MirrorPilotsAndRulesFrom(primary *Engine) {
	if primary == nil {
		return
	}
	srcPilots, _, _, _, _ := primary.StateSnapshot()
	srcRules := primary.Rules()

	e.mu.Lock()
	changed := false

	// Sync timing rules relevant to crossing debounce & lap windowing.
	if e.rules.MinLapSec != srcRules.MinLapSec ||
		e.rules.MaxLapSec != srcRules.MaxLapSec ||
		e.rules.MinCrossingSec != srcRules.MinCrossingSec {
		e.rules.MinLapSec = srcRules.MinLapSec
		e.rules.MaxLapSec = srcRules.MaxLapSec
		e.rules.MinCrossingSec = srcRules.MinCrossingSec
		changed = true
	}

	existingBySlot := make(map[int]domain.PilotSlot, len(e.pilots))
	for _, p := range e.pilots {
		existingBySlot[p.SlotIndex] = p
	}

	nextPilots := make([]domain.PilotSlot, len(srcPilots))
	for i, sp := range srcPilots {
		merged := sp
		if prev, ok := existingBySlot[sp.SlotIndex]; ok {
			merged.EnterThreshold = prev.EnterThreshold
			merged.ExitThreshold = prev.ExitThreshold
			merged.LapRFThreshold = prev.LapRFThreshold
			merged.RHEnterThreshold = prev.RHEnterThreshold
			merged.RHExitThreshold = prev.RHExitThreshold
			merged.AttenuationGain = prev.AttenuationGain
		}
		if i >= len(e.pilots) || e.pilots[i] != merged {
			changed = true
		}
		nextPilots[i] = merged
	}
	if len(nextPilots) != len(e.pilots) {
		changed = true
	}
	e.pilots = nextPilots
	e.raceArmed = true

	var pilotsCopy []domain.PilotSlot
	var gatesCopy []domain.TrackGate
	var subs []EventSubscriber
	if changed {
		e.initDetectorsLocked()
		pilotsCopy = append([]domain.PilotSlot(nil), e.pilots...)
		gatesCopy = append([]domain.TrackGate(nil), e.gates...)
		subs = append([]EventSubscriber(nil), e.subscribers...)
	}
	e.mu.Unlock()

	if changed {
		for _, s := range subs {
			s.OnConfigUpdated(pilotsCopy, gatesCopy)
		}
	}
}

// DispatchRawTelemetryFrame forwards a remapped reference TimerTelemetryFrame (such as
// BenchmarkReferenceTelemetryTimerID = 254) directly to all subscribers of `e` so both native
// WebSocket (`stream_ws.go`) and WASM (`cmd/slaprf-wasm`) stream it over the binary batch pipe
// without mutating `e.gates` or `e.detected`.
func (e *Engine) DispatchRawTelemetryFrame(frame domain.TimerTelemetryFrame) {
	e.mu.RLock()
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.RUnlock()
	for _, s := range subs {
		s.OnTelemetryFrame(frame)
	}
}


func (e *Engine) chooseBenchmarkTimerLocked() *domain.DetectedTimer {
	if len(e.detected) == 0 {
		return nil
	}
	ids := make([]int, 0, len(e.detected))
	for id := range e.detected {
		ids = append(ids, int(id))
	}
	sort.Ints(ids)

	for _, id := range ids {
		d := e.detected[uint8(id)]
		if d != nil && d.Online {
			return d
		}
	}
	for _, id := range ids {
		if d := e.detected[uint8(id)]; d != nil {
			return d
		}
	}
	return nil
}

// NeedsBenchmarkGateRebind reports whether a single-timer Benchmark Engine's Start/Finish gate is
// missing or bound to an offline/stale timer while a better (online) DetectedTimer is available.
func (e *Engine) NeedsBenchmarkGateRebind() bool {
	e.mu.RLock()
	defer e.mu.RUnlock()
	chosen := e.chooseBenchmarkTimerLocked()
	if chosen == nil {
		return false
	}
	if len(e.gates) != 1 || e.gates[0].GateID != 1 || e.gates[0].AssignedTimerID != chosen.TimerID {
		return true
	}
	return false
}

// EnsureSingleBenchmarkGate guarantees this shadow reference Engine has a single Start/Finish
// gate (`GateID = 1`) bound to the best online (or registered) DetectedTimer.
func (e *Engine) EnsureSingleBenchmarkGate() {
	e.mu.Lock()
	chosen := e.chooseBenchmarkTimerLocked()
	if chosen == nil {
		e.mu.Unlock()
		return
	}

	if len(e.gates) == 1 && e.gates[0].GateID == 1 && e.gates[0].AssignedTimerID == chosen.TimerID {
		e.gates[0].Online = chosen.Online
		if chosen.TimerLabel != "" {
			e.gates[0].TimerLabel = chosen.TimerLabel
		}
		if chosen.BatteryMv > 0 {
			e.gates[0].BatteryMv = chosen.BatteryMv
		}
		e.mu.Unlock()
		return
	}

	e.gates = []domain.TrackGate{
		{
			GateID:          1,
			AssignedTimerID: chosen.TimerID,
			TimerLabel:      chosen.TimerLabel,
			FirmwareVersion: chosen.FirmwareVersion,
			Color:           chosen.Color,
			Role:            domain.GateRoleStartFinish,
			TrackOrder:      0,
			MapX:            0.5,
			MapY:            0.5,
			BatteryMv:       chosen.BatteryMv,
			BatteryPct:      chosen.BatteryPct,
			NoiseFloorDbm:   chosen.NoiseFloorDbm,
			LastRSSI:        chosen.LastRSSI,
			Online:          chosen.Online,
			LastSeenAt:      time.Now(),
		},
	}
	e.initDetectorsLocked()
	pSnap, rSnap := e.syncTrackToOpenSessionsAndRacesLocked()
	pilotsCopy := append([]domain.PilotSlot(nil), e.pilots...)
	gatesCopy := append([]domain.TrackGate(nil), e.gates...)
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.Unlock()

	for _, s := range subs {
		s.OnConfigUpdated(pilotsCopy, gatesCopy)
	}
	e.dispatchTrackSnapshotUpdates(pSnap, rSnap, subs)
}

// UpdateBenchmarkPilotThresholds updates crossing thresholds for `slotIndex` (or all slots when
// `slotIndex == 0`) on this shadow reference Engine and notifies hardware subscribers immediately.
func (e *Engine) UpdateBenchmarkPilotThresholds(
	slotIndex int,
	enterDbm *float32,
	exitDbm *float32,
	laprfThr *float32,
	rhEnter *float32,
	rhExit *float32,
) {
	e.mu.Lock()
	changed := false
	for i := range e.pilots {
		if slotIndex > 0 && e.pilots[i].SlotIndex != slotIndex {
			continue
		}
		if enterDbm != nil && e.pilots[i].EnterThreshold != *enterDbm {
			e.pilots[i].EnterThreshold = *enterDbm
			changed = true
		}
		if exitDbm != nil && e.pilots[i].ExitThreshold != *exitDbm {
			e.pilots[i].ExitThreshold = *exitDbm
			changed = true
		}
		if laprfThr != nil && e.pilots[i].LapRFThreshold != *laprfThr {
			e.pilots[i].LapRFThreshold = *laprfThr
			changed = true
		}
		if rhEnter != nil && e.pilots[i].RHEnterThreshold != *rhEnter {
			e.pilots[i].RHEnterThreshold = *rhEnter
			changed = true
		}
		if rhExit != nil && e.pilots[i].RHExitThreshold != *rhExit {
			e.pilots[i].RHExitThreshold = *rhExit
			changed = true
		}
	}

	var pilotsCopy []domain.PilotSlot
	var gatesCopy []domain.TrackGate
	var subs []EventSubscriber
	if changed {
		e.initDetectorsLocked()
		pilotsCopy = append([]domain.PilotSlot(nil), e.pilots...)
		gatesCopy = append([]domain.TrackGate(nil), e.gates...)
		subs = append([]EventSubscriber(nil), e.subscribers...)
	}
	e.mu.Unlock()

	if changed {
		for _, s := range subs {
			s.OnConfigUpdated(pilotsCopy, gatesCopy)
		}
	}
}

