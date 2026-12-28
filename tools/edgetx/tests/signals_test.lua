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

test("ui_sig Color Spectrum page omits All pill & channel prefix on bars, drills into dedicated RSSI (Pilot) page, and unwinds back to Spectrum", function()
  local sigMod = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua"))()
  local sig = sigMod.newState()
  assertEq(sig.scope, 0, "default scope is Spectrum (0)")
  local pg0, off0 = sigMod.pollTarget(sig, false)
  assertEq(pg0, 0x14, "Practice Spectrum polls page 0x14")
  assertEq(off0, 0x1E, "Spectrum scope polls 0x1E Spectrum endpoint")

  -- Feed 0xFE 5-pilot multi-band Spectrum frame (R1, F2, E3, A4, I5)
  local spec = { 0xEA, 0xCE, 0x53, 0x1F, 1, 0x20 + 0x10 + 5, 1, 36, 26, 0x01, 0x10, 0xFE }
  local recs = {
    { 1, 0x11, 40, 48, 36 },
    { 2, 0x22, 32, 36, 30 },
    { 3, 0x33, 25, 30, 24 },
    { 4, 0x44, 20, 28, 18 },
    { 5, 0x80 + 0x55, 50, 56, 44 },
  }
  for i = 1, 5 do
    local b = 13 + (i - 1) * 5
    local r = recs[i]
    spec[b], spec[b + 1], spec[b + 2], spec[b + 3], spec[b + 4] = r[1], r[2], r[3], r[4], r[5]
  end
  for i = 38, 56 do spec[i] = 0 end
  spec[53] = 7
  sigMod.parseFrame(sig, spec, function() end)
  assertEq(sig.pilotCount, 5, "decoded 5 active spectrum pilots")

  local namesBySlot = { [1] = "Red5", [2] = "Din", [3] = "MeWo", [4] = "Vanover", [5] = "Headsup" }
  local btns = {}
  local fIdx = 0
  local backToMenuCount = 0
  local function renderNow()
    btns = {}
    return captureDrawText(function()
      sigMod.drawColor(sig, {
        _P = prim, LCD_W = 480, BOLD = BOLD, SMLSIZE = SMLSIZE,
        C = {
          BG = 1, SURF = 2, SURF2 = 3, BORDER = 4, BORD_HI = 5, TEXT = 6, TEXT2 = 7, MUTED = 8,
          ACCENT = 9, GREEN = 10, GREEN_BG = 11, RED = 12, RED_BG = 13, BLUE = 14, AMBER = 15,
        },
        drawBox = function() end,
        drawPill = function(x, y, w, h, txt) lcd.drawText(x, y, txt, 0) end,
        addBtn = function() end,
        addNavBtn = function(x, y, w, h, lbl, dir, bg, fg, bd, act, en, tgt)
          btns[#btns + 1] = { target = tgt, action = act }
        end,
        buttons = btns, getFocusIdx = function() return fIdx end, setFocusIdx = function(v) fIdx = v end,
        resolveName = function(sl) return namesBySlot[sl] end,
        onBack = function() backToMenuCount = backToMenuCount + 1 end,
      })
    end)
  end

  local drawn = renderNow()
  assertContains(drawn, "LIVE SPECTRUM", "Spectrum page renders LIVE SPECTRUM header pill")
  assertNotContains(drawn, "All", "Spectrum page omits redundant All pill")
  assertContains(drawn, "R1", "Spectrum page top header shows R1 channel legend pill")
  assertContains(drawn, "I5", "Spectrum page top header shows I5 channel legend pill")
  assertContains(drawn, "Red5", "Spectrum bottom X-axis shows pilot name without channel prefix")
  assertNotContains(drawn, "R1 Red5", "Spectrum bottom X-axis does not repeat channel prefix before pilot name")
  assertTrue(findBtn(btns, "SIG_PAN_L") == nil, "Spectrum page hides solo pass scrubber")

  local bar5 = findBtn(btns, "SIG_BAR_5")
  assertTrue(bar5 ~= nil, "Spectrum page creates clickable bar hitbox for 5th pilot I5")
  assertEq(bar5.label, "Headsup", "bar hitbox label is pilot callsign without channel prefix")
  bar5.action()
  assertEq(sig.scope, 5, "clicking 5th spectrum bar drills into solo scope 5")
  local pg5, off5 = sigMod.pollTarget(sig, false)
  assertEq(pg5, 0x1B, "5th solo pilot polls hi-bank page 0x1B")
  assertEq(off5, 0x94, "Practice 5th solo pilot polls offset 0x94")

  -- Dedicated solo page renders "RSSI (Headsup)" title without top switcher pills, and Back/RTN unwinds to Spectrum (scope 0)!
  local soloDrawn = renderNow()
  assertContains(soloDrawn, "RSSI (Headsup)", "dedicated solo RSSI page displays RSSI (<Pilot>) in title bar")
  assertTrue(findBtn(btns, "SIG_SCOPE_1") == nil, "dedicated solo RSSI page hides top spectrum channel switcher pills")
  local handled = sigMod.handleColorEvent(sig, EVT_VIRTUAL_EXIT, {})
  assertTrue(handled, "RTN on dedicated solo RSSI page is handled by ui_sig")
  assertEq(sig.scope, 0, "RTN unwinds solo RSSI page back to Spectrum page")
  assertEq(backToMenuCount, 0, "unwinding from solo RSSI page does not exit Signals to main menu")
end)

test("m_spec -> m_sig Monochrome Spectrum & Solo oscilloscope supports channel navigation and enterable threshold pills", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local app = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  app.init({ page = "mrd_menu", mySlot = 1, myName = "FAERRY", canDirect = true })
  for _ = 1, 4 do nowTick = nowTick + 5; app.run(0) end
  local runPkt = { 0xEA, 0xCE, 0x53, 0x11, 0x01, 0x31, 0, 0, 0, 1, 87, 49, 45, 49, 0, 2 }
  for i = 17, 56 do runPkt[i] = 0 end
  for c = 1, 6 do runPkt[16 + c] = string.byte("FAERRY", c) end
  runPkt[23] = 0x11
  for c = 1, 3 do runPkt[26 + c] = string.byte("DIN", c) end
  runPkt[33] = 0x13
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
  app.run(0)
  for _ = 1, 7 do app.run(EVT_VIRTUAL_NEXT) end
  app.run(EVT_VIRTUAL_ENTER) -- opens m_spec!
  for _ = 1, 4 do nowTick = nowTick + 5; app.run(0) end

  -- Feed 0xFE 2-pilot Spectrum packet (R1 FAERRY at -50dB, R3 DIN at -62dB)
  local spec = { 0xEA, 0xCE, 0x53, 0x1F, 1, 0x80 + 0x10 + 2, 2, 40, 30, 0x03, 0, 0xFE,
    1, 0x80 + 0x11, 48, 52, 0,
    2, 0x13, 36, 42, 0 }
  for i = 23, 56 do spec[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = spec }
  local specDrawn1 = captureDrawText(function() app.run(0) end)
  assertContains(specDrawn1, "T2 R1 FAERRY", "m_spec header shows focused column 1 pilot name")
  assertContains(specDrawn1, "-50dB", "m_spec header shows focused column 1 live dBm")
  assertContains(specDrawn1, "R1", "m_spec bottom X-axis shows R1 column")
  assertContains(specDrawn1, "R3", "m_spec bottom X-axis shows R3 column")

  -- Scroll CW to R3 column -> title bar updates immediately to DIN!
  local specDrawn2 = captureDrawText(function() app.run(EVT_VIRTUAL_NEXT) end)
  assertContains(specDrawn2, "T2 R3 DIN", "scrolling m_spec columns updates pilot name in title bar")
  assertContains(specDrawn2, "-62dB", "scrolling m_spec columns updates live dBm in title bar")

  -- Scroll CCW back to R1 and press ENT -> opens solo m_sig for R1 FAERRY!
  app.run(EVT_VIRTUAL_PREV)
  app.run(EVT_VIRTUAL_ENTER)
  for _ = 1, 4 do nowTick = nowTick + 5; app.run(0) end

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

  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeSoloPkt(20, 40, 30, 20) }
  app.run(0)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeSoloPkt(23, 40, 30, 48) }
  app.run(0)
  nowTick = nowTick + 15
  local drawn = captureDrawText(function() app.run(0) end)
  assertContains(drawn, "T2 R1 FAERRY", "clean timer + channel + callsign header in solo m_sig")
  assertContains(drawn, "-50dB", "live updated RSSI reading in header")
  assertNotContains(drawn, "P1/2", "solo m_sig omits redundant P1/2 switcher pill")
  assertContains(drawn, "*E:-58", "enter threshold pill with override marker")
  assertContains(drawn, "X:-68", "exit threshold pill")

  -- 1) Wheel CW while not entered moves focus between Enter and Exit pills without sending threshold nudge
  txLog = {}
  app.run(EVT_VIRTUAL_NEXT)
  for _, e in ipairs(txLog) do assertFalse(e.data and e.data[6] == 0x3A, "moving pill focus must not send threshold nudge") end
  app.run(EVT_VIRTUAL_PREV) -- back to Enter pill (foc=1)

  -- 2) ENT enters Enter pill with dotted 1px ERASE border; wheel nudges threshold; ENT confirms & exits
  app.run(EVT_VIRTUAL_ENTER)
  local erasePts = 0
  local origPt = lcd.drawPoint
  lcd.drawPoint = function(x, y, c)
    if c == ERASE and y >= 52 then erasePts = erasePts + 1 end
    return origPt(x, y, c)
  end
  app.run(0)
  lcd.drawPoint = origPt
  assertTrue(erasePts >= 10, "entered pill renders knocked-out dotted 1px border")

  local nudged = captureDrawText(function() app.run(EVT_VIRTUAL_NEXT) end)
  assertContains(nudged, "*E:-57", "wheel CW while entered optimistically increments enter threshold")
  app.run(EVT_VIRTUAL_ENTER) -- confirms & exits Enter pill

  -- 3) Wheel CW moves to Exit pill; ENT enters; RTN exits pill without leaving m_sig
  app.run(EVT_VIRTUAL_NEXT)
  app.run(EVT_VIRTUAL_ENTER)
  local afterRtn = captureDrawText(function() app.run(EVT_VIRTUAL_EXIT) end)
  assertContains(afterRtn, "T2 R1 FAERRY", "RTN exits Exit pill without leaving m_sig")
