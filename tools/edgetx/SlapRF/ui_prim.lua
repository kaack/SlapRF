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
local cSurf3Exact = nil
local neutralBorderMap = nil
local ensureColorMaps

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

-- Crisp audible tick when the jog wheel / page button / swipe moves focus or scroll.
function M.wheelTick()
  if playTone then playTone(1320, 30, 0, PLAY_NOW or 0, -24) end
end

-- Smooth live finger-drag swipe scrolling for Color LCD lists (EVT_TOUCH_FIRST -> EVT_TOUCH_SLIDE -> EVT_TOUCH_BREAK).
-- Returns: consumed (bool), newScroll (int), changed (bool).
-- Swallows the finger-up TAP/BREAK after a drag so lifting your finger never accidentally activates a row.
function M.handleTouchDrag(state, event, touch, minY, maxY, curScroll, maxScroll, rowH)
  if not state or not touch then return false, curScroll, false end
  if EVT_TOUCH_FIRST and event == EVT_TOUCH_FIRST then
    if maxScroll > 0 and touch.y and touch.y >= (minY or 36) and touch.y <= (maxY or 248) then
      state.dragY = touch.y
      state.dragStartY = touch.y
      state.dragAccum = 0
      state.dragged = false
    else
      state.dragY = nil
      state.dragged = false
    end
    return false, curScroll, false
  end
  if EVT_TOUCH_SLIDE and event == EVT_TOUCH_SLIDE then
    if not state.dragY or not touch.y or maxScroll <= 0 then return false, curScroll, false end
    local dy = touch.y - state.dragY
    state.dragY = touch.y
    if not state.dragged then
      if mabs(touch.y - (state.dragStartY or touch.y)) < 12 then
        return false, curScroll, false
      end
      state.dragged = true
      state.swallowTouchEnd = true
      state.dragAccum = touch.y - (state.dragStartY or touch.y)
    else
      state.dragAccum = (state.dragAccum or 0) + dy
    end
    local stepPx = mmax(18, mfloor((rowH or 32) * 0.8))
    local sc = curScroll or 0
    local nextSc = sc
    while state.dragAccum <= -stepPx do
      nextSc = mmin(maxScroll, nextSc + 1)
      state.dragAccum = state.dragAccum + stepPx
    end
    while state.dragAccum >= stepPx do
      nextSc = mmax(0, nextSc - 1)
      state.dragAccum = state.dragAccum - stepPx
    end
    if nextSc ~= sc then M.wheelTick() end
    return true, nextSc, (nextSc ~= sc)
  end
  if (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK) or (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP) then
    if state.dragged then
      state.dragY = nil
      state.dragged = false
      state.swallowTouchEnd = false
      return true, curScroll, false
    end
    state.dragY = nil
  end
  return false, curScroll, false
end

-- Repaint only the 1px rounded border of an existing box (0 LVGL ops via direct-RAM drawPoint!).
-- Uses exact 3-pixel keycap corners (zero RGB565 blended halo pixels) and erases Volt focus cleanly back to tile fill.
function M.repaintBoxBorder(x, y, w, h, bCol, outCol, bgCol, keepBorder)
  if w <= 4 or h <= 4 then return end
  ensureColorMaps()
  local x1, y1 = x + w - 1, y + h - 1
  local out = outCol or cBgExact or 0
  local isNeutral = (not keepBorder) and neutralBorderMap and bCol and neutralBorderMap[bCol]
  local fillCol = bgCol
  if isNeutral and (out == cSurfExact or out == cSurf2Exact) and (not fillCol or fillCol == cSurfExact or fillCol == cSurf2Exact) then
    fillCol = cSurf3Exact or cSurf2Exact
  elseif not fillCol then
    fillCol = cSurfExact
  end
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
  for px = x + 2, x1 - 2 do
    pt(px, y, effRim)
    pt(px, y1, effRim)
  end
  for py = y + 2, y1 - 2 do
    pt(x, py, effRim)
    pt(x1, py, effRim)
  end
  pt(x,     y,     out); pt(x1,     y,     out)
  pt(x + 1, y,     out); pt(x1 - 1, y,     out)
  pt(x,     y + 1, out); pt(x1,     y + 1, out)
  pt(x,     y1,    out); pt(x1,     y1,    out)
  pt(x + 1, y1,    out); pt(x1 - 1, y1,    out)
  pt(x,     y1 - 1, out); pt(x1,    y1 - 1, out)
  pt(x + 1, y + 1,  effRim); pt(x1 - 1, y + 1,  effRim)
  pt(x + 1, y1 - 1, effRim); pt(x1 - 1, y1 - 1, effRim)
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
  if bOld and bOld.carouselPaint and bOld.carouselPaint == bNew.carouselPaint then
    bNew.carouselPaint(newFocus)
    return true
  end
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
    if b6 == 0xFF or b6 == 0xFC then sub = b6 * 256 + (d[8] or 0)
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
    sub = 0
  elseif pg == 0x1C then
    sub = ((b5 >= 128) and 0x8000 or 0) + (d[8] or 0)
  elseif pg == 0x1D or pg == 0x0F then
    sub = d[8] or 0
  elseif pg == 0x21 then
    sub = b5
  end
  local skipBpRssi = (pg == 0x10 and not store.open)
  local skipP11Clk = (pg == 0x11) and (store.hideClk or (b5 % 4 >= 2 and b6 % 8 ~= 2 and store.estClk and mabs(((d[7] or 0) + ((d[8] or 0) % 64) * 256) - store.estClk) < 25))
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

-- Borderless Matte Carbon elevated box (exact flat keycap geometry: 1 LVGL op, crisp 3-pixel rounded corners,
-- zero RGB565 corner halo/overspill; Volt focus & semantic borders still render crisply!).
function M.drawBox(x, y, w, h, bg, bord, r, outerBg, defaultOuter, keepBorder)
  if w <= 0 or h <= 0 then return end
  ensureColorMaps()
  local out = outerBg or defaultOuter or cBgExact or 0
  local rad = r or 7
  local bCol = bord or bg
  local isNeutral = (not keepBorder) and neutralBorderMap and bCol and neutralBorderMap[bCol]
  -- Elevate neutral buttons/controls sitting inside a C_SURF bar/card or focused C_SURF2 row to C_SURF3 (40,40,43) keycap!
  if isNeutral and (out == cSurfExact or out == cSurf2Exact) and (bg == cSurfExact or bg == cSurf2Exact) and cSurf3Exact then
    bg = cSurf3Exact
  end
  local effRim = (isNeutral and bg ~= out) and bg or bCol
  if rad <= 1 or w < 8 or h < 8 then
    lcd.drawFilledRectangle(x, y, w, h, bg)
    if effRim ~= bg and w > 2 and h > 2 then
      lcd.drawRectangle(x, y, w, h, effRim)
    end
    return
  end
  local pt = lcd.drawPoint
  local x1, y1 = x + w - 1, y + h - 1
  if effRim == bg then
    lcd.drawFilledRectangle(x, y, w, h, bg)
    if pt then
      pt(x, y, out); pt(x1, y, out); pt(x + 1, y, out); pt(x1 - 1, y, out); pt(x, y + 1, out); pt(x1, y + 1, out)
      pt(x, y1, out); pt(x1, y1, out); pt(x + 1, y1, out); pt(x1 - 1, y1, out); pt(x, y1 - 1, out); pt(x1, y1 - 1, out)
    end
  elseif not pt then
    lcd.drawFilledRectangle(x, y, w, h, effRim)
    lcd.drawFilledRectangle(x + 1, y + 1, w - 2, h - 2, bg)
  else
    lcd.drawFilledRectangle(x + 1, y + 1, w - 2, h - 2, bg)
    for px = x + 2, x1 - 2 do pt(px, y, effRim); pt(px, y1, effRim) end
    for py = y + 2, y1 - 2 do pt(x, py, effRim); pt(x1, py, effRim) end
    pt(x, y, out); pt(x1, y, out); pt(x + 1, y, out); pt(x1 - 1, y, out); pt(x, y + 1, out); pt(x1, y + 1, out)
    pt(x, y1, out); pt(x1, y1, out); pt(x + 1, y1, out); pt(x1 - 1, y1, out); pt(x, y1 - 1, out); pt(x1, y1 - 1, out)
    pt(x + 1, y + 1, effRim); pt(x1 - 1, y + 1, effRim); pt(x + 1, y1 - 1, effRim); pt(x1 - 1, y1 - 1, effRim)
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
  trash = true, signout = true, unlink = true, lock = true, megaphone = true, megaphone_off = true,
}
local IC12_GOOD = { check = true, play = true }
local IC12_ALL  = {
  play = true, pause = true, stop = true, plus = true, check = true, close = true, zap = true, pulse = true,
  gear = true, lock = true, trash = true, up = true, sw_up = true, sw_mid = true, sw_dn = true,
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
  if drawIconSprite(cx, cy, "lock", col, true) then return end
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
    if io.write then io.write(f, line) end
    if io.close then io.close(f) end
  end)
end

