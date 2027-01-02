-- SlapRF Unified Onboarding Shell (480x272 Color Touch, EdgeTX 2.10+)
-- Shared Splash -> Step 1 Wi-Fi -> Step 2 Pilot Profile (+ Not Me subpage) -> Step 3 Auto-Role Event Picker
-- Hands off to pp_color / rp_color / pd_color / rd_color with zero splash replay.

local _P, _N = ...
if not _P then
  local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_prim.lua", "bt")
  if fn then _P = fn() end
end
if not _N then
  local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_net.lua", "bt")
  if fn then _N = fn() end
end

local CRSF_READ  = 0x2D
local CRSF_WRITE = 0x2D
local BP_ADDR    = 0xCE
local RADIO_ADDR = 0xEA

local PAGE_BP_WIFI      = 0x0F
local PAGE_BP_LINK      = 0x10
local PAGE_CLAIM_UID    = 0x1A
local PAGE_DIR_SESSIONS = 0x1C
local PAGE_ERROR        = 0x1E

local CMD_POLL             = 0x01
local CMD_BP_WIFI_SCAN     = 0x02
local CMD_BP_WIFI_JOIN_IDX = 0x03
local CMD_BP_WIFI_SET_SSID = 0x04
local CMD_BP_WIFI_JOIN_MAN = 0x05
local CMD_BP_WIFI_FORGET   = 0x06
local CMD_BP_SET_AUTH      = 0x07
local CMD_BP_SET_SERVER_IP = 0x08
local CMD_BP_WIFI_RECALL   = 0x09
local CMD_BP_SET_PHRASE    = 0x0C
local CMD_BP_STOP_AP       = 0x0D
local CMD_BP_START_AP      = 0x0E

local CMD_DIR_SELECT_RACE  = 0x31
local CMD_DIR_SELECT_PRAC  = 0x33
local CMD_PILOT_CLAIM      = 0x40
local CMD_PILOT_CREATE     = 0x4A
local CMD_PILOT_FILTER     = 0x4D
local CMD_PILOT_JOIN_EVENT = 0x4E

local SPLASH_TICKS = 110
local splashDone = false
local bootTick = 0
local step = 2 -- 2 = Pilot Profile, 3 = Select Event (Step 1 is wifiMgr.open)
local pendingLaunch = nil
local reentry = nil

local focusIdx = 0
local listActive = nil
local listRefocus = nil
local listEnterFocus = false
local uiDirty = true
local lastDrawTick = -100
local lastPollTick = 0
local lastServerTick = 0
local lastBpTick = 0
local hasEverConnected = false
local discoveryAckPending = false
local bpWifiState = 0
local bpIp = "0.0.0.0"
local bpSsid = ""
local bpMdns = ""
local bpFlags = 0
local bpServerIp = ""
local bpServerPort = 8090
local bpAckSeq = 0
local bpTxRetry = nil
local txRetry = nil
local nextSeq = 1
local lastErrSeq = 0
local errModal = nil
local modal = nil
local toastMsg = ""
local toastUntil = 0

local kbMode = nil
local kbText = ""
local kbLayer = 1

local wifiMgr = {
  open = false, startup = false, offset = 0, total = 0, savedCount = 0,
  scanning = false, savedView = false, connecting = false, serverKnown = false,
  autoClose = false, joinPhase = 0, joinSsid = "", connectedUntilTick = 0, pollAlt = 0,
  selIdx = 0, selSsid = "", selSaved = false,
  rows = {
    { present=false, secured=false, saved=false, connected=false, connecting=false, rssi=0, ssid="" },
    { present=false, secured=false, saved=false, connected=false, connecting=false, rssi=0, ssid="" },
  },
}

local st = {
  seen = false,
  isDirector = false,
  uidBound = false,
  hasActiveEvent = false,
  mySlot = 0,
  myName = "",
  pickingPilot = false,
  -- Claim list
  claimTotal = 0,
  claimScroll = 0,
  claimFilter = "",
  claimCache = {},
  claimRowFirstBtn = 0,
  claimRowLastBtn = 0,
  -- Event list (Director) / single active event (Pilot)
  evTotal = 0,
  evScroll = 0,
  evCache = {},
  evRowFirstBtn = 0,
  evRowLastBtn = 0,
  -- Explicit user-triggered ELRS Bind UID sync state
  elrsUidSynced = true, -- defaults true for older/sim backpacks; cleared if PAGE_BP_LINK reports bit7=0
  elrsSyncAckPending = false,
  elrsSyncPhase = 0, -- 0=idle, 1=scanning 0x2C for "Bind", 2=waiting 300ms to cancel Bind
  elrsScanIdx = 1,
  elrsBindId = 0,
  elrsSyncTick = 0,
  elrsNextScanTick = 0,
  elrs4GotUid = false,
  elrs4ProbeCnt = 0,
  elrs4NextTick = 0,
}

local buttons = {}

local C_BG, C_SURF, C_SURF2, C_SURF3, C_BORDER, C_BORD_HI, C_TEXT, C_TEXT2, C_MUTED
local C_DIS_BG, C_DIS_BORD, C_DIS_TEXT
local C_ACCENT, C_ACC_BG, C_ACC_BORD
local C_GOOD, C_GOOD_BG, C_GOOD_BORD
local C_PAUSE, C_PAUSE_BG, C_PAUSE_BORD
local C_WARN, C_WARN_BG, C_ACT_SEC, C_BORD_SEC
local C_BAD, C_BAD_BG, C_BAD_BORD

local FH_TIN = 9
local FH_SML = 16
local FH_STD = 20

local function initColors()
  local R = lcd.RGB
  if not R then return end
  C_BG        = R(8, 8, 10)
  C_SURF      = R(16, 16, 18)
  C_SURF2     = R(32, 32, 35)
  C_SURF3     = R(40, 40, 43)
  C_BORDER    = R(48, 48, 52)
  C_BORD_HI   = R(80, 80, 85)
  C_TEXT      = R(243, 246, 250)
  C_TEXT2     = R(182, 192, 206)
  C_MUTED     = R(120, 122, 126)
  C_DIS_BG    = R(16, 16, 18)
  C_DIS_BORD  = R(32, 32, 35)
  C_DIS_TEXT  = R(72, 74, 78)
  C_ACCENT    = R(212, 255, 58)
  C_ACC_BG    = R(38, 48, 22)
  C_ACC_BORD  = R(120, 150, 34)
  C_GOOD      = R(52, 211, 153)
  C_GOOD_BG   = R(18, 42, 34)
  C_GOOD_BORD = R(32, 118, 86)
  C_PAUSE     = R(165, 180, 252)
  C_PAUSE_BG  = R(28, 30, 52)
  C_PAUSE_BORD = R(78, 84, 148)
  C_WARN      = R(251, 191, 36)
  C_WARN_BG   = R(46, 35, 16)
  C_ACT_SEC   = R(32, 32, 35)
  C_BORD_SEC  = R(80, 80, 85)
  C_BAD       = R(255, 82, 82)
  C_BAD_BG    = R(48, 20, 22)
  C_BAD_BORD  = R(132, 46, 52)
end

local function vcenter(y, h, fh) return y + math.floor((h - fh) / 2) end
local function clipStr(s, maxLen)
  if not s then return "" end
  if #s <= maxLen then return s end
  return string.sub(s, 1, maxLen)
