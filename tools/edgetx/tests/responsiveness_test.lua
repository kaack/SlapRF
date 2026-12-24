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

test("Buttons play beep without haptic, and jog-wheel movement plays a crisp tick beep", function()
  local tones, haptics = 0, 0
  local origTone, origHap = playTone, playHaptic
  playTone = function() tones = tones + 1 end
  playHaptic = function() haptics = haptics + 1 end

  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  rd.run(0, nil)

  -- Jog-wheel NEXT & PREV must play a tone and zero haptics
  tones, haptics = 0, 0
  nowTick = nowTick + 4
  rd.run(EVT_VIRTUAL_NEXT, nil)
  assertEq(tones, 1, "jog wheel NEXT must play 1 tick beep")
  assertEq(haptics, 0, "jog wheel NEXT must not trigger haptic")

  tones, haptics = 0, 0
  nowTick = nowTick + 4
  rd.run(EVT_VIRTUAL_PREV, nil)
  assertEq(tones, 1, "jog wheel PREV must play 1 tick beep")
  assertEq(haptics, 0, "jog wheel PREV must not trigger haptic")

  -- ENTER activation must play a tone and zero haptics
  tones, haptics = 0, 0
  nowTick = nowTick + 4
  rd.run(EVT_VIRTUAL_ENTER, nil)
  assertTrue(tones >= 1, "button press must play click beep")
  assertEq(haptics, 0, "button press must not trigger haptic")

  playTone, playHaptic = origTone, origHap
end)

local function makeHeatFullFrame(hi, total)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x1D
  d[5] = 0x02 -- hasNextHeat
  d[6] = 1    -- active heatIdx = 1
  d[7] = total
  d[8] = hi
  d[10] = (hi == 0) and 2 or 1
  local lbl = "H" .. tostring(hi + 1)
  for c = 1, #lbl do d[10 + c] = string.byte(lbl, c) end
  local names = { "OneEye", "Blaze", "Ghost", "Nova" }
  for s = 1, 4 do
    local b = 17 + (s - 1) * 10
    d[b] = 0x10 + (s * 2 - 1)
    local nm = names[s]
    for c = 1, #nm do d[b + c] = string.byte(nm, c) end
  end
  return d
end

local function makeRaceRosterChunk(start, total)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x12
  d[5] = 0x41 -- Roster flag + active
  d[6] = 0x80 + start
  d[7] = total
  d[8] = total
  for r = 0, 3 do
    local idx = start + r
    if idx < total then
      local base = 11 + r * 11
      local nm = "Pil" .. tostring(idx + 1)
      for c = 1, #nm do d[base + c - 1] = string.byte(nm, c) end
      d[base + 6] = 0x11 + (idx % 4)
      d[base + 7] = idx + 1
      d[base + 8] = 1 -- checked in active
    end
  end
  return d
end

local function makeRaceQueueChunk(start, total)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x12
  d[5] = 0x21 -- Flight Queue flag + active
  d[6] = 0x80 + start
  d[7] = 3
  d[8] = total
  for r = 0, 3 do
    local idx = start + r
    if idx < total then
      local base = 11 + r * 11
      local nm = "Que" .. tostring(idx + 1)
      for c = 1, #nm do d[base + c - 1] = string.byte(nm, c) end
      d[base + 6] = 0x11 + (idx % 4)
      d[base + 7] = idx + 1
      d[base + 8] = (idx % 2 == 0) and 1 or 0
      d[base + 9] = 1
      d[base + 10] = idx
    end
  end
  return d
end

