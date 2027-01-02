-- Flat Monochrome Boot Page: Splash, Fast Re-Entry, Discovering, Paired Profile & Step 3 Events + Event Details
local M = ...
local S, lcd = M.S, lcd
local mf, mn, mx, bt, ssub = math.floor, math.min, math.max, bit32.btest, string.sub

-- V: 1=bT, 2=spl, 3=st, 4=lP, 5=fI, 6=seen, 7=act, 8=tot, 9=sc, 10=rr, 11=det, 12=detS, 13=re, 14=pL, 15=nP, 16=bN, 17=evC, 18=bA, 19=W_PG, 20=C_PG
local V = { 0, false, 2, 0, 1, false, false, 0, 0, 0, nil, nil, nil, nil, nil, 0, {}, {}, { page = "mb_wifi", opts = { startup = true } }, { page = "mb_claim" } }

local function ellip(s, m)
  if not s or s == "" then return "" end
  local w, cut, sb = 0, 0, string.byte
  for i = 1, #s do
    local c = (sb("32466552334645255555555555244544455555555455565555554556545454453554555554454655555555465554245", sb(s, i) - 31) or 53) - 48
    if w + c <= m - 6 then cut = i end
    w = w + c
    if w > m then return ssub(s, 1, (cut > 1 and sb(s, cut) == 32) and (cut - 1) or cut) .. "..." end
  end
  return s
end

local function poll(t)
  if type(t) ~= "number" then
    if S.mList == nil then
      local f = io and io.open("/LOGS/slaprf_menu.txt", "r")
      S.mList = f and ssub(io.read(f, 1) or "", 1, 1) == "l" or false
      if f then io.close(f) end
    end
    local n = getTime(); V = { n, false, 2, 0, 1, V[6], V[7], V[8], 0, 0, [17] = {}, [18] = V[18], [19] = V[19], [20] = V[20] }
    if t and t.savedTarget then V[2], S.hasConn, V[6], S.lastBp, S.bpWs, V[13] = true, false, false, 0, 0, { t.savedTarget, 1, n }
    elseif t and t.skipSplash then V[2], V[3] = true, t.step or 3
    elseif t and t.splashDone then V[2], S.hasConn, V[15] = true, false, V[19]
    else S.hasConn = false end
    return
  end
  local evC = V[17]
  if crossfireTelemetryPop then
    for _ = 1, 12 do
      local c, d = crossfireTelemetryPop(); if not c then break end
      if c == 0x2D and d and #d >= 4 and d[3] == 0x53 then
        if d[4] == 0x1C and #d >= 54 and bt(d[5], 0x80) then
          local f, pP = d[5], S.tx and S.tx[9] == 0x40; M.mark(); V[6] = true
          S.isDirector, V[7], S.authOn, S.clLock = bt(f, 1), bt(f, 16), bt(f, 32), bt(f, 96); M.ack(d[9])
          if not pP or bt(f, 4) then S.uidBound, S.mySlot = bt(f, 4), d[6] end
          if bt(f, 4) then S.elrsSynced = true; local n = M.ascii(d, 11, 8); if n ~= "" and not pP then S.myName = n end end
          if d[10] ~= V[8] then V[8], evC = d[10], {}; V[17] = evC end
          if d[19] > 0 then
            local r, det = d[20], V[11]
            local e = { d[19], bt(r, 2), bt(r, 4), bt(r, 8), bt(r, 32), bt(r, 64), d[21] + d[22] * 256, d[23], M.ascii(d, 24, 32) }
            evC[d[8]] = e; if det and det[5] == e[5] and det[1] == d[19] then V[11] = e end
          end
        else
          local wC = S.tx and S.tx[9] == 0x40
          M.commonPkt(d[4], d)
          if d[4] == 0x1E and wC and V[3] == 3 then S.uidBound, V[3], V[5] = false, 2, 1
          elseif d[4] == 0x20 and d[6] == 3 then S.uidBound, S.mySlot, S.myName, V[15] = false, 0, "", V[20] end
        end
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
  local re, SM, FR = V[13], SMLSIZE, FORCE or 0; local p, e = re[2], t - re[3]
  if not re[4] and not re[6] then
    if p == 1 then
      if S.lastBp > 0 and S.bpWs == 1 then p, re[2], re[3], re[5], V[4] = 2, 2, t, nil, 0
      elseif not re[5] then
        if (S.lastBp > 0 and S.bpWs == 2) or e >= (S.lastBp > 0 and 1000 or 600) then re[5] = S.lastBp > 0 and "Wi-Fi not linked" or "Backpack timeout"
        elseif S.lastBp > 0 and not re[7] and (S.bpSsid == "" or S.bpWs == 3 or e >= 350) then re[7] = 1; M.push(0, 2, 2, 0) end
      end
    end
    if p == 2 then
      if S.hasConn and V[6] then p, re[2], re[3], re[5], e = 3, 3, t, nil, 0
      elseif not re[5] and e >= 600 then re[5] = "Server not found" end
    end
    if p == 3 then
      if not S.elrsSynced then V[15] = V[20]; return
      elseif S.uidBound and S.mySlot > 0 then p, re[2], re[3], re[5], e = 4, 4, t, nil, 0
      elseif not re[5] then re[5] = "Radio not paired" end
    end
    if p == 4 then
      local d = re[1] == "rd" or re[1] == "pd"
      if (d and S.isDirector and (V[8] > 0 or V[7])) or ((not d) and V[7]) then re[4], re[5], V[5] = true, nil, 1
      elseif not re[5] then re[5] = (d and not S.isDirector) and "ROLE" or (e >= 180 and "NONE" or nil) end
    end
  end
  M.hdr(t, re[4] and "RESUME" or (re[5] and "RESUME PAUSED" or "RESUMING"), string.upper(re[1]))
  local dt, nc, rl = ssub("...", 1, mf(t / 25) % 3 + 1), mf((w - 56) / 5), { "Wi-Fi", "Server", "Profile", "Event" }
  for i = 1, 4 do
    local y = 11 + (i - 1) * 9; lcd.drawText(3, y, rl[i], SM)
    if re[4] or p > i then
      if i == 3 and S.myName ~= "" then lcd.drawText(w - 10, y, M.clip(S.myName, nc), SM + RIGHT) end
      lcd.drawLine(w - 8, y + 3, w - 7, y + 4, SOLID, FR); lcd.drawLine(w - 6, y + 3, w - 4, y + 1, SOLID, FR)
    else lcd.drawText(w - 3, y, p == i and ((not re[5] and dt) or (re[6] and "--") or (i == 4 and re[5] or "ERR")) or "--", SM + RIGHT) end
  end
  if not re[4] and not re[5] then return "CANCEL", 2 end
  if re[4] then return "RESUME", 1, "EVENTS", 4 end
  return p == 3 and "PROFILE" or (p == 4 and "EVENTS" or "WI-FI"), p == 3 and 8 or (p == 4 and 4 or 5), "RETRY", 3
