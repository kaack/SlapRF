//go:build e2e

package e2e_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/mxschmitt/playwright-go"

	"slaprf/internal/edgetxsim"
)

const (
	defaultDirectorUID = "44F381E29B0D" // phrase "oneeyefpv"
	defaultPilotUID    = "9A12C07741E2"
	defaultPilot2UID   = "7C00FF31A844"
)

// RadioSlotOptions configures simulated Handset A or Handset B in EdgeTX Studio.
type RadioSlotOptions struct {
	Script    string
	Form      string // "tx16s_color" (default), "boxer_mono", "x9d_mono"
	Backlight string // "white_oled", "ice_blue", "classic_lcd", "amber"
	UIDHex    string
	Phrase    string
	Label     string
	Offline   bool
	Auth      bool
	FreshBoot bool
	SDFiles   map[string]string
}

// RadioHarnessOptions configures an isolated SlapRF server + EdgeTX Lua 5.2 Studio browser session.
type RadioHarnessOptions struct {
	Viewport        *playwright.Size
	Dual            bool
	SplitApp        bool
	AppHash         string
	WorkbenchChrome bool
	DefaultRealMode bool
	AutoArmFromSim  bool
	BasicAuth       string
	SlotA           RadioSlotOptions
	SlotB           RadioSlotOptions
	PreSeed         func(rh *RadioHarness)
}

// RadioTextEntry represents a visible text run tracked in the persistent LCD screen-text layer.
type RadioTextEntry struct {
	X        int    `json:"x"`
	Y        int    `json:"y"`
	W        int    `json:"w"`
	H        int    `json:"h"`
	Text     string `json:"text"`
	Flags    int    `json:"flags"`
	Inverted bool   `json:"inverted"`
}

// RadioScreenSnapshot captures all visible LCD lines and Monochrome inverted-focus rows.
type RadioScreenSnapshot struct {
	Entries       []RadioTextEntry `json:"entries"`
	Lines         []string         `json:"lines"`
	InvertedTexts []string         `json:"invertedTexts"`
}

// RadioHitbox represents a touch button exported by a Color Lua view.
type RadioHitbox struct {
	Index  int    `json:"index"`
	X      int    `json:"x"`
	Y      int    `json:"y"`
	W      int    `json:"w"`
	H      int    `json:"h"`
	Label  string `json:"label"`
	Target string `json:"target"`
}

// RadioVMMetrics exposes runtime health, CRSF telemetry, and STM32 LVGL watchdog stats.
type RadioVMMetrics struct {
	ScriptLoaded bool     `json:"scriptLoaded"`
	ScriptName   string   `json:"scriptName"`
	FormFactor   string   `json:"formFactor"`
	UIDHex       string   `json:"uidHex"`
	CH5Armed     bool     `json:"ch5Armed"`
	LinkOffline  bool     `json:"linkOffline"`
	Renders      int      `json:"renders"`
	FramesRx     int      `json:"framesRx"`
	FramesTx     int      `json:"framesTx"`
	LastLVGLOps  int      `json:"lastLvglOps"`
	MaxLVGLOps   int      `json:"maxLvglOps"`
	CRSFDrops    int      `json:"crsfDrops"`
	LuaError     string   `json:"luaError"`
	CRSFError    string   `json:"crsfError"`
	LastVTXPush  string   `json:"lastVtxPush"`
	VTXPushes    []string `json:"vtxPushes"`
	Tones        []int    `json:"tones"`
}

// ReopenResult captures the immediate first-frame snapshot when reopening SlapRF.lua.
type ReopenResult struct {
	Reopened        bool     `json:"reopened"`
	FirstFrameLines []string `json:"firstFrameLines"`
}

// RadioHarness drives 1 or 2 simulated EdgeTX transmitters (plus optional live SlapRF Web App split pane)
// against an isolated in-process SlapRF Go server with automatic WebM video, trace.zip, and hardware guardrails.
type RadioHarness struct {
	*Harness
	SimServer      *httptest.Server
	StudioURL      string
	Opts           RadioHarnessOptions
	preSeedSD      map[string]map[string]string
	allowCRSFDrops map[string]bool
}

