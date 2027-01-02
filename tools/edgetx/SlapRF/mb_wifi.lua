-- Flat Monochrome Wi-Fi Manager Page (4-Row Scan, Saved, Join, Connecting, Titleless MORE Menu)
local M = ...
local S = M.S
local FRC = FORCE or 0

-- w: [1]=startup, [2]=retPage, [5]=off, [6]=tot, [7]=savedView, [8]=scan, [9]=jPhase, [10]=jSsid, [11]=jT0, [12]=connEnd, [13]=alt, [14]=rows, [15]=cache
-- r: [1]=pres, [2]=sec, [3]=sav, [4]=conn, [5]=ssid
local w = { false, nil, false, false, 0, 0, false, false, 0, "", 0, 0, 0, { {}, {} }, {} }
local lastPoll, focusIdx, listAct, listEnt, listRef, modal, nextPg, buttons = 0, 1, false, false, false, nil, nil, {}

local function addBtn(fn, meta)
  local idx = #buttons + 1; local b = meta or {}; b.action = fn; buttons[idx] = b
  return focusIdx == idx
end
local function sendBp(cmd, a0, a1, lbl, ext)
  local now = getTime()
  local seq = S.nextSeq; S.nextSeq = (S.nextSeq % 250) + 1
  local ok = M.push(seq, cmd, a0, a1, ext)
  S.bpTx = { seq, cmd, a0 or 0, a1 or 0, ext or "", 4, ok and (now + 35) or (now + 3) }
  if lbl and lbl ~= "" then M.toast(lbl, 120) end
  if playTone then playTone(1200, 35, 0) end
end
local function doneWifi()
  if w[2] and w[2] ~= "mb_boot" then nextPg = { page = w[2] }
  else nextPg = { page = "mb_boot", opts = { skipSplash = true, step = 2 } } end
end

local function openMore(sel)
  local su, rp, sv = w[1], w[2], w[7]
  local ro = { startup = su, retPage = rp, savedView = sv }
  modal = { sel = (type(sel) == "number" and sel) or 1, items = {
    { lbl = "HIDDEN SSID", fn = function() nextPg = { page = "mb_kb", opts = { mode = "wifi_ssid", wifiRet = rp, retPage = "mb_wifi", retOpts = ro } } end },
    { lbl = "SERVER IP", fn = function()
      local man = (S.bpSrvIp or "") ~= ""
      modal = { sel = 1, back = function() openMore(2) end, items = {
        { lbl = "AUTO DISCOVER", on = not man, fn = function() S.bpSrvIp = ""; sendBp(0x08, 1, 0, "Auto LAN", "") end },
        { lbl = "MANUAL IP", on = man, fn = function() nextPg = { page = "mb_kb", opts = { mode = "server_ip", init = S.bpSrvIp or "", retPage = "mb_wifi", retOpts = ro } } end },
      } }
    end },
    { lbl = "WEB PORTAL", fn = function() nextPg = { page = "mb_ap", opts = { retPage = "mb_wifi", retOpts = ro } } end },
  } }
end

local function parseWifi(d)
  if #d < 54 then return end
  local now = getTime(); S.lastBp = now; S.bpWs = d[5] or 0
  local fl = d[6] or 0; w[8] = bit32.btest(fl, 0x02); w[7] = bit32.btest(fl, 0x04)
  if S.bpTx and S.bpTx[1] == (d[7] or 0) then S.bpTx = nil end
  local respOff, newTot = d[8] or 0, d[9] or 0
  if not (w[8] and (not w[7]) and newTot == 0 and w[6] > 0) then
    if newTot ~= w[6] then w[6] = newTot; if w[5] > math.max(0, newTot - 4) then w[5] = math.max(0, newTot - 4) end end
    for s = 1, 2 do
      local b = 11 + (s - 1) * 22; local rf = d[b] or 0; local r = w[14][s]
      r[1], r[2], r[3], r[4] = bit32.btest(rf, 0x01), bit32.btest(rf, 0x02), bit32.btest(rf, 0x04), bit32.btest(rf, 0x08)
      local nm = M.ascii(d, b + 2, 20); r[5] = (r[1] and nm ~= "---") and nm or ""
      if r[4] and r[5] ~= "" then S.bpSsid = r[5] end
      if r[1] and r[5] ~= "" then w[15][respOff + s - 1] = { true, r[2], r[3], r[4], r[5] } end
    end
  end
  if w[9] == 1 then
    if S.bpWs == 3 and (now - w[11]) >= 150 then w[9] = 0; M.showErr("WI-FI ERR", "Wrong password")
    elseif S.bpWs == 1 and (now - w[11]) >= 120 then w[9] = 2; w[12] = now + 150 end
  end
