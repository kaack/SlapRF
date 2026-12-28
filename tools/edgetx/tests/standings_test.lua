-- Regression tests for Laps-style Standings table, bracket/qualifier cutoff lines,
-- Race Director Standings (Color & Mono), and My Race ELIMINATED / BELOW CUTOFF status.

local function makeStatsFrame(cutline, isQualCut, total, startRank, rows)
  local d = {}
  for i = 1, 56 do d[i] = 0 end
  d[1], d[2], d[3], d[4] = 0xEA, 0xCE, 0x53, 0x19
  d[5] = #rows
  d[6] = bit32.band(cutline, 0x7F) + (isQualCut and 0x80 or 0)
  d[7] = 5 -- myRank
  d[8] = math.max(0, startRank - 1)
  d[9] = 1
  d[10] = total
  for i = 1, math.min(4, #rows) do
    local r = rows[i]
    local base = 11 + (i - 1) * 11
    d[base] = bit32.band(r.rank, 0x7F) + (r.isMe and 0x80 or 0)
    local nm = r.name or "PILOT"
    for c = 1, math.min(6, #nm) do d[base + c] = string.byte(nm, c) end
    local mCs = r.metricCs or 3800
    local pCs = r.pbCs or 1250
    d[base + 7], d[base + 8] = mCs % 256, math.floor(mCs / 256)
    d[base + 9], d[base + 10] = pCs % 256, math.floor(pCs / 256)
  end
  d[55] = 0x21
  d[56] = 0x43
  return { cmd = 0x2D, data = d }
end

test("Color Standings renders Laps-style columns and Eliminated / Below Cutoff zigzag divider in rp_color and rd_color", function()
  local sampleRows = {
    { rank = 3, name = "SwampD", pbCs = 1270, metricCs = 3850 },
    { rank = 4, name = "MeWo",   pbCs = 1290, metricCs = 3900 },
    { rank = 5, name = "OneEye", pbCs = 1340, metricCs = 4100, isMe = true },
    { rank = 6, name = "Din",    pbCs = 1380, metricCs = 4200 },
  }

  -- 1. Race Pilot Color (rp_color): Bracket cutline at 4 -> "Eliminated", plus My Race shows ELIMINATED
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 9, myName = "OneEye" })
  local mainPkt = {}
  for i = 1, 56 do mainPkt[i] = 0 end
  mainPkt[1], mainPkt[2], mainPkt[3], mainPkt[4] = 0xEA, 0xCE, 0x53, 0x17
  mainPkt[5] = 0x00  -- not seated, not open qual
  mainPkt[6] = 9
  mainPkt[25] = 5; mainPkt[26] = 10
  mainPkt[50] = 0x20 -- eliminated bit
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = mainPkt }
  nowTick = nowTick + 20
  rp.run(0, nil)

  -- Open My Race (row 1): must show ELIMINATED instead of "Waiting for the Race Director to seat you"
  nowTick = nowTick + 20
  local myRaceDrawn = captureDrawText(function() rp.run(EVT_VIRTUAL_ENTER, nil) end)
  assertContains(myRaceDrawn, "ELIMINATED", "eliminated pilot on rp_color My Race must see ELIMINATED")
  assertNotContains(myRaceDrawn, "Waiting for the Race Director to seat you", "must not show generic unseated message when eliminated")

  -- Return to menu -> open Standings (row 3: My Race, Schedule, Standings)
  nowTick = nowTick + 20
  rp.run(EVT_VIRTUAL_EXIT, nil)
  nowTick = nowTick + 20
  rp.run(EVT_VIRTUAL_NEXT, nil)
  rp.run(EVT_VIRTUAL_NEXT, nil)
  rp.run(EVT_VIRTUAL_ENTER, nil)
  rxQueue[#rxQueue + 1] = makeStatsFrame(4, false, 10, 3, sampleRows)
  nowTick = nowTick + 25
  local stdDrawn = captureDrawText(function() rp.run(0, nil) end)
  assertContains(stdDrawn, "PILOT", "Standings table header must include PILOT")
  assertContains(stdDrawn, "BEST", "Standings table header must include BEST")
  assertContains(stdDrawn, "3-CON", "Standings table header must include 3-CON")
  assertContains(stdDrawn, "Eliminated", "Bracket Standings must draw Eliminated cutline")
  assertNotContains(stdDrawn, "YOU", "Color Standings must not highlight self with YOU pill")

  -- Qualifier cutline (isQualCut=true) must draw "Below Cutoff" instead of "Eliminated"
  rxQueue[#rxQueue + 1] = makeStatsFrame(4, true, 10, 3, sampleRows)
  nowTick = nowTick + 25
  local qualDrawn = captureDrawText(function() rp.run(0, nil) end)
  assertContains(qualDrawn, "Below Cutoff", "Qualifier Standings must draw Below Cutoff cutline")
  assertNotContains(qualDrawn, "Eliminated", "Qualifier Standings must not say Eliminated")

  -- 2. Race Director Color (rd_color) has Standings page in menu (row 6: Track, Pilots, Run, Schedule, Review, Standings)
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "FAERRY" })
  local runPkt = {}
  for i = 1, 56 do runPkt[i] = 0 end
  runPkt[1], runPkt[2], runPkt[3], runPkt[4] = 0xEA, 0xCE, 0x53, 0x11
  runPkt[5], runPkt[6] = 0x01, 1
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
  nowTick = nowTick + 20
  rd.run(0, nil)
  for _ = 1, 5 do rd.run(EVT_VIRTUAL_NEXT, nil) end
  rd.run(EVT_VIRTUAL_ENTER, nil)
  rxQueue[#rxQueue + 1] = makeStatsFrame(4, false, 10, 3, sampleRows)
  nowTick = nowTick + 25
  local rdStdDrawn = captureDrawText(function() rd.run(0, nil) end)
  assertContains(rdStdDrawn, "Standings", "rd_color must have Standings page")
  assertContains(rdStdDrawn, "Eliminated", "rd_color Standings must render Eliminated cutline")
  assertNotContains(rdStdDrawn, "YOU", "rd_color Standings must not highlight self with YOU pill")
end)

