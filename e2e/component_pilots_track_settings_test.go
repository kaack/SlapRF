//go:build e2e

package e2e_test

import (
	"testing"
	"time"
)

func TestComponent_PilotSlotsEditorSearchDuplicateGuardAndRemove(t *testing.T) {
	h := NewHarness(t)
	h.BootClean("#/pilots")

	searchInput := h.Page.Locator(`input[data-pilot-dir-search]`).First()
	addBtn := h.Page.Locator(`button[data-action="add-pilot"]`).First()
	h.MustBeVisible(searchInput, "Pilots directory search/add input")

	// Verify secondary import/export buttons sit at the bottom-left below .pilot-dir-box-shell on Desktop, matching Mobile.
	bottomFooter := h.Page.Locator(`[data-pilot-mobile-io-slot]`).First()
	h.MustBeVisible(bottomFooter, "Pilots bottom-left secondary action row on Desktop")
	h.MustContainText(bottomFooter, "Import from MultiGP")
	h.MustContainText(bottomFooter, "Import from CSV")
	h.MustContainText(bottomFooter, "Export as CSV")
	layoutOK, err := h.Page.Evaluate(`() => {
		const box = document.querySelector(".pilot-dir-box-shell")?.getBoundingClientRect();
		const foot = document.querySelector("[data-pilot-mobile-io-slot]")?.getBoundingClientRect();
		const topIo = document.querySelector("[data-pilot-io-slot]");
		return Boolean(box && foot && !topIo && foot.top >= box.bottom - 1 && Math.abs(foot.left - box.left) <= 4);
	}`)
	if err != nil || layoutOK != true {
		t.Fatalf("expected [data-pilot-mobile-io-slot] to render below .pilot-dir-box-shell on bottom-left without top-right io buttons: err=%v layoutOK=%v", err, layoutOK)
	}

	// 1. Typing an existing callsign ("FAERRY") filters down to 1 row AND disables Add button!
	if err := searchInput.Fill("FAERRY"); err != nil {
		t.Fatalf("fill FAERRY: %v", err)
	}
	h.WaitUntil("filtered to 1 pilot and Add button disabled", 5*time.Second, func() (bool, error) {
		cnt, err1 := h.Page.Locator(`form[data-pilot]`).Count()
		dis, err2 := addBtn.IsDisabled()
		return err1 == nil && err2 == nil && cnt == 1 && dis, nil
	})
	h.MilestoneScreenshot("pilot-slots-duplicate-guard")

	// 2. Typing a brand-new callsign ("NightHawk") enables Add button -> click Add -> 11 pilots total (NightHawk is on page 2).
	if err := searchInput.Fill("NightHawk"); err != nil {
		t.Fatalf("fill NightHawk: %v", err)
	}
	h.WaitUntil("Add button enabled for unique callsign", 5*time.Second, func() (bool, error) {
		dis, err := addBtn.IsDisabled()
		return err == nil && !dis, nil
	})
	if err := addBtn.Click(); err != nil {
		t.Fatalf("click Add pilot: %v", err)
	}
	h.WaitUntil("11 pilots after adding NightHawk", 5*time.Second, func() (bool, error) {
		st := h.APIState()
		return len(st.Pilots) == 11 && st.Pilots[10].Callsign == "NightHawk", nil
	})
	// Verify via live API (`GET /v1/state`) that NightHawk was persisted on slot 11.
	stAdded := h.APIState()
	if len(stAdded.Pilots) != 11 || stAdded.Pilots[10].Callsign != "NightHawk" {
		t.Fatalf("expected /v1/state to report 11 pilots with NightHawk on slot 11, got len=%d", len(stAdded.Pilots))
	}

	// 3. Navigate to page 2 (or filter by NightHawk) and remove newly added pilot slot 11 via [data-remove-pilot="11"].
	nextPageBtn := h.Page.Locator(`button[data-page="next"]`).First()
	if cnt, _ := nextPageBtn.Count(); cnt > 0 {
		_ = nextPageBtn.Click()
	}
	remBtn := h.Page.Locator(`button[data-remove-pilot="11"]`).First()
	h.MustBeVisible(remBtn, "Remove NightHawk button")
	if err := remBtn.Click(); err != nil {
		t.Fatalf("click remove-pilot 11: %v", err)
	}
	h.WaitUntil("back to 10 pilots after removing slot 11", 5*time.Second, func() (bool, error) {
		return len(h.APIState().Pilots) == 10, nil
	})
	if got := len(h.APIState().Pilots); got != 10 {
		t.Fatalf("expected /v1/state pilot count=10 after UI removal, got %d", got)
	}
	h.MilestoneScreenshot("pilot-slots-removed")
}

func TestComponent_PilotSlotsEditorHardwareModeColumns(t *testing.T) {
	// 1. Default SlapRF mode renders Pilot, Phonetic name, and Default channel columns (thresholds hidden).
	h := NewHarness(t)
	h.BootClean("#/pilots")

	headRow := h.Page.Locator(`.slot-head`).First()
	h.MustContainText(headRow, "Pilot")
	h.MustContainText(headRow, "Phonetic name")
	h.MustContainText(headRow, "Default channel")
	h.MilestoneScreenshot("pilot-slots-slaprf-columns")

	// 2. Pre-seeded LapRF mode renders the same clean directory columns without threshold inputs.
	h.BootWithSnapshot(SnapshotLapRFModeSeeded, "#/pilots", nil)
	headRowLapRF := h.Page.Locator(`.slot-head`).First()
	h.MustContainText(headRowLapRF, "Pilot")
	h.MustContainText(headRowLapRF, "Default channel")
	stLapRF := h.APIState()
	if string(stLapRF.TimingHardwareMode) != "laprf" {
		t.Fatalf("expected /v1/state mode=laprf, got mode=%s", stLapRF.TimingHardwareMode)
	}
	h.MilestoneScreenshot("pilot-slots-laprf-columns")
}