end

local function poll(now)
  if crossfireTelemetryPop then
    for _ = 1, 12 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and #d >= 4 and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x0F then parseWifi(d)
        elseif pg == 0x0E and #d >= 6 then
          if S.bpTx and S.bpTx[1] == (d[5] or 0) then S.bpTx = nil end
        else
          M.commonPkt(pg, d)
          if pg == 0x10 and w[9] == 1 then
            if S.bpWs == 3 and (now - w[11]) >= 150 then w[9] = 0; M.showErr("WI-FI ERR", "Wrong password")
            elseif S.bpWs == 1 and (now - w[11]) >= 120 then w[9] = 2; w[12] = now + 150 end
          end
        end
      end
    end
  end
  if S.bpWs == 2 then
    nextPg = { page = "mb_ap", opts = { retPage = "mb_wifi", retOpts = { startup = w[1], retPage = w[2], savedView = w[7] } } }
    return
  end
  if S.bpTx and (not S.bpTx[7] or now >= S.bpTx[7]) then
    local r = S.bpTx
    if r[6] and r[6] > 0 then
      if M.push(r[1], r[2], r[3], r[4], r[5]) then r[6] = r[6] - 1; r[7] = now + 45 else r[7] = now + 3 end
      return
    else S.bpTx = nil end
  end
  if w[9] == 2 and now >= w[12] then doneWifi(); return end
  if (now - lastPoll) < 35 then return end
  lastPoll = now; w[13] = 1 - w[13]
  if w[13] == 1 then M.push(0, 0x01, 0x10, 0)
  else
    local off = math.floor(w[5] / 2) * 2
    if w[6] > 2 then
      for i = w[5], math.min(w[6] - 1, w[5] + 3) do if not w[15][i] then off = math.floor(i / 2) * 2; break end end
    end
    M.push(0, 0x01, 0x0F, bit32.band(off, 0x1F))
  end
end