end
local function readAscii(d, startIdx, len)
  local chars = {}
  for i = 0, len - 1 do
    local b = d[startIdx + i] or 0
    if b == 0 then break end
    if b >= 32 and b <= 126 then chars[#chars + 1] = string.char(b) end
  end
  local s = table.concat(chars)
  return s ~= "" and s or ""
end

local function setToast(msg, ticks)
  toastMsg = msg or ""
  toastUntil = getTime() + (ticks or 160)
  wifiMgr.wasToastOn = (toastMsg ~= "")
  uiDirty = true
end

local function showErrorModal(title, msg, sev)
  errModal = { title = title or "ERROR", msg = msg or "Action failed", sev = sev or 2 }
  focusIdx = 0
  uiDirty = true
end

local function splitModalLines(msg, maxChars)
  if not msg or #msg <= maxChars then return msg or "", "" end
  local cut = maxChars
  for i = maxChars, math.max(1, maxChars - 14), -1 do
    if string.sub(msg, i, i) == " " then cut = i; break end
  end
  return string.gsub(string.sub(msg, 1, cut), "%s+$", ""), clipStr(string.gsub(string.sub(msg, cut + 1), "^%s+", ""), maxChars)
end

local function drawBox(x, y, w, h, bg, bord, r, outerBg) return _P.drawBox(x, y, w, h, bg, bord, r, outerBg, C_BG) end
local drawChevron = _P.drawChevron
local drawBtnIcon = _P.drawBtnIcon
local measureTextW = _P.measureTextW
local drawDotsText = _P.drawDotsText

local function btnTextFlags(fg, smallFont)
  if smallFont then return fg + CENTER + SMLSIZE end
  return fg + CENTER + BOLD
end

local function addBtn(x, y, w, h, lbl, bg, fg, bord, fn, hitKey, smallFont, radius, outerBg)
  local idx = #buttons + 1
  local rad = radius or (h < 34 and 5 or 8)
  local fh = smallFont and FH_SML or FH_STD
  local tx, ty, tfl = x + math.floor(w / 2), vcenter(y, h, fh), btnTextFlags(fg, smallFont)
  local defBord = bord or C_BORD_HI
  local function paint(foc)
    drawBox(x, y, w, h, bg, foc and C_ACCENT or defBord, rad, outerBg)
    lcd.drawText(tx, ty, lbl, tfl)
  end
  buttons[idx] = { x=x, y=y, w=w, h=h, label=lbl, target=hitKey or lbl, action=fn, repaint=paint }
  paint(focusIdx == idx)
end

local function addNavBtn(x, y, w, h, lbl, chevDir, bg, fg, bord, fn, hitKey, smallFont, radius, outerBg)
  local idx = #buttons + 1
  local rad = radius or (h < 34 and 5 or 8)
  local defBord = bord or C_BORD_HI
  local cy = y + math.floor(h / 2)
  local function paint(foc)
    drawBox(x, y, w, h, bg, foc and C_ACCENT or defBord, rad, outerBg)
    if lbl == "" then
      drawChevron(x + math.floor(w / 2), cy, chevDir, 5, fg)
    else
      local fh = smallFont and FH_SML or FH_STD
      local shift = (chevDir < 0) and 6 or -6
      lcd.drawText(x + math.floor(w / 2) + shift, vcenter(y, h, fh), lbl, btnTextFlags(fg, smallFont))
      drawChevron((chevDir < 0) and (x + 11) or (x + w - 12), cy, chevDir, smallFont and 4 or 5, fg)
    end
  end
  buttons[idx] = { x=x, y=y, w=w, h=h, label=lbl ~= "" and lbl or (hitKey or "NAV"), target=hitKey or lbl, action=fn, repaint=paint }
  if lbl == "" and chevDir < 0 then buttons[idx].isBack = true end
  paint(focusIdx == idx)
end

local function addIconBtn(x, y, w, h, lbl, iconKind, iconCol, bg, fg, bord, fn, hitKey, smallFont, radius, outerBg)
  local idx = #buttons + 1
  local rad = radius or (h < 34 and 5 or 8)
  local fh = smallFont and FH_SML or FH_STD
  local defBord = bord or C_BORD_HI
  local hasIcon = (iconKind and iconKind ~= "")
  local szFl = smallFont and SMLSIZE or BOLD
  local isLg = (h >= 38)
  local iconW = isLg and 16 or 11
  local gap = 10
  local startX = hasIcon and math.max(x + 6, x + math.floor((w - (iconW + gap + measureTextW(lbl, szFl, smallFont))) / 2)) or 0
  local function paint(foc)
    drawBox(x, y, w, h, bg, foc and C_ACCENT or defBord, rad, outerBg)
    if hasIcon then
      local iCol = iconCol or fg
      if (iCol == C_ACCENT or iCol == C_BAD) and not foc then iCol = C_TEXT2 end
      drawBtnIcon(startX + math.floor(iconW / 2), y + math.floor(h / 2), iconKind, iCol, bg, isLg)
      lcd.drawText(startX + iconW + gap, vcenter(y, h, fh), lbl, fg + szFl)
    else
      lcd.drawText(x + math.floor(w / 2), vcenter(y, h, fh), lbl, btnTextFlags(fg, smallFont))
    end
  end
  buttons[idx] = { x=x, y=y, w=w, h=h, label=lbl, target=hitKey or lbl, action=fn, repaint=paint }
  paint(focusIdx == idx)
end

local function drawPill(x, y, w, h, txt, fg, bg, bord, outerBg, tiny)
  _P.drawStadiumPill(x, y, w, h, txt, fg, bg, bord, outerBg or C_SURF, false, nil, nil)
end

local function drawDotsPill(x, y, w, h, baseTxt, phase, fg, bg, bord, outerBg)
  _P.drawStadiumPill(x, y, w, h, baseTxt, fg, bg, bord, outerBg or C_SURF, false, nil, phase)
end

local function addPillBtn(x, y, w, h, lbl, bg, fg, bord, fn, hitKey, outerBg, tiny, dotPhase)
  local idx = #buttons + 1
  local defBord = bord or C_BORD_HI
  local outBg = outerBg or C_SURF
  local function paint(foc)
    _P.drawStadiumPill(x, y, w, h, lbl, fg, bg, foc and C_ACCENT or defBord, outBg, foc, nil, dotPhase)
  end
  buttons[idx] = { x=x, y=y, w=w, h=h, label=lbl, target=hitKey or lbl, action=fn, repaint=(dotPhase == nil and paint or nil) }
  paint(focusIdx == idx)
end

local function isLinkOnline(now) return hasEverConnected and ((now - lastServerTick) < 420) end
local function isDiscoveringInitial() return (not hasEverConnected) or discoveryAckPending end
local function isOfflineOverlayActive(now)
  -- The Resuming Session screen shows its own connection checks; never stack the offline
  -- overlay on top of it (that reset jog-wheel focus every frame and froze button selection).
  if reentry and reentry.active then return false end
  if bpWifiState == 2 then return false end
  return hasEverConnected and (not isLinkOnline(now)) and (not wifiMgr.open) and (not kbMode)
end

local function pushCRSF(seq, cmd, a0, a1, extraStr)
  if not crossfireTelemetryPush then return false end
  local nowT = getTime()
  if seq == 0 and cmd == 0x01 and wifiMgr.lastPushTick == nowT then return false end
  local pkt = { BP_ADDR, RADIO_ADDR, 0x53, 0x12, seq, cmd, a0 or 0, a1 or 0 }
  if extraStr and #extraStr > 0 then
    local lim = math.min(#extraStr, 48)
    for i = 1, lim do pkt[#pkt + 1] = string.byte(extraStr, i) end
  end
  local ok = crossfireTelemetryPush(CRSF_WRITE, pkt)
  if ok ~= false then wifiMgr.lastPushTick = nowT end
  return ok ~= false
end

local function sendCmd(cmd, a0, a1, msg, extraStr)
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  txRetry = { seq=seq, cmd=cmd, a0=a0 or 0, a1=a1 or 0, extra=extraStr, sentAt=getTime(), retries=0 }
  pushCRSF(seq, cmd, a0, a1, extraStr)
  if msg and msg ~= "" then setToast(msg, 150) end
end

local function sendBpCmd(cmd, a0, a1, msg, extraStr, a2, silent)
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  bpTxRetry = { seq=seq, cmd=cmd, a0=a0 or 0, a1=a1 or 0, extra=extraStr, sentAt=getTime(), retries=0 }
  pushCRSF(seq, cmd, a0, a1, extraStr)
  if (not silent) and msg and msg ~= "" then setToast(msg, 150) end
end

local function handleAck(ack)
  if ack and ack > 0 then
    if txRetry and txRetry.seq == ack then
      txRetry = nil
      lastPollTick = 0
    end
    if not txRetry and nextSeq == ack then
      nextSeq = (ack % 250) + 1
    end
  end
end

local function openWifiManager(isStartup)
  wifiMgr.open = true
  wifiMgr.startup = (isStartup == true)
  wifiMgr.moreOpen = false
  wifiMgr.srvIpOpen = false
  wifiMgr.portalOpen = false
  wifiMgr.qrOpen = false
  wifiMgr.qrMat = nil
  wifiMgr.autoClose = false
  wifiMgr.savedView = false
  wifiMgr.offset = 0
  wifiMgr.cache = {}
  wifiMgr.listActive = false
  wifiMgr.joinPhase = 0
  kbMode = nil
  listActive = nil
  focusIdx = 0
  sendBpCmd(CMD_BP_WIFI_SCAN, 0, 0, nil, nil, nil, true)
  lastPollTick = 0
  uiDirty = true
end

local function openKeyboard(mode, initial)
  kbMode = mode
  kbText = initial or ""
  kbLayer = (mode == "callsign") and 2 or 1
  _N.resetKb(wifiMgr, mode, kbText)
  wifiMgr.awaitingPass = false
  wifiMgr.swallowTouchEnd = false
  focusIdx = 0
  uiDirty = true
end

local function selectWifiRow(slotPos, editPass)
  local r = wifiMgr.rows[slotPos]
  if not r or not r.present or r.ssid == "" then return end
  local absIdx = (r.bpIdx ~= nil) and r.bpIdx or (wifiMgr.offset + (slotPos - 1))
  wifiMgr.selIdx = absIdx
  wifiMgr.selSsid = r.ssid
  wifiMgr.selSaved = r.saved
  if not editPass and r.connected then
    local wasStartup = wifiMgr.startup
    wifiMgr.open = false
    wifiMgr.startup = false
    wifiMgr.autoClose = false
    wifiMgr.joinPhase = 0
    wifiMgr.listActive = false
    if wasStartup then
      step = 2
      st.pickingPilot = false
    end
    focusIdx = 0
    lastPollTick = 0
    uiDirty = true
    return
  end
  if not editPass and not r.secured then
    wifiMgr.joinPhase = 1
    wifiMgr.joinStartTick = getTime()
    wifiMgr.joinSsid = r.ssid
    wifiMgr.connectedUntilTick = 0
    sendBpCmd(CMD_BP_WIFI_JOIN_IDX, absIdx, 2, nil, r.ssid)
  elseif not editPass and r.saved then
    wifiMgr.joinPhase = 1
    wifiMgr.joinStartTick = getTime()
    wifiMgr.joinSsid = r.ssid
    wifiMgr.connectedUntilTick = 0
    sendBpCmd(CMD_BP_WIFI_JOIN_IDX, absIdx, 3, nil, r.ssid)
  else
    openKeyboard("wifi_pass", "")
    if r.saved then
      wifiMgr.awaitingPass = true
      wifiMgr.awaitingUntil = getTime() + 150
      sendBpCmd(CMD_BP_WIFI_RECALL, absIdx, wifiMgr.savedView and 1 or 0, nil, r.ssid, nil, true)
    end
  end
end

local function submitKeyboardInput()
  local trimmed = string.gsub(kbText or "", "^%s*(.-)%s*$", "%1")
  if kbMode == "wifi_ssid" then
    if trimmed == "" then showErrorModal("EMPTY SSID", "Type the 2.4 GHz Wi-Fi name", 1); return end
    wifiMgr.selSsid = trimmed
    sendBpCmd(CMD_BP_WIFI_SET_SSID, 0, 0, nil, trimmed, nil, true)
    openKeyboard("wifi_manual_pass", "")
  elseif kbMode == "wifi_pass" or kbMode == "wifi_manual_pass" then
    local manual = (kbMode == "wifi_manual_pass")
    kbMode = nil
    wifiMgr.joinPhase = 1
    wifiMgr.joinStartTick = getTime()
    wifiMgr.joinSsid = wifiMgr.selSsid
    wifiMgr.connectedUntilTick = 0
    if manual then
      sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, 0, nil, kbText or "")
    else
      local useSaved = (wifiMgr.selSaved and (kbText or "") == "") and 1 or 0
      sendBpCmd(CMD_BP_WIFI_JOIN_IDX, wifiMgr.selIdx or 0, useSaved, nil, kbText or "")
    end
    focusIdx = 0
    uiDirty = true
  elseif kbMode == "server_ip" then
    kbMode = nil
    focusIdx = 0
    if trimmed == "" or string.lower(trimmed) == "auto" then
      bpServerIp = ""
      bpFlags = bit32.band(bpFlags, 0xDF)
      sendBpCmd(CMD_BP_SET_SERVER_IP, 1, 0, "Auto LAN discovery", "")
    else
      bpServerIp = string.match(trimmed, "^([^:]+)") or trimmed
      bpFlags = bit32.bor(bpFlags, 0x20)
      sendBpCmd(CMD_BP_SET_SERVER_IP, 0, 0, "Target -> " .. clipStr(trimmed, 18), trimmed)
    end
  elseif kbMode == "server_auth" then
    kbMode = nil
    focusIdx = 0
    if trimmed == "" then
      sendBpCmd(CMD_BP_SET_AUTH, 1, 0, "Cleared server login", "")
    else
      sendBpCmd(CMD_BP_SET_AUTH, 0, 0, "Authenticating...", trimmed)
    end
  elseif kbMode == "filter" then
    st.claimFilter = trimmed
    st.claimCache = {}
    st.claimScroll = 0
    kbMode = nil
    focusIdx = 0
    sendCmd(CMD_PILOT_FILTER, 0, 0, trimmed ~= "" and ("Filter: " .. clipStr(trimmed, 12)) or "Cleared Filter", trimmed)
    lastPollTick = 0
  elseif kbMode == "elrs_phrase" then
    if trimmed == "" then showErrorModal("EMPTY PHRASE", "Enter your ELRS binding phrase", 1); return end
    kbMode = nil
    focusIdx = 0
    st.elrsUidSynced = true
    st.elrsUidSyncedLocal = true
    st.elrsSyncAckPending = true
    st.seen = false
    sendBpCmd(CMD_BP_SET_PHRASE, 0, 0, "ELRS UID saved", trimmed)
    lastPollTick = 0
  elseif kbMode == "callsign" then
    if trimmed == "" then showErrorModal("EMPTY CALLSIGN", "Type at least 1 character", 1); return end
    kbMode = nil
    st.pickingPilot = false
    st.myName = clipStr(trimmed, 14)
    st.uidBound = true
    st.evCache = {}
    st.seen = false
    step = 2
    listActive = nil
    focusIdx = 0
    sendCmd(CMD_PILOT_CREATE, 0, 0x10, "Paired " .. clipStr(trimmed, 12), trimmed)
    lastPollTick = 0
  end
end

local function isPickingPilot()
  return step == 2 and st.pickingPilot
end

local function nextClaimPollOffset()
  local sc = st.claimScroll or 0
  local tot = st.claimTotal or 0
  for i = sc, math.min(math.max(tot - 1, sc), sc + 4) do
    if not st.claimCache[i] then return 0x80 + bit32.band(math.floor(i / 2) * 2, 0x3F) end
  end
  if sc + 5 < tot then
    local ahead = math.floor((sc + 5) / 2) * 2
    if not st.claimCache[ahead] then return 0x80 + bit32.band(ahead, 0x3F) end
  end
  return 0x80 + bit32.band(math.floor(sc / 2) * 2, 0x3F)
end

local function nextEvPollOffset()
  if step == 3 and st.isDirector and st.detEv and st.detSlot ~= nil then
    return 0x80 + math.min(31, st.detSlot)
  end
  local sc = st.evScroll or 0
  local tot = st.evTotal or 0
  if tot <= 1 then return 0x80 end
  for i = sc, math.min(tot - 1, sc + 2) do
    if not st.evCache[i] then return 0x80 + math.min(31, i) end
  end
  for i = sc + 3, math.min(tot - 1, sc + 5) do
    if not st.evCache[i] then return 0x80 + math.min(31, i) end
  end
  st.evRR = ((st.evRR or 0) + 1) % math.min(3, math.max(1, tot - sc))
  return 0x80 + math.min(31, sc + st.evRR)
end

local function activePageAndOffset()
  if isPickingPilot() then
    return PAGE_CLAIM_UID, nextClaimPollOffset()
  end
  return PAGE_DIR_SESSIONS, nextEvPollOffset()
end

local function parseUnifiedEvents(d)
  if #d < 56 then return end
  local fl = d[5] or 0
  if not bit32.btest(fl, 0x80) then return end
  hasEverConnected = true
  lastServerTick = getTime()
  handleAck(d[9] or 0)
  local pendingPair = txRetry and (txRetry.cmd == CMD_PILOT_CREATE or txRetry.cmd == CMD_PILOT_CLAIM)
  st.seen = true
  st.isDirector     = bit32.btest(fl, 0x01)
  st.authOn         = bit32.btest(fl, 0x20)
  st.claimLock      = bit32.btest(fl, 0x40) or st.authOn
  if st.claimLock and st.pickingPilot then st.pickingPilot = false; focusIdx = 0 end
  if not pendingPair then
    st.uidBound     = bit32.btest(fl, 0x04)
    st.mySlot       = d[6] or 0
  elseif bit32.btest(fl, 0x04) then
    st.uidBound     = true
    st.mySlot       = d[6] or 0
  end
  st.hasActiveEvent = bit32.btest(fl, 0x10)
  local start       = d[8] or 0
  local prevTot     = st.evTotal or 0
  st.evTotal        = d[10] or 0
  if st.evTotal ~= prevTot then st.evCache = {} end
  if bit32.btest(fl, 0x04) then
    local nm = readAscii(d, 11, 8)
    if nm ~= "" and not pendingPair then st.myName = nm end
    local c332 = d[56] or 0
    if c332 > 0 and lcd.RGB then
      st.myColor = lcd.RGB(
        math.min(255, bit32.band(c332, 0xE0) + 16),
        math.min(255, bit32.lshift(bit32.band(c332, 0x1C), 3) + 16),
        math.min(255, bit32.lshift(bit32.band(c332, 0x03), 6) + 32)
      )
    end
  elseif (d[17] or 0) == 0x55 then
    st.radioUid = string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[11] or 0, d[12] or 0, d[13] or 0, d[14] or 0, d[15] or 0, d[16] or 0)
  end
  local base = 19
  local idx1 = d[base] or 0
  if idx1 > 0 then
    local rf = d[base + 1] or 0
    local ev = {
      idx1       = idx1,
      selected   = bit32.btest(rf, 0x01),
      active     = bit32.btest(rf, 0x02),
      paused     = bit32.btest(rf, 0x04),
      done       = bit32.btest(rf, 0x08),
      generated  = bit32.btest(rf, 0x10),
      isPractice = bit32.btest(rf, 0x20),
      otherAct   = bit32.btest(rf, 0x40),
      metric     = (d[base + 2] or 0) + (d[base + 3] or 0) * 256,
      pilots     = d[base + 4] or 0,
      name       = readAscii(d, base + 5, 32),
    }
    st.evCache[start] = ev
    if st.detEv and st.detEv.isPractice == ev.isPractice and st.detEv.idx1 == idx1 then
      st.detEv = ev
    end
  end
  uiDirty = true
end

local function parseClaimPage(d)
  if #d < 55 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  local isWide = bit32.btest(d[8] or 0, 0x40)
  local stride = isWide and 22 or 9
  local nameLen = isWide and 20 or 7
  local maxCnt = isWide and 2 or 5
  local cnt = math.min(maxCnt, d[5] or 0)
  local respOff = d[6] or 0
  local prevTot = st.claimTotal or 0
  st.claimTotal = d[7] or 0
  if st.claimTotal ~= prevTot then st.claimCache = {} end
  handleAck(d[9] or 0)
  for i = 1, cnt do
    local base = 11 + (i - 1) * stride
    local slot = d[base] or 0
    local nm = readAscii(d, base + 2, nameLen)
    if slot > 0 and nm ~= "" then
      st.claimCache[respOff + i - 1] = { slot = slot, name = nm }
    end
  end
  uiDirty = true
end

local function handleBpAck(ack)
  if ack and ack > 0 then
    bpAckSeq = ack
    if bpTxRetry and bpTxRetry.seq == ack then bpTxRetry = nil end
  end
end

local function parseBackpackStatus(d)
  if #d < 12 then return end
  local now = getTime()
  lastBpTick = now
  local prevWifiState = bpWifiState
  bpWifiState = d[5] or 0
  if prevWifiState == 2 and bpWifiState ~= 2 then focusIdx = 0 end
  bpIp = string.format("%d.%d.%d.%d", d[7] or 0, d[8] or 0, d[9] or 0, d[10] or 0)
  local pendIpSet = false
  if #d >= 16 then
    handleBpAck(d[12] or 0)
    pendIpSet = (bpTxRetry ~= nil and bpTxRetry.cmd == CMD_BP_SET_SERVER_IP)
    local nextFlags = d[11] or 0
    if pendIpSet then
      nextFlags = bit32.bor(bit32.band(nextFlags, 0xDF), bit32.band(bpFlags, 0x20))
    end
    bpFlags = nextFlags
    if bit32.btest(bpFlags, 0x80) then
      st.elrsUidSynced = true
    elseif (not st.elrsUidSyncedLocal) and (not st.uidBound) then
      st.elrsUidSynced = false
    end
    local s = readAscii(d, 15, math.min(18, #d - 14))
    bpSsid = (s ~= "---") and s or ""
    if bpWifiState == 1 and bit32.btest(bpFlags, 0x01) then
      wifiMgr.serverKnown = true
    end
  end
  if #d >= 38 and not pendIpSet then
    local sip = string.format("%d.%d.%d.%d", d[33] or 0, d[34] or 0, d[35] or 0, d[36] or 0)
    bpServerIp = (sip ~= "0.0.0.0") and sip or ""
    local sp = (d[37] or 0) + (d[38] or 0) * 256
    if sp > 0 then bpServerPort = sp end
  end
  if #d >= 45 and (d[45] or 0) == 0x55 then
    st.radioUid = string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[39] or 0, d[40] or 0, d[41] or 0, d[42] or 0, d[43] or 0, d[44] or 0)
  end
  if crossfireTelemetryPush and (not st.elrs4GotUid) and (st.elrs4ProbeCnt or 0) < 4 and now >= (st.elrs4NextTick or 0) then
    st.elrs4ProbeCnt = (st.elrs4ProbeCnt or 0) + 1
    st.elrs4NextTick = now + 50
    -- Official ExpressLRS 4.1+ passive UID read (MSP_ELRS_RXTX_CONFIG 0x2D subcmd UID 0x00) without entering Bind mode
    crossfireTelemetryPush(0x7A, { 0xEE, 0xEA, 0x30, 0x01, 0x2D, 0x00, 0x2C })
  end
  if #d >= 46 and bit32.btest(d[46] or 0, 0x01) then
    st.webSyncRequested = true
  end
  if #d >= 49 and (d[49] or 0) == 0xA5 then
    bpMdns = string.format("slaprf-link-%02x%02x.local", d[47] or 0, d[48] or 0)
  end
  if (not reentry) and (not hasEverConnected) and (not wifiMgr.open) and (not kbMode)
    and not bit32.btest(bpFlags, 0x10)
    and ((bpWifiState == 0 and bpSsid == "" and not wifiMgr.connecting) or bpWifiState == 3) then
    openWifiManager(true)
    return
  end
  if wifiMgr.open and wifiMgr.joinPhase == 1 then
    if bpWifiState == 3 and (now - (wifiMgr.joinStartTick or 0)) >= 150 then
      wifiMgr.joinPhase = 0
      showErrorModal("WI-FI FAILED", "Wrong password or unreachable AP", 2)
    elseif bpWifiState == 1 and (now - (wifiMgr.joinStartTick or 0)) >= 120 then
      wifiMgr.joinPhase = 2
      focusIdx = 0
    end
  end
  uiDirty = true
end

local function parseBackpackWifiList(d)
  if #d < 54 then return end
  local now = getTime()
  lastBpTick = now
  local prevWifiState = bpWifiState
  bpWifiState = d[5] or 0
  if prevWifiState == 2 and bpWifiState ~= 2 then focusIdx = 0 end
  local fl = d[6] or 0
  wifiMgr.serverKnown = bit32.btest(fl, 0x01)
  wifiMgr.scanning    = bit32.btest(fl, 0x02)
  wifiMgr.savedView   = bit32.btest(fl, 0x04)
  wifiMgr.connecting  = bit32.btest(fl, 0x08)
  handleBpAck(d[7] or 0)
  local respOff = d[8] or 0
  local newTotal = d[9] or 0
  wifiMgr.savedCount = d[10] or 0
  local incoming = {}
  for s = 1, 2 do
    local base = 11 + (s - 1) * 22
    local rf = d[base] or 0
    local pres = bit32.btest(rf, 0x01)
    local nm = readAscii(d, base + 2, 20)
    local ssid = (pres and nm ~= "---") and nm or ""
    local conn = bit32.btest(rf, 0x08)
    if conn and ssid ~= "" then bpSsid = ssid end
    incoming[s] = {
      present = pres, secured = bit32.btest(rf, 0x02), saved = bit32.btest(rf, 0x04),
      connected = conn, connecting = bit32.btest(rf, 0x10),
      rssi = d[base + 1] or 0, ssid = ssid,
    }
  end
  _N.mergeWifiPage(wifiMgr, respOff, newTotal, wifiMgr.savedView, incoming)
  if wifiMgr.open and wifiMgr.joinPhase == 1 then
    if bpWifiState == 3 and (now - (wifiMgr.joinStartTick or 0)) >= 150 then
      wifiMgr.joinPhase = 0
      showErrorModal("WI-FI FAILED", "Wrong password or unreachable AP", 2)
    elseif bpWifiState == 1 and (now - (wifiMgr.joinStartTick or 0)) >= 120 then
      wifiMgr.joinPhase = 2
      focusIdx = 0
    end
  end
  uiDirty = true
end

local function parseErrorPage(d)
  if #d < 24 then return end
  local seq = d[5] or 0
  local sev = d[6] or 2
  local wasClaim = txRetry and (txRetry.cmd == CMD_PILOT_CLAIM or txRetry.cmd == CMD_PILOT_CREATE)
  handleAck(d[9] or 0)
  if wasClaim and step == 3 then
    step = 2
    st.uidBound = false
    focusIdx = 0
  end
  if seq ~= 0 and seq == lastErrSeq then return end
  lastErrSeq = seq
  showErrorModal(readAscii(d, 10, 12), readAscii(d, 22, 35), sev)
end

local function startElrsUidSync()
  if not crossfireTelemetryPush then return end
  st.elrsSyncPhase = 1
  st.elrsScanIdx = 1
  st.elrsScanDir = 1
  st.elrsScanLimit = 48
  st.elrsBindId = 0
  st.elrsSyncTick = getTime()
  st.elrsNextScanTick = 0
  setToast("Syncing UID from ELRS TX...", 250)
  -- Query ExpressLRS 4.1+ passive MSP_ELRS_RXTX_CONFIG::UID (0x7A) first; also start 3.x CRSF 0x28/0x2C discovery
  crossfireTelemetryPush(0x7A, { 0xEE, 0xEA, 0x30, 0x01, 0x2D, 0x00, 0x2C })
  crossfireTelemetryPush(0x28, { 0x00, 0xEA })
  crossfireTelemetryPush(0x2C, { 0xEE, 0xEA, 1, 0 })
  st.elrsScanIdx = 2
  st.elrsNextScanTick = st.elrsSyncTick + 3
  uiDirty = true
end

local function stepElrsUidSync(now)
  if st.webSyncRequested and st.elrsSyncPhase == 0 then
    st.webSyncRequested = false
    startElrsUidSync()
    return
  end
  if st.elrsSyncPhase == 0 or not crossfireTelemetryPush then return end
  if st.elrsSyncPhase == 1 then
    local done = (st.elrsScanDir == -1) and (st.elrsScanIdx < 1) or (st.elrsScanIdx > (st.elrsScanLimit or 48))
    if (now - st.elrsSyncTick) >= 350 or done then
      st.elrsSyncPhase = 0
      setToast("ELRS Bind not found - use Enter Phrase", 220)
      uiDirty = true
      return
    end
    if now >= (st.elrsNextScanTick or 0) then
      crossfireTelemetryPush(0x2C, { 0xEE, 0xEA, st.elrsScanIdx, 0 })
      st.elrsScanIdx = st.elrsScanIdx + (st.elrsScanDir or 1)
      st.elrsNextScanTick = now + 3
    end
  elseif st.elrsSyncPhase == 2 then
    if (now - st.elrsSyncTick) >= 50 then
      if st.elrsBindId > 0 then
        crossfireTelemetryPush(0x2D, { 0xEE, 0xEA, st.elrsBindId, 0x05 }) -- Cancel RF Bind Mode
      end
      st.elrsSyncPhase = 0
      st.elrsBindId = 0
      st.elrsUidSynced = true
      st.elrsUidSyncedLocal = true
      st.elrsSyncAckPending = true
      st.seen = false
      focusIdx = 0
      lastPollTick = 0
      pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
      setToast("ELRS UID synced", 180)
      uiDirty = true
    end
  end
end

local function drainCRSF()
  if not crossfireTelemetryPop then return end
  for _ = 1, 16 do
    local cmd, d = crossfireTelemetryPop()
    if not cmd then break end
    if cmd == 0x7B and d and #d >= 12 and d[1] == 0xEA and d[2] == 0xEE and (d[4] or 0) >= 7 and d[5] == 0x2D and d[6] == 0x00 then
      local u0 = bit32.band(d[7] or 0, 0xFE)
      local u1, u2, u3, u4, u5 = d[8] or 0, d[9] or 0, d[10] or 0, d[11] or 0, d[12] or 0
      local hex12 = string.format("%02X%02X%02X%02X%02X%02X", u0, u1, u2, u3, u4, u5)
      local colUid = string.format("%02X:%02X:%02X:%02X:%02X:%02X", u0, u1, u2, u3, u4, u5)
      st.elrs4GotUid = true
      local manual = (st.elrsSyncPhase or 0) > 0
      local needSave = (not st.elrsUidSynced) or (st.radioUid ~= "" and st.radioUid ~= colUid) or manual
      st.radioUid = colUid
      st.elrsUidSynced = true
      st.elrsUidSyncedLocal = true
      if manual then
        st.elrsSyncPhase = 0
        st.elrsBindId = 0
        st.elrsSyncAckPending = true
        setToast("ELRS UID synced", 180)
      end
      if needSave then
        st.seen = false
        lastPollTick = 0
        sendBpCmd(CMD_BP_SET_PHRASE, 1, 0, nil, hex12, nil, true)
      end
      uiDirty = true
    elseif cmd == 0x29 and st.elrsSyncPhase == 1 and d and #d >= 6 and d[1] == 0xEA and d[2] == 0xEE then
      -- CRSF Device Info from Main ELRS TX: fields_count is d[#d - 1]; scan backwards since "Bind" is near the end!
      local fc = d[#d - 1] or 0
      if fc >= 1 and fc <= 60 then
        st.elrsScanIdx = fc
        st.elrsScanDir = -1
        st.elrsNextScanTick = 0
      end
    elseif cmd == 0x2B and st.elrsSyncPhase == 1 and d and #d >= 8 and d[1] == 0xEA and d[2] == 0xEE then
      local fType = bit32.band(d[6] or 0, 0x7F)
      if fType == 13 then -- CRSF COMMAND
        local chars = {}
        for i = 7, math.min(#d, 22) do
          local b = d[i] or 0
          if b == 0 then break end
          chars[#chars + 1] = string.char(b)
        end
        if string.lower(table.concat(chars)) == "bind" then
          st.elrsBindId = d[3] or 0
          st.elrsSyncPhase = 2
          st.elrsSyncTick = getTime()
          crossfireTelemetryPush(0x2D, { 0xEE, 0xEA, st.elrsBindId, 0x01 }) -- Trigger Bind -> Main ELRS sends MSP_ELRS_BIND (0x0009)
          uiDirty = true
        end
      end
    elseif cmd == CRSF_READ and d and #d >= 4 and d[3] == 0x53 then
      local _preDirty = uiDirty
      local _chg = _P.frameChanged(wifiMgr, d)
      local pg = d[4]
      if pg == PAGE_BP_LINK then parseBackpackStatus(d)
      elseif pg == PAGE_BP_WIFI then parseBackpackWifiList(d)
      elseif pg == 0x0E and #d >= 6 then
        handleBpAck(d[5] or 0)
        local plen = math.min(48, d[6] or 0)
        local chars = {}
        for i = 1, plen do
          local b = d[6 + i] or 0
          if b >= 32 and b <= 126 then chars[#chars + 1] = string.char(b) end
        end
        if kbMode == "wifi_pass" and wifiMgr.awaitingPass then
          kbText = table.concat(chars)
          wifiMgr.kbCursor = #kbText + 1
          wifiMgr.awaitingPass = false
          uiDirty = true
        end
      elseif pg == PAGE_DIR_SESSIONS then parseUnifiedEvents(d)
      elseif pg == PAGE_CLAIM_UID then parseClaimPage(d)
      elseif pg == PAGE_ERROR then parseErrorPage(d)
      elseif pg == _P.PAGE_ADMIN_NOTICE then
        _chg = true
        local nSeq = d[5] or 0
        local nKind = d[6] or 0
        if (d[8] or 0) ~= 0 then handleAck(d[8]) end
        if nKind == 3 or not splashDone or wifiMgr.open then
          if nSeq ~= 0 then pushCRSF(0, _P.CMD_ACK_NOTICE, nSeq, 0) end
          if nKind == 3 then
            step = 2; st.pickingPilot = false; focusIdx = 0; uiDirty = true
          end
        else
          _P.handleAdminNotice(d, {
            readAscii = readAscii, onAck = handleAck,
            sendAck = function(cmd, a0) pushCRSF(0, cmd, a0, 0) end,
            onToast = setToast, onModal = showErrorModal,
            onLogout = function(m) step = 2; st.pickingPilot = false; focusIdx = 0; setToast(m, 220); uiDirty = true end,
          })
        end
      end
      if not _chg then uiDirty = _preDirty end
    end
  end
end

local function getNetCtx()
  if not wifiMgr._ctx then
    wifiMgr._ctx = {
      prim = _P, wifiMgr = wifiMgr,
      C = { BG=C_BG, SURF=C_SURF, SURF2=C_SURF2, SURF3=C_SURF3, ACT_SEC=C_ACT_SEC, BORDER=C_BORDER, BORD_HI=C_BORD_HI, BORD_SEC=C_BORD_SEC, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, ACC_BG=C_ACC_BG, ACC_BORD=C_ACC_BORD, GOOD=C_GOOD, GOOD_BG=C_GOOD_BG, GOOD_BORD=C_GOOD_BORD, WARN=C_WARN, WARN_BG=C_WARN_BG, BAD=C_BAD, BAD_BG=C_BAD_BG, BAD_BORD=C_BAD_BORD, DIS_BG=C_DIS_BG, DIS_BORD=C_DIS_BORD, DIS_TEXT=C_DIS_TEXT },
      drawBox = drawBox, drawPill = drawPill, drawDotsPill = drawDotsPill, clipStr = clipStr,
      addBtn = addBtn, addIconBtn = addIconBtn, addNavBtn = addNavBtn, addPillBtn = addPillBtn,
      CMD_BP_WIFI_SCAN = CMD_BP_WIFI_SCAN, CMD_BP_WIFI_FORGET = CMD_BP_WIFI_FORGET, CMD_BP_STOP_AP = CMD_BP_STOP_AP, CMD_BP_START_AP = CMD_BP_START_AP,
      appTitle = "SlapRF Link", splashBadge = "LINK v0.1.2", splashPillW = 118,
      srvLabel = "3. SlapRF Server", discoverTitle = "DISCOVERING SLAPRF SERVER",
      discoverSub = "Automatic LAN discovery via mDNS (_slaprf._tcp) & UDP :5489",
      discoverFooter = "Opens automatically as soon as SlapRF responds  |  RTN exits",
      getButtons = function() return buttons end,
      getFocus = function() return focusIdx end,
      setFocus = function(v) focusIdx = tonumber(v) or 0 end,
      getKb = function() return { mode=kbMode, text=kbText, layer=kbLayer } end,
      setKbText = function(v) kbText = v end,
      setKbLayer = function(v) kbLayer = v end,
      closeKb = function() kbMode = nil; focusIdx = 0 end,
      openKb = openKeyboard, submitKb = submitKeyboardInput,
      openWifi = openWifiManager, selectWifiRow = selectWifiRow, sendBpCmd = sendBpCmd,
      onWifiStartupDone = function() step = 2; st.pickingPilot = false end,
      isDiscoveryReady = function() return hasEverConnected end,
      onDiscoveryContinue = function() discoveryAckPending = false; focusIdx = 0; uiDirty = true end,
      triggerPoll = function() lastPollTick = 0; uiDirty = true end,
      getNet = function() return { bpWifiState=bpWifiState, bpIp=bpIp, bpSsid=bpSsid, bpMdns=bpMdns, bpFlags=bpFlags, bpServerIp=bpServerIp, bpServerPort=bpServerPort, lastBpTick=lastBpTick, toastMsg=toastMsg, toastUntil=toastUntil, bootTick=bootTick, splashTicks=SPLASH_TICKS } end,
      getKbMeta = function(m)
        if m == "filter" then
          return { maxLen=12, title="Find Existing Pilot", pill="SEARCH", placeholder="Type part of your callsign...", submit="SEARCH", footer="Tap keys or roll wheel  |  RTN cancels" }
        elseif m == "elrs_phrase" then
          return { maxLen=32, title="ELRS Binding Phrase", pill="ELRS UID", placeholder="Enter your ELRS binding phrase...", submit="SAVE PHRASE", footer="Hashed locally to your 6-byte ELRS UID" }
        elseif m == "callsign" then
          return { maxLen=12, title="Create Pilot Profile", pill="NEW PILOT", placeholder="Enter your pilot callsign...", submit="CREATE PILOT", footer="Creates your profile in SlapRF & pairs this radio" }
        elseif m == "wifi_ssid" then
          return { maxLen=32, title="Hidden 2.4 GHz SSID", pill="2.4GHZ WI-FI", placeholder="Type 2.4 GHz network SSID...", submit="NEXT: PASS", footer="Saved to radio backpack" }
        elseif m == "wifi_pass" or m == "wifi_manual_pass" then
          return { maxLen=48, title="Wi-Fi: "..clipStr(wifiMgr.selSsid, 15), pill="2.4GHZ WI-FI", placeholder="Type Wi-Fi password (blank = open)...", submit="JOIN WI-FI", footer="Saved to radio backpack" }
        elseif m == "server_ip" then
          return { maxLen=36, isSrvIp=true, title="SlapRF Server IP / Host", pill="MANUAL LINK", placeholder="e.g. 192.168.1.50 (blank = auto)...", submit="SAVE TARGET", footer="Leave blank and tap AUTO LAN to restore mDNS/UDP" }
        end
        return { maxLen=44, title="SlapRF Server Login", pill="HTTP 401 AUTH", placeholder="Type password or user:password...", submit="LOGIN", footer="Stored on backpack" }
      end,
    }
  end
  return wifiMgr._ctx
end

local function makeLaunchPayload(tgt, canDir)
  return {
    launch = tgt, mySlot = st.mySlot, myName = st.myName, canDirect = canDir,
    bpMdns = bpMdns, bpIp = bpIp, bpSsid = bpSsid, bpWifiState = bpWifiState, bpServerIp = bpServerIp,
  }
end

local function launchDirectorEvent(row)
  sendCmd(row.isPractice and CMD_DIR_SELECT_PRAC or CMD_DIR_SELECT_RACE, row.idx1, 0x80, "Opening " .. clipStr(row.name, 12))
  pendingLaunch = makeLaunchPayload(row.isPractice and "pd" or "rd", true)
end

local function drawColorUI(now)
  buttons = {}
  if not splashDone then
    _N.drawSplash(getNetCtx(), now)
    return
  end
  local _ovOpen = isOfflineOverlayActive(now) or (errModal ~= nil) or (modal ~= nil)
  local _savedFocus = focusIdx
  if _ovOpen then focusIdx = 0 end

  lcd.drawFilledRectangle(0, 0, LCD_W, 36, C_SURF)
  lcd.drawFilledRectangle(0, 35, LCD_W, 1, C_BORDER)
  lcd.drawFilledRectangle(0, 36, LCD_W, LCD_H - 36, C_BG)

  local function renderOverlay()
    if not _ovOpen then return end
    buttons = {}
    focusIdx = _savedFocus
    lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, C_BG, 4)
    local mx, my, mw, mh = 56, 54, 368, 164
    drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
    if isOfflineOverlayActive(now) then
      lcd.drawText(mx + 16, my + 13, "CONNECTION LOST", C_TEXT + BOLD)
      drawPill(mx + mw - 88, my + 12, 76, 22, "OFFLINE", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
      lcd.drawText(mx + 16, my + 56, "Cannot reach SlapRF server over Wi-Fi.", C_TEXT + SMLSIZE)
      lcd.drawText(mx + 16, my + 76, "Join Wi-Fi or retry connection.", C_TEXT + SMLSIZE)
      if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
      addBtn(mx + 20, my + 114, 158, 36, "JOIN WI-FI", C_SURF2, C_TEXT, C_BORD_HI, function() openWifiManager(true) end, "M_WIFI", true, 6, C_SURF)
      local retrying = now < (wifiMgr.retryUntilTick or 0)
      local rPhase = math.floor(now / 25) % 4
      addBtn(mx + 190, my + 114, 158, 36, retrying and "" or "RETRY NOW", C_SURF2, C_TEXT, C_BORD_HI, function()
        wifiMgr.retryUntilTick = getTime() + 240
        lastPollTick = 0
        uiDirty = true
      end, "M_RETRY", true, 6, C_SURF)
      if retrying then
        drawDotsText(mx + 190 + 79, vcenter(my + 114, 36, FH_SML), "RETRYING", rPhase, C_TEXT, SMLSIZE, true)
      end
    elseif modal then
      lcd.drawText(mx + 16, my + 13, modal.title, C_TEXT + BOLD)
      drawPill(mx + mw - 88, my + 12, 76, 22, modal.badge or "ACTION", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
      lcd.drawText(mx + 16, my + 56, modal.line1 or "", C_TEXT + SMLSIZE)
      lcd.drawText(mx + 16, my + 76, modal.line2 or "", C_TEXT + SMLSIZE)
      if focusIdx < 1 or focusIdx > #modal.items then focusIdx = 1 end
      for i = 1, #modal.items do
        local it = modal.items[i]
        local bx = mx + 16 + (i - 1) * 172
        addBtn(bx, my + 114, 162, 36, it.lbl, i == 1 and C_GOOD_BG or C_SURF2, i == 1 and C_GOOD or C_TEXT, i == 1 and C_GOOD_BORD or C_BORD_HI, function()
          local fn = it.fn
          modal = nil
          focusIdx = 0
          if fn then fn() end
        end, "M_IT_" .. i, true, 6, C_SURF)
      end
    elseif errModal then
      lcd.drawText(mx + 16, my + 13, errModal.title, C_TEXT + BOLD)
      drawPill(mx + mw - 88, my + 12, 76, 22, errModal.sev == 1 and "NOTICE" or "ERROR", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
      local l1, l2 = splitModalLines(errModal.msg, 38)
      lcd.drawText(mx + 16, my + 52, l1, C_TEXT + SMLSIZE)
      if l2 ~= "" then lcd.drawText(mx + 16, my + 74, l2, C_TEXT + SMLSIZE) end
      focusIdx = 1
      addBtn(mx + 16, my + 114, mw - 32, 36, "DISMISS", C_SURF2, C_TEXT, C_BORD_HI, function() errModal = nil; focusIdx = 0; uiDirty = true end, "M_DIS", true, 6, C_SURF)
    end
  end

  if kbMode then
    _N.drawKeyboard(getNetCtx(), now)
    if _ovOpen then focusIdx = _savedFocus end
    renderOverlay()
    return
  end
  if bpWifiState == 2 then
    _N.drawApMode(getNetCtx(), now)
    if _ovOpen then focusIdx = _savedFocus end
    renderOverlay()
    return
  end
  if reentry and reentry.active then
    local TGT_NAMES = { rd = "RACE DIR", pd = "PRAC DIR", rp = "RACE PILOT", pp = "PRAC PILOT" }
    local tgtLbl = TGT_NAMES[reentry.target] or "SLAPRF"
    lcd.drawText(14, vcenter(0, 36, FH_STD), "Resuming Session", C_TEXT + BOLD)
    drawPill(LCD_W - 108, 6, 98, 24, tgtLbl, C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)

    local dots = string.rep(".", (math.floor(now / 25) % 3) + 1)
    local p = reentry.phase or 1
    local ec = reentry.errCode

    local function fitRightText(txt, maxW)
      if not txt or txt == "" then return "" end
      if _P.measureTextW(txt, SMLSIZE, false) <= maxW then return txt end
      local s = txt
      while #s > 1 and _P.measureTextW(s .. "..", SMLSIZE, false) > maxW do
        s = string.sub(s, 1, #s - 1)
      end
      return s .. ".."
    end

    local function drawCheckCard(rowIdx, title, statusTxt, state)
      local ry = 42 + (rowIdx - 1) * 39
      drawBox(8, ry, LCD_W - 16, 34, C_SURF, C_BORDER, 7)
      local icx, icy = 25, ry + 17
      if state == "ok" then
        drawBtnIcon(icx, icy, "check", C_GOOD)
      elseif state == "fail" then
        drawBtnIcon(icx, icy, "close", C_BAD)
      elseif state == "busy" then
        lcd.drawText(icx, vcenter(ry, 34, FH_SML), dots, C_MUTED + CENTER + SMLSIZE)
      else
        lcd.drawText(icx, vcenter(ry, 34, FH_SML), "-", C_MUTED + CENTER + SMLSIZE)
      end
      lcd.drawText(44, vcenter(ry, 34, FH_STD), title, C_TEXT + BOLD)
      local titleEnd = 44 + _P.measureTextW(title, BOLD, true) + 14
      local maxW = math.max(60, (LCD_W - 18) - titleEnd)
      lcd.drawText(LCD_W - 18, vcenter(ry, 34, FH_SML), fitRightText(statusTxt, maxW), ((state == "ok" or state == "fail") and C_TEXT2 or C_MUTED) + RIGHT + SMLSIZE)
    end

    local isCanc = (ec == "cancelled")
    local s1 = (ec == "wifi") and "fail" or ((p > 1) and "ok" or (isCanc and "wait" or "busy"))
    local t1 = (s1 == "ok") and (bpSsid ~= "" and bpSsid or "Connected")
      or ((s1 == "fail") and (reentry.errMsg or "Not connected") or (isCanc and "Cancelled" or ("Checking" .. dots)))
    drawCheckCard(1, "Wi-Fi Connectivity", t1, s1)

    local s2 = (ec == "server") and "fail" or ((p > 2) and "ok" or ((p == 2 and not isCanc) and "busy" or "wait"))
    local srvTxt = (bpServerIp and bpServerIp ~= "" and bpServerIp ~= "0.0.0.0") and bpServerIp
      or ((bpIp and bpIp ~= "" and bpIp ~= "0.0.0.0") and bpIp or "Connected")
    local t2 = (s2 == "ok") and srvTxt
      or ((s2 == "fail") and (reentry.errMsg or "Server unreachable") or ((s2 == "busy") and ("Connecting" .. dots) or (isCanc and p == 2 and "Cancelled" or "Waiting")))
    drawCheckCard(2, "SlapRF Server", t2, s2)

    local profOk = (p > 3) or (p == 3 and ec ~= nil and ec ~= "profile" and not isCanc)
    local s3 = (ec == "profile") and "fail" or (profOk and "ok" or ((p == 3 and not isCanc) and "busy" or "wait"))
    local t3 = (s3 == "ok") and ((st.myName and st.myName ~= "") and st.myName or "Signed in")
      or ((s3 == "fail") and (reentry.errMsg or "Not signed in") or ((s3 == "busy") and ("Verifying" .. dots) or (isCanc and p == 3 and "Cancelled" or "Waiting")))
    drawCheckCard(3, "Pilot Profile", t3, s3)

    local s4 = (ec == "event" or ec == "event_mismatch") and "fail" or ((p > 3) and "ok" or ((p == 3 and not ec) and "busy" or "wait"))
    local evName = (st.evCache and st.evCache[0] and st.evCache[0].name and st.evCache[0].name ~= "") and st.evCache[0].name or "Ready"
    local t4 = (s4 == "ok") and evName
      or ((s4 == "fail") and (reentry.errMsg or "No active event") or ((s4 == "busy") and ("Checking" .. dots) or "Waiting"))
    drawCheckCard(4, "Active Event", t4, s4)

    local by = 200
    if reentry.ready then
      if focusIdx == 0 then focusIdx = 1 end
      addIconBtn(8, by, 226, 40, "RESUME", "arrow", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        local tgt = reentry.target
        reentry = nil
        pendingLaunch = makeLaunchPayload(tgt, st.isDirector or (tgt == "rd" or tgt == "pd"))
      end, "RE_RESUME", true, 7, C_BG)
      addIconBtn(246, by, 226, 40, "FULL WIZARD", "steps", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry = nil; focusIdx = 0; openWifiManager(true)
      end, "RE_WIZ", true, 7, C_BG)
    elseif reentry.retrying then
      if focusIdx == 0 then focusIdx = 2 end
      local leftLbl = (reentry.retryErr == "server") and "CHECK WI-FI" or "WI-FI SETUP"
      addIconBtn(8, by, 226, 40, leftLbl, "pulse", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry = nil; focusIdx = 0; openWifiManager(true)
      end, "RE_WIFI", true, 7, C_BG)
      addIconBtn(246, by, 226, 40, "CANCEL RETRY", "close", C_TEXT2, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry.retrying = false
        reentry.errCode = reentry.retryErr or "wifi"
        reentry.errMsg = reentry.retryErrMsg or ((reentry.errCode == "server") and "Server unreachable" or "Not connected")
        reentry.retryErr = nil
        reentry.retryErrMsg = nil
        focusIdx = 2
        uiDirty = true
      end, "RE_CANCEL_RETRY", true, 7, C_BG)
    elseif not ec then
      if focusIdx == 0 then focusIdx = 1 end
      drawBox(8, by, 226, 40, C_DIS_BG or C_SURF, C_DIS_BORD or C_BORDER, 7, C_BG)
      lcd.drawText(8 + 113, vcenter(by, 40, FH_SML), "RESUME", (C_DIS_TEXT or C_MUTED) + CENTER + SMLSIZE)
      addIconBtn(246, by, 226, 40, "CANCEL", "close", C_TEXT2, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry.errCode = "cancelled"
        reentry.errMsg = "Resume cancelled"
        focusIdx = 2
        uiDirty = true
      end, "RE_CANCEL", true, 7, C_BG)
    elseif ec == "cancelled" then
      if focusIdx == 0 then focusIdx = 2 end
      addIconBtn(8, by, 226, 40, "RETRY", "refresh", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry.errCode = nil
        reentry.errMsg = nil
        reentry.phaseTick = now
        if reentry.phase == 1 and bpWifiState ~= 1 and bpWifiState ~= 2 then
          reentry.lastRoamTick = now
          pushCRSF(0, CMD_BP_WIFI_SCAN, 2, 0)
        end
        lastPollTick = 0
        focusIdx = 1
        uiDirty = true
      end, "RE_RETRY", true, 7, C_BG)
      addIconBtn(246, by, 226, 40, "FULL WIZARD", "steps", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry = nil; focusIdx = 0; openWifiManager(true)
      end, "RE_WIZ", true, 7, C_BG)
    elseif ec == "wifi" then
      if focusIdx == 0 then focusIdx = 1 end
      addIconBtn(8, by, 226, 40, "WI-FI SETUP", "pulse", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry = nil; focusIdx = 0; openWifiManager(true)
      end, "RE_WIFI", true, 7, C_BG)
      addIconBtn(246, by, 226, 40, "RETRY", "refresh", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry.retrying = true; reentry.retryErr = "wifi"; reentry.retryErrMsg = reentry.errMsg
        reentry.phase = 1; reentry.phaseTick = now; reentry.errCode = nil; reentry.errMsg = nil
        if bpWifiState ~= 1 and bpWifiState ~= 2 then
          reentry.lastRoamTick = now
          pushCRSF(0, CMD_BP_WIFI_SCAN, 2, 0)
        end
        lastPollTick = 0; focusIdx = 2; uiDirty = true
      end, "RE_RETRY", true, 7, C_BG)
    elseif ec == "server" then
      if focusIdx == 0 then focusIdx = 1 end
      addIconBtn(8, by, 226, 40, "CHECK WI-FI", "pulse", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry = nil; focusIdx = 0; openWifiManager(true)
      end, "RE_WIFI", true, 7, C_BG)
      addIconBtn(246, by, 226, 40, "RETRY", "refresh", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry.retrying = true; reentry.retryErr = "server"; reentry.retryErrMsg = reentry.errMsg
        reentry.phase = 2; reentry.phaseTick = now; reentry.errCode = nil; reentry.errMsg = nil; lastPollTick = 0; focusIdx = 2; uiDirty = true
      end, "RE_RETRY", true, 7, C_BG)
    elseif ec == "profile" then
      if focusIdx == 0 then focusIdx = 1 end
      addIconBtn(8, by, 226, 40, "SIGN IN / PROFILE", "swap", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry = nil; step = 2; st.pickingPilot = false; focusIdx = 0; lastPollTick = 0
      end, "RE_PROF", true, 7, C_BG)
      addIconBtn(246, by, 226, 40, "FULL WIZARD", "steps", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry = nil; focusIdx = 0; openWifiManager(true)
      end, "RE_WIZ", true, 7, C_BG)
    elseif ec == "event" then
      if focusIdx == 0 then focusIdx = 1 end
      addIconBtn(8, by, 226, 40, "CHOOSE EVENT", "steps", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry = nil; step = 3; focusIdx = 0; lastPollTick = 0
      end, "RE_EV", true, 7, C_BG)
      addIconBtn(246, by, 226, 40, "FULL WIZARD", "steps", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry = nil; focusIdx = 0; openWifiManager(true)
      end, "RE_WIZ", true, 7, C_BG)
    elseif ec == "event_mismatch" then
      if focusIdx == 0 then focusIdx = 1 end
      addIconBtn(8, by, 226, 40, "CHOOSE EVENT", "steps", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        reentry = nil; step = 3; focusIdx = 0; lastPollTick = 0
      end, "RE_EV", true, 7, C_BG)
      addIconBtn(246, by, 226, 40, "RESUME ACTIVE", "arrow", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        local alt = reentry.altTarget
        reentry = nil
        if alt then pendingLaunch = makeLaunchPayload(alt, st.isDirector or (alt == "rd" or alt == "pd")) else step = 3 end
      end, "RE_ALT", true, 7, C_BG)
    end

    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    local footMsg = reentry.ready and "All checks passed  |  Press ENTER to resume or RTN for wizard"
      or (ec and "Select an option above or press RTN for full wizard" or "Fast Re-Entry  |  RTN opens full setup wizard")
    lcd.drawText(12, vcenter(248, 24, FH_SML), footMsg, C_MUTED + SMLSIZE)
    return
  end
  if wifiMgr.open then
    _N.drawWifiManager(getNetCtx(), now)
    if _ovOpen then focusIdx = _savedFocus end
    renderOverlay()
    return
  end
  if isDiscoveringInitial() then
    if not hasEverConnected then discoveryAckPending = true end
    _N.drawDiscovery(getNetCtx(), now)
    if _ovOpen then focusIdx = _savedFocus end
    renderOverlay()
    return
  end

  if step == 2 then
    if isPickingPilot() then
      local fromSignIn = st.uidBound and st.myName ~= ""
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        st.pickingPilot = false
        listActive = nil
        focusIdx = 0
        lastPollTick = 0
      end, "BACK", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Find existing pilot", C_TEXT + BOLD)

      local flt = st.claimFilter or ""
      local fltW = (flt ~= "") and (LCD_W - 86) or (LCD_W - 16)
      local fltIdx = #buttons + 1
      if focusIdx == 0 and listRefocus ~= "claim" then focusIdx = fltIdx end
      local fltDefBord = (flt ~= "") and C_ACC_BORD or C_BORDER
      buttons[fltIdx] = {
        x=8, y=42, w=fltW, h=30, label=flt ~= "" and ("Search: "..flt) or "Search by callsign...", target="FLT",
        action=function() openKeyboard("filter", flt) end,
        repaint=function(foc) _P.repaintBoxBorder(8, 42, fltW, 30, foc and C_ACCENT or fltDefBord, C_BG) end,
      }
      drawBox(8, 42, fltW, 30, C_SURF, (focusIdx == fltIdx) and C_ACCENT or fltDefBord, 6)
      lcd.drawText(16, vcenter(42, 30, FH_SML), flt ~= "" and ("Search: " .. clipStr(flt, 22)) or "Search by callsign...", (flt ~= "" and C_TEXT or C_MUTED) + SMLSIZE)
      if flt ~= "" then
        addBtn(LCD_W - 72, 42, 64, 30, "CLEAR", C_SURF2, C_TEXT2, C_BORDER, function()
          st.claimFilter = ""; st.claimCache = {}; st.claimScroll = 0
          sendCmd(CMD_PILOT_FILTER, 0, 0, "Cleared Filter", ""); lastPollTick = 0
        end, "CLR", true, 6)
      end

      local total = st.claimTotal or 0
      local vis = 5
      local maxSc = math.max(0, total - vis)
      if st.claimScroll > maxSc then st.claimScroll = maxSc end
      local sc = st.claimScroll
      local hasBar = total > vis
      local rowW = hasBar and 452 or (LCD_W - 16)
      local listH = 154
      st.claimRowFirstBtn = 0; st.claimRowLastBtn = 0

      if total == 0 then
        if listActive == "claim" then listActive = nil end
        drawBox(8, 78, LCD_W - 16, listH, C_SURF, C_BORDER, 7)
        lcd.drawText(240, 146, flt ~= "" and ('No match for "'..clipStr(flt, 14)..'" - press RTN to create') or "No unpaired pilots - press RTN to create profile", C_MUTED + CENTER + SMLSIZE)
      else
        local inClaim = (listActive == "claim")
        local boxIdx = 0
        if not inClaim then
          boxIdx = #buttons + 1
        end
        if not inClaim then
          buttons[boxIdx] = {
            x=8, y=78, w=rowW, h=listH, label="PILOT LIST", target="LIST", wheelOnly=true,
            action=function() listActive="claim"; listEnterFocus=true end,
            repaint=function(foc) _P.repaintBoxBorder(8, 78, rowW, listH, foc and C_ACCENT or C_BORDER, C_BG) end,
          }
          if listRefocus == "claim" then listRefocus = nil; focusIdx = boxIdx end
        elseif listRefocus == "claim" then listRefocus = nil end
        local boxFoc = (not inClaim) and (boxIdx > 0) and (focusIdx == boxIdx)
        drawBox(8, 78, rowW, listH, C_SURF, boxFoc and C_ACCENT or C_BORDER, 7)
        for i = 1, math.min(vis, total - sc) do
          local c = st.claimCache[sc + i - 1]
          local ry = 80 + (i - 1) * 30
          local rIdx = #buttons + 1
          if st.claimRowFirstBtn == 0 then st.claimRowFirstBtn = rIdx end
          st.claimRowLastBtn = rIdx
          local picked = c
          local rowTxt = c and _P.clipToPx(c.name, rowW - 56, SMLSIZE, false) or "Loading..."
          local rowCol = (c and C_TEXT or C_MUTED) + SMLSIZE
          local dotCol = (c and c.slot) and _P.pilotColor(c.slot) or nil
          local function paintClaimRow(foc, clearSurf)
            if foc or clearSurf then
              lcd.drawFilledRectangle(9, ry, rowW - 2, 30, foc and C_SURF2 or C_SURF)
            end
            if foc then lcd.drawFilledRectangle(12, ry + 5, 3, 20, C_ACCENT) end
            if dotCol then _P.drawPilotDot(35, ry + 15, dotCol) end
            lcd.drawText(46, vcenter(ry + 1, 28, FH_SML), rowTxt, rowCol)
          end
          buttons[rIdx] = {
            x=10, y=ry+1, w=rowW-4, h=28, label=c and c.name or "Loading...", target="C_"..i,
            isClaimRow=true, rowPos=i, touchOnly=not inClaim, inActiveList=inClaim,
            repaint=function(foc) paintClaimRow(foc, true) end,
            action=function()
              if picked then
                listActive = nil
                st.pickingPilot = false
                st.stagedSlot = picked.slot
                st.stagedName = picked.name
                step = 2
                focusIdx = 0
                uiDirty = true
              end
            end,
          }
          if inClaim and listEnterFocus and i == 1 then listEnterFocus = false; focusIdx = rIdx end
          paintClaimRow(inClaim and focusIdx == rIdx, false)
        end
        if hasBar then
          local bx, by, bw, bh = 467, 80, 4, 150
          lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
          local th = math.max(20, math.floor((bh - 2) * vis / total))
          local ty = by + 1 + math.floor(((bh - 2) - th) * sc / math.max(1, maxSc))
          lcd.drawFilledRectangle(bx, ty, bw, th, C_BORD_HI)
        end
      end
      lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
      lcd.drawText(12, vcenter(248, 24, FH_SML), "Select your callsign to pair  |  RTN returns to Step 2", C_MUTED + SMLSIZE)
    elseif ((not st.elrsUidSynced) and (not st.uidBound)) or st.elrsSyncAckPending then
      -- Step 2a-sync: Required one-time ELRS UID sync (stays on screen after sync until user taps CONTINUE)
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function() st.elrsSyncAckPending = false; openWifiManager(true) end, "BACK_WIFI", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Sync ELRS Radio (2/3)", C_TEXT + BOLD)

      local syncing = (st.elrsSyncPhase or 0) > 0
      local syncedDone = st.elrsSyncAckPending and (not syncing)
      drawBox(8, 46, LCD_W - 16, 120, C_SURF, C_BORD_HI, 8)
      lcd.drawFilledRectangle(16, 56, 3, 100, syncedDone and C_GOOD or (syncing and C_WARN or C_ACCENT))
      lcd.drawText(28, 56, syncedDone and "RADIO SYNC COMPLETE" or "FIRST-TIME RADIO SETUP", C_MUTED + SMLSIZE)
      drawPill(LCD_W - 108, 54, 90, 22, syncedDone and "SYNCED" or (syncing and "SYNCING" or "ELRS UID"), syncedDone and C_GOOD or (syncing and C_WARN or C_TEXT2), syncedDone and C_GOOD_BG or (syncing and C_WARN_BG or C_SURF2), syncedDone and C_GOOD_BORD or (syncing and C_BORD_SEC or C_BORD_HI), C_SURF)
      lcd.drawText(28, 82, syncedDone and "ELRS UID synced" or (syncing and "Reading ELRS UID..." or "Set your ExpressLRS UID"), C_TEXT + MIDSIZE)
      if syncedDone then
        lcd.drawText(28, 118, (st.radioUid and st.radioUid ~= "") and ("Radio UID:  " .. st.radioUid) or "Saved to your radio backpack EEPROM.", C_ACCENT + BOLD)
        lcd.drawText(28, 140, "Press CONTINUE to look up your pilot profile.", C_TEXT2 + SMLSIZE)
      else
        lcd.drawText(28, 118, "Read your binding UID from the radio or enter your", C_TEXT2 + SMLSIZE)
        lcd.drawText(28, 138, "ELRS binding phrase so SlapRF can find your profile.", C_TEXT2 + SMLSIZE)
      end

      if focusIdx == 0 then focusIdx = #buttons + 1 end
      if syncedDone then
        addIconBtn(8, 178, 296, 54, "CONTINUE", "check", C_GOOD, C_GOOD_BG, C_TEXT, C_GOOD_BORD, function()
          st.elrsSyncAckPending = false
          focusIdx = 0
          lastPollTick = 0
          uiDirty = true
        end, "SYNC_CONTINUE", true, 8)
        addIconBtn(312, 178, 160, 54, "RE-SYNC", "swap", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
          st.elrsSyncAckPending = false
          startElrsUidSync()
        end, "SYNC_ELRS", true, 8)
      else
        addIconBtn(8, 178, 228, 54, syncing and "SYNCING..." or "SYNC FROM RADIO", "swap", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
          if not syncing then startElrsUidSync() end
        end, "SYNC_ELRS", true, 8)
        addIconBtn(244, 178, 228, 54, "ENTER PHRASE", "steps", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
          openKeyboard("elrs_phrase", "")
        end, "ENTER_PHRASE", true, 8)
      end

      lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
      lcd.drawText(12, vcenter(248, 24, FH_SML), syncedDone and "ELRS UID saved  |  Press ENTER or tap CONTINUE" or "Step 2: Sync ELRS UID from radio or enter binding phrase", C_MUTED + SMLSIZE)
    elseif (st.stagedSlot and (st.stagedName or "") ~= "") or (st.uidBound and st.myName ~= "") then
      -- Step 2a: ELRS-matched or staged Sign-In
      local isStaged = st.stagedSlot ~= nil and (not st.uidBound or st.stagedSlot ~= st.mySlot)
      local dispName = (st.stagedSlot and st.stagedName and st.stagedName ~= "") and st.stagedName or st.myName
      local dispColor = st.stagedSlot and _P.pilotColor(st.stagedSlot) or (st.myColor or C_GOOD)
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        st.stagedSlot = nil; st.stagedName = nil
        openWifiManager(true)
      end, "BACK_WIFI", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Choose pilot profile (2/3)", C_TEXT + BOLD)

      drawBox(8, 46, LCD_W - 16, 120, C_SURF, C_BORD_HI, 8)
      lcd.drawFilledRectangle(16, 56, 3, 100, dispColor)
      lcd.drawText(28, 56, isStaged and "SELECTED PROFILE" or "RADIO PAIRED  |  WELCOME BACK", C_MUTED + SMLSIZE)
      if st.radioUid and st.radioUid ~= "" then
        drawPill(LCD_W - 196, 54, 178, 22, "UID " .. st.radioUid, C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_SURF)
      else
        drawPill(LCD_W - 108, 54, 90, 22, isStaged and "READY" or "ELRS MATCH", C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_SURF)
      end
      lcd.drawText(28, 84, clipStr(dispName ~= "" and dispName or "Pilot", 20), C_TEXT + MIDSIZE)
      lcd.drawText(28, 124, "Your role and available events load on the next screen", C_TEXT2 + SMLSIZE)

      if focusIdx == 0 then focusIdx = #buttons + 1 end
      addIconBtn(8, 178, 296, 54, "SIGN IN AS " .. string.upper(clipStr(dispName, 9)), "check", C_GOOD, C_GOOD_BG, C_TEXT, C_GOOD_BORD, function()
        if st.stagedSlot and (not st.uidBound or st.stagedSlot ~= st.mySlot) then
          local sSlot = st.stagedSlot
          local sName = dispName
          st.stagedSlot = nil; st.stagedName = nil
          st.mySlot = sSlot
          st.myName = sName
          st.uidBound = true
          st.evCache = {}
          st.seen = false
          sendCmd(CMD_PILOT_CLAIM, sSlot, 0x13, "Signed in as " .. sName)
        else
          st.stagedSlot = nil; st.stagedName = nil
        end
        step = 3
        focusIdx = 0
        lastPollTick = 0
      end, "CONTINUE", true, 8)
      addIconBtn(312, 178, 160, 54, "NOT ME", "swap", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        st.stagedSlot = nil; st.stagedName = nil
        if st.claimLock then
          openKeyboard("elrs_phrase", "")
          return
        end
        st.pickingPilot = true
        st.claimFilter = ""
        st.claimCache = {}
        st.claimScroll = 0
        listActive = nil
        focusIdx = 0
        sendCmd(CMD_PILOT_FILTER, 0, 0, "", "")
        lastPollTick = 0
      end, "NOT_ME", true, 8)

      lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
      lcd.drawText(12, vcenter(248, 24, FH_SML), st.authOn and "Step 2: Confirm your pilot profile to continue" or "Step 2: Confirm your pilot profile or switch pilot", C_MUTED + SMLSIZE)
    elseif st.claimLock then
      -- Step 2b-locked: Authentication ON (or self-claim disabled) and radio UID did not match any pilot
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function() openWifiManager(true) end, "BACK_WIFI", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Sign in to SlapRF (2/3)", C_TEXT + BOLD)

      drawBox(8, 46, LCD_W - 16, 120, C_SURF, C_BORD_HI, 8)
      lcd.drawFilledRectangle(16, 56, 3, 100, C_BORDER)
      lcd.drawText(28, 56, "PROFILE NOT FOUND", C_MUTED + SMLSIZE)
      if st.radioUid and st.radioUid ~= "" then
        drawPill(LCD_W - 196, 54, 178, 22, "UID " .. st.radioUid, C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      else
        drawPill(LCD_W - 108, 54, 90, 22, "SIGN IN", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      end
      lcd.drawText(28, 82, "Pilot profile not in SlapRF yet", C_TEXT + MIDSIZE)
      lcd.drawText(28, 118, "Your pilot profile does not exist in SlapRF yet.", C_TEXT2 + SMLSIZE)
      lcd.drawText(28, 138, "Ask the admin to add it with your binding phrase.", C_TEXT2 + SMLSIZE)

      if focusIdx == 0 then focusIdx = #buttons + 1 end
      addIconBtn(8, 178, 228, 54, "SYNC FROM RADIO", "swap", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        startElrsUidSync()
      end, "SYNC_ELRS", true, 8)
      addIconBtn(244, 178, 228, 54, "ENTER PHRASE", "steps", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        openKeyboard("elrs_phrase", "")
      end, "ENTER_PHRASE", true, 8)

      lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
      lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
      lcd.drawText(12, vcenter(248, 24, FH_SML), "Step 2: Sync ELRS UID or enter assigned binding phrase", C_MUTED + SMLSIZE)
    else
      -- Step 2b: First-time / Unpaired Sign-In (no profile matched on server yet)
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function() openWifiManager(true) end, "BACK_WIFI", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Sign in to SlapRF (2/3)", C_TEXT + BOLD)

      drawBox(8, 46, LCD_W - 16, 120, C_SURF, C_BORD_HI, 8)
      lcd.drawFilledRectangle(16, 56, 3, 100, C_ACCENT)
      lcd.drawText(28, 56, "FIRST TIME ON THIS SERVER", C_MUTED + SMLSIZE)
      if st.radioUid and st.radioUid ~= "" then
        drawPill(LCD_W - 196, 54, 178, 22, "UID " .. st.radioUid, C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      else
        drawPill(LCD_W - 108, 54, 90, 22, "SIGN IN", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      end
      lcd.drawText(28, 82, "No pilot profile linked yet", C_TEXT + MIDSIZE)
      lcd.drawText(28, 118, "Create a new pilot profile or pick your existing", C_TEXT2 + SMLSIZE)
      lcd.drawText(28, 138, "callsign so SlapRF can pair this radio automatically.", C_TEXT2 + SMLSIZE)

      if focusIdx == 0 then focusIdx = #buttons + 1 end
      addIconBtn(8, 178, 228, 54, "CREATE PROFILE", "plus", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        openKeyboard("callsign", "")
      end, "CREATE_PROF", true, 8)
      addIconBtn(244, 178, 228, 54, "FIND EXISTING", "steps", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        st.pickingPilot = true
        st.claimFilter = ""
        st.claimCache = {}
        st.claimScroll = 0
        listActive = nil
        focusIdx = 0
        sendCmd(CMD_PILOT_FILTER, 0, 0, "", "")
        lastPollTick = 0
      end, "FIND_PROF", true, 8)

      lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
      lcd.drawText(12, vcenter(248, 24, FH_SML), "Step 2: Create a profile or pick an existing pilot", C_MUTED + SMLSIZE)
    end
  else
    -- Step 3: Unified Auto-Role Event Picker & Director Event Details
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
      if st.isDirector and st.detEv then
        st.detEv = nil; st.detSlot = nil; focusIdx = 0; lastPollTick = 0; uiDirty = true
      else
        step = 2; st.pickingPilot = false; listActive = nil; focusIdx = 0; lastPollTick = 0
      end
    end, "BACK_2", true, 6, C_SURF)
    buttons[#buttons].isBack = true

    if st.isDirector and st.detEv then
      local ev = st.detEv
      local isPrac = ev.isPractice
      lcd.drawText(50, vcenter(0, 36, FH_STD), isPrac and "Practice details" or "Race details", C_TEXT + BOLD)
      local stTxt = ev.done and "DONE" or (ev.active and "LIVE" or (ev.paused and "PAUSED" or (ev.generated and "READY" or (isPrac and "READY" or "DRAFT"))))
      local stCol = ev.active and C_GOOD or (ev.paused and C_PAUSE or (ev.done and C_MUTED or C_TEXT))
      local stBg  = ev.active and C_GOOD_BG or (ev.paused and C_PAUSE_BG or C_SURF2)
      local stBrd = ev.active and C_GOOD_BORD or (ev.paused and C_PAUSE_BORD or (ev.done and C_BORDER or C_BORD_HI))
      drawPill(368, 6, 104, 24, stTxt, stCol, stBg, stBrd, C_SURF)

      drawBox(8, 46, LCD_W - 16, 120, C_SURF, ev.active and C_GOOD_BORD or C_BORD_HI, 8)
      lcd.drawFilledRectangle(16, 56, 3, 100, ev.active and C_GOOD or (ev.paused and C_PAUSE or C_ACCENT))
      lcd.drawText(28, 56, isPrac and "PRACTICE SESSION" or "RACE TOURNAMENT", C_MUTED + SMLSIZE)
      local fullNm = (ev.name and ev.name ~= "") and ev.name or "Event"
      if _P.measureTextW(fullNm, MIDSIZE, false) <= 424 then
        lcd.drawText(28, 82, fullNm, C_TEXT + MIDSIZE)
      else
        local l1, l2 = splitModalLines(fullNm, 28)
        lcd.drawText(28, 78, l1, C_TEXT + BOLD)
        if l2 ~= "" then lcd.drawText(28, 99, l2, C_TEXT + BOLD) end
      end
      local stSub = ev.done and "Completed" or (ev.active and "Active on server" or (ev.paused and "Paused" or "Idle"))
      local meta = isPrac
        and string.format("%s  |  %d Pilots  |  %d Laps", stSub, ev.pilots, ev.metric)
        or string.format("%s  |  %d Pilots  |  %d Heats", stSub, ev.pilots, ev.metric)
      lcd.drawText(28, 122, meta, C_TEXT2 + SMLSIZE)
      lcd.drawText(28, 141, "Signed in as " .. clipStr(st.myName ~= "" and st.myName or "Director", 18), C_MUTED + SMLSIZE)

      if focusIdx == 0 then focusIdx = #buttons + 1 end
      addIconBtn(8, 178, 464, 54, isPrac and "OPEN PRACTICE" or "OPEN RACE", "arrow", C_GOOD, C_GOOD_BG, C_TEXT, C_GOOD_BORD, function()
        launchDirectorEvent(ev)
      end, "DET_OPEN", false, 8)

      lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
      lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
      lcd.drawText(12, vcenter(248, 24, FH_SML), "Confirm event to open as Director  |  RTN goes back", C_MUTED + SMLSIZE)
    elseif st.isDirector then
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Select event (3/3)", C_TEXT + BOLD)
      drawPill(368, 6, 104, 24, "DIRECTOR", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      lcd.drawText(12, 41, "YOUR DIRECTED EVENTS  |  SIGNED IN AS " .. string.upper(clipStr(st.myName, 12)), C_MUTED + SMLSIZE)

      local total = st.evTotal or 0
      local maxSc = math.max(0, total - 3)
      if st.evScroll > maxSc then st.evScroll = maxSc end
      local sc = st.evScroll
      local hasBar = total > 3
      local fullW = hasBar and 452 or (LCD_W - 16)
      st.evRowFirstBtn = 0; st.evRowLastBtn = 0
      if total > 0 and focusIdx == 0 then focusIdx = #buttons + 1 end

      for s = 1, 3 do
        local r = st.evCache[sc + s - 1]
        local cy = 62 + (s - 1) * 60
        if r and r.idx1 > 0 then
          local idx = #buttons + 1
          if st.evRowFirstBtn == 0 then st.evRowFirstBtn = idx end
          st.evRowLastBtn = idx
          local rowObj = r
          local defBarCol = r.active and C_GOOD or C_BORDER
          buttons[idx] = {
            x=8, y=cy, w=fullW, h=54, label=r.name, target="EV_"..s, isEvRow=true, rowPos=s,
            repaint=function(foc)
              _P.repaintBoxBorder(8, cy, fullW, 54, foc and C_BORD_HI or C_BORDER, C_BG)
              lcd.drawFilledRectangle(14, cy + 10, 3, 34, foc and C_ACCENT or defBarCol)
            end,
            action=function()
              st.detEv = rowObj
              st.detSlot = sc + s - 1
              focusIdx = 0
              lastPollTick = 0
              uiDirty = true
            end,
          }
          local foc = (focusIdx == idx)
          local rowBg = C_SURF
          local bCol = foc and C_BORD_HI or C_BORDER
          drawBox(8, cy, fullW, 54, rowBg, bCol, 8)
          local barCol = foc and C_ACCENT or (r.active and C_GOOD or C_BORDER)
          lcd.drawFilledRectangle(14, cy + 10, 3, 34, barCol)
          _P.drawPilotDot(28, cy + 16, r.active and C_GOOD or C_MUTED)
          lcd.drawText(38, cy + 7, _P.clipToPx(r.name, fullW - 134, BOLD, true), C_TEXT + BOLD)
          local stTxt = r.done and "Done" or (r.active and "Live" or (r.paused and "Paused" or (r.generated and "Ready" or "Draft")))
          local sub = r.isPractice
            and string.format("%s  |  %d pilots  |  %d laps", stTxt, r.pilots, r.metric)
            or (r.generated and string.format("%s  |  %d pilots  |  %d heats", stTxt, r.pilots, r.metric) or string.format("%s  |  %d pilots", stTxt, r.pilots))
          lcd.drawText(24, cy + 30, sub, C_MUTED + SMLSIZE)
          local kTxt = r.isPractice and "PRACTICE" or "RACE"
          local kCol = r.isPractice and C_PAUSE or C_ACCENT
          local kBg  = r.isPractice and C_PAUSE_BG or C_ACC_BG
          local kBrd = r.isPractice and C_PAUSE_BORD or C_ACC_BORD
          drawPill(8 + fullW - 88, cy + 16, 78, 22, kTxt, kCol, kBg, kBrd, rowBg, true)
        elseif (sc + s - 1) < total then
          drawBox(8, cy, fullW, 54, C_SURF, C_BORDER, 8)
          lcd.drawText(18, vcenter(cy, 54, FH_SML), "Loading event...", C_MUTED + SMLSIZE)
        end
      end
      if hasBar then
        local bx, by, bw, bh = 467, 62, 4, 174
        lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
        local th = math.max(22, math.floor((bh - 2) * 3 / total))
        local ty = by + 1 + math.floor(((bh - 2) - th) * sc / math.max(1, maxSc))
        lcd.drawFilledRectangle(bx, ty, bw, th, C_BORD_HI)
      end
      lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
      lcd.drawText(12, vcenter(248, 24, FH_SML), "Select an event to open as Director  |  RTN goes back", C_MUTED + SMLSIZE)
    else
      -- Pilot mode: single active event
      local ev = st.evCache[0]
      local hasEv = st.hasActiveEvent and ev ~= nil
      local isPrac = hasEv and ev.isPractice
      local hdr = not hasEv and "Join event (3/3)" or (isPrac and "Join practice (3/3)" or "Join race (3/3)")
      lcd.drawText(50, vcenter(0, 36, FH_STD), hdr, C_TEXT + BOLD)
      local stTxt = not hasEv and "NO EVENT" or (ev.active and "LIVE" or (ev.paused and "PAUSED" or "READY"))
      local stCol = not hasEv and C_MUTED or (ev.active and C_GOOD or (ev.paused and C_PAUSE or C_TEXT))
      local stBg  = not hasEv and C_SURF2 or (ev.active and C_GOOD_BG or (ev.paused and C_PAUSE_BG or C_SURF2))
      local stBrd = not hasEv and C_BORDER or (ev.active and C_GOOD_BORD or (ev.paused and C_PAUSE_BORD or C_BORD_HI))
      drawPill(368, 6, 104, 24, stTxt, stCol, stBg, stBrd, C_SURF)

      drawBox(8, 46, LCD_W - 16, 120, C_SURF, hasEv and C_GOOD_BORD or C_BORDER, 8)
      lcd.drawFilledRectangle(16, 56, 3, 100, hasEv and (ev.active and C_GOOD or C_ACCENT) or C_MUTED)
      lcd.drawText(28, 56, hasEv and (isPrac and "ACTIVE PRACTICE ON SERVER" or "ACTIVE RACE ON SERVER") or "WAITING FOR EVENT", C_MUTED + SMLSIZE)
      lcd.drawText(28, 82, hasEv and clipStr(ev.name, 28) or "No Active Event", C_TEXT + MIDSIZE)
      local meta = not hasEv and "Wait for the Director to start a race or practice"
        or (isPrac and string.format("%d Pilots  |  %d Laps", ev.pilots, ev.metric) or string.format("%d Pilots  |  %d Heats", ev.pilots, ev.metric))
      lcd.drawText(28, 120, meta, C_TEXT2 + SMLSIZE)
      lcd.drawText(28, 140, "Signed in as " .. clipStr(st.myName ~= "" and st.myName or "Pilot", 16), C_MUTED + SMLSIZE)

      if focusIdx == 0 then focusIdx = #buttons + 1 end
      if hasEv then
        addIconBtn(8, 178, 464, 54, isPrac and "JOIN PRACTICE" or "JOIN RACE", "check", C_GOOD, C_GOOD_BG, C_TEXT, C_GOOD_BORD, function()
          sendCmd(CMD_PILOT_JOIN_EVENT, isPrac and 0 or 1, 0, isPrac and "Joined Practice" or "Checked In to Race")
          pendingLaunch = makeLaunchPayload(isPrac and "pp" or "rp", st.isDirector)
        end, "JOIN_EV", false, 8)
      else
        addIconBtn(8, 178, 304, 54, "REFRESH", "refresh", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function() lastPollTick = 0; uiDirty = true end, "REFRESH", false, 8)
        addIconBtn(320, 178, 152, 54, "WI-FI", "gear", C_TEXT2, C_SURF2, C_TEXT2, C_BORDER, function() openWifiManager(true) end, "WIFI", false, 8)
      end

      lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
      lcd.drawText(12, vcenter(248, 24, FH_SML), "Step 3: Confirm and join the active event", C_MUTED + SMLSIZE)
    end
  end

  if _ovOpen then focusIdx = _savedFocus end
  renderOverlay()
end

local function handleEvents(event, touch)
  local now = getTime()
  if not splashDone then
    if event and event ~= 0 then splashDone = true; uiDirty = true end
    return false
  end
  if isOfflineOverlayActive(now) or errModal or modal then
    if event == EVT_VIRTUAL_EXIT then
      if isOfflineOverlayActive(now) then return true end
      errModal = nil; modal = nil; focusIdx = 0; uiDirty = true; return false
    end
    local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP) or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK)
    if isTap and touch and touch.x then
      for i = 1, #buttons do
        local b = buttons[i]
        if b.x and touch.x >= b.x and touch.x <= b.x + b.w and touch.y >= b.y and touch.y <= b.y + b.h then
          if b.action then _P.fire(b) end; return false
        end
      end
    elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    elseif event == EVT_VIRTUAL_ENTER then
      local b = buttons[focusIdx > 0 and focusIdx or 1]; if b and b.action then _P.fire(b) end
    end
    return false
  end

  if kbMode and _N.handleKbEvent(getNetCtx(), event, touch) then
    if not wifiMgr.kbFastPainted then uiDirty = true end
    return false
  end
  if bpWifiState == 2 then return _N.handleApEvent(getNetCtx(), event, touch) end
  if wifiMgr.open and _N.handleWifiEvent(getNetCtx(), event, touch) then return false end

  if event == EVT_VIRTUAL_EXIT then
    if reentry and reentry.active then
      reentry = nil; focusIdx = 0; openWifiManager(true); return false
    end
    if kbMode then kbMode = nil; focusIdx = 0; return false end
    if wifiMgr.open then
      if wifiMgr.startup then return true end
      wifiMgr.open = false; wifiMgr.moreOpen = false; wifiMgr.srvIpOpen = false; wifiMgr.listActive = false; focusIdx = 0; lastPollTick = 0; return false
    end
    if listActive then listRefocus = listActive; listActive = nil; uiDirty = true; return false end
    if isDiscoveringInitial() then return true end
    if step == 3 then
      if st.isDirector and st.detEv then
        st.detEv = nil; st.detSlot = nil; focusIdx = 0; lastPollTick = 0; uiDirty = true; return false
      end
      step = 2; st.pickingPilot = false; focusIdx = 0; lastPollTick = 0; return false
    end
    if isPickingPilot() then
      st.pickingPilot = false; listActive = nil; focusIdx = 0; lastPollTick = 0; return false
    end
    openWifiManager(true)
    return false
  end

  -- Live finger-drag swipe scrolling for Pilot Claim and Event Picker lists
  if touch and not kbMode and not wifiMgr.open and not modal and not errModal and not (reentry and reentry.active) then
    local curSc, maxSc, rH, minY, maxY, applySc
    if isPickingPilot() then
      curSc, maxSc, rH, minY, maxY = st.claimScroll or 0, math.max(0, (st.claimTotal or 0) - 5), 29, 76, 232
      applySc = function(n) st.claimScroll = n; lastPollTick = 0 end
    elseif step == 3 and st.isDirector then
      curSc, maxSc, rH, minY, maxY = st.evScroll or 0, math.max(0, (st.evTotal or 0) - 3), 58, 58, 240
      applySc = function(n) st.evScroll = n; lastPollTick = 0 end
    end
    if applySc then
      local consumed, newSc, changed = _P.handleTouchDrag(wifiMgr, event, touch, minY, maxY, curSc, maxSc, rH)
      if changed then focusIdx = 0; applySc(newSc); uiDirty = true end
      if consumed then return false end
    end
  end

  if EVT_TOUCH_FIRST and event == EVT_TOUCH_FIRST then
    wifiMgr.swallowTouchEnd = false
    if kbMode and touch and touch.x then
      for i = 1, #buttons do
        local b = buttons[i]
        if b.instantTouch and b.x and touch.x >= b.x and touch.x <= b.x + b.w and touch.y >= b.y and touch.y <= b.y + b.h then
          local prevFoc = focusIdx
          focusIdx = 0
          wifiMgr.swallowTouchEnd = true
          wifiMgr.kbFastPainted = false
          if b.action then _P.fire(b, touch) end
          if kbMode and wifiMgr.kbFastPainted then
            if prevFoc > 0 and prevFoc ~= i and buttons[prevFoc] and buttons[prevFoc].repaint then
              buttons[prevFoc].repaint(false)
            end
          else
            uiDirty = true
          end
          return false
        end
      end
    end
    return false
  end

  local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
    or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeUp and not touch.swipeDown)
  if isTap then
    if wifiMgr.swallowTouchEnd then
      wifiMgr.swallowTouchEnd = false
      return false
    end
    if touch and touch.x then
      for i = 1, #buttons do
        local b = buttons[i]
        if (not b.wheelOnly) and b.x and touch.x >= b.x and touch.x <= b.x + b.w and touch.y >= b.y and touch.y <= b.y + b.h then
          local prevFoc = focusIdx
          focusIdx = 0
          wifiMgr.kbFastPainted = false
          if b.action then _P.fire(b, touch) end
          if kbMode and wifiMgr.kbFastPainted then
            if prevFoc > 0 and prevFoc ~= i and buttons[prevFoc] and buttons[prevFoc].repaint then
              buttons[prevFoc].repaint(false)
            end
          else
            uiDirty = true
          end
          return false
        end
      end
    end
  elseif event == EVT_VIRTUAL_NEXT and #buttons > 0 then
    local curB = buttons[focusIdx]
    if kbMode then
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    elseif listActive == "claim" then
      if curB and curB.isClaimRow and curB.rowPos == 5 and st.claimScroll + 5 < st.claimTotal then
        st.claimScroll = st.claimScroll + 1; lastPollTick = 0; uiDirty = true
      else focusIdx = _N.cycleWheel(buttons, focusIdx, event, true) end
    elseif step == 3 and st.isDirector and curB and curB.isEvRow and curB.rowPos == 3 and st.evScroll + 3 < st.evTotal then
      st.evScroll = st.evScroll + 1; lastPollTick = 0; uiDirty = true
    else
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    end
  elseif event == EVT_VIRTUAL_PREV and #buttons > 0 then
    local curB = buttons[focusIdx]
    if kbMode then
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    elseif listActive == "claim" then
      if curB and curB.isClaimRow and curB.rowPos == 1 and st.claimScroll > 0 then
        st.claimScroll = st.claimScroll - 1; lastPollTick = 0; uiDirty = true
      else focusIdx = _N.cycleWheel(buttons, focusIdx, event, true) end
    elseif step == 3 and st.isDirector and curB and curB.isEvRow and curB.rowPos == 1 and st.evScroll > 0 then
      st.evScroll = st.evScroll - 1; lastPollTick = 0; uiDirty = true
    else
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    end
  elseif event == EVT_VIRTUAL_ENTER then
    if kbMode then
      local idx = focusIdx > 0 and focusIdx or (wifiMgr.kbSubmitIdx or 1)
      local b = buttons[idx]
      wifiMgr.kbFastPainted = false
      if b and b.action then _P.fire(b) end
      if not (kbMode and wifiMgr.kbFastPainted) then uiDirty = true end
    else
      uiDirty = true
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.action then _P.fire(b) end
    end
  end
  return false
end

local function pollTick(now)
  if bpTxRetry and (now - bpTxRetry.sentAt) >= 45 then
    if bpTxRetry.retries < 3 then
      bpTxRetry.retries = bpTxRetry.retries + 1
      bpTxRetry.sentAt = now
      pushCRSF(bpTxRetry.seq, bpTxRetry.cmd, bpTxRetry.a0, bpTxRetry.a1, bpTxRetry.extra)
    else bpTxRetry = nil end
    return
  end
  if txRetry and (now - txRetry.sentAt) >= 55 then
    if txRetry.retries < 3 then
      txRetry.retries = txRetry.retries + 1
      txRetry.sentAt = now
      pushCRSF(txRetry.seq, txRetry.cmd, txRetry.a0, txRetry.a1, txRetry.extra)
    else txRetry = nil end
    return
  end
  if reentry and reentry.active then
    if reentry.errCode then
      local ec = reentry.errCode
      local ev0 = st.evCache[0]
      local hasEv0 = (st.isDirector and (st.evTotal or 0) > 0 and ev0 ~= nil and (not ev0.done)) or (st.hasActiveEvent and ev0 ~= nil)
      if (ec == "wifi" and ((lastBpTick > 0 and bpWifiState == 1) or st.seen))
        or (ec == "server" and st.seen)
        or (ec == "profile" and st.uidBound and (st.mySlot or 0) > 0 and (st.isDirector or (reentry.target ~= "rd" and reentry.target ~= "pd")))
        or (ec == "event" and hasEv0) then
        reentry.errCode = nil
        reentry.errMsg = nil
        reentry.retrying = false
        reentry.retryErr = nil
        reentry.retryErrMsg = nil
        reentry.phaseTick = now
        focusIdx = 0
        lastPollTick = 0
        uiDirty = true
      else
        if (now - lastPollTick) >= 45 then
          lastPollTick = now
          if ec == "wifi" then
            pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
          else
            local hb = (math.floor(now / 45) % 2 == 1) and 0x40 or 0
            pushCRSF(0, CMD_POLL, PAGE_DIR_SESSIONS, bit32.bor(0x80, hb))
          end
        end
        return
      end
    elseif reentry.ready then
      -- Keep the server link and event list fresh while the user picks an option
      if (now - lastPollTick) >= 50 then
        lastPollTick = now
        local hb = (math.floor(now / 50) % 2 == 1) and 0x40 or 0
        pushCRSF(0, CMD_POLL, PAGE_DIR_SESSIONS, bit32.bor(0x80, hb))
      end
      return
    end
    local elapsed = now - (reentry.phaseTick or now)
    if reentry.phase == 1 then
      if lastBpTick > 0 and bpWifiState == 1 then
        reentry.phase = 2
        reentry.phaseTick = now
        if reentry.retrying and reentry.retryErr == "wifi" then
          reentry.retrying = false; reentry.retryErr = nil; reentry.retryErrMsg = nil; focusIdx = 0
        end
        lastPollTick = 0
        uiDirty = true
        return
      elseif lastBpTick > 0 and bpWifiState == 2 then
        reentry.phaseTick = now
      elseif (not reentry.retrying) and ((lastBpTick > 0 and bpWifiState == 3 and elapsed >= 150) or elapsed >= 1200) then
        reentry.errCode = "wifi"
        reentry.errMsg = (lastBpTick == 0) and "No backpack link" or (bpWifiState == 3 and "Wi-Fi auth failed" or "Not connected")
        focusIdx = 0; uiDirty = true
        return
      end
      if lastBpTick > 0 and bpWifiState ~= 1 and bpWifiState ~= 2 then
        local needRoam = ((not reentry.lastRoamTick) and (bpSsid == "" or bpWifiState == 3 or elapsed >= 450))
          or (reentry.retrying and (now - (reentry.lastRoamTick or 0)) >= 900)
        if needRoam then
          reentry.lastRoamTick = now
          pushCRSF(0, CMD_BP_WIFI_SCAN, 2, 0)
          return
        end
      end
      if (now - lastPollTick) >= 20 then
        lastPollTick = now
        pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
      end
      return
    elseif reentry.phase == 2 then
      if st.seen then
        reentry.phase = 3
        reentry.phaseTick = now
        reentry.retrying = false; reentry.retryErr = nil; reentry.retryErrMsg = nil
        uiDirty = true
      elseif (not reentry.retrying) and elapsed >= 1000 then
        reentry.errCode = "server"
        reentry.errMsg = "Server unreachable"
        focusIdx = 0; uiDirty = true
        return
      else
        if (now - lastPollTick) >= 20 then
          lastPollTick = now
          local hb = (math.floor(now / 20) % 2 == 1) and 0x40 or 0
          pushCRSF(0, CMD_POLL, PAGE_DIR_SESSIONS, bit32.bor(0x80, hb))
        end
        return
      end
    end
    if reentry.phase == 3 then
      local tgt = reentry.target
      local wantDir = (tgt == "rd" or tgt == "pd")
      local wantPrac = (tgt == "pd" or tgt == "pp")
      if (not st.uidBound) or (st.mySlot or 0) == 0 then
        reentry.errCode = "profile"
        reentry.errMsg = "Not signed in"
        focusIdx = 0; uiDirty = true
        return
      end
      if wantDir and not st.isDirector then
        reentry.errCode = "profile"
        reentry.errMsg = "No director access"
        focusIdx = 0; uiDirty = true
        return
      end
      local ev = st.evCache[0]
      if ev == nil and ((st.evTotal or 0) > 0 or st.hasActiveEvent) and elapsed < 300 then
        -- First event row not received yet (or a stale cached frame arrived first): keep asking for row 0
        if (now - lastPollTick) >= 20 then
          lastPollTick = now
          local hb = (math.floor(now / 20) % 2 == 1) and 0x40 or 0
          pushCRSF(0, CMD_POLL, PAGE_DIR_SESSIONS, bit32.bor(0x80, hb))
        end
        return
      end
      local hasEv = (st.isDirector and (st.evTotal or 0) > 0 and ev ~= nil and (not ev.done))
        or (st.hasActiveEvent and ev ~= nil)
      if not hasEv then
        reentry.errCode = "event"
        reentry.errMsg = "No active event"
        focusIdx = 0; uiDirty = true
        return
      end
      local evPrac = ev.isPractice and true or false
      reentry.target = wantDir and (evPrac and "pd" or "rd") or (evPrac and "pp" or "rp")
      reentry.phase = 4
      reentry.ready = true
      focusIdx = 0
      uiDirty = true
      return
    end
  end
  if bpWifiState == 2 then
    if (now - lastPollTick) >= 35 then
      lastPollTick = now
      pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
    end
    return
  end
  if wifiMgr.open then
    if (now - lastPollTick) >= 35 then
      lastPollTick = now
      if wifiMgr.portalOpen then
        pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
      else
        wifiMgr.pollAlt = 1 - (wifiMgr.pollAlt or 0)
        if wifiMgr.pollAlt == 0 then
          pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
        else
          pushCRSF(0, CMD_POLL, PAGE_BP_WIFI, bit32.band(wifiMgr.offset or 0, 0x1F))
        end
      end
    end
    return
  end
  local evMissing = (step == 3 and st.evTotal > 0 and (not st.evCache[st.evScroll] or (st.evScroll + 1 < st.evTotal and not st.evCache[st.evScroll + 1]) or (st.evScroll + 2 < st.evTotal and not st.evCache[st.evScroll + 2])))
  local period = kbMode and 90 or (evMissing and 10 or 35)
  if (now - lastPollTick) >= period then
    lastPollTick = now
    if (not hasEverConnected) or (not isLinkOnline(now)) then
      wifiMgr.offAlt = 1 - (wifiMgr.offAlt or 0)
      if wifiMgr.offAlt == 1 then
        pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
        return
      end
    end
    local pg, off = activePageAndOffset()
    local hb = (math.floor(now / 100) % 2 == 1) and 0x40 or 0
    pushCRSF(0, CMD_POLL, pg, bit32.bor(bit32.band(off, 0xBF), hb))
  end
end

local function init(opts)
  initColors()
  bootTick = getTime()
  pendingLaunch = nil
  errModal = nil
  modal = nil
  txRetry = nil
  bpTxRetry = nil
  toastMsg = ""
  toastUntil = 0
  kbMode = nil
  listActive = nil
  listRefocus = nil
  listEnterFocus = false
  focusIdx = 0
  lastPollTick = 0
  lastDrawTick = -100
  uiDirty = true
  wifiMgr.fhash = {}
  st.pickingPilot = false
  st.stagedSlot = nil
  st.stagedName = nil
  st.evCache = {}
  st.claimCache = {}
  st.elrs4GotUid = false
  st.elrs4ProbeCnt = 0
  st.elrs4NextTick = 0
  if opts then
    if opts.bpMdns and opts.bpMdns ~= "" then bpMdns = opts.bpMdns end
    if opts.bpIp and opts.bpIp ~= "" then bpIp = opts.bpIp end
    if opts.bpSsid and opts.bpSsid ~= "" then bpSsid = opts.bpSsid end
    if opts.bpWifiState ~= nil then bpWifiState = opts.bpWifiState end
    if opts.bpServerIp and opts.bpServerIp ~= "" then bpServerIp = opts.bpServerIp end
  end
  if opts and opts.skipSplash then
    reentry = nil
    splashDone = true
    hasEverConnected = true
    lastServerTick = getTime()
    step = opts.startStep or 3
    if opts.mySlot then st.mySlot = opts.mySlot end
    if opts.myName then st.myName = opts.myName; st.uidBound = true end
    wifiMgr.open = false
    wifiMgr.startup = false
  elseif opts and opts.savedTarget then
    splashDone = true
    hasEverConnected = false
    discoveryAckPending = false
    st.elrsSyncAckPending = false
    st.seen = false
    lastBpTick = 0
    bpWifiState = 0
    step = 2
    wifiMgr.open = false
    wifiMgr.startup = false
    reentry = {
      active = true,
      target = opts.savedTarget,
      phase = 1,
      phaseTick = bootTick,
      errCode = nil,
      errMsg = nil,
      altTarget = nil,
    }
  else
    reentry = nil
    splashDone = (opts and opts.splashAlreadyShown) and true or false
    hasEverConnected = false
    discoveryAckPending = false
    st.elrsSyncAckPending = false
    step = 2
    openWifiManager(true)
  end
end

local function run(event, touch)
  if event == nil then return 2 end
  local now = getTime()
  local isWheelStep = (event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV)
  drainCRSF()
  stepElrsUidSync(now)
  if not splashDone and (now - bootTick) >= SPLASH_TICKS then
    splashDone = true; uiDirty = true
  end
  local prevFocus = focusIdx
  if event ~= 0 then
    local isPageStep = (EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE) or (EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE)
    if splashDone and (isWheelStep or isPageStep) and not (kbMode and (isPageStep or wifiMgr.kbEditing or wifiMgr.kbCaretMode)) then
      _P.wheelTick()
    end
    local isSlide = (EVT_TOUCH_SLIDE and event == EVT_TOUCH_SLIDE)
    local isFirst = (EVT_TOUCH_FIRST and event == EVT_TOUCH_FIRST)
    local wasSwallow = wifiMgr.swallowTouchEnd
    wifiMgr.kbFastPainted = false
    if handleEvents(event, touch) then return 1 end
    if (not isWheelStep) and (not isSlide) and (not isFirst) and (not wasSwallow) and not (kbMode and wifiMgr.kbFastPainted) then
      uiDirty = true
    end
  end
  if pendingLaunch then
    local out = pendingLaunch
    pendingLaunch = nil
    return out
  end
  pollTick(now)
  if event == 0 and wifiMgr.portalOpen and wifiMgr._qrWarm then _N.warmPortalQr(wifiMgr) end
  local toastOn = (toastMsg ~= "" and now < (toastUntil or 0))
  if toastOn ~= (wifiMgr.wasToastOn == true) then
    wifiMgr.wasToastOn = toastOn
    uiDirty = true
  end
  if kbMode then
    if wifiMgr.kbEditing or wifiMgr.kbCaretMode then
      local bp = _N.kbBlinkOn(wifiMgr, now) and 1 or 0
      if bp ~= wifiMgr.kbBlinkPhase then
        wifiMgr.kbBlinkPhase = bp
        if wifiMgr.kbPaintField then wifiMgr.kbPaintField() else uiDirty = true end
      end
    end
    if (wifiMgr.kbActiveUntil or 0) > 0 and now >= wifiMgr.kbActiveUntil then
      if not _N.clearActiveKbKey(wifiMgr) then uiDirty = true end
    end
    if (wifiMgr.kbPeekUntil or 0) > 0 and now >= wifiMgr.kbPeekUntil then
      if not _N.expireKbPeek(wifiMgr) then uiDirty = true end
    end
    if isWheelStep and (not uiDirty) and focusIdx ~= prevFocus then
      if (wifiMgr.kbActiveUntil or 0) > 0 then
        local ak = wifiMgr.kbActiveKey
        local akIdx = wifiMgr.kbKeyBtnIdx and ak and wifiMgr.kbKeyBtnIdx[ak] or -1
        if akIdx == prevFocus or akIdx == focusIdx then
          wifiMgr.kbActiveUntil = 0; wifiMgr.kbActiveKey = nil
        else
          _N.clearActiveKbKey(wifiMgr)
        end
      end
      if _P.tryFastFocus(buttons, prevFocus, focusIdx) then return 0 end
      uiDirty = true
    end
    if not uiDirty then return 0 end
  else
    if isWheelStep and (not uiDirty) and focusIdx ~= prevFocus then
      if _P.tryFastFocus(buttons, prevFocus, focusIdx) then return 0 end
      uiDirty = true
    end
    if not uiDirty then
      local animPeriod = ((not splashDone) and 15)
        or (((reentry and reentry.active and (not reentry.ready) and (not reentry.errCode))
             or ((st.elrsSyncPhase or 0) > 0)
             or (wifiMgr.open and (wifiMgr.scanning or wifiMgr.connecting or (wifiMgr.joinPhase or 0) > 0))
             or (isDiscoveringInitial() and not hasEverConnected)
             or (isOfflineOverlayActive(now) and now < (wifiMgr.retryUntilTick or 0))) and 25)
        or nil
      if not animPeriod or (now - lastDrawTick) < animPeriod then
        return 0
      end
    end
  end
  drawColorUI(now)
  lastDrawTick = now
  uiDirty = false
  return 0
end

local function preloadHints()
  if not splashDone or wifiMgr.open or kbMode or modal or errModal or (lastDrawTick or 0) == 0 then return nil end
  if reentry and reentry.active and reentry.target then
    return { reentry.target }
  end
  if step == 3 and st.seen then
    local b = (focusIdx and focusIdx > 0) and buttons[focusIdx] or nil
    local rowPos = (b and b.isEvRow and b.rowPos) or 1
    local ev = st.evCache and (st.evCache[(st.evScroll or 0) + rowPos - 1] or st.evCache[0])
    if not ev then return nil end
    local isPrac = (ev.isPractice == true)
    return { st.isDirector and (isPrac and "pd" or "rd") or (isPrac and "pp" or "rp") }
  end
  return nil
end

return { init = init, run = run, hitboxes = function() return buttons end, preloadHints = preloadHints }
