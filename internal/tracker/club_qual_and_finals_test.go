package tracker

import (
	"strings"
	"testing"

	"slaprf/internal/domain"
)

func attachOnlineStartGateTimer(t *testing.T, e *Engine) uint8 {
	t.Helper()
	tid, err := e.ProvisionGate(ProvisionRequest{Role: "spoke", Label: "T1", Fingerprint: "AA11BB22"})
	if err != nil {
		t.Fatalf("ProvisionGate: %v", err)
	}
	e.SetDetectedTimerOnline(tid, true)
	if _, err := e.AddGate("Start/Finish", tid); err != nil {
		t.Fatalf("AddGate: %v", err)
	}
	return tid
}

func TestStartHeatRequiresOnlineStartGateTimer(t *testing.T) {
	e := NewRealEngine()
	created, err := e.EventAction(EventActionPayload{Action: "create_race", Name: "Timer Guard Test"})
	if err != nil {
		t.Fatalf("create_race: %v", err)
	}
	rid := created.RaceID
	if _, err := e.BracketEditAction(BracketEditPayload{
		Action:     "apply_template",
		RaceID:     rid,
		TemplateID: "single_elimination",
	}); err != nil {
		t.Fatalf("apply_template: %v", err)
	}
	tr := true
	for slot := 1; slot <= 4; slot++ {
		if _, err := e.EventAction(EventActionPayload{
			Action: "update_attendance", RaceID: rid, SlotIndex: slot, CheckedIn: &tr, Attendance: domain.AttendanceActive,
		}); err != nil {
			t.Fatalf("check in %d: %v", slot, err)
		}
	}
	cfg := e.RaceSnapshot().Config
	cfg.CountdownSec = 0
	st := e.ConfigureAndGenerateRaceWithOptions(cfg, false, false)
	hid := st.Heats[0].ID

	// 1. No timers at all -> start MUST fail
	if _, err := e.RaceControlAction("start", hid); err == nil || !strings.Contains(strings.ToLower(err.Error()), "no active timer is mapped to the start/finish gate") {
		t.Fatalf("expected unmapped start gate error with 0 timers, got: %v", err)
	}

	// 2. Online timer connected, but NOT mapped to Start/Finish gate -> start MUST STILL fail
	tid, err := e.ProvisionGate(ProvisionRequest{Role: "spoke", Label: "T1", Fingerprint: "CC33DD44"})
	if err != nil {
		t.Fatalf("ProvisionGate: %v", err)
	}
	e.SetDetectedTimerOnline(tid, true)
	if _, err := e.RaceControlAction("start", hid); err == nil || !strings.Contains(strings.ToLower(err.Error()), "no active timer is mapped to the start/finish gate") {
		t.Fatalf("expected unmapped start gate error when timer is unassigned, got: %v", err)
	}

	// 3. Timer mapped to Start/Finish gate on the race track, but OFFLINE -> start MUST fail
	if _, err := e.AddRaceGate(rid, "Start/Finish", tid); err != nil {
		t.Fatalf("AddRaceGate: %v", err)
	}
	e.SetDetectedTimerOnline(tid, false)
	if _, err := e.RaceControlAction("start", hid); err == nil || !strings.Contains(strings.ToLower(err.Error()), "not connected") {
		t.Fatalf("expected offline start gate timer error, got: %v", err)
	}

	// 4. Bring mapped Start/Finish gate timer ONLINE -> start MUST succeed!
	e.SetDetectedTimerOnline(tid, true)
	if _, err := e.RaceControlAction("start", hid); err != nil {
		t.Fatalf("expected start to succeed with online Start/Finish timer, got: %v", err)
	}
}