func TestComponent_TrackEditorMakeStartFlagCycle(t *testing.T) {
	h := NewHarness(t)
	h.BootClean("#/practice/open-practice/track")

	// Initially 4 gates on the course line; click [data-make-start] on the 2nd gate node.
	items := h.Page.Locator(`.gate-line-item[data-gate]`)
	h.WaitUntil("4 gate nodes on course line", 5*time.Second, func() (bool, error) {
		cnt, err := items.Count()
		return err == nil && cnt == 4, nil
	})

	secondGate := items.Nth(1)
	secondGateID, err := secondGate.GetAttribute("data-gate")
	if err != nil || secondGateID == "" {
		t.Fatalf("read 2nd gate data-gate: %v", err)
	}

	makeStartBtn := secondGate.Locator(`[data-make-start]`).First()
	h.MustBeVisible(makeStartBtn, "2nd gate checkered flag make-start button")
	if err := makeStartBtn.Click(); err != nil {
		t.Fatalf("click make-start on gate %s: %v", secondGateID, err)
	}

	// Clicking [data-make-start] sets role=START_FINISH on the clicked gate in place (.is-start moves to secondGate)!
	h.WaitUntil("clicked gate becomes the active start/finish timer on track line", 5*time.Second, func() (bool, error) {
		pressed, gErr := makeStartBtn.GetAttribute("aria-pressed")
		firstCls, fErr := items.First().GetAttribute("class")
		return gErr == nil && fErr == nil && pressed == "true" && !containsStr(firstCls, "is-start"), nil
	})
	stTrack := h.APIState()
	if len(stTrack.Gates) != 4 || string(stTrack.Gates[1].Role) != "START_FINISH" {
		t.Fatalf("expected /v1/state Gates[1].Role=START_FINISH, got %+v", stTrack.Gates)
	}
	h.MilestoneScreenshot("track-editor-cycled-start-gate")
}

func TestComponent_TrackEditorDragGateOffToUnassignedAndBack(t *testing.T) {
	h := NewHarness(t)
	h.BootClean("#/practice/open-practice/track")

	items := h.Page.Locator(`.gate-line-item[data-gate]`)
	h.WaitUntil("4 gate nodes on course line", 5*time.Second, func() (bool, error) {
		cnt, err := items.Count()
		return err == nil && cnt == 4, nil
	})
	trackCard := h.Page.Locator(`[data-slot="track"]`).First()
	h.MustBeVisible(trackCard, "TrackEditor card")

	// Drag the last gate circle down onto [data-unassigned-tray] to unassign it from the track.
	lastCircle := items.Nth(3).Locator(`.gate-node-circle`).First()
	tray := h.Page.Locator(`[data-unassigned-tray]`).First()
	h.MustBeVisible(lastCircle, "4th gate circle")
	h.MustBeVisible(tray, "Unassigned Timers tray")
	_, _ = h.Page.Evaluate(`() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`)
	initialTrackBox, err := trackCard.BoundingBox()
	if err != nil || initialTrackBox == nil {
		t.Fatalf("BoundingBox initialTrackBox: %v", err)
	}

	cBox, err := lastCircle.BoundingBox()
	if err != nil || cBox == nil {
		t.Fatalf("BoundingBox lastCircle: %v", err)
	}
	tBox, err := tray.BoundingBox()
	if err != nil || tBox == nil {
		t.Fatalf("BoundingBox tray: %v", err)
	}

	startX := cBox.X + cBox.Width/2
	startY := cBox.Y + cBox.Height/2
	endX := tBox.X + tBox.Width/2
	endY := tBox.Y + tBox.Height/2

	if err := h.Page.Mouse().Move(startX, startY); err != nil {
		t.Fatalf("mouse move start: %v", err)
	}
	if err := h.Page.Mouse().Down(); err != nil {
		t.Fatalf("mouse down: %v", err)
	}
	if err := h.Page.Mouse().Move(endX, endY); err != nil {
		t.Fatalf("mouse move tray: %v", err)
	}
	// Nudge once inside tray so >5px threshold & insideTray check fire deterministically.
	_ = h.Page.Mouse().Move(endX+8, endY+4)
	if err := h.Page.Mouse().Up(); err != nil {
		t.Fatalf("mouse up: %v", err)
	}

	h.WaitUntil("course reduced to 3 gate nodes after unassign drop", 5*time.Second, func() (bool, error) {
		cnt, gErr := items.Count()
		return gErr == nil && cnt == 3, nil
	})
	if got := len(h.APIState().Gates); got != 3 {
		t.Fatalf("expected /v1/state to report 3 gates after unassign drop, got %d", got)
	}
	unassignedTrackBox, err := trackCard.BoundingBox()
	if err != nil || unassignedTrackBox == nil {
		t.Fatalf("BoundingBox unassignedTrackBox: %v", err)
	}
	if diff := initialTrackBox.Height - unassignedTrackBox.Height; diff > 1 || diff < -1 {
		t.Fatalf("expected TrackEditor card height to stay constant after unassigning gate (%.1f vs %.1f)", initialTrackBox.Height, unassignedTrackBox.Height)
	}
	h.MilestoneScreenshot("track-editor-unassigned-gate")

	// Drag an unassigned spoke token back up onto the course line -> back to 4 gate nodes!
	spokeToken := tray.Locator(`.unassigned-timer-token[data-timer-id]:not([data-timer-id="1"])`).First()
	h.MustBeVisible(spokeToken, "Unassigned spoke timer token in tray")
	tokBox, err := spokeToken.BoundingBox()
	if err != nil || tokBox == nil {
		t.Fatalf("BoundingBox spokeToken: %v", err)
	}
	lineEl := h.Page.Locator(`.gate-track-line, .gate-line-item[data-gate]`).First()
	lBox, err := lineEl.BoundingBox()
	if err != nil || lBox == nil {
		t.Fatalf("BoundingBox track line: %v", err)
	}

	_ = h.Page.Mouse().Move(tokBox.X+tokBox.Width/2, tokBox.Y+tokBox.Height/2)
	_ = h.Page.Mouse().Down()
	_ = h.Page.Mouse().Move(lBox.X+lBox.Width/2, lBox.Y+24)
	_ = h.Page.Mouse().Move(lBox.X+lBox.Width/2+6, lBox.Y+24)
	_ = h.Page.Mouse().Up()

	h.WaitUntil("course restored to 4 gate nodes after dragging token onto line", 5*time.Second, func() (bool, error) {
		cnt, gErr := items.Count()
		return gErr == nil && cnt == 4, nil
	})
	h.MilestoneScreenshot("track-editor-reassigned-gate")
}

