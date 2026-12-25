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
      local innerPts, borderPts, lns = {}, {}, {}
      local origPt, origLn = lcd.drawPoint, lcd.drawLine
      lcd.drawPoint = function(x, y, fl)
        if y == 12 or y == 22 or x == 84 or x == 125 then
          borderPts[#borderPts + 1] = { x = x, y = y, fl = fl }
        else
          innerPts[#innerPts + 1] = { x = x, y = y, fl = fl }
        end
        return origPt(x, y, fl)
      end
      lcd.drawLine = function(x1, y1, x2, y2, p, fl) lns[#lns + 1] = { x1 = x1, y1 = y1, x2 = x2, y2 = y2, fl = fl }; return origLn(x1, y1, x2, y2, p, fl) end
      local drawn = captureDrawText(fn)
      lcd.drawPoint, lcd.drawLine = origPt, origLn
      return drawn, innerPts, lns, borderPts
    end

    swVals.sd = 0
    nowTick = nowTick + 10
    local midScreen, midPts, midLns, midBdr = captureMonoPrims(function() rd.run(0) end)
    assertContains(midScreen, "SD", "rd_mono live-previews SD on mid flip without exiting edit mode")
    assertNotContains(midScreen, "SD-", "rd_mono must draw pixel MID bar instead of ASCII -")
    local sawMidBar = false
    for _, ln in ipairs(midLns) do
      if ln.y1 == ln.y2 and (ln.x2 - ln.x1) == 4 and ln.fl == ERASE then sawMidBar = true end
    end
    assertTrue(sawMidBar and #midPts == 0, "rd_mono MID switch position draws knocked-out 5px horizontal bar")
    assertTrue(#midBdr >= 16, "rd_mono Director Settings active edit box renders knocked-out dotted 1px border")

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

    -- Scroll down 6 times from row 1 to row 7 (Director, after Settings) and press ENTER -> SWITCH_TO_DIR
    local sawDir = false
    for _ = 1, 6 do
      nowTick = nowTick + 10
      local drawn = captureDrawText(function() rp.run(EVT_VIRTUAL_NEXT) end)
      for _, s in ipairs(drawn) do if s == "Director" then sawDir = true end end
    end
    assertTrue(sawDir, "rp_mono 7-row OpenQual menu must scroll to reveal Director")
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

test("rd_mono and pd_mono Track Rules enter/wheel-adjust/ENT-confirm/RTN-cancel single fields and toggle binary ON/OFF directly", function()
  withMonoEnv(nil, function()
    local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_mono.lua"))()
    rd.init({ unified = true, skipSplash = true, mySlot = 1, myName = "FAERRY" })

    -- Feed Race Run (0x11) + Race Track Rules (0x12 flags 0x10): minLap=4, rfSens=50, maxLap=120, minCross=50 (0.50s), 4-mode Beep=1 (ENT)
    local runPkt = {}
    for i = 1, 56 do runPkt[i] = 0 end
    runPkt[1], runPkt[2], runPkt[3], runPkt[4] = 0xEA, 0xCE, 0x53, 0x11
    runPkt[5], runPkt[6] = 0x01, 1
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }

    local trkPkt = {}
    for i = 1, 56 do trkPkt[i] = 0 end
    trkPkt[1], trkPkt[2], trkPkt[3], trkPkt[4] = 0xEA, 0xCE, 0x53, 0x12
    trkPkt[5] = 0x10 -- Track Rules frame
    trkPkt[6] = 4    -- minLapSec = 4s
    trkPkt[7] = 50   -- rfSensPct = 50%
    trkPkt[8] = 120  -- maxLapSec = 120s
    trkPkt[11] = 50  -- minCrossCs = 50 (0.50s)
    trkPkt[12] = 0x61 -- caps valid (0x40) + hasRfSens (0x20) + 4-mode beep (beepSimple=false) + ENT (1)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = trkPkt }
    nowTick = nowTick + 20
    rd.run(0)

    -- Open Track -> switch to [RULES] -> enter Rules list (focus lands on row 1: Scope)
    rd.run(EVT_VIRTUAL_ENTER)
    rd.run(EVT_VIRTUAL_NEXT)
    rd.run(EVT_VIRTUAL_ENTER)
    local rulesDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(rulesDrawn, "4s", "initial Min Lap 4s")
    assertContains(rulesDrawn, "0.50s", "Min Cross centiseconds rendered as 0.50s")

    -- Step down to Min Lap (row 2)
    rd.run(EVT_VIRTUAL_NEXT)
    txLog = {}
    -- 1) First ENT enters Min Lap edit mode WITHOUT changing value or sending a command!
    local enterDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(enterDrawn, "4s", "first ENT enters Min Lap edit mode without mutating 4s")
    for _, e in ipairs(txLog) do
      assertFalse(e.data and e.data[6] == 0x37, "first ENT must not send CMD_RACE_TRACK_RULE")
    end

    -- 2) Wheel CW increments 4s -> 5s -> 6s locally; RTN cancels back to 4s without leaving trk_rules!
    rd.run(EVT_VIRTUAL_NEXT)
    local preview6 = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT) end)
    assertContains(preview6, "6s", "wheel CW previews 6s inside Min Lap edit box")
    local cancelDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT) end)
    assertContains(cancelDrawn, "4s", "RTN cancels uncommitted Min Lap edit back to 4s")

    -- 3) ENT enters Min Lap again -> wheel CW to 5s -> second ENT confirms & commits CMD_RACE_TRACK_RULE (0x37, arg0=5, arg1=1)!
    rd.run(EVT_VIRTUAL_ENTER)
    rd.run(EVT_VIRTUAL_NEXT)
    txLog = {}
    local commitDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(commitDrawn, "5s", "second ENT commits 5s and exits edit mode")
    local sawMinLapCommit = false
    for _, e in ipairs(txLog) do
      if e.data and e.data[6] == 0x37 and e.data[7] == 5 and e.data[8] == 1 then sawMinLapCommit = true end
    end
    assertTrue(sawMinLapCommit, "second ENT sends CMD_RACE_TRACK_RULE with value=5, field=1")

    -- 4) Step down to 4-state Beep (Max Lap -> Min Cross -> Beep): ENT enters edit mode, wheel selects PK (2), ENT commits!
    rd.run(EVT_VIRTUAL_NEXT) -- Max Lap
    rd.run(EVT_VIRTUAL_NEXT) -- Min Cross
    rd.run(EVT_VIRTUAL_NEXT) -- Beep (ENT)
    txLog = {}
    rd.run(EVT_VIRTUAL_ENTER) -- enters 4-mode Beep edit (does NOT immediately cycle!)
    for _, e in ipairs(txLog) do
      assertFalse(e.data and e.data[6] == 0x37, "4-mode Beep must enter edit mode on ENT rather than cycling")
    end
    local beepPreview = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT) end)
    assertContains(beepPreview, "PK", "wheel CW selects PK in 4-mode Beep")
    rd.run(EVT_VIRTUAL_ENTER)
    local sawBeepCommit = false
    for _, e in ipairs(txLog) do
      if e.data and e.data[6] == 0x37 and e.data[7] == 2 and e.data[8] == 5 then sawBeepCommit = true end
    end
    assertTrue(sawBeepCommit, "second ENT commits 4-mode Beep PK (2)")

    -- 5) Binary ON/OFF Beep exception (beepSimple = true): pressing ENT directly toggles OFF <-> ON without entering edit mode!
    local simplePkt = {}
    for i = 1, 56 do simplePkt[i] = trkPkt[i] end
    simplePkt[12] = 0x70 -- caps valid (0x40) + hasRfSens (0x20) + beepSimple (0x10) + OFF (0)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = simplePkt }
    nowTick = nowTick + 20
    rd.run(0)
    txLog = {}
    local toggledDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(toggledDrawn, "ON", "2-state ON/OFF Beep toggles directly on ENT without entering edit mode")
    local sawDirectToggle = false
    for _, e in ipairs(txLog) do
      if e.data and e.data[6] == 0x37 and e.data[7] == 2 and e.data[8] == 5 then sawDirectToggle = true end
    end
    assertTrue(sawDirectToggle, "2-state Beep sends toggle command immediately on single ENT")

    -- 6) Practice Director Monochrome (pd_mono): verify scoped CMD_PRAC_TRACK_RULE (0x3B) commit on second ENT
    local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_mono.lua"))()
    pd.init({ unified = true, skipSplash = true, mySlot = 1, myName = "FAERRY" })
    local pLaps = {}
    for i = 1, 56 do pLaps[i] = 0 end
    pLaps[1], pLaps[2], pLaps[3], pLaps[4] = 0xEA, 0xCE, 0x53, 0x14
    pLaps[5], pLaps[6], pLaps[7] = 6, 50, 0x20
    pLaps[9], pLaps[11], pLaps[13] = 120, 40, 0x61
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = pLaps }
    nowTick = nowTick + 20
    pd.run(0)
    pd.run(EVT_VIRTUAL_ENTER) -- Track (GATES)
    pd.run(EVT_VIRTUAL_NEXT)  -- [RULES]
    pd.run(EVT_VIRTUAL_ENTER) -- switch to RULES
    pd.run(EVT_VIRTUAL_ENTER) -- enter Rules list (Scope)
    pd.run(EVT_VIRTUAL_NEXT)  -- Min Lap (6s)
    txLog = {}
    pd.run(EVT_VIRTUAL_ENTER) -- enter Min Lap edit
    pd.run(EVT_VIRTUAL_NEXT)  -- 6s -> 7s
    pd.run(EVT_VIRTUAL_ENTER) -- confirm & commit 7s
    local sawPracCommit = false
    for _, e in ipairs(txLog) do
      if e.data and e.data[6] == 0x3B and e.data[7] == 7 and e.data[8] == 1 then sawPracCommit = true end
    end
    assertTrue(sawPracCommit, "pd_mono Track Rules commits scoped CMD_PRAC_TRACK_RULE (0x3B) on second ENT")
  end)