func TestClubQualifyingAddRoundFixedLineupsAwayReseedAndFinalsStructure(t *testing.T) {
	e := NewRealEngine()
	attachOnlineStartGateTimer(t, e)

	created, err := e.EventAction(EventActionPayload{
		Action: "create_race",
		Name:   "Wednesday Club Whoops",
	})
	if err != nil {
		t.Fatalf("create_race: %v", err)
	}
	rid := created.RaceID
	for _, ep := range created.Roster {
		if ep.CheckedIn {
			t.Fatalf("expected newly created race roster to have 0 checked-in pilots, found slot %d checked in", ep.SlotIndex)
		}
	}

	// 1. Start with Qualifying + Chase the Ace in Setup BEFORE checking in pilots, then check in pilots and verify Q1-H1 & Q1-H2!
	st, err := e.BracketEditAction(BracketEditPayload{
		Action:               "apply_template",
		RaceID:               rid,
		TemplateID:           "qual_chase_the_ace",
		PilotsPerHeat:        4,
		QualifyingRounds:     1,
		QualifyingLineupMode: domain.QualLineupFixed,
	})
	if err != nil {
		t.Fatalf("apply_template: %v", err)
	}
	tr := true
	for _, ep := range created.Roster {
		st, err = e.EventAction(EventActionPayload{
			Action:     "update_attendance",
			RaceID:     rid,
			SlotIndex:  ep.SlotIndex,
			CheckedIn:  &tr,
			Attendance: domain.AttendanceActive,
		})
		if err != nil {
			t.Fatalf("check in slot %d: %v", ep.SlotIndex, err)
		}
	}
	if st.Heats[0].ShortLabel != "Q1-H1" || st.Heats[1].ShortLabel != "Q1-H2" {
		t.Fatalf("expected Q1-H1 and Q1-H2 short labels, got %q and %q", st.Heats[0].ShortLabel, st.Heats[1].ShortLabel)
	}

	// Snapshot Round 1 pilot -> (heatIdx, band, channel)
	type seatKey struct {
		heatIdx int
		band    domain.Band
		ch      uint8
	}
	r1SeatByPilot := make(map[int]seatKey)
	for hIdx := 0; hIdx < 2; hIdx++ {
		for _, s := range st.Heats[hIdx].Seats {
			if s.PilotSlotIndex > 0 {
				r1SeatByPilot[s.PilotSlotIndex] = seatKey{heatIdx: hIdx, band: s.Band, ch: s.Channel}
			}
		}
	}

	// Run & confirm Round 1 heats (Q1-1 and Q1-2)
	if _, err := e.EventAction(EventActionPayload{Action: "race_lifecycle", RaceID: rid, LifecycleAction: "start_race"}); err != nil {
		t.Fatalf("start_race: %v", err)
	}
	for _, hid := range []string{"Q1-1", "Q1-2"} {
		if _, err := e.RaceControlAction("start", hid); err != nil {
			t.Fatalf("start %s: %v", hid, err)
		}
		cur := e.RaceSnapshot()
		var targetHeat domain.RaceHeat
		for _, h := range cur.Heats {
			if h.ID == hid {
				targetHeat = h
			}
		}
		for _, s := range targetHeat.Seats {
			if s.PilotSlotIndex <= 0 {
				continue
			}
			// Give lower slotIndex faster laps so standings order is deterministic 1..8
			for lap := 0; lap < 4; lap++ {
				if _, err := e.MarshalPilotAction(RaceMarshalPayload{
					HeatID:         hid,
					PilotSlotIndex: s.PilotSlotIndex,
					Action:         "add_lap",
				}); err != nil {
					t.Fatalf("add_lap %s pilot %d: %v", hid, s.PilotSlotIndex, err)
				}
			}
		}
		if _, err := e.RaceControlAction("stop", hid); err != nil {
			t.Fatalf("stop %s: %v", hid, err)
		}
		if _, err := e.RaceControlAction("confirm", hid); err != nil {
			t.Fatalf("confirm %s: %v", hid, err)
		}
	}

	// 2. Append Round 2 on demand via `add_qualifying_round` (`fixed` mode) AFTER Round 1 completed!
	st, err = e.BracketEditAction(BracketEditPayload{
		Action:               "add_qualifying_round",
		RaceID:               rid,
		QualifyingLineupMode: domain.QualLineupFixed,
	})
	if err != nil {
		t.Fatalf("add_qualifying_round: %v", err)
	}
	var q2Heats []domain.RaceHeat
	for _, h := range st.Heats {
		if h.StageFormat == domain.FormatQualifying && h.Round == 2 {
			q2Heats = append(q2Heats, h)
		}
	}
	if len(q2Heats) != 2 || q2Heats[0].ShortLabel != "Q2-H1" || q2Heats[1].ShortLabel != "Q2-H2" {
		t.Fatalf("expected Q2-H1 and Q2-H2 added, got %+v", q2Heats)
	}
	for hIdx, h := range q2Heats {
		for _, s := range h.Seats {
			if s.PilotSlotIndex <= 0 {
				continue
			}
			want := r1SeatByPilot[s.PilotSlotIndex]
			if want.heatIdx != hIdx || want.band != s.Band || want.ch != s.Channel {
				t.Fatalf("pilot %d moved from R1 (%+v) to R2 heat %d %v%d", s.PilotSlotIndex, want, hIdx, s.Band, s.Channel)
			}
		}
	}

	// Run & confirm Round 2 so Qualifying is complete and CTA-1 is seeded with Top 4
	for _, h := range q2Heats {
		if _, err := e.RaceControlAction("start", h.ID); err != nil {
			t.Fatalf("start %s: %v", h.ID, err)
		}
		if _, err := e.RaceControlAction("stop", h.ID); err != nil {
			t.Fatalf("stop %s: %v", h.ID, err)
		}
		st, err = e.RaceControlAction("confirm", h.ID)
		if err != nil {
			t.Fatalf("confirm %s: %v", h.ID, err)
		}
	}

	var ctaHeat *domain.RaceHeat
	for i := range st.Heats {
		if st.Heats[i].ID == "CTA-1" {
			ctaHeat = &st.Heats[i]
		}
	}
	if ctaHeat == nil || ctaHeat.ShortLabel != "CTA-H1" {
		t.Fatalf("expected CTA-1 with ShortLabel=CTA-H1, got %+v", ctaHeat)
	}
	origSeed2Pilot := ctaHeat.Seats[1].PilotSlotIndex
	if origSeed2Pilot <= 0 {
		t.Fatalf("expected Seed #2 seated in CTA-H1, got %+v", ctaHeat.Seats)
	}

	// 3. Mark Seed #2 `away` (left early before Finals) -> active qualifiers shift up so all 4 Finals seats stay staged!
	st, err = e.EventAction(EventActionPayload{
		Action:     "update_attendance",
		RaceID:     rid,
		SlotIndex:  origSeed2Pilot,
		Attendance: domain.AttendanceAway,
	})
	if err != nil {
		t.Fatalf("set_attendance away: %v", err)
	}
	for i := range st.Heats {
		if st.Heats[i].ID == "CTA-1" {
			ctaHeat = &st.Heats[i]
		}
	}
	for si, s := range ctaHeat.Seats {
		if s.PilotSlotIndex == origSeed2Pilot {
			t.Fatalf("expected departed pilot %d removed from unstarted CTA-H1 seat %d", origSeed2Pilot, si+1)
		}
		if s.PilotSlotIndex <= 0 || s.Status != domain.PilotHeatStaged {
			t.Fatalf("expected CTA-H1 seat %d filled & staged by promoted qualifier, got %+v", si+1, s)
		}
	}

	// Restore pilot active, then switch Finals structure to `qual_ladder_mains` (All Pilots · Bump-Up Mains) WITHOUT losing Q1 & Q2!
	_, _ = e.EventAction(EventActionPayload{
		Action:     "update_attendance",
		RaceID:     rid,
		SlotIndex:  origSeed2Pilot,
		Attendance: domain.AttendanceActive,
	})
	st, err = e.BracketEditAction(BracketEditPayload{
		Action:       "set_finals_structure",
		RaceID:       rid,
		TemplateID:   "qual_ladder_mains",
		FinalsFormat: domain.FinalsChaseTheAce,
	})
	if err != nil {
		t.Fatalf("set_finals_structure qual_ladder_mains: %v", err)
	}
	confirmedQualCount := 0
	hasBMain := false
	hasAMainCTA := false
	for _, h := range st.Heats {
		if h.StageFormat == domain.FormatQualifying && h.State == domain.HeatConfirmed {
			confirmedQualCount++
		}
		if h.ShortLabel == "B-H1" {
			hasBMain = true
		}
		if h.ShortLabel == "CTA-H1" {
			hasAMainCTA = true
		}
	}
	if confirmedQualCount != 4 || !hasBMain || !hasAMainCTA {
		t.Fatalf("expected 4 confirmed qualifying heats preserved + B-H1 + CTA-H1, got confirmedQual=%d hasBMain=%v hasAMainCTA=%v", confirmedQualCount, hasBMain, hasAMainCTA)
	}
}

