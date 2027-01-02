-- Flat Monochrome Practice Pilot Menu (0) & My Practice (1) (STM32F407 Boxer RAM-optimized)
local M = ...
local S = M.S
local lcd, LW = lcd, LCD_W
local FRC, SML, INV, CTR, RGT, SLD, DOT, DBL = FORCE or 0, SMLSIZE, INVERS, CENTER, RIGHT, SOLID, DOTTED, DBLSIZE
local ENX, EPR, EEN, EEX = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT
local mf, mn, mx = math.floor, math.min, math.max
local band, bor, bt = bit32.band, bit32.bor, bit32.btest

local function ensurePP()
  local pp = S.pp
  if not pp then
    local rb = {}
    for i = 1, 8 do rb[i] = { st = 0, who = "", whoFull = "", youArm = false, othArm = false } end
    pp = {
      ch = "PIT", onTrack = false, isNewPb = false, sessRun = false, hasElrs = false, chShared = false, otherArm = false,
      simFly = false, laps = 0, lastCs = 0, pbCs = 0, best3Cs = 0, rbSlots = rb,
      histTot = 0, histSc = 0, chTop = 0, menuSc = 0, lastVtx = -1, colTick = 0, audio = nil,
    }
    S.pp = pp
  end
  if pp.lastVtx == nil then
    if not pp.rbSlots then
      local rb = {}; for i = 1, 8 do rb[i] = { st = 0, who = "", whoFull = "", youArm = false, othArm = false } end; pp.rbSlots = rb
    end
    pp.ch, pp.histTot, pp.histSc, pp.chTop = pp.ch or "PIT", pp.histTot or 0, pp.histSc or 0, pp.chTop or 0
    pp.laps, pp.lastCs, pp.pbCs, pp.best3Cs, pp.lastVtx, pp.colTick, pp.menuSc = pp.laps or 0, pp.lastCs or 0, pp.pbCs or 0, pp.best3Cs or 0, -1, 0, pp.menuSc or 0
  end
  return pp
end

local function rwAud(st, m)
  if m == nil then
    if st.audio == nil then
      st.audio = 2
      if io and io.open then
        local ok, f = pcall(io.open, "/LOGS/slaprf_audio.txt", "r")
        if ok and f then
          local ok2, r = pcall(io.read, f, 4); if io.close then pcall(io.close, f) end
          local v = ok2 and tonumber(string.match(r or "", "(%d)")) or nil
          if v == 0 or v == 1 or v == 2 then st.audio = v end
        end
      end
    end
    return st.audio
  end
  st.audio = (m == 0 or m == 1 or m == 2) and m or 2
  if io and io.open then
    local ok, f = pcall(io.open, "/LOGS/slaprf_audio.txt", "w")
    if ok and f then
      if io.write then pcall(io.write, f, tostring(st.audio)) end
      if io.close then pcall(io.close, f) end
    end
  end
end

local function sayLap(pp, lastCs, pbCs, laps)
  local m = rwAud(pp); if m == 0 or not lastCs or lastCs <= 0 then return end
  if playTone then
    if pbCs and pbCs > 0 and lastCs <= pbCs and (laps or 0) > 1 then playTone(1560, 80, 25, PLAY_NOW or 0); playTone(2180, 120, 0)
    else playTone(1860, 115, 0, PLAY_NOW or 0) end
  end
  if m >= 2 and playNumber then
    local sec, rem = mf(lastCs / 100), lastCs % 100
    playNumber(sec, 0, 0)
    if rem > 0 and rem < 10 then playNumber(0, 0, 0); playNumber(rem, 0, 0) elseif rem >= 10 then playNumber(rem, 0, 0) end
  end
end

local tab, fI, lP, wO, vEd, nP, btns = 0, 1, 0, false, nil, nil, {}

local function addBtn(act, meta)
  local idx = #btns + 1; local b = meta or {}; b.act = act; btns[idx] = b
  return fI == idx
end
local function drawBtn(x, y, w, h, lbl, act)
  local foc = addBtn(act)
  if foc then lcd.drawFilledRectangle(x, y, w, h, FRC) else lcd.drawRectangle(x, y, w, h, SLD) end
  lcd.drawText(x + mf(w / 2), y + mf((h - 6) / 2), lbl, SML + CTR + (foc and INV or 0))