end)

test("mrd_menu + m_spec + m_sig never renders SCHEDULE header and RTN unwinds edit -> m_spec -> mrd_menu", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  rd.init({ page = "mrd_menu", mySlot = 1, myName = "FAERRY", canDirect = true })
  for _ = 1, 4 do nowTick = nowTick + 5; rd.run(0) end
  nowTick = nowTick + 20

  local runPkt = { 0xEA, 0xCE, 0x53, 0x11, 0x01, 0x31, 0, 0, 0, 1, 87, 49, 45, 49, 0, 2 }
  for i = 17, 56 do runPkt[i] = 0 end
  local nm = "FAERRY"
  for c = 1, #nm do runPkt[16 + c] = string.byte(nm, c) end
  runPkt[23] = 0x11 -- R1
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
  rd.run(0)

  -- Scroll Race Director landing menu down to "Signals" (row 8) -> opens m_spec
  for _ = 1, 7 do rd.run(EVT_VIRTUAL_NEXT) end
  rd.run(EVT_VIRTUAL_ENTER)
  for _ = 1, 4 do nowTick = nowTick + 5; rd.run(0) end
  pushLiveSigFrame(true)
  nowTick = nowTick + 20
  local specDrawn = captureDrawText(function() rd.run(0) end)
  assertNotContains(specDrawn, "SCHEDULE", "m_spec must not draw SCHEDULE header underneath")
  assertContains(specDrawn, "T1 R1 FAERRY", "m_spec resolves pilot callsign from active heat seats")

  -- ENT drills into solo m_sig for R1 FAERRY
  rd.run(EVT_VIRTUAL_ENTER)
  for _ = 1, 4 do nowTick = nowTick + 5; rd.run(0) end
  pushLiveSigFrame(true)
  rd.run(0)

  -- Enter threshold edit mode on m_sig; 1st RTN cancels edit, 2nd RTN returns to m_spec, 3rd RTN returns to mrd_menu
  rd.run(EVT_VIRTUAL_ENTER)
  local afterFirstRtn = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT) end)
  assertContains(afterFirstRtn, "T1 R1 FAERRY", "first RTN exits threshold edit mode but stays on m_sig")

  rd.run(EVT_VIRTUAL_EXIT)
  for _ = 1, 4 do nowTick = nowTick + 5; rd.run(0) end
  pushLiveSigFrame(true)
  local afterSecondRtn = captureDrawText(function() rd.run(0) end)
  assertContains(afterSecondRtn, "R1", "second RTN returns to m_spec Spectrum channel view")

  rd.run(EVT_VIRTUAL_EXIT)
  for _ = 1, 4 do nowTick = nowTick + 5; rd.run(0) end
  local afterThirdRtn = captureDrawText(function() rd.run(0) end)
  assertContains(afterThirdRtn, "RACE DIRECTOR", "third RTN returns to Race Director landing menu")