test("RD Schedule, Pilots Roster, and Queue do 0 idle redraws across multi-chunk polling and fast-repaint on wheel", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  local runPkt = {}
  for i = 1, 56 do runPkt[i] = 0 end
  runPkt[1], runPkt[2], runPkt[3], runPkt[4] = 0xEA, 0xCE, 0x53, 0x11
  runPkt[5] = 0x01; runPkt[6] = 0x08 + 1 -- isRace + isOpenQual + staged
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
  nowTick = nowTick + 10
  rd.run(0, nil)

  -- 1) Navigate to Schedule (MENU_HEATS)
  local hbs = rd.hitboxes()
  local schedRow
  for _, b in ipairs(hbs) do if b.target == "MENU_HEATS" then schedRow = b; break end end
  assertTrue(schedRow ~= nil, "expected MENU_HEATS on Open Qualifier RD menu")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = schedRow.x + 30, y = schedRow.y + 12 })

  -- Hydrate all 6 heats once
  for hi = 0, 5 do
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeHeatFullFrame(hi, 6) }
    nowTick = nowTick + 5
    rd.run(0, nil)
  end
  -- Next 12 round-robin poll replies for heats 0..5 must produce ZERO idle redraws!
  local idleRedraws = 0
  for step = 0, 11 do
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeHeatFullFrame(step % 6, 6) }
    nowTick = nowTick + 36
    local st = measureLcdOps(function() rd.run(0, nil) end)
    if st.lvgl > 0 then idleRedraws = idleRedraws + 1 end
  end
  assertEq(idleRedraws, 0, "Schedule must execute 0 idle redraws across round-robin 0x1D polls")

  -- Jog-wheel steps across the 5 Schedule heat rows must partial-repaint in <= 10 LVGL ops!
  for step = 1, 3 do
    nowTick = nowTick + 4
    local wSt = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
    assertTrue(wSt.lvgl > 0 and wSt.lvgl <= 10, "Schedule row wheel step must use <= 10 LVGL ops (got " .. tostring(wSt.lvgl) .. ")")
    assertTrue(wSt.pixels < 7000, "Schedule row wheel step must fill < 7,000 px (got " .. tostring(wSt.pixels) .. ")")
  end

  -- 2) Return to Menu and open Pilots Roster (tab == 5)
  nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil)
  hbs = rd.hitboxes()
  local pilRow
  for _, b in ipairs(hbs) do if b.target == "MENU_PILOTS" then pilRow = b; break end end
  assertTrue(pilRow ~= nil, "expected MENU_PILOTS")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = pilRow.x + 30, y = pilRow.y + 12 })

  for _, stOff in ipairs({ 0, 4, 8 }) do
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRaceRosterChunk(stOff, 10) }
    nowTick = nowTick + 5
    rd.run(0, nil)
  end
  -- Multi-chunk round-robin 0, 4, 8 must do 0 idle redraws
  idleRedraws = 0
  for step = 0, 8 do
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRaceRosterChunk((step % 3) * 4, 10) }
    nowTick = nowTick + 36
    local st = measureLcdOps(function() rd.run(0, nil) end)
    if st.lvgl > 0 then idleRedraws = idleRedraws + 1 end
  end
  assertEq(idleRedraws, 0, "RD Pilots Roster must execute 0 idle redraws across multi-chunk 0x12 polls")

  -- Jog-wheel step from Pilot 1 -> Pilot 2 must partial-repaint only 2 rows (< 50,000 px vs >200,000 px full screen)
  nowTick = nowTick + 4
  local rosStep = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(rosStep.lvgl > 0 and rosStep.lvgl <= 40, "RD Roster wheel step must partial-repaint (got lvgl=" .. tostring(rosStep.lvgl) .. ")")
  assertTrue(rosStep.pixels < 50000, "RD Roster wheel step must not full-screen wipe (got px=" .. tostring(rosStep.pixels) .. ")")

  -- Press ENTER to edit Pilot 2 inline, then roll wheel across [Toggle] -> [AWY] -> [DQ]: single-row repaint!
  nowTick = nowTick + 4
  rd.run(EVT_VIRTUAL_ENTER, nil)
  nowTick = nowTick + 4
  local subStep = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(subStep.lvgl > 0 and subStep.lvgl <= 22, "RD Roster inline sub-control wheel step must partial-repaint 1 row (got " .. tostring(subStep.lvgl) .. ")")
  assertTrue(subStep.pixels < 26000, "RD Roster inline sub-control must repaint < 26,000 px")

  -- 3) Exit inline edit -> exit roster list -> return to Menu and open Flight Queue (tab == 6)
  nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil)
  hbs = rd.hitboxes()
  local qRow
  for _, b in ipairs(hbs) do if b.target == "MENU_QUEUE" then qRow = b; break end end
  assertTrue(qRow ~= nil, "expected MENU_QUEUE")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = qRow.x + 30, y = qRow.y + 12 })

  for _, stOff in ipairs({ 0, 4, 8 }) do
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRaceQueueChunk(stOff, 10) }
    nowTick = nowTick + 5
    rd.run(0, nil)
  end
  idleRedraws = 0
  for step = 0, 8 do
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRaceQueueChunk((step % 3) * 4, 10) }
    nowTick = nowTick + 36
    local st = measureLcdOps(function() rd.run(0, nil) end)
    if st.lvgl > 0 then idleRedraws = idleRedraws + 1 end
  end
  assertEq(idleRedraws, 0, "RD Flight Queue must execute 0 idle redraws across multi-chunk 0x12 polls")

  -- Jog-wheel step on Queue rows + inline [+ Queue / - Dequeue] <-> [AWY|RDY] sub-control cycling
  nowTick = nowTick + 4
  local qStep = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(qStep.lvgl > 0 and qStep.lvgl <= 36, "RD Queue wheel step must partial-repaint (got lvgl=" .. tostring(qStep.lvgl) .. ")")
  assertTrue(qStep.pixels < 50000, "RD Queue wheel step must not full-screen wipe")
  nowTick = nowTick + 4
  rd.run(EVT_VIRTUAL_ENTER, nil)
  nowTick = nowTick + 4
  local qSub = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(qSub.lvgl > 0 and qSub.lvgl <= 20, "RD Queue inline sub-control wheel step must partial-repaint 1 row (got " .. tostring(qSub.lvgl) .. ")")
