//go:build ignore

// Deterministic 2x-supersampled Dark & Light animated GIF generator for README.md's
// Post-Heat RSSI Waveform Crossing Editor showcase (`docs/slaprf-rssi-editor-2x-{dark,light}.gif`).
//
// Choreographs a 102-frame @ 20 FPS (~5.1s) post-heat review on Bay Area Championship (`GF-1`):
//   1. Cross out a false mid-lap RF spike (`Ignored`) so Lap 2 heals automatically
//   2. Click `+ Add Crossing`, hover the unmarked 3rd RSSI peak, and drop a new `Lap 3` pin
//   3. Drag the `Lap 3` pin directly under the 5.8 GHz peak crest and click `Save Changes`
//
// Usage from repo root:
//   go run .agents/skills/doc-screenshots/scripts/render_rssi_editor_gif.go
package main

import (
	"flag"
	"fmt"
	"io"
	"log"
	"math"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/mxschmitt/playwright-go"

	"slaprf/internal/portable"
)

const (
	editorGifFps     = 20
	editorGifWidthPx = 920
	editorViewportW  = 1280
	editorViewportH  = 1100
)

func encodeEditorPaletteGIF(framesDir, outGIF string) error {
	tmpDir, err := os.MkdirTemp("", "slaprf-ed-pal-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmpDir)
	palettePath := filepath.Join(tmpDir, "palette.png")
	inputPattern := filepath.Join(framesDir, "frame_%03d.png")

	filterGen := fmt.Sprintf("fps=%d,scale=%d:-1:flags=lanczos,palettegen=max_colors=256:stats_mode=diff", editorGifFps, editorGifWidthPx)
	cmdGen := exec.Command("ffmpeg", "-y", "-framerate", fmt.Sprintf("%d", editorGifFps), "-i", inputPattern, "-vf", filterGen, palettePath)
	if out, err := cmdGen.CombinedOutput(); err != nil {
		return fmt.Errorf("palettegen failed: %v\n%s", err, string(out))
	}

	filterUse := fmt.Sprintf("fps=%d,scale=%d:-1:flags=lanczos [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle", editorGifFps, editorGifWidthPx)
	if err := os.MkdirAll(filepath.Dir(outGIF), 0o755); err != nil {
		return err
	}
	cmdUse := exec.Command(
		"ffmpeg", "-y",
		"-framerate", fmt.Sprintf("%d", editorGifFps),
		"-i", inputPattern,
		"-i", palettePath,
		"-lavfi", filterUse,
		"-loop", "0",
		outGIF,
	)
	if out, err := cmdUse.CombinedOutput(); err != nil {
		return fmt.Errorf("paletteuse failed: %v\n%s", err, string(out))
	}
	return nil
}

func copyFrameFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

func easeInOutCubic(t float64) float64 {
	if t < 0.5 {
		return 4 * t * t * t
	}
	p := -2*t + 2
	return 1 - (p*p*p)/2
}

func toF64(v any) float64 {
	switch n := v.(type) {
	case float64:
		return n
	case int:
		return float64(n)
	case int64:
		return float64(n)
	}
	return 0
}

func main() {
	siteDirFlag := flag.String("site", "", "Prebuilt WASM-free static site directory (builds into temp dir if omitted)")
	outPrefix := flag.String("out", "docs/slaprf-rssi-editor-2x", "Output prefix (<out>-dark.gif and <out>-light.gif)")
	flag.Parse()

	repoRoot, err := filepath.Abs(".")
	if err != nil {
		log.Fatal(err)
	}

	tmpBuildDir, err := os.MkdirTemp("", "slaprf-ed-site-*")
	if err != nil {
		log.Fatal(err)
	}
	defer os.RemoveAll(tmpBuildDir)

	siteDir := strings.TrimSpace(*siteDirFlag)
	if siteDir == "" {
		siteDir = filepath.Join(tmpBuildDir, "site")
		log.Printf("[render-editor-gif] Building static UI into %s...", siteDir)
		cmd := exec.Command("go", "run", "./cmd/build-web", "-web", "./web", "-out", siteDir, "-skip-wasm", "-skip-docs")
		cmd.Dir = repoRoot
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		if err := cmd.Run(); err != nil {
			log.Fatalf("build-web failed: %v", err)
		}
		_ = exec.Command("git", "-C", repoRoot, "checkout", "--", "internal/api/generated/version.json").Run()
	}

	pw, err := playwright.Run()
	if err != nil {
		log.Fatal(err)
	}
	defer pw.Stop()

	browser, err := pw.Chromium.Launch(playwright.BrowserTypeLaunchOptions{
		Headless: playwright.Bool(true),
	})
	if err != nil {
		log.Fatal(err)
	}
	defer browser.Close()

	var sharedClip *playwright.Rect

	for _, mode := range []struct {
		name   string
		scheme *playwright.ColorScheme
	}{
		{"dark", playwright.ColorSchemeDark},
		{"light", playwright.ColorSchemeLight},
	} {
		log.Printf("[render-editor-gif] Rendering %s frames...", mode.name)
		dbDir, err := os.MkdirTemp("", "slaprf-ed-db-"+mode.name+"-*")
		if err != nil {
			log.Fatal(err)
		}
		pSrv := portable.NewServer(portable.Config{
			Version:         "showcase",
			StaticFS:        os.DirFS(siteDir),
			DBPath:          filepath.Join(dbDir, "showcase.db"),
			AllowLANOrigins: true,
		})
		httpSrv := httptest.NewServer(pSrv.Handler())

		framesDir, err := os.MkdirTemp("", "slaprf-ed-frames-"+mode.name+"-*")
		if err != nil {
			httpSrv.Close()
			pSrv.Close()
			_ = os.RemoveAll(dbDir)
			log.Fatal(err)
		}

		ctx, err := browser.NewContext(playwright.BrowserNewContextOptions{
			BaseURL:           playwright.String(httpSrv.URL),
			Viewport:          &playwright.Size{Width: editorViewportW, Height: editorViewportH},
			DeviceScaleFactor: playwright.Float(2.0),
			ColorScheme:       mode.scheme,
		})
		if err != nil {
			log.Fatal(err)
		}
		_ = ctx.AddInitScript(playwright.Script{
			Content: playwright.String(`window.__SLAPRF_E2E_FAST_BOOT__ = true; window.sessionStorage.setItem("slaprf.boot_seen", "1");`),
		})

		page, err := ctx.NewPage()
		if err != nil {
			log.Fatal(err)
		}

		if _, err := page.Goto(httpSrv.URL + "/#/practice"); err != nil {
			log.Fatal(err)
		}

		// Restore demo, reopen Bay Area Championship, unlock Grand Final (GF-1), and seed
		// FAERRY (slot 1) with a realistic pre-confirm review scenario:
		//   - Delete original Lap 3 crossing so the 3rd RSSI peak (~39.4s) is unmarked (2/3 laps)
		//   - Insert a false mid-lap trigger at 20300 ms between Lap 1 and Lap 2
		rawSlot, err := page.Evaluate(`async () => {
			await fetch("/v1/storage:restoreDemo", { method: "POST" });
			const evRes = await fetch("/v1/state");
			const st = await evRes.json();
			const races = (st.eventState && st.eventState.races) || [];
			const champ = races.find((r) => r.config && r.config.eventName === "Bay Area Championship");
			if (!champ) throw new Error("Bay Area Championship not found");
			const raceId = champ.raceId;
			const encSid = encodeURIComponent(raceId);

			await fetch("/v1/race/sessions/" + encSid + ":reopen", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ preemptOngoing: true }),
			});

			const gf = (champ.heats || []).find((h) => h.id === "GF-1") || champ.heats[champ.heats.length - 1];
			const encHid = encodeURIComponent(gf.id);
			await fetch("/v1/race/sessions/" + encSid + "/heats/" + encHid + ":control", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ action: "unlock" }),
			});

			const st2 = await (await fetch("/v1/state")).json();
			const champ2 = (st2.eventState?.races || []).find((r) => r.raceId === raceId) || st2.raceState;
			const gf2 = (champ2.heats || []).find((h) => h.id === gf.id);
			const seat = (gf2.seats || []).find((s) => s.callsign === "FAERRY") || gf2.seats[0];
			const slot = seat.pilotSlotIndex;
			const crossings = seat.crossings || [];
			if (crossings.length >= 4) {
				const lastCid = crossings[crossings.length - 1].crossingId;
				await fetch("/v1/race/sessions/" + encSid + "/heats/" + encHid + "/pilots/" + slot + ":marshal", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						raceId,
						heatId: gf.id,
						pilotSlotIndex: slot,
						action: "delete_crossing",
						crossingId: lastCid,
					}),
				});
			}
			await fetch("/v1/race/sessions/" + encSid + "/heats/" + encHid + "/pilots/" + slot + ":marshal", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					raceId,
					heatId: gf.id,
					pilotSlotIndex: slot,
					action: "add_crossing",
					offsetMs: 20400,
				}),
			});
			return slot;
		}`)
		if err != nil {
			log.Fatalf("seed review scenario: %v", err)
		}
		targetSlot := int(toF64(rawSlot))
		openSelector := fmt.Sprintf(`button[data-open-lap-editor="%d"]`, targetSlot)

		if _, err := page.Goto(httpSrv.URL + "/#/races/bay-area-championship/control"); err != nil {
			log.Fatal(err)
		}
		if _, err := page.WaitForSelector(openSelector); err != nil {
			log.Fatalf("wait open-lap-editor (%s): %v", openSelector, err)
		}
		_, _ = page.Evaluate(`() => document.fonts ? document.fonts.ready : Promise.resolve()`)

		// Apply explicit theme, open FAERRY's RSSI Crossing Editor modal, and inject clean cursor overlay
		_, err = page.Evaluate(`({ mode, openSelector }) => {
			const btn = document.querySelector('button[data-set-theme="' + mode + '"]');
			if (btn) btn.click();
			const s = document.createElement("style");
			s.textContent = ` + "`" + `
				*:focus, *:focus-visible { outline: none !important; box-shadow: none !important; }
				.slaprf-modal.lap-editor-modal:not(.is-practice-signals-editor) {
					height: 812px !important;
					max-height: 812px !important;
				}
				#__gif-cursor {
					position: fixed;
					left: 0;
					top: 0;
					width: 26px;
					height: 26px;
					pointer-events: none;
					z-index: 2147483647;
					transform: translate(-3px, -2px);
					filter: drop-shadow(0 2px 4px rgba(0,0,0,0.45));
				}
				#__gif-cursor-ring {
					position: fixed;
					left: 0;
					top: 0;
					width: 26px;
					height: 26px;
					border-radius: 50%;
					border: 2.2px solid #fbbf24;
					background: rgba(251, 191, 36, 0.18);
					pointer-events: none;
					z-index: 2147483646;
					transform: translate(-13px, -13px) scale(0.5);
					opacity: 0;
				}
				#__gif-cursor-ring.is-down {
					opacity: 1;
					transform: translate(-13px, -13px) scale(1);
				}
			` + "`" + `;
			document.head.appendChild(s);

			const ring = document.createElement("div");
			ring.id = "__gif-cursor-ring";
			const cur = document.createElement("div");
			cur.id = "__gif-cursor";
			cur.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M4 2.5L4 19.2L8.4 15.1L11.5 21.5L14.2 20.2L11.1 13.8L17.2 13.8Z" fill="#ffffff" stroke="#0f172a" stroke-width="1.7" stroke-linejoin="round"/></svg>';
			document.body.append(ring, cur);

			window.__setGifCursor = (x, y, down) => {
				cur.style.left = x + "px";
				cur.style.top = y + "px";
				ring.style.left = x + "px";
				ring.style.top = y + "px";
				ring.classList.toggle("is-down", Boolean(down));
			};

			const openBtn = document.querySelector(openSelector);
			if (openBtn) openBtn.click();
		}`, map[string]any{"mode": mode.name, "openSelector": openSelector})
		if err != nil {
			log.Fatal(err)
		}

		if _, err := page.WaitForSelector(".lap-editor-modal svg[data-lap-ed-svg]"); err != nil {
			log.Fatalf("wait lap-editor-modal: %v", err)
		}
		time.Sleep(250 * time.Millisecond)

		modalLoc := page.Locator(".lap-editor-modal").First()
		if sharedClip == nil {
			box, err := modalLoc.BoundingBox()
			if err != nil || box == nil {
				log.Fatalf("missing modal bounding box: %v", err)
			}
			pad := 14.0
			x := math.Max(0, math.Floor(box.X-pad))
			y := math.Max(0, math.Floor(box.Y-pad))
			w := math.Min(float64(editorViewportW)-x, math.Ceil(box.Width+pad*2))
			h := math.Min(float64(editorViewportH)-y, math.Ceil(box.Height+pad*2))
			sharedClip = &playwright.Rect{X: x, Y: y, Width: w, Height: h}
		}

		frameIdx := 0
		var lastPNG string
		curX := sharedClip.X + sharedClip.Width*0.68
		curY := sharedClip.Y + sharedClip.Height*0.20

		moveCursor := func(x, y float64, down bool) {
			curX, curY = x, y
			_ = page.Mouse().Move(x, y)
			_, _ = page.Evaluate(`({x, y, down}) => window.__setGifCursor(x, y, down)`, map[string]any{
				"x": x, "y": y, "down": down,
			})
		}

		snapFrame := func() {
			framePath := filepath.Join(framesDir, fmt.Sprintf("frame_%03d.png", frameIdx))
			if _, err := page.Screenshot(playwright.PageScreenshotOptions{
				Path: playwright.String(framePath),
				Type: playwright.ScreenshotTypePng,
				Clip: sharedClip,
			}); err != nil {
				log.Fatal(err)
			}
			lastPNG = framePath
			frameIdx++
		}

		holdFrames := func(n int) {
			for i := 0; i < n; i++ {
				if lastPNG != "" && i > 0 {
					dst := filepath.Join(framesDir, fmt.Sprintf("frame_%03d.png", frameIdx))
					if err := copyFrameFile(lastPNG, dst); err != nil {
						log.Fatal(err)
					}
					frameIdx++
				} else {
					snapFrame()
				}
			}
		}

		glideTo := func(tx, ty float64, steps int, down bool) {
			sx, sy := curX, curY
			for s := 1; s <= steps; s++ {
				u := easeInOutCubic(float64(s) / float64(steps))
				nx := sx + (tx-sx)*u
				ny := sy + (ty-sy)*u
				moveCursor(nx, ny, down)
				snapFrame()
			}
		}

		clickAt := func(tx, ty float64) {
			moveCursor(tx, ty, true)
			_ = page.Mouse().Down()
			snapFrame()
			snapFrame()
			_ = page.Mouse().Up()
			moveCursor(tx, ty, false)
			snapFrame()
		}

		centerOf := func(loc playwright.Locator) (float64, float64) {
			b, err := loc.BoundingBox()
			if err != nil || b == nil {
				log.Fatalf("missing target bounding box: %v", err)
			}
			return b.X + b.Width*0.5, b.Y + b.Height*0.5
		}

		// Initial hold (6 frames) showing bogus mid-lap trigger + unmarked 3rd RSSI peak
		moveCursor(curX, curY, false)
		holdFrames(6)

		// Beat 1: Glide to the bogus mid-lap crossing row's Invalidate button (row index 2: HS=0, Lap1=1, Bogus=2) and click it
		bogusToggle := page.Locator(".lap-editor-modal button[data-lap-ed-toggle]").Nth(1) // HS has no toggle, so index 0=Lap1, 1=Bogus!
		bx, by := centerOf(bogusToggle)
		glideTo(bx, by, 10, false)
		clickAt(bx, by)
		holdFrames(6)

		// Beat 2: Glide to "+ Add Crossing" and click it
		addBtn := page.Locator(".lap-editor-modal button[data-lap-ed-add-mode]").First()
		ax, ay := centerOf(addBtn)
		glideTo(ax, ay, 10, false)
		clickAt(ax, ay)
		holdFrames(3)

		// Locate the unmarked 3rd RSSI peak on svg[data-lap-ed-svg]
		rawPeak, err := page.Evaluate(`() => {
			const svg = document.querySelector("svg[data-lap-ed-svg]");
			const path = svg?.querySelector(".lap-ed-rssi-line");
			if (!svg || !path) return null;
			const rect = svg.getBoundingClientRect();
			const vb = svg.viewBox?.baseVal;
			const vbW = (vb && vb.width > 0) ? vb.width : rect.width;
			const vbH = (vb && vb.height > 0) ? vb.height : rect.height;
			let maxPinX = 48;
			svg.querySelectorAll("g[data-crossing-pin] .lap-ed-pin-line").forEach((ln) => {
				const x1 = parseFloat(ln.getAttribute("x1") || "0");
				if (Number.isFinite(x1) && x1 > maxPinX) maxPinX = x1;
			});
			const d = path.getAttribute("d") || "";
			const re = /([0-9.]+),([0-9.]+)/g;
			let m;
			let bestX = vbW * 0.85;
			let bestY = vbH * 0.35;
			let found = false;
			while ((m = re.exec(d)) !== null) {
				const vx = parseFloat(m[1]);
				const vy = parseFloat(m[2]);
				if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;
				if (vx <= maxPinX + 24) continue;
				if (!found || vy < bestY) {
					bestX = vx;
					bestY = vy;
					found = true;
				}
			}
			return {
				peakX: rect.left + (bestX / vbW) * rect.width,
				dropY: rect.top + 0.48 * rect.height,
			};
		}`)
		if err != nil || rawPeak == nil {
			log.Fatalf("locate unmarked RSSI peak: %v", err)
		}
		pm := rawPeak.(map[string]any)
		peakX := toF64(pm["peakX"])
		dropY := toF64(pm["dropY"])
		dropX := peakX - 38.0

		// Glide onto graph slightly left of the 3rd peak (showing live dBm hover readout) and click to drop Lap 3 pin
		glideTo(dropX, dropY, 10, false)
		holdFrames(4)
		clickAt(dropX, dropY)
		holdFrames(4)

		// Beat 3: Grab the newly dropped Lap 3 pin pill and drag it smoothly right onto peakX
		newPinPill := page.Locator("svg[data-lap-ed-svg] g[data-crossing-pin] .lap-ed-pin-pill").Last()
		px, py := centerOf(newPinPill)
		glideTo(px, py, 6, false)
		moveCursor(px, py, true)
		_ = page.Mouse().Down()
		snapFrame()
		glideTo(peakX, py, 14, true)
		holdFrames(3)
		_ = page.Mouse().Up()
		moveCursor(peakX, py, false)
		holdFrames(5)

		// Beat 4: Glide to "Save Changes" and click to commit verified 3/3 laps
		saveBtn := page.Locator(".lap-editor-modal button[data-lap-ed-save]").First()
		sx, sy := centerOf(saveBtn)
		glideTo(sx, sy, 10, false)
		clickAt(sx, sy)
		time.Sleep(150 * time.Millisecond)
		// Hold verified 3/3 state cleanly before loop
		holdFrames(14)

		_ = ctx.Close()
		httpSrv.Close()
		pSrv.Close()
		_ = os.RemoveAll(dbDir)

		outGIF := filepath.Join(repoRoot, fmt.Sprintf("%s-%s.gif", *outPrefix, mode.name))
		if err := encodeEditorPaletteGIF(framesDir, outGIF); err != nil {
			_ = os.RemoveAll(framesDir)
			log.Fatal(err)
		}
		_ = os.RemoveAll(framesDir)
		st, _ := os.Stat(outGIF)
		log.Printf("[render-editor-gif] Wrote %s (%d frames, %.2f MB)", outGIF, frameIdx, float64(st.Size())/(1024*1024))
	}
}