end

local function step3UI(t, w, cx, ld)
  local evC, det, tot, SM, FR = V[17], V[11], V[8], SMLSIZE, FORCE or 0
  if not S.isDirector or det then
    local e = det or evC[0]; local h = det ~= nil or (V[7] and e ~= nil); local p = h and e[5]
    if det then M.hdr(t, p and "PRACTICE" or "RACE", e[4] and "DONE" or (e[2] and "ACTIVE" or (e[3] and "PAUSED" or "IDLE")))
    else M.hdr(t, not h and "JOIN EVENT" or (p and "JOIN PRACTICE" or "JOIN RACE"), "3/3") end
    lcd.drawRectangle(2, 13, w - 4, 34, SOLID)
    lcd.drawText(cx, 20, (not det and not V[6]) and ld or (h and ellip(e[9] ~= "" and e[9] or "Event", w - 10) or "No Active Event"), SM + CENTER)
    lcd.drawText(cx, 32, (not det and not V[6]) and "" or (not h and "Waiting for Director" or string.format("%d pilots | %d %s", e[8], e[7], p and "laps" or "heats")), SM + CENTER)
    if det then return p and "OPEN PRACTICE" or "OPEN RACE", 12 end
    return h and (p and "JOIN PRACTICE" or "JOIN RACE") or "REFRESH", h and 9 or 10
  end
  local sc = mx(0, mn(mx(0, tot - 5), V[9])); V[9] = sc
  M.hdr(t, "SELECT EVENT", "3/3")
  if not V[6] or tot == 0 then lcd.drawText(cx, 30, not V[6] and ld or "No events yet", SM + CENTER)
  else
    local rw, bA = tot > 5 and (w - 4) or w, V[18]
    for i = 1, mn(5, tot - sc) do
      local k, n = sc + i - 1, V[16] + 1; local r, y, f = evC[k], 12 + (i - 1) * 10, V[5] == n
      V[16], bA[n] = n, 100 + k
      if f then lcd.drawFilledRectangle(0, y, rw, 9, FR) end
      lcd.drawText(2, y + 1, r and ellip((r[5] and "P:" or "R:") .. r[9], rw - ((r[2] or r[3]) and 11 or 4)) or ld, SM + (f and INVERS or 0))
      local c = f and (ERASE or 0) or FR
      if r and r[2] then for j = 0, 3 do lcd.drawLine(rw - 7 + j, y + 1 + j, rw - 7 + j, y + 7 - j, SOLID, c) end
      elseif r and r[3] then lcd.drawFilledRectangle(rw - 7, y + 1, 2, 7, c); lcd.drawFilledRectangle(rw - 4, y + 1, 2, 7, c) end
    end
    M.scroll(12, 50, sc, 5, tot)
  end