local function drawModalAndErr(LW, mc)
  if modal then
    if modal.title then M.drawModal(modal)
    else
      local n = #modal.items
      local mh = 5 + n * 10
      local mx, my, mw = 14, math.floor((64 - mh) / 2), LW - 30
      lcd.drawFilledRectangle(mx, my, mw, mh, ERASE or 0); lcd.drawRectangle(mx, my, mw, mh, SOLID)
      lcd.drawFilledRectangle(mx + mw, my + 2, 2, mh, FRC); lcd.drawFilledRectangle(mx + 2, my + mh, mw, 2, FRC)
      for i = 1, n do
        local it, ry, sel = modal.items[i], my + 3 + (i - 1) * 10, (i == modal.sel)
        if sel then lcd.drawFilledRectangle(mx + 2, ry, mw - 4, 9, FRC) end
        lcd.drawText(mx + 6, ry + 1, it.lbl, SMLSIZE + (sel and INVERS or 0))
        if it.on then
          local x, y, lf = mx + mw - 10, ry + 4, sel and (ERASE or 0) or FRC
          lcd.drawLine(x, y, x + 1, y + 1, SOLID, lf); lcd.drawLine(x + 2, y, x + 4, y - 2, SOLID, lf)
        end
      end
    end
  end
  if S.err then
    buttons = {}; focusIdx = 1; M.frame(4, 11, LW - 10, 49, S.err.title)
    local m, s = S.err.msg or "", 0
    if #m > mc then for i = mc + 1, 1, -1 do if string.sub(m, i, i) == " " then s = i; break end end end
    lcd.drawText(8, 22, #m <= mc and m or string.sub(m, 1, s > 0 and (s - 1) or mc), SMLSIZE)
    if #m > mc then lcd.drawText(8, 32, M.clip(string.sub(m, (s > 0 and s or mc) + 1), mc), SMLSIZE) end
    M.softkeys(addBtn, "DISMISS", function() S.err = nil; focusIdx = 1 end, 1)
  end
end
local function pickRow(abs, r, mc)
  if not r or not r[1] then return end
  local ss, rp = r[5], w[2]
  if w[7] then
    modal = { title = M.clip(ss, mc), sel = 1, items = {
      { lbl = "JOIN", fn = function() w[9] = 1; w[11] = getTime(); w[10] = ss; sendBp(0x03, abs, 3, "Joining...", ss) end },
      { lbl = "EDIT PASS", fn = function() nextPg = { page = "mb_kb", opts = { mode = "wifi_pass", selIdx = abs, selSsid = ss, selSav = true, awaitPass = true, wifiRet = rp, retPage = "mb_wifi", retOpts = { savedView = true, retPage = rp } } } end },
      { lbl = "FORGET", fn = function() sendBp(0x06, abs, 0, "Forgotten", ss); w[15] = {} end },
    } }
  elseif r[4] then doneWifi()
  elseif not r[2] then w[9] = 1; w[11] = getTime(); w[10] = ss; sendBp(0x03, abs, 2, "Joining...", ss)
  elseif r[3] then w[9] = 1; w[11] = getTime(); w[10] = ss; sendBp(0x03, abs, 3, "Joining...", ss)
  else nextPg = { page = "mb_kb", opts = { mode = "wifi_pass", selIdx = abs, selSsid = ss, selSav = false, wifiRet = rp, retPage = "mb_wifi", retOpts = { retPage = rp } } } end
end

local function drawUI(now)
  buttons = {}; lcd.clear()
  local LW = LCD_W; local cx, mc = math.floor(LW / 2), math.floor((LW - 24) / 5)
  local ov, sf = (modal ~= nil or S.err ~= nil), focusIdx
  if ov then focusIdx = 0 end
  if w[9] > 0 then
    if focusIdx > 1 then focusIdx = 1 end
    M.hdr(now, w[9] == 2 and "WI-FI CONNECTED" or "JOINING WI-FI", "1/3")
    lcd.drawText(2, 16, M.clip(w[10], mc), BOLD)
    lcd.drawText(2, 29, w[9] == 2 and ("IP: " .. S.bpIp) or "Associating 2.4 GHz...", SMLSIZE)
    if w[9] == 1 then M.softkeys(addBtn, "CANCEL", function() w[9] = 0; focusIdx = 1 end)
    else M.softkeys(addBtn, "CONTINUE", doneWifi) end
  else
    M.hdr(now, w[7] and "SAVED WI-FI" or "JOIN WI-FI", w[7] and nil or "1/3")
    local tot = w[6]
    local rw = (tot > 4) and (LW - 4) or LW
    local boxF = false
    if tot > 0 and not listAct then
      local idx = #buttons + 1; if listRef then listRef = false; focusIdx = idx end
      boxF = addBtn(function() listAct = true; listEnt = true end)
    else listRef = false end
    if tot == 0 then lcd.drawText(cx, 26, S.lastBp == 0 and "Waiting backpack..." or (w[8] and "Scanning..." or "No networks"), SMLSIZE + CENTER)
    else
      for i = 1, math.min(4, tot - w[5]) do
        local abs = w[5] + i - 1
        local r = w[15][abs] or ((abs >= w[5] and abs < w[5] + 2) and w[14][abs - w[5] + 1] or nil)
        local ry = 12 + (i - 1) * 10
        if listAct and listEnt and i == 1 then listEnt = false; focusIdx = #buttons + 1 end
        local foc = listAct and addBtn(function() pickRow(abs, r, mc) end, { lst = true, pos = i, vis = 4 }) or false
        if foc then lcd.drawFilledRectangle(0, ry, rw, 8, FRC) end
        lcd.drawText(2, ry + 1, r and M.clip(r[5], math.floor((rw - 22) / 5)) or "Loading...", SMLSIZE + (foc and INVERS or 0))
        local lf = foc and (ERASE or 0) or FRC
        if r and r[4] then local x, y = rw - 14, ry + 4; lcd.drawLine(x, y, x + 1, y + 1, SOLID, lf); lcd.drawLine(x + 2, y, x + 4, y - 2, SOLID, lf) end
        if r and r[2] then local x, y = rw - 7, ry + 4; lcd.drawLine(x + 1, y - 3, x + 3, y - 3, SOLID, lf); lcd.drawPoint(x + 1, y - 2, lf); lcd.drawPoint(x + 3, y - 2, lf); lcd.drawFilledRectangle(x, y - 1, 5, 4, lf) end
      end
      if boxF then lcd.drawRectangle(0, 11, rw, math.min(4, tot - w[5]) * 10, SOLID) end
      M.scroll(11, 40, w[5], 4, tot)
    end
    if w[7] then
      M.softkeys(addBtn,
        "BACK TO SCAN", function() w[7] = false; w[5] = 0; w[15] = {}; listAct = false; focusIdx = 1; sendBp(0x02, 0, 0) end,
        "MORE", openMore)
    else
      M.softkeys(addBtn,
        "SCAN", function() w[15] = {}; w[8] = true; sendBp(0x02, 0, 0, "Scanning...") end,
        "SAVED", function() w[7] = true; w[5] = 0; w[15] = {}; listAct = false; focusIdx = 1; sendBp(0x02, 1, 0) end,
        "MORE", openMore)
    end
  end
  if ov then focusIdx = sf end
  drawModalAndErr(LW, mc)
end

local function handleEvent(evk)
  if S.err then if evk == EVT_VIRTUAL_EXIT or evk == EVT_VIRTUAL_ENTER then S.err = nil; focusIdx = 1 end; return false end
  if modal then
    local prev = modal
    local res = M.keyModal(modal, evk)
    if modal == prev then
      if evk == EVT_VIRTUAL_EXIT and prev.back then prev.back() else modal = res end
    end
    return false
  end
  if evk == EVT_VIRTUAL_EXIT then
    if listAct then listRef = true; listAct = false; return false end
    if w[7] then w[7] = false; w[5] = 0; w[15] = {}; focusIdx = 1; return false end
    if w[2] then doneWifi(); return false end
    if w[1] then return true end
    doneWifi(); return false
  end
  local n = #buttons; if n == 0 then return false end
  if evk == EVT_VIRTUAL_NEXT then
    if listAct then
      local fL, lL = 0, 0; for i = 1, n do if buttons[i].lst then if fL == 0 then fL = i end; lL = i end end
      if fL > 0 then
        if focusIdx >= lL then if w[5] + 4 < w[6] then w[5] = w[5] + 1; lastPoll = 0 end
        else focusIdx = math.max(fL, focusIdx + 1) end; return false
      end
    end
    if focusIdx < n then focusIdx = focusIdx + 1 end
  elseif evk == EVT_VIRTUAL_PREV then
    if listAct then
      local fL, lL = 0, 0; for i = 1, n do if buttons[i].lst then if fL == 0 then fL = i end; lL = i end end
      if fL > 0 then
        if focusIdx <= fL then if w[5] > 0 then w[5] = w[5] - 1; lastPoll = 0 end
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
  w[1] = opts and opts.startup or false; w[2] = opts and opts.retPage or nil
  w[5], w[6], w[7], w[15] = 0, 0, (opts and opts.savedView) == true, {}
  listAct, modal, focusIdx, lastPoll, nextPg = false, nil, 1, 0, nil
  if S.bpWs == 2 then
    w[9] = 0
    nextPg = { page = "mb_ap", opts = { retPage = "mb_wifi", retOpts = { startup = w[1], retPage = w[2], savedView = w[7] } } }
    return
  end
  if opts and opts.joinSsid then w[9], w[10], w[11] = 1, opts.joinSsid, getTime()
  else w[9] = 0; w[8] = not w[7]; sendBp(0x02, w[7] and 1 or 0, 0) end
  M.push(0, 0x01, 0x10, 0)
end

local function run(event)
  if event == nil then return 2 end
  local now = getTime()
  poll(now)
  if event ~= 0 then
    if handleEvent(event) then return 1 end
  end
  if nextPg then local r = nextPg; nextPg = nil; return r end
  drawUI(now)
  if nextPg then local r = nextPg; nextPg = nil; return r end
  return 0
end

return { init = init, run = run }
