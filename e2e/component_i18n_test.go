//go:build e2e

package e2e_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/mxschmitt/playwright-go"
)

func TestComponent_I18nLanguageDetectionAndSwitchers(t *testing.T) {
	// 1. Launch with a Spanish browser locale ("es-ES") and verify Auto detection across Portable Web UI + Mobile drawer.
	h := NewHarnessWithOptions(t, HarnessOptions{
		Locale: "es-ES",
	})
	h.BootClean("#/practice")

	h.WaitUntil("document <html lang='es'> auto-detected from es-ES browser locale", 5*time.Second, func() (bool, error) {
		lang, err := h.Page.Evaluate(`() => document.documentElement.getAttribute("lang")`)
		if err != nil {
			return false, nil
		}
		s, _ := lang.(string)
		return s == "es", nil
	})

	sidebarNav := h.Page.Locator(`aside.sidebar`)
	h.MustContainText(sidebarNav, "Práctica")
	h.MustContainText(sidebarNav, "Carrera")
	h.MustContainText(sidebarNav, "Pilotos")
	h.MustContainText(sidebarNav, "Ajustes")

	// Verify the compact [ globe | flag ] language pill has the exact same width and horizontal alignment as the theme switcher.
	aligned, err := h.Page.Evaluate(`() => {
		const langPill = document.querySelector('[data-testid="sidebar-locale-select-btn"]');
		const themeToggler = document.querySelector('aside.sidebar .sidebar-theme-toggler');
		const flagSvg = langPill && langPill.querySelector('svg.locale-flag-svg');
		if (!langPill || !themeToggler || !flagSvg) return false;
		const lr = langPill.getBoundingClientRect();
		const tr = themeToggler.getBoundingClientRect();
		return Math.abs(lr.width - tr.width) <= 0.5 &&
			Math.abs(lr.height - tr.height) <= 0.5 &&
			Math.abs(lr.left - tr.left) <= 0.5 &&
			Math.abs(lr.right - tr.right) <= 0.5;
	}`)
	if err != nil || aligned != true {
		t.Fatalf("expected sidebar language pill and theme switcher to have identical width/height/alignment, got %v (err=%v)", aligned, err)
	}
	h.MilestoneScreenshot("i18n-auto-detected-es-sidebar")

	// 2. Click the compact [ globe | flag ] pill in the Desktop Sidebar, verify French ("fr"), German ("de"), and English ("en") round-trips.
	sidebarPillBtn := h.Page.Locator(`[data-testid="sidebar-locale-select-btn"]`).First()
	h.MustBeVisible(sidebarPillBtn, "Desktop sidebar compact globe+flag pill")
	for _, sw := range []struct {
		code      string
		navLabels []string
	}{
		{code: "fr", navLabels: []string{"Pratique", "Course", "Pilotes", "Réglages"}},
		{code: "de", navLabels: []string{"Training", "Rennen", "Piloten", "Optionen"}},
		{code: "en", navLabels: []string{"Practice", "Race", "Settings"}},
	} {
		if err := sidebarPillBtn.Click(); err != nil {
			t.Fatalf("click sidebar locale pill (%s): %v", sw.code, err)
		}
		opt := h.Page.Locator(`.custom-select-popover .custom-select-option[data-opt-value="` + sw.code + `"]`).First()
		h.MustBeVisible(opt, sw.code+" option with flag in custom select popover")
		if sw.code == "fr" {
			h.MilestoneScreenshot("i18n-sidebar-flag-popover-open")
		}
		if err := opt.Click(); err != nil {
			t.Fatalf("click %s option in sidebar popover: %v", sw.code, err)
		}
		h.WaitUntil("document <html lang='"+sw.code+"'> after sidebar switch", 5*time.Second, func() (bool, error) {
			lang, err := h.Page.Evaluate(`() => document.documentElement.getAttribute("lang")`)
			if err != nil {
				return false, nil
			}
			s, _ := lang.(string)
			return s == sw.code, nil
		})
		for _, want := range sw.navLabels {
			h.MustContainText(sidebarNav, want)
		}
	}

	// 3. Navigate to Settings (#/setup), verify setup-locale-select reflects "en", and switch back to "es".
	if err := h.Page.Locator(`aside a[data-route="setup"]`).First().Click(); err != nil {
		t.Fatalf("click Settings nav link: %v", err)
	}
	setupSelect := h.Page.Locator(`[data-testid="setup-locale-select"]`).First()
	h.MustBeVisible(setupSelect, "Settings Language card select")
	val, err := setupSelect.InputValue()
	if err != nil || val != "en" {
		t.Fatalf("setup-locale-select value = %q (err=%v), want 'en'", val, err)
	}
	if _, err := setupSelect.SelectOption(playwright.SelectOptionValues{Values: &[]string{"es"}}); err != nil {
		t.Fatalf("select Spanish in Settings: %v", err)
	}
	h.WaitUntil("Settings view re-renders in Spanish", 5*time.Second, func() (bool, error) {
		mainTxt, err := h.Page.Locator(`main`).First().InnerText()
		if err != nil {
			return false, nil
		}
		headerTxt, hErr := h.Page.Locator(`header`).First().InnerText()
		if hErr != nil {
			return false, nil
		}
		return strings.Contains(mainTxt, "Idioma") && strings.Contains(headerTxt, "Ajustes"), nil
	})
	h.MilestoneScreenshot("i18n-settings-switched-es")

	// 4. Verify Mobile "More" bottom-sheet drawer language switcher on narrow viewport.
	if err := h.Page.SetViewportSize(390, 844); err != nil {
		t.Fatalf("resize viewport to mobile: %v", err)
	}
	moreBtn := h.Page.Locator(`button[data-action="toggle-mobile-more"]`).First()
	h.MustBeVisible(moreBtn, "Mobile More tab button")
	if err := moreBtn.Click(); err != nil {
		t.Fatalf("open Mobile More drawer: %v", err)
	}
	mobilePillBtn := h.Page.Locator(`[data-testid="mobile-more-locale-select-btn"]`).First()
	h.MustBeVisible(mobilePillBtn, "Mobile More drawer compact globe+flag pill")
	if err := mobilePillBtn.Click(); err != nil {
		t.Fatalf("click Mobile More locale pill: %v", err)
	}
	mobileEnOpt := h.Page.Locator(`.custom-select-popover .custom-select-option[data-opt-value="en"]`).First()
	h.MustBeVisible(mobileEnOpt, "English option in Mobile More locale popover")
	if err := mobileEnOpt.Click(); err != nil {
		t.Fatalf("click English in Mobile More locale popover: %v", err)
	}
	h.WaitUntil("mobile navigation labels switch back to English", 5*time.Second, func() (bool, error) {
		lang, err := h.Page.Evaluate(`() => document.documentElement.getAttribute("lang")`)
		if err != nil {
			return false, nil
		}
		s, _ := lang.(string)
		return s == "en", nil
	})
	h.MilestoneScreenshot("i18n-mobile-more-drawer-en")
}

