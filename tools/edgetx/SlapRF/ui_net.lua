-- Shared SlapRF Color-LCD Splash, Discovery, Wi-Fi Manager & Touch/Roller Keyboard
-- (/SCRIPTS/TOOLS/SlapRF/ui_net.lua) — compiled once and shared by all 4 EdgeTX apps!
local M = {}

local KB_ROWS = {
  [1] = { "qwertyuiop", "asdfghjkl", "_-zxcvbnm.,:" },
  [2] = { "QWERTYUIOP", "ASDFGHJKL", "_-ZXCVBNM.,:" },
  [3] = { "1234567890", "!@#$%&*()", "_-=+/?'\"~.,:" },
}
local KB_WHEEL_CHARS = {
  [1] = "abcdefghijklmnopqrstuvwxyz0123456789 ",
  [2] = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ",
  [3] = "-_.:/@!#$%&*+=?()[]{}<>~'\"\\|^,;0123456789 ",
}

local function drawKeyCap(x, y, w, h, bg, outerCol)
  lcd.drawFilledRectangle(x, y, w, h, bg)
  local pt = lcd.drawPoint
  if pt then
    local out = outerCol or 0
    local x1, y1 = x + w - 1, y + h - 1
    pt(x, y, out); pt(x + 1, y, out); pt(x, y + 1, out)
    pt(x1, y, out); pt(x1 - 1, y, out); pt(x1, y + 1, out)
    pt(x, y1, out); pt(x + 1, y1, out); pt(x, y1 - 1, out)
    pt(x1, y1, out); pt(x1 - 1, y1, out); pt(x1, y1 - 1, out)
  end
end

local function drawReturnKeyIcon(P, cx, cy, col)
  local t = P.toneForColor and P.toneForColor(col, "sub") or "sub"
  if t ~= "ink" and t ~= "acc" then t = "sub" end
  if P.drawSprite and P.drawSprite("ret_" .. t, cx - 10, cy - 7) then return end
  local dLine = lcd.drawLine
  dLine(cx + 8, cy - 5, cx + 8, cy + 2, SOLID, col)
  dLine(cx - 8, cy + 2, cx + 8, cy + 2, SOLID, col)
  dLine(cx - 8, cy + 2, cx - 3, cy - 2, SOLID, col)
  dLine(cx - 8, cy + 2, cx - 3, cy + 6, SOLID, col)
end

local function drawDismissKbIcon(cx, cy, col)
  lcd.drawRectangle(cx - 10, cy - 7, 20, 11, col)
  local pt = lcd.drawPoint
  if pt then
    for dx = -7, 7, 3 do
      pt(cx + dx, cy - 4, col); pt(cx + dx + 1, cy - 4, col)
      pt(cx + dx, cy - 1, col); pt(cx + dx + 1, cy - 1, col)
    end
    for dx = -4, 4 do pt(cx + dx, cy + 2, col) end
    for d = 0, 3 do
      pt(cx - d, cy + 8 - d, col)
      pt(cx + d, cy + 8 - d, col)
    end
  else
    lcd.drawLine(cx - 4, cy + 2, cx + 4, cy + 2, SOLID, col)
  end
end

local function playKeyTap(freq, slope)
  if playTone then
    playTone(freq or 1560, 34, 0, PLAY_NOW or 0, slope or -18)
  end
end

-- Debounced caret blink: stays solid for 600ms after any wheel/key/touch activity,
-- then blinks at ~1.1 Hz once idle so rapid back-to-back jog wheel steps never disappear.
function M.kbBlinkOn(wm, now)
  local elapsed = math.max(0, (now or 0) - (wm and wm.kbBlinkAnchor or 0))
  if elapsed < 60 then return true end
  return (math.floor((elapsed - 60) / 45) % 2) == 1
end

-- Reset all transient keyboard cursor/caret/flash state whenever opening a keyboard.
function M.resetKb(wm, mode, initial)
  if not wm then return end
  local txt = initial or ""
  wm.kbLastMode = mode
  wm.kbCursor = #txt + 1
  wm.kbCaretMode = false
  wm.kbEditing = false
  wm.kbEditPrev = nil
  wm.kbEditPrevCur = nil
  wm.kbReveal = false
  wm.kbPeekUntil = 0
  wm.kbActiveKey = nil
  wm.kbActiveUntil = 0
  wm.kbFastPainted = false
  wm.kbPaintField = nil
  wm.kbKeyPainters = nil
  wm.kbKeyBtnIdx = nil
  wm.kbGetFocus = nil
  wm.kbSubmitIdx = nil
end

-- Un-highlight an expired active keycap in 2 LVGL ops without redrawing the 38-key screen.
function M.clearActiveKbKey(wm)
  if not wm then return false end
  local prevKey = wm.kbActiveKey
  wm.kbActiveUntil = 0
  wm.kbActiveKey = nil
  if not prevKey or not wm.kbKeyPainters then
    return false
  end
  local fn = wm.kbKeyPainters[prevKey]
  if not fn then return false end
  local foc = wm.kbGetFocus and wm.kbGetFocus() or 0
  local idx = wm.kbKeyBtnIdx and wm.kbKeyBtnIdx[prevKey] or -1
  fn(foc == idx)
  return true
end

-- Re-mask a peeked password character in 2 LVGL ops without redrawing the 38-key screen.
function M.expireKbPeek(wm)
  if not wm then return false end
  wm.kbPeekUntil = 0
  if not wm.kbPaintField then
    return false
  end
  wm.kbPaintField()
  return true
end

local function clampKbCursor(wm, kbText, kbMode)
  if not wm then return #kbText + 1 end
  local maxPos = #kbText + 1
  if wm.kbLastMode ~= kbMode then
    wm.kbLastMode = kbMode
    wm.kbCursor = maxPos
    wm.kbEditing = false
    wm.kbCaretMode = false
    wm.kbEditPrev = nil
  end
  -- In normal QWERTY mode (no visible caret), always insert & backspace at the end of the text!
  if not wm.kbCaretMode and not wm.kbEditing then
    wm.kbCursor = maxPos
    return maxPos
  end
  local cur = wm.kbCursor or maxPos
  if cur < 1 then cur = 1 end
  if cur > maxPos then cur = maxPos end
  wm.kbCursor = cur
  return cur
end

local function applyCharAt(text, pos, ch)
  local before = pos > 1 and string.sub(text, 1, pos - 1) or ""
  local after  = pos <= #text and string.sub(text, pos + 1) or ""
  return before .. ch .. after
end

local function enterInlineEdit(ctx, wm, kbText, kbLayer, maxLen)
  if not wm then return end
  local cur = clampKbCursor(wm, kbText, ctx.getKb().mode)
  local cs = KB_WHEEL_CHARS[kbLayer] or KB_WHEEL_CHARS[1]
  wm.kbEditPrev = kbText
  wm.kbEditPrevCur = cur
  wm.awaitingPass = false
  if cur > #kbText then
    if #kbText >= maxLen then return end
    local ch = string.sub(cs, 1, 1)
    ctx.setKbText(kbText .. ch)
    wm.kbCursor = #kbText + 1
    wm.kbEditing = true
  else
    local existing = string.sub(kbText, cur, cur)
    local idx = string.find(cs, existing, 1, true)
    if not idx then
      local alt = (kbLayer == 2) and string.upper(existing) or ((kbLayer == 1) and string.lower(existing) or nil)
      if alt and string.find(cs, alt, 1, true) then
        ctx.setKbText(applyCharAt(kbText, cur, alt))
      else
        ctx.setKbText(applyCharAt(kbText, cur, string.sub(cs, 1, 1)))
      end
    end
    wm.kbEditing = true
  end
  playKeyTap(1400, -10)
end

