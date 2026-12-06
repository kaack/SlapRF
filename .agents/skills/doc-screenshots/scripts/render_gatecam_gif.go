//go:build ignore

// Deterministic 2x-supersampled Dark & Light animated GIF generator for README.md's
// 240 FPS GateCam Optical Verification showcase (`docs/slaprf-gatecam-2x-{dark,light}.gif`).
//
// Usage from repo root:
//   go run .agents/skills/doc-screenshots/scripts/render_gatecam_gif.go
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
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
	targetBundleName = "2026-12-06-indoor-tinywhoop-usb-run2-240fps.zip"
	targetRowIdx     = 4  // Pass #5 (Lap 4: +0.39 ms Lap Error, +15.04 ms Gate Crossing Bias)
	startFramePos    = 8  // Drone entering right edge (~-175 ms)
	endFramePos      = 88 // Drone exiting left edge (~+158 ms)
	endHoldFrames    = 10 // ~0.42s hold at 24 FPS before seamless loop
	gifFps           = 24 // 240 FPS / 24 FPS = exact 0.1x (10x slow-motion) with 1:1 camera frames
	gifWidthPx       = 960
)

type remoteRunEntry struct {
	File string `json:"file"`
	Src  string `json:"src"`
}

func ensureBenchmarkZip(repoRoot string) (string, error) {
	localPath := filepath.Join(repoRoot, "benchmarks", targetBundleName)
	if st, err := os.Stat(localPath); err == nil && st.Size() > 0 {
		return localPath, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	cacheDir := filepath.Join(home, ".cache", "slaprf-gatecam")
	if err := os.MkdirAll(cacheDir, 0o755); err != nil {
		return "", err
	}
	cached := filepath.Join(cacheDir, targetBundleName)
	if st, err := os.Stat(cached); err == nil && st.Size() > 0 {
		return cached, nil
	}

	raw, err := os.ReadFile(filepath.Join(repoRoot, "benchmarks", "remote_runs.json"))
	if err != nil {
		return "", err
	}
	var runs []remoteRunEntry
	if err := json.Unmarshal(raw, &runs); err != nil {
		return "", err
	}
	var srcURL string
	for _, r := range runs {
		if r.File == targetBundleName {
			srcURL = r.Src
			break
		}
	}
	if srcURL == "" {
		return "", fmt.Errorf("bundle %s not found in benchmarks/remote_runs.json", targetBundleName)
	}
	log.Printf("[render-gif] Downloading %s...", srcURL)
	resp, err := http.Get(srcURL)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("HTTP %d fetching %s", resp.StatusCode, srcURL)
	}
	tmp := cached + ".part"
	fh, err := os.Create(tmp)
	if err != nil {
		return "", err
	}
	if _, err := io.Copy(fh, resp.Body); err != nil {
		fh.Close()
		return "", err
	}
	if err := fh.Close(); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, cached); err != nil {
		return "", err
	}
	return cached, nil
}

