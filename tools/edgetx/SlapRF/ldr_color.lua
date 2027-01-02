-- SlapRF Color LCD Boot & Preload Controller (480x272, 8MB SDRAM)
local LINK_VERSION = "LINK v0.1.2"
local LAST_STATE_PATH = "/LOGS/slaprf_last.txt"
local SPLASH_MIN_TICKS = 160
local longEntTick = -999

local PRECOMP_APPS = {
  { "pp_color", "Compiling Practice Pilot..." },
  { "rp_color", "Compiling Race Pilot..." },
  { "pd_color", "Compiling Practice Director..." },
  { "rd_color", "Compiling Race Director..." },
  { "qr", "Compiling QR encoder..." },
}

local SPLASH_WARM_MSGS = {
  "Initializing CRSF Radio Link...",
  "Loading Wi-Fi & keyboard...",
  "Loading lap tables...",
  "Loading RF oscilloscope...",
  "Loading event launcher...",
  "Starting SlapRF Link...",
}

local TARGET_LABELS = {
  rd = "Loading Race Director...",
  rp = "Loading Race Pilot...",
  pd = "Loading Practice Director...",
  pp = "Loading Practice Pilot...",
  boot = "Loading Events...",
}

local function readSavedTarget()
  if not io or not io.open then return nil end
  local out = nil
  pcall(function()
    local f = io.open(LAST_STATE_PATH, "r")
    if not f then return end
    local raw = io.read and (io.read(f, 32) or "") or ""
    if io.close then io.close(f) end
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
    if io.write then io.write(f, s) end
    if io.close then io.close(f) end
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
local splashStartTick = 0
local splashSkipHold = false
local lastSplashMsg = nil
local lastSplashFillW = 0
local precompQueue = nil
local precompIdx = 1
local precompTotal = 6
local bgTarget = nil
local bgFn = nil
local bgQuietUntil = 0

local function warmSplashProgress(now)
  local elapsed = math.max(0, (now or 0) - splashStartTick)
  local pct = math.min(1.0, math.max(0.06, elapsed / SPLASH_MIN_TICKS))
  local idx = math.min(#SPLASH_WARM_MSGS, math.floor(pct * #SPLASH_WARM_MSGS) + 1)
  return SPLASH_WARM_MSGS[idx], pct
end

local function drawSplashCard(msg, pct)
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
  local clamped = math.max(0.05, math.min(1.0, pct or 0.05))
  local fillW = math.max(lastSplashFillW, math.max(10, math.min(220, math.floor(220 * clamped))))
  if not splashCardDrawn then
    lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, cBg)
    prim.drawBox(76, 32, 328, 208, cSurf, cBordHi, 10, cBg, cBg)
    lcd.drawFilledRectangle(192, 33, 96, 2, cAcc)
    prim.drawSlapRfLogo(240, 68, cAcc, cAccBd, colorApps)
    lcd.drawText(240, 102, "SlapRF", cText + CENTER + (DBLSIZE or MIDSIZE))
    prim.drawBox(181, 146, 118, 24, cAccBg, cAccBd, 12, cSurf, cBg)
    lcd.drawText(240, prim.vcenter(146, 24, prim.FH_SML), LINK_VERSION, cAcc + CENTER + SMLSIZE)
    prim.drawBox(128, 184, 224, 8, cSurf3, cBord, 3, cSurf, cBg)
    lcd.drawFilledRectangle(130, 186, fillW, 4, cAcc)
    lcd.drawText(240, 202, msg, cMuted + CENTER + SMLSIZE)
    splashCardDrawn = true
    lastSplashFillW = fillW
    lastSplashMsg = msg
    return
  end
  if fillW > lastSplashFillW then
    lcd.drawFilledRectangle(130, 186, fillW, 4, cAcc)
    lastSplashFillW = fillW
  end
  if msg ~= lastSplashMsg then
    lcd.drawFilledRectangle(88, 198, 304, 26, cSurf)
    lcd.drawText(240, 202, msg, cMuted + CENTER + SMLSIZE)
    lastSplashMsg = msg
  end
end

local function drawTransitionHint(msg, pct, partial)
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

local function switchTarget(target, opts)
  activeTarget = target
  if target == "rd" or target == "rp" then
    colorApps.pd = nil; colorApps.pp = nil
  elseif target == "pd" or target == "pp" then
    colorApps.rd = nil; colorApps.rp = nil
  end
  if colorApps[target] then
    activeApp = colorApps[target]
    pendingInitOpts = opts or {}
    return
  end
  activeApp = nil
  activeFn = nil
  splashCardDrawn = false
  if bgTarget == target and bgFn ~= nil then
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
  drawTransitionHint(TARGET_LABELS[target] or "Loading...", 0.35, false)
  nextOpts = opts
  stage = 20
end

local function clearOnExit()
  if lcd then
    local R = lcd.RGB
    local cBg = R and R(8, 8, 10) or 0
    if lcd.clear then pcall(lcd.clear, cBg) end
    if lcd.drawFilledRectangle then
      lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, cBg)
    end
  end