func TestComponent_I18nDocsAndLinkSimulatorSync(t *testing.T) {
	// StaticDemoMode serves the full _site bundle: Web SPA (/), Radio Simulator (/link/), and multilingual Hugo Docs (/docs/ & /docs/es/).
	h := NewHarnessWithOptions(t, HarnessOptions{
		StaticDemoMode: true,
	})

	// 1. Open /link/?lang=es and verify the outer EdgeTX simulator toolbar localizes to Spanish and persists slaprf.ui.locale.v1 = "es".
	if _, err := h.Page.Goto(h.BaseURL + "/link/?lang=es"); err != nil {
		t.Fatalf("goto /link/?lang=es: %v", err)
	}
	etxSelect := h.Page.Locator(`[data-testid="etx-select-locale"]`).First()
	h.MustBeVisible(etxSelect, "slaprf.link simulator locale selector")
	h.WaitUntil("slaprf.link toolbar rendered in Spanish", 10*time.Second, func() (bool, error) {
		lang, err := h.Page.Evaluate(`() => document.documentElement.getAttribute("lang")`)
		if err != nil {
			return false, nil
		}
		s, _ := lang.(string)
		if s != "es" {
			return false, nil
		}
		txt, err := h.Page.Locator(`body`).InnerText()
		if err != nil {
			return false, nil
		}
		return strings.Contains(txt, "Dispositivo") && strings.Contains(txt, "Piloto") && strings.Contains(txt, "Tonos"), nil
	})
	h.MilestoneScreenshot("i18n-link-simulator-es")

	// 2. Navigate to an English docs URL (/docs/slaprf-link/flashing-and-installation/); because slaprf.ui.locale.v1 == "es",
	// head-end.html redirects automatically to /docs/es/slaprf-link/flashing-and-installation/ and localizes the embedded Radio Flasher widget.
	if _, err := h.Page.Goto(h.BaseURL + "/docs/slaprf-link/flashing-and-installation/"); err != nil {
		t.Fatalf("goto /docs/slaprf-link/flashing-and-installation/: %v", err)
	}
	h.WaitUntil("docs redirects to /docs/es/ and renders Spanish page + localized Radio Flasher widget", 10*time.Second, func() (bool, error) {
		if !strings.Contains(h.Page.URL(), "/docs/es/slaprf-link/flashing-and-installation/") {
			return false, nil
		}
		h1, err := h.Page.Locator(`h1`).First().InnerText()
		if err != nil {
			return false, nil
		}
		return strings.Contains(h1, "Flasheo"), nil
	})
	h.MilestoneScreenshot("i18n-docs-es-slaprf-link")

	// 3. Verify French (/link/?lang=fr -> /docs/fr/) and German (/link/?lang=de -> /docs/de/) end-to-end sync.
	for _, tc := range []struct {
		code       string
		linkNeedle string
	}{
		{code: "fr", linkNeedle: "Appareil"},
		{code: "de", linkNeedle: "Gerät"},
	} {
		if _, err := h.Page.Goto(h.BaseURL + "/link/?lang=" + tc.code); err != nil {
			t.Fatalf("goto /link/?lang=%s: %v", tc.code, err)
		}
		h.WaitUntil("slaprf.link toolbar rendered in "+tc.code, 10*time.Second, func() (bool, error) {
			lang, err := h.Page.Evaluate(`() => document.documentElement.getAttribute("lang")`)
			if err != nil {
				return false, nil
			}
			s, _ := lang.(string)
			if s != tc.code {
				return false, nil
			}
			txt, err := h.Page.Locator(`body`).InnerText()
			if err != nil {
				return false, nil
			}
			return strings.Contains(txt, tc.linkNeedle), nil
		})
		h.MilestoneScreenshot("i18n-link-simulator-" + tc.code)

		if _, err := h.Page.Goto(h.BaseURL + "/docs/slaprf-link/flashing-and-installation/"); err != nil {
			t.Fatalf("goto /docs/slaprf-link/flashing-and-installation/ for %s: %v", tc.code, err)
		}
		h.WaitUntil("docs redirects to /docs/"+tc.code+"/ and renders localized page", 10*time.Second, func() (bool, error) {
			return strings.Contains(h.Page.URL(), "/docs/"+tc.code+"/slaprf-link/flashing-and-installation/"), nil
		})
		h.MilestoneScreenshot("i18n-docs-" + tc.code + "-slaprf-link")
	}

	// 4. Verify cross-language localized #anchor resolution:
	//    a) Visiting an English deep-link (/docs/hardware/poe-ethernet/#setup) while preference is "de"
	//       redirects to /docs/de/hardware/poe-ethernet/#einrichtung.
	//    b) Switching language via Hextra's top navbar to Français translates #einrichtung -> #installation.
	if _, err := h.Page.Goto(h.BaseURL + "/docs/hardware/poe-ethernet/#setup"); err != nil {
		t.Fatalf("goto /docs/hardware/poe-ethernet/#setup: %v", err)
	}
	h.WaitUntil("English #setup deep-link redirects to German /docs/de/hardware/poe-ethernet/#einrichtung", 10*time.Second, func() (bool, error) {
		u := h.Page.URL()
		return strings.Contains(u, "/docs/de/hardware/poe-ethernet/") && strings.HasSuffix(u, "#einrichtung"), nil
	})
	langBtnDe := h.Page.Locator(`.hextra-language-switcher[data-location="top"]`).First()
	h.MustBeVisible(langBtnDe, "Hextra top navbar compact globe+flag language pill on German page")
	h.MustBeVisible(langBtnDe.Locator(`svg.doc-locale-flag-svg`).First(), "Active country flag inside Docs navbar language pill")
	if err := langBtnDe.Click(); err != nil {
		t.Fatalf("click Hextra language switcher on German page: %v", err)
	}
	frLink := h.Page.Locator(`.hextra-language-options a`, pageHasText("Français")).First()
	h.MustBeVisible(frLink, "Français option in Hextra language dropdown")
	h.MustBeVisible(frLink.Locator(`svg.doc-locale-flag-svg`).First(), "French country flag inside Docs language dropdown")
	h.MilestoneScreenshot("i18n-docs-flag-dropdown-open")
	if err := frLink.Click(); err != nil {
		t.Fatalf("click Français in Hextra language dropdown: %v", err)
	}
	h.WaitUntil("switching German -> French translates #einrichtung -> /docs/fr/hardware/poe-ethernet/#installation", 10*time.Second, func() (bool, error) {
		u := h.Page.URL()
		return strings.Contains(u, "/docs/fr/hardware/poe-ethernet/") && strings.HasSuffix(u, "#installation"), nil
	})

	// 5. Use Hextra's top navbar language switcher to switch back to English and verify #installation -> #setup + localStorage["slaprf.ui.locale.v1"] = "en".
	langBtn := h.Page.Locator(`.hextra-language-switcher[data-location="top"]`).First()
	h.MustBeVisible(langBtn, "Hextra top navbar language switcher")
	if err := langBtn.Click(); err != nil {
		t.Fatalf("click Hextra language switcher: %v", err)
	}
	enLink := h.Page.Locator(`.hextra-language-options a`, pageHasText("English")).First()
	h.MustBeVisible(enLink, "English option in Hextra language dropdown")
	if err := enLink.Click(); err != nil {
		t.Fatalf("click English in Hextra language dropdown: %v", err)
	}
	h.WaitUntil("docs navigates back to English /docs/hardware/poe-ethernet/#setup and persists 'en'", 10*time.Second, func() (bool, error) {
		u := h.Page.URL()
		if strings.Contains(u, "/docs/es/") || strings.Contains(u, "/docs/fr/") || strings.Contains(u, "/docs/de/") || !strings.Contains(u, "/docs/hardware/poe-ethernet/") || !strings.HasSuffix(u, "#setup") {
			return false, nil
		}
		pref, err := h.Page.Evaluate(`() => localStorage.getItem("slaprf.ui.locale.v1")`)
		if err != nil {
			return false, nil
		}
		p, _ := pref.(string)
		return p == "en", nil
	})
	h.MilestoneScreenshot("i18n-docs-switched-back-to-en")

	// 6. Verify 360x800 mobile Docs navbar layout (no brand wrap, no search overlap, visible globe+flag pill, and theme switcher inside hamburger drawer).
	if err := h.Page.SetViewportSize(360, 800); err != nil {
		t.Fatalf("resize docs viewport to 360x800: %v", err)
	}
	if _, err := h.Page.Goto(h.BaseURL + "/docs/de/?lang=de"); err != nil {
		t.Fatalf("goto /docs/de/?lang=de on mobile: %v", err)
	}
	_, _ = h.Page.Evaluate(`() => { document.documentElement.classList.remove("dark"); document.documentElement.dataset.docThemeMode = "light"; }`)
	time.Sleep(200 * time.Millisecond)
	mobileNavFit, mErr := h.Page.Evaluate(`() => {
		const brand = document.querySelector(".hextra-nav-container nav > a:first-child");
		const brandSpan = brand && brand.querySelector("span");
		const searchBtn = document.querySelector(".hextra-nav-container .hextra-search-trigger");
		const langPill = document.querySelector(".hextra-nav-container .doc-lang-pill");
		const burger = document.querySelector(".hextra-nav-container .hextra-hamburger-menu");
		if (!brand || !brandSpan || !searchBtn || !langPill || !burger) {
			return { ok: false, reason: "missing mobile navbar elements" };
		}
		const br = brand.getBoundingClientRect();
		const sr = searchBtn.getBoundingClientRect();
		const lr = langPill.getBoundingClientRect();
		const hr = burger.getBoundingClientRect();
		const spanRects = brandSpan.getClientRects();
		return {
			ok: spanRects.length === 1 && br.right <= sr.left - 4 && sr.right <= lr.left - 2 && lr.right <= hr.left - 2 && hr.right <= window.innerWidth,
			lines: spanRects.length,
			brandRight: Math.round(br.right),
			searchLeft: Math.round(sr.left),
			langLeft: Math.round(lr.left),
			burgerRight: Math.round(hr.right),
			vw: window.innerWidth,
		};
	}`)
	if mErr != nil {
		t.Fatalf("evaluate mobile docs navbar fit: %v", mErr)
	}
	if fitMap, _ := mobileNavFit.(map[string]any); fitMap == nil || fitMap["ok"] != true {
		t.Fatalf("expected clean single-line non-overlapping 360px mobile Docs navbar, got %v", mobileNavFit)
	}
	h.MilestoneScreenshot("i18n-docs-mobile-360-de-light")
	if err := h.Page.Locator(`.hextra-hamburger-menu`).First().Click(); err != nil {
		t.Fatalf("open mobile docs hamburger menu: %v", err)
	}
	time.Sleep(450 * time.Millisecond)
	h.MilestoneScreenshot("i18n-docs-mobile-360-de-drawer")

	// 7. Verify wide tables on mobile Docs display the right/left scroll chevron (.doc-table-edge-nav) and scroll smoothly on tap.
	if _, err := h.Page.Goto(h.BaseURL + "/docs/de/getting-started/supported-hardware/"); err != nil {
		t.Fatalf("goto /docs/de/getting-started/supported-hardware/ on mobile: %v", err)
	}
	rightChevron := h.Page.Locator(`.doc-table-scroll-shell.has-overflow .doc-table-edge-nav.is-right.is-visible`).First()
	h.MustBeVisible(rightChevron, "Mobile Docs wide-table right side-scroll chevron")
	h.MilestoneScreenshot("i18n-docs-mobile-360-table-chevron-right")
	if err := rightChevron.Click(); err != nil {
		t.Fatalf("click mobile Docs wide-table right chevron: %v", err)
	}
	h.WaitUntil("tapping right chevron scrolls mobile Docs table horizontally and reveals left chevron", 5*time.Second, func() (bool, error) {
		okVal, evalErr := h.Page.Evaluate(`() => {
			const shell = document.querySelector(".doc-table-scroll-shell.has-overflow");
			if (!shell) return false;
			const vp = shell.querySelector(".doc-table-scroll-viewport");
			const leftBtn = shell.querySelector(".doc-table-edge-nav.is-left");
			return Boolean(vp && leftBtn && vp.scrollLeft > 40 && leftBtn.classList.contains("is-visible"));
		}`)
		if evalErr != nil {
			return false, nil
		}
		b, _ := okVal.(bool)
		return b, nil
	})
	h.MilestoneScreenshot("i18n-docs-mobile-360-table-chevron-scrolled")
}

