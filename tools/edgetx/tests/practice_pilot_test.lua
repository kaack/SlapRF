-- Regression tests for Practice Pilot Color (pp_color.lua):
-- My Practice 0xFD, multi-band channel occupancy & non-swapping claim, navStack,
-- Laps table (BEST/TOP jump, scratch/delete, Break row navigation, RTN table exit,
-- CLEAR YOUR LAPS modal, and fast scroll after PB jump + fast scroll back up).

local function newPracticePilot()
  local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(prim, netUi)
  pp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "OneEye" })
  pp.run(0, nil)
  return pp
end

local function enterLapsTab(pp)
  nowTick = nowTick + 5
  pp.run(EVT_VIRTUAL_NEXT, nil) -- Channels
  pp.run(EVT_VIRTUAL_NEXT, nil) -- Laps
  pp.run(EVT_VIRTUAL_ENTER, nil) -- enter Laps
  nowTick = nowTick + 20
end

test("My Practice renders 0xFD AVG LAP and last 3 laps", function()
  local pp = newPracticePilot()
  nowTick = nowTick + 5
  pp.run(EVT_VIRTUAL_ENTER, nil)
  local d = { 0xEA, 0xCE, 0x53, 0x15, 0x0B, 1, 0x18, 0, 1, 1 }
  local nm = "OneEye "
  for i = 1, 7 do d[10 + i] = string.byte(nm, i) end
  d[18] = 255 -- clamped u8
  d[19] = 0x35; d[20] = 0x05 -- 13.33s
  d[21] = 0x33; d[22] = 0x05 -- 13.31s
  d[23] = 0x9B; d[24] = 0x0F -- 39.95s
  d[25] = 0xFD
  d[26] = 0x68; d[27] = 0x05 -- 13.84s avg
  d[28] = 483 % 256; d[29] = math.floor(483 / 256); d[30] = 0x35; d[31] = 0x05
  d[32] = 482 % 256; d[33] = math.floor(482 / 256); d[34] = 0x48; d[35] = 0x05
  d[36] = 481 % 256; d[37] = math.floor(481 / 256); d[38] = 0x33; d[39] = 0x05
  d[40] = 483 % 256; d[41] = math.floor(483 / 256) -- exact 16-bit lap count > 255
  for i = 42, 56 do d[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
  nowTick = nowTick + 20
  local drawn = captureDrawText(function() pp.run(0, nil) end)
  assertContains(drawn, "OneEye", "My Practice header shows pilot callsign instead of generic My Practice")
  assertNotContains(drawn, "My Practice", "generic My Practice title replaced by pilot callsign")
  assertContains(drawn, "AVG LAP", "AVG LAP card")
  assertContains(drawn, "LAST LAP  |  483 LAPS", "My Practice must display exact 16-bit lap count (>255)")
end)

test("Multi-band channel chooser pins active slots and never swaps on A5 claim", function()
  local merged = prim.buildMergedBandCells({
    { band = 1, ch = 1, busy = true }, { band = 1, ch = 3, busy = true },
    { band = 1, ch = 5, busy = true }, { band = 1, ch = 8, isCur = true },
  }, 2)
  assertEq(merged[1].band, 1, "R1 band"); assertEq(merged[1].ch, 1, "R1 ch")
  assertEq(merged[3].band, 1, "R3 band"); assertEq(merged[3].ch, 3, "R3 ch")
  assertEq(merged[5].band, 1, "R5 band"); assertEq(merged[5].ch, 5, "R5 ch")
  assertEq(merged[8].band, 1, "R8 band"); assertEq(merged[8].ch, 8, "R8 ch")
  for slot = 1, 8 do
    local c = merged[slot]
    assertTrue(c ~= nil, "expected slot " .. tostring(slot) .. " populated")
    assertFalse(c.band == 2 and (c.ch == 1 or c.ch == 4 or c.ch == 5), "overlapping Fatshark channel leaked")
  end

  -- Regression: claiming Boscam A5 when R1/R3/R5 are active must NOT swap any cell's slot
  local beforeA5 = prim.buildMergedBandCells({
    { band = 1, ch = 1, busy = true }, { band = 1, ch = 3, busy = true }, { band = 1, ch = 5, busy = true },
  }, 4)
  local afterA5 = prim.buildMergedBandCells({
    { band = 1, ch = 1, busy = true }, { band = 1, ch = 3, busy = true }, { band = 1, ch = 5, busy = true },
    { band = 4, ch = 5, isCur = true },
  }, 4)
  for slot = 1, 8 do
    assertTrue(beforeA5[slot] and afterA5[slot], "missing slot " .. tostring(slot))
    assertEq(afterA5[slot].band, beforeA5[slot].band, "slot " .. tostring(slot) .. " band shifted on A5 claim")
    assertEq(afterA5[slot].ch, beforeA5[slot].ch, "slot " .. tostring(slot) .. " ch shifted on A5 claim")
  end
end)

test("Channels Band Picker modal and navStack return from Channels -> My Practice", function()
  local pp = newPracticePilot()
  -- Open Channels, open Band Picker modal, switch to IMD6
  pp.run(EVT_VIRTUAL_NEXT, nil)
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

  -- Back to menu, open My Practice, RELEASE -> PICK CHANNEL -> Channels -> RTN returns to My Practice
  pp.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 5
  pp.run(0, nil)
  pp.run(EVT_VIRTUAL_PREV, nil)
  pp.run(EVT_VIRTUAL_ENTER, nil)
  local d = { 0xEA, 0xCE, 0x53, 0x15, 0x0B, 1, 0x18, 0, 1, 1 }
  for i = 11, 56 do d[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
  nowTick = nowTick + 20
  pp.run(0, nil)
  pp.run(EVT_TOUCH_TAP, { x = 350, y = 210 }) -- RELEASE
  nowTick = nowTick + 20
  pp.run(0, nil)
  local drawn = captureDrawText(function() pp.run(EVT_TOUCH_TAP, { x = 350, y = 210 }) end) -- PICK CHANNEL
  assertContains(drawn, "Channels", "PICK CHANNEL should navigate to Channels immediately")
  drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_EXIT, nil) end)
  assertContains(drawn, "OneEye", "RTN from Channels should pop back to pilot My Practice screen immediately")
  assertContains(drawn, "LAST LAP  |  --", "My Practice lap card rendered after RTN from Channels")
end)