end)

test("pd_mono combines Run+Control, removes All Pilots from Laps, ACKs filter/scratch without timeout, draws strikethrough, and isolates header toast", function()
  local swVals = { ch5 = -1024, sim_unlock = -1024 }
  withMonoEnv(swVals, function()
    local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_mono.lua"))()
    pd.init({ unified = true, skipSplash = true, mySlot = 1, myName = "FAERRY" })

    local function makeLivePkt(ackSeq)
      local d = {}
      for i = 1, 56 do d[i] = 0 end
      d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x13
      d[5] = 0x01 -- running
      d[6] = 0x00 -- live pilots offset 0
      d[9] = ackSeq or 0
      d[11] = 2   -- 2 pilots
      d[12] = 5   -- 5 laps
      -- Pilot 1: FAERRY (slot=1, R1, 3 laps)
      local n1 = "FAERRY"
      for c = 1, #n1 do d[12 + c] = string.byte(n1, c) end
      d[19] = 0x91; d[20] = 1; d[21] = 3; d[22] = 0x12; d[23] = 0x05
      -- Pilot 2: Red5 (slot=5, R3, 2 laps)
      local n2 = "Red5"
      for c = 1, #n2 do d[23 + c] = string.byte(n2, c) end
      d[30] = 0x93; d[31] = 5; d[32] = 2; d[33] = 0x34; d[34] = 0x05
      return d
    end

    local scratched = false
    local function makeLapsPkt(ackSeq)
      local d = {}
      for i = 1, 56 do d[i] = 0 end
      d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x14
      d[5] = 4 -- minLap
      d[6] = 50
      d[7] = 1 -- 1 lap
      d[8] = ackSeq or 0
      d[9] = 0x2A; d[10] = 0x00 -- lapIdLo16 = 42
      local n1 = "FAERRY"
      for c = 1, #n1 do d[10 + c] = string.byte(n1, c) end
      d[17] = 0x11
      d[18] = 3 + (scratched and 0x80 or 0) -- L3 + scratched bit
      d[19] = 0x30; d[20] = 0x05 -- 13.28s
      return d
    end

    onTxPush = function(cmd, pkt)
      if cmd ~= 0x2D then return end
      local seq = pkt[5] or 0
      local op = pkt[6] or 0
      if op == 0x35 then -- CMD_PRAC_LAP_FILTER
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapsPkt(seq) }
      elseif op == 0x27 then -- CMD_PRAC_SCRATCH_LAP
        scratched = not scratched
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapsPkt(seq) }
      elseif op == 0x01 and pkt[7] == 0x14 then
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapsPkt(0) }
      end
    end

    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLivePkt(0) }
    nowTick = nowTick + 20
    local menuDrawn = captureDrawText(function() pd.run(0) end)
    assertNotContains(menuDrawn, "Control", "pd_mono landing menu must combine Control into Run")
    assertContains(menuDrawn, "Run", "pd_mono landing menu has Run")

    -- Open Run (row 3: Track, Pilots, Run) -> must show PAUSE and CLEAR softkeys!
    pd.run(EVT_VIRTUAL_NEXT) -- Pilots
    pd.run(EVT_VIRTUAL_NEXT) -- Run
    local runDrawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(runDrawn, "PAUSE", "combined Run tab shows PAUSE softkey")
    assertContains(runDrawn, "CLEAR", "combined Run tab shows CLEAR softkey")
    assertContains(runDrawn, "12.98", "pd_mono RUN formats lap time without 's' suffix to save space")
    assertNotContains(runDrawn, "12.98s", "pd_mono RUN must omit 's' suffix after lap time")

    -- Test ARMED modal text has no CH5 and sim_unlock overrides lock
    swVals.ch5 = 1024
    pd.run(EVT_VIRTUAL_NEXT) -- focus pilot 2
    pd.run(EVT_VIRTUAL_NEXT) -- focus PAUSE softkey
    local lockedDrawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(lockedDrawn, "CONTROLS LOCKED", "armed radio shows CONTROLS LOCKED modal")
    assertContains(lockedDrawn, "Radio is ARMED.", "armed modal uses concise non-CH5 wording")
    assertNotContains(lockedDrawn, "CH5", "armed modal must not hardcode CH5")
    pd.run(EVT_VIRTUAL_ENTER) -- dismiss modal

    -- Enable simulator screen unlock while ch5 stays armed -> controls work without modal!
    swVals.sim_unlock = 1024
    pd.run(EVT_VIRTUAL_NEXT) -- focus pilot 2
    pd.run(EVT_VIRTUAL_NEXT) -- focus PAUSE softkey
    txLog = {}
    local unlockedDrawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER) end)
    assertNotContains(unlockedDrawn, "CONTROLS LOCKED", "sim_unlock must bypass arm lock while ch5 stays armed")
    -- While toast is active, header must show ONLY toast and NOT mix clock text on top!
    assertContains(unlockedDrawn, "Pause Practice", "toast renders in header")
    assertNotContains(unlockedDrawn, "00:00", "header right clock must not draw over active toast")
    swVals.ch5 = -1024
    swVals.sim_unlock = -1024

    -- Return to menu -> open Laps (row 4: Track, Pilots, Run, Laps)
    pd.run(EVT_VIRTUAL_EXIT)
    pd.run(EVT_VIRTUAL_NEXT) -- Pilots
    pd.run(EVT_VIRTUAL_NEXT) -- Run
    pd.run(EVT_VIRTUAL_NEXT) -- Laps
    local lapsChooser = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER) end)
    assertNotContains(lapsChooser, "All Pilots", "pd_mono Laps chooser must not show All Pilots")
    assertContains(lapsChooser, "FAERRY", "pd_mono Laps chooser lists individual pilots")

    -- Enter FAERRY's laps -> must ACK immediately (no CMD TIMEOUT) and scratch lap with strikethrough line (no SCR text)!
    nowTick = nowTick + 20
    local lapListDrawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER) end)
    assertNotContains(lapListDrawn, "CMD TIMEOUT", "selecting pilot laps must ACK cleanly")
    assertContains(lapListDrawn, "L3", "pilot lap L3 rendered")

    nowTick = nowTick + 20
    pd.run(EVT_VIRTUAL_ENTER) -- sends CMD_PRAC_SCRATCH_LAP (0x27)
    local linesDrawn = 0
    local origLine = lcd.drawLine
    lcd.drawLine = function(x1, y1, x2, y2, p, fl)
      if y1 == y2 and y1 >= 15 and y1 <= 22 then linesDrawn = linesDrawn + 1 end
      return origLine(x1, y1, x2, y2, p, fl)
    end
    nowTick = nowTick + 10
    local scratchDrawn = captureDrawText(function() pd.run(0) end)
    lcd.drawLine = origLine
    assertNotContains(scratchDrawn, "CMD TIMEOUT", "scratching lap must ACK cleanly")
    assertNotContains(scratchDrawn, "L3 SCR", "scratched lap must not render SCR suffix")
    assertTrue(linesDrawn >= 2, "scratched lap must draw horizontal strikethrough lines across lap number and time")

    -- Verify >255 laps decodes exact 16-bit totalLaps from Page 0x14 0xFD summary (e.g. 312L instead of 255L)
    pd.run(EVT_VIRTUAL_EXIT) -- back to Laps chooser
    pd.run(EVT_VIRTUAL_EXIT) -- back to Landing Menu
    local fdPkt = {}
    for i = 1, 56 do fdPkt[i] = 0 end
    fdPkt[1], fdPkt[2], fdPkt[3], fdPkt[4] = 0xEA, 0xCE, 0x53, 0x14
    fdPkt[5] = 0xFD
    fdPkt[9] = 312 % 256
    fdPkt[10] = math.floor(312 / 256)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = fdPkt }
    nowTick = nowTick + 20
    local exactMenu = captureDrawText(function() pd.run(0) end)
    assertContains(exactMenu, "312L", "pd_mono Landing Menu Laps row must show exact 16-bit lap count > 255")
  end)
