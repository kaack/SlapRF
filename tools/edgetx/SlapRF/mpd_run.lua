-- Flat Monochrome Practice Director Menu (0) & Run (1) (STM32F407 Boxer RAM-optimized)
local M = ...
local S = M.S
local lcd, LW = lcd, LCD_W
local FRC, SML, INV, CTR, RGT, SLD = FORCE or 0, SMLSIZE, INVERS, CENTER, RIGHT, SOLID
local ENX, EPR, EEN, EEX = EVT_VIRTUAL_NEXT, EVT_VIRTUAL_PREV, EVT_VIRTUAL_ENTER, EVT_VIRTUAL_EXIT
local mf, mn, mx = math.floor, math.min, math.max
local band, bor, bt = bit32.band, bit32.bor, bit32.btest

local function ensurePD()
  local pd = S.pd
  if not pd then pd = {}; S.pd = pd end
  if pd.clockSec == nil then
    pd.running, pd.paused, pd.clockSec, pd.rbMask, pd.totLaps, pd.totExact, pd.menuAlt = pd.running or false, pd.paused or false, 0, pd.rbMask or 0, pd.totLaps or 0, pd.totExact or false, 0
    pd.pTot, pd.pSc, pd.menuSc, pd.minLap = pd.pTot or 0, pd.pSc or 0, pd.menuSc or 0, pd.minLap or 10
  end
  pd.pCache = pd.pCache or {}
  return pd
end

local tab, fI, lP, wO, clrU, vEd, nP, btns = 0, 1, 0, false, 0, nil, nil, {}

local function addBtn(act, meta)
  local idx = #btns + 1; local b = meta or {}; b.act = act; btns[idx] = b
  return fI == idx
end
local function drawBtn(x, y, w, h, lbl, act)
  local foc = addBtn(act)
  if foc then lcd.drawFilledRectangle(x, y, w, h, FRC) else lcd.drawRectangle(x, y, w, h, SLD) end
  lcd.drawText(x + mf(w / 2), y + 2, lbl, SML + CTR + (foc and INV or 0))
end

