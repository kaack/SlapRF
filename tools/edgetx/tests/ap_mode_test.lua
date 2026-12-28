-- Regression tests for Backpack AP Mode gate in boot_color.lua + ui_net.lua

local function makeBpLinkPkt(wifiState, ipBytes, ssid)
  local d = { 0xEA, 0xCE, 0x53, 0x10, wifiState, 0, ipBytes[1], ipBytes[2], ipBytes[3], ipBytes[4], 0x44, 0, 0, 0 }
  for i = 1, 18 do
    d[14 + i] = (i <= #ssid) and string.byte(ssid, i) or 0
  end
  return { cmd = 0x2D, data = d }
end

test("boot_color shows Backpack AP Mode screen when bpWifiState == 2 and sends CMD_BP_STOP_AP", function()
  local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(prim, netUi)
  boot.init({})
  nowTick = nowTick + 120 -- past splash

  rxQueue[#rxQueue + 1] = makeBpLinkPkt(2, { 10, 0, 0, 1 }, "SlapRF Link B607")
  local drawn = captureDrawText(function() boot.run(0, nil) end)
  assertContains(drawn, "Backpack Hotspot", "header should indicate hotspot mode")
  assertContains(drawn, "BACKPACK WI-FI HOTSPOT IS ON", "card title should explain hotspot is active")
  assertContains(drawn, "SlapRF Link B607", "should show unique SoftAP SSID")
  assertContains(drawn, "slaprflink", "should show SoftAP password")
  assertContains(drawn, "http://10.0.0.1", "should show portal URL")
  assertContains(drawn, "TURN OFF HOTSPOT", "should offer action button to disable hotspot")
  assertContains(drawn, "QR CODE", "should offer QR CODE button alongside TURN OFF HOTSPOT")

  -- Press ENTER to trigger TURN OFF AP & CONTINUE
  txLog = {}
  nowTick = nowTick + 20
  boot.run(EVT_VIRTUAL_ENTER, nil)
  local sentStop = false
  for i = 1, #txLog do
    local p = txLog[i].data
    if p and p[6] == 0x0D then sentStop = true; break end
  end
  assertTrue(sentStop, "ENTER should send CMD_BP_STOP_AP (0x0D) to backpack")

  -- Once backpack replies with bpWifiState == 0/1, AP Mode screen clears
  rxQueue[#rxQueue + 1] = makeBpLinkPkt(1, { 192, 168, 1, 28 }, "VenueWiFi")
  nowTick = nowTick + 20
  local after = captureDrawText(function() boot.run(0, nil) end)
  assertNotContains(after, "BACKPACK WI-FI HOTSPOT IS ON", "AP screen should clear once AP is disabled")

  -- Regression: if focus was on another button (>1) on the Wi-Fi screen before AP mode turned on,
  -- ENTER on the AP Mode screen must still focus and trigger TURN OFF AP & CONTINUE.
  nowTick = nowTick + 10
  boot.run(EVT_VIRTUAL_NEXT, nil)
  boot.run(EVT_VIRTUAL_NEXT, nil)
  rxQueue[#rxQueue + 1] = makeBpLinkPkt(2, { 10, 0, 0, 1 }, "SlapRF Link B607")
  nowTick = nowTick + 20
  boot.run(0, nil)
  txLog = {}
  nowTick = nowTick + 20
  boot.run(EVT_VIRTUAL_ENTER, nil)
  local sentStop2 = false
  for i = 1, #txLog do
    local p = txLog[i].data
    if p and p[6] == 0x0D then sentStop2 = true; break end
  end
  assertTrue(sentStop2, "ENTER should still send CMD_BP_STOP_AP even when prior screen had focusIdx > 1")
end)
