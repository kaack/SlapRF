-- EdgeTX Color Main Menu Carousel, Wallpaper Themes, Single-Screen List Mode & Cool Carbon Palette Tests

local function captureSprites(fn)
  local blits = {}
  local origOpen = Bitmap and Bitmap.open
  local origDraw = lcd.drawBitmap
  if Bitmap then
    Bitmap.open = function(path)
      return { _path = path }
    end
  end
  lcd.drawBitmap = function(bmp, x, y, sc)
    if type(bmp) == "table" and bmp._path then
      blits[#blits + 1] = { path = bmp._path, x = x, y = y }
    end
    if origDraw then return origDraw(bmp, x, y, sc) end
  end
  prim._clearSpriteCache = nil
  local ok, err = pcall(fn)
  if Bitmap then Bitmap.open = origOpen end
  lcd.drawBitmap = origDraw
  if not ok then error(err, 2) end
  return blits
end

local function hasSprite(blits, suffix)
  for i = 1, #blits do
    local p = tostring(blits[i].path or "")
    if string.sub(p, -#suffix) == suffix then return true end
  end
  return false
end

test("Pilot defaults to CAROUSEL + DRONE wallpaper and Director defaults to CAROUSEL + CHRONO wallpaper", function()
  -- Fresh load of ui_prim to exercise uncached Bitmap.open paths
  local freshPrim = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua"))()
  local freshNet = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua"))()
  assertEq(freshPrim.getMenuStyle(), "carousel", "default Menu Style must be carousel")
  assertEq(freshPrim.getMenuTheme(false), "drone", "Pilot default Menu Theme must be drone")
  assertEq(freshPrim.getMenuTheme(true), "chrono", "Director default Menu Theme must be chrono")

  local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(freshPrim, freshNet)
  pp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 2, myName = "Falcon" })
  local ppBlits = captureSprites(function() pp.run(0, nil) end)
  assertTrue(hasSprite(ppBlits, "/img/bg_drone.png"), "Practice Pilot carousel must blit bg_drone.png by default")
  assertTrue(hasSprite(ppBlits, "/img/hero_flag_acc.png"), "focused My Practice hero tile must blit hero_flag_acc.png")
  assertTrue(hasSprite(ppBlits, "/img/hero_channels_sub.png"), "unfocused Channel hero tile must blit hero_channels_sub.png")

  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(freshPrim, freshNet)
  rd.init({ unified = true, mySlot = 2, myName = "Falcon" })
  local rdBlits = captureSprites(function() rd.run(0, nil) end)
  assertTrue(hasSprite(rdBlits, "/img/bg_chrono.png"), "Race Director carousel must blit bg_chrono.png by default")
  assertTrue(hasSprite(rdBlits, "/img/hero_track_acc.png"), "focused Track hero tile must blit hero_track_acc.png")
  assertTrue(hasSprite(rdBlits, "/img/hero_pilots_sub.png"), "unfocused Pilots hero tile must blit hero_pilots_sub.png")
end)

