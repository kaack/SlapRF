package tracker

import (
	"slaprf/internal/domain"
)

const (
	liveSignalBucketUs = 100_000 // 100 ms = 10 Hz peak-preserving live oscilloscope buckets
	liveSignalRingSize = 128     // 12.8 seconds of live smoothed RSSI history per gate
)

type gateLiveSignalRing struct {
	bucketStartUs uint64
	curPeak       [domain.MaxPilotPoolSize]float32
	curCross      [domain.MaxPilotPoolSize]bool
	hasCur        bool
	seq           uint32
	ring          [liveSignalRingSize][domain.MaxPilotPoolSize]float32
	crossRing     [liveSignalRingSize][domain.MaxPilotPoolSize]bool
	head          int
	count         int
}

// LiveSignalPilot holds one displayed pilot's live Start/Finish gate signal slice.
type LiveSignalPilot struct {
	SlotIndex int
	Callsign  string
	Band      domain.Band
	Channel   int
	EnterDbm  float32
	ExitDbm   float32
	Custom    bool
	Above     bool
	Samples   []float32 // chronological oldest->newest (up to 11 in All mode, 44 in Solo mode)
	Crossings []bool    // aligned 1:1 with Samples: true where an accepted crossing occurred
}

const (
	SignalScaleDbm     uint8 = 0 // SlapRF native dBm (-98 .. -35 dBm)
	SignalScaleNode255 uint8 = 1 // RotorHazard / FPVGate 0..255 numeric scale
	SignalScaleLapRF   uint8 = 2 // LapRF raw peak height (single threshold)
)

// LiveStartGateSignalsSnapshot is a compact snapshot of the Start/Finish gate's live 10 Hz RSSI stream.
type LiveStartGateSignalsSnapshot struct {
	GateID      uint8
	TimerID     uint8
	ScaleMode   uint8
	GateOnline  bool
	IsRace      bool
	IsSolo      bool
	SoloIdx     int
	Seq         uint16
	EnterDbm    float32
	ExitDbm     float32
	SampleCount int
	Pilots      []LiveSignalPilot
}

func (e *Engine) recordLiveSignalSampleLocked(gateID uint8, tsUs uint64, rssi [domain.MaxPilotPoolSize]float32) {
	if gateID == 0 {
		return
	}
	if e.liveSigRings == nil {
		e.liveSigRings = make(map[uint8]*gateLiveSignalRing)
	}
	r := e.liveSigRings[gateID]
	if r == nil {
		r = &gateLiveSignalRing{}
		e.liveSigRings[gateID] = r
	}
	if !r.hasCur {
		r.bucketStartUs = tsUs
		r.curPeak = rssi
		r.hasCur = true
		return
	}
	if tsUs < r.bucketStartUs {
		// Clock reset / backward jump: re-anchor cleanly.
		r.bucketStartUs = tsUs
		r.curPeak = rssi
		return
	}
	elapsed := tsUs - r.bucketStartUs
	if elapsed < liveSignalBucketUs {
		for i := range r.curPeak {
			if rssi[i] > r.curPeak[i] {
				r.curPeak[i] = rssi[i]
			}
		}
		return
	}
	// Flush completed peak-preserving bucket into ring.
	r.ring[r.head] = r.curPeak
	r.crossRing[r.head] = r.curCross
	r.curCross = [domain.MaxPilotPoolSize]bool{}
	r.head = (r.head + 1) % liveSignalRingSize
	if r.count < liveSignalRingSize {
		r.count++
	}
	r.seq++
	if elapsed < 2_000_000 {
		r.bucketStartUs += liveSignalBucketUs
		if tsUs-r.bucketStartUs >= liveSignalBucketUs {
			r.bucketStartUs = tsUs
		}
	} else {
		r.bucketStartUs = tsUs
	}
	r.curPeak = rssi
}

