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
  -- Open the Profile tile from the landing menu (scroll carousel until MENU_PROFILE is visible)
  local prof
  for _ = 1, 6 do
    for _, b in ipairs(rp.hitboxes()) do if b.x and b.target == "MENU_PROFILE" then prof = b; break end end
    if prof then break end
    nowTick = nowTick + 2
    rp.run(EVT_VIRTUAL_NEXT, nil)
  end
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
  local oBmp  = lcd.drawBitmap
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
  lcd.drawBitmap = function(b, x, y, sc) stats.lvgl = stats.lvgl + 1; return oBmp(b, x, y, sc) end
  lcd.drawPoint = function(x, y, c) stats.pt = stats.pt + 1; return oPt(x, y, c) end
  local ok, err = pcall(fn)
  lcd.drawFilledRectangle = oFill
  lcd.drawRectangle = oRect
  lcd.drawLine = oLine
  lcd.drawText = oText
  lcd.drawFilledCircle = oCirc
  lcd.drawBitmap = oBmp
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

  -- Carousel Main Menu step stays well inside 135 LVGL watchdog budget; List mode step partial-repaints in <= 10 LVGL ops
  nowTick = nowTick + 5
  local carStep = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(carStep.lvgl > 0 and carStep.lvgl <= 90, "carousel wheel step must stay well inside 135 LVGL budget (got lvgl=" .. tostring(carStep.lvgl) .. ")")
  prim.setMenuStyle("list")
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  rd.run(0, nil)
  nowTick = nowTick + 5
  local menuStep = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(menuStep.lvgl > 0 and menuStep.lvgl <= 10, "list menu wheel step must partial-repaint (got lvgl=" .. tostring(menuStep.lvgl) .. ")")
  assertTrue(menuStep.pixels < 80000, "list menu wheel step must only repaint 2 rows, not full 480x272 screen (got px=" .. tostring(menuStep.pixels) .. ")")
  prim.setMenuStyle("carousel")
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  rd.run(0, nil)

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
    assertTrue(wSt.pt <= 250, "Track Gates wheel step must draw <= 250 points (got " .. tostring(wSt.pt) .. ")")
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
  local schedRow
  for _ = 1, 6 do
    for _, b in ipairs(rd.hitboxes()) do if b.x and b.target == "MENU_HEATS" then schedRow = b; break end end
    if schedRow then break end
    nowTick = nowTick + 2
    rd.run(EVT_VIRTUAL_NEXT, nil)
  end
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
  for step = 1, 4 do
    nowTick = nowTick + 4
    local wSt = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
    assertTrue(wSt.lvgl > 0 and wSt.lvgl <= 10, "Schedule row wheel step must use <= 10 LVGL ops (got " .. tostring(wSt.lvgl) .. ")")
    assertTrue(wSt.pixels < 7000, "Schedule row wheel step must fill < 7,000 px (got " .. tostring(wSt.pixels) .. ")")
  end
  -- Rolling past row 5 (into Heat 6) must partial-repaint ONLY the 5-row list window, never a full 480x272 screen wipe!
  nowTick = nowTick + 4
  local schedScrollText = {}
  local schedScrollOps = measureLcdOps(function()
    schedScrollText = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  end)
  assertContains(schedScrollText, "H6", "Schedule jog-wheel scroll past row 5 must reveal Heat 6")
  assertTrue(schedScrollOps.lvgl <= 75, "Flat borderless Schedule scroll must use <= 75 LVGL ops (got " .. tostring(schedScrollOps.lvgl) .. ")")
  assertTrue(schedScrollOps.pixels < 65000, "Flat borderless Schedule scroll must paint < 65,000 px (got px=" .. tostring(schedScrollOps.pixels) .. ")")

  -- 2) Return to Menu and open Pilots Roster (tab == 5)
  nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil)
  local pilRow
  for _ = 1, 6 do
    for _, b in ipairs(rd.hitboxes()) do if b.x and b.target == "MENU_PILOTS" then pilRow = b; break end end
    if pilRow then break end
    nowTick = nowTick + 2
    rd.run(EVT_VIRTUAL_PREV, nil)
  end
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

  -- Jog-wheel step from Pilot 1 -> Pilot 2 must repaint ONLY the 15px focus gutter (<= 6 LVGL ops, < 2,000 px)!
  nowTick = nowTick + 4
  local rosStep = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(rosStep.lvgl > 0 and rosStep.lvgl <= 6, "RD Roster wheel step must repaint focus gutter in <= 6 LVGL ops (got lvgl=" .. tostring(rosStep.lvgl) .. ")")
  assertTrue(rosStep.pixels < 2000, "RD Roster wheel step must only paint focus gutter (got px=" .. tostring(rosStep.pixels) .. ")")

  -- Press ENTER to edit Pilot 2 inline, then roll wheel across [Toggle] -> [AWY] -> [DQ]: single-row repaint!
  nowTick = nowTick + 4
  rd.run(EVT_VIRTUAL_ENTER, nil)
  nowTick = nowTick + 4
  local subStep = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(subStep.lvgl > 0 and subStep.lvgl <= 26, "RD Roster inline sub-control wheel step must partial-repaint 1 row (got " .. tostring(subStep.lvgl) .. ")")
  assertTrue(subStep.pixels < 26000, "RD Roster inline sub-control must repaint < 26,000 px")

  -- 3) Exit inline edit -> exit roster list -> return to Menu and open Flight Queue (tab == 6)
  nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil)
  local qRow
  for _ = 1, 6 do
    for _, b in ipairs(rd.hitboxes()) do if b.x and b.target == "MENU_QUEUE" then qRow = b; break end end
    if qRow then break end
    nowTick = nowTick + 2
    rd.run(EVT_VIRTUAL_NEXT, nil)
  end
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

  -- Jog-wheel step on Queue rows must repaint ONLY the 15px focus gutter (<= 6 LVGL ops, < 2,000 px)!
  nowTick = nowTick + 4
  local qStep = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(qStep.lvgl > 0 and qStep.lvgl <= 6, "RD Queue wheel step must repaint focus gutter in <= 6 LVGL ops (got lvgl=" .. tostring(qStep.lvgl) .. ")")
  assertTrue(qStep.pixels < 2000, "RD Queue wheel step must only paint focus gutter (got px=" .. tostring(qStep.pixels) .. ")")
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

  -- Tap ROSTER_FILTER to open staggered QWERTY Keyboard: must have no left/right caret buttons,
  -- stay <= 135 LVGL ops full screen, do 0 idle redraws, and use <= 10 LVGL ops per key-to-key wheel step!
  local khbs = pd.hitboxes()
  local fltBtn
  for _, b in ipairs(khbs) do if b.target == "ROSTER_FILTER" then fltBtn = b; break end end
  assertTrue(fltBtn ~= nil, "expected ROSTER_FILTER")
  nowTick = nowTick + 4
  local openKbOps = measureLcdOps(function()
    pd.run(EVT_TOUCH_TAP, { x = fltBtn.x + 20, y = fltBtn.y + 10 })
  end)
  assertTrue(openKbOps.lvgl <= 135, "Staggered QWERTY keyboard full draw must stay <= 135 LVGL ops (got " .. tostring(openKbOps.lvgl) .. ")")
  local kbBtns = pd.hitboxes()
  local kbMap = {}
  for _, b in ipairs(kbBtns) do kbMap[b.target] = b end
  assertTrue(kbMap["KB_SYM"] ~= nil and kbMap["KB_BKSP"] ~= nil and kbMap["KB_CAPS"] ~= nil and kbMap["KB_ENTER"] ~= nil, "expected staggered QWERTY modifier keys (1#, Backspace, ABC, Enter)")
  assertTrue(kbMap["KEY__"] ~= nil and kbMap["KEY_-"] ~= nil and kbMap["KEY_."] ~= nil and kbMap["KEY_,"] ~= nil and kbMap["KEY_:"] ~= nil, "expected Row 3 punctuation keys (_, -, ., ,, :)")
  assertTrue(kbMap["KB_CANCEL"] ~= nil and kbMap["KB_SPACE"] ~= nil and kbMap["KB_SUBMIT"] ~= nil, "expected Row 4 Dismiss, Spacebar, and Checkmark keys")
  assertTrue(kbMap["KB_LEFT"] == nil and kbMap["KB_RIGHT"] == nil and kbMap["KB_PREV"] == nil and kbMap["KB_NEXT"] == nil, "must omit left/right caret buttons on Row 4")
  local kbIdle = 0
  for _ = 1, 6 do
    nowTick = nowTick + 50
    local kSt = measureLcdOps(function() pd.run(0, nil) end)
    if kSt.lvgl > 0 then kbIdle = kbIdle + 1 end
  end
  assertEq(kbIdle, 0, "Keyboard must do 0 idle redraws when not in caret/inline edit mode")
  nowTick = nowTick + 4; pd.run(EVT_VIRTUAL_NEXT, nil) -- KB_SYM (1#, skips KB_BACK & touchOnly KB_FIELD!)
  nowTick = nowTick + 4; pd.run(EVT_VIRTUAL_NEXT, nil) -- KEY_q / KEY_Q
  nowTick = nowTick + 4
  local keyStep = measureLcdOps(function() pd.run(EVT_VIRTUAL_NEXT, nil) end) -- KEY_q -> KEY_w
  assertTrue(keyStep.lvgl > 0 and keyStep.lvgl <= 10, "Keyboard key-to-key wheel step must use <= 10 LVGL ops (got " .. tostring(keyStep.lvgl) .. ")")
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
  assertTrue(chStep.lvgl <= 10 and (chStep.lvgl > 0 or chStep.pt > 0), "PP Channels wheel step must partial-repaint card borders in <= 10 LVGL ops (got lvgl=" .. tostring(chStep.lvgl) .. ", pt=" .. tostring(chStep.pt) .. ")")
  assertEq(chStep.pixels, 0, "PP Channels card border repaint must fill 0 interior pixels")
end)

