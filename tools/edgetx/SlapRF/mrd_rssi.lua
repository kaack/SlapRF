-- Flat Monochrome Race & Practice Director RSSI Waveform Editor
local M = ...
local S, lcd = M.S, lcd
local SML, DOT, FRC, ERS = SMLSIZE or 0, DOTTED or 0x55, FORCE or 0, ERASE or 0
local mf, mn, mx = math.floor, math.min, math.max
local band, bor, bt, ls, rs = bit32.band, bit32.bor, bit32.btest, bit32.lshift, bit32.rshift
local V = {}

local function aB(a)
  local b = V[10]; local i = #b + 1; b[i] = a; return V[6] == i
end

local function sM()
  local d, r = V[15], V[16]; local ms = r[9]
  if r[1] ~= d.marshalSeat or #ms == 0 then d.selPeakOrd = -1; return 0, nil end
  local p = V[5]
  if p then
    local i, w = 1, 999
    for m = 1, #ms do local k = math.abs(ms[m][1] - p); if k < w then w, i = k, m end end
    d.selPeakOrd, V[5] = ms[i][4], nil
    return i, ms[i]
  end
  for m = 1, #ms do if ms[m][4] == d.selPeakOrd then return m, ms[m] end end
  d.selPeakOrd = ms[1][4]
  return 1, ms[1]
end

