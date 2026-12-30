//go:build e2e

package e2e_test

import (
	"net/http"
	"strings"
	"testing"
	"time"
)

// TestEdgeTX_OnboardingSignInAndResume (Journey J1) verifies the complete cold-start onboarding,
// ELRS UID sync, new pilot creation, session launch, clean reopen without flashing the previous
// screen, fast Resume Session re-entry, sign-out practice checkout, and existing-pilot pairing.
func TestEdgeTX_OnboardingSignInAndResume(t *testing.T) {
	const freshRadioUID = "AB12CD34EF56"
	var pracSessionID string

	rh := NewRadioHarness(t, RadioHarnessOptions{
		SlotA: RadioSlotOptions{
			Form:      "tx16s_color",
			UIDHex:    freshRadioUID,
			Label:     "TX16S · New Pilot",
			FreshBoot: true,
		},
		PreSeed: func(rh *RadioHarness) {
			// Create an unpaired existing pilot "Blaze" + start an active Practice session.
			rh.APIJSON(http.MethodPost, "/v1/pilots", map[string]any{
				"callsign":    "Blaze",
				"channelCode": "R4",
			}, nil)
			var created struct {
				Practice *struct {
					SelectedSessionID string `json:"selectedSessionId"`
				} `json:"practice"`
			}
			rh.APIJSON(http.MethodPost, "/v1/practice/sessions", map[string]any{
				"name": "Friday Open Practice",
			}, &created)
			pracSessionID = "current"
			if created.Practice != nil && created.Practice.SelectedSessionID != "" {
				pracSessionID = created.Practice.SelectedSessionID
			}
			rh.APIJSON(http.MethodPost, "/v1/practice/sessions/"+pracSessionID+":start", map[string]any{
				"preemptOngoing": true,
			}, nil)
		},
	})

	// 1. Cold boot -> skip 1.1s splash -> land in Step 1 Wi-Fi Setup with pre-saved simulated networks.
	rh.SkipSplash("A")
	rh.WaitForText("A", "SlapRF-Field")
	rh.AssertText("A", "SAVED")
	rh.MilestoneScreenshot("j1-01-wifi-scan")

	// Tap pre-saved network SlapRF-Field (joins directly in one tap without requiring a password).
	rh.Tap("A", "SlapRF-Field")

	// Wait for simulated 2.4 GHz association (~1.05s) + joinPhase confirmation ("CONTINUE").
	rh.WaitUntil("Wi-Fi join complete and CONTINUE button visible", 6*time.Second, func() bool {
		rh.AdvanceClock("A", 400*time.Millisecond)
		_, ok := rh.HasHitbox("A", "CONTINUE")
		return ok
	})
	rh.MilestoneScreenshot("j1-02-wifi-connected")
	rh.Tap("A", "CONTINUE")

	// 1b. Initial Server Discovery screen confirms Backpack + 2.4 GHz Wi-Fi + SlapRF Server ONLINE.
	rh.WaitForText("A", "SLAPRF SERVER CONNECTED")
	rh.Tap("A", "CONTINUE")

	// 2. Step 2a-sync: First-Time ELRS Radio UID Sync.
	rh.WaitForText("A", "Sync ELRS Radio (2/3)")
	rh.AssertText("A", "FIRST-TIME RADIO SETUP")
	rh.MilestoneScreenshot("j1-03-elrs-sync-prompt")

	rh.Tap("A", "SYNC_ELRS")
	rh.WaitUntil("ELRS UID synced from simulated internal TX", 6*time.Second, func() bool {
		rh.AdvanceClock("A", 350*time.Millisecond)
		_, ok := rh.HasHitbox("A", "SYNC_CONTINUE")
		return ok
	})
	rh.AssertText("A", "AB:12:CD:34:EF:56")
	rh.MilestoneScreenshot("j1-04-elrs-sync-complete")
	rh.Tap("A", "SYNC_CONTINUE")

	// 3. Step 2b: First-time unbound sign-in -> Create new pilot profile "Nova" -> confirm on Step 2.
	rh.WaitForText("A", "No pilot profile linked yet")
	rh.Tap("A", "CREATE_PROF")
	rh.TypeKeyboard("A", "Nova")
	rh.WaitForText("A", "Choose pilot profile (2/3)")
	rh.AssertText("A", "CONTINUE AS NOVA")
	rh.Tap("A", "CONTINUE")

	// 4. Step 3: Auto-Role Event Picker shows active Practice for newly paired pilot Nova.
	rh.WaitForText("A", "Friday Open Practice")
	rh.AssertText("A", "Signed in as Nova")
	rh.MilestoneScreenshot("j1-05-event-picker-nova")

	rh.Tap("A", "JOIN_EV")
	rh.WaitForHitbox("A", "MENU_MY_LAPS")
	rh.MilestoneScreenshot("j1-06-practice-carousel-menu")

	// Navigate into "My Practice" sub-screen (header shows pilot callsign Nova), then reopen SlapRF.lua to guard against stale-screen flash!
	rh.TapMenu("A", "MENU_MY_LAPS")
	rh.WaitForText("A", "Nova")
	rh.AssertText("A", "LAST LAP")

	reopen := rh.ReopenApp("A")
	if !reopen.Reopened {
		t.Fatalf("expected ReopenApp to reload SlapRF.lua cleanly")
	}
	firstJoined := strings.Join(reopen.FirstFrameLines, " | ")
	if strings.Contains(firstJoined, "PICK CHANNEL") || strings.Contains(firstJoined, "SYNC VTX") {
		t.Fatalf("regression: reopening SlapRF.lua flashed previous sub-screen on frame 1: %s", firstJoined)
	}
	rh.WaitForText("A", "Resuming Session")
	rh.WaitUntil("Fast Re-Entry 4 checks pass and RESUME button activates", 6*time.Second, func() bool {
		rh.PollNow("A")
		_, ok := rh.HasHitbox("A", "RE_RESUME")
		return ok
	})
	rh.MilestoneScreenshot("j1-07-resume-session-ready")
	rh.Tap("A", "RE_RESUME")
	rh.WaitForHitbox("A", "MENU_MY_LAPS")

	// 5. Sign Out from Profile -> verify server automatically checks Nova out of the Practice roster!
	rh.TapMenu("A", "MENU_PROFILE")
	rh.WaitForText("A", "Nova")
	rh.Tap("A", "PROFILE_SIGNOUT")

	rh.WaitForText("A", "Choose pilot profile (2/3)")
	rh.MilestoneScreenshot("j1-08-signed-out-to-step2")

	var st struct {
		Pilots []struct {
			SlotIndex int    `json:"slotIndex"`
			Callsign  string `json:"callsign"`
		} `json:"pilots"`
		Practice *struct {
			Sessions []struct {
				SessionID  string `json:"sessionId"`
				PilotSlots []int  `json:"pilotSlots"`
			} `json:"sessions"`
		} `json:"practice"`
	}
	rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
	novaSlot := 0
	for _, p := range st.Pilots {
		if p.Callsign == "Nova" {
			novaSlot = p.SlotIndex
		}
	}
	if novaSlot == 0 {
		t.Fatalf("expected newly created pilot 'Nova' in server directory")
	}
	if st.Practice != nil {
		for _, ps := range st.Practice.Sessions {
			if ps.SessionID == pracSessionID || pracSessionID == "current" {
				for _, s := range ps.PilotSlots {
					if s == novaSlot {
						t.Fatalf("regression: signing out from Practice kept pilot Nova (slot %d) checked into practice roster %v", novaSlot, ps.PilotSlots)
					}
				}
			}
		}
	}

	// 6. Switch pilot via "NOT ME" -> search "Blaze" in Find Existing Pilot -> pair & join practice.
	rh.Tap("A", "NOT_ME")
	rh.WaitForText("A", "Find existing pilot")
	rh.Tap("A", "FLT")
	rh.TypeKeyboard("A", "Blaze")
	rh.WaitForText("A", "Blaze")
	rh.Tap("A", "C_1")

	// Returning from Sign-In picker confirms "CONTINUE AS BLAZE" -> Step 3 -> Join Practice.
	rh.WaitForText("A", "Blaze")
	if _, ok := rh.HasHitbox("A", "CONTINUE"); ok {
		rh.Tap("A", "CONTINUE")
	}
	rh.WaitForText("A", "Signed in as Blaze")
	rh.Tap("A", "JOIN_EV")
	rh.WaitForHitbox("A", "MENU_MY_LAPS")
	rh.TapMenu("A", "MENU_PROFILE")
	rh.WaitForText("A", "Blaze")
	rh.MilestoneScreenshot("j1-09-paired-as-blaze")
}