end)

test("Mono Practice Director & Pilot Laps: Hold ENT to delete scratched lap with top hint and confirm modal", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  -- 1. Monochrome Practice Director (pd_mono.lua)
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_mono.lua"))()
  pd.init({ unified = true, mySlot = 1, myName = "OneEye" })

  -- Deliver live session with 1 pilot (slot 2 = FAERRY)
  local livePkt = { 0xEA, 0xCE, 0x53, 0x13, 0x01, 0, 60, 0, 0, 0x01, 1, 2 }
  local nm = "FAERRY"
  for i = 1, 6 do livePkt[12 + i] = string.byte(nm, i) end
  livePkt[19] = 0x91; livePkt[20] = 2; livePkt[21] = 2; livePkt[22] = 0x34; livePkt[23] = 0x05
  for i = 24, 56 do livePkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = livePkt }
  nowTick = nowTick + 20
  pd.run(0)

  -- Navigate landing menu to Laps (Track=1, Pilots=2, Run=3, Laps=4)
  pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT)
  pd.run(EVT_VIRTUAL_ENTER) -- opens Laps pilot chooser
  nowTick = nowTick + 10
  pd.run(EVT_VIRTUAL_ENTER) -- selects FAERRY (slot 2)

  -- Deliver 2 laps: L2 unscratched (id=42), L1 scratched (id=41)
  local lapPkt = { 0xEA, 0xCE, 0x53, 0x14, 4, 50, 2, 0 }
  lapPkt[9] = 42; lapPkt[10] = 0
  for i = 1, 6 do lapPkt[10 + i] = string.byte(nm, i) end
  lapPkt[17] = 0x11; lapPkt[18] = 2; lapPkt[19] = 0x34; lapPkt[20] = 0x05
  lapPkt[21] = 41; lapPkt[22] = 0
  for i = 1, 6 do lapPkt[22 + i] = string.byte(nm, i) end
  lapPkt[29] = 0x11; lapPkt[30] = 0x81; lapPkt[31] = 0x33; lapPkt[32] = 0x05
  for i = 33, 56 do lapPkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = lapPkt }
  nowTick = nowTick + 20
  local drawn = captureDrawText(function() pd.run(0) end)
  assertNotContains(drawn, "Hold ENT to delete", "unscratched focused lap must not show delete hint")

  -- Hold ENT on unscratched L2 -> must NOT open delete modal
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER_LONG) end)
  assertNotContains(drawn, "DELETE LAP?", "Hold ENT on unscratched lap must not open modal")

  -- Move focus to scratched L1 -> top header shows "Hold ENT to delete"
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_NEXT) end)
  assertContains(drawn, "Hold ENT to delete", "scratched focused lap must show Hold ENT to delete in top bar")

  -- Hold ENT on scratched L1 -> opens DELETE LAP? modal; confirm sends 0x4F with idLo=41
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER_LONG) end)
  assertContains(drawn, "DELETE LAP?", "Hold ENT on scratched lap must open DELETE LAP? modal")
  txLog = {}
  pd.run(EVT_VIRTUAL_NEXT) -- focus DELETE
  pd.run(EVT_VIRTUAL_ENTER)
  local sawDirDel = false
  for _, t in ipairs(txLog) do
    if t.cmd == 0x2D and t.data and t.data[6] == 0x4F and t.data[7] == 41 then sawDirDel = true end
  end
  assertTrue(sawDirDel, "pd_mono DELETE confirm must send CMD_PILOT_DELETE_LAP (0x4F) for idLo=41")

  -- 2. Monochrome Practice Pilot (pp_mono.lua)
  local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_mono.lua"))()
  pp.init({ unified = true, mySlot = 2, myName = "FAERRY" })
  nowTick = nowTick + 20
  pp.run(0)
  -- Landing menu: My Practice=1, Channels=2, Laps=3
  pp.run(EVT_VIRTUAL_NEXT); pp.run(EVT_VIRTUAL_NEXT)
  pp.run(EVT_VIRTUAL_ENTER)

  -- Deliver 0x16 paged laps: L2 unscratched (id=52), L1 scratched (id=51)
  local hPkt = { 0xEA, 0xCE, 0x53, 0x16, 0x82, 0, 2, 0 }
  hPkt[9] = 52; hPkt[10] = 0; hPkt[11] = 2; hPkt[12] = 0x00; hPkt[13] = 0x34; hPkt[14] = 0x05
  hPkt[15] = 51; hPkt[16] = 0; hPkt[17] = 1; hPkt[18] = 0x01; hPkt[19] = 0x33; hPkt[20] = 0x05
  for i = 21, 56 do hPkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = hPkt }
  nowTick = nowTick + 20
  drawn = captureDrawText(function() pp.run(0) end)
  assertNotContains(drawn, "Hold ENT to delete", "pp_mono unscratched lap must not show delete hint")
  assertNotContains(drawn, "SCR", "pp_mono scratched lap should use strikethrough instead of SCR text")

  -- Move focus to scratched L1 -> top header shows "Hold ENT to delete"
  drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_NEXT) end)
  assertContains(drawn, "Hold ENT to delete", "pp_mono scratched lap must show Hold ENT to delete at top")

  -- Hold ENT -> opens DELETE LAP? modal; confirm sends 0x4F with idLo=51
  drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER_LONG) end)
  assertContains(drawn, "DELETE LAP?", "pp_mono Hold ENT on scratched lap must open DELETE LAP? modal")
  txLog = {}
  pp.run(EVT_VIRTUAL_NEXT) -- focus DELETE
  pp.run(EVT_VIRTUAL_ENTER)
  local sawPilDel = false
  for _, t in ipairs(txLog) do
    if t.cmd == 0x2D and t.data and t.data[6] == 0x4F and t.data[7] == 51 then sawPilDel = true end
  end
  assertTrue(sawPilDel, "pp_mono DELETE confirm must send CMD_PILOT_DELETE_LAP (0x4F) for idLo=51")
