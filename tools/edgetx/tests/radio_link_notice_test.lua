-- Runtime tests for Page 0x20 (PAGE_ADMIN_NOTICE) buzz, priority modal, and remote logout across EdgeTX Lua apps.

local function buildAdminNoticeCrsf(seq, kind, ack, title, message)
  local d = { 0xEA, 0xCE, 0x53, 0x20, seq, kind, 0, ack }
  local t = tostring(title or "")
  for i = 1, 12 do
    d[8 + i] = (i <= #t) and string.byte(t, i) or 0
  end
  local m = tostring(message or "")
  for i = 1, 36 do
    d[20 + i] = (i <= #m) and string.byte(m, i) or 0
  end
  return { cmd = 0x2D, data = d }
end

test("Page 0x20 buzz triggers haptic chime without opening modal", function()
  local haptics = 0
  local tones = 0
  local origHaptic, origTone = playHaptic, playTone
  playHaptic = function() haptics = haptics + 1 end
  playTone = function() tones = tones + 1 end

  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "OneEye" })
  rp.run(0, nil)

  rxQueue[#rxQueue + 1] = buildAdminNoticeCrsf(7, 1, 0, "RACE CONTROL", "")
  nowTick = nowTick + 25
  rp.run(0, nil)

  playHaptic, playTone = origHaptic, origTone
  assertTrue(haptics >= 1, "expected playHaptic on buzz notice")
  assertTrue(tones >= 1, "expected playTone on buzz notice")
end)

test("Page 0x20 priority modal sends 0x52 ack, renders message, and deduplicates seq", function()
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "OneEye" })
  rp.run(0, nil)

  txLog = {}
  rxQueue[#rxQueue + 1] = buildAdminNoticeCrsf(12, 2, 1, "MARSHAL", "Report to start line")
  nowTick = nowTick + 25
  local drawn = captureDrawText(function() rp.run(0, nil) end)

  local sawAck = false
  for _, entry in ipairs(txLog) do
    if entry.cmd == 0x2D and entry.data and entry.data[6] == 0x52 and entry.data[7] == 12 then
      sawAck = true
      break
    end
  end
  assertTrue(sawAck, "expected CMD_ACK_NOTICE (0x52) with seq=12")
  assertContains(drawn, "MARSHAL", "expected modal title MARSHAL")
  assertContains(drawn, "Report to start line", "expected modal body message")

  -- Dismiss modal with ENTER, then verify duplicate seq=12 does not reopen it.
  nowTick = nowTick + 25
  local afterDismiss = captureDrawText(function() rp.run(EVT_VIRTUAL_ENTER, nil) end)
  assertNotContains(afterDismiss, "Report to start line", "expected modal to dismiss on ENTER")

  rxQueue[#rxQueue + 1] = buildAdminNoticeCrsf(12, 2, 1, "MARSHAL", "Report to start line")
  nowTick = nowTick + 25
  local afterDup = captureDrawText(function() rp.run(0, nil) end)
  assertNotContains(afterDup, "Report to start line", "expected duplicate seq=12 to be ignored")
end)

test("Page 0x20 remote logout acknowledges notice and returns BACK_TO_PROFILE to boot shell", function()
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(prim, netUi)
  rp.init({
    unified = true,
    skipSplash = true,
    skipWizard = true,
    mySlot = 2,
    myName = "Red5",
  })
  rp.run(0, nil)

  txLog = {}
  rxQueue[#rxQueue + 1] = buildAdminNoticeCrsf(19, 3, 1, "RACE CONTROL", "Signed out")
  nowTick = nowTick + 25
  local res = rp.run(0, nil)

  local sawAck = false
  for _, entry in ipairs(txLog) do
    if entry.cmd == 0x2D and entry.data and entry.data[6] == 0x52 and entry.data[7] == 19 then
      sawAck = true
      break
    end
  end
  assertTrue(sawAck, "expected CMD_ACK_NOTICE (0x52) for remote logout")
  assertEq(res, "BACK_TO_PROFILE", "expected rp.run to return BACK_TO_PROFILE on remote logout")
end)

test("boot_color Wi-Fi picker and onboarding silently ACK Page 0x20 logout without vibrating or beeping", function()
  local haptics, tones = 0, 0
  local origHaptic, origTone = playHaptic, playTone
  playHaptic = function() haptics = haptics + 1 end
  playTone = function() tones = tones + 1 end

  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({ splashAlreadyShown = true })
  -- Simulate disconnected backpack Wi-Fi (state=0) so boot_color opens the Wi-Fi selection screen.
  local bpLink = {}
  for i = 1, 49 do bpLink[i] = 0 end
  bpLink[1], bpLink[2], bpLink[3], bpLink[4] = 0xEA, 0xCE, 0x53, 0x10
  bpLink[11] = 0x84
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = bpLink }
  nowTick = nowTick + 25
  local wifiDrawn = captureDrawText(function() boot.run(0, nil) end)
  assertContains(wifiDrawn, "SCAN", "expected Wi-Fi picker screen on disconnected boot")

  txLog = {}
  haptics, tones = 0, 0
  rxQueue[#rxQueue + 1] = buildAdminNoticeCrsf(31, 3, 0, "SIGNED OUT", "Signed in on another radio")
  rxQueue[#rxQueue + 1] = buildAdminNoticeCrsf(32, 1, 0, "BUZZ", "Hold during Wi-Fi setup")
  nowTick = nowTick + 25
  boot.run(0, nil)

  playHaptic, playTone = origHaptic, origTone
  assertEq(haptics, 0, "expected zero haptics on Wi-Fi selection screen")
  assertEq(tones, 0, "expected zero beeps on Wi-Fi selection screen")

  local ack31, ack32 = false, false
  for _, entry in ipairs(txLog) do
    if entry.cmd == 0x2D and entry.data and entry.data[6] == 0x52 then
      if entry.data[7] == 31 then ack31 = true end
      if entry.data[7] == 32 then ack32 = true end
    end
  end
  assertTrue(ack31 and ack32, "expected stateless 0x52 ACKs for notices received on Wi-Fi screen")
end)
