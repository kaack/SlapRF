-- Monochrome Core Runtime & Flat 1-Page-at-a-Time Router (loaded stripped from m_core.luac)
local lcd, gT, pT, gc = lcd, getTime, playTone, collectgarbage
local B = { "R", "F", "E", "A", "I", "B" }
local mf, mn, mx = math.floor, math.min, math.max
local sb, sf, sg, sm, si, sy, sc = string.sub, string.format, string.gsub, string.match, string.find, string.byte, string.char
local ba, bt, rs = bit32.band, bit32.btest, bit32.rshift
local FR, ER, SM, IV, CT, RG, SL, DT = FORCE or 0, ERASE or 0, SMLSIZE, INVERS, CENTER, RIGHT, SOLID, DOTTED
local NX, PR, EN, EX, LG = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT, EVT_VIRTUAL_ENTER_LONG
local PM, SW = { pp = "mp_run", rp = "mr_run", pd = "mpd_run", rd = "mrd_menu" }, { rd = "rp", pd = "pp", rp = "rd", pp = "pd" }
local U, S, M, LP = {}, {}, { BANDS = B }, "/LOGS/slaprf_last.txt"
local F5 = (getFieldInfo and (getFieldInfo("ch5") or U).id) or "ch5"

function M.clip(s, n) return not s and "" or (#s <= n and s or sb(s, 1, n)) end
function M.fmtCs(c) return (not c or c <= 0) and "--" or sf("%.2fs", c / 100) end
function M.hex6(d, i) return sf("%02X:%02X:%02X:%02X:%02X:%02X", d[i], d[i+1], d[i+2], d[i+3], d[i+4], d[i+5]) end
function M.ascii(d, i, n, e)
  local s = ""
  for k = i, i + n - 1 do local b = d[k]; if not b or b == 0 then break end; if b >= 32 and b <= 126 then s = s .. sc(b) end end
  s = sg(s, "%s+$", ""); return (s ~= "" and s ~= "---") and s or e or ""
end
function M.decCh(b, e)
  local k, c = ba(rs(b, 4), 7), ba(b, 15)
  return (B[k] and c > 0) and (B[k] .. c) or e or "--", bt(b, 0x80)
end
function M.armed(s, r)
  local v = getValue
  local c = (getFieldInfo or (tonumber(v("sim_unlock")) or 0) <= 150) and (tonumber(v(F5)) or 0) > 150
  return not not (r and (s or c) or (c and U[14] ~= 1) or (s and not U[14]))
end
function M.online(t) return S.lastSrv > 0 and (t - S.lastSrv) < 420 end
function M.offline(t) return not not (S.hasConn and (t - S.lastSrv) >= 420) end
function M.mark() S.hasConn, S.offTry, S.lastSrv = true, nil, gT() end
function M.toast(m, d) S.toast, S.toastEnd = m ~= "" and m, gT() + (d or 140) end
function M.showErr(t, m)
  if t == true then S.lockMd = 1 else S.err = { title = M.clip(t or "ERROR", 19), msg = m or "Request failed" } end
  pT(360, 130, 0)
end
function M.push(q, c, a, b, x)
  local f, t, y, z, l = crossfireTelemetryPush, gT(), a or 0, b or 0, q == 0 and c == 1
  if l and y > 16 and M.offline(t) then U[17] = not U[17]; if U[17] then y, z = 16, 0 end end
  if not f or (l and U[10] == t and U[11] == y and U[12] == z) then return false end
  local p = { 0xCE, 0xEA, 0x53, 0x12, q, c, y, z }
  if x then for i = 1, mn(#x, 48) do p[8 + i] = sy(x, i) end end
  if f(0x2D, p) == false then return false end
  if l then U[10], U[11], U[12] = t, y, z end
  return true
end
function M.ack(a)
  if a and a > 0 then
    if S.tx then if S.tx[1] == a then S.tx = nil end
    elseif S.nextSeq == a then S.nextSeq = a % 250 + 1 end
  end
end
function M.send(c, a, b, l, x, k, p)
  local t = gT()
  if not M.online(t) then if S.hasConn then M.showErr("NOT CONNECTED", "Waiting for server") end; return false end
  if k and M.armed(false) and not p then M.showErr(true); return false end
  local q = S.nextSeq; S.nextSeq = q % 250 + 1
  S.tx = { q, a or 0, b or 0, x, l, 5, 30, t + (M.push(q, c, a, b, x) and 32 or 2), c }
  if l then M.toast(l, 130) end
  pT(1220, 40, 0)
  return true
end
function M.stepTx(t)
  local r = S.tx
  if r and t >= r[8] then
    if r[6] > 0 and M.online(t) then
      if M.push(r[1], r[9], r[2], r[3], r[4]) then r[6], r[8] = r[6] - 1, t + 32
      elseif r[7] > 0 then r[7], r[8] = r[7] - 1, t + 2 else S.tx = nil end
    else S.tx = nil; if M.online(t) then M.showErr("CMD TIMEOUT", "No ACK: " .. M.clip(r[5] or "cmd", 14)) end end
  end
  return S.tx ~= nil
end
function M.commonPkt(g, d, f)
  if g == 0x10 and #d >= 10 then
    S.lastBp, S.bpWs, S.bpIp = gT(), d[5], sf("%d.%d.%d.%d", d[7], d[8], d[9], d[10])
    if #d >= 16 then
      S.elrsSynced = bt(d[11], 0x80) or ((S.elrsSyncedLocal or S.uidBound) and S.elrsSynced)
      if S.bpTx and S.bpTx.seq == d[12] then S.bpTx = nil end
      S.bpSsid = M.ascii(d, 15, mn(18, #d - 14))
    end
    if #d >= 38 then S.bpSrvIp = d[33] > 0 and sf("%d.%d.%d.%d", d[33], d[34], d[35], d[36]) or "" end
    if #d >= 49 and d[49] == 165 then S.bpId = sf("%02x%02x", d[47], d[48]) end
  elseif g == 0x1E and #d >= 24 then
    M.mark(); M.ack(d[9]); if d[5] == 0 or d[5] ~= U[13] then U[13] = d[5]; M.showErr(M.ascii(d, 10, 12, "ERROR"), M.ascii(d, 22, 35, "Rejected")) end
  elseif g == 0x20 and #d >= 20 then
    M.mark(); local n, k = d[5], d[6]; M.ack(d[8]); if n ~= 0 then M.push(0, 0x52, n, 0) end
    if n == 0 or n ~= S.notSeq then
      S.notSeq = n
      if k == 1 then if playHaptic then playHaptic(160, 40, 0) end; pT(1600, 160, 0); M.toast(M.ascii(d, 21, 36, "Buzzed"), 220)
      elseif k == 2 then M.showErr(M.ascii(d, 9, 12, "Notification"), M.ascii(d, 21, 36, "Alert"))
      elseif k == 3 then M.toast("Signed out", 180); if f then f() end end
    end
  else return false end
  return true
end
function M.hdr(t, l, r)
  if l == true then return (r or "Loading") .. sb("...", 1, mf((t or 0) / 25) % 3 + 1) end
  local w, h = LCD_W, S.toast and t and t < S.toastEnd; lcd.drawFilledRectangle(0, 0, w, 10, FR)
  if h then l, r = M.clip(S.toast, mf((w - 4) / 5)), nil end
  if l then lcd.drawText(2, 2, l, SM + IV) end
  if r then lcd.drawText(w - 2, 2, r, SM + IV + RG) end
  return not not h
end
function M.scroll(y, h, s, v, n)
  if n > v then
    local x, k, d = LCD_W - 2, mx(4, mf(h * v / n)), mx(1, n - v)
    lcd.drawLine(x, y, x, y + h - 1, DT, FR); lcd.drawFilledRectangle(x - 1, y + mf((h - k) * mn(s, d) / d), 2, k, FR)
  end
end
function M.chev(x, y, d, v)
  local f, s = v and ER or FR, x + 2 * (d or 1)
  lcd.drawLine(x, y - 2, s, y, SL, f); lcd.drawLine(s, y, x, y + 2, SL, f)
end
function M.dotBox(x, y, w, h, t, e)
  if not t or e then
    lcd.drawFilledRectangle(x, y, w, h, FR)
    for i = x, x + w - 1, 2 do lcd.drawPoint(i, y, ER); lcd.drawPoint(i, y + h - 1, ER) end
    for i = y, y + h - 1, 2 do lcd.drawPoint(x, i, ER); lcd.drawPoint(x + w - 1, i, ER) end
  else lcd.drawRectangle(x, y, w, h, SL) end
  if t then lcd.drawText(x + mf(w / 2), y + 2, t, SM + CT + (e and IV or 0)) end
end
function M.frame(x, y, w, h, t)
  lcd.drawFilledRectangle(x, y, w, h, ER); lcd.drawRectangle(x, y, w, h, SL)
  lcd.drawFilledRectangle(x + w, y + 2, 2, h, FR); lcd.drawFilledRectangle(x + 2, y + h, w, 2, FR)
  lcd.drawFilledRectangle(x + 1, y + 1, w - 2, 9, FR); lcd.drawText(x + 3, y + 2, t, SM + IV)
end
function M.drawModal(m, t, w, r)
  if type(m) == "table" then
    local l, it = m.sel, m.items; M.frame(6, 11, LCD_W - 14, 49, m.title)
    local s = mx(0, mn(l - 1, mx(m.scroll or 0, l - 4))); m.scroll = s
    for i = 1, mn(4, #it) do
      local k, y = s + i, 12 + i * 9
      if k == l then M.chev(9, y + 4) end
      lcd.drawText(13, y + 1, it[k].lbl, SM)
    end
  elseif m then
    local k, p = not t, S.offTry
    lcd.drawFilledRectangle(0, 52, LCD_W, 12, ER)
    M.frame(4, 11, LCD_W - 10, 49, k and "CONTROLS LOCKED" or (p and M.hdr(t, true, "RETRYING") or "CONNECTION LOST"))
    lcd.drawText(8, 23, k and "In flight / armed." or "No server heartbeat", SM)
    lcd.drawText(8, 32, k and "Unlock to override" or (p and "Searching server..." or "Wi-Fi or retry"), SM)
    M.softkeys(m, k and "CLOSE" or "WI-FI", w or 1, k and "UNLOCK" or (p and "CANCEL" or "RETRY"), r or 2, nil, 1)
  end
end
function M.keyModal(m, e, f)
  local s = m.sel
  if e == EX then return nil
  elseif e == NX and s < #m.items then m.sel = s + 1
  elseif e == PR and s > 1 then m.sel = s - 1
  elseif e == EN then local o = m.items[s]; if o and (o.fn or f) then (o.fn or f)(m, o) end; return nil end
  return m
end
function M.softkeys(m, a, d, b, e, c, f)
  local x, y, h = 0, 52, 12
  if b == 1 or f == 1 then x, y, h, b = 8, 46, 10, b ~= 1 and b or nil end
  local l, g, n, t, z, R = { a, b, c }, { d, e, f }, c and 3 or (b and 2 or 1), 0, type(m) == "number", LCD_W - (x > 0 and 10 or 0)
  local W = R - x - (n - 1) * 2
  for i = 1, n do if sb(l[i], 1, 1) == "~" then l[i], g[i + 3] = sb(l[i], 2), 1 end; t = t + #l[i] + 2 end
  for i = 1, n do
    local k, s, u = g[i], l[i], g[i + 3]
    local w, v = i == n and (R - x) or ((c and #c == 1 and #a == 1) and (i == 2 and (R - x - 21) or 19) or mf(W * (#s + 2) / t)), k and (z and m == k or (not z and m(k)))
    if v then lcd.drawFilledRectangle(x, y, w, h, FR) elseif u then M.dotBox(x, y, w, h) else lcd.drawRectangle(x, y, w, h, k and SL or DT) end
    lcd.drawText(x + mf((w + 1) / 2), y + h / 2 - 3, s, SM + CT + ((v or u) and IV or 0)); x = x + w + 2
  end
end

local function st(e)
  local t, P, G = gT(), U[6]
  if e == LG then U[15] = t; if killEvents then killEvents(e) end
  elseif e == NX or e == PR then U[15] = nil; pT(1320, 30, 0, PLAY_NOW or 0, -24)
  elseif e == EX then U[15] = nil
  elseif e == EN and U[15] and (t - U[15]) < 150 then U[15], e = nil, 0 end
  local u = S.bpWs ~= 2 and M.offline(t) and not si("mb_boot mb_wifi mb_ap mb_kb mb_claim mp_run mp_tabs mr_run mpd_run mrd_menu mrd_run", P, 1, true)
  if not u and U[16] then U[16], S.offTry = nil, nil; M.toast("Reconnected", 130); pT(1360, 55, 0) end
  local md = u and (U[16] or 1) or S.lockMd
  if md then
    if u and not U[16] then U[16] = 1; pT(300, 160, 0) end
    if e == EX then if u then return 1 end; S.lockMd = nil
    elseif e == NX or e == PR then md = e == NX and 2 or 1; if u then U[16] = md else S.lockMd = md end
    elseif e == EN then
      if u then if md == 1 then G = "mb_wifi" else S.offTry = not S.offTry end
      else S.lockMd = nil; if md == 2 then U[14] = M.armed(false, true) and 1 or 2; M.toast("Controls Unlocked", 130); pT(1560, 70, 0) end end
    end
    e = 0
  end
  local r = G or U[4].run(e)
  if S.bpWs == 2 and P ~= "mb_ap" and P ~= "mb_wifi" then r = "mb_ap" end
  local w, k = (r == "SWITCH_TO_PILOT" or r == "SWITCH_TO_DIR") and SW[S.app], type(r)
  local g, p, o = w or (k == "table" and r.launch)
  if g then
    S.tx, S.toast, S.app, p, S.canDirect = nil, nil, g, PM[g], not not (w or g == "rd" or g == "pd" or r.canDirect)
  elseif k == "table" then p, o = r.page, r.opts
  elseif k == "string" then
    p, o = r > "Z" and r or "mb_boot", r > "Z" and { retPage = P } or { skipSplash = true, step = r == "BACK_TO_EVENTS" and 3 or 2 }
  end
  local v = g or (r == "BACK_TO_PROFILE" and "")
  if v and io and not M.armed() then local f = io.open(LP, "w"); if f then io.write(f, v); io.close(f) end end
  if p then
    if not S.mList and (p == "mrd_menu" or (not (o and o.tab and o.tab ~= 0) and si("mpd_run mr_run mp_run", p, 1, true))) then p = "m_car" end
    local q = sb(p, 1, 3)
    S.err, S.lockMd, S.offTry, U[16], U[4], U[3] = nil; U[7], U[8], U[2] = p, o, 19
    if P ~= "mb_kb" and p ~= "mrd_rssi" then S.tx, S.bpTx = nil elseif S.hasConn then S.lastSrv = t end
    if S.toast and t >= S.toastEnd then S.toast = nil end
    if q ~= "mb_" and not si("m_car m_spec m_sig", p, 1, true) then
      if q ~= "mrd" then S.rd = nil end
      if q ~= "mpd" and p ~= "mrd_rssi" then S.pd = nil end
      if q ~= "mr_" then S.rp = nil end
      if q ~= "mp_" then S.pp = nil end
    end
    local d, b, x, y = S.rd, S.pd, S.rp, S.pp
    if d then
      d.rCache, d.qCache, d.trkTimers, d.stats, d.statCnt = nil
      if p == "mrd_rssi" then local i = d.reviewHeatIdx or -1; d.hCache = d.hCache and { [i] = d.hCache[i] }
      else
        if p ~= "mrd_rev" and p ~= "mrd_sch" then d.hCache, d.reviewSummary = nil end
        if d.rssi then d.rssiConf, d.rssi = d.rssi.confirmed, nil end
      end
    end
    if b then b.rCache, b.lCache, b.trkTimers = nil end
    if x and p ~= "mr_qst" then x.stats, x.statCnt, x.q, x.sch = nil end
    if y and p ~= "mp_tabs" then y.myLaps, y.myLapCnt = nil end
    pcall(gc); return 0
  end
  local a = M.armed((S.pp and S.pp.simFly) or (S.rp and S.rp.simFly), true)
  if U[14] and not a and (U[14] == 1 or ((S.pp and S.pp.lastVtx) or (S.rp and S.rp.lastAlert) or -1) >= 0) then U[14] = nil end
  if u then M.drawModal(U[16], t) elseif S.lockMd then if a then M.drawModal(S.lockMd) else S.lockMd = nil end end
  return r
end

return {
  init = function(o)
    o = o or {}
    local p, sd, pg = o.page or "mb_boot", o.splashDone, o.page
    S = { app = o.app or "boot", mySlot = 0, myName = "", elrsUid = "", elrsSynced = true, lastSrv = 0, lastBp = 0, bpWs = 0, bpIp = "0.0.0.0", bpSsid = "", bpId = "", nextSeq = 1 }
    M.S = S
    if pg then
      S.mList, S.hasConn, S.lastSrv, S.mySlot, S.canDirect = p ~= "m_car", true, gT(), o.mySlot or 0, o.canDirect
      if o.myName then S.myName, S.uidBound = o.myName, true end
    else
      local f = io and io.open(LP, "r")
      local v = f and sm(io.read(f, 16) or "", "^%s*([rp][dp])"); if f then io.close(f) end
      if v then o = { savedTarget = v } elseif sd then p, o = "mb_wifi", { startup = true } else o = nil end
    end
    U = { [2] = (sd or pg) and 20 or 19, [6] = p, [7] = p, [8] = o }
  end,
  run = function(e)
    if not e then return 2 end
    if U[5] then lcd.clear(); lcd.drawText(2, 20, sb(U[5], 1, 21), SM); lcd.drawText(2, 31, sb(U[5], 22, 42), SM); return e == EX and 1 or 0 end
    if U[4] then return st(e) end
    if e == EX then return 1 end
    pcall(gc)
    if U[2] < 20 then lcd.clear(); lcd.drawText(4, 28, "Loading...", SM); U[6], U[2] = U[7], 20
    elseif U[2] == 20 then
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/" .. U[6] .. ".lua", "bt")
      if fn then U[3], U[2] = fn, 21 else U[5] = "ERR " .. U[6] .. ": " .. tostring(err) end
    else local m = U[3](M); U[3], U[4], U[2] = nil, m, 22; if m.init then m.init(U[8] or {}) end; U[8] = nil end
    return 0
  end,
}