function M.logInit(tag)
  if not io or not io.open then return end
  pcall(function()
    if fstat then
      local st = fstat(LOG_PATH)
      if st and st.size and st.size > 65536 then
        local f = io.open(LOG_PATH, "w")
        if f and io.close then io.close(f) end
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
    [rgb(8, 8, 10)]      = "ink",
    [rgb(8, 9, 16)]      = "ink",
    [rgb(11, 12, 15)]    = "ink",
    [rgb(243, 246, 250)] = "txt",
    [rgb(182, 192, 206)] = "sub",
    [rgb(120, 122, 126)] = "mut",
    [rgb(116, 127, 145)] = "mut",
    [rgb(80, 80, 85)]    = "mut",
    [rgb(88, 102, 124)]  = "mut",
    [rgb(52, 211, 153)]  = "good",
    [rgb(46, 213, 115)]  = "good",
    [rgb(165, 180, 252)] = "pause",
    [rgb(251, 191, 36)]  = "warn",
    [rgb(245, 158, 11)]  = "warn",
    [rgb(255, 165, 2)]   = "warn",
    [rgb(56, 189, 248)]  = "blu",
    [rgb(125, 211, 252)] = "sky",
    [rgb(248, 113, 113)] = "bad",
    [rgb(255, 82, 82)]   = "bad",
  }
  cBgExact = rgb(8, 8, 10)
  cSurfExact = rgb(16, 16, 18)
  cSurf2Exact = rgb(32, 32, 35)
  cSurf3Exact = rgb(40, 40, 43)
  neutralBorderMap = {
    [rgb(48, 48, 52)]   = true, -- C_BORDER (RGB565 neutral 48,48,48)
    [rgb(80, 80, 85)]   = true, -- C_BORD_HI (RGB565 neutral 80,80,80)
    [rgb(32, 32, 35)]   = true, -- C_DIS_BORD (RGB565 neutral 32,32,32)
    [rgb(24, 24, 27)]   = true,
    [rgb(45, 53, 66)]   = true,
    [rgb(88, 102, 124)] = true,
    [rgb(36, 42, 54)]   = true,
    [rgb(38, 43, 56)]   = true,
    [rgb(66, 75, 97)]   = true,
    [rgb(30, 35, 45)]   = true,
    [rgb(26, 32, 42)]   = true,
  }
  c3Fills = {
    trk   = rgb(8, 8, 10),
    neu   = rgb(40, 40, 43),
    hi    = rgb(40, 40, 43),
    good  = rgb(18, 42, 34),
    sky   = rgb(18, 36, 48),
    pause = rgb(28, 30, 52),
    warn  = rgb(46, 35, 16),
    acc   = rgb(38, 48, 22),
    bad   = rgb(48, 22, 26),
    volt  = rgb(212, 255, 58),
  }
  c3Rims = {
    trk   = rgb(48, 48, 52),
    neu   = rgb(80, 80, 85),
    hi    = rgb(80, 80, 85),
    good  = rgb(32, 118, 86),
    sky   = rgb(42, 92, 128),
    pause = rgb(78, 84, 148),
    warn  = rgb(156, 108, 24),
    acc   = rgb(120, 150, 34),
    bad   = rgb(138, 52, 60),
    volt  = rgb(212, 255, 58),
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
    [rgb(40, 40, 43)] = "hi",
    [rgb(42, 49, 63)] = "hi",
    [rgb(32, 32, 35)] = "neu",
    [rgb(24, 24, 27)] = "neu",
    [rgb(26, 32, 42)] = "neu",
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

function M.pilotTint(slotIdx)
  ensureColorMaps()
  local rgb = lcd.RGB
  if not rgb or not PILOT_PALETTE_RGB then return 0, 0, 0 end
  local n = #PILOT_PALETTE_RGB
  local idx = ((math.max(1, math.floor(slotIdx or 1)) - 1) % n) + 1
  local c = PILOT_PALETTE_RGB[idx]
  local fg = (PILOT_COLORS and PILOT_COLORS[idx]) or rgb(c[1], c[2], c[3])
  local bg = rgb(14 + mfloor(c[1] * 0.18), 14 + mfloor(c[2] * 0.18), 16 + mfloor(c[3] * 0.18))
  local bord = rgb(24 + mfloor(c[1] * 0.56), 24 + mfloor(c[2] * 0.56), 28 + mfloor(c[3] * 0.56))
  return fg, bg, bord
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

-- Exact rounded rectangle with ZERO lcd.drawPoint calls, ZERO corner overdraw, and ZERO pixel overdraw!
-- Leaves all 4 outer corner tips (0,0) untouched so the true background underneath always shows
-- through cleanly on every EdgeTX version and LCD panel!
function M.drawAARoundRect(x, y, w, h, sz, fillCol, rimCol, outCol)
  if w <= 2 or h <= 2 then return end
  local fillRect = lcd.drawFilledRectangle
  local dLine = lcd.drawLine
  if w < 4 or h < 4 then
    fillRect(x, y, w, h, fillCol)
    return
  end
  local x1, y1 = x + w - 1, y + h - 1
  if rimCol == fillCol then
    fillRect(x + 1, y, w - 2, h, fillCol)
    dLine(x, y + 1, x, y1 - 1, SOLID, fillCol)
    dLine(x1, y + 1, x1, y1 - 1, SOLID, fillCol)
    return
  end
  fillRect(x + 1, y + 1, w - 2, h - 2, fillCol)
  dLine(x + 1, y, x1 - 1, y, SOLID, rimCol)
  dLine(x + 1, y1, x1 - 1, y1, SOLID, rimCol)
  dLine(x, y + 1, x, y1 - 1, SOLID, rimCol)
  dLine(x1, y + 1, x1, y1 - 1, SOLID, rimCol)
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
    x = leftX, y = sy, w = mmax(1, halfW - 2), h = 24,
    label = "DIRECTOR VIEW", target = "ROLE_DIR",
    touchOnly = true, bypass = (bypass ~= false),
    action = function() if isPilotActive then onSwitch() end end,
  }
  buttons[idx + 1] = {
    x = rightX + 2, y = sy, w = mmax(1, halfW - 2), h = 24,
    label = "PILOT VIEW", target = "ROLE_PILOT",
    touchOnly = true, bypass = (bypass ~= false),
    action = function() if not isPilotActive then onSwitch() end end,
  }
  local mainIdx = idx + 2
  buttons[mainIdx] = {
    x = sx, y = sy, w = sw, h = 24,
    label = isPilotActive and "DIRECTOR VIEW" or "PILOT VIEW",
    target = "ROLE_SWITCH", bypass = (bypass ~= false),
    repaint = paintRole, action = onSwitch,
  }
  paintRole(focusIdx == mainIdx)
  return mainIdx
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
      if foc then lcd.drawFilledRectangle(mx + 12, ry + 5, 3, 20, C.ACCENT) end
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
local LAP_AUDIO_PATH = "/LOGS/slaprf_audio.txt"
local lapAudioCache = nil -- 0=off, 1=beep, 2=voice (default)

function M.getLapAudioMode()
  if lapAudioCache ~= nil then return lapAudioCache end
  lapAudioCache = 2
  if io and io.open then
    pcall(function()
      local f = io.open(LAP_AUDIO_PATH, "r")
      if not f then return end
      local raw = io.read and (io.read(f, 16) or "") or ""
      if io.close then io.close(f) end
      local tok = string.match(raw, "^%s*([0-2])")
      if tok then lapAudioCache = tonumber(tok) or 2 end
    end)
  end
  return lapAudioCache
end

function M.setLapAudioMode(mode)
  local m = (mode == 0 or mode == 1 or mode == 2) and mode or 2
  lapAudioCache = m
  if io and io.open then
    pcall(function()
      local f = io.open(LAP_AUDIO_PATH, "w")
      if not f then return end
      local s = tostring(m)
      if io.write then io.write(f, s) end
      if io.close then io.close(f) end
    end)
  end
end

-- Gate-detection beep ONLY (used in Practice for first crossing after a pack break, no voice)
function M.beepCrossing()
  if M.getLapAudioMode() == 0 then return end
  if playTone then playTone(1860, 115, 0, PLAY_NOW or 0) end
end

-- Race holeshot crossing: crisp beep + Orus "Holeshot!" voice callout when Voice mode is ON
function M.announceHoleshot()
  local mode = M.getLapAudioMode()
  if mode == 0 then return end
  if playTone then playTone(1860, 115, 0, PLAY_NOW or 0) end
  if mode >= 2 and playFile then
    playFile("/SCRIPTS/TOOLS/SlapRF/snd/holeshot.wav")
  end
end

-- Instant gate-crossing beep + concise race-announcer spoken lap time (no "point": e.g. "twelve forty-three", "eight ninety-five")
-- In a race with targetLaps > 0, queues Orus "Last lap!" on lap N-1 and "Heat complete, land now." on lap N.
function M.announceLap(lastCs, pbCs, laps, targetLaps)
  local mode = M.getLapAudioMode()
  if mode == 0 or not lastCs or lastCs <= 0 then return end
  local isPb = (pbCs and pbCs > 0 and lastCs <= pbCs and (laps or 0) > 1)
  if playTone then
    if isPb then
      playTone(1560, 80, 25, PLAY_NOW or 0)
      playTone(2180, 120, 0)
    else
      playTone(1860, 115, 0, PLAY_NOW or 0)
    end
  end
  if mode >= 2 then
    if playNumber then
      local sec = math.floor(lastCs / 100)
      local rem = lastCs % 100
      playNumber(sec, 0, 0)
      if rem > 0 and rem < 10 then
        playNumber(0, 0, 0)
        playNumber(rem, 0, 0)
      elseif rem >= 10 then
        playNumber(rem, 0, 0)
      end
    end
    if playFile and targetLaps and targetLaps > 0 and laps and laps > 0 then
      if laps >= targetLaps then
        playFile("/SCRIPTS/TOOLS/SlapRF/snd/heat_done.wav")
      elseif laps == targetLaps - 1 then
        playFile("/SCRIPTS/TOOLS/SlapRF/snd/last_lap.wav")
      end
    end
  end
