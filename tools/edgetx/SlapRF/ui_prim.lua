-- Shared SlapRF Color-LCD UI Primitives (/SCRIPTS/TOOLS/SlapRF/ui_prim.lua)
-- Loaded on-demand via EdgeTX loadScript() so each compiled Lua chunk stays small & watchdog-safe.
local M = {}

local FH_STD = 17
local FH_SML = 16
local FH_TIN = 10

local mfloor, mabs, mmax, mmin = math.floor, math.abs, math.max, math.min
local matan2 = math.atan2 or math.atan
local sbyte, ssub, srep, sfmt = string.byte, string.sub, string.rep, string.format
local widthCache = {}
local widthCacheCnt = 0

local IMG_BASE = "/SCRIPTS/TOOLS/SlapRF/img/"
local bmpCache = {}
local bmpSizeCache = {}
local colorMetaRgbFn = nil
local colorToneMap = nil
local colorPilotSlotMap = nil
local pillBgPalMap = nil
local pillFgPalMap = nil
local c3Fills = nil
local c3Rims = nil
local c3Fgs = nil
local cBgExact = nil
local cSurfExact = nil
local cSurf2Exact = nil
local neutralBorderMap = nil
local colorToRgb = nil
local cornerLutCache = {}
local ensureColorMaps, getCornerLut

function M.getBitmap(name)
  if not name or not Bitmap or not Bitmap.open or not lcd.RGB or not lcd.drawBitmap then
    return nil
  end
  local hit = bmpCache[name]
  if hit ~= nil then
    return hit or nil
  end
  local bmp = Bitmap.open(IMG_BASE .. name .. ".png")
  bmpCache[name] = bmp or false
  if bmp and Bitmap.getSize then
    local bw, bh = Bitmap.getSize(bmp)
    if type(bw) == "number" and bw > 0 then
      bmpSizeCache[name] = { bw, bh }
    end
  end
  return bmp
end

function M.getBitmapInfo(name)
  local bmp = M.getBitmap(name)
  if not bmp then return nil, 0, 0 end
  local sz = bmpSizeCache[name]
  if sz then return bmp, sz[1], sz[2] end
  return bmp, 16, 11
end

function M.drawSprite(name, x, y)
  local bmap = lcd.drawBitmap
  if not bmap then return false end
  local bmp = M.getBitmap(name)
  if not bmp then return false end
  bmap(bmp, mfloor(x), mfloor(y))
  return true
end

function M.vcenter(y, h, fh)
  return y + mfloor((h - fh) / 2)
end