end)

test("Mono menus, scrolling lists, and popup modals clamp at first and last items without wrap-around", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_mono.lua"))()
  rd.init({ unified = true, mySlot = 1, myName = "OneEye" })
  local runPkt = {}
  for i = 1, 56 do runPkt[i] = 0 end
  runPkt[1], runPkt[2], runPkt[3], runPkt[4] = 0xEA, 0xCE, 0x53, 0x11
  runPkt[5], runPkt[6] = 0x01, 1
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
  nowTick = nowTick + 20
  rd.run(0)

  -- At top of Landing Menu (row 1 = Track), rolling PREV must stay on Track (never wrap to bottom)
  rd.run(EVT_VIRTUAL_PREV)
  rd.run(EVT_VIRTUAL_PREV)
  local topEnter = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
  assertContains(topEnter, "TRACK GATES", "PREV at top of mono menu must clamp at first item (Track)")
  rd.run(EVT_VIRTUAL_EXIT)

  -- Scroll all the way past the bottom of Landing Menu (20 NEXT rolls -> must clamp at last item Pilot View)
  for _ = 1, 20 do rd.run(EVT_VIRTUAL_NEXT) end
  local ret = rd.run(EVT_VIRTUAL_ENTER)
  assertEq(ret, "SWITCH_TO_PILOT", "NEXT at bottom of mono menu must clamp at last item (Pilot View), not wrap")
end)

