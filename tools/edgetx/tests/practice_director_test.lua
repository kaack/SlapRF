-- Regression tests for Practice Director Color (pd_color.lua) Laps page:
-- verifies "All Pilots" is removed from pilot chooser and individual pilot laps
-- use the exact shared ui_laps.lua tabular UI (splits, PB, contextual pill, CLEAR LAPS? modal).

local function pushLivePilotsFrame()
  -- Page 0x13 (PAGE_PRAC_LIVE) with offset&0x80: 2 pilots (slot 1 "FAERRY", slot 9 "OneEye")
  local d = { 0xEA, 0xCE, 0x53, 0x13, 0x01, 0, 12, 0, 1, 10, 2, 0 }
  -- Pilot 1 at d[13..23] (pkt[10..20]): 6B name, bandCh|0x80, slot, laps, lastCs u16
  local p1 = "FAERRY"
  for i = 1, 6 do d[12 + i] = string.byte(p1, i) end
  d[19] = 0x80 + 0x11; d[20] = 1; d[21] = 12; d[22] = 0x34; d[23] = 0x05
  -- Pilot 2 at d[24..34]:
  local p2 = "OneEye"
  for i = 1, 6 do d[23 + i] = string.byte(p2, i) end
  d[30] = 0x80 + 0x12; d[31] = 9; d[32] = 25; d[33] = 0x33; d[34] = 0x05
  for i = 35, 56 do d[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
end

test("Practice Director Laps pilot chooser removes All Pilots and opens shared ui_laps table", function()
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 9, myName = "OneEye" })
  pushLivePilotsFrame()
  nowTick = nowTick + 20
  pd.run(0, nil)

  -- Navigate menu: Track (1) -> Pilots (2) -> Run (3) -> Laps (4)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  -- Push Page 0x14 sub-page 0xFD (2 pilots x 21B: exact 16-bit totalLaps=1947, per-pilot laps>255, BEST, 3-CON, prev1..3)
  local sumPkt = { 0xEA, 0xCE, 0x53, 0x14, 0xFD, 0, 0, 2, 1947 % 256, math.floor(1947 / 256), 2 }
  -- Pilot 1 at d[12..32] (slot=1, "FAERRY  ", laps=488, bestCs=1281, best3Cs=3912, prev1=1341, prev2=1388)
  sumPkt[12] = 1
  local n1 = "FAERRY  "
  for i = 1, 8 do sumPkt[12 + i] = string.byte(n1, i) end
  sumPkt[21] = 488 % 256; sumPkt[22] = math.floor(488 / 256)
  sumPkt[23] = 1281 % 256; sumPkt[24] = math.floor(1281 / 256)
  sumPkt[25] = 3912 % 256; sumPkt[26] = math.floor(3912 / 256)
  sumPkt[27] = 1341 % 256; sumPkt[28] = math.floor(1341 / 256)
  sumPkt[29] = 1388 % 256; sumPkt[30] = math.floor(1388 / 256)
  sumPkt[31] = 0; sumPkt[32] = 0
  -- Pilot 2 at d[33..53] (slot=9, "OneEye  ", laps=483, bestCs=584, best3Cs=2698, prev1=1332, prev2=1350)
  sumPkt[33] = 9
  local n2 = "OneEye  "
  for i = 1, 8 do sumPkt[33 + i] = string.byte(n2, i) end
  sumPkt[42] = 483 % 256; sumPkt[43] = math.floor(483 / 256)
  sumPkt[44] = 584 % 256; sumPkt[45] = math.floor(584 / 256)
  sumPkt[46] = 2698 % 256; sumPkt[47] = math.floor(2698 / 256)
  sumPkt[48] = 1332 % 256; sumPkt[49] = math.floor(1332 / 256)
  sumPkt[50] = 1350 % 256; sumPkt[51] = math.floor(1350 / 256)
  sumPkt[52] = 0; sumPkt[53] = 0
  for i = 54, 56 do sumPkt[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = sumPkt }
  nowTick = nowTick + 20
  local drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(drawn, "Laps", "Laps pilot chooser header")
  assertContains(drawn, "1947 LAPS", "title pill must show exact 16-bit session totalLaps (>255)")
  assertContains(drawn, "PILOT", "PILOT column header")
  assertContains(drawn, "BEST", "BEST column header")
  assertContains(drawn, "3-CON", "3-CON column header")
  assertContains(drawn, "LAPS", "LAPS column header")
  assertNotContains(drawn, "All Pilots", "All Pilots option must be removed from Practice Director Laps")
  assertContains(drawn, "FAERRY", "first pilot should appear in chooser")
  assertContains(drawn, "488", "FAERRY exact 16-bit lap count > 255")
  assertContains(drawn, "OneEye", "second pilot should appear in chooser")
  assertContains(drawn, "483", "OneEye exact 16-bit lap count > 255")
  assertContains(drawn, ".84", "OneEye best lap centiseconds displayed")
  assertContains(drawn, ".98", "OneEye best 3-consec centiseconds displayed")

  -- Regression: receiving 0xFD summary frames over >6s must keep lastServerTick fresh (never trigger CONNECTION LOST)
  for _ = 1, 8 do
    nowTick = nowTick + 100
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = sumPkt }
    drawn = captureDrawText(function() pd.run(0, nil) end)
    assertNotContains(drawn, "CONNECTION LOST", "0xFD summary frames must refresh lastServerTick heartbeat")
  end

  -- Select first pilot (FAERRY) -> enters shared ui_laps table
  local lastAck = 0
  onTxPush = function(cmd, pkt)
    if cmd == 0x2D and pkt and pkt[3] == 0x53 and pkt[4] == 0x12 then
      if pkt[6] == 0x35 or pkt[6] == 0x50 then
        lastAck = pkt[5]
        local h1 = { 0xEA, 0xCE, 0x53, 0x16, 0x82, lastAck, 2, 0 }
        h1[9] = 2; h1[10] = 0; h1[11] = 2; h1[12] = 0; h1[13] = 0x34; h1[14] = 0x05
        h1[15] = 1; h1[16] = 0; h1[17] = 1; h1[18] = 2; h1[19] = 0x33; h1[20] = 0x05
        for i = 21, 56 do h1[i] = 0 end
        local h2 = { 0xEA, 0xCE, 0x53, 0x16, 0xFE, lastAck, 3, 0 }
        local s1 = 342 + 1 * 16384; local s2 = 481 + 2 * 16384; local s3 = 509
        h2[9] = s1 % 256; h2[10] = math.floor(s1 / 256)
        h2[11] = s2 % 256; h2[12] = math.floor(s2 / 256)
        h2[13] = s3 % 256; h2[14] = math.floor(s3 / 256)
        for i = 15, 56 do h2[i] = 0 end
        h2[49] = 0x33; h2[50] = 0x05; h2[51] = 1
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h1 }
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h2 }
      end
    end
  end

  nowTick = nowTick + 20
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(drawn, "FAERRY", "pilot name in title bar")
  assertContains(drawn, "LAP", "tabular LAP column header")
  assertContains(drawn, "S1", "sector S1 header")
  assertContains(drawn, "TIME", "tabular TIME column header")
  assertContains(drawn, "CLEAR ALL", "contextual CLEAR ALL pill at top")

  -- Scratch focused Lap 2 via ENTER -> bottom footer shows "Hold ENT to delete" (no top DELETE pill)
  nowTick = nowTick + 5
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER, nil) end)
  assertNotContains(drawn, "DELETE L2", "top bar should not show clunky DELETE pill")
  assertContains(drawn, "Hold ENTER to delete", "bottom footer should show Hold ENTER to delete when scratched")

  -- Hold ENTER on scratched Lap 2 -> opens DELETE LAP? confirmation modal; CANCEL closes it
  nowTick = nowTick + 5
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER_LONG, nil) end)
  assertContains(drawn, "DELETE LAP?", "Hold ENT on scratched lap should open DELETE LAP? modal")
  nowTick = nowTick + 5
  pd.run(EVT_VIRTUAL_EXIT, nil)

  -- Hold ENTER again and confirm DELETE LAP -> sends CMD_PILOT_DELETE_LAP (0x4F)
  nowTick = nowTick + 5
  pd.run(EVT_VIRTUAL_ENTER_LONG, nil)
  txLog = {}
  nowTick = nowTick + 5
  pd.run(EVT_VIRTUAL_NEXT, nil) -- focus DELETE LAP
  nowTick = nowTick + 5
  pd.run(EVT_VIRTUAL_ENTER, nil)
  local sawDel = false
  for _, t in ipairs(txLog) do
    if t.cmd == 0x2D and t.data and t.data[6] == 0x4F and t.data[7] == 2 then sawDel = true end
  end
  assertTrue(sawDel, "confirming DELETE LAP? modal must send CMD_PILOT_DELETE_LAP (0x4F)")

  -- Tap CLEAR ALL -> opens CLEAR LAPS? modal
  nowTick = nowTick + 20
  drawn = captureDrawText(function() pd.run(EVT_TOUCH_TAP, { x = 208, y = 18 }) end)
  assertContains(drawn, "CLEAR LAPS?", "CLEAR ALL pill should open CLEAR LAPS? confirmation modal")
  pd.run(EVT_VIRTUAL_EXIT, nil)

  -- First RTN exits table (stays on FAERRY laps), second RTN returns to Laps pilot chooser
  nowTick = nowTick + 20
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_EXIT, nil) end)
  assertContains(drawn, "FAERRY", "first RTN exits table while staying on pilot laps")
  nowTick = nowTick + 20
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_EXIT, nil) end)
  assertContains(drawn, "Laps", "second RTN returns to Laps pilot chooser")
  assertNotContains(drawn, "All Pilots", "All Pilots remains absent on return")