func TestComponent_TrackEditorMobileOverflowSideScrollAndCues(t *testing.T) {
	h := NewHarness(t)
	h.BootClean("#/practice/open-practice/track")
	if err := h.Page.SetViewportSize(390, 844); err != nil {
		t.Fatalf("resize to 390x844: %v", err)
	}

	// Add the 3 remaining timers (H1=1, T5=6, T6=7 -> total 7 timers on the track) so the track overflows horizontally on a 390px phone.
	sessionID := h.APIState().PracticeState.ActiveSessionID
	for _, tid := range []int{1, 6, 7} {
		h.APIPost("/v1/practice/sessions/"+sessionID+"/track/gates", map[string]any{
			"assignedTimerId": tid,
		}, nil)
	}

	items := h.Page.Locator(`.practice-mobile-track-wrap [data-track-line] > .gate-line-item[data-gate]`)
	h.WaitUntil("7 gate nodes rendered on mobile track line", 5*time.Second, func() (bool, error) {
		cnt, err := items.Count()
		return err == nil && cnt == 7, nil
	})

	h.WaitUntil("mobile Track card stays strictly within 390px viewport while track scroll overflows with right chevron cue and hidden scrollbar", 4*time.Second, func() (bool, error) {
		ok, evalErr := h.Page.Evaluate(`() => {
			const card = document.querySelector(".practice-mobile-track-wrap [data-slot='track']");
			const scrollEl = document.querySelector(".practice-mobile-track-wrap .gate-track-scroll");
			const leftCue = document.querySelector(".practice-mobile-track-wrap button[data-track-scroll='-1']");
			const rightCue = document.querySelector(".practice-mobile-track-wrap button[data-track-scroll='1']");
			if (!card || !scrollEl || !leftCue || !rightCue) return false;
			const cr = card.getBoundingClientRect();
			const cs = getComputedStyle(scrollEl);
			return (
				cr.left >= 10 &&
				cr.right <= 390.5 &&
				cr.width <= 366 &&
				scrollEl.scrollWidth > scrollEl.clientWidth + 40 &&
				cs.scrollbarWidth === "none" &&
				leftCue.hidden === true &&
				rightCue.hidden === false
			);
		}`)
		return evalErr == nil && ok == true, evalErr
	})

	rightCue := h.Page.Locator(`.practice-mobile-track-wrap button[data-track-scroll="1"]`).First()
	h.MustBeVisible(rightCue, "Right chevron scroll cue on overflowing mobile track")
	if err := rightCue.Click(); err != nil {
		t.Fatalf("click right track scroll cue: %v", err)
	}

	h.WaitUntil("scrolling right reveals left chevron cue and advances scrollLeft", 4*time.Second, func() (bool, error) {
		ok, evalErr := h.Page.Evaluate(`() => {
			const scrollEl = document.querySelector(".practice-mobile-track-wrap .gate-track-scroll");
			const leftCue = document.querySelector(".practice-mobile-track-wrap button[data-track-scroll='-1']");
			return Boolean(scrollEl && leftCue && scrollEl.scrollLeft > 40 && leftCue.hidden === false);
		}`)
		return evalErr == nil && ok == true, evalErr
	})
	h.MilestoneScreenshot("track-editor-mobile-side-scroll")
}

