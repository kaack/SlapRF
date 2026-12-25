-- TNS|SlapRF Link|TNE
-- Unified SlapRF EdgeTX Tool (Color & Monochrome)
-- Shared Splash -> Wi-Fi -> Pilot Profile -> Auto-Role Event Picker, then hot-loads the
-- matching sub-app (Practice/Race x Pilot/Director) without replaying splash or bloating RAM.

local IS_COLOR = (lcd.RGB ~= nil and LCD_W >= 480 and LCD_H >= 272)
local SUFFIX   = IS_COLOR and "_color.lua" or "_mono.lua"
local LINK_VERSION = "LINK v1.0"
local LAST_STATE_PATH = "/LOGS/slaprf_last.txt"

local function readSavedTarget()
  if not io or not io.open then return nil end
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
  if not io or not io.open then return end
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
local bgTarget = nil
local bgFn = nil
local bgQuietUntil = 0

local COLOR_BOOT_TOTAL = 7

local function drawSplashCard(msg, stepNum, totSteps)
  if not IS_COLOR then
    lcd.clear()
    lcd.drawText(4, 28, msg, SMLSIZE)
    return
  end
  local R = lcd.RGB
  local cBg     = R and R(8, 8, 10) or 0
  local cSurf   = R and R(16, 16, 18) or 0
  local cSurf3  = R and R(40, 40, 43) or 0
  local cBord   = R and R(48, 48, 52) or 0
  local cBordHi = R and R(80, 80, 85) or 0
  local cText   = R and R(243, 246, 250) or 0
  local cMuted  = R and R(120, 122, 126) or 0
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
    prim.drawSlapRfLogo(240, 68, cAcc, cAccBd, colorApps)
    lcd.drawText(240, 102, "SlapRF", cText + CENTER + (DBLSIZE or MIDSIZE))
    prim.drawBox(186, 146, 108, 24, cAccBg, cAccBd, 12, cSurf, cBg)
    lcd.drawText(240, prim.vcenter(146, 24, prim.FH_SML), LINK_VERSION, cAcc + CENTER + SMLSIZE)
    prim.drawBox(128, 184, 224, 8, cSurf3, cBord, 3, cSurf, cBg)
    splashCardDrawn = true
  else
    lcd.drawFilledRectangle(88, 198, 304, 26, cSurf)
  end
  lcd.drawFilledRectangle(130, 186, fillW, 4, cAcc)
  lcd.drawText(240, 202, msg, cMuted + CENTER + SMLSIZE)
end

local TARGET_LABELS = {
  rd = "Loading Race Director...",
  rp = "Loading Race Pilot...",
  pd = "Loading Practice Director...",
  pp = "Loading Practice Pilot...",
  boot = "Loading Events...",
}

local function drawTransitionHint(msg, pct, partial)
  if not IS_COLOR then
    lcd.clear()
    lcd.drawText(4, 28, msg, SMLSIZE)
    return
  end
  local R = lcd.RGB
  local cBg    = R and R(8, 8, 10) or 0
  local cSurf  = R and R(16, 16, 18) or 0
  local cTrack = R and R(32, 32, 35) or 0
  local cText  = R and R(243, 246, 250) or 0
  local cAcc   = R and R(212, 255, 58) or 0
  local p = math.max(0.15, math.min(1.0, pct or 0.35))
  local barW = 176
  local fillW = math.max(12, math.floor(barW * p))
  if not partial then
    lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, cBg)
    if prim and prim.drawBox then
      prim.drawBox(118, 102, 244, 68, cSurf, cSurf, 8, cBg, cBg)
      lcd.drawFilledRectangle(196, 103, 88, 2, cAcc)
      lcd.drawText(240, prim.vcenter(112, 26, prim.FH_SML), msg, cText + CENTER + SMLSIZE)
      prim.drawBox(152, 146, barW, 6, cTrack, cTrack, 3, cSurf, cBg)
    else
      lcd.drawText(240, 124, msg, cText + CENTER + SMLSIZE)
      lcd.drawFilledRectangle(152, 146, barW, 6, cTrack)
    end
  end
  lcd.drawFilledRectangle(152, 147, fillW, 4, cAcc)
end

