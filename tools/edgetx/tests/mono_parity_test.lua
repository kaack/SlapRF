-- End-to-end Monochrome (128x64) parity regression tests across the flat 1-page-at-a-time SlapRF.lua router.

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

local function settle(app, n)
  local drawn = {}
  for _ = 1, (n or 5) do
    nowTick = nowTick + 5
    drawn = captureDrawText(function() app.run(0) end)
  end
  return drawn
end

local function bootMono(page, opts)
  local app = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua", "btx"))()
  local o = {}
  if opts then for k, v in pairs(opts) do o[k] = v end end
  if page then o.page = page end
  app.init(o)
  settle(app, 5)
  return app
end

local function makeNoticeFrame(seq, kind, title, msg)
  local d = { 0xEA, 0xCE, 0x53, 0x20, seq, kind, 0, 1 }
  local t = tostring(title or "")
  for i = 1, 12 do d[8 + i] = (i <= #t) and string.byte(t, i) or 0 end
  local m = tostring(msg or "")
  for i = 1, 36 do d[20 + i] = (i <= #m) and string.byte(m, i) or 0 end
  return { cmd = 0x2D, data = d }
end

test("mrd_menu scrolls past row 5 to Settings (switch bind + Run-only start) and Pilot View (SWITCH_TO_PILOT)", function()
  local swVals = { sd = -1024, sf = -1024, ch5 = -1024 }
  withMonoEnv(swVals, function()
    prim.setDirHeatSwitch("OFF")
    prim.setDirEstopSwitch("OFF")

    local app = bootMono("mrd_menu", { mySlot = 1, myName = "OneEye", canDirect = true })

    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x11
    d[5] = 0x01; d[6] = 1
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20; app.run(0)

    local sawSettings = false
    for step = 1, 9 do
      nowTick = nowTick + 10
      local drawn = captureDrawText(function() app.run(EVT_VIRTUAL_NEXT) end)
      for _, s in ipairs(drawn) do if s == "Settings" then sawSettings = true end end
    end
    assertTrue(sawSettings, "mrd_menu must scroll down to reveal Settings")

    -- Open Settings (mrd_cfg tab 10)
    app.run(EVT_VIRTUAL_ENTER)
    local setScreen = settle(app, 5)
    assertContains(setScreen, "SETTINGS", "Director Settings header should render")
    assertContains(setScreen, "Start/Stop", "Start/Stop row should render")

    nowTick = nowTick + 10
    app.run(EVT_VIRTUAL_ENTER) -- begin editing Start/Stop
    local function captureMonoPrims(fn)
      local innerPts, borderPts, lns = {}, {}, {}
      local origPt, origLn = lcd.drawPoint, lcd.drawLine
      lcd.drawPoint = function(x, y, fl)
        if y == 12 or y == 21 or x == 84 or x == 125 then borderPts[#borderPts + 1] = { x = x, y = y, fl = fl }
        else innerPts[#innerPts + 1] = { x = x, y = y, fl = fl } end
        return origPt(x, y, fl)
      end
      lcd.drawLine = function(x1, y1, x2, y2, p, fl) lns[#lns + 1] = { x1 = x1, y1 = y1, x2 = x2, y2 = y2, fl = fl }; return origLn(x1, y1, x2, y2, p, fl) end
      local drawn = captureDrawText(fn)
      lcd.drawPoint, lcd.drawLine = origPt, origLn
      return drawn, innerPts, lns, borderPts
    end

    swVals.sd = 0; nowTick = nowTick + 10
    local midScreen, midPts, midLns, midBdr = captureMonoPrims(function() app.run(0) end)
    assertContains(midScreen, "SD", "mrd_cfg live-previews SD on mid flip without exiting edit mode")
    assertNotContains(midScreen, "SD-", "mrd_cfg must draw pixel MID bar instead of ASCII -")
    local sawMidBar = false
    for _, ln in ipairs(midLns) do if ln.y1 == ln.y2 and (ln.x2 - ln.x1) == 4 and ln.fl == ERASE then sawMidBar = true end end
    assertTrue(sawMidBar and #midPts == 0, "MID switch position draws knocked-out 5px horizontal bar")
    assertTrue(#midBdr >= 16, "Director Settings active edit box renders knocked-out dotted 1px border")

    swVals.sd = -1024; nowTick = nowTick + 10
    local upScreen, upPts = captureMonoPrims(function() app.run(0) end)
    assertContains(upScreen, "SD", "renders switch base name SD without ASCII ^/v")
    assertNotContains(upScreen, "SD^", "must draw pixel UP arrow instead of ASCII ^")
    assertTrue(#upPts >= 4, "UP switch position draws symmetric pixel arrowhead")

    swVals.sd = 1024; nowTick = nowTick + 10
    local dnScreen, dnPts = captureMonoPrims(function() app.run(0) end)
    assertContains(dnScreen, "SD", "live-previews SD on down flip without exiting edit mode")
    assertEq(#dnPts, #upPts, "UP and DN pixel arrowheads must have identical symmetric point counts")

    nowTick = nowTick + 10; app.run(EVT_VIRTUAL_ENTER) -- commit SD DN

    -- Exit Settings back to Landing Menu; verify Start/Stop does NOT fire on Landing Menu
    app.run(EVT_VIRTUAL_EXIT); settle(app, 5)
    txLog = {}
    swVals.sd = 0; nowTick = nowTick + 10; app.run(0)
    swVals.sd = 1024; nowTick = nowTick + 10; app.run(0)
    for i = 1, #txLog do
      local pkt = txLog[i].data
      assertFalse(pkt and pkt[6] == 0x10, "Start/Stop must not fire on Landing Menu")
    end

    -- Scroll up to Row 1 ("Current View" [DIR]) -> ENT -> NEXT ([PILOT]) -> ENT -> switches to Race Pilot (mr_run)
    for _ = 1, 10 do nowTick = nowTick + 5; app.run(EVT_VIRTUAL_PREV) end
    app.run(EVT_VIRTUAL_ENTER)
    app.run(EVT_VIRTUAL_NEXT)
    app.run(EVT_VIRTUAL_ENTER)
    local rpScreen = settle(app, 5)
    assertContains(rpScreen, "RACE PILOT", "switching Current View DIR->PILOT must switch cleanly to Race Pilot")
  end)
  prim.setDirHeatSwitch("OFF")
  prim.setDirEstopSwitch("OFF")
end)

test("mr_run scrolls OpenQual menu to Director, shows Review/HeatPos/READY UP, speaks laps, and flight-locks", function()
  local swVals = { ch5 = -1024 }
  withMonoEnv(swVals, function()
    local spoken = {}
    local origPlayNumber = playNumber
    playNumber = function(n) spoken[#spoken + 1] = n end

    local app = bootMono("mr_run", { canDirect = true, mySlot = 5, myName = "Red5" })

    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x17
    d[5] = 0x05; d[6] = 5; d[7] = 0x18; d[16] = 0
    d[17], d[18], d[19], d[20] = string.byte("O"), string.byte("Q"), string.byte("-"), string.byte("1")
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20; app.run(0)

    local initMenu = captureDrawText(function() app.run(0) end)
    assertContains(initMenu, "Current View", "mr_run OpenQual menu shows Row 1 Current View when canDirect=true")
    assertContains(initMenu, "PILOT", "mr_run Current View box displays PILOT")
    app.run(EVT_VIRTUAL_ENTER) -- enter Current View edit mode
    local previewDir = captureDrawText(function() app.run(EVT_VIRTUAL_NEXT) end)
    assertContains(previewDir, "DIR", "turning wheel inside Current View previews DIR")
    app.run(EVT_VIRTUAL_ENTER) -- confirm switch to Director!
    local rdScreen = settle(app, 5)
    assertContains(rdScreen, "RACE DIRECTOR", "switching Current View PILOT->DIR on mr_run must switch to Race Director")

    -- Re-init for heads-up My Race lifecycle & voice + flight lock
    local rp = bootMono("mr_run", { canDirect = false, mySlot = 5, myName = "Red5" })
    d[5] = 0x01
    d[17], d[18], d[19], d[20], d[21] = string.byte("W"), string.byte("3"), string.byte("-"), string.byte("H"), string.byte("1")
    d[37] = 3
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 20; rp.run(0)
    nowTick = nowTick + 10
    local stagedDrawn = captureDrawText(function() rp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(stagedDrawn, "UP NOW: W3-H1", "staged heat should show UP NOW")
    assertContains(stagedDrawn, "POS", "heads-up heat should show POS middle column")
    assertContains(stagedDrawn, "READY UP", "staged heat softkey should say READY UP")

    txLog = {}
    nowTick = nowTick + 10; rp.run(EVT_VIRTUAL_ENTER)
    local sawExplicitReady = false
    for _, e in ipairs(txLog) do
      if e.data and e.data[6] == 0x42 and e.data[7] == 1 and e.data[8] == 1 then sawExplicitReady = true end
    end
    assertTrue(sawExplicitReady, "READY UP on mr_run must send CMD_PILOT_READY with arg1=1")

    local dFly = {}
    for i = 1, 56 do dFly[i] = d[i] end
    dFly[5] = 0x09; dFly[7] = 0x98; dFly[31], dFly[32] = 0xDF, 0x04; dFly[36] = 1; dFly[49] = 2; dFly[51], dFly[52] = 2, 4
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dFly }
    nowTick = nowTick + 20
    local flyDrawn = captureDrawText(function() rp.run(0) end)
    assertContains(flyDrawn, "LOCKED - IN FLIGHT", "simFlying should render LOCKED - IN FLIGHT HUD")
    assertContains(flyDrawn, "P2/4", "In-Flight HUD should display live heat position P2/4")
    assertTrue(#spoken >= 2 and spoken[1] == 12 and spoken[2] == 47, "mr_run should speak lap time 12 47")

    nowTick = nowTick + 10
    local lockedExit = captureDrawText(function() rp.run(EVT_VIRTUAL_EXIT) end)
    assertContains(lockedExit, "LOCKED - IN FLIGHT", "EXIT while armed must not leave My Race")
    assertContains(lockedExit, "CONTROLS LOCKED", "pressing key while armed opens CONTROLS LOCKED popup")
    assertContains(lockedExit, "UNLOCK", "CONTROLS LOCKED popup offers UNLOCK option")

    local dRev = {}
    for i = 1, 56 do dRev[i] = dFly[i] end
    dRev[5] = 0x01; dRev[7] = 0x18; dRev[50] = 0x0A
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dRev }
    nowTick = nowTick + 20
    local revDrawn = captureDrawText(function() rp.run(0) end)
    assertContains(revDrawn, "IN REVIEW: W3-H1 (P2)", "finished unconfirmed heat should show IN REVIEW with position")
    assertContains(revDrawn, "P2/4", "POS column should show P2/4")
    assertNotContains(revDrawn, "READY UP", "mr_run must hide inactive READY UP softkey when heat is not UP NOW")

    local dUnseated = {}
    for i = 1, 56 do dUnseated[i] = dRev[i] end
    dUnseated[5] = 0x00; dUnseated[50] = 0x00
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dUnseated }
    nowTick = nowTick + 20
    local unseatedDrawn = captureDrawText(function() rp.run(0) end)
    assertContains(unseatedDrawn, "NOT SEATED YET", "unseated pilot header")
    assertNotContains(unseatedDrawn, "READY UP", "unseated pilot must not render dead unfocusable READY UP button")

    playNumber = origPlayNumber
  end)
end)

test("mb_boot wraps 2-line Notification modal, deduplicates seq, and handles remote Unpair (kind=3) back to Step 2", function()
  withMonoEnv(nil, function()
    local boot = bootMono("mb_boot", { skipSplash = true, step = 3, mySlot = 5, myName = "Red5" })

    local ev = {}
    for i = 1, 56 do ev[i] = 0 end
    ev[1], ev[2], ev[3], ev[4] = 0xEA, 0xCE, 0x53, 0x1C
    ev[5] = 0x94; ev[6] = 5
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
    nowTick = nowTick + 20; boot.run(0)

    rxQueue[#rxQueue + 1] = makeNoticeFrame(21, 2, "", "Check VTX power before next heat!")
    nowTick = nowTick + 20
    local modDrawn = captureDrawText(function() boot.run(0) end)
    assertContains(modDrawn, "Notification", "default modal title should be Notification")
    assertContains(modDrawn, "DISMISS", "modal should render full-width DISMISS button")

    nowTick = nowTick + 10; boot.run(EVT_VIRTUAL_ENTER)
    rxQueue[#rxQueue + 1] = makeNoticeFrame(21, 2, "", "Check VTX power before next heat!")
    nowTick = nowTick + 10
    local dupDrawn = captureDrawText(function() boot.run(0) end)
    assertNotContains(dupDrawn, "DISMISS", "duplicate Page 0x20 seq must not reopen dismissed modal")

    rxQueue[#rxQueue + 1] = makeNoticeFrame(22, 3, "Notification", "Radio unpaired")
    nowTick = nowTick + 10; boot.run(0)
    local claimDrawn = settle(boot, 5)
    assertContains(claimDrawn, "+ ADD PILOT", "remote Unpair on mb_boot must transition to mb_claim pilot picker")
  end)
end)

test("mrd_trk and mpd_trk Track Rules list enters on ENT, scrolls down to RF Sens and back up to Scope, and exits on RTN", function()
  withMonoEnv(nil, function()
    local rd = bootMono("mrd_menu", { mySlot = 1, myName = "FAERRY", canDirect = true })
    rd.run(EVT_VIRTUAL_NEXT) -- Row 1 Current View -> Row 2 Track
    rd.run(EVT_VIRTUAL_ENTER)
    local trkScreen = settle(rd, 5)
    assertContains(trkScreen, "TRACK GATES", "opening Track lands on TRACK GATES")

    rd.run(EVT_VIRTUAL_NEXT)
    local rulesBoxScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(rulesBoxScreen, "TRACK RULES", "switched to TRACK RULES subtab")
    assertContains(rulesBoxScreen, "Scope", "top row Scope initially visible")

    rd.run(EVT_VIRTUAL_ENTER)
    local bottomScreen
    for _ = 1, 5 do bottomScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT) end) end
    assertContains(bottomScreen, "RF Sens", "scrolling down inside Track Rules reveals RF Sens at bottom")
    assertNotContains(bottomScreen, "Scope", "Scope scrolled off top while at bottom")

    local topScreen
    for _ = 1, 5 do topScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_PREV) end) end
    assertContains(topScreen, "Scope", "scrolling back up inside Track Rules must return to Scope at top")
    assertContains(topScreen, "Min Lap", "Min Lap visible again after scrolling back up")

    local exitListScreen = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT) end)
    assertContains(exitListScreen, "TRACK RULES", "first RTN exits Track Rules list focus without leaving screen")
    rd.run(EVT_VIRTUAL_EXIT)
    local backMenuScreen = settle(rd, 5)
    assertContains(backMenuScreen, "RACE DIRECTOR", "second RTN returns to RACE DIRECTOR menu")

    -- Practice Director Track Rules (mpd_trk)
    local pd = bootMono("mpd_run", { mySlot = 1, myName = "FAERRY", canDirect = true })
    pd.run(EVT_VIRTUAL_NEXT) -- Row 1 Current View -> Row 2 Track
    pd.run(EVT_VIRTUAL_ENTER); settle(pd, 5)
    pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_ENTER); pd.run(EVT_VIRTUAL_ENTER)
    local pdBottom
    for _ = 1, 5 do pdBottom = captureDrawText(function() pd.run(EVT_VIRTUAL_NEXT) end) end
    assertContains(pdBottom, "RF Sens", "mpd_trk Track Rules scrolls down to RF Sens")
    local pdTop
    for _ = 1, 5 do pdTop = captureDrawText(function() pd.run(EVT_VIRTUAL_PREV) end) end
    assertContains(pdTop, "Scope", "mpd_trk Track Rules scrolls all the way back up to Scope")
  end)
end)

test("mrd_trk and mpd_trk Track Rules enter/wheel-adjust/ENT-confirm/RTN-cancel single fields and toggle binary ON/OFF directly", function()
  withMonoEnv(nil, function()
    local rd = bootMono("mrd_trk", { mySlot = 1, myName = "FAERRY", canDirect = true })

    local trkPkt = {}
    for i = 1, 56 do trkPkt[i] = 0 end
    trkPkt[1], trkPkt[2], trkPkt[3], trkPkt[4] = 0xEA, 0xCE, 0x53, 0x12
    trkPkt[5] = 0x10; trkPkt[6] = 4; trkPkt[7] = 50; trkPkt[8] = 120; trkPkt[11] = 50; trkPkt[12] = 0x61
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = trkPkt }
    nowTick = nowTick + 20; rd.run(0)

    rd.run(EVT_VIRTUAL_NEXT); rd.run(EVT_VIRTUAL_ENTER)
    local rulesDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(rulesDrawn, "4s", "initial Min Lap 4s")
    assertContains(rulesDrawn, "0.50s", "Min Cross centiseconds rendered as 0.50s")

    rd.run(EVT_VIRTUAL_NEXT)
    txLog = {}
    local enterDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(enterDrawn, "4s", "first ENT enters Min Lap edit mode without mutating 4s")
    for _, e in ipairs(txLog) do assertFalse(e.data and e.data[6] == 0x37, "first ENT must not send CMD_RACE_TRACK_RULE") end

    rd.run(EVT_VIRTUAL_NEXT)
    local preview6 = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT) end)
    assertContains(preview6, "6s", "wheel CW previews 6s inside Min Lap edit box")
    local cancelDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT) end)
    assertContains(cancelDrawn, "4s", "RTN cancels uncommitted Min Lap edit back to 4s")

    rd.run(EVT_VIRTUAL_ENTER); rd.run(EVT_VIRTUAL_NEXT)
    txLog = {}
    local commitDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(commitDrawn, "5s", "second ENT commits 5s and exits edit mode")
    local sawMinLapCommit = false
    for _, e in ipairs(txLog) do if e.data and e.data[6] == 0x37 and e.data[7] == 5 and e.data[8] == 1 then sawMinLapCommit = true end end
    assertTrue(sawMinLapCommit, "second ENT sends CMD_RACE_TRACK_RULE with value=5, field=1")

    rd.run(EVT_VIRTUAL_NEXT); rd.run(EVT_VIRTUAL_NEXT); rd.run(EVT_VIRTUAL_NEXT)
    txLog = {}
    rd.run(EVT_VIRTUAL_ENTER)
    for _, e in ipairs(txLog) do assertFalse(e.data and e.data[6] == 0x37, "4-mode Beep must enter edit mode on ENT rather than cycling") end
    local beepPreview = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT) end)
    assertContains(beepPreview, "PK", "wheel CW selects PK in 4-mode Beep")
    rd.run(EVT_VIRTUAL_ENTER)
    local sawBeepCommit = false
    for _, e in ipairs(txLog) do if e.data and e.data[6] == 0x37 and e.data[7] == 2 and e.data[8] == 5 then sawBeepCommit = true end end
    assertTrue(sawBeepCommit, "second ENT commits 4-mode Beep PK (2)")

    local simplePkt = {}
    for i = 1, 56 do simplePkt[i] = trkPkt[i] end
    simplePkt[12] = 0x70
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = simplePkt }
    nowTick = nowTick + 20; rd.run(0)
    txLog = {}
    local toggledDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(toggledDrawn, "ON", "2-state ON/OFF Beep toggles directly on ENT without entering edit mode")
    local sawDirectToggle = false
    for _, e in ipairs(txLog) do if e.data and e.data[6] == 0x37 and e.data[7] == 2 and e.data[8] == 5 then sawDirectToggle = true end end
    assertTrue(sawDirectToggle, "2-state Beep sends toggle command immediately on single ENT")

    -- Practice Director Monochrome (mpd_trk)
    local pd = bootMono("mpd_trk", { mySlot = 1, myName = "FAERRY", canDirect = true })
    local pLaps = {}
    for i = 1, 56 do pLaps[i] = 0 end
    pLaps[1], pLaps[2], pLaps[3], pLaps[4] = 0xEA, 0xCE, 0x53, 0x14
    pLaps[5], pLaps[6], pLaps[7] = 6, 50, 0x20
    pLaps[9], pLaps[11], pLaps[13] = 120, 40, 0x61
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = pLaps }
    nowTick = nowTick + 20; pd.run(0)
    pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_ENTER); pd.run(EVT_VIRTUAL_ENTER); pd.run(EVT_VIRTUAL_NEXT)
    txLog = {}
    pd.run(EVT_VIRTUAL_ENTER); pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_ENTER)
    local sawPracCommit = false
    for _, e in ipairs(txLog) do if e.data and e.data[6] == 0x3B and e.data[7] == 7 and e.data[8] == 1 then sawPracCommit = true end end
    assertTrue(sawPracCommit, "mpd_trk Track Rules commits scoped CMD_PRAC_TRACK_RULE (0x3B) on second ENT")
  end)
end)

test("mpd_run + mpd_laps combine Run+Control, remove All Pilots, ACK filter/scratch, draw strikethrough, and isolate header toast", function()
  local swVals = { ch5 = -1024, sim_unlock = -1024 }
  withMonoEnv(swVals, function()
    local pd = bootMono("mpd_run", { mySlot = 1, myName = "FAERRY", canDirect = true })

    local function makeLivePkt(ackSeq)
      local d = {}
      for i = 1, 56 do d[i] = 0 end
      d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x13
      d[5] = 0x01; d[6] = 0x00; d[9] = ackSeq or 0; d[11] = 2; d[12] = 5
      for c = 1, 6 do d[12 + c] = string.byte("FAERRY", c) end
      d[19] = 0x91; d[20] = 1; d[21] = 3; d[22] = 0x12; d[23] = 0x05
      for c = 1, 4 do d[23 + c] = string.byte("Red5", c) end
      d[30] = 0x93; d[31] = 5; d[32] = 2; d[33] = 0x34; d[34] = 0x05
      return d
    end

    local scratched = false
    local function makeLapsPkt(ackSeq)
      local d = {}
      for i = 1, 56 do d[i] = 0 end
      d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x14
      d[5] = 4; d[6] = 50; d[7] = 1; d[8] = ackSeq or 0; d[9] = 0x2A; d[10] = 0x00
      for c = 1, 6 do d[10 + c] = string.byte("FAERRY", c) end
      d[17] = 0x11; d[18] = 3 + (scratched and 0x80 or 0); d[19] = 0x30; d[20] = 0x05
      return d
    end

    onTxPush = function(cmd, pkt)
      if cmd ~= 0x2D then return end
      local seq, op = pkt[5] or 0, pkt[6] or 0
      if op == 0x35 then rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapsPkt(seq) }
      elseif op == 0x27 then scratched = not scratched; rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapsPkt(seq) }
      elseif op == 0x01 and pkt[7] == 0x14 then rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapsPkt(0) } end
    end

    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLivePkt(0) }
    nowTick = nowTick + 20
    local menuDrawn = captureDrawText(function() pd.run(0) end)
    assertNotContains(menuDrawn, "Control", "mpd_run landing menu must combine Control into Run")
    assertContains(menuDrawn, "Run", "mpd_run landing menu has Run")

    pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT)
    local runDrawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(runDrawn, "PAUSE", "combined Run tab shows PAUSE softkey")
    assertContains(runDrawn, "CLEAR", "combined Run tab shows CLEAR softkey")
    assertContains(runDrawn, "L3 12.98", "mpd_run formats lap time without 's' suffix")
    assertNotContains(runDrawn, "12.98s", "mpd_run must omit 's' suffix after lap time")

    swVals.ch5 = 1024
    pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT)
    local lockedDrawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER) end)
    assertContains(lockedDrawn, "CONTROLS LOCKED", "armed radio shows CONTROLS LOCKED modal")
    assertNotContains(lockedDrawn, "CH5", "armed modal must not hardcode CH5")
    pd.run(EVT_VIRTUAL_ENTER)

    swVals.sim_unlock = 1024
    -- Closing CONTROLS LOCKED preserves focus right on PAUSE (no need to re-scroll from row 1!)
    local unlockedDrawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER) end)
    assertNotContains(unlockedDrawn, "CONTROLS LOCKED", "sim_unlock must bypass arm lock while ch5 stays armed")
    assertContains(unlockedDrawn, "Pause Practice", "toast renders in header")
    assertNotContains(unlockedDrawn, "00:00", "header right clock must not draw over active toast")
    swVals.ch5 = -1024; swVals.sim_unlock = -1024

    pd.run(EVT_VIRTUAL_EXIT)
    pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT)
    pd.run(EVT_VIRTUAL_ENTER)
    local lapsChooser = settle(pd, 5)
    assertNotContains(lapsChooser, "All Pilots", "mpd_laps chooser must not show All Pilots")
    assertContains(lapsChooser, "FAERRY", "mpd_laps chooser lists individual pilots")

    nowTick = nowTick + 20
    local lapListDrawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER) end)
    assertNotContains(lapListDrawn, "CMD TIMEOUT", "selecting pilot laps must ACK cleanly")
    assertContains(lapListDrawn, "L3", "pilot lap L3 rendered")

    nowTick = nowTick + 20; pd.run(EVT_VIRTUAL_ENTER)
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
    assertTrue(linesDrawn >= 2, "scratched lap must draw horizontal strikethrough lines")

    pd.run(EVT_VIRTUAL_EXIT); pd.run(EVT_VIRTUAL_EXIT); settle(pd, 5)
    local fdPkt = {}
    for i = 1, 56 do fdPkt[i] = 0 end
    fdPkt[1], fdPkt[2], fdPkt[3], fdPkt[4] = 0xEA, 0xCE, 0x53, 0x14
    fdPkt[5] = 0xFD; fdPkt[9] = 312 % 256; fdPkt[10] = math.floor(312 / 256)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = fdPkt }
    nowTick = nowTick + 20
    local exactMenu = captureDrawText(function() pd.run(0) end)
    assertContains(exactMenu, "312L", "mpd_run Landing Menu Laps row must show exact 16-bit lap count > 255")
  end)
