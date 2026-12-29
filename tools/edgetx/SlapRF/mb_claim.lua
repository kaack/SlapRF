-- Flat Monochrome ELRS UID Sync & Pilot Claim Picker Page
local M = ...
local S = M.S
local FRC = FORCE or 0

local cl = { tot = 0, sc = 0, flt = "", cache = {}, syncPh = 0, scanI = 1, scanDir = 1, scanLim = 48, bindId = 0, syncT = 0, nextScanT = 0 }
local lastPoll, focusIdx, listAct, listEnt, listRef, nextPg, buttons = 0, 1, false, false, false, nil, {}

local function addBtn(fn, meta)
  local idx = #buttons + 1; local b = meta or {}; b.action = fn; buttons[idx] = b
  return focusIdx == idx
end
local function drawBtn(x, y, w0, h, lbl, fn)
  local foc = addBtn(fn)
  if foc then lcd.drawFilledRectangle(x, y, w0, h, FRC) else lcd.drawRectangle(x, y, w0, h, SOLID) end
  lcd.drawText(x + math.floor(w0 / 2), y + math.floor((h - 6) / 2), lbl, SMLSIZE + CENTER + (foc and INVERS or 0))
end

local function parseClaim(d)
  if #d < 19 then return end
  M.mark(); M.ack(d[9] or 0); cl.seen = true
  S.authOn, S.clLock = bit32.btest(d[8] or 0, 8), bit32.btest(d[8] or 0, 24)
  if S.tx and S.tx[9] == 0x4D then return end
  local prev = cl.tot; cl.tot = d[7] or 0
  if cl.tot ~= prev then cl.cache = {} end
  local off, wide = d[6] or 0, bit32.btest(d[8] or 0, 0x40)
  local stride, nLen, cnt = wide and 22 or 9, wide and 20 or 7, math.min(wide and 2 or 5, d[5] or 0)
  for i = 0, cnt - 1 do
    local b = 11 + i * stride
    if b + stride - 1 > #d then break end
    local sl, bc, nm = d[b] or 0, d[b + 1] or 0, M.ascii(d, b + 2, nLen)
    if sl > 0 and nm ~= "" then
      cl.cache[off + i] = { slot = sl, name = nm, bound = bit32.btest(bc, 0x80) }
    end
  end
end