// NewRadioHarness spins up an isolated SlapRF server, an isolated EdgeTX Lua 5.2 Studio server,
// executes optional PreSeed REST/SD setup, boots the studio in Playwright with video+trace recording,
// and attaches hardware watchdog/CRSF/Lua error guardrails on cleanup.
func NewRadioHarness(t *testing.T, opts RadioHarnessOptions) *RadioHarness {
	t.Helper()

	if opts.SlotA.Script == "" {
		opts.SlotA.Script = "SlapRF.lua"
	}
	if opts.SlotA.Form == "" {
		opts.SlotA.Form = "tx16s_color"
	}
	if opts.SlotA.UIDHex == "" && opts.SlotA.Phrase == "" {
		opts.SlotA.UIDHex = defaultDirectorUID
	}
	if opts.SlotA.Label == "" {
		opts.SlotA.Label = "Handset A · Director"
	}

	if opts.SlotB.Script == "" {
		opts.SlotB.Script = "SlapRF.lua"
	}
	if opts.SlotB.Form == "" {
		opts.SlotB.Form = "tx16s_color"
	}
	if opts.SlotB.UIDHex == "" && opts.SlotB.Phrase == "" {
		opts.SlotB.UIDHex = defaultPilotUID
	}
	if opts.SlotB.Label == "" {
		opts.SlotB.Label = "Handset B · Pilot"
	}

	vp := opts.Viewport
	if vp == nil {
		if opts.SplitApp {
			vp = &playwright.Size{Width: 1600, Height: 900}
		} else {
			vp = &playwright.Size{Width: 1440, Height: 900}
		}
	}

	var simSrv *httptest.Server
	var innerH *Harness

	// Registered 1st -> runs LAST (after NewHarnessWithOptions flushes video.webm and closes browser).
	t.Cleanup(func() {
		if simSrv != nil {
			simSrv.CloseClientConnections()
			simSrv.Close()
		}
		if innerH != nil {
			vidPath := filepath.Join(innerH.TestDir, "video.webm")
			if fi, err := os.Stat(vidPath); err != nil {
				t.Errorf("expected recorded video.webm at %s: %v", vidPath, err)
			} else if fi.Size() <= 1024 {
				t.Errorf("expected non-empty recorded video.webm at %s, got %d bytes", vidPath, fi.Size())
			}
		}
	})

	innerH = NewHarnessWithOptions(t, HarnessOptions{
		Viewport:        vp,
		DefaultRealMode: opts.DefaultRealMode,
	})

	simHandler, err := edgetxsim.NewHandler(edgetxsim.Config{
		TargetURL:      innerH.BaseURL,
		ScriptsDir:     filepath.Join(suiteRepoRoot, "tools", "edgetx"),
		BasicAuth:      opts.BasicAuth,
		AssetsDir:      filepath.Join(suiteRepoRoot, "cmd", "edgetx-sim", "assets"),
		WebStylesDir:   filepath.Join(suiteRepoRoot, "web", "styles"),
		BackpackWebDir: filepath.Join(suiteRepoRoot, "firmware", "slaprf_radio_link_backpack", "data"),
	})
	if err != nil {
		t.Fatalf("edgetxsim.NewHandler failed: %v", err)
	}
	simSrv = httptest.NewServer(simHandler)

	rh := &RadioHarness{
		Harness:        innerH,
		SimServer:      simSrv,
		StudioURL:      simSrv.URL,
		Opts:           opts,
		preSeedSD:      map[string]map[string]string{"A": {}, "B": {}},
		allowCRSFDrops: map[string]bool{},
	}
	if !opts.DefaultRealMode {
		rh.APIJSON(http.MethodPut, "/v1/sim/slaprf/hub-usb", map[string]any{"connected": true}, nil)
	}
	for k, v := range opts.SlotA.SDFiles {
		rh.preSeedSD["A"][k] = v
	}
	for k, v := range opts.SlotB.SDFiles {
		rh.preSeedSD["B"][k] = v
	}

	if opts.PreSeed != nil {
		opts.PreSeed(rh)
	}

	// Inject clean Studio localStorage + any pre-seeded virtual SD card files before Studio loads.
	sdEntriesJSON, _ := json.Marshal(rh.preSeedSD)
	initJS := fmt.Sprintf(`(() => {
		try {
			const marker = "__slaprf_etx_e2e_init__";
			if (!window.sessionStorage.getItem(marker)) {
				window.sessionStorage.setItem(marker, "1");
				window.localStorage.removeItem("slaprf.sim.edgetx.config.v1");
				const toClear = [];
				for (let i = 0; i < window.localStorage.length; i++) {
					const k = window.localStorage.key(i);
					if (k && (k.startsWith("slaprf_etx_sd:") || k.startsWith("slaprf_etx_sd_B:"))) {
						toClear.push(k);
					}
				}
				for (const k of toClear) window.localStorage.removeItem(k);
				const seed = %s;
				for (const [k, v] of Object.entries(seed.A || {})) {
					window.localStorage.setItem("slaprf_etx_sd:" + k, String(v));
				}
				for (const [k, v] of Object.entries(seed.B || {})) {
					window.localStorage.setItem("slaprf_etx_sd_B:" + k, String(v));
				}
			}
		} catch (_) {}
	})();`, string(sdEntriesJSON))
	if err := innerH.Ctx.AddInitScript(playwright.Script{Content: playwright.String(initJS)}); err != nil {
		t.Fatalf("AddInitScript for EdgeTX SD preseed failed: %v", err)
	}

	q := url.Values{}
	if opts.SplitApp {
		q.Set("split", "1")
		appHash := opts.AppHash
		if appHash == "" {
			appHash = "/races"
		}
		q.Set("appHash", appHash)
	} else if !opts.WorkbenchChrome {
		q.Set("stage", "1")
		q.Set("clean", "1")
	}
	if opts.Dual {
		q.Set("dual", "1")
	} else {
		q.Set("dual", "0")
	}
	q.Set("sound", "0")
	applySlotQuery(q, "a", opts.SlotA)
	if opts.Dual {
		applySlotQuery(q, "b", opts.SlotB)
	}

	fullURL := simSrv.URL + "/?" + q.Encode()
	if _, err := innerH.Page.Goto(fullURL, playwright.PageGotoOptions{
		WaitUntil: playwright.WaitUntilStateDomcontentloaded,
	}); err != nil {
		t.Fatalf("navigate to EdgeTX Studio (%s) failed: %v", fullURL, err)
	}

	rh.WaitReady("A")
	if !opts.AutoArmFromSim {
		rh.SetArmed("A", false)
	}
	if opts.Dual {
		rh.WaitReady("B")
		if !opts.AutoArmFromSim {
			rh.SetArmed("B", false)
		}
	}

	// Registered AFTER NewHarnessWithOptions -> runs FIRST while Page & Lua VMs are still alive!
	t.Cleanup(func() {
		slots := []string{"A"}
		if opts.Dual {
			slots = append(slots, "B")
		}
		for _, slot := range slots {
			m, mErr := rh.tryMetrics(slot)
			if mErr != nil {
				t.Errorf("Handset %s: failed to collect final VM metrics: %v", slot, mErr)
				continue
			}
			if m.LuaError != "" {
				t.Errorf("Handset %s: Lua runtime/watchdog error: %s", slot, m.LuaError)
			}
			if m.CRSFError != "" {
				t.Errorf("Handset %s: CRSF protocol error: %s", slot, m.CRSFError)
			}
			if !rh.allowCRSFDrops[slot] && m.CRSFDrops > 0 {
				t.Errorf("Handset %s: unexpected CRSF RX queue drops: %d", slot, m.CRSFDrops)
			}
			if m.FormFactor == "tx16s_color" && m.MaxLVGLOps > 135 {
				t.Errorf("Handset %s: exceeded STM32 135 LVGL-op watchdog budget: maxLvglOps=%d", slot, m.MaxLVGLOps)
			}
		}
	})

	return rh
}

