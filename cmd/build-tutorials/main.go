// Command build-tutorials generates natural, calm, 1080p 60 FPS MP4 tutorial walkthroughs
// directly from the per-video directories in `tutorials/<id>/video.json` and `tutorials/catalog.json`.
//
// Each cue ("beat") pairs a single short spoken instruction (silence-trimmed 48 kHz stereo
// audio) with a single calm 120 Hz minimum-jerk OS mouse glide on an isolated 1920x1080
// Xvfb display so speech onset and cursor movement begin together and finish with generous
// breathing room before the next step.
package main

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"html"
	"io"
	"log"
	"math"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/mxschmitt/playwright-go"

	"slaprf/internal/edgetxsim"
	"slaprf/internal/portable"
	"slaprf/internal/tutorialspec"
	"slaprf/tools/edgetx"
)

type VideoSpec = tutorialspec.VideoSpec
type StepSpec = tutorialspec.StepSpec
type BeatSpec = tutorialspec.BeatSpec
type ActionSpec = tutorialspec.ActionSpec

type beatClip struct {
	stepIdx   int
	beatIdx   int
	wavPath   string
	durSec    float64
	startedAt time.Time
	offsetMs  int64
}

type rawSpeedrunRecord struct {
	startWall     time.Time
	endWall       time.Time
	requestedMult float64
	minEditDurSec float64
}

type workerAbortError struct {
	msg string
}

func workerFatalf(format string, args ...any) {
	msg := fmt.Sprintf(format, args...)
	log.Print(msg)
	panic(workerAbortError{msg: msg})
}

const xtestDriverPy = `
import ctypes, json, math, sys, time

disp_name = sys.argv[1].encode()
x11 = ctypes.cdll.LoadLibrary("libX11.so.6")
xtst = ctypes.cdll.LoadLibrary("libXtst.so.6")
x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
x11.XOpenDisplay.restype = ctypes.c_void_p
x11.XFlush.argtypes = [ctypes.c_void_p]
x11.XCloseDisplay.argtypes = [ctypes.c_void_p]
xtst.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeButtonEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]

dpy = x11.XOpenDisplay(disp_name)
if not dpy:
    sys.stderr.write("failed to open X display\n")
    sys.exit(1)

cur_x, cur_y = 960.0, 540.0
xtst.XTestFakeMotionEvent(dpy, -1, int(cur_x), int(cur_y), 0)
x11.XFlush(dpy)
sys.stdout.write("ready\n")
sys.stdout.flush()

for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    cmd = json.loads(line)
    op = cmd.get("op")
    if op == "quit":
        break
    elif op == "warp":
        cur_x = float(cmd["x"])
        cur_y = float(cmd["y"])
        xtst.XTestFakeMotionEvent(dpy, -1, int(round(cur_x)), int(round(cur_y)), 0)
        x11.XFlush(dpy)
    elif op == "glide":
        tx = float(cmd["x"])
        ty = float(cmd["y"])
        dur_ms = float(cmd.get("durMs", 0))
        dx = tx - cur_x
        dy = ty - cur_y
        dist = math.hypot(dx, dy)
        if dist >= 1.5:
            if dur_ms <= 0:
                # Calm, deliberate human mouse glide (780ms - 1250ms)
                dur_ms = max(780.0, min(1250.0, 620.0 + dist * 0.58))
            arc = min(42.0, max(10.0, dist * 0.065))
            if tx < cur_x:
                arc = -arc
            nx = -dy / dist
            ny = dx / dist
            mx = (cur_x + tx) * 0.5 + nx * arc
            my = (cur_y + ty) * 0.5 + ny * arc
            steps = max(24, int(round(dur_ms / 8.333)))
            t0 = time.perf_counter()
            dur_s = dur_ms / 1000.0
            fx, fy = cur_x, cur_y
            for s in range(1, steps + 1):
                raw = s / steps
                # Minimum-jerk human hand trajectory: 10u^3 - 15u^4 + 6u^5
                u = raw * raw * raw * (10.0 - 15.0 * raw + 6.0 * raw * raw)
                inv = 1.0 - u
                px = inv * inv * fx + 2.0 * inv * u * mx + u * u * tx
                py = inv * inv * fy + 2.0 * inv * u * my + u * u * ty
                xtst.XTestFakeMotionEvent(dpy, -1, int(round(px)), int(round(py)), 0)
                x11.XFlush(dpy)
                target = t0 + (dur_s * s / steps)
                rem = target - time.perf_counter()
                if rem > 0:
                    time.sleep(rem)
        cur_x, cur_y = tx, ty
        xtst.XTestFakeMotionEvent(dpy, -1, int(round(cur_x)), int(round(cur_y)), 0)
        x11.XFlush(dpy)
    elif op == "down":
        btn = int(cmd.get("button", 1))
        xtst.XTestFakeButtonEvent(dpy, btn, 1, 0)
        x11.XFlush(dpy)
    elif op == "up":
        btn = int(cmd.get("button", 1))
        xtst.XTestFakeButtonEvent(dpy, btn, 0, 0)
        x11.XFlush(dpy)
    elif op == "click":
        btn = int(cmd.get("button", 1))
        xtst.XTestFakeButtonEvent(dpy, btn, 1, 0)
        x11.XFlush(dpy)
        time.sleep(0.075)
        xtst.XTestFakeButtonEvent(dpy, btn, 0, 0)
        x11.XFlush(dpy)
    sys.stdout.write("ok\n")
    sys.stdout.flush()

x11.XCloseDisplay(dpy)
`

type xtestClient struct {
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	reader *bufio.Reader
	scaleX float64
	scaleY float64
	offX   float64
	offY   float64
	curX   float64
	curY   float64
}

func startXTestClient(display string, defaultScale float64) *xtestClient {
	if defaultScale <= 0 {
		defaultScale = 1.0
	}
	cmd := exec.Command("python3", "-u", "-c", xtestDriverPy, display)
	cmd.Stderr = os.Stderr
	stdin, err := cmd.StdinPipe()
	if err != nil {
		workerFatalf("[build-tutorials] xtest stdin: %v", err)
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		workerFatalf("[build-tutorials] xtest stdout: %v", err)
	}
	if err := cmd.Start(); err != nil {
		workerFatalf("[build-tutorials] start xtest helper: %v", err)
	}
	r := bufio.NewReader(stdout)
	line, err := r.ReadString('\n')
	if err != nil || strings.TrimSpace(line) != "ready" {
		workerFatalf("[build-tutorials] xtest helper did not report ready: %q (%v)", line, err)
	}
	return &xtestClient{cmd: cmd, stdin: stdin, reader: r, scaleX: defaultScale, scaleY: defaultScale}
}

func (x *xtestClient) send(payload map[string]any) {
	b, _ := json.Marshal(payload)
	b = append(b, '\n')
	if _, err := x.stdin.Write(b); err != nil {
		workerFatalf("[build-tutorials] write xtest: %v", err)
	}
	if _, err := x.reader.ReadString('\n'); err != nil {
		workerFatalf("[build-tutorials] read xtest ack: %v", err)
	}
}

func (x *xtestClient) cssToX11(tx, ty float64) (float64, float64) {
	sx := x.scaleX
	sy := x.scaleY
	if sx <= 0 {
		sx = 1.0
	}
	if sy <= 0 {
		sy = 1.0
	}
	return tx*sx + x.offX, ty*sy + x.offY
}

func (x *xtestClient) warpCSS(tx, ty float64) {
	px, py := x.cssToX11(tx, ty)
	x.send(map[string]any{"op": "warp", "x": px, "y": py})
	x.curX = tx
	x.curY = ty
}

func (x *xtestClient) glide(tx, ty float64, durMs int) {
	px, py := x.cssToX11(tx, ty)
	x.send(map[string]any{"op": "glide", "x": px, "y": py, "durMs": durMs})
	x.curX = tx
	x.curY = ty
}

func (x *xtestClient) click() {
	x.send(map[string]any{"op": "click", "button": 1})
}

func (x *xtestClient) down() {
	x.send(map[string]any{"op": "down", "button": 1})
}

func (x *xtestClient) up() {
	x.send(map[string]any{"op": "up", "button": 1})
}

func (x *xtestClient) close() {
	_, _ = x.stdin.Write([]byte(`{"op":"quit"}` + "\n"))
	_ = x.stdin.Close()
	_ = x.cmd.Wait()
}

func main() {
	tutorialsDir := flag.String("dir", "./tutorials", "Directory containing catalog.json and per-video <id>/video.json directories")
	webCatalogPath := flag.String("web-catalog", "./web/src/data/tutorials.json", "Slim public catalog output path for the web UI")
	docsCatalogPath := flag.String("docs-catalog", "./docs-site/data/tutorials.json", "Optional Hugo data mirror to keep in sync")
	backdropPath := flag.String("backdrop", "./assets/youtube/title-card-backdrop.png", "Default 1920x1080 3D medallion title card backdrop PNG (overridable per video via backdropFile)")
	webDir := flag.String("web", "./web", "Source web directory")
	outDir := flag.String("out", "./_tutorials", "Output directory for rendered .mp4 tutorial videos")
	onlyID := flag.String("id", "", "Optional tutorial video ID or comma-separated IDs to render (renders all when empty)")
	jobs := flag.Int("jobs", 0, "Number of tutorial videos to record in parallel (0 = all target videos in parallel up to CPU/2)")
	defaultUIScale := flag.Float64("ui-scale", 1.4, "Default Chrome HiDPI device scale factor on 1920x1080 (1.4 = crisp 1371x771 desktop layout)")
	ttsProvider := flag.String("tts-provider", "auto", "TTS provider: auto (local CUDA OmniVoice when installed, else edge-tts fallback), omnivoice, or edge")
	omniCharacter := flag.String("omnivoice-character", "fola", "Default OmniVoice narrator character from assets/voices/ (fola or orus)")
	omniVoicesDir := flag.String("voices-dir", "./assets/voices", "Directory containing fola.wav, orus.wav, and manifest.json for OmniVoice characters")
	omniInstruct := flag.String("omnivoice-instruct", "female, young adult, moderate pitch, american accent", "OmniVoice Voice Design attributes used only when neither assets/voices/ nor -omnivoice-ref is present")
	omniRefAudio := flag.String("omnivoice-ref", "", "Optional custom 4-10s reference .wav/.mp3 file to clone via OmniVoice")
	omniRefText := flag.String("omnivoice-ref-text", "", "Optional transcript matching -omnivoice-ref")
	omniSeed := flag.Int("omnivoice-seed", 42, "Deterministic seed for OmniVoice synthesis")
	includeDocs := flag.Bool("include-docs", false, "Include Hugo /docs/ pages when building the temporary site")
	skipTitleCard := flag.Bool("skip-title-card", false, "Start recording directly on the target screen without a title card or intro narration")
	updateTimestamps := flag.Bool("update-timestamps", false, "Write measured durationSec, durationLabel, and step startSec back to tutorials/<id>/video.json and sync public catalogs")
	syncOnly := flag.Bool("sync-only", false, "Sync slim public catalogs from tutorials/ without recording videos")
	flag.Parse()

	log.SetFlags(log.LstdFlags)

	suite, err := tutorialspec.LoadSuite(*tutorialsDir)
	if err != nil {
		log.Fatalf("[build-tutorials] load suite %s: %v", *tutorialsDir, err)
	}

	if *syncOnly {
		if err := tutorialspec.SyncPublicCatalogs(*tutorialsDir, *webCatalogPath, *docsCatalogPath); err != nil {
			log.Fatalf("[build-tutorials] sync public catalogs: %v", err)
		}
		log.Printf("[build-tutorials] Synced public catalogs -> %s, %s", *webCatalogPath, *docsCatalogPath)
		return
	}

	if err := os.MkdirAll(*outDir, 0o755); err != nil {
		log.Fatalf("[build-tutorials] mkdir %s: %v", *outDir, err)
	}

	wantIDs := make(map[string]bool)
	if strings.TrimSpace(*onlyID) != "" {
		for _, part := range strings.Split(*onlyID, ",") {
			if id := strings.TrimSpace(part); id != "" {
				wantIDs[id] = true
			}
		}
	}

	var targets []int
	for vi := range suite.Videos {
		if len(wantIDs) > 0 && !wantIDs[suite.Videos[vi].ID] {
			continue
		}
		targets = append(targets, vi)
	}
	if len(targets) == 0 {
		log.Fatalf("[build-tutorials] no videos matched -id=%q", *onlyID)
	}

	needsNarratorTTS := !*skipTitleCard
	if !needsNarratorTTS {
		for _, vi := range targets {
			if suite.Videos[vi].RadioOverlay != nil {
				needsNarratorTTS = true
				break
			}
			for _, st := range suite.Videos[vi].Steps {
				for _, bt := range effectiveBeats(st) {
					if strings.TrimSpace(bt.Narration) != "" {
						needsNarratorTTS = true
						break
					}
				}
				if needsNarratorTTS {
					break
				}
			}
			if needsNarratorTTS {
				break
			}
		}
	}

	var tts ttsEngine
	if needsNarratorTTS {
		tts = resolveTTSEngine(
			strings.ToLower(strings.TrimSpace(*ttsProvider)),
			strings.ToLower(strings.TrimSpace(*omniCharacter)),
			strings.TrimSpace(*omniVoicesDir),
			strings.TrimSpace(*omniInstruct),
			strings.TrimSpace(*omniRefAudio),
			strings.TrimSpace(*omniRefText),
			*omniSeed,
		)
		if tts.omniWorker != nil {
			defer tts.omniWorker.close()
		}
	}
	chromeBin := resolveChromeBin()
	if !needsNarratorTTS {
		log.Printf("[build-tutorials] TTS: disabled (app-audio only) | Chrome: %s", chromeBin)
	} else if tts.omniWorker != nil {
		log.Printf("[build-tutorials] TTS: OmniVoice local (%s) | Chrome: %s", tts.omniWorker.anchorID, chromeBin)
	} else {
		log.Printf("[build-tutorials] TTS: edge-tts fallback (%s %s) | Chrome: %s", tts.edgeBin, strings.Join(tts.edgeBaseArgs, " "), chromeBin)
	}

	tmpSite, err := os.MkdirTemp("", "slaprf-tutorials-site-*")
	if err != nil {
		log.Fatalf("[build-tutorials] MkdirTemp site: %v", err)
	}
	defer os.RemoveAll(tmpSite)

	buildArgs := []string{"run", "./cmd/build-web", "-web", *webDir, "-out", tmpSite, "-skip-wasm"}
	if !*includeDocs {
		buildArgs = append(buildArgs, "-skip-docs")
	}
	buildCmd := exec.Command("go", buildArgs...)
	buildCmd.Stdout = os.Stdout
	buildCmd.Stderr = os.Stderr
	if err := buildCmd.Run(); err != nil {
		log.Fatalf("[build-tutorials] build-web failed: %v", err)
	}
	if err := edgetxsim.BuildStaticLinkSite(".", filepath.Join(tmpSite, "link")); err != nil {
		log.Fatalf("[build-tutorials] build /link demo failed: %v", err)
	}
	_ = exec.Command("git", "checkout", "--", "internal/api/generated/version.json").Run()

	// Silence Node 22+/24+ DEP0169 url.parse() deprecation noise emitted by playwright-go's bundled driver
	if curNodeOpts := os.Getenv("NODE_OPTIONS"); !strings.Contains(curNodeOpts, "--no-deprecation") {
		_ = os.Setenv("NODE_OPTIONS", strings.TrimSpace(curNodeOpts+" --no-deprecation"))
	}

	// Pre-initialize playwright driver binary once on the main goroutine so parallel workers never race on driver extraction
	pwInit, err := playwright.Run()
	if err != nil {
		log.Fatalf("[build-tutorials] playwright.Run: %v", err)
	}
	_ = pwInit.Stop()

	numJobs := *jobs
	if numJobs <= 0 {
		numJobs = runtime.NumCPU() / 2
		if numJobs < 1 {
			numJobs = 1
		}
	}
	if numJobs > len(targets) {
		numJobs = len(targets)
	}
	ensurePiperAssetCache()
	log.Printf("[build-tutorials] Rendering %d tutorial video(s) with concurrency -jobs=%d", len(targets), numJobs)

	var saveMu sync.Mutex
	var workerErrs []string
	sem := make(chan struct{}, numJobs)
	var wg sync.WaitGroup

	for _, vi := range targets {
		vi := vi
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			vID := suite.Videos[vi].ID
			defer wg.Done()
			defer func() { <-sem }()
			defer func() {
				if r := recover(); r != nil {
					if wa, ok := r.(workerAbortError); ok {
						saveMu.Lock()
						workerErrs = append(workerErrs, fmt.Sprintf("%s: %s", vID, wa.msg))
						saveMu.Unlock()
						return
					}
					panic(r)
				}
			}()

			pwWorker, pErr := playwright.Run()
			if pErr != nil {
				workerFatalf("[build-tutorials] worker playwright.Run: %v", pErr)
			}
			defer pwWorker.Stop()

			v := &suite.Videos[vi]
			var backdropDataURI string
			if !*skipTitleCard {
				resolvedBackdrop := tutorialspec.ResolveVideoAssetPath(*tutorialsDir, v.ID, v.BackdropFile, *backdropPath)
				backdropBytes, bErr := os.ReadFile(resolvedBackdrop)
				if bErr != nil {
					workerFatalf("[build-tutorials] read title card backdrop %s for %s: %v", resolvedBackdrop, v.ID, bErr)
				}
				backdropDataURI = "data:image/png;base64," + base64.StdEncoding.EncodeToString(backdropBytes)
			}

			outFile := v.OutputFile
			if outFile == "" {
				outFile = v.ID + ".mp4"
			}
			finalMP4 := filepath.Join(*outDir, outFile)
			thumbFile := v.ThumbnailFile
			if thumbFile == "" {
				thumbFile = v.ID + "-thumbnail.png"
			}
			thumbPNG := filepath.Join(*outDir, thumbFile)
			uiScale := v.UIScale
			if uiScale <= 0 {
				uiScale = *defaultUIScale
			}
			durSec, stepStarts := renderTutorialVideoXvfb(pwWorker, chromeBin, tmpSite, tts, backdropDataURI, *v, uiScale, finalMP4, thumbPNG, *includeDocs, *skipTitleCard)

			maxSec := v.MaxDurationSec
			if maxSec <= 0 {
				maxSec = 300
			}
			if durSec >= float64(maxSec) {
				workerFatalf("[build-tutorials] video %q exceeded maxDurationSec (%ds): got %.2fs", v.ID, maxSec, durSec)
			}

			roundedDur := int(math.Round(durSec))
			if roundedDur < 1 {
				roundedDur = 1
			}
			saveMu.Lock()
			v.DurationSec = roundedDur
			v.DurationLabel = formatMMSS(roundedDur)
			for si := range v.Steps {
				if si < len(stepStarts) {
					v.Steps[si].StartSec = stepStarts[si]
				}
			}
			if *updateTimestamps {
				if err := tutorialspec.SaveVideo(*tutorialsDir, *v); err != nil {
					saveMu.Unlock()
					workerFatalf("[build-tutorials] save %s: %v", tutorialspec.VideoJSONPath(*tutorialsDir, v.ID), err)
				}
				log.Printf("[build-tutorials] Updated measured timestamps in %s", tutorialspec.VideoJSONPath(*tutorialsDir, v.ID))
			}
			saveMu.Unlock()
			log.Printf("[build-tutorials] Rendered %s -> %s (%s / %.2fs)", v.ID, finalMP4, v.DurationLabel, durSec)
		}()
	}
	wg.Wait()

	if *updateTimestamps {
		if err := tutorialspec.SyncPublicCatalogs(*tutorialsDir, *webCatalogPath, *docsCatalogPath); err != nil {
			log.Fatalf("[build-tutorials] sync public catalogs: %v", err)
		}
		log.Printf("[build-tutorials] Synced public catalogs -> %s, %s", *webCatalogPath, *docsCatalogPath)
	}
	if len(workerErrs) > 0 {
		log.Fatalf("[build-tutorials] %d video(s) failed:\n  - %s", len(workerErrs), strings.Join(workerErrs, "\n  - "))
	}
}

func effectiveBeats(st StepSpec) []BeatSpec {
	if len(st.Beats) > 0 {
		return st.Beats
	}
	return []BeatSpec{{
		Narration: st.Narration,
		Actions:   st.Actions,
	}}
}

var ttsCloudSem = make(chan struct{}, 4)
var piperInitSem = make(chan struct{}, 4)

type omniVoiceDaemon struct {
	mu          sync.Mutex
	cmd         *exec.Cmd
	stdin       io.WriteCloser
	stdout      *bufio.Reader
	defaultChar string
	anchorID    string
}

const omniVoiceDaemonPy = `
import hashlib, json, os, re, sys, torch, soundfile as sf
from omnivoice import OmniVoice

cfg = json.loads(sys.argv[1])
device = "cuda:0" if torch.cuda.is_available() else "cpu"
dtype = torch.float16 if torch.cuda.is_available() else torch.float32
model = OmniVoice.from_pretrained("k2-fsa/OmniVoice", device_map=device, dtype=dtype)
sr = getattr(model, "sampling_rate", 24000)

default_char = (cfg.get("default_char") or "fola").strip().lower()
voices_dir = (cfg.get("voices_dir") or "./assets/voices").strip()
ref_audio = (cfg.get("ref_audio") or "").strip()
ref_text = (cfg.get("ref_text") or "").strip()
instruct = (cfg.get("instruct") or "female, young adult, moderate pitch, american accent").strip()
seed = int(cfg.get("seed", 42))

vcps = {}
anchor_labels = []

if ref_audio:
    manifest_path = os.path.join(voices_dir, "manifest.json")
    shared_ref_txt = "Welcome to Slap R F. In this tutorial, I will walk you through setting up and running your race timing system."
    if os.path.exists(manifest_path):
        mdata = json.load(open(manifest_path, "r", encoding="utf-8"))
        shared_ref_txt = mdata.get("refText") or shared_ref_txt
        for cname, cinfo in (mdata.get("voices") or {}).items():
            wav_p = os.path.join(voices_dir, cinfo.get("file", f"{cname}.wav"))
            if os.path.exists(wav_p) and os.path.getsize(wav_p) > 1024:
                vcps[cname.lower()] = model.create_voice_clone_prompt(ref_audio=wav_p, ref_text=cinfo.get("refText") or shared_ref_txt)
    vcps["custom"] = model.create_voice_clone_prompt(ref_audio=ref_audio, ref_text=ref_text or None)
    default_char = "custom"
    ref_sig = hashlib.sha256(f"{os.path.getsize(ref_audio)}|{ref_text}".encode()).hexdigest()[:10]
    anchor_labels.append(f"ref:{os.path.basename(ref_audio)}:{ref_sig}")
else:
    manifest_path = os.path.join(voices_dir, "manifest.json")
    shared_ref_txt = "Welcome to Slap R F. In this tutorial, I will walk you through setting up and running your race timing system."
    if os.path.exists(manifest_path):
        mdata = json.load(open(manifest_path, "r", encoding="utf-8"))
        shared_ref_txt = mdata.get("refText") or shared_ref_txt
        for cname, cinfo in (mdata.get("voices") or {}).items():
            wav_p = os.path.join(voices_dir, cinfo.get("file", f"{cname}.wav"))
            if os.path.exists(wav_p) and os.path.getsize(wav_p) > 1024:
                vcps[cname.lower()] = model.create_voice_clone_prompt(ref_audio=wav_p, ref_text=cinfo.get("refText") or shared_ref_txt)
                anchor_labels.append(f"{cname.lower()}:{os.path.basename(wav_p)}")
    if not vcps:
        anchor_dir = os.path.expanduser("~/.cache/slaprf-omnivoice-anchor")
        os.makedirs(anchor_dir, exist_ok=True)
        key_hash = hashlib.sha256(f"{instruct}|{seed}".encode()).hexdigest()[:12]
        anchor_wav = os.path.join(anchor_dir, f"anchor_{key_hash}.wav")
        if not os.path.exists(anchor_wav) or os.path.getsize(anchor_wav) < 1024:
            torch.manual_seed(seed)
            wavs = model.generate(text=shared_ref_txt, language="en", instruct=instruct, normalize_text=False)
            arr = wavs[0].squeeze()
            if hasattr(arr, "cpu"):
                arr = arr.cpu().numpy()
            sf.write(anchor_wav, arr, sr)
        vcps[default_char] = model.create_voice_clone_prompt(ref_audio=anchor_wav, ref_text=shared_ref_txt)
        anchor_labels.append(f"design:{key_hash}")

if default_char not in vcps:
    default_char = next(iter(vcps.keys()))

def clean_for_speech(t: str, char_key: str = "") -> str:
    t = re.sub(r"\b(\d+(?:\.\d+)?)\s*GHz\b", r"\1 gigahertz", t)
    t = re.sub(r"\b(\d+(?:\.\d+)?)\s*MHz\b", r"\1 megahertz", t)
    t = re.sub(r"\b(\d+(?:\.\d+)?)\s*Hz\b", r"\1 hertz", t)
    t = re.sub(r"-(\d+)\s*dBm\b", r"minus \1 d B m", t)
    if char_key == "custom":
        t = re.sub(r"\bExpressLRS\b", "E-L-R-S", t)
        t = re.sub(r"\bELRS\b", "E-L-R-S", t)
    else:
        t = re.sub(r"\bExpressLRS\b", "[IY2 EH0 L AA0 R EH1 S]", t)
        t = re.sub(r"\bELRS\b", "[IY2 EH0 L AA0 R EH1 S]", t)
    t = re.sub(r"\bEdgeTX\b", "[EH1 JH T IY2 EH2 K S]", t)
    t = re.sub(r"\bSlapRF\b", "Slap R F", t)
    return t

anchor_id = f"default={default_char} [{', '.join(anchor_labels)}]"
sys.stdout.write(json.dumps({"ready": True, "anchor": anchor_id, "device": device}) + "\n")
sys.stdout.flush()

for raw_line in sys.stdin:
    raw_line = raw_line.strip()
    if not raw_line:
        continue
    req = json.loads(raw_line)
    if req.get("op") == "quit":
        break
    try:
        char_key = (req.get("character") or default_char).strip().lower()
        vcp = vcps.get(char_key) or vcps[default_char]
        torch.manual_seed(seed + (hash(char_key + "|" + req["text"]) & 0xFFFF))
        spoken = clean_for_speech(req["text"], char_key)
        out_wavs = model.generate(text=spoken, language="en", voice_clone_prompt=vcp, normalize_text=False)
        arr = out_wavs[0].squeeze()
        if hasattr(arr, "cpu"):
            arr = arr.cpu().numpy()
        sf.write(req["out"], arr, sr)
        sys.stdout.write(json.dumps({"ok": True}) + "\n")
        sys.stdout.flush()
    except Exception as e:
        sys.stdout.write(json.dumps({"ok": False, "error": str(e)}) + "\n")
        sys.stdout.flush()
`