test("Unified SlapRF.lua preloads shared UI + boot during splash and caches active event pair cleanly", function()
  local loadCalls = {}
  local origLoad = loadScript
  loadScript = function(p, mode)
    loadCalls[#loadCalls + 1] = p
    return origLoad(p, mode)
  end

  local okTest, errTest = pcall(function()
    local app = assert(origLoad("/SCRIPTS/TOOLS/SlapRF.lua"))()
    app.init()
    loadCalls = {}

    -- Tick 0 must wipe the stale SDRAM framebuffer immediately with ZERO blocking loadScript calls!
    nowTick = nowTick + 4
    local tick0 = measureLcdOps(function() app.run(0, nil) end)
    assertEq(#loadCalls, 0, "Tick 0 (stage 0) must flush clean screen before any blocking SD loadScript()")
    assertTrue(tick0.pixels >= 480 * 272, "Tick 0 (stage 0) must wipe full 480x272 framebuffer")

    -- Step through the inline LUA_HOOKCOUNT-safe splash preload pipeline (ldr_color + stages 1..14 + init tick)
    for step = 1, 18 do
      nowTick = nowTick + 12
      local m = measureLcdOps(function() app.run(0, nil) end)
      assertTrue(m.lvgl <= 135, "Splash batch-load frame " .. tostring(step) .. " exceeded watchdog LVGL budget: " .. tostring(m.lvgl))
    end

    -- Color loader (ldr_color) + shared UI modules (ui_prim, ui_net, ui_laps, ui_sig) + boot_color = 6 modules preloaded at splash
    assertEq(#loadCalls, 6, "Expected 6 ldr+shared+boot Color modules preloaded during splash, got " .. tostring(#loadCalls))
    loadCalls = {}

    -- Feed connected BP Wi-Fi ("OpenTrack") -> join -> BP link (flags 0x81 = serverKnown + elrsUidSynced) -> CONTINUE
    local wf = { 0xEA, 0xCE, 0x53, 0x0F, 0, 0x01, 0, 0, 1, 0, 0x01, 50 }
    local ss = "OpenTrack"
    for i = 1, 20 do wf[12 + i] = (i <= #ss) and string.byte(ss, i) or 0 end
    for i = 33, 56 do wf[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = wf }
    nowTick = nowTick + 10
    app.run(0, nil)
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_ENTER, nil) -- enter pre-focused WIFI_LIST container
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_ENTER, nil) -- select OpenTrack -> joinPhase=1

    local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 28, 0x81, 0, 0, 192, 168, 1, 26, 0x9A, 0x1F }
    for i = 20, 56 do bp[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
    nowTick = nowTick + 135
    app.run(0, nil) -- WI-FI CONNECTED
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_ENTER, nil) -- CONTINUE -> Step 2 Pilot Profile

    -- Feed Director session frame (d[5] = 0x80 | 0x01 isDirector | 0x04 uidBound, active Race row rf=0x13)
    local ev = evFrame(0, 1, "Saturday OQ", 0x13)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
    nowTick = nowTick + 25
    app.run(0, nil) -- SLAPRF SERVER FOUND (discoveryAckPending)
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_ENTER, nil) -- CONTINUE -> Step 2 Pilot Profile
    -- CONTINUE is pre-focused on Step 2 Pilot Profile -> Step 3 Event Picker
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_ENTER, nil)

    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
    nowTick = nowTick + 25
    app.run(0, nil)
    local hbs = app.hitboxes()
    local evBtn
    for _, b in ipairs(hbs) do if b.target == "EV_1" then evBtn = b; break end end
    assertTrue(evBtn ~= nil, "expected EV_1 on Step 3 Event Picker")
    nowTick = nowTick + 5
    app.run(EVT_TOUCH_TAP, { x = evBtn.x + 20, y = evBtn.y + 12 }) -- Open EV_1!

    -- Event Confirmation screen presents single DET_OPEN button; tap DET_OPEN to launch rd_color
    hbs = app.hitboxes()
    for _, b in ipairs(hbs) do
      if b.target == "DET_OPEN" then
        nowTick = nowTick + 5
        app.run(EVT_TOUCH_TAP, { x = b.x + 20, y = b.y + 12 })
        break
      end
    end
    for _ = 1, 5 do
      nowTick = nowTick + 2
      app.run(0, nil)
    end
    assertTrue(#loadCalls <= 2, "Launching Race Director preloads at most rd_color + companion rp_color (got " .. tostring(#loadCalls) .. ")")
    loadCalls = {}

    hbs = app.hitboxes()
    local sawMenuRun = nil
    for _, b in ipairs(hbs) do
      if b.target == "MENU_RUN" then sawMenuRun = b end
    end
    assertTrue(sawMenuRun ~= nil, "Race Director Home Menu must render cleanly")

    -- Scroll to Signals (row 6 of Home Menu) and open it: ui_sig was preloaded at splash, so 0 loadScript calls!
    local sawSig = nil
    for _ = 1, 7 do
      hbs = app.hitboxes()
      for _, b in ipairs(hbs) do
        if b.target == "MENU_SIGNALS" then sawSig = b; break end
      end
      if sawSig then break end
      nowTick = nowTick + 4
      app.run(EVT_VIRTUAL_NEXT, nil)
    end
    assertTrue(sawSig ~= nil, "expected MENU_SIGNALS after scrolling Race Director Home Menu")
    nowTick = nowTick + 5
    app.run(EVT_TOUCH_TAP, { x = sawSig.x + 20, y = sawSig.y + 10 })
    assertEq(#loadCalls, 0, "Opening Signals must perform 0 loadScript calls after splash")
    nowTick = nowTick + 5
    app.run(EVT_VIRTUAL_EXIT, nil)

    -- Switch Director -> Pilot (loads rp_color once) and Pilot -> Director (cached in RAM: 0 loadScript calls!)
    hbs = app.hitboxes()
    local swPilot
    for _, b in ipairs(hbs) do
      if b.target == "ROLE_SWITCH" or b.target == "SWITCH_ROLE" or b.target == "PILOT VIEW" or b.label == "PILOT" then swPilot = b; break end
    end
    if swPilot then
      nowTick = nowTick + 5
      app.run(EVT_TOUCH_TAP, { x = swPilot.x + 10, y = swPilot.y + 8 })
      for _ = 1, 5 do nowTick = nowTick + 2; app.run(0, nil) end
      assertEq(#loadCalls, 0, "First switch to Race Pilot must perform 0 loadScript calls (silently preloaded in background!)")
      loadCalls = {}
      local rpHbs = app.hitboxes()
      assertTrue(#rpHbs > 0, "Race Pilot must render hitboxes after role switch")
      for _, b in ipairs(rpHbs) do
        if b.target == "ROLE_SWITCH" or b.target == "SWITCH_ROLE" or b.target == "DIRECTOR VIEW" or b.label == "DIR" then
          nowTick = nowTick + 5
          app.run(EVT_TOUCH_TAP, { x = b.x + 10, y = b.y + 8 })
          nowTick = nowTick + 2; app.run(0, nil)
          nowTick = nowTick + 2; app.run(0, nil)
          break
        end
      end
      assertEq(#loadCalls, 0, "Switching Pilot -> Director within same Race must perform 0 loadScript calls")
    end
  end)

  loadScript = origLoad
  if not okTest then error(errTest) end
end)

test("RD Home Menu background pre-warms Track, Roster, Queue, and Schedule caches without idle redraws", function()
  local function putAscii(d, base, s, len)
    for i = 1, len do
      d[base + i - 1] = (i <= #s) and string.byte(s, i) or 0
    end
  end

  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, resetCaches = true, mySlot = 1, myName = "OneEye" })

  local polledTargets = {}

  -- Seed initial PAGE_RACE_RUN (Open Qualifier, 2 heats)
  local runPkt = {}
  for i = 1, 56 do runPkt[i] = 0 end
  runPkt[1], runPkt[2], runPkt[3], runPkt[4] = 0xEA, 0xCE, 0x53, 0x11
  runPkt[5] = 0x01; runPkt[6] = 0x08 + 1; runPkt[10] = 1; runPkt[16] = 2
  putAscii(runPkt, 11, "OQ1", 5)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
  nowTick = nowTick + 15
  rd.run(0, nil)

  -- Step idle Home Menu polls and answer each pre-warm request
  onTxPush = function(cmd, pkt)
    if cmd ~= 0x2D or not pkt or pkt[6] ~= 0x01 then return end
    local pg = pkt[7] or 0
    local off = bit32.band(pkt[8] or 0, 0x1F)
    polledTargets[string.format("%02X:%02X", pg, off)] = true
    if pg == 0x11 and off == 1 then
      local tr = {}
      for i = 1, 56 do tr[i] = 0 end
      tr[1], tr[2], tr[3], tr[4] = 0xEA, 0xCE, 0x53, 0x12
      tr[5] = 0x10; tr[6] = 4; tr[7] = 50; tr[15] = 1
      tr[17] = 1; tr[18] = 0x17; tr[19] = 95; putAscii(tr, 20, "H1", 3)
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = tr }
    elseif pg == 0x12 and off == 0x10 then
      local rp = {}
      for i = 1, 56 do rp[i] = 0 end
      rp[1], rp[2], rp[3], rp[4] = 0xEA, 0xCE, 0x53, 0x12
      rp[5] = 0x40; rp[6] = 0; rp[7] = 2; rp[8] = 2
      putAscii(rp, 11, "OneEye", 6); rp[17] = 0x11; rp[18] = 1; rp[19] = 1
      putAscii(rp, 22, "Banshe", 6); rp[28] = 0x13; rp[29] = 2; rp[30] = 1
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = rp }
    elseif pg == 0x12 and off == 0x01 then
      local qp = {}
      for i = 1, 56 do qp[i] = 0 end
      qp[1], qp[2], qp[3], qp[4] = 0xEA, 0xCE, 0x53, 0x12
      qp[5] = 0x20; qp[6] = 0; qp[7] = 1; qp[8] = 2
      putAscii(qp, 11, "OneEye", 6); qp[17] = 0x11; qp[18] = 1; qp[19] = 2
      putAscii(qp, 22, "Banshe", 6); qp[28] = 0x13; qp[29] = 2; qp[30] = 1
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = qp }
    elseif pg == 0x1D then
      local hp = {}
      for i = 1, 56 do hp[i] = 0 end
      hp[1], hp[2], hp[3], hp[4] = 0xEA, 0xCE, 0x53, 0x1D
      hp[6] = 1; hp[7] = 2; hp[8] = off; hp[10] = 2
      putAscii(hp, 11, "OQ" .. tostring(off + 1), 6)
      hp[17] = 0x11; putAscii(hp, 18, "OneEye", 9)
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = hp }
    else
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
    end
  end

  for _ = 1, 14 do
    nowTick = nowTick + 9
    rd.run(0, nil)
  end
  onTxPush = nil

  assertTrue(polledTargets["11:01"] == true, "Home menu must pre-warm Track timers (11:01)")
  assertTrue(polledTargets["12:10"] == true, "Home menu must pre-warm Pilots Roster (12:10)")
  assertTrue(polledTargets["12:01"] == true, "Home menu must pre-warm Flight Queue (12:01)")
  assertTrue(polledTargets["1D:00"] == true, "Home menu must pre-warm Schedule heat 0 (1D:00)")
  assertTrue(polledTargets["1D:01"] == true, "Home menu must pre-warm Schedule heat 1 (1D:01)")

  -- Now tap Schedule: heats OQ1 and OQ2 must render on Frame 1 with zero network wait!
  local schedRow
  for _ = 1, 6 do
    for _, b in ipairs(rd.hitboxes()) do if b.x and b.target == "MENU_HEATS" then schedRow = b; break end end
    if schedRow then break end
    nowTick = nowTick + 2
    rd.run(EVT_VIRTUAL_NEXT, nil)
  end
  assertTrue(schedRow ~= nil, "expected MENU_HEATS")
  nowTick = nowTick + 5
  local drawn = captureDrawText(function()
    rd.run(EVT_TOUCH_TAP, { x = schedRow.x + 20, y = schedRow.y + 10 })
  end)
  assertContains(drawn, "OQ1", "Schedule must render pre-warmed heat OQ1 immediately on tap frame")
  assertContains(drawn, "OQ2", "Schedule must render pre-warmed heat OQ2 immediately on tap frame")