end)

test("Practice Director Run adapts dynamic tile grid (1..8 pilots) and falls back to rows (>8)", function()
  local function makeLive(totPilots)
    local d = { 0xEA, 0xCE, 0x53, 0x13, 0x01, 0, 12, 0, 1, 10, totPilots, 0 }
    for idx = 0, math.min(3, totPilots - 1) do
      local nm = string.format("P%-5d", idx + 1)
      local base = 12 + idx * 11
      for j = 1, 6 do d[base + j] = string.byte(nm, j) end
      d[base + 7] = 0x80 + 0x10 + (idx + 1)
      d[base + 8] = idx + 1
      d[base + 9] = 15
      d[base + 10] = 0x34; d[base + 11] = 0x05
    end
    for i = #d + 1, 56 do d[i] = 0 end
    return d
  end

  for _, n in ipairs({ 1, 2, 4, 6, 8, 10 }) do
    local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
    pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeLive(n) }
    -- Also push a 0xFD summary frame with 6 sparkline points + RGB332 pilot color to exercise _P.drawPixelLine
    local spkPkt = { 0xEA, 0xCE, 0x53, 0x14, 0xFD, 0, 0, n, 40, 0, 1 }
    spkPkt[12] = 1
    local nm1 = "P1      "
    for j = 1, 8 do spkPkt[12 + j] = string.byte(nm1, j) end
    spkPkt[21] = 15; spkPkt[22] = 0
    spkPkt[23] = 0x33; spkPkt[24] = 0x05
    spkPkt[25] = 0x9B; spkPkt[26] = 0x0F
    spkPkt[27] = 40; spkPkt[28] = 120; spkPkt[29] = 180; spkPkt[30] = 90; spkPkt[31] = 220; spkPkt[32] = 254
    for j = 33, 56 do spkPkt[j] = 0 end
    spkPkt[54] = 0xE0 -- red RGB332
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = spkPkt }
    nowTick = nowTick + 20
    pd.run(0, nil)
    -- Navigate menu: Track (1) -> Pilots (2) -> Run (3)
    pd.run(EVT_VIRTUAL_NEXT, nil)
    pd.run(EVT_VIRTUAL_NEXT, nil)
    nowTick = nowTick + 20
    local drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER, nil) end)
    assertContains(drawn, "Run", "Run header for n=" .. tostring(n))
    assertContains(drawn, "P1", "first pilot rendered for n=" .. tostring(n))
    if n <= 8 then
      assertContains(drawn, "PB 13.31", "tile view shows PB stat for n=" .. tostring(n))
    else
      assertNotContains(drawn, "PB 13.31", "row fallback (>8 pilots) does not render tile PB stat")
    end
    if n == 4 then
      -- Tapping first pilot tile opens My Practice-style Pilot Hub with VIEW LAPS & CHANGE CHANNEL
      nowTick = nowTick + 20
      drawn = captureDrawText(function() pd.run(EVT_TOUCH_TAP, { x = 80, y = 80 }) end)
      assertContains(drawn, "PERSONAL BEST", "Pilot Hub shows PERSONAL BEST card")
      assertContains(drawn, "BEST 3-CONSEC", "Pilot Hub shows BEST 3-CONSEC card")
      assertContains(drawn, "AVG LAP", "Pilot Hub shows AVG LAP card")
      assertContains(drawn, "VIEW LAPS", "Pilot Hub shows VIEW LAPS button")
      assertContains(drawn, "CHANGE CHANNEL", "Pilot Hub shows CHANGE CHANNEL button")
    end
  end
