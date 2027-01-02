-- Flat Shared Monochrome 128x64 Full On-Screen QWERTY / 123 Keyboard with Blinking Block Cursor
local M = ...
local S = M.S
local FRC, ERS = FORCE or 0, ERASE or 0
local mf, mn, mx = math.floor, math.min, math.max
local ssub = string.sub

local R1_A, R1_U, R1_N = "qwertyuiop", "QWERTYUIOP", "1234567890"
local R2_A, R2_U, R2_N = "asdfghjkl",  "ASDFGHJKL",  "@#$_&-+()"
local R3_A, R3_U, R3_N = "zxcvbnm",    "ZXCVBNM",    "*\"':;!?/"

local kb = { mode = "", text = "", cur = 1, sym = false, upper = false }
local cfg, fI, nextPg, pendPg, pendT = {}, 1, nil, nil, 0

local function sendBp(cmd, a0, a1, lbl, ext)
  local now = getTime(); local seq = S.nextSeq; S.nextSeq = (S.nextSeq % 250) + 1
  local ok = M.push(seq, cmd, a0, a1, ext)
  S.bpTx = { seq, cmd, a0 or 0, a1 or 0, ext or "", 4, ok and (now + 35) or (now + 3) }
  if lbl and lbl ~= "" then M.toast(lbl, 120) end
  return ok
end

local function submit()
  local m, raw = kb.mode, kb.text or ""
  local tr = string.gsub(raw, "^%s*(.-)%s*$", "%1")
  if m == "wifi_ssid" then
    if tr == "" then M.showErr("EMPTY SSID", "Type 2.4G Wi-Fi name"); return end
    sendBp(0x04, 0, 0, nil, tr)
    kb.mode, kb.text, kb.cur, kb.sym, kb.upper, fI = "wifi_manual_pass", "", 1, false, false, 1
    cfg.selSsid = tr; return
  end
  if (m == "callsign" or m == "elrs_phrase") and tr == "" then
    M.showErr(m == "callsign" and "EMPTY NAME" or "EMPTY PHRASE", m == "callsign" and "Type at least 1 char" or "Type ELRS bind phrase"); return
  end
  if S.hasConn then S.lastSrv = getTime() end
  if m == "wifi_pass" or m == "wifi_manual_pass" then
    if m == "wifi_manual_pass" then sendBp(0x05, 0, 0, "Joining...", raw)
    else sendBp(0x03, cfg.selIdx or 0, (cfg.selSav and raw == "") and 1 or 0, "Joining...", raw) end
    nextPg = { page = "mb_wifi", opts = { joinSsid = cfg.selSsid or "", retPage = cfg.wifiRet } }
  elseif m == "filter" then
    M.send(0x4D, 0, 0, tr ~= "" and ("Flt: " .. M.clip(tr, 8)) or "Cleared", tr)
    nextPg = { page = "mb_claim", opts = { filter = tr } }
  elseif m == "callsign" then
    S.myName = M.clip(tr, 14); S.uidBound = true
    M.send(0x4A, 0, 0x10, "Paired " .. M.clip(tr, 10), tr)
    nextPg = { page = "mb_boot", opts = { skipSplash = true, step = 3 } }
  elseif m == "elrs_phrase" then
    S.elrsSynced, S.elrsSyncedLocal, S.elrsAckPend = true, true, true
    sendBp(0x0C, 0, 0, "ELRS UID saved", tr)
    nextPg = { page = "mb_claim" }
  elseif m == "server_ip" then
    local auto = (tr == "" or string.lower(tr) == "auto")
    local dst = { page = cfg.retPage or "mb_boot", opts = cfg.retOpts }
    S.bpSrvIp = auto and "" or (string.match(tr, "^([^:]+)") or tr)
    local ok = sendBp(0x08, auto and 1 or 0, 0, auto and "Auto LAN" or "IP set", auto and "" or tr)
    if ok and (S.lastBp == 0 or (getTime() - S.lastBp) > 400) then nextPg = dst else pendPg, pendT = dst, getTime() + 90 end
  elseif m == "prac_roster" then
    M.send(0x2E, cfg.actOnly and 1 or 0, 0, tr ~= "" and ("Flt:" .. M.clip(tr, 8)) or "Cleared Filter", tr, false, true)
    nextPg = { page = cfg.retPage or "mpd_pil", opts = { tab = 3, filter = tr } }
  elseif m == "race_roster" then
    M.send(0x1E, cfg.scope or 0, 0, tr ~= "" and ("Flt:" .. M.clip(tr, 8)) or "Cleared Filter", tr, false, true)
    nextPg = { page = cfg.retPage or "mrd_pil", opts = { tab = 5, filter = tr } }
  else
    nextPg = { page = cfg.retPage or "mb_boot", opts = cfg.retOpts }
  end
end

