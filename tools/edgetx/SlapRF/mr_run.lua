-- Flat Monochrome Race Pilot Menu (0) & My Race (1) (STM32F407 Boxer RAM-optimized)
local M = ...
local S = M.S
local FRC = FORCE or 0
local mf, mn, mx = math.floor, math.min, math.max
local band, bt = bit32.band, bit32.btest
local sfmt, smat = string.format, string.match

local tab, fI, lP, wO, vEd, nP, btns = 0, 1, 0, false, nil, nil, {}

local function rwAud(st, m)
  if m ~= nil then
    st.audio = (m == 0 or m == 1) and m or 2
    if io and io.open then
      local ok, f = pcall(io.open, "/LOGS/slaprf_audio.txt", "w")
      if ok and f then pcall(io.write, f, tostring(st.audio)); pcall(io.close, f) end
    end
  elseif st.audio == nil then
    st.audio = 2
    if io and io.open then
      local ok, f = pcall(io.open, "/LOGS/slaprf_audio.txt", "r")
      if ok and f then
        local ok2, r = pcall(io.read, f, 4); pcall(io.close, f)
        local v = ok2 and tonumber(smat(r or "", "(%d)"))
        if v and v <= 2 then st.audio = v end
      end
    end
  end
  return st.audio
end

local function addBtn(act, meta)
  local idx = #btns + 1; local b = meta or {}; b.act = act; btns[idx] = b
  return fI == idx
end

local function announceRace(rp, cc, xf)
  local ann, am, sfx = false, rwAud(rp), "/SCRIPTS/TOOLS/SlapRF/snd/"
  if rp.lastAnn == nil or rp.laps == 0 then rp.lastAnn = rp.laps
  elseif rp.laps ~= rp.lastAnn then
    rp.lastAnn = rp.laps
    if tab == 1 and rp.lastCs > 0 and am > 0 then
      ann = true
      if playTone then
        if rp.pbCs > 0 and rp.lastCs <= rp.pbCs and rp.laps > 1 then playTone(1560, 80, 25, PLAY_NOW or 0); playTone(2180, 120, 0)
        else playTone(1860, 115, 0, PLAY_NOW or 0) end
      end
      if am >= 2 then
        if playNumber then
          local sec, rem = mf(rp.lastCs / 100), rp.lastCs % 100; playNumber(sec, 0, 0)
          if rem > 0 and rem < 10 then playNumber(0, 0, 0); playNumber(rem, 0, 0) elseif rem >= 10 then playNumber(rem, 0, 0) end
        end
        if playFile and rp.tgtLaps > 0 and rp.laps > 0 then
          if rp.laps >= rp.tgtLaps then playFile(sfx .. "heat_done.wav")
          elseif rp.laps == rp.tgtLaps - 1 then playFile(sfx .. "last_lap.wav") end
        end
      end
    end
  end
  if rp.lastCc == nil or cc == 0 then rp.lastCc = cc
  elseif cc ~= rp.lastCc then
    rp.lastCc = cc
    if (not ann) and tab == 1 and am > 0 then
      if playTone then playTone(1860, 115, 0, PLAY_NOW or 0) end
      if rp.laps == 0 and bt(xf, 1) and am >= 2 and playFile then playFile(sfx .. "holeshot.wav") end
    end
  end
end

