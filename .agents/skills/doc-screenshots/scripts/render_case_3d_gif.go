//go:build ignore

// Deterministic 2x-supersampled Dark & Light animated GIF generator for README.md's
// Interactive 3D Snap-Case Viewer showcase (`docs/slaprf-case-3d-2x-{dark,light}.gif`).
//
// Choreographs a 100% seamless 360-degree turntable loop (108 frames @ 24 FPS = 4.5s)
// on `/docs/hardware/3d-printed-cases/?board=xiao_c5` (`SMA-ANT`), demonstrating:
//   1. Closed assembled snap-case orbit
//   2. Smooth rail slide-open revealing the ESP32-C5 PCB, RF shield, USB-C & brass SMA bulkhead
//   3. Closing & toggling translucent X-ray shell mode (`Base` + `Snap Lid` -> X-ray)
//   4. Returning to Solid Closed at exact initial yaw/pitch for a zero-jump loop
//
// Usage from repo root:
//   go run .agents/skills/doc-screenshots/scripts/render_case_3d_gif.go
package main

import (
	"flag"
	"fmt"
	"log"
	"math"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"

	"github.com/mxschmitt/playwright-go"
)

const (
	caseGifFps     = 18
	caseFrameCount = 81 // 4.5s @ 18 FPS
	caseGifWidthPx = 760
)

func ensureCaseDocsSite(repoRoot, siteFlag string) (string, func(), error) {
	if siteFlag != "" {
		return siteFlag, func() {}, nil
	}
	defaultSite := filepath.Join(repoRoot, "_site")
	casesHTML := filepath.Join(defaultSite, "docs", "hardware", "3d-printed-cases", "index.html")
	if _, err := os.Stat(casesHTML); err == nil {
		return defaultSite, func() {}, nil
	}
	tmpSite, err := os.MkdirTemp("", "slaprf-case-gif-site-*")
	if err != nil {
		return "", nil, err
	}
	cleanup := func() { _ = os.RemoveAll(tmpSite) }
	log.Printf("[render-case-gif] Building docs into %s...", tmpSite)
	cmd := exec.Command(
		"go", "run", "./cmd/build-docs",
		"-web", "./web",
		"-docs", "./docs-site",
		"-out", filepath.Join(tmpSite, "docs"),
		"-base-url", "/docs/",
		"-skip-firmware",
	)
	cmd.Dir = repoRoot
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		cleanup()
		return "", nil, err
	}
	return tmpSite, cleanup, nil
}

