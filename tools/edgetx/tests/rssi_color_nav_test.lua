-- Regression tests for Color Race Director (rd_color.lua) and Practice Director (pd_color.lua)
-- RSSI Viewer / Editor navigation:
--   1) Enterable RSSI graph (RSSI_CHART) + inside-graph jog-wheel scrolling across crossings & multi-page windows
--   2) Sticky chevron focus on < / > (RSSI_PG_PREV, RSSI_PG_NEXT, ADD_LEFT, ADD_RIGHT) even when disabled at start/end

local function makeRssiFrame0x1B(opts)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x1B
  local seat1 = (opts.seat or 1) - 1
  local zoomParity = bit32.band(opts.zoom or 0, 1) * 4
  d[5] = seat1 + zoomParity + 0x08 + (opts.confirmed and 0x40 or 0)
  d[6] = opts.ack or 0
  d[7] = bit32.band(opts.enterLvl or 36, 0x3F)
    + (opts.canPrev and 0x80 or 0)
    + (opts.canNext and 0x40 or 0)
  local nExtra = opts.nExtra or 0
  d[8] = bit32.band(opts.laps or 3, 0x7F) + (nExtra >= 4 and 0x80 or 0)
  d[11] = bit32.band(opts.spanSec or 20, 0x3F) + bit32.lshift(bit32.band(nExtra, 3), 6)
  local firstOrd = opts.firstOrd or 0
  local firstLap = opts.firstLap or 1
  d[17] = bit32.band(firstOrd, 0x0F) + bit32.lshift(firstLap, 4)
  local mks = opts.markers or {}
  for i = 1, math.min(5, #mks) do
    local mk = mks[i]
    d[11 + i] = bit32.band(mk.bin or 10, 0x3F)
      + (mk.scratched and 0x40 or 0)
      + (mk.isHS and 0x80 or 0)
  end
  -- Non-flat synthetic waveform trace in d[18..56]
  for g = 0, 12 do
    local base = 18 + g * 3
    d[base] = 20
    d[base + 1] = 20
    d[base + 2] = 20
  end
  return { cmd = 0x2D, data = d }
end

local function makeRaceHeatFull0x1D(stCode)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x1D
  d[6] = 1 -- heatIdx
  d[7] = 1 -- heatTotal
  d[8] = 0 -- absIdx
  d[10] = stCode or 4 -- 4 = REVIEW, 5 = CONFIRMED
  local lbl = "Q1-H1 "
  for i = 1, 6 do d[10 + i] = string.byte(lbl, i) end
  d[17] = 0x11 -- R1
  local nm = "NightHawk"
  for i = 1, #nm do d[17 + i] = string.byte(nm, i) end
  return { cmd = 0x2D, data = d }
end

local function makeRaceRevSummary0x12(confirmed, ackSeq)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x12
  d[5] = 0x08 + (confirmed and 0x01 or 0)
  d[6] = 3
  d[7] = ackSeq or 0
  local nm = "NightH"
  for i = 1, 6 do d[8 + i] = string.byte(nm, i) end
  d[15] = 1 -- P1
  d[16] = 0x80 + 3 -- fin + 3 laps
  return { cmd = 0x2D, data = d }
end

local function makePracLapSummary0x14(ackSeq)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x14
  d[5] = 0xFD
  d[6] = ackSeq or 0
  d[7] = 0 -- start
  d[8] = 1 -- totPilots
  d[9] = 5 -- totLaps
  d[11] = 1 -- cnt
  d[12] = 1 -- slot 1
  local nm = "NightHwk"
  for i = 1, #nm do d[12 + i] = string.byte(nm, i) end
  d[21] = 5 -- laps
  return { cmd = 0x2D, data = d }
end

local function stepEventAndPop(app, ev, touch)
  nowTick = nowTick + 8
  local d1 = captureDrawText(function() app.run(ev, touch) end)
  nowTick = nowTick + 20
  local d2 = captureDrawText(function() app.run(0, nil) end)
  return (#d2 > 0) and d2 or d1
end

test("rd_color RSSI Editor: graph is enterable, jog-wheel scrolls crossings & pages inside graph, and chevrons keep focus when disabled", function()
  local prevMenuStyle = prim.getMenuStyle()
  prim.setMenuStyle("list")
  local ok, err = pcall(function()
    local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
    rd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })

    -- 3-page Race RSSI dataset (zoom 0, 1, 2 -> nExtra = 2):
    --   zoom 0: HS (ord 0), L1 (ord 1)
    --   zoom 1: 0 crossings (flat trace)
    --   zoom 2: L2 (ord 2)
    local curReqZoom = 0
    local lastSeq = 0
    local function pageForZoom(z)
      return makeRssiFrame0x1B({
        seat = 1, zoom = z, nExtra = 2, ack = lastSeq,
        canPrev = (z > 0), canNext = (z < 2),
        firstOrd = (z == 0 and 0) or 2,
        firstLap = (z == 0 and 1) or 2,
        markers = (z == 0 and { { bin = 10, isHS = true }, { bin = 32 } })
          or (z == 2 and { { bin = 24 } })
          or {},
      })
    end

    onTxPush = function(cmd, pkt)
      if cmd == 0x2D and pkt and pkt[4] == 0x12 then
        if (pkt[5] or 0) > 0 then lastSeq = pkt[5] end
        if pkt[6] == 0x01 and pkt[7] == 0x11 and bit32.btest(pkt[8] or 0, 0x80) then
          local sel = bit32.band(pkt[8] or 0, 0x1F)
          curReqZoom = bit32.band(bit32.rshift(sel, 2), 0x07)
          rxQueue[#rxQueue + 1] = pageForZoom(curReqZoom)
        end
      end
    end

    rxQueue[#rxQueue + 1] = makeRaceHeatFull0x1D(4)
    nowTick = nowTick + 25
    rd.run(0, nil)

    -- Navigate List Main Menu -> Review (row 5 in non-OpenQual menu: Track, Pilots, Run, Schedule, Review)
    for _ = 1, 4 do
      nowTick = nowTick + 8
      rd.run(EVT_VIRTUAL_NEXT, nil)
    end
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_ENTER, nil) -- enter Review tab (REVIEW_LIST container pre-focused)
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_ENTER, nil) -- enter REVIEW_LIST (REV_HEAT_1 pre-focused)
    rxQueue[#rxQueue + 1] = makeRaceRevSummary0x12(false, 1)
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_ENTER, nil) -- open Q1-H1 Heat Summary (REV_SEAT_1 pre-focused)
    rxQueue[#rxQueue + 1] = pageForZoom(0)
    nowTick = nowTick + 8
    local rssiDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER, nil) end)
    assertContains(rssiDrawn, "RSSI Editor", "opened Race RSSI Editor")
    assertContains(rssiDrawn, "THR -62dB  |  PG 1", "starts on PG 1")
    assertContains(rssiDrawn, "ADD CROSSING", "shows ADD CROSSING outside chart")

    -- 1) Initial focus is on RSSI_CHART: pressing ENTER enters the chart (hiding ADD CROSSING and showing crossing 1/2)
    nowTick = nowTick + 8
    local inChart1 = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER, nil) end)
    assertContains(inChart1, "HS (1/2)  |  ROLL: Prev / Next", "entering chart highlights first crossing HS (1/2)")
    assertNotContains(inChart1, "ADD CROSSING", "bottom ADD CROSSING button hidden while inside chart")

    -- Roll NEXT -> moves to L1 (2/2) on PG 1
    nowTick = nowTick + 8
    local inChart2 = captureDrawText(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
    assertContains(inChart2, "L1 (2/2)  |  ROLL: Prev / Next", "jog wheel NEXT advances to L1 (2/2)")

    -- Roll NEXT past last crossing on PG 1 -> scrolls to PG 2 (0-crossing flat window!)
    local inChartPg2 = stepEventAndPop(rd, EVT_VIRTUAL_NEXT, nil)
    assertEq(curReqZoom, 1, "jog wheel NEXT past last crossing scrolls to zoom 1 (PG 2)")
    assertContains(inChartPg2, "THR -62dB  |  PG 2", "header updates to PG 2")
    assertContains(inChartPg2, "ROLL: Scroll timeline", "0-crossing window stays inside chart with scroll hint")
    assertContains(inChartPg2, "ENTER: Add  |  RTN: Exit", "0-crossing window offers ENTER: Add")

    -- Roll NEXT on flat PG 2 -> scrolls seamlessly to PG 3 and highlights L2 (1/1)
    local inChartPg3 = stepEventAndPop(rd, EVT_VIRTUAL_NEXT, nil)
    assertEq(curReqZoom, 2, "jog wheel NEXT on flat PG 2 scrolls to zoom 2 (PG 3)")
    assertContains(inChartPg3, "THR -62dB  |  PG 3", "header updates to PG 3")
    assertContains(inChartPg3, "L2 (1/1)  |  ROLL: Prev / Next", "arriving on PG 3 highlights L2 (1/1)")

    -- Roll PREV twice -> PG 3 -> PG 2 -> PG 1 (lands on rightmost crossing L1 (2/2)!)
    stepEventAndPop(rd, EVT_VIRTUAL_PREV, nil)
    assertEq(curReqZoom, 1, "jog wheel PREV scrolls back to PG 2")
    local backPg1 = stepEventAndPop(rd, EVT_VIRTUAL_PREV, nil)
    assertEq(curReqZoom, 0, "jog wheel PREV scrolls back to PG 1")
    assertContains(backPg1, "L1 (2/2)  |  ROLL: Prev / Next", "scrolling left onto PG 1 highlights rightmost crossing L1 (2/2)")

    -- Press ENTER inside chart on L1 -> opens crossing editor; RTN returns into chart; second RTN exits chart!
    nowTick = nowTick + 8
    local editL1 = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER, nil) end)
    assertContains(editL1, "SCRATCH", "ENTER on crossing inside chart opens crossing edit bar")
    nowTick = nowTick + 8
    local retToChart = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT, nil) end)
    assertContains(retToChart, "L1 (2/2)  |  ROLL: Prev / Next", "RTN from crossing edit returns into active chart")
    nowTick = nowTick + 8
    local exitedChart = captureDrawText(function() rd.run(EVT_VIRTUAL_EXIT, nil) end)
    assertContains(exitedChart, "ADD CROSSING", "RTN from active chart exits back to page level with RSSI_CHART focused")

    -- 2) Sticky Chevron Focus Test:
    -- On PG 1, < (RSSI_PG_PREV) is disabled, so rolling NEXT from RSSI_CHART skips disabled < -> ADD CROSSING -> > (RSSI_PG_NEXT)
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_NEXT, nil) -- ADD CROSSING
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_NEXT, nil) -- > (RSSI_PG_NEXT)

    -- Click ENTER repeatedly on >: PG 1 -> PG 2 -> PG 3 (now at end, > becomes disabled!), then 3 MORE ENTER presses!
    for click = 1, 5 do
      local afterNextClick = stepEventAndPop(rd, EVT_VIRTUAL_ENTER, nil)
      assertContains(afterNextClick, "RSSI Editor", "extra ENTER click #" .. click .. " on disabled > must NOT exit RSSI Editor")
      assertNotContains(afterNextClick, "PLACE LAP HERE", "extra ENTER click #" .. click .. " on disabled > must NOT trigger ADD CROSSING")
    end
    assertEq(curReqZoom, 2, "reached final page PG 3 and stayed there")

    -- Now roll PREV twice from disabled > -> ADD CROSSING -> < (RSSI_PG_PREV), and click ENTER 5 times past PG 1!
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_PREV, nil) -- ADD CROSSING
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_PREV, nil) -- < (RSSI_PG_PREV)
    for click = 1, 5 do
      local afterPrevClick = stepEventAndPop(rd, EVT_VIRTUAL_ENTER, nil)
      assertContains(afterPrevClick, "RSSI Editor", "extra ENTER click #" .. click .. " on disabled < must NOT exit RSSI Editor")
      assertNotContains(afterPrevClick, "PLACE LAP HERE", "extra ENTER click #" .. click .. " on disabled < must NOT trigger ADD CROSSING")
    end
    assertEq(curReqZoom, 0, "reached first page PG 1 and stayed there without shifting focus to ADD CROSSING")

    -- 3) Manual ADD CROSSING mode sticky < / > (ADD_LEFT / ADD_RIGHT) at bin 1 and bin 52 boundaries:
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_NEXT, nil) -- move from disabled < to ADD CROSSING
    nowTick = nowTick + 8
    local addModeOpen = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER, nil) end)
    assertContains(addModeOpen, "PLACE LAP HERE", "entered manual ADD CROSSING mode")
    -- Initial focus in addLapMode is PLACE LAP HERE; roll PREV -> ADD_LEFT (<)
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_PREV, nil)
    for click = 1, 35 do
      nowTick = nowTick + 2
      local afterNudgeL = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER, nil) end)
      assertContains(afterNudgeL, "PLACE LAP HERE", "ADD_LEFT click #" .. click .. " at left boundary must stay in ADD CROSSING mode without placing/canceling")
    end
  end)
  prim.setMenuStyle(prevMenuStyle)
  if not ok then error(err, 2) end
