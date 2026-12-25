package api

import (
	"testing"

	"slaprf/internal/domain"
)

func TestComputeRadioStandingsCutline(t *testing.T) {
	t.Run("bracket mid-race places cutline above first Eliminated pilot", func(t *testing.T) {
		rs := &domain.RaceTournamentState{
			Config: domain.RaceSetupConfig{MainFormat: domain.FormatDoubleElimination, PilotsPerHeat: 4},
			Standings: []domain.TournamentStanding{
				{Rank: 1, PilotSlotIndex: 1, Callsign: "FAERRY", BracketStatus: "Winners Bracket"},
				{Rank: 2, PilotSlotIndex: 2, Callsign: "MeWo", BracketStatus: "Winners Bracket"},
				{Rank: 3, PilotSlotIndex: 3, Callsign: "Din", BracketStatus: "Redemption"},
				{Rank: 4, PilotSlotIndex: 4, Callsign: "FreeLove", BracketStatus: "Redemption"},
				{Rank: 5, PilotSlotIndex: 9, Callsign: "OneEye", BracketStatus: "Eliminated (5th)"},
				{Rank: 6, PilotSlotIndex: 8, Callsign: "Kyosan", BracketStatus: "Eliminated (6th)"},
			},
			Heats: []domain.RaceHeat{
				{ID: "W3-1", BracketLane: "winners", State: domain.HeatStaged},
				{ID: "L3-1", BracketLane: "losers", State: domain.HeatWaiting},
				{ID: "GF-1", BracketLane: "finals", State: domain.HeatWaiting},
			},
		}
		cut, isQual := computeRadioStandingsCutline(rs)
		if isQual {
			t.Fatalf("expected bracket isQual=false, got true")
		}
		if cut != 4 {
			t.Fatalf("expected cutline=4, got %d", cut)
		}
	})

	t.Run("bracket in Finals caps cutline at 4 finalists", func(t *testing.T) {
		rs := &domain.RaceTournamentState{
			Config: domain.RaceSetupConfig{MainFormat: domain.FormatDoubleElimination, PilotsPerHeat: 4},
			Standings: []domain.TournamentStanding{
				{Rank: 1, BracketStatus: "Grand Final"},
				{Rank: 2, BracketStatus: "Grand Final"},
				{Rank: 3, BracketStatus: "Grand Final"},
				{Rank: 4, BracketStatus: "Grand Final"},
				{Rank: 5, BracketStatus: "Winners Bracket"},
				{Rank: 6, BracketStatus: "Eliminated (6th)"},
			},
			Heats: []domain.RaceHeat{
				{ID: "W3-1", BracketLane: "winners", State: domain.HeatConfirmed},
				{ID: "L3-1", BracketLane: "losers", State: domain.HeatConfirmed},
				{ID: "GF-1", BracketLane: "finals", State: domain.HeatStaged},
			},
		}
		cut, isQual := computeRadioStandingsCutline(rs)
		if isQual || cut != 4 {
			t.Fatalf("expected finals cutline=(4, false), got (%d, %v)", cut, isQual)
		}
	})

	t.Run("qualifier uses Stage2MaxSeeds / Cut rows with isQual=true", func(t *testing.T) {
		rs := &domain.RaceTournamentState{
			ActiveStageIndex: 1,
			Config:           domain.RaceSetupConfig{MainFormat: domain.FormatQualifying, Stage2MaxSeeds: 4},
			Stages: []domain.RaceStage{
				{ID: "stage-1", Index: 1, Format: domain.FormatQualifying},
			},
			Standings: []domain.TournamentStanding{
				{Rank: 1, BracketStatus: "Seed #1"},
				{Rank: 2, BracketStatus: "Seed #2"},
				{Rank: 3, BracketStatus: "Seed #3"},
				{Rank: 4, BracketStatus: "Seed #4"},
				{Rank: 5, BracketStatus: "Cut (#5)"},
				{Rank: 6, BracketStatus: "Cut (#6)"},
			},
		}
		cut, isQual := computeRadioStandingsCutline(rs)
		if !isQual || cut != 4 {
			t.Fatalf("expected qualifier cutline=(4, true), got (%d, %v)", cut, isQual)
		}
	})
}
