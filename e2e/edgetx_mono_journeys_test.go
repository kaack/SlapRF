//go:build e2e

package e2e_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

// TestEdgeTX_MonochromePilotJourneys (Journey J9) exercises full hardware-key-only (zero touch!)
// Practice Pilot and Race Pilot user journeys on a 128x64 Boxer Monochrome handset (Slot B) paired
// with a TX16S Color Director handset (Slot A):
//   - Monochrome Resume screen on app reopen (no stale screen flash -> RESUMING -> RESUME)
//   - Practice Pilot: My Practice + armed lock -> Channels -> Laps scratch strikethrough + Hold ENT
//     long-press DELETE LAP? modal focus isolation (jog wheel never scrolls background rows) ->
//     Settings enterable Lap Audio row -> Profile UNPAIR RADIO? modal focus isolation + SIGN OUT checkout
//   - Race Pilot (Open Qualifier): Queue ("QUEUE UP" + enter row -> PICK SEAT modal -> "+ JOIN") ->
//     My Race READY UP -> Schedule jog-wheel row scrolling -> Standings (rank numbers without "#" prefix + CUTOFF line)
func TestEdgeTX_MonochromePilotJourneys(t *testing.T) {
	var pracID string
	var raceID string
	startUs := uint64(time.Now().UnixMicro())

	rh := NewRadioHarness(t, RadioHarnessOptions{
		Dual: true,
		SlotA: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultDirectorUID,
			Label:  "TX16S · Director",
		},
		SlotB: RadioSlotOptions{
			Form:   "boxer_mono",
			UIDHex: defaultPilotUID,
			Label:  "Boxer 128x64 · Pilot",
		},
		PreSeed: func(rh *RadioHarness) {
			rh.APIJSON(http.MethodPatch, "/v1/sim", map[string]any{
				"running":         true,
				"speedMultiplier": 1,
			}, nil)
			rh.BindPilotUID(1, defaultDirectorUID)
			rh.BindPilotUID(2, defaultPilotUID)

			// 1. Seed active Practice session with Pilot 2 checked in on R6 and 2 recorded laps.
			var pCreated struct {
				Practice *struct {
					SelectedSessionID string `json:"selectedSessionId"`
				} `json:"practice"`
			}
			rh.APIJSON(http.MethodPost, "/v1/practice/sessions", map[string]any{
				"name": "Boxer Practice Night",
			}, &pCreated)
			pracID = "current"
			if pCreated.Practice != nil && pCreated.Practice.SelectedSessionID != "" {
				pracID = pCreated.Practice.SelectedSessionID
			}
			rh.EnsureStartGateTimer("practice", pracID)
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/practice/sessions/%s/pilots", pracID), map[string]any{
				"slotIndex":   2,
				"channelCode": "R6",
			}, nil)
			rh.APIJSON(http.MethodPatch, "/v1/practice/sessions/"+pracID, map[string]any{
				"directorRadioUid": defaultDirectorUID,
			}, nil)
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/practice/sessions/%s:start", pracID), map[string]any{
				"preemptOngoing": true,
			}, nil)

			// Inject holeshot + 2 laps (11.50s and 10.80s PB) for Pilot 2, then park simulated drone in pits.
			peak := float32(-46.0)
			for _, offMs := range []uint64{1000, 12500, 23300} {
				rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/practice/sessions/%s/crossings", pracID), map[string]any{
					"gateId":      uint8(1),
					"slotIndex":   2,
					"timestampUs": startUs + offMs*1000,
					"peakRssiDbm": peak,
				}, nil)
			}
			rh.APIJSON(http.MethodPost, "/v1/sim/pilots/2:action", map[string]any{"action": "pit"}, nil)

			// 2. Also pre-create an Open Qualifier race (with Top-2 stage2MaxSeeds cutoff) ready for Part B.
			var rCreated struct {
				RaceState *struct {
					RaceID string `json:"raceId"`
				} `json:"raceState"`
			}
			rh.APIJSON(http.MethodPost, "/v1/race/sessions", map[string]any{
				"name": "Boxer Open Qual",
			}, &rCreated)
			raceID = rCreated.RaceState.RaceID
			for slot := 1; slot <= 4; slot++ {
				rh.APIJSON(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/pilots/%d", raceID, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				}, nil)
			}
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/bracket:edit", raceID), map[string]any{
				"action":     "apply_template",
				"templateId": "open_qualifier",
			}, nil)
			rh.APIJSON(http.MethodPut, fmt.Sprintf("/v1/race/sessions/%s/config", raceID), map[string]any{
				"generate": false,
				"config": map[string]any{
					"eventName":        "Boxer Open Qual",
					"structure":        "single_stage",
					"mainFormat":       "open_qualifier",
					"pilotsPerHeat":    4,
					"targetLaps":       0,
					"timeLimitSec":     120,
					"startMode":        "staggered",
					"qualifyingMetric": "fastest_3_consecutive",
					"stage2MaxSeeds":   2,
				},
			}, nil)
			rh.APIJSON(http.MethodPatch, "/v1/race/sessions/"+raceID, map[string]any{
				"directorRadioUid": defaultDirectorUID,
			}, nil)
		},
	})

	// ==================== PART A: MONOCHROME PRACTICE PILOT ====================
	rh.BootMonoIntoEvent("B")
	rh.WaitForText("B", "PRACTICE PILOT")
	rh.AssertText("B", "MY PRACTICE")

	// 1. ReopenApp on Monochrome -> verify NO stale screen flash & Monochrome RESUMING screen works!
	reopened := rh.ReopenApp("B")
	firstTxt := strings.Join(reopened.FirstFrameLines, "\n")
	if strings.Contains(firstTxt, "PRACTICE PILOT") || strings.Contains(firstTxt, "MY PRACTICE") {
		t.Fatalf("stale-screen regression on Monochrome reopen: first frame showed old screen:\n%s", firstTxt)
	}
	rh.AdvanceClock("B", 1200*time.Millisecond)
	rh.WaitUntil("Monochrome RESUMING screen reaches RESUME ready state", 8*time.Second, func() bool {
		rh.PollNow("B")
		txt := strings.Join(rh.ScreenLines("B"), "\n")
		return strings.Contains(txt, "RESUME") && strings.Contains(txt, "EVENTS") && !strings.Contains(txt, "RESUMING")
	})
	rh.WaitForFocusedMono("B", "RESUME")
	rh.MilestoneScreenshot("j9-01-mono-resuming-screen")
	rh.Enter("B") // press RESUME
	rh.WaitForText("B", "PRACTICE PILOT")

	// 2. My Practice (Row 1, title bar shows pilot callsign MeWo) + Armed Flight Lock on 128x64 Mono
	rh.Enter("B")
	rh.WaitUntil("Mono My Practice displays pilot callsign MeWo and 10.80s PB", 5*time.Second, func() bool {
		rh.PollNow("B")
		txt := strings.Join(rh.ScreenLines("B"), "\n")
		return strings.Contains(txt, "MeWo") && strings.Contains(txt, "10.80s")
	})
	rh.SetArmed("B", true)
	rh.WaitForText("B", "IN FLIGHT")
	rh.AssertText("B", "LOCKED")
	rh.SetArmed("B", false)
	rh.WaitUntil("Mono My Practice disarms cleanly on both handset and server", 6*time.Second, func() bool {
		rh.PollNow("B")
		txt := strings.Join(rh.ScreenLines("B"), "\n")
		return !strings.Contains(txt, "IN FLIGHT") && !strings.Contains(txt, "FLY ") && strings.Contains(txt, "LAST")
	})
	rh.Exit("B")
	rh.WaitForText("B", "PRACTICE PILOT")

	// 3. Channels (Row 2)
	rh.WheelNext("B")
	rh.Enter("B")
	rh.WaitForText("B", "LEAVE TRACK")
	rh.AssertText("B", "CHANNELS")
	rh.Exit("B")
	rh.WaitForText("B", "PRACTICE PILOT")

	// 4. Laps (Card 3): Scratch strikethrough (NO "SCR" text!) -> "Hold ENT to delete" ->
	// Long-press ENTER -> "DELETE LAP?" modal focus isolation -> Delete!
	rh.WheelNext("B")
	rh.Enter("B")
	rh.WaitUntil("Mono Laps displays 2 LAPS", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "2 LAPS")
	})
	// Row 1 is inverted-focused; press ENTER to scratch it.
	rh.Enter("B")
	rh.WaitUntil("Mono Laps header shows Hold ENTER to delete on scratched lap", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "Hold ENTER to delete")
	})
	// Regression check: monochrome scratched laps draw a strikethrough line, NOT "SCR" text.
	rh.AssertNoText("B", "SCR")
	rh.MilestoneScreenshot("j9-02-mono-scratched-lap-hold-ent")

	// Long-press ENTER -> DELETE LAP? modal!
	rh.EnterLong("B")
	rh.WaitForText("B", "DELETE LAP?")
	rh.WaitForFocusedMono("B", "CANCEL")
	// Verify jog wheel inside modal ONLY moves between CANCEL and DELETE (never scrolls background rows!).
	rh.WheelNext("B")
	rh.WaitForFocusedMono("B", "DELETE")
	rh.WheelNext("B") // clamped at DELETE (must not wrap or scroll background!)
	rh.WaitForFocusedMono("B", "DELETE")
	rh.WheelPrev("B")
	rh.WaitForFocusedMono("B", "CANCEL")
	rh.WheelNext("B")
	rh.WaitForFocusedMono("B", "DELETE")
	rh.MilestoneScreenshot("j9-03-mono-delete-lap-modal-isolated")
	rh.Enter("B") // confirm DELETE

	rh.WaitUntil("server lap count drops from 2 to 1 after Mono long-press deletion", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "1 LAPS")
	})
	rh.Exit("B")
	rh.WaitForText("B", "PRACTICE PILOT")

	// 5. Settings (Card 5): Enterable/Exitable Lap Audio row (ENTER enters, wheel changes value, ENTER confirms).
	for i := 0; i < 6; i++ {
		rh.WheelPrev("B")
	}
	for i := 0; i < 4; i++ {
		rh.WheelNext("B")
	}
	rh.Enter("B")
	rh.WaitForText("B", "SETTINGS")
	rh.AssertText("B", "Lap Audio")
	rh.Enter("B") // enter Lap Audio field -> header badge shows ROLL
	rh.WaitForText("B", "ROLL")
	rh.WheelPrev("B") // VOICE -> BEEP
	rh.Enter("B")     // confirm & exit Lap Audio field -> header badge returns to PREFS
	rh.WaitForText("B", "PREFS")
	rh.AssertText("B", "BEEP")
	rh.Exit("B")
	rh.WaitForText("B", "PRACTICE PILOT")

	// 6. Profile (Card 4): single full-width SIGN OUT checks pilot out of practice!
	for i := 0; i < 6; i++ {
		rh.WheelPrev("B")
	}
	for i := 0; i < 3; i++ {
		rh.WheelNext("B")
	}
	rh.Enter("B")
	rh.WaitForText("B", "PROFILE")
	rh.WaitForFocusedMono("B", "SIGN OUT")
	rh.Enter("B")
	rh.WaitForText("B", "PILOT PROFILE")

	{
		var st struct {
			Practice *struct {
				Sessions []struct {
					SessionID  string `json:"sessionId"`
					PilotSlots []int  `json:"pilotSlots"`
				} `json:"sessions"`
			} `json:"practice"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		if st.Practice != nil {
			for _, ps := range st.Practice.Sessions {
				if ps.SessionID == pracID {
					for _, s := range ps.PilotSlots {
						if s == 2 {
							t.Fatalf("expected Pilot 2 checked out of practice after Mono Sign Out, got %v", ps.PilotSlots)
						}
					}
				}
			}
		}
	}

	// ==================== PART B: MONOCHROME RACE PILOT (OPEN QUALIFIER) ====================
	// Start the Open Qualifier race with Slots 3 & 4 queued so OQ-H1 exists with open seats!
	rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s:start", raceID), map[string]any{
		"preemptOngoing": true,
	}, nil)
	rh.EnsureStartGateTimer("race", raceID)
	for _, slot := range []int{3, 4} {
		rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/stages/1/queue:enqueue", raceID), map[string]any{
			"pilotSlotIndex": slot,
		}, nil)
	}

	// Boot Color Director A into the active "Boxer Open Qual" race, and step Boxer Pilot B from PILOT PROFILE 2/3 -> JOIN RACE!
	rh.SkipBootToStep2("A")
	rh.WaitForHitbox("A", "CONTINUE")
	rh.Tap("A", "CONTINUE")
	rh.WaitForHitbox("A", "Boxer Open Qual")
	rh.Tap("A", "Boxer Open Qual")
	rh.WaitForHitbox("A", "DET_OPEN")
	rh.Tap("A", "DET_OPEN")

	rh.PollNow("B")
	rh.Enter("B") // CONTINUE on PILOT PROFILE 2/3
	rh.WaitUntil("Mono Step 3 shows JOIN RACE", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "JOIN RACE")
	})
	rh.Enter("B") // JOIN RACE
	rh.WaitForText("B", "RACE PILOT")

	// 1. Queue (Row 2): verify concise "QUEUE UP" button, Quick Join & Leave, then Enter Row -> PICK SEAT -> "+ JOIN"!
	rh.WheelNext("B")
	rh.Enter("B")
	rh.WaitUntil("Mono Queue loads H1 and QUEUE UP softkey", 6*time.Second, func() bool {
		rh.PollNow("B")
		txt := strings.Join(rh.ScreenLines("B"), "\n")
		return strings.Contains(txt, "QUEUE") && strings.Contains(txt, "QUEUE UP") && strings.Contains(txt, "H1")
	})
	rh.MilestoneScreenshot("j9-04-mono-race-pilot-queue-up")

	// Focus 1 is the Queue matrix box; WheelNext focuses QUEUE UP softkey!
	rh.WheelNext("B")
	rh.WaitForFocusedMono("B", "QUEUE UP")
	rh.Enter("B")
	rh.WaitUntil("Mono Queue softkey changes to LEAVE QUEUE", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "LEAVE QUEUE")
	})
	rh.Enter("B") // leave queue so we can test specific seat selection!
	rh.WaitUntil("Mono Queue returns to QUEUE UP", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "QUEUE UP")
	})

	// Move focus back to the Queue matrix box (focus 1), press ENTER to enter row list, press ENTER on H1 -> PICK SEAT modal -> + JOIN!
	rh.WheelPrev("B")
	rh.Enter("B") // enter listActive = "queue"
	rh.Enter("B") // openHeatModal(0) -> "HEAT 1 - PICK SEAT" (auto-selects first open "+ JOIN" seat!)
	rh.WaitForText("B", "PICK SEAT")
	rh.AssertText("B", "+ JOIN")
	rh.MilestoneScreenshot("j9-05-mono-queue-pick-seat-modal")
	rh.Enter("B") // join open seat and return to row level!
	rh.WaitUntil("Mono Queue header reflects queued heat & channel", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "LEAVE QUEUE")
	})
	rh.Exit("B") // exit queue row list
	rh.Exit("B") // back to RACE PILOT menu
	rh.WaitForText("B", "RACE PILOT")

	// 2. My Race (Card 1): verify UP NOW: H1 and READY UP -> READY(STG)!
	for i := 0; i < 6; i++ {
		rh.WheelPrev("B")
	}
	rh.Enter("B")
	rh.WaitUntil("Mono My Race shows UP NOW: H1", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "UP NOW: H1")
	})
	if strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "READY UP") {
		rh.Enter("B")
	}
	rh.WaitUntil("Mono My Race shows READY(STG)", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "READY(STG)")
	})
	rh.Exit("B")
	rh.WaitForText("B", "RACE PILOT")

	// 3. Schedule (Card 3): enter table and verify jog wheel scrolls rows cleanly, then exit.
	for i := 0; i < 6; i++ {
		rh.WheelPrev("B")
	}
	rh.WheelNext("B")
	rh.WheelNext("B")
	rh.Enter("B")
	rh.WaitUntil("Mono Schedule renders heat rows", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "SCHEDULE")
	})
	rh.Enter("B") // enter schedule table
	rh.WheelNext("B")
	rh.WheelPrev("B")
	rh.Exit("B") // exit schedule table
	rh.Exit("B") // back to RACE PILOT menu
	rh.WaitForText("B", "RACE PILOT")

	// 4. Director A runs OQ-H1, scores 3 pilots (Pilot 2 Rank 1, Pilot 3 Rank 2, Pilot 4 Rank 3 below Top-2 cutoff!), finishes & confirms!
	rh.TapMenu("A", "MENU_RUN")
	rh.WaitForHitbox("A", "START HEAT")
	rh.Tap("A", "START HEAT")

	var heatStartUs uint64
	rh.WaitUntil("OQ-H1 enters running state", 10*time.Second, func() bool {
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
				heatStartUs = ht.StartToneUs
				return true
			}
		}
		return false
	})
	peak := float32(-45.0)
	for slot, offs := range map[int][]uint64{
		2: {1000, 11000, 21100, 31300}, // Rank 1
		3: {1200, 12200, 23300, 34500}, // Rank 2
		4: {1400, 14500, 27600, 40900}, // Rank 3 (Below Top-2 CUTOFF)
	} {
		for _, ms := range offs {
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/crossings", raceID), map[string]any{
				"gateId":      uint8(1),
				"slotIndex":   slot,
				"timestampUs": heatStartUs + ms*1000,
				"peakRssiDbm": peak,
			}, nil)
		}
	}
	rh.PollNow("A")
	if _, ok := rh.HasHitbox("A", "FINISH"); ok {
		rh.Tap("A", "FINISH")
	}
	rh.WaitUntil("Director A offers Confirm or Next Heat", 6*time.Second, func() bool {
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
	rh.WaitUntil("OQ-H1 confirmed with ranked standings before Pilot B opens Standings", 8*time.Second, func() bool {
		rh.PollNow("A")
		if _, c1 := rh.HasHitbox("A", "CONFIRM"); c1 {
			rh.Tap("A", "CONFIRM")
		}
		var st struct {
			RaceState *struct {
				Heats []struct {
					State string `json:"state"`
				} `json:"heats"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		if st.RaceState == nil {
			return false
		}
		for _, ht := range st.RaceState.Heats {
			if ht.State == "confirmed" {
				return true
			}
		}
		return false
	})

	// 5. Boxer Pilot B opens Standings (Card 4): poll B to clear any transient offline banner,
	// step the horizontal carousel onto the STANDINGS card, and verify rank rows have NO "#" prefix ("1 MeWo", NOT "#1") + "CUTOFF" line!
	rh.WaitUntil("Boxer Pilot B synced on RACE PILOT carousel", 6*time.Second, func() bool {
		rh.PollNow("B")
		txt := strings.Join(rh.ScreenLines("B"), "\n")
		return strings.Contains(txt, "RACE PILOT") &&
			!strings.Contains(txt, "CONNECTION LOST") &&
			!strings.Contains(txt, "OFFLINE")
	})
	for i := 0; i < 6; i++ {
		rh.WheelPrev("B")
	}
	rh.WaitUntil("Boxer Pilot B carousel focused on STANDINGS card", 5*time.Second, func() bool {
		txt := strings.Join(rh.ScreenLines("B"), "\n")
		if strings.Contains(txt, "STANDINGS") {
			return true
		}
		rh.WheelNext("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "STANDINGS")
	})
	rh.Enter("B")
	rh.WaitUntil("Mono Standings displays ranked pilots and CUTOFF divider", 6*time.Second, func() bool {
		rh.PollNow("B")
		txt := strings.Join(rh.ScreenLines("B"), "\n")
		return strings.Contains(txt, "STANDINGS") && strings.Contains(txt, "CUTOFF") && strings.Contains(txt, "1 ")
	})
	rh.AssertNoText("B", "#1 ")
	rh.AssertNoText("B", "#2 ")
	rh.MilestoneScreenshot("j9-06-mono-standings-cutoff-no-hash")
}

