-- Shared EdgeTX Color/Mono Lua test harness loaded by Go Fengari runner (lua_regression_test.go).
-- Each *_test.lua file runs in a fresh Fengari Lua 5.3 VM with this harness pre-loaded.

nowTick = 100
LCD_W, LCD_H = 480, 272
BLINK, INVERS, RIGHT, ERASE, FORCE, BOLD, TINSIZE, SMLSIZE, MIDSIZE, DBLSIZE, XXLSIZE, CENTER, CUSTOM_COLOR =
  1, 2, 4, 8, 0, 16, 32, 64, 128, 256, 512, 1024, 2048
SOLID, DOTTED = 0, 1
EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_ENTER_LONG, EVT_VIRTUAL_EXIT = 101, 102, 103, 104, 105
EVT_VIRTUAL_NEXT_PAGE, EVT_VIRTUAL_PREV_PAGE = 106, 107
EVT_TOUCH_FIRST, EVT_TOUCH_BREAK, EVT_TOUCH_TAP = 201, 202, 203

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
function loadScript(p)
  local src = __HOST_READ(p)
  if not src then return nil, "not found: " .. tostring(p) end
  return load(src, "@" .. p)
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
  local it = table.remove(rxQueue, 1)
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

local function decodeWordSpriteLabel(path)
  local fname = tostring(path or ""):match("([^/]+)%.png$")
  if not fname then return nil end
  if fname == "pb_badge" then return "PB" end
  if fname == "on_badge" then return "ON" end
  if fname == "off_badge" then return "OFF" end
  local slug = fname:match("^lbl_[a-z]+_(.+)$")
  if not slug then return nil end
  if slug == "wi_fi_needed" then return "WI-FI NEEDED" end
  if slug == "tc_seat" then return "+ Seat" end
  local tc = slug:match("^tc_(.+)$")
  if tc then
    return tc:sub(1, 1):upper() .. tc:sub(2)
  end
  return (slug:gsub("_", " "):upper())
end

Bitmap = {
  open = function(p)
    if not lcd.RGB then return nil end
    local lbl = decodeWordSpriteLabel(p)
    if __HOST_BITMAP_SIZE then
      local w, h = __HOST_BITMAP_SIZE(tostring(p or ""))
      if not w then
        error("Bitmap.open missing or invalid PNG on disk: " .. tostring(p), 2)
      end
      return { path = tostring(p), w = w, h = h, label = lbl }
    end
    return { path = tostring(p), w = 16, h = 16, label = lbl }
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
  local origBmp = lcd.drawBitmap
  lcd.drawText = function(x, y, s, fl)
    drawn[#drawn + 1] = tostring(s)
    return orig(x, y, s, fl)
  end
  lcd.drawBitmap = function(bmp, x, y, scale)
    if type(bmp) == "table" and bmp.label then
      drawn[#drawn + 1] = tostring(bmp.label)
    end
    return origBmp(bmp, x, y, scale)
  end
  local ok, err = pcall(fn)
  lcd.drawText = orig
  lcd.drawBitmap = origBmp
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
    nowTick = 100
    LCD_W, LCD_H = 480, 272
    lcd.RGB = defaultRgb
    rxQueue = {}
    txLog = {}
    onTxPush = nil
    local ok, err = xpcall(tc.fn, debug.traceback)
    if ok then
      passed = passed + 1
    else
      failures[#failures + 1] = string.format("FAIL [%s]:\n%s", tc.name, tostring(err))
    end
  end
  if #failures > 0 then
    error(string.format("%d/%d Lua test(s) failed:\n\n%s", #failures, #_tests, table.concat(failures, "\n\n")), 0)
  end
end

prim = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua"))()
netUi = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua"))()