end)

test("Practice Director Run clock runs smoothly natively and freezes when paused", function()
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  -- Running session at 02:26 (146s) with 1 pilot (d[6]=0 -> non-roster, d[11]=pilotTotal=1)
  local d = { 0xEA, 0xCE, 0x53, 0x13, 0x01, 0, 146, 0, 1, 0, 1, 0 }
  for i = 13, 56 do d[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d }
  nowTick = nowTick + 20
  pd.run(0, nil)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  local drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER, nil) end)
  assertTrue(string.find(table.concat(drawn), "02:26", 1, true) ~= nil, "initial clock 02:26")

  -- Advance 300 ticks (3.0s) with NO new server packet -> local clock advances smoothly to 02:29
  nowTick = nowTick + 300
  drawn = captureDrawText(function() pd.run(0, nil) end)
  assertTrue(string.find(table.concat(drawn), "02:29", 1, true) ~= nil, "native local clock should tick smoothly to 02:29")

  -- Pause session at 02:29 -> advancing another 200 ticks must stay frozen at 02:29 (zero idle redraws while paused)
  local dp = { 0xEA, 0xCE, 0x53, 0x13, 0x02, 0, 149, 0, 2, 0, 1, 0 }
  for i = 13, 56 do dp[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dp }
  nowTick = nowTick + 20
  drawn = captureDrawText(function() pd.run(0, nil) end)
  assertTrue(string.find(table.concat(drawn), "02:29", 1, true) ~= nil, "paused clock must render 02:29")
  nowTick = nowTick + 200
  local idleDrawn = captureDrawText(function() pd.run(0, nil) end)
  assertEq(#idleDrawn, 0, "paused Run screen must do zero idle redraws so 02:29 stays frozen in retained framebuffer")

  -- Tap CLEAR button (x=382..472, y=5..31) -> must open CLEAR ALL LAPS? confirmation modal
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dp }
  nowTick = nowTick + 20
  drawn = captureDrawText(function() pd.run(EVT_TOUCH_TAP, { x = 420, y = 18 }) end)
  assertContains(drawn, "CLEAR ALL LAPS?", "Run CLEAR button must open CLEAR ALL LAPS? confirmation modal")
  nowTick = nowTick + 20
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_EXIT, nil) end)
  assertNotContains(drawn, "CLEAR ALL LAPS?", "RTN must dismiss CLEAR ALL LAPS? modal")

  -- Default focus on Run is PAUSE/START; wheel cycles PAUSE -> CLEAR -> RUN_LIST (tile section),
  -- ENTER enters tiles, first RTN exits tiles (stays on Run), second RTN returns to menu.
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dp }
  pd.run(EVT_VIRTUAL_NEXT, nil) -- CLEAR
  pd.run(EVT_VIRTUAL_NEXT, nil) -- RUN_LIST tile section
  nowTick = nowTick + 20
  pd.run(EVT_VIRTUAL_ENTER, nil) -- enter tile section
  nowTick = nowTick + 20
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_EXIT, nil) end) -- exit tile section
  assertContains(drawn, "Run", "first RTN exits tile section while staying on Run")
  nowTick = nowTick + 20
  drawn = captureDrawText(function() pd.run(EVT_VIRTUAL_EXIT, nil) end) -- leave Run to menu
  assertContains(drawn, "OneEye", "second RTN returns to Practice Director menu showing pilot callsign")
  assertContains(drawn, "Pilots", "second RTN returns to Practice Director carousel centered on Run")
  assertContains(drawn, "Run", "second RTN returns to Practice Director carousel with Run focused")
  assertContains(drawn, "Laps", "second RTN returns to Practice Director carousel showing Laps")
