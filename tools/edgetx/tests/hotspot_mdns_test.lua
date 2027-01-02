-- Regression tests for:
--   1) Standalone qr.lua ISO/IEC 18004 Byte-mode ECC-L encoder (WIFI: V3 29x29 & URL V2 25x25 + escaping)
--   2) Unified 1:1 Color + Monochrome SCAN · SAVED · MORE Wi-Fi bar & zero Portal/mDNS clutter on Wi-Fi/Discovery
--   3) Titleless, no-X MORE popup menu (Hidden SSID, Server IP, Web Portal; RTN & Color backdrop dismissal)
--   4) Web Portal & Hotspot QR CODE UX (no BACK button, no "Scan QR" text, 1-LVGL-op .bmp cache on Color,
--      64px split QR view on Monochrome, and ENTER / RTN / touch dismissal)
--   5) Offline boot parity on Color & automatic mb_ap HOTSPOT ON routing on Monochrome

local function makeBpLinkFrame(ws, ipBytes, ssid, mac4, mac5, flags, ackSeq)
  local d = {}
  for i = 1, 49 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x10
  d[5] = ws or 0
  d[7] = (ipBytes and ipBytes[1]) or 0
  d[8] = (ipBytes and ipBytes[2]) or 0
  d[9] = (ipBytes and ipBytes[3]) or 0
  d[10] = (ipBytes and ipBytes[4]) or 0
  d[11] = flags or 0x80
  d[12] = ackSeq or 0
  local s = tostring(ssid or "")
  for i = 1, math.min(18, #s) do
    d[14 + i] = string.byte(s, i)
  end
  if mac4 ~= nil and mac5 ~= nil then
    d[47] = mac4
    d[48] = mac5
    d[49] = 0xA5
  end
  return { cmd = 0x2D, data = d }
end

local function makeBpWifiListFrame(ws, ssids, connIdx, ackSeq, offset, totalOverride)
  local off = offset or 0
  local d = {}
  for i = 1, 54 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x0F
  d[5] = ws or 1
  d[6] = 0x41 -- serverKnown + atomicJoin
  d[7] = ackSeq or 0
  d[8] = off
  d[9] = totalOverride or #ssids
  d[10] = 1 -- savedCount
  for s = 1, math.min(2, #ssids) do
    local base = 11 + (s - 1) * 22
    local isConn = ((off + s) == connIdx)
    d[base] = 0x01 + 0x02 + 0x04 + (isConn and 0x08 or 0)
    d[base + 1] = 52
    local nm = tostring(ssids[s] or "")
    for i = 1, math.min(20, #nm) do
      d[base + 1 + i] = string.byte(nm, i)
    end
  end
  return { cmd = 0x2D, data = d }
end

local function withMono128(fn)
  local origW, origH, origRGB = LCD_W, LCD_H, lcd.RGB
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local ok, err = pcall(fn)
  LCD_W, LCD_H, lcd.RGB = origW, origH, origRGB
  if not ok then error(err, 2) end
end

local function settleMono(app, n)
  local drawn = {}
  for _ = 1, (n or 5) do
    nowTick = nowTick + 6
    drawn = captureDrawText(function() app.run(0) end)
  end
  return drawn
end

local function findTxCmd(opcode)
  for i = #txLog, 1, -1 do
    local pkt = txLog[i] and txLog[i].data
    if txLog[i].cmd == 0x2D and pkt and pkt[3] == 0x53 and pkt[4] == 0x12 and pkt[6] == opcode then
      return pkt
    end
  end
  return nil
end

local function sawPollForPage(pageId)
  for i = 1, #txLog do
    local pkt = txLog[i] and txLog[i].data
    if txLog[i].cmd == 0x2D and pkt and pkt[3] == 0x53 and pkt[4] == 0x12 and pkt[6] == 0x01 and pkt[7] == pageId then
      return true
    end
  end
  return false
end

local function findHitbox(app, target)
  for _, b in ipairs(app.hitboxes()) do
    if b.target == target then return b end
  end
  return nil
end

local function assertNoScanText(drawn, ctxMsg)
  for _, s in ipairs(drawn) do
    local lo = string.lower(s)
    if string.find(lo, "scan qr", 1, true) or string.find(lo, "scan to", 1, true) or string.find(lo, "scan with", 1, true) then
      error((ctxMsg or "QR UX") .. ": forbidden Scan QR instruction found: " .. tostring(s), 2)
    end
  end
end

local function assertFinderPattern(mat, r0, c0, label)
  for dr = 0, 6 do
    for dc = 0, 6 do
      local want = (dr == 0 or dr == 6 or dc == 0 or dc == 6 or (dr >= 2 and dr <= 4 and dc >= 2 and dc <= 4))
      assertEq(mat.get(r0 + dr, c0 + dc), want, label .. " finder (" .. dr .. "," .. dc .. ")")
    end
  end
end

test("qr.lua encodes WIFI: (29x29 V3) and http://<ip>/ (25x25 V2) with valid ISO/IEC 18004 finder, timing, and dark modules", function()
  local qr = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/qr.lua", "bt"))()
  assertEq(qr.wifiPayload("SlapRF Link A4F2", "slaprflink"), "WIFI:S:SlapRF Link A4F2;T:WPA;P:slaprflink;H:false;;", "AOSP WIFI: URI")
  assertEq(qr.wifiPayload("Club;Net:2G", "a\\b,c"), "WIFI:S:Club\\;Net\\:2G;T:WPA;P:a\\\\b\\,c;H:false;;", "escapes WIFI: special chars")

  local mWifi = qr.encode(qr.wifiPayload("SlapRF Link A4F2", "slaprflink"))
  assertEq(mWifi.n, 29, "Hotspot WIFI: payload selects Version 3 (29x29)")
  assertFinderPattern(mWifi, 0, 0, "V3 TL")
  assertFinderPattern(mWifi, 0, 22, "V3 TR")
  assertFinderPattern(mWifi, 22, 0, "V3 BL")
  assertTrue(mWifi.get(21, 8), "V3 dark module at (N-8, 8)")
  assertTrue(mWifi.get(22, 22), "V3 alignment center at (22, 22)")

  local mUrl = qr.encode("http://192.168.1.42/")
  assertEq(mUrl.n, 25, "Portal IP URL selects Version 2 (25x25)")
  assertFinderPattern(mUrl, 0, 0, "V2 TL")
  assertFinderPattern(mUrl, 0, 18, "V2 TR")
  assertFinderPattern(mUrl, 18, 0, "V2 BL")
  assertTrue(mUrl.get(17, 8), "V2 dark module at (N-8, 8)")
  assertTrue(mUrl.get(18, 18), "V2 alignment center at (18, 18)")
end)

test("Color Wi-Fi SCAN · SAVED · MORE, titleless MORE popup, Offline/Connected Web Portal, and 1-LVGL-op .bmp QR overlay", function()
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ splashAlreadyShown = true })

  -- 1) Fresh offline boot opens Connect to Wi-Fi (1/3) directly with SCAN · SAVED (0) · MORE
  rxQueue[#rxQueue + 1] = makeBpLinkFrame(0, { 0, 0, 0, 0 }, "", 0x9B, 0x0D, 0x80)
  nowTick = nowTick + 25
  local offlineWifi = captureDrawText(function() boot.run(0, nil) end)
  assertContains(offlineWifi, "Connect to Wi-Fi (1/3)", "offline fresh boot opens Connect to Wi-Fi (1/3)")
  assertContains(offlineWifi, "SCAN", "primary Wi-Fi bar has SCAN")
  assertContains(offlineWifi, "SAVED (0)", "primary Wi-Fi bar has SAVED (0)")
  assertContains(offlineWifi, "MORE", "primary Wi-Fi bar has MORE")
  assertNotContains(offlineWifi, "slaprf-link-9b0d.local", "zero portal clutter on Wi-Fi screen")

  -- 1b) When Wi-Fi scan results arrive, WIFI_LIST container is pre-focused (NOT auto-entered!),
  --     so rolling wheel navigates top-level controls, ENTER enters list, and RTN exits list back to WIFI_LIST
  rxQueue[#rxQueue + 1] = makeBpWifiListFrame(0, { "TrackNet_2G", "ClubGuest" }, 0)
  nowTick = nowTick + 25
  local listPreFocused = captureDrawText(function() boot.run(0, nil) end)
  assertTrue(findHitbox(boot, "WIFI_LIST") ~= nil, "WIFI_LIST outer container hitbox registered when not entered")
  assertContains(listPreFocused, "Showing 1-2 of 2  |  ENTER list to scroll", "Wi-Fi screen pre-focuses list container instead of auto-entering")
  nowTick = nowTick + 5
  local enteredList = captureDrawText(function() boot.run(EVT_VIRTUAL_ENTER, nil) end)
  assertEq(findHitbox(boot, "WIFI_LIST"), nil, "WIFI_LIST outer container hidden once entered into list")
  assertContains(enteredList, "Showing 1-2 of 2  |  ENTER select  |  RTN exit list", "ENTER on WIFI_LIST enters into row navigation")
  nowTick = nowTick + 5
  local exitedList = captureDrawText(function() boot.run(EVT_VIRTUAL_EXIT, nil) end)
  assertTrue(findHitbox(boot, "WIFI_LIST") ~= nil, "RTN exits list back to WIFI_LIST outer container")
  assertContains(exitedList, "Showing 1-2 of 2  |  ENTER list to scroll", "RTN restores outer list focus without leaving Wi-Fi screen")

  -- 2) Tap MORE -> titleless, no-X popup with 3 options; backdrop tap and RTN both dismiss it
  local moreBtn = findHitbox(boot, "WIFI_MORE")
  assertTrue(moreBtn ~= nil, "WIFI_MORE button present")
  nowTick = nowTick + 5
  local morePopup = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = moreBtn.x + 20, y = moreBtn.y + 12 })
  end)
  assertContains(morePopup, "Hidden / Manual SSID", "MORE option 1")
  assertContains(morePopup, "SlapRF Server IP", "MORE option 2")
  assertContains(morePopup, "Backpack Web Portal", "MORE option 3")
  assertNotContains(morePopup, "X", "MORE popup has no X close button")

  nowTick = nowTick + 5
  local afterBackdrop = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = 20, y = 20 })
  end)
  assertNotContains(afterBackdrop, "Backpack Web Portal", "tapping backdrop dismisses MORE popup")

  moreBtn = findHitbox(boot, "WIFI_MORE")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = moreBtn.x + 20, y = moreBtn.y + 12 })
  nowTick = nowTick + 5
  local afterRtn = captureDrawText(function() boot.run(EVT_VIRTUAL_EXIT, nil) end)
  assertNotContains(afterRtn, "Backpack Web Portal", "RTN dismisses MORE popup without exiting Wi-Fi screen")

  -- 3) Offline Web Portal page: single full-width START HOTSPOT button, NO QR CODE button, NO BACK button!
  txLog = {}
  moreBtn = findHitbox(boot, "WIFI_MORE")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = moreBtn.x + 20, y = moreBtn.y + 12 })
  local portalBtn = findHitbox(boot, "WIFI_PORTAL")
  assertTrue(portalBtn ~= nil, "WIFI_PORTAL inside MORE")
  nowTick = nowTick + 5
  local offPortal = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = portalBtn.x + 20, y = portalBtn.y + 12 })
  end)
  assertEq(findTxCmd(0x0E), nil, "opening Web Portal must NOT auto-start Hotspot")
  assertContains(offPortal, "Backpack Web Portal", "Web Portal header")
  assertContains(offPortal, "OFFLINE", "Offline Web Portal status pill")
  assertContains(offPortal, "START HOTSPOT", "Offline Web Portal offers single START HOTSPOT")
  assertNotContains(offPortal, "QR CODE", "Offline Web Portal has no QR CODE button")
  assertNotContains(offPortal, "BACK", "Offline Web Portal has no BACK button")
  assertEq(findHitbox(boot, "PORTAL_QR"), nil, "Offline Web Portal registers no PORTAL_QR hitbox")

  -- Press ENTER on default-focused START HOTSPOT -> sends CMD_BP_START_AP (0x0E)
  txLog = {}
  nowTick = nowTick + 5
  boot.run(EVT_VIRTUAL_ENTER, nil)
  assertTrue(findTxCmd(0x0E) ~= nil, "START HOTSPOT sends CMD_BP_START_AP (0x0E)")

  -- 4) Hotspot ON (bpWifiState == 2): TURN OFF HOTSPOT + QR CODE (no BACK button), 1-LVGL-op .bmp QR overlay
  --    Verify Hotspot ON does NOT pre-warm _qr_cache.bmp on idle ticks (pre-warm is Web Portal only!)
  __HOST_SD_FILES["/SCRIPTS/TOOLS/SlapRF/_qr_cache.bmp"] = nil
  rxQueue[#rxQueue + 1] = makeBpLinkFrame(2, { 10, 0, 0, 1 }, "SlapRF Link 9B0D", 0x9B, 0x0D, 0x80)
  nowTick = nowTick + 25
  local apDrawn = captureDrawText(function() boot.run(0, nil) end)
  nowTick = nowTick + 5
  boot.run(0, nil)
  assertEq(__HOST_SD_FILES["/SCRIPTS/TOOLS/SlapRF/_qr_cache.bmp"], nil, "Hotspot screen must not pre-warm QR before tapping QR CODE")
  assertContains(apDrawn, "BACKPACK WI-FI HOTSPOT IS ON", "Hotspot screen shown")
  assertContains(apDrawn, "TURN OFF HOTSPOT", "Hotspot primary button")
  assertContains(apDrawn, "QR CODE", "Hotspot secondary button is QR CODE")
  assertNotContains(apDrawn, "BACK", "Hotspot has no BACK button")
  assertNoScanText(apDrawn, "Color Hotspot card")

  -- Tap AP_QR -> writes 148x148 24-bit .bmp, draws via lcd.drawBitmap within <= 135 LVGL ops, shows SSID subtitle
  local apQrBtn = findHitbox(boot, "AP_QR")
  assertTrue(apQrBtn ~= nil, "AP_QR button present")
  local bmpDraws, lvglOps = 0, 0
  local oBmp, oFill, oRect, oLine, oText = lcd.drawBitmap, lcd.drawFilledRectangle, lcd.drawRectangle, lcd.drawLine, lcd.drawText
  lcd.drawBitmap = function(b, x, y, s) bmpDraws = bmpDraws + 1; lvglOps = lvglOps + 1; return oBmp(b, x, y, s) end
  lcd.drawFilledRectangle = function(...) lvglOps = lvglOps + 1; return oFill(...) end
  lcd.drawRectangle = function(...) lvglOps = lvglOps + 4; return oRect(...) end
  lcd.drawLine = function(...) lvglOps = lvglOps + 1; return oLine(...) end
  lcd.drawText = function(...) lvglOps = lvglOps + 1; return oText(...) end
  nowTick = nowTick + 5
  local apQrDrawn = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = apQrBtn.x + 20, y = apQrBtn.y + 12 })
  end)
  lcd.drawBitmap, lcd.drawFilledRectangle, lcd.drawRectangle, lcd.drawLine, lcd.drawText = oBmp, oFill, oRect, oLine, oText
  assertTrue(bmpDraws >= 1, "Color QR overlay renders cached 24-bit .bmp via lcd.drawBitmap")
  assertTrue(lvglOps <= 135, "Color Hotspot QR frame stays well within 135 LVGL ops, got " .. tostring(lvglOps))
  assertTrue(__HOST_SD_FILES["/SCRIPTS/TOOLS/SlapRF/_qr_cache.bmp"] ~= nil, "wrote _qr_cache.bmp")
  assertContains(apQrDrawn, "SlapRF Link 9B0D", "Hotspot QR subtitle shows SSID")
  assertNotContains(apQrDrawn, "BACK", "QR overlay has no BACK button")
  assertNoScanText(apQrDrawn, "Color Hotspot QR modal")
  assertTrue(findHitbox(boot, "QR_DISMISS") ~= nil, "full-screen QR_DISMISS hitbox registered")

  -- RTN while Hotspot QR is open closes ONLY the QR overlay (does NOT exit the app!)
  nowTick = nowTick + 5
  local exitRes = boot.run(EVT_VIRTUAL_EXIT, nil)
  assertEq(exitRes, 0, "RTN on Hotspot QR overlay must dismiss overlay rather than exiting app")
  assertEq(findHitbox(boot, "QR_DISMISS"), nil, "QR_DISMISS cleared after RTN")

  -- Re-open via jog wheel (NEXT -> QR CODE -> ENTER) and dismiss via ENTER, then touch tap!
  nowTick = nowTick + 5
  boot.run(EVT_VIRTUAL_ENTER, nil) -- focus restored to AP_QR (button 2) -> re-opens QR!
  assertTrue(findHitbox(boot, "QR_DISMISS") ~= nil, "re-opened Hotspot QR via ENTER")
  nowTick = nowTick + 5
  boot.run(EVT_VIRTUAL_ENTER, nil) -- ENTER dismisses QR!
  assertEq(findHitbox(boot, "QR_DISMISS"), nil, "ENTER dismissed Hotspot QR")

  -- Roll PREV back to TURN OFF HOTSPOT (button 1) and press ENTER -> sends CMD_BP_STOP_AP (0x0D)
  txLog = {}
  nowTick = nowTick + 5
  boot.run(EVT_VIRTUAL_PREV, nil)
  nowTick = nowTick + 5
  boot.run(EVT_VIRTUAL_ENTER, nil)
  assertTrue(findTxCmd(0x0D) ~= nil, "TURN OFF HOTSPOT sends CMD_BP_STOP_AP (0x0D)")

  -- 5) Connected Web Portal: START HOTSPOT + QR CODE (no BACK button), idle pre-warms Portal QR once so PORTAL_QR tap does 0 loadScript calls!
  __HOST_SD_FILES["/SCRIPTS/TOOLS/SlapRF/_qr_cache.bmp"] = nil
  rxQueue[#rxQueue + 1] = makeBpLinkFrame(1, { 192, 168, 1, 42 }, "TrackNet_2G", 0x9B, 0x0D, 0x81)
  rxQueue[#rxQueue + 1] = makeBpWifiListFrame(1, { "TrackNet_2G", "ClubGuest" }, 1)
  nowTick = nowTick + 25
  boot.run(0, nil)
  nowTick = nowTick + 5
  boot.run(0, nil)
  assertEq(__HOST_SD_FILES["/SCRIPTS/TOOLS/SlapRF/_qr_cache.bmp"], nil, "Wi-Fi scan list must not pre-warm QR")
  moreBtn = findHitbox(boot, "WIFI_MORE")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = moreBtn.x + 20, y = moreBtn.y + 12 })
  portalBtn = findHitbox(boot, "WIFI_PORTAL")
  nowTick = nowTick + 5
  local onPortal = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = portalBtn.x + 20, y = portalBtn.y + 12 })
  end)
  assertEq(__HOST_SD_FILES["/SCRIPTS/TOOLS/SlapRF/_qr_cache.bmp"], nil, "Opening Web Portal renders immediately without blocking on QR prewarm")
  -- First idle tick on Connected Web Portal pre-warms _qr_cache.bmp + SDRAM bitmap
  nowTick = nowTick + 5
  boot.run(0, nil)
  assertTrue(__HOST_SD_FILES["/SCRIPTS/TOOLS/SlapRF/_qr_cache.bmp"] ~= nil, "Idle tick on Connected Web Portal pre-warms _qr_cache.bmp")
  assertContains(onPortal, "ON WI-FI", "Connected Web Portal pill")
  assertContains(onPortal, "http://slaprf-link-9b0d.local", "Connected Web Portal shows mDNS")
  assertContains(onPortal, "http://192.168.1.42", "Connected Web Portal shows Radio IP URL")
  assertContains(onPortal, "START HOTSPOT", "Connected Web Portal primary button")
  assertContains(onPortal, "QR CODE", "Connected Web Portal secondary button is QR CODE")
  assertNotContains(onPortal, "BACK", "Connected Web Portal has no BACK button")
  assertNoScanText(onPortal, "Color Connected Web Portal")

  local pQrBtn = findHitbox(boot, "PORTAL_QR")
  assertTrue(pQrBtn ~= nil, "PORTAL_QR hitbox present")
  local qrLoadsOnClick = 0
  local origLS = loadScript
  loadScript = function(path, mode)
    if string.find(tostring(path), "qr%.lua") then qrLoadsOnClick = qrLoadsOnClick + 1 end
    return origLS(path, mode)
  end
  nowTick = nowTick + 5
  local portalQrDrawn = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = pQrBtn.x + 20, y = pQrBtn.y + 12 })
  end)
  loadScript = origLS
  assertEq(qrLoadsOnClick, 0, "Pre-warmed PORTAL_QR tap hits SDRAM cache with zero loadScript calls")
  assertContains(portalQrDrawn, "http://192.168.1.42", "Portal QR subtitle shows http://<bpIp>")
  assertNoScanText(portalQrDrawn, "Color Portal QR modal")

  -- Tap anywhere on screen (QR_DISMISS) closes Portal QR overlay; RTN returns from Web Portal to Wi-Fi list
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = 30, y = 30 })
  assertEq(findHitbox(boot, "QR_DISMISS"), nil, "touch tap dismisses Portal QR overlay")
  nowTick = nowTick + 5
  local backToWifi = captureDrawText(function() boot.run(EVT_VIRTUAL_EXIT, nil) end)
  assertContains(backToWifi, "Connect to Wi-Fi (1/3)", "RTN from Web Portal returns to Wi-Fi screen")