end

function M.addLapAudioBtn(buttons, focusIdx, x, y, C, onToggle)
  local w, h = 34, 26
  local idx = #buttons + 1
  local function paint(foc)
    local on = (M.getLapAudioMode() > 0)
    lcd.drawFilledRectangle(x, y, w, h, C.SURF)
    local kind = on and "megaphone" or "megaphone_off"
    local col = on and C.TEXT or C.MUTED
    if not drawIconSprite(x + math.floor(w / 2), y + math.floor(h / 2), kind, col, true) then
      lcd.drawText(x + math.floor(w / 2), M.vcenter(y, h, FH_SML), on and "V" or "X", col + CENTER + SMLSIZE)
    end
  end
  buttons[idx] = {
    x = x, y = y, w = w, h = h,
    label = "Lap Audio", target = "LAP_AUDIO_TOGGLE", bypass = true,
    repaint = paint,
    action = function()
      local nxt = (M.getLapAudioMode() > 0) and 0 or 2
      M.setLapAudioMode(nxt)
      if playFile then
        playFile(nxt > 0 and "/SCRIPTS/TOOLS/SlapRF/snd/ann_on.wav" or "/SCRIPTS/TOOLS/SlapRF/snd/ann_off.wav")
      elseif playTone then
        playTone(nxt > 0 and 1760 or 880, 55, 0, PLAY_NOW or 0)
      end
      if onToggle then onToggle(nxt) end
    end,
  }
  paint(focusIdx == idx)
  return idx
end

function M.uidHexToDecCsv(uidStr)
  if type(uidStr) ~= "string" or uidStr == "" then return "" end
  local hex = string.gsub(uidStr, "[^0-9A-Fa-f]", "")
  if #hex ~= 12 then return "" end
  local parts = {}
  for i = 1, 6 do
    local pos = (i - 1) * 2 + 1
    local b = tonumber(string.sub(hex, pos, pos + 1), 16)
    if not b then return "" end
    parts[i] = tostring(b)
  end
  return table.concat(parts, ",")
end