end)

test("m_sig monochrome drains >20 queued samples without Lua table stdlib (_G.table == nil)", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  assertTrue(table == nil, "Monochrome Boxer sandbox must have _G.table == nil")
  rd.init({ page = "m_sig", opts = { isRace = false, ret = "mpd_run" }, mySlot = 1, myName = "FAERRY", canDirect = true })
  for _ = 1, 3 do nowTick = nowTick + 5; rd.run(0) end

  -- Push an initial reset frame (seq=1) followed by 3 consecutive delta=11 frames (33 pending samples > 20 cap)
  -- to exercise both multi-pilot p.pend overflow clamping (>20) and per-frame paced draining without table.remove.
  for step = 0, 3 do
    local seq = 1 + step * 11
    local d = { 0xEA, 0xCE, 0x53, 0x1F, 0, 0x08 + 2, 1, seq % 256, math.floor(seq / 256), 36, 26, 11, 1, 0x11, 2, 0x13, 0, 0, 0, 0 }
    for i = 21, 56 do d[i] = 0x55 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 12
    rd.run(0)
  end

  -- Solo-mode burst (solo=0x10, 44 samples, delta=30 > 20 cap) also exercises solo shift1 path
  for step = 0, 1 do
    local seq = 100 + step * 30
    local d = { 0xEA, 0xCE, 0x53, 0x1F, 0, 0x10 + 0x08 + 1, 1, seq % 256, math.floor(seq / 256), 36, 26, 44, 1, 0x11, 0, 0, 0, 0, 0, 0 }
    for i = 21, 56 do d[i] = 0x66 end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
    nowTick = nowTick + 15
    local drawn = captureDrawText(function() rd.run(0) end)
    assertContains(drawn, "T1 R1 P1", "m_sig renders solo oscilloscope trace cleanly with table == nil")
  end
end)

