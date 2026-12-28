-- Shared EdgeTX Color/Mono Lua test harness loaded by Go Fengari runner (lua_regression_test.go).
-- Each *_test.lua file runs in a fresh Fengari Lua 5.3 VM with this harness pre-loaded.

nowTick = 100
LCD_W, LCD_H = 480, 272
BLINK, INVERS, RIGHT, ERASE, FORCE, BOLD, TINSIZE, SMLSIZE, MIDSIZE, DBLSIZE, XXLSIZE, CENTER, CUSTOM_COLOR =
  1, 2, 4, 8, 4096, 16, 32, 64, 128, 256, 512, 1024, 2048
SOLID, DOTTED = 0, 1
EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_ENTER_LONG, EVT_VIRTUAL_EXIT = 101, 102, 103, 104, 105
EVT_VIRTUAL_NEXT_PAGE, EVT_VIRTUAL_PREV_PAGE = 106, 107
EVT_TOUCH_FIRST, EVT_TOUCH_BREAK, EVT_TOUCH_TAP, EVT_TOUCH_SLIDE = 201, 202, 203, 204

bit32 = {
  band   = function(a, b) return (math.floor(a or 0) & math.floor(b or 0)) & 0xFFFFFFFF end,
  bor    = function(a, b) return (math.floor(a or 0) | math.floor(b or 0)) & 0xFFFFFFFF end,
  bxor   = function(a, b) return (math.floor(a or 0) ~ math.floor(b or 0)) & 0xFFFFFFFF end,
  btest  = function(a, b) return ((math.floor(a or 0) & math.floor(b or 0)) ~= 0) end,
  lshift = function(x, d) return ((math.floor(x or 0) & 0xFFFFFFFF) << math.floor(d or 0)) & 0xFFFFFFFF end,
  rshift = function(x, d) return ((math.floor(x or 0) & 0xFFFFFFFF) >> math.floor(d or 0)) & 0xFFFFFFFF end,
}

