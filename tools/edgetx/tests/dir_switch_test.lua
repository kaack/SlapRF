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

test("stepDirHeatSwitch triggers immediately on rising edge for Start/Cancel/Stop and Emergency Stop, gated on disarmed CH5", function()
  prim.setDirHeatSwitch("SH")
  prim.setDirEstopSwitch("SF")
  prim.resetDirHeatSwitchState()
  assertEq(prim.getDirHeatSwitch(), "SH", "persisted start/stop switch should be SH")
  assertEq(prim.getDirEstopSwitch(), "SF", "persisted estop switch should be SF")

  local events = {}
  local swVals = { sh = -1024, sf = -1024 }
  withMockSwitches(swVals, function()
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

    -- 1. While ARMED (CH5 high), pressing SH or SF must NEVER trigger
    swVals.sh = 1024
    swVals.sf = 1024
    step("staged", true)
    nowTick = nowTick + 100
    step("staged", true)
    assertEq(#events, 0, "armed presses must never trigger start or estop")

    -- Disarming while STILL holding SH/SF must require release first
    nowTick = nowTick + 60
    step("staged", false)
    assertEq(#events, 0, "disarming while still holding switches must not misfire")

    -- Release both, then single momentary press of SH while staged -> immediately fires START
    swVals.sh = -1024
    swVals.sf = -1024
    step("staged", false)
    swVals.sh = 1024
    step("staged", false)
    assertEq(#events, 1, "single momentary press while staged should immediately fire start")
    assertEq(events[1], "start", "event 1 should be start")

    -- Holding SH without release must not double-fire
    nowTick = nowTick + 80
    step("countdown", false)
    assertEq(#events, 1, "must release before cancelling countdown")

    -- Release and press SH again during countdown -> fires CANCEL
    swVals.sh = -1024
    step("countdown", false)
    swVals.sh = 1024
    step("countdown", false)
    assertEq(#events, 2, "momentary press during countdown should immediately cancel")
    assertEq(events[2], "cancel", "event 2 should be cancel")

    -- Release, wait cooldown, press SH while running -> fires STOP
    swVals.sh = -1024
    nowTick = nowTick + 70
    step("running", false)
    swVals.sh = 1024
    step("running", false)
    assertEq(#events, 3, "momentary press while running should immediately stop heat")
    assertEq(events[3], "stop", "event 3 should be stop")

    -- Press SF (Emergency Stop switch) while disarmed -> fires ESTOP
    swVals.sh = -1024
    swVals.sf = 1024
    step("running", false)
    assertEq(#events, 4, "momentary press of SF should immediately fire estop")
    assertEq(events[4], "estop", "event 4 should be estop")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)

test("rd_color Director Settings uses enterable switch picker with wheel scroll and physical switch auto-capture", function()
  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
  prim.resetDirHeatSwitchState()

  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  local swVals = { sh = -1024, sf = -1024, ch5 = -1024 }

  withMockSwitches(swVals, function()
    rd.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "OneEye" })

    -- Inject Page 0x11 (Race Run: phase=1 READY/STAGED)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x11
    d[5] = 0x01 -- flags: isRace=true
    d[6] = 1    -- phase = 1 (READY/STAGED)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rd.run(0, nil)

    -- Scroll down Race Director menu to Settings and open it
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
    local setDrawn = captureDrawText(function()
      rd.run(EVT_TOUCH_TAP, { x = setBtn.x + 20, y = setBtn.y + 10 })
    end)
    assertContains(setDrawn, "Director Settings", "Settings page title should render")
    assertContains(setDrawn, "Start / Stop Heat", "Start / Stop Heat row should render")
    assertContains(setDrawn, "Emergency Stop", "Emergency Stop row should render")

    -- Verify NO < / > chevrons, only enterable DIR_SW_START and DIR_SW_ESTOP selectors
    local hbs = rd.hitboxes()
    local startBtn, estopBtn = nil, nil
    for i = 1, #hbs do
      if hbs[i].target == "DIR_SW_START" then startBtn = hbs[i] end
      if hbs[i].target == "DIR_SW_ESTOP" then estopBtn = hbs[i] end
      assertFalse(hbs[i].target == "DIR_SW_PREV" or hbs[i].target == "DIR_SW_NEXT", "chevron buttons should be removed")
    end
    assertTrue(startBtn ~= nil and estopBtn ~= nil, "Both enterable switch buttons should exist")

    -- 1. Enter Start / Stop Heat selector, scroll wheel once (OFF -> SH), press ENTER to save
    nowTick = nowTick + 20
    rd.run(EVT_TOUCH_TAP, { x = startBtn.x + 10, y = startBtn.y + 10 })
    assertTrue(prim.isDirSwitchEditing(), "tapping Start/Stop selector should enter edit mode")
    nowTick = nowTick + 20
    rd.run(EVT_VIRTUAL_NEXT, nil)
    nowTick = nowTick + 20
    rd.run(EVT_VIRTUAL_ENTER, nil)
    assertFalse(prim.isDirSwitchEditing(), "pressing ENTER should commit and exit edit mode")
    assertEq(prim.getDirHeatSwitch(), "SH", "Start/Stop switch should be saved as SH")

    -- 2. Enter Emergency Stop selector, then flip physical switch SF -> auto-captures SF immediately!
    nowTick = nowTick + 20
    rd.run(EVT_TOUCH_TAP, { x = estopBtn.x + 10, y = estopBtn.y + 10 })
    assertTrue(prim.isDirSwitchEditing(), "tapping Emergency Stop selector should enter edit mode")
    swVals.sf = 1024
    nowTick = nowTick + 10
    rd.run(0, nil)
    assertFalse(prim.isDirSwitchEditing(), "flipping a physical switch should auto-capture and exit edit mode")
    assertEq(prim.getDirEstopSwitch(), "SF", "Emergency Stop switch should auto-capture SF")
    swVals.sf = -1024

    -- 3. Go back to menu, press SH -> sends CMD_RACE_START (0x10), press SF -> sends CMD_RACE_ESTOP (0x12)
    rd.run(EVT_VIRTUAL_EXIT, nil)
    txLog = {}
    prim.resetDirHeatSwitchState()
    swVals.sh = 1024
    nowTick = nowTick + 5
    rd.run(0, nil)
    local sentStart = false
    for i = 1, #txLog do
      local pkt = txLog[i].data
      if pkt and pkt[6] == 0x10 then sentStart = true; break end
    end
    assertTrue(sentStart, "Pressing SH while staged & disarmed should send CMD_RACE_START (0x10)")

    txLog = {}
    swVals.sh = -1024
    swVals.sf = 1024
    nowTick = nowTick + 5
    rd.run(0, nil)
    local sentEstop = false
    for i = 1, #txLog do
      local pkt = txLog[i].data
      if pkt and pkt[6] == 0x12 then sentEstop = true; break end
    end
    assertTrue(sentEstop, "Pressing SF while disarmed should send CMD_RACE_ESTOP (0x12)")
  end)

  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
  prim.resetDirHeatSwitchState()
end)

test("rp_color triggers CMD_RACE_START (0x10) only when canDirect=true and disarmed", function()
  prim.setDirHeatSwitch("SH")
  prim.setDirEstopSwitch("OFF")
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
    for i = 1, #txLog do
      local pkt = txLog[i].data
      assertFalse(pkt and pkt[6] == 0x10, "Non-director pilot must never trigger CMD_RACE_START")
    end

    -- 2. Flying Director (canDirect=true) in Pilot view pressing SH while disarmed MUST send CMD_RACE_START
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