func TestLegacyShortLabelRestoreAndRaceSettingsWhilePracticeActive(t *testing.T) {
	e := NewRealEngine()

	// 1. Create a race, apply template, corrupt ShortLabel back to legacy "Q1-1"/"CTA-1", and RestoreState
	r1, err := e.EventAction(EventActionPayload{Action: "create_race", Name: "Legacy Label Race"})
	if err != nil {
		t.Fatalf("create_race: %v", err)
	}
	_, _ = e.EventAction(EventActionPayload{Action: "check_in_all", RaceID: r1.RaceID})
	_, err = e.BracketEditAction(BracketEditPayload{
		Action:        "apply_template",
		RaceID:        r1.RaceID,
		TemplateID:    "qual_chase_the_ace",
		PilotsPerHeat: 4,
	})
	if err != nil {
		t.Fatalf("apply_template: %v", err)
	}
	snap := e.ExportState()
	for ri := range snap.EventState.Races {
		for hi := range snap.EventState.Races[ri].Heats {
			h := &snap.EventState.Races[ri].Heats[hi]
			h.ShortLabel = h.ID
		}
	}
	for hi := range snap.RaceState.Heats {
		snap.RaceState.Heats[hi].ShortLabel = snap.RaceState.Heats[hi].ID
	}

	e2 := NewRealEngine()
	e2.RestoreState(snap, true)
	for _, h := range e2.RaceSnapshot().Heats {
		if h.ID == "Q1-1" && h.ShortLabel != "Q1-H1" {
			t.Fatalf("expected restored Q1-1 ShortLabel upgraded to Q1-H1, got %q", h.ShortLabel)
		}
		if h.ID == "CTA-1" && h.ShortLabel != "CTA-H1" {
			t.Fatalf("expected restored CTA-1 ShortLabel upgraded to CTA-H1, got %q", h.ShortLabel)
		}
	}

	// 2. Start an active Practice session and verify Race Settings & Reopen work without stopping Practice!
	ps, err := e2.PracticeAction(PracticeActionPayload{Action: "create_session", Name: "Warmup Packs"})
	if err != nil {
		t.Fatalf("create_session: %v", err)
	}
	sessID := ps.SelectedSessionID
	ps, err = e2.PracticeAction(PracticeActionPayload{Action: "start_session", SessionID: sessID, PreemptOngoing: true})
	if err != nil {
		t.Fatalf("start_session: %v", err)
	}
	if ps.ActiveSessionID != sessID {
		t.Fatalf("expected practice session %s active", sessID)
	}

	// Update Race Settings (targetLaps=5, countdownSec=3) while Practice is active -> syncs into EventState.Races cleanly!
	nextCfg := e2.RaceSnapshot().Config
	nextCfg.TargetLaps = 5
	nextCfg.CountdownSec = 3
	updatedRace := e2.ConfigureAndGenerateRaceForID(r1.RaceID, nextCfg, false, true)
	if updatedRace.Config.TargetLaps != 5 || updatedRace.Config.CountdownSec != 3 {
		t.Fatalf("expected updated race config persisted, got %+v", updatedRace.Config)
	}
	foundInEvent := false
	for _, er := range e2.EventSnapshot().Races {
		if er.RaceID == r1.RaceID {
			foundInEvent = true
			if er.Config.TargetLaps != 5 || er.Config.CountdownSec != 3 {
				t.Fatalf("expected EventState.Races synced with updated config, got %+v", er.Config)
			}
		}
	}
	if !foundInEvent {
		t.Fatalf("expected race %s in EventState.Races", r1.RaceID)
	}
	if e2.PracticeSnapshot().ActiveSessionID != sessID {
		t.Fatalf("expected practice session still active after editing race settings")
	}
}

