-- Flat Monochrome Race Director Pilots (5) & Open-Qual Queue (6)
local M = ...
local S = M.S
local SML, FRC = SMLSIZE or 0, FORCE or 0

local function ensureRD()
  local rd = S.rd
  if not rd then rd = {}; S.rd = rd end
  rd.rSc, rd.rCache, rd.rTot, rd.rIn, rd.rScope, rd.rFlt = rd.rSc or 0, rd.rCache or {}, rd.rTot or 0, rd.rIn or 0, rd.rScope or 0, rd.rFlt or ""
  rd.qSc, rd.qCache, rd.qTot, rd.qCnt, rd.qScope = rd.qSc or 0, rd.qCache or {}, rd.qTot or 0, rd.qCnt or 0, rd.qScope or 0
  return rd
end

local tab, focusIdx, lastPoll, modal, nextPg, buttons = 5, 1, 0, nil, nil, {}

local function addBtn(fn, meta)
  local idx = #buttons + 1; local b = meta or {}; b.action = fn; buttons[idx] = b
  return focusIdx == idx
end
local function drawRow(y, l, r, foc, rw)
  local w = rw or LCD_W
  if foc then lcd.drawFilledRectangle(0, y, w, 9, FRC) end
  local fl = SML + (foc and INVERS or 0)
  lcd.drawText(2, y + 1, l, fl)
  if r and r ~= "" then lcd.drawText(w - 2, y + 1, r, fl + RIGHT) end
end