func resolveOmniVoicePython() string {
	if p := strings.TrimSpace(os.Getenv("OMNIVOICE_PYTHON")); p != "" {
		if _, err := os.Stat(p); err == nil {
			return p
		}
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		cand := filepath.Join(home, ".cache", "slaprf-omnivoice-venv", "bin", "python")
		if _, sErr := os.Stat(cand); sErr == nil {
			return cand
		}
	}
	return ""
}

func startOmniVoiceDaemon(pyBin, defaultChar, voicesDir, instruct, refAudio, refText string, seed int) *omniVoiceDaemon {
	if strings.TrimSpace(refAudio) != "" {
		defaultChar = "custom"
	} else if defaultChar == "" {
		defaultChar = "fola"
	}
	cfgBytes, _ := json.Marshal(map[string]any{
		"default_char": defaultChar,
		"voices_dir":   voicesDir,
		"instruct":     instruct,
		"ref_audio":    refAudio,
		"ref_text":     refText,
		"seed":         seed,
	})
	cmd := exec.Command(pyBin, "-u", "-c", omniVoiceDaemonPy, string(cfgBytes))
	cmd.Stderr = os.Stderr
	stdin, err := cmd.StdinPipe()
	if err != nil {
		log.Fatalf("[build-tutorials] OmniVoice stdin pipe: %v", err)
	}
	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		log.Fatalf("[build-tutorials] OmniVoice stdout pipe: %v", err)
	}
	if err := cmd.Start(); err != nil {
		log.Fatalf("[build-tutorials] start OmniVoice daemon: %v", err)
	}
	reader := bufio.NewReader(stdoutPipe)
	line, err := reader.ReadString('\n')
	if err != nil {
		log.Fatalf("[build-tutorials] OmniVoice daemon failed during startup: %v", err)
	}
	var readyMsg struct {
		Ready  bool   `json:"ready"`
		Anchor string `json:"anchor"`
	}
	if jErr := json.Unmarshal([]byte(line), &readyMsg); jErr != nil || !readyMsg.Ready {
		log.Fatalf("[build-tutorials] invalid OmniVoice ready payload: %s", strings.TrimSpace(line))
	}
	return &omniVoiceDaemon{
		cmd:         cmd,
		stdin:       stdin,
		stdout:      reader,
		defaultChar: defaultChar,
		anchorID:    readyMsg.Anchor,
	}
}

func (d *omniVoiceDaemon) resolveCharacter(voiceSpec string) string {
	v := strings.ToLower(strings.TrimSpace(voiceSpec))
	switch v {
	case "fola", "orus", "custom":
		return v
	default:
		if d.defaultChar != "" {
			return d.defaultChar
		}
		return "fola"
	}
}

func (d *omniVoiceDaemon) synthesize(character, text, outWAV string) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	reqBytes, _ := json.Marshal(map[string]string{
		"character": character,
		"text":      text,
		"out":       outWAV,
	})
	if _, err := d.stdin.Write(append(reqBytes, '\n')); err != nil {
		return err
	}
	line, err := d.stdout.ReadString('\n')
	if err != nil {
		return err
	}
	var resp struct {
		OK    bool   `json:"ok"`
		Error string `json:"error"`
	}
	if jErr := json.Unmarshal([]byte(line), &resp); jErr != nil {
		return fmt.Errorf("bad OmniVoice response: %s", strings.TrimSpace(line))
	}
	if !resp.OK {
		return fmt.Errorf("%s", resp.Error)
	}
	return nil
}

func (d *omniVoiceDaemon) close() {
	if d == nil {
		return
	}
	d.mu.Lock()
	_, _ = d.stdin.Write([]byte(`{"op":"quit"}` + "\n"))
	_ = d.stdin.Close()
	_ = d.cmd.Wait()
	d.mu.Unlock()
}

type ttsEngine struct {
	omniWorker   *omniVoiceDaemon
	edgeBin      string
	edgeBaseArgs []string
}

func resolveTTSEngine(provider, omniChar, omniVoicesDir, omniInstruct, omniRefAudio, omniRefText string, omniSeed int) ttsEngine {
	if provider == "" {
		provider = "auto"
	}
	if provider == "auto" || provider == "omnivoice" {
		pyBin := resolveOmniVoicePython()
		if pyBin != "" {
			return ttsEngine{
				omniWorker: startOmniVoiceDaemon(pyBin, omniChar, omniVoicesDir, omniInstruct, omniRefAudio, omniRefText, omniSeed),
			}
		}
		if provider == "omnivoice" {
			log.Fatalf("[build-tutorials] -tts-provider=omnivoice requested, but ~/.cache/slaprf-omnivoice-venv/bin/python not found")
		}
	}
	if provider != "auto" && provider != "edge" && provider != "edge-tts" {
		log.Fatalf("[build-tutorials] unsupported -tts-provider=%q (expected auto, omnivoice, or edge)", provider)
	}
	edgeBin, edgeArgs := resolveEdgeTTS()
	return ttsEngine{
		edgeBin:      edgeBin,
		edgeBaseArgs: edgeArgs,
	}
}

var (
	omniPronunciationHintRE = regexp.MustCompile(`\{([^{}|]+)\|([^{}|]+)\}`)
	omniArpabetHintRE       = regexp.MustCompile(`^[A-Z][A-Z0-9 ]*[0-2][A-Z0-9 ]*$`)
	omniBracketSpanRE       = regexp.MustCompile(`\[[^\[\]]*\]`)
	omniWordLiveRE          = regexp.MustCompile(`\b[Ll]ive\b`)
	omniWordRssiRE          = regexp.MustCompile(`(?i)\brssi\b`)
	omniWordEdgeTxRE        = regexp.MustCompile(`(?i)\bedgetx\b`)
	omniWordExpressLrsRE    = regexp.MustCompile(`(?i)\bexpresslrs\b`)
	omniWordElrsRE          = regexp.MustCompile(`(?i)\belrs\b`)
	omniOnDeviceHyphenRE    = regexp.MustCompile(`(?i)\bon-device\b`)
	omniSubMillisecRE       = regexp.MustCompile(`(?i)\bsub-milliseconds?\b`)
)

// prepareNarrationForOmniVoice expands inline `{word|hint}` pronunciation tags (supporting both
// phonetic respellings like `{live|lyve}` and CMU ARPAbet overrides like `{bass|B EY1 S}`) and
// applies default heteronym/compound fixes outside existing `[...]` spans (for example real-time
// `"live"` -> `"lyve"` instead of `"leave"`, and `"on-device"` -> `"on device"`).
func prepareNarrationForOmniVoice(text string, charKeyOpt ...string) string {
	charKey := ""
	if len(charKeyOpt) > 0 {
		charKey = strings.ToLower(strings.TrimSpace(charKeyOpt[0]))
	}
	expanded := omniPronunciationHintRE.ReplaceAllStringFunc(text, func(m string) string {
		sub := omniPronunciationHintRE.FindStringSubmatch(m)
		if len(sub) < 3 {
			return m
		}
		hint := strings.TrimSpace(sub[2])
		if hint == "" {
			return sub[1]
		}
		if omniArpabetHintRE.MatchString(hint) {
			return "[" + strings.Join(strings.Fields(hint), " ") + "]"
		}
		return hint
	})

	rewritePlain := func(seg string) string {
		seg = omniOnDeviceHyphenRE.ReplaceAllStringFunc(seg, func(w string) string {
			if len(w) > 0 && w[0] == 'O' {
				return "On device"
			}
			return "on device"
		})
		seg = omniWordLiveRE.ReplaceAllStringFunc(seg, func(w string) string {
			if len(w) > 0 && w[0] == 'L' {
				return "Lyve"
			}
			return "lyve"
		})
		seg = omniWordRssiRE.ReplaceAllString(seg, "R-S-S-I")
		seg = omniWordEdgeTxRE.ReplaceAllString(seg, "[EH1 JH T IY2 EH2 K S]")
		if charKey == "custom" {
			seg = omniWordExpressLrsRE.ReplaceAllString(seg, "E-L-R-S")
			seg = omniWordElrsRE.ReplaceAllString(seg, "E-L-R-S")
		} else {
			seg = omniWordExpressLrsRE.ReplaceAllString(seg, "[IY2 EH0 L AA0 R EH1 S]")
			seg = omniWordElrsRE.ReplaceAllString(seg, "[IY2 EH0 L AA0 R EH1 S]")
		}
		seg = omniSubMillisecRE.ReplaceAllString(seg, "under one millisecond")
		return seg
	}

	locs := omniBracketSpanRE.FindAllStringIndex(expanded, -1)
	if len(locs) == 0 {
		return rewritePlain(expanded)
	}
	var b strings.Builder
	last := 0
	for _, sp := range locs {
		if sp[0] > last {
			b.WriteString(rewritePlain(expanded[last:sp[0]]))
		}
		b.WriteString(expanded[sp[0]:sp[1]])
		last = sp[1]
	}
	if last < len(expanded) {
		b.WriteString(rewritePlain(expanded[last:]))
	}
	return b.String()
}

// synthesizeTrimmedStereoWAV synthesizes speech via local CUDA OmniVoice (using the committed
// `fola` / `orus` reference voice anchors in `assets/voices/`), or falls back automatically to
// `edge-tts` when OmniVoice is not installed, stripping leading/trailing silence into a 48 kHz
// 2-channel WAV so sample 0 is exact speech onset.
func synthesizeTrimmedStereoWAV(tts ttsEngine, voice, rate, _stageDirection, text, outWAV string) float64 {
	cacheDir := filepath.Join(os.TempDir(), "slaprf-tts-cache")
	_ = os.MkdirAll(cacheDir, 0o755)

	const silenceFilter = "silenceremove=start_periods=1:start_silence=0.02:start_threshold=-46dB,areverse,silenceremove=start_periods=1:start_silence=0.06:start_threshold=-46dB,areverse"

	cachePathFor := func(key string) string {
		sum := sha256.Sum256([]byte(key))
		return filepath.Join(cacheDir, hex.EncodeToString(sum[:])+".wav")
	}

	if tts.omniWorker != nil {
		charKey := tts.omniWorker.resolveCharacter(voice)
		omniText := prepareNarrationForOmniVoice(text, charKey)
		candWAV := cachePathFor("omnivoice_v3|" + tts.omniWorker.anchorID + "|" + charKey + "|" + omniText)
		if info, err := os.Stat(candWAV); err == nil && info.Size() > 256 {
			if data, rErr := os.ReadFile(candWAV); rErr == nil {
				if wErr := os.WriteFile(outWAV, data, 0o644); wErr == nil {
					if dur := probeDurationSec(outWAV); dur > 0.05 {
						return dur
					}
				}
			}
		}
		rawWAV := strings.TrimSuffix(outWAV, ".wav") + "_omni_raw.wav"
		if err := tts.omniWorker.synthesize(charKey, omniText, rawWAV); err != nil {
			workerFatalf("[build-tutorials] OmniVoice synthesis failed: %v", err)
		}
		trimCmd := exec.Command(
			"ffmpeg", "-y",
			"-i", rawWAV,
			"-af", silenceFilter,
			"-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le",
			outWAV,
		)
		if out, err := trimCmd.CombinedOutput(); err != nil {
			workerFatalf("[build-tutorials] ffmpeg OmniVoice silence-trim failed: %v\n%s", err, string(out))
		}
		_ = os.Remove(rawWAV)
		if data, rErr := os.ReadFile(outWAV); rErr == nil && len(data) > 256 {
			_ = os.WriteFile(candWAV, data, 0o644)
		}
		return probeDurationSec(outWAV)
	}

	edgeText := tutorialspec.StripPronunciationHints(text)
	cachedWAV := cachePathFor("edge|" + voice + "|" + rate + "|" + edgeText)
	if info, err := os.Stat(cachedWAV); err == nil && info.Size() > 256 {
		if data, rErr := os.ReadFile(cachedWAV); rErr == nil {
			if wErr := os.WriteFile(outWAV, data, 0o644); wErr == nil {
				if dur := probeDurationSec(outWAV); dur > 0.05 {
					return dur
				}
			}
		}
	}

	rawMP3 := strings.TrimSuffix(outWAV, ".wav") + "_raw.mp3"
	args := append([]string{}, tts.edgeBaseArgs...)
	args = append(args,
		"--voice", voice,
		"--rate", rate,
		"--text", edgeText,
		"--write-media", rawMP3,
	)

	ttsCloudSem <- struct{}{}
	var lastOut []byte
	var lastErr error
	for attempt := 0; attempt < 5; attempt++ {
		if attempt > 0 {
			time.Sleep(time.Duration(attempt*450) * time.Millisecond)
		}
		cmd := exec.Command(tts.edgeBin, args...)
		lastOut, lastErr = cmd.CombinedOutput()
		if lastErr == nil {
			if st, sErr := os.Stat(rawMP3); sErr == nil && st.Size() > 128 {
				break
			}
			lastErr = fmt.Errorf("empty mp3 output")
		}
	}
	<-ttsCloudSem
	if lastErr != nil {
		workerFatalf("[build-tutorials] edge-tts failed after retries: %v\n%s", lastErr, string(lastOut))
	}
	trimCmd := exec.Command(
		"ffmpeg", "-y",
		"-i", rawMP3,
		"-af", silenceFilter,
		"-ar", "48000",
		"-ac", "2",
		"-c:a", "pcm_s16le",
		outWAV,
	)
	if out, err := trimCmd.CombinedOutput(); err != nil {
		workerFatalf("[build-tutorials] ffmpeg silence-trim failed: %v\n%s", err, string(out))
	}
	_ = os.Remove(rawMP3)
	if data, rErr := os.ReadFile(outWAV); rErr == nil && len(data) > 256 {
		_ = os.WriteFile(cachedWAV, data, 0o644)
	}
	return probeDurationSec(outWAV)
}