func TestComponent_I18nMobileCopyFittingAudit(t *testing.T) {
	for _, tc := range []struct {
		code   string
		locale string
	}{
		{code: "es", locale: "es-ES"},
		{code: "fr", locale: "fr-FR"},
		{code: "de", locale: "de-DE"},
	} {
		t.Run(tc.code, func(t *testing.T) {
			runMobileCopyFittingAuditForLocale(t, tc.code, tc.locale)
		})
	}
}

func runMobileCopyFittingAuditForLocale(t *testing.T, langCode, browserLocale string) {
	t.Helper()
	h := NewHarnessWithOptions(t, HarnessOptions{
		Viewport: &playwright.Size{Width: 360, Height: 800},
		Locale:   browserLocale,
	})
	h.BootWithSnapshot(SnapshotRaceActiveControl, "#/races/sunday-qualifier/run", nil)
	h.WaitUntil("document <html lang='"+langCode+"'> auto-detected", 5*time.Second, func() (bool, error) {
		lang, err := h.Page.Evaluate(`() => document.documentElement.getAttribute("lang")`)
		if err != nil {
			return false, nil
		}
		s, _ := lang.(string)
		return s == langCode, nil
	})
	// Ensure simulator timers are online after snapshot import and boot splash is fully gone.
	_ = h.WasmMethodJSON("PATCH", "/v1/sim", map[string]any{"running": true}, nil)
	_, _ = h.Page.Evaluate(`() => { const b = document.getElementById("slaprf-boot-loader"); if (b) b.remove(); }`)
	time.Sleep(350 * time.Millisecond)

	auditJS := `() => {
		const vw = window.innerWidth;
		const issues = [];
		const isScrollableParent = (el) => {
			let cur = el.parentElement;
			while (cur && cur !== document.body) {
				const st = getComputedStyle(cur);
				if (st.overflowX === "auto" || st.overflowX === "scroll") return true;
				cur = cur.parentElement;
			}
			return false;
		};
		const targets = document.querySelectorAll(
			"button, .btn, .rc-lifecycle-btn, .rc-lifecycle-seg, .rc-panel-header, .rc-panel-actions, .race-transport-bar, .race-cockpit-top, .race-controller-strip, .race-state-pill, .badge, .pill, .segmented button, .nav-item, [role='tab'], .topbar"
		);
		for (const el of targets) {
			if (!(el instanceof HTMLElement)) continue;
			const st = getComputedStyle(el);
			if (st.display === "none" || st.visibility === "hidden") continue;
			const r = el.getBoundingClientRect();
			if (r.width === 0 || r.height === 0) continue;
			const txt = (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 60);
			const cls = (el.className || "").toString().slice(0, 60);
			if (!isScrollableParent(el) && (r.right > vw + 1.5 || r.left < -1.5)) {
				issues.push("OUT_OF_VIEWPORT [" + el.tagName + "." + cls + "] left=" + Math.round(r.left) + " right=" + Math.round(r.right) + " vw=" + vw + " text=" + JSON.stringify(txt));
			}
			const isIntentionalIconOverflow =
				el.classList.contains("gate-node-circle") ||
				el.classList.contains("mobile-more-tab-btn");
			if (!isIntentionalIconOverflow && st.overflowX !== "auto" && st.overflowX !== "scroll" && el.scrollWidth > el.clientWidth + 2) {
				issues.push("OVERFLOW_CLIP [" + el.tagName + "." + cls + "] scrollW=" + el.scrollWidth + " clientW=" + el.clientWidth + " text=" + JSON.stringify(txt));
			}
			const isTallControl =
				el.classList.contains("sidebar-demo-disclaimer") ||
				el.classList.contains("mobile-more-tile") ||
				el.classList.contains("nav-item") ||
				el.classList.contains("mre-heat-ghost-card") ||
				el.classList.contains("table-edge-nav") ||
				el.classList.contains("sched-lineup-cue");
			if (!isTallControl && el.matches("button, .btn, .rc-lifecycle-btn, .race-state-pill, .badge, [role='tab']") && r.height > 46) {
				issues.push("MULTI_LINE_WRAP [" + el.tagName + "." + cls + "] w=" + Math.round(r.width) + " h=" + Math.round(r.height) + " text=" + JSON.stringify(txt));
			}
		}
		if (document.documentElement.scrollWidth > vw + 1) {
			issues.push("DOC_HORIZONTAL_SCROLL docScrollW=" + document.documentElement.scrollWidth + " vw=" + vw);
		}
		return issues;
	}`

	checkRoute := func(label, hash string) {
		if hash != "" {
			if _, err := h.Page.Evaluate(`(next) => { location.hash = next; }`, hash); err != nil {
				t.Fatalf("navigate %s: %v", hash, err)
			}
			time.Sleep(350 * time.Millisecond)
		}
		h.MilestoneScreenshot("mobile-" + langCode + "-" + label)
		res, err := h.Page.Evaluate(auditJS)
		if err != nil {
			t.Fatalf("audit %s (%s): %v", label, langCode, err)
		}
		if list, ok := res.([]any); ok && len(list) > 0 {
			for _, item := range list {
				t.Errorf("[MOBILE COPY-FIT %s %s] %v", langCode, label, item)
			}
		}
	}

	// 1. Race Run tab — Staged / Ready -> Live Running -> Paused -> Review -> Confirmed (via Portable REST API)
	checkRoute("race-run-ready", "")

	doPost := func(path, body string) {
		resp, pErr := http.Post(h.BaseURL+path, "application/json", strings.NewReader(body))
		if pErr == nil && resp != nil {
			_ = resp.Body.Close()
		}
	}
	doPatch := func(path, body string) {
		req, _ := http.NewRequest(http.MethodPatch, h.BaseURL+path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if resp, pErr := http.DefaultClient.Do(req); pErr == nil && resp != nil {
			_ = resp.Body.Close()
		}
	}
	doPatch("/v1/sim", `{"running":true}`)
	raceID := h.APIState().RaceState.RaceID
	curHeatID := ""
	for _, ht := range h.APIState().RaceState.Heats {
		if ht.State == "ready" || ht.State == "staged" {
			curHeatID = ht.ID
			break
		}
	}
	if raceID != "" && curHeatID != "" {
		doPatch("/v1/race/sessions/"+raceID+"/track/gates/1", `{"assignedTimerId":1}`)
		doPost("/v1/race/sessions/"+raceID+":start", `{"preemptOngoing":true}`)
		doPost("/v1/race/sessions/"+raceID+"/heats/"+curHeatID+":start", `{"preemptOngoing":true}`)
		time.Sleep(400 * time.Millisecond)
		checkRoute("race-run-countdown", "")

		deadline := time.Now().Add(5 * time.Second)
		for time.Now().Before(deadline) {
			if c, _ := h.Page.Locator(`button[data-ctrl="pause"]`).Count(); c > 0 {
				break
			}
			time.Sleep(150 * time.Millisecond)
		}
		checkRoute("race-run-running", "")

		doPost("/v1/race/sessions/"+raceID+"/heats/"+curHeatID+":pause", `{}`)
		time.Sleep(300 * time.Millisecond)
		checkRoute("race-run-paused", "")

		doPost("/v1/race/sessions/"+raceID+"/heats/"+curHeatID+":stop", `{}`)
		time.Sleep(300 * time.Millisecond)
		checkRoute("race-run-review", "")

		doPost("/v1/race/sessions/"+raceID+"/heats/"+curHeatID+":confirm", `{}`)
		time.Sleep(300 * time.Millisecond)
		checkRoute("race-run-confirmed", "")
	}

	// 2. Other Race mobile tabs
	checkRoute("race-pilots", "#/races/sunday-qualifier/pilots")
	callsignFit, csErr := h.Page.Evaluate(`() => {
		const badges = Array.from(document.querySelectorAll(".rc-pilot-seat-badge"));
		const anyBadgeVisible = badges.some((b) => getComputedStyle(b).display !== "none");
		const names = Array.from(document.querySelectorAll(".rc-pilot-row .rc-pilot-name"));
		if (names.length === 0) return { ok: false, reason: "missing .rc-pilot-name" };
		const truncated = names
			.filter((n) => n.scrollWidth > n.clientWidth + 1)
			.map((n) => n.textContent);
		return {
			ok: !anyBadgeVisible && truncated.length === 0,
			anyBadgeVisible,
			count: names.length,
			truncated,
		};
	}`)
	if csErr != nil {
		t.Fatalf("evaluate mobile roster callsign fit: %v", csErr)
	}
	if m, _ := callsignFit.(map[string]any); m == nil || m["ok"] != true {
		t.Fatalf("expected mobile race roster to hide .rc-pilot-seat-badge and show full pilot callsign width, got %v", callsignFit)
	}
	checkRoute("race-track", "#/races/sunday-qualifier/track")
	checkRoute("race-stage1", "#/races/sunday-qualifier/stage-1")
	checkRoute("race-standings", "#/races/sunday-qualifier/standings")
	checkRoute("races-dir", "#/races")

	// 3. Practice, Pilots, Network, Settings
	h.BootWithSnapshot(SnapshotPracticePopulated, "#/practice/evening-lap-lab", nil)
	_, _ = h.Page.Evaluate(`() => { const b = document.getElementById("slaprf-boot-loader"); if (b) b.remove(); }`)
	time.Sleep(300 * time.Millisecond)
	checkRoute("practice-session", "")
	checkRoute("pilots-dir", "#/pilots")
	checkRoute("network", "#/network")
	checkRoute("settings", "#/setup")
}

func TestComponent_LinkSimulatorDropdownStaysOpenAndSwitchesRadio(t *testing.T) {
	h := NewHarnessWithOptions(t, HarnessOptions{
		StaticDemoMode: true,
	})

	if _, err := h.Page.Goto(h.BaseURL + "/link/?aForm=tx16s_color"); err != nil {
		t.Fatalf("goto /link/?aForm=tx16s_color: %v", err)
	}

	// Wait for the simulator to boot and finish hydrating the WASM demo engine + pilot dropdown.
	h.WaitUntil("slaprf.link TX16S handset and Transmitter custom select ready", 15*time.Second, func() (bool, error) {
		ok, err := h.Page.Evaluate(`() => {
			const sel = document.querySelector('select[data-testid="etx-A-form"]');
			const wrap = sel ? sel.closest('.custom-select-wrap') : null;
			const trig = wrap ? wrap.querySelector('.custom-select-trigger') : null;
			const rig = document.querySelector('.tx16s-studio-rig');
			return Boolean(trig && rig);
		}`)
		if err != nil {
			return false, nil
		}
		b, _ := ok.(bool)
		return b, nil
	})

	// Click the Transmitter custom-select trigger button.
	txTrigger := h.Page.Locator(`label.cfg-field:has(select[data-testid="etx-A-form"]) .custom-select-trigger`).First()
	if err := txTrigger.Click(); err != nil {
		t.Fatalf("click Transmitter radio dropdown: %v", err)
	}

	popover := h.Page.Locator(`.custom-select-popover`).First()
	h.MustBeVisible(popover, "Transmitter dropdown popover opens")

	// Regression check: wait across multiple 600ms startSimArmSync()/syncPilotDropdownDomInPlace() ticks
	// and verify the open Transmitter dropdown does NOT dismiss itself!
	time.Sleep(1500 * time.Millisecond)
	stillVisible, err := popover.IsVisible()
	if err != nil || !stillVisible {
		t.Fatalf("expected Transmitter .custom-select-popover to remain open across 600ms background sync ticks (visible=%v, err=%v)", stillVisible, err)
	}

	// Select "RadioMaster Boxer" from the open popover and verify the handset switches cleanly.
	boxerOpt := h.Page.Locator(`.custom-select-popover .custom-select-option[data-opt-value="boxer_mono"]`).First()
	if err := boxerOpt.Click(); err != nil {
		t.Fatalf("click RadioMaster Boxer option: %v", err)
	}

	h.WaitUntil("handset rig switched to RadioMaster Boxer and popover closed", 10*time.Second, func() (bool, error) {
		popVis, _ := popover.IsVisible()
		if popVis {
			return false, nil
		}
		rigVis, _ := h.Page.Locator(`.boxer-studio-rig`).First().IsVisible()
		return rigVis, nil
	})

	// Also verify selecting French ("fr") and German ("de") via the etx-select-locale dropdown works (not falling back to auto).
	localeSel := h.Page.Locator(`select[data-testid="etx-select-locale"]`).First()
	if _, err := localeSel.SelectOption(playwright.SelectOptionValues{Values: &[]string{"fr"}}); err != nil {
		t.Fatalf("select fr in etx-select-locale: %v", err)
	}
	h.WaitUntil("slaprf.link switched to French via etx-select-locale", 10*time.Second, func() (bool, error) {
		lang, _ := h.Page.Evaluate(`() => document.documentElement.getAttribute("lang")`)
		pref, _ := h.Page.Evaluate(`() => localStorage.getItem("slaprf.ui.locale.v1")`)
		return lang == "fr" && pref == "fr", nil
	})
	if _, err := localeSel.SelectOption(playwright.SelectOptionValues{Values: &[]string{"de"}}); err != nil {
		t.Fatalf("select de in etx-select-locale: %v", err)
	}
	h.WaitUntil("slaprf.link switched to German via etx-select-locale", 10*time.Second, func() (bool, error) {
		lang, _ := h.Page.Evaluate(`() => document.documentElement.getAttribute("lang")`)
		pref, _ := h.Page.Evaluate(`() => localStorage.getItem("slaprf.ui.locale.v1")`)
		return lang == "de" && pref == "de", nil
	})
	h.MilestoneScreenshot("link-sim-radio-dropdown-switched-boxer-de")
}