test("boot_mono supports Fast Re-Entry Resume screen and first-time ELRS UID sync screen", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  -- 1. Fast Re-Entry Resume screen
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_mono.lua"))()
  boot.init({ savedTarget = "rd" })
  local drawn = captureDrawText(function() boot.run(0) end)
  assertContains(drawn, "RESUMING", "boot_mono with savedTarget must show RESUMING screen")
  assertContains(drawn, "Wi-Fi", "boot_mono resume screen must show Wi-Fi check")

  -- Deliver backpack Wi-Fi connected (PAGE_BP_LINK 0x10, wifiState=1, bpFlags=0x81)
  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 20, 0x81, 0, 0, 0 }
  local ssid = "TrackWiFi"
  for i = 1, #ssid do bp[14 + i] = string.byte(ssid, i) end
  for i = #bp + 1, 56 do bp[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  nowTick = nowTick + 25
  boot.run(0)

  -- Deliver unified events frame (0x1C): director=1, uidBound=1, hasActiveEvent=1, slot=1, total=1
  local ev = {}
  for i = 1, 56 do ev[i] = 0 end
  ev[1], ev[2], ev[3], ev[4] = 0xEA, 0xCE, 0x53, 0x1C
  ev[5] = 0x80 + 0x01 + 0x04 + 0x10
  ev[6] = 1; ev[10] = 1
  local myNm = "OneEye"
  for i = 1, #myNm do ev[10 + i] = string.byte(myNm, i) end
  ev[19] = 1; ev[20] = 0x02; ev[21] = 4; ev[23] = 8
  local rNm = "Club Race"
  for i = 1, #rNm do ev[23 + i] = string.byte(rNm, i) end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
  nowTick = nowTick + 25
  drawn = captureDrawText(function() boot.run(0) end)
  assertContains(drawn, "RESUME", "boot_mono resume screen must show RESUME once all 4 checks pass")
  local res = boot.run(EVT_VIRTUAL_ENTER)
  assertTrue(type(res) == "table" and res.launch == "rd", "pressing ENTER on RESUME must launch saved target rd")

  -- 2. First-time ELRS UID sync screen (bpFlags bit7 = 0, uidBound = false)
  local boot2 = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_mono.lua"))()
  boot2.init({ skipSplash = true, startStep = 2 })
  local bpUnsync = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 20, 0x01, 0, 0, 0 }
  for i = #bpUnsync + 1, 56 do bpUnsync[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpUnsync }
  nowTick = nowTick + 25
  drawn = captureDrawText(function() boot2.run(0) end)
  assertContains(drawn, "SYNC ELRS UID", "boot_mono must show SYNC ELRS UID screen when backpack reports unsynced UID")
  assertContains(drawn, "SYNC RADIO", "boot_mono ELRS UID screen must offer SYNC RADIO")
  assertContains(drawn, "PHRASE", "boot_mono ELRS UID screen must offer PHRASE")