end)

test("PD Pilots Roster & Laps ignore ticking 1 Hz practice clock and partial-repaint on wheel", function()
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, mySlot = 1, myName = "OneEye" })
  pd.run(0, nil)

  local function makePracRosterFrame(start, total, clkSec)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x13
    d[5] = 0x01 -- running
    d[6] = 0x80 + start
    d[7] = clkSec % 256
    d[8] = math.floor(clkSec / 256)
    d[11] = total
    for r = 0, 3 do
      local idx = start + r
      if idx < total then
        local base = 13 + r * 11
        local nm = "Prac" .. tostring(idx + 1)
        for c = 1, #nm do d[base + c - 1] = string.byte(nm, c) end
        d[base + 6] = 0x80 + 0x10 + ((idx % 8) + 1)
        d[base + 7] = idx + 1
      end
    end
    return d
  end

  local hbs = pd.hitboxes()
  local pilRow
  for _, b in ipairs(hbs) do if b.target == "MENU_PILOTS" then pilRow = b; break end end
  assertTrue(pilRow ~= nil, "expected MENU_PILOTS on PD menu")
  nowTick = nowTick + 5
  pd.run(EVT_TOUCH_TAP, { x = pilRow.x + 30, y = pilRow.y + 10 })

  for _, stOff in ipairs({ 0, 4 }) do
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makePracRosterFrame(stOff, 8, 120) }
    nowTick = nowTick + 5
    pd.run(0, nil)
  end

  -- Even as Practice clock ticks 121s..130s across alternating chunks 0 and 4, PD Pilots Roster must do 0 idle redraws!
  local idleRedraws = 0
  for sec = 121, 130 do
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makePracRosterFrame(((sec % 2) * 4), 8, sec) }
    nowTick = nowTick + 40
    local st = measureLcdOps(function() pd.run(0, nil) end)
    if st.lvgl > 0 then idleRedraws = idleRedraws + 1 end
  end
  assertEq(idleRedraws, 0, "PD Pilots Roster must do 0 redraws while 1 Hz practice clock ticks in 0x13 packets")

  -- Move focus between pilots (auto-focused on Pilot 1 once roster hydrates), and toggle inline [Toggle] <-> [Ch]
  nowTick = nowTick + 4
  local pStep = measureLcdOps(function() pd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(pStep.lvgl > 0 and pStep.lvgl <= 22, "PD Roster row wheel step must partial-repaint (got " .. tostring(pStep.lvgl) .. ")")
  assertTrue(pStep.pixels < 42000, "PD Roster row wheel step must not wipe full screen")
  nowTick = nowTick + 4
  pd.run(EVT_VIRTUAL_ENTER, nil)
  nowTick = nowTick + 4
  local pSub = measureLcdOps(function() pd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(pSub.lvgl > 0 and pSub.lvgl <= 16, "PD Roster inline sub-control wheel step must partial-repaint 1 row (got " .. tostring(pSub.lvgl) .. ")")

  -- Tap ROSTER_FILTER to open Keyboard: must do 0 idle 450ms redraws and <= 6 LVGL ops per key-to-key wheel step!
  local khbs = pd.hitboxes()
  local fltBtn
  for _, b in ipairs(khbs) do if b.target == "ROSTER_FILTER" then fltBtn = b; break end end
  assertTrue(fltBtn ~= nil, "expected ROSTER_FILTER")
  nowTick = nowTick + 4
  pd.run(EVT_TOUCH_TAP, { x = fltBtn.x + 20, y = fltBtn.y + 10 })
  local kbIdle = 0
  for _ = 1, 6 do
    nowTick = nowTick + 50
    local kSt = measureLcdOps(function() pd.run(0, nil) end)
    if kSt.lvgl > 0 then kbIdle = kbIdle + 1 end
  end
  assertEq(kbIdle, 0, "Keyboard must do 0 idle redraws when not in caret/inline edit mode")
  nowTick = nowTick + 4; pd.run(EVT_VIRTUAL_NEXT, nil) -- KB_FIELD
  nowTick = nowTick + 4; pd.run(EVT_VIRTUAL_NEXT, nil) -- KB_BKSP
  nowTick = nowTick + 4; pd.run(EVT_VIRTUAL_NEXT, nil) -- KEY_1
  nowTick = nowTick + 4
  local keyStep = measureLcdOps(function() pd.run(EVT_VIRTUAL_NEXT, nil) end) -- KEY_1 -> KEY_2
  assertTrue(keyStep.lvgl > 0 and keyStep.lvgl <= 6, "Keyboard key-to-key wheel step must use <= 6 LVGL ops (got " .. tostring(keyStep.lvgl) .. ")")
end)

test("PP My Practice / Channels & Keyboard do 0 idle redraws and <10 LVGL ops per wheel step", function()
  local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(prim, netUi)
  pp.init({ unified = true, canDirect = true, mySlot = 1, myName = "OneEye" })

  local function makePpMain(isExt)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x15
    d[5] = 0x0B -- running + onTrack + inSess
    d[6] = 1
    d[7] = 0x11 -- R1
    if isExt then
      d[25] = 0xFD
    else
      for i = 0, 7 do
        local base = 25 + i * 4
        d[base] = (i == 0) and (1 + 8) or 0
        d[base + 1] = 0x10 + (i + 1)
      end
    end
    return d
  end

  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makePpMain(false) }
  nowTick = nowTick + 10
  pp.run(0, nil)

  -- Open My Practice (tab == 1) and alternate normal 0x15 + 0xFD extended MyLaps: must do 0 idle redraws once hydrated!
  local hbs = pp.hitboxes()
  local myRow
  for _, b in ipairs(hbs) do if b.target == "MENU_MY_LAPS" then myRow = b; break end end
  assertTrue(myRow ~= nil, "expected MENU_MY_LAPS")
  nowTick = nowTick + 5
  pp.run(EVT_TOUCH_TAP, { x = myRow.x + 30, y = myRow.y + 10 })
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makePpMain(false) }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makePpMain(true) }
  nowTick = nowTick + 10
  pp.run(0, nil)

  local idleRedraws = 0
  for step = 1, 10 do
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makePpMain((step % 2) == 0) }
    nowTick = nowTick + 40
    local st = measureLcdOps(function() pp.run(0, nil) end)
    if st.lvgl > 0 then idleRedraws = idleRedraws + 1 end
  end
  assertEq(idleRedraws, 0, "PP My Practice must do 0 idle redraws when alternating 0x15 Main and 0xFD MyLaps")

  -- Switch to Channels (tab == 2) via PAGE> and roll wheel across channel cards (CH_R1 -> CH_R2): <= 8 LVGL ops, 0 px filled!
  nowTick = nowTick + 5
  pp.run(EVT_VIRTUAL_NEXT_PAGE, nil)
  nowTick = nowTick + 4; pp.run(EVT_VIRTUAL_NEXT, nil) -- BAND_PICKER
  nowTick = nowTick + 4; pp.run(EVT_VIRTUAL_NEXT, nil) -- CH_R1
  nowTick = nowTick + 4
  local chStep = measureLcdOps(function() pp.run(EVT_VIRTUAL_NEXT, nil) end) -- CH_R1 -> CH_R2
  assertTrue(chStep.lvgl > 0 and chStep.lvgl <= 10, "PP Channels wheel step must partial-repaint card borders in <= 10 LVGL ops (got " .. tostring(chStep.lvgl) .. ")")
  assertEq(chStep.pixels, 0, "PP Channels card border repaint must fill 0 interior pixels")
end)
