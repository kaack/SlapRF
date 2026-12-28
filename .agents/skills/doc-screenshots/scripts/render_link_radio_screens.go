//go:build ignore

// Command render_link_radio_screens generates matched Light (Five33 White tx16s-console-light.svg)
// and Dark (Matte Carbon tx16s-console.svg) 1600x920 documentation screenshots for SlapRF Link:
//   - docs-site/static/images/slaprf-link-pilot-screen{,-dark}.jpg
//   - docs-site/static/images/slaprf-link-director-screen{,-dark}.jpg
//
// Usage (from repository root):
//
//	go run .agents/skills/doc-screenshots/scripts/render_link_radio_screens.go
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/mxschmitt/playwright-go"

	"slaprf/internal/edgetxsim"
	"slaprf/internal/portable"
)

func apiReq(baseURL, method, path string, payload any, out any) {
	var body io.Reader
	if payload != nil {
		b, err := json.Marshal(payload)
		if err != nil {
			log.Fatalf("marshal %s %s: %v", method, path, err)
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, baseURL+path, body)
	if err != nil {
		log.Fatalf("NewRequest %s %s: %v", method, path, err)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		log.Fatalf("HTTP %s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		log.Fatalf("HTTP %s %s -> %d: %s", method, path, resp.StatusCode, string(raw))
	}
	if out != nil && len(raw) > 0 {
		if err := json.Unmarshal(raw, out); err != nil {
			log.Fatalf("decode %s %s: %v", method, path, err)
		}
	}
}

func inlineConsoleSVG(svgPath string) string {
	raw, err := os.ReadFile(svgPath)
	if err != nil {
		log.Fatalf("read %s: %v", svgPath, err)
	}
	s := string(raw)
	s = strings.Replace(s, `width="980" height="496"`, `width="100%" height="100%" preserveAspectRatio="none"`, 1)
	return s
}

func captureColorLuaCanvasDataURL(browser playwright.Browser, simURL, uidHex, phrase, eventMatch string, navigateFn func(page playwright.Page)) string {
	simCtx, err := browser.NewContext(playwright.BrowserNewContextOptions{
		Viewport:          &playwright.Size{Width: 1280, Height: 840},
		DeviceScaleFactor: playwright.Float(2.0),
	})
	if err != nil {
		log.Fatalf("simCtx: %v", err)
	}
	defer simCtx.Close()
	page, err := simCtx.NewPage()
	if err != nil {
		log.Fatalf("simPage: %v", err)
	}

	u := fmt.Sprintf("%s/?dual=0&aForm=tx16s_color&aUid=%s&aPhrase=%s", simURL, uidHex, phrase)
	if _, err := page.Goto(u); err != nil {
		log.Fatalf("goto %s: %v", u, err)
	}

	waitHitbox := func(target string, timeout time.Duration) bool {
		deadline := time.Now().Add(timeout)
		for time.Now().Before(deadline) {
			found, _ := page.Evaluate(`(target) => {
				const e2e = window.__etxE2E;
				if (!e2e) return false;
				e2e.advanceClockMs("A", 220);
				e2e.pushEvent("A", 0, null);
				const hbs = e2e.hitboxes("A") || [];
				return hbs.some(h => h.target === target || h.label === target || (h.label || "").includes(target));
			}`, target)
			if b, ok := found.(bool); ok && b {
				return true
			}
			time.Sleep(60 * time.Millisecond)
		}
		return false
	}

	tapHitbox := func(target string) {
		_, err := page.Evaluate(`(target) => {
			const e2e = window.__etxE2E;
			const hbs = e2e.hitboxes("A") || [];
			const h = hbs.find(x => x.target === target || x.label === target) ||
				hbs.find(x => (x.target || "").includes(target) || (x.label || "").includes(target));
			if (!h) throw new Error("missing hitbox " + target + " in " + JSON.stringify(hbs));
			const cx = Math.round(h.x + h.w / 2);
			const cy = Math.round(h.y + h.h / 2);
			e2e.pushEvent("A", "TOUCH_FIRST", { x: cx, y: cy });
			e2e.pushEvent("A", "TOUCH_TAP", { x: cx, y: cy });
			e2e.pushEvent("A", 0, null);
		}`, target)
		if err != nil {
			log.Fatalf("tapHitbox(%s): %v", target, err)
		}
	}

	// Boot past splash -> pre-connected Wi-Fi -> Server Connected CONTINUE -> Pilot Profile CONTINUE -> Active Event
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		ready, _ := page.Evaluate(`() => Boolean(window.__etxE2E && window.__etxE2E.isReady("A"))`)
		if b, _ := ready.(bool); b {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	_, _ = page.Evaluate(`() => { window.__etxE2E.advanceClockMs("A", 1600); window.__etxE2E.pushEvent("A", 0, null); }`)

	if waitHitbox("WIFI_ROW_1", 5*time.Second) {
		tapHitbox("WIFI_ROW_1")
	}
	if !waitHitbox("CONTINUE", 6*time.Second) {
		snap, _ := page.Evaluate(`() => JSON.stringify(window.__etxE2E ? { lines: window.__etxE2E.screenText("A")?.lines, hbs: window.__etxE2E.hitboxes("A") } : {})`)
		log.Fatalf("timed out waiting for server discovery CONTINUE (uid=%s): %v", uidHex, snap)
	}
	tapHitbox("CONTINUE")

	if !waitHitbox("CONTINUE", 6*time.Second) {
		snap, _ := page.Evaluate(`() => JSON.stringify(window.__etxE2E ? { lines: window.__etxE2E.screenText("A")?.lines, hbs: window.__etxE2E.hitboxes("A") } : {})`)
		log.Fatalf("timed out waiting for Step 2 pilot profile CONTINUE (uid=%s): %v", uidHex, snap)
	}
	tapHitbox("CONTINUE")

	// Join active event on Step 3
	evDeadline := time.Now().Add(6 * time.Second)
	joined := false
	for time.Now().Before(evDeadline) {
		res, _ := page.Evaluate(`(want) => {
			const e2e = window.__etxE2E;
			e2e.advanceClockMs("A", 180);
			e2e.pushEvent("A", 0, null);
			const hbs = e2e.hitboxes("A") || [];
			if (want) {
				const evs = hbs.filter(x => (x.target || "").startsWith("EV_"));
				const match = evs.find(x => (x.label || "").includes(want));
				if (match) {
					const cx = Math.round(match.x + match.w / 2);
					const cy = Math.round(match.y + match.h / 2);
					e2e.pushEvent("A", "TOUCH_FIRST", { x: cx, y: cy });
					e2e.pushEvent("A", "TOUCH_TAP", { x: cx, y: cy });
					e2e.pushEvent("A", 0, null);
					return match.target;
				}
				if (evs.length > 0) {
					// Scroll down on Step 3 event list to reveal further events
					e2e.pushEvent("A", "NEXT", null);
					return "";
				}
			}
			for (const key of ["JOIN_EV", "EV_1"]) {
				const h = hbs.find(x => x.target === key || x.label === key);
				if (h) {
					const cx = Math.round(h.x + h.w / 2);
					const cy = Math.round(h.y + h.h / 2);
					e2e.pushEvent("A", "TOUCH_FIRST", { x: cx, y: cy });
					e2e.pushEvent("A", "TOUCH_TAP", { x: cx, y: cy });
					e2e.pushEvent("A", 0, null);
					return key;
				}
			}
			return "";
		}`, eventMatch)
		if s, _ := res.(string); s != "" {
			if strings.HasPrefix(s, "EV_") && waitHitbox("DET_OPEN", 2500*time.Millisecond) {
				tapHitbox("DET_OPEN")
			}
			joined = true
			break
		}
		time.Sleep(60 * time.Millisecond)
	}
	if !joined {
		snap, _ := page.Evaluate(`() => JSON.stringify(window.__etxE2E ? { lines: window.__etxE2E.screenText("A")?.lines, hbs: window.__etxE2E.hitboxes("A") } : {})`)
		log.Fatalf("timed out joining active event on Step 3 (uid=%s): %v", uidHex, snap)
	}

	navigateFn(page)

	// Allow 2 clean frames for crisp settle & IPS filter render
	_, _ = page.Evaluate(`() => {
		window.__etxE2E.advanceClockMs("A", 350);
		window.__etxE2E.pushEvent("A", 0, null);
	}`)
	time.Sleep(150 * time.Millisecond)

	rawURL, err := page.Evaluate(`() => {
		const c = document.querySelector('canvas[data-canvas="A"]');
		if (!c) throw new Error("missing canvas A");
		return c.toDataURL("image/png");
	}`)
	if err != nil {
		log.Fatalf("canvas.toDataURL: %v", err)
	}
	s, _ := rawURL.(string)
	if !strings.HasPrefix(s, "data:image/png;base64,") {
		log.Fatalf("unexpected canvas dataURL prefix")
	}
	return s
}

func buildStageHTML(bannerTitle, lcdDataURL, svgMarkup string, dark bool) string {
	bgColor := "#f1f4f9"
	dotColor := "rgba(100, 116, 139, 0.13)"
	pillBg := "#e3e8f0"
	pillBorder := "#cbd5e1"
	pillText := "#0f172a"
	pillShadow := "0 3px 10px rgba(15, 23, 42, 0.05)"
	rigShadow := "drop-shadow(0 20px 38px rgba(15, 23, 42, 0.16)) drop-shadow(0 5px 14px rgba(15, 23, 42, 0.09))"
	if dark {
		bgColor = "#141921"
		dotColor = "rgba(148, 163, 184, 0.08)"
		pillBg = "#19202b"
		pillBorder = "#2c3647"
		pillText = "#f1f5f9"
		pillShadow = "0 6px 18px rgba(0, 0, 0, 0.42)"
		rigShadow = "drop-shadow(0 26px 52px rgba(0, 0, 0, 0.62)) drop-shadow(0 6px 18px rgba(0, 0, 0, 0.45))"
	}

	return fmt.Sprintf(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 1600px;
    height: 920px;
    overflow: hidden;
    background-color: %s;
    background-image: radial-gradient(%s 1.25px, transparent 1.25px);
    background-size: 22px 22px;
    font-family: "Plus Jakarta Sans", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .banner-wrap {
    position: absolute;
    top: 84px;
    left: 0;
    right: 0;
    display: flex;
    justify-content: center;
  }
  .banner-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 50px;
    padding: 0 30px;
    border-radius: 10px;
    background: %s;
    border: 1.5px solid %s;
    box-shadow: %s;
    color: %s;
    font-size: 21px;
    font-weight: 800;
    letter-spacing: 0.045em;
    white-space: nowrap;
  }
  .radio-rig {
    position: absolute;
    left: 139px;
    top: 163px;
    width: 1322px;
    height: 669px;
    filter: %s;
  }
  .radio-lcd {
    position: absolute;
    left: 22.24%%;
    top: 12.70%%;
    width: 55.72%%;
    height: 61.29%%;
    z-index: 1;
    background: #07090d;
    overflow: hidden;
    border-radius: 2px;
  }
  .radio-lcd img {
    display: block;
    width: 100%%;
    height: 100%%;
    filter: url(#etx-ips-lcd);
  }
  .radio-svg {
    position: absolute;
    inset: 0;
    width: 100%%;
    height: 100%%;
    z-index: 2;
    pointer-events: none;
  }
  .radio-sheen {
    position: absolute;
    left: 22.347%%;
    top: 12.903%%;
    width: 55.510%%;
    height: 60.887%%;
    z-index: 3;
    pointer-events: none;
    box-shadow: inset 0 1.5px 4px rgba(0, 0, 0, 0.6), inset 0 0 0 1px rgba(255, 255, 255, 0.05);
    background: linear-gradient(165deg, rgba(255, 255, 255, 0.03) 0%%, rgba(255, 255, 255, 0) 38%%);
  }
</style>
</head>
<body>
  <svg width="0" height="0" style="position:absolute;pointer-events:none" aria-hidden="true">
    <defs>
      <filter id="etx-ips-lcd" color-interpolation-filters="sRGB">
        <feComponentTransfer>
          <feFuncR type="gamma" amplitude="0.96" exponent="0.86" offset="0.018"/>
          <feFuncG type="gamma" amplitude="0.98" exponent="0.86" offset="0.020"/>
          <feFuncB type="gamma" amplitude="1.03" exponent="0.85" offset="0.024"/>
        </feComponentTransfer>
      </filter>
    </defs>
  </svg>
  <div class="banner-wrap">
    <div class="banner-pill">%s</div>
  </div>
  <div class="radio-rig">
    <div class="radio-lcd">
      <img src="%s" alt="" />
    </div>
    <div class="radio-svg">%s</div>
    <div class="radio-sheen"></div>
  </div>
</body>
</html>`,
		bgColor, dotColor, pillBg, pillBorder, pillShadow, pillText, rigShadow,
		html.EscapeString(bannerTitle), lcdDataURL, svgMarkup,
	)
}

func main() {
	log.SetFlags(log.LstdFlags)

	darkSVG := inlineConsoleSVG(filepath.Join("cmd", "edgetx-sim", "assets", "tx16s-console.svg"))
	lightSVG := inlineConsoleSVG(filepath.Join("cmd", "edgetx-sim", "assets", "tx16s-console-light.svg"))

	tmpDir, err := os.MkdirTemp("", "slaprf-link-doc-shots-*")
	if err != nil {
		log.Fatalf("MkdirTemp: %v", err)
	}
	defer os.RemoveAll(tmpDir)

	pSrv := portable.NewServer(portable.Config{
		Version:         "showcase",
		StaticFS:        os.DirFS("./web"),
		DBPath:          filepath.Join(tmpDir, "showcase.db"),
		AllowLANOrigins: true,
	})
	defer pSrv.Close()
	appSrv := httptest.NewServer(pSrv.Handler())
	defer appSrv.Close()

	simHandler, err := edgetxsim.NewHandler(edgetxsim.Config{
		TargetURL:      appSrv.URL,
		ScriptsDir:     filepath.Join("tools", "edgetx"),
		AssetsDir:      filepath.Join("cmd", "edgetx-sim", "assets"),
		WebStylesDir:   filepath.Join("web", "styles"),
		BackpackWebDir: filepath.Join("firmware", "slaprf_radio_link_backpack", "data"),
	})
	if err != nil {
		log.Fatalf("edgetxsim.NewHandler: %v", err)
	}
	simSrv := httptest.NewServer(simHandler)
	defer simSrv.Close()

	// 1. Restore showcase dataset
	apiReq(appSrv.URL, http.MethodPost, "/v1/storage:restoreDemo", nil, nil)
	apiReq(appSrv.URL, http.MethodPut, "/v1/sim/slaprf/hub-usb", map[string]any{"connected": true}, nil)

	pw, err := playwright.Run()
	if err != nil {
		log.Fatalf("playwright.Run: %v", err)
	}
	defer pw.Stop()

	browser, err := pw.Chromium.Launch(playwright.BrowserTypeLaunchOptions{
		Headless: playwright.Bool(true),
	})
	if err != nil {
		log.Fatalf("Chromium.Launch: %v", err)
	}
	defer browser.Close()

	// --- Capture 1: Race Director Heat Control (Run screen on Wednesday Open Qualifier OQ-2 in REVIEW) ---
	var racesResp struct {
		Sessions []struct {
			RaceID string `json:"raceId"`
			ID     string `json:"id"`
			Name   string `json:"name"`
		} `json:"sessions"`
	}
	apiReq(appSrv.URL, http.MethodGet, "/v1/race/sessions", nil, &racesResp)
	raceID := "race-999276-4"
	for _, r := range racesResp.Sessions {
		id := r.RaceID
		if id == "" {
			id = r.ID
		}
		if strings.Contains(r.Name, "Open Qualifier") && id != "" {
			raceID = id
			break
		}
	}
	log.Printf("[link-shots] Active showcase race: %s", raceID)
	apiReq(appSrv.URL, http.MethodPatch, "/v1/race/sessions/"+raceID, map[string]any{
		"directorRadioUid": "44F381E29B0D",
	}, nil)
	apiReq(appSrv.URL, http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s:resume", raceID), map[string]any{
		"preemptOngoing": true,
	}, nil)
	apiReq(appSrv.URL, http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/OQ-2:unlock", raceID), map[string]any{}, nil)
	apiReq(appSrv.URL, http.MethodPost, fmt.Sprintf("/v1/race/sessions/%s/heats/OQ-2:select", raceID), map[string]any{}, nil)

	directorLCD := captureColorLuaCanvasDataURL(browser, simSrv.URL, "44F381E29B0D", "oneeyefpv", "Open Qualifier", func(simPage playwright.Page) {
		deadline := time.Now().Add(6 * time.Second)
		for time.Now().Before(deadline) {
			tapped, _ := simPage.Evaluate(`() => {
				const e2e = window.__etxE2E;
				e2e.advanceClockMs("A", 200);
				e2e.pushEvent("A", 0, null);
				const hbs = e2e.hitboxes("A") || [];
				const h = hbs.find(x => x.target === "MENU_RUN" || x.label === "Run");
				if (h) {
					const cx = Math.round(h.x + h.w / 2);
					const cy = Math.round(h.y + h.h / 2);
					e2e.pushEvent("A", "TOUCH_FIRST", { x: cx, y: cy });
					e2e.pushEvent("A", "TOUCH_TAP", { x: cx, y: cy });
					e2e.pushEvent("A", 0, null);
					return true;
				}
				return false;
			}`)
			if b, _ := tapped.(bool); b {
				break
			}
			time.Sleep(60 * time.Millisecond)
		}
		// Wait until pilot seats render on Run screen
		deadline = time.Now().Add(6 * time.Second)
		for time.Now().Before(deadline) {
			ok, _ := simPage.Evaluate(`() => {
				const e2e = window.__etxE2E;
				e2e.advanceClockMs("A", 200);
				e2e.pushEvent("A", 0, null);
				const snap = e2e.screenText("A");
				const txt = (snap?.lines || []).join(" ");
				return txt.includes("Run") && (txt.includes("Confirm") || txt.includes("Start") || txt.includes("FAERRY"));
			}`)
			if b, _ := ok.(bool); b {
				break
			}
			time.Sleep(60 * time.Millisecond)
		}
	})
	log.Printf("[link-shots] Captured Director Heat Control LCD (%d bytes dataURL)", len(directorLCD))

	// --- Capture 2: Practice Pilot My Practice (Din on R5 5806 in Open Track Practice) ---
	var pracResp struct {
		Sessions []struct {
			SessionID string `json:"sessionId"`
			ID        string `json:"id"`
			Name      string `json:"name"`
		} `json:"sessions"`
	}
	apiReq(appSrv.URL, http.MethodGet, "/v1/practice/sessions", nil, &pracResp)
	pracID := "current"
	for _, s := range pracResp.Sessions {
		if strings.Contains(s.Name, "Open Track") {
			if s.SessionID != "" {
				pracID = s.SessionID
			} else if s.ID != "" {
				pracID = s.ID
			}
			break
		}
	}
	apiReq(appSrv.URL, http.MethodPost, fmt.Sprintf("/v1/practice/sessions/%s:start", pracID), map[string]any{
		"preemptOngoing": true,
	}, nil)

	pilotLCD := captureColorLuaCanvasDataURL(browser, simSrv.URL, "AEE64CC5F0E9", "dinfpv", "", func(simPage playwright.Page) {
		deadline := time.Now().Add(6 * time.Second)
		for time.Now().Before(deadline) {
			tapped, _ := simPage.Evaluate(`() => {
				const e2e = window.__etxE2E;
				e2e.advanceClockMs("A", 200);
				e2e.pushEvent("A", 0, null);
				const hbs = e2e.hitboxes("A") || [];
				const h = hbs.find(x => x.target === "MENU_MY_LAPS" || (x.label || "").includes("My Practice"));
				if (h) {
					const cx = Math.round(h.x + h.w / 2);
					const cy = Math.round(h.y + h.h / 2);
					e2e.pushEvent("A", "TOUCH_FIRST", { x: cx, y: cy });
					e2e.pushEvent("A", "TOUCH_TAP", { x: cx, y: cy });
					e2e.pushEvent("A", 0, null);
					return true;
				}
				return false;
			}`)
			if b, _ := tapped.(bool); b {
				break
			}
			time.Sleep(60 * time.Millisecond)
		}
		deadline = time.Now().Add(6 * time.Second)
		for time.Now().Before(deadline) {
			ok, _ := simPage.Evaluate(`() => {
				const e2e = window.__etxE2E;
				e2e.advanceClockMs("A", 200);
				e2e.pushEvent("A", 0, null);
				const snap = e2e.screenText("A");
				const txt = (snap?.lines || []).join(" ");
				return txt.includes("5806") && txt.includes("PERSONAL BEST");
			}`)
			if b, _ := ok.(bool); b {
				break
			}
			time.Sleep(60 * time.Millisecond)
		}
	})
	log.Printf("[link-shots] Captured Pilot My Practice LCD (%d bytes dataURL)", len(pilotLCD))

	// --- Render the 4 1600x920 JPEGs (Light = Five33 White SVG, Dark = Matte Carbon SVG) ---
	stageCtx, err := browser.NewContext(playwright.BrowserNewContextOptions{
		Viewport:          &playwright.Size{Width: 1600, Height: 920},
		DeviceScaleFactor: playwright.Float(1.0),
	})
	if err != nil {
		log.Fatalf("stageCtx: %v", err)
	}
	defer stageCtx.Close()
	stagePage, err := stageCtx.NewPage()
	if err != nil {
		log.Fatalf("stagePage: %v", err)
	}

	outDir := filepath.Join("docs-site", "static", "images")
	type shotSpec struct {
		filename string
		banner   string
		lcdURL   string
		svg      string
		dark     bool
	}
	shots := []shotSpec{
		{
			filename: "slaprf-link-pilot-screen.jpg",
			banner:   "PILOT VIEW ON RADIO: MY PRACTICE",
			lcdURL:   pilotLCD,
			svg:      lightSVG,
			dark:     false,
		},
		{
			filename: "slaprf-link-pilot-screen-dark.jpg",
			banner:   "PILOT VIEW ON RADIO: MY PRACTICE",
			lcdURL:   pilotLCD,
			svg:      darkSVG,
			dark:     true,
		},
		{
			filename: "slaprf-link-director-screen.jpg",
			banner:   "RACE DIRECTOR VIEW ON RADIO: HEAT CONTROL",
			lcdURL:   directorLCD,
			svg:      lightSVG,
			dark:     false,
		},
		{
			filename: "slaprf-link-director-screen-dark.jpg",
			banner:   "RACE DIRECTOR VIEW ON RADIO: HEAT CONTROL",
			lcdURL:   directorLCD,
			svg:      darkSVG,
			dark:     true,
		},
	}

	for _, sh := range shots {
		docHTML := buildStageHTML(sh.banner, sh.lcdURL, sh.svg, sh.dark)
		if err := stagePage.SetContent(docHTML, playwright.PageSetContentOptions{
			WaitUntil: playwright.WaitUntilStateLoad,
		}); err != nil {
			log.Fatalf("SetContent(%s): %v", sh.filename, err)
		}
		_, _ = stagePage.Evaluate(`() => document.fonts ? document.fonts.ready : Promise.resolve()`)
		time.Sleep(120 * time.Millisecond)

		outPath := filepath.Join(outDir, sh.filename)
		_, err := stagePage.Screenshot(playwright.PageScreenshotOptions{
			Path:    playwright.String(outPath),
			Type:    playwright.ScreenshotTypeJpeg,
			Quality: playwright.Int(92),
		})
		if err != nil {
			log.Fatalf("Screenshot(%s): %v", outPath, err)
		}
		log.Printf("[link-shots] Wrote %s", outPath)
	}
}