func renderTutorialVideoXvfb(
	pw *playwright.Playwright,
	chromeBin string,
	siteDir string,
	tts ttsEngine,
	backdropDataURI string,
	v VideoSpec,
	uiScale float64,
	finalMP4 string,
	thumbPNG string,
	includeDocs bool,
	skipTitleCard bool,
) (float64, []int) {
	if uiScale <= 0 {
		uiScale = 1.4
	}
	workDir, err := os.MkdirTemp("", "slaprf-tut-"+v.ID+"-*")
	if err != nil {
		workerFatalf("[build-tutorials] MkdirTemp workDir: %v", err)
	}
	defer os.RemoveAll(workDir)

	audioDir := filepath.Join(workDir, "audio")
	_ = os.MkdirAll(audioDir, 0o755)

	voice := v.Voice
	if voice == "" {
		voice = "en-US-AndrewNeural"
	}
	rate := v.VoiceRate
	if rate == "" {
		rate = "-5%"
	}

	var introClip *beatClip
	if !skipTitleCard {
		introText := strings.TrimSpace(v.IntroNarration)
		if introText == "" {
			introText = fmt.Sprintf("In this tutorial, I will show you %s in SlapRF.", v.Title)
		}
		introWAV := filepath.Join(audioDir, "intro_00.wav")
		introDur := synthesizeTrimmedStereoWAV(tts, voice, rate, "Opening title card welcome for "+v.Title, introText, introWAV)
		introClip = &beatClip{
			stepIdx: -1,
			beatIdx: 0,
			wavPath: introWAV,
			durSec:  introDur,
		}
		log.Printf("[build-tutorials] [%s] synthesized title card intro: %.2fs", v.ID, introDur)
	}

	var clips []beatClip
	var beatHoldMs []int
	for si, st := range v.Steps {
		beats := effectiveBeats(st)
		for bi, bt := range beats {
			trimmedNarr := strings.TrimSpace(bt.Narration)
			var wavPath string
			var dur float64
			if trimmedNarr != "" {
				beatVoice := voice
				if strings.TrimSpace(bt.Voice) != "" {
					beatVoice = strings.TrimSpace(bt.Voice)
				}
				wavPath = filepath.Join(audioDir, fmt.Sprintf("step_%02d_beat_%02d.wav", si, bi))
				dur = synthesizeTrimmedStereoWAV(tts, beatVoice, rate, bt.StageDirection, trimmedNarr, wavPath)
			}
			clips = append(clips, beatClip{
				stepIdx: si,
				beatIdx: bi,
				wavPath: wavPath,
				durSec:  dur,
			})
			hold := bt.HoldMS
			if hold <= 0 {
				hold = 900
			}
			beatHoldMs = append(beatHoldMs, hold)
			log.Printf("[build-tutorials] [%s] synthesized cue %d.%d (%s): %.2fs | stage: %s", v.ID, si+1, bi+1, st.ID, dur, bt.StageDirection)
		}
	}

	pSrv := portable.NewServer(portable.Config{
		Version:         "preview",
		StaticFS:        os.DirFS(siteDir),
		DBPath:          filepath.Join(workDir, "tutorial.db"),
		AllowLANOrigins: true,
	})
	defer pSrv.Close()

	baseHandler := pSrv.Handler()
	httpSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/__piper_cache/") {
			want := strings.TrimPrefix(r.URL.Path, "/__piper_cache/")
			for _, a := range piperAssets {
				if a.filename == want || a.opfsName == want {
					w.Header().Set("Content-Type", a.contentType)
					w.Header().Set("Content-Length", strconv.Itoa(len(a.body)))
					_, _ = w.Write(a.body)
					return
				}
			}
			http.NotFound(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/__edgetx_sim/") {
			serveTutorialEdgeTXSimAsset(w, r, tts)
			return
		}
		baseHandler.ServeHTTP(w, r)
	}))
	defer httpSrv.Close()

	dispNum := reserveFreeXDisplay()
	disp := fmt.Sprintf(":%d", dispNum)
	xvfbCmd := exec.Command("Xvfb", disp, "-screen", "0", "1920x1080x24", "-ac", "-nolisten", "tcp")
	if err := xvfbCmd.Start(); err != nil {
		releaseXDisplay(dispNum)
		workerFatalf("[build-tutorials] start Xvfb %s: %v", disp, err)
	}
	defer func() {
		_ = xvfbCmd.Process.Signal(syscall.SIGTERM)
		done := make(chan error, 1)
		go func() { done <- xvfbCmd.Wait() }()
		select {
		case <-done:
		case <-time.After(600 * time.Millisecond):
			_ = xvfbCmd.Process.Kill()
			<-done
		}
		releaseXDisplay(dispNum)
	}()
	time.Sleep(400 * time.Millisecond)

	xEnv := cleanX11Env(disp, uiScale)

	cdpPort := pickFreeTCPPort()
	chromeProfile := filepath.Join(workDir, "chrome-profile")
	dipW := int(math.Ceil(1920.0 / uiScale))
	dipH := int(math.Ceil(1080.0 / uiScale))
	chromeArgs := []string{
		"--ozone-platform=x11",
		"--enable-gpu-rasterization",
		"--ignore-gpu-blocklist",
		"--force-color-profile=srgb",
		"--autoplay-policy=no-user-gesture-required",
		"--mute-audio",
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-infobars",
		"--disable-notifications",
		"--disable-translate",
		"--password-store=basic",
		"--enable-features=WebUIDarkMode",
		"--user-data-dir=" + chromeProfile,
		fmt.Sprintf("--remote-debugging-port=%d", cdpPort),
		"--window-position=0,0",
		fmt.Sprintf("--window-size=%d,%d", dipW, dipH),
	}
	if _, err := os.Stat("/dev/dri/renderD128"); err == nil {
		chromeArgs = append(chromeArgs, "--use-gl=angle", "--use-angle=gl-egl", "--enable-zero-copy")
	} else if _, err := os.Stat("/dev/dri/renderD129"); err == nil {
		chromeArgs = append(chromeArgs, "--use-gl=angle", "--use-angle=gl-egl", "--enable-zero-copy")
	}
	if !includeDocs {
		chromeArgs = append(chromeArgs, "--force-dark-mode")
	}
	if math.Abs(uiScale-1.0) > 0.01 {
		chromeArgs = append(chromeArgs, fmt.Sprintf("--force-device-scale-factor=%.2f", uiScale))
	}
	chromeArgs = append(chromeArgs, "--kiosk", "about:blank")
	chromeCmd := exec.Command(chromeBin, chromeArgs...)
	chromeCmd.Env = xEnv
	chromeCmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if err := chromeCmd.Start(); err != nil {
		workerFatalf("[build-tutorials] start Chrome: %v", err)
	}
	defer func() {
		if chromeCmd.Process != nil {
			_ = syscall.Kill(-chromeCmd.Process.Pid, syscall.SIGKILL)
			_ = chromeCmd.Process.Kill()
		}
		_ = chromeCmd.Wait()
	}()

	browser := connectCDPRetry(pw, cdpPort, 10*time.Second)
	defer browser.Close()

	var page playwright.Page
	for attempt := 0; attempt < 30; attempt++ {
		ctxs := browser.Contexts()
		if len(ctxs) > 0 && len(ctxs[0].Pages()) > 0 {
			page = ctxs[0].Pages()[0]
			break
		}
		time.Sleep(150 * time.Millisecond)
	}
	if page == nil {
		workerFatalf("[build-tutorials] failed to attach to kiosk Chrome page")
	}
	installWebAudioCaptureInitScript(page)
	installPiperAssetCacheRoutes(page)

	speedMult := v.SimSpeedMultiplier
	if speedMult <= 0 {
		speedMult = 7
	}
	simSeed := v.SimSeed
	if simSeed == 0 {
		simSeed = 42
	}
	if _, err := page.Goto(httpSrv.URL + "/#/races"); err != nil {
		workerFatalf("[build-tutorials] initial goto /#/races: %v", err)
	}
	_ = page.Locator(`[data-race-dir-search]`).First().WaitFor(playwright.LocatorWaitForOptions{
		State:   playwright.WaitForSelectorStateVisible,
		Timeout: playwright.Float(10000),
	})
	seedPiperOPFSFromLocalServer(page)
	seedServerViaPage(page, httpSrv.URL, speedMult, simSeed)
	if _, err := page.Reload(); err != nil {
		workerFatalf("[build-tutorials] reload /#/races: %v", err)
	}
	waitUntilAppMainScreenReady(page)
	piperInitSem <- struct{}{}
	waitUntilPiperVoiceReady(page, v.ID)
	<-piperInitSem

	mouse := startXTestClient(disp, uiScale)
	defer mouse.close()
	_ = page.BringToFront()
	mouse.scaleX = uiScale
	mouse.scaleY = uiScale
	mouse.offX = 0
	mouse.offY = 0
	mouse.send(map[string]any{"op": "warp", "x": 700, "y": 6})
	mouse.click()
	time.Sleep(120 * time.Millisecond)
	log.Printf("[build-tutorials] [%s] X11 kiosk HiDPI transform: scale=(%.3f, %.3f) off=(0.0, 0.0)", v.ID, mouse.scaleX, mouse.scaleY)

	// Execute optional per-video preSetup (API calls, localStorage/sessionStorage overrides, startHash, and silent UI setup)
	// before mounting the Title Card or starting X11/WebAudio capture so frame 0 opens on the exact target state.
	runPreSetup(page, mouse, httpSrv.URL, v, speedMult)

	// Mount optional RadioMaster TX16S PiP overlay on top of the SlapRF workspace before Title Card & X11 capture start.
	mountTutorialRadioOverlay(page, v)

	if !skipTitleCard {
		// Mount full-screen 1920x1080 custom Title Card over the 100% loaded target screen, hide cursor, and export YouTube thumbnail PNG
		injectTitleCardAndCaptureThumbnail(page, mouse, backdropDataURI, v, thumbPNG)
	} else {
		mouse.warpCSS(260.0/mouse.scaleX, 260.0/mouse.scaleY)
	}

	_, _ = page.Evaluate(`() => window.__startSlaprfAudioCapture ? window.__startSlaprfAudioCapture() : null`)
	appAudioStartWall := time.Now()

	rawVideoMKV := filepath.Join(workDir, v.ID+"_raw_x11.mkv")
	ffStdin, ffDone, ffStartWall := startFFmpegX11Grab(disp, xEnv, rawVideoMKV)

	if !skipTitleCard && introClip != nil {
		// Wait 650ms so x11grab frame 0 captures the crisp Title Card with ~250ms quiet lead-in before speech starts
		time.Sleep(650 * time.Millisecond)

		// Narrate opening Title Card intro while holding on the unique Title Card
		introClip.startedAt = time.Now()
		time.Sleep(time.Duration(introClip.durSec*float64(time.Second)) + 450*time.Millisecond)

		// Smoothly crossfade out the Title Card to reveal the already-loaded Race screen underneath
		_, _ = page.Evaluate(`() => {
			const el = document.getElementById("slaprf-video-title-card");
			if (el) {
				el.style.opacity = "0";
			}
		}`)
		time.Sleep(720 * time.Millisecond)
		_, _ = page.Evaluate(`() => {
			const el = document.getElementById("slaprf-video-title-card");
			if (el) el.remove();
		}`)
		mouse.send(map[string]any{"op": "warp", "x": 700, "y": 6})
		mouse.click()
		mouse.warpCSS(960.0/mouse.scaleX, 520.0/mouse.scaleY)
		// Calm 800ms settle on the revealed main Race screen before Step 1 voice + cursor glide start simultaneously
		time.Sleep(800 * time.Millisecond)
	} else {
		time.Sleep(550 * time.Millisecond)
	}

	clipIdx := 0
	stepFirstTime := make([]time.Time, len(v.Steps))
	var rawSpeedruns []rawSpeedrunRecord

	for si, st := range v.Steps {
		beats := effectiveBeats(st)
		for bi, bt := range beats {
			// Ensure any in-app Race Announcer callout from the previous beat has finished before narrator speaks
			waitUntilAnnouncerQuiet(page, 450, 6*time.Second)

			clip := &clips[clipIdx]
			holdAfterMs := beatHoldMs[clipIdx]
			speechDur := time.Duration(clip.durSec * float64(time.Second))

			clip.startedAt = time.Now()
			if bi == 0 {
				stepFirstTime[si] = clip.startedAt
			}
			log.Printf("[build-tutorials] [%s] executing cue %d.%d (%s) timing=%s speedrun=%.1fx", v.ID, si+1, bi+1, st.ID, bt.ActionTiming, bt.SpeedrunMultiplier)

			if bt.SpeedrunMultiplier > 1.001 {
				setSpeedrunOverlay(page, true)
				srStartWall := clip.startedAt
				for _, act := range bt.Actions {
					runStepAction(page, mouse, httpSrv.URL, speedMult, act)
				}
				waitUntilAnnouncerQuiet(page, 450, 8*time.Second)
				srEndWall := time.Now()
				setSpeedrunOverlay(page, false)
				rawSpeedruns = append(rawSpeedruns, rawSpeedrunRecord{
					startWall:     srStartWall,
					endWall:       srEndWall,
					requestedMult: bt.SpeedrunMultiplier,
					minEditDurSec: clip.durSec + 0.35,
				})
				if holdAfterMs > 0 {
					time.Sleep(time.Duration(holdAfterMs) * time.Millisecond)
				}
			} else if bt.ActionTiming == "after_narration" {
				if speechDur > 0 {
					// Pre-glide the OS cursor onto the primary action button while the narrator speaks,
					// then trigger the action right after the narrator finishes so the in-app Announcer never overlaps!
					if len(bt.Actions) > 0 {
						preHoverFirstActionTarget(page, mouse, bt.Actions[0])
					}
					if remSpeech := speechDur + 180*time.Millisecond - time.Since(clip.startedAt); remSpeech > 0 {
						time.Sleep(remSpeech)
					}
				}
				for _, act := range bt.Actions {
					runStepAction(page, mouse, httpSrv.URL, speedMult, act)
				}
				waitUntilAnnouncerQuiet(page, 550, 12*time.Second)
				if holdAfterMs > 0 {
					time.Sleep(time.Duration(holdAfterMs) * time.Millisecond)
				}
			} else {
				// Voice onset AND cursor glide begin at the exact same instant
				for _, act := range bt.Actions {
					if act.AtMS > 0 {
						if wait := time.Duration(act.AtMS)*time.Millisecond - time.Since(clip.startedAt); wait > 0 {
							time.Sleep(wait)
						}
					}
					runStepAction(page, mouse, httpSrv.URL, speedMult, act)
				}
				actionElapsed := time.Since(clip.startedAt)
				baseEnd := actionElapsed
				if speechDur > baseEnd {
					baseEnd = speechDur
				}
				totalBeatTarget := baseEnd + time.Duration(holdAfterMs)*time.Millisecond
				if rem := totalBeatTarget - time.Since(clip.startedAt); rem > 0 {
					time.Sleep(rem)
				}
			}
			clipIdx++
		}
	}

	time.Sleep(900 * time.Millisecond)
	qSentWall := time.Now()
	_, _ = ffStdin.Write([]byte("q\n"))
	_ = ffStdin.Close()
	appAudioWAV := stopAndDecodeWebAudioCapture(page, workDir, v.ID, appAudioStartWall, qSentWall)
	<-ffDone

	rawDurSec := probeDurationSec(rawVideoMKV)
	rawDurMs := int64(math.Round(rawDurSec * 1000.0))
	// Anchor exact frame-0 wall time from qSentWall - rawDurMs (eliminating ffmpeg startup init skew)
	videoZeroWall := qSentWall.Add(-time.Duration(rawDurMs) * time.Millisecond)
	log.Printf(
		"[build-tutorials] [%s] captured 60 FPS X11 video: %.2fs (startup init skew corrected: %+dms)",
		v.ID,
		rawDurSec,
		videoZeroWall.Sub(ffStartWall).Milliseconds(),
	)

	var spans []tutorialspec.SpeedrunSpan
	for _, sr := range rawSpeedruns {
		spans = append(spans, tutorialspec.SpeedrunSpan{
			RawStartSec:   sr.startWall.Sub(videoZeroWall).Seconds(),
			RawEndSec:     sr.endWall.Sub(videoZeroWall).Seconds(),
			RequestedMult: sr.requestedMult,
			MinEditDurSec: sr.minEditDurSec,
		})
	}
	timelineSegs, editedDurSec := tutorialspec.BuildTimelineSegments(rawDurSec, spans)
	if len(spans) > 0 {
		log.Printf("[build-tutorials] [%s] post-edit speedrun segments (%d): %.2fs raw -> %.2fs edited", v.ID, len(spans), rawDurSec, editedDurSec)
	}

	allClips := make([]beatClip, 0, 1+len(clips))
	if introClip != nil && introClip.wavPath != "" && introClip.durSec > 0 {
		allClips = append(allClips, *introClip)
	}
	for _, c := range clips {
		if c.wavPath != "" && c.durSec > 0 {
			allClips = append(allClips, c)
		}
	}

	var prevAudioEndMs int64 = 0
	for i := range allClips {
		rawSec := allClips[i].startedAt.Sub(videoZeroWall).Seconds()
		editSec := tutorialspec.MapRawToEditSec(timelineSegs, rawSec)
		off := int64(math.Round(editSec * 1000.0))
		if off < 180 {
			off = 180
		}
		if i > 0 && off < prevAudioEndMs+380 {
			off = prevAudioEndMs + 380
		}
		allClips[i].offsetMs = off
		prevAudioEndMs = off + int64(math.Round(allClips[i].durSec*1000.0))
	}

	stepStarts := make([]int, len(v.Steps))
	for si := range v.Steps {
		rawSec := stepFirstTime[si].Sub(videoZeroWall).Seconds()
		editSec := tutorialspec.MapRawToEditSec(timelineSegs, rawSec)
		if editSec < 0 {
			editSec = 0
		}
		stepStarts[si] = int(math.Floor(editSec))
	}

	muxNarratedMP4(rawVideoMKV, appAudioWAV, videoZeroWall.Sub(appAudioStartWall), allClips, timelineSegs, editedDurSec, finalMP4)
	return probeDurationSec(finalMP4), stepStarts
}

func setSpeedrunOverlay(page playwright.Page, active bool) {
	_, _ = page.Evaluate(`(show) => {
		const id = "slaprf-tutorial-speedrun-overlay";
		const styleId = "slaprf-tutorial-speedrun-style";
		const existing = document.getElementById(id);
		const existingStyle = document.getElementById(styleId);
		if (!show) {
			if (existing) existing.remove();
			if (existingStyle) existingStyle.remove();
			return;
		}
		if (existing) return;
		const st = document.createElement("style");
		st.id = styleId;
		st.textContent = [
			"@keyframes slaprfFfPulse { 0%, 100% { opacity: 0.35; transform: translateX(0); } 50% { opacity: 1; transform: translateX(3px); } }",
			"#slaprf-tutorial-speedrun-overlay { position: fixed; inset: 0; z-index: 2147483640; display: flex; align-items: center; justify-content: center; pointer-events: none; background: radial-gradient(circle at center, rgba(9,13,22,0.18) 0%, rgba(9,13,22,0.34) 100%); }",
			"#slaprf-tutorial-speedrun-overlay .ff-badge { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 18px 30px; border-radius: 22px; background: rgba(11, 17, 30, 0.72); border: 1px solid rgba(56, 189, 248, 0.38); backdrop-filter: blur(6px); box-shadow: 0 18px 48px rgba(0, 0, 0, 0.52); }",
			"#slaprf-tutorial-speedrun-overlay .ff-icons { display: inline-flex; align-items: center; gap: 2px; color: #38bdf8; }",
			"#slaprf-tutorial-speedrun-overlay .ff-icons svg:nth-child(1) { animation: slaprfFfPulse 0.9s ease-in-out infinite; }",
			"#slaprf-tutorial-speedrun-overlay .ff-icons svg:nth-child(2) { animation: slaprfFfPulse 0.9s ease-in-out 0.22s infinite; }",
			"#slaprf-tutorial-speedrun-overlay .ff-label { color: rgba(241, 245, 249, 0.94); font: 700 13px/1.1 Inter, system-ui, -apple-system, sans-serif; letter-spacing: 0.14em; text-transform: uppercase; }"
		].join("\n");
		document.head.appendChild(st);

		const el = document.createElement("div");
		el.id = id;
		const tri = '<svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor"><path d="M5.5 4.8c0-.9 1-.14 1.6-.4l11.2 6.8c.7.44.7 1.16 0 1.6L7.1 19.6c-.6.36-1.6.5-1.6-.4V4.8z"/></svg>';
		const ffLabel = window.location.hash.startsWith("#/practice") ? "Fast-Forwarding Laps" : "Fast-Forwarding Heats";
		el.innerHTML = '<div class="ff-badge"><div class="ff-icons">' + tri + tri + '</div><span class="ff-label">' + ffLabel + '</span></div>';
		document.body.appendChild(el);
	}`, active)
}

func waitUntilAppMainScreenReady(page playwright.Page) {
	_ = page.Locator(`a[href="#/races"], [data-race-dir-search], [data-race-tab], [data-slaprf-voice-tester]`).First().WaitFor(playwright.LocatorWaitForOptions{
		State:   playwright.WaitForSelectorStateVisible,
		Timeout: playwright.Float(12000),
	})
	_, _ = page.Evaluate(`() => document.fonts.ready`)
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		readyRaw, err := page.Evaluate(`() => {
			const loader = document.querySelector(".slaprf-boot-loader");
			if (!loader) return true;
			const cs = window.getComputedStyle(loader);
			return cs.visibility === "hidden" || cs.display === "none" || parseFloat(cs.opacity || "1") <= 0.01;
		}`)
		if err == nil {
			if ok, isBool := readyRaw.(bool); isBool && ok {
				break
			}
		}
		time.Sleep(100 * time.Millisecond)
	}
	// Extra 950ms post-boot settle so the underlying main screen is completely still
	time.Sleep(950 * time.Millisecond)
}

func stringifyStorageValue(val any, vars map[string]any) (string, bool, error) {
	interp, err := tutorialspec.InterpolatePreSetupValue(val, vars)
	if err != nil {
		return "", false, err
	}
	if interp == nil {
		return "", true, nil
	}
	if s, ok := interp.(string); ok {
		return s, false, nil
	}
	b, err := json.Marshal(interp)
	if err != nil {
		return "", false, err
	}
	return string(b), false, nil
}

func runPreSetup(page playwright.Page, mouse *xtestClient, baseURL string, v VideoSpec, speedMult float64) {
	if v.PreSetup == nil {
		return
	}
	ps := v.PreSetup
	vars := make(map[string]any)

	for idx, call := range ps.APICalls {
		method := strings.ToUpper(strings.TrimSpace(call.Method))
		if method == "" {
			if call.Body != nil {
				method = http.MethodPost
			} else {
				method = http.MethodGet
			}
		}
		reqPath, err := tutorialspec.InterpolatePreSetupString(strings.TrimSpace(call.Path), vars)
		if err != nil {
			workerFatalf("[build-tutorials] [%s] preSetup.apiCalls[%d] path interpolation failed: %v", v.ID, idx, err)
		}
		if !strings.HasPrefix(reqPath, "/") {
			reqPath = "/" + reqPath
		}
		var bodyReader io.Reader
		if call.Body != nil {
			interpBody, bErr := tutorialspec.InterpolatePreSetupValue(call.Body, vars)
			if bErr != nil {
				workerFatalf("[build-tutorials] [%s] preSetup.apiCalls[%d] (%s %s) body interpolation failed: %v", v.ID, idx, method, reqPath, bErr)
			}
			rawJSON, mErr := json.Marshal(interpBody)
			if mErr != nil {
				workerFatalf("[build-tutorials] [%s] preSetup.apiCalls[%d] (%s %s) marshal body: %v", v.ID, idx, method, reqPath, mErr)
			}
			bodyReader = bytes.NewReader(rawJSON)
		}
		req, err := http.NewRequest(method, baseURL+reqPath, bodyReader)
		if err != nil {
			workerFatalf("[build-tutorials] [%s] preSetup.apiCalls[%d] build request: %v", v.ID, idx, err)
		}
		if bodyReader != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			workerFatalf("[build-tutorials] [%s] preSetup.apiCalls[%d] (%s %s) failed: %v", v.ID, idx, method, reqPath, err)
		}
		respBytes, _ := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		if resp.StatusCode >= 400 {
			workerFatalf("[build-tutorials] [%s] preSetup.apiCalls[%d] (%s %s) HTTP %d: %s", v.ID, idx, method, reqPath, resp.StatusCode, strings.TrimSpace(string(respBytes)))
		}
		if saveKey := strings.TrimSpace(call.SaveAs); saveKey != "" && len(bytes.TrimSpace(respBytes)) > 0 {
			var decoded any
			if uErr := json.Unmarshal(respBytes, &decoded); uErr != nil {
				workerFatalf("[build-tutorials] [%s] preSetup.apiCalls[%d] saveAs %q JSON decode failed: %v", v.ID, idx, saveKey, uErr)
			}
			vars[saveKey] = decoded
		}
		log.Printf("[build-tutorials] [%s] preSetup API %d/%d: %s %s -> %d", v.ID, idx+1, len(ps.APICalls), method, reqPath, resp.StatusCode)
	}

	localSet := make(map[string]string, len(ps.LocalStorage))
	localRem := append([]string(nil), ps.LocalStorageRemove...)
	for k, val := range ps.LocalStorage {
		strVal, isNil, err := stringifyStorageValue(val, vars)
		if err != nil {
			workerFatalf("[build-tutorials] [%s] preSetup.localStorage[%q]: %v", v.ID, k, err)
		}
		if isNil {
			localRem = append(localRem, k)
		} else {
			localSet[k] = strVal
		}
	}

	sessSet := make(map[string]string, len(ps.SessionStorage))
	sessRem := append([]string(nil), ps.SessionStorageRemove...)
	for k, val := range ps.SessionStorage {
		strVal, isNil, err := stringifyStorageValue(val, vars)
		if err != nil {
			workerFatalf("[build-tutorials] [%s] preSetup.sessionStorage[%q]: %v", v.ID, k, err)
		}
		if isNil {
			sessRem = append(sessRem, k)
		} else {
			sessSet[k] = strVal
		}
	}

	hasStorageChanges := len(localSet) > 0 || len(localRem) > 0 || len(sessSet) > 0 || len(sessRem) > 0
	if hasStorageChanges {
		cfgJSON, mErr := json.Marshal(map[string]any{
			"localSet": localSet,
			"localRem": localRem,
			"sessSet":  sessSet,
			"sessRem":  sessRem,
		})
		if mErr != nil {
			workerFatalf("[build-tutorials] [%s] preSetup marshal storage: %v", v.ID, mErr)
		}
		if _, err := page.Evaluate(`(rawCfg) => {
			const cfg = JSON.parse(rawCfg);
			for (const k of (cfg.localRem || [])) window.localStorage.removeItem(k);
			for (const [k, v] of Object.entries(cfg.localSet || {})) window.localStorage.setItem(k, v);
			for (const k of (cfg.sessRem || [])) window.sessionStorage.removeItem(k);
			for (const [k, v] of Object.entries(cfg.sessSet || {})) window.sessionStorage.setItem(k, v);
		}`, string(cfgJSON)); err != nil {
			workerFatalf("[build-tutorials] [%s] preSetup storage update failed: %v", v.ID, err)
		}
	}

	startHash, err := tutorialspec.InterpolatePreSetupString(strings.TrimSpace(ps.StartHash), vars)
	if err != nil {
		workerFatalf("[build-tutorials] [%s] preSetup.startHash interpolation failed: %v", v.ID, err)
	}
	if startHash != "" {
		var targetURL string
		switch {
		case strings.HasPrefix(startHash, "http://") || strings.HasPrefix(startHash, "https://"):
			targetURL = startHash
		case strings.HasPrefix(startHash, "#"):
			targetURL = baseURL + "/" + startHash
		case strings.HasPrefix(startHash, "/"):
			targetURL = baseURL + startHash
		default:
			targetURL = baseURL + "/#/" + startHash
		}
		if _, gErr := page.Goto(targetURL); gErr != nil {
			workerFatalf("[build-tutorials] [%s] preSetup goto %s: %v", v.ID, targetURL, gErr)
		}
		if _, rErr := page.Reload(); rErr != nil {
			workerFatalf("[build-tutorials] [%s] preSetup reload %s: %v", v.ID, targetURL, rErr)
		}
		waitUntilAppMainScreenReady(page)
	} else if len(ps.APICalls) > 0 || hasStorageChanges {
		if _, rErr := page.Reload(); rErr != nil {
			workerFatalf("[build-tutorials] [%s] preSetup reload: %v", v.ID, rErr)
		}
		waitUntilAppMainScreenReady(page)
	}

	if len(ps.Actions) > 0 {
		for idx, rawAct := range ps.Actions {
			act := rawAct
			if act.URL != "" {
				u, uErr := tutorialspec.InterpolatePreSetupString(act.URL, vars)
				if uErr != nil {
					workerFatalf("[build-tutorials] [%s] preSetup.actions[%d] url interpolation: %v", v.ID, idx, uErr)
				}
				act.URL = u
			}
			if act.Selector != "" {
				sel, sErr := tutorialspec.InterpolatePreSetupString(act.Selector, vars)
				if sErr != nil {
					workerFatalf("[build-tutorials] [%s] preSetup.actions[%d] selector interpolation: %v", v.ID, idx, sErr)
				}
				act.Selector = sel
			}
			if act.Value != "" {
				val, vErr := tutorialspec.InterpolatePreSetupString(act.Value, vars)
				if vErr != nil {
					workerFatalf("[build-tutorials] [%s] preSetup.actions[%d] value interpolation: %v", v.ID, idx, vErr)
				}
				act.Value = val
			}
			log.Printf("[build-tutorials] [%s] preSetup UI action %d/%d: %s %s", v.ID, idx+1, len(ps.Actions), act.Type, act.Selector)
			switch act.Type {
			case "click":
				loc := resolveTutorialLocator(page, act.Selector)
				if wErr := loc.WaitFor(playwright.LocatorWaitForOptions{
					State:   playwright.WaitForSelectorStateVisible,
					Timeout: playwright.Float(12000),
				}); wErr != nil {
					workerFatalf("[build-tutorials] [%s] preSetup click wait %s: %v", v.ID, act.Selector, wErr)
				}
				if cErr := loc.Click(); cErr != nil {
					workerFatalf("[build-tutorials] [%s] preSetup click %s: %v", v.ID, act.Selector, cErr)
				}
				if act.PauseAfterMS > 0 {
					time.Sleep(time.Duration(act.PauseAfterMS) * time.Millisecond)
				} else {
					time.Sleep(220 * time.Millisecond)
				}
			case "clickIfVisible":
				loc := resolveTutorialLocator(page, act.Selector)
				if wErr := loc.WaitFor(playwright.LocatorWaitForOptions{
					State:   playwright.WaitForSelectorStateVisible,
					Timeout: playwright.Float(1500),
				}); wErr == nil {
					_ = loc.Click()
					time.Sleep(200 * time.Millisecond)
				}
			default:
				runStepAction(page, mouse, baseURL, speedMult, act)
			}
		}
		setSimSpeed(page, speedMult)
		waitUntilAnnouncerQuiet(page, 600, 8*time.Second)
		time.Sleep(450 * time.Millisecond)
	}
}