test("Carousel exposes hitboxes only for 3 visible glass tiles and slides smoothly with wheel and touch swipe", function()
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(prim, netUi)
  rd.init({ unified = true, mySlot = 1, myName = "OneEye" })
  rd.run(0, nil)

  local function visibleMenuTargets()
    local out = {}
    for _, b in ipairs(rd.hitboxes()) do
      if b.x and b.target and string.sub(b.target, 1, 5) == "MENU_" then
        out[#out + 1] = b.target
      end
    end
    return out
  end

  local vis1 = visibleMenuTargets()
  assertEq(#vis1, 3, "carousel must expose exactly 3 visible menu tile hitboxes")
  assertEq(vis1[1], "MENU_TRACK", "slot 1 initially MENU_TRACK")
  assertEq(vis1[2], "MENU_PILOTS", "slot 2 initially MENU_PILOTS")
  assertEq(vis1[3], "MENU_RUN", "slot 3 initially MENU_RUN")

  -- Scroll 3 steps right (Track -> Pilots -> Run -> Schedule): window slides so Schedule is visible
  for _ = 1, 3 do
    nowTick = nowTick + 2
    rd.run(EVT_VIRTUAL_NEXT, nil)
  end
  local vis2 = visibleMenuTargets()
  assertEq(#vis2, 3, "carousel must still expose 3 visible menu tiles after scrolling")
  assertEq(vis2[2], "MENU_HEATS", "focused Schedule tile centered in slot 2")

  -- Touch-swipe left pans the carousel window further right
  nowTick = nowTick + 5
  rd.run(EVT_TOUCH_FIRST, { x = 380, y = 130 })
  rd.run(EVT_TOUCH_SLIDE, { x = 160, y = 130 })
  rd.run(EVT_TOUCH_BREAK, { x = 160, y = 130 })
  local vis3 = visibleMenuTargets()
  assertEq(#vis3, 3, "touch drag must preserve 3 visible tiles")
  assertTrue(vis3[1] ~= "MENU_TRACK" and vis3[1] ~= "MENU_PILOTS", "touch drag left must advance carousel window right")
end)

test("Pilot and Director Settings cycle Menu Style (CAROUSEL/LIST) and Menu Theme (DRONE/CHRONO/WAVES)", function()
  local freshPrim = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua"))()
  local freshNet = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua"))()

  -- 1) Race Pilot Settings: switch Menu Theme DRONE -> CHRONO -> WAVES
  local rp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rp_color.lua"))(freshPrim, freshNet)
  rp.init({ unified = true, canDirect = false, mySlot = 4, myName = "SwampDog" })
  rp.run(0, nil)
  for _ = 1, 5 do
    local setTile
    for _, b in ipairs(rp.hitboxes()) do if b.x and b.target == "MENU_SETTINGS" then setTile = b; break end end
    if setTile then
      nowTick = nowTick + 3
      rp.run(EVT_TOUCH_TAP, { x = setTile.x + 20, y = setTile.y + 20 })
      break
    end
    nowTick = nowTick + 2
    rp.run(EVT_VIRTUAL_NEXT, nil)
  end
  local themeRow
  for _, b in ipairs(rp.hitboxes()) do if b.target == "PILOT_SET_THEME" then themeRow = b; break end end
  assertTrue(themeRow ~= nil, "Pilot Settings must render Menu Theme row")
  nowTick = nowTick + 3
  rp.run(EVT_TOUCH_TAP, { x = themeRow.x + 40, y = themeRow.y + 12 }) -- enter edit
  rp.run(EVT_VIRTUAL_NEXT, nil) -- drone -> chrono
  rp.run(EVT_VIRTUAL_NEXT, nil) -- chrono -> waves
  rp.run(EVT_VIRTUAL_ENTER, nil) -- commit WAVES
  assertEq(freshPrim.getMenuTheme(false), "waves", "Pilot Menu Theme must update to waves")

  nowTick = nowTick + 5
  local rpBlits = captureSprites(function() rp.run(EVT_VIRTUAL_EXIT, nil) end)
  assertTrue(hasSprite(rpBlits, "/img/bg_waves.png"), "Race Pilot carousel must blit bg_waves.png after selecting WAVES")

  -- 2) Practice Director Settings: switch Menu Style CAROUSEL -> LIST (renders all 7 items on 1 screen in 2 columns)
  local pd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pd_color.lua"))(freshPrim, freshNet)
  pd.init({ unified = true, skipSplash = true, skipWizard = true, canDirect = true, mySlot = 1, myName = "OneEye" })
  pd.run(0, nil)
  for _ = 1, 6 do
    local setTile
    for _, b in ipairs(pd.hitboxes()) do if b.x and b.target == "MENU_SETTINGS" then setTile = b; break end end
    if setTile then
      nowTick = nowTick + 3
      pd.run(EVT_TOUCH_TAP, { x = setTile.x + 20, y = setTile.y + 20 })
      break
    end
    nowTick = nowTick + 2
    pd.run(EVT_VIRTUAL_NEXT, nil)
  end
  local styleRow
  for _, b in ipairs(pd.hitboxes()) do if b.target == "DIR_SET_STYLE" then styleRow = b; break end end
  assertTrue(styleRow ~= nil, "Practice Director Settings must render Menu Style row")
  nowTick = nowTick + 3
  pd.run(EVT_TOUCH_TAP, { x = styleRow.x + 40, y = styleRow.y + 12 })
  pd.run(EVT_VIRTUAL_NEXT, nil) -- carousel -> list
  pd.run(EVT_VIRTUAL_ENTER, nil) -- commit LIST
  assertEq(freshPrim.getMenuStyle(), "list", "Menu Style must update to list")

  nowTick = nowTick + 5
  local pdListText = captureDrawText(function() pd.run(EVT_VIRTUAL_EXIT, nil) end)
  for _, lbl in ipairs({ "Track", "Pilots", "Run", "Laps", "Signals", "Settings", "Profile" }) do
    assertContains(pdListText, lbl, "Practice Director 2-col List mode must fit " .. lbl .. " on one screen")
  end

  -- 3) Pilot apps in List mode ALSO render in a 2-column grid (col 1 at x=8, col 2 at x=244, w=228)
  local ppList = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(freshPrim, freshNet)
  ppList.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 4, myName = "SwampDog" })
  ppList.run(0, nil)
  local ppCol1, ppCol2 = 0, 0
  for _, b in ipairs(ppList.hitboxes()) do
    if b.target and b.target ~= "MENU_BACK" and string.sub(b.target, 1, 5) == "MENU_" then
      assertEq(b.w, 228, "Pilot List card width must be 228px (2-column grid)")
      if b.x == 8 then ppCol1 = ppCol1 + 1 elseif b.x == 244 then ppCol2 = ppCol2 + 1 end
    end
  end
  assertEq(ppCol1, 3, "Practice Pilot 5-item List mode must have 3 left-column cards")
  assertEq(ppCol2, 2, "Practice Pilot 5-item List mode must have 2 right-column cards")

  -- 4) Race Director Open Qualifier List mode fits all 10 items on 1 screen in 2x5 grid
  local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(freshPrim, freshNet)
  rd.init({ unified = true, mySlot = 1, myName = "OneEye" })
  local oqPkt = {}
  for i = 1, 56 do oqPkt[i] = 0 end
  oqPkt[1], oqPkt[2], oqPkt[3], oqPkt[4] = 0xEA, 0xCE, 0x53, 0x11
  oqPkt[5] = 0x01; oqPkt[6] = 0x08 + 1
  rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = oqPkt }
  nowTick = nowTick + 20
  local rdListText = captureDrawText(function() rd.run(0, nil) end)
  for _, lbl in ipairs({ "Track", "Pilots", "Queue", "Run", "Schedule", "Review", "Standings", "Signals", "Settings", "Profile" }) do
    assertContains(rdListText, lbl, "Race Director 2-col List mode must fit all 10 items including " .. lbl)
  end