end)

test("Mono Practice Director & Pilot Laps: Hold ENT to delete scratched lap with top hint and confirm modal", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  local pd = bootMono("mpd_run", { mySlot = 1, myName = "OneEye", canDirect = true })
  local livePkt = { 0xEA, 0xCE, 0x53, 0x13, 0x01, 0, 60, 0, 0, 0x01, 1, 2 }
  local nm = "FAERRY"
  for i = 1, 6 do livePkt[12 + i] = string.byte(nm, i) end
  livePkt[19] = 0x91; livePkt[20] = 2; livePkt[21] = 2; livePkt[22] = 0x34; livePkt[23] = 0x05
  for i = 24, 56 do livePkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = livePkt }
  nowTick = nowTick + 20; pd.run(0)

  pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_NEXT)
  pd.run(EVT_VIRTUAL_ENTER); settle(pd, 5)
  pd.run(EVT_VIRTUAL_ENTER)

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
  assertNotContains(drawn, "Hold ENTER to delete", "unscratched focused lap must not show delete hint")

  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER_LONG) end)
  assertNotContains(drawn, "DELETE LAP?", "Hold ENTER on unscratched lap must not open modal")

  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_NEXT) end)
  assertContains(drawn, "Hold ENTER to delete", "scratched focused lap must show Hold ENTER to delete in top bar")

  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER_LONG) end)
  assertContains(drawn, "DELETE LAP?", "Hold ENTER on scratched lap must open DELETE LAP? modal")
  txLog = {}
  pd.run(EVT_VIRTUAL_NEXT); pd.run(EVT_VIRTUAL_ENTER)
  local sawDirDel = false
  for _, t in ipairs(txLog) do if t.cmd == 0x2D and t.data and t.data[6] == 0x4F and t.data[7] == 41 then sawDirDel = true end end
  assertTrue(sawDirDel, "mpd_laps DELETE confirm must send CMD_PILOT_DELETE_LAP (0x4F) for idLo=41")

  -- Monochrome Practice Pilot (mp_run -> mp_tabs)
  local pp = bootMono("mp_run", { mySlot = 2, myName = "FAERRY" })
  pp.run(EVT_VIRTUAL_NEXT); pp.run(EVT_VIRTUAL_NEXT)
  pp.run(EVT_VIRTUAL_ENTER); settle(pp, 5)

  local hPkt = { 0xEA, 0xCE, 0x53, 0x16, 0x82, 0, 2, 0 }
  hPkt[9] = 52; hPkt[10] = 0; hPkt[11] = 2; hPkt[12] = 0x00; hPkt[13] = 0x34; hPkt[14] = 0x05
  hPkt[15] = 51; hPkt[16] = 0; hPkt[17] = 1; hPkt[18] = 0x01; hPkt[19] = 0x33; hPkt[20] = 0x05
  for i = 21, 56 do hPkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = hPkt }
  nowTick = nowTick + 20
  drawn = captureDrawText(function() pp.run(0) end)
  assertNotContains(drawn, "Hold ENTER to delete", "mp_tabs unscratched lap must not show delete hint")
  assertNotContains(drawn, "SCR", "mp_tabs scratched lap should use strikethrough instead of SCR text")

  drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_NEXT) end)
  assertContains(drawn, "Hold ENTER to delete", "mp_tabs scratched lap must show Hold ENTER to delete at top")

  drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER_LONG) end)
  assertContains(drawn, "DELETE LAP?", "mp_tabs Hold ENT on scratched lap must open DELETE LAP? modal")
  txLog = {}
  pp.run(EVT_VIRTUAL_NEXT); pp.run(EVT_VIRTUAL_ENTER)
  local sawPilDel = false
  for _, t in ipairs(txLog) do if t.cmd == 0x2D and t.data and t.data[6] == 0x4F and t.data[7] == 51 then sawPilDel = true end end
  assertTrue(sawPilDel, "mp_tabs DELETE confirm must send CMD_PILOT_DELETE_LAP (0x4F) for idLo=51")
end)

test("Mono menus, scrolling lists, and popup modals clamp at first and last items without wrap-around", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  local rd = bootMono("mrd_menu", { mySlot = 1, myName = "OneEye", canDirect = true })
  rd.run(EVT_VIRTUAL_PREV); rd.run(EVT_VIRTUAL_PREV)
  rd.run(EVT_VIRTUAL_NEXT) -- clamped at Row 1 (Current View), so 1 NEXT lands on Row 2 (Track)!
  rd.run(EVT_VIRTUAL_ENTER)
  local topEnter = settle(rd, 5)
  assertContains(topEnter, "TRACK GATES", "PREV at top of mono menu must clamp at first item (Current View)")
  rd.run(EVT_VIRTUAL_EXIT); settle(rd, 5)

  for _ = 1, 20 do rd.run(EVT_VIRTUAL_NEXT) end
  rd.run(EVT_VIRTUAL_ENTER)
  local setScreen = settle(rd, 5)
  assertContains(setScreen, "SETTINGS", "NEXT at bottom of mono menu must clamp at last item (Settings), not wrap")
end)

test("mb_boot supports Fast Re-Entry Resume screen and first-time ELRS UID sync screen", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  local boot = bootMono("mb_boot", { savedTarget = "rd" })
  local drawn = captureDrawText(function() boot.run(0) end)
  assertContains(drawn, "RESUMING", "mb_boot with savedTarget must show RESUMING screen")
  assertContains(drawn, "Wi-Fi", "mb_boot resume screen must show Wi-Fi check")

  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 20, 0x81, 0, 0, 0 }
  local ssid = "TrackWiFi"
  for i = 1, #ssid do bp[14 + i] = string.byte(ssid, i) end
  for i = #bp + 1, 56 do bp[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  nowTick = nowTick + 25; boot.run(0)

  local ev = {}
  for i = 1, 56 do ev[i] = 0 end
  ev[1], ev[2], ev[3], ev[4] = 0xEA, 0xCE, 0x53, 0x1C
  ev[5] = 0x80 + 0x01 + 0x04 + 0x10; ev[6] = 1; ev[10] = 1
  for i = 1, 6 do ev[10 + i] = string.byte("OneEye", i) end
  ev[19] = 1; ev[20] = 0x02; ev[21] = 4; ev[23] = 8
  for i = 1, 9 do ev[23 + i] = string.byte("Club Race", i) end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
  nowTick = nowTick + 25
  drawn = captureDrawText(function() boot.run(0) end)
  assertContains(drawn, "RESUME", "mb_boot resume screen must show RESUME once all 4 checks pass")
  boot.run(EVT_VIRTUAL_ENTER)
  local rdMenu = settle(boot, 5)
  assertContains(rdMenu, "RACE DIRECTOR", "pressing ENTER on RESUME must launch saved target rd (mrd_menu)")

  -- First-time ELRS UID sync screen (mb_claim when bpFlags bit7 = 0)
  local boot2 = bootMono("mb_claim", {})
  local bpUnsync = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 20, 0x01, 0, 0, 0 }
  for i = #bpUnsync + 1, 56 do bpUnsync[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpUnsync }
  nowTick = nowTick + 25
  drawn = captureDrawText(function() boot2.run(0) end)
  assertContains(drawn, "SYNC ELRS UID", "mb_claim must show SYNC ELRS UID screen when backpack reports unsynced UID")
  assertContains(drawn, "SYNC RADIO", "ELRS UID screen must offer SYNC RADIO")
  assertContains(drawn, "PHRASE", "ELRS UID screen must offer PHRASE")
end)

test("Pilot Settings page hosts Lap Audio (removed from Profile) on Color and Mono", function()
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 5, myName = "Red5" })
  nowTick = nowTick + 20; rp.run(0, nil)
  rp.run(EVT_VIRTUAL_NEXT, nil); rp.run(EVT_VIRTUAL_NEXT, nil); rp.run(EVT_VIRTUAL_NEXT, nil)
  local profDrawn = captureDrawText(function() rp.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(profDrawn, "Pilot Profile", "Profile page opens")
  assertNotContains(profDrawn, "Lap Audio", "Lap Audio must not appear inside Pilot Profile")
  rp.run(EVT_VIRTUAL_EXIT, nil); rp.run(EVT_VIRTUAL_NEXT, nil)
  local setDrawn = captureDrawText(function() rp.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(setDrawn, "Settings", "Pilot Settings page opens")
  assertContains(setDrawn, "Lap Audio", "Pilot Settings page contains Lap Audio")

  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local rpm = bootMono("mr_run", { canDirect = false, mySlot = 5, myName = "Red5" })
  for _ = 1, 4 do rpm.run(EVT_VIRTUAL_NEXT) end
  rpm.run(EVT_VIRTUAL_ENTER)
  local mSet = settle(rpm, 5)
  assertContains(mSet, "SETTINGS", "mr_cfg Settings page opens")
  assertContains(mSet, "Lap Audio", "mr_cfg Settings shows Lap Audio")
end)

test("Mono Queue button says QUEUE UP, modals isolate background focus, and Practice Sign Out sends checkout 0x41", function()
  local ppc = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(prim, netUi)
  ppc.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 2, myName = "FAERRY" })
  nowTick = nowTick + 20; ppc.run(0, nil)
  for _ = 1, 3 do ppc.run(EVT_VIRTUAL_NEXT, nil) end
  ppc.run(EVT_VIRTUAL_ENTER, nil)
  txLog = {}
  local cRet = ppc.run(EVT_VIRTUAL_ENTER, nil)
  assertEq(cRet, "BACK_TO_PROFILE", "pp_color SIGN OUT must return BACK_TO_PROFILE in unified mode")
  local sawColorOut = false
  for _, t in ipairs(txLog) do if t.cmd == 0x2D and t.data and t.data[6] == 0x41 and t.data[7] == 2 and t.data[8] == 2 then sawColorOut = true end end
  assertTrue(sawColorOut, "pp_color SIGN OUT must send CMD_PILOT_UNBIND (0x41, arg0=2, arg1=2)")

  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local rpm = bootMono("mr_run", { canDirect = false, mySlot = 2, myName = "FAERRY" })
  local mainPkt = {}
  for i = 1, 56 do mainPkt[i] = 0 end
  mainPkt[1], mainPkt[2], mainPkt[3], mainPkt[4] = 0xEA, 0xCE, 0x53, 0x17
  mainPkt[5], mainPkt[6] = 0x04, 2
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = mainPkt }
  nowTick = nowTick + 20; rpm.run(0)
  rpm.run(EVT_VIRTUAL_NEXT); rpm.run(EVT_VIRTUAL_ENTER); settle(rpm, 5)
  local qPkt = {}
  for i = 1, 56 do qPkt[i] = 0 end
  qPkt[1], qPkt[2], qPkt[3], qPkt[4] = 0xEA, 0xCE, 0x53, 0x18
  qPkt[5], qPkt[6] = 0x81, 2
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = qPkt }
  nowTick = nowTick + 20
  local qDrawn = captureDrawText(function() rpm.run(0) end)
  assertContains(qDrawn, "QUEUE UP", "mr_qst Open Qualifier Queue button must read QUEUE UP")
  assertNotContains(qDrawn, "QUICK JOIN NEXT HEAT", "mr_qst Queue button must not say QUICK JOIN NEXT HEAT")

  local ppm = bootMono("mp_run", { mySlot = 2, myName = "FAERRY" })
  ppm.run(EVT_VIRTUAL_NEXT); ppm.run(EVT_VIRTUAL_NEXT)
  ppm.run(EVT_VIRTUAL_ENTER); settle(ppm, 5)
  local hPkt = { 0xEA, 0xCE, 0x53, 0x16, 0x82, 0, 2, 0 }
  hPkt[9] = 52; hPkt[10] = 0; hPkt[11] = 2; hPkt[12] = 0x00; hPkt[13] = 0x34; hPkt[14] = 0x05
  hPkt[15] = 51; hPkt[16] = 0; hPkt[17] = 1; hPkt[18] = 0x01; hPkt[19] = 0x67; hPkt[20] = 0x05
  for i = 21, 56 do hPkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = hPkt }
  nowTick = nowTick + 20; ppm.run(0)
  ppm.run(EVT_VIRTUAL_NEXT)
  local delDrawn = captureDrawText(function() ppm.run(EVT_VIRTUAL_ENTER_LONG) end)
  assertContains(delDrawn, "Delete L1 (13.83)?", "DELETE LAP? modal formats lap time cleanly without trailing 's' overflow")

  local origFill = lcd.drawFilledRectangle
  local bgRowHighlights = 0
  lcd.drawFilledRectangle = function(x, y, w, h, fl)
    if x == 0 and h == 9 and y >= 12 then bgRowHighlights = bgRowHighlights + 1 end
    return origFill(x, y, w, h, fl)
  end
  ppm.run(EVT_VIRTUAL_NEXT); ppm.run(EVT_VIRTUAL_NEXT); ppm.run(EVT_VIRTUAL_PREV)
  lcd.drawFilledRectangle = origFill
  assertEq(bgRowHighlights, 0, "background lap rows behind DELETE LAP? modal must not highlight when turning jog wheel")

  ppm.run(EVT_VIRTUAL_EXIT); ppm.run(EVT_VIRTUAL_EXIT); settle(ppm, 5)
  ppm.run(EVT_VIRTUAL_NEXT); ppm.run(EVT_VIRTUAL_NEXT); ppm.run(EVT_VIRTUAL_NEXT)
  ppm.run(EVT_VIRTUAL_ENTER); settle(ppm, 5)
  txLog = {}
  ppm.run(EVT_VIRTUAL_ENTER)
  local sawMonoOut = false
  for _, t in ipairs(txLog) do if t.cmd == 0x2D and t.data and t.data[6] == 0x41 and t.data[7] == 2 and t.data[8] == 2 then sawMonoOut = true end end
  assertTrue(sawMonoOut, "mp_tabs SIGN OUT must send CMD_PILOT_UNBIND (0x41, arg0=2, arg1=2)")
end)

test("Unified SlapRF.lua boots Boxer 128x64, swaps Director <-> Pilot <-> Wi-Fi under STM32F407 RAM budget, and rejects oversized chunks", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  -- 1. Verify Boxer STM32F407 RAM ceiling rejects any oversized (>16.5 KB) Lua chunk with "not enough memory"
  __HOST_MOCK_SCRIPTS["/SCRIPTS/TOOLS/SlapRF/bloated_mono.lua"] = "local x = '" .. string.rep("A", 18000) .. "'\nreturn x\n"
  local badFn, badErr = loadScript("/SCRIPTS/TOOLS/SlapRF/bloated_mono.lua", "btx")
  assertTrue(badFn == nil, "oversized chunk on 128x64 Boxer must fail loadScript")
  assertEq(badErr, "not enough memory", "oversized chunk must return exact EdgeTX STM32F407 OOM message")

  -- 2. Boot unified SlapRF.lua end-to-end on 128x64 Boxer (1 page resident at a time!)
  local app = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua", "btx"))()
  app.init()
  for _ = 1, 6 do
    nowTick = nowTick + 15
    local drawn = captureDrawText(function() app.run(0) end)
    for _, s in ipairs(drawn) do
      assertFalse(string.find(s, "ERR ") ~= nil, "SlapRF.lua Boxer boot must never render ERR: " .. tostring(s))
    end
  end

  local wf = { 0xEA, 0xCE, 0x53, 0x0F, 1, 0x01, 0, 0, 1, 1, 0x09, 48 }
  local ssid = "SlapRF-Field"
  for i = 1, #ssid do wf[12 + i] = string.byte(ssid, i) end
  for i = #wf + 1, 56 do wf[i] = 0 end

  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 20, 0x81, 0, 0, 0 }
  for i = #bp + 1, 56 do bp[i] = 0 end

  local ev = {}
  for i = 1, 56 do ev[i] = 0 end
  ev[1], ev[2], ev[3], ev[4] = 0xEA, 0xCE, 0x53, 0x1C
  ev[5] = 0x80 + 0x01 + 0x04 + 0x10; ev[6] = 1; ev[10] = 1
  for i = 1, 6 do ev[10 + i] = string.byte("OneEye", i) end
  ev[19] = 1; ev[20] = 0x02; ev[21] = 4; ev[23] = 8
  for i = 1, 8 do ev[23 + i] = string.byte("Boxer GP", i) end

  onTxPush = function(cmd, pkt)
    if cmd == 0x2D and pkt and pkt[6] == 0x31 then
      local ackEv = {}
      for i = 1, 56 do ackEv[i] = ev[i] end
      ackEv[9] = pkt[5] or 1
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ackEv }
    end
  end

  -- Advance past splash (115 ticks) -> mb_boot hands off to mb_wifi (Step 1 JOIN WI-FI)
  nowTick = nowTick + 130
  app.run(0)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = wf }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  local wifiDrawn = settle(app, 5)
  assertContains(wifiDrawn, "JOIN WI-FI", "Boxer unified fresh boot reaches Step 1 JOIN WI-FI")
  app.run(EVT_VIRTUAL_ENTER) -- enters Wi-Fi list
  app.run(EVT_VIRTUAL_ENTER) -- selects connected SlapRF-Field -> mb_boot Step 2!
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
  local profDrawn = settle(app, 5)
  assertContains(profDrawn, "PILOT PROFILE", "Boxer unified boot reaches Step 2 PILOT PROFILE")
  local evDrawn = captureDrawText(function() app.run(EVT_VIRTUAL_ENTER) end)
  assertContains(evDrawn, "SELECT EVENT", "CONTINUE advances Boxer unified boot to Step 3 SELECT EVENT")

  local detDrawn = captureDrawText(function() app.run(EVT_VIRTUAL_ENTER) end) -- selects Boxer GP -> Event Confirmation!
  assertContains(detDrawn, "OPEN RACE", "Selecting a race opens intermediate Event Confirmation screen with single OPEN RACE button")
  assertNotContains(detDrawn, "START", "Event Confirmation screen omits START button")
  app.run(EVT_VIRTUAL_ENTER) -- clicks OPEN RACE -> ACK launches m_car (default CAR menu)!
  local rdMenuDrawn = settle(app, 8)
  assertContains(rdMenuDrawn, "RACE DIRECTOR", "SlapRF.lua transitions cleanly into Race Director carousel (m_car)")
  assertContains(rdMenuDrawn, "DIR", "m_car renders top-right [DIR] switcher pill")
  assertContains(rdMenuDrawn, "TRACK", "m_car renders bold center hero card TRACK")
  assertContains(rdMenuDrawn, "PIL", "m_car renders peeking right neighbor PIL")

  app.run(EVT_VIRTUAL_PREV)  -- roll CCW from Card 1 onto top-right [DIR] header switcher pill
  app.run(EVT_VIRTUAL_ENTER) -- enter [DIR] switcher
  app.run(EVT_VIRTUAL_NEXT)  -- toggle to [PILOT]
  app.run(EVT_VIRTUAL_ENTER) -- confirm -> hot-swaps to Race Pilot m_car!
  local rpMenuDrawn = settle(app, 6)
  assertContains(rpMenuDrawn, "RACE PILOT", "SWITCH_TO_PILOT hot-swaps Boxer cleanly into Race Pilot m_car")
  assertContains(rpMenuDrawn, "MY RACE", "Race Pilot m_car renders MY RACE hero card")
  assertTrue(table == nil, "Monochrome Boxer test executes with _G.table == nil matching EdgeTX linit.c")
  assertEq(__HOST_SD_FILES["/LOGS/slaprf_last.txt"], "rp", "SlapRF.lua persists last active view via non-indexable EdgeTX io.write handle")
end)

