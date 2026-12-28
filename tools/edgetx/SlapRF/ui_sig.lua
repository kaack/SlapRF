-- Shared SlapRF Live Start-Gate Signals Oscilloscope Module
-- (/SCRIPTS/TOOLS/SlapRF/ui_sig.lua) — lazy-loaded by Race & Practice Director (Color & Mono)
-- Renders peak-preserving 10 Hz live smoothed RSSI traces with 0 LVGL ops via lcd.drawPoint.

local M = {}

local RING_MAX = 300 -- 30 seconds of 10 Hz history (~3-5 crossings buffered for pause & scrub)
local VIEW_LEN = 64  -- 6.4 seconds visible in chart viewport (~6.5px/sample)
local BAND_CHARS = { [1]="R", [2]="F", [3]="E", [4]="A", [5]="I", [6]="B" }
local mfloor, mabs, mmin, mmax = math.floor, math.abs, math.min, math.max

local function pixLine(pt, x1, y1, x2, y2, col)
  local dx = x2 - x1; if dx < 0 then dx = -dx end
  local dy = y2 - y1; if dy < 0 then dy = -dy end
  local sx = (x1 < x2) and 1 or -1
  local sy = (y1 < y2) and 1 or -1
  local err = dx - dy
  while true do
    pt(x1, y1, col)
    if x1 == x2 and y1 == y2 then break end
    local e2 = err * 2
    if e2 > -dy then err = err - dy; x1 = x1 + sx end
    if e2 <  dx then err = err + dx; y1 = y1 + sy end
  end
end

local function decodeBandChAbove(bc)
  local above = bit32.btest(bc, 0x80)
  local band = bit32.band(bit32.rshift(bc, 4), 0x07)
  local ch = bit32.band(bc, 0x0F)
  local txt = (BAND_CHARS[band] and ch > 0) and (BAND_CHARS[band] .. tostring(ch)) or "--"
  return txt, above
end

local function formatLevel(scaleMode, lvl, withUnit)
  local v = lvl or 0
  if scaleMode == 1 then
    return tostring(v * 4)
  elseif scaleMode == 2 then
    return tostring(v * 50)
  end
  local dbm = -98 + v
  return withUnit and (tostring(dbm) .. "dB") or tostring(dbm)
end

local function newPilotTrace()
  return { slot = 0, ch = "--", above = false, lastLvl = 5, peakLvl = 5, rgb332 = 0, ring = {}, cross = {}, head = 0, count = 0, pending = {}, pendCross = {} }
end

