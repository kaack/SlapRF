-- Flat Monochrome Practice Director Pilots (3) & Profile (6)
local M = ...
local S = M.S
local SML, FRC = SMLSIZE or 0, FORCE or 0

local function ensurePD()
  local pd = S.pd
  if not pd then pd = {}; S.pd = pd end
  pd.rTot, pd.rSc, pd.rCache, pd.rFlt = pd.rTot or 0, pd.rSc or 0, pd.rCache or {}, pd.rFlt or ""
  return pd
end

local tab, focusIdx, lastPoll, modal, unpairConf, mEd, nextPg, buttons = 3, 1, 0, nil, false, nil, nil, {}

local function addBtn(fn, meta)
  local idx = #buttons + 1; local b = meta or {}; b.action = fn; buttons[idx] = b; return focusIdx == idx
end
local function drawBtn(x, y, w, h, lbl, fn)
  local foc = addBtn(fn)
  if foc then lcd.drawFilledRectangle(x, y, w, h, FRC) else lcd.drawRectangle(x, y, w, h, SOLID) end
  lcd.drawText(x + math.floor(w / 2), y + math.floor((h - 6) / 2), lbl, SML + CENTER + (foc and INVERS or 0))
end

local function poll(pd, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x13 and #d >= 54 and bit32.btest(d[6] or 0, 0x80) then
          M.mark(); pd.rSeen = true; local ack = d[9] or 0; M.ack(ack)
          if not (S.tx and S.tx[9] == 0x2E) then
            local off, wide = bit32.band(d[6] or 0, 0x7F), bit32.btest(d[5] or 0, 0x08)
            local prev = pd.rTot; pd.rTot = d[11] or 0
            if pd.rTot ~= prev then pd.rCache = {}; pd.rSc = math.min(pd.rSc, math.max(0, pd.rTot - 4)) end
            local cnt, stp, nL = wide and 2 or 4, wide and 21 or 11, wide and 16 or 6
            for i = 1, cnt do
              local b = 13 + (i - 1) * stp; local nm, bc, sl = M.ascii(d, b, nL, "---"), d[b + nL] or 0, d[b + nL + 1] or 0
              local ch, ci = M.decCh(bc, "--")
              if sl > 0 and nm ~= "---" then pd.rCache[off + i - 1] = { slot = sl, name = nm, ci = ci, ch = ci and ch or "--", laps = d[b + nL + 2] or 0 } end
            end
          end
        elseif pg == 0x15 and (d[6] or 0) == 0xFE and #d >= 37 then
          M.mark(); M.ack(d[7] or 0); local nm = M.ascii(d, 10, 16, "---"); if nm ~= "---" then S.myName = nm end
          local flB = d[5] or 0; S.authOn = bit32.btest(flB, 8); local b = bit32.btest(flB, 0x01) and 26 or (bit32.btest(flB, 0x02) and 32 or 0)
          S.hasElrs = b > 0; S.elrsUid = b > 0 and M.hex6(d, b) or ""
        else M.commonPkt(pg, d, function() nextPg = "BACK_TO_PROFILE" end) end
      end
    end
  end
  if M.stepTx(now) then return end
  if (now - lastPoll) < 40 then return end
  lastPoll = now
  local pid, off = 0x15, 2
  if tab == 3 then
    pid = 0x13; local miss = pd.rSc
    for i = pd.rSc, math.min(pd.rTot - 1, pd.rSc + 3) do if not pd.rCache[i] then miss = i; break end end
    if miss < 30 then off = 0x01 + math.floor(miss / 2)
    else off = 0x10 + bit32.band(math.floor(miss / 4), 0x0F) end
  end
  if bit32.band(math.floor(now / 100), 1) == 1 then off = bit32.bor(off, 0x40) end
  if M.armed(false) then off = bit32.bor(off, 0x20) end
  M.push(0, 0x01, pid, off)
end

local function drawUI(pd, now)
  buttons = {}; lcd.clear()
  local ov = S.err ~= nil or unpairConf or modal ~= nil; local sf = focusIdx; if ov then focusIdx = 0 end
  if tab == 3 then
    M.hdr(now, "PILOTS", pd.rActOnly and "IN" or "ALL")
    local fLbl = pd.rFlt ~= "" and ("Filter: " .. M.clip(pd.rFlt, 12)) or (pd.rActOnly and "Filter: Checked In" or "Filter: All Pilots")
    local fFoc = addBtn(function()
      modal = { title = "FILTER PILOTS", sel = 1, scroll = 0, items = {
        { lbl = "All Pilots", fn = function() pd.rActOnly, pd.rFlt, pd.rCache, pd.rTot, pd.rSc, pd.rSeen = false, "", {}, 0, 0, false; M.send(0x2E, 0, 0, "All Pilots", "", false, true); lastPoll = 0 end },
        { lbl = "Checked In", fn = function() pd.rActOnly, pd.rCache, pd.rTot, pd.rSc, pd.rSeen = true, {}, 0, 0, false; M.send(0x2E, 1, 0, "Checked In", pd.rFlt, false, true); lastPoll = 0 end },
        { lbl = "By Name...", fn = function() nextPg = { page = "mb_kb", opts = { mode = "prac_roster", init = pd.rFlt, actOnly = pd.rActOnly, retPage = "mpd_pil", retOpts = { tab = 3 } } } end },
      } }
    end)
    if fFoc then lcd.drawFilledRectangle(0, 12, LCD_W, 9, FRC) end
    lcd.drawText(2, 13, fLbl, SML + (fFoc and INVERS or 0))
    local tot = pd.rTot or 0; pd.rSc = math.max(0, math.min(math.max(0, tot - 4), pd.rSc or 0))
    if tot == 0 then lcd.drawText(2, 30, not pd.rSeen and M.hdr(now, true) or (pd.rFlt ~= "" and "No matching pilots" or "No pilots"), SML)
    else
      local rw = (tot > 4) and (LCD_W - 4) or LCD_W
      for i = 1, math.min(4, tot - pd.rSc) do
        local p, y = pd.rCache[pd.rSc + i - 1], 22 + (i - 1) * 10
        local foc = addBtn(p and function()
          local items = { { lbl = p.ci and "Check Out" or "Check In", fn = function() M.send(0x24, p.slot, p.ci and 0 or 1, p.ci and "Checked Out" or "Checked In", nil, true); pd.rCache = {}; lastPoll = 0 end } }
          if p.ci then
            items[#items + 1] = { lbl = "Release Ch", fn = function() M.send(0x25, p.slot, 0x10, "Released Ch", nil, true) end }
            for ch = 1, 8 do items[#items + 1] = { lbl = "Set R" .. ch, fn = function() M.send(0x25, p.slot, 0x10 + ch, "Set R" .. ch, nil, true) end } end
          end
          modal = { title = M.clip(p.name, 18), sel = 1, scroll = 0, items = items }
        end or nil, { pos = i, vis = 4, n = tot })
        if foc then lcd.drawFilledRectangle(0, y, rw, 9, FRC) end
        local fl = SML + (foc and INVERS or 0)
        lcd.drawText(2, y + 1, p and M.clip(p.name, 18) or M.hdr(now, true), fl)
        if p then lcd.drawText(rw - 2, y + 1, p.ci and (p.ch ~= "--" and p.ch or "IN") or "OUT", fl + RIGHT) end
      end
      M.scroll(22, 40, pd.rSc, 4, tot)
    end
  elseif tab == 7 then
    M.hdr(now, "SETTINGS", mEd ~= nil and "ROLL/ENT" or "PREFS")
    local foc = addBtn(function() mEd = S.mList and 1 or 0 end)
    if foc or mEd ~= nil then M.chev(2, 17) end
    lcd.drawText(6, 15, "Menu Style", SML)
    M.dotBox(LCD_W - 44, 13, 42, 10, mEd ~= nil and (mEd == 1 and "LIST" or "CAR") or (S.mList and "LIST" or "CAR"), mEd ~= nil)
  else
    M.hdr(now, "PROFILE", (S.hasElrs or S.mySlot > 0) and "PAIRED" or "UNPAIRED")
    lcd.drawText(2, 13, M.clip(S.myName ~= "" and S.myName or "Director", 14), BOLD)
    lcd.drawText(2, 26, "ELRS UID", SML); lcd.drawText(2, 35, S.elrsUid ~= "" and S.elrsUid or "Auto-bound on claim", SML)
    M.softkeys(addBtn, S.authOn and "SIGN OUT" or "SWITCH", function() M.toast(S.authOn and "Signed Out" or "Switched", 120); nextPg = "BACK_TO_PROFILE" end,
      not S.authOn and "UNPAIR", function() unpairConf = true; focusIdx = 1 end)
  end
  M.drawModal(modal)
  if ov and not modal then
    focusIdx = sf; buttons = {}
    local mx, my, mw, mh = 4, 11, LCD_W - 10, 49; local bw = math.floor((mw - 12) / 2)
    if unpairConf then
      M.frame(mx, my, mw, mh, "UNPAIR RADIO?")
      lcd.drawText(mx + 4, my + 11, "Remove bind from", SML); lcd.drawText(mx + 4, my + 20, "SlapRF profile?", SML)
      drawBtn(mx + 4, my + 35, bw, 10, "CANCEL", function() unpairConf = false; focusIdx = 1 end)
      drawBtn(mx + 8 + bw, my + 35, bw, 10, "UNPAIR", function() unpairConf = false; S.mySlot = 0; S.myName = ""; M.send(0x41, 1, 0, "Unpaired Radio", nil, false, true); nextPg = "BACK_TO_PROFILE" end)
    else
      focusIdx = 1; M.frame(mx, my, mw, mh, S.err.title)
      lcd.drawText(mx + 4, my + 11, M.clip(S.err.msg or "", 19), SML)
      drawBtn(mx + 4, my + 35, mw - 8, 10, "DISMISS", function() S.err = nil; focusIdx = 1 end)
    end
  end
end

return {
  init = function(opts)
    local pd = ensurePD(); tab = (opts and opts.tab) or 3; focusIdx = 1; lastPoll = 0; modal = nil; unpairConf = false; mEd = nil; nextPg = nil
    if opts and opts.filter ~= nil then pd.rFlt, pd.rCache, pd.rTot, pd.rSc, pd.rSeen = opts.filter, {}, 0, 0, false end
  end,
  run = function(ev)
    if ev == nil then return 2 end
    local pd, now = ensurePD(), getTime()
    poll(pd, now)
    if modal then modal = M.keyModal(modal, ev)
    elseif unpairConf or S.err then
      if ev == EVT_VIRTUAL_EXIT then unpairConf = false; S.err = nil; focusIdx = 1
      elseif ev == EVT_VIRTUAL_NEXT and focusIdx < #buttons then focusIdx = focusIdx + 1
      elseif ev == EVT_VIRTUAL_PREV and focusIdx > 1 then focusIdx = focusIdx - 1
      elseif ev == EVT_VIRTUAL_ENTER then local b = buttons[focusIdx > 0 and focusIdx or 1]; if b and b.action then b.action() end end
    elseif tab == 7 and mEd ~= nil then
      if ev == EVT_VIRTUAL_EXIT then mEd = nil
      elseif ev == EVT_VIRTUAL_NEXT or ev == EVT_VIRTUAL_PREV then mEd = 1 - mEd
      elseif ev == EVT_VIRTUAL_ENTER then
        S.mList, mEd = mEd == 1, nil
        local f = io and io.open("/LOGS/slaprf_menu.txt", "w"); if f then io.write(f, (S.mList and "list" or "carousel") .. ",drone,chrono"); io.close(f) end
        if playTone then playTone(1560, 45, 0, PLAY_NOW or 0) end; M.toast("Menu -> " .. (S.mList and "LIST" or "CAR"), 120)
      end
    elseif ev == EVT_VIRTUAL_EXIT then return { page = "mpd_run", opts = { tab = 0 } }
    elseif ev == EVT_VIRTUAL_NEXT then
      local b = buttons[focusIdx]
      if b and b.pos == 4 and pd.rSc + 4 < b.n then pd.rSc = pd.rSc + 1; lastPoll = 0
      elseif focusIdx < #buttons then focusIdx = focusIdx + 1 end
    elseif ev == EVT_VIRTUAL_PREV then
      local b = buttons[focusIdx]
      if b and b.pos == 1 and pd.rSc > 0 then pd.rSc = pd.rSc - 1; lastPoll = 0
      elseif focusIdx > 1 then focusIdx = focusIdx - 1 end
    elseif ev == EVT_VIRTUAL_ENTER then local b = buttons[focusIdx > 0 and focusIdx or 1]; if b and b.action then b.action() end end
    if nextPg then local r = nextPg; nextPg = nil; return r end
    drawUI(pd, now)
    if #buttons > 0 and (focusIdx < 1 or focusIdx > #buttons) then focusIdx = 1 end
    return 0
  end,
  hitboxes = function() return buttons end,
}
