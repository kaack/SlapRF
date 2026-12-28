-- Flat Shared Monochrome Live Start-Gate Spectrum View (Practice & Race Director)
local M = ...
local S, lcd = M.S, lcd
local FRC, ERS, SML, CTR, INV, RGT, SLD = FORCE or 0, ERASE or 0, SMLSIZE, CENTER, INVERS, RIGHT, SOLID
local mf, mn, mx = math.floor, math.min, math.max
local band, bor, bt, ls, rs = bit32.band, bit32.bor, bit32.btest, bit32.lshift, bit32.rshift
local EEX, EEN, ENX, EPR = EVT_VIRTUAL_EXIT, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV

local isRace, retPage, sel, lP, hb, nmA, nmH, nP = true, "mrd_menu", 1, 0, 0, 0, 0, nil
local sp = {}

local function nmTbl()
  local st = isRace and S.rd or S.pd
  if st then st.sigNm = st.sigNm or {}; return st.sigNm end
  return sp.nm
end

local function parseSpec(d, fl, gt)
  sp.pCnt, sp.gOn, sp.tid, sp.scM = mn(8, band(fl, 15)), bt(fl, 16), band(gt, 15), band(rs(gt, 4), 3)
  sp.ent, sp.ext, sp.ovM = band(d[8] or 36, 63), band(d[9] or 26, 63), d[10] or 0
  local brst, sq8 = bt(fl, 32), d[53] or 0
  local hi24 = brst and ((d[54] or 0) + (d[55] or 0) * 256 + (d[56] or 0) * 65536) or 0
  local isNew = brst and (sp.seq ~= nil) and (sq8 ~= sp.seq)
  if brst then sp.seq = sq8 end
  if isNew then sp.stT, sp.stg = getTime(), 1 end
  for i = 1, 8 do
    local p = sp.p[i]
    if i <= sp.pCnt then
      local b = 13 + (i - 1) * 5
      local ch, ab = M.decCh(d[b + 1] or 0, "--")
      local lv = band(d[b + 2] or 5, 63)
      p[1], p[2], p[3], p[5] = d[b] or 0, ch, ab, mx(lv, band(d[b + 3] or lv, 63))
      if isNew then
        local b4 = d[b + 4] or lv
        p[6], p[7], p[8] = band(b4, 63), bor(ls(band(rs(hi24, (i - 1) * 3), 7), 3), ls(rs(b4, 6), 1)), lv
      else p[4], p[6], p[7], p[8] = lv, lv, lv, lv end
    else p[1], p[2], p[3] = 0, "--", false end
  end
end

local function parseFrame(d)
  if #d < 56 then return end
  M.mark(); sp.seen = true; M.ack(d[5] or 0)
  local fl, gt, tp, nms = d[6] or 0, d[7] or 0, d[12] or 0, nmTbl()
  if tp == 0xFD then
    for i = 1, mn(4, band(fl, 7)) do
      local b = 13 + (i - 1) * 11; local sl, nm = d[b] or 0, M.ascii(d, b + 1, 10, "")
      if sl > 0 and nm ~= "" and nm ~= "---" then nms[sl] = nm end
    end
    return
  end
  if tp == 0xFE then parseSpec(d, fl, gt); return end
  local solo = bt(fl, 16); local hi = solo and bt(gt, 64)
  sp.pCnt = (solo and bt(gt, 128)) and 8 or mn(solo and 8 or 4, band(fl, 7))
  sp.gOn, sp.tid, sp.scM = bt(fl, 8), band(gt, 15), band(rs(gt, 4), 3)
  sp.ent, sp.ext, sp.ovM = band(d[10] or 36, 63), band(d[11] or 26, 63), d[56] or 0
  local raw = sp.raw
  for g = 0, 10 do
    local s = 21 + g * 3; local v0, v1, v2, ix = d[s] or 0, d[s + 1] or 0, d[s + 2] or 0, g * 4
    raw[ix + 1] = band(v0, 63); raw[ix + 2] = bor(rs(v0, 6), ls(band(v1, 15), 2))
    raw[ix + 3] = bor(rs(v1, 4), ls(band(v2, 3), 4)); raw[ix + 4] = rs(v2, 2)
  end
  local mb = hi and 4 or 0
  for i = 1, 4 do
    local p = sp.p[mb + i]; local ch, ab = M.decCh(d[12 + i * 2] or 0, "--")
    p[1], p[2], p[3] = d[11 + i * 2] or 0, ch, ab
    if not solo and i <= sp.pCnt and tp > 0 then
      local lv, pk, b0 = raw[(i - 1) * 11 + mn(tp, 11)] or 5, 5, (i - 1) * 11
      for k = 1, mn(tp, 11) do if (raw[b0 + k] or 5) > pk then pk = raw[b0 + k] end end
      p[4], p[5] = lv, mx(lv, pk)
    end
  end
  if solo and tp > 0 then
    local si = band(rs(fl, 5), 3) + mb + 1; local p = sp.p[si]
    if p then
      local n = mn(tp, 44); local lv, pk = raw[n] or 5, 5
      for k = 1, n do if (raw[k] or 5) > pk then pk = raw[k] end end
      p[4], p[5] = lv, mx(lv, pk)
    end
  end