local function poll(rp, now)
  if not crossfireTelemetryPop then return end
  for _ = 1, 8 do
    local cmd, d = crossfireTelemetryPop(); if not cmd then break end
    if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
      if d[4] == 0x17 then
        if #d >= 54 and (d[6] or 0) ~= 0xFC then
          M.mark(); local sub, fl = d[6] or 0, d[5] or 0
          if sub == 0xFE then
            M.ack(d[7] or 0); local nm = M.ascii(d, 10, 16, "---"); if nm ~= "---" then S.myName = nm end
            rp.hasRun = bt(fl, 4); rp.gUid = bt(fl, 1) and M.hex6(d, 26) or ""; rp.rUid = bt(fl, 2) and M.hex6(d, 32) or ""
          elseif sub == 0xFF then rp.isOQ, rp.hasRun = bt(fl, 8), bt(fl, 32); M.ack(d[7] or 0)
          else
            local pRun = rp.heatRun
            rp.seated, rp.ready, rp.isOQ, rp.heatRun, rp.eStop, rp.qQueued = bt(fl, 1), bt(fl, 2), bt(fl, 4), bt(fl, 8), bt(fl, 16), bt(fl, 128)
            if rp.heatRun ~= pRun then S.toast, S.toastEnd = "", 0 end
            S.mySlot = sub; rp.ch, rp.simFly = M.decCh(d[7], "--")
            local aSeq, hl = d[8], M.ascii(d, 17, 8, "---"); M.ack(d[9])
            local hn = rp.isOQ and smat(hl, "^OQ%-H(%d+)$")
            rp.heatLbl, rp.dispH = hl, hn and ("H" .. hn) or hl
            if rp.lastAlert >= 0 and aSeq ~= rp.lastAlert then
              rp.flashEnd = now + 450
              if playHaptic then playHaptic(140, 40, 0) end
              if playTone then playTone(d[10] == 4 and 420 or 1480, 160, 0) end
              M.toast(d[10] == 4 and "EMERGENCY STOP!" or ("CALLOUT: " .. rp.heatLbl .. " ON " .. rp.ch), 300)
            end
            rp.lastAlert = aSeq
            local fnm = M.ascii(d, 39, 10, "---"); S.myName = fnm ~= "---" and fnm or M.ascii(d, 11, 5, "PILOT")
            rp.awayH, rp.rank, rp.totPil = d[16], d[25], d[26]
            rp.metricCs, rp.pbCs, rp.lastCs = d[27] + d[28] * 256, d[29] + d[30] * 256, d[31] + d[32] * 256
            local vSeq = d[35]; if rp.lastVtx >= 0 and vSeq ~= rp.lastVtx then M.toast("VTX Synced -> " .. rp.ch, 180) end; rp.lastVtx = vSeq
            rp.laps, rp.tgtLaps, rp.cut = d[36], d[37] > 0 and d[37] or 3, d[38] > 0 and d[38] or 4
            local cc, xf = d[49], d[50]
            rp.inRev, rp.conf, rp.fin, rp.cntDn = bt(xf, 2), bt(xf, 4), bt(xf, 8), bt(xf, 64)
            rp.isQual, rp.elim, rp.hPos, rp.hPil = bt(xf, 16) or rp.isOQ, bt(xf, 32), d[51], d[52]
            rp.clockSec = (d[55] or 0) + (d[56] or 0) * 256
            announceRace(rp, cc, xf)
          end
        end
      else M.commonPkt(d[4], d); if d[4] == 0x20 and (d[6] or 0) == 3 then nP = "BACK_TO_PROFILE" end end
    end
  end
end

