package tracker

import (
	"math"

	"slaprf/internal/domain"
)

// GatePassStartSubscriber is an optional interface implemented by low-latency pilot feedback
// sinks (such as the ExpressLRS Goggles Backpack OSD dispatcher) that display an immediate
// gate-pass indicator (`[ drone ]`) as soon as a valid pass enters/crests the gate, before
// the full pass drops below `exitThreshold` to finalize the centroid lap time.
type GatePassStartSubscriber interface {
	OnGatePassStarted(slotIndex int, isStartFinish bool)
}

type earlyGatePassEvent struct {
	slotIndex     int
	isStartFinish bool
}

type earlyPassObs struct {
	inGate              bool
	flashFired          bool
	flashFiredSinceExit bool
	hadFlashOnLastExit  bool
	awaitingRearm       bool
	enterTsUs           uint64
	aboveEnterUs        uint64
	aboveEnterAreaDbSec float64
	aboveExitAreaDbSec  float64
	peakRSSI            float32
	peakTsUs            uint64
	prevRSSI            float32
	fallingStreak       int
	lastExitUs          uint64
	lastSampleTsUs      uint64
	lastFlashTsUs       uint64
	lastBeepMode        domain.CrossingBeepMode
}

func isPilotRacingInHeat(h *domain.RaceHeat, slotIndex int) bool {
	if h == nil {
		return false
	}
	for i := range h.Seats {
		if h.Seats[i].PilotSlotIndex == slotIndex {
			return h.Seats[i].Status == domain.PilotHeatRacing
		}
	}
	return false
}

func (e *Engine) clearPilotEarlyPassLocked(slotIndex int) {
	for k := range e.earlyPassStates {
		if k.slotIndex == slotIndex {
			delete(e.earlyPassStates, k)
		}
	}
}