end)

test("Color session apps propagate bpMdns into Web Portal, support Hotspot QR + RTN dismiss, and preempt CONNECTION LOST", function()
  local apps = { "pp_color", "rp_color", "pd_color", "rd_color" }
  for _, appName in ipairs(apps) do
    txLog = {}
    rxQueue = {}
    local app = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/" .. appName .. ".lua"))(prim, netUi)
    app.init({
      unified = true, skipSplash = true, skipWizard = true, canDirect = true,
      mySlot = 1, myName = "OneEye",
      bpMdns = "slaprf-link-a13f.local", bpIp = "192.168.4.15", bpSsid = "RaceVenue_2G", bpWifiState = 1,
    })
    nowTick = nowTick + 25
    app.run(0, nil)

    txLog = {}
    nowTick = nowTick + 450
    local offDrawn = captureDrawText(function() app.run(0, nil) end)
    assertContains(offDrawn, "CONNECTION LOST", appName .. " shows CONNECTION LOST before Hotspot is detected")
    nowTick = nowTick + 40
    app.run(0, nil)
    nowTick = nowTick + 40
    app.run(0, nil)
    assertTrue(sawPollForPage(0x10), appName .. " polls PAGE_BP_LINK (0x10) while offline")

    -- Open Wi-Fi -> MORE -> Web Portal -> verify QR CODE button & no BACK button
    nowTick = nowTick + 10
    app.run(EVT_VIRTUAL_ENTER, nil)
    local moreBtn = findHitbox(app, "WIFI_MORE")
    nowTick = nowTick + 5
    app.run(EVT_TOUCH_TAP, { x = moreBtn.x + 20, y = moreBtn.y + 12 })
    local portalBtn = findHitbox(app, "WIFI_PORTAL")
    nowTick = nowTick + 5
    local portalDrawn = captureDrawText(function()
      app.run(EVT_TOUCH_TAP, { x = portalBtn.x + 20, y = portalBtn.y + 12 })
    end)
    assertContains(portalDrawn, "http://slaprf-link-a13f.local", appName .. " Web Portal shows propagated mDNS")
    assertContains(portalDrawn, "QR CODE", appName .. " Connected Web Portal has QR CODE button")
    assertNotContains(portalDrawn, "BACK", appName .. " Web Portal has no BACK button")

    -- Close Portal & Wi-Fi, inject Hotspot (bpWifiState == 2), open Hotspot QR via wheel, dismiss via RTN, then stop AP
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_EXIT, nil)
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_EXIT, nil)
    rxQueue[#rxQueue + 1] = makeBpLinkFrame(2, { 10, 0, 0, 1 }, "SlapRF Link A13F", 0xA1, 0x3F, 0x80)
    nowTick = nowTick + 25
    local apScreen = captureDrawText(function() app.run(0, nil) end)
    assertContains(apScreen, "TURN OFF HOTSPOT", appName .. " Hotspot TURN OFF HOTSPOT button")
    assertContains(apScreen, "QR CODE", appName .. " Hotspot QR CODE button")

    -- Wheel NEXT to QR CODE -> ENTER opens QR -> RTN dismisses QR (must return 0, NOT 1!)
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_NEXT, nil)
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_ENTER, nil)
    assertTrue(findHitbox(app, "QR_DISMISS") ~= nil, appName .. " opened Hotspot QR via jog wheel")
    nowTick = nowTick + 5
    assertEq(app.run(EVT_VIRTUAL_EXIT, nil), 0, appName .. " RTN closes Hotspot QR without exiting app")
    assertEq(findHitbox(app, "QR_DISMISS"), nil, appName .. " Hotspot QR closed")

    -- Wheel PREV back to TURN OFF HOTSPOT -> ENTER sends 0x0D
    txLog = {}
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_PREV, nil)
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_ENTER, nil)
    assertTrue(findTxCmd(0x0D) ~= nil, appName .. " sends CMD_BP_STOP_AP (0x0D)")
  end
