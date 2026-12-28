-- Flat Monochrome Race Director Schedule & Heat Detail
local M = ...
local S = M.S
local SML, FRC = SMLSIZE or 0, FORCE or 0

local function ensureRD()
  local rd = S.rd
  if not rd then rd = {}; S.rd = rd end
  rd.heatIdx, rd.heatTot, rd.hSc, rd.hCache = rd.heatIdx or 0, rd.heatTot or 0, rd.hSc or 0, rd.hCache or {}
  return rd
end

local detailIdx, focusIdx, defFocus, lastPoll, pollRot, nextPg, buttons = nil, 0, 1, 0, 0, nil, {}

local function addBtn(fn, meta)
  local idx = #buttons + 1; local b = meta or {}; b.action = fn; buttons[idx] = b
  return focusIdx == idx
end

local function heatTag(c, isSel)
  return (c == 3 and "LIVE") or (isSel and "STAGE") or (c == 4 and "REVIEW") or (c == 5 and "DONE") or (c == 6 and "WAIT") or "READY"
end

local function poll(rd, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x12 and #d >= 54 then
          M.mark(); local fl = d[5] or 0
          if bit32.btest(fl, 0x08) then M.ack(d[7] or 0)
          else
            rd.schSeen = true; rd.hasNext, rd.heatIdx = bit32.btest(fl, 0x02), d[6] or 0
            local tot = d[7] or 0
            if tot ~= rd.heatTot then rd.heatTot = tot; rd.hCache = {}; rd.hSc = math.min(rd.hSc, math.max(0, tot - 5)) end
            if not rd.heatScrollInit and rd.heatIdx > 0 and tot > 0 then
              rd.heatScrollInit = true; rd.hSc = math.max(0, math.min(math.max(0, tot - 5), rd.heatIdx - 2)); focusIdx = 0
            end
            M.ack(d[9] or 0)
            if bit32.btest(fl, 0x80) then
              local st0, nib = d[8] or 0, d[10] or 0
              for sl = 0, 1 do
                local ai = st0 + sl
                if ai < rd.heatTot then
                  local seats, sb = {}, 23 + sl * 16
                  for i = 1, 4 do seats[i] = M.ascii(d, sb + (i - 1) * 4 + 1, 3, "---") end
                  local prev, lbl = rd.hCache[ai], M.ascii(d, 11 + sl * 6, 6, "---")
                  local nl = (lbl ~= "---") and lbl or ("H" .. (ai + 1))
                  rd.hCache[ai] = { stCode = (sl == 0) and bit32.band(nib, 0x0F) or bit32.rshift(nib, 4),
                    lbl = nl, seats = seats, fullSeats = (prev and prev.lbl == nl) and prev.fullSeats or nil }
                end
              end
            end
          end
        elseif pg == 0x1D and #d >= 54 then
          M.mark(); rd.hasNext, rd.heatIdx = bit32.btest(d[5] or 0, 0x02), d[6] or 0
          local tot, ai = d[7] or 0, d[8] or 0; M.ack(d[9] or 0)
          if tot ~= rd.heatTot then rd.heatTot = tot; rd.hCache = {} end
          if ai < rd.heatTot then
            local lbl, fs = M.ascii(d, 11, 6, "---"), {}
            for i = 1, 4 do fs[i] = M.ascii(d, 17 + (i - 1) * 10 + 1, 9, "---") end
            rd.hCache[ai] = { stCode = bit32.band(d[10] or 1, 0x0F), lbl = (lbl ~= "---") and lbl or ("H" .. (ai + 1)), seats = fs, fullSeats = fs }
          end
        else M.commonPkt(pg, d, function() nextPg = "BACK_TO_PROFILE" end) end
      end
    end
  end
  if M.stepTx(now) then return end
  if (now - lastPoll) < 35 then return end
  lastPoll = now
  local pid, off = 0x12, 0x80
  if detailIdx ~= nil then
    pid = 0x1D; off = bit32.band(detailIdx, 0x1F) + (bit32.btest(detailIdx, 0x20) and 0x80 or 0)
  elseif rd.heatTot > 0 then
    local last = math.min(rd.heatTot - 1, rd.hSc + 4)
    local pOff = nil
    for i = rd.hSc, last do if not rd.hCache[i] then pOff = math.floor(i / 2) * 2; break end end
    if not pOff then
      local b0 = math.floor(rd.hSc / 2); local nb = math.max(1, math.floor(last / 2) - b0 + 1)
      pollRot = pollRot + 1; pOff = (b0 + (pollRot % nb)) * 2
    end
    off = 0x80 + math.min(31, math.floor(pOff / 2))
  end
  if bit32.band(math.floor(now / 100), 1) == 1 then off = bit32.bor(off, 0x40) end
  if M.armed(false) then off = bit32.bor(off, 0x20) end
  M.push(0, 0x01, pid, off)
end

local function drawUI(rd, now)
  buttons = {}; defFocus = 1; lcd.clear()
  if detailIdx ~= nil then
    local h, idx1 = rd.hCache[detailIdx], detailIdx + 1
    local isSel = (idx1 == rd.heatIdx)
    local stC = h and h.stCode or (isSel and 2 or 1)
    local lbl = h and h.lbl or ("H" .. idx1)
    local tag = (stC == 3 and "LIVE") or (stC == 4 and "REVIEW") or (stC == 5 and "DONE") or (stC == 6 and "WAIT") or (isSel and "STAGE" or "READY")
    M.hdr(now, M.clip(lbl, 14), tag)
    local isRerun, sArr = (stC == 4 or stC == 5 or stC == 7), h and (h.fullSeats or h.seats)
    for i = 1, 4 do
      local sn = (sArr and sArr[i] and sArr[i] ~= "---" and sArr[i] ~= "") and sArr[i] or "--"
      lcd.drawText(3, 12 + (i - 1) * 9, i .. ". " .. M.clip(sn, 18), SML)
    end
    if stC == 6 then lcd.drawText(3, 52, "Waiting on upstream heats", SML)
    else
      defFocus = #buttons + 1
      M.softkeys(addBtn, isSel and "STAGED" or "STAGE HEAT", function()
        rd.heatIdx = idx1; M.send(0x16, idx1, 0, "Staged " .. lbl, nil, true); lastPoll = 0
      end, isRerun and "RE-RUN" or "RUN HEAT", function()
        rd.heatIdx = idx1; M.send(0x16, idx1, 0, (isRerun and "Re-running " or "Running ") .. lbl, nil, true)
        nextPg = { page = "mrd_run", opts = { tab = 1 } }
      end)
    end
  else
    M.hdr(now, "SCHEDULE", rd.heatTot > 0 and (rd.heatIdx .. "/" .. rd.heatTot) or "NONE")
    rd.hSc = math.max(0, math.min(math.max(0, rd.heatTot - 5), rd.hSc or 0))
    if rd.heatTot == 0 then
      if not rd.schSeen then lcd.drawText(math.floor(LCD_W / 2), 30, M.hdr(now, true), SML + CENTER)
      else lcd.drawText(2, 24, "No heats generated yet", SML); lcd.drawText(2, 34, "Open Races to select race", SML) end
    else
      local rw = (rd.heatTot > 5) and (LCD_W - 4) or LCD_W
      for r = 1, math.min(5, rd.heatTot - rd.hSc) do
        local abs = rd.hSc + r - 1; local h, idx1 = rd.hCache[abs], abs + 1
        local isSel = (idx1 == rd.heatIdx)
        local stC, lbl = h and h.stCode or (isSel and 2 or 1), h and h.lbl or ("H" .. idx1)
        local foc = addBtn(function() detailIdx = abs; focusIdx = 0; lastPoll = 0 end, { pos = r, vis = 5, n = rd.heatTot })
        if isSel or (r == 1 and defFocus == 1) then defFocus = #buttons end
        local y = 12 + (r - 1) * 10
        if foc then lcd.drawFilledRectangle(0, y, rw, 9, FRC) end
        local rFl = SML + (foc and INVERS or 0)
        lcd.drawText(2, y + 1, M.clip(lbl, 13) .. (isSel and " *" or ""), rFl)
        lcd.drawText(rw - 2, y + 1, heatTag(stC, isSel), rFl + RIGHT)
      end
      M.scroll(12, 50, rd.hSc, 5, rd.heatTot)
    end
  end
  if S.err then
    buttons = {}; M.frame(4, 11, LCD_W - 10, 39, S.err.title)
    lcd.drawText(8, 22, M.clip(S.err.msg, 19), SML)
    M.softkeys(addBtn, "OK", function() S.err = nil; focusIdx = 1 end)
  end
end

return {
  init = function() ensureRD(); detailIdx = nil; focusIdx = 0; lastPoll = 0; nextPg = nil end,
  run = function(ev)
    if ev == nil then return 2 end
    local rd, now = ensureRD(), getTime()
    poll(rd, now)
    if S.err then
      if ev == EVT_VIRTUAL_EXIT or ev == EVT_VIRTUAL_ENTER then S.err = nil; focusIdx = 1 end
    elseif ev == EVT_VIRTUAL_EXIT then
      if detailIdx ~= nil then detailIdx = nil; focusIdx = 0; lastPoll = 0
      else return { page = "mrd_menu" } end
    elseif ev == EVT_VIRTUAL_NEXT then
      local b = buttons[focusIdx]
      if b and b.vis and b.pos == b.vis and rd.hSc + b.vis < b.n then rd.hSc = rd.hSc + 1; lastPoll = 0
      elseif focusIdx < #buttons then focusIdx = focusIdx + 1 end
    elseif ev == EVT_VIRTUAL_PREV then
      local b = buttons[focusIdx]
      if b and b.pos == 1 and rd.hSc > 0 then rd.hSc = rd.hSc - 1; lastPoll = 0
      elseif focusIdx > 1 then focusIdx = focusIdx - 1 end
    elseif ev == EVT_VIRTUAL_ENTER then
      local b = buttons[focusIdx > 0 and focusIdx or 1]; if b and b.action then b.action() end
    end
    if nextPg then local r = nextPg; nextPg = nil; return r end
    drawUI(rd, now)
    if #buttons > 0 and (focusIdx < 1 or focusIdx > #buttons) then focusIdx = (defFocus >= 1 and defFocus <= #buttons) and defFocus or 1 end
    return 0
  end,
  hitboxes = function() return buttons end,
}