end)

test("rd_color Confirmed RSSI Viewer: graph is enterable for read-only jog-wheel timeline scrolling and chevrons stay sticky", function()
  local prevMenuStyle = prim.getMenuStyle()
  prim.setMenuStyle("list")
  local ok, err = pcall(function()
    local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
    rd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })

    local curReqZoom = 0
    local lastSeq = 0
    local function confPageForZoom(z)
      return makeRssiFrame0x1B({
        seat = 1, zoom = z, nExtra = 1, confirmed = true, ack = lastSeq,
        canPrev = (z > 0), canNext = (z < 1),
        firstOrd = z, firstLap = z + 1,
        markers = { { bin = 20, isHS = (z == 0) } },
      })
    end

    onTxPush = function(cmd, pkt)
      if cmd == 0x2D and pkt and pkt[4] == 0x12 then
        if (pkt[5] or 0) > 0 then lastSeq = pkt[5] end
        if pkt[6] == 0x01 and pkt[7] == 0x11 and bit32.btest(pkt[8] or 0, 0x80) then
          local sel = bit32.band(pkt[8] or 0, 0x1F)
          curReqZoom = bit32.band(bit32.rshift(sel, 2), 0x07)
          rxQueue[#rxQueue + 1] = confPageForZoom(curReqZoom)
        end
      end
    end

    rxQueue[#rxQueue + 1] = makeRaceHeatFull0x1D(5) -- CONFIRMED
    nowTick = nowTick + 25
    rd.run(0, nil)

    for _ = 1, 4 do
      nowTick = nowTick + 8
      rd.run(EVT_VIRTUAL_NEXT, nil)
    end
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_ENTER, nil) -- Review tab
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_ENTER, nil) -- enter REVIEW_LIST
    rxQueue[#rxQueue + 1] = makeRaceRevSummary0x12(true, 1)
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_ENTER, nil) -- open Q1-H1 Confirmed Summary
    rxQueue[#rxQueue + 1] = confPageForZoom(0)
    nowTick = nowTick + 8
    local viewerDrawn = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER, nil) end)
    assertContains(viewerDrawn, "RSSI Viewer", "opened Confirmed RSSI Viewer")

    -- Enter chart and scroll PG 1 -> PG 2 with jog wheel
    nowTick = nowTick + 8
    local inChart = captureDrawText(function() rd.run(EVT_VIRTUAL_ENTER, nil) end)
    assertContains(inChart, "ROLL: Scroll timeline", "Confirmed chart enters with read-only scroll hint")
    assertContains(inChart, "RTN: Exit chart", "Confirmed chart shows RTN: Exit chart hint")
    local pg2 = stepEventAndPop(rd, EVT_VIRTUAL_NEXT, nil)
    assertEq(curReqZoom, 1, "jog wheel inside Confirmed chart scrolls to PG 2")
    assertContains(pg2, "THR -62dB  |  PG 2", "Confirmed PG 2 header updates")

    -- Exit chart -> roll NEXT to < (RSSI_PG_PREV, enabled on PG 2) and verify sticky clicks at boundary
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_EXIT, nil) -- exit chart (focus on RSSI_CHART)
    nowTick = nowTick + 8
    rd.run(EVT_VIRTUAL_NEXT, nil) -- focus < (RSSI_PG_PREV, enabled on PG 2)
    for click = 1, 4 do
      local afterClick = stepEventAndPop(rd, EVT_VIRTUAL_ENTER, nil)
      assertContains(afterClick, "RSSI Viewer", "Confirmed < click #" .. click .. " must stay in RSSI Viewer")
    end
    assertEq(curReqZoom, 0, "scrolled back to PG 1 and stayed there")
  end)
  prim.setMenuStyle(prevMenuStyle)
  if not ok then error(err, 2) end
