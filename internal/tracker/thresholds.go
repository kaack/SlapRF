package tracker

import (
	"errors"

	"slaprf/internal/domain"
)

var ErrUnknownPilot = errors.New("unknown pilot slot")

// defaultExitGapDb is how far below the enter threshold the exit threshold sits when the
// pilot's own pair doesn't say otherwise.
const (
	defaultExitGapDb float32 = 10
	defaultRHExitGap float32 = 25
)

// SetGateThresholds applies track-wide (`GateID == 0` = all timers) or per-gate (`GateID > 0`)
// enter and exit thresholds across all pilots (`SlotIndex == 0`) or a single pilot (`SlotIndex > 0`).
// All updates are validated before any is applied.
func (e *Engine) SetGateThresholds(updates []domain.GateThresholdUpdate) error {
	e.mu.Lock()
	hwMode := domain.NormalizeTimingHardwareMode(e.timingHardwareMode)
	nextRules := e.rules
	nextGates, sfGateUpdated, err := e.applyGateThresholdsToSliceLocked(e.gates, &nextRules, updates, true)
	if err != nil {
		e.mu.Unlock()
		return err
	}
	e.gates = nextGates
	rulesBaselineChanged := nextRules != e.rules
	e.rules = nextRules

	// Keep Start/Finish seat threshold snapshots and editable race/practice track snapshots in sync
	var raceSnap *domain.RaceTournamentState
	if sfGateUpdated || rulesBaselineChanged {
		if rulesBaselineChanged && isRaceTrackEditable(&e.raceState) {
			cpRules := resolveTimingRules(e.raceState.Rules, e.rules)
			cpRules.GlobalEnterThreshold = nextRules.GlobalEnterThreshold
			cpRules.GlobalExitThreshold = nextRules.GlobalExitThreshold
			cpRules.GlobalLapRFThreshold = nextRules.GlobalLapRFThreshold
			cpRules.GlobalRHEnterThreshold = nextRules.GlobalRHEnterThreshold
			cpRules.GlobalRHExitThreshold = nextRules.GlobalRHExitThreshold
			e.raceState.Rules = &cpRules
			for i := range e.eventState.Races {
				if e.eventState.Races[i].RaceID == e.raceState.RaceID && isRaceTrackEditable(&e.eventState.Races[i]) {
					cp2 := cpRules
					e.eventState.Races[i].Rules = &cp2
				}
			}
		}
		raceSnap = e.syncStartFinishThresholdsToRaceLocked(hwMode)
	}
	var practiceSnap *domain.PracticeManagerState
	if !e.isLiveRaceHeatActiveLocked() && e.practiceState.ActiveSessionID != "" {
		if sess := e.findPracticeSessionLocked(e.practiceState.ActiveSessionID); sess != nil {
			sess.TrackInitialized = true
			sess.TrackSnapshot = e.snapshotOrderedGatesLocked()
			if rulesBaselineChanged {
				cpRules := resolveTimingRules(sess.Rules, e.rules)
				cpRules.GlobalEnterThreshold = nextRules.GlobalEnterThreshold
				cpRules.GlobalExitThreshold = nextRules.GlobalExitThreshold
				cpRules.GlobalLapRFThreshold = nextRules.GlobalLapRFThreshold
				cpRules.GlobalRHEnterThreshold = nextRules.GlobalRHEnterThreshold
				cpRules.GlobalRHExitThreshold = nextRules.GlobalRHExitThreshold
				sess.Rules = &cpRules
			}
			cp := clonePracticeManagerState(e.practiceState)
			practiceSnap = &cp
		}
	}

	pilots := append([]domain.PilotSlot(nil), e.pilots...)
	gates := append([]domain.TrackGate(nil), e.gates...)
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.Unlock()

	for _, s := range subs {
		s.OnConfigUpdated(pilots, gates)
	}
	if raceSnap != nil {
		e.notifyRaceUpdated(*raceSnap, nil, subs)
	}
	if practiceSnap != nil {
		e.notifyPracticeUpdated(*practiceSnap, subs)
	}
	return nil
}