func TestAddQualifyingRoundShiftsDownstreamNodesWithoutOverlap(t *testing.T) {
	e := NewRealEngine()
	r, err := e.EventAction(EventActionPayload{Action: "create_race", Name: "Graph Shift Race"})
	if err != nil {
		t.Fatalf("create_race: %v", err)
	}
	_, _ = e.EventAction(EventActionPayload{Action: "check_in_all", RaceID: r.RaceID})
	st, err := e.BracketEditAction(BracketEditPayload{
		Action:        "apply_template",
		RaceID:        r.RaceID,
		TemplateID:    "qual_chase_the_ace",
		PilotsPerHeat: 4,
	})
	if err != nil {
		t.Fatalf("apply_template: %v", err)
	}
	// Simulate qualifier_rounds=1 with saved canvas coordinates (Q1 at X=552, Finals at X=1008)
	st, err = e.BracketEditAction(BracketEditPayload{
		Action:           "update_stage_settings",
		RaceID:           r.RaceID,
		StageIndex:       1,
		QualifyingRounds: 1,
	})
	if err != nil {
		t.Fatalf("update_stage_settings 1 round: %v", err)
	}

	var positions []RoundPositionUpdate
	var q1ID, finalsID string
	for _, rnd := range st.Rounds {
		if rnd.StageFormat == domain.FormatQualifying {
			q1ID = rnd.ID
			positions = append(positions, RoundPositionUpdate{RoundID: rnd.ID, PosX: 552, PosY: 110})
		} else if rnd.BracketLane == "finals" {
			finalsID = rnd.ID
			positions = append(positions, RoundPositionUpdate{RoundID: rnd.ID, PosX: 1008, PosY: 110})
		}
	}
	if q1ID == "" || finalsID == "" {
		t.Fatalf("expected Q1 and Finals rounds, got %+v", st.Rounds)
	}

	st, err = e.BracketEditAction(BracketEditPayload{
		Action:     "add_qualifying_round",
		RaceID:     r.RaceID,
		StageIndex: 1,
		Positions:  positions,
	})
	if err != nil {
		t.Fatalf("add_qualifying_round: %v", err)
	}

	var q1, q2, fin domain.RaceRound
	for _, rnd := range st.Rounds {
		switch {
		case rnd.StageFormat == domain.FormatQualifying && rnd.Round == 1:
			q1 = rnd
		case rnd.StageFormat == domain.FormatQualifying && rnd.Round == 2:
			q2 = rnd
		case rnd.ID == finalsID:
			fin = rnd
		}
	}
	if !q2.HasPos || q2.PosX != 1008 || q2.PosY != 110 || q2.Column != 2 {
		t.Fatalf("expected Q2 placed cleanly at col=2 X=1008 Y=110, got %+v", q2)
	}
	if !fin.HasPos || fin.PosX < q2.PosX+456 || fin.Column != 3 {
		t.Fatalf("expected Finals shifted right to col=3 X>=1464 without overlapping Q2 (X=%.0f), got %+v", q2.PosX, fin)
	}
	if q1.PosX != 552 {
		t.Fatalf("expected Q1 kept at X=552, got %.0f", q1.PosX)
	}
}

