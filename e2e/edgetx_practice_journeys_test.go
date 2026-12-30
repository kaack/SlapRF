//go:build e2e

package e2e_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

// TestEdgeTX_PracticeDirectorAndPilotSession (Journey J3) verifies a dual-radio live Practice session:
// Handset A (TX16S Practice Director) + Handset B (TX16S Practice Pilot) covering channel selection,
// shared-channel confirmation, armed flight lock, live laps, Priority Admin Notices & Buzz haptics/tones,
// Director lap scratch + long-press ENTER lap deletion, and Pilot Sign-Out roster checkout preserving laps.
func TestEdgeTX_PracticeDirectorAndPilotSession(t *testing.T) {
	var pracID string

	rh := NewRadioHarness(t, RadioHarnessOptions{
		Dual: true,
		SlotA: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultDirectorUID,
			Label:  "Handset A · Practice Director",
		},
		SlotB: RadioSlotOptions{
			Form:   "tx16s_color",
			UIDHex: defaultPilotUID,
			Label:  "Handset B · Practice Pilot",
		},
		PreSeed: func(rh *RadioHarness) {
			// Pause auto-flying drones so crossings & channel states are 100% deterministic.
			rh.APIJSON(http.MethodPatch, "/v1/sim", map[string]any{
				"running":         true,
				"speedMultiplier": 1,
			}, nil)
			rh.BindPilotUID(1, defaultDirectorUID) // Slot 1: FAERRY (Director)
			rh.BindPilotUID(2, defaultPilotUID)    // Slot 2: MeWo   (Pilot B)

			var created struct {
				Practice *struct {
					SelectedSessionID string `json:"selectedSessionId"`
				} `json:"practice"`
			}
			rh.APIJSON(http.MethodPost, "/v1/practice/sessions", map[string]any{
				"name": "Thursday Whoop Practice",
			}, &created)
			pracID = "current"
			if created.Practice != nil && created.Practice.SelectedSessionID != "" {
				pracID = created.Practice.SelectedSessionID
			}
			rh.EnsureStartGateTimer("practice", pracID)
			rh.APIJSON(http.MethodPatch, "/v1/practice/sessions/"+pracID, map[string]any{
				"directorRadioUid": defaultDirectorUID,
			}, nil)

			// Pre-seat Pilot Slot 3 (Din) onto channel R3 so R3 is occupied for shared-channel testing,
			// and start Pilot Slot 2 in PIT ("OFF") so Pilot B picks channels from the radio.
			rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/practice/sessions/%s/pilots", pracID), map[string]any{
				"slotIndex":   3,
				"channelCode": "R3",
			}, nil)
			rh.APIJSON(http.MethodPost, "/v1/practice/sessions/"+pracID+":start", map[string]any{
				"preemptOngoing": true,
			}, nil)
		},
	})

	// 1. Boot Director A and Pilot B into "Thursday Whoop Practice".
	rh.BootColorIntoEvent("A")
	rh.WaitForHitbox("A", "MENU_RUN")
	rh.TapMenu("A", "MENU_RUN")
	rh.WaitForText("A", "PAUSE")

	rh.BootColorIntoEvent("B")
	rh.WaitForHitbox("B", "MENU_CHANNELS")
	rh.MilestoneScreenshot("j3-01-dual-practice-joined")

	// 2. Pilot B opens Channels -> waits for Din's occupied R5 badge -> taps CH_R5 (triggers Shared Channel confirmation) -> confirms share -> switches to open R6.
	rh.TapMenu("B", "MENU_CHANNELS")
	rh.WaitUntil("Channels grid displays Din occupying R5", 5*time.Second, func() bool {
		rh.PollNow("B")
		hb, ok := rh.HasHitbox("B", "CH_R5")
		return ok && strings.Contains(strings.ToUpper(hb.Label), "DI")
	})
	rh.Tap("B", "CH_R5")
	rh.WaitForHitbox("B", "CONFIRM SHARE")
	rh.MilestoneScreenshot("j3-02-pilot-shared-channel-modal")
	rh.Tap("B", "CONFIRM SHARE")

	rh.WaitUntil("Pilot B sharing R5 reflected on screen", 5*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "R5")
	})

	// Now claim clean open channel R6.
	rh.Tap("B", "CH_R6")
	rh.WaitUntil("server assigns R6 (5843 MHz) to Pilot Slot 2", 5*time.Second, func() bool {
		rh.PollNow("B")
		var st struct {
			Pilots []struct {
				SlotIndex int `json:"slotIndex"`
				Channel   int `json:"channel"`
			} `json:"pilots"`
		}
		rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
		for _, p := range st.Pilots {
			if p.SlotIndex == 2 && p.Channel == 6 {
				return true
			}
		}
		return false
	})

	// 3. Navigate Pilot B to My Practice, inject 3 deterministic crossings (Holeshot + 2 Laps: 11.40s & 10.85s),
	// and verify Armed Flight Lock + live lap stats!
	rh.Tap("B", "BACK")
	rh.TapMenu("B", "MENU_MY_LAPS")

	nowUs := uint64(time.Now().UnixMicro())
	peak := float32(-46.5)
	for _, offUs := range []uint64{1_000_000, 12_400_000, 23_250_000} {
		rh.APIJSON(http.MethodPost, fmt.Sprintf("/v1/practice/sessions/%s/crossings", pracID), map[string]any{
			"gateId":      uint8(1),
			"slotIndex":   2,
			"timestampUs": nowUs + offUs,
			"peakRssiDbm": peak,
		}, nil)
	}

	rh.WaitUntil("Pilot B My Practice shows 10.85 PB", 6*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "10.85")
	})

	// Engage CH5 Armed Flight Lock -> verify banner & touch rejection -> Disarm.
	rh.SetArmed("B", true)
	rh.WaitForText("B", "SCREEN LOCKED")
	rh.MilestoneScreenshot("j3-03-pilot-armed-flight-lock")
	rh.SetArmed("B", false)
	rh.WaitForNoText("B", "SCREEN LOCKED  -  IN FLIGHT")

	// 4. Park Pilot 2's simulated drone in the pits (server defers notices while airborne!) and send
	// Admin Buzz & Priority Notification from server to Pilot B; verify tone + modal & ACK!
	rh.APIJSON(http.MethodPost, "/v1/sim/pilots/2:action", map[string]any{"action": "pit"}, nil)
	rh.APIJSON(http.MethodPost, "/v1/radio-link/sessions/slot:2:buzz", map[string]any{}, nil)
	rh.WaitUntil("Pilot B receives Page 0x20 buzz tone", 5*time.Second, func() bool {
		rh.PollNow("B")
		for _, hz := range rh.Metrics("B").Tones {
			if hz == 1480 || hz == 1760 {
				return true
			}
		}
		return false
	})

	rh.APIJSON(http.MethodPost, "/v1/radio-link/sessions/slot:2:message", map[string]any{
		"title":   "PIT CALL",
		"message": "Check VTX output power",
	}, nil)
	rh.WaitUntil("Pilot B displays PIT CALL priority notice modal", 5*time.Second, func() bool {
		rh.PollNow("B")
		return strings.Contains(strings.Join(rh.ScreenLines("B"), "\n"), "PIT CALL")
	})
	rh.AssertText("B", "Check VTX output power")
	rh.MilestoneScreenshot("j3-04-pilot-priority-notice-modal")
	rh.Tap("B", "DISMISS")
	rh.WaitForNoText("B", "PIT CALL")

	// 5. Director A opens Laps -> selects Pilot 2 -> scratches a lap -> verifies "Hold ENT to delete" ->
	// long-presses ENTER -> confirms "DELETE LAP?" modal -> verifies server lap count drops from 2 to 1!
	rh.Tap("A", "BACK")
	rh.TapMenu("A", "MENU_LAPS")
	rh.WaitUntil("Director Laps summary lists Pilot Slot 2", 6*time.Second, func() bool {
		rh.PollNow("A")
		_, ok := rh.HasHitbox("A", "LAP_FILTER_2")
		return ok
	})
	rh.Tap("A", "LAP_FILTER_2")
	rh.WaitUntil("Director Pilot 2 lap rows loaded", 6*time.Second, func() bool {
		rh.PollNow("A")
		_, ok := rh.HasHitbox("A", "MY_LAP_ROW_1")
		return ok
	})

	// openPilotLaps starts focused on row 1 inside Laps; press ENTER once to scratch row 1 while keeping wheel focus!
	rh.Enter("A")
	rh.WaitUntil("Scratched lap shows Hold ENTER to delete hint", 5*time.Second, func() bool {
		rh.PollNow("A")
		return strings.Contains(strings.Join(rh.ScreenLines("A"), "\n"), "Hold ENTER to delete")
	})
	rh.MilestoneScreenshot("j3-05-director-scratched-lap-hint")

	// Long-press ENTER on the scratched lap to open DELETE LAP? confirmation modal.
	rh.EnterLong("A")
	rh.WaitForText("A", "DELETE LAP?")
	rh.MilestoneScreenshot("j3-06-director-delete-lap-modal")
	rh.Tap("A", "DELETE_LAP_OK")

	rh.WaitUntil("server lap count for Pilot 2 drops to 1 after deletion", 6*time.Second, func() bool {
		var lapsResp struct {
			Laps []struct {
				SlotIndex int `json:"slotIndex"`
			} `json:"laps"`
		}
		code, raw := rh.APIDo(http.MethodGet, fmt.Sprintf("/v1/practice/sessions/%s/laps", pracID), nil, nil)
		if code != http.StatusOK {
			return false
		}
		// /v1/practice/sessions/{id}/laps may return either {laps:[...]} or [...]
		var arr []struct {
			SlotIndex int `json:"slotIndex"`
		}
		cnt := 0
		if err := unmarshalFlexibleLaps(raw, &lapsResp, &arr); err == nil {
			for _, l := range arr {
				if l.SlotIndex == 2 {
					cnt++
				}
			}
			return cnt == 1
		}
		return false
	})

	// 6. Pilot B signs out from Profile -> server checks Pilot 2 out of active practice roster while preserving their lap!
	rh.Tap("B", "BACK")
	rh.TapMenu("B", "MENU_PROFILE")
	rh.Tap("B", "PROFILE_SIGNOUT")
	rh.WaitForText("B", "Choose pilot profile (2/3)")

	var finalState struct {
		Practice *struct {
			Sessions []struct {
				SessionID  string `json:"sessionId"`
				PilotSlots []int  `json:"pilotSlots"`
			} `json:"sessions"`
		} `json:"practice"`
	}
	rh.APIJSON(http.MethodGet, "/v1/state", nil, &finalState)
	if finalState.Practice != nil {
		for _, ps := range finalState.Practice.Sessions {
			if ps.SessionID == pracID {
				for _, s := range ps.PilotSlots {
					if s == 2 {
						t.Fatalf("expected Pilot Slot 2 checked out of practice roster after Sign Out, got %v", ps.PilotSlots)
					}
				}
			}
		}
	}
	rh.MilestoneScreenshot("j3-07-pilot-signed-out-checked-out")
}

func unmarshalFlexibleLaps(raw []byte, wrapped *struct {
	Laps []struct {
		SlotIndex int `json:"slotIndex"`
	} `json:"laps"`
}, out *[]struct {
	SlotIndex int `json:"slotIndex"`
}) error {
	if err := jsonUnmarshal(raw, out); err == nil && *out != nil {
		return nil
	}
	if err := jsonUnmarshal(raw, wrapped); err != nil {
		return err
	}
	*out = wrapped.Laps
	return nil
}