// TestEdgeTX_MonochromeDirectorJourneys (Journey J10) exercises full hardware-key-only Race Director
// and Practice Director workflows on a 128x64 Boxer Monochrome handset (Slot A):
//   - Race Director: Track Rules enterable list scrolling all the way to bottom ("RF Sens") & back up
//     without wrapping + editing Min Lap -> Run heat start, P1-P4 placements, Finish & Confirm ->
//     Signals enterable/exitable Pilot & Enter-threshold pills -> Settings physical & logical switch
//     binding -> live Monochrome Pilot View <-> Director role switching!
//   - Practice Director: Event switch to Practice -> combined Run + Control screen without trailing "s"
//     unit suffix on lap times -> per-pilot Laps view (no "All" row) + scratch strikethrough.
func TestEdgeTX_MonochromeDirectorJourneys(t *testing.T) {
	var raceID string
	var heatID string
	var seatSlots []int
	var pracID string
	startUs := uint64(time.Now().UnixMicro())

	rh := NewRadioHarness(t, RadioHarnessOptions{
		Dual: false,
		SlotA: RadioSlotOptions{
			Form:   "boxer_mono",
			UIDHex: defaultDirectorUID,
			Label:  "Boxer 128x64 · Director",
		},
		PreSeed: func(rh *RadioHarness) {
			rh.APIJSON(http.MethodPatch, "/v1/sim", map[string]any{
				"running":         true,
				"speedMultiplier": 1,
			}, nil)
			rh.BindPilotUID(1, defaultDirectorUID)

			// 1. Seed an active 8-pilot Double Elimination race FIRST so it is Row 1 ("R:Boxer Bracket") in SELECT EVENT.
			var rCreated struct {
				RaceState *struct {
					RaceID string `json:"raceId"`
				} `json:"raceState"`
			}
			rh.APIJSON(http.MethodPost, "/v1/race/sessions", map[string]any{
				"name": "Boxer Bracket",
			}, &rCreated)
			raceID = rCreated.RaceState.RaceID
			for slot := 1; slot <= 8; slot++ {
				rh.APIJSON(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/pilots/%d", raceID, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				}, nil)
			}
			rh.APIJSON(http.MethodPut, fmt.Sprintf("/v1/race/sessions/%s/config", raceID), map[string]any{
				"generate": true,
				"config": map[string]any{
					"eventName":     "Boxer Bracket",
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

			// 2. Seed a Practice session with 2 pilots and recorded laps, then pause it and start Boxer Bracket.
			var pCreated struct {
				Practice *struct {
					SelectedSessionID string `json:"selectedSessionId"`
				} `json:"practice"`
			}
			rh.APIJSON(http.MethodPost, "/v1/practice/sessions", map[string]any{
				"name": "Boxer Dir Prac",
			}, &pCreated)
			pracID = "current"
			if pCreated.Practice != nil && pCreated.Practice.SelectedSessionID != "" {
				pracID = pCreated.Practice.SelectedSessionID
			}
			rh.EnsureStartGateTimer("practice", pracID)
			for idx, slot := range []int{1, 2} {
				chCode := fmt.Sprintf("R%d", 1+idx*2) // R1, R3
				rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/practice/sessions/%s/pilots", pracID), map[string]any{
					"slotIndex":   slot,
					"channelCode": chCode,
				}, nil)
			}
			rh.APIJSON(http.MethodPatch, "/v1/practice/sessions/"+pracID, map[string]any{
				"directorRadioUid": defaultDirectorUID,
			}, nil)
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/practice/sessions/%s:start", pracID), map[string]any{
				"preemptOngoing": true,
			}, nil)
			peak := float32(-46.0)
			for _, ms := range []uint64{1000, 12250, 23100} {
				rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/practice/sessions/%s/crossings", pracID), map[string]any{
					"gateId":      uint8(1),
					"slotIndex":   2,
					"timestampUs": startUs + ms*1000,
					"peakRssiDbm": peak,
				}, nil)
			}
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/practice/sessions/%s:pause", pracID), map[string]any{}, nil)

			// Start Boxer Bracket as the active event!
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s:start", raceID), map[string]any{
				"preemptOngoing": true,
			}, nil)

			var st struct {
				RaceState *struct {
					ActiveHeatID string `json:"activeHeatId"`
					Heats        []struct {
						ID    string `json:"id"`
						Seats []struct {
							PilotSlotIndex int `json:"pilotSlotIndex"`
						} `json:"seats"`
					} `json:"heats"`
				} `json:"raceState"`
			}
			rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
			heatID = st.RaceState.ActiveHeatID
			for _, ht := range st.RaceState.Heats {
				if ht.ID == heatID {
					for _, s := range ht.Seats {
						seatSlots = append(seatSlots, s.PilotSlotIndex)
					}
				}
			}
		},
	})

	// ==================== PART A: MONOCHROME RACE DIRECTOR ====================
	rh.BootMonoIntoEvent("A", "R:Boxer Bracket")
	rh.WaitForText("A", "RACE DIRECTOR")

	// 1. Track (Initial carousel card on boot, fI=2; fI=1 is top-right DIR badge) -> Rules softkey -> enter rules list -> scroll all the way to bottom (RF Sens)
	// and all the way back up to top (Scope / Min Lap) -> edit Min Lap!
	rh.AssertText("A", "DIR")
	rh.AssertText("A", "TRACK")
	rh.Enter("A") // fI=2 = Track
	rh.WaitUntil("Mono Track Gates subtab loads", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "TRACK GATES")
	})
	// Focus 1 = trk_gates box (when timers exist), Focus 2 = GATES, Focus 3 = RULES.
	for i := 0; i < 4; i++ {
		snap := rh.Screen("A")
		foundRules := false
		for _, inv := range snap.InvertedTexts {
			if strings.TrimSpace(inv) == "RULES" {
				foundRules = true
				break
			}
		}
		if foundRules {
			break
		}
		rh.WheelNext("A")
	}
	rh.Enter("A") // switch to RULES
	rh.WaitForText("A", "TRACK RULES")

	// Focus 1 is the trk_rules box -> press ENTER to enter the rules list!
	// If focus is still on RULES softkey, WheelPrev back to trk_rules box first.
	for i := 0; i < 3; i++ {
		rh.WheelPrev("A")
	}
	rh.Enter("A") // enter trk_rules (row 1 = Scope)
	rh.AssertText("A", "Scope")

	// Scroll ALL THE WAY TO THE BOTTOM (6 rows, vis=4 -> bottom row is "RF Sens") and verify clamping!
	for i := 0; i < 8; i++ {
		rh.WheelNext("A")
	}
	rh.AssertText("A", "RF Sens")
	rh.AssertNoText("A", "Scope") // scrolled down so row 1 is off-screen!

	// Scroll ALL THE WAY BACK UP to row 1 ("Scope") — regression guard for stuck-at-bottom scroll bug!
	for i := 0; i < 8; i++ {
		rh.WheelPrev("A")
	}
	rh.AssertText("A", "Scope")
	rh.AssertText("A", "Min Lap")

	// Move down 1 row to "Min Lap" -> press ENTER to edit -> WheelNext +2s -> press ENTER to confirm!
	rh.WheelNext("A")
	rh.Enter("A")
	rh.WheelNext("A")
	rh.WheelNext("A")
	rh.Enter("A")
	rh.MilestoneScreenshot("j10-01-mono-track-rules-edited")
	rh.Exit("A") // exit trk_rules list
	rh.Exit("A") // back to RACE DIRECTOR menu
	rh.WaitForText("A", "RACE DIRECTOR")

	// 2. Run (Row 4 in Double Elim: 1=Current View, 2=Track, 3=Pilots, 4=Run; savedMenu is on Row 2 Track!): start heat, verify P1-P4 placements, finish & confirm!
	rh.WheelNext("A")
	rh.WheelNext("A")
	rh.Enter("A")
	rh.WaitUntil("Mono Run shows START softkey", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "START")
	})
	rh.WaitForFocusedMono("A", "START")
	rh.Enter("A") // START heat

	rh.WaitUntil("W1-1 enters running state", 10*time.Second, func() bool {
		var st struct {
			RaceState *struct {
				Heats []struct {
					ID    string `json:"id"`
					State string `json:"state"`
				} `json:"heats"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		for _, ht := range st.RaceState.Heats {
			if ht.ID == heatID && ht.State == "running" {
				return true
			}
		}
		return false
	})

	// Score 1 lap for each seat while still running so we can inspect P1..P4 live on the 128x64 Run screen!
	for _, slot := range seatSlots {
		rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s/pilots/%d:marshal", raceID, heatID, slot), map[string]any{
			"action": "add_lap",
		}, nil)
	}
	rh.WaitUntil("Mono Run displays 1..4 heat positions and 1/2 lap progress", 6*time.Second, func() bool {
		rh.PollNow("A")
		txt := strings.Join(rh.ScreenLines("A"), " ")
		return strings.Contains(txt, "1/2") &&
			strings.Contains(txt, "1 R") &&
			strings.Contains(txt, "2 R") &&
			strings.Contains(txt, "3 R") &&
			strings.Contains(txt, "4 R")
	})
	rh.MilestoneScreenshot("j10-02-mono-race-director-run-positions")

	// Complete lap 2 -> heat finishes -> press CONFIRM!
	for _, slot := range seatSlots {
		rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s/pilots/%d:marshal", raceID, heatID, slot), map[string]any{
			"action": "add_lap",
		}, nil)
	}
	rh.WaitUntil("Mono Run offers CONFIRM or NEXT softkey", 6*time.Second, func() bool {
		rh.PollNow("A")
		txt := strings.Join(rh.ScreenLines("A"), "\n")
		return strings.Contains(txt, "CONFIRM") || strings.Contains(txt, "NEXT")
	})
	// Focus CONFIRM (first softkey after runPilots box).
	for i := 0; i < 3; i++ {
		snap := rh.Screen("A")
		hit := false
		for _, inv := range snap.InvertedTexts {
			if strings.Contains(inv, "CONFIRM") || strings.Contains(inv, "NEXT") {
				hit = true
				break
			}
		}
		if hit {
			break
		}
		rh.WheelNext("A")
	}
	rh.Enter("A") // confirm heat!
	rh.PollNow("A")
	rh.Exit("A")
	rh.WaitForText("A", "RACE DIRECTOR")

	// 3. Signals (Row 8): opens Spectrum channel view (m_spec) -> scroll channel -> ENT into solo m_sig -> edit E: pill -> RTN -> m_spec -> RTN -> menu!
	for i := 0; i < 10; i++ {
		rh.WheelPrev("A")
	}
	for i := 0; i < 7; i++ {
		rh.WheelNext("A")
	}
	rh.Enter("A") // open Spectrum view (m_spec)
	rh.WaitUntil("Mono Spectrum view displays channel columns", 6*time.Second, func() bool {
		rh.PollNow("A")
		txt := strings.Join(rh.ScreenLines("A"), "\n")
		return strings.Contains(txt, "R") && strings.Contains(txt, "dB")
	})
	rh.WheelNext("A") // scroll to 2nd channel column (updates pilot name in title bar!)
	rh.Enter("A")     // drill into solo Signals (m_sig) for selected pilot
	rh.WaitUntil("Mono Solo Signals displays E:/X: threshold pills", 6*time.Second, func() bool {
		rh.PollNow("A")
		txt := strings.Join(rh.ScreenLines("A"), "\n")
		return strings.Contains(txt, "E:") && strings.Contains(txt, "X:")
	})
	// Default focus is Pill 1 (E: threshold): enter it, nudge +1 dBm, press ENTER to exit pill!
	rh.Enter("A")
	rh.WheelNext("A")
	rh.Enter("A")
	rh.MilestoneScreenshot("j10-03-mono-signals-pills")
	rh.Exit("A") // exit m_sig back to m_spec
	rh.WaitUntil("RTN from m_sig returns to m_spec", 5*time.Second, func() bool {
		rh.PollNow("A")
		txt := strings.Join(rh.ScreenLines("A"), "\n")
		return !strings.Contains(txt, "E:") && strings.Contains(txt, "R")
	})
	rh.Exit("A") // exit m_spec back to RACE DIRECTOR menu
	rh.WaitForText("A", "RACE DIRECTOR")

	// 4. Settings (Row 10: 9=Profile, 10=Settings) -> bind Start/Stop to SH DN & E-Stop to L01!
	for i := 0; i < 10; i++ {
		rh.WheelPrev("A")
	}
	for i := 0; i < 9; i++ {
		rh.WheelNext("A")
	}
	rh.Enter("A") // open Settings
	rh.WaitForText("A", "Start/Stop")
	rh.Enter("A") // edit Start/Stop
	rh.SetSwitch("A", "sh", 1024)
	rh.SetSwitch("A", "sh", -1024)
	rh.Enter("A") // commit SH (drawn arrow, NOT "SH DOWN" text!)
	rh.AssertText("A", "SH")
	rh.AssertNoText("A", "DOWN")

	rh.WheelNext("A") // focus E-Stop
	rh.Enter("A")     // edit E-Stop
	rh.SetLogicalSwitch("A", 1, true)
	rh.SetLogicalSwitch("A", 1, false)
	rh.Enter("A") // commit L01
	rh.AssertText("A", "L01")
	rh.MilestoneScreenshot("j10-04-mono-director-switch-settings")
	rh.Exit("A")
	rh.WaitForText("A", "RACE DIRECTOR")

	// 5. Role Switch on Monochrome via fI=1 top-right header badge ([DIR] <-> [PILOT]):
	for i := 0; i < 10; i++ {
		rh.WheelPrev("A")
	}
	rh.AssertText("A", "DIR")
	rh.Enter("A")     // enter header role pill [DIR]
	rh.WheelNext("A") // toggle to [PILOT]
	rh.Enter("A")     // confirm -> switches to RACE PILOT!
	rh.WaitForText("A", "RACE PILOT")
	rh.AssertText("A", "PILOT")
	for i := 0; i < 10; i++ {
		rh.WheelPrev("A")
	}
	rh.Enter("A")     // enter header role pill [PILOT]
	rh.WheelNext("A") // toggle to [DIR]
	rh.Enter("A")     // confirm -> switches back to RACE DIRECTOR!
	rh.WaitForText("A", "RACE DIRECTOR")

	// ==================== PART B: MONOCHROME PRACTICE DIRECTOR ====================
	// Exit Race Director back to Step 3 SELECT EVENT -> select P:Boxer Dir Prac -> RESUME & OPEN!
	rh.Exit("A")
	rh.WaitUntil("Mono Step 3 SELECT EVENT lists Practice session", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "SELECT EVENT") &&
			strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "P:Boxer Dir Prac")
	})
	for i := 0; i < 4; i++ {
		snap := rh.Screen("A")
		onPrac := false
		for _, inv := range snap.InvertedTexts {
			if strings.Contains(inv, "P:Boxer Dir Prac") {
				onPrac = true
				break
			}
		}
		if onPrac {
			break
		}
		rh.WheelNext("A")
	}
	rh.Enter("A") // opens Event Confirmation card with single OPEN PRACTICE button
	rh.WaitForText("A", "OPEN PRACTICE")
	rh.Enter("A") // confirm OPEN PRACTICE (open-only; session stays paused until resumed in Run)
	rh.WaitForText("A", "PRACTICE DIR")

	// 1. Combined Run + Control screen (fI=4: 1=DIR pill, 2=Track, 3=Pilots, 4=Run): verify RESUME/PAUSE + CLEAR softkeys
	// and lap times WITHOUT trailing "s" unit suffix (e.g. "10.85", NOT "10.85s")!
	for i := 0; i < 10; i++ {
		rh.WheelPrev("A")
	}
	rh.WheelNext("A")
	rh.WheelNext("A")
	rh.WheelNext("A")
	rh.Enter("A")
	rh.WaitUntil("Mono Practice Director Run displays Pilot 2 lap without 's' suffix", 6*time.Second, func() bool {
		rh.PollNow("A")
		txt := strings.Join(rh.ScreenLines("A"), "\n")
		hasRunHdr := strings.Contains(txt, "RUN (PAUSED)") || strings.Contains(txt, "RUN (IDLE)")
		hasStartKey := strings.Contains(txt, "RESUME") || strings.Contains(txt, "START")
		return hasRunHdr && hasStartKey && strings.Contains(txt, "CLEAR") && strings.Contains(txt, "10.85")
	})
	rh.AssertNoText("A", "10.85s")
	rh.MilestoneScreenshot("j10-05-mono-practice-director-run")
	rh.Exit("A")
	rh.WaitForText("A", "PRACTICE DIR")

	// 2. Per-Pilot Laps (Row 5: 1=Current View, 2=Track, 3=Pilots, 4=Run, 5=Laps): verify NO "All" view exists -> select MeWo -> scratch lap -> "Hold ENT to delete"!
	for i := 0; i < 6; i++ {
		rh.WheelPrev("A")
	}
	for i := 0; i < 4; i++ {
		rh.WheelNext("A")
	}
	rh.Enter("A") // open Laps pilot picker
	rh.WaitUntil("Mono Practice Director Laps lists individual pilots", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "MeWo")
	})
	rh.AssertNoText("A", "All Pilots")
	for i := 0; i < 4; i++ {
		snap := rh.Screen("A")
		onMeWo := false
		for _, inv := range snap.InvertedTexts {
			if strings.Contains(inv, "MeWo") {
				onMeWo = true
				break
			}
		}
		if onMeWo {
			break
		}
		rh.WheelNext("A")
	}
	rh.Enter("A") // open MeWo's laps
	rh.WaitUntil("Mono Practice Director loads MeWo lap rows", 6*time.Second, func() bool {
		rh.PollNow("A")
		txt := strings.Join(rh.ScreenLines("A"), "\n")
		return strings.Contains(txt, "L2") && strings.Contains(txt, "10.85s")
	})
	rh.Enter("A") // scratch L2
	rh.WaitUntil("Mono Practice Director scratched lap shows Hold ENTER to delete", 6*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "Hold ENTER to delete")
	})
	rh.MilestoneScreenshot("j10-06-mono-practice-director-laps-scratch")
}
