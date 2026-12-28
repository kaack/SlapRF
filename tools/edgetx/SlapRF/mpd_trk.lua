-- Flat Monochrome Practice Director Track Gates & Rules
local M = ...
local S = M.S
local lcd, LW = lcd, LCD_W
local SML, FRC, ERS, CTR, RGT, INV, SLD, DOT = SMLSIZE or 0, FORCE or 0, ERASE, CENTER, RIGHT, INVERS, SOLID, DOTTED
local ENX, EPR, EEN, EEX = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT
local mf, mn, mx, sfmt = math.floor, math.min, math.max, string.format
local band, bt, ls, rs = bit32.band, bit32.btest, bit32.lshift, bit32.rshift

local fI, dF, lP, md, rEd, lA, lE, lR, nP, fTid = 1, 1, 0, nil, nil, nil, false, nil, nil, nil
local bAct, bLst, bN, bCnt = {}, {}, {}, 0
local BM, BT = { [0] = "OFF", [1] = "ENT", [2] = "PK", [3] = "EXT" }, { [0] = "OFF", [1] = "ENTER", [2] = "PEAK", [3] = "EXIT" }
local KS, LB, MN, MX, ST = { 0, 1, 3, 4, 5, 2 }, { "Scope", "Min Lap", "Max Lap", "Min Cross", "Beep", "RF Sens" }, { 0, 2, 0, 0, 0, 0 }, { 0, 120, 300, 200, 3, 100 }, { 1, 1, 5, 5, 1, 5 }

local function addBtn(act, lst, n) bCnt = bCnt + 1; bAct[bCnt], bLst[bCnt], bN[bCnt] = act, lst, n; return fI == bCnt end