-- Switch target without chaining heavy init+draw calls into the current tick
-- (prevents EdgeTX 2.7 Lua 5.2.2 50ms LUA_HOOKCOUNT coroutine yield inside OP_CALL).
-- Evict the inactive event family (Race vs Practice) so EdgeTX's 50ms luaDoGc step stays ultra-fast.
local function switchTarget(target, opts)
  activeTarget = target
  if IS_COLOR then
    if target == "rd" or target == "rp" then
      colorApps.pd = nil
      colorApps.pp = nil
    elseif target == "pd" or target == "pp" then
      colorApps.rd = nil
      colorApps.rp = nil
    end
    if colorApps[target] then
      activeApp = colorApps[target]
      pendingInitOpts = opts or {}
      return
    end
  end
  activeApp = nil
  activeFn = nil
  splashCardDrawn = false
  if IS_COLOR and bgTarget == target and bgFn ~= nil then
    -- Background preloader already finished loadScript(); jump straight to stage 21!
    activeFn = bgFn
    bgFn = nil
    bgTarget = nil
    drawTransitionHint(TARGET_LABELS[target] or "Loading...", 0.75, false)
    nextOpts = opts
    stage = 21
    return
  end
  bgFn = nil
  bgTarget = nil
  -- Paint the transition card & Volt progress bar IMMEDIATELY so EdgeTX flushes it
  -- BEFORE collectgarbage() and SD-card loadScript() run on the next tick.
  drawTransitionHint(TARGET_LABELS[target] or "Loading...", 0.35, false)
  nextOpts = opts
  stage = 20
end

local function clearOnExit()
  -- Wipe EdgeTX StandaloneLuaWindow's persistent SDRAM canvas to neutral Matte Carbon
  -- before closing (and on tick 0 of reopen before any blocking SD card loadScript)
  -- so reopening the tool never flashes the previous session's last frame.
  if IS_COLOR and lcd then
    local R = lcd.RGB
    local cBg = R and R(8, 8, 10) or 0
    if lcd.clear then pcall(lcd.clear, cBg) end
    if lcd.drawFilledRectangle then
      lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, cBg)
    end
  end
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
  bgTarget = nil
  bgFn = nil
  bgQuietUntil = 0
  local saved = readSavedTarget()
  nextOpts = saved and { savedTarget = saved } or nil
  loadErr = nil
  clearOnExit()
end