func injectTitleCardAndCaptureThumbnail(
	page playwright.Page,
	mouse *xtestClient,
	backdropDataURI string,
	v VideoSpec,
	thumbPNG string,
) {
	cardTitle := strings.TrimSpace(v.IntroTitle)
	if cardTitle == "" {
		cardTitle = v.Title
	}
	var titleLines []string
	for _, ln := range strings.Split(cardTitle, "\n") {
		titleLines = append(titleLines, html.EscapeString(strings.TrimSpace(ln)))
	}
	titleHTML := strings.Join(titleLines, "<br/>")

	centerOverlayHTML := ""
	if !v.FullBleedIntro {
		centerOverlayHTML = fmt.Sprintf(`
		<div class="tc-center">
			<h1 class="tc-hero-title">%s</h1>
			<div class="tc-brand-sub">
				<div class="tc-brand-row">
					<span class="tc-brand-name">SlapRF</span>
					<span class="tc-brand-dot">&middot;</span>
					<span class="tc-brand-tag">5.8 GHz FPV Gate Timer</span>
				</div>
				<div class="tc-brand-underline"></div>
			</div>
		</div>`, titleHTML)
	}

	cardMarkup := fmt.Sprintf(`
		<style id="slaprf-video-title-card-style">
			#slaprf-video-title-card, #slaprf-video-title-card * {
				cursor: none !important;
				box-sizing: border-box;
				user-select: none;
			}
			#slaprf-video-title-card {
				position: fixed;
				left: 0;
				top: 0;
				width: 1920px;
				height: 1080px;
				transform: scale(calc(1 / var(--tc-dpr, 1)));
				transform-origin: 0 0;
				z-index: 2147483645;
				background: #090b10;
				overflow: hidden;
				opacity: 1;
				transition: opacity 0.65s cubic-bezier(0.22, 1, 0.36, 1);
				font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
			}
			#slaprf-video-title-card .tc-bg {
				position: absolute;
				inset: 0;
				width: 1920px;
				height: 1080px;
				object-fit: cover;
				display: block;
			}
			#slaprf-video-title-card .tc-center {
				position: absolute;
				left: 50%%;
				top: 288px;
				transform: translateX(-50%%);
				width: 1220px;
				display: flex;
				flex-direction: column;
				align-items: center;
				text-align: center;
			}
			#slaprf-video-title-card .tc-hero-title {
				margin: 0;
				font-size: 94px;
				font-weight: 800;
				line-height: 1.08;
				letter-spacing: -0.032em;
				color: #ffffff;
				text-shadow: 0 12px 40px rgba(0, 0, 0, 0.92);
			}
			#slaprf-video-title-card .tc-brand-sub {
				margin-top: 38px;
				display: inline-flex;
				flex-direction: column;
				align-items: center;
				gap: 12px;
			}
			#slaprf-video-title-card .tc-brand-row {
				display: inline-flex;
				align-items: baseline;
				gap: 14px;
			}
			#slaprf-video-title-card .tc-brand-name {
				font-size: 36px;
				font-weight: 800;
				letter-spacing: -0.02em;
				color: #ffffff;
				text-shadow: 0 4px 20px rgba(0, 0, 0, 0.85);
			}
			#slaprf-video-title-card .tc-brand-dot {
				font-size: 28px;
				color: rgba(148, 163, 184, 0.6);
			}
			#slaprf-video-title-card .tc-brand-tag {
				font-size: 33px;
				font-weight: 650;
				letter-spacing: -0.01em;
				color: #d4ff3a;
				text-shadow: 0 0 24px rgba(212, 255, 58, 0.2), 0 4px 18px rgba(0, 0, 0, 0.85);
			}
			#slaprf-video-title-card .tc-brand-underline {
				width: 100%%;
				height: 3px;
				border-radius: 999px;
				background: linear-gradient(90deg, rgba(212, 255, 58, 0.15) 0%%, #d4ff3a 30%%, #38bdf8 75%%, rgba(56, 189, 248, 0.15) 100%%);
				box-shadow: 0 0 18px rgba(212, 255, 58, 0.32);
			}
		</style>
		<img class="tc-bg" alt="" />
		%s
	`, centerOverlayHTML)

	_, err := page.Evaluate(`async ({ markup, bgSrc }) => {
		const existing = document.getElementById("slaprf-video-title-card");
		if (existing) existing.remove();
		const wrap = document.createElement("div");
		wrap.id = "slaprf-video-title-card";
		wrap.style.setProperty("--tc-dpr", String(window.devicePixelRatio || 1));
		wrap.innerHTML = markup;
		const img = wrap.querySelector("img.tc-bg");
		img.src = bgSrc;
		document.body.appendChild(wrap);
		if (img.decode) {
			await img.decode().catch(() => {});
		}
		await document.fonts.ready;
	}`, map[string]any{
		"markup": cardMarkup,
		"bgSrc":  backdropDataURI,
	})
	if err != nil {
		workerFatalf("[build-tutorials] inject title card for %s: %v", v.ID, err)
	}

	// Move OS cursor onto #slaprf-video-title-card (which enforces cursor: none !important) so XFixes hides the pointer
	mouse.send(map[string]any{"op": "warp", "x": 960 + mouse.offX, "y": 240 + mouse.offY})
	mouse.send(map[string]any{"op": "warp", "x": 962 + mouse.offX, "y": 240 + mouse.offY})
	time.Sleep(350 * time.Millisecond)

	if _, err := page.Screenshot(playwright.PageScreenshotOptions{
		Path: playwright.String(thumbPNG),
		Clip: &playwright.Rect{
			X:      0,
			Y:      0,
			Width:  1920.0 / mouse.scaleX,
			Height: 1080.0 / mouse.scaleY,
		},
	}); err != nil {
		workerFatalf("[build-tutorials] screenshot thumbnail %s: %v", thumbPNG, err)
	}
	log.Printf("[build-tutorials] [%s] exported 1920x1080 thumbnail -> %s", v.ID, thumbPNG)
}

func startFFmpegX11Grab(disp string, env []string, outMKV string) (io.WriteCloser, <-chan struct{}, time.Time) {
	cmd := exec.Command(
		"ffmpeg",
		"-y",
		"-thread_queue_size", "1024",
		"-f", "x11grab",
		"-framerate", "60",
		"-draw_mouse", "1",
		"-video_size", "1920x1080",
		"-i", disp+".0",
		"-c:v", "libx264",
		"-preset", "ultrafast",
		"-crf", "10",
		"-pix_fmt", "yuv420p",
		outMKV,
	)
	cmd.Env = env
	stdin, err := cmd.StdinPipe()
	if err != nil {
		workerFatalf("[build-tutorials] ffmpeg stdin: %v", err)
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		workerFatalf("[build-tutorials] ffmpeg stderr: %v", err)
	}
	if err := cmd.Start(); err != nil {
		workerFatalf("[build-tutorials] start ffmpeg x11grab: %v", err)
	}

	startedCh := make(chan time.Time, 1)
	doneCh := make(chan struct{})

	go func() {
		sc := bufio.NewScanner(stderr)
		sc.Split(splitCRLF)
		reported := false
		for sc.Scan() {
			txt := sc.Text()
			if !reported && (strings.Contains(txt, "Press [q]") || strings.Contains(txt, "frame=")) {
				reported = true
				startedCh <- time.Now()
			}
		}
		if !reported {
			startedCh <- time.Now()
		}
		_ = cmd.Wait()
		close(doneCh)
	}()

	startWall := <-startedCh
	return stdin, doneCh, startWall
}

func splitCRLF(data []byte, atEOF bool) (advance int, token []byte, err error) {
	if atEOF && len(data) == 0 {
		return 0, nil, nil
	}
	for i, b := range data {
		if b == '\n' || b == '\r' {
			return i + 1, data[0:i], nil
		}
	}
	if atEOF {
		return len(data), data, nil
	}
	return 0, nil, nil
}

const webAudioCaptureInitJS = `
(() => {
  const OrigAudioContext = window.AudioContext || window.webkitAudioContext;
  if (!OrigAudioContext || window.__slaprfAudioHookInstalled) return;
  window.__slaprfAudioHookInstalled = true;

  // Same-origin child iframes (Mobile Link PiP #slaprf-mobile-pip-frame & Link Sim #slaprf-link-sim-frame)
  // share window.top's 48 kHz master AudioContext and PCM tap bus so Phonon neural lap callouts,
  // gate pass beeps, and realistic phone vibration buzz sounds capture straight into the master track!
  try {
    if (
      window.top &&
      window.top !== window &&
      typeof window.top.__slaprfEnsureMasterAudioContext === "function" &&
      window.top.__slaprfOrigAudioContext
    ) {
      const topWin = window.top;
      const TopOrigAC = topWin.__slaprfOrigAudioContext;
      const childOrigConnect = AudioNode.prototype.connect;
      AudioNode.prototype.connect = function(dest, ...rest) {
        const res = childOrigConnect.call(this, dest, ...rest);
        try {
          if (dest && this.context && dest === this.context.destination && this.context.__slaprfTapBus) {
            childOrigConnect.call(this, this.context.__slaprfTapBus);
          }
        } catch {}
        return res;
      };
      function ChildPatchedAudioContext() {
        return topWin.__slaprfEnsureMasterAudioContext();
      }
      ChildPatchedAudioContext.prototype = TopOrigAC.prototype;
      window.AudioContext = ChildPatchedAudioContext;
      if ("webkitAudioContext" in window) {
        window.webkitAudioContext = ChildPatchedAudioContext;
      }
      return;
    }
  } catch {}

  window.__slaprfOrigAudioContext = OrigAudioContext;
  const origConnect = AudioNode.prototype.connect;
  let sharedCtx = null;
  let appBus = null;
  let procNode = null;
  let silentSink = null;
  let capturing = false;
  let captureStartPerfMs = 0;
  let lastActivePerfMs = -1000;
  let nextContigFrame = 0;
  let pcmSegments = [];
  window.__slaprfLastAudibleMs = 0;

  function toBase64(bytes) {
    let bin = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  function ensureMasterCtx() {
    if (!sharedCtx) {
      sharedCtx = new OrigAudioContext({ sampleRate: 48000, latencyHint: "interactive" });
      appBus = sharedCtx.createGain();
      appBus.gain.value = 1.0;
      sharedCtx.__slaprfTapBus = appBus;

      procNode = sharedCtx.createScriptProcessor(1024, 2, 2);
      silentSink = sharedCtx.createGain();
      silentSink.gain.value = 0.0;
      origConnect.call(appBus, procNode);
      origConnect.call(procNode, silentSink);
      origConnect.call(silentSink, sharedCtx.destination);

      procNode.onaudioprocess = (ev) => {
        const nowPerf = performance.now();
        const inBuf = ev.inputBuffer;
        const ch0 = inBuf.getChannelData(0);
        const ch1 = inBuf.numberOfChannels > 1 ? inBuf.getChannelData(1) : ch0;
        const n = ch0.length;
        let peak = 0;
        for (let i = 0; i < n; i++) {
          const a0 = Math.abs(ch0[i]);
          const a1 = Math.abs(ch1[i]);
          if (a0 > peak) peak = a0;
          if (a1 > peak) peak = a1;
        }
        if (peak > 0.0045) {
          window.__slaprfLastAudibleMs = nowPerf;
        }
        if (!capturing || peak < 0.00018) {
          return;
        }
        const sr = sharedCtx.sampleRate || 48000;
        const outFrames = sr === 48000 ? n : Math.max(1, Math.round((n * 48000) / sr));
        let startFrame = 0;
        if (nowPerf - lastActivePerfMs < 130) {
          startFrame = nextContigFrame;
        } else {
          const onsetMs = Math.max(0, (nowPerf - captureStartPerfMs) - (n * 1000) / sr);
          startFrame = Math.max(nextContigFrame, Math.round(onsetMs * 48));
        }
        const pcm = new Int16Array(outFrames * 2);
        if (sr === 48000) {
          for (let i = 0; i < outFrames; i++) {
            const s0 = Math.max(-1, Math.min(1, ch0[i]));
            const s1 = Math.max(-1, Math.min(1, ch1[i]));
            pcm[i * 2] = s0 < 0 ? Math.round(s0 * 32768) : Math.round(s0 * 32767);
            pcm[i * 2 + 1] = s1 < 0 ? Math.round(s1 * 32768) : Math.round(s1 * 32767);
          }
        } else {
          for (let i = 0; i < outFrames; i++) {
            const srcIdx = Math.min(n - 1, Math.floor((i * sr) / 48000));
            const s0 = Math.max(-1, Math.min(1, ch0[srcIdx]));
            const s1 = Math.max(-1, Math.min(1, ch1[srcIdx]));
            pcm[i * 2] = s0 < 0 ? Math.round(s0 * 32768) : Math.round(s0 * 32767);
            pcm[i * 2 + 1] = s1 < 0 ? Math.round(s1 * 32768) : Math.round(s1 * 32767);
          }
        }
        pcmSegments.push({
          startFrame,
          b64: toBase64(new Uint8Array(pcm.buffer)),
        });
        nextContigFrame = startFrame + outFrames;
        lastActivePerfMs = nowPerf;
      };

      sharedCtx.close = () => Promise.resolve();
    }
    if (sharedCtx.state === "suspended") {
      sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  }

  AudioNode.prototype.connect = function(dest, ...rest) {
    const res = origConnect.call(this, dest, ...rest);
    try {
      if (dest && this.context && dest === this.context.destination && this !== silentSink && this.context.__slaprfTapBus) {
        origConnect.call(this, this.context.__slaprfTapBus);
      }
    } catch {}
    return res;
  };

  window.__isSlaprfAudioQuiet = (quietForMs) => {
    if ("speechSynthesis" in window && (speechSynthesis.speaking || speechSynthesis.pending)) {
      window.__slaprfLastAudibleMs = performance.now();
      return false;
    }
    return performance.now() - (window.__slaprfLastAudibleMs || 0) >= (quietForMs || 450);
  };

  function PatchedAudioContext() {
    return ensureMasterCtx();
  }
  PatchedAudioContext.prototype = OrigAudioContext.prototype;
  window.__slaprfEnsureMasterAudioContext = ensureMasterCtx;
  window.AudioContext = PatchedAudioContext;
  if ("webkitAudioContext" in window) {
    window.webkitAudioContext = PatchedAudioContext;
  }

  window.__startSlaprfAudioCapture = async () => {
    const ctx = ensureMasterCtx();
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }
    pcmSegments = [];
    nextContigFrame = 0;
    lastActivePerfMs = -1000;
    captureStartPerfMs = performance.now();
    capturing = true;
    return true;
  };

  window.__stopSlaprfAudioCapture = () => {
    if (!capturing) {
      return "";
    }
    capturing = false;
    const elapsedMs = Math.max(0, performance.now() - captureStartPerfMs);
    const totalFrames = Math.max(nextContigFrame, Math.round(elapsedMs * 48));
    if (pcmSegments.length === 0 || totalFrames <= 0) {
      return "";
    }
    const payload = JSON.stringify({
      totalFrames,
      segments: pcmSegments,
    });
    pcmSegments = [];
    return payload;
  };
})();
`

func installWebAudioCaptureInitScript(page playwright.Page) {
	script := webAudioCaptureInitJS
	if err := page.Context().AddInitScript(playwright.Script{Content: &script}); err != nil {
		log.Printf("[build-tutorials] warn: AddInitScript WebAudio capture failed: %v", err)
	}
}

type cachedPiperAsset struct {
	url         string
	filename    string
	opfsName    string
	contentType string
	body        []byte
}

var (
	piperAssetsOnce sync.Once
	piperAssets     []cachedPiperAsset
)

func ensurePiperAssetCache() {
	piperAssetsOnce.Do(func() {
		specs := []cachedPiperAsset{
			{
				url:         "https://cdn.jsdelivr.net/npm/@mintplex-labs/piper-tts-web@1.0.5/dist/piper-o91UDS6e.js",
				filename:    "piper-o91UDS6e.js",
				opfsName:    "piper-o91UDS6e.mjs",
				contentType: "application/javascript",
			},
			{
				url:         "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm",
				filename:    "piper_phonemize.wasm",
				opfsName:    "piper_phonemize.wasm",
				contentType: "application/wasm",
			},
			{
				url:         "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data",
				filename:    "piper_phonemize.data",
				opfsName:    "piper_phonemize.data",
				contentType: "application/octet-stream",
			},
			{
				url:         "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/esm/ort.wasm.min.js",
				filename:    "ort.wasm.min.js",
				opfsName:    "ort.wasm.min.mjs",
				contentType: "application/javascript",
			},
			{
				url:         "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/ort-wasm-simd.wasm",
				filename:    "ort-wasm-simd.wasm",
				opfsName:    "ort-wasm-simd.wasm",
				contentType: "application/wasm",
			},
			{
				url:         "https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json",
				filename:    "en_US-lessac-medium.onnx.json",
				opfsName:    "en_US-lessac-medium.onnx.json",
				contentType: "application/json",
			},
			{
				url:         "https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx",
				filename:    "en_US-lessac-medium.onnx",
				opfsName:    "en_US-lessac-medium.onnx",
				contentType: "application/octet-stream",
			},
		}
		cacheDir := filepath.Join(os.TempDir(), "slaprf-piper-cache")
		_ = os.MkdirAll(cacheDir, 0o755)
		client := &http.Client{Timeout: 90 * time.Second}
		for _, sp := range specs {
			localPath := filepath.Join(cacheDir, sp.filename)
			data, err := os.ReadFile(localPath)
			if err != nil || len(data) < 64 {
				log.Printf("[build-tutorials] Caching Piper asset %s -> %s", sp.filename, localPath)
				resp, rErr := client.Get(sp.url)
				if rErr != nil {
					log.Printf("[build-tutorials] warn: fetch Piper asset %s failed: %v", sp.url, rErr)
					continue
				}
				body, bErr := io.ReadAll(resp.Body)
				_ = resp.Body.Close()
				if bErr != nil || resp.StatusCode != http.StatusOK || len(body) < 64 {
					log.Printf("[build-tutorials] warn: bad Piper asset response %s (status=%d err=%v)", sp.url, resp.StatusCode, bErr)
					continue
				}
				_ = os.WriteFile(localPath, body, 0o644)
				data = body
			}
			sp.body = data
			piperAssets = append(piperAssets, sp)
		}
		log.Printf("[build-tutorials] Piper offline asset cache ready (%d/7 assets in RAM)", len(piperAssets))
	})
}

func installPiperAssetCacheRoutes(page playwright.Page) {
	for _, asset := range piperAssets {
		a := asset
		if err := page.Context().Route(a.url, func(route playwright.Route) {
			_ = route.Fulfill(playwright.RouteFulfillOptions{
				Status:      playwright.Int(200),
				ContentType: playwright.String(a.contentType),
				Body:        a.body,
				Headers: map[string]string{
					"Access-Control-Allow-Origin": "*",
					"Content-Length":              strconv.Itoa(len(a.body)),
				},
			})
		}); err != nil {
			log.Printf("[build-tutorials] warn: route %s: %v", a.filename, err)
		}
	}
}

func seedPiperOPFSFromLocalServer(page playwright.Page) {
	var names []string
	for _, a := range piperAssets {
		if a.opfsName != "" {
			names = append(names, a.opfsName)
		}
	}
	if len(names) == 0 {
		return
	}
	_, _ = page.Evaluate(`async (fileNames) => {
		try {
			if (!navigator.storage || typeof navigator.storage.getDirectory !== "function") return;
			const root = await navigator.storage.getDirectory();
			const dir = await root.getDirectoryHandle("piper", { create: true });
			await Promise.all(fileNames.map(async (fn) => {
				try {
					const existing = await dir.getFileHandle(fn);
					const ef = await existing.getFile();
					if (ef.size > 64) return;
				} catch {}
				const resp = await fetch("/__piper_cache/" + encodeURIComponent(fn));
				if (!resp.ok) return;
				const buf = await resp.arrayBuffer();
				const fh = await dir.getFileHandle(fn, { create: true });
				const writable = await fh.createWritable();
				await writable.write(buf);
				await writable.close();
			}));
		} catch {}
	}`, names)
}

func waitUntilPiperVoiceReady(page playwright.Page, videoID string) {
	deadline := time.Now().Add(85 * time.Second)
	cached := false
	for time.Now().Before(deadline) {
		raw, err := page.Evaluate(`async () => {
			try {
				if (!navigator.storage || typeof navigator.storage.getDirectory !== "function") return false;
				const root = await navigator.storage.getDirectory();
				const dir = await root.getDirectoryHandle("piper");
				const handle = await dir.getFileHandle("en_US-lessac-medium.onnx");
				const file = await handle.getFile();
				return file.size > 1000000;
			} catch {
				return false;
			}
		}`)
		if err == nil {
			if ok, isBool := raw.(bool); isBool && ok {
				cached = true
				break
			}
		}
		time.Sleep(350 * time.Millisecond)
	}
	if cached {
		// Give the Piper Web Worker 1.6s after ONNX download to finish WASM session compilation
		time.Sleep(1600 * time.Millisecond)
		log.Printf("[build-tutorials] [%s] Piper neural announcer voice (en_US-lessac-medium) preloaded", videoID)
	} else {
		log.Printf("[build-tutorials] [%s] warn: Piper ONNX preload timed out; browser fallback active", videoID)
	}
}

func stopAndDecodeWebAudioCapture(
	page playwright.Page,
	workDir string,
	videoID string,
	startedWall time.Time,
	stoppedWall time.Time,
) string {
	raw, err := page.Evaluate(`() => window.__stopSlaprfAudioCapture ? window.__stopSlaprfAudioCapture() : ""`)
	if err != nil {
		log.Printf("[build-tutorials] [%s] warn: stop WebAudio capture failed: %v", videoID, err)
		return ""
	}
	payloadStr, _ := raw.(string)
	if len(payloadStr) == 0 {
		return ""
	}
	var payload struct {
		TotalFrames int `json:"totalFrames"`
		Segments    []struct {
			StartFrame int    `json:"startFrame"`
			B64        string `json:"b64"`
		} `json:"segments"`
	}
	if jErr := json.Unmarshal([]byte(payloadStr), &payload); jErr != nil || payload.TotalFrames <= 0 || len(payload.Segments) == 0 {
		return ""
	}
	wallFrames := int(math.Round(stoppedWall.Sub(startedWall).Seconds() * 48000.0))
	totalFrames := payload.TotalFrames
	if wallFrames > totalFrames {
		totalFrames = wallFrames
	}
	dataSize := totalFrames * 4
	wavBuf := make([]byte, 44+dataSize)
	copy(wavBuf[0:4], "RIFF")
	putLE32 := func(off int, v uint32) {
		wavBuf[off] = byte(v)
		wavBuf[off+1] = byte(v >> 8)
		wavBuf[off+2] = byte(v >> 16)
		wavBuf[off+3] = byte(v >> 24)
	}
	putLE16 := func(off int, v uint16) {
		wavBuf[off] = byte(v)
		wavBuf[off+1] = byte(v >> 8)
	}
	putLE32(4, uint32(36+dataSize))
	copy(wavBuf[8:12], "WAVE")
	copy(wavBuf[12:16], "fmt ")
	putLE32(16, 16)
	putLE16(20, 1)
	putLE16(22, 2)
	putLE32(24, 48000)
	putLE32(28, 48000*4)
	putLE16(32, 4)
	putLE16(34, 16)
	copy(wavBuf[36:40], "data")
	putLE32(40, uint32(dataSize))

	pcmOut := wavBuf[44:]
	for _, seg := range payload.Segments {
		if seg.StartFrame < 0 || seg.B64 == "" {
			continue
		}
		segBytes, dErr := base64.StdEncoding.DecodeString(seg.B64)
		if dErr != nil || len(segBytes) == 0 {
			continue
		}
		off := seg.StartFrame * 4
		if off >= len(pcmOut) {
			continue
		}
		copy(pcmOut[off:], segBytes)
	}
	wavPath := filepath.Join(workDir, videoID+"_app_audio.wav")
	if err := os.WriteFile(wavPath, wavBuf, 0o644); err != nil {
		return ""
	}
	volOut, _ := exec.Command("ffmpeg", "-i", wavPath, "-af", "volumedetect", "-f", "null", "-").CombinedOutput()
	maxVolLine := ""
	for _, ln := range strings.Split(string(volOut), "\n") {
		if strings.Contains(ln, "max_volume:") {
			maxVolLine = strings.TrimSpace(ln)
			break
		}
	}
	log.Printf(
		"[build-tutorials] [%s] captured live app Announcer audio: %.2fs (wall %.2fs, %d bursts) | %s",
		videoID,
		probeDurationSec(wavPath),
		stoppedWall.Sub(startedWall).Seconds(),
		len(payload.Segments),
		maxVolLine,
	)
	return wavPath
}