func TestComponent_TimingRulesEditorGlobalEditInlineResetAndPerGateOverride(t *testing.T) {
	h := NewHarness(t)
	h.BootWithSnapshot(SnapshotPracticePopulated, "#/practice/evening-lap-lab/track", nil)

	if cnt, err := h.Page.Locator(`[data-count]`).Count(); err != nil || cnt != 0 {
		t.Fatalf("expected [data-count] session filter counters to be omitted, got count=%d err=%v", cnt, err)
	}
	rulesCard := h.Page.Locator(`[data-slot="rules"]`).First()
	h.MustBeVisible(rulesCard, "TimingRulesEditor card")
	allRulesBox, err := rulesCard.BoundingBox()
	if err != nil || allRulesBox == nil {
		t.Fatalf("BoundingBox rulesCard (All timers): %v", err)
	}

	// 1. Global edit on minLapSec -> inline [data-reset-global="minLapSec"] appears -> click to reset.
	minLapInput := h.Page.Locator(`form.rules input[name="minLapSec"]`).First()
	h.MustBeVisible(minLapInput, "Global minLapSec input")
	if err := minLapInput.Fill("8.5"); err != nil {
		t.Fatalf("fill minLapSec=8.5: %v", err)
	}
	if err := minLapInput.Press("Enter"); err != nil {
		t.Fatalf("press Enter on minLapSec: %v", err)
	}

	resetGlobalBtn := h.Page.Locator(`button[data-reset-global="minLapSec"]`).First()
	h.MustBeVisible(resetGlobalBtn, "Inline reset button for modified global minLapSec")
	h.MilestoneScreenshot("timing-rules-global-modified")

	if err := resetGlobalBtn.Click(); err != nil {
		t.Fatalf("click data-reset-global=minLapSec: %v", err)
	}
	h.WaitUntil("minLapSec reset back to default 5", 5*time.Second, func() (bool, error) {
		val, err := minLapInput.InputValue()
		return err == nil && (val == "5" || val == "5.0"), nil
	})

	// 2. Switch scope to Gate 2 and toggle per-gate override on minCrossingSec.
	gate2ScopeBtn := h.Page.Locator(`button[data-scope="2"]`).First()
	h.MustBeVisible(gate2ScopeBtn, "Gate 2 scope tab in TimingRulesEditor")
	if err := gate2ScopeBtn.Click(); err != nil {
		t.Fatalf("click Gate 2 scope: %v", err)
	}
	gate2RulesBox, err := rulesCard.BoundingBox()
	if err != nil || gate2RulesBox == nil {
		t.Fatalf("BoundingBox rulesCard (Gate 2): %v", err)
	}
	if diff := allRulesBox.Height - gate2RulesBox.Height; diff > 1 || diff < -1 {
		t.Fatalf("expected TimingRulesEditor card height to stay constant between All timers (%.1f) and Gate 2 (%.1f)", allRulesBox.Height, gate2RulesBox.Height)
	}

	overrideToggle := h.Page.Locator(`button[data-override-toggle="minCrossingSec"]`).First()
	h.MustBeVisible(overrideToggle, "Gate 2 minCrossingSec override toggle")
	if err := overrideToggle.Click(); err != nil {
		t.Fatalf("click minCrossingSec override toggle: %v", err)
	}

	crossInput := h.Page.Locator(`form.rules input[name="minCrossingSec"]`).First()
	h.WaitUntil("minCrossingSec input enabled for Gate 2 override", 5*time.Second, func() (bool, error) {
		dis, err := crossInput.IsDisabled()
		return err == nil && !dis, nil
	})
	if err := crossInput.Fill("0.25"); err != nil {
		t.Fatalf("fill minCrossingSec=0.25: %v", err)
	}
	if err := crossInput.Press("Enter"); err != nil {
		t.Fatalf("press Enter on minCrossingSec: %v", err)
	}
	h.WaitUntil("/v1/state Gate 2 rule override minCrossingSec=0.25 saved", 5*time.Second, func() (bool, error) {
		for _, g := range h.APIState().Gates {
			if g.GateID == 2 && g.RuleOverrides.MinCrossingSec != nil && *g.RuleOverrides.MinCrossingSec == 0.25 {
				return true, nil
			}
		}
		return false, nil
	})
	if r := h.APIRules(); r.MinLapSec != 5.0 {
		t.Fatalf("expected scoped practice /track/rules MinLapSec=5.0 after reset, got %v", r.MinLapSec)
	}

	// 3. Verify single-column wide panels, "Applies to" omitted, and timer boxes match Signals desktop style + mobile drawer.
	desktopScopeOK, err := h.Page.Evaluate(`() => {
		const intro = document.querySelector(".scoped-track-workspace .settings-intro");
		const trackCard = document.querySelector(".scoped-track-workspace [data-slot='track']");
		const scope = document.querySelector(".rules-scope");
		const allBtn = document.querySelector(".rules-scope-grid button[data-scope='all']");
		const g2Btn = document.querySelector(".rules-scope-grid button[data-scope='2']");
		if (intro || !trackCard || !scope || !allBtn || !g2Btn) return false;
		if ((scope.textContent || "").includes("Applies to")) return false;
		const cs = getComputedStyle(allBtn);
		const rTrack = trackCard.getBoundingClientRect();
		const rAll = allBtn.getBoundingClientRect();
		const rG2 = g2Btn.getBoundingClientRect();
		return rTrack.width >= 850 && cs.fontSize === "13px" && Math.round(rAll.height) === 36 && rAll.width >= 198 && Math.abs(rAll.width - rG2.width) <= 2;
	}`)
	if err != nil || desktopScopeOK != true {
		t.Fatalf("expected single-column desktop TimingRulesEditor scope boxes to match Signals style without 'Applies to': err=%v ok=%v", err, desktopScopeOK)
	}

	if err := h.Page.SetViewportSize(390, 844); err != nil {
		t.Fatalf("resize to 390x844: %v", err)
	}
	h.WaitUntil("narrow mobile stacks overflowing timer boxes vertically on non-scrollable Track tab", 3*time.Second, func() (bool, error) {
		ok, evalErr := h.Page.Evaluate(`() => {
			const wrap = document.querySelector(".practice-mobile-track-wrap");
			const grid = document.querySelector(".rules-scope-grid");
			const btns = Array.from(document.querySelectorAll(".rules-scope-grid > button.channel"));
			if (!wrap || !grid || btns.length < 3) return false;
			if (getComputedStyle(wrap).overflowY !== "hidden") return false;
			const r0 = btns[0].getBoundingClientRect();
			const r1 = btns[1].getBoundingClientRect();
			return grid.classList.contains("is-mobile-stacked") && r1.top >= r0.bottom - 1 && Math.abs(r0.width - r1.width) <= 2;
		}`)
		return evalErr == nil && ok == true, evalErr
	})

	// Tapping a timer box on mobile slides up the Fine-tune drawer; tapping close handle dismisses it.
	if err := gate2ScopeBtn.Click(); err != nil {
		t.Fatalf("click Gate 2 scope on mobile: %v", err)
	}
	mobileDrawer := h.Page.Locator(`.scope-tune-drawer.is-track-rules-drawer`).First()
	h.MustBeVisible(mobileDrawer, "Mobile Track Fine-tune drawer")
	h.MustContainText(mobileDrawer, "Fine-tune")
	closeHandle := mobileDrawer.Locator(`button[data-tune-act="close"]`).First()
	if err := closeHandle.Click(); err != nil {
		t.Fatalf("click close handle on mobile Track Fine-tune drawer: %v", err)
	}
	h.WaitUntil("mobile Track Fine-tune drawer closes", 3*time.Second, func() (bool, error) {
		closed, evalErr := h.Page.Evaluate(`() => {
			const d = document.querySelector(".scope-tune-drawer.is-track-rules-drawer");
			return Boolean(d && d.classList.contains("is-mobile-closed"));
		}`)
		return evalErr == nil && closed == true, evalErr
	})

	if err := h.Page.SetViewportSize(820, 844); err != nil {
		t.Fatalf("resize to 820x844: %v", err)
	}
	h.WaitUntil("all mobile viewports stack each timer box on its own full-width row", 3*time.Second, func() (bool, error) {
		ok, evalErr := h.Page.Evaluate(`() => {
			const grid = document.querySelector(".rules-scope-grid");
			const btns = Array.from(document.querySelectorAll(".rules-scope-grid > button.channel"));
			if (!grid || btns.length < 3) return false;
			const r0 = btns[0].getBoundingClientRect();
			const r1 = btns[1].getBoundingClientRect();
			return grid.classList.contains("is-mobile-stacked") && r1.top >= r0.bottom - 1 && Math.abs(r0.width - r1.width) <= 2;
		}`)
		return evalErr == nil && ok == true, evalErr
	})
	h.MilestoneScreenshot("timing-rules-gate2-override")
}