function M.measureTextW(txt, szFl, smallFont)
  local s = tostring(txt or "")
  if s == "" then return 0 end
  local sz = lcd.sizeText
  if sz then
    local k = tostring(szFl or 0) .. "\0" .. s
    local hit = widthCache[k]
    if hit then return hit end
    local w = sz(s, szFl)
    if type(w) == "number" and w > 0 then
      if widthCacheCnt >= 256 then
        widthCache = {}
        widthCacheCnt = 0
      end
      widthCache[k] = w
      widthCacheCnt = widthCacheCnt + 1
      return w
    end
  end
  return mfloor(#s * (smallFont and 7.5 or 9.0))
end

-- Short audible click so every tap / ENTER on a button confirms it registered.
function M.fire(b, touch)
  if not b or not b.action then return end
  -- >= 30 ms + PLAY_NOW so the click survives EdgeTX "Beep Length: Short/Extra Short" (same as keyboard taps)
  if not b.noClickTone and playTone then playTone(1560, 34, 0, PLAY_NOW or 0, -18) end
  b.action(touch)
end

-- Crisp audible tick when the jog wheel / page button moves focus.
function M.wheelTick()
  if playTone then playTone(1320, 30, 0, PLAY_NOW or 0, -24) end
end

-- Repaint only the 1px rounded border of an existing box (0 LVGL ops via direct-RAM drawPoint!).
-- In the borderless Matte Carbon theme, unfocusing a neutral border erases the Volt ring back to the tile fill.
function M.repaintBoxBorder(x, y, w, h, bCol, outCol, bgCol, keepBorder)
  if w <= 4 or h <= 4 then return end
  ensureColorMaps()
  local x1, y1 = x + w - 1, y + h - 1
  local out = outCol or cBgExact or 0
  local isNeutral = (not keepBorder) and neutralBorderMap and bCol and neutralBorderMap[bCol]
  local fillCol = bgCol or ((out == cSurfExact) and cSurf2Exact or cSurfExact)
  local effRim = isNeutral and (fillCol or bCol) or bCol
  local pt = lcd.drawPoint
  if not pt then
    local dLine = lcd.drawLine
    dLine(x + 2, y, x1 - 2, y, SOLID, effRim)
    dLine(x + 2, y1, x1 - 2, y1, SOLID, effRim)
    dLine(x, y + 2, x, y1 - 2, SOLID, effRim)
    dLine(x1, y + 2, x1, y1 - 2, SOLID, effRim)
    return
  end
  local csz = (w >= 12 and h >= 12) and 5 or 4
  for px = x + csz, x1 - csz do
    pt(px, y, effRim)
    pt(px, y1, effRim)
  end
  for py = y + csz, y1 - csz do
    pt(x, py, effRim)
    pt(x1, py, effRim)
  end
  local lut = getCornerLut(csz, fillCol or effRim, effRim, out, true)
  for i = 1, #lut do
    local e = lut[i]
    local dx, dy, col = e[1], e[2], e[3]
    pt(x + dx, y + dy, col)
    pt(x1 - dx, y + dy, col)
    pt(x + dx, y1 - dy, col)
    pt(x1 - dx, y1 - dy, col)
  end
end

-- Fast partial focus repaint: when only `focusIdx` moved on a jog-wheel step and both old & new
-- controls expose a self-contained `.repaint(focused)` closure, repaint just those two controls
-- (~4 LVGL ops / <3 ms) instead of re-rasterizing the entire 480x272 screen (~180 ms).
function M.tryFastFocus(buttons, prevFocus, newFocus)
  if prevFocus == newFocus or not buttons or newFocus <= 0 then return false end
  local bNew = buttons[newFocus]
  if not bNew or not bNew.repaint then return false end
  local bOld = (prevFocus and prevFocus > 0) and buttons[prevFocus] or nil
  if prevFocus and prevFocus > 0 and (not bOld or not bOld.repaint) then return false end
  if bOld then bOld.repaint(false) end
  bNew.repaint(true)
  return true
end

-- Returns false when frame `d` is identical to the last frame seen for the same (page, subpage/chunk),
-- ignoring invisible Wi-Fi RSSI beacon jitter on PAGE_BP_LINK (0x10) and steady 1 Hz server clocks
-- on screens that either do not show a clock or animate their own smooth local clock.
function M.frameChanged(store, d)
  if not d or not store then return true end
  local pg = d[4] or 0
  local b5 = d[5] or 0
  local b6 = d[6] or 0
  local sub = 0
  if pg == 0x12 then
    if b5 % 32 >= 16 then sub = 0x1000 + (d[13] or 0)
    elseif b5 % 64 >= 32 then sub = 0x2000 + (b6 % 128)
    elseif b5 % 128 >= 64 then sub = 0x4000 + (b6 % 128)
    elseif b5 % 16 >= 8 then sub = 0x0800 + (d[8] or 0)
    elseif b5 >= 128 then sub = 0x8000 + (d[8] or 0)
    end
  elseif pg == 0x13 then
    sub = (b6 >= 128 and 0x8000 or 0) + (b6 % 128)
  elseif pg == 0x14 then
    if b5 == 0xFD then sub = 0xFD00 + (d[7] or 0)
    elseif (d[7] or 0) == 0x20 then sub = 0xFE00 + (d[14] or 0)
    else sub = mfloor((d[7] or 0) / 8)
    end
  elseif pg == 0x15 then
    if b6 == 0xFF then sub = 0xFF00 + (d[8] or 0)
    elseif b6 == 0xFE or b6 == 0xFD then sub = b6 * 256
    elseif (d[25] or 0) == 0xFD then sub = 0xFD01
    else sub = mfloor(((d[25] or 0) % 64) / 8)
    end
  elseif pg == 0x16 then
    sub = ((b5 == 0xFE) and 0xFE00 or 0x8000) + (d[8] or 0)
  elseif pg == 0x17 then
    sub = (b6 == 0xFC) and (0xFC00 + b5) or ((b6 == 0xFE or b6 == 0xFF) and (b6 * 256) or 0)
  elseif pg == 0x18 then
    sub = (b5 >= 128) and (((b5 % 64 >= 32) and 0x2000 or 0x1000) + (d[11] or 0)) or b6
  elseif pg == 0x19 then
    sub = (b6 == 0xFC) and (0xFC00 + b5) or (d[8] or 0)
  elseif pg == 0x1A then
    sub = b6
  elseif pg == 0x1B then
    sub = (b5 % 8) * 256 + (d[17] or 0)
  elseif pg == 0x1C then
    sub = ((b5 >= 128) and 0x8000 or 0) + (d[8] or 0)
  elseif pg == 0x1D or pg == 0x0F then
    sub = d[8] or 0
  end
  local skipBpRssi = (pg == 0x10 and not store.open)
  local skipP11Clk = (pg == 0x11) and (store.hideClk or (b5 % 4 >= 2 and b6 % 8 ~= 2 and store.estClk and mabs(((d[7] or 0) + ((d[8] or 0) % 64) * 256) - store.estClk) < 3))
  local skipP13Clk = (pg == 0x13) and (store.hideClk or (b5 % 2 == 1 and store.estClk and mabs(((d[7] or 0) + (d[8] or 0) * 256) - store.estClk) < 3))
  local skipP17Clk = (pg == 0x17 and sub == 0 and store.hideP17Clk)
  local s = #d
  for i = 4, #d do
    local v = d[i] or 0
    if skipBpRssi and i == 6 then
      v = 0
    elseif skipP11Clk and (i == 7 or i == 8) then
      v = (i == 8) and (mfloor(v / 64) * 64) or 0
    elseif skipP13Clk and (i == 7 or i == 8) then
      v = 0
    elseif skipP17Clk and (i == 55 or i == 56) then
      v = 0
    end
    s = (s * 31 + v) % 2147483629
  end
  local sums = store.fsum
  if not sums then sums = {}; store.fsum = sums end
  local k = pg * 131072 + sub
  if sums[k] == s then return false end
  sums[k] = s
  return true
end

-- Borderless Matte Carbon elevated box (follows the flat keycap aesthetic: 1 LVGL op, zero gray outlines,
-- smooth RGB565 anti-aliased corners; Volt focus & semantic borders still render crisply!).
function M.drawBox(x, y, w, h, bg, bord, r, outerBg, defaultOuter, keepBorder)
  if w <= 0 or h <= 0 then return end
  ensureColorMaps()
  local out = outerBg or defaultOuter or cBgExact or 0
  local rad = r or 7
  local bCol = bord or bg
  local isNeutral = (not keepBorder) and neutralBorderMap and bCol and neutralBorderMap[bCol]
  -- If a C_SURF button sits directly on a C_SURF bar (e.g. Back '<' button in header), elevate it to C_SURF2 keycap!
  if isNeutral and bg == out and bg == cSurfExact and cSurf2Exact then
    bg = cSurf2Exact
  end
  local effRim = (isNeutral and bg ~= out) and bg or bCol
  if rad <= 1 or w < 10 or h < 10 then
    lcd.drawFilledRectangle(x, y, w, h, bg)
    if effRim ~= bg and w > 2 and h > 2 then
      lcd.drawRectangle(x, y, w, h, effRim)
    end
    return
  end
  local csz = (rad >= 5 and w >= 12 and h >= 12) and 5 or 4
  if effRim == bg then
    -- Borderless flat carbon tile: 1 single fillRect + AA corner trim against outerBg!
    lcd.drawFilledRectangle(x, y, w, h, bg)
    local pt = lcd.drawPoint
    if pt then
      local x1, y1 = x + w - 1, y + h - 1
      local lut = getCornerLut(csz, bg, bg, out)
      for i = 1, #lut do
        local e = lut[i]
        local dx, dy, col = e[1], e[2], e[3]
        pt(x + dx, y + dy, col)
        pt(x1 - dx, y + dy, col)
        pt(x + dx, y1 - dy, col)
        pt(x1 - dx, y1 - dy, col)
      end
    end
  else
    M.drawAARoundRect(x, y, w, h, csz, bg, effRim, out)
  end
end

function M.drawChevron(cx, cy, dir, halfH, col)
  if M.drawSprite("chev_" .. ((dir and dir < 0) and "l_" or "r_") .. M.toneForColor(col, "sub"), cx - 5, cy - 5) then
    return
  end
  local h = math.floor(halfH or 4)
  local tipX = cx + dir * 2
  local armX = cx - dir * 2
  local dLine = lcd.drawLine
  dLine(armX, cy - h, tipX, cy, SOLID, col)
  dLine(tipX, cy, armX, cy + h, SOLID, col)
  dLine(armX + 1, cy - h, tipX + 1, cy, SOLID, col)
  dLine(tipX + 1, cy, armX + 1, cy + h, SOLID, col)
end

local function pRect(x, y, w, h, col)
  local pt = lcd.drawPoint
  if pt then
    for dy = 0, h - 1 do
      for dx = 0, w - 1 do
        pt(x + dx, y + dy, col)
      end
    end
  else
    lcd.drawFilledRectangle(x, y, w, h, col)
  end
end

local IC16_GOOD = { check = true, signal = true, play = true, pulse = true }
local IC16_BAD  = { unlink = true, trash = true, strike = true, close = true, stop = true }
local IC16_ALL  = {
  play = true, pause = true, stop = true, plus = true, check = true, close = true, zap = true, pulse = true,
  signal = true, gear = true, refresh = true, arrow = true, swap = true, steps = true, strike = true,
  trash = true, signout = true, unlink = true,
}
local IC12_GOOD = { check = true, play = true }
local IC12_ALL  = {
  play = true, pause = true, stop = true, plus = true, check = true, close = true, zap = true, pulse = true,
  gear = true, lock = true, trash = true, up = true,
}

local function drawIconSprite(cx, cy, kind, col, is16)
  if not lcd.RGB or not lcd.drawBitmap then return false end
  local t = M.toneForColor(col, "sub")
  if is16 then
    if not IC16_ALL[kind] then return false end
    local it = (t == "acc" or t == "txt" or t == "sub" or t == "ink") and t
      or ((t == "good" and IC16_GOOD[kind]) and "good")
      or ((t == "bad" and IC16_BAD[kind]) and "bad")
      or ((t == "good") and "acc" or "sub")
    return M.drawSprite("ic16_" .. kind .. "_" .. it, cx - 8, cy - 8)
  else
    if not IC12_ALL[kind] then return false end
    local it = (t == "acc" or t == "txt" or t == "sub" or t == "ink") and t
      or ((t == "good" and IC12_GOOD[kind]) and "good")
      or ((t == "good") and "acc" or "sub")
    return M.drawSprite("ic12_" .. kind .. "_" .. it, cx - 6, cy - 6)
  end
end

function M.drawBtnIcon16(cx, cy, kind, col, bgCol)
  if drawIconSprite(cx, cy, kind, col, true) then return end
  local pt = lcd.drawPoint or function(x, y, c) lcd.drawFilledRectangle(x, y, 1, 1, c) end
  if kind == "signout" then
    pRect(cx - 8, cy - 7, 2, 15, col)
    pRect(cx - 8, cy - 7, 7, 2, col)
    pRect(cx - 8, cy + 6, 7, 2, col)
    pRect(cx - 3, cy - 1, 10, 2, col)
    for i = 0, 4 do
      pRect(cx + 6 - i, cy - i, 2, 1, col)
      pRect(cx + 6 - i, cy + i, 2, 1, col)
    end
    pRect(cx + 7, cy - 1, 1, 3, col)
  elseif kind == "unlink" then
    pRect(cx - 7, cy - 4, 5, 2, col)
    pRect(cx - 7, cy + 3, 5, 2, col)
    pRect(cx - 8, cy - 3, 2, 7, col)
    pRect(cx + 3, cy - 4, 5, 2, col)
    pRect(cx + 3, cy + 3, 5, 2, col)
    pRect(cx + 7, cy - 3, 2, 7, col)
    pRect(cx - 4, cy - 1, 9, 2, col)
    if bgCol then
      for i = -7, 7 do
        pt(cx + i - 1, cy + i + 1, bgCol)
        pt(cx + i + 1, cy + i - 1, bgCol)
        pt(cx + i + 2, cy + i - 1, bgCol)
      end
    end
    for i = -7, 7 do
      pt(cx + i, cy + i, col)
      pt(cx + i + 1, cy + i, col)
    end
  elseif kind == "play" then
    for dy = -7, 7 do
      local span = math.max(1, math.floor((8 - math.abs(dy)) * 1.35 + 0.5))
      pRect(cx - 5, cy + dy, span, 1, col)
    end
  elseif kind == "pause" then
    pRect(cx - 5, cy - 7, 3, 14, col)
    pRect(cx + 2, cy - 7, 3, 14, col)
  elseif kind == "stop" then
    pRect(cx - 6, cy - 6, 12, 12, col)
  elseif kind == "plus" then
    pRect(cx - 6, cy - 1, 13, 2, col)
    pRect(cx - 1, cy - 6, 2, 13, col)
  elseif kind == "check" then
    for i = 0, 4 do pRect(cx - 7 + i, cy + i, 2, 2, col) end
    for i = 0, 9 do pRect(cx - 3 + i, cy + 4 - i, 2, 2, col) end
  elseif kind == "gear" then
    for dy = -6, 6 do
      for dx = -6, 6 do
        local d2 = dx * dx + dy * dy
        if d2 >= 10 and d2 <= 32 then pt(cx + dx, cy + dy, col) end
      end
    end
    pRect(cx - 1, cy - 8, 3, 3, col)
    pRect(cx - 1, cy + 6, 3, 3, col)
    pRect(cx - 8, cy - 1, 3, 3, col)
    pRect(cx + 6, cy - 1, 3, 3, col)
    pRect(cx - 6, cy - 6, 3, 3, col)
    pRect(cx + 4, cy - 6, 3, 3, col)
    pRect(cx - 6, cy + 4, 3, 3, col)
    pRect(cx + 4, cy + 4, 3, 3, col)
  elseif kind == "swap" then
    pRect(cx - 7, cy - 5, 11, 2, col)
    for i = 0, 3 do
      pt(cx + 6 - i, cy - 5 - i, col); pt(cx + 5 - i, cy - 5 - i, col)
      pt(cx + 6 - i, cy - 4 + i, col); pt(cx + 5 - i, cy - 4 + i, col)
    end
    pRect(cx - 4, cy + 4, 11, 2, col)
    for i = 0, 3 do
      pt(cx - 7 + i, cy + 4 - i, col); pt(cx - 6 + i, cy + 4 - i, col)
      pt(cx - 7 + i, cy + 5 + i, col); pt(cx - 6 + i, cy + 5 + i, col)
    end
  elseif kind == "zap" then
    local rows = {
      {-8,2,1},{-7,1,2},{-6,0,3},{-5,-1,4},{-4,-2,5},{-3,-3,5},{-2,-4,6},{-1,-5,10},
      {0,-5,10},{1,-1,6},{2,-1,5},{3,-2,5},{4,-2,4},{5,-2,3},{6,-3,2},{7,-3,1},
    }
    for i = 1, #rows do pRect(cx + rows[i][2], cy + rows[i][1], rows[i][3], 1, col) end
  elseif kind == "pulse" then
    pRect(cx - 1, cy - 1, 3, 3, col)
    local inner = {
      {-3,-4},{-4,-3},{-4,-2},{-5,-1},{-5,0},{-5,1},{-4,2},{-4,3},{-3,4},
      {-3,-3},{-4,-1},{-4,0},{-4,1},{-3,3},
    }
    for i = 1, #inner do
      pt(cx + inner[i][1], cy + inner[i][2], col)
      pt(cx - inner[i][1], cy + inner[i][2], col)
    end
    local outer = {
      {-5,-7},{-6,-6},{-7,-5},{-7,-4},{-8,-3},{-8,-2},{-8,-1},{-8,0},{-8,1},{-8,2},{-8,3},{-7,4},{-7,5},{-6,6},{-5,7},
      {-6,-5},{-7,-3},{-7,-2},{-7,-1},{-7,0},{-7,1},{-7,2},{-7,3},{-6,5},
    }
    for i = 1, #outer do
      pt(cx + outer[i][1], cy + outer[i][2], col)
      pt(cx - outer[i][1], cy + outer[i][2], col)
    end
  elseif kind == "refresh" then
    for dy = -7, 7 do
      for dx = -7, 7 do
        local d2 = dx * dx + dy * dy
        if d2 >= 24 and d2 <= 49 and not (dx < -1 and dy < -1) then
          pt(cx + dx, cy + dy, col)
        end
      end
    end
    pRect(cx - 7, cy - 7, 2, 6, col)
    pRect(cx - 7, cy - 3, 6, 2, col)
  elseif kind == "arrow" then
    pRect(cx - 7, cy - 1, 13, 2, col)
    for i = 0, 5 do
      pRect(cx + 6 - i, cy - i, 2, 1, col)
      pRect(cx + 6 - i, cy + i, 2, 1, col)
    end
  elseif kind == "steps" then
    for _, dy in ipairs({-5, 0, 5}) do
      pRect(cx - 7, cy + dy - 1, 3, 2, col)
      pRect(cx - 2, cy + dy - 1, 9, 2, col)
    end
  elseif kind == "strike" then
    pRect(cx - 4, cy - 5, 8, 2, col)
    pRect(cx - 5, cy - 4, 2, 3, col)
    pRect(cx - 6, cy - 1, 13, 2, col)
    pRect(cx + 3, cy + 1, 2, 3, col)
    pRect(cx - 4, cy + 4, 8, 2, col)
  elseif kind == "trash" then
    pRect(cx - 2, cy - 7, 5, 2, col)
    pRect(cx - 6, cy - 5, 13, 2, col)
    pRect(cx - 5, cy - 3, 2, 9, col)
    pRect(cx + 4, cy - 3, 2, 9, col)
    pRect(cx - 5, cy + 5, 11, 2, col)
    pRect(cx - 2, cy - 1, 1, 5, col)
    pRect(cx + 1, cy - 1, 1, 5, col)
  elseif kind == "close" then
    for i = -6, 6 do
      pRect(cx + i, cy + i, 2, 2, col)
      pRect(cx + i, cy - i - 1, 2, 2, col)
    end
  end
end

-- 0-LVGL-op Bresenham pixel line (uses lcd.drawPoint directly in RGB565 RAM)
function M.drawPixelLine(x1, y1, x2, y2, col)
  local pt = lcd.drawPoint
  if not pt then lcd.drawLine(x1, y1, x2, y2, SOLID, col); return end
  x1, y1, x2, y2 = math.floor(x1), math.floor(y1), math.floor(x2), math.floor(y2)
  local dx = math.abs(x2 - x1)
  local dy = -math.abs(y2 - y1)
  local sx = x1 < x2 and 1 or -1
  local sy = y1 < y2 and 1 or -1
  local err = dx + dy
  while true do
    pt(x1, y1, col)
    if x1 == x2 and y1 == y2 then break end
    local e2 = 2 * err
    if e2 >= dy then err = err + dy; x1 = x1 + sx end
    if e2 <= dx then err = err + dx; y1 = y1 + sy end
  end
end

-- Crisp anti-aliased icon for 24px title-bar action pills
function M.drawPillIcon(cx, cy, kind, col)
  if drawIconSprite(cx, cy, kind, col, false) then return end
  if kind == "up" then
    -- Upward arrow (for TOP)
    pRect(cx, cy - 4, 2, 9, col)
    for i = 0, 3 do
      pRect(cx - i, cy - 4 + i, 2, 1, col)
      pRect(cx + i, cy - 4 + i, 2, 1, col)
    end
  elseif kind == "trash" then
    -- Compact 9x9 trash can (for DELETE Lxxx)
    pRect(cx - 2, cy - 5, 5, 1, col)
    pRect(cx - 4, cy - 3, 9, 1, col)
    pRect(cx - 3, cy - 2, 1, 6, col)
    pRect(cx + 3, cy - 2, 1, 6, col)
    pRect(cx - 3, cy + 4, 7, 1, col)
    pRect(cx - 1, cy - 1, 1, 4, col)
    pRect(cx + 1, cy - 1, 1, 4, col)
  elseif kind == "close" then
    -- Crisp 9x9 X (for CLEAR ALL)
    for i = -3, 3 do
      pRect(cx + i, cy + i, 2, 1, col)
      pRect(cx + i, cy - i, 2, 1, col)
    end
  end
end

function M.drawBtnIcon(cx, cy, kind, col, bgCol, large)
  if large or kind == "signout" or kind == "unlink" or kind == "swap" or kind == "refresh" or kind == "arrow" or kind == "steps" or kind == "strike" or kind == "trash" then
    M.drawBtnIcon16(cx, cy, kind, col, bgCol)
    return
  end
  if drawIconSprite(cx, cy, kind, col, false) then return end
  if kind == "plus" then
    lcd.drawFilledRectangle(cx - 4, cy - 1, 9, 2, col)
    lcd.drawFilledRectangle(cx - 1, cy - 4, 2, 9, col)
  elseif kind == "check" then
    lcd.drawLine(cx - 4, cy, cx - 1, cy + 3, SOLID, col)
    lcd.drawLine(cx - 1, cy + 3, cx + 4, cy - 3, SOLID, col)
    lcd.drawLine(cx - 4, cy - 1, cx - 1, cy + 2, SOLID, col)
    lcd.drawLine(cx - 1, cy + 2, cx + 4, cy - 4, SOLID, col)
  elseif kind == "zap" then
    -- Crisp lightning bolt icon (matches web icons.zap for Push VTX)
    lcd.drawLine(cx + 1, cy - 5, cx - 3, cy,     SOLID, col)
    lcd.drawLine(cx + 2, cy - 5, cx - 2, cy,     SOLID, col)
    lcd.drawLine(cx - 3, cy,     cx + 2, cy,     SOLID, col)
    lcd.drawLine(cx - 3, cy + 1, cx + 2, cy + 1, SOLID, col)
    lcd.drawLine(cx + 2, cy,     cx - 2, cy + 5, SOLID, col)
    lcd.drawLine(cx + 3, cy,     cx - 1, cy + 5, SOLID, col)
  elseif kind == "pulse" then
    if lcd.drawFilledCircle then
      lcd.drawFilledCircle(cx - 2, cy, 2, col)
    else
      lcd.drawFilledRectangle(cx - 3, cy - 1, 3, 3, col)
    end
    lcd.drawLine(cx + 1, cy - 3, cx + 3, cy, SOLID, col)
    lcd.drawLine(cx + 3, cy, cx + 1, cy + 3, SOLID, col)
    lcd.drawLine(cx + 3, cy - 5, cx + 5, cy, SOLID, col)
    lcd.drawLine(cx + 5, cy, cx + 3, cy + 5, SOLID, col)
  elseif kind == "pause" then
    lcd.drawFilledRectangle(cx - 3, cy - 4, 2, 8, col)
    lcd.drawFilledRectangle(cx + 1, cy - 4, 2, 8, col)
  elseif kind == "play" then
    for dx = 0, 7 do
      local hh = math.floor((7 - dx) * 0.65)
      lcd.drawLine(cx - 3 + dx, cy - hh, cx - 3 + dx, cy + hh, SOLID, col)
    end
  elseif kind == "stop" then
    lcd.drawFilledRectangle(cx - 4, cy - 4, 8, 8, col)
  elseif kind == "arrow" then
    pRect(cx - 7, cy - 1, 13, 2, col)
    for i = 0, 5 do
      pRect(cx + 6 - i, cy - i, 2, 1, col)
      pRect(cx + 6 - i, cy + i, 2, 1, col)
    end
  elseif kind == "steps" then
    for _, dy in ipairs({-5, 0, 5}) do
      pRect(cx - 7, cy + dy - 1, 3, 2, col)
      pRect(cx - 2, cy + dy - 1, 9, 2, col)
    end
  elseif kind == "strike" then
    pRect(cx - 4, cy - 5, 8, 2, col)
    pRect(cx - 5, cy - 4, 2, 3, col)
    pRect(cx - 6, cy - 1, 13, 2, col)
    pRect(cx + 3, cy + 1, 2, 3, col)
    pRect(cx - 4, cy + 4, 8, 2, col)
  elseif kind == "trash" then
    pRect(cx - 2, cy - 7, 5, 2, col)
    pRect(cx - 6, cy - 5, 13, 2, col)
    pRect(cx - 5, cy - 3, 2, 9, col)
    pRect(cx + 4, cy - 3, 2, 9, col)
    pRect(cx - 5, cy + 5, 11, 2, col)
    pRect(cx - 2, cy - 1, 1, 5, col)
    pRect(cx + 1, cy - 1, 1, 5, col)
  elseif kind == "close" then
    lcd.drawLine(cx - 4, cy - 4, cx + 4, cy + 4, SOLID, col)
    lcd.drawLine(cx - 3, cy - 4, cx + 4, cy + 3, SOLID, col)
    lcd.drawLine(cx - 4, cy + 4, cx + 4, cy - 4, SOLID, col)
    lcd.drawLine(cx - 3, cy + 4, cx + 4, cy - 3, SOLID, col)
  elseif kind == "gear" then
    -- Crisp 8-tooth vector gear icon (outer ring + cardinal/diagonal teeth + center hole)
    lcd.drawFilledRectangle(cx - 1, cy - 6, 3, 2, col)
    lcd.drawFilledRectangle(cx - 1, cy + 5, 3, 2, col)
    lcd.drawFilledRectangle(cx - 6, cy - 1, 2, 3, col)
    lcd.drawFilledRectangle(cx + 5, cy - 1, 2, 3, col)
    lcd.drawFilledRectangle(cx - 5, cy - 5, 2, 2, col)
    lcd.drawFilledRectangle(cx + 4, cy - 5, 2, 2, col)
    lcd.drawFilledRectangle(cx - 5, cy + 4, 2, 2, col)
    lcd.drawFilledRectangle(cx + 4, cy + 4, 2, 2, col)
    lcd.drawLine(cx - 3, cy - 4, cx + 3, cy - 4, SOLID, col)
    lcd.drawLine(cx - 3, cy + 4, cx + 3, cy + 4, SOLID, col)
    lcd.drawLine(cx - 4, cy - 3, cx - 4, cy + 3, SOLID, col)
    lcd.drawLine(cx + 4, cy - 3, cx + 4, cy + 3, SOLID, col)
    lcd.drawLine(cx - 2, cy - 3, cx + 2, cy - 3, SOLID, col)
    lcd.drawLine(cx - 2, cy + 3, cx + 2, cy + 3, SOLID, col)
    lcd.drawLine(cx - 3, cy - 2, cx - 3, cy + 2, SOLID, col)
    lcd.drawLine(cx + 3, cy - 2, cx + 3, cy + 2, SOLID, col)
  end
end

function M.drawDotsText(cx, y, baseTxt, phase, fg, szFl, smallFont)
  local fullW = M.measureTextW(baseTxt .. "...", szFl, smallFont)
  local tx = cx - math.floor(fullW / 2)
  lcd.drawText(tx, y, baseTxt .. string.rep(".", phase % 4), fg + szFl)
end

function M.drawBackspaceIcon(bx, by, col)
  local t = M.toneForColor(col, "sub")
  if t ~= "ink" and t ~= "acc" then t = "sub" end
  if M.drawSprite("bksp_" .. t, bx - 13, by - 8) then return end
  local dLine = lcd.drawLine
  dLine(bx - 13, by, bx - 6, by - 7, SOLID, col)
  dLine(bx - 13, by, bx - 6, by + 7, SOLID, col)
  dLine(bx - 6, by - 7, bx + 11, by - 7, SOLID, col)
  dLine(bx - 6, by + 7, bx + 11, by + 7, SOLID, col)
  dLine(bx + 11, by - 7, bx + 11, by + 7, SOLID, col)
  dLine(bx - 1, by - 3, bx + 6, by + 4, SOLID, col)
  dLine(bx - 1, by + 4, bx + 6, by - 3, SOLID, col)
end

function M.drawEyeIcon(cx, cy, col, revealed)
  local t = M.toneForColor(col, "sub")
  if revealed then
    local et = (t == "ink") and "ink" or "acc"
    if M.drawSprite("eye_on_" .. et, cx - 11, cy - 8) then return end
  else
    if t ~= "ink" and t ~= "acc" then t = "sub" end
    if M.drawSprite("eye_off_" .. t, cx - 11, cy - 8) then return end
  end
  local dLine = lcd.drawLine
  dLine(cx - 10, cy, cx - 5, cy - 5, SOLID, col)
  dLine(cx - 5, cy - 5, cx + 5, cy - 5, SOLID, col)
  dLine(cx + 5, cy - 5, cx + 10, cy, SOLID, col)
  dLine(cx - 10, cy, cx - 5, cy + 5, SOLID, col)
  dLine(cx - 5, cy + 5, cx + 5, cy + 5, SOLID, col)
  dLine(cx + 5, cy + 5, cx + 10, cy, SOLID, col)
  if lcd.drawFilledCircle then
    lcd.drawFilledCircle(cx, cy, 3, col)
  else
    lcd.drawFilledRectangle(cx - 2, cy - 2, 5, 5, col)
  end
  if not revealed then
    dLine(cx - 8, cy + 6, cx + 8, cy - 6, SOLID, col)
  end
end

function M.drawLockIcon(cx, cy, col)
  if drawIconSprite(cx, cy, "lock", col, false) then return end
  -- Shackle (U-arch on top)
  lcd.drawLine(cx - 3, cy - 1, cx - 3, cy - 5, SOLID, col)
  lcd.drawLine(cx + 3, cy - 1, cx + 3, cy - 5, SOLID, col)
  lcd.drawLine(cx - 2, cy - 6, cx + 2, cy - 6, SOLID, col)
  -- Lock body
  lcd.drawFilledRectangle(cx - 5, cy - 1, 11, 8, col)
end

function M.drawTrashIcon(cx, cy, col)
  if drawIconSprite(cx, cy, "trash", col, false) then return end
  -- Lid handle + lid bar
  lcd.drawLine(cx - 2, cy - 6, cx + 2, cy - 6, SOLID, col)
  lcd.drawLine(cx - 5, cy - 4, cx + 5, cy - 4, SOLID, col)
  -- Can body + vertical ribs
  lcd.drawRectangle(cx - 4, cy - 3, 9, 10, col)
  lcd.drawLine(cx - 1, cy - 1, cx - 1, cy + 4, SOLID, col)
  lcd.drawLine(cx + 1, cy - 1, cx + 1, cy + 4, SOLID, col)
end

function M.drawSlapRfLogo(cx, cy, cAccent, cAccBord, cacheTbl)
  if M.drawSprite("logo", cx - 26, cy - 26) then
    return
  end
  local pt = lcd.drawPoint
  if pt then
    if not cacheTbl.splashPts then
      local pts = {}
      local function addArc(r, a0, a1, ci)
        for a = a0, a1, 5 do
          local rad = a * 0.01745329
          local cs, sn = math.cos(rad), math.sin(rad)
          pts[#pts + 1] = math.floor(cx + r * cs + 0.5)
          pts[#pts + 1] = math.floor(cy + r * sn + 0.5)
          pts[#pts + 1] = ci
        end
      end
      addArc(17, 20, 290, 1)
      addArc(17, 310, 360, 1)
      addArc(24, 308, 362, 2)
      cacheTbl.splashPts = pts
    end
    local pts = cacheTbl.splashPts
    for i = 1, #pts, 3 do
      local px, py = pts[i], pts[i + 1]
      local col = (pts[i + 2] == 1) and cAccent or cAccBord
      pt(px, py, col)
      pt(px + 1, py, col)
      pt(px, py + 1, col)
    end
  end
  lcd.drawLine(cx, cy, cx + 10, cy - 8, SOLID, cAccent)
  lcd.drawLine(cx, cy - 1, cx + 10, cy - 9, SOLID, cAccent)
  if lcd.drawFilledCircle then
    lcd.drawFilledCircle(cx, cy, 4, cAccent)
  else
    lcd.drawFilledRectangle(cx - 2, cy - 2, 5, 5, cAccent)
  end
end

local LOG_PATH = "/LOGS/slaprf.log"

local function writeLogLine(line)
  if not io or not io.open then return end
  pcall(function()
    local f = io.open(LOG_PATH, "a")
    if not f then return end
    if type(f) == "userdata" and type(f.write) == "function" then
      f:write(line)
      f:close()
    elseif io.write and io.close then
      io.write(f, line)
      io.close(f)
    end
  end)
end

function M.logInit(tag)
  if not io or not io.open then return end
  pcall(function()
    if fstat then
      local st = fstat(LOG_PATH)
      if st and st.size and st.size > 65536 then
        local f = io.open(LOG_PATH, "w")
        if f then
          if type(f) == "userdata" and type(f.close) == "function" then f:close()
          elseif io.close then io.close(f) end
        end
      end
    end
  end)
  local t = getTime and getTime() or 0
  writeLogLine(string.format("[%d %s] --- BOOT ---\n", t, tostring(tag or "APP")))
end

function M.logEvent(tag, msg)
  local t = getTime and getTime() or 0
  writeLogLine(string.format("[%d %s] %s\n", t, tostring(tag or "APP"), tostring(msg or "")))
end

-- 0-LVGL-op crisp ECG waveform icon matching web icons.signal (`M3 12h4l3-8 4 16 3-8h4`)
local function pixLine(x1, y1, x2, y2, col)
  local dx, dy = math.abs(x2 - x1), math.abs(y2 - y1)
  local sx = (x1 < x2) and 1 or -1
  local sy = (y1 < y2) and 1 or -1
  local err = dx - dy
  while true do
    lcd.drawPoint(x1, y1, col)
    if x1 == x2 and y1 == y2 then break end
    local e2 = err * 2
    if e2 > -dy then err = err - dy; x1 = x1 + sx end
    if e2 <  dx then err = err + dx; y1 = y1 + sy end
  end
end

function M.drawSignalIcon(cx, cy, col)
  if drawIconSprite(cx, cy, "signal", col, true) then return end
  if not lcd.drawPoint then return end
  -- Horizontal lead-in & lead-out (2px tall, centered on cy / cy+1)
  pixLine(cx - 10, cy,     cx - 5, cy,     col)
  pixLine(cx - 10, cy + 1, cx - 5, cy + 1, col)
  -- Symmetric rising peak (-6) -> deep valley (+7) -> return to baseline (2px wide)
  pixLine(cx - 5, cy,     cx - 2, cy - 6, col)
  pixLine(cx - 4, cy,     cx - 1, cy - 6, col)
  pixLine(cx - 2, cy - 6, cx + 2, cy + 7, col)
  pixLine(cx - 1, cy - 6, cx + 3, cy + 7, col)
  pixLine(cx + 2, cy + 7, cx + 5, cy,     col)
  pixLine(cx + 3, cy + 7, cx + 6, cy,     col)
  pixLine(cx + 5, cy,     cx + 10, cy,     col)
  pixLine(cx + 5, cy + 1, cx + 10, cy + 1, col)
end

-- 0-LVGL-op crisp 7x9 pixel flame icon for hotlap pills
local FLAME_ROWS = {
  "...o...",
  "..oo...",
  "..ooo..",
  ".ooYoo.",
  ".oYYYo.",
  "ooYYYo.",
  "oYYYYoo",
  ".oYYYo.",
  "..ooo..",
}

function M.drawFlameIcon(fx, fy, outerCol, coreCol)
  if M.drawSprite("flame", fx - 1, fy - 1) then return end
  local pt = lcd.drawPoint
  if not pt then return end
  for r = 1, #FLAME_ROWS do
    local row = FLAME_ROWS[r]
    for c = 1, #row do
      local ch = string.sub(row, c, c)
      if ch == "o" then
        pt(fx + c - 1, fy + r - 1, outerCol)
      elseif ch == "Y" then
        pt(fx + c - 1, fy + r - 1, coreCol)
      end
    end
  end
end

function M.clipToPx(str, maxPx, flags, isBold)
  if not str or str == "" then return "" end
  if M.measureTextW(str, flags, isBold) <= maxPx then return str end
  local ellW = M.measureTextW("..", flags, isBold)
  local lim = math.max(8, maxPx - ellW)
  for n = #str - 1, 1, -1 do
    local sub = string.sub(str, 1, n)
    if M.measureTextW(sub, flags, isBold) <= lim then
      return sub .. ".."
    end
  end
  return string.sub(str, 1, 1)
end

-- Deterministic 32-color SlapRF pilot palette (matches internal/domain/pilot.go basePilotPalette)
local PILOT_PALETTE_RGB = {
  {239,68,68},   {59,130,246},  {16,185,129},  {245,158,11},  {168,85,247},  {6,182,212},   {236,72,153},  {132,204,22},
  {249,115,22},  {20,184,166},  {99,102,241},  {234,179,8},   {251,113,133}, {56,189,248},  {192,132,252}, {74,222,128},
  {244,63,94},   {37,99,235},   {5,150,105},   {217,119,6},   {147,51,234},  {8,145,178},   {219,39,119},  {101,163,13},
  {234,88,12},   {13,148,136},  {79,70,229},   {202,138,4},   {225,29,72},   {2,132,199},   {124,58,237},  {22,163,74},
}
local PILOT_COLORS = nil

ensureColorMaps = function()
  local rgb = lcd.RGB
  if not rgb then return end
  if colorMetaRgbFn == rgb and PILOT_COLORS then return end
  colorMetaRgbFn = rgb
  PILOT_COLORS = {}
  colorPilotSlotMap = {}
  for i = 1, #PILOT_PALETTE_RGB do
    local c = PILOT_PALETTE_RGB[i]
    local val = rgb(c[1], c[2], c[3])
    PILOT_COLORS[i] = val
    if not colorPilotSlotMap[val] then
      colorPilotSlotMap[val] = ((i - 1) % 8) + 1
    end
  end
  colorToneMap = {
    [rgb(212, 255, 58)]  = "acc",
    [rgb(204, 255, 51)]  = "acc",
    [rgb(11, 12, 15)]    = "ink",
    [rgb(243, 246, 250)] = "txt",
    [rgb(182, 192, 206)] = "sub",
    [rgb(116, 127, 145)] = "mut",
    [rgb(88, 102, 124)]  = "mut",
    [rgb(52, 211, 153)]  = "good",
    [rgb(46, 213, 115)]  = "good",
    [rgb(165, 180, 252)] = "pause",
    [rgb(251, 191, 36)]  = "warn",
    [rgb(245, 158, 11)]  = "warn",
    [rgb(56, 189, 248)]  = "blu",
    [rgb(125, 211, 252)] = "sky",
    [rgb(248, 113, 113)] = "bad",
    [rgb(255, 82, 82)]   = "bad",
  }
  cBgExact = rgb(11, 12, 15)
  cSurfExact = rgb(21, 24, 31)
  cSurf2Exact = rgb(31, 36, 46)
  neutralBorderMap = {
    [rgb(45, 53, 66)]   = true, -- C_BORDER
    [rgb(88, 102, 124)] = true, -- C_BORD_HI
    [rgb(36, 42, 54)]   = true, -- C_DIS_BORD
    [rgb(38, 43, 56)]   = true,
    [rgb(66, 75, 97)]   = true,
    [rgb(30, 35, 45)]   = true,
  }
  colorToRgb = {}
  cornerLutCache = {}
  local function regRgb(r, g, b)
    local v = rgb(r, g, b)
    colorToRgb[v] = { r, g, b }
    return v
  end
  regRgb(11, 12, 15); regRgb(21, 24, 31); regRgb(31, 36, 46); regRgb(42, 49, 63)
  regRgb(16, 18, 23); regRgb(19, 21, 26); regRgb(45, 53, 66); regRgb(88, 102, 124); regRgb(212, 255, 58)
  regRgb(18, 42, 34); regRgb(32, 118, 86); regRgb(18, 36, 48); regRgb(36, 104, 138); regRgb(42, 92, 128)
  regRgb(28, 30, 52); regRgb(78, 84, 148); regRgb(46, 35, 16); regRgb(156, 108, 24)
  regRgb(44, 28, 16); regRgb(148, 84, 34)
  regRgb(38, 48, 22); regRgb(120, 150, 34); regRgb(48, 22, 26); regRgb(138, 52, 60)
  regRgb(48, 20, 22); regRgb(36, 42, 54); regRgb(52, 211, 153)
  c3Fills = {
    trk   = regRgb(11, 12, 15),
    neu   = regRgb(31, 36, 46),
    hi    = regRgb(42, 49, 63),
    good  = regRgb(18, 42, 34),
    sky   = regRgb(18, 36, 48),
    pause = regRgb(28, 30, 52),
    warn  = regRgb(46, 35, 16),
    acc   = regRgb(38, 48, 22),
    bad   = regRgb(48, 22, 26),
    volt  = regRgb(212, 255, 58),
  }
  c3Rims = {
    trk   = regRgb(45, 53, 66),
    neu   = regRgb(88, 102, 124),
    hi    = regRgb(88, 102, 124),
    good  = regRgb(32, 118, 86),
    sky   = regRgb(42, 92, 128),
    pause = regRgb(78, 84, 148),
    warn  = regRgb(156, 108, 24),
    acc   = regRgb(120, 150, 34),
    bad   = regRgb(138, 52, 60),
    volt  = regRgb(212, 255, 58),
  }
  c3Fgs = {
    hi    = rgb(243, 246, 250),
    good  = rgb(52, 211, 153),
    sky   = rgb(125, 211, 252),
    pause = rgb(165, 180, 252),
    warn  = rgb(251, 191, 36),
    acc   = rgb(212, 255, 58),
    bad   = rgb(248, 113, 113),
  }
  pillBgPalMap = {
    [rgb(18, 42, 34)] = "good",
    [rgb(28, 30, 52)] = "pause",
    [rgb(18, 36, 48)] = "sky",
    [rgb(46, 35, 16)] = "warn",
    [rgb(38, 48, 22)] = "acc",
    [rgb(48, 20, 22)] = "bad",
    [rgb(48, 22, 26)] = "bad",
    [rgb(42, 49, 63)] = "hi",
    [rgb(31, 36, 46)] = "neu",
  }
  pillFgPalMap = {
    good  = "good",
    pause = "pause",
    sky   = "sky",
    blu   = "sky",
    warn  = "warn",
    acc   = "acc",
    bad   = "bad",
  }
end

function M.toneForColor(col, fallback)
  ensureColorMaps()
  return (colorToneMap and col and colorToneMap[col]) or (fallback or "txt")
end

function M.pilotColor(slotIdx)
  ensureColorMaps()
  if not PILOT_COLORS then return 0 end
  local n = #PILOT_COLORS
  local idx = ((math.max(1, math.floor(slotIdx or 1)) - 1) % n) + 1
  return PILOT_COLORS[idx]
end

local function drawLedForColor(cx, cy, col)
  ensureColorMaps()
  local pIdx = colorPilotSlotMap and col and colorPilotSlotMap[col] or nil
  if pIdx then
    return M.drawSprite("led_" .. tostring(pIdx), cx - 5, cy - 5)
  end
  local t = colorToneMap and col and colorToneMap[col] or nil
  if t == "good" then
    return M.drawSprite("led_3", cx - 5, cy - 5)
  elseif t == "mut" then
    return M.drawSprite("led_off", cx - 5, cy - 5)
  end
  return false
end

-- Crisp glowing pilot LED dot (uses pre-rendered anti-aliased PNG sprite on Color LCD)
function M.drawPilotDot(cx, cy, col)
  if drawLedForColor(cx, cy, col) then return end
  local fc = lcd.drawFilledCircle
  if fc then fc(cx, cy, 3, col); return end
  local pt = lcd.drawPoint
  if not pt then return end
  for dy = -3, 3 do
    local half = (mabs(dy) == 3) and 1 or ((mabs(dy) == 2) and 2 or 3)
    for dx = -half, half do
      pt(cx + dx, cy + dy, col)
    end
  end
end

-- Compact rounded pilot LED dot (uses pre-rendered anti-aliased PNG sprite on Color LCD)
function M.drawSmallPilotDot(cx, cy, col)
  if drawLedForColor(cx, cy, col) then return end
  local fc = lcd.drawFilledCircle
  if fc then fc(cx, cy, 2, col); return end
  local pt = lcd.drawPoint
  if not pt then return end
  for dy = -2, 2 do
    local half = (mabs(dy) == 2) and 1 or 2
    for dx = -half, half do
      pt(cx + dx, cy + dy, col)
    end
  end
end

-- Anti-aliased 4-quadrant multicolored LED dot (matches web app "All" timers pill)
function M.drawMultiColorDot(cx, cy)
  if M.drawSprite("led_all", cx - 5, cy - 5) then return end
  local pt = lcd.drawPoint
  if not pt then return end
  local cTL = M.pilotColor(1) -- red
  local cTR = M.pilotColor(2) -- blue
  local cBL = M.pilotColor(3) -- emerald
  local cBR = M.pilotColor(4) -- amber
  for dy = -3, 3 do
    local half = (mabs(dy) == 3) and 1 or ((mabs(dy) == 2) and 2 or 3)
    for dx = -half, half do
      local col = (dy <= 0) and (dx <= 0 and cTL or cTR) or (dx <= 0 and cBL or cBR)
      pt(cx + dx, cy + dy, col)
    end
  end
end

-- Crisp 2px vertical pilot color accent bar (1 native rect instead of 28 Lua drawPoints)
function M.drawPilotBar(x, y, h, col)
  lcd.drawFilledRectangle(x, y, 2, h, col)
end

-- Crisp 14x11 anti-aliased checkered flag sprite (with 0-op drawPoint fallback)
function M.drawCheckeredFlag(x, y, col)
  local t = M.toneForColor(col, "mut")
  local name = (t == "good") and "flag_on" or ((t == "acc") and "flag_foc" or "flag_off")
  if M.drawSprite(name, x - 1, y - 1) then return end
  local pt = lcd.drawPoint
  if not pt then return end
  for dx = 0, 11 do
    pt(x + dx, y, col)
    pt(x + dx, y + 8, col)
  end
  for dy = 0, 8 do
    pt(x, y + dy, col)
    pt(x + 11, y + dy, col)
  end
  local squares = { {1,1}, {7,1}, {4,3}, {10,3}, {1,6}, {7,6} }
  for i = 1, #squares do
    local sx, sy = x + squares[i][1], y + squares[i][2]
    local sw = (squares[i][1] == 10) and 1 or 3
    for dy = 0, 1 do
      for dx = 0, sw - 1 do
        pt(sx + dx, sy + dy, col)
      end
    end
  end
end

-- Pre-rendered 36x36 anti-aliased Track course timer nodes (all 8 colors + Start/Finish halo + offline + empty)
function M.drawTrackEmptyNode(cx, cy, borderCol, fillCol)
  if M.drawSprite("tm_empty", cx - 18, cy - 18) then return end
  M.drawTrackCircle(cx, cy, 13, borderCol, fillCol, true)
end

function M.drawTrackNode(cx, cy, tid, online, isSF, ringCol, fillCol, sfCol)
  local spriteName
  if not online then
    spriteName = "tm_off"
  else
    local cIdx = ((mmax(1, mfloor(tid or 1)) - 1) % 8) + 1
    spriteName = (isSF and "tm_sf_" or "tm_") .. tostring(cIdx)
  end
  if M.drawSprite(spriteName, cx - 18, cy - 18) then return end
  if isSF and online and sfCol then
    M.drawTrackCircle(cx, cy, 16, sfCol, nil, false)
  end
  M.drawTrackCircle(cx, cy, 13, ringCol, fillCol, false)
end

local RING_PTS_CACHE = {}

-- Precomputed ring + inscribed rect/crescent fill for Track strip circles
-- (0 nested math loops per frame, and avoids EdgeTX 2.11 lv_canvas_draw_arc ring artifacts on r > 4!)
function M.drawTrackCircle(cx, cy, r, ringCol, fillCol, dashed)
  local pt = lcd.drawPoint
  if not pt then return end
  local key = dashed and (-r) or r
  local entry = RING_PTS_CACHE[key]
  if not entry then
    local rPts, fPts = {}, {}
    local r2 = r * r
    local inR = r - 1.6
    local inR2 = inR * inR
    local s = mmax(1, mfloor(inR * 0.7071))
    local twoPi = math.pi * 2
    for dy = -r, r do
      for dx = -r, r do
        local d2 = dx * dx + dy * dy
        if d2 <= r2 then
          if d2 >= inR2 then
            local keep = true
            if dashed then
              local ang = matan2(dy, dx)
              if ang < 0 then ang = ang + twoPi end
              keep = (mfloor(ang * 24 / twoPi) % 2) == 0
            end
            if keep then
              rPts[#rPts + 1] = dx
              rPts[#rPts + 1] = dy
            elseif mabs(dx) > s or mabs(dy) > s then
              fPts[#fPts + 1] = dx
              fPts[#fPts + 1] = dy
            end
          elseif mabs(dx) > s or mabs(dy) > s then
            fPts[#fPts + 1] = dx
            fPts[#fPts + 1] = dy
          end
        end
      end
    end
    entry = { s = s, rPts = rPts, fPts = fPts }
    RING_PTS_CACHE[key] = entry
  end
  if fillCol then
    local s = entry.s
    lcd.drawFilledRectangle(cx - s, cy - s, s * 2 + 1, s * 2 + 1, fillCol)
    local fPts = entry.fPts
    for i = 1, #fPts, 2 do
      pt(cx + fPts[i], cy + fPts[i + 1], fillCol)
    end
  end
  local rPts = entry.rPts
  for i = 1, #rPts, 2 do
    pt(cx + rPts[i], cy + rPts[i + 1], ringCol)
  end
end

-- Anti-aliased PNG sprites (with 0-op drawPoint fallback) for compact Track & Signals buttons
function M.drawTinyBtnGlyph(cx, cy, kind, col)
  local t = (M.toneForColor(col, "txt") == "acc") and "acc" or "txt"
  if kind == "plus" and M.drawSprite("plus_" .. t, cx - 5, cy - 5) then return
  elseif kind == "minus" and M.drawSprite("minus_" .. t, cx - 5, cy - 5) then return
  elseif kind == "up" and M.drawSprite("chev_u_" .. t, cx - 5, cy - 5) then return
  elseif kind == "down" and M.drawSprite("chev_d_" .. t, cx - 5, cy - 5) then return
  elseif kind == "pencil" and M.drawSprite("pencil_blu", cx - 4, cy - 4) then return
  elseif kind == "reset" and M.drawSprite((t == "acc") and "reset_acc" or "reset_blu", cx - 6, cy - 6) then return
  end
  local pt = lcd.drawPoint
  if not pt then return end
  if kind == "plus" or kind == "minus" then
    for dx = -3, 4 do
      pt(cx + dx, cy, col)
      pt(cx + dx, cy + 1, col)
    end
    if kind == "plus" then
      for dy = -3, 4 do
        pt(cx,     cy + dy, col)
        pt(cx + 1, cy + dy, col)
      end
    end
  elseif kind == "up" or kind == "down" then
    local dir = (kind == "up") and 1 or -1
    for i = 0, 3 do
      local xL, xR = cx - i, cx + 1 + i
      local yP = cy + dir * (i - 1)
      pt(xL, yP, col); pt(xL, yP + 1, col)
      pt(xR, yP, col); pt(xR, yP + 1, col)
    end
  elseif kind == "pencil" then
    local pts = {
      {2,-3},{3,-2}, {1,-2},{2,-1}, {0,-1},{1,0}, {-1,0},{0,1}, {-2,1},{-1,2},
      {-3,2},{-3,3},{-2,3},
    }
    for i = 1, #pts do
      pt(cx + pts[i][1], cy + pts[i][2], col)
    end
  elseif kind == "reset" then
    local pts = {
      {-1,-5},{0,-5},{1,-5},{2,-5},
      {-2,-4},{2,-4},{3,-4},
      {3,-3},{4,-3}, {4,-2},{4,-1},{4,0},{4,1},{4,2},
      {3,2},{3,3}, {2,3},{2,4}, {1,4},{0,4},{-1,4},{-2,4},
      {-3,3},{-4,2},
      {-4,-4},{-4,-3},{-3,-3},{-2,-3},{-4,-2},{-3,-2},{-2,-2},{-1,-2},
    }
    for i = 1, #pts do
      pt(cx + pts[i][1], cy + pts[i][2], col)
    end
  end
end

M.VTX_BANDS = {
  { id = 1, prefix = "R", name = "Raceband", pill = "RACEBAND", range = "5658-5917 MHz", chs = {1,2,3,4,5,6,7,8}, freqs = {5658,5695,5732,5769,5806,5843,5880,5917} },
  { id = 2, prefix = "F", name = "Fatshark", pill = "FATSHARK", range = "5740-5880 MHz", chs = {1,2,3,4,5,6,7,8}, freqs = {5740,5760,5780,5800,5820,5840,5860,5880} },
  { id = 4, prefix = "A", name = "Boscam A", pill = "BOSCAM A", range = "5725-5865 MHz", chs = {1,2,3,4,5,6,7,8}, freqs = {5865,5845,5825,5805,5785,5765,5745,5725} },
  { id = 6, prefix = "B", name = "Boscam B", pill = "BOSCAM B", range = "5733-5866 MHz", chs = {1,2,3,4,5,6,7,8}, freqs = {5733,5752,5771,5790,5809,5828,5847,5866} },
  { id = 3, prefix = "E", name = "Boscam E", pill = "BOSCAM E", range = "5665-5925 MHz", chs = {1,2,3,5,6,7},     freqs = {5705,5685,5665,5645,5885,5905,5925,5945} },
  { id = 5, prefix = "I", name = "IMD6",     pill = "IMD6",     range = "5658-5917 MHz", chs = {1,2,3,4,5,6},     freqs = {5658,5695,5760,5800,5880,5917} },
}

M.VTX_BAND_BY_ID = {}
M.VTX_BAND_BY_PREFIX = {}
for i = 1, #M.VTX_BANDS do
  local b = M.VTX_BANDS[i]
  M.VTX_BAND_BY_ID[b.id] = b
  M.VTX_BAND_BY_PREFIX[b.prefix] = b.id
end

function M.vtxBandInfo(bandId)
  return M.VTX_BAND_BY_ID[bandId] or M.VTX_BANDS[1]
end

function M.vtxFreq(bandId, ch)
  local b = M.VTX_BAND_BY_ID[bandId]
  return (b and b.freqs and b.freqs[ch]) or 0
end

function M.vtxBandFromCh(chStr)
  if type(chStr) == "string" and #chStr >= 2 then
    local p = string.sub(chStr, 1, 1)
    if M.VTX_BAND_BY_PREFIX[p] then return M.VTX_BAND_BY_PREFIX[p] end
  end
  return 1
end

function M.vtxParseCh(chStr)
  if type(chStr) == "string" and #chStr >= 2 then
    local p = string.sub(chStr, 1, 1)
    local bId = M.VTX_BAND_BY_PREFIX[p]
    local ch = tonumber(string.sub(chStr, 2))
    if bId and ch and ch >= 1 and ch <= 8 then return bId, ch end
  end
  return nil, nil
end

-- Unified 2-pass placement across active + non-overlapping open channels from viewBand
-- so claiming or releasing any channel never shifts its slot or swaps neighboring tiles.
function M.buildMergedBandCells(activeList, viewBand)
  local grid = {}
  local allCells, activeFreqs = {}, {}
  for i = 1, #activeList do
    local c = activeList[i]
    local f = c.freq or M.vtxFreq(c.band, c.ch)
    allCells[#allCells + 1] = { band = c.band, ch = c.ch, freq = f, isCur = c.isCur, busy = c.busy }
    if f > 0 then activeFreqs[#activeFreqs + 1] = f end
  end
  if #allCells > 8 then
    table.sort(allCells, function(a, b)
      if a.ch ~= b.ch then return a.ch < b.ch end
      return a.band < b.band
    end)
    while #allCells > 8 do table.remove(allCells) end
  end

  local vb = M.vtxBandInfo(viewBand)
  for i = 1, #vb.chs do
    if #allCells >= 8 then break end
    local ch = vb.chs[i]
    local cf = M.vtxFreq(vb.id, ch)
    local overlaps = false
    for j = 1, #activeFreqs do
      if math.abs(cf - activeFreqs[j]) < 19 then
        overlaps = true
        break
      end
    end
    if not overlaps and cf > 0 then
      allCells[#allCells + 1] = { band = vb.id, ch = ch, freq = cf, isCur = false, busy = false }
    end
  end

  table.sort(allCells, function(a, b)
    if a.ch ~= b.ch then return a.ch < b.ch end
    return a.band < b.band
  end)
  local overflow = {}
  for i = 1, #allCells do
    local c = allCells[i]
    if c.ch >= 1 and c.ch <= 8 and not grid[c.ch] then
      grid[c.ch] = c
    else
      overflow[#overflow + 1] = c
    end
  end
  local oi = 1
  for slot = 1, 8 do
    if not grid[slot] and oi <= #overflow then
      grid[slot] = overflow[oi]
      oi = oi + 1
    end
  end
  return grid
end

-- Compact pure-grayscale 6-state On/Off Check-In Toggle Switch (28x16 PNG sprite, matches .bkt-checkin-switch, 1 LVGL op!)
function M.drawSwitch(x, y, isOn, isDisabled, isFocused, rowBg)
  local sp
  if isDisabled then
    sp = isOn and "sw_dis_on" or "sw_dis_off"
  elseif isFocused then
    sp = isOn and "sw_foc_on" or "sw_foc_off"
  else
    sp = isOn and "sw_on" or "sw_off"
  end
  if M.drawSprite(sp, x, y) then return end
  ensureColorMaps()
  local bg = isOn and (c3Fills and c3Fills.hi or 0) or (c3Fills and c3Fills.neu or 0)
  M.drawBox(x, y, 28, 16, bg, bg, 8, rowBg, 0)
  local kx = isOn and (x + 20) or (x + 8)
  if lcd.drawFilledCircle then
    lcd.drawFilledCircle(kx, y + 8, 5, 0)
  end
end

-- Exact 8x8 supersampled anti-aliased corner weights (wOut, wRim, wFill sum to 64) for zero-banding RGB565 rounded rects!
local AA_CORNER_5 = {
  {0,0,64,0,0}, {1,0,64,0,0}, {2,0,38,26,0}, {3,0,13,51,0}, {4,0,0,64,0},
  {0,1,64,0,0}, {1,1,21,43,0}, {2,1,0,49,15}, {3,1,0,15,49},
  {0,2,38,26,0}, {1,2,0,49,15},
  {0,3,13,51,0}, {1,3,0,15,49},
  {0,4,0,64,0},
}
local AA_CORNER_4 = {
  {0,0,64,0,0}, {1,0,49,15,0}, {2,0,15,49,0}, {3,0,1,63,0},
  {0,1,49,15,0}, {1,1,1,60,3}, {2,1,0,21,43},
  {0,2,15,49,0}, {1,2,0,21,43},
  {0,3,1,63,0},
}
-- Borderless flat-tile corner weights (only pixels with wOut > 0 need drawPoint since fillRect already filled interior!)
local AA_CORNER_5_FLAT = {
  {0,0,64,0,0}, {1,0,64,0,0}, {2,0,38,26,0}, {3,0,13,51,0},
  {0,1,64,0,0}, {1,1,21,43,0},
  {0,2,38,26,0},
  {0,3,13,51,0},
}
local AA_CORNER_4_FLAT = {
  {0,0,64,0,0}, {1,0,49,15,0}, {2,0,15,49,0},
  {0,1,49,15,0},
  {0,2,15,49,0},
}

getCornerLut = function(sz, fillCol, rimCol, outCol, fullErase)
  local flat = (rimCol == fillCol) and (not fullErase)
  local k = (flat and "F" or "B") .. tostring(sz) .. ":" .. tostring(fillCol) .. ":" .. tostring(rimCol) .. ":" .. tostring(outCol)
  local hit = cornerLutCache[k]
  if hit then return hit end
  local rgb = lcd.RGB
  local fT = colorToRgb and colorToRgb[fillCol]
  local rT = colorToRgb and colorToRgb[rimCol]
  local oT = colorToRgb and colorToRgb[outCol]
  local tpl = flat
    and ((sz >= 5) and AA_CORNER_5_FLAT or AA_CORNER_4_FLAT)
    or  ((sz >= 5) and AA_CORNER_5 or AA_CORNER_4)
  local out = {}
  for i = 1, #tpl do
    local p = tpl[i]
    local wo, wr, wf = p[3], p[4], p[5]
    local col
    if wo == 64 then
      col = outCol
    elseif wr == 64 then
      col = rimCol
    elseif fT and rT and oT and rgb then
      local rr = mfloor((oT[1] * wo + rT[1] * wr + fT[1] * wf + 32) / 64)
      local gg = mfloor((oT[2] * wo + rT[2] * wr + fT[2] * wf + 32) / 64)
      local bb = mfloor((oT[3] * wo + rT[3] * wr + fT[3] * wf + 32) / 64)
      col = rgb(rr, gg, bb)
    else
      col = (wo >= 32) and outCol or ((wr >= 24) and rimCol or fillCol)
    end
    out[i] = { p[1], p[2], col }
  end
  cornerLutCache[k] = out
  return out
end

-- 1-LVGL-op anti-aliased rounded rectangle in 100% pure RGB565 (zero PNG ARGB4444 banding on physical EdgeTX!)
function M.drawAARoundRect(x, y, w, h, sz, fillCol, rimCol, outCol)
  if w <= 2 or h <= 2 then return end
  local csz = (sz and sz >= 5 and w >= 12 and h >= 12) and 5 or 4
  local pt = lcd.drawPoint
  local x1, y1 = x + w - 1, y + h - 1
  if not pt then
    M.drawBox(x, y, w, h, fillCol, rimCol, csz, outCol, outCol)
    return
  end
  if rimCol == fillCol then
    -- Borderless fill covers all 4 straight edges + inner corner pixels (no stale focus dots left behind!)
    lcd.drawFilledRectangle(x, y, w, h, fillCol)
    local lut = getCornerLut(csz, fillCol, fillCol, outCol or cSurfExact or fillCol)
    for i = 1, #lut do
      local e = lut[i]
      local dx, dy, col = e[1], e[2], e[3]
      pt(x + dx, y + dy, col)
      pt(x1 - dx, y + dy, col)
      pt(x + dx, y1 - dy, col)
      pt(x1 - dx, y1 - dy, col)
    end
    return
  end
  -- 1 single LVGL op for the entire interior fill (bit-exact RGB565 across the full width!)
  lcd.drawFilledRectangle(x + 1, y + 1, w - 2, h - 2, fillCol)
  -- Straight 1px rims via 0-op direct-RAM drawPoint
  for px = x + csz, x1 - csz do
    pt(px, y, rimCol)
    pt(px, y1, rimCol)
  end
  for py = y + csz, y1 - csz do
    pt(x, py, rimCol)
    pt(x1, py, rimCol)
  end
  -- 4 anti-aliased corners in exact RGB565
  local lut = getCornerLut(csz, fillCol, rimCol, outCol or cSurfExact or fillCol)
  for i = 1, #lut do
    local e = lut[i]
    local dx, dy, col = e[1], e[2], e[3]
    pt(x + dx, y + dy, col)
    pt(x1 - dx, y + dy, col)
    pt(x + dx, y1 - dy, col)
    pt(x1 - dx, y1 - dy, col)
  end
end

-- Dynamic-width zero-banding RGB565 anti-aliased rounded status & action pill (1 LVGL op + native EdgeTX font!)
function M.drawStadiumPill(x, y, w, h, txt, fg, bg, bord, outerBg, foc, icon, dotPhase)
  ensureColorMaps()
  local csz = (h >= 22) and 5 or 4
  -- Prioritize fg semantic tone first (so C_WARN on neutral C_SURF2 still renders a lively amber pill!)
  local fgTone = fg and M.toneForColor(fg, "sub") or "sub"
  local pal = (pillFgPalMap and pillFgPalMap[fgTone])
    or (pillBgPalMap and bg and pillBgPalMap[bg])
    or "neu"
  local fillCol = (c3Fills and c3Fills[pal]) or bg
  local voltCol = (c3Fills and c3Fills.volt) or bord
  -- Neutral pills stay sleek & borderless (matching flat keyboard keycaps); semantic pills keep crisp colored rims!
  local isNeuPal = (pal == "neu" or pal == "hi")
  local rimCol = foc and voltCol or (isNeuPal and fillCol or ((c3Rims and c3Rims[pal]) or bord))
  M.drawAARoundRect(x, y, w, h, csz, fillCol, rimCol, outerBg or cSurfExact)
  local textCol = foc and voltCol or fg
  local ty = M.vcenter(y, h, FH_SML)
  if dotPhase ~= nil then
    M.drawDotsText(x + mfloor(w * 0.5), ty, txt, dotPhase, textCol, SMLSIZE, true)
  elseif icon then
    local tw = M.measureTextW(txt, SMLSIZE, false)
    local totalW = 14 + tw
    local sx = x + mmax(5, mfloor((w - totalW) * 0.5))
    M.drawPillIcon(sx + 5, y + mfloor(h * 0.5), icon, textCol)
    lcd.drawText(sx + 14, ty, txt, textCol + SMLSIZE)
  else
    lcd.drawText(x + mfloor(w * 0.5), ty, txt, textCol + CENTER + SMLSIZE)
  end
end

-- Dynamic-width zero-banding RGB565 header segmented tab bar (per-tab semantic themes like Confirmed | Review & Active | Paused | Emergency!)
function M.drawSegmentedTabs(buttons, focusIdx, tabs, activeIdx, onSelect, x, w, C, bypass, targets, themes, widths, syOverride, shOverride)
  ensureColorMaps()
  local sx, sy, sw, sh = x or 242, syOverride or 4, w or 230, shOverride or 28
  local inH = 22
  local inOffY = mfloor((sh - inH) * 0.5)
  local trkFill = (c3Fills and c3Fills.trk) or C.BG
  local voltCol = (c3Fills and c3Fills.volt) or C.ACCENT
  M.drawAARoundRect(sx, sy, sw, sh, 5, trkFill, trkFill, C.SURF or cSurfExact)
  local n = #tabs
  local defTw = mfloor((sw - 6) / n)
  local curX = sx + 3
  for i = 1, n do
    local tx = curX
    local rawW = (widths and widths[i]) or ((i == n) and (sx + sw - 3 - tx) or (defTw - 1))
    local segW = rawW
    curX = curX + rawW + ((widths and 2) or 1)
    local act = (activeIdx == i)
    local tabIdx = i
    local lbl = tabs[i]
    local tgt = (targets and targets[i]) or lbl
    local th = (themes and themes[i]) or "hi"
    local actFill = (c3Fills and c3Fills[th]) or C.SURF3
    local actRim = (th == "hi") and actFill or ((c3Rims and c3Rims[th]) or C.BORD_HI)
    local actFg = (c3Fgs and c3Fgs[th]) or C.TEXT
    local btnIdx = #buttons + 1
    local iy = sy + inOffY
    local function paintSeg(foc, isRepaint)
      if isRepaint then
        lcd.drawFilledRectangle(tx, iy, segW, inH, trkFill)
      end
      if act then
        M.drawAARoundRect(tx, iy, segW, inH, 4, actFill, foc and voltCol or actRim, trkFill)
      elseif foc then
        M.drawAARoundRect(tx, iy, segW, inH, 4, trkFill, voltCol, trkFill)
      end
      local fg = foc and C.ACCENT or (act and actFg or (C.MUTED or C.TEXT2))
      lcd.drawText(tx + mfloor(segW * 0.5), M.vcenter(iy, inH, FH_SML), lbl, fg + CENTER + SMLSIZE)
    end
    if i > 1 and activeIdx ~= i and activeIdx ~= (i - 1) then
      lcd.drawLine(tx - 1, iy + 4, tx - 1, iy + inH - 5, SOLID, C.BORDER)
    end
    local byp = (type(bypass) == "table") and (bypass[i] == true) or (bypass ~= false)
    buttons[btnIdx] = {
      x = tx, y = iy, w = segW, h = inH,
      label = lbl, target = tgt, bypass = byp,
      action = function() onSelect(tabIdx, tgt) end,
      repaint = function(foc) paintSeg(foc, true) end,
    }
    paintSeg(focusIdx == btnIdx, false)
  end
end

-- Dynamic-width zero-banding RGB565 DIR <-> PILOT role switcher (h=24, native EdgeTX font!)
function M.drawRoleSwitcher(buttons, focusIdx, sx, sy, sw, isPilotActive, C, onSwitch, bypass)
  ensureColorMaps()
  local idx = #buttons + 1
  local trkFill = (c3Fills and c3Fills.trk) or C.BG
  local trkRim = (c3Rims and c3Rims.trk) or C.BORDER
  local actFill = (c3Fills and c3Fills.hi) or C.SURF3
  local actRim = (c3Rims and c3Rims.hi) or C.BORD_HI
  local voltCol = (c3Fills and c3Fills.volt) or C.ACCENT
  local halfW = mfloor((sw - 4) * 0.5)
  local leftX = sx + 2
  local rightX = sx + sw - 2 - halfW
  local function paintRole(foc)
    M.drawAARoundRect(sx, sy, sw, 24, 5, trkFill, foc and voltCol or trkFill, C.SURF or cSurfExact)
    local ax = isPilotActive and rightX or leftX
    M.drawAARoundRect(ax, sy + 2, halfW, 20, 4, actFill, actFill, trkFill)
    local dirCol = (not isPilotActive) and (foc and C.ACCENT or C.TEXT) or C.MUTED
    local pilCol = isPilotActive and (foc and C.ACCENT or C.TEXT) or C.MUTED
    local ty = M.vcenter(sy + 2, 20, FH_SML)
    lcd.drawText(leftX + mfloor(halfW * 0.5), ty, "DIR", dirCol + CENTER + SMLSIZE)
    lcd.drawText(rightX + mfloor(halfW * 0.5), ty, "PILOT", pilCol + CENTER + SMLSIZE)
  end
  buttons[idx] = {
    x = sx, y = sy, w = sw, h = 24,
    label = isPilotActive and "DIRECTOR VIEW" or "PILOT VIEW",
    target = "ROLE_SWITCH", bypass = (bypass ~= false),
    repaint = paintRole, action = onSwitch,
  }
  paintRole(focusIdx == idx)
  return idx
end

-- Dynamic-width zero-banding RGB565 compact inline row segmented control (h=22, per-item semantic theme!)
function M.drawMiniSegmented(sx, sy, sw, items, outerFoc, C, outerBg)
  ensureColorMaps()
  local trkFill = (c3Fills and c3Fills.trk) or C.BG
  local trkRim = (c3Rims and c3Rims.trk) or C.BORDER
  local voltCol = (c3Fills and c3Fills.volt) or C.ACCENT
  M.drawAARoundRect(sx, sy, sw, 22, 5, trkFill, outerFoc and voltCol or trkFill, outerBg or C.SURF or cSurfExact)
  local n = #items
  local defW = mfloor((sw - 4) / n)
  local curX = sx + 2
  local ty = M.vcenter(sy + 2, 18, FH_SML)
  for i = 1, n do
    local it = items[i]
    local iw = it.w and (it.w - (i == 1 and 2 or (i == n and 2 or 0))) or ((i == n) and (sx + sw - 2 - curX) or defW)
    if i > 1 and not it.active and not items[i - 1].active then
      lcd.drawLine(curX, sy + 5, curX, sy + 16, SOLID, C.BORDER)
    end
    local th = it.theme or (it.good and "good" or "hi")
    local actFill = (c3Fills and c3Fills[th]) or C.SURF3
    local actRim = (th == "hi") and actFill or ((c3Rims and c3Rims[th]) or C.BORD_HI)
    local actFg = (c3Fgs and c3Fgs[th]) or C.TEXT
    if it.active then
      M.drawAARoundRect(curX, sy + 2, iw, 18, 4, actFill, it.focused and voltCol or actRim, trkFill)
    elseif it.focused then
      M.drawAARoundRect(curX, sy + 2, iw, 18, 4, trkFill, voltCol, trkFill)
    end
    local fg = it.fg or (it.focused and C.ACCENT or (it.active and actFg or C.MUTED))
    lcd.drawText(curX + mfloor(iw * 0.5), ty, it.lbl, fg + CENTER + SMLSIZE)
    curX = curX + iw
  end
end

function M.drawBandPill(buttons, focusIdx, x, y, w, h, bandId, C, onClick)
  local b = M.vtxBandInfo(bandId)
  local idx = #buttons + 1
  local function paint(foc)
    M.drawStadiumPill(x, y, w, h, b.pill, foc and C.ACCENT or C.TEXT, C.SURF3, foc and C.ACCENT or C.BORD_HI, C.SURF, foc, nil, nil)
  end
  buttons[idx] = { x = x, y = y, w = w, h = h, label = b.pill, target = "BAND_PICKER", bypass = true, action = onClick, repaint = paint }
  paint(focusIdx == idx)
  return idx
end

function M.drawBandPickerModal(buttons, focusIdx, curBandId, C, onPick)
  local cur = M.vtxBandInfo(curBandId)
  local mx, my, mw, mh = 64, 22, 352, 228
  lcd.drawFilledRectangle(0, 0, 480, 272, C.BG, 4)
  M.drawBox(mx, my, mw, mh, C.SURF, C.BORD_HI, 8, C.BG, C.BG)
  lcd.drawText(mx + 16, my + 10, "VTX Band", C.TEXT + BOLD)
  M.drawBox(mx + mw - 92, my + 8, 78, 22, C.SURF2, C.BORDER, 5, C.SURF, C.BG)
  lcd.drawText(mx + mw - 53, M.vcenter(my + 8, 22, FH_SML), cur.pill, C.TEXT2 + CENTER + SMLSIZE)
  lcd.drawLine(mx + 14, my + 36, mx + mw - 14, my + 36, SOLID, C.BORDER)
  for i = 1, #M.VTX_BANDS do
    local b = M.VTX_BANDS[i]
    local ry = my + 40 + (i - 1) * 30
    local idx = #buttons + 1
    local pickId = b.id
    local isCur = (b.id == cur.id)
    local rngTxt = b.prefix .. "  " .. b.range
    local function paintRow(foc)
      lcd.drawFilledRectangle(mx + 1, ry, mw - 2, 30, foc and C.SURF2 or C.SURF)
      if foc then M.drawChevron(mx + 18, ry + 15, 1, 4, C.ACCENT) end
      lcd.drawText(mx + 32, M.vcenter(ry, 30, FH_STD), b.name, (isCur and C.GOOD or C.TEXT) + BOLD)
      lcd.drawText(mx + mw - 16, M.vcenter(ry, 30, FH_SML), rngTxt, C.MUTED + RIGHT + SMLSIZE)
    end
    buttons[idx] = {
      x = mx + 12, y = ry, w = mw - 24, h = 30,
      label = b.name, target = "BAND_" .. b.prefix, bypass = true,
      action = function() onPick(pickId) end, repaint = paintRow,
    }
    paintRow(focusIdx == idx)
  end
end

-- Draw tabular/monospaced numeric strings (e.g. "02:37", "13.94") in fixed-width character cells
-- so proportional EdgeTX fonts never jitter horizontally as digits change.
function M.drawMonoText(x, y, txt, dW, cW, flags, rightAlign)
  local s = tostring(txt or "")
  local tw = 0
  for i = 1, #s do
    local ch = string.sub(s, i, i)
    tw = tw + ((ch == ":" or ch == ".") and cW or dW)
  end
  local cx = rightAlign and (x - tw) or x
  for i = 1, #s do
    local ch = string.sub(s, i, i)
    local cw = (ch == ":" or ch == ".") and cW or dW
    lcd.drawText(cx + math.floor(cw / 2), y, ch, flags + CENTER)
    cx = cx + cw
  end
  return tw
end

-- Shared Profile screen (Practice/Race Pilot & Director) so all 4 color apps render identically.
function M.drawProfile(ctx)
  local C = ctx.C
  local btns = ctx.buttons
  ctx.addBackBtn(8, 5, 34, 26, ctx.onBack)
  if btns[#btns] then btns[#btns].isBack = true end
  lcd.drawText(50, M.vcenter(0, 36, FH_STD), ctx.title or "Profile", C.TEXT + BOLD)
  local paired = ctx.paired ~= false
  local uidStr = ctx.uid or ""
  ctx.drawPill(380, 6, 92, 24, paired and "PAIRED" or "UNPAIRED", paired and C.GOOD or C.TEXT2, paired and C.GOOD_BG or C.SURF2, paired and C.GOOD_BORD or C.BORDER, C.SURF)

  ctx.drawBox(8, 44, LCD_W - 16, 126, C.SURF, C.BORDER, 8)
  lcd.drawText(22, 52, ctx.name or "Pilot", C.TEXT + MIDSIZE)
  if paired then
    local ch = (ctx.ch and ctx.ch ~= "") and ctx.ch or "--"
    local hasCh = (ch ~= "--" and ch ~= "PIT")
    ctx.drawPill(382, 52, 78, 22, ch, hasCh and C.CH_FG or C.MUTED, hasCh and C.CH_BG or C.SURF2, hasCh and C.CH_BD or C.BORDER, C.SURF)
  end
  lcd.drawText(22, 92, "RADIO EXPRESSLRS UID (6-BYTE)", C.MUTED + SMLSIZE)
  lcd.drawText(22, 114, uidStr ~= "" and uidStr or (paired and "Loading from SlapRF..." or "Not paired"), (uidStr ~= "" and C.ACCENT or C.TEXT2) + BOLD)
  lcd.drawText(22, 144, "Sign out keeps your ELRS bind; Unpair clears it from this pilot", C.MUTED + SMLSIZE)

  if ctx.getFocus() == 0 then ctx.setFocus(#btns + 1) end
  ctx.addActionBtn(8, 182, 228, 54, "SIGN OUT", "signout", C.ACCENT, ctx.onSignOut, "PROFILE_SIGNOUT")
  ctx.addActionBtn(244, 182, 228, 54, "UNPAIR", "unlink", C.BAD, ctx.onUnpair, "PROFILE_UNPAIR")
end

M.FH_STD = FH_STD
M.FH_SML = FH_SML
M.FH_TIN = FH_TIN
return M
