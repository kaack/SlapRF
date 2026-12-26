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

	// Regression: color apps use C_BAD/C_BAD_BG (not undefined C_DANGER), ui_prim uses drawMultiColorDot/drawPilotDot,
	// and drawTinyBtnGlyph takes 4 args (cx, cy, kind, col).
	for _, fname := range []string{"SlapRF/boot_color.lua", "SlapRF/rd_color.lua", "SlapRF/pd_color.lua", "SlapRF/ui_sig.lua", "SlapRF/ui_laps.lua"} {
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
		if regexp.MustCompile(`drawTinyBtnGlyph\([^)]*,[^)]*,[^)]*,[^)]*,`).MatchString(s) {
			t.Errorf("%s calls drawTinyBtnGlyph with >4 args (expected cx, cy, kind, col)", fname)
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

	// Regression: all modal body lines (my + 50..78) across Color apps must use uniform C_TEXT + SMLSIZE (never C_TEXT2/C_MUTED/BOLD mismatch).
	modalBodyRe := regexp.MustCompile(`lcd\.drawText\(mx \+ \d+, my \+ (5[0-9]|7[0-9]),[^\n]*(C_MUTED|C_TEXT2|BOLD)`)
	for _, fname := range []string{
		"SlapRF/boot_color.lua", "SlapRF/rd_color.lua", "SlapRF/pd_color.lua", "SlapRF/rp_color.lua", "SlapRF/pp_color.lua", "SlapRF/ui_laps.lua",
	} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		if m := modalBodyRe.FindString(string(b)); m != "" {
			t.Errorf("%s has mismatched modal body text style (must use C_TEXT + SMLSIZE): %s", fname, m)
		}
	}

	// Regression: catch any Lua local function called before its declaration (without prior `local <name>` forward-decl),
	// which causes `attempt to call a nil value (global '<name>')` at runtime (e.g. seekHistBase -> pushCRSF).
	localFnRe := regexp.MustCompile(`^local function ([A-Za-z_][A-Za-z0-9_]*)\s*\(`)
	for _, fname := range []string{
		"SlapRF.lua",
		"SlapRF/ui_prim.lua", "SlapRF/ui_net.lua", "SlapRF/ui_sig.lua", "SlapRF/ui_laps.lua",
		"SlapRF/boot_color.lua", "SlapRF/rd_color.lua", "SlapRF/pd_color.lua", "SlapRF/rp_color.lua", "SlapRF/pp_color.lua",
		"SlapRF/boot_mono.lua", "SlapRF/rd_mono.lua", "SlapRF/pd_mono.lua", "SlapRF/rp_mono.lua", "SlapRF/pp_mono.lua",
	} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		lines := strings.Split(string(b), "\n")
		for idx, ln := range lines {
			m := localFnRe.FindStringSubmatch(ln)
			if len(m) < 2 {
				continue
			}
			fnName := m[1]
			// Check if any earlier top-level/body line calls fnName(...) without a prior `local fnName` forward decl
			fwdRe := regexp.MustCompile(`\blocal\s+` + regexp.QuoteMeta(fnName) + `\b`)
			callRe := regexp.MustCompile(`(^|[^A-Za-z0-9_.:])` + regexp.QuoteMeta(fnName) + `\s*\(`)
			hasFwd := false
			for j := 0; j < idx; j++ {
				trimmed := strings.TrimSpace(lines[j])
				if strings.HasPrefix(trimmed, "--") {
					continue
				}
				if codeIdx := strings.Index(trimmed, "--"); codeIdx >= 0 {
					trimmed = trimmed[:codeIdx]
				}
				if fwdRe.MatchString(trimmed) {
					hasFwd = true
					break
				}
				if callRe.MatchString(trimmed) {
					t.Errorf("%s:%d calls local function %s() before its declaration on line %d (missing `local %s` forward declaration)", fname, j+1, fnName, idx+1, fnName)
				}
			}
			_ = hasFwd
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

	// Regression: EdgeTX 2.7 (Lua 5.2.2) triggers LUA_HOOKCOUNT -> lua_yield after 50ms of script execution,
	// which corrupts OP_CALL stack slots ("?:0: attempt to call a nil value") if loadScript() is wrapped in
	// a helper function or followed by function calls in the same stage tick.
	slapMainRaw, err := os.ReadFile("SlapRF.lua")
	if err != nil {
		t.Fatalf("read SlapRF.lua: %v", err)
	}
	slapMain := string(slapMainRaw)
	if strings.Contains(slapMain, "local function loadColorChunk") {
		t.Errorf("SlapRF.lua must inline loadScript() at the end of each stage (no loadColorChunk wrapper) to avoid Lua 5.2.2 LUA_HOOKCOUNT OP_CALL yield bug")
	}
	for idx, lines := 0, strings.Split(slapMain, "\n"); idx < len(lines); idx++ {
		if strings.Contains(lines[idx], "loadScript(") && !strings.HasPrefix(strings.TrimSpace(lines[idx]), "--") {
			// Scan until `return 0` in this stage: no function calls allowed except `tostring(err)` on the error branch.
			for j := idx + 1; j < len(lines) && j <= idx+6; j++ {
				tr := strings.TrimSpace(lines[j])
				if tr == "return 0" {
					break
				}
				cleaned := strings.ReplaceAll(tr, "tostring(err)", "")
				if regexp.MustCompile(`[A-Za-z0-9_]\s*\(`).MatchString(cleaned) {
					t.Errorf("SlapRF.lua:%d executes a function call after loadScript() before returning (triggers Lua 5.2.2 LUA_HOOKCOUNT yield bug): %s", j+1, tr)
				}
			}
		}
	}

	// Regression: Color LCD apps must never use 9px TINSIZE (mushy/illegible on 480x272 RGB565);
	// use pre-rendered bold micro-label word sprites or SMLSIZE/BOLD instead.
	for _, fname := range []string{
		"SlapRF/ui_prim.lua", "SlapRF/ui_net.lua", "SlapRF/ui_sig.lua", "SlapRF/ui_laps.lua",
		"SlapRF/boot_color.lua", "SlapRF/rd_color.lua", "SlapRF/pd_color.lua", "SlapRF/rp_color.lua", "SlapRF/pp_color.lua",
	} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		if strings.Contains(string(b), "TINSIZE") {
			t.Errorf("%s uses 9px TINSIZE on Color LCD (forbidden; use bold word sprites or SMLSIZE/BOLD)", fname)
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

	// Regression: Monochrome Signals and Monochrome Track Rules must use enterable/exitable editing
	// (never ENTER-cycling monoEditMode or legacy unscoped CMD_PRAC_MIN_LAP commits).
	sigRaw, err := os.ReadFile("SlapRF/ui_sig.lua")
	if err != nil {
		t.Fatalf("read SlapRF/ui_sig.lua: %v", err)
	}
	if strings.Contains(string(sigRaw), "monoEditMode") || !strings.Contains(string(sigRaw), "monoEntered") {
		t.Errorf("ui_sig.lua must use monoFocus + monoEntered enterable/exitable pills instead of ENTER-cycling monoEditMode")
	}
	for _, fname := range []string{"SlapRF/rd_mono.lua", "SlapRF/pd_mono.lua"} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		s := string(b)
		if !strings.Contains(s, "drawDottedEditBoxMono") || strings.Contains(s, "sendCmd(K.CMD_PRAC_MIN_LAP") {
			t.Errorf("%s must use enterable/exitable scoped ruleEdit with drawDottedEditBoxMono", fname)
		}
	}

	// Regression: Open Qualifier heat number extraction in rp_color.lua and rp_mono.lua must match
	// "^OQ%-H(%d+)$" (never bare "H(%d+)$", which rewrites structured Q1-H1 / Q2-H1 labels to HEAT 1).
	for _, fname := range []string{"SlapRF/rp_color.lua", "SlapRF/rp_mono.lua"} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		s := string(b)
		if strings.Contains(s, `"H(%d+)$"`) || !strings.Contains(s, `"^OQ%-H(%d+)$"`) {
			t.Errorf("%s must match Open Qualifier heats via ^OQ%%-H(%%d+)$ instead of bare H(%%d+)$", fname)
		}
	}

	// Regression: Emergency Stop switch callback in rd_color.lua and rd_mono.lua must pass bypassLock=true
	// so physical/logical E-Stop switches always fire even while CH5 is armed.
	for _, fname := range []string{"SlapRF/rd_color.lua", "SlapRF/rd_mono.lua"} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		s := string(b)
		if strings.Contains(s, `sendCmd(K.CMD_RACE_ESTOP, 0, 0, "EMERGENCY STOP!", false)`) {
			t.Errorf("%s passes bypassLock=false on CMD_RACE_ESTOP (blocks Emergency Stop switch while armed!)", fname)
		}
		if !strings.Contains(s, `sendCmd(K.CMD_RACE_ESTOP, 0, 0, "EMERGENCY STOP!", true)`) {
			t.Errorf("%s missing bypassLock=true on CMD_RACE_ESTOP switch handler", fname)
		}
	}

	// Regression: ui_laps.lua pillCnt must count hasBest alongside hasTop/hasClear so async 0xFE split
	// packets inserting LAPS_BEST_PILL do not shift focusIdx off the active lap row onto LAPS_TABLE.
	lapsRaw, err := os.ReadFile("SlapRF/ui_laps.lua")
	if err != nil {
		t.Fatalf("read SlapRF/ui_laps.lua: %v", err)
	}
	if !strings.Contains(string(lapsRaw), "(hasBest and 1 or 0)") {
		t.Errorf("ui_laps.lua pillCnt must include (hasBest and 1 or 0) to preserve lap row focus when BEST pill appears")
	}
}