end)

test("Practice Director Run hydrates pilots 5..8 immediately at 30ms burst cadence", function()
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  local function makeChunk(startIdx)
    local d = { 0xEA, 0xCE, 0x53, 0x13, 0x01, startIdx, 12, 0, 1, 0, 8, 0 }
    for j = 0, 3 do
      local idx = startIdx + j
      local nm = string.format("P%-5d", idx + 1)
      local base = 12 + j * 11
      for k = 1, 6 do d[base + k] = string.byte(nm, k) end
      d[base + 7] = 0x80 + 0x10 + (idx + 1)
      d[base + 8] = idx + 1
      d[base + 9] = 10
      d[base + 10] = 0x34; d[base + 11] = 0x05
    end
    for i = #d + 1, 56 do d[i] = 0 end
    return d
  end
  onTxPush = function(cmd, pkt)
    if cmd == 0x2D and pkt and pkt[6] == 0x01 and pkt[7] == 0x13 then
      local off = bit32.band(pkt[8] or 0, 0x1F)
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeChunk(off) }
    end
  end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeChunk(0) }
  nowTick = nowTick + 20
  pd.run(0, nil)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  nowTick = nowTick + 1
  pd.run(EVT_VIRTUAL_ENTER, nil) -- enter Run with 8 pilots (only 1..4 cached) -> immediately polls 4..7
  -- Within 4 ticks (40ms), pilots 5..8 must be fetched and rendered!
  nowTick = nowTick + 4
  local drawn = captureDrawText(function() pd.run(0, nil) end)
  assertContains(drawn, "P8", "pilot 8 must hydrate immediately within 40ms on Run tab")
