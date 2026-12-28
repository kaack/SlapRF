-- Standalone Monochrome Backpack Web Portal & Hotspot Page with On-Demand QR View (mb_ap.lua)
local M = ...
local S, lcd = M.S, lcd
local SML, FRC = SMLSIZE, FORCE or 0
local mf, ssub = math.floor, string.sub

local retPg, retOpts, wasAp, lP, fI, nP, qrMat, qrWs, bs = nil, nil, false, 0, 1, nil, nil, 0, {}

local function aB(fn)
  local i = #bs + 1; bs[i] = fn; return fI == i
end

local function closeQr(keepFoc)
  qrMat, qrWs = nil, 0
  fI = keepFoc and 2 or 1
  if collectgarbage then pcall(collectgarbage) end
end

local function openQr(isAp)
  local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/qr.lua", "bt")
  local qm = fn and fn()
  if not qm then return end
  local pay = isAp
    and qm.wifiPayload(S.bpSsid ~= "" and S.bpSsid or "SlapRF Link", "slaprflink")
    or ("http://" .. S.bpIp .. "/")
  qrMat, qrWs, qm, fn = qm.encode(pay), S.bpWs, nil, nil
  if collectgarbage then pcall(collectgarbage) end
end

local function sendBp(cmd, lbl)
  local t = getTime()
  local q = S.nextSeq; S.nextSeq = q % 250 + 1
  S.bpTx = { seq = q, cmd = cmd, a0 = 0, a1 = 0, left = 4, nextT = t + (M.push(q, cmd, 0, 0) and 35 or 3) }
  if lbl then M.toast(lbl, 120) end
  if playTone then playTone(1200, 35, 0) end
end

local function leave()
  closeQr(false)
  if retPg == "mb_boot" then
    if not S.hasConn and S.bpWs ~= 1 then nP = { page = "mb_wifi", opts = { startup = true } }
    else nP = { page = "mb_boot", opts = { skipSplash = true, step = 2 } } end
  elseif retPg then nP = { page = retPg, opts = retOpts }
  else nP = { page = "mb_wifi", opts = { startup = not S.hasConn } } end
end

local function poll(t)
  if crossfireTelemetryPop then
    for _ = 1, 12 do
      local c, d = crossfireTelemetryPop(); if not c then break end
      if c == 0x2D and d and #d >= 4 and d[3] == 0x53 then M.commonPkt(d[4], d) end
    end
  end
  if qrMat and (S.bpWs ~= qrWs or (qrWs == 1 and (S.bpIp == "" or S.bpIp == "0.0.0.0"))) then
    closeQr(false)
  end
  if wasAp and S.bpWs ~= 2 then wasAp, S.toast = false, nil; leave(); return end
  if not wasAp and S.bpWs == 2 then wasAp, S.toast = true, nil end
  if S.bpTx and t >= S.bpTx.nextT then
    local r = S.bpTx
    if r.left > 0 then
      if M.push(r.seq, r.cmd, r.a0, r.a1) then r.left, r.nextT = r.left - 1, t + 45 else r.nextT = t + 3 end
      return
    else S.bpTx = nil end
  end
  if S.bpWs == 2 then wasAp = true end
  if (t - lP) >= 35 then lP = t; M.push(0, 1, 0x10, 0) end
end