local function parseLive(pd, d)
  if #d < 54 or bt(d[6] or 0, 0x80) then return end
  pd.seen = true
  local fl, off = d[5] or 0, band(d[6] or 0, 0x1F)
  pd.running, pd.paused = bt(fl, 1), bt(fl, 2)
  pd.clockSec = (d[7] or 0) + (d[8] or 0) * 256; M.ack(d[9] or 0); pd.rbMask = d[10] or 0
  local rl = d[12] or 0; if rl < 255 or not pd.totExact then pd.totLaps = rl; if rl < 255 then pd.totExact = false end end
  local prev = pd.pTot; pd.pTot = d[11] or 0
  if pd.pTot ~= prev then pd.pCache = {}; pd.pSc = mn(pd.pSc, mx(0, pd.pTot - 4)) end
  for i = 1, 4 do
    local b, idx = 13 + (i - 1) * 11, off + i - 1
    local nm, bc, sl, pl = M.ascii(d, b, 6, "---"), d[b + 6] or 0, d[b + 7] or 0, d[b + 8] or 0
    local ch, act = M.decCh(bc, "--")
    if sl > 0 and nm ~= "---" then
      local old = pd.pCache[idx]
      local sm = old and old.slot == sl
      local keep = (sm and old.exact and pl == 255 and (old.laps or 0) >= 255)
      pd.pCache[idx] = { slot = sl, name = (sm and old.name and #old.name > #nm) and old.name or nm,
        full = sm and old.full or false, ch = ch, act = act, arm = bt(fl, bit32.lshift(1, 3 + i)),
        laps = keep and old.laps or pl, exact = keep or (pl < 255), lastCs = (d[b + 9] or 0) + (d[b + 10] or 0) * 256 }
    end
  end
  M.mark()
end

local function onOut() nP = "BACK_TO_PROFILE" end

local function poll(pd, now)
  if crossfireTelemetryPop then
    for _ = 1, 8 do
      local cmd, d = crossfireTelemetryPop(); if not cmd then break end
      if cmd == 0x2D and d and d[1] == 0xEA and d[2] == 0xCE and d[3] == 0x53 then
        local pg = d[4]
        if pg == 0x13 then parseLive(pd, d)
        elseif pg == 0x14 and #d >= 54 and (d[5] or 0) == 0xFC then
          M.mark(); M.ack(d[6] or 0); local st0 = d[7] or 0
          for c = 0, 2 do
            local b, idx = 9 + c * 16, st0 + c; local sl, fn = d[b] or 0, M.ascii(d, b + 1, 15, "")
            local e = pd.pCache[idx]
            if e and e.slot == sl and fn ~= "" then e.name, e.full = fn, true end
          end
        elseif pg == 0x14 and #d >= 54 and (d[5] or 0) == 0xFD then
          M.mark(); pd.seen = true; M.ack(d[6] or 0); pd.totLaps, pd.totExact = (d[9] or 0) + (d[10] or 0) * 256, true
          local st0, cnt = d[7] or 0, mn(2, d[11] or 0)
          for c = 1, cnt do
            local b, idx = 12 + (c - 1) * 21, st0 + c - 1; local sl = d[b] or 0
            local e = pd.pCache[idx]
            if e and e.slot == sl then e.laps, e.exact = (d[b + 9] or 0) + (d[b + 10] or 0) * 256, true end
          end
        else M.commonPkt(pg, d, onOut) end
      end
    end
  end
  local offNow = M.offline(now)
  if offNow ~= wO then
    wO, fI, S.offTry = offNow, 1, nil
    if offNow then S.tx = nil; if playTone then playTone(300, 160, 0) end
    else
      M.toast("Reconnected", 130); if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate caches after reconnect/server restart.
      pd.pCache, pd.seen, lP = {}, false, 0
    end
  end
  if M.stepTx(now) or (now - lP) < (offNow and (S.offTry and 25 or 55) or 40) then return end
  lP = now
  local pid, off = 0x13, 0x80
  if tab == 0 and pd.totLaps >= 255 then
    pd.menuAlt = 1 - pd.menuAlt; if pd.menuAlt == 1 or not pd.totExact then pid, off = 0x14, 1 end
  elseif tab == 1 then
    local po, need, exC, nmC = mf(pd.pSc / 4) * 4, false, nil, nil
    for i = pd.pSc, mn(pd.pTot - 1, pd.pSc + 3) do
      local p = pd.pCache[i]
      if not p then po, need = mf(i / 4) * 4, true; break end
      if not p.exact and not exC then exC = mf(i / 2) end
      if not p.full and not nmC then nmC = mf(i / 3) end
    end
    pd.menuAlt = (pd.menuAlt + 1) % 3
    if (not need) and exC ~= nil and pd.menuAlt == 1 then pid, off = 0x14, 1 + mn(14, exC)
    elseif (not need) and nmC ~= nil and pd.menuAlt == 2 then pid, off = 0x1B, 0xA0 + mn(15, nmC)
    else off = 0x80 + band(po, 0x1F) end
  end
  if band(mf(now / 100), 1) == 1 then off = bor(off, 0x40) end
  if pid ~= 0x1B and M.armed(false) then off = bor(off, 0x20) end
  M.push(0, 1, pid, off)
end

local function execAct(pd, a)
  if a == "run" then tab, fI, lP = 1, 1, 0
  elseif a == "vw" then vEd = 0
  elseif a == "tog" then
    M.send(pd.running and 0x21 or 0x20, 0, 0, pd.running and "Pause Practice" or "Start Practice", nil, true, false)
  elseif a == "clr" then
    local t = getTime()
    if t < clrU then clrU = 0; M.send(0x23, 0, 0, "Cleared Laps", nil, true, false)
    else clrU = t + 220; M.toast("Press CLEAR again!", 220) end
  elseif a == "wifi" then nP = "OPEN_WIFI"
  elseif a == "retry" then S.offTry = not S.offTry; if S.offTry then lP = 0 end
  elseif a == "err_ok" then S.err, fI = nil, 1
  elseif type(a) == "number" and a >= 100 then
    local p = pd.pCache[a - 100]
    if p then nP = { page = "mpd_laps", opts = { slot = p.slot, name = p.name } } end
  elseif type(a) == "table" then nP = a end
end

local function drawUI(pd, now)
  btns = {}; lcd.clear()
  local off = M.offline(now)
  local ov = off or S.err ~= nil or S.lockMd
  local sf = fI; if ov then fI, vEd = 0, nil end
  if tab == 0 then
    M.hdr(now, "PRACTICE DIR", pd.running and "LIVE" or (pd.paused and "PAUSED" or "IDLE"))
    local rows = {
      { "Current View", nil,                 "vw" },
      { "Track",      pd.minLap .. "s",      { page = "mpd_trk" } },
      { "Pilots",     pd.pTot .. " IN",      { page = "mpd_pil", opts = { tab = 3 } } },
      { "Run",        pd.running and "LIVE" or (pd.paused and "PAUSE" or "IDLE"), "run" },
      { "Laps",       pd.totLaps .. "L",     { page = "mpd_laps" } },
      { "Review",     "RSSI",                { page = "mpd_laps", opts = { rev = true } } },
      { "Signals",    "LIVE",                { page = "m_spec", opts = { isRace = false, retPage = "mpd_run" } } },
      { "Profile",    M.clip(S.myName, 8),   { page = "mpd_pil", opts = { tab = 6 } } },
      { "Settings",   S.mList and "LIST" or "CAR", { page = "mpd_pil", opts = { tab = 7 } } },
    }
    local vis, nR = 5, #rows
    pd.menuSc = mx(0, mn(mx(0, nR - vis), pd.menuSc or 0))
    local rw = (nR > vis) and (LW - 4) or LW
    for i = 1, mn(vis, nR - pd.menuSc) do
      local idx, y = pd.menuSc + i, 12 + (i - 1) * 10
      if addBtn(rows[idx][3], { menuSc = true, pos = i, vis = vis, n = nR }) then M.chev(2, y + 4) end
      lcd.drawText(6, y + 1, rows[idx][1], SML)
      if rows[idx][3] == "vw" then M.dotBox(rw - 35, y - 1, 34, 10, vEd == 1 and "PILOT" or "DIR", vEd ~= nil)
      else lcd.drawText(rw - 2, y + 1, rows[idx][2], SML + RGT) end
    end
    M.scroll(12, 50, pd.menuSc, vis, nR)
  elseif tab == 1 then
    local clk = string.format("%02d:%02d", mf(pd.clockSec / 60), pd.clockSec % 60)
    M.hdr(now, pd.running and "RUN (LIVE)" or (pd.paused and "RUN (PAUSED)" or "RUN (IDLE)"), clk)
    local tot = pd.pTot or 0
    pd.pSc = mx(0, mn(mx(0, tot - 4), pd.pSc or 0))
    local rw = (tot > 4) and (LW - 4) or LW
    if tot == 0 then lcd.drawText(mf(LW / 2), 28, pd.seen and "No pilots checked in" or M.hdr(now, true), SML + CTR)
    else
      for i = 1, mn(4, tot - pd.pSc) do
        local idx = pd.pSc + i - 1; local p, y = pd.pCache[idx], 12 + (i - 1) * 10
        local foc = addBtn(p and (100 + idx) or nil, { lst = "p", pos = i, vis = 4, n = tot })
        if foc then lcd.drawFilledRectangle(0, y, rw, 9, FRC) end
        local fl = SML + (foc and INV or 0)
        if p then
          local tm = (p.lastCs and p.lastCs > 0) and string.format("%.2f", p.lastCs / 100.0) or "--"
          local rTxt = "L" .. p.laps .. " " .. tm
          lcd.drawText(2, y + 1, p.ch .. " " .. M.clip(p.name, mx(8, mf((rw - 22) / 5) - #rTxt)), fl)
          lcd.drawText(rw - 2, y + 1, rTxt, fl + RGT)
        else lcd.drawText(2, y + 1, M.hdr(now, true), fl) end
      end
      M.scroll(12, 40, pd.pSc, 4, tot)
    end
    M.softkeys(addBtn, pd.running and "PAUSE" or (pd.paused and "RESUME" or "START"), "tog", "CLEAR", "clr")
  end
  if ov then
    fI, btns = sf, {}
    if off then
      if fI < 1 or fI > 2 then fI = 1 end
      M.drawModal(addBtn, now, "wifi", "retry")
    elseif S.err then
      fI = 1; M.frame(4, 11, LW - 10, 49, S.err.title); lcd.drawText(8, 22, M.clip(S.err.msg or "", 19), SML)
      drawBtn(8, 45, LW - 18, 11, "DISMISS", "err_ok")
    end
  end
end

local function handleEvent(pd, evk)
  local off = M.offline(getTime())
  if off or S.err then
    if evk == EEX then if off then return true end; S.err, fI = nil, 1
    elseif S.err and evk == EEN then S.err, fI = nil, 1
    elseif evk == ENX and fI < #btns then fI = fI + 1
    elseif evk == EPR and fI > 1 then fI = fI - 1
    elseif evk == EEN then local b = btns[fI > 0 and fI or 1]; if b and b.act then execAct(pd, b.act) end end
    return false
  end
  if tab == 0 and vEd ~= nil then
    if evk == EEX then vEd = nil
    elseif evk == ENX or evk == EPR then vEd = 1 - vEd
    elseif evk == EEN then local s = vEd == 1; vEd = nil; if s then nP = "SWITCH_TO_PILOT" end end
    return false
  end
  if evk == EEX then
    if tab > 0 then
      if not S.mList then nP = { page = "m_car" } else tab, fI, lP = 0, 1, 0 end
      return false
    end
    nP = "BACK_TO_EVENTS"; return false
  end
  local n = #btns; if n == 0 then return false end
  local cur = btns[fI]
  if evk == ENX then
    if cur and cur.menuSc and cur.pos == cur.vis and (pd.menuSc + cur.vis) < cur.n then pd.menuSc = pd.menuSc + 1
    elseif cur and cur.lst == "p" and cur.pos == 4 and pd.pSc + 4 < cur.n then pd.pSc, lP = pd.pSc + 1, 0
    elseif fI < n then fI = fI + 1 end
  elseif evk == EPR then
    if cur and cur.menuSc and cur.pos == 1 and pd.menuSc > 0 then pd.menuSc = pd.menuSc - 1
    elseif cur and cur.lst == "p" and cur.pos == 1 and pd.pSc > 0 then pd.pSc, lP = pd.pSc - 1, 0
    elseif fI > 1 then fI = fI - 1 end
  elseif evk == EEN then local b = btns[fI > 0 and fI or 1]; if b and b.act then execAct(pd, b.act) end end
  return false
end

return {
  init = function(opts)
    ensurePD(); tab, fI, lP, vEd, nP, S.app = (opts and opts.tab) or 0, 1, 0, nil, nil, "pd"
  end,
  run = function(event)
    if event == nil then return 2 end
    local pd, now = ensurePD(), getTime()
    poll(pd, now)
    if event ~= 0 and handleEvent(pd, event) then return 1 end
    if nP then local r = nP; nP = nil; return r end
    drawUI(pd, now)
    if fI > #btns and #btns > 0 then fI = 1 end
    return 0
  end,
}