func encodeCasePaletteGIF(framesDir, outGIF string) error {
	tmpDir, err := os.MkdirTemp("", "slaprf-case-pal-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmpDir)
	palettePath := filepath.Join(tmpDir, "palette.png")
	inputPattern := filepath.Join(framesDir, "frame_%03d.png")

	filterGen := fmt.Sprintf("fps=%d,scale=%d:-1:flags=lanczos,palettegen=max_colors=256:stats_mode=diff", caseGifFps, caseGifWidthPx)
	cmdGen := exec.Command("ffmpeg", "-y", "-framerate", fmt.Sprintf("%d", caseGifFps), "-i", inputPattern, "-vf", filterGen, palettePath)
	if out, err := cmdGen.CombinedOutput(); err != nil {
		return fmt.Errorf("palettegen failed: %v\n%s", err, string(out))
	}

	filterUse := fmt.Sprintf("fps=%d,scale=%d:-1:flags=lanczos [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle", caseGifFps, caseGifWidthPx)
	if err := os.MkdirAll(filepath.Dir(outGIF), 0o755); err != nil {
		return err
	}
	cmdUse := exec.Command(
		"ffmpeg", "-y",
		"-framerate", fmt.Sprintf("%d", caseGifFps),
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

func main() {
	siteFlag := flag.String("site", "", "Existing site root containing docs/ (defaults to ./_site or temp build)")
	outPrefix := flag.String("out", "docs/slaprf-case-3d-2x", "Output prefix (<out>-dark.gif and <out>-light.gif)")
	flag.Parse()

	repoRoot, err := filepath.Abs(".")
	if err != nil {
		log.Fatal(err)
	}
	siteRoot, cleanupSite, err := ensureCaseDocsSite(repoRoot, *siteFlag)
	if err != nil {
		log.Fatalf("ensure docs site: %v", err)
	}
	defer cleanupSite()

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	defer ln.Close()
	go func() {
		_ = http.Serve(ln, http.FileServer(http.Dir(siteRoot)))
	}()
	baseURL := "http://" + ln.Addr().String()

	pw, err := playwright.Run()
	if err != nil {
		log.Fatal(err)
	}
	defer pw.Stop()

	browser, err := pw.Chromium.Launch(playwright.BrowserTypeLaunchOptions{
		Headless: playwright.Bool(true),
		Args: []string{
			"--enable-webgl",
			"--ignore-gpu-blocklist",
			"--use-gl=angle",
			"--use-angle=swiftshader",
		},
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
		log.Printf("[render-case-gif] Rendering %s frames...", mode.name)
		framesDir, err := os.MkdirTemp("", "slaprf-case-frames-"+mode.name+"-*")
		if err != nil {
			log.Fatal(err)
		}

		ctx, err := browser.NewContext(playwright.BrowserNewContextOptions{
			Viewport:          &playwright.Size{Width: 1280, Height: 1400},
			DeviceScaleFactor: playwright.Float(2.0),
			ColorScheme:       mode.scheme,
		})
		if err != nil {
			log.Fatal(err)
		}

		// Preserve WebGL2 backbuffer and install frame-accurate rAF stepper hook
		_ = ctx.AddInitScript(playwright.Script{
			Content: playwright.String(`(() => {
				const origGetContext = HTMLCanvasElement.prototype.getContext;
				HTMLCanvasElement.prototype.getContext = function(type, attrs) {
					if (type === "webgl2" || type === "webgl") {
						attrs = Object.assign({}, attrs || {}, { preserveDrawingBuffer: true });
					}
					return origGetContext.call(this, type, attrs);
				};

				window.__manualRaf = false;
				window.__rafQueue = [];
				const origRaf = window.requestAnimationFrame.bind(window);
				window.requestAnimationFrame = function(cb) {
					if (!window.__manualRaf) {
						return origRaf(cb);
					}
					const id = Math.floor(Math.random() * 1e9) + 1;
					window.__rafQueue.push({ id, cb });
					return id;
				};
				window.__flushRafAt = function(tsMs) {
					let guard = 0;
					while (window.__rafQueue.length > 0 && guard < 8) {
						const batch = window.__rafQueue.splice(0, window.__rafQueue.length);
						for (const item of batch) {
							item.cb(tsMs);
						}
						guard++;
					}
				};
			})();`),
		})

		page, err := ctx.NewPage()
		if err != nil {
			log.Fatal(err)
		}

		if _, err := page.Goto(baseURL + "/docs/hardware/3d-printed-cases/?board=xiao_c5"); err != nil {
			log.Fatal(err)
		}
		if _, err := page.WaitForSelector(`.doc-case-viewer-card .doc-case-viewer-meta[data-ready="1"]`); err != nil {
			log.Fatalf("wait 3d model ready: %v", err)
		}

		// Select SMA-ANT variant so the brass SMA bulkhead, coax pigtail, and green XIAO PCB are all visible
		_, err = page.Evaluate(`() => {
			const btns = Array.from(document.querySelectorAll('.doc-case-viewer-card [aria-label="Case variant"] button'));
			const sma = btns.find((b) => (b.textContent || "").includes("SMA-ANT"));
			if (sma) sma.click();
		}`)
		if err != nil {
			log.Fatal(err)
		}
		if _, err := page.WaitForFunction(`() => {
			const card = document.querySelector('.doc-case-viewer-card');
			if (!card) return false;
			const status = card.querySelector('.doc-case-viewer-status');
			const meta = card.querySelector('.doc-case-viewer-meta');
			return status && status.hidden && meta && (meta.textContent || "").includes("46.7");
		}`, nil); err != nil {
			log.Fatalf("wait SMA-ANT model ready: %v", err)
		}
		_, _ = page.Evaluate("document.fonts && document.fonts.ready")
		_, _ = page.Evaluate("window.scrollTo(0, 0)")

		// Suppress focus outlines, keep default calm hint text (don't arm wheel border), and enable manual rAF
		_, _ = page.Evaluate(`() => {
			const s = document.createElement("style");
			s.textContent = "*:focus, *:focus-visible { outline: none !important; box-shadow: none !important; } .doc-case-viewer-stage.is-wheel-armed { border-color: transparent !important; box-shadow: none !important; }";
			document.head.appendChild(s);
			window.__manualRaf = true;
		}`)
		_ = page.Mouse().Move(2, 2)

		cardLoc := page.Locator(".doc-case-viewer-card").First()
		stageLoc := cardLoc.Locator(".doc-case-viewer-stage")
		stageBox, err := stageLoc.BoundingBox()
		if err != nil || stageBox == nil {
			log.Fatalf("missing stage bounding box: %v", err)
		}

		if sharedClip == nil {
			cardBox, err := cardLoc.BoundingBox()
			if err != nil || cardBox == nil {
				log.Fatalf("missing card bounding box: %v", err)
			}
			sharedClip = &playwright.Rect{
				X:      math.Floor(cardBox.X),
				Y:      math.Floor(cardBox.Y),
				Width:  math.Ceil(cardBox.Width),
				Height: math.Ceil(cardBox.Height),
			}
		}

		// Start synthetic orbit pointer session on stage so dx/dy updates yaw & pitch smoothly
		startX := stageBox.X + stageBox.Width*0.5
		startY := stageBox.Y + stageBox.Height*0.5
		_, err = page.Evaluate(`({ x, y }) => {
			const stage = document.querySelector(".doc-case-viewer-card .doc-case-viewer-stage");
			stage.setPointerCapture = () => {};
			stage.dispatchEvent(new PointerEvent("pointerdown", {
				pointerId: 42,
				clientX: x,
				clientY: y,
				button: 0,
				buttons: 1,
				bubbles: true,
			}));
			// Keep hint text clean rather than switching mid-loop
			const hint = stage.querySelector(".doc-case-viewer-hint");
			if (hint) {
				hint.textContent = "Drag to rotate · Click Open or Print Plate · Click Base / Snap Lid / Board for X-ray";
			}
		}`, map[string]any{"x": startX, "y": startY})
		if err != nil {
			log.Fatal(err)
		}

		// Full 360-degree yaw orbit: yaw -= dx * 0.0095 -> totalDx = 2*pi / 0.0095
		totalDx := (2.0 * math.Pi) / 0.0095
		tsMs := 1000.0
		dtMs := 1000.0 / float64(caseGifFps)

		for f := 0; f < caseFrameCount; f++ {
			// Choreographed UI state transitions (81 frames @ 18 FPS = 4.5s):
			// Viewer starts in its natural "Open" pose (openCurr = 1.0).
			// f == 22 (~1.22s): Click "Closed" -> lid glides down & slides forward to latch shut
			// f == 37 (~2.06s): Click "Base" & "Snap Lid" -> translucent X-ray shell view while closed
			// f == 58 (~3.22s): Restore Solid + click "Open" -> lid unlatches & lifts back to openCurr = 1.0 before f == 80 for a zero-jump loop
			switch f {
			case 22:
				_, _ = page.Evaluate(`() => {
					const btns = Array.from(document.querySelectorAll('.doc-case-viewer-card [aria-label="Enclosure view mode"] button'));
					const closedBtn = btns.find((b) => b.textContent === "Closed");
					if (closedBtn) closedBtn.click();
				}`)
			case 37:
				_, _ = page.Evaluate(`() => {
					const chips = Array.from(document.querySelectorAll('.doc-case-viewer-card .doc-case-legend-chip'));
					for (const chip of chips) {
						const txt = chip.textContent || "";
						if (txt.includes("Base") || txt.includes("Snap Lid")) chip.click();
					}
				}`)
			case 58:
				_, _ = page.Evaluate(`() => {
					const chips = Array.from(document.querySelectorAll('.doc-case-viewer-card .doc-case-legend-chip'));
					for (const chip of chips) {
						const txt = chip.textContent || "";
						if (txt.includes("Base") || txt.includes("Snap Lid")) {
							chip.click();
							chip.click();
						}
					}
					const btns = Array.from(document.querySelectorAll('.doc-case-viewer-card [aria-label="Enclosure view mode"] button'));
					const openBtn = btns.find((b) => b.textContent === "Open");
					if (openBtn) openBtn.click();
				}`)
			}

			u := float64(f) / float64(caseFrameCount)
			curX := startX + totalDx*u
			// Gentle pitch nod (+0.16 rad at midpoint) returning smoothly to 0 at u=0 and u=1
			curY := startY + (0.16/0.0085)*0.5*(1.0-math.Cos(2.0*math.Pi*u))

			tsMs += dtMs
			_, err = page.Evaluate(`({ x, y, ts }) => {
				const stage = document.querySelector(".doc-case-viewer-card .doc-case-viewer-stage");
				stage.dispatchEvent(new PointerEvent("pointermove", {
					pointerId: 42,
					clientX: x,
					clientY: y,
					button: 0,
					buttons: 1,
					bubbles: true,
				}));
				window.__flushRafAt(ts);
			}`, map[string]any{"x": curX, "y": curY, "ts": tsMs})
			if err != nil {
				log.Fatal(err)
			}

			framePath := filepath.Join(framesDir, fmt.Sprintf("frame_%03d.png", f))
			if _, err := page.Screenshot(playwright.PageScreenshotOptions{
				Path: playwright.String(framePath),
				Type: playwright.ScreenshotTypePng,
				Clip: sharedClip,
			}); err != nil {
				log.Fatal(err)
			}
		}

		_ = ctx.Close()

		outGIF := filepath.Join(repoRoot, fmt.Sprintf("%s-%s.gif", *outPrefix, mode.name))
		if err := encodeCasePaletteGIF(framesDir, outGIF); err != nil {
			_ = os.RemoveAll(framesDir)
			log.Fatal(err)
		}
		_ = os.RemoveAll(framesDir)
		st, _ := os.Stat(outGIF)
		log.Printf("[render-case-gif] Wrote %s (%d frames, %.2f MB)", outGIF, caseFrameCount, float64(st.Size())/(1024*1024))
	}
}