end)

test("Practice Director Pilot Hub displays full untruncated callsign from Page 0x15 0xFD", function()
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  -- Seed Page 0x13 with 1 pilot whose 6-char truncated name is "BigRam" (slot 4, R4)
  local d13 = { 0xEA, 0xCE, 0x53, 0x13, 0x01, 0, 12, 0, 1, 0, 1, 0 }
  local trunc = "BigRam"
  for k = 1, 6 do d13[12 + k] = string.byte(trunc, k) end
  d13[19] = 0x80 + 0x14 -- active + R4
  d13[20] = 4           -- slot 4
  d13[21] = 16          -- 16 laps
  d13[22] = 0x3F; d13[23] = 0x06 -- 15.99s
  for i = 24, 56 do d13[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d13 }
  nowTick = nowTick + 20
  pd.run(0, nil)
  -- Navigate to Run tab (focusIdx=3: Menu -> Run)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  nowTick = nowTick + 1
  pd.run(EVT_VIRTUAL_ENTER, nil)
  -- Tap the single pilot tile (center x=240, y=140) to open Pilot Hub
  nowTick = nowTick + 5
  pd.run(EVT_TOUCH_TAP, { x = 240, y = 140 })
  -- Server replies with Page 0x15 0xFD carrying full 10-char name "BigRampage" in pkt[39..53] (d[42..56])
  local d15 = {}
  for i = 1, 56 do d15[i] = 0 end
  d15[1] = 0xEA; d15[2] = 0xCE; d15[3] = 0x53; d15[4] = 0x15
  d15[5] = 0x03 -- running + onTrack
  d15[6] = 4    -- slot 4
  d15[7] = 0x14 -- R4
  d15[18] = 16
  d15[25] = 0xFD -- pkt[22] magic
  d15[40] = 16   -- pkt[37..38] validCnt = 16
  local full = "BigRampage"
  for k = 1, #full do d15[41 + k] = string.byte(full, k) end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d15 }
  nowTick = nowTick + 5
  local drawn = captureDrawText(function() pd.run(0, nil) end)
  assertContains(drawn, "BigRampage", "Pilot Hub header must show full untruncated callsign")
end)