end)

test("Monochrome 128x64 mb_ap Web Portal & Hotspot QR CODE split view (no BACK button, no Scan text, ENTER/RTN dismiss)", function()
  withMono128(function()
    local app = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua", "btx"))()
    app.init({ skipSplash = true, splashDone = true })
    settleMono(app, 5) -- mb_wifi

    -- 1) 4 visible Wi-Fi rows + SCAN · SAVED · MORE -> MORE -> WEB PORTAL (Connected)
    rxQueue[#rxQueue + 1] = makeBpLinkFrame(1, { 192, 168, 1, 42 }, "TrackNet_1", 0x9B, 0x0D, 0x81)
    rxQueue[#rxQueue + 1] = makeBpWifiListFrame(1, { "TrackNet_1", "TrackNet_2" }, 1, 0, 0, 4)
    rxQueue[#rxQueue + 1] = makeBpWifiListFrame(1, { "TrackNet_3", "TrackNet_4" }, 1, 0, 2, 4)
    local wifiDrawn = settleMono(app, 2)
    assertContains(wifiDrawn, "TrackNet_4", "all 4 rows visible on 128x64 mb_wifi")

    for _ = 1, 3 do nowTick = nowTick + 5; app.run(EVT_VIRTUAL_NEXT) end -- MORE
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_ENTER) -- open MORE
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_NEXT)  -- SERVER IP
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_NEXT)  -- WEB PORTAL
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_ENTER)
    local portalConn = settleMono(app, 5)
    assertContains(portalConn, "WEB PORTAL", "mb_ap Web Portal header")
    assertContains(portalConn, "WI-FI", "mb_ap Connected badge")
    assertContains(portalConn, "slaprf-link-9b0d.local", "mb_ap Connected mDNS")
    assertContains(portalConn, "HOTSPOT", "mb_ap Connected softkey 1 is HOTSPOT")
    assertContains(portalConn, "QR CODE", "mb_ap Connected softkey 2 is QR CODE")
    assertNotContains(portalConn, "BACK", "mb_ap Connected has no BACK softkey")
    assertNoScanText(portalConn, "Mono Connected Web Portal")

    -- Roll NEXT to QR CODE -> press ENTER -> 64px split QR view (WEB PORTAL + 192.168.1.42 on left, 2x2 QR in x=64..127)
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_NEXT)
    local qrRects = 0
    local minQrX = 999
    local oFill = lcd.drawFilledRectangle
    lcd.drawFilledRectangle = function(x, y, w, h, fl)
      if h == 2 and x >= 64 then
        qrRects = qrRects + 1
        if x < minQrX then minQrX = x end
      end
      return oFill(x, y, w, h, fl)
    end
    nowTick = nowTick + 5
    local pQrDrawn = captureDrawText(function() app.run(EVT_VIRTUAL_ENTER) end)
    lcd.drawFilledRectangle = oFill
    assertTrue(qrRects > 40, "Mono Portal QR renders 2x2 run-length modules in right 64x64 pane")
    assertTrue(minQrX >= 64, "Mono QR modules stay inside right half x >= 64")
    assertContains(pQrDrawn, "WEB PORTAL", "Mono Portal QR left line 1")
    assertContains(pQrDrawn, "192.168.1.42", "Mono Portal QR left line 2")
    assertNotContains(pQrDrawn, "QR CODE", "no bottom softkeys while Mono QR view is open")
    assertNoScanText(pQrDrawn, "Mono Portal QR view")

    -- Dismiss Portal QR via RTN -> back on WEB PORTAL card
    nowTick = nowTick + 5
    local afterPortalQr = captureDrawText(function() app.run(EVT_VIRTUAL_EXIT) end)
    assertContains(afterPortalQr, "HOTSPOT", "RTN from Mono QR returns to mb_ap card")
    assertContains(afterPortalQr, "QR CODE", "QR CODE softkey visible again after RTN")

    -- 2) Offline Web Portal: single START HOTSPOT softkey, NO QR CODE, NO BACK
    rxQueue[#rxQueue + 1] = makeBpLinkFrame(0, { 0, 0, 0, 0 }, "", 0x9B, 0x0D, 0x80)
    local portalOff = settleMono(app, 2)
    assertContains(portalOff, "OFFLINE", "mb_ap Offline badge")
    assertContains(portalOff, "START HOTSPOT", "mb_ap Offline single softkey")
    assertNotContains(portalOff, "QR CODE", "mb_ap Offline has no QR CODE softkey")
    assertNotContains(portalOff, "BACK", "mb_ap Offline has no BACK softkey")

    -- Press ENTER on START HOTSPOT -> 0x0E -> HOTSPOT ON shows TURN OFF + QR CODE (no BACK)
    txLog = {}
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_ENTER)
    assertTrue(findTxCmd(0x0E) ~= nil, "Mono START HOTSPOT sends CMD_BP_START_AP (0x0E)")

    rxQueue[#rxQueue + 1] = makeBpLinkFrame(2, { 10, 0, 0, 1 }, "SlapRF Link 9B0D", 0x9B, 0x0D, 0x80)
    local hotOn = settleMono(app, 2)
    assertContains(hotOn, "HOTSPOT ON", "mb_ap HOTSPOT ON header")
    assertContains(hotOn, "TURN OFF", "mb_ap Hotspot softkey 1 is TURN OFF")
    assertContains(hotOn, "QR CODE", "mb_ap Hotspot softkey 2 is QR CODE")
    assertNotContains(hotOn, "BACK", "mb_ap Hotspot has no BACK softkey")

    -- Open Hotspot QR -> left side shows SlapRF Link / 9B0D / slaprflink, ENTER dismisses back to HOTSPOT ON
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_NEXT) -- QR CODE
    nowTick = nowTick + 5
    local hotQr = captureDrawText(function() app.run(EVT_VIRTUAL_ENTER) end)
    assertContains(hotQr, "SlapRF Link", "Mono Hotspot QR line 1")
    assertContains(hotQr, "9B0D", "Mono Hotspot QR line 2 (4-hex suffix)")
    assertContains(hotQr, "slaprflink", "Mono Hotspot QR line 3 (password)")
    assertNoScanText(hotQr, "Mono Hotspot QR view")

    -- ENTER dismisses Hotspot QR, PREV selects TURN OFF, ENTER sends 0x0D -> returns to mb_wifi
    nowTick = nowTick + 5
    local backHotCard = captureDrawText(function() app.run(EVT_VIRTUAL_ENTER) end)
    assertContains(backHotCard, "HOTSPOT ON", "ENTER dismisses Mono Hotspot QR back to HOTSPOT ON card")
    txLog = {}
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_PREV) -- TURN OFF
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_ENTER)
    local stopPkt = findTxCmd(0x0D)
    assertTrue(stopPkt ~= nil, "Mono TURN OFF sends CMD_BP_STOP_AP (0x0D)")
    rxQueue[#rxQueue + 1] = makeBpLinkFrame(1, { 192, 168, 1, 88 }, "PitNet", 0x9B, 0x0D, 0x81, stopPkt[5])
    local backWifi = settleMono(app, 6)
    assertContains(backWifi, "JOIN WI-FI", "returns to mb_wifi after turning off Hotspot")
  end)
