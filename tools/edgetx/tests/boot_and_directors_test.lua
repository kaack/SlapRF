-- Regression smoke tests for boot_color, pd_color, rd_color, pd_mono, and rd_mono.

test("boot_color re-entry flow (checking -> wifi ok -> server ok -> ready)", function()
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ savedTarget = "pd" })
  boot.run(0, nil)
  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 127, 0, 0, 1, 0x01, 0, 0, 127, 0, 0, 1, 0x9A, 0x1F }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  nowTick = nowTick + 30
  boot.run(0, nil)
  local ev = { 0xEA, 0xCE, 0x53, 0x1C, 0x80 + 0x01 + 0x04, 1, 0x11, 0, 1, 1 }
  local nm = "OneEye  "
  for i = 1, 8 do ev[10 + i] = string.byte(nm, i) end
  ev[19] = 1; ev[20] = 0x23; ev[21] = 5; ev[22] = 0; ev[23] = 4
  local evn = "Thursday Practice Night"
  for i = 1, 33 do ev[23 + i] = (i <= #evn) and string.byte(evn, i) or 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
  nowTick = nowTick + 30
  boot.run(0, nil)
  nowTick = nowTick + 30
  boot.run(0, nil)
end)

test("boot_color re-entry preserves canDirect=true when director resumes pp/rp", function()
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ savedTarget = "pp" })
  boot.run(0, nil)
  local bp = { 0xEA, 0xCE, 0x53, 0x10, 1, 0, 127, 0, 0, 1, 0x01, 0, 0, 127, 0, 0, 1, 0x9A, 0x1F }
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bp }
  nowTick = nowTick + 30
  boot.run(0, nil)
  -- fl = 0x80 | 0x01 (uidBound) | 0x02 (isDirector) | 0x04 (hasActivePrac)
  local ev = { 0xEA, 0xCE, 0x53, 0x1C, 0x80 + 0x01 + 0x02 + 0x04, 1, 0x11, 0, 1, 1 }
  local nm = "OneEye  "
  for i = 1, 8 do ev[10 + i] = string.byte(nm, i) end
  ev[19] = 1; ev[20] = 0x23; ev[21] = 5; ev[22] = 0; ev[23] = 4
  local evn = "Thursday Practice Night"
  for i = 1, 33 do ev[23 + i] = (i <= #evn) and string.byte(evn, i) or 0 end
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = ev }
  nowTick = nowTick + 30
  boot.run(0, nil)
  nowTick = nowTick + 30
  local res = boot.run(EVT_VIRTUAL_ENTER, nil)
  assertTrue(type(res) == "table", "expected launch handoff table on RESUME")
  assertEq(res.launch, "pp", "launch target")
  assertEq(res.canDirect, true, "director resuming pp must keep canDirect=true so DIR/PILOT switcher stays visible")
end)

test("pd_color enters every menu tab cleanly", function()
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(prim, netUi)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  pd.run(0, nil)
  for row = 1, 6 do
    if row > 1 then
      nowTick = nowTick + 5
      pd.run(EVT_VIRTUAL_NEXT, nil)
    end
    nowTick = nowTick + 5
    pd.run(EVT_VIRTUAL_ENTER, nil)
    pushLiveSigFrame(false)
    nowTick = nowTick + 20
    pd.run(0, nil)
    nowTick = nowTick + 20
    pd.run(0, nil)
    nowTick = nowTick + 5
    pd.run(EVT_VIRTUAL_EXIT, nil)
    nowTick = nowTick + 5
    pd.run(EVT_VIRTUAL_EXIT, nil)
  end
end)

test("rd_color enters every menu tab cleanly", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  rd.run(0, nil)
  for row = 1, 7 do
    if row > 1 then
      nowTick = nowTick + 5
      rd.run(EVT_VIRTUAL_NEXT, nil)
    end
    nowTick = nowTick + 5
    rd.run(EVT_VIRTUAL_ENTER, nil)
    pushLiveSigFrame(true)
    nowTick = nowTick + 20
    rd.run(0, nil)
    nowTick = nowTick + 20
    rd.run(0, nil)
    nowTick = nowTick + 5
    rd.run(EVT_VIRTUAL_EXIT, nil)
    nowTick = nowTick + 5
    rd.run(EVT_VIRTUAL_EXIT, nil)
  end
end)

test("pd_mono and rd_mono boot and render on 128x64 monochrome LCD", function()
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local pdm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_mono.lua"))()
  pdm.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  pdm.run(0, nil)
  local rdm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_mono.lua"))()
  rdm.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  rdm.run(0, nil)
end)

test("ui_prim.drawBox uses native drawRectangle instead of per-pixel perimeter loops", function()
  local ptCalls = 0
  local rectCalls = 0
  local origPt = lcd.drawPoint
  local origRect = lcd.drawRectangle
  lcd.drawPoint = function() ptCalls = ptCalls + 1 end
  lcd.drawRectangle = function() rectCalls = rectCalls + 1 end
  prim.drawBox(8, 40, 464, 60, 0x1000, 0x2000, 8, 0)
  lcd.drawPoint = origPt
  lcd.drawRectangle = origRect
  assertEq(rectCalls, 1, "drawBox must draw border via single native lcd.drawRectangle call")
  assertTrue(ptCalls <= 32, "drawBox must only use drawPoint for rounded corners (<=32 calls), got " .. tostring(ptCalls))
end)
