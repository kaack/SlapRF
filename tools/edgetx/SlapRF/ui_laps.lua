-- SlapRF Shared Practice Laps Table Module (Color 480x272)
-- (/SCRIPTS/TOOLS/SlapRF/ui_laps.lua) — lazy-loaded by Practice Director (pd_color.lua)
-- and Practice Pilot (pp_color.lua) so both render the exact same tabular Laps experience.

local M = {}

function M.newState()
  return {
    lapCache = {},
    splitCache = {},
    myLaps = {},
    myLapCount = 0,
    histTotal = 0,
    histScroll = 0,
    histBase = -1,
    histPendingBase = nil,
    histSeekSeq = 0,
    histPrefetching = false,
    histNeedVis = false,
    histScrollDir = 1,
    histSplitAlt = 0,
    histSectorCount = 0,
    pbCs = 0,
    pbLapIdx = 4095,
    selLap = nil,
    hadTopPills = 0,
    histJumpRow = nil,
    histRowFirstBtn = 0,
    histRowLastBtn = 0,
    histDrawnRows = 5,
    clearLapsConfirm = false,
    deleteLapConfirm = nil,
  }
end

function M.reset(st)
  st.lapCache = {}
  st.splitCache = {}
  st.myLaps = {}
  st.myLapCount = 0
  st.histTotal = 0
  st.histScroll = 0
  st.histBase = -1
  st.histPendingBase = nil
  st.histPrefetching = false
  st.histNeedVis = false
  st.histScrollDir = 1
  st.histSplitAlt = 0
  st.histSectorCount = 0
  st.pbCs = 0
  st.pbLapIdx = 4095
  st.selLap = nil
  st.hadTopPills = 0
  st.histJumpRow = nil
  st.clearLapsConfirm = false
  st.deleteLapConfirm = nil
end

local function trimCache(st, center)
  local c = center or 0
  if st.lapCache then
    for k in pairs(st.lapCache) do
      if math.abs(k - c) > 30 then st.lapCache[k] = nil end
    end
  end
  if st.splitCache then
    for k in pairs(st.splitCache) do
      if math.abs(k - c) > 30 then st.splitCache[k] = nil end
    end
  end
end

function M.seekBase(st, newBase, visSc, onSeek)
  local nb = math.max(0, math.min(2047, math.floor(newBase or 0)))
  if nb == (st.histPendingBase or st.histBase or -1) then return end
  local relVis = math.max(0, math.min(23, math.floor((visSc or nb) - nb) - 2))
  local a0 = nb % 256
  local a1 = math.floor(nb / 256) + relVis * 8
  st.histPendingBase = nb
  if onSeek then onSeek(a0, a1, nb) end
end

function M.ensureBase(st, sc, onSeek)
  local tot = st.histTotal or 0
  local curBase = st.histPendingBase or st.histBase
  if curBase == nil or curBase < 0 then
    local nb = (tot <= 30) and 0 or math.max(0, math.min(math.max(0, tot - 30), sc - 12))
    M.seekBase(st, nb, sc, onSeek)
    return
  end
  if tot <= 30 then
    if curBase ~= 0 then M.seekBase(st, 0, sc, onSeek) end
    return
  end
  local base = curBase
  local needUp = base > 0 and sc < (base + 10)
  local needDown = (base + 30) < tot and (sc + 14) > (base + 30)
  if needUp or needDown then
    local nb = math.max(0, math.min(math.max(0, tot - 30), sc - 12))
    if math.abs(nb - base) >= 6 or sc < base or (sc + 5) > (base + 30) then
      M.seekBase(st, nb, sc, onSeek)
    end
  end
end

function M.onSeekAck(st)
  if st.histPendingBase ~= nil then
    st.histBase = st.histPendingBase
    st.histPendingBase = nil
  end
end

