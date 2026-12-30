//go:build e2e

package e2e_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/mxschmitt/playwright-go"
)

func TestComponent_FlyCompanionSandboxedLANAndCoexistence(t *testing.T) {
	h := NewHarness(t)
	h.BootClean("#/setup")

	// 1. Mount a dedicated httptest server wrapping RadioLinkLANHandler() to simulate a pilot's phone on track Wi-Fi.
	lanSrv := httptest.NewServer(h.Server.RadioLinkLANHandler())
	defer lanSrv.Close()

	noRedirectClient := &http.Client{
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	// While Radio Link is OFF, visiting /fly/ on the phone shows the "Radio Link is turned off" card.
	phoneCtx, err := suiteBrowser.NewContext(playwright.BrowserNewContextOptions{
		Viewport: &playwright.Size{Width: 360, Height: 800},
	})
	if err != nil {
		t.Fatalf("create phone context: %v", err)
	}
	defer func() { _ = phoneCtx.Close() }()
	phonePage, err := phoneCtx.NewPage()
	if err != nil {
		t.Fatalf("create phone page: %v", err)
	}

	if _, err := phonePage.Goto(lanSrv.URL + "/fly/"); err != nil {
		t.Fatalf("goto sandboxed /fly/ while disabled: %v", err)
	}
	// Verify SlapRF Fly boot loader (#slaprf-boot-loader) renders and transitions cleanly to .is-ready!
	h.WaitUntil("phone boot loader finishes (.is-ready)", 6*time.Second, func() (bool, error) {
		ready, err := phonePage.Evaluate(`() => {
			const el = document.getElementById("slaprf-boot-loader");
			return Boolean(el && el.classList.contains("is-ready"));
		}`)
		b, _ := ready.(bool)
		return b && err == nil, nil
	})
	h.WaitUntil("phone shows Radio Link disabled card", 6*time.Second, func() (bool, error) {
		vis, err := phonePage.Locator(`[data-testid="fly-disabled-card"]`).IsVisible()
		return vis && err == nil, nil
	})

	// Removing /fly on the sandboxed LAN listener redirects straight back to /fly/, and /v1/state returns 403.
	rootRes, err := noRedirectClient.Get(lanSrv.URL + "/")
	if err != nil {
		t.Fatalf("GET sandboxed /: %v", err)
	}
	_ = rootRes.Body.Close()
	if rootRes.StatusCode != http.StatusFound || rootRes.Header.Get("Location") != "/fly/" {
		t.Fatalf("sandboxed / = (%d, %q), want (302, /fly/)", rootRes.StatusCode, rootRes.Header.Get("Location"))
	}
	stateRes, err := noRedirectClient.Get(lanSrv.URL + "/v1/state")
	if err != nil {
		t.Fatalf("GET sandboxed /v1/state: %v", err)
	}
	_ = stateRes.Body.Close()
	if stateRes.StatusCode != http.StatusForbidden {
		t.Fatalf("sandboxed /v1/state = %d, want 403", stateRes.StatusCode)
	}

	// Verify Phonon neural TTS runtime assets (/vendor/phonon-tts/*) are accessible on the sandboxed LAN listener for offline phone voices.
	phononAssetRes, err := noRedirectClient.Get(lanSrv.URL + "/vendor/phonon-tts/index.js")
	if err != nil {
		t.Fatalf("GET sandboxed /vendor/phonon-tts/index.js: %v", err)
	}
	_ = phononAssetRes.Body.Close()
	if phononAssetRes.StatusCode != http.StatusOK {
		t.Fatalf("sandboxed /vendor/phonon-tts/index.js = %d, want 200", phononAssetRes.StatusCode)
	}

	// 2. Enable Radio Link + Mobile Link on the Race Director's desktop screen and open #/radio-link -> Mobile Link QR modal.
	req, err := http.NewRequest(http.MethodPatch, h.BaseURL+"/v1/radio-link/config", strings.NewReader(`{"enabled":true,"mobileEnabled":true,"allowPilotSelfClaim":true}`))
	if err != nil {
		t.Fatalf("build enable radio-link req: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	cfgRes, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("enable radio-link failed: %v", err)
	}
	_ = cfgRes.Body.Close()

	// Create and start a Practice session so pilots see an active event on Step 3 and can claim channels immediately.
	pracReq, _ := http.NewRequest(http.MethodPost, h.BaseURL+"/v1/practice/sessions", strings.NewReader(`{"name":"Trackside Practice"}`))
	pracReq.Header.Set("Content-Type", "application/json")
	if pracRes, pErr := http.DefaultClient.Do(pracReq); pErr == nil {
		_ = pracRes.Body.Close()
	}
	startPracReq, _ := http.NewRequest(http.MethodPost, h.BaseURL+"/v1/practice/sessions/current:start", strings.NewReader(`{}`))
	startPracReq.Header.Set("Content-Type", "application/json")
	if startRes, sErr := http.DefaultClient.Do(startPracReq); sErr == nil {
		_ = startRes.Body.Close()
	}

	if _, err := h.Page.Goto(h.BaseURL + "/#/radio-link"); err != nil {
		t.Fatalf("goto #/radio-link: %v", err)
	}
	qrBtn := h.Page.Locator(`button[data-rl-action="open-pilot-qr"]`).First()
	h.MustBeVisible(qrBtn, "Pilot app QR button in #/radio-link")
	if err := qrBtn.Click(); err != nil {
		t.Fatalf("click Pilot app QR: %v", err)
	}
	qrModal := h.Page.Locator(`[data-rl-qr-modal]`).First()
	h.MustBeVisible(qrModal, "Pilot app QR modal")
	h.MustBeVisible(qrModal.Locator(`svg.rl-qr-svg`), "Pilot app QR SVG")
	h.MilestoneScreenshot("radiolink-pilot-app-qr-modal-dark")
	if err := qrModal.Locator(`[data-rl-qr-close]`).Click(); err != nil {
		t.Fatalf("close Pilot app QR modal: %v", err)
	}

	// 3. Reload phone on /fly/, walk the exact EdgeTX Lua onboarding wizard, and verify no bottom ribbon during onboarding.
	if _, err := phonePage.Goto(lanSrv.URL + "/fly/"); err != nil {
		t.Fatalf("reload sandboxed /fly/: %v", err)
	}
	phraseInput := phonePage.Locator(`[data-testid="fly-phrase-input"]`).First()
	h.WaitUntil("phone Set ExpressLRS UID card visible", 6*time.Second, func() (bool, error) {
		vis, err := phraseInput.IsVisible()
		return vis && err == nil, nil
	})
	if dockVis, _ := phonePage.Locator(`[data-testid="fly-bottom-ribbon"]`).IsVisible(); dockVis {
		t.Fatalf("bottom ribbon must NOT appear on Set ExpressLRS UID screen")
	}
	// Verify ELRS input uses type="text" with no <form> ancestor so browsers never offer "Save password?".
	inPasswordForm, err := phonePage.Evaluate(`() => {
		const el = document.querySelector('[data-testid="fly-phrase-input"]');
		return Boolean(el && (el.getAttribute("type") === "password" || el.closest("form")));
	}`)
	if err != nil || inPasswordForm == true {
		t.Fatalf("fly-phrase-input must not use type=password or a <form>: %v (err=%v)", inPasswordForm, err)
	}
	if err := phraseInput.Fill("trackpilotphrase"); err != nil {
		t.Fatalf("fill binding phrase: %v", err)
	}
	if _, err := phonePage.Screenshot(playwright.PageScreenshotOptions{
		Path: playwright.String(fmt.Sprintf("%s/fly-mobile-signin-dark.png", h.TestDir)),
	}); err != nil {
		t.Fatalf("phone signin screenshot: %v", err)
	}
	if err := phonePage.Locator(`[data-testid="fly-signin-submit"]`).Click(); err != nil {
		t.Fatalf("submit binding phrase: %v", err)
	}

	// Step 2b: Unpaired UID lands directly on unified Option A search-or-create roster -> tap Pilot 1 -> confirms on "Sign in as ..." | "Not me"
	claimRow := phonePage.Locator(`[data-testid="fly-claim-row-1"]`).First()
	h.WaitUntil("pilot roster row visible on unified profile chooser", 6*time.Second, func() (bool, error) {
		vis, err := claimRow.IsVisible()
		return vis && err == nil, nil
	})
	if err := claimRow.Click(); err != nil {
		t.Fatalf("select slot 1 row: %v", err)
	}

	// Step 2a: Returns to confirmation card ("Continue as ..." | "Not me")
	continueAsBtn := phonePage.Locator(`[data-testid="fly-continue-as-btn"]`).First()
	h.WaitUntil("Choose pilot profile confirmation card visible after pairing", 6*time.Second, func() (bool, error) {
		vis, err := continueAsBtn.IsVisible()
		return vis && err == nil, nil
	})
	if dockVis, _ := phonePage.Locator(`[data-testid="fly-bottom-ribbon"]`).IsVisible(); dockVis {
		t.Fatalf("bottom ribbon must NOT appear on Choose pilot profile screen")
	}
	if _, err := phonePage.Screenshot(playwright.PageScreenshotOptions{
		Path: playwright.String(fmt.Sprintf("%s/fly-mobile-profile-confirm-dark.png", h.TestDir)),
	}); err != nil {
		t.Fatalf("phone profile confirm screenshot: %v", err)
	}
	if err := continueAsBtn.Click(); err != nil {
		t.Fatalf("click Continue as pilot: %v", err)
	}

	// Step 3: Event confirmation card ("Join practice"), with NO "Not me" button and NO bottom ribbon yet!
	joinEventBtn := phonePage.Locator(`[data-testid="fly-join-event-btn"]`).First()
	h.WaitUntil("Join practice event confirmation card visible", 6*time.Second, func() (bool, error) {
		vis, err := joinEventBtn.IsVisible()
		return vis && err == nil, nil
	})
	if notMeVis, _ := phonePage.Locator(`[data-testid="fly-not-me-btn"]`).IsVisible(); notMeVis {
		t.Fatalf("Join event screen must NOT render a Not me button")
	}
	if dockVis, _ := phonePage.Locator(`[data-testid="fly-bottom-ribbon"]`).IsVisible(); dockVis {
		t.Fatalf("bottom ribbon must NOT appear on Join event screen")
	}
	if _, err := phonePage.Screenshot(playwright.PageScreenshotOptions{
		Path: playwright.String(fmt.Sprintf("%s/fly-mobile-join-event-dark.png", h.TestDir)),
	}); err != nil {
		t.Fatalf("phone join event screenshot: %v", err)
	}
	if err := joinEventBtn.Click(); err != nil {
		t.Fatalf("click Join practice: %v", err)
	}

	pracCard := phonePage.Locator(`[data-testid="fly-prac-main-card"]`).First()
	h.WaitUntil("My Practice screen visible after confirming event", 6*time.Second, func() (bool, error) {
		vis, err := pracCard.IsVisible()
		return vis && err == nil, nil
	})
	h.MustBeVisible(phonePage.Locator(`[data-testid="fly-bottom-ribbon"]`).First(), "Floating swipeable bottom ribbon")

	// Open Channels via the top-right status/channel pill button (`[data-testid="fly-ch-pill-btn"]`) from My Practice ->
	// verify the top-left `<` back chevron (`[data-testid="fly-back-btn"]`) appears, claim R4, and swipe back (`GoBack`)!
	if err := phonePage.Locator(`[data-testid="fly-ch-pill-btn"]`).Click(); err != nil {
		t.Fatalf("open Channels via My Practice channel pill: %v", err)
	}
	h.MustBeVisible(phonePage.Locator(`[data-testid="fly-back-btn"]`).First(), "In-app back chevron when entering Channels from My Practice button")
	pickR4 := phonePage.Locator(`[data-testid="fly-pick-ch-R4"]`).First()
	h.WaitUntil("R4 channel card visible on Channels tab", 5*time.Second, func() (bool, error) {
		vis, err := pickR4.IsVisible()
		return vis && err == nil, nil
	})
	if err := pickR4.Click(); err != nil {
		t.Fatalf("pick R4 card: %v", err)
	}
	if _, err := phonePage.Screenshot(playwright.PageScreenshotOptions{
		Path: playwright.String(fmt.Sprintf("%s/fly-mobile-channels-dark.png", h.TestDir)),
	}); err != nil {
		t.Fatalf("phone channels dark screenshot: %v", err)
	}

	// Verify mobile browser swipe-back (`GoBack`) navigates Channels -> My Practice instead of leaving /fly/!
	if _, err := phonePage.GoBack(); err != nil {
		t.Fatalf("browser GoBack from Channels to My Practice: %v", err)
	}
	h.WaitUntil("browser back returns from Channels to My Practice", 5*time.Second, func() (bool, error) {
		vis, err := pracCard.IsVisible()
		return vis && err == nil, nil
	})
	h.WaitUntil("header channel pill updates to R4", 5*time.Second, func() (bool, error) {
		txt, err := phonePage.Locator(`[data-testid="fly-ch-pill-btn"]`).InnerText()
		return err == nil && strings.Contains(txt, "R4"), nil
	})
	if _, err := phonePage.Screenshot(playwright.PageScreenshotOptions{
		Path: playwright.String(fmt.Sprintf("%s/fly-mobile-practice-dark.png", h.TestDir)),
	}); err != nil {
		t.Fatalf("phone practice dark screenshot: %v", err)
	}

	// 4. Reload /fly/ across all 4 locales: verify "Resuming session" page appears first, tap Resume, and verify zero horizontal overflow on 360x800!
	for _, locale := range []string{"es", "fr", "de", "en"} {
		if _, err := phonePage.Goto(lanSrv.URL + "/fly/?lang=" + locale); err != nil {
			t.Fatalf("goto /fly/?lang=%s: %v", locale, err)
		}
		resumeBtn := phonePage.Locator(`[data-testid="fly-resume-btn"]`).First()
		h.WaitUntil("phone Resuming session ready in "+locale, 6*time.Second, func() (bool, error) {
			ready, _ := phonePage.Evaluate(`() => {
				const loader = document.getElementById("slaprf-boot-loader");
				return (
					document.documentElement.getAttribute("lang") === "` + locale + `" &&
					Boolean(loader && loader.classList.contains("is-ready"))
				);
			}`)
			vis, _ := resumeBtn.IsVisible()
			b, _ := ready.(bool)
			return b && vis, nil
		})
		if locale == "en" {
			if _, err := phonePage.Screenshot(playwright.PageScreenshotOptions{
				Path: playwright.String(fmt.Sprintf("%s/fly-mobile-resume-dark.png", h.TestDir)),
			}); err != nil {
				t.Fatalf("phone resume dark screenshot: %v", err)
			}
		}
		if err := resumeBtn.Click(); err != nil {
			t.Fatalf("click Resume in %s: %v", locale, err)
		}
		h.WaitUntil("phone practice card rendered in "+locale, 6*time.Second, func() (bool, error) {
			vis, _ := phonePage.Locator(`[data-testid="fly-prac-main-card"]`).IsVisible()
			return vis, nil
		})
		overflow, err := phonePage.Evaluate(`() => document.documentElement.scrollWidth - window.innerWidth`)
		if err != nil {
			t.Fatalf("measure horizontal overflow (%s): %v", locale, err)
		}
		if diff, ok := overflow.(int); ok && diff > 1 {
			t.Fatalf("horizontal overflow on 360x800 in locale %s: +%dpx", locale, diff)
		}
		if diffF, ok := overflow.(float64); ok && diffF > 1.5 {
			t.Fatalf("horizontal overflow on 360x800 in locale %s: +%.1fpx", locale, diffF)
		}
	}

	// Open the bottom-nav More (`⋮`) drawer, switch to Light theme, verify language switcher popover stability,
	// and open Settings to verify Phonon + System Announcer voice options (without duplicate Theme/Language rows).
	if err := phonePage.Locator(`[data-fly-toggle-more]`).Click(); err != nil {
		t.Fatalf("open Fly More drawer: %v", err)
	}
	lightBtn := phonePage.Locator(`[data-testid="fly-more-theme-light"]`).First()
	h.WaitUntil("light theme toggle visible in More drawer", 5*time.Second, func() (bool, error) {
		vis, err := lightBtn.IsVisible()
		return vis && err == nil, nil
	})
	if err := lightBtn.Click(); err != nil {
		t.Fatalf("click light theme in More drawer: %v", err)
	}
	// Open the More drawer language switcher popover and verify it stays open across > 1.2s of live BFF polls!
	langPill := phonePage.Locator(`[data-testid="fly-more-drawer"] [data-open-locale-pill]`).First()
	h.MustBeVisible(langPill, "Fly More drawer language switcher pill")
	if err := langPill.Click(); err != nil {
		t.Fatalf("click Fly language switcher pill: %v", err)
	}
	langPopover := phonePage.Locator(`.custom-select-popover`).First()
	h.MustBeVisible(langPopover, "Fly language switcher popover")
	time.Sleep(1250 * time.Millisecond)
	if stillVis, err := langPopover.IsVisible(); err != nil || !stillVis {
		t.Fatalf("Fly language switcher popover disappeared during background BFF polling (err=%v)", err)
	}
	if err := langPill.Click(); err != nil {
		t.Fatalf("close Fly language switcher pill: %v", err)
	}
	if err := phonePage.Locator(`[data-testid="fly-more-settings"]`).Click(); err != nil {
		t.Fatalf("open Settings from More drawer: %v", err)
	}
	h.MustBeVisible(phonePage.Locator(`[data-testid="fly-settings-card"]`).First(), "Fly Settings card")
	voiceCounts, err := phonePage.Evaluate(`() => {
		const sel = document.getElementById("fly-voice-select");
		if (!(sel instanceof HTMLSelectElement)) return { piper: 0, phonon: -1 };
		const opts = Array.from(sel.options);
		return {
			piper: opts.filter((o) => o.value.startsWith("piper:")).length,
			phonon: opts.filter((o) => o.value.startsWith("phonon:")).length,
		};
	}`)
	if err != nil {
		t.Fatalf("inspect #fly-voice-select studio options: %v", err)
	}
	vcMap, _ := voiceCounts.(map[string]any)
	asInt := func(v any) int {
		switch n := v.(type) {
		case int:
			return n
		case int64:
			return int(n)
		case float64:
			return int(n)
		default:
			return -1
		}
	}
	if asInt(vcMap["piper"]) != 2 || asInt(vcMap["phonon"]) != 0 {
		t.Fatalf("expected 2 studio Piper voices (Orus + Fola) and 0 Phonon voices in #fly-voice-select, got %v", voiceCounts)
	}
	if _, err := phonePage.Screenshot(playwright.PageScreenshotOptions{
		Path: playwright.String(fmt.Sprintf("%s/fly-mobile-settings-light.png", h.TestDir)),
	}); err != nil {
		t.Fatalf("phone settings light screenshot: %v", err)
	}
	pracTab := phonePage.Locator(`[data-testid="fly-tab-practice"]`).First()
	_ = pracTab.ScrollIntoViewIfNeeded()
	if err := pracTab.Click(); err != nil {
		t.Fatalf("return to My Practice tab in light mode: %v", err)
	}
	if _, err := phonePage.Screenshot(playwright.PageScreenshotOptions{
		Path: playwright.String(fmt.Sprintf("%s/fly-mobile-practice-light.png", h.TestDir)),
	}); err != nil {
		t.Fatalf("phone practice light screenshot: %v", err)
	}

	// 5. Simulate a physical EdgeTX radio polling with the same UID (`trackpilotphrase`) and verify
	// Race Director's #/radio-link shows `data-rl-device="both"` without kicking out the phone!
	uidVal, err := phonePage.Evaluate(`() => localStorage.getItem("slaprf.fly.uid.v1") || ""`)
	if err != nil {
		t.Fatalf("read stored uid from phone: %v", err)
	}
	uidHex, _ := uidVal.(string)
	if len(uidHex) != 12 {
		t.Fatalf("unexpected phone uidHex %q", uidHex)
	}
	radioPollReq, _ := http.NewRequest(http.MethodGet, lanSrv.URL+"/v1/radio/frame?p=0x15&o=4&uid="+uidHex, nil)
	radioPollReq.Header.Set("X-SlapRF-UID", uidHex)
	radioRes, err := http.DefaultClient.Do(radioPollReq)
	if err != nil {
		t.Fatalf("radio poll failed: %v", err)
	}
	_ = radioRes.Body.Close()
	if radioRes.StatusCode != http.StatusOK {
		t.Fatalf("radio poll status = %d, want 200", radioRes.StatusCode)
	}

	h.WaitUntil("Race Director #/radio-link displays both radio + phone icons", 6*time.Second, func() (bool, error) {
		vis, err := h.Page.Locator(`tr[data-rl-row] [data-rl-device="both"]`).First().IsVisible()
		return vis && err == nil, nil
	})
	h.MilestoneScreenshot("radiolink-both-radio-and-phone-online")
}

func TestComponent_FlyStaticWasmDemoAndBroadcastSync(t *testing.T) {
	h := NewHarnessWithOptions(t, HarnessOptions{
		StaticDemoMode: true,
		Viewport:       &playwright.Size{Width: 390, Height: 844},
	})

	// Open standalone /fly/ (matching https://slaprf.fly) and verify it boots WASM demo mode with pilot switcher.
	if _, err := h.Page.Goto(h.BaseURL + "/fly/"); err != nil {
		t.Fatalf("goto static /fly/: %v", err)
	}
	demoBar := h.Page.Locator(`[data-testid="fly-demo-bar"]`).First()
	h.MustBeVisible(demoBar, "SlapRF Fly demo mode top bar")
	h.WaitUntil("WASM demo boots and signs in preset pilot OneEye", 20*time.Second, func() (bool, error) {
		pracVis, _ := h.Page.Locator(`[data-testid="fly-prac-main-card"]`).IsVisible()
		raceVis, _ := h.Page.Locator(`[data-testid="fly-race-main-card"]`).IsVisible()
		return pracVis || raceVis, nil
	})
	h.MilestoneScreenshot("fly-wasm-standalone-demo")
}

func TestComponent_LinkSimRadiosPhonesAndTablets(t *testing.T) {
	h := NewHarness(t)
	h.BootClean("#/races")

	// Enable Radio Link & Mobile Link and start an active Practice session so simulated phones connect live.
	cfgReq, err := http.NewRequest(http.MethodPatch, h.BaseURL+"/v1/radio-link/config", strings.NewReader(`{"enabled":true,"mobileEnabled":true,"allowPilotSelfClaim":true}`))
	if err != nil {
		t.Fatalf("build radio-link config req: %v", err)
	}
	cfgReq.Header.Set("Content-Type", "application/json")
	if cfgRes, cErr := http.DefaultClient.Do(cfgReq); cErr != nil {
		t.Fatalf("patch radio-link config: %v", cErr)
	} else {
		_ = cfgRes.Body.Close()
	}

	pracReq, _ := http.NewRequest(http.MethodPost, h.BaseURL+"/v1/practice/sessions", strings.NewReader(`{"name":"Link Sim Practice"}`))
	pracReq.Header.Set("Content-Type", "application/json")
	if pracRes, pErr := http.DefaultClient.Do(pracReq); pErr == nil {
		_ = pracRes.Body.Close()
	}
	startPracReq, _ := http.NewRequest(http.MethodPost, h.BaseURL+"/v1/practice/sessions/current:start", strings.NewReader(`{}`))
	startPracReq.Header.Set("Content-Type", "application/json")
	if startRes, sErr := http.DefaultClient.Do(startPracReq); sErr == nil {
		_ = startRes.Body.Close()
	}

	// Keep h.Page open on Race Director's #/radio-link (Pilot Link) while simPage runs SlapRF Link Sim in a second tab!
	if _, err := h.Page.Goto(h.BaseURL + "/#/radio-link"); err != nil {
		t.Fatalf("goto #/radio-link: %v", err)
	}

	simCtx, err := suiteBrowser.NewContext(playwright.BrowserNewContextOptions{
		Viewport: &playwright.Size{Width: 1440, Height: 1380},
	})
	if err != nil {
		t.Fatalf("create simCtx: %v", err)
	}
	defer func() { _ = simCtx.Close() }()
	simPage, err := simCtx.NewPage()
	if err != nil {
		t.Fatalf("open simPage: %v", err)
	}

	// 1. Open /link/ (SlapRF Link Sim) -> verify topbar breadcrumb, TX16S radio default, and ELRS Binding Phrase visible.
	if _, err := simPage.Goto(h.BaseURL + "/link/?aPhrase=oneeyefpv&aForm=tx16s_color"); err != nil {
		t.Fatalf("goto /link/: %v", err)
	}
	h.WaitUntil("SlapRF Link Sim top bar, TX16S radio, and public Arm button loaded", 10*time.Second, func() (bool, error) {
		txt, err := simPage.Locator(`[data-testid="etx-workbench-toolbar"]`).InnerText()
		if err != nil || !strings.Contains(txt, "Link Sim") {
			return false, nil
		}
		vis, _ := simPage.Locator(`[data-testid="etx-A-phrase"]`).IsVisible()
		armVis, _ := simPage.Locator(`[data-testid="etx-A-arm"]`).IsVisible()
		return vis && armVis, nil
	})

	selectSimDevice := func(optVal string) {
		trigger := simPage.Locator(`select[data-testid="etx-A-form"]`).Locator(`xpath=..`).Locator(`.custom-select-trigger`).First()
		if err := trigger.Click(); err != nil {
			t.Fatalf("open Device custom select: %v", err)
		}
		opt := simPage.Locator(`.custom-select-popover .custom-select-option[data-opt-value="` + optVal + `"]`).First()
		h.MustBeVisible(opt, "Device option "+optVal)
		// Verify grouped optgroup headers (Radios, Phones, Tablets) are rendered inside the custom select popover.
		grpCount, _ := simPage.Locator(`.custom-select-popover .custom-select-group-label`).Count()
		if grpCount < 3 {
			t.Fatalf("expected >= 3 device group headers (Radios, Phones, Tablets), got %d", grpCount)
		}
		if err := opt.Click(); err != nil {
			t.Fatalf("select Device option %s: %v", optVal, err)
		}
	}

	// 2. Switch Device to Google Pixel 9 (`pixel_9`) -> verify outer ELRS Binding Phrase input is hidden,
	// Pixel punch-hole overlay & 412x915 Android iframe load, and Mobile Link connects live!
	selectSimDevice("pixel_9")
	if phraseCount, _ := simPage.Locator(`[data-testid="etx-A-phrase"]`).Count(); phraseCount != 0 {
		t.Fatalf("expected outer ELRS Binding Phrase input to be omitted on mobile devices, got count=%d", phraseCount)
	}
	h.MustBeVisible(simPage.Locator(`[data-testid="etx-A-mobile-rig"][data-device="pixel_9"][data-platform="android"]`).First(), "Google Pixel 9 hardware rig")
	h.MustBeVisible(simPage.Locator(`.mrig-punch-hole`).First(), "Google Pixel 9 punch-hole camera overlay")
	if scaleAttr, _ := simPage.Locator(`[data-mobile-scaler="A"]`).GetAttribute("data-scale"); scaleAttr != "1" {
		t.Fatalf("expected Google Pixel 9 to render at 1:1 native scale (data-scale=1) on desktop, got %q", scaleAttr)
	}

	flyFrame := simPage.FrameLocator(`iframe[data-testid="etx-A-fly-iframe"]`)
	h.WaitUntil("Mobile Link boots inside Google Pixel 9 frame with Android platform dataset", 10*time.Second, func() (bool, error) {
		plat, err := flyFrame.Locator(`html`).GetAttribute("data-sim-platform")
		if err != nil || plat != "android" {
			return false, nil
		}
		cardVis, _ := flyFrame.Locator(`[data-testid="fly-claim-roster-card"], [data-testid="fly-profile-confirm-card"], [data-testid="fly-signin-card"], [data-testid="fly-prac-main-card"]`).First().IsVisible()
		demoBarVis, _ := flyFrame.Locator(`[data-testid="fly-demo-bar"]`).IsVisible()
		return cardVis && !demoBarVis, nil
	})
	// Pair Pilot 1 and join Practice right inside the simulated Google Pixel 9 touchscreen!
	if rosterVis, _ := flyFrame.Locator(`[data-testid="fly-claim-roster-card"]`).IsVisible(); rosterVis {
		claim1 := flyFrame.Locator(`[data-testid="fly-claim-row-1"]`).First()
		h.WaitUntil("claim row 1 visible in Pixel 9", 6*time.Second, func() (bool, error) {
			v, _ := claim1.IsVisible()
			return v, nil
		})
		// Focus search input inside Pixel 9 -> verify Android Gboard virtual keyboard slides up,
		// shrinks the viewport, and types via virtual touchscreen keys without losing focus!
		searchInp := flyFrame.Locator(`#fly-claim-search`).First()
		if err := searchInp.Click(); err != nil {
			t.Fatalf("focus claim search in Pixel 9: %v", err)
		}
		h.WaitUntil("Android Gboard virtual keyboard opens inside Pixel 9", 5*time.Second, func() (bool, error) {
			vis, _ := flyFrame.Locator(`[data-testid="fly-vk-chassis"][data-vk-platform="android"]`).IsVisible()
			kbOpen, _ := flyFrame.Locator(`html`).GetAttribute("data-sim-kb-open")
			return vis && kbOpen == "1", nil
		})
		fastClick := playwright.LocatorClickOptions{Timeout: playwright.Float(4000)}
		if err := flyFrame.Locator(`[data-testid="fly-vk-key-f"]`).Click(fastClick); err != nil {
			t.Fatalf("click vk-key-f: %v", err)
		}
		if err := flyFrame.Locator(`[data-testid="fly-vk-key-a"]`).Click(fastClick); err != nil {
			t.Fatalf("click vk-key-a: %v", err)
		}
		if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
			Path:     playwright.String(fmt.Sprintf("%s/link-sim-pixel-9-gboard-dark.png", h.TestDir)),
			FullPage: playwright.Bool(true),
		}); err != nil {
			t.Fatalf("pixel 9 gboard screenshot: %v", err)
		}
		if err := flyFrame.Locator(`[data-testid="fly-vk-backspace"]`).Click(fastClick); err != nil {
			t.Fatalf("click vk-backspace 1: %v", err)
		}
		if err := flyFrame.Locator(`[data-testid="fly-vk-backspace"]`).Click(fastClick); err != nil {
			t.Fatalf("click vk-backspace 2: %v", err)
		}
		if err := flyFrame.Locator(`[data-testid="fly-vk-dismiss"]`).Click(fastClick); err != nil {
			t.Fatalf("click vk-dismiss: %v", err)
		}
		h.WaitUntil("Android Gboard virtual keyboard dismisses cleanly", 5*time.Second, func() (bool, error) {
			vis, _ := flyFrame.Locator(`[data-testid="fly-vk-chassis"]`).IsVisible()
			return !vis, nil
		})
		if err := claim1.Click(); err != nil {
			t.Fatalf("pair pilot 1 inside Pixel 9: %v", err)
		}
		contBtn := flyFrame.Locator(`[data-testid="fly-continue-as-btn"]`).First()
		h.WaitUntil("Continue as button visible in Pixel 9", 6*time.Second, func() (bool, error) {
			v, _ := contBtn.IsVisible()
			return v, nil
		})
		if err := contBtn.Click(); err != nil {
			t.Fatalf("click Continue as inside Pixel 9: %v", err)
		}
		joinBtn := flyFrame.Locator(`[data-testid="fly-join-event-btn"]`).First()
		h.WaitUntil("Join practice button visible in Pixel 9", 6*time.Second, func() (bool, error) {
			v, _ := joinBtn.IsVisible()
			return v, nil
		})
		if err := joinBtn.Click(); err != nil {
			t.Fatalf("click Join practice inside Pixel 9: %v", err)
		}
		h.WaitUntil("My Practice dashboard visible in Pixel 9", 6*time.Second, func() (bool, error) {
			v, _ := flyFrame.Locator(`[data-testid="fly-prac-main-card"]`).IsVisible()
			return v, nil
		})
	}
	// Verify public Link Sim outer Arm/Disarm button (`etx-A-arm`) is visible on mobile devices too,
	// and syncs cleanly with Mobile Link's simulated arm state when backend Sim mode is active (`X-SlapRF-Sim: 1`).
	h.MustBeVisible(simPage.Locator(`[data-testid="etx-A-arm"]`).First(), "Public Link Sim Arm button on Pixel 9")
	h.WaitUntil("Logo arm button visible inside Pixel 9 while backend Sim mode is active", 6*time.Second, func() (bool, error) {
		v, _ := flyFrame.Locator(`[data-testid="fly-sim-arm-btn"]`).IsVisible()
		return v, nil
	})
	if err := simPage.Locator(`[data-testid="etx-A-arm"]`).Click(); err != nil {
		t.Fatalf("click outer Arm button on Pixel 9: %v", err)
	}
	h.WaitUntil("Outer Arm button flips to Disarm and syncs logo arm state", 5*time.Second, func() (bool, error) {
		txt, _ := simPage.Locator(`[data-testid="etx-A-arm"]`).InnerText()
		pressed, _ := flyFrame.Locator(`[data-testid="fly-sim-arm-btn"]`).GetAttribute("aria-pressed")
		return strings.Contains(txt, "Disarm") && pressed == "true", nil
	})
	if err := simPage.Locator(`[data-testid="etx-A-arm"]`).Click(); err != nil {
		t.Fatalf("click outer Disarm button on Pixel 9: %v", err)
	}
	h.WaitUntil("Outer Disarm button flips back to Arm", 5*time.Second, func() (bool, error) {
		txt, _ := simPage.Locator(`[data-testid="etx-A-arm"]`).InnerText()
		pressed, _ := flyFrame.Locator(`[data-testid="fly-sim-arm-btn"]`).GetAttribute("aria-pressed")
		return strings.Contains(txt, "Arm") && !strings.Contains(txt, "Disarm") && pressed == "false", nil
	})

	// Switch backend to Real mode (`running: false` -> `X-SlapRF-Sim: 0`) and verify Mobile Link's logo
	// immediately stops acting as an arm button (`fly-sim-arm-btn` removed), then restore Sim mode.
	toggleBackendSim := func(run bool) {
		b := `{"running":false}`
		if run {
			b = `{"running":true}`
		}
		sReq, _ := http.NewRequest(http.MethodPatch, h.BaseURL+"/v1/sim", strings.NewReader(b))
		sReq.Header.Set("Content-Type", "application/json")
		if sRes, sErr := http.DefaultClient.Do(sReq); sErr == nil {
			_ = sRes.Body.Close()
		}
	}
	toggleBackendSim(false)
	realCfgReq, _ := http.NewRequest(http.MethodPatch, h.BaseURL+"/v1/radio-link/config", strings.NewReader(`{"enabled":true,"mobileEnabled":true,"allowPilotSelfClaim":true}`))
	realCfgReq.Header.Set("Content-Type", "application/json")
	if r, e := http.DefaultClient.Do(realCfgReq); e == nil {
		_ = r.Body.Close()
	}
	h.WaitUntil("Logo arm button disappears immediately when backend switches to Real mode", 6*time.Second, func() (bool, error) {
		cnt, _ := flyFrame.Locator(`[data-testid="fly-sim-arm-btn"]`).Count()
		return cnt == 0, nil
	})
	toggleBackendSim(true)
	h.WaitUntil("Logo arm button reappears when backend returns to Sim mode", 6*time.Second, func() (bool, error) {
		v, _ := flyFrame.Locator(`[data-testid="fly-sim-arm-btn"]`).IsVisible()
		return v, nil
	})
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-pixel-9-dark.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("pixel 9 screenshot: %v", err)
	}

	// Seed 10 full 4-gate laps (`gateId` 1 -> 2 -> 3 -> 4 -> 1) for Pilot 1 (`FAERRY`) so both
	// My Practice Recent Laps (8 rows with 4 sector splits) and Laps history (10 laps across 2 pages)
	// exercise multi-sector columns and long-list viewport bounding in Portrait and Landscape!
	tsUs := time.Now().UnixMicro() + 1_000_000
	postGateCross := func(gateID int, stepUs int64) {
		tsUs += stepUs
		cBody := fmt.Sprintf(`{"slotIndex":1,"gateId":%d,"timestampUs":%d,"peakRssiDbm":-48}`, gateID, tsUs)
		cReq, _ := http.NewRequest(http.MethodPost, h.BaseURL+"/v1/practice/sessions/current/crossings", strings.NewReader(cBody))
		cReq.Header.Set("Content-Type", "application/json")
		if cRes, cErr := http.DefaultClient.Do(cReq); cErr == nil {
			_ = cRes.Body.Close()
		}
	}
	postGateCross(1, 0) // holeshot
	for lapIdx := 0; lapIdx < 10; lapIdx++ {
		jitter := int64((lapIdx % 4) * 90_000)
		postGateCross(2, 3_400_000+jitter)
		postGateCross(3, 3_550_000)
		postGateCross(4, 3_300_000)
		postGateCross(1, 3_650_000)
	}

	// 3. Switch Device to iPhone 16 Pro (`iphone_16_pro`) -> verify titanium frame, Dynamic Island, iOS platform dataset,
	// bounded Portrait lists (zero outer page scroll), and live Portrait -> Landscape 2-column split layouts!
	selectSimDevice("iphone_16_pro")
	if phraseCount, _ := simPage.Locator(`[data-testid="etx-A-phrase"]`).Count(); phraseCount != 0 {
		t.Fatalf("expected outer ELRS Binding Phrase input to remain omitted on iPhone 16 Pro, got count=%d", phraseCount)
	}
	h.MustBeVisible(simPage.Locator(`[data-testid="etx-A-mobile-rig"][data-device="iphone_16_pro"][data-platform="ios"]`).First(), "iPhone 16 Pro hardware rig")
	h.MustBeVisible(simPage.Locator(`.mrig-dynamic-island`).First(), "iPhone 16 Pro Dynamic Island overlay")
	h.WaitUntil("Mobile Link boots inside iPhone 16 Pro frame with iOS platform dataset", 10*time.Second, func() (bool, error) {
		plat, err := flyFrame.Locator(`html`).GetAttribute("data-sim-platform")
		if err != nil || plat != "ios" {
			return false, nil
		}
		cardVis, _ := flyFrame.Locator(`[data-testid="fly-resume-btn"], [data-testid="fly-continue-as-btn"], [data-testid="fly-prac-main-card"]`).First().IsVisible()
		wAttr, _ := simPage.Locator(`iframe[data-testid="etx-A-fly-iframe"]`).GetAttribute("width")
		return cardVis && wAttr == "393", nil
	})
	if resVis, _ := flyFrame.Locator(`[data-testid="fly-resume-btn"]`).IsVisible(); resVis {
		_ = flyFrame.Locator(`[data-testid="fly-resume-btn"]`).Click()
	} else if contVis, _ := flyFrame.Locator(`[data-testid="fly-continue-as-btn"]`).IsVisible(); contVis {
		_ = flyFrame.Locator(`[data-testid="fly-continue-as-btn"]`).Click()
		h.WaitUntil("Join event visible in iPhone 16 Pro", 5*time.Second, func() (bool, error) {
			v, _ := flyFrame.Locator(`[data-testid="fly-join-event-btn"]`).IsVisible()
			return v, nil
		})
		_ = flyFrame.Locator(`[data-testid="fly-join-event-btn"]`).Click()
	}
	h.WaitUntil("My Practice resumed in iPhone 16 Pro", 6*time.Second, func() (bool, error) {
		v, _ := flyFrame.Locator(`[data-testid="fly-prac-main-card"]`).IsVisible()
		return v, nil
	})
	h.WaitUntil("Recent laps populated in iPhone 16 Pro Portrait without outer page overflow", 6*time.Second, func() (bool, error) {
		rowCnt, _ := flyFrame.Locator(`[data-testid="fly-prac-recent-card"] .fly-laps-row`).Count()
		if rowCnt < 8 {
			return false, nil
		}
		shellBox, err1 := flyFrame.Locator(`[data-testid="fly-shell"]`).BoundingBox()
		dockBox, err2 := flyFrame.Locator(`[data-testid="fly-bottom-ribbon"]`).BoundingBox()
		recentBox, err3 := flyFrame.Locator(`[data-testid="fly-prac-recent-card"]`).BoundingBox()
		if err1 != nil || err2 != nil || err3 != nil || shellBox == nil || dockBox == nil || recentBox == nil {
			return false, nil
		}
		return shellBox.Height <= 853 && (recentBox.Y+recentBox.Height) <= dockBox.Y+2, nil
	})
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-iphone-16-pro-dark.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("iphone 16 pro screenshot: %v", err)
	}

	// Rotate iPhone 16 Pro to Landscape -> verify iframe dimensions swap to 852x393 in place,
	// My Practice arranges Hero/Stats/Buttons on the left and Recent Laps on the right (2-column split),
	// and all non-Settings/About tabs fit strictly inside 393px height with inner list scrolling!
	if err := simPage.Locator(`[data-testid="etx-A-orient-landscape"]`).Click(); err != nil {
		t.Fatalf("click Landscape orientation: %v", err)
	}
	h.WaitUntil("iPhone 16 Pro rotates to 852x393 landscape with side-by-side 2-column My Practice split", 6*time.Second, func() (bool, error) {
		wAttr, _ := simPage.Locator(`iframe[data-testid="etx-A-fly-iframe"]`).GetAttribute("width")
		hAttr, _ := simPage.Locator(`iframe[data-testid="etx-A-fly-iframe"]`).GetAttribute("height")
		orient, _ := flyFrame.Locator(`html`).GetAttribute("data-sim-orientation")
		if wAttr != "852" || hAttr != "393" || orient != "landscape" {
			return false, nil
		}
		primBox, err1 := flyFrame.Locator(`.fly-prac-split > .fly-split-primary`).BoundingBox()
		secBox, err2 := flyFrame.Locator(`.fly-prac-split > .fly-split-secondary`).BoundingBox()
		shellBox, err3 := flyFrame.Locator(`[data-testid="fly-shell"]`).BoundingBox()
		if err1 != nil || err2 != nil || err3 != nil || primBox == nil || secBox == nil || shellBox == nil {
			return false, nil
		}
		sideBySide := (primBox.X+primBox.Width) <= (secBox.X+4) && (secBox.Y-primBox.Y) < 12 && (primBox.Y-secBox.Y) < 12
		return sideBySide && shellBox.Height <= 394, nil
	})
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-iphone-16-pro-landscape-dark.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("iphone 16 pro landscape screenshot: %v", err)
	}

	// Verify Channels (`4x2` grid), Laps (bounded card + inner scroll + pinned pager), Profile (2-column split),
	// and Settings (`is-page-scroll`) in Landscape on iPhone 16 Pro (852x393)!
	if err := flyFrame.Locator(`[data-testid="fly-tab-channels"]`).Click(); err != nil {
		t.Fatalf("open Channels tab in landscape: %v", err)
	}
	h.WaitUntil("Channels 4x2 grid fits 852x393 landscape without overflow", 5*time.Second, func() (bool, error) {
		vis, _ := flyFrame.Locator(`[data-testid="fly-prac-channels-card"]`).IsVisible()
		shellBox, _ := flyFrame.Locator(`[data-testid="fly-shell"]`).BoundingBox()
		r8Box, _ := flyFrame.Locator(`[data-testid="fly-pick-ch-R8"]`).BoundingBox()
		dockBox, _ := flyFrame.Locator(`[data-testid="fly-bottom-ribbon"]`).BoundingBox()
		return vis && shellBox != nil && r8Box != nil && dockBox != nil &&
			shellBox.Height <= 394 && (r8Box.Y+r8Box.Height) <= dockBox.Y+2, nil
	})
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-iphone-16-pro-landscape-channels.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("iphone 16 pro landscape channels screenshot: %v", err)
	}

	if err := flyFrame.Locator(`[data-testid="fly-tab-laps"]`).Click(); err != nil {
		t.Fatalf("open Laps tab in landscape: %v", err)
	}
	h.WaitUntil("10-row Laps page renders as 1 centered widescreen Lua continuous-scroll table (5 visible rows, no pager, no 2-col split) in 852x393 landscape", 5*time.Second, func() (bool, error) {
		histBox, _ := flyFrame.Locator(`[data-testid="fly-prac-hist-card"]`).BoundingBox()
		splitCnt, _ := flyFrame.Locator(`[data-testid="fly-laps-split-2col"]`).Count()
		pagerCnt, _ := flyFrame.Locator(`[data-testid="fly-prac-hist-card"] .fly-pager`).Count()
		rowCnt, _ := flyFrame.Locator(`[data-testid="fly-prac-hist-card"] .fly-laps-row`).Count()
		scrollBox, _ := flyFrame.Locator(`[data-testid="fly-prac-hist-card"] [data-fly-scroll="fly-hist-lap"]`).BoundingBox()
		dockBox, _ := flyFrame.Locator(`[data-testid="fly-bottom-ribbon"]`).BoundingBox()
		if histBox == nil || dockBox == nil || scrollBox == nil {
			return false, nil
		}
		return splitCnt == 0 && pagerCnt == 0 && rowCnt == 10 &&
			scrollBox.Height >= 155 &&
			histBox.Width >= 555 && histBox.Width <= 665 &&
			(histBox.Y+histBox.Height) <= dockBox.Y+2, nil
	})
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-iphone-16-pro-landscape-laps.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("iphone 16 pro landscape laps screenshot: %v", err)
	}
	// Scroll the continuous Lua table to the bottom (Lap 1) -> `Clear all` swaps automatically to `Top`!
	if _, err := flyFrame.Locator(`[data-testid="fly-prac-hist-card"] [data-fly-scroll="fly-hist-lap"]`).Evaluate(`el => { el.scrollTop = el.scrollHeight; }`, nil); err != nil {
		t.Fatalf("scroll Laps table in landscape: %v", err)
	}
	h.WaitUntil("Scrolling continuous Laps table down reveals Lap 1 and swaps Clear all to Top pill", 5*time.Second, func() (bool, error) {
		topVis, _ := flyFrame.Locator(`[data-testid="fly-prac-hist-card"] [data-fly-hist-top]`).IsVisible()
		lap1Vis, _ := flyFrame.Locator(`[data-testid="fly-hist-lap-1"]`).IsVisible()
		return topVis && lap1Vis, nil
	})
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-iphone-16-pro-landscape-laps-scrolled.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("iphone 16 pro landscape scrolled laps screenshot: %v", err)
	}
	// Tap `Top` button -> returns immediately to scrollTop === 0 (Lap 10 visible) and swaps `Top` back to `Clear all`!
	if err := flyFrame.Locator(`[data-testid="fly-prac-hist-card"] [data-fly-hist-top]`).Click(); err != nil {
		t.Fatalf("click Top button on Laps table in landscape: %v", err)
	}
	h.WaitUntil("Clicking Top returns Laps scroll container to scrollTop 0 and restores Clear all pill", 5*time.Second, func() (bool, error) {
		stVal, errS := flyFrame.Locator(`[data-testid="fly-prac-hist-card"] [data-fly-scroll="fly-hist-lap"]`).Evaluate(`el => el.scrollTop`, nil)
		clearVis, _ := flyFrame.Locator(`[data-testid="fly-prac-hist-card"] [data-fly-clear-own-laps]`).IsVisible()
		lap10Vis, _ := flyFrame.Locator(`[data-testid="fly-hist-lap-10"]`).IsVisible()
		if errS != nil {
			return false, nil
		}
		var topNum float64
		switch v := stVal.(type) {
		case int:
			topNum = float64(v)
		case float64:
			topNum = v
		default:
			topNum = 999
		}
		return topNum == 0 && clearVis && lap10Vis, nil
	})

	if err := flyFrame.Locator(`[data-testid="fly-tab-profile"]`).Click(); err != nil {
		t.Fatalf("open Profile tab in landscape: %v", err)
	}
	h.WaitUntil("Profile keeps action buttons below the profile card in 852x393 landscape", 5*time.Second, func() (bool, error) {
		cardBox, _ := flyFrame.Locator(`[data-testid="fly-profile-card"]`).BoundingBox()
		btnBox, _ := flyFrame.Locator(`[data-testid="fly-checkout-btn"]`).BoundingBox()
		return cardBox != nil && btnBox != nil && btnBox.Y >= (cardBox.Y+cardBox.Height-2), nil
	})
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-iphone-16-pro-landscape-profile.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("iphone 16 pro landscape profile screenshot: %v", err)
	}
	// Open "Not me" -> "Find existing" in iPhone 16 Pro Landscape and focus search to verify iOS landscape virtual keyboard!
	_ = flyFrame.Locator(`[data-testid="fly-checkout-btn"]`).Click()
	h.WaitUntil("Not me button visible on profile confirm in iPhone landscape", 5*time.Second, func() (bool, error) {
		v, _ := flyFrame.Locator(`[data-testid="fly-not-me-btn"]`).IsVisible()
		return v, nil
	})
	_ = flyFrame.Locator(`[data-testid="fly-not-me-btn"]`).Click()
	h.WaitUntil("Search input visible in iPhone landscape", 5*time.Second, func() (bool, error) {
		v, _ := flyFrame.Locator(`#fly-claim-search`).IsVisible()
		return v, nil
	})
	_ = flyFrame.Locator(`#fly-claim-search`).Click()
	h.WaitUntil("iOS landscape virtual keyboard opens and shrinks viewport above keyboard", 5*time.Second, func() (bool, error) {
		vkBox, err1 := flyFrame.Locator(`[data-testid="fly-vk-chassis"][data-vk-platform="ios"]`).BoundingBox()
		inpBox, err2 := flyFrame.Locator(`#fly-claim-search`).BoundingBox()
		return err1 == nil && err2 == nil && vkBox != nil && inpBox != nil && (inpBox.Y+inpBox.Height) <= vkBox.Y, nil
	})
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-iphone-16-pro-landscape-keyboard-dark.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("iphone 16 pro landscape keyboard screenshot: %v", err)
	}
	_ = flyFrame.Locator(`[data-testid="fly-vk-dismiss"]`).Click()
	_ = flyFrame.Locator(`[data-testid="fly-back-btn"]`).Click()
	h.WaitUntil("Continue as button visible after back in iPhone landscape", 5*time.Second, func() (bool, error) {
		v, _ := flyFrame.Locator(`[data-testid="fly-continue-as-btn"]`).IsVisible()
		return v, nil
	})
	_ = flyFrame.Locator(`[data-testid="fly-continue-as-btn"]`).Click()
	h.WaitUntil("Join practice visible in iPhone landscape", 5*time.Second, func() (bool, error) {
		v, _ := flyFrame.Locator(`[data-testid="fly-join-event-btn"]`).IsVisible()
		return v, nil
	})
	_ = flyFrame.Locator(`[data-testid="fly-join-event-btn"]`).Click()
	h.WaitUntil("Back on My Practice in iPhone landscape", 5*time.Second, func() (bool, error) {
		v, _ := flyFrame.Locator(`[data-testid="fly-prac-main-card"]`).IsVisible()
		return v, nil
	})

	if err := flyFrame.Locator(`[data-testid="fly-tab-settings"]`).Click(); err != nil {
		t.Fatalf("open Settings tab in landscape: %v", err)
	}
	h.WaitUntil("Settings enables is-page-scroll and shows single-column setting descriptions in landscape", 5*time.Second, func() (bool, error) {
		cls, _ := flyFrame.Locator(`[data-testid="fly-shell"]`).GetAttribute("class")
		subVis, _ := flyFrame.Locator(`[data-testid="fly-settings-card"] .fly-settings-sub`).First().IsVisible()
		return strings.Contains(cls, "is-page-scroll") && subVis, nil
	})
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-iphone-16-pro-landscape-settings.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("iphone 16 pro landscape settings screenshot: %v", err)
	}
	_ = flyFrame.Locator(`[data-testid="fly-tab-practice"]`).Click()

	// Switch back to Portrait and test iPad Air (`ipad_air`) in Light theme!
	if err := simPage.Locator(`[data-testid="etx-A-orient-portrait"]`).Click(); err != nil {
		t.Fatalf("click Portrait orientation: %v", err)
	}
	selectSimDevice("ipad_air")
	if err := simPage.Locator(`[data-act="toggle-theme"]`).Click(); err != nil {
		t.Fatalf("toggle Light theme in Link Sim: %v", err)
	}
	h.WaitUntil("iPad Air tablet frame renders at 820x1180 in Light theme", 10*time.Second, func() (bool, error) {
		wAttr, _ := simPage.Locator(`iframe[data-testid="etx-A-fly-iframe"]`).GetAttribute("width")
		form, _ := flyFrame.Locator(`html`).GetAttribute("data-sim-form")
		theme, _ := flyFrame.Locator(`html`).GetAttribute("data-theme")
		cardVis, _ := flyFrame.Locator(`[data-testid="fly-resume-btn"], [data-testid="fly-continue-as-btn"], [data-testid="fly-prac-main-card"]`).First().IsVisible()
		return cardVis && wAttr == "820" && form == "tablet" && theme == "light", nil
	})
	if resVis, _ := flyFrame.Locator(`[data-testid="fly-resume-btn"]`).IsVisible(); resVis {
		_ = flyFrame.Locator(`[data-testid="fly-resume-btn"]`).Click()
		h.WaitUntil("My Practice resumed in iPad Air", 6*time.Second, func() (bool, error) {
			v, _ := flyFrame.Locator(`[data-testid="fly-prac-main-card"]`).IsVisible()
			return v, nil
		})
	}
	if scaleAttr, _ := simPage.Locator(`[data-mobile-scaler="A"]`).GetAttribute("data-scale"); scaleAttr != "1" {
		t.Fatalf("expected iPad Air to render at 1:1 native scale (data-scale=1) on desktop, got %q", scaleAttr)
	}
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-ipad-air-light.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("ipad air light screenshot: %v", err)
	}

	// 4. Verify the live simulated mobile device (`cid=fly-sim-A`) shows smartphone icon (`fly` or `both`) in Race Director's Pilot Link view!
	// (Re-open #/radio-link in case step 2's temporary switch to Real mode before enabling Real Radio Link triggered AppShell's #/setup guard.)
	if !strings.HasSuffix(h.Page.URL(), "#/radio-link") {
		if _, err := h.Page.Goto(h.BaseURL + "/#/radio-link"); err != nil {
			t.Fatalf("re-open #/radio-link: %v", err)
		}
	}
	h.WaitUntil("Pilot Link table lists active simulated mobile device icon", 8*time.Second, func() (bool, error) {
		vis, err := h.Page.Locator(`tr[data-rl-row] [data-rl-device="fly"], tr[data-rl-row] [data-rl-device="both"]`).First().IsVisible()
		return vis && err == nil, nil
	})
	h.MilestoneScreenshot("pilot-link-live-sim-device")

	// 5. Verify Google Pixel 9 Landscape Android Gboard (borderless Material You keys, q1..p0 superscripts, compact pills)
	selectSimDevice("pixel_9")
	if err := simPage.Locator(`[data-testid="etx-A-orient-landscape"]`).Click(); err != nil {
		t.Fatalf("switch Pixel 9 to Landscape: %v", err)
	}
	if err := simPage.Locator(`[data-testid="etx-A-wipe"]`).Click(); err != nil {
		t.Fatalf("open wipe modal on Pixel 9: %v", err)
	}
	h.MustBeVisible(simPage.Locator(`[data-testid="etx-wipe-confirm"]`), "Wipe confirm button")
	if err := simPage.Locator(`[data-testid="etx-wipe-confirm"]`).Click(); err != nil {
		t.Fatalf("confirm wipe Pixel 9 for UID entry Gboard test: %v", err)
	}
	h.WaitUntil("Pixel 9 landscape UID entry visible", 5*time.Second, func() (bool, error) {
		wAttr, _ := simPage.Locator(`iframe[data-testid="etx-A-fly-iframe"]`).GetAttribute("width")
		vis, _ := flyFrame.Locator(`[data-testid="fly-phrase-input"]`).IsVisible()
		return wAttr == "915" && vis, nil
	})
	_ = flyFrame.Locator(`[data-testid="fly-phrase-input"]`).Click()
	h.WaitUntil("Pixel 9 landscape Gboard opens cleanly below phrase input", 5*time.Second, func() (bool, error) {
		vkBox, err1 := flyFrame.Locator(`[data-testid="fly-vk-chassis"][data-vk-platform="android"]`).BoundingBox()
		inpBox, err2 := flyFrame.Locator(`[data-testid="fly-phrase-input"]`).BoundingBox()
		spaceBox, err3 := flyFrame.Locator(`[data-testid="fly-vk-space"]`).BoundingBox()
		return err1 == nil && err2 == nil && err3 == nil && vkBox != nil && inpBox != nil && spaceBox != nil &&
			(inpBox.Y+inpBox.Height) <= vkBox.Y && spaceBox.Width <= 360, nil
	})
	if _, err := simPage.Screenshot(playwright.PageScreenshotOptions{
		Path:     playwright.String(fmt.Sprintf("%s/link-sim-pixel-9-landscape-gboard-light.png", h.TestDir)),
		FullPage: playwright.Bool(true),
	}); err != nil {
		t.Fatalf("pixel 9 landscape gboard light screenshot: %v", err)
	}
}

