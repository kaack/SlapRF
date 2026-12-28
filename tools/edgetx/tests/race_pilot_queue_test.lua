-- Race Pilot Queue tab regression tests:
-- 1) Steady-state polling holds visible pair offsets for 3 polls (no triple nextQueueTarget thrash)
--    and tolerates 3.0s Wi-Fi gaps without popping "CONNECTION LOST".
-- 2) Tapping "+ JOIN" / "YOU" sends explicit join (0x40) / leave (0x80) intent bits on CMD_PILOT_JOIN_CELL (0x45).
-- 3) Spawning/joining a new Open Qualifier pack below row 5 auto-scrolls YOU into the 5-row viewport.

local function putFixedAscii(buf, base1, len, str)
  for i = 0, len - 1 do
    local ch = (str and i < #str) and string.byte(str, i + 1) or 0
    buf[base1 + i] = ch
  end
end

local function makeQueueFrame(opts)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1] = 0xEA
  d[2] = 0xCE
  d[3] = 0x53
  d[4] = 0x18 -- PAGE_RACE_BOARD (paged Queue mode)
  local fl = 0x80 + 0x01 + 0x02 -- paged + Open Qualifier + self-join
  if opts.queued then fl = fl + 0x10 end
  d[5] = fl
  d[6] = opts.total or 2
  d[7] = opts.curRel or 0
  d[8] = opts.myRel or 255
  d[9] = opts.ackSeq or 0
  d[10] = opts.rev or 1
  local first = opts.first or 0
  d[11] = first
  local rows = opts.rows or {}
  local nib = 0
  for r = 0, 1 do
    local row = rows[first + r]
    if row then
      local code = (row.st or 1) + (row.joinable and 0x08 or 0)
      nib = nib + code * (r == 0 and 1 or 16)
      local base = 13 + r * 22
      putFixedAscii(d, base, 6, row.lbl or string.format("OQ-H%d", first + r + 1))
      for s = 1, 4 do
        local cb = base + 6 + (s - 1) * 4
        local seat = row.seats and row.seats[s] or { ch = 0x11, open = true }
        local bc = seat.bc or (0x10 + (s * 2 - 1))
        if seat.mine then bc = bc + 0x80 end
        d[cb] = bc
        if seat.callsign and seat.callsign ~= "" then
          putFixedAscii(d, cb + 1, 3, string.sub(string.upper(seat.callsign), 1, 3))
        else
          d[cb + 1] = 0
          d[cb + 2] = seat.open and 1 or 2
        end
      end
    end
  end
  d[12] = nib
  return d
end

local function makeDetailFrame(rel, names, ackSeq)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1] = 0xEA
  d[2] = 0xCE
  d[3] = 0x53
  d[4] = 0x17
  d[5] = rel
  d[6] = 0xFC
  d[7] = ackSeq or 0
  d[8] = 4
  for s = 1, 4 do
    local base = 9 + (s - 1) * 12
    d[base] = 0x10 + s
    local nm = names and names[s] or nil
    if nm and nm ~= "" then
      putFixedAscii(d, base + 1, 11, nm)
    else
      d[base + 1] = 0
      d[base + 2] = 1
    end
  end
  return d
end

local function makeMainFrame(ackSeq)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1] = 0xEA
  d[2] = 0xCE
  d[3] = 0x53
  d[4] = 0x17
  d[5] = 0x04 -- isOpenQual
  d[6] = 9    -- slot 9
  d[7] = 0x11 -- R1
  d[9] = ackSeq or 0
  putFixedAscii(d, 11, 5, "OneEy")
  putFixedAscii(d, 17, 8, "OQ-H7")
  putFixedAscii(d, 39, 10, "OneEye")
  return d
end