function getTime() return nowTick end
function getValue() return 0 end
function playTone() end
function playHaptic() end
killedEventsLog = {}
function killEvents(ev) killedEventsLog[#killedEventsLog + 1] = ev end
local _origTable, _origPackage, _origOs, _origCoroutine, _origUtf8 = table, package, os, coroutine, utf8
local _tblRemove, _tblConcat = table.remove, table.concat
local _strDump = string.dump
__HOST_MOCK_SCRIPTS = {}
__HOST_SD_FILES = {}

do
  local _ioHandles = {}
  local _ioMt = {
    __index = function() error("attempt to index a userdata value", 2) end,
    __newindex = function() error("attempt to index a userdata value", 2) end,
  }
  io = {
    open = function(path, mode)
      local p, m = tostring(path or ""), tostring(mode or "r")
      if m == "r" or m == "rb" then
        local data = __HOST_SD_FILES[p]
        if data == nil then return nil end
        local h = setmetatable({}, _ioMt)
        _ioHandles[h] = { path = p, mode = "r", data = data, pos = 1 }
        return h
      elseif m == "w" or m == "wb" then
        __HOST_SD_FILES[p] = ""
        local h = setmetatable({}, _ioMt)
        _ioHandles[h] = { path = p, mode = "w" }
        return h
      elseif m == "a" or m == "ab" then
        __HOST_SD_FILES[p] = __HOST_SD_FILES[p] or ""
        local h = setmetatable({}, _ioMt)
        _ioHandles[h] = { path = p, mode = "a" }
        return h
      end
      return nil
    end,
    read = function(h, n)
      local st = _ioHandles[h]
      if not st or st.mode ~= "r" then return "" end
      local len = tonumber(n) or 256
      if st.pos > #st.data then return "" end
      local chunk = string.sub(st.data, st.pos, st.pos + len - 1)
      st.pos = st.pos + #chunk
      return chunk
    end,
    write = function(h, s)
      local st = _ioHandles[h]
      if not st or st.mode == "r" then return end
      __HOST_SD_FILES[st.path] = (__HOST_SD_FILES[st.path] or "") .. tostring(s or "")
    end,
    close = function(h)
      _ioHandles[h] = nil
    end,
  }
end

function loadScript(p)
  local src = (__HOST_MOCK_SCRIPTS and __HOST_MOCK_SCRIPTS[p]) or __HOST_READ(p)
  if not src then return nil, "not found: " .. tostring(p) end
  local isMono = (lcd and lcd.RGB == nil and (LCD_W or 480) < 320)
  if isMono then
    -- Monochrome EdgeTX (radio/src/thirdparty/Lua/src/linit.c) omits table, package, os, coroutine, utf8.
    table, package, os, coroutine, utf8 = nil, nil, nil, nil, nil
    if #src > 16500 then return nil, "not enough memory" end
  end
  local fn, err = load(src, "@" .. p)
  if isMono and fn and _strDump then
    local isLauncher = (string.find(p, "SlapRF%.lua$") ~= nil or string.find(p, "m_core%.lua$") ~= nil)
    local fullSz, stripSz = #_strDump(fn, false), #_strDump(fn, true)
    if fullSz > (isLauncher and 26000 or 21200) or stripSz > (isLauncher and 14500 or 12500) then return nil, "not enough memory" end
  end
  return fn, err
end

rxQueue = {}
txLog = {}
onTxPush = nil

function crossfireTelemetryPush(cmd, data)
  txLog[#txLog + 1] = { cmd = cmd, data = data }
  if onTxPush then onTxPush(cmd, data) end
  return true
end

function crossfireTelemetryPop()
  if #rxQueue == 0 then return nil, nil end
  local it = _tblRemove(rxQueue, 1)
  return it.cmd, it.data
end

local function assertNum(v, name)
  if v ~= nil and type(v) ~= "number" then
    error("lcd." .. name .. " expected number, got " .. type(v), 3)
  end
end

local function defaultRgb(r, g, b)
  return ((r or 0) * 65536) + ((g or 0) * 256) + (b or 0)
end

Bitmap = {
  open = function(p)
    if not lcd.RGB then return nil end
    local pathStr = tostring(p or "")
    local sdRaw = __HOST_SD_FILES and __HOST_SD_FILES[pathStr]
    if type(sdRaw) == "string" and #sdRaw >= 54 and string.sub(sdRaw, 1, 2) == "BM" then
      local function r32(idx)
        local b0, b1, b2, b3 = string.byte(sdRaw, idx, idx + 3)
        local u = b0 + b1 * 256 + b2 * 65536 + b3 * 16777216
        if u >= 2147483648 then u = u - 4294967296 end
        return u
      end
      return { path = pathStr, w = r32(19), h = math.abs(r32(23)) }
    end
    if __HOST_BITMAP_SIZE then
      local w, h = __HOST_BITMAP_SIZE(pathStr)
      if not w then
        error("Bitmap.open missing or invalid PNG on disk: " .. pathStr, 2)
      end
      return { path = pathStr, w = w, h = h }
    end
    return { path = pathStr, w = 16, h = 16 }
  end,
  getSize = function(bmp)
    if type(bmp) == "table" then return bmp.w or 16, bmp.h or 16 end
    return 0, 0
  end,
}

lcd = {
  clear = function() end,
  RGB = defaultRgb,
  drawBitmap = function(bmp, x, y, scale)
    if not bmp then error("lcd.drawBitmap expected bitmap handle, got nil", 2) end
    assertNum(x, "drawBitmap.x"); assertNum(y, "drawBitmap.y")
  end,
  drawPoint = function(x, y, c) assertNum(x, "drawPoint.x"); assertNum(y, "drawPoint.y") end,
  drawFilledRectangle = function(x, y, w, h, c) assertNum(c, "fillRect.c") end,
  drawRectangle = function(x, y, w, h, c) assertNum(c, "rect.c") end,
  drawLine = function(x1, y1, x2, y2, p, c) assertNum(c, "line.c") end,
  drawText = function(x, y, t, fl) assertNum(fl, "drawText.fl") end,
  sizeText = function(t) return #tostring(t or "") * 7, 14 end,
  drawNumber = function(x, y, v, fl) assertNum(fl, "drawNum.fl") end,
  drawFilledCircle = function(x, y, r, c) assertNum(c, "fillCircle.c") end,
  drawCircle = function(x, y, r, c) assertNum(c, "circle.c") end,
}

function pushLiveSigFrame(isRace)
  local d = { 0xEA, 0xCE, 0x53, 0x1F, 1, (isRace and 0x80 or 0) + 0x08 + 2, 1, 15, 0, 36, 26, 12, 1, 0x11, 2, 0x13, 0, 0, 0, 0 }
  for i = 21, 56 do d[i] = 0x55 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
end

function captureDrawText(fn)
  local drawn = {}
  local orig = lcd.drawText
  lcd.drawText = function(x, y, s, fl)
    drawn[#drawn + 1] = tostring(s)
    return orig(x, y, s, fl)
  end
  local ok, err = pcall(fn)
  lcd.drawText = orig
  if not ok then error(err, 2) end
  return drawn
end

function hasText(list, target)
  for _, t in ipairs(list) do
    if t == target then return true end
  end
  return false
end

-- Lightweight assertion & test case runner (zero external dependencies)
function assertEq(got, want, msg)
  if got ~= want then
    error(string.format("%s: got %s, want %s", msg or "assertEq failed", tostring(got), tostring(want)), 2)
  end
end

function assertTrue(cond, msg)
  if not cond then
    error(msg or "expected truthy value", 2)
  end
end

function assertFalse(cond, msg)
  if cond then
    error(msg or "expected falsy value", 2)
  end
end

function assertContains(list, target, msg)
  if not hasText(list, target) then
    error(string.format("%s: expected %q in drawn text", msg or "assertContains failed", tostring(target)), 2)
  end
end

function assertNotContains(list, target, msg)
  if hasText(list, target) then
    error(string.format("%s: unexpected %q in drawn text", msg or "assertNotContains failed", tostring(target)), 2)
  end
end

local _tests = {}

function test(name, fn)
  _tests[#_tests + 1] = { name = name, fn = fn }
end

function runTests()
  local passed, failures = 0, {}
  for _, tc in ipairs(_tests) do
    -- Reset host state between test cases for clean isolation
    table, package, os, coroutine, utf8 = _origTable, _origPackage, _origOs, _origCoroutine, _origUtf8
    nowTick = 100
    LCD_W, LCD_H = 480, 272
    lcd.RGB = defaultRgb
    rxQueue = {}
    txLog = {}
    onTxPush = nil
    __HOST_MOCK_SCRIPTS = {}
    __HOST_SD_FILES = {}
    if prim and prim.setMenuStyle then
      prim.setMenuStyle("carousel")
      prim.setMenuTheme(false, "drone")
      prim.setMenuTheme(true, "chrono")
    end
    local ok, err = xpcall(tc.fn, debug.traceback)
    table, package, os, coroutine, utf8 = _origTable, _origPackage, _origOs, _origCoroutine, _origUtf8
    if ok then
      passed = passed + 1
    else
      failures[#failures + 1] = string.format("FAIL [%s]:\n%s", tc.name, tostring(err))
    end
  end
  if #failures > 0 then
    error(string.format("%d/%d Lua test(s) failed:\n\n%s", #failures, #_tests, _tblConcat(failures, "\n\n")), 0)
  end
end

prim = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua"))()
netUi = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua"))()