local function onKey(rp, off, arm, evk)
  local ENX, EPR, EEN, EEX = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT
  local act = nil
  if arm and not off then M.showErr(true)
  elseif off or S.err then
    if evk == EEX then if off then nP = 1; return end; S.err, fI = nil, 1
    elseif evk == ENX and fI < #btns then fI = fI + 1
    elseif evk == EPR and fI > 1 then fI = fI - 1
    elseif evk == EEN then local b = btns[fI > 0 and fI or 1]; act = b and b.act end
  elseif tab == 0 and vEd ~= nil then
    if evk == EEX then vEd = nil
    elseif evk == ENX or evk == EPR then vEd = 1 - vEd
    elseif evk == EEN then local s = vEd == 1; vEd = nil; if s then nP = "SWITCH_TO_DIR" end end
  elseif evk == EEX then
    if tab > 0 then if not S.mList then nP = { page = "m_car" } else tab, fI, lP = 0, 1, 0 end else nP = "BACK_TO_EVENTS" end
  elseif #btns > 0 then
    local cur = btns[fI]
    if evk == ENX then
      if cur and cur.vis and cur.pos == cur.vis and (rp.menuSc + cur.vis) < cur.n then rp.menuSc = rp.menuSc + 1
      elseif fI < #btns then fI = fI + 1 end
    elseif evk == EPR then
      if cur and cur.vis and cur.pos == 1 and rp.menuSc > 0 then rp.menuSc = rp.menuSc - 1
      elseif fI > 1 then fI = fI - 1 end
    elseif evk == EEN then local b = btns[fI > 0 and fI or 1]; act = b and b.act end
  end
  if act == "my" then tab, fI, lP = 1, 1, 0
  elseif act == "vw" then vEd = 0
  elseif act == "togV" then
    local nxt = (rwAud(rp) > 0) and 0 or 2; rwAud(rp, nxt)
    if playFile then playFile(nxt > 0 and "/SCRIPTS/TOOLS/SlapRF/snd/ann_on.wav" or "/SCRIPTS/TOOLS/SlapRF/snd/ann_off.wav") end
    M.toast(nxt > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
  elseif act == "rdy" then
    local nr = rp.ready and 0 or 1; rp.ready = (nr == 1); M.send(0x42, nr, 1, nr == 1 and "Marked Ready" or "Unready")
  elseif act == "wifi" then nP = "OPEN_WIFI"
  elseif act == "retry" then S.offTry = not S.offTry; if S.offTry then lP = 0 end
  elseif act == "err_ok" then S.err, fI = nil, 1
  elseif type(act) == "table" then nP = { page = act[1], opts = { tab = act[2] } } end
end

local function drawUI(rp, now, arm)
  local lcd, LW, SML = lcd, LCD_W, SMLSIZE
  if tab == 0 then
    M.hdr(now, "RACE PILOT", rp.ch .. (rp.rank > 0 and (" #" .. rp.rank) or ""))
    local am = rwAud(rp)
    local rows = S.canDirect and { { "Current View", nil, "vw" } } or {}
    rows[#rows + 1] = { "My Race", rp.seated and rp.heatLbl or (rp.elim and "ELIM" or "--"), "my" }
    rows[#rows + 1] = { rp.isOQ and "Queue" or "Schedule", rp.isOQ and (rp.qQueued and "QUEUED" or "OPEN") or (rp.seated and rp.heatLbl or "--"), { "mr_qst", 2 } }
    if rp.isOQ then rows[#rows + 1] = { "Schedule", "HEATS", { "mr_qst", 5 } } end
    rows[#rows + 1] = { "Standings", rp.rank > 0 and ("#" .. rp.rank .. "/" .. rp.totPil) or "--", { "mr_qst", 3 } }
    rows[#rows + 1] = { "Profile", M.clip(S.myName, 8), { "mr_cfg", 4 } }
    rows[#rows + 1] = { "Settings", (am == 0 and "OFF") or (am == 1 and "BEEP") or "VOICE", { "mr_cfg", 6 } }
    local vis, nR = 5, #rows
    rp.menuSc = mx(0, mn(mx(0, nR - vis), rp.menuSc))
    local rw = (nR > vis) and (LW - 4) or LW
    for i = 1, mn(vis, nR - rp.menuSc) do
      local r, y = rows[rp.menuSc + i], 12 + (i - 1) * 10
      if addBtn(r[3], { pos = i, vis = vis, n = nR }) then M.chev(2, y + 4) end
      lcd.drawText(6, y + 1, r[1], SML)
      if r[3] == "vw" then M.dotBox(rw - 35, y - 1, 34, 10, vEd == 1 and "DIR" or "PILOT", vEd ~= nil)
      else lcd.drawText(rw - 2, y + 1, r[2], SML + RIGHT) end
    end
    M.scroll(12, 50, rp.menuSc, vis, nR)
  else
    local hLbl = rp.dispH or rp.heatLbl
    local st = rp.eStop and "EMERGENCY STOP" or (rp.cntDn and ("STARTING: " .. hLbl)) or (arm and "LOCKED - IN FLIGHT") or (rp.heatRun and ("RACING: " .. hLbl))
      or (rp.inRev and (rp.hPos > 0 and ("IN REVIEW: " .. hLbl .. " (P" .. rp.hPos .. ")") or ("IN REVIEW: " .. hLbl)))
      or (rp.seated and (rp.awayH == 0 and ("UP NOW: " .. hLbl) or (hLbl .. " +" .. rp.awayH .. "H")))
      or (rp.elim and "ELIMINATED" or "NOT SEATED YET")
    M.hdr(not arm and now or nil, M.clip(st, 21), (#st <= 18 and rp.ch ~= "--") and rp.ch or "")
    lcd.drawText(2, 13, "LAP " .. rp.laps .. "/" .. rp.tgtLaps, SML)
    lcd.drawText(LW - 2, 13, (rp.clockSec > 0) and sfmt("%02d:%02d", mf(rp.clockSec / 60), rp.clockSec % 60) or "--:--", SML + RIGHT)
    lcd.drawText(2, 23, (rp.laps == 0 and rp.heatRun) and (rp.cntDn and ("IN " .. mx(1, rp.clockSec) .. "s") or "GO!") or M.fmtCs(rp.lastCs), DBLSIZE)
    local mVal = rp.isQual and (rp.rank > 0 and ("#" .. rp.rank) or "--") or (rp.hPos > 0 and ("P" .. rp.hPos .. "/" .. mx(1, rp.hPil)) or "--")
    lcd.drawText(LW - 24, 24, rp.isQual and "RANK" or "POS", SML + CENTER); lcd.drawText(LW - 24, 33, mVal, SML + CENTER)
    if not arm then
      local aOn = rwAud(rp) > 0
      if rp.seated and rp.awayH == 0 and (not rp.heatRun) and (not rp.inRev) and (not rp.conf) then
        M.softkeys(addBtn, rp.ready and "READY(STG)" or "READY UP", "rdy", aOn and "V:ON" or "V:OFF", "togV")
      else M.softkeys(addBtn, aOn and "LAP VOICE: ON" or "LAP VOICE: OFF", "togV") end
    end
  end
end

return {
  init = function(opts)
    local rp = S.rp
    if not rp or rp.lastAlert == nil then
      rp = rp or {}; S.rp = rp
      rp.ch, rp.heatLbl, rp.awayH, rp.rank, rp.totPil, rp.laps, rp.tgtLaps, rp.cut = "--", "", 255, 0, 0, 0, 3, 4
      rp.clockSec, rp.hPos, rp.hPil, rp.lastCs, rp.pbCs, rp.metricCs, rp.lastAlert, rp.lastVtx, rp.menuSc = 0, 0, 0, 0, 0, 0, -1, -1, rp.menuSc or 0
    end
    tab, fI, lP, vEd, nP, S.app = (opts and opts.tab) or 0, 1, 0, nil, nil, "rp"
  end,
  run = function(evk)
    if evk == nil then return 2 end
    local rp, now = S.rp, getTime()
    poll(rp, now)
    local off, arm, hw = M.offline(now), M.armed(rp.simFly), M.armed(false, true)
    if off ~= wO then
      wO, fI, S.offTry = off, 1, nil
      if off then S.tx = nil; if playTone then playTone(300, 160, 0) end
      else
        M.toast("Reconnected", 130); if playTone then playTone(1360, 55, 0) end
        -- Re-hydrate caches after reconnect/server restart.
        if rp.q then rp.q.rows = {} end; if rp.sch then rp.sch.rows = {} end; lP = 0
      end
    end
    if hw ~= S.lastArm then
      S.lastArm = hw
      if M.online(now) and S.mySlot > 0 then local sq = S.nextSeq; S.nextSeq = (sq % 250) + 1; M.push(sq, 0x4C, hw and 1 or 0, 0); lP = 0 end
    end
    if not M.stepTx(now) then
      local fly = (tab == 1 and rwAud(rp) > 0 and (rp.heatRun or arm))
      if (now - lP) >= (off and (S.offTry and 25 or 55) or (fly and 12 or 40)) then
        lP = now; M.push(0, 1, 0x17, (band(mf(now / (off and 55 or 100)), 1) == 1 and 0x40 or 0) + (hw and 0x20 or 0))
      end
    end
    if evk ~= 0 then onKey(rp, off, arm, evk) end
    if nP then local r = nP; nP = nil; return r end
    btns = {}; lcd.clear()
    local ov, sf = (off or S.err ~= nil or S.lockMd), fI; if ov then fI, vEd = 0, nil end
    drawUI(rp, now, arm)
    if ov then
      fI, btns = sf, {}
      local mw = LCD_W - 10
      if off then
        if fI < 1 or fI > 2 then fI = 1 end
        M.drawModal(addBtn, now, "wifi", "retry")
      elseif S.err then
        fI = 1; M.frame(4, 11, mw, 49, S.err.title); lcd.drawText(8, 22, M.clip(S.err.msg or "", 19), SMLSIZE)
        local foc = addBtn("err_ok")
        if foc then lcd.drawFilledRectangle(8, 46, mw - 8, 10, FRC) else lcd.drawRectangle(8, 46, mw - 8, 10, SOLID) end
        lcd.drawText(4 + mf(mw / 2), 48, "DISMISS", SMLSIZE + CENTER + (foc and INVERS or 0))
      end
    end
    if fI > #btns and #btns > 0 then fI = 1 end
    return 0
  end,
}
