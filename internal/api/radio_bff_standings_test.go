package api

import (
	"testing"

	"slaprf/internal/domain"
	"slaprf/internal/ingest"
	"slaprf/internal/laprf"
	"slaprf/internal/tracker"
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

func TestRadioFormatSeatFeederLabel(t *testing.T) {
	rs := &domain.RaceTournamentState{
		Heats: []domain.RaceHeat{
			{ID: "W1-1", ShortLabel: "W1-H1", StageIndex: 1},
			{ID: "L2-3", ShortLabel: "L2-H3", StageIndex: 1},
			{ID: "S2-W1-1", ShortLabel: "S2-W1-H1", StageIndex: 2},
			{ID: "W2-1", ShortLabel: "W2-H1", StageIndex: 1},
			{ID: "S2-W2-1", ShortLabel: "S2-W2-H1", StageIndex: 2},
		},
	}

	if got := radioFormatSeatFeederLabel(rs, &rs.Heats[3], &domain.HeatSeat{
		Feeder: &domain.SeatFeeder{FromHeatID: "W1-1", FromRank: 1},
	}, 9); got != "W1-H1 #1" {
		t.Fatalf("expected W1-H1 #1, got %q", got)
	}
	if got := radioFormatSeatFeederLabel(rs, &rs.Heats[3], &domain.HeatSeat{
		Feeder: &domain.SeatFeeder{FromHeatID: "L2-3", FromRank: 2},
	}, 9); got != "L2-H3 #2" {
		t.Fatalf("expected L2-H3 #2, got %q", got)
	}
	if got := radioFormatSeatFeederLabel(rs, &rs.Heats[4], &domain.HeatSeat{
		Feeder: &domain.SeatFeeder{FromHeatID: "S2-W1-1", FromRank: 1},
	}, 9); got != "W1-H1 #1" {
		t.Fatalf("expected same-stage S2 prefix stripped to W1-H1 #1, got %q", got)
	}
	if got := radioFormatSeatFeederLabel(rs, &rs.Heats[3], &domain.HeatSeat{
		Feeder: &domain.SeatFeeder{FromStandingsRank: 3},
	}, 9); got != "Seed #3" {
		t.Fatalf("expected Seed #3, got %q", got)
	}
	if got := radioFormatSeatFeederLabel(rs, &rs.Heats[3], &domain.HeatSeat{
		Feeder: &domain.SeatFeeder{FromHeatID: "W1-1", FromRank: 4, IsBye: true},
	}, 9); got != "" {
		t.Fatalf("expected IsBye feeder to return empty string, got %q", got)
	}
}

func TestEncodePagePracPilotMainCheckedOutPilotKeepsLapStats(t *testing.T) {
	eng := tracker.NewEngine()
	srv := NewServer(eng, ingest.NewTrackSimulator(eng), laprf.NewServer(eng))
	pm := &domain.PracticeManagerState{
		ActiveSessionID: "prac-1",
		Sessions: []domain.PracticeSession{
			{
				SessionID: "prac-1",
				Active:    true,
				// Pilot slot 5 checked out: absent from Pilots and Summaries, but laps remain in Laps.
				Pilots:    []domain.PracticeSessionPilot{},
				Summaries: []domain.PilotTrackSummary{},
				Laps: []domain.LapRecord{
					{LapID: 1, SlotIndex: 5, Callsign: "Red5", LapNumber: 1, LapTimeSec: 14.20},
					{LapID: 2, SlotIndex: 5, Callsign: "Red5", LapNumber: 2, LapTimeSec: 12.85},
					{LapID: 3, SlotIndex: 5, Callsign: "Red5", LapNumber: 3, LapTimeSec: 13.40},
					{LapID: 4, SlotIndex: 5, Callsign: "Red5", LapNumber: 4, LapTimeSec: 9.99, Invalidated: true},
				},
			},
		},
	}

	pkt := srv.encodePagePracPilotMainWithSnap(5, domain.BandRaceband, false, 7, pm, nil)
	if pkt[15] != 3 {
		t.Fatalf("expected checked-out pilot LapsCompleted=3, got %d", pkt[15])
	}
	lastCs := uint16(pkt[16]) | (uint16(pkt[17]) << 8)
	bestCs := uint16(pkt[18]) | (uint16(pkt[19]) << 8)
	best3Cs := uint16(pkt[20]) | (uint16(pkt[21]) << 8)
	if lastCs != 1340 {
		t.Fatalf("expected LastLapCs=1340 (13.40s), got %d", lastCs)
	}
	if bestCs != 1285 {
		t.Fatalf("expected BestLapCs=1285 (12.85s), got %d", bestCs)
	}
	if best3Cs != 4045 {
		t.Fatalf("expected Best3Cs=4045 (40.45s), got %d", best3Cs)
	}
}
