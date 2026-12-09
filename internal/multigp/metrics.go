package multigp

import (
	"math"

	"slaprf/internal/domain"
)

func roundMillis(sec float64) float64 {
	if sec <= 0 || math.IsNaN(sec) || math.IsInf(sec, 0) {
		return 0
	}
	return math.Round(sec*1000.0) / 1000.0
}

// ComputeSeatMetrics calculates MultiGP `assignSlot` timing metrics from a SlapRF HeatSeat,
// honoring invalidated laps (`HeatLap.Invalidated`), holeshot (`LapNumber == 0`), and DQ/DNS status.
func ComputeSeatMetrics(seat domain.HeatSeat, scoringDisabled bool) AssignSlotData {
	if seat.PilotSlotIndex <= 0 || seat.Status == domain.PilotHeatDNS || seat.Status == domain.PilotHeatDQ {
		return AssignSlotData{}
	}

	orderedSplits := make([]float64, 0, len(seat.Laps))
	validCount := 0
	var totalSum float64
	var best1 float64
	hasInvalid := false
	for _, lap := range seat.Laps {
		if lap.LapNumber < 1 {
			if lap.Invalidated {
				hasInvalid = true
			}
			continue // Lap 0 is holeshot; Lap -1 is an ignored false-trigger crossing merged into next lap
		}
		if lap.Invalidated || !(lap.SplitTimeSec > 0) {
			hasInvalid = true
			orderedSplits = append(orderedSplits, -1) // Scratched lap breaks consecutive windows
			continue
		}
		validCount++
		orderedSplits = append(orderedSplits, lap.SplitTimeSec)
		totalSum += lap.SplitTimeSec
		if best1 == 0 || lap.SplitTimeSec < best1 {
			best1 = lap.SplitTimeSec
		}
	}

	var best2 float64
	for i := 0; i+1 < len(orderedSplits); i++ {
		if orderedSplits[i] <= 0 || orderedSplits[i+1] <= 0 {
			continue
		}
		s2 := orderedSplits[i] + orderedSplits[i+1]
		if best2 == 0 || s2 < best2 {
			best2 = s2
		}
	}

	var best3 float64
	for i := 0; i+2 < len(orderedSplits); i++ {
		if orderedSplits[i] <= 0 || orderedSplits[i+1] <= 0 || orderedSplits[i+2] <= 0 {
			continue
		}
		s3 := orderedSplits[i] + orderedSplits[i+1] + orderedSplits[i+2]
		if best3 == 0 || s3 < best3 {
			best3 = s3
		}
	}

	totalTime := totalSum
	if !hasInvalid && seat.TotalTimeSec > totalSum && validCount > 0 {
		totalTime = seat.TotalTimeSec
	}

	var score float64
	if !scoringDisabled {
		rank := seat.Position
		if seat.ManualPosition > 0 {
			rank = seat.ManualPosition
		}
		if seat.Points > 0 {
			score = float64(seat.Points)
		} else if rank > 0 {
			pts := 7 - rank
			if pts < 1 {
				pts = 1
			}
			score = float64(pts)
		}
	}

	return AssignSlotData{
		Score:                       score,
		TotalLaps:                   validCount,
		TotalTime:                   roundMillis(totalTime),
		FastestLapTime:              roundMillis(best1),
		Fastest2ConsecutiveLapsTime: roundMillis(best2),
		Fastest3ConsecutiveLapsTime: roundMillis(best3),
	}
}
