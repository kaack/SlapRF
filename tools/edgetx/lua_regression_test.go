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
		"SlapRF/boot_color.lua", "SlapRF/rd_color.lua", "SlapRF/pd_color.lua", "SlapRF/rp_color.lua", "SlapRF/pp_color.lua",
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
		"SlapRF/ui_prim.lua", "SlapRF/ui_net.lua", "SlapRF/ui_sig.lua",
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

// TestLuaRuntimeSmokeWithFengari executes boot_color, pd_color, rd_color, pd_mono, rd_mono,
// and ui_sig inside a real Fengari Lua 5.3 VM with a mocked EdgeTX host. It actually enters
// every Director tab (Track, Signals, Pilots, Run, Laps/Review, Schedule, Profile) and
// Re-Entry states to catch nil-index, undefined-global, and nil-color crashes automatically.
func TestLuaRuntimeSmokeWithFengari(t *testing.T) {
	if _, err := exec.LookPath("node"); err != nil {
		t.Skip("node not available in PATH")
	}
	fengariPath := filepath.Join("..", "..", "cmd", "edgetx-sim", "assets", "vendor", "fengari", "fengari-web.js")
	if _, err := os.Stat(fengariPath); err != nil {
		t.Skipf("fengari-web.js not found at %s", fengariPath)
	}

	js := `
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

const harness = ` + "`" + `
local nowTick = 100
LCD_W, LCD_H = 480, 272
BLINK, INVERS, RIGHT, ERASE, FORCE, BOLD, TINSIZE, SMLSIZE, MIDSIZE, DBLSIZE, XXLSIZE, CENTER, CUSTOM_COLOR = 1,2,4,8,0,16,32,64,128,256,512,1024,2048
SOLID, DOTTED = 0, 1
EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_ENTER_LONG, EVT_VIRTUAL_EXIT = 101, 102, 103, 104, 105
EVT_VIRTUAL_NEXT_PAGE, EVT_VIRTUAL_PREV_PAGE = 106, 107
EVT_TOUCH_FIRST, EVT_TOUCH_BREAK, EVT_TOUCH_TAP = 201, 202, 203

bit32 = {
  band = function(a,b) return (math.floor(a or 0) & math.floor(b or 0)) & 0xFFFFFFFF end,
  bor = function(a,b) return (math.floor(a or 0) | math.floor(b or 0)) & 0xFFFFFFFF end,
  bxor = function(a,b) return (math.floor(a or 0) ~ math.floor(b or 0)) & 0xFFFFFFFF end,
  btest = function(a,b) return ((math.floor(a or 0) & math.floor(b or 0)) ~= 0) end,
  lshift = function(x,d) return ((math.floor(x or 0) & 0xFFFFFFFF) << math.floor(d or 0)) & 0xFFFFFFFF end,
  rshift = function(x,d) return ((math.floor(x or 0) & 0xFFFFFFFF) >> math.floor(d or 0)) & 0xFFFFFFFF end,
}

function getTime() return nowTick end
function getValue() return 0 end
function playTone() end
function playHaptic() end
function loadScript(p)
  local src = __HOST_READ(p)
  if not src then return nil, "not found: " .. tostring(p) end
  return load(src, "@" .. p)
end

local rxQueue = {}
function crossfireTelemetryPush() return true end
function crossfireTelemetryPop()
  if #rxQueue == 0 then return nil, nil end
  local it = table.remove(rxQueue, 1)
  return it.cmd, it.data
end

local function assertNum(v, name)
  if v ~= nil and type(v) ~= "number" then
    error("lcd." .. name .. " expected number, got " .. type(v), 3)
  end
end
lcd = {
  clear = function() end,
  RGB = function(r,g,b) return ((r or 0) * 65536) + ((g or 0) * 256) + (b or 0) end,
  drawPoint = function(x,y,c) assertNum(x,"drawPoint.x"); assertNum(y,"drawPoint.y") end,
  drawFilledRectangle = function(x,y,w,h,c) assertNum(c,"fillRect.c") end,
  drawRectangle = function(x,y,w,h,c) assertNum(c,"rect.c") end,
  drawLine = function(x1,y1,x2,y2,p,c) assertNum(c,"line.c") end,
  drawText = function(x,y,t,fl) assertNum(fl,"drawText.fl") end,
  sizeText = function(t) return #tostring(t or "") * 7, 14 end,
  drawNumber = function(x,y,v,fl) assertNum(fl,"drawNum.fl") end,
  drawFilledCircle = function(x,y,r,c) assertNum(c,"fillCircle.c") end,
  drawCircle = function(x,y,r,c) assertNum(c,"circle.c") end,
}

local prim = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua"))()
local netUi = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua"))()

local function pushLiveSigFrame(isRace)
  local d = { 0xEA, 0xCE, 0x53, 0x1F, 1, (isRace and 0x80 or 0) + 0x08 + 2, 1, 15, 0, 36, 26, 12, 1, 0x11, 2, 0x13, 0, 0, 0, 0 }
  for i = 21, 56 do d[i] = 0x55 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
end

-- 1) boot_color.lua Re-Entry flow (checking -> wifi ok -> server ok -> ready)
do
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ savedTarget = "pd" })
  boot.run(0, nil)
  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 127, 0, 0, 1, 0x01, 0, 0, 127, 0, 0, 1, 0x9A, 0x1F }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  nowTick = nowTick + 30
  boot.run(0, nil)
  local ev = { 0xEA, 0xCE, 0x53, 0x1C, 0x80 + 0x01 + 0x04, 1, 0x11, 0, 1, 1 }
  local nm = "OneEye  "
  for i = 1, 8 do ev[10 + i] = string.byte(nm, i) end
  ev[19] = 1; ev[20] = 0x23; ev[21] = 5; ev[22] = 0; ev[23] = 4
  local evn = "Thursday Practice Night"
  for i = 1, 33 do ev[23 + i] = (i <= #evn) and string.byte(evn, i) or 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
  nowTick = nowTick + 30
  boot.run(0, nil)
  nowTick = nowTick + 30
  boot.run(0, nil)
end

-- 2) pd_color.lua: enter every menu row (Track, Signals, Pilots, Run, Laps, Profile)
do
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  pd.run(0, nil)
  for row = 1, 6 do
    if row > 1 then
      nowTick = nowTick + 5
      pd.run(EVT_VIRTUAL_NEXT, nil)
    end
    nowTick = nowTick + 5
    pd.run(EVT_VIRTUAL_ENTER, nil)
    pushLiveSigFrame(false)
    nowTick = nowTick + 20
    pd.run(0, nil)
    nowTick = nowTick + 20
    pd.run(0, nil)
    nowTick = nowTick + 5
    pd.run(EVT_VIRTUAL_EXIT, nil)
    nowTick = nowTick + 5
    pd.run(EVT_VIRTUAL_EXIT, nil)
  end
end

-- 3) rd_color.lua: enter every menu row (Track, Signals, Pilots, Run, Schedule, Review, Profile)
do
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  rd.run(0, nil)
  for row = 1, 7 do
    if row > 1 then
      nowTick = nowTick + 5
      rd.run(EVT_VIRTUAL_NEXT, nil)
    end
    nowTick = nowTick + 5
    rd.run(EVT_VIRTUAL_ENTER, nil)
    pushLiveSigFrame(true)
    nowTick = nowTick + 20
    rd.run(0, nil)
    nowTick = nowTick + 20
    rd.run(0, nil)
    nowTick = nowTick + 5
    rd.run(EVT_VIRTUAL_EXIT, nil)
    nowTick = nowTick + 5
    rd.run(EVT_VIRTUAL_EXIT, nil)
  end
end

-- 3b) Direct ui_sig.lua Color & Mono render, pass-to-pass jumping, reset override, and all 3 hardware scales
do
  local sigMod = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua"))()
  local sig = sigMod.newState()
  -- Push 2 frames with 2 distinct crossings + customMask bit 0 set on Solo pilot 1
  local d = { 0xEA, 0xCE, 0x53, 0x1F, 1, 0x18 + 2, 1, 20, 0, 36, 26, 44, 1, 0x11, 2, 0x13, 0, 0, 0, 0 }
  for i = 21, 53 do d[i] = 0x55 end
  d[54] = 10; d[55] = 35; d[56] = 0x01
  sig.scope = 1
  sigMod.parseFrame(sig, d, function() end)
  local resetCalled = false
  local function renderWithScale(scMode)
    sig.scaleMode = scMode
    local btns = {}
    local fIdx = 0
    sigMod.drawColor(sig, {
      _P = prim, LCD_W = 480, BOLD = BOLD, SMLSIZE = SMLSIZE,
      C = { BG=1, SURF=2, SURF2=3, BORDER=4, BORD_HI=5, TEXT=6, TEXT2=7, MUTED=8, ACCENT=9, GREEN=10, GREEN_BG=11, RED=12, RED_BG=13, BLUE=14, AMBER=15 },
      drawBox = function() end, drawPill = function() end, addBtn = function() end,
      addNavBtn = function(x,y,w,h,lbl,dir,bg,fg,bd,act,en,tgt) btns[#btns+1]={ target=tgt, action=act } end,
      buttons = btns, getFocusIdx = function() return fIdx end, setFocusIdx = function(v) fIdx = v end,
      resolveName = function() return "OneEye" end, onBack = function() end,
      onResetThresh = function() resetCalled = true end,
    })
    return btns
  end
  local btns = renderWithScale(0)
  -- Verify Prev Pass / Next Pass chronological jumping
  local prevBtn, nextBtn, rstBtn
  for _, b in ipairs(btns) do
    if b.target == "SIG_PAN_L" then prevBtn = b end
    if b.target == "SIG_PAN_R" then nextBtn = b end
    if b.target == "SIG_RST_THRESH" then rstBtn = b end
  end
  assert(prevBtn and nextBtn, "missing SIG_PAN_L / SIG_PAN_R pass jump buttons")
  assert(rstBtn, "missing SIG_RST_THRESH button for overridden solo pilot")
  prevBtn.action()
  assert(sig.paused and sig.passIdx == 2, "expected jump to latest pass 2/2, got paused=" .. tostring(sig.paused) .. " idx=" .. tostring(sig.passIdx))
  btns = renderWithScale(0)
  for _, b in ipairs(btns) do if b.target == "SIG_PAN_L" then prevBtn = b end end
  prevBtn.action()
  assert(sig.passIdx == 1, "expected jump to previous pass 1/2, got " .. tostring(sig.passIdx))
  btns = renderWithScale(0)
  for _, b in ipairs(btns) do if b.target == "SIG_PAN_R" then nextBtn = b end end
  nextBtn.action()
  assert(sig.passIdx == 2, "expected jump forward to pass 2/2, got " .. tostring(sig.passIdx))
  btns = renderWithScale(0)
  for _, b in ipairs(btns) do if b.target == "SIG_PAN_R" then nextBtn = b end end
  nextBtn.action()
  assert(not sig.paused and sig.passIdx == 0, "expected Next Pass after latest pass to resume LIVE")
  rstBtn.action()
  assert(resetCalled, "expected SIG_RST_THRESH to invoke onResetThresh")
  -- Verify RH/FPVGate (1) and LapRF (2) scale renders without error (and LapRF hides Exit handle)
  renderWithScale(1)
  local lapBtns = renderWithScale(2)
  for _, b in ipairs(lapBtns) do
    assert(b.target ~= "SIG_EXT_HANDLE", "LapRF scaleMode=2 must not render Exit handle")
  end
  -- Grab Enter & Exit handles and roll jog wheel
  sig.scaleMode = 0
  sig.dragMode = "ent"
  sigMod.handleColorEvent(sig, EVT_VIRTUAL_NEXT, { onNudgeThresh = function() end })
  sig.dragMode = "ext"
  sigMod.handleColorEvent(sig, EVT_VIRTUAL_PREV, { onNudgeThresh = function() end })
  sigMod.handleColorEvent(sig, EVT_VIRTUAL_ENTER, {})
end

-- 4) Practice Pilot Color (pp_color.lua) smoke test including My Laps sub-page 0xFD (AVG LAP + last 3 laps)
do
  local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(prim, netUi)
  pp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "OneEye" })
  pp.run(0, nil)
  -- Enter My Laps (first menu row) and push Page 0x15 offset 4 (0xFD extended frame)
  nowTick = nowTick + 5
  pp.run(EVT_VIRTUAL_ENTER, nil)
  local d = { 0xEA, 0xCE, 0x53, 0x15, 0x0B, 1, 0x18, 0, 1, 1 }
  local nm = "OneEye "
  for i = 1, 7 do d[10 + i] = string.byte(nm, i) end
  d[18] = 140
  d[19] = 0x35; d[20] = 0x05 -- 13.33s
  d[21] = 0x33; d[22] = 0x05 -- 13.31s
  d[23] = 0x9B; d[24] = 0x0F -- 39.95s
  d[25] = 0xFD
  d[26] = 0x68; d[27] = 0x05 -- 13.84s avg
  -- Last 3 laps: L140=13.33s, L139=13.52s, L138=13.31s
  d[28] = 140; d[29] = 0; d[30] = 0x35; d[31] = 0x05
  d[32] = 139; d[33] = 0; d[34] = 0x48; d[35] = 0x05
  d[36] = 138; d[37] = 0; d[38] = 0x33; d[39] = 0x05
  for i = 40, 56 do d[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
  nowTick = nowTick + 20
  pp.run(0, nil)
  nowTick = nowTick + 20
  pp.run(0, nil)
  -- Navigate back to menu, enter Channels (2nd item), open Band Picker modal, switch to IMD6
  pp.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 5
  pp.run(EVT_VIRTUAL_NEXT, nil)
  nowTick = nowTick + 5
  pp.run(EVT_VIRTUAL_ENTER, nil)
  nowTick = nowTick + 20
  pp.run(0, nil)
  -- Tap Band Pill (x=256..352, y=6..30) to open Band Picker list modal
  pp.run(EVT_TOUCH_TAP, { x = 300, y = 18 })
  nowTick = nowTick + 20
  pp.run(0, nil)
  -- Navigate to IMD6 (6th row) and select via ENTER
  for _ = 1, 5 do pp.run(EVT_VIRTUAL_NEXT, nil) end
  pp.run(EVT_VIRTUAL_ENTER, nil)
  nowTick = nowTick + 20
  pp.run(0, nil)
  -- Verify prim.buildMergedBandCells pins active R1/R3/R5/R8 in slots 1,3,5,8 and excludes overlapping Fatshark F1/F4/F5
  local merged = prim.buildMergedBandCells({
    { band=1, ch=1, busy=true }, { band=1, ch=3, busy=true },
    { band=1, ch=5, busy=true }, { band=1, ch=8, isCur=true },
  }, 2)
  assert(merged[1].band == 1 and merged[1].ch == 1, "R1 must stay pinned at slot 1")
  assert(merged[3].band == 1 and merged[3].ch == 3, "R3 must stay pinned at slot 3")
  assert(merged[5].band == 1 and merged[5].ch == 5, "R5 must stay pinned at slot 5")
  assert(merged[8].band == 1 and merged[8].ch == 8, "R8 must stay pinned at slot 8")
  for slot = 1, 8 do
    local c = merged[slot]
    assert(c ~= nil, "expected slot " .. tostring(slot) .. " populated")
    assert(not (c.band == 2 and (c.ch == 1 or c.ch == 4 or c.ch == 5)), "overlapping Fatshark ch leaked: F" .. tostring(c.ch))
  end
  -- Regression: claiming Boscam A5 when R1/R3/R5 are active must NOT swap A5 or any other cell's slot!
  local beforeA5 = prim.buildMergedBandCells({
    { band=1, ch=1, busy=true }, { band=1, ch=3, busy=true }, { band=1, ch=5, busy=true },
  }, 4)
  local afterA5 = prim.buildMergedBandCells({
    { band=1, ch=1, busy=true }, { band=1, ch=3, busy=true }, { band=1, ch=5, busy=true },
    { band=4, ch=5, isCur=true },
  }, 4)
  for slot = 1, 8 do
    assert(beforeA5[slot] and afterA5[slot], "missing slot " .. tostring(slot))
    assert(beforeA5[slot].band == afterA5[slot].band and beforeA5[slot].ch == afterA5[slot].ch,
      "claiming A5 swapped slot " .. tostring(slot))
  end
  -- Verify navStack: My Practice -> PICK CHANNEL -> Channels -> RTN returns to My Practice (not main menu)
  local drawnTexts = {}
  local origDrawText = lcd.drawText
  lcd.drawText = function(x, y, s, fl) drawnTexts[#drawnTexts + 1] = tostring(s); return origDrawText(x, y, s, fl) end
  pp.run(EVT_VIRTUAL_EXIT, nil) -- back to Menu from Channels
  nowTick = nowTick + 5
  pp.run(0, nil)
  pp.run(EVT_VIRTUAL_PREV, nil) -- focus My Practice (row 1)
  pp.run(EVT_VIRTUAL_ENTER, nil) -- open My Practice
  nowTick = nowTick + 20
  pp.run(0, nil)
  -- Tap RELEASE button (x=244..472, y=183..239) so PICK CHANNEL appears, then tap PICK CHANNEL
  pp.run(EVT_TOUCH_TAP, { x = 350, y = 210 })
  nowTick = nowTick + 20
  pp.run(0, nil)
  pp.run(EVT_TOUCH_TAP, { x = 350, y = 210 })
  nowTick = nowTick + 20
  drawnTexts = {}
  pp.run(0, nil)
  local sawChannels = false
  for _, t in ipairs(drawnTexts) do if t == "Channels" then sawChannels = true end end
  assert(sawChannels, "expected PICK CHANNEL to navigate to Channels")
  -- Now press RTN: must return to My Practice, not Menu!
  pp.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 20
  drawnTexts = {}
  pp.run(0, nil)
  local sawMyPrac = false
  for _, t in ipairs(drawnTexts) do if t == "My Practice" then sawMyPrac = true end end
  assert(sawMyPrac, "expected RTN from Channels to pop back to My Practice")
  -- Navigate to Laps (3rd menu item), inject 0x80 lap list + 0xFE sector splits & PB index, open Lap Action Modal
  pp.run(EVT_VIRTUAL_EXIT, nil) -- back to Menu
  nowTick = nowTick + 5
  pp.run(0, nil)
  pp.run(EVT_VIRTUAL_NEXT, nil) -- Channels
  pp.run(EVT_VIRTUAL_NEXT, nil) -- Laps
  pp.run(EVT_VIRTUAL_ENTER, nil) -- enter Laps
  nowTick = nowTick + 20
  local h1 = { 0xEA, 0xCE, 0x53, 0x16, 0x82, 1, 2, 0 }
  -- Lap 2 (id=2, num=2, normal, 13.32s) + Lap 1 (id=1, num=1, PB, 13.31s)
  h1[9]=2; h1[10]=0; h1[11]=2; h1[12]=0; h1[13]=0x34; h1[14]=0x05
  h1[15]=1; h1[16]=0; h1[17]=1; h1[18]=2; h1[19]=0x33; h1[20]=0x05
  for i = 21, 56 do h1[i] = 0 end
  local h2 = { 0xEA, 0xCE, 0x53, 0x16, 0xFE, 2, 3, 0 }
  -- 3 sectors for row 1: 3.42 PB, 4.81 OB, 5.09 N
  local s1 = 342 + 1 * 16384; local s2 = 481 + 2 * 16384; local s3 = 509
  h2[9]=s1%256; h2[10]=math.floor(s1/256); h2[11]=s2%256; h2[12]=math.floor(s2/256); h2[13]=s3%256; h2[14]=math.floor(s3/256)
  for i = 15, 56 do h2[i] = 0 end
  h2[49] = 0x33; h2[50] = 0x05; h2[51] = 1 -- pbCs=1331, pbIdx=1
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h1 }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h2 }
  nowTick = nowTick + 20
  pp.run(0, nil)
  -- Tap BEST pill (x=296..362, y=6..30), then press ENTER on focused row to scratch directly (no modal!)
  pp.run(EVT_TOUCH_TAP, { x = 325, y = 18 })
  nowTick = nowTick + 20
  pp.run(0, nil)
  pp.run(EVT_VIRTUAL_ENTER, nil) -- scratch focused lap directly
  nowTick = nowTick + 20
  drawnTexts = {}
  pp.run(0, nil)
  local sawDel = false
  for _, t in ipairs(drawnTexts) do if t == "DELETE" then sawDel = true end end
  assert(sawDel, "expected DELETE pill in title bar when focused lap is scratched")
  -- Tap DELETE pill (x=128..194, y=6..30) to delete scratched lap
  pp.run(EVT_TOUCH_TAP, { x = 160, y = 18 })
  nowTick = nowTick + 20
  pp.run(0, nil)
  -- Regression: jumping to PB beyond 30 laps (tot=100, pbIdx=65) must call seekHistBase -> pushCRSF cleanly
  local h3 = { 0xEA, 0xCE, 0x53, 0x16, 0x82, 3, 100, 0 }
  h3[9]=2; h3[10]=0; h3[11]=100; h3[12]=0; h3[13]=0x34; h3[14]=0x05
  h3[15]=1; h3[16]=0; h3[17]=99; h3[18]=0; h3[19]=0x35; h3[20]=0x05
  for i = 21, 56 do h3[i] = 0 end
  local h4 = { 0xEA, 0xCE, 0x53, 0x16, 0xFE, 4, 3, 0 }
  for i = 9, 56 do h4[i] = 0 end
  h4[49] = 0x33; h4[50] = 0x05; h4[51] = 65 -- pbIdx=65 (>30 triggers 0x50 seekHistBase!)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h3 }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h4 }
  nowTick = nowTick + 20
  pp.run(0, nil)
  pp.run(EVT_TOUCH_TAP, { x = 325, y = 18 }) -- tap BEST pill -> triggers seekHistBase
  nowTick = nowTick + 20
  drawnTexts = {}
  pp.run(0, nil)
  local sawTop = false
  for _, t in ipairs(drawnTexts) do if t == "TOP" then sawTop = true end end
  assert(sawTop, "expected TOP pill in title bar when scrolled down to far PB lap")
  -- Tap TOP pill (x=200..254, y=6..30) -> jumps back to top (TOP pill disappears)
  pp.run(EVT_TOUCH_TAP, { x = 225, y = 18 })
  nowTick = nowTick + 20
  drawnTexts = {}
  pp.run(0, nil)
  for _, t in ipairs(drawnTexts) do assert(t ~= "TOP", "expected TOP pill hidden after jumping back to top") end
  -- Regression: Break row visible + jog-wheel NEXT across break must stay inside Laps table, and RTN exits table first before leaving page
  local h5 = { 0xEA, 0xCE, 0x53, 0x16, 0x85, 5, 10, 0 }
  for k = 0, 4 do
    local p = 9 + k * 6
    h5[p]=10-k; h5[p+1]=0; h5[p+2]=10-k; h5[p+3]=(k==2 and 2 or 0); h5[p+4]=0x34; h5[p+5]=0x05
  end
  for i = 39, 56 do h5[i] = 0 end
  local h6 = { 0xEA, 0xCE, 0x53, 0x16, 0xFE, 6, 3, 0 }
  for i = 9, 56 do h6[i] = 0 end
  h6[49] = 0x33; h6[50] = 0x05; h6[51] = 2; h6[53] = 95 -- breakSec=95s after row 2!
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h5 }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h6 }
  nowTick = nowTick + 20
  pp.run(0, nil)
  for _ = 1, 5 do pp.run(EVT_VIRTUAL_NEXT, nil) end
  nowTick = nowTick + 20
  drawnTexts = {}
  pp.run(0, nil)
  local stillOnLaps = false
  for _, t in ipairs(drawnTexts) do if t == "Laps" then stillOnLaps = true end end
  assert(stillOnLaps, "expected scrolling across Break row to stay on Laps page")
  -- First RTN exits the Laps table (still on Laps page); second RTN leaves Laps page
  pp.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 20
  drawnTexts = {}
  pp.run(0, nil)
  local stillLapsAfterFirstRtn = false
  for _, t in ipairs(drawnTexts) do if t == "Laps" then stillLapsAfterFirstRtn = true end end
  assert(stillLapsAfterFirstRtn, "expected first RTN to exit Laps table, not leave Laps page")
  -- Tap CLEAR pill (x=128..194, y=6..30) -> opens CLEAR YOUR LAPS? confirmation modal, then dismiss
  pp.run(EVT_TOUCH_TAP, { x = 160, y = 18 })
  nowTick = nowTick + 20
  drawnTexts = {}
  pp.run(0, nil)
  local sawClearModal = false
  for _, t in ipairs(drawnTexts) do if t == "CLEAR YOUR LAPS?" then sawClearModal = true end end
  assert(sawClearModal, "expected CLEAR pill to open CLEAR YOUR LAPS? confirmation modal")
  pp.run(EVT_VIRTUAL_EXIT, nil)
  lcd.drawText = origDrawText
end

-- 5) Mono Director apps + Signals
do
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local pdm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_mono.lua"))()
  pdm.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  pdm.run(0, nil)
  local rdm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_mono.lua"))()
  rdm.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  rdm.run(0, nil)
end
` + "`" + `;

const status = lauxlib.luaL_dostring(L, to_luastring(harness));
if (status !== 0) {
  const err = to_jsstring(lua.lua_tolstring(L, -1));
  console.error('RUNTIME SMOKE ERROR:', err);
  process.exit(1);
}
`
	out, err := exec.Command("node", "-e", js, fengariPath).CombinedOutput()
	if err != nil {
		t.Fatalf("Fengari runtime smoke test failed:\n%s\nerr=%v", string(out), err)
	}
}