test("Color rd_color & pd_color Signals solo drill-in for pilots 5..8 preserves 0x1B 0x84..0x87 / 0x94..0x97 even when armed and renders Practice Director Review tab", function()
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  local livePkt = { 0xEA, 0xCE, 0x53, 0x13, 0x01, 0, 12, 0, 1, 10, 1, 0 }
  local p1 = "OneEye"; for i = 1, 6 do livePkt[12 + i] = string.byte(p1, i) end
  livePkt[19] = 0x91; livePkt[20] = 1; livePkt[21] = 4; livePkt[22] = 0x34; livePkt[23] = 0x05
  for i = 24, 56 do livePkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = livePkt }
  nowTick = nowTick + 20
  pd.run(0, nil)

  -- Navigate main menu while unarmed: Track(1) -> Pilots(2) -> Run(3) -> Laps(4) -> Review(5) -> Signals(6)
  for _ = 1, 5 do pd.run(EVT_VIRTUAL_NEXT, nil) end
  local spec6 = { 0xEA, 0xCE, 0x53, 0x1F, 0, 0x10 + 6, 1, 36, 26, 0, 0, 0xFE,
    1, 0x11, 30, 35, 0, 2, 0x22, 28, 32, 0, 3, 0x33, 25, 30, 0,
    4, 0x44, 22, 28, 0, 5, 0x55, 48, 54, 0, 6, 0x66, 42, 50, 0 }
  for i = #spec6 + 1, 56 do spec6[i] = 0 end
  pd.run(EVT_VIRTUAL_ENTER, nil) -- enter Signals Spectrum!
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = spec6 }
  nowTick = nowTick + 25
  pd.run(0, nil)
  local clickedBar6 = false
  for _, b in ipairs(pd.hitboxes()) do
    if b.target == "SIG_SCOPE_6" and b.action then b.action(); clickedBar6 = true; break end
  end
  assertTrue(clickedBar6, "6-pilot Color Spectrum renders clickable SIG_SCOPE_6 pill for 6th pilot")

  -- Now arm ch5 = 1000 and verify background solo poll preserves 0x1B 0x95 without setting 0x20 ARMED_OFFSET_BIT!
  local origGetVal = getValue
  getValue = function(src)
    local s = string.lower(tostring(src or ""))
    return (s == "ch5" or src == 5) and 1000 or 0
  end
  txLog = {}
  nowTick = nowTick + 35; pd.run(0, nil)
  local sawClean95, sawCorruptB5 = false, false
  for _, f in ipairs(txLog) do
    if f.data and f.data[6] == 1 and f.data[7] == 0x1B then
      local off = bit32.band(f.data[8] or 0, 0xBF)
      if off == 0x95 then sawClean95 = true end
      if off == 0xB5 then sawCorruptB5 = true end
    end
  end
  assertTrue(sawClean95, "pd_color armed solo poll for 6th pilot preserves Page 0x1B offset 0x95")
  assertFalse(sawCorruptB5, "pd_color never sets ARMED_OFFSET_BIT 0x20 on Page 0x1B (would collide with 0xB0 Practice Waveform)")
  getValue = origGetVal

  -- Also verify Practice Director Color Review tab (5th row on menu: Track->Pilots->Run->Laps->Review)
  local pd2 = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd2.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = livePkt }
  nowTick = nowTick + 20; pd2.run(0, nil)
  for _ = 1, 4 do pd2.run(EVT_VIRTUAL_NEXT, nil) end -- Track(1)->Pilots(2)->Run(3)->Laps(4)->Review(5)
  local sumPkt = { 0xEA, 0xCE, 0x53, 0x14, 0xFD, 0, 0, 1, 12, 0, 1, 1 }
  local n1 = "MinChan "; for i = 1, 8 do sumPkt[12 + i] = string.byte(n1, i) end
  sumPkt[21] = 12; sumPkt[22] = 0; sumPkt[23] = 95; sumPkt[24] = 4
  for i = 25, 56 do sumPkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = sumPkt }
  nowTick = nowTick + 25
  local revDrawn = captureDrawText(function() pd2.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(revDrawn, "Review", "pd_color Review tab renders Review header")
  assertContains(revDrawn, "MinChan", "pd_color Review tab lists recorded pilot MinChan")
end)