test("Laps table scratch, DELETE pill, Break row navigation, RTN table exit, and CLEAR modal", function()
  local pp = newPracticePilot()
  enterLapsTab(pp)

  -- 0x50 initial sync ACK (since histBase starts at -1 to prevent stale server base desync)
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
  -- Let initial poll fire 0x50 seek(0) with seq=1, then deliver h1 (ack=1) + h2
  pp.run(0, nil)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h1 }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h2 }
  nowTick = nowTick + 20
  pp.run(0, nil)

  -- Tap BEST pill, scratch directly via ENTER, verify bottom footer shows "Hold ENT to delete"
  pp.run(EVT_TOUCH_TAP, { x = 325, y = 18 })
  nowTick = nowTick + 20
  pp.run(0, nil)
  -- Hold ENTER on unscratched lap must NOT open delete modal
  local drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER_LONG, nil) end)
  assertNotContains(drawn, "DELETE LAP?", "Hold ENT on unscratched lap should not open delete modal")

  drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER, nil) end)
  assertNotContains(drawn, "DELETE L1", "top bar should not show clunky DELETE pill")
  assertContains(drawn, "Hold ENTER to delete", "bottom footer should show Hold ENTER to delete when Lap 1 is scratched")

  -- Hold ENTER on scratched Lap 1 -> opens DELETE LAP? modal; confirming sends CMD_PILOT_DELETE_LAP (0x4F)
  drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_ENTER_LONG, nil) end)
  assertContains(drawn, "DELETE LAP?", "Hold ENT on scratched lap should open DELETE LAP? modal")
  txLog = {}
  pp.run(EVT_VIRTUAL_NEXT, nil) -- focus DELETE LAP
  pp.run(EVT_VIRTUAL_ENTER, nil)
  local sawDel = false
  for _, t in ipairs(txLog) do
    if t.cmd == 0x2D and t.data and t.data[6] == 0x4F and t.data[7] == 1 then sawDel = true end
  end
  assertTrue(sawDel, "confirming DELETE LAP? modal must send CMD_PILOT_DELETE_LAP (0x4F)")
  nowTick = nowTick + 20
  pp.run(0, nil)

  -- Break row + jog-wheel NEXT stays inside table, first RTN exits table, CLEAR opens modal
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
  for _ = 1, 4 do pp.run(EVT_VIRTUAL_NEXT, nil) end
  drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_NEXT, nil) end)
  assertContains(drawn, "Laps", "scrolling across Break row should stay on Laps page")

  drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_EXIT, nil) end)
  assertContains(drawn, "Laps", "first RTN should exit Laps table, not leave Laps page")

  -- Scrolled down -> contextual pill is TOP; tapping TOP jumps to top and morphs pill to CLEAR ALL
  assertContains(drawn, "TOP", "contextual pill should show TOP when scrolled down")
  drawn = captureDrawText(function() pp.run(EVT_TOUCH_TAP, { x = 225, y = 18 }) end)
  assertContains(drawn, "CLEAR ALL", "contextual pill should morph to CLEAR ALL at top")
  drawn = captureDrawText(function() pp.run(EVT_TOUCH_TAP, { x = 208, y = 18 }) end)
  assertContains(drawn, "CLEAR YOUR LAPS?", "CLEAR ALL pill should open confirmation modal")
  pp.run(EVT_VIRTUAL_EXIT, nil)