func TestComponent_AnnouncerSettingsControlsSlidersAndReset(t *testing.T) {
	h := NewHarness(t)
	h.BootClean("#/setup/announcer")

	annHost := h.Page.Locator(`[data-slot="announcer"]`).First()
	h.MustBeVisible(annHost, "AnnouncerSettings card")

	// 1. When Voice announcer is OFF by default, all 5 announcer sub-cards are hidden.
	enabledSwitch := annHost.Locator(`label.switch:has(input[name="enabled"])`).First()
	h.MustBeVisible(enabledSwitch, "Voice announcer master switch")
	if cnt, err := annHost.Locator(`[data-announcer-subcard]`).Count(); err != nil || cnt != 0 {
		t.Fatalf("expected 0 announcer sub-cards when Voice announcer is off, got %d (err=%v)", cnt, err)
	}

	// 2. Enable Voice announcer -> 5 sub-cards appear, and Text to speech is collapsed by default on desktop too.
	if err := enabledSwitch.Click(); err != nil {
		t.Fatalf("enable Voice announcer: %v", err)
	}
	h.WaitUntil("5 announcer sub-cards visible when enabled", 5*time.Second, func() (bool, error) {
		cnt, err := annHost.Locator(`[data-announcer-subcard]`).Count()
		return err == nil && cnt == 5, nil
	})

	lapCalloutsSwitch := annHost.Locator(`label.switch:has(input[name="raceLapCallouts"])`).First()
	lapCalloutsChk := annHost.Locator(`input[name="raceLapCallouts"]`).First()
	h.MustBeVisible(lapCalloutsSwitch, "Race lap callouts switch")
	wasChecked, _ := lapCalloutsChk.IsChecked()
	if err := lapCalloutsSwitch.Click(); err != nil {
		t.Fatalf("toggle raceLapCallouts: %v", err)
	}
	h.WaitUntil("raceLapCallouts toggled", 5*time.Second, func() (bool, error) {
		nowChecked, err := lapCalloutsChk.IsChecked()
		return err == nil && nowChecked != wasChecked, nil
	})

	ttsBody := annHost.Locator(`[data-tts-mobile-card] .mobile-card-body`).First()
	ttsChevron := annHost.Locator(`button[data-action="toggle-tts-mobile"]`).First()
	h.MustBeHidden(ttsBody, "Text to speech body collapsed by default on desktop")
	if err := ttsChevron.Click(); err != nil {
		t.Fatalf("expand Text to speech card: %v", err)
	}
	h.MustBeVisible(ttsBody, "Text to speech body expanded after chevron click")

	// Customize TTS speed slider and sample testPhrase, then click Restore defaults in TTS card.
	if _, err := h.Page.Evaluate(`() => {
		const r = document.querySelector('[data-slot="announcer"] input[name="rate"]');
		if (r) {
			r.value = "1.35";
			r.dispatchEvent(new Event("input", { bubbles: true }));
			r.dispatchEvent(new Event("change", { bubbles: true }));
		}
	}`); err != nil {
		t.Fatalf("set rate=1.35: %v", err)
	}
	h.MustContainText(annHost.Locator(`[data-out="rate"]`).First(), "1.35")

	phraseInput := annHost.Locator(`input[name="testPhrase"]`).First()
	if err := phraseInput.Fill("Maverick lap one thirteen point four"); err != nil {
		t.Fatalf("fill testPhrase: %v", err)
	}
	if err := phraseInput.Press("Enter"); err != nil {
		t.Fatalf("press Enter on testPhrase: %v", err)
	}
	h.MilestoneScreenshot("announcer-settings-customized")

	// Reset speed and custom phrase via inline per-field reset buttons and verify defaults restore cleanly.
	resetRateBtn := annHost.Locator(`button[data-action="reset-rate"]`).First()
	h.MustBeVisible(resetRateBtn, "Announcer Speed inline reset button")
	if err := resetRateBtn.Click(); err != nil {
		t.Fatalf("click reset-rate: %v", err)
	}
	h.MustContainText(annHost.Locator(`[data-out="rate"]`).First(), "1.00")

	resetPhraseBtn := annHost.Locator(`button[data-action="reset-phrase"]`).First()
	h.MustBeVisible(resetPhraseBtn, "Announcer Phrase inline reset button")
	if err := resetPhraseBtn.Click(); err != nil {
		t.Fatalf("click reset-phrase: %v", err)
	}
	h.WaitUntil("custom testPhrase inline reset button cleared", 5*time.Second, func() (bool, error) {
		cnt, err := annHost.Locator(`button[data-action="reset-phrase"]`).Count()
		return err == nil && cnt == 0, nil
	})

	// Turning Voice announcer off hides all sub-cards again.
	if err := enabledSwitch.Click(); err != nil {
		t.Fatalf("disable Voice announcer: %v", err)
	}
	h.WaitUntil("announcer sub-cards hidden when disabled", 5*time.Second, func() (bool, error) {
		cnt, err := annHost.Locator(`[data-announcer-subcard]`).Count()
		return err == nil && cnt == 0, nil
	})
}