func TestStructuredQualifyingMaxHeatsPerPilotAndAddHeatRules(t *testing.T) {
	e := NewRealEngine()
	attachOnlineStartGateTimer(t, e)
	created, err := e.EventAction(EventActionPayload{
		Action: "create_race",
		Name:   "Saturday Structured Qualifier",
	})
	if err != nil {
		t.Fatalf("create_race: %v", err)
	}
	rid := created.RaceID

	maxHeats := 2
	st, err := e.BracketEditAction(BracketEditPayload{
		Action:           "apply_template",
		RaceID:           rid,
		TemplateID:       "qual_single_elim",
		PilotsPerHeat:    4,
		QualifyingRounds: 1,
		MaxPacksPerPilot: &maxHeats,
	})
	if err != nil {
		t.Fatalf("apply_template qual_single_elim: %v", err)
	}

	// Check in 7 on-time pilots (slots 1..7), leaving slot 8 unchecked as a late arrival
	tr := true
	for slot := 1; slot <= 7; slot++ {
		st, err = e.EventAction(EventActionPayload{
			Action:     "update_attendance",
			RaceID:     rid,
			SlotIndex:  slot,
			CheckedIn:  &tr,
			Attendance: domain.AttendanceActive,
		})
		if err != nil {
			t.Fatalf("check in slot %d: %v", slot, err)
		}
	}

	// Persist MaxPacksPerPilot=2 via update_stage_settings (just like the Qualifying Settings modal)
	st, err = e.BracketEditAction(BracketEditPayload{
		Action:           "update_stage_settings",
		RaceID:           rid,
		StageIndex:       1,
		QualifyingRounds: 1,
		MaxPacksPerPilot: &maxHeats,
	})
	if err != nil {
		t.Fatalf("update_stage_settings maxHeats=2: %v", err)
	}

	// 1. Add an extra heat (Q1-H3) to Round 1 and assign Pilot 1 into Q1-H3:
	//    Pilot 1 MUST move out of Q1-H1 into Q1-H3 (never duplicated in Round 1)!
	q1RoundID := st.Heats[0].RoundID
	st, err = e.BracketEditAction(BracketEditPayload{
		Action:  "add_heat",
		RaceID:  rid,
		RoundID: q1RoundID,
	})
	if err != nil {
		t.Fatalf("add_heat Q1-H3: %v", err)
	}
	var q1h3ID string
	for _, h := range st.Heats {
		if h.RoundID == q1RoundID && h.ShortLabel == "Q1-H3" {
			q1h3ID = h.ID
		}
	}
	if q1h3ID == "" {
		t.Fatalf("expected Q1-H3 created in Round 1")
	}
	st, err = e.BracketEditAction(BracketEditPayload{
		Action:         "assign_pilot_seat",
		RaceID:         rid,
		HeatID:         q1h3ID,
		SeatIndex:      1,
		PilotSlotIndex: 1,
	})
	if err != nil {
		t.Fatalf("assign_pilot_seat slot 1 into Q1-H3: %v", err)
	}
	pilot1InQ1 := 0
	for _, h := range st.Heats {
		if h.RoundID == q1RoundID {
			for _, s := range h.Seats {
				if s.PilotSlotIndex == 1 {
					pilot1InQ1++
				}
			}
		}
	}
	if pilot1InQ1 != 1 {
		t.Fatalf("expected Pilot 1 in exactly 1 heat of Round 1 after moving to Q1-H3, got %d", pilot1InQ1)
	}

	// 2. Add Qualifying Round 2 (Q2), then start & confirm Q1-H1:
	//    Attempting to assign a pilot who already ran Q1-H1 into Q1-H3 MUST fail!
	st, err = e.BracketEditAction(BracketEditPayload{
		Action:     "add_qualifying_round",
		RaceID:     rid,
		StageIndex: 1,
	})
	if err != nil {
		t.Fatalf("add_qualifying_round Q2: %v", err)
	}
	cfg := st.Config
	cfg.CountdownSec = 0
	st = e.ConfigureAndGenerateRaceWithOptions(cfg, false, false)

	var ranPilotSlot int
	for _, s := range st.Heats[0].Seats {
		if s.PilotSlotIndex > 0 {
			ranPilotSlot = s.PilotSlotIndex
			break
		}
	}
	q1h1ID := st.Heats[0].ID
	if _, err := e.RaceControlAction("start", q1h1ID); err != nil {
		t.Fatalf("start %s: %v", q1h1ID, err)
	}
	if _, err := e.RaceControlAction("stop", q1h1ID); err != nil {
		t.Fatalf("stop %s: %v", q1h1ID, err)
	}
	if _, err := e.RaceControlAction("confirm", q1h1ID); err != nil {
		t.Fatalf("confirm %s: %v", q1h1ID, err)
	}
	if _, err := e.BracketEditAction(BracketEditPayload{
		Action:         "assign_pilot_seat",
		RaceID:         rid,
		HeatID:         q1h3ID,
		SeatIndex:      2,
		PilotSlotIndex: ranPilotSlot,
	}); err == nil {
		t.Fatalf("expected assigning pilot %d who already ran %s into Q1-H3 to be rejected", ranPilotSlot, q1h1ID)
	}

	// 3. Before Pilot 8 checks in, all 7 active pilots already have 2 qualifying heats (Q1 + Q2 == MaxPacksPerPilot=2),
	//    so adding Q3 right now MUST be rejected until either a pilot is under 2 heats or MaxPacksPerPilot is increased/Unlimited!
	if _, err := e.BracketEditAction(BracketEditPayload{
		Action:     "add_qualifying_round",
		RaceID:     rid,
		StageIndex: 1,
	}); err == nil {
		t.Fatalf("expected add_qualifying_round Q3 to be rejected when all 7 active pilots already have 2 heats")
	}

	// 4. Late arrival Pilot 8 checks in mid-race (after Q1-H1 confirmed; delete unstarted Q1-H3 & confirm Q1-H2 first so Q1 is done):
	for _, h := range e.RaceSnapshot().Heats {
		if h.RoundID == q1RoundID && isUnstartedHeatState(h.State) {
			hasPilot := false
			for _, s := range h.Seats {
				if s.PilotSlotIndex > 0 {
					hasPilot = true
					break
				}
			}
			if !hasPilot {
				_, _ = e.BracketEditAction(BracketEditPayload{Action: "delete_heat", RaceID: rid, HeatID: h.ID})
				continue
			}
			if _, err := e.RaceControlAction("start", h.ID); err != nil {
				t.Fatalf("start %s: %v", h.ShortLabel, err)
			}
			if _, err := e.RaceControlAction("stop", h.ID); err != nil {
				t.Fatalf("stop %s: %v", h.ShortLabel, err)
			}
			if _, err := e.RaceControlAction("confirm", h.ID); err != nil {
				t.Fatalf("confirm %s: %v", h.ShortLabel, err)
			}
		}
	}
	st, err = e.EventAction(EventActionPayload{
		Action:     "update_attendance",
		RaceID:     rid,
		SlotIndex:  8,
		CheckedIn:  &tr,
		Attendance: domain.AttendanceActive,
	})
	if err != nil {
		t.Fatalf("check in late Pilot 8: %v", err)
	}

	// Now Pilot 8 only has 1 heat (in Q2), while Pilots 1..7 have 2 heats (Q1 + Q2).
	// Adding Q3 mid-race MUST succeed and seat ONLY Pilot 8 into Q3-H1 — and manually assigning Pilot 1 (already at 2 heats) into Q3-H1 MUST be rejected!
	st, err = e.BracketEditAction(BracketEditPayload{
		Action:     "add_qualifying_round",
		RaceID:     rid,
		StageIndex: 1,
	})
	if err != nil {
		t.Fatalf("add_qualifying_round Q3 for late Pilot 8: %v", err)
	}
	var q3Heat domain.RaceHeat
	for _, h := range st.Heats {
		if h.StageFormat == domain.FormatQualifying && h.Round == 3 {
			q3Heat = h
		}
	}
	if q3Heat.ID == "" {
		t.Fatalf("expected Q3-H1 created for late Pilot 8")
	}
	if !strings.HasSuffix(q3Heat.Title, " · Heat 1") {
		t.Fatalf("expected single-heat qualifying round title to end with ' · Heat 1', got %q", q3Heat.Title)
	}
	seatedInQ3 := 0
	hasPilot8 := false
	for _, s := range q3Heat.Seats {
		if s.PilotSlotIndex > 0 {
			seatedInQ3++
			if s.PilotSlotIndex == 8 {
				hasPilot8 = true
			}
		}
	}
	if seatedInQ3 != 1 || !hasPilot8 {
		t.Fatalf("expected ONLY late Pilot 8 seated in Q3-H1 (respecting 2-heat cap on Pilots 1..7), got seated=%d hasPilot8=%v seats=%+v", seatedInQ3, hasPilot8, q3Heat.Seats)
	}
	if _, err := e.BracketEditAction(BracketEditPayload{
		Action:         "assign_pilot_seat",
		RaceID:         rid,
		HeatID:         q3Heat.ID,
		SeatIndex:      2,
		PilotSlotIndex: 1,
	}); err == nil {
		t.Fatalf("expected assigning maxed-out Pilot 1 (2/2 heats) into Q3-H1 to be rejected")
	}

	// 5. Changing MaxPacksPerPilot to 0 (Unlimited) lifts the cap so Pilot 1 CAN run a 3rd heat!
	unlimited := 0
	st, err = e.BracketEditAction(BracketEditPayload{
		Action:           "update_stage_settings",
		RaceID:           rid,
		StageIndex:       1,
		QualifyingRounds: 3,
		MaxPacksPerPilot: &unlimited,
	})
	if err != nil {
		t.Fatalf("update_stage_settings unlimited: %v", err)
	}
	q3CountAfterUnlimited := 0
	for _, h := range st.Heats {
		if h.StageFormat == domain.FormatQualifying && h.Round == 3 {
			for _, s := range h.Seats {
				if s.PilotSlotIndex > 0 {
					q3CountAfterUnlimited++
				}
			}
		}
	}
	if q3CountAfterUnlimited != 8 {
		t.Fatalf("expected all 8 pilots seated in Q3 once MaxPacksPerPilot is changed to Unlimited (0), got %d", q3CountAfterUnlimited)
	}
}