end)

test("Color QWERTY partial-repaints typing/backspace in <=8 LVGL ops, unsticks jog-wheel highlight, and deletes from end", function()
  local tones = 0
  local origTone = playTone
  playTone = function() tones = tones + 1 end

  local okTest, errTest = pcall(function()
    local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
    boot.init({ splashAlreadyShown = true })
    -- Seed 1 saved WPA2 Wi-Fi row ("ClubNet") on Step 1 Wi-Fi manager
    local wf = { 0xEA, 0xCE, 0x53, 0x0F, 0, 0x01, 0, 0, 1, 1, 0x07, 56 }
    local ss = "ClubNet"
    for i = 1, 20 do wf[12 + i] = (i <= #ss) and string.byte(ss, i) or 0 end
    for i = 33, 56 do wf[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = wf }
    nowTick = nowTick + 20
    boot.run(0, nil)

    -- Tap MORE -> Hidden / Manual SSID to open wifi_ssid QWERTY keyboard
    local hbs = boot.hitboxes()
    local moreBtn
    for _, b in ipairs(hbs) do if b.target == "WIFI_MORE" then moreBtn = b; break end end
    assertTrue(moreBtn ~= nil, "expected WIFI_MORE button")
    nowTick = nowTick + 5
    local moreOps = measureLcdOps(function()
      boot.run(EVT_TOUCH_TAP, { x = moreBtn.x + 20, y = moreBtn.y + 12 })
    end)
    assertTrue(moreOps.lvgl <= 135, "Wi-Fi MORE popup must stay <= 135 LVGL ops (got " .. tostring(moreOps.lvgl) .. ")")
    hbs = boot.hitboxes()
    local manBtn
    for _, b in ipairs(hbs) do if b.target == "WIFI_MANUAL" then manBtn = b; break end end
    assertTrue(manBtn ~= nil, "expected WIFI_MANUAL button inside MORE popup")
    nowTick = nowTick + 5
    boot.run(EVT_TOUCH_TAP, { x = manBtn.x + 20, y = manBtn.y + 12 })

    local kbMap = {}
    for _, b in ipairs(boot.hitboxes()) do kbMap[b.target] = b end
    assertTrue(kbMap["KEY_q"] ~= nil and kbMap["KEY_w"] ~= nil and kbMap["KB_BKSP"] ~= nil, "QWERTY keys expected")

    -- 1) Touch typing via EVT_TOUCH_FIRST + EVT_TOUCH_BREAK must partial-repaint in <= 8 LVGL ops & play 1 tone!
    tones = 0
    nowTick = nowTick + 4
    local drawn = {}
    local tapQ = measureLcdOps(function()
      drawn = captureDrawText(function()
        boot.run(EVT_TOUCH_FIRST, { x = kbMap["KEY_q"].x + 10, y = kbMap["KEY_q"].y + 10 })
        boot.run(EVT_TOUCH_BREAK, { x = kbMap["KEY_q"].x + 10, y = kbMap["KEY_q"].y + 10 })
      end)
    end)
    assertEq(tones, 1, "single key touch must play 1 tone (no double fire)")
    assertTrue(tapQ.lvgl > 0 and tapQ.lvgl <= 8, "key touch must partial-repaint in <= 8 LVGL ops (got " .. tostring(tapQ.lvgl) .. ")")
    assertContains(drawn, "q", "typing 'q' must draw 'q' in input field immediately")

    -- Key-flash release after 80 ms must also partial-repaint ONLY that keycap in <= 6 LVGL ops!
    nowTick = nowTick + 10
    local unflash = measureLcdOps(function() boot.run(0, nil) end)
    assertTrue(unflash.lvgl > 0 and unflash.lvgl <= 6, "kbActiveUntil unflash must partial-repaint in <= 6 LVGL ops (got " .. tostring(unflash.lvgl) .. ")")

    -- 2) Jog-wheel navigation: first NEXT from focusIdx == 0 skips KB_BACK & KB_FIELD and lands on KB_SYM ('1#'),
    --    then KEY_q, KEY_w. Pressing ENTER on KEY_w types 'qw' in <= 8 LVGL ops, and rolling NEXT to KEY_e
    --    repaints KEY_w back to C.SURF3 (not stuck neon C.ACCENT!).
    nowTick = nowTick + 4; boot.run(EVT_VIRTUAL_NEXT, nil) -- KB_SYM ('1#')
    nowTick = nowTick + 4; boot.run(EVT_VIRTUAL_NEXT, nil) -- KEY_q
    nowTick = nowTick + 4; boot.run(EVT_VIRTUAL_NEXT, nil) -- KEY_w
    nowTick = nowTick + 4
    local enterW = measureLcdOps(function()
      drawn = captureDrawText(function() boot.run(EVT_VIRTUAL_ENTER, nil) end)
    end)
    assertContains(drawn, "qw", "jog-wheel ENTER on KEY_w must append 'w' -> 'qw'")
    assertTrue(enterW.lvgl > 0 and enterW.lvgl <= 8, "jog-wheel ENTER typing must partial-repaint in <= 8 LVGL ops (got " .. tostring(enterW.lvgl) .. ")")

    -- Roll wheel off KEY_w onto KEY_e immediately (even before 80ms flash expiry): KEY_w must NOT stay neon volt!
    local keyWFills = {}
    local oFill = lcd.drawFilledRectangle
    lcd.drawFilledRectangle = function(x, y, w, h, col)
      if x == kbMap["KEY_w"].x and y == kbMap["KEY_w"].y and w == kbMap["KEY_w"].w then
        keyWFills[#keyWFills + 1] = col
      end
      return oFill(x, y, w, h, col)
    end
    nowTick = nowTick + 2
    local stepWE = measureLcdOps(function() boot.run(EVT_VIRTUAL_NEXT, nil) end) -- KEY_w -> KEY_e
    lcd.drawFilledRectangle = oFill
    local cAccent = lcd.RGB(212, 255, 58)
    local cSurf3  = lcd.RGB(40, 40, 43)
    assertEq(#keyWFills, 1, "rolling off KEY_w must repaint KEY_w once")
    assertEq(keyWFills[1], cSurf3, "KEY_w must revert to matte C_SURF3 (never stuck neon C_ACCENT=" .. tostring(cAccent) .. ")")
    assertTrue(stepWE.lvgl > 0 and stepWE.lvgl <= 10, "rolling off pressed key must stay <= 10 LVGL ops")

    -- Type 'e' via jog-wheel ENTER -> 'qwe', then Backspace via touch -> must delete from END ('qw', then 'q')!
    nowTick = nowTick + 4
    drawn = captureDrawText(function() boot.run(EVT_VIRTUAL_ENTER, nil) end)
    assertContains(drawn, "qwe", "jog-wheel ENTER on KEY_e must produce 'qwe'")

    nowTick = nowTick + 4
    local bkOps = measureLcdOps(function()
      drawn = captureDrawText(function()
        boot.run(EVT_TOUCH_FIRST, { x = kbMap["KB_BKSP"].x + 10, y = kbMap["KB_BKSP"].y + 10 })
        boot.run(EVT_TOUCH_BREAK, { x = kbMap["KB_BKSP"].x + 10, y = kbMap["KB_BKSP"].y + 10 })
      end)
    end)
    assertContains(drawn, "qw", "Backspace must delete last char 'e' -> 'qw' (not first char 'q'!)")
    assertTrue(bkOps.lvgl > 0 and bkOps.lvgl <= 16, "Backspace must partial-repaint in <= 16 LVGL ops (got " .. tostring(bkOps.lvgl) .. ", vs >100 full screen)")

    -- 3) Submit SSID 'qw' -> transitions to wifi_manual_pass; reopen saved Wi-Fi password via 0x0E recall ("secret9")
    --    and verify Backspace deletes '9' from the end (producing "secret", NOT "ecret9")!
    nowTick = nowTick + 4
    boot.run(EVT_TOUCH_TAP, { x = kbMap["KB_CANCEL"].x + 20, y = kbMap["KB_CANCEL"].y + 12 })
    hbs = boot.hitboxes()
    local editBtn
    for _, b in ipairs(hbs) do if b.target == "WIFI_PASS_1" or b.label == "PASS" then editBtn = b; break end end
    if editBtn then
      nowTick = nowTick + 4
      boot.run(EVT_TOUCH_TAP, { x = editBtn.x + 10, y = editBtn.y + 10 })
      -- Backpack sends 0x0E recalled saved password "secret9"
      local rec = { 0xEA, 0xCE, 0x53, 0x0E, 1, 7 }
      local pw = "secret9"
      for i = 1, #pw do rec[6 + i] = string.byte(pw, i) end
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = rec }
      nowTick = nowTick + 5
      boot.run(0, nil)
      local pMap = {}
      for _, b in ipairs(boot.hitboxes()) do pMap[b.target] = b end
      assertTrue(pMap["KB_REVEAL"] ~= nil and pMap["KB_BKSP"] ~= nil, "expected KB_REVEAL and KB_BKSP on wifi_pass")
      -- Toggle Reveal eye (< 8 LVGL ops!) so plaintext is drawn, then tap Backspace -> must draw "secret"!
      nowTick = nowTick + 4
      local revOps = measureLcdOps(function()
        drawn = captureDrawText(function()
          boot.run(EVT_TOUCH_FIRST, { x = pMap["KB_REVEAL"].x + 10, y = pMap["KB_REVEAL"].y + 10 })
          boot.run(EVT_TOUCH_BREAK, { x = pMap["KB_REVEAL"].x + 10, y = pMap["KB_REVEAL"].y + 10 })
        end)
      end)
      assertContains(drawn, "secret9", "0x0E recalled password must appear as 'secret9' when revealed")
      assertTrue(revOps.lvgl > 0 and revOps.lvgl <= 8, "KB_REVEAL toggle must partial-repaint in <= 8 LVGL ops (got " .. tostring(revOps.lvgl) .. ")")
      nowTick = nowTick + 4
      drawn = captureDrawText(function()
        boot.run(EVT_TOUCH_FIRST, { x = pMap["KB_BKSP"].x + 10, y = pMap["KB_BKSP"].y + 10 })
        boot.run(EVT_TOUCH_BREAK, { x = pMap["KB_BKSP"].x + 10, y = pMap["KB_BKSP"].y + 10 })
      end)
      assertContains(drawn, "secret", "Backspace after async 0x0E recall must delete last char '9' -> 'secret'")
    end
  end)

  playTone = origTone
  if not okTest then error(errTest) end