func TestComponent_DataSourceCardExportBackupAndWipeModal(t *testing.T) {
	h := NewHarness(t)
	h.BootWithSnapshot(SnapshotPracticePopulated, "#/setup/persistence", nil)

	exportBtn := h.Page.Locator(`button[data-action="export-data"]`).First()
	wipeBtn := h.Page.Locator(`button[data-action="wipe-data"]`).First()
	h.MustBeVisible(exportBtn, "Export backup button")
	h.MustBeVisible(wipeBtn, "Wipe application data button")

	// 1. Click Export backup and intercept the browser download!
	dl, err := h.Page.ExpectDownload(func() error {
		return exportBtn.Click()
	})
	if err != nil {
		t.Fatalf("ExpectDownload on Export backup failed: %v", err)
	}
	if dl.SuggestedFilename() == "" {
		t.Fatalf("expected non-empty backup download filename")
	}

	// 2. Click Wipe application data -> unified ConfirmModal opens -> Cancel first (keeps seeded laps),
	// then reopen and click Wipe Data (wipes back to 0 laps)!
	backdrop := h.Page.Locator(`.slaprf-modal-backdrop`).First()

	if err := wipeBtn.Click(); err != nil {
		t.Fatalf("click wipe-data (cancel): %v", err)
	}
	h.MustBeVisible(backdrop, "Wipe Application Data modal")
	h.MustContainText(backdrop, "Wipe Application Data?")
	h.MilestoneScreenshot("persistence-wipe-modal-open")

	if err := backdrop.Locator(`button[data-modal-cancel]`).Last().Click(); err != nil {
		t.Fatalf("click [data-modal-cancel] on wipe modal: %v", err)
	}
	h.MustBeHidden(backdrop, "Wipe modal closed after Cancel")
	if got := len(h.APIState().Laps); got == 0 {
		t.Fatalf("expected seeded laps to remain after cancelling wipe modal, got 0")
	}

	if err := wipeBtn.Click(); err != nil {
		t.Fatalf("click wipe-data (confirm): %v", err)
	}
	h.MustBeVisible(backdrop, "Wipe Application Data modal reopened")
	if err := backdrop.Locator(`button[data-modal-confirm]`).First().Click(); err != nil {
		t.Fatalf("click [data-modal-confirm] on wipe modal: %v", err)
	}
	h.MustBeHidden(backdrop, "Wipe modal closed after Confirm")
	h.WaitUntil("recorded laps wiped to 0 after confirming wipe", 5*time.Second, func() (bool, error) {
		return len(h.APIState().Laps) == 0, nil
	})
	h.MilestoneScreenshot("persistence-wiped-clean")
}

func TestComponent_AboutViewVersionInfoAndLicenseSwitcher(t *testing.T) {
	h := NewHarness(t)
	h.BootClean("#/about")

	h.SelectCustomOption(`select[data-select-license]`, "Fair Source v0.9")
	h.MustContainText(h.Page.Locator(`.about-license-box`).First(), "Fair Source")
	h.MilestoneScreenshot("about-fair-source-license")

	h.SelectCustomOption(`select[data-select-license]`, "GNU GPL v3.0")
	h.MustContainText(h.Page.Locator(`.about-license-box`).First(), "GNU General Public License")
}