local function poll(rd, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x12 and #d >= 54 then
          M.mark(); local fl = d[5] or 0
          if bit32.btest(fl, 0x20) then
            rd.qSeen = true; local off, wide = bit32.band(d[6] or 0, 0x7F), bit32.btest(fl, 0x08)
            rd.qCnt = d[7] or 0; local prev = rd.qTot or 0; rd.qTot = d[8] or 0; M.ack(d[9] or 0)
            if rd.qTot ~= prev then rd.qCache = {}; rd.qSc = math.min(rd.qSc, math.max(0, rd.qTot - 4)) end
            local cnt, stp, nL = wide and 2 or 4, wide and 22 or 11, wide and 16 or 6
            for i = 1, cnt do
              local b = 11 + (i - 1) * stp; local nm, sl = M.ascii(d, b, nL, "---"), d[b + nL + 1] or 0
              if sl > 0 and nm ~= "---" then
                local ex = rd.qCache[off + i - 1]
                if not wide and ex and ex.slot == sl and ex.full then nm = ex.name end
                rd.qCache[off + i - 1] = { slot = sl, name = nm, full = wide or (ex and ex.slot == sl and ex.full) or false, qState = bit32.band(d[b + nL + 2] or 0, 0x03), packs = d[b + nL + 4] or 0 }
              end
            end
          elseif bit32.btest(fl, 0x40) then
            rd.rSeen = true; M.ack(d[9] or 0)
            if not (S.tx and S.tx[9] == 0x1E) then
              local off, wide = bit32.band(d[6] or 0, 0x7F), bit32.btest(fl, 0x08)
              rd.rIn = d[7] or 0; local prev = rd.rTot or 0; rd.rTot = d[8] or 0
              if rd.rTot ~= prev then rd.rCache = {}; rd.rSc = math.min(rd.rSc, math.max(0, rd.rTot - 4)) end
              local cnt, stp, nL = wide and 2 or 4, wide and 22 or 11, wide and 16 or 6
              for i = 1, cnt do
                local b = 11 + (i - 1) * stp; local nm, bc, sl, ra = M.ascii(d, b, nL, "---"), d[b + nL] or 0, d[b + nL + 1] or 0, d[b + nL + 2] or 0
                local att = bit32.band(ra, 0x0F); local ch = (att > 0 and bc > 0) and (M.decCh(bc, "--")) or "--"
                if sl > 0 and nm ~= "---" then rd.rCache[off + i - 1] = { slot = sl, name = nm, att = att, locked = bit32.btest(ra, 0x80), ch = ch } end
              end
            end
          end
        else M.commonPkt(pg, d, function() nextPg = "BACK_TO_PROFILE" end) end
      end
    end
  end
  if M.stepTx(now) then return end
  if (now - lastPoll) < 35 then return end
  lastPoll = now
  local pid, off = 0x12, 0x10
  if tab == 6 then
    local miss = rd.qSc
    for i = rd.qSc, math.min(rd.qTot - 1, rd.qSc + 3) do
      local p = rd.qCache[i]; if not p or not p.full then miss = i; break end
    end
    pid, off = 0x21, 0x80 + bit32.band(math.floor(miss / 2), 0x1F)
  else
    local miss = rd.rSc
    for i = rd.rSc, math.min(rd.rTot - 1, rd.rSc + 3) do if not rd.rCache[i] then miss = i; break end end
    if miss < 26 then pid, off = 0x11, 0x03 + math.floor(miss / 2)
    else off = 0x10 + bit32.band(math.floor(miss / 4), 0x0F) end
  end
  if bit32.band(math.floor(now / 100), 1) == 1 then off = bit32.bor(off, 0x40) end
  if M.armed(false) then off = bit32.bor(off, 0x20) end
  M.push(0, 0x01, pid, off)
end

local function drawUI(rd, now)
  buttons = {}; lcd.clear()
  local ov = S.err ~= nil or modal ~= nil; local sf = focusIdx; if ov then focusIdx = 0 end
  if tab == 5 then
    local SB, SL = { [0] = "ALL", [1] = "IN", [2] = "FREE", [3] = "OUT" }, { [0] = "All Pilots", [1] = "In", [2] = "Free", [3] = "Out" }
    local ATT = { [0] = "OUT", [1] = "IN", [2] = "AWAY", [3] = "DNC", [4] = "DQ", [5] = "FF" }
    local sc = rd.rScope or 0
    M.hdr(now, "PILOTS", SB[sc] or "ALL")
    local flt = rd.rFlt or ""
    local function applyS(v)
      rd.rScope = v; if v == 0 then rd.rFlt = "" end; rd.rCache, rd.rTot, rd.rSc, rd.rSeen = {}, 0, 0, false
      M.send(0x1E, v, 0, SL[v] or "All Pilots", rd.rFlt or "", false, true); lastPoll = 0
    end
    local fS = addBtn(function()
      modal = { title = "FILTER PILOTS", sel = sc + 1, scroll = 0, items = {
        { lbl = "All Pilots", fn = function() applyS(0) end },
        { lbl = "In",         fn = function() applyS(1) end },
        { lbl = "Free",       fn = function() applyS(2) end },
        { lbl = "Out",        fn = function() applyS(3) end },
        { lbl = "By Name...", fn = function() nextPg = { page = "mb_kb", opts = { mode = "race_roster", init = rd.rFlt or "", scope = sc, retPage = "mrd_pil", retOpts = { tab = 5 } } } end },
      } }
    end)
    drawRow(12, flt ~= "" and ("Filter: " .. M.clip(flt, 12)) or ("Filter: " .. (SL[sc] or "All Pilots")), nil, fS)
    rd.rSc = math.max(0, math.min(math.max(0, rd.rTot - 4), rd.rSc or 0))
    if rd.rTot == 0 then lcd.drawText(2, 30, not rd.rSeen and M.hdr(now, true) or (flt ~= "" and "No matching pilots" or "No pilots"), SML)
    else
      local rw = (rd.rTot > 4) and (LCD_W - 4) or LCD_W
      for i = 1, math.min(4, rd.rTot - rd.rSc) do
        local p, ry = rd.rCache[rd.rSc + i - 1], 22 + (i - 1) * 10
        local foc = addBtn(p and function()
          local sl, nm = p.slot, p.name
          local function setA(c, l) M.send(0x1C, sl, c, nm .. "->" .. l, nil, true); rd.rCache = {}; lastPoll = 0 end
          local items = { { lbl = "Active (IN)", fn = function() setA(1, "IN") end }, { lbl = "Away", fn = function() setA(2, "AWAY") end } }
          if not p.locked then items[#items + 1] = { lbl = "Check Out (OUT)", fn = function() setA(0, "OUT") end } end
          items[#items + 1] = { lbl = "DNC", fn = function() setA(3, "DNC") end }
          items[#items + 1] = { lbl = "DQ", fn = function() setA(4, "DQ") end }
          modal = { title = M.clip(nm, 18), sel = 1, scroll = 0, items = items }
        end or nil, { pos = i, vis = 4, n = rd.rTot })
        if p then
          local tag = (p.att or 0) > 0 and ((p.ch ~= "--") and (p.ch .. " " .. (ATT[p.att] or "IN")) or (ATT[p.att] or "IN")) or "OUT"
          drawRow(ry, M.clip(p.name, math.max(12, 21 - #tag)), tag, foc, rw)
        else drawRow(ry, M.hdr(now, true), "", foc, rw) end
      end
      M.scroll(22, 40, rd.rSc, 4, rd.rTot)
    end
  else
    local QB, QL = { [0] = "ALL", [1] = "Q", [2] = "FLY", [3] = "AWY" }, { [0] = "All Pilots", [1] = "Queued", [2] = "Flying", [3] = "Away" }
    local qs = rd.qScope or 0
    M.hdr(now, "QUEUE", QB[qs] or "ALL")
    local function applyQ(v) rd.qScope = v; rd.qCache = {}; rd.qSc = 0; rd.qSeen = false; M.send(0x36, v, 5, QL[v] or "All Pilots", "", false, true); lastPoll = 0 end
    local fQ = addBtn(function()
      modal = { title = "QUEUE FILTER", sel = qs + 1, scroll = 0, items = {
        { lbl = "All Pilots", fn = function() applyQ(0) end }, { lbl = "Queued", fn = function() applyQ(1) end },
        { lbl = "Flying", fn = function() applyQ(2) end }, { lbl = "Away", fn = function() applyQ(3) end },
      } }
    end)
    drawRow(12, "Filter: " .. (QL[qs] or "All Pilots"), nil, fQ)
    rd.qSc = math.max(0, math.min(math.max(0, rd.qTot - 4), rd.qSc or 0))
    if rd.qTot == 0 then lcd.drawText(2, 30, rd.qSeen and "No pilots in view" or M.hdr(now, true), SML)
    else
      local QST, rw = { [0] = "--", [1] = "QUEUED", [2] = "FLYING", [3] = "AWAY" }, (rd.qTot > 4) and (LCD_W - 4) or LCD_W
      for r = 1, math.min(4, rd.qTot - rd.qSc) do
        local p, y = rd.qCache[rd.qSc + r - 1], 23 + (r - 1) * 10
        local foc = addBtn(p and function()
          local sl, nm, st0 = p.slot, p.name or "Pilot", p.qState or 0
          local items = {}
          if st0 == 1 then items[#items + 1] = { lbl = "Dequeue", fn = function() M.send(0x36, sl, 2, "Dequeued " .. nm, nil, true); rd.qCache = {}; lastPoll = 0 end }
          elseif st0 ~= 2 then items[#items + 1] = { lbl = "+ Queue", fn = function() M.send(0x36, sl, 1, "Queued " .. nm, nil, true); rd.qCache = {}; lastPoll = 0 end } end
          if st0 == 3 then items[#items + 1] = { lbl = "Mark Ready", fn = function() M.send(0x36, sl, 4, nm .. " Ready", nil, true); rd.qCache = {}; lastPoll = 0 end }
          else items[#items + 1] = { lbl = "Mark Away", fn = function() M.send(0x36, sl, 3, nm .. " Away", nil, true); rd.qCache = {}; lastPoll = 0 end } end
          modal = { title = M.clip(nm, 16), sel = 1, scroll = 0, items = items }
        end or nil, { pos = r, vis = 4, n = rd.qTot })
        local qTxt = p and (QST[p.qState or 0] or "--") or ""
        drawRow(y, p and M.clip(p.name, math.max(14, math.floor((rw - 8) / 5) - #qTxt)) or M.hdr(now, true), qTxt, foc, rw)
      end
      M.scroll(23, 40, rd.qSc, 4, rd.qTot)
    end
  end
  M.drawModal(modal); if ov then focusIdx = sf end
  if S.err then
    buttons = {}; M.frame(4, 11, LCD_W - 10, 49, S.err.title)
    lcd.drawText(8, 23, M.clip(S.err.msg, 19), SML)
    M.softkeys(addBtn, "OK", function() S.err = nil; focusIdx = 1 end, 1)
  end
end

return {
  init = function(opts)
    local rd = ensureRD(); tab = (opts and opts.tab) or 5; focusIdx = 1; lastPoll = 0; modal = nil; nextPg = nil
    if opts and opts.filter ~= nil then
      rd.rFlt, rd.rCache, rd.rTot, rd.rSc, rd.rSeen = opts.filter, {}, 0, 0, false
    end
  end,
  run = function(ev)
    if ev == nil then return 2 end
    local rd, now = ensureRD(), getTime()
    poll(rd, now)
    if modal then modal = M.keyModal(modal, ev)
    elseif S.err then
      if ev == EVT_VIRTUAL_EXIT or ev == EVT_VIRTUAL_ENTER then S.err = nil; focusIdx = 1 end
    elseif ev == EVT_VIRTUAL_EXIT then return { page = "mrd_menu" }
    elseif ev == EVT_VIRTUAL_NEXT then
      local b = buttons[focusIdx]
      if b and b.vis and b.pos == b.vis then
        if tab == 5 and rd.rSc + b.vis < b.n then rd.rSc = rd.rSc + 1; lastPoll = 0
        elseif tab == 6 and rd.qSc + b.vis < b.n then rd.qSc = rd.qSc + 1; lastPoll = 0 end
      elseif focusIdx < #buttons then focusIdx = focusIdx + 1 end
    elseif ev == EVT_VIRTUAL_PREV then
      local b = buttons[focusIdx]
      if b and b.pos == 1 then
        if tab == 5 and rd.rSc > 0 then rd.rSc = rd.rSc - 1; lastPoll = 0
        elseif tab == 6 and rd.qSc > 0 then rd.qSc = rd.qSc - 1; lastPoll = 0
        elseif focusIdx > 1 then focusIdx = focusIdx - 1 end
      elseif focusIdx > 1 then focusIdx = focusIdx - 1 end
    elseif ev == EVT_VIRTUAL_ENTER then
      local b = buttons[focusIdx > 0 and focusIdx or 1]; if b and b.action then b.action() end
    end
    if nextPg then local r = nextPg; nextPg = nil; return r end
    drawUI(rd, now)
    if #buttons > 0 and (focusIdx < 1 or focusIdx > #buttons) then focusIdx = 1 end
    return 0
  end,
  hitboxes = function() return buttons end,
}
