-- Flat Monochrome Race Director Run Screen (STM32F407 Boxer RAM-optimized, all functions <512 ops)
local M = ...
local S = M.S
local SML, FRC = SMLSIZE or 0, FORCE or 0
local mf, mn, mx = math.floor, math.min, math.max
local sfmt, smat = string.format, string.match
local band, bt, rs = bit32.band, bit32.btest, bit32.rshift

local fI, dF, lP, wO, md, nP = 0, 1, 0, false, nil, nil
local lA, lE, lR, swSt0, swEs0, swCl = false, false, false, true, true, 0
local bAct, bLst, bCnt = {}, {}, 0

local A_ST, A_VX, A_FN, A_RR = { 0x10, "Start Heat", true }, { 0x19, "Pushed VTX" }, { 0x11, "Finish Heat" }, { 0x13, "Re-run Heat" }
local PH_SK = {
  [2] = { "CANCEL", { 0x11, "Cancelled" } },
  [3] = { "FINISH", A_FN, "PAUSE", { 0x18, "Pause Heat" } },
  [4] = { "RESUME", { 0x10, "Resume Heat" }, "FINISH", A_FN, "RE-RUN", A_RR },
  [5] = { "CONFIRM", { 0x14, "Confirm Heat" }, "RE-RUN", A_RR },
  [6] = { "NEXT", { 0x14, "Next Heat" }, "RE-RUN", A_RR },
  [7] = { "RE-RUN", A_RR },
}

local function ensureRD()
  local rd = S.rd
  if not rd then rd = {}; S.rd = rd end
  if rd.targetLaps == nil then
    rd.isRace, rd.flags, rd.phase, rd.raceLife, rd.isOQ, rd.targetLaps, rd.clockSec = true, rd.flags or 0, rd.phase or 1, rd.raceLife or 0, rd.isOQ or false, 3, rd.clockSec or 0
    rd.label, rd.heatIdx, rd.heatTot = rd.label or "WAITING", rd.heatIdx or 0, rd.heatTot or 0
  end
  if not rd.seats then
    local st = {}
    for i = 1, 4 do st[i] = { name = "---", ch = "--", laps = 0, pos = 0, code = 0 } end
    rd.seats = st
  end
  return rd
end

local function swVal(sp)
  if not sp or sp == "OFF" or not getValue then return false end
  local li = smat(sp, "^L(%d%d)$")
  if li then local ok, v = pcall(getValue, "ls" .. tonumber(li)); return ok and type(v) == "number" and v > 200 end
  local nm, ps = smat(sp, "^(S[A-H])%s+(%u+)$"); if not nm then return false end
  local ok, v = pcall(getValue, string.lower(nm)); if not ok or type(v) ~= "number" then return false end
  return (ps == "UP" and v < -300) or (ps == "DN" and v > 300) or (ps == "MID" and v >= -300 and v <= 300)
end

local function addBtn(act, lst)
  bCnt = bCnt + 1; bAct[bCnt], bLst[bCnt] = act, lst or false; return fI == bCnt
end

