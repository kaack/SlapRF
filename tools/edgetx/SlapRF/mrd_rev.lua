-- Flat Monochrome Race Director Review Heat Picker & Summary
local M = ...
local S = M.S
local SML, FRC = SMLSIZE or 0, FORCE or 0

local function ensureRD()
  local rd = S.rd
  if not rd then rd = {}; S.rd = rd end
  rd.heatTot, rd.hCache, rd.revSc = rd.heatTot or 0, rd.hCache or {}, rd.revSc or 0
  if not rd.rssi then rd.rssi = { confirmed = rd.rssiConf == true } end
  return rd
end

local focusIdx, defFocus, lastPoll, pollRot, nextPg, buttons = 0, 1, 0, 0, nil, {}

local function addBtn(fn, meta)
  local idx = #buttons + 1; local b = meta or {}; b.action = fn; buttons[idx] = b
  return focusIdx == idx
end

local function poll(rd, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x12 and #d >= 54 then
          M.mark(); local fl = d[5] or 0
          if fl == 0x0C then
            M.ack(d[7] or 0)
            if not rd.reviewSummary then rd.reviewSummary = { label = "", targetLaps = 3, confirmed = false, seats = { {}, {}, {}, {} } } end
            local full = {}
            for i = 1, 4 do full[i] = M.ascii(d, 9 + (i - 1) * 12, 12, "") end
            rd.reviewSummary.full, rd.reviewSummary.fullDone = full, true
          elseif bit32.btest(fl, 0x08) then
            if not rd.reviewSummary then rd.reviewSummary = { label = "", targetLaps = 3, confirmed = false, seats = { {}, {}, {}, {} } } end
            local rs = rd.reviewSummary
            rs.confirmed = bit32.btest(fl, 0x01); rd.rssi.confirmed = rs.confirmed; rs.targetLaps = d[6] or 0; M.ack(d[7] or 0)
            for i = 1, 4 do
              local b, s = 9 + (i - 1) * 12, rs.seats[i]
              s.name = M.ascii(d, b, 6, "---")
              local pb, lb = d[b + 6] or 0, d[b + 7] or 0
              s.pos, s.bestNum = bit32.band(pb, 0x07), bit32.rshift(pb, 3)
              s.fin, s.laps = bit32.btest(lb, 0x80), bit32.band(lb, 0x7F)
              s.code = (d[b + 8] or 0) + (d[b + 9] or 0) * 256
              s.bestCs = (d[b + 10] or 0) + (d[b + 11] or 0) * 256
            end
            if rd.reviewHeatIdx ~= nil and rd.hCache[rd.reviewHeatIdx] then rd.hCache[rd.reviewHeatIdx].stCode = rs.confirmed and 5 or 4 end
          else
            rd.revSeen = true; rd.heatIdx = d[6] or 0; local tot = d[7] or 0
            if tot ~= rd.heatTot then rd.heatTot = tot; rd.hCache = {} end
            M.ack(d[9] or 0)
            if bit32.btest(fl, 0x80) then
              local st0, nib = d[8] or 0, d[10] or 0
              for sl = 0, 1 do
                local ai = st0 + sl
                if ai < rd.heatTot then
                  local lbl = M.ascii(d, 11 + sl * 6, 6, "---")
                  local nl = (lbl ~= "---") and lbl or ("H" .. (ai + 1))
                  local ho = rd.hCache[ai] or {}
                  ho.stCode = (sl == 0) and bit32.band(nib, 0x0F) or bit32.rshift(nib, 4)
                  ho.lbl = nl
                  rd.hCache[ai] = ho
                end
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
  local pid, off = 0x12, 0x80
  if rd.reviewHeatIdx == nil then
    if rd.heatTot > 0 then
      local sc = rd.revSc or 0; local last = math.min(rd.heatTot - 1, sc + 4); local pOff = nil
      for i = sc, last do if not rd.hCache[i] then pOff = math.floor(i / 2) * 2; break end end
      if not pOff then local b0 = math.floor(sc / 2); local nb = math.max(1, math.floor(last / 2) - b0 + 1); pollRot = pollRot + 1; pOff = (b0 + (pollRot % nb)) * 2 end
      off = 0x80 + math.min(31, math.floor(pOff / 2))
    end
  else
    pollRot = 1 - pollRot
    local needNm = not (rd.reviewSummary and rd.reviewSummary.fullDone)
    pid, off = 0x11, (needNm and pollRot == 1) and 0x1F or 2
  end
  if bit32.band(math.floor(now / 100), 1) == 1 then off = bit32.bor(off, 0x40) end
  if M.armed(false) then off = bit32.bor(off, 0x20) end
  M.push(0, 0x01, pid, off)
end

local function drawUI(rd, now)
  buttons = {}; defFocus = 1; lcd.clear()
  if rd.reviewHeatIdx == nil then
    M.hdr(now, "REVIEW", "HEATS")
    local done, ld = {}, 0
    for i0 = (rd.heatTot or 0) - 1, 0, -1 do
      local ho = rd.hCache[i0]
      if ho then ld = ld + 1; if ho.stCode == 4 or ho.stCode == 5 then done[#done + 1] = { idx0 = i0, h = ho } end end
    end
    rd.revSc = math.max(0, math.min(math.max(0, #done - 5), rd.revSc or 0))
    if #done == 0 then lcd.drawText(math.floor(LCD_W / 2), 28, (not rd.revSeen or ld < (rd.heatTot or 0)) and M.hdr(now, true) or "No completed heats yet", SML + CENTER)
    else
      local rw = (#done > 5) and (LCD_W - 4) or LCD_W
      for r = 1, math.min(5, #done - rd.revSc) do
        local it = done[rd.revSc + r]; local ho, i0, y = it.h, it.idx0, 12 + (r - 1) * 10
        local foc = addBtn(function()
          rd.reviewHeatIdx = i0; rd.marshalSeat, rd.marshalZoom, rd.selPeakOrd, rd.addLapMode = 1, 0, -1, false
          rd.rssiConf = (ho.stCode == 5); rd.rssi.confirmed = rd.rssiConf
          if not rd.reviewSummary then rd.reviewSummary = { label = "", targetLaps = 3, confirmed = false, seats = { {}, {}, {}, {} } } end
          rd.reviewSummary.confirmed, rd.reviewSummary.label, rd.reviewSummary.focusSeat, rd.reviewSummary.full, rd.reviewSummary.fullDone = (ho.stCode == 5), ho.lbl or ("H" .. (i0 + 1)), 1, nil, false
          focusIdx = 0; M.send(0x38, i0 + 1, 0, "", nil, false, true); lastPoll = 0
        end, { pos = r, vis = 5, n = #done })
        if foc then lcd.drawFilledRectangle(0, y, rw, 9, FRC) end
        local rFl = SML + (foc and INVERS or 0)
        lcd.drawText(2, y + 1, M.clip(ho.lbl or ("H" .. (i0 + 1)), 13), rFl)
        lcd.drawText(rw - 2, y + 1, (ho.stCode == 5) and "CONF" or "REVIEW", rFl + RIGHT)
      end
      M.scroll(12, 50, rd.revSc, 5, #done)
    end
  else
    local hObj = rd.hCache[rd.reviewHeatIdx]
    local hLbl = (rd.reviewSummary and rd.reviewSummary.label ~= "" and rd.reviewSummary.label) or (hObj and hObj.lbl) or ("H" .. (rd.reviewHeatIdx + 1))
    local isConf, rs = (rd.rssi and rd.rssi.confirmed == true) or (rd.rssiConf == true), rd.reviewSummary
    M.hdr(now, "REV " .. M.clip(hLbl, 7), isConf and "CONF" or "REV")
    if rs and rs.focusSeat then
      local fs = math.max(1, math.min(4, rs.focusSeat)); rs.focusSeat = nil; defFocus = #buttons + fs
      if focusIdx == 0 then focusIdx = defFocus end
    end
    for i = 1, 4 do
      local s, cs = rs and rs.seats and rs.seats[i], hObj and hObj.seats and hObj.seats[i]
      local fnm = rs and rs.full and rs.full[i]
      local nm = (fnm and fnm ~= "") and fnm or ((s and s.name and s.name ~= "---" and s.name ~= "") and s.name or ((type(cs) == "string" and cs ~= "---") and cs or "---"))
      local hasP, y, si = (nm ~= "---" and nm ~= ""), 12 + (i - 1) * 10, i
      local foc = addBtn(function()
        if hasP then
          rd.marshalSeat, rd.marshalZoom, rd.rssiRetRun, rd.selPeakOrd, rd.addLapMode = si, 0, false, -1, false
          nextPg = { page = "mrd_rssi", opts = { name = nm } }
        end
      end)
      if foc then lcd.drawFilledRectangle(0, y, LCD_W, 9, FRC) end
      local rFl = SML + (foc and INVERS or 0)
      local rTxt = (hasP and s) and (((s.bestCs or 0) > 0) and string.format("L%d %.2f", s.bestNum or 0, s.bestCs / 100.0) or ((s.laps or 0) .. "L")) or ""
      local maxNm = math.max(8, 21 - #rTxt)
      lcd.drawText(2, y + 1, (hasP and s and (s.pos or 0) > 0) and tostring(s.pos) or "-", rFl)
      lcd.drawText(12, y + 1, hasP and M.clip(nm, maxNm) or "--", rFl)
      if rTxt ~= "" then lcd.drawText(LCD_W - 2, y + 1, rTxt, rFl + RIGHT) end
    end
    local hIdx1 = rd.reviewHeatIdx + 1
    M.softkeys(addBtn, isConf and "UNLOCK" or "CONFIRM", function()
      local act = isConf and 2 or 1; rd.rssiConf = not isConf; rd.rssi.confirmed = not isConf
      if rs then rs.confirmed = not isConf end; if hObj then hObj.stCode = isConf and 4 or 5 end
      M.send(0x38, hIdx1, act, isConf and "Unlocked for Review" or "Heat Confirmed", nil, true); lastPoll = 0
    end)
  end
  if S.err then
    buttons = {}; M.frame(4, 11, LCD_W - 10, 39, S.err.title)
    lcd.drawText(8, 22, M.clip(S.err.msg, 19), SML)
    M.softkeys(addBtn, "OK", function() S.err = nil; focusIdx = 1 end)
  end
end

return {
  init = function() ensureRD(); focusIdx = 0; lastPoll = 0; nextPg = nil end,
  run = function(ev)
    if ev == nil then return 2 end
    local rd, now = ensureRD(), getTime()
    poll(rd, now)
    if S.err then
      if ev == EVT_VIRTUAL_EXIT or ev == EVT_VIRTUAL_ENTER then S.err = nil; focusIdx = 1 end
    elseif ev == EVT_VIRTUAL_EXIT then
      if rd.reviewHeatIdx ~= nil then rd.reviewHeatIdx = nil; focusIdx = 0; M.send(0x38, 0, 0, "", nil, false, true); lastPoll = 0
      else return { page = "mrd_menu" } end
    elseif ev == EVT_VIRTUAL_NEXT then
      local b = buttons[focusIdx]
      if b and b.vis and b.pos == b.vis and rd.revSc + b.vis < b.n then rd.revSc = rd.revSc + 1; lastPoll = 0
      elseif focusIdx < #buttons then focusIdx = focusIdx + 1 end
    elseif ev == EVT_VIRTUAL_PREV then
      local b = buttons[focusIdx]
      if b and b.pos == 1 and rd.revSc > 0 then rd.revSc = rd.revSc - 1; lastPoll = 0
      elseif focusIdx > 1 then focusIdx = focusIdx - 1 end
    elseif ev == EVT_VIRTUAL_ENTER then local b = buttons[focusIdx > 0 and focusIdx or 1]; if b and b.action then b.action() end end
    if nextPg then local r = nextPg; nextPg = nil; return r end
    drawUI(rd, now)
    if #buttons > 0 and (focusIdx < 1 or focusIdx > #buttons) then focusIdx = (defFocus >= 1 and defFocus <= #buttons) and defFocus or 1 end
    return 0
  end,
  hitboxes = function() return buttons end,
}
