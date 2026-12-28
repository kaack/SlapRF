-- Flat Monochrome Race Pilot Queue (2), Schedule (5) & Standings (3)
local M = ...
local S = M.S
local lcd, LW, LH = lcd, LCD_W, LCD_H
local SML, CTR, RGT, INV, SLD, DOT, FRC = SMLSIZE, CENTER, RIGHT, INVERS, SOLID, DOTTED, FORCE or 0
local ENX, EPR, EEN, EEX = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT
local mf, mn, mx, sfmt, sgsub = math.floor, math.min, math.max, string.format, string.gsub
local band, bor, bt, rs = bit32.band, bit32.bor, bit32.btest, bit32.rshift
local DC = { "R1", "R3", "R5", "R8" }

local tab, fI, lP, pRot, lA, lR, md, nP = 2, 1, 0, 0, false, false, nil, nil
local bAct, bCnt = {}, 0
local function addBtn(act) bCnt = bCnt + 1; bAct[bCnt] = act; return fI == bCnt end

local function poll(rp)
  if not crossfireTelemetryPop then return end
  for _ = 1, 8 do
    local cmd, d = crossfireTelemetryPop(); if not cmd then break end
    if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
      local pg = d[4]
      if pg == 0x18 and #d >= 54 and bt(d[5], 0x80) then
        M.mark(); local fl, tot, rev = d[5], d[6], d[10]; local allH = bt(fl, 0x20)
        local q = allH and rp.sch or rp.q; q[10] = true
        if not allH then rp.isOQ, q[9] = bt(fl, 1), bt(fl, 0x10); rp.qQueued = q[9] end
        if tot ~= q[1] or rev ~= q[4] then q.rows, q[1], q[4] = {}, tot, rev end
        q[2], q[3] = d[7], d[8]; M.ack(d[9])
        local first, nib = d[11], d[12]
        for r = 0, 1 do
          local rel = first + r
          if rel < tot then
            local code, base = band(rs(nib, 4 * r), 0x0F), 13 + r * 22
            local lbl, prev = M.ascii(d, base, 6, "---"), q.rows[rel]
            local row = { lbl, band(code, 7), (not allH) and bt(code, 8), (prev and prev[1] == lbl) and prev[4] or nil }
            for i = 1, 4 do
              local cb = base + 6 + (i - 1) * 4; local bc, b1 = d[cb], d[cb + 1]
              row[4 + i] = { (M.decCh(band(bc, 0x7F), "--")), bt(bc, 0x80), b1 == 0 and d[cb + 2] or 0, b1 ~= 0 and M.ascii(d, cb + 1, 3, "---") or "" }
            end
            q.rows[rel] = row
          end
        end
        if not q[8] and tot > 0 then
          q[8] = true; local tgt = (q[3] < tot) and q[3] or ((q[2] < tot) and q[2] or 0)
          q[7], q[6] = tgt, mx(0, mn(mx(0, tot - 3), tgt))
        end
        for i = 0, mn(2, mx(0, tot - q[6] - 1)) do if not q.rows[q[6] + i] then lP = 0; break end end
      elseif (pg == 0x17 or pg == 0x19) and #d >= 54 and d[6] == 0xFC then
        M.mark(); M.ack(d[7])
        local row = ((pg == 0x19) and rp.sch or rp.q).rows[d[5]]
        if row then
          local fn = {}
          for c = 1, 4 do
            local b = 9 + (c - 1) * 12
            if d[b + 1] ~= 0 then fn[c] = M.ascii(d, b + 1, 11, "")
            elseif d[b + 2] == 3 then fn[c] = M.ascii(d, b + 3, 9, "TBD") end
          end
          row[4] = fn
        end
      elseif pg == 0x19 and #d >= 54 then
        M.mark(); rp.stSeen, rp.statCnt = true, mn(4, d[5])
        local rc, nt, st, sN = d[6], d[10], {}, rp.sNm
        if nt ~= rp.totPil then sN = {}; rp.sNm = sN end
        rp.cut, rp.isQualCut, rp.totPil, rp.stats = band(rc, 0x7F), bt(rc, 0x80), nt, st; M.ack(d[9])
        for i = 1, 4 do
          local b = 11 + (i - 1) * 11; local rk = band(d[b], 0x7F)
          if i <= rp.statCnt and rk > 0 and not sN[rk] then lP = 0 end
          st[i] = { rk, sN[rk] or M.ascii(d, b + 1, 6, "---"), d[b + 7] + d[b + 8] * 256, d[b + 9] + d[b + 10] * 256 }
        end
      elseif pg == 0x21 and #d >= 54 then
        M.mark(); M.ack(d[8]); local st, sN = rp.stats, rp.sNm
        for i = 1, mn(4, d[6]) do
          local b = 9 + (i - 1) * 12; local rk, nm = band(d[b], 0x7F), M.ascii(d, b + 1, 11, "")
          if rk > 0 and nm ~= "" then
            sN[rk] = nm
            for j = 1, 4 do if st[j] and st[j][1] == rk then st[j][2] = nm end end
          end
        end
      else M.commonPkt(pg, d); if pg == 0x20 and d[6] == 3 then nP = "BACK_TO_PROFILE" end end
    end
  end