function M.nextPollOffset(st, onSeek)
  local sc = math.max(0, st.histScroll or 0)
  local tot = st.histTotal or 0
  M.ensureBase(st, sc, onSeek)
  if st.histPendingBase ~= nil then
    st.histNeedVis = true
    st.histPrefetching = true
    return 0x80
  end
  local base = st.histBase or 0
  local lc = st.lapCache or {}
  local spc = st.splitCache or {}
  st.histNeedVis = false
  st.histPrefetching = false
  local winEnd = math.min(math.max(0, tot - 1), base + 30)
  local visEnd = math.min(winEnd, sc + 4)
  for i = math.max(base, sc), visEnd do
    if not lc[i] then
      st.histNeedVis = true
      st.histPrefetching = true
      local reqIdx = (i == sc and lc[sc + 1]) and math.max(base, i - 7) or i
      return 0x80 + math.max(0, math.min(30, reqIdx - base))
    end
  end
  local dir = st.histScrollDir or 1
  if dir < 0 then
    local bStart = math.max(base, sc - 8)
    for i = sc - 1, bStart, -1 do
      if i >= base and not lc[i] then
        st.histNeedVis = true
        st.histPrefetching = true
        return 0x80 + math.max(0, math.min(30, math.max(base, i - 7) - base))
      end
    end
  else
    local aEnd = math.min(winEnd, sc + 12)
    for i = math.max(base, sc + 5), aEnd do
      if not lc[i] then
        st.histNeedVis = true
        st.histPrefetching = true
        return 0x80 + math.min(30, i - base)
      end
    end
  end
  for i = math.max(base, sc), visEnd do
    if not spc[i] then
      st.histNeedVis = true
      st.histPrefetching = true
      return 1 + math.max(0, math.min(30, i - base))
    end
  end
  local aheadEnd = math.min(winEnd, sc + 16)
  for i = math.max(base, sc + 5), aheadEnd do
    if not lc[i] then
      st.histPrefetching = true
      return 0x80 + math.min(30, i - base)
    end
  end
  local behindStart = math.max(base, sc - 12)
  for i = sc - 1, behindStart, -1 do
    if i >= base and not lc[i] then
      st.histPrefetching = true
      return 0x80 + math.max(0, math.min(30, math.max(base, i - 7) - base))
    end
  end
  for i = math.max(base, sc + 5), aheadEnd do
    if not spc[i] then
      st.histPrefetching = true
      return 1 + math.min(30, i - base)
    end
  end
  for i = sc - 1, behindStart, -1 do
    if i >= base and not spc[i] then
      st.histPrefetching = true
      return 1 + math.max(0, math.min(30, math.max(base, i - 4) - base))
    end
  end
  local relSc = math.max(0, math.min(30, sc - base))
  st.histSplitAlt = 1 - (st.histSplitAlt or 0)
  if st.histSplitAlt == 1 then
    return 1 + relSc
  end
  return 0x80 + relSc
end

function M.parseHistPage(st, d, onAck)
  if #d < 56 then return end
  local cb = d[5] or 0
  if onAck then onAck(d[6] or 0) end
  if cb == 0xFE then
    local rawMeta = d[7] or 0
    st.histSectorCount = math.min(4, bit32.band(rawMeta, 0x07))
    local pbHi = bit32.rshift(rawMeta, 4)
    local respRel = d[8] or 0
    local absStart = (st.histBase or 0) + respRel
    if not st.histPendingBase and (st.histBase or -1) >= 0 then
      if not st.splitCache then st.splitCache = {} end
      for row = 0, 4 do
        local bCode = d[52 + row] or 0
        local bSec = 0
        if bCode > 0 then
          bSec = (bCode <= 240) and bCode or (240 + (bCode - 240) * 60)
        end
        local rSp = { breakSec = bSec }
        for si = 1, 4 do
          local pos = 9 + row * 8 + (si - 1) * 2
          local val = (d[pos] or 0) + (d[pos + 1] or 0) * 256
          rSp[si] = { cs = bit32.band(val, 0x3FFF), badge = bit32.rshift(val, 14) }
        end
        st.splitCache[absStart + row] = rSp
      end
      trimCache(st, st.histScroll or 0)
    end
    local pbCs = (d[49] or 0) + (d[50] or 0) * 256
    if pbCs > 0 then st.pbCs = pbCs end
    st.pbLapIdx = (d[51] or 255) + pbHi * 256
    return
  end
  if bit32.btest(cb, 0x80) then
    local cnt = math.min(8, bit32.band(cb, 0x0F))
    local newTot = (d[7] or cnt) + bit32.band(bit32.rshift(cb, 4), 0x07) * 256
    local respRel = d[8] or 0
    local delta = newTot - (st.histTotal or 0)
    if delta > 0 and delta <= 5 and (st.histTotal or 0) > 0 then
      local nL, nS = {}, {}
      for k, v in pairs(st.lapCache or {}) do nL[k + delta] = v end
      for k, v in pairs(st.splitCache or {}) do nS[k + delta] = v end
      st.lapCache, st.splitCache = nL, nS
      if (st.histScroll or 0) > 0 then
        st.histScroll = math.min(math.max(0, newTot - 1), st.histScroll + delta)
      end
    elseif delta ~= 0 then
      st.lapCache = {}
      st.splitCache = {}
    end
    st.myLapCount = cnt
    st.histTotal = newTot
    if st.histPendingBase or (st.histBase or -1) < 0 then return end
    local absStart = (st.histBase or 0) + respRel
    if not st.lapCache then st.lapCache = {} end
    for i = 1, cnt do
      local base = 9 + (i - 1) * 6
      local idLo = d[base] or 0
      local idHi = d[base + 1] or 0
      local lf = d[base + 3] or 0
      local num = (d[base + 2] or 0) + bit32.rshift(lf, 2) * 256
      local scr = bit32.btest(lf, 0x01)
      local pb = bit32.btest(lf, 0x02)
      local cs = (d[base + 4] or 0) + (d[base + 5] or 0) * 256
      st.lapCache[absStart + i - 1] = { idLo = idLo, idHi = idHi, num = num, scratched = scr, pb = pb, cs = cs }
    end
    trimCache(st, st.histScroll or 0)
  end