end)

test("PNG Bitmap sprites render logo, Track timer nodes, LEDs & chevrons, and Live Signals glides in <=4 LVGL ops", function()
  local drawnBitmaps = {}
  local origBmp = lcd.drawBitmap
  lcd.drawBitmap = function(bmp, x, y, sc)
    if type(bmp) == "table" and bmp.path then
      drawnBitmaps[bmp.path] = (drawnBitmaps[bmp.path] or 0) + 1
    end
    return origBmp(bmp, x, y, sc)
  end

  local okTest, errTest = pcall(function()
    -- 1) Splash logo blits /SCRIPTS/TOOLS/SlapRF/img/logo.png
    local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
    boot.init({})
    boot.run(0, nil)
    assertTrue((drawnBitmaps["/SCRIPTS/TOOLS/SlapRF/img/logo.png"] or 0) >= 1, "Splash must draw anti-aliased logo.png")

    -- 2) Track Gates blits tm_sf_1.png, tm_2.png, tm_3.png, flag_on.png, chevrons, and LEDs
    local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
    rd.init({ unified = true, mySlot = 1, myName = "OneEye" })
    rd.run(0, nil)
    nowTick = nowTick + 4
    rd.run(EVT_VIRTUAL_ENTER, nil) -- Enter Track Gates (first menu item)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRaceTrackTimersFrame() }
    nowTick = nowTick + 10
    rd.run(0, nil)
    assertTrue((drawnBitmaps["/SCRIPTS/TOOLS/SlapRF/img/tm_sf_1.png"] or 0) >= 1, "Start/Finish timer H1 must blit tm_sf_1.png")
    assertTrue((drawnBitmaps["/SCRIPTS/TOOLS/SlapRF/img/tm_2.png"] or 0) >= 1, "Sector timer T1 must blit tm_2.png")
    assertTrue((drawnBitmaps["/SCRIPTS/TOOLS/SlapRF/img/flag_on.png"] or 0) >= 1, "Start/Finish flag button must blit flag_on.png")
    assertTrue((drawnBitmaps["/SCRIPTS/TOOLS/SlapRF/img/chev_l_sub.png"] or 0) >= 1, "Back button must blit chev_l_sub.png")

    -- 3) Live Signals 25 FPS sub-sample glide + steady 0x1F packets must refresh plot in <= 4 LVGL ops!
    nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil) -- exit track_gates list
    nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_EXIT, nil) -- back to Home Menu
    local sawSig
    for _ = 1, 7 do
      for _, b in ipairs(rd.hitboxes()) do
        if b.target == "MENU_SIGNALS" then sawSig = b; break end
      end
      if sawSig then break end
      nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_NEXT, nil)
    end
    assertTrue(sawSig ~= nil, "expected MENU_SIGNALS")
    nowTick = nowTick + 4
    rd.run(EVT_TOUCH_TAP, { x = sawSig.x + 20, y = sawSig.y + 10 })

    -- Initial 0x1F frame (seq = 10) hydrates chrome & plot once
    local function makeSigPkt(seqVal)
      local d = { 0xEA, 0xCE, 0x53, 0x1F, 1, 0x80 + 0x08 + 2, 1, seqVal % 256, math.floor(seqVal / 256), 36, 26, 11, 1, 0x11, 2, 0x13, 0, 0, 0, 0 }
      for i = 21, 56 do d[i] = (i == 54 or i == 55 or i == 56) and 0 or 0x55 end
      return d
    end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeSigPkt(10) }
    nowTick = nowTick + 5
    rd.run(0, nil)
    assertTrue((drawnBitmaps["/SCRIPTS/TOOLS/SlapRF/img/led_1.png"] or 0) >= 1, "Signals channel legend pill 1 must blit led_1.png")
    assertTrue((drawnBitmaps["/SCRIPTS/TOOLS/SlapRF/img/led_2.png"] or 0) >= 1, "Signals channel legend pill 2 must blit led_2.png")

    -- Subsequent 10 Hz packet (seq = 13, same pilots/thresholds) + 25 FPS animation glide ticks must use <= 4 LVGL ops!
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeSigPkt(13) }
    for step = 1, 4 do
      nowTick = nowTick + 3
      local gOps = measureLcdOps(function() rd.run(0, nil) end)
      assertTrue(gOps.lvgl <= 4, "Live Signals 25 FPS tick " .. step .. " must partial-plot in <= 4 LVGL ops (got " .. tostring(gOps.lvgl) .. ")")
    end

    -- 4) 6-state switches, 3-slice stadium pills, 3-slice segmented togglers, bold word badges & all 20 action icons
    for _, tc in ipairs({
      { true,  false, false, "sw_on.png" },
      { false, false, false, "sw_off.png" },
      { true,  true,  false, "sw_dis_on.png" },
      { false, true,  false, "sw_dis_off.png" },
      { true,  false, true,  "sw_foc_on.png" },
      { false, false, true,  "sw_foc_off.png" },
    }) do
      local swOps = measureLcdOps(function() prim.drawSwitch(20, 40, tc[1], tc[2], tc[3]) end)
      assertEq(swOps.lvgl, 1, tc[4] .. " must blit in 1 single drawBitmap LVGL op")
      assertTrue((drawnBitmaps["/SCRIPTS/TOOLS/SlapRF/img/" .. tc[4]] or 0) >= 1, "expected " .. tc[4])
    end

    -- Dynamic-width zero-banding RGB565 AA rounded-rect pills + native EdgeTX font rendering (2 LVGL ops each!)
    local pillTexts = {}
    local p1Ops = measureLcdOps(function()
      pillTexts = captureDrawText(function()
        prim.drawStadiumPill(10, 10, 92, 24, "LIVE", lcd.RGB(52, 211, 153), lcd.RGB(18, 42, 34), 0, 0, false)
        prim.drawStadiumPill(10, 40, 178, 22, "ELRS MATCH", lcd.RGB(52, 211, 153), lcd.RGB(18, 42, 34), 0, 0, false)
        prim.drawStadiumPill(10, 70, 26, 16, "PB", lcd.RGB(52, 211, 153), lcd.RGB(18, 42, 34), 0, 0, false)
      end)
    end)
    assertEq(p1Ops.pt, 0, "rounded pills must use 0 drawPoint calls so outer corner tips never clash with background")
    assertTrue(p1Ops.lvgl > 0 and p1Ops.lvgl <= 18, "3 bordered RGB565 pills must stay within <= 18 LVGL ops (got " .. tostring(p1Ops.lvgl) .. ")")
    assertContains(pillTexts, "LIVE", "pill text must draw via native lcd.drawText")
    assertContains(pillTexts, "ELRS MATCH", "pill text must draw via native lcd.drawText")
    assertContains(pillTexts, "PB", "PB pill text must draw via native lcd.drawText")

    -- Per-state semantic active colors on multi-option segmented togglers (AWY=warn, DQ=bad, DNC=pause; Confirmed=good, Review=sky)
    local segC = { BG = lcd.RGB(8, 8, 10), SURF = lcd.RGB(16, 16, 18), SURF3 = lcd.RGB(40, 40, 43), BORDER = lcd.RGB(48, 48, 52), BORD_HI = lcd.RGB(80, 80, 85), ACCENT = lcd.RGB(212, 255, 58), TEXT = lcd.RGB(243, 246, 250), MUTED = lcd.RGB(120, 122, 126) }
    local fillCols = {}
    local origFill = lcd.drawFilledRectangle
    lcd.drawFilledRectangle = function(x, y, w, h, col)
      fillCols[col] = (fillCols[col] or 0) + 1
      return origFill(x, y, w, h, col)
    end
    local segTexts = captureDrawText(function()
      prim.drawMiniSegmented(10, 100, 114, {
        { lbl = "AWY", w = 38, theme = "warn",  active = true,  focused = false },
        { lbl = "DQ",  w = 36, theme = "bad",   active = false, focused = false },
        { lbl = "DNC", w = 40, theme = "pause", active = false, focused = false },
      }, false, segC)
      prim.drawMiniSegmented(10, 124, 114, {
        { lbl = "AWY", w = 38, theme = "warn",  active = false, focused = false },
        { lbl = "DQ",  w = 36, theme = "bad",   active = true,  focused = false },
        { lbl = "DNC", w = 40, theme = "pause", active = false, focused = false },
      }, false, segC)
      prim.drawMiniSegmented(10, 148, 114, {
        { lbl = "AWY", w = 38, theme = "warn",  active = false, focused = false },
        { lbl = "DQ",  w = 36, theme = "bad",   active = false, focused = false },
        { lbl = "DNC", w = 40, theme = "pause", active = true,  focused = false },
      }, false, segC)
      local segBtns = {}
      prim.drawSegmentedTabs(segBtns, 0, { "Confirmed", "Review" }, 1, function() end, 290, 182, segC, false, nil, { "good", "sky" }, nil, 5, 26)
      prim.drawSegmentedTabs(segBtns, 0, { "Confirmed", "Review" }, 2, function() end, 290, 182, segC, false, nil, { "good", "sky" }, nil, 5, 26)
    end)
    lcd.drawFilledRectangle = origFill
    assertTrue((fillCols[lcd.RGB(46, 35, 16)] or 0) >= 1, "AWY active must fill amber RGB(46,35,16)")
    assertTrue((fillCols[lcd.RGB(48, 22, 26)] or 0) >= 1, "DQ active must fill red RGB(48,22,26)")
    assertTrue((fillCols[lcd.RGB(28, 30, 52)] or 0) >= 1, "DNC active must fill indigo RGB(28,30,52)")
    assertTrue((fillCols[lcd.RGB(18, 42, 34)] or 0) >= 1, "Confirmed active must fill emerald RGB(18,42,34)")
    assertTrue((fillCols[lcd.RGB(18, 36, 48)] or 0) >= 1, "Review active must fill sky-blue RGB(18,36,48)")
    assertContains(segTexts, "Confirmed", "segmented tab text must render via native lcd.drawText")
    assertContains(segTexts, "Review", "segmented tab text must render via native lcd.drawText")
    assertContains(segTexts, "AWY", "mini-segmented text must render via native lcd.drawText")

    -- All 18 16x16 action icons + lock/up 12x12 icons blit in 1 single op each
    local cVolt = lcd.RGB(212, 255, 58)
    for _, ik in ipairs({
      "play", "pause", "stop", "plus", "check", "close", "zap", "pulse",
      "signal", "gear", "refresh", "arrow", "swap", "steps", "strike",
      "trash", "signout", "unlink",
    }) do
      local iOps = measureLcdOps(function() prim.drawBtnIcon16(50, 50, ik, cVolt) end)
      assertEq(iOps.lvgl, 1, "ic16_" .. ik .. "_acc.png must blit in 1 LVGL op")
    end
    assertEq(measureLcdOps(function() prim.drawLockIcon(50, 50, cVolt) end).lvgl, 1, "ic12_lock_acc.png must blit in 1 LVGL op")
    assertEq(measureLcdOps(function() prim.drawPillIcon(50, 50, "up", cVolt) end).lvgl, 1, "ic12_up_acc.png must blit in 1 LVGL op")

    -- Regression: unfocusing drawRoleSwitcher & repaintBoxBorder must leave ZERO stale neon Volt corner dots
    local fb = {}
    local origPt, origF, origL = lcd.drawPoint, lcd.drawFilledRectangle, lcd.drawLine
    lcd.drawPoint = function(px, py, col)
      fb[py * 512 + px] = col
      return origPt(px, py, col)
    end
    lcd.drawFilledRectangle = function(rx, ry, rw, rh, col)
      for py = ry, ry + rh - 1 do
        for px = rx, rx + rw - 1 do fb[py * 512 + px] = col end
      end
      return origF(rx, ry, rw, rh, col)
    end
    lcd.drawLine = function(x1, y1, x2, y2, pat, col)
      if x1 == x2 then
        for py = math.min(y1, y2), math.max(y1, y2) do fb[py * 512 + x1] = col end
      elseif y1 == y2 then
        for px = math.min(x1, x2), math.max(x1, x2) do fb[y1 * 512 + px] = col end
      end
      return origL(x1, y1, x2, y2, pat, col)
    end
    local rBtns = {}
    local rIdx = prim.drawRoleSwitcher(rBtns, 1, 250, 6, 112, false, segC, function() end, true)
    rBtns[rIdx].repaint(false)
    local staleRoleDots = 0
    for py = 6, 29 do
      for px = 250, 361 do
        if fb[py * 512 + px] == segC.ACCENT then staleRoleDots = staleRoleDots + 1 end
      end
    end
    assertEq(staleRoleDots, 0, "unfocused DIR|PILOT switcher must leave 0 neon Volt corner dots")
    -- Also assert borderless drawAARoundRect leaves (0,0) untouched and fills (4,0)/(0,4) and (3,0)/(0,3) with zero corner notches!
    assertEq(fb[6 * 512 + 250], nil, "borderless switcher must leave outer corner tip (0,0) untouched so true background shows through")
    assertEq(fb[6 * 512 + (250 + 4)], segC.BG, "borderless track must fill (4,0) with no corner gap")
    assertEq(fb[(6 + 4) * 512 + 250], segC.BG, "borderless track must fill (0,4) with no corner gap")
    assertEq(fb[8 * 512 + (252 + 3)], segC.SURF3, "borderless active tab must fill (3,0) with no corner gap")
    assertEq(fb[(8 + 3) * 512 + 252], segC.SURF3, "borderless active tab must fill (0,3) with no corner gap")

    fb = {}
    prim.drawBox(10, 40, 120, 44, segC.SURF, segC.ACCENT, 8, segC.BG)
    prim.repaintBoxBorder(10, 40, 120, 44, segC.BORDER, segC.BG)
    local staleBoxDots = 0
    for py = 40, 83 do
      for px = 10, 129 do
        if fb[py * 512 + px] == segC.ACCENT then staleBoxDots = staleBoxDots + 1 end
      end
    end
    lcd.drawPoint, lcd.drawFilledRectangle, lcd.drawLine = origPt, origF, origL
    assertEq(staleBoxDots, 0, "unfocused repaintBoxBorder must leave 0 neon Volt corner dots")
  end)

  lcd.drawBitmap = origBmp
  if not okTest then error(errTest) end
