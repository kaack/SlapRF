-- Responsiveness & navigation regression tests (TX16S field feedback):
-- 1) Resume screen waits for event row 0 instead of failing on a stale/partial first reply.
-- 2) Resume screen jog wheel keeps moving focus after the link goes quiet (no offline overlay reset).
-- 3) Byte-identical telemetry frames do not force a full-screen redraw.
-- 4) Every button activation plays a short click.
-- 5) Header Back buttons are reachable with the jog wheel, but the first wheel step skips them.

local function bpLinkFrame()
  return { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 28, 0x01, 0, 0, 0, 0, 0, 0, 0, 0 }
end

local function evFrame(start, total, evName, rf)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x1C
  d[5] = 0x80 + 0x01 + 0x04 -- unified | isDirector | uidBound
  d[6] = 9
  d[8] = start
  d[10] = total
  local nm = "OneEye"
  for i = 1, #nm do d[10 + i] = string.byte(nm, i) end
  if evName then
    d[19] = start + 1
    d[20] = rf or 0x13
    d[23] = 10
    for i = 1, #evName do d[23 + i] = string.byte(evName, i) end
  end
  return d
end

local function bootToPhase3(boot)
  boot.run(0, nil)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpLinkFrame() }
  nowTick = nowTick + 30
  boot.run(0, nil)
end

test("Resume waits for event row 0 when a stale non-zero row arrives first", function()
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ savedTarget = "rp" })
  bootToPhase3(boot)
  -- Stale cached frame for row 1 (from a previous scroll position) arrives first
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = evFrame(1, 3, "Sunday Club Bracket", 0x14) }
  nowTick = nowTick + 30
  local drawn = captureDrawText(function() boot.run(0, nil) end)
  nowTick = nowTick + 30
  drawn = captureDrawText(function() boot.run(0, nil) end)
  assertNotContains(drawn, "No active event", "must keep waiting for row 0 instead of failing")
  -- Row 0 (the live event) arrives
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = evFrame(0, 3, "Friday Open Qualifier", 0x13) }
  nowTick = nowTick + 30
  drawn = captureDrawText(function() boot.run(0, nil) end)
  assertContains(drawn, "RESUME", "resume button must appear once the live event row arrives")
  assertNotContains(drawn, "No active event", "live event must be found")
  local res = boot.run(EVT_VIRTUAL_ENTER, nil)
  assertTrue(type(res) == "table" and res.launch == "rp", "RESUME must reopen the saved Race Pilot view")
end)

test("Resume error screen jog wheel still moves focus after the link goes quiet", function()
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ savedTarget = "rd" })
  bootToPhase3(boot)
  -- Director with zero events -> "No active event" error with CHOOSE EVENT + FULL WIZARD
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = evFrame(0, 0, nil) }
  nowTick = nowTick + 30
  local drawn = captureDrawText(function() boot.run(0, nil) end)
  assertContains(drawn, "No active event", "expected event error")
  -- 6 seconds with no server frames (previously flipped into the offline overlay and pinned focus)
  nowTick = nowTick + 600
  boot.run(0, nil)
  nowTick = nowTick + 5
  boot.run(EVT_VIRTUAL_NEXT, nil)
  nowTick = nowTick + 5
  local r = boot.run(EVT_VIRTUAL_EXIT ~= nil and 0 or 0, nil)
  nowTick = nowTick + 5
  drawn = captureDrawText(function() r = boot.run(EVT_VIRTUAL_ENTER, nil) end)
  assertTrue(r ~= 1, "ENTER must not exit the app")
  assertNotContains(drawn, "Select event (3/3)", "jog wheel must move focus off CHOOSE EVENT onto FULL WIZARD")
end)

test("Identical telemetry frames skip the full-screen redraw", function()
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, canDirect = true, mySlot = 9, myName = "OneEye" })
  local main = {}
  for i = 1, 56 do main[i] = 0 end
  main[1], main[2], main[3], main[4] = 0xEA, 0xCE, 0x53, 0x17
  main[6] = 9; main[7] = 0x11
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = main }
  nowTick = nowTick + 30
  rp.run(0, nil)
  nowTick = nowTick + 30
  rp.run(0, nil)
  -- Same frame again 300 ms later: must not repaint
  local copy = {}
  for i = 1, 56 do copy[i] = main[i] end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = copy }
  nowTick = nowTick + 30
  local drawn = captureDrawText(function() rp.run(0, nil) end)
  assertEq(#drawn, 0, "identical frame must not trigger a redraw")
  -- A changed frame repaints immediately
  copy[7] = 0x13
  local changed = {}
  for i = 1, 56 do changed[i] = copy[i] end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = changed }
  nowTick = nowTick + 5
  drawn = captureDrawText(function() rp.run(0, nil) end)
  assertTrue(#drawn > 0, "changed frame must trigger a redraw")
end)

