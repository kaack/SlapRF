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
	for _, fname := range []string{"SlapRF/rd_color.lua", "SlapRF/mrd_run.lua"} {
		raw, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		src := string(raw)
		if strings.Contains(src, "phase = bit32.band(pt, 0x0F)") {
			t.Errorf("%s masks phase with 0x0F instead of 0x07 (corrupts phase when IsOpenQual bit 0x08 is set)", fname)
		}
		if !strings.Contains(src, "phase = bit32.band(pt, 0x07)") {
			t.Errorf("%s missing phase = bit32.band(pt, 0x07)", fname)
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

	// Regression: CRSF 0x2B PARAMETER_SETTINGS_ENTRY fieldType is at d[6] (d[5] is parentFolder=0).
	mbClaimRaw, err := os.ReadFile("SlapRF/mb_claim.lua")
	if err != nil {
		t.Fatalf("read SlapRF/mb_claim.lua: %v", err)
	}
	mbClaim := string(mbClaimRaw)
	if strings.Contains(mbClaim, "bit32.band(d[5] or 0, 0x7F)") || !strings.Contains(mbClaim, "bit32.band(d[6] or 0, 0x7F)") {
		t.Errorf("mb_claim.lua must read CRSF 0x2B fieldType from d[6] (not d[5] parentFolder)")
	}

	// Regression: on LINK_OK reconnect after a server restart, all color & mono apps must re-hydrate caches / server state.
	for _, fname := range []string{
		"SlapRF/rd_color.lua", "SlapRF/pd_color.lua", "SlapRF/rp_color.lua", "SlapRF/pp_color.lua",
		"SlapRF/mrd_run.lua", "SlapRF/mpd_run.lua", "SlapRF/mr_run.lua", "SlapRF/mp_run.lua",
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
	allLuaFiles := []string{"SlapRF.lua"}
	if modFiles, gErr := filepath.Glob(filepath.Join("SlapRF", "*.lua")); gErr == nil {
		allLuaFiles = append(allLuaFiles, modFiles...)
	}
	for _, fname := range allLuaFiles {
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

	// Regression: boot_color.lua and mb_boot.lua must use exact backend opcodes 0x31 (DIR_SELECT_RACE) and 0x33 (DIR_SELECT_PRAC).
	{
		b, err := os.ReadFile("SlapRF/boot_color.lua")
		if err != nil {
			t.Fatalf("read SlapRF/boot_color.lua: %v", err)
		}
		s := string(b)
		if !strings.Contains(s, "CMD_DIR_SELECT_RACE  = 0x31") || !strings.Contains(s, "CMD_DIR_SELECT_PRAC  = 0x33") {
			t.Errorf("SlapRF/boot_color.lua has wrong CMD_DIR_SELECT_RACE/PRAC opcodes (must be 0x31 and 0x33)")
		}
	}
	{
		b, err := os.ReadFile("SlapRF/mb_boot.lua")
		if err != nil {
			t.Fatalf("read SlapRF/mb_boot.lua: %v", err)
		}
		s := string(b)
		if !strings.Contains(s, "0x31") || !strings.Contains(s, "0x33") {
			t.Errorf("SlapRF/mb_boot.lua missing DIR_SELECT_RACE (0x31) / DIR_SELECT_PRAC (0x33) opcodes")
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
	// Regression: Both Color LCD and Monochrome must use "bt" (staggered 1 module per tick with zero post-loadScript
	// calls in the same tick) so EdgeTX compiles & caches stripped .luac bytecode during the boot splash screen.
	if !strings.Contains(slapMain, `loadScript("/SCRIPTS/TOOLS/SlapRF/ldr_color.lua", "bt")`) {
		t.Errorf(`SlapRF.lua must load ldr_color.lua with "bt" so ldr_color.luac is cached`)
	}
	if !strings.Contains(slapMain, `loadScript("/SCRIPTS/TOOLS/SlapRF/" .. cPg .. ".lua", "bt")`) {
		t.Errorf(`SlapRF.lua must load Monochrome sub-pages with "bt" so EdgeTX caches stripped .luac bytecode on Boxer`)
	}
	ldrRaw, err := os.ReadFile("SlapRF/ldr_color.lua")
	if err != nil {
		t.Fatalf("read SlapRF/ldr_color.lua: %v", err)
	}
	ldrSrc := string(ldrRaw)
	if strings.Contains(ldrSrc, `"btx"`) {
		t.Errorf(`SlapRF/ldr_color.lua must use "bt" (never "btx") so Color .luac bytecode is precompiled & cached`)
	}
	for _, appMod := range []string{"pp_color", "rp_color", "pd_color", "rd_color"} {
		if !strings.Contains(ldrSrc, `"`+appMod+`"`) {
			t.Errorf("SlapRF/ldr_color.lua must precompile %s.luac during splash when missing", appMod)
		}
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

	// Regression: all 4 mono apps must support DIR <-> PILOT role switching.
	for _, tc := range []struct {
		file string
		tok  string
	}{
		{"SlapRF/mrd_menu.lua", "SWITCH_TO_PILOT"},
		{"SlapRF/mpd_run.lua", "SWITCH_TO_PILOT"},
		{"SlapRF/mr_run.lua", "SWITCH_TO_DIR"},
		{"SlapRF/mp_run.lua", "SWITCH_TO_DIR"},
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
	for _, sigFile := range []string{"SlapRF/ui_sig.lua", "SlapRF/m_sig.lua"} {
		sigRaw, sErr := os.ReadFile(sigFile)
		if sErr != nil {
			t.Fatalf("read %s: %v", sigFile, sErr)
		}
		if strings.Contains(string(sigRaw), "monoEditMode") || !strings.Contains(string(sigRaw), "monoEntered") {
			t.Errorf("%s must use monoFocus + monoEntered enterable/exitable pills instead of ENTER-cycling monoEditMode", sigFile)
		}
	}
	for _, fname := range []string{"SlapRF/mrd_trk.lua", "SlapRF/mpd_trk.lua"} {
		b, rErr := os.ReadFile(fname)
		if rErr != nil {
			t.Fatalf("read %s: %v", fname, rErr)
		}
		s := string(b)
		if !strings.Contains(s, "M.dotBox") || strings.Contains(s, "sendCmd(K.CMD_PRAC_MIN_LAP") {
			t.Errorf("%s must use enterable/exitable scoped ruleEdit with M.dotBox", fname)
		}
	}

	// Regression: Open Qualifier heat number extraction in rp_color.lua and mr_qst.lua must match
	// "^OQ%-H(%d+)$" (never bare "H(%d+)$", which rewrites structured Q1-H1 / Q2-H1 labels to HEAT 1).
	for _, fname := range []string{"SlapRF/rp_color.lua", "SlapRF/mr_qst.lua"} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		s := string(b)
		if strings.Contains(s, `"H(%d+)$"`) || !strings.Contains(s, `"^OQ%-H(%d+)$"`) {
			t.Errorf("%s must match Open Qualifier heats via ^OQ%%-H(%%d+)$ instead of bare H(%%d+)$", fname)
		}
	}

	// Regression: Emergency Stop switch callback in rd_color.lua and mrd_run.lua/mrd_menu.lua must pass bypassLock=true
	// so physical/logical E-Stop switches always fire even while armed.
	{
		b, err := os.ReadFile("SlapRF/rd_color.lua")
		if err != nil {
			t.Fatalf("read SlapRF/rd_color.lua: %v", err)
		}
		s := string(b)
		if strings.Contains(s, `sendCmd(K.CMD_RACE_ESTOP, 0, 0, "EMERGENCY STOP!", false)`) {
			t.Errorf("SlapRF/rd_color.lua passes bypassLock=false on CMD_RACE_ESTOP (blocks Emergency Stop switch while armed!)")
		}
		if !strings.Contains(s, `sendCmd(K.CMD_RACE_ESTOP, 0, 0, "EMERGENCY STOP!", true)`) {
			t.Errorf("SlapRF/rd_color.lua missing bypassLock=true on CMD_RACE_ESTOP switch handler")
		}
	}
	for _, fname := range []string{"SlapRF/mrd_run.lua", "SlapRF/mrd_menu.lua"} {
		b, err := os.ReadFile(fname)
		if err != nil {
			t.Fatalf("read %s: %v", fname, err)
		}
		if !strings.Contains(string(b), `M.send(0x12, 0, 0, "EMERGENCY STOP!", nil, true, true)`) {
			t.Errorf("%s missing bypass=true on E-Stop (0x12) switch handler", fname)
		}
	}

	// Regression: match cmd/edgetx-sim validateEdgeTXLua52 static lint so no script ever trips the simulator's
	// BOLD + TINSIZE/SMLSIZE/MIDSIZE/DBLSIZE/XXLSIZE line check.
	strLitRe := regexp.MustCompile(`"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'`)
	boldSizeRe1 := regexp.MustCompile(`\b(TINSIZE|SMLSIZE|MIDSIZE|DBLSIZE|XXLSIZE)\b[^;\n]*(\+|,)\s*[^;\n]*\bBOLD\b`)
	boldSizeRe2 := regexp.MustCompile(`\bBOLD\b[^;\n]*(\+|,)\s*[^;\n]*\b(TINSIZE|SMLSIZE|MIDSIZE|DBLSIZE|XXLSIZE)\b`)
	for _, fname := range allLuaFiles {
		b, rErr := os.ReadFile(fname)
		if rErr != nil {
			t.Fatalf("read %s: %v", fname, rErr)
		}
		for idx, rawLn := range strings.Split(string(b), "\n") {
			ln := strLitRe.ReplaceAllString(rawLn, `""`)
			if cIdx := strings.Index(ln, "--"); cIdx >= 0 {
				ln = ln[:cIdx]
			}
			if boldSizeRe1.MatchString(ln) || boldSizeRe2.MatchString(ln) {
				t.Errorf("%s:%d combines BOLD with size flag on one statement (trips cmd/edgetx-sim linter / shifts Color LCD font enum): %s", fname, idx+1, rawLn)
			}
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

// TestMonoScriptsFitBoxerRAMBudget guards against STM32F407 (RadioMaster Boxer / Zorro / TX12,
// 192 KB total SRAM without external SDRAM) "not enough memory" crashes on first boot (when no
// pre-compiled .luac exists on SD card and EdgeTX must compile .lua source in ~56-64 KB free heap)
// as well as during Page-On-Demand sub-module swaps while an app shell is already resident.
func TestMonoScriptsFitBoxerRAMBudget(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not available in PATH")
	}
	fengariPath := filepath.Join("..", "..", "cmd", "edgetx-sim", "assets", "vendor", "fengari", "fengari-web.js")
	if _, err := os.Stat(fengariPath); err != nil {
		t.Skipf("fengari-web.js not found at %s", fengariPath)
	}

	luaminHelperPath := filepath.Join("..", "..", "scripts", "minify-edgetx-lua.cjs")
	if _, err := os.Stat(luaminHelperPath); err != nil {
		t.Skipf("minify-edgetx-lua.cjs not found at %s", luaminHelperPath)
	}

	const budgetJS = `
const fs = require('fs');
global.window = global;
const fengari = require(process.argv[1]);
const { minifyEdgeTXLua } = require(require('path').resolve(process.argv[2]));
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;

const L = lauxlib.luaL_newstate();
lualib.luaL_openlibs(L);

const monoFiles = [
  'SlapRF.lua',
  ...fs.readdirSync('SlapRF')
    .filter(n => /^(mb_|mp_|mr_|mpd_|mrd_|m_|qr\.).*\.lua$/.test(n))
    .sort()
    .map(n => 'SlapRF/' + n),
];

const sizes = {};
const errors = [];

// EdgeTX non-COLORLCD (radio/src/thirdparty/Lua/src/linit.c + api_general.cpp + api_stdlcd.cpp)
// omits table, package, os, coroutine, debug, utf8, lvgl, and ColorLCD-only constants.
// Walk every compiled function prototype to guarantee zero accesses to unavailable globals.
const allowedMonoGlobals = new Set([
  // Lua base + stdlibs present in EdgeTX non-COLORLCD rotables
  '_G', 'assert', 'collectgarbage', 'error', 'getmetatable', 'ipairs', 'load', 'loadScript',
  'next', 'pairs', 'pcall', 'rawequal', 'rawget', 'rawset', 'select', 'setmetatable',
  'tonumber', 'tostring', 'type', 'xpcall',
  'bit32', 'io', 'lcd', 'math', 'model', 'string', 'Bitmap', 'bitmap',
  'dir', 'fstat', 'del', 'chdir', 'mkdir', 'rename',
  // EdgeTX runtime functions (etxlib)
  'getTime', 'getDateTime', 'getRtcTime', 'getVersion', 'getGeneralSettings',
  'getValue', 'getFieldInfo', 'getSourceIndex', 'getSourceName',
  'playTone', 'playNumber', 'playFile', 'playDuration', 'playHaptic', 'killEvents',
  'crossfireTelemetryPop', 'crossfireTelemetryPush',
  // EdgeTX stdlcd constants (etxcst)
  'LCD_W', 'LCD_H', 'LEFT', 'RIGHT', 'CENTER', 'INVERS', 'BLINK', 'BOLD', 'FIXEDWIDTH',
  'SMLSIZE', 'MIDSIZE', 'DBLSIZE', 'XXLSIZE',
  'SOLID', 'DOTTED', 'FORCE', 'ERASE', 'ROUND', 'FILL_WHITE', 'GREY_DEFAULT',
  'PLAY_NOW', 'PLAY_BACKGROUND', 'PREC1', 'PREC2', 'TIMEHOUR',
  'EVT_VIRTUAL_NEXT', 'EVT_VIRTUAL_PREV', 'EVT_VIRTUAL_ENTER', 'EVT_VIRTUAL_ENTER_LONG',
  'EVT_VIRTUAL_EXIT', 'EVT_VIRTUAL_NEXT_PAGE', 'EVT_VIRTUAL_PREV_PAGE',
  'EVT_VIRTUAL_MENU', 'EVT_VIRTUAL_MENU_LONG',
]);

function kStr(proto, rk) {
  if ((rk & 0x100) === 0) return null;
  const kv = proto.k[rk & 0xff];
  if (!kv || !kv.value || !kv.value.realstring) return null;
  return to_jsstring(kv.value.realstring);
}

function checkProtoGlobals(file, proto, envSlot) {
  if (proto.code.length > 512) {
    errors.push(file + ' function at L' + proto.linedefined + ' has ' + proto.code.length + ' bytecode instructions (> 512 triggers Lua 5.2 luaM_growaux_ 1024/2048 contiguous realloc cliff on Boxer STM32F407)');
  }
  for (const ins of proto.code) {
    if (ins.opcode === 6 && ins.B === envSlot) { // OP_GETTABUP _ENV[K]
      const g = kStr(proto, ins.C);
      if (g && !allowedMonoGlobals.has(g)) {
        errors.push(file + ' accesses global "' + g + '" which is nil/unavailable on Monochrome EdgeTX (Boxer/Pocket/Zorro)');
      }
    } else if (ins.opcode === 8 && ins.A === envSlot) { // OP_SETTABUP _ENV[K] = V
      const g = kStr(proto, ins.B);
      errors.push(file + ' mutates global "' + (g || '?') + '"');
    }
  }
  for (const child of proto.p) {
    let childEnv = -1;
    for (let i = 0; i < child.upvalues.length; i++) {
      const u = child.upvalues[i];
      if (!u.instack && u.idx === envSlot) childEnv = i;
    }
    if (childEnv >= 0) checkProtoGlobals(file, child, childEnv);
  }
}

for (const f of monoFiles) {
  const src = fs.readFileSync(f);
  const cleanText = src.toString('utf8').replace(/--.*$/gm, '');
  if (/\bf\s*[:.]\s*(read|write|close)\b/.test(cleanText)) {
    errors.push(f + ' indexes f.read/f.write/f.close on EdgeTX FIL* userdata (throws "attempt to index a userdata value"; use io.read/io.write/io.close)');
  }
  if (/drawFilledRectangle\([^)]*,\s*SOLID\s*\)/.test(cleanText)) {
    errors.push(f + ' passes SOLID (0xFF = FORCE|ROUND on EdgeTX stdlcd) to lcd.drawFilledRectangle, shaving 1px off corners; pass FORCE (FRC) instead');
  }
  for (const line of cleanText.split('\n')) {
    if (/\b(b|cur)\.pos\s*==\s*\1\.vis\b/.test(line) && !/\b(b|cur)\.(vis|menuSc)\s+and\b/.test(line)) {
      errors.push(f + ' compares ' + line.trim() + ' without guarding .vis ~= nil (nil == nil is true on non-list buttons and crashes on + .vis)');
    }
  }
  if (lauxlib.luaL_loadbuffer(L, src, src.length, '@' + f) !== 0) {
    errors.push('compile failed for ' + f + ': ' + to_jsstring(lua.lua_tolstring(L, -1)));
    lua.lua_pop(L, 1);
    continue;
  }
  const rawCl = lua.lua_topointer(L, -1);
  if (rawCl && rawCl.p) checkProtoGlobals(f, rawCl.p, 0);
  lua.lua_pop(L, 1);

  // Measure Boxer SD + RAM budgets on the luamin-minified scripts actually distributed to radios.
  const minBuf = Buffer.from(minifyEdgeTXLua(src.toString('utf8')), 'utf8');
  if (lauxlib.luaL_loadbuffer(L, minBuf, minBuf.length, '@' + f) !== 0) {
    errors.push('luamin compile failed for ' + f + ': ' + to_jsstring(lua.lua_tolstring(L, -1)));
    lua.lua_pop(L, 1);
    continue;
  }
  const cl = lua.lua_topointer(L, -1);
  if (cl && cl.p) checkProtoGlobals(f + ' (luamin)', cl.p, 0);
  lua.lua_setglobal(L, to_luastring('_FN'));
  lauxlib.luaL_dostring(L, to_luastring('_F = #string.dump(_FN, false); _S = #string.dump(_FN, true)'));
  lua.lua_getglobal(L, to_luastring('_F')); const full = lua.lua_tointeger(L, -1); lua.lua_pop(L, 1);
  lua.lua_getglobal(L, to_luastring('_S')); const strip = lua.lua_tointeger(L, -1); lua.lua_pop(L, 1);
  sizes[f] = { src: minBuf.length, full, strip };

  const isBootstrap = (f === 'SlapRF.lua');
  const isCore      = (f === 'SlapRF/m_core.lua');
  const maxSrc   = isBootstrap ? 3500 : (isCore ? 15500 : 14000);
  const maxFull  = isBootstrap ? 7500 : (isCore ? 26000 : 21200);
  const maxStrip = isBootstrap ? 4200 : (isCore ? 14500 : 12500);

  if (minBuf.length > maxSrc) errors.push(f + ' minified source ' + minBuf.length + 'B exceeds Boxer limit ' + maxSrc + 'B');
  if (full > maxFull)        errors.push(f + ' unstripped bytecode ' + full + 'B exceeds Boxer first-boot compile limit ' + maxFull + 'B');
  if (strip > maxStrip)      errors.push(f + ' stripped bytecode ' + strip + 'B exceeds Boxer resident limit ' + maxStrip + 'B');
}

// 1) First-boot precompile peak: SlapRF.lua (still unstripped in RAM on its very first boot!) precompiles
//    m_core.lua and every page one-per-tick BEFORE loading m_core.luac into RAM.
//    Before splitting m_core.lua out of SlapRF.lua, first-boot peak was ~51.3 KB (26.9 KB unstripped SlapRF.lua +
//    3.6 KB mb_prep + 20.8 KB mb_boot.lua), triggering "ERR mb_boot: not enough memory" on physical Boxer!
const bootFull = sizes['SlapRF.lua'] ? sizes['SlapRF.lua'].full : 0;
for (const f of monoFiles) {
  if (f === 'SlapRF.lua' || !sizes[f]) continue;
  const firstBootPeak = bootFull + sizes[f].full;
  if (firstBootPeak > 32000) {
    errors.push('First-boot SlapRF.lua (unstripped ' + bootFull + 'B) precompiling ' + f + ' (' + sizes[f].full + 'B) peak ' + firstBootPeak + 'B > 32000B ceiling');
  }
}

// 2) Steady-state 1-page-at-a-time architecture: SlapRF.lua (stripped) + m_core.luac (stripped) + 1 active page (.luac).
const routerStrip = (sizes['SlapRF.lua'] ? sizes['SlapRF.lua'].strip : 0) + (sizes['SlapRF/m_core.lua'] ? sizes['SlapRF/m_core.lua'].strip : 0);
for (const f of monoFiles) {
  if (f === 'SlapRF.lua' || f === 'SlapRF/m_core.lua' || !sizes[f]) continue;
  const residentStrip = routerStrip + sizes[f].strip;
  const compilePeak   = routerStrip + sizes[f].full;
  if (residentStrip > 28200) {
    errors.push('SlapRF.lua + m_core.luac + ' + f + ' resident stripped bytecode ' + residentStrip + 'B > 28200B ceiling');
  }
  if (compilePeak > 37800) {
    errors.push('SlapRF.lua + m_core.luac compiling ' + f + ' peak bytecode ' + compilePeak + 'B > 37800B ceiling');
  }
}

if (errors.length > 0) {
  console.error('Boxer STM32F407 RAM budget violations:\n  - ' + errors.join('\n  - '));
  process.exit(1);
}
`
	out, err := exec.Command("node", "-e", budgetJS, fengariPath, luaminHelperPath).CombinedOutput()
	if err != nil {
		t.Fatalf("Boxer STM32F407 RAM budget check failed:\n%s\nerr=%v", string(out), err)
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