end)

test("240-lap PB jump + fast scroll down & back up never shows '...' loading", function()
  local pp = newPracticePilot()
  enterLapsTab(pp)

  local serverTot = 240
  local serverPbIdx = 210
  -- Simulate a STALE serverBase=18 left over from a previous session/reload!
  -- Entering Laps must immediately send 0x50 seek(0) so row 0 shows Lap 240 (NOT stale Lap 222!).
  local serverBase = 18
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
    if op == 0x50 then
      serverBase = a0 + bit32.band(a1, 0x07) * 256
      local relVis = math.min(30, bit32.rshift(a1, 3))
      lastAck = seq
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapPkt(relVis, lastAck) }
    elseif op == 0x01 and a0 == 0x16 then
      if bit32.btest(a1, 0x80) then
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapPkt(bit32.band(a1, 0x1F), lastAck) }
      elseif a1 >= 1 and a1 <= 31 then
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeSplitPkt(a1 - 1, lastAck) }
      end
    end
  end

  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLapPkt(0, 0) }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeSplitPkt(0, 0) }
  nowTick = nowTick + 20
  pp.run(0, nil)
  -- Initial 0x50 sync must reset stale serverBase=18 -> 0 and render newest Lap 240 at top!
  assertEq(serverBase, 0, "entering Laps must sync serverBase to 0 via 0x50")
  nowTick = nowTick + 20
  local initDrawn = captureDrawText(function() pp.run(0, nil) end)
  assertContains(initDrawn, "240", "newest Lap 240 must be at top (not stale Lap 222)")

  -- Tap BEST pill -> jumps to PB idx 210 (contextual pill becomes TOP, hiding CLEAR ALL)
  nowTick = nowTick + 2
  local drawn = captureDrawText(function() pp.run(EVT_TOUCH_TAP, { x = 325, y = 18 }) end)
  assertContains(drawn, "TOP", "contextual pill should morph to TOP after jumping to PB idx 210")
  assertNotContains(drawn, "CLEAR ALL", "CLEAR ALL should hide while scrolled down")
  assertNotContains(drawn, "...", "0x50 relVis reply should populate visible PB rows immediately")

  -- Fast scroll DOWN 20 rows, then fast scroll UP 40 rows
  for step = 1, 20 do
    nowTick = nowTick + 3
    drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_NEXT, nil) end)
    assertNotContains(drawn, "...", "fast downward scroll step " .. tostring(step))
  end
  for step = 1, 40 do
    nowTick = nowTick + 3
    drawn = captureDrawText(function() pp.run(EVT_VIRTUAL_PREV, nil) end)
    assertNotContains(drawn, "...", "fast upward scroll step " .. tostring(step))
  end

  -- Tap TOP pill -> back to top (contextual pill morphs back to CLEAR ALL)
  nowTick = nowTick + 2
  drawn = captureDrawText(function() pp.run(EVT_TOUCH_TAP, { x = 225, y = 18 }) end)
  assertNotContains(drawn, "TOP", "TOP pill should hide after jumping back to top")
  assertContains(drawn, "CLEAR ALL", "contextual pill should morph back to CLEAR ALL at top")
  assertNotContains(drawn, "...", "visible top rows should hydrate immediately")
end)