func (e *Engine) syncStartFinishThresholdsToRaceLocked(hwMode domain.TimingHardwareMode) *domain.RaceTournamentState {
	if !e.raceState.Generated {
		return nil
	}
	var sfGate *domain.TrackGate
	for gi := range e.gates {
		if e.gates[gi].Role == domain.GateRoleStartFinish {
			sfGate = &e.gates[gi]
			break
		}
	}
	if sfGate == nil {
		return nil
	}
	changedRace := false
	for hi := range e.raceState.Heats {
		h := &e.raceState.Heats[hi]
		if h.State == domain.HeatConfirmed {
			continue
		}
		for si := range h.Seats {
			slotIdx := h.Seats[si].PilotSlotIndex
			if slotIdx <= 0 {
				continue
			}
			pPos := e.slotPositionLocked(slotIdx)
			if pPos < 0 {
				continue
			}
			var en, ex float32
			switch hwMode {
			case domain.HardwareModeLapRF, domain.HardwareModeLapRFUSB:
				en = laprfThresholdFor(sfGate, pPos, e.pilots[pPos])
				ex = en
			case domain.HardwareModeRotorHazard, domain.HardwareModeRotorHazardUSB, domain.HardwareModeFPVGate, domain.HardwareModeFPVGateUSBNet, domain.HardwareModeFPVGateUSB:
				en, ex = rhThresholdsFor(sfGate, pPos, e.pilots[pPos])
			default:
				en, ex = thresholdsFor(sfGate, pPos, e.pilots[pPos])
			}
			if h.Seats[si].EnterRssiDbm != en || h.Seats[si].ExitRssiDbm != ex {
				h.Seats[si].EnterRssiDbm = en
				h.Seats[si].ExitRssiDbm = ex
				changedRace = true
			}
		}
	}
	if isRaceTrackEditable(&e.raceState) {
		e.raceState.TrackSnapshot = e.snapshotOrderedGatesLocked()
		changedRace = true
	}
	if !changedRace {
		return nil
	}
	e.syncActiveRaceToEventLocked()
	cp := cloneRaceState(e.raceState)
	return &cp
}

// thresholdsFor returns the enter / exit thresholds a gate uses for the pilot at position slotPos.
// Precedence: per-pilot override -> gate Global*Threshold ("All") -> pilot's own default.
func thresholdsFor(gate *domain.TrackGate, slotPos int, pilot domain.PilotSlot) (enter, exit float32) {
	gap := pilot.EnterThreshold - pilot.ExitThreshold
	if gap < domain.MinHysteresisGapDb {
		gap = defaultExitGapDb
	}
	enter = pilot.EnterThreshold
	if gate != nil {
		hasPerSlotEnter := slotPos >= 0 && slotPos < len(gate.EnterThresholds) && gate.EnterThresholds[slotPos] != 0
		hasPerSlotExit := slotPos >= 0 && slotPos < len(gate.ExitThresholds) && gate.ExitThresholds[slotPos] != 0
		if hasPerSlotEnter {
			enter = gate.EnterThresholds[slotPos]
			if hasPerSlotExit {
				return enter, clampExitDbm(gate.ExitThresholds[slotPos], enter)
			}
			if gate.GlobalExitThreshold != 0 {
				return enter, clampExitDbm(gate.GlobalExitThreshold, enter)
			}
			return enter, clampExitDbm(enter-gap, enter)
		}
		if gate.GlobalEnterThreshold != 0 {
			enter = gate.GlobalEnterThreshold
			if hasPerSlotExit {
				return enter, clampExitDbm(gate.ExitThresholds[slotPos], enter)
			}
			if gate.GlobalExitThreshold != 0 {
				return enter, clampExitDbm(gate.GlobalExitThreshold, enter)
			}
			return enter, clampExitDbm(enter-gap, enter)
		}
		if hasPerSlotExit {
			return enter, clampExitDbm(gate.ExitThresholds[slotPos], enter)
		}
		if gate.GlobalExitThreshold != 0 {
			return enter, clampExitDbm(gate.GlobalExitThreshold, enter)
		}
	}
	return enter, clampExitDbm(enter-gap, enter)
}

func clampExitDbm(v float32, enter float32) float32 {
	maxExit := enter - domain.MinHysteresisGapDb
	minExit := domain.MinThresholdDbm - domain.MinHysteresisGapDb
	if v < minExit {
		return minExit
	}
	if v > maxExit {
		return maxExit
	}
	return v
}

func (e *Engine) slotPositionLocked(slotIndex int) int {
	for i := range e.pilots {
		if e.pilots[i].SlotIndex == slotIndex {
			return i
		}
	}
	return -1
}

func clampDbm(v float32) float32 {
	if v < domain.MinThresholdDbm {
		return domain.MinThresholdDbm
	}
	if v > domain.MaxThresholdDbm {
		return domain.MaxThresholdDbm
	}
	return v
}

func clampLapRFThreshold(v float32) float32 {
	if v < domain.MinLapRFThreshold {
		return domain.MinLapRFThreshold
	}
	if v > domain.MaxLapRFThreshold {
		return domain.MaxLapRFThreshold
	}
	return v
}

