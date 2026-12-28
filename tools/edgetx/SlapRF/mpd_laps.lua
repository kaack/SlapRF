-- Flat Monochrome Practice Director Laps & Review Chooser + Pilot Laps
local M = ...
local S, lcd, LW = M.S, lcd, LCD_W
local FRC, ERS, SML, INV, CTR, RGT, SLD = FORCE or 0, ERASE or 0, SMLSIZE, INVERS, CENTER, RIGHT, SOLID
local ENX, EPR, EEN, EEX, ELG = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT, EVT_VIRTUAL_ENTER_LONG
local mf, mn, mx = math.floor, math.min, math.max
local band, bor, bt, ls, rs = bit32.band, bit32.bor, bit32.btest, bit32.lshift, bit32.rshift
local V = { nm = "", tot = 0, mSc = 0, lSc = 0, skB = 0, cnt = 0, more = false, alt = 0, fI = 1, lP = 0, laps = {}, btns = {} }

local function ensurePD()
  local pd = S.pd; if not pd then pd = {}; S.pd = pd end
  pd.pTot, pd.pCache = pd.pTot or 0, pd.pCache or {}
  return pd
end

local function addBtn(act, meta)
  local idx = #V.btns + 1; local b = meta or {}; b.act = act; V.btns[idx] = b
  return V.fI == idx
end

local function parseLaps(pd, d)
  if #d < 54 then return end
  M.mark()
  if (d[5] or 0) == 0xFC then
    V.snP = true; M.ack(d[6] or 0); local st0 = d[7] or 0
    if (d[8] or 0) > 0 then pd.pTot = d[8] end
    for c = 0, 2 do
      local b, idx = 9 + c * 16, st0 + c; local sl, fn = d[b] or 0, M.ascii(d, b + 1, 15, "")
      if sl > 0 and fn ~= "" then
        local e = pd.pCache[idx] or { slot = sl, name = fn, ch = "--", laps = 0 }
        e.slot, e.name, e.full = sl, fn, true; pd.pCache[idx] = e
        if V.sl == sl then V.nm = fn end
      end
    end
    return
  elseif (d[5] or 0) == 0xFD then
    V.snP = true; M.ack(d[6] or 0); local st0, cnt = d[7] or 0, mn(2, d[11] or 0)
    if (d[8] or 0) > 0 then pd.pTot = d[8] end
    pd.totLaps, pd.totExact = (d[9] or 0) + (d[10] or 0) * 256, true
    for c = 1, cnt do
      local b, idx = 12 + (c - 1) * 21, st0 + c - 1; local sl = d[b] or 0
      if sl > 0 then
        local nm8 = M.ascii(d, b + 1, 8, "---")
        local e = pd.pCache[idx] or { slot = sl, name = nm8, ch = "--", lastCs = 0 }
        if nm8 ~= "---" and #nm8 > #(e.name or "") then e.name = nm8 end
        e.slot, e.laps, e.exact = sl, (d[b + 9] or 0) + (d[b + 10] or 0) * 256, true; pd.pCache[idx] = e
        if V.sl == sl then V.tot = e.laps end
      end
    end
    return
  end
  local cntB, flB = d[7] or 0, d[5] or 0
  if bt(cntB, 0x20) then M.ack(d[8] or 0); return end
  V.snL = true
  local ext = bt(flB, 0x40)
  V.cnt, V.more = mn(4, band(cntB, ext and 7 or 15)), bt(flB, 0x80) or bt(cntB, 0x80)
  local hiB = ext and (d[6] or 0) or 0; M.ack(d[8] or 0)
  for i = 1, 4 do
    local b = 9 + (i - 1) * 12; local nb = d[b + 9] or 0
    local num = band(nb, 0x7F) + (ext and ((bt(d[b + 8] or 0, 0x80) and 128 or 0) + band(rs(hiB, (i - 1) * 2), 3) * 256 + (bt(flB, ls(1, i - 1)) and 1024 or 0)) or 0)
    V.laps[i] = { idLo = d[b] or 0, idHi = d[b + 1] or 0, num = num, scratched = bt(nb, 0x80), cs = (d[b + 10] or 0) + (d[b + 11] or 0) * 256 }
  end
end

