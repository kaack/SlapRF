-- Regression tests for Practice Pilot Color (pp_color.lua):
-- My Practice 0xFD, multi-band channel occupancy & non-swapping claim, navStack,
-- Laps table (BEST/TOP jump, scratch/delete, Break row navigation, RTN table exit,
-- CLEAR YOUR LAPS modal, and fast scroll after PB jump + fast scroll back up).

local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(prim, netUi)
pp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "OneEye" })
pp.run(0, nil)

-- 1) My Practice sub-page 0xFD (AVG LAP + last 3 laps)
nowTick = nowTick + 5
pp.run(EVT_VIRTUAL_ENTER, nil)
local d = { 0xEA, 0xCE, 0x53, 0x15, 0x0B, 1, 0x18, 0, 1, 1 }
local nm = "OneEye "
for i = 1, 7 do d[10 + i] = string.byte(nm, i) end
d[18] = 140
d[19] = 0x35; d[20] = 0x05 -- 13.33s
d[21] = 0x33; d[22] = 0x05 -- 13.31s
d[23] = 0x9B; d[24] = 0x0F -- 39.95s
d[25] = 0xFD
d[26] = 0x68; d[27] = 0x05 -- 13.84s avg
d[28] = 140; d[29] = 0; d[30] = 0x35; d[31] = 0x05
d[32] = 139; d[33] = 0; d[34] = 0x48; d[35] = 0x05
d[36] = 138; d[37] = 0; d[38] = 0x33; d[39] = 0x05
for i = 40, 56 do d[i] = 0 end
rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
nowTick = nowTick + 20
pp.run(0, nil)
nowTick = nowTick + 20
pp.run(0, nil)

-- 2) Channels + Band Picker modal + non-overlapping merged band cells
pp.run(EVT_VIRTUAL_EXIT, nil)
nowTick = nowTick + 5
pp.run(EVT_VIRTUAL_NEXT, nil)
nowTick = nowTick + 5
pp.run(EVT_VIRTUAL_ENTER, nil)
nowTick = nowTick + 20
pp.run(0, nil)
pp.run(EVT_TOUCH_TAP, { x = 300, y = 18 })
nowTick = nowTick + 20
pp.run(0, nil)
for _ = 1, 5 do pp.run(EVT_VIRTUAL_NEXT, nil) end
pp.run(EVT_VIRTUAL_ENTER, nil)
nowTick = nowTick + 20
pp.run(0, nil)

local merged = prim.buildMergedBandCells({
  { band = 1, ch = 1, busy = true }, { band = 1, ch = 3, busy = true },
  { band = 1, ch = 5, busy = true }, { band = 1, ch = 8, isCur = true },
}, 2)
assert(merged[1].band == 1 and merged[1].ch == 1, "R1 must stay pinned at slot 1")
assert(merged[3].band == 1 and merged[3].ch == 3, "R3 must stay pinned at slot 3")
assert(merged[5].band == 1 and merged[5].ch == 5, "R5 must stay pinned at slot 5")
assert(merged[8].band == 1 and merged[8].ch == 8, "R8 must stay pinned at slot 8")
for slot = 1, 8 do
  local c = merged[slot]
  assert(c ~= nil, "expected slot " .. tostring(slot) .. " populated")
  assert(not (c.band == 2 and (c.ch == 1 or c.ch == 4 or c.ch == 5)), "overlapping Fatshark ch leaked")
end

-- Regression: claiming Boscam A5 when R1/R3/R5 are active must NOT swap A5 or any other cell's slot
local beforeA5 = prim.buildMergedBandCells({
  { band = 1, ch = 1, busy = true }, { band = 1, ch = 3, busy = true }, { band = 1, ch = 5, busy = true },
}, 4)
local afterA5 = prim.buildMergedBandCells({
  { band = 1, ch = 1, busy = true }, { band = 1, ch = 3, busy = true }, { band = 1, ch = 5, busy = true },
  { band = 4, ch = 5, isCur = true },
}, 4)
for slot = 1, 8 do
  assert(beforeA5[slot] and afterA5[slot], "missing slot " .. tostring(slot))
  assert(beforeA5[slot].band == afterA5[slot].band and beforeA5[slot].ch == afterA5[slot].ch,
    "claiming A5 swapped slot " .. tostring(slot))
end

-- 3) navStack: My Practice -> PICK CHANNEL -> Channels -> RTN returns to My Practice
pp.run(EVT_VIRTUAL_EXIT, nil) -- back to Menu from Channels
nowTick = nowTick + 5
pp.run(0, nil)
pp.run(EVT_VIRTUAL_PREV, nil) -- focus My Practice (row 1)
pp.run(EVT_VIRTUAL_ENTER, nil) -- open My Practice
nowTick = nowTick + 20
pp.run(0, nil)
pp.run(EVT_TOUCH_TAP, { x = 350, y = 210 }) -- RELEASE
nowTick = nowTick + 20
pp.run(0, nil)
pp.run(EVT_TOUCH_TAP, { x = 350, y = 210 }) -- PICK CHANNEL
nowTick = nowTick + 20
local drawn = captureDrawText(function() pp.run(0, nil) end)
assert(hasText(drawn, "Channels"), "expected PICK CHANNEL to navigate to Channels")
pp.run(EVT_VIRTUAL_EXIT, nil) -- RTN must pop back to My Practice
nowTick = nowTick + 20
drawn = captureDrawText(function() pp.run(0, nil) end)
assert(hasText(drawn, "My Practice"), "expected RTN from Channels to pop back to My Practice")