end

local function step(rp, now, evk)
  if not M.stepTx(now) and (now - lP) >= 35 then
    lP = now
    local pg, off = 0x18, 0
    if tab == 3 then
      local need, sc = false, mn(31, rp.statSc or 0)
      for i = 1, rp.statCnt or 0 do local r = rp.stats[i]; if r and r[1] > 0 and not rp.sNm[r[1]] then need = true; break end end
      pg, off = need and 0x21 or 0x19, need and sc or (0x80 + sc)
    else
      local isSch = (tab == 5); local q, pb = isSch and rp.sch or rp.q, isSch and 0 or 0x80; local mr, tot = md and md[1], q[1]
      if mr and tot > 0 then
        if not q.rows[mr] then off = pb + mn(31, mf(mr / 2))
        elseif not q.rows[mr][4] and mr < (isSch and 31 or 32) then pg, off = isSch and 0x19 or 0x17, isSch and (mr + 1) or (0x80 + mr)
        else off = pb + mn(31, mf(mr / 2)) end
      else
        local p, sc = nil, q[6]
        for i = 0, mn(2, mx(0, tot - sc - 1)) do if tot > 0 and not q.rows[sc + i] then p = mf((sc + i) / 2); break end end
        if not p then pRot = 1 - pRot; p = (pRot == 0) and mf(sc / 2) or mf(mn(mx(0, tot - 1), sc + 2) / 2) end
        off = pb + mn(31, p)
      end
    end
    if band(mf(now / 100), 1) == 1 then off = bor(off, 0x40) end
    M.push(0, 1, pg, off)
  end
  if evk == 0 then return end
  if S.err then if evk == EEX or evk == EEN then S.err, fI = nil, 1 end; return end
  if md then
    if evk == EEN then
      local it = md.items[md.sel]; md = nil
      if it and it.op then M.send(0x45, 255, it.op, it.m, it.hl); lP = 0 end
    else md = M.keyModal(md, evk) end
    return
  end
  if evk == EEX then
    if lA then lR, lA = true, false else nP = { page = "mr_run", opts = { tab = 0 } } end
    return
  end
  if tab == 3 then
    local maxSc = mx(0, (rp.totPil or 0) - 4)
    if evk == ENX and (rp.statSc or 0) < maxSc then rp.statSc, lP = (rp.statSc or 0) + 1, 0
    elseif evk == EPR and (rp.statSc or 0) > 0 then rp.statSc, lP = (rp.statSc or 0) - 1, 0 end
    return
  end
  local q = (tab == 5) and rp.sch or rp.q; local tot = q[1]
  if lA then
    if evk == ENX and tot > 0 and q[7] < tot - 1 then
      q[7] = q[7] + 1; if q[7] >= q[6] + 3 then q[6], lP = q[7] - 2, 0 end
    elseif evk == EPR and tot > 0 and q[7] > 0 then
      q[7] = q[7] - 1; if q[7] < q[6] then q[6], lP = q[7], 0 end
    elseif evk == EEN and tot > 0 and q[7] < tot then md, lP = { q[7], tab == 2 and rp.isOQ, true, sel = 1, scroll = 0, items = {} }, 0 end
    return
  end
  if bCnt == 0 then return end
  if evk == ENX and fI < bCnt then fI = fI + 1
  elseif evk == EPR and fI > 1 then fI = fI - 1
  elseif evk == EEN then
    local a = bAct[fI > 0 and fI or 1]
    if a == 1 then lA = true
    elseif a == 2 then M.send(0x46, 0, 0, "Left the queue"); lP = 0
    elseif a == 3 then M.send(0x44, 0, 0, "Queued!"); lP = 0
    elseif a == 4 then if q[3] < tot then q[7], q[6], lA, lP = q[3], mx(0, mn(mx(0, tot - 3), q[3])), true, 0 end
    elseif a == 5 then if q[2] < tot then q[7], q[6], lA, lP = q[2], mx(0, mn(mx(0, tot - 3), q[2])), true, 0 end
    elseif a == 6 then S.err, fI = nil, 1 end
  end
