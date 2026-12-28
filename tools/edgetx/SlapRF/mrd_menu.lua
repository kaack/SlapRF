-- Flat Monochrome Race Director Main Menu (STM32F407 Boxer RAM-optimized)
local M = ...
local S = M.S
local lcd, LW = lcd, LCD_W
local SML, FRC, SLD, RGT = SMLSIZE or 0, FORCE or 0, SOLID, RIGHT
local ENX, EPR, EEN, EEX = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT
local mf, mn, mx = math.floor, math.min, math.max
local smat = string.match
local band, bt, rs = bit32.band, bit32.btest, bit32.rshift

local function loadSw()
  if not S.swLd then
    S.swLd, S.dirSwStart, S.dirSwEstop = true, "OFF", "OFF"
    if io and io.open then
      local ok, f = pcall(io.open, "/LOGS/slaprf_dir_sw.txt", "r")
      if ok and f then
        local ok2, raw = pcall(io.read, f, 64); if io.close then pcall(io.close, f) end
        raw = ok2 and (raw or "") or ""
        local a, b = smat(raw, "^%s*([^,\r\n]+)[,\r\n]+([^,\r\n]+)"); a = a or smat(raw, "^%s*([^,\r\n]+)")
        if a and a ~= "" then S.dirSwStart = a end; if b and b ~= "" then S.dirSwEstop = b end
      end
    end
  end
  return S.dirSwStart or "OFF", S.dirSwEstop or "OFF"
end
local function swOn(sp)
  if not sp or sp == "OFF" or not getValue then return false end
  local li = smat(sp, "^L(%d%d)$")
  if li then local ok, v = pcall(getValue, "ls" .. tonumber(li)); return ok and type(v) == "number" and v > 200 end
  local nm, ps = smat(sp, "^(S[A-H])%s+(%u+)$"); if not nm then return false end
  local ok, v = pcall(getValue, string.lower(nm)); if not ok or type(v) ~= "number" then return false end
  return (ps == "UP" and v < -300) or (ps == "DN" and v > 300) or (ps == "MID" and v >= -300 and v <= 300)
end
local PH_NM = { [0] = "IDLE", [1] = "READY", [2] = "COUNT", [3] = "RACING", [4] = "PAUSED", [5] = "REVIEW", [6] = "CONFIRMED", [7] = "E-STOP" }

local function ensureRD()
  local rd = S.rd
  if not rd then rd = {}; S.rd = rd end
  if rd.targetLaps == nil then
    rd.isRace, rd.flags, rd.phase, rd.raceLife, rd.isOQ, rd.targetLaps, rd.clockSec = true, rd.flags or 0, rd.phase or 1, rd.raceLife or 0, rd.isOQ or false, 3, rd.clockSec or 0
    rd.label, rd.heatIdx, rd.heatTot, rd.minLap, rd.menuSc, rd.savedMenu = rd.label or "WAITING", rd.heatIdx or 0, rd.heatTot or 0, rd.minLap or 4, rd.menuSc or 0, rd.savedMenu or 1
  end
  if not rd.seats then
    rd.seats = { { name = "---", ch = "--", laps = 0, pos = 0, code = 0 }, { name = "---", ch = "--", laps = 0, pos = 0, code = 0 },
      { name = "---", ch = "--", laps = 0, pos = 0, code = 0 }, { name = "---", ch = "--", laps = 0, pos = 0, code = 0 } }
  end
  return rd
end

local function drawSwArrow(x, y, pos)
  if pos == "UP" then
    lcd.drawLine(x + 2, y + 1, x + 2, y + 6, SOLID, FRC); lcd.drawPoint(x + 1, y + 2, FRC); lcd.drawPoint(x + 3, y + 2, FRC); lcd.drawPoint(x, y + 3, FRC); lcd.drawPoint(x + 4, y + 3, FRC)
  elseif pos == "DN" then
    lcd.drawLine(x + 2, y + 1, x + 2, y + 6, SOLID, FRC); lcd.drawPoint(x + 1, y + 5, FRC); lcd.drawPoint(x + 3, y + 5, FRC); lcd.drawPoint(x, y + 4, FRC); lcd.drawPoint(x + 4, y + 4, FRC)
  else
    lcd.drawLine(x, y + 3, x + 4, y + 3, SOLID, FRC); lcd.drawLine(x, y + 4, x + 4, y + 4, SOLID, FRC)
  end
end

local function drawStatusIcon(rw, ry, ic)
  if ic == 1 then
    for j = 0, 3 do lcd.drawLine(rw - 7 + j, ry + 1 + j, rw - 7 + j, ry + 7 - j, SOLID, FRC) end
  elseif ic == 2 then
    lcd.drawFilledRectangle(rw - 7, ry + 1, 2, 7, FRC); lcd.drawFilledRectangle(rw - 4, ry + 1, 2, 7, FRC)
  elseif ic == 3 then
    lcd.drawLine(rw - 8, ry + 4, rw - 6, ry + 6, SOLID, FRC); lcd.drawLine(rw - 6, ry + 6, rw - 2, ry + 2, SOLID, FRC)
  end