test("Channels tab hydrates full 12-char pilot callsigns via 0xFC without 2-char or 6-char truncation", function()
  local pp = newPracticePilot()
  local polledOffsets = {}
  local function putFixed(pkt, start1, width, txt)
    for i = 1, width do
      pkt[start1 + i - 1] = (i <= #txt) and string.byte(txt, i) or 32
    end
  end
  onTxPush = function(cmd, pkt)
    if cmd ~= 0x2D or not pkt or pkt[3] ~= 0x53 or pkt[4] ~= 0x12 then return end
    local op, a0, a1 = pkt[6], pkt[7] or 0, pkt[8] or 0
    if op == 0x01 and a0 == 0x15 then
      local cleanOff = bit32.band(a1, 0x9F)
      polledOffsets[#polledOffsets + 1] = cleanOff
      if cleanOff == 0x82 then
        -- Multi-band status frame for Raceband (band=1): R1=SwampDog (2-char "SW"), R5=BigRamonFPV (2-char "BI")
        local d = { 0xEA, 0xCE, 0x53, 0x15, 0x09, 1, 0x18, 0, 0, 1 }
        for i = 11, 56 do d[i] = 0 end
        d[25] = bit32.bor(bit32.lshift(1, 3), 2); d[26] = 0x11; d[27] = string.byte("S"); d[28] = string.byte("W")
        for ch = 2, 8 do
          local base = 25 + (ch - 1) * 4
          d[base] = (ch == 5) and 2 or 0
          d[base + 1] = 0x10 + ch
          d[base + 2] = (ch == 5) and string.byte("B") or 45
          d[base + 3] = (ch == 5) and string.byte("I") or 45
        end
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
      elseif cleanOff == 0x92 then
        -- 0xFC half 0 (cells 1..4): R1 = "SwampDog" (8 chars > old 6-char limit)
        local d = { 0xEA, 0xCE, 0x53, 0x15, 0x01, 0xFC, 0, 1 }
        for i = 9, 56 do d[i] = 32 end
        putFixed(d, 9, 12, "SwampDog")
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
      elseif cleanOff == 0x93 then
        -- 0xFC half 1 (cells 5..8): R5 = "BigRamonFPV" (11 chars > old 6/9-char limits)
        local d = { 0xEA, 0xCE, 0x53, 0x15, 0x01, 0xFC, 0, 0x81 }
        for i = 9, 56 do d[i] = 32 end
        putFixed(d, 9, 12, "BigRamonFPV")
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
      end
    end
  end

  -- Enter Channels tab: advance past 12-tick boot gate, then fast 2-tick warm-up hydrates status + both 12-char halves within 60 ms
  nowTick = nowTick + 15
  pp.run(EVT_VIRTUAL_NEXT, nil)
  nowTick = nowTick + 1
  pp.run(EVT_VIRTUAL_ENTER, nil)
  for _ = 1, 2 do
    nowTick = nowTick + 2
    pp.run(0, nil)
  end
  nowTick = nowTick + 2
  local drawn = captureDrawText(function() pp.run(0, nil) end)
  assertContains(drawn, "SwampDog", "Channel R1 card must display full 8-char callsign SwampDog")
  assertContains(drawn, "BigRamonFPV", "Channel R5 card must display full 11-char callsign BigRamonFPV")
  assertNotContains(drawn, "SW", "Channel R1 must not stay stuck on 2-letter short prefix SW")
end)

test("Practice Pilot armed screen lock banner never hardcodes CH5", function()
  local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(prim, netUi)
  pp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "Morbid" })
  local origGetValue = getValue
  getValue = function(src)
    if src == "ch5" then return 1024 end
    return origGetValue and origGetValue(src) or 0
  end
  rxQueue[#rxQueue + 1] = {
    cmd = 0x2D,
    data = { 0xEA, 0xCE, 0x53, 0x15, 0x05, 1, 0, 0x14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 },
  }
  pp.run(0, nil)
  nowTick = nowTick + 20
  local drawn = captureDrawText(function()
    pp.run(EVT_VIRTUAL_ENTER, nil) -- enter My Practice
  end)
  getValue = origGetValue
  local joined = table.concat(drawn, " | ")
  assertTrue(string.find(joined, "SCREEN LOCKED", 1, true) ~= nil, "armed My Practice must show SCREEN LOCKED")
  assertTrue(string.find(joined, "CH5", 1, true) == nil, "armed My Practice must not hardcode CH5: " .. joined)
end)

