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

test("stepDirHeatSwitch uses edge-only transitions for momentary, 2-way, and 3-way (UP/MID/DN) switches", function()
  local events = {}
  local swVals = { sh = -1024, sf = -1024, sd = -1024 }
  withMockSwitches(swVals, function()
    prim.setDirHeatSwitch("SH DN")
    prim.setDirEstopSwitch("SF DN")
    assertEq(prim.getDirHeatSwitch(), "SH DN", "persisted start/stop switch should be SH DN")
    assertEq(prim.getDirEstopSwitch(), "SF DN", "persisted estop switch should be SF DN")

    local function step(heatState, armed)
      return prim.stepDirHeatSwitch(nowTick, {
        canDirect = true,
        isArmed = armed,
        heatState = heatState,
        onStart = function() events[#events + 1] = "start" end,
        onCancel = function() events[#events + 1] = "cancel" end,
        onStop = function() events[#events + 1] = "stop" end,
        onEstop = function() events[#events + 1] = "estop" end,
      })
    end

    -- 1. While ARMED (CH5 high), pressing SH or SF must NEVER trigger, nor on disarm while still held
    swVals.sh = 1024
    swVals.sf = 1024
    step("staged", true)
    nowTick = nowTick + 100
    step("staged", true)
    assertEq(#events, 0, "armed presses must never trigger")
    nowTick = nowTick + 60
    step("staged", false)
    assertEq(#events, 0, "disarming while still active must not misfire")

    -- 2. Release SH, then press SH -> immediately fires START; staying active does NOT double-fire
    swVals.sh = -1024
    swVals.sf = -1024
    step("staged", false)
    swVals.sh = 1024
    step("staged", false)
    assertEq(#events, 1, "rising edge on SH DN while staged should fire start")
    assertEq(events[1], "start", "event 1 should be start")
    nowTick = nowTick + 80
    step("countdown", false)
    assertEq(#events, 1, "holding SH DN must not re-fire without leaving DN")

    -- 3. 3-way middle position (SD MID): fires on BOTH -1024 -> 0 AND +1024 -> 0 transitions!
    swVals.sd = -1024
    prim.setDirHeatSwitch("SD MID")
    nowTick = nowTick + 70
    step("countdown", false)
    swVals.sd = 0
    step("countdown", false)
    assertEq(#events, 2, "transition -1024 -> 0 on SD MID should cancel countdown")
    assertEq(events[2], "cancel", "event 2 should be cancel")

    -- Staying in MID does nothing; moving to DN (+1024) does nothing; returning +1024 -> 0 fires STOP!
    nowTick = nowTick + 70
    step("running", false)
    assertEq(#events, 2, "staying at SD MID must not re-fire")
    swVals.sd = 1024
    step("running", false)
    assertEq(#events, 2, "moving SD MID -> DN must not fire")
    swVals.sd = 0
    step("running", false)
    assertEq(#events, 3, "transition +1024 -> 0 on SD MID should stop running heat")
    assertEq(events[3], "stop", "event 3 should be stop")

    -- 4. 2-way SF DN Emergency Stop transition
    swVals.sf = 1024
    step("running", false)
    assertEq(#events, 4, "transition UP -> DN on SF DN should fire estop")
    assertEq(events[4], "estop", "event 4 should be estop")

    -- 5. Logical switch L01 (e.g. EdgeTX AND combo) edge-triggered Emergency Stop
    swVals.ls1 = -1024
    prim.setDirEstopSwitch("L01")
    assertEq(prim.getDirEstopSwitch(), "L01", "persisted estop switch should be L01")
    nowTick = nowTick + 70
    step("running", false)
    assertEq(#events, 4, "inactive L01 must not fire")
    swVals.ls1 = 1024
    step("running", false)
    assertEq(#events, 5, "rising edge on logical switch L01 should fire estop")
    assertEq(events[5], "estop", "event 5 should be estop")
    nowTick = nowTick + 70
    step("running", false)
    assertEq(#events, 5, "staying active on L01 must not re-fire")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)

test("rd_color Director Settings keeps switch box in edit mode across switch flips until ENTER", function()
  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
  prim.resetDirHeatSwitchState()

  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  local swVals = { sh = -1024, sf = -1024, sd = -1024, ch5 = -1024 }

  withMockSwitches(swVals, function()
    rd.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "OneEye" })

    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x11
    d[5] = 0x01 -- flags: isRace=true
    d[6] = 1    -- phase = 1 (READY/STAGED)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rd.run(0, nil)

    local setBtn = nil
    for step = 1, 10 do
      nowTick = nowTick + 20
      rd.run(EVT_VIRTUAL_NEXT, nil)
      local hbs = rd.hitboxes()
      for i = 1, #hbs do
        if hbs[i].target == "MENU_SETTINGS" then setBtn = hbs[i]; break end
      end
      if setBtn then break end
    end
    assertTrue(setBtn ~= nil, "MENU_SETTINGS hitbox should exist")
    nowTick = nowTick + 20
    rd.run(EVT_TOUCH_TAP, { x = setBtn.x + 20, y = setBtn.y + 10 })

    local hbs = rd.hitboxes()
    local startBtn, estopBtn = nil, nil
    for i = 1, #hbs do
      if hbs[i].target == "DIR_SW_START" then startBtn = hbs[i] end
      if hbs[i].target == "DIR_SW_ESTOP" then estopBtn = hbs[i] end
    end
    assertTrue(startBtn ~= nil and estopBtn ~= nil, "Both enterable switch buttons should exist")

    -- Enter Start / Stop Heat selector, flip SD -> MID -> DN -> UP; MUST stay in edit mode until ENTER!
    nowTick = nowTick + 20
    rd.run(EVT_TOUCH_TAP, { x = startBtn.x + 10, y = startBtn.y + 10 })
    assertTrue(prim.isDirSwitchEditing(), "tapping Start/Stop selector should enter edit mode")

    swVals.sd = 0
    nowTick = nowTick + 10
    local midDrawn = captureDrawText(function() rd.run(0, nil) end)
    assertTrue(prim.isDirSwitchEditing(), "flipping SD to MID must stay in edit mode")
    assertContains(midDrawn, "SD", "UI should preview SD live while editing")

    swVals.sd = 1024
    nowTick = nowTick + 10
    local dnDrawn = captureDrawText(function() rd.run(0, nil) end)
    assertTrue(prim.isDirSwitchEditing(), "flipping SD to DN must stay in edit mode")
    assertContains(dnDrawn, "SD", "UI should preview SD live while editing")

    swVals.sd = -1024
    nowTick = nowTick + 10
    local upDrawn = captureDrawText(function() rd.run(0, nil) end)
    assertTrue(prim.isDirSwitchEditing(), "flipping SD to UP must stay in edit mode")
    assertContains(upDrawn, "SD", "UI should preview SD live while editing")

    -- Press ENTER to confirm and exit edit mode
    nowTick = nowTick + 10
    rd.run(EVT_VIRTUAL_ENTER, nil)
    assertFalse(prim.isDirSwitchEditing(), "pressing ENTER should save and exit edit mode")
    assertEq(prim.getDirHeatSwitch(), "SD UP", "Start/Stop switch should be saved as SD UP")

    -- Go back to menu, move SD away from UP then back to UP -> sends CMD_RACE_START (0x10)
    rd.run(EVT_VIRTUAL_EXIT, nil)
    txLog = {}
    swVals.sd = 0
    nowTick = nowTick + 5
    rd.run(0, nil)
    swVals.sd = -1024
    nowTick = nowTick + 5
    rd.run(0, nil)
    local sentStart = false
    for i = 1, #txLog do
      local pkt = txLog[i].data
      if pkt and pkt[6] == 0x10 then sentStart = true; break end
    end
    assertTrue(sentStart, "Transitioning to SD UP while staged & disarmed should send CMD_RACE_START (0x10)")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)

test("rp_color triggers CMD_RACE_START (0x10) only when canDirect=true and disarmed", function()
  local swVals = { sh = -1024, ch5 = -1024 }
  withMockSwitches(swVals, function()
    prim.setDirHeatSwitch("SH DN")
    prim.setDirEstopSwitch("OFF")

    -- 1. Regular pilot (canDirect=false) pressing SH must NOT send CMD_RACE_START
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
    for i = 1, #txLog do
      local pkt = txLog[i].data
      assertFalse(pkt and pkt[6] == 0x10, "Non-director pilot must never trigger CMD_RACE_START")
    end

    -- 2. Flying Director (canDirect=true) in Pilot view pressing SH while disarmed MUST send CMD_RACE_START
    swVals.sh = -1024
    prim.setDirHeatSwitch("SH DN")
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
    local sentStart = false
    for i = 1, #txLog do
      local pkt = txLog[i].data
      if pkt and pkt[6] == 0x10 then sentStart = true; break end
    end
    assertTrue(sentStart, "Flying director in rp_color pressing SH while disarmed should send CMD_RACE_START (0x10)")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)
