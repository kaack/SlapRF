package edgetx

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

// TestLuaScriptsSyntaxWithFengari validates that every EdgeTX Lua script parses cleanly
// under Fengari (the exact Lua 5.3 VM used by EdgeTX Simulator), catching syntax errors
// and Lua's 200-local-variable limit per chunk.
func TestLuaScriptsSyntaxWithFengari(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not available in PATH")
	}
	fengariPath := filepath.Join("..", "..", "cmd", "edgetx-sim", "assets", "vendor", "fengari", "fengari-web.js")
	if _, err := os.Stat(fengariPath); err != nil {
		t.Skipf("fengari-web.js not found at %s", fengariPath)
	}

	var files []string
	files = append(files, "SlapRF.lua")
	entries, err := os.ReadDir("SlapRF")
	if err != nil {
		t.Fatalf("read SlapRF dir: %v", err)
	}
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".lua") {
			files = append(files, filepath.Join("SlapRF", e.Name()))
		}
	}

	js := `
const fs = require('fs');
global.window = global;
const fengari = require(process.argv[1]);
const L = fengari.lauxlib.luaL_newstate();
let failed = false;
for (const file of process.argv.slice(2)) {
  const src = fs.readFileSync(file);
  const status = fengari.lauxlib.luaL_loadbuffer(L, src, src.length, '@' + file);
  if (status !== 0) {
    const err = fengari.to_jsstring(fengari.lua.lua_tolstring(L, -1));
    console.error('SYNTAX ERROR in ' + file + ': ' + err);
    failed = true;
  }
  fengari.lua.lua_pop(L, 1);
}
if (failed) process.exit(1);
`
	args := append([]string{"-e", js, fengariPath}, files...)
	out, err := exec.Command("node", args...).CombinedOutput()
	if err != nil {
		t.Fatalf("Fengari Lua syntax check failed:\n%s\nerr=%v", string(out), err)
	}
}