local function readFixedAscii(d, startIdx, maxLen)
  local chars = {}
  for i = 0, maxLen - 1 do
    local b = d[startIdx + i] or 0
    if b == 0 then break end
    if b >= 32 and b <= 126 then chars[#chars + 1] = string.char(b) end
  end
  local s = table.concat(chars)
  s = string.gsub(s, "%s+$", "")
  return s
end

function M.newState()
  local pList = {}
  for i = 1, 8 do pList[i] = newPilotTrace() end
  return {
    scope = 0,        -- 0 = All (Spectrum view, up to 8 active pilots), 1..8 = Solo pilot 1..8
    gateTimerId = 0,
    scaleMode = 0,    -- 0=dBm (SlapRF), 1=0..255 (RH/FPVGate), 2=LapRF (single threshold)
    gateOnline = false,
    isRace = false,
    isSolo = false,
    soloIdx = 0,
    seq = nil,
    lastModeKey = -1,
    enterLvl = 36,    -- -62 dBm
    exitLvl = 26,     -- -72 dBm
    pilotCount = 0,
    pilots = pList,
    names = {},
    nameAlt = 0,
    crossMask = 0,
    monoFocus = 1,    -- 1 = Pilot switcher, 2 = Enter (or T), 3 = Exit
    monoEntered = false,
    dragMode = nil,   -- nil | "ent" | "ext" (Color chart jog-wheel drag handle)
    paused = false,   -- freeze waveform to inspect & tune Enter/Exit on past crossings
    panBack = 0,      -- samples panned backward from newest when paused (0..RING_MAX-VIEW_LEN)
    passIdx = 0,      -- 0 = LIVE, 1..N = focused chronological pass index
    lastStepTick = 0,
    stepPeriod = 10,
    scrollFrac = 0,
    _rawBuf = {},
    _sampleVer = 0,
    _specVer = 0,
    _hadAnyCross = false,
  }
end

function M.resetBuffers(sig, keepMonoNav)
  if not sig then return end
  sig.seq = nil
  sig.lastModeKey = -1
  sig.scrollFrac = 0
  sig.primed = false
  sig.paused = false
  sig.panBack = 0
  sig.passIdx = 0
  if not keepMonoNav then
    sig.monoFocus = 1
    sig.monoEntered = false
  end
  sig._nudgeHoldUntil = 0
  sig._plotCtx = nil
  sig._specSeq = nil
  sig._specStage = 3
  sig._hadAnyCross = false
  sig._sampleVer = (sig._sampleVer or 0) + 1
  sig._specVer = (sig._specVer or 0) + 1
  sig.lastStepTick = getTime and getTime() or 0
  for i = 1, #sig.pilots do
    local p = sig.pilots[i]
    p.ring = {}
    p.cross = {}
    p.head = 0
    p.count = 0
    p.pending = {}
    p.pendCross = {}
  end
end

function M.pollOffset(sig)
  local sc = (sig and sig.scope) or 0
  if sc <= 0 then return 0x1E end
  if sc > 4 then sc = 4 end
  return 0x18 + sc -- 0x1E = Spectrum All, 0x19..0x1C = Solo 1..4
end

function M.pollTarget(sig, isRace)
  local basePg = isRace and 0x11 or 0x14
  local sc = (sig and sig.scope) or 0
  if sc < 0 or sc > 8 then sc = 0 end
  local nms = sig and sig.names
  if sc == 0 then
    local needLo, needHi = false, false
    local pCnt = (sig and sig.pilotCount) or 0
    for i = 1, pCnt do
      local p = sig.pilots[i]
      if p and p.slot > 0 and (not nms or not nms[p.slot]) then
        if i <= 4 then needLo = true else needHi = true end
      end
    end
    if needLo or needHi then
      sig.nameAlt = 1 - (sig.nameAlt or 0)
      if sig.nameAlt == 1 then
        if needLo and needHi then
          sig._nmHiFlip = 1 - (sig._nmHiFlip or 0)
          return basePg, (sig._nmHiFlip == 1) and 0x10 or 0x1D
        end
        return basePg, needLo and 0x1D or 0x10
      end
    end
    return basePg, 0x1E
  end
  local p = sig and sig.pilots and sig.pilots[sc]
  if p and p.slot > 0 and (not nms or not nms[p.slot]) then
    sig.nameAlt = 1 - (sig.nameAlt or 0)
    if sig.nameAlt == 1 then
      return basePg, (sc <= 4) and 0x1D or 0x10
    end
  end
  if sc <= 4 then
    return basePg, 0x18 + sc
  end
  return 0x1B, (isRace and 0x80 or 0x90) + (sc - 1)
end

local function pushSample(sig, p, lvl, isCross)
  p.head = (p.head % RING_MAX) + 1
  p.ring[p.head] = lvl
  p.cross[p.head] = isCross and true or false
  if p.count < RING_MAX then p.count = p.count + 1 end
  p.lastLvl = lvl
  if lvl > (p.peakLvl or 5) then p.peakLvl = lvl end
  sig._sampleVer = (sig._sampleVer or 0) + 1
  if isCross then sig._hadAnyCross = true end
end

local function getSample(p, idxFromOldest)
  -- idxFromOldest: 1..p.count
  local start = ((p.head - p.count) % RING_MAX) + 1
  local pos = ((start + idxFromOldest - 2) % RING_MAX) + 1
  return p.ring[pos] or 5, p.cross[pos] and true or false
end

local function markCrossAge(p, ageFromNewest)
  -- ageFromNewest = 0 means the newest sample (end of pending, or ring[head] if pending empty).
  if ageFromNewest < 0 then return end
  local qn = p.pending and #p.pending or 0
  if ageFromNewest < qn then
    p.pendCross[qn - ageFromNewest] = true
    return
  end
  local ringAge = ageFromNewest - qn
  if ringAge < p.count then
    local pos = ((p.head - 1 - ringAge) % RING_MAX) + 1
    p.cross[pos] = true
  end
end

function M.parseFrame(sig, d, handleAck)
  if not sig or not d or #d < 56 then return false, false end
  if handleAck then handleAck(d[5] or 0) end

  local band, bor, rshift, btest = bit32.band, bit32.bor, bit32.rshift, bit32.btest
  local fl = d[6] or 0
  local gtByte = d[7] or 0
  local nSmp = d[12] or 0

  -- Companion 0xFD sub-page: active Start-gate pilot callsigns (up to 4 x [slot 1B, callsign 10B])
  if nSmp == 0xFD then
    sig.names = sig.names or {}
    local cnt = mmin(4, band(fl, 0x07))
    local changed = false
    for i = 1, cnt do
      local b = 13 + (i - 1) * 11
      local sl = d[b] or 0
      local nm = readFixedAscii(d, b + 1, 10)
      if sl > 0 and nm ~= "" and nm ~= "---" and sig.names[sl] ~= nm then
        sig.names[sl] = nm
        changed = true
      end
    end
    return true, changed
  end

  -- 0xFE sub-page: 8-pilot Live Spectrum bar frame (current + 2.5s peak-hold per active pilot)
  if nSmp == 0xFE then
    local pCount = mmin(8, band(fl, 0x0F))
    local gateOnline = btest(fl, 0x10)
    local isRace = btest(fl, 0x80)
    local gateTimerId = band(gtByte, 0x0F)
    local scaleMode = band(rshift(gtByte, 4), 0x03)
    local prevEnt, prevExt = sig.enterLvl, sig.exitLvl
    local nowHold = getTime and getTime() or 0
    if not sig.dragMode and nowHold >= (sig._nudgeHoldUntil or 0) then
      sig.enterLvl = band(d[8] or 36, 0x3F)
      sig.exitLvl  = band(d[9] or 26, 0x3F)
    end
    local newMask = d[10] or 0
    local crossMask = d[11] or 0
    local hasBurst = btest(fl, 0x20)
    local seq8 = d[53] or 0
    local hi24 = hasBurst and ((d[54] or 0) + (d[55] or 0) * 256 + (d[56] or 0) * 65536) or 0
    local isNewBurst = hasBurst and (sig._specSeq ~= nil) and (seq8 ~= sig._specSeq)
    if hasBurst then sig._specSeq = seq8 end
    if isNewBurst then
      sig._specTick = getTime and getTime() or 0
      sig._specStage = 1
    end
    local slotSig = 0
    local lvlChanged = (sig.crossMask ~= crossMask) or isNewBurst
    local lshift = bit32.lshift
    for i = 1, 8 do
      local p = sig.pilots[i]
      if i <= pCount then
        local b = 13 + (i - 1) * 5
        local sl = d[b] or 0
        local chTxt, above = decodeBandChAbove(d[b + 1] or 0)
        local curLvl = band(d[b + 2] or 5, 0x3F)
        local pkLvl = mmax(curLvl, band(d[b + 3] or curLvl, 0x3F))
        local b4 = d[b + 4] or curLvl
        local dispLvl = curLvl
        if isNewBurst then
          local s0 = band(b4, 0x3F)
          local s1 = bor(lshift(band(rshift(hi24, (i - 1) * 3), 0x07), 3), lshift(rshift(b4, 6), 1))
          p.specS0, p.specS1, p.specS2 = s0, s1, curLvl
          dispLvl = s0
        else
          p.specS0, p.specS1, p.specS2 = curLvl, curLvl, curLvl
        end
        if p.slot ~= sl or p.ch ~= chTxt or p.above ~= above or p.lastLvl ~= dispLvl or p.peakLvl ~= pkLvl then
          lvlChanged = true
        end
        p.slot, p.ch, p.above, p.lastLvl, p.peakLvl = sl, chTxt, above, dispLvl, pkLvl
        slotSig = slotSig * 37 + sl
      else
        if p.slot ~= 0 then lvlChanged = true end
        p.slot, p.ch, p.above = 0, "--", false
      end
    end
    local chromeChanged = (sig.pilotCount ~= pCount)
      or (sig.gateOnline ~= gateOnline)
      or (sig.isSolo ~= false)
      or (sig.gateTimerId ~= gateTimerId)
      or (sig.scaleMode ~= scaleMode)
      or (sig.enterLvl ~= prevEnt)
      or (sig.exitLvl ~= prevExt)
      or (sig.customMask ~= newMask)
      or (sig._lastSlotSig ~= slotSig)
    sig.pilotCount = pCount
    sig.gateOnline = gateOnline
    sig.isSolo = false
    sig.soloIdx = 0
    sig.isRace = isRace
    sig.gateTimerId = gateTimerId
    sig.scaleMode = scaleMode
    sig.customMask = newMask
    sig.crossMask = crossMask
    sig._lastSlotSig = slotSig
    if lvlChanged or chromeChanged then
      sig._specVer = (sig._specVer or 0) + 1
    end
    return true, chromeChanged
  end

  local isSolo = btest(fl, 0x10)
  local hiBank = isSolo and btest(gtByte, 0x40)
  local pCount = (isSolo and btest(gtByte, 0x80)) and 8 or band(fl, 0x07)
  if not isSolo and pCount > 4 then pCount = 4 end
  local gateOnline = btest(fl, 0x08)
  local soloIdx = band(rshift(fl, 5), 0x03) + (hiBank and 4 or 0)
  local isRace = btest(fl, 0x80)
  local gateTimerId = band(gtByte, 0x0F)
  local scaleMode = band(rshift(gtByte, 4), 0x03)
  local hadCrossBefore = (sig._hadAnyCross == true)

  local seq = (d[8] or 0) + (d[9] or 0) * 256
  local prevEnt, prevExt = sig.enterLvl, sig.exitLvl
  local nowHold = getTime and getTime() or 0
  if not sig.dragMode and nowHold >= (sig._nudgeHoldUntil or 0) then
    sig.enterLvl = band(d[10] or 36, 0x3F)
    sig.exitLvl  = band(d[11] or 26, 0x3F)
  end

  local metaBase = hiBank and 4 or 0
  local slotSig = metaBase
  for i = 1, 4 do
    local p = sig.pilots[metaBase + i]
    local sl = d[11 + i * 2] or 0
    local bc = d[12 + i * 2] or 0
    local chTxt, above = decodeBandChAbove(bc)
    if sl ~= p.slot then
      p.ring = {}
      p.cross = {}
      p.head = 0
      p.count = 0
      p.pending = {}
      p.pendCross = {}
      p.peakLvl = 5
    end
    p.slot = sl
    p.ch = chTxt
    p.above = above
    slotSig = slotSig * 37 + sl
  end

  -- Unpack 44 x 6-bit RSSI samples into pre-allocated sig._rawBuf (0 per-packet table allocs!)
  local raw = sig._rawBuf
  if not raw then raw = {}; sig._rawBuf = raw end
  local lshift = bit32.lshift
  for g = 0, 10 do
    local s = 21 + g * 3
    local v0, v1, v2 = d[s] or 0, d[s + 1] or 0, d[s + 2] or 0
    raw[g * 4 + 1] = band(v0, 0x3F)
    raw[g * 4 + 2] = bor(rshift(v0, 6), lshift(band(v1, 0x0F), 2))
    raw[g * 4 + 3] = bor(rshift(v1, 4), lshift(band(v2, 0x03), 4))
    raw[g * 4 + 4] = rshift(v2, 2)
  end
  local cxB0 = (nSmp <= (isSolo and 44 or 11)) and (d[54] or 0) or 0
  local cxB1 = (nSmp <= (isSolo and 44 or 11)) and (d[55] or 0) or 0
  local newMask = (nSmp <= (isSolo and 44 or 11)) and (d[56] or 0) or 0

  local chromeChanged = (sig.pilotCount ~= pCount)
    or (sig.gateOnline ~= gateOnline)
    or (sig.isSolo ~= isSolo)
    or (sig.soloIdx ~= soloIdx)
    or (sig.gateTimerId ~= gateTimerId)
    or (sig.scaleMode ~= scaleMode)
    or (sig.enterLvl ~= prevEnt)
    or (sig.exitLvl ~= prevExt)
    or (sig.customMask ~= newMask)
    or (sig._lastSlotSig ~= slotSig)

  sig.pilotCount = pCount
  sig.gateOnline = gateOnline
  sig.isSolo = isSolo
  sig.soloIdx = soloIdx
  sig.isRace = isRace
  sig.gateTimerId = gateTimerId
  sig.scaleMode = scaleMode
  sig.customMask = newMask
  sig._lastSlotSig = slotSig
  if cxB0 > 0 or cxB1 > 0 then sig._hadAnyCross = true end
  if sig._hadAnyCross ~= hadCrossBefore then chromeChanged = true end

  local modeKey = (isSolo and (10 + soloIdx) or 0) + sig.gateTimerId * 100
  local delta = 0
  local resetAll = false
  if sig.seq == nil or sig.lastModeKey ~= modeKey then
    resetAll = true
  else
    delta = (seq - sig.seq) % 65536
    if delta == 0 then
      return true, chromeChanged
    elseif delta > nSmp then
      resetAll = true
    end
  end
  sig.seq = seq
  sig.lastModeKey = modeKey

  if nSmp <= 0 or sig.paused then return true, chromeChanged end

  local nowT = getTime and getTime() or 0
  if isSolo then
    local pi = soloIdx + 1
    if pi >= 1 and pi <= 8 then
      local p = sig.pilots[pi]
      local maxN = mmin(nSmp, 44)
      if resetAll then
        p.ring = {}
        p.cross = {}
        p.head = 0
        p.count = 0
        p.pending = {}
        p.pendCross = {}
        for k = 1, maxN do
          pushSample(sig, p, raw[k] or 5, (k == cxB0) or (k == cxB1))
        end
        sig.lastStepTick = nowT
        sig.scrollFrac = 0
        sig.primed = false
        chromeChanged = true
      else
        local startK = maxN - delta + 1
        if startK < 1 then startK = 1 end
        for k = startK, maxN do
          p.pending[#p.pending + 1] = raw[k] or 5
          p.pendCross[#p.pendCross + 1] = (k == cxB0) or (k == cxB1)
        end
        while #p.pending > 24 do
          pushSample(sig, p, table.remove(p.pending, 1), table.remove(p.pendCross, 1))
        end
        if cxB0 > 0 and cxB0 <= maxN then markCrossAge(p, maxN - cxB0) end
        if cxB1 > 0 and cxB1 <= maxN then markCrossAge(p, maxN - cxB1) end
      end
    end
  else
    local maxN = mmin(nSmp, 11)
    local cxIdx = {
      band(cxB0, 0x0F),
      rshift(cxB0, 4),
      band(cxB1, 0x0F),
      rshift(cxB1, 4),
    }
    for i = 1, pCount do
      local p = sig.pilots[i]
      local base = (i - 1) * 11
      local ci = cxIdx[i] or 0
      if resetAll then
        p.ring = {}
        p.cross = {}
        p.head = 0
        p.count = 0
        p.pending = {}
        p.pendCross = {}
        for k = 1, maxN do
          pushSample(sig, p, raw[base + k] or 5, (ci > 0 and k == ci))
        end
        sig.lastStepTick = nowT
        sig.scrollFrac = 0
        sig.primed = false
        chromeChanged = true
      else
        local startK = maxN - delta + 1
        if startK < 1 then startK = 1 end
        for k = startK, maxN do
          p.pending[#p.pending + 1] = raw[base + k] or 5
          p.pendCross[#p.pendCross + 1] = (ci > 0 and k == ci)
        end
        while #p.pending > 24 do
          pushSample(sig, p, table.remove(p.pending, 1), table.remove(p.pendCross, 1))
        end
        if ci > 0 and ci <= maxN then markCrossAge(p, maxN - ci) end
      end
    end
  end
  return true, chromeChanged
end

-- Drip-feed queued 10 Hz samples at steady cadence and compute sub-sample fractional
-- scroll offset (0..1) so the waveform glides pixel-by-pixel at 20-25 FPS.
function M.tick(sig, now)
  if not sig then return end
  if sig.paused then
    sig.scrollFrac = 0
    return
  end
  now = now or (getTime and getTime() or 0)
  if (sig.lastStepTick or 0) == 0 then sig.lastStepTick = now end
  local qMax = 0
  for i = 1, #sig.pilots do
    local p = sig.pilots[i]
    if p and p.pending and #p.pending > qMax then qMax = #p.pending end
  end
  -- Hold a 2-sample (~200ms) jitter cushion so playout never stalls between CRSF polls.
  if not sig.primed then
    if qMax >= 2 then
      sig.primed = true
      sig.lastStepTick = now
    else
      sig.scrollFrac = 0
      return
    end
  end
  -- Gently adapt playout speed around 10 ticks (100ms) to keep buffer near 2-3 samples.
  local period = (qMax >= 8) and 5 or ((qMax >= 5) and 8 or ((qMax >= 2) and 10 or 12))
  sig.stepPeriod = period
  local steps = 0
  while qMax > 1 and (now - sig.lastStepTick) >= period and steps < 3 do
    for i = 1, #sig.pilots do
      local p = sig.pilots[i]
      if p and p.pending and #p.pending > 0 then
        pushSample(sig, p, table.remove(p.pending, 1), p.pendCross and table.remove(p.pendCross, 1) or false)
      end
    end
    sig.lastStepTick = sig.lastStepTick + period
    if (now - sig.lastStepTick) > period * 2 then sig.lastStepTick = now end
    qMax = qMax - 1
    steps = steps + 1
  end
  local elapsed = now - sig.lastStepTick
  if qMax >= 1 then
    sig.scrollFrac = math.max(0, math.min(0.99, elapsed / period))
  else
    sig.scrollFrac = 0
  end
end

function M.drawColor(sig, ctx)
  local _P = ctx._P
  local C = ctx.C
  local drawBox = ctx.drawBox
  local drawPill = ctx.drawPill
  local addBtn = ctx.addBtn
  local addNavBtn = ctx.addNavBtn
  local buttons = ctx.buttons
  local getFocusIdx = ctx.getFocusIdx
  local setFocusIdx = ctx.setFocusIdx
  local resolveName = ctx.resolveName

  local LCD_W = ctx.LCD_W or 480
  local BOLD = ctx.BOLD or 0
  local SMLSIZE = ctx.SMLSIZE or 0
  local vc = (_P and _P.vcenter) or function(y, h, fh) return y + mfloor((h - fh) / 2) end

  local pCount = sig.pilotCount or 0
  local showSolo = (sig.scope >= 1 and sig.scope <= pCount)
  local showSpec = (not showSolo)
  sig.names = sig.names or {}
  local function pilotNameFor(p)
    if not p or p.slot <= 0 then return "--" end
    local nm = sig.names[p.slot] or (resolveName and resolveName(p.slot))
    if nm and nm ~= "" and nm ~= "---" then
      sig.names[p.slot] = nm
      return nm
    end
    return (p.ch and p.ch ~= "--") and p.ch or ("P" .. tostring(p.slot))
  end

  local function backFromSolo()
    sig.scope = 0
    M.resetBuffers(sig)
    setFocusIdx(0)
    if ctx.onScopeChange then ctx.onScopeChange(0) end
  end

  -- 1) Top Header Bar:
  --    Spectrum Page (scope == 0): < Back | Signals (T1) | Channel Legend Pills (colored dot + R1, F2, ...)
  --    Solo RSSI Page (scope >= 1): < Back (returns to Spectrum) | RSSI (<Pilot>) | Read-only Channel/Timer Badge
  addNavBtn(8, 5, 34, 26, "", -1, C.SURF, C.TEXT2, C.BORDER, showSolo and backFromSolo or ctx.onBack, true, "BACK", true, 6, C.SURF)
  buttons[#buttons].isBack = true

  local cMask = sig.customMask or 0
  if showSolo then
    local spPilot = sig.pilots[sig.scope]
    local soloNm = pilotNameFor(spPilot)
    local title = "RSSI (" .. soloNm .. ")"
    lcd.drawText(48, vc(0, 36, 20), title, BOLD + C.TEXT)
    if spPilot and spPilot.slot > 0 then
      local chTxt = (spPilot.ch and spPilot.ch ~= "--") and spPilot.ch or ("P" .. tostring(spPilot.slot))
      local badgeLbl = (sig.gateTimerId > 0) and (chTxt .. "  T" .. tostring(sig.gateTimerId)) or chTxt
      local hasCust = bit32.btest(cMask, bit32.lshift(1, sig.scope - 1))
      local tw = _P.measureTextW(badgeLbl, SMLSIZE, false)
      local bw = tw + 24 + (hasCust and 10 or 0)
      local bx = LCD_W - 8 - bw
      drawBox(bx, 6, bw, 24, C.SURF, C.BORDER, 5, C.SURF)
      _P.drawPilotDot(bx + 10, 18, _P.pilotColor(spPilot.slot))
      lcd.drawText(bx + 18, vc(6, 24, 17), badgeLbl, SMLSIZE + C.TEXT)
      if hasCust then
        _P.drawTinyBtnGlyph(bx + bw - 8, 17, "pencil", C.BLUE)
      end
    end
  else
    local title = (sig.gateTimerId > 0) and ("Signals (T" .. tostring(sig.gateTimerId) .. ")") or "Signals (No S/F)"
    lcd.drawText(48, vc(0, 36, 20), title, BOLD + C.TEXT)

    local pillSpecs = {}
    local minPillW = (pCount >= 6) and 28 or 34
    for i = 1, pCount do
      local p = sig.pilots[i]
      if p and p.slot > 0 then
        local chLbl = (p.ch and p.ch ~= "--") and p.ch or ("P" .. tostring(p.slot))
        pillSpecs[#pillSpecs + 1] = { idx = i, label = chLbl, slot = p.slot }
      end
    end

    local pillGap = (pCount >= 6) and 3 or 4
    local totalW = 0
    for i = 1, #pillSpecs do
      local sp = pillSpecs[i]
      sp.hasCust = bit32.btest(cMask, bit32.lshift(1, sp.idx - 1))
      local tw = _P.measureTextW(sp.label, SMLSIZE, false)
      local padW = (pCount >= 6) and 16 or 20
      sp.w = math.max(minPillW, tw + padW + (sp.hasCust and 9 or 0))
      totalW = totalW + sp.w + (i > 1 and pillGap or 0)
    end
    local minX = 48 + _P.measureTextW(title, BOLD, true) + 8
    local px = math.max(minX, LCD_W - 8 - totalW)
    for i = 1, #pillSpecs do
      local sp = pillSpecs[i]
      if px + sp.w > LCD_W - 4 then break end
      local tgt = "SIG_SCOPE_" .. tostring(sp.idx)
      local bIdx = #buttons + 1
      local pillX, pillW = px, sp.w
      buttons[bIdx] = {
        x = pillX, y = 6, w = pillW, h = 24,
        target = tgt, label = sp.label, bypass = true,
        action = function()
          sig.scope = sp.idx
          M.resetBuffers(sig)
          setFocusIdx(0)
          if ctx.onScopeChange then ctx.onScopeChange(sp.idx) end
        end,
        repaint = function(foc)
          _P.repaintBoxBorder(pillX, 6, pillW, 24, foc and C.ACCENT or C.BORDER, C.SURF)
        end,
      }
      local foc = (getFocusIdx() == bIdx)
      drawBox(pillX, 6, pillW, 24, C.SURF, foc and C.ACCENT or C.BORDER, 5, C.SURF)
      _P.drawPilotDot(px + 9, 18, _P.pilotColor(sp.slot))
      lcd.drawText(px + 16, vc(6, 24, 17), sp.label, SMLSIZE + C.TEXT)
      if sp.hasCust then
        _P.drawTinyBtnGlyph(px + sp.w - 8, 17, "pencil", C.BLUE)
      end
      px = px + sp.w + pillGap
    end
  end

  -- 2) Full-Height Oscilloscope Card (y = 42..264, h = 222) with centered < LIVE > bar & right-edge E/X handles
  local cardX, cardY, cardW, cardH = 8, 42, LCD_W - 16, 222
  drawBox(cardX, cardY, cardW, cardH, C.SURF, C.BORDER, 8)

  -- Collect chronological passes (cached by _sampleVer + scope so 25 FPS glides don't rescan 1,200 ring samples!)
  local passKey = (sig._sampleVer or 0) * 16 + (sig.scope or 0) * 2 + (showSolo and 1 or 0)
  local maxCount = sig._cachedMaxCount or 0
  local passes = sig._cachedPasses
  if not passes or sig._cachedPassKey ~= passKey then
    maxCount = 0
    local rawCross = {}
    for i = 1, pCount do
      if (not showSolo) or (sig.scope == i) then
        local p = sig.pilots[i]
        if p and p.slot > 0 then
          if p.count > maxCount then maxCount = p.count end
          for k = 1, p.count do
            local _, isCross = getSample(p, k)
            if isCross then
              rawCross[#rawCross + 1] = p.count - k
            end
          end
        end
      end
    end
    table.sort(rawCross, function(a, b) return a > b end)
    passes = {}
    for i = 1, #rawCross do
      local age = rawCross[i]
      if #passes == 0 or (passes[#passes] - age) > 3 then
        passes[#passes + 1] = age
      end
    end
    sig._cachedPassKey = passKey
    sig._cachedMaxCount = maxCount
    sig._cachedPasses = passes
  end

  local maxPan = math.max(0, maxCount - VIEW_LEN)
  if (sig.panBack or 0) > maxPan then sig.panBack = maxPan end
  if (sig.panBack or 0) < 0 then sig.panBack = 0 end
  local panBack = sig.paused and (sig.panBack or 0) or 0

  -- Top-center inside chart: [◀]  LIVE / PASS i/N  [▶]
  local canScrub = (sig.gateTimerId > 0 and sig.gateOnline)
  local midX = cardX + math.floor(cardW / 2)
  local barY = cardY + 5
  local barH = 19
  local navW = 24
  local ctrW = 68
  local leftX = midX - math.floor(ctrW / 2) - navW - 3
  local ctrX  = midX - math.floor(ctrW / 2)
  local rightX = ctrX + ctrW + 3

  local function resumeLive()
    sig.paused = false
    sig.panBack = 0
    sig.passIdx = 0
    sig.seq = nil
    sig.primed = false
    for i = 1, #sig.pilots do
      sig.pilots[i].pending = {}
      sig.pilots[i].pendCross = {}
    end
  end

  local function jumpToPass(idx)
    if idx < 1 or idx > #passes then return end
    sig.paused = true
    sig.passIdx = idx
    local age = passes[idx]
    -- Center the pass peak in the 64-sample viewport
    local desired = age - math.floor(VIEW_LEN / 2)
    sig.panBack = math.max(0, math.min(maxPan, desired))
  end

  if showSpec then
    local specW = 104
    local specX = midX - math.floor(specW / 2)
    if canScrub then
      drawPill(specX, barY, specW, barH, "LIVE SPECTRUM", C.GREEN, C.GREEN_BG, C.GREEN, C.SURF)
      if pCount > 0 then
        lcd.drawText(cardX + cardW - 10, barY + 3, "Select pilot bar", SMLSIZE + RIGHT + C.MUTED)
      end
    else
      local offTxt = (sig.gateTimerId == 0) and "NO GATE" or "OFFLINE"
      local offCol = (sig.gateTimerId == 0) and C.MUTED or C.RED
      local offBg  = (sig.gateTimerId == 0) and C.SURF2 or C.RED_BG
      drawPill(ctrX, barY, ctrW, barH, offTxt, offCol, offBg, offCol, C.SURF)
    end
  elseif canScrub then
    -- Left chevron button: standard nav button to jump to previous chronological pass
    local hasPrevPass = (#passes > 0) and ((not sig.paused) or (sig.passIdx or 0) > 1)
    local canLeft = hasPrevPass or (maxPan > 0 and panBack < maxPan)
    addNavBtn(leftX, barY, navW, barH, "", -1, C.SURF2, C.TEXT, C.BORD_HI, function()
      if #passes > 0 then
        if not sig.paused or (sig.passIdx or 0) <= 0 then
          jumpToPass(#passes)
        elseif sig.passIdx > 1 then
          jumpToPass(sig.passIdx - 1)
        end
      elseif maxPan > 0 then
        sig.paused = true
        sig.passIdx = 0
        sig.panBack = math.min(maxPan, (sig.panBack or 0) + 16)
      end
    end, canLeft, "SIG_PAN_L", true, 5, C.SURF)

    -- Center LIVE / PASS i/N / PAUSED pill
    local stTxt = "LIVE"
    if sig.paused then
      if (sig.passIdx or 0) >= 1 and (sig.passIdx or 0) <= #passes then
        stTxt = string.format("PASS %d/%d", sig.passIdx, #passes)
      else
        stTxt = "PAUSED"
      end
    end
    local stCol = (not sig.paused) and C.GREEN or (C.PAUSE or C.TEXT2)
    local stBg  = (not sig.paused) and C.GREEN_BG or (C.PAUSE_BG or C.SURF2)
    local stBdr = (not sig.paused) and C.GREEN or (C.PAUSE_BORD or C.BORD_HI)
    local bC = #buttons + 1
    buttons[bC] = {
      x = ctrX, y = barY, w = ctrW, h = barH, target = "SIG_PAUSE", label = stTxt, bypass = true,
      action = function()
        if sig.paused then resumeLive() else sig.paused = true; sig.passIdx = 0; sig.panBack = 0 end
      end,
      repaint = function(foc)
        _P.repaintBoxBorder(ctrX, barY, ctrW, barH, foc and C.ACCENT or stBdr, C.SURF)
      end,
    }
    local fC = (getFocusIdx() == bC)
    drawPill(ctrX, barY, ctrW, barH, stTxt, stCol, stBg, fC and C.ACCENT or stBdr, C.SURF)

    -- Right chevron button: standard nav button to jump to next chronological pass
    local canRight = sig.paused
    addNavBtn(rightX, barY, navW, barH, "", 1, C.SURF2, C.TEXT, C.BORD_HI, function()
      if not sig.paused then return end
      if #passes > 0 and (sig.passIdx or 0) >= 1 then
        if sig.passIdx < #passes then
          jumpToPass(sig.passIdx + 1)
        else
          resumeLive()
        end
      else
        local nxt = (sig.panBack or 0) - 16
        if nxt <= 0 then resumeLive() else sig.panBack = nxt end
      end
    end, canRight, "SIG_PAN_R", true, 5, C.SURF)
  else
    local offTxt = (sig.gateTimerId == 0) and "NO GATE" or "OFFLINE"
    local offCol = (sig.gateTimerId == 0) and C.MUTED or C.RED
    local offBg  = (sig.gateTimerId == 0) and C.SURF2 or C.RED_BG
    drawPill(ctrX, barY, ctrW, barH, offTxt, offCol, offBg, offCol, C.SURF)
  end

  -- Chart plotting area (compact 22px right-edge E/X or T drag handles)
  local scMode = sig.scaleMode or 0
  local hasExit = (scMode ~= 2) -- LapRF uses a single threshold (no Exit)
  local handleW, handleH = 22, 20
  local handleX = cardX + cardW - handleW - 6
  local cx, cy, cw, ch = cardX + 38, cardY + 28, (handleX - 4) - (cardX + 38), showSpec and (cardH - 58) or (cardH - 36)
  local function lvlToY(lvl)
    local clamped = math.max(0, math.min(63, lvl or 0))
    return cy + ch - 4 - math.floor((clamped / 63) * (ch - 8))
  end

  local gridLvls = (scMode == 1) and { { 60, "240" }, { 32, "128" }, { 5, "20" } }
    or ((scMode == 2) and { { 56, "2800" }, { 30, "1500" }, { 4, "200" } }
    or { { 58, "-40" }, { 33, "-65" }, { 8, "-90" } })
  for g = 1, #gridLvls do
    local gy = lvlToY(gridLvls[g][1])
    lcd.drawText(cardX + 5, gy - 6, gridLvls[g][2], SMLSIZE + C.MUTED)
  end

  local soloCust = showSolo and bit32.btest(cMask, bit32.lshift(1, sig.scope - 1))
  local soloHasSlot = soloCust and sig.pilots[sig.scope] and sig.pilots[sig.scope].slot > 0
  local rby = showSpec and (cardY + 4) or (cy + ch - 21)
  local valY = showSpec and (cardY + 7) or (rby + 2)
  local rx = handleX - 8
  local textRightX = soloHasSlot and (rx - 24) or rx

  -- Register interactive Spectrum column hitboxes when scope == 0 so tapping or jog-focusing any bar drills into dedicated Pilot RSSI page
  local specBarBtns = nil
  if showSpec and sig.gateTimerId > 0 and sig.gateOnline and pCount > 0 then
    specBarBtns = {}
    local colW = mfloor(cw / pCount)
    local axisY = cy + ch + 1
    for i = 1, pCount do
      local p = sig.pilots[i]
      if p and p.slot > 0 then
        local colX = cx + (i - 1) * colW
        local bw = (i == pCount) and (cx + cw - colX) or colW
        local nm = pilotNameFor(p)
        local bIdx = #buttons + 1
        if getFocusIdx() == 0 and i == 1 then setFocusIdx(bIdx) end
        local bx, by, bh = colX + 1, axisY, 23
        local function paintAxisBox(foc)
          local bg = foc and C.SURF2 or C.BG
          local bdr = foc and C.ACCENT or C.BORDER
          drawBox(bx, by, bw - 2, bh, bg, bdr, 4, C.SURF)
          local midCol = bx + mfloor((bw - 2) / 2)
          local lblTxt = (_P and _P.clipToPx) and _P.clipToPx(nm, bw - 10, SMLSIZE, false) or nm
          if not (_P and _P.clipToPx) then
            local maxC = mmax(3, mfloor((bw - 8) / 7))
            if #lblTxt > maxC then lblTxt = string.sub(lblTxt, 1, maxC) end
          end
          lcd.drawText(midCol, vc(by, bh, 17), lblTxt, SMLSIZE + CENTER + (foc and C.TEXT or C.TEXT2))
        end
        buttons[bIdx] = {
          x = colX, y = cy, w = bw, h = ch + 24,
          target = "SIG_BAR_" .. tostring(i), label = nm, bypass = true,
          action = function()
            sig.scope = i
            M.resetBuffers(sig)
            setFocusIdx(0)
            if ctx.onScopeChange then ctx.onScopeChange(i) end
          end,
          repaint = paintAxisBox,
        }
        specBarBtns[i] = bIdx
        paintAxisBox(getFocusIdx() == bIdx)
      end
    end
  end

  -- Helper that renders ONLY the inner plot lines/bars + threshold lines + compact readout using cached local upvalues
  local function renderPlotInterior(clearBg)
    local pt = lcd.drawPoint
    local dText = lcd.drawText
    if clearBg then
      lcd.drawFilledRectangle(cx, cy, (handleX - cx), ch + 1, C.SURF)
    end
    local dLine = lcd.drawLine
    if dLine then
      local dotPat = DOTTED or 0
      for g = 1, #gridLvls do
        local gy = lvlToY(gridLvls[g][1])
        dLine(cx, gy, cx + cw, gy, dotPat, C.SURF2)
      end
    elseif pt then
      for g = 1, #gridLvls do
        local gy = lvlToY(gridLvls[g][1])
        for gx = cx, cx + cw, 8 do
          pt(gx, gy, C.SURF2)
        end
      end
    end
    local exitY  = lvlToY(sig.exitLvl)
    local enterY = lvlToY(sig.enterLvl)
    local entDrag = (sig.dragMode == "ent")
    local extDrag = hasExit and (sig.dragMode == "ext")

    if showSpec then
      if sig.gateTimerId == 0 then
        dText(cx + 50, cy + mfloor(ch / 2) - 8, "No timer mapped to Start gate", BOLD + C.MUTED)
      elseif not sig.gateOnline then
        dText(cx + 58, cy + mfloor(ch / 2) - 8, "Start gate timer is offline", BOLD + C.MUTED)
      elseif pCount == 0 then
        dText(cx + 76, cy + mfloor(ch / 2) - 8, "No active pilots on track", BOLD + C.MUTED)
      else
        local colW = mfloor(cw / pCount)
        local barW = mmin(44, mmax(14, colW - 16))
        local floorY = cy + ch - 2
        for i = 1, pCount do
          local p = sig.pilots[i]
          if p and p.slot > 0 then
            local colX = cx + (i - 1) * colW
            local bw = (i == pCount) and (cx + cw - colX) or colW
            local barX = colX + mfloor((bw - barW) / 2)
            local col = _P.pilotColor(p.slot)
            local curLvl = p.lastLvl or 5
            local pkLvl = mmax(curLvl, p.peakLvl or curLvl)
            local topY = lvlToY(curLvl)
            local pkY = lvlToY(pkLvl)
            local barH = mmax(3, floorY - topY)
            lcd.drawFilledRectangle(barX, cy + 4, barW, floorY - (cy + 4), C.BG)
            lcd.drawFilledRectangle(barX, topY, barW, barH, col)
            lcd.drawFilledRectangle(barX, pkY, barW, 2, p.above and C.GREEN or C.TEXT)
            local valTxt = formatLevel(scMode, curLvl, scMode == 0 and pCount <= 5)
            local lblY = mmax(cy + 1, mmin(topY, pkY) - 13)
            dText(barX + mfloor(barW / 2), lblY, valTxt, SMLSIZE + CENTER + (p.above and C.GREEN or (C.TEXT2 or C.MUTED)))
          end
        end
      end
    end

    if dLine then
      local dotPat = DOTTED or 0
      local solPat = SOLID or 0
      if hasExit then
        local extLineCol = extDrag and C.ACCENT or C.BORD_HI
        dLine(cx, exitY, handleX - 1, exitY, extDrag and solPat or dotPat, extLineCol)
      end
      local entLineCol = entDrag and C.ACCENT or C.GREEN
      dLine(cx, enterY, handleX - 1, enterY, entDrag and solPat or dotPat, entLineCol)
    elseif pt then
      if hasExit then
        local extLineCol = extDrag and C.ACCENT or C.BORD_HI
        for gx = cx, handleX - 1, 6 do
          pt(gx, exitY, extLineCol)
          if extDrag and gx + 1 < handleX then pt(gx + 1, exitY, extLineCol) end
        end
      end
      local entLineCol = entDrag and C.ACCENT or C.GREEN
      for gx = cx, handleX - 1, 5 do
        pt(gx, enterY, entLineCol)
        if gx + 1 < handleX then pt(gx + 1, enterY, entLineCol) end
      end
    end

    if not showSpec then
      if sig.gateTimerId == 0 then
        dText(cx + 50, cy + mfloor(ch / 2) - 8, "No timer mapped to Start gate", BOLD + C.MUTED)
      elseif not sig.gateOnline then
        dText(cx + 58, cy + mfloor(ch / 2) - 8, "Start gate timer is offline", BOLD + C.MUTED)
      else
        local stepX = cw / (VIEW_LEN - 1)
        local frac = sig.paused and 0 or (sig.scrollFrac or 0)
        local pB = sig.paused and (sig.panBack or 0) or 0
        local p = sig.pilots[sig.scope]
        if p and p.slot > 0 and p.count >= 2 then
          local col = _P.pilotColor(p.slot)
          local viewEnd = mmax(1, p.count - pB)
          local viewStart = mmax(1, viewEnd - VIEW_LEN + 1)
          local visCount = viewEnd - viewStart + 1
          local baseOffset = VIEW_LEN - visCount
          local prevX, prevY = nil, nil
          for j = 1, visCount do
            local k = viewStart + j - 1
            local lvl, isCross = getSample(p, k)
            local x = cx + mfloor((baseOffset + j - 1 - frac) * stepX + 0.5)
            if x < cx then x = cx elseif x > cx + cw then x = cx + cw end
            local y = lvlToY(lvl)
            if prevX and pt then
              pixLine(pt, prevX, prevY, x, y, col)
              if y > cy then pixLine(pt, prevX, prevY - 1, x, y - 1, col) end
            end
            if isCross and pt then
              for sy = y + 3, cy + ch - 2, 4 do
                pt(x, sy, col)
              end
              for dy = -2, 2 do
                local span = 2 - mabs(dy)
                for dx = -span, span do
                  pt(x + dx, y + dy, (dx == 0 and dy == 0) and C.TEXT or col)
                end
              end
            end
            prevX, prevY = x, y
          end
          local tipX, tipY = prevX, prevY
          if (not sig.paused) and prevX and p.pending and p.pending[1] and frac > 0.02 then
            local interpLvl = p.lastLvl + (p.pending[1] - p.lastLvl) * frac
            tipX = cx + cw
            tipY = lvlToY(interpLvl)
            if pt then
              pixLine(pt, prevX, prevY, tipX, tipY, col)
              if tipY > cy then pixLine(pt, prevX, prevY - 1, tipX, tipY - 1, col) end
            end
          end
          if (not sig.paused) and tipX and pt then
            for dy = -2, 2 do
              for dx = -2, 2 do
                if dx * dx + dy * dy <= 4 then pt(tipX + dx, tipY + dy, col) end
              end
            end
          end
        end
      end
    end

    if sig.gateTimerId > 0 then
      if showSpec and clearBg then
        lcd.drawFilledRectangle(cardX + cardW - 148, cardY + 4, 142, 18, C.SURF)
      end
      if not showSpec or sig.dragMode then
        local baseValCol = soloCust and C.BLUE or (C.TEXT2 or C.MUTED)
        local entCol = entDrag and C.ACCENT or baseValCol
        local extCol = extDrag and C.ACCENT or baseValCol
        local rEdge = showSpec and (cardX + cardW - 10) or textRightX
        if hasExit then
          local extStr = "X " .. formatLevel(scMode, sig.exitLvl, scMode == 0)
          local entStr = "E " .. formatLevel(scMode, sig.enterLvl, scMode == 0)
          dText(rEdge, valY, extStr, SMLSIZE + RIGHT + extCol)
          dText(rEdge - 66, valY, entStr, SMLSIZE + RIGHT + entCol)
        else
          dText(rEdge, valY, "T " .. formatLevel(scMode, sig.enterLvl, scMode == 0), SMLSIZE + RIGHT + entCol)
        end
      elseif showSpec and clearBg and sig.gateOnline and pCount > 0 then
        dText(cardX + cardW - 10, barY + 3, "Select pilot bar", SMLSIZE + RIGHT + C.MUTED)
      end
    end
  end

  if sig.gateTimerId > 0 and sig.gateOnline and not showSpec then
    M.tick(sig, getTime and getTime() or 0)
  end
  renderPlotInterior(false)
  sig._lastDrawnVer = sig._sampleVer or 0
  sig._lastDrawnSpecVer = sig._specVer or 0
  sig._lastDrawnFrac = mfloor((sig.scrollFrac or 0) * 3)

  -- 3) Inline Enter & Exit (or single T on LapRF) Drag Handles on the right side of the chart
  if sig.gateTimerId > 0 then
    local minHY = cy
    local maxHY = cy + ch - handleH
    local function computeHandleYs()
      local exitY  = lvlToY(sig.exitLvl)
      local enterY = lvlToY(sig.enterLvl)
      local entHY = mmax(minHY, mmin(maxHY, enterY - mfloor(handleH / 2)))
      local extHY = mmax(minHY, mmin(maxHY, exitY - mfloor(handleH / 2)))
      if hasExit and (extHY - entHY < handleH + 2) then
        local mid = mfloor((entHY + extHY) / 2)
        entHY = mmax(minHY, mid - handleH - 1)
        extHY = mmin(maxHY, entHY + handleH + 2)
        if extHY - entHY < handleH + 2 then
          entHY = mmax(minHY, extHY - handleH - 2)
        end
      end
      return entHY, extHY
    end

    local entBtnIdx, extBtnIdx = 0, 0
    local entHY, extHY = computeHandleYs()

    local function paintSingleHandle(bIdx, key, lblTxt, baseFg, baseBdr, foc)
      local btn = buttons[bIdx]
      if not btn then return end
      local hy = btn.y
      local isDrag = (sig.dragMode == key)
      local bg = isDrag and C.SURF2 or C.BG
      local bdr = (isDrag or foc) and C.ACCENT or baseBdr
      local fg = isDrag and C.ACCENT or baseFg
      drawBox(handleX, hy, handleW, handleH, bg, bdr, 4, C.SURF)
      if lcd.drawPoint then
        local py = hy + mfloor(handleH / 2)
        lcd.drawPoint(handleX - 1, py, bdr)
        lcd.drawPoint(handleX - 2, py, bdr)
      end
      lcd.drawText(handleX + mfloor(handleW / 2), vc(hy, handleH, 17), lblTxt, SMLSIZE + CENTER + fg)
    end

    local function addThreshHandle(hy, key, lblTxt, baseFg, baseBdr, tgt)
      local bIdx = #buttons + 1
      buttons[bIdx] = {
        x = handleX, y = hy, w = handleW, h = handleH,
        target = tgt, label = lblTxt, bypass = true,
        action = function()
          if sig.dragMode == key then
            sig.dragMode = nil
          else
            sig.dragMode = key
          end
        end,
        repaint = function(foc) paintSingleHandle(bIdx, key, lblTxt, baseFg, baseBdr, foc) end,
      }
      paintSingleHandle(bIdx, key, lblTxt, baseFg, baseBdr, getFocusIdx() == bIdx)
      return bIdx
    end

    entBtnIdx = addThreshHandle(entHY, "ent", hasExit and "E" or "T", C.GREEN, C.GREEN, "SIG_ENT_HANDLE")
    if hasExit then
      extBtnIdx = addThreshHandle(extHY, "ext", "X", C.TEXT2 or C.MUTED, C.BORD_HI, "SIG_EXT_HANDLE")
    end

    local rstPainter = nil
    local rstIdx = -1
    if soloHasSlot then
      local rSlot = sig.pilots[sig.scope].slot
      local rbx = rx - 18
      local rIdx = #buttons + 1
      local function paintRst(rFoc)
        if rFoc then
          drawBox(rbx, rby, 20, 20, C.SURF, C.ACCENT, 4, C.SURF)
        else
          lcd.drawFilledRectangle(rbx, rby, 20, 20, C.SURF)
        end
        _P.drawTinyBtnGlyph(rbx + 10, rby + 10, "reset", rFoc and C.ACCENT or C.BLUE)
      end
      buttons[rIdx] = {
        x = rbx, y = rby, w = 20, h = 20,
        target = "SIG_RST_THRESH", label = "Reset", bypass = true,
        action = function()
          sig.dragMode = nil
          if ctx.onResetThresh then ctx.onResetThresh(rSlot) end
        end,
        repaint = paintRst,
      }
      rstPainter = paintRst
      rstIdx = rIdx
      paintRst(getFocusIdx() == rIdx)
    end

    local function paintThreshFast()
      renderPlotInterior(true)
      lcd.drawFilledRectangle(handleX - 2, cy, handleW + 4, ch + 1, C.SURF)
      local nEntHY, nExtHY = computeHandleYs()
      if entBtnIdx > 0 and buttons[entBtnIdx] then
        buttons[entBtnIdx].y = nEntHY
        paintSingleHandle(entBtnIdx, "ent", hasExit and "E" or "T", C.GREEN, C.GREEN, getFocusIdx() == entBtnIdx)
      end
      if hasExit and extBtnIdx > 0 and buttons[extBtnIdx] then
        buttons[extBtnIdx].y = nExtHY
        paintSingleHandle(extBtnIdx, "ext", "X", C.TEXT2 or C.MUTED, C.BORD_HI, getFocusIdx() == extBtnIdx)
      end
      if rstPainter then
        rstPainter(getFocusIdx() == rstIdx)
      end
    end

    sig._plotCtx = {
      paint = renderPlotInterior,
      paintThresh = paintThreshFast,
      rstPaint = rstPainter,
      rstIdx = rstIdx,
      getFocus = getFocusIdx,
      cy = cy, ch = ch, handleX = handleX, handleW = handleW, handleH = handleH,
      hasExit = hasExit, entBtnIdx = entBtnIdx, extBtnIdx = extBtnIdx, buttons = buttons,
    }
  else
    sig._plotCtx = nil
  end
end

-- Fast live oscilloscope glide refresh (~12 FPS quantized, yields 150ms to user input!)
function M.tryFastPlotTick(sig, now)
  if not sig or sig.paused or sig.dragMode or (sig.gateTimerId or 0) <= 0 or not sig.gateOnline then
    return false
  end
  local pc = sig._plotCtx
  if not pc or not pc.paint then return false end
  now = now or (getTime and getTime() or 0)
  if now < (sig._inputPauseUntil or 0) then
    return true -- yield to active jog-wheel / touch interaction (0 LVGL ops)
  end
  if (sig.scope or 0) == 0 then
    local stg = sig._specStage or 3
    if stg < 3 then
      local el = now - (sig._specTick or now)
      local nStg = (el >= 26) and 3 or ((el >= 13) and 2 or 1)
      if nStg > stg then
        sig._specStage = nStg
        for i = 1, (sig.pilotCount or 0) do
          local p = sig.pilots[i]
          if p and p.slot > 0 then
            local tg = (nStg == 2) and (p.specS1 or p.lastLvl) or (p.specS2 or p.lastLvl)
            if p.lastLvl ~= tg then
              p.lastLvl = tg
              sig._specVer = (sig._specVer or 0) + 1
            end
          end
        end
      end
    end
    local sv = sig._specVer or 0
    if sv == sig._lastDrawnSpecVer then
      return true -- 0 LVGL ops until next Spectrum step or poll packet arrives
    end
    sig._lastDrawnSpecVer = sv
    pc.paint(true)
    return true
  end
  M.tick(sig, now)
  local qFrac = mfloor((sig.scrollFrac or 0) * 3)
  local ver = sig._sampleVer or 0
  if ver == sig._lastDrawnVer and qFrac == sig._lastDrawnFrac then
    return true -- 0 LVGL ops when waveform hasn't shifted by >= ~2px
  end
  sig._lastDrawnVer = ver
  sig._lastDrawnFrac = qFrac
  pc.paint(true)
  if pc.rstPaint then
    pc.rstPaint(pc.getFocus and (pc.getFocus() == pc.rstIdx) or false)
  end
  return true
end

function M.handleColorEvent(sig, event, ctx, touch)
  if not sig then return false, false end
  if event and event ~= 0 then
    sig._inputPauseUntil = (getTime and getTime() or 0) + 15
  end
  local pc = sig._plotCtx
  -- Direct touch-drag on the right-edge E / X handle rail (0 full-screen redraws!)
  if touch and pc and (sig.gateTimerId or 0) > 0 then
    local tx, ty = touch.x or 0, touch.y or 0
    if event == EVT_TOUCH_FIRST and tx >= pc.handleX - 10 and tx <= pc.handleX + pc.handleW + 6 and ty >= pc.cy - 4 and ty <= pc.cy + pc.ch + 4 then
      local entBtn = pc.buttons and pc.buttons[pc.entBtnIdx]
      local extBtn = pc.hasExit and pc.buttons and pc.buttons[pc.extBtnIdx]
      local hitKey = nil
      if entBtn and ty >= entBtn.y - 6 and ty <= entBtn.y + pc.handleH + 6 then
        hitKey = "ent"
      elseif extBtn and ty >= extBtn.y - 6 and ty <= extBtn.y + pc.handleH + 6 then
        hitKey = "ext"
      end
      if hitKey then
        sig._touchDragKey = hitKey
        sig._touchDragMoved = false
        sig._touchDragStartLvl = (hitKey == "ext") and (sig.exitLvl or 26) or (sig.enterLvl or 36)
        return false, false -- let tap still toggle dragMode if user doesn't slide
      end
    elseif event == EVT_TOUCH_SLIDE and sig._touchDragKey then
      local isExit = (sig._touchDragKey == "ext")
      local frac = (pc.cy + pc.ch - 4 - ty) / mmax(1, pc.ch - 8)
      local newLvl = mmax(0, mmin(63, mfloor(frac * 63 + 0.5)))
      local prevLvl = isExit and (sig.exitLvl or 26) or (sig.enterLvl or 36)
      if isExit then
        newLvl = mmax(0, mmin((sig.enterLvl or 36) - 2, newLvl))
      else
        newLvl = mmax(4, mmin(63, newLvl))
      end
      if newLvl ~= prevLvl then
        sig._touchDragMoved = true
        sig.dragMode = sig._touchDragKey
        if isExit then
          sig.exitLvl = newLvl
        else
          sig.enterLvl = newLvl
          if (sig.exitLvl or 26) > newLvl - 2 then sig.exitLvl = newLvl - 2 end
        end
        if pc.paintThresh then pc.paintThresh() end
      end
      return true, true
    elseif (event == EVT_TOUCH_BREAK or event == EVT_TOUCH_TAP) and sig._touchDragKey then
      local key = sig._touchDragKey
      local moved = sig._touchDragMoved
      local startLvl = sig._touchDragStartLvl or 0
      sig._touchDragKey = nil
      sig._touchDragMoved = false
      if moved then
        local isExit = (key == "ext")
        local endLvl = isExit and (sig.exitLvl or 26) or (sig.enterLvl or 36)
        local delta = endLvl - startLvl
        sig.dragMode = nil
        if delta ~= 0 and ctx and ctx.onNudgeThresh then
          local pCount = sig.pilotCount or 0
          local scopeSlot = 0
          if sig.scope >= 1 and sig.scope <= pCount and sig.pilots[sig.scope] then
            scopeSlot = sig.pilots[sig.scope].slot or 0
          end
          local step = (delta > 0) and 1 or -1
          for _ = 1, mmin(16, mabs(delta)) do
            ctx.onNudgeThresh(scopeSlot, step, isExit)
          end
        end
        if pc.paintThresh then pc.paintThresh() end
        return true, true
      end
    end
  end

  if not sig.dragMode then
    if event == EVT_VIRTUAL_EXIT and (sig.scope or 0) > 0 then
      sig.scope = 0
      M.resetBuffers(sig)
      if ctx and ctx.onScopeChange then ctx.onScopeChange(0) end
      return true, false
    end
    return false, false
  end
  if event == EVT_VIRTUAL_EXIT or event == EVT_VIRTUAL_ENTER then
    sig.dragMode = nil
    if playTone then playTone(1200, 40, 0, PLAY_NOW or 0) end
    if pc and pc.paintThresh then pc.paintThresh(); return true, true end
    return true, false
  elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
    -- Roll NEXT/CW = move threshold UP (+1 dBm), PREV/CCW = move threshold DOWN (-1 dBm)
    local delta = (event == EVT_VIRTUAL_NEXT) and 1 or -1
    local isExit = (sig.dragMode == "ext")
    local pCount = sig.pilotCount or 0
    local scopeSlot = 0
    if sig.scope >= 1 and sig.scope <= pCount and sig.pilots[sig.scope] then
      scopeSlot = sig.pilots[sig.scope].slot or 0
    end
    -- Optimistic local update for zero-lag handle movement
    if isExit then
      sig.exitLvl = math.max(0, math.min((sig.enterLvl or 36) - 2, (sig.exitLvl or 26) + delta))
    else
      sig.enterLvl = math.max(4, math.min(63, (sig.enterLvl or 36) + delta))
      if (sig.exitLvl or 26) > sig.enterLvl - 2 then
        sig.exitLvl = sig.enterLvl - 2
      end
    end
    if ctx and ctx.onNudgeThresh then ctx.onNudgeThresh(scopeSlot, delta, isExit) end
    if pc and pc.paintThresh then pc.paintThresh(); return true, true end
    return true, false
  end
  return false, false
end

function M.drawMono(sig, ctx)
  local nowT = getTime and getTime() or 0
  M.tick(sig, nowT)

  local LCD_W = ctx.LCD_W or 128
  local LCD_H = ctx.LCD_H or 64
  local SML = ctx.SMLSIZE or SMLSIZE or 0
  local INV = ctx.INVERS or INVERS or 0
  local RGT = ctx.RIGHT or RIGHT or 0
  local CTR = ctx.CENTER or CENTER or 0
  local resolveName = ctx.resolveName

  -- Mono always displays 1 pilot at a time (auto-select pilot 1 if scope==0)
  local ERS = ctx.ERASE or ERASE or 0
  local pCount = sig.pilotCount or 0
  local idx = sig.scope or 1
  if idx < 1 or idx > pCount then idx = (pCount > 0) and 1 or 0 end
  local p = (idx >= 1) and sig.pilots[idx] or nil
  local scM = sig.scaleMode or 0
  local maxPills = (scM == 2) and 2 or 3
  local foc = sig.monoFocus or 1
  if foc < 1 or foc > maxPills then
    foc = 1
    sig.monoFocus = 1
    sig.monoEntered = false
  end
  local entered = (sig.monoEntered == true)
  local editEnt = entered and (foc == 2)
  local editExt = entered and (foc == 3)

  -- Full-width 10px inverted top header bar (matches all other Monochrome tabs)
  lcd.drawFilledRectangle(0, 0, LCD_W, 10, SOLID)
  local hasTimer = (sig.gateTimerId or 0) > 0
  local tidTxt = hasTimer and ("T" .. tostring(sig.gateTimerId)) or "SIG"
  local hdrL = hasTimer and ("SIGNALS " .. tidTxt) or "SIGNALS"
  if p and (p.slot or 0) > 0 then
    local nm = resolveName and resolveName(p.slot, p.ch, idx) or nil
    if not nm or nm == "" or nm == "---" then nm = "P" .. tostring(p.slot) end
    local chPre = (p.ch and p.ch ~= "" and p.ch ~= "--") and (p.ch .. " ") or ""
    hdrL = tidTxt .. " " .. chPre .. nm
    local maxHdrCh = math.max(8, math.floor((LCD_W - 44) / 5))
    if #hdrL > maxHdrCh then hdrL = string.sub(hdrL, 1, maxHdrCh) end
    local rssiTxt = formatLevel(scM, p.lastLvl, scM == 0)
    if p.above then
      local rw = #rssiTxt * 5 + 4
      lcd.drawFilledRectangle(LCD_W - rw - 1, 1, rw, 8, ERASE)
      lcd.drawText(LCD_W - 2, 1, rssiTxt, SML + RGT)
    else
      lcd.drawText(LCD_W - 2, 1, rssiTxt, SML + RGT + INV)
    end
  else
    lcd.drawText(LCD_W - 2, 1, hasTimer and (sig.gateOnline and "LIVE" or "OFFL") or "--", SML + RGT + INV)
  end
  lcd.drawText(2, 1, hdrL, SML + INV)

  -- Oscilloscope viewport (y=11..51, leaving y=53..63 for bottom softkey pills)
  local cx, cy, cw, ch = 4, 11, LCD_W - 6, LCD_H - 23
  local function lvlToY(lvl)
    local clamped = math.max(0, math.min(63, lvl or 0))
    return cy + ch - 1 - math.floor((clamped / 63) * (ch - 2))
  end
  local function drawThreshPtr(hy)
    lcd.drawPoint(0, hy - 1); lcd.drawPoint(0, hy); lcd.drawPoint(0, hy + 1)
    lcd.drawPoint(1, hy); lcd.drawPoint(2, hy)
  end

  if not hasTimer then
    lcd.drawText(math.floor(LCD_W / 2), cy + 16, "No Start gate timer", SML + CTR)
  elseif not sig.gateOnline then
    lcd.drawText(math.floor(LCD_W / 2), cy + 16, "Start timer offline", SML + CTR)
  elseif p and p.count >= 2 then
    if scM ~= 2 then
      local exitY = lvlToY(sig.exitLvl)
      local xStep = editExt and 2 or 4
      for gx = cx, cx + cw - 1, xStep do lcd.drawPoint(gx, exitY) end
      if editExt then drawThreshPtr(exitY) end
    end
    local enterY = lvlToY(sig.enterLvl)
    for gx = cx, cx + cw - 1, 2 do
      lcd.drawPoint(gx, enterY)
      if editEnt and gx + 1 < cx + cw then lcd.drawPoint(gx + 1, enterY) end
    end
    if editEnt then drawThreshPtr(enterY) end

    -- 2px per 10 Hz sample (~6.1s window on 128px, ~10.3s on 212px) for legible gate bell curves
    local stepX = 2
    local maxSamples = math.floor((cw - 1) / stepX) + 1
    local nPts = math.min(p.count, maxSamples)
    local startIdx = p.count - nPts + 1
    local baseX = cx + cw - 1 - (nPts - 1) * stepX
    local prevX, prevY = nil, nil
    for k = 0, nPts - 1 do
      local lvl, isCross = getSample(p, startIdx + k)
      local x = baseX + k * stepX
      local y = lvlToY(lvl)
      if prevX then
        lcd.drawLine(prevX, prevY, x, y, SOLID, 0)
      end
      if isCross then
        for sy = cy, cy + ch - 1, 2 do lcd.drawPoint(x, sy) end
        if x > cx then lcd.drawPoint(x - 1, cy) end
        if x + 1 < cx + cw then lcd.drawPoint(x + 1, cy) end
      end
      prevX, prevY = x, y
    end
  else
    lcd.drawText(math.floor(LCD_W / 2), cy + 16, (pCount == 0) and "No active pilots" or "Waiting for RF...", SML + CTR)
  end

  -- Bottom enterable/exitable selector pills:
  --   Unfocused           = white text on black with 1px white outline
  --   Focused (not enter) = black text on solid white fill
  --   Focused + entered   = black text on white fill with knocked-out dotted 1px border
  local by, bh = LCD_H - 11, 11
  local function drawPillBox(bx, bw, lbl, isFoc, isEnt)
    if isFoc then
      lcd.drawFilledRectangle(bx, by, bw, bh, SOLID)
      if isEnt and lcd.drawPoint then
        for px = bx, bx + bw - 1, 2 do
          lcd.drawPoint(px, by, ERS)
          lcd.drawPoint(px, by + bh - 1, ERS)
        end
        for py = by, by + bh - 1, 2 do
          lcd.drawPoint(bx, py, ERS)
          lcd.drawPoint(bx + bw - 1, py, ERS)
        end
      end
      lcd.drawText(bx + math.floor(bw / 2), by + 2, lbl, SML + CTR + INV)
    else
      lcd.drawRectangle(bx, by, bw, bh, SOLID)
      lcd.drawText(bx + math.floor(bw / 2), by + 2, lbl, SML + CTR)
    end
  end
  local pLbl = (pCount > 0) and ("P" .. tostring(idx) .. "/" .. tostring(pCount)) or "P--"
  local hasOv = (idx >= 1) and bit32.btest(sig.customMask or 0, bit32.lshift(1, idx - 1)) or false
  local ovPre = hasOv and "*" or ""
  if scM == 2 then
    local w1 = math.floor((LCD_W - 2) * 0.38)
    local w2 = LCD_W - 2 - w1
    drawPillBox(0, w1, pLbl, foc == 1, entered and foc == 1)
    drawPillBox(w1 + 2, w2, ovPre .. "T:" .. formatLevel(scM, sig.enterLvl, false), foc == 2, entered and foc == 2)
  else
    local w1 = math.floor((LCD_W - 4) * 0.29)
    local w2 = math.floor((LCD_W - 4 - w1) / 2)
    local w3 = LCD_W - 4 - w1 - w2
    drawPillBox(0, w1, pLbl, foc == 1, entered and foc == 1)
    drawPillBox(w1 + 2, w2, ovPre .. "E:" .. formatLevel(scM, sig.enterLvl, false), foc == 2, entered and foc == 2)
    drawPillBox(w1 + w2 + 4, w3, "X:" .. formatLevel(scM, sig.exitLvl, false), foc == 3, entered and foc == 3)
  end
end

function M.handleMonoEvent(sig, event, ctx)
  if not sig then return false end
  local pCount = sig.pilotCount or 0
  if sig.scope < 1 or sig.scope > pCount then sig.scope = (pCount > 0) and 1 or 0 end
  local scM = sig.scaleMode or 0
  local maxPills = (scM == 2) and 2 or 3
  local foc = sig.monoFocus or 1
  if foc < 1 or foc > maxPills then
    foc = 1
    sig.monoFocus = 1
    sig.monoEntered = false
  end
  local entered = (sig.monoEntered == true)

  if event == EVT_VIRTUAL_EXIT then
    if entered then
      sig.monoEntered = false
      return true
    end
    M.resetBuffers(sig)
    if ctx and ctx.onBack then ctx.onBack() end
    return true
  elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if foc >= 2 and sig.scope >= 1 and sig.scope <= 4 then
      local hasOv = bit32.btest(sig.customMask or 0, bit32.lshift(1, sig.scope - 1))
      local p = sig.pilots[sig.scope]
      if hasOv and p and (p.slot or 0) > 0 and ctx and ctx.onResetThresh then
        sig._nudgeHoldUntil = 0
        ctx.onResetThresh(p.slot)
      end
    end
    return true
  elseif event == EVT_VIRTUAL_ENTER then
    if entered then
      sig.monoEntered = false
    elseif foc == 1 then
      if pCount > 0 then sig.monoEntered = true end
    elseif (sig.gateTimerId or 0) > 0 then
      sig.monoEntered = true
    end
    return true
  elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
    local step = (event == EVT_VIRTUAL_NEXT) and 1 or -1
    if not entered then
      sig.monoFocus = ((foc - 1 + step) % maxPills) + 1
      return true
    end
    if foc == 1 then
      if pCount > 1 then
        sig.scope = ((sig.scope - 1 + step) % pCount) + 1
        M.resetBuffers(sig, true)
        if ctx and ctx.onScopeChange then ctx.onScopeChange(sig.scope) end
      end
    else
      local isExit = (foc == 3)
      if isExit then
        sig.exitLvl = math.max(0, math.min((sig.enterLvl or 36) - 2, (sig.exitLvl or 26) + step))
      else
        local minEnt = (scM == 2) and 1 or 4
        sig.enterLvl = math.max(minEnt, math.min(63, (sig.enterLvl or 36) + step))
        if scM ~= 2 and (sig.exitLvl or 26) > sig.enterLvl - 2 then
          sig.exitLvl = sig.enterLvl - 2
        end
      end
      sig._nudgeHoldUntil = (getTime and getTime() or 0) + 120
      local p = (sig.scope >= 1 and sig.scope <= 4) and sig.pilots[sig.scope] or nil
      if ctx and ctx.onNudgeThresh then ctx.onNudgeThresh((p and p.slot) or 0, step, isExit) end
    end
    return true
  end
  return false
end

return M
