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
	Above     bool
	Samples   []float32 // chronological oldest->newest (up to 11 in All mode, 44 in Solo mode)
	Crossings []bool    // aligned 1:1 with Samples: true where an accepted crossing occurred
}

// LiveStartGateSignalsSnapshot is a compact snapshot of the Start/Finish gate's live 10 Hz RSSI stream.
type LiveStartGateSignalsSnapshot struct {
	GateID      uint8
	TimerID     uint8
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

	snap := LiveStartGateSignalsSnapshot{
		IsRace:   isRace,
		IsSolo:   soloIdx >= 0 && soloIdx < 4,
		SoloIdx:  soloIdx,
		EnterDbm: -62.0,
		ExitDbm:  -72.0,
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

	// Resolve up to 4 displayed pilots (ordered for stable trace colors & scope pills).
	pilotBySlot := make(map[int]int, len(e.pilots))
	for i, p := range e.pilots {
		pilotBySlot[p.SlotIndex] = i
	}
	var chosenPos []int
	seenSlot := make(map[int]bool, 4)
	addSlot := func(slotIdx int) {
		if len(chosenPos) >= 4 || slotIdx <= 0 || seenSlot[slotIdx] {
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
	} else if !isRace && e.practiceState.ActiveSessionID != "" {
		for _, sess := range e.practiceState.Sessions {
			if sess.SessionID == e.practiceState.ActiveSessionID {
				for _, p := range sess.Pilots {
					if p.Channel > 0 {
						addSlot(p.SlotIndex)
					}
				}
				break
			}
		}
	}
	// Fallback: fill remaining slots with enabled directory pilots on active channels.
	for _, p := range e.pilots {
		if len(chosenPos) >= 4 {
			break
		}
		if p.Enabled && p.Channel > 0 {
			addSlot(p.SlotIndex)
		}
	}

	var ring *gateLiveSignalRing
	if sfGate != nil && e.liveSigRings != nil {
		ring = e.liveSigRings[sfGate.GateID]
	}

	maxPerPilot := 11
	if snap.IsSolo {
		maxPerPilot = 44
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
		enter := float32(-62.0)
		exit := float32(-72.0)
		if sfGate != nil {
			enter, exit = thresholdsFor(sfGate, pos, p)
		} else if p.EnterThreshold < 0 {
			enter = p.EnterThreshold
			if p.ExitThreshold < 0 {
				exit = p.ExitThreshold
			}
		}
		lp := LiveSignalPilot{
			SlotIndex: p.SlotIndex,
			Callsign:  p.Callsign,
			Band:      p.Band,
			Channel:   int(p.Channel),
			EnterDbm:  enter,
			ExitDbm:   exit,
		}
		if sfGate != nil && pos < domain.MaxPilotPoolSize && sfGate.LastRSSI[pos] >= enter {
			lp.Above = true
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
	} else if len(snap.Pilots) > 0 {
		snap.EnterDbm = snap.Pilots[0].EnterDbm
		snap.ExitDbm = snap.Pilots[0].ExitDbm
	}

	return snap
}

// NudgeStartGateThreshold adjusts the Enter threshold by deltaDbm (convenience wrapper).
func (e *Engine) NudgeStartGateThreshold(isRace bool, slotIndex int, deltaDbm float32) (float32, float32, error) {
	return e.NudgeStartGateThresholds(isRace, slotIndex, deltaDbm, 0)
}

// NudgeStartGateThresholds independently adjusts Enter and/or Exit thresholds on the Start/Finish gate
// (maintaining at least 2 dBm hysteresis: Exit <= Enter - 2) for all pilots (slotIndex == 0) or one pilot.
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
	curEnter := float32(-62.0)
	curExit := float32(-72.0)
	for pos, p := range e.pilots {
		if slotIndex == 0 || p.SlotIndex == slotIndex {
			curEnter, curExit = thresholdsFor(sfGate, pos, p)
			break
		}
	}
	raceID := e.raceState.RaceID
	pracID := e.practiceState.ActiveSessionID
	e.mu.RUnlock()

	newEnter := curEnter + deltaEnter
	if newEnter < -94 {
		newEnter = -94
	} else if newEnter > -35 {
		newEnter = -35
	}
	newExit := curExit + deltaExit
	if newExit > newEnter-2 {
		newExit = newEnter - 2
	}
	if newExit < -98 {
		newExit = -98
	}

	upd := []domain.GateThresholdUpdate{{
		GateID:    gateID,
		SlotIndex: slotIndex,
		EnterDbm:  newEnter,
		ExitDbm:   newExit,
	}}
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