local function keyChar(idx)
  local r1 = kb.sym and R1_N or (kb.upper and R1_U or R1_A)
  local r2 = kb.sym and R2_N or (kb.upper and R2_U or R2_A)
  if idx <= 10 then return ssub(r1, idx, idx)
  elseif idx <= 19 then local c = idx - 10; return ssub(r2, c, c)
  elseif idx <= 27 then
    if kb.sym then local c = idx - 19; return ssub(R3_N, c, c) end
    if idx == 20 then return "^" end
    local c = idx - 20; return ssub(kb.upper and R3_U or R3_A, c, c)
  elseif idx == 28 then return "BS"
  elseif idx == 29 then return kb.sym and "ABC" or "123"
  elseif idx == 30 then return " "
  elseif idx == 31 then return (kb.sym and kb.mode ~= "server_ip") and "," or "."
  elseif idx == 32 then return "<"
  elseif idx == 33 then return ">"
  end
  return "ENTER"
end

local function drawKey(idx, x, y, w, lbl, kind)
  local foc = (S.err == nil) and (fI == idx)
  if foc then lcd.drawFilledRectangle(x, y, w, 11, FRC) else lcd.drawRectangle(x, y, w, 11, SOLID) end
  local cx, cy, lf = x + mf(w / 2), y + 5, foc and ERS or FRC
  if kind == "up" then
    lcd.drawLine(cx - 3, cy + 1, cx, cy - 2, SOLID, lf); lcd.drawLine(cx, cy - 2, cx + 3, cy + 1, SOLID, lf)
    if kb.upper then lcd.drawLine(cx - 3, cy + 3, cx + 3, cy + 3, SOLID, lf) end
  elseif kind == "bs" then
    M.chev(cx - 1, cy, -1, foc); lcd.drawLine(cx - 3, cy, cx + 3, cy, SOLID, lf)
  elseif kind == "cl" then
    M.chev(cx + 1, cy, -1, foc)
  elseif kind == "cr" then
    M.chev(cx - 1, cy, 1, foc)
  else
    lcd.drawText(cx, y + 2, lbl, SMLSIZE + CENTER + (foc and INVERS or 0))
  end
end