test("Queue tab holds steady-state pair offset, survives 3s Wi-Fi gap, and sends explicit join/leave + auto-scrolls", function()
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, canDirect = true, mySlot = 9, myName = "OneEye" })

  local rows = {
    [0] = { st = 4, joinable = false, lbl = "OQ-H1", seats = { { callsign = "FAE" }, { callsign = "MEW" }, { open = false }, { open = false } } },
    [1] = { st = 4, joinable = false, lbl = "OQ-H2", seats = { { callsign = "RED" }, { callsign = "SWA" }, { open = false }, { open = false } } },
    [2] = { st = 4, joinable = false, lbl = "OQ-H3", seats = { { callsign = "DIN" }, { callsign = "BIG" }, { open = false }, { open = false } } },
    [3] = { st = 4, joinable = false, lbl = "OQ-H4", seats = { { callsign = "MOR" }, { callsign = "KYO" }, { open = false }, { open = false } } },
    [4] = { st = 1, joinable = true,  lbl = "OQ-H5", seats = { { open = true }, { open = true }, { open = true }, { open = true } } },
    [5] = { st = 1, joinable = true,  lbl = "OQ-H6", seats = { { open = true }, { open = true }, { open = true }, { open = true } } },
  }
  local totalRows = 6
  local myRel = 255
  local isQueued = false
  local rev = 1

  onTxPush = function(cmd, pkt)
    if cmd ~= 0x2D then return end
    local seq = pkt[5] or 0
    local op  = pkt[6] or 0
    local a0  = pkt[7] or 0
    local a1  = pkt[8] or 0
    if op == 0x01 then
      local pg = a0
      local off = bit32.band(a1, 0x9F)
      if pg == 0x18 then
        local pair = bit32.band(off, 0x1F)
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeQueueFrame({ total = totalRows, curRel = 4, myRel = myRel, rev = rev, first = pair * 2, rows = rows, queued = isQueued }) }
      elseif pg == 0x17 and bit32.btest(off, 0x80) then
        local rel = bit32.band(off, 0x1F)
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeDetailFrame(rel, { "FAERRY", "MeWo", "", "" }, 0) }
      else
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeMainFrame(0) }
      end
    elseif op == 0x45 then -- CMD_PILOT_JOIN_CELL
      local wantJoin  = bit32.btest(a1, 0x40)
      local wantLeave = bit32.btest(a1, 0x80)
      local seatNum   = bit32.band(a1, 0x0F)
      assertTrue(wantJoin or wantLeave, "CMD_PILOT_JOIN_CELL must carry explicit 0x40 join or 0x80 leave bit")
      if wantJoin then
        rows[4].seats[seatNum] = { mine = true, callsign = "ONE" }
        isQueued = true
        myRel = 4
      elseif wantLeave then
        rows[4].seats[seatNum] = { open = true }
        isQueued = false
        myRel = 255
      end
      rev = rev + 1
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeQueueFrame({ total = totalRows, curRel = 4, myRel = myRel, rev = rev, first = 4, rows = rows, queued = isQueued, ackSeq = seq }) }
    elseif op == 0x44 then -- CMD_PILOT_QUICK_JOIN spawns OQ-H7 at rel=6 (below initial 5-row viewport!)
      rows[6] = { st = 1, joinable = true, lbl = "OQ-H7", seats = { { mine = true, callsign = "ONE" }, { open = true }, { open = true }, { open = true } } }
      totalRows = 7
      myRel = 6
      isQueued = true
      rev = rev + 1
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeQueueFrame({ total = totalRows, curRel = 4, myRel = myRel, rev = rev, first = 6, rows = rows, queued = isQueued, ackSeq = seq }) }
    end
  end

  -- Boot into Race Pilot landing menu and tap Queue (row 2 on menu)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeMainFrame(0) }
  rp.run(0, nil)
  local hbs = rp.hitboxes()
  local qMenuBtn = nil
  for _, b in ipairs(hbs) do
    if b.target == "MENU_QUEUE" then qMenuBtn = b; break end
  end
  assertTrue(qMenuBtn ~= nil, "MENU_QUEUE button must be present on Open Qualifier landing menu")
  nowTick = nowTick + 25
  rp.run(EVT_TOUCH_TAP, { x = qMenuBtn.x + 20, y = qMenuBtn.y + 10 })

  -- Advance ticks to let urgent hydration finish all pairs + full callsigns
  for _ = 1, 14 do
    nowTick = nowTick + 16
    rp.run(0, nil)
  end

  -- Once hydrated, record the next 2 steady-state CMD_POLL logical offsets: they must hold steady (no per-poll thrash!)
  txLog = {}
  nowTick = nowTick + 45
  rp.run(0, nil)
  nowTick = nowTick + 45
  rp.run(0, nil)
  assertTrue(#txLog >= 2, "expected 2 steady-state polls")
  local off1 = bit32.band(txLog[1].data[8], 0x9F)
  local off2 = bit32.band(txLog[2].data[8], 0x9F)
  assertEq(txLog[1].data[7], 0x18, "steady-state poll 1 page")
  assertEq(txLog[2].data[7], 0x18, "steady-state poll 2 page")
  assertEq(off2, off1, "steady-state Queue poll must hold pair offset so backpack echoes cached CRSF frame")

  -- Simulate a 3.0-second (300-tick) Wi-Fi fade without server frames: must NOT pop CONNECTION LOST!
  local savedHook = onTxPush
  onTxPush = nil
  nowTick = nowTick + 300
  local drawnGap = captureDrawText(function() rp.run(0, nil) end)
  assertNotContains(drawnGap, "CONNECTION LOST", "3.0s Wi-Fi fade must not trigger false No heartbeat overlay")
  onTxPush = savedHook
  nowTick = nowTick + 45
  rp.run(0, nil)

  -- Tap "+ JOIN" on OQ-H5 seat 1 and verify explicit 0x40 join flag + YOU rendered
  hbs = rp.hitboxes()
  local joinCell = nil
  for _, b in ipairs(hbs) do
    if b.target == "Q_OQ-H5_1" then joinCell = b; break end
  end
  assertTrue(joinCell ~= nil, "expected Q_OQ-H5_1 joinable cell button")
  txLog = {}
  nowTick = nowTick + 25
  local drawnJoin = captureDrawText(function() rp.run(EVT_TOUCH_TAP, { x = joinCell.x + 10, y = joinCell.y + 10 }) end)
  assertEq(txLog[1].data[6], 0x45, "expected CMD_PILOT_JOIN_CELL")
  assertEq(txLog[1].data[8], 0x41, "expected seat 1 + explicit 0x40 JOIN bit")
  assertContains(drawnJoin, "YOU", "tapping + JOIN must render YOU")

  -- Tap "YOU" on OQ-H5 seat 1 to leave and verify explicit 0x80 leave flag
  hbs = rp.hitboxes()
  for _, b in ipairs(hbs) do
    if b.target == "Q_OQ-H5_1" then joinCell = b; break end
  end
  txLog = {}
  nowTick = nowTick + 25
  rp.run(EVT_TOUCH_TAP, { x = joinCell.x + 10, y = joinCell.y + 10 })
  assertEq(txLog[1].data[6], 0x45, "expected CMD_PILOT_JOIN_CELL on leave")
  assertEq(txLog[1].data[8], 0x81, "expected seat 1 + explicit 0x80 LEAVE bit")

  -- Scroll to top (rel 0..4), then tap QUICK JOIN which spawns OQ-H7 at rel=6: must auto-scroll OQ-H7 (HEAT 7) into view!
  hbs = rp.hitboxes()
  local quickBtn = nil
  for _, b in ipairs(hbs) do
    if b.target == "Q_QUICK_JOIN" then quickBtn = b; break end
  end
  assertTrue(quickBtn ~= nil, "expected Q_QUICK_JOIN button when unqueued")
  nowTick = nowTick + 25
  rp.run(EVT_TOUCH_TAP, { x = quickBtn.x + 40, y = quickBtn.y + 15 })
  local drawnAutoScroll = {}
  for _ = 1, 4 do
    nowTick = nowTick + 16
    local stepDrawn = captureDrawText(function() rp.run(0, nil) end)
    for _, s in ipairs(stepDrawn) do drawnAutoScroll[#drawnAutoScroll + 1] = s end
  end
  assertContains(drawnAutoScroll, "HEAT 7", "QUICK JOIN into newly spawned pack must auto-scroll HEAT 7 into view")
  nowTick = nowTick + 25
  local idleAfter = captureDrawText(function() rp.run(0, nil) end)
  assertEq(#idleAfter, 0, "Queue tab must not redraw on idle tick once hydrated")
end)

test("Schedule tab matches bright white font on staged/re-staged rows, flips button to RE-RUN, and renders bracket feeder labels", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "FAERRY" })

  local curHeatIdx = 2 -- Heat 2 (W1-H2) initially staged; Heat 1 (W1-H1) completed (stCode=5); Heat 3 (W2-H1) waiting on feeders
  local curPhase = 1
  local curLabel = "W1-H2"

  local function makeRunPkt(ackSeq)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x11
    d[5] = 0x21 -- raceMode + hasNextHeat
    d[6] = curPhase
    d[9] = ackSeq or 0
    d[10] = curHeatIdx
    putFixedAscii(d, 11, 6, curLabel)
    d[17] = 3 -- heatTotal = 3
    putFixedAscii(d, 18, 6, "FAERRY")
    d[24] = 0x11
    return d
  end

  local heatsData = {
    [0] = { stCode = 5, lbl = "W1-H1", seats = { { nm = "FAERRY" }, { nm = "MeWo" }, { nm = "Din" }, { nm = "Red5" } } },
    [1] = { stCode = 2, lbl = "W1-H2", seats = { { nm = "OneEye" }, { nm = "SwampD" }, { nm = "Kyosan" }, { nm = "BigMac" } } },
    [2] = { stCode = 6, lbl = "W2-H1", seats = {
      { nm = "W1-H1 #1", feeder = true },
      { nm = "W1-H2 #1", feeder = true },
      { nm = "L2-H3 #2", feeder = true },
      { nm = "" },
    } },
  }

  local function makeHeatFullPkt(hi, ackSeq)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x1D
    d[5] = 0x02 -- hasNextHeat
    d[6] = curHeatIdx
    d[7] = 3 -- total = 3
    d[8] = hi
    d[9] = ackSeq or 0
    local h = heatsData[hi] or heatsData[0]
    local rawSt = h.stCode
    for s = 1, 4 do
      local stObj = h.seats[s]
      if stObj and stObj.feeder then
        rawSt = bit32.bor(rawSt, bit32.lshift(1, 3 + s))
      end
      local base = 17 + (s - 1) * 10
      d[base] = 0x10 + (s * 2 - 1)
      putFixedAscii(d, base + 1, 9, (stObj and stObj.nm) or "")
    end
    d[10] = rawSt
    putFixedAscii(d, 11, 6, h.lbl)
    return d
  end

  onTxPush = function(cmd, pkt)
    if cmd ~= 0x2D then return end
    local seq = pkt[5] or 0
    local op = pkt[6] or 0
    if op == 0x01 then
      local pg = pkt[7] or 0x11
      local off = bit32.band(pkt[8] or 0, 0x3F)
      if pg == 0x1D then
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeHeatFullPkt(bit32.band(off, 0x1F), seq) }
      else
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRunPkt(seq) }
      end
    elseif op == 0x16 then -- CMD_RACE_NEXT_HEAT (stage / re-stage)
      curHeatIdx = pkt[7] or 1
      local h = heatsData[curHeatIdx - 1]
      curLabel = h and h.lbl or "W1-H1"
      curPhase = (h and h.stCode == 5) and 6 or 1
      rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeHeatFullPkt(curHeatIdx - 1, seq) }
    end
  end

  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeRunPkt(0) }
  nowTick = nowTick + 20
  rd.run(0, nil)

  -- Open Schedule card on Race Director landing menu (scroll carousel until Schedule tile is visible)
  local schedCard = nil
  for _ = 1, 6 do
    for _, b in ipairs(rd.hitboxes()) do
      if b.x and b.label == "Schedule" then schedCard = b; break end
    end
    if schedCard then break end
    nowTick = nowTick + 2
    rd.run(EVT_VIRTUAL_NEXT, nil)
  end
  assertTrue(schedCard ~= nil, "expected Schedule menu card")
  nowTick = nowTick + 20
  rd.run(EVT_TOUCH_TAP, { x = schedCard.x + 20, y = schedCard.y + 20 })
  -- Capture text + color flags on Schedule during hydration & render:
  local textFlags = {}
  local function captureWithFlags(fn)
    local orig = lcd.drawText
    lcd.drawText = function(x, y, s, fl)
      textFlags[tostring(s)] = fl or 0
      return orig(x, y, s, fl)
    end
    local drawn = captureDrawText(fn)
    lcd.drawText = orig
    return drawn
  end

  local schedDrawn = {}
  for _ = 1, 5 do
    nowTick = nowTick + 20
    local step = captureWithFlags(function() rd.run(0, nil) end)
    for _, s in ipairs(step) do schedDrawn[#schedDrawn + 1] = s end
  end
  assertContains(schedDrawn, "W1-H1 #1", "bracket waiting seat 1 shows feeder label W1-H1 #1")
  assertContains(schedDrawn, "L2-H3 #2", "bracket waiting seat 3 shows feeder label L2-H3 #2")
  assertContains(schedDrawn, "RUN STAGED (W1-H2)", "unrun staged heat shows RUN STAGED button")

  -- Verify staged row (W1-H2) uses identical bright white C_TEXT color on BOTH the heat label and pilot cells!
  local colMask = bit32.band(textFlags["OneEye"] or 0, bit32.bxor(0xFFFFFFFF, CENTER + SMLSIZE + BOLD + RIGHT))
  local heatColMask = bit32.band(textFlags["W1-H2"] or 0, bit32.bxor(0xFFFFFFFF, CENTER + SMLSIZE + BOLD + RIGHT))
  assertEq(heatColMask, colMask, "staged row HEAT label color must match pilot cell bright white C_TEXT")

  -- Now tap old completed heat row 1 (W1-H1, stCode=5) to RE-STAGE it!
  local row1Btn = nil
  for _, b in ipairs(rd.hitboxes()) do
    if b.target == "HEAT_ROW_1" then row1Btn = b; break end
  end
  assertTrue(row1Btn ~= nil, "expected HEAT_ROW_1 button")
  nowTick = nowTick + 25
  local restagedDrawn = captureWithFlags(function() rd.run(EVT_TOUCH_TAP, { x = row1Btn.x + 20, y = row1Btn.y + 10 }) end)
  assertContains(restagedDrawn, "RE-RUN STAGED (W1-H1)", "re-staging completed heat flips primary button to RE-RUN STAGED")
  local restagedHeatCol = bit32.band(textFlags["W1-H1"] or 0, bit32.bxor(0xFFFFFFFF, CENTER + SMLSIZE + BOLD + RIGHT))
  local restagedPilotCol = bit32.band(textFlags["FAERRY"] or 0, bit32.bxor(0xFFFFFFFF, CENTER + SMLSIZE + BOLD + RIGHT))
  assertEq(restagedHeatCol, colMask, "re-staged old heat label gets bright white staged color treatment")
  assertEq(restagedPilotCol, colMask, "re-staged old heat pilots get bright white staged color treatment")

  -- Tap RE-RUN STAGED (W1-H1) to jump to Run tab on confirmed heat (phase=6): Run tab must expose Re-run button!
  local runBtn = nil
  for _, b in ipairs(rd.hitboxes()) do
    if b.target == "RUN THIS HEAT" then runBtn = b; break end
  end
  assertTrue(runBtn ~= nil, "expected RUN THIS HEAT button")
  nowTick = nowTick + 25
  local runTabDrawn = captureDrawText(function() rd.run(EVT_TOUCH_TAP, { x = runBtn.x + 40, y = runBtn.y + 15 }) end)
  assertContains(runTabDrawn, "Re-run", "Run tab on re-staged confirmed heat must expose Re-run button")
end)