// evaluateEarlyGatePassLocked runs a low-latency Schmitt + crest/energy check on each C1-smoothed
// dBm telemetry sample (mirroring the client crossing-beep detector) so pilots wearing ExpressLRS
// Backpack goggles see `[ drone ]` right as they fly through the gate rather than waiting 0.3–1.4 s
// for indoor reflections to fall below `exitThreshold`.
func (e *Engine) evaluateEarlyGatePassLocked(
	pilot domain.PilotSlot,
	gate domain.TrackGate,
	s float32,
	tsUs uint64,
	enter float32,
	exit float32,
	useAIDetector bool,
	candidateCompleted bool,
) bool {
	if useAIDetector || !e.raceArmed || !pilot.Enabled || pilot.Channel == 0 {
		return false
	}
	hwMode := domain.NormalizeTimingHardwareMode(e.timingHardwareMode)
	if domain.IsNode255ScaleMode(hwMode) {
		return false
	}

	isSF := gate.Role == domain.GateRoleStartFinish
	if !isSF {
		return false
	}
	if e.isLiveRaceHeatActiveLocked() {
		h := e.findLiveRunningHeatLocked()
		if h == nil || h.State != domain.HeatRunning || h.StartMode != domain.StartModeStaggered || !isPilotRacingInHeat(h, pilot.SlotIndex) {
			return false
		}
	} else if e.raceState.Mode == domain.ModeRace && e.practiceState.ActiveSessionID == "" {
		return false
	}

	if e.earlyPassStates == nil {
		e.earlyPassStates = make(map[detKey]*earlyPassObs)
	}
	r := gate.RulesForPilot(e.rules, pilot.SlotIndex)
	dkey := detKey{gate.GateID, pilot.SlotIndex}
	st := e.earlyPassStates[dkey]
	if st == nil {
		st = &earlyPassObs{
			peakRSSI:     -127,
			prevRSSI:     -127,
			lastBeepMode: r.BeepMode,
		}
		e.earlyPassStates[dkey] = st
	} else if st.lastBeepMode != r.BeepMode {
		st.lastBeepMode = r.BeepMode
		st.lastFlashTsUs = 0
		st.flashFiredSinceExit = false
	}

	if s <= -120 || math.IsNaN(float64(s)) {
		st.inGate = false
		st.flashFired = false
		st.flashFiredSinceExit = false
		st.awaitingRearm = false
		return false
	}
	if st.lastSampleTsUs > 0 && (tsUs < st.lastSampleTsUs || tsUs-st.lastSampleTsUs > 350_000) {
		if tsUs+1_000_000 < st.lastSampleTsUs {
			st.lastFlashTsUs = 0
		}
		st.inGate = false
		st.flashFired = false
		st.flashFiredSinceExit = false
		st.awaitingRearm = false
	}

	minLapUs := uint64(math.Max(0, r.MinLapSec) * 1e6)
	var centroidGuardUs uint64
	if minLapUs >= 2_000_000 {
		centroidGuardUs = 150_000
	}
	ckey := detectorKey(gate.GateID, pilot.SlotIndex)
	lastAccUs := e.lastAcceptedUs[ckey]

	isShortOrIneligibleAt := func(candTsUs uint64) bool {
		prog := e.progress[pilot.SlotIndex]
		progActive := prog != nil && (prog.lastGateID == 0 || seconds(prog.lastGateTimeUs, candTsUs) <= r.MaxLapSec)
		if progActive && prog.lapStartUs > 0 {
			// Only flash `[ <drone> ]` on the initial lap-starting crossing (when no active lap clock
			// is running yet); regular lap completions display the finalized lap time directly.
			return true
		}
		if minLapUs > 0 {
			if st.lastFlashTsUs > 0 && candTsUs < st.lastFlashTsUs+minLapUs {
				return true
			}
			if lastAccUs > 0 && candTsUs < lastAccUs+minLapUs+centroidGuardUs {
				return true
			}
		}
		return false
	}

	var dtUs uint64
	if st.lastSampleTsUs > 0 && tsUs > st.lastSampleTsUs {
		dtUs = tsUs - st.lastSampleTsUs
		if dtUs > 120_000 {
			dtUs = 120_000
		}
	}
	st.lastSampleTsUs = tsUs

	effExit := exit
	if effExit == 0 || effExit > enter-2 {
		effExit = enter - 2
	}
	if s <= effExit {
		st.flashFiredSinceExit = false
	}

	if !st.inGate {
		if st.awaitingRearm {
			var rearmed bool
			if st.flashFiredSinceExit {
				rearmed = s <= effExit
			} else {
				rearmed = s <= effExit ||
					(s <= enter-3 && tsUs >= st.lastExitUs+600_000) ||
					(s < enter && tsUs >= st.lastExitUs+2_500_000)
			}
			if !rearmed {
				return false
			}
			st.awaitingRearm = false
		}
		lockedOut := st.lastExitUs > 0 && tsUs <= st.lastExitUs+250_000
		if s >= enter && !lockedOut {
			st.inGate = true
			st.flashFired = false
			st.hadFlashOnLastExit = false
			st.enterTsUs = tsUs
			st.aboveEnterUs = 0
			st.aboveEnterAreaDbSec = 0
			st.aboveExitAreaDbSec = 0
			st.peakRSSI = s
			st.peakTsUs = tsUs
			st.prevRSSI = s
			st.fallingStreak = 0
			if r.BeepMode == domain.BeepModeEnter &&
				s >= enter+2.0 &&
				!st.flashFiredSinceExit &&
				!isShortOrIneligibleAt(tsUs) {
				st.flashFired = true
				st.flashFiredSinceExit = true
				st.lastFlashTsUs = tsUs
				return true
			}
		}
		return false
	}

	if dtUs > 0 {
		dtSec := float64(dtUs) / 1e6
		if s >= enter {
			st.aboveEnterUs += dtUs
		}
		if s > enter || st.prevRSSI > enter {
			h0 := math.Max(0, float64(st.prevRSSI-enter))
			h1 := math.Max(0, float64(s-enter))
			st.aboveEnterAreaDbSec += 0.5 * (h0 + h1) * dtSec
		}
		if s > effExit || st.prevRSSI > effExit {
			x0 := math.Max(0, float64(st.prevRSSI-effExit))
			x1 := math.Max(0, float64(s-effExit))
			st.aboveExitAreaDbSec += 0.5 * (x0 + x1) * dtSec
		}
	}

	if s >= st.peakRSSI {
		st.peakRSSI = s
		st.peakTsUs = tsUs
		st.fallingStreak = 0
	} else if s <= st.prevRSSI-0.05 {
		st.fallingStreak++
	} else if s > st.prevRSSI+0.2 {
		st.fallingStreak = 0
	}
	st.prevRSSI = s

	triggered := false
	if r.BeepMode == domain.BeepModeEnter {
		if !st.flashFired &&
			!st.flashFiredSinceExit &&
			st.peakRSSI >= enter+2.0 &&
			!candidateCompleted &&
			!isShortOrIneligibleAt(tsUs) {
			st.flashFired = true
			st.flashFiredSinceExit = true
			st.lastFlashTsUs = tsUs
			triggered = true
		}
	} else {
		minCrossSec := math.Max(0.05, r.MinCrossingSec)
		minServerFullAreaDbSec := math.Max(1.0, minCrossSec*12.0)
		// Match `checkSpikeRejectionLocked` (`crossing_rules.go:471-502`) so brief RF spikes (< 1.44 dB*s)
		// never false-flash `[ <drone> ]`, while genuine passes trigger early (~75-140 ms after entering
		// the gate, without waiting for the peak to turn downward).
		fastPassEntry := st.peakRSSI >= enter+4.0 &&
			float64(st.aboveEnterUs) >= math.Max(70_000, minCrossSec*600_000) &&
			st.aboveExitAreaDbSec >= math.Max(0.45, minServerFullAreaDbSec*0.38)
		shallowPassEntry := st.peakRSSI >= enter+1.8 &&
			float64(st.aboveEnterUs) >= math.Max(120_000, minCrossSec*1_000_000) &&
			st.aboveEnterAreaDbSec >= math.Max(0.18, minCrossSec*1.5) &&
			st.aboveExitAreaDbSec >= math.Max(0.65, minServerFullAreaDbSec*0.50)
		if !st.flashFired && !st.flashFiredSinceExit && !candidateCompleted && (fastPassEntry || shallowPassEntry) {
			refTsUs := st.peakTsUs
			if refTsUs == 0 {
				refTsUs = tsUs
			}
			if !isShortOrIneligibleAt(refTsUs) {
				st.flashFired = true
				st.flashFiredSinceExit = true
				st.lastFlashTsUs = refTsUs
				triggered = true
			}
		}
	}

	exitedBelow := s <= effExit
	exitedValley := !exitedBelow &&
		!st.flashFiredSinceExit &&
		s <= enter-3 &&
		st.peakRSSI-s >= 10 &&
		tsUs >= st.peakTsUs+500_000
	if exitedBelow || exitedValley {
		st.hadFlashOnLastExit = st.flashFired || triggered
		st.inGate = false
		st.lastExitUs = tsUs
		st.awaitingRearm = !exitedBelow
		if exitedBelow {
			st.flashFiredSinceExit = false
		}
	} else if tsUs > st.enterTsUs && tsUs-st.enterTsUs > 8_000_000 {
		if !st.flashFiredSinceExit &&
			st.peakRSSI >= enter+3 &&
			s <= enter-2 &&
			st.peakRSSI-s >= 6 {
			st.inGate = false
			st.lastExitUs = tsUs
			st.awaitingRearm = true
		} else if !st.flashFiredSinceExit {
			st.inGate = false
		}
	}
	return triggered
}