func TestComponent_ELRSBackpackPilotModalSettingsAndRacePushChannels(t *testing.T) {
	h := NewHarness(t)
	h.BootWithSnapshot(SnapshotRaceActiveControl, "#/races/friday-night-brawl/control", nil)

	// 0. By default Goggles Link is enabled while Radio Link is disabled, so Push Channels is hidden until Radio Link is enabled.
	h.MustBeHidden(h.Page.Locator(`button[data-elrs-push-heat]`), "Push Channels hidden while Radio Link is disabled")

	if _, err := h.Page.Evaluate(`() => { window.location.hash = "#/settings/elrs-backpack"; }`); err != nil {
		t.Fatalf("navigate to #/settings/elrs-backpack: %v", err)
	}
	linkSec := h.Page.Locator(`[data-section-anchor="slaprf-link"]`).First()
	h.MustBeVisible(linkSec, "Unified SlapRF Link settings section")
	radioLinkToggle := linkSec.Locator(`input[name="radio_link_enabled"]`).First()
	h.MustBeVisible(radioLinkToggle, "Enable Radio Link toggle")
	if err := radioLinkToggle.Check(); err != nil {
		t.Fatalf("check Enable Radio Link: %v", err)
	}
	h.MustBeVisible(linkSec.Locator(`[data-radio-link-options]`).First(), "Radio Link options visible when enabled")

	if _, err := h.Page.Evaluate(`() => { window.location.hash = "#/races/friday-night-brawl/control"; }`); err != nil {
		t.Fatalf("return to #/races/friday-night-brawl/control: %v", err)
	}
	// Even before any pilot has a saved ELRS UID, Push Channels is visible on staged heats when Radio Link is enabled.
	pushBtnInitial := h.Page.Locator(`button[data-elrs-push-heat]`).First()
	h.MustBeVisible(pushBtnInitial, "Staged heat Push Channels button visible with zero configured pilot UIDs once Radio Link is enabled")

	if _, err := h.Page.Evaluate(`() => { window.location.hash = "#/pilots"; }`); err != nil {
		t.Fatalf("navigate to #/pilots: %v", err)
	}

	// 1. Open Pilot 1 SlapRF Link modal: enter unified primary phrase/UID first, then enable Separate Goggles UID for a distinct Goggles UID!
	elrsBtn := h.Page.Locator(`button[data-open-pilot-elrs="1"]`).First()
	h.MustBeVisible(elrsBtn, "Pilot 1 SlapRF Link button")
	h.MilestoneScreenshot("elrs-pilots-table-icon")
	if err := elrsBtn.Click(); err != nil {
		t.Fatalf("click Pilot 1 SlapRF Link button: %v", err)
	}

	modal := h.Page.Locator(`.elrs-pilot-modal`).First()
	h.MustBeVisible(modal, "Pilot SlapRF Link modal")
	time.Sleep(260 * time.Millisecond)
	primaryInp := modal.Locator(`input[data-elrs-primary-input]`).First()
	h.MustBeVisible(primaryInp, "Unified ExpressLRS phrase/UID input")
	if err := primaryInp.Fill("slaprf-radio-tx"); err != nil {
		t.Fatalf("fill primary radio/mobile phrase: %v", err)
	}
	if clrCnt, err := modal.Locator(`[data-elrs-clear]`).Count(); err != nil || clrCnt != 0 {
		t.Fatalf("expected no footer Clear button in Pilot ELRS modal, got %d (err=%v)", clrCnt, err)
	}
	// Primary input starts masked (`is-masked-key`) and has an eye reveal toggle.
	if hasMask, _ := primaryInp.Evaluate(`el => el.classList.contains("is-masked-key")`, nil); hasMask != true {
		t.Fatalf("expected primary ELRS input to be masked by default")
	}
	if err := modal.Locator(`button[data-elrs-toggle-reveal-primary]`).First().Click(); err != nil {
		t.Fatalf("click primary reveal toggle: %v", err)
	}
	if hasMask, _ := primaryInp.Evaluate(`el => el.classList.contains("is-masked-key")`, nil); hasMask != false {
		t.Fatalf("expected primary ELRS input to unmask after clicking eye toggle")
	}
	h.MilestoneScreenshot("elrs-pilot-modal-synced")

	// Enable Separate Goggles UID and enter HDZero Goggles comma-separated decimal UID -> formats preview on Goggles tab!
	if err := modal.Locator(`button[data-elrs-sep-goggles="true"]`).First().Click(); err != nil {
		t.Fatalf("enable Separate Goggles UID: %v", err)
	}
	gogglesInp := modal.Locator(`input[data-elrs-goggles-input]`).First()
	h.MustBeVisible(gogglesInp, "Separate Goggles phrase/UID input")
	if err := gogglesInp.Fill("0,47,110,115,1,30"); err != nil {
		t.Fatalf("fill goggles decimal UID: %v", err)
	}
	h.MustContainText(modal.Locator(`[data-elrs-goggles-preview]`).First(), "(00:2F:6E:73:01:1E)")

	// Per-pilot Goggles settings are shown directly on the Goggles tab.
	h.SelectCustomOption(`select[data-elrs-ov-row]`, "Row 2")
	if err := modal.Locator(`button[data-elrs-ov-seg="showStart:false"]`).First().Click(); err != nil {
		t.Fatalf("click showStart Off segment: %v", err)
	}

	// Switch to Radio tab and verify VTX Test button is visible.
	if err := modal.Locator(`button[data-elrs-tab="radio"]`).First().Click(); err != nil {
		t.Fatalf("click Radio tab in Pilot SlapRF Link modal: %v", err)
	}
	h.MustBeVisible(modal.Locator(`button[data-elrs-test-vtx]`).First(), "Radio TX Test button")

	h.MilestoneScreenshot("elrs-pilot-modal-separate-radio")
	if err := modal.Locator(`button[data-elrs-save]`).First().Click(); err != nil {
		t.Fatalf("click Save ELRS modal: %v", err)
	}
	h.WaitUntil("Pilot 1 Goggles, Radio UIDs, and per-pilot ELRS overrides saved", 5*time.Second, func() (bool, error) {
		st := h.APIState()
		if len(st.Pilots) == 0 || st.Pilots[0].ELRSOverrides == nil {
			return false, nil
		}
		ov := st.Pilots[0].ELRSOverrides
		return st.Pilots[0].ELRSGogglesUID == "002F6E73011E" &&
			st.Pilots[0].ELRSRadioUID != "" &&
			ov.OSDRow != nil && *ov.OSDRow == 2 &&
			ov.ShowStart != nil && !*ov.ShowStart, nil
	})
	configuredAttr, _ := h.Page.Locator(`button[data-open-pilot-elrs="1"]`).First().GetAttribute("data-elrs-configured")
	dualAttr, _ := h.Page.Locator(`button[data-open-pilot-elrs="1"]`).First().GetAttribute("data-elrs-dual")
	if configuredAttr != "true" || dualAttr != "true" {
		t.Fatalf("expected Pilot 1 ELRS SVG button configured=true dual=true, got %q / %q", configuredAttr, dualAttr)
	}

	// Reopen modal for Pilot 1: saved colon-hex inputs should NOT repeat the parenthesized UID preview on either field.
	if err := h.Page.Locator(`button[data-open-pilot-elrs="1"]`).First().Click(); err != nil {
		t.Fatalf("reopen Pilot 1 ELRS modal: %v", err)
	}
	h.MustBeVisible(modal, "Reopened Pilot ELRS modal")
	if pPrev, err := modal.Locator(`[data-elrs-primary-preview]`).First().TextContent(); err != nil || pPrev != "" {
		t.Fatalf("expected empty primary preview when input already shows saved colon-hex UID, got %q (err=%v)", pPrev, err)
	}
	if gPrev, err := modal.Locator(`[data-elrs-goggles-preview]`).First().TextContent(); err != nil || gPrev != "" {
		t.Fatalf("expected empty goggles preview when input already shows saved colon-hex UID, got %q (err=%v)", gPrev, err)
	}
	if err := modal.Locator(`button[data-elrs-cancel]`).First().Click(); err != nil {
		t.Fatalf("close reopened ELRS modal: %v", err)
	}

	// 2. Navigate to #/settings/elrs-backpack and verify Goggles Link + Radio Link master toggles control subsections and Push Channels.
	if _, err := h.Page.Evaluate(`() => { window.location.hash = "#/settings/elrs-backpack"; }`); err != nil {
		t.Fatalf("navigate to #/settings/elrs-backpack: %v", err)
	}
	settingsHost := h.Page.Locator(`[data-slot="elrs-backpack"]`).First()
	h.MustBeVisible(settingsHost, "Settings Goggles Link card")
	h.MustContainText(settingsHost, "Enable Goggles Link")
	h.MustContainText(settingsHost, "1 configured")
	osdSub := settingsHost.Locator(`[data-elrs-subsections]`).First()
	h.MustBeVisible(osdSub, "HDZero Goggles OSD callouts subsection when enabled")
	osdToggle := osdSub.Locator(`button.mobile-card-chevron[data-elrs-osd-toggle]`).First()
	osdBody := osdSub.Locator(`[data-elrs-osd-body]`).First()
	h.MustBeHidden(osdBody, "HDZero Goggles OSD callouts body collapsed by default")
	if err := osdToggle.Click(); err != nil {
		t.Fatalf("expand HDZero Goggles OSD callouts panel: %v", err)
	}
	h.MustBeVisible(osdBody, "HDZero Goggles OSD callouts body visible when expanded")
	h.MustContainText(osdBody, "Send race countdown and start cues to pilot goggles.")
	h.MilestoneScreenshot("elrs-settings-osd-expanded")

	// Toggling Enable Goggles Link off hides OSD subsections; toggling Radio Link off hides Race Control Push Channels; re-enabling restores both.
	masterToggle := settingsHost.Locator(`input[name="elrs_enabled"]`).First()
	if err := masterToggle.Uncheck(); err != nil {
		t.Fatalf("uncheck Enable Goggles Link: %v", err)
	}
	h.MustBeHidden(osdSub, "HDZero Goggles OSD callouts subsection hidden when disabled")
	if err := radioLinkToggle.Uncheck(); err != nil {
		t.Fatalf("uncheck Enable Radio Link: %v", err)
	}
	if _, err := h.Page.Evaluate(`() => { window.location.hash = "#/races/friday-night-brawl/control"; }`); err != nil {
		t.Fatalf("navigate to Race Control while Radio Link disabled: %v", err)
	}
	h.MustBeHidden(h.Page.Locator(`button[data-elrs-push-heat]`), "Push Channels button hidden when Radio Link is disabled")
	if _, err := h.Page.Evaluate(`() => { window.location.hash = "#/settings/elrs-backpack"; }`); err != nil {
		t.Fatalf("return to #/settings/elrs-backpack: %v", err)
	}
	if err := masterToggle.Check(); err != nil {
		t.Fatalf("re-check Enable Goggles Link: %v", err)
	}
	if err := radioLinkToggle.Check(); err != nil {
		t.Fatalf("re-check Enable Radio Link: %v", err)
	}
	h.MustBeVisible(osdSub, "HDZero Goggles OSD callouts subsection visible again when re-enabled")

	// 3. Navigate to staged heat on Friday Night Brawl Race Control and open Push Channels modal.
	if _, err := h.Page.Evaluate(`() => { window.location.hash = "#/races/friday-night-brawl/control"; }`); err != nil {
		t.Fatalf("navigate to #/races/friday-night-brawl/control: %v", err)
	}
	pushBtn := h.Page.Locator(`button[data-elrs-push-heat]`).First()
	h.MustBeVisible(pushBtn, "Staged heat Push Channels button")
	if err := pushBtn.Click(); err != nil {
		t.Fatalf("click Push Channels on staged heat: %v", err)
	}
	pushModal := h.Page.Locator(`.elrs-push-modal`).First()
	h.MustBeVisible(pushModal, "Push VTX Channels modal")
	h.MustContainText(pushModal, "Push VTX Channels")
	h.MustContainText(pushModal.Locator(`button[data-push-confirm]`).First(), "Push All")
	// Every seated pilot row renders a masked inline Radio TX text field with clear (X) and eye reveal toggle!
	inlineInp := pushModal.Locator(`input[data-push-uid-input]`).First()
	h.MustBeVisible(inlineInp, "Inline Radio TX phrase/UID input inside Push VTX Channels row")
	if err := inlineInp.Fill("oneeyefpv"); err != nil {
		t.Fatalf("fill inline Radio TX phrase in Push VTX modal: %v", err)
	}
	if err := inlineInp.Press("Enter"); err != nil {
		t.Fatalf("press Enter to save inline Radio TX phrase: %v", err)
	}
	h.WaitUntil("inline input normalizes saved UID into colon-hex while remaining a masked text field", 5*time.Second, func() (bool, error) {
		val, err := inlineInp.InputValue()
		return err == nil && val == "44:F3:81:E2:9B:0D", nil
	})
	if hasMask, _ := inlineInp.Evaluate(`el => el.classList.contains("is-masked-key")`, nil); hasMask != true {
		t.Fatalf("expected saved Push VTX inline input to stay masked by default")
	}
	h.MilestoneScreenshot("elrs-push-vtx-modal")
}