end

local function ui(t)
  V[16] = 0; lcd.clear()
  local w, SM, FR, bA = LCD_W, SMLSIZE, FORCE or 0, V[18]; local cx, hw, mc = mf(w / 2), mf((w - 2) / 2), mf((w - 24) / 5)
  if not V[2] then lcd.drawText(cx, 16, "SLAPRF", MIDSIZE + CENTER); lcd.drawText(cx, 34, "LINK v0.1.2", SM + CENTER); return end
  local ov, sf, l1, a1, l2, a2 = (S.err ~= nil), V[5]; if ov then V[5] = 0 end
  local ld = M.hdr(t, true)
  if V[13] then l1, a1, l2, a2 = reUI(t, w)
  elseif not S.hasConn then
    M.hdr(t, "DISCOVERING")
    lcd.drawText(2, 16, "Searching SlapRF...", SM)
    lcd.drawText(2, 28, M.clip("Wi-Fi: " .. (S.bpSsid ~= "" and S.bpSsid or S.bpIp), mc + 4), SM)
    l1, a1, l2, a2 = "WI-FI", 5, "SET IP", 6
  elseif V[3] == 2 then
    local sg = S[1]
    if not sg and ((not S.uidBound) or S.mySlot == 0) then V[15] = V[20]; return end
    local dn = (sg and S[2] and S[2] ~= "") and S[2] or S.myName
    M.hdr(t, "PILOT PROFILE", "2/3"); lcd.drawRectangle(2, 13, w - 4, 34, SOLID)
    lcd.drawText(cx, 20, M.clip(dn ~= "" and dn or "Pilot", mc), BOLD + CENTER)
    lcd.drawText(cx, 32, (sg and (not S.uidBound or sg ~= S.mySlot)) and "Selected profile" or "ELRS radio paired", SM + CENTER)
    l1, a1, l2, a2 = "SIGN IN", 7, "NOT ME", 8
  else l1, a1, l2, a2 = step3UI(t, w, cx, ld) end
  if l1 then
    for k = 1, l2 and 2 or 1 do
      local l, x, bw = k == 1 and l1 or l2, k == 1 and 0 or (hw + 2), l2 and (k == 1 and hw or (w - hw - 2)) or w
      V[16], bA[k] = k, k == 1 and a1 or a2; local f = V[5] == k
      if f then lcd.drawFilledRectangle(x, 52, bw, 12, FR) else lcd.drawRectangle(x, 52, bw, 12, SOLID) end
      lcd.drawText(x + mf(bw / 2), 55, l, SM + CENTER + (f and INVERS or 0))
    end
  end
  if ov then V[5] = sf end
  if S.err then
    V[16], V[5], bA[1] = 1, 1, 11; M.frame(4, 11, w - 10, 49, S.err.title); local m, s = S.err.msg or "", 0
    if #m > mc then for i = mc + 1, 1, -1 do if ssub(m, i, i) == " " then s = i; break end end end
    lcd.drawText(8, 22, #m <= mc and m or ssub(m, 1, s > 0 and (s - 1) or mc), SM)
    if #m > mc then lcd.drawText(8, 32, M.clip(ssub(m, (s > 0 and s or mc) + 1), mc), SM) end
    M.softkeys(1, "DISMISS", 1, 1)
  end
end

return {
  init = poll,
  run = function(e)
    if e == nil then return 2 end
    local t, W_PG, bA, evC = getTime(), V[19], V[18], V[17]; poll(t); evC = V[17]
    if not V[2] and (t - V[1]) >= 90 then V[2], V[15] = true, W_PG end
    if e ~= 0 then
      if not V[2] then V[2] = true; if not V[13] then V[15] = W_PG end
      elseif S.err then if e == EVT_VIRTUAL_EXIT or e == EVT_VIRTUAL_ENTER then S.err, V[5] = nil, 1 end
      elseif e == EVT_VIRTUAL_EXIT then
        if V[13] then V[15] = W_PG
        elseif not S.hasConn then return 1
        elseif V[3] == 3 and V[11] then V[11], V[12], V[5], V[4] = nil, nil, 1, 0
        elseif V[3] == 3 then V[3], V[5], V[4] = 2, 1, 0
        else S[1], S[2], V[15] = nil, nil, W_PG end
      elseif V[16] > 0 then
        local fI = V[5]; local a = bA[fI > 0 and fI or 1]; local isR = a and a >= 100
        if e == EVT_VIRTUAL_NEXT then
          if isR and fI == 5 and V[9] + 5 < V[8] then V[9], V[4] = V[9] + 1, 0 elseif fI < V[16] then V[5] = fI + 1 end
        elseif e == EVT_VIRTUAL_PREV then
          if isR and fI == 1 and V[9] > 0 then V[9], V[4] = V[9] - 1, 0 elseif fI > 1 then V[5] = fI - 1 end
        elseif e == EVT_VIRTUAL_ENTER then
          local re, det, rO = V[13], V[11], { skipSplash = true, step = 2 }
          if a == 1 and re then V[15] = { launch = re[1], canDirect = S.isDirector or re[1] == "rd" or re[1] == "pd" }
          elseif a == 2 and re then re[5], re[6], V[5] = "PAUSED", true, 2
          elseif a == 3 and re then re[5], re[6], re[3], re[7], V[5], V[4] = nil, nil, t, nil, 1, 0; if re[2] == 1 then M.push(0, 2, 2, 0) end
          elseif a == 4 then V[13], V[3], V[5], V[4] = nil, 3, 1, 0
          elseif a == 5 then V[15] = W_PG
          elseif a == 6 then V[15] = { page = "mb_kb", opts = { mode = "server_ip", init = S.bpSrvIp, retPage = "mb_boot", retOpts = rO } }
          elseif a == 7 then
            if S[1] and (not S.uidBound or S[1] ~= S.mySlot) then
              S.mySlot, S.myName, S.uidBound, V[17], V[6] = S[1], S[2] or "", true, {}, false
              M.send(0x40, S[1], 0x13, "Signed in!")
            end
            S[1], S[2], V[13], V[3], V[5], V[4] = nil, nil, nil, 3, 1, 0
          elseif a == 8 then S[1], S[2], V[15] = nil, nil, S.clLock and { page = "mb_kb", opts = { mode = "elrs_phrase", retPage = "mb_boot", retOpts = rO } } or { page = "mb_claim", opts = { picking = true } }
          elseif a == 9 then
            local pr = evC[0] and evC[0][5]
            M.send(0x4E, pr and 0 or 1, 0, "Joined!"); V[15] = { launch = pr and "pp" or "rp", canDirect = S.isDirector }
          elseif a == 10 then V[4] = 0; M.toast("Refreshing...", 80)
          elseif a == 11 then S.err, V[5] = nil, 1
          elseif a == 12 and det then
            M.send(det[5] and 0x33 or 0x31, det[1], 0x80, "Opening...")
            V[14] = { launch = det[5] and "pd" or "rd", canDirect = true }
          elseif isR and evC[a - 100] then V[11], V[12], V[5], V[4] = evC[a - 100], a - 100, 1, 0 end
        end
      end
    end
    if V[15] then local r = V[15]; V[15] = nil; return r end
    ui(t)
    if V[16] > 0 and (V[5] < 1 or V[5] > V[16]) then V[5] = 1 end
    if V[15] then local r = V[15]; V[15] = nil; return r end
    return 0
  end,
}