test("Race Pilot bracket Schedule hydrates feeder labels via 0xFC detail and matches bright white staged row font", function()
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, canDirect = false, mySlot = 1, myName = "FAERRY" })

  local function makeBracketMain(ackSeq)
    local d = makeMainFrame(ackSeq)
    d[5] = 0x01 -- seated, fixed bracket (NOT Open Qualifier)
    d[6] = 1
    putFixedAscii(d, 17, 8, "W1-H1")
    putFixedAscii(d, 39, 10, "FAERRY")
    return d
  end

  local function makeBracketBoard(ackSeq)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x18
    d[5] = 0x80 -- paged bracket schedule (not OpenQual)
    d[6] = 2    -- 2 heats
    d[7] = 0    -- curRel = 0 (W1-H1 re-staged even though st=5!)
    d[8] = 0    -- myRel = 0
    d[9] = ackSeq or 0
    d[10] = 3   -- rev = 3
    d[11] = 0   -- first = 0
    d[12] = 5 + 6 * 16 -- row0 st=5 (re-staged confirmed!), row1 st=6 (waiting on feeders)
    -- Row 0: W1-H1
    putFixedAscii(d, 13, 6, "W1-H1")
    d[19] = 0x91; putFixedAscii(d, 20, 3, "FAE") -- mine
    d[23] = 0x13; putFixedAscii(d, 24, 3, "MEW")
    d[27] = 0x15; d[28] = 0; d[29] = 2
    d[31] = 0x17; d[32] = 0; d[33] = 2
    -- Row 1: W2-H1 (kind=3 TBD feeders!)
    putFixedAscii(d, 35, 6, "W2-H1")
    for s = 1, 2 do
      local cb = 41 + (s - 1) * 4
      d[cb] = 0x10 + (s * 2 - 1)
      d[cb + 1] = 0
      d[cb + 2] = 3 -- TBD feeder
    end
    d[49] = 0x15; d[50] = 0; d[51] = 2
    d[53] = 0x17; d[54] = 0; d[55] = 2
    return d
  end

  local function makeBracketDetail(rel, ackSeq)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x17
    d[5] = rel
    d[6] = 0xFC
    d[7] = ackSeq or 0
    d[8] = 4
    if rel == 0 then
      d[9] = 0x91; putFixedAscii(d, 10, 11, "FAERRY")
      d[21] = 0x13; putFixedAscii(d, 22, 11, "MeWo")
      d[33] = 0x15; d[34] = 0; d[35] = 2
      d[45] = 0x17; d[46] = 0; d[47] = 2
    else
      d[9] = 0x11; d[10] = 0; d[11] = 3; putFixedAscii(d, 12, 9, "W1-H1 #1")
      d[21] = 0x13; d[22] = 0; d[23] = 3; putFixedAscii(d, 24, 9, "L2-H3 #2")
      d[33] = 0x15; d[34] = 0; d[35] = 2
      d[45] = 0x17; d[46] = 0; d[47] = 2
    end
    return d
  end

  onTxPush = function(cmd, pkt)
    if cmd ~= 0x2D then return end
    local seq = pkt[5] or 0
    local op = pkt[6] or 0
    if op == 0x01 then
      local pg = pkt[7] or 0x17
      local off = bit32.band(pkt[8] or 0, 0x9F)
      if pg == 0x18 then
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeBracketBoard(seq) }
      elseif pg == 0x17 and bit32.btest(off, 0x80) then
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeBracketDetail(bit32.band(off, 0x1F), seq) }
      else
        rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeBracketMain(seq) }
      end
    end
  end

  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = makeBracketMain(0) }
  nowTick = nowTick + 20
  rp.run(0, nil)

  -- Open Schedule card on Race Pilot menu
  local schedBtn = nil
  for _, b in ipairs(rp.hitboxes()) do
    if b.label == "Schedule" then schedBtn = b; break end
  end
  assertTrue(schedBtn ~= nil, "expected Race Pilot Schedule card")
  nowTick = nowTick + 20
  rp.run(EVT_TOUCH_TAP, { x = schedBtn.x + 20, y = schedBtn.y + 20 })

  local lastFlags = {}
  local lastDrawn = {}
  local origText = lcd.drawText
  lcd.drawText = function(x, y, s, fl)
    lastFlags[tostring(s)] = fl or 0
    lastDrawn[#lastDrawn + 1] = tostring(s)
    return origText(x, y, s, fl)
  end
  for _ = 1, 5 do
    nowTick = nowTick + 20
    rp.run(0, nil)
  end
  lcd.drawText = origText

  assertContains(lastDrawn, "W1-H1 #1", "Race Pilot Schedule hydrates feeder label W1-H1 #1")
  assertContains(lastDrawn, "L2-H3 #2", "Race Pilot Schedule hydrates feeder label L2-H3 #2")
  local hCol = bit32.band(lastFlags["W1-H1"] or 0, bit32.bxor(0xFFFFFFFF, CENTER + SMLSIZE + BOLD + RIGHT))
  local p1Col = bit32.band(lastFlags["FAERRY"] or 0, bit32.bxor(0xFFFFFFFF, CENTER + SMLSIZE + BOLD + RIGHT))
  local p2Col = bit32.band(lastFlags["MeWo"] or 0, bit32.bxor(0xFFFFFFFF, CENTER + SMLSIZE + BOLD + RIGHT))
  assertEq(hCol, p2Col, "re-staged row HEAT cell matches pilot bright white C_TEXT")
  assertEq(p1Col, p2Col, "re-staged row pilot mine cell matches pilot bright white C_TEXT")
end)