func ensureDocsSite(repoRoot, siteFlag string) (string, func(), error) {
	if siteFlag != "" {
		return siteFlag, func() {}, nil
	}
	defaultSite := filepath.Join(repoRoot, "_site")
	inspectorHTML := filepath.Join(defaultSite, "docs", "timing-accuracy", "gatecam-inspector", "index.html")
	if _, err := os.Stat(inspectorHTML); err == nil {
		return defaultSite, func() {}, nil
	}
	tmpSite, err := os.MkdirTemp("", "slaprf-gif-site-*")
	if err != nil {
		return "", nil, err
	}
	cleanup := func() { _ = os.RemoveAll(tmpSite) }
	log.Printf("[render-gif] Building docs into %s...", tmpSite)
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

func encodePaletteGIF(framesDir, outGIF string) error {
	tmpDir, err := os.MkdirTemp("", "slaprf-gif-pal-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmpDir)
	palettePath := filepath.Join(tmpDir, "palette.png")
	inputPattern := filepath.Join(framesDir, "frame_%03d.png")

	filterGen := fmt.Sprintf("fps=%d,scale=%d:-1:flags=lanczos,palettegen=max_colors=256:stats_mode=diff", gifFps, gifWidthPx)
	cmdGen := exec.Command("ffmpeg", "-y", "-framerate", fmt.Sprintf("%d", gifFps), "-i", inputPattern, "-vf", filterGen, palettePath)
	if out, err := cmdGen.CombinedOutput(); err != nil {
		return fmt.Errorf("palettegen failed: %v\n%s", err, string(out))
	}

	filterUse := fmt.Sprintf("fps=%d,scale=%d:-1:flags=lanczos [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle", gifFps, gifWidthPx)
	if err := os.MkdirAll(filepath.Dir(outGIF), 0o755); err != nil {
		return err
	}
	cmdUse := exec.Command(
		"ffmpeg", "-y",
		"-framerate", fmt.Sprintf("%d", gifFps),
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

func copyFile(src, dst string) error {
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

func main() {
	siteFlag := flag.String("site", "", "Existing site root containing docs/ (defaults to ./_site or temp build)")
	outPrefix := flag.String("out", "docs/slaprf-gatecam-2x", "Output prefix (<out>-dark.gif and <out>-light.gif)")
	flag.Parse()

	repoRoot, err := filepath.Abs(".")
	if err != nil {
		log.Fatal(err)
	}
	zipPath, err := ensureBenchmarkZip(repoRoot)
	if err != nil {
		log.Fatalf("ensure benchmark zip: %v", err)
	}
	siteRoot, cleanupSite, err := ensureDocsSite(repoRoot, *siteFlag)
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

	browser, err := pw.Chromium.Launch()
	if err != nil {
		log.Fatal(err)
	}
	defer browser.Close()

	for _, mode := range []struct {
		name   string
		scheme *playwright.ColorScheme
	}{
		{"dark", playwright.ColorSchemeDark},
		{"light", playwright.ColorSchemeLight},
	} {
		log.Printf("[render-gif] Rendering %s frames...", mode.name)
		framesDir, err := os.MkdirTemp("", "slaprf-gif-frames-"+mode.name+"-*")
		if err != nil {
			log.Fatal(err)
		}

		ctx, err := browser.NewContext(playwright.BrowserNewContextOptions{
			Viewport:          &playwright.Size{Width: 1280, Height: 1500},
			DeviceScaleFactor: playwright.Float(2.0),
			ColorScheme:       mode.scheme,
		})
		if err != nil {
			log.Fatal(err)
		}
		page, err := ctx.NewPage()
		if err != nil {
			log.Fatal(err)
		}
		// Block remote Hugging Face fetch so only our deterministic local zipPath loads
		_ = page.Route("https://huggingface.co/**", func(route playwright.Route) {
			_ = route.Abort()
		})

		if _, err := page.Goto(baseURL + "/docs/timing-accuracy/gatecam-inspector/"); err != nil {
			log.Fatal(err)
		}
		if err := page.Locator("input[type='file']").SetInputFiles(zipPath); err != nil {
			log.Fatal(err)
		}
		if _, err := page.WaitForSelector(".doc-gc-inspector .doc-gc-svg-rssi"); err != nil {
			log.Fatal(err)
		}
		_, _ = page.Evaluate("document.fonts && document.fonts.ready")

		// Select Pass #5 (Lap 4: +0.39 ms Lap Error) and scroll back to top so sticky navbar never overlaps
		if err := page.Locator(".doc-gc-table tbody tr").Nth(targetRowIdx).Click(); err != nil {
			log.Fatal(err)
		}
		_, _ = page.Evaluate("window.scrollTo(0, 0)")

		// Rewind to frame 0, then step forward to startFramePos
		deck := page.Locator(".doc-gc-dvr-deck")
		if err := deck.Focus(); err != nil {
			log.Fatal(err)
		}
		for i := 0; i < 70; i++ {
			_ = page.Keyboard().Press("ArrowLeft")
		}
		for i := 0; i < startFramePos; i++ {
			_ = page.Keyboard().Press("ArrowRight")
		}
		_, _ = page.Evaluate("window.scrollTo(0, 0)")

		// Hide focus outlines/borders and park cursor away from hover targets
		_, _ = page.Evaluate(`() => {
			const s = document.createElement("style");
			s.textContent = "*:focus, *:focus-visible { outline: none !important; box-shadow: none !important; } .doc-gc-dvr-deck:focus, .doc-gc-dvr-deck:focus-visible { border-color: var(--doc-border) !important; }";
			document.head.appendChild(s);
		}`)
		_ = page.Mouse().Move(2, 2)

		box, err := page.Locator(".doc-gc-inspector").BoundingBox()
		if err != nil || box == nil {
			log.Fatalf("missing .doc-gc-inspector bounding box: %v", err)
		}
		clip := &playwright.Rect{
			X:      math.Floor(box.X),
			Y:      math.Floor(box.Y),
			Width:  math.Ceil(box.Width),
			Height: math.Ceil(box.Height),
		}

		outIdx := 0
		var lastPNG string
		for pos := startFramePos; pos <= endFramePos; pos++ {
			isLast := pos == endFramePos
			_, _ = page.Evaluate(`(playing) => {
				const btn = document.querySelector(".doc-gc-play-btn");
				if (btn) {
					btn.classList.toggle("is-playing", playing);
					btn.innerHTML = playing
						? '<svg viewBox="0 0 20 20" width="13" height="13" fill="currentColor" aria-hidden="true"><rect x="4.5" y="3.5" width="3.8" height="13" rx="1"/><rect x="11.7" y="3.5" width="3.8" height="13" rx="1"/></svg><span>Pause</span>'
						: '<svg viewBox="0 0 20 20" width="13" height="13" fill="currentColor" aria-hidden="true"><polygon points="5.5,3.5 16.5,10 5.5,16.5"/></svg><span>Play</span>';
				}
				const img = document.querySelector(".doc-gc-frame-img");
				if (img && typeof img.decode === "function") {
					return img.decode().catch(() => undefined);
				}
			}`, !isLast)

			framePath := filepath.Join(framesDir, fmt.Sprintf("frame_%03d.png", outIdx))
			if _, err := page.Screenshot(playwright.PageScreenshotOptions{
				Path: playwright.String(framePath),
				Clip: clip,
			}); err != nil {
				log.Fatal(err)
			}
			lastPNG = framePath
			outIdx++

			if pos < endFramePos {
				_ = page.Keyboard().Press("ArrowRight")
			}
		}

		for h := 0; h < endHoldFrames; h++ {
			holdPath := filepath.Join(framesDir, fmt.Sprintf("frame_%03d.png", outIdx))
			if err := copyFile(lastPNG, holdPath); err != nil {
				log.Fatal(err)
			}
			outIdx++
		}
		_ = ctx.Close()

		outGIF := filepath.Join(repoRoot, fmt.Sprintf("%s-%s.gif", *outPrefix, mode.name))
		if err := encodePaletteGIF(framesDir, outGIF); err != nil {
			_ = os.RemoveAll(framesDir)
			log.Fatal(err)
		}
		_ = os.RemoveAll(framesDir)
		st, _ := os.Stat(outGIF)
		log.Printf("[render-gif] Wrote %s (%d frames, %.2f MB)", outGIF, outIdx, float64(st.Size())/(1024*1024))
	}
}