func applySlotQuery(q url.Values, prefix string, s RadioSlotOptions) {
	if s.Script != "" {
		q.Set(prefix, s.Script)
	}
	if s.Form != "" {
		q.Set(prefix+"Form", s.Form)
	}
	if s.Backlight != "" {
		q.Set(prefix+"Bl", s.Backlight)
	}
	if s.Phrase != "" {
		q.Set(prefix+"Phrase", s.Phrase)
	}
	if s.UIDHex != "" {
		q.Set(prefix+"Uid", s.UIDHex)
	}
	if s.Label != "" {
		q.Set(prefix+"Label", s.Label)
	}
	if s.Offline {
		q.Set(prefix+"Offline", "1")
	}
	if s.Auth {
		q.Set(prefix+"Auth", "1")
	}
	if s.FreshBoot {
		q.Set(prefix+"Fresh", "1")
	}
}

// PreSeedSDFile stages a virtual SD card file before the browser loads Studio (call inside PreSeed).
func (rh *RadioHarness) PreSeedSDFile(slot, path, content string) {
	if slot != "B" {
		slot = "A"
	}
	rh.preSeedSD[slot][path] = content
}

// AllowCRSFDrops permits CRSF queue drops on a specific slot during intentional flood stress tests.
func (rh *RadioHarness) AllowCRSFDrops(slot string) {
	if slot != "B" {
		slot = "A"
	}
	rh.allowCRSFDrops[slot] = true
}

// ---------------- REST Seeding & Server Verification Helpers ----------------