test("Race Pilot preserves structured Q1-H1 / Q2-H1 round labels while formatting OQ-H1 as HEAT 1", function()
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 2, myName = "MeWo" })

  -- Push Open Qualifier Queue frame containing both an OQ-H1 row and a Q2-H1 row
  local qFrame = makeQueueFrame({
    total = 2,
    curRel = 0,
    myRel = 255,
    first = 0,
    rows = {
      [0] = { lbl = "OQ-H1", st = 1, joinable = true },
      [1] = { lbl = "Q2-H1", st = 1, joinable = true },
    },
  })
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = qFrame }
  local dMain = {}
  for i = 1, 56 do dMain[i] = 0 end
  dMain[1], dMain[2], dMain[3], dMain[4] = 0xEA, 0xCE, 0x53, 0x17
  dMain[5] = 0x10 -- isOpenQual=true so Queue tile is visible
  dMain[17] = 2
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dMain }
  nowTick = nowTick + 20
  rp.run(0, nil)

  -- Open Queue tile
  local qBtn = nil
  for _, b in ipairs(rp.hitboxes()) do
    if b.target == "MENU_QUEUE" then qBtn = b; break end
  end
  assertTrue(qBtn ~= nil, "expected MENU_QUEUE tile")
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = qFrame }
  nowTick = nowTick + 20
  local drawn = captureDrawText(function() rp.run(EVT_TOUCH_TAP, { x = qBtn.x + 20, y = qBtn.y + 20 }) end)
  assertContains(drawn, "HEAT 1", "OQ-H1 must format as HEAT 1")
  assertContains(drawn, "Q2-H1", "Structured Q2-H1 must keep its Q2-H1 round prefix instead of collapsing to HEAT 1")
