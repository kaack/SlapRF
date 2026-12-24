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