local function draw(t)
  bs = {}; lcd.clear()
  local LW = LCD_W; local mc = mf((LW - 24) / 5)
  if qrMat and not S.err then
    local N = qrMat.n
    local ox, oy = (LW - 64) + mf((64 - N * 2) / 2), mf((64 - N * 2) / 2)
    for r = 0, N - 1 do
      local c = 0
      while c < N do
        if qrMat.get(r, c) then
          local c0 = c; c = c + 1
          while c < N and qrMat.get(r, c) do c = c + 1 end
          lcd.drawFilledRectangle(ox + c0 * 2, oy + r * 2, (c - c0) * 2, 2, FRC)
        else c = c + 1 end
      end
    end
    if qrWs == 2 then
      local ss = S.bpSsid ~= "" and S.bpSsid or "SlapRF Link"
      local sfx = (ssub(ss, 1, 12) == "SlapRF Link ") and ssub(ss, 13) or (ss == "SlapRF Link" and S.bpId ~= "" and string.upper(S.bpId) or "")
      if sfx ~= "" then
        lcd.drawText(2, 11, "SlapRF Link", SML)
        lcd.drawText(2, 22, M.clip(sfx, 8), BOLD)
        lcd.drawText(2, 41, "slaprflink", SML)
      else
        lcd.drawText(2, 15, M.clip(ss, 12), SML)
        lcd.drawText(2, 33, "slaprflink", SML)
      end
    else
      lcd.drawText(2, 18, "WEB PORTAL", SML)
      lcd.drawText(#S.bpIp > 12 and 1 or 2, 32, S.bpIp, SML)
    end
    return
  end
  if S.bpWs == 2 then
    wasAp = true
    if fI < 1 or fI > 2 then fI = 1 end
    M.hdr(t, "HOTSPOT ON")
    lcd.drawText(2, 13, "SSID: " .. (S.bpSsid ~= "" and S.bpSsid or "SlapRF Link"), SML)
    lcd.drawText(2, 24, "Pass: slaprflink", SML)
    lcd.drawText(2, 35, "http://" .. ((S.bpIp ~= "" and S.bpIp ~= "0.0.0.0") and S.bpIp or "10.0.0.1"), SML)
    M.softkeys(aB,
      "TURN OFF", function() sendBp(0x0D, "Stopping hotspot...") end,
      "QR CODE", function() openQr(true) end)
  else
    local onW = (S.bpWs == 1 and S.bpIp ~= "" and S.bpIp ~= "0.0.0.0")
    M.hdr(t, "WEB PORTAL", onW and "WI-FI" or "OFFLINE")
    if onW then
      if fI < 1 or fI > 2 then fI = 1 end
      lcd.drawText(2, 13, S.bpId ~= "" and ("slaprf-link-" .. S.bpId .. ".local") or ("http://" .. S.bpIp), SML)
      lcd.drawText(2, 24, "IP: " .. S.bpIp, SML)
      lcd.drawText(2, 35, "Net: " .. M.clip(S.bpSsid ~= "" and S.bpSsid or "Connected", mc), SML)
      M.softkeys(aB,
        "HOTSPOT", function() sendBp(0x0E, "Starting hotspot...") end,
        "QR CODE", function() openQr(false) end)
    else
      fI = 1
      lcd.drawText(2, 13, "No Wi-Fi connected.", SML)
      lcd.drawText(2, 24, "Start Hotspot to open", SML)
      lcd.drawText(2, 35, "portal at 10.0.0.1", SML)
      M.softkeys(aB, "START HOTSPOT", function() sendBp(0x0E, "Starting hotspot...") end)
    end
  end
  if S.err then
    bs = {}; fI = 1; M.frame(4, 11, LW - 10, 49, S.err.title)
    lcd.drawText(8, 22, M.clip(S.err.msg or "", mc), SML)
    M.softkeys(aB, "DISMISS", function() S.err = nil; fI = 1 end, 1)
  end
end

return {
  init = function(o)
    retPg, retOpts = o and o.retPage or nil, o and o.retOpts or nil
    wasAp, lP, fI, nP = (S.bpWs == 2), 0, 1, nil
    closeQr(false)
    M.push(0, 1, 0x10, 0)
  end,
  run = function(e)
    if e == nil then return 2 end
    local t = getTime(); poll(t)
    if e ~= 0 then
      if S.err then if e == EVT_VIRTUAL_EXIT or e == EVT_VIRTUAL_ENTER then S.err, fI = nil, 1 end
      elseif qrMat then
        if e == EVT_VIRTUAL_EXIT or e == EVT_VIRTUAL_ENTER then closeQr(true) end
      elseif e == EVT_VIRTUAL_EXIT then
        if S.bpWs == 2 then return 1 end
        leave()
      elseif e == EVT_VIRTUAL_NEXT and fI < #bs then fI = fI + 1
      elseif e == EVT_VIRTUAL_PREV and fI > 1 then fI = fI - 1
      elseif e == EVT_VIRTUAL_ENTER and bs[fI] then bs[fI]() end
    end
    if nP then local r = nP; nP = nil; return r end
    draw(t)
    if nP then local r = nP; nP = nil; return r end
    return 0
  end,
}