end

local function drawZigzag(x1, x2, cy, col)
  local pt = lcd.drawPoint
  if not pt then lcd.drawLine(x1, cy, x2, cy, DOTTED, col); return end
  for x = x1, x2 do
    local m = (x - x1) % 12
    local dy = (m <= 3) and (-m) or ((m <= 9) and (m - 6) or (12 - m))
    pt(x, cy + dy, col)
  end
end

function M.drawColor(st, ctx)
  local C = ctx.C
  local _P = ctx._P
  local buttons = ctx.buttons
  local focusIdx = ctx.getFocusIdx()
  local inLaps = (ctx.getListActive() == "laps")
  local tot = math.max(st.histTotal or 0, st.myLapCount or 0)
  local vis = 5
  local maxSc = math.max(0, tot - vis)
  if (st.histScroll or 0) > maxSc then st.histScroll = maxSc end
  local sc = st.histScroll or 0

  local hasTop = (sc > 0 and tot > 0)
  local hasClear = (not hasTop and tot > 0)
  local hasBest = ((st.pbLapIdx or 4095) < 4095 and tot > 0)
  local pillCnt = ((hasTop or hasClear) and 1 or 0) + (hasBest and 1 or 0)
  local prevPillCnt = st.hadTopPills or 0
  if pillCnt ~= prevPillCnt and focusIdx >= 2 then
    focusIdx = math.max(2, focusIdx + (pillCnt - prevPillCnt))
    ctx.setFocusIdx(focusIdx)
  end
  st.hadTopPills = pillCnt

  ctx.addBackBtn(ctx.onBack)
  buttons[#buttons].isBack = true
  lcd.drawText(50, _P.vcenter(0, 36, _P.FH_STD), ctx.title or "Laps", C.TEXT + BOLD)

  if hasTop then
    ctx.addPillBtn(190, 6, 64, 24, "TOP", C.SURF2, C.TEXT, C.BORD_HI, function()
      st.histScroll = 0
      M.ensureBase(st, 0, ctx.onSeek)
      st.histJumpRow = 1
      ctx.setListActive("laps", false)
      ctx.onPollNow()
    end, "LAPS_TOP_PILL", C.SURF, "up")
    buttons[#buttons].touchOnly = inLaps
  elseif hasClear then
    ctx.addPillBtn(152, 6, 102, 24, "CLEAR ALL", C.SURF2, C.TEXT2, C.BORDER, function()
      st.clearLapsConfirm = true
      ctx.setFocusIdx(1)
      ctx.markDirty()
    end, "LAPS_CLEAR_PILL", C.SURF, "close")
    buttons[#buttons].touchOnly = inLaps
  end

  if (st.pbLapIdx or 4095) < 4095 and tot > 0 then
    local bestLbl = ((st.pbCs or 0) > 0) and string.format("BEST %.2f", st.pbCs / 100.0) or "BEST"
    ctx.addPillBtn(260, 6, 102, 24, bestLbl, C.GOOD_BG, C.GOOD, C.GOOD_BORD, function()
      local rawPb = st.pbLapIdx or 0
      local nextSc = math.min(maxSc, rawPb)
      st.histScroll = nextSc
      st.histJumpRow = math.max(1, math.min(vis, (rawPb - nextSc) + 1))
      M.ensureBase(st, nextSc, ctx.onSeek)
      st.histSplitAlt = 1
      ctx.setListActive("laps", false)
      ctx.onPollNow()
    end, "LAPS_BEST_PILL", C.SURF)
    buttons[#buttons].touchOnly = inLaps
  end
  ctx.drawPill(368, 6, 104, 24, tot > 0 and (tostring(tot) .. " LAPS") or "--", C.TEXT2, C.SURF2, C.BORD_HI, C.SURF)

  local hasBar = (tot > vis)
  local rowW = hasBar and 452 or (LCD_W - 16)
  st.histRowFirstBtn = 0
  st.histRowLastBtn = 0

  if tot == 0 then
    ctx.drawBox(8, 42, LCD_W - 16, 198, C.SURF, C.BORDER, 8)
    lcd.drawText(240, _P.vcenter(42, 198, _P.FH_STD), "No laps recorded yet", C.MUTED + CENTER)
    return
  end

  local cnt = math.min(vis, math.max(0, tot - sc))
  local nSec = math.min(4, st.histSectorCount or 0)
  local tblIdx = #buttons + 1
  buttons[tblIdx] = {
    x = 8, y = 42, w = rowW, h = 198,
    label = "Laps Table", target = "LAPS_TABLE",
    wheelOnly = true, touchOnly = inLaps,
    action = function()
      ctx.setListActive("laps", true)
      ctx.markDirty()
    end,
    repaint = function(foc)
      _P.repaintBoxBorder(8, 42, rowW, 198, foc and C.ACCENT or C.BORDER, C.BG)
    end,
  }
  if ctx.consumeRefocusLaps and ctx.consumeRefocusLaps() then
    focusIdx = tblIdx
    ctx.setFocusIdx(tblIdx)
  end
  local boxFocused = (not inLaps) and (focusIdx == tblIdx)
  ctx.drawBox(8, 42, rowW, 198, C.SURF, boxFocused and C.ACCENT or C.BORDER, 8)

  lcd.drawFilledRectangle(9, 43, rowW - 2, 26, C.BG)
  lcd.drawLine(9, 69, 8 + rowW - 1, 69, SOLID, C.BORDER)
  local hy = _P.vcenter(43, 26, _P.FH_SML)
  lcd.drawText(30, hy, "LAP", C.MUTED + SMLSIZE)
  local secCols
  if nSec == 4 then secCols = { 138, 206, 274, 342 }
  elseif nSec == 3 then secCols = { 152, 234, 316 }
  elseif nSec == 2 then secCols = { 196, 296 }
  elseif nSec == 1 then secCols = { 240 } end
  if secCols then
    for si = 1, #secCols do
      lcd.drawText(secCols[si], hy, "S" .. tostring(si), C.MUTED + RIGHT + SMLSIZE)
    end
  else
    lcd.drawText(260, hy, "DELTA", C.MUTED + RIGHT + SMLSIZE)
  end
  local timeX = 8 + rowW - 12
  lcd.drawText(timeX, hy, "TIME", C.MUTED + RIGHT + SMLSIZE)

  local curY = 70
  local drawnRows = 0
  local prevHadBreak = false
  for i = 1, cnt do
    if curY + 34 > 240 then break end
    drawnRows = i
    local absIdx = sc + i - 1
    local r = st.lapCache and st.lapCache[absIdx]
    local ry = curY
    local rObj = r
    local rIdx = #buttons + 1
    if st.histRowFirstBtn == 0 then st.histRowFirstBtn = rIdx end
    st.histRowLastBtn = rIdx
    buttons[rIdx] = {
      x = 10, y = ry + 1, w = rowW - 4, h = 32,
      label = r and tostring(r.num) or "--", target = "MY_LAP_ROW_" .. tostring(i),
      isHistRow = true, rowPos = i, visLimit = vis, lap = rObj,
      touchOnly = not inLaps, inActiveList = inLaps,
      action = function()
        if not rObj then return end
        rObj.scratched = not rObj.scratched
        st.selLap = { idLo = rObj.idLo, idHi = rObj.idHi, num = rObj.num, scratched = rObj.scratched }
        ctx.onScratchLap(rObj)
      end,
    }
    if st.histJumpRow == i then
      focusIdx = rIdx
      ctx.setFocusIdx(rIdx)
      st.histJumpRow = nil
    end
    if inLaps and (ctx.consumeEnterFocus() or focusIdx == 0) and i == 1 then
      focusIdx = rIdx
      ctx.setFocusIdx(rIdx)
    end
    local hadBreakAbove = prevHadBreak
    prevHadBreak = false
    local rowSp = st.splitCache and st.splitCache[absIdx]
    local isPbRow = (r ~= nil and r.pb == true and not r.scratched)
    local function paintHistRow(foc, clearSurf)
      local rowBg = isPbRow and C.GOOD_BG or (foc and C.SURF2 or C.SURF)
      if foc or isPbRow or clearSurf then
        lcd.drawFilledRectangle(9, ry, rowW - 2, 34, rowBg)
      end
      if foc then
        if r then
          st.selLap = { idLo = r.idLo, idHi = r.idHi, num = r.num, scratched = r.scratched }
        end
        lcd.drawFilledRectangle(11, ry + 6, 3, 22, C.ACCENT)
      elseif i > 1 and not hadBreakAbove then
        lcd.drawLine(9, ry, 8 + rowW - 1, ry, SOLID, C.BORDER)
      end
      if not r then
        lcd.drawText(30, _P.vcenter(ry, 34, _P.FH_SML), "...", C.MUTED + SMLSIZE)
      else
        local rowCol = r.scratched and C.MUTED or (r.pb and C.GOOD or C.TEXT)
        lcd.drawText(30, _P.vcenter(ry, 34, _P.FH_STD), tostring(r.num), rowCol)
        if isPbRow then
          ctx.drawPill(66, ry + 9, 24, 16, "PB", C.GOOD, C.GOOD_BG, C.GOOD_BORD, rowBg, true)
        end
        if secCols then
          for si = 1, #secCols do
            local sp = rowSp and rowSp[si]
            local dotX = secCols[si] - 18
            if sp and sp.cs and sp.cs > 0 then
              local sCol = r.scratched and C.MUTED or (sp.badge == 2 and (C.PURPLE or C.TEXT2) or (sp.badge == 1 and C.GOOD or C.TEXT2))
              local sy = _P.vcenter(ry, 34, _P.FH_SML)
              lcd.drawText(dotX, sy, tostring(math.floor(sp.cs / 100)), sCol + RIGHT + SMLSIZE)
              lcd.drawText(dotX, sy, string.format(".%02d", sp.cs % 100), sCol + SMLSIZE)
            else
              lcd.drawText(secCols[si], _P.vcenter(ry, 34, _P.FH_SML), "--", C.MUTED + RIGHT + SMLSIZE)
            end
          end
        else
          local dTxt = "--"
          if r.pb and not r.scratched then
            dTxt = "PB"
          elseif (st.pbCs or 0) > 0 and (r.cs or 0) > 0 then
            local diff = (r.cs - st.pbCs) / 100.0
            dTxt = (diff <= 0.005) and "PB" or string.format("+%.2f", diff)
          end
          lcd.drawText(260, _P.vcenter(ry, 34, _P.FH_SML), dTxt, (r.scratched and C.MUTED or (r.pb and C.GOOD or C.TEXT2)) + RIGHT + SMLSIZE)
        end
        local ty = _P.vcenter(ry, 34, _P.FH_STD)
        if (r.cs or 0) > 0 then
          local tDotX = timeX - 24
          lcd.drawText(tDotX, ty, tostring(math.floor(r.cs / 100)), rowCol + RIGHT)
          lcd.drawText(tDotX, ty, string.format(".%02d", r.cs % 100), rowCol)
        else
          lcd.drawText(timeX, ty, "--", rowCol + RIGHT)
        end
        if r.scratched then
          lcd.drawLine(28, ry + 17, timeX, ry + 17, SOLID, C.MUTED)
        end
      end
    end
    if r and not r.scratched then
      buttons[rIdx].repaint = function(foc) paintHistRow(foc, true) end
    end
    paintHistRow(inLaps and (focusIdx == rIdx), false)
    curY = curY + 34
    local bSec = rowSp and rowSp.breakSec or 0
    if bSec > 0 and (absIdx + 1) < tot and curY + 20 <= 240 then
      local bLbl = (bSec >= 60) and string.format("Break %dm %02ds", math.floor(bSec / 60), bSec % 60) or string.format("Break %ds", bSec)
      local bw = math.max(82, _P.measureTextW(bLbl, SMLSIZE, false) + 18)
      local bx = math.floor(8 + (rowW - bw) / 2)
      local cy = curY + 10
      drawZigzag(14, bx - 6, cy, C.BORD_HI)
      drawZigzag(bx + bw + 6, 8 + rowW - 14, cy, C.BORD_HI)
      lcd.drawText(bx + math.floor(bw / 2), _P.vcenter(curY, 20, _P.FH_SML), bLbl, C.TEXT2 + CENTER + SMLSIZE)
      curY = curY + 20
      prevHadBreak = true
    end
  end
  st.histDrawnRows = math.max(1, drawnRows)
  if hasBar then
    local bx, by, bw, bh = 467, 42, 4, 198
    lcd.drawFilledRectangle(bx, by, bw, bh, C.SURF)
    local thumbH = math.max(22, math.floor((bh - 2) * vis / tot))
    local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * sc / math.max(1, maxSc))
    lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, C.BORD_HI)
  end
end

function M.drawClearModal(st, ctx)
  local C = ctx.C
  local mx, my, mw, mh = 56, 56, 368, 160
  ctx.drawBox(mx, my, mw, mh, C.SURF, C.BORD_HI, 8, C.BG)
  lcd.drawText(mx + 16, my + 13, ctx.clearTitle or "CLEAR LAPS?", C.TEXT + BOLD)
  ctx.drawPill(mx + mw - 88, my + 12, 76, 22, "CONFIRM", C.TEXT2, C.SURF2, C.BORD_HI, C.SURF)
  lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C.BORDER)
  lcd.drawText(mx + 16, my + 56, ctx.clearLine1 or "This will permanently delete all laps", C.TEXT + SMLSIZE)
  lcd.drawText(mx + 16, my + 76, ctx.clearLine2 or "in this practice session. Continue?", C.TEXT + SMLSIZE)
  local focusIdx = ctx.getFocusIdx()
  if focusIdx < 1 or focusIdx > 2 then ctx.setFocusIdx(1) end
  ctx.addBtn(mx + 16, my + 114, 160, 36, "CANCEL", C.SURF2, C.TEXT2, C.BORDER, function()
    st.clearLapsConfirm = false
    ctx.setFocusIdx(0)
    ctx.markDirty()
  end, "CLEAR_LAPS_CANCEL", true, 6, C.SURF)
  ctx.addBtn(mx + 186, my + 114, 166, 36, "CLEAR LAPS", C.SURF3, C.TEXT, C.BORD_HI, function()
    st.clearLapsConfirm = false
    M.reset(st)
    st.histBase = 0
    ctx.setListActive("laps", true)
    ctx.setFocusIdx(0)
    ctx.onClearAllLaps()
  end, "CLEAR_LAPS_OK", true, 6, C.SURF)
end

function M.drawDeleteModal(st, ctx)
  local dl = st.deleteLapConfirm
  if not dl then return end
  local C = ctx.C
  local mx, my, mw, mh = 56, 56, 368, 160
  ctx.drawBox(mx, my, mw, mh, C.SURF, C.BORD_HI, 8, C.BG)
  lcd.drawText(mx + 16, my + 13, "DELETE LAP?", C.TEXT + BOLD)
  ctx.drawPill(mx + mw - 88, my + 12, 76, 22, "CONFIRM", C.TEXT2, C.SURF2, C.BORD_HI, C.SURF)
  lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C.BORDER)
  local tStr = ((dl.cs or 0) > 0) and string.format(" (%.2fs)", dl.cs / 100.0) or ""
  lcd.drawText(mx + 16, my + 56, "Permanently delete Lap " .. tostring(dl.num or 0) .. tStr .. "?", C.TEXT + SMLSIZE)
  lcd.drawText(mx + 16, my + 76, "This action cannot be undone.", C.TEXT + SMLSIZE)
  local focusIdx = ctx.getFocusIdx()
  if focusIdx < 1 or focusIdx > 2 then ctx.setFocusIdx(1) end
  ctx.addBtn(mx + 16, my + 114, 160, 36, "CANCEL", C.SURF2, C.TEXT2, C.BORDER, function()
    st.deleteLapConfirm = nil
    ctx.setFocusIdx(0)
    ctx.markDirty()
  end, "DELETE_LAP_CANCEL", true, 6, C.SURF)
  ctx.addBtn(mx + 186, my + 114, 166, 36, "DELETE LAP", C.SURF3, C.TEXT, C.BORD_HI, function()
    st.deleteLapConfirm = nil
    st.selLap = nil
    st.lapCache = {}
    st.splitCache = {}
    ctx.setListActive("laps", true)
    ctx.setFocusIdx(0)
    ctx.onDeleteLap(dl)
  end, "DELETE_LAP_OK", true, 6, C.SURF)
end

return M
