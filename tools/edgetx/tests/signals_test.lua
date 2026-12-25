-- Regression tests for ui_sig.lua (Color & Mono render, pass-to-pass jumping,
-- per-pilot threshold override reset, all 3 hardware scale modes, and jog-wheel drag handles).

local function makeSigFixture()
  local sigMod = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua"))()
  local sig = sigMod.newState()
  local d = { 0xEA, 0xCE, 0x53, 0x1F, 1, 0x18 + 2, 1, 20, 0, 36, 26, 44, 1, 0x11, 2, 0x13, 0, 0, 0, 0 }
  for i = 21, 53 do d[i] = 0x55 end
  d[54] = 10; d[55] = 35; d[56] = 0x01
  sig.scope = 1
  sigMod.parseFrame(sig, d, function() end)
  return sigMod, sig
end

local function renderSig(sigMod, sig, scMode, onReset)
  sig.scaleMode = scMode
  local btns = {}
  local fIdx = 0
  sigMod.drawColor(sig, {
    _P = prim, LCD_W = 480, BOLD = BOLD, SMLSIZE = SMLSIZE,
    C = {
      BG = 1, SURF = 2, SURF2 = 3, BORDER = 4, BORD_HI = 5, TEXT = 6, TEXT2 = 7, MUTED = 8,
      ACCENT = 9, GREEN = 10, GREEN_BG = 11, RED = 12, RED_BG = 13, BLUE = 14, AMBER = 15,
    },
    drawBox = function() end, drawPill = function() end, addBtn = function() end,
    addNavBtn = function(x, y, w, h, lbl, dir, bg, fg, bd, act, en, tgt)
      btns[#btns + 1] = { target = tgt, action = act }
    end,
    buttons = btns, getFocusIdx = function() return fIdx end, setFocusIdx = function(v) fIdx = v end,
    resolveName = function() return "OneEye" end, onBack = function() end,
    onResetThresh = onReset or function() end,
  })
  return btns
end

local function findBtn(btns, tgt)
  for _, b in ipairs(btns) do
    if b.target == tgt then return b end
  end
  return nil
end

test("ui_sig chronological pass-to-pass jumping and return to LIVE", function()
  local sigMod, sig = makeSigFixture()
  local btns = renderSig(sigMod, sig, 0)
  local prevBtn = findBtn(btns, "SIG_PAN_L")
  local nextBtn = findBtn(btns, "SIG_PAN_R")
  assertTrue(prevBtn and nextBtn, "missing SIG_PAN_L / SIG_PAN_R pass jump buttons")

  prevBtn.action()
  assertTrue(sig.paused, "expected paused after jumping to latest pass")
  assertEq(sig.passIdx, 2, "latest pass index")

  findBtn(renderSig(sigMod, sig, 0), "SIG_PAN_L").action()
  assertEq(sig.passIdx, 1, "previous pass index")

  findBtn(renderSig(sigMod, sig, 0), "SIG_PAN_R").action()
  assertEq(sig.passIdx, 2, "next pass index")

  findBtn(renderSig(sigMod, sig, 0), "SIG_PAN_R").action()
  assertFalse(sig.paused, "expected Next Pass after latest pass to resume LIVE")
  assertEq(sig.passIdx, 0, "passIdx reset on LIVE")
end)

test("ui_sig per-pilot override reset button triggers callback", function()
  local sigMod, sig = makeSigFixture()
  local resetCalled = false
  local btns = renderSig(sigMod, sig, 0, function() resetCalled = true end)
  local rstBtn = findBtn(btns, "SIG_RST_THRESH")
  assertTrue(rstBtn ~= nil, "missing SIG_RST_THRESH button for overridden solo pilot")
  rstBtn.action()
  assertTrue(resetCalled, "expected SIG_RST_THRESH to invoke onResetThresh")
end)

test("ui_sig hardware scales (dBm, RH/FPVGate, LapRF hides Exit handle) and drag handles", function()
  local sigMod, sig = makeSigFixture()
  renderSig(sigMod, sig, 1)
  local lapBtns = renderSig(sigMod, sig, 2)
  assertTrue(findBtn(lapBtns, "SIG_EXT_HANDLE") == nil, "LapRF scaleMode=2 must not render Exit handle")

  sig.scaleMode = 0
  sig.dragMode = "ent"
  sigMod.handleColorEvent(sig, EVT_VIRTUAL_NEXT, { onNudgeThresh = function() end })
  sig.dragMode = "ext"
  sigMod.handleColorEvent(sig, EVT_VIRTUAL_PREV, { onNudgeThresh = function() end })
  sigMod.handleColorEvent(sig, EVT_VIRTUAL_ENTER, {})
end)

test("ui_sig Monochrome drawMono drains 10Hz pending samples via tick and supports pill editing", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local sigMod = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua"))()
  local sig = sigMod.newState()
  sig.scope = 1

  -- Initial solo frame (seq=20, enter=40 -> -58dBm, exit=30 -> -68dBm, 10 samples at level 20 -> -78dB)
  local function makeSoloPkt(seq, enterLvl, exitLvl, sampleLvl)
    local v = bit32.band(sampleLvl, 0x3F)
    local b0 = bit32.bor(v, bit32.lshift(bit32.band(v, 0x03), 6))
    local b1 = bit32.bor(bit32.rshift(v, 2), bit32.lshift(bit32.band(v, 0x0F), 4))
    local b2 = bit32.bor(bit32.rshift(v, 4), bit32.lshift(v, 2))
    local d = { 0xEA, 0xCE, 0x53, 0x1F, 1, 0x18 + 2, 2, bit32.band(seq, 0xFF), bit32.rshift(seq, 8), enterLvl, exitLvl, 12, 1, 0x11, 2, 0x13, 0, 0, 0, 0 }
    for g = 0, 10 do
      local s = 21 + g * 3
      d[s], d[s + 1], d[s + 2] = b0, b1, b2
    end
    d[54], d[55], d[56] = 0, 0, 0x01
    return d
  end

  sigMod.parseFrame(sig, makeSoloPkt(20, 40, 30, 20), function() end)
  local initCount = sig.pilots[1].count
  assertEq(initCount, 12, "initial solo sample count")

  -- Queue 3 new incremental 10Hz samples at higher RSSI (level 48 -> -50dB)
  sigMod.parseFrame(sig, makeSoloPkt(23, 40, 30, 48), function() end)
  assertEq(#sig.pilots[1].pending, 3, "incremental samples queued in pending")

  local monoCtx = {
    LCD_W = 128, LCD_H = 64, SMLSIZE = SMLSIZE, INVERS = INVERS, RIGHT = RIGHT, CENTER = CENTER,
    resolveName = function(slot) return (slot == 1) and "FAERRY" or "DIN" end,
  }
  -- First draw primes tick; advancing 15 ticks (150ms) must drain pending into ring and update live dB header!
  sigMod.drawMono(sig, monoCtx)
  nowTick = nowTick + 15
  local drawn = captureDrawText(function() sigMod.drawMono(sig, monoCtx) end)
  assertTrue(sig.pilots[1].count > initCount, "drawMono must call tick() to drain pending samples")
  assertContains(drawn, "T2 R1 FAERRY", "clean timer + channel + callsign header")
  assertContains(drawn, "-50dB", "live updated RSSI reading in header")
  assertContains(drawn, "P1/2", "pilot selector pill")
  assertContains(drawn, "*E:-58", "enter threshold pill with override marker")
  assertContains(drawn, "X:-68", "exit threshold pill")

  -- Default load state: focused on Pilot pill (monoFocus == 1), NOT entered (monoEntered == false)
  assertEq(sig.monoFocus, 1, "default focus on Pilot switcher pill")
  assertFalse(sig.monoEntered, "default not entered into any pill on load")

  -- 1) While not entered: wheel moves focus across pills [P1/2] -> [*E:-58] -> [X:-68] without changing pilot or thresholds
  local nudges = {}
  local scopeChanges = 0
  local evCtx = {
    onScopeChange = function() scopeChanges = scopeChanges + 1 end,
    onNudgeThresh = function(slot, step, isExit) nudges[#nudges + 1] = { slot = slot, step = step, isExit = isExit } end,
    onBack = function() error("RTN while entered must not exit Signals") end,
  }
  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_NEXT, evCtx)
  assertEq(sig.monoFocus, 2, "wheel CW while not entered moves focus to Enter pill")
  assertFalse(sig.monoEntered, "moving focus does not enter pill")
  assertEq(sig.scope, 1, "pilot unchanged when moving pill focus")
  assertEq(#nudges, 0, "threshold unchanged when moving pill focus")

  -- 2) ENT enters focused Enter pill (monoEntered == true) with dotted 1px ERASE border; wheel nudges threshold; ENT confirms & exits pill!
  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_ENTER, evCtx)
  assertTrue(sig.monoEntered, "first ENT enters Enter threshold pill")
  local erasePts = 0
  local origPt = lcd.drawPoint
  lcd.drawPoint = function(x, y, c)
    if c == ERASE and y >= 53 then erasePts = erasePts + 1 end
    return origPt(x, y, c)
  end
  sigMod.drawMono(sig, monoCtx)
  lcd.drawPoint = origPt
  assertTrue(erasePts >= 10, "entered pill renders knocked-out dotted 1px border")

  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_NEXT, evCtx)
  assertEq(sig.enterLvl, 41, "wheel CW while entered optimistically increments enterLvl")
  assertEq(#nudges, 1, "nudge callback fired")
  assertFalse(nudges[1].isExit, "enter nudge flag")

  -- In-flight stale frame must not snap optimistic enterLvl back during hold window
  sigMod.parseFrame(sig, makeSoloPkt(24, 40, 30, 48), function() end)
  assertEq(sig.enterLvl, 41, "optimistic enterLvl held against stale in-flight packet")

  -- Pressing ENT again confirms & exits Enter pill back to focused-not-entered (monoFocus stays 2)
  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_ENTER, evCtx)
  assertFalse(sig.monoEntered, "second ENT confirms and exits Enter pill")
  assertEq(sig.monoFocus, 2, "focus stays on Enter pill after exiting edit")

  -- 3) Wheel CW moves focus to Exit pill (3); ENT enters; RTN exits pill without calling onBack!
  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_NEXT, evCtx)
  assertEq(sig.monoFocus, 3, "wheel CW moves focus to Exit pill")
  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_ENTER, evCtx)
  assertTrue(sig.monoEntered, "ENT enters Exit pill")
  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_EXIT, evCtx)
  assertFalse(sig.monoEntered, "RTN exits Exit pill without leaving Signals")
  assertEq(sig.monoFocus, 3, "focus remains on Exit pill after RTN")

  -- 4) Wheel CW wraps focus to Pilot pill (1); ENT enters; wheel switches pilot while staying entered!
  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_NEXT, evCtx)
  assertEq(sig.monoFocus, 1, "wheel CW wraps focus to Pilot pill")
  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_ENTER, evCtx)
  assertTrue(sig.monoEntered, "ENT enters Pilot switcher pill")
  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_NEXT, evCtx)
  assertEq(sig.scope, 2, "wheel CW inside Pilot pill switches to Pilot 2")
  assertEq(scopeChanges, 1, "onScopeChange fired")
  assertTrue(sig.monoEntered, "Pilot pill stays entered across wheel turns so multiple pilots can be scrolled")
  sigMod.handleMonoEvent(sig, EVT_VIRTUAL_ENTER, evCtx)
  assertFalse(sig.monoEntered, "second ENT confirms pilot selection and exits Pilot pill")
