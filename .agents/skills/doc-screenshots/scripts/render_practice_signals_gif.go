//go:build ignore

// Deterministic 2x-supersampled Dark & Light animated GIF generator for README.md's
// Live 50 Hz Multi-Gate RSSI Scope showcase (`docs/slaprf-signals-2x-{dark,light}.gif`).
//
// Usage from repo root:
//   go run .agents/skills/doc-screenshots/scripts/render_practice_signals_gif.go
package main

import (
	"flag"
	"fmt"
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
	signalsGifFps      = 20
	signalsFrameCount  = 84 // 4.2s @ 20 FPS
	signalsGifWidthPx  = 960
	signalsViewportW   = 1440
	signalsViewportH   = 860
	signalsSpeedMult   = 1.6
	signalsWarmupDelay = 15500 * time.Millisecond
)

func encodeSignalsPaletteGIF(framesDir, outGIF string) error {
	tmpDir, err := os.MkdirTemp("", "slaprf-sig-pal-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmpDir)
	palettePath := filepath.Join(tmpDir, "palette.png")
	inputPattern := filepath.Join(framesDir, "frame_%03d.png")

	filterGen := fmt.Sprintf("fps=%d,scale=%d:-1:flags=lanczos,palettegen=max_colors=256:stats_mode=diff", signalsGifFps, signalsGifWidthPx)
	cmdGen := exec.Command("ffmpeg", "-y", "-framerate", fmt.Sprintf("%d", signalsGifFps), "-i", inputPattern, "-vf", filterGen, palettePath)
	if out, err := cmdGen.CombinedOutput(); err != nil {
		return fmt.Errorf("palettegen failed: %v\n%s", err, string(out))
	}

	filterUse := fmt.Sprintf("fps=%d,scale=%d:-1:flags=lanczos [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle", signalsGifFps, signalsGifWidthPx)
	if err := os.MkdirAll(filepath.Dir(outGIF), 0o755); err != nil {
		return err
	}
	cmdUse := exec.Command(
		"ffmpeg", "-y",
		"-framerate", fmt.Sprintf("%d", signalsGifFps),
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
	siteDirFlag := flag.String("site", "", "Prebuilt WASM-free static site directory (builds into temp dir if omitted)")
	outPrefix := flag.String("out", "docs/slaprf-signals-2x", "Output prefix (<out>-dark.gif and <out>-light.gif)")
	flag.Parse()

	repoRoot, err := filepath.Abs(".")
	if err != nil {
		log.Fatal(err)
	}

	tmpBuildDir, err := os.MkdirTemp("", "slaprf-sig-site-*")
	if err != nil {
		log.Fatal(err)
	}
	defer os.RemoveAll(tmpBuildDir)

	siteDir := strings.TrimSpace(*siteDirFlag)
	if siteDir == "" {
		siteDir = filepath.Join(tmpBuildDir, "site")
		log.Printf("[render-signals-gif] Building static UI into %s...", siteDir)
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

	var sharedClipH float64

	for _, mode := range []struct {
		name   string
		scheme *playwright.ColorScheme
	}{
		{"dark", playwright.ColorSchemeDark},
		{"light", playwright.ColorSchemeLight},
	} {
		log.Printf("[render-signals-gif] Rendering %s frames...", mode.name)
		dbDir, err := os.MkdirTemp("", "slaprf-sig-db-"+mode.name+"-*")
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

		framesDir, err := os.MkdirTemp("", "slaprf-sig-frames-"+mode.name+"-*")
		if err != nil {
			httpSrv.Close()
			pSrv.Close()
			_ = os.RemoveAll(dbDir)
			log.Fatal(err)
		}

		ctx, err := browser.NewContext(playwright.BrowserNewContextOptions{
			BaseURL:           playwright.String(httpSrv.URL),
			Viewport:          &playwright.Size{Width: signalsViewportW, Height: signalsViewportH},
			DeviceScaleFactor: playwright.Float(2.0),
			ColorScheme:       mode.scheme,
		})
		if err != nil {
			log.Fatal(err)
		}
		_ = ctx.AddInitScript(playwright.Script{
			Content: playwright.String(`window.sessionStorage.setItem("slaprf.boot_seen", "1");`),
		})

		page, err := ctx.NewPage()
		if err != nil {
			log.Fatal(err)
		}

		if _, err := page.Goto(httpSrv.URL + "/#/practice"); err != nil {
			log.Fatal(err)
		}
		_, err = page.Evaluate(fmt.Sprintf(`async () => {
			await fetch("/v1/storage:restoreDemo", { method: "POST" });
			await fetch("/v1/sim/slaprf/hub-usb", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ connected: true }) });
			await fetch("/v1/sim", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ running: true, speedMultiplier: %v }) });
		}`, signalsSpeedMult))
		if err != nil {
			log.Fatalf("seed demo: %v", err)
		}

		// Warm up on #/practice first so the 15s telemetry ring buffer is 100% populated
		// with steady-state passes before PilotRssiChart mounts and latches its initial Auto Y bounds.
		time.Sleep(signalsWarmupDelay)

		if _, err := page.Goto(httpSrv.URL + "/#/practice/open-track-practice/signals"); err != nil {
			log.Fatal(err)
		}
		if _, err := page.WaitForSelector(".rc-signals-card-box canvas"); err != nil {
			log.Fatalf("wait signals canvas: %v", err)
		}
		_, _ = page.Evaluate(`() => document.fonts ? document.fonts.ready : Promise.resolve()`)

		// Apply explicit dark/light theme and suppress focus rings
		_, _ = page.Evaluate(`(mode) => {
			const btn = document.querySelector('button[data-set-theme="' + mode + '"]');
			if (btn) btn.click();
			const s = document.createElement("style");
			s.textContent = "*:focus, *:focus-visible { outline: none !important; box-shadow: none !important; }";
			document.head.appendChild(s);
			if (document.activeElement && typeof document.activeElement.blur === "function") {
				document.activeElement.blur();
			}
		}`, mode.name)
		_ = page.Mouse().Move(5, 5)
		time.Sleep(600 * time.Millisecond)

		if sharedClipH == 0 {
			rawBottom, evalErr := page.Evaluate(`() => {
				const box = document.querySelector(".rc-signals-card-box");
				if (box) {
					const r = box.getBoundingClientRect();
					if (r.height > 0) return r.bottom;
				}
				return 760;
			}`)
			if evalErr != nil {
				log.Fatal(evalErr)
			}
			clipH := 760.0
			if f, ok := rawBottom.(float64); ok && f > 200 {
				clipH = math.Ceil(f + 24)
			}
			if clipH > float64(signalsViewportH) {
				clipH = float64(signalsViewportH)
			}
			sharedClipH = clipH
		}

		clip := &playwright.Rect{
			X:      0,
			Y:      0,
			Width:  float64(signalsViewportW),
			Height: sharedClipH,
		}

		frameInterval := time.Second / signalsGifFps
		nextTick := time.Now()
		for i := 0; i < signalsFrameCount; i++ {
			framePath := filepath.Join(framesDir, fmt.Sprintf("frame_%03d.png", i))
			if _, err := page.Screenshot(playwright.PageScreenshotOptions{
				Path: playwright.String(framePath),
				Type: playwright.ScreenshotTypePng,
				Clip: clip,
			}); err != nil {
				log.Fatal(err)
			}
			nextTick = nextTick.Add(frameInterval)
			if sleepDur := time.Until(nextTick); sleepDur > 0 {
				time.Sleep(sleepDur)
			}
		}

		_ = ctx.Close()
		httpSrv.Close()
		pSrv.Close()
		_ = os.RemoveAll(dbDir)

		outGIF := filepath.Join(repoRoot, fmt.Sprintf("%s-%s.gif", *outPrefix, mode.name))
		if err := encodeSignalsPaletteGIF(framesDir, outGIF); err != nil {
			_ = os.RemoveAll(framesDir)
			log.Fatal(err)
		}
		_ = os.RemoveAll(framesDir)
		st, _ := os.Stat(outGIF)
		log.Printf("[render-signals-gif] Wrote %s (%d frames, %.2f MB)", outGIF, signalsFrameCount, float64(st.Size())/(1024*1024))
	}
}
