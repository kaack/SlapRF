-- TNS|SlapRF Link|TNE
-- Unified SlapRF EdgeTX Tool (Color & Monochrome)
-- Shared Splash -> Wi-Fi -> Pilot Profile -> Auto-Role Event Picker, then hot-loads the
-- matching sub-app (Practice/Race x Pilot/Director) without replaying splash or bloating RAM.

local IS_COLOR = (lcd.RGB ~= nil and LCD_W >= 480 and LCD_H >= 272)
local SUFFIX   = IS_COLOR and "_color.lua" or "_mono.lua"
local LAST_STATE_PATH = "/LOGS/slaprf_last.txt"

local function readSavedTarget()
  if not IS_COLOR or not io or not io.open then return nil end
  local out = nil
  pcall(function()
    local f = io.open(LAST_STATE_PATH, "r")
    if not f then return end
    local raw = ""
    if type(f) == "userdata" and type(f.read) == "function" then
      raw = f:read(32) or ""
      if type(f.close) == "function" then f:close() end
    elseif io.read then
      raw = io.read(f, 32) or ""
      if io.close then io.close(f) end
    end
    local tok = string.match(raw, "^%s*([a-z]+)")
    if tok == "rd" or tok == "pd" or tok == "rp" or tok == "pp" then
      out = tok
    end
  end)
  return out
end

local function writeSavedTarget(val)
  if not IS_COLOR or not io or not io.open then return end
  pcall(function()
    local f = io.open(LAST_STATE_PATH, "w")
    if not f then return end
    local s = val or ""
    if type(f) == "userdata" and type(f.write) == "function" then
      f:write(s)
      if type(f.close) == "function" then f:close() end
    elseif io.write then
      io.write(f, s)
      if io.close then io.close(f) end
    end
  end)
end

local stage = 0
local prim = nil
local netUi = nil
local lapsUi = nil
local sigUi = nil
local colorApps = {}
local activeFn = nil
local activeApp = nil
local activeTarget = "boot"
local nextOpts = nil
local lastMeta = {}
local loadErr = nil

local COLOR_BOOT_TOTAL = 14

local function drawStatus(msg, stepNum)
  if IS_COLOR then
    local R = lcd.RGB
    local cBg     = R and R(11, 12, 15) or 0
    local cSurf   = R and R(21, 24, 31) or 0
    local cSurf3  = R and R(42, 49, 63) or 0
    local cBord   = R and R(45, 53, 66) or 0
    local cBordHi = R and R(88, 102, 124) or 0
    local cText   = R and R(243, 246, 250) or 0
    local cMuted  = R and R(116, 127, 145) or 0
    local cAcc    = R and R(212, 255, 58) or 0
    local cAccBg  = R and R(38, 48, 22) or 0
    local cAccBd  = R and R(120, 150, 34) or 0
    lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, cBg)
    if prim then
      prim.drawBox(76, 32, 328, 208, cSurf, cBordHi, 10, cBg, cBg)
      lcd.drawFilledRectangle(192, 33, 96, 2, cAcc)
      prim.drawSlapRfLogo(236, 72, cAcc, cAccBd, colorApps)
      lcd.drawText(240, 102, "SlapRF", cText + CENTER + (DBLSIZE or MIDSIZE))
      prim.drawBox(156, 146, 168, 24, cAccBg, cAccBd, 12, cSurf, cBg)
      lcd.drawText(240, 150, "SLAPRF LINK", cAcc + CENTER + SMLSIZE)
      prim.drawBox(128, 184, 224, 8, cSurf3, cBord, 3, cSurf, cBg)
      local pct = math.max(1, math.min(COLOR_BOOT_TOTAL, stepNum or 1)) / COLOR_BOOT_TOTAL
      local fillW = math.max(12, math.min(220, math.floor(220 * pct)))
      lcd.drawFilledRectangle(130, 186, fillW, 4, cAcc)
      lcd.drawText(240, 202, msg, cMuted + CENTER + SMLSIZE)
    else
      lcd.drawFilledRectangle(76, 32, 328, 208, cSurf)
      lcd.drawFilledRectangle(192, 33, 96, 2, cAcc)
      lcd.drawText(240, 102, "SlapRF", cText + CENTER + (DBLSIZE or MIDSIZE))
      lcd.drawFilledRectangle(128, 184, 224, 8, cSurf3)
      lcd.drawFilledRectangle(130, 186, 14, 4, cAcc)
      lcd.drawText(240, 202, msg, cMuted + CENTER + SMLSIZE)
    end
  else
    lcd.clear()
    lcd.drawText(4, 28, msg, SMLSIZE)
  end