func (e *Engine) recordLiveSignalCrossingLocked(gateID uint8, pilotPos int, peakTsUs uint64) {
	if gateID == 0 || pilotPos < 0 || pilotPos >= domain.MaxPilotPoolSize {
		return
	}
	if e.liveSigRings == nil {
		e.liveSigRings = make(map[uint8]*gateLiveSignalRing)
	}
	r := e.liveSigRings[gateID]
	if r == nil {
		r = &gateLiveSignalRing{}
		e.liveSigRings[gateID] = r
	}
	// Place marker on the actual peak bucket (not the later exit-edge frame) when within the ring.
	if r.hasCur && peakTsUs > 0 && peakTsUs < r.bucketStartUs && r.count > 0 {
		back := int((r.bucketStartUs-peakTsUs)/liveSignalBucketUs) + 1
		if back >= 1 && back <= r.count {
			idx := (r.head - back + liveSignalRingSize) % liveSignalRingSize
			r.crossRing[idx][pilotPos] = true
			return
		}
	}
	r.curCross[pilotPos] = true
}

// LiveStartGateSignals returns the latest peak-preserving 10 Hz smoothed RSSI slice
// for the Start/Finish gate timer (all up to 4 active pilots when soloIdx < 0,
// or solo pilot at 0-based index soloIdx in 0..3).
func (e *Engine) LiveStartGateSignals(isRace bool, soloIdx int) LiveStartGateSignalsSnapshot {
	e.mu.RLock()
	defer e.mu.RUnlock()

	hwMode := domain.NormalizeTimingHardwareMode(e.timingHardwareMode)
	scaleMode := SignalScaleDbm
	if domain.IsNode255ScaleMode(hwMode) {
		scaleMode = SignalScaleNode255
	} else if domain.IsLapRFMode(hwMode) {
		scaleMode = SignalScaleLapRF
	}

	snap := LiveStartGateSignalsSnapshot{
		ScaleMode: scaleMode,
		IsRace:    isRace,
		IsSolo:    soloIdx >= 0 && soloIdx < 8,
		SoloIdx:   soloIdx,
		EnterDbm:  -62.0,
		ExitDbm:   -72.0,
	}

	// Locate the Start/Finish gate (or nil if none configured).
	var sfGate *domain.TrackGate
	for i := range e.gates {
		if e.gates[i].Role == domain.GateRoleStartFinish {
			sfGate = &e.gates[i]
			break
		}
	}
	if sfGate == nil && len(e.gates) > 0 {
		sfGate = &e.gates[0]
	}
	if sfGate != nil {
		snap.GateID = sfGate.GateID
		snap.TimerID = sfGate.AssignedTimerID
		if sfGate.AssignedTimerID > 0 {
			if dt, ok := e.detected[sfGate.AssignedTimerID]; ok && dt != nil && dt.Online {
				snap.GateOnline = true
			} else if sfGate.Online {
				snap.GateOnline = true
			}
		}
	}

	// Resolve up to 8 displayed pilots (active heat seats in Race, checked-in on-track pilots in Practice).
	pilotBySlot := make(map[int]int, len(e.pilots))
	for i, p := range e.pilots {
		pilotBySlot[p.SlotIndex] = i
	}
	var chosenPos []int
	seenSlot := make(map[int]bool, 8)
	addSlot := func(slotIdx int) {
		if len(chosenPos) >= 8 || slotIdx <= 0 || seenSlot[slotIdx] {
			return
		}
		if pos, ok := pilotBySlot[slotIdx]; ok {
			chosenPos = append(chosenPos, pos)
			seenSlot[slotIdx] = true
		}
	}

	if isRace && e.raceState.RaceID != "" {
		// Prefer pilots seated in the active/selected heat.
		var curHeat *domain.RaceHeat
		targetID := e.raceState.ActiveHeatID
		if targetID != "" {
			for i := range e.raceState.Heats {
				if e.raceState.Heats[i].ID == targetID {
					curHeat = &e.raceState.Heats[i]
					break
				}
			}
		}
		if curHeat == nil && len(e.raceState.Heats) > 0 {
			curHeat = &e.raceState.Heats[0]
		}
		if curHeat != nil {
			for _, seat := range curHeat.Seats {
				if seat.PilotSlotIndex > 0 {
					addSlot(seat.PilotSlotIndex)
				}
			}
		}
	} else if !isRace {
		targetSessID := e.practiceState.ActiveSessionID
		if targetSessID == "" {
			targetSessID = e.practiceState.SelectedSessionID
		}
		if targetSessID != "" {
			for _, sess := range e.practiceState.Sessions {
				if sess.SessionID == targetSessID {
					for _, p := range sess.Pilots {
						if p.Channel > 0 {
							addSlot(p.SlotIndex)
						}
					}
					break
				}
			}
		}
	}
	// Fallback only when no active/selected Race heat or Practice session has active pilots.
	if len(chosenPos) == 0 {
		for _, p := range e.pilots {
			if len(chosenPos) >= 8 {
				break
			}
			if p.Enabled && p.Channel > 0 {
				addSlot(p.SlotIndex)
			}
		}
	}

	var ring *gateLiveSignalRing
	if sfGate != nil && e.liveSigRings != nil {
		ring = e.liveSigRings[sfGate.GateID]
	}

	maxPerPilot := 11
	if snap.IsSolo {
		maxPerPilot = 44
	} else if soloIdx == -2 {
		maxPerPilot = 25 // 2.5s window for Spectrum live level + peak-hold
	}
	avail := 0
	if ring != nil {
		snap.Seq = uint16(ring.seq & 0xFFFF)
		avail = ring.count
		if avail > maxPerPilot {
			avail = maxPerPilot
		}
	}
	snap.SampleCount = avail

	for idx, pos := range chosenPos {
		p := e.pilots[pos]
		var enter, exit float32
		var isCustom bool
		switch scaleMode {
		case SignalScaleNode255:
			enter, exit = rhThresholdsFor(sfGate, pos, p)
			isCustom = sfGate != nil && pos < domain.MaxPilotPoolSize && (sfGate.PilotCustomThresholds[pos] || sfGate.RHEnterThresholds[pos] > 0 || sfGate.RHExitThresholds[pos] > 0)
		case SignalScaleLapRF:
			enter = laprfThresholdFor(sfGate, pos, p)
			exit = 0
			isCustom = sfGate != nil && pos < domain.MaxPilotPoolSize && (sfGate.PilotCustomThresholds[pos] || sfGate.LapRFThresholds[pos] > 0)
		default:
			if sfGate != nil {
				enter, exit = thresholdsFor(sfGate, pos, p)
			} else {
				enter, exit = -62.0, -72.0
				if p.EnterThreshold < 0 {
					enter = p.EnterThreshold
					if p.ExitThreshold < 0 {
						exit = p.ExitThreshold
					}
				}
			}
			isCustom = sfGate != nil && pos < domain.MaxPilotPoolSize && (sfGate.PilotCustomThresholds[pos] || sfGate.EnterThresholds[pos] != 0 || sfGate.ExitThresholds[pos] != 0)
		}
		lp := LiveSignalPilot{
			SlotIndex: p.SlotIndex,
			Callsign:  p.Callsign,
			Band:      p.Band,
			Channel:   int(p.Channel),
			EnterDbm:  enter,
			ExitDbm:   exit,
			Custom:    isCustom,
		}
		if sfGate != nil && pos < domain.MaxPilotPoolSize {
			last := sfGate.LastRSSI[pos]
			if (scaleMode != SignalScaleDbm || last < 0) && last >= enter {
				lp.Above = true
			}
		}
		wantSamples := !snap.IsSolo || idx == snap.SoloIdx
		if wantSamples && ring != nil && avail > 0 && pos < domain.MaxPilotPoolSize {
			lp.Samples = make([]float32, avail)
			lp.Crossings = make([]bool, avail)
			start := (ring.head - avail + liveSignalRingSize) % liveSignalRingSize
			for k := 0; k < avail; k++ {
				idxR := (start + k) % liveSignalRingSize
				lp.Samples[k] = ring.ring[idxR][pos]
				lp.Crossings[k] = ring.crossRing[idxR][pos]
			}
		}
		snap.Pilots = append(snap.Pilots, lp)
	}

	if snap.IsSolo && snap.SoloIdx < len(snap.Pilots) {
		snap.EnterDbm = snap.Pilots[snap.SoloIdx].EnterDbm
		snap.ExitDbm = snap.Pilots[snap.SoloIdx].ExitDbm
	} else {
		snap.EnterDbm, snap.ExitDbm = gateGlobalThresholdsForMode(scaleMode, sfGate, e.rules, e.pilots)
	}

	return snap
}

