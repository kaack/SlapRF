-- Flat Monochrome Boot Page: Splash, Fast Re-Entry, Discovering, Paired Profile & Step 3 Events + Event Details
local M = ...
local S, lcd = M.S, lcd
local SML, FRC = SMLSIZE, FORCE or 0
local mf, mn, mx, bt, ssub = math.floor, math.min, math.max, bit32.btest, string.sub
local W_PG = { page = "mb_wifi", opts = { startup = true } }

-- V: 1=bT, 2=spl, 3=st, 4=lP, 5=fI, 6=seen, 7=act, 8=tot, 9=sc, 10=rr, 11=det, 12=detS, 13=re, 14=pL, 15=nP, 16=bN
-- ev: [1]=idx1, [2]=active, [3]=paused, [4]=done, [5]=isPrac, [6]=otherAct, [7]=metric, [8]=pilots, [9]=name
-- re: [1]=tgt, [2]=phase, [3]=t0, [4]=ready, [5]=err, [6]=can, [7]=roamKicked
local V, evC, bA, bP = { 0, false, 2, 0, 1, false, false, 0, 0, 0, nil, nil, nil, nil, nil, 0 }, {}, {}, {}

local function ellip(s, m)
  if not s or s == "" then return "" end
  local w, cut, sb = 0, 0, string.byte
  for i = 1, #s do
    local c = (sb("32466552334645255555555555244544455555555455565555554556545454453554555554454655555555465554245", sb(s, i) - 31) or 53) - 48
    if w + c <= m - 6 then cut = i end
    w = w + c
    if w > m then
      if cut > 1 and sb(s, cut) == 32 then cut = cut - 1 end
      return ssub(s, 1, cut) .. "..."
    end
  end
  return s
end

local function btn(x, y, w, h, l, a, p)
  local n = V[16] + 1; V[16], bA[n], bP[n] = n, a, p; local f = V[5] == n
  if l then
    if f then lcd.drawFilledRectangle(x, y, w, h, FRC) else lcd.drawRectangle(x, y, w, h, SOLID) end
    lcd.drawText(x + mf(w / 2), y + mf((h - 6) / 2), l, SML + CENTER + (f and INVERS or 0))
  end
  return f
end

local function actE(a)
  local re, det = V[13], V[11]
  if a == 1 and re then V[15] = { launch = re[1], canDirect = S.isDirector or re[1] == "rd" or re[1] == "pd" }
  elseif a == 2 and re then re[5], re[6], V[5] = "PAUSED", true, 2
  elseif a == 3 and re then re[5], re[6], re[3], re[7], V[5], V[4] = nil, nil, getTime(), nil, 1, 0; if re[2] == 1 then M.push(0, 2, 2, 0) end
  elseif a == 4 or a == 7 then V[13], V[3], V[5], V[4] = nil, 3, 1, 0
  elseif a == 5 then V[15] = W_PG
  elseif a == 6 then V[15] = { page = "mb_kb", opts = { mode = "server_ip", init = S.bpSrvIp, retPage = "mb_boot", retOpts = { skipSplash = true, step = 2 } } }
  elseif a == 8 then V[15] = S.clLock and { page = "mb_kb", opts = { mode = "elrs_phrase", retPage = "mb_boot", retOpts = { skipSplash = true, step = 2 } } } or { page = "mb_claim", opts = { picking = true } }
  elseif a == 9 then
    local p = evC[0] and evC[0][5]
    M.send(0x4E, p and 0 or 1, 0, "Joined!"); V[15] = { launch = p and "pp" or "rp", canDirect = S.isDirector }
  elseif a == 10 then V[4] = 0; M.toast("Refreshing...", 80)
  elseif a == 11 then S.err, V[5] = nil, 1
  elseif a == 12 and det then
    M.send(det[5] and 0x33 or 0x31, det[1], 0x80, "Opening...")
    V[14] = { launch = det[5] and "pd" or "rd", canDirect = true }
  elseif type(a) == "number" and a >= 100 then
    local i = a - 100; if evC[i] then V[11], V[12], V[5], V[4] = evC[i], i, 1, 0 end
  end
end

