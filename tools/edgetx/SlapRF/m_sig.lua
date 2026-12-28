-- Flat Shared Monochrome Solo Pilot Live Start-Gate Signals Oscilloscope (Practice & Race Director)
local M = ...
local S = M.S
local mf, mn, mx = math.floor, math.min, math.max
local band, bor, bt, ls, rs = bit32.band, bit32.bor, bit32.btest, bit32.lshift, bit32.rshift

local sig = {}

-- Active pilot trace: [1]=slot, [2]=ch, [3]=above, [4]=lastLvl, [5]=ring, [6]=cross, [7]=head, [8]=cnt, [9]=pend, [10]=pCross
local function rstTr(p) p[5], p[6], p[7], p[8], p[9], p[10] = {}, {}, 0, 0, {}, {} end

local function nmTbl()
  local st = sig.isR and S.rd or S.pd
  if st then st.sigNm = st.sigNm or {}; return st.sigNm end
  return sig.nm
end

local function shift1(a)
  local v, n = a[1], #a
  for i = 1, n - 1 do a[i] = a[i + 1] end
  a[n] = nil
  return v
end

local function pushSmp(p, lvl, cr)
  local h = (p[7] % 80) + 1; p[7], p[5][h], p[6][h], p[4] = h, lvl, cr and true or false, lvl
  if p[8] < 80 then p[8] = p[8] + 1 end
end

