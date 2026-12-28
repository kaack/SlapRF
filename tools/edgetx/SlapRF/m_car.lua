-- Flat Monochrome Carousel Main Menu (Design A: Peek Coverflow) for RD, PD, RP & PP
local M = ...
local S, lcd = M.S, lcd
local BLD = BOLD
local SML, CTR, INV, SLD, FRC, ERS = SMLSIZE, CENTER, INVERS, SOLID, FORCE or 0, ERASE or 0
local ENX, EPR, EEN, EEX = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT
local mf, mn, mx, ssub, sbyte = math.floor, math.min, math.max, string.sub, string.byte
local band, bt, ls, rs = bit32.band, bit32.btest, bit32.lshift, bit32.rshift

local IC = "((((((FG/*(,BG-2(-2(-2(-2(-2(-6(/((((((((((((@+(,,+,,,,,,@;+(((D/+*0,*0,*0,*0,((((((((((((F7(F7((((F7(F7((()F))FA/(()(()(((((((7((.(@G)4(+.8.*@,*4,*,,*(,.(.4(+@G)(((((((((FA/*1,*1,*1,FA/((((((FA/*1,*1,*1,FA/(((((((((.G/.G/(((.G/.G/(((.G/.G/((((((((((((((((((,(**(,:8,1(11.11.11(1:8,*(,,(*(((((((((DG(*(,*(.*(+*9)*C,*6,*,,*(,*(,DG+(((((((((@G)FG/2(-2(-4(+@8)8G((.((7(@G)@G)(((((((((()(8+(8*(8*(0,(6,.(,)(0)(0)(@)(8(((((((((((7(88(88(88((7((((@G),(*,(*,(*,(*(((((((((0,*0,*06*06*0,*D,*D,/0,/0,*0,*0,*(((((((((D/(,D+,(*,(*,(*D/*,D+,((,((,((,(((((((("
local SH = "TRKPILQUERUNSCHLAPVTXREVRNKSIGPRFSETFLY"
local TI = { "TRACK", "PILOTS", "QUEUE", "RUN", "SCHEDULE", "LAPS", "CHANNELS", "REVIEW", "STANDINGS", "SIGNALS", "PROFILE", "SETTINGS", "MY PRACTICE" }
local PH = { [0] = "IDLE", "READY", "COUNT", "RACING", "PAUSED", "REVIEW", "DONE", "E-STOP" }
local fI, lP, vEd, nP, pA, cds, cN, hVw, isD, lc = 2, 0, nil, nil, 0, {}, 0, false, false, {}

local function curSt()
  local a = S.app or "rd"
  isD = a == "rd" or a == "pd"; lc[a] = lc[a] or {}
  return S[a] or lc[a], a
end

local function ad(id, vl, pg, op, ti)
  cN = cN + 1; local c = cds[cN]
  local sh, tl = ssub(SH, id * 3 - 2, id * 3), ti or TI[id]
  if c then c[1], c[2], c[3], c[4], c[5], c[6] = id, sh, tl, vl, pg, op else cds[cN] = { id, sh, tl, vl, pg, op } end
end