test("boot_color Create Profile returns to Step 2 Choose pilot profile (SIGN IN AS <CALLSIGN>)", function()
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ skipSplash = true, startStep = 2 })
  local unboundPkt = { 0xEA, 0xCE, 0x53, 0x1C, 0x80, 0, 0, 0, 0, 1 }
  for i = 11, 56 do unboundPkt[i] = 0 end
  -- Simulate ELRS UID synced via backpack status (flag 0x80)
  local bpPkt = { 0xEA, 0xCE, 0x53, 0x10, 1, 48, 192, 168, 1, 28, 0x85, 0, 1, 2 }
  for i = 15, 49 do bpPkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpPkt }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = unboundPkt }
  local signDrawn = captureDrawText(function() boot.run(0, nil) end)
  assertContains(signDrawn, "CREATE PROFILE", "Step 2 unbound screen must render CREATE PROFILE: " .. table.concat(signDrawn, " | "))

  -- Tap CREATE PROFILE (focusIdx defaults to CREATE PROFILE -> press ENTER)
  nowTick = nowTick + 5
  boot.run(EVT_VIRTUAL_ENTER, nil) -- opens callsign keyboard
  -- Tap 'R' key on uppercase keyboard and tap green confirm checkmark (x=435, y=224)
  nowTick = nowTick + 5
  boot.run(EVT_TOUCH_TAP, { x = 165, y = 104 })
  nowTick = nowTick + 5
  local afterConfirm = captureDrawText(function()
    boot.run(EVT_TOUCH_TAP, { x = 435, y = 224 })
  end)
  local joined = table.concat(afterConfirm, " | ")
  assertTrue(string.find(joined, "Choose pilot profile (2/3)", 1, true) ~= nil, "creating profile must return to Choose pilot profile (2/3): " .. joined)
  assertTrue(string.find(joined, "SIGN IN AS ", 1, true) ~= nil, "Step 2 must show SIGN IN AS <CALLSIGN> confirmation button: " .. joined)
end)

test("Color and Monochrome Practice Pilot send 0x4C arm=0 on CH5 disarm even while simFly echo is still true", function()
  local origGetValue = getValue
  local ch5Val = -1024
  getValue = function(src)
    if src == "ch5" then return ch5Val end
    return origGetValue and origGetValue(src) or 0
  end

  local ok, err = pcall(function()
    -- 1. Color Practice Pilot (pp_color.lua)
    local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(prim, netUi)
    pp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "Morbid" })
    rxQueue[#rxQueue + 1] = {
      cmd = 0x2D,
      data = { 0xEA, 0xCE, 0x53, 0x15, 0x05, 1, 0x14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 },
    }
    nowTick = nowTick + 20
    pp.run(0, nil)

    -- Arm CH5 -> pushes 0x4C arg0=1; server echoes simFlying bit (0x80 on byte 7)
    txLog = {}
    ch5Val = 1024
    nowTick = nowTick + 20
    rxQueue[#rxQueue + 1] = {
      cmd = 0x2D,
      data = { 0xEA, 0xCE, 0x53, 0x15, 0x05, 1, 0x94, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 },
    }
    pp.run(0, nil)
    local sawColorArm = false
    for _, tx in ipairs(txLog) do
      if tx.cmd == 0x2D and tx.data[6] == 0x4C and tx.data[7] == 1 then sawColorArm = true end
    end
    assertTrue(sawColorArm, "pp_color must send 0x4C arg0=1 when CH5 arms")

    -- Disarm CH5 while me.simFlying is STILL true -> must immediately push 0x4C arg0=0!
    txLog = {}
    ch5Val = -1024
    nowTick = nowTick + 20
    pp.run(0, nil)
    local sawColorDisarm = false
    for _, tx in ipairs(txLog) do
      if tx.cmd == 0x2D and tx.data[6] == 0x4C and tx.data[7] == 0 then sawColorDisarm = true end
    end
    assertTrue(sawColorDisarm, "pp_color must send 0x4C arg0=0 when CH5 disarms even while simFlying echo is true")

    -- 2. Monochrome Practice Pilot (m_core.lua -> mp_run.lua)
    LCD_W, LCD_H = 128, 64
    lcd.RGB = nil
    local core = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/m_core.lua"))()
    core.init({ page = "mp_run", app = "pp", mySlot = 1, myName = "Morbid", splashDone = true })
    core.run(0); core.run(0); core.run(0) -- load & init mp_run
    rxQueue[#rxQueue + 1] = {
      cmd = 0x2D,
      data = { 0xEA, 0xCE, 0x53, 0x15, 0x05, 1, 0x14, 1, 0, 1 },
    }
    nowTick = nowTick + 20
    core.run(0)

    txLog = {}
    ch5Val = 1024
    nowTick = nowTick + 20
    rxQueue[#rxQueue + 1] = {
      cmd = 0x2D,
      data = { 0xEA, 0xCE, 0x53, 0x15, 0x05, 1, 0x94, 1, 0, 1 },
    }
    core.run(0)
    local sawMonoArm = false
    for _, tx in ipairs(txLog) do
      if tx.cmd == 0x2D and tx.data[6] == 0x4C and tx.data[7] == 1 then sawMonoArm = true end
    end
    assertTrue(sawMonoArm, "mp_run must send 0x4C arg0=1 when CH5 arms")

    txLog = {}
    ch5Val = -1024
    nowTick = nowTick + 20
    core.run(0)
    local sawMonoDisarm = false
    for _, tx in ipairs(txLog) do
      if tx.cmd == 0x2D and tx.data[6] == 0x4C and tx.data[7] == 0 then sawMonoDisarm = true end
    end
    assertTrue(sawMonoDisarm, "mp_run must send 0x4C arg0=0 when CH5 disarms even while simFly echo is true")
  end)

  getValue = origGetValue
  if not ok then error(err) end