test("mrd_pil rolling NEXT from Filter button never hits nil == nil vis arithmetic error, and mb_kb aligns 6px cells & cursor", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  -- 1. mrd_pil: top button is "Filter: All" (pos=nil, vis=nil); rolling NEXT into pilot rows must not crash on b.pos == b.vis
  local pil = bootMono("mrd_pil", { tab = 5, mySlot = 1, myName = "OneEye", canDirect = true })
  local rpkt = { 0xEA, 0xCE, 0x53, 0x15, 0, 2, 2, 0 }
  for i = 9, 56 do rpkt[i] = 0 end
  rpkt[9] = 1; rpkt[10] = 0x11; rpkt[11] = 1 -- slot 1
  local n1 = "OneEye"; for i = 1, #n1 do rpkt[11 + i] = string.byte(n1, i) end
  rpkt[21] = 2; rpkt[22] = 0x12; rpkt[23] = 1 -- slot 2
  local n2 = "FAERRY"; for i = 1, #n2 do rpkt[23 + i] = string.byte(n2, i) end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = rpkt }
  local drawn = settle(pil, 3)
  assertContains(drawn, "Filter: All Pilots", "mrd_pil renders Filter row at focusIdx 1")
  pil.run(EVT_VIRTUAL_NEXT) -- moves from Filter (vis=nil) to row 1 without nil==nil crash!
  pil.run(EVT_VIRTUAL_NEXT) -- moves to row 2

  -- 2. mb_kb: 128x64 full QWERTY / 123 keyboard with fixed 6px input cells, blinking block cursor,
  --    top-right ENTER key, ^ Shift, Backspace, 123/ABC toggle, wide SPC bar, and < > cursor arrow keys!
  local kbApp = bootMono("mb_kb", { mode = "wifi_pass", init = "iWili", selIdx = 0, selSsid = "SlapRF-Field" })
  local charXs = {}
  local curRectX, curRectW = nil, nil
  local origText, origFill = lcd.drawText, lcd.drawFilledRectangle
  nowTick = 0 -- blink phase on (math.floor(0 / 45) % 2 == 0)
  lcd.drawText = function(x, y, s, fl)
    if y == 4 and #tostring(s) == 1 then charXs[#charXs + 1] = x end
    return origText(x, y, s, fl)
  end
  lcd.drawFilledRectangle = function(x, y, w, h, fl)
    if y == 3 and h == 10 then curRectX, curRectW = x, w end
    return origFill(x, y, w, h, fl)
  end
  local kbLabels = captureDrawText(function() kbApp.run(0) end)
  lcd.drawText, lcd.drawFilledRectangle = origText, origFill
  assertContains(kbLabels, "ENTER", "mb_kb renders top-right ENTER key")
  assertNotContains(kbLabels, "OK", "mb_kb removes bottom-right OK key in favor of wider SPC + top-right ENTER")
  assertContains(kbLabels, "123", "mb_kb renders 123 toggle key on alpha page")
  assertContains(kbLabels, "SPC", "mb_kb renders wide SPC key")
  assertEq(#charXs, 5, "mb_kb draws each visible input character in its own fixed 6px slot")
  for idx = 1, 5 do
    assertEq(charXs[idx], 4 + (idx - 1) * 6 + 3, "character slot " .. idx .. " center x")
  end
  assertEq(curRectX, 4 + 5 * 6, "blinking block cursor starts at exact 6th 6px cell (x=34) after 5 narrow/wide chars")
  assertEq(curRectW, 5, "trailing blinking block cursor width is 5px")

  -- 3. mb_kb typing flow: Shift (^), letter typing, 123 toggle, cursor left (<) + mid-string insert, Backspace, and top-right ENTER submit!
  local kbType = bootMono("mb_kb", { mode = "wifi_pass", init = "", selIdx = 0, selSsid = "SlapRF-Field" })
  txLog = {}
  local function focusKey(cur, target)
    local steps = (target - cur) % 34
    for _ = 1, steps do kbType.run(EVT_VIRTUAL_NEXT) end
    return target
  end
  local fk = 1
  fk = focusKey(fk, 20); kbType.run(EVT_VIRTUAL_ENTER) -- '^' Shift ON
  fk = focusKey(fk, 1);  kbType.run(EVT_VIRTUAL_ENTER) -- 'Q' -> "Q"
  fk = focusKey(fk, 29); kbType.run(EVT_VIRTUAL_ENTER) -- '123' ON
  fk = focusKey(fk, 1);  kbType.run(EVT_VIRTUAL_ENTER) -- '1' -> "Q1"
  fk = focusKey(fk, 2);  kbType.run(EVT_VIRTUAL_ENTER) -- '2' -> "Q12"
  fk = focusKey(fk, 28); kbType.run(EVT_VIRTUAL_ENTER) -- Backspace -> "Q1"
  fk = focusKey(fk, 32); kbType.run(EVT_VIRTUAL_ENTER) -- '<' cursor left (between 'Q' and '1')
  fk = focusKey(fk, 29); kbType.run(EVT_VIRTUAL_ENTER) -- 'ABC' back to alpha
  fk = focusKey(fk, 20); kbType.run(EVT_VIRTUAL_ENTER) -- '^' Shift OFF
  fk = focusKey(fk, 11); kbType.run(EVT_VIRTUAL_ENTER) -- 'a' inserted at cursor -> "Qa1"
  fk = focusKey(fk, 34); kbType.run(EVT_VIRTUAL_ENTER) -- top-right 'ENTER' submit!
  local sentJoinPw = nil
  for _, f in ipairs(txLog) do
    if f.cmd == 0x2D and f.data and f.data[6] == 0x03 then
      sentJoinPw = string.char(f.data[9] or 0, f.data[10] or 0, f.data[11] or 0)
    end
  end
  assertEq(sentJoinPw, "Qa1", "mb_kb QWERTY Shift + 123 + Backspace + < cursor left mid-word insert + ENTER submits 'Qa1'")
end)

test("Boxer hardware fixes: M.chev tip + Wi-Fi checkmark/padlock under stdlcd XOR/ROUND, central jog-wheel beep, Standings re-entry, Review->RSSI, Practice Channels R1..R8, Track parity, and >255 laps", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  -- Helper: emulate real EdgeTX 128x64/lcd.cpp 1-bit framebuffer (att=0 XORs, FORCE sets, ERASE clears, SOLID on fillRect rounds corners!)
  local function captureStdLcdFb(fn)
    local fb = {}
    local function setPx(x, y, fl)
      if x < 0 or x >= 128 or y < 0 or y >= 64 then return end
      local k = y * 128 + x
      local f = fl or 0
      if bit32.btest(f, ERASE) then fb[k] = 0
      elseif bit32.btest(f, FORCE) or f == SOLID then fb[k] = 1
      else fb[k] = (fb[k] == 1) and 0 or 1 end -- EdgeTX lcdMaskPoint default: XOR!
    end
    local origClr, origPt, origLn, origFill, origRect = lcd.clear, lcd.drawPoint, lcd.drawLine, lcd.drawFilledRectangle, lcd.drawRectangle
    lcd.clear = function() fb = {} end
    lcd.drawPoint = function(x, y, fl) setPx(math.floor(x), math.floor(y), fl); return origPt(x, y, fl) end
    lcd.drawLine = function(x1, y1, x2, y2, pat, fl)
      local x0, y0, xe, ye = math.floor(x1), math.floor(y1), math.floor(x2), math.floor(y2)
      local dx, sx = math.abs(xe - x0), (x0 < xe) and 1 or -1
      local dy, sy = -math.abs(ye - y0), (y0 < ye) and 1 or -1
      local err, stp = dx + dy, 0
      while true do
        if pat ~= DOTTED or (stp % 2 == 0) then setPx(x0, y0, fl) end
        if x0 == xe and y0 == ye then break end
        local e2 = 2 * err
        if e2 >= dy then err = err + dy; x0 = x0 + sx end
        if e2 <= dx then err = err + dx; y0 = y0 + sy end
        stp = stp + 1
      end
      return origLn(x1, y1, x2, y2, pat, fl)
    end
    lcd.drawFilledRectangle = function(x, y, w, h, fl)
      local x0, y0, rw, rh = math.floor(x), math.floor(y), math.floor(w), math.floor(h)
      local rnd = (fl == SOLID) -- EdgeTX SOLID=0xFF sets ROUND on lcdDrawFilledRect!
      for py = y0, y0 + rh - 1 do
        local ins = (rnd and (py == y0 or py == y0 + rh - 1)) and 1 or 0
        for px = x0 + ins, x0 + rw - 1 - ins do setPx(px, py, fl) end
      end
      return origFill(x, y, w, h, fl)
    end
    lcd.drawRectangle = function(x, y, w, h, fl) return origRect(x, y, w, h, fl) end
    local ok, err = pcall(fn)
    lcd.clear, lcd.drawPoint, lcd.drawLine, lcd.drawFilledRectangle, lcd.drawRectangle = origClr, origPt, origLn, origFill, origRect
    if not ok then error(err, 2) end
    return fb
  end

  -- 1. Central jog-wheel beep (1320 Hz) in Race Director menu + M.chev tip pixel lit under EdgeTX XOR semantics
  local tones = {}
  local origTone = playTone
  playTone = function(hz, dur) tones[#tones + 1] = { hz = hz, dur = dur } end
  local rdApp = bootMono("mrd_menu", { mySlot = 1, myName = "OneEye", canDirect = true })
  tones = {}
  local fbMenu = captureStdLcdFb(function() rdApp.run(EVT_VIRTUAL_NEXT) end)
  assertEq(#tones, 1, "mrd_menu EVT_VIRTUAL_NEXT must emit exactly 1 jog-wheel click tone")
  assertEq(tones[1].hz, 1320, "mrd_menu jog-wheel click tone frequency")
  -- Row 2 ('Pilots') is now selected: ry = 12 + 10 = 22, chevron drawn at M.chev(2, 26) -> tip pixel is (4, 26)!
  assertEq(fbMenu[26 * 128 + 4], 1, "M.chev tip pixel (4, 26) must stay ON (not XORed off!) on Race Director main menu")
  -- Top header bar (0, 0, 128, 10) must use FORCE (not SOLID/ROUND), keeping all 4 corner pixels sharp ON!
  assertEq(fbMenu[0], 1, "M.hdr top-left corner pixel (0, 0) must be ON (sharp corner, not rounded off by SOLID)")
  assertEq(fbMenu[127], 1, "M.hdr top-right corner pixel (127, 0) must be ON (sharp corner, not rounded off by SOLID)")
  assertEq(fbMenu[9 * 128], 1, "M.hdr bottom-left corner pixel (0, 9) must be ON")
  assertEq(fbMenu[9 * 128 + 127], 1, "M.hdr bottom-right corner pixel (127, 9) must be ON")

  -- 2. Wi-Fi screen: connected checkmark bottom vertex & secured padlock bottom 5 pixels stay ON under stdlcd XOR/ROUND!
  local wfApp = bootMono("mb_wifi", { startup = true })
  local wfPkt = { 0xEA, 0xCE, 0x53, 0x0F, 1, 0x01, 0, 0, 1, 1, 0x0B, 48 } -- pres(1) + sec(2) + conn(8) = 0x0B!
  local sName = "SlapRF-Field"; for i = 1, #sName do wfPkt[12 + i] = string.byte(sName, i) end
  for i = #wfPkt + 1, 56 do wfPkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = wfPkt }
  local fbWifi = captureStdLcdFb(function() nowTick = nowTick + 20; wfApp.run(0) end)
  -- Row 1: ry = 12 (1px top padding below y=11 list border!), rw = 128 -> checkmark at x=114, y=16 -> bottom vertex is (115, 17); padlock at x=121, y=16 -> bottom row y=18, x=121..125!
  assertEq(fbWifi[17 * 128 + 115], 1, "Wi-Fi checkmark bottom pixel (115, 17) must stay ON")
  for px = 121, 125 do
    assertEq(fbWifi[18 * 128 + px], 1, "Wi-Fi padlock bottom row pixel (" .. px .. ", 18) must stay ON (not shaved by SOLID/ROUND)")
  end

  -- 3. Standings re-entry after goPage prunes rd.stats: mrd_menu -> Standings -> RTN -> Standings must not throw nil index
  local stApp = bootMono("mrd_cfg", { tab = 11, mySlot = 1, myName = "OneEye", canDirect = true })
  local stPkt = { 0xEA, 0xCE, 0x53, 0x19, 2, 4, 0, 0, 0, 2 }
  for i = 11, 56 do stPkt[i] = 0 end
  stPkt[11] = 1; stPkt[12], stPkt[13], stPkt[14] = 65, 67, 69 -- #1 ACE
  stPkt[22] = 2; stPkt[23], stPkt[24], stPkt[25] = 82, 69, 68 -- #2 RED
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = stPkt }
  local stDrawn1 = settle(stApp, 2)
  assertContains(stDrawn1, "1 ACE", "first Standings visit renders 1 ACE")
  stApp.run(EVT_VIRTUAL_EXIT) -- returns to mrd_menu (goPage prunes rd.stats)
  settle(stApp, 5)
  for _ = 1, 6 do stApp.run(EVT_VIRTUAL_NEXT) end -- Current View(1)->Track(2)->Pilots(3)->Run(4)->Schedule(5)->Review(6)->Standings(7)
  stApp.run(EVT_VIRTUAL_ENTER) -- re-enter Standings BEFORE new 0x19 arrives!
  local stDrawn2 = settle(stApp, 5)
  assertContains(stDrawn2, "STANDINGS", "re-entering Standings renders header without nil row index crash")
  assertTrue(hasText(stDrawn2, "Loading.") or hasText(stDrawn2, "Loading..") or hasText(stDrawn2, "Loading..."), "re-entering Standings with pruned stats shows animated Loading... until 0x19 arrives")

  -- 4. Race Director Review -> select Heat -> select Pilot -> RSSI editor (mrd_rev -> mrd_rssi) must not crash on nil spanSec/bins
  local revApp = bootMono("mrd_rev", { mySlot = 1, myName = "OneEye", canDirect = true })
  local hListPkt = { 0xEA, 0xCE, 0x53, 0x12, 0x80, 1, 1, 0, 0, 0x04 } -- 1 heat, stCode=4 (REVIEW)
  local h1 = "W1-H1"; for i = 1, #h1 do hListPkt[10 + i] = string.byte(h1, i) end
  for i = #hListPkt + 1, 56 do hListPkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = hListPkt }
  settle(revApp, 3)
  revApp.run(EVT_VIRTUAL_ENTER) -- select completed heat W1-H1
  local hSumPkt = { 0xEA, 0xCE, 0x53, 0x12, 0x08, 3, 0, 0 } -- review summary
  for i = 9, 56 do hSumPkt[i] = 0 end
  local p1 = "OneEye"; for i = 1, #p1 do hSumPkt[8 + i] = string.byte(p1, i) end
  hSumPkt[15] = 0x09; hSumPkt[16] = 0x83; hSumPkt[19] = 0xDC; hSumPkt[20] = 0x04
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = hSumPkt }
  settle(revApp, 2)
  revApp.run(EVT_VIRTUAL_ENTER) -- click pilot OneEye -> navigates to mrd_rssi!
  local rssiDrawn = settle(revApp, 6)
  assertContains(rssiDrawn, "RSSI OneEye", "mrd_rev -> mrd_rssi opens pilot RSSI waveform editor cleanly without nil spanSec error")
  assertTrue(hasText(rssiDrawn, "Loading.") or hasText(rssiDrawn, "Loading..") or hasText(rssiDrawn, "Loading..."), "mrd_rssi renders animated Loading... before first 0x1B packet")
  local empty1B = { 0xEA, 0xCE, 0x53, 0x1B, 0x00, 0, 36, 0, 0, 0, 20 }
  for i = #empty1B + 1, 56 do empty1B[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = empty1B }
  local rssiEmpty = settle(revApp, 1)
  assertContains(rssiEmpty, "WAITING FOR RSSI", "mrd_rssi swaps Loading... to WAITING FOR RSSI once 0x1B arrives with hasSamples=false")

  -- 5. Practice Pilot Channels (mp_tabs tab 2): scrolling NEXT across all 8 channels + LEAVE TRACK never hits nil sl (R9) and never double-beeps
  local chApp = bootMono("mp_tabs", { tab = 2, mySlot = 2, myName = "FAERRY" })
  tones = {}
  for step = 1, 10 do
    local chDrawn = captureDrawText(function() chApp.run(EVT_VIRTUAL_NEXT) end)
    if step == 5 then assertContains(chDrawn, "R6 FREE", "step 5 focuses R6 without skipping") end
    if step == 6 then assertContains(chDrawn, "R7 FREE", "step 6 scrolls to R7..R8 row cleanly") end
  end
  assertEq(#tones, 10, "mp_tabs emits exactly 1 central wheel beep per NEXT step (no double-beep, no nil sl crash)")

  -- 6. Practice Director Track (mpd_trk) matches Race Director Track UI & opcodes, and mpd_laps displays >255 laps (312L / L1450)
  local pdTrk = bootMono("mpd_trk", { mySlot = 1, myName = "OneEye", canDirect = true })
  local ptPkt = {}
  for i = 1, 56 do ptPkt[i] = 0 end
  ptPkt[1], ptPkt[2], ptPkt[3], ptPkt[4] = 0xEA, 0xCE, 0x53, 0x14
  ptPkt[5], ptPkt[6], ptPkt[7], ptPkt[9], ptPkt[11], ptPkt[13], ptPkt[16] = 4, 50, 0x20, 120, 40, 0x61, 2
  ptPkt[17], ptPkt[18], ptPkt[20], ptPkt[21] = 1, 0x17, 84, 49 -- T1 online+onTrack+SF pos 1 (at exact offset 17!)
  ptPkt[23], ptPkt[24], ptPkt[26], ptPkt[27] = 2, 0x01, 84, 50 -- T2 online off-track
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ptPkt }
  local trkLineY, nodeFillY, nodeTextY, listRectY, row1TextY, sawSepLine = nil, nil, nil, nil, nil, false
  local flagCheckers, tabFillX, tabErasePts = 0, {}, 0
  local oLn, oFl, oRc, oTx, oPt = lcd.drawLine, lcd.drawFilledRectangle, lcd.drawRectangle, lcd.drawText, lcd.drawPoint
  lcd.drawLine = function(x1, y1, x2, y2, pat, fl)
    if pat == DOTTED and y1 == y2 and x1 == 4 then trkLineY = y1 end
    if pat == SOLID and y1 == y2 and x1 == 0 and x2 >= 127 and y1 >= 21 and y1 <= 24 then sawSepLine = true end
    return oLn(x1, y1, x2, y2, pat, fl)
  end
  lcd.drawFilledRectangle = function(x, y, w, h, fl)
    if w == 15 and h == 10 then nodeFillY = y end
    if w == 2 and h == 2 and y >= 25 and y <= 28 then flagCheckers = flagCheckers + 1 end
    if y == 52 and h == 12 then tabFillX[#tabFillX + 1] = x end
    return oFl(x, y, w, h, fl)
  end
  lcd.drawRectangle = function(x, y, w, h, fl)
    if x == 0 and y >= 20 and y < 50 then listRectY = y end
    return oRc(x, y, w, h, fl)
  end
  lcd.drawPoint = function(x, y, fl)
    if y >= 52 and y <= 63 and fl == ERASE then tabErasePts = tabErasePts + 1 end
    return oPt(x, y, fl)
  end
  lcd.drawText = function(x, y, s, fl)
    if tostring(s) == "T1" and y >= 12 and y <= 18 then nodeTextY = y end
    if tostring(s) == "T1 ON" then row1TextY = y end
    return oTx(x, y, s, fl)
  end
  local ptDrawn = captureDrawText(function() pdTrk.run(0) end)
  lcd.drawLine, lcd.drawFilledRectangle, lcd.drawRectangle, lcd.drawText, lcd.drawPoint = oLn, oFl, oRc, oTx, oPt
  assertContains(ptDrawn, "T1 ON", "mpd_trk renders flush-left T1 ON row without leading asterisk")
  assertNotContains(ptDrawn, "* T1 ON", "mpd_trk removes leading asterisk before Start/Finish timer name")
  assertContains(ptDrawn, "GATES", "mpd_trk renders GATES tab without leading asterisk")
  assertContains(ptDrawn, "RULES", "mpd_trk renders RULES tab without leading asterisk")
  assertNotContains(ptDrawn, "*GATES", "mpd_trk never uses *GATES asterisk on active tab")
  assertNotContains(ptDrawn, "*RULES", "mpd_trk never uses *RULES asterisk on active tab")
  assertContains(ptDrawn, "[#1 -]", "mpd_trk renders Race-style [#1 -] pill")
  assertContains(ptDrawn, "[ + ]", "mpd_trk renders Race-style [ + ] pill")
  assertEq(trkLineY, 17, "mpd_trk dotted track line moved 1px down to y=17")
  assertEq(nodeFillY, 12, "mpd_trk gate nodes moved 1px down to y=12")
  assertEq(nodeTextY, 14, "mpd_trk gate node text T1 is vertically centered at y=14 inside y=12..21 box")
  assertEq(flagCheckers, 4, "Start/Finish timer renders 4 2x2 checkered-flag squares after ON/OFF")
  assertEq(#tabFillX, 1, "active GATES tab renders negative filled background while unfocused")
  assertTrue(tabErasePts > 10, "active GATES tab renders dashed border via M.dotBox ERASE points")
  assertFalse(sawSepLine, "mpd_trk omits horizontal separator line between track nodes and list")
  assertEq(listRectY, 23, "mpd_trk focused list border starts at y=23")
  assertEq(row1TextY, 25, "mpd_trk first row text starts at y=25 (1px top padding below y=23 border)")
  pdTrk.run(EVT_VIRTUAL_ENTER) -- enter gates list
  local gateModDrawn = captureDrawText(function() pdTrk.run(EVT_VIRTUAL_ENTER) end)
  assertContains(gateModDrawn, "T1 GATE", "mpd_trk opens Race-style T1 GATE modal")

  local pdLaps = bootMono("mpd_laps", { mySlot = 1, myName = "OneEye", canDirect = true })
  local live13 = { 0xEA, 0xCE, 0x53, 0x13, 1, 0, 0, 0, 0, 0, 1, 255 }
  for i = 13, 56 do live13[i] = 0 end
  local fnm = "FAERRY"; for i = 1, #fnm do live13[12 + i] = string.byte(fnm, i) end
  live13[19], live13[20], live13[21] = 0x91, 2, 255 -- 8-bit clamped at 255
  local fd14 = { 0xEA, 0xCE, 0x53, 0x14, 0xFD, 0, 0, 1, 1450 % 256, math.floor(1450 / 256), 1, 2 }
  for i = 13, 56 do fd14[i] = 0 end
  for i = 1, #fnm do fd14[12 + i] = string.byte(fnm, i) end
  fd14[21], fd14[22] = 1450 % 256, math.floor(1450 / 256) -- exact 16-bit 1450 laps!
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = live13 }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = fd14 }
  local chsDrawn = settle(pdLaps, 3)
  assertContains(chsDrawn, "1450L", "mpd_laps chooser hydrates exact 16-bit 1450L instead of maxing out at 255L")

  -- Enter FAERRY's laps and push extended 11-bit lap number L1450 (1450 = 1024 + 256 + 128 + 42)
  pdLaps.run(EVT_VIRTUAL_ENTER)
  local ext14 = { 0xEA, 0xCE, 0x53, 0x14, 0x41, 0x01, 0x01, 0 } -- bit6(0x40)=ext, bit0(0x01)=1024, d[6]=0x01(256)
  for i = 9, 56 do ext14[i] = 0 end
  ext14[9] = 99; ext14[17] = 0x91; ext14[18] = 42; ext14[19] = 0x64; ext14[20] = 0x04 -- bit7 of d[17]=128 + 42 = 170 + 256 + 1024 = 1450!
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ext14 }
  local extLapDrawn = settle(pdLaps, 2)
  assertContains(extLapDrawn, "L1450", "mpd_laps decodes extended 11-bit lap number L1450 (>255)")

  -- 7. Resume screen (mb_boot savedTarget): uses "Event" terminology and context-matched softkeys on failure!
  local reWifi = bootMono("mb_boot", { savedTarget = "rp" })
  nowTick = nowTick + 650
  local reWifiDrawn = captureDrawText(function() reWifi.run(0) end)
  assertContains(reWifiDrawn, "Event", "Resume screen labels row 4 Event (matching EVENTS softkey)")
  assertContains(reWifiDrawn, "WI-FI", "Phase 1 Wi-Fi failure shows WI-FI softkey")
  assertContains(reWifiDrawn, "RETRY", "Phase 1 Wi-Fi failure shows RETRY softkey instead of EVENTS")

  local reEv = bootMono("mb_boot", { savedTarget = "rp" })
  local bpOk = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 20, 0x81, 0, 0, 0 }
  for i = #bpOk + 1, 56 do bpOk[i] = 0 end
  local evNone = {}
  for i = 1, 56 do evNone[i] = 0 end
  evNone[1], evNone[2], evNone[3], evNone[4] = 0xEA, 0xCE, 0x53, 0x1C
  evNone[5] = 0x80 + 0x04; evNone[6] = 2 -- uidBound=true, slot=2, hasAct=false
  for i = 1, 6 do evNone[10 + i] = string.byte("FAERRY", i) end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpOk }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = evNone }
  settle(reEv, 2)
  nowTick = nowTick + 200
  local fbReEv
  local reEvDrawn = captureDrawText(function() fbReEv = captureStdLcdFb(function() reEv.run(0) end) end)
  assertContains(reEvDrawn, "Event", "Phase 4 check row is named Event")
  assertContains(reEvDrawn, "NONE", "Phase 4 with no active event shows NONE on Event row")
  assertContains(reEvDrawn, "EVENTS", "Phase 4 failure offers EVENTS as primary softkey")
  assertContains(reEvDrawn, "RETRY", "Phase 4 failure offers RETRY as secondary softkey")
  -- Focused primary button (0, 52, 62, 12) must also have sharp 90-degree corners at (0, 52) and (61, 63)!
  assertEq(fbReEv[52 * 128], 1, "focused softkey top-left corner (0, 52) is sharp ON")
  assertEq(fbReEv[63 * 128 + 61], 1, "focused softkey bottom-right corner (61, 63) is sharp ON")

  -- 8. Boxer RAM pruning across Practice Director (mpd_pil -> mpd_run -> mpd_trk) and Race Director (mrd_menu -> mrd_pil -> mrd_trk -> mrd_run)
  local pdNav = bootMono("mpd_run", { mySlot = 1, myName = "OneEye", canDirect = true })
  pdNav.run(EVT_VIRTUAL_NEXT); pdNav.run(EVT_VIRTUAL_NEXT) -- Current View(1) -> Track(2) -> Pilots(3)
  pdNav.run(EVT_VIRTUAL_ENTER) -- open mpd_pil
  settle(pdNav, 5)
  local pdRosPkt = { 0xEA, 0xCE, 0x53, 0x13, 0, 0x80, 0, 0, 0, 0, 2, 0 }
  for i = 13, 56 do pdRosPkt[i] = 0 end
  pdRosPkt[13], pdRosPkt[14], pdRosPkt[15], pdRosPkt[19], pdRosPkt[20] = 65, 67, 69, 0x91, 1
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = pdRosPkt }
  local pilDirDrawn = settle(pdNav, 2)
  assertContains(pilDirDrawn, "ACE", "mpd_pil hydrates pd.rCache pilot row")
  pdNav.run(EVT_VIRTUAL_EXIT) -- return to mpd_run (must prune pd.rCache!)
  settle(pdNav, 5)
  local pdLivePkt = { 0xEA, 0xCE, 0x53, 0x13, 1, 0, 0, 0, 0, 0, 1, 5 }
  for i = 13, 56 do pdLivePkt[i] = 0 end
  pdLivePkt[13], pdLivePkt[14], pdLivePkt[15], pdLivePkt[19], pdLivePkt[20], pdLivePkt[21] = 65, 67, 69, 0x91, 1, 5
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = pdLivePkt }
  settle(pdNav, 2)
  pdNav.run(EVT_VIRTUAL_NEXT) -- Current View(1) -> Track(2)
  pdNav.run(EVT_VIRTUAL_ENTER) -- open mpd_trk (must prune BOTH pd.rCache and pd.pCache!)
  local pdTrkNavDrawn = settle(pdNav, 5)
  assertContains(pdTrkNavDrawn, "TRACK GATES", "mpd_run -> mpd_trk opens Track Gates cleanly after pruning pd.rCache and pd.pCache")

  local rdHb = { 0xEA, 0xCE, 0x53, 0x11, 1, 1, 0, 0, 0, 1 }
  for i = 11, 56 do rdHb[i] = 0 end
  local rdNav = bootMono("mrd_menu", { mySlot = 1, myName = "OneEye", canDirect = true })
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = rdHb }
  rdNav.run(0) -- draw initial menu frame to populate row hitboxes/actions
  rdNav.run(EVT_VIRTUAL_NEXT); rdNav.run(EVT_VIRTUAL_ENTER) -- row 2: Track -> mrd_trk
  assertContains(settle(rdNav, 5), "TRACK GATES", "mrd_menu -> mrd_trk opens cleanly")
  rdNav.run(EVT_VIRTUAL_EXIT)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = rdHb }
  settle(rdNav, 5)
  rdNav.run(EVT_VIRTUAL_NEXT); rdNav.run(EVT_VIRTUAL_NEXT); rdNav.run(EVT_VIRTUAL_ENTER) -- row 3: Run -> mrd_run
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = rdHb }
  assertContains(settle(rdNav, 5), "RUN (H1)", "mrd_menu -> mrd_run opens cleanly after Track")

  -- 9. Pilot Roster By-Name filter (mpd_pil & mrd_pil -> mb_kb with >4.2s typing delay -> ENTER -> filtered roster -> EXIT without nil compare!)
  do
    -- Practice Director: mpd_run -> Pilots (mpd_pil) -> Filter -> By Name... (mb_kb) -> 8s typing -> top-right ENTER -> EXIT to mpd_run
    local pdFlt = bootMono("mpd_run", { mySlot = 1, myName = "OneEye", canDirect = true })
    pdFlt.run(0)
    pdFlt.run(EVT_VIRTUAL_NEXT); pdFlt.run(EVT_VIRTUAL_NEXT) -- Current View(1) -> Track(2) -> Pilots(3)
    pdFlt.run(EVT_VIRTUAL_ENTER) -- open mpd_pil
    settle(pdFlt, 5)
    pdFlt.run(EVT_VIRTUAL_ENTER) -- open FILTER PILOTS modal
    pdFlt.run(EVT_VIRTUAL_NEXT); pdFlt.run(EVT_VIRTUAL_NEXT) -- All Pilots(1) -> Checked In(2) -> By Name...(3)
    pdFlt.run(EVT_VIRTUAL_ENTER) -- open mb_kb (mode = "prac_roster")
    local kbPdDrawn = settle(pdFlt, 5)
    assertContains(kbPdDrawn, "ENTER", "mpd_pil By Name... opens mb_kb with top-right ENTER key")

    -- Simulate taking 8.0 seconds (800 ticks > 420-tick online threshold!) to type "fae" on mb_kb
    nowTick = nowTick + 800
    txLog = {}
    -- Key 14='f', Key 11='a', Key 3='e', Key 34='ENTER'
    local function stepKb(app, cur, tgt)
      for _ = 1, (tgt - cur) % 34 do app.run(EVT_VIRTUAL_NEXT) end
      app.run(EVT_VIRTUAL_ENTER)
      return tgt
    end
    local k = 1
    k = stepKb(pdFlt, k, 14) -- 'f'
    k = stepKb(pdFlt, k, 11) -- 'a'
    k = stepKb(pdFlt, k, 3)  -- 'e'
    stepKb(pdFlt, k, 34)     -- top-right 'ENTER' -> sends 0x2E ("fae") and returns to mpd_pil!

    local sent2ESeq, sent2EStr = nil, nil
    for _, f in ipairs(txLog) do
      if f.cmd == 0x2D and f.data and f.data[6] == 0x2E then
        sent2ESeq = f.data[5]
        sent2EStr = string.char(f.data[9] or 0, f.data[10] or 0, f.data[11] or 0)
      end
    end
    assertEq(sent2EStr, "fae", "mb_kb must transmit 0x2E PRAC_SET_ROSTER_FILTER even after >4.2s typing on keyboard")

    local afterKbPd = settle(pdFlt, 5)
    assertContains(afterKbPd, "Filter: fae", "mpd_pil displays active name filter 'Filter: fae'")
    -- Push a stale un-ACKed pre-filter 0x13 packet (ackSeq=0 ~= sent2ESeq): must NOT populate unfiltered pilot ACE!
    local stale13 = { 0xEA, 0xCE, 0x53, 0x13, 0, 0x80, 0, 0, 0, 0, 2, 0 }
    for i = 13, 56 do stale13[i] = 0 end
    stale13[13], stale13[14], stale13[15], stale13[19], stale13[20] = 65, 67, 69, 0x91, 1 -- ACE
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = stale13 }
    local staleDrawn = settle(pdFlt, 1)
    assertNotContains(staleDrawn, "ACE", "mpd_pil ignores stale pre-ACK unfiltered 0x13 roster frames while 0x2E is in flight")
    -- Now push the post-filter ACKed 0x13 packet (d[9] = sent2ESeq) containing FAERRY!
    local ack13 = { 0xEA, 0xCE, 0x53, 0x13, 0, 0x80, 0, 0, sent2ESeq or 1, 0, 1, 0 }
    for i = 13, 56 do ack13[i] = 0 end
    local fnm2 = "FAERRY"; for i = 1, #fnm2 do ack13[12 + i] = string.byte(fnm2, i) end
    ack13[19], ack13[20] = 0x92, 2
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ack13 }
    local fltPdDrawn = settle(pdFlt, 2)
    assertContains(fltPdDrawn, "FAERRY", "mpd_pil renders filtered pilot FAERRY once 0x2E is ACKed")

    -- Press EXIT from mpd_pil back to mpd_run: must NEVER throw 'attempt to compare number with nil'!
    nowTick = nowTick + 140 -- expire 'Flt:fae' header toast
    pdFlt.run(EVT_VIRTUAL_EXIT)
    local backPdMenu = settle(pdFlt, 5)
    assertContains(backPdMenu, "PRACTICE DIR", "Exiting mpd_pil after keyboard filter returns cleanly to mpd_run without nil compare crash")
    assertContains(backPdMenu, "Track", "mpd_run main menu rows render cleanly after exiting mpd_pil")

    -- Race Director: mrd_menu -> Pilots (mrd_pil) -> Filter -> By Name... (mb_kb) -> 8s typing -> ENTER -> EXIT to mrd_menu
    local rdFlt = bootMono("mrd_menu", { mySlot = 1, myName = "OneEye", canDirect = true })
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = rdHb }
    rdFlt.run(0)
    rdFlt.run(EVT_VIRTUAL_NEXT); rdFlt.run(EVT_VIRTUAL_NEXT) -- Current View(1) -> Track(2) -> Pilots(3)
    rdFlt.run(EVT_VIRTUAL_ENTER) -- open mrd_pil
    settle(rdFlt, 5)
    rdFlt.run(EVT_VIRTUAL_ENTER) -- open FILTER PILOTS modal
    for _ = 1, 4 do rdFlt.run(EVT_VIRTUAL_NEXT) end -- All(1)->In(2)->Free(3)->Out(4)->By Name...(5)
    rdFlt.run(EVT_VIRTUAL_ENTER) -- open mb_kb (mode = "race_roster")
    settle(rdFlt, 5)
    nowTick = nowTick + 800
    txLog = {}
    k = 1
    k = stepKb(rdFlt, k, 9)  -- 'o'
    k = stepKb(rdFlt, k, 26) -- 'n'
    k = stepKb(rdFlt, k, 3)  -- 'e'
    stepKb(rdFlt, k, 34)     -- top-right 'ENTER' -> sends 0x1E ("one") and returns to mrd_pil!

    local sent1EStr = nil
    for _, f in ipairs(txLog) do
      if f.cmd == 0x2D and f.data and f.data[6] == 0x1E then
        sent1EStr = string.char(f.data[9] or 0, f.data[10] or 0, f.data[11] or 0)
      end
    end
    assertEq(sent1EStr, "one", "mb_kb must transmit 0x1E RACE_SET_ROSTER_FILTER even after >4.2s typing on keyboard")
    local afterKbRd = settle(rdFlt, 5)
    assertContains(afterKbRd, "Filter: one", "mrd_pil displays active name filter 'Filter: one'")
    nowTick = nowTick + 140 -- expire 'Flt:one' header toast
    rdFlt.run(EVT_VIRTUAL_EXIT)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = rdHb }
    local backRdMenu = settle(rdFlt, 5)
    assertContains(backRdMenu, "RACE DIRECTOR", "Exiting mrd_pil after keyboard filter returns cleanly to mrd_menu without nil compare crash")

    -- Comma-separated /LOGS/slaprf_dir_sw.txt ("SC DN,OFF" written by Color/Simulator) must parse cleanly into swStart="SC DN", swEstop="OFF"
    -- and render "SC" + down-arrow icon (never literal "SC DN,OFF")!
    __HOST_SD_FILES["/LOGS/slaprf_dir_sw.txt"] = "SC DN,OFF"
    local swCfg = bootMono("mrd_cfg", { tab = 10, mySlot = 1, myName = "OneEye", canDirect = true })
    local swDrawn = settle(swCfg, 2)
    assertContains(swDrawn, "SC", "mrd_cfg parses comma-separated 'SC DN,OFF' and renders 'SC' switch name with down-arrow glyph")
    assertContains(swDrawn, "OFF", "mrd_cfg renders 'OFF' on E-Stop row")
    assertNotContains(swDrawn, "SC DN,OFF", "mrd_cfg must never render raw unparsed 'SC DN,OFF'")

    -- Hold ENT to delete lap (mp_tabs & mpd_laps): physical EdgeTX key-break emits trailing EVT_VIRTUAL_ENTER
    -- when the user lifts their finger after EVT_VIRTUAL_ENTER_LONG. SlapRF.lua must call killEvents() AND
    -- swallow that trailing release EVT_VIRTUAL_ENTER so DELETE LAP? stays open until user confirms or exits!
    killedEventsLog = {}
    local ppDel = bootMono("mp_tabs", { tab = 3, mySlot = 2, myName = "FAERRY" })
    local hLap = { 0xEA, 0xCE, 0x53, 0x16, 0x81, 0, 1, 0 }
    hLap[9], hLap[10], hLap[11], hLap[12], hLap[13], hLap[14] = 77, 0, 1, 0x01, 0x67, 0x05 -- scratched L1
    for i = 15, 56 do hLap[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = hLap }
    settle(ppDel, 2)
    local openDelDrawn = captureDrawText(function() ppDel.run(EVT_VIRTUAL_ENTER_LONG) end)
    assertContains(openDelDrawn, "DELETE LAP?", "Hold ENT opens DELETE LAP? modal in mp_tabs")
    assertTrue(#killedEventsLog >= 1 and killedEventsLog[#killedEventsLog] == EVT_VIRTUAL_ENTER_LONG, "SlapRF.lua calls killEvents(EVT_VIRTUAL_ENTER_LONG)")
    -- Simulate physical finger release 250ms (25 ticks) later emitting trailing EVT_VIRTUAL_ENTER: modal MUST remain open!
    nowTick = nowTick + 25
    local afterRelDrawn = captureDrawText(function() ppDel.run(EVT_VIRTUAL_ENTER) end)
    assertContains(afterRelDrawn, "DELETE LAP?", "DELETE LAP? modal must NOT disappear on finger-release EVT_VIRTUAL_ENTER")
    -- Rolling NEXT to DELETE and pressing ENT confirms deletion (0x4F) immediately!
    txLog = {}
    ppDel.run(EVT_VIRTUAL_NEXT)
    ppDel.run(EVT_VIRTUAL_ENTER)
    local sent4F = false
    for _, f in ipairs(txLog) do if f.cmd == 0x2D and f.data and f.data[6] == 0x4F and f.data[7] == 77 then sent4F = true end end
    assertTrue(sent4F, "Rolling to DELETE and pressing ENT after finger release sends 0x4F PILOT_DELETE_LAP")

    -- Also verify Practice Director Laps (mpd_laps) keeps DELETE LAP? open across finger-release EVT_VIRTUAL_ENTER!
    local pdDel = bootMono("mpd_laps", { slot = 2, name = "FAERRY", mySlot = 1, myName = "OneEye", canDirect = true })
    local dLap = { 0xEA, 0xCE, 0x53, 0x14, 0, 0, 1, 0 }
    for i = 9, 56 do dLap[i] = 0 end
    dLap[9], dLap[18], dLap[19], dLap[20] = 88, 0x81, 0x64, 0x04 -- scratched L1 (id=88, nb bit 0x80 = scratched)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dLap }
    settle(pdDel, 2)
    pdDel.run(EVT_VIRTUAL_ENTER_LONG)
    nowTick = nowTick + 30
    local pdAfterRel = captureDrawText(function() pdDel.run(EVT_VIRTUAL_ENTER) end)
    assertContains(pdAfterRel, "DELETE LAP?", "mpd_laps DELETE LAP? modal stays open across finger-release EVT_VIRTUAL_ENTER")

    -- 10. Full 16-char pilot names in Practice/Race Director rosters (mpd_pil & mrd_pil),
    --     5-row Pilot Laps + scrollbar in mpd_laps, and server-hydrated pilot callsign in m_sig title bar!
    local pdWide = bootMono("mpd_pil", { tab = 3, mySlot = 1, myName = "OneEye", canDirect = true })
    local w13 = { 0xEA, 0xCE, 0x53, 0x13, 0x08, 0x80, 0, 0, 0, 0, 1, 0 } -- bit 0x08 = wide 2-pilot 16-char roster
    for i = 13, 56 do w13[i] = 0 end
    local longNm = "CaptainAmerica"
    for i = 1, #longNm do w13[12 + i] = string.byte(longNm, i) end
    w13[13 + 16], w13[13 + 17] = 0x93, 3 -- R3 checked-in, slot 3
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = w13 }
    local pdWideDrawn = settle(pdWide, 2)
    assertContains(pdWideDrawn, "CaptainAmerica", "mpd_pil renders full 14-char callsign CaptainAmerica without 6-char truncation")

    local rdWide = bootMono("mrd_pil", { tab = 5, mySlot = 1, myName = "OneEye", canDirect = true })
    local w12 = { 0xEA, 0xCE, 0x53, 0x12, 0x48, 0x80, 1, 1, 0, 0 } -- 0x40|0x08 = wide 2-pilot 16-char race roster
    for i = 11, 56 do w12[i] = 0 end
    for i = 1, #longNm do w12[10 + i] = string.byte(longNm, i) end
    w12[11 + 16], w12[11 + 17], w12[11 + 18] = 0x14, 3, 1 -- R4 IN, slot 3
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = w12 }
    local rdWideDrawn = settle(rdWide, 2)
    assertContains(rdWideDrawn, "CaptainAmerica", "mrd_pil renders full 14-char callsign CaptainAmerica alongside R4 IN tag")

    -- mpd_laps pilot detail: 5 visible rows (y=12..52) + proportional scrollbar when tot > 5!
    local pd5 = bootMono("mpd_laps", { slot = 3, name = "CaptainAmerica", mySlot = 1, myName = "OneEye", canDirect = true })
    local h16 = { 0xEA, 0xCE, 0x53, 0x16, 0x85, 0, 12, 0 } -- count=5, totLaps=12 (> 5 triggers scrollbar!)
    for i = 9, 56 do h16[i] = 0 end
    for r = 1, 5 do
      local b = 9 + (r - 1) * 6
      h16[b], h16[b + 2], h16[b + 3], h16[b + 4], h16[b + 5] = r, 13 - r, (r == 2 and 2 or 0), 0x40, 0x05
    end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h16 }
    local sbLineCalled = false
    local origLine = lcd.drawLine
    lcd.drawLine = function(x1, y1, x2, y2, pat, fl)
      if x1 == 126 and x2 == 126 and y1 == 12 and y2 == 61 and pat == DOTTED then sbLineCalled = true end
      return origLine(x1, y1, x2, y2, pat, fl)
    end
    local pd5Drawn = settle(pd5, 2)
    lcd.drawLine = origLine
    assertContains(pd5Drawn, "CaptainAmerica", "mpd_laps header renders 14-char pilot name")
    assertContains(pd5Drawn, "12L", "mpd_laps header renders total lap count 12L")
    assertContains(pd5Drawn, "L8", "mpd_laps renders 5th visible lap row (L8 at y=52, eliminating wasted bottom space)")
    assertContains(pd5Drawn, "PB", "mpd_laps renders PB indicator on fastest lap")
    assertTrue(sbLineCalled, "mpd_laps draws vertical scrollbar at x=126, y=12..61 when pilot has >5 laps")

    -- m_sig with empty local caches hydrates full pilot callsign via 0x1D (0x1F d[12]==0xFD) and renders it in title bar!
    local sigApp = bootMono("m_sig", { isRace = false, retPage = "mpd_run", mySlot = 1, myName = "OneEye", canDirect = true })
    local sig1F = { 0xEA, 0xCE, 0x53, 0x1F, 0, 0x19, 0x01, 10, 0, 36, 26, 11, 5, 0x92 } -- 1 pilot, gateOn, solo, T1, slot=5, R2
    for i = 15, 56 do sig1F[i] = 0 end
    local sigNm = { 0xEA, 0xCE, 0x53, 0x1F, 0, 0x01, 0, 0, 0, 0, 0, 0xFD, 5 } -- d[12]=0xFD names sub-page, slot=5
    local sn = "NightHawk"; for i = 1, #sn do sigNm[13 + i] = string.byte(sn, i) end
    for i = #sigNm + 1, 56 do sigNm[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = sig1F }
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = sigNm }
    local sigHdrDrawn = settle(sigApp, 2)
    assertContains(sigHdrDrawn, "T1 R2 NightHawk", "m_sig title bar shows pilot callsign 'T1 R2 NightHawk' even without pre-warmed caches")
  end

  playTone = origTone
