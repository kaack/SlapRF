-- Flat Monochrome Race Pilot Profile (4) & Settings (6)
local M = ...
local S = M.S
local SML, SLD, CTR, RGT, INV, FRC, LW = SMLSIZE or 0, SOLID, CENTER, RIGHT, INVERS, FORCE or 0, LCD_W
local ENX, EPR, EEN, EEX = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT

local function ensureRP()
  local rp = S.rp; if not rp then rp = {}; S.rp = rp end
  rp.ch, rp.gUid, rp.rUid = rp.ch or "--", rp.gUid or "", rp.rUid or ""
  if rp.audio == nil then
    rp.audio = 2
    if io and io.open then
      local ok, f = pcall(io.open, "/LOGS/slaprf_audio.txt", "r")
      if ok and f then
        local ok2, r = pcall(io.read, f, 4); pcall(io.close, f)
        local v = ok2 and tonumber(string.match(r or "", "(%d)"))
        if v and v <= 2 then rp.audio = v end
      end
    end
  end
  return rp
end

local tab, focusIdx, lastPoll, audioEdit, menuEdit, unpairConf, dncConf, nextPg, buttons = 4, 1, 0, nil, nil, false, nil, nil, {}

local function addBtn(fn) local idx = #buttons + 1; buttons[idx] = { action = fn }; return focusIdx == idx end
local function drawBtn(x, y, w, h, lbl, fn)
  local foc = addBtn(fn)
  if foc then lcd.drawFilledRectangle(x, y, w, h, FRC) else lcd.drawRectangle(x, y, w, h, SLD) end
  lcd.drawText(x + math.floor(w / 2), y + math.floor((h - 6) / 2), lbl, SML + CTR + (foc and INV or 0))
end

local function commitAudio(rp, v)
  local prev = rp.audio
  rp.audio = (v == 0 or v == 1) and v or 2
  if io and io.open then
    local ok, f = pcall(io.open, "/LOGS/slaprf_audio.txt", "w")
    if ok and f then pcall(io.write, f, tostring(rp.audio)); pcall(io.close, f) end
  end
  if rp.audio == 2 and prev ~= 2 then
    if playFile then playFile("/SCRIPTS/TOOLS/SlapRF/snd/ann_on.wav") elseif playTone then playTone(1760, 55, 0, PLAY_NOW or 0) end
  elseif prev == 2 and rp.audio ~= 2 then
    if playFile then playFile("/SCRIPTS/TOOLS/SlapRF/snd/ann_off.wav") elseif playTone then playTone(880, 55, 0, PLAY_NOW or 0) end
  elseif rp.audio == 1 and prev ~= 1 and playTone then
    playTone(1760, 65, 0, PLAY_NOW or 0)
  end
  M.toast("Lap Audio -> " .. ((rp.audio == 0 and "OFF") or (rp.audio == 1 and "BEEP") or "VOICE"), 120)
end

local function doOut(goClaim)
  dncConf = nil; local rp = ensureRP(); rp.hasRun = false
  if goClaim then S.mySlot = 0; M.send(0x41, 3, 0, "Unpaired Radio") else M.send(0x41, 3, 2, S.authOn and "Signed Out" or "Switched") end
  nextPg = "BACK_TO_PROFILE"
end