function M.drawProfile(ctx)
  local C = ctx.C
  local btns = ctx.buttons
  ctx.addBackBtn(8, 5, 34, 26, ctx.onBack)
  if btns[#btns] then btns[#btns].isBack = true end
  lcd.drawText(50, M.vcenter(0, 36, FH_STD), ctx.title or "Profile", C.TEXT + BOLD)
  local paired = ctx.paired ~= false
  local uidStr = ctx.uid or ""
  local decCsv = M.uidHexToDecCsv(uidStr)
  ctx.drawPill(380, 6, 92, 24, paired and "PAIRED" or "UNPAIRED", paired and C.GOOD or C.TEXT2, paired and C.GOOD_BG or C.SURF2, paired and C.GOOD_BORD or C.BORDER, C.SURF)

  ctx.drawBox(8, 46, LCD_W - 16, 122, C.SURF, C.BORDER, 8)
  lcd.drawText(22, 58, ctx.name or "Pilot", C.TEXT + MIDSIZE)
  if paired then
    local ch = (ctx.ch and ctx.ch ~= "") and ctx.ch or "--"
    local hasCh = (ch ~= "--" and ch ~= "PIT")
    ctx.drawPill(382, 57, 78, 24, ch, hasCh and C.CH_FG or C.MUTED, hasCh and C.CH_BG or C.SURF2, hasCh and C.CH_BD or C.BORDER, C.SURF)
  end
  lcd.drawText(22, 95, "RADIO EXPRESSLRS UID (6-BYTE)", C.MUTED + SMLSIZE)
  lcd.drawText(22, 114, uidStr ~= "" and uidStr or (paired and "Loading from SlapRF..." or "Not paired"), (uidStr ~= "" and C.ACCENT or C.TEXT2) + BOLD)
  if uidStr ~= "" then
    local uidW = M.measureTextW(uidStr, BOLD, false)
    lcd.drawText(22 + uidW + 8, 117, "(Hex)", C.MUTED + SMLSIZE)
  end
  if decCsv ~= "" then
    local decW = M.measureTextW(decCsv, SMLSIZE, true)
    lcd.drawText(22, 140, decCsv, C.TEXT2 + SMLSIZE)
    lcd.drawText(22 + decW + 7, 140, "(Dec.)", C.MUTED + SMLSIZE)
  end

  if ctx.getFocus() == 0 then ctx.setFocus(#btns + 1) end
  if ctx.authOn then
    ctx.addActionBtn(8, 180, 464, 56, "SIGN OUT", "signout", C.ACCENT, ctx.onSignOut, "PROFILE_SIGNOUT")
  else
    ctx.addActionBtn(8, 180, 228, 56, "SWITCH", "swap", C.ACCENT, ctx.onSignOut, "PROFILE_SIGNOUT")
    ctx.addActionBtn(244, 180, 228, 56, "UNPAIR", "unlink", C.BAD, ctx.onUnpair, "PROFILE_UNPAIR")
  end
end

-- Non-interactive full-width bottom banner replacing action buttons while CH5 is ARMED.
function M.drawFlightLockBanner(x, y, w, h, C, isAlert, titleTxt, subTxt)
  local bg = isAlert and C.BAD_BG or C.SURF
  local bd = isAlert and C.BAD_BORD or (C.GOOD_BORD or C.BORD_HI)
  local stripe = isAlert and C.BAD or C.GOOD
  local titCol = isAlert and C.BAD or C.TEXT
  local subCol = isAlert and C.TEXT2 or C.MUTED
  M.drawBox(x, y, w, h, bg, bd, 8)
  lcd.drawFilledRectangle(x + 6, y + 8, 3, h - 16, stripe)
  lcd.drawText(x + 18, y + 10, titleTxt or "SCREEN LOCKED  -  IN FLIGHT", titCol + BOLD)
  lcd.drawText(x + 18, y + 32, subTxt or "Disarm to unlock controls", subCol + SMLSIZE)
end

-- Page 0x20 (`PAGE_ADMIN_NOTICE`): shared handler for remote Buzz (1), Priority Modal (2), and Force Logout (3).
M.PAGE_ADMIN_NOTICE = 0x20
M.CMD_ACK_NOTICE    = 0x52
local _lastAdminNoticeSeq = 0

function M.handleAdminNotice(d, opts)
  if not d or #d < 20 or not opts then return end
  local nSeq = d[5] or 0
  local kind = d[6] or 0
  local ack  = d[8] or 0
  if opts.onAck and ack ~= 0 then opts.onAck(ack) end
  if opts.sendAck and nSeq ~= 0 then opts.sendAck(M.CMD_ACK_NOTICE, nSeq) end
  if nSeq ~= 0 and nSeq == _lastAdminNoticeSeq then return end
  _lastAdminNoticeSeq = nSeq

  local readFn = opts.readAscii
  local rawTitle = readFn and readFn(d, 9, 12) or "Notification"
  local rawMsg   = readFn and readFn(d, 21, 36) or ""
  local title = (rawTitle and rawTitle ~= "" and rawTitle ~= "---") and rawTitle or "Notification"
  local msg   = (rawMsg and rawMsg ~= "" and rawMsg ~= "---") and rawMsg or ""

  if kind == 1 then
    if playHaptic then playHaptic(180, 50, 0) end
    if playTone then
      playTone(1480, 120, 40)
      playTone(1760, 150, 0)
    end
    if opts.onToast then opts.onToast(msg ~= "" and msg or "Race Director buzzed your radio", 300) end
  elseif kind == 2 then
    if playHaptic then playHaptic(160, 40, 0) end
    if playTone then
      playTone(1320, 110, 30)
      playTone(1640, 140, 0)
    end
    if opts.onModal then opts.onModal(title, msg ~= "" and msg or "Message from Race Director", 1) end
  elseif kind == 3 then
    if playHaptic then playHaptic(120, 30, 0) end
    if playTone then playTone(880, 120, 0) end
    if opts.onLogout then opts.onLogout(msg ~= "" and msg or "Signed out by Race Director") end
  end
end

-- Director physical switch preferences (persisted to /LOGS/slaprf_dir_sw.txt as "START,ESTOP")
-- Each entry is "OFF" or "<SW> <POS>" where POS is UP (-1024), MID (0), or DN (+1024).
local DIR_SW_PATH = "/LOGS/slaprf_dir_sw.txt"
local DIR_SW_NAMES = { "SH", "SF", "SA", "SB", "SC", "SD", "SE", "SG" }
local DIR_LS_COUNT = 16
M.DIR_SWITCH_OPTS = {
  "OFF",
  "SH DN", "SH UP",
  "SF DN", "SF UP",
  "SA UP", "SA MID", "SA DN",
  "SB UP", "SB MID", "SB DN",
  "SC UP", "SC MID", "SC DN",
  "SD UP", "SD MID", "SD DN",
  "SE UP", "SE MID", "SE DN",
  "SG UP", "SG MID", "SG DN",
}
for i = 1, DIR_LS_COUNT do
  M.DIR_SWITCH_OPTS[#M.DIR_SWITCH_OPTS + 1] = string.format("L%02d", i)
end
local dirSwCache = nil
local dirEstopCache = nil
local dirSwState = {
  startPrev = nil, startCooldownUntil = 0,
  estopPrev = nil, estopCooldownUntil = 0,
}
local dirSwEdit = nil -- { which="start"|"estop", val="SH DN", orig="OFF", base={...} }

local function normalizeDirSwitch(raw)
  local s = string.upper(tostring(raw or ""))
  s = string.gsub(s, "^%s+", "")
  s = string.gsub(s, "%s+$", "")
  s = string.gsub(s, "%s+", " ")
  if s == "" or s == "OFF" then return "OFF" end
  -- Logical switches ("L01".."L16", "L1", "LS1")
  local lsNum = tonumber(string.match(s, "^LS?(%d+)$") or "")
  if lsNum and lsNum >= 1 and lsNum <= DIR_LS_COUNT then
    return string.format("L%02d", lsNum)
  end
  -- Legacy single-name format ("SH") defaults to "<SW> DN"
  for i = 1, #DIR_SW_NAMES do
    if s == DIR_SW_NAMES[i] then return s .. " DN" end
  end
  for i = 1, #M.DIR_SWITCH_OPTS do
    if M.DIR_SWITCH_OPTS[i] == s then return s end
  end
  return "OFF"
end

local function dirSwitchValToPos(v)
  if v < -300 then return "UP" end
  if v > 300 then return "DN" end
  return "MID"
end

local function loadDirSwitches()
  if dirSwCache ~= nil and dirEstopCache ~= nil then return end
  dirSwCache = "OFF"
  dirEstopCache = "OFF"
  if io and io.open then
    pcall(function()
      local f = io.open(DIR_SW_PATH, "r")
      if not f then return end
      local raw = io.read and (io.read(f, 48) or "") or ""
      if io.close then io.close(f) end
      local a, b = string.match(raw, "^%s*([^,\r\n]+)[,\r\n]+([^,\r\n]+)")
      if a then
        dirSwCache = normalizeDirSwitch(a)
        dirEstopCache = normalizeDirSwitch(b)
      else
        dirSwCache = normalizeDirSwitch(raw)
        dirEstopCache = "OFF"
      end
    end)
  end
end

local function saveDirSwitches()
  if io and io.open then
    pcall(function()
      local f = io.open(DIR_SW_PATH, "w")
      if not f then return end
      local payload = (dirSwCache or "OFF") .. "," .. (dirEstopCache or "OFF")
      if io.write then io.write(f, payload) end
      if io.close then io.close(f) end
    end)
  end
end

function M.getDirHeatSwitch()
  loadDirSwitches()
  return dirSwCache
end

function M.getDirEstopSwitch()
  loadDirSwitches()
  return dirEstopCache
end

function M.setDirHeatSwitch(sw)
  loadDirSwitches()
  local norm = normalizeDirSwitch(sw)
  dirSwCache = norm
  if norm ~= "OFF" and dirEstopCache == norm then
    dirEstopCache = "OFF"
  end
  dirSwState.startPrev = M.isDirSwitchActive(norm)
  saveDirSwitches()
  return norm
end

function M.setDirEstopSwitch(sw)
  loadDirSwitches()
  local norm = normalizeDirSwitch(sw)
  dirEstopCache = norm
  if norm ~= "OFF" and dirSwCache == norm then
    dirSwCache = "OFF"
  end
  dirSwState.estopPrev = M.isDirSwitchActive(norm)
  saveDirSwitches()
  return norm
end

function M.isDirSwitchActive(spec)
  local norm = normalizeDirSwitch(spec or M.getDirHeatSwitch())
  if norm == "OFF" or not getValue then return false end
  local lsNum = tonumber(string.match(norm, "^L(%d+)$") or "")
  if lsNum then
    local ok, v = pcall(getValue, "ls" .. lsNum)
    return ok and type(v) == "number" and v > 200
  end
  local swName, pos = string.match(norm, "^(%a+)%s+(%a+)$")
  if not swName or not pos then return false end
  local ok, v = pcall(getValue, string.lower(swName))
  if not ok or type(v) ~= "number" then return false end
  if pos == "UP" then return v < -300 end
  if pos == "MID" then return v >= -300 and v <= 300 end
  return v > 300
end

function M.resetDirHeatSwitchState()
  dirSwState.startPrev = nil
  dirSwState.startCooldownUntil = 0
  dirSwState.estopPrev = nil
  dirSwState.estopCooldownUntil = 0
  dirSwEdit = nil
end

function M.isDirSwitchEditing()
  return dirSwEdit ~= nil
end

function M.beginDirSwitchEdit(which)
  loadDirSwitches()
  local cur = (which == "estop") and dirEstopCache or dirSwCache
  local base = {}
  local lsBase = {}
  if getValue then
    for i = 1, #DIR_SW_NAMES do
      local nm = DIR_SW_NAMES[i]
      local ok, v = pcall(getValue, string.lower(nm))
      base[nm] = (ok and type(v) == "number") and v or -1024
    end
    for i = 1, DIR_LS_COUNT do
      local ok, v = pcall(getValue, "ls" .. i)
      lsBase[i] = (ok and type(v) == "number" and v > 200)
    end
  end
  dirSwEdit = { which = which, val = cur, orig = cur, base = base, lsBase = lsBase }
  if playTone then playTone(1200, 30, 0, PLAY_NOW or 0) end
end

function M.cancelDirSwitchEdit()
  if not dirSwEdit then return false end
  dirSwEdit = nil
  return true
end

function M.commitDirSwitchEdit(onChanged)
  if not dirSwEdit then return nil end
  local ed = dirSwEdit
  dirSwEdit = nil
  local picked, toastTxt
  if ed.which == "style" then
    picked = M.setMenuStyle(ed.val)
    toastTxt = "Menu Style -> " .. M.menuStyleLabel(picked)
    if playTone then playTone(1560, 45, 0, PLAY_NOW or 0) end
  elseif ed.which == "theme" then
    picked = M.setMenuTheme(true, ed.val)
    toastTxt = "Menu Theme -> " .. M.menuThemeLabel(true, picked)
    if playTone then playTone(1560, 45, 0, PLAY_NOW or 0) end
  else
    picked = (ed.which == "estop") and M.setDirEstopSwitch(ed.val) or M.setDirHeatSwitch(ed.val)
    local lbl = (ed.which == "estop") and "Emergency Stop" or "Start / Stop Heat"
    toastTxt = (picked == "OFF") and (lbl .. " disabled") or (lbl .. " -> " .. picked)
    if playTone then playTone(picked == "OFF" and 880 or 1560, 45, 0, PLAY_NOW or 0) end
  end
  if onChanged then onChanged(ed.which, picked, toastTxt) end
  return picked
end

function M.handleDirSwitchEditEvent(event, onChanged)
  if not dirSwEdit then return false, false end
  if event == EVT_VIRTUAL_EXIT then
    dirSwEdit = nil
    return true, false
  elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
    local delta = (event == EVT_VIRTUAL_NEXT) and 1 or -1
    local opts = (dirSwEdit.which == "style" and M.MENU_STYLE_OPTS)
      or (dirSwEdit.which == "theme" and M.MENU_THEME_OPTS)
      or M.DIR_SWITCH_OPTS
    local curIdx = 1
    for i = 1, #opts do
      if opts[i] == dirSwEdit.val then curIdx = i; break end
    end
    local nxt = ((curIdx - 1 + delta) % #opts) + 1
    dirSwEdit.val = opts[nxt]
    if dirSwEdit.repaint then
      dirSwEdit.repaint(dirSwEdit.val)
      return true, true
    end
    return true, false
  elseif event == EVT_VIRTUAL_ENTER then
    M.commitDirSwitchEdit(onChanged)
    return true, false
  end
  return false, false
end

-- Detects any logical switch activation (L01..L16) or physical switch movement while editing
-- a Director switch row, updates the selected value live, and stays in edit mode until ENTER.
function M.pollDirSwitchCapture()
  if not dirSwEdit or not getValue or (dirSwEdit.which ~= "start" and dirSwEdit.which ~= "estop") then return false, false end
  -- Check logical switches first so multi-switch combos (e.g. L01 = SH & SF) capture L01
  local lsBase = dirSwEdit.lsBase or {}
  for i = 1, DIR_LS_COUNT do
    local ok, v = pcall(getValue, "ls" .. i)
    local active = (ok and type(v) == "number" and v > 200)
    local was = (lsBase[i] == true)
    lsBase[i] = active
    if (not was) and active then
      local cand = string.format("L%02d", i)
      if cand ~= dirSwEdit.val then
        dirSwEdit.val = cand
        if playTone then playTone(1480, 32, 0, PLAY_NOW or 0) end
        if dirSwEdit.repaint then
          dirSwEdit.repaint(cand)
          return true, true
        end
        return true, false
      end
    end
  end
  for i = 1, #DIR_SW_NAMES do
    local nm = DIR_SW_NAMES[i]
    local ok, v = pcall(getValue, string.lower(nm))
    if ok and type(v) == "number" then
      local b = dirSwEdit.base[nm] or -1024
      if math.abs(v - b) > 350 then
        dirSwEdit.base[nm] = v
        local cand = normalizeDirSwitch(nm .. " " .. dirSwitchValToPos(v))
        if cand ~= dirSwEdit.val then
          dirSwEdit.val = cand
          if playTone then playTone(1360, 28, 0, PLAY_NOW or 0) end
          if dirSwEdit.repaint then
            dirSwEdit.repaint(cand)
            return true, true
          end
          return true, false
        end
      end
    end
  end
  return false, false
end

-- Evaluates the Director's configured physical/logical switches on every tick using pure edge
-- transitions (inactive -> active). Works with momentary, 2-way, 3-way (UP/MID/DN), and L01-L16.
-- Emergency Stop fires anytime (even while CH5 armed or over modals); Start / Stop Heat is
-- strictly disabled while CH5 is armed or a modal is open.
-- Returns action string ("start" | "cancel" | "stop" | "estop") when triggered, else nil.
function M.stepDirHeatSwitch(now, opts)
  if not opts or not opts.canDirect then
    return nil
  end
  loadDirSwitches()

  -- 1. Emergency Stop switch (checked first; active even while armed or over modals)
  local eSw = dirEstopCache or "OFF"
  if eSw ~= "OFF" then
    local eActive = M.isDirSwitchActive(eSw)
    local ePrev = dirSwState.estopPrev
    dirSwState.estopPrev = eActive
    if ePrev ~= nil and (not ePrev) and eActive and now >= (dirSwState.estopCooldownUntil or 0) then
      dirSwState.estopCooldownUntil = now + 60
      if playHaptic then playHaptic(220, 40, 0) end
      if playTone then
        playTone(620, 90, 30, PLAY_NOW or 0)
        playTone(440, 160, 0)
      end
      if opts.onEstop then opts.onEstop() end
      return "estop"
    end
  else
    dirSwState.estopPrev = nil
  end

  -- 2. Start / Stop Heat switch (only on Run / My Race tab while disarmed and no modal open)
  local sw = dirSwCache or "OFF"
  if sw == "OFF" then
    dirSwState.startPrev = nil
    return nil
  end
  local active = M.isDirSwitchActive(sw)
  local prev = dirSwState.startPrev
  dirSwState.startPrev = active
  if prev == nil or opts.allowStartStop == false or opts.isArmed or opts.modalOpen or prev or (not active) or now < (dirSwState.startCooldownUntil or 0) then
    return nil
  end
  local hs = opts.heatState or ""
  if hs == "staged" then
    dirSwState.startCooldownUntil = now + 60
    if playHaptic then playHaptic(120, 30, 0) end
    if playTone then
      playTone(1320, 70, 25, PLAY_NOW or 0)
      playTone(1760, 110, 0)
    end
    if opts.onStart then opts.onStart() end
    return "start"
  elseif hs == "countdown" then
    dirSwState.startCooldownUntil = now + 60
    if playHaptic then playHaptic(150, 30, 0) end
    if playTone then
      playTone(1100, 80, 25, PLAY_NOW or 0)
      playTone(740, 130, 0)
    end
    if opts.onCancel then opts.onCancel() end
    return "cancel"
  elseif hs == "running" then
    dirSwState.startCooldownUntil = now + 60
    if playHaptic then playHaptic(180, 35, 0) end
    if playTone then playTone(880, 140, 0, PLAY_NOW or 0) end
    if opts.onStop then opts.onStop() end
    return "stop"
  end
  return nil
end

function M.drawDirSwitchBadge(x, y, w, h, spec, fgCol)
  local swName, pos = string.match(tostring(spec or "OFF"), "^(%a+)%s+(%a+)$")
  if not swName or not pos then
    lcd.drawText(x + math.floor(w / 2), M.vcenter(y, h, FH_SML), tostring(spec or "OFF"), fgCol + CENTER + SMLSIZE)
    return
  end
  local kind = (pos == "UP") and "sw_up" or ((pos == "MID") and "sw_mid" or "sw_dn")
  local cx = x + math.floor(w / 2)
  lcd.drawText(cx - 7, M.vcenter(y, h, FH_SML), swName, fgCol + CENTER + SMLSIZE)
  if not drawIconSprite(cx + 14, y + math.floor(h / 2), kind, fgCol, false) then
    local fb = (pos == "UP") and "^" or ((pos == "MID") and "-" or "v")
    lcd.drawText(cx + 14, M.vcenter(y, h, FH_SML), fb, fgCol + CENTER + SMLSIZE)
  end
end

-- ================= MAIN MENU STYLE & WALLPAPER PREFERENCES =================
local MENU_PREFS_PATH = "/LOGS/slaprf_menu.txt"
M.MENU_STYLE_OPTS = { "carousel", "list" }
M.MENU_THEME_OPTS = { "drone", "chrono", "waves" }
local MENU_STYLE_LBLS = { carousel = "CAROUSEL", list = "LIST" }
local MENU_THEME_LBLS = { drone = "DRONE", chrono = "CHRONO", waves = "WAVES" }
local menuPrefsLoaded = false
local menuStyleCache = "carousel"
local menuPilotThemeCache = "drone"
local menuDirThemeCache = "chrono"

local function normMenuStyle(v)
  return (v == "list") and "list" or "carousel"
end

local function normMenuTheme(v, def)
  if v == "drone" or v == "chrono" or v == "waves" then return v end
  return def or "drone"
end

local function loadMenuPrefs()
  if menuPrefsLoaded then return end
  menuPrefsLoaded = true
  if not io or not io.open then return end
  pcall(function()
    local f = io.open(MENU_PREFS_PATH, "r")
    if not f then return end
    local raw = io.read and (io.read(f, 64) or "") or ""
    if io.close then io.close(f) end
    local s, pt, dt = string.match(raw, "^%s*([%a]+)%s*,%s*([%a]+)%s*,%s*([%a]+)")
    if s then
      menuStyleCache = normMenuStyle(string.lower(s))
      menuPilotThemeCache = normMenuTheme(string.lower(pt or ""), "drone")
      menuDirThemeCache = normMenuTheme(string.lower(dt or ""), "chrono")
    end
  end)
end

local function saveMenuPrefs()
  if not io or not io.open then return end
  pcall(function()
    local f = io.open(MENU_PREFS_PATH, "w")
    if not f then return end
    local out = menuStyleCache .. "," .. menuPilotThemeCache .. "," .. menuDirThemeCache
    if io.write then io.write(f, out) end
    if io.close then io.close(f) end
  end)
end

function M.getMenuStyle()
  loadMenuPrefs()
  return menuStyleCache
end

function M.setMenuStyle(val)
  loadMenuPrefs()
  menuStyleCache = normMenuStyle(string.lower(tostring(val or "carousel")))
  saveMenuPrefs()
  return menuStyleCache
end

function M.menuStyleLabel(val)
  local v = (val ~= nil) and normMenuStyle(string.lower(tostring(val))) or M.getMenuStyle()
  return MENU_STYLE_LBLS[v] or "CAROUSEL"
end

function M.getMenuTheme(isDirector)
  loadMenuPrefs()
  return isDirector and menuDirThemeCache or menuPilotThemeCache
end

function M.setMenuTheme(isDirector, val)
  loadMenuPrefs()
  local v = normMenuTheme(string.lower(tostring(val or "")), isDirector and "chrono" or "drone")
  if isDirector then menuDirThemeCache = v else menuPilotThemeCache = v end
  saveMenuPrefs()
  return v
end

function M.menuThemeLabel(isDirector, val)
  local v = (val ~= nil) and normMenuTheme(string.lower(tostring(val)), isDirector and "chrono" or "drone") or M.getMenuTheme(isDirector)
  return MENU_THEME_LBLS[v] or (isDirector and "CHRONO" or "DRONE")
end

function M.drawHeroIcon(cx, cy, kind, focused, fallbackCol)
  local suffix = focused and "_acc" or "_sub"
  local spName = "hero_" .. tostring(kind or "flag") .. suffix
  if M.drawSprite(spName, cx - 16, cy - 16) then return end
  local col = fallbackCol or 0
  lcd.drawRectangle(cx - 10, cy - 10, 20, 20, col)
end

local function drawDirectRect(x, y, w, h, col)
  local pt = lcd.drawPoint
  if not pt then
    lcd.drawFilledRectangle(x, y, w, h, col)
    return
  end
  local x1, y1 = x + w - 1, y + h - 1
  for py = y, y1 do
    for px = x, x1 do
      pt(px, py, col)
    end
  end
end

-- Single-LVGL-op floating glass card: 1 translucent interior fill + direct-RAM 1px rounded border
-- (cuts per-tile LVGL fake-disp allocations from 7 down to 1 on STM32F429).
function M.drawFloatingGlassTile(x, y, w, h, focused, C)
  local fillCol = focused and C.SURF2 or C.SURF
  local fillOp  = focused and 5 or 6
  lcd.drawFilledRectangle(x + 1, y + 1, w - 2, h - 2, fillCol, fillOp)
  local bCol = focused and C.ACCENT or C.BORDER
  local pt = lcd.drawPoint
  if pt then
    local x1, y1 = x + w - 1, y + h - 1
    for px = x + 2, x1 - 2 do
      pt(px, y, bCol)
      pt(px, y1, bCol)
    end
    for py = y + 2, y1 - 2 do
      pt(x, py, bCol)
      pt(x1, py, bCol)
    end
    pt(x + 1, y + 1, bCol); pt(x1 - 1, y + 1, bCol)
    pt(x + 1, y1 - 1, bCol); pt(x1 - 1, y1 - 1, bCol)
  else
    lcd.drawRectangle(x, y, w, h, bCol)
  end
end

-- Horizontal touch-swipe panning for Carousel Main Menu (`tab == 0`).
-- Returns (consumed, changed) so caller can set `focusIdx = 0; uiDirty = true` on horizontal drag.
function M.handleMainMenuTouch(stateTbl, event, touch, nItems)
  if M.getMenuStyle() ~= "carousel" or not stateTbl or not touch or (nItems or 0) <= 3 then
    return false, false
  end
  local maxStart = mmax(1, nItems - 2)
  if EVT_TOUCH_FIRST and event == EVT_TOUCH_FIRST and touch.x and touch.y and touch.y >= 40 and touch.y <= 246 then
    stateTbl._carDragX0 = touch.x
    stateTbl._carDragStart0 = mmax(1, mmin(maxStart, stateTbl.carouselStart or 1))
    stateTbl._carDragging = false
    return false, false
  elseif EVT_TOUCH_SLIDE and event == EVT_TOUCH_SLIDE and stateTbl._carDragX0 and touch.x then
    local dx = touch.x - stateTbl._carDragX0
    if mabs(dx) >= 18 then
      stateTbl._carDragging = true
      local delta = mfloor((-dx + (dx < 0 and 45 or -45)) / 90)
      local nextSt = mmax(1, mmin(maxStart, (stateTbl._carDragStart0 or 1) + delta))
      if nextSt ~= (stateTbl.carouselStart or 1) then
        stateTbl.carouselStart = nextSt
        stateTbl.menuTouchPanned = true
        return true, true
      end
      return true, false
    end
  elseif (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK) or (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP) then
    if stateTbl._carDragging then
      stateTbl._carDragging = false
      stateTbl._carDragX0 = nil
      return true, false
    end
    stateTbl._carDragX0 = nil
    if touch.swipeLeft or touch.swipeRight then
      local cur = mmax(1, mmin(maxStart, stateTbl.carouselStart or 1))
      local nxt = mmax(1, mmin(maxStart, cur + (touch.swipeLeft and 1 or -1)))
      if nxt ~= cur then
        stateTbl.carouselStart = nxt
        stateTbl.menuTouchPanned = true
        return true, true
      end
    end
  end
  return false, false
end

-- Shared Main Menu (`tab == 0`) for all 4 Color apps:
--   - `Carousel`: 3 floating translucent glass panes over bg_{drone,chrono,waves}.png + pagination dots
--   - `List`: single-screen overview (1-column for <=6 items; 2-column grid for 7..10 items)
function M.drawMainMenu(ctx)
  local C = ctx.C
  local btns = ctx.buttons
  local rows = ctx.rows or {}
  local n = #rows
  if n == 0 then return end
  local LCD_W = ctx.LCD_W or 480
  local stTbl = ctx.state or ctx
  local firstIdx = #btns + 1
  local curFoc = ctx.getFocus()
  if curFoc == 0 and not stTbl.menuTouchPanned then
    curFoc = firstIdx
    ctx.setFocus(curFoc)
  end
  if curFoc > 0 then stTbl.menuTouchPanned = false end

  if M.getMenuStyle() == "carousel" then
    local thName = M.getMenuTheme(ctx.isDirector == true)
    local bgName = "bg_" .. thName
    -- Pre-warm wallpaper + all menu hero sprites once so scrolling tiles 4..10 never stalls on FAT32 SD I/O
    M.getBitmap(bgName)
    for i = 1, n do
      local ic = tostring(rows[i].icon or rows[i][6] or "flag")
      M.getBitmap("hero_" .. ic .. "_acc")
      M.getBitmap("hero_" .. ic .. "_sub")
    end

    local maxStart = mmax(1, n - 2)
    local vis = mmin(3, n)
    local tileW = 144
    local gap = 12
    local totalW = vis * tileW + (vis - 1) * gap
    local x0 = mfloor((LCD_W - totalW) / 2)
    local dotStep = 12
    local dotsW = (n - 1) * dotStep
    local dx0 = mfloor(LCD_W / 2 - dotsW / 2)

    local paintCarouselBody
    paintCarouselBody = function(activeBtnIdx)
      if not M.drawSprite(bgName, 0, 36) then
        lcd.drawFilledRectangle(0, 36, LCD_W, 212, C.BG)
      end

      local selItem = (activeBtnIdx and activeBtnIdx >= firstIdx and activeBtnIdx < firstIdx + n) and (activeBtnIdx - firstIdx + 1) or nil
      local winStart
      if selItem then
        winStart = mmax(1, mmin(maxStart, selItem - 1))
        stTbl.carouselStart = winStart
      else
        winStart = mmax(1, mmin(maxStart, stTbl.carouselStart or 1))
        stTbl.carouselStart = winStart
      end

      for i = 1, n do
        local b = btns[firstIdx + i - 1]
        if b then
          b.x = nil; b.y = nil; b.w = nil; b.h = nil; b.target = nil
        end
      end

      for slot = 1, vis do
        local itemIdx = winStart + slot - 1
        local mr = rows[itemIdx]
        local bIdx = firstIdx + itemIdx - 1
        local foc = (activeBtnIdx == bIdx)
        local tx = x0 + (slot - 1) * (tileW + gap)
        local ty = foc and 49 or 53
        local th = foc and 164 or 156

        local b = btns[bIdx]
        if b then
          b.x = tx; b.y = ty; b.w = tileW; b.h = th; b.target = mr[4]
        end

        M.drawFloatingGlassTile(tx, ty, tileW, th, foc, C)
        local cx = tx + 72
        M.drawHeroIcon(cx, ty + 43, mr.icon or mr[6] or "flag", foc, foc and C.ACCENT or C.TEXT2)
        lcd.drawText(cx, ty + 84, mr[1], C.TEXT + BOLD + CENTER)

        local tone = mr.tone or mr[7]
        local mCol = (tone == "good" and C.GOOD)
          or (tone == "accent" and C.ACCENT)
          or (tone == "info" and (C.INFO or C.TEXT2))
          or (tone == "pause" and (C.PAUSE or C.TEXT2))
          or C.TEXT2
        local monoInfo = mr[5]
        if monoInfo then
          local txt = (monoInfo.prefix and monoInfo.prefix ~= "") and (monoInfo.prefix .. " " .. (monoInfo.clock or "")) or (monoInfo.clock or "")
          lcd.drawText(cx, ty + 118, txt, mCol + SMLSIZE + CENTER)
        else
          lcd.drawText(cx, ty + 118, tostring(mr[2] or "--"), mCol + SMLSIZE + CENTER)
        end
      end

      -- Direct-RAM pagination dots (0 LVGL calls instead of 10!)
      local activeDot = selItem or winStart
      local dotOffCol = C.BORD_HI or C.BORDER
      for i = 1, n do
        local dx = dx0 + (i - 1) * dotStep
        if i == activeDot then
          drawDirectRect(dx - 6, 228, 12, 4, C.ACCENT)
        else
          drawDirectRect(dx - 2, 228, 4, 4, dotOffCol)
        end
      end
    end

    for i = 1, n do
      local mr = rows[i]
      local bIdx = firstIdx + i - 1
      local actFn = mr[3]
      btns[bIdx] = {
        label = mr[1],
        bypass = mr.bypass,
        carouselPaint = paintCarouselBody,
        repaint = function(foc)
          paintCarouselBody(foc and bIdx or 0)
        end,
        action = function()
          if ctx.onSelect then ctx.onSelect(bIdx, i) end
          actFn()
        end,
      }
    end

    stTbl._carouselPaint = paintCarouselBody
    paintCarouselBody(curFoc)

    for i = 1, n do
      local dx = dx0 + (i - 1) * dotStep
      local pickItem = i
      btns[#btns + 1] = {
        x = dx - 6, y = 216, w = 12, h = 26,
        label = "Page " .. tostring(i), target = "CAR_DOT_" .. tostring(i),
        touchOnly = true, bypass = rows[i].bypass,
        action = function()
          stTbl.carouselStart = mmax(1, mmin(maxStart, pickItem - 1))
          ctx.setFocus(firstIdx + pickItem - 1)
        end,
      }
    end
    return
  end

  stTbl._carouselPaint = nil

  -- Single-screen 2-column List mode across both Pilot and Director apps (zero scrolling)
  local rowY0 = 42
  local rowH  = 36
  local stepY = 41
  local barPad = 7
  local barH  = 22
  local rowRad = 7
  local colW  = 228

  for i = 1, n do
    local mr = rows[i]
    local col = (i - 1) % 2
    local rIdx = mfloor((i - 1) / 2)
    local rx = 8 + col * 236
    local ry = rowY0 + rIdx * stepY
    local bIdx = firstIdx + i - 1
    local actFn = mr[3]
    local titleTxt, badgeTxt, monoInfo = mr[1], mr[2], mr[5]
    local tone = mr.tone or mr[7]
    local bCol = (tone == "good" and C.GOOD) or C.TEXT2
    local function paintRow(foc)
      ctx.drawBox(rx, ry, colW, rowH, foc and C.SURF2 or C.SURF, foc and C.SURF2 or C.SURF, rowRad)
      lcd.drawFilledRectangle(rx + 6, ry + barPad, 3, barH, foc and C.ACCENT or C.SURF2)
      lcd.drawText(rx + 16, M.vcenter(ry, rowH, FH_STD), titleTxt, C.TEXT + BOLD)
      if monoInfo then
        local txt = (monoInfo.prefix and monoInfo.prefix ~= "") and (monoInfo.prefix .. " " .. (monoInfo.clock or "")) or (monoInfo.clock or badgeTxt)
        lcd.drawText(rx + colW - 12, M.vcenter(ry, rowH, FH_SML), txt, bCol + RIGHT + SMLSIZE)
      else
        lcd.drawText(rx + colW - 12, M.vcenter(ry, rowH, FH_SML), badgeTxt, bCol + RIGHT + SMLSIZE)
      end
    end
    btns[bIdx] = {
      x = rx, y = ry, w = colW, h = rowH,
      label = titleTxt, target = mr[4], bypass = mr.bypass, repaint = paintRow,
      action = function()
        if ctx.onSelect then ctx.onSelect(bIdx, i) end
        actFn()
      end,
    }
    paintRow(curFoc == bIdx)
  end
end

local pilotSetEdit = nil
local LAP_AUDIO_LBLS = { [0] = "OFF", [1] = "BEEP", [2] = "VOICE" }

function M.lapAudioLabel(mode)
  local m = (mode ~= nil) and mode or M.getLapAudioMode()
  return LAP_AUDIO_LBLS[m] or "VOICE"
end

function M.isPilotSettingsEditing()
  return pilotSetEdit ~= nil
end

function M.cancelPilotSettingsEdit()
  pilotSetEdit = nil
end

local function commitPilotSettingEdit(onChanged)
  if not pilotSetEdit then return end
  local ed = pilotSetEdit
  pilotSetEdit = nil
  local toastTxt
  if ed.which == "audio" then
    local prev = M.getLapAudioMode()
    local v = ed.val
    M.setLapAudioMode(v)
    if v == 2 and prev ~= 2 then
      if playFile then playFile("/SCRIPTS/TOOLS/SlapRF/snd/ann_on.wav")
      elseif playTone then playTone(1760, 55, 0, PLAY_NOW or 0) end
    elseif prev == 2 and v ~= 2 then
      if playFile then playFile("/SCRIPTS/TOOLS/SlapRF/snd/ann_off.wav")
      elseif playTone then playTone(880, 55, 0, PLAY_NOW or 0) end
    elseif v == 1 and prev ~= 1 and playTone then
      playTone(1760, 65, 0, PLAY_NOW or 0)
    end
    toastTxt = "Lap Audio -> " .. M.lapAudioLabel(v)
    if onChanged then onChanged(v, toastTxt, "audio") end
  elseif ed.which == "style" then
    local v = M.setMenuStyle(ed.val)
    if playTone then playTone(1560, 45, 0, PLAY_NOW or 0) end
    toastTxt = "Menu Style -> " .. M.menuStyleLabel(v)
    if onChanged then onChanged(v, toastTxt, "style") end
  elseif ed.which == "theme" then
    local v = M.setMenuTheme(false, ed.val)
    if playTone then playTone(1560, 45, 0, PLAY_NOW or 0) end
    toastTxt = "Menu Theme -> " .. M.menuThemeLabel(false, v)
    if onChanged then onChanged(v, toastTxt, "theme") end
  end
end

function M.handlePilotSettingsEvent(event, onChanged, onClose)
  if not pilotSetEdit then return false, false end
  if event == EVT_VIRTUAL_EXIT then
    pilotSetEdit = nil
    if onClose then onClose() end
    return true, false
  elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
    local dir = (event == EVT_VIRTUAL_NEXT) and 1 or -1
    if pilotSetEdit.which == "audio" then
      pilotSetEdit.val = (pilotSetEdit.val + dir) % 3
    else
      local opts = (pilotSetEdit.which == "style") and M.MENU_STYLE_OPTS or M.MENU_THEME_OPTS
      local curIdx = 1
      for i = 1, #opts do if opts[i] == pilotSetEdit.val then curIdx = i; break end end
      pilotSetEdit.val = opts[((curIdx - 1 + dir) % #opts) + 1]
    end
    if pilotSetEdit.repaint then
      pilotSetEdit.repaint(pilotSetEdit.val)
      return true, true
    end
    return true, false
  elseif event == EVT_VIRTUAL_ENTER then
    commitPilotSettingEdit(onChanged)
    return true, false
  end
  return false, false
end

function M.drawPilotSettings(ctx)
  local C = ctx.C
  local btns = ctx.buttons
  ctx.addBackBtn(8, 5, 34, 26, function()
    pilotSetEdit = nil
    if ctx.onBack then ctx.onBack() end
  end)
  if btns[#btns] then btns[#btns].isBack = true end
  lcd.drawText(50, M.vcenter(0, 36, FH_STD), ctx.title or "Settings", C.TEXT + BOLD)

  local curMode = M.getLapAudioMode()
  if pilotSetEdit then
    ctx.drawPill(358, 6, 114, 24, "ROLL WHEEL", C.ACCENT, C.ACC_BG or C.SURF2, C.ACCENT, C.SURF)
  else
    local active = (curMode > 0)
    ctx.drawPill(380, 6, 92, 24, M.lapAudioLabel(curMode), active and C.GOOD or C.TEXT2, active and C.GOOD_BG or C.SURF2, active and C.GOOD_BORD or C.BORDER, C.SURF)
  end

  local rows = {
    { which = "audio", title = "Lap Audio",  cur = curMode,                 fmt = function(v) return M.lapAudioLabel(v) end,         active = function(v) return v > 0 end, tgt = "PILOT_SET_AUDIO" },
    { which = "style", title = "Menu Style", cur = M.getMenuStyle(),        fmt = function(v) return M.menuStyleLabel(v) end,        active = function() return true end,   tgt = "PILOT_SET_STYLE" },
    { which = "theme", title = "Menu Theme", cur = M.getMenuTheme(false),   fmt = function(v) return M.menuThemeLabel(false, v) end, active = function() return true end,   tgt = "PILOT_SET_THEME" },
  }

  local cardY, rowH = 44, 34
  ctx.drawBox(8, cardY, LCD_W - 16, 12 + #rows * rowH, C.SURF, C.BORDER, 8)
  if ctx.getFocus() == 0 then ctx.setFocus(#btns + 1) end
  for i = 1, #rows do
    local r = rows[i]
    local ry = cardY + 6 + (i - 1) * rowH
    local isEd = (pilotSetEdit ~= nil and pilotSetEdit.which == r.which)
    local dispVal = isEd and pilotSetEdit.val or r.cur
    local rIdx = #btns + 1
    local function paintVal(val, editing, outerBg)
      local vBg = editing and (C.ACC_BG or C.SURF2) or C.SURF2
      local vBd = editing and C.ACCENT or (C.BORD_HI or C.BORDER)
      local vFg = editing and C.ACCENT or (r.active(val) and C.TEXT or C.MUTED)
      ctx.drawBox(358, ry + 5, 100, 24, vBg, vBd, 5, outerBg)
      lcd.drawText(358 + 50, M.vcenter(ry + 5, 24, FH_SML), r.fmt(val), vFg + CENTER + SMLSIZE)
    end
    local function paintRow(foc)
      local showFoc = foc and (pilotSetEdit == nil)
      local rBg = showFoc and C.SURF2 or C.SURF
      lcd.drawFilledRectangle(9, ry, LCD_W - 18, rowH, rBg)
      if isEd or showFoc then lcd.drawFilledRectangle(14, ry + 7, 3, rowH - 14, C.ACCENT) end
      lcd.drawText(34, M.vcenter(ry, rowH, FH_STD), r.title, C.TEXT + BOLD)
      paintVal(isEd and pilotSetEdit.val or dispVal, isEd, rBg)
    end
    if isEd and pilotSetEdit then
      pilotSetEdit.repaint = function(val) paintVal(val, true, C.SURF) end
    end
    btns[rIdx] = {
      x = 12, y = ry, w = LCD_W - 24, h = rowH,
      label = r.title, target = r.tgt,
      repaint = (pilotSetEdit == nil) and paintRow or nil,
      action = function()
        if pilotSetEdit and pilotSetEdit.which == r.which then
          commitPilotSettingEdit(ctx.onChanged)
        else
          pilotSetEdit = { which = r.which, val = r.cur }
        end
        if ctx.onEditToggle then ctx.onEditToggle() end
      end,
    }
    paintRow(ctx.getFocus() == rIdx)
  end
end

function M.drawDirSwitchSettings(ctx)
  local C = ctx.C
  local btns = ctx.buttons
  ctx.addBackBtn(8, 5, 34, 26, function()
    dirSwEdit = nil
    if ctx.onBack then ctx.onBack() end
  end)
  if btns[#btns] then btns[#btns].isBack = true end
  lcd.drawText(50, M.vcenter(0, 36, FH_STD), ctx.title or "Director Settings", C.TEXT + BOLD)

  local hideSw = (ctx.hideSwitches == true)
  local startSw = M.getDirHeatSwitch()
  local estopSw = M.getDirEstopSwitch()
  local anyOn = (not hideSw) and ((startSw ~= "OFF") or (estopSw ~= "OFF"))
  if dirSwEdit then
    local edPill = (dirSwEdit.which == "start" or dirSwEdit.which == "estop") and "FLIP SWITCH" or "ROLL WHEEL"
    ctx.drawPill(358, 6, 114, 24, edPill, C.ACCENT, C.ACC_BG or C.SURF2, C.ACCENT, C.SURF)
  elseif hideSw then
    ctx.drawPill(372, 6, 100, 24, M.menuStyleLabel(), C.TEXT2, C.SURF2, C.BORDER, C.SURF)
  else
    ctx.drawPill(380, 6, 92, 24, anyOn and "ACTIVE" or "OFF", anyOn and C.GOOD or C.TEXT2, anyOn and C.GOOD_BG or C.SURF2, anyOn and C.GOOD_BORD or C.BORDER, C.SURF)
  end

  local rows = {}
  if not hideSw then
    rows[#rows + 1] = { which = "start", title = "Start / Stop Heat", val = startSw, tgt = "DIR_SW_START", isSw = true }
    rows[#rows + 1] = { which = "estop", title = "Emergency Stop",    val = estopSw, tgt = "DIR_SW_ESTOP", isSw = true }
  end
  rows[#rows + 1] = { which = "style", title = "Menu Style", val = M.getMenuStyle(),    tgt = "DIR_SET_STYLE", fmt = function(v) return M.menuStyleLabel(v) end }
  rows[#rows + 1] = { which = "theme", title = "Menu Theme", val = M.getMenuTheme(true), tgt = "DIR_SET_THEME", fmt = function(v) return M.menuThemeLabel(true, v) end }

  -- Single clean container card matching Track Rules (tab == 7)
  local cardY, rowH = 44, 34
  ctx.drawBox(8, cardY, LCD_W - 16, 12 + #rows * rowH, C.SURF, C.BORDER, 8)
  if ctx.getFocus() == 0 then ctx.setFocus(#btns + 1) end
  for i = 1, #rows do
    local r = rows[i]
    local ry = cardY + 6 + (i - 1) * rowH
    local isEd = (dirSwEdit ~= nil and dirSwEdit.which == r.which)
    local dispVal = isEd and dirSwEdit.val or r.val
    local rIdx = #btns + 1
    local function paintVal(valStr, editing, outerBg)
      local vBg = editing and (C.ACC_BG or C.SURF2) or C.SURF2
      local vBd = editing and C.ACCENT or (C.BORD_HI or C.BORDER)
      local vFg = editing and C.ACCENT or ((not r.isSw or valStr ~= "OFF") and C.TEXT or C.MUTED)
      ctx.drawBox(358, ry + 5, 100, 24, vBg, vBd, 5, outerBg)
      if r.isSw then
        M.drawDirSwitchBadge(358, ry + 5, 100, 24, valStr, vFg)
      else
        lcd.drawText(358 + 50, M.vcenter(ry + 5, 24, FH_SML), r.fmt(valStr), vFg + CENTER + SMLSIZE)
      end
    end
    local function paintRow(foc)
      local showFoc = foc and (dirSwEdit == nil)
      local rBg = showFoc and C.SURF2 or C.SURF
      lcd.drawFilledRectangle(9, ry, LCD_W - 18, rowH, rBg)
      if isEd or showFoc then lcd.drawFilledRectangle(14, ry + 7, 3, rowH - 14, C.ACCENT) end
      lcd.drawText(34, M.vcenter(ry, rowH, FH_STD), r.title, C.TEXT + BOLD)
      paintVal(isEd and dirSwEdit.val or dispVal, isEd, rBg)
    end
    if isEd and dirSwEdit then
      dirSwEdit.repaint = function(valStr) paintVal(valStr, true, C.SURF) end
    end
    btns[rIdx] = {
      x = 12, y = ry, w = LCD_W - 24, h = rowH,
      label = r.title, target = r.tgt,
      repaint = (dirSwEdit == nil) and paintRow or nil,
      action = function()
        if dirSwEdit and dirSwEdit.which == r.which then
          M.commitDirSwitchEdit(ctx.onChanged)
        elseif r.isSw then
          M.beginDirSwitchEdit(r.which)
        else
          dirSwEdit = { which = r.which, val = r.val }
        end
        if ctx.onEditToggle then ctx.onEditToggle() end
      end,
    }
    paintRow(ctx.getFocus() == rIdx)
  end
end

-- Shared Laps-style Standings table with zigzag cutoff line (used by Race Pilot & Race Director Color).
function M.drawStandingsTable(ctx)
  local C = ctx.C
  local LCD_W = ctx.LCD_W or 480
  local tot = ctx.totalPilots or 0
  local vis = 5
  local maxSc = mmax(0, tot - vis)
  local sc = mmax(0, mmin(maxSc, ctx.scroll or 0))
  local hasBar = (tot > vis)
  local rowW = hasBar and 452 or (LCD_W - 16)
  local cutline = ctx.cutline or 0
  local isQualCut = (ctx.isQualCut == true)

  if tot == 0 then
    ctx.drawBox(8, 42, LCD_W - 16, 198, C.SURF, C.BORDER, 8)
    lcd.drawText(240, M.vcenter(42, 198, FH_STD), "No laps recorded in this stage yet", C.MUTED + CENTER)
    return 0
  end

  local function drawCutZigzag(x1, x2, cy, col)
    local pt = lcd.drawPoint
    if not pt then lcd.drawLine(x1, cy, x2, cy, DOTTED, col); return end
    for x = x1, x2 do
      local m = (x - x1) % 12
      local dy = (m <= 3) and (-m) or ((m <= 9) and (m - 6) or (12 - m))
      pt(x, cy + dy, col)
    end
  end

  local function drawCsAligned(rightX, ry, cs, col)
    local ty = M.vcenter(ry, 34, FH_SML)
    if (cs or 0) > 0 then
      lcd.drawText(rightX, ty, sfmt("%.2f", cs / 100.0), col + RIGHT + SMLSIZE)
    else
      lcd.drawText(rightX, ty, "--", C.MUTED + RIGHT + SMLSIZE)
    end
  end

  if ctx.isScrollRepaint then
    lcd.drawFilledRectangle(9, 70, rowW - 2, 169, C.SURF)
  else
    ctx.drawBox(8, 42, rowW, 198, C.SURF, C.BORDER, 8)
    lcd.drawFilledRectangle(9, 43, rowW - 2, 26, C.BG)
    lcd.drawLine(9, 69, 8 + rowW - 1, 69, SOLID, C.BORDER)
    local hy = M.vcenter(43, 26, FH_SML)
    lcd.drawText(24, hy, "#", C.MUTED + SMLSIZE)
    lcd.drawText(62, hy, "PILOT", C.MUTED + SMLSIZE)
    lcd.drawText(8 + rowW - 104, hy, "BEST", C.MUTED + RIGHT + SMLSIZE)
    lcd.drawText(8 + rowW - 12, hy, "3-CON", C.MUTED + RIGHT + SMLSIZE)
  end
  local bestX = 8 + rowW - 104
  local metricX = 8 + rowW - 12

  local curY = 70
  local drawnRows = 0
  local prevHadCut = false
  local cnt = mmin(vis, mmax(0, tot - sc))
  for i = 1, cnt do
    if curY + 34 > 240 then break end
    drawnRows = i
    local absIdx = sc + i - 1
    local r = ctx.getRow(absIdx, i)
    local ry = curY
    local rank = (r and r.rank and r.rank > 0) and r.rank or (absIdx + 1)
    local isElim = (cutline > 0 and rank > cutline)
    local isLeader = (rank == 1 and not isElim)

    local rowBg = isLeader and C.GOOD_BG or C.SURF
    if isLeader then
      lcd.drawFilledRectangle(9, ry, rowW - 2, 34, rowBg)
    end
    if i > 1 and not prevHadCut then
      lcd.drawLine(9, ry, 8 + rowW - 1, ry, SOLID, C.BORDER)
    end
    prevHadCut = false

    local rankCol = isElim and C.MUTED or (isLeader and C.GOOD or C.TEXT)
    lcd.drawText(24, M.vcenter(ry, 34, FH_STD), tostring(rank), rankCol + BOLD)

    if r then
      local dotCol = isElim and C.MUTED or M.pilotColor((r.colIdx and r.colIdx > 0) and r.colIdx or rank)
      M.drawSmallPilotDot(64, ry + 17, dotCol)
      local nmCol = isElim and C.MUTED or C.TEXT
      local nmStr = M.clipToPx(r.name or "---", 150, BOLD, true)
      lcd.drawText(76, M.vcenter(ry, 34, FH_STD), nmStr, nmCol + BOLD)
      local tCol = isElim and C.MUTED or (isLeader and C.GOOD or C.TEXT2)
      drawCsAligned(bestX, ry, r.pbCs, tCol)
      drawCsAligned(metricX, ry, r.metricCs, isElim and C.MUTED or C.TEXT)
    else
      lcd.drawText(62, M.vcenter(ry, 34, FH_SML), "...", C.MUTED + SMLSIZE)
    end

    curY = curY + 34
    if cutline > 0 and rank == cutline and (absIdx + 1) < tot and curY + 20 <= 240 then
      local cutLbl = isQualCut and "Below Cutoff" or "Eliminated"
      local bw = mmax(92, M.measureTextW(cutLbl, SMLSIZE, false) + 18)
      local bx = mfloor(8 + (rowW - bw) / 2)
      local cy = curY + 10
      drawCutZigzag(14, bx - 6, cy, C.BORD_HI)
      drawCutZigzag(bx + bw + 6, 8 + rowW - 14, cy, C.BORD_HI)
      lcd.drawText(bx + mfloor(bw / 2), M.vcenter(curY, 20, FH_SML), cutLbl, C.TEXT2 + CENTER + SMLSIZE)
      curY = curY + 20
      prevHadCut = true
    end
  end

  if hasBar then
    local bx, by, bw, bh = 467, 42, 4, 198
    lcd.drawFilledRectangle(bx, by, bw, bh, C.SURF)
    local thumbH = mmax(22, mfloor((bh - 2) * vis / tot))
    local thumbY = by + 1 + mfloor(((bh - 2) - thumbH) * sc / mmax(1, maxSc))
    lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, C.BORD_HI)
  end
  return drawnRows
end

M.FH_STD = FH_STD
M.FH_SML = FH_SML
M.FH_TIN = FH_TIN
return M