local function poll(pd, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x14 and #d >= 54 and (d[5] or 0) ~= 0xFD and bt(d[7] or 0, 0x20) then
          M.mark(); pd.trkSeen = true; pd.minLap, pd.rfSens = d[5] or 4, d[6] or 50; M.ack(d[8] or 0)
          pd.maxLap, pd.minCross = (d[9] or 0) + (d[10] or 0) * 256, (d[11] or 10) + (d[12] or 0) * 256
          local rb, tL = d[13] or 1, {}
          pd.beep, pd.beepSimple, pd.hasRf, pd.trkOv = band(rb, 3), bt(rb, 0x40) and bt(rb, 0x10) or false, (not bt(rb, 0x40)) or bt(rb, 0x20), d[15] or 0
          for ti = 1, mn(6, d[16] or 0) do
            local tb = 17 + (ti - 1) * 6; local tid = d[tb] or 0
            if tid > 0 then
              local tfl, lbl = d[tb + 1] or 0, M.ascii(d, tb + 3, 3, "")
              tL[#tL + 1] = { tid, bt(tfl, 1), bt(tfl, 2), bt(tfl, 4), rs(tfl, 4), lbl ~= "" and lbl or ("T" .. tid) }
              if fTid == tid then
                local sc = mx(0, mn(ti - 1, mx(pd.trkSc or 0, ti - 3)))
                pd.trkSc, fTid = sc, nil; if lA == "g" then fI = ti - sc end
              end
            end
          end
          pd.trkTimers, fTid = tL, nil
          if (pd.trkScope or 0) > 0 then
            local ok = false; for _, tm in ipairs(tL) do if tm[1] == pd.trkScope and tm[3] then ok = true; break end end
            if not ok then pd.trkScope = 0 end
          end
        else M.commonPkt(pg, d); if pg == 0x20 and (d[6] or 0) == 3 then nP = "BACK_TO_PROFILE" end end
      end
    end
  end
  if not M.stepTx(now) and (now - lP) >= 35 then
    lP = now
    local sc = ((pd.trkSub or 1) == 2) and (pd.trkScope or 0) or 0
    M.push(0, 1, 0x14, ((sc > 0 and sc <= 7) and (0x10 + sc) or 0x1F) + (band(mf(now / 100), 1) == 1 and 0x40 or 0) + (M.armed(false) and 0x20 or 0))
  end
end

local function onKey(pd, ev)
  if md then
    if ev == EEN then
      local it = md.items[md.sel]; md = nil
      if it then
        if it.op == 3 or it.op == 4 then
          fTid = it.tid; local tL, d = pd.trkTimers or {}, (it.op == 3) and -1 or 1
          for i = 1, #tL do
            local j = i + d
            if tL[i][1] == it.tid and tL[j] and tL[j][3] then
              tL[i], tL[j] = tL[j], tL[i]; tL[i][5], tL[j][5] = tL[j][5], tL[i][5]
              local sc = mx(0, mn(j - 1, mx(pd.trkSc or 0, j - 3))); pd.trkSc, fI = sc, j - sc; break
            end
          end
        end
        M.send(0x3A, it.tid, 0x80 + it.op, it.m, nil, true); lP = 0
      end
    else md = M.keyModal(md, ev) end
  elseif S.err then if ev == EEX or ev == EEN then S.err, fI = nil, 1 end
  elseif rEd then
    if ev == EEX then rEd = nil
    elseif ev == EEN then
      local k, v, sh = rEd[1], rEd[2], ls(band(pd.trkScope or 0, 7), 4); rEd = nil
      if k == 0 then pd.trkScope, lP = v, 0
      else
        local wv, msg = v, ""
        if k == 1 then pd.minLap, msg = v, "Min Lap " .. v .. "s"
        elseif k == 3 then pd.maxLap, wv, msg = v, mf(v / 5), v > 0 and ("Max Lap " .. v .. "s") or "Max Lap OFF"
        elseif k == 4 then pd.minCross, msg = v, sfmt("Min Cross %.2fs", v / 100.0)
        elseif k == 5 then pd.beep, msg = v, "Beep " .. (BT[v] or "ENTER")
        else pd.rfSens, msg = v, "RF Sens " .. v .. "%" end
        M.send(0x3B, wv, sh + k, msg, nil, true)
      end
    elseif ev == ENX or ev == EPR then
      local d, scs = (ev == ENX) and 1 or -1, rEd[6]
      if scs then
        local ci = 1; for i = 1, #scs do if scs[i] == rEd[2] then ci = i; break end end
        rEd[2] = scs[((ci - 1 + d) % #scs) + 1]
      else rEd[2] = mx(rEd[3], mn(rEd[4], rEd[2] + d * rEd[5])) end
    end
  elseif ev == EEX then
    if lA then lR, lA = lA, nil else nP = { page = "mpd_run", opts = { tab = 0 } } end
  elseif ev == ENX or ev == EPR then
    local d = (ev == ENX) and 1 or -1
    if lA then
      local fl, ll = 0, 0; for i = 1, bCnt do if bLst[i] == lA then if fl == 0 then fl = i end; ll = i end end
      local n = bN[fI]
      if d > 0 and fI >= ll and n then
        if lA == "g" and pd.trkSc + 3 < n then pd.trkSc = pd.trkSc + 1
        elseif lA == "r" and pd.trkRSc + 4 < n then pd.trkRSc = pd.trkRSc + 1 end
      elseif d < 0 and fI <= fl then
        if lA == "g" and pd.trkSc > 0 then pd.trkSc = pd.trkSc - 1
        elseif lA == "r" and pd.trkRSc > 0 then pd.trkRSc = pd.trkRSc - 1 end
      elseif fl > 0 then fI = mx(fl, mn(ll, fI + d)) end
    else fI = mx(1, mn(bCnt, fI + d)) end
  elseif ev == EEN then return bAct[fI > 0 and fI or 1] end
end

local function drawGates(pd, tL, onT, now)
  lcd.drawLine(4, 17, LW - 5, 17, DOT, FRC)
  if #onT == 0 then lcd.drawFilledRectangle(60, 13, 9, 9, ERS); lcd.drawRectangle(60, 13, 9, 9, DOT)
  else
    local stX = mn(26, mf((LW - 24) / mx(1, #onT))); local x0 = 64 - mf(((#onT - 1) * stX) / 2)
    for gi, tm in ipairs(onT) do
      local cx, sf = x0 + (gi - 1) * stX, tm[4]
      lcd.drawFilledRectangle(cx - 7, 12, 15, 10, sf and FRC or ERS)
      if not sf then lcd.drawRectangle(cx - 7, 12, 15, 10, SLD) end
      lcd.drawText(cx, 14, M.clip(tm[6], 3), SML + CTR + (sf and INV or 0))
    end
  end
  pd.trkSc = mx(0, mn(mx(0, #tL - 3), pd.trkSc or 0))
  if #tL == 0 then if lA == "g" then lA = nil end; lcd.drawText(mf(LW / 2), 34, pd.trkSeen and "NO TIMERS DETECTED" or M.hdr(now, true), SML + CTR); return end
  local visG, rwG, inG, boxF = mn(3, #tL - pd.trkSc), (#tL > 3) and (LW - 4) or LW, lA == "g", false
  if not inG then local idx = bCnt + 1; if lR == "g" then lR, fI = nil, idx end; dF, boxF = idx, addBtn(1) else lR = nil end
  for i = 0, visG - 1 do
    local tm, ry = tL[pd.trkSc + i + 1], 24 + i * 9
    if inG and lE and i == 0 then lE, fI = false, bCnt + 1 end
    if inG and addBtn({ tm, #onT, g = true }, "g", #tL) then M.chev(2, ry + 4) end
    local lb = M.clip(tm[6], 4) .. " " .. (tm[2] and "ON" or "OFF"); lcd.drawText(6, ry + 1, lb, SML)
    if tm[3] and tm[4] then
      local fx = 8 + #lb * 5
      for r = 0, 2 do for c = 0, 3 do
        if (r + c) % 2 == 0 then lcd.drawFilledRectangle(fx + c * 2, ry + 1 + r * 2, 2, 2, FRC) end
      end end
    end
    lcd.drawText(rwG - 2, ry + 1, tm[3] and sfmt("[#%d -]", tm[5]) or "[ + ]", SML + RGT)
  end
  if boxF then lcd.drawRectangle(0, 23, rwG, visG * 9 + 1, SLD) end
  M.scroll(23, 28, pd.trkSc, 3, #tL)
end

local function drawRules(pd, onT)
  local scT, ovM, scs = pd.trkScope or 0, pd.trkOv or 0, { 0 }
  for _, tm in ipairs(onT) do scs[#scs + 1] = tm[1] end
  local ek, ev0, nR = rEd and rEd[1] or -1, rEd and rEd[2], (pd.hasRf ~= false) and 6 or 5
  pd.trkRSc = mx(0, mn(nR - 4, pd.trkRSc or 0))
  local visR, rwR, inR, boxF = mn(4, nR - pd.trkRSc), (nR > 4) and (LW - 4) or LW, lA == "r", false
  if not inR then local idx = bCnt + 1; if lR == "r" then lR, fI = nil, idx end; dF, boxF = idx, addBtn(2) else lR = nil end
  for i = 0, visR - 1 do
    local ri, ry = pd.trkRSc + i + 1, 12 + i * 10; local k = KS[ri]
    local cv = (k == 0 and scT) or (k == 1 and (pd.minLap or 4)) or (k == 3 and (pd.maxLap or 0)) or (k == 4 and (pd.minCross or 10)) or (k == 5 and (pd.beep or 1)) or (pd.rfSens or 50)
    local v, tx = (ek == k) and ev0 or cv
    if k == 0 then
      tx = "All Timers"; if v > 0 then tx = "T" .. v .. " (Gate)"; for _, tm in ipairs(onT) do if tm[1] == v then tx = tm[6] .. " (Gate)"; break end end end
    elseif k == 1 then tx = v .. "s"
    elseif k == 3 then tx = v > 0 and (v .. "s") or "OFF"
    elseif k == 4 then tx = sfmt("%.2fs", v / 100.0)
    elseif k == 5 then tx = pd.beepSimple and (v == 0 and "OFF" or "ON") or (BM[v] or "ENT")
    else tx = v .. "%" end
    if ri > 1 and scT > 0 and bt(ovM, ls(1, ri - 2)) then tx = "*" .. tx end
    if inR and lE and i == 0 then lE, fI = false, bCnt + 1 end
    local foc, isEd = inR and addBtn({ k, cv, MN[ri], MX[ri], ST[ri], ri == 1 and scs or nil }, "r", nR) or false, ek == k
    if foc or isEd then M.chev(2, ry + 4) end
    lcd.drawText(6, ry + 1, LB[ri], SML)
    if isEd then
      local vw = mx(28, #tx * 5 + 8); local vx = rwR - 1 - vw
      M.dotBox(vx, ry - 1, vw, 10, tx, true)
    else lcd.drawText(rwR - 2, ry + 1, tx, SML + RGT) end
  end
  if boxF then lcd.drawRectangle(0, 11, rwR, visR * 10, SLD) end
  M.scroll(11, 40, pd.trkRSc, 4, nR)
end

return {
  init = function()
    local pd = S.pd or {}; S.pd = pd
    if not pd.trkTimers then pd.trkTimers, pd.trkSub = {}, pd.trkSub or 1 end
    fI, lP, md, rEd, lA, lR, nP, fTid = 1, 0, nil, nil, nil, nil, nil, nil
  end,
  run = function(ev)
    if ev == nil then return 2 end
    local pd, now = S.pd, getTime(); if not pd.trkTimers then pd.trkTimers = {} end
    poll(pd, now)
    local act = (ev ~= 0) and onKey(pd, ev) or nil
    if act == 1 then lA, lE = "g", true
    elseif act == 2 then lA, lE = "r", true
    elseif act == 3 then if (pd.trkSub or 1) ~= 1 then pd.trkSub, lA, rEd, fI, lP = 1, nil, nil, 1, 0 end
    elseif act == 4 then if pd.trkSub ~= 2 then pd.trkSub, lA, rEd, fI, lP = 2, nil, nil, 1, 0 end
    elseif act == 5 then S.err, fI = nil, 1
    elseif type(act) == "table" then
      if act.g then
        local tm, nOn = act[1], act[2]; local tid, tl = tm[1], tm[6]
        if tm[3] then
          local it = {}
          if not tm[4] then it[#it + 1] = { lbl = "Set Start/Finish", tid = tid, op = 6, m = tl .. " Start/Finish" } end
          if tm[5] > 1 then it[#it + 1] = { lbl = "Move Up", tid = tid, op = 3, m = "Moved " .. tl .. " up" } end
          if tm[5] > 0 and tm[5] < nOn then it[#it + 1] = { lbl = "Move Down", tid = tid, op = 4, m = "Moved " .. tl .. " down" } end
          it[#it + 1] = { lbl = "Remove (-)", tid = tid, op = 2, m = "Removed " .. tl }
          md = { title = tl .. " GATE", sel = 1, scroll = 0, items = it }
        else M.send(0x3A, tid, 0x81, "Added " .. tl, nil, true); lP = 0 end
      elseif act[1] == 5 and pd.beepSimple then
        local nxt = ((pd.beep or 1) == 0) and 2 or 0; pd.beep = nxt
        M.send(0x3B, nxt, ls(band(pd.trkScope or 0, 7), 4) + 5, nxt == 0 and "Beep OFF" or "Beep ON", nil, true)
      else rEd = act end
    end
    if nP then local r = nP; nP = nil; return r end
    bCnt, dF = 0, 1; lcd.clear()
    local ov, sf = (S.err ~= nil or md ~= nil), fI; if ov then fI = 0 end
    local tSub, tL, onT = pd.trkSub or 1, pd.trkTimers, {}
    for _, tm in ipairs(tL) do if tm[3] then onT[#onT + 1] = tm end end
    if tSub == 2 then
      local scL = "ALL"
      if (pd.trkScope or 0) > 0 then for _, tm in ipairs(tL) do if tm[1] == pd.trkScope then scL = tm[6]; break end end end
      M.hdr(now, "TRACK RULES", scL); drawRules(pd, onT)
    else M.hdr(now, "TRACK GATES", sfmt("%d/%d", #onT, #tL)); drawGates(pd, tL, onT, now) end
    M.softkeys(addBtn, tSub == 1 and "~GATES" or "GATES", 3, tSub == 2 and "~RULES" or "RULES", 4)
    M.drawModal(md); if ov then fI = sf end
    if S.err then
      bCnt = 0; M.frame(4, 11, LW - 10, 39, S.err.title); lcd.drawText(8, 22, M.clip(S.err.msg, 19), SML)
      M.softkeys(addBtn, "OK", 5)
    end
    if bCnt > 0 and (fI < 1 or fI > bCnt) then fI = (dF >= 1 and dF <= bCnt) and dF or 1 end
    return 0
  end,
}
