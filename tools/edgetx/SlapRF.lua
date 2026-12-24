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
local activeFn = nil
local activeApp = nil
local activeTarget = "boot"
local nextOpts = nil
local lastMeta = {}
local loadErr = nil

local function drawStatus(msg)
  if IS_COLOR then
    local bg = lcd.RGB and lcd.RGB(11, 12, 15) or 0
    local fg = lcd.RGB and lcd.RGB(212, 255, 58) or 0
    lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, bg)
    lcd.drawText(math.floor(LCD_W / 2), math.floor(LCD_H / 2) - 10, msg, fg + CENTER + BOLD)
  else
    lcd.clear()
    lcd.drawText(4, 28, msg, SMLSIZE)
  end
end

local function switchTarget(target, opts)
  activeApp = nil
  activeFn = nil
  collectgarbage("collect")
  activeTarget = target
  nextOpts = opts
  stage = 3 -- prim & netUi are already loaded!
end

local function init()
  stage = 0
  prim = nil
  netUi = nil
  activeFn = nil
  activeApp = nil
  activeTarget = "boot"
  local saved = readSavedTarget()
  nextOpts = saved and { savedTarget = saved } or nil
  loadErr = nil
end

local function run(event, touch)
  if event == nil then return 2 end
  if loadErr then
    if event == EVT_VIRTUAL_EXIT then return 1 end
    drawStatus(loadErr)
    return 0
  end

  if activeApp then
    local r = activeApp.run(event, touch)
    if type(r) == "table" and r.launch then
      -- Boot wizard handed off to pp / rp / pd / rd
      writeSavedTarget(r.launch)
      local canDir = (r.canDirect ~= nil) and r.canDirect or (r.launch == "rd" or r.launch == "pd")
      lastMeta = { mySlot = r.mySlot, myName = r.myName, canDirect = canDir }
      switchTarget(r.launch, { skipSplash = true, skipWizard = true, unified = true, canDirect = lastMeta.canDirect, mySlot = r.mySlot, myName = r.myName })
      return 0
    elseif r == "SWITCH_TO_PILOT" then
      local nxt = (activeTarget == "rd") and "rp" or "pp"
      writeSavedTarget(nxt)
      switchTarget(nxt, { skipSplash = true, skipWizard = true, unified = true, canDirect = true, mySlot = lastMeta.mySlot, myName = lastMeta.myName })
      return 0
    elseif r == "SWITCH_TO_DIR" then
      local nxt = (activeTarget == "rp") and "rd" or "pd"
      writeSavedTarget(nxt)
      switchTarget(nxt, { skipSplash = true, skipWizard = true, unified = true, canDirect = true, mySlot = lastMeta.mySlot, myName = lastMeta.myName })
      return 0
    elseif r == "BACK_TO_EVENTS" then
      switchTarget("boot", { skipSplash = true, startStep = 3, mySlot = lastMeta.mySlot, myName = lastMeta.myName })
      return 0
    elseif r == "BACK_TO_PROFILE" then
      writeSavedTarget("")
      switchTarget("boot", { skipSplash = true, startStep = 2, mySlot = lastMeta.mySlot, myName = lastMeta.myName })
      return 0
    end
    return r
  end

  if stage == 0 then
    drawStatus("Loading SlapRF Link...")
    stage = 1
    return 0
  elseif stage == 1 then
    if IS_COLOR then
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua", "btx")
      if not fn then loadErr = "ERR prim: " .. tostring(err); return 0 end
      prim = fn()
    end
    stage = 2
    return 0
  elseif stage == 2 then
    if IS_COLOR then
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua", "btx")
      if not fn then loadErr = "ERR net: " .. tostring(err); return 0 end
      netUi = fn()
    end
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

return { init = init, run = run }
