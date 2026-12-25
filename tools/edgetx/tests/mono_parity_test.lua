-- End-to-end Monochrome (128x64) parity regression tests across boot_mono, rd_mono, rp_mono, and pp_mono.

local function withMonoEnv(swVals, fn)
  local origW, origH, origRGB = LCD_W, LCD_H, lcd.RGB
  local origGetValue = getValue
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  if swVals then
    getValue = function(src)
      local k = string.lower(tostring(src or ""))
      return swVals[k] or -1024
    end
  end
  local ok, err = pcall(fn)
  LCD_W, LCD_H, lcd.RGB = origW, origH, origRGB
  getValue = origGetValue
  if not ok then error(err, 2) end
end

local function makeNoticeFrame(seq, kind, title, msg)
  local d = { 0xEA, 0xCE, 0x53, 0x20, seq, kind, 0, 1 }
  local t = tostring(title or "")
  for i = 1, 12 do d[8 + i] = (i <= #t) and string.byte(t, i) or 0 end
  local m = tostring(msg or "")
  for i = 1, 36 do d[20 + i] = (i <= #m) and string.byte(m, i) or 0 end
  return { cmd = 0x2D, data = d }
end

test("rd_mono scrolls past row 5 to Settings (switch bind + Run-only start) and Pilot View (SWITCH_TO_PILOT)", function()
  local swVals = { sd = -1024, sf = -1024, ch5 = -1024 }
  withMonoEnv(swVals, function()
    prim.setDirHeatSwitch("OFF")
    prim.setDirEstopSwitch("OFF")

    local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_mono.lua"))()
    rd.init({ unified = true, skipSplash = true, mySlot = 1, myName = "OneEye" })

    -- Inject Page 0x11 (Race Run: phase=1 READY/STAGED)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x11
    d[5] = 0x01
    d[6] = 1 -- phase = 1 (STAGED)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rd.run(0)

    -- Scroll down past row 5 until "Settings" and "Pilot View" appear on screen!
    local sawSettings, sawPilotView = false, false
    local settingsFocused = false
    for step = 1, 10 do
      nowTick = nowTick + 10
      local drawn = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT) end)
      for _, s in ipairs(drawn) do
        if s == "Settings" then sawSettings = true end
        if s == "Pilot View" then sawPilotView = true end
      end
      -- Row 9 is Settings (Track, Pilots, Run, Schedule, Review, Standings, Signals, Profile, Settings, Pilot View -> step 8!)
      if step == 8 then settingsFocused = true; break end
    end
    assertTrue(sawSettings, "rd_mono menu must scroll down to reveal Settings")
    assertTrue(settingsFocused, "reached Settings row")

    -- Open Settings (tab == 10), enter Start/Stop row, flip SD -> MID -> DN without exiting edit mode, press ENT to save
    nowTick = nowTick + 10
    local setScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(setScreen, "SETTINGS", "Director Settings header should render on rd_mono")
    assertContains(setScreen, "Start/Stop", "Start/Stop row should render on rd_mono")

    nowTick = nowTick + 10
    rd.run(EVT_VIRTUAL_ENTER) -- begin editing Start/Stop
    local function captureMonoPrims(fn)
      local pts, lns = {}, {}
      local origPt, origLn = lcd.drawPoint, lcd.drawLine
      lcd.drawPoint = function(x, y, fl) pts[#pts + 1] = { x = x, y = y, fl = fl }; return origPt(x, y, fl) end
      lcd.drawLine = function(x1, y1, x2, y2, p, fl) lns[#lns + 1] = { x1 = x1, y1 = y1, x2 = x2, y2 = y2, fl = fl }; return origLn(x1, y1, x2, y2, p, fl) end
      local drawn = captureDrawText(fn)
      lcd.drawPoint, lcd.drawLine = origPt, origLn
      return drawn, pts, lns
    end

    swVals.sd = 0
    nowTick = nowTick + 10
    local midScreen, midPts, midLns = captureMonoPrims(function() rd.run(0) end)
    assertContains(midScreen, "SD", "rd_mono live-previews SD on mid flip without exiting edit mode")
    assertNotContains(midScreen, "SD-", "rd_mono must draw pixel MID bar instead of ASCII -")
    local sawMidBar = false
    for _, ln in ipairs(midLns) do
      if ln.y1 == ln.y2 and (ln.x2 - ln.x1) == 4 and ln.fl == ERASE then sawMidBar = true end
    end
    assertTrue(sawMidBar and #midPts == 0, "rd_mono MID switch position draws knocked-out 5px horizontal bar")

    swVals.sd = -1024
    nowTick = nowTick + 10
    local upScreen, upPts = captureMonoPrims(function() rd.run(0) end)
    assertContains(upScreen, "SD", "rd_mono renders switch base name SD without ASCII ^/v")
    assertNotContains(upScreen, "SD^", "rd_mono must draw pixel UP arrow instead of ASCII ^")
    assertTrue(#upPts >= 4, "rd_mono UP switch position draws symmetric pixel arrowhead")

    swVals.sd = 1024
    nowTick = nowTick + 10
    local dnScreen, dnPts = captureMonoPrims(function() rd.run(0) end)
    assertContains(dnScreen, "SD", "rd_mono live-previews SD on down flip without exiting edit mode")
    assertNotContains(dnScreen, "SDv", "rd_mono must draw pixel DN arrow instead of ASCII v")
    assertEq(#dnPts, #upPts, "UP and DN pixel arrowheads must have identical symmetric point counts")

    nowTick = nowTick + 10
    rd.run(EVT_VIRTUAL_ENTER) -- commit SD DN

    -- Exit Settings back to Landing Menu; verify Start/Stop does NOT fire on Landing Menu
    nowTick = nowTick + 10
    rd.run(EVT_VIRTUAL_EXIT)
    txLog = {}
    swVals.sd = 0
    nowTick = nowTick + 10
    rd.run(0)
    swVals.sd = 1024
    nowTick = nowTick + 10
    rd.run(0)
    for i = 1, #txLog do
      local pkt = txLog[i].data
      assertFalse(pkt and pkt[6] == 0x10, "rd_mono Start/Stop must not fire on Landing Menu")
    end

    -- Scroll one step down to Pilot View (row 9) and verify ENTER returns SWITCH_TO_PILOT!
    nowTick = nowTick + 10
    local pvScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT) end)
    assertContains(pvScreen, "Pilot View", "rd_mono menu must scroll down to reveal Pilot View")
    nowTick = nowTick + 10
    local res = rd.run(EVT_VIRTUAL_ENTER)
    assertEq(res, "SWITCH_TO_PILOT", "activating Pilot View on rd_mono must return SWITCH_TO_PILOT")
  end)
  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
end)

test("rp_mono scrolls 6-row OpenQual menu to Director, shows Review/HeatPos/READY UP, speaks laps, and flight-locks", function()
  local swVals = { ch5 = -1024 }
  withMonoEnv(swVals, function()
    local spoken = {}
    local origPlayNumber = playNumber
    playNumber = function(n) spoken[#spoken + 1] = n end

    local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_mono.lua"))()
    rp.init({ unified = true, canDirect = true, mySlot = 5, myName = "Red5" })

    -- 1. Open Qualifier frame (6 menu items: My Race, Queue, Schedule, Standings, Profile, Director)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x17
    d[5] = 0x05 -- seated=true, isOpenQual=true
    d[6] = 5    -- slot=5
    d[7] = 0x18 -- R8
    d[16] = 0   -- awayHeats=0 (staged!)
    d[17], d[18], d[19], d[20] = string.byte("O"), string.byte("Q"), string.byte("-"), string.byte("1")
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rp.run(0)

    -- Scroll down 5 times from row 1 to row 6 (Director) and press ENTER -> SWITCH_TO_DIR
    local sawDir = false
    for _ = 1, 5 do
      nowTick = nowTick + 10
      local drawn = captureDrawText(function() rp.run(EVT_VIRTUAL_NEXT) end)
      for _, s in ipairs(drawn) do if s == "Director" then sawDir = true end end
    end
    assertTrue(sawDir, "rp_mono 6-row OpenQual menu must scroll to reveal Director")
    nowTick = nowTick + 10
    local switchRes = rp.run(EVT_VIRTUAL_ENTER)
    assertEq(switchRes, "SWITCH_TO_DIR", "activating Director on rp_mono must return SWITCH_TO_DIR")

    -- 2. Re-init for heads-up My Race lifecycle & voice + flight lock
    rp.init({ unified = true, canDirect = false, mySlot = 5, myName = "Red5" })
    d[5] = 0x01 -- seated=true, heads-up (not OpenQual)
    d[17], d[18], d[19], d[20], d[21] = string.byte("W"), string.byte("3"), string.byte("-"), string.byte("H"), string.byte("1")
    d[37] = 3 -- targetLaps = 3
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rp.run(0)
    -- Enter My Race (row 1)
    nowTick = nowTick + 10
    local stagedDrawn = captureDrawText(function() rp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(stagedDrawn, "UP NOW: W3-H1", "staged heat should show UP NOW")
    assertContains(stagedDrawn, "POS", "heads-up heat should show POS middle column")
    assertContains(stagedDrawn, "READY UP", "staged heat softkey should say READY UP")

    -- Pressing ENTER on READY UP sends CMD_PILOT_READY (0x42) with arg0=1, arg1=1 (explicit staged ready)
    txLog = {}
    nowTick = nowTick + 10
    rp.run(EVT_VIRTUAL_ENTER)
    local sawExplicitReady = false
    for _, e in ipairs(txLog) do
      if e.data and e.data[6] == 0x42 and e.data[7] == 1 and e.data[8] == 1 then sawExplicitReady = true end
    end
    assertTrue(sawExplicitReady, "READY UP on rp_mono must send CMD_PILOT_READY with arg1=1")

    -- Lap 1 completed while simFlying (0x80 on d[7]) -> speaks lap time & renders locked In-Flight HUD
    local dFly = {}
    for i = 1, 56 do dFly[i] = d[i] end
    dFly[5] = 0x09        -- seated + heatRunning
    dFly[7] = 0x98        -- R8 + simFlying (0x80)
    dFly[31], dFly[32] = 0xDF, 0x04 -- lastCs = 1247 (12.47s)
    dFly[36] = 1          -- laps = 1
    dFly[49] = 2          -- crossCnt = 2
    dFly[51], dFly[52] = 2, 4 -- P2/4
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dFly }
    nowTick = nowTick + 20
    local flyDrawn = captureDrawText(function() rp.run(0) end)
    assertContains(flyDrawn, "LOCKED - IN FLIGHT", "simFlying should render LOCKED - IN FLIGHT HUD on rp_mono")
    assertContains(flyDrawn, "P2/4", "In-Flight HUD should display live heat position P2/4")
    assertTrue(#spoken >= 2 and spoken[1] == 12 and spoken[2] == 47, "rp_mono should speak lap time 12 47")

    -- Pressing EXIT while armed must stay locked on My Race
    nowTick = nowTick + 10
    local lockedExit = captureDrawText(function() rp.run(EVT_VIRTUAL_EXIT) end)
    assertContains(lockedExit, "LOCKED - IN FLIGHT", "EXIT while armed must not leave My Race")

    -- Disarm and move heat into Review (extFl = 0x02) -> shows IN REVIEW: W3-H1 (P2) and P2/4
    local dRev = {}
    for i = 1, 56 do dRev[i] = dFly[i] end
    dRev[5] = 0x01  -- seated, not running
    dRev[7] = 0x18  -- disarmed
    dRev[50] = 0x0A -- heatInReview (0x02) + seatFinished (0x08)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dRev }
    nowTick = nowTick + 20
    local revDrawn = captureDrawText(function() rp.run(0) end)
    assertContains(revDrawn, "IN REVIEW: W3-H1 (P2)", "finished unconfirmed heat should show IN REVIEW with position")
    assertContains(revDrawn, "P2/4", "POS column should show P2/4")
    assertNotContains(revDrawn, "READY UP", "rp_mono must hide inactive READY UP softkey when heat is not UP NOW")

    -- Unseated pilot (NOT SEATED YET) also hides inactive READY UP and shows full-width LAP VOICE toggle
    local dUnseated = {}
    for i = 1, 56 do dUnseated[i] = dRev[i] end
    dUnseated[5] = 0x00
    dUnseated[50] = 0x00
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dUnseated }
    nowTick = nowTick + 20
    local unseatedDrawn = captureDrawText(function() rp.run(0) end)
    assertContains(unseatedDrawn, "NOT SEATED YET", "unseated pilot header")
    assertNotContains(unseatedDrawn, "READY UP", "unseated pilot must not render dead unfocusable READY UP button")

    playNumber = origPlayNumber
  end)
end)

test("boot_mono wraps 2-line Notification modal, deduplicates seq, and handles remote Unpair (kind=3) back to Step 2", function()
  withMonoEnv(nil, function()
    local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_mono.lua"))()
    boot.init({ skipSplash = true, startStep = 3, mySlot = 5, myName = "Red5" })

    -- Inject Page 0x1C unified event frame so boot_mono is online at Step 3
    local ev = {}
    for i = 1, 56 do ev[i] = 0 end
    ev[1], ev[2], ev[3], ev[4] = 0xEA, 0xCE, 0x53, 0x1C
    ev[5] = 0x94 -- unified (0x80) + hasActiveEvent (0x10) + uidBound (0x04)
    ev[6] = 5
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
    nowTick = nowTick + 20
    boot.run(0)

    -- Send 34-char Priority Message -> must wrap across 2 lines with DISMISS and default Notification title
    rxQueue[#rxQueue + 1] = makeNoticeFrame(21, 2, "", "Check VTX power before next heat!")
    nowTick = nowTick + 20
    local modDrawn = captureDrawText(function() boot.run(0) end)
    assertContains(modDrawn, "Notification", "default modal title should be Notification")
    assertContains(modDrawn, "DISMISS", "modal should render full-width DISMISS button")

    -- Dismiss with ENTER; duplicate seq=21 must NOT reopen modal
    nowTick = nowTick + 10
    boot.run(EVT_VIRTUAL_ENTER)
    rxQueue[#rxQueue + 1] = makeNoticeFrame(21, 2, "", "Check VTX power before next heat!")
    nowTick = nowTick + 10
    local dupDrawn = captureDrawText(function() boot.run(0) end)
    assertNotContains(dupDrawn, "DISMISS", "duplicate Page 0x20 seq must not reopen dismissed modal")

    -- Send remote Unpair (kind=3) -> must land on Step 2 PILOT PROFILE picker (+ ADD PILOT), NOT Step 3!
    rxQueue[#rxQueue + 1] = makeNoticeFrame(22, 3, "Notification", "Radio unpaired")
    nowTick = nowTick + 10
    local unpairToastDrawn = captureDrawText(function() boot.run(0) end)
    assertContains(unpairToastDrawn, "+ ADD PILOT", "remote Unpair on boot_mono must show Step 2 pilot picker immediately")
    nowTick = nowTick + 210
    local unpairDrawn = captureDrawText(function() boot.run(0) end)
    assertContains(unpairDrawn, "PILOT PROFILE", "after toast expires, header must show Step 2 PILOT PROFILE")
  end)
end)

test("rd_mono and pd_mono Track Rules list enters on ENT, scrolls down to RF Sens and back up to Scope, and exits on RTN", function()
  withMonoEnv(nil, function()
    -- 1. Race Director Monochrome (rd_mono)
    local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_mono.lua"))()
    rd.init({ unified = true, skipSplash = true, mySlot = 1, myName = "FAERRY" })
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x11
    d[5], d[6] = 0x01, 1
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20
    rd.run(0)

    -- Row 1 of rd_mono Landing Menu is "Track" -> press ENT to open TRACK GATES
    nowTick = nowTick + 10
    local trkScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(trkScreen, "TRACK GATES", "opening Track lands on TRACK GATES")

    -- With 0 timers detected, buttons are [GATES] (1) and [RULES] (2); step NEXT -> ENT to switch to TRACK RULES
    rd.run(EVT_VIRTUAL_NEXT)
    local rulesBoxScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(rulesBoxScreen, "TRACK RULES", "switched to TRACK RULES subtab")
    assertContains(rulesBoxScreen, "Scope", "top row Scope initially visible")

    -- Press ENT to enter the Track Rules list, then scroll all 5 steps down to RF Sens
    rd.run(EVT_VIRTUAL_ENTER)
    local bottomScreen
    for _ = 1, 5 do
      bottomScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT) end)
    end
    assertContains(bottomScreen, "RF Sens", "scrolling down inside Track Rules reveals RF Sens at bottom")
    assertNotContains(bottomScreen, "Scope", "Scope scrolled off top while at bottom")

    -- Scroll all 5 steps back UP -> must smoothly scroll back to Scope at the top!
    local topScreen
    for _ = 1, 5 do
      topScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_PREV) end)
    end
    assertContains(topScreen, "Scope", "scrolling back up inside Track Rules must return to Scope at top")
    assertContains(topScreen, "Min Lap", "Min Lap visible again after scrolling back up")

    -- First RTN exits the Rules list box (stays on TRACK RULES); second RTN returns to RACE DIRECTOR menu
    local exitListScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT) end)
    assertContains(exitListScreen, "TRACK RULES", "first RTN exits Track Rules list focus without leaving screen")
    local backMenuScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT) end)
    assertContains(backMenuScreen, "RACE DIRECTOR", "second RTN returns to RACE DIRECTOR menu")

    -- 2. Practice Director Monochrome (pd_mono): Row 1 is "Track"
    local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_mono.lua"))()
    pd.init({ unified = true, skipSplash = true, mySlot = 1, myName = "FAERRY" })
    nowTick = nowTick + 20
    pd.run(0)
    pd.run(EVT_VIRTUAL_ENTER) -- opens Track (GATES)
    pd.run(EVT_VIRTUAL_NEXT)  -- focus [RULES]
    pd.run(EVT_VIRTUAL_ENTER) -- switch to RULES
    pd.run(EVT_VIRTUAL_ENTER) -- enter Rules list
    local pdBottom
    for _ = 1, 5 do pdBottom = captureDrawText(function() pd.run(EVT_VIRTUAL_NEXT) end) end
    assertContains(pdBottom, "RF Sens", "pd_mono Track Rules scrolls down to RF Sens")
    local pdTop
    for _ = 1, 5 do pdTop = captureDrawText(function() pd.run(EVT_VIRTUAL_PREV) end) end
    assertContains(pdTop, "Scope", "pd_mono Track Rules scrolls all the way back up to Scope")
  end)
end)