end

local fI, lP, wO, vEd, nP = 1, 0, false, nil, nil
local bAct, bPos, bVis, bN, bCnt = {}, {}, {}, {}, 0
local swEs0, swCl = true, 0

local R_TRK = { page = "mrd_trk" }
local R_PIL = { page = "mrd_pil", opts = { tab = 5 } }
local R_QUE = { page = "mrd_pil", opts = { tab = 6 } }
local R_RUN = { page = "mrd_run" }
local R_SCH = { page = "mrd_sch" }
local R_REV = { page = "mrd_rev" }
local R_STD = { page = "mrd_cfg", opts = { tab = 11 } }
local R_SIG = { page = "m_spec", opts = { isRace = true, retPage = "mrd_menu" } }
local R_PRF = { page = "mrd_cfg", opts = { tab = 4 } }
local R_SET = { page = "mrd_cfg", opts = { tab = 10 } }
local mL, mV, mA, mS, mI = {}, {}, {}, {}, {}

local function addBtn(act, pos, vis, n)
  bCnt = bCnt + 1; bAct[bCnt], bPos[bCnt], bVis[bCnt], bN[bCnt] = act, pos, vis, n
  return fI == bCnt
end

local function onOut() nP = "BACK_TO_PROFILE" end

local function poll(rd, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x11 and #d >= 54 then
          M.mark(); rd.seen = true; local pt, clkHi = d[6] or 0, d[8] or 0
          rd.flags, rd.phase, rd.isOQ, rd.targetLaps = d[5] or 0, band(pt, 7), bt(pt, 8), rs(pt, 4)
          rd.raceLife = rs(clkHi, 6)
          rd.clockSec = ((d[7] or 0) + band(clkHi, 0x3F) * 256) / 10.0
          M.ack(d[9] or 0); rd.heatIdx, rd.label = d[10] or 0, M.ascii(d, 11, 5, "---")
          local tot = d[16] or 0; if tot ~= rd.heatTot then rd.heatTot, rd.hCache = tot, nil end
          for i = 0, 3 do
            local b, s = 17 + i * 10, rd.seats[i + 1]
            s.name = M.ascii(d, b, 6, "---"); s.ch = M.decCh(d[b + 6] or 0, "--")
          end
        else M.commonPkt(pg, d, onOut) end
      end
    end
  end
  local offNow = M.offline(now)
  if offNow ~= wO then
    wO, fI, S.offTry = offNow, 1, nil
    if offNow then S.tx = nil; if playTone then playTone(300, 160, 0) end
    else M.toast("Reconnected", 130); if playTone then playTone(1360, 55, 0) end; rd.rCache, rd.qCache, rd.hCache, lP = nil, nil, nil, 0 end
  end
  if M.stepTx(now) or (now - lP) < (offNow and (S.offTry and 25 or 55) or 35) then return end
  lP = now
  M.push(0, 1, 0x11, (band(mf(now / 100), 1) == 1 and 0x40 or 0) + (M.armed(false) and 0x20 or 0))
end

local function execAct(rd, a)
  if a == "vw" then vEd = 0
  elseif a == "wifi" then nP = "OPEN_WIFI"
  elseif a == "retry" then S.offTry = not S.offTry; if S.offTry then lP = 0 end
  elseif a == "err_ok" then S.err, fI = nil, 1
  elseif type(a) == "table" then
    rd.savedMenu = fI
    if a.page == "mrd_sch" then rd.heatScrollInit = false
    elseif a.page == "mrd_rev" then rd.reviewHeatIdx = nil
    elseif a.opts and a.opts.tab == 11 then rd.statSc = 0 end
    nP = a
  end
end

local function putRow(n, l, v, a, sw, ic)
  n = n + 1; mL[n], mV[n], mA[n], mS[n], mI[n] = l, v, a, sw, ic; return n
end

local function drawUI(rd, now)
  bCnt = 0; lcd.clear()
  local ov, sf = (M.offline(now) or S.err ~= nil or S.lockMd), fI; if ov then fI, vEd = 0, nil end
  M.hdr(now, "RACE DIRECTOR", M.clip(rd.label, 8))
  local swSt, swEs = loadSw()
  local actSw = (swSt ~= "OFF") and swSt or ((swEs ~= "OFF") and swEs or nil)
  local lf = rd.raceLife or 0
  local runIc, runTxt = nil, not rd.seen and "..." or (PH_NM[rd.phase] or "IDLE")
  if rd.seen then
    if rd.phase == 7 or lf == 2 then runTxt = "E-STOP"
    elseif rd.phase == 4 or lf == 1 then runIc = 2
    elseif rd.phase == 2 or rd.phase == 3 then runIc = 1
    elseif lf == 3 then runIc = 3 end
  end
  local rIn, qCnt, hTot, sTot = rd.rIn or 0, rd.qCnt or 0, rd.heatTot or 0, rd.statTot or 0
  local nR = putRow(0, "Current View", nil, "vw")
  nR = putRow(nR, "Track", "MIN " .. (rd.minLap or 4) .. "s", R_TRK)
  nR = putRow(nR, "Pilots", (rIn > 0) and (rIn .. " IN") or "ROSTER", R_PIL)
  if rd.isOQ then nR = putRow(nR, "Queue", (qCnt > 0) and (qCnt .. " Q") or "QUEUE", R_QUE) end
  nR = putRow(nR, "Run", runTxt, R_RUN, nil, runIc)
  nR = putRow(nR, "Schedule", (hTot > 0) and ((rd.heatIdx or 0) .. "/" .. hTot) or "NONE", R_SCH)
  nR = putRow(nR, "Review", "HEATS", R_REV)
  nR = putRow(nR, "Standings", (sTot > 0) and (sTot .. " PIL") or "RANKS", R_STD)
  nR = putRow(nR, "Signals", "LIVE RF", R_SIG)
  nR = putRow(nR, "Profile", (S.mySlot > 0 and S.myName ~= "") and M.clip(S.myName, 7) or "DIR", R_PRF)
  nR = putRow(nR, "Settings", "SW", R_SET, actSw)
  local vis = 5
  rd.menuSc = mx(0, mn(mx(0, nR - vis), rd.menuSc or 0))
  local rw = (nR > vis) and (LW - 4) or LW
  for i = 1, mn(vis, nR - rd.menuSc) do
    local idx, ry = rd.menuSc + i, 12 + (i - 1) * 10
    if addBtn(mA[idx], i, vis, nR) then M.chev(2, ry + 4) end
    lcd.drawText(6, ry + 1, mL[idx], SML)
    local swSpec, stIc = mS[idx], mI[idx]
    if mA[idx] == "vw" then M.dotBox(rw - 35, ry - 1, 34, 10, vEd == 1 and "PILOT" or "DIR", vEd ~= nil)
    elseif swSpec then
      local swN, swP = smat(swSpec, "^(S[A-H])%s+(%u+)$")
      if swP then lcd.drawText(rw - 9, ry + 1, swN, SML + RGT); drawSwArrow(rw - 8, ry, swP)
      else lcd.drawText(rw - 3, ry + 1, swSpec, SML + RGT) end
    elseif stIc then drawStatusIcon(rw, ry, stIc)
    else lcd.drawText(rw - 3, ry + 1, mV[idx], SML + RGT) end
  end
  M.scroll(12, 48, rd.menuSc, vis, nR)
  if ov then
    fI, bCnt = sf, 0
    if M.offline(now) then M.drawModal(addBtn, now, "wifi", "retry")
    elseif S.err then
      M.frame(4, 11, LW - 10, 49, S.err.title); lcd.drawText(8, 23, M.clip(S.err.msg, 19), SML)
      M.softkeys(addBtn, "OK", "err_ok", 1)
    end
  end
end

return {
  init = function() S.app = "rd"; local rd = ensureRD(); fI, lP, vEd, nP = rd.savedMenu or 1, 0, nil, nil; local _, e = loadSw(); swEs0 = swOn(e) end,
  run = function(ev)
    if ev == nil then return 2 end
    local rd, now = ensureRD(), getTime()
    poll(rd, now)
    local _, swEs = loadSw(); local cEs = swOn(swEs)
    if not M.offline(now) and swEs ~= "OFF" and cEs and not swEs0 and now >= swCl then
      swCl = now + 80; M.send(0x12, 0, 0, "EMERGENCY STOP!", nil, true, true)
    end
    swEs0 = cEs
    if M.offline(now) or S.err then
      if ev == EEX then if S.err then S.err, fI = nil, 1 else return 1 end
      elseif ev == ENX and fI < bCnt then fI = fI + 1
      elseif ev == EPR and fI > 1 then fI = fI - 1
      elseif ev == EEN then local a = bAct[fI]; if a then execAct(rd, a) end end
    elseif vEd ~= nil then
      if ev == EEX then vEd = nil
      elseif ev == ENX or ev == EPR then vEd = 1 - vEd
      elseif ev == EEN then local s = vEd == 1; vEd = nil; if s then nP = "SWITCH_TO_PILOT" end end
    elseif ev == EEX then return "BACK_TO_EVENTS"
    elseif ev == ENX then
      local vis = bVis[fI]
      if vis and bPos[fI] == vis and rd.menuSc + vis < (bN[fI] or 0) then rd.menuSc = rd.menuSc + 1
      elseif fI < bCnt then fI = fI + 1 end
    elseif ev == EPR then
      if bVis[fI] and bPos[fI] == 1 and rd.menuSc > 0 then rd.menuSc = rd.menuSc - 1
      elseif fI > 1 then fI = fI - 1 end
    elseif ev == EEN then local a = bAct[fI > 0 and fI or 1]; if a then execAct(rd, a) end end
    if nP then local r = nP; nP = nil; return r end
    drawUI(rd, now)
    if bCnt > 0 and (fI < 1 or fI > bCnt) then fI = 1 end
    return 0
  end,
}