end)

test("rd_mono Signals tab never renders SCHEDULE header over Signals header and RTN cancels edit first", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_mono.lua"))()
  rd.init({ unified = true, mySlot = 1, myName = "FAERRY" })
  nowTick = nowTick + 20

  -- Feed a Page 0x11 Race Run packet so Race Director is connected with staged heat W1-1
  local runPkt = { 0xEA, 0xCE, 0x53, 0x11, 0x01, 0x31, 0, 0, 0, 1, 87, 49, 45, 49, 0, 2 }
  for i = 17, 56 do runPkt[i] = 0 end
  local nm = "FAERRY"
  for c = 1, #nm do runPkt[16 + c] = string.byte(nm, c) end
  runPkt[23] = 0x11 -- R1
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
  rd.run(0)

  -- Scroll Race Director landing menu down to "Signals" (row 7: Track, Pilots, Run, Schedule, Review, Standings, Signals)
  for _ = 1, 6 do rd.run(EVT_VIRTUAL_NEXT) end
  rd.run(EVT_VIRTUAL_ENTER)
  pushLiveSigFrame(true)
  nowTick = nowTick + 20
  local drawn = captureDrawText(function() rd.run(0) end)
  assertNotContains(drawn, "SCHEDULE", "rd_mono Signals tab must not draw SCHEDULE header underneath")
  assertContains(drawn, "T1 R1 FAERRY", "rd_mono Signals resolves pilot callsign from active heat seats")

  -- Enter threshold edit mode on Signals; pressing RTN must cancel edit mode (staying on Signals), second RTN returns to menu
  rd.run(EVT_VIRTUAL_ENTER)
  local afterFirstRtn = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT) end)
  assertContains(afterFirstRtn, "T1 R1 FAERRY", "first RTN exits threshold edit mode but stays on Signals")
  assertNotContains(afterFirstRtn, "RACE DIRECTOR", "first RTN must not jump back to menu")

  local afterSecondRtn = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT) end)
  assertContains(afterSecondRtn, "RACE DIRECTOR", "second RTN returns to Race Director landing menu")
end)