test("Button activation plays a click and Back is reachable with the jog wheel", function()
  local tones = 0
  local origTone = playTone
  playTone = function() tones = tones + 1 end
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, canDirect = true, mySlot = 9, myName = "OneEye" })
  rp.run(0, nil)
  -- Open the Profile row from the landing menu via the wheel
  local hb = rp.hitboxes()
  local prof
  for _, b in ipairs(hb) do if b.target == "MENU_PROFILE" then prof = b end end
  assertTrue(prof ~= nil, "MENU_PROFILE row expected")
  tones = 0
  nowTick = nowTick + 5
  rp.run(EVT_TOUCH_TAP, { x = prof.x + 20, y = prof.y + 10 })
  assertTrue(tones >= 1, "tapping a menu row must play a click")
  -- On the sub-page the header Back button must be in the wheel cycle (reachable via PREV from first item)
  nowTick = nowTick + 30
  rp.run(0, nil)
  hb = rp.hitboxes()
  local back
  for _, b in ipairs(hb) do if b.target == "BACK" then back = b end end
  assertTrue(back ~= nil, "BACK button expected on sub-page")
  assertTrue(not back.touchOnly, "BACK must not be touch-only")
  assertTrue(back.isBack == true, "BACK must be flagged isBack so the first wheel step skips it")
  local first = netUi.cycleWheel(hb, 0, EVT_VIRTUAL_NEXT, false)
  assertTrue(hb[first].target ~= "BACK", "first wheel step must land on content, not Back")
  local prev = netUi.cycleWheel(hb, 0, EVT_VIRTUAL_PREV, false)
  local foundBack = false
  local idx = first
  for _ = 1, #hb do
    idx = netUi.cycleWheel(hb, idx, EVT_VIRTUAL_PREV, false)
    if hb[idx].target == "BACK" then foundBack = true; break end
  end
  assertTrue(foundBack or (prev and hb[prev].target == "BACK"), "BACK must be reachable by rolling the wheel")
  playTone = origTone
end)

local function measureLcdOps(fn)
  local stats = { lvgl = 0, pt = 0, pixels = 0 }
  local oFill = lcd.drawFilledRectangle
  local oRect = lcd.drawRectangle
  local oLine = lcd.drawLine
  local oText = lcd.drawText
  local oCirc = lcd.drawFilledCircle
  local oPt   = lcd.drawPoint
  lcd.drawFilledRectangle = function(x, y, w, h, c)
    stats.lvgl = stats.lvgl + 1
    stats.pixels = stats.pixels + math.max(0, (w or 0)) * math.max(0, (h or 0))
    return oFill(x, y, w, h, c)
  end
  lcd.drawRectangle = function(x, y, w, h, c) stats.lvgl = stats.lvgl + 1; return oRect(x, y, w, h, c) end
  lcd.drawLine = function(x1, y1, x2, y2, p, c) stats.lvgl = stats.lvgl + 1; return oLine(x1, y1, x2, y2, p, c) end
  lcd.drawText = function(x, y, t, fl) stats.lvgl = stats.lvgl + 1; return oText(x, y, t, fl) end
  lcd.drawFilledCircle = function(x, y, r, c) stats.lvgl = stats.lvgl + 1; return oCirc(x, y, r, c) end
  lcd.drawPoint = function(x, y, c) stats.pt = stats.pt + 1; return oPt(x, y, c) end
  local ok, err = pcall(fn)
  lcd.drawFilledRectangle = oFill
  lcd.drawRectangle = oRect
  lcd.drawLine = oLine
  lcd.drawText = oText
  lcd.drawFilledCircle = oCirc
  lcd.drawPoint = oPt
  if not ok then error(err, 2) end
  return stats
end

local function makeRaceTrackTimersFrame()
  -- Page 0x12 with flags bit 0x10 (Race Track Rules + 4 timers: 3 on-track, 1 off-track)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x12
  d[5] = 0x10        -- Race Track Rules flag
  d[6] = 5           -- minLapSec = 5s
  d[7] = 55          -- rfSensPct = 55%
  d[8] = 60          -- maxLapSec = 60s
  d[11] = 15         -- minCrossCs = 0.15s
  d[12] = 0x40 + 0x20 + 2 -- hasRfSens + PEAK beep
  d[15] = 4          -- 4 timers total
  local timers = {
    { tid = 1, fl = 0x01 + 0x02 + 0x04 + (1 * 16), batt = 94, lbl = "H1" },
    { tid = 2, fl = 0x01 + 0x02 + (2 * 16),        batt = 88, lbl = "T1" },
    { tid = 3, fl = 0x01 + 0x02 + (3 * 16),        batt = 82, lbl = "T2" },
    { tid = 4, fl = 0x01,                          batt = 77, lbl = "T3" },
  }
  for i, tm in ipairs(timers) do
    local tb = 17 + (i - 1) * 6
    d[tb] = tm.tid
    d[tb + 1] = tm.fl
    d[tb + 2] = tm.batt
    for c = 1, #tm.lbl do d[tb + 2 + c] = string.byte(tm.lbl, c) end
  end
  return d
end