test("Monochrome mr_run/mr_qst and mrd_cfg show ELIMINATED on My Race and ELIM/CUTOFF cutline on Standings", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local sampleRows = {
    { rank = 3, name = "SwampD", pbCs = 1270, metricCs = 3850 },
    { rank = 4, name = "MeWo",   pbCs = 1290, metricCs = 3900 },
    { rank = 5, name = "OneEye", pbCs = 1340, metricCs = 4100, isMe = true },
    { rank = 6, name = "Din",    pbCs = 1380, metricCs = 4200 },
  }

  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  rp.init({ page = "mr_run", mySlot = 9, myName = "OneEye" })
  for _ = 1, 4 do nowTick = nowTick + 5; rp.run(0) end
  local mainPkt = {}
  for i = 1, 56 do mainPkt[i] = 0 end
  mainPkt[1], mainPkt[2], mainPkt[3], mainPkt[4] = 0xEA, 0xCE, 0x53, 0x17
  mainPkt[5] = 0x00; mainPkt[6] = 9; mainPkt[25] = 5; mainPkt[26] = 10; mainPkt[50] = 0x20
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = mainPkt }
  nowTick = nowTick + 20
  rp.run(0)
  local myRaceMono = captureDrawText(function() rp.run(EVT_VIRTUAL_ENTER) end)
  assertContains(myRaceMono, "ELIMINATED", "mr_run My Race must show ELIMINATED instead of NOT SEATED YET")
  assertNotContains(myRaceMono, "NOT SEATED YET", "mr_run My Race must not show NOT SEATED YET when eliminated")

  -- Back to menu -> Standings (row 3 -> transitions to mr_qst)
  rp.run(EVT_VIRTUAL_EXIT)
  rp.run(EVT_VIRTUAL_NEXT)
  rp.run(EVT_VIRTUAL_NEXT)
  rp.run(EVT_VIRTUAL_ENTER)
  for _ = 1, 4 do nowTick = nowTick + 5; rp.run(0) end
  rxQueue[#rxQueue + 1] = makeStatsFrame(4, false, 10, 3, sampleRows)
  nowTick = nowTick + 20
  local invTextCount = 0
  local origDrawText = lcd.drawText
  lcd.drawText = function(x, y, txt, flags)
    if y >= 20 and bit32.btest(flags or 0, INVERS) then invTextCount = invTextCount + 1 end
    return origDrawText(x, y, txt, flags)
  end
  local monoElim = captureDrawText(function() rp.run(0) end)
  lcd.drawText = origDrawText
  assertContains(monoElim, "ELIM", "mr_qst Bracket Standings must draw ELIM cutline")
  assertEq(invTextCount, 0, "mr_qst Standings must not invert self row")

  rxQueue[#rxQueue + 1] = makeStatsFrame(4, true, 10, 3, sampleRows)
  nowTick = nowTick + 20
  local monoCut = captureDrawText(function() rp.run(0) end)
  assertContains(monoCut, "CUTOFF", "mr_qst Qualifier Standings must draw CUTOFF cutline")

  -- Race Director Mono (mrd_menu -> mrd_cfg tab 11) Standings
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF.lua"))()
  rd.init({ page = "mrd_menu", mySlot = 1, myName = "FAERRY", canDirect = true })
  for _ = 1, 4 do nowTick = nowTick + 5; rd.run(0) end
  local runPkt = {}
  for i = 1, 56 do runPkt[i] = 0 end
  runPkt[1], runPkt[2], runPkt[3], runPkt[4] = 0xEA, 0xCE, 0x53, 0x11
  runPkt[5], runPkt[6] = 0x01, 1
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = runPkt }
  nowTick = nowTick + 20
  rd.run(0)
  for _ = 1, 6 do rd.run(EVT_VIRTUAL_NEXT) end
  rd.run(EVT_VIRTUAL_ENTER)
  for _ = 1, 4 do nowTick = nowTick + 5; rd.run(0) end
  rxQueue[#rxQueue + 1] = makeStatsFrame(4, false, 10, 3, sampleRows)
  nowTick = nowTick + 20
  local rdMonoStd = captureDrawText(function() rd.run(0) end)
  assertContains(rdMonoStd, "STANDINGS", "mrd_cfg must have STANDINGS page")
  assertContains(rdMonoStd, "ELIM", "mrd_cfg Standings must draw ELIM cutline")
end)