end)

test("CONTROLS LOCKED [CLOSE]/[UNLOCK] override across Pilot & Director + Row 1 Current View [DIR]/[PILOT] switcher across all 4 menus", function()
  local swVals = { ch5 = -1024, sim_unlock = -1024 }
  withMonoEnv(swVals, function()
    -- 1. Practice Pilot (mp_run) while Track Simulator is flying (simFly=true, ch5=-1024) + Current View PILOT <-> DIR
    local pp = bootMono("mp_run", { mySlot = 1, myName = "OneEye", canDirect = true })
    local function pushPp(simFlyOn)
      local d = { 0xEA, 0xCE, 0x53, 0x15, 0x03, 1, (simFlyOn and 0x80 or 0) + 0x11, 1, 0, 1 }
      for i = 11, 56 do d[i] = 0 end
      local nm = "OneEye"; for i = 1, #nm do d[10 + i] = string.byte(nm, i) end
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    end
    pushPp(true)
    local ppLockedMenu = settle(pp, 2)
    assertContains(ppLockedMenu, "Current View", "mp_run Row 1 displays Current View when canDirect=true")
    assertContains(ppLockedMenu, "PILOT", "mp_run Current View value box shows PILOT")

    -- Any key press while simFly=true opens CONTROLS LOCKED with [CLOSE] and [UNLOCK]!
    local pop1 = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(pop1, "CONTROLS LOCKED", "pressing ENTER while simFly=true opens CONTROLS LOCKED popup")
    assertContains(pop1, "CLOSE", "CONTROLS LOCKED popup shows CLOSE button")
    assertContains(pop1, "UNLOCK", "CONTROLS LOCKED popup shows UNLOCK button")

    -- Pressing ENTER on default-focused CLOSE closes popup while keeping flight lock active
    local afterClose = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER) end)
    assertNotContains(afterClose, "CONTROLS LOCKED", "CLOSE dismisses CONTROLS LOCKED popup")
    local reopen = captureDrawText(function() pp.run(EVT_VIRTUAL_NEXT) end)
    assertContains(reopen, "CONTROLS LOCKED", "controls remain locked after choosing CLOSE")

    -- Roll NEXT (clamped at UNLOCK even after extra NEXTs!) and press ENTER -> unlocks controls!
    pp.run(EVT_VIRTUAL_NEXT); pp.run(EVT_VIRTUAL_NEXT); pp.run(EVT_VIRTUAL_NEXT)
    local unlocked = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER) end)
    assertNotContains(unlocked, "CONTROLS LOCKED", "UNLOCK closes popup")
    assertContains(unlocked, "Controls Unlocked", "UNLOCK shows Controls Unlocked header toast")

    -- Now unlocked while simFly is STILL true: test Current View edit -> RTN cancel -> unchanged ENT -> toggle DIR & ENT switch!
    nowTick = nowTick + 150 -- expire toast
    pp.run(EVT_VIRTUAL_ENTER) -- enter Current View edit
    local togDir = captureDrawText(function() pp.run(EVT_VIRTUAL_NEXT) end)
    assertContains(togDir, "DIR", "jog wheel toggles Current View box to DIR")
    local canceled = captureDrawText(function() pp.run(EVT_VIRTUAL_EXIT) end)
    assertContains(canceled, "PILOT", "RTN cancels Current View edit back to PILOT without exiting menu")
    assertContains(canceled, "PRACTICE PILOT", "RTN inside Current View stays on PRACTICE PILOT menu")

    pp.run(EVT_VIRTUAL_ENTER) -- enter Current View edit again
    local stayPilot = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER) end) -- confirm unchanged PILOT
    assertContains(stayPilot, "PRACTICE PILOT", "confirming unchanged Current View exits edit and stays on current view")

    pp.run(EVT_VIRTUAL_ENTER); pp.run(EVT_VIRTUAL_NEXT); pp.run(EVT_VIRTUAL_ENTER) -- switch PILOT -> DIR (mpd_run)!
    local pdScreen = settle(pp, 5)
    assertContains(pdScreen, "PRACTICE DIR", "Current View PILOT -> DIR switches to Practice Director (mpd_run)")
    assertContains(pdScreen, "Current View", "mpd_run Row 1 displays Current View")
    assertContains(pdScreen, "DIR", "mpd_run Current View value box shows DIR")

    -- Test physical CH5 > 150 arm lock + UNLOCK override in Practice Director Run (mpd_run tab 1)!
    swVals.ch5 = 1024
    pp.run(EVT_VIRTUAL_NEXT); pp.run(EVT_VIRTUAL_NEXT); pp.run(EVT_VIRTUAL_NEXT) -- Row 4: Run
    pp.run(EVT_VIRTUAL_ENTER)
    txLog = {}
    local dirLock = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER) end) -- press START while CH5 armed
    assertContains(dirLock, "CONTROLS LOCKED", "armed Director command opens unified CONTROLS LOCKED popup")
    assertContains(dirLock, "UNLOCK", "Director CONTROLS LOCKED popup offers UNLOCK")
    for _, f in ipairs(txLog) do assertFalse(f.data and f.data[6] == 0x20, "locked START must not transmit 0x20 before UNLOCK") end

    -- Select UNLOCK -> press START again while CH5=1024 -> transmits 0x20!
    pp.run(EVT_VIRTUAL_NEXT); pp.run(EVT_VIRTUAL_ENTER)
    txLog = {}
    pp.run(EVT_VIRTUAL_ENTER)
    local sentStart = false
    for _, f in ipairs(txLog) do if f.data and f.data[6] == 0x20 then sentStart = true end end
    assertTrue(sentStart, "after clicking UNLOCK, Director START command transmits 0x20 even while CH5 remains armed")

    -- Disarming CH5 auto-resets S.armOv so subsequent re-arming locks controls again!
    local ack13 = { 0xEA, 0xCE, 0x53, 0x13, 0x01, 0, 0, 0, txLog[#txLog].data[5] or 1, 0, 0, 0 }
    for i = 13, 56 do ack13[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ack13 }
    swVals.ch5 = -1024
    settle(pp, 2) -- disarm observed -> S.armOv auto-cleared!
    swVals.ch5 = 1024
    local relocked = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(relocked, "CONTROLS LOCKED", "disarming and re-arming CH5 re-engages CONTROLS LOCKED safety modal")
    pp.run(EVT_VIRTUAL_EXIT) -- close popup
    swVals.ch5 = -1024

    -- Switch Practice Director back to Practice Pilot via mpd_run Row 1 Current View [DIR -> PILOT], and verify simFly lock + unlock -> disarm reset!
    pp.run(EVT_VIRTUAL_EXIT) -- exit Run tab back to mpd_run main menu (Row 1 = Current View)
    pp.run(EVT_VIRTUAL_ENTER); pp.run(EVT_VIRTUAL_PREV); pp.run(EVT_VIRTUAL_ENTER)
    local backPp = settle(pp, 5)
    assertContains(backPp, "PRACTICE PILOT", "mpd_run Row 1 Current View DIR -> PILOT switches back to Practice Pilot")
    pushPp(true)  -- sim still flying; prior CH5 disarm cleared U[14], so unlock simFly once more
    settle(pp, 1)
    pp.run(EVT_VIRTUAL_ENTER); pp.run(EVT_VIRTUAL_NEXT); pp.run(EVT_VIRTUAL_ENTER) -- UNLOCK simFly
    pushPp(false) -- simulated flight lands -> auto-resets simFly unlock!
    settle(pp, 2)
    pushPp(true)  -- next simulated pack launches -> re-locked!
    settle(pp, 1)
    local relockSim = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(relockSim, "CONTROLS LOCKED", "landing and launching a new simulated pack re-engages CONTROLS LOCKED")
  end)
end)