local function bld(st, a)
  cN, hVw = 0, isD or not not S.canDirect
  local hT, hR, cfg, sTb
  if isD then
    ad(1, "MIN " .. (st.minLap or (a == "rd" and 4 or 10)) .. "s", a == "rd" and "mrd_trk" or "mpd_trk")
    if a == "rd" then
      local lf, lb, rv = st.raceLife or 0, st.label or "WAITING", not st.seen and "..." or (PH[st.phase] or "IDLE")
      if st.seen then
        if st.phase == 7 or lf == 2 then rv = "E-STOP"
        elseif st.phase == 4 or lf == 1 then rv = "PAUSED"
        elseif lf == 3 then rv = "COMPLETE"
        elseif lb ~= "---" and lb ~= "WAITING" then rv = lb .. " " .. rv end
      end
      local rI, qC, hN, sT = st.rIn or 0, st.qCnt or 0, st.heatTot or 0, st.statTot or 0
      ad(2, rI > 0 and (rI .. " IN") or "ROSTER", "mrd_pil", 5)
      if st.isOQ then ad(3, qC > 0 and (qC .. " IN Q") or "QUEUE", "mrd_pil", 6) end
      ad(4, rv, "mrd_run")
      ad(5, hN > 0 and ((st.heatIdx or 0) .. " / " .. hN) or "NONE", "mrd_sch", -1)
      ad(8, "HEATS", "mrd_rev", -2)
      ad(9, sT > 0 and (sT .. " PIL") or "RANKS", "mrd_cfg", 11)
      hT, hR, cfg, sTb = "RACE DIRECTOR", lb, "mrd_cfg", 10
    else
      local rv = st.running and "LIVE" or (st.paused and "PAUSED" or "IDLE")
      ad(2, (st.pTot or 0) .. " IN", "mpd_pil", 3)
      ad(4, rv, "mpd_run", 1)
      ad(6, (st.totLaps or 0) .. " LAPS", "mpd_laps")
      ad(8, "RSSI", "mpd_laps", -4)
      hT, hR, cfg, sTb = "PRACTICE DIR", rv, "mpd_pil", 7
    end
    ad(10, "LIVE RF", "m_spec", -3)
  elseif a == "rp" then
    local rk = st.rank or 0
    ad(13, st.seated and st.heatLbl or (st.elim and "ELIM" or "--"), "mr_run", 1, "MY RACE")
    if st.isOQ then ad(3, st.qQueued and "QUEUED" or "OPEN", "mr_qst", 2) end
    ad(5, st.isOQ and "HEATS" or (st.seated and st.heatLbl or "--"), "mr_qst", st.isOQ and 5 or 2)
    ad(9, rk > 0 and ("#" .. rk .. "/" .. (st.totPil or 0)) or "--", "mr_qst", 3)
    hT, hR, cfg, sTb = "RACE PILOT", st.ch or "--", "mr_cfg", 6
  else
    local ch, arm = st.ch or "PIT", M.armed(st.simFly)
    local cs = (arm and st.otherArm and "DISARM!") or ((not st.onTrack or ch == "PIT") and "--")
      or (arm and ("FLY " .. ch)) or (st.otherArm and (ch .. " AIR") or (st.chShared and ("SHAR " .. ch) or ("USE " .. ch)))
    ad(13, (st.laps or 0) > 0 and (st.laps .. " LAPS") or "--", "mp_run", 1)
    ad(7, cs, "mp_tabs", 2)
    ad(6, "PB " .. M.fmtCs(st.pbCs), "mp_tabs", 3)
    hT, hR, cfg, sTb = "PRACTICE PILOT", ch ~= "PIT" and ch or "--", "mp_tabs", 5
  end
  ad(11, S.myName ~= "" and M.clip(S.myName, 9) or (isD and "DIR" or "PILOT"), cfg, a == "pd" and 6 or 4)
  ad(12, st.audio == 0 and "OFF" or (st.audio == 1 and "BEEP" or "CAR"), cfg, sTb)
  return hT, hR
end

local function onPkt(st, a, d)
  local pg, fl = d[4], d[5] or 0
  if #d >= 54 then
    if a == "rd" and pg == 0x11 then
      M.mark(); st.seen, st.phase, st.isOQ, st.raceLife, st.heatIdx, st.label = true, band(d[6], 7), bt(d[6], 8), rs(d[8], 6), d[10], M.ascii(d, 11, 5, "---")
      M.ack(d[9]); if d[16] ~= st.heatTot then st.heatTot, st.hCache = d[16], nil end
      S.rd = S.rd or {}; local ss = S.rd.seats or {}; S.rd.seats = ss
      for i = 0, 3 do
        local b, s = 17 + i * 10, ss[i + 1] or { laps = 0, pos = 0, code = 0 }
        s.name, s.ch, ss[i + 1] = M.ascii(d, b, 6, "---"), M.decCh(d[b + 6], "--"), s
      end
      return
    elseif a == "pd" and pg == 0x13 and not bt(d[6], 0x80) then
      M.mark(); st.seen, st.running, st.paused, st.pTot = true, bt(fl, 1), bt(fl, 2), d[11]; M.ack(d[9])
      if d[12] < 255 or not st.totExact then st.totLaps, st.totExact = d[12], false end; return
    elseif a == "pd" and pg == 0x14 and fl == 0xFD then
      M.mark(); st.seen, st.totLaps, st.totExact = true, d[9] + d[10] * 256, true; M.ack(d[6]); return
    elseif a == "rp" and pg == 0x17 and d[6] ~= 0xFC then
      M.mark(); local sub = d[6]
      if sub >= 0xFE then M.ack(d[7]); if sub == 0xFF then st.isOQ = bt(fl, 8) end; return end
      st.seated, st.isOQ, st.qQueued, S.mySlot = bt(fl, 1), bt(fl, 4), bt(fl, 128), sub
      st.ch, st.simFly = M.decCh(d[7], "--"); M.ack(d[9]); st.heatLbl = M.ascii(d, 17, 8, "---")
      local fn = M.ascii(d, 39, 10); S.myName = fn ~= "" and fn or M.ascii(d, 11, 5, "PILOT")
      st.rank, st.totPil, st.elim = d[25], d[26], bt(d[50], 32); return
    elseif a == "pp" and pg == 0x15 then
      M.mark(); local sub = d[6]
      if sub >= 0xFD then M.ack(d[7]); return end
      st.onTrack, st.chShared, st.otherArm, S.mySlot = bt(fl, 2), bt(fl, 32), bt(fl, 128), sub
      st.ch, st.simFly = M.decCh(d[7], "PIT"); M.ack(d[9])
      local nm, fn = M.ascii(d, 11, 7), d[25] == 0xFD and M.ascii(d, 42, 14) or ""
      if fn ~= "" or (nm ~= "" and S.myName == "") then S.myName = fn ~= "" and fn or nm end
      st.laps, st.pbCs = (d[25] == 0xFD) and (d[40] + d[41] * 256) or d[18], d[21] + d[22] * 256; return
    end
  end
  M.commonPkt(pg, d, function() nP = "BACK_TO_PROFILE" end)