end

local function fmtLvl(scM, v, unit)
  v = v or 0
  if scM == 1 then return tostring(v * 4) elseif scM == 2 then return tostring(v * 50) end
  return unit and ((-98 + v) .. "dB") or tostring(-98 + v)
end

local function resolveName(slot, ch, idx)
  local nm = nmTbl()[slot]; if nm then return nm end
  local st = isRace and S.rd or S.pd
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
  lcd.clear()
  local pCnt, scM, hasT = sp.pCnt, sp.scM, sp.tid > 0
  if sp.stg and sp.stg < 4 and pCnt > 0 then
    local el = now - (sp.stT or now)
    local stg = (el >= 26) and 3 or ((el >= 13) and 2 or 1)
    sp.stg = stg
    if (now - (sp.glT or 0)) >= 4 then
      sp.glT = now
      for i = 1, pCnt do
        local pi = sp.p[i]; local tg = pi[5 + stg] or pi[4]
        local df = tg - pi[4]
        pi[4] = (df > 6 and (pi[4] + 6)) or (df < -6 and (pi[4] - 6)) or tg
      end
    end
  end
  local LW = LCD_W; local cx0 = mf(LW / 2)
  if pCnt > 0 then sel = mx(1, mn(pCnt, sel)) else sel = 1 end
  local p = (pCnt > 0) and sp.p[sel] or nil
  local tidT = hasT and ("T" .. sp.tid) or "SIG"
  lcd.drawFilledRectangle(0, 0, LW, 10, FRC)
  if p and p[1] > 0 then
    lcd.drawText(2, 2, M.clip(tidT .. " " .. (p[2] ~= "--" and (p[2] .. " ") or "") .. resolveName(p[1], p[2], sel), mf((LW - 36) / 5)), SML + INV)
    local rt = fmtLvl(scM, p[4], scM == 0)
    if p[3] then local rw = #rt * 5 + 4; lcd.drawFilledRectangle(LW - 1 - rw, 1, rw, 8, ERS); lcd.drawText(LW - 2, 2, rt, SML + RGT)
    else lcd.drawText(LW - 2, 2, rt, SML + RGT + INV) end
  else
    lcd.drawText(2, 2, hasT and ("SPECTRUM " .. tidT) or "SPECTRUM", SML + INV)
    lcd.drawText(LW - 2, 2, hasT and (sp.gOn and "LIVE" or "OFFL") or "--", SML + RGT + INV)
  end
  if not sp.seen then lcd.drawText(cx0, 27, M.hdr(now, true), SML + CTR); return end
  if not hasT then lcd.drawText(cx0, 27, "No Start gate timer", SML + CTR); return end
  if not sp.gOn then lcd.drawText(cx0, 27, "Start timer offline", SML + CTR); return end
  if pCnt == 0 then lcd.drawText(cx0, 27, "No active pilots", SML + CTR); return end
  if scM ~= 2 then local ey = ly(sp.ext); for gx = 2, LW - 3, 4 do lcd.drawPoint(gx, ey, FRC) end end
  local ny = ly(sp.ent); for gx = 2, LW - 3, 2 do lcd.drawPoint(gx, ny, FRC) end
  local colW = mf(LW / pCnt)
  for i = 1, pCnt do
    local pi, cx = sp.p[i], (i - 1) * colW
    local cw = (i == pCnt) and (LW - cx) or colW
    local bw = mn(18, mx(6, cw - 6))
    local bx = cx + mf((cw - bw) / 2)
    local ty, py = ly(pi[4]), ly(mx(pi[4], pi[5]))
    lcd.drawFilledRectangle(bx, ty, bw, mx(2, 50 - ty), FRC)
    if py < ty - 1 then lcd.drawFilledRectangle(bx, py, bw, 2, FRC) end
    local pw = mx(10, cw - 1)
    local lbl = (pi[2] ~= "--") and pi[2] or ("P" .. i)
    if i == sel then
      lcd.drawPoint(bx - 1, 50, FRC); lcd.drawPoint(bx + bw, 50, FRC)
      lcd.drawFilledRectangle(cx, 52, pw, 12, FRC)
      lcd.drawText(cx + mf(pw / 2), 55, lbl, SML + CTR + INV)
    else
      lcd.drawRectangle(cx, 52, pw, 12, SLD)
      lcd.drawText(cx + mf(pw / 2), 55, lbl, SML + CTR)
    end
  end