end)

test("Monochrome Carousel partial telemetry on S.rd and S.pd never causes nil comparisons when opening mrd_run or mpd_run", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil

  -- 1. Race Director Carousel (m_car) receives Page 0x11 (sets S.rd.phase without S.rd.targetLaps), then enters Run (mrd_run)
  local coreRD = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/m_core.lua"))()
  coreRD.init({ page = "m_car", app = "rd", canDirect = true, splashDone = true })
  coreRD.run(0); coreRD.run(0); coreRD.run(0)
  local pkt11 = { 0xEA, 0xCE, 0x53, 0x11, 1, 0x31, 0, 0, 0, 1 }
  for i = 11, 56 do pkt11[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = pkt11 }
  coreRD.run(0)
  -- Card 3 (after Role toggle 1, Track 2, Pilots 3 -> focus 4) is RUN -> step NEXT twice then press ENTER to load mrd_run with empty rxQueue!
  coreRD.run(EVT_VIRTUAL_NEXT); coreRD.run(EVT_VIRTUAL_NEXT)
  coreRD.run(EVT_VIRTUAL_ENTER)
  coreRD.run(0); coreRD.run(0); coreRD.run(0)
  local drawnRD = captureDrawText(function() coreRD.run(0) end)
  local jRD = ""; for i = 1, #drawnRD do jRD = jRD .. (i > 1 and " | " or "") .. tostring(drawnRD[i]) end
  assertContains(drawnRD, "START", "mrd_run must render START after m_car, got: " .. jRD)

  -- 2. Practice Director Carousel (m_car) receives Page 0x13 (sets S.pd.totLaps without S.pd.clockSec), then enters Run (mpd_run)
  local corePD = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/m_core.lua"))()
  corePD.init({ page = "m_car", app = "pd", canDirect = true, splashDone = true })
  corePD.run(0); corePD.run(0); corePD.run(0)
  local pkt13 = { 0xEA, 0xCE, 0x53, 0x13, 1, 0, 0, 0, 0, 0, 2, 5 }
  for i = 13, 56 do pkt13[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = pkt13 }
  corePD.run(0)
  corePD.run(EVT_VIRTUAL_NEXT); corePD.run(EVT_VIRTUAL_NEXT)
  corePD.run(EVT_VIRTUAL_ENTER)
  corePD.run(0); corePD.run(0); corePD.run(0)
  local drawnPD = captureDrawText(function() corePD.run(0) end)
  local jPD = ""; for i = 1, #drawnPD do jPD = jPD .. (i > 1 and " | " or "") .. tostring(drawnPD[i]) end
  assertContains(drawnPD, "00:00", "mpd_run must render clock 00:00 cleanly after m_car partial 0x13 hydration, got: " .. jPD)
  assertContains(drawnPD, "CLEAR", "mpd_run must render CLEAR softkey cleanly after m_car partial 0x13 hydration, got: " .. jPD)
end)