local function ingestSamples(p, raw, base, cnt, cxA, cxB, delta, rst)
  if rst then
    rstTr(p)
    for k = 1, cnt do pushSmp(p, raw[base + k] or 5, (cxA > 0 and k == cxA) or (cxB > 0 and k == cxB)) end
    sig.stT, sig.prm = getTime(), false
  else
    for k = mx(1, cnt - delta + 1), cnt do
      p[9][#p[9] + 1] = raw[base + k] or 5
      p[10][#p[10] + 1] = (cxA > 0 and k == cxA) or (cxB > 0 and k == cxB)
    end
    while #p[9] > 20 do pushSmp(p, shift1(p[9]), shift1(p[10])) end
  end
end

local function parseFrame(d)
  if #d < 56 then return end
  M.mark(); sig.seen = true; M.ack(d[5] or 0)
  local fl, gt, tp = d[6] or 0, d[7] or 0, d[12] or 0
  if tp == 0xFD then
    local nms = nmTbl()
    for i = 1, mn(4, band(fl, 7)) do
      local b = 13 + (i - 1) * 11; local sl, nm = d[b] or 0, M.ascii(d, b + 1, 10, "")
      if sl > 0 and nm ~= "" and nm ~= "---" then nms[sl] = nm end
    end
    return
  elseif tp == 0xFE then return end
  local solo = bt(fl, 16); local hi = solo and bt(gt, 64)
  local pCnt = (solo and bt(gt, 128)) and 8 or mn(solo and 8 or 4, band(fl, 7))
  local sIdx, tid = band(rs(fl, 5), 3) + (hi and 4 or 0), band(gt, 15)
  local seq = (d[8] or 0) + (d[9] or 0) * 256
  if getTime() >= sig.hEnd then sig.ent, sig.ext = band(d[10] or 36, 63), band(d[11] or 26, 63) end
  local wi = solo and ((sIdx % 4) + 1) or mn(4, mx(1, sig.sc))
  local p, sl = sig.tr, d[11 + wi * 2] or 0
  local ch, ab = M.decCh(d[12 + wi * 2] or 0, "--")
  if sl > 0 then if sl ~= p[1] then rstTr(p) end; p[1], p[2], p[3] = sl, ch, ab end
  local lim = solo and 44 or 11
  sig.pCnt, sig.gOn, sig.tid, sig.scM, sig.ovM = pCnt, bt(fl, 8), tid, band(rs(gt, 4), 3), (tp <= lim) and (d[56] or 0) or 0
  local mk, delta, rst = (solo and (10 + sIdx) or 0) + tid * 100, 0, false
  if sig.seq == nil or sig.mk ~= mk then rst = true
  else delta = (seq - sig.seq) % 65536; if delta == 0 then return elseif delta > tp then rst = true end end
  sig.seq, sig.mk = seq, mk; if tp <= 0 then return end
  local raw = sig.raw
  for g = 0, 10 do
    local s = 21 + g * 3; local v0, v1, v2, ix = d[s] or 0, d[s + 1] or 0, d[s + 2] or 0, g * 4
    raw[ix + 1] = band(v0, 63); raw[ix + 2] = bor(rs(v0, 6), ls(band(v1, 15), 2))
    raw[ix + 3] = bor(rs(v1, 4), ls(band(v2, 3), 4)); raw[ix + 4] = rs(v2, 2)
  end
  local cx0, cx1 = (tp <= lim) and (d[54] or 0) or 0, (tp <= lim) and (d[55] or 0) or 0
  if solo then
    if sIdx + 1 == sig.sc or pCnt <= 1 then ingestSamples(p, raw, 0, mn(tp, 44), cx0, cx1, delta, rst) end
  else
    local ci = { band(cx0, 15), rs(cx0, 4), band(cx1, 15), rs(cx1, 4) }
    ingestSamples(p, raw, (wi - 1) * 11, mn(tp, 11), ci[wi] or 0, 0, delta, rst)
  end
end

local function fmtLvl(scM, v, unit)
  v = v or 0
  if scM == 1 then return tostring(v * 4) elseif scM == 2 then return tostring(v * 50) end
  return unit and ((-98 + v) .. "dB") or tostring(-98 + v)
end

local function resolveName(slot, ch, idx)
  local nm = nmTbl()[slot]; if nm then return nm end
  local st = sig.isR and S.rd or S.pd
  if st then
    local c1, c2, ss = st.rCache, st.pCache, st.seats
    if c1 then for _, r in pairs(c1) do if r and r.slot == slot and r.name ~= "---" then return r.name end end end
    if c2 then for _, r in pairs(c2) do if r and r.slot == slot and r.name ~= "---" then return r.name end end end
    if ss then
      local s0 = idx and ss[idx]; if s0 and s0.name ~= "---" and (ch == "--" or s0.ch == ch) then return s0.name end
      for i = 1, 4 do local s = ss[i]; if s and s.ch == ch and s.name ~= "---" then return s.name end end
    end
  end
  return "P" .. slot
end

local function ly(v) return 50 - mf((mx(0, mn(63, v or 0)) / 63) * 38) end

local function drawUI(now)
  local lcd, FRC, ERS, SML, CTR, INV, RGT, SLD = lcd, FORCE or 0, ERASE or 0, SMLSIZE, CENTER, INVERS, RIGHT, SOLID
  lcd.clear()
  local p = sig.tr; local qM = #p[9]
  if not sig.prm then if qM >= 2 then sig.prm, sig.stT = true, now end
  else
    local per, stp = (qM >= 8 and 5) or (qM >= 5 and 8) or 10, 0
    while qM > 1 and (now - sig.stT) >= per and stp < 3 do
      pushSmp(p, shift1(p[9]), shift1(p[10]))
      sig.stT, qM, stp = sig.stT + per, qM - 1, stp + 1
    end
  end
  local pCnt, scM, idx = sig.pCnt, sig.scM, sig.sc
  local maxP = (scM == 2) and 1 or 2
  local foc = (sig.foc >= 1 and sig.foc <= maxP) and sig.foc or 1
  local LW = LCD_W; local cx0, hw = mf(LW / 2), mf((LW - 2) / 2)
  local ent, hasT = sig.monoEntered, sig.tid > 0
  local tidT = hasT and ("T" .. sig.tid) or "SIG"
  lcd.drawFilledRectangle(0, 0, LW, 10, FRC)
  if p[1] > 0 then
    lcd.drawText(2, 2, M.clip(tidT .. " " .. (p[2] ~= "--" and (p[2] .. " ") or "") .. resolveName(p[1], p[2], idx), mf((LW - 36) / 5)), SML + INV)
    local rt = fmtLvl(scM, p[4], scM == 0)
    if p[3] then local rw = #rt * 5 + 4; lcd.drawFilledRectangle(LW - 1 - rw, 1, rw, 8, ERS); lcd.drawText(LW - 2, 2, rt, SML + RGT)
    else lcd.drawText(LW - 2, 2, rt, SML + RGT + INV) end
  else
    lcd.drawText(2, 2, hasT and ("SIGNALS " .. tidT) or "SIGNALS", SML + INV)
    lcd.drawText(LW - 2, 2, hasT and (sig.gOn and "LIVE" or "OFFL") or "--", SML + RGT + INV)
  end
  if not sig.seen then lcd.drawText(cx0, 27, M.hdr(now, true), SML + CTR)
  elseif not hasT then lcd.drawText(cx0, 27, "No Start gate timer", SML + CTR)
  elseif not sig.gOn then lcd.drawText(cx0, 27, "Start timer offline", SML + CTR)
  elseif p[8] >= 2 then
    if scM ~= 2 then local ey = ly(sig.ext); for gx = 4, LW - 3, (ent and foc == 2 and 2 or 4) do lcd.drawPoint(gx, ey, FRC) end end
    local ny = ly(sig.ent); for gx = 4, LW - 3, 2 do lcd.drawPoint(gx, ny, FRC); if ent and foc == 1 and gx + 1 < LW - 2 then lcd.drawPoint(gx + 1, ny, FRC) end end
    local nPts, cnt, st0 = mn(p[8], mf((LW - 6) / 2)), p[8], ((p[7] - p[8]) % 80) + 1
    local s0, bx0, px, py = cnt - nPts + 1, LW - 3 - (nPts - 1) * 2, nil, nil
    for k = 0, nPts - 1 do
      local pos = ((st0 + s0 + k - 2) % 80) + 1
      local x, y = bx0 + k * 2, ly(p[5][pos] or 5)
      if px then lcd.drawLine(px, py, x, y, SLD, FRC) end
      if p[6][pos] then for sy = 11, 50, 2 do lcd.drawPoint(x, sy, FRC) end end
      px, py = x, y
    end
  else lcd.drawText(cx0, 27, pCnt == 0 and "No active pilots" or "Waiting for RF...", SML + CTR) end
  local function pill(bx, bw, lbl, isF, isE)
    if isF then if isE then M.dotBox(bx, 52, bw, 12) else lcd.drawFilledRectangle(bx, 52, bw, 12, FRC) end; lcd.drawText(bx + mf(bw / 2), 55, lbl, SML + CTR + INV)
    else lcd.drawRectangle(bx, 52, bw, 12, SLD); lcd.drawText(bx + mf(bw / 2), 55, lbl, SML + CTR) end
  end
  local ovP = (idx >= 1 and bt(sig.ovM, ls(1, idx - 1))) and "*" or ""
  if scM == 2 then pill(0, LW, ovP .. "T:" .. fmtLvl(scM, sig.ent, false), true, ent)
  else
    pill(0, hw, ovP .. "E:" .. fmtLvl(scM, sig.ent, false), foc == 1, ent and foc == 1)
    pill(hw + 2, LW - hw - 2, "X:" .. fmtLvl(scM, sig.ext, false), foc == 2, ent and foc == 2)
  end
end

local function handleEvent(evk)
  local scM, ent, baseA = sig.scM, sig.monoEntered, sig.isR and 0 or 0x80
  local maxP, foc = (scM == 2) and 1 or 2, sig.foc
  if evk == EVT_VIRTUAL_EXIT then
    if ent then sig.monoEntered = false
    else sig.nP = { page = sig.retP, opts = { tab = 0, isRace = sig.isR, sel = sig.sc, retPage = sig.mnP } } end
  elseif EVT_VIRTUAL_ENTER_LONG and evk == EVT_VIRTUAL_ENTER_LONG then
    local p = sig.tr
    if bt(sig.ovM, ls(1, sig.sc - 1)) and p[1] > 0 then sig.hEnd = 0; M.send(0x3A, p[1], baseA + 11, "Reset to All", nil, true, false) end
  elseif evk == EVT_VIRTUAL_ENTER then
    if ent then sig.monoEntered = false elseif sig.tid > 0 then sig.monoEntered = true end
  elseif evk == EVT_VIRTUAL_NEXT or evk == EVT_VIRTUAL_PREV then
    local stp = (evk == EVT_VIRTUAL_NEXT) and 1 or -1
    if not ent then sig.foc = ((foc - 1 + stp) % maxP) + 1
    else
      local isEx = (foc == 2 and scM ~= 2)
      if isEx then sig.ext = mx(0, mn(sig.ent - 2, sig.ext + stp))
      else sig.ent = mx((scM == 2) and 1 or 4, mn(63, sig.ent + stp)); if scM ~= 2 and sig.ext > sig.ent - 2 then sig.ext = sig.ent - 2 end end
      sig.hEnd = getTime() + 120
      M.send(0x3A, sig.tr[1] or 0, baseA + (isEx and (stp > 0 and 10 or 9) or (stp > 0 and 8 or 7)), "", nil, true, false)
    end
  end
end

local function onOut() sig.nP = "BACK_TO_PROFILE" end

return {
  init = function(opts)
    local isR = (opts and opts.isRace) ~= false
    local sc = mx(1, mn(8, (opts and opts.idx) or 1))
    local tr = { (opts and opts.slot) or 0, (opts and opts.ch) or "--", false, 5, {}, {}, 0, 0, {}, {} }
    sig = { isR = isR, retP = (opts and (opts.retPage or opts.ret)) or "m_spec", mnP = (opts and opts.menuPage) or (isR and "mrd_menu" or "mpd_run"),
      sc = sc, tid = 0, scM = 0, gOn = false, ent = 36, ext = 26, pCnt = 0, ovM = 0, foc = 1, monoEntered = false,
      seq = nil, mk = -1, prm = false, hEnd = 0, stT = getTime(), lP = 0, hb = 0, nmA = 0, nP = nil, raw = {}, nm = {}, tr = tr }
    if opts and opts.slot and opts.slot > 0 and opts.nm then nmTbl()[opts.slot] = opts.nm end
  end,
  run = function(event)
    if event == nil then return 2 end
    local now = getTime()
    if crossfireTelemetryPop then
      for _ = 1, 8 do
        local cmd, d = crossfireTelemetryPop(); if not cmd then break end
        if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
          if d[4] == 0x1F then parseFrame(d) else M.commonPkt(d[4], d, onOut) end
        end
      end
    end
    if not M.stepTx(now) and (now - sig.lP) >= 15 then
      sig.lP, sig.hb = now, 1 - sig.hb
      local sc, sl = sig.sc, sig.tr[1]
      local needNm = sl > 0 and not nmTbl()[sl]
      if needNm then sig.nmA = 1 - sig.nmA end
      local basePg = sig.isR and 0x11 or 0x14
      local pg, off
      if needNm and sig.nmA == 1 then pg, off = basePg, (sc <= 4) and 0x1D or 0x10
      elseif sc <= 4 then pg, off = basePg, 0x18 + sc
      else pg, off = 0x1B, (sig.isR and 0x80 or 0x90) + sc - 1 end
      M.push(0, 1, pg, off + (sig.hb == 1 and 0x40 or 0))
    end
    if event ~= 0 then handleEvent(event) end
    if sig.nP then local r = sig.nP; sig.nP = nil; return r end
    drawUI(now)
    return 0
  end,
}