func laprfThresholdFor(gate *domain.TrackGate, slotPos int, pilot domain.PilotSlot) float32 {
	if gate != nil {
		if slotPos >= 0 && slotPos < len(gate.LapRFThresholds) && gate.LapRFThresholds[slotPos] > 0 {
			return clampLapRFThreshold(gate.LapRFThresholds[slotPos])
		}
		if gate.GlobalLapRFThreshold > 0 {
			return clampLapRFThreshold(gate.GlobalLapRFThreshold)
		}
	}
	if pilot.LapRFThreshold > 0 {
		return clampLapRFThreshold(pilot.LapRFThreshold)
	}
	return domain.DefaultLapRFThreshold
}

func clampRHEnterThreshold(v float32) float32 {
	if v < domain.MinRHThreshold {
		return domain.MinRHThreshold
	}
	if v > domain.MaxRHThreshold {
		return domain.MaxRHThreshold
	}
	return v
}

func clampRHExitThreshold(v float32, enter float32) float32 {
	maxExit := enter - domain.MinRHHysteresisGap
	if maxExit < 5 {
		maxExit = 5
	}
	if v < 5 {
		return 5
	}
	if v > maxExit {
		return maxExit
	}
	return v
}

// dbmToRHEnter scales a SlapRF dBm enter threshold (-95..-20, default -58)
// onto RotorHazard's 0..255 RX5808 RSSI scale (default 95, 2.5 units per dB).
func dbmToRHEnter(dbm float32) float32 {
	if dbm == 0 {
		return domain.DefaultRHEnterThreshold
	}
	return clampRHEnterThreshold(domain.DefaultRHEnterThreshold + (dbm+58)*2.5)
}

// dbmToRHExit scales a SlapRF dBm exit threshold onto RotorHazard's 0..255 RSSI scale.
func dbmToRHExit(dbm float32, rhEnter float32) float32 {
	if dbm == 0 {
		return clampRHExitThreshold(rhEnter-defaultRHExitGap, rhEnter)
	}
	return clampRHExitThreshold(domain.DefaultRHEnterThreshold+(dbm+58)*2.5, rhEnter)
}

func rhThresholdsFor(gate *domain.TrackGate, slotPos int, pilot domain.PilotSlot) (enter, exit float32) {
	pEn := pilot.RHEnterThreshold
	if pEn <= 0 {
		pEn = dbmToRHEnter(pilot.EnterThreshold)
	} else {
		pEn = clampRHEnterThreshold(pEn)
	}
	pEx := pilot.RHExitThreshold
	if pEx <= 0 {
		if pilot.ExitThreshold != 0 {
			pEx = dbmToRHExit(pilot.ExitThreshold, pEn)
		} else {
			pEx = pEn - defaultRHExitGap
		}
	}
	pEx = clampRHExitThreshold(pEx, pEn)
	gap := pEn - pEx
	if gap < domain.MinRHHysteresisGap {
		gap = defaultRHExitGap
	}

	enter = pEn
	if gate != nil {
		hasSlotRH := slotPos >= 0 && slotPos < len(gate.RHEnterThresholds) && gate.RHEnterThresholds[slotPos] > 0
		hasSlotDbm := slotPos >= 0 && slotPos < len(gate.EnterThresholds) && gate.EnterThresholds[slotPos] != 0
		if hasSlotRH {
			enter = clampRHEnterThreshold(gate.RHEnterThresholds[slotPos])
		} else if hasSlotDbm {
			enter = dbmToRHEnter(gate.EnterThresholds[slotPos])
		} else if gate.GlobalRHEnterThreshold > 0 {
			enter = clampRHEnterThreshold(gate.GlobalRHEnterThreshold)
		} else if gate.GlobalEnterThreshold != 0 {
			enter = dbmToRHEnter(gate.GlobalEnterThreshold)
		}
		if slotPos >= 0 && slotPos < len(gate.RHExitThresholds) && gate.RHExitThresholds[slotPos] > 0 {
			return enter, clampRHExitThreshold(gate.RHExitThresholds[slotPos], enter)
		}
		if slotPos >= 0 && slotPos < len(gate.ExitThresholds) && gate.ExitThresholds[slotPos] != 0 {
			return enter, dbmToRHExit(gate.ExitThresholds[slotPos], enter)
		}
		if gate.GlobalRHExitThreshold > 0 {
			return enter, clampRHExitThreshold(gate.GlobalRHExitThreshold, enter)
		}
		if gate.GlobalExitThreshold != 0 {
			return enter, dbmToRHExit(gate.GlobalExitThreshold, enter)
		}
	}
	return enter, clampRHExitThreshold(enter-gap, enter)
}
