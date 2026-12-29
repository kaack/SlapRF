-- Flat Monochrome Race Director Profile (4), Switch Settings (10) & Standings (11)
local M = ...
local S = M.S
local lcd, LW, LH, pT = lcd, LCD_W, LCD_H, playTone or function() end
local SML, SLD, DOT, CTR, RGT, INV, FRC, ERS = SMLSIZE or 0, SOLID, DOTTED or 0x55, CENTER, RIGHT, INVERS, FORCE or 0, ERASE or 0
local ENX, EPR, EEN, EEX = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT
local mf, mn, mx, mabs = math.floor, math.min, math.max, math.abs
local sfmt, smat, slow = string.format, string.match, string.lower
local band, bor, bt = bit32.band, bit32.bor, bit32.btest
local SN, SO = { "SH", "SF", "SA", "SB", "SC", "SD", "SE", "SG" }, { "OFF" }
for i = 1, 8 do
  local n = SN[i]
  if i > 2 then SO[#SO + 1] = n .. " UP"; SO[#SO + 1] = n .. " MID" end
  SO[#SO + 1] = n .. " DN"; if i < 3 then SO[#SO + 1] = n .. " UP" end
end
for i = 1, 16 do SO[#SO + 1] = sfmt("L%02d", i) end

local tab, fI, lP, uC, swEd, nP = 4, 1, 0, false, nil, nil
local bA, bN = {}, 0
local function addB(a) bN = bN + 1; bA[bN] = a; return fI == bN end

local function lSw()
  if not S.swLd then
    S.swLd, S.dirSwStart, S.dirSwEstop = true, "OFF", "OFF"
    local f = io and io.open("/LOGS/slaprf_dir_sw.txt", "r")
    if f then
      local r = io.read(f, 64) or ""; io.close(f)
      local a, b = smat(r, "^%s*([^,\r\n]+)[,\r\n]+([^,\r\n]+)"); a = a or smat(r, "^%s*([^,\r\n]+)")
      if a and a ~= "" then S.dirSwStart = a end; if b and b ~= "" then S.dirSwEstop = b end
    end
  end
  return S.dirSwStart or "OFF", S.dirSwEstop or "OFF"
end

local function pCp()
  if not swEd or swEd.w == "menu" or not getValue then return end
  for i = 1, 16 do
    local act, was = (tonumber(getValue("ls" .. i)) or 0) > 200, swEd.l[i] == true
    swEd.l[i] = act
    if not was and act then
      local c = sfmt("L%02d", i); if c ~= swEd.v then swEd.v = c; pT(1480, 30, 0, PLAY_NOW or 0); return end
    end
  end
  for i = 1, #SN do
    local nm = SN[i]; local v = tonumber(getValue(slow(nm)))
    if v and mabs(v - (swEd.b[nm] or -1024)) > 350 then
      swEd.b[nm] = v
      local pos = (v < -300 and "UP") or (v > 300 and "DN") or "MID"
      if (nm == "SH" or nm == "SF") and pos == "MID" then pos = "DN" end
      local c = nm .. " " .. pos
      if c ~= swEd.v then swEd.v = c; pT(1360, 28, 0, PLAY_NOW or 0); return end
    end
  end
end

local function poll(rd, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x15 and d[6] == 0xFE and #d >= 37 then
          M.mark(); M.ack(d[7]); local nm = M.ascii(d, 10, 16, "---"); if nm ~= "---" then S.myName = nm end
          local b = bt(d[5], 1) and 26 or (bt(d[5], 2) and 32 or 0)
          S.authOn, S.hasElrs, S.elrsUid = bt(d[5], 8), b > 0, b > 0 and M.hex6(d, b) or ""
        elseif pg == 0x19 and #d >= 54 and d[6] ~= 0xFC then
          M.mark(); rd.stSeen, rd.statCnt = true, mn(4, d[5])
          local rc, nt, sN = d[6], d[10], rd.sNm
          if nt ~= rd.statTot then sN = {}; rd.sNm = sN end
          rd.cutline, rd.isQualCut, rd.statTot, rd.stats = band(rc, 0x7F), bt(rc, 0x80), nt, {}; M.ack(d[9])
          for i = 1, 4 do
            local b = 11 + (i - 1) * 11; local rk = band(d[b], 0x7F)
            if i <= rd.statCnt and rk > 0 and not sN[rk] then lP = 0 end
            rd.stats[i] = { rk, sN[rk] or M.ascii(d, b + 1, 6, "---"), d[b + 7] + d[b + 8] * 256, d[b + 9] + d[b + 10] * 256 }
          end
        elseif pg == 0x21 and #d >= 54 then
          M.mark(); M.ack(d[8]); local st, sN = rd.stats, rd.sNm
          for i = 1, mn(4, d[6]) do
            local b = 9 + (i - 1) * 12; local rk, nm = band(d[b], 0x7F), M.ascii(d, b + 1, 11, "")
            if rk > 0 and nm ~= "" then
              sN[rk] = nm
              for j = 1, 4 do if st[j] and st[j][1] == rk then st[j][2] = nm end end
            end
          end
        else M.commonPkt(pg, d); if pg == 0x20 and (d[6] or 0) == 3 then nP = "BACK_TO_PROFILE" end end
      end
    end
  end
  if M.stepTx(now) or tab == 10 or (now - lP) < 35 then return end
  lP = now
  local pid, off = 0x15, 2
  if tab == 11 then
    local need, sc = false, mn(31, rd.statSc or 0)
    for i = 1, rd.statCnt or 0 do local r = rd.stats[i]; if r and r[1] > 0 and not rd.sNm[r[1]] then need = true; break end end
    pid, off = need and 0x21 or 0x19, need and sc or (0x80 + sc)
  end
  if band(mf(now / 100), 1) == 1 then off = bor(off, 0x40) end
  if M.armed(false) then off = bor(off, 0x20) end
  M.push(0, 1, pid, off)
end

local function exA(a)
  if a == "out" then M.toast(S.authOn and "Signed Out" or "Switched", 120); nP = "BACK_TO_PROFILE"
  elseif a == "unp_ask" then uC, fI = true, 1
  elseif a == "unp_yes" then uC, S.mySlot, S.myName = false, 0, ""; M.send(0x41, 1, 0, "Unpaired Radio", nil, false, true); nP = "BACK_TO_PROFILE"
  elseif a == "cancel" then uC, S.err, fI = false, nil, 1
  elseif a == "menu" then
    if swEd and swEd.w == "menu" then
      S.mList, swEd = swEd.v == "LIST", nil
      local f = io and io.open("/LOGS/slaprf_menu.txt", "w"); if f then io.write(f, (S.mList and "list" or "carousel") .. ",drone,chrono"); io.close(f) end
      pT(1560, 45, 0, PLAY_NOW or 0); M.toast("Menu -> " .. (S.mList and "LIST" or "CAR"), 120)
    else swEd = { w = "menu", v = S.mList and "LIST" or "CAR" }; pT(1200, 30, 0, PLAY_NOW or 0) end
  elseif a == "start" or a == "estop" then
    local x, y = lSw(); local cur = (a == "estop") and y or x
    if swEd and swEd.w == a then
      local v = swEd.v; if a == "estop" then y = v else x = v end
      S.dirSwStart, S.dirSwEstop, swEd = x, y, nil
      local f = io and io.open("/LOGS/slaprf_dir_sw.txt", "w"); if f then io.write(f, x .. "," .. y); io.close(f) end
      pT(v == "OFF" and 880 or 1560, 45, 0, PLAY_NOW or 0); M.toast(((a == "estop") and "E-Stop" or "Start/Stop") .. " -> " .. v, 130)
    else
      local b, l = {}, {}
      if getValue then
        for i = 1, #SN do local nm = SN[i]; b[nm] = tonumber(getValue(slow(nm))) or -1024 end
        for i = 1, 16 do l[i] = (tonumber(getValue("ls" .. i)) or 0) > 200 end
      end
      swEd = { w = a, v = cur, b = b, l = l }; pT(1200, 30, 0, PLAY_NOW or 0)
    end
  end
end

local function drawSt(rd, now)
  local tot = rd.statTot or 0
  M.hdr(now, "STANDINGS", tot > 0 and (tot .. " PIL") or "--")
  rd.statSc = mx(0, mn(mx(0, tot - 4), rd.statSc or 0))
  local rw = (tot > 4) and (LW - 4) or LW; local lapX = rw - 29
  lcd.drawText(2, 11, "# PILOT", SML); lcd.drawText(lapX, 11, "LAP", SML + RGT); lcd.drawText(rw - 2, 11, "3C", SML + RGT)
  local cnt = mn(rd.statCnt or 0, rd.stats and #rd.stats or 0)
  if cnt == 0 then lcd.drawText(mf(LW / 2), 34, (not rd.stSeen or tot > 0) and M.hdr(now, true) or "No laps recorded yet", SML + CTR); return end
  local cut, y = rd.cutline or 0, 21
  for i = 1, cnt do
    if y + 9 > LH then break end
    local r = rd.stats[i]; if not r then break end
    lcd.drawText(2, y + 1, sfmt("%d %s", r[1], M.clip(r[2], (r[1] >= 10) and 10 or 11)), SML)
    lcd.drawText(lapX, y + 1, (r[4] > 0) and sfmt("%.1f", r[4] / 100.0) or "--", SML + RGT)
    lcd.drawText(rw - 2, y + 1, (r[3] > 0) and sfmt("%.1f", r[3] / 100.0) or "--", SML + RGT)
    y = y + 10
    if cut > 0 and r[1] == cut and r[1] < tot and y + 8 <= LH then
      local cL = rd.isQualCut and "CUTOFF" or "ELIM"; local cw = #cL * 6 + 2; local x0 = mf((rw - cw) / 2)
      lcd.drawLine(0, y + 3, x0 - 2, y + 3, DOT, FRC); lcd.drawLine(x0 + cw + 1, y + 3, rw - 1, y + 3, DOT, FRC)
      lcd.drawText(mf(rw / 2), y, cL, SML + CTR); y = y + 8
    end
  end
  M.scroll(21, 40, rd.statSc, 4, tot)
end

local function drawUI(rd, now)
  bN = 0; lcd.clear()
  local ov, sf = (uC or S.err ~= nil), fI; if ov then fI = 0 end
  if tab == 4 then
    M.hdr(now, "PROFILE", (S.hasElrs or (S.mySlot > 0 and S.myName ~= "")) and "PAIRED" or "UNPAIRED")
    lcd.drawText(2, 12, M.clip(S.myName ~= "" and S.myName or "Director", 14), BOLD)
    lcd.drawText(LW - 2, 13, (S.myCh and S.myCh ~= "" and S.myCh ~= "PIT") and S.myCh or "--", SML + RGT)
    lcd.drawText(2, 25, "ELRS UID", SML); lcd.drawText(2, 34, (S.elrsUid and S.elrsUid ~= "") and S.elrsUid or "Auto-bound on claim", SML)
    M.softkeys(addB, S.authOn and "SIGN OUT" or "SWITCH", "out", not S.authOn and "UNPAIR", "unp_ask")
  elseif tab == 10 then
    M.hdr(now, "SETTINGS", swEd and (swEd.w == "menu" and "ROLL/ENT" or "FLIP SW") or "PREFS")
    local x, y = lSw()
    local sR = { { "start", "Start/Stop", x }, { "estop", "E-Stop", y }, { "menu", "Menu Style", S.mList and "LIST" or "CAR" } }
    for i = 1, 3 do
      local sr, ry = sR[i], 13 + (i - 1) * 13
      local isEd = swEd ~= nil and swEd.w == sr[1]
      local spec = isEd and swEd.v or sr[3]
      if addB(sr[1]) or isEd then M.chev(2, ry + 3) end
      lcd.drawText(6, ry + 1, sr[2], SML)
      local vx, vw = LW - 44, 42
      if isEd then M.dotBox(vx, ry - 1, vw, 10) else lcd.drawRectangle(vx, ry - 1, vw, 10, SLD) end
      local swN, pos = smat(spec, "^(S[A-H])%s+(%u+)$")
      local tFl = SML + (isEd and INV or 0)
      if not pos then lcd.drawText(vx + 21, ry + 1, spec, tFl + CTR)
      else
        local tx = vx + mf((vw - (#swN * 5 + 6)) / 2)
        lcd.drawText(tx, ry + 1, swN, tFl)
        local ax, fl = tx + #swN * 5 + 1, isEd and ERS or FRC
        if pos ~= "MID" then
          local y1, y2 = pos == "UP" and 2 or 5, pos == "UP" and 3 or 4
          lcd.drawLine(ax + 2, ry + 1, ax + 2, ry + 6, SLD, fl); lcd.drawPoint(ax + 1, ry + y1, fl); lcd.drawPoint(ax + 3, ry + y1, fl); lcd.drawPoint(ax, ry + y2, fl); lcd.drawPoint(ax + 4, ry + y2, fl)
        else lcd.drawLine(ax, ry + 3, ax + 4, ry + 3, SLD, fl); lcd.drawLine(ax, ry + 4, ax + 4, ry + 4, SLD, fl) end
      end
    end
  else drawSt(rd, now) end
  if ov then fI = sf end
  if uC or S.err then
    bN = 0; M.frame(4, 11, LW - 10, 39, uC and "UNPAIR RADIO?" or S.err.title)
    lcd.drawText(8, 22, uC and "Remove bind from" or M.clip(S.err.msg, 19), SML)
    if uC then lcd.drawText(8, 31, "SlapRF profile?", SML); M.softkeys(addB, "CANCEL", "cancel", "UNPAIR", "unp_yes")
    else M.softkeys(addB, "OK", "cancel") end
  end
end

return {
  init = function(opts)
    local rd = S.rd or {}; S.rd = rd
    rd.statSc, rd.statTot, rd.statCnt, rd.stats, rd.sNm = rd.statSc or 0, rd.statTot or 0, rd.statCnt or 0, rd.stats or {}, rd.sNm or {}
    tab, fI, lP, uC, swEd, nP = (opts and opts.tab) or 4, 1, 0, false, nil, nil
  end,
  run = function(ev)
    if ev == nil then return 2 end
    local rd, now = S.rd, getTime(); rd.sNm = rd.sNm or {}; rd.stats = rd.stats or {}
    poll(rd, now)
    if tab == 10 and swEd then pCp() end
    if uC or S.err then
      if ev == EEX then exA("cancel")
      elseif ev == ENX and fI < bN then fI = fI + 1
      elseif ev == EPR and fI > 1 then fI = fI - 1
      elseif ev == EEN then local a = bA[fI]; if a then exA(a) end end
    elseif tab == 10 and swEd then
      if ev == EEX then swEd = nil
      elseif ev == ENX or ev == EPR then
        if swEd.w == "menu" then swEd.v = (swEd.v == "CAR") and "LIST" or "CAR"
        else
          local d, ci = (ev == ENX) and 1 or -1, 1
          for i = 1, #SO do if SO[i] == swEd.v then ci = i; break end end
          swEd.v = SO[((ci - 1 + d) % #SO) + 1]
        end
      elseif ev == EEN then exA(swEd.w) end
    elseif ev == EEX then return { page = "mrd_menu" }
    elseif tab == 11 then
      local mxS = mx(0, (rd.statTot or 0) - 4)
      if ev == ENX and (rd.statSc or 0) < mxS then rd.statSc, lP = (rd.statSc or 0) + 1, 0
      elseif ev == EPR and (rd.statSc or 0) > 0 then rd.statSc, lP = (rd.statSc or 0) - 1, 0 end
    elseif ev == ENX and fI < bN then fI = fI + 1
    elseif ev == EPR and fI > 1 then fI = fI - 1
    elseif ev == EEN then local a = bA[fI > 0 and fI or 1]; if a then exA(a) end end
    if nP then local r = nP; nP = nil; return r end
    drawUI(rd, now)
    if bN > 0 and (fI < 1 or fI > bN) then fI = 1 end
    return 0
  end,
}