local function poll(rd, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        if d[4] == 0x11 and #d >= 54 then
          M.mark()
          local fl, pFl, pt, pPh, pHt = d[5], rd.flags or 0, d[6], rd.phase, rd.heatIdx
          local phase = bit32.band(pt, 0x07)
          rd.flags, rd.isRace, rd.phase, rd.isOQ, rd.targetLaps = fl, bt(fl, 1), phase, bt(pt, 8), rs(pt, 4)
          if (phase == 2 or phase == 3) and pPh ~= 2 and pPh ~= 3 and not lA then fI = 1 end
          local clkHi = d[8]; rd.raceLife = rs(clkHi, 6)
          local sC = (d[7] + bit32.band(clkHi, 0x3F) * 256) / 10.0; rd.clockSec = sC; M.ack(d[9])
          rd.heatIdx, rd.label = d[10], M.ascii(d, 11, 5, "---")
          if (not bt(fl, 2)) or (not bt(pFl, 2)) or phase ~= pPh or rd.heatIdx ~= pHt or bt(fl, 4) ~= bt(pFl, 4)
            or rd.clockAnchorTick == nil or (phase == 2 and sC ~= rd.clockAnchorSec) or ((now - (rd.clockLastSync or 0)) >= 3000) then
            rd.clockAnchorSec, rd.clockAnchorTick, rd.clockLastSync = sC, now, now
          end
          local tot = d[16]; if tot ~= rd.heatTot then rd.heatTot, rd.hCache = tot, nil end
          for i = 0, 3 do
            local b, s = 17 + i * 10, rd.seats[i + 1]
            s.name = M.ascii(d, b, 6, "---"); s.ch, s.ready = M.decCh(d[b + 6], "--")
            local lb, rc = d[b + 7], d[b + 8] + d[b + 9] * 256; s.fin = bt(lb, 0x80)
            if rc >= 0xFFFD then s.laps, s.pos, s.code = band(lb, 0x7F), 0, rc
            else s.pos, s.laps, s.code = (bt(lb, 0x40) and 1 or 0) + rs(rc, 14) * 2, band(lb, 0x3F), band(rc, 0x3FFF) end
          end
        else M.commonPkt(d[4], d); if S.notSeq and d[4] == 0x20 and (d[6] or 0) == 3 then nP = "BACK_TO_PROFILE" end end
      end
    end
  end
  local offNow = M.offline(now)
  if offNow ~= wO then
    wO, fI, S.offTry = offNow, 1, nil
    if offNow then md, S.tx = nil, nil; if playTone then playTone(300, 160, 0) end
    else
      M.toast("Reconnected", 130); if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate caches after reconnect/server restart.
      rd.rCache, rd.qCache, rd.hCache, lP = nil, nil, nil, 0
    end
  end
  local armNow = M.armed(false)
  if armNow ~= S.lastArm then
    S.lastArm = armNow
    if M.online(now) and S.mySlot > 0 then local sq = S.nextSeq; S.nextSeq = (sq % 250) + 1; M.push(sq, 0x4C, armNow and 1 or 0, 0); lP = 0 end
  end
  if not offNow then
    local swSt, swEs = S.dirSwStart or "OFF", S.dirSwEstop or "OFF"
    local cEs, cSt = swVal(swEs), swVal(swSt)
    if swEs ~= "OFF" and cEs and not swEs0 and now >= swCl then swCl = now + 80; M.send(0x12, 0, 0, "EMERGENCY STOP!", nil, true, true)
    elseif not armNow and not md and not S.err and swSt ~= "OFF" and cSt and not swSt0 and now >= swCl then
      swCl = now + 80
      if rd.phase == 1 then M.send(0x10, 0, 0, "Heat Starting!", nil, true)
      elseif rd.phase == 2 or rd.phase == 3 then M.send(0x11, 0, 0, rd.phase == 2 and "Cancelled" or "Heat Stopped", nil, true) end
    end
    swEs0, swSt0 = cEs, cSt
  end
  if M.stepTx(now) or (now - lP) < (offNow and (S.offTry and 25 or 55) or 35) then return end
  lP = now; M.push(0, 1, 0x11, (band(mf(now / 100), 1) == 1 and 0x40 or 0) + (armNow and 0x20 or 0))
end

local RL_L = { "Active", "Paused", "Emergency" }
local RL_M = { "Race Active", "Race Paused", "EMERGENCY STOP!" }
local M_OPS = { { "FIN", 7, 0 }, { "DNF", 1, 0xFFFF }, { "DQ", 3, 0xFFFE }, { "DNS", 2, 0xFFFD } }

local function onKey(rd, off, ev)
  local act = nil
  if md then
    if ev == EVT_VIRTUAL_ENTER then
      local it = md.items[md.sel]; md = nil
      if it then
        if it.rssi then
          local hi = mx(0, (rd.heatIdx or 1) - 1)
          rd.reviewHeatIdx, rd.rssiRetRun, rd.marshalSeat, rd.marshalZoom, rd.selPeakOrd, rd.addLapMode = hi, true, it.rssi, 0, -1, false
          rd.rssiConf = (rd.phase == 6)
          if not rd.reviewSummary then rd.reviewSummary = { label = "", targetLaps = 3, confirmed = false, seats = { {}, {}, {}, {} } } end
          rd.reviewSummary.confirmed = rd.rssiConf
          rd.reviewSummary.label = (rd.label and rd.label ~= "" and rd.label ~= "---") and rd.label or ("H" .. (hi + 1))
          M.send(0x38, hi + 1, 0, "", nil, false, true); nP = { page = "mrd_rssi" }
        else
          if it.lf ~= nil then rd.raceLife = it.lf end
          M.send(it.c, it.a0 or 0, it.a1 or 0, it.m, nil, true, it.byp)
        end
      end
    else md = M.keyModal(md, ev) end
    return
  end
  if off or S.err then
    if ev == EVT_VIRTUAL_EXIT then if S.err then S.err, fI = nil, 1 else nP = 1 end
    elseif ev == EVT_VIRTUAL_NEXT and fI < bCnt then fI = fI + 1
    elseif ev == EVT_VIRTUAL_PREV and fI > 1 then fI = fI - 1
    elseif ev == EVT_VIRTUAL_ENTER then act = bAct[fI] end
  elseif ev == EVT_VIRTUAL_EXIT then
    if lA then lR, lA = true, false else nP = { page = "mrd_menu" } end
  elseif ev == EVT_VIRTUAL_NEXT or ev == EVT_VIRTUAL_PREV then
    local d = (ev == EVT_VIRTUAL_NEXT) and 1 or -1
    if lA then
      local fl, ll = 0, 0; for i = 1, bCnt do if bLst[i] then if fl == 0 then fl = i end; ll = i end end
      if fl > 0 then fI = mx(fl, mn(ll, fI + d)) end
    else fI = mx(1, mn(bCnt, fI + d)) end
  elseif ev == EVT_VIRTUAL_ENTER then act = bAct[fI > 0 and fI or 1] end

  if type(act) == "number" then
    if act == -1 then lA, lE = true, true
    elseif act == -2 then
      local lf, it = rd.raceLife or 0, {}
      for k = 1, 3 do
        it[k] = { lbl = (lf == k - 1 and "* " or "  ") .. RL_L[k], c = 0x39, a0 = k, lf = k - 1, m = RL_M[k], byp = (k == 3) }
      end
      it[4] = { lbl = (lf == 3) and "  Reopen Race" or "  End Race", c = 0x39, a0 = (lf == 3) and 1 or 4, m = (lf == 3) and "Race Reopened" or "Race Completed" }
      if rd.isOQ and lf == 0 then it[5] = { lbl = "  End Qualifier", c = 0x39, a0 = 5, m = "Qualifier Ended" } end
      md = { title = "RACE STATUS", sel = mn(3, lf + 1), scroll = 0, items = it }
    elseif act == -3 then nP = "OPEN_WIFI"
    elseif act == -4 then S.offTry = not S.offTry; if S.offTry then lP = 0 end
    elseif act == -5 then S.err, fI = nil, 1
    else
      local s = rd.seats[act]
      if s and s.name ~= "---" and s.name ~= "" then
        local nm = M.clip(s.name, 10)
        local it = { { lbl = "Buzz", c = 0x19, m = "Buzzed " .. nm } }
        if rd.phase > 1 then it[#it + 1] = { lbl = "RSSI", rssi = act } end
        for k = 1, 4 do
          local op = M_OPS[k]
          local on = (k == 1) and (s.fin and s.code < 0xFFFD) or (k > 1 and s.code == op[3])
          it[#it + 1] = { lbl = op[1] .. (on and " [ON]" or ""), c = 0x1A, a0 = act, a1 = op[2], m = op[1] .. " " .. nm }
        end
        md = { title = s.ch .. " " .. nm, sel = 1, scroll = 0, items = it }
      end
    end
  elseif type(act) == "table" then if act[3] then fI = 1 end; M.send(act[1], 0, 0, act[2], nil, true) end
end

local function drawUI(rd, now, off)
  bCnt, dF = 0, 1; lcd.clear()
  local ov, sf = (off or S.err ~= nil or md ~= nil), fI; if ov then fI = 0 end
  local lb0 = rd.label or "---"
  local lbl = (lb0 ~= "" and lb0 ~= "---") and M.clip(lb0, 7) or ("H" .. (rd.heatIdx or 1))
  local base = rd.clockAnchorSec or rd.clockSec or 0; local sec = base
  if bt(rd.flags or 0, 2) and rd.clockAnchorTick then
    local el = mx(0, (now - rd.clockAnchorTick) / 100.0)
    sec = bt(rd.flags or 0, 4) and mx(0, base - el) or (base + el)
  end
  local t10 = mf(mx(0, sec) * 10 + 0.0001); local wh = mf(t10 / 10)
  M.hdr(now, "RUN (" .. lbl .. ")", sfmt("%02d:%02d.%d", mf(wh / 60), wh % 60, t10 % 10))
  local boxF = false
  if not lA then
    local idx = bCnt + 1; if lR then lR, fI = false, idx end
    dF, boxF = idx, addBtn(-1)
  else lR = false end
  for i = 1, 4 do
    local s, y = rd.seats[i], 12 + (i - 1) * 10
    if lA and lE and i == 1 then lE, fI = false, bCnt + 1 end
    local foc = lA and addBtn(i, true) or false
    if foc then lcd.drawFilledRectangle(0, y, LCD_W, 9, FRC) end
    local rFl = SML + (foc and INVERS or 0)
    local pVal = (s.name ~= "---" and (s.pos or 0) > 0) and s.pos or 0
    local lStr = rd.targetLaps > 0 and sfmt("%d/%d", s.laps, rd.targetLaps) or tostring(s.laps)
    local c = s.code
    local tm = (c == 0xFFFF and "DNF") or (c == 0xFFFE and "DQ") or (c == 0xFFFD and "DNS")
      or (s.name == "---" and "OPEN") or (rd.phase == 1 and c == 0 and (s.ready and "READY" or "WAIT"))
      or (c == 0 and "--") or sfmt(s.fin and "FIN %.2f" or "%.2f", c / 100.0)
    local lx = LCD_W - 6 - #tm * 5
    lcd.drawText(2, y + 1, pVal > 0 and tostring(pVal) or "-", rFl)
    lcd.drawText(9, y + 1, s.ch, rFl)
    lcd.drawText(22, y + 1, M.clip(s.name, mx(6, mf((lx - #lStr * 5 - 25) / 5.5))), rFl)
    lcd.drawText(lx, y + 1, lStr, rFl + RIGHT)
    lcd.drawText(LCD_W - 2, y + 1, tm, rFl + RIGHT)
  end
  if boxF then lcd.drawRectangle(0, 11, LCD_W, 41, SOLID) end
  local ph, lf = rd.phase, rd.raceLife or 0
  local lL = (lf == 1 and "PAUSD") or (lf == 2 and "EMERG") or (lf == 3 and "DONE") or "RACE"
  dF = (ph == 2 or ph == 3) and 1 or (bCnt + 1)
  local sp = PH_SK[ph]
  if not sp then M.softkeys(addBtn, "START", A_ST, "VTX", A_VX, lL, -2)
  elseif sp[5] then M.softkeys(addBtn, sp[1], sp[2], sp[3], sp[4], sp[5], sp[6])
  elseif sp[3] then M.softkeys(addBtn, sp[1], sp[2], sp[3], sp[4], lL, -2)
  else M.softkeys(addBtn, sp[1], sp[2], lL, -2) end
  M.drawModal(md); if ov then fI = sf end
end

return {
  init = function()
    ensureRD(); lA, lR, fI, lP, md, nP = false, false, 0, 0, nil, nil
    if not S.swLd then
      S.swLd, S.dirSwStart, S.dirSwEstop = true, "OFF", "OFF"
      if io and io.open then
        local ok, f = pcall(io.open, "/LOGS/slaprf_dir_sw.txt", "r")
        if ok and f then
          local ok2, raw = pcall(io.read, f, 64); if io.close then pcall(io.close, f) end
          raw = ok2 and (raw or "") or ""
          local a, b = smat(raw, "^%s*([^,\r\n]+)[,\r\n]+([^,\r\n]+)")
          S.dirSwStart = a or smat(raw, "^%s*([^,\r\n]+)") or "OFF"
          if b and b ~= "" then S.dirSwEstop = b end
        end
      end
    end
    swSt0, swEs0 = swVal(S.dirSwStart), swVal(S.dirSwEstop)
  end,
  run = function(ev)
    if ev == nil then return 2 end
    local rd, now = ensureRD(), getTime()
    poll(rd, now)
    local off = M.offline(now)
    if ev ~= 0 then onKey(rd, off, ev) end
    if nP then local r = nP; nP = nil; return r end
    drawUI(rd, now, off)
    if off or S.err then
      bCnt = 0
      if off then if fI < 1 or fI > 2 then fI = 1 end; M.drawModal(addBtn, now, -3, -4)
      else M.frame(4, 11, LCD_W - 10, 39, S.err.title); lcd.drawText(8, 22, M.clip(S.err.msg, 19), SML); M.softkeys(addBtn, "OK", -5) end
    end
    if bCnt > 0 and (fI < 1 or fI > bCnt) then fI = (dF >= 1 and dF <= bCnt) and dF or 1 end
    return 0
  end,
}