func TestComponent_MobilePipOverlayAndOrientation(t *testing.T) {
	h := NewHarness(t)
	h.BootClean("#/setup")

	// Start with Mobile Link enabled via Settings UI switch (or toggle off -> on before mounting PiP so no initial 403 console.error fires)
	if _, err := h.Page.Evaluate(`async () => {
		await fetch("/v1/radio-link/config", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ enabled: false, mobileEnabled: false, allowPilotSelfClaim: true }),
		});
	}`); err != nil {
		t.Fatalf("disable mobile link: %v", err)
	}
	if _, err := h.Page.Reload(); err != nil {
		t.Fatalf("reload setup: %v", err)
	}

	// Toggle Mobile Link ON via Settings UI switch (matching Video 1 Step 1 Beat 1!)
	sw := h.Page.Locator(`[data-slot="radio-link"] label.switch:has(input[name="mobile_link_enabled"])`).First()
	h.MustBeVisible(sw, "Mobile Link switch in Settings")
	if err := sw.Click(); err != nil {
		t.Fatalf("click mobile_link_enabled switch: %v", err)
	}

	// Mount Mobile PiP overlay (iPhone 16 Pro, hidden, freshBoot: true) using /link/sim.js
	if _, err := h.Page.Evaluate(`async () => {
		window.__SLAPRF_EDGETX_PIP_CONFIG = {
			formFactor: "iphone_16_pro",
			orientation: "portrait",
			label: "iPhone 16 Pro · Mobile Link",
			corner: "bottom-left",
			initialState: "hidden",
			hideSimHud: true,
			freshBoot: true,
			targetUrl: "",
		};
		await new Promise((resolve, reject) => {
			const s = document.createElement("script");
			s.src = "/link/sim.js";
			s.onload = () => resolve(true);
			s.onerror = () => reject(new Error("failed to load /link/sim.js"));
			document.head.appendChild(s);
		});
		const deadline = performance.now() + 8000;
		while (performance.now() < deadline) {
			const root = document.getElementById("slaprf-tx16s-pip-root");
			if (root && root.dataset.vmReady === "1") return true;
			await new Promise((r) => setTimeout(r, 40));
		}
		throw new Error("PiP overlay did not report vmReady=1");
	}`); err != nil {
		t.Fatalf("mount mobile PiP overlay: %v", err)
	}

	// Expand Mobile PiP overlay, enter binding phrase 'novafpv', and submit
	if _, err := h.Page.Evaluate(`() => window.__slaprfRadioOverlay.expand()`); err != nil {
		t.Fatalf("expand mobile PiP: %v", err)
	}
	flyFrame := h.Page.FrameLocator(`iframe[data-testid="etx-A-fly-iframe"]`)
	inp := flyFrame.Locator(`[data-testid="fly-phrase-input"]`).First()
	h.MustBeVisible(inp, "fly-phrase-input inside mobile PiP")
	if err := inp.Click(); err != nil {
		t.Fatalf("click fly-phrase-input: %v", err)
	}
	for _, ch := range "novafpv" {
		if err := flyFrame.Locator(fmt.Sprintf(`[data-testid="fly-vk-key-%c"]`, ch)).Click(); err != nil {
			t.Fatalf("tap vk key %c: %v", ch, err)
		}
	}
	if err := flyFrame.Locator(`[data-testid="fly-vk-dismiss"]`).Click(); err != nil {
		t.Fatalf("dismiss vk: %v", err)
	}
	if err := flyFrame.Locator(`[data-testid="fly-signin-submit"]`).Click(); err != nil {
		t.Fatalf("click fly-signin-submit: %v", err)
	}

	h.WaitUntil("Unified profile search-or-create card appears after enabling Mobile Link and submitting phrase", 6*time.Second, func() (bool, error) {
		vis, _ := flyFrame.Locator(`[data-testid="fly-claim-roster-card"]`).IsVisible()
		return vis, nil
	})

	// Verify dynamic Portrait -> Landscape rotation updates PiP geometry cleanly
	if _, err := h.Page.Evaluate(`() => window.__slaprfRadioOverlay.setOrientation("landscape")`); err != nil {
		t.Fatalf("rotate mobile PiP to landscape: %v", err)
	}
	h.WaitUntil("Mobile PiP rotates to 852x393 landscape", 5*time.Second, func() (bool, error) {
		wAttr, _ := h.Page.Locator(`iframe[data-testid="etx-A-fly-iframe"]`).GetAttribute("width")
		orient, _ := h.Page.Locator(`#slaprf-tx16s-pip-root`).GetAttribute("data-pip-orient")
		return wAttr == "852" && orient == "landscape", nil
	})
}