end

local function onOut() nP = "BACK_TO_PROFILE" end

return {
  init = function(opts)
    isRace = (opts and opts.isRace) ~= false
    retPage = (opts and opts.retPage) or (isRace and "mrd_menu" or "mpd_run")
    sel = (opts and opts.sel) or 1
    local ps = {}; for i = 1, 8 do ps[i] = { 0, "--", false, 5, 5 } end
    sp = { tid = 0, scM = 0, gOn = false, ent = 36, ext = 26, pCnt = 0, ovM = 0, nm = {}, raw = {}, p = ps }
    local st = isRace and S.rd or S.pd
    if isRace and st and st.seats then
      local n = 0
      for i = 1, 4 do
        local s = st.seats[i]
        if s and s.name and s.name ~= "---" and s.name ~= "" then
          n = n + 1; ps[n][2] = s.ch or "--"
        end
      end
    end
    lP, hb, nmA, nmH, nP = 0, 0, 0, 0, nil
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
    if not M.stepTx(now) and (now - lP) >= 15 then
      lP, hb = now, 1 - hb
      local nms, nLo, nHi = nmTbl(), false, false
      for i = 1, sp.pCnt do
        local sl = sp.p[i][1]
        if sl > 0 and not nms[sl] then if i <= 4 then nLo = true else nHi = true end end
      end
      local off = 0x1E
      if nLo or nHi then
        nmA = 1 - nmA
        if nmA == 1 then
          if nLo and nHi then nmH = 1 - nmH; off = (nmH == 1) and 0x10 or 0x1D
          else off = nLo and 0x1D or 0x10 end
        end
      end
      M.push(0, 1, isRace and 0x11 or 0x14, off + (hb == 1 and 0x40 or 0))
    end
    if event == EEX then nP = { page = retPage, opts = { tab = 0 } }
    elseif event == ENX then if sp.pCnt > 1 and sel < sp.pCnt then sel = sel + 1 end
    elseif event == EPR then if sp.pCnt > 1 and sel > 1 then sel = sel - 1 end
    elseif event == EEN and sp.pCnt > 0 then
      local pi = sp.p[sel]; local sl = pi and pi[1] or 0
      nP = { page = "m_sig", opts = { isRace = isRace, idx = sel, slot = sl, ch = pi and pi[2] or "--", nm = sl > 0 and nmTbl()[sl] or nil, retPage = "m_spec", menuPage = retPage } }
    end
    if nP then local r = nP; nP = nil; return r end
    drawUI(now)
    return 0
  end,
}
