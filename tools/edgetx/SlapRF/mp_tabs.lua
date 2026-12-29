-- Flat Monochrome Practice Pilot Channels (2), Laps (3), Profile (4) & Settings (5)
local M = ...
local S = M.S
local lcd, pT = lcd, playTone or function() end
local SML, SLD, CTR, RGT, INV, FRC, ERS = SMLSIZE, SOLID, CENTER, RIGHT, INVERS, FORCE or 0, ERASE or 0
local ENX, EPR, EEN, EEX, ELG, ENP, EPP = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT, EVT_VIRTUAL_ENTER_LONG, EVT_VIRTUAL_NEXT_PAGE, EVT_VIRTUAL_PREV_PAGE
local mf, mn, mx, sfmt, smat = math.floor, math.min, math.max, string.format, string.match
local band, bor, bt, rs = bit32.band, bit32.bor, bit32.btest, bit32.rshift

local tab, fI, lP, chAlt, audEd, mEd, shCf, dlCf, unCf, nP = 2, 1, 0, 0, nil, nil, nil, nil, false, nil
local bAct, bLst, bPos, bLap, bCnt = {}, {}, {}, {}, 0

local function addBtn(act, lst, pos, lap)
  bCnt = bCnt + 1; bAct[bCnt], bLst[bCnt], bPos[bCnt], bLap[bCnt] = act, lst, pos, lap
  return fI == bCnt
end