local function drawUI(now)
  lcd.clear()
  local LW, txt = LCD_W, kb.text or ""
  local ox, visC = mf((LW - 128) / 2), mf((LW - 42) / 6)

  -- Top input bar + selectable top-right ENTER key (key 34)
  lcd.drawRectangle(1, 1, LW - 33, 14, SOLID)
  local entFoc = (S.err == nil) and (fI == 34)
  if entFoc then lcd.drawFilledRectangle(LW - 30, 1, 29, 14, FRC) else lcd.drawRectangle(LW - 30, 1, 29, 14, SOLID) end
  lcd.drawText(LW - 15, 4, "ENTER", SMLSIZE + CENTER + (entFoc and INVERS or 0))

  local n = #txt
  local cur = mn(n + 1, mx(1, kb.cur or (n + 1))); kb.cur = cur
  local st = mx(1, cur - visC)
  if n - st > visC then st = mx(1, mn(cur, n - visC)) end
  local lastPos = mn(st + visC, mx(n, cur))
  local blinkOn = (S.err == nil) and (mf(now / 45) % 2 == 0)
  for pos = st, lastPos do
    local x0 = 4 + (pos - st) * 6
    local ch = (pos <= n) and ssub(txt, pos, pos) or ""
    if pos == cur and blinkOn then
      lcd.drawFilledRectangle(x0, 3, (ch ~= "") and 6 or 5, 10, FRC)
      if ch ~= "" and ch ~= " " then lcd.drawText(x0 + 3, 4, ch, SMLSIZE + CENTER + INVERS) end
    elseif ch ~= "" and ch ~= " " then
      lcd.drawText(x0 + 3, 4, ch, SMLSIZE + CENTER)
    end
  end

  -- Row 1 (10 keys, y=17) & Row 2 (9 keys, y=29)
  for c = 1, 10 do drawKey(c, ox + 4 + (c - 1) * 12, 17, 11, keyChar(c)) end
  for c = 1, 9 do local k = 10 + c; drawKey(k, ox + 10 + (c - 1) * 12, 29, 11, keyChar(k)) end

  -- Row 3 (9 keys, y=41)
  if kb.sym then
    for c = 1, 8 do local k = 19 + c; drawKey(k, ox + 4 + (c - 1) * 12, 41, 11, keyChar(k)) end
    drawKey(28, ox + 100, 41, 23, "BS", "bs")
  else
    drawKey(20, ox + 4, 41, 16, "^", "up")
    for c = 1, 7 do local k = 20 + c; drawKey(k, ox + 21 + (c - 1) * 12, 41, 11, keyChar(k)) end
    drawKey(28, ox + 105, 41, 18, "BS", "bs")
  end

  -- Row 4 (5 keys, y=53): 123/ABC | wide SPC | ./, | < | >
  drawKey(29, ox + 4, 53, 22, keyChar(29))
  drawKey(30, ox + 27, 53, 56, "SPC")
  drawKey(31, ox + 84, 53, 11, keyChar(31))
  drawKey(32, ox + 96, 53, 13, "<", "cl")
  drawKey(33, ox + 110, 53, 13, ">", "cr")

  if S.err then
    M.frame(4, 11, LW - 10, 49, S.err.title)
    local m, mc, s = S.err.msg or "", mf((LW - 24) / 5), 0
    if #m > mc then for i = mc + 1, 1, -1 do if ssub(m, i, i) == " " then s = i; break end end end
    lcd.drawText(8, 22, #m <= mc and m or ssub(m, 1, s > 0 and (s - 1) or mc), SMLSIZE)
    if #m > mc then lcd.drawText(8, 32, M.clip(ssub(m, (s > 0 and s or mc) + 1), mc), SMLSIZE) end
    lcd.drawFilledRectangle(8, 46, LW - 18, 10, FRC)
    lcd.drawText(mf(LW / 2), 48, "DISMISS", SMLSIZE + CENTER + INVERS)
  end
end

local function handleEvent(evk)
  if S.err then
    if evk == EVT_VIRTUAL_EXIT or evk == EVT_VIRTUAL_ENTER then S.err = nil end
    return
  end
  if evk == EVT_VIRTUAL_EXIT then
    nextPg = { page = cfg.retPage or "mb_boot", opts = cfg.retOpts }
  elseif evk == EVT_VIRTUAL_NEXT then
    fI = (fI % 34) + 1
  elseif evk == EVT_VIRTUAL_PREV then
    fI = ((fI - 2) % 34) + 1
  elseif (EVT_VIRTUAL_NEXT_PAGE and evk == EVT_VIRTUAL_NEXT_PAGE) or (EVT_VIRTUAL_PREV_PAGE and evk == EVT_VIRTUAL_PREV_PAGE) then
    kb.sym = not kb.sym
  elseif EVT_VIRTUAL_ENTER_LONG and evk == EVT_VIRTUAL_ENTER_LONG then
    fI = 34
  elseif evk == EVT_VIRTUAL_ENTER then
    local n, cur = #kb.text, kb.cur
    if fI == 20 and not kb.sym then kb.upper = not kb.upper
    elseif fI == 28 then
      kb.waitP = false
      if cur > 1 and n > 0 then
        kb.text = ssub(kb.text, 1, cur - 2) .. ssub(kb.text, cur)
        kb.cur = cur - 1
      end
    elseif fI == 29 then kb.sym = not kb.sym
    elseif fI == 32 then kb.cur = mx(1, cur - 1)
    elseif fI == 33 then kb.cur = mn(n + 1, cur + 1)
    elseif fI == 34 then kb.waitP = false; submit()
    elseif n < 48 then
      kb.waitP = false
      local ch = keyChar(fI)
      kb.text = ssub(kb.text, 1, cur - 1) .. ch .. ssub(kb.text, cur)
      kb.cur = cur + 1
    end
  end
end

local function init(opts)
  cfg = opts or {}; kb.mode = cfg.mode or ""; kb.text = cfg.init or ""; kb.cur = #kb.text + 1
  kb.sym = (kb.mode == "server_ip")
  kb.upper = (kb.mode == "callsign")
  kb.waitP = (cfg.awaitPass == true)
  fI, nextPg, pendPg, pendT = 1, nil, nil, 0
  if kb.waitP then sendBp(0x09, cfg.selIdx or 0, 1, nil, cfg.selSsid) end
end

local function run(event)
  if event == nil then return 2 end
  local now = getTime()
  if crossfireTelemetryPop then
    for _ = 1, 6 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x0E and #d >= 6 then
          if S.bpTx and S.bpTx[1] == (d[5] or 0) then S.bpTx = nil end
          if kb.waitP then
            kb.waitP = false
            local plen, pw = mn(48, mn(d[6] or 0, #d - 6)), ""
            for i = 1, plen do
              local b = d[6 + i] or 0; if b == 0 then break end
              if b >= 32 and b <= 126 then pw = pw .. string.char(b) end
            end
            kb.text, kb.cur = pw, #pw + 1
          end
        else
          if pg ~= 0x10 then M.mark() end
          M.commonPkt(pg, d)
        end
      end
    end
  end
  if S.bpTx and (not S.bpTx[7] or now >= S.bpTx[7]) then
    local r = S.bpTx
    if r[6] and r[6] > 0 then
      if M.push(r[1], r[2], r[3], r[4], r[5]) then
        r[6], r[7] = r[6] - 1, now + 35
        if pendPg and (S.lastBp == 0 or (now - S.lastBp) > 400) then nextPg, pendPg = pendPg, nil end
      else r[7] = now + 3 end
    else S.bpTx = nil end
  end
  if pendPg and (not S.bpTx or now >= pendT) then nextPg, pendPg = pendPg, nil end
  if event ~= 0 and not pendPg then handleEvent(event) elseif event == EVT_VIRTUAL_EXIT and pendPg then nextPg, pendPg = pendPg, nil end
  if nextPg then local r = nextPg; nextPg = nil; return r end
  drawUI(now)
  return 0
end

return { init = init, run = run }