func gateGlobalThresholdsForMode(scaleMode uint8, gate *domain.TrackGate, rules domain.TimingRules, pilots []domain.PilotSlot) (float32, float32) {
	switch scaleMode {
	case SignalScaleNode255:
		enter := float32(domain.DefaultRHEnterThreshold)
		exit := enter - defaultRHExitGap
		if rules.GlobalRHEnterThreshold > 0 {
			enter = clampRHEnterThreshold(rules.GlobalRHEnterThreshold)
		}
		if rules.GlobalRHExitThreshold > 0 {
			exit = clampRHExitThreshold(rules.GlobalRHExitThreshold, enter)
		}
		if gate != nil {
			if gate.GlobalRHEnterThreshold > 0 {
				enter = clampRHEnterThreshold(gate.GlobalRHEnterThreshold)
			}
			if gate.GlobalRHExitThreshold > 0 {
				exit = clampRHExitThreshold(gate.GlobalRHExitThreshold, enter)
			}
		}
		return enter, clampRHExitThreshold(exit, enter)
	case SignalScaleLapRF:
		thr := float32(domain.DefaultLapRFThreshold)
		if rules.GlobalLapRFThreshold > 0 {
			thr = clampLapRFThreshold(rules.GlobalLapRFThreshold)
		}
		if gate != nil && gate.GlobalLapRFThreshold > 0 {
			thr = clampLapRFThreshold(gate.GlobalLapRFThreshold)
		}
		return thr, 0
	default:
		return gateGlobalThresholds(gate, rules, pilots)
	}
}