end

local function drawExtra(rp, now, q)
  if tab == 3 then
    local tot = rp.totPil or 0
    M.hdr(now, "STANDINGS", (tot > 0) and (tot .. " PIL") or "--")
    rp.statSc = mx(0, mn(mx(0, tot - 4), rp.statSc or 0))
    local rw = (tot > 4) and (LW - 4) or LW; local lapX = rw - 29
    lcd.drawText(2, 11, "# PILOT", SML); lcd.drawText(lapX, 11, "LAP", SML + RGT); lcd.drawText(rw - 2, 11, "3C", SML + RGT)
    local cnt = mn(rp.statCnt or 0, rp.stats and #rp.stats or 0)
    if cnt == 0 then lcd.drawText(mf(LW / 2), 34, (not rp.stSeen or tot > 0) and M.hdr(now, true) or "No laps recorded yet", SML + CTR); return end
    local curY = 21
    for i = 1, cnt do
      if curY + 9 > LH then break end
      local r = rp.stats[i]; if not r then break end
      lcd.drawText(2, curY + 1, sfmt("%d %s", r[1], M.clip(r[2], r[1] >= 10 and 10 or 11)), SML)
      lcd.drawText(lapX, curY + 1, (r[4] > 0) and sfmt("%.1f", r[4] / 100.0) or "--", SML + RGT)
      lcd.drawText(rw - 2, curY + 1, (r[3] > 0) and sfmt("%.1f", r[3] / 100.0) or "--", SML + RGT)
      curY = curY + 10
      if (rp.cut or 0) > 0 and r[1] == rp.cut and r[1] < tot and curY + 8 <= LH then
        local cl = rp.isQualCut and "CUTOFF" or "ELIM"; local cw = #cl * 6 + 2; local cx0 = mf((rw - cw) / 2)
        lcd.drawLine(0, curY + 3, cx0 - 2, curY + 3, DOT, FRC); lcd.drawLine(cx0 + cw + 1, curY + 3, rw - 1, curY + 3, DOT, FRC)
        lcd.drawText(mf(rw / 2), curY, cl, SML + CTR); curY = curY + 8
      end
    end
    M.scroll(21, 40, rp.statSc or 0, 4, tot)
  elseif md then
    local row = q.rows[md[1]]; local rl = row and row[1]
    local disp = (rl and rl ~= "---" and M.clip(rp.isOQ and sgsub(rl, "^OQ%-H(%d+)$", "H%1") or rl, 6)) or "..."
    local ed, it = (md[2] == true) and (row ~= nil and row[3] == true), {}
    if row and row[5] then
      local fn = row[4]
      for c = 1, 4 do
        local s = row[4 + c]; local isOpen = (s[3] == 1)
        local tag, op = (fn and fn[c] and fn[c] ~= "") and fn[c] or ((s[3] == 0 and s[4] ~= "") and s[4] or (s[3] == 3 and "TBD" or "--")), nil
        if s[2] then tag, op = ed and "YOU (LEAVE)" or "YOU", ed and (c + 0x80) or nil
        elseif isOpen then
          tag, op = ed and "+ JOIN" or (rp.isOQ and "OPEN" or "--"), ed and (c + 0x40) or nil
          if ed and md[3] then md.sel, md[3] = c, nil end
        end
        it[c] = { lbl = M.clip(s[1] .. " " .. tag, 18), op = op, m = (s[2] and "Left " or "Joining ") .. disp, hl = rl }
      end
      md[3] = nil
    else it[1] = { lbl = M.hdr(now, true) } end
    md.title, md.items = disp .. (ed and " - PICK SEAT" or " SEATS"), it
    M.drawModal(md)
  end
end

return {
  init = function(opts)
    local rp = S.rp or {}; S.rp = rp
    rp.totPil, rp.cut, rp.sNm = rp.totPil or 0, rp.cut or 4, rp.sNm or {}
    if not rp.stats then rp.statCnt, rp.statSc, rp.stats = 0, 0, {} end
    for k = 1, 2 do
      local key = k == 1 and "q" or "sch"
      if not rp[key] or rp[key][1] == nil then rp[key] = { 0, 255, 255, 0, false, 0, 0, false, false, rows = {} } end
    end
    tab, fI, lA, md, lP, nP = (opts and opts.tab) or 2, 1, false, nil, 0, nil
  end,
  run = function(event)
    if event == nil then return 2 end
    local rp, now = S.rp, getTime()
    poll(rp); step(rp, now, event)
    if nP then local r = nP; nP = nil; return r end
    bCnt = 0; lcd.clear()
    local isSch = (tab == 5); local q = isSch and rp.sch or rp.q
    if tab ~= 3 then
      local oqMode, tot, sc = rp.isOQ and (not isSch), q[1], q[6]
      M.hdr(now, oqMode and "QUEUE" or "SCHEDULE", oqMode and "OQ" or (tot > 0 and (tot .. "H") or "--"))
      local r0, cs = q.rows[sc] or q.rows[0], mf((LW - 44) / 4)
      lcd.drawText(2, 12, "HEAT", SML)
      for c = 1, 4 do
        local s = r0 and r0[4 + c]
        lcd.drawText(46 + (c - 1) * cs, 12, (s and s[1] ~= "--") and s[1] or DC[c], SML + CTR)
      end
      local rw, boxF = (tot > 3) and (LW - 4) or LW, false
      if tot > 0 and not lA then
        local idx = bCnt + 1; if lR then lR, fI = false, idx end
        boxF = addBtn(1)
      else lR = false end
      if tot == 0 then lcd.drawText(mf(LW / 2), 30, q[10] and "No heats yet" or M.hdr(now, true), SML + CTR)
      else
        for i = 0, mn(2, tot - sc - 1) do
          local rel = sc + i; local row, y = q.rows[rel], 21 + i * 10
          local isCur = (rel == q[2])
          local isDone = row ~= nil and (row[2] == 5 or row[2] == 7 or (row[2] == 4 and not isCur))
          if lA and (rel == q[7]) then M.chev(1, y + 4) end
          if isDone then lcd.drawFilledRectangle(5, y, rw - 5, 9, FRC) end
          local rFl, rl = SML + (isDone and INV or 0), row and row[1]
          local dn = rl and rl ~= "---" and M.clip(rp.isOQ and sgsub(rl, "^OQ%-H(%d+)$", "H%1") or rl, 6)
          lcd.drawText(6, y + 1, dn and (dn .. (isCur and "*" or "")) or "...", rFl)
          if row and row[5] then
            for c = 1, 4 do
              local s = row[4 + c]
              if s then lcd.drawText(46 + (c - 1) * cs, y + 1, s[2] and "U" or (s[3] == 0 and "X" or (s[3] == 1 and "." or "-")), rFl + CTR) end
            end
          end
        end
        if boxF then lcd.drawRectangle(0, 19, rw, 32, SLD) end
        M.scroll(19, 32, sc, 3, tot)
      end
      if oqMode then M.softkeys(addBtn, (q[9] or rp.qQueued) and "LEAVE QUEUE" or "QUEUE UP", (q[9] or rp.qQueued) and 2 or 3)
      else M.softkeys(addBtn, "MY HEAT", 4, "CURRENT", 5) end
    end
    drawExtra(rp, now, q)
    if S.err then
      bCnt, fI = 0, 1; M.frame(4, 11, LW - 10, 39, S.err.title)
      lcd.drawText(8, 22, M.clip(S.err.msg or "", 19), SML)
      M.softkeys(addBtn, "DISMISS", 6)
    end
    if fI > bCnt and bCnt > 0 then fI = 1 end
    return 0
  end,
}