test("mrd_rssi focusable Chart -> Move/Scratch/Delete modal + ADD XING, mp_run pilot-name header, and m_spec 6-pilot multi-band drill-in", function()
  local swVals = { ch5 = -1024, sim_unlock = -1024 }
  withMonoEnv(swVals, function()
    -- 1) mp_run My Practice (tab=1) displays full 14-char pilot callsign from 0xFD instead of MY PRACTICE
    local pp = bootMono("mp_run", { tab = 1, mySlot = 1, myName = "Captain", canDirect = false })
    local d15 = { 0xEA, 0xCE, 0x53, 0x15, 0x03, 1, 0x11, 1, 0, 1 }
    for i = 11, 56 do d15[i] = 0 end
    local shortNm = "Captain"; for i = 1, #shortNm do d15[10 + i] = string.byte(shortNm, i) end
    d15[18] = 14; d15[19] = 85; d15[20] = 4; d15[21] = 20; d15[22] = 4; d15[25] = 0xFD; d15[40] = 14; d15[41] = 0
    local fullNm = "CaptainAmerica"; for i = 1, #fullNm do d15[41 + i] = string.byte(fullNm, i) end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d15 }
    local ppHdr = settle(pp, 2)
    assertContains(ppHdr, "CaptainAmerica", "mp_run My Practice title bar renders full 14-char pilot callsign")
    assertNotContains(ppHdr, "MY PRACTICE", "mp_run replaces generic MY PRACTICE title with pilot callsign")

    -- 2) mrd_rssi focusable Chart -> focus-only border -> enter chart (border & button hide, ENTER: Modify, single line + 2x2 side handles) -> Move/Scratch/Delete + ADD CROSSING
    local rsApp = bootMono("mrd_rssi", { mySlot = 1, myName = "FAERRY", canDirect = true })
    local function pushWave(b1, b2, scr2, ack)
      local w = { 0xEA, 0xCE, 0x53, 0x1B, 0x08, ack or 0, 36, 1, 0, 0, 20, 0x80 + b1, (scr2 and 0x40 or 0) + b2, 0, 0, 0, 0x10 }
      for i = 18, 56 do w[i] = 0x44 end
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = w }
    end
    local function captureRssiPrim(fn)
      local rects, fills, vlines, txts, plusX, negBoxX = {}, {}, {}, {}, nil, nil
      local oR, oF, oL, oT = lcd.drawRectangle, lcd.drawFilledRectangle, lcd.drawLine, lcd.drawText
      lcd.drawRectangle = function(x, y, w, h, fl) rects[#rects + 1] = { x = x, y = y, w = w, h = h, fl = fl }; return oR(x, y, w, h, fl) end
      lcd.drawFilledRectangle = function(x, y, w, h, fl)
        fills[#fills + 1] = { x = x, y = y, w = w, h = h, fl = fl }
        if y == 11 and h == 10 and fl == (FORCE or 0) then negBoxX = x end
        return oF(x, y, w, h, fl)
      end
      lcd.drawLine = function(x1, y1, x2, y2, pat, fl)
        if x1 == x2 and y1 == 21 and y2 == 49 then vlines[#vlines + 1] = x1 end
        return oL(x1, y1, x2, y2, pat, fl)
      end
      lcd.drawText = function(x, y, s, fl)
        txts[#txts + 1] = tostring(s or "")
        if s == "+" and y == 13 then plusX = x end
        return oT(x, y, s, fl)
      end
      fn()
      lcd.drawRectangle, lcd.drawFilledRectangle, lcd.drawLine, lcd.drawText = oR, oF, oL, oT
      local chartBorders, sideEars, btnHandles, negHandles, hBoxW, hTxtDx = 0, {}, 0, 0, nil, nil
      local hBoxX, hTxtX
      for _, r in ipairs(rects) do
        if r.y == 10 and r.w >= 120 then chartBorders = chartBorders + 1 end
        if r.y == 11 and r.h == 10 and r.fl == SOLID then
          btnHandles = btnHandles + 1
          if not hBoxW then hBoxW, hBoxX = r.w, r.x end
        end
      end
      for _, f in ipairs(fills) do
        if f.w == 2 and f.h == 2 and f.y == 15 then sideEars[#sideEars + 1] = f.x end
        if f.y == 11 and f.h == 10 and f.fl == (FORCE or 0) then negHandles = negHandles + 1 end
      end
      return txts, chartBorders, sideEars, vlines, btnHandles, negHandles, plusX, negBoxX, hBoxW, hBoxX
    end
    pushWave(8, 22, false, 0)
    settle(rsApp, 1)
    local topDrawn, topBorders, topEars, _, topBtnH, topNegH, _, _, firstHBoxW = captureRssiPrim(function() rsApp.run(0) end)
    assertEq(firstHBoxW, 10, "4px glyph handle H uses 10px even box width (1px border + 2px pad + 4px glyph + 2px pad + 1px border)")
    assertContains(topDrawn, "ADD CROSSING", "bottom softkey is ADD CROSSING")
    assertNotContains(topDrawn, "ADD XING", "shortened ADD XING label replaced by ADD CROSSING")
    assertNotContains(topDrawn, "ADD/PK", "legacy overloaded ADD/PK button removed")
    assertEq(topBorders, 1, "chart draws focus border when chart is focused at top-level")
    assertEq(#topEars, 0, "unentered chart has no 2x2 selection side handles on crossings")
    assertEq(topBtnH, 2, "unselected crossings draw outlined button-style drag handles")
    assertEq(topNegH, 0, "unselected crossings are never drawn in negative color")

    -- Scrolling focus from Chart to ADD CROSSING hides the chart border completely
    local btnFocDrawn, btnFocBorders = captureRssiPrim(function() rsApp.run(EVT_VIRTUAL_NEXT) end)
    assertContains(btnFocDrawn, "ADD CROSSING", "ADD CROSSING remains visible when focused")
    assertEq(btnFocBorders, 0, "chart has no border when unfocused")
    rsApp.run(EVT_VIRTUAL_PREV) -- move focus back to Chart

    -- ENT enters Chart -> border disappears, bottom button disappears, ENTER: Modify shows at bottom, and ONLY the selected crossing becomes negative (no 2x2 side wings)!
    local ch1, ch1Borders, ch1Ears, ch1Lines, ch1BtnH, ch1NegH = captureRssiPrim(function() rsApp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(ch1, "HS (1/2)", "entering chart focuses first visible crossing HS with bottom hint")
    assertContains(ch1, "ENTER: Modify", "entering chart shows ENTER: Modify help text at bottom")
    assertNotContains(ch1, "ADD CROSSING", "entering chart hides ADD CROSSING button at bottom")
    assertEq(ch1Borders, 0, "entering chart hides chart border")
    assertEq(#ch1Lines, 2, "2 markers draw exactly 2 single vertical crossing lines (no double line on selected crossing)")
    assertEq(ch1BtnH, 1, "unselected L1 crossing remains an outlined button handle")
    assertEq(ch1NegH, 1, "only the selected HS crossing drag handle is drawn in negative color")
    assertEq(#ch1Ears, 0, "selected crossing drag handle has no 2x2 side wings")

    local ch2, _, ch2Ears, ch2Lines, ch2BtnH, ch2NegH = captureRssiPrim(function() rsApp.run(EVT_VIRTUAL_NEXT) end)
    assertContains(ch2, "L1 (2/2)", "jog wheel inside chart scrolls to second crossing L1")
    assertContains(ch2, "ENTER: Modify", "bottom help text stays ENTER: Modify while scrolling crossings")
    assertEq(#ch2Lines, 2, "still draws single vertical line per crossing")
    assertEq(ch2BtnH, 1, "HS returns to outlined button handle when deselected")
    assertEq(ch2NegH, 1, "L1 becomes negative drag handle when selected")
    assertEq(#ch2Ears, 0, "selected L1 crossing drag handle has no 2x2 side wings")

    -- ENT on L1 opens modal with Move, Scratch, Delete (and hides ENTER: Modify behind modal)
    local mdDrawn = captureDrawText(function() rsApp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(mdDrawn, "CROSSING L1", "crossing action modal title")
    assertContains(mdDrawn, "Move", "modal option 1: Move")
    assertContains(mdDrawn, "Scratch", "modal option 2: Scratch")
    assertContains(mdDrawn, "Delete", "modal option 3: Delete")
    assertNotContains(mdDrawn, "ENTER: Modify", "ENTER: Modify hidden while crossing modal is open")

    -- Select Move -> verify every single jog-wheel click moves L1 by 1 exact pixel (52 -> 63 across 11 clicks, zero skipped pixels) -> ENT commits 0x1B op=5 with fine 0..408 pos!
    local _, _, _, mvStartLines = captureRssiPrim(function() rsApp.run(EVT_VIRTUAL_ENTER) end)
    local startPx = mvStartLines[2]
    assertEq(startPx, 52, "L1 starts at pixel 52 (bin 22)")
    for step = 1, 11 do
      local _, _, _, stepLines = captureRssiPrim(function() rsApp.run(EVT_VIRTUAL_NEXT) end)
      assertEq(stepLines[2], startPx + step, "Move step " .. step .. " advances 1 exact pixel without skipping")
    end
    txLog = {}
    local afterMv = captureDrawText(function() rsApp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(afterMv, "L1 (2/2)", "committing Move returns to chart entered state")
    local sawOp5 = false
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 0x1B and bit32.rshift(f.data[7] or 0, 4) == 5 and f.data[8] == 1 and f.data[9] == 26 and ((f.data[10] or 0) + (f.data[11] or 0) * 256) == 202 then
        sawOp5 = true
      end
    end
    assertTrue(sawOp5, "Move sends 0x1B op=5 with crossing ord=1, bin=26, and fine pos408=202")
    pushWave(8, 26, false, txLog[#txLog].data[5])
    settle(rsApp, 1)

    -- Open modal again -> select Scratch -> sends 0x1A (arg1 = 0x80 + 1) and stays in chart entered state!
    rsApp.run(EVT_VIRTUAL_ENTER)
    rsApp.run(EVT_VIRTUAL_NEXT) -- Scratch
    txLog = {}
    local afterScr = captureDrawText(function() rsApp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(afterScr, "L1 (2/2)", "Scratch stays in chart entered state")
    local sawScr = false
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 0x1A and f.data[7] == 1 and f.data[8] == 0x81 then sawScr = true end
    end
    assertTrue(sawScr, "Scratch sends 0x1A with 0x80|ord")
    pushWave(8, 26, true, txLog[#txLog].data[5])
    settle(rsApp, 1)
    -- Scroll back to HS so scratched X is unselected -> verify scratched X still keeps its solid button box!
    local scrChkTxt, _, scrEars, _, scrBtnH, scrNegH = captureRssiPrim(function() rsApp.run(EVT_VIRTUAL_PREV) end)
    assertContains(scrChkTxt, "X", "scratched crossing renders X label")
    assertEq(scrBtnH, 1, "unselected scratched X handle keeps its solid button outline box")
    assertEq(scrNegH, 1, "selected HS handle is negative")
    assertEq(#scrEars, 0, "no side wings drawn")
    rsApp.run(EVT_VIRTUAL_NEXT) -- return selection to scratched crossing (ord=1) before deleting it

    -- Open modal again -> select Delete -> sends 0x1B op=3 and stays in chart entered state on remaining HS!
    rsApp.run(EVT_VIRTUAL_ENTER)
    rsApp.run(EVT_VIRTUAL_NEXT); rsApp.run(EVT_VIRTUAL_NEXT) -- Delete
    txLog = {}
    rsApp.run(EVT_VIRTUAL_ENTER)
    local sawDel = false
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 0x1B and bit32.rshift(f.data[7] or 0, 4) == 3 and f.data[8] == 1 then sawDel = true end
    end
    assertTrue(sawDel, "Delete sends 0x1B op=3 for crossing ord=1")

    -- RTN exits chart entered back to top-level; NEXT focuses ADD CROSSING; ENT places + at bin 26; NEXTx2 -> 28; ENT commits op=4 and enters chart entered!
    rsApp.run(EVT_VIRTUAL_EXIT)
    rsApp.run(EVT_VIRTUAL_NEXT) -- focus ADD CROSSING
    local addModeDrawn, addBorders, addEars, addStartLines, addBtnH, addNegH, plusX, negBoxX = captureRssiPrim(function() rsApp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(addModeDrawn, "ADD: ROLL", "clicking ADD CROSSING immediately enters centered crossing move mode")
    assertContains(addModeDrawn, "ENTER: Save", "ADD CROSSING placement mode shows ENTER: Save at bottom without buttons")
    assertNotContains(addModeDrawn, "ADD CROSSING", "ADD CROSSING softkey button is hidden while placing crossing")
    assertEq(addBorders, 0, "ADD CROSSING placement mode has no chart border")
    assertEq(#addEars, 0, "new + crossing drag handle has no 2x2 side wings")
    assertEq(addBtnH, 2, "existing crossings stay outlined button handles while adding +")
    assertEq(addNegH, 1, "new + crossing drag handle is negative")
    assertEq(plusX, (negBoxX or 0) + 2, "+ glyph (5px wide) starts at bx+2 for exact 2px left/right padding inside 9px handle")
    local addPx0 = addStartLines[#addStartLines]
    for step = 1, 5 do
      local _, _, _, addStepLines = captureRssiPrim(function() rsApp.run(EVT_VIRTUAL_NEXT) end)
      assertEq(addStepLines[#addStepLines], addPx0 + step, "ADD CROSSING step " .. step .. " advances 1 exact pixel without skipping")
    end
    txLog = {}
    rsApp.run(EVT_VIRTUAL_ENTER)
    local sawAdd = false
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 0x1B and bit32.rshift(f.data[7] or 0, 4) == 4 and f.data[8] == 28 and ((f.data[9] or 0) + (f.data[10] or 0) * 256) == 216 then sawAdd = true end
    end
    assertTrue(sawAdd, "ADD CROSSING commit sends 0x1B op=4 at bin=28 with fine pos408=216")
    pushWave(8, 28, false, txLog[#txLog].data[5])
    local afterAddPoll = settle(rsApp, 1)
    assertContains(afterAddPoll, "L1 (2/2)", "ADD CROSSING transitions into chart entered state focused on new crossing")
    -- Verify left (<) and right (>) paging softkey buttons in mrd_rssi have equal odd widths (19px) and pixel-centered chevrons!
    rsApp.run(EVT_VIRTUAL_EXIT) -- return to top-level so softkey bar (< | ADD CROSSING | >) is visible
    local pagedW = { 0xEA, 0xCE, 0x53, 0x1B, 0x08, 0, 0xC0 + 36, 2, 0, 0, 20, 0x80 + 8, 28, 0, 0, 0, 0x10 }
    for i = 18, 56 do pagedW[i] = 0x44 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = pagedW }
    local skBoxes, skTxts = {}, {}
    local oRSk, oTSk = lcd.drawRectangle, lcd.drawText
    lcd.drawRectangle = function(x, y, w, h, fl) if y == 52 and h == 12 then skBoxes[#skBoxes + 1] = { x = x, w = w } end; return oRSk(x, y, w, h, fl) end
    lcd.drawText = function(x, y, s, fl) if y == 55 and (s == "<" or s == ">") then skTxts[s] = x end; return oTSk(x, y, s, fl) end
    rsApp.run(0)
    lcd.drawRectangle, lcd.drawText = oRSk, oTSk
    assertEq(#skBoxes, 3, "mrd_rssi draws 3 softkey boxes when canPrev and canNext are active")
    assertEq(skBoxes[1].w, 19, "left < button is 19px odd width")
    assertEq(skBoxes[3].w, 19, "right > button matches left < button width (19px)")
    assertEq(skTxts["<"], skBoxes[1].x + 10, "left < chevron centered with equal 7px left/right padding inside 19px box")
    assertEq(skTxts[">"], skBoxes[3].x + 10, "right > chevron centered with equal 7px left/right padding inside 19px box")

    -- 3) m_spec 6-pilot multi-band Spectrum -> scroll to 5th column (I5 Headsup) -> ENT opens m_sig polling hi-bank 0x1B 0x94!
    local spApp = bootMono("m_spec", { isRace = false, retPage = "mpd_run", mySlot = 1, myName = "OneEye", canDirect = true })
    local spec6 = { 0xEA, 0xCE, 0x53, 0x1F, 0, 0x10 + 6, 1, 36, 26, 0, 0, 0xFE,
      1, 0x11, 30, 35, 0,
      2, 0x22, 28, 32, 0,
      3, 0x33, 25, 30, 0,
      4, 0x44, 22, 28, 0,
      5, 0x80 + 0x55, 48, 54, 0,
      6, 0x66, 20, 24, 0 }
    for i = #spec6 + 1, 56 do spec6[i] = 0 end
    local nmHi = { 0xEA, 0xCE, 0x53, 0x1F, 0, 2, 0, 0, 0, 0, 4, 0xFD, 5 }
    local hn = "Headsup"; for i = 1, #hn do nmHi[13 + i] = string.byte(hn, i) end
    nmHi[24] = 6; local mn6 = "MinChan"; for i = 1, #mn6 do nmHi[24 + i] = string.byte(mn6, i) end
    for i = #nmHi + 1, 56 do nmHi[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = spec6 }
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = nmHi }
    settle(spApp, 2)
    for _ = 1, 4 do spApp.run(EVT_VIRTUAL_NEXT) end -- move to column 5 (I5)
    local col5Drawn = captureDrawText(function() spApp.run(0) end)
    assertContains(col5Drawn, "T1 I5 Headsup", "m_spec column 5 shows full pilot callsign Headsup in title bar")
    txLog = {}
    spApp.run(EVT_VIRTUAL_ENTER) -- drill into m_sig for idx=5!
    settle(spApp, 5)
    local polledHiBank = false
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 1 and f.data[7] == 0x1B and bit32.band(f.data[8] or 0, 0xBF) == 0x94 then
        polledHiBank = true
      end
    end
    assertTrue(polledHiBank, "drilling into 5th pilot in m_sig polls Practice hi-bank 0x1B offset 0x94")
  end)
end)

test("Monochrome Resume Cancel/Retry/Checkmark, Saved Wi-Fi password recall, Pilot Profile wide claim + Filter focus, and full Director Laps names", function()
  withMonoEnv(nil, function()
    -- 1) Resume screen: while busy shows ONLY CANCEL + animated "."/".."/"..."; CANCEL pauses & shows WI-FI + RETRY; RETRY hides WI-FI; ready shows RESUME title (not RESUMING) and checkmarks (not OK)
    nowTick = 100
    local boot = bootMono("mb_boot", { savedTarget = "rd" })
    local busy1 = captureDrawText(function() boot.run(0) end)
    assertContains(busy1, "RESUMING", "busy resume title is RESUMING")
    assertContains(busy1, "CANCEL", "busy resume shows CANCEL button")
    assertNotContains(busy1, "WI-FI", "busy resume hides left action button")
    assertNotContains(busy1, "RETRY", "busy resume hides RETRY button")

    nowTick = nowTick + 25
    local busy2 = captureDrawText(function() boot.run(0) end)
    assertContains(busy2, ".", "active Wi-Fi value cell animates 1-dot ellipsis")
    nowTick = nowTick + 25
    local busy3 = captureDrawText(function() boot.run(0) end)
    assertContains(busy3, "..", "active Wi-Fi value cell animates 2-dot ellipsis across ticks")

    -- Press ENTER on CANCEL -> interrupts resuming, shows RESUME PAUSED + WI-FI + RETRY
    local paused = captureDrawText(function() boot.run(EVT_VIRTUAL_ENTER) end)
    assertContains(paused, "RESUME PAUSED", "cancelling resume shows RESUME PAUSED")
    assertContains(paused, "WI-FI", "cancelling at phase 1 restores WI-FI left button")
    assertContains(paused, "RETRY", "cancelling replaces CANCEL with RETRY")

    -- Press ENTER on RETRY (focused on right slot) -> hides WI-FI and restores single CANCEL button!
    local retried = captureDrawText(function() boot.run(EVT_VIRTUAL_ENTER) end)
    assertContains(retried, "RESUMING", "pressing RETRY resumes RESUMING state")
    assertContains(retried, "CANCEL", "pressing RETRY shows CANCEL again")
    assertNotContains(retried, "WI-FI", "pressing RETRY hides left WI-FI button while retrying")

    -- Complete Wi-Fi + Server + Profile + Event checks -> title becomes RESUME (no ING) and no "OK" text!
    local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 192, 168, 1, 20, 0x81, 0, 0, 0 }
    for i = #bp + 1, 56 do bp[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
    nowTick = nowTick + 25; boot.run(0)
    local ev = {}
    for i = 1, 56 do ev[i] = 0 end
    ev[1], ev[2], ev[3], ev[4] = 0xEA, 0xCE, 0x53, 0x1C
    ev[5] = 0x80 + 0x01 + 0x04 + 0x10; ev[6] = 1; ev[10] = 1
    for i = 1, 6 do ev[10 + i] = string.byte("OneEye", i) end
    ev[19] = 1; ev[20] = 0x02; ev[21] = 4; ev[23] = 8
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
    nowTick = nowTick + 25
    local readyDrawn = captureDrawText(function() boot.run(0) end)
    assertContains(readyDrawn, "RESUME", "completed resume screen shows RESUME title")
    assertNotContains(readyDrawn, "RESUMING", "completed resume screen drops ING from title")
    assertNotContains(readyDrawn, "OK", "completed resume screen uses checkmarks instead of OK text")
    assertContains(readyDrawn, "EVENTS", "completed resume screen shows EVENTS button")

    -- 2) Saved Wi-Fi EDIT PASS recalls password via 0x09 -> 0x0E and pre-populates mb_kb
    local wf = bootMono("mb_wifi", { savedView = true })
    local wfPkt = { 0xEA, 0xCE, 0x53, 0x0F, 1, 0x04, 0, 0, 1, 0 }
    wfPkt[11] = 0x01 + 0x02 + 0x04; wfPkt[12] = 0
    local ssid = "RaceNet"
    for i = 1, #ssid do wfPkt[12 + i] = string.byte(ssid, i) end
    for i = #wfPkt + 1, 56 do wfPkt[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = wfPkt }
    wf.run(0)
    wf.run(EVT_VIRTUAL_ENTER) -- enter saved network list
    wf.run(EVT_VIRTUAL_ENTER) -- open modal on RaceNet
    wf.run(EVT_VIRTUAL_NEXT)  -- select EDIT PASS
    txLog = {}
    wf.run(EVT_VIRTUAL_ENTER) -- navigate to mb_kb with awaitPass = true
    settle(wf, 5)
    local sentGetPass = false
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 0x09 then sentGetPass = true end
    end
    assertTrue(sentGetPass, "EDIT PASS sends CMD_BP_WIFI_GET_PASS (0x09) once mb_kb initializes")
    local passPkt = { 0xEA, 0xCE, 0x53, 0x0E, 1, 7 }
    local pw = "fpv2026"
    for i = 1, #pw do passPkt[6 + i] = string.byte(pw, i) end
    for i = #passPkt + 1, 24 do passPkt[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = passPkt }
    local kbDrawn = captureDrawText(function() wf.run(0) end)
    for i = 1, #pw do
      assertContains(kbDrawn, string.sub(pw, i, i), "mb_kb pre-populates character " .. i .. " of recalled Wi-Fi password")
    end

    -- 3) PILOT PROFILE ("Not me" -> mb_claim): decodes wide 0x1A without "..." or scrambled bytes, and focuses Filter first!
    local clApp = bootMono("mb_claim", { picking = true })
    local clPkt = { 0xEA, 0xCE, 0x53, 0x1A, 2, 0, 2, 0x40, 0, 0 }
    clPkt[11] = 1; clPkt[12] = 0x11 -- slot 1, R1, unbound
    local n1 = "CaptainVanover"
    for i = 1, 20 do clPkt[12 + i] = (i <= #n1) and string.byte(n1, i) or 0 end
    clPkt[33] = 2; clPkt[34] = 0x80 + 0x13 -- slot 2, R3, bound (0x80)
    local n2 = "MasterChief"
    for i = 1, 20 do clPkt[34 + i] = (i <= #n2) and string.byte(n2, i) or 0 end
    for i = #clPkt + 1, 56 do clPkt[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = clPkt }
    local clDrawn = captureDrawText(function() clApp.run(0) end)
    assertContains(clDrawn, "CaptainVanover", "mb_claim decodes full 20-char unbound callsign cleanly")
    assertContains(clDrawn, "MasterChief", "mb_claim decodes second wide record without scrambling")
    assertContains(clDrawn, "ELRS", "mb_claim shows ELRS badge when bc bit 0x80 is set")
    assertNotContains(clDrawn, "...", "mb_claim has no broken '...' rows when cache is hydrated")
    -- Pressing ENTER immediately opens Filter keyboard (proving Filter is focused first, NOT inside the pilot list!)
    clApp.run(EVT_VIRTUAL_ENTER)
    local fltKb = settle(clApp, 5)
    assertContains(fltKb, "SPC", "initial focus on PILOT PROFILE is Filter (pressing ENTER opens Filter keyboard)")

    -- 4) Practice Director Laps (mpd_laps) & Race Director Review (mrd_rev) display full hydrated pilot names!
    local pdApp = bootMono("mpd_laps", { mySlot = 1, myName = "OneEye", canDirect = true })
    local pLive = { 0xEA, 0xCE, 0x53, 0x13, 1, 0, 0, 0, 0, 0, 1, 5 }
    for i = 1, 6 do pLive[12 + i] = string.byte("Captai", i) end
    pLive[19] = 0x80 + 0x11; pLive[20] = 1; pLive[21] = 5
    for i = 22, 56 do pLive[i] = 0 end
    local pFull = { 0xEA, 0xCE, 0x53, 0x14, 0xFC, 0, 0, 1 }
    pFull[9] = 1
    for i = 1, #n1 do pFull[9 + i] = string.byte(n1, i) end
    for i = #pFull + 1, 56 do pFull[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = pLive }
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = pFull }
    local rxQueueDrawn = captureDrawText(function() pdApp.run(0) end)
    assertContains(rxQueueDrawn, "CaptainVanover", "mpd_laps displays full 14-char callsign instead of 6-char truncation")

    -- 5) mrd_sch places active-heat '*' AFTER the heat name (flush-left heat names, no leading '*' or ' ')
    local schDir = bootMono("mrd_sch", { mySlot = 1, myName = "OneEye", canDirect = true })
    local schPkt = { 0xEA, 0xCE, 0x53, 0x12, 0x80 + 0x02, 2, 2, 0, 0, 0x25 } -- heatIdx=2 (1-based), tot=2, st0=0, nib: W1-1=5(DONE), W1-2=2(STAGE)
    for i = 11, 56 do schPkt[i] = 0 end
    for i = 1, 4 do schPkt[10 + i] = string.byte("W1-1", i); schPkt[16 + i] = string.byte("W1-2", i) end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = schPkt }
    local schDirDrawn = captureDrawText(function() schDir.run(0) end)
    assertContains(schDirDrawn, "W1-1", "unselected heat name renders flush-left without leading space")
    assertNotContains(schDirDrawn, " W1-1", "unselected heat name has no leading space")
    assertContains(schDirDrawn, "W1-2 *", "staged/selected heat shows asterisk AFTER heat name")
    assertNotContains(schDirDrawn, "*W1-2", "staged/selected heat never puts asterisk before heat name")

    -- 6) mr_qst Race Pilot Schedule is strictly read-only (no PICK SEAT / YOU (LEAVE) / + JOIN), while Open Qualifier Queue tab stays editable!
    local function makeMonoBoard(fl, lbl, joinable)
      local b = { 0xEA, 0xCE, 0x53, 0x18, fl, 1, 0, 0, 0, 1, 0, 1 + (joinable and 8 or 0) }
      for i = 13, 56 do b[i] = 0 end
      for i = 1, #lbl do b[12 + i] = string.byte(lbl, i) end
      b[19] = 0x80 + 0x11; b[20], b[21], b[22] = 79, 78, 69 -- Seat 1: R1 YOU
      b[23] = 0x13; b[24], b[25], b[26] = 67, 65, 80        -- Seat 2: R3 CAP
      b[27] = 0x15; b[28], b[29] = 0, 1                     -- Seat 3: R5 open/empty
      b[31] = 0x18; b[32], b[33] = 0, 2                     -- Seat 4: R8 locked/empty
      return b
    end
    -- 6a) Bracket / Structured Qualifying Schedule (tab=2, isOQ=false) -> read-only SEATS modal, zero 0x45 commands
    local rpSch = bootMono("mr_qst", { tab = 2, mySlot = 1, myName = "OneEye" })
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeMonoBoard(0x80, "W1-1", false) }
    rpSch.run(0)
    rpSch.run(EVT_VIRTUAL_ENTER) -- enter schedule list
    local schMd = captureDrawText(function() rpSch.run(EVT_VIRTUAL_ENTER) end) -- open heat detail modal
    assertContains(schMd, "W1-1 SEATS", "read-only Schedule opens SEATS modal instead of PICK SEAT")
    assertNotContains(schMd, "PICK SEAT", "Schedule modal never says PICK SEAT")
    assertContains(schMd, "R1 YOU", "Schedule modal displays R1 YOU without (LEAVE)")
    assertNotContains(schMd, "YOU (LEAVE)", "Schedule modal never offers YOU (LEAVE)")
    assertNotContains(schMd, "+ JOIN", "Schedule modal never offers + JOIN")
    -- Hydrate full callsign via 0x17 0xFC while modal is open
    local det = { 0xEA, 0xCE, 0x53, 0x17, 0, 0xFC, 0, 4 }
    for i = 9, 56 do det[i] = 0 end
    det[9] = 0x91; for i = 1, 6 do det[9 + i] = string.byte("OneEye", i) end
    det[21] = 0x13; for i = 1, 11 do det[21 + i] = string.byte("CaptainVano", i) end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = det }
    local schMdFull = captureDrawText(function() rpSch.run(0) end)
    assertContains(schMdFull, "R3 CaptainVano", "Schedule modal hydrates full pilot callsign via 0xFC")
    txLog = {}
    rpSch.run(EVT_VIRTUAL_ENTER) -- pressing ENTER on R1 YOU simply closes read-only modal!
    for _, f in ipairs(txLog) do
      assertFalse(f.data and f.data[6] == 0x45, "pressing ENTER in Schedule modal must never send CMD_PILOT_JOIN_CELL (0x45)")
    end

    -- 6b) Open Qualifier Schedule tab (mr_run -> Schedule -> mr_qst tab=5) -> also strictly read-only!
    local rpOqSch = bootMono("mr_run", { mySlot = 1, myName = "OneEye" })
    local m17 = { 0xEA, 0xCE, 0x53, 0x17, 0x04, 1, 0x11, 0, 0 }
    for i = 10, 56 do m17[i] = 0 end
    for i = 1, 5 do m17[10 + i] = string.byte("OneEy", i); m17[16 + i] = string.byte("OQ-H1", i) end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = m17 }
    rpOqSch.run(0) -- hydrates rp.isOQ = true; menu is: 1=My Race, 2=Queue, 3=Schedule
    rpOqSch.run(EVT_VIRTUAL_NEXT); rpOqSch.run(EVT_VIRTUAL_NEXT) -- focus Schedule
    rpOqSch.run(EVT_VIRTUAL_ENTER) -- transitions to mr_qst tab=5
    settle(rpOqSch, 4)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeMonoBoard(0x80 + 0x20, "OQ-H1", false) }
    rpOqSch.run(0)
    rpOqSch.run(EVT_VIRTUAL_ENTER)
    local oqSchMd = captureDrawText(function() rpOqSch.run(EVT_VIRTUAL_ENTER) end)
    assertContains(oqSchMd, "H1 SEATS", "Open Qualifier Schedule tab (tab=5) is also read-only SEATS")
    assertNotContains(oqSchMd, "YOU (LEAVE)", "Open Qualifier Schedule tab never offers YOU (LEAVE)")
    assertNotContains(oqSchMd, "+ JOIN", "Open Qualifier Schedule tab never offers + JOIN")

    -- 6c) Open Qualifier Queue tab (tab=2, isOQ=true, joinable=true) -> editable PICK SEAT with YOU (LEAVE) and + JOIN!
    local rpOqQ = bootMono("mr_qst", { tab = 2, mySlot = 1, myName = "OneEye" })
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeMonoBoard(0x80 + 0x01 + 0x02, "OQ-H2", true) }
    rpOqQ.run(0)
    rpOqQ.run(EVT_VIRTUAL_ENTER)
    local oqQMd = captureDrawText(function() rpOqQ.run(EVT_VIRTUAL_ENTER) end)
    assertContains(oqQMd, "H2 - PICK SEAT", "Open Qualifier Queue tab opens editable PICK SEAT modal")
    assertContains(oqQMd, "R1 YOU (LEAVE)", "Open Qualifier Queue tab allows leaving your seat")
    assertContains(oqQMd, "R5 + JOIN", "Open Qualifier Queue tab allows joining open seat")

    -- 7) mrd_trk Move Up / Move Down keeps chevron following the moved timer!
    local rdTrk = bootMono("mrd_trk", { mySlot = 1, myName = "OneEye", canDirect = true })
    local function makeRdTrkPkt(t1First)
      local p = { 0xEA, 0xCE, 0x53, 0x12, 0x10, 4, 50, 0, 0, 0, 10, 1, 0, 0, 2, 0 }
      for i = 17, 56 do p[i] = 0 end
      local a, b = t1First and 1 or 2, t1First and 2 or 1
      p[17], p[18], p[20], p[21] = a, (a == 1 and 7 or 3) + 16, 84, 48 + a -- #1
      p[23], p[24], p[26], p[27] = b, (b == 1 and 7 or 3) + 32, 84, 48 + b -- #2
      return p
    end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRdTrkPkt(true) }
    rdTrk.run(0)
    rdTrk.run(EVT_VIRTUAL_ENTER) -- enter Gates list (row 1 = T1)
    rdTrk.run(EVT_VIRTUAL_NEXT)  -- move chevron to row 2 = T2
    local modT2 = captureDrawText(function() rdTrk.run(EVT_VIRTUAL_ENTER) end)
    assertContains(modT2, "T2 GATE", "chevron starts on row 2 (T2)")
    rdTrk.run(EVT_VIRTUAL_NEXT)  -- item 1 = Set Start/Finish, item 2 = Move Up
    rdTrk.run(EVT_VIRTUAL_ENTER) -- execute Move Up on T2!
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRdTrkPkt(false) } -- server confirms T2 is now #1, T1 is #2
    rdTrk.run(0)
    local afterUpModal = captureDrawText(function() rdTrk.run(EVT_VIRTUAL_ENTER) end)
    assertContains(afterUpModal, "T2 GATE", "after Move Up, chevron followed T2 to row 1 (pressing ENTER opens T2 GATE, not T1 GATE)")

    -- 8) Boot-time precompiler in SlapRF.lua compiles missing .luac modules 1-per-tick BEFORE m_core.luac is loaded into RAM, and skips when cached!
    local luacSet, loadCalls = {}, {}
    local origFstat, origLoad = fstat, loadScript
    fstat = function(p) return luacSet[p] and { size = 100 } or nil end
    loadScript = function(p, mode)
      local fn, err = origLoad(p, mode)
      if fn and string.find(p, "/SlapRF/m") then
        loadCalls[#loadCalls + 1] = p
        luacSet[(string.gsub(p, "%.lua$", ".luac"))] = true
      end
      return fn, err
    end
    local pcApp = assert(origLoad("/SCRIPTS/TOOLS/SlapRF.lua"))()
    pcApp.init()
    local sawSplashBar = false
    local oRcP = lcd.drawRectangle
    lcd.drawRectangle = function(x, y, w, h, fl)
      if y == 48 and h == 6 then sawSplashBar = true end
      return oRcP(x, y, w, h, fl)
    end
    local prepTxt = captureDrawText(function() pcApp.run(0) end)
    lcd.drawRectangle = oRcP
    assertContains(prepTxt, "SLAPRF", "first boot precompiler renders the actual SLAPRF Splash screen")
    assertContains(prepTxt, "LINK v0.1.2", "first boot precompiler renders LINK v0.1.2 on the Splash screen")
    assertTrue(sawSplashBar, "first boot Splash screen renders sleek progress bar at y=48, h=6 while precompiling")
    assertEq(#loadCalls, 0, "zero modules loaded into RAM before first precompile tick (only tiny SlapRF.lua bootstrap is resident)")
    pcApp.run(0)
    assertEq(#loadCalls, 1, "SlapRF.lua precompiles exactly 1 module per cycle (starting with m_core.lua)")
    assertEq(loadCalls[1], "/SCRIPTS/TOOLS/SlapRF/m_core.lua", "first precompiled module is m_core.lua, dumped & unloaded before next module")
    for _ = 1, 65 do pcApp.run(0) end
    local bootReady = captureDrawText(function() pcApp.run(0) end)
    assertTrue(#loadCalls >= 25, "all 24 Monochrome modules precompiled + m_core.luac & mb_boot.luac loaded")
    -- Because Splash already ran during precompile, mb_boot skips duplicate 90-tick splash and jumps straight into Step 1 JOIN WI-FI!
    for _ = 1, 4 do bootReady = captureDrawText(function() pcApp.run(0) end) end
    assertContains(bootReady, "JOIN WI-FI", "after precompile splash completes, transitions straight into Step 1 JOIN WI-FI without duplicate splash")
    -- Second launch when all .luac files exist still shows the consistent Splash screen + animated fake progress bar before loading m_core.luac!
    loadCalls = {}
    sawSplashBar = false
    lcd.drawRectangle = function(x, y, w, h, fl)
      if y == 48 and h == 6 then sawSplashBar = true end
      return oRcP(x, y, w, h, fl)
    end
    local pcApp2 = assert(origLoad("/SCRIPTS/TOOLS/SlapRF.lua"))()
    pcApp2.init()
    for _ = 1, 3 do nowTick = nowTick + 20; pcApp2.run(0) end
    lcd.drawRectangle = oRcP
    assertTrue(sawSplashBar, "subsequent launch with cached .luac still shows consistent Splash screen + fake progress bar")
    assertEq(#loadCalls, 0, "m_core.luac is not loaded until Splash fake progress bar finishes")
    nowTick = nowTick + 50
    for _ = 1, 5 do pcApp2.run(0) end
    assertEq(loadCalls[1], "/SCRIPTS/TOOLS/SlapRF/m_core.lua", "after Splash progress completes, cached launch loads stripped m_core.luac")
    assertEq(loadCalls[2], "/SCRIPTS/TOOLS/SlapRF/mb_wifi.lua", "fresh cached launch without savedTarget goes straight from m_core.luac to mb_wifi.luac")
    fstat, loadScript = origFstat, origLoad

    -- 9) Settings vertical cell centering (h=10, text at boxY+2), Announcer WAV cues on VOICE transitions,
    --    longer Standings names via Page 0x21, and 10-heat Schedule polling/negative-completed/review-current (no fake H9/H10)!
    local playedWav = {}
    local origPlayFile = playFile
    playFile = function(p) playedWav[#playedWav + 1] = p end

    -- 9a) mrd_cfg Switch Settings cell is h=10 (y=12..21) with text at y=14 (1px top & 1px bottom padding)
    local swCfg = bootMono("mrd_cfg", { tab = 10, mySlot = 1, myName = "OneEye", canDirect = true })
    local swRectH, swRectY, swTextY = nil, nil, nil
    local oRc2, oTx2 = lcd.drawRectangle, lcd.drawText
    lcd.drawRectangle = function(x, y, w, h, fl)
      if x == 84 and y == 12 then swRectY, swRectH = y, h end
      return oRc2(x, y, w, h, fl)
    end
    lcd.drawText = function(x, y, s, fl)
      if tostring(s) == "OFF" and y >= 12 and y <= 18 then swTextY = y end
      return oTx2(x, y, s, fl)
    end
    swCfg.run(0)
    lcd.drawRectangle, lcd.drawText = oRc2, oTx2
    assertEq(swRectY, 12, "mrd_cfg switch value box starts at y=12")
    assertEq(swRectH, 10, "mrd_cfg switch value box height is 10px (even interior 8px for 6px SMLSIZE glyph)")
    assertEq(swTextY, 14, "mrd_cfg switch value text is vertically centered at y=14 (1px top & bottom padding)")

    -- 9b) mr_cfg & mp_tabs Lap Audio cell is h=10 (y=13..22) with text at y=15, and plays ann_off.wav / ann_on.wav on VOICE transitions!
    __HOST_SD_FILES["/LOGS/slaprf_audio.txt"] = "2"
    local rpCfg = bootMono("mr_cfg", { tab = 6, mySlot = 1, myName = "OneEye" })
    local audRectY, audRectH, audTextY = nil, nil, nil
    lcd.drawRectangle = function(x, y, w, h, fl)
      if x == 84 and y == 13 then audRectY, audRectH = y, h end
      return oRc2(x, y, w, h, fl)
    end
    lcd.drawText = function(x, y, s, fl)
      if tostring(s) == "VOICE" then audTextY = y end
      return oTx2(x, y, s, fl)
    end
    rpCfg.run(0)
    lcd.drawRectangle, lcd.drawText = oRc2, oTx2
    assertEq(audRectY, 13, "mr_cfg Lap Audio box starts at y=13")
    assertEq(audRectH, 10, "mr_cfg Lap Audio box height is 10px")
    assertEq(audTextY, 15, "mr_cfg Lap Audio VOICE text is vertically centered at y=15 (1px top & bottom padding)")

    playedWav = {}
    rpCfg.run(EVT_VIRTUAL_ENTER) -- enter edit (starts at VOICE = 2)
    rpCfg.run(EVT_VIRTUAL_PREV)  -- VOICE (2) -> BEEP (1)
    rpCfg.run(EVT_VIRTUAL_ENTER) -- commit BEEP -> transitions from VOICE ON to VOICE OFF!
    assertEq(playedWav[#playedWav], "/SCRIPTS/TOOLS/SlapRF/snd/ann_off.wav", "switching VOICE -> BEEP plays ann_off.wav")
    rpCfg.run(EVT_VIRTUAL_ENTER) -- enter edit (starts at BEEP = 1)
    rpCfg.run(EVT_VIRTUAL_NEXT)  -- BEEP (1) -> VOICE (2)
    rpCfg.run(EVT_VIRTUAL_ENTER) -- commit VOICE -> transitions to VOICE ON!
    assertEq(playedWav[#playedWav], "/SCRIPTS/TOOLS/SlapRF/snd/ann_on.wav", "switching BEEP -> VOICE plays ann_on.wav")

    -- 9c) mr_qst Standings hydrates full 11-char callsigns via Page 0x21 (no 6-char truncation!)
    onTxPush = function(cmd, pkt)
      if cmd == 0x2D and pkt[6] == 1 and pkt[7] == 0x19 then
        local stPkt = { 0xEA, 0xCE, 0x53, 0x19, 2, 4, 1, 0, 0, 2 }
        for i = 11, 56 do stPkt[i] = 0 end
        stPkt[11] = 1; for i = 1, 6 do stPkt[11 + i] = string.byte("Captai", i) end; stPkt[18] = 200; stPkt[20] = 100
        stPkt[22] = 2; for i = 1, 6 do stPkt[22 + i] = string.byte("SwampD", i) end; stPkt[29] = 210; stPkt[31] = 105
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = stPkt }
      elseif cmd == 0x2D and pkt[6] == 1 and pkt[7] == 0x21 then
        local nmPkt = { 0xEA, 0xCE, 0x53, 0x21, 0, 2, 2, 0 }
        for i = 9, 56 do nmPkt[i] = 0 end
        nmPkt[9] = 1; for i = 1, 11 do nmPkt[9 + i] = string.byte("CaptainVano", i) end
        nmPkt[21] = 2; for i = 1, 8 do nmPkt[21 + i] = string.byte("SwampDog", i) end
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = nmPkt }
      end
    end
    local rpStats = bootMono("mr_qst", { tab = 3, mySlot = 1, myName = "OneEye" })
    local stDrawn = settle(rpStats, 4)
    onTxPush = nil
    assertContains(stDrawn, "1 CaptainVano", "mr_qst Standings hydrates and renders 11-char pilot callsign")
    assertContains(stDrawn, "2 SwampDog", "mr_qst Standings renders full SwampDog callsign instead of SwampD")

    -- 9d) mr_qst 10-heat Schedule with curRel=8 (L3-H1 in REVIEW, st=4) & odd scroll q.sc=7:
    --     hydrates BOTH pair 3 (rows 6,7) and pair 4 (rows 8,9), never shows fake H9/H10,
    --     draws completed W3-H1 (st=5) as negative bar, marks active L3-H1* (not done), and enters L3-H1 SEATS!
    local function makePair18(pairIdx)
      local first = pairIdx * 2
      local p = { 0xEA, 0xCE, 0x53, 0x18, 0x80, 10, 8, 255, 0, 7, first, 0 }
      for i = 13, 56 do p[i] = 0 end
      local defs = {
        [6] = { lbl = "L2-H1", st = 5, p1 = "DIN", p2 = "FRE" },
        [7] = { lbl = "W3-H1", st = 5, p1 = "FAE", p2 = "MEW" },
        [8] = { lbl = "L3-H1", st = 4, p1 = "RED", p2 = "SWA" }, -- active heat IN REVIEW!
        [9] = { lbl = "GF-H1", st = 6, p1 = "FAE", p2 = "" },    -- future heat!
      }
      local nib = 0
      for r = 0, 1 do
        local d0 = defs[first + r]
        if d0 then
          nib = nib + (d0.st * (r == 0 and 1 or 16))
          local base = 13 + r * 22
          for i = 1, #d0.lbl do p[base + i - 1] = string.byte(d0.lbl, i) end
          p[base + 6] = 0x18
          if d0.p1 ~= "" then for i = 1, 3 do p[base + 6 + i] = string.byte(d0.p1, i) end else p[base + 8] = 3 end
          p[base + 10] = 0x15
          if d0.p2 ~= "" then for i = 1, 3 do p[base + 10 + i] = string.byte(d0.p2, i) end else p[base + 12] = 3 end
          p[base + 14] = 0x11; p[base + 16] = 3
          p[base + 18] = 0x13; p[base + 20] = 3
        end
      end
      p[12] = nib
      return p
    end
    onTxPush = function(cmd, pkt)
      if cmd == 0x2D and pkt[6] == 1 and pkt[7] == 0x18 then
        local pairIdx = bit32.band(pkt[8] or 0, 0x1F)
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makePair18(pairIdx) }
      elseif cmd == 0x2D and pkt[6] == 1 and pkt[7] == 0x17 and bit32.btest(pkt[8] or 0, 0x80) then
        local rel = bit32.band(pkt[8] or 0, 0x1F)
        if rel == 8 then
          local det8 = { 0xEA, 0xCE, 0x53, 0x17, 8, 0xFC, 0, 4 }
          for i = 9, 56 do det8[i] = 0 end
          det8[9] = 0x18; for i = 1, 4 do det8[9 + i] = string.byte("Red5", i) end
          det8[21] = 0x15; for i = 1, 8 do det8[21 + i] = string.byte("SwampDog", i) end
          det8[33] = 0x11; for i = 1, 3 do det8[33 + i] = string.byte("Din", i) end
          det8[45] = 0x13; for i = 1, 8 do det8[45 + i] = string.byte("FreeLove", i) end
          rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = det8 }
        end
      end
    end
    local rp10 = bootMono("mr_qst", { tab = 2, mySlot = 9, myName = "OneEye" })
    settle(rp10, 4)
    local doneRowFills = {}
    local oFl2 = lcd.drawFilledRectangle
    lcd.drawFilledRectangle = function(x, y, w, h, fl)
      if x == 5 and h == 9 then doneRowFills[#doneRowFills + 1] = y end
      return oFl2(x, y, w, h, fl)
    end
    local sch10Drawn = captureDrawText(function() rp10.run(0) end)
    lcd.drawFilledRectangle = oFl2
    assertContains(sch10Drawn, "W3-H1", "10-heat schedule renders completed W3-H1")
    assertContains(sch10Drawn, "L3-H1*", "10-heat schedule renders active review heat L3-H1* instead of H9")
    assertContains(sch10Drawn, "GF-H1", "10-heat schedule renders upcoming GF-H1 instead of H10")
    assertNotContains(sch10Drawn, "H9", "10-heat schedule never shows fabricated H9")
    assertNotContains(sch10Drawn, "H10", "10-heat schedule never shows fabricated H10")
    assertEq(#doneRowFills, 1, "only completed W3-H1 (y=21) is drawn as negative row; active L3-H1* (in review) and future GF-H1 are not")
    assertEq(doneRowFills[1], 21, "completed W3-H1 at top visible row y=21 renders negative bar")

    -- Click CURRENT softkey (focus 1=list, 2=MY HEAT, 3=CURRENT) -> enters list with chevron on L3-H1* WITHOUT opening SEATS modal yet!
    rp10.run(EVT_VIRTUAL_NEXT); rp10.run(EVT_VIRTUAL_NEXT)
    local chevY = nil
    local oLnC = lcd.drawLine
    lcd.drawLine = function(x1, y1, x2, y2, pat, fl)
      if x1 == 1 and x2 == 3 then chevY = y2 end
      return oLnC(x1, y1, x2, y2, pat, fl)
    end
    local afterCur = captureDrawText(function() rp10.run(EVT_VIRTUAL_ENTER) end) -- press CURRENT
    lcd.drawLine = oLnC
    assertNotContains(afterCur, "L3-H1 SEATS", "pressing CURRENT must NOT open SEATS modal")
    assertEq(chevY, 35, "pressing CURRENT immediately enters list and draws chevron on L3-H1* (middle row y=31, chev cy=35)")
    rp10.run(EVT_VIRTUAL_ENTER) -- NOW pressing ENTER on highlighted row opens modal on L3-H1!
    local l3Modal = settle(rp10, 3)
    onTxPush = nil
    assertContains(l3Modal, "L3-H1 SEATS", "entering active review heat opens L3-H1 SEATS")
    assertContains(l3Modal, "R8 Red5", "L3-H1 SEATS shows Red5")
    assertContains(l3Modal, "R5 SwampDog", "L3-H1 SEATS shows SwampDog")
    assertContains(l3Modal, "R1 Din", "L3-H1 SEATS shows Din")
    assertContains(l3Modal, "R3 FreeLove", "L3-H1 SEATS shows FreeLove")

    playFile = origPlayFile
  end)
end)

test("Director Event Confirmation (single OPEN ONLY button + proportional single-line max-fit & ellipsis), Practice Review->RSSI Editor, Offline RETRY/CANCEL modal, and compact mrd_run columns", function()
  withMonoEnv(nil, function()
    -- 1) Monochrome Director SELECT EVENT & Event Confirmation screen: single-line max-fit + "..." ellipsis & single OPEN button (no START/PAUSE)
    local bApp = bootMono("mb_boot", { skipSplash = true, step = 3, mySlot = 1, myName = "OneEye" })
    local function pushEvPkt(off, idx1, rf, metric, pCnt, nm)
      local p = {}
      for i = 1, 56 do p[i] = 0 end
      p[1], p[2], p[3], p[4] = 0xEA, 0xCE, 0x53, 0x1C
      p[5] = 0x80 + 0x01 + 0x04 + 0x10; p[6] = 1; p[8] = off; p[10] = 3
      for i = 1, 6 do p[10 + i] = string.byte("OneEye", i) end
      p[19] = idx1; p[20] = rf; p[21] = metric % 256; p[22] = math.floor(metric / 256); p[23] = pCnt
      for i = 1, math.min(32, #nm) do p[23 + i] = string.byte(nm, i) end
      p[56] = 0x41 -- myColor332 ('A') at byte 56 must never leak into 32-char event names
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = p }
    end
    pushEvPkt(0, 1, 0x02, 8, 6, "Friday Open Qualifier") -- active race (21 chars, ~97px -> fits in full on 128px!)
    pushEvPkt(1, 2, 0x04 + 0x20 + 0x40, 145, 5, "Thursday Night Whoop Practice") -- paused practice (29 chars -> truncates with "...")
    local listDrawn = settle(bApp, 2)
    assertContains(listDrawn, "SELECT EVENT", "Step 3 renders SELECT EVENT")
    assertContains(listDrawn, "R:Friday Open Qualifier", "SELECT EVENT fits full 'R:Friday Open Qualifier' using proportional ETX_FONT_4X6 metrics")
    local sawListEllip = false
    for _, s in ipairs(listDrawn) do
      if string.sub(s, 1, 16) == "P:Thursday Night" and string.sub(s, -3) == "..." then sawListEllip = true end
    end
    assertTrue(sawListEllip, "SELECT EVENT appends '...' ellipsis when a long event name exceeds available pixel width")

    -- Select row 1 ('Friday Open Qualifier') -> opens single-line centered confirmation card without wrapping 'er'!
    local r1Det = captureDrawText(function() bApp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(r1Det, "RACE", "Race Event Confirmation header shows RACE")
    assertContains(r1Det, "ACTIVE", "Race Event Confirmation header shows ACTIVE status")
    assertContains(r1Det, "Friday Open Qualifier", "Event Confirmation fits 'Friday Open Qualifier' on one single centered line")
    assertNotContains(r1Det, "er", "Event Confirmation never wraps trailing 'er' onto a second line")
    assertContains(r1Det, "OPEN RACE", "Race Event Confirmation renders single OPEN RACE confirmation button")
    assertNotContains(r1Det, "START", "Event Confirmation does not show a START button")
    assertNotContains(r1Det, "PAUSE", "Event Confirmation does not show a PAUSE button")
    bApp.run(EVT_VIRTUAL_EXIT) -- back to SELECT EVENT

    -- Select row 2 (paused practice with long name) -> single-line centered "..." ellipsis + single OPEN PRACTICE button!
    bApp.run(EVT_VIRTUAL_NEXT)
    local detDrawn = captureDrawText(function() bApp.run(EVT_VIRTUAL_ENTER) end)
    assertContains(detDrawn, "PRACTICE", "Practice Event Confirmation header shows PRACTICE")
    assertContains(detDrawn, "PAUSED", "Practice Event Confirmation header shows PAUSED status")
    assertContains(detDrawn, "OPEN PRACTICE", "Practice Event Confirmation renders single OPEN PRACTICE button")
    assertNotContains(detDrawn, "START", "Practice Event Confirmation has no START button")
    assertContains(detDrawn, "5 pilots | 145 laps", "Event Confirmation shows pilot and lap counts")
    local sawDetEllip = false
    for _, s in ipairs(detDrawn) do
      if string.sub(s, 1, 14) == "Thursday Night" and string.sub(s, -3) == "..." then sawDetEllip = true end
    end
    assertTrue(sawDetEllip, "Event Confirmation truncates extra-long single-line event title cleanly with '...'")

    -- Press ENTER on single OPEN PRACTICE button -> sends CMD 0x33 with actMode=0x80 (OPEN ONLY, without starting!) and launches Practice Director on ACK!
    txLog = {}
    bApp.run(EVT_VIRTUAL_ENTER)
    local sawOpenOnly = nil
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 0x33 and f.data[7] == 2 and f.data[8] == 0x80 then sawOpenOnly = f.data[5] end
    end
    assertTrue(sawOpenOnly ~= nil, "OPEN PRACTICE sends CMD_DIR_SELECT_PRAC (0x33) with idx1=2 and actMode=0x80 (OPEN ONLY)")
    local ackP = {}
    for i = 1, 56 do ackP[i] = 0 end
    ackP[1], ackP[2], ackP[3], ackP[4], ackP[5], ackP[6], ackP[9], ackP[10] = 0xEA, 0xCE, 0x53, 0x1C, 0x95, 1, sawOpenOnly, 2
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ackP }
    local pdMain = settle(bApp, 6)
    assertContains(pdMain, "PRACTICE DIR", "OPEN ONLY launches Practice Director main menu")

    -- 2) Practice Director Review -> scroll to row 6 (Current View->Track->Pilots->Run->Laps->Review) -> select pilot -> CMD 0x35 arg1=2 -> Practice RSSI Waveform Editor (0x1B 0xB0 & 0x1B bit 0x08)
    for _ = 1, 5 do pdMain = captureDrawText(function() bApp.run(EVT_VIRTUAL_NEXT) end) end
    assertContains(pdMain, "Review", "Practice Director menu includes new Review row")
    bApp.run(EVT_VIRTUAL_ENTER)
    local revLoad = settle(bApp, 5)
    assertContains(revLoad, "REVIEW", "mpd_laps rev=true renders REVIEW header")
    assertTrue(hasText(revLoad, "Loading.") or hasText(revLoad, "Loading..") or hasText(revLoad, "Loading..."), "Review shows animated Loading... before first 0x14 packet")
    local p14 = { 0xEA, 0xCE, 0x53, 0x14, 0xFD, 0, 0, 1, 5, 0, 1, 1 }
    local pn = "CaptainF"; for i = 1, 8 do p14[12 + i] = string.byte(pn, i) end
    p14[21] = 5; p14[22] = 0; p14[23] = 100; p14[24] = 4
    for i = 25, 56 do p14[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = p14 }
    local p14Full = { 0xEA, 0xCE, 0x53, 0x14, 0xFC, 0, 0, 1, 1 }
    local fnm = "CaptainFalcon"
    for i = 1, 15 do p14Full[9 + i] = (i <= #fnm) and string.byte(fnm, i) or 0 end
    for i = 25, 56 do p14Full[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = p14Full }
    settle(bApp, 2)
    txLog = {}
    bApp.run(EVT_VIRTUAL_ENTER) -- select pilot 1 for Practice RSSI Review!
    local saw35 = nil
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 0x35 and f.data[7] == 1 and f.data[8] == 2 then saw35 = f.data[5] end
    end
    assertTrue(saw35 ~= nil, "selecting pilot in Practice Review sends CMD 0x35 with slot=1, arg1=2")
    p14[6] = saw35
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = p14 }
    local rssiLoading = settle(bApp, 6)
    assertContains(rssiLoading, "RSSI CaptainFalcon", "mrd_rssi header displays full long pilot name without 9-char truncation")
    assertNotContains(rssiLoading, "ADD CROSSING", "while Practice RSSI Review is still Loading..., ADD CROSSING button is disabled & empty")
    txLog = {}
    bApp.run(EVT_VIRTUAL_ENTER) -- pressing ENTER while Loading... must NOT enter Add Crossing mode!
    assertNotContains(captureDrawText(function() bApp.run(0) end), "ADD: ROLL", "ENTER while Loading... must not activate ADD CROSSING")
    txLog = {}
    nowTick = nowTick + 40; bApp.run(0)
    local polledB7 = false
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 1 and f.data[7] == 0x1B and bit32.band(f.data[8] or 0, 0xBF) == 0xBF then polledB7 = true end
    end
    assertTrue(polledB7, "Practice mrd_rssi opens directly at latest 20s window (Page 0x1B offset 0xBF / zoom=7)")
    -- Encode nExtra=2 (3 pages: 5,6,7) in d[11] bits 6..7 (20 + 2*64 = 148)
    local w1B = { 0xEA, 0xCE, 0x53, 0x1B, 0x0C, 0, 0x80 + 36, 2, 0, 0, 20 + 2 * 64, 14, 30, 0, 0, 0, 0x10 }
    for i = 18, 56 do w1B[i] = 0x44 end
    local thumbX7 = nil
    local origFill = lcd.drawFilledRectangle
    lcd.drawFilledRectangle = function(x, y, w, h, f)
      if y == 48 and h == 2 then thumbX7 = x end
      return origFill(x, y, w, h, f)
    end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = w1B }
    local rssiLoaded = settle(bApp, 1)
    lcd.drawFilledRectangle = origFill
    assertContains(rssiLoaded, "ADD CROSSING", "once Practice 0x1B packet arrives, ADD CROSSING button becomes active")
    assertContains(rssiLoaded, "<", "Practice 0x1B latest 20s window enables < softkey to scroll backward into earlier laps")
    assertTrue(thumbX7 ~= nil and thumbX7 > 60, "Practice mrd_rssi renders horizontal scrollbar thumb on right end at zoom=7")
    bApp.run(EVT_VIRTUAL_ENTER) -- enter chart (selects L1, first crossing on zoom=7)
    txLog = {}
    nowTick = nowTick + 40
    bApp.run(EVT_VIRTUAL_PREV) -- rolling jog wheel left past first crossing scrolls window to zoom=6 (0xBE)!
    local polledB6 = false
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 1 and f.data[7] == 0x1B and bit32.band(f.data[8] or 0, 0xBF) == 0xBE then polledB6 = true end
    end
    assertTrue(polledB6, "rolling jog wheel left inside chart scrolls directly to previous 20s window (0xBE / zoom=6)")
    -- Feed a flat 0-crossing packet on zoom=6 (sf bit 2 = 0 -> 0x08) and confirm we stay in chart pan mode with thumb moved left!
    local thumbX6 = nil
    lcd.drawFilledRectangle = function(x, y, w, h, f)
      if y == 48 and h == 2 then thumbX6 = x end
      return origFill(x, y, w, h, f)
    end
    local w1BFlat = { 0xEA, 0xCE, 0x53, 0x1B, 0x08, 0, 0xC0 + 36, 2, 0, 0, 20 + 2 * 64, 0, 0, 0, 0, 0, 0x10 }
    for i = 18, 56 do w1BFlat[i] = 0x14 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = w1BFlat }
    local flatDrawn = settle(bApp, 1)
    lcd.drawFilledRectangle = origFill
    assertContains(flatDrawn, "SCROLL: ROLL", "flat 0-crossing window stays inside chart scroll mode instead of exiting")
    assertContains(flatDrawn, "ENTER: Add", "flat 0-crossing window offers ENTER: Add inside chart")
    assertTrue(thumbX6 ~= nil and thumbX6 < thumbX7, "horizontal scrollbar thumb moves left when scrolling from zoom=7 to zoom=6")
    -- Roll right back to zoom=7 and scratch L1!
    bApp.run(EVT_VIRTUAL_NEXT)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = w1B }
    settle(bApp, 1)
    bApp.run(EVT_VIRTUAL_ENTER) -- open crossing modal on L1
    bApp.run(EVT_VIRTUAL_NEXT) -- Scratch
    txLog = {}
    bApp.run(EVT_VIRTUAL_ENTER)
    local sawPracScr = false
    for _, f in ipairs(txLog) do
      if f.data and f.data[6] == 0x1B and bit32.band(f.data[7] or 0, 0xF8) == (6 * 16 + 8) then sawPracScr = true end
    end
    assertTrue(sawPracScr, "Practice RSSI Scratch at zoom=7 preserves CMD 0x1B op=6 and practice bit 0x08 without zoom overflow")

    -- 3) Monochrome Offline Modal RETRY <-> CANCEL + animated RETRYING... and modal y=11 (no title bar overlap)
    local rdRun = bootMono("mrd_run", { mySlot = 1, myName = "OneEye", canDirect = true })
    local r11 = { 0xEA, 0xCE, 0x53, 0x11, 0x03, 0x33, 100, 0, 0, 1 }
    for i = 11, 56 do r11[i] = 0 end
    local hNm = "W1-H1"; for i = 1, #hNm do r11[10 + i] = string.byte(hNm, i) end
    r11[16] = 4
    local s1 = "OneEye"; for i = 1, #s1 do r11[16 + i] = string.byte(s1, i) end
    r11[23] = 0x11; r11[24] = 0x41; r11[25] = 0xB2; r11[26] = 0x04 -- R1, pos=1 (0x40), laps=1/3, 12.02 (1202 cs)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = r11 }
    local runDrawn = settle(rdRun, 2)
    assertContains(runDrawn, "1", "mrd_run renders bare rank 1 without P prefix")
    assertContains(runDrawn, "R1", "mrd_run renders channel R1 after rank")
    assertContains(runDrawn, "1/3", "mrd_run renders compact 1/3 lap count without L prefix")
    assertContains(runDrawn, "12.02", "mrd_run renders 12.02 lap time without s unit")
    assertNotContains(runDrawn, "P1", "mrd_run drops P1 prefix")
    assertNotContains(runDrawn, "L1/3", "mrd_run drops L1/3 prefix")
    assertNotContains(runDrawn, "12.02s", "mrd_run drops s unit")

    -- Advance clock > 420 ticks without packets -> triggers tall (h=49) CONNECTION LOST modal at y=11 with WI-FI & RETRY INSIDE at y=46, h=10!
    nowTick = nowTick + 500
    local modalRectY, modalRectH, softkeyErased, inModalWifi = nil, nil, false, false
    local oRc, oFl = lcd.drawRectangle, lcd.drawFilledRectangle
    lcd.drawRectangle = function(x, y, w, h, fl)
      if x == 4 and w == 118 then modalRectY, modalRectH = y, h end
      return oRc(x, y, w, h, fl)
    end
    lcd.drawFilledRectangle = function(x, y, w, h, fl)
      if x == 0 and y == 52 and w == 128 and h == 12 and fl == (ERASE or 0) then softkeyErased = true end
      if x == 8 and y == 46 and h == 10 and fl == (FORCE or 0) then inModalWifi = true end
      return oFl(x, y, w, h, fl)
    end
    local offDrawn = captureDrawText(function() rdRun.run(0) end)
    lcd.drawRectangle, lcd.drawFilledRectangle = oRc, oFl
    assertContains(offDrawn, "CONNECTION LOST", "offline modal initially shows CONNECTION LOST")
    assertContains(offDrawn, "WI-FI", "offline modal shows WI-FI button")
    assertContains(offDrawn, "RETRY", "offline modal initially shows RETRY button")
    assertEq(modalRectY, 11, "offline modal frame starts at y=11 so it never overlaps the y=0..9 page title bar")
    assertEq(modalRectH, 49, "offline modal frame is 49px tall (y=11..59) so WI-FI & RETRY fit inside the modal")
    assertTrue(softkeyErased, "offline modal erases underlying y=52..63 softkey bar so background buttons never peek out")
    assertTrue(inModalWifi, "offline modal draws focused WI-FI button inside modal frame at x=8, y=46, h=10")

    -- Focus RETRY (NEXT) and press ENTER -> switches to animated RETRYING... + CANCEL!
    rdRun.run(EVT_VIRTUAL_NEXT)
    local tryDrawn = captureDrawText(function() rdRun.run(EVT_VIRTUAL_ENTER) end)
    assertTrue(hasText(tryDrawn, "RETRYING.") or hasText(tryDrawn, "RETRYING..") or hasText(tryDrawn, "RETRYING..."), "clicking RETRY shows animated RETRYING... title")
    assertContains(tryDrawn, "CANCEL", "clicking RETRY changes button to CANCEL")
    local cancelDrawn = captureDrawText(function() rdRun.run(EVT_VIRTUAL_ENTER) end)
    assertContains(cancelDrawn, "CONNECTION LOST", "clicking CANCEL restores CONNECTION LOST")
    assertContains(cancelDrawn, "RETRY", "clicking CANCEL restores RETRY button")

    -- 3b) Monochrome Signals (m_spec & m_sig) server restart -> clean tall CONNECTION LOST modal with inner buttons over Signals + auto-dismiss on reconnect!
    LCD_W, LCD_H = 128, 64
    local sigSpec = bootMono("m_spec", { isRace = true, retPage = "mrd_menu", mySlot = 1, myName = "OneEye", canDirect = true })
    pushLiveSigFrame(true)
    settle(sigSpec, 2)
    nowTick = nowTick + 500 -- server restarted -> no heartbeat for 5s!
    local sigErasedModal, sigErasedBtns, sigWifiFoc = false, false, false
    lcd.drawFilledRectangle = function(x, y, w, h, fl)
      if x == 4 and y == 11 and w == 118 and h == 49 and fl == (ERASE or 0) then sigErasedModal = true end
      if x == 0 and y == 52 and w == 128 and h == 12 and fl == (ERASE or 0) then sigErasedBtns = true end
      if x == 8 and y == 46 and h == 10 and fl == (FORCE or 0) then sigWifiFoc = true end
      return oFl(x, y, w, h, fl)
    end
    local sigOff = captureDrawText(function() sigSpec.run(0) end)
    lcd.drawFilledRectangle = oFl
    assertContains(sigOff, "CONNECTION LOST", "Signals page displays CONNECTION LOST modal when server heartbeat stops")
    assertContains(sigOff, "No server heartbeat", "Signals offline modal displays No server heartbeat")
    assertTrue(sigErasedModal, "Signals offline modal erases 49px tall modal body over spectrum bars")
    assertTrue(sigErasedBtns, "Signals offline modal erases y=52..63 over R1..R4 pills so background never peeks around modal")
    assertTrue(sigWifiFoc, "Signals offline modal focuses WI-FI button inside modal at x=8, y=46, h=10")
    sigSpec.run(EVT_VIRTUAL_NEXT) -- move focus to RETRY
    local sigTry = captureDrawText(function() sigSpec.run(EVT_VIRTUAL_ENTER) end)
    assertContains(sigTry, "CANCEL", "Signals offline modal RETRY toggles to CANCEL with animated RETRYING...")
    pushLiveSigFrame(true) -- server finishes restarting!
    local sigBack = settle(sigSpec, 2)
    assertNotContains(sigBack, "No server heartbeat", "Signals offline modal auto-dismisses as soon as server heartbeat resumes")

    -- 4) Monochrome Profile SIGN OUT vertical centering (y=52, h=12, text y=55)
    local rpProf = bootMono("mr_cfg", { tab = 4, mySlot = 1, myName = "OneEye" })
    local btnBoxY, btnBoxH, signOutY = nil, nil, nil
    local oF3, oR3, oT3 = lcd.drawFilledRectangle, lcd.drawRectangle, lcd.drawText
    lcd.drawFilledRectangle = function(x, y, w, h, fl)
      if y >= 50 then btnBoxY, btnBoxH = y, h end
      return oF3(x, y, w, h, fl)
    end
    lcd.drawRectangle = function(x, y, w, h, fl)
      if y >= 50 then btnBoxY, btnBoxH = y, h end
      return oR3(x, y, w, h, fl)
    end
    lcd.drawText = function(x, y, s, fl)
      if s == "SIGN OUT" then signOutY = y end
      return oT3(x, y, s, fl)
    end
    rpProf.run(0)
    lcd.drawFilledRectangle, lcd.drawRectangle, lcd.drawText = oF3, oR3, oT3
    assertEq(btnBoxY, 52, "mr_cfg Profile button starts at y=52")
    assertEq(btnBoxH, 12, "mr_cfg Profile button has even height h=12")
    assertEq(signOutY, 55, "SIGN OUT text sits at y=55 (exact 2px top / 2px bottom inside y=52..63)")

    -- 5) Taranis X9D+ wide Monochrome screen (212x64): RESUME & Wi-Fi pages stretch rows and buttons edge-to-edge!
    LCD_W, LCD_H = 212, 64
    local wBoot = bootMono("mb_boot", { savedTarget = "rd" })
    local maxReTextX, maxReBtnRight = 0, 0
    local oT4, oF4, oR4 = lcd.drawText, lcd.drawFilledRectangle, lcd.drawRectangle
    lcd.drawText = function(x, y, s, fl)
      if y >= 11 and y <= 45 and x > maxReTextX then maxReTextX = x end
      return oT4(x, y, s, fl)
    end
    lcd.drawFilledRectangle = function(x, y, w, h, fl)
      if y == 52 and (x + w) > maxReBtnRight then maxReBtnRight = x + w end
      return oF4(x, y, w, h, fl)
    end
    lcd.drawRectangle = function(x, y, w, h, fl)
      if y == 52 and (x + w) > maxReBtnRight then maxReBtnRight = x + w end
      return oR4(x, y, w, h, fl)
    end
    wBoot.run(0)
    assertTrue(maxReTextX >= 205, "212x64 Taranis RESUME right-aligned status reaches right edge (>=205, not 125)")
    assertEq(maxReBtnRight, 212, "212x64 Taranis RESUME bottom button reaches x+w=212")

    local wWifi = bootMono("mb_wifi", { startup = true })
    local wifiBtns = {}
    lcd.drawFilledRectangle = function(x, y, w, h, fl)
      if y == 52 then wifiBtns[#wifiBtns + 1] = { x = x, r = x + w } end
      return oF4(x, y, w, h, fl)
    end
    lcd.drawRectangle = function(x, y, w, h, fl)
      if y == 52 then wifiBtns[#wifiBtns + 1] = { x = x, r = x + w } end
      return oR4(x, y, w, h, fl)
    end
    wWifi.run(0)
    lcd.drawText, lcd.drawFilledRectangle, lcd.drawRectangle = oT4, oF4, oR4
    assertEq(#wifiBtns, 3, "212x64 Taranis Wi-Fi renders 3 bottom softkeys (SCAN, SAVED, MORE)")
    assertEq(wifiBtns[1].x, 0, "SCAN starts at x=0")
    assertEq(wifiBtns[3].r, 212, "MORE stretches to right edge x+w=212 (not stopping at 128)")

    -- 6) mrd_menu Run row semantics (7px pause icon || when paused, READY text instead of checkmark when unstarted) & mrd_pil Queue 16-char names + Filter: All Pilots!
    LCD_W, LCD_H = 128, 64
    local rdM = bootMono("mrd_menu", { mySlot = 1, myName = "OneEye", canDirect = true })
    local p11 = { 0xEA, 0xCE, 0x53, 0x11, 0x01, 0x31, 0, 0x40, 0, 1 } -- phase=1 (READY), raceLife=1 (Paused: 0x40>>6 == 1)
    for i = 11, 56 do p11[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = p11 }
    local pauseBars = 0
    local oFp = lcd.drawFilledRectangle
    lcd.drawFilledRectangle = function(x, y, w, h, fl)
      if w == 2 and h == 7 and (x == 117 or x == 120) then pauseBars = pauseBars + 1 end
      return oFp(x, y, w, h, fl)
    end
    rdM.run(0)
    lcd.drawFilledRectangle = oFp
    assertEq(pauseBars, 2, "mrd_menu Run row renders the exact 2x7 + 2x7 paused icon || from SELECT EVENT when race is paused")
    p11[8] = 0x00 -- raceLife=0 (Active), phase=1 (READY)
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = p11 }
    local actReady = settle(rdM, 1)
    assertContains(actReady, "READY", "mrd_menu Run row shows READY (never a misleading checkmark) when race is active and waiting to start next heat")

    local rdQ = bootMono("mrd_pil", { tab = 6, mySlot = 1, myName = "OneEye", canDirect = true })
    local wQ = { 0xEA, 0xCE, 0x53, 0x12, 0x29, 0x80, 1, 1, 0, 1 } -- flags=0x20|0x08|0x01 (wide 16-char Queue)
    for i = 11, 56 do wQ[i] = 0 end
    local longQ = "CaptainVanover"
    for i = 1, #longQ do wQ[10 + i] = string.byte(longQ, i) end
    wQ[27] = 0x11; wQ[28] = 1; wQ[29] = 1 -- R1, slot=1, QUEUED
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = wQ }
    local qTxt = settle(rdQ, 2)
    assertContains(qTxt, "Filter: All Pilots", "mrd_pil Queue filter row displays 'Filter: All Pilots' matching Pilots roster")
    assertContains(qTxt, "CaptainVanover", "mrd_pil Queue displays full 14-char pilot name CaptainVanover without 6-char truncation")
    assertContains(qTxt, "QUEUED", "mrd_pil Queue displays QUEUED status alongside full pilot name")
  end)