end)

test("Monochrome 128x64 auto-routes to mb_ap HOTSPOT ON from mb_boot and in-session pages when S.bpWs == 2", function()
  withMono128(function()
    local bootApp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua", "btx"))()
    bootApp.init({ page = "mb_boot" })
    settleMono(bootApp, 4)
    rxQueue[#rxQueue + 1] = makeBpLinkFrame(2, { 10, 0, 0, 1 }, "SlapRF Link 9B0D", 0x9B, 0x0D, 0x80)
    local apDrawn = settleMono(bootApp, 6)
    assertContains(apDrawn, "HOTSPOT ON", "mb_boot immediately auto-routes to mb_ap HOTSPOT ON on S.bpWs == 2")
    assertContains(apDrawn, "TURN OFF", "Boot Hotspot shows TURN OFF softkey")
    assertContains(apDrawn, "QR CODE", "Boot Hotspot shows QR CODE softkey")

    txLog = {}
    rxQueue = {}
    local sessApp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua", "btx"))()
    sessApp.init({ page = "mrd_run", app = "rd", mySlot = 1, myName = "OneEye", canDirect = true })
    settleMono(sessApp, 5)

    txLog = {}
    nowTick = nowTick + 450
    sessApp.run(0)
    nowTick = nowTick + 60
    sessApp.run(0)
    nowTick = nowTick + 60
    sessApp.run(0)
    assertTrue(sawPollForPage(0x10), "Monochrome offline session polls PAGE_BP_LINK (0x10)")

    rxQueue[#rxQueue + 1] = makeBpLinkFrame(2, { 10, 0, 0, 1 }, "SlapRF Link 4E2A", 0x4E, 0x2A, 0x80)
    local midAp = settleMono(sessApp, 6)
    assertContains(midAp, "HOTSPOT ON", "In-session Monochrome preempts CONNECTION LOST with mb_ap HOTSPOT ON")

    txLog = {}
    nowTick = nowTick + 10
    sessApp.run(EVT_VIRTUAL_ENTER)
    local stopPkt = findTxCmd(0x0D)
    assertTrue(stopPkt ~= nil, "In-session Monochrome Hotspot ENTER sends CMD_BP_STOP_AP (0x0D)")

    rxQueue[#rxQueue + 1] = makeBpLinkFrame(1, { 192, 168, 1, 55 }, "TrackNet_2G", 0x4E, 0x2A, 0x81, stopPkt[5])
    settleMono(sessApp, 6)
    local rPkt = {}
    for i = 1, 56 do rPkt[i] = 0 end
    rPkt[1], rPkt[2], rPkt[3], rPkt[4] = 0xEA, 0xCE, 0x53, 0x11
    rPkt[5] = 0x01; rPkt[6] = 1
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = rPkt }
    local returned = settleMono(sessApp, 2)
    assertNotContains(returned, "HOTSPOT ON", "Exits HOTSPOT ON once S.bpWs leaves 2")
    assertContains(returned, "START", "Returns cleanly back to interrupted mrd_run session page")
  end)
end)

test("Color and Monochrome SET IP only pre-fills manual host (flag 0x20), clears without resurrecting stale IP, and retries busy CRSF slot", function()
  local function makeBpLinkWithSrv(ws, ipBytes, ssid, flags, ackSeq, srvBytes)
    local pkt = makeBpLinkFrame(ws, ipBytes, ssid, 0x97, 0x27, flags, ackSeq)
    if srvBytes then
      pkt.data[33] = srvBytes[1] or 0
      pkt.data[34] = srvBytes[2] or 0
      pkt.data[35] = srvBytes[3] or 0
      pkt.data[36] = srvBytes[4] or 0
      pkt.data[37] = 0x9A -- 8090 & 0xFF
      pkt.data[38] = 0x1F -- 8090 >> 8
    end
    return pkt
  end

  -- 1) Color: MORE -> SlapRF Server IP opens 2-option submenu (Auto Discover / Manual IP);
  --    auto-discovered IP (flag 0x20 clear) must NOT pre-fill Manual IP keyboard
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ splashAlreadyShown = true })
  rxQueue[#rxQueue + 1] = makeBpLinkWithSrv(0, { 192, 168, 10, 115 }, "racetimer", 0x80, 0, { 192, 168, 10, 5 })
  nowTick = nowTick + 25
  boot.run(0, nil)

  local moreBtn = findHitbox(boot, "WIFI_MORE")
  assertTrue(moreBtn ~= nil, "Color WIFI_MORE present")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = moreBtn.x + 20, y = moreBtn.y + 12 })
  local srvBtn = findHitbox(boot, "WIFI_SERVER_IP")
  assertTrue(srvBtn ~= nil, "Color WIFI_SERVER_IP present")
  nowTick = nowTick + 5
  local srvMenuDrawn = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = srvBtn.x + 20, y = srvBtn.y + 12 })
  end)
  assertContains(srvMenuDrawn, "Auto Discover", "Color Server IP submenu shows Auto Discover")
  assertContains(srvMenuDrawn, "Manual IP", "Color Server IP submenu shows Manual IP")

  -- RTN from Server IP submenu returns to MORE
  nowTick = nowTick + 5
  local backToMore = captureDrawText(function() boot.run(EVT_VIRTUAL_EXIT, nil) end)
  assertContains(backToMore, "SlapRF Server IP", "RTN from Server IP submenu returns to MORE")
  srvBtn = findHitbox(boot, "WIFI_SERVER_IP")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = srvBtn.x + 20, y = srvBtn.y + 12 })

  local manBtn = findHitbox(boot, "WIFI_SRV_MANUAL")
  assertTrue(manBtn ~= nil, "Color WIFI_SRV_MANUAL present")
  nowTick = nowTick + 5
  local autoKbDrawn = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = manBtn.x + 20, y = manBtn.y + 12 })
  end)
  assertNotContains(autoKbDrawn, "192.168.10.5", "Auto-discovered IP (no 0x20 flag) must not pre-fill Color SERVER IP keyboard")
  nowTick = nowTick + 5
  boot.run(EVT_VIRTUAL_EXIT, nil)

  -- 2) Color: manual IP (flag 0x20 set) DOES pre-fill Manual IP, and 1-click Auto Discover clears without opening keyboard
  rxQueue[#rxQueue + 1] = makeBpLinkWithSrv(0, { 192, 168, 10, 115 }, "racetimer", 0xA0, 0, { 192, 168, 10, 5 })
  nowTick = nowTick + 25
  boot.run(0, nil)
  moreBtn = findHitbox(boot, "WIFI_MORE")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = moreBtn.x + 20, y = moreBtn.y + 12 })
  srvBtn = findHitbox(boot, "WIFI_SERVER_IP")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = srvBtn.x + 20, y = srvBtn.y + 12 })
  manBtn = findHitbox(boot, "WIFI_SRV_MANUAL")
  nowTick = nowTick + 5
  local manKbDrawn = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = manBtn.x + 20, y = manBtn.y + 12 })
  end)
  assertContains(manKbDrawn, "192.168.10.5", "Manual IP (0x20 flag set) pre-fills Color SERVER IP keyboard")
  nowTick = nowTick + 5
  boot.run(EVT_VIRTUAL_EXIT, nil)

  -- 1-click Auto Discover inside MORE -> SlapRF Server IP
  txLog = {}
  moreBtn = findHitbox(boot, "WIFI_MORE")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = moreBtn.x + 20, y = moreBtn.y + 12 })
  srvBtn = findHitbox(boot, "WIFI_SERVER_IP")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = srvBtn.x + 20, y = srvBtn.y + 12 })
  local autoSrvBtn = findHitbox(boot, "WIFI_SRV_AUTO")
  assertTrue(autoSrvBtn ~= nil, "Color WIFI_SRV_AUTO button present")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = autoSrvBtn.x + 20, y = autoSrvBtn.y + 12 })
  local clrCmd = findTxCmd(0x08)
  assertTrue(clrCmd ~= nil and clrCmd[7] == 1, "Auto Discover sends CMD_BP_SET_SERVER_IP (0x08, arg0=1)")

  -- Inject stale pre-ACK 0x10 packet still carrying 0xA0 + 192.168.10.5 (ackSeq=0 != clrCmd[5])
  rxQueue[#rxQueue + 1] = makeBpLinkWithSrv(0, { 192, 168, 10, 115 }, "racetimer", 0xA0, 0, { 192, 168, 10, 5 })
  nowTick = nowTick + 25
  boot.run(0, nil)
  moreBtn = findHitbox(boot, "WIFI_MORE")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = moreBtn.x + 20, y = moreBtn.y + 12 })
  srvBtn = findHitbox(boot, "WIFI_SERVER_IP")
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = srvBtn.x + 20, y = srvBtn.y + 12 })
  manBtn = findHitbox(boot, "WIFI_SRV_MANUAL")
  nowTick = nowTick + 5
  local afterClrDrawn = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = manBtn.x + 20, y = manBtn.y + 12 })
  end)
  assertNotContains(afterClrDrawn, "192.168.10.5", "Cleared manual IP must not reappear before backpack ACK")

  -- 3) Monochrome 128x64: MORE -> SERVER IP shows AUTO DISCOVER / MANUAL IP submenu, and mb_kb SET IP clear retries on busy CRSF slot
  withMono128(function()
    txLog = {}
    rxQueue = {}
    local app = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua", "btx"))()
    app.init({ skipSplash = true, splashDone = true })
    settleMono(app, 5) -- mb_wifi (startup)

    -- Feed connected Wi-Fi list + manual IP 0x10 frame
    rxQueue[#rxQueue + 1] = makeBpLinkWithSrv(1, { 192, 168, 10, 115 }, "racetimer", 0xA0, 0, { 192, 168, 10, 5 })
    rxQueue[#rxQueue + 1] = makeBpWifiListFrame(1, { "racetimer" }, 1)
    settleMono(app, 4)

    -- Open MORE -> SERVER IP -> verify AUTO DISCOVER & MANUAL IP options + RTN back to MORE + 1-click AUTO DISCOVER
    for _ = 1, 3 do nowTick = nowTick + 5; app.run(EVT_VIRTUAL_NEXT) end -- focus MORE
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_ENTER) -- open MORE
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_NEXT)  -- focus SERVER IP
    nowTick = nowTick + 5
    local monoSrvMenu = captureDrawText(function() app.run(EVT_VIRTUAL_ENTER) end)
    assertContains(monoSrvMenu, "AUTO DISCOVER", "Monochrome SERVER IP submenu shows AUTO DISCOVER")
    assertContains(monoSrvMenu, "MANUAL IP", "Monochrome SERVER IP submenu shows MANUAL IP")

    -- RTN from SERVER IP submenu returns to MORE
    nowTick = nowTick + 5
    local monoBackMore = captureDrawText(function() app.run(EVT_VIRTUAL_EXIT) end)
    assertContains(monoBackMore, "SERVER IP", "Monochrome RTN from SERVER IP submenu returns to MORE")
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_ENTER) -- re-enter SERVER IP submenu
    txLog = {}
    nowTick = nowTick + 5; app.run(EVT_VIRTUAL_ENTER) -- select AUTO DISCOVER
    local monoAutoCmd = findTxCmd(0x08)
    assertTrue(monoAutoCmd ~= nil and monoAutoCmd[7] == 1, "Monochrome 1-click AUTO DISCOVER sends 0x08, arg0=1")
    rxQueue[#rxQueue + 1] = makeBpLinkWithSrv(1, { 192, 168, 10, 115 }, "racetimer", 0x80, monoAutoCmd[5], { 0, 0, 0, 0 })
    settleMono(app, 2)

    -- Re-inject manual IP 0x10 frame, then select the already-connected row 1 (focus back to list container) to enter mb_boot DISCOVERING
    rxQueue[#rxQueue + 1] = makeBpLinkWithSrv(1, { 192, 168, 10, 115 }, "racetimer", 0xA0, 0, { 192, 168, 10, 5 })
    settleMono(app, 2)
    for _ = 1, 3 do nowTick = nowTick + 5; app.run(EVT_VIRTUAL_PREV) end -- focus list container (idx 1)
    app.run(EVT_VIRTUAL_ENTER) -- enter list container
    app.run(EVT_VIRTUAL_ENTER) -- pick connected row 1 -> doneWifi() -> mb_boot (S.hasConn == false -> DISCOVERING)
    local discDrawn = settleMono(app, 5)
    assertContains(discDrawn, "SET IP", "Monochrome DISCOVERING shows SET IP softkey")

    -- Focus SET IP (button 2) and press ENTER -> opens mb_kb pre-filled with 192.168.10.5
    app.run(EVT_VIRTUAL_NEXT)
    app.run(EVT_VIRTUAL_ENTER)
    settleMono(app, 4)

    -- Move focus to Backspace (key 28) and delete all 12 chars of "192.168.10.5"
    for _ = 1, 27 do app.run(EVT_VIRTUAL_NEXT) end
    for _ = 1, 14 do app.run(EVT_VIRTUAL_ENTER) end

    -- Simulate CRSF TX slot busy on the very first 0x08 push!
    local origPush = crossfireTelemetryPush
    local blockedOnce = false
    txLog = {}
    crossfireTelemetryPush = function(cmd, data)
      if cmd == 0x2D and data and data[6] == 0x08 and not blockedOnce then
        blockedOnce = true
        return false
      end
      return origPush(cmd, data)
    end

    -- Long-press ENTER jumps focus to ENTER key (34), then ENTER submits empty IP (Auto LAN)
    app.run(EVT_VIRTUAL_ENTER_LONG)
    nowTick = nowTick + 160
    app.run(EVT_VIRTUAL_ENTER)
    assertTrue(blockedOnce, "Simulated busy CRSF TX slot rejected initial 0x08 push")
    assertEq(findTxCmd(0x08), nil, "Initial 0x08 push was rejected as expected")

    -- Inject a stale pre-ACK 0x10 frame while retry is pending, then advance ticks so mb_kb retries 0x08
    rxQueue[#rxQueue + 1] = makeBpLinkWithSrv(1, { 192, 168, 10, 115 }, "racetimer", 0xA0, 0, { 192, 168, 10, 5 })
    settleMono(app, 3)
    crossfireTelemetryPush = origPush

    local retried = findTxCmd(0x08)
    assertTrue(retried ~= nil and retried[7] == 1, "mb_kb retried CMD_BP_SET_SERVER_IP (0x08, arg0=1) after busy CRSF tick")

    -- Backpack ACKs with cleared 0x20 flag and zeroed server IP -> mb_kb returns to mb_boot DISCOVERING
    rxQueue[#rxQueue + 1] = makeBpLinkWithSrv(1, { 192, 168, 10, 115 }, "racetimer", 0x80, retried[5], { 0, 0, 0, 0 })
    local backDisc = settleMono(app, 5)
    assertContains(backDisc, "Searching SlapRF...", "Returned cleanly to DISCOVERING after backpack ACK")
    assertContains(backDisc, "SET IP", "SET IP softkey visible on DISCOVERING after return")

    -- Reopen SET IP and confirm the top input bar is completely empty (no '1'/'9'/'2' drawn at y=4)
    app.run(EVT_VIRTUAL_NEXT)
    app.run(EVT_VIRTUAL_ENTER)
    settleMono(app, 3)
    local topBarChars = {}
    local origDrawText = lcd.drawText
    lcd.drawText = function(x, y, txt, flags)
      if y == 4 and txt ~= "ENTER" then topBarChars[#topBarChars + 1] = txt end
      return origDrawText(x, y, txt, flags)
    end
    nowTick = nowTick + 6
    app.run(0)
    lcd.drawText = origDrawText
    assertEq(#topBarChars, 0, "Reopened Monochrome SET IP input bar must stay empty after deleting IP")
  end)

  -- 4) Regression: Auto Discover / MORE / Server IP never throws 'attempt to compare number with nil'
  --    when focusIdx/toastUntil/total/lastBpTick are nil, when driven purely via jog wheel ENTER,
  --    or when a stale pre-0.1.1 Monochrome S.bpTx table ({ seq = ..., nextT = ... }) is present.
  do
    local nilFocus = nil
    local btns = {}
    local wm = {
      open = true, moreOpen = true, srvIpOpen = false,
      rows = { { present = false, ssid = "" }, { present = false, ssid = "" } },
    }
    local kb = { mode = nil, text = "", layer = 1 }
    local sentAuto = 0
    local mockCtx = {
      prim = prim,
      wifiMgr = wm,
      C = {
        BG = 0, SURF = 1, SURF2 = 2, SURF3 = 3, BORDER = 4, BORD_HI = 5, BORD_SEC = 6,
        TEXT = 7, TEXT2 = 8, MUTED = 9, ACCENT = 10, ACC_BG = 11, ACC_BORD = 12,
        GOOD = 13, GOOD_BG = 14, GOOD_BORD = 15, WARN = 16, WARN_BG = 17, BAD = 18, BAD_BG = 19, BAD_BORD = 20,
      },
      appTitle = "SlapRF", srvLabel = "3. Server", discoverTitle = "DISC", discoverSub = "SUB", discoverFooter = "FOOT",
      drawBox = function() end, drawPill = function() end, drawDotsPill = function() end,
      clipStr = function(s) return tostring(s or "") end,
      addBtn = function(x, y, w, h, lbl, bg, fg, bd, fn, hk)
        btns[#btns + 1] = { x = x, y = y, w = w, h = h, label = lbl, target = hk, action = fn }
      end,
      addIconBtn = function(x, y, w, h, lbl, ik, ic, bg, fg, bd, fn, hk)
        btns[#btns + 1] = { x = x, y = y, w = w, h = h, label = lbl, target = hk, action = fn }
      end,
      addNavBtn = function(x, y, w, h, lbl, cd, bg, fg, bd, fn, hk)
        btns[#btns + 1] = { x = x, y = y, w = w, h = h, label = lbl, target = hk, action = fn }
      end,
      getButtons = function() return btns end,
      getFocus = function() return nilFocus end,
      setFocus = function(v) nilFocus = v end,
      getKb = function() return kb end,
      setKbText = function(v) kb.text = v end,
      setKbLayer = function(v) kb.layer = v end,
      closeKb = function() kb.mode = nil; nilFocus = 0 end,
      openKb = function(m, init) kb.mode = m; kb.text = init or ""; nilFocus = nil end,
      submitKb = function() if kb.mode == "server_ip" and kb.text == "" then sentAuto = sentAuto + 1 end; kb.mode = nil; nilFocus = nil end,
      openWifi = function() wm.open = true end,
      selectWifiRow = function() end,
      sendBpCmd = function() end,
      triggerPoll = function() end,
      getNet = function() return { bpWifiState = 1, bpIp = "192.168.1.30", bpSsid = "Field", bpServerIp = "" } end,
      getKbMeta = function() return { maxLen = 36, isSrvIp = true, title = "IP", pill = "IP", placeholder = "", submit = "OK", footer = "" } end,
    }
    -- Nil focus + nil toastUntil/total/lastBpTick must render MORE -> Server IP -> Auto Discover & Discovery without error
    netUi.drawWifiManager(mockCtx, 100)
    assertTrue(netUi.handleWifiEvent(mockCtx, EVT_VIRTUAL_NEXT, nil), "wheel NEXT in MORE handled")
    assertTrue(netUi.handleWifiEvent(mockCtx, EVT_VIRTUAL_ENTER, nil), "wheel ENTER on SlapRF Server IP handled directly")
    assertTrue(wm.srvIpOpen == true, "Server IP submenu opened via wheel ENTER")
    nilFocus = nil -- simulate host focus becoming nil before redraw/confirm
    btns = {}
    netUi.drawWifiManager(mockCtx, 105)
    nilFocus = nil
    assertTrue(netUi.handleWifiEvent(mockCtx, EVT_VIRTUAL_ENTER, nil), "wheel ENTER on Auto Discover handled directly with nil focus")
    assertEq(sentAuto, 1, "Auto Discover submitted clean reset via wheel ENTER")
    assertFalse(wm.srvIpOpen, "Server IP submenu closed after Auto Discover")
    kb.mode = "server_ip"
    netUi.drawDiscovery(mockCtx, 110) -- regression for undeclared global wm in drawDiscovery keyboard branch
  end
end)

test("Color Wi-Fi MORE and Server IP popups suppress background focus ring bleed and use fast focus repaint", function()
  local bootPop = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
    bootPop.init({ splashAlreadyShown = true })
    rxQueue[#rxQueue + 1] = makeBpLinkFrame(0, { 0, 0, 0, 0 }, "", 0x97, 0x27, 0x80, 0)
    rxQueue[#rxQueue + 1] = makeBpWifiListFrame(0, { "SlapRF-Field", "WhoopNight" }, 0, 0, 0, 2)
    nowTick = nowTick + 25
    bootPop.run(0, nil)

    local accentCol = lcd.RGB(212, 255, 58)
    local mBtn = findHitbox(bootPop, "WIFI_MORE")
    assertTrue(mBtn ~= nil, "WIFI_MORE hitbox present")

    -- Track any accent-colored rectangles or borders drawn outside the popup box (x=84..396, y=48..216)
    local function countBgAccentDraws(fn)
      local bgAccents = 0
      local origRect = lcd.drawRectangle
      local origFill = lcd.drawFilledRectangle
      local function checkBg(x, y, w, h, col)
        if col == accentCol and (y < 48 or y + h > 218 or x < 80 or x + w > 400) then
          bgAccents = bgAccents + 1
        end
      end
      lcd.drawRectangle = function(x, y, w, h, col, ...)
        checkBg(x, y, w, h, col)
        return origRect(x, y, w, h, col, ...)
      end
      lcd.drawFilledRectangle = function(x, y, w, h, col, ...)
        checkBg(x, y, w, h, col)
        return origFill(x, y, w, h, col, ...)
      end
      local ok, err = pcall(fn)
      lcd.drawRectangle = origRect
      lcd.drawFilledRectangle = origFill
      if not ok then error(err) end
      return bgAccents
    end

    nowTick = nowTick + 5
    local openAcc = countBgAccentDraws(function()
      bootPop.run(EVT_TOUCH_TAP, { x = mBtn.x + 20, y = mBtn.y + 12 })
    end)
    assertEq(openAcc, 0, "opening MORE must draw zero accent focus borders on background Wi-Fi controls")

    -- Roll jog wheel across all 3 MORE items (plus forced full redraw via incoming telemetry frame)
    for stepIdx = 1, 3 do
      nowTick = nowTick + 5
      local stepAcc = countBgAccentDraws(function()
        bootPop.run(EVT_VIRTUAL_NEXT, nil)
        rxQueue[#rxQueue + 1] = makeBpWifiListFrame(0, { "SlapRF-Field", "WhoopNight" }, 0, stepIdx, 0, 2)
        bootPop.run(0, nil)
      end)
      assertEq(stepAcc, 0, "scrolling MORE item " .. tostring(stepIdx) .. " must not highlight background Wi-Fi controls")
    end

    -- Focus item 2 ("SlapRF Server IP") and open Auto Discover / Manual IP submenu via ENTER
    nowTick = nowTick + 5
    bootPop.run(EVT_VIRTUAL_NEXT, nil) -- focus 1 -> 2
    nowTick = nowTick + 5
    local srvOpenAcc = countBgAccentDraws(function()
      bootPop.run(EVT_VIRTUAL_ENTER, nil)
    end)
    assertEq(srvOpenAcc, 0, "opening Server IP submenu must draw zero accent focus borders on background Wi-Fi controls")

    for stepIdx = 1, 2 do
      nowTick = nowTick + 5
      local srvStepAcc = countBgAccentDraws(function()
        bootPop.run(EVT_VIRTUAL_NEXT, nil)
        rxQueue[#rxQueue + 1] = makeBpWifiListFrame(0, { "SlapRF-Field", "WhoopNight" }, 0, 10 + stepIdx, 0, 2)
        bootPop.run(0, nil)
      end)
    assertEq(srvStepAcc, 0, "scrolling Server IP item " .. tostring(stepIdx) .. " must not highlight background Wi-Fi controls")
  end
end)