end)

test("Color Race Pilot Schedule CURRENT HEAT and JUMP TO MY HEAT move the row indicator onto the target heat", function()
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 2, myName = "MeWo" })

  local dMain = {}
  for i = 1, 56 do dMain[i] = 0 end
  dMain[1], dMain[2], dMain[3], dMain[4] = 0xEA, 0xCE, 0x53, 0x17
  dMain[5] = 0x01; dMain[17] = 2
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = dMain }
  nowTick = nowTick + 20
  rp.run(0, nil)

  local qFrame0 = makeQueueFrame({
    total = 4,
    curRel = 2,
    myRel = 3,
    first = 0,
    rows = {
      [0] = { lbl = "W1-H1", st = 5, joinable = false },
      [1] = { lbl = "W1-H2", st = 5, joinable = false },
    },
  })
  local qFrame2 = makeQueueFrame({
    total = 4,
    curRel = 2,
    myRel = 3,
    first = 2,
    rows = {
      [2] = { lbl = "W2-H1", st = 2, joinable = false },
      [3] = { lbl = "W2-H2", st = 1, joinable = false },
    },
  })
  qFrame0[5] = bit32.band(qFrame0[5], 0xFE) -- non-OQ Schedule mode
  qFrame2[5] = bit32.band(qFrame2[5], 0xFE)
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = qFrame0 }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = qFrame2 }

  -- Open Schedule tile
  local qBtn = nil
  for _, b in ipairs(rp.hitboxes()) do
    if b.target == "MENU_QUEUE" then qBtn = b; break end
  end
  assertTrue(qBtn ~= nil, "expected MENU_QUEUE (Schedule) tile")
  nowTick = nowTick + 20
  rp.run(EVT_TOUCH_TAP, { x = qBtn.x + 20, y = qBtn.y + 20 })
  nowTick = nowTick + 20
  rp.run(0, nil)

  local function tapAndMeasureIndicator(targetId)
    local btn = nil
    for _, b in ipairs(rp.hitboxes()) do
      if b.target == targetId then btn = b; break end
    end
    assertTrue(btn ~= nil, "expected button " .. targetId)
    local indY = nil
    local oFl = lcd.drawFilledRectangle
    lcd.drawFilledRectangle = function(x, y, w, h, col)
      if x == 8 and w == 3 and h == 18 then indY = y end
      return oFl(x, y, w, h, col)
    end
    nowTick = nowTick + 25
    rp.run(EVT_TOUCH_TAP, { x = btn.x + 20, y = btn.y + 15 })
    lcd.drawFilledRectangle = oFl
    return indY
  end

  -- With total=4 and visRows=5, q.scroll stays 0: row rel=2 (CURRENT) is at ry=61+2*27=115 (indY=118); row rel=3 (MY HEAT) is at ry=61+3*27=142 (indY=145)!
  local curIndY = tapAndMeasureIndicator("Q_JUMP_CUR")
  assertEq(curIndY, 118, "tapping CURRENT HEAT switches row indicator onto current heat row (rel=2, y=118)")
  local myIndY = tapAndMeasureIndicator("Q_JUMP_MINE")
  assertEq(myIndY, 145, "tapping JUMP TO MY HEAT switches row indicator onto pilot's heat row (rel=3, y=145)")