end)

test("True neutral matte carbon RGB565 tokens have zero blue and zero green cast and draw 1px header/footer borders", function()
  -- On physical backlit IPS RGB565 LCDs (R5=r>>3, G6=g>>2, B5=b>>3), any B5 > R5 turns navy blue
  -- under a cold white LED backlight, and any odd G6 (G6 != 2*R5) turns swamp green.
  -- Every matte carbon neutral token must satisfy R5 == B5 and G6 == 2*R5!
  local function assertNeutral565(name, r, g, b)
    local r5 = math.floor(r / 8)
    local g6 = math.floor(g / 4)
    local b5 = math.floor(b / 8)
    assertEq(b5, r5, name .. " RGB565 must have B5 == R5 (zero blue cast on backlit IPS LCD)")
    assertEq(g6, 2 * r5, name .. " RGB565 must have G6 == 2*R5 (zero green cast on RGB565)")
  end
  assertNeutral565("C_BG",      8,  8,  10)
  assertNeutral565("C_SURF",   16, 16,  18)
  assertNeutral565("C_SURF2",  32, 32,  35)
  assertNeutral565("C_SURF3",  40, 40,  43)
  assertNeutral565("C_BORDER", 48, 48,  52)
  assertNeutral565("C_BORD_HI",80, 80,  85)
  assertNeutral565("C_MUTED", 120,122, 126)

  -- Verify 1px C_BORDER lines are drawn at y=35 (header bottom) and y=248 (footer top)
  local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(prim, netUi)
  pp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 1, myName = "OneEye" })
  local cBorder = lcd.RGB(48, 48, 52)
  local sawHeaderBorder, sawFooterBorder = false, false
  local origFill = lcd.drawFilledRectangle
  lcd.drawFilledRectangle = function(x, y, w, h, col, op)
    if x == 0 and y == 35 and w == 480 and h == 1 and col == cBorder then sawHeaderBorder = true end
    if x == 0 and y == 248 and w == 480 and h == 1 and col == cBorder then sawFooterBorder = true end
    return origFill(x, y, w, h, col, op)
  end
  pp.run(0, nil)
  lcd.drawFilledRectangle = origFill
  assertTrue(sawHeaderBorder, "top header ribbon must draw 1px C_BORDER separator at y=35")
  assertTrue(sawFooterBorder, "bottom footer ribbon must draw 1px C_BORDER separator at y=248")

  -- Regression: neutral pills (RESCAN, SAVED (1), WAITING) must fill with C_SURF3 (40,40,43) matching SCAN LIST,
  -- and Pilot warning pills (RGB 255,165,2) must map to amber warn fill (46,35,16) rather than blending into C_SURF!
  local pillFills = {}
  lcd.drawFilledRectangle = function(x, y, w, h, col, op)
    pillFills[#pillFills + 1] = col
    return origFill(x, y, w, h, col, op)
  end
  local cSurf = lcd.RGB(16, 16, 18)
  local cSurf2 = lcd.RGB(32, 32, 35)
  local cSurf3 = lcd.RGB(40, 40, 43)
  local cBord = lcd.RGB(48, 48, 52)
  local cText = lcd.RGB(243, 246, 250)
  local cMuted = lcd.RGB(120, 122, 126)
  local cPilotWarn = lcd.RGB(255, 165, 2)
  local cWarnFill = lcd.RGB(46, 35, 16)
  prim.drawStadiumPill(276, 6, 92, 24, "SAVED (1)", cText, cSurf2, cBord, cSurf, false)
  prim.drawStadiumPill(374, 6, 98, 24, "RESCAN", cText, cSurf2, cBord, cSurf, false)
  prim.drawStadiumPill(350, 160, 102, 22, "WAITING", cMuted, cSurf3, cBord, cSurf, false)
  prim.drawStadiumPill(350, 104, 102, 22, "WAITING", cPilotWarn, cWarnFill, cBord, cSurf, false)
  lcd.drawFilledRectangle = origFill
  assertEq(pillFills[1], cSurf3, "SAVED (1) pill must fill with C_SURF3 (40,40,43) matching SCAN LIST")
  assertEq(pillFills[2], cSurf3, "RESCAN pill must fill with C_SURF3 (40,40,43) matching SCAN LIST")
  assertEq(pillFills[3], cSurf3, "neutral WAITING pill must fill with C_SURF3 (40,40,43) matching SCAN LIST")
  assertEq(pillFills[4], cWarnFill, "Pilot warning pill (255,165,2) must fill with amber (46,35,16)")
end)

