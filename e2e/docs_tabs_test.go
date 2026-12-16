//go:build e2e

package e2e_test

import (
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/mxschmitt/playwright-go"
)

func pageHasText(s string) playwright.PageLocatorOptions {
	return playwright.PageLocatorOptions{HasText: s}
}

func locHasText(s string) playwright.LocatorLocatorOptions {
	return playwright.LocatorLocatorOptions{HasText: s}
}

func TestDocs_ModeAndTabUrlPersistenceAcrossRefresh(t *testing.T) {
	h := NewHarnessWithOptions(t, HarnessOptions{StaticDemoMode: true})

	mustSelectedTab := func(tablistIdx int, want string) {
		t.Helper()
		tablist := h.Page.Locator(`[role="tablist"]`).Nth(tablistIdx)
		got, err := tablist.Locator(`.hextra-tabs-toggle[data-state="selected"]`).InnerText()
		if err != nil {
			t.Fatalf("read selected tab in tablist %d: %v", tablistIdx, err)
		}
		if strings.TrimSpace(got) != want {
			t.Fatalf("tablist %d selected tab = %q, want %q (url=%s)", tablistIdx, strings.TrimSpace(got), want, h.Page.URL())
		}
	}

	mustURLState := func(wantParams map[string]string, wantHash string) {
		t.Helper()
		parsed, err := url.Parse(h.Page.URL())
		if err != nil {
			t.Fatalf("parse page URL %q: %v", h.Page.URL(), err)
		}
		q := parsed.Query()
		if len(q) != len(wantParams) {
			t.Fatalf("URL query params = %v, want %v (full=%s)", q, wantParams, h.Page.URL())
		}
		for k, wantV := range wantParams {
			if q.Get(k) != wantV {
				t.Fatalf("URL query param %q = %q, want %q (full=%s)", k, q.Get(k), wantV, h.Page.URL())
			}
		}
		if parsed.Fragment != wantHash {
			t.Fatalf("URL #anchor = %q, want %q (full=%s)", parsed.Fragment, wantHash, h.Page.URL())
		}
	}

	waitForHash := func(wantHash string) {
		t.Helper()
		deadline := time.Now().Add(3 * time.Second)
		for time.Now().Before(deadline) {
			parsed, err := url.Parse(h.Page.URL())
			if err == nil && parsed.Fragment == wantHash {
				return
			}
			time.Sleep(25 * time.Millisecond)
		}
		t.Fatalf("timed out waiting for URL #anchor=%q, got %s", wantHash, h.Page.URL())
	}

	// 1. Radio Sweeps & TDMA: ?<section-anchor>=<tab-slug> + independent #anchor preservation + first-tab explicit param.
	if _, err := h.Page.Goto(h.BaseURL + "/docs/timing-accuracy/radio-sweeps/"); err != nil {
		t.Fatalf("goto radio-sweeps: %v", err)
	}
	mustSelectedTab(0, "Bluetooth Mode")
	mustURLState(map[string]string{}, "")

	const radioSection = "how-the-radio-splits-each-20-ms-cycle"
	if err := h.Page.Locator(`.hextra-tabs-toggle`, pageHasText("Wi-Fi Mode")).Click(); err != nil {
		t.Fatalf("click Wi-Fi Mode: %v", err)
	}
	mustURLState(map[string]string{radioSection: "wifi-mode"}, radioSection)
	if _, err := h.Page.Reload(); err != nil {
		t.Fatalf("reload radio-sweeps wifi-mode: %v", err)
	}
	mustSelectedTab(0, "Wi-Fi Mode")

	// Clicking a TOC anchor swaps ONLY #anchor and preserves the section's tab query parameter.
	if err := h.Page.Locator(`.hextra-toc a[href="#spoke-time-division-tdma"]`).Click(); err != nil {
		t.Fatalf("click TOC anchor #spoke-time-division-tdma: %v", err)
	}
	mustURLState(map[string]string{radioSection: "wifi-mode"}, "spoke-time-division-tdma")

	// Clicking USB Mode updates both that section's tab parameter AND updates #anchor to that tab's section.
	if err := h.Page.Locator(`.hextra-tabs-toggle`, pageHasText("USB Mode")).Click(); err != nil {
		t.Fatalf("click USB Mode: %v", err)
	}
	mustURLState(map[string]string{radioSection: "usb-mode"}, radioSection)
	if _, err := h.Page.Reload(); err != nil {
		t.Fatalf("reload radio-sweeps usb-mode + anchor: %v", err)
	}
	mustSelectedTab(0, "USB Mode")
	mustURLState(map[string]string{radioSection: "usb-mode"}, radioSection)

	// Clicking the first tab (Bluetooth Mode) explicitly writes bluetooth-mode in the URL too.
	if err := h.Page.Locator(`.hextra-tabs-toggle`, pageHasText("Bluetooth Mode")).Click(); err != nil {
		t.Fatalf("click Bluetooth Mode: %v", err)
	}
	mustURLState(map[string]string{radioSection: "bluetooth-mode"}, radioSection)

	// 2. Architecture & Modes: ?hub-connection-modes=<tab-slug>#hub-connection-modes across all 5 tabs.
	if _, err := h.Page.Goto(h.BaseURL + "/docs/getting-started/architecture/"); err != nil {
		t.Fatalf("goto architecture: %v", err)
	}
	for _, tc := range []struct {
		label string
		slug  string
	}{
		{"Wi-Fi Hotspot Mode", "wifi-hotspot-mode"},
		{"Wi-Fi Network Mode", "wifi-network-mode"},
		{"USB Mode", "usb-mode"},
		{"PoE Network Mode", "poe-network-mode"},
		{"Bluetooth Mode", "bluetooth-mode"},
	} {
		if err := h.Page.Locator(`.hextra-tabs-toggle`, pageHasText(tc.label)).Click(); err != nil {
			t.Fatalf("click %s: %v", tc.label, err)
		}
		mustURLState(map[string]string{"hub-connection-modes": tc.slug}, "hub-connection-modes")
		if _, err := h.Page.Reload(); err != nil {
			t.Fatalf("reload architecture (%s): %v", tc.label, err)
		}
		mustSelectedTab(0, tc.label)
	}

	// 3. Third-Party Timers: clicking any tab inside a section updates both ?<section>=<tab> and #<section>.
	if _, err := h.Page.Goto(h.BaseURL + "/docs/journeys/third-party-timers/"); err != nil {
		t.Fatalf("goto third-party-timers: %v", err)
	}
	if err := h.Page.Locator(`.hextra-tabs-toggle`, pageHasText("FPVGate (USB Net)")).Click(); err != nil {
		t.Fatalf("click FPVGate (USB Net): %v", err)
	}
	mustURLState(map[string]string{"fpvgate-setup": "fpvgate-usb-net"}, "fpvgate-setup")

	// Scroll down into RotorHazard Setup: #rotorhazard-setup updates automatically while keeping ?fpvgate-setup=fpvgate-usb-net.
	if _, err := h.Page.Evaluate(`() => {
		const h = document.querySelector('[data-hextra-search-id="rotorhazard-setup"]');
		const rect = h.getBoundingClientRect();
		window.dispatchEvent(new WheelEvent("wheel", { deltaY: 120 }));
		window.scrollTo(0, window.scrollY + rect.top - 72);
	}`); err != nil {
		t.Fatalf("scroll to rotorhazard-setup: %v", err)
	}
	waitForHash("rotorhazard-setup")
	mustURLState(map[string]string{"fpvgate-setup": "fpvgate-usb-net"}, "rotorhazard-setup")

	// Select RotorHazard (USB) (#rotorhazard-setup) and then LapRF 8-Way (Network) (updates #anchor to #laprf-8-way-setup!).
	if err := h.Page.Locator(`.hextra-tabs-toggle`, pageHasText("RotorHazard (USB)")).Click(); err != nil {
		t.Fatalf("click RotorHazard (USB): %v", err)
	}
	mustURLState(map[string]string{
		"fpvgate-setup":     "fpvgate-usb-net",
		"rotorhazard-setup": "rotorhazard-usb",
	}, "rotorhazard-setup")
	if err := h.Page.Locator(`.hextra-tabs-toggle`, pageHasText("LapRF 8-Way (USB)")).Click(); err != nil {
		t.Fatalf("click LapRF 8-Way (USB): %v", err)
	}
	if err := h.Page.Locator(`.hextra-tabs-toggle`, pageHasText("LapRF 8-Way (Network)")).Click(); err != nil {
		t.Fatalf("click LapRF 8-Way (Network): %v", err)
	}
	wantThreeSections := map[string]string{
		"fpvgate-setup":     "fpvgate-usb-net",
		"rotorhazard-setup": "rotorhazard-usb",
		"laprf-8-way-setup": "laprf-8-way-network",
	}
	mustURLState(wantThreeSections, "laprf-8-way-setup")

	// Reload: all 3 independent sections preserve their selected tabs AND #laprf-8-way-setup stays intact!
	if _, err := h.Page.Reload(); err != nil {
		t.Fatalf("reload third-party-timers: %v", err)
	}
	mustSelectedTab(0, "FPVGate (USB Net)")
	mustSelectedTab(1, "RotorHazard (USB)")
	mustSelectedTab(2, "LapRF 8-Way (Network)")
	mustURLState(wantThreeSections, "laprf-8-way-setup")

	// Scroll back to top: #anchor clears while all 3 section tab params remain preserved, and scroll-spy does NOT flash headings.
	if _, err := h.Page.Evaluate(`() => {
		window.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
		window.scrollTo(0, 0);
	}`); err != nil {
		t.Fatalf("scroll to top: %v", err)
	}
	waitForHash("")
	mustURLState(wantThreeSections, "")
	if count, err := h.Page.Locator(`.content .is-anchor-target`).Count(); err != nil || count != 0 {
		t.Fatalf("expected 0 .is-anchor-target headings during passive scroll, got %d (err=%v)", count, err)
	}

	// Clicking the bottom section anchor (#laprf-8-way-emulator) frames the ENTIRE section (heading + paragraph)
	// in .doc-section-spotlight-box and dims the rest of the page.
	if err := h.Page.Locator(`.hextra-toc a[href="#laprf-8-way-emulator"]`).Click(); err != nil {
		t.Fatalf("click TOC #laprf-8-way-emulator: %v", err)
	}
	mustURLState(wantThreeSections, "laprf-8-way-emulator")
	h.MustBeVisible(h.Page.Locator(`h2[data-hextra-search-id="laprf-8-way-emulator"].is-anchor-target`), "Bottom anchor target heading")
	h.MustBeVisible(h.Page.Locator(`.doc-section-spotlight-layer.is-visible .doc-section-spotlight-box`), "Section spotlight cutout box")
	spansSection, err := h.Page.Evaluate(`() => {
		const box = document.querySelector(".doc-section-spotlight-box");
		const h = document.querySelector('h2[data-hextra-search-id="laprf-8-way-emulator"]');
		const p = h && h.nextElementSibling;
		if (!box || !h || !p) return false;
		const bRect = box.getBoundingClientRect();
		const pRect = p.getBoundingClientRect();
		return bRect.bottom >= pRect.bottom && bRect.height > pRect.height + 24;
	}`)
	if err != nil || spansSection != true {
		t.Fatalf("expected spotlight box to enclose both heading and section paragraph, got %v (err=%v)", spansSection, err)
	}

	// Clicking a heading's # permalink (.subheading-anchor) copies the full deep-link URL to the clipboard,
	// renders the "✓ Copied" state (.is-copied), and activates the section spotlight.
	if err := h.Ctx.GrantPermissions([]string{"clipboard-read", "clipboard-write"}); err != nil {
		t.Fatalf("grant clipboard permissions: %v", err)
	}
	rhAnchor := h.Page.Locator(`h2[data-hextra-search-id="rotorhazard-setup"] .subheading-anchor`)
	if err := rhAnchor.DispatchEvent("click", nil); err != nil {
		t.Fatalf("click rotorhazard-setup subheading-anchor: %v", err)
	}
	mustURLState(wantThreeSections, "rotorhazard-setup")
	h.MustBeVisible(h.Page.Locator(`h2[data-hextra-search-id="rotorhazard-setup"] .subheading-anchor.is-copied`), "Subheading anchor Copied badge")
	h.MustBeVisible(h.Page.Locator(`h2[data-hextra-search-id="rotorhazard-setup"].is-anchor-target`), "RotorHazard section spotlighted")
	copiedURL, err := h.Page.Evaluate(`() => navigator.clipboard.readText()`)
	if err != nil {
		t.Fatalf("read clipboard: %v", err)
	}
	if copiedStr, _ := copiedURL.(string); copiedStr != h.Page.URL() {
		t.Fatalf("clipboard text = %q, want %q", copiedStr, h.Page.URL())
	}

	// Direct page load onto #laprf-8-way-emulator also spotlights that bottom section immediately.
	if _, err := h.Page.Goto(h.BaseURL + "/docs/journeys/third-party-timers/#laprf-8-way-emulator"); err != nil {
		t.Fatalf("goto third-party-timers#laprf-8-way-emulator: %v", err)
	}
	h.MustBeVisible(h.Page.Locator(`.doc-section-spotlight-layer.is-visible .doc-section-spotlight-box`), "Direct load bottom section spotlight")

	// 4. Installation + Parts & Assembly: clicking tab in second section sets #wi-fi-lan-sharing automatically.
	if _, err := h.Page.Goto(h.BaseURL + "/docs/getting-started/installation/"); err != nil {
		t.Fatalf("goto installation: %v", err)
	}
	if err := h.Page.Locator(`[role="tablist"]`).Nth(0).Locator(`.hextra-tabs-toggle`, locHasText("iOS / iPadOS")).Click(); err != nil {
		t.Fatalf("click iOS / iPadOS: %v", err)
	}
	mustURLState(map[string]string{"platform-setup": "ios-ipados"}, "platform-setup")
	if err := h.Page.Locator(`[role="tablist"]`).Nth(1).Locator(`.hextra-tabs-toggle`, locHasText("macOS / Linux")).Click(); err != nil {
		t.Fatalf("click macOS / Linux: %v", err)
	}
	mustURLState(map[string]string{
		"platform-setup":    "ios-ipados",
		"wi-fi-lan-sharing": "macos-linux",
	}, "wi-fi-lan-sharing")
	if _, err := h.Page.Reload(); err != nil {
		t.Fatalf("reload installation: %v", err)
	}
	mustSelectedTab(0, "iOS / iPadOS")
	mustSelectedTab(1, "macOS / Linux")
	mustURLState(map[string]string{
		"platform-setup":    "ios-ipados",
		"wi-fi-lan-sharing": "macos-linux",
	}, "wi-fi-lan-sharing")

	if _, err := h.Page.Goto(h.BaseURL + "/docs/hardware/parts-and-assembly/#bill-of-materials"); err != nil {
		t.Fatalf("goto parts-and-assembly: %v", err)
	}
	if err := h.Page.Locator(`[data-doc-board-trigger]`).Click(); err != nil {
		t.Fatalf("open board dropdown: %v", err)
	}
	if err := h.Page.Locator(`[data-board-tab="waveshare_c5_zero"]`).Click(); err != nil {
		t.Fatalf("select waveshare_c5_zero: %v", err)
	}
	if err := h.Page.Locator(`.hextra-tabs-toggle`, pageHasText("Using Power Bank")).Click(); err != nil {
		t.Fatalf("click Using Power Bank: %v", err)
	}
	mustURLState(map[string]string{
		"board":             "waveshare_c5_zero",
		"bill-of-materials": "using-power-bank",
	}, "bill-of-materials")
	if _, err := h.Page.Reload(); err != nil {
		t.Fatalf("reload parts-and-assembly: %v", err)
	}
	boardVal, err := h.Page.Evaluate(`() => document.documentElement.dataset.docBoard`)
	if err != nil {
		t.Fatalf("evaluate docBoard: %v", err)
	}
	if boardVal != "waveshare_c5_zero" {
		t.Fatalf("docBoard after reload = %v, want waveshare_c5_zero", boardVal)
	}
	mustSelectedTab(0, "Using Power Bank")
}