end)

test("Unified SlapRF.lua never replays the boot splash screen when switching menus/views", function()
  local app = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  app.init()
  -- Complete initial boot stages (0..14)
  for _ = 1, 16 do
    nowTick = nowTick + 12
    app.run(0, nil)
  end
  -- Simulate launching Race Director from boot_color, then switching DIR -> PILOT (stage 20)
  local origLoad = loadScript
  local stubLaunch = false
  loadScript = function(path, mode)
    if path == "/SCRIPTS/TOOLS/SlapRF/rd_color.lua" then
      return function()
        return {
          init = function() end,
          run = function() return "SWITCH_TO_PILOT" end,
        }
      end
    elseif path == "/SCRIPTS/TOOLS/SlapRF/rp_color.lua" then
      return function()
        return {
          init = function() end,
          run = function() return 0 end,
        }
      end
    end
    return origLoad(path, mode)
  end
  -- Drive a module transition and verify SLAPRF LINK splash badge is NOT redrawn during stage 20
  local app2 = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  app2.init()
  for _ = 1, 16 do nowTick = nowTick + 12; app2.run(0, nil) end
  -- Feed boot_color an event selection that returns { launch = "rd" } by stubbing boot_color
  loadScript = function(path, mode)
    if path == "/SCRIPTS/TOOLS/SlapRF/boot_color.lua" then
      return function()
        return {
          init = function() end,
          run = function()
            if not stubLaunch then stubLaunch = true; return { launch = "rd", mySlot = 1, myName = "OneEye", canDirect = true } end
            return 0
          end,
        }
      end
    elseif path == "/SCRIPTS/TOOLS/SlapRF/rd_color.lua" then
      return function() return { init = function() end, run = function() return "SWITCH_TO_PILOT" end } end
    elseif path == "/SCRIPTS/TOOLS/SlapRF/rp_color.lua" then
      return function() return { init = function() end, run = function() return 0 end } end
    end
    return origLoad(path, mode)
  end
  local app3 = assert(origLoad("/SCRIPTS/TOOLS/SlapRF.lua"))()
  app3.init()
  for _ = 1, 16 do nowTick = nowTick + 12; app3.run(0, nil) end
  local switchTexts = captureDrawText(function()
    for _ = 1, 10 do nowTick = nowTick + 2; app3.run(0, nil) end
  end)
  loadScript = origLoad
  assertNotContains(switchTexts, "LINK v0.1.0", "switching between views must never replay the LINK v0.1.0 boot splash screen")
end)