local function parsePkt(pd, pg, d)
  if pg == 0x16 and #d >= 20 then
    local hCnt, sc = d[5] or 0, d[7] or 0
    if not bt(hCnt, 0x80) then return end
    M.mark(); M.ack(d[6] or 0); V.snL = true
    V.cnt = mn(5, band(hCnt, 0x0F)); V.tot = sc + band(rs(hCnt, 4), 7) * 256; V.more = (V.lSc + 5) < V.tot
    for i = 1, 5 do
      local b = 9 + (i - 1) * 6; if b + 5 > #d then break end
      local fl = d[b + 3] or 0
      V.laps[i] = { idLo = d[b] or 0, idHi = d[b + 1] or 0, num = (d[b + 2] or 0) + rs(fl, 2) * 256,
        scratched = bt(fl, 1), pb = bt(fl, 2), cs = (d[b + 4] or 0) + (d[b + 5] or 0) * 256 }
    end
  elseif pg == 0x14 then parseLaps(pd, d)
  elseif pg == 0x13 and #d >= 54 and not bt(d[6] or 0, 0x80) then
    V.snP = true; local off = band(d[6] or 0, 0x1F); M.ack(d[9] or 0); pd.pTot = d[11] or 0
    for i = 1, 4 do
      local b, idx = 13 + (i - 1) * 11, off + i - 1
      local nm, bc, sl, rl = M.ascii(d, b, 6, "---"), d[b + 6] or 0, d[b + 7] or 0, d[b + 8] or 0
      if sl > 0 and nm ~= "---" then
        local prev = pd.pCache[idx]
        local sm = prev and prev.slot == sl
        local keep = sm and prev.exact and rl == 255 and (prev.laps or 0) >= 255
        pd.pCache[idx] = { slot = sl, name = (sm and prev.name and #prev.name > #nm) and prev.name or nm,
          full = sm and prev.full or false, ch = (M.decCh(bc, "--")), chSeen = true,
          laps = keep and prev.laps or rl, exact = keep or (rl < 255) }
      end
    end
    M.mark()
  else M.commonPkt(pg, d); if pg == 0x20 and (d[6] or 0) == 3 then V.nP = "BACK_TO_PROFILE" end end
end

local function poll(pd, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then parsePkt(pd, d[4], d) end
    end
  end
  if M.stepTx(now) or (now - V.lP) < 40 then return end
  V.lP = now
  local pid, off
  if V.sl ~= nil then pid, off = 0x16, 0x80 + band(mx(0, V.lSc - V.skB), 0x1F)
  else
    local po, needCh, exC, nmC = mf(V.mSc / 4) * 4, false, nil, nil
    for i = V.mSc, mn((pd.pTot or 0) - 1, V.mSc + 4) do
      local p = pd.pCache[i]
      if not p or (p.ch == "--" and not p.chSeen) then po, needCh = mf(i / 4) * 4, (not p); if not p then break end end
      if p and not p.exact and not exC then exC = mf(i / 2) end
      if p and not p.full and not nmC then nmC = mf(i / 3) end
    end
    V.alt = (V.alt + 1) % 3
    if (not needCh) and exC ~= nil and V.alt == 1 then pid, off = 0x14, 1 + mn(14, exC)
    elseif (not needCh) and nmC ~= nil and V.alt ~= 0 then pid, off = 0x1B, 0xA0 + mn(15, nmC)
    else pid, off = 0x13, 0x80 + band(po, 0x1F) end
  end
  if band(mf(now / 100), 1) == 1 then off = bor(off, 0x40) end
  M.push(0, 1, pid, off)
end

local function execAct(pd, a)
  if type(a) == "number" then
    if a <= 5 then
      local l = V.laps[a]; if not l then return end
      M.send(0x27, l.idLo, l.idHi, (l.scratched and "Restored L" or "Scratched L") .. l.num, nil, true, false); V.lP = 0
    elseif a >= 100 then
      local p = pd.pCache[a - 100]; if not p then return end
      if V.rev then
        local rd = S.rd or {}; S.rd = rd; rd.marshalSeat, rd.marshalZoom, rd.selPeakOrd, rd.rssi = 1, 0, -1, nil
        M.send(0x35, p.slot, 2, "", nil, false, true)
        V.nP = { page = "mrd_rssi", opts = { isPrac = true, slot = p.slot, name = p.name, ch = p.ch } }
      else
        V.sl, V.nm, V.tot, V.lSc, V.skB, V.cnt, V.snL, V.fI = p.slot, p.name, p.laps or 0, 0, 0, 0, false, 1
        M.send(0x35, p.slot, 0, "", nil, false, true); V.lP = 0
      end
    end
  elseif a == "cancel" then V.dl, S.err, V.fI = nil, nil, 1
  elseif a == "del_yes" and V.dl then
    local dl = V.dl; V.dl, V.fI = nil, 1
    M.send(0x4F, dl.idLo, dl.idHi, "Deleted L" .. dl.num, nil, true, false); V.lP = 0
  end
end

local function drawUI(pd, now)
  V.btns = {}; lcd.clear()
  local ov, sf = (V.dl ~= nil or S.err ~= nil), V.fI; if ov then V.fI = 0 end
  if V.sl == nil then
    local tot = pd.pTot or 0
    M.hdr(now, V.rev and "REVIEW" or "LAPS", tot .. " PIL")
    if tot == 0 then lcd.drawText(mf(LW / 2), 30, (V.snP or pd.seen) and "No pilots checked in" or M.hdr(now, true), SML + CTR)
    else
      V.mSc = mx(0, mn(mx(0, tot - 5), V.mSc))
      local rw = (tot > 5) and (LW - 4) or LW
      for i = 1, mn(5, tot - V.mSc) do
        local idx = V.mSc + i - 1; local p, y = pd.pCache[idx], 12 + (i - 1) * 10
        local foc = addBtn(p and (100 + idx) or nil, { chs = true, pos = i, n = tot })
        if foc then lcd.drawFilledRectangle(0, y, rw, 9, FRC) end
        local fl = SML + (foc and INV or 0)
        if p then
          local lTxt = V.rev and (p.laps .. "L >") or (p.laps .. "L")
          lcd.drawText(2, y + 1, p.ch, fl); lcd.drawText(16, y + 1, M.clip(p.name, mx(10, mf((rw - 20) / 5) - #lTxt)), fl)
          lcd.drawText(rw - 2, y + 1, lTxt, fl + RGT)
        else lcd.drawText(2, y + 1, M.hdr(now, true), fl) end
      end
      M.scroll(12, 50, V.mSc, 5, tot)
    end
  else
    local fLap = (not ov) and V.laps[V.fI]
    local hdrCnt = mx(V.tot or 0, V.cnt, V.cnt > 0 and (V.laps[1].num or 0) or 0)
    if fLap and (fLap.num or 0) > 0 and fLap.scratched then M.hdr(nil, "Hold ENTER to delete", "")
    else M.hdr(now, M.clip(V.nm, 15), hdrCnt .. "L") end
    local cnt = mn(5, V.cnt)
    if cnt == 0 then lcd.drawText(mf(LW / 2), 30, V.snL and "No laps recorded yet" or M.hdr(now, true), SML + CTR)
    else
      local totS = mx(hdrCnt, (V.more and (V.lSc + 6) or (V.lSc + cnt)))
      local rw = (totS > 5) and (LW - 4) or LW
      for i = 1, cnt do
        local l, y = V.laps[i], 12 + (i - 1) * 10
        local foc = addBtn(i, { lst = true, pos = i, lap = l })
        if foc then lcd.drawFilledRectangle(0, y, rw, 9, FRC) end
        local fl, lt, tm = SML + (foc and INV or 0), "L" .. l.num, M.fmtCs(l.cs)
        lcd.drawText(2, y + 1, lt, fl)
        if l.pb and not l.scratched then lcd.drawText(36, y + 1, "PB", fl) end
        lcd.drawText(rw - 2, y + 1, tm, fl + RGT)
        if l.scratched then
          local stFl = foc and ERS or FRC
          lcd.drawLine(2, y + 4, 2 + #lt * 6 - 1, y + 4, SLD, stFl); lcd.drawLine(rw - 2 - #tm * 6, y + 4, rw - 2, y + 4, SLD, stFl)
        end
      end
      M.scroll(12, 50, V.lSc, 5, totS)
    end
  end
  if ov then
    V.fI, V.btns = sf, {}
    if V.dl then
      if V.fI < 1 or V.fI > 2 then V.fI = 1 end
      M.frame(4, 11, LW - 10, 39, "DELETE LAP?")
      lcd.drawText(8, 22, M.clip("Delete L" .. (V.dl.num or 0) .. " (" .. M.fmtCs(V.dl.cs) .. ")?", 19), SML)
      lcd.drawText(8, 31, "Cannot be undone.", SML)
      M.softkeys(addBtn, "CANCEL", "cancel", "DELETE", "del_yes")
    else
      V.fI = 1; M.frame(4, 11, LW - 10, 39, S.err.title); lcd.drawText(8, 22, M.clip(S.err.msg or "", 19), SML)
      M.softkeys(addBtn, "DISMISS", "cancel")
    end
  end
end

local function handleEvent(pd, evk)
  if V.dl or S.err then
    if evk == EEX or (S.err and evk == EEN) then execAct(pd, "cancel")
    elseif evk == ENX and V.fI < #V.btns then V.fI = V.fI + 1
    elseif evk == EPR and V.fI > 1 then V.fI = V.fI - 1
    elseif evk == EEN then local b = V.btns[V.fI > 0 and V.fI or 1]; if b and b.act then execAct(pd, b.act) end end
    return
  end
  if evk == EEX then
    if V.sl ~= nil then V.sl, V.fI, V.lP = nil, 1, 0 else V.nP = { page = "mpd_run", opts = { tab = 0 } } end
    return
  end
  local n = #V.btns; if n == 0 then return end
  local cur, sk = V.btns[V.fI], false
  if evk == ENX then
    if cur and cur.chs and cur.pos == 5 and V.mSc + 5 < cur.n then V.mSc, V.lP = V.mSc + 1, 0
    elseif cur and cur.lst and cur.pos == 5 and ((V.lSc + 5) < (V.tot or 0) or V.more) then V.lSc, V.lP, sk = V.lSc + 1, 0, true
    elseif V.fI < n then V.fI = V.fI + 1 end
  elseif evk == EPR then
    if cur and cur.chs and cur.pos == 1 and V.mSc > 0 then V.mSc, V.lP = V.mSc - 1, 0
    elseif cur and cur.lst and cur.pos == 1 and V.lSc > 0 then V.lSc, V.lP, sk = V.lSc - 1, 0, true
    elseif V.fI > 1 then V.fI = V.fI - 1 end
  elseif ELG and evk == ELG then
    if V.sl ~= nil and cur and cur.lap and cur.lap.scratched then V.dl = { idLo = cur.lap.idLo, idHi = cur.lap.idHi, num = cur.lap.num, cs = cur.lap.cs }; V.fI = 1 end
  elseif evk == EEN then local b = V.btns[V.fI > 0 and V.fI or 1]; if b and b.act then execAct(pd, b.act) end end
  if sk and (V.lSc < V.skB or V.lSc > V.skB + 26) then
    V.skB = mx(0, mf(V.lSc / 16) * 16)
    M.send(0x50, band(V.skB, 0xFF), band(rs(V.skB, 8), 0xFF), "", nil, false, true)
  end
end

return {
  init = function(opts)
    local pd = ensurePD(); V.fI, V.lP, V.dl, V.nP, V.lSc, V.skB, V.cnt, V.tot, V.snL = 1, 0, nil, nil, 0, 0, 0, 0, false
    V.rev = (opts and opts.rev) == true; V.snP = (pd.pTot or 0) > 0 or (pd.seen == true)
    if opts and opts.slot then
      V.sl, V.nm = opts.slot, opts.name or ""
      for _, p in pairs(pd.pCache) do if p and p.slot == V.sl then V.tot = p.laps or 0; break end end
      M.send(0x35, opts.slot, 0, "", nil, false, true)
    else V.sl, V.nm = nil, "" end
  end,
  run = function(event)
    if event == nil then return 2 end
    local pd, now = ensurePD(), getTime()
    poll(pd, now)
    if event ~= 0 then handleEvent(pd, event) end
    if V.nP then local r = V.nP; V.nP = nil; return r end
    if V.lP == 0 then poll(pd, now) end
    drawUI(pd, now)
    if V.fI > #V.btns and #V.btns > 0 then V.fI = 1 end
    return 0
  end,
}
