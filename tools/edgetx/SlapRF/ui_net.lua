-- Shared SlapRF Color-LCD Splash, Discovery, Wi-Fi Manager & Touch/Roller Keyboard
-- (/SCRIPTS/TOOLS/SlapRF/ui_net.lua) — compiled once and shared by all 4 EdgeTX apps!
local M = {}

local KB_LOWER = { "1234567890", "qwertyuiop", "asdfghjkl-", "zxcvbnm_." }
local KB_UPPER = { "1234567890", "QWERTYUIOP", "ASDFGHJKL-", "ZXCVBNM_." }
local KB_SYM   = { "1234567890", "!@#$%&*+=?", "/:;,~'\"\\|^", "()[]{}<>`" }
local KB_WHEEL_CHARS = {
  [1] = "abcdefghijklmnopqrstuvwxyz0123456789 ",
  [2] = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ",
  [3] = "-_.:/@!#$%&*+=?()[]{}<>~'\"\\|^,;0123456789 ",
}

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

local function clampKbCursor(wm, kbText, kbMode)
  if not wm then return #kbText + 1 end
  if wm.kbLastMode ~= kbMode then
    wm.kbLastMode = kbMode
    wm.kbCursor = #kbText + 1
    wm.kbEditing = false
    wm.kbCaretMode = false
    wm.kbEditPrev = nil
  end
  local maxPos = #kbText + 1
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
      return true
    elseif event == EVT_VIRTUAL_PREV then
      wm.kbCursor = math.max(1, cur - 1)
      wm.kbBlinkAnchor = getTime()
      playKeyTap(1160, -10)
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
  P.drawSlapRfLogo(236, 72, C.ACCENT, C.ACC_BORD, ctx.wifiMgr)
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

  ctx.addNavBtn(8, 5, 34, 26, "", -1, C.SURF, C.TEXT2, C.BORDER, function()
    ctx.closeKb()
  end, "KB_BACK", true, 6, C.SURF)
  lcd.drawText(50, P.vcenter(0, 36, P.FH_STD), meta.title, C.TEXT + BOLD)

  local isPass = (kb.mode == "wifi_pass" or kb.mode == "wifi_manual_pass" or kb.mode == "server_auth")
  local wm = ctx.wifiMgr
  local revealed = (not isPass) or (wm and wm.kbReveal == true)
  local peekActive = isPass and (not revealed) and wm and ((wm.kbPeekUntil or 0) > now) and (#kbText > 0)
  local activeKey = (wm and (wm.kbActiveUntil or 0) > now) and wm.kbActiveKey or nil
  local activeInk = C.ACC_INK or C.BG
  local function markKeyActive(keyId)
    if wm then
      wm.kbActiveKey = keyId
      wm.kbActiveUntil = getTime() + 8
    end
  end

  local boxW = isPass and 338 or 384
  local maxFieldW = boxW - 16
  local cur = clampKbCursor(wm, kbText, kb.mode)
  local editing = (wm and wm.kbEditing == true)
  local blinkOn = M.kbBlinkOn(wm, now)
  local textX0 = 16

  -- Compute proportional display chars & widths for natural letter spacing
  local dispCh, dispW = {}, {}
  local nSlots = #kbText + 1
  for pos = 1, nSlots do
    local isCur = (pos == cur)
    local ch = ""
    if pos <= #kbText then
      if revealed or (peekActive and pos == cur) or (peekActive and cur > #kbText and pos == #kbText) or (editing and isCur) then
        ch = string.sub(kbText, pos, pos)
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
  local viewStart = 1
  do
    local acc = 0
    for pos = cur, 1, -1 do
      acc = acc + dispW[pos]
      if acc > maxFieldW then
        viewStart = math.min(cur, pos + 1)
        break
      end
    end
  end
  local visX, visW, lastPos = {}, {}, viewStart - 1
  do
    local cx = textX0
    for pos = viewStart, nSlots do
      if pos > viewStart and (cx - textX0 + dispW[pos]) > maxFieldW then break end
      visX[pos] = cx
      visW[pos] = dispW[pos]
      cx = cx + dispW[pos]
      lastPos = pos
    end
  end

  local buttons = ctx.getButtons()
  local focusIdx = ctx.getFocus()
  local fieldIdx = #buttons + 1
  buttons[fieldIdx] = {
    x = 8, y = 42, w = boxW, h = 38,
    label = "KB_FIELD", target = "KB_FIELD", bypass = true, instantTouch = true,
    action = function(touchPt)
      if touchPt and touchPt.x then
        local clicked = lastPos
        for pos = viewStart, lastPos do
          if touchPt.x < (visX[pos] + visW[pos]) then clicked = pos; break end
        end
        if clicked < 1 then clicked = 1 end
        if clicked > #kbText + 1 then clicked = #kbText + 1 end
        if clicked == cur then
          if editing then
            wm.kbEditing = false
            wm.kbCaretMode = true
            wm.kbEditPrev = nil
            wm.kbCursor = (cur >= #kbText) and math.min(maxLen, cur + 1) or cur
          elseif not (wm and wm.kbCaretMode) then
            if wm then wm.kbCaretMode = true; wm.kbBlinkAnchor = getTime() end
            playKeyTap(1200, -10)
          else
            if wm then wm.kbBlinkAnchor = getTime() end
            enterInlineEdit(ctx, wm, kbText, kbLayer, maxLen)
          end
        else
          wm.kbEditing = false
          wm.kbCaretMode = true
          wm.kbEditPrev = nil
          wm.kbCursor = clicked
          wm.kbBlinkAnchor = getTime()
          playKeyTap(1200, -10)
        end
      else
        if editing then
          wm.kbEditing = false
          wm.kbCaretMode = true
          wm.kbEditPrev = nil
          wm.kbCursor = (cur >= #kbText) and math.min(maxLen, cur + 1) or cur
          wm.kbBlinkAnchor = getTime()
        elseif not (wm and wm.kbCaretMode) then
          if wm then wm.kbCaretMode = true; wm.kbBlinkAnchor = getTime() end
          playKeyTap(1200, -10)
        else
          if wm then wm.kbBlinkAnchor = getTime() end
          enterInlineEdit(ctx, wm, kbText, kbLayer, maxLen)
        end
      end
    end,
  }
  local caretMode = (wm and wm.kbCaretMode == true)
  buttons[fieldIdx].repaint = function(foc)
    P.repaintBoxBorder(8, 42, boxW, 38, (editing or caretMode or foc) and C.ACCENT or C.BORDER, C.BG)
  end
  ctx.drawBox(8, 42, boxW, 38, C.SURF, (editing or caretMode or focusIdx == fieldIdx) and C.ACCENT or C.BORDER, 7)
  if kbText ~= "" then
    for pos = viewStart, lastPos do
      local cx = visX[pos]
      local cw = visW[pos]
      local isCur = (pos == cur)
      local ch = dispCh[pos]
      if isCur and editing then
        lcd.drawFilledRectangle(cx - 1, 48, cw + 1, 22, C.ACCENT)
        if ch ~= "" then
          lcd.drawText(cx + math.floor(cw / 2), P.vcenter(42, 38, P.FH_STD), ch, activeInk + CENTER + BOLD)
        end
        if blinkOn then
          lcd.drawFilledRectangle(cx, 73, math.max(5, cw - 1), 3, C.ACCENT)
        end
      else
        if ch ~= "" then
          lcd.drawText(cx + math.floor(cw / 2), P.vcenter(42, 38, P.FH_STD), ch, C.TEXT + CENTER + BOLD)
        end
        if isCur and caretMode and blinkOn then
          lcd.drawFilledRectangle(cx, 72, math.max(5, cw - 1), 3, C.ACCENT)
        end
      end
    end
  else
    if (editing or caretMode) and blinkOn then
      lcd.drawFilledRectangle(textX0, 72, 8, 3, C.ACCENT)
    end
    lcd.drawText((editing or caretMode) and (textX0 + 12) or textX0, P.vcenter(42, 38, P.FH_SML), meta.placeholder, C.MUTED + SMLSIZE)
  end

  if isPass then
    local revAct = (activeKey == "KB_REVEAL")
    ctx.addBtn(352, 42, 40, 38, "", revAct and C.ACCENT or (revealed and C.ACC_BG or C.SURF2), revAct and activeInk or (revealed and C.ACCENT or C.TEXT2), revAct and C.ACCENT or (revealed and C.ACC_BORD or C.BORD_HI), function()
      if wm then
        wm.kbReveal = not wm.kbReveal
        wm.kbPeekUntil = 0
      end
      markKeyActive("KB_REVEAL")
      playKeyTap(1280, -10)
    end, "KB_REVEAL", true, 7)
    if buttons[#buttons] then buttons[#buttons].instantTouch = true end
    P.drawEyeIcon(372, 61, revAct and activeInk or (revealed and C.ACCENT or C.TEXT2), revealed)
  end
  local bkAct = (activeKey == "KB_BKSP")
  ctx.addBtn(398, 42, 74, 38, "", bkAct and C.ACCENT or C.SURF2, bkAct and activeInk or C.TEXT, bkAct and C.ACCENT or C.BORD_HI, function()
    markKeyActive("KB_BKSP")
    local curTxt = ctx.getKb().text or ""
    if #curTxt > 0 then
      if wm then
        wm.awaitingPass = false
        wm.kbPeekUntil = 0
      end
      local cPos = clampKbCursor(wm, curTxt, ctx.getKb().mode)
      local isEd = (wm and wm.kbEditing == true)
      local delPos = (isEd and cPos <= #curTxt) and cPos or (cPos > 1 and (cPos - 1) or 1)
      local nextTxt = (delPos > 1 and string.sub(curTxt, 1, delPos - 1) or "") .. string.sub(curTxt, delPos + 1)
      ctx.setKbText(nextTxt)
      if wm then
        wm.kbEditing = false
        wm.kbEditPrev = nil
        wm.kbCursor = math.max(1, math.min(#nextTxt + 1, delPos))
        wm.kbBlinkAnchor = getTime()
      end
      playKeyTap(940, -14)
    end
  end, "KB_BKSP", true, 7)
  if buttons[#buttons] then buttons[#buttons].instantTouch = true end
  P.drawBackspaceIcon(435, 61, bkAct and activeInk or C.TEXT)

  local gx, gy, gw, gh = 8, 86, 464, 112
  local cw, rh = 46, 28
  ctx.drawBox(gx, gy, gw, gh, C.SURF, C.BORDER, 7)
  for r = 1, 3 do
    lcd.drawLine(gx + 1, gy + r * rh, gx + gw - 2, gy + r * rh, SOLID, C.BORDER)
  end
  for c = 1, 9 do
    lcd.drawLine(gx + c * cw, gy + 1, gx + c * cw, gy + gh - 2, SOLID, C.BORDER)
  end

  local rows = (kbLayer == 2 and KB_UPPER) or (kbLayer == 3 and KB_SYM) or KB_LOWER
  local function insertOrReplaceChar(ch, keyId, toneFreq)
    local curTxt = ctx.getKb().text or ""
    local cPos = clampKbCursor(wm, curTxt, ctx.getKb().mode)
    if wm then wm.awaitingPass = false; wm.kbBlinkAnchor = getTime() end
    markKeyActive(keyId)
    if wm and wm.kbEditing and cPos <= #curTxt then
      ctx.setKbText(applyCharAt(curTxt, cPos, ch))
      wm.kbEditing = false
      wm.kbEditPrev = nil
      wm.kbCursor = (cPos >= #curTxt) and math.min(maxLen, cPos + 1) or cPos
      if isPass and not wm.kbReveal then wm.kbPeekUntil = getTime() + 90 end
      playKeyTap(toneFreq or 1560, -18)
    elseif #curTxt < maxLen then
      local before = cPos > 1 and string.sub(curTxt, 1, cPos - 1) or ""
      local after  = cPos <= #curTxt and string.sub(curTxt, cPos) or ""
      ctx.setKbText(before .. ch .. after)
      if wm then wm.kbCursor = cPos + 1 end
      if isPass and wm and not wm.kbReveal then wm.kbPeekUntil = getTime() + 90 end
      playKeyTap(toneFreq or 1560, -18)
    end
  end
  for r = 1, 4 do
    local rowStr = rows[r]
    for c = 1, #rowStr do
      local ch = string.sub(rowStr, c, c)
      local keyId = "KEY_" .. ch
      local cellX = gx + (c - 1) * cw
      local kx = cellX + 2
      local ky = gy + (r - 1) * rh
      local tx, ty = kx + math.floor(cw / 2), P.vcenter(ky, rh, P.FH_SML)
      local idx = #buttons + 1
      local isPressed = (activeKey == keyId)
      local function paintKey(foc)
        if isPressed then
          lcd.drawFilledRectangle(cellX + 2, ky + 2, cw - 3, rh - 3, C.ACCENT)
          lcd.drawText(tx, ty, ch, activeInk + CENTER + SMLSIZE)
        else
          lcd.drawFilledRectangle(cellX + 2, ky + 2, cw - 3, rh - 3, foc and C.SURF3 or C.SURF)
          lcd.drawText(tx, ty, ch, (foc and C.ACCENT or C.TEXT) + CENTER + SMLSIZE)
        end
      end
      buttons[idx] = {
        x = kx, y = ky, w = cw, h = rh,
        label = ch, target = keyId, bypass = true, instantTouch = true,
        action = function() insertOrReplaceChar(ch, keyId, 1560) end,
        repaint = paintKey,
      }
      if isPressed or focusIdx == idx then
        paintKey(focusIdx == idx)
      else
        lcd.drawText(tx, ty, ch, C.TEXT + CENTER + SMLSIZE)
      end
    end
  end

  local nextLbl = (kbLayer == 3) and "abc" or "#+="
  local symCellX = gx + 9 * cw
  local symX, symY = symCellX + 2, gy + 3 * rh
  local symTx, symTy = symX + math.floor(cw / 2), P.vcenter(symY, rh, P.FH_SML)
  local symIdx = #buttons + 1
  local symAct = (activeKey == "KB_SYM")
  local function paintSym(foc)
    if symAct then
      lcd.drawFilledRectangle(symCellX + 2, symY + 2, cw - 3, rh - 3, C.ACCENT)
      lcd.drawText(symTx, symTy, nextLbl, activeInk + CENTER + SMLSIZE)
    else
      lcd.drawFilledRectangle(symCellX + 2, symY + 2, cw - 3, rh - 3, foc and C.SURF3 or C.SURF)
      lcd.drawText(symTx, symTy, nextLbl, C.ACCENT + CENTER + SMLSIZE)
    end
  end
  buttons[symIdx] = {
    x = symX, y = symY, w = cw, h = rh,
    label = nextLbl, target = "KB_SYM", bypass = true, instantTouch = true,
    action = function()
      markKeyActive("KB_SYM")
      local nxt = (kbLayer == 3) and 1 or 3
      ctx.setKbLayer(nxt)
      syncEditedCharToLayer(ctx, wm, nxt)
      playKeyTap(1280, -10)
    end,
    repaint = paintSym,
  }
  if symAct or focusIdx == symIdx then
    paintSym(focusIdx == symIdx)
  else
    lcd.drawText(symTx, symTy, nextLbl, C.ACCENT + CENTER + SMLSIZE)
  end

  ctx.addBtn(8, 204, 72, 38, "CANCEL", C.SURF2, C.TEXT2, C.BORDER, function()
    ctx.closeKb()
  end, "KB_CANCEL", true, 7)
  local capsOn = (kbLayer == 2)
  local capsAct = (activeKey == "KB_CAPS")
  ctx.addBtn(86, 204, 68, 38, "CAPS", capsAct and C.ACCENT or (capsOn and C.ACC_BG or C.SURF2), capsAct and activeInk or (capsOn and C.ACCENT or C.TEXT2), capsAct and C.ACCENT or (capsOn and C.ACC_BORD or C.BORD_HI), function()
    markKeyActive("KB_CAPS")
    local nxt = (kbLayer == 2) and 1 or 2
    ctx.setKbLayer(nxt)
    syncEditedCharToLayer(ctx, wm, nxt)
    playKeyTap(1280, -10)
  end, "KB_CAPS", true, 7)
  do
    local bList = ctx.getButtons()
    if bList[#bList] then bList[#bList].instantTouch = true end
  end
  local spAct = (activeKey == "KB_SPACE")
  ctx.addBtn(160, 204, 120, 38, meta.isSrvIp and "AUTO LAN" or "SPACE", spAct and C.ACCENT or C.SURF2, spAct and activeInk or C.TEXT, spAct and C.ACCENT or C.BORD_HI, function()
    if meta.isSrvIp then
      ctx.setKbText("")
      ctx.submitKb()
    else
      insertOrReplaceChar(" ", "KB_SPACE", 1320)
    end
  end, "KB_SPACE", true, 7)
  if not meta.isSrvIp then
    local bList = ctx.getButtons()
    if bList[#bList] then bList[#bList].instantTouch = true end
  end
  ctx.addIconBtn(286, 204, 186, 38, meta.submit, "check", C.ACCENT, C.SURF2, C.TEXT, C.BORD_HI, function()
    ctx.submitKb()
  end, "KB_SUBMIT", true, 7)

  lcd.drawFilledRectangle(0, 248, LCD_W, 24, C.SURF)
  lcd.drawLine(0, 248, LCD_W, 248, SOLID, C.BORDER)
  local footTxt = editing and "Roll wheel to pick char  |  ENTER saves  |  RTN cancels"
    or (caretMode and "Roll wheel to move cursor  |  ENTER edits char  |  RTN exits" or meta.footer)
  lcd.drawText(12, P.vcenter(248, 24, P.FH_SML), footTxt, C.MUTED + SMLSIZE)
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

function M.drawWifiManager(ctx, now)
  local C, P = ctx.C, ctx.prim
  local wm = ctx.wifiMgr
  local st = ctx.getNet()
  if ctx.getKb().mode then
    M.drawKeyboard(ctx, now)
    return
  end

  local phase = math.floor(now / 28) % 4
  if not wm.startup then
    ctx.addNavBtn(8, 5, 34, 26, "", -1, C.SURF, C.TEXT2, C.BORDER, function()
      wm.open = false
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
      lcd.drawText(46, 62, "WI-FI CONNECTED", C.GOOD + BOLD)
      lcd.drawText(46, 92, "Network:  " .. ctx.clipStr(ssidDisp, 22), C.TEXT + BOLD)
      local ipLine = "Radio IP: " .. (st.bpIp ~= "0.0.0.0" and st.bpIp or "Assigned")
        .. (wm.serverKnown and "  |  SlapRF Server Found" or "  |  Scanning SlapRF...")
      lcd.drawText(46, 120, ipLine, C.TEXT2 + SMLSIZE)
      lcd.drawText(46, 146, wm.serverKnown and "Ready to launch SlapRF setup." or "Discovering SlapRF server on local network...", C.MUTED + SMLSIZE)
      ctx.addIconBtn(24, 198, LCD_W - 48, 40, "CONTINUE", "check", C.GOOD, C.GOOD_BG, C.TEXT, C.GOOD_BORD, function()
        local wasStartup = wm.startup
        wm.open = false
        wm.startup = false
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
    lcd.drawLine(0, 248, LCD_W, 248, SOLID, C.BORDER)
    lcd.drawText(12, P.vcenter(248, 24, P.FH_SML), joined and "Wi-Fi link verified - press ENTER or tap CONTINUE to proceed" or "Joining selected 2.4 GHz Wi-Fi network...", (joined and C.GOOD or C.MUTED) + SMLSIZE)
    return
  end

  local svLbl = wm.savedView and "SCAN LIST" or ("SAVED (" .. tostring(wm.savedCount) .. ")")
  ctx.addPillBtn(276, 6, 92, 24, svLbl, wm.savedView and C.SURF3 or C.SURF2, wm.savedView and C.TEXT or C.TEXT2, wm.savedView and C.BORD_HI or C.BORDER, function()
    wm.savedView = not wm.savedView
    wm.offset = 0
    wm.stableOrder = {}
    wm.stableMap = {}
    wm.listActive = false
    ctx.setFocus(0)
    ctx.sendBpCmd(ctx.CMD_BP_WIFI_SCAN, wm.savedView and 1 or 0, 0, nil)
  end, "WIFI_TOGGLE_SAVED", C.SURF)
  ctx.addPillBtn(374, 6, 98, 24, wm.scanning and "SCANNING" or "RESCAN", wm.scanning and C.WARN_BG or C.SURF2, wm.scanning and C.WARN or C.TEXT, wm.scanning and C.BORD_SEC or C.BORD_HI, function()
    wm.savedView = false
    wm.scanning = true
    ctx.sendBpCmd(ctx.CMD_BP_WIFI_SCAN, 0, 0, nil)
  end, "WIFI_RESCAN", C.SURF, false, wm.scanning and phase or nil)

  local buttons = ctx.getButtons()
  local focusIdx = ctx.getFocus()
  local hasRows = wm.rows[1] and wm.rows[1].present and wm.rows[1].ssid ~= ""
  local isFreshScan = wm.scanning and (not wm.savedView) and (not hasRows)
  if not hasRows then
    wm.listActive = false
    wm.enterListFocus = false
  elseif focusIdx == 0 and not wm.listActive and not wm.refocusList then
    wm.listActive = true
    wm.enterListFocus = true
  end
  local hasBar = (not isFreshScan) and (wm.total > 2)
  local listW = hasBar and 452 or (LCD_W - 16)
  wm.rowFirstBtn = 0
  wm.rowLastBtn = 0
  wm.listBoxBtn = 0
  if hasRows and not wm.listActive then
    local boxIdx = #buttons + 1
    local frameH = ((wm.total or 0) == 1) and 66 or 132
    wm.listBoxBtn = boxIdx
    buttons[boxIdx] = {
      x = 6, y = 46, w = listW + 4, h = frameH,
      label = "WI-FI LIST", target = "WIFI_LIST", bypass = true,
      wheelOnly = true,
      action = function()
        wm.listActive = true
        wm.enterListFocus = true
      end,
      repaint = function(foc)
        local c = foc and C.ACCENT or C.BG
        lcd.drawRectangle(6, 46, listW + 4, frameH, c)
        lcd.drawRectangle(7, 47, listW + 2, frameH - 2, c)
      end,
    }
    if wm.refocusList then
      wm.refocusList = false
      ctx.setFocus(boxIdx)
      focusIdx = boxIdx
    end
  elseif wm.refocusList then
    wm.refocusList = false
  end

  local rowTouchOnly = hasRows and (not wm.listActive)
  local rowInList = hasRows and wm.listActive
  for s = 1, 2 do
    local r = wm.rows[s]
    local cy = 48 + (s - 1) * 66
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
      buttons[idx] = {
        x = 8, y = cy, w = rowHitW, h = 60,
        label = r.ssid, target = "WIFI_ROW_" .. tostring(s), bypass = true,
        isWifiRow = true, rowPos = s,
        touchOnly = rowTouchOnly, inActiveList = rowInList,
        action = function() ctx.selectWifiRow(s, false) end,
        repaint = function(foc)
          P.repaintBoxBorder(8, cy, cardW, 60, foc and C.ACCENT or C.BORDER, C.BG)
          lcd.drawFilledRectangle(14, cy + 10, 3, 40, foc and C.ACCENT or defBarCol)
        end,
      }
      if wm.enterListFocus and wm.listActive and s == 1 then
        wm.enterListFocus = false
        ctx.setFocus(idx)
        focusIdx = idx
      end
      local isRowFocused = wm.listActive and (focusIdx == idx)
      local rowBg = C.SURF
      local bCol = isRowFocused and C.ACCENT or C.BORDER
      ctx.drawBox(8, cy, cardW, 60, rowBg, bCol, 8)
      local barCol = isRowFocused and C.ACCENT or defBarCol
      lcd.drawFilledRectangle(14, cy + 10, 3, 40, barCol)
      lcd.drawText(24, cy + 10, ctx.clipStr(r.ssid, hasForget and 16 or 20), C.TEXT + BOLD)
      local sigTxt = r.rssi > 0 and ("-" .. tostring(r.rssi) .. " dBm") or "Out of range"
      local secTxt = r.secured and (r.saved and "Saved WPA2" or "Protected WPA2") or "Open Network"
      lcd.drawText(24, cy + 34, sigTxt .. "  |  " .. secTxt, C.MUTED + SMLSIZE)

      local pCol = r.connected and C.GOOD or (r.connecting and C.WARN or C.TEXT2)
      local pBg  = r.connected and C.GOOD_BG or (r.connecting and C.WARN_BG or C.SURF2)
      local pBrd = r.connected and C.GOOD_BORD or (r.connecting and C.BORD_SEC or C.BORDER)
      local pillRight = 8 + cardW - (rightActionsW > 0 and (rightActionsW + 10) or (r.secured and 34 or 10))
      if r.connecting and not r.connected then
        ctx.drawDotsPill(pillRight - 84, cy + 19, 84, 22, "JOINING", phase, pCol, pBg, pBrd, rowBg)
      elseif r.connected then
        ctx.drawPill(pillRight - 76, cy + 19, 76, 22, "ACTIVE", pCol, pBg, pBrd, rowBg)
      elseif r.saved then
        ctx.drawPill(pillRight - 72, cy + 19, 72, 22, "SAVED", pCol, pBg, pBrd, rowBg)
      elseif not r.secured then
        ctx.drawPill(pillRight - 62, cy + 19, 62, 22, "OPEN", C.MUTED, C.SURF2, C.BORDER, rowBg)
      end

      local nextRightX = 8 + cardW - 6
      if hasForget then
        local tx = nextRightX - 30
        local ty = cy + 14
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
        local ly = cy + 14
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
        P.drawLockIcon(8 + cardW - 18, cy + 30, C.TEXT2)
      end
    elseif s == 1 then
      ctx.drawBox(8, cy, listW, 60, C.SURF, C.BORDER, 8)
      if wm.scanning then
        P.drawDotsText(140, P.vcenter(cy, 60, P.FH_SML), "Scanning 2.4 GHz Wi-Fi networks", phase, C.MUTED, SMLSIZE, true)
      else
        local emptyMsg = wm.savedView and "No saved Wi-Fi networks yet" or "No 2.4 GHz networks found - tap RESCAN"
        lcd.drawText(18, P.vcenter(cy, 60, P.FH_SML), emptyMsg, C.MUTED + SMLSIZE)
      end
    end
  end

  if hasRows and not wm.listActive and wm.listBoxBtn > 0 and focusIdx == wm.listBoxBtn then
    local frameH = ((wm.total or 0) == 1) and 66 or 132
    lcd.drawRectangle(6, 46, listW + 4, frameH, C.ACCENT)
    lcd.drawRectangle(7, 47, listW + 2, frameH - 2, C.ACCENT)
  end

  if hasBar then
    local bx, by, bw, bh = 467, 48, 4, 126
    lcd.drawFilledRectangle(bx, by, bw, bh, C.SURF)
    local maxSc = math.max(1, wm.total - 2)
    local sc = math.min(maxSc, wm.offset or 0)
    local thumbH = math.max(24, math.floor((bh - 2) * 2 / wm.total))
    local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * sc / maxSc)
    lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, wm.listActive and C.BORD_HI or C.BORDER)
  end

  ctx.addIconBtn(8, 194, 304, 42, "HIDDEN / MANUAL SSID", "plus", C.ACCENT, C.SURF2, C.TEXT, C.BORD_HI, function()
    ctx.openKb("wifi_ssid", "")
  end, "WIFI_MANUAL", true, 7)
  ctx.addBtn(320, 194, 152, 42, "SERVER IP", C.SURF2, C.TEXT2, C.BORDER, function()
    ctx.openKb("server_ip", st.bpServerIp or "")
  end, "WIFI_SERVER_IP", true, 7)

  lcd.drawFilledRectangle(0, 248, LCD_W, 24, C.SURF)
  lcd.drawLine(0, 248, LCD_W, 248, SOLID, C.BORDER)
  local foot = (st.toastMsg ~= "" and now < st.toastUntil) and st.toastMsg
    or (wm.total > 0 and string.format("Showing %d-%d of %d  |  %s", wm.offset + 1, math.min(wm.total, wm.offset + 2), wm.total, wm.listActive and "ENTER select  |  RTN exit list" or "ENTER list to scroll")
      or "Select Wi-Fi or tap HIDDEN / MANUAL SSID")
  lcd.drawText(12, P.vcenter(248, 24, P.FH_SML), foot, ((now < st.toastUntil) and C.ACCENT or C.MUTED) + SMLSIZE)
end

function M.cycleWheel(buttons, focusIdx, event, listOnly)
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
      -- First wheel step lands on the first content control, not the header Back button
      for k = 1, #eligible do
        if not buttons[eligible[k]].isBack then return eligible[k] end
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
  local focusIdx = ctx.getFocus()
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
  if ctx.getKb().mode then
    M.drawKeyboard(ctx, now)
    return
  end
  local authReq = bit32.btest(st.bpFlags, 0x10)
  local manHost = bit32.btest(st.bpFlags, 0x20)
  local ready = ctx.isDiscoveryReady and ctx.isDiscoveryReady() or false
  local dotCol = ready and C.GOOD or C.WARN
  if lcd.drawFilledCircle then
    lcd.drawFilledCircle(16, 18, 4, dotCol)
  else
    lcd.drawFilledRectangle(12, P.vcenter(0, 36, 8), 8, 8, dotCol)
  end
  lcd.drawText(26, P.vcenter(0, 36, P.FH_STD), ctx.appTitle, C.TEXT + BOLD)
  local phase = math.floor(now / 30) % 4
  local bpOk = ready or ((st.lastBpTick > 0) and ((now - st.lastBpTick) < 500))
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
      col = ready and C.GOOD or (not wifiOk and C.DIS_TEXT or (authReq and C.WARN or C.ACCENT)),
      bg  = ready and C.GOOD_BG or (not wifiOk and C.DIS_BG or (authReq and C.WARN_BG or C.ACC_BG)),
      brd = ready and C.GOOD_BORD or (not wifiOk and C.DIS_BORD or (authReq and C.BORD_SEC or C.ACC_BORD)),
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
      ctx.openKb("server_ip", st.bpServerIp)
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
  lcd.drawLine(0, 248, LCD_W, 248, SOLID, C.BORDER)
  local dFoot = (st.toastMsg ~= "" and now < st.toastUntil) and st.toastMsg or (ready and "SlapRF server ready  |  Press ENTER or tap CONTINUE" or ctx.discoverFooter)
  lcd.drawText(12, P.vcenter(248, 24, P.FH_SML), dFoot, ((now < st.toastUntil) and C.ACCENT or C.MUTED) + SMLSIZE)
end

function M.drawApMode(ctx, now)
  local C, P = ctx.C, ctx.prim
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

  ctx.setFocus(#ctx.getButtons() + 1)
  ctx.addIconBtn(16, 194, LCD_W - 32, 42, "TURN OFF HOTSPOT & CONTINUE", "check", C.ACCENT, C.SURF2, C.TEXT, C.BORD_HI, function()
    ctx.sendBpCmd(ctx.CMD_BP_STOP_AP, 0, 0, "Turning off backpack hotspot...")
  end, "AP_STOP", false, 8)

  lcd.drawFilledRectangle(0, 248, LCD_W, 24, C.SURF)
  lcd.drawLine(0, 248, LCD_W, 248, SOLID, C.BORDER)
  local foot = (st.toastMsg ~= "" and now < st.toastUntil) and st.toastMsg or "Press ENTER or tap TURN OFF HOTSPOT & CONTINUE  |  RTN exits"
  lcd.drawText(12, P.vcenter(248, 24, P.FH_SML), foot, ((now < st.toastUntil) and C.ACCENT or C.MUTED) + SMLSIZE)
end

return M