-- 4) Laps page: BEST/TOP jump, scratch/delete, Break row navigation, RTN table exit, CLEAR modal
pp.run(EVT_VIRTUAL_EXIT, nil) -- back to Menu
nowTick = nowTick + 5
pp.run(0, nil)
pp.run(EVT_VIRTUAL_NEXT, nil) -- Channels
pp.run(EVT_VIRTUAL_NEXT, nil) -- Laps
pp.run(EVT_VIRTUAL_ENTER, nil) -- enter Laps
nowTick = nowTick + 20

local h1 = { 0xEA, 0xCE, 0x53, 0x16, 0x82, 1, 2, 0 }
h1[9] = 2; h1[10] = 0; h1[11] = 2; h1[12] = 0; h1[13] = 0x34; h1[14] = 0x05
h1[15] = 1; h1[16] = 0; h1[17] = 1; h1[18] = 2; h1[19] = 0x33; h1[20] = 0x05
for i = 21, 56 do h1[i] = 0 end
local h2 = { 0xEA, 0xCE, 0x53, 0x16, 0xFE, 2, 3, 0 }
local s1 = 342 + 1 * 16384; local s2 = 481 + 2 * 16384; local s3 = 509
h2[9] = s1 % 256; h2[10] = math.floor(s1 / 256)
h2[11] = s2 % 256; h2[12] = math.floor(s2 / 256)
h2[13] = s3 % 256; h2[14] = math.floor(s3 / 256)
for i = 15, 56 do h2[i] = 0 end
h2[49] = 0x33; h2[50] = 0x05; h2[51] = 1
rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h1 }
rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h2 }
nowTick = nowTick + 20
pp.run(0, nil)

-- Tap BEST pill, scratch directly via ENTER, verify DELETE pill, tap DELETE
pp.run(EVT_TOUCH_TAP, { x = 325, y = 18 })
nowTick = nowTick + 20
pp.run(0, nil)
pp.run(EVT_VIRTUAL_ENTER, nil)
nowTick = nowTick + 20
drawn = captureDrawText(function() pp.run(0, nil) end)
assert(hasText(drawn, "DELETE"), "expected DELETE pill in title bar when focused lap is scratched")
pp.run(EVT_TOUCH_TAP, { x = 160, y = 18 })
nowTick = nowTick + 20
pp.run(0, nil)

-- Regression: Break row + jog-wheel NEXT stays inside table, first RTN exits table, CLEAR opens modal
local h5 = { 0xEA, 0xCE, 0x53, 0x16, 0x85, 5, 10, 0 }
for k = 0, 4 do
  local p = 9 + k * 6
  h5[p] = 10 - k; h5[p + 1] = 0; h5[p + 2] = 10 - k; h5[p + 3] = (k == 2 and 2 or 0); h5[p + 4] = 0x34; h5[p + 5] = 0x05
end
for i = 39, 56 do h5[i] = 0 end
local h6 = { 0xEA, 0xCE, 0x53, 0x16, 0xFE, 6, 3, 0 }
for i = 9, 56 do h6[i] = 0 end
h6[49] = 0x33; h6[50] = 0x05; h6[51] = 2; h6[53] = 95 -- breakSec=95s after row 2
rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h5 }
rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h6 }
nowTick = nowTick + 20
pp.run(0, nil)
for _ = 1, 5 do pp.run(EVT_VIRTUAL_NEXT, nil) end
nowTick = nowTick + 20
drawn = captureDrawText(function() pp.run(0, nil) end)
assert(hasText(drawn, "Laps"), "expected scrolling across Break row to stay on Laps page")

pp.run(EVT_VIRTUAL_EXIT, nil) -- first RTN exits Laps table
nowTick = nowTick + 20
drawn = captureDrawText(function() pp.run(0, nil) end)
assert(hasText(drawn, "Laps"), "expected first RTN to exit Laps table, not leave Laps page")

pp.run(EVT_TOUCH_TAP, { x = 160, y = 18 }) -- CLEAR pill
nowTick = nowTick + 20
drawn = captureDrawText(function() pp.run(0, nil) end)
assert(hasText(drawn, "CLEAR YOUR LAPS?"), "expected CLEAR pill to open confirmation modal")
pp.run(EVT_VIRTUAL_EXIT, nil)
nowTick = nowTick + 20
pp.run(0, nil)

