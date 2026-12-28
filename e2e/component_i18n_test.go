//go:build e2e

package e2e_test

import (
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
	h.MilestoneScreenshot("i18n-auto-detected-es-sidebar")

	// 2. Switch language from Desktop Sidebar to English ("en") and verify instant lossless round-trip without reload.
	sidebarSelect := h.Page.Locator(`[data-testid="sidebar-locale-select"]`).First()
	h.MustBeVisible(sidebarSelect, "Desktop sidebar locale select")
	if _, err := sidebarSelect.SelectOption(playwright.SelectOptionValues{Values: &[]string{"en"}}); err != nil {
		t.Fatalf("select English in sidebar: %v", err)
	}
	h.WaitUntil("document <html lang='en'> after sidebar switch", 5*time.Second, func() (bool, error) {
		lang, err := h.Page.Evaluate(`() => document.documentElement.getAttribute("lang")`)
		if err != nil {
			return false, nil
		}
		s, _ := lang.(string)
		return s == "en", nil
	})
	h.MustContainText(sidebarNav, "Practice")
	h.MustContainText(sidebarNav, "Race")
	h.MustContainText(sidebarNav, "Settings")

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
	mobileSelect := h.Page.Locator(`[data-testid="mobile-more-locale-select"]`).First()
	h.MustBeVisible(mobileSelect, "Mobile More drawer locale select")
	if _, err := mobileSelect.SelectOption(playwright.SelectOptionValues{Values: &[]string{"en"}}); err != nil {
		t.Fatalf("select English in Mobile More drawer: %v", err)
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
		return strings.Contains(txt, "Emisora") && strings.Contains(txt, "Piloto") && strings.Contains(txt, "Tonos"), nil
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

	// 3. Use Hextra's top navbar language switcher to switch back to English and verify localStorage["slaprf.ui.locale.v1"] updates to "en".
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
	h.WaitUntil("docs navigates back to English /docs/slaprf-link/flashing-and-installation/ and persists 'en'", 10*time.Second, func() (bool, error) {
		u := h.Page.URL()
		if strings.Contains(u, "/docs/es/") || !strings.Contains(u, "/docs/slaprf-link/flashing-and-installation/") {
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
}