end

local function dIc(id, x, y)
  local p = (id - 1) * 42 + 1
  for r = 0, 13 do
    local a, b, c = sbyte(IC, p, p + 2); p = p + 3
    local v = a - 40 + (b - 40) * 32 + (c - 40) * 1024
    if v > 0 then for k = 0, 13 do if bt(v, ls(1, k)) then lcd.drawPoint(x + k, y + r, FRC) end end end
  end
end

local function rCard(x, y, w, h, sh)
  if sh then lcd.drawLine(x + 2, y + h, x + w - 1, y + h, SLD, FRC); lcd.drawLine(x + w, y + 2, x + w, y + h, SLD, FRC) end
  lcd.drawLine(x + 1, y, x + w - 2, y, SLD, FRC); lcd.drawLine(x + 1, y + h - 1, x + w - 2, y + h - 1, SLD, FRC)
  lcd.drawLine(x, y + 1, x, y + h - 2, SLD, FRC); lcd.drawLine(x + w - 1, y + 1, x + w - 1, y + h - 2, SLD, FRC)
end

local function draw(now, hT, hR)
  lcd.clear()
  local LW = LCD_W
  local vwF = hVw and fI == 1 and not S.err and not S.lockMd
  local cI = hVw and mx(1, fI - 1) or fI
  if not M.hdr(now, hT, (not hVw) and hR or nil) and hVw then
    local vL = ((vEd == 1) ~= isD) and "DIR" or "PILOT"
    local pw = #vL * 5 + 5; local px = LW - 2 - pw
    if vEd ~= nil then M.dotBox(px, 1, pw, 8, vL, true)
    elseif vwF then M.chev(px - 4, 5, 1, true); lcd.drawFilledRectangle(px, 1, pw, 8, ERS); lcd.drawText(px + mf((pw + 1) / 2), 2, vL, SML + CTR)
    else lcd.drawRectangle(px, 1, pw, 8, ERS); lcd.drawText(px + mf((pw + 1) / 2), 2, vL, SML + CTR + INV) end
  end
  local cx = mf(LW / 2); local cw = mn(96, LW - 54); local cx0 = cx - mf(cw / 2); local pw = mn(32, cx0 - 4)
  for k = -1, 1, 2 do
    local p, rx = cds[cI + k], k < 0 and (cx0 - 3 - pw) or (cx0 + cw + 3)
    if p then rCard(rx, 16, pw, 35); dIc(p[1], rx + mf((pw - 14) / 2), 20); lcd.drawText(rx + mf((pw + 1) / 2), 38, p[2], SML + CTR) end
  end
  local cur = cds[cI]
  if cur then
    local act = not (vwF or S.err or S.lockMd)
    rCard(cx0, 11, cw, 44, act); dIc(cur[1], cx - 7, 14); lcd.drawText(cx + 1, 30, cur[3], BLD + CTR)
    local sx, sw = cx0 + 5, cw - 10
    if act then lcd.drawFilledRectangle(sx + 1, 41, sw - 2, 10, FRC); lcd.drawFilledRectangle(sx, 42, sw, 8, FRC) else lcd.drawRectangle(sx, 41, sw, 10, SLD) end
    lcd.drawText(cx + 1, 43, M.clip(cur[4], mf((sw - 4) / 5)), SML + CTR + (act and INV or 0))
  end
  local dx = mf((LW - ((cN - 1) * 5 + 6)) / 2)
  for i = 1, cN do
    local w = i == cI and 6 or 2
    lcd.drawFilledRectangle(dx, i == cI and 59 or 60, w, i == cI and 3 or 2, FRC); dx = dx + w + (i == cI and 2 or 3)
  end
  if S.err then M.frame(4, 11, LW - 10, 49, S.err.title); lcd.drawText(8, 23, M.clip(S.err.msg or "", 19), SML); M.softkeys(1, "DISMISS", 1, 1) end
