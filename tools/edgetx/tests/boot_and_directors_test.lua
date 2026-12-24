-- Regression smoke tests for boot_color, pd_color, rd_color, pd_mono, and rd_mono.

-- 1) boot_color.lua Re-Entry flow (checking -> wifi ok -> server ok -> ready)
do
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
end

-- 2) pd_color.lua: enter every menu row (Track, Signals, Pilots, Run, Laps, Profile)
do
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
end

-- 3) rd_color.lua: enter every menu row (Track, Signals, Pilots, Run, Schedule, Review, Profile)
do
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
end

-- 4) Mono Director apps
do
  LCD_W, LCD_H = 128, 64
  lcd.RGB = nil
  local pdm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_mono.lua"))()
  pdm.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  pdm.run(0, nil)
  local rdm = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_mono.lua"))()
  rdm.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  rdm.run(0, nil)
end