test("Color SlapRF.lua precompiles all 10 .luac modules one-per-tick on first boot and paces splash smoothly on warm/sim boots", function()
  local origFstat, origLoad = fstat, loadScript
  local luacSet = {}
  local loadCalls = {}
  local loadModes = {}

  local okTest, errTest = pcall(function()
    fstat = function(p) return luacSet[p] and { size = 128 } or nil end
    loadScript = function(p, mode)
      loadCalls[#loadCalls + 1] = p
      loadModes[p] = mode
      local fn, err = origLoad(p, mode)
      if fn and mode == "bt" then
        luacSet[(string.gsub(p, "%.lua$", ".luac"))] = true
      end
      return fn, err
    end

    -- 1) Cold first boot: all 10 Color .lua scripts must be compiled with "bt" into .luac one tick at a time
    local coldApp = assert(origLoad("/SCRIPTS/TOOLS/SlapRF.lua"))()
    coldApp.init()
    loadCalls = {}
    loadModes = {}
    for step = 1, 30 do
      nowTick = nowTick + 8
      local m = measureLcdOps(function() coldApp.run(0, nil) end)
      assertTrue(m.lvgl <= 135, "Cold Color precompile frame " .. tostring(step) .. " exceeded LVGL budget: " .. tostring(m.lvgl))
    end
    for _, modName in ipairs({
      "ldr_color", "ui_prim", "ui_net", "ui_laps", "ui_sig", "boot_color",
      "pp_color", "rp_color", "pd_color", "rd_color", "qr",
    }) do
      local luaPath = "/SCRIPTS/TOOLS/SlapRF/" .. modName .. ".lua"
      local luacPath = "/SCRIPTS/TOOLS/SlapRF/" .. modName .. ".luac"
      assertTrue(luacSet[luacPath] == true, "First boot must precompile " .. luacPath)
      assertEq(loadModes[luaPath], "bt", modName .. " must load with 'bt' so EdgeTX writes/loads .luac")
    end

    -- 2) Warm second boot (and simulator): skips recompiling pp/rp/pd/rd, holds splash smoothly across ~1.6s
    local warmApp = assert(origLoad("/SCRIPTS/TOOLS/SlapRF.lua"))()
    warmApp.init()
    loadCalls = {}
    -- Advance only 60 ticks (0.60s < 1.60s SPLASH_MIN_TICKS): modules loaded, but still holding on splash screen!
    for _ = 1, 15 do
      nowTick = nowTick + 4
      warmApp.run(0, nil)
    end
    assertEq(#loadCalls, 6, "Warm boot loads only 6 cached ldr+shared+boot .luac modules during splash")
    local midTexts = captureDrawText(function()
      nowTick = nowTick + 4
      warmApp.run(0, nil)
    end)
    assertNotContains(midTexts, "Connect to Wi-Fi (1/3)", "Warm/sim boot must hold on splash screen at 0.64s instead of flashing past in 0.2s")

    -- Advance past 160 ticks (1.60s) + pendingInitOpts tick: transitions cleanly into Step 1 Wi-Fi!
    local readyTexts = captureDrawText(function()
      for _ = 1, 14 do
        nowTick = nowTick + 10
        warmApp.run(0, nil)
      end
    end)
    assertContains(readyTexts, "Connect to Wi-Fi (1/3)", "Warm/sim boot transitions cleanly into Wi-Fi setup after 1.6s splash glide")
  end)

  fstat, loadScript = origFstat, origLoad
  if not okTest then error(errTest) end
end)

test("Keyboard focused text field (caret & inline edit) partial-repaints on jog wheel, typing, and blink", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  rd.run(0, nil)
  -- Open Pilots Roster -> tap Search box to open Keyboard
  local hbs = rd.hitboxes()
  local pilRow
  for _, b in ipairs(hbs) do if b.target == "MENU_PILOTS" then pilRow = b; break end end
  assertTrue(pilRow ~= nil, "expected MENU_PILOTS")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = pilRow.x + 20, y = pilRow.y + 10 })
  hbs = rd.hitboxes()
  local fltBtn
  for _, b in ipairs(hbs) do if b.target == "ROSTER_FILTER" then fltBtn = b; break end end
  assertTrue(fltBtn ~= nil, "expected ROSTER_FILTER")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = fltBtn.x + 20, y = fltBtn.y + 10 })

  -- Type 'a', 'b', 'c' in normal mode first
  for _, k in ipairs({ "KEY_a", "KEY_b", "KEY_c" }) do
    local kbBtn
    for _, b in ipairs(rd.hitboxes()) do if b.target == k then kbBtn = b; break end end
    assertTrue(kbBtn ~= nil, "expected " .. k)
    nowTick = nowTick + 4
    rd.run(EVT_TOUCH_FIRST, { x = kbBtn.x + 8, y = kbBtn.y + 8 })
  end

  -- Tap KB_FIELD to focus the text field (enters kbCaretMode)
  local fldBtn
  for _, b in ipairs(rd.hitboxes()) do if b.target == "KB_FIELD" then fldBtn = b; break end end
  assertTrue(fldBtn ~= nil, "expected KB_FIELD")
  nowTick = nowTick + 4
  rd.run(EVT_TOUCH_FIRST, { x = fldBtn.x + 12, y = fldBtn.y + 10 })
  nowTick = nowTick + 4
  rd.run(0, nil) -- render caret mode once

  -- Jog wheel PREV & NEXT in focused text field must ONLY partial-repaint the field (< 18 LVGL ops, < 20,000 px)!
  nowTick = nowTick + 4
  local wheelPrev = measureLcdOps(function() rd.run(EVT_VIRTUAL_PREV, nil) end)
  assertTrue(wheelPrev.lvgl > 0 and wheelPrev.lvgl <= 18, "focused KB wheel PREV must partial-repaint field (got lvgl=" .. tostring(wheelPrev.lvgl) .. ")")
  assertTrue(wheelPrev.pixels < 20000, "focused KB wheel PREV must not redraw 38 keys (got px=" .. tostring(wheelPrev.pixels) .. ")")

  nowTick = nowTick + 4
  local wheelNext = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(wheelNext.lvgl > 0 and wheelNext.lvgl <= 18, "focused KB wheel NEXT must partial-repaint field (got lvgl=" .. tostring(wheelNext.lvgl) .. ")")
  assertTrue(wheelNext.pixels < 20000, "focused KB wheel NEXT must not redraw 38 keys (got px=" .. tostring(wheelNext.pixels) .. ")")

  -- Press ENTER to enter inline character edit (kbEditing), then roll wheel: must also partial-repaint ONLY the field!
  nowTick = nowTick + 4
  rd.run(EVT_VIRTUAL_ENTER, nil)
  nowTick = nowTick + 4
  local editWheel = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(editWheel.lvgl > 0 and editWheel.lvgl <= 18, "inline-edit KB wheel step must partial-repaint field (got lvgl=" .. tostring(editWheel.lvgl) .. ")")
  assertTrue(editWheel.pixels < 20000, "inline-edit KB wheel step must not redraw 38 keys (got px=" .. tostring(editWheel.pixels) .. ")")

  -- Caret blink after 650ms idle must ONLY partial-repaint the field (never full 38-key redraw)!
  nowTick = nowTick + 70
  local blinkOps = measureLcdOps(function() rd.run(0, nil) end)
  assertTrue(blinkOps.lvgl <= 18, "focused KB caret blink must partial-repaint field (got lvgl=" .. tostring(blinkOps.lvgl) .. ")")
  assertTrue(blinkOps.pixels < 20000, "focused KB caret blink must not redraw 38 keys (got px=" .. tostring(blinkOps.pixels) .. ")")
end)