// TestLuaRuntimeTestsWithFengari dynamically discovers every tools/edgetx/tests/*_test.lua
// file and runs each one in its own isolated Fengari Lua 5.3 VM with tests/harness.lua
// pre-loaded. This gives full Lua syntax highlighting, accurate file:line stack traces,
// and per-file Go subtests without embedding Lua code inside Go strings.
func TestLuaRuntimeTestsWithFengari(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not available in PATH")
	}
	fengariPath := filepath.Join("..", "..", "cmd", "edgetx-sim", "assets", "vendor", "fengari", "fengari-web.js")
	if _, err := os.Stat(fengariPath); err != nil {
		t.Skipf("fengari-web.js not found at %s", fengariPath)
	}

	testFiles, err := filepath.Glob(filepath.Join("tests", "*_test.lua"))
	if err != nil {
		t.Fatalf("glob tests/*_test.lua: %v", err)
	}
	if len(testFiles) == 0 {
		t.Fatalf("no Lua test files found in tools/edgetx/tests/*_test.lua")
	}

	const runnerJS = `
const fs = require('fs');
global.window = global;
const fengari = require(process.argv[1]);
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;

const L = lauxlib.luaL_newstate();
lualib.luaL_openlibs(L);

lua.lua_pushcfunction(L, function(L) {
  const reqPath = to_jsstring(lauxlib.luaL_checkstring(L, 1));
  const rel = reqPath.replace(/^\/SCRIPTS\/TOOLS\//, '');
  if (!fs.existsSync(rel)) {
    lua.lua_pushnil(L);
    return 1;
  }
  const src = fs.readFileSync(rel, 'utf8');
  lua.lua_pushstring(L, to_luastring(src));
  return 1;
});
lua.lua_setglobal(L, to_luastring('__HOST_READ'));

lua.lua_pushcfunction(L, function(L) {
  const reqPath = to_jsstring(lauxlib.luaL_checkstring(L, 1));
  const rel = reqPath.replace(/^\/SCRIPTS\/TOOLS\//, '');
  if (!fs.existsSync(rel)) {
    lua.lua_pushnil(L);
    return 1;
  }
  const buf = fs.readFileSync(rel);
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    lua.lua_pushnil(L);
    return 1;
  }
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  lua.lua_pushinteger(L, w);
  lua.lua_pushinteger(L, h);
  return 2;
});
lua.lua_setglobal(L, to_luastring('__HOST_BITMAP_SIZE'));

for (const file of process.argv.slice(2)) {
  const src = fs.readFileSync(file);
  if (lauxlib.luaL_loadbuffer(L, src, src.length, '@' + file) !== 0) {
    console.error('LOAD ERROR in ' + file + ':', to_jsstring(lua.lua_tolstring(L, -1)));
    process.exit(1);
  }
  if (lua.lua_pcall(L, 0, 0, 0) !== 0) {
    console.error('RUNTIME ERROR in ' + file + ':', to_jsstring(lua.lua_tolstring(L, -1)));
    process.exit(1);
  }
}
if (lauxlib.luaL_dostring(L, to_luastring('if runTests then runTests() end')) !== 0) {
  console.error(to_jsstring(lua.lua_tolstring(L, -1)));
  process.exit(1);
}
`
	harnessPath := filepath.Join("tests", "harness.lua")
	for _, tf := range testFiles {
		tf := tf
		t.Run(filepath.Base(tf), func(t *testing.T) {
			out, err := exec.Command("node", "-e", runnerJS, fengariPath, harnessPath, tf).CombinedOutput()
			if err != nil {
				t.Fatalf("Fengari Lua test %s failed:\n%s\nerr=%v", tf, string(out), err)
			}
		})
	}
}