local function poll(pp, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x15 and #d >= 54 then
          M.mark(); local sub, fl = d[6], d[5]
          if sub == 0xFD then M.ack(d[7])
          elseif sub == 0xFE then
            M.ack(d[7]); S.authOn = bt(fl, 8); local nm = M.ascii(d, 10, 16); if nm ~= "" then S.myName = nm end
            local b = bt(fl, 1) and 26 or (bt(fl, 2) and 32 or 0)
            pp.hasElrs = b > 0; S.elrsUid = b > 0 and M.hex6(d, b) or ""
          elseif sub == 0xFF then
            M.ack(d[7]); for ch = 1, 8 do pp.rbSlots[ch][3] = M.ascii(d, 9 + (ch - 1) * 6, 6) end
          else
            pp.onTrack, pp.hasElrs = bt(fl, 2), bt(fl, 16)
            pp.ch, pp.simFly = M.decCh(d[7], "PIT"); M.ack(d[9])
            if d[25] ~= 0xFD then
              for ch = 1, 8 do
                local b, sl = 25 + (ch - 1) * 4, pp.rbSlots[ch]
                sl[1], sl[2] = band(d[b], 7), M.ascii(d, b + 1, 3)
              end
            end
          end
        elseif pg == 0x16 and #d >= 20 then
          M.mark(); pp.lapSeen = true; local hCnt, sc = d[5], d[7]
          if bt(hCnt, 0x80) then
            pp.myLapCnt = band(hCnt, 0x0F); pp.histTot = sc + band(rs(hCnt, 4), 7) * 256
          else pp.myLapCnt = band(hCnt, 0x7F); pp.histTot = pp.myLapCnt end
          M.ack(d[6])
          for i = 1, 5 do
            local b = 9 + (i - 1) * 6; if b + 5 > #d then break end
            local fl = d[b + 3]
            pp.myLaps[i] = { d[b], d[b + 1], d[b + 2] + (bt(hCnt, 0x80) and (rs(fl, 2) * 256) or 0), bt(fl, 1), bt(fl, 2), d[b + 4] + d[b + 5] * 256 }
          end
        else M.commonPkt(pg, d); if pg == 0x20 and (d[6] or 0) == 3 then nP = "BACK_TO_PROFILE" end end
      end
    end
  end
  if M.stepTx(now) or (now - lP) < 40 then return end
  lP = now
  local pg = (tab == 3) and 0x16 or 0x15
  local off = (tab == 3 and (0x80 + band(pp.histSc or 0, 0x1F))) or (tab == 4 and 2) or 0
  if tab == 2 then chAlt = 1 - chAlt; off = chAlt end
  off = band(off, 0x9F)
  if band(mf(now / 100), 1) == 1 then off = bor(off, 0x40) end
  if M.armed(false, true) then off = bor(off, 0x20) end
  M.push(0, 1, pg, off)
end

local function onKey(pp, off, evk)
  if M.armed(pp.simFly) and not off then M.showErr(true); return end
  if off or S.err or shCf or dlCf or unCf then
    if evk == EEX then if off then nP = 1; return end; return "cancel"
    elseif evk == ENX and fI < bCnt then fI = fI + 1
    elseif evk == EPR and fI > 1 then fI = fI - 1
    elseif evk == EEN then return bAct[fI > 0 and fI or 1] end
  elseif tab == 5 and (audEd ~= nil or mEd ~= nil) then
    if evk == EEX then audEd, mEd = nil, nil
    elseif evk == ENX or evk == EPR then
      if audEd ~= nil then audEd = (audEd + (evk == ENX and 1 or -1)) % 3 else mEd = 1 - mEd end
    elseif evk == EEN then
      if mEd ~= nil then
        S.mList, mEd = mEd == 1, nil
        local f = io and io.open("/LOGS/slaprf_menu.txt", "w"); if f then io.write(f, (S.mList and "list" or "carousel") .. ",drone,chrono"); io.close(f) end
        pT(1560, 45, 0, PLAY_NOW or 0); M.toast("Menu -> " .. (S.mList and "LIST" or "CAR"), 120)
      else
        local prev, v = pp.audio, (audEd == 0 or audEd == 1) and audEd or 2
        pp.audio, audEd = v, nil
        local f = io and io.open("/LOGS/slaprf_audio.txt", "w")
        if f then io.write(f, tostring(v)); io.close(f) end
        if (v == 2) ~= (prev == 2) then
          if playFile then playFile("/SCRIPTS/TOOLS/SlapRF/snd/ann_" .. (v == 2 and "on" or "off") .. ".wav")
          else pT(v == 2 and 1760 or 880, 55, 0, PLAY_NOW or 0) end
        elseif v == 1 and prev ~= 1 then pT(1760, 65, 0, PLAY_NOW or 0) end
        M.toast("Lap Audio -> " .. ((v == 0 and "OFF") or (v == 1 and "BEEP") or "VOICE"), 120)
      end
    end
  elseif evk == EEX then nP = { page = "mp_run", opts = { tab = 0 } }
  elseif evk == ENP then
    if tab >= 5 then nP = { page = "mp_run", opts = { tab = 1 } } else tab, fI, lP = tab + 1, 1, 0 end
  elseif evk == EPP then
    if tab <= 2 then nP = { page = "mp_run", opts = { tab = 1 } } else tab, fI, lP = tab - 1, 1, 0 end
  elseif bCnt > 0 then
    local lst, pos, lap = bLst[fI], bPos[fI], bLap[fI]
    if evk == ENX then
      if lst == "ch" and pos == 6 and pp.chTop < 1 then pp.chTop, fI = 1, 5
      elseif lst == "hist" and pos == 5 and pp.histSc + 5 < mx(pp.histTot, pp.myLapCnt) then pp.histSc, lP = pp.histSc + 1, 0
      elseif fI < bCnt then fI = fI + 1 end
    elseif evk == EPR then
      if lst == "ch" and pos == 1 and pp.chTop > 0 then pp.chTop, fI = 0, 2
      elseif lst == "hist" and pos == 1 and pp.histSc > 0 then pp.histSc, lP = pp.histSc - 1, 0
      elseif fI > 1 then fI = fI - 1 end
    elseif evk == ELG and tab == 3 and lap and lap[4] then dlCf, fI = lap, 1
    elseif evk == EEN then return bAct[fI > 0 and fI or 1] end
  end
end

local function drawMain(pp, now, ov, LW)
  if tab == 2 then
    M.hdr(now, "CHANNELS", pp.ch ~= "PIT" and ("USING " .. pp.ch) or "--")
    local top, cw = mn(1, mx(0, pp.chTop or 0)), mf((LW - 6) / 2); pp.chTop = top
    for r = 0, 2 do
      for c = 0, 1 do
        local ch = (top + r) * 2 + c + 1
        local sl, x, y = pp.rbSlots[ch] or { 0, "", "" }, c * (cw + 2), 12 + r * 12
        local l = "R" .. ch .. " " .. ((sl[1] == 1 and "YOU") or (sl[1] == 3 and "SHAR")
          or (sl[1] == 2 and M.clip(sl[3] ~= "" and sl[3] or sl[2], mf((cw - 24) / 5))) or "FREE")
        local f = addBtn(ch, "ch", r * 2 + c + 1)
        if f then lcd.drawFilledRectangle(x, y, cw, 10, FRC) else lcd.drawRectangle(x, y, cw, 10, SLD) end
        lcd.drawText(x + 2, y + 2, l, SML + (f and INV or 0))
      end
    end
    M.scroll(12, 36, top, 3, 4)
    M.softkeys(addBtn, pp.onTrack and "LEAVE TRACK" or "NOT ON TRACK", "leave")
  elseif tab == 3 then
    local tot = mx(pp.histTot, pp.myLapCnt)
    local fLap = (not ov) and pp.myLaps[fI]
    if fLap and fLap[3] > 0 and fLap[4] then M.hdr(nil, "Hold ENTER to delete", "")
    else M.hdr(now, "LAPS", tot .. " LAPS") end
    local cnt = mn(5, pp.myLapCnt)
    if cnt == 0 then lcd.drawText(mf(LW / 2), 30, pp.lapSeen and "No laps recorded yet" or M.hdr(now, true), SML + CTR)
    else
      local rw = (tot > 5) and (LW - 4) or LW
      for i = 1, cnt do
        local l, y = pp.myLaps[i], 12 + (i - 1) * 10
        local foc = addBtn(10 + i, "hist", i, l)
        if foc then lcd.drawFilledRectangle(0, y, rw, 9, FRC) end
        local fl, lt, tm = SML + (foc and INV or 0), "L" .. l[3], M.fmtCs(l[6])
        lcd.drawText(2, y + 1, lt, fl)
        if l[5] and not l[4] then lcd.drawText(34, y + 1, "PB", fl) end
        lcd.drawText(rw - 2, y + 1, tm, fl + RGT)
        if l[4] then
          local stFl = foc and ERS or FRC
          lcd.drawLine(2, y + 4, 2 + #lt * 6 - 1, y + 4, SLD, stFl); lcd.drawLine(rw - 2 - #tm * 6, y + 4, rw - 2, y + 4, SLD, stFl)
        end
      end
      M.scroll(12, 50, pp.histSc or 0, 5, tot)
    end
  elseif tab == 4 then
    M.hdr(now, "PROFILE", pp.hasElrs and "PAIRED" or "UNPAIRED")
    lcd.drawText(2, 13, M.clip(S.myName, 14), BOLD); lcd.drawText(LW - 2, 14, pp.ch ~= "PIT" and pp.ch or "--", SML + RGT)
    lcd.drawText(2, 26, "ELRS UID", SML); lcd.drawText(2, 35, S.elrsUid ~= "" and S.elrsUid or "Not bound", SML)
    M.softkeys(addBtn, S.authOn and "SIGN OUT" or "SWITCH", "out", not S.authOn and "UNPAIR", "unp_ask")
  else
    M.hdr(now, "SETTINGS", (audEd or mEd) and "ROLL/ENT" or "PREFS")
    local am = audEd or pp.audio or 2
    local aLbl = (am == 0 and "OFF") or (am == 1 and "BEEP") or "VOICE"
    if addBtn("aud") or audEd then M.chev(2, 17) end
    lcd.drawText(6, 15, "Lap Audio", SML)
    M.dotBox(LW - 44, 13, 42, 10, aLbl, audEd)
    if addBtn("menu") or mEd then M.chev(2, 30) end
    lcd.drawText(6, 28, "Menu Style", SML)
    M.dotBox(LW - 44, 26, 42, 10, (mEd == 1 or (not mEd and S.mList)) and "LIST" or "CAR", mEd)
  end
end

return {
  init = function(opts)
    local pp = S.pp or { ch = "PIT" }; S.pp = pp
    pp.myLaps, pp.myLapCnt, pp.histTot, pp.histSc, pp.chTop = pp.myLaps or {}, pp.myLapCnt or 0, pp.histTot or 0, pp.histSc or 0, pp.chTop or 0
    if not pp.rbSlots or pp.rbSlots[1][1] == nil then
      local rb = {}; for i = 1, 8 do rb[i] = { 0, "", "" } end; pp.rbSlots = rb
    end
    if pp.audio == nil then
      pp.audio = 2
      local f = io and io.open("/LOGS/slaprf_audio.txt", "r")
      if f then local r = io.read(f, 4) or ""; io.close(f); local v = tonumber(smat(r, "(%d)")); if v and v <= 2 then pp.audio = v end end
    end
    tab, fI, lP, audEd, mEd, shCf, dlCf, unCf, nP = (opts and opts.tab) or 2, 1, 0, nil, nil, nil, nil, false, nil
  end,
  run = function(evk)
    if evk == nil then return 2 end
    local pp, now = S.pp, getTime(); pp.myLaps = pp.myLaps or {}
    poll(pp, now)
    local off = M.offline(now)
    local act = (evk ~= 0) and onKey(pp, off, evk) or nil
    if type(act) == "number" then
      if act <= 8 then
        local sl = pp.rbSlots[act]
        if sl then
          if sl[1] == 1 or sl[1] == 3 then M.send(0x47, 0, 0, "Released " .. pp.ch)
          elseif sl[1] == 2 then shCf, fI = { act, sl[3] ~= "" and sl[3] or sl[2] }, 1
          else M.send(0x47, act, 0, "Claimed R" .. act) end
        end
      else
        local l = pp.myLaps[act - 10]
        if l then M.send(0x49, l[1], l[2], (l[4] and "Restored L" or "Scratched L") .. l[3]); lP = 0 end
      end
    elseif act == "leave" then if pp.onTrack then M.send(0x47, 0, 0, "Left Track") end
    elseif act == "out" then M.send(0x41, 2, 2, S.authOn and "Signed Out" or "Switched"); nP = "BACK_TO_PROFILE"
    elseif act == "unp_ask" then unCf, fI = true, 1
    elseif act == "unp_yes" then unCf = false; M.send(0x41, 2, 0, "Unpaired Radio"); nP = "BACK_TO_PROFILE"
    elseif act == "aud" then audEd = pp.audio or 2
    elseif act == "menu" then mEd = S.mList and 1 or 0
    elseif act == "wifi" then nP = "OPEN_WIFI"
    elseif act == "retry" then S.offTry = not S.offTry; if S.offTry then lP = 0 end
    elseif act == "cancel" then S.err, shCf, dlCf, unCf, fI = nil, nil, nil, false, 1
    elseif act == "del_yes" and dlCf then local d = dlCf; dlCf, fI = nil, 1; M.send(0x4F, d[1], d[2], "Deleted L" .. d[3]); lP = 0
    elseif act == "sh_yes" and shCf then local c = shCf[1]; shCf, fI = nil, 1; M.send(0x47, 0x10 + c, 0, "Sharing R" .. c) end
    if nP then local r = nP; nP = nil; return r end
    bCnt = 0; lcd.clear()
    local LW, ov = LCD_W, off or S.err ~= nil or shCf ~= nil or dlCf ~= nil or unCf
    local sf = fI; if ov or S.lockMd then fI = 0 end
    drawMain(pp, now, ov or S.lockMd, LW)
    if ov then
      fI, bCnt = sf, 0
      if off then
        if fI < 1 or fI > 2 then fI = 1 end
        M.drawModal(addBtn, now, "wifi", "retry")
      else
        local t, l1, l2, b1, a1, b2, a2 = S.err and S.err.title, S.err and M.clip(S.err.msg or "", 19), nil, "DISMISS", "cancel"
        if dlCf then
          t, l1, l2, b1, b2, a2 = "DELETE LAP?", M.clip(sfmt("Delete L%d (%.2f)?", dlCf[3], dlCf[6] / 100), 19), "Cannot be undone.", "CANCEL", "DELETE", "del_yes"
        elseif unCf then t, l1, l2, b1, b2, a2 = "UNPAIR RADIO?", "Remove bind from", "SlapRF profile?", "CANCEL", "UNPAIR", "unp_yes"
        elseif shCf then t, l1, l2, b1, b2, a2 = "SHARE R" .. shCf[1] .. "?", "Share with " .. M.clip(shCf[2], 7), "Fly one at a time!", "CANCEL", "SHARE", "sh_yes"
        else fI = 1 end
        if b2 and (fI < 1 or fI > 2) then fI = 1 end
        M.frame(4, 11, LW - 10, 49, t); lcd.drawText(8, 22, l1, SML)
        if l2 then lcd.drawText(8, 31, l2, SML) end
        M.softkeys(addBtn, b1, a1, b2 or 1, a2, nil, 1)
      end
    end
    if fI > bCnt and bCnt > 0 then fI = 1 end
    return 0
  end,
}