// APIDo sends an HTTP request directly to the isolated SlapRF Go server.
func (rh *RadioHarness) APIDo(method, path string, body any, headers map[string]string) (int, []byte) {
	rh.T.Helper()
	var reader io.Reader
	if body != nil {
		switch v := body.(type) {
		case []byte:
			reader = bytes.NewReader(v)
		case string:
			reader = strings.NewReader(v)
		default:
			raw, err := json.Marshal(v)
			if err != nil {
				rh.T.Fatalf("APIDo marshal %s %s: %v", method, path, err)
			}
			reader = bytes.NewReader(raw)
		}
	}
	fullURL := rh.BaseURL + path
	req, err := http.NewRequest(method, fullURL, reader)
	if err != nil {
		rh.T.Fatalf("APIDo NewRequest %s %s: %v", method, path, err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		rh.T.Fatalf("APIDo %s %s failed: %v", method, path, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, raw
}

// APIJSON sends a JSON HTTP request to the isolated SlapRF server and asserts a 2xx response.
func (rh *RadioHarness) APIJSON(method, path string, body any, out any) {
	rh.T.Helper()
	code, raw := rh.APIDo(method, path, body, nil)
	if code < 200 || code >= 300 {
		rh.T.Fatalf("%s %s returned HTTP %d: %s", method, path, code, string(raw))
	}
	if out != nil && len(raw) > 0 {
		if err := json.Unmarshal(raw, out); err != nil {
			rh.T.Fatalf("%s %s unmarshal failed: %v (body=%s)", method, path, err, string(raw))
		}
	}
}

// SeedUXDataset hydrates the deterministic SlapRF UX verification dataset (POST /v1/sim:seedUx)
// and optionally reassigns Director radio ownership to directorUID.
func (rh *RadioHarness) SeedUXDataset(directorUID string) {
	rh.T.Helper()
	rh.APIJSON(http.MethodPost, "/v1/sim:seedUx", map[string]any{}, nil)
	if strings.TrimSpace(directorUID) == "" {
		return
	}
	var st struct {
		RaceState *struct {
			RaceID string `json:"raceId"`
		} `json:"raceState"`
		Races []struct {
			RaceID string `json:"raceId"`
		} `json:"races"`
		Practice *struct {
			Sessions []struct {
				SessionID string `json:"sessionId"`
			} `json:"sessions"`
		} `json:"practice"`
	}
	rh.APIJSON(http.MethodGet, "/v1/state", nil, &st)
	for _, r := range st.Races {
		if r.RaceID != "" {
			rh.APIJSON(http.MethodPatch, "/v1/race/sessions/"+r.RaceID, map[string]any{"directorRadioUid": directorUID}, nil)
		}
	}
	if st.RaceState != nil && st.RaceState.RaceID != "" {
		rh.APIJSON(http.MethodPatch, "/v1/race/sessions/"+st.RaceState.RaceID, map[string]any{"directorRadioUid": directorUID}, nil)
	}
	if st.Practice != nil {
		for _, ps := range st.Practice.Sessions {
			if ps.SessionID != "" {
				rh.APIJSON(http.MethodPatch, "/v1/practice/sessions/"+ps.SessionID, map[string]any{"directorRadioUid": directorUID}, nil)
			}
		}
	}
}

// BindPilotUID binds an ExpressLRS 12-hex UID to an existing pilot slotIndex on the server
// while preserving the pilot's existing callsign, band, channel, and thresholds.
func (rh *RadioHarness) BindPilotUID(slotIndex int, uidHex string) {
	rh.T.Helper()
	var existing map[string]any
	rh.APIJSON(http.MethodGet, fmt.Sprintf("/v1/pilots/%d", slotIndex), nil, &existing)
	if existing == nil {
		existing = map[string]any{}
	}
	existing["elrsRadioUid"] = uidHex
	rh.APIJSON(http.MethodPut, fmt.Sprintf("/v1/pilots/%d", slotIndex), existing, nil)
}

// EnsureStartGateTimer connects Simulated Hub H1 if needed, waits for an online simulated timer in /v1/timers,
// and assigns it to Gate 1 (Start/Finish) on the target "race" or "practice" session.
func (rh *RadioHarness) EnsureStartGateTimer(scope, sessionID string) int {
	rh.T.Helper()
	if sessionID == "" {
		sessionID = "current"
	}
	rh.APIJSON(http.MethodPut, "/v1/sim/slaprf/hub-usb", map[string]any{"connected": true}, nil)
	var chosenID int
	deadline := time.Now().Add(4 * time.Second)
	for time.Now().Before(deadline) {
		var timers []struct {
			TimerID int  `json:"timerId"`
			IsHub   bool `json:"isHub"`
			Online  bool `json:"online"`
		}
		code, raw := rh.APIDo(http.MethodGet, "/v1/timers", nil, nil)
		if code == http.StatusOK && json.Unmarshal(raw, &timers) == nil {
			for _, tm := range timers {
				if tm.Online && !tm.IsHub && tm.TimerID > 0 {
					chosenID = tm.TimerID
					break
				}
			}
			if chosenID == 0 {
				for _, tm := range timers {
					if tm.Online && tm.TimerID > 0 {
						chosenID = tm.TimerID
						break
					}
				}
			}
			if chosenID > 0 {
				break
			}
		}
		time.Sleep(40 * time.Millisecond)
	}
	if chosenID == 0 {
		rh.T.Fatalf("EnsureStartGateTimer(%s/%s): no online timer found in /v1/timers", scope, sessionID)
	}
	rh.APIJSON(http.MethodPatch, fmt.Sprintf("/v1/%s/sessions/%s/track/gates/1", scope, sessionID), map[string]any{
		"name":            "Start / Finish",
		"role":            "START_FINISH",
		"assignedTimerId": chosenID,
	}, nil)
	return chosenID
}

// SkipSplash fast-forwards a slot's virtual clock past the 1.1s boot splash and polls an immediate frame.
func (rh *RadioHarness) SkipSplash(slot string) {
	rh.T.Helper()
	rh.AdvanceClock(slot, 1500*time.Millisecond)
	rh.PollNow(slot)
}

// SkipBootToStep2 fast-forwards a pre-connected Color radio past the boot splash, confirms the
// active SlapRF-Field Wi-Fi row, and acknowledges "SLAPRF SERVER CONNECTED" to land on Step 2.
func (rh *RadioHarness) SkipBootToStep2(slot string) {
	rh.T.Helper()
	rh.SkipSplash(slot)
	rh.WaitUntil("pre-connected Wi-Fi row or initial discovery on Handset "+slot, 6*time.Second, func() bool {
		rh.AdvanceClock(slot, 250*time.Millisecond)
		rh.PollNow(slot)
		if _, ok := rh.HasHitbox(slot, "WIFI_ROW_1"); ok {
			return true
		}
		_, ok := rh.HasHitbox(slot, "CONTINUE")
		return ok
	})
	if _, ok := rh.HasHitbox(slot, "WIFI_ROW_1"); ok {
		rh.Tap(slot, "WIFI_ROW_1")
	}
	rh.WaitUntil("initial discovery CONTINUE button on Handset "+slot, 6*time.Second, func() bool {
		rh.AdvanceClock(slot, 200*time.Millisecond)
		rh.PollNow(slot)
		_, ok := rh.HasHitbox(slot, "CONTINUE")
		return ok
	})
	rh.Tap(slot, "CONTINUE")
	rh.PollNow(slot)
}

// BootColorIntoEvent takes a pre-bound Color radio from cold boot into its active event's Main Menu
// (handling Step 1 pre-connected Wi-Fi -> Discovery -> Step 2 Continue -> Step 3 Event launch).
func (rh *RadioHarness) BootColorIntoEvent(slot string) {
	rh.T.Helper()
	rh.SkipBootToStep2(slot)
	rh.WaitForHitbox(slot, "CONTINUE")
	rh.Tap(slot, "CONTINUE")
	rh.WaitUntil("Step 3 event row or JOIN_EV button on Handset "+slot, 6*time.Second, func() bool {
		rh.PollNow(slot)
		if _, ok := rh.HasHitbox(slot, "EV_1"); ok {
			return true
		}
		_, ok := rh.HasHitbox(slot, "JOIN_EV")
		return ok
	})
	if _, ok := rh.HasHitbox(slot, "EV_1"); ok {
		rh.Tap(slot, "EV_1")
		rh.WaitForHitbox(slot, "DET_OPEN")
		rh.Tap(slot, "DET_OPEN")
	} else {
		rh.Tap(slot, "JOIN_EV")
	}
	rh.PollNow(slot)
}

// BootMonoIntoEvent takes a pre-bound Monochrome (boxer_mono) radio from cold boot into its active
// event's Main Menu using ONLY hardware keys (ENTER / wheel — zero touchscreen events).
// Pass an optional eventQuery (e.g. "R:Boxer Bracket") when the Director has multiple events.
func (rh *RadioHarness) BootMonoIntoEvent(slot string, eventQuery ...string) {
	rh.T.Helper()
	wantEv := ""
	if len(eventQuery) > 0 {
		wantEv = eventQuery[0]
	}
	rh.AdvanceClock(slot, 1200*time.Millisecond)
	rh.WaitUntil("Monochrome JOIN WI-FI 1/3 or PILOT PROFILE 2/3 on Handset "+slot, 8*time.Second, func() bool {
		rh.PollNow(slot)
		txt := strings.Join(rh.ScreenLines(slot), "\n")
		return (strings.Contains(txt, "JOIN WI-FI") && strings.Contains(txt, "SlapRF-Field")) ||
			(strings.Contains(txt, "PILOT PROFILE") && strings.Contains(txt, "CONTINUE"))
	})
	if strings.Contains(strings.Join(rh.ScreenLines(slot), "\n"), "JOIN WI-FI") {
		// Focus 1 is the Wi-Fi list box -> ENTER enters list -> ENTER on connected row 1 advances to Step 2!
		rh.Enter(slot)
		rh.Enter(slot)
	}
	rh.WaitUntil("Monochrome Step 2 PILOT PROFILE on Handset "+slot, 8*time.Second, func() bool {
		rh.PollNow(slot)
		txt := strings.Join(rh.ScreenLines(slot), "\n")
		return strings.Contains(txt, "PILOT PROFILE") && strings.Contains(txt, "CONTINUE")
	})
	// Focus 1 is CONTINUE on Step 2.
	rh.Enter(slot)
	rh.WaitUntil("Monochrome Step 3 event picker or JOIN button on Handset "+slot, 8*time.Second, func() bool {
		rh.PollNow(slot)
		txt := strings.Join(rh.ScreenLines(slot), "\n")
		if strings.Contains(txt, "JOIN PRACTICE") || strings.Contains(txt, "JOIN RACE") {
			return true
		}
		if wantEv != "" {
			return strings.Contains(txt, "SELECT EVENT") && strings.Contains(txt, wantEv)
		}
		return strings.Contains(txt, "SELECT EVENT") && (strings.Contains(txt, "R:") || strings.Contains(txt, "P:"))
	})
	if wantEv != "" && strings.Contains(strings.Join(rh.ScreenLines(slot), "\n"), "SELECT EVENT") {
		for i := 0; i < 6; i++ {
			snap := rh.Screen(slot)
			matched := false
			for _, inv := range snap.InvertedTexts {
				if strings.Contains(inv, wantEv) {
					matched = true
					break
				}
			}
			if matched {
				break
			}
			rh.WheelNext(slot)
			rh.PollNow(slot)
		}
	}
	// Press ENTER on JOIN PRACTICE / JOIN RACE (Pilot) or the selected event row (Director).
	rh.Enter(slot)
	rh.PollNow(slot)
	// Director Event Confirmation card renders a single OPEN PRACTICE / OPEN RACE confirmation button.
	txt := strings.Join(rh.ScreenLines(slot), "\n")
	if strings.Contains(txt, "OPEN PRACTICE") || strings.Contains(txt, "OPEN RACE") {
		rh.Enter(slot)
		rh.PollNow(slot)
	}
}

// ---------------- Bridge Evaluation & Radio Controls ----------------

// WaitReady blocks until window.__etxE2E reports scriptLoaded == true for the given slot.
func (rh *RadioHarness) WaitReady(slot string) {
	rh.T.Helper()
	deadline := time.Now().Add(12 * time.Second)
	for time.Now().Before(deadline) {
		val, err := rh.Page.Evaluate(`(s) => Boolean(window.__etxE2E && window.__etxE2E.isReady(s))`, slot)
		if err == nil {
			if ok, _ := val.(bool); ok {
				return
			}
		}
		time.Sleep(40 * time.Millisecond)
	}
	m, _ := rh.tryMetrics(slot)
	rh.T.Fatalf("Handset %s did not finish loading Lua script within 12s (luaError=%q crsfError=%q)", slot, m.LuaError, m.CRSFError)
}

func (rh *RadioHarness) tryMetrics(slot string) (RadioVMMetrics, error) {
	var out RadioVMMetrics
	raw, err := rh.Page.Evaluate(`(s) => JSON.stringify(window.__etxE2E ? window.__etxE2E.metrics(s) : {})`, slot)
	if err != nil {
		return out, err
	}
	str, _ := raw.(string)
	if str == "" {
		return out, fmt.Errorf("empty metrics payload")
	}
	err = json.Unmarshal([]byte(str), &out)
	return out, err
}

// Metrics returns the live VM telemetry, LVGL op count, VTX pushes, tones, and error flags for slot.
func (rh *RadioHarness) Metrics(slot string) RadioVMMetrics {
	rh.T.Helper()
	m, err := rh.tryMetrics(slot)
	if err != nil {
		rh.T.Fatalf("Handset %s Metrics() failed: %v", slot, err)
	}
	return m
}

// Screen returns the persistent LCD screen-text snapshot (entries, lines, and Mono inverted rows).
func (rh *RadioHarness) Screen(slot string) RadioScreenSnapshot {
	rh.T.Helper()
	var snap RadioScreenSnapshot
	raw, err := rh.Page.Evaluate(`(s) => JSON.stringify(window.__etxE2E ? window.__etxE2E.screenText(s) : {entries:[],lines:[],invertedTexts:[]})`, slot)
	if err != nil {
		rh.T.Fatalf("Handset %s Screen() failed: %v", slot, err)
	}
	str, _ := raw.(string)
	if err := json.Unmarshal([]byte(str), &snap); err != nil {
		rh.T.Fatalf("Handset %s Screen() unmarshal failed: %v", slot, err)
	}
	return snap
}

// ScreenLines returns the top-to-bottom visible LCD text lines on Handset A or B.
func (rh *RadioHarness) ScreenLines(slot string) []string {
	rh.T.Helper()
	return rh.Screen(slot).Lines
}

// Hitboxes returns all active touch hitboxes exported by the Color Lua UI on slot.
func (rh *RadioHarness) Hitboxes(slot string) []RadioHitbox {
	rh.T.Helper()
	var list []RadioHitbox
	raw, err := rh.Page.Evaluate(`(s) => JSON.stringify(window.__etxE2E ? window.__etxE2E.hitboxes(s) : [])`, slot)
	if err != nil {
		rh.T.Fatalf("Handset %s Hitboxes() failed: %v", slot, err)
	}
	str, _ := raw.(string)
	if err := json.Unmarshal([]byte(str), &list); err != nil {
		rh.T.Fatalf("Handset %s Hitboxes() unmarshal failed: %v", slot, err)
	}
	return list
}

// WaitForText polls the radio LCD screen until any visible line contains substr (case-sensitive).
func (rh *RadioHarness) WaitForText(slot, substr string, timeout ...time.Duration) RadioScreenSnapshot {
	rh.T.Helper()
	limit := 8 * time.Second
	if len(timeout) > 0 && timeout[0] > 0 {
		limit = timeout[0]
	}
	deadline := time.Now().Add(limit)
	var last RadioScreenSnapshot
	for time.Now().Before(deadline) {
		last = rh.Screen(slot)
		for _, ln := range last.Lines {
			if strings.Contains(ln, substr) {
				return last
			}
		}
		for _, e := range last.Entries {
			if strings.Contains(e.Text, substr) {
				return last
			}
		}
		time.Sleep(45 * time.Millisecond)
	}
	m, _ := rh.tryMetrics(slot)
	rh.T.Fatalf("Handset %s: timed out after %s waiting for LCD text %q\nVisible lines:\n  %s\n(luaError=%q crsfError=%q)",
		slot, limit, substr, strings.Join(last.Lines, "\n  "), m.LuaError, m.CRSFError)
	return last
}

// WaitForNoText polls the radio LCD screen until substr is no longer present on any visible line.
func (rh *RadioHarness) WaitForNoText(slot, substr string, timeout ...time.Duration) {
	rh.T.Helper()
	limit := 8 * time.Second
	if len(timeout) > 0 && timeout[0] > 0 {
		limit = timeout[0]
	}
	deadline := time.Now().Add(limit)
	var last RadioScreenSnapshot
	for time.Now().Before(deadline) {
		last = rh.Screen(slot)
		found := false
		for _, ln := range last.Lines {
			if strings.Contains(ln, substr) {
				found = true
				break
			}
		}
		if !found {
			return
		}
		time.Sleep(45 * time.Millisecond)
	}
	rh.T.Fatalf("Handset %s: expected LCD text %q to disappear within %s, still visible:\n  %s",
		slot, substr, limit, strings.Join(last.Lines, "\n  "))
}

// AssertText asserts that substr is currently visible on the radio LCD (waiting briefly for in-flight frame).
func (rh *RadioHarness) AssertText(slot, substr string) {
	rh.T.Helper()
	rh.WaitForText(slot, substr, 3*time.Second)
}

// AssertNoText asserts that substr is NOT currently visible on the radio LCD.
func (rh *RadioHarness) AssertNoText(slot, substr string) {
	rh.T.Helper()
	snap := rh.Screen(slot)
	for _, ln := range snap.Lines {
		if strings.Contains(ln, substr) {
			rh.T.Fatalf("Handset %s: expected LCD NOT to contain %q, but found in lines:\n  %s",
				slot, substr, strings.Join(snap.Lines, "\n  "))
		}
	}
}

// WaitForFocusedMono waits until an inverted-focus row on a Monochrome screen contains substr.
func (rh *RadioHarness) WaitForFocusedMono(slot, substr string, timeout ...time.Duration) {
	rh.T.Helper()
	limit := 5 * time.Second
	if len(timeout) > 0 && timeout[0] > 0 {
		limit = timeout[0]
	}
	deadline := time.Now().Add(limit)
	var last RadioScreenSnapshot
	for time.Now().Before(deadline) {
		last = rh.Screen(slot)
		for _, inv := range last.InvertedTexts {
			if strings.Contains(inv, substr) {
				return
			}
		}
		time.Sleep(40 * time.Millisecond)
	}
	rh.T.Fatalf("Handset %s (Mono): timed out waiting for inverted focus containing %q\nInverted rows: %v\nAll lines:\n  %s",
		slot, substr, last.InvertedTexts, strings.Join(last.Lines, "\n  "))
}

// WaitForHitbox waits until a Color touch hitbox matching target (or label) is present and returns it.
func (rh *RadioHarness) WaitForHitbox(slot, targetOrLabel string, timeout ...time.Duration) RadioHitbox {
	rh.T.Helper()
	limit := 8 * time.Second
	if len(timeout) > 0 && timeout[0] > 0 {
		limit = timeout[0]
	}
	deadline := time.Now().Add(limit)
	var last []RadioHitbox
	for time.Now().Before(deadline) {
		last = rh.Hitboxes(slot)
		for _, hb := range last {
			if hb.Target == targetOrLabel || hb.Label == targetOrLabel {
				return hb
			}
		}
		for _, hb := range last {
			if strings.Contains(hb.Target, targetOrLabel) || strings.Contains(hb.Label, targetOrLabel) {
				return hb
			}
		}
		time.Sleep(45 * time.Millisecond)
	}
	var avail []string
	for _, hb := range last {
		avail = append(avail, fmt.Sprintf("%q(label=%q)", hb.Target, hb.Label))
	}
	snap := rh.Screen(slot)
	rh.T.Fatalf("Handset %s: timed out after %s waiting for touch hitbox %q\nAvailable hitboxes: %s\nScreen lines:\n  %s",
		slot, limit, targetOrLabel, strings.Join(avail, ", "), strings.Join(snap.Lines, "\n  "))
	return RadioHitbox{}
}

// Tap clicks a Color touchscreen button by exact or substring target/label via the real DOM hitbox
// (so Playwright traces & videos show exact touch cursor actions!).
func (rh *RadioHarness) Tap(slot, targetOrLabel string) {
	rh.T.Helper()
	hb := rh.WaitForHitbox(slot, targetOrLabel)
	exactSel := fmt.Sprintf(`button[data-etx-hit=%q][data-etx-target=%q]`, slot, hb.Target)
	loc := rh.Page.Locator(exactSel).First()
	if cnt, err := loc.Count(); err == nil && cnt > 0 {
		if err := loc.Click(playwright.LocatorClickOptions{Force: playwright.Bool(true)}); err == nil {
			_, _ = rh.Page.Evaluate(`(s) => window.__etxE2E && window.__etxE2E.pushEvent(s, 0, null)`, slot)
			return
		}
	}
	// Fallback to direct center-coordinate TOUCH_FIRST + TOUCH_TAP through bridge.
	cx := hb.X + hb.W/2
	cy := hb.Y + hb.H/2
	rh.PushTouch(slot, "TOUCH_FIRST", map[string]any{"x": cx, "y": cy})
	rh.PushTouch(slot, "TOUCH_TAP", map[string]any{"x": cx, "y": cy})
}

// Swipe dispatches a realistic touch swipe gesture ("left", "right", "up", "down") on a Color handset.
func (rh *RadioHarness) Swipe(slot, direction string) {
	rh.T.Helper()
	startX, startY := 240, 145
	endX, endY := 240, 145
	touchBreak := map[string]any{}
	switch strings.ToLower(direction) {
	case "left":
		startX, endX = 360, 120
		touchBreak["swipeLeft"] = true
	case "right":
		startX, endX = 120, 360
		touchBreak["swipeRight"] = true
	case "up":
		startY, endY = 215, 75
		touchBreak["swipeUp"] = true
	case "down":
		startY, endY = 75, 215
		touchBreak["swipeDown"] = true
	default:
		rh.T.Fatalf("unsupported swipe direction %q", direction)
	}
	touchBreak["x"] = endX
	touchBreak["y"] = endY
	rh.PushTouch(slot, "TOUCH_FIRST", map[string]any{"x": startX, "y": startY})
	rh.PushTouch(slot, "TOUCH_SLIDE", map[string]any{"x": (startX + endX) / 2, "y": (startY + endY) / 2})
	rh.PushTouch(slot, "TOUCH_BREAK", touchBreak)
}

// PushEvent dispatches an EdgeTX virtual key event ("NEXT", "PREV", "ENTER", "ENTER_LONG", "EXIT", "NEXT_PAGE", "PREV_PAGE").
func (rh *RadioHarness) PushEvent(slot, evName string) {
	rh.T.Helper()
	if _, err := rh.Page.Evaluate(`([s, ev]) => window.__etxE2E.pushEvent(s, ev, null)`, []any{slot, evName}); err != nil {
		rh.T.Fatalf("Handset %s PushEvent(%s) failed: %v", slot, evName, err)
	}
}

// PushTouch dispatches an EdgeTX touch event with coordinates/swipe flags.
func (rh *RadioHarness) PushTouch(slot, evName string, touch map[string]any) {
	rh.T.Helper()
	if _, err := rh.Page.Evaluate(`([s, ev, t]) => window.__etxE2E.pushEvent(s, ev, t)`, []any{slot, evName, touch}); err != nil {
		rh.T.Fatalf("Handset %s PushTouch(%s) failed: %v", slot, evName, err)
	}
}

// WheelNext steps the scroll roller clockwise (EVT_VIRTUAL_NEXT) n times.
func (rh *RadioHarness) WheelNext(slot string, steps ...int) {
	rh.T.Helper()
	n := 1
	if len(steps) > 0 && steps[0] > 0 {
		n = steps[0]
	}
	for i := 0; i < n; i++ {
		rh.PushEvent(slot, "NEXT")
	}
}

// WheelPrev steps the scroll roller counter-clockwise (EVT_VIRTUAL_PREV) n times.
func (rh *RadioHarness) WheelPrev(slot string, steps ...int) {
	rh.T.Helper()
	n := 1
	if len(steps) > 0 && steps[0] > 0 {
		n = steps[0]
	}
	for i := 0; i < n; i++ {
		rh.PushEvent(slot, "PREV")
	}
}

func (rh *RadioHarness) Enter(slot string)     { rh.T.Helper(); rh.PushEvent(slot, "ENTER") }
func (rh *RadioHarness) EnterLong(slot string) { rh.T.Helper(); rh.PushEvent(slot, "ENTER_LONG") }
func (rh *RadioHarness) Exit(slot string)      { rh.T.Helper(); rh.PushEvent(slot, "EXIT") }
func (rh *RadioHarness) PageNext(slot string)  { rh.T.Helper(); rh.PushEvent(slot, "NEXT_PAGE") }
func (rh *RadioHarness) PagePrev(slot string)  { rh.T.Helper(); rh.PushEvent(slot, "PREV_PAGE") }

// SetSwitch sets a physical switch ("sa".."sh") to an EdgeTX channel value (-1024, 0, +1024).
func (rh *RadioHarness) SetSwitch(slot, swID string, val int) {
	rh.T.Helper()
	if _, err := rh.Page.Evaluate(`([s, sw, v]) => window.__etxE2E.setSwitch(s, sw, v)`, []any{slot, swID, val}); err != nil {
		rh.T.Fatalf("Handset %s SetSwitch(%s=%d) failed: %v", slot, swID, val, err)
	}
}

// SetLogicalSwitch sets EdgeTX Logical Switch L01..L16 (lsNum 1..16) on or off.
func (rh *RadioHarness) SetLogicalSwitch(slot string, lsNum int, on bool) {
	rh.T.Helper()
	if _, err := rh.Page.Evaluate(`([s, n, on]) => window.__etxE2E.setLogicalSwitch(s, n, on)`, []any{slot, lsNum, on}); err != nil {
		rh.T.Fatalf("Handset %s SetLogicalSwitch(L%02d=%v) failed: %v", slot, lsNum, on, err)
	}
}

// SetArmed sets or clears the CH5 arm lock on slot (disabling background sim auto-arm override).
func (rh *RadioHarness) SetArmed(slot string, armed bool) {
	rh.T.Helper()
	if _, err := rh.Page.Evaluate(`([s, a]) => window.__etxE2E.setArmed(s, a)`, []any{slot, armed}); err != nil {
		rh.T.Fatalf("Handset %s SetArmed(%v) failed: %v", slot, armed, err)
	}
}

// SetLinkOffline simulates a Backpack Wi-Fi / server link drop or recovery on slot.
func (rh *RadioHarness) SetLinkOffline(slot string, offline bool) {
	rh.T.Helper()
	if _, err := rh.Page.Evaluate(`([s, off]) => window.__etxE2E.setLinkOffline(s, off)`, []any{slot, offline}); err != nil {
		rh.T.Fatalf("Handset %s SetLinkOffline(%v) failed: %v", slot, offline, err)
	}
}

// ReopenApp simulates exiting and relaunching SlapRF.lua on slot (preserving SD card files)
// and returns the immediate first-frame text snapshot to guard against stale previous-screen flash.
func (rh *RadioHarness) ReopenApp(slot string) ReopenResult {
	rh.T.Helper()
	raw, err := rh.Page.Evaluate(`(s) => JSON.stringify(window.__etxE2E.reopenApp(s))`, slot)
	if err != nil {
		rh.T.Fatalf("Handset %s ReopenApp() failed: %v", slot, err)
	}
	var res ReopenResult
	str, _ := raw.(string)
	if err := json.Unmarshal([]byte(str), &res); err != nil {
		rh.T.Fatalf("Handset %s ReopenApp() unmarshal failed: %v", slot, err)
	}
	return res
}

// AdvanceClock fast-forwards slot's EdgeTX virtual clock by d and immediately steps a Lua frame.
func (rh *RadioHarness) AdvanceClock(slot string, d time.Duration) {
	rh.T.Helper()
	ms := d.Milliseconds()
	if _, err := rh.Page.Evaluate(`([s, ms]) => window.__etxE2E.advanceClockMs(s, ms)`, []any{slot, ms}); err != nil {
		rh.T.Fatalf("Handset %s AdvanceClock(%s) failed: %v", slot, d, err)
	}
}

// PollNow triggers an immediate binary BFF HTTP poll and synchronous Lua frame step on slot.
func (rh *RadioHarness) PollNow(slot string) {
	rh.T.Helper()
	if _, err := rh.Page.Evaluate(`async (s) => await window.__etxE2E.pollNow(s)`, slot); err != nil {
		rh.T.Fatalf("Handset %s PollNow() failed: %v", slot, err)
	}
}

// ReadSDFile reads a virtual SD card file from slot ("A" or "B").
func (rh *RadioHarness) ReadSDFile(slot, path string) string {
	rh.T.Helper()
	raw, err := rh.Page.Evaluate(`([s, p]) => window.__etxE2E.readSdFile(s, p)`, []any{slot, path})
	if err != nil {
		rh.T.Fatalf("Handset %s ReadSDFile(%s) failed: %v", slot, path, err)
	}
	s, _ := raw.(string)
	return s
}

// WriteSDFile writes a virtual SD card file on slot ("A" or "B").
func (rh *RadioHarness) WriteSDFile(slot, path, content string) {
	rh.T.Helper()
	if _, err := rh.Page.Evaluate(`([s, p, c]) => window.__etxE2E.writeSdFile(s, p, c)`, []any{slot, path, content}); err != nil {
		rh.T.Fatalf("Handset %s WriteSDFile(%s) failed: %v", slot, path, err)
	}
}

// AppFrame returns the Playwright FrameLocator for the live SlapRF Web App iframe in SplitApp mode.
func (rh *RadioHarness) AppFrame() playwright.FrameLocator {
	rh.T.Helper()
	return rh.Page.FrameLocator(`[data-testid="etx-split-app-pane"] iframe`)
}

// HasHitbox returns true if targetOrLabel is currently among the exported Color touch hitboxes on slot.
func (rh *RadioHarness) HasHitbox(slot, targetOrLabel string) (RadioHitbox, bool) {
	rh.T.Helper()
	for _, hb := range rh.Hitboxes(slot) {
		if hb.Target == targetOrLabel || hb.Label == targetOrLabel {
			return hb, true
		}
	}
	for _, hb := range rh.Hitboxes(slot) {
		if strings.Contains(hb.Target, targetOrLabel) || strings.Contains(hb.Label, targetOrLabel) {
			return hb, true
		}
	}
	return RadioHitbox{}, false
}

// TapMenu taps a Color Main Menu tile by target (e.g. "MENU_RUN", "MENU_PROFILE") or label,
// automatically scrolling the 3-tile Carousel viewport via WheelNext/WheelPrev if off-screen.
func (rh *RadioHarness) TapMenu(slot, targetOrLabel string) {
	rh.T.Helper()
	// Wait briefly for the Main Menu to finish rendering at least one tile.
	deadline := time.Now().Add(6 * time.Second)
	for time.Now().Before(deadline) {
		if _, ok := rh.HasHitbox(slot, targetOrLabel); ok {
			rh.Tap(slot, targetOrLabel)
			return
		}
		if len(rh.Hitboxes(slot)) > 0 {
			break
		}
		time.Sleep(40 * time.Millisecond)
	}
	for i := 0; i < 12; i++ {
		if _, ok := rh.HasHitbox(slot, targetOrLabel); ok {
			rh.Tap(slot, targetOrLabel)
			return
		}
		rh.WheelNext(slot)
		time.Sleep(25 * time.Millisecond)
	}
	for i := 0; i < 12; i++ {
		if _, ok := rh.HasHitbox(slot, targetOrLabel); ok {
			rh.Tap(slot, targetOrLabel)
			return
		}
		rh.WheelPrev(slot)
		time.Sleep(25 * time.Millisecond)
	}
	rh.Tap(slot, targetOrLabel)
}

// TypeKeyboard types text on the Color virtual touch keyboard and taps KB_SUBMIT.
func (rh *RadioHarness) TypeKeyboard(slot, text string) {
	rh.T.Helper()
	rh.WaitForHitbox(slot, "KB_SUBMIT")
	for _, r := range text {
		if r == ' ' {
			rh.Tap(slot, "KB_SPACE")
			continue
		}
		keyTarget := "KEY_" + string(r)
		if _, ok := rh.HasHitbox(slot, keyTarget); !ok {
			if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') {
				// Exit symbols layer if active.
				if _, onSym := rh.HasHitbox(slot, "KEY_1"); onSym {
					rh.Tap(slot, "KB_SYM")
				}
				if _, ok2 := rh.HasHitbox(slot, keyTarget); !ok2 {
					rh.Tap(slot, "KB_CAPS")
				}
			} else {
				if _, onSym := rh.HasHitbox(slot, "KEY_1"); !onSym {
					rh.Tap(slot, "KB_SYM")
				}
			}
		}
		rh.Tap(slot, keyTarget)
	}
	rh.Tap(slot, "KB_SUBMIT")
}

// WaitUntil polls cond every 45ms until it returns true or timeout elapses.
func (rh *RadioHarness) WaitUntil(desc string, timeout time.Duration, cond func() bool) {
	rh.T.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(45 * time.Millisecond)
	}
	rh.T.Fatalf("timed out after %s waiting for %s", timeout, desc)
}