end

local function switchTarget(target, opts)
  if IS_COLOR and colorApps[target] then
    activeTarget = target
    activeApp = colorApps[target]
    if activeApp.init then activeApp.init(opts) end
    activeApp.run(0, nil)
    return
  end
  activeApp = nil
  activeFn = nil
  if collectgarbage then pcall(collectgarbage, "collect") end
  activeTarget = target
  nextOpts = opts
  stage = 3 -- prim & netUi are already loaded on Color; Mono jumps straight to loadScript
end

local function init()
  stage = 0
  prim = nil
  netUi = nil
  lapsUi = nil
  sigUi = nil
  colorApps = {}
  activeFn = nil
  activeApp = nil
  activeTarget = "boot"
  local saved = readSavedTarget()
  nextOpts = saved and { savedTarget = saved } or nil
  loadErr = nil
end

local function loadColorChunk(relPath, label, stepNum)
  drawStatus(label, stepNum)
  local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/" .. relPath, "btx")
  if not fn then
    loadErr = "ERR " .. relPath .. ": " .. tostring(err)
    return nil
  end
  return fn
end

local function initColorApp(key, label, stepNum)
  drawStatus(label, stepNum)
  local fn = activeFn
  activeFn = nil
  local ok, mod = pcall(fn, prim, netUi, lapsUi, sigUi)
  if not ok or type(mod) ~= "table" then
    loadErr = "ERR init " .. key .. ": " .. tostring(mod)
    return false
  end
  colorApps[key] = mod
  return true
end