// TestLuaDirectorRegressions guards against previously caught EdgeTX Lua bugs.
func TestLuaDirectorRegressions(t *testing.T) {
	for _, fname := range []string{"SlapRF/rd_color.lua", "SlapRF/rd_mono.lua"} {
		raw, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		src := string(raw)
		if strings.Contains(src, "st.phase = bit32.band(pt, 0x0F)") {
			t.Errorf("%s masks st.phase with 0x0F instead of 0x07 (corrupts phase when IsOpenQual bit 0x08 is set)", fname)
		}
		if !strings.Contains(src, "st.phase = bit32.band(pt, 0x07)") {
			t.Errorf("%s missing st.phase = bit32.band(pt, 0x07)", fname)
		}
		if !strings.Contains(src, "bit32.band(clkHi, 0x3F)") {
			t.Errorf("%s missing 14-bit clockSec mask (corrupts clock when raceLife bits 6..7 are set)", fname)
		}
	}

	rdColorRaw, err := os.ReadFile("SlapRF/rd_color.lua")
	if err != nil {
		t.Fatalf("read SlapRF/rd_color.lua: %v", err)
	}
	rdColor := string(rdColorRaw)

	// Regression: bit32.band(..., 0x0E) cleared bit 0 and skipped odd Flight Queue chunks.
	if regexp.MustCompile(`nextRaceQueuePollOffset\(\)\s*/\s*4\s*\)\s*,\s*0x0E`).MatchString(rdColor) {
		t.Errorf("rd_color.lua masks queue chunk index with 0x0E, which skips odd chunks")
	}

	// Regression: top-level locals referenced in drawColorUI must be declared before drawColorUI.
	drawIdx := strings.Index(rdColor, "local function drawColorUI(")
	if drawIdx < 0 {
		t.Fatalf("drawColorUI not found in rd_color.lua")
	}
	for _, sym := range []string{"local unifiedMode", "local switchViewReq", "local rosterEditSlot", "local queueEditSlot", "local ruleEdit", "local menuScroll", "local reviewHeatIdx", "local reviewRssiOpen"} {
		pos := strings.Index(rdColor, sym)
		if pos < 0 || pos > drawIdx {
			t.Errorf("rd_color.lua: %q must be declared before drawColorUI (pos=%d, drawIdx=%d)", sym, pos, drawIdx)
		}
	}

	// Regression: both Practice Director and Race Director must name the timing page "Track" (not "Timer").
	for _, fname := range []string{"SlapRF/pd_color.lua", "SlapRF/rd_color.lua"} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		s := string(b)
		if !strings.Contains(s, `"Track"`) {
			t.Errorf("%s missing Track page/menu label", fname)
		}
		if strings.Contains(s, `"Timer"`) {
			t.Errorf("%s still contains legacy Timer label", fname)
		}
		// Regression: cycleWheel filters by b.inActiveList (not b.inList).
		if strings.Contains(s, "inList =") {
			t.Errorf("%s uses wrong button field 'inList =' instead of 'inActiveList =' (breaks jog-wheel navigation inside active lists)", fname)
		}
		// Regression: ruleEdit ENTER commit must include scopeShift so per-timer overrides don't overwrite All Timers.
		if strings.Contains(s, "sendCmd(K.CMD_RACE_TRACK_RULE, re.val, 1,") || strings.Contains(s, "sendCmd(K.CMD_PRAC_MIN_LAP, re.val,") {
			t.Errorf("%s commits ruleEdit without scopeShift (overwrites track-wide rules instead of scoped timer)", fname)
		}
	}

	// Regression: color apps use C_BAD/C_BAD_BG (not undefined C_DANGER) and ui_prim uses drawMultiColorDot/drawPilotDot.
	for _, fname := range []string{"SlapRF/boot_color.lua", "SlapRF/rd_color.lua", "SlapRF/pd_color.lua", "SlapRF/ui_sig.lua"} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		s := string(b)
		for _, bad := range []string{"C_DANGER", "drawMultiDot", "drawLedDot"} {
			if strings.Contains(s, bad) {
				t.Errorf("%s references undefined symbol %q", fname, bad)
			}
		}
	}

	// Regression: keepFocus=true on inline row child buttons so tapping toggle/queue/away doesn't move chevron.
	if !strings.Contains(rdColor, "keepFocus = true") {
		t.Errorf("rd_color.lua missing keepFocus = true on row child touch buttons")
	}

	// Regression: Level 3 RSSI Viewer/Editor is single-pilot (no 4-seat PICK_SEAT_ bar) and uses 0-LVGL-op drawPixelLine.
	if strings.Contains(rdColor, `"PICK_SEAT_"`) {
		t.Errorf("rd_color.lua still contains multi-pilot PICK_SEAT_ tab bar in Level 3 RSSI Viewer/Editor")
	}
	if !strings.Contains(rdColor, "drawPixelLine(") {
		t.Errorf("rd_color.lua missing 0-LVGL-op drawPixelLine for RSSI chart")
	}

	// Regression: on LINK_OK reconnect after a server restart, all color & mono apps must re-hydrate caches / server state.
	for _, fname := range []string{
		"SlapRF/rd_color.lua", "SlapRF/pd_color.lua", "SlapRF/rp_color.lua", "SlapRF/pp_color.lua",
		"SlapRF/rd_mono.lua", "SlapRF/pd_mono.lua", "SlapRF/rp_mono.lua", "SlapRF/pp_mono.lua",
	} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		if !strings.Contains(string(b), "Re-hydrate") {
			t.Errorf("%s missing reconnect rehydration", fname)
		}
	}

	// Regression: boot_color.lua and boot_mono.lua must use exact backend opcodes 0x31 (DIR_SELECT_RACE) and 0x33 (DIR_SELECT_PRAC).
	for _, fname := range []string{"SlapRF/boot_color.lua", "SlapRF/boot_mono.lua"} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		s := string(b)
		if !strings.Contains(s, "CMD_DIR_SELECT_RACE  = 0x31") || !strings.Contains(s, "CMD_DIR_SELECT_PRAC  = 0x33") {
			t.Errorf("%s has wrong CMD_DIR_SELECT_RACE/PRAC opcodes (must be 0x31 and 0x33)", fname)
		}
	}

	// Regression: all 4 mono apps must support DIR <-> PILOT role switching via switchViewReq.
	for _, tc := range []struct {
		file string
		tok  string
	}{
		{"SlapRF/rd_mono.lua", "SWITCH_TO_PILOT"},
		{"SlapRF/pd_mono.lua", "SWITCH_TO_PILOT"},
		{"SlapRF/rp_mono.lua", "SWITCH_TO_DIR"},
		{"SlapRF/pp_mono.lua", "SWITCH_TO_DIR"},
	} {
		b, err := os.ReadFile(tc.file)
		if err != nil {
			t.Fatalf("read %s: %v", tc.file, err)
		}
		if !strings.Contains(string(b), tc.tok) {
			t.Errorf("%s missing role switcher token %q", tc.file, tc.tok)
		}
	}
}