local function onElrs(cmd, d)
  if not d or #d < 6 or d[2] ~= 0xEE then return end
  if cmd == 0x29 and #d >= 12 then
    local p = 3; while p <= #d and d[p] ~= 0 do p = p + 1 end
    local fc = d[p + 13] or 0
    if fc >= 8 and fc <= 96 then cl.scanLim = fc; cl.scanI = fc; cl.scanDir = -1; cl.nextScanT = 0 end
  elseif cmd == 0x2B and #d >= 7 then
    local fid, ft = d[3] or 0, bit32.band(d[6] or 0, 0x7F)
    local nm = ""
    for i = 7, math.min(#d, 26) do local b = d[i]; if not b or b == 0 then break end; if b >= 32 and b <= 126 then nm = nm .. string.char(b) end end
    if ft == 13 and string.lower(nm) == "bind" and fid > 0 then
      cl.bindId = fid; cl.syncPh = 2; cl.syncT = getTime()
      if crossfireTelemetryPush then crossfireTelemetryPush(0x2D, { 0xEE, 0xEA, fid, 0x01 }) end
    end
  end
end

local function poll(now)
  if crossfireTelemetryPop then
    for _ = 1, 12 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x7B and d and #d >= 12 and d[1] == 0xEA and d[2] == 0xEE and (d[4] or 0) >= 7 and d[5] == 0x2D and d[6] == 0x00 then
        local u0 = bit32.band(d[7] or 0, 0xFE)
        local hx = string.format("%02X%02X%02X%02X%02X%02X", u0, d[8] or 0, d[9] or 0, d[10] or 0, d[11] or 0, d[12] or 0)
        S.elrsUid = string.format("%02X:%02X:%02X:%02X:%02X:%02X", u0, d[8] or 0, d[9] or 0, d[10] or 0, d[11] or 0, d[12] or 0)
        cl.elrs4Got = true; S.elrsSynced = true; S.elrsSyncedLocal = true; lastPoll = 0
        if cl.syncPh > 0 then cl.syncPh = 0; M.toast("ELRS UID Synced!", 140) end
        local seq = S.nextSeq; S.nextSeq = (S.nextSeq % 250) + 1
        M.push(seq, 0x0C, 1, 0, hx)
        S.bpTx = { seq = seq, cmd = 0x0C, a0 = 1, a1 = 0, ext = hx, left = 4, nextT = now + 35 }
      elseif (cmd == 0x29 or cmd == 0x2B) and cl.syncPh == 1 then onElrs(cmd, d)
      elseif cmd == 0x2D and d and #d >= 4 and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x1A then parseClaim(d)
        elseif pg == 0x1C and #d >= 18 and bit32.band(d[5] or 0, 0x84) == 0x84 and (d[6] or 0) > 0 then
          M.mark(); M.ack(d[9] or 0); S.uidBound, S.mySlot, S.myName = true, d[6], M.ascii(d, 11, 8)
          nextPg = { page = "mb_boot", opts = { skipSplash = true, step = 2 } }
        else M.commonPkt(pg, d) end
      end
    end
  end
  if not S.elrsSynced and not cl.elrs4Got and (cl.elrs4Cnt or 0) < 4 and now >= (cl.elrs4Next or 0) then
    cl.elrs4Cnt = (cl.elrs4Cnt or 0) + 1; cl.elrs4Next = now + 50
    if crossfireTelemetryPush then crossfireTelemetryPush(0x7A, { 0xEE, 0xEA, 0x30, 0x01, 0x2D, 0x00, 0x2C }) end
  end
  if S.bpTx and now >= S.bpTx.nextT then
    if S.bpTx.left > 0 then M.push(S.bpTx.seq, S.bpTx.cmd, S.bpTx.a0, S.bpTx.a1, S.bpTx.ext); S.bpTx.left = S.bpTx.left - 1; S.bpTx.nextT = now + 35
    else S.bpTx = nil end
  end
  if cl.syncPh == 1 then
    if now >= cl.nextScanT then
      cl.nextScanT = now + 8
      if cl.scanI == 1 and cl.scanDir == 1 and crossfireTelemetryPush then
        crossfireTelemetryPush(0x7A, { 0xEE, 0xEA, 0x30, 0x01, 0x2D, 0x00, 0x2C })
        crossfireTelemetryPush(0x28, { 0x00, 0xEA })
      end
      if crossfireTelemetryPush then crossfireTelemetryPush(0x2C, { 0xEE, 0xEA, cl.scanI, 0 }) end
      cl.scanI = cl.scanI + cl.scanDir
      if cl.scanI < 1 or cl.scanI > cl.scanLim then cl.syncPh = 0; M.showErr("SYNC FAILED", "Enable ELRS TX or type PHRASE") end
    end
  elseif cl.syncPh == 2 then
    if S.elrsSynced then cl.syncPh = 0; M.toast("ELRS UID Synced!", 140)
    elseif (now - cl.syncT) >= 300 then cl.syncPh = 0; M.showErr("SYNC TIMEOUT", "Try PHRASE button instead") end
  end
  if M.stepTx(now) then return end
  if (now - lastPoll) < 35 then return end
  lastPoll = now
  if not S.elrsSynced then M.push(0, 0x01, 0x10, 0); return end
  if S.clLock then M.push(0, 0x01, 0x1C, 0x80); return end
  local off = math.floor(cl.sc / 2) * 2
  for i = cl.sc, math.min(cl.tot - 1, cl.sc + 2) do if not cl.cache[i] then off = math.floor(i / 2) * 2; break end end
  M.push(0, 0x01, 0x1A, 0x80 + bit32.band(off, 0x3F))
end

local function drawUI(now)
  buttons = {}; lcd.clear()
  local LW = LCD_W; local cx, mc = math.floor(LW / 2), math.floor((LW - 24) / 5)
  if not S.elrsSynced then
    M.hdr(now, "SYNC ELRS UID", "2/3")
    if cl.syncPh > 0 then
      lcd.drawText(cx, 22, cl.syncPh == 1 and "Reading ELRS TX..." or "Syncing Backpack...", BOLD + CENTER)
      lcd.drawText(cx, 34, "Keep radio powered on", SMLSIZE + CENTER)
      M.softkeys(addBtn, "CANCEL", function() cl.syncPh = 0; focusIdx = 1 end)
    else
      lcd.drawText(2, 13, "Read ELRS UID from radio", SMLSIZE); lcd.drawText(2, 23, "or enter Binding Phrase:", SMLSIZE)
      M.softkeys(addBtn,
        "SYNC RADIO", function() cl.syncPh = 1; cl.scanI = 1; cl.scanDir = 1; cl.scanLim = 48; cl.nextScanT = 0 end,
        "PHRASE", function() nextPg = { page = "mb_kb", opts = { mode = "elrs_phrase", retPage = "mb_claim" } } end)
    end
  elseif S.clLock then
    M.hdr(now, "SIGN IN", "2/3")
    lcd.drawText(2, 16, "Profile not in SlapRF", SMLSIZE); lcd.drawText(2, 27, "Ask admin to add it", SMLSIZE)
    M.softkeys(addBtn,
      "SYNC RADIO", function() cl.syncPh = 1; cl.scanI = 1; cl.scanDir = 1; cl.scanLim = 48; cl.nextScanT = 0 end,
      "PHRASE", function() nextPg = { page = "mb_kb", opts = { mode = "elrs_phrase", retPage = "mb_claim" } } end)
  else
    M.hdr(now, "PILOT PROFILE", "2/3")
    local fFoc = addBtn(function() nextPg = { page = "mb_kb", opts = { mode = "filter", init = cl.flt, retPage = "mb_claim" } } end)
    if fFoc then lcd.drawFilledRectangle(0, 10, LW, 8, FRC) end
    lcd.drawText(2, 11, cl.flt ~= "" and ("Filter: " .. M.clip(cl.flt, mc)) or "Filter: All Pilots", SMLSIZE + (fFoc and INVERS or 0))
    local tot, vis = cl.tot, 3
    cl.sc = math.max(0, math.min(math.max(0, tot - vis), cl.sc))
    local rw = (tot > vis) and (LW - 4) or LW
    local boxF = false
    if tot > 0 and not listAct then
      local idx = #buttons + 1; if listRef then listRef = false; focusIdx = idx end
      boxF = addBtn(function() listAct = true; listEnt = true end)
    else listRef = false end
    if tot == 0 then lcd.drawText(cx, 30, not cl.seen and M.hdr(now, true) or (cl.flt ~= "" and "No matching pilots" or "No unpaired pilots"), SMLSIZE + CENTER)
    else
      local nV = math.min(vis, tot - cl.sc)
      for i = 1, nV do
        local p = cl.cache[cl.sc + i - 1]; local ry = 21 + (i - 1) * 9
        if listAct and listEnt and i == 1 then listEnt = false; focusIdx = #buttons + 1 end
        local foc = listAct and addBtn(function()
          if not p then return end
          S.mySlot = p.slot; S.myName = p.name; S.uidBound = true
          M.send(0x40, p.slot, 0, "Paired " .. M.clip(p.name, 10))
          nextPg = { page = "mb_boot", opts = { skipSplash = true, step = 3 } }
        end, { lst = true, pos = i, vis = vis }) or false
        if foc then lcd.drawFilledRectangle(1, ry, rw - 2, 8, FRC) end
        lcd.drawText(2, ry + 1, p and M.clip(p.name, p.bound and (mc - 5) or mc) or M.hdr(now, true), SMLSIZE + (foc and INVERS or 0))
        if p and p.bound then lcd.drawText(rw - 2, ry + 1, "ELRS", SMLSIZE + RIGHT + (foc and INVERS or 0)) end
      end
      if boxF then lcd.drawRectangle(0, 19, rw, nV * 9 + 4, SOLID) end
      M.scroll(19, 31, cl.sc, vis, tot)
    end
    M.softkeys(addBtn, "+ ADD PILOT", function() nextPg = { page = "mb_kb", opts = { mode = "callsign", retPage = "mb_claim" } } end)
  end
  if S.err then
    buttons = {}; focusIdx = 1; M.frame(4, 11, LW - 10, 49, S.err.title)
    local m, s = S.err.msg or "", 0
    if #m > mc then for i = mc + 1, 1, -1 do if string.sub(m, i, i) == " " then s = i; break end end end
    lcd.drawText(8, 22, #m <= mc and m or string.sub(m, 1, s > 0 and (s - 1) or mc), SMLSIZE)
    if #m > mc then lcd.drawText(8, 32, M.clip(string.sub(m, (s > 0 and s or mc) + 1), mc), SMLSIZE) end
    drawBtn(8, 46, LW - 18, 10, "DISMISS", function() S.err = nil; focusIdx = 1 end)
  end
end

local function handleEvent(evk)
  if S.err then if evk == EVT_VIRTUAL_EXIT or evk == EVT_VIRTUAL_ENTER then S.err = nil; focusIdx = 1 end; return false end
  if evk == EVT_VIRTUAL_EXIT then
    if listAct then listRef = true; listAct = false; return false end
    if S.uidBound and S.myName ~= "" then nextPg = { page = "mb_boot", opts = { skipSplash = true, step = 2 } }
    else nextPg = { page = "mb_wifi", opts = { startup = true } } end
    return false
  end
  local n = #buttons; if n == 0 then return false end
  if evk == EVT_VIRTUAL_NEXT then
    if listAct then
      local fL, lL = 0, 0; for i = 1, n do if buttons[i].lst then if fL == 0 then fL = i end; lL = i end end
      if fL > 0 then
        if focusIdx >= lL then if cl.sc + 3 < cl.tot then cl.sc = cl.sc + 1; lastPoll = 0 end
        else focusIdx = math.max(fL, focusIdx + 1) end; return false
      end
    end
    if focusIdx < n then focusIdx = focusIdx + 1 end
  elseif evk == EVT_VIRTUAL_PREV then
    if listAct then
      local fL, lL = 0, 0; for i = 1, n do if buttons[i].lst then if fL == 0 then fL = i end; lL = i end end
      if fL > 0 then
        if focusIdx <= fL then if cl.sc > 0 then cl.sc = cl.sc - 1; lastPoll = 0 end
        else focusIdx = math.min(lL, focusIdx - 1) end; return false
      end
    end
    if focusIdx > 1 then focusIdx = focusIdx - 1 end
  elseif evk == EVT_VIRTUAL_ENTER then
    local b = buttons[focusIdx > 0 and focusIdx or 1]; if b and b.action then b.action() end
  end
  return false
end

local function init(opts)
  cl.cache = {}; cl.sc = 0; cl.seen = false; cl.syncPh = 0; listAct = false; listEnt = false; listRef = false; focusIdx = 1; lastPoll = 0; nextPg = nil
  if opts and opts.filter ~= nil then cl.flt, cl.tot = opts.filter, 0
  elseif opts and opts.picking then
    if cl.flt ~= "" then cl.flt, cl.tot = "", 0; if M.online(getTime()) then M.send(0x4D, 0, 0, nil, "") end end
  end
end

local function run(event)
  if event == nil then return 2 end
  local now = getTime(); poll(now)
  if event ~= 0 then
    handleEvent(event)
  end
  if nextPg then local r = nextPg; nextPg = nil; return r end
  drawUI(now)
  return 0
end

return { init = init, run = run }