local function run(event, touch)
  if event == nil then return 2 end
  if loadErr then
    if event == EVT_VIRTUAL_EXIT then return 1 end
    drawStatus(loadErr, COLOR_BOOT_TOTAL)
    return 0
  end

  if activeApp then
    local r = activeApp.run(event, touch)
    if type(r) == "table" and r.launch then
      -- Boot wizard handed off to pp / rp / pd / rd
      writeSavedTarget(r.launch)
      local canDir = (r.canDirect ~= nil) and r.canDirect or (r.launch == "rd" or r.launch == "pd")
      lastMeta = { mySlot = r.mySlot, myName = r.myName, canDirect = canDir }
      switchTarget(r.launch, { skipSplash = true, skipWizard = true, unified = true, resetCaches = true, canDirect = lastMeta.canDirect, mySlot = r.mySlot, myName = r.myName })
      return 0
    elseif r == "SWITCH_TO_PILOT" then
      local nxt = (activeTarget == "rd") and "rp" or "pp"
      writeSavedTarget(nxt)
      switchTarget(nxt, { skipSplash = true, skipWizard = true, unified = true, fastPoll = true, canDirect = true, mySlot = lastMeta.mySlot, myName = lastMeta.myName })
      return 0
    elseif r == "SWITCH_TO_DIR" then
      local nxt = (activeTarget == "rp") and "rd" or "pd"
      writeSavedTarget(nxt)
      switchTarget(nxt, { skipSplash = true, skipWizard = true, unified = true, fastPoll = true, canDirect = true, mySlot = lastMeta.mySlot, myName = lastMeta.myName })
      return 0
    elseif r == "BACK_TO_EVENTS" then
      switchTarget("boot", { skipSplash = true, fastPoll = true, startStep = 3, mySlot = lastMeta.mySlot, myName = lastMeta.myName })
      return 0
    elseif r == "BACK_TO_PROFILE" then
      writeSavedTarget("")
      switchTarget("boot", { skipSplash = true, fastPoll = true, startStep = 2, mySlot = lastMeta.mySlot, myName = lastMeta.myName })
      return 0
    end
    return r
  end

  if event == EVT_VIRTUAL_EXIT then return 1 end

  if IS_COLOR then
    if stage == 0 then
      drawStatus("Loading SlapRF Link...", 1)
      stage = 1
      return 0
    elseif stage == 1 then
      local fn = loadColorChunk("ui_prim.lua", "Loading UI primitives...", 1)
      if not fn then return 0 end
      prim = fn()
      drawStatus("Loading UI primitives...", 1)
      stage = 2
      return 0
    elseif stage == 2 then
      local fn = loadColorChunk("ui_net.lua", "Loading Wi-Fi & keyboard...", 2)
      if not fn then return 0 end
      netUi = fn()
      stage = 3
      return 0
    elseif stage == 3 then
      local fn = loadColorChunk("ui_laps.lua", "Loading lap tables...", 3)
      if not fn then return 0 end
      lapsUi = fn()
      stage = 4
      return 0
    elseif stage == 4 then
      local fn = loadColorChunk("ui_sig.lua", "Loading RF oscilloscope...", 4)
      if not fn then return 0 end
      sigUi = fn()
      stage = 5
      return 0
    elseif stage == 5 then
      activeFn = loadColorChunk("boot_color.lua", "Loading event launcher...", 5)
      if activeFn then stage = 6 end
      return 0
    elseif stage == 6 then
      if initColorApp("boot", "Loading event launcher...", 6) then stage = 7 end
      return 0
    elseif stage == 7 then
      activeFn = loadColorChunk("rd_color.lua", "Loading Race Director...", 7)
      if activeFn then stage = 8 end
      return 0
    elseif stage == 8 then
      if initColorApp("rd", "Loading Race Director...", 8) then stage = 9 end
      return 0
    elseif stage == 9 then
      activeFn = loadColorChunk("pd_color.lua", "Loading Practice Director...", 9)
      if activeFn then stage = 10 end
      return 0
    elseif stage == 10 then
      if initColorApp("pd", "Loading Practice Director...", 10) then stage = 11 end
      return 0
    elseif stage == 11 then
      activeFn = loadColorChunk("rp_color.lua", "Loading Race Pilot...", 11)
      if activeFn then stage = 12 end
      return 0
    elseif stage == 12 then
      if initColorApp("rp", "Loading Race Pilot...", 12) then stage = 13 end
      return 0
    elseif stage == 13 then
      activeFn = loadColorChunk("pp_color.lua", "Loading Practice Pilot...", 13)
      if activeFn then stage = 14 end
      return 0
    elseif stage == 14 then
      if not initColorApp("pp", "Starting SlapRF Link...", 14) then return 0 end
      if collectgarbage then pcall(collectgarbage, "collect") end
      activeTarget = "boot"
      activeApp = colorApps.boot
      local bootOpts = nextOpts or {}
      bootOpts.splashAlreadyShown = true
      nextOpts = nil
      if activeApp.init then activeApp.init(bootOpts) end
      stage = 99
      activeApp.run(0, nil)
      return 0
    end
    return 0
  end

  -- Monochrome radios (128x64 / 212x64 without external SDRAM): load one module at a time
  if stage == 0 then
    drawStatus("Loading SlapRF Link...")
    stage = 3
    return 0
  elseif stage == 3 then
    drawStatus(activeTarget == "boot" and "Loading SlapRF Link..." or "Opening...")
    local path = "/SCRIPTS/TOOLS/SlapRF/" .. activeTarget .. SUFFIX
    local fn, err = loadScript(path, "btx")
    if not fn then loadErr = "ERR " .. activeTarget .. ": " .. tostring(err); return 0 end
    activeFn = fn
    stage = 4
    return 0
  elseif stage == 4 then
    local ok, mod = pcall(activeFn, prim, netUi)
    activeFn = nil
    if not ok or type(mod) ~= "table" then
      loadErr = "ERR init: " .. tostring(mod)
      return 0
    end
    activeApp = mod
    if activeApp.init then activeApp.init(nextOpts) end
    nextOpts = nil
    stage = 5
    return 0
  end
  return 0
end

return {
  init = init,
  run = run,
  hitboxes = function()
    return (activeApp and activeApp.hitboxes and activeApp.hitboxes()) or {}
  end,
}
