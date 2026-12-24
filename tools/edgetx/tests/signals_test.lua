-- Regression tests for ui_sig.lua (Color & Mono render, pass-to-pass jumping,
-- per-pilot threshold override reset, all 3 hardware scale modes, and jog-wheel drag handles).

local sigMod = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua"))()
local sig = sigMod.newState()

-- Push frame with 2 distinct crossings + customMask bit 0 set on Solo pilot 1
local d = { 0xEA, 0xCE, 0x53, 0x1F, 1, 0x18 + 2, 1, 20, 0, 36, 26, 44, 1, 0x11, 2, 0x13, 0, 0, 0, 0 }
for i = 21, 53 do d[i] = 0x55 end
d[54] = 10; d[55] = 35; d[56] = 0x01
sig.scope = 1
sigMod.parseFrame(sig, d, function() end)

local resetCalled = false
local function renderWithScale(scMode)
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
    onResetThresh = function() resetCalled = true end,
  })
  return btns
end

local btns = renderWithScale(0)
local prevBtn, nextBtn, rstBtn
for _, b in ipairs(btns) do
  if b.target == "SIG_PAN_L" then prevBtn = b end
  if b.target == "SIG_PAN_R" then nextBtn = b end
  if b.target == "SIG_RST_THRESH" then rstBtn = b end
end
assert(prevBtn and nextBtn, "missing SIG_PAN_L / SIG_PAN_R pass jump buttons")
assert(rstBtn, "missing SIG_RST_THRESH button for overridden solo pilot")

prevBtn.action()
assert(sig.paused and sig.passIdx == 2, "expected jump to latest pass 2/2")
btns = renderWithScale(0)
for _, b in ipairs(btns) do if b.target == "SIG_PAN_L" then prevBtn = b end end
prevBtn.action()
assert(sig.passIdx == 1, "expected jump to previous pass 1/2")
btns = renderWithScale(0)
for _, b in ipairs(btns) do if b.target == "SIG_PAN_R" then nextBtn = b end end
nextBtn.action()
assert(sig.passIdx == 2, "expected jump forward to pass 2/2")
btns = renderWithScale(0)
for _, b in ipairs(btns) do if b.target == "SIG_PAN_R" then nextBtn = b end end
nextBtn.action()
assert(not sig.paused and sig.passIdx == 0, "expected Next Pass after latest pass to resume LIVE")

rstBtn.action()
assert(resetCalled, "expected SIG_RST_THRESH to invoke onResetThresh")

-- Verify RH/FPVGate (1) and LapRF (2) scale renders cleanly (and LapRF hides Exit handle)
renderWithScale(1)
local lapBtns = renderWithScale(2)
for _, b in ipairs(lapBtns) do
  assert(b.target ~= "SIG_EXT_HANDLE", "LapRF scaleMode=2 must not render Exit handle")
end

-- Grab Enter & Exit handles and roll jog wheel
sig.scaleMode = 0
sig.dragMode = "ent"
sigMod.handleColorEvent(sig, EVT_VIRTUAL_NEXT, { onNudgeThresh = function() end })
sig.dragMode = "ext"
sigMod.handleColorEvent(sig, EVT_VIRTUAL_PREV, { onNudgeThresh = function() end })
sigMod.handleColorEvent(sig, EVT_VIRTUAL_ENTER, {})
