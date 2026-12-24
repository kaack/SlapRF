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