func gateGlobalThresholds(gate *domain.TrackGate, rules domain.TimingRules, pilots []domain.PilotSlot) (float32, float32) {
	enter := float32(-62.0)
	exit := float32(-72.0)
	if len(pilots) > 0 && pilots[0].EnterThreshold < 0 {
		enter = pilots[0].EnterThreshold
		if pilots[0].ExitThreshold < 0 {
			exit = pilots[0].ExitThreshold
		}
	}
	if rules.GlobalEnterThreshold < 0 {
		enter = rules.GlobalEnterThreshold
	}
	if rules.GlobalExitThreshold < 0 {
		exit = rules.GlobalExitThreshold
	}
	if gate != nil {
		if gate.GlobalEnterThreshold < 0 {
			enter = gate.GlobalEnterThreshold
		}
		if gate.GlobalExitThreshold < 0 {
			exit = gate.GlobalExitThreshold
		}
	}
	return enter, clampExitDbm(exit, enter)
}

// NudgeStartGateThreshold adjusts the Enter threshold by deltaDbm (convenience wrapper).
func (e *Engine) NudgeStartGateThreshold(isRace bool, slotIndex int, deltaDbm float32) (float32, float32, error) {
	return e.NudgeStartGateThresholds(isRace, slotIndex, deltaDbm, 0)
}