end)

test("Pilot Settings page hosts Lap Audio (removed from Profile) on Color and Mono", function()
  -- 1. Color Race Pilot: Profile has no Lap Audio; Settings has Lap Audio
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 5, myName = "Red5" })
  nowTick = nowTick + 20
  rp.run(0, nil)
  -- Menu (heads-up): My Race(1), Schedule(2), Standings(3), Profile(4), Settings(5)
  rp.run(EVT_VIRTUAL_NEXT, nil); rp.run(EVT_VIRTUAL_NEXT, nil); rp.run(EVT_VIRTUAL_NEXT, nil)
  local profDrawn = captureDrawText(function() rp.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(profDrawn, "Pilot Profile", "Profile page opens")
  assertNotContains(profDrawn, "Lap Audio", "Lap Audio must not appear inside Pilot Profile")
  rp.run(EVT_VIRTUAL_EXIT, nil)
  rp.run(EVT_VIRTUAL_NEXT, nil) -- focus Settings
  local setDrawn = captureDrawText(function() rp.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(setDrawn, "Settings", "Pilot Settings page opens")
  assertContains(setDrawn, "Lap Audio", "Pilot Settings page contains Lap Audio")

  -- 2. Mono Race Pilot: Settings page opens and edits Lap Audio via ENTER -> wheel -> ENTER
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local rpm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_mono.lua"))()
  rpm.init({ unified = true, canDirect = false, mySlot = 5, myName = "Red5" })
  nowTick = nowTick + 20
  rpm.run(0)
  for _ = 1, 4 do rpm.run(EVT_VIRTUAL_NEXT) end -- Settings is row 5
  local mSet = captureDrawText(function() rpm.run(EVT_VIRTUAL_ENTER) end)
  assertContains(mSet, "SETTINGS", "rp_mono Settings page opens")
  assertContains(mSet, "Lap Audio", "rp_mono Settings shows Lap Audio")
end)

test("Mono Queue button says QUEUE UP, modals isolate background focus, and Practice Sign Out sends checkout 0x41", function()
  -- 1. Color Practice Pilot SIGN OUT sends CMD_PILOT_UNBIND (0x41, arg0=2, arg1=2)
  local ppc = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(prim, netUi)
  ppc.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 2, myName = "FAERRY" })
  nowTick = nowTick + 20
  ppc.run(0, nil)
  -- Menu (focusIdx starts at 1 = My Practice): Channels(2), Laps(3), Profile(4)
  for _ = 1, 3 do ppc.run(EVT_VIRTUAL_NEXT, nil) end
  ppc.run(EVT_VIRTUAL_ENTER, nil) -- opens Profile (drawProfile auto-focuses SIGN OUT!)
  txLog = {}
  local cRet = ppc.run(EVT_VIRTUAL_ENTER, nil)
  assertEq(cRet, "BACK_TO_PROFILE", "pp_color SIGN OUT must return BACK_TO_PROFILE in unified mode")
  local sawColorOut = false
  for _, t in ipairs(txLog) do
    if t.cmd == 0x2D and t.data and t.data[6] == 0x41 and t.data[7] == 2 and t.data[8] == 2 then
      sawColorOut = true
    end
  end
  assertTrue(sawColorOut, "pp_color SIGN OUT must send CMD_PILOT_UNBIND (0x41, arg0=2, arg1=2)")

  -- 2. Mono Race Pilot Open Qualifier Queue button says "QUEUE UP"
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local rpm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_mono.lua"))()
  rpm.init({ unified = true, canDirect = false, mySlot = 2, myName = "FAERRY" })
  -- Inject 0x17 main frame with Open Qualifier bit (0x04) so Landing Menu shows Queue at row 2,
  -- then enter Queue and deliver 0x18 Open Qualifier Queue frame (bit 0x01 = isOQ).
  local mainPkt = {}
  for i = 1, 56 do mainPkt[i] = 0 end
  mainPkt[1], mainPkt[2], mainPkt[3], mainPkt[4] = 0xEA, 0xCE, 0x53, 0x17
  mainPkt[5], mainPkt[6] = 0x04, 2
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = mainPkt }
  nowTick = nowTick + 20
  rpm.run(0)
  rpm.run(EVT_VIRTUAL_NEXT) -- Queue is row 2 in OQ mode
  rpm.run(EVT_VIRTUAL_ENTER)
  local qPkt = {}
  for i = 1, 56 do qPkt[i] = 0 end
  qPkt[1], qPkt[2], qPkt[3], qPkt[4] = 0xEA, 0xCE, 0x53, 0x18
  qPkt[5], qPkt[6] = 0x81, 2
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = qPkt }
  nowTick = nowTick + 20
  local qDrawn = captureDrawText(function() rpm.run(0) end)
  assertContains(qDrawn, "QUEUE UP", "rp_mono Open Qualifier Queue button must read QUEUE UP")
  assertNotContains(qDrawn, "QUICK JOIN NEXT HEAT", "rp_mono Queue button must not say QUICK JOIN NEXT HEAT")

  -- 3. Mono Practice Pilot modal focus isolation (DELETE LAP? and UNPAIR RADIO?) + SIGN OUT command
  local ppm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_mono.lua"))()
  ppm.init({ unified = true, mySlot = 2, myName = "FAERRY" })
  nowTick = nowTick + 20
  ppm.run(0)
  -- Navigate to Laps (row 3)
  ppm.run(EVT_VIRTUAL_NEXT); ppm.run(EVT_VIRTUAL_NEXT)
  ppm.run(EVT_VIRTUAL_ENTER)
  local hPkt = { 0xEA, 0xCE, 0x53, 0x16, 0x82, 0, 2, 0 }
  hPkt[9] = 52; hPkt[10] = 0; hPkt[11] = 2; hPkt[12] = 0x00; hPkt[13] = 0x34; hPkt[14] = 0x05
  hPkt[15] = 51; hPkt[16] = 0; hPkt[17] = 1; hPkt[18] = 0x01; hPkt[19] = 0x67; hPkt[20] = 0x05
  for i = 21, 56 do hPkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = hPkt }
  nowTick = nowTick + 20
  ppm.run(0)
  ppm.run(EVT_VIRTUAL_NEXT) -- focus scratched L1 (13.83)
  local delDrawn = captureDrawText(function() ppm.run(EVT_VIRTUAL_ENTER_LONG) end)
  assertContains(delDrawn, "Delete L1 (13.83)?", "DELETE LAP? modal formats lap time cleanly without trailing 's' overflow")

  -- Track filled rectangles while rolling jog wheel inside modal: background lap rows (y=12..52, h=9) must NEVER highlight!
  local origFill = lcd.drawFilledRectangle
  local bgRowHighlights = 0
  lcd.drawFilledRectangle = function(x, y, w, h, fl)
    if x == 0 and h == 9 and y >= 12 then bgRowHighlights = bgRowHighlights + 1 end
    return origFill(x, y, w, h, fl)
  end
  ppm.run(EVT_VIRTUAL_NEXT)
  ppm.run(EVT_VIRTUAL_NEXT)
  ppm.run(EVT_VIRTUAL_PREV)
  lcd.drawFilledRectangle = origFill
  assertEq(bgRowHighlights, 0, "background lap rows behind DELETE LAP? modal must not highlight when turning jog wheel")

  -- Dismiss DELETE LAP?, navigate to Profile (row 4), test UNPAIR modal background isolation & SIGN OUT 0x41
  ppm.run(EVT_VIRTUAL_EXIT) -- closes modal
  ppm.run(EVT_VIRTUAL_EXIT) -- back to Landing Menu
  ppm.run(EVT_VIRTUAL_NEXT); ppm.run(EVT_VIRTUAL_NEXT); ppm.run(EVT_VIRTUAL_NEXT) -- Profile (row 4)
  ppm.run(EVT_VIRTUAL_ENTER)
  ppm.run(EVT_VIRTUAL_NEXT) -- focus UNPAIR
  ppm.run(EVT_VIRTUAL_ENTER) -- open UNPAIR RADIO? modal

  local bgSoftkeyFills = 0
  lcd.drawFilledRectangle = function(x, y, w, h, fl)
    if y == 53 and h == 11 then bgSoftkeyFills = bgSoftkeyFills + 1 end
    return origFill(x, y, w, h, fl)
  end
  ppm.run(EVT_VIRTUAL_NEXT)
  ppm.run(EVT_VIRTUAL_PREV)
  lcd.drawFilledRectangle = origFill
  assertEq(bgSoftkeyFills, 0, "background SIGN OUT / UNPAIR softkeys must not highlight behind UNPAIR RADIO? modal")

  ppm.run(EVT_VIRTUAL_EXIT) -- close UNPAIR RADIO? modal (focusIdx resets to 1 = SIGN OUT)
  txLog = {}
  local mRet = ppm.run(EVT_VIRTUAL_ENTER)
  assertEq(mRet, "BACK_TO_PROFILE", "pp_mono SIGN OUT must return BACK_TO_PROFILE in unified mode")
  local sawMonoOut = false
  for _, t in ipairs(txLog) do
    if t.cmd == 0x2D and t.data and t.data[6] == 0x41 and t.data[7] == 2 and t.data[8] == 2 then
      sawMonoOut = true
    end
  end
  assertTrue(sawMonoOut, "pp_mono SIGN OUT must send CMD_PILOT_UNBIND (0x41, arg0=2, arg1=2)")
end)