local function syncEditedCharToLayer(ctx, wm, newLayer)
  if not wm or not wm.kbEditing then return end
  local kbText = ctx.getKb().text or ""
  local cur = wm.kbCursor or (#kbText + 1)
  if cur < 1 or cur > #kbText then return end
  local cs = KB_WHEEL_CHARS[newLayer] or KB_WHEEL_CHARS[1]
  local ch = string.sub(kbText, cur, cur)
  if string.find(cs, ch, 1, true) then return end
  local alt = (newLayer == 2) and string.upper(ch) or ((newLayer == 1) and string.lower(ch) or nil)
  if alt and string.find(cs, alt, 1, true) then
    ctx.setKbText(applyCharAt(kbText, cur, alt))
  else
    ctx.setKbText(applyCharAt(kbText, cur, string.sub(cs, 1, 1)))
  end
end

function M.handleKbEvent(ctx, event, touch)
  local kb = ctx.getKb()
  if not kb or not kb.mode then return false end
  local wm = ctx.wifiMgr
  if not wm then return false end
  local kbText = kb.text or ""
  local kbLayer = kb.layer or 1
  local meta = ctx.getKbMeta(kb.mode)
  local maxLen = meta.maxLen or 32
  local cur = clampKbCursor(wm, kbText, kb.mode)

  if event == EVT_VIRTUAL_EXIT then
    if wm.kbEditing then
      if wm.kbEditPrev ~= nil then ctx.setKbText(wm.kbEditPrev) end
      wm.kbCursor = wm.kbEditPrevCur or (#(ctx.getKb().text or "") + 1)
      wm.kbEditing = false
      wm.kbEditPrev = nil
      return true
    elseif wm.kbCaretMode then
      wm.kbCaretMode = false
      return true
    end
    return false
  end

  if (EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE) or (EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE) then
    local step = (EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE) and -1 or 1
    local nxt = ((kbLayer - 1 + step) % 3) + 1
    ctx.setKbLayer(nxt)
    syncEditedCharToLayer(ctx, wm, nxt)
    playKeyTap(1280, -10)
    return true
  end

  if wm.kbEditing then
    if event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      if cur >= 1 and cur <= #kbText then
        local cs = KB_WHEEL_CHARS[kbLayer] or KB_WHEEL_CHARS[1]
        local ch = string.sub(kbText, cur, cur)
        local idx = string.find(cs, ch, 1, true) or 1
        local dir = (event == EVT_VIRTUAL_NEXT) and 1 or -1
        idx = ((idx - 1 + dir) % #cs) + 1
        ctx.setKbText(applyCharAt(kbText, cur, string.sub(cs, idx, idx)))
        wm.kbBlinkAnchor = getTime()
        if (kb.mode == "wifi_pass" or kb.mode == "wifi_manual_pass" or kb.mode == "server_auth") and not wm.kbReveal then
          wm.kbPeekUntil = getTime() + 90
        end
        playKeyTap(1560, -18)
        if wm.kbPaintField then
          wm.kbPaintField()
          wm.kbFastPainted = true
        end
      end
      return true
    elseif event == EVT_VIRTUAL_ENTER then
      wm.kbEditing = false
      wm.kbCaretMode = true
      wm.kbEditPrev = nil
      wm.kbCursor = (cur >= #kbText) and math.min(maxLen, cur + 1) or cur
      wm.kbBlinkAnchor = getTime()
      playKeyTap(1320, -10)
      return true
    end
  elseif wm.kbCaretMode then
    if event == EVT_VIRTUAL_NEXT then
      wm.kbCursor = math.min(maxLen, math.min(#kbText + 1, cur + 1))
      wm.kbBlinkAnchor = getTime()
      playKeyTap(1240, -10)
      if wm.kbPaintField then
        wm.kbPaintField()
        wm.kbFastPainted = true
      end
      return true
    elseif event == EVT_VIRTUAL_PREV then
      wm.kbCursor = math.max(1, cur - 1)
      wm.kbBlinkAnchor = getTime()
      playKeyTap(1160, -10)
      if wm.kbPaintField then
        wm.kbPaintField()
        wm.kbFastPainted = true
      end
      return true
    elseif event == EVT_VIRTUAL_ENTER then
      wm.kbBlinkAnchor = getTime()
      enterInlineEdit(ctx, wm, kbText, kbLayer, maxLen)
      return true
    end
  end
  return false
end

function M.drawSplash(ctx, now)
  local C, P = ctx.C, ctx.prim
  local st = ctx.getNet()
  lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, C.BG)
  ctx.drawBox(76, 32, 328, 208, C.SURF, C.BORD_HI, 10, C.BG)
  lcd.drawFilledRectangle(192, 33, 96, 2, C.ACCENT)
  P.drawSlapRfLogo(240, 68, C.ACCENT, C.ACC_BORD, ctx.wifiMgr)
  lcd.drawText(240, 102, "SlapRF", C.TEXT + CENTER + (DBLSIZE or MIDSIZE))
  local pw = ctx.splashPillW or 168
  ctx.drawPill(240 - math.floor(pw / 2), 146, pw, 24, ctx.splashBadge, C.ACCENT, C.ACC_BG, C.ACC_BORD, C.SURF)
  ctx.drawBox(128, 184, 224, 8, C.SURF3, C.BORDER, 3, C.SURF)
  local fillW = math.max(10, math.min(220, math.floor(220 * math.max(0, now - st.bootTick) / st.splashTicks)))
  lcd.drawFilledRectangle(130, 186, fillW, 4, C.ACCENT)
  P.drawDotsText(240, 202, "Initializing CRSF Radio Link", math.floor(now / 25) % 4, C.MUTED, SMLSIZE, true)
end

function M.drawKeyboard(ctx, now)
  local C, P = ctx.C, ctx.prim
  local kb = ctx.getKb()
  local meta = ctx.getKbMeta(kb.mode)
  local kbText = kb.text or ""
  local kbLayer = kb.layer or 1
  local maxLen = meta.maxLen or 32
  local buttons = ctx.getButtons()

  ctx.addNavBtn(8, 5, 34, 26, "", -1, C.SURF, C.TEXT2, C.BORDER, function()
    ctx.closeKb()
  end, "KB_BACK", true, 6, C.SURF)
  if buttons[#buttons] then buttons[#buttons].isBack = true end
  lcd.drawText(50, P.vcenter(0, 36, P.FH_STD), meta.title, C.TEXT + BOLD)

  local isPass = (kb.mode == "wifi_pass" or kb.mode == "wifi_manual_pass" or kb.mode == "server_auth")
  local wm = ctx.wifiMgr
  local activeInk = C.ACC_INK or C.BG
  local keyPainters = {}
  local keyBtnIdx = {}
  if wm then
    wm.kbKeyPainters = keyPainters
    wm.kbKeyBtnIdx = keyBtnIdx
    wm.kbGetFocus = ctx.getFocus
    wm.kbFastPainted = false
  end

  local function isKeyPressed(keyId)
    return wm ~= nil and (wm.kbActiveUntil or 0) > getTime() and wm.kbActiveKey == keyId
  end

  local function repaintKey(keyId)
    if not keyId then return false end
    local fn = keyPainters[keyId]
    if not fn then return false end
    local idx = keyBtnIdx[keyId] or -1
    fn(ctx.getFocus() == idx)
    return true
  end

  local function markKeyActive(keyId)
    if not wm then return nil end
    local prevKey = wm.kbActiveKey
    wm.kbActiveKey = keyId
    wm.kbActiveUntil = getTime() + 8
    return prevKey
  end

  local cur = clampKbCursor(wm, kbText, kb.mode)
  local editing = (wm and wm.kbEditing == true)
  local caretMode = (wm and wm.kbCaretMode == true)
  local blinkOn = M.kbBlinkOn(wm, now)

  if meta.isSrvIp then
    ctx.addBtn(386, 5, 86, 26, "Auto LAN", C.SURF2, C.TEXT2, C.BORD_HI, function()
      ctx.setKbText("")
      ctx.submitKb()
    end, "KB_AUTO_LAN", true, 6)
    if buttons[#buttons] then buttons[#buttons].skipFirstWheel = true end
  end

  local boxX, boxY, boxH = 6, 40, 36
  local boxW = isPass and 422 or 468
  local maxFieldW = boxW - 18
  local textX0 = 15

  -- Compute proportional character slots on demand (only needed when caret/inline-edit is active or field is tapped)
  local function computeFieldLayout(txt, curPos, nowTick)
    local rev = (not isPass) or (wm and wm.kbReveal == true)
    local peek = isPass and (not rev) and wm and ((wm.kbPeekUntil or 0) > nowTick) and (#txt > 0)
    local dispCh, dispW = {}, {}
    local nSlots = #txt + 1
    for pos = 1, nSlots do
      local isCur = (pos == curPos)
      local ch = ""
      if pos <= #txt then
        if rev or (peek and pos == curPos) or (peek and curPos > #txt and pos == #txt) or ((wm and wm.kbEditing) and isCur) then
          ch = string.sub(txt, pos, pos)
        else
          ch = "*"
        end
      end
      dispCh[pos] = ch
      if ch == "" then
        dispW[pos] = 8
      elseif ch == " " then
        dispW[pos] = 5
      else
        dispW[pos] = math.max(5, P.measureTextW(ch, BOLD, false) + 1)
      end
    end
    local vStart = 1
    local acc = 0
    for pos = curPos, 1, -1 do
      acc = acc + dispW[pos]
      if acc > maxFieldW then
        vStart = math.min(curPos, pos + 1)
        break
      end
    end
    local vX, vW, lPos = {}, {}, vStart - 1
    local cx = textX0
    for pos = vStart, nSlots do
      if pos > vStart and (cx - textX0 + dispW[pos]) > maxFieldW then break end
      vX[pos] = cx
      vW[pos] = dispW[pos]
      cx = cx + dispW[pos]
      lPos = pos
    end
    return dispCh, vStart, lPos, vX, vW
  end

  -- Fast 2-LVGL-op input box content painter for instant touch/wheel typing without redrawing keys
  local function drawStandardFieldText(txt, nowTick)
    if txt == "" then
      lcd.drawText(textX0, P.vcenter(boxY, boxH, P.FH_SML), meta.placeholder, C.MUTED + SMLSIZE)
      return
    end
    local rev = (not isPass) or (wm and wm.kbReveal == true)
    local peek = isPass and (not rev) and wm and ((wm.kbPeekUntil or 0) > nowTick)
    local disp
    if rev then
      disp = txt
    elseif peek then
      disp = (#txt > 1 and string.rep("*", #txt - 1) or "") .. string.sub(txt, #txt, #txt)
    else
      disp = string.rep("*", #txt)
    end
    if P.measureTextW(disp, BOLD, false) > maxFieldW then
      while #disp > 1 and P.measureTextW(disp, BOLD, false) > maxFieldW do
        disp = string.sub(disp, 2)
      end
    end
    lcd.drawText(textX0, P.vcenter(boxY, boxH, P.FH_STD), disp, C.TEXT + BOLD)
  end

  local function drawFieldInterior(txt, nowTick)
    local isEd = (wm and wm.kbEditing == true)
    local isCm = (wm and wm.kbCaretMode == true)
    if not isEd and not isCm then
      drawStandardFieldText(txt, nowTick)
      return
    end
    local curPos = clampKbCursor(wm, txt, ctx.getKb().mode)
    local bOn = M.kbBlinkOn(wm, nowTick)
    if txt ~= "" then
      local dispCh, viewStart, lastPos, visX, visW = computeFieldLayout(txt, curPos, nowTick)
      for pos = viewStart, lastPos do
        local cx = visX[pos]
        local cw = visW[pos]
        local isCur = (pos == curPos)
        local ch = dispCh[pos]
        if isCur and isEd then
          lcd.drawFilledRectangle(cx - 1, boxY + 6, cw + 1, 22, C.ACCENT)
          if ch ~= "" then
            lcd.drawText(cx + math.floor(cw / 2), P.vcenter(boxY, boxH, P.FH_STD), ch, activeInk + CENTER + BOLD)
          end
          if bOn then
            lcd.drawFilledRectangle(cx, boxY + 30, math.max(5, cw - 1), 3, C.ACCENT)
          end
        else
          if ch ~= "" then
            lcd.drawText(cx + math.floor(cw / 2), P.vcenter(boxY, boxH, P.FH_STD), ch, C.TEXT + CENTER + BOLD)
          end
          if isCur and isCm and bOn then
            lcd.drawFilledRectangle(cx, boxY + 29, math.max(5, cw - 1), 3, C.ACCENT)
          end
        end
      end
    else
      if bOn then
        lcd.drawFilledRectangle(textX0, boxY + 29, 8, 3, C.ACCENT)
      end
      lcd.drawText(textX0 + 12, P.vcenter(boxY, boxH, P.FH_SML), meta.placeholder, C.MUTED + SMLSIZE)
    end
  end

  local function paintFieldFast()
    lcd.drawFilledRectangle(boxX + 2, boxY + 2, boxW - 4, boxH - 4, C.BG)
    drawFieldInterior(ctx.getKb().text or "", getTime())
  end
  if wm then wm.kbPaintField = paintFieldFast end

  local focusIdx = ctx.getFocus()
  local fieldIdx = #buttons + 1
  buttons[fieldIdx] = {
    x = boxX, y = boxY, w = boxW, h = boxH,
    label = "KB_FIELD", target = "KB_FIELD",
    bypass = true, instantTouch = true, touchOnly = true, noClickTone = true,
    action = function(touchPt)
      local curTxt = ctx.getKb().text or ""
      local curLayer = ctx.getKb().layer or 1
      local curNow = clampKbCursor(wm, curTxt, ctx.getKb().mode)
      local isEdNow = (wm and wm.kbEditing == true)
      if touchPt and touchPt.x then
        local _, vStart, lPos, vX, vW = computeFieldLayout(curTxt, curNow, getTime())
        local clicked = lPos
        for pos = vStart, lPos do
          if touchPt.x < (vX[pos] + vW[pos]) then clicked = pos; break end
        end
        if clicked < 1 then clicked = 1 end
        if clicked > #curTxt + 1 then clicked = #curTxt + 1 end
        if clicked == curNow then
          if isEdNow then
            wm.kbEditing = false
            wm.kbCaretMode = true
            wm.kbEditPrev = nil
            wm.kbCursor = (curNow >= #curTxt) and math.min(maxLen, curNow + 1) or curNow
          elseif not (wm and wm.kbCaretMode) then
            if wm then wm.kbCaretMode = true; wm.kbCursor = clicked; wm.kbBlinkAnchor = getTime() end
            playKeyTap(1200, -10)
          else
            if wm then wm.kbBlinkAnchor = getTime() end
            enterInlineEdit(ctx, wm, curTxt, curLayer, maxLen)
          end
        else
          if wm then
            wm.kbEditing = false
            wm.kbCaretMode = true
            wm.kbEditPrev = nil
            wm.kbCursor = clicked
            wm.kbBlinkAnchor = getTime()
          end
          playKeyTap(1200, -10)
        end
      else
        if isEdNow then
          wm.kbEditing = false
          wm.kbCaretMode = true
          wm.kbEditPrev = nil
          wm.kbCursor = (curNow >= #curTxt) and math.min(maxLen, curNow + 1) or curNow
          wm.kbBlinkAnchor = getTime()
        elseif not (wm and wm.kbCaretMode) then
          if wm then wm.kbCaretMode = true; wm.kbBlinkAnchor = getTime() end
          playKeyTap(1200, -10)
        else
          if wm then wm.kbBlinkAnchor = getTime() end
          enterInlineEdit(ctx, wm, curTxt, curLayer, maxLen)
        end
      end
    end,
  }
  buttons[fieldIdx].repaint = function(foc)
    P.repaintBoxBorder(boxX, boxY, boxW, boxH, (editing or caretMode or foc) and C.ACCENT or C.BORD_HI, C.BG, C.BG, true)
  end
  ctx.drawBox(boxX, boxY, boxW, boxH, C.BG, (editing or caretMode or focusIdx == fieldIdx) and C.ACCENT or C.BORD_HI, 7, C.BG)
  drawFieldInterior(kbText, now)

  if isPass then
    local revIdx = #buttons + 1
    local function paintReveal(foc)
      local revAct = isKeyPressed("KB_REVEAL")
      local revOn = (wm and wm.kbReveal == true)
      local bg = revAct and C.ACCENT or (revOn and C.ACC_BG or C.SURF2)
      local fg = revAct and activeInk or ((revOn or foc) and C.ACCENT or C.TEXT2)
      local bd = (revAct or foc) and C.ACCENT or (revOn and C.ACC_BORD or C.BORD_HI)
      ctx.drawBox(432, boxY, 42, boxH, bg, bd, 7, C.BG)
      P.drawEyeIcon(453, boxY + math.floor(boxH / 2), fg, revOn)
    end
    keyPainters["KB_REVEAL"] = paintReveal
    keyBtnIdx["KB_REVEAL"] = revIdx
    buttons[revIdx] = {
      x = 432, y = boxY, w = 42, h = boxH,
      label = "KB_REVEAL", target = "KB_REVEAL",
      bypass = true, instantTouch = true, noClickTone = true, skipFirstWheel = true,
      repaint = paintReveal,
      action = function()
        if wm then
          wm.kbReveal = not wm.kbReveal
          wm.kbPeekUntil = 0
        end
        local prevKey = markKeyActive("KB_REVEAL")
        playKeyTap(1280, -10)
        if wm then
          if prevKey and prevKey ~= "KB_REVEAL" then repaintKey(prevKey) end
          repaintKey("KB_REVEAL")
          paintFieldFast()
          wm.kbFastPainted = true
        end
      end,
    }
    paintReveal(focusIdx == revIdx)
  end

  local function finishFastTyping(prevKey, keyId)
    if wm then
      if prevKey and prevKey ~= keyId then repaintKey(prevKey) end
      repaintKey(keyId)
      paintFieldFast()
      wm.kbFastPainted = true
    end
  end

  local function insertOrReplaceChar(ch, keyId, toneFreq)
    local curTxt = ctx.getKb().text or ""
    local cPos = clampKbCursor(wm, curTxt, ctx.getKb().mode)
    if wm then wm.awaitingPass = false; wm.kbBlinkAnchor = getTime() end
    local prevKey = markKeyActive(keyId)
    if wm and wm.kbEditing and cPos <= #curTxt then
      ctx.setKbText(applyCharAt(curTxt, cPos, ch))
      wm.kbEditing = false
      wm.kbEditPrev = nil
      wm.kbCursor = (cPos >= #curTxt) and math.min(maxLen, cPos + 1) or cPos
      if isPass and not wm.kbReveal then wm.kbPeekUntil = getTime() + 90 end
      playKeyTap(toneFreq or 1560, -18)
    elseif #curTxt < maxLen then
      if wm and (wm.kbCaretMode or wm.kbEditing) then
        local before = cPos > 1 and string.sub(curTxt, 1, cPos - 1) or ""
        local after  = cPos <= #curTxt and string.sub(curTxt, cPos) or ""
        ctx.setKbText(before .. ch .. after)
        wm.kbCursor = cPos + 1
      else
        local nextTxt = curTxt .. ch
        ctx.setKbText(nextTxt)
        if wm then wm.kbCursor = #nextTxt + 1 end
      end
      if isPass and wm and not wm.kbReveal then wm.kbPeekUntil = getTime() + 90 end
      playKeyTap(toneFreq or 1560, -18)
      finishFastTyping(prevKey, keyId)
    else
      playKeyTap(720, -12)
      finishFastTyping(prevKey, keyId)
    end
  end

  local function doBackspace()
    local prevKey = markKeyActive("KB_BKSP")
    local curTxt = ctx.getKb().text or ""
    if #curTxt > 0 then
      if wm then
        wm.awaitingPass = false
        wm.kbPeekUntil = 0
      end
      if wm and wm.kbEditing then
        local cPos = clampKbCursor(wm, curTxt, ctx.getKb().mode)
        local delPos = math.min(#curTxt, math.max(1, cPos))
        local nextTxt = (delPos > 1 and string.sub(curTxt, 1, delPos - 1) or "") .. string.sub(curTxt, delPos + 1)
        ctx.setKbText(nextTxt)
        wm.kbEditing = false
        wm.kbEditPrev = nil
        wm.kbCursor = math.max(1, math.min(#nextTxt + 1, delPos))
        wm.kbBlinkAnchor = getTime()
        playKeyTap(940, -14)
      elseif wm and wm.kbCaretMode then
        local cPos = clampKbCursor(wm, curTxt, ctx.getKb().mode)
        if cPos > 1 then
          local delPos = cPos - 1
          local nextTxt = (delPos > 1 and string.sub(curTxt, 1, delPos - 1) or "") .. string.sub(curTxt, delPos + 1)
          ctx.setKbText(nextTxt)
          wm.kbCursor = delPos
          wm.kbBlinkAnchor = getTime()
          playKeyTap(940, -14)
          finishFastTyping(prevKey, "KB_BKSP")
        else
          playKeyTap(720, -12)
          finishFastTyping(prevKey, "KB_BKSP")
        end
      else
        local nextTxt = string.sub(curTxt, 1, #curTxt - 1)
        ctx.setKbText(nextTxt)
        if wm then
          wm.kbCursor = #nextTxt + 1
          wm.kbBlinkAnchor = getTime()
        end
        playKeyTap(940, -14)
        finishFastTyping(prevKey, "KB_BKSP")
      end
    else
      playKeyTap(720, -12)
      finishFastTyping(prevKey, "KB_BKSP")
    end
  end

  -- Helper to register a 1-rect rounded keycap (0 border LVGL ops when unfocused, 4-line border on focus)
  local function addKeyCap(kx, ky, kw, kh, lbl, target, isMod, isLatched, iconKind, iconAccent, instant, ownTone, fn)
    local idx = #buttons + 1
    local baseBg = isLatched and C.ACC_BG or (isMod and C.SURF2 or C.SURF3)
    local baseFg = isLatched and C.ACCENT or (isMod and C.TEXT2 or C.TEXT)
    local cx, cy = kx + math.floor(kw / 2), ky + math.floor(kh / 2)
    local ty = P.vcenter(ky, kh, P.FH_SML)
    local function paint(foc)
      local pressed = isKeyPressed(target)
      local bg = pressed and C.ACCENT or (foc and C.ACC_BG or baseBg)
      local fg = pressed and activeInk or (foc and C.ACCENT or baseFg)
      drawKeyCap(kx, ky, kw, kh, bg, C.BG)
      if foc and not pressed then
        P.repaintBoxBorder(kx, ky, kw, kh, C.ACCENT, C.BG)
      end
      if iconKind == "bksp" then
        P.drawBackspaceIcon(cx, cy, fg)
      elseif iconKind == "enter" then
        drawReturnKeyIcon(P, cx, cy, fg)
      elseif iconKind == "dismiss" then
        drawDismissKbIcon(cx, cy, fg)
      elseif iconKind == "check" then
        local chkCol = pressed and activeInk or ((foc or iconAccent) and C.ACCENT or fg)
        local ct = (pressed and "ink") or "acc"
        if not (P.drawSprite and P.drawSprite("check_" .. ct, cx - 7, cy - 6)) then
          P.drawBtnIcon(cx, cy, "check", chkCol)
        end
      elseif lbl ~= "" then
        lcd.drawText(cx, ty, lbl, fg + CENTER + SMLSIZE)
      end
    end
    keyPainters[target] = paint
    keyBtnIdx[target] = idx
    buttons[idx] = {
      x = kx, y = ky, w = kw, h = kh,
      label = lbl ~= "" and lbl or target, target = target,
      bypass = true, instantTouch = instant, noClickTone = ownTone,
      action = fn,
      repaint = paint,
    }
    paint(focusIdx == idx)
    return idx
  end

  local rows = KB_ROWS[kbLayer] or KB_ROWS[1]
  local kh = 43
  local y1, y2, y3, y4 = 82, 129, 176, 223

  -- Row 1: [1# / abc (42)] + 10 keys (34 each, 3px gap) + [Backspace (53)] = 468px (x=6..474)
  local symLbl = (kbLayer == 3) and "abc" or "1#"
  addKeyCap(6, y1, 42, kh, symLbl, "KB_SYM", true, kbLayer == 3, nil, false, true, true, function()
    markKeyActive("KB_SYM")
    local nxt = (kbLayer == 3) and 1 or 3
    ctx.setKbLayer(nxt)
    syncEditedCharToLayer(ctx, wm, nxt)
    playKeyTap(1280, -10)
  end)
  do
    local r1 = rows[1]
    for c = 1, #r1 do
      local ch = string.sub(r1, c, c)
      local keyId = "KEY_" .. ch
      local kx = 51 + (c - 1) * 37
      addKeyCap(kx, y1, 34, kh, ch, keyId, false, false, nil, false, true, true, function()
        insertOrReplaceChar(ch, keyId, 1560)
      end)
    end
  end
  addKeyCap(421, y1, 53, kh, "", "KB_BKSP", true, false, "bksp", false, true, true, doBackspace)

  -- Row 2: [ABC / abc (59)] + 9 staggered keys (34 each, 3px gap, x=68..398) + [Return (73)] = 468px
  local capsLbl = (kbLayer == 2) and "abc" or "ABC"
  addKeyCap(6, y2, 59, kh, capsLbl, "KB_CAPS", true, kbLayer == 2, nil, false, true, true, function()
    markKeyActive("KB_CAPS")
    local nxt = (kbLayer == 2) and 1 or 2
    ctx.setKbLayer(nxt)
    syncEditedCharToLayer(ctx, wm, nxt)
    playKeyTap(1280, -10)
  end)
  do
    local r2 = rows[2]
    for c = 1, #r2 do
      local ch = string.sub(r2, c, c)
      local keyId = "KEY_" .. ch
      local kx = 68 + (c - 1) * 37
      addKeyCap(kx, y2, 34, kh, ch, keyId, kbLayer == 3, false, nil, false, true, true, function()
        insertOrReplaceChar(ch, keyId, 1560)
      end)
    end
  end
  addKeyCap(401, y2, 73, kh, "", "KB_ENTER", true, false, "enter", false, false, false, function()
    ctx.submitKb()
  end)

  -- Row 3: [_ (37)] [- (37)] + 7 staggered keys (34 each, x=86..342) + [. (41)] [, (41)] [: (41)] = 468px
  do
    local r3 = rows[3]
    local r3X = { 6, 46, 86, 123, 160, 197, 234, 271, 308, 345, 389, 433 }
    local r3W = { 37, 37, 34, 34, 34, 34, 34, 34, 34, 41, 41, 41 }
    for c = 1, #r3 do
      local ch = string.sub(r3, c, c)
      local keyId = "KEY_" .. ch
      local isPunc = (kbLayer == 3) or (c <= 2) or (c >= 10)
      addKeyCap(r3X[c], y3, r3W[c], kh, ch, keyId, isPunc, false, nil, false, true, true, function()
        insertOrReplaceChar(ch, keyId, 1560)
      end)
    end
  end

  -- Row 4 (no left/right caret buttons): [Hide KB (80)] + [Wide Spacebar (296)] + [Confirm Check (84)] = 468px
  addKeyCap(6, y4, 80, kh, "", "KB_CANCEL", true, false, "dismiss", false, false, false, function()
    ctx.closeKb()
  end)
  addKeyCap(90, y4, 296, kh, "", "KB_SPACE", false, false, nil, false, true, true, function()
    insertOrReplaceChar(" ", "KB_SPACE", 1320)
  end)
  local subIdx = addKeyCap(390, y4, 84, kh, "", "KB_SUBMIT", true, false, "check", true, false, false, function()
    ctx.submitKb()
  end)
  if wm then wm.kbSubmitIdx = subIdx end
end

-- Merge an incoming PAGE_BP_WIFI (0x0F) packet without dropping already-shown networks during
-- background/manual scans and while preserving first-seen row order across rescans.
function M.mergeWifiPage(wm, respOff, newTotal, newSavedView, incoming)
  if not wm then return end
  if wm._lastSavedView ~= newSavedView then
    wm._lastSavedView = newSavedView
    wm.stableOrder = {}
    wm.stableMap = {}
  end
  if wm.scanning and (not newSavedView) and (newTotal or 0) == 0 and wm.stableOrder and #wm.stableOrder > 0 then
    return
  end
  if newSavedView then
    wm.offset = respOff or 0
    wm.total = newTotal or 0
    for s = 1, 2 do
      local inc = incoming[s]
      local r = wm.rows[s]
      if r and inc then
        r.present = inc.present; r.secured = inc.secured; r.saved = inc.saved
        r.connected = inc.connected; r.connecting = inc.connecting
        r.rssi = inc.rssi; r.ssid = inc.ssid; r.bpIdx = (respOff or 0) + (s - 1)
      end
    end
    return
  end
  wm.stableOrder = wm.stableOrder or {}
  wm.stableMap = wm.stableMap or {}
  for s = 1, 2 do
    local inc = incoming[s]
    if inc and inc.present and inc.ssid ~= "" then
      if not wm.stableMap[inc.ssid] then
        wm.stableOrder[#wm.stableOrder + 1] = inc.ssid
      end
      wm.stableMap[inc.ssid] = {
        present = true, secured = inc.secured, saved = inc.saved,
        connected = inc.connected, connecting = inc.connecting,
        rssi = inc.rssi, ssid = inc.ssid, bpIdx = (respOff or 0) + (s - 1),
      }
    end
  end
  wm.total = math.max(newTotal or 0, #wm.stableOrder)
  local off = wm.offset or 0
  for s = 1, 2 do
    local r = wm.rows[s]
    local key = wm.stableOrder[off + s]
    local src = key and wm.stableMap[key] or nil
    if r then
      if src then
        r.present = true; r.secured = src.secured; r.saved = src.saved
        r.connected = src.connected; r.connecting = src.connecting
        r.rssi = src.rssi; r.ssid = src.ssid; r.bpIdx = src.bpIdx
      else
        r.present = false; r.secured = false; r.saved = false
        r.connected = false; r.connecting = false
        r.rssi = 0; r.ssid = ""; r.bpIdx = nil
      end
    end
  end
end

local QR_BMP_PATH = "/SCRIPTS/TOOLS/SlapRF/_qr_cache.bmp"

local function u32le(v)
  local n = math.floor(v or 0)
  return string.char(
    bit32.band(n, 0xFF),
    bit32.band(bit32.rshift(n, 8), 0xFF),
    bit32.band(bit32.rshift(n, 16), 0xFF),
    bit32.band(bit32.rshift(n, 24), 0xFF)
  )
end

local function writeQrBmp24(path, mat)
  if not io or not io.open or not io.write or not io.close or not mat then return false end
  local f = io.open(path, "wb")
  if not f then return false end
  local N = mat.n
  local sc = (N <= 25) and 5 or 4
  local W = 148 -- 148 * 3 = 444 (exact multiple of 4 -> 0 row padding bytes!)
  local padL = math.floor((W - N * sc) / 2)
  local padR = W - N * sc - padL
  local padTop = padL
  local padBot = padR
  local rowBytes = W * 3
  local imgBytes = W * rowBytes
  local hdr = "BM" .. u32le(54 + imgBytes) .. "\0\0\0\0" .. u32le(54)
    .. u32le(40) .. u32le(W) .. u32le(W) .. "\1\0\24\0\0\0\0\0"
    .. u32le(imgBytes) .. u32le(2835) .. u32le(2835) .. "\0\0\0\0\0\0\0\0"
  local whtLine = string.rep("\255\255\255", W)
  local leftWht = string.rep("\255\255\255", padL)
  local rightWht = string.rep("\255\255\255", padR)
  local blkMod = string.rep("\0\0\0", sc)
  local whtMod = string.rep("\255\255\255", sc)
  local out = { hdr }
  local oi = 2
  for _ = 1, padBot do out[oi] = whtLine; oi = oi + 1 end
  for r = N - 1, 0, -1 do
    local parts = { leftWht }
    for c = 0, N - 1 do
      parts[c + 2] = mat.get(r, c) and blkMod or whtMod
    end
    parts[N + 2] = rightWht
    local scan = table.concat(parts)
    for _ = 1, sc do out[oi] = scan; oi = oi + 1 end
  end
  for _ = 1, padTop do out[oi] = whtLine; oi = oi + 1 end
  io.write(f, table.concat(out))
  io.close(f)
  return true
end

local function closeQrOverlay(ctx)
  local wm = ctx and ctx.wifiMgr
  local retF = (wm and wm.qrRetFocus and wm.qrRetFocus > 0) and wm.qrRetFocus or 0
  if wm then
    wm.qrOpen = false
    wm.qrMat = nil
    wm.qrSub = nil
    wm.qrState = nil
    wm.qrRetFocus = nil
  end
  if ctx then
    ctx.setFocus(retF)
    if collectgarbage then pcall(collectgarbage, "collect") end
    ctx.triggerPoll()
  end
end

local function ensureQrBmp(wm, cacheKey, rawTarget, isWifi)
  if not wm or not cacheKey or cacheKey == "" then return nil, nil end
  if wm._qrBmpKey == cacheKey and wm._qrBmp then return wm._qrBmp, nil end
  local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/qr.lua", "bt")
  local qm = fn and fn()
  if not qm then return nil, nil end
  local payload = isWifi and qm.wifiPayload(rawTarget, "slaprflink") or rawTarget
  local mat = qm.encode(payload)
  qm, fn = nil, nil
  local bmp = nil
  if Bitmap and Bitmap.open and writeQrBmp24(QR_BMP_PATH, mat) then
    local h = Bitmap.open(QR_BMP_PATH)
    local bw = (h and Bitmap.getSize) and Bitmap.getSize(h) or (h and 148 or 0)
    if h and (bw or 0) > 0 then
      bmp = h
      wm._qrBmp = bmp
      wm._qrBmpKey = cacheKey
    end
  end
  if collectgarbage then pcall(collectgarbage, "collect") end
  return bmp, (bmp == nil) and mat or nil
end

function M.warmPortalQr(wm)
  if not wm or not wm.portalOpen or not wm._qrWarm then return end
  local url = wm._qrWarm
  wm._qrWarm = nil
  ensureQrBmp(wm, url, url, false)
end

local function openQrOverlay(ctx, rawTarget, subtitle, qrState, isWifi, retBtnIdx)
  local wm = ctx and ctx.wifiMgr
  if not wm then return end
  wm._qrWarm = nil
  local cacheKey = isWifi and ("W:" .. tostring(rawTarget or "")) or tostring(rawTarget or "")
  local bmp, mat = ensureQrBmp(wm, cacheKey, rawTarget, isWifi)
  if not bmp and not mat then return end
  wm.qrOpen = true
  wm.qrMat = mat
  wm.qrSub = subtitle
  wm.qrState = qrState
  wm.qrRetFocus = retBtnIdx or ctx.getFocus()
  ctx.setFocus(1)
  ctx.triggerPoll()
end

local function drawQrOverlay(ctx)
  local C = ctx.C
  local wm = ctx.wifiMgr
  local buttons = ctx.getButtons()
  for i = #buttons, 1, -1 do buttons[i] = nil end
  lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, C.BG, 4)
  local mx, my, mw, mh = 124, 24, 232, 224
  ctx.drawBox(mx, my, mw, mh, C.SURF, C.BORD_HI, 10, C.BG)
  local qx, qy = 166, 40
  if wm._qrBmp and lcd.drawBitmap then
    lcd.drawBitmap(wm._qrBmp, qx, qy)
  elseif wm.qrMat then
    local mat = wm.qrMat
    local N = mat.n
    local sc = (N <= 25) and 5 or 4
    local pad = math.floor((148 - N * sc) / 2)
    local white = lcd.RGB and lcd.RGB(255, 255, 255) or C.TEXT
    local black = lcd.RGB and lcd.RGB(0, 0, 0) or C.BG
    lcd.drawFilledRectangle(qx, qy, 148, 148, white)
    for r = 0, N - 1 do
      local c = 0
      while c < N do
        if mat.get(r, c) then
          local c0 = c; c = c + 1
          while c < N and mat.get(r, c) do c = c + 1 end
          lcd.drawFilledRectangle(qx + pad + c0 * sc, qy + pad + r * sc, (c - c0) * sc, sc, black)
        else c = c + 1 end
      end
    end
  end
  local subCol = C.ACCENT + CENTER + SMLSIZE
  if wm.qrState ~= 1 then
    subCol = C.TEXT + CENTER + BOLD
  end
  lcd.drawText(240, 204, ctx.clipStr(wm.qrSub or "", 26), subCol)
  buttons[1] = {
    x = 0, y = 0, w = LCD_W, h = LCD_H,
    label = "CLOSE QR", target = "QR_DISMISS",
    bypass = true,
    action = function() closeQrOverlay(ctx) end,
  }
  ctx.setFocus(1)
end

function M.drawWebPortal(ctx, now)
  local C, P = ctx.C, ctx.prim
  local wm = ctx.wifiMgr
  local st = ctx.getNet()
  local buttons = ctx.getButtons()
  wm._inApMode = false

  local function closePortal()
    closeQrOverlay(ctx)
    wm._qrWarm = nil
    wm.portalOpen = false
    ctx.setFocus(0)
    ctx.triggerPoll()
  end

  local wifiConn = (st.bpWifiState == 1) and (st.bpIp ~= nil) and (st.bpIp ~= "") and (st.bpIp ~= "0.0.0.0")
  if wm.qrOpen and (wm.qrState ~= 1 or not wifiConn) then
    closeQrOverlay(ctx)
  end

  ctx.addNavBtn(8, 5, 34, 26, "", -1, C.SURF, C.TEXT2, C.BORDER, closePortal, "PORTAL_BACK", true, 6, C.SURF)
  if buttons[#buttons] then buttons[#buttons].isBack = true end
  lcd.drawText(50, P.vcenter(0, 36, P.FH_STD), "Backpack Web Portal", C.TEXT + BOLD)

  if wifiConn then
    ctx.drawPill(356, 6, 116, 24, "ON WI-FI", C.GOOD, C.GOOD_BG, C.GOOD_BORD, C.SURF)
    ctx.drawBox(16, 48, 448, 134, C.SURF, C.GOOD_BORD, 8)
    lcd.drawFilledRectangle(24, 58, 3, 114, C.GOOD)
    lcd.drawText(36, 56, "OPEN PORTAL ON YOUR NETWORK", C.TEXT + BOLD)
    local ssidLbl = (st.bpSsid and st.bpSsid ~= "") and ctx.clipStr(st.bpSsid, 20) or "your 2.4 GHz Wi-Fi"
    lcd.drawText(36, 78, "Open either address in a browser on " .. ssidLbl .. ":", C.MUTED + SMLSIZE)
    local portalAddr = (st.bpMdns and st.bpMdns ~= "") and ("http://" .. st.bpMdns) or ("http://" .. st.bpIp)
    lcd.drawText(36, 104, "Address:", C.MUTED + SMLSIZE)
    lcd.drawText(132, 104, portalAddr, C.ACCENT + SMLSIZE)
    lcd.drawText(36, 126, "Radio IP:", C.MUTED + SMLSIZE)
    lcd.drawText(132, 126, "http://" .. st.bpIp, C.TEXT + SMLSIZE)
    lcd.drawText(36, 148, "Wi-Fi:", C.MUTED + SMLSIZE)
    lcd.drawText(132, 148, (st.bpSsid and st.bpSsid ~= "") and ctx.clipStr(st.bpSsid, 24) or "Connected", C.TEXT2 + SMLSIZE)

    if not wm.qrOpen and ctx.getFocus() == 0 then ctx.setFocus(#buttons + 1) end
    ctx.addIconBtn(16, 194, 286, 42, "START HOTSPOT", "pulse", C.ACCENT, C.SURF2, C.TEXT, C.BORD_HI, function()
      closeQrOverlay(ctx)
      ctx.sendBpCmd(ctx.CMD_BP_START_AP or 0x0E, 0, 0, "Starting backpack hotspot...")
    end, "PORTAL_START_AP", true, 7)
    local portalUrl = "http://" .. st.bpIp .. "/"
    if not wm.qrOpen and wm._qrBmpKey ~= portalUrl then
      wm._qrWarm = portalUrl
    else
      wm._qrWarm = nil
    end
    local pQrIdx = #buttons + 1
    ctx.addBtn(312, 194, 152, 42, "QR CODE", C.SURF2, C.TEXT, C.BORD_HI, function()
      openQrOverlay(ctx, portalUrl, "http://" .. st.bpIp, 1, false, pQrIdx)
    end, "PORTAL_QR", true, 7)
  else
    wm._qrWarm = nil
    ctx.drawPill(356, 6, 116, 24, "OFFLINE", C.TEXT2, C.SURF2, C.BORD_HI, C.SURF)
    ctx.drawBox(16, 48, 448, 134, C.SURF, C.BORDER, 8)
    lcd.drawFilledRectangle(24, 58, 3, 114, C.ACCENT)
    lcd.drawText(36, 56, "NO WI-FI NETWORK CONNECTED", C.TEXT + BOLD)
    lcd.drawText(36, 82, "Start a Hotspot to connect your phone or computer", C.TEXT2 + SMLSIZE)
    lcd.drawText(36, 104, "directly to this radio and open the Web Portal at:", C.TEXT2 + SMLSIZE)
    lcd.drawText(36, 134, "http://10.0.0.1", C.ACCENT + BOLD)

    if ctx.getFocus() == 0 then ctx.setFocus(#buttons + 1) end
    ctx.addIconBtn(16, 194, 448, 42, "START HOTSPOT", "pulse", C.ACCENT, C.SURF2, C.TEXT, C.BORD_HI, function()
      ctx.sendBpCmd(ctx.CMD_BP_START_AP or 0x0E, 0, 0, "Starting backpack hotspot...")
    end, "PORTAL_START_AP", true, 7)
  end

  lcd.drawFilledRectangle(0, 248, LCD_W, 24, C.SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C.BORDER)
  local foot = (st.toastMsg ~= "" and now < (st.toastUntil or 0)) and st.toastMsg
    or (wifiConn and "Open address in a browser, or tap START HOTSPOT  |  RTN goes back"
      or "Tap START HOTSPOT to enable SlapRF Link Wi-Fi AP  |  RTN goes back")
  lcd.drawText(12, P.vcenter(248, 24, P.FH_SML), foot, ((now < (st.toastUntil or 0)) and C.ACCENT or C.MUTED) + SMLSIZE)

  if wm.qrOpen then
    drawQrOverlay(ctx)
  end
end

function M.drawWifiManager(ctx, now)
  local C, P = ctx.C, ctx.prim
  local wm = ctx.wifiMgr
  local st = ctx.getNet()
  wm._inApMode = false
  if wm.qrOpen and not wm.portalOpen then
    closeQrOverlay(ctx)
  end
  if ctx.getKb().mode then
    wm.srvIpOpen = false
    M.drawKeyboard(ctx, now)
    return
  end
  if wm.portalOpen then
    M.drawWebPortal(ctx, now)
    return
  end
  wm._qrWarm = nil

  local phase = math.floor(now / 28) % 4
  local popupOpen = (wm.moreOpen == true) or (wm.srvIpOpen == true)
  local savedPopupFocus = tonumber(ctx.getFocus()) or 0
  if popupOpen then
    ctx.setFocus(-1)
  end
  if not wm.startup then
    ctx.addNavBtn(8, 5, 34, 26, "", -1, C.SURF, C.TEXT2, C.BORDER, function()
      wm.open = false
      wm.moreOpen = false
      wm.srvIpOpen = false
      wm.portalOpen = false
      wm.autoClose = false
      wm.joinPhase = 0
      wm.listActive = false
      ctx.setFocus(0)
      ctx.triggerPoll()
    end, "WIFI_BACK", true, 6, C.SURF)
    lcd.drawText(50, P.vcenter(0, 36, P.FH_STD), wm.savedView and "Saved Wi-Fi Networks" or "Join 2.4 GHz Wi-Fi", C.TEXT + BOLD)
  else
    lcd.drawText(12, P.vcenter(0, 36, P.FH_STD), wm.savedView and "Saved Wi-Fi (1/3)" or "Connect to Wi-Fi (1/3)", C.TEXT + BOLD)
  end

  if wm.joinPhase == 1 or wm.joinPhase == 2 then
    local joined = (wm.joinPhase == 2)
    local ssidDisp = (wm.joinSsid ~= "" and wm.joinSsid) or (st.bpSsid ~= "" and st.bpSsid) or "Wi-Fi"
    ctx.drawPill(344, 6, 128, 24, joined and "CONNECTED" or "CONNECTING", joined and C.GOOD or C.WARN, joined and C.GOOD_BG or C.WARN_BG, joined and C.GOOD_BORD or C.BORD_SEC, C.SURF)
    ctx.drawBox(24, 52, LCD_W - 48, 134, C.SURF, joined and C.GOOD_BORD or C.BORD_SEC, 8)
    lcd.drawFilledRectangle(32, 62, 3, 114, joined and C.GOOD or C.WARN)
    if joined then
      lcd.drawText(46, 60, "WI-FI CONNECTED", C.GOOD + BOLD)
      lcd.drawText(46, 90, "Network:  " .. ctx.clipStr(ssidDisp, 22), C.TEXT + BOLD)
      local ipLine = "Radio IP: " .. (st.bpIp ~= "0.0.0.0" and st.bpIp or "Assigned")
        .. (wm.serverKnown and "  |  SlapRF Server Found" or "  |  Scanning SlapRF...")
      lcd.drawText(46, 120, ipLine, C.TEXT2 + SMLSIZE)
      lcd.drawText(46, 146, wm.serverKnown and "Ready to launch SlapRF setup." or "Discovering SlapRF server on local network...", C.MUTED + SMLSIZE)
      ctx.addIconBtn(24, 198, LCD_W - 48, 40, "CONTINUE", "check", C.GOOD, C.GOOD_BG, C.TEXT, C.GOOD_BORD, function()
        local wasStartup = wm.startup
        wm.open = false
        wm.startup = false
        wm.moreOpen = false
        wm.srvIpOpen = false
        wm.portalOpen = false
        wm.autoClose = false
        wm.joinPhase = 0
        wm.listActive = false
        ctx.closeKb()
        if wasStartup and ctx.onWifiStartupDone then ctx.onWifiStartupDone() end
        ctx.triggerPoll()
      end, "WIFI_CONTINUE", true, 7)
    else
      P.drawDotsText(140, 62, "CONNECTING TO WI-FI", phase, C.WARN, BOLD, false)
      lcd.drawText(46, 94, "Network:  " .. ctx.clipStr(ssidDisp, 22), C.TEXT + BOLD)
      lcd.drawText(46, 124, "Authenticating with 2.4 GHz access point and requesting DHCP...", C.TEXT2 + SMLSIZE)
      lcd.drawText(46, 150, "Credentials are saved automatically to the radio backpack.", C.MUTED + SMLSIZE)
      ctx.addBtn(24, 198, LCD_W - 48, 40, "CANCEL", C.SURF2, C.TEXT2, C.BORDER, function()
        wm.joinPhase = 0
        wm.autoClose = false
        ctx.triggerPoll()
      end, "WIFI_JOIN_CANCEL", true, 7)
    end
    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C.SURF)
    lcd.drawFilledRectangle(0, 248, LCD_W, 1, C.BORDER)
    lcd.drawText(12, P.vcenter(248, 24, P.FH_SML), joined and "Wi-Fi link verified - press ENTER or tap CONTINUE to proceed" or "Joining selected 2.4 GHz Wi-Fi network...", (joined and C.GOOD or C.MUTED) + SMLSIZE)
    return
  end

  if wm.scanning then
    ctx.drawDotsPill(366, 6, 106, 24, "SCANNING", phase, C.WARN, C.WARN_BG, C.BORD_SEC, C.SURF)
  end

  local listY = 48
  local rowH = 60
  local rowStep = 66

  local buttons = ctx.getButtons()
  local focusIdx = popupOpen and -1 or (tonumber(ctx.getFocus()) or 0)
  local hasRows = wm.rows[1] and wm.rows[1].present and wm.rows[1].ssid ~= ""
  local isFreshScan = wm.scanning and (not wm.savedView) and (not hasRows)
  if not hasRows then
    wm.listActive = false
    wm.enterListFocus = false
  end
  local hasBar = (not isFreshScan) and ((wm.total or 0) > 2)
  local listW = hasBar and 452 or (LCD_W - 16)
  wm.rowFirstBtn = 0
  wm.rowLastBtn = 0
  wm.listBoxBtn = 0
  if hasRows and not wm.listActive then
    local boxIdx = #buttons + 1
    local frameH = (((wm.total or 0) == 1) and rowH or (rowStep + rowH)) + 4
    wm.listBoxBtn = boxIdx
    buttons[boxIdx] = {
      x = 6, y = listY - 2, w = listW + 4, h = frameH,
      label = "WI-FI LIST", target = "WIFI_LIST", bypass = true,
      wheelOnly = true,
      action = function()
        wm.listActive = true
        wm.enterListFocus = true
      end,
      repaint = function(foc)
        local c = foc and C.ACCENT or C.BG
        lcd.drawRectangle(6, listY - 2, listW + 4, frameH, c)
        lcd.drawRectangle(7, listY - 1, listW + 2, frameH - 2, c)
      end,
    }
    if (not popupOpen) and (focusIdx == 0 or wm.refocusList) then
      wm.refocusList = false
      ctx.setFocus(boxIdx)
      focusIdx = boxIdx
    end
  elseif not popupOpen and wm.refocusList then
    wm.refocusList = false
  end

  local rowTouchOnly = hasRows and (not wm.listActive)
  local rowInList = hasRows and wm.listActive
  for s = 1, 2 do
    local r = wm.rows[s]
    local cy = listY + (s - 1) * rowStep
    if (not isFreshScan) and r.present and r.ssid ~= "" then
      local hasForget = wm.savedView
      local hasEditLock = wm.savedView and r.secured
      local cardW = listW
      local rightActionsW = (hasForget and 36 or 0) + (hasEditLock and 36 or 0)
      local rowHitW = cardW - (rightActionsW > 0 and (rightActionsW + 6) or 0)
      local idx = #buttons + 1
      if wm.rowFirstBtn == 0 then wm.rowFirstBtn = idx end
      wm.rowLastBtn = idx
      local defBarCol = r.saved and C.BORD_HI or C.BORDER
      local barPadY = 10
      local barH = rowH - barPadY * 2
      buttons[idx] = {
        x = 8, y = cy, w = rowHitW, h = rowH,
        label = r.ssid, target = "WIFI_ROW_" .. tostring(s), bypass = true,
        isWifiRow = true, rowPos = s,
        touchOnly = rowTouchOnly, inActiveList = rowInList,
        action = function() ctx.selectWifiRow(s, false) end,
        repaint = function(foc)
          P.repaintBoxBorder(8, cy, cardW, rowH, foc and C.ACCENT or C.BORDER, C.BG)
          lcd.drawFilledRectangle(14, cy + barPadY, 3, barH, foc and C.ACCENT or defBarCol)
        end,
      }
      if (not popupOpen) and wm.enterListFocus and wm.listActive and s == 1 then
        wm.enterListFocus = false
        ctx.setFocus(idx)
        focusIdx = idx
      end
      local isRowFocused = (not popupOpen) and wm.listActive and (focusIdx == idx)
      local rowBg = C.SURF
      local bCol = isRowFocused and C.ACCENT or C.BORDER
      ctx.drawBox(8, cy, cardW, rowH, rowBg, bCol, 8)
      local barCol = isRowFocused and C.ACCENT or defBarCol
      lcd.drawFilledRectangle(14, cy + barPadY, 3, barH, barCol)
      lcd.drawText(24, cy + 10, ctx.clipStr(r.ssid, hasForget and 16 or 20), C.TEXT + BOLD)
      local sigTxt = (r.rssi or 0) > 0 and ("-" .. tostring(r.rssi) .. " dBm") or "Out of range"
      local secTxt = r.secured and (r.saved and "Saved WPA2" or "Protected WPA2") or "Open Network"
      lcd.drawText(24, cy + 34, sigTxt .. "  |  " .. secTxt, C.MUTED + SMLSIZE)

      local pCol = r.connected and C.GOOD or (r.connecting and C.WARN or C.TEXT2)
      local pBg  = r.connected and C.GOOD_BG or (r.connecting and C.WARN_BG or C.SURF2)
      local pBrd = r.connected and C.GOOD_BORD or (r.connecting and C.BORD_SEC or C.BORDER)
      local pillRight = 8 + cardW - (rightActionsW > 0 and (rightActionsW + 10) or (r.secured and 34 or 10))
      local pillY = cy + math.floor((rowH - 22) / 2)
      if r.connecting and not r.connected then
        ctx.drawDotsPill(pillRight - 84, pillY, 84, 22, "JOINING", phase, pCol, pBg, pBrd, rowBg)
      elseif r.connected then
        ctx.drawPill(pillRight - 76, pillY, 76, 22, "ACTIVE", pCol, pBg, pBrd, rowBg)
      elseif r.saved then
        ctx.drawPill(pillRight - 72, pillY, 72, 22, "SAVED", pCol, pBg, pBrd, rowBg)
      elseif not r.secured then
        ctx.drawPill(pillRight - 62, pillY, 62, 22, "OPEN", C.MUTED, C.SURF2, C.BORDER, rowBg)
      end

      local nextRightX = 8 + cardW - 6
      local auxY = cy + math.floor((rowH - 32) / 2)
      if hasForget then
        local tx = nextRightX - 30
        local ty = auxY
        local absIdx = wm.offset + (s - 1)
        local rowSsid = r.ssid
        local tIdx = #buttons + 1
        local function paintForget(tFoc)
          ctx.drawBox(tx, ty, 30, 32, tFoc and C.SURF3 or C.SURF2, tFoc and C.ACCENT or C.BORDER, 6, rowBg)
          P.drawTrashIcon(tx + 15, ty + 16, tFoc and C.TEXT or C.TEXT2)
        end
        buttons[tIdx] = {
          x = tx, y = ty, w = 30, h = 32,
          label = "FORGET " .. rowSsid, target = "WIFI_FORGET_" .. tostring(s), bypass = true,
          isWifiAux = true, rowPos = s,
          touchOnly = rowTouchOnly, inActiveList = rowInList,
          action = function()
            ctx.sendBpCmd(ctx.CMD_BP_WIFI_FORGET, absIdx, 0, "Forgot " .. ctx.clipStr(rowSsid, 12))
          end,
          repaint = paintForget,
        }
        wm.rowLastBtn = tIdx
        paintForget(wm.listActive and (focusIdx == tIdx))
        nextRightX = tx - 6
      end

      if hasEditLock then
        local lx = nextRightX - 30
        local ly = auxY
        local lIdx = #buttons + 1
        local function paintLock(lFoc)
          ctx.drawBox(lx, ly, 30, 32, lFoc and C.SURF3 or C.SURF2, lFoc and C.ACCENT or C.BORDER, 6, rowBg)
          P.drawLockIcon(lx + 15, ly + 16, lFoc and C.TEXT or C.TEXT2)
        end
        buttons[lIdx] = {
          x = lx, y = ly, w = 30, h = 32,
          label = "PASSWORD " .. r.ssid, target = "WIFI_LOCK_" .. tostring(s), bypass = true,
          isWifiAux = true, rowPos = s,
          touchOnly = rowTouchOnly, inActiveList = rowInList,
          action = function() ctx.selectWifiRow(s, true) end,
          repaint = paintLock,
        }
        wm.rowLastBtn = lIdx
        paintLock(wm.listActive and (focusIdx == lIdx))
      elseif r.secured then
        P.drawLockIcon(8 + cardW - 18, cy + math.floor(rowH / 2), C.TEXT2)
      end
    elseif s == 1 then
      ctx.drawBox(8, cy, listW, rowH, C.SURF, C.BORDER, 8)
      if wm.scanning then
        P.drawDotsText(140, P.vcenter(cy, rowH, P.FH_SML), "Scanning 2.4 GHz Wi-Fi networks", phase, C.MUTED, SMLSIZE, true)
      else
        local emptyMsg = wm.savedView and "No saved Wi-Fi networks yet" or "No 2.4 GHz networks found - tap SCAN"
        lcd.drawText(18, P.vcenter(cy, rowH, P.FH_SML), emptyMsg, C.MUTED + SMLSIZE)
      end
    end
  end

  if (not popupOpen) and hasRows and not wm.listActive and (wm.listBoxBtn or 0) > 0 and focusIdx == wm.listBoxBtn then
    local frameH = (((wm.total or 0) == 1) and rowH or (rowStep + rowH)) + 4
    lcd.drawRectangle(6, listY - 2, listW + 4, frameH, C.ACCENT)
    lcd.drawRectangle(7, listY - 1, listW + 2, frameH - 2, C.ACCENT)
  end

  if hasBar then
    local bx, by, bw, bh = 467, listY, 4, rowStep + rowH
    lcd.drawFilledRectangle(bx, by, bw, bh, C.SURF)
    local maxSc = math.max(1, wm.total - 2)
    local sc = math.min(maxSc, wm.offset or 0)
    local thumbH = math.max(24, math.floor((bh - 2) * 2 / wm.total))
    local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * sc / maxSc)
    lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, wm.listActive and C.BORD_HI or C.BORDER)
  end

  local btnY, btnH = 194, 42
  local svLbl = wm.savedView and "SCAN LIST" or ("SAVED (" .. tostring(wm.savedCount or 0) .. ")")
  ctx.addIconBtn(8, btnY, 148, btnH, "SCAN", "refresh", C.ACCENT, C.SURF2, C.TEXT, C.BORD_HI, function()
    wm.savedView = false
    wm.scanning = true
    ctx.sendBpCmd(ctx.CMD_BP_WIFI_SCAN, 0, 0, nil)
  end, "WIFI_RESCAN", true, 7)
  ctx.addBtn(166, btnY, 148, btnH, svLbl, wm.savedView and C.SURF3 or C.SURF2, C.TEXT, wm.savedView and C.ACC_BORD or C.BORD_HI, function()
    wm.savedView = not wm.savedView
    wm.offset = 0
    wm.stableOrder = {}
    wm.stableMap = {}
    wm.listActive = false
    ctx.setFocus(0)
    ctx.sendBpCmd(ctx.CMD_BP_WIFI_SCAN, wm.savedView and 1 or 0, 0, nil)
  end, "WIFI_TOGGLE_SAVED", true, 7)
  local moreBtnIdx = #buttons + 1
  ctx.addBtn(324, btnY, 148, btnH, "MORE", C.SURF2, C.TEXT, C.BORD_HI, function()
    wm.bgFocus = moreBtnIdx
    wm.moreOpen = true
    wm.srvIpOpen = false
    wm.moreFocus = 1
    ctx.setFocus(1)
    ctx.triggerPoll()
  end, "WIFI_MORE", true, 7)

  lcd.drawFilledRectangle(0, 248, LCD_W, 24, C.SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C.BORDER)
  local toastOn = (st.toastMsg ~= "" and now < (st.toastUntil or 0))
  local wTot = wm.total or 0
  local wOff = wm.offset or 0
  local foot = toastOn and st.toastMsg
    or (wTot > 0 and string.format("Showing %d-%d of %d  |  %s", wOff + 1, math.min(wTot, wOff + 2), wTot, wm.listActive and "ENTER select  |  RTN exit list" or "ENTER list to scroll")
      or "Select a 2.4 GHz Wi-Fi network or tap MORE")
  lcd.drawText(12, P.vcenter(248, 24, P.FH_SML), foot, (toastOn and C.ACCENT or C.MUTED) + SMLSIZE)

  if popupOpen then
    ctx.setFocus(savedPopupFocus)
  end
  if wm.moreOpen then
    for i = #buttons, 1, -1 do buttons[i] = nil end
    lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, C.BG, 4)
    local mx, my, mw, mh = 84, 48, 312, 168
    ctx.drawBox(mx, my, mw, mh, C.SURF, C.BORD_HI, 8, C.BG)
    local fNow = tonumber(ctx.getFocus()) or 0
    local mf = (fNow >= 1 and fNow <= 3) and fNow or (tonumber(wm.moreFocus) or 1)
    if mf < 1 or mf > 3 then mf = 1 end
    wm.moreFocus = mf
    ctx.setFocus(mf)
    ctx.addBtn(96, 60, 288, 44, "Hidden / Manual SSID", C.SURF2, C.TEXT, C.BORD_HI, function()
      wm.moreOpen = false
      ctx.openKb("wifi_ssid", "")
    end, "WIFI_MANUAL", true, 7, C.SURF)
    ctx.addBtn(96, 110, 288, 44, "SlapRF Server IP", C.SURF2, C.TEXT, C.BORD_HI, function()
      wm.moreOpen = false
      wm.srvIpOpen = true
      wm.srvIpFocus = 1
      ctx.setFocus(1)
      ctx.triggerPoll()
    end, "WIFI_SERVER_IP", true, 7, C.SURF)
    ctx.addBtn(96, 160, 288, 44, "Backpack Web Portal", C.SURF2, C.TEXT, C.BORD_HI, function()
      wm.moreOpen = false
      wm.portalOpen = true
      wm.listActive = false
      ctx.setFocus(0)
      ctx.triggerPoll()
    end, "WIFI_PORTAL", true, 7, C.SURF)
    local function dismissMore()
      wm.moreOpen = false
      ctx.setFocus(wm.bgFocus or 0)
      ctx.triggerPoll()
    end
    local bdZones = {
      { 0, 0, LCD_W, my },
      { 0, my + mh, LCD_W, LCD_H - (my + mh) },
      { 0, my, mx, mh },
      { mx + mw, my, LCD_W - (mx + mw), mh },
    }
    for i = 1, 4 do
      local z = bdZones[i]
      buttons[#buttons + 1] = {
        x = z[1], y = z[2], w = z[3], h = z[4],
        label = "CLOSE", target = "WIFI_MORE_BACKDROP",
        bypass = true, touchOnly = true, action = dismissMore,
      }
    end
  elseif wm.srvIpOpen then
    for i = #buttons, 1, -1 do buttons[i] = nil end
    lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, C.BG, 4)
    local mx, my, mw, mh = 84, 74, 312, 118
    ctx.drawBox(mx, my, mw, mh, C.SURF, C.BORD_HI, 8, C.BG)
    local fNow = tonumber(ctx.getFocus()) or 0
    local sf = (fNow >= 1 and fNow <= 2) and fNow or (tonumber(wm.srvIpFocus) or 1)
    if sf < 1 or sf > 2 then sf = 1 end
    wm.srvIpFocus = sf
    ctx.setFocus(sf)
    local manHost = bit32.btest(st.bpFlags or 0, 0x20)
    local function pickAuto()
      wm.srvIpOpen = false
      wm.moreOpen = false
      ctx.setFocus(0)
      ctx.openKb("server_ip", "")
      ctx.submitKb()
      ctx.triggerPoll()
    end
    local function pickManual()
      wm.srvIpOpen = false
      ctx.openKb("server_ip", manHost and (st.bpServerIp or "") or "")
    end
    if not manHost then
      ctx.addIconBtn(96, 86, 288, 44, "Auto Discover", "check", C.GOOD, C.GOOD_BG, C.TEXT, C.GOOD_BORD, pickAuto, "WIFI_SRV_AUTO", true, 7, C.SURF)
    else
      ctx.addBtn(96, 86, 288, 44, "Auto Discover", C.SURF2, C.TEXT, C.BORD_HI, pickAuto, "WIFI_SRV_AUTO", true, 7, C.SURF)
    end
    if manHost then
      ctx.addIconBtn(96, 136, 288, 44, "Manual IP", "check", C.GOOD, C.GOOD_BG, C.TEXT, C.GOOD_BORD, pickManual, "WIFI_SRV_MANUAL", true, 7, C.SURF)
    else
      ctx.addBtn(96, 136, 288, 44, "Manual IP", C.SURF2, C.TEXT, C.BORD_HI, pickManual, "WIFI_SRV_MANUAL", true, 7, C.SURF)
    end
    local function dismissSrvIp()
      wm.srvIpOpen = false
      ctx.setFocus(wm.bgFocus or 0)
      ctx.triggerPoll()
    end
    local bdZones = {
      { 0, 0, LCD_W, my },
      { 0, my + mh, LCD_W, LCD_H - (my + mh) },
      { 0, my, mx, mh },
      { mx + mw, my, LCD_W - (mx + mw), mh },
    }
    for i = 1, 4 do
      local z = bdZones[i]
      buttons[#buttons + 1] = {
        x = z[1], y = z[2], w = z[3], h = z[4],
        label = "CLOSE", target = "WIFI_SRVIP_BACKDROP",
        bypass = true, touchOnly = true, action = dismissSrvIp,
      }
    end
  end
end

function M.cycleWheel(buttons, focusIdx, event, listOnly)
  focusIdx = tonumber(focusIdx) or 0
  if #buttons == 0 then return focusIdx end
  local eligible = {}
  for i = 1, #buttons do
    local b = buttons[i]
    if listOnly then
      if b.inActiveList then eligible[#eligible + 1] = i end
    else
      if not b.touchOnly then eligible[#eligible + 1] = i end
    end
  end
  if #eligible == 0 then return 0 end
  local pos = 0
  for k = 1, #eligible do
    if eligible[k] == focusIdx then pos = k; break end
  end
  if event == EVT_VIRTUAL_NEXT then
    if pos == 0 then
      -- First wheel step lands on the first content control, not the header Back/aux button
      for k = 1, #eligible do
        local eb = buttons[eligible[k]]
        if not eb.isBack and not eb.skipFirstWheel then return eligible[k] end
      end
      return eligible[1]
    end
    if listOnly then
      return eligible[math.min(#eligible, pos + 1)]
    end
    return eligible[(pos % #eligible) + 1]
  elseif event == EVT_VIRTUAL_PREV then
    if pos == 0 then return eligible[#eligible] end
    if listOnly then
      return eligible[math.max(1, pos - 1)]
    end
    return eligible[((pos - 2 + #eligible) % #eligible) + 1]
  end
  return focusIdx
end

function M.handleWifiEvent(ctx, event, touch)
  local wm = ctx.wifiMgr
  if not wm or not wm.open or ctx.getKb().mode or (wm.joinPhase or 0) > 0 then return false end
  local netSt = ctx.getNet and ctx.getNet() or nil
  if netSt and netSt.bpWifiState == 2 then return false end
  if wm.srvIpOpen then
    if event == EVT_VIRTUAL_EXIT then
      wm.srvIpOpen = false
      wm.moreOpen = true
      wm.moreFocus = 2
      ctx.setFocus(2)
      ctx.triggerPoll()
      return true
    elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      local nxt = M.cycleWheel(ctx.getButtons(), ctx.getFocus(), event, false)
      wm.srvIpFocus = nxt
      ctx.setFocus(nxt)
      return true
    elseif event == EVT_VIRTUAL_ENTER then
      local btns = ctx.getButtons()
      local f = tonumber(ctx.getFocus()) or 1
      local b = btns[(f >= 1 and f <= 2) and f or 1]
      if b and b.action then
        if ctx.prim and ctx.prim.fire then ctx.prim.fire(b) else b.action() end
      end
      ctx.triggerPoll()
      return true
    end
    return false
  end
  if wm.moreOpen then
    if event == EVT_VIRTUAL_EXIT then
      wm.moreOpen = false
      ctx.setFocus(wm.bgFocus or 0)
      ctx.triggerPoll()
      return true
    elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      local nxt = M.cycleWheel(ctx.getButtons(), ctx.getFocus(), event, false)
      wm.moreFocus = nxt
      ctx.setFocus(nxt)
      return true
    elseif event == EVT_VIRTUAL_ENTER then
      local btns = ctx.getButtons()
      local f = tonumber(ctx.getFocus()) or 1
      local b = btns[(f >= 1 and f <= 3) and f or 1]
      if b and b.action then
        if ctx.prim and ctx.prim.fire then ctx.prim.fire(b) else b.action() end
      end
      ctx.triggerPoll()
      return true
    end
    return false
  end
  if wm.portalOpen then
    if wm.qrOpen then
      if event == EVT_VIRTUAL_EXIT or event == EVT_VIRTUAL_ENTER then
        closeQrOverlay(ctx)
        return true
      end
      return false
    end
    if event == EVT_VIRTUAL_EXIT then
      wm.portalOpen = false
      ctx.setFocus(0)
      ctx.triggerPoll()
      return true
    end
    return false
  end
  if EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch then
    if touch.swipeUp and (wm.offset or 0) + 2 < (wm.total or 0) then
      wm.offset = math.min(math.max(0, (wm.total or 0) - 2), (wm.offset or 0) + 1)
      ctx.triggerPoll()
      return true
    elseif touch.swipeDown and (wm.offset or 0) > 0 then
      wm.offset = math.max(0, (wm.offset or 0) - 1)
      ctx.triggerPoll()
      return true
    end
  end
  if wm.listActive and event == EVT_VIRTUAL_EXIT then
    wm.listActive = false
    wm.refocusList = true
    ctx.triggerPoll()
    return true
  end
  if not wm.listActive then return false end
  local buttons = ctx.getButtons()
  local focusIdx = tonumber(ctx.getFocus()) or 0
  local curB = buttons[focusIdx]
  if event == EVT_VIRTUAL_NEXT and #buttons > 0 then
    if curB and (curB.isWifiRow or curB.isWifiAux) and focusIdx == wm.rowLastBtn then
      if (wm.offset or 0) + 2 < (wm.total or 0) then
        wm.offset = (wm.offset or 0) + 1
        ctx.triggerPoll()
      end
      return true
    end
    ctx.setFocus(M.cycleWheel(buttons, focusIdx, event, true))
    return true
  elseif event == EVT_VIRTUAL_PREV and #buttons > 0 then
    if curB and (curB.isWifiRow or curB.isWifiAux) and focusIdx == wm.rowFirstBtn then
      if (wm.offset or 0) > 0 then
        wm.offset = (wm.offset or 0) - 1
        ctx.triggerPoll()
      end
      return true
    end
    ctx.setFocus(M.cycleWheel(buttons, focusIdx, event, true))
    return true
  end
  return false
end

function M.drawDiscovery(ctx, now)
  local C, P = ctx.C, ctx.prim
  local st = ctx.getNet()
  if ctx.wifiMgr then
    ctx.wifiMgr._inApMode = false
    if ctx.wifiMgr.qrOpen then closeQrOverlay(ctx) end
  end
  if ctx.getKb().mode then
    if ctx.wifiMgr then ctx.wifiMgr.srvIpOpen = false end
    M.drawKeyboard(ctx, now)
    return
  end
  local authReq = bit32.btest(st.bpFlags or 0, 0x10)
  local manHost = bit32.btest(st.bpFlags or 0, 0x20)
  local ready = ctx.isDiscoveryReady and ctx.isDiscoveryReady() or false
  local dotCol = ready and C.GOOD or C.WARN
  if lcd.drawFilledCircle then
    lcd.drawFilledCircle(16, 18, 4, dotCol)
  else
    lcd.drawFilledRectangle(12, P.vcenter(0, 36, 8), 8, 8, dotCol)
  end
  lcd.drawText(26, P.vcenter(0, 36, P.FH_STD), ctx.appTitle, C.TEXT + BOLD)
  local phase = math.floor(now / 30) % 4
  local bpOk = ready or (((st.lastBpTick or 0) > 0) and ((now - (st.lastBpTick or 0)) < 500))
  local wifiOk = ready or (bpOk and (st.bpWifiState == 1) and (st.bpIp ~= "0.0.0.0"))
  if ready then
    ctx.drawPill(332, 6, 140, 24, "SERVER FOUND", C.GOOD, C.GOOD_BG, C.GOOD_BORD, C.SURF)
  elseif authReq then
    ctx.drawPill(332, 6, 140, 24, "LOGIN REQUIRED", C.WARN, C.WARN_BG, C.BORD_SEC, C.SURF)
  elseif not wifiOk then
    ctx.drawPill(332, 6, 140, 24, "WI-FI NEEDED", C.WARN, C.WARN_BG, C.BORD_SEC, C.SURF)
  else
    ctx.drawDotsPill(332, 6, 140, 24, "DISCOVERING", phase, C.WARN, C.WARN_BG, C.BORD_SEC, C.SURF)
  end

  ctx.drawBox(16, 48, LCD_W - 32, 146, C.SURF, ready and C.GOOD_BORD or ((authReq or not wifiOk) and C.BORD_SEC or C.BORDER), 8)
  lcd.drawFilledRectangle(24, 58, 3, 126, ready and C.GOOD or ((authReq or not wifiOk) and C.WARN or C.ACCENT))
  local cardTitle = ready and "SLAPRF SERVER CONNECTED"
    or (authReq and "SLAPRF SERVER PASSWORD REQUIRED"
      or (not wifiOk and "CONNECT TO 2.4 GHZ WI-FI" or ctx.discoverTitle))
  local cardSub = ready and ("Connected to " .. (st.bpServerIp ~= "" and (st.bpServerIp .. ":" .. tostring(st.bpServerPort or 8090)) or "SlapRF server") .. " - tap CONTINUE to proceed")
    or (authReq and ("HTTP 401 on " .. (st.bpServerIp ~= "" and st.bpServerIp or "server") .. " - tap SERVER LOGIN below")
      or (not wifiOk and "Tap JOIN WI-FI below to select a network before scanning for SlapRF" or ctx.discoverSub))
  lcd.drawText(36, 56, cardTitle, C.TEXT + BOLD)
  lcd.drawText(36, 78, cardSub, C.MUTED + SMLSIZE)

  local wifiDetail = wifiOk and ((st.bpSsid ~= "" and (ctx.clipStr(st.bpSsid, 12) .. " ") or "") .. st.bpIp)
    or (st.bpWifiState == 3 and "Auth failed - tap JOIN WI-FI"
      or (st.bpWifiState == 2 and "Tap JOIN WI-FI"
        or (st.bpSsid ~= "" and ("Joining " .. ctx.clipStr(st.bpSsid, 14) .. string.rep(".", phase)) or "Tap JOIN WI-FI")))
  local srvLbl = ctx.srvLabel .. ((st.bpServerIp ~= "" and (manHost or authReq)) and (" (" .. st.bpServerIp .. ")") or "")
  local steps = {
    {
      lbl = "1. Internal Radio Link Backpack",
      val = bpOk and "ONLINE" or "WAITING",
      col = bpOk and C.GOOD or C.WARN,
      bg  = bpOk and C.GOOD_BG or C.WARN_BG,
      brd = bpOk and C.GOOD_BORD or C.BORD_SEC,
    },
    {
      lbl = "2. 2.4 GHz Wi-Fi (" .. wifiDetail .. ")",
      val = wifiOk and "CONNECTED" or (st.bpWifiState == 3 and "AUTH ERR" or ((st.bpWifiState == 2 or st.bpSsid == "") and "NOT SET" or "JOINING")),
      dots = (not wifiOk and st.bpWifiState ~= 3 and st.bpWifiState ~= 2 and st.bpSsid ~= ""),
      col = wifiOk and C.GOOD or (st.bpWifiState == 3 and C.BAD or C.WARN),
      bg  = wifiOk and C.GOOD_BG or (st.bpWifiState == 3 and C.BAD_BG or C.WARN_BG),
      brd = wifiOk and C.GOOD_BORD or (st.bpWifiState == 3 and C.BAD_BORD or C.BORD_SEC),
    },
    {
      lbl = srvLbl,
      val = ready and "ONLINE" or (not wifiOk and "WAITING" or (authReq and "LOGIN REQ" or (manHost and "IP" or "SCANNING"))),
      dots = (not ready and wifiOk and not authReq),
      col = ready and C.GOOD or (not wifiOk and C.MUTED or (authReq and C.WARN or C.ACCENT)),
      bg  = ready and C.GOOD_BG or (not wifiOk and C.SURF3 or (authReq and C.WARN_BG or C.ACC_BG)),
      brd = ready and C.GOOD_BORD or (not wifiOk and C.BORDER or (authReq and C.BORD_SEC or C.ACC_BORD)),
    },
  }
  for i = 1, 3 do
    local ry = 104 + (i - 1) * 28
    lcd.drawText(36, P.vcenter(ry, 22, P.FH_SML), steps[i].lbl, C.TEXT2 + SMLSIZE)
    if steps[i].dots then
      ctx.drawDotsPill(350, ry, 102, 22, steps[i].val, phase, steps[i].col, steps[i].bg, steps[i].brd, C.SURF)
    else
      ctx.drawPill(350, ry, 102, 22, steps[i].val, steps[i].col, steps[i].bg, steps[i].brd, C.SURF)
    end
  end

  if ready and ctx.onDiscoveryContinue then
    if ctx.getFocus() == 0 then ctx.setFocus(#ctx.getButtons() + 1) end
    ctx.addIconBtn(16, 202, LCD_W - 32, 38, "CONTINUE", "check", C.GOOD, C.GOOD_BG, C.TEXT, C.GOOD_BORD, function()
      ctx.onDiscoveryContinue()
    end, "DISCOVER_CONTINUE", true, 7)
  else
    ctx.addIconBtn(16, 202, 146, 38, "JOIN WI-FI", "pulse", C.ACCENT, C.SURF2, C.TEXT, C.BORD_HI, function()
      ctx.openWifi(true)
    end, "DISCOVER_WIFI", true, 7)
    ctx.addBtn(168, 202, 144, 38, manHost and "IP: MANUAL" or "SERVER IP", C.SURF2, C.TEXT, manHost and C.ACC_BORD or C.BORD_HI, function()
      ctx.openKb("server_ip", manHost and (st.bpServerIp or "") or "")
    end, "DISCOVER_IP", true, 7)
    if authReq then
      ctx.addIconBtn(318, 202, 146, 38, "SERVER LOGIN", "check", C.WARN, C.SURF3, C.TEXT, C.BORD_SEC, function()
        ctx.openKb("server_auth", "")
      end, "DISCOVER_LOGIN", true, 7)
    else
      local scanningNow = now < (ctx.wifiMgr.scanNowUntilTick or 0)
      ctx.addBtn(318, 202, 146, 38, scanningNow and "" or "SCAN NOW", scanningNow and C.ACC_BG or C.SURF2, scanningNow and C.ACCENT or C.TEXT, scanningNow and C.ACC_BORD or C.BORD_HI, function()
        ctx.wifiMgr.scanNowUntilTick = getTime() + 180
        ctx.triggerPoll()
      end, "DISCOVER_SCAN", true, 7)
      if scanningNow then
        P.drawDotsText(318 + 73, P.vcenter(202, 38, P.FH_SML), "SCANNING", phase, C.ACCENT, SMLSIZE, true)
      end
    end
  end

  lcd.drawFilledRectangle(0, 248, LCD_W, 24, C.SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C.BORDER)
  local dFoot = (st.toastMsg ~= "" and now < (st.toastUntil or 0)) and st.toastMsg or (ready and "SlapRF server ready  |  Press ENTER or tap CONTINUE" or ctx.discoverFooter)
  lcd.drawText(12, P.vcenter(248, 24, P.FH_SML), dFoot, ((now < (st.toastUntil or 0)) and C.ACCENT or C.MUTED) + SMLSIZE)
end

function M.handleApEvent(ctx, event, touch)
  local wm = ctx.wifiMgr
  local P = ctx.prim
  local buttons = ctx.getButtons()
  if wm and wm.qrOpen then
    if event == EVT_VIRTUAL_EXIT or event == EVT_VIRTUAL_ENTER then
      closeQrOverlay(ctx)
      return false
    end
    local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
      or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeLeft and not touch.swipeRight)
    if isTap then
      closeQrOverlay(ctx)
      return false
    end
    return false
  end
  if event == EVT_VIRTUAL_EXIT then return true end
  if (event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV) and #buttons > 0 then
    ctx.setFocus(M.cycleWheel(buttons, ctx.getFocus(), event, false))
    ctx.triggerPoll()
    return false
  end
  if event == EVT_VIRTUAL_ENTER then
    local f = ctx.getFocus()
    local b = buttons[(f and f > 0) and f or 1]
    if b and b.action then P.fire(b) end
    ctx.triggerPoll()
    return false
  end
  local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
    or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeLeft and not touch.swipeRight)
  if isTap and touch and touch.x then
    for i = 1, #buttons do
      local b = buttons[i]
      if b.x and touch.x >= b.x and touch.x <= b.x + b.w and touch.y >= b.y and touch.y <= b.y + b.h then
        if b.action then P.fire(b, touch) end
        ctx.triggerPoll()
        return false
      end
    end
  end
  return false
end

function M.drawApMode(ctx, now)
  local C, P = ctx.C, ctx.prim
  local wm = ctx.wifiMgr
  if wm then
    wm.portalOpen = false
    wm.moreOpen = false
    wm.srvIpOpen = false
    wm._qrWarm = nil
    if wm.qrOpen and wm.qrState ~= 2 then
      closeQrOverlay(ctx)
    end
    if not wm._inApMode then
      wm._inApMode = true
      ctx.setFocus(1)
    end
  end
  local st = ctx.getNet()
  local apSsid = (st.bpSsid and st.bpSsid ~= "") and st.bpSsid or "SlapRF Link"
  local apIp = (st.bpIp and st.bpIp ~= "" and st.bpIp ~= "0.0.0.0") and st.bpIp or "10.0.0.1"

  if lcd.drawFilledCircle then
    lcd.drawFilledCircle(16, 18, 4, C.ACCENT)
  else
    lcd.drawFilledRectangle(12, P.vcenter(0, 36, 8), 8, 8, C.ACCENT)
  end
  lcd.drawText(26, P.vcenter(0, 36, P.FH_STD), "Backpack Hotspot", C.TEXT + BOLD)
  ctx.drawPill(356, 6, 116, 24, "HOTSPOT ON", C.TEXT2, C.SURF2, C.BORD_HI, C.SURF)

  ctx.drawBox(16, 48, LCD_W - 32, 134, C.SURF, C.BORDER, 8)
  lcd.drawFilledRectangle(24, 58, 3, 114, C.ACCENT)
  lcd.drawText(36, 56, "BACKPACK WI-FI HOTSPOT IS ON", C.TEXT + BOLD)
  lcd.drawText(36, 78, "Turn off hotspot to scan 2.4 GHz Wi-Fi and connect to SlapRF", C.MUTED + SMLSIZE)

  lcd.drawText(36, 108, "Hotspot SSID:", C.MUTED + SMLSIZE)
  lcd.drawText(148, 108, ctx.clipStr(apSsid, 22), C.ACCENT + SMLSIZE)
  lcd.drawText(36, 130, "Password:", C.MUTED + SMLSIZE)
  lcd.drawText(148, 130, "slaprflink", C.TEXT + SMLSIZE)
  lcd.drawText(36, 152, "Config Portal:", C.MUTED + SMLSIZE)
  lcd.drawText(148, 152, "http://" .. apIp, C.TEXT2 + SMLSIZE)

  local f = tonumber(ctx.getFocus())
  if not (wm and wm.qrOpen) and (not f or f < 1 or f > 2) then
    ctx.setFocus(1)
  end
  ctx.addIconBtn(16, 194, 286, 42, "TURN OFF HOTSPOT", "check", C.ACCENT, C.SURF2, C.TEXT, C.BORD_HI, function()
    if wm then
      closeQrOverlay(ctx)
      wm._inApMode = false
      wm.portalOpen = false
      wm.moreOpen = false
      wm.srvIpOpen = false
    end
    ctx.sendBpCmd(ctx.CMD_BP_STOP_AP or 0x0D, 0, 0, "Turning off backpack hotspot...")
  end, "AP_STOP", true, 8)
  local apQrIdx = #ctx.getButtons() + 1
  ctx.addBtn(312, 194, 152, 42, "QR CODE", C.SURF2, C.TEXT, C.BORD_HI, function()
    openQrOverlay(ctx, apSsid, apSsid, 2, true, apQrIdx)
  end, "AP_QR", true, 8)

  lcd.drawFilledRectangle(0, 248, LCD_W, 24, C.SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C.BORDER)
  local foot = (st.toastMsg ~= "" and now < (st.toastUntil or 0)) and st.toastMsg or "Press ENTER or tap TURN OFF HOTSPOT  |  RTN exits"
  lcd.drawText(12, P.vcenter(248, 24, P.FH_SML), foot, ((now < (st.toastUntil or 0)) and C.ACCENT or C.MUTED) + SMLSIZE)

  if wm and wm.qrOpen then
    drawQrOverlay(ctx)
  end
end

return M