test("Practice Director main menu shows live clock for Run and exact >255 Laps count", function()
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  -- Respond to Page 0x14 offset 1 (0xFD) with exact 16-bit totalLaps = 2412 (0x096C)
  onTxPush = function(cmd, pkt)
    if cmd == 0x2D and pkt and pkt[6] == 0x01 and pkt[7] == 0x14 and bit32.band(pkt[8] or 0, 0x1F) == 1 then
      local fd = { 0xEA, 0xCE, 0x53, 0x14, 0xFD, 0, 0, 4, 0x6C, 0x09, 0 }
      for i = 12, 56 do fd[i] = 0 end
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = fd }
    end
  end
  -- Page 0x13 reports running at 02:26 (146s) and u8-clamped totalLaps = 255
  local d13 = { 0xEA, 0xCE, 0x53, 0x13, 0x01, 0, 146, 0, 1, 0, 4, 255 }
  for i = 13, 56 do d13[i] = 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d13 }
  nowTick = nowTick + 20
  pd.run(0, nil)
  -- Burst-hydrate fetches 0xFD within 40ms
  nowTick = nowTick + 4
  pd.run(0, nil)
  -- Slide carousel window one slot right (to Pilots/Run/Laps) so both Run and Laps hero tiles are visible
  pd.run(EVT_VIRTUAL_NEXT, nil)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  -- Subsequent Page 0x13 with clamped 255 must NOT overwrite 2412 back to 255
  -- (identical frames no longer force a redraw, so wait for the 1s idle heartbeat redraw)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = d13 }
  nowTick = nowTick + 100
  local drawn = captureDrawText(function() pd.run(0, nil) end)
  assertContains(drawn, "2412 LAPS", "Laps menu row must show exact 16-bit totalLaps > 255")
  assertTrue(string.find(table.concat(drawn, " "), "LIVE 02:2", 1, true) ~= nil, "Run menu tile must show LIVE prefix and live clock 02:2x")
  assertNotContains(drawn, "255 LAPS", "main menu must never show clamped 255 LAPS once 0xFD hydrated")
end)

test("ui_laps keeps focus locked on scratched row 1 when 0xFE split packet inserts BEST pill", function()
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 9, myName = "OneEye" })
  pushLivePilotsFrame()
  nowTick = nowTick + 20
  pd.run(0, nil)

  -- Navigate menu: Track (1) -> Pilots (2) -> Run (3) -> Laps (4) and press ENTER
  pd.run(EVT_VIRTUAL_NEXT, nil)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  pd.run(EVT_VIRTUAL_NEXT, nil)
  local sumPkt = { 0xEA, 0xCE, 0x53, 0x14, 0xFD, 0, 0, 2, 2, 0, 2 }
  for i = 12, 56 do sumPkt[i] = 0 end
  sumPkt[12] = 1
  local n1 = "FAERRY  "
  for i = 1, 8 do sumPkt[12 + i] = string.byte(n1, i) end
  sumPkt[21] = 2
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = sumPkt }
  nowTick = nowTick + 20
  pd.run(EVT_VIRTUAL_ENTER, nil)

  -- Select first pilot (FAERRY) via ENTER -> ACK 0x35/0x50 with ONLY 0x80 lap list first (before 0xFE split packet arrives!)
  local lastTxSeq = 0
  onTxPush = function(cmd, pkt)
    if cmd == 0x2D and pkt and pkt[3] == 0x53 and pkt[4] == 0x12 then
      if (pkt[5] or 0) > 0 then lastTxSeq = pkt[5] end
      if pkt[6] == 0x35 or pkt[6] == 0x50 then
        local h80 = { 0xEA, 0xCE, 0x53, 0x16, 0x82, lastTxSeq, 2, 0 }
        for i = 9, 56 do h80[i] = 0 end
        h80[9], h80[10], h80[11], h80[12], h80[13], h80[14] = 2, 0, 2, 0x00, 0x3D, 0x04
        h80[15], h80[16], h80[17], h80[18], h80[19], h80[20] = 1, 0, 1, 0x02, 0x74, 0x04
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = h80 }
      end
    end
  end
  nowTick = nowTick + 20
  pd.run(EVT_VIRTUAL_ENTER, nil)

  -- Press ENTER to scratch Row 1 while BEST pill is not yet present
  nowTick = nowTick + 20
  local drawnBefore = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(drawnBefore, "Hold ENTER to delete", "scratched row 1 shows Hold ENTER to delete before 0xFE arrives")

  -- Frame 2: 0xFE split packet arrives with ACK for the scratch cmd + pbLapIdx = 1 and pbCs = 1140, inserting BEST 11.40 pill!
  local hFE = { 0xEA, 0xCE, 0x53, 0x16, 0xFE, lastTxSeq, 0x01, 0 }
  for i = 9, 56 do hFE[i] = 0 end
  hFE[49], hFE[50], hFE[51] = 0x74, 0x04, 1
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = hFE }
  nowTick = nowTick + 25
  local drawn = captureDrawText(function() pd.run(0, nil) end)
  assertContains(drawn, "BEST 11.40", "0xFE frame must render BEST 11.40 pill")
  assertContains(drawn, "Hold ENTER to delete", "focusIdx must shift with BEST pill insertion so scratched row 1 stays focused")
end)