end)

test("Monochrome Peek Coverflow Carousel (m_car.lua) & Settings Menu Style (CAR <-> LIST) across RD, PD, RP, and PP", function()
  withMonoEnv(nil, function()
    -- 1) Race Director m_car: renders 14x14 pixel icon points, bold hero card, peeking neighbors, live status pill, and Settings CAR -> LIST -> CAR round-trip!
    local app = bootMono("m_car", { app = "rd", mySlot = 1, myName = "OneEye", canDirect = true })
    local pts = 0
    local oPt = lcd.drawPoint
    lcd.drawPoint = function(x, y, fl)
      pts = pts + 1
      return oPt(x, y, fl)
    end
    local d0 = captureDrawText(function() app.run(0) end)
    lcd.drawPoint = oPt
    assertTrue(pts > 30, "m_car draws 14x14 pixel icons via lcd.drawPoint")
    assertContains(d0, "RACE DIRECTOR", "m_car RD header")
    assertContains(d0, "DIR", "m_car RD top-right [DIR] pill")
    assertContains(d0, "TRACK", "m_car RD starts on Card 1 TRACK")
    assertContains(d0, "MIN 4s", "m_car RD TRACK status pill")
    assertContains(d0, "PIL", "m_car RD right peek tag PIL")

    -- Roll CW to RUN (Card 3 when non-OQ: TRACK -> PILOTS -> RUN) and verify live 0x11 status pill updates
    app.run(EVT_VIRTUAL_NEXT) -- PILOTS
    local dPil = captureDrawText(function() app.run(0) end)
    assertContains(dPil, "TRK", "m_car left peek tag TRK when on PILOTS")
    assertContains(dPil, "PILOTS", "m_car center card PILOTS")
    assertContains(dPil, "RUN", "m_car right peek tag RUN")

    local p11 = { 0xEA, 0xCE, 0x53, 0x11, 0x01, 0x03, 0, 0x00, 0, 2 } -- phase=3 (RACING), heatIdx=2
    local lbl = "W1-H2"; for i = 1, #lbl do p11[10 + i] = string.byte(lbl, i) end
    p11[16] = 6
    for i = 17, 56 do p11[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = p11 }
    local dRun = captureDrawText(function() app.run(EVT_VIRTUAL_NEXT) end)
    assertContains(dRun, "RUN", "m_car center card RUN")
    assertContains(dRun, "W1-H2 RACING", "m_car RUN card status pill displays live heat & phase")

    -- Roll CW to SETTINGS (last card), open mrd_cfg tab 10, switch Menu Style CAR -> LIST, and press RTN -> lands on mrd_menu!
    for _ = 1, 10 do app.run(EVT_VIRTUAL_NEXT) end
    local dSet = captureDrawText(function() app.run(0) end)
    assertContains(dSet, "SETTINGS", "m_car reaches SETTINGS card")
    app.run(EVT_VIRTUAL_ENTER) -- transition to mrd_cfg tab 10
    local cfgDrawn = settle(app, 4)
    assertContains(cfgDrawn, "SETTINGS", "mrd_cfg tab 10 header")
    assertContains(cfgDrawn, "Menu Style", "mrd_cfg tab 10 includes Menu Style row")
    assertContains(cfgDrawn, "CAR", "Menu Style defaults to CAR")
    app.run(EVT_VIRTUAL_NEXT) -- E-Stop
    app.run(EVT_VIRTUAL_NEXT) -- Menu Style
    app.run(EVT_VIRTUAL_ENTER) -- edit Menu Style
    app.run(EVT_VIRTUAL_NEXT) -- CAR -> LIST
    app.run(EVT_VIRTUAL_ENTER) -- commit LIST
    assertEq(__HOST_SD_FILES["/LOGS/slaprf_menu.txt"], "list,drone,chrono", "RD Settings persists list,drone,chrono to /LOGS/slaprf_menu.txt")
    app.run(EVT_VIRTUAL_EXIT) -- RTN from mrd_cfg -> mrd_menu (since Menu Style is now LIST!)
    local listDrawn = settle(app, 4)
    assertContains(listDrawn, "Current View", "RTN after switching Menu Style to LIST opens classic mrd_menu list view")

    -- Re-open RD Settings from mrd_menu and switch LIST -> CAR -> RTN returns to m_car!
    for _ = 1, 10 do app.run(EVT_VIRTUAL_NEXT) end
    app.run(EVT_VIRTUAL_ENTER)
    settle(app, 4)
    app.run(EVT_VIRTUAL_NEXT); app.run(EVT_VIRTUAL_NEXT)
    app.run(EVT_VIRTUAL_ENTER); app.run(EVT_VIRTUAL_NEXT); app.run(EVT_VIRTUAL_ENTER)
    assertEq(__HOST_SD_FILES["/LOGS/slaprf_menu.txt"], "carousel,drone,chrono", "RD Settings persists carousel,drone,chrono")
    app.run(EVT_VIRTUAL_EXIT)
    local backCar = settle(app, 4)
    assertContains(backCar, "SETTINGS", "RTN after switching Menu Style to CAR returns to m_car remembering active card")

    -- 2) Practice Pilot m_car -> Settings (mp_tabs tab 5) CAR -> LIST -> CAR
    local ppApp = bootMono("m_car", { app = "pp", mySlot = 1, myName = "OneEye", canDirect = false })
    local ppD = captureDrawText(function() ppApp.run(0) end)
    assertContains(ppD, "PRACTICE PILOT", "m_car PP header")
    assertContains(ppD, "MY PRACTICE", "m_car PP Card 1 MY PRACTICE")
    assertContains(ppD, "VTX", "m_car PP right peek tag VTX")
    for _ = 1, 5 do ppApp.run(EVT_VIRTUAL_NEXT) end
    ppApp.run(EVT_VIRTUAL_ENTER) -- open mp_tabs tab 5 (SETTINGS)
    local ppSet = settle(ppApp, 4)
    assertContains(ppSet, "Menu Style", "mp_tabs Settings includes Menu Style")
    ppApp.run(EVT_VIRTUAL_NEXT) -- focus Menu Style
    ppApp.run(EVT_VIRTUAL_ENTER); ppApp.run(EVT_VIRTUAL_NEXT); ppApp.run(EVT_VIRTUAL_ENTER) -- CAR -> LIST
    ppApp.run(EVT_VIRTUAL_EXIT)
    local ppList = settle(ppApp, 4)
    assertContains(ppList, "My Practice", "PP RTN in LIST mode opens classic mp_run tab 0 list")

    -- 3) Practice Director m_car -> Settings (mpd_pil tab 7) CAR -> LIST -> mpd_run tab 0
    __HOST_SD_FILES["/LOGS/slaprf_menu.txt"] = nil
    local pdApp = bootMono("m_car", { app = "pd", mySlot = 1, myName = "OneEye", canDirect = true })
    local pdD = captureDrawText(function() pdApp.run(0) end)
    assertContains(pdD, "PRACTICE DIR", "m_car PD header")
    assertContains(pdD, "TRACK", "m_car PD Card 1 TRACK")
    for _ = 1, 10 do pdApp.run(EVT_VIRTUAL_NEXT) end
    pdApp.run(EVT_VIRTUAL_ENTER) -- open mpd_pil tab 7 (SETTINGS)
    local pdSet = settle(pdApp, 4)
    assertContains(pdSet, "Menu Style", "mpd_pil tab 7 Settings includes Menu Style")
    pdApp.run(EVT_VIRTUAL_ENTER); pdApp.run(EVT_VIRTUAL_NEXT); pdApp.run(EVT_VIRTUAL_ENTER) -- CAR -> LIST
    pdApp.run(EVT_VIRTUAL_EXIT)
    local pdList = settle(pdApp, 4)
    assertContains(pdList, "Current View", "PD RTN in LIST mode opens classic mpd_run tab 0 list")

    -- 4) Race Pilot m_car -> Settings (mr_cfg tab 6) CAR -> LIST -> mr_run tab 0
    __HOST_SD_FILES["/LOGS/slaprf_menu.txt"] = nil
    local rpApp = bootMono("m_car", { app = "rp", mySlot = 1, myName = "OneEye", canDirect = true })
    local rpD = captureDrawText(function() rpApp.run(0) end)
    assertContains(rpD, "RACE PILOT", "m_car RP header")
    assertContains(rpD, "MY RACE", "m_car RP Card 1 MY RACE")
    for _ = 1, 8 do rpApp.run(EVT_VIRTUAL_NEXT) end
    rpApp.run(EVT_VIRTUAL_ENTER) -- open mr_cfg tab 6 (SETTINGS)
    local rpSet = settle(rpApp, 4)
    assertContains(rpSet, "Menu Style", "mr_cfg tab 6 Settings includes Menu Style")
    rpApp.run(EVT_VIRTUAL_NEXT) -- focus Menu Style
    rpApp.run(EVT_VIRTUAL_ENTER); rpApp.run(EVT_VIRTUAL_NEXT); rpApp.run(EVT_VIRTUAL_ENTER) -- CAR -> LIST
    rpApp.run(EVT_VIRTUAL_EXIT)
    local rpList = settle(rpApp, 4)
    assertContains(rpList, "My Race", "RP RTN in LIST mode opens classic mr_run tab 0 list")

    -- 5) Authentication ON vs OFF: both open mode and auth mode Profile render a single SIGN OUT button without SWITCH or UNPAIR
    local mpOpen = bootMono("mp_tabs", { tab = 4, mySlot = 1, myName = "OneEye" })
    local openProfTxt = captureDrawText(function() mpOpen.run(0) end)
    assertContains(openProfTxt, "SIGN OUT", "open-mode Profile renders SIGN OUT")
    assertNotContains(openProfTxt, "SWITCH", "open-mode Profile omits SWITCH")
    assertNotContains(openProfTxt, "UNPAIR", "open-mode Profile omits UNPAIR")

    local feAuth = { 0xEA, 0xCE, 0x53, 0x15, 0x18, 0xFE, 1, 1, 0x14 }
    for i = 10, 56 do feAuth[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = feAuth }
    nowTick = nowTick + 50
    local authProfTxt = captureDrawText(function() mpOpen.run(0) end)
    assertContains(authProfTxt, "SIGN OUT", "auth-mode Profile renders SIGN OUT")
    assertNotContains(authProfTxt, "UNPAIR", "auth-mode Profile omits UNPAIR")

    local mbAuth = bootMono("mb_boot", { skipSplash = true, step = 2, mySlot = 1, myName = "OneEye" })
    local uAuth = { 0xEA, 0xCE, 0x53, 0x1C, 0xE4, 1, 0x14, 0, 1, 0 }
    local cs = "OneEye  "
    for i = 1, 8 do uAuth[10 + i] = string.byte(cs, i) end
    for i = 19, 56 do uAuth[i] = 0 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = uAuth }
    nowTick = nowTick + 50
    local mbAuthTxt = captureDrawText(function() mbAuth.run(0) end)
    assertContains(mbAuthTxt, "SIGN IN", "auth-mode Step 2 renders SIGN IN")
    assertContains(mbAuthTxt, "NOT ME", "auth-mode Step 2 renders NOT ME to return to binding phrase login")
    mbAuth.run(EVT_VIRTUAL_NEXT)
    mbAuth.run(EVT_VIRTUAL_ENTER)
    local kbTxt = settle(mbAuth, 5)
    assertContains(kbTxt, "SPC", "auth-mode NOT ME opens binding phrase keyboard instead of roster picker")

    -- 6) Monochrome Practice Pilot Channels (mp_tabs tab 2): LEAVE TRACK softkey and active R3 YOU / SHAR cell send 0x48 (arg0=1) and release immediately
    local mpLeave = bootMono("mp_tabs", { tab = 2, mySlot = 3, myName = "Rob" })
    local function pushPracR3(onTrackFlag, cellSt)
      local p = { 0xEA, 0xCE, 0x53, 0x15, onTrackFlag and 0x1A or 0x10, 3, 0x13, 0, 1, 1 }
      local nm = "Rob    "
      for i = 1, 7 do p[10 + i] = string.byte(nm, i) end
      for i = 18, 56 do p[i] = 0 end
      p[25 + (3 - 1) * 4] = cellSt or 1 -- R3 cell status (1=YOU, 3=SHAR)
      local who = "ONE"
      for i = 1, 3 do p[25 + (3 - 1) * 4 + i] = string.byte(who, i) end
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = p }
    end
    pushPracR3(true, 1)
    nowTick = nowTick + 50
    local r3Txt = captureDrawText(function() mpLeave.run(0) end)
    assertContains(r3Txt, "USING R3", "mp_tabs header shows USING R3 when onTrack on R3")
    assertContains(r3Txt, "R3 YOU", "mp_tabs grid shows R3 YOU")
    assertContains(r3Txt, "LEAVE TRACK", "mp_tabs softkey shows LEAVE TRACK when onTrack")

    -- 6a) Pressing ENTER on R3 YOU cell sends 0x48 (PILOT_PRAC_TOGGLE_PIT) with arg0=1 (never 0x47 with ch=0) and clears R3 YOU -> R3 FREE
    mpLeave.run(EVT_VIRTUAL_NEXT); mpLeave.run(EVT_VIRTUAL_NEXT) -- focus R3 (cell 3)
    txLog = {}
    local afterCellRel = captureDrawText(function() mpLeave.run(EVT_VIRTUAL_ENTER) end)
    local saw48Cell, saw47Zero = false, false
    for _, t in ipairs(txLog) do
      if t.cmd == 0x2D and t.data then
        if t.data[6] == 0x48 and t.data[7] == 1 then saw48Cell = true end
        if t.data[6] == 0x47 and t.data[7] == 0 then saw47Zero = true end
      end
    end
    assertTrue(saw48Cell, "pressing ENTER on R3 YOU must send opcode 0x48 with arg0=1 (explicit pit release)")
    assertFalse(saw47Zero, "pressing ENTER on R3 YOU must never send silent no-op 0x47 arg0=0")
    assertContains(afterCellRel, "R3 FREE", "optimistic release immediately flips R3 YOU -> R3 FREE")
    assertContains(afterCellRel, "NOT ON TRACK", "optimistic release immediately flips softkey to NOT ON TRACK")

    -- 6b) Pressing ENTER on LEAVE TRACK softkey (even on shared R3 SHAR) sends 0x48 with arg0=1 and flips R3 SHAR -> R3 ONE
    local mpLeaveBtn = bootMono("mp_tabs", { tab = 2, mySlot = 3, myName = "Rob" })
    pushPracR3(true, 3)
    nowTick = nowTick + 50
    mpLeaveBtn.run(0)
    -- Scroll focus down through R1..R8 to the LEAVE TRACK softkey
    for _ = 1, 8 do mpLeaveBtn.run(EVT_VIRTUAL_NEXT) end
    txLog = {}
    local afterSoftLeave = captureDrawText(function() mpLeaveBtn.run(EVT_VIRTUAL_ENTER) end)
    local saw48Leave = false
    for _, t in ipairs(txLog) do
      if t.cmd == 0x2D and t.data and t.data[6] == 0x48 and t.data[7] == 1 then saw48Leave = true end
      if t.cmd == 0x2D and t.data and t.data[6] == 0x47 and t.data[7] == 0 then saw47Zero = true end
    end
    assertTrue(saw48Leave, "LEAVE TRACK softkey must send opcode 0x48 with arg0=1")
    assertFalse(saw47Zero, "LEAVE TRACK softkey must never send silent no-op 0x47 arg0=0")
    assertContains(afterSoftLeave, "R3 ONE", "releasing shared R3 SHAR leaves co-pilot R3 ONE visible")
    assertContains(afterSoftLeave, "NOT ON TRACK", "LEAVE TRACK immediately flips softkey to NOT ON TRACK")

    -- 6c) Stale directory channel byte d[7]=0x13 when onTrack=false (not in session) must display '--', never 'USING R3'
    pushPracR3(false, 0)
    nowTick = nowTick + 150 -- let 130-tick "Left Track" toast expire so right-side header renders
    local offTrkTxt = captureDrawText(function() mpLeaveBtn.run(0) end)
    assertNotContains(offTrkTxt, "USING R3", "off-track pilot with stale directory d[7] must never render USING R3")
    assertContains(offTrkTxt, "--", "off-track pilot header renders --")
  end)
end)
