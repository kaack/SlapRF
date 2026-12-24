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
local colorApps = {}
local activeFn = nil
local activeApp = nil
local activeTarget = "boot"
local nextOpts = nil
local pendingInitOpts = nil
local lastMeta = {}
local loadErr = nil
local splashCardDrawn = false

local COLOR_BOOT_TOTAL = 15

local function hasPreloadHeadroom()
  if not IS_COLOR then return false end
  if type(getAvailableMemory) == "function" then
    local ok, freeB = pcall(getAvailableMemory)
    if ok and type(freeB) == "number" and freeB < 450000 then
      return false
    end
  end
  return true
end

local function drawSplashCard(msg, stepNum, totSteps)
  if not IS_COLOR then
    lcd.clear()
    lcd.drawText(4, 28, msg, SMLSIZE)
    return
  end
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
  if not prim then
    lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, cBg)
    return
  end
  local tot = totSteps or COLOR_BOOT_TOTAL
  local pct = math.max(1, math.min(tot, stepNum or 1)) / tot
  local fillW = math.max(10, math.min(220, math.floor(220 * pct)))
  if not splashCardDrawn then
    lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, cBg)
    prim.drawBox(76, 32, 328, 208, cSurf, cBordHi, 10, cBg, cBg)
    lcd.drawFilledRectangle(192, 33, 96, 2, cAcc)
    prim.drawSlapRfLogo(236, 72, cAcc, cAccBd, colorApps)
    lcd.drawText(240, 102, "SlapRF", cText + CENTER + (DBLSIZE or MIDSIZE))
    prim.drawBox(172, 146, 136, 24, cAccBg, cAccBd, 12, cSurf, cBg)
    lcd.drawText(240, prim.vcenter(146, 24, prim.FH_SML), "SLAPRF LINK", cAcc + CENTER + SMLSIZE)
    prim.drawBox(128, 184, 224, 8, cSurf3, cBord, 3, cSurf, cBg)
    splashCardDrawn = true
  else
    lcd.drawFilledRectangle(88, 198, 304, 26, cSurf)
  end
  lcd.drawFilledRectangle(130, 186, fillW, 4, cAcc)
  lcd.drawText(240, 202, msg, cMuted + CENTER + SMLSIZE)
end

-- Switch target without chaining heavy init+draw calls into the current tick
-- (prevents EdgeTX 2.7 Lua 5.2.2 50ms LUA_HOOKCOUNT coroutine yield inside OP_CALL).
local function switchTarget(target, opts)
  activeTarget = target
  if IS_COLOR and colorApps[target] then
    activeApp = colorApps[target]
    pendingInitOpts = opts or {}
    return
  end
  activeApp = nil
  activeFn = nil
  splashCardDrawn = false
  if not IS_COLOR and collectgarbage then
    pcall(collectgarbage, "collect")
  end
  nextOpts = opts
  stage = 20
end

local function init()
  stage = 0
  prim = nil
  netUi = nil
  colorApps = {}
  activeFn = nil
  activeApp = nil
  activeTarget = "boot"
  pendingInitOpts = nil
  splashCardDrawn = false
  local saved = readSavedTarget()
  nextOpts = saved and { savedTarget = saved } or nil
  loadErr = nil
end