end)

test("Color Race Pilot My Race shows countdown before start horn and GO! only after horn sounds", function()
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 2, myName = "Morbid" })

  local function buildMainFrame(isCountdown, remSec)
    local d = {}
    for i = 1, 56 do d[i] = 0 end
    d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x17
    d[5] = 0x0D -- seated (0x01) + isOpenQual (0x04) + heatRunning/countdown (0x08)
    d[7] = 0x15 -- R5
    d[16] = 0   -- awayHeats = 0
    local lbl = "OQ-H1"
    for c = 1, 8 do d[16 + c] = (c <= #lbl) and string.byte(lbl, c) or 32 end
    d[17] = string.byte("O")
    d[37] = 3
    d[50] = isCountdown and 0x50 or 0x10 -- 0x40 = heatCountdown, 0x10 = isQualifier
    d[55] = remSec % 256
    d[56] = math.floor(remSec / 256)
    return d
  end

  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = buildMainFrame(true, 4) }
  nowTick = nowTick + 20
  rp.run(0, nil)

  -- Open My Race
  local myBtn = nil
  for _, b in ipairs(rp.hitboxes()) do
    if b.target == "MENU_MY_RACE" then myBtn = b; break end
  end
  assertTrue(myBtn ~= nil, "expected MENU_MY_RACE tile")
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = buildMainFrame(true, 4) }
  nowTick = nowTick + 20
  local countDrawn = captureDrawText(function() rp.run(EVT_TOUCH_TAP, { x = myBtn.x + 20, y = myBtn.y + 20 }) end)
  assertContains(countDrawn, "STARTING SOON  |  HEAT 1", "pre-horn countdown must show STARTING SOON")
  assertContains(countDrawn, "IN 4s", "pre-horn countdown must show remaining countdown seconds")
  assertNotContains(countDrawn, "GO!", "pre-horn countdown must NOT show GO! before the start horn")

  -- Horn sounds: heatCountdown (0x40) clears while heatRunning remains active with 0 laps completed
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = buildMainFrame(false, 120) }
  nowTick = nowTick + 25
  local goDrawn = captureDrawText(function() rp.run(0, nil) end)
  assertContains(goDrawn, "GO!", "My Race must switch to GO! once the start horn sounds")
  assertNotContains(goDrawn, "STARTING SOON  |  HEAT 1", "STARTING SOON must clear once heat is live")
end)
