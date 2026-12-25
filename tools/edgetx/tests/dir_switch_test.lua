-- Tests for Director Heat Start / Cancel / Stop physical switch settings and flight-safe gating.

local origGetValue = getValue

local function withMockSwitches(vals, fn)
  getValue = function(src)
    local k = string.lower(tostring(src or ""))
    return vals[k] or -1024
  end
  local ok, err = pcall(fn)
  getValue = origGetValue
  if not ok then error(err, 2) end
end

test("stepDirHeatSwitch gates on disarmed CH5, holds 0.4s to start, 0.15s to cancel, 1.5s to stop", function()
  prim.setDirHeatSwitch("SH")
  prim.resetDirHeatSwitchState()
  assertEq(prim.getDirHeatSwitch(), "SH", "persisted switch should be SH")

  local events = {}
  local swVals = { sh = -1024 }
  withMockSwitches(swVals, function()
    local function step(heatState, armed)
      return prim.stepDirHeatSwitch(nowTick, {
        canDirect = true,
        isArmed = armed,
        heatState = heatState,
        onStart = function() events[#events + 1] = "start" end,
        onCancel = function() events[#events + 1] = "cancel" end,
        onStop = function() events[#events + 1] = "stop" end,
      })
    end

    -- 1. While ARMED (CH5 high), pulling SH must NEVER trigger start or stop
    swVals.sh = 1024
    step("staged", true)
    nowTick = nowTick + 100
    step("staged", true)
    assertEq(#events, 0, "armed pull must never start heat")

    -- Disarming while STILL holding SH must require release first (no misfire on disarm!)
    nowTick = nowTick + 60
    step("staged", false)
    assertEq(#events, 0, "disarming while still holding SH must not misfire")

    -- Release SH, then pull and hold 0.4s (40 ticks) while staged & disarmed -> fires START
    swVals.sh = -1024
    step("staged", false)
    swVals.sh = 1024
    step("staged", false)
    nowTick = nowTick + 25
    step("staged", false)
    assertEq(#events, 0, "0.25s hold should not start yet")
    nowTick = nowTick + 20
    step("staged", false)
    assertEq(#events, 1, "0.45s hold should fire start")
    assertEq(events[1], "start", "event 1 should be start")

    -- Continuing to hold SH without release must not double-fire
    nowTick = nowTick + 50
    step("countdown", false)
    assertEq(#events, 1, "must release before cancelling countdown")

    -- Release then quick pull (0.15s = 15 ticks) during countdown -> fires CANCEL
    swVals.sh = -1024
    step("countdown", false)
    swVals.sh = 1024
    step("countdown", false)
    nowTick = nowTick + 16
    step("countdown", false)
    assertEq(#events, 2, "0.16s pull during countdown should cancel")
    assertEq(events[2], "cancel", "event 2 should be cancel")

    -- Release then short pull (0.5s) while running -> must NOT stop (needs 1.5s hold!)
    swVals.sh = -1024
    step("running", false)
    swVals.sh = 1024
    step("running", false)
    nowTick = nowTick + 60
    step("running", false)
    assertEq(#events, 2, "0.6s hold must not stop a running heat")
    nowTick = nowTick + 100
    step("running", false)
    assertEq(#events, 3, "1.6s hold while disarmed should stop heat")
    assertEq(events[3], "stop", "event 3 should be stop")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)

test("rd_color Settings page cycles Heat Start/Stop switch and fires CMD_RACE_START (0x10) when pulled", function()
  prim.setDirHeatSwitch("OFF")
  prim.resetDirHeatSwitchState()

  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  local swVals = { sh = -1024, ch5 = -1024 }

  withMockSwitches(swVals, function()
    rd.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "OneEye" })

    -- Inject Page 0x11 (Race Run: phase=1 READY/STAGED) so director is online and staged
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x11
    d[5] = 0x01 -- flags: isRace=true
    d[6] = 1    -- phase = 1 (READY/STAGED)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rd.run(0, nil)

    -- Scroll down the Race Director menu to bring Settings (row > 5) into view
    local setBtn = nil
    local menuDrawn = {}
    for step = 1, 10 do
      nowTick = nowTick + 20
      menuDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
      local hbs = rd.hitboxes()
      for i = 1, #hbs do
        if hbs[i].target == "MENU_SETTINGS" then setBtn = hbs[i]; break end
      end
      if setBtn then break end
    end
    assertContains(menuDrawn, "Settings", "Race Director menu should show Settings row when scrolled")
    assertTrue(setBtn ~= nil, "MENU_SETTINGS hitbox should exist")
    nowTick = nowTick + 20
    local setDrawn = captureDrawText(function()
      rd.run(EVT_TOUCH_TAP, { x = setBtn.x + 20, y = setBtn.y + 10 })
    end)
    assertContains(setDrawn, "Director Settings", "Settings page title should render")
    assertContains(setDrawn, "Heat Start / Stop Switch", "Switch label should render")
    assertContains(setDrawn, "OFF", "Initial switch should be OFF")

    -- Tap '>' button to select SH
    hbs = rd.hitboxes()
    local nextBtn = nil
    for i = 1, #hbs do
      if hbs[i].target == "DIR_SW_NEXT" then nextBtn = hbs[i]; break end
    end
    assertTrue(nextBtn ~= nil, "DIR_SW_NEXT hitbox should exist")
    nowTick = nowTick + 20
    local afterNext = captureDrawText(function()
      rd.run(EVT_TOUCH_TAP, { x = nextBtn.x + 10, y = nextBtn.y + 10 })
    end)
    assertContains(afterNext, "SH", "Switch should cycle to SH")
    assertEq(prim.getDirHeatSwitch(), "SH", "Persisted switch should now be SH")

    -- Go back to menu so switch trigger is active, then pull SH for 0.45s while disarmed
    rd.run(EVT_VIRTUAL_EXIT, nil)
    txLog = {}
    prim.resetDirHeatSwitchState()
    swVals.sh = 1024
    nowTick = nowTick + 5
    rd.run(0, nil)
    nowTick = nowTick + 45
    rd.run(0, nil)

    local sentStart = false
    for i = 1, #txLog do
      local pkt = txLog[i].data
      if pkt and pkt[6] == 0x10 then sentStart = true; break end
    end
    assertTrue(sentStart, "Pulling SH while staged & disarmed should send CMD_RACE_START (0x10)")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)

test("rp_color triggers CMD_RACE_START (0x10) only when canDirect=true and disarmed", function()
  prim.setDirHeatSwitch("SH")
  prim.resetDirHeatSwitchState()

  local swVals = { sh = -1024, ch5 = -1024 }
  withMockSwitches(swVals, function()
    -- 1. Regular pilot (canDirect=false) pulling SH must NOT send CMD_RACE_START
    local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
    rp.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = false, mySlot = 2, myName = "Red5" })
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x17
    d[5] = 0x01 -- seated=true, heatRunning=false
    d[17] = 2   -- mySlot=2
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rp.run(0, nil)

    txLog = {}
    swVals.sh = 1024
    nowTick = nowTick + 5
    rp.run(0, nil)
    nowTick = nowTick + 45
    rp.run(0, nil)
    for i = 1, #txLog do
      local pkt = txLog[i].data
      assertFalse(pkt and pkt[6] == 0x10, "Non-director pilot must never trigger CMD_RACE_START")
    end

    -- 2. Flying Director (canDirect=true) in Pilot view pulling SH while disarmed MUST send CMD_RACE_START
    swVals.sh = -1024
    prim.resetDirHeatSwitchState()
    local rpDir = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
    rpDir.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
    d[17] = 1
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rpDir.run(0, nil)

    txLog = {}
    swVals.sh = 1024
    nowTick = nowTick + 5
    rpDir.run(0, nil)
    nowTick = nowTick + 45
    rpDir.run(0, nil)
    local sentStart = false
    for i = 1, #txLog do
      local pkt = txLog[i].data
      if pkt and pkt[6] == 0x10 then sentStart = true; break end
    end
    assertTrue(sentStart, "Flying director in rp_color pulling SH while disarmed should send CMD_RACE_START (0x10)")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)