func TestRemovePilotAllowsBelowTwoAndPreservesConfirmedHeats(t *testing.T) {
	e := NewRealEngine()
	attachOnlineStartGateTimer(t, e)
	// Wipe down to 2 pilots (matching the user scenario of adding 2 pilots after wiping)
	for slot := 3; slot <= 8; slot++ {
		if err := e.RemovePilot(slot); err != nil {
			t.Fatalf("RemovePilot(%d): %v", slot, err)
		}
	}
	if e.PilotCount() != 2 {
		t.Fatalf("expected 2 pilots remaining, got %d", e.PilotCount())
	}

	// Create a race, check in both pilots, confirm Heat 1 with Pilot 1 & Pilot 2, and leave Q2 unstarted
	created, err := e.EventAction(EventActionPayload{Action: "create_race", Name: "Roster Delete Race"})
	if err != nil {
		t.Fatalf("create_race: %v", err)
	}
	rid := created.RaceID
	st, err := e.BracketEditAction(BracketEditPayload{
		Action:           "apply_template",
		RaceID:           rid,
		TemplateID:       "qual_single_elim",
		PilotsPerHeat:    4,
		QualifyingRounds: 2,
	})
	if err != nil {
		t.Fatalf("apply_template: %v", err)
	}
	tr := true
	for _, slot := range []int{1, 2} {
		if _, err := e.EventAction(EventActionPayload{
			Action:     "update_attendance",
			RaceID:     rid,
			SlotIndex:  slot,
			CheckedIn:  &tr,
			Attendance: domain.AttendanceActive,
		}); err != nil {
			t.Fatalf("check in %d: %v", slot, err)
		}
	}
	cfg := e.RaceSnapshot().Config
	cfg.CountdownSec = 0
	st = e.ConfigureAndGenerateRaceWithOptions(cfg, false, false)

	q1h1 := st.Heats[0].ID
	if _, err := e.RaceControlAction("start", q1h1); err != nil {
		t.Fatalf("start Q1-H1: %v", err)
	}
	// Deleting Pilot 2 WHILE flying in live Q1-H1 must be blocked:
	if err := e.RemovePilot(2); err == nil {
		t.Fatalf("expected RemovePilot(2) while flying in live heat to be blocked")
	}
	_, _ = e.RaceControlAction("stop", q1h1)
	if _, err := e.RaceControlAction("confirm", q1h1); err != nil {
		t.Fatalf("confirm Q1-H1: %v", err)
	}

	// Now delete Pilot 2 (bringing global roster from 2 -> 1 pilot): MUST succeed!
	if err := e.RemovePilot(2); err != nil {
		t.Fatalf("expected RemovePilot(2) down to 1 pilot to succeed, got: %v", err)
	}
	after := e.RaceSnapshot()
	// Confirmed Q1-H1 must STILL preserve Pilot 2's seat!
	foundInConfirmed := false
	for _, s := range after.Heats[0].Seats {
		if s.PilotSlotIndex == 2 && s.Callsign != "" {
			foundInConfirmed = true
		}
	}
	if !foundInConfirmed {
		t.Fatalf("expected confirmed Q1-H1 to preserve deleted Pilot 2's seat, got %+v", after.Heats[0].Seats)
	}
	// Unstarted Q2 must NOT contain Pilot 2, and active race Roster must NOT contain Pilot 2:
	for _, h := range after.Heats[1:] {
		if isUnstartedHeatState(h.State) {
			for _, s := range h.Seats {
				if s.PilotSlotIndex == 2 {
					t.Fatalf("expected unstarted heat %s to vacate deleted Pilot 2", h.ShortLabel)
				}
			}
		}
	}
	for _, rp := range after.Roster {
		if rp.SlotIndex == 2 {
			t.Fatalf("expected deleted Pilot 2 removed from active race roster")
		}
	}

	// Creating a new race must NOT include deleted Pilot 2, and deleting the last remaining Pilot 1 (1 -> 0) must also succeed!
	race2, err := e.EventAction(EventActionPayload{Action: "create_race", Name: "Race 2"})
	if err != nil {
		t.Fatalf("create_race 2: %v", err)
	}
	for _, rp := range race2.Roster {
		if rp.SlotIndex == 2 {
			t.Fatalf("expected deleted Pilot 2 absent from newly created race roster")
		}
	}
	if err := e.RemovePilot(1); err != nil {
		t.Fatalf("expected RemovePilot(1) down to 0 pilots to succeed, got: %v", err)
	}
	if e.PilotCount() != 0 {
		t.Fatalf("expected 0 pilots remaining, got %d", e.PilotCount())
	}
}