local function poll(t)
  if crossfireTelemetryPop then
    for _ = 1, 12 do
      local c, d = crossfireTelemetryPop(); if not c then break end
      if c == 0x2D and d and #d >= 4 and d[3] == 0x53 then
        if d[4] == 0x1C and #d >= 54 and bt(d[5], 0x80) then
          local f = d[5]; M.mark(); V[6] = true
          S.isDirector, S.uidBound, V[7], S.mySlot, S.authOn, S.clLock = bt(f, 1), bt(f, 4), bt(f, 16), d[6], bt(f, 32), bt(f, 96); M.ack(d[9])
          if S.uidBound then S.elrsSynced = true; local n = M.ascii(d, 11, 8); if n ~= "" then S.myName = n end end
          if d[10] ~= V[8] then V[8], evC = d[10], {} end
          if d[19] > 0 then
            local r, det = d[20], V[11]
            local e = { d[19], bt(r, 2), bt(r, 4), bt(r, 8), bt(r, 32), bt(r, 64), d[21] + d[22] * 256, d[23], M.ascii(d, 24, 32) }
            evC[d[8]] = e; if det and det[5] == e[5] and det[1] == d[19] then V[11] = e end
          end
        else M.commonPkt(d[4], d); if d[4] == 0x20 and d[6] == 3 then S.uidBound, S.mySlot, S.myName, V[15] = false, 0, "", { page = "mb_claim" } end end
      end
    end
  end
  if M.stepTx(t) then return end
  if V[14] and not S.tx then V[15], V[14] = V[14], nil; return end
  if (t - V[4]) < 35 then return end
  V[4] = t
  local pg, o, re, st, tot, sc = 0x1C, 0x80, V[13], V[3], V[8], V[9]
  if re then
    if re[4] or re[6] then return end
    if re[2] == 1 then pg, o = 0x10, 0 end
  elseif not S.hasConn then V[10] = 1 - V[10]; if V[10] == 1 then pg, o = 0x10, 0 end
  elseif st == 3 and V[11] and V[12] then o = 0x80 + mn(31, V[12])
  elseif st == 3 and tot > 1 then
    o = nil; for i = sc, mn(tot - 1, sc + 4) do if not evC[i] then o = 0x80 + mn(31, i); break end end
    if not o then V[10] = (V[10] + 1) % mn(5, mx(1, tot - sc)); o = 0x80 + mn(31, sc + V[10]) end
  end
  M.push(0, 1, pg, o)
end

local function reUI(t, w)
  local re = V[13]; local p, e = re[2], t - re[3]
  if not re[4] and not re[6] then
    if p == 1 then
      if S.lastBp > 0 and S.bpWs == 1 then p, re[2], re[3], re[5], V[4] = 2, 2, t, nil, 0
      elseif not re[5] then
        if S.lastBp > 0 and S.bpWs == 2 then re[5] = "Wi-Fi not linked"
        elseif e >= (S.lastBp > 0 and 1000 or 600) then re[5] = S.lastBp > 0 and "Wi-Fi not linked" or "Backpack timeout"
        elseif S.lastBp > 0 and not re[7] and (S.bpSsid == "" or S.bpWs == 3 or e >= 350) then re[7] = 1; M.push(0, 2, 2, 0) end
      end
    end
    if p == 2 then
      if S.hasConn and V[6] then p, re[2], re[3], re[5], e = 3, 3, t, nil, 0
      elseif not re[5] and e >= 600 then re[5] = "Server not found" end
    end
    if p == 3 then
      if not S.elrsSynced then V[15] = { page = "mb_claim" }; return
      elseif S.uidBound and S.mySlot > 0 then p, re[2], re[3], re[5], e = 4, 4, t, nil, 0
      elseif not re[5] then re[5] = "Radio not paired" end
    end
    if p == 4 then
      local d = re[1] == "rd" or re[1] == "pd"
      if (d and S.isDirector and (V[8] > 0 or V[7])) or ((not d) and V[7]) then re[4], re[5], V[5] = true, nil, 1
      elseif not re[5] then
        if d and not S.isDirector then re[5] = "ROLE"
        elseif e >= 180 then re[5] = "NONE" end
      end
    end
  end
  M.hdr(t, re[4] and "RESUME" or (re[5] and "RESUME PAUSED" or "RESUMING"), string.upper(re[1]))
  local dt, nc, rl = ssub("...", 1, mf(t / 25) % 3 + 1), mf((w - 56) / 5), { "Wi-Fi", "Server", "Profile", "Event" }
  for i = 1, 4 do
    local y = 11 + (i - 1) * 9; lcd.drawText(3, y, rl[i], SML)
    if re[4] or p > i then
      if i == 3 and S.myName ~= "" then lcd.drawText(w - 10, y, M.clip(S.myName, nc), SML + RIGHT) end
      lcd.drawLine(w - 8, y + 3, w - 7, y + 4, SOLID, FRC); lcd.drawLine(w - 6, y + 3, w - 4, y + 1, SOLID, FRC)
    else lcd.drawText(w - 3, y, p == i and ((not re[5] and dt) or (re[6] and "--") or (i == 4 and re[5] or "ERR")) or "--", SML + RIGHT) end
  end
  if not re[4] and not re[5] then return nil, nil, "CANCEL", 2 end
  if re[4] then return "RESUME", 1, "EVENTS", 4 end
  return (p == 3 and "PROFILE") or (p == 4 and "EVENTS") or "WI-FI", (p == 3 and 8) or (p == 4 and 4) or 5, "RETRY", 3