local function run(event, touch)
  if event == nil then return 2 end
  if loadErr then
    if event == EVT_VIRTUAL_EXIT then clearOnExit(); return 1 end
    splashCardDrawn = false
    drawSplashCard(loadErr, COLOR_BOOT_TOTAL, COLOR_BOOT_TOTAL)
    return 0
  end

  if pendingInitOpts ~= nil and activeApp then
    local opts = pendingInitOpts
    pendingInitOpts = nil
    bgQuietUntil = 0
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
    if r == 1 then clearOnExit() end
    -- Silent background preloading only after 1.8s of true idle (event == 0) so active menu
    -- scrolling never collides with synchronous FAT32 SD-card loadScript() compilation.
    if IS_COLOR and r == 0 then
      local nowT = getTime and getTime() or 0
      if event ~= 0 then
        bgQuietUntil = nowT + 150
      elseif nowT >= (bgQuietUntil or 0) and pendingInitOpts == nil then
        if bgFn ~= nil and bgTarget ~= nil then
          local t, fn = bgTarget, bgFn
          bgTarget, bgFn = nil, nil
          local ok, mod = pcall(fn, prim, netUi)
          if ok and type(mod) == "table" then
            colorApps[t] = mod
          end
          bgQuietUntil = nowT + 15
        else
          local hints = nil
          if activeTarget == "boot" and activeApp.preloadHints then
            hints = activeApp.preloadHints()
          elseif lastMeta.canDirect then
            if activeTarget == "rd" then hints = { "rp" }
            elseif activeTarget == "rp" then hints = { "rd" }
            elseif activeTarget == "pd" then hints = { "pp" }
            elseif activeTarget == "pp" then hints = { "pd" }
            end
          end
          if hints then
            for i = 1, #hints do
              local t = hints[i]
              if t and not colorApps[t] then
                local isRaceT = (t == "rd" or t == "rp")
                if activeTarget == "boot" then
                  if isRaceT then colorApps.pd = nil; colorApps.pp = nil
                  else colorApps.rd = nil; colorApps.rp = nil end
                end
                local hasOther = (activeTarget ~= "boot") and (isRaceT and (colorApps.pd ~= nil or colorApps.pp ~= nil)
                  or ((not isRaceT) and (colorApps.rd ~= nil or colorApps.rp ~= nil)))
                if not hasOther then
                  bgTarget = t
                  -- Inline loadScript at end of tick (EdgeTX 2.7 Lua 5.2.2 safe)
                  local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/" .. t .. SUFFIX, "btx")
                  if fn then bgFn = fn else bgTarget = nil end
                  return 0
                end
              end
            end
          end
        end
      end
    end
    return r
  end

  if event == EVT_VIRTUAL_EXIT then clearOnExit(); return 1 end

  -- IMPORTANT (EdgeTX 2.7 / Lua 5.2.2): keep every loadScript() inline at the end of its stage
  -- with ZERO function calls after loadScript() returns, and execute activeFn() on the next tick.
  if IS_COLOR then
    if stage == 0 then
      -- Flush a clean Matte Carbon frame immediately (<1 ms, zero SD I/O) before loading
      -- ui_prim.lua so EdgeTX never holds the previous session's stale SDRAM framebuffer
      -- on screen during the initial loadScript() stall (especially after long-press RTN exit).
      clearOnExit()
      stage = 1
      return 0
    elseif stage == 1 then
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua", "btx")
      if not fn then loadErr = "ERR prim: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 2
      return 0
    elseif stage == 2 then
      prim = activeFn()
      activeFn = nil
      drawSplashCard("Initializing CRSF Radio Link...", 1, COLOR_BOOT_TOTAL)
      stage = 3
      return 0
    elseif stage == 3 then
      drawSplashCard("Loading Wi-Fi & keyboard...", 2, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua", "btx")
      if not fn then loadErr = "ERR net: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 4
      return 0
    elseif stage == 4 then
      netUi = activeFn()
      activeFn = nil
      drawSplashCard("Loading lap tables...", 3, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_laps.lua", "btx")
      if not fn then loadErr = "ERR laps: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 5
      return 0
    elseif stage == 5 then
      prim._lapsMod = activeFn()
      activeFn = nil
      drawSplashCard("Loading RF oscilloscope...", 4, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua", "btx")
      if not fn then loadErr = "ERR sig: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 6
      return 0
    elseif stage == 6 then
      prim._sigMod = activeFn()
      activeFn = nil
      drawSplashCard("Loading event launcher...", 5, COLOR_BOOT_TOTAL)
      local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua", "btx")
      if not fn then loadErr = "ERR boot: " .. tostring(err); return 0 end
      activeFn = fn
      stage = 7
      return 0
    elseif stage == 7 then
      local fn = activeFn
      activeFn = nil
      local ok, mod = pcall(fn, prim, netUi)
      if not ok or type(mod) ~= "table" then
        loadErr = "ERR init boot: " .. tostring(mod)
        return 0
      end
      colorApps.boot = mod
      stage = 8
      return 0
    elseif stage == 8 then
      drawSplashCard("Starting SlapRF Link...", 7, COLOR_BOOT_TOTAL)
      activeTarget = "boot"
      activeApp = colorApps.boot
      local bootOpts = nextOpts or {}
      bootOpts.splashAlreadyShown = true
      nextOpts = nil
      pendingInitOpts = bootOpts
      stage = 9
      return 0
    elseif stage == 20 then
      if collectgarbage then pcall(collectgarbage, "collect") end
      local path = "/SCRIPTS/TOOLS/SlapRF/" .. activeTarget .. SUFFIX
      local fn, err = loadScript(path, "btx")
      if not fn then loadErr = "ERR " .. activeTarget .. ": " .. tostring(err); return 0 end
      activeFn = fn
      stage = 21
      return 0
    elseif stage == 21 then
      drawTransitionHint(TARGET_LABELS[activeTarget] or "Loading...", 0.75, true)
      local fn = activeFn
      activeFn = nil
      local ok, mod = pcall(fn, prim, netUi)
      if not ok or type(mod) ~= "table" then
        loadErr = "ERR init " .. activeTarget .. ": " .. tostring(mod)
        return 0
      end
      drawTransitionHint(TARGET_LABELS[activeTarget] or "Loading...", 1.0, true)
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