-- 5) Regression: 240-lap simulated BFF server — jump to PB (idx 210), fast scroll down AND fast scroll back up
--    must immediately populate visible rows via 0x50 relVis + symmetric upward/downward lookahead with ZERO "..."!
do
  local serverTot = 240
  local serverPbIdx = 210
  local serverBase = 0
  local lastAck = 0

  local function makeLapPkt(relOff, ack)
    local startIdx = serverBase + relOff
    local cnt = math.min(8, math.max(0, serverTot - startIdx))
    local totHi = bit32.band(math.floor(serverTot / 256), 0x07)
    local pkt = { 0xEA, 0xCE, 0x53, 0x16, 0x80 + totHi * 16 + cnt, ack, serverTot % 256, relOff }
    for i = 1, cnt do
      local idx = startIdx + i - 1
      local lapNum = serverTot - idx
      local base = 9 + (i - 1) * 6
      pkt[base] = lapNum % 256
      pkt[base + 1] = math.floor(lapNum / 256)
      pkt[base + 2] = lapNum % 256
      pkt[base + 3] = (idx == serverPbIdx and 2 or 0) + math.floor(lapNum / 256) * 4
      local cs = (idx == serverPbIdx) and 1125 or (1300 + (idx % 30))
      pkt[base + 4] = cs % 256
      pkt[base + 5] = math.floor(cs / 256)
    end
    for i = #pkt + 1, 56 do pkt[i] = 0 end
    return pkt
  end

  local function makeSplitPkt(relOff, ack)
    local pbHi = bit32.band(math.floor(serverPbIdx / 256), 0x0F)
    local pkt = { 0xEA, 0xCE, 0x53, 0x16, 0xFE, ack, 3 + pbHi * 16, relOff }
    for i = 9, 56 do pkt[i] = 0 end
    for row = 0, 4 do
      for si = 1, 3 do
        local pos = 9 + row * 8 + (si - 1) * 2
        local v = 420 + si * 10
        pkt[pos] = v % 256; pkt[pos + 1] = math.floor(v / 256)
      end
    end
    pkt[49] = 1125 % 256; pkt[50] = math.floor(1125 / 256); pkt[51] = serverPbIdx % 256
    return pkt
  end

  onTxPush = function(cmd, pkt)
    if cmd ~= 0x2D or not pkt or pkt[3] ~= 0x53 or pkt[4] ~= 0x12 then return end
    local seq, op, a0, a1 = pkt[5], pkt[6], pkt[7] or 0, pkt[8] or 0
    if op == 0x50 then -- PILOT_HIST_SEEK with relVis in bits 3..7 of a1
      serverBase = a0 + bit32.band(a1, 0x07) * 256
      local relVis = math.min(30, bit32.rshift(a1, 3))
      lastAck = seq
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapPkt(relVis, lastAck) }
    elseif op == 0x01 and a0 == 0x16 then -- POLL Page 0x16
      if bit32.btest(a1, 0x80) then
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapPkt(bit32.band(a1, 0x1F), lastAck) }
      elseif a1 >= 1 and a1 <= 31 then
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeSplitPkt(a1 - 1, lastAck) }
      end
    end
  end

  -- Seed initial 240-lap metadata
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapPkt(0, 0) }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeSplitPkt(0, 0) }
  nowTick = nowTick + 20
  pp.run(0, nil)

  -- Tap BEST pill -> jumps to PB (idx 210) -> 0x50 must immediately deliver visible rows!
  nowTick = nowTick + 2
  drawn = captureDrawText(function() pp.run(EVT_TOUCH_TAP, { x = 325, y = 18 }) end)
  assert(hasText(drawn, "TOP"), "expected TOP pill after jumping to PB idx 210")
  assert(not hasText(drawn, "..."), "expected 0x50 relVis reply to populate visible PB rows immediately without '...'")

  -- Fast scroll DOWN 20 rows from PB, then fast scroll UP 40 rows (back toward top)
  -- Symmetric lookahead + direction-aware lap prefetch + 20ms burst poll must keep visible rows hydrated without "..."
  for step = 1, 20 do
    nowTick = nowTick + 3
    drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_NEXT, nil) end)
    assert(not hasText(drawn, "..."), "saw '...' loading during fast downward scroll at step " .. tostring(step))
  end
  for step = 1, 40 do
    nowTick = nowTick + 3
    drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_PREV, nil) end)
    assert(not hasText(drawn, "..."), "saw '...' loading during fast upward scroll at step " .. tostring(step))
  end

  -- Now tap TOP pill and verify TOP hides cleanly
  nowTick = nowTick + 2
  drawn = captureDrawText(function() pp.run(EVT_TOUCH_TAP, { x = 225, y = 18 }) end)
  assert(not hasText(drawn, "TOP"), "expected TOP pill hidden after jumping back to top")
  assert(not hasText(drawn, "..."), "expected visible top rows hydrated immediately without '...'")

  onTxPush = nil
end