local function run(event, touch)
  if event == nil then return 2 end
  if loadErr then
    if event == EVT_VIRTUAL_EXIT then return 1 end
    splashCardDrawn = false
    drawSplashCard(loadErr, COLOR_BOOT_TOTAL, COLOR_BOOT_TOTAL)
    return 0
  end

  if pendingInitOpts ~= nil and activeApp then
    local opts = pendingInitOpts
    pendingInitOpts = nil
    if activeApp.init then activeApp.init(opts) end
    return 0
  end

  if activeApp then
    local r = activeApp.run(event, touch)
    if type(r) == "table" and r.launch then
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

  -- IMPORTANT (EdgeTX 2.7 / Lua 5.2.2): keep every loadScript() inline at the end of its stage
  -- with ZERO function calls after loadScript() returns, and execute activeFn() on the next tick.
  if IS_COLOR then
    if stage == 0 then
      drawSplashCard("", 1, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua", "btx")
      if not fn then loadErr = "ERR prim: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 1
      return 0
    elseif stage == 1 then
      prim = activeFn()
      activeFn = nil
      drawSplashCard("Initializing CRSF Radio Link...", 1, COLOR_BOOT_TOTAL)
      stage = 2
      return 0
    elseif stage == 2 then
      drawSplashCard("Loading Wi-Fi & keyboard...", 2, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua", "btx")
      if not fn then loadErr = "ERR net: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 3
      return 0
    elseif stage == 3 then
      netUi = activeFn()
      activeFn = nil
      drawSplashCard("Loading lap tables...", 3, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_laps.lua", "btx")
      if not fn then loadErr = "ERR laps: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 4
      return 0
    elseif stage == 4 then
      prim._lapsMod = activeFn()
      activeFn = nil
      drawSplashCard("Loading RF oscilloscope...", 4, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua", "btx")
      if not fn then loadErr = "ERR sig: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 5
      return 0
    elseif stage == 5 then
      prim._sigMod = activeFn()
      activeFn = nil
      drawSplashCard("Loading event launcher...", 5, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua", "btx")
      if not fn then loadErr = "ERR boot: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 6
      return 0
    elseif stage == 6 then
      local fn = activeFn
      activeFn = nil
      local ok, mod = pcall(fn, prim, netUi)
      if not ok or type(mod) ~= "table" then
        loadErr = "ERR init boot: " .. tostring(mod)
        return 0
      end
      colorApps.boot = mod
      stage = 7
      return 0
    elseif stage == 7 then
      if not hasPreloadHeadroom() then stage = 15; return 0 end
      drawSplashCard("Loading Race Director...", 7, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua", "btx")
      if not fn then loadErr = "ERR rd: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 8
      return 0
    elseif stage == 8 then
      local fn = activeFn
      activeFn = nil
      local ok, mod = pcall(fn, prim, netUi)
      if not ok or type(mod) ~= "table" then
        loadErr = "ERR init rd: " .. tostring(mod)
        return 0
      end
      colorApps.rd = mod
      stage = 9
      return 0
    elseif stage == 9 then
      if not hasPreloadHeadroom() then stage = 15; return 0 end
      drawSplashCard("Loading Practice Director...", 9, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua", "btx")
      if not fn then loadErr = "ERR pd: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 10
      return 0
    elseif stage == 10 then
      local fn = activeFn
      activeFn = nil
      local ok, mod = pcall(fn, prim, netUi)
      if not ok or type(mod) ~= "table" then
        loadErr = "ERR init pd: " .. tostring(mod)
        return 0
      end
      colorApps.pd = mod
      stage = 11
      return 0
    elseif stage == 11 then
      if not hasPreloadHeadroom() then stage = 15; return 0 end
      drawSplashCard("Loading Race Pilot...", 11, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua", "btx")
      if not fn then loadErr = "ERR rp: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 12
      return 0
    elseif stage == 12 then
      local fn = activeFn
      activeFn = nil
      local ok, mod = pcall(fn, prim, netUi)
      if not ok or type(mod) ~= "table" then
        loadErr = "ERR init rp: " .. tostring(mod)
        return 0
      end
      colorApps.rp = mod
      stage = 13
      return 0
    elseif stage == 13 then
      if not hasPreloadHeadroom() then stage = 15; return 0 end
      drawSplashCard("Loading Practice Pilot...", 13, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua", "btx")
      if not fn then loadErr = "ERR pp: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 14
      return 0
    elseif stage == 14 then
      local fn = activeFn
      activeFn = nil
      local ok, mod = pcall(fn, prim, netUi)
      if not ok or type(mod) ~= "table" then
        loadErr = "ERR init pp: " .. tostring(mod)
        return 0
      end
      colorApps.pp = mod
      stage = 15
      return 0
    elseif stage == 15 then
      drawSplashCard("Starting SlapRF Link...", 15, COLOR_BOOT_TOTAL)
      activeTarget = "boot"
      activeApp = colorApps.boot
      local bootOpts = nextOpts or {}
      bootOpts.splashAlreadyShown = true
      nextOpts = nil
      pendingInitOpts = bootOpts
      stage = 16
      return 0
    elseif stage == 20 then
      drawSplashCard("Opening view...", 2, 3)
      local path = "/SCRIPTS/TOOLS/SlapRF/" .. activeTarget .. SUFFIX
      local fn, err = loadScript(path, "btx")
      if not fn then loadErr = "ERR " .. activeTarget .. ": " .. tostring(err); return 0 end
      activeFn = fn
      stage = 21
      return 0
    elseif stage == 21 then
      local fn = activeFn
      activeFn = nil
      local ok, mod = pcall(fn, prim, netUi)
      if not ok or type(mod) ~= "table" then
        loadErr = "ERR init " .. activeTarget .. ": " .. tostring(mod)
        return 0
      end
      colorApps[activeTarget] = mod
      activeApp = mod
      pendingInitOpts = nextOpts or {}
      nextOpts = nil
      stage = 22
      return 0
    end
    return 0
  end

  -- Monochrome radios (128x64 / 212x64 without external SDRAM): load one module at a time
  if stage == 0 then
    drawSplashCard("Loading SlapRF Link...", 1, 2)
    stage = 20
    return 0
  elseif stage == 20 then
    drawSplashCard(activeTarget == "boot" and "Loading SlapRF Link..." or "Opening...", 1, 2)
    local path = "/SCRIPTS/TOOLS/SlapRF/" .. activeTarget .. SUFFIX
    local fn, err = loadScript(path, "btx")
    if not fn then loadErr = "ERR " .. activeTarget .. ": " .. tostring(err); return 0 end
    activeFn = fn
    stage = 21
    return 0
  elseif stage == 21 then
    local fn = activeFn
    activeFn = nil
    local ok, mod = pcall(fn, prim, netUi)
    if not ok or type(mod) ~= "table" then
      loadErr = "ERR init: " .. tostring(mod)
      return 0
    end
    activeApp = mod
    pendingInitOpts = nextOpts or {}
    nextOpts = nil
    stage = 22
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
