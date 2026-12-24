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
  boot.run(0, nil)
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
  boot.run(0, nil)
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
