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

    -- 1. While ARMED (CH5 high), Start/Stop (SH) must NEVER trigger, nor on disarm while still held;
    --    Emergency Stop (SF) MUST fire immediately even while armed!
    swVals.sh = 1024
    step("staged", true)
    nowTick = nowTick + 100
    step("staged", true)
    assertEq(#events, 0, "armed Start/Stop press must never trigger")
    nowTick = nowTick + 60
    step("staged", false)
    assertEq(#events, 0, "disarming while still holding SH must not misfire")

    -- Emergency Stop while ARMED -> fires immediately!
    swVals.sf = 1024
    step("running", true)
    assertEq(#events, 1, "Emergency Stop MUST fire even while CH5 is armed")
    assertEq(events[1], "estop", "event 1 should be armed estop")
    swVals.sf = -1024
    nowTick = nowTick + 70
    step("staged", false)

    -- 2. Release SH, then press SH -> immediately fires START; staying active does NOT double-fire
    swVals.sh = -1024
    step("staged", false)
    swVals.sh = 1024
    step("staged", false)
    assertEq(#events, 2, "rising edge on SH DN while staged should fire start")
    assertEq(events[2], "start", "event 2 should be start")
    nowTick = nowTick + 80
    step("countdown", false)
    assertEq(#events, 2, "holding SH DN must not re-fire without leaving DN")

    -- 3. 3-way middle position (SD MID): fires on BOTH -1024 -> 0 AND +1024 -> 0 transitions!
    swVals.sd = -1024
    prim.setDirHeatSwitch("SD MID")
    nowTick = nowTick + 70
    step("countdown", false)
    swVals.sd = 0
    step("countdown", false)
    assertEq(#events, 3, "transition -1024 -> 0 on SD MID should cancel countdown")
    assertEq(events[3], "cancel", "event 3 should be cancel")

    -- Staying in MID does nothing; moving to DN (+1024) does nothing; returning +1024 -> 0 fires STOP!
    nowTick = nowTick + 70
    step("running", false)
    assertEq(#events, 3, "staying at SD MID must not re-fire")
    swVals.sd = 1024
    step("running", false)
    assertEq(#events, 3, "moving SD MID -> DN must not fire")
    swVals.sd = 0
    step("running", false)
    assertEq(#events, 4, "transition +1024 -> 0 on SD MID should stop running heat")
    assertEq(events[4], "stop", "event 4 should be stop")

    -- 4. 2-way SF DN Emergency Stop transition while disarmed
    swVals.sf = 1024
    step("running", false)
    assertEq(#events, 5, "transition UP -> DN on SF DN should fire estop")
    assertEq(events[5], "estop", "event 5 should be estop")

    -- 5. Logical switch L01 (e.g. EdgeTX AND combo) edge-triggered Emergency Stop while armed
    swVals.ls1 = -1024
    prim.setDirEstopSwitch("L01")
    assertEq(prim.getDirEstopSwitch(), "L01", "persisted estop switch should be L01")
    nowTick = nowTick + 70
    step("running", true)
    assertEq(#events, 5, "inactive L01 must not fire")
    swVals.ls1 = 1024
    step("running", true)
    assertEq(#events, 6, "rising edge on logical switch L01 while armed should fire estop")
    assertEq(events[6], "estop", "event 6 should be estop")
    nowTick = nowTick + 70
    step("running", true)
    assertEq(#events, 6, "staying active on L01 must not re-fire")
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

    -- Go back to menu: Start/Stop MUST NOT fire on the Landing Menu, only inside Run (tab == 1)!
    prim.setDirEstopSwitch("SF DN")
    rd.run(EVT_VIRTUAL_EXIT, nil)
    txLog = {}
    swVals.sd = 0
    nowTick = nowTick + 5
    rd.run(0, nil)
    swVals.sd = -1024
    nowTick = nowTick + 5
    rd.run(0, nil)
    for i = 1, #txLog do
      local pkt = txLog[i].data
      assertFalse(pkt and pkt[6] == 0x10, "Start/Stop must NOT fire from Landing Menu")
    end

    -- Emergency Stop MUST still fire from the Landing Menu!
    swVals.sf = 1024
    nowTick = nowTick + 5
    rd.run(0, nil)
    local sentMenuEstop = false
    for i = 1, #txLog do
      local pkt = txLog[i].data
      if pkt and pkt[6] == 0x12 then sentMenuEstop = true; break end
    end
    assertTrue(sentMenuEstop, "Emergency Stop should fire from anywhere in the menus")
    swVals.sf = -1024

    -- Scroll back to top of menu and enter Run (tab == 1), then trigger SD UP -> sends CMD_RACE_START (0x10)
    local runBtn = nil
    for step = 1, 10 do
      nowTick = nowTick + 10
      rd.run(EVT_VIRTUAL_PREV, nil)
      local mhbs = rd.hitboxes()
      for i = 1, #mhbs do
        if mhbs[i].target == "MENU_RUN" then runBtn = mhbs[i]; break end
      end
      if runBtn then break end
    end
    assertTrue(runBtn ~= nil, "MENU_RUN hitbox should exist")
    nowTick = nowTick + 10
    rd.run(EVT_TOUCH_TAP, { x = runBtn.x + 20, y = runBtn.y + 10 })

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
    assertTrue(sentStart, "Transitioning to SD UP on Run tab while staged & disarmed should send CMD_RACE_START (0x10)")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)

test("rp_color triggers CMD_RACE_START (0x10) on My Race only when canDirect=true and disarmed", function()
  local swVals = { sh = -1024, ch5 = -1024 }
  withMockSwitches(swVals, function()
    prim.setDirHeatSwitch("SH DN")
    prim.setDirEstopSwitch("OFF")

    -- 1. Regular pilot (canDirect=false) on My Race pressing SH must NOT send CMD_RACE_START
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
    -- Enter My Race (first menu item)
    nowTick = nowTick + 10
    rp.run(EVT_VIRTUAL_ENTER, nil)

    txLog = {}
    swVals.sh = 1024
    nowTick = nowTick + 5
    rp.run(0, nil)
    for i = 1, #txLog do
      local pkt = txLog[i].data
      assertFalse(pkt and pkt[6] == 0x10, "Non-director pilot must never trigger CMD_RACE_START")
    end

    -- 2. Flying Director (canDirect=true) in Pilot view: blocked on Menu, active on My Race!
    swVals.sh = -1024
    prim.setDirHeatSwitch("SH DN")
    local rpDir = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
    rpDir.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
    d[17] = 1
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rpDir.run(0, nil)

    -- On Landing Menu (tab == 0): Start/Stop must NOT fire
    txLog = {}
    swVals.sh = 1024
    nowTick = nowTick + 5
    rpDir.run(0, nil)
    for i = 1, #txLog do
      local pkt = txLog[i].data
      assertFalse(pkt and pkt[6] == 0x10, "Flying director on Landing Menu must not trigger CMD_RACE_START")
    end

    -- Enter My Race (tab == 1), release and press SH -> sends CMD_RACE_START (0x10)
    swVals.sh = -1024
    nowTick = nowTick + 10
    rpDir.run(EVT_VIRTUAL_ENTER, nil)
    txLog = {}
    swVals.sh = 1024
    nowTick = nowTick + 5
    rpDir.run(0, nil)
    local sentStart = false
    for i = 1, #txLog do
      local pkt = txLog[i].data
      if pkt and pkt[6] == 0x10 then sentStart = true; break end
    end
    assertTrue(sentStart, "Flying director on My Race pressing SH while disarmed should send CMD_RACE_START (0x10)")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)

test("rd_color triggers CMD_RACE_ESTOP (0x12) via logical switch L01 even while CH5 is ARMED", function()
  local swVals = { sh = -1024, ch5 = 1024, ls1 = 0 }
  withMockSwitches(swVals, function()
    prim.setDirHeatSwitch("SH DN")
    prim.setDirEstopSwitch("L01")
    prim.resetDirHeatSwitchState()

    local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
    rd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })

    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x11
    d[5] = 0x03 -- phase=3 (running)
    d[7] = 1    -- heatIdx=1
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rd.run(0, nil) -- primes estopPrev = false while armed

    txLog = {}
    swVals.ls1 = 1024
    nowTick = nowTick + 20
    local drawn = captureDrawText(function() rd.run(0, nil) end)
    local sentEstop = false
    for i = 1, #txLog do
      local pkt = txLog[i].data
      if pkt and pkt[6] == 0x12 then sentEstop = true; break end
    end
    assertTrue(sentEstop, "Emergency Stop logical switch L01 must bypass CH5 arm lock and send CMD_RACE_ESTOP (0x12)")
    assertNotContains(drawn, "CONTROLS LOCKED", "Emergency Stop must not be blocked by CONTROLS LOCKED modal while armed")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)