end

local function parseMain(pp, d)
  if #d < 54 then return end
  M.mark()
  local sub = d[6] or 0
  if sub == 0xFD or sub == 0xFE or sub == 0xFF then M.ack(d[7] or 0); return end
  local fl = d[5] or 0
  pp.sessRun, pp.onTrack, pp.isNewPb = bt(fl, 1), bt(fl, 2), bt(fl, 4)
  pp.hasElrs, pp.chShared, pp.otherArm = bt(fl, 16), bt(fl, 32), bt(fl, 128)
  S.mySlot = sub; pp.ch, pp.simFly = M.decCh(band(d[7], pp.onTrack and 255 or 128), "PIT")
  local vSeq = d[8] or 0
  if pp.lastVtx >= 0 and vSeq ~= pp.lastVtx and pp.ch ~= "PIT" then M.toast("VTX synced " .. pp.ch, 170) end
  pp.lastVtx = vSeq; M.ack(d[9] or 0)
  local nm = M.ascii(d, 11, 7)
  if (d[25] or 0) == 0xFD then
    local fn = M.ascii(d, 42, 14); if fn ~= "" then S.myName = fn elseif nm ~= "" then S.myName = nm end
  elseif nm ~= "" and (S.myName == "" or string.sub(S.myName, 1, #nm) ~= nm) then S.myName = nm end
  pp.laps = d[18] or 0
  pp.lastCs = (d[19] or 0) + (d[20] or 0) * 256
  pp.pbCs = (d[21] or 0) + (d[22] or 0) * 256
  pp.best3Cs = (d[23] or 0) + (d[24] or 0) * 256
  local cc = nil
  if (d[25] or 0) == 0xFD then
    local l16 = (d[40] or 0) + (d[41] or 0) * 256
    if l16 > 0 or pp.laps == 0 then pp.laps = l16 end; cc = d[56] or 0
  else
    for ch = 1, 8 do
      local b = 25 + (ch - 1) * 4; local rs, sl = d[b] or 0, pp.rbSlots[ch]
      sl.st, sl.youArm, sl.othArm, sl.who = band(rs, 7), bt(rs, 64), bt(rs, 128), M.ascii(d, b + 1, 3)
    end
  end
  local ann = false
  if pp.lastAnn == nil or pp.laps == 0 then pp.lastAnn = pp.laps
  elseif pp.laps ~= pp.lastAnn then
    pp.lastAnn = pp.laps; if tab == 1 and pp.lastCs > 0 then sayLap(pp, pp.lastCs, pp.pbCs, pp.laps); ann = true end
  end
  if cc ~= nil then
    if pp.lastCc == nil or cc == 0 then pp.lastCc = cc
    elseif cc ~= pp.lastCc then
      pp.lastCc = cc; if (not ann) and tab == 1 and rwAud(pp) > 0 and playTone then playTone(1860, 115, 0, PLAY_NOW or 0) end
    end
  end
end

local function onOut() nP = "BACK_TO_PROFILE" end

local function poll(pp, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        if d[4] == 0x15 then parseMain(pp, d) else M.commonPkt(d[4], d, onOut) end
      end
    end
  end
  local offNow = M.offline(now)
  if offNow ~= wO then
    wO, fI, S.offTry = offNow, 1, nil
    if offNow then S.tx = nil; if playTone then playTone(300, 160, 0) end
    else
      M.toast("Reconnected", 130); if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate caches after reconnect/server restart.
      lP = 0
    end
  end
  local armNow, hwArm = M.armed(pp.simFly), M.armed(false, true)
  if hwArm ~= S.lastArm then
    S.lastArm = hwArm
    if M.online(now) and S.mySlot > 0 then local seq = S.nextSeq; S.nextSeq = (S.nextSeq % 250) + 1; M.push(seq, 0x4C, hwArm and 1 or 0, 0); lP = 0 end
  end
  if armNow and pp.otherArm and (now - pp.colTick) >= 180 then pp.colTick = now; if playTone then playTone(440, 150, 0) end end
  if M.stepTx(now) then return end
  local fly = (tab == 1 and rwAud(pp) > 0 and (pp.sessRun or armNow))
  if (now - lP) >= (offNow and (S.offTry and 25 or 55) or (fly and 12 or 40)) then
    lP = now
    local off = (tab == 1) and 4 or 0
    if band(mf(now / (offNow and 55 or 100)), 1) == 1 then off = bor(off, 0x40) end
    if hwArm then off = bor(off, 0x20) end
    M.push(0, 1, 0x15, off)
  end
end

local function execAct(pp, a)
  if a == "my" then tab, fI, lP = 1, 1, 0
  elseif a == "vw" then vEd = 0
  elseif a == "togV" then
    local nxt = (rwAud(pp) > 0) and 0 or 2; rwAud(pp, nxt)
    if playFile then playFile(nxt > 0 and "/SCRIPTS/TOOLS/SlapRF/snd/ann_on.wav" or "/SCRIPTS/TOOLS/SlapRF/snd/ann_off.wav")
    elseif playTone then playTone(nxt > 0 and 1760 or 880, 55, 0, PLAY_NOW or 0) end
    M.toast(nxt > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
  elseif a == "wifi" then nP = "OPEN_WIFI"
  elseif a == "retry" then S.offTry = not S.offTry; if S.offTry then lP = 0 end
  elseif a == "err_ok" then S.err, fI = nil, 1
  elseif type(a) == "number" then nP = { page = "mp_tabs", opts = { tab = a } } end
end

local function myStatus(pp, arm)
  if arm and pp.otherArm then return "DISARM!" end
  if not pp.onTrack or pp.ch == "PIT" then return "--" end
  if arm then return "FLYING " .. pp.ch end
  return pp.otherArm and (pp.ch .. " IN AIR") or (pp.chShared and ("SHARING " .. pp.ch) or ("USING " .. pp.ch))
end

local function drawUI(pp, now)
  btns = {}; lcd.clear()
  local off, ov, sf = M.offline(now), (M.offline(now) or S.err ~= nil or S.lockMd), fI
  if ov then fI, vEd = 0, nil end
  local arm = M.armed(pp.simFly)
  if tab == 0 then
    M.hdr(now, "PRACTICE PILOT", pp.ch ~= "PIT" and pp.ch or "--")
    local am = rwAud(pp); local aLbl = (am == 0 and "OFF") or (am == 1 and "BEEP") or "VOICE"
    local rows = {}
    if S.canDirect then rows[1] = { "Current View", nil, "vw" } end
    rows[#rows + 1] = { "My Practice", pp.laps > 0 and (pp.laps .. " LAPS") or "--", "my" }
    rows[#rows + 1] = { "Channels",    myStatus(pp, arm),                            2 }
    rows[#rows + 1] = { "Laps",        "PB " .. M.fmtCs(pp.pbCs),                    3 }
    rows[#rows + 1] = { "Profile",     M.clip(S.myName, 9),                          4 }
    rows[#rows + 1] = { "Settings",    aLbl,                                         5 }
    local vis, nR = 5, #rows
    pp.menuSc = mx(0, mn(mx(0, nR - vis), pp.menuSc or 0))
    local rw = (nR > vis) and (LW - 4) or LW
    for i = 1, mn(vis, nR - pp.menuSc) do
      local idx, y = pp.menuSc + i, 12 + (i - 1) * 10
      if addBtn(rows[idx][3], { pos = i, vis = vis, n = nR }) then M.chev(2, y + 4) end
      lcd.drawText(6, y + 1, rows[idx][1], SML)
      if rows[idx][3] == "vw" then M.dotBox(rw - 35, y - 1, 34, 10, vEd == 1 and "DIR" or "PILOT", vEd ~= nil)
      else lcd.drawText(rw - 2, y + 1, rows[idx][2], SML + RGT) end
    end
    M.scroll(12, 50, pp.menuSc, vis, nR)
  else
    M.hdr(now, S.myName ~= "" and M.clip(S.myName, 14) or "MY PRACTICE", arm and ("FLY " .. (pp.ch ~= "PIT" and pp.ch or "--")) or (pp.ch ~= "PIT" and pp.ch or "--"))
    lcd.drawText(2, 13, arm and "IN FLIGHT" or "LAST", SML)
    if arm then lcd.drawText(LW - 2, 13, pp.otherArm and "DISARM!" or "LOCKED", SML + RGT + INV)
    else
      if pp.isNewPb then lcd.drawText(LW - 44, 13, "PB!", SML + RGT + INV) end
      drawBtn(LW - 40, 11, 38, 10, (rwAud(pp) > 0) and "V:ON" or "V:OFF", "togV")
    end
    lcd.drawText(2, 23, M.fmtCs(pp.lastCs), DBL + (pp.isNewPb and INV or 0))
    lcd.drawLine(0, 41, LW - 1, 41, DOT, FRC)
    local c1, c2, c3 = mf(LW * 0.14), mf(LW / 2), LW - mf(LW * 0.14)
    lcd.drawText(c1, 45, "LAPS", SML + CTR); lcd.drawText(c2, 45, "BEST", SML + CTR); lcd.drawText(c3, 45, "3-CON", SML + CTR)
    lcd.drawText(c1, 54, pp.laps > 0 and tostring(pp.laps) or "--", SML + CTR)
    lcd.drawText(c2, 54, M.fmtCs(pp.pbCs), SML + CTR); lcd.drawText(c3, 54, M.fmtCs(pp.best3Cs), SML + CTR)
  end
  if ov then
    fI, btns = sf, {}
    local mw = LW - 10
    if off then
      if fI < 1 or fI > 2 then fI = 1 end
      M.drawModal(addBtn, now, "wifi", "retry")
    elseif S.err then
      fI = 1; M.frame(4, 11, mw, 49, S.err.title); lcd.drawText(8, 22, M.clip(S.err.msg or "", 19), SML)
      drawBtn(8, 46, mw - 8, 10, "DISMISS", "err_ok")
    end
  end
end

local function handleEvent(pp, evk)
  local now = getTime()
  if M.armed(pp.simFly) and not M.offline(now) then if evk ~= 0 then M.showErr(true) end; return false end
  if M.offline(now) or S.err then
    if evk == EEX then if M.offline(now) then return true end; S.err, fI = nil, 1
    elseif evk == ENX and fI < #btns then fI = fI + 1
    elseif evk == EPR and fI > 1 then fI = fI - 1
    elseif evk == EEN then local b = btns[fI > 0 and fI or 1]; if b and b.act then execAct(pp, b.act) end end
    return false
  end
  if tab == 0 and vEd ~= nil then
    if evk == EEX then vEd = nil
    elseif evk == ENX or evk == EPR then vEd = 1 - vEd
    elseif evk == EEN then local s = vEd == 1; vEd = nil; if s then nP = "SWITCH_TO_DIR" end end
    return false
  end
  if evk == EEX then
    if tab > 0 then
      if not S.mList then nP = { page = "m_car" } else tab, fI, lP = 0, 1, 0 end
      return false
    end
    nP = "BACK_TO_EVENTS"; return false
  end
  if evk == EVT_VIRTUAL_NEXT_PAGE then
    if tab == 0 then tab, fI, lP = 1, 1, 0 else nP = { page = "mp_tabs", opts = { tab = 2 } } end; return false
  elseif evk == EVT_VIRTUAL_PREV_PAGE then nP = { page = "mp_tabs", opts = { tab = 5 } }; return false end
  local n = #btns; if n == 0 then return false end
  local cur = btns[fI]
  if evk == ENX then
    if cur and cur.vis and cur.pos == cur.vis and (pp.menuSc + cur.vis) < cur.n then pp.menuSc = pp.menuSc + 1
    elseif fI < n then fI = fI + 1 end
  elseif evk == EPR then
    if cur and cur.vis and cur.pos == 1 and pp.menuSc > 0 then pp.menuSc = pp.menuSc - 1
    elseif fI > 1 then fI = fI - 1 end
  elseif evk == EEN then local b = btns[fI > 0 and fI or 1]; if b and b.act then execAct(pp, b.act) end end
  return false
end

return {
  init = function(opts) ensurePP(); tab, fI, lP, vEd, nP, S.app = (opts and opts.tab) or 0, 1, 0, nil, nil, "pp" end,
  run = function(event)
    if event == nil then return 2 end
    local pp, now = ensurePP(), getTime()
    poll(pp, now)
    if event ~= 0 and handleEvent(pp, event) then return 1 end
    if nP then local r = nP; nP = nil; return r end
    drawUI(pp, now)
    if fI > #btns and #btns > 0 then fI = 1 end
    return 0
  end,
}