test("Static screens do zero idle redraws even when backpack Wi-Fi RSSI jitters every 1.5s", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  local runPkt = {}
  for i = 1, 56 do runPkt[i] = 0 end
  runPkt[1], runPkt[2], runPkt[3], runPkt[4] = 0xEA, 0xCE, 0x53, 0x11
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpLinkFrame() }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
  nowTick = nowTick + 20
  rd.run(0, nil)

  -- Simulate 20 poll intervals (7.0 seconds) with identical server telemetry + jittering PAGE_BP_LINK RSSI (d[6])
  local redraws = 0
  for step = 1, 20 do
    local bp = bpLinkFrame()
    bp[6] = 48 + (step % 5) -- fluctuating Wi-Fi RSSI
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
    local rpCopy = {}
    for i = 1, 56 do rpCopy[i] = runPkt[i] end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = rpCopy }
    nowTick = nowTick + 35
    local st = measureLcdOps(function() rd.run(0, nil) end)
    if st.lvgl > 0 then redraws = redraws + 1 end
  end
  assertEq(redraws, 0, "static screen must execute 0 idle LVGL redraws across 7s of Wi-Fi RSSI jitter")
end)

test("Track Gates & Rules render within tight pixel budget and use <10 LVGL ops on jog-wheel steps", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  rd.run(0, nil)

  -- Main Menu jog-wheel step must use partial repaint (<= 10 LVGL ops, no full 480x272 wipe)
  nowTick = nowTick + 5
  local menuStep = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(menuStep.lvgl > 0 and menuStep.lvgl <= 10, "menu wheel step must partial-repaint (got lvgl=" .. tostring(menuStep.lvgl) .. ")")
  assertTrue(menuStep.pixels < 80000, "menu wheel step must only repaint 2 rows, not full 480x272 screen (got px=" .. tostring(menuStep.pixels) .. ")")
  nowTick = nowTick + 5
  rd.run(EVT_VIRTUAL_PREV, nil) -- back to Track row

  -- Enter Track BEFORE Track telemetry arrives (#tList == 0 on frame 1), then deliver 4 timers on frame 2
  nowTick = nowTick + 5
  rd.run(EVT_VIRTUAL_ENTER, nil)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRaceTrackTimersFrame() }
  nowTick = nowTick + 10
  local fullGates = measureLcdOps(function() rd.run(0, nil) end)
  assertTrue(fullGates.lvgl > 0 and fullGates.lvgl <= 105, "Track Gates LVGL ops within watchdog budget (got " .. tostring(fullGates.lvgl) .. ")")
  assertTrue(fullGates.pt < 1850, "Track Gates drawPoint count must stay < 1850 (down from 3657, got " .. tostring(fullGates.pt) .. ")")

  -- Jog-wheel steps inside Track Gates must auto-focus timer controls and partial-repaint in <= 8 LVGL ops!
  for step = 1, 4 do
    nowTick = nowTick + 4
    local wSt = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
    assertTrue(wSt.lvgl > 0 and wSt.lvgl <= 8, "Track Gates wheel step " .. step .. " must partial-repaint in <= 8 LVGL ops (got " .. tostring(wSt.lvgl) .. ")")
    assertTrue(wSt.pixels < 5000, "Track Gates wheel step must only repaint the two tiny buttons")
    assertTrue(wSt.pt <= 140, "Track Gates wheel step must draw <= 140 points (got " .. tostring(wSt.pt) .. ")")
  end

  -- Switch to Rules sub-tab, focus Min Lap Time, press ENTER into ruleEdit, and spin wheel
  local hbs = rd.hitboxes()
  local rulesTab = nil
  for _, b in ipairs(hbs) do if b.target == "Rules" then rulesTab = b; break end end
  assertTrue(rulesTab ~= nil, "expected Rules segmented tab")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = rulesTab.x + 15, y = rulesTab.y + 10 })

  -- Jog-wheel step from Min Lap Time -> Max Lap Time -> back to Min Lap Time must partial-repaint
  nowTick = nowTick + 4
  local ruleRowStep = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(ruleRowStep.lvgl > 0 and ruleRowStep.lvgl <= 16, "Track Rules row wheel step must partial-repaint (got " .. tostring(ruleRowStep.lvgl) .. ")")
  assertTrue(ruleRowStep.pixels < 35000, "Track Rules row wheel step must not wipe full screen")
  nowTick = nowTick + 4
  rd.run(EVT_VIRTUAL_PREV, nil)

  -- Enter ruleEdit on Min Lap Time and dial value up with wheel: must partial-repaint value box in <= 6 LVGL ops!
  nowTick = nowTick + 4
  rd.run(EVT_VIRTUAL_ENTER, nil)
  nowTick = nowTick + 4
  local drawnVal = {}
  local dialSt = measureLcdOps(function()
    drawnVal = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  end)
  assertContains(drawnVal, "6s", "dialing Min Lap Time from 5s must render 6s immediately")
  assertTrue(dialSt.lvgl > 0 and dialSt.lvgl <= 6, "ruleEdit wheel dial must partial-repaint value box in <= 6 LVGL ops (got " .. tostring(dialSt.lvgl) .. ")")
end)
