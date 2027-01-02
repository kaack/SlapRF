-- TNS|SlapRF Link|TNE
local lcd, gc, gT, mf = lcd, collectgarbage, getTime, math.floor
local IS_C = (lcd.RGB ~= nil and LCD_W >= 480 and LCD_H >= 272)
local MPS = "m_core m_car mb_boot mb_wifi mb_ap mb_kb mb_claim m_spec m_sig mp_run mp_tabs mr_run mr_qst mr_cfg mpd_run mpd_trk mpd_pil mpd_laps mrd_menu mrd_run mrd_trk mrd_pil mrd_sch mrd_rev mrd_rssi mrd_cfg qr"
local U, T = {}, nil

T = {
  init = function(o)
    if IS_C then U = { [2] = 0, [4] = o }
    else
      local q, sk = {}, o and (o.page or o.skipSplash)
      if fstat then for p in string.gmatch(MPS, "%S+") do if not fstat("/SCRIPTS/TOOLS/SlapRF/" .. p .. ".luac") then q[#q + 1] = p end end end
      U = { [2] = sk and 1 or 0, [4] = o, [6] = #q > 0 and q or nil, [7] = 1, [9] = not sk and (gT and gT() or 0) }
    end
    pcall(gc)
  end,
  run = function(e, c)
    if U[1] then return U[1].run(e, c) end
    if e == nil then return 2 end
    local w, s = LCD_W, U[2]
    if U[5] then
      if not IS_C then lcd.clear() end
      lcd.drawText(2, 20, string.sub(U[5], 1, 21), SMLSIZE); lcd.drawText(2, 31, string.sub(U[5], 22, 42), SMLSIZE)
      return e == EVT_VIRTUAL_EXIT and 1 or 0
    end
    if IS_C then
      if s == 0 then lcd.drawFilledRectangle(0, 0, w, LCD_H, lcd.RGB(8, 8, 10)); U[2] = 1; return 0 end
      if s == 1 then
        local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/ldr_color.lua", "bt")
        if fn then U[3], U[2] = fn, 2 else U[5] = "ERR ldr: " .. tostring(err) end
        return 0
      end
      local a = U[3](); U[3], U[1], T.hitboxes = nil, a, a.hitboxes; a.init(U[4]); U[4] = nil; return a.run(e, c)
    end
    if e == EVT_VIRTUAL_EXIT then return 1 end
    if s == 2 then local a = U[3](); U[3], U[1] = nil, a; a.init(U[4] or (U[9] and { splashDone = true })); U[4] = nil; return a.run(e, c) end
    local cPg = "m_core"
    if s == 0 then
      local q, i = U[6], U[7]; local n = q and #q or 9
      if not q then i = mf(((gT and gT() or 0) - U[9]) / 10) + 1; if e ~= 0 then i = 10 end end
      if i > n then U[6], U[2] = nil, 1; pcall(gc); return 0 end
      if not q or not U[8] then
        lcd.clear(); lcd.drawText(mf(w / 2), 16, "SLAPRF", MIDSIZE + CENTER); lcd.drawText(mf(w / 2), 34, "LINK v0.1.1", SMLSIZE + CENTER)
        lcd.drawRectangle(20, 48, w - 40, 6, SOLID); lcd.drawFilledRectangle(22, 50, mf((w - 44) * i / n), 2, FORCE or 0)
        U[8] = 1; return 0
      end
      cPg = q[i]
    end
    pcall(gc)
    local fn, err = loadScript("/SCRIPTS/TOOLS/SlapRF/" .. cPg .. ".lua", "bt")
    if not fn then U[5] = "ERR " .. cPg .. ": " .. tostring(err)
    elseif s == 0 then fn, U[7], U[8] = nil, U[7] + 1, nil else U[3], U[2] = fn, 2 end
    return 0
  end,
}
return T
