//go:build e2e

package e2e_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

// TestEdgeTX_DirectorFliesWithHeatSwitches (Journey J6) verifies a Flying Race Director binding
// physical switch SH (Start / Stop Heat) and Logical Switch L01 (Emergency Stop) in Director Settings,
// switching Menu Style (Carousel <-> List), hot-swapping DIR <-> PILOT roles via ROLE_SWITCH,
// starting/cancelling/restarting a heat with momentary SH on Run, blocking SH while CH5 is ARMED,
// and allowing Logical Switch L01 Emergency Stop from ANY menu tab even while CH5 is ARMED.
func TestEdgeTX_DirectorFliesWithHeatSwitches(t *testing.T) {
	var raceID string
	var heatID string

	rh := NewRadioHarness(t, RadioHarnessOptions{
		SlotA: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultDirectorUID,
			Label:  "TX16S · Flying Director",
		},
		PreSeed: func(rh *RadioHarness) {
			rh.APIJSON(http.MethodPatch, "/v1/sim", map[string]any{
				"running":         true,
				"speedMultiplier": 1,
			}, nil)
			rh.BindPilotUID(1, defaultDirectorUID) // Slot 1 is BOTH Race Director and seated Pilot 1!

			var created struct {
				RaceState *struct {
					RaceID string `json:"raceId"`
				} `json:"raceState"`
			}
			rh.APIJSON(http.MethodPost, "/v1/race/sessions", map[string]any{
				"name": "Flying Director Grand Prix",
			}, &created)
			raceID = created.RaceState.RaceID

			for slot := 1; slot <= 4; slot++ {
				rh.APIJSON(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/pilots/%d", raceID, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				}, nil)
			}
			rh.APIJSON(http.MethodPut, fmt.Sprintf("/v1/race/sessions/%s/config", raceID), map[string]any{
				"generate": true,
				"config": map[string]any{
					"eventName":     "Flying Director Grand Prix",
					"structure":     "single_stage",
					"mainFormat":    "single_elimination",
					"finalsFormat":  "single_final",
					"pilotsPerHeat": 4,
					"targetLaps":    2,
					"timeLimitSec":  120,
					"countdownSec":  4,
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
			heatID = st.RaceState.ActiveHeatID
		},
	})

	rh.BootColorIntoEvent("A")

	// 1. Hot-swap DIR -> PILOT via top-bar ROLE_SWITCH, verify My Race ready up, then swap PILOT -> DIR!
	rh.WaitForHitbox("A", "ROLE_SWITCH")
	rh.Tap("A", "ROLE_SWITCH")
	rh.WaitForHitbox("A", "MENU_MY_RACE")
	rh.TapMenu("A", "MENU_MY_RACE")
	rh.WaitUntil("Flying Director sees UP NOW on My Race in Pilot role", 5*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "UP NOW")
	})
	rh.Tap("A", "READY UP")
	rh.WaitUntil("Flying Director marked READY (STAGED)", 5*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "READY (STAGED)")
	})
	rh.Tap("A", "BACK")
	rh.Tap("A", "ROLE_SWITCH")
	rh.WaitForHitbox("A", "MENU_RUN")

	// 2. Open Director Settings -> bind Start/Stop Heat to SH DN, bind Emergency Stop to L01, and toggle Menu Style!
	rh.TapMenu("A", "MENU_SETTINGS")
	rh.WaitForHitbox("A", "DIR_SW_START")

	rh.Tap("A", "DIR_SW_START")
	rh.WaitForText("A", "FLIP SWITCH")
	rh.SetSwitch("A", "sh", 1024)
	rh.SetSwitch("A", "sh", -1024)
	rh.Enter("A") // commit SH DN
	rh.AssertText("A", "SH")

	rh.Tap("A", "DIR_SW_ESTOP")
	rh.WaitForText("A", "FLIP SWITCH")
	rh.SetLogicalSwitch("A", 1, true)
	rh.SetLogicalSwitch("A", 1, false)
	rh.Enter("A") // commit L01
	rh.AssertText("A", "L01")

	// Toggle Menu Style from CAROUSEL -> LIST and verify 2-column single-screen Main Menu!
	rh.Tap("A", "DIR_SET_STYLE")
	rh.WheelNext("A")
	rh.Enter("A")
	rh.AssertText("A", "LIST")
	rh.MilestoneScreenshot("j6-01-director-settings-switches-bound")

	rh.Tap("A", "BACK")
	// In 2-column LIST mode, all tiles (Track, Pilots, Run, ..., Profile) are visible simultaneously without scrolling!
	rh.WaitForHitbox("A", "MENU_PROFILE")
	rh.WaitForHitbox("A", "MENU_RUN")
	rh.MilestoneScreenshot("j6-02-two-column-list-menu")

	// 3. Enter Run -> flip momentary SH once to start countdown -> flip SH again to cancel countdown -> flip SH again to run heat!
	rh.Tap("A", "MENU_RUN")
	rh.WaitForHitbox("A", "START HEAT")
	rh.PollNow("A") // prime edge detector with SH at -1024

	// Flip SH #1 -> Start Countdown
	rh.AdvanceClock("A", 700*time.Millisecond)
	rh.SetSwitch("A", "sh", 1024)
	rh.SetSwitch("A", "sh", -1024)
	rh.WaitUntil("heat enters countdown after SH flip #1", 5*time.Second, func() bool {
		rh.PollNow("A")
		_, hasCancel := rh.HasHitbox("A", "CANCEL")
		return hasCancel
	})

	// Flip SH #2 during countdown -> Cancel Countdown back to Staged!
	rh.AdvanceClock("A", 750*time.Millisecond)
	rh.SetSwitch("A", "sh", 1024)
	rh.SetSwitch("A", "sh", -1024)
	rh.WaitUntil("countdown cancelled back to START HEAT after SH flip #2", 5*time.Second, func() bool {
		rh.PollNow("A")
		_, hasStart := rh.HasHitbox("A", "START HEAT")
		return hasStart
	})

	// Flip SH #3 -> Start Heat and let countdown reach running!
	rh.AdvanceClock("A", 750*time.Millisecond)
	rh.SetSwitch("A", "sh", 1024)
	rh.SetSwitch("A", "sh", -1024)
	rh.WaitUntil("heat reaches running state after SH flip #3", 10*time.Second, func() bool {
		rh.PollNow("A")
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
			if ht.ID == heatID && ht.State == "running" {
				return true
			}
		}
		return false
	})
	rh.PollNow("A")

	// 4. Safety Guardrail: Arm CH5 (Flying Director is now airborne!) -> flipping SH MUST NOT stop the heat!
	rh.SetArmed("A", true)
	rh.AdvanceClock("A", 800*time.Millisecond)
	rh.SetSwitch("A", "sh", 1024)
	rh.SetSwitch("A", "sh", -1024)
	rh.PollNow("A")

	{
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
			if ht.ID == heatID && ht.State != "running" {
				t.Fatalf("safety regression: Start/Stop switch SH stopped live heat while CH5 was ARMED (state=%q)", ht.State)
			}
		}
	}

	// 5. Emergency Stop Guardrail: Logical Switch L01 MUST trigger Emergency Stop immediately EVEN WHILE CH5 IS ARMED!
	rh.AdvanceClock("A", 800*time.Millisecond)
	rh.SetLogicalSwitch("A", 1, true)
	rh.SetLogicalSwitch("A", 1, false)
	rh.WaitUntil("server enters Emergency Stop after Logical Switch L01 fired while armed", 6*time.Second, func() bool {
		rh.PollNow("A")
		var st struct {
			RaceState *struct {
				EmergencyStopped bool `json:"emergencyStopped"`
			} `json:"raceState"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		return st.RaceState != nil && st.RaceState.EmergencyStopped
	})
	rh.SetArmed("A", false)
	rh.PollNow("A")
	rh.MilestoneScreenshot("j6-03-logical-switch-emergency-stop")
}

// TestEdgeTX_LinkLossAndRecovery (Journey J8) verifies deterministic Backpack Wi-Fi / server link loss
// and recovery across Dual Color radios (Director A + Pilot B): Pilot B loses link mid-heat, displays
// "CONNECTION LOST" after fast-forwarding past the 4.2s offline threshold while the heat progresses on
// the server, then cleanly recovers live post-heat state when link returns without Lua/CRSF errors.
func TestEdgeTX_LinkLossAndRecovery(t *testing.T) {
	var raceID string
	var heatID string
	var seatSlots []int

	rh := NewRadioHarness(t, RadioHarnessOptions{
		Dual: true,
		SlotA: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultDirectorUID,
			Label:  "Handset A · Director",
		},
		SlotB: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultPilotUID,
			Label:  "Handset B · Pilot",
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
				"name": "Link Resilience Cup",
			}, &created)
			raceID = created.RaceState.RaceID

			for slot := 1; slot <= 4; slot++ {
				rh.APIJSON(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/pilots/%d", raceID, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				}, nil)
			}
			rh.APIJSON(http.MethodPut, fmt.Sprintf("/v1/race/sessions/%s/config", raceID), map[string]any{
				"generate": true,
				"config": map[string]any{
					"eventName":     "Link Resilience Cup",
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

	rh.BootColorIntoEvent("A")
	rh.TapMenu("A", "MENU_RUN")
	rh.WaitForHitbox("A", "START HEAT")

	rh.BootColorIntoEvent("B")
	rh.TapMenu("B", "MENU_MY_RACE")
	rh.WaitUntil("Pilot B sees UP NOW before link drop", 5*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "UP NOW")
	})

	// 1. Drop Wi-Fi / server link on Pilot B and fast-forward virtual clock past the 4.2s offline threshold!
	rh.SetLinkOffline("B", true)
	rh.AdvanceClock("B", 5*time.Second)
	rh.WaitForText("B", "CONNECTION LOST")
	rh.MilestoneScreenshot("j8-01-pilot-connection-lost-overlay")

	// 2. While Pilot B is offline, Director A starts, scores, finishes, and confirms the heat!
	rh.Tap("A", "START HEAT")
	rh.WaitUntil("heat running on server while Pilot B is offline", 10*time.Second, func() bool {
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
	for _, slot := range seatSlots {
		for l := 0; l < 2; l++ {
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/%s/pilots/%d:marshal", raceID, heatID, slot), map[string]any{
				"action": "add_lap",
			}, nil)
		}
	}
	rh.PollNow("A")
	if _, hasFin := rh.HasHitbox("A", "FINISH"); hasFin {
		rh.Tap("A", "FINISH")
	}

	// Brief link drop & recovery on Director A right before Confirm!
	rh.SetLinkOffline("A", true)
	rh.AdvanceClock("A", 5*time.Second)
	rh.WaitForText("A", "CONNECTION LOST")
	rh.SetLinkOffline("A", false)
	rh.WaitUntil("Director A recovers from offline overlay and offers CONFIRM", 6*time.Second, func() bool {
		rh.PollNow("A")
		_, c1 := rh.HasHitbox("A", "CONFIRM")
		_, c2 := rh.HasHitbox("A", "NEXT_HEAT")
		return c1 || c2
	})
	rh.AssertNoText("A", "CONNECTION LOST")

	// 3. Restore link on Pilot B while heat is in REVIEW -> verify CONNECTION LOST disappears and IN REVIEW renders cleanly!
	rh.SetLinkOffline("B", false)
	rh.WaitUntil("Pilot B recovers live IN REVIEW state after link restored", 6*time.Second, func() bool {
		rh.PollNow("B")
		txt := strings.Join(rh.ScreenLines("B"), "\n")
		return !strings.Contains(txt, "CONNECTION LOST") && strings.Contains(txt, "IN REVIEW")
	})
	rh.MilestoneScreenshot("j8-02-both-radios-recovered-live-state")

	// Director A confirms heat -> Director A shows CONFIRMED/COMPLETED and Pilot B syncs final rank & PB without link errors.
	if _, c1 := rh.HasHitbox("A", "CONFIRM"); c1 {
		rh.Tap("A", "CONFIRM")
	} else {
		rh.Tap("A", "NEXT_HEAT")
	}
	rh.WaitUntil("Director A shows CONFIRMED and Pilot B syncs final standings after confirmation", 6*time.Second, func() bool {
		rh.PollNow("A")
		rh.PollNow("B")
		txtA := strings.Join(rh.ScreenLines("A"), "\n")
		txtB := strings.Join(rh.ScreenLines("B"), "\n")
		return strings.Contains(txtA, "CONFIRMED") &&
			!strings.Contains(txtB, "CONNECTION LOST") &&
			!strings.Contains(txtB, "IN REVIEW") &&
			strings.Contains(txtB, "/4")
	})
}