local function act(a, mX)
  local d, r = V[15], V[16]; local lo, hi, ms = r[8], r[8] + r[7], r[9]
  if a == -1 or a == 1 or a == 13 or a == 14 then
    local k = (a == -1 or a == 13) and -1 or 1
    local z = mx(lo, mn(hi, d.marshalZoom + k))
    if z ~= d.marshalZoom then
      d.marshalZoom, d.selPeakOrd, r[9], r[4], r[5], V[5], V[7] = z, -1, {}, z > lo, z < hi, k < 0 and 999 or 0, 0
    end
  elseif a == 11 then
    if r.confirmed then M.toast("Unlock heat to edit", 100)
    elseif r[1] ~= d.marshalSeat or not r[2] or (#ms == 0 and r[7] == 0) then M.showErr("NO CROSSINGS", "Use ADD CROSSING")
    else V[1] = 1; sM() end
  elseif a == 12 then
    if r.confirmed then M.toast("Unlock heat to edit", 100) else d.selPeakOrd, V[1], V[2], V[5] = -1, 3, mX, nil end
  elseif a == 15 then M.toast("Unlock heat to edit", 100)
  elseif a == 16 then S.err, V[6] = nil, 1
  elseif a == 17 then
    if V[11] then return { page = "mpd_laps", opts = { rev = true } }
    elseif d.rssiRetRun then d.rssiRetRun, d.reviewHeatIdx = false, nil; M.send(0x38, 0, 0, "", nil, false, true); return { page = "mrd_run" }
    else if d.reviewSummary then d.reviewSummary.focusSeat = d.marshalSeat end; return { page = "mrd_rev" } end
  end
end

local function sW(o, a, l)
  local d, x = V[15]
  if o >= 4 and o <= 5 then
    local W = LCD_W - 7; local p = mx(0, mn(408, mf(((V[2] - 3) * 408 + mf(W / 2)) / W)))
    local b = mn(52, 1 + mf(p / 8)); x = string.char(band(p, 255), rs(p, 8))
    if o == 4 then a = b else x = string.char(b) .. x end
  end
  M.send(0x1B, o * 16 + (V[11] and 8 or 0) + band(d.marshalZoom, 1) * 4 + ((d.marshalSeat - 1) % 4), a or 0, l, x, true); V[7] = 0
end

local function oM(md)
  local d, ms = V[15], V[16][9]; local i, s = sM()
  if not s then return end
  local k, L, o = md.sel, s[5], s[4]
  if k == 1 then V[1], V[3], V[2], V[4] = 2, o, s[1], L
  elseif k == 2 then
    local l = (s[2] and "Restored " or "Scratched ") .. L
    if V[11] then sW(6, o, l) else M.send(0x1A, d.marshalSeat, 0x80 + o, l, nil, true); V[7] = 0 end
  else
    sW(3, o, "Deleted " .. L)
    if #ms <= 1 then d.selPeakOrd, V[1], V[6] = -1, 0, 1
    else local n = ms[(i < #ms) and (i + 1) or (i - 1)]; d.selPeakOrd = n and n[4] or -1 end
  end
end

local function poll(t)
  local rd, r = V[15], V[16]
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local c, d = crossfireTelemetryPop(); if not c then break end
      if c == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local g = d[4]
        if g == 0x1B and #d >= 56 then
          M.mark(); V[14] = true; local f, W = d[5], LCD_W - 7
          r[1], r[2], r.confirmed = band(f, 3) + 1, bt(f, 8), bt(f, 64); M.ack(d[6])
          local b7, fn, u, ob, v = d[7], bt(f, 128), d[9] + d[10] * 256, d[17], d[11]
          local p, n = bt(b7, 128), bt(b7, 64)
          local q = rs(v, 6) + (bt(d[8], 128) and 4 or 0)
          local e = q > 0 and q or ((p and n) and 2 or ((p or n) and 1 or 0))
          r[3], r[4], r[5], r[6], r[7] = band(b7, 63), p, n, mx(1, band(v, 63)), e
          r[8] = q > 0 and (V[11] and (7 - e) or 0) or (p and mx(0, rd.marshalZoom - 1) or rd.marshalZoom)
          local o, ml, l = band(ob, 15), {}, mx(1, rs(ob, 4))
          for m = 0, 4 do
            local k = d[12 + m]; local b = band(k, 63)
            if b >= 1 and b <= 52 then
              local sc, h = bt(k, 64), bt(k, 128)
              local lb = sc and "X" or (h and "HS" or ("L" .. l))
              if not sc and not h then l = l + 1 end
              ml[#ml + 1] = { 3 + (fn and mf((((b - 1) * 8 + band(rs(u, m * 3), 7)) * W + 204) / 408) or mf((b - 1) * W / 51)), sc, h, o + m, lb }
            end
          end
          r[9] = ml; local bs = r[10]
          for j = 0, 12 do
            local b, i = 18 + j * 3, j * 4; local x, y, z = d[b], d[b + 1], d[b + 2]
            bs[i + 1], bs[i + 2], bs[i + 3], bs[i + 4] = band(x, 63), bor(rs(x, 6), ls(band(y, 15), 2)), bor(rs(y, 4), ls(band(z, 3), 4)), rs(z, 2)
          end
          if V[1] == 1 then
            if #ml > 0 then sM()
            elseif band(rs(f, 2), 1) == band(rd.marshalZoom, 1) then V[5] = nil; if e == 0 then V[1], V[6] = 0, 1 end end
          end
        else
          if g == 0x14 and (d[5] or 0) >= 0xFC then M.mark(); M.ack(d[6] or 0) end
          M.commonPkt(g, d); if g == 0x20 and (d[6] or 0) == 3 then V[9] = "BACK_TO_PROFILE" end
        end
      end
    end
  end
  if M.stepTx(t) or (t - V[7]) < 35 then return end
  V[7] = t
  local o = V[11] and (0xB8 + band(rd.marshalZoom, 7)) or (0x20 + ((rd.marshalSeat - 1) % 4) + band(rd.marshalZoom, 7) * 4)
  M.push(0, 1, 0x1B, band(mf(t / 100), 1) == 1 and bor(o, 0x40) or o)
end

local function dW(t)
  V[10] = {}; lcd.clear()
  local d, r, L = V[15], V[16], LCD_W
  local q = d.marshalSeat; local s = d.seats[q]
  local u = d.reviewSummary and d.reviewSummary.seats and d.reviewSummary.seats[q]
  local N = V[12]
  if N == "" then
    N = u and u.name or ""
    if N == "" or N == "---" then
      N = s and s.name or ""
      if N == "" or N == "---" then N = (d.reviewHeatIdx and d.hCache[d.reviewHeatIdx] and d.hCache[d.reviewHeatIdx].lbl) or (V[11] and "Pilot" or "H1") end
    end
  end
  local c, C = V[11] and V[13] or (s and s.ch or "--"), not V[11] and r.confirmed
  local R = C and "CONF" or ((c ~= "--" and (c .. " ") or "") .. r[6] .. "s")
  M.hdr(t, "RSSI " .. M.clip(N, mf((L - 25) / 5) - #R), R)
  if C and V[1] > 0 then V[1], d.selPeakOrd, V[5] = 0, -1, nil end
  local g, e, W, ms = V[1], r[7], L - 7, r[9]
  if g == 0 and V[14] and not C and aB(11) then lcd.drawRectangle(0, 10, L, 41, SOLID) end
  local ok = r[1] == q and r[2]; local hb = ok and e > 0
  local yB, yH = hb and 46 or 49, hb and 25 or 28
  local ty = yB - mf(r[3] * yH / 63); lcd.drawLine(3, ty, L - 4, ty, DOT, FRC)
  if ok then
    local bs = r[10]; local x, y = 3, yB - mf(bs[1] * yH / 63)
    for i = 1, 51 do
      local u2, v2 = 3 + mf(i * W / 51), yB - mf(bs[i + 1] * yH / 63)
      lcd.drawLine(x, y, u2, v2, SOLID, FRC); x, y = u2, v2
    end
  else lcd.drawText(mf(L / 2), 31, not V[14] and M.hdr(t, true) or ((N == "---" or N == "") and "EMPTY SEAT" or "WAITING FOR RSSI"), SML + CENTER) end
  local n, sX, sT = ok and #ms or 0, nil, nil
  for m = 1, n + 1 do
    local x, tg, sl
    if m <= n then
      local k = ms[m]; local o = k[4]
      x = (g == 2 and o == V[3]) and V[2] or k[1]
      local S0 = (g == 2 and o == V[3]) or (g == 1 and d.selPeakOrd == o)
      lcd.drawLine(x, 21, x, yB, S0 and SOLID or DOT, FRC)
      tg = k[2] and "X" or (k[3] and "H" or string.sub(k[5], 2))
      if S0 then sX, sT, x = x, tg, nil end
    elseif g == 3 then x, tg, sl = V[2], "+", true; lcd.drawLine(x, 21, x, yB, SOLID, FRC)
    else x, tg, sl = sX, sT, true end
    if x then
      local p = tg == "+" or string.sub(tg, 1, 1) == "1"
      local w = (#tg > 1 and 15 or 10) - (p and 1 or 0)
      local b = mx(1, mn(L - 1 - w, x - mf(w / 2)))
      lcd.drawFilledRectangle(b, 11, w, 10, sl and FRC or ERS)
      if not sl then lcd.drawRectangle(b, 11, w, 10, SOLID) end
      lcd.drawText(b + (p and 2 or 3), 13, tg, SML + (sl and INVERS or 0))
    end
  end
  if hb then
    local w0, p, q0 = L - 6, V[11] and 20 or 40, V[11] and 16 or 35
    local w = mx(10, mf(w0 * p / (p + e * q0)))
    lcd.drawLine(3, 49, L - 4, 49, DOT, FRC)
    lcd.drawFilledRectangle(3 + mf((w0 - w) * mx(0, mn(e, d.marshalZoom - r[8])) / e), 48, w, 2, FRC)
  end
  return C
end

return {
  init = function(o)
    local d = S.rd or {}; S.rd = d
    d.marshalSeat, d.marshalZoom, d.hCache = d.marshalSeat or 1, d.marshalZoom or 0, d.hCache or {}
    if d.selPeakOrd == nil then d.selPeakOrd = -1 end
    if not d.seats then d.seats = { {}, {}, {}, {} } end
    local r = d.rssi
    if not r or not r[10] then
      local b = {}; for i = 1, 52 do b[i] = 5 end
      r = { 1, false, 36, false, false, 20, 0, 0, {}, b, confirmed = (r and r.confirmed) or (d.rssiConf == true) }; d.rssi = r
    end
    local p = (o and o.isPrac) == true
    if p then d.marshalSeat, d.marshalZoom, d.selPeakOrd, r.confirmed = 1, 7, -1, false end
    V = { 0, 3 + mf(25 * (LCD_W - 7) / 51), -1, "", nil, 1, 0, nil, nil, {}, p, o and o.name or "", o and o.ch or "--", false, d, r }
  end,
  run = function(e)
    if e == nil then return 2 end
    local d, r, t, mX = V[15], V[16], getTime(), 3 + mf(25 * (LCD_W - 7) / 51)
    poll(t)
    local g, ms = V[1], r[9]
    if V[8] then V[8] = M.keyModal(V[8], e, oM)
    elseif S.err then if e == EVT_VIRTUAL_EXIT or e == EVT_VIRTUAL_ENTER then S.err, V[6] = nil, 1 end
    elseif g >= 2 then
      if e == EVT_VIRTUAL_EXIT then if g == 3 then V[1], V[5], V[6] = 0, nil, 1 else V[1] = 1 end
      elseif e == EVT_VIRTUAL_NEXT then V[2] = mn(LCD_W - 4, V[2] + 1)
      elseif e == EVT_VIRTUAL_PREV then V[2] = mx(3, V[2] - 1)
      elseif e == EVT_VIRTUAL_ENTER then
        if g == 3 then sW(4, 0, "Added Crossing"); V[5], V[1] = V[2], 1
        else
          for m = 1, #ms do if ms[m][4] == V[3] then ms[m][1] = V[2] end end
          sW(5, V[3], "Moved " .. (V[4] ~= "" and V[4] or "Crossing")); d.selPeakOrd, V[1] = V[3], 1
        end
      end
    elseif g == 1 then
      if e == EVT_VIRTUAL_EXIT then V[1], d.selPeakOrd, V[5], V[6] = 0, -1, nil, 1
      elseif e == EVT_VIRTUAL_NEXT or e == EVT_VIRTUAL_PREV then
        local k = e == EVT_VIRTUAL_NEXT and 1 or -1; local i = #ms > 0 and sM() or 0; local j = i + k
        if i > 0 and j >= 1 and j <= #ms then d.selPeakOrd = ms[j][4] else act(k) end
      elseif e == EVT_VIRTUAL_ENTER then
        if #ms > 0 then
          local _, s = sM()
          if s then V[8] = { title = "CROSSING " .. s[5], sel = 1, items = { { lbl = "Move" }, { lbl = s[2] and "Restore" or "Scratch" }, { lbl = "Delete" } } } end
        else act(12, mX) end
      end
    elseif e == EVT_VIRTUAL_EXIT then return act(17)
    elseif e == EVT_VIRTUAL_NEXT and V[6] < #V[10] then V[6] = V[6] + 1
    elseif e == EVT_VIRTUAL_PREV and V[6] > 1 then V[6] = V[6] - 1
    elseif e == EVT_VIRTUAL_ENTER then act(V[10][V[6] > 0 and V[6] or 1], mX) end
    if e ~= 0 and V[7] == 0 then poll(t) end
    if V[9] then local u = V[9]; V[9] = nil; return u end
    local ov, f = (S.err ~= nil or V[8] ~= nil), V[6]; if ov then V[6] = 0 end
    g = V[1]; local i, s = 0, nil
    if g == 1 then i, s = sM() else d.selPeakOrd = -1 end
    local C = dW(t); g = V[1]
    if g >= 1 then
      if not ov then
        local h = (g == 3 and "ADD: ROLL") or (g == 2 and ("MOVE " .. (V[4] ~= "" and V[4] or "X") .. ": ROLL"))
          or (s and (s[5] .. " (" .. i .. "/" .. #r[9] .. ")") or (V[5] and M.hdr(t, true) or "SCROLL: ROLL"))
        lcd.drawText(2, 55, h, SML)
        lcd.drawText(LCD_W - 2, 55, g >= 2 and "ENTER: Save" or (s and "ENTER: Modify" or "ENTER: Add"), SML + RIGHT)
      end
    elseif not V[14] then M.softkeys(aB, " ", nil)
    else
      local l, a = C and "LOCKED" or "ADD CROSSING", C and 15 or 12
      if r[4] or r[5] then M.softkeys(aB, r[4] and "<" or " ", r[4] and 13 or nil, l, a, r[5] and ">" or " ", r[5] and 14 or nil)
      else M.softkeys(aB, l, a) end
    end
    M.drawModal(V[8]); if ov then V[6] = f end
    if S.err then
      V[10] = {}; M.frame(4, 11, LCD_W - 10, 49, S.err.title); lcd.drawText(8, 23, M.clip(S.err.msg, 19), SML)
      M.softkeys(aB, "OK", 16, 1)
    end
    if V[1] == 0 and #V[10] > 0 and (V[6] < 1 or V[6] > #V[10]) then V[6] = 1 end
    return 0
  end,
}