end

local function dirUI(t, w, cx, ld)
  local det, tot = V[11], V[8]
  if det then
    local n, p = det[9] ~= "" and det[9] or "Event", det[5]
    M.hdr(t, p and "PRACTICE" or "RACE", det[4] and "DONE" or (det[2] and "ACTIVE" or (det[3] and "PAUSED" or "IDLE")))
    lcd.drawRectangle(2, 13, w - 4, 34, SOLID)
    lcd.drawText(cx, 20, ellip(n, w - 10), SML + CENTER)
    lcd.drawText(cx, 32, string.format("%d pilots | %d %s", det[8], det[7], p and "laps" or "heats"), SML + CENTER)
    return p and "OPEN PRACTICE" or "OPEN RACE", 12
  end
  local sc = mx(0, mn(mx(0, tot - 5), V[9])); V[9] = sc
  M.hdr(t, "SELECT EVENT", "3/3")
  if not V[6] or tot == 0 then lcd.drawText(cx, 30, not V[6] and ld or "No events yet", SML + CENTER)
  else
    local rw = tot > 5 and (w - 4) or w
    for i = 1, mn(5, tot - sc) do
      local k = sc + i - 1; local r, y = evC[k], 12 + (i - 1) * 10
      local f = btn(0, y, rw, 9, nil, 100 + k, i)
      if f then lcd.drawFilledRectangle(0, y, rw, 9, FRC) end
      lcd.drawText(2, y + 1, r and ellip((r[5] and "P:" or "R:") .. r[9], rw - ((r[2] or r[3]) and 11 or 4)) or ld, SML + (f and INVERS or 0))
      local c = f and (ERASE or 0) or FRC
      if r and r[2] then for j = 0, 3 do lcd.drawLine(rw - 7 + j, y + 1 + j, rw - 7 + j, y + 7 - j, SOLID, c) end
      elseif r and r[3] then lcd.drawFilledRectangle(rw - 7, y + 1, 2, 7, c); lcd.drawFilledRectangle(rw - 4, y + 1, 2, 7, c) end
    end
    M.scroll(12, 50, sc, 5, tot)
  end
end