end

local function init(opts)
  stage = 0
  prim = nil
  netUi = nil
  colorApps = {}
  activeFn = nil
  activeApp = nil
  activeTarget = "boot"
  pendingInitOpts = nil
  splashCardDrawn = false
  splashStartTick = getTime and getTime() or 0
  splashSkipHold = (opts and opts.skipSplash) and true or false
  lastSplashMsg = nil
  lastSplashFillW = 0
  precompQueue = nil
  precompIdx = 1
  if fstat then
    local q = {}
    for i = 1, #PRECOMP_APPS do
      local item = PRECOMP_APPS[i]
      if not fstat("/SCRIPTS/TOOLS/SlapRF/" .. item[1] .. ".luac") then
        q[#q + 1] = item
      end
    end
    if #q > 0 then precompQueue = q end
  end
  precompTotal = 6 + (precompQueue and #precompQueue or 0)
  bgTarget = nil
  bgFn = nil
  bgQuietUntil = 0
  local saved = readSavedTarget()
  nextOpts = saved and { savedTarget = saved } or nil
  loadErr = nil
  longEntTick = -999
  clearOnExit()
end

local function run(event, touch)
  if event == nil then return 2 end
  if loadErr then
    if event == EVT_VIRTUAL_EXIT then clearOnExit(); return 1 end
    splashCardDrawn = false
    lastSplashFillW = 0
    lastSplashMsg = nil
    drawSplashCard(loadErr, 1.0)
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
    if EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
      longEntTick = getTime and getTime() or 0
      if killEvents then pcall(killEvents, event) end
    elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV or event == EVT_VIRTUAL_EXIT then
      longEntTick = -999
    elseif event == EVT_VIRTUAL_ENTER and ((getTime and getTime() or 0) - (longEntTick or -999)) < 150 then
      longEntTick, event = -999, 0
    end
    local r = activeApp.run(event, touch)
    if type(r) == "table" and r.launch then
      writeSavedTarget(r.launch)
      local canDir = (r.canDirect ~= nil) and r.canDirect or (r.launch == "rd" or r.launch == "pd")
      lastMeta = {
        mySlot = r.mySlot, myName = r.myName, canDirect = canDir,
        bpMdns = r.bpMdns or lastMeta.bpMdns, bpIp = r.bpIp or lastMeta.bpIp,
        bpSsid = r.bpSsid or lastMeta.bpSsid, bpWifiState = r.bpWifiState or lastMeta.bpWifiState,
        bpServerIp = r.bpServerIp or lastMeta.bpServerIp,
      }
      switchTarget(r.launch, {
        skipSplash = true, skipWizard = true, unified = true, resetCaches = true,
        canDirect = lastMeta.canDirect, mySlot = r.mySlot, myName = r.myName,
        bpMdns = lastMeta.bpMdns, bpIp = lastMeta.bpIp, bpSsid = lastMeta.bpSsid,
        bpWifiState = lastMeta.bpWifiState, bpServerIp = lastMeta.bpServerIp,
      })
      return 0
    elseif r == "SWITCH_TO_PILOT" then
      local nxt = (activeTarget == "rd") and "rp" or "pp"
      writeSavedTarget(nxt)
      switchTarget(nxt, {
        skipSplash = true, skipWizard = true, unified = true, fastPoll = true,
        canDirect = true, mySlot = lastMeta.mySlot, myName = lastMeta.myName,
        bpMdns = lastMeta.bpMdns, bpIp = lastMeta.bpIp, bpSsid = lastMeta.bpSsid,
        bpWifiState = lastMeta.bpWifiState, bpServerIp = lastMeta.bpServerIp,
      })
      return 0
    elseif r == "SWITCH_TO_DIR" then
      local nxt = (activeTarget == "rp") and "rd" or "pd"
      writeSavedTarget(nxt)
      switchTarget(nxt, {
        skipSplash = true, skipWizard = true, unified = true, fastPoll = true,
        canDirect = true, mySlot = lastMeta.mySlot, myName = lastMeta.myName,
        bpMdns = lastMeta.bpMdns, bpIp = lastMeta.bpIp, bpSsid = lastMeta.bpSsid,
        bpWifiState = lastMeta.bpWifiState, bpServerIp = lastMeta.bpServerIp,
      })
      return 0
    elseif r == "BACK_TO_EVENTS" then
      switchTarget("boot", {
        skipSplash = true, fastPoll = true, startStep = 3,
        mySlot = lastMeta.mySlot, myName = lastMeta.myName,
        bpMdns = lastMeta.bpMdns, bpIp = lastMeta.bpIp, bpSsid = lastMeta.bpSsid,
        bpWifiState = lastMeta.bpWifiState, bpServerIp = lastMeta.bpServerIp,
      })
      return 0
    elseif r == "BACK_TO_PROFILE" then
      writeSavedTarget("")
      switchTarget("boot", {
        skipSplash = true, fastPoll = true, startStep = 2,
        mySlot = lastMeta.mySlot, myName = lastMeta.myName,
        bpMdns = lastMeta.bpMdns, bpIp = lastMeta.bpIp, bpSsid = lastMeta.bpSsid,
        bpWifiState = lastMeta.bpWifiState, bpServerIp = lastMeta.bpServerIp,
      })
      return 0
    end
    if r == 1 then clearOnExit() end
    if r == 0 then
      local nowT = getTime and getTime() or 0
      if event ~= 0 then
        bgQuietUntil = nowT + 150
      elseif nowT >= (bgQuietUntil or 0) and pendingInitOpts == nil then
        if bgFn ~= nil and bgTarget ~= nil then
          local t, fn = bgTarget, bgFn
          bgTarget, bgFn = nil, nil
          local ok, mod = pcall(fn, prim, netUi)
          if ok and type(mod) == "table" then colorApps[t] = mod end
          bgQuietUntil = nowT + 15
        else
          local hints = nil
          if activeTarget == "boot" and activeApp.preloadHints then
            hints = activeApp.preloadHints()
          elseif lastMeta.canDirect then
            if activeTarget == "rd" then hints = { "rp" }
            elseif activeTarget == "rp" then hints = { "rd" }
            elseif activeTarget == "pd" then hints = { "pp" }
            elseif activeTarget == "pp" then hints = { "pd" } end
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
                  local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/" .. t .. "_color.lua", "bt")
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

  local now = getTime and getTime() or 0
  if stage == 0 then
    splashStartTick = now
    clearOnExit()
    stage = 1
    return 0
  elseif stage == 1 then
    local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua", "bt")
    if not fn then loadErr = "ERR prim: " .. tostring(err); return 0 end
    activeFn = fn; stage = 2; return 0
  elseif stage == 2 then
    prim = activeFn(); activeFn = nil
    if precompQueue then
      drawSplashCard("Initializing CRSF Radio Link...", 1 / precompTotal)
    else
      local m, p = warmSplashProgress(now)
      drawSplashCard(m, p)
    end
    stage = 3; return 0
  elseif stage == 3 then
    local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua", "bt")
    if not fn then loadErr = "ERR net: " .. tostring(err); return 0 end
    activeFn = fn; stage = 4; return 0
  elseif stage == 4 then
    netUi = activeFn(); activeFn = nil
    if precompQueue then
      drawSplashCard("Loading Wi-Fi & keyboard...", 2 / precompTotal)
    else
      local m, p = warmSplashProgress(now)
      drawSplashCard(m, p)
    end
    stage = 5; return 0
  elseif stage == 5 then
    local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_laps.lua", "bt")
    if not fn then loadErr = "ERR laps: " .. tostring(err); return 0 end
    activeFn = fn; stage = 6; return 0
  elseif stage == 6 then
    prim._lapsMod = activeFn(); activeFn = nil
    if precompQueue then
      drawSplashCard("Loading lap tables...", 3 / precompTotal)
    else
      local m, p = warmSplashProgress(now)
      drawSplashCard(m, p)
    end
    stage = 7; return 0
  elseif stage == 7 then
    local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua", "bt")
    if not fn then loadErr = "ERR sig: " .. tostring(err); return 0 end
    activeFn = fn; stage = 8; return 0
  elseif stage == 8 then
    prim._sigMod = activeFn(); activeFn = nil
    if precompQueue then
      drawSplashCard("Loading RF oscilloscope...", 4 / precompTotal)
    else
      local m, p = warmSplashProgress(now)
      drawSplashCard(m, p)
    end
    stage = 9; return 0
  elseif stage == 9 then
    local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua", "bt")
    if not fn then loadErr = "ERR boot: " .. tostring(err); return 0 end
    activeFn = fn; stage = 10; return 0
  elseif stage == 10 then
    local fn = activeFn; activeFn = nil
    local ok, mod = pcall(fn, prim, netUi)
    if not ok or type(mod) ~= "table" then loadErr = "ERR init boot: " .. tostring(mod); return 0 end
    colorApps.boot = mod
    if precompQueue then
      drawSplashCard("Loading event launcher...", 5 / precompTotal)
      stage = 11
    else
      local m, p = warmSplashProgress(now)
      drawSplashCard(m, p)
      stage = 13
    end
    return 0
  elseif stage == 11 then
    local item = precompQueue and precompQueue[precompIdx] or nil
    if not item then
      precompQueue = nil
      if collectgarbage then pcall(collectgarbage, "collect") end
      stage = 13
      return 0
    end
    drawSplashCard(item[2], (5 + precompIdx - 0.35) / precompTotal)
    stage = 12; return 0
  elseif stage == 12 then
    local item = precompQueue[precompIdx]
    if collectgarbage then pcall(collectgarbage, "collect") end
    local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/" .. item[1] .. ".lua", "bt")
    if not fn then loadErr = "ERR " .. item[1] .. ": " .. tostring(err); return 0 end
    fn, precompIdx, stage = nil, precompIdx + 1, 11
    return 0
  elseif stage == 13 then
    local skipNow = splashSkipHold
      or (event == EVT_VIRTUAL_ENTER)
      or (EVT_TOUCH_FIRST and event == EVT_TOUCH_FIRST)
      or (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
    if (not skipNow) and (now - splashStartTick) < SPLASH_MIN_TICKS then
      local m, p = warmSplashProgress(now)
      drawSplashCard(m, p)
      return 0
    end
    drawSplashCard("Starting SlapRF Link...", 1.0)
    activeTarget = "boot"
    activeApp = colorApps.boot
    local bootOpts = nextOpts or {}
    bootOpts.splashAlreadyShown = true
    nextOpts = nil
    pendingInitOpts = bootOpts
    stage = 14; return 0
  elseif stage == 20 then
    if collectgarbage then pcall(collectgarbage, "collect") end
    local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/" .. activeTarget .. "_color.lua", "bt")
    if not fn then loadErr = "ERR " .. activeTarget .. ": " .. tostring(err); return 0 end
    activeFn = fn; stage = 21; return 0
  elseif stage == 21 then
    drawTransitionHint(TARGET_LABELS[activeTarget] or "Loading...", 0.75, true)
    local fn = activeFn; activeFn = nil
    local ok, mod = pcall(fn, prim, netUi)
    if not ok or type(mod) ~= "table" then loadErr = "ERR init " .. activeTarget .. ": " .. tostring(mod); return 0 end
    drawTransitionHint(TARGET_LABELS[activeTarget] or "Loading...", 1.0, true)
    colorApps[activeTarget] = mod
    activeApp = mod
    pendingInitOpts = nextOpts or {}
    nextOpts = nil
    stage = 22; return 0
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