end)

test("pd_color Practice Review RSSI Editor: enterable graph jog-wheel scrolling and sticky < / > chevrons at boundaries", function()
  local prevMenuStyle = prim.getMenuStyle()
  prim.setMenuStyle("list")
  local ok, err = pcall(function()
    local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
    pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })

    -- 3-page Practice RSSI dataset right-anchored at zoom 7 (zooms 5, 6, 7 -> nExtra = 2):
    local curPracZoom = 7
    local lastSeq = 0
    local function pracPageForZoom(z)
      return makeRssiFrame0x1B({
        seat = 1, zoom = z, nExtra = 2, ack = lastSeq,
        canPrev = (z > 5), canNext = (z < 7),
        firstOrd = (z == 5 and 0) or 1,
        firstLap = (z == 5 and 1) or 2,
        markers = (z == 7 and { { bin = 18 }, { bin = 40 } })
          or (z == 5 and { { bin = 22 } })
          or {},
      })
    end

    onTxPush = function(cmd, pkt)
      if cmd == 0x2D and pkt and pkt[4] == 0x12 then
        if (pkt[5] or 0) > 0 then lastSeq = pkt[5] end
        if pkt[6] == 0x01 then
          if pkt[7] == 0x14 then
            rxQueue[#rxQueue + 1] = makePracLapSummary0x14(lastSeq)
          elseif pkt[7] == 0x1B then
            local off = bit32.band(pkt[8] or 0, 0xBF)
            if off >= 0xB0 then
              curPracZoom = bit32.band(off - 0xB0, 0x07)
              rxQueue[#rxQueue + 1] = pracPageForZoom(curPracZoom)
            end
          end
        end
      end
    end

    rxQueue[#rxQueue + 1] = makePracLapSummary0x14(0)
    nowTick = nowTick + 25
    pd.run(0, nil)

    -- Navigate List Main Menu -> Review (row 5: Track, Pilots, Run, Laps, Review)
    for _ = 1, 4 do
      nowTick = nowTick + 8
      pd.run(EVT_VIRTUAL_NEXT, nil)
    end
    nowTick = nowTick + 8
    pd.run(EVT_VIRTUAL_ENTER, nil) -- enter Review pilot list (REV_PILOT_1 pre-focused)
    rxQueue[#rxQueue + 1] = pracPageForZoom(7)
    nowTick = nowTick + 8
    local rssiOpen = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER, nil) end)
    -- Echo ACK for CMD_PRAC_LAP_FILTER sent during open
    rxQueue[#rxQueue + 1] = pracPageForZoom(7)
    nowTick = nowTick + 8
    pd.run(0, nil)
    assertContains(rssiOpen, "RSSI Editor", "opened Practice RSSI Editor")
    assertContains(rssiOpen, "THR -62dB  |  LAST 20S", "starts on LAST 20S (zoom 7)")

    -- 1) Initial focus is on RSSI_CHART: press ENTER to enter chart, roll PREV across crossings & pages
    nowTick = nowTick + 8
    local inChart = captureDrawText(function() pd.run(EVT_VIRTUAL_ENTER, nil) end)
    assertContains(inChart, "L2 (1/2)  |  ROLL: Prev / Next", "entering Practice chart highlights first crossing on LAST 20S")
    assertNotContains(inChart, "ADD CROSSING", "ADD CROSSING hidden while inside Practice chart")

    -- Roll PREV past first crossing on zoom 7 -> scrolls left to zoom 6 (-16S, flat 0-crossing slice)
    local z6 = stepEventAndPop(pd, EVT_VIRTUAL_PREV, nil)
    assertEq(curPracZoom, 6, "jog wheel PREV scrolls to zoom 6 (-16S)")
    assertContains(z6, "THR -62dB  |  -16S", "header shows -16S")
    assertContains(z6, "ROLL: Scroll timeline", "0-crossing window stays inside chart")

    -- Roll PREV again -> scrolls to zoom 5 (-32S) and highlights L1 (1/1)
    local z5 = stepEventAndPop(pd, EVT_VIRTUAL_PREV, nil)
    assertEq(curPracZoom, 5, "jog wheel PREV scrolls to zoom 5 (-32S)")
    assertContains(z5, "THR -62dB  |  -32S", "header shows -32S")
    assertContains(z5, "L1 (1/1)  |  ROLL: Prev / Next", "highlights L1 (1/1) on -32S")

    -- Press RTN to exit chart -> lands on RSSI_CHART; roll NEXT -> ADD CROSSING -> > (RSSI_PG_NEXT)
    nowTick = nowTick + 8
    pd.run(EVT_VIRTUAL_EXIT, nil)
    nowTick = nowTick + 8
    pd.run(EVT_VIRTUAL_NEXT, nil) -- ADD CROSSING (since < is disabled at zoom 5!)
    nowTick = nowTick + 8
    pd.run(EVT_VIRTUAL_NEXT, nil) -- > (RSSI_PG_NEXT)

    -- 2) Click ENTER 5 times on > (zoom 5 -> 6 -> 7, where > becomes disabled, plus 3 extra clicks!)
    for click = 1, 5 do
      local drawn = stepEventAndPop(pd, EVT_VIRTUAL_ENTER, nil)
      assertContains(drawn, "RSSI Editor", "Practice extra ENTER #" .. click .. " on disabled > must NOT exit RSSI Editor")
      assertNotContains(drawn, "PLACE CROSSING", "Practice extra ENTER #" .. click .. " on disabled > must NOT trigger ADD CROSSING")
    end
    assertEq(curPracZoom, 7, "reached zoom 7 (LAST 20S) and stayed there")

    -- Roll PREV twice from disabled > -> ADD CROSSING -> < (RSSI_PG_PREV), and click ENTER 5 times past zoom 5!
    nowTick = nowTick + 8
    pd.run(EVT_VIRTUAL_PREV, nil) -- ADD CROSSING
    nowTick = nowTick + 8
    pd.run(EVT_VIRTUAL_PREV, nil) -- < (RSSI_PG_PREV)
    for click = 1, 5 do
      local drawn = stepEventAndPop(pd, EVT_VIRTUAL_ENTER, nil)
      assertContains(drawn, "RSSI Editor", "Practice extra ENTER #" .. click .. " on disabled < must NOT exit RSSI Editor")
      assertNotContains(drawn, "PLACE CROSSING", "Practice extra ENTER #" .. click .. " on disabled < must NOT trigger ADD CROSSING")
    end
    assertEq(curPracZoom, 5, "reached zoom 5 (-32S) and kept focus on < without jumping to ADD CROSSING")
  end)
  prim.setMenuStyle(prevMenuStyle)
  if not ok then error(err, 2) end
end)