test("Touch-drag swipe scrolling scrolls Pilots Roster smoothly and swallows finger-up tap", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  rd.run(0, nil)
  local hbs = rd.hitboxes()
  local pilRow
  for _, b in ipairs(hbs) do if b.target == "MENU_PILOTS" then pilRow = b; break end end
  assertTrue(pilRow ~= nil, "expected MENU_PILOTS")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = pilRow.x + 20, y = pilRow.y + 10 })
  for _, stOff in ipairs({ 0, 4, 8 }) do
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRaceRosterChunk(stOff, 10) }
    nowTick = nowTick + 5
    rd.run(0, nil)
  end

  -- Drag finger UP across list (y=200 -> 170 -> 140) to scroll down by 2 rows, then lift finger
  nowTick = nowTick + 4
  rd.run(EVT_TOUCH_FIRST, { x = 160, y = 200 })
  nowTick = nowTick + 4
  rd.run(EVT_TOUCH_SLIDE, { x = 160, y = 170 })
  nowTick = nowTick + 4
  local afterSlide = {}
  local slideOps = measureLcdOps(function()
    afterSlide = captureDrawText(function() rd.run(EVT_TOUCH_SLIDE, { x = 160, y = 140 }) end)
  end)
  -- Pilots 1..5 were originally shown; after dragging up 60px (2 rows), Pilot 6/7 must be visible!
  assertContains(afterSlide, "Pil7", "dragging finger up must scroll Pilots Roster down in real time")
  assertTrue(slideOps.pixels < 95000, "scrolling Pilots Roster past row 5 must partial-repaint list window only (got px=" .. tostring(slideOps.pixels) .. ")")

  -- Lifting finger (EVT_TOUCH_BREAK) must be swallowed and NOT enter inline edit on the row under the finger
  nowTick = nowTick + 4
  local breakOps = measureLcdOps(function() rd.run(EVT_TOUCH_BREAK, { x = 160, y = 140 }) end)
  assertEq(breakOps.lvgl, 0, "finger-up after swipe drag must be swallowed with 0 accidental tap redraws")
end)

test("Signals tab uses partial threshold repaints and yields animation during user input", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  rd.run(0, nil)
  local sigRow
  for _ = 1, 7 do
    for _, b in ipairs(rd.hitboxes()) do if b.target == "MENU_SIGNALS" then sigRow = b; break end end
    if sigRow then break end
    nowTick = nowTick + 4; rd.run(EVT_VIRTUAL_NEXT, nil)
  end
  assertTrue(sigRow ~= nil, "expected MENU_SIGNALS")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = sigRow.x + 20, y = sigRow.y + 10 })

  -- Deliver bpLinkFrame + live Signals 0x1F frame (Gate T1 online, 2 pilots, E=36, X=26)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpLinkFrame() }
  local d = { 0xEA, 0xCE, 0x53, 0x1F, 1, 0x08 + 2, 1, 20, 0, 36, 26, 11, 1, 0x11, 2, 0x13, 0, 0, 0, 0 }
  for i = 21, 56 do d[i] = 0x55 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
  nowTick = nowTick + 10
  rd.run(0, nil)

  -- Tap the Enter threshold handle ('E') to enter dragMode, then nudge with jog wheel
  local entBtn
  for _, b in ipairs(rd.hitboxes()) do if b.target == "SIG_ENT_HANDLE" then entBtn = b; break end end
  assertTrue(entBtn ~= nil, "expected SIG_ENT_HANDLE on Signals screen")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = entBtn.x + 8, y = entBtn.y + 8 })

  nowTick = nowTick + 4
  local nudgeOps = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(nudgeOps.lvgl > 0, "nudging Enter threshold must repaint plot + handle rail")
  assertTrue(nudgeOps.pixels < 95000, "nudging Enter threshold must NOT full-screen wipe (got px=" .. tostring(nudgeOps.pixels) .. ")")

  -- Exit dragMode via ENTER (also partial repaint + audible exit beep)
  local exitTones = 0
  local origExitTone = playTone
  playTone = function() exitTones = exitTones + 1 end
  nowTick = nowTick + 4
  local exitTexts = {}
  local exitDragOps = measureLcdOps(function()
    exitTexts = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER, nil) end)
  end)
  playTone = origExitTone
  assertTrue(exitTones >= 1, "exiting threshold dragMode must play an audible confirmation beep")
  assertTrue(exitDragOps.pixels < 95000, "exiting threshold dragMode must NOT full-screen wipe (got px=" .. tostring(exitDragOps.pixels) .. ", texts=" .. table.concat(exitTexts, "|") .. ")")
end)

test("Run tab pilot selection opens full-screen Pilot Actions page with fast partial repaints", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  local runPkt = {}
  for i = 1, 56 do runPkt[i] = 0 end
  runPkt[1], runPkt[2], runPkt[3], runPkt[4] = 0xEA, 0xCE, 0x53, 0x11
  runPkt[5] = 0x01; runPkt[6] = 1 -- staged (phase == 1 -> RSSI disabled)
  runPkt[11] = 1; runPkt[12] = 1
  -- Seat 1 starts at byte 17: "OneEye" on R1 (d[23] = 0x11)
  local nm = "OneEye"
  for c = 1, #nm do runPkt[16 + c] = string.byte(nm, c) end
  runPkt[23] = 0x11
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
  nowTick = nowTick + 10
  rd.run(0, nil)

  -- Open Run tab
  local runRow
  for _, b in ipairs(rd.hitboxes()) do if b.target == "MENU_RUN" then runRow = b; break end end
  assertTrue(runRow ~= nil, "expected MENU_RUN")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = runRow.x + 20, y = runRow.y + 10 })

  -- Tap Seat 1 -> must open full-screen Pilot Actions page (with BACK, PILOT_BUZZ, PILOT_FIN..DNS; PILOT_RSSI disabled while staged)
  local seat1
  for _, b in ipairs(rd.hitboxes()) do if b.target == "SEAT 1" then seat1 = b; break end end
  assertTrue(seat1 ~= nil, "expected SEAT 1 on Run tab")
  nowTick = nowTick + 5
  local pageText = captureDrawText(function()
    rd.run(EVT_TOUCH_TAP, { x = seat1.x + 20, y = seat1.y + 10 })
  end)
  assertContains(pageText, "Alert pilot", "Pilot Actions page must show Alert pilot row")
  assertContains(pageText, "Available once heat starts", "RSSI trace row must show disabled explanation while staged")
  local hasBack, hasBuzz, hasRssi, hasFin = false, false, false, false
  for _, b in ipairs(rd.hitboxes()) do
    if b.target == "BACK" then hasBack = true end
    if b.target == "PILOT_BUZZ" then hasBuzz = true end
    if b.target == "PILOT_RSSI" then hasRssi = true end
    if b.target == "PILOT_FIN" then hasFin = true end
  end
  assertTrue(hasBack and hasBuzz and hasFin, "Pilot Actions page must expose BACK, PILOT_BUZZ, and PILOT_FIN")
  assertFalse(hasRssi, "PILOT_RSSI must not be interactive while heat is staged (phase=1)")

  -- Rolling the jog wheel on Pilot Actions page must partial-repaint ONLY the affected row(s), never full screen!
  nowTick = nowTick + 4
  local wheelOps = measureLcdOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
  assertTrue(wheelOps.lvgl > 0 and wheelOps.pixels < 60000, "Pilot Actions wheel step must partial-repaint rows only (got px=" .. tostring(wheelOps.pixels) .. ")")

  -- Pressing EXIT returns cleanly to the Run tab
  nowTick = nowTick + 4
  local backText = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT, nil) end)
  assertContains(backText, "Run", "EXIT from Pilot Actions page must return to Run tab")
end)

test("DIR/PILOT switcher stays pixel-locked at x=246 and title bar shows pilot callsign in both modes", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 9, myName = "OneEye" })
  local rdTexts = captureDrawText(function() rd.run(0, nil) end)
  assertContains(rdTexts, "OneEye", "RD home title bar must show pilot callsign")
  assertNotContains(rdTexts, "Race Director", "RD home title bar must not repeat Race Director when pilot is claimed")
  local rdSw
  for _, b in ipairs(rd.hitboxes()) do if b.target == "ROLE_SWITCH" then rdSw = b; break end end

  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, canDirect = true, mySlot = 9, myName = "OneEye" })
  local rpTexts = captureDrawText(function() rp.run(0, nil) end)
  assertContains(rpTexts, "OneEye", "RP home title bar must show pilot callsign")
  assertNotContains(rpTexts, "OneEye Race", "RP home title bar must show clean pilot callsign without Race suffix")
  local rpSw
  for _, b in ipairs(rp.hitboxes()) do if b.target == "ROLE_SWITCH" then rpSw = b; break end end

  assertTrue(rdSw ~= nil and rpSw ~= nil, "both RD and RP must render ROLE_SWITCH")
  assertEq(rdSw.x, rpSw.x, "DIR/PILOT switcher must stay at identical horizontal x across Director and Pilot views")
  assertEq(rdSw.x, 246, "DIR/PILOT switcher must be pinned at x=246")
end)

test("Find Existing Pilot parses 20-char wide callsigns on 0x1A without 7-char truncation", function()
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ skipSplash = true, startStep = 2 })
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpLinkFrame() }
  nowTick = nowTick + 20
  boot.run(0, nil)
  -- Tap "Find Existing Pilot"
  local findBtn
  for _, b in ipairs(boot.hitboxes()) do
    if b.label == "Find Existing Pilot" or b.target == "FIND_PILOT" then findBtn = b; break end
  end
  if findBtn then
    nowTick = nowTick + 5
    boot.run(EVT_TOUCH_TAP, { x = findBtn.x + 20, y = findBtn.y + 10 })
    -- Deliver a wide-mode (0x40) 0x1A frame with a 15-character callsign
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x1A
    d[5] = 1; d[6] = 0; d[7] = 1; d[8] = 0x41 -- wideMode (0x40) + hasUID
    d[11] = 3; d[12] = 0x11
    local longNm = "SuperLongPilotX"
    for c = 1, #longNm do d[12 + c] = string.byte(longNm, c) end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 10
    local drawn = captureDrawText(function() boot.run(0, nil) end)
    assertContains(drawn, "SuperLongPilotX", "Find Existing Pilot must display full 15-char callsign without 7-char truncation")
  end
end)

