package tracker

import (
	"testing"

	"slaprf/internal/domain"
)

func runAndConfirmHeat(t *testing.T, e *Engine, heatID string) domain.RaceTournamentState {
	t.Helper()
	if _, err := e.RaceControlAction("start", heatID); err != nil {
		t.Fatalf("start %s: %v", heatID, err)
	}
	if _, err := e.RaceControlAction("stop", heatID); err != nil {
		t.Fatalf("stop %s: %v", heatID, err)
	}
	st, err := e.RaceControlAction("confirm", heatID)
	if err != nil {
		t.Fatalf("confirm %s: %v", heatID, err)
	}
	return st
}

func TestContinuousQualifyingRoundsClubHeats(t *testing.T) {
	e := setupEightPilotRaceEngine(t, "Club Night Continuous")

	st, err := e.BracketEditAction(BracketEditPayload{
		Action:        "apply_template",
		TemplateID:    "club_heats",
		PilotsPerHeat: 4,
	})
	if err != nil {
		t.Fatalf("apply_template club_heats: %v", err)
	}
	if !st.Config.ContinuousRounds {
		t.Fatalf("expected Config.ContinuousRounds=true")
	}
	if st.Config.QualifyingLineupMode != domain.QualLineupFixed {
		t.Fatalf("expected QualifyingLineupMode=fixed, got %q", st.Config.QualifyingLineupMode)
	}
	r1Count := len(st.Heats)
	if r1Count < 2 {
		t.Fatalf("expected >= 2 initial heats for 8 pilots in Round 1, got %d", r1Count)
	}

	r1h1Slots := make([]int, len(st.Heats[0].Seats))
	for i, s := range st.Heats[0].Seats {
		r1h1Slots[i] = s.PilotSlotIndex
	}

	// Confirm every heat of Round 1 except the last: should NOT create Round 2 yet.
	for i := 0; i < r1Count-1; i++ {
		st = runAndConfirmHeat(t, e, st.Heats[i].ID)
		if len(st.Heats) != r1Count {
			t.Fatalf("expected %d heats before final Round 1 heat confirmed, got %d", r1Count, len(st.Heats))
		}
	}

	// Confirm final heat of Round 1: should automatically append Round 2 with identical groups.
	st = runAndConfirmHeat(t, e, st.Heats[r1Count-1].ID)
	if st.IsComplete {
		t.Fatalf("continuous rounds race should remain active after Round 1")
	}
	if len(st.Heats) != r1Count*2 {
		t.Fatalf("expected %d heats (Round 1 + auto-appended Round 2), got %d", r1Count*2, len(st.Heats))
	}
	if st.NextReadyHeatID != st.Heats[r1Count].ID {
		t.Fatalf("NextReadyHeatID = %q, want %q", st.NextReadyHeatID, st.Heats[r1Count].ID)
	}
	for i, wantSlot := range r1h1Slots {
		if st.Heats[r1Count].Seats[i].PilotSlotIndex != wantSlot {
			t.Fatalf("Round 2 Heat 1 seat %d = slot %d, want same fixed group slot %d", i+1, st.Heats[r1Count].Seats[i].PilotSlotIndex, wantSlot)
		}
	}

	// Confirm all heats of Round 2: should automatically append Round 3.
	for i := r1Count; i < r1Count*2; i++ {
		st = runAndConfirmHeat(t, e, st.Heats[i].ID)
	}
	if len(st.Heats) != r1Count*3 {
		t.Fatalf("expected %d heats after Round 2 confirmed, got %d", r1Count*3, len(st.Heats))
	}
}

func TestOpenQualifierAutoRequeueAndAway(t *testing.T) {
	e := setupEightPilotRaceEngine(t, "Open Qual Auto-Requeue")

	autoReq := true
	st, err := e.BracketEditAction(BracketEditPayload{
		Action:        "apply_template",
		TemplateID:    "open_qualifier",
		PilotsPerHeat: 4,
		AutoRequeue:   &autoReq,
	})
	if err != nil {
		t.Fatalf("apply_template open_qualifier: %v", err)
	}
	initialPacks := len(st.Heats)
	if initialPacks < 2 {
		t.Fatalf("expected >= 2 auto-queued packs for 8 pilots, got %d", initialPacks)
	}

	// Mark pilot in Pack 1 Seat 1 as Away before Pack 1 starts -> dequeued from unstarted pack.
	awaySlot := st.Heats[0].Seats[0].PilotSlotIndex
	st, err = e.EventAction(EventActionPayload{
		Action:     "update_attendance",
		SlotIndex:  awaySlot,
		Attendance: domain.AttendanceAway,
	})
	if err != nil {
		t.Fatalf("mark pilot %d away: %v", awaySlot, err)
	}

	// Fly & confirm Pack 1 -> active pilots from Pack 1 should be auto-requeued into a new pack, awaySlot skipped.
	st = runAndConfirmHeat(t, e, st.Heats[0].ID)
	if len(st.Heats) <= initialPacks {
		t.Fatalf("expected a new pack to be auto-requeued after Pack 1 confirm, still %d heats", len(st.Heats))
	}
	for _, h := range st.Heats {
		if h.State == domain.HeatConfirmed {
			continue
		}
		for _, s := range h.Seats {
			if s.PilotSlotIndex == awaySlot {
				t.Fatalf("away pilot %d should not be queued in unstarted pack %s", awaySlot, h.ID)
			}
		}
	}

	// Mark awaySlot back to Active -> should automatically be enqueued into an unstarted pack.
	st, err = e.EventAction(EventActionPayload{
		Action:     "update_attendance",
		SlotIndex:  awaySlot,
		Attendance: domain.AttendanceActive,
	})
	if err != nil {
		t.Fatalf("mark pilot %d active: %v", awaySlot, err)
	}
	foundRequeued := false
	for _, h := range st.Heats {
		if h.State == domain.HeatConfirmed {
			continue
		}
		for _, s := range h.Seats {
			if s.PilotSlotIndex == awaySlot {
				foundRequeued = true
			}
		}
	}
	if !foundRequeued {
		t.Fatalf("expected pilot %d to be automatically re-enqueued when marked active again", awaySlot)
	}
}