test("Color Lua drawProfile renders decimal comma-separated UID below colon-hex UID", function()
  assertEq(prim.uidHexToDecCsv("44:F3:81:E2:9B:0D"), "68,243,129,226,155,13", "uidHexToDecCsv colon hex")
  assertEq(prim.uidHexToDecCsv("00:2F:6E:73:01:1E"), "0,47,110,115,1,30", "uidHexToDecCsv leading zero")
  assertEq(prim.uidHexToDecCsv(""), "", "uidHexToDecCsv empty")

  local btns = {}
  local foc = 0
  local drawn = captureDrawText(function()
    prim.drawProfile({
      title = "Pilot Profile",
      paired = true,
      uid = "44:F3:81:E2:9B:0D",
      name = "OneEyeFPV",
      ch = "R8",
      buttons = btns,
      getFocus = function() return foc end,
      setFocus = function(v) foc = v end,
      drawBox = function() end,
      drawPill = function() end,
      addBackBtn = function() btns[#btns + 1] = {} end,
      addActionBtn = function() btns[#btns + 1] = {} end,
      onBack = function() end,
      onSignOut = function() end,
      onUnpair = function() end,
      C = {
        SURF = 0, SURF2 = 0, BORDER = 0, TEXT = 0, TEXT2 = 0, MUTED = 0,
        ACCENT = 0, GOOD = 0, GOOD_BG = 0, GOOD_BORD = 0, BAD = 0,
        CH_FG = 0, CH_BG = 0, CH_BD = 0,
      },
    })
  end)
  assertContains(drawn, "44:F3:81:E2:9B:0D", "colon-hex UID rendered")
  assertContains(drawn, "(Hex)", "(Hex) label rendered next to colon-hex UID")
  assertContains(drawn, "68,243,129,226,155,13", "decimal CSV UID rendered below colon-hex UID")
  assertContains(drawn, "(Dec.)", "(Dec.) label rendered next to decimal CSV UID")
end)

test("Color Practice Pilot RELEASE sends explicit idempotent 0x48 arg0=1 and ignores stale directory channel when off-track", function()
  local pp = newPracticePilot()
  nowTick = nowTick + 5
  pp.run(EVT_VIRTUAL_ENTER, nil) -- open My Practice

  -- Off-track frame (fl=0x10: onTrack=false) carrying stale directory channel byte 0x13 (R3) must stay in pits
  local stale = { 0xEA, 0xCE, 0x53, 0x15, 0x10, 1, 0x13, 0, 1, 1 }
  for i = 11, 56 do stale[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = stale }
  nowTick = nowTick + 20
  local offDrawn = captureDrawText(function() pp.run(0, nil) end)
  assertContains(offDrawn, "IN PITS (MUTED)", "off-track frame renders IN PITS (MUTED)")
  assertContains(offDrawn, "PICK CHANNEL", "off-track frame renders PICK CHANNEL button instead of RELEASE R3")
  assertNotContains(offDrawn, "RELEASE R3", "stale directory channel byte must never show RELEASE R3 when onTrack=false")

  -- On-track frame on R3 (fl=0x1A: onTrack+inSess+hasElrs, d[7]=0x13, cell 3 st=1 YOU) -> RELEASE R3 sends 0x48 arg0=1
  local active = { 0xEA, 0xCE, 0x53, 0x15, 0x1A, 1, 0x13, 0, 2, 1 }
  for i = 11, 56 do active[i] = 0 end
  active[25 + 2 * 4] = 1
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = active }
  nowTick = nowTick + 20
  local onDrawn = captureDrawText(function() pp.run(0, nil) end)
  assertContains(onDrawn, "RELEASE R3", "active R3 frame renders RELEASE R3 button")

  txLog = {}
  pp.run(EVT_TOUCH_TAP, { x = 350, y = 210 }) -- tap RELEASE R3
  local saw48Explicit = false
  for _, t in ipairs(txLog) do
    if t.cmd == 0x2D and t.data and t.data[6] == 0x48 and t.data[7] == 1 then saw48Explicit = true end
  end
  assertTrue(saw48Explicit, "tapping RELEASE R3 on Color My Practice sends 0x48 with arg0=1")
end)
