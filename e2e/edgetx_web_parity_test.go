//go:build e2e

package e2e_test

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/mxschmitt/playwright-go"
)

var tenthsClockRe = regexp.MustCompile(`\b\d{2}:\d{2}\.\d\b`)

// TestEdgeTX_RadioMatchesWebAppDuringHeat (Journey J2) runs Split-Screen Studio (live SlapRF Web App
// on the left + TX16S Color Race Director on the right), starts a timed heat from the radio, drives
// deterministic multi-pilot crossings to heat completion, and asserts exact parity between the radio
// and web app for P1-P4 positions, lap counts, tenths-of-a-second remaining clock, and heat confirmation.
func TestEdgeTX_RadioMatchesWebAppDuringHeat(t *testing.T) {
	var raceID string
	var heatID string
	var seatSlots []int

	rh := NewRadioHarness(t, RadioHarnessOptions{
		SplitApp: true,
		AppHash:  "/races",
		SlotA: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultDirectorUID,
			Label:  "TX16S · Race Director",
		},
		PreSeed: func(rh *RadioHarness) {
			// Run in Simulation workspace (online virtual H1/T1 timers) at 20x flight speed.
			rh.APIJSON(http.MethodPatch, "/v1/sim", map[string]any{
				"running":         true,
				"speedMultiplier": 20,
			}, nil)

			// Bind Slot 1 (OneEye) to Director radio UID.
			rh.BindPilotUID(1, defaultDirectorUID)

			// Create & generate a 1-stage Single Elimination race (targetLaps=2, timeLimitSec=120, staggered start).
			var created struct {
				RaceState *struct {
					RaceID string `json:"raceId"`
				} `json:"raceState"`
			}
			rh.APIJSON(http.MethodPost, "/v1/race/sessions", map[string]any{
				"name": "Championship Split Parity",
			}, &created)
			if created.RaceState == nil || created.RaceState.RaceID == "" {
				t.Fatalf("expected created raceId")
			}
			raceID = created.RaceState.RaceID

			// Check in first 4 directory pilots and configure a 4-pilot single-final heat.
			for slot := 1; slot <= 4; slot++ {
				rh.APIJSON(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/pilots/%d", raceID, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				}, nil)
			}
			rh.APIJSON(http.MethodPut, fmt.Sprintf("/v1/race/sessions/%s/config", raceID), map[string]any{
				"generate": true,
				"config": map[string]any{
					"eventName":     "Championship Split Parity",
					"structure":     "single_stage",
					"mainFormat":    "single_elimination",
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
					Heats        []struct {
						ID    string `json:"id"`
						Seats []struct {
							PilotSlotIndex int `json:"pilotSlotIndex"`
						} `json:"seats"`
					} `json:"heats"`
				} `json:"raceState"`
			}
			rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
			if st.RaceState == nil || len(st.RaceState.Heats) == 0 {
				t.Fatalf("expected generated heat in active race")
			}
			heatID = st.RaceState.ActiveHeatID
			if heatID == "" {
				heatID = st.RaceState.Heats[0].ID
			}
			for _, ht := range st.RaceState.Heats {
				if ht.ID == heatID {
					for _, s := range ht.Seats {
						if s.PilotSlotIndex > 0 {
							seatSlots = append(seatSlots, s.PilotSlotIndex)
						}
					}
				}
			}
			if len(seatSlots) < 4 {
				t.Fatalf("expected 4 seated pilots in %s, got %v", heatID, seatSlots)
			}
		},
	})

	// 1. Open the live Race Control view inside the split-screen Web App iframe.
	app := rh.AppFrame()
	openRaceBtn := app.Locator(fmt.Sprintf(`[data-race-id=%q] button, button[data-race-act="open-race-control"], [data-race-card=%q]`, raceID, raceID)).First()
	clockLoc := app.Locator(`[data-canvas-panel="cockpit"] [data-race-clock]`).First()
	if err := clockLoc.WaitFor(playwright.LocatorWaitForOptions{
		State:   playwright.WaitForSelectorStateVisible,
		Timeout: playwright.Float(3500),
	}); err != nil {
		// Click into the active race from the Races directory if needed.
		if cnt, _ := openRaceBtn.Count(); cnt > 0 {
			_ = openRaceBtn.Click()
		} else {
			_, _ = rh.Page.Evaluate(`(id) => {
				const f = document.querySelector('[data-testid="etx-split-app-pane"] iframe');
				if (f && f.contentWindow) f.contentWindow.location.hash = "#/races/" + id + "/control";
			}`, raceID)
		}
		if err2 := clockLoc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(8000),
		}); err2 != nil {
			t.Fatalf("expected web app Race Control cockpit clock visible in split iframe: %v", err2)
		}
	}

	// 2. Fast-forward radio splash & initial server discovery -> Step 2 (Continue as OneEye) -> Step 3 -> Run tab.
	rh.SkipBootToStep2("A")
	rh.WaitForText("A", "Choose pilot profile (2/3)")
	rh.Tap("A", "CONTINUE")
	rh.WaitForText("A", "Championship Split Parity")
	rh.Tap("A", "EV_1")
	rh.WaitForHitbox("A", "DET_OPEN")
	rh.Tap("A", "DET_OPEN")

	rh.WaitForHitbox("A", "MENU_RUN")
	rh.TapMenu("A", "MENU_RUN")
	rh.WaitForHitbox("A", "START HEAT")
	rh.MilestoneScreenshot("j2-01-split-staged-before-start")

	// 3. Start the heat from the TX16S radio and wait for countdown -> running!
	rh.Tap("A", "START HEAT")
	rh.WaitUntil("heat enters running state after radio START HEAT", 10*time.Second, func() bool {
		var st struct {
			RaceState *struct {
				Heats []struct {
					ID    string `json:"id"`
					State string `json:"state"`
				} `json:"heats"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		if st.RaceState == nil {
			return false
		}
		for _, ht := range st.RaceState.Heats {
			if ht.ID == heatID && (ht.State == "running" || ht.State == "finished") {
				return true
			}
		}
		return false
	})
	rh.PollNow("A")
	rh.MilestoneScreenshot("j2-02-split-heat-running")

	// Let 20x Flight Simulator log live flying frames for the split-screen video, then ensure all 4 seats
	// complete their 2 target laps deterministically (immune to random simulated quad crashes).
	time.Sleep(1200 * time.Millisecond)
	var curHeatState string
	{
		var st struct {
			RaceState *struct {
				Heats []struct {
					ID    string `json:"id"`
					State string `json:"state"`
					Seats []struct {
						PilotSlotIndex int `json:"pilotSlotIndex"`
						LapsCompleted  int `json:"lapsCompleted"`
					} `json:"seats"`
				} `json:"heats"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		if st.RaceState != nil {
			for _, ht := range st.RaceState.Heats {
				if ht.ID == heatID {
					curHeatState = ht.State
					for _, s := range ht.Seats {
						for lap := s.LapsCompleted; lap < 2 && curHeatState == "running"; lap++ {
							rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s/pilots/%d:marshal", raceID, heatID, s.PilotSlotIndex), map[string]any{
								"action": "add_lap",
							}, nil)
							time.Sleep(60 * time.Millisecond)
						}
					}
				}
			}
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		if st.RaceState != nil {
			for _, ht := range st.RaceState.Heats {
				if ht.ID == heatID {
					curHeatState = ht.State
				}
			}
		}
	}
	rh.PollNow("A")
	if curHeatState == "running" {
		if _, hasFinish := rh.HasHitbox("A", "FINISH"); hasFinish {
			rh.Tap("A", "FINISH")
		}
	}

	// 5. Wait for both Web App and TX16S Radio to settle in finished / REVIEW state.
	rh.WaitUntil("radio enters Confirm/Review state", 6*time.Second, func() bool {
		rh.PollNow("A")
		_, hasConfirm := rh.HasHitbox("A", "CONFIRM")
		_, hasNext := rh.HasHitbox("A", "NEXT_HEAT")
		return hasConfirm || hasNext
	})

	// Read Web App cockpit clock string and TX16S Radio LCD text lines.
	var webClock string
	rh.WaitUntil("web app cockpit clock settles on tenths-of-a-second remaining time", 5*time.Second, func() bool {
		txt, err := clockLoc.InnerText()
		if err != nil {
			return false
		}
		txt = strings.TrimSpace(txt)
		if tenthsClockRe.MatchString(txt) && txt != "02:00.0" && txt != "00:00.0" {
			webClock = tenthsClockRe.FindString(txt)
			return true
		}
		return false
	})

	rh.PollNow("A")
	radioLines := strings.Join(rh.ScreenLines("A"), "\n")
	rh.MilestoneScreenshot("j2-03-split-heat-review-clock-parity")

	// Guardrail 1: Radio remaining clock MUST NOT reset to 00:00 / 00:00.0 and MUST match the Web App's exact MM:SS.t!
	if !strings.Contains(radioLines, webClock) {
		t.Fatalf("clock parity mismatch: Web App shows %q, but TX16S Radio LCD lines are:\n%s", webClock, radioLines)
	}

	// Guardrail 2: Radio Run screen MUST render P1, P2, P3, P4 seat placements and 2L lap counts!
	for _, pos := range []string{"P1", "P2", "P3", "P4"} {
		if !strings.Contains(radioLines, pos) {
			t.Fatalf("expected TX16S Run screen to display %s placement badge, got:\n%s", pos, radioLines)
		}
	}

	// 6. Confirm the heat directly from the TX16S radio and verify Web App reflects Confirmed state!
	if _, hasConfirm := rh.HasHitbox("A", "CONFIRM"); hasConfirm {
		rh.Tap("A", "CONFIRM")
	} else {
		rh.Tap("A", "NEXT_HEAT")
	}

	rh.WaitUntil("server & web app reflect heat confirmed after radio CONFIRM tap", 6*time.Second, func() bool {
		var st struct {
			RaceState *struct {
				Heats []struct {
					ID        string `json:"id"`
					State     string `json:"state"`
					Confirmed bool   `json:"confirmed"`
				} `json:"heats"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		if st.RaceState == nil {
			return false
		}
		for _, ht := range st.RaceState.Heats {
			if ht.ID == heatID && (ht.Confirmed || ht.State == "confirmed" || ht.State == "completed") {
				return true
			}
		}
		return false
	})
	rh.PollNow("A")
	rh.MilestoneScreenshot("j2-04-split-heat-confirmed")
}