// NudgeStartGateThresholds independently adjusts Enter and/or Exit thresholds on the Start/Finish gate
// (maintaining at least 2 dBm hysteresis: Exit <= Enter - 2) for all pilots (slotIndex == 0, preserving
// per-pilot custom overrides) or one specific pilot (slotIndex > 0, creating/updating that pilot's override).
func (e *Engine) NudgeStartGateThresholds(isRace bool, slotIndex int, deltaEnter, deltaExit float32) (float32, float32, error) {
	e.mu.RLock()
	var sfGate *domain.TrackGate
	for i := range e.gates {
		if e.gates[i].Role == domain.GateRoleStartFinish {
			sfGate = &e.gates[i]
			break
		}
	}
	if sfGate == nil && len(e.gates) > 0 {
		sfGate = &e.gates[0]
	}
	if sfGate == nil {
		e.mu.RUnlock()
		return -62, -72, nil
	}
	gateID := sfGate.GateID
	hwMode := domain.NormalizeTimingHardwareMode(e.timingHardwareMode)
	scaleMode := SignalScaleDbm
	if domain.IsNode255ScaleMode(hwMode) {
		scaleMode = SignalScaleNode255
	} else if domain.IsLapRFMode(hwMode) {
		scaleMode = SignalScaleLapRF
	}
	curEnter, curExit := gateGlobalThresholdsForMode(scaleMode, sfGate, e.rules, e.pilots)
	if slotIndex > 0 {
		for pos, p := range e.pilots {
			if p.SlotIndex == slotIndex {
				switch scaleMode {
				case SignalScaleNode255:
					curEnter, curExit = rhThresholdsFor(sfGate, pos, p)
				case SignalScaleLapRF:
					curEnter = laprfThresholdFor(sfGate, pos, p)
					curExit = 0
				default:
					curEnter, curExit = thresholdsFor(sfGate, pos, p)
				}
				break
			}
		}
	}
	raceID := e.raceState.RaceID
	pracID := e.practiceState.ActiveSessionID
	e.mu.RUnlock()

	var upd []domain.GateThresholdUpdate
	var newEnter, newExit float32
	switch scaleMode {
	case SignalScaleNode255:
		newEnter = clampRHEnterThreshold(curEnter + deltaEnter*4.0)
		newExit = clampRHExitThreshold(curExit+deltaExit*4.0, newEnter)
		upd = []domain.GateThresholdUpdate{{
			GateID:           gateID,
			SlotIndex:        slotIndex,
			RHEnterThreshold: newEnter,
			RHExitThreshold:  newExit,
		}}
	case SignalScaleLapRF:
		newEnter = clampLapRFThreshold(curEnter + deltaEnter*50.0)
		newExit = 0
		upd = []domain.GateThresholdUpdate{{
			GateID:         gateID,
			SlotIndex:      slotIndex,
			LapRFThreshold: newEnter,
		}}
	default:
		newEnter = curEnter + deltaEnter
		if newEnter < -94 {
			newEnter = -94
		} else if newEnter > -35 {
			newEnter = -35
		}
		newExit = curExit + deltaExit
		if newExit > newEnter-2 {
			newExit = newEnter - 2
		}
		if newExit < -98 {
			newExit = -98
		}
		upd = []domain.GateThresholdUpdate{{
			GateID:    gateID,
			SlotIndex: slotIndex,
			EnterDbm:  newEnter,
			ExitDbm:   newExit,
		}}
	}
	var err error
	if isRace && raceID != "" {
		err = e.SetRaceGateThresholds(raceID, upd)
	} else if !isRace && pracID != "" {
		err = e.SetPracticeGateThresholds(pracID, upd)
	} else {
		err = e.SetGateThresholds(upd)
	}
	return newEnter, newExit, err
}

// ResetStartGatePilotThreshold clears a pilot's custom Enter/Exit threshold override on the Start/Finish gate
// so they inherit the gate's Global ("All") threshold again.
func (e *Engine) ResetStartGatePilotThreshold(isRace bool, slotIndex int) error {
	if slotIndex <= 0 {
		return nil
	}
	e.mu.RLock()
	var sfGate *domain.TrackGate
	for i := range e.gates {
		if e.gates[i].Role == domain.GateRoleStartFinish {
			sfGate = &e.gates[i]
			break
		}
	}
	if sfGate == nil && len(e.gates) > 0 {
		sfGate = &e.gates[0]
	}
	if sfGate == nil {
		e.mu.RUnlock()
		return nil
	}
	gateID := sfGate.GateID
	raceID := e.raceState.RaceID
	pracID := e.practiceState.ActiveSessionID
	e.mu.RUnlock()

	upd := []domain.GateThresholdUpdate{{
		GateID:    gateID,
		SlotIndex: slotIndex,
		EnterDbm:  0,
		ExitDbm:   0,
	}}
	if isRace && raceID != "" {
		return e.SetRaceGateThresholds(raceID, upd)
	}
	if !isRace && pracID != "" {
		return e.SetPracticeGateThresholds(pracID, upd)
	}
	return e.SetGateThresholds(upd)
}