// seedServerViaPage starts the simulator, wipes all pre-seeded demo practice and race sessions
// so the workspace starts completely clean and silent, enables the live Race Announcer, and
// configures a 1-gate Single Timer course on T1 (timerId=2) with T2 & T3 online in reserve!
func seedServerViaPage(page playwright.Page, baseURL string, speedMult float64, simSeed int64) {
	summaryRaw, err := page.Evaluate(`async ({ speed, seed }) => {
		window.sessionStorage.setItem("slaprf.boot_seen", "1");
		window.localStorage.setItem("slaprf.rc.setupView.v1", "graph");
		window.localStorage.setItem("slaprf.races.setup_view.v1", "graph");
		window.localStorage.removeItem("slaprf.rc.setupViewIntroSeen.v1");
		window.localStorage.removeItem("slaprf.rc.setupViewRemembered.v1");
		window.localStorage.setItem("slaprf.rc.setupSwitcherBubbleSeen.v2", "1");
		window.localStorage.setItem("gate-timer.announcer", JSON.stringify({
			enabled: true,
			qualifierLapCallouts: true,
			raceLapCallouts: false,
			keepScreenAwake: true,
			voiceURI: "piper:en_US-lessac-medium",
			rate: 1.0,
			volume: 0.95,
			testPhrase: ""
		}));

		await fetch("/v1/sim/slaprf/hub-usb", {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ connected: true })
		});
		for (const tid of [2, 3, 4]) {
			await fetch("/v1/sim/slaprf/timers/" + tid, {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ poweredOn: true })
			}).catch(() => {});
		}
		// Start simulator FIRST with deterministic PRNG seed, then remove all pre-seeded demo practice and race sessions!
		await fetch("/v1/sim", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ running: true, speedMultiplier: speed, seed })
		});

		const stRes = await fetch("/v1/state");
		const st = await stRes.json();

		// Stop and delete every demo Practice session so NO practice is active in the background
		for (const ps of (st.practiceState?.sessions || [])) {
			const rawPid = ps?.sessionId || ps?.id;
			if (!rawPid) continue;
			const pid = encodeURIComponent(rawPid);
			await fetch("/v1/practice/sessions/" + pid + ":stop", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: "{}"
			}).catch(() => {});
			await fetch("/v1/practice/sessions/" + pid, { method: "DELETE" }).catch(() => {});
		}
		// If deleting the last session auto-created a fallback session, stop it too so raceArmed is false!
		const afterPracRes = await fetch("/v1/state");
		const afterPracSt = await afterPracRes.json();
		for (const ps of (afterPracSt.practiceState?.sessions || [])) {
			const rawPid = ps?.sessionId || ps?.id;
			if (!rawPid) continue;
			await fetch("/v1/practice/sessions/" + encodeURIComponent(rawPid) + ":stop", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: "{}"
			}).catch(() => {});
		}

		// Pause and delete every demo Race session so the Race directory starts completely clean
		for (const rs of (st.eventState?.races || [])) {
			if (!rs || !rs.raceId) continue;
			const rid = encodeURIComponent(rs.raceId);
			await fetch("/v1/race/sessions/" + rid + ":pause", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ reason: "cleanup" })
			}).catch(() => {});
			await fetch("/v1/race/sessions/" + rid, { method: "DELETE" }).catch(() => {});
		}

		// Keep a clean 8-pilot club directory (slots 1..8) so 2-heat tutorials stay concise
		for (const pSlot of [10, 9]) {
			await fetch("/v1/pilots/" + pSlot, { method: "DELETE" }).catch(() => {});
		}

		const gates = Array.isArray(st.gates) ? [...st.gates].sort((a, b) => a.trackOrder - b.trackOrder) : [];
		if (gates.length > 0) {
			const keep = gates[0];
			for (const g of gates) {
				if (g.gateId !== keep.gateId) {
					await fetch("/v1/track/gates/" + encodeURIComponent(g.gateId), { method: "DELETE" }).catch(() => {});
				}
			}
			await fetch("/v1/track/gates/" + encodeURIComponent(keep.gateId), {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					gateId: keep.gateId,
					name: "Start / Finish",
					color: keep.color || "#38bdf8",
					role: "START_FINISH",
					assignedTimerId: 2
				})
			}).catch(() => {});
		}

		const verifyRes = await fetch("/v1/state");
		const vst = await verifyRes.json();
		return {
			practices: (vst.practiceState?.sessions || []).length,
			activePractice: vst.practiceState?.activeSessionId || "",
			races: (vst.eventState?.races || []).length,
			raceArmed: Boolean(vst.raceArmed)
		};
	}`, map[string]any{"speed": speedMult, "seed": simSeed})
	if err != nil {
		workerFatalf("[build-tutorials] seed evaluate: %v", err)
	}
	log.Printf("[build-tutorials] clean seed verified: %+v", summaryRaw)
}

func scrollLocatorIntoClearView(mouse *xtestClient, loc playwright.Locator) {
	planRaw, err := loc.Evaluate(`(el) => {
		if (!el || typeof el.scrollIntoView !== "function") return null;
		if (el.closest("#slaprf-tx16s-pip-root")) return null;
		const row = el.closest(".rc-setting-row, .rc-pilot-row, .bkt-pilot-item, tr, [data-heat-card]") || el;
		let cur = row.parentElement;
		let bestRect = null;
		let maxDelta = 0;
		let needsScroll = false;
		while (cur && cur !== document.body && cur !== document.documentElement) {
			const cs = window.getComputedStyle(cur);
			if ((cs.overflowY === "auto" || cs.overflowY === "scroll") && cur.scrollHeight > cur.clientHeight + 4) {
				const cRect = cur.getBoundingClientRect();
				const rRect = row.getBoundingClientRect();
				const isCompactList = cur.hasAttribute("data-pilots-node-list") || cRect.height < 260;
				const isInnerPanel = isCompactList || cur.classList.contains("slaprf-modal-body") || cRect.top > 72;
				const topPad = isCompactList ? 10 : (isInnerPanel ? 16 : 88);
				const botPad = isCompactList ? 10 : (isInnerPanel ? 18 : 28);
				const cssScale = cur.clientHeight > 0 ? (cRect.height / cur.clientHeight) : 1;
				if (rRect.top < cRect.top + topPad || rRect.bottom > cRect.bottom - botPad) {
					const availCenter = cRect.top + topPad + Math.max(16, cRect.height - topPad - botPad) * 0.5;
					const delta = ((rRect.top + rRect.height * 0.5) - availCenter) / (cssScale > 0.05 ? cssScale : 1);
					const nextTop = Math.max(0, Math.min(cur.scrollHeight - cur.clientHeight, cur.scrollTop + delta));
					const actual = Math.abs(nextTop - cur.scrollTop);
					if (actual > 2) {
						needsScroll = true;
						if (actual > maxDelta) maxDelta = actual;
						if (!bestRect) {
							bestRect = { left: cRect.left, top: cRect.top, right: cRect.right, bottom: cRect.bottom };
						}
					}
				}
			}
			cur = cur.parentElement;
		}
		if (!needsScroll && !el.closest("[data-rc-world]")) {
			const se = document.scrollingElement || document.documentElement;
			if (se && se.scrollHeight > se.clientHeight + 4) {
				const rRect = row.getBoundingClientRect();
				if (rRect.top < 88 || rRect.bottom > window.innerHeight - 24) {
					const availCenter = 88 + Math.max(16, window.innerHeight - 112) * 0.5;
					const delta = (rRect.top + rRect.height * 0.5) - availCenter;
					const nextTop = Math.max(0, Math.min(se.scrollHeight - se.clientHeight, se.scrollTop + delta));
					const actual = Math.abs(nextTop - se.scrollTop);
					if (actual > 2) {
						needsScroll = true;
						maxDelta = actual;
						bestRect = { left: 0, top: 88, right: window.innerWidth, bottom: window.innerHeight };
					}
				}
			}
		}
		if (!needsScroll || !bestRect) return null;
		let lx = bestRect.left;
		let ty = bestRect.top;
		let rx = bestRect.right;
		let by = bestRect.bottom;
		let win = el.ownerDocument && el.ownerDocument.defaultView;
		while (win && win !== win.parent) {
			let fe = null;
			try { fe = win.frameElement; } catch (_) { fe = null; }
			if (!fe) break;
			const fr = fe.getBoundingClientRect();
			const iw = win.innerWidth || fe.clientWidth || fr.width || 1;
			const ih = win.innerHeight || fe.clientHeight || fr.height || 1;
			const sx = fr.width / iw;
			const sy = fr.height / ih;
			lx = fr.left + lx * sx;
			rx = fr.left + rx * sx;
			ty = fr.top + ty * sy;
			by = fr.top + by * sy;
			win = win.parent;
		}
		return { left: lx, top: ty, right: rx, bottom: by, maxDelta };
	}`, nil)
	if err != nil || planRaw == nil {
		return
	}
	plan, ok := planRaw.(map[string]any)
	if !ok {
		return
	}
	toFloat := func(v any) float64 {
		switch n := v.(type) {
		case float64:
			return n
		case int:
			return float64(n)
		default:
			return 0
		}
	}
	left := toFloat(plan["left"])
	top := toFloat(plan["top"])
	right := toFloat(plan["right"])
	bottom := toFloat(plan["bottom"])
	if mouse != nil && right-left > 80 && bottom-top > 80 {
		if mouse.curX < left+24 || mouse.curX > right-24 || mouse.curY < top+24 || mouse.curY > bottom-24 {
			tx := math.Max(left+64, math.Min(right-64, mouse.curX))
			if math.Abs(tx-mouse.curX) < 12 {
				tx = left + (right-left)*0.55
			}
			ty := top + (bottom-top)*0.52
			mouse.glide(tx, ty, 280)
			time.Sleep(60 * time.Millisecond)
		}
	}

	_, _ = loc.Evaluate(`async (el) => {
		if (!el) return;
		const row = el.closest(".rc-setting-row, .rc-pilot-row, .bkt-pilot-item, tr, [data-heat-card]") || el;
		const targets = [];
		let cur = row.parentElement;
		let maxDelta = 0;
		while (cur && cur !== document.body && cur !== document.documentElement) {
			const cs = window.getComputedStyle(cur);
			if ((cs.overflowY === "auto" || cs.overflowY === "scroll") && cur.scrollHeight > cur.clientHeight + 4) {
				const cRect = cur.getBoundingClientRect();
				const rRect = row.getBoundingClientRect();
				const isCompactList = cur.hasAttribute("data-pilots-node-list") || cRect.height < 260;
				const isInnerPanel = isCompactList || cur.classList.contains("slaprf-modal-body") || cRect.top > 72;
				const topPad = isCompactList ? 10 : (isInnerPanel ? 16 : 88);
				const botPad = isCompactList ? 10 : (isInnerPanel ? 18 : 28);
				const cssScale = cur.clientHeight > 0 ? (cRect.height / cur.clientHeight) : 1;
				if (rRect.top < cRect.top + topPad || rRect.bottom > cRect.bottom - botPad) {
					const availCenter = cRect.top + topPad + Math.max(16, cRect.height - topPad - botPad) * 0.5;
					const delta = ((rRect.top + rRect.height * 0.5) - availCenter) / (cssScale > 0.05 ? cssScale : 1);
					const from = cur.scrollTop;
					const to = Math.max(0, Math.min(cur.scrollHeight - cur.clientHeight, from + delta));
					const actual = Math.abs(to - from);
					if (actual > 2) {
						targets.push({ node: cur, from, to });
						if (actual > maxDelta) maxDelta = actual;
					}
				}
			}
			cur = cur.parentElement;
		}
		if (targets.length === 0 && !el.closest("[data-rc-world]")) {
			const se = document.scrollingElement || document.documentElement;
			if (se && se.scrollHeight > se.clientHeight + 4) {
				const rRect = row.getBoundingClientRect();
				if (rRect.top < 88 || rRect.bottom > window.innerHeight - 24) {
					const availCenter = 88 + Math.max(16, window.innerHeight - 112) * 0.5;
					const delta = (rRect.top + rRect.height * 0.5) - availCenter;
					const from = se.scrollTop;
					const to = Math.max(0, Math.min(se.scrollHeight - se.clientHeight, from + delta));
					const actual = Math.abs(to - from);
					if (actual > 2) {
						targets.push({ node: se, from, to });
						maxDelta = actual;
					}
				}
			}
		}
		if (targets.length === 0) return;
		const durMs = Math.max(340, Math.min(540, Math.round(300 + maxDelta * 0.65)));
		await new Promise((resolve) => {
			const t0 = performance.now();
			const step = (now) => {
				const u = Math.max(0, Math.min(1, (now - t0) / durMs));
				const ease = u * u * u * (10 - 15 * u + 6 * u * u);
				for (const item of targets) {
					item.node.scrollTop = item.from + (item.to - item.from) * ease;
				}
				if (u < 1) {
					requestAnimationFrame(step);
				} else {
					requestAnimationFrame(() => resolve());
				}
			};
			requestAnimationFrame(step);
		});
	}`, nil)
	time.Sleep(60 * time.Millisecond)
}

func resolveTopViewportBox(loc playwright.Locator) (*playwright.Rect, error) {
	raw, err := loc.Evaluate(`(el) => {
		if (!el) return null;
		const r = el.getBoundingClientRect();
		if (r.width <= 0 && r.height <= 0) return null;
		let x = r.left;
		let y = r.top;
		let w = r.width;
		let h = r.height;
		let win = el.ownerDocument && el.ownerDocument.defaultView;
		while (win && win !== win.parent) {
			let fe = null;
			try { fe = win.frameElement; } catch (_) { fe = null; }
			if (!fe) break;
			const fr = fe.getBoundingClientRect();
			const iw = win.innerWidth || fe.clientWidth || fr.width || 1;
			const ih = win.innerHeight || fe.clientHeight || fr.height || 1;
			const sx = fr.width / iw;
			const sy = fr.height / ih;
			x = fr.left + x * sx;
			y = fr.top + y * sy;
			w = w * sx;
			h = h * sy;
			win = win.parent;
		}
		return { x, y, width: w, height: h };
	}`, nil)
	if err == nil && raw != nil {
		if m, ok := raw.(map[string]any); ok {
			toF := func(v any) float64 {
				switch n := v.(type) {
				case float64:
					return n
				case int:
					return float64(n)
				default:
					return 0
				}
			}
			w := toF(m["width"])
			h := toF(m["height"])
			if w > 0 || h > 0 {
				return &playwright.Rect{
					X:      toF(m["x"]),
					Y:      toF(m["y"]),
					Width:  w,
					Height: h,
				}, nil
			}
		}
	}
	return loc.BoundingBox()
}

func glideAndClickOS(mouse *xtestClient, loc playwright.Locator, glideMs int, pauseBefore, pauseAfter time.Duration) error {
	if err := loc.WaitFor(playwright.LocatorWaitForOptions{
		State:   playwright.WaitForSelectorStateVisible,
		Timeout: playwright.Float(12000),
	}); err != nil {
		return err
	}
	scrollLocatorIntoClearView(mouse, loc)
	box, err := resolveTopViewportBox(loc)
	if err != nil || box == nil {
		return fmt.Errorf("BoundingBox nil: %v", err)
	}
	cx := box.X + box.Width*0.5
	cy := box.Y + box.Height*0.5
	alreadyHovered := math.Hypot(cx-mouse.curX, cy-mouse.curY) < 4.0
	mouse.glide(cx, cy, glideMs)

	hoverWait := pauseBefore
	if alreadyHovered {
		if hoverWait < 60*time.Millisecond {
			hoverWait = 60 * time.Millisecond
		}
	} else if hoverWait < 300*time.Millisecond {
		hoverWait = 300 * time.Millisecond
	}
	time.Sleep(hoverWait)
	if box2, err2 := resolveTopViewportBox(loc); err2 == nil && box2 != nil {
		cx2 := box2.X + box2.Width*0.5
		cy2 := box2.Y + box2.Height*0.5
		if math.Hypot(cx2-mouse.curX, cy2-mouse.curY) > 3.0 {
			mouse.glide(cx2, cy2, 95)
			time.Sleep(40 * time.Millisecond)
		}
	}
	mouse.click()

	if pauseAfter > 0 {
		time.Sleep(pauseAfter)
	}
	return nil
}

func waitUntilAnnouncerQuiet(page playwright.Page, quietForMs int, timeout time.Duration) {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		raw, err := page.Evaluate(`async (qMs) => {
			try {
				const res = await fetch("/v1/state");
				const st = await res.json();
				const r = st?.raceState;
				if (r && Array.isArray(r.heats)) {
					const h = r.heats.find((x) => x.id === r.activeHeatId);
					if (h && h.state === "running") {
						return true;
					}
				}
			} catch {}
			return window.__isSlaprfAudioQuiet ? window.__isSlaprfAudioQuiet(qMs) : true;
		}`, quietForMs)
		if err == nil {
			if ok, isBool := raw.(bool); isBool && ok {
				return
			}
		}
		time.Sleep(80 * time.Millisecond)
	}
}

func resolveTutorialLocator(page playwright.Page, sel string) playwright.Locator {
	if strings.HasPrefix(sel, "flySim:") {
		inner := strings.TrimPrefix(sel, "flySim:")
		fl := page.FrameLocator(`iframe[data-testid="etx-A-fly-iframe"]`)
		if strings.HasSuffix(inner, ":last") {
			return fl.Locator(strings.TrimSuffix(inner, ":last")).Last()
		}
		return fl.Locator(inner).First()
	}
	if strings.HasPrefix(sel, "linkFlyA:") {
		inner := strings.TrimPrefix(sel, "linkFlyA:")
		fl := page.FrameLocator("#slaprf-link-sim-frame").FrameLocator(`iframe[data-testid="etx-A-fly-iframe"]`)
		if strings.HasSuffix(inner, ":last") {
			return fl.Locator(strings.TrimSuffix(inner, ":last")).Last()
		}
		return fl.Locator(inner).First()
	}
	if strings.HasPrefix(sel, "linkFlyB:") {
		inner := strings.TrimPrefix(sel, "linkFlyB:")
		fl := page.FrameLocator("#slaprf-link-sim-frame").FrameLocator(`iframe[data-testid="etx-B-fly-iframe"]`)
		if strings.HasSuffix(inner, ":last") {
			return fl.Locator(strings.TrimSuffix(inner, ":last")).Last()
		}
		return fl.Locator(inner).First()
	}
	if strings.HasPrefix(sel, "linkSim:") {
		inner := strings.TrimPrefix(sel, "linkSim:")
		if strings.HasSuffix(inner, ":last") {
			return page.FrameLocator("#slaprf-link-sim-frame").Locator(strings.TrimSuffix(inner, ":last")).Last()
		}
		return page.FrameLocator("#slaprf-link-sim-frame").Locator(inner).First()
	}
	if strings.HasSuffix(sel, ":last") {
		return page.Locator(strings.TrimSuffix(sel, ":last")).Last()
	}
	return page.Locator(sel).First()
}

func preHoverFirstActionTarget(page playwright.Page, mouse *xtestClient, act ActionSpec) {
	sel := act.Selector
	switch act.Type {
	case "startHeat", "startHeatUntilFinished":
		sel = `button[data-ctrl="start"]:not([disabled])`
	case "stopHeat":
		sel = `button[data-ctrl="stop"]:not([disabled])`
	case "confirmHeat":
		sel = `button[data-ctrl="confirm"]:not([disabled])`
	case "dragTo":
		sel = act.FromSelector
	}
	if sel == "" {
		return
	}
	loc := resolveTutorialLocator(page, sel)
	if err := loc.WaitFor(playwright.LocatorWaitForOptions{
		State:   playwright.WaitForSelectorStateVisible,
		Timeout: playwright.Float(4000),
	}); err == nil {
		scrollLocatorIntoClearView(mouse, loc)
		if box, bErr := resolveTopViewportBox(loc); bErr == nil && box != nil {
			mouse.glide(box.X+box.Width*0.5, box.Y+box.Height*0.5, act.GlideMS)
		}
	}
}

// prepareTutorialHeatLaps keeps SlapRF's genuine 5-second default countdown ("In less than 5")
// intact while capping multi-lap head-to-head rounds to 2 laps so simulated heats stay concise.
func prepareShortHeatCountdowns(page playwright.Page) {
	_, _ = page.Evaluate(`async () => {
		const res = await fetch("/v1/state");
		const st = await res.json();
		const r = st.raceState;
		if (!r || !r.raceId) return;
		const rid = encodeURIComponent(r.raceId);
		if (r.config && r.config.targetLaps > 2) {
			await fetch("/v1/race/sessions/" + rid + "/config", {
				method: "PUT",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					config: { ...r.config, countdownSec: 5, targetLaps: Math.min(r.config.targetLaps || 2, 2) },
					generate: false,
					applyToExisting: true
				})
			}).catch(() => {});
		}
		for (const rnd of (r.rounds || [])) {
			const isQual = rnd.stageFormat === "open_qualifier" || rnd.stageFormat === "qualifying" || rnd.bracketLane === "qualifying";
			if (!isQual && rnd.targetLaps && rnd.targetLaps > 2) {
				await fetch("/v1/race/sessions/" + rid + "/bracket:edit", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						action: "update_round",
						roundId: rnd.id,
						countdownSec: 5,
						targetLaps: 2
					})
				}).catch(() => {});
			}
		}
	}`)
}

func setSimSpeed(page playwright.Page, speed float64) {
	_, _ = page.Evaluate(`async (spd) => {
		await fetch("/v1/sim", {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ running: true, speedMultiplier: spd })
		}).catch(() => {});
	}`, speed)
}

func waitUntilActiveHeatRunning(page playwright.Page, timeout time.Duration) {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		raw, err := page.Evaluate(`async () => {
			const res = await fetch("/v1/state");
			const st = await res.json();
			const r = st.raceState;
			if (!r || !Array.isArray(r.heats)) return "";
			const h = r.heats.find((x) => x.id === r.activeHeatId) || r.heats[0];
			return h ? (h.state || "") : "";
		}`)
		if err == nil {
			if s, ok := raw.(string); ok && (s == "running" || s == "finished" || s == "confirmed") {
				return
			}
		}
		time.Sleep(120 * time.Millisecond)
	}
}

func currentActiveHeatID(page playwright.Page) string {
	raw, err := page.Evaluate(`async () => {
		const res = await fetch("/v1/state");
		const st = await res.json();
		return st?.raceState?.activeHeatId || "";
	}`)
	if err == nil {
		if s, ok := raw.(string); ok {
			return s
		}
	}
	return ""
}

func waitUntilHeatConfirmed(page playwright.Page, targetHeatID string, timeout time.Duration) bool {
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		ok, err := page.Evaluate(`async (tid) => {
			const res = await fetch("/v1/state");
			const st = await res.json();
			const r = st.raceState;
			if (!r || !Array.isArray(r.heats)) return false;
			const h = tid
				? r.heats.find((x) => x.id === tid)
				: (r.heats.find((x) => x.id === r.activeHeatId) || r.heats[0]);
			return Boolean(h && h.state === "confirmed");
		}`, targetHeatID)
		if err == nil {
			if b, isBool := ok.(bool); isBool && b {
				return true
			}
		}
		time.Sleep(150 * time.Millisecond)
	}
	return false
}

