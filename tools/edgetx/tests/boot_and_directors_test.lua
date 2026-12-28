-- Regression smoke tests for boot_color, pd_color, rd_color, pd_mono, and rd_mono.

test("boot_color re-entry flow (checking -> wifi ok -> server ok -> ready)", function()
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ savedTarget = "pd" })
  boot.run(0, nil)
  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 127, 0, 0, 1, 0x01, 0, 0, 127, 0, 0, 1, 0x9A, 0x1F }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  nowTick = nowTick + 30
  boot.run(0, nil)
  local ev = { 0xEA, 0xCE, 0x53, 0x1C, 0x80 + 0x01 + 0x04, 1, 0x11, 0, 1, 1 }
  local nm = "OneEye  "
  for i = 1, 8 do ev[10 + i] = string.byte(nm, i) end
  ev[19] = 1; ev[20] = 0x23; ev[21] = 5; ev[22] = 0; ev[23] = 4
  local evn = "Thursday Practice Night"
  for i = 1, 33 do ev[23 + i] = (i <= #evn) and string.byte(evn, i) or 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
  nowTick = nowTick + 30
  boot.run(0, nil)
  nowTick = nowTick + 30
  boot.run(0, nil)
end)

test("boot_color re-entry preserves canDirect=true when director resumes pp/rp", function()
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ savedTarget = "pp" })
  boot.run(0, nil)
  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 127, 0, 0, 1, 0x01, 0, 0, 127, 0, 0, 1, 0x9A, 0x1F }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  nowTick = nowTick + 30
  boot.run(0, nil)
  -- fl = 0x80 | 0x01 (uidBound) | 0x02 (isDirector) | 0x04 (hasActivePrac)
  local ev = { 0xEA, 0xCE, 0x53, 0x1C, 0x80 + 0x01 + 0x02 + 0x04, 1, 0x11, 0, 1, 1 }
  local nm = "OneEye  "
  for i = 1, 8 do ev[10 + i] = string.byte(nm, i) end
  ev[19] = 1; ev[20] = 0x23; ev[21] = 5; ev[22] = 0; ev[23] = 4
  local evn = "Thursday Practice Night"
  for i = 1, 33 do ev[23 + i] = (i <= #evn) and string.byte(evn, i) or 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
  nowTick = nowTick + 30
  boot.run(0, nil)
  nowTick = nowTick + 30
  local res = boot.run(EVT_VIRTUAL_ENTER, nil)
  assertTrue(type(res) == "table", "expected launch handoff table on RESUME")
  assertEq(res.launch, "pp", "launch target")
  assertEq(res.canDirect, true, "director resuming pp must keep canDirect=true so DIR/PILOT switcher stays visible")
end)

test("pd_color enters every menu tab cleanly", function()
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  pd.run(0, nil)
  for row = 1, 6 do
    if row > 1 then
      nowTick = nowTick + 5
      pd.run(EVT_VIRTUAL_NEXT, nil)
    end
    nowTick = nowTick + 5
    pd.run(EVT_VIRTUAL_ENTER, nil)
    pushLiveSigFrame(false)
    nowTick = nowTick + 20
    pd.run(0, nil)
    nowTick = nowTick + 20
    pd.run(0, nil)
    nowTick = nowTick + 5
    pd.run(EVT_VIRTUAL_EXIT, nil)
    nowTick = nowTick + 5
    pd.run(EVT_VIRTUAL_EXIT, nil)
  end
end)

test("rd_color enters every menu tab cleanly", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  rd.run(0, nil)
  for row = 1, 7 do
    if row > 1 then
      nowTick = nowTick + 5
      rd.run(EVT_VIRTUAL_NEXT, nil)
    end
    nowTick = nowTick + 5
    rd.run(EVT_VIRTUAL_ENTER, nil)
    pushLiveSigFrame(true)
    nowTick = nowTick + 20
    rd.run(0, nil)
    nowTick = nowTick + 20
    rd.run(0, nil)
    nowTick = nowTick + 5
    rd.run(EVT_VIRTUAL_EXIT, nil)
    nowTick = nowTick + 5
    rd.run(EVT_VIRTUAL_EXIT, nil)
  end
end)

test("mpd_run and mrd_menu boot and render on 128x64 monochrome LCD", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local pdm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  pdm.init({ page = "mpd_run", canDirect = true, mySlot = 1, myName = "OneEye" })
  for _ = 1, 5 do nowTick = nowTick + 5; pdm.run(0, nil) end
  local rdm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  rdm.init({ page = "mrd_menu", canDirect = true, mySlot = 1, myName = "OneEye" })
  for _ = 1, 5 do nowTick = nowTick + 5; rdm.run(0, nil) end
end)

test("ui_prim.drawBox uses 1 filled rect (1 LVGL op) and <=32 corner drawPoints on borderless tiles", function()
  local ptCalls = 0
  local fillCalls = 0
  local origPt = lcd.drawPoint
  local origFill = lcd.drawFilledRectangle
  lcd.drawPoint = function() ptCalls = ptCalls + 1 end
  lcd.drawFilledRectangle = function() fillCalls = fillCalls + 1 end
  prim.drawBox(8, 40, 464, 60, lcd.RGB(21, 24, 31), lcd.RGB(45, 53, 66), 8, lcd.RGB(11, 12, 15))
  lcd.drawPoint = origPt
  lcd.drawFilledRectangle = origFill
  assertEq(fillCalls, 1, "borderless drawBox must use 1 native lcd.drawFilledRectangle call")
  assertTrue(ptCalls <= 32, "borderless drawBox must only use drawPoint for AA rounded corners (<=32 calls), got " .. tostring(ptCalls))
end)