local function poll(rp, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x15 and (d[6] or 0) == 0xFE and #d >= 37 then
          M.mark(); M.ack(d[7] or 0); local nm = M.ascii(d, 10, 16, "---"); if nm ~= "---" then S.myName = nm end
          local flB = d[5] or 0; S.authOn = bit32.btest(flB, 8)
          rp.gUid = bit32.btest(flB, 0x01) and M.hex6(d, 26) or ""
          rp.rUid = bit32.btest(flB, 0x02) and M.hex6(d, 32) or ""
        else M.commonPkt(pg, d, function() nextPg = "BACK_TO_PROFILE" end) end
      end
    end
  end
  if M.stepTx(now) or tab == 6 or (now - lastPoll) < 40 then return end
  lastPoll = now
  local off = 2 + (bit32.band(math.floor(now / 100), 1) == 1 and 0x40 or 0) + (M.armed(false) and 0x20 or 0)
  M.push(0, 0x01, 0x17, off)
end

local function drawUI(rp, now)
  buttons = {}; lcd.clear()
  local ov = S.err ~= nil or unpairConf or dncConf ~= nil; local sf = focusIdx; if ov then focusIdx = 0 end
  if tab == 4 then
    local paired = rp.gUid ~= "" or rp.rUid ~= "" or S.mySlot > 0
    M.hdr(now, "PROFILE", paired and "PAIRED" or "UNPAIRED")
    lcd.drawText(2, 13, M.clip(S.myName, 14), BOLD); lcd.drawText(LW - 2, 14, rp.ch or "--", SML + RGT)
    lcd.drawText(2, 26, "ELRS UID", SML)
    lcd.drawText(2, 35, rp.rUid ~= "" and rp.rUid or (rp.gUid ~= "" and rp.gUid or "Not bound"), SML)
    M.softkeys(addBtn,
      S.authOn and "SIGN OUT" or "SWITCH", function() if rp.hasRun then dncConf = { goClaim = false }; focusIdx = 1 else doOut(false) end end,
      not S.authOn and "UNPAIR", function() unpairConf = true; focusIdx = 1 end)
  else
    M.hdr(now, "SETTINGS", (audioEdit ~= nil or menuEdit ~= nil) and "ROLL/ENT" or "PREFS")
    local am = audioEdit ~= nil and audioEdit or rp.audio
    local aLbl, isEd = (am == 0 and "OFF") or (am == 1 and "BEEP") or "VOICE", audioEdit ~= nil
    if addBtn(function() audioEdit = rp.audio end) or isEd then M.chev(2, 17) end
    lcd.drawText(6, 15, "Lap Audio", SML)
    M.dotBox(LW - 44, 13, 42, 10, aLbl, isEd)
    local mEd = menuEdit ~= nil
    if addBtn(function() menuEdit = S.mList and 1 or 0 end) or mEd then M.chev(2, 30) end
    lcd.drawText(6, 28, "Menu Style", SML)
    M.dotBox(LW - 44, 26, 42, 10, mEd and (menuEdit == 1 and "LIST" or "CAR") or (S.mList and "LIST" or "CAR"), mEd)
  end
  if ov then
    focusIdx = sf; buttons = {}
    local mx, my, mw, mh = 4, 11, LW - 10, 49; local bw = math.floor((mw - 12) / 2)
    if unpairConf then
      M.frame(mx, my, mw, mh, "UNPAIR RADIO?")
      lcd.drawText(mx + 4, my + 11, "Remove bind from", SML); lcd.drawText(mx + 4, my + 20, "SlapRF profile?", SML)
      drawBtn(mx + 4, my + 35, bw, 10, "CANCEL", function() unpairConf = false; focusIdx = 1 end)
      drawBtn(mx + 8 + bw, my + 35, bw, 10, "UNPAIR", function() unpairConf = false; if rp.hasRun then dncConf = { goClaim = true }; focusIdx = 1 else doOut(true) end end)
    elseif dncConf then
      M.frame(mx, my, mw, mh, S.authOn and "FORFEIT & SIGN OUT?" or "FORFEIT & SWITCH?")
      lcd.drawText(mx + 4, my + 11, "Checkout forfeits", SML); lcd.drawText(mx + 4, my + 20, "your heats (DNC).", SML)
      drawBtn(mx + 4, my + 35, bw, 10, "CANCEL", function() dncConf = nil; focusIdx = 1 end)
      drawBtn(mx + 8 + bw, my + 35, bw, 10, "FORFEIT", function() doOut(dncConf.goClaim) end)
    else
      focusIdx = 1; M.frame(mx, my, mw, mh, S.err.title)
      lcd.drawText(mx + 4, my + 11, M.clip(S.err.msg or "", 19), SML)
      drawBtn(mx + 4, my + 35, mw - 8, 10, "DISMISS", function() S.err = nil; focusIdx = 1 end)
    end
  end
end

return {
  init = function(opts) ensureRP(); tab, focusIdx, lastPoll, audioEdit, menuEdit, unpairConf, dncConf, nextPg = (opts and opts.tab) or 4, 1, 0, nil, nil, false, nil, nil end,
  run = function(ev)
    if ev == nil then return 2 end
    local rp, now = ensureRP(), getTime()
    poll(rp, now)
    if S.err or unpairConf or dncConf then
      if ev == EEX then S.err, unpairConf, dncConf, focusIdx = nil, false, nil, 1
      elseif ev == ENX and focusIdx < #buttons then focusIdx = focusIdx + 1
      elseif ev == EPR and focusIdx > 1 then focusIdx = focusIdx - 1
      elseif ev == EEN then local b = buttons[focusIdx > 0 and focusIdx or 1]; if b and b.action then b.action() end end
    elseif tab == 6 and (audioEdit ~= nil or menuEdit ~= nil) then
      if ev == EEX then audioEdit, menuEdit = nil, nil
      elseif ev == ENX or ev == EPR then
        if audioEdit ~= nil then audioEdit = (audioEdit + (ev == ENX and 1 or -1)) % 3 else menuEdit = 1 - menuEdit end
      elseif ev == EEN then
        if audioEdit ~= nil then commitAudio(rp, audioEdit); audioEdit = nil
        else
          S.mList, menuEdit = menuEdit == 1, nil
          local f = io and io.open("/LOGS/slaprf_menu.txt", "w"); if f then io.write(f, (S.mList and "list" or "carousel") .. ",drone,chrono"); io.close(f) end
          if playTone then playTone(1560, 45, 0, PLAY_NOW or 0) end; M.toast("Menu -> " .. (S.mList and "LIST" or "CAR"), 120)
        end
      end
    elseif ev == EEX then return { page = "mr_run", opts = { tab = 0 } }
    elseif ev == ENX and focusIdx < #buttons then focusIdx = focusIdx + 1
    elseif ev == EPR and focusIdx > 1 then focusIdx = focusIdx - 1
    elseif ev == EEN then local b = buttons[focusIdx > 0 and focusIdx or 1]; if b and b.action then b.action() end end
    if nextPg then local r = nextPg; nextPg = nil; return r end
    drawUI(rp, now)
    if #buttons > 0 and (focusIdx < 1 or focusIdx > #buttons) then focusIdx = 1 end
    return 0
  end,
  hitboxes = function() return buttons end,
}