func runStepAction(page playwright.Page, mouse *xtestClient, baseURL string, speedMult float64, act ActionSpec) {
	before := time.Duration(act.PauseBeforeMS) * time.Millisecond
	after := time.Duration(act.PauseAfterMS) * time.Millisecond
	if strings.Contains(act.Selector, `data-rc-ui="fit-view"`) && after < 640*time.Millisecond {
		after = 640 * time.Millisecond
	}

	switch act.Type {
	case "goto":
		rawURL := strings.TrimSpace(act.URL)
		if (strings.HasPrefix(rawURL, "#/") || strings.HasPrefix(rawURL, "/#/")) && strings.HasPrefix(page.URL(), baseURL) {
			wantHash := rawURL
			if strings.HasPrefix(wantHash, "/") {
				wantHash = wantHash[1:]
			}
			_, _ = page.Evaluate(`(h) => { window.location.hash = h; }`, wantHash)
			time.Sleep(500 * time.Millisecond)
		} else {
			dest := rawURL
			if strings.HasPrefix(dest, "#") {
				dest = baseURL + "/" + dest
			} else if strings.HasPrefix(dest, "/") {
				dest = baseURL + dest
			}
			if _, err := page.Goto(dest); err != nil {
				workerFatalf("[build-tutorials] goto %s: %v", dest, err)
			}
			time.Sleep(450 * time.Millisecond)
		}

	case "hover":
		loc := resolveTutorialLocator(page, act.Selector)
		if err := loc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] hover wait %s: %v", act.Selector, err)
		}
		scrollLocatorIntoClearView(mouse, loc)
		if box, err := resolveTopViewportBox(loc); err == nil && box != nil {
			tx := box.X + box.Width*0.5 + act.DX
			ty := box.Y + box.Height*0.5 + act.DY
			if strings.HasPrefix(act.OptionID, "lcd:") {
				var lx, ly float64
				if n, _ := fmt.Sscanf(strings.TrimPrefix(act.OptionID, "lcd:"), "%f,%f", &lx, &ly); n == 2 {
					tx = box.X + box.Width*(lx/480.0)
					ty = box.Y + box.Height*(ly/272.0)
				}
			}
			mouse.glide(tx, ty, act.GlideMS)
		}
		if after > 0 {
			time.Sleep(after)
		}

	case "fill":
		loc := resolveTutorialLocator(page, act.Selector)
		if err := glideAndClickOS(mouse, loc, act.GlideMS, 260*time.Millisecond, 140*time.Millisecond); err != nil {
			workerFatalf("[build-tutorials] fill focus %s: %v", act.Selector, err)
		}
		_ = loc.Focus()
		_ = loc.Fill("")
		delayMs := act.TypeDelayMS
		if delayMs <= 0 {
			delayMs = 68
		}
		if err := loc.PressSequentially(act.Value, playwright.LocatorPressSequentiallyOptions{
			Delay: playwright.Float(float64(delayMs)),
		}); err != nil {
			workerFatalf("[build-tutorials] type %s: %v", act.Selector, err)
		}
		if curVal, vErr := loc.InputValue(); vErr == nil && curVal != act.Value {
			_ = loc.Fill(act.Value)
		}
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(250 * time.Millisecond)
		}

	case "click":
		var prevAriaChecked string
		if strings.Contains(act.Selector, `pilot_checkin_toggle`) || strings.Contains(act.Selector, `data-pilots-checkin-toggle`) {
			prevAriaChecked, _ = resolveTutorialLocator(page, act.Selector).GetAttribute("aria-checked")
		}
		loc := resolveTutorialLocator(page, act.Selector)
		if err := glideAndClickOS(mouse, loc, act.GlideMS, before, after); err != nil {
			etxDump, _ := page.Evaluate(`() => {
				const etx = Array.from(document.querySelectorAll("[data-etx-target]")).map((e) => e.getAttribute("data-etx-target")).join(",");
				const f = document.querySelector('iframe[data-testid="etx-A-fly-iframe"]');
				let flyInfo = "";
				try {
					const fd = f && f.contentDocument;
					if (fd) {
						const tids = Array.from(fd.querySelectorAll("[data-testid]")).map((e) => e.getAttribute("data-testid")).join(",");
						const txt = (fd.body && fd.body.innerText || "").replace(/\s+/g, " ").slice(0, 260);
						flyInfo = " | flyTestIds=" + tids + " | flyText=" + txt;
					}
				} catch (e) { flyInfo = " | flyErr=" + String(e); }
				return etx + flyInfo;
			}`, nil)
			_, _ = page.Screenshot(playwright.PageScreenshotOptions{Path: playwright.String("/var/tmp/tutorial-fail.png")})
			workerFatalf("[build-tutorials] click %s (etxTargets=%v): %v", act.Selector, etxDump, err)
		}
		if prevAriaChecked != "" {
			if curAria, aErr := loc.GetAttribute("aria-checked"); aErr == nil && curAria == prevAriaChecked {
				_ = loc.Click(playwright.LocatorClickOptions{Force: playwright.Bool(true)})
				time.Sleep(240 * time.Millisecond)
			}
		}
		if strings.Contains(act.Selector, `data-open-pilot-elrs`) {
			if vis, _ := page.Locator(`.slaprf-modal-backdrop`).First().IsVisible(); !vis {
				_ = loc.Click(playwright.LocatorClickOptions{Force: playwright.Bool(true)})
				time.Sleep(260 * time.Millisecond)
			}
		}
		if strings.Contains(act.Selector, `a[data-route=`) {
			if href, hErr := loc.GetAttribute("href"); hErr == nil && strings.HasPrefix(href, "#/") {
				if curHash, eErr := page.Evaluate(`() => window.location.hash`); eErr == nil {
					if hs, _ := curHash.(string); !strings.HasPrefix(hs, href) {
						_ = loc.Click(playwright.LocatorClickOptions{Force: playwright.Bool(true)})
						time.Sleep(250 * time.Millisecond)
					}
				}
			}
		}

	case "clickIfVisible":
		loc := resolveTutorialLocator(page, act.Selector)
		if err := loc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(1600),
		}); err == nil {
			_ = glideAndClickOS(mouse, loc, act.GlideMS, before, after)
		}

	case "dragBy":
		loc := resolveTutorialLocator(page, act.Selector)
		if err := loc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] dragBy wait %s: %v", act.Selector, err)
		}
		scrollLocatorIntoClearView(mouse, loc)
		box, err := loc.BoundingBox()
		if err != nil || box == nil {
			workerFatalf("[build-tutorials] dragBy BoundingBox %s: %v", act.Selector, err)
		}
		sx := box.X + box.Width*0.5
		sy := box.Y + box.Height*0.5
		mouse.glide(sx, sy, 480)
		if before > 0 {
			time.Sleep(before)
		} else {
			time.Sleep(160 * time.Millisecond)
		}
		mouse.down()
		time.Sleep(90 * time.Millisecond)
		dur := act.GlideMS
		if dur <= 0 {
			dur = 580
		}
		mouse.glide(sx+act.DX, sy+act.DY, dur)
		time.Sleep(140 * time.Millisecond)
		mouse.up()
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(260 * time.Millisecond)
		}

	case "dragTo":
		fromLoc := page.Locator(act.FromSelector).First()
		if err := fromLoc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] dragTo wait from %s: %v", act.FromSelector, err)
		}
		toLoc := page.Locator(act.Selector).First()
		if err := toLoc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] dragTo wait to %s: %v", act.Selector, err)
		}
		scrollLocatorIntoClearView(mouse, fromLoc)
		fromBox, err := fromLoc.BoundingBox()
		if err != nil || fromBox == nil {
			workerFatalf("[build-tutorials] dragTo fromBox %s: %v", act.FromSelector, err)
		}
		toBox, err := toLoc.BoundingBox()
		if err != nil || toBox == nil {
			workerFatalf("[build-tutorials] dragTo toBox %s: %v", act.Selector, err)
		}
		sx := fromBox.X + fromBox.Width*0.5 + act.FromDX
		sy := fromBox.Y + fromBox.Height*0.5 + act.FromDY
		ex := toBox.X + toBox.Width*0.5 + act.DX
		ey := toBox.Y + toBox.Height*0.5 + act.DY
		mouse.glide(sx, sy, 520)
		if before > 0 {
			time.Sleep(before)
		} else {
			time.Sleep(180 * time.Millisecond)
		}
		mouse.down()
		time.Sleep(100 * time.Millisecond)
		if act.FromSelector != act.Selector {
			mouse.glide(sx, sy-14, 150)
		}
		dur := act.GlideMS
		if dur <= 0 {
			dur = 760
		}
		mouse.glide(ex, ey, dur)
		time.Sleep(260 * time.Millisecond)
		mouse.up()
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(380 * time.Millisecond)
		}

	case "dropAndAlignRssiPeak":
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
			let bestX = vbW * 0.78;
			let bestY = vbH * 0.5;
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
				x: rect.left + (bestX / vbW) * rect.width,
				y: rect.top + Math.max(0.35, Math.min(0.65, bestY / vbH)) * rect.height
			};
		}`)
		if err != nil || rawPeak == nil {
			workerFatalf("[build-tutorials] dropAndAlignRssiPeak evaluate: %v", err)
		}
		pm, _ := rawPeak.(map[string]any)
		toFloat := func(v any) float64 {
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
		peakX := toFloat(pm["x"])
		peakY := toFloat(pm["y"])
		dropDX := act.DX
		if dropDX == 0 {
			dropDX = -34
		}
		mouse.glide(peakX+dropDX, peakY, 560)
		time.Sleep(180 * time.Millisecond)
		mouse.click()
		time.Sleep(460 * time.Millisecond)

		pinLoc := page.Locator(`svg[data-lap-ed-svg] g[data-crossing-pin] .lap-ed-pin-pill`).Last()
		if pBox, pErr := pinLoc.BoundingBox(); pErr == nil && pBox != nil {
			px := pBox.X + pBox.Width*0.5
			py := pBox.Y + pBox.Height*0.5
			mouse.glide(px, py, 260)
			time.Sleep(110 * time.Millisecond)
			mouse.down()
			time.Sleep(100 * time.Millisecond)
			dur := act.GlideMS
			if dur <= 0 {
				dur = 620
			}
			mouse.glide(peakX, py, dur)
			time.Sleep(160 * time.Millisecond)
			mouse.up()
		}
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(380 * time.Millisecond)
		}

	case "panCanvas":
		vpLoc := page.Locator(`[data-rc-viewport]`).First()
		if vpBox, err := vpLoc.BoundingBox(); err == nil && vpBox != nil {
			dx, dy := act.DX, act.DY
			if dx == 0 && dy == 0 && act.Selector != "" {
				tgtLoc := page.Locator(act.Selector).First()
				if tBox, tErr := tgtLoc.BoundingBox(); tErr == nil && tBox != nil {
					vpCx := vpBox.X + vpBox.Width*0.5
					vpCy := vpBox.Y + vpBox.Height*0.5
					tCx := tBox.X + tBox.Width*0.5
					tCy := tBox.Y + tBox.Height*0.5
					dx = vpCx - tCx
					dy = vpCy - tCy
				}
			}
			if math.Hypot(dx, dy) > 8 {
				sx := vpBox.X + vpBox.Width*0.5
				sy := vpBox.Y + vpBox.Height*0.5
				mouse.glide(sx, sy, 480)
				time.Sleep(120 * time.Millisecond)
				mouse.send(map[string]any{"op": "down", "button": 2})
				time.Sleep(80 * time.Millisecond)
				dur := act.GlideMS
				if dur <= 0 {
					dur = 680
				}
				mouse.glide(sx+dx, sy+dy, dur)
				time.Sleep(80 * time.Millisecond)
				mouse.send(map[string]any{"op": "up", "button": 2})
				if after > 0 {
					time.Sleep(after)
				} else {
					time.Sleep(240 * time.Millisecond)
				}
			}
		}

	case "openTemplates":
		modalOpt := page.Locator(`.slaprf-modal-backdrop button[data-modal-pick-tpl]`).First()
		if vis, _ := modalOpt.IsVisible(); !vis {
			openBtn := page.Locator(`button[data-dte-open-templates], button[data-rc-ui="open-templates"]`).First()
			if oVis, _ := openBtn.IsVisible(); !oVis {
				expandBtn := page.Locator(`button[data-rc-ui="toggle-controls-expand"]`).First()
				if err := glideAndClickOS(mouse, expandBtn, 900, 280*time.Millisecond, 350*time.Millisecond); err != nil {
					workerFatalf("[build-tutorials] openTemplates expand controls: %v", err)
				}
			}
			openBtn = page.Locator(`button[data-dte-open-templates], button[data-rc-ui="open-templates"]`).First()
			if err := glideAndClickOS(mouse, openBtn, 900, 300*time.Millisecond, 450*time.Millisecond); err != nil {
				workerFatalf("[build-tutorials] openTemplates click button: %v", err)
			}
		}

	case "wireDrop":
		portLoc := page.Locator(act.FromSelector).First()
		if err := portLoc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] wireDrop wait port %s: %v", act.FromSelector, err)
		}
		box, err := portLoc.BoundingBox()
		if err != nil || box == nil {
			workerFatalf("[build-tutorials] wireDrop BoundingBox %s: %v", act.FromSelector, err)
		}
		sx := box.X + box.Width*0.5
		sy := box.Y + box.Height*0.5
		dx := act.DX
		dy := act.DY
		if dx == 0 && dy == 0 {
			dx = 180
			dy = -165
		}
		ex := sx + dx
		ey := sy + dy

		mouse.glide(sx, sy, 920)
		time.Sleep(320 * time.Millisecond)
		mouse.down()
		time.Sleep(120 * time.Millisecond)
		mouse.glide(sx+32, sy, 200)
		mouse.glide(ex, ey, 1100)
		time.Sleep(380 * time.Millisecond)
		mouse.up()
		time.Sleep(450 * time.Millisecond)

		optSel := fmt.Sprintf(`[data-wire-drop-menu] button[data-wire-drop-opt=%q]:not([disabled])`, act.OptionID)
		optLoc := page.Locator(optSel).First()
		if err := glideAndClickOS(mouse, optLoc, 760, 300*time.Millisecond, 550*time.Millisecond); err != nil {
			workerFatalf("[build-tutorials] wireDrop option %s: %v", optSel, err)
		}

	case "startHeat":
		prepareShortHeatCountdowns(page)
		// Run countdown at 1x real-time so "Pilots, arm your quads", "In less than 5", and the start horn play uncut!
		setSimSpeed(page, 1.0)
		startBtn := page.Locator(`button[data-ctrl="start"]:not([disabled])`).First()
		if err := glideAndClickOS(mouse, startBtn, 920, 260*time.Millisecond, 250*time.Millisecond); err != nil {
			workerFatalf("[build-tutorials] startHeat: %v", err)
		}
		preemptBtn := page.Locator(`.slaprf-modal-backdrop button[data-preempt-ok]`).First()
		if err := preemptBtn.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(500),
		}); err == nil {
			_ = glideAndClickOS(mouse, preemptBtn, 680, 220*time.Millisecond, 260*time.Millisecond)
		}
		liveRadio := strings.TrimSpace(act.OptionID) == "expand_radio_live"
		if liveRadio {
			mouse.glide(84, 620, 220)
			_, _ = page.Evaluate(`() => {
				if (window.__slaprfRadioOverlay) {
					window.__slaprfRadioOverlay.setArmed(true);
					window.__slaprfRadioOverlay.expand();
				}
			}`)
		}
		waitUntilActiveHeatRunning(page, 15*time.Second)
		// Let the 0.95s start horn ring out cleanly (and hold GO! visibly on the expanded radio) before accelerating lap passes
		if liveRadio {
			time.Sleep(1350 * time.Millisecond)
		} else {
			time.Sleep(850 * time.Millisecond)
		}
		setSimSpeed(page, speedMult)
		waitMs := act.MinElapsedMS
		if waitMs <= 0 {
			waitMs = 2600
		}
		time.Sleep(time.Duration(waitMs) * time.Millisecond)
		// For Qualifying / Open Qualifier heats (ranked by Best 3 Consecutive Laps), ensure every active
		// pilot in the heat completes >= 3 laps before stopHeat is clicked so Standings always has 3-Lap times!
		qualDeadline := time.Now().Add(12 * time.Second)
		for time.Now().Before(qualDeadline) {
			done3, err := page.Evaluate(`async () => {
				const res = await fetch("/v1/state");
				const st = await res.json();
				const r = st?.raceState;
				if (!r || !Array.isArray(r.heats)) return true;
				const h = r.heats.find((x) => x.id === r.activeHeatId);
				if (!h || h.state !== "running") return true;
				const isQual = h.stageFormat === "qualifying" || h.stageFormat === "open_qualifier" || h.bracketLane === "qualifying";
				if (!isQual) return true;
				const activeSeats = (h.seats || []).filter((s) => s.pilotSlotIndex > 0 && s.status !== "dns" && s.status !== "dq");
				if (activeSeats.length === 0) return true;
				return activeSeats.every((s) => (s.lapsCompleted || 0) >= 3);
			}`)
			if err == nil {
				if ok, isB := done3.(bool); isB && ok {
					break
				}
			}
			time.Sleep(180 * time.Millisecond)
		}
		if liveRadio {
			time.Sleep(1100 * time.Millisecond)
			setSimSpeed(page, 1.0)
			time.Sleep(350 * time.Millisecond)
			_, _ = page.Evaluate(`async () => {
				if (window.__slaprfRadioAudioChain) {
					try { await window.__slaprfRadioAudioChain; } catch (_) {}
				}
			}`)
			_, _ = page.Evaluate(`async () => {
				if (window.__slaprfRadioOverlay) {
					window.__slaprfRadioOverlay.setArmed(false);
				}
				const res = await fetch("/v1/state");
				const st = await res.json();
				const r = st?.raceState;
				if (r && r.raceId && r.activeHeatId) {
					await fetch("/v1/race/sessions/" + encodeURIComponent(r.raceId) + "/heats/" + encodeURIComponent(r.activeHeatId) + ":stop", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: "{}"
					}).catch(() => {});
				}
			}`)
			time.Sleep(750 * time.Millisecond)
			waitUntilAnnouncerQuiet(page, 800, 10*time.Second)
		}

	case "startHeatUntilFinished":
		prepareShortHeatCountdowns(page)
		setSimSpeed(page, 1.0)
		nextReadyBtn := page.Locator(`button[data-load-next-ready="1"]`).First()
		if vis, _ := nextReadyBtn.IsVisible(); vis {
			_ = glideAndClickOS(mouse, nextReadyBtn, 620, 180*time.Millisecond, 260*time.Millisecond)
		}
		startBtn := page.Locator(`button[data-ctrl="start"]:not([disabled])`).First()
		if err := glideAndClickOS(mouse, startBtn, 920, 260*time.Millisecond, 250*time.Millisecond); err != nil {
			diag, _ := page.Evaluate(`async () => {
				const res = await fetch("/v1/state");
				const st = await res.json();
				const r = st.raceState || {};
				const tb = document.querySelector("[data-cockpit-transport-slot]")?.innerHTML || "";
				return JSON.stringify({
					activeHeatId: r.activeHeatId,
					nextReadyHeatId: r.nextReadyHeatId,
					isComplete: r.isComplete,
					connections: (r.connections || []).map((c) => ({from: c.fromRoundId, to: c.toRoundId, mode: c.mode, count: c.count, invalid: c.invalid})),
					heats: (r.heats || []).map((h) => ({id: h.id, state: h.state, seats: (h.seats || []).map((s) => s.pilotSlotIndex)})),
					transportHtml: tb.slice(0, 400)
				});
			}`)
			workerFatalf("[build-tutorials] startHeatUntilFinished: %v | diag=%v", err, diag)
		}
		preemptBtn := page.Locator(`.slaprf-modal-backdrop button[data-preempt-ok]`).First()
		if err := preemptBtn.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(500),
		}); err == nil {
			_ = glideAndClickOS(mouse, preemptBtn, 680, 220*time.Millisecond, 260*time.Millisecond)
		}
		waitUntilActiveHeatRunning(page, 15*time.Second)
		time.Sleep(850 * time.Millisecond)
		finalsSpeed := speedMult
		if finalsSpeed > 5.0 {
			finalsSpeed = 5.0
		}
		setSimSpeed(page, finalsSpeed)
		confirmLoc := page.Locator(`button[data-ctrl="confirm"]:not([disabled])`).First()
		if err := confirmLoc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(20000),
		}); err != nil {
			workerFatalf("[build-tutorials] startHeatUntilFinished wait confirm ready: %v", err)
		}
		setSimSpeed(page, speedMult)
		// Wait past the 1650ms post-airhorn delay so "Race complete, land safely" begins and finishes cleanly
		time.Sleep(2100 * time.Millisecond)
		waitUntilAnnouncerQuiet(page, 650, 9*time.Second)

	case "waitHeatFinished":
		confirmLoc := page.Locator(`button[data-ctrl="confirm"]:not([disabled])`).First()
		if err := confirmLoc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(14000),
		}); err != nil {
			workerFatalf("[build-tutorials] waitHeatFinished: %v", err)
		}
		time.Sleep(350 * time.Millisecond)

	case "stopHeat":
		stopLoc := page.Locator(`button[data-ctrl="stop"]:not([disabled])`).First()
		if err := glideAndClickOS(mouse, stopLoc, 860, 260*time.Millisecond, 2100*time.Millisecond); err != nil {
			workerFatalf("[build-tutorials] stopHeat: %v", err)
		}
		// Wait until "Race complete, land safely" finishes in the foreground
		waitUntilAnnouncerQuiet(page, 650, 8*time.Second)

	case "confirmHeat":
		targetHeatID := currentActiveHeatID(page)
		confirmPause := after
		if confirmPause < 550*time.Millisecond {
			confirmPause = 550 * time.Millisecond
		}
		confirmLoc := page.Locator(`button[data-ctrl="confirm"]:not([disabled])`).First()
		if err := glideAndClickOS(mouse, confirmLoc, 780, 260*time.Millisecond, confirmPause); err != nil {
			workerFatalf("[build-tutorials] confirmHeat: %v", err)
		}
		if !waitUntilHeatConfirmed(page, targetHeatID, 4*time.Second) {
			if vis, _ := confirmLoc.IsVisible(); vis {
				_ = confirmLoc.Click()
				waitUntilHeatConfirmed(page, targetHeatID, 3*time.Second)
			}
		}
		waitUntilAnnouncerQuiet(page, 650, 7*time.Second)

	case "finishAndConfirmHeat":
		// Wait until countdown finishes so either Finish Heat (stop) or Confirm Results (confirm) is ready
		readyDeadline := time.Now().Add(8 * time.Second)
		for time.Now().Before(readyDeadline) {
			cVis, _ := page.Locator(`button[data-ctrl="confirm"]:not([disabled])`).First().IsVisible()
			sVis, _ := page.Locator(`button[data-ctrl="stop"]:not([disabled])`).First().IsVisible()
			if cVis || sVis {
				break
			}
			time.Sleep(150 * time.Millisecond)
		}
		stopLoc := page.Locator(`button[data-ctrl="stop"]:not([disabled])`).First()
		if vis, _ := stopLoc.IsVisible(); vis {
			if err := glideAndClickOS(mouse, stopLoc, 860, 300*time.Millisecond, 480*time.Millisecond); err != nil {
				workerFatalf("[build-tutorials] finishAndConfirmHeat stop: %v", err)
			}
		}
		targetHeatID := currentActiveHeatID(page)
		confirmLoc := page.Locator(`button[data-ctrl="confirm"]:not([disabled])`).First()
		if err := glideAndClickOS(mouse, confirmLoc, 760, 300*time.Millisecond, 500*time.Millisecond); err != nil {
			workerFatalf("[build-tutorials] finishAndConfirmHeat confirm: %v", err)
		}
		if !waitUntilHeatConfirmed(page, targetHeatID, 4*time.Second) {
			// Fallback click if a focus transition swallowed the first confirm
			if vis, _ := confirmLoc.IsVisible(); vis {
				_ = confirmLoc.Click()
				waitUntilHeatConfirmed(page, targetHeatID, 3*time.Second)
			}
		}

	case "wait":
		if act.MS > 0 {
			time.Sleep(time.Duration(act.MS) * time.Millisecond)
		}

	case "waitVisible":
		timeoutMs := float64(act.MS)
		if timeoutMs <= 0 {
			timeoutMs = 45000
		}
		loc := resolveTutorialLocator(page, act.Selector)
		if err := loc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(timeoutMs),
		}); err != nil {
			etxDump, _ := page.Evaluate(`() => Array.from(document.querySelectorAll("[data-etx-target]")).map((e) => e.getAttribute("data-etx-target")).join(",")`, nil)
			workerFatalf("[build-tutorials] waitVisible %s (etxTargets=%v): %v", act.Selector, etxDump, err)
		}
		if after > 0 {
			time.Sleep(after)
		}

	case "scrollContainer":
		loc := resolveTutorialLocator(page, act.Selector)
		if err := loc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] scrollContainer wait %s: %v", act.Selector, err)
		}
		if mouse != nil {
			if box, bErr := loc.BoundingBox(); bErr == nil && box != nil {
				mouse.glide(box.X+box.Width*0.62+act.DX, box.Y+box.Height*0.48+act.DY, 620)
			}
		}
		if before > 0 {
			time.Sleep(before)
		} else {
			time.Sleep(450 * time.Millisecond)
		}
		durMs := act.GlideMS
		if durMs <= 0 {
			durMs = 2200
		}
		if _, err := loc.Evaluate(`async (el, dur) => {
			if (!el) return;
			const from = el.scrollTop || 0;
			const to = Math.max(0, (el.scrollHeight || 0) - (el.clientHeight || 0));
			if (Math.abs(to - from) < 2) return;
			await new Promise((resolve) => {
				const t0 = performance.now();
				const step = (now) => {
					const u = Math.max(0, Math.min(1, (now - t0) / dur));
					const ease = u * u * u * (10 - 15 * u + 6 * u * u);
					el.scrollTop = from + (to - from) * ease;
					if (u < 1) {
						requestAnimationFrame(step);
					} else {
						requestAnimationFrame(() => resolve());
					}
				};
				requestAnimationFrame(step);
			});
		}`, durMs); err != nil {
			workerFatalf("[build-tutorials] scrollContainer evaluate %s: %v", act.Selector, err)
		}
		if after > 0 {
			time.Sleep(after)
		}

	case "apiCall":
		if before > 0 {
			time.Sleep(before)
		}
		method := strings.ToUpper(strings.TrimSpace(act.Method))
		if method == "" {
			method = http.MethodPost
		}
		var bodyReader io.Reader
		if act.Body != nil {
			b, err := json.Marshal(act.Body)
			if err != nil {
				workerFatalf("[build-tutorials] apiCall marshal %s: %v", act.Path, err)
			}
			bodyReader = bytes.NewReader(b)
		}
		req, err := http.NewRequest(method, baseURL+act.Path, bodyReader)
		if err != nil {
			workerFatalf("[build-tutorials] apiCall request %s: %v", act.Path, err)
		}
		if act.Body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			workerFatalf("[build-tutorials] apiCall %s %s: %v", method, act.Path, err)
		}
		_, _ = io.Copy(io.Discard, resp.Body)
		_ = resp.Body.Close()
		if resp.StatusCode >= 400 {
			workerFatalf("[build-tutorials] apiCall %s %s returned HTTP %d", method, act.Path, resp.StatusCode)
		}
		if after > 0 {
			time.Sleep(after)
		}

	case "select":
		loc := resolveTutorialLocator(page, act.Selector)
		if err := loc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] select wait %s: %v", act.Selector, err)
		}
		scrollLocatorIntoClearView(mouse, loc)
		if box, err := resolveTopViewportBox(loc); err == nil && box != nil {
			tx := box.X + box.Width*0.5 + act.DX
			ty := box.Y + box.Height*0.5 + act.DY
			if strings.HasPrefix(act.OptionID, "lcd:") {
				var lx, ly float64
				if n, _ := fmt.Sscanf(strings.TrimPrefix(act.OptionID, "lcd:"), "%f,%f", &lx, &ly); n == 2 {
					tx = box.X + box.Width*(lx/480.0)
					ty = box.Y + box.Height*(ly/272.0)
				}
			}
			mouse.glide(tx, ty, act.GlideMS)
		}
		if before > 0 {
			time.Sleep(before)
		}
		if _, err := loc.SelectOption(playwright.SelectOptionValues{Values: &[]string{act.Value}}); err != nil {
			workerFatalf("[build-tutorials] select %s=%s: %v", act.Selector, act.Value, err)
		}
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(240 * time.Millisecond)
		}

	case "waitPracticeLaps":
		wantLaps, _ := strconv.Atoi(strings.TrimSpace(act.Value))
		if wantLaps <= 0 {
			wantLaps = 4
		}
		deadline := time.Now().Add(45 * time.Second)
		for time.Now().Before(deadline) {
			raw, err := page.Evaluate(`async () => {
				const res = await fetch("/v1/state");
				const st = await res.json();
				const ps = st?.practiceState;
				const sess = (ps?.sessions || []).find((s) => s.sessionId === ps.activeSessionId) || (ps?.sessions || [])[0];
				const laps = sess?.laps || st?.laps || [];
				return laps.filter((l) => !l.invalidated).length;
			}`)
			if err == nil {
				switch n := raw.(type) {
				case float64:
					if int(n) >= wantLaps {
						goto doneWaitPracticeLaps
					}
				case int:
					if n >= wantLaps {
						goto doneWaitPracticeLaps
					}
				}
			}
			time.Sleep(200 * time.Millisecond)
		}
	doneWaitPracticeLaps:
		if after > 0 {
			time.Sleep(after)
		}

	case "dropPracticeSectorCrossing":
		targetLapNum, _ := strconv.Atoi(strings.TrimSpace(act.Value))
		if targetLapNum <= 0 {
			targetLapNum = 2
		}
		_, err := page.Evaluate(`async (lapNum) => {
			const res = await fetch("/v1/state");
			const st = await res.json();
			const ps = st?.practiceState;
			const sess = (ps?.sessions || []).find((s) => s.sessionId === ps.selectedSessionId || s.sessionId === ps.activeSessionId) || (ps?.sessions || [])[0];
			if (!sess) return false;
			const pLaps = (sess.laps || [])
				.filter((l) => l.slotIndex === 1 && !l.invalidated)
				.sort((a, b) => a.completedAtUs - b.completedAtUs);
			const lap = pLaps.find((l) => l.lapNumber === lapNum) || pLaps[Math.min(lapNum - 1, pLaps.length - 1)];
			if (!lap) return false;
			const startUs = Math.max(0, Math.round(lap.completedAtUs - lap.lapTimeSec * 1e6));
			const endUs = lap.completedAtUs;
			const gates = sess.trackSnapshot && sess.trackSnapshot.length > 0 ? sess.trackSnapshot : (st.gates || []);
			const sfGate = gates.find((g) => g.role === "START_FINISH") || gates[0];
			const sfGateId = sfGate ? sfGate.gateId : 0;
			const cand = (sess.crossings || []).find((c) =>
				c.slotIndex === lap.slotIndex &&
				c.gateId !== sfGateId &&
				c.timestampUs > startUs + 150000 &&
				c.timestampUs < endUs - 150000
			);
			if (!cand) return false;
			const delRes = await fetch("/v1/practice/sessions/" + encodeURIComponent(sess.sessionId) + "/crossings/" + cand.eventId, {
				method: "DELETE"
			});
			return delRes.ok;
		}`, targetLapNum)
		if err != nil {
			workerFatalf("[build-tutorials] dropPracticeSectorCrossing: %v", err)
		}
		time.Sleep(240 * time.Millisecond)
		if after > 0 {
			time.Sleep(after)
		}

	case "nudgePracticeCrossing":
		canvasLoc := resolveTutorialLocator(page, ".lap-editor-modal [data-slot=\"chart\"] canvas")
		if err := canvasLoc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] nudgePracticeCrossing canvas wait: %v", err)
		}
		time.Sleep(180 * time.Millisecond)
		box, err := canvasLoc.BoundingBox()
		if err != nil || box == nil {
			workerFatalf("[build-tutorials] nudgePracticeCrossing BoundingBox: %v", err)
		}
		xsRaw, _ := canvasLoc.GetAttribute("data-crossing-xs")
		var xs []float64
		for _, part := range strings.Split(xsRaw, ",") {
			if v, pErr := strconv.ParseFloat(strings.TrimSpace(part), 64); pErr == nil && v > 12 {
				xs = append(xs, v)
			}
		}
		lineX := box.Width * 0.52
		if len(xs) >= 3 {
			lineX = xs[len(xs)/2]
		} else if len(xs) > 0 {
			lineX = xs[len(xs)-1]
		}
		sx := box.X + lineX
		sy := box.Y + box.Height*0.48
		dx := act.DX
		if dx == 0 {
			dx = -28
		}
		mouse.glide(sx, sy, 480)
		time.Sleep(180 * time.Millisecond)
		mouse.down()
		time.Sleep(90 * time.Millisecond)
		mouse.glide(sx+dx, sy, 460)
		time.Sleep(280 * time.Millisecond)
		mouse.glide(sx, sy, 440)
		time.Sleep(120 * time.Millisecond)
		mouse.up()
		time.Sleep(240 * time.Millisecond)
		if after > 0 {
			time.Sleep(after)
		}

	case "waitMLTrainingDone":
		wantTrained, _ := strconv.Atoi(strings.TrimSpace(act.Value))
		deadline := time.Now().Add(45 * time.Second)
		seenRunning := false
		for time.Now().Before(deadline) {
			raw, err := page.Evaluate(`async () => {
				const res = await fetch("/v1/ml");
				const st = await res.json();
				const models = st?.models || [];
				const trainedCount = models.filter((m) => m.builtIn || (m.epochsTrained || 0) > 0).length;
				return {
					running: Boolean(st?.training?.running),
					completedId: st?.training?.completedModelId || "",
					trainedCount
				};
			}`)
			if err == nil {
				if m, ok := raw.(map[string]any); ok {
					running, _ := m["running"].(bool)
					compID, _ := m["completedId"].(string)
					var tCount int
					switch n := m["trainedCount"].(type) {
					case int:
						tCount = n
					case float64:
						tCount = int(n)
					}
					if running {
						seenRunning = true
					} else if wantTrained > 0 {
						if tCount >= wantTrained {
							break
						}
					} else if seenRunning || compID != "" {
						break
					}
				}
			}
			time.Sleep(180 * time.Millisecond)
		}
		time.Sleep(320 * time.Millisecond)
		if after > 0 {
			time.Sleep(after)
		}

	case "zoomNode":
		loc := resolveTutorialLocator(page, act.Selector)
		if err := loc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] zoomNode wait %s: %v", act.Selector, err)
		}
		if before > 0 {
			time.Sleep(before)
		}
		if box, err := loc.BoundingBox(); err == nil && box != nil {
			glideDur := act.GlideMS
			if glideDur <= 0 {
				glideDur = 460
			}
			mouse.glide(box.X+box.Width*0.5, box.Y+math.Min(box.Height*0.38, 120), glideDur)
			time.Sleep(80 * time.Millisecond)
		}
		animMs := 620
		_, _ = loc.Evaluate(`(el, opts) => {
			if (!el) return;
			el.dispatchEvent(new CustomEvent("slaprf:focus-graph-target", {
				bubbles: true,
				detail: { element: el, zoom: opts.zoom || 0, durationMs: opts.durationMs || 620 }
			}));
		}`, map[string]any{"zoom": act.Zoom, "durationMs": animMs})
		// Smoothly track the node as the camera pans & zooms over animMs
		steps := 10
		stepSleep := time.Duration(animMs/steps) * time.Millisecond
		for s := 0; s < steps; s++ {
			time.Sleep(stepSleep)
			if box, err := loc.BoundingBox(); err == nil && box != nil {
				mouse.glide(box.X+box.Width*0.5, box.Y+math.Min(box.Height*0.38, 140), int(stepSleep/time.Millisecond))
			}
		}
		time.Sleep(110 * time.Millisecond)
		if after > 0 {
			time.Sleep(after)
		}

	case "scrollIntoView":
		loc := resolveTutorialLocator(page, act.Selector)
		if err := loc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] scrollIntoView wait %s: %v", act.Selector, err)
		}
		if before > 0 {
			time.Sleep(before)
		}
		_, _ = loc.Evaluate(`(el) => {
			const block = el.hasAttribute("data-section-anchor") ? "start" : "center";
			el.scrollIntoView({ behavior: "smooth", block });
		}`, nil)
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(650 * time.Millisecond)
		}

	case "setMobileOrientation":
		if before > 0 {
			time.Sleep(before)
		}
		orient := strings.ToLower(strings.TrimSpace(act.Value))
		if orient != "landscape" {
			orient = "portrait"
		}
		if _, err := page.Evaluate(`(o) => {
			if (window.__slaprfRadioOverlay && typeof window.__slaprfRadioOverlay.setOrientation === "function") {
				window.__slaprfRadioOverlay.setOrientation(o);
			}
		}`, orient); err != nil {
			workerFatalf("[build-tutorials] setMobileOrientation: %v", err)
		}
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(480 * time.Millisecond)
		}

	case "setMobileZoom":
		if before > 0 {
			time.Sleep(before)
		}
		zoom := strings.ToLower(strings.TrimSpace(act.Value))
		if zoom != "top" {
			zoom = "full"
		}
		if _, err := page.Evaluate(`(z) => {
			if (window.__slaprfRadioOverlay && typeof window.__slaprfRadioOverlay.setZoom === "function") {
				window.__slaprfRadioOverlay.setZoom(z);
			}
		}`, zoom); err != nil {
			workerFatalf("[build-tutorials] setMobileZoom: %v", err)
		}
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(460 * time.Millisecond)
		}

	case "mobileType":
		if before > 0 {
			time.Sleep(before)
		}
		framePrefix := "flySim:"
		if strings.HasPrefix(act.Selector, "linkFlyA:") {
			framePrefix = "linkFlyA:"
		} else if strings.HasPrefix(act.Selector, "linkFlyB:") {
			framePrefix = "linkFlyB:"
		}
		if strings.TrimSpace(act.Selector) != "" {
			inLoc := resolveTutorialLocator(page, act.Selector)
			if err := inLoc.WaitFor(playwright.LocatorWaitForOptions{
				State:   playwright.WaitForSelectorStateVisible,
				Timeout: playwright.Float(8000),
			}); err != nil {
				workerFatalf("[build-tutorials] mobileType input wait %s: %v", act.Selector, err)
			}
			_ = glideAndClickOS(mouse, inLoc, 420, 40*time.Millisecond, 260*time.Millisecond)
		}
		vkChassis := resolveTutorialLocator(page, framePrefix+`[data-testid="fly-vk-chassis"]`)
		if err := vkChassis.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateVisible,
			Timeout: playwright.Float(6000),
		}); err != nil {
			workerFatalf("[build-tutorials] mobileType virtual keyboard did not open: %v", err)
		}
		tapGlide := act.TypeDelayMS
		if tapGlide <= 0 {
			tapGlide = 145
		}
		for _, r := range act.Value {
			ch := string(r)
			if ch == " " {
				spLoc := resolveTutorialLocator(page, framePrefix+`[data-testid="fly-vk-space"]`)
				if err := glideAndClickOS(mouse, spLoc, tapGlide, 35*time.Millisecond, 45*time.Millisecond); err != nil {
					workerFatalf("[build-tutorials] mobileType space: %v", err)
				}
				continue
			}
			isUpper := r >= 'A' && r <= 'Z'
			isLower := r >= 'a' && r <= 'z'
			if isUpper || isLower {
				// Ensure we are on alpha layer
				lowerCh := strings.ToLower(ch)
				alphaLoc := resolveTutorialLocator(page, fmt.Sprintf(`%s[data-testid="fly-vk-key-%s"]`, framePrefix, lowerCh))
				if vis, _ := alphaLoc.IsVisible(); !vis {
					layerLoc := resolveTutorialLocator(page, framePrefix+`[data-testid="fly-vk-layer"]`)
					_ = glideAndClickOS(mouse, layerLoc, 150, 30*time.Millisecond, 70*time.Millisecond)
				}
				exactLoc := resolveTutorialLocator(page, fmt.Sprintf(`%sbutton[data-vk-char=%q]`, framePrefix, ch))
				if vis, _ := exactLoc.IsVisible(); !vis {
					shLoc := resolveTutorialLocator(page, framePrefix+`[data-testid="fly-vk-shift"]`)
					_ = glideAndClickOS(mouse, shLoc, 150, 30*time.Millisecond, 65*time.Millisecond)
				}
				if err := glideAndClickOS(mouse, alphaLoc, tapGlide, 30*time.Millisecond, 45*time.Millisecond); err != nil {
					workerFatalf("[build-tutorials] mobileType key %s: %v", ch, err)
				}
				continue
			}
			// Digit or symbol
			symLoc := resolveTutorialLocator(page, fmt.Sprintf(`%sbutton[data-vk-char=%q]`, framePrefix, ch))
			if vis, _ := symLoc.IsVisible(); !vis {
				layerLoc := resolveTutorialLocator(page, framePrefix+`[data-testid="fly-vk-layer"]`)
				_ = glideAndClickOS(mouse, layerLoc, 150, 30*time.Millisecond, 70*time.Millisecond)
			}
			if err := glideAndClickOS(mouse, symLoc, tapGlide, 30*time.Millisecond, 45*time.Millisecond); err != nil {
				workerFatalf("[build-tutorials] mobileType symbol %s: %v", ch, err)
			}
		}
		if act.Confirm {
			entLoc := resolveTutorialLocator(page, framePrefix+`[data-testid="fly-vk-enter"]`)
			_ = glideAndClickOS(mouse, entLoc, 240, 60*time.Millisecond, 260*time.Millisecond)
		} else if act.OptionID == "dismiss" {
			disLoc := resolveTutorialLocator(page, framePrefix+`[data-testid="fly-vk-dismiss"]`)
			_ = glideAndClickOS(mouse, disLoc, 240, 60*time.Millisecond, 240*time.Millisecond)
		}
		if strings.TrimSpace(act.Selector) != "" {
			inLoc := resolveTutorialLocator(page, act.Selector)
			if gotVal, vErr := inLoc.InputValue(); vErr == nil {
				log.Printf("[build-tutorials] mobileType %s -> inputValue=%q (want=%q)", act.Selector, gotVal, act.Value)
			}
		}
		if after > 0 {
			time.Sleep(after)
		}

	case "expandRadio":
		if before > 0 {
			time.Sleep(before)
		}
		isExp, _ := page.Evaluate(`() => Boolean(window.__slaprfRadioOverlay && window.__slaprfRadioOverlay.isExpanded())`)
		if expBool, _ := isExp.(bool); !expBool {
			if strings.TrimSpace(act.OptionID) == "park_cursor" {
				mouse.glide(84, 620, 220)
			}
			if _, err := page.Evaluate(`() => { if (window.__slaprfRadioOverlay) window.__slaprfRadioOverlay.expand(); }`); err != nil {
				workerFatalf("[build-tutorials] expandRadio: %v", err)
			}
			waitAfter := after
			if waitAfter < 580*time.Millisecond {
				waitAfter = 580 * time.Millisecond
			}
			time.Sleep(waitAfter)
		} else if after > 0 {
			time.Sleep(after)
		}

	case "dockRadio", "collapseRadio":
		if before > 0 {
			time.Sleep(before)
		}
		isExp, _ := page.Evaluate(`() => Boolean(window.__slaprfRadioOverlay && window.__slaprfRadioOverlay.isExpanded())`)
		if expBool, _ := isExp.(bool); expBool {
			if _, err := page.Evaluate(`() => { if (window.__slaprfRadioOverlay) window.__slaprfRadioOverlay.dock(); }`); err != nil {
				workerFatalf("[build-tutorials] dockRadio: %v", err)
			}
			waitAfter := after
			if waitAfter < 540*time.Millisecond {
				waitAfter = 540 * time.Millisecond
			}
			time.Sleep(waitAfter)
		} else if after > 0 {
			time.Sleep(after)
		}

	case "setRadioCorner":
		if before > 0 {
			time.Sleep(before)
		}
		_, _ = page.Evaluate(`(c) => { if (window.__slaprfRadioOverlay) window.__slaprfRadioOverlay.setCorner(c); }`, strings.TrimSpace(act.Value))
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(380 * time.Millisecond)
		}

	case "setRadioArmed":
		if before > 0 {
			time.Sleep(before)
		}
		armOn := strings.EqualFold(strings.TrimSpace(act.Value), "true") || strings.TrimSpace(act.Value) == "1"
		if armOn {
			mouse.glide(84, 620, 200)
		}
		_, _ = page.Evaluate(`(a) => { if (window.__slaprfRadioOverlay) window.__slaprfRadioOverlay.setArmed(Boolean(a)); }`, armOn)
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(360 * time.Millisecond)
		}

	case "waitRadioLaps":
		if before > 0 {
			time.Sleep(before)
		}
		optRef := strings.TrimSpace(act.OptionID)
		if optRef == "" {
			optRef = "7"
		}
		wantLaps := act.MS
		if wantLaps <= 0 {
			wantLaps = 3
		}
		deadline := time.Now().Add(35 * time.Second)
		for time.Now().Before(deadline) {
			gotRaw, _ := page.Evaluate(`async (ref) => {
				const r = await fetch("/v1/state");
				const st = await r.json();
				let slot = Number(ref) || 0;
				if (slot <= 0 && Array.isArray(st.pilots)) {
					const hit = st.pilots.find((p) => String(p.callsign || "").toLowerCase() === String(ref).toLowerCase());
					if (hit) slot = Number(hit.slotIndex) || 0;
				}
				const ps = st.practiceState || st.practice || {};
				const sid = ps.activeSessionId || ps.selectedSessionId || "";
				const sess = (ps.sessions || []).find((s) => s.sessionId === sid) || (ps.sessions || [])[0];
				const laps = slot > 0 ? ((sess && sess.laps) || []).filter((l) => l.slotIndex === slot && !l.invalidated).length : 0;
				return { laps, spoken: Number(window.__slaprfSpokenLapCount || 0) };
			}`, optRef)
			if m, ok := gotRaw.(map[string]any); ok {
				laps := 0
				switch v := m["laps"].(type) {
				case float64:
					laps = int(v)
				case int:
					laps = v
				}
				if laps >= wantLaps {
					break
				}
			}
			time.Sleep(90 * time.Millisecond)
		}
		// Immediately restore 1x simulation speed so an extra lap does not cross while the last lap finishes speaking.
		setSimSpeed(page, 1)
		time.Sleep(320 * time.Millisecond)
		spokenDeadline := time.Now().Add(12 * time.Second)
		for time.Now().Before(spokenDeadline) {
			spRaw, _ := page.Evaluate(`() => Number(window.__slaprfSpokenLapCount || 0)`)
			spoken := 0
			switch v := spRaw.(type) {
			case float64:
				spoken = int(v)
			case int:
				spoken = v
			}
			if spoken >= wantLaps {
				break
			}
			time.Sleep(90 * time.Millisecond)
		}
		_, _ = page.Evaluate(`async () => {
			if (window.__slaprfRadioAudioChain) {
				try { await window.__slaprfRadioAudioChain; } catch (_) {}
			}
		}`)
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(340 * time.Millisecond)
		}

	case "showLinkCallout", "openLinkSimulator":
		if before > 0 {
			time.Sleep(before)
		}
		displayURL := strings.TrimSpace(act.URL)
		if displayURL == "" {
			displayURL = "https://slaprf.link"
		}
		subtitle := strings.TrimSpace(act.Value)
		if subtitle == "" {
			subtitle = "Try the interactive simulator in your browser · No radio install required"
		}
		startCenteredOnBlack := (act.Type == "showLinkCallout")
		if startCenteredOnBlack {
			mouse.glide(56, 730, 220)
		}
		if _, err := page.Evaluate(`(cfg) => {
			if (window.__slaprfRadioOverlay) {
				try { window.__slaprfRadioOverlay.dock(); } catch (_) {}
			}
			const pipRoot = document.getElementById("slaprf-tx16s-pip-root");
			if (pipRoot) {
				pipRoot.style.transition = "opacity 240ms ease-out";
				pipRoot.style.opacity = "0";
				pipRoot.style.pointerEvents = "none";
			}
			const existing = document.getElementById("slaprf-link-sim-overlay");
			if (existing) existing.remove();

			const host = document.createElement("div");
			host.id = "slaprf-link-sim-overlay";
			host.style.cssText = [
				"position:fixed",
				"inset:0",
				"z-index:99998",
				"background:#05070c",
				"opacity:0",
				"transition:opacity 320ms ease-out",
				"pointer-events:auto"
			].join(";");

			const frame = document.createElement("iframe");
			frame.id = "slaprf-link-sim-frame";
			frame.allow = "autoplay";
			frame.style.cssText = [
				"width:100%",
				"height:100%",
				"border:0",
				"display:block",
				"background:#0b0e14",
				cfg.centered ? "opacity:0" : "opacity:1",
				cfg.centered ? "pointer-events:none" : "pointer-events:auto",
				"will-change:opacity",
				"transition:opacity 580ms ease-out"
			].join(";");
			host.appendChild(frame);

			const badge = document.createElement("div");
			badge.id = "slaprf-link-url-callout";
			badge.style.cssText = [
				"position:fixed",
				"right:26px",
				"bottom:22px",
				"z-index:99999",
				"display:flex",
				"flex-direction:column",
				"gap:6px",
				"padding:16px 26px",
				"border-radius:16px",
				"background:rgba(13, 18, 28, 0.96)",
				"border:1.5px solid rgba(56, 189, 248, 0.72)",
				"box-shadow:0 24px 64px rgba(0, 0, 0, 0.74), 0 0 0 1px rgba(56, 189, 248, 0.18)",
				"font-family:Inter, -apple-system, BlinkMacSystemFont, sans-serif",
				"transform-origin:center center",
				"will-change:transform",
				"pointer-events:none"
			].join(";");

			const topRow = document.createElement("div");
			topRow.style.cssText = "display:flex;align-items:center;gap:11px;";
			const dot = document.createElement("span");
			dot.style.cssText = "width:11px;height:11px;border-radius:999px;background:#22c55e;box-shadow:0 0 0 4px rgba(34, 197, 94, 0.24);flex:none;";
			const urlSpan = document.createElement("span");
			urlSpan.textContent = cfg.displayURL;
			urlSpan.style.cssText = "font-family:'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;font-size:22px;font-weight:700;letter-spacing:0.01em;color:#f8fafc;";
			topRow.appendChild(dot);
			topRow.appendChild(urlSpan);

			const subSpan = document.createElement("div");
			subSpan.textContent = cfg.subtitle;
			subSpan.style.cssText = "font-size:13.5px;font-weight:500;color:#cbd5e1;padding-left:22px;";

			badge.appendChild(topRow);
			badge.appendChild(subSpan);
			host.appendChild(badge);
			document.body.appendChild(host);
			try {
				if (frame.contentWindow && frame.contentWindow.sessionStorage) {
					frame.contentWindow.sessionStorage.setItem("slaprf_etx_sd:/LOGS/slaprf_last.txt", "pp");
					frame.contentWindow.sessionStorage.setItem("slaprf_etx_sd_B:/LOGS/slaprf_last.txt", "pp");
				}
			} catch (_) {}
			frame.src = cfg.simQuery ? ("/link/?" + cfg.simQuery.replace(/^\?+/, "")) : "/link/?aPhrase=morbidfpv&aForm=tx16s_color&aFresh=0";

			if (cfg.centered) {
				const rect = badge.getBoundingClientRect();
				const cx = rect.left + rect.width * 0.5;
				const cy = rect.top + rect.height * 0.5;
				const dx = window.innerWidth * 0.5 - cx;
				const dy = window.innerHeight * 0.5 - cy;
				badge.style.transform = "translate3d(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px,0) scale(1.62)";
			}
			requestAnimationFrame(() => {
				badge.style.transition = "transform 720ms cubic-bezier(0.22, 1, 0.36, 1)";
				requestAnimationFrame(() => {
					host.style.opacity = "1";
				});
			});
		}`, map[string]any{
			"displayURL": displayURL,
			"subtitle":   subtitle,
			"centered":   startCenteredOnBlack,
			"simQuery":   strings.TrimSpace(act.OptionID),
		}); err != nil {
			workerFatalf("[build-tutorials] %s: %v", act.Type, err)
		}
		cardLoc := page.FrameLocator("#slaprf-link-sim-frame").Locator(`[data-handset-card="A"]`).First()
		if err := cardLoc.WaitFor(playwright.LocatorWaitForOptions{
			State:   playwright.WaitForSelectorStateAttached,
			Timeout: playwright.Float(10000),
		}); err != nil {
			workerFatalf("[build-tutorials] %s wait handset: %v", act.Type, err)
		}
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(700 * time.Millisecond)
		}

	case "revealLinkSimulator":
		if before > 0 {
			time.Sleep(before)
		}
		if _, err := page.Evaluate(`() => {
			const frame = document.getElementById("slaprf-link-sim-frame");
			const badge = document.getElementById("slaprf-link-url-callout");
			requestAnimationFrame(() => {
				if (frame) {
					frame.style.opacity = "1";
					frame.style.pointerEvents = "auto";
				}
				if (badge) {
					badge.style.transform = "translate3d(0px, 0px, 0) scale(1)";
				}
			});
		}`); err != nil {
			workerFatalf("[build-tutorials] revealLinkSimulator: %v", err)
		}
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(820 * time.Millisecond)
		}

	case "switchRadio":
		if before > 0 {
			time.Sleep(before)
		}
		patch := map[string]any{}
		if strings.TrimSpace(act.Value) != "" {
			patch["script"] = strings.TrimSpace(act.Value)
		}
		if strings.TrimSpace(act.OptionID) != "" {
			patch["uidHex"] = strings.TrimSpace(act.OptionID)
		}
		if strings.TrimSpace(act.Selector) != "" {
			patch["label"] = strings.TrimSpace(act.Selector)
		}
		if _, err := page.Evaluate(`async (p) => { if (window.__slaprfRadioOverlay) await window.__slaprfRadioOverlay.configure(p); }`, patch); err != nil {
			workerFatalf("[build-tutorials] switchRadio: %v", err)
		}
		if after > 0 {
			time.Sleep(after)
		} else {
			time.Sleep(420 * time.Millisecond)
		}

	case "radioType":
		if before > 0 {
			time.Sleep(before)
		}
		tapGlide := act.TypeDelayMS
		if tapGlide <= 0 {
			tapGlide = 210
		}
		if act.OptionID == "clear" {
			for k := 0; k < 16; k++ {
				bkLoc := page.Locator(`[data-etx-hit="A"][data-etx-target="KB_BKSP"]`).First()
				if vis, _ := bkLoc.IsVisible(); vis {
					_ = glideAndClickOS(mouse, bkLoc, 140, 35*time.Millisecond, 35*time.Millisecond)
				}
			}
		}
		for _, r := range act.Value {
			ch := string(r)
			if ch == " " {
				spLoc := page.Locator(`[data-etx-hit="A"][data-etx-target="KB_SPACE"]`).First()
				if err := glideAndClickOS(mouse, spLoc, tapGlide, 55*time.Millisecond, 65*time.Millisecond); err != nil {
					workerFatalf("[build-tutorials] radioType space: %v", err)
				}
				continue
			}
			keySel := fmt.Sprintf(`[data-etx-hit="A"][data-etx-target=%q]`, "KEY_"+ch)
			keyLoc := page.Locator(keySel).First()
			isAlpha := (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z')
			for tries := 0; tries < 3; tries++ {
				if vis, _ := keyLoc.IsVisible(); vis {
					break
				}
				modTarget := "KB_CAPS"
				if !isAlpha {
					modTarget = "KB_SYM"
				} else if tries == 1 {
					// If we were on layer 3 (1#) and need lowercase ('a'..'z'), KB_CAPS went 3->2; next KB_CAPS goes 2->1.
					modTarget = "KB_CAPS"
				}
				modLoc := page.Locator(fmt.Sprintf(`[data-etx-hit="A"][data-etx-target=%q]`, modTarget)).First()
				if vis, _ := modLoc.IsVisible(); !vis && modTarget == "KB_SYM" {
					modLoc = page.Locator(`[data-etx-hit="A"][data-etx-target="KB_CAPS"]`).First()
				}
				if err := glideAndClickOS(mouse, modLoc, 190, 55*time.Millisecond, 80*time.Millisecond); err != nil {
					workerFatalf("[build-tutorials] radioType cycle %s for %q: %v", modTarget, ch, err)
				}
			}
			if err := glideAndClickOS(mouse, keyLoc, tapGlide, 55*time.Millisecond, 65*time.Millisecond); err != nil {
				workerFatalf("[build-tutorials] radioType key %q: %v", ch, err)
			}
		}
		if act.Confirm {
			subLoc := page.Locator(`[data-etx-hit="A"][data-etx-target="KB_SUBMIT"]`).First()
			submitPause := after
			if submitPause < 380*time.Millisecond {
				submitPause = 380 * time.Millisecond
			}
			if err := glideAndClickOS(mouse, subLoc, 380, 90*time.Millisecond, submitPause); err != nil {
				workerFatalf("[build-tutorials] radioType KB_SUBMIT: %v", err)
			}
		} else if after > 0 {
			time.Sleep(after)
		}

	default:
		workerFatalf("[build-tutorials] unknown action type %q", act.Type)
	}
}

// buildDuckingVolumeExpr lowers the in-app Announcer track to 0.16 (-16 dB) whenever the
// narrator is speaking (with an 80ms ramp-down and 240ms ramp-up) and restores it to 0.96
// right in the foreground as soon as the narrator finishes speaking.
func buildDuckingVolumeExpr(clips []beatClip) string {
	const fgGain = 0.96
	const bgGain = 0.16
	const attackSec = 0.08
	const releaseSec = 0.24

	var terms []string
	for _, c := range clips {
		if c.durSec <= 0 {
			continue
		}
		s := float64(c.offsetMs) / 1000.0
		e := s + c.durSec
		a0 := math.Max(0, s-attackSec)
		r1 := e + releaseSec
		// Smooth trapezoid window in [0, 1] for this narrator clip
		term := fmt.Sprintf(
			"if(between(t,%.3f,%.3f),(t-%.3f)/%.3f,if(between(t,%.3f,%.3f),1,if(between(t,%.3f,%.3f),1-(t-%.3f)/%.3f,0)))",
			a0, s, a0, math.Max(0.01, s-a0),
			s, e,
			e, r1, e, releaseSec,
		)
		terms = append(terms, term)
	}
	if len(terms) == 0 {
		return fmt.Sprintf("volume=%.2f", fgGain)
	}
	sumExpr := strings.Join(terms, "+")
	return fmt.Sprintf("volume='%.2f-(%.2f)*min(1,%s)':eval=frame", fgGain, fgGain-bgGain, sumExpr)
}

func muxNarratedMP4(
	rawVideoMKV string,
	appAudioWAV string,
	videoZeroAfterAppStart time.Duration,
	clips []beatClip,
	timelineSegs []tutorialspec.TimelineSegment,
	editedDurSec float64,
	finalMP4 string,
) {
	rawDurSec := probeDurationSec(rawVideoMKV)
	if editedDurSec <= 0 {
		editedDurSec = rawDurSec
	}
	hasSpeedrun := false
	for _, seg := range timelineSegs {
		if seg.IsSpeedrun {
			hasSpeedrun = true
			break
		}
	}

	args := []string{"-y", "-i", rawVideoMKV}
	hasAppAudio := appAudioWAV != ""
	clipBaseIdx := 1
	if hasAppAudio {
		args = append(args, "-i", appAudioWAV)
		clipBaseIdx = 2
	}
	for _, c := range clips {
		args = append(args, "-i", c.wavPath)
	}

	var filterParts []string
	var mixInputs []string
	for i, c := range clips {
		inIdx := clipBaseIdx + i
		lbl := fmt.Sprintf("a%d", i)
		filterParts = append(filterParts, fmt.Sprintf("[%d:a]adelay=%d|%d[%s]", inIdx, c.offsetMs, c.offsetMs, lbl))
		mixInputs = append(mixInputs, fmt.Sprintf("[%s]", lbl))
	}
	if hasAppAudio {
		if len(clips) > 0 {
			filterParts = append(
				filterParts,
				fmt.Sprintf(
					"%samix=inputs=%d:normalize=0:dropout_transition=0,apad=whole_dur=%.3f[narr_main]",
					strings.Join(mixInputs, ""),
					len(clips),
					editedDurSec,
				),
			)
		}
		duckFilter := buildDuckingVolumeExpr(clips)
		trimMs := videoZeroAfterAppStart.Milliseconds()
		if !hasSpeedrun {
			if trimMs >= 0 {
				filterParts = append(
					filterParts,
					fmt.Sprintf("[1:a]atrim=start=%.3f,asetpts=PTS-STARTPTS,%s,apad=whole_dur=%.3f[app_duck]", float64(trimMs)/1000.0, duckFilter, editedDurSec),
				)
			} else {
				delayMs := -trimMs
				filterParts = append(
					filterParts,
					fmt.Sprintf("[1:a]adelay=%d|%d,%s,apad=whole_dur=%.3f[app_duck]", delayMs, delayMs, duckFilter, editedDurSec),
				)
			}
		} else {
			if trimMs >= 0 {
				filterParts = append(
					filterParts,
					fmt.Sprintf("[1:a]atrim=start=%.4f,asetpts=PTS-STARTPTS,apad=whole_dur=%.4f[app_raw]", float64(trimMs)/1000.0, rawDurSec+1.0),
				)
			} else {
				delayMs := -trimMs
				filterParts = append(
					filterParts,
					fmt.Sprintf("[1:a]adelay=%d|%d,apad=whole_dur=%.4f[app_raw]", delayMs, delayMs, rawDurSec+1.0),
				)
			}
			normalCount := 0
			for _, seg := range timelineSegs {
				if !seg.IsSpeedrun {
					normalCount++
				}
			}
			if normalCount == 0 {
				filterParts = append(
					filterParts,
					fmt.Sprintf("aevalsrc=0:d=%.4f:s=48000:c=stereo[app_duck]", editedDurSec),
				)
			} else {
				if normalCount == 1 {
					filterParts = append(filterParts, "[app_raw]anull[ar0]")
				} else {
					var arOuts strings.Builder
					for k := 0; k < normalCount; k++ {
						fmt.Fprintf(&arOuts, "[ar%d]", k)
					}
					filterParts = append(filterParts, fmt.Sprintf("[app_raw]asplit=%d%s", normalCount, arOuts.String()))
				}
				var aConcatIns strings.Builder
				arIdx := 0
				for j, seg := range timelineSegs {
					lbl := fmt.Sprintf("aseg%d", j)
					if seg.IsSpeedrun {
						editLen := math.Max(0.02, seg.EditEnd-seg.EditStart)
						filterParts = append(filterParts, fmt.Sprintf("aevalsrc=0:d=%.6f:s=48000:c=stereo[%s]", editLen, lbl))
					} else {
						filterParts = append(
							filterParts,
							fmt.Sprintf("[ar%d]atrim=start=%.4f:end=%.4f,asetpts=PTS-STARTPTS[%s]", arIdx, seg.RawStart, seg.RawEnd, lbl),
						)
						arIdx++
					}
					fmt.Fprintf(&aConcatIns, "[%s]", lbl)
				}
				filterParts = append(
					filterParts,
					fmt.Sprintf("%sconcat=n=%d:v=0:a=1,%s,apad=whole_dur=%.3f[app_duck]", aConcatIns.String(), len(timelineSegs), duckFilter, editedDurSec),
				)
			}
		}
		if len(clips) > 0 {
			filterParts = append(
				filterParts,
				"[narr_main][app_duck]amix=inputs=2:normalize=0:dropout_transition=0,alimiter=limit=0.96[aout]",
			)
		} else {
			filterParts = append(
				filterParts,
				"[app_duck]alimiter=limit=0.96[aout]",
			)
		}
	} else if len(clips) > 0 {
		filterParts = append(filterParts, fmt.Sprintf("%samix=inputs=%d:normalize=0:dropout_transition=0[aout]", strings.Join(mixInputs, ""), len(clips)))
	} else {
		filterParts = append(filterParts, fmt.Sprintf("aevalsrc=0:d=%.3f:s=48000:c=stereo[aout]", editedDurSec))
	}

	if !hasSpeedrun {
		filterParts = append(filterParts, "[0:v]gradfun=strength=1.35:radius=16,noise=c0s=1:allf=t[vout]")
	} else {
		var vConcatIns strings.Builder
		for j, seg := range timelineSegs {
			lbl := fmt.Sprintf("vseg%d", j)
			if seg.IsSpeedrun {
				filterParts = append(
					filterParts,
					fmt.Sprintf("[0:v]trim=start=%.4f:end=%.4f,setpts=(PTS-STARTPTS)/%.6f[%s]", seg.RawStart, seg.RawEnd, seg.Mult, lbl),
				)
			} else {
				filterParts = append(
					filterParts,
					fmt.Sprintf("[0:v]trim=start=%.4f:end=%.4f,setpts=PTS-STARTPTS[%s]", seg.RawStart, seg.RawEnd, lbl),
				)
			}
			fmt.Fprintf(&vConcatIns, "[%s]", lbl)
		}
		filterParts = append(
			filterParts,
			fmt.Sprintf("%sconcat=n=%d:v=1:a=0,gradfun=strength=1.35:radius=16,noise=c0s=1:allf=t[vout]", vConcatIns.String(), len(timelineSegs)),
		)
	}

	args = append(args,
		"-filter_complex", strings.Join(filterParts, ";"),
		"-map", "[vout]",
		"-map", "[aout]",
		"-t", fmt.Sprintf("%.3f", editedDurSec),
		"-fps_mode", "cfr",
		"-r", "60",
		"-c:v", "libx264",
		"-profile:v", "high",
		"-preset", "fast",
		"-crf", "17",
		"-x264-params", "aq-mode=3:aq-strength=1.2:deblock=-1,-1",
		"-pix_fmt", "yuv420p",
		"-c:a", "aac",
		"-ar", "48000",
		"-ac", "2",
		"-b:a", "192k",
		"-movflags", "+faststart",
		finalMP4,
	)

	cmd := exec.Command("ffmpeg", args...)
	if out, err := cmd.CombinedOutput(); err != nil {
		workerFatalf("[build-tutorials] ffmpeg mux failed: %v\n%s", err, string(out))
	}
}

func connectCDPRetry(pw *playwright.Playwright, port int, timeout time.Duration) playwright.Browser {
	endpoint := fmt.Sprintf("http://127.0.0.1:%d", port)
	deadline := time.Now().Add(timeout)
	var lastErr error
	for time.Now().Before(deadline) {
		br, err := pw.Chromium.ConnectOverCDP(endpoint)
		if err == nil {
			return br
		}
		lastErr = err
		time.Sleep(180 * time.Millisecond)
	}
	workerFatalf("[build-tutorials] ConnectOverCDP %s failed: %v", endpoint, lastErr)
	return nil
}

func cleanX11Env(disp string, uiScale float64) []string {
	var out []string
	for _, kv := range os.Environ() {
		if strings.HasPrefix(kv, "WAYLAND_DISPLAY=") || strings.HasPrefix(kv, "DISPLAY=") {
			continue
		}
		out = append(out, kv)
	}
	cursorSize := 36
	if uiScale > 1.05 {
		cursorSize = int(math.Round(34.0 * uiScale))
	}
	out = append(out,
		"DISPLAY="+disp,
		"XCURSOR_THEME=DMZ-White",
		fmt.Sprintf("XCURSOR_SIZE=%d", cursorSize),
	)
	return out
}

var (
	xDispMu           sync.Mutex
	reservedXDisplays = make(map[int]bool)
)

func isStaleXLock(lockFile string) bool {
	data, err := os.ReadFile(lockFile)
	if err != nil {
		return os.IsNotExist(err)
	}
	pid, pErr := strconv.Atoi(strings.TrimSpace(string(data)))
	if pErr != nil || pid <= 1 {
		return true
	}
	return syscall.Kill(pid, 0) != nil
}

func reserveFreeXDisplay() int {
	xDispMu.Lock()
	defer xDispMu.Unlock()
	for d := 92; d < 900; d++ {
		if reservedXDisplays[d] {
			continue
		}
		lockFile := fmt.Sprintf("/tmp/.X%d-lock", d)
		sockFile := fmt.Sprintf("/tmp/.X11-unix/X%d", d)
		if _, err1 := os.Stat(lockFile); err1 == nil {
			if isStaleXLock(lockFile) {
				_ = os.Remove(lockFile)
				_ = os.Remove(sockFile)
			} else {
				continue
			}
		} else if _, err2 := os.Stat(sockFile); err2 == nil {
			_ = os.Remove(sockFile)
		}
		if _, err1 := os.Stat(lockFile); os.IsNotExist(err1) {
			if _, err2 := os.Stat(sockFile); os.IsNotExist(err2) {
				reservedXDisplays[d] = true
				return d
			}
		}
	}
	workerFatalf("[build-tutorials] no free Xvfb display numbers in :92..:899")
	return 92
}

func releaseXDisplay(d int) {
	xDispMu.Lock()
	_ = os.Remove(fmt.Sprintf("/tmp/.X%d-lock", d))
	_ = os.Remove(fmt.Sprintf("/tmp/.X11-unix/X%d", d))
	delete(reservedXDisplays, d)
	xDispMu.Unlock()
}

func pickFreeTCPPort() int {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		workerFatalf("[build-tutorials] listen free port: %v", err)
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port
}

func resolveChromeBin() string {
	for _, cand := range []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser"} {
		if p, err := exec.LookPath(cand); err == nil {
			return p
		}
	}
	log.Fatalf("[build-tutorials] google-chrome or chromium not found in PATH")
	return ""
}

func probeDurationSec(mediaPath string) float64 {
	cmd := exec.Command(
		"ffprobe",
		"-v", "error",
		"-show_entries", "format=duration",
		"-of", "default=noprint_wrappers=1:nokey=1",
		mediaPath,
	)
	out, err := cmd.Output()
	if err != nil {
		workerFatalf("[build-tutorials] ffprobe %s: %v", mediaPath, err)
	}
	val, err := strconv.ParseFloat(strings.TrimSpace(string(out)), 64)
	if err != nil {
		workerFatalf("[build-tutorials] parse duration %q for %s: %v", string(out), mediaPath, err)
	}
	return val
}

func resolveEdgeTTS() (string, []string) {
	if p, err := exec.LookPath("edge-tts"); err == nil {
		return p, nil
	}
	home, _ := os.UserHomeDir()
	if home != "" {
		cand := filepath.Join(home, ".local", "bin", "edge-tts")
		if _, err := os.Stat(cand); err == nil {
			return cand, nil
		}
		uvxCand := filepath.Join(home, ".local", "bin", "uvx")
		if _, err := os.Stat(uvxCand); err == nil {
			return uvxCand, []string{"edge-tts"}
		}
	}
	if p, err := exec.LookPath("uvx"); err == nil {
		return p, []string{"edge-tts"}
	}
	log.Fatalf("[build-tutorials] neither edge-tts nor uvx found; install uv or edge-tts")
	return "", nil
}

func formatMMSS(sec int) string {
	if sec < 0 {
		sec = 0
	}
	return fmt.Sprintf("%d:%02d", sec/60, sec%60)
}

func serveTutorialEdgeTXSimAsset(w http.ResponseWriter, r *http.Request, tts ttsEngine) {
	rel := strings.TrimPrefix(r.URL.Path, "/__edgetx_sim/")
	w.Header().Set("Cache-Control", "no-store")
	assetsDir := filepath.Join("cmd", "edgetx-sim", "assets")
	if rel == "tts.wav" {
		phrase := strings.TrimSpace(r.URL.Query().Get("text"))
		if phrase == "" || len(phrase) > 120 {
			http.Error(w, "invalid text", http.StatusBadRequest)
			return
		}
		tmpWAV, err := os.CreateTemp("", "slaprf-radio-tts-*.wav")
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		tmpPath := tmpWAV.Name()
		_ = tmpWAV.Close()
		defer os.Remove(tmpPath)
		radioVoice := "orus"
		if tts.omniWorker == nil {
			radioVoice = "en-US-AndrewNeural"
		}
		_ = synthesizeTrimmedStereoWAV(tts, radioVoice, "+8%", "EdgeTX radio speaker lap callout", phrase, tmpPath)
		data, err := os.ReadFile(tmpPath)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "audio/wav")
		w.Header().Set("Content-Length", strconv.Itoa(len(data)))
		_, _ = w.Write(data)
		return
	}
	if strings.HasPrefix(rel, "snd/") {
		name := filepath.Base(strings.TrimPrefix(rel, "snd/"))
		if !strings.HasSuffix(name, ".wav") || strings.Contains(name, "..") {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "audio/wav")
		http.ServeFile(w, r, filepath.Join("tools", "edgetx", "SlapRF", "snd", name))
		return
	}
	switch rel {
	case "api/scripts":
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"scripts": edgetx.LoadScripts(),
			"modules": edgetxsim.LoadSupportModulesWithHires(filepath.Join("tools", "edgetx"), assetsDir, nil),
		})
	case "sim.js":
		js, err := edgetxsim.BundleSimTypeScriptFromDisk(assetsDir)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		w.Header().Set("Content-Length", strconv.Itoa(len(js)))
		_, _ = w.Write(js)
	case "vendor/fengari/fengari-web.js",
		"tx16s-console.svg", "tx16s-console-light.svg", "tx16s-full.svg", "tx16s-full-light.svg",
		"boxer-console.svg", "boxer-console-light.svg", "boxer-full.svg", "boxer-full-light.svg":
		diskPath := filepath.Join(assetsDir, filepath.FromSlash(rel))
		data, err := os.ReadFile(diskPath)
		if err != nil {
			http.Error(w, err.Error(), http.StatusNotFound)
			return
		}
		if strings.HasSuffix(rel, ".svg") {
			w.Header().Set("Content-Type", "image/svg+xml; charset=utf-8")
		} else {
			w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
		}
		w.Header().Set("Content-Length", strconv.Itoa(len(data)))
		_, _ = w.Write(data)
	default:
		http.NotFound(w, r)
	}
}

func mountTutorialRadioOverlay(page playwright.Page, v VideoSpec) {
	if v.RadioOverlay == nil || (strings.TrimSpace(v.RadioOverlay.Script) == "" && strings.TrimSpace(v.RadioOverlay.FormFactor) == "") {
		return
	}
	ro := v.RadioOverlay
	uid := strings.TrimSpace(ro.UID)
	if uid == "" && !ro.FreshBoot {
		uid = "44F381E29B0D"
	}
	corner := strings.TrimSpace(ro.Corner)
	if corner == "" {
		corner = "bottom-right"
	}
	initState := strings.TrimSpace(ro.InitialState)
	if initState == "" {
		initState = "docked"
	}
	soundMuted := false
	if ro.Sound != nil && !*ro.Sound {
		soundMuted = true
	}
	cfg := map[string]any{
		"script":       strings.TrimSpace(ro.Script),
		"uidHex":       uid,
		"label":        strings.TrimSpace(ro.Label),
		"modelName":        strings.TrimSpace(ro.ModelName),
		"formFactor":       strings.TrimSpace(ro.FormFactor),
		"orientation":      strings.TrimSpace(ro.Orientation),
		"zoom":             strings.TrimSpace(ro.Zoom),
		"bindingPhrase":    strings.TrimSpace(ro.BindingPhrase),
		"corner":           corner,
		"initialState": initState,
		"bootToHome":   ro.BootToHome,
		"hideSimHud":   !ro.ShowSimHud,
		"linkOffline":  ro.LinkOffline,
		"freshBoot":    ro.FreshBoot,
		"authRequired": ro.AuthRequired,
		"ch5Armed":         ro.Ch5Armed,
		"soundMuted":       soundMuted,
		"speakLapCallouts": ro.SpeakLapCallouts,
		"targetUrl":        "",
		"scriptsUrl":       "/__edgetx_sim/api/scripts",
	}
	if ro.ElrsUIDSynced != nil {
		cfg["elrsUidSynced"] = *ro.ElrsUIDSynced
	}
	_, err := page.Evaluate(`async (cfg) => {
		window.__SLAPRF_EDGETX_PIP_CONFIG = cfg;
		const loadScriptOnce = (id, src) => new Promise((resolve, reject) => {
			const existing = document.getElementById(id);
			if (existing) {
				resolve(true);
				return;
			}
			const s = document.createElement("script");
			s.id = id;
			s.src = src;
			s.onload = () => resolve(true);
			s.onerror = () => reject(new Error("failed to load " + src));
			document.head.appendChild(s);
		});
		await loadScriptOnce("slaprf-pip-fengari", "/__edgetx_sim/vendor/fengari/fengari-web.js");
		await loadScriptOnce("slaprf-pip-sim", "/__edgetx_sim/sim.js");
		const deadline = performance.now() + 8000;
		while (performance.now() < deadline) {
			const root = document.getElementById("slaprf-tx16s-pip-root");
			if (root && root.dataset.vmReady === "1") return true;
			await new Promise((r) => setTimeout(r, 40));
		}
		throw new Error("PiP overlay did not report vmReady=1");
	}`, cfg)
	if err != nil {
		workerFatalf("[build-tutorials] [%s] mountTutorialRadioOverlay failed: %v", v.ID, err)
	}
	// Let the initial poll / iframe render cleanly before Title Card / X11 capture starts
	time.Sleep(550 * time.Millisecond)
	log.Printf("[build-tutorials] [%s] mounted PiP overlay (form=%s, script=%s, corner=%s, state=%s, uid=%s)", v.ID, ro.FormFactor, ro.Script, corner, initState, uid)
}
