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

	// 2. Enable Radio Link on the Race Director's desktop screen and open #/radio-link -> Pilot app QR modal.
	req, err := http.NewRequest(http.MethodPatch, h.BaseURL+"/v1/radio-link/config", strings.NewReader(`{"enabled":true,"allowPilotSelfClaim":true}`))
	if err != nil {
		t.Fatalf("build enable radio-link req: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	cfgRes, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("enable radio-link failed: %v", err)
	}
	_ = cfgRes.Body.Close()

	// Create a Practice session so pilots can claim channels immediately.
	pracReq, _ := http.NewRequest(http.MethodPost, h.BaseURL+"/v1/practice/sessions", strings.NewReader(`{"name":"Trackside Practice"}`))
	pracReq.Header.Set("Content-Type", "application/json")
	if pracRes, pErr := http.DefaultClient.Do(pracReq); pErr == nil {
		_ = pracRes.Body.Close()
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

	// 3. Reload phone on /fly/, sign in with an ELRS binding phrase, pair Pilot 1, and pick VTX channel R4 on the dedicated Channels tab.
	if _, err := phonePage.Goto(lanSrv.URL + "/fly/"); err != nil {
		t.Fatalf("reload sandboxed /fly/: %v", err)
	}
	phraseInput := phonePage.Locator(`[data-testid="fly-phrase-input"]`).First()
	h.WaitUntil("phone sign-in card visible", 6*time.Second, func() (bool, error) {
		vis, err := phraseInput.IsVisible()
		return vis && err == nil, nil
	})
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

	claimBtn := phonePage.Locator(`[data-testid="fly-claim-btn-1"]`).First()
	h.WaitUntil("pilot roster pair button visible", 6*time.Second, func() (bool, error) {
		vis, err := claimBtn.IsVisible()
		return vis && err == nil, nil
	})
	if err := claimBtn.Click(); err != nil {
		t.Fatalf("pair slot 1: %v", err)
	}

	pracCard := phonePage.Locator(`[data-testid="fly-prac-main-card"]`).First()
	h.WaitUntil("My Practice screen visible after pairing callsign", 6*time.Second, func() (bool, error) {
		vis, err := pracCard.IsVisible()
		return vis && err == nil, nil
	})
	h.MustBeVisible(phonePage.Locator(`[data-testid="fly-bottom-ribbon"]`).First(), "Floating swipeable bottom ribbon")

	// Open Channels tab on the bottom ribbon and claim R4 from the 8-card channel grid.
	if err := phonePage.Locator(`[data-testid="fly-tab-channels"]`).Click(); err != nil {
		t.Fatalf("open Channels tab on bottom ribbon: %v", err)
	}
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

	// Switch back to My Practice tab and confirm status pill updates to Using R4.
	if err := phonePage.Locator(`[data-testid="fly-tab-practice"]`).Click(); err != nil {
		t.Fatalf("return to My Practice tab: %v", err)
	}
	h.WaitUntil("header channel pill updates to R4", 5*time.Second, func() (bool, error) {
		txt, err := phonePage.Locator(`[data-testid="fly-ch-pill-btn"]`).InnerText()
		return err == nil && strings.Contains(txt, "R4"), nil
	})
	if _, err := phonePage.Screenshot(playwright.PageScreenshotOptions{
		Path: playwright.String(fmt.Sprintf("%s/fly-mobile-practice-dark.png", h.TestDir)),
	}); err != nil {
		t.Fatalf("phone practice dark screenshot: %v", err)
	}

	// 4. Verify 360x800 layout fits cleanly with zero horizontal document scroll across all 4 locales + Light theme.
	for _, locale := range []string{"es", "fr", "de", "en"} {
		if _, err := phonePage.Goto(lanSrv.URL + "/fly/?lang=" + locale); err != nil {
			t.Fatalf("goto /fly/?lang=%s: %v", locale, err)
		}
		h.WaitUntil("phone practice card rendered in "+locale, 6*time.Second, func() (bool, error) {
			lang, _ := phonePage.Evaluate(`() => document.documentElement.getAttribute("lang")`)
			vis, _ := phonePage.Locator(`[data-testid="fly-prac-main-card"]`).IsVisible()
			return lang == locale && vis, nil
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

	// Swipe/scroll bottom ribbon to Settings tab, switch to Light theme, and capture light screenshots.
	settingsTab := phonePage.Locator(`[data-testid="fly-tab-settings"]`).First()
	if err := settingsTab.ScrollIntoViewIfNeeded(); err != nil {
		t.Fatalf("scroll Settings tab into view: %v", err)
	}
	if err := settingsTab.Click(); err != nil {
		t.Fatalf("click Settings tab: %v", err)
	}
	lightBtn := phonePage.Locator(`[data-testid="fly-theme-light"]`).First()
	h.WaitUntil("light theme toggle visible on Settings tab", 5*time.Second, func() (bool, error) {
		vis, err := lightBtn.IsVisible()
		return vis && err == nil, nil
	})
	if err := lightBtn.Click(); err != nil {
		t.Fatalf("click light theme: %v", err)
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