test("boot_color Step 2 shows unpaired sign-in card with CREATE PROFILE and FIND EXISTING", function()
  local bc = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  bc.init({ skipSplash = true, startStep = 2 })
  -- Feed Page 0x1C (PAGE_DIR_SESSIONS) with uidBound=false (fl=0x80, slot=0) + 6-byte ELRS UID at d[11..16] & 0x55 magic at d[17]
  local d = { 0xEA, 0xCE, 0x53, 0x1C, 0x80, 0, 0, 0, 0, 0, 0x44, 0xF3, 0x81, 0xE2, 0x9B, 0x0D, 0x55 }
  for i = 18, 56 do d[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
  nowTick = nowTick + 20
  local drawn = captureDrawText(function() bc.run(0, nil) end)
  assertContains(drawn, "Sign in to SlapRF (2/3)", "unpaired Step 2 must show sign-in header")
  assertContains(drawn, "UID 44:F3:81:E2:9B:0D", "unpaired Step 2 must display the radio's 6-byte ELRS UID")
  assertContains(drawn, "No pilot profile linked yet", "unpaired Step 2 must explain no profile linked")
  assertContains(drawn, "CREATE PROFILE", "unpaired Step 2 must offer CREATE PROFILE")
  assertContains(drawn, "FIND EXISTING", "unpaired Step 2 must offer FIND EXISTING")

  -- Default focus is CREATE PROFILE -> ENTER opens simplified Create Pilot Profile keyboard (must stay <=135 LVGL ops)
  nowTick = nowTick + 5
  local lvglOps = 0
  local oClear, oFill, oRect, oLine, oText = lcd.clear, lcd.drawFilledRectangle, lcd.drawRectangle, lcd.drawLine, lcd.drawText
  lcd.clear = function(...) lvglOps = lvglOps + 1; if oClear then return oClear(...) end end
  lcd.drawFilledRectangle = function(...) lvglOps = lvglOps + 1; if oFill then return oFill(...) end end
  lcd.drawRectangle = function(...) lvglOps = lvglOps + 4; if oRect then return oRect(...) end end
  lcd.drawLine = function(...) lvglOps = lvglOps + 1; if oLine then return oLine(...) end end
  lcd.drawText = function(...) lvglOps = lvglOps + 1; if oText then return oText(...) end end
  drawn = captureDrawText(function() bc.run(EVT_VIRTUAL_ENTER, nil) end)
  lcd.clear, lcd.drawFilledRectangle, lcd.drawRectangle, lcd.drawLine, lcd.drawText = oClear, oFill, oRect, oLine, oText
  assertContains(drawn, "Create Pilot Profile", "CREATE PROFILE must open simplified callsign keyboard")
  assertTrue(lvglOps <= 135, "Create Pilot Profile keyboard must stay <=135 LVGL ops, got " .. tostring(lvglOps))

  -- Instant touch on keyboard key ('Q' on row 1) fires on EVT_TOUCH_FIRST and swallows trailing EVT_TOUCH_TAP
  EVT_TOUCH_FIRST = EVT_TOUCH_FIRST or 501
  local qBtn
  for _, b in ipairs(bc.hitboxes()) do if b.target == "KEY_Q" then qBtn = b; break end end
  assertTrue(qBtn ~= nil, "expected KEY_Q on Create Pilot Profile keyboard")
  local qPt = { x = qBtn.x + 10, y = qBtn.y + 10 }
  nowTick = nowTick + 2
  drawn = captureDrawText(function() bc.run(EVT_TOUCH_FIRST, qPt) end)
  local qCount = 0
  for _, s in ipairs(drawn) do if s == "Q" then qCount = qCount + 1 end end
  assertTrue(qCount >= 2, "EVT_TOUCH_FIRST on Q key must immediately insert Q into input box")
  nowTick = nowTick + 2
  drawn = captureDrawText(function() bc.run(EVT_TOUCH_TAP, qPt) end)
  assertEq(#drawn, 0, "trailing EVT_TOUCH_TAP after instantTouch must be swallowed without redraw or double-typing")

  -- RTN exits keyboard back to Step 2, NEXT focuses FIND EXISTING, ENTER opens search screen and clears stale server filter
  local sentClearFilter = false
  onTxPush = function(cmd, pkt)
    if cmd == 0x2D and pkt and pkt[6] == 0x4D then sentClearFilter = true end
  end
  nowTick = nowTick + 5
  bc.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 5
  bc.run(EVT_VIRTUAL_NEXT, nil)
  nowTick = nowTick + 5
  drawn = captureDrawText(function() bc.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(drawn, "Find existing pilot", "FIND EXISTING must open pilot search screen")
  assertTrue(sentClearFilter, "FIND EXISTING must send CMD_PILOT_FILTER(empty) to clear any stale server filter")

  -- RTN from Find existing pilot returns cleanly to Step 2 sign-in card
  nowTick = nowTick + 5
  drawn = captureDrawText(function() bc.run(EVT_VIRTUAL_EXIT, nil) end)
  assertContains(drawn, "No pilot profile linked yet", "RTN from search must return to Step 2 sign-in card")
end)

test("ui_net Wi-Fi screen renders 1 row for 1 network and uses neon C.ACCENT border on focused row", function()
  local fillCalls = {}
  local origFill = lcd.drawFilledRectangle
  lcd.drawFilledRectangle = function(x, y, w, h, col)
    fillCalls[#fillCalls + 1] = { x = x, y = y, w = w, h = h, col = col }
    if origFill then origFill(x, y, w, h, col) end
  end
  local focus = 0
  local btns = {}
  local wm = {
    open = true, startup = true, listActive = true, enterListFocus = true,
    total = 1, offset = 0, scanning = false, savedView = false, joinPhase = 0,
    rows = {
      { present = true, ssid = "TrackWiFi", rssi = 55, secured = true, saved = false, connected = false, connecting = false },
      { ssid = "", rssi = 0, secured = false, saved = false, connected = false, connecting = false },
    },
  }
  local C = {
    BG = 0x0001, SURF = 0x0002, SURF2 = 0x0003, SURF3 = 0x0004,
    BORDER = 0x0005, BORD_HI = 0x0006, BORD_SEC = 0x0007,
    TEXT = 0x0008, TEXT2 = 0x0009, MUTED = 0x000A,
    ACCENT = 0x00CC, ACC_BG = 0x000B, ACC_BORD = 0x000C,
    GOOD = 0x000D, GOOD_BG = 0x000E, GOOD_BORD = 0x000F,
    WARN = 0x0010, WARN_BG = 0x0011, BAD = 0x0012,
  }
  local ctx = {
    C = C, prim = prim, wifiMgr = wm, getButtons = function() return btns end,
    getFocus = function() return focus end, setFocus = function(v) focus = v end,
    getKb = function() return { mode = nil } end,
    getNet = function() return { bpWifiState = 0, bpIp = "", bpSsid = "", bpFlags = 0, bpServerIp = "", bpServerPort = 8090, toastMsg = "", toastUntil = 0 } end,
    drawBox = function(x, y, w, h, bg, bord, r, out) prim.drawBox(x, y, w, h, bg, bord, r, out, C.BG) end,
    addBtn = function() btns[#btns + 1] = {} end,
    addNavBtn = function() btns[#btns + 1] = {} end,
    addIconBtn = function() btns[#btns + 1] = {} end,
    addPillBtn = function() btns[#btns + 1] = {} end,
    triggerPoll = function() end,
    drawPill = function() end, drawDotsPill = function() end,
    clipStr = function(s) return s end,
    selectWifiRow = function() end, sendBpCmd = function() end,
    openKeyboard = function() end, closeWifi = function() end,
    CMD_BP_WIFI_SCAN = 1, CMD_BP_WIFI_FORGET = 2,
  }
  local accentPts = 0
  local origPt = lcd.drawPoint
  lcd.drawPoint = function(x, y, col)
    if col == C.ACCENT then accentPts = accentPts + 1 end
    return origPt(x, y, col)
  end
  netUi.drawWifiManager(ctx, 100)
  lcd.drawFilledRectangle = origFill
  lcd.drawPoint = origPt
  local rowBoxes = 0
  for _, rc in ipairs(fillCalls) do
    if rc.h == 60 or rc.h == 58 then
      rowBoxes = rowBoxes + 1
    end
  end
  assertEq(rowBoxes, 1, "1 Wi-Fi network must render exactly 1 row card (no phantom 2nd box)")
  assertTrue(accentPts > 50, "focused Wi-Fi row must render with neon C.ACCENT border")
end)

test("ui_net keyboard Caret Mode moves cursor with jog wheel and edits inline on ENTER", function()
  local kbText = "abc"
  local wm = { kbLastMode = "callsign", kbCursor = 4, kbCaretMode = true, kbEditing = false }
  local ctx = {
    wifiMgr = wm,
    getKb = function() return { mode = "callsign", text = kbText, layer = 1 } end,
    setKbText = function(t) kbText = t end,
    setKbLayer = function() end,
    getKbMeta = function() return { maxLen = 12 } end,
  }
  assertTrue(netUi.handleKbEvent(ctx, EVT_VIRTUAL_PREV, nil), "PREV in Caret Mode must be handled")
  assertEq(wm.kbCursor, 3, "PREV moves cursor from 4 to 3")
  assertEq(wm.kbBlinkAnchor, nowTick, "moving caret with jog wheel must reset blink anchor so caret stays solid")
  assertTrue(netUi.handleKbEvent(ctx, EVT_VIRTUAL_PREV, nil), "second PREV handled")
  assertEq(wm.kbCursor, 2, "PREV moves cursor from 3 to 2")
  assertTrue(netUi.handleKbEvent(ctx, EVT_VIRTUAL_NEXT, nil), "NEXT moves cursor right")
  assertEq(wm.kbCursor, 3, "NEXT moves cursor from 2 to 3")
  assertTrue(netUi.handleKbEvent(ctx, EVT_VIRTUAL_ENTER, nil), "ENTER in Caret Mode starts inline edit")
  assertTrue(wm.kbEditing, "kbEditing must be true after ENTER")
  assertTrue(netUi.handleKbEvent(ctx, EVT_VIRTUAL_NEXT, nil), "NEXT cycles character at cursor 3")
  assertEq(kbText, "abd", "cycling 'c' forward produces 'd'")
  assertTrue(netUi.handleKbEvent(ctx, EVT_VIRTUAL_ENTER, nil), "ENTER commits char and returns to Caret Mode")
  assertFalse(wm.kbEditing, "kbEditing cleared on commit")
  assertTrue(wm.kbCaretMode, "remains in Caret Mode after commit")
  assertEq(wm.kbCursor, 4, "cursor advances to 4 when committing at end of string (no text ahead)")
  -- Editing a middle character (cur=2 in "abd") must keep cursor at 2 on commit since text exists ahead
  wm.kbCursor = 2
  assertTrue(netUi.handleKbEvent(ctx, EVT_VIRTUAL_ENTER, nil), "ENTER edits middle char")
  assertTrue(netUi.handleKbEvent(ctx, EVT_VIRTUAL_ENTER, nil), "ENTER commits middle char")
  assertEq(wm.kbCursor, 2, "cursor stays at 2 when text exists ahead")
  assertTrue(netUi.handleKbEvent(ctx, EVT_VIRTUAL_EXIT, nil), "RTN exits Caret Mode")
  assertFalse(wm.kbCaretMode, "kbCaretMode cleared on RTN")

  -- Entering an empty text field must also enter Caret Mode first (not character edit) until ENTER is pressed again
  local btns2 = {}
  local wm2 = { kbLastMode = "callsign", kbCursor = 1, kbCaretMode = false, kbEditing = false }
  local txt2 = ""
  local ctx2 = {
    C = { BG=1, SURF=2, SURF2=3, SURF3=4, BORDER=5, BORD_HI=6, TEXT=7, TEXT2=8, MUTED=9, ACCENT=10, ACC_BG=11, ACC_BORD=12, DIS_TEXT=13 },
    prim = prim, wifiMgr = wm2, getButtons = function() return btns2 end,
    getFocus = function() return 2 end, setFocus = function() end,
    getKb = function() return { mode = "callsign", text = txt2, layer = 1 } end,
    setKbText = function(t) txt2 = t end, setKbLayer = function() end,
    getKbMeta = function() return { maxLen = 12, title = "Create", placeholder = "Type...", submit = "OK", footer = "" } end,
    drawBox = function() end, addBtn = function() btns2[#btns2+1] = {} end, addNavBtn = function() btns2[#btns2+1] = {} end, addIconBtn = function() btns2[#btns2+1] = {} end,
    closeKb = function() end, submitKb = function() end,
  }
  netUi.drawKeyboard(ctx2, 100)
  local fieldBtn = nil
  for _, b in ipairs(btns2) do if b.target == "KB_FIELD" then fieldBtn = b; break end end
  assertTrue(fieldBtn ~= nil, "KB_FIELD button present")
  fieldBtn.action({ x = 20, y = 60 })
  assertTrue(wm2.kbCaretMode, "first touch on empty text field must enter Caret Mode")
  assertFalse(wm2.kbEditing, "first touch must NOT activate character choosing mode")
  assertEq(txt2, "", "first touch must not insert a character")
  assertTrue(netUi.handleKbEvent(ctx2, EVT_VIRTUAL_ENTER, nil), "second ENTER activates character choosing mode")
  assertTrue(wm2.kbEditing, "second ENTER must activate kbEditing")

  -- Rapid consecutive Backspace taps without an intervening redraw must delete multiple chars (no stale closure)
  txt2 = "abcd"
  wm2.kbCursor = 5
  wm2.kbEditing = false
  local bkBtn = nil
  btns2 = {}
  ctx2.addBtn = function(x, y, w, h, lbl, bg, fg, brd, act, tgt) btns2[#btns2+1] = { target = tgt, action = act } end
  netUi.drawKeyboard(ctx2, 100)
  for _, b in ipairs(btns2) do if b.target == "KB_BKSP" then bkBtn = b; break end end
  assertTrue(bkBtn ~= nil, "KB_BKSP button present")
  bkBtn.action()
  bkBtn.action()
  assertEq(txt2, "ab", "two rapid Backspace taps must delete 2 chars without waiting for redraw")

  -- Tapping a QWERTY key while in Caret Mode must keep kbCaretMode=true so jog wheel still moves caret
  wm2.kbCaretMode = true
  local qBtn = nil
  for _, b in ipairs(btns2) do if b.target == "KEY_q" then qBtn = b; break end end
  assertTrue(qBtn ~= nil, "KEY_q button present")
  qBtn.action()
  assertTrue(wm2.kbCaretMode, "tapping a QWERTY key must NOT exit Caret Mode")
end)

test("ui_net.mergeWifiPage keeps existing rows during rescan and preserves stable row order", function()
  local wm = {
    offset = 0, total = 0, scanning = false, savedView = false,
    rows = { { present = false, ssid = "" }, { present = false, ssid = "" } },
  }
  -- Scan 1 returns TrackWiFi at idx 0
  netUi.mergeWifiPage(wm, 0, 1, false, {
    { present = true, ssid = "TrackWiFi", rssi = 60, secured = true, saved = false, connected = false, connecting = false },
    { present = false, ssid = "", rssi = 0 },
  })
  assertEq(wm.rows[1].ssid, "TrackWiFi", "initial row 1 is TrackWiFi")
  assertEq(wm.rows[1].bpIdx, 0, "TrackWiFi bpIdx=0")

  -- Mid-scan transient empty packet (scanning=true, total=0) must NOT wipe TrackWiFi!
  wm.scanning = true
  netUi.mergeWifiPage(wm, 0, 0, false, {
    { present = false, ssid = "", rssi = 0 },
    { present = false, ssid = "", rssi = 0 },
  })
  assertEq(wm.rows[1].ssid, "TrackWiFi", "existing row must stay visible during active scan")
  assertEq(wm.total, 1, "total must stay 1 during transient empty scan")

  -- Scan 2 returns stronger StrongerNet at idx 0 and TrackWiFi at idx 1 -> TrackWiFi MUST stay row 1, StrongerNet appended at row 2!
  wm.scanning = false
  netUi.mergeWifiPage(wm, 0, 2, false, {
    { present = true, ssid = "StrongerNet", rssi = 42, secured = true, saved = false, connected = false, connecting = false },
    { present = true, ssid = "TrackWiFi", rssi = 58, secured = true, saved = false, connected = false, connecting = false },
  })
  assertEq(wm.rows[1].ssid, "TrackWiFi", "TrackWiFi must keep row 1 position across rescans")
  assertEq(wm.rows[1].bpIdx, 1, "TrackWiFi bpIdx updated to 1 for accurate join")
  assertEq(wm.rows[2].ssid, "StrongerNet", "newly discovered network appended at row 2 below existing rows")
  assertEq(wm.rows[2].bpIdx, 0, "StrongerNet bpIdx=0")
end)

test("boot_color Wi-Fi connected screen waits for user CONTINUE instead of auto-dismissing", function()
  local bc = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  bc.init({})
  nowTick = nowTick + 200
  bc.run(0, nil) -- past splash into Wi-Fi screen
  -- Seed 1 open network so tapping it starts joinPhase=1
  local wf = { 0xEA, 0xCE, 0x53, 0x0F, 0, 0x01, 0, 0, 1, 0, 0x01, 50 }
  local ss = "OpenTrack"
  for i = 1, 20 do wf[12 + i] = (i <= #ss) and string.byte(ss, i) or 0 end
  for i = 33, 56 do wf[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = wf }
  nowTick = nowTick + 10
  bc.run(0, nil)
  nowTick = nowTick + 5
  bc.run(EVT_VIRTUAL_ENTER, nil) -- enter pre-focused WIFI_LIST container
  nowTick = nowTick + 5
  bc.run(EVT_VIRTUAL_ENTER, nil) -- join open network -> joinPhase=1
  -- Server/backpack reports bpWifiState=1 (connected) after 130 ticks -> transitions to joinPhase=2 (WI-FI CONNECTED)
  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 55, 0x01, 0, 0, 192, 168, 1, 26, 0x9A, 0x1F }
  for i = 20, 56 do bp[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  nowTick = nowTick + 130
  local drawn = captureDrawText(function() bc.run(0, nil) end)
  assertContains(drawn, "WI-FI CONNECTED", "should show WI-FI CONNECTED screen")
  -- Advance 500 ticks (5 seconds) -> MUST still be on WI-FI CONNECTED waiting for CONTINUE!
  nowTick = nowTick + 500
  drawn = captureDrawText(function() bc.run(0, nil) end)
  assertContains(drawn, "WI-FI CONNECTED", "WI-FI CONNECTED must stay visible until user presses CONTINUE")
  assertContains(drawn, "CONTINUE", "CONTINUE button must remain visible")
end)

test("boot_color shows dedicated Sync ELRS Radio step when bpFlags bit7=0, then syncs via CRSF 0x2C/0x2D", function()
  local bc = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  bc.init({ skipSplash = true, startStep = 2 })
  -- Backpack reports bit7=0 (ELRS UID not synced yet, still on fallback MAC)
  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 28, 0x01, 0, 0, 192, 168, 1, 26, 0x9A, 0x1F }
  for i = 20, 56 do bp[i] = 0 end
  local d = { 0xEA, 0xCE, 0x53, 0x1C, 0x80, 0, 0, 0, 0, 0, 0x4C, 0xEB, 0xD6, 0xCB, 0xB6, 0x07, 0x55 }
  for i = 18, 56 do d[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
  nowTick = nowTick + 20
  local drawn = captureDrawText(function() bc.run(0, nil) end)
  assertContains(drawn, "Sync ELRS Radio (2/3)", "unsynced backpack must show dedicated Sync ELRS Radio step")
  assertContains(drawn, "Set your ExpressLRS UID", "must explain setting ELRS UID")
  assertContains(drawn, "SYNC FROM RADIO", "must show primary SYNC FROM RADIO button")
  assertContains(drawn, "ENTER PHRASE", "must offer ENTER PHRASE button")
  assertNotContains(drawn, "SKIP FOR NOW", "must not allow skipping ELRS UID setup")

  local pushed = {}
  onTxPush = function(cmd, pkt)
    pushed[#pushed + 1] = { cmd = cmd, pkt = pkt }
  end
  -- Default focus is SYNC FROM RADIO -> press ENTER to ping 0x28 and start CRSF 0x2C Bind discovery
  nowTick = nowTick + 5
  bc.run(EVT_VIRTUAL_ENTER, nil)
  local sawPing, sawRead = false, false
  for _, p in ipairs(pushed) do
    if p.cmd == 0x28 then sawPing = true end
    if p.cmd == 0x2C and p.pkt[1] == 0xEE then sawRead = true end
  end
  assertTrue(sawPing and sawRead, "SYNC FROM RADIO must ping CRSF 0x28 and scan Main ELRS TX via CRSF 0x2C")

  -- Reply with CRSF 0x2B fieldId=14 type=13 name="Bind\0"
  rxQueue[#rxQueue + 1] = { cmd = 0x2B, data = { 0xEA, 0xEE, 14, 0, 0, 13, 66, 105, 110, 100, 0 } }
  nowTick = nowTick + 2
  bc.run(0, nil)
  local sawBind, sawCancel = false, false
  for _, p in ipairs(pushed) do
    if p.cmd == 0x2D and p.pkt[1] == 0xEE and p.pkt[3] == 14 and p.pkt[4] == 0x01 then sawBind = true end
  end
  assertTrue(sawBind, "must send CRSF 0x2D Bind trigger (0x01) for discovered fieldId 14")

  -- After 55 ticks (550ms), must send CRSF 0x2D Cancel (0x05) and STAY on Sync screen with CONTINUE button
  nowTick = nowTick + 55
  drawn = captureDrawText(function() bc.run(0, nil) end)
  for _, p in ipairs(pushed) do
    if p.cmd == 0x2D and p.pkt[1] == 0xEE and p.pkt[3] == 14 and p.pkt[4] == 0x05 then sawCancel = true end
  end
  assertTrue(sawCancel, "must send CRSF 0x2D Cancel (0x05) after 500ms")
  assertContains(drawn, "ELRS UID synced", "must stay on Sync screen showing ELRS UID synced instead of jumping abruptly")
  assertContains(drawn, "CONTINUE", "must offer CONTINUE button after sync")

  -- Backpack reports synced UID 44:F3:81:E2:9B:0D in PAGE_BP_LINK d[39..45] and server matches OneEye
  local bp2 = {}
  for i = 1, 45 do bp2[i] = 0 end
  bp2[1] = 0xEA; bp2[2] = 0xCE; bp2[3] = 0x53; bp2[4] = 0x10; bp2[5] = 1; bp2[11] = 0x81
  bp2[39] = 0x44; bp2[40] = 0xF3; bp2[41] = 0x81; bp2[42] = 0xE2; bp2[43] = 0x9B; bp2[44] = 0x0D; bp2[45] = 0x55
  local ev2 = { 0xEA, 0xCE, 0x53, 0x1C, 0x80 + 0x04, 9, 0, 0, 0, 0 }
  local nm = "OneEye  "
  for i = 1, 8 do ev2[10 + i] = string.byte(nm, i) end
  for i = 19, 56 do ev2[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp2 }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev2 }
  nowTick = nowTick + 5
  bc.run(0, nil)
  -- Pressing ENTER on CONTINUE advances cleanly to the matched Step 2 card with actual ELRS UID pill!
  nowTick = nowTick + 5
  drawn = captureDrawText(function() bc.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(drawn, "UID 44:F3:81:E2:9B:0D", "matched Step 2 card must display actual ELRS UID in green pill")
end)

test("boot_color Resume Session waits 12s for Wi-Fi and RETRY switches in-place to CANCEL RETRY", function()
  local bc = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  bc.init({ splashAlreadyShown = true, savedTarget = "rd" })
  bc.run(0, nil)

  -- At 6 seconds (600 ticks) with Wi-Fi still connecting (bpWifiState=0), must still be checking (not timed out!)
  local bpConn = { 0xEA, 0xCE, 0x53, 0x10, 0, 0, 0, 0, 0, 0 }
  for i = 11, 56 do bpConn[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpConn }
  nowTick = nowTick + 600
  local midDrawn = captureDrawText(function() bc.run(0, nil) end)
  assertNotContains(midDrawn, "RETRY", "Resume Session must not time out Wi-Fi at 6s while connecting")

  -- After 12s (another 650 ticks -> 12.5s total), Wi-Fi times out and shows WI-FI SETUP + RETRY
  nowTick = nowTick + 650
  local failDrawn = captureDrawText(function() bc.run(0, nil) end)
  assertContains(failDrawn, "RETRY", "Resume Session must show RETRY after 12s Wi-Fi timeout")
  local retryBtn
  for _, b in ipairs(bc.hitboxes()) do if b.target == "RE_RETRY" then retryBtn = b; break end end
  assertTrue(retryBtn ~= nil, "expected RE_RETRY button")

  -- Tap RETRY: right button must become CANCEL RETRY in-place AND kick CMD_BP_WIFI_SCAN(arg0=2) auto-roam!
  txLog = {}
  nowTick = nowTick + 5
  local retryDrawn = captureDrawText(function()
    bc.run(EVT_TOUCH_TAP, { x = retryBtn.x + 20, y = retryBtn.y + 10 })
  end)
  assertContains(retryDrawn, "CANCEL RETRY", "tapping RETRY must switch right button to CANCEL RETRY")
  assertNotContains(retryDrawn, "FULL WIZARD", "tapping RETRY must NOT morph button into FULL WIZARD")
  local sawRoamScan = false
  for _, m in ipairs(txLog) do
    local p = m.data
    if m.cmd == 0x2D and p and p[3] == 0x53 and p[4] == 0x12 and p[6] == 0x02 and p[7] == 2 then
      sawRoamScan = true
      break
    end
  end
  assertTrue(sawRoamScan, "tapping RETRY on Resume Wi-Fi must send CMD_BP_WIFI_SCAN (0x02, arg0=2) to wake & auto-roam saved Wi-Fi")

  -- Even after 20s (2000 ticks), manual retry must keep running and re-kick auto-roam scan across retry cycles
  txLog = {}
  nowTick = nowTick + 2000
  local stillRetrying = captureDrawText(function() bc.run(0, nil) end)
  assertContains(stillRetrying, "CANCEL RETRY", "manual retry must stay active until cancelled or connected")
  local sawCycleRoam = false
  for _, m in ipairs(txLog) do
    local p = m.data
    if m.cmd == 0x2D and p and p[3] == 0x53 and p[4] == 0x12 and p[6] == 0x02 and p[7] == 2 then
      sawCycleRoam = true
      break
    end
  end
  assertTrue(sawCycleRoam, "manual retry cycles must periodically re-send CMD_BP_WIFI_SCAN (0x02, arg0=2)")

  -- Tap CANCEL RETRY: cleanly restores RETRY button
  local cancelBtn
  for _, b in ipairs(bc.hitboxes()) do if b.target == "RE_CANCEL_RETRY" then cancelBtn = b; break end end
  assertTrue(cancelBtn ~= nil, "expected RE_CANCEL_RETRY button")
  nowTick = nowTick + 5
  local cancelledDrawn = captureDrawText(function()
    bc.run(EVT_TOUCH_TAP, { x = cancelBtn.x + 20, y = cancelBtn.y + 10 })
  end)
  assertContains(cancelledDrawn, "RETRY", "tapping CANCEL RETRY must restore RETRY button")

  -- When Wi-Fi finishes connecting in the background while sitting on the Resume Wi-Fi error state,
  -- receiving PAGE_BP_LINK (bpWifiState == 1) must automatically trigger Resume progression without tapping RETRY!
  local bpUp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 28, 0x81, 0, 0, 0 }
  local upSsid = "Home-2.4G"
  for i = 1, #upSsid do bpUp[14 + i] = string.byte(upSsid, i) end
  for i = #bpUp + 1, 56 do bpUp[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpUp }
  nowTick = nowTick + 10
  local autoRecoveredDrawn = captureDrawText(function() bc.run(0, nil) end)
  assertContains(autoRecoveredDrawn, "Home-2.4G", "Resume Session automatically updates Wi-Fi Connectivity row when Wi-Fi connects in background")
  assertNotContains(autoRecoveredDrawn, "Not connected", "Resume Session clears stale Not connected error automatically on Wi-Fi reconnect")
  assertNotContains(autoRecoveredDrawn, "RETRY", "Resume Session automatically resumes Phase 2 server check without requiring manual RETRY tap")
end)

test("Race Director Run screen (Color & Mono) decodes and displays heat position P1..P4 alongside channel and lap time", function()
  local function makeRunPktWithPos()
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x11
    d[5] = 0x03 -- raceMode | running
    d[6] = 0x33 -- phase=3 (LIVE), targetLaps=3
    d[10] = 1; d[16] = 4
    local lbl = "W1-H1"
    for c = 1, #lbl do d[10 + c] = string.byte(lbl, c) end
    local seats = {
      { nm = "FAERRY", bc = 0x11, laps = 2, fin = false, pos = 2, code = 1345 }, -- P2, R1, 13.45s
      { nm = "MeWo",   bc = 0x13, laps = 3, fin = true,  pos = 1, code = 1210 }, -- P1, R3, 12.10s (FIN)
      { nm = "Din",    bc = 0x15, laps = 2, fin = false, pos = 3, code = 1480 }, -- P3, R5, 14.80s
      { nm = "OneEye", bc = 0x18, laps = 1, fin = false, pos = 4, code = 1522 }, -- P4, R8, 15.22s
    }
    for i = 1, 4 do
      local s = seats[i]
      local base = 17 + (i - 1) * 10
      for c = 1, #s.nm do d[base + c - 1] = string.byte(s.nm, c) end
      d[base + 6] = s.bc
      local lb = s.laps + ((s.pos % 2 == 1) and 0x40 or 0) + (s.fin and 0x80 or 0)
      local code = s.code + math.floor(s.pos / 2) * 16384
      d[base + 7] = lb
      d[base + 8] = code % 256
      d[base + 9] = math.floor(code / 256)
    end
    return d
  end

  -- 1) Color Race Director Run screen (480x272)
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 1, myName = "OneEye" })
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRunPktWithPos() }
  nowTick = nowTick + 20
  rd.run(0, nil)
  local runBtn
  for _, b in ipairs(rd.hitboxes()) do if b.x and b.target == "MENU_RUN" then runBtn = b; break end end
  assertTrue(runBtn ~= nil, "expected MENU_RUN tile on Color Race Director")
  nowTick = nowTick + 5
  local colDrawn = captureDrawText(function()
    rd.run(EVT_TOUCH_TAP, { x = runBtn.x + 20, y = runBtn.y + 20 })
  end)
  for _, want in ipairs({ "P1", "P2", "P3", "P4", "R1", "R3", "R5", "R8", "13.45s", "14.80s", "15.22s" }) do
    assertContains(colDrawn, want, "Color Race Director Run screen must display " .. want)
  end

  -- 2) Monochrome Race Director Run screen (128x64 via flat SlapRF.lua router)
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local rdm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  rdm.init({ page = "mrd_run", mySlot = 1, myName = "OneEye", canDirect = true })
  for _ = 1, 4 do nowTick = nowTick + 5; rdm.run(0, nil) end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRunPktWithPos() }
  nowTick = nowTick + 20
  local monoDrawn = captureDrawText(function()
    rdm.run(0, nil)
  end)
  for _, want in ipairs({ "1", "2", "3", "4", "R1", "R3", "R5", "R8", "3/3", "13.45", "14.80", "15.22" }) do
    assertContains(monoDrawn, want, "Mono Race Director Run screen must display " .. want)
  end
end)

test("ELRS 4.1+ passive MSP_ELRS_RXTX_CONFIG::UID (0x7A/0x7B) auto-reads UID without Bind mode or Sync prompt on Color & Mono", function()
  -- 1) Color boot_color.lua: unsynced backpack (bpFlags bit7=0), ELRS 4.1+ TX answers 0x7A with 0x7B UID 18:E4:55:B9:02:1C
  local bc = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  bc.init({ skipSplash = true, startStep = 2 })
  local sawMspReq, sawBindTrigger, savedHexUid = false, false, nil
  onTxPush = function(cmd, pkt)
    if cmd == 0x7A and pkt[1] == 0xEE and pkt[2] == 0xEA and pkt[3] == 0x30 and pkt[4] == 0x01 and pkt[5] == 0x2D and pkt[6] == 0x00 and pkt[7] == 0x2C then
      sawMspReq = true
      -- ELRS 4.1+ responds immediately with CRSF_FRAMETYPE_MSP_RESP (0x7B), subcmd 0x00, 6-byte UID (with bit0=1 to verify unicast mask!)
      rxQueue[#rxQueue + 1] = { cmd = 0x7B, data = { 0xEA, 0xEE, 0x30, 0x07, 0x2D, 0x00, 0x19, 0xE4, 0x55, 0xB9, 0x02, 0x1C, 0x00 } }
    elseif cmd == 0x2D and pkt[1] == 0xEE then
      sawBindTrigger = true
    elseif cmd == 0x2D and pkt[1] == 0xCE and pkt[6] == 0x0C and pkt[7] == 1 then
      local s = ""
      for i = 9, math.min(#pkt, 20) do s = s .. string.char(pkt[i]) end
      savedHexUid = s
    end
  end

  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 28, 0x01, 0, 0, 192, 168, 1, 26, 0x9A, 0x1F }
  for i = 20, 56 do bp[i] = 0 end
  local ev = { 0xEA, 0xCE, 0x53, 0x1C, 0x80, 0, 0, 0, 0, 0 }
  for i = 11, 56 do ev[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }

  nowTick = nowTick + 20
  -- First bc.run pops PAGE_BP_LINK -> pushes 0x7A -> onTxPush queues 0x7B -> pops 0x7B in same drainCRSF loop and renders!
  local colDrawn = captureDrawText(function() bc.run(0, nil) end)
  assertTrue(sawMspReq, "boot_color must query ELRS 4.1+ passive UID via CRSF 0x7A MSP_ELRS_RXTX_CONFIG (0x2D)")
  assertFalse(sawBindTrigger, "ELRS 4.1+ UID read must NEVER trigger CRSF 0x2D RF Bind mode")
  assertEq(savedHexUid, "18E455B9021C", "boot_color must clear multicast bit0 and push 12-char hex UID via CMD_BP_SET_PHRASE arg0=1")
  assertNotContains(colDrawn, "Sync ELRS Radio (2/3)", "ELRS 4.1+ auto-read must skip the Sync ELRS Radio prompt completely")
  assertContains(colDrawn, "Sign in to SlapRF (2/3)", "must advance straight to Sign in to SlapRF card")
  assertContains(colDrawn, "UID 18:E4:55:B9:02:1C", "must display the auto-read 6-byte ELRS UID pill")

  -- 2) Monochrome Boxer (128x64 SlapRF.lua -> mb_claim): unsynced backpack auto-syncs via 0x7A/0x7B without showing SYNC ELRS UID
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  sawMspReq, sawBindTrigger, savedHexUid = false, false, nil
  local mono = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  mono.init({ page = "mb_claim" })
  for _ = 1, 4 do nowTick = nowTick + 5; mono.run(0) end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  nowTick = nowTick + 20
  mono.run(0) -- pops PAGE_BP_LINK -> marks unsynced -> pushes 0x7A (onTxPush queues 0x7B)
  nowTick = nowTick + 5
  local monoDrawn = captureDrawText(function() mono.run(0) end) -- pops 0x7B -> saves hex UID -> renders PILOT PROFILE!
  assertTrue(sawMspReq, "Monochrome must query ELRS 4.1+ passive UID via CRSF 0x7A")
  assertFalse(sawBindTrigger, "Monochrome ELRS 4.1+ UID read must NEVER trigger RF Bind mode")
  assertEq(savedHexUid, "18E455B9021C", "Monochrome must push 12-char hex UID to backpack via CMD_BP_SET_PHRASE arg0=1")
  assertNotContains(monoDrawn, "SYNC ELRS UID", "Monochrome must skip SYNC ELRS UID prompt once 0x7B responds")
  assertContains(monoDrawn, "PILOT PROFILE", "Monochrome must advance straight to PILOT PROFILE picker")
end)

test("Monochrome Boxer mb_claim SYNC RADIO scans CRSF 0x2B Bind fieldType at d[6] (ELRS 3.x) and word-wraps 2-line error modals", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  local bpUnsynced = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 28, 0x01, 0, 0, 192, 168, 1, 26, 0x9A, 0x1F }
  for i = 20, 56 do bpUnsynced[i] = 0 end
  local bpSynced = {}
  for i = 1, 56 do bpSynced[i] = bpUnsynced[i] end
  bpSynced[11] = 0x81 -- bit7 = elrsUidSynced

  local mono = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  mono.init({ page = "mb_claim" })
  for _ = 1, 4 do nowTick = nowTick + 5; mono.run(0) end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpUnsynced }
  nowTick = nowTick + 20

  -- 1) First verify 2-line word-wrapped error modal when ELRS TX module is disabled (no 0x2B reply):
  --    "Enable ELRS TX or type PHRASE" must wrap cleanly onto "Enable ELRS TX or" + "type PHRASE" (never "Enable ELRS TX or ty").
  onTxPush = nil
  local initDrawn = captureDrawText(function() mono.run(0) end)
  assertContains(initDrawn, "SYNC ELRS UID", "unsynced ELRS 3.x radio renders SYNC ELRS UID screen")
  assertContains(initDrawn, "SYNC RADIO", "SYNC RADIO button rendered")
  nowTick = nowTick + 5
  mono.run(EVT_VIRTUAL_ENTER) -- click SYNC RADIO -> enters syncPh = 1
  local errDrawn = {}
  for _ = 1, 52 do
    nowTick = nowTick + 10
    errDrawn = captureDrawText(function() mono.run(0) end)
  end
  assertContains(errDrawn, "SYNC FAILED", "exhausted scan without ELRS TX shows SYNC FAILED modal")
  assertContains(errDrawn, "Enable ELRS TX or", "line 1 word-wraps cleanly before 'type'")
  assertContains(errDrawn, "type PHRASE", "line 2 renders remainder without mid-word clipping")
  assertNotContains(errDrawn, "Enable ELRS TX or ty", "must never truncate mid-word at 20 chars")
  nowTick = nowTick + 5
  mono.run(EVT_VIRTUAL_ENTER) -- DISMISS modal

  -- 2) Now enable simulated ELRS 3.x TX responder (no 0x7B MSP reply, answers 0x2C fieldId=14 with 0x2B Bind command at d[6]=13)
  local sawField14Read, sawBindTrigger = false, false
  onTxPush = function(cmd, pkt)
    if cmd == 0x2C and pkt[1] == 0xEE and pkt[2] == 0xEA then
      if pkt[3] == 14 then
        sawField14Read = true
        -- Exact CRSF 0x2B PARAMETER_SETTINGS_ENTRY: d[3]=14 (fieldId), d[4]=0 (chunks), d[5]=0 (parentFolder), d[6]=13 (COMMAND), d[7..]="Bind\0"
        rxQueue[#rxQueue + 1] = { cmd = 0x2B, data = { 0xEA, 0xEE, 14, 0, 0, 13, 66, 105, 110, 100, 0 } }
      end
    elseif cmd == 0x2D and pkt[1] == 0xEE and pkt[2] == 0xEA and pkt[3] == 14 and pkt[4] == 0x01 then
      sawBindTrigger = true
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpSynced }
    end
  end

  nowTick = nowTick + 5
  mono.run(EVT_VIRTUAL_ENTER) -- click SYNC RADIO again
  local syncedDrawn = {}
  for _ = 1, 20 do
    nowTick = nowTick + 10
    syncedDrawn = captureDrawText(function() mono.run(0) end)
    if sawBindTrigger then break end
  end
  assertTrue(sawField14Read, "SYNC RADIO must scan CRSF 0x2C up to fieldId=14")
  assertTrue(sawBindTrigger, "mb_claim must recognize d[6]=13 'Bind' in CRSF 0x2B and push 0x2D {0xEE,0xEA,14,0x01}")
  nowTick = nowTick + 40
  syncedDrawn = captureDrawText(function() mono.run(0) end)
  assertNotContains(syncedDrawn, "SYNC FAILED", "ELRS 3.x SYNC RADIO must succeed without SYNC FAILED")
  assertContains(syncedDrawn, "ELRS UID Synced!", "shows confirmation toast in top bar")
  assertContains(syncedDrawn, "Filter: All Pilots", "immediately renders Pilot Profile picker controls")
  nowTick = nowTick + 150
  syncedDrawn = captureDrawText(function() mono.run(0) end)
  assertContains(syncedDrawn, "PILOT PROFILE", "once toast expires, header displays PILOT PROFILE (2/3)")
end)

test("boot_color Director Event Confirmation renders single OPEN RACE / OPEN PRACTICE confirmation button (open-only 0x80, no START/PAUSE)", function()
  local bc = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  bc.init({ skipSplash = true, startStep = 3, mySlot = 1, myName = "OneEye" })
  local ev = {}
  for i = 1, 56 do ev[i] = 0 end
  ev[1], ev[2], ev[3], ev[4] = 0xEA, 0xCE, 0x53, 0x1C
  ev[5] = 0x80 + 0x01 + 0x04 + 0x10; ev[6] = 1; ev[8] = 0; ev[10] = 1
  for i = 1, 6 do ev[10 + i] = string.byte("OneEye", i) end
  ev[19] = 3; ev[20] = 0x04; ev[21] = 6; ev[22] = 0; ev[23] = 8 -- paused race idx1=3, 6 heats, 8 pilots
  local nm = "Friday Open Qualifier"
  for i = 1, #nm do ev[23 + i] = string.byte(nm, i) end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
  nowTick = nowTick + 20
  bc.run(0, nil)
  -- Enter EV_1 -> opens Race details confirmation screen with single OPEN RACE button
  nowTick = nowTick + 5
  local detDrawn = captureDrawText(function() bc.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(detDrawn, "Race details", "Color Event Confirmation shows Race details header")
  assertContains(detDrawn, "Friday Open Qualifier", "Color Event Confirmation displays event name")
  assertContains(detDrawn, "OPEN RACE", "Color Event Confirmation shows single OPEN RACE button")
  assertNotContains(detDrawn, "START", "Color Event Confirmation does not show START button")
  assertNotContains(detDrawn, "PAUSE", "Color Event Confirmation does not show PAUSE button")
  for _, b in ipairs(bc.hitboxes()) do
    assertTrue(b.target ~= "DET_START" and b.target ~= "DET_PAUSE", "no DET_START or DET_PAUSE hitbox on confirmation card")
  end
  -- Pressing ENTER confirms open-only (0x31 with flags=0x80, preserving paused state) and returns launch="rd"
  txLog = {}
  nowTick = nowTick + 5
  local out = bc.run(EVT_VIRTUAL_ENTER, nil)
  local sawOpenOnly = false
  for _, f in ipairs(txLog) do
    if f.data and f.data[6] == 0x31 and f.data[7] == 3 and f.data[8] == 0x80 then sawOpenOnly = true end
  end
  assertTrue(sawOpenOnly, "OPEN RACE sends CMD_DIR_SELECT_RACE (0x31) with idx1=3 and flags=0x80 (open-only)")
  assertTrue(type(out) == "table" and out.launch == "rd", "OPEN RACE hands off to rd_color")
end)