test("Pilot Standings caches rows & partial-repaints on wheel, and Open Qualifier button says QUEUE UP", function()
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, canDirect = true, mySlot = 9, myName = "OneEye" })
  local main = {}
  for i = 1, 56 do main[i] = 0 end
  main[1], main[2], main[3], main[4] = 0xEA, 0xCE, 0x53, 0x17
  main[5] = 0x04 -- isOpenQual (bit 2), not queued
  main[6] = 9
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpLinkFrame() }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = main }
  nowTick = nowTick + 20
  rp.run(0, nil)

  -- Open My Race (tab == 1) and verify action button says "QUEUE UP" when not queued
  local myRaceRow
  for _, b in ipairs(rp.hitboxes()) do if b.target == "MENU_MY_RACE" then myRaceRow = b; break end end
  assertTrue(myRaceRow ~= nil, "expected MENU_MY_RACE")
  nowTick = nowTick + 5
  local myRaceTexts = captureDrawText(function()
    rp.run(EVT_TOUCH_TAP, { x = myRaceRow.x + 20, y = myRaceRow.y + 10 })
  end)
  assertContains(myRaceTexts, "QUEUE UP", "Open Qualifier unqueued action button must say QUEUE UP")
  assertNotContains(myRaceTexts, "I'M READY", "Open Qualifier unqueued button must not say I'M READY")

  -- Return to Home Menu and open Standings (tab == 3)
  nowTick = nowTick + 5
  rp.run(EVT_VIRTUAL_EXIT, nil)
  local stRow
  for _ = 1, 6 do
    for _, b in ipairs(rp.hitboxes()) do if b.x and b.target == "MENU_STATS" then stRow = b; break end end
    if stRow then break end
    nowTick = nowTick + 2
    rp.run(EVT_VIRTUAL_NEXT, nil)
  end
  assertTrue(stRow ~= nil, "expected MENU_STATS")
  nowTick = nowTick + 5
  rp.run(EVT_TOUCH_TAP, { x = stRow.x + 20, y = stRow.y + 10 })

  local function makeStatChunk(startRank, total)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x19
    d[5] = math.min(4, total - startRank + 1)
    d[6] = 4; d[7] = 1; d[10] = total
    for r = 0, d[5] - 1 do
      local base = 11 + r * 11
      local rk = startRank + r
      d[base] = rk + (rk == 1 and 0x80 or 0)
      local nm = "Pil" .. tostring(rk)
      for c = 1, #nm do d[base + c] = string.byte(nm, c) end
      d[base + 7] = 50; d[base + 9] = 20
    end
    return d
  end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeStatChunk(1, 8) }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeStatChunk(5, 8) }
  nowTick = nowTick + 10
  rp.run(0, nil)

  -- Jog-wheel NEXT on Standings must partial-repaint ONLY the 4 flat rows + scrollbar (<= 25 LVGL ops, < 80k px)!
  nowTick = nowTick + 4
  local stText = {}
  local stOps = measureLcdOps(function()
    stText = captureDrawText(function() rp.run(EVT_VIRTUAL_NEXT, nil) end)
  end)
  assertContains(stText, "Pil5", "Standings wheel scroll must reveal cached rank #5 immediately")
  assertContains(stText, "5", "Standings wheel scroll must render rank 5")
  assertTrue(stOps.lvgl > 0 and stOps.lvgl <= 30, "Standings wheel scroll must use <= 30 LVGL ops (got " .. tostring(stOps.lvgl) .. ")")
  assertTrue(stOps.pixels < 80000, "Standings wheel scroll must partial-repaint rows only (got px=" .. tostring(stOps.pixels) .. ")")
end)

test("Lap audio announces 'twelve forty-three' / 'eight ninety-five' ONLY inside My Race & My Practice", function()
  local tones, nums = {}, {}
  local origTone, origNum = playTone, playNumber
  playTone = function(f, d) tones[#tones + 1] = f end
  playNumber = function(v) nums[#nums + 1] = v end

  prim.setLapAudioMode(2) -- VOICE
  prim.announceLap(1243, 0, 1)
  assertEq(#tones, 1, "single crossing beep for regular lap")
  assertEq(table.concat(nums, ","), "12,43", "12.43s must speak 'twelve forty-three' without 'point'")

  tones, nums = {}, {}
  prim.announceLap(895, 895, 2) -- PB on lap 2 -> ascending double chirp + "eight ninety-five"
  assertEq(#tones, 2, "PB lap must play ascending double chirp")
  assertEq(table.concat(nums, ","), "8,95", "8.95s must speak 'eight ninety-five'")

  tones, nums = {}, {}
  prim.announceLap(1105, 895, 3) -- 11.05s -> "eleven zero five"
  assertEq(table.concat(nums, ","), "11,0,5", "11.05s must speak 'eleven zero five'")

  -- Verify Race Pilot ONLY announces when inside My Race (tab == 1), NOT on Home Menu (tab == 0)
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, canDirect = true, mySlot = 9, myName = "OneEye" })
  local function makeMain(laps, lastCs, pbCs)
    local m = {}
    for i = 1, 56 do m[i] = 0 end
    m[1], m[2], m[3], m[4] = 0xEA, 0xCE, 0x53, 0x17
    m[5] = 0x09 -- seated + heatRunning
    m[6] = 9
    m[29] = pbCs % 256; m[30] = math.floor(pbCs / 256)
    m[31] = lastCs % 256; m[32] = math.floor(lastCs / 256)
    m[36] = laps
    return m
  end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpLinkFrame() }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeMain(1, 1300, 1300) }
  nowTick = nowTick + 20; rp.run(0, nil)

  -- Lap 2 arrives while still on Home Menu (tab == 0): must NOT speak!
  tones, nums = {}, {}
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeMain(2, 1243, 1243) }
  nowTick = nowTick + 45; rp.run(0, nil)
  assertEq(#tones, 0, "must not beep lap while on Home Menu")
  assertEq(#nums, 0, "must not speak lap while on Home Menu")

  -- Enter My Race (tab == 1) and receive Lap 3 (8.95s): MUST beep + speak "eight ninety-five"!
  local myRaceRow
  for _, b in ipairs(rp.hitboxes()) do if b.target == "MENU_MY_RACE" then myRaceRow = b; break end end
  assertTrue(myRaceRow ~= nil, "expected MENU_MY_RACE")
  nowTick = nowTick + 5
  rp.run(EVT_TOUCH_TAP, { x = myRaceRow.x + 20, y = myRaceRow.y + 10 })
  tones, nums = {}, {}
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeMain(3, 895, 895) }
  nowTick = nowTick + 15; rp.run(0, nil)
  assertTrue(#tones >= 1, "new lap inside My Race must beep immediately")
  assertEq(table.concat(nums, ","), "8,95", "new lap inside My Race must speak 'eight ninety-five'")

  -- OFF mode suppresses all lap audio
  prim.setLapAudioMode(0)
  tones, nums = {}, {}
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeMain(4, 880, 880) }
  nowTick = nowTick + 15; rp.run(0, nil)
  assertEq(#tones, 0, "OFF mode must suppress lap beep")
  assertEq(#nums, 0, "OFF mode must suppress lap voice")

  prim.setLapAudioMode(2)
  playTone, playNumber = origTone, origNum
end)

test("Race Director Run live countdown clock partial-repaints in <=4 LVGL ops, suppresses 1Hz redraws, and snaps to exact tenths when heat ends", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 1, myName = "OneEye" })
  local function makeCountdownPkt(tenthsLeft, running, phase)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x11
    d[5] = 0x01 + (running and 0x02 or 0) + 0x04 -- raceMode | running? | countdown
    d[6] = 0x30 + (phase or 3) -- targetLaps=3
    d[7] = tenthsLeft % 256; d[8] = math.floor(tenthsLeft / 256)
    d[10] = 1; d[16] = 4
    d[11], d[12], d[13], d[14] = string.byte("W"), string.byte("1"), string.byte("-"), string.byte("1")
    d[17], d[18], d[19], d[20] = string.byte("D"), string.byte("i"), string.byte("n"), 0
    d[23] = 0x11
    return d
  end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeCountdownPkt(1200, true, 3) } -- 02:00.0
  nowTick = nowTick + 20
  rd.run(0, nil)
  local runBtn
  for _, b in ipairs(rd.hitboxes()) do if b.x and b.target == "MENU_RUN" then runBtn = b; break end end
  assertTrue(runBtn ~= nil, "expected MENU_RUN")
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_TAP, { x = runBtn.x + 20, y = runBtn.y + 20 })

  -- 100ms later: tenths digit changes (01:59.9 -> 01:59.8) -> ONLY changed digit repainted (<= 4 LVGL ops)!
  nowTick = nowTick + 10
  local tickOps = measureLcdOps(function() rd.run(0, nil) end)
  assertTrue(tickOps.lvgl > 0 and tickOps.lvgl <= 4, "100ms live clock tick must partial-repaint in <= 4 LVGL ops (got " .. tostring(tickOps.lvgl) .. ")")

  -- 2 seconds later, server sends matching countdown packet (1180 tenths = 118.0s): estClk must subtract elapsed so frameChanged suppresses full redraw!
  nowTick = nowTick + 200
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeCountdownPkt(1180, true, 3) }
  local syncOps = measureLcdOps(function() rd.run(0, nil) end)
  assertTrue(syncOps.lvgl <= 10, "Steady 1Hz countdown packet must not trigger full-screen redraw (got " .. tostring(syncOps.lvgl) .. " LVGL ops)")

  -- Heat ends at 01:22.4 remaining (824 tenths, phase=5 FINISHED, running=false): radio must re-sync and display exact "01:22.4"!
  nowTick = nowTick + 15
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeCountdownPkt(824, false, 5) }
  local endDrawn = captureDrawText(function() rd.run(0, nil) end)
  assertContains(endDrawn, "01:22.4", "Finished heat must re-sync and display exact remaining tenths (01:22.4)")
end)