test("Carousel jog-wheel & swipe partial-repaint in <=14 LVGL ops with 0 mid-scroll SD Bitmap.open calls, and Settings wheel edits use <=5 LVGL ops", function()
  local freshPrim = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua"))()
  local freshNet = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua"))()

  local openCalls = 0
  local origOpen = Bitmap and Bitmap.open
  local function countLvglOps(fn)
    local ops = 0
    local oFill = lcd.drawFilledRectangle
    local oRect = lcd.drawRectangle
    local oLine = lcd.drawLine
    local oText = lcd.drawText
    local oBmp  = lcd.drawBitmap
    lcd.drawFilledRectangle = function(...) ops = ops + 1; return oFill(...) end
    lcd.drawRectangle       = function(...) ops = ops + 1; return oRect(...) end
    lcd.drawLine            = function(...) ops = ops + 1; return oLine(...) end
    lcd.drawText            = function(...) ops = ops + 1; return oText(...) end
    lcd.drawBitmap          = function(...) ops = ops + 1; if oBmp then return oBmp(...) end end
    local ok, err = pcall(fn)
    lcd.drawFilledRectangle, lcd.drawRectangle, lcd.drawLine, lcd.drawText, lcd.drawBitmap = oFill, oRect, oLine, oText, oBmp
    if not ok then error(err, 2) end
    return ops
  end

  local okTest, errTest = pcall(function()
    if Bitmap then
      Bitmap.open = function(path)
        openCalls = openCalls + 1
        return { _path = path }
      end
    end

    local rd = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/rd_color.lua"))(freshPrim, freshNet)
    rd.init({ unified = true, mySlot = 1, myName = "OneEye" })
    -- Hydrate Open Qualifier (10 menu items: Track..Profile)
    local oqPkt = {}
    for i = 1, 56 do oqPkt[i] = 0 end
    oqPkt[1], oqPkt[2], oqPkt[3], oqPkt[4] = 0xEA, 0xCE, 0x53, 0x11
    oqPkt[5] = 0x01; oqPkt[6] = 0x08 + 1
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = oqPkt }
    nowTick = nowTick + 20

    local initOps = countLvglOps(function() rd.run(0, nil) end)
    assertTrue(initOps <= 36, "Initial full Carousel render must use <= 36 LVGL ops (got " .. tostring(initOps) .. ")")
    assertTrue(openCalls >= 10, "Initial Carousel render must pre-warm hero sprites up front")

    -- Reset Bitmap.open counter: scrolling across all 10 tiles must perform ZERO SD-card opens
    -- and every jog-wheel step between Carousel cards must execute in <= 14 LVGL ops!
    openCalls = 0
    for step = 1, 9 do
      nowTick = nowTick + 2
      local stepOps = countLvglOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
      assertTrue(stepOps > 0 and stepOps <= 14, "Carousel wheel step " .. tostring(step) .. " must partial-repaint in <= 14 LVGL ops (got " .. tostring(stepOps) .. ")")
    end
    assertEq(openCalls, 0, "Carousel scrolling across tiles 2..10 must trigger 0 FAT32 SD-card Bitmap.open calls")

    -- Horizontal touch-drag swipe back left must also partial-repaint in <= 14 LVGL ops!
    nowTick = nowTick + 4
    rd.run(EVT_TOUCH_FIRST, { x = 120, y = 130 })
    local swipeOps = countLvglOps(function() rd.run(EVT_TOUCH_SLIDE, { x = 320, y = 130 }) end)
    rd.run(EVT_TOUCH_BREAK, { x = 320, y = 130 })
    assertTrue(swipeOps > 0 and swipeOps <= 14, "Carousel touch-drag slide must partial-repaint in <= 14 LVGL ops (got " .. tostring(swipeOps) .. ")")

    -- Director Settings: wheel cycling while editing Menu Theme must partial-repaint value box in <= 5 LVGL ops!
    for _ = 1, 10 do
      local setTile
      for _, b in ipairs(rd.hitboxes()) do if b.x and b.target == "MENU_SETTINGS" then setTile = b; break end end
      if setTile then
        nowTick = nowTick + 3
        rd.run(EVT_TOUCH_TAP, { x = setTile.x + 20, y = setTile.y + 20 })
        break
      end
      nowTick = nowTick + 2
      rd.run(EVT_VIRTUAL_NEXT, nil)
    end
    local dirThemeRow
    for _, b in ipairs(rd.hitboxes()) do if b.target == "DIR_SET_THEME" then dirThemeRow = b; break end end
    assertTrue(dirThemeRow ~= nil, "expected DIR_SET_THEME row")
    nowTick = nowTick + 3
    rd.run(EVT_TOUCH_TAP, { x = dirThemeRow.x + 40, y = dirThemeRow.y + 12 })
    nowTick = nowTick + 2
    local dirEditOps = countLvglOps(function() rd.run(EVT_VIRTUAL_NEXT, nil) end)
    assertTrue(dirEditOps > 0 and dirEditOps <= 5, "Director Settings wheel edit must partial-repaint in <= 5 LVGL ops (got " .. tostring(dirEditOps) .. ")")
    rd.run(EVT_VIRTUAL_EXIT, nil)

    -- Pilot Settings: wheel cycling while editing Menu Style must partial-repaint value box in <= 5 LVGL ops!
    local pp = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/pp_color.lua"))(freshPrim, freshNet)
    pp.init({ unified = true, skipSplash = true, skipWizard = true, mySlot = 2, myName = "Falcon" })
    pp.run(0, nil)
    for _ = 1, 6 do
      local setTile
      for _, b in ipairs(pp.hitboxes()) do if b.x and b.target == "MENU_SETTINGS" then setTile = b; break end end
      if setTile then
        nowTick = nowTick + 3
        pp.run(EVT_TOUCH_TAP, { x = setTile.x + 20, y = setTile.y + 20 })
        break
      end
      nowTick = nowTick + 2
      pp.run(EVT_VIRTUAL_NEXT, nil)
    end
    local pilStyleRow
    for _, b in ipairs(pp.hitboxes()) do if b.target == "PILOT_SET_STYLE" then pilStyleRow = b; break end end
    assertTrue(pilStyleRow ~= nil, "expected PILOT_SET_STYLE row")
    nowTick = nowTick + 3
    pp.run(EVT_TOUCH_TAP, { x = pilStyleRow.x + 40, y = pilStyleRow.y + 12 })
    nowTick = nowTick + 2
    local pilEditOps = countLvglOps(function() pp.run(EVT_VIRTUAL_NEXT, nil) end)
    assertTrue(pilEditOps > 0 and pilEditOps <= 5, "Pilot Settings wheel edit must partial-repaint in <= 5 LVGL ops (got " .. tostring(pilEditOps) .. ")")
    pp.run(EVT_VIRTUAL_EXIT, nil)

    -- Boot Event Picker preloadHints returns at most 1 module (never all 4 apps at once!)
    local boot = assert(loadScript("/SCRIPTS/TOOLS/SlapRF/boot_color.lua"))(freshPrim, freshNet)
    boot.init({ skipSplash = true, startStep = 3, mySlot = 1, myName = "OneEye" })
    local sessPkt = {}
    for i = 1, 56 do sessPkt[i] = 0 end
    sessPkt[1], sessPkt[2], sessPkt[3], sessPkt[4] = 0xEA, 0xCE, 0x53, 0x1C
    sessPkt[5] = 0x85 -- unified + isDirector + uidBound
    sessPkt[6] = 1; sessPkt[8] = 0; sessPkt[10] = 2
    sessPkt[19] = 1; sessPkt[20] = 0x13 -- active race row 1
    local nm = "Champ Race"
    for c = 1, #nm do sessPkt[23 + c] = string.byte(nm, c) end
    rxQueue[#rxQueue + 1] = { cmd = 0x2D, data = sessPkt }
    nowTick = nowTick + 20
    boot.run(0, nil)
    local hints = boot.preloadHints and boot.preloadHints()
    assertTrue(type(hints) == "table" and #hints == 1, "boot preloadHints must return exactly 1 target module to avoid compiling 4 apps on STM32")
    assertEq(hints[1], "rd", "focused Race event must hint only 'rd'")
  end)

  if Bitmap then Bitmap.open = origOpen end
  if not okTest then error(errTest, 2) end
end)