end

return {
  init = function(o)
    if o and o.app then S.app = o.app end
    local st, a = curSt(); bld(st, a); S.carIdx = S.carIdx or {}
    fI, lP, vEd, nP = S.carIdx[a] or (S.rd and a == "rd" and S.rd.savedMenu) or (hVw and 2 or 1), 0, nil, nil
  end,
  run = function(ev)
    if ev == nil then return 2 end
    local st, a = curSt(); local now = getTime()
    if crossfireTelemetryPop then
      for _ = 1, 8 do
        local cmd, d = crossfireTelemetryPop(); if not cmd then break end
        if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then onPkt(st, a, d) end
      end
    end
    local arm, hw = (not isD) and M.armed(st.simFly), M.armed(false, true)
    if (not isD) and hw ~= S.lastArm then
      S.lastArm = hw; if M.online(now) and S.mySlot > 0 then local q = S.nextSeq; S.nextSeq = q % 250 + 1; M.push(q, 0x4C, hw and 1 or 0, 0) end
    end
    if not M.stepTx(now) and (now - lP) >= (M.offline(now) and 55 or 38) then
      lP = now
      local pid, off = (a == "rd" and 0x11) or (a == "pd" and 0x13) or (a == "rp" and 0x17) or 0x15, a == "pd" and 0x80 or 0
      if a == "pd" and (st.totLaps or 0) >= 255 then pA = 1 - pA; if pA == 1 or not st.totExact then pid, off = 0x14, 1 end end
      M.push(0, 1, pid, off + (band(mf(now / 100), 1) == 1 and 0x40 or 0) + (hw and 0x20 or 0))
    end
    local hT, hR = bld(st, a)
    local totB = cN + (hVw and 1 or 0)
    fI = mx(1, mn(totB, fI))
    if ev ~= 0 then
      if arm and not M.offline(now) then M.showErr(true)
      elseif S.err then if ev == EEX or ev == EEN then S.err = nil end
      elseif vEd ~= nil then
        if ev == EEX then vEd = nil elseif ev == ENX or ev == EPR then vEd = 1 - vEd
        elseif ev == EEN then local s = vEd == 1; vEd = nil; if s then nP = isD and "SWITCH_TO_PILOT" or "SWITCH_TO_DIR" end end
      elseif ev == EEX then return "BACK_TO_EVENTS"
      elseif a == "pp" and (ev == EVT_VIRTUAL_NEXT_PAGE or ev == EVT_VIRTUAL_PREV_PAGE) then
        S.carIdx[a] = fI; nP = ev == EVT_VIRTUAL_NEXT_PAGE and { page = "mp_run", opts = { tab = 1 } } or { page = "mp_tabs", opts = { tab = 5 } }
      elseif ev == ENX and fI < totB then fI = fI + 1; S.carIdx[a] = fI
      elseif ev == EPR and fI > 1 then fI = fI - 1; S.carIdx[a] = fI
      elseif ev == EEN then
        if hVw and fI == 1 then vEd = 0
        else
          local c = cds[hVw and (fI - 1) or fI]
          if c then
            S.carIdx[a] = fI; local k, op = c[6]
            if k == -1 and S.rd then S.rd.heatScrollInit = false elseif k == -2 and S.rd then S.rd.reviewHeatIdx = nil
            elseif k == -3 then op = { isRace = a == "rd", retPage = a == "rd" and "mrd_menu" or "mpd_run" }
            elseif k == -4 then op = { rev = true }
            elseif k and k > 0 then if k == 11 and S.rd then S.rd.statSc = 0 end; op = { tab = k } end
            nP = { page = c[5], opts = op }
          end
        end
      end
    end
    if nP then local r = nP; nP = nil; return r end
    draw(now, hT, hR)
    return 0
  end,
}
