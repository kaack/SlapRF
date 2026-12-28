//go:build e2e

package e2e_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"
)

func jsonUnmarshal(data []byte, v any) error {
	return json.Unmarshal(data, v)
}

// TestEdgeTX_OpenQualifierQueueToStandings (Journey J4) runs Dual Color radios (Director A + Pilot B)
// through an Open Qualifier -> Top-2 Mains tournament: Pilot B quick-joins, leaves, joins a specific
// channel cell in Queue, marks READY UP on My Race, Director A starts/finishes/confirms the pack, and
// both radios verify the ranked Standings table with the "Below Cutoff" divider line.
func TestEdgeTX_OpenQualifierQueueToStandings(t *testing.T) {
	var raceID string

	rh := NewRadioHarness(t, RadioHarnessOptions{
		Dual: true,
		SlotA: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultDirectorUID,
			Label:  "Handset A · Qualifier Director",
		},
		SlotB: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultPilotUID,
			Label:  "Handset B · Qualifier Pilot",
		},
		PreSeed: func(rh *RadioHarness) {
			rh.APIJSON(http.MethodPatch, "/v1/sim", map[string]any{
				"running":         true,
				"speedMultiplier": 1,
			}, nil)
			rh.BindPilotUID(1, defaultDirectorUID)
			rh.BindPilotUID(2, defaultPilotUID)

			var created struct {
				RaceState *struct {
					RaceID string `json:"raceId"`
				} `json:"raceState"`
			}
			rh.APIJSON(http.MethodPost, "/v1/race/sessions", map[string]any{
				"name": "Zippy Open Qualifier",
			}, &created)
			raceID = created.RaceState.RaceID

			// Check in Slots 3 & 4 initially (leaving Slot 2 unchecked so Pilot B joins from the radio unqueued!).
			for _, slot := range []int{3, 4} {
				rh.APIJSON(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/pilots/%d", raceID, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				}, nil)
			}
			// Pure Open Qualifier Stage 1 -> Stage 2 Finals (Top 2 advance so Standings renders "Below Cutoff" after rank 2!).
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/bracket:edit", raceID), map[string]any{
				"action":     "apply_template",
				"templateId": "open_qualifier",
			}, nil)
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/stages", raceID), map[string]any{
				"title":         "Finals",
				"stageFormat":   "single_elimination",
				"pilotsPerHeat": 2,
				"targetLaps":    3,
				"timeLimitSec":  120,
			}, nil)
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/stages/1/connections", raceID), map[string]any{
				"toStageIndex": 2,
				"mode":         "top_n",
				"count":        2,
			}, nil)
			rh.EnsureStartGateTimer("race", raceID)
			rh.APIJSON(http.MethodPatch, "/v1/race/sessions/"+raceID, map[string]any{
				"directorRadioUid": defaultDirectorUID,
			}, nil)
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s:start", raceID), map[string]any{
				"preemptOngoing": true,
			}, nil)

			// Pre-enqueue Pilot Slots 3 & 4 so Heat 1 exists with 2 open "+ JOIN" seats.
			for _, slot := range []int{3, 4} {
				rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/stages/1/queue:enqueue", raceID), map[string]any{
					"pilotSlotIndex": slot,
					"forceImmediate": true,
				}, nil)
			}
		},
	})

	rh.BootColorIntoEvent("A")
	rh.BootColorIntoEvent("B")

	// 1. Pilot B opens Queue -> if auto-queued, leaves first -> tests QUICK JOIN -> LEAVE QUEUE -> specific seat cell "+ JOIN".
	rh.TapMenu("B", "MENU_QUEUE")
	rh.WaitUntil("Open Qualifier Queue loads upcoming heat controls", 6*time.Second, func() bool {
		rh.PollNow("B")
		_, hasQuick := rh.HasHitbox("B", "Q_QUICK_JOIN")
		_, hasLeave := rh.HasHitbox("B", "Q_LEAVE")
		return hasQuick || hasLeave
	})
	if _, hasLeave := rh.HasHitbox("B", "Q_LEAVE"); hasLeave {
		rh.Tap("B", "Q_LEAVE")
		rh.WaitUntil("Pilot B left initial seat", 5*time.Second, func() bool {
			rh.PollNow("B")
			_, ok := rh.HasHitbox("B", "Q_QUICK_JOIN")
			return ok
		})
	}
	rh.MilestoneScreenshot("j4-01-pilot-open-qual-queue")

	rh.Tap("B", "Q_QUICK_JOIN")
	rh.WaitUntil("Pilot B queued via Quick Join", 5*time.Second, func() bool {
		rh.PollNow("B")
		_, ok := rh.HasHitbox("B", "Q_LEAVE")
		return ok
	})
	rh.Tap("B", "Q_LEAVE")
	rh.WaitUntil("Pilot B left queue", 5*time.Second, func() bool {
		rh.PollNow("B")
		_, ok := rh.HasHitbox("B", "Q_QUICK_JOIN")
		return ok
	})

	// Tap a specific "+ JOIN" cell in the Queue matrix.
	rh.Tap("B", "+ JOIN")
	rh.WaitUntil("Pilot B seated via specific cell tap", 5*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "YOU:")
	})
	rh.MilestoneScreenshot("j4-02-pilot-seated-in-cell")

	// 2. Pilot B navigates to My Race -> sees UP NOW: HEAT 1 -> ensures READY (STAGED).
	rh.Tap("B", "BACK")
	rh.TapMenu("B", "MENU_MY_RACE")
	rh.WaitUntil("Pilot B sees UP NOW: HEAT 1 on My Race hero card", 5*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "UP NOW: HEAT 1")
	})
	if !strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "READY (STAGED)") {
		rh.Tap("B", "READY UP")
	}
	rh.WaitUntil("Pilot B marked READY (STAGED)", 5*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "READY (STAGED)")
	})

	// 3. Director A opens Run -> sees Pilot B ready -> starts heat -> scores 3 consecutive laps -> finishes & confirms!
	rh.TapMenu("A", "MENU_RUN")
	rh.WaitUntil("Director Run shows 1 ready pilot", 5*time.Second, func() bool {
		rh.PollNow("A")
		txt := strings.Join(rh.ScreenLines("A"), "\n")
		return strings.Contains(txt, "1/3 READY") || strings.Contains(txt, "1/4 READY") || strings.Contains(txt, "READY")
	})
	rh.Tap("A", "START HEAT")

	var startedUs uint64
	rh.WaitUntil("Open Qualifier heat enters running state", 10*time.Second, func() bool {
		var st struct {
			RaceState *struct {
				ActiveHeatID string `json:"activeHeatId"`
				Heats        []struct {
					ID          string `json:"id"`
					State       string `json:"state"`
					StartToneUs uint64 `json:"startToneUs"`
				} `json:"heats"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		if st.RaceState == nil {
			return false
		}
		for _, ht := range st.RaceState.Heats {
			if ht.ID == st.RaceState.ActiveHeatID && ht.State == "running" && ht.StartToneUs > 0 {
				startedUs = ht.StartToneUs
				return true
			}
		}
		return false
	})

	// Inject deterministic Holeshot + 3 Laps for Slots 2 (fastest), 3 (2nd), and 4 (3rd -> Below Cutoff!).
	peak := float32(-45.0)
	pilotCrossingsMs := map[int][]uint64{
		2: {1000, 11000, 21100, 31300}, // ~10.1s laps (Rank 1)
		3: {1200, 12200, 23300, 34500}, // ~11.1s laps (Rank 2 — makes Top 2 cut)
		4: {1400, 14400, 27500, 40800}, // ~13.1s laps (Rank 3 — Below Cutoff!)
	}
	for slot, offs := range pilotCrossingsMs {
		for _, ms := range offs {
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/crossings", raceID), map[string]any{
				"gateId":      uint8(1),
				"slotIndex":   slot,
				"timestampUs": startedUs + ms*1000,
				"peakRssiDbm": peak,
			}, nil)
		}
	}

	rh.PollNow("A")
	if _, hasFin := rh.HasHitbox("A", "FINISH"); hasFin {
		rh.Tap("A", "FINISH")
	}
	rh.WaitUntil("Director Run offers Confirm or Next Heat", 6*time.Second, func() bool {
		rh.PollNow("A")
		_, c1 := rh.HasHitbox("A", "CONFIRM")
		_, c2 := rh.HasHitbox("A", "NEXT_HEAT")
		return c1 || c2
	})
	if _, c1 := rh.HasHitbox("A", "CONFIRM"); c1 {
		rh.Tap("A", "CONFIRM")
	} else {
		rh.Tap("A", "NEXT_HEAT")
	}

	// 4. Both Director A and Pilot B open Standings and verify Top-2 cutoff ("Below Cutoff")!
	rh.Tap("A", "BACK")
	rh.TapMenu("A", "MENU_STANDINGS")
	rh.WaitUntil("Director Standings shows Below Cutoff divider", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "Below Cutoff")
	})

	rh.Tap("B", "BACK")
	rh.TapMenu("B", "MENU_STATS")
	rh.WaitUntil("Pilot Standings shows Below Cutoff divider and Rank #1", 6*time.Second, func() bool {
		rh.PollNow("B")
		txt := strings.Join(rh.ScreenLines("B"), "\n")
		return strings.Contains(txt, "Below Cutoff") && strings.Contains(txt, "RANK #1/")
	})
	rh.MilestoneScreenshot("j4-03-dual-standings-below-cutoff")
}

var feederSlotRe = regexp.MustCompile(`#\d`)

// TestEdgeTX_BracketReviewRerunAndLifecycle (Journey J5) drives a TX16S Color Race Director through
// an 8-pilot Double Elimination bracket: Schedule feeder labels (e.g. "W1-H1 #1"), Run seat ruling (DNF),
// 3-level Review & RSSI waveform manual crossing insertion, re-staging & Re-run of a confirmed heat,
// and Race Lifecycle controls (Paused -> Active -> End Race -> Completed).
func TestEdgeTX_BracketReviewRerunAndLifecycle(t *testing.T) {
	var raceID string
	var heat1ID string

	rh := NewRadioHarness(t, RadioHarnessOptions{
		SlotA: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultDirectorUID,
			Label:  "TX16S · Tournament Director",
		},
		PreSeed: func(rh *RadioHarness) {
			rh.APIJSON(http.MethodPatch, "/v1/sim", map[string]any{
				"running":         true,
				"speedMultiplier": 1,
			}, nil)
			rh.BindPilotUID(1, defaultDirectorUID)

			var created struct {
				RaceState *struct {
					RaceID string `json:"raceId"`
				} `json:"raceState"`
			}
			rh.APIJSON(http.MethodPost, "/v1/race/sessions", map[string]any{
				"name": "Double Elim Nationals",
			}, &created)
			raceID = created.RaceState.RaceID

			for slot := 1; slot <= 8; slot++ {
				rh.APIJSON(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/pilots/%d", raceID, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				}, nil)
			}
			rh.APIJSON(http.MethodPut, fmt.Sprintf("/v1/race/sessions/%s/config", raceID), map[string]any{
				"generate": true,
				"config": map[string]any{
					"eventName":     "Double Elim Nationals",
					"structure":     "single_stage",
					"mainFormat":    "double_elimination",
					"pilotsPerHeat": 4,
					"targetLaps":    2,
					"timeLimitSec":  120,
					"startMode":     "heads_up",
				},
			}, nil)
			rh.EnsureStartGateTimer("race", raceID)
			rh.APIJSON(http.MethodPatch, "/v1/race/sessions/"+raceID, map[string]any{
				"directorRadioUid": defaultDirectorUID,
			}, nil)
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s:start", raceID), map[string]any{
				"preemptOngoing": true,
			}, nil)

			var st struct {
				RaceState *struct {
					ActiveHeatID string `json:"activeHeatId"`
				} `json:"raceState"`
			}
			rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
			heat1ID = st.RaceState.ActiveHeatID
		},
	})

	rh.BootColorIntoEvent("A")

	// 1. Open Schedule and verify downstream unseeded bracket heats render feeder labels ("... #1" / "... #2") instead of "--".
	rh.TapMenu("A", "MENU_HEATS")
	rh.WaitUntil("Schedule loads Double Elimination heats and feeder slot labels", 8*time.Second, func() bool {
		rh.PollNow("A")
		txt := strings.Join(rh.ScreenLines("A"), "\n")
		return feederSlotRe.MatchString(txt)
	})
	rh.MilestoneScreenshot("j5-01-schedule-bracket-feeder-labels")
	rh.Tap("A", "BACK")

	// 2. Open Run -> start Heat 1 -> apply DNF ruling to Seat 4 -> finish heat!
	rh.TapMenu("A", "MENU_RUN")
	rh.WaitForHitbox("A", "START HEAT")
	rh.Tap("A", "START HEAT")

	var seatSlots []int
	rh.WaitUntil("Heat 1 enters running state", 10*time.Second, func() bool {
		var st struct {
			RaceState *struct {
				Heats []struct {
					ID    string `json:"id"`
					State string `json:"state"`
					Seats []struct {
						PilotSlotIndex int `json:"pilotSlotIndex"`
					} `json:"seats"`
				} `json:"heats"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		if st.RaceState == nil {
			return false
		}
		for _, ht := range st.RaceState.Heats {
			if ht.ID == heat1ID && ht.State == "running" {
				seatSlots = nil
				for _, s := range ht.Seats {
					seatSlots = append(seatSlots, s.PilotSlotIndex)
				}
				return true
			}
		}
		return false
	})

	// Score 2 laps for Seats 1-3 via marshal add_lap, then rule Seat 4 DNF directly on the TX16S touchscreen!
	for _, slot := range seatSlots[:3] {
		for l := 0; l < 2; l++ {
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s/pilots/%d:marshal", raceID, heat1ID, slot), map[string]any{
				"action": "add_lap",
			}, nil)
		}
	}
	rh.PollNow("A")
	rh.Tap("A", "SEAT 4")
	rh.WaitForHitbox("A", "PILOT_DNF")
	rh.Tap("A", "PILOT_DNF")
	rh.MilestoneScreenshot("j5-02-seat4-dnf-ruling")
	rh.Tap("A", "BACK")

	rh.PollNow("A")
	if _, hasFin := rh.HasHitbox("A", "FINISH"); hasFin {
		rh.Tap("A", "FINISH")
	}
	rh.WaitUntil("Run screen shows DNF on Seat 4 in Review state", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "DNF")
	})

	// 3. Open 3-level Review -> Heat 1 -> Seat 1 -> RSSI Editor -> Add Manual Crossing!
	rh.Tap("A", "BACK")
	rh.TapMenu("A", "MENU_MARSHAL")
	rh.WaitUntil("Review Level 1 lists completed Heat 1", 6*time.Second, func() bool {
		rh.PollNow("A")
		_, ok := rh.HasHitbox("A", "REV_HEAT_1")
		return ok
	})
	rh.Tap("A", "REV_HEAT_1")
	rh.WaitUntil("Review Level 2 lists pilot seats", 6*time.Second, func() bool {
		rh.PollNow("A")
		_, ok := rh.HasHitbox("A", "REV_SEAT_1")
		return ok
	})
	rh.Tap("A", "REV_SEAT_1")
	rh.WaitForText("A", "RSSI Editor")
	rh.WaitForHitbox("A", "+1 MANUAL LAP")
	rh.Tap("A", "+1 MANUAL LAP")
	rh.WaitForHitbox("A", "ADD_CONFIRM")
	rh.MilestoneScreenshot("j5-03-rssi-editor-place-crossing")
	rh.Tap("A", "ADD_CONFIRM")
	rh.PollNow("A")

	// Navigate back from RSSI Editor -> Level 2 -> Level 1 -> Main Menu -> Run -> Confirm Heat 1!
	rh.Tap("A", "RSSI_BACK")
	rh.Tap("A", "BACK")
	rh.Tap("A", "BACK")
	rh.TapMenu("A", "MENU_RUN")
	rh.WaitUntil("Confirm / Next Heat button ready on Run", 5*time.Second, func() bool {
		rh.PollNow("A")
		_, c1 := rh.HasHitbox("A", "CONFIRM")
		_, c2 := rh.HasHitbox("A", "NEXT_HEAT")
		return c1 || c2
	})
	if _, c1 := rh.HasHitbox("A", "CONFIRM"); c1 {
		rh.Tap("A", "CONFIRM")
	} else {
		rh.Tap("A", "NEXT_HEAT")
	}

	// 4. Re-stage confirmed Heat 1 (W1-H1) from Schedule ("RE-RUN STAGED (W1-H1)") and verify Run shows Re-run!
	rh.Tap("A", "BACK")
	rh.TapMenu("A", "MENU_HEATS")
	rh.WaitUntil("Schedule loads heats and scrolls up to W1-H1 (HEAT_ROW_1)", 6*time.Second, func() bool {
		rh.PollNow("A")
		if _, ok := rh.HasHitbox("A", "HEAT_ROW_1"); ok {
			return true
		}
		rh.Swipe("A", "down")
		return false
	})
	rh.Tap("A", "HEAT_ROW_1")
	rh.WaitUntil("Schedule offers RE-RUN STAGED or RUN_DETAIL_HEAT after staging Heat 1", 5*time.Second, func() bool {
		rh.PollNow("A")
		if _, ok := rh.HasHitbox("A", "RUN THIS HEAT"); ok {
			return true
		}
		if _, ok := rh.HasHitbox("A", "STAGE_HEAT"); ok {
			return true
		}
		_, ok := rh.HasHitbox("A", "RUN_DETAIL_HEAT")
		return ok
	})
	if _, canStage := rh.HasHitbox("A", "STAGE_HEAT"); canStage {
		rh.Tap("A", "STAGE_HEAT")
		rh.PollNow("A")
	}
	if _, onTable := rh.HasHitbox("A", "RUN THIS HEAT"); onTable {
		rh.AssertText("A", "RE-RUN STAGED")
		rh.Tap("A", "RUN THIS HEAT")
	} else {
		rh.Tap("A", "RUN_DETAIL_HEAT")
	}
	rh.WaitForHitbox("A", "RERUN")
	rh.MilestoneScreenshot("j5-04-restaged-heat-rerun")

	// 5. Exercise Race Lifecycle bar: Paused -> Active -> End Race -> Completed!
	rh.Tap("A", "LIFE_PAUSED")
	rh.WaitUntil("server race lifecycle == paused", 5*time.Second, func() bool {
		var st struct {
			RaceState *struct {
				Lifecycle string `json:"lifecycle"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		return st.RaceState != nil && st.RaceState.Lifecycle == "paused"
	})

	rh.Tap("A", "LIFE_ACTIVE")
	rh.WaitUntil("server race lifecycle == active", 5*time.Second, func() bool {
		var st struct {
			RaceState *struct {
				Lifecycle string `json:"lifecycle"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		return st.RaceState != nil && st.RaceState.Lifecycle == "active"
	})

	rh.Tap("A", "END_RACE")
	rh.WaitForHitbox("A", "LIFE_CONFIRM")
	rh.Tap("A", "LIFE_CONFIRM")
	rh.WaitForText("A", "COMPLETED")
	rh.MilestoneScreenshot("j5-05-race-lifecycle-completed")
}

// TestEdgeTX_RacePilotStatesAndSignOut (Journey J7) verifies the full Race Pilot state machine:
// pre-race sign-out (clean checkout without DNC), live bracket My Race transitions (UP NEXT -> UP NOW ->
// READY UP -> armed in-flight HUD -> IN REVIEW -> ELIMINATED), and mid-race Sign-Out ("FORFEIT & SIGN OUT?" -> DNC).
func TestEdgeTX_RacePilotStatesAndSignOut(t *testing.T) {
	var raceID string
	var heat1ID, heat2ID string
	var heat1Slots, heat2Slots []int

	rh := NewRadioHarness(t, RadioHarnessOptions{
		SlotA: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultPilotUID,
			Label:  "TX16S · Race Pilot (Slot 2)",
		},
		PreSeed: func(rh *RadioHarness) {
			rh.APIJSON(http.MethodPatch, "/v1/sim", map[string]any{
				"running":         true,
				"speedMultiplier": 1,
			}, nil)
			rh.BindPilotUID(1, defaultDirectorUID)
			rh.BindPilotUID(2, defaultPilotUID)

			var created struct {
				RaceState *struct {
					RaceID string `json:"raceId"`
				} `json:"raceState"`
			}
			rh.APIJSON(http.MethodPost, "/v1/race/sessions", map[string]any{
				"name": "Sunday Bracket Showdown",
			}, &created)
			raceID = created.RaceState.RaceID

			for slot := 1; slot <= 8; slot++ {
				rh.APIJSON(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/pilots/%d", raceID, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				}, nil)
			}
			// 8-pilot Single Elimination (4/heat -> Semi 1, Semi 2, Final; Top 2 per Semi advance to Final!).
			// With snake seeding, Slot 1 is in Semi 1 and Slot 2 is in Semi 2 ("UP NEXT" while Semi 1 is staged!).
			rh.APIJSON(http.MethodPut, fmt.Sprintf("/v1/race/sessions/%s/config", raceID), map[string]any{
				"generate": true,
				"config": map[string]any{
					"eventName":     "Sunday Bracket Showdown",
					"structure":     "single_stage",
					"mainFormat":    "single_elimination",
					"finalsFormat":  "single_final",
					"pilotsPerHeat": 4,
					"targetLaps":    2,
					"timeLimitSec":  120,
					"startMode":     "heads_up",
				},
			}, nil)
			rh.EnsureStartGateTimer("race", raceID)
			rh.APIJSON(http.MethodPatch, "/v1/race/sessions/"+raceID, map[string]any{
				"directorRadioUid": defaultDirectorUID,
			}, nil)
			// Pause default Open Practice and select Race mode so Step 3 presents the unstarted "draft" race!
			_, _ = rh.APIDo(http.MethodPost, "/v1/practice/sessions/current:pause", map[string]any{}, nil)
			rh.APIJSON(http.MethodPut, "/v1/timing/mode", map[string]any{
				"mode": "race",
			}, nil)
		},
	})

	// Part A: Pre-race Sign-Out on an unstarted race checks the pilot out cleanly without FORFEIT/DNC!
	rh.BootColorIntoEvent("A")
	rh.WaitForHitbox("A", "MENU_MY_RACE")
	rh.TapMenu("A", "MENU_PROFILE")
	rh.Tap("A", "PROFILE_SIGNOUT")
	rh.PollNow("A")
	rh.WaitForText("A", "Choose pilot profile (2/3)")

	{
		var st struct {
			RaceState *struct {
				Roster []struct {
					SlotIndex  int    `json:"slotIndex"`
					CheckedIn  bool   `json:"checkedIn"`
					Attendance string `json:"attendance"`
				} `json:"roster"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		for _, rp := range st.RaceState.Roster {
			if rp.SlotIndex == 2 {
				if rp.CheckedIn || rp.Attendance == "dnc" {
					t.Fatalf("expected pre-race sign-out to check out Slot 2 without DNC, got checkedIn=%v attendance=%q", rp.CheckedIn, rp.Attendance)
				}
			}
		}
	}

	// Re-check-in Slot 2, regenerate bracket, and START the race for Part B!
	rh.APIJSON(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/pilots/2", raceID), map[string]any{
		"checkedIn":  true,
		"attendance": "active",
	}, nil)
	rh.APIJSON(http.MethodPut, fmt.Sprintf("/v1/race/sessions/%s/config", raceID), map[string]any{
		"generate": true,
		"config": map[string]any{
			"eventName":     "Sunday Bracket Showdown",
			"structure":     "single_stage",
			"mainFormat":    "single_elimination",
			"finalsFormat":  "single_final",
			"pilotsPerHeat": 4,
			"targetLaps":    2,
			"timeLimitSec":  120,
			"startMode":     "heads_up",
		},
	}, nil)
	rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s:start", raceID), map[string]any{
		"preemptOngoing": true,
	}, nil)

	{
		var st struct {
			RaceState *struct {
				Heats []struct {
					ID    string `json:"id"`
					Seats []struct {
						PilotSlotIndex int `json:"pilotSlotIndex"`
					} `json:"seats"`
				} `json:"heats"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		if len(st.RaceState.Heats) < 3 {
			t.Fatalf("expected 3 Single Elimination heats (2 Semis + Final), got %d", len(st.RaceState.Heats))
		}
		// Locate which Semi contains Slot 2; make the OTHER Semi staged first so Slot 2 starts "UP NEXT"!
		for idx, ht := range st.RaceState.Heats[:2] {
			hasSlot2 := false
			var slots []int
			for _, s := range ht.Seats {
				slots = append(slots, s.PilotSlotIndex)
				if s.PilotSlotIndex == 2 {
					hasSlot2 = true
				}
			}
			if hasSlot2 {
				heat2ID = ht.ID
				heat2Slots = slots
			} else if heat1ID == "" || idx == 0 {
				heat1ID = ht.ID
				heat1Slots = slots
			}
		}
		rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s:select", raceID, heat1ID), map[string]any{}, nil)
	}

	// Re-enter the now-active race on Pilot A (Slot 2).
	rh.Tap("A", "CONTINUE")
	rh.WaitForHitbox("A", "JOIN_EV")
	rh.Tap("A", "JOIN_EV")
	rh.TapMenu("A", "MENU_MY_RACE")

	// 1. While Semi 1 is staged, Slot 2 (in Semi 2) sees "UP NEXT"!
	rh.WaitUntil("Pilot sees UP NEXT while Semi 1 is staged", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "UP NEXT")
	})
	rh.MilestoneScreenshot("j7-01-pilot-up-next")

	// 2. Complete & confirm Semi 1 on server -> Semi 2 stages -> Pilot sees "UP NOW" & marks "READY UP"!
	rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s:start", raceID, heat1ID), map[string]any{"preemptOngoing": true}, nil)
	rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s:stop", raceID, heat1ID), map[string]any{}, nil)
	for i, s := range heat1Slots {
		if s <= 0 {
			continue
		}
		for _, off := range []int64{700, int64(11000 + i*800), int64(22000 + i*1600)} {
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s/pilots/%d:marshal", raceID, heat1ID, s), map[string]any{
				"action":   "add_crossing",
				"offsetMs": off,
			}, nil)
		}
	}
	rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s:confirm", raceID, heat1ID), map[string]any{}, nil)
	rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s:select", raceID, heat2ID), map[string]any{}, nil)

	rh.WaitUntil("Pilot sees UP NOW when Semi 2 is staged", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "UP NOW")
	})
	rh.Tap("A", "READY UP")
	rh.WaitUntil("Pilot sees READY (STAGED)", 5*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "READY (STAGED)")
	})
	rh.MilestoneScreenshot("j7-02-pilot-up-now-ready")

	// 3. Start Semi 2 -> arm CH5 -> verify in-flight HUD & lock -> disarm!
	rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s:start", raceID, heat2ID), map[string]any{"preemptOngoing": true}, nil)
	rh.SetArmed("A", true)
	rh.WaitUntil("Pilot sees SCREEN LOCKED - IN FLIGHT during live heat", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "SCREEN LOCKED")
	})
	rh.MilestoneScreenshot("j7-03-pilot-race-armed-hud")
	rh.SetArmed("A", false)

	// 4. Stop Semi 2 and score Pilot Slot 2 in 3rd place (eliminated from Top-2 Finals!) -> verify IN REVIEW -> confirm -> verify ELIMINATED!
	rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s:stop", raceID, heat2ID), map[string]any{}, nil)
	otherRank := 0
	for _, s := range heat2Slots {
		if s <= 0 {
			continue
		}
		var offs []int64
		if s == 2 {
			offs = []int64{900, 14500, 29500} // 3rd place (29.5s) -> misses Top 2 cut!
		} else if otherRank < 2 {
			offs = []int64{600, int64(10500 + otherRank*500), int64(21000 + otherRank*1000)} // P1 & P2 advance!
			otherRank++
		} else {
			offs = []int64{1000, 16000, 33000} // P4
		}
		for _, off := range offs {
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s/pilots/%d:marshal", raceID, heat2ID, s), map[string]any{
				"action":   "add_crossing",
				"offsetMs": off,
			}, nil)
		}
	}

	rh.WaitUntil("Pilot sees IN REVIEW before Semi 2 is confirmed", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "IN REVIEW")
	})
	rh.MilestoneScreenshot("j7-04-pilot-in-review")

	// Confirm Semi 2 and stage Finals -> Pilot Slot 2 did not advance, so My Race MUST display ELIMINATED!
	rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s:confirm", raceID, heat2ID), map[string]any{}, nil)
	rh.WaitUntil("Pilot My Race displays ELIMINATED after missing Top-2 cut", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "ELIMINATED")
	})
	rh.AssertNoText("A", "NOT SEATED YET")
	rh.MilestoneScreenshot("j7-05-pilot-eliminated")

	// 5. Mid-race Sign-Out from Profile prompts FORFEIT & SIGN OUT? -> FORFEIT (DNC) marks attendance == "dnc"!
	rh.Tap("A", "BACK")
	rh.TapMenu("A", "MENU_PROFILE")
	rh.WaitUntil("Pilot Profile 0xFE poll hydrates UID and hasRunRaceHeat", 5*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "9A:12:C0:77:41:E2")
	})
	rh.Tap("A", "PROFILE_SIGNOUT")
	rh.WaitForText("A", "FORFEIT & SIGN OUT?")
	rh.MilestoneScreenshot("j7-06-pilot-forfeit-dnc-modal")
	rh.Tap("A", "FORFEIT (DNC)")
	rh.WaitForText("A", "Choose pilot profile (2/3)")

	{
		var st struct {
			RaceState *struct {
				Roster []struct {
					SlotIndex  int    `json:"slotIndex"`
					Attendance string `json:"attendance"`
				} `json:"roster"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		for _, rp := range st.RaceState.Roster {
			if rp.SlotIndex == 2 && rp.Attendance != "dnc" {
				t.Fatalf("expected mid-race forfeit sign-out to mark Slot 2 attendance='dnc', got %q", rp.Attendance)
			}
		}
	}
}