local function ui(t)
  V[16] = 0; lcd.clear()
  local w = LCD_W; local cx, hw, mc = mf(w / 2), mf((w - 2) / 2), mf((w - 24) / 5)
  if not V[2] then lcd.drawText(cx, 16, "SLAPRF", MIDSIZE + CENTER); lcd.drawText(cx, 34, "LINK v0.1.0", SML + CENTER); return end
  local ov, sf, l1, a1, l2, a2 = (S.err ~= nil), V[5]; if ov then V[5] = 0 end
  local ld = M.hdr(t, true)
  if V[13] then l1, a1, l2, a2 = reUI(t, w)
  elseif not S.hasConn then
    M.hdr(t, "DISCOVERING")
    lcd.drawText(2, 16, "Searching SlapRF...", SML)
    lcd.drawText(2, 28, ellip("Wi-Fi: " .. (S.bpSsid ~= "" and S.bpSsid or S.bpIp), w - 4), SML)
    l1, a1, l2, a2 = "WI-FI", 5, "SET IP", 6
  elseif V[3] == 2 then
    if (not S.uidBound) or S.mySlot == 0 then V[15] = { page = "mb_claim" }; return end
    M.hdr(t, "PILOT PROFILE", "2/3"); lcd.drawRectangle(2, 13, w - 4, 34, SOLID)
    lcd.drawText(cx, 20, M.clip(S.myName ~= "" and S.myName or "Pilot", mc), BOLD + CENTER)
    lcd.drawText(cx, 32, "ELRS radio paired", SML + CENTER)
    l1, a1, l2, a2 = "CONTINUE", 7, "NOT ME", 8
  elseif S.isDirector then l1, a1, l2, a2 = dirUI(t, w, cx, ld)
  else
    local e = evC[0]; local h = V[7] and e ~= nil; local p = h and e[5]
    M.hdr(t, not h and "JOIN EVENT" or (p and "JOIN PRACTICE" or "JOIN RACE"), "3/3")
    lcd.drawRectangle(2, 13, w - 4, 34, SOLID)
    lcd.drawText(cx, 20, not V[6] and ld or (h and ellip(e[9], w - 10) or "No Active Event"), SML + CENTER)
    lcd.drawText(cx, 32, not V[6] and "" or (not h and "Waiting for Director" or string.format("%d pilots | %d %s", e[8], e[7], p and "laps" or "heats")), SML + CENTER)
    l1, a1 = h and (p and "JOIN PRACTICE" or "JOIN RACE") or "REFRESH", h and 9 or 10
  end
  if l2 then if l1 then btn(0, 52, hw, 12, l1, a1) end; btn(hw + 2, 52, w - hw - 2, 12, l2, a2)
  elseif l1 then btn(2, 52, w - 4, 12, l1, a1) end
  if ov then V[5] = sf end
  if S.err then
    V[16], V[5] = 0, 1; M.frame(4, 11, w - 10, 49, S.err.title); local m, s = S.err.msg or "", 0
    if #m > mc then for i = mc + 1, 1, -1 do if ssub(m, i, i) == " " then s = i; break end end end
    lcd.drawText(8, 22, #m <= mc and m or ssub(m, 1, s > 0 and (s - 1) or mc), SML)
    if #m > mc then lcd.drawText(8, 32, M.clip(ssub(m, (s > 0 and s or mc) + 1), mc), SML) end
    btn(8, 46, w - 18, 10, "DISMISS", 11)
  end
end

return {
  init = function(o)
    if S.mList == nil then
      local f = io and io.open("/LOGS/slaprf_menu.txt", "r")
      S.mList = f and ssub(io.read(f, 1) or "", 1, 1) == "l" or false
      if f then io.close(f) end
    end
    local t = getTime(); V[1], V[2], V[3], V[4], V[5], V[9], V[10], V[11], V[12], V[13], V[14], V[15], evC = t, false, 2, 0, 1, 0, 0, nil, nil, nil, nil, nil, {}
    if o and o.savedTarget then
      V[2], S.hasConn, V[6], S.lastBp, S.bpWs, V[13] = true, false, false, 0, 0, { o.savedTarget, 1, t }
    elseif o and o.skipSplash then V[2], V[3] = true, o.step or 3
    elseif o and o.splashDone then V[2], S.hasConn, V[15] = true, false, W_PG
    else S.hasConn = false end
  end,
  run = function(e)
    if e == nil then return 2 end
    local t = getTime(); poll(t)
    if not V[2] and (t - V[1]) >= 90 then V[2], V[15] = true, W_PG end
    if e ~= 0 then
      if not V[2] then V[2] = true; if not V[13] then V[15] = W_PG end
      elseif S.err then if e == EVT_VIRTUAL_EXIT or e == EVT_VIRTUAL_ENTER then S.err, V[5] = nil, 1 end
      elseif e == EVT_VIRTUAL_EXIT then
        if V[13] then V[15] = W_PG
        elseif not S.hasConn then return 1
        elseif V[3] == 3 and V[11] then V[11], V[12], V[5], V[4] = nil, nil, 1, 0
        elseif V[3] == 3 then V[3], V[5], V[4] = 2, 1, 0
        else V[15] = W_PG end
      elseif V[16] > 0 then
        local fI = V[5]; local p = bP[fI]
        if e == EVT_VIRTUAL_NEXT then
          if p == 5 and V[9] + 5 < V[8] then V[9], V[4] = V[9] + 1, 0 elseif fI < V[16] then V[5] = fI + 1 end
        elseif e == EVT_VIRTUAL_PREV then
          if p == 1 and V[9] > 0 then V[9], V[4] = V[9] - 1, 0 elseif fI > 1 then V[5] = fI - 1 end
        elseif e == EVT_VIRTUAL_ENTER then local a = bA[fI > 0 and fI or 1]; if a then actE(a) end end
      end
    end
    if V[15] then local r = V[15]; V[15] = nil; return r end
    ui(t)
    if V[16] > 0 and (V[5] < 1 or V[5] > V[16]) then V[5] = 1 end
    if V[15] then local r = V[15]; V[15] = nil; return r end
    return 0
  end,
}
