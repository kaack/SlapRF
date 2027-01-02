local _P, _N = ...
-- TNS|SlapRF: Race - Pilot|TNE
-- SlapRF Race Pilot & ZippyQ Companion (Adaptive 480x272 Color Touch + 128x64 TBS-Agent Monochrome)

local BP_ADDR    = 0xCE
local RADIO_ADDR = 0xEA
local CRSF_WRITE = 0x2D

local PAGE_BP_WIFI    = 0x0F
local PAGE_BP_LINK    = 0x10
local PAGE_RACE_MAIN  = 0x17
local PAGE_RACE_BOARD = 0x18
local PAGE_RACE_STATS = 0x19
local PAGE_CLAIM_UID  = 0x1A
local PAGE_ERROR      = 0x1E
local HB_OFFSET_BIT    = 0x40
local ARMED_OFFSET_BIT = 0x20

local CMD_POLL             = 0x01
local CMD_BP_WIFI_SCAN     = 0x02
local CMD_BP_WIFI_JOIN_IDX = 0x03
local CMD_BP_WIFI_SET_SSID = 0x04
local CMD_BP_WIFI_JOIN_MAN = 0x05
local CMD_BP_WIFI_FORGET   = 0x06
local CMD_BP_SET_AUTH      = 0x07
local CMD_BP_SET_SERVER_IP = 0x08
local CMD_BP_STOP_AP       = 0x0D
local CMD_BP_START_AP      = 0x0E
local CMD_PILOT_CLAIM      = 0x40
local CMD_PILOT_UNBIND     = 0x41
local CMD_PILOT_READY      = 0x42
local CMD_PILOT_SYNC_VTX   = 0x43
local CMD_PILOT_QUICK_JOIN = 0x44
local CMD_PILOT_JOIN_CELL  = 0x45
local CMD_PILOT_LEAVE      = 0x46
local CMD_PILOT_CREATE     = 0x4A
local CMD_PILOT_JOIN_EVENT = 0x4E
local CMD_PILOT_ARM_STATE  = 0x4C

local BAND_CHARS = { [1]="R", [2]="F", [3]="E", [4]="A", [5]="I", [6]="B" }
local IS_COLOR = (lcd.RGB ~= nil and LCD_W >= 320)

local MONO_CHARSET  = "abcdefghijklmnopqrstuvwxyz0123456789-_!@#$%&*+=?."

local tab = 0 -- 0=LANDING MENU, 1=MY RACE, 2=QUEUE/HEATS, 3=STATS, 4=PROFILE
local unifiedMode = false
local canDirect = false
local switchViewReq = nil
local navStack = {}
local focusIdx = IS_COLOR and 0 or 1
local lastPollTick = 0
local listActive = nil
local listEnterFocus = false
local listRefocus = nil

local savedMenuFocus = 1
local function navTo(nextTab, replace)
  if nextTab ~= tab then
    if tab == 0 and focusIdx > 0 then savedMenuFocus = focusIdx end
    if nextTab == 0 then
      navStack = {}
    elseif not replace then
      navStack[#navStack + 1] = { tab = tab, focus = focusIdx }
    end
    tab = nextTab
    listActive = (nextTab == 2) and "queue" or nil
    listEnterFocus = (nextTab == 2)
    focusIdx = IS_COLOR and 0 or 1
    lastPollTick = 0
  end
end

local function goBack()
  local prev = table.remove(navStack)
  tab = prev and prev.tab or 0
  listActive = (tab == 2) and "queue" or nil
  listEnterFocus = (tab == 2)
  if tab == 0 then
    focusIdx = (savedMenuFocus and savedMenuFocus > 0) and savedMenuFocus or (IS_COLOR and 0 or 1)
  else
    focusIdx = (prev and prev.focus and prev.focus > 0) and prev.focus or (IS_COLOR and 0 or 1)
  end
  lastPollTick = 0
end
local boardOffset = 0
local claimMode = false
local claimOffset = 0
local modal = nil
local errModal = nil
local unpairConfirm = false
local lastErrSeq = 0

local bootTick = 0
local hasEverConnected = false
local lastArmedState = false
local lastServerTick = 0
local lastBpTick = 0
local bpWifiState = 0
local bpIp = "0.0.0.0"
local bpMdns = ""
local bpSsid = ""
local bpFlags = 0
local bpServerIp = ""
local bpServerPort = 8090
local bpAckSeq = 0
local wasOfflineOverlay = false
local lastAlertSeq = -1
local lastVtxSeq = -1
local alertFlashUntil = 0

local kbMode = nil
local kbText = ""
local kbLayer = 1
local monoCharIdx = 1
local bpTxRetry = nil
local wifiMgr = {
  open = false, offset = 0, total = 0, savedCount = 0,
  scanning = false, savedView = false, connecting = false, serverKnown = false,
  autoClose = false, joinPhase = 0, joinSsid = "", connectedUntilTick = 0, pollAlt = 0,
  selIdx = 0, selSsid = "",
  rows = {
    { present=false, secured=false, saved=false, connected=false, connecting=false, rssi=0, ssid="" },
    { present=false, secured=false, saved=false, connected=false, connecting=false, rssi=0, ssid="" },
  },
}
local SPLASH_TICKS = 130
local splashDone = false

local me = {
  identityConfirmed = false,
  raceConfirmed = false,
  hasActiveRace = false,
  raceLive = false,
  racePaused = false,
  uidBound = false,
  eventName = "",
  stageTitle = "",
  pilotCount = 0,
  heatCount = 0,
  completedHeats = 0,
  seated = false,
  ready = false,
  isOpenQual = false,
  heatRunning = false,
  heatCountdown = false,
  eStop = false,
  slot = 0,
  ch = "R1",
  freq = 5658,
  ackSeq = 0,
  alertType = 0,
  name = "PILOT",
  awayHeats = 255,
  heatLabel = "UNSEATED",
  rank = 0,
  totalPilots = 0,
  metricCs = 0,
  pbCs = 0,
  lastCs = 0,
  laps = 0,
  targetLaps = 3,
  cutline = 4,
  clockSec = 0,

  -- ZippyQ Board (3 cols x 4 rows)
  boardStart = 0,
  boardCols = 0,
  hasMoreR = false,
  hasPrevL = false,
  nowCol = 255,
  packNums = { 1, 2, 3 },
  rowCh = { "R1", "R3", "R6", "R8" },
  cells = {
    { {st=0,txt=""}, {st=0,txt=""}, {st=0,txt=""}, {st=0,txt=""} },
    { {st=0,txt=""}, {st=0,txt=""}, {st=0,txt=""}, {st=0,txt=""} },
    { {st=0,txt=""}, {st=0,txt=""}, {st=0,txt=""}, {st=0,txt=""} },
  },

  -- Stats
  statCount = 0,
  stats = {
    { rank=1, isMe=false, name="---", metricCs=0, pbCs=0 },
    { rank=2, isMe=false, name="---", metricCs=0, pbCs=0 },
    { rank=3, isMe=false, name="---", metricCs=0, pbCs=0 },
    { rank=4, isMe=false, name="---", metricCs=0, pbCs=0 },
    { rank=5, isMe=false, name="---", metricCs=0, pbCs=0 },
  },

  -- Claim
  claimCount = 0,
  claimList = {
    { slot=0, ch="--", name="---" }, { slot=0, ch="--", name="---" }, { slot=0, ch="--", name="---" },
    { slot=0, ch="--", name="---" }, { slot=0, ch="--", name="---" }, { slot=0, ch="--", name="---" },
  },
}
me.q = { total = 0, curRel = 255, myRel = 255, rev = 0, rows = {}, scroll = 0, seen = false, scrollInit = false }
me.sched = { total = 0, curRel = 255, myRel = 255, rev = 0, rows = {}, scroll = 0, seen = false, scrollInit = false }
local function activeQ() return (tab == 5) and me.sched or me.q end

local nextSeq = 1
local txRetry = nil
lastPollTick = 0
local lastDrawTick = -100
local uiDirty = true
local toastMsg = ""
local toastUntil = 0
local buttons = {}

local C_BG, C_SURF, C_SURF2, C_SURF3, C_BORDER, C_BORD_HI, C_TEXT, C_TEXT2, C_MUTED
local C_DIS_BG, C_DIS_BORD, C_DIS_TEXT
local C_ACCENT, C_ACC_INK, C_ACC_BG, C_ACC_BORD, C_ACT_SEC, C_BORD_SEC
local C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_WARN, C_WARN_BG, C_BAD, C_BAD_BG, C_BAD_BORD
local C_SEM = {}

local FH_TIN = 9
local FH_SML = 17
local FH_STD = 20
local FH_MID = 29

local function vcenter(y, h, fh)
  return math.floor(y + (h - fh) * 0.5 + 0.5)
end

local function clipStr(s, maxLen)
  if not s then return "" end
  if #s <= maxLen then return s end
  return string.sub(s, 1, maxLen)
end

local function rgb(r, g, b)
  if lcd.RGB then return lcd.RGB(r, g, b) end
  return 0
end

local function setToast(msg, dur)
  toastMsg = msg
  toastUntil = getTime() + (dur or 150)
  wifiMgr.wasToastOn = (msg ~= nil and msg ~= "")
  uiDirty = true
end

local function isLinkOnline(now)
  return (lastServerTick > 0) and ((now - lastServerTick) < 420)
end

local function isDiscoveringInitial()
  return not hasEverConnected
end

local function isOfflineOverlayActive(now)
  if wifiMgr.open or bpWifiState == 2 then return false end
  if not hasEverConnected then return false end
  return not isLinkOnline(now)
end

local function isQuadArmed(rawSwitch)
  if getValue and (tonumber(getValue("sim_unlock")) or 0) > 150 then return false end
  if not rawSwitch and me and me.simFlying then return true end
  local v = getValue("ch5")
  return type(v) == "number" and v > 150
end

local function composePollOffset(baseOff, now, fastToggle)
  local off = bit32.band(baseOff or 0, 0x9F)
  local period = fastToggle and 55 or 100
  if bit32.band(math.floor(now / period), 1) == 1 then
    off = bit32.bor(off, HB_OFFSET_BIT)
  end
  if isQuadArmed(true) then
    off = bit32.bor(off, ARMED_OFFSET_BIT)
  end
  return off
end

local function showErrorModal(title, msg, sev)
  errModal = {
    title = clipStr((title and title ~= "") and title or "ACTION ERROR", 18),
    msg = (msg and msg ~= "") and msg or "Request could not be completed",
    sev = sev or 2,
  }
  focusIdx = 1
  uiDirty = true
  if playTone then playTone(360, 130, 0) end
end

local function splitModalLines(msg, maxChars)
  if not msg or msg == "" then return "", nil end
  if #msg <= maxChars then return msg, nil end
  local cut = maxChars
  for i = maxChars, math.max(1, maxChars - 12), -1 do
    if string.sub(msg, i, i) == " " then
      cut = i - 1
      break
    end
  end
  local l1 = string.gsub(string.sub(msg, 1, cut), "%s+$", "")
  local l2 = string.gsub(string.sub(msg, cut + 1), "^%s+", "")
  return l1, clipStr(l2, maxChars)
end

local function nextQueueTarget(isSched, advanceRR)
  local q = isSched and me.sched or me.q
  local pairBase = isSched and 0x00 or 0x80
  local detPg = isSched and PAGE_RACE_STATS or PAGE_RACE_MAIN
  local detMaxRel = isSched and 30 or 31
  local function detOff(rel) return isSched and (1 + rel) or (0x80 + rel) end
  if not q.seen or (q.total or 0) == 0 then return PAGE_RACE_BOARD, pairBase, false end
  local tot = q.total
  local maxP = math.floor((tot - 1) / 2)
  local firstP = math.floor(q.scroll / 2)
  local lastP = math.floor(math.min(tot - 1, q.scroll + 4) / 2)
  -- 1. Missing or stale visible pairs
  for p = firstP, lastP do
    local r0 = q.rows[p * 2]
    if not r0 or r0.rev ~= q.rev then return PAGE_RACE_BOARD, pairBase + math.min(31, p), true end
  end
  -- 2. Full callsigns for visible rows
  local visEnd = math.min(tot - 1, q.scroll + 4)
  for rel = q.scroll, visEnd do
    local row = q.rows[rel]
    if row and row.rev == q.rev and not row.fullLoaded and rel <= detMaxRel then
      return detPg, detOff(rel), true
    end
  end
  -- 3. 1-page look-ahead (next 5 rows) + 1-pair look-behind for schedule pairs
  local aheadLastP = math.min(maxP, lastP + 3)
  for p = lastP + 1, aheadLastP do
    local r0 = q.rows[p * 2]
    if not r0 or r0.rev ~= q.rev then return PAGE_RACE_BOARD, pairBase + math.min(31, p), true end
  end
  if firstP > 0 then
    local prevP = firstP - 1
    local r0 = q.rows[prevP * 2]
    if not r0 or r0.rev ~= q.rev then return PAGE_RACE_BOARD, pairBase + math.min(31, prevP), true end
  end
  -- 4. 1-page look-ahead + look-behind full callsigns
  local aheadEnd = math.min(tot - 1, q.scroll + 9)
  for rel = visEnd + 1, aheadEnd do
    local row = q.rows[rel]
    if row and row.rev == q.rev and not row.fullLoaded and rel <= detMaxRel then
      return detPg, detOff(rel), true
    end
  end
  if q.scroll > 0 then
    for rel = q.scroll - 1, math.max(0, q.scroll - 2), -1 do
      local row = q.rows[rel]
      if row and row.rev == q.rev and not row.fullLoaded and rel <= detMaxRel then
        return detPg, detOff(rel), true
      end
    end
  end
  -- 5. Round-robin refresh of visible pairs (hold each pair for 3 polls so backpack echoes cached heartbeats immediately)
  local span = math.max(1, lastP - firstP + 1)
  if advanceRR then
    q.rrHold = ((q.rrHold or 0) + 1) % 3
    if q.rrHold == 0 then
      q.rr = ((q.rr or 0) + 1) % span
    end
  end
  local curRR = (q.rr or 0) % span
  return PAGE_RACE_BOARD, pairBase + math.min(31, firstP + curRR), false
end

local function activePageId()
  if claimMode then return PAGE_CLAIM_UID end
  if not me.identityConfirmed or not me.raceConfirmed then return PAGE_RACE_MAIN end
  if tab == 2 or tab == 5 then
    local pg = nextQueueTarget(tab == 5, false)
    return pg
  end
  if tab == 3 then
    local sc = me.statScroll or 0
    local tot = me.totalPilots or 0
    local cache = me.statCache
    if cache and tot > 0 then
      local lastVis = math.min(tot - 1, sc + 4)
      for i = sc, lastVis do
        if not cache[i] then return PAGE_RACE_STATS end
      end
      for i = sc, lastVis do
        if not (me.statFull and me.statFull[i + 1]) then return 0x21 end
      end
    end
    return PAGE_RACE_STATS
  end
  return PAGE_RACE_MAIN
end

local function nextClaimPollOffset()
  local sc = me.claimScroll or 0
  local tot = me.claimTotal or 0
  local cache = me.claimCache
  if not cache then
    me.claimCache = {}
    return sc
  end
  for i = sc, math.min(math.max(tot - 1, sc), sc + 4) do
    if not cache[i] then return math.floor(i / 5) * 5 end
  end
  if sc + 5 < tot then
    local ahead = math.floor((sc + 5) / 5) * 5
    if not cache[ahead] then return ahead end
  end
  if sc > 0 then
    local behind = math.max(0, math.floor((sc - 1) / 5) * 5)
    if not cache[behind] then return behind end
  end
  return math.floor(sc / 5) * 5
end

local function activeOffset()
  if claimMode then return nextClaimPollOffset() end
  if not me.identityConfirmed or not me.raceConfirmed then return 1 end
  if tab == 4 then return 2 end
  if tab == 2 or tab == 5 then
    local _, off = nextQueueTarget(tab == 5, false)
    return off
  end
  if tab == 3 then
    local sc = me.statScroll or 0
    local tot = me.totalPilots or 0
    local cache = me.statCache
    if cache and tot > 0 then
      local lastVis = math.min(tot - 1, sc + 4)
      for i = sc, lastVis do
        if not cache[i] then return 0x80 + math.min(31, math.floor(i / 4) * 4) end
      end
      for i = sc, lastVis do
        if not (me.statFull and me.statFull[i + 1]) then return math.min(31, math.floor(i / 4) * 4) end
      end
      local ahead = (math.floor(lastVis / 4) + 1) * 4
      if ahead < tot and not cache[ahead] then
        return 0x80 + math.min(31, ahead)
      end
    end
    return 0x80 + math.min(31, sc)
  end
  return 0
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

local function openKeyboard(mode, initial)
  kbMode = mode
  kbText = initial or ""
  kbLayer = (mode == "callsign") and 2 or 1
  _N.resetKb(wifiMgr, mode, kbText)
  wifiMgr.awaitingPass = false
  wifiMgr.swallowTouchEnd = false
  monoCharIdx = 1
  focusIdx = IS_COLOR and 0 or 1
  uiDirty = true
end

local function sendBpCmd(cmd, a0, a1, label, extraStr, onAckFn, silentTone)
  local now = getTime()
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  local ok = pushCRSF(seq, cmd, a0 or 0, a1 or 0, extraStr)
  bpTxRetry = {
    seq = seq, cmd = cmd, a0 = a0 or 0, a1 = a1 or 0, extra = extraStr,
    left = 6, busyLeft = 30,
    nextTick = ok and (now + 22) or (now + 2),
    onAck = onAckFn,
  }
  if label and label ~= "" then setToast(label, 130) end
  if not silentTone and playTone then playTone(1240, 35, 0) end
  lastPollTick = now
  uiDirty = true
end

local function openWifiManager(triggerScan)
  wifiMgr.open = true
  wifiMgr.moreOpen = false
  wifiMgr.srvIpOpen = false
  wifiMgr.portalOpen = false
  wifiMgr.qrOpen = false
  wifiMgr.qrMat = nil
  wifiMgr.offset = 0
  wifiMgr.listActive = false
  wifiMgr.autoClose = false
  wifiMgr.joinPhase = 0
  wifiMgr.joinSsid = ""
  wifiMgr.connectedUntilTick = 0
  listActive = nil
  kbMode = nil
  errModal = nil
  modal = nil
  focusIdx = IS_COLOR and 0 or 1
  if triggerScan ~= false then
    sendBpCmd(CMD_BP_WIFI_SCAN, 0, 0, "Scanning 2.4 GHz Wi-Fi...")
  else
    lastPollTick = 0
    uiDirty = true
  end
end

local function sendCmd(cmd, a0, a1, label, extraStr)
  local now = getTime()
  if not isLinkOnline(now) then
    lastPollTick = 0
    uiDirty = true
    if hasEverConnected and not isOfflineOverlayActive(now) then
      showErrorModal("NOT CONNECTED", "Waiting for SlapRF server link", 1)
    end
    return
  end
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  local ok = pushCRSF(seq, cmd, a0 or 0, a1 or 0, extraStr)
  txRetry = {
    seq = seq, cmd = cmd, a0 = a0 or 0, a1 = a1 or 0, extra = extraStr, label = label,
    left = 5, busyLeft = 30,
    nextTick = ok and (now + 45) or (now + 2),
  }
  lastPollTick = now
  if label and label ~= "" then setToast(label, 130) end
  if playTone then playTone(1260, 40, 0) end
end

local function readAscii(d, idx, len)
  local t = {}
  for i = 0, len - 1 do
    local b = d[idx + i]
    if not b or b == 0 then break end
    if b >= 32 and b <= 126 then t[#t + 1] = string.char(b) end
  end
  local s = string.gsub(table.concat(t), "%s+$", "")
  return s ~= "" and s or "---"
end

local function decodeCh(bc)
  local band = bit32.band(bit32.rshift(bc, 4), 0x07)
  local ch = bit32.band(bc, 0x0F)
  if BAND_CHARS[band] and ch > 0 then return BAND_CHARS[band] .. tostring(ch) end
  return "--"
end

local function handleAck(ack)
  if ack ~= 0 then
    if ack ~= me.ackSeq then
      me.ackSeq = ack
    end
    if txRetry and txRetry.seq == ack then
      txRetry = nil
      lastPollTick = 0
    end
    if not txRetry and nextSeq == ack then
      nextSeq = (ack % 250) + 1
    end
  end
end

local function parseHeatDetailPage(d, q)
  if #d < 54 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  local rel = d[5] or 0
  handleAck(d[7] or 0)
  local tgt = q or me.q
  local row = tgt.rows[rel]
  if not row then return end
  for i = 1, 4 do
    local base = 9 + (i - 1) * 12
    local seat = row.seats[i]
    if seat then
      if (d[base + 1] or 0) ~= 0 then
        local full = readAscii(d, base + 1, 11)
        if full ~= "" and full ~= "---" then seat.fullName = full end
        if (d[base + 11] or 0) >= 128 then seat.colorSlot = bit32.band(d[base + 11], 0x1F) + 1 end
      elseif (d[base + 2] or 0) == 3 then
        local fLbl = readAscii(d, base + 3, 9)
        if fLbl ~= "" and fLbl ~= "---" then seat.feederLbl = fLbl end
      end
    end
  end
  row.fullLoaded = true
  uiDirty = true
end

local function parseMainPage(d)
  if #d < 54 then return end
  if (d[6] or 0) == 0xFC then
    parseHeatDetailPage(d)
    return
  end
  if #d < 56 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  -- Sub-page 0xFE: Pilot Profile with exact hashed 6-byte ELRS UIDs
  if (d[6] or 0) == 0xFE then
    local fl = d[5] or 0
    handleAck(d[7] or 0)
    local nm = readAscii(d, 10, 16)
    if nm ~= "---" then me.name = nm end
    me.hasRunRaceHeat = bit32.btest(fl, 0x04)
    me.authOn = bit32.btest(fl, 0x08)
    if bit32.btest(fl, 0x01) then
      me.elrsGogglesUid = string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[26] or 0, d[27] or 0, d[28] or 0, d[29] or 0, d[30] or 0, d[31] or 0)
    else
      me.elrsGogglesUid = ""
    end
    if bit32.btest(fl, 0x02) then
      me.elrsRadioUid = string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[32] or 0, d[33] or 0, d[34] or 0, d[35] or 0, d[36] or 0, d[37] or 0)
    else
      me.elrsRadioUid = ""
    end
    return
  end
  -- Sub-page 0xFF: Active Race Event Info for Step 1 Join Wizard confirmation
  if (d[6] or 0) == 0xFF then
    local fl = d[5] or 0
    me.hasActiveRace = bit32.btest(fl, 0x01)
    me.raceLive      = bit32.btest(fl, 0x02)
    me.racePaused    = bit32.btest(fl, 0x04)
    me.isOpenQual    = bit32.btest(fl, 0x08)
    me.uidBound      = bit32.btest(fl, 0x10)
    me.hasRunRaceHeat = bit32.btest(fl, 0x20)
    handleAck(d[7] or 0)
    me.pilotCount     = d[8] or 0
    me.heatCount      = d[9] or 0
    me.completedHeats = d[10] or 0
    local nm = readAscii(d, 11, 24)
    me.eventName = (nm ~= "---") and nm or ""
    local st = readAscii(d, 35, 10)
    me.stageTitle = (st ~= "---") and st or ""
    local bn = readAscii(d, 45, 12)
    me.boundName = (bn ~= "---") and bn or ""
    if not me.identityConfirmed and not me.uidBound and not me.switchingPilot then
      claimMode = true
      me.claimCache = {}
      me.claimScroll = 0
      claimOffset = 0
      focusIdx = 0
      lastPollTick = 0
    end
    return
  end
  if not me.claimFromSignIn then claimMode = false end
  handleAck(d[9] or 0)
  local fl = d[5] or 0
  me.seated = bit32.btest(fl, 0x01)
  if not (txRetry and txRetry.cmd == CMD_PILOT_READY and txRetry.a1 == 1) then
    me.ready = bit32.btest(fl, 0x02)
  end
  me.isOpenQual = bit32.btest(fl, 0x04)
  me.heatRunning = bit32.btest(fl, 0x08)
  me.eStop = bit32.btest(fl, 0x10)
  me.qAuto = bit32.btest(fl, 0x20)
  me.qAway = bit32.btest(fl, 0x40)
  me.qQueued = bit32.btest(fl, 0x80)
  me.slot = d[6] or 0
  local rawBc = d[7] or 0
  me.simFlying = bit32.btest(rawBc, 0x80)
  me.ch = decodeCh(rawBc)

  local aSeq = d[8] or 0
  me.alertType = d[10] or 0
  if lastAlertSeq >= 0 and aSeq ~= lastAlertSeq then
    alertFlashUntil = getTime() + 450
    if playHaptic then playHaptic(140, 40, 0) end
    if playTone then playTone(me.alertType == 4 and 420 or 1480, 160, 0) end
    setToast(me.alertType == 4 and "EMERGENCY STOP!" or ("CALLOUT: " .. me.heatLabel .. " ON " .. me.ch), 300)
  end
  lastAlertSeq = aSeq

  local fullNm = (#d >= 48) and readAscii(d, 39, 10) or "---"
  me.name = (fullNm ~= "---") and fullNm or readAscii(d, 11, 5)
  me.awayHeats = d[16] or 255
  me.heatLabel = readAscii(d, 17, 8)
  me.rank = d[25] or 0
  me.totalPilots = d[26] or 0
  me.metricCs = (d[27] or 0) + (d[28] or 0) * 256
  me.pbCs = (d[29] or 0) + (d[30] or 0) * 256
  me.lastCs = (d[31] or 0) + (d[32] or 0) * 256
  me.freq = (d[33] or 0) + (d[34] or 0) * 256
  local vSeq = d[35] or 0
  if lastVtxSeq >= 0 and vSeq ~= lastVtxSeq then
    setToast("VTX Synced -> " .. me.ch, 180)
  end
  lastVtxSeq = vSeq
  me.laps = d[36] or 0
  me.targetLaps = d[37] or 3
  local crossCnt = d[49] or 0
  local extFl = d[50] or 0
  local wonHoleshot = bit32.btest(extFl, 0x01)
  me.heatInReview  = bit32.btest(extFl, 0x02)
  me.heatConfirmed = bit32.btest(extFl, 0x04)
  me.seatFinished  = bit32.btest(extFl, 0x08)
  me.isQualifier   = bit32.btest(extFl, 0x10) or me.isOpenQual
  me.eliminated    = bit32.btest(extFl, 0x20)
  me.heatCountdown = bit32.btest(extFl, 0x40)
  me.heatPos = d[51] or 0
  me.heatPilots = d[52] or 0
  local lapAnnounced = false
  if me.lastAnnouncedLaps == nil or me.laps == 0 then
    me.lastAnnouncedLaps = me.laps
  elseif me.laps ~= me.lastAnnouncedLaps then
    me.lastAnnouncedLaps = me.laps
    if tab == 1 and me.raceConfirmed and not claimMode and me.lastCs > 0 then
      _P.announceLap(me.lastCs, me.pbCs, me.laps, me.targetLaps)
      lapAnnounced = true
    end
  end
  if me.lastCrossCount == nil or crossCnt == 0 then
    me.lastCrossCount = crossCnt
  elseif crossCnt ~= me.lastCrossCount then
    me.lastCrossCount = crossCnt
    if (not lapAnnounced) and tab == 1 and me.raceConfirmed and not claimMode then
      if me.laps == 0 and wonHoleshot then
        _P.announceHoleshot()
      else
        _P.beepCrossing()
      end
    end
  end
  me.cutline = d[38] or 4
  me.clockSec = (d[55] or 0) + (d[56] or 0) * 256
  hasEverConnected = true
  lastServerTick = getTime()
end

local function parseQueuePage(d)
  local fl = d[5] or 0
  local allHeats = bit32.btest(fl, 0x20)
  local q = allHeats and me.sched or me.q
  q.isOQ = (not allHeats) and bit32.btest(fl, 0x01)
  q.auto = (not allHeats) and bit32.btest(fl, 0x04)
  q.away = (not allHeats) and bit32.btest(fl, 0x08)
  q.queued = (not allHeats) and bit32.btest(fl, 0x10)
  if not allHeats then
    me.isOpenQual = q.isOQ
    me.qAuto, me.qAway, me.qQueued = q.auto, q.away, q.queued
  end
  local prevMyRel = q.myRel
  local tot = d[6] or 0
  q.total = tot
  q.curRel = d[7] or 255
  q.myRel = d[8] or 255
  handleAck(d[9] or 0)
  q.rev = d[10] or 0
  hasEverConnected = true
  lastServerTick = getTime()
  -- Keep optimistic seat edits on screen until the server acks our queue command
  local pend = (not allHeats) and txRetry and (txRetry.cmd == CMD_PILOT_JOIN_CELL or txRetry.cmd == CMD_PILOT_LEAVE or txRetry.cmd == CMD_PILOT_QUICK_JOIN or txRetry.cmd == CMD_PILOT_READY)
  if not pend then
    local first = d[11] or 0
    local nib = d[12] or 0
    for r = 0, 1 do
      local rel = first + r
      if rel < tot then
        local code = bit32.band(bit32.rshift(nib, 4 * r), 0x0F)
        local base = 13 + r * 22
        local lbl = readAscii(d, base, 6)
        local oldRow = q.rows[rel]
        local sameLbl = oldRow and oldRow.lbl == lbl
        local row = { lbl = lbl, st = bit32.band(code, 0x07), joinable = (not allHeats) and bit32.btest(code, 0x08), rev = q.rev, fullLoaded = true, seats = {} }
        for i = 1, 4 do
          local cb = base + 6 + (i - 1) * 4
          local bc = d[cb] or 0
          local seat = { ch = decodeCh(bit32.band(bc, 0x7F)), mine = bit32.btest(bc, 0x80), kind = 0, txt = "" }
          if (d[cb + 1] or 0) == 0 then
            seat.kind = d[cb + 2] or 2
          else
            seat.txt = readAscii(d, cb + 1, 3)
          end
          local oldSeat = sameLbl and oldRow.seats and oldRow.seats[i] or nil
          if oldSeat and oldSeat.kind == seat.kind and oldSeat.mine == seat.mine and oldSeat.txt == seat.txt then
            if oldSeat.fullName and oldSeat.fullName ~= "" then seat.fullName = oldSeat.fullName end
            if oldSeat.feederLbl and oldSeat.feederLbl ~= "" then seat.feederLbl = oldSeat.feederLbl end
          elseif seat.mine then
            local myNm = (me.name ~= "" and me.name ~= "---") and me.name or me.boundName
            if myNm and myNm ~= "" then seat.fullName = myNm end
          end
          if (seat.kind == 0 and (not seat.fullName or seat.fullName == ""))
            or (seat.kind == 3 and (not seat.feederLbl or seat.feederLbl == "")) then
            row.fullLoaded = false
          end
          row.seats[i] = seat
        end
        q.rows[rel] = row
      end
    end
  end
  for k in pairs(q.rows) do
    if k >= tot then q.rows[k] = nil end
  end
  q.seen = true
  local maxSc = math.max(0, tot - 5)
  if not q.scrollInit then
    local target = (q.myRel ~= 255 and q.myRel) or ((q.curRel ~= 255) and q.curRel) or 0
    q.scroll = math.max(0, math.min(maxSc, target - 1))
    q.scrollInit = true
  elseif (not allHeats) and q.myRel ~= 255 and q.myRel ~= prevMyRel and (q.myRel < q.scroll or q.myRel > q.scroll + 4) then
    q.scroll = math.max(0, math.min(maxSc, q.myRel - 1))
  end
  if q.scroll > maxSc then q.scroll = maxSc end
  uiDirty = true
end

local function parseBoardPage(d)
  if #d < 54 then return end
  if bit32.btest(d[5] or 0, 0x80) then
    if not me.claimFromSignIn then claimMode = false end
    parseQueuePage(d)
    return
  end
  hasEverConnected = true
  if not me.claimFromSignIn then claimMode = false end
  local fl = d[5] or 0
  me.isOpenQual = bit32.btest(fl, 0x01)
  me.hasMoreR = bit32.btest(fl, 0x04)
  me.hasPrevL = bit32.btest(fl, 0x08)
  me.boardStart = d[6] or 0
  me.boardCols = d[7] or 0
  handleAck(d[9] or 0)
  me.nowCol = d[10] or 255
  for c = 1, 3 do
    me.packNums[c] = d[10 + c] or c
  end
  for r = 1, 4 do
    me.rowCh[r] = decodeCh(d[14 + r] or 0x11)
  end
  if not me.qCache then me.qCache = {} end
  local reqOff = me.qLastPollOff or 0
  if me.nowCol < 250 then
    me.qBaseAbs = me.boardStart + me.nowCol
  elseif me.qBaseAbs == nil then
    me.qBaseAbs = math.max(0, me.boardStart - reqOff)
  end
  local baseAbs = me.qBaseAbs or 0
  for c = 1, me.boardCols do
    local absH = me.boardStart + c - 1
    local relH = absH - baseAbs
    local rowCells = {}
    for r = 1, 4 do
      local base = 19 + ((c - 1) * 4 + (r - 1)) * 3
      local b0 = d[base] or 0
      local cell = me.cells[c][r]
      if b0 == 0 then
        cell.st = 0; cell.txt = "+ JOIN"
      elseif b0 == 1 then
        cell.st = 1; cell.txt = "YOU"
      elseif b0 == 2 then
        cell.st = 2; cell.txt = "---"
      else
        cell.st = 3; cell.txt = readAscii(d, base, 3)
      end
      rowCells[r] = { st = cell.st, txt = cell.txt }
    end
    if relH >= 0 then
      me.qCache[relH] = {
        absHeat = absH,
        packNum = me.packNums[c],
        isNow = (me.nowCol == c - 1),
        isNext = (me.nowCol == c - 2),
        cells = rowCells,
      }
      if relH + 1 > (me.qKnownMax or 0) then
        me.qKnownMax = relH + 1
      end
    end
  end
  if (me.boardStart - baseAbs) + me.boardCols >= (me.qKnownMax or 0) then
    me.qHasMore = me.hasMoreR
  end
  lastServerTick = getTime()
end

local function parseStatsPage(d)
  if #d < 54 then return end
  if (d[6] or 0) == 0xFC then
    parseHeatDetailPage(d, me.sched)
    return
  end
  if not me.claimFromSignIn then claimMode = false end
  me.statCount = math.min(4, d[5] or 0)
  local rawCut = d[6] or 0
  me.cutline = bit32.band(rawCut, 0x7F)
  me.isQualCut = bit32.btest(rawCut, 0x80)
  me.rank = d[7] or 0
  handleAck(d[9] or 0)
  local prevTot = me.totalPilots or 0
  me.totalPilots = d[10] or 0
  if not me.statCache or me.totalPilots ~= prevTot then me.statCache, me.statFull = {}, {} end
  me.statFull = me.statFull or {}
  local cB0, cB1 = d[55] or 0, d[56] or 0
  for i = 1, 4 do
    local base = 11 + (i - 1) * 11
    local rf = d[base] or 0
    local isMe = bit32.btest(rf, 0x80)
    local rk = bit32.band(rf, 0x7F)
    local nm = me.statFull[rk] or readAscii(d, base + 1, 6)
    local mCs = (d[base + 7] or 0) + (d[base + 8] or 0) * 256
    local pCs = (d[base + 9] or 0) + (d[base + 10] or 0) * 256
    local cb = (i <= 2) and cB0 or cB1
    local colIdx = ((i % 2) == 1) and bit32.band(cb, 0x0F) or bit32.rshift(cb, 4)
    me.stats[i].isMe = isMe
    me.stats[i].rank = rk
    me.stats[i].name = nm
    me.stats[i].metricCs = mCs
    me.stats[i].pbCs = pCs
    me.stats[i].colIdx = colIdx
    if i <= me.statCount and rk > 0 then
      me.statCache[rk - 1] = { isMe = isMe, rank = rk, name = nm, metricCs = mCs, pbCs = pCs, colIdx = colIdx }
    end
  end
  hasEverConnected = true
  lastServerTick = getTime()
end

local function parseClaimPage(d)
  if #d < 55 then return end
  hasEverConnected = true
  if me.raceConfirmed then claimMode = true end
  me.claimCount = math.min(5, d[5] or 0)
  local respOff = d[6] or 0
  claimOffset = respOff
  local prevTotal = me.claimTotal or 0
  me.claimTotal = d[7] or 0
  if me.claimTotal ~= prevTotal or not me.claimCache then
    me.claimCache = {}
    if (me.claimScroll or 0) > math.max(0, me.claimTotal - 5) then
      me.claimScroll = math.max(0, me.claimTotal - 5)
    end
  end
  handleAck(d[9] or 0)
  for i = 1, 5 do
    local base = 11 + (i - 1) * 9
    local slot = d[base] or 0
    local bc = d[base + 1] or 0
    local hasElrs = bit32.btest(bc, 0x80)
    local ch = decodeCh(bit32.band(bc, 0x7F))
    local nm = readAscii(d, base + 2, 7)
    me.claimList[i].slot = slot
    me.claimList[i].hasElrs = hasElrs
    me.claimList[i].ch = ch
    me.claimList[i].name = nm
    if i <= me.claimCount and slot > 0 then
      me.claimCache[respOff + i - 1] = { slot = slot, hasElrs = hasElrs, ch = ch, name = nm }
    end
  end
  lastServerTick = getTime()
end

local function parseErrorPage(d)
  if #d < 24 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  local eSeq = d[5] or 0
  local sev = d[6] or 2
  handleAck(d[9] or 0)
  if eSeq ~= 0 and eSeq == lastErrSeq then return end
  lastErrSeq = eSeq
  local title = readAscii(d, 10, 12)
  local detail = readAscii(d, 22, 35)
  if title == "---" then title = "ACTION ERROR" end
  if detail == "---" then detail = "Server rejected command" end
  showErrorModal(title, detail, sev)
end

local function handleBpAck(ack)
  if ack ~= 0 and ack ~= bpAckSeq then
    bpAckSeq = ack
  end
  if ack ~= 0 and bpTxRetry and bpTxRetry.seq == ack then
    local cb = bpTxRetry.onAck
    bpTxRetry = nil
    if cb then cb() end
  end
end

local function parseBpLinkPage(d, now)
  local prevWifiState = bpWifiState
  bpWifiState = d[5] or 0
  if (prevWifiState == 2) ~= (bpWifiState == 2) then
    focusIdx = 0; modal = nil; errModal = nil; uiDirty = true
  end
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
    if bit32.btest(bpFlags, 0x40) then wifiMgr.atomicJoin = true end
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
  if #d >= 49 and (d[49] or 0) == 0xA5 then
    bpMdns = string.format("slaprf-link-%02x%02x.local", d[47] or 0, d[48] or 0)
  end
  if wifiMgr.open and wifiMgr.joinPhase == 1 then
    if bpWifiState == 3 and (now - (wifiMgr.joinStartTick or 0)) >= 150 then
      local failSsid = (wifiMgr.joinSsid ~= "" and wifiMgr.joinSsid) or (wifiMgr.selSsid ~= "" and wifiMgr.selSsid) or "Wi-Fi"
      wifiMgr.joinPhase = 0
      wifiMgr.autoClose = false
      wifiMgr.connectedUntilTick = 0
      _P.logEvent("RP", "WIFI_FAIL ssid=" .. failSsid .. " st=" .. tostring(bpWifiState))
      showErrorModal("CONNECTION FAILED", "Could not join " .. clipStr(failSsid, 14) .. " - check password", 2)
    elseif bpWifiState == 1 and (now - (wifiMgr.joinStartTick or 0)) >= 120 then
      wifiMgr.joinPhase = 2
      wifiMgr.connectedUntilTick = now + 600
      _P.logEvent("RP", "WIFI_OK ssid=" .. tostring(bpSsid) .. " ip=" .. tostring(bpIp))
      if playTone then playTone(1360, 60, 0) end
    end
  end
  lastBpTick = now
end

local function parseWifiScanPage(d, now)
  if #d < 54 then return end
  lastBpTick = now
  local prevWifiState = bpWifiState
  bpWifiState = d[5] or 0
  if (prevWifiState == 2) ~= (bpWifiState == 2) then
    focusIdx = 0; modal = nil; errModal = nil; uiDirty = true
  end
  local fl = d[6] or 0
  wifiMgr.serverKnown = bit32.btest(fl, 0x01)
  wifiMgr.scanning    = bit32.btest(fl, 0x02)
  wifiMgr.savedView   = bit32.btest(fl, 0x04)
  wifiMgr.connecting  = bit32.btest(fl, 0x08)
  if bit32.btest(fl, 0x40) then wifiMgr.atomicJoin = true end
  handleBpAck(d[7] or 0)
  wifiMgr.offset = d[8] or 0
  wifiMgr.total = d[9] or 0
  wifiMgr.savedCount = d[10] or 0
  for s = 1, 2 do
    local base = 11 + (s - 1) * 22
    local nf = d[base] or 0
    local r = wifiMgr.rows[s]
    r.present    = bit32.btest(nf, 0x01)
    r.secured    = bit32.btest(nf, 0x02)
    r.saved      = bit32.btest(nf, 0x04)
    r.connected  = bit32.btest(nf, 0x08)
    r.connecting = bit32.btest(nf, 0x10)
    r.rssi       = d[base + 1] or 0
    local nm = readAscii(d, base + 2, 20)
    r.ssid = (r.present and nm ~= "---") and nm or ""
    if r.connected and r.ssid ~= "" then bpSsid = r.ssid end
  end
  if wifiMgr.open and wifiMgr.joinPhase > 0 then
    if bpWifiState == 3 and (now - (wifiMgr.joinStartTick or 0)) >= 150 then
      local failSsid = (wifiMgr.joinSsid ~= "" and wifiMgr.joinSsid) or (wifiMgr.selSsid ~= "" and wifiMgr.selSsid) or "Wi-Fi"
      wifiMgr.joinPhase = 0
      wifiMgr.autoClose = false
      wifiMgr.connectedUntilTick = 0
      showErrorModal("CONNECTION FAILED", "Could not join " .. clipStr(failSsid, 14) .. " - check password", 2)
    elseif bpWifiState == 1 and wifiMgr.joinPhase == 1 and (now - (wifiMgr.joinStartTick or 0)) >= 120 then
      wifiMgr.joinPhase = 2
      wifiMgr.connectedUntilTick = now + 600
      if playTone then playTone(1360, 60, 0) end
    end
  end
end

local function submitKeyboardInput()
  local trimmed = string.gsub(string.gsub(kbText, "^%s+", ""), "%s+$", "")
  if kbMode == "filter" then
    me.claimFilter = trimmed
    me.claimCache = {}
    me.claimScroll = 0
    claimOffset = 0
    kbMode = nil
    focusIdx = 0
    sendCmd(0x4D, 0, 0, trimmed ~= "" and ("Filter: " .. clipStr(trimmed, 12)) or "Cleared Filter", trimmed)
    lastPollTick = 0
  elseif kbMode == "verify_phrase" then
    if trimmed == "" then
      showErrorModal("EMPTY PHRASE", "Enter this pilot's ELRS binding phrase", 1)
      return
    end
    local vp = me.verifyPilot
    me.verifyPilot = nil
    kbMode = nil
    focusIdx = 0
    if vp and vp.slot > 0 then
      local fromSignIn = me.claimFromSignIn
      claimMode = false
      me.claimFromSignIn = false
      me.boundName = vp.name
      me.uidBound = true
      me.identityConfirmed = not fromSignIn
      if me.switchingPilot then
        me.switchingPilot = false
        tab = 0
        sendCmd(CMD_PILOT_CLAIM, vp.slot, 3, "Verifying " .. vp.name, trimmed)
      else
        sendCmd(CMD_PILOT_CLAIM, vp.slot, 0x13, "Paired " .. vp.name, trimmed)
      end
      lastPollTick = 0
    end
  elseif kbMode == "phrase" then
    if trimmed == "" then
      showErrorModal("EMPTY PHRASE", "Enter your ELRS binding phrase", 1)
      return
    end
    kbMode = nil
    focusIdx = 0
    sendCmd(0x4B, 0, 0, "Saved ELRS Phrase", trimmed)
    lastPollTick = 0
  elseif kbMode == "wifi_pass" then
    local pass = kbText
    local ssid = wifiMgr.selSsid or ""
    local useSaved = (wifiMgr.selSaved and pass == "") and 1 or 0
    kbMode = nil
    wifiMgr.kbPeekUntil = 0
    wifiMgr.awaitingPass = false
    wifiMgr.autoClose = true
    wifiMgr.joinPhase = 1
    wifiMgr.joinStartTick = getTime()
    wifiMgr.joinSsid = ssid
    wifiMgr.connectedUntilTick = 0
    focusIdx = IS_COLOR and 0 or 1
    if wifiMgr.atomicJoin and #ssid > 0 and #ssid <= 32 and (#ssid + #pass) <= 48 then
      _P.logEvent("RP", "WIFI_JOIN 0x0B ssid=" .. ssid .. " plen=" .. tostring(#pass))
      sendBpCmd(0x0B, #ssid, useSaved, nil, ssid .. pass)
    elseif #ssid > 0 then
      _P.logEvent("RP", "WIFI_JOIN 0x04+0x05 ssid=" .. ssid .. " plen=" .. tostring(#pass))
      sendBpCmd(CMD_BP_WIFI_SET_SSID, 0, 0, nil, ssid, function()
        sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass, nil, true)
      end)
    else
      _P.logEvent("RP", "WIFI_JOIN 0x05 plen=" .. tostring(#pass))
      sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass)
    end
  elseif kbMode == "wifi_ssid" then
    if trimmed == "" then
      showErrorModal("EMPTY SSID", "Type the 2.4 GHz Wi-Fi name", 1)
      return
    end
    wifiMgr.selSsid = trimmed
    wifiMgr.selSaved = false
    openKeyboard("wifi_manual_pass", "")
  elseif kbMode == "wifi_manual_pass" then
    local pass = kbText
    local ssid = wifiMgr.selSsid or ""
    kbMode = nil
    wifiMgr.kbPeekUntil = 0
    wifiMgr.awaitingPass = false
    wifiMgr.autoClose = true
    wifiMgr.joinPhase = 1
    wifiMgr.joinStartTick = getTime()
    wifiMgr.joinSsid = ssid
    wifiMgr.connectedUntilTick = 0
    focusIdx = IS_COLOR and 0 or 1
    if wifiMgr.atomicJoin and #ssid > 0 and #ssid <= 32 and (#ssid + #pass) <= 48 then
      sendBpCmd(0x0B, #ssid, 0, nil, ssid .. pass)
    elseif #ssid > 0 then
      sendBpCmd(CMD_BP_WIFI_SET_SSID, 0, 0, nil, ssid, function()
        sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, 0, nil, pass, nil, true)
      end)
    else
      sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, 0, nil, pass)
    end
  elseif kbMode == "server_ip" then
    kbMode = nil
    focusIdx = IS_COLOR and 0 or 1
    if trimmed == "" or string.lower(trimmed) == "auto" then
      bpServerIp = ""
      bpFlags = bit32.band(bpFlags, 0xDF)
      sendBpCmd(CMD_BP_SET_SERVER_IP, 1, 0, "Auto LAN discovery enabled", "")
    else
      bpServerIp = string.match(trimmed, "^([^:]+)") or trimmed
      bpFlags = bit32.bor(bpFlags, 0x20)
      sendBpCmd(CMD_BP_SET_SERVER_IP, 0, 0, "Target -> " .. clipStr(trimmed, 18), trimmed)
    end
  elseif kbMode == "server_auth" then
    kbMode = nil
    focusIdx = IS_COLOR and 0 or 1
    if trimmed == "" then
      sendBpCmd(CMD_BP_SET_AUTH, 1, 0, "Cleared server login", "")
    else
      sendBpCmd(CMD_BP_SET_AUTH, 0, 0, "Authenticating with SlapRF...", trimmed)
    end
  elseif kbMode == "callsign" then
    if trimmed == "" then
      showErrorModal("EMPTY CALLSIGN", "Type at least 1 character", 1)
      return
    end
    local fromSignIn = me.claimFromSignIn
    kbMode = nil
    claimMode = false
    me.claimFromSignIn = false
    me.boundName = clipStr(trimmed, 14)
    me.uidBound = true
    me.identityConfirmed = not fromSignIn
    focusIdx = IS_COLOR and 0 or 1
    if me.switchingPilot then
      me.switchingPilot = false
      tab = 0
      sendCmd(CMD_PILOT_CREATE, 0, 0, "Created " .. clipStr(trimmed, 12), trimmed)
    else
      sendCmd(CMD_PILOT_CREATE, 0, 0x10, "Paired " .. clipStr(trimmed, 12), trimmed)
    end
    lastPollTick = 0
  end
end

local function selectWifiRow(slotPos, editPass)
  local r = wifiMgr.rows[slotPos]
  if not r or not r.present or r.ssid == "" then return end
  local absIdx = wifiMgr.offset + (slotPos - 1)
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
    if wasStartup then me.identityConfirmed = false; me.raceConfirmed = false end
    focusIdx = 0
    lastPollTick = 0
    uiDirty = true
    return
  end
  if not editPass and not r.secured then
    wifiMgr.autoClose = true
    wifiMgr.joinPhase = 1
    wifiMgr.joinStartTick = getTime()
    wifiMgr.joinSsid = r.ssid
    wifiMgr.connectedUntilTick = 0
    sendBpCmd(CMD_BP_WIFI_JOIN_IDX, absIdx, 2, nil, r.ssid)
  elseif not editPass and r.saved then
    wifiMgr.autoClose = true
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
      sendBpCmd(0x09, absIdx, wifiMgr.savedView and 1 or 0, nil, r.ssid, nil, true)
    end
  end
end

local function pollTelemetry()
  if not crossfireTelemetryPop then return end
  local now = getTime()
  for _ = 1, 8 do
    local cmd, d = crossfireTelemetryPop()
    if cmd == nil then break end
    if cmd == CRSF_WRITE and d and d[1] == RADIO_ADDR and d[2] == BP_ADDR and d[3] == 0x53 then
      local _preDirty = uiDirty
      local _chg = _P.frameChanged(wifiMgr, d)
      uiDirty = true
      if d[4] == PAGE_RACE_MAIN then parseMainPage(d)
      elseif d[4] == PAGE_RACE_BOARD then parseBoardPage(d)
      elseif d[4] == PAGE_RACE_STATS then me.statsSeen = true; parseStatsPage(d)
      elseif d[4] == 0x21 and #d >= 54 then
        handleAck(d[8] or 0); me.statFull = me.statFull or {}
        for i = 1, math.min(4, d[6] or 0) do
          local b = 9 + (i - 1) * 12; local rk, nm = bit32.band(d[b] or 0, 0x7F), readAscii(d, b + 1, 11)
          if rk > 0 and nm ~= "" and nm ~= "---" then
            me.statFull[rk] = nm
            if me.statCache and me.statCache[rk - 1] then me.statCache[rk - 1].name = nm end
            for j = 1, 4 do if me.stats[j] and me.stats[j].rank == rk then me.stats[j].name = nm end end
          end
        end
        hasEverConnected = true; lastServerTick = now
      elseif d[4] == PAGE_CLAIM_UID then parseClaimPage(d)
      elseif d[4] == PAGE_ERROR then parseErrorPage(d)
      elseif d[4] == _P.PAGE_ADMIN_NOTICE then
        hasEverConnected = true; lastServerTick = now
        _P.handleAdminNotice(d, {
          readAscii = readAscii, onAck = handleAck,
          sendAck = function(cmd, a0) pushCRSF(0, cmd, a0, 0) end,
          onToast = setToast, onModal = showErrorModal,
          onLogout = function(m)
            me.identityConfirmed = false; me.raceConfirmed = false; tab = 0; focusIdx = 0
            setToast(m, 220)
            if unifiedMode then switchViewReq = "BACK_TO_PROFILE" end
            uiDirty = true
          end,
        })
      elseif d[4] == PAGE_BP_WIFI then parseWifiScanPage(d, now)
      elseif d[4] == 0x0E and #d >= 6 then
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
      elseif d[4] == PAGE_BP_LINK and #d >= 10 then parseBpLinkPage(d, now)
      end
      if not _chg then uiDirty = _preDirty end
    end
  end

  local offlineNow = isOfflineOverlayActive(now)
  if offlineNow ~= wasOfflineOverlay then
    wasOfflineOverlay = offlineNow
    uiDirty = true
    if offlineNow then
      modal = nil
      txRetry = nil
      focusIdx = 1
      _P.logEvent("RP", "LINK_LOST bpSt=" .. tostring(bpWifiState) .. " ip=" .. tostring(bpIp))
      if playTone then playTone(300, 160, 0) end
    else
      focusIdx = IS_COLOR and 0 or 1
      _P.logEvent("RP", "LINK_OK ip=" .. tostring(bpIp))
      setToast("Reconnected to SlapRF", 130)
      if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate caches after reconnect/server restart.
      me.claimCache = {}
      me.qCache = {}
      lastPollTick = 0
    end
  end

  local hwArmedNow = isQuadArmed(true)
  if hwArmedNow ~= lastArmedState then
    lastArmedState = hwArmedNow
    uiDirty = true
    if isLinkOnline(now) and me.slot > 0 then
      local seq = nextSeq
      nextSeq = (nextSeq % 250) + 1
      pushCRSF(seq, CMD_PILOT_ARM_STATE, hwArmedNow and 1 or 0, 0)
      lastPollTick = 0
    end
  end

  if bpTxRetry then
    if now >= bpTxRetry.nextTick then
      if bpTxRetry.left > 0 then
        local ok = pushCRSF(bpTxRetry.seq, bpTxRetry.cmd, bpTxRetry.a0, bpTxRetry.a1, bpTxRetry.extra)
        if ok then
          bpTxRetry.left = bpTxRetry.left - 1
          bpTxRetry.nextTick = now + 22
        elseif (bpTxRetry.busyLeft or 0) > 0 then
          bpTxRetry.busyLeft = bpTxRetry.busyLeft - 1
          bpTxRetry.nextTick = now + 2
        else
          bpTxRetry = nil
        end
      else
        bpTxRetry = nil
      end
    end
    return
  end

  if wifiMgr.open then
    if kbMode then
      if wifiMgr.awaitingPass and now >= (wifiMgr.awaitingUntil or 0) then
        wifiMgr.awaitingPass = false
      end
      return
    end
    if wifiMgr.joinPhase == 2 and wifiMgr.autoClose and now >= wifiMgr.connectedUntilTick and wifiMgr.serverKnown then
      local wasStartup = wifiMgr.startup
      wifiMgr.open = false
      wifiMgr.startup = false
      wifiMgr.autoClose = false
      wifiMgr.joinPhase = 0
      if wasStartup then me.identityConfirmed = false; me.raceConfirmed = false end
      kbMode = nil
      focusIdx = IS_COLOR and 0 or 1
      setToast("Connected to " .. (bpSsid ~= "" and bpSsid or "Wi-Fi"), 150)
      lastPollTick = 0
      uiDirty = true
    else
      local wpPeriod = (wifiMgr.joinPhase > 0) and 20 or 35
      if (now - lastPollTick) >= wpPeriod then
        lastPollTick = now
        wifiMgr.pollAlt = 1 - (wifiMgr.pollAlt or 0)
        if wifiMgr.pollAlt == 1 then
          pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
        else
          pushCRSF(0, CMD_POLL, PAGE_BP_WIFI, bit32.band(wifiMgr.offset, 0x1F))
        end
      end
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

  if txRetry then
    if now >= txRetry.nextTick then
      if txRetry.left > 0 and isLinkOnline(now) then
        local ok = pushCRSF(txRetry.seq, txRetry.cmd, txRetry.a0, txRetry.a1, txRetry.extra)
        if ok then
          txRetry.left = txRetry.left - 1
          txRetry.nextTick = now + 45
        elseif (txRetry.busyLeft or 0) > 0 then
          txRetry.busyLeft = txRetry.busyLeft - 1
          txRetry.nextTick = now + 2
        else
          txRetry = nil
        end
      else
        local failedLabel = txRetry.label
        txRetry = nil
        if isLinkOnline(now) then
          showErrorModal("CMD TIMEOUT", "No ACK for " .. clipStr(failedLabel or "command", 22), 2)
        end
      end
    end
    return
  end

  local fastScan = (not hasEverConnected) or offlineNow
  local qUrgent = false
  local qPg, qOff = nil, nil
  if not kbMode and (tab == 2 or tab == 5) and not claimMode and me.identityConfirmed and me.raceConfirmed and not fastScan then
    qPg, qOff, qUrgent = nextQueueTarget(tab == 5, false)
  end
  local warmPg, warmOff = nil, nil
  if not kbMode and tab == 0 and not claimMode and me.identityConfirmed and me.raceConfirmed and not fastScan and me.hasActiveRace then
    if me.isOpenQual and not me.q.seen then
      warmPg, warmOff = nextQueueTarget(false, false)
    elseif not me.sched.seen then
      warmPg, warmOff = nextQueueTarget(true, false)
    elseif not me.statsSeen then
      warmPg, warmOff = PAGE_RACE_STATS, 0
    end
  end
  local flyingLive = (tab == 1 and me.raceConfirmed and not claimMode and _P.getLapAudioMode() > 0 and (me.heatRunning or isQuadArmed()))
  if flyingLive then warmPg = nil end
  local pollPeriod = kbMode and 90 or (fastScan and 35 or (qUrgent and 6 or (flyingLive and 12 or (warmPg and 10 or 40))))
  if (now - lastPollTick) >= pollPeriod then
    lastPollTick = now
    if fastScan then
      wifiMgr.offAlt = 1 - (wifiMgr.offAlt or 0)
      if wifiMgr.offAlt == 1 then
        pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
        return
      end
    end
    local pid, rawOff
    if qPg ~= nil then
      pid, rawOff = nextQueueTarget(tab == 5, true)
    elseif warmPg ~= nil then
      me.menuWarmAlt = 1 - (me.menuWarmAlt or 0)
      if me.menuWarmAlt == 1 then
        if me.isOpenQual and not me.q.seen then
          pid, rawOff = nextQueueTarget(false, true)
        elseif not me.sched.seen then
          pid, rawOff = nextQueueTarget(true, true)
        else
          pid, rawOff = warmPg, warmOff
        end
      else
        pid = activePageId()
        rawOff = activeOffset()
      end
    else
      pid = claimMode and PAGE_CLAIM_UID or activePageId()
      rawOff = activeOffset()
    end
    local poff = composePollOffset(rawOff, now, fastScan)
    pushCRSF(0, CMD_POLL, pid, poff)
  end
end

local function fmtCs(cs)
  if not cs or cs <= 0 then return "--" end
  return string.format("%.2fs", cs / 100.0)
end

-- ===================== 480x272 COLOR TOUCH UI (SlapRF Matte Carbon + Volt) =====================
-- Fast STM32 rounded box: only 2 lv_canvas_draw_rect calls + direct-RAM lcd.drawPoint corner sculpting!
local function drawBox(x, y, w, h, bg, bord, r, outerBg) return _P.drawBox(x, y, w, h, bg, bord, r, outerBg, C_BG) end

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

local function drawSegmentedTabs(tabs, activeIdx, onSelect, startX, totalW)
  _P.drawSegmentedTabs(buttons, focusIdx, tabs, activeIdx, onSelect, startX or 8, totalW or 258, {
    BG = C_BG, SURF = C_SURF, SURF3 = C_SURF3, BORDER = C_BORDER, BORD_HI = C_BORD_HI, ACCENT = C_ACCENT, TEXT = C_TEXT, TEXT2 = C_TEXT2,
  }, false)
end

local drawChevron = _P.drawChevron

local function addNavBtn(x, y, w, h, lbl, chevDir, bg, fg, bord, fn, hitKey, smallFont, radius, outerBg, disabled)
  local rad = radius or (h < 34 and 5 or 8)
  local bBg = disabled and C_DIS_BG or bg
  local defBord = disabled and C_DIS_BORD or (bord or C_BORD_HI)
  local tFg = disabled and C_DIS_TEXT or fg
  local cy = y + math.floor(h / 2)
  local function paint(foc)
    drawBox(x, y, w, h, bBg, (foc and not disabled) and C_ACCENT or defBord, rad, outerBg)
    if lbl == "" then
      drawChevron(x + math.floor(w / 2), cy, chevDir, 5, tFg)
    else
      local fh = smallFont and FH_SML or FH_STD
      local textShift = (chevDir < 0) and 6 or -6
      lcd.drawText(x + math.floor(w / 2) + textShift, vcenter(y, h, fh), lbl, btnTextFlags(tFg, smallFont))
      local chevX = (chevDir < 0) and (x + 11) or (x + w - 12)
      drawChevron(chevX, cy, chevDir, smallFont and 4 or 5, tFg)
    end
  end
  if not disabled then
    local idx = #buttons + 1
    buttons[idx] = { x=x, y=y, w=w, h=h, label=lbl ~= "" and lbl or (hitKey or "NAV"), target=hitKey or lbl, action=fn, repaint=paint }
    if lbl == "" and chevDir < 0 then buttons[idx].isBack = true end
    paint(focusIdx == idx)
  else
    paint(false)
  end
end

local drawBtnIcon = _P.drawBtnIcon

local measureTextW = _P.measureTextW

local function addIconBtn(x, y, w, h, lbl, iconKind, iconCol, bg, fg, bord, fn, hitKey, smallFont, radius, outerBg)
  local idx = #buttons + 1
  local rad = radius or (h < 34 and 5 or 8)
  local fh = smallFont and FH_SML or FH_STD
  local defBord = bord or C_BORD_HI
  local hasIcon = (iconKind and iconKind ~= "")
  local szFl = smallFont and SMLSIZE or BOLD
  local isLg = (h >= 38)
  local iconW, gap = isLg and 16 or 11, 10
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

local drawDotsText = _P.drawDotsText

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

local function drawHomeTile(x, y, w, h, title, sub, badgeTxt, badgeCol, badgeBg, badgeBord, accentBar, isNav, fn, hitKey, disabled)
  local foc = false
  if not disabled then
    local idx = #buttons + 1
    buttons[idx] = { x=x, y=y, w=w, h=h, label=title, target=hitKey or title, action=fn }
    foc = (focusIdx == idx)
  end
  local tileBg = disabled and C_DIS_BG or C_SURF
  local tileBord = disabled and C_DIS_BORD or (foc and C_ACCENT or (accentBar and C_BORD_HI or C_BORDER))
  drawBox(x, y, w, h, tileBg, tileBord, 8)
  if accentBar and not disabled then
    lcd.drawFilledRectangle(x + 6, y + 10, 3, h - 20, accentBar)
  end
  local tx = (accentBar and not disabled) and (x + 16) or (x + 12)
  lcd.drawText(tx, y + 10, title, (disabled and C_DIS_TEXT or C_TEXT) + BOLD)
  lcd.drawText(tx, y + 35, sub, (disabled and C_DIS_TEXT or C_MUTED) + SMLSIZE)
  if badgeTxt and badgeTxt ~= "" then
    local bw = math.max(46, measureTextW(badgeTxt, SMLSIZE, true) + 16)
    local bx = x + w - bw - 10
    drawPill(bx, y + 9, bw, 21, badgeTxt, disabled and C_DIS_TEXT or (badgeCol or C_TEXT2), disabled and C_DIS_BG or (badgeBg or C_SURF2), disabled and C_DIS_BORD or (badgeBord or C_BORD_HI), tileBg)
  end
  if isNav then
    drawChevron(x + w - 15, y + h - 20, 1, 4, disabled and C_DIS_TEXT or C_MUTED)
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
      appTitle = "SlapRF  |  Race Pilot", splashBadge = "RACE  |  PILOT", splashPillW = 156,
      srvLabel = "3. SlapRF Race Server", discoverTitle = "DISCOVERING SLAPRF SERVER", discoverSub = "Automatic LAN discovery via mDNS (_slaprf._tcp) & UDP :5489", discoverFooter = "Pilot screen opens automatically as soon as SlapRF responds  |  RTN exits",
      getButtons = function() return buttons end,
      getFocus = function() return focusIdx end,
      setFocus = function(v) focusIdx = tonumber(v) or 0 end,
      getKb = function() return { mode=kbMode, text=kbText, layer=kbLayer } end,
      setKbText = function(v) kbText = v end,
      setKbLayer = function(v) kbLayer = v end,
      closeKb = function() kbMode = nil; focusIdx = 0 end,
      openKb = openKeyboard, submitKb = submitKeyboardInput,
      openWifi = openWifiManager, selectWifiRow = selectWifiRow, sendBpCmd = sendBpCmd,
      onWifiStartupDone = function() me.identityConfirmed = false; me.raceConfirmed = false end,
      triggerPoll = function() lastPollTick = 0; uiDirty = true end,
      getNet = function() return { bpWifiState=bpWifiState, bpIp=bpIp, bpSsid=bpSsid, bpMdns=bpMdns, bpFlags=bpFlags, bpServerIp=bpServerIp, bpServerPort=bpServerPort, lastBpTick=lastBpTick, toastMsg=toastMsg, toastUntil=toastUntil, bootTick=bootTick, splashTicks=SPLASH_TICKS } end,
      getKbMeta = function(m)
        if m == "filter" then
          return { maxLen=12, title="Search or Add Pilot", pill="SEARCH", placeholder="Type part of your callsign...", submit="SEARCH", footer="Tap keys or roll wheel  |  RTN cancels" }
        elseif m == "verify_phrase" then
          local vn = (me.verifyPilot and me.verifyPilot.name) or "Pilot"
          return { maxLen=32, title="Verify: "..clipStr(vn, 14), pill="ELRS KEY", placeholder="Enter pilot's ELRS binding phrase...", submit="VERIFY & CLAIM", footer="Verifies against pilot's hashed 6-byte ELRS UID" }
        elseif m == "phrase" then
          return { maxLen=32, title="ELRS Binding Phrase", pill="ELRS UID", placeholder="Type your ELRS binding phrase...", submit="SAVE PHRASE", footer="Syncs SlapRF OSD/VTX & locks profile" }
        elseif m == "callsign" then
          return { maxLen=12, title="New Pilot Callsign", pill="PAIR RADIO", placeholder="Type your callsign...", submit="CREATE PILOT", footer="Creates pilot in SlapRF & pairs this radio's ELRS UID" }
        elseif m == "wifi_ssid" then
          return { maxLen=32, title="Hidden 2.4 GHz SSID", pill="2.4GHZ WI-FI", placeholder="Type 2.4 GHz network SSID...", submit="NEXT: PASS", footer="Saved to radio backpack (remembers up to 5 Wi-Fi networks)" }
        elseif m == "wifi_pass" or m == "wifi_manual_pass" then
          return { maxLen=48, title="Wi-Fi: "..clipStr(wifiMgr.selSsid, 15), pill="2.4GHZ WI-FI", placeholder="Type Wi-Fi password (blank = open)...", submit="JOIN WI-FI", footer="Saved to radio backpack (remembers up to 5 Wi-Fi networks)" }
        elseif m == "server_ip" then
          return { maxLen=36, isSrvIp=true, title="SlapRF Server IP / Host", pill="MANUAL LINK", placeholder="e.g. 192.168.1.50 (blank = auto)...", submit="SAVE TARGET", footer="Leave blank and tap AUTO LAN to restore mDNS/UDP discovery" }
        end
        return { maxLen=44, title="SlapRF Server Login", pill="HTTP 401 AUTH", placeholder="Type password or user:password...", submit="LOGIN", footer="Stored on backpack; type user:pass or password only" }
      end,
    }
  end
  return wifiMgr._ctx
end

local function drawColorKeyboardScreen(now) _N.drawKeyboard(getNetCtx(), now) end
local function drawColorWifiManagerScreen(now) _N.drawWifiManager(getNetCtx(), now) end
local function drawColorDiscoveryScreen(now) _N.drawDiscovery(getNetCtx(), now) end

local function drawColorSplashScreen(now) _N.drawSplash(getNetCtx(), now) end

local function drawColorUI(now)
  if not splashDone then
    drawColorSplashScreen(now)
    return
  end
  local _ovOpen = (isOfflineOverlayActive(now) or (me.dncConfirm ~= nil) or (errModal ~= nil) or unpairConfirm)
  local _savedFocus = focusIdx
  if _ovOpen then focusIdx = 0 end
  local _skipCarouselBg = (bpWifiState ~= 2 and not wifiMgr.open and not isDiscoveringInitial() and not kbMode and not claimMode and me.identityConfirmed and me.raceConfirmed and tab == 0 and _P.getMenuStyle() == "carousel")
  lcd.drawFilledRectangle(0, 0, LCD_W, 36, C_SURF)
  lcd.drawFilledRectangle(0, 35, LCD_W, 1, C_BORDER)
  if not _skipCarouselBg then
    lcd.drawFilledRectangle(0, 36, LCD_W, LCD_H - 36, C_BG)
  end

  local function performRaceCheckout(goClaimAfter)
    me.dncConfirm = nil
    me.switchingPilot = false
    me.identityConfirmed = false
    me.raceConfirmed = false
    me.hasRunRaceHeat = false
    tab = 0
    claimMode = goClaimAfter and true or false
    if goClaimAfter then
      me.slot = 0
      me.boundName = ""
      me.uidBound = false
      me.claimCache = {}
      me.claimScroll = 0
      claimOffset = 0
      sendCmd(CMD_PILOT_UNBIND, 3, 0, "Unpaired Radio")
    else
      sendCmd(CMD_PILOT_UNBIND, 3, 2, me.authOn and "Signed Out" or "Switched")
    end
    focusIdx = 0
    lastPollTick = 0
  end

  local function renderColorOverlayModal()
    if not isOfflineOverlayActive(now) and not me.dncConfirm and not errModal and not unpairConfirm then return end
    buttons = {}
    lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, C_BG, 4)
    local mx, my, mw, mh = 56, 54, 368, 164
    if isOfflineOverlayActive(now) then
      drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
      lcd.drawText(mx + 16, my + 13, "CONNECTION LOST", C_TEXT + BOLD)
      drawPill(mx + mw - 88, my + 12, 76, 22, "OFFLINE", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
      local diag1 = "Cannot reach SlapRF server over Wi-Fi."
      if (now - lastBpTick) > 500 and lastServerTick == 0 then
        diag1 = "No telemetry from internal ELRS Backpack."
      elseif bpWifiState == 2 then
        diag1 = "Not connected to Wi-Fi yet."
      elseif bpWifiState == 3 then
        diag1 = "Wi-Fi password failed."
      elseif bpWifiState == 0 or bpIp == "0.0.0.0" then
        diag1 = "Backpack Wi-Fi is connecting to router..."
      else
        diag1 = "No heartbeat from server (IP " .. bpIp .. ")."
      end
      lcd.drawText(mx + 16, my + 56, diag1, C_TEXT + SMLSIZE)
      lcd.drawText(mx + 16, my + 76, "Join Wi-Fi or retry SlapRF server link.", C_TEXT + SMLSIZE)
      if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
      addBtn(mx + 20, my + 114, 158, 36, "JOIN WI-FI", C_SURF2, C_TEXT, C_BORD_HI, function()
        openWifiManager(true)
      end, "MODAL_WIFI", true, 6, C_SURF)
      local retrying = now < (wifiMgr.retryUntilTick or 0)
      local rPhase = math.floor(now / 25) % 4
      addBtn(mx + 190, my + 114, 158, 36, retrying and "" or "RETRY NOW", C_SURF2, C_TEXT, C_BORD_HI, function()
        wifiMgr.retryUntilTick = getTime() + 240
        lastPollTick = 0
        uiDirty = true
      end, "MODAL_RETRY", true, 6, C_SURF)
      if retrying then
        drawDotsText(mx + 190 + 79, vcenter(my + 114, 36, FH_SML), "RETRYING", rPhase, C_TEXT, SMLSIZE, true)
      end
    elseif unpairConfirm then
      drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
      lcd.drawText(mx + 16, my + 13, "UNPAIR RADIO?", C_TEXT + BOLD)
      drawPill(mx + mw - 88, my + 12, 76, 22, "CONFIRM", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
      lcd.drawText(mx + 16, my + 56, "This will remove your binding phrase from your", C_TEXT + SMLSIZE)
      lcd.drawText(mx + 16, my + 76, "pilot profile in SlapRF. Do you want to continue?", C_TEXT + SMLSIZE)
      if focusIdx < 1 or focusIdx > 2 then focusIdx = 0 end
      addBtn(mx + 16, my + 114, 160, 36, "CANCEL", C_SURF2, C_TEXT2, C_BORDER, function()
        unpairConfirm = false
        focusIdx = 0
        uiDirty = true
      end, "UNPAIR_CANCEL", true, 6, C_SURF)
      addBtn(mx + 186, my + 114, 166, 36, "UNPAIR", C_SURF3, C_TEXT, C_BORD_HI, function()
        unpairConfirm = false
        if me.hasRunRaceHeat then
          me.dncConfirm = { goClaim = true }
          focusIdx = 0
          uiDirty = true
        else
          performRaceCheckout(true)
        end
      end, "UNPAIR_CONFIRM", true, 6, C_SURF)
    elseif me.dncConfirm then
      local goClaim = me.dncConfirm.goClaim
      drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
      lcd.drawText(mx + 16, my + 13, "FORFEIT & SIGN OUT?", C_TEXT + BOLD)
      drawPill(mx + mw - 88, my + 12, 76, 22, "DNC", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
      lcd.drawText(mx + 16, my + 52, me.authOn and "You have heats in this ongoing race. Signing out" or "You have heats in this ongoing race. Switching", C_TEXT + SMLSIZE)
      lcd.drawText(mx + 16, my + 74, "forfeits and marks you Did Not Complete (DNC).", C_TEXT + SMLSIZE)
      if focusIdx < 1 or focusIdx > 2 then focusIdx = 0 end
      addBtn(mx + 16, my + 114, 160, 36, "CANCEL", C_SURF2, C_TEXT2, C_BORDER, function()
        me.dncConfirm = nil
        focusIdx = 0
        uiDirty = true
      end, "DNC_CANCEL", true, 6, C_SURF)
      addBtn(mx + 186, my + 114, 166, 36, "FORFEIT (DNC)", C_SURF3, C_TEXT, C_BORD_HI, function()
        performRaceCheckout(goClaim)
      end, "DNC_CONFIRM", true, 6, C_SURF)
    else
      local isWarn = (errModal.sev == 1)
      local accent = C_TEXT2
      local bord = C_BORD_HI
      local badgeBg = C_SURF2
      drawBox(mx, my, mw, mh, C_SURF, bord, 8, C_BG)
      lcd.drawText(mx + 16, my + 13, errModal.title, C_TEXT + BOLD)
      drawPill(mx + mw - 88, my + 12, 76, 22, isWarn and "NOTICE" or "ERROR", accent, badgeBg, bord, C_SURF)
      lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
      local l1, l2 = splitModalLines(errModal.msg, 36)
      lcd.drawText(mx + 16, my + 52, l1, C_TEXT + SMLSIZE)
      if l2 and l2 ~= "" then
        lcd.drawText(mx + 16, my + 74, l2, C_TEXT + SMLSIZE)
      end
      focusIdx = 0
      addBtn(mx + 16, my + 114, mw - 32, 36, "DISMISS", C_SURF2, C_TEXT, C_BORD_HI, function()
        errModal = nil
        focusIdx = 0
        uiDirty = true
      end, "MODAL_DISMISS", true, 6, C_SURF)
    end
  end

  if bpWifiState == 2 then
    _N.drawApMode(getNetCtx(), now)
    return
  end

  if wifiMgr.open then
    drawColorWifiManagerScreen(now)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  if isDiscoveringInitial() then
    drawColorDiscoveryScreen(now)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  if kbMode then
    drawColorKeyboardScreen(now)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  local online = isLinkOnline(now)

  if not claimMode and not me.identityConfirmed then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
      wifiMgr.startup = true
      openWifiManager(true)
    end, "CLAIM_BACK_WIFI", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Choose pilot profile (2/3)", C_TEXT + BOLD)

    drawBox(8, 46, LCD_W - 16, 120, C_SURF, C_BORD_HI, 8)
    lcd.drawFilledRectangle(16, 56, 3, 100, C_GOOD)
    lcd.drawText(28, 56, "RADIO PAIRED  |  WELCOME BACK", C_MUTED + SMLSIZE)
    drawPill(LCD_W - 108, 54, 90, 22, "ELRS MATCH", C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_SURF)
    lcd.drawText(28, 84, clipStr(me.boundName ~= "" and me.boundName or "Pilot", 20), C_TEXT + MIDSIZE)
    lcd.drawText(28, 124, "Pairs your radio profile - race check-in happens on the next screen", C_TEXT2 + SMLSIZE)

    if focusIdx == 0 then focusIdx = #buttons + 1 end
    addIconBtn(8, 178, 296, 54, "SIGN IN AS " .. string.upper(clipStr(me.boundName, 9)), "check", C_GOOD, C_GOOD_BG, C_TEXT, C_GOOD_BORD, function()
      me.identityConfirmed = true
      focusIdx = 0
      lastPollTick = 0
    end, "CONFIRM_IDENTITY", true, 8)
    addIconBtn(312, 178, 160, 54, "NOT ME", "swap", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
      claimMode = true
      me.claimFromSignIn = true
      me.claimCache = {}
      me.claimScroll = 0
      claimOffset = 0
      listActive = nil
      focusIdx = 0
      lastPollTick = 0
    end, "CONFIRM_UNPAIR", true, 8)

    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    lcd.drawText(12, vcenter(248, 24, FH_SML), "Step 2: Confirm your pilot profile or switch pilot", C_MUTED + SMLSIZE)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  if not claimMode and not me.raceConfirmed then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
      me.identityConfirmed = false
      focusIdx = 0
      lastPollTick = 0
    end, "WIZ_BACK_1", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    local stTxt = not me.hasActiveRace and "NO RACE" or (me.raceLive and "LIVE" or (me.racePaused and "PAUSED" or "READY"))
    local stCol = not me.hasActiveRace and C_MUTED or (me.raceLive and C_GOOD or C_WARN)
    local stBg  = not me.hasActiveRace and C_SURF2 or (me.raceLive and C_GOOD_BG or C_WARN_BG)
    local stBrd = not me.hasActiveRace and C_BORDER or (me.raceLive and C_GOOD_BORD or C_BORD_SEC)
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Join race (3/3)", C_TEXT + BOLD)
    drawPill(374, 6, 98, 24, stTxt, stCol, stBg, stBrd, C_SURF)

    drawBox(8, 46, LCD_W - 16, 120, C_SURF, me.hasActiveRace and C_GOOD_BORD or C_BORDER, 8)
    lcd.drawFilledRectangle(16, 56, 3, 100, me.hasActiveRace and (me.raceLive and C_GOOD or C_ACCENT) or C_MUTED)
    lcd.drawText(28, 56, "ACTIVE RACE ON SERVER", C_MUTED + SMLSIZE)

    local evDisp = (me.eventName ~= "") and clipStr(me.eventName, 24) or "No Active Race"
    lcd.drawText(28, 82, evDisp, C_TEXT + MIDSIZE)

    local stgLbl = me.stageTitle ~= "" and me.stageTitle or "Race"
    if me.isOpenQual and (stgLbl == "Race" or string.sub(stgLbl, 1, 10) == "Open Quali") then
      stgLbl = "Open Qualifier"
    elseif string.sub(stgLbl, 1, 10) == "Double Eli" then
      stgLbl = "Double Elimination"
    elseif string.sub(stgLbl, 1, 10) == "Single Eli" then
      stgLbl = "Single Elimination"
    elseif string.sub(stgLbl, 1, 10) == "Points Mai" then
      stgLbl = "Points Mains"
    end
    local meta = me.hasActiveRace
      and string.format("%s  |  %d Pilots  |  %d Heats", stgLbl, me.pilotCount, me.heatCount)
      or "Wait for the Race Director to start a race"
    lcd.drawText(28, 120, meta, C_TEXT2 + SMLSIZE)
    lcd.drawText(28, 140, "Signed in as " .. clipStr(me.boundName ~= "" and me.boundName or me.name, 16), C_MUTED + SMLSIZE)

    if focusIdx == 0 then focusIdx = #buttons + 1 end
    if me.hasActiveRace then
      addIconBtn(8, 178, 464, 54, "JOIN RACE", "check", C_GOOD, C_GOOD_BG, C_TEXT, C_GOOD_BORD, function()
        me.raceConfirmed = true
        tab = 0
        focusIdx = 0
        sendCmd(CMD_PILOT_JOIN_EVENT, 1, 0, "Checked In to Race")
        lastPollTick = 0
      end, "CONFIRM_RACE", false, 8)
    else
      local refNow = now < (wifiMgr.refreshUntilTick or 0)
      local rPhase = math.floor(now / 25) % 4
      addBtn(8, 178, 304, 54, refNow and "" or "REFRESH", refNow and C_ACC_BG or C_SURF2, refNow and C_ACCENT or C_TEXT, refNow and C_ACC_BORD or C_BORD_HI, function()
        wifiMgr.refreshUntilTick = getTime() + 180
        lastPollTick = 0
        uiDirty = true
      end, "REFRESH_RACE", false, 8)
      if refNow then
        drawDotsText(8 + 152, vcenter(178, 54, FH_STD), "REFRESHING", rPhase, C_ACCENT, BOLD, false)
      end
      addIconBtn(320, 178, 152, 54, "WI-FI", "gear", C_TEXT2, C_SURF2, C_TEXT2, C_BORDER, function()
        openWifiManager(true)
      end, "CONFIRM_WIFI", false, 8)
    end

    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    lcd.drawText(12, vcenter(248, 24, FH_SML), "Step 3: Confirm and check into this race event", C_MUTED + SMLSIZE)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  if claimMode then
    if me.switchingPilot then
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        me.switchingPilot = false
        claimMode = false
        focusIdx = 0
        lastPollTick = 0
      end, "CLAIM_BACK", true, 6, C_SURF)
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Switch Pilot", C_TEXT + BOLD)
    else
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        if me.claimFromSignIn and me.uidBound and me.boundName ~= "" then
          me.claimFromSignIn = false
          claimMode = false
          listActive = nil
          focusIdx = 0
          lastPollTick = 0
        else
          wifiMgr.startup = true
          openWifiManager(true)
        end
      end, "CLAIM_BACK_WIFI", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), (me.claimFromSignIn and me.uidBound and me.boundName ~= "") and "Find or create my profile" or "Choose pilot profile (2/3)", C_TEXT + BOLD)
    end
    local flt = me.claimFilter or ""
    local fltW = (flt ~= "") and 276 or 326
    local fltIdx = #buttons + 1
    local fltDefBord = (flt ~= "") and C_ACC_BORD or C_BORDER
    buttons[fltIdx] = {
      x = 8, y = 42, w = fltW, h = 30,
      label = flt ~= "" and ("Search: " .. flt) or "Search or add pilot...", target = "CLAIM_FILTER",
      action = function() openKeyboard("filter", flt) end,
      repaint = function(foc) _P.repaintBoxBorder(8, 42, fltW, 30, foc and C_ACCENT or fltDefBord, C_BG) end,
    }
    drawBox(8, 42, fltW, 30, C_SURF2, (focusIdx == fltIdx) and C_ACCENT or fltDefBord, 6)
    lcd.drawText(16, vcenter(42, 30, FH_STD), flt ~= "" and ("Search: " .. clipStr(flt, 14)) or "Search or add pilot...", (flt ~= "" and C_TEXT or C_MUTED))
    if flt ~= "" then
      addBtn(290, 42, 44, 30, "CLR", C_SURF2, C_TEXT2, C_BORDER, function()
        me.claimFilter = ""
        me.claimCache = {}
        me.claimScroll = 0
        claimOffset = 0
        sendCmd(0x4D, 0, 0, "Cleared Filter", "")
        lastPollTick = 0
      end, "CLAIM_FILTER_CLR", true, 6)
    end
    addIconBtn(340, 42, 132, 30, "ADD PILOT", "plus", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
      openKeyboard("callsign", flt)
    end, "CLAIM_NEW_PILOT", true, 6)

    local total = me.claimTotal or 0
    local sc = me.claimScroll or 0
    local maxScroll = math.max(0, total - 5)
    if sc > maxScroll then sc = maxScroll; me.claimScroll = sc end
    local visCount = math.min(5, math.max(0, total - sc))
    local listH = 152
    local hasBar = (total > 5)
    local rowW = hasBar and 452 or (LCD_W - 16)
    me.claimRowFirstBtn = 0
    me.claimRowLastBtn = 0

    if total == 0 then
      if listActive == "claim" then listActive = nil end
      drawBox(8, 78, LCD_W - 16, listH, C_SURF, C_BORDER, 7)
      lcd.drawText(240, 146, flt ~= "" and ('No match for "' .. clipStr(flt, 14) .. '" - tap + ADD PILOT') or "No pilots found - tap + ADD PILOT", C_MUTED + CENTER + SMLSIZE)
    else
      local inClaim = (listActive == "claim")
      local claimBoxIdx = 0
      if not inClaim then
        claimBoxIdx = #buttons + 1
        if focusIdx == 0 and listRefocus ~= "claim" then
          listActive = "claim"
          listEnterFocus = true
          inClaim = true
        end
      end
      if not inClaim then
        buttons[claimBoxIdx] = {
          x = 8, y = 78, w = rowW, h = listH,
          label = "PILOT LIST", target = "CLAIM_LIST",
          wheelOnly = true,
          action = function()
            listActive = "claim"
            listEnterFocus = true
          end,
          repaint = function(foc)
            _P.repaintBoxBorder(8, 78, rowW, listH, foc and C_ACCENT or C_BORDER, C_BG)
          end,
        }
        if listRefocus == "claim" then
          listRefocus = nil
          focusIdx = claimBoxIdx
        end
      elseif listRefocus == "claim" then
        listRefocus = nil
      end
      local boxFoc = (not inClaim) and (claimBoxIdx > 0) and (focusIdx == claimBoxIdx)
      drawBox(8, 78, rowW, listH, C_SURF, boxFoc and C_ACCENT or C_BORDER, 7)
      for i = 1, visCount do
        local absIdx = sc + i - 1
        local c = (me.claimCache and me.claimCache[absIdx]) or ((absIdx >= claimOffset and absIdx < claimOffset + me.claimCount) and me.claimList[absIdx - claimOffset + 1] or nil)
        local ry = 80 + (i - 1) * 30
        local rIdx = #buttons + 1
        if me.claimRowFirstBtn == 0 then me.claimRowFirstBtn = rIdx end
        me.claimRowLastBtn = rIdx
        local picked = c
        local rowTxt = c and clipStr(c.name, 22) or "Loading..."
        local rowFl = (c and C_TEXT or C_MUTED) + SMLSIZE
        local function paintClaimRow(foc, clearSurf)
          if foc or clearSurf then
            lcd.drawFilledRectangle(9, ry, rowW - 2, 30, foc and C_SURF2 or C_SURF)
          end
          if foc then lcd.drawFilledRectangle(12, ry + 5, 3, 20, C_ACCENT) end
          lcd.drawText(30, vcenter(ry + 1, 28, FH_SML), rowTxt, rowFl)
        end
        buttons[rIdx] = {
          x = 10, y = ry + 1, w = rowW - 4, h = 28,
          label = c and c.name or "Loading...", target = c and ("CLAIM_" .. tostring(c.slot)) or ("CLAIM_LOAD_" .. tostring(i)),
          isClaimRow = true, rowPos = i,
          touchOnly = not inClaim, inActiveList = inClaim,
          repaint = function(foc) paintClaimRow(foc, true) end,
          action = function()
            if picked then
              local fromSignIn = me.claimFromSignIn
              listActive = nil
              claimMode = false
              me.claimFromSignIn = false
              me.boundName = picked.name
              me.uidBound = true
              me.identityConfirmed = not fromSignIn
              if me.switchingPilot then
                me.switchingPilot = false
                tab = 0
                sendCmd(CMD_PILOT_CLAIM, picked.slot, 3, "Pairing " .. picked.name)
              else
                focusIdx = 0
                sendCmd(CMD_PILOT_CLAIM, picked.slot, 0x13, "Paired " .. picked.name)
              end
              lastPollTick = 0
            end
          end,
        }
        if inClaim and listEnterFocus and i == 1 then
          listEnterFocus = false
          focusIdx = rIdx
        end
        paintClaimRow(inClaim and (focusIdx == rIdx), false)
      end
      if hasBar then
        local bx, by, bw, bh = 467, 78, 4, listH
        lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
        local thumbH = math.max(22, math.floor((bh - 2) * 5 / total))
        local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * sc / math.max(1, maxScroll))
        lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, inClaim and C_BORD_HI or C_BORDER)
      end
    end

    lcd.drawText(12, 234, total > 0 and string.format("Showing %d-%d of %d pilots  |  %s", sc + 1, sc + visCount, total, (listActive == "claim") and "ENTER select  |  RTN exit list" or "ENTER list to scroll") or "Select your pilot profile", C_MUTED + SMLSIZE)
    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    lcd.drawText(12, vcenter(248, 24, FH_SML), "Radio ExpressLRS UID binds automatically after selection", C_MUTED + SMLSIZE)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  if tab == 4 then
    local uidStr = (me.elrsGogglesUid and me.elrsGogglesUid ~= "") and me.elrsGogglesUid or ((me.elrsRadioUid and me.elrsRadioUid ~= "") and me.elrsRadioUid or "")
    _P.drawProfile({
      title = "Pilot Profile", paired = (uidStr ~= "" or (me.slot or 0) > 0), uid = uidStr, authOn = me.authOn,
      name = clipStr(me.name, 18), ch = me.ch,
      buttons = buttons, getFocus = function() return focusIdx end, setFocus = function(v) focusIdx = v end,
      drawBox = drawBox, drawPill = drawPill, onBack = goBack,
      addBackBtn = function(x, y, w, h, fn) addNavBtn(x, y, w, h, "", -1, C_SURF, C_TEXT2, C_BORDER, fn, "BACK", true, 6, C_SURF) end,
      addActionBtn = function(x, y, w, h, lbl, ico, col, fn, tgt) addIconBtn(x, y, w, h, lbl, ico, col, C_SURF2, C_TEXT, C_BORD_HI, fn, tgt, true, 8) end,
      onSignOut = function()
        if me.hasRunRaceHeat then
          me.dncConfirm = { goClaim = false }; focusIdx = 0; uiDirty = true
        else
          performRaceCheckout(false)
        end
      end,
      onUnpair = function() if not me.authOn then unpairConfirm = true; focusIdx = 0; uiDirty = true end end,
      C = { SURF=C_SURF, SURF2=C_SURF2, BORDER=C_BORDER, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, GOOD=C_GOOD, GOOD_BG=C_GOOD_BG, GOOD_BORD=C_GOOD_BORD, BAD=C_BAD, CH_FG=C_SEM.revFg, CH_BG=C_SEM.revBg, CH_BD=C_SEM.revBd },
    })

    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    lcd.drawText(12, vcenter(248, 24, FH_SML), (toastMsg ~= "" and now < toastUntil) and toastMsg or "Pilot Profile  |  Back chevron or RTN returns to menu", ((now < toastUntil) and C_ACCENT or C_MUTED) + SMLSIZE)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  local stBadge = (me.seated and me.awayHeats == 0 and "UP NOW")
    or (me.seated and me.awayHeats == 1 and "UP NEXT")
    or (me.qQueued and "QUEUED")
    or (me.ready and "READY")
    or (me.qAway and "AWAY")
    or "WAIT"
  local qBadge = me.isOpenQual and (me.qAuto and "AUTO" or "OPEN") or (me.heatCount > 0 and (tostring(me.heatCount) .. " HEATS") or "--")

  if tab == 6 then
    _P.drawPilotSettings({
      title = "Settings",
      buttons = buttons,
      getFocus = function() return focusIdx end,
      setFocus = function(v) focusIdx = tonumber(v) or 0 end,
      drawBox = drawBox,
      drawPill = drawPill,
      onBack = goBack,
      addBackBtn = function(x, y, w, h, fn) addNavBtn(x, y, w, h, "", -1, C_SURF, C_TEXT2, C_BORDER, fn, "BACK", true, 6, C_SURF) end,
      onEditToggle = function() uiDirty = true end,
      onChanged = function(v, toastTxt) setToast(toastTxt or ("Lap Audio -> " .. _P.lapAudioLabel(v)), 120); uiDirty = true end,
      C = { SURF=C_SURF, SURF2=C_SURF2, BORDER=C_BORDER, BORD_HI=C_BORD_HI, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, ACC_BG=C_ACC_BG, GOOD=C_GOOD, GOOD_BG=C_GOOD_BG, GOOD_BORD=C_GOOD_BORD },
    })
    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    local foot = (toastMsg ~= "" and now < toastUntil) and toastMsg
      or (_P.isPilotSettingsEditing() and "Roll jog wheel to choose  |  ENTER saves  |  RTN cancels"
        or "Settings  |  Press ENTER on a row to edit")
    lcd.drawText(12, vcenter(248, 24, FH_SML), foot, ((now < toastUntil or _P.isPilotSettingsEditing()) and C_ACCENT or C_MUTED) + SMLSIZE)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  if tab == 0 then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
      me.raceConfirmed = false
      listActive = nil
      focusIdx = 0
      lastPollTick = 0
      uiDirty = true
    end, "MENU_BACK", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    if (me.slot or 0) > 0 and me.name and me.name ~= "" then
      _P.drawPilotDot(54, 18, _P.pilotColor(me.slot))
      lcd.drawText(64, vcenter(0, 36, FH_STD), _P.clipToPx(me.name, 174, BOLD, true), C_TEXT + BOLD)
    else
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Race Pilot", C_TEXT + BOLD)
    end
    if unifiedMode and canDirect then
      _P.drawRoleSwitcher(buttons, focusIdx, 246, 6, 112, true, getNetCtx().C, function() switchViewReq = "SWITCH_TO_DIR" end, false)
    end
    drawPill(366, 6, 106, 24, me.ch, me.ch ~= "--" and C_SEM.revFg or C_MUTED, me.ch ~= "--" and C_SEM.revBg or C_SURF2, me.ch ~= "--" and C_SEM.revBd or C_BORDER, C_SURF)

    local rankBadge = me.rank > 0 and string.format("#%d/%d", me.rank, me.totalPilots) or "--"
    local schedBadge = me.heatCount > 0 and (tostring(me.heatCount) .. " HEATS") or "--"
    local stTone = (stBadge == "UP NOW" or stBadge == "READY") and "good" or (stBadge == "REVIEW" and "info" or nil)
    local menuRows
    if me.isOpenQual then
      menuRows = {
        { "My Race",   stBadge,               function() navTo(1) end, "MENU_MY_RACE",  nil, "flag",    stTone },
        { "Queue",     qBadge,                function() me.q.scrollInit = false; navTo(2) end, "MENU_QUEUE",   nil, "queue",   nil },
        { "Schedule",  schedBadge,            function() me.sched.scrollInit = false; navTo(5) end, "MENU_SCHED",   nil, "grid",    nil },
        { "Standings", rankBadge,             function() me.statScroll = 0; navTo(3) end, "MENU_STATS",   nil, "trophy",  me.rank > 0 and "accent" or nil },
        { "Profile",   clipStr(me.name, 12),  function() navTo(4) end, "MENU_PROFILE",  nil, "profile", nil },
        { "Settings",  _P.lapAudioLabel(),    function() _P.cancelPilotSettingsEdit(); navTo(6) end, "MENU_SETTINGS", nil, "sliders", nil },
      }
    else
      menuRows = {
        { "My Race",   stBadge,               function() navTo(1) end, "MENU_MY_RACE",  nil, "flag",    stTone },
        { "Schedule",  schedBadge,            function() me.q.scrollInit = false; navTo(2) end, "MENU_QUEUE",   nil, "grid",    nil },
        { "Standings", rankBadge,             function() me.statScroll = 0; navTo(3) end, "MENU_STATS",   nil, "trophy",  me.rank > 0 and "accent" or nil },
        { "Profile",   clipStr(me.name, 12),  function() navTo(4) end, "MENU_PROFILE",  nil, "profile", nil },
        { "Settings",  _P.lapAudioLabel(),    function() _P.cancelPilotSettingsEdit(); navTo(6) end, "MENU_SETTINGS", nil, "sliders", nil },
      }
    end
    me.menuScroll = 0
    me.menuTotal = #menuRows
    _P.drawMainMenu({
      LCD_W = LCD_W, isDirector = false, state = me, rows = menuRows,
      buttons = buttons, getFocus = function() return focusIdx end, setFocus = function(v) focusIdx = v end,
      drawBox = drawBox, onSelect = function(bIdx) savedMenuFocus = bIdx end,
      C = { BG=C_BG, SURF=C_SURF, SURF2=C_SURF2, BORDER=C_BORDER, BORD_HI=C_BORD_HI, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, GOOD=C_GOOD, INFO=C_SEM.revFg },
    })

  elseif tab == 1 then
    local armedNow = isQuadArmed()
    local isReview = me.seated and me.awayHeats == 0 and me.heatInReview
    local isDone   = me.seated and me.awayHeats == 0 and me.heatConfirmed
    local isCount  = me.seated and me.awayHeats == 0 and me.heatCountdown and not isReview and not isDone and not me.seatFinished
    local inFlight = armedNow or (me.heatRunning and me.seated and me.awayHeats == 0 and not me.seatFinished and not isReview and not isDone)
    local isUpNow  = me.seated and me.awayHeats == 0 and not isReview and not isDone and not me.seatFinished
    local isUpNext = me.seated and me.awayHeats == 1
    if not armedNow then
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, "BACK", true, 6, C_SURF)
    end
    lcd.drawText(armedNow and 14 or 50, vcenter(0, 36, FH_STD), "My Race", C_TEXT + BOLD)
    if isCount then
      if armedNow then
        local aOn = _P.getLapAudioMode() > 0
        _P.drawBtnIcon(339, 18, aOn and "megaphone" or "megaphone_off", aOn and C_TEXT or C_MUTED, C_SURF)
      else
        _P.addLapAudioBtn(buttons, focusIdx, 322, 5, getNetCtx().C, function(m)
          setToast(m > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
        end)
      end
      drawPill(362, 6, 110, 24, "COUNT " .. me.ch, C_WARN, C_WARN_BG, C_BORD_SEC, C_SURF)
    elseif armedNow then
      local aOn = _P.getLapAudioMode() > 0
      _P.drawBtnIcon(339, 18, aOn and "megaphone" or "megaphone_off", aOn and C_TEXT or C_MUTED, C_SURF)
      drawPill(362, 6, 110, 24, "FLYING " .. me.ch, C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_SURF)
    elseif inFlight then
      _P.addLapAudioBtn(buttons, focusIdx, 322, 5, getNetCtx().C, function(m)
        setToast(m > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
      end)
      drawPill(362, 6, 110, 24, "LIVE " .. me.ch, C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_SURF)
    elseif me.eStop then
      _P.addLapAudioBtn(buttons, focusIdx, 322, 5, getNetCtx().C, function(m)
        setToast(m > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
      end)
      drawPill(362, 6, 110, 24, "E-STOP", C_BAD, C_BAD_BG, C_BAD_BORD, C_SURF)
    elseif isReview then
      _P.addLapAudioBtn(buttons, focusIdx, 314, 5, getNetCtx().C, function(m)
        setToast(m > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
      end)
      drawPill(354, 6, 118, 24, "REVIEW " .. me.ch, C_SEM.revFg, C_SEM.revBg, C_SEM.revBd, C_SURF)
    elseif isUpNow then
      _P.addLapAudioBtn(buttons, focusIdx, 314, 5, getNetCtx().C, function(m)
        setToast(m > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
      end)
      drawPill(354, 6, 118, 24, "UP NOW " .. me.ch, C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_SURF)
    elseif isUpNext then
      _P.addLapAudioBtn(buttons, focusIdx, 314, 5, getNetCtx().C, function(m)
        setToast(m > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
      end)
      drawPill(354, 6, 118, 24, "UP NEXT " .. me.ch, C_WARN, C_WARN_BG, C_BORD_SEC, C_SURF)
    else
      _P.addLapAudioBtn(buttons, focusIdx, 342, 5, getNetCtx().C, function(m)
        setToast(m > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
      end)
      drawPill(382, 6, 90, 24, me.ch, me.ch ~= "--" and C_SEM.revFg or C_MUTED, me.ch ~= "--" and C_SEM.revBg or C_SURF2, me.ch ~= "--" and C_SEM.revBd or C_BORDER, C_SURF)
    end

    if inFlight then
      -- In-flight / Live Race HUD
      local hLbl = clipStr((me.heatLabel and me.heatLabel ~= "" and me.heatLabel ~= "---") and me.heatLabel or "RACE", 10)
      if me.isOpenQual then
        local hn = string.match(me.heatLabel or "", "^OQ%-H(%d+)$")
        if hn then hLbl = "HEAT " .. hn end
      end
      drawBox(8, 42, LCD_W - 16, 66, C_SURF, isCount and C_BORD_SEC or C_GOOD_BORD, 8)
      lcd.drawFilledRectangle(14, 50, 3, 50, isCount and C_WARN or C_GOOD)
      local topLbl = (isCount and "STARTING SOON  |  " or (armedNow and "IN FLIGHT  |  " or "HEAT LIVE  |  ")) .. hLbl
      lcd.drawText(24, 48, topLbl, (isCount and C_WARN or C_GOOD) + SMLSIZE)
      local cntTxt = (me.clockSec and me.clockSec > 0) and ("IN " .. tostring(me.clockSec) .. "s") or "GET READY"
      local bigTxt = (me.laps > 0 and me.lastCs > 0) and fmtCs(me.lastCs) or (isCount and cntTxt or (me.heatRunning and "GO!" or "ARMED"))
      lcd.drawText(24, 67, bigTxt, (isCount and C_WARN or C_TEXT) + DBLSIZE)

      local posStr = (me.heatPos and me.heatPos > 0)
        and string.format("P%d/%d", me.heatPos, math.max(me.heatPos, me.heatPilots or 0))
        or (me.rank > 0 and string.format("#%d/%d", me.rank, me.totalPilots) or me.ch)
      local posCol = (me.heatPos == 1) and C_GOOD or C_TEXT
      lcd.drawText(LCD_W - 18, 50, posStr, posCol + RIGHT + MIDSIZE)
      local ovrPart = (me.rank and me.rank > 0) and string.format("OVR #%d/%d", me.rank, me.totalPilots) or ("VTX " .. me.ch)
      local clkStr = isCount
        and ((me.clockSec and me.clockSec > 0) and string.format("%s  |  T-%ds", ovrPart, me.clockSec) or ovrPart)
        or ((me.clockSec and me.clockSec > 0)
          and string.format("%s  |  %d:%02d", ovrPart, math.floor(me.clockSec / 60), me.clockSec % 60)
          or ovrPart)
      lcd.drawText(LCD_W - 18, 82, clkStr, (isCount and C_WARN or C_GOOD) + RIGHT + SMLSIZE)

      local lapStr = (me.targetLaps and me.targetLaps > 0)
        and string.format("%d / %d", me.laps or 0, me.targetLaps)
        or tostring(me.laps or 0)
      local cards = {
        { t="LAP",           v=lapStr,             c=C_TEXT },
        { t="FASTEST LAP",   v=fmtCs(me.pbCs),     c=C_GOOD },
        { t="BEST 3-CONSEC", v=fmtCs(me.metricCs), c=C_TEXT },
      }
      for i = 1, 3 do
        local bx = 8 + (i - 1) * 157
        drawBox(bx, 114, 150, 60, C_SURF, C_BORDER, 8)
        lcd.drawText(bx + 12, 121, cards[i].t, C_MUTED + SMLSIZE)
        lcd.drawText(bx + 12, 140, cards[i].v, cards[i].c + MIDSIZE)
      end

      if armedNow then
        _P.drawFlightLockBanner(8, 183, 464, 56, getNetCtx().C, false, "SCREEN LOCKED  -  IN FLIGHT", "Disarm to unlock controls")
      elseif isCount then
        drawBox(8, 183, 464, 56, C_WARN_BG, C_BORD_SEC, 8)
        lcd.drawFilledRectangle(14, 191, 3, 40, C_WARN)
        lcd.drawText(26, 193, "STARTING SOON  -  ARM ON PAD", C_WARN + BOLD)
        lcd.drawText(26, 215, "Wait for the start tone to launch", C_TEXT2 + SMLSIZE)
      else
        drawBox(8, 183, 464, 56, C_GOOD_BG, C_GOOD_BORD, 8)
        lcd.drawFilledRectangle(14, 191, 3, 40, C_GOOD)
        lcd.drawText(26, 193, "HEAT IN PROGRESS  -  ARM TO FLY", C_GOOD + BOLD)
        lcd.drawText(26, 215, "Controls automatically lock when armed", C_TEXT2 + SMLSIZE)
      end
    else
    -- Glanceable color coding on My Race:
    --   RED   = Emergency Stop
    --   BLUE  = Heat complete, results in REVIEW (awaiting confirmation)
    --   GREEN = UP NOW (on the flight line / pads right now)
    --   AMBER = UP NEXT (on deck — grab quad & head to flight line)
    --   SLATE = Confirmed / finished / 2+ heats away / waiting in pits
    local heroBg   = me.eStop and C_BAD_BG   or (isReview and C_SEM.revBg or (isUpNow and C_GOOD_BG   or (isUpNext and C_WARN_BG  or C_SURF)))
    local heroBd   = me.eStop and C_BAD_BORD or (isReview and C_SEM.revBd or (isUpNow and C_GOOD_BORD or (isUpNext and C_BORD_SEC or C_BORDER)))
    local heroBar  = me.eStop and C_BAD      or (isReview and C_SEM.revFg or (isUpNow and C_GOOD      or (isUpNext and C_WARN     or C_MUTED)))
    local heroSubC = me.eStop and C_BAD      or (isReview and C_SEM.revFg or (isUpNow and C_GOOD      or (isUpNext and C_WARN     or C_MUTED)))
    local vtxBd    = me.eStop and C_BAD_BORD or (isReview and C_SEM.revBd or (isUpNow and C_GOOD_BORD or (isUpNext and C_BORD_SEC or C_BORD_HI)))
    local vtxValC  = me.eStop and C_BAD      or (isReview and C_SEM.revFg or (isUpNow and C_GOOD      or (isUpNext and C_WARN     or C_TEXT)))
    local barW     = (me.eStop or isReview or isUpNow or isUpNext) and 6 or 3

    drawBox(8, 42, LCD_W - 16, 60, heroBg, heroBd, 8)
    lcd.drawFilledRectangle(14, 49, barW, 46, heroBar)

    local sub = me.eStop and "EMERGENCY STOP  |  HOLD ON PADS"
      or (isReview and "HEAT COMPLETE  |  IN REVIEW")
      or (isDone and "HEAT CONFIRMED  |  RESULTS FINAL")
      or (me.seatFinished and me.seated and me.awayHeats == 0 and "HEAT COMPLETE  |  WAITING FOR FINISHERS")
      or (isUpNow and (me.ready and "UP NOW  |  STAGED ON FLIGHT LINE" or "UP NOW  |  PLUG IN & READY UP"))
      or (isUpNext and "UP NEXT  |  HEAD TO FLIGHT LINE")
      or ((not me.seated and not me.isOpenQual and me.eliminated) and (me.isQualifier and "QUALIFYING COMPLETE" or "RACE STATUS"))
      or "NEXT HEAT ASSIGNMENT"
    local head = me.isOpenQual
      and (me.qAway and "STEPPED AWAY - tap QUEUE UP to rejoin" or "Not queued - tap QUEUE UP for the next heat")
      or (me.eliminated and (me.isQualifier and "BELOW CUTOFF" or "ELIMINATED") or "Waiting for the Race Director to seat you")
    if me.seated then
      local hLbl = clipStr(me.heatLabel, 10)
      if me.isOpenQual then
        local hn = string.match(me.heatLabel or "", "^OQ%-H(%d+)$")
        if hn then hLbl = "HEAT " .. hn end
      end
      if isReview then
        head = (me.heatPos and me.heatPos > 0) and string.format("IN REVIEW: %s (P%d)", hLbl, me.heatPos) or ("IN REVIEW: " .. hLbl)
      elseif isDone then
        head = (me.heatPos and me.heatPos > 0) and string.format("CONFIRMED: %s (P%d)", hLbl, me.heatPos) or ("CONFIRMED: " .. hLbl)
      elseif me.seatFinished and me.awayHeats == 0 then
        head = (me.heatPos and me.heatPos > 0) and string.format("FINISHED P%d: %s", me.heatPos, hLbl) or ("FINISHED: " .. hLbl)
      elseif isUpNow then head = "UP NOW: " .. hLbl
      elseif isUpNext then head = "UP NEXT: " .. hLbl
      else head = string.format("UP IN %d HEATS (%s)", me.awayHeats, hLbl) end
    end
    lcd.drawText(26, 50, sub, heroSubC + SMLSIZE)
    lcd.drawText(26, 70, head, C_TEXT + BOLD)

    drawBox(394, 48, 70, 48, C_SURF2, vtxBd, 6, heroBg)
    lcd.drawText(429, 53, "VTX", C_MUTED + CENTER + SMLSIZE)
    lcd.drawText(429, 65, me.ch, vtxValC + CENTER + MIDSIZE)

    local rankStr = me.rank > 0 and string.format("#%d/%d", me.rank, me.totalPilots) or "--"
    local hasHeatPos = (me.heatPos and me.heatPos > 0)
    local heatPosStr = hasHeatPos and string.format("P%d/%d", me.heatPos, math.max(me.heatPos, me.heatPilots or 0)) or "--"
    local midCard = me.isQualifier
      and { t="BEST 3-CONSEC", v=fmtCs(me.metricCs), c=C_TEXT }
      or  { t="HEAT POS",      v=heatPosStr,         c=(me.heatPos == 1) and C_GOOD or C_TEXT }
    local cards = {
      { t="OVERALL RANK", v=rankStr,        c=C_TEXT },
      midCard,
      { t="FASTEST LAP",  v=fmtCs(me.pbCs), c=C_GOOD },
    }
    for i = 1, 3 do
      local bx = 8 + (i - 1) * 157
      drawBox(bx, 110, 150, 64, C_SURF, C_BORDER, 8)
      lcd.drawText(bx + 12, 118, cards[i].t, C_MUTED + SMLSIZE)
      lcd.drawText(bx + 12, 139, cards[i].v, cards[i].c + MIDSIZE)
    end

    local canSyncVtx = (me.seated and me.awayHeats == 0 and me.ch ~= "--")
    if isUpNow then
      -- Heat is staged right now (both bracket & qualifier): pilot marks READY UP -> READY (STAGED)
      addIconBtn(8, 183, 228, 56, me.ready and "READY (STAGED)" or "READY UP", "check", me.ready and C_GOOD or C_ACCENT, me.ready and C_GOOD_BG or C_SURF2, C_TEXT, me.ready and C_GOOD_BORD or C_BORD_HI, function()
        local nextReady = not me.ready
        me.ready = nextReady
        uiDirty = true
        sendCmd(CMD_PILOT_READY, nextReady and 1 or 2, 1, nextReady and "Marked Ready!" or "Cleared Ready")
      end, "READY UP", false)
    elseif me.isOpenQual then
      -- Open Qualifier (not staged yet): QUEUE UP puts you in the next open heat; tapping again leaves the queue.
      if me.qQueued then
        addIconBtn(8, 183, 228, 56, "QUEUED: " .. clipStr(me.heatLabel, 8), "check", C_GOOD, C_GOOD_BG, C_TEXT, C_GOOD_BORD, function()
          me.qQueued = false
          sendCmd(CMD_PILOT_READY, 2, 0, me.qAuto and "Stepped away from the queue" or "Left the queue")
        end, "QUEUE UP", false)
      else
        addIconBtn(8, 183, 228, 56, "QUEUE UP", "check", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
          sendCmd(CMD_PILOT_READY, 1, 0, "Queuing you for the next heat...")
        end, "QUEUE UP", false)
      end
    else
      -- Structured/bracket race while waiting for your heat to be staged
      addIconBtn(8, 183, 228, 56, "READY UP", "check", C_DIS_TEXT, C_DIS_BG, C_DIS_TEXT, C_DIS_BORD, nil, "READY UP", false)
    end
    if canSyncVtx then
      addIconBtn(244, 183, 228, 56, "SYNC VTX (" .. me.ch .. ")", "pulse", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        sendCmd(CMD_PILOT_SYNC_VTX, 0, 0, "Syncing VTX " .. me.ch)
      end, "SYNC VTX", true)
    else
      addIconBtn(244, 183, 228, 56, "SYNC VTX (" .. me.ch .. ")", "pulse", C_DIS_TEXT, C_DIS_BG, C_DIS_TEXT, C_DIS_BORD, nil, "SYNC VTX", true)
    end
    end

  elseif tab == 2 or tab == 5 then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, "BACK", true, 6, C_SURF)
    local isSchedTab = (tab == 5) or (not me.isOpenQual)
    local q = activeQ()
    local schedTitle = "Queue"
    if isSchedTab then
      local away = (q.myRel ~= 255 and q.curRel ~= 255 and q.myRel >= q.curRel) and (q.myRel - q.curRel)
        or (me.seated and me.awayHeats or nil)
      if away == 0 then schedTitle = "Schedule (up now)"
      elseif away == 1 then schedTitle = "Schedule (up next)"
      elseif away and away > 1 and away < 255 then schedTitle = string.format("Schedule (up in %d heats)", away)
      else schedTitle = "Schedule" end
    end
    lcd.drawText(50, vcenter(0, 36, FH_STD), schedTitle, C_TEXT + BOLD)
    local schedPill = (q.total or 0) > 0 and (tostring(q.total) .. " HEATS") or "FIXED"
    drawPill(358, 6, 114, 24, (not isSchedTab) and (me.qAuto and "AUTO QUEUE" or "OPEN QUAL") or schedPill, C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)

    local visRows = 5
    local tot = q.total or 0
    local maxSc = math.max(0, tot - visRows)
    if q.scroll > maxSc then q.scroll = maxSc end
    local hasBar = tot > visRows
    local colW = hasBar and 91 or 94
    local colStep = hasBar and 95 or 98
    local isOQ = q.isOQ

    local function heatDisp(lbl)
      if not lbl or lbl == "---" then return "..." end
      if isOQ then
        local n = string.match(lbl, "^OQ%-H(%d+)$")
        if n then return "HEAT " .. n end
      end
      return clipStr(lbl, 7)
    end

    local hdr = q.rows[q.scroll] or q.rows[0]
    if not hdr then
      for _, r in pairs(q.rows) do hdr = r; break end
    end
    lcd.drawText(42, 39, "HEAT", C_MUTED + CENTER + SMLSIZE)
    for ch = 1, 4 do
      local cx = 82 + (ch - 1) * colStep
      local s = hdr and hdr.seats[ch]
      local lbl = (s and s.ch ~= "--") and s.ch or ("SEAT " .. tostring(ch))
      lcd.drawText(cx + math.floor(colW / 2), 39, lbl, C_TEXT2 + CENTER + SMLSIZE)
    end

    me.qCellFirstBtn = 0
    me.qCellLastBtn = 0
    me.qVisRows = visRows
    me.qCanDown = q.scroll < maxSc

    if not q.seen then
      if listActive == "queue" or listActive == "queue_row" then listActive = nil; q.editRow = nil end
      drawBox(8, 61, LCD_W - 16, 132, C_SURF, C_BORDER, 8)
      lcd.drawText(240, vcenter(61, 132, FH_SML), "Loading heats...", C_MUTED + CENTER + SMLSIZE)
    elseif tot == 0 then
      if listActive == "queue" or listActive == "queue_row" then listActive = nil; q.editRow = nil end
      drawBox(8, 61, LCD_W - 16, 132, C_SURF, C_BORDER, 8)
      lcd.drawText(240, 111, isOQ and "No upcoming heats yet" or "No heats generated yet", C_TEXT2 + CENTER + SMLSIZE)
      lcd.drawText(240, 131, isOQ and "Tap QUEUE UP or QUICK JOIN to start the next heat" or "The Race Director will publish the schedule", C_MUTED + CENTER + SMLSIZE)
    else
      local inQueue = (listActive == "queue")
      local inQueueRow = (listActive == "queue_row")
      local inAnyQueue = inQueue or inQueueRow
      if inQueue then
        local sr = q.selRow
        if sr == nil or sr < q.scroll or sr >= math.min(tot, q.scroll + visRows) then
          sr = q.scroll
        end
        q.selRow = math.max(0, math.min(tot - 1, sr))
      end
      local qBoxIdx = 0
      local qBoxW = hasBar and 456 or (LCD_W - 12)
      if not inAnyQueue then
        qBoxIdx = #buttons + 1
        buttons[qBoxIdx] = {
          x = 6, y = 59, w = qBoxW, h = 136,
          label = isOQ and "QUEUE LIST" or "HEATS LIST", target = "QUEUE_LIST",
          wheelOnly = true,
          action = function()
            listActive = "queue"
            q.editRow = nil
            q.selRow = math.max(0, math.min(math.max(0, tot - 1), q.scroll or 0))
            focusIdx = 0
          end,
          repaint = function(foc)
            local c = foc and C_ACCENT or C_BG
            lcd.drawRectangle(6, 59, qBoxW, 136, c)
            lcd.drawRectangle(7, 60, qBoxW - 2, 134, c)
          end,
        }
        if listRefocus == "queue" then
          listRefocus = nil
          focusIdx = qBoxIdx
        end
      elseif listRefocus == "queue" then
        listRefocus = nil
      end

      local myCol, myBg, myBord = C_ACCENT, C_ACC_BG, C_ACC_BORD
      if _P.pilotTint and me.slot and me.slot > 0 then
        local pFg, pBg, pBd = _P.pilotTint(me.slot)
        if pFg and pFg ~= 0 then myCol, myBg, myBord = pFg, pBg, pBd end
      end

      for h = 1, math.min(visRows, tot - q.scroll) do
        local rel = q.scroll + h - 1
        local row = q.rows[rel]
        local ry = 61 + (h - 1) * 27
        local st = row and row.st or 1
        local isLive = (st == 3)
        local isCur = (rel == q.curRel)
        local isMine = (rel == q.myRel)
        local isDone = (st == 4 or st == 5 or st == 7)
        local isStagedOrLive = (isCur or isLive) and (not isDone)
        local showDone = isDone and (not isStagedOrLive)
        local lblBg = showDone and C_DIS_BG or (isStagedOrLive and C_GOOD_BG or C_SURF)
        local lblCol = isStagedOrLive and C_TEXT or (showDone and C_DIS_TEXT or (isMine and myCol or C_TEXT2))
        lcd.drawFilledRectangle(8, ry, 68, 24, lblBg)
        if inQueue and rel == q.selRow then
          lcd.drawFilledRectangle(8, ry + 3, 3, 18, C_ACCENT)
        end
        if showDone then
          _P.drawBtnIcon(17, ry + 12, "check", C_DIS_TEXT)
          lcd.drawText(48, vcenter(ry, 24, FH_SML), heatDisp(row and row.lbl), lblCol + CENTER + SMLSIZE)
        else
          lcd.drawText(43, vcenter(ry, 24, FH_SML), heatDisp(row and row.lbl), lblCol + CENTER + SMLSIZE)
        end

        for ch = 1, 4 do
          local cx = 82 + (ch - 1) * colStep
          local seat = row and row.seats[ch]
          local txt = ""
          local bg = showDone and C_DIS_BG or (isStagedOrLive and C_GOOD_BG or C_SURF)
          local fg = showDone and C_DIS_TEXT or (isStagedOrLive and C_TEXT or C_MUTED)
          local bord = showDone and C_DIS_BORD or C_BORDER
          local canTap = false
          local isMineCell = (seat and seat.mine == true)
          if seat then
            if isMineCell then
              txt = (seat.fullName and seat.fullName ~= "" and not isOQ) and clipStr(seat.fullName, 10) or "YOU"
              if not showDone then
                bg, fg, bord = myBg, C_TEXT, myBord
              end
              canTap = isOQ and row.joinable
            elseif seat.kind == 0 then
              txt = (seat.fullName and seat.fullName ~= "") and clipStr(seat.fullName, 10) or seat.txt
              fg = showDone and C_DIS_TEXT or (isStagedOrLive and C_TEXT or C_TEXT2)
            elseif seat.kind == 1 then
              txt = "+ JOIN"
              if not showDone then
                bg, fg, bord = isStagedOrLive and C_GOOD_BG or C_SURF2, C_TEXT, C_BORD_HI
              end
              canTap = isOQ and row.joinable
            elseif seat.kind == 3 then
              txt = (seat.feederLbl and seat.feederLbl ~= "") and seat.feederLbl or "--"
            else
              txt = "--"
            end
          end
          if canTap then
            local refLbl = row.lbl
            local seatNum = ch
            local wasMine = isMineCell
            local disp = heatDisp(refLbl)
            local inThisRow = inQueueRow and (rel == q.editRow)
            if inThisRow and listEnterFocus and me.qCellFirstBtn == 0 then
              listEnterFocus = false
              focusIdx = #buttons + 1
            end
            local bIdx = #buttons + 1
            local function paintFlatCell(foc)
              lcd.drawFilledRectangle(cx, ry, colW, 24, bg)
              if wasMine and not showDone then
                lcd.drawRectangle(cx, ry, colW, 24, foc and C_ACCENT or bord)
                _P.drawPilotBar(cx + 4, ry + 5, 14, myCol)
                lcd.drawText(cx + 3 + math.floor((colW - 3) / 2), vcenter(ry, 24, FH_SML), txt, (foc and C_ACCENT or fg) + CENTER + SMLSIZE)
              else
                if foc then lcd.drawFilledRectangle(cx, ry + 3, 3, 18, C_ACCENT) end
                lcd.drawText(cx + math.floor(colW / 2), vcenter(ry, 24, FH_SML), txt, (foc and C_ACCENT or fg) + CENTER + SMLSIZE)
              end
            end
            buttons[bIdx] = {
              x = cx, y = ry, w = colW, h = 24,
              label = txt, target = "Q_" .. tostring(refLbl) .. "_" .. tostring(seatNum),
              bypass = true, isQueueCell = true, qRow = h, qRel = rel,
              touchOnly = not inThisRow, inActiveList = inThisRow,
              repaint = paintFlatCell,
              action = function()
                -- Optimistic local update (kept until the server acks; the heat is addressed by label, not position)
                for _, r in pairs(q.rows) do
                  for ci = 1, 4 do
                    local s2 = r.seats and r.seats[ci]
                    if s2 and s2.mine and r.joinable then s2.mine = false; s2.kind = 1 end
                  end
                end
                if not wasMine then
                  seat.mine = true
                  seat.kind = 0
                  seat.fullName = (me.name ~= "" and me.name ~= "---") and me.name or me.boundName
                  q.queued = true
                  q.myRel = rel
                  me.seated = true
                  me.qQueued = true
                  me.ready = false
                  me.heatLabel = refLbl
                  if seat.ch and seat.ch ~= "" then me.ch = seat.ch end
                  me.awayHeats = (q.curRel ~= 255 and rel >= q.curRel) and (rel - q.curRel) or rel
                else
                  seat.mine = false
                  seat.kind = 1
                  seat.fullName = nil
                  q.queued = false
                  q.myRel = 255
                  me.seated = false
                  me.qQueued = false
                  me.ready = false
                end
                if listActive == "queue_row" then
                  listActive = "queue"
                  q.editRow = nil
                  q.selRow = rel
                  focusIdx = 0
                end
                sendCmd(CMD_PILOT_JOIN_CELL, 255, seatNum + (wasMine and 0x80 or 0x40), wasMine and ("Left " .. disp) or ("Joining " .. disp .. " " .. seat.ch), refLbl)
              end,
            }
            if inThisRow then
              if me.qCellFirstBtn == 0 then me.qCellFirstBtn = bIdx end
              me.qCellLastBtn = bIdx
            end
            paintFlatCell(inThisRow and focusIdx == bIdx)
          else
            lcd.drawFilledRectangle(cx, ry, colW, 24, bg)
            if isMineCell and not showDone then
              lcd.drawRectangle(cx, ry, colW, 24, bord)
            end
            local hasPilotBar = seat and (isMineCell or seat.kind == 0) and txt ~= "--"
            if hasPilotBar then
              local barSlot = (isMineCell and me.slot and me.slot > 0) and me.slot or (seat.colorSlot or ch)
              _P.drawPilotBar(cx + 4, ry + 5, 14, isMineCell and myCol or _P.pilotColor(barSlot))
              lcd.drawText(cx + 3 + math.floor((colW - 3) / 2), vcenter(ry, 24, FH_SML), _P.clipToPx(txt, colW - 12, SMLSIZE, false), fg + CENTER + SMLSIZE)
            else
              lcd.drawText(cx + math.floor(colW / 2), vcenter(ry, 24, FH_SML), _P.clipToPx(txt, colW - 6, SMLSIZE, false), fg + CENTER + SMLSIZE)
            end
          end
        end
      end
      if inQueueRow then
        if listEnterFocus then listEnterFocus = false end
        if (me.qCellFirstBtn or 0) == 0 then
          listActive = "queue"
          q.editRow = nil
          focusIdx = 0
        elseif (focusIdx or 0) < me.qCellFirstBtn or (focusIdx or 0) > (me.qCellLastBtn or me.qCellFirstBtn) then
          focusIdx = me.qCellFirstBtn
        end
      elseif inQueue then
        listEnterFocus = false
        focusIdx = 0
      end
      if (not inAnyQueue) and qBoxIdx > 0 and focusIdx == qBoxIdx then
        lcd.drawRectangle(6, 59, qBoxW, 136, C_ACCENT)
        lcd.drawRectangle(7, 60, qBoxW - 2, 134, C_ACCENT)
      end
    end

    if hasBar then
      local bx, by, bw, bh = 467, 61, 4, 132
      lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
      local thumbH = math.max(20, math.floor((bh - 2) * visRows / tot))
      local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * q.scroll / math.max(1, maxSc))
      lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, (listActive == "queue") and C_BORD_HI or C_BORDER)
    end

    local function jumpTo(rel)
      if rel and rel ~= 255 then
        q.scroll = math.max(0, math.min(maxSc, rel - 1))
        q.selRow = rel
        q.editRow = nil
        listActive = "queue"
        focusIdx = 0
        lastPollTick = 0
      end
    end

    if not isOQ then
      if q.myRel ~= 255 then
        addIconBtn(8, 202, 266, 38, "JUMP TO MY HEAT", "play", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function() jumpTo(q.myRel) end, "Q_JUMP_MINE", true, 7)
      else
        addIconBtn(8, 202, 266, 38, "NOT IN AN UPCOMING HEAT", "play", C_DIS_TEXT, C_DIS_BG, C_DIS_TEXT, C_DIS_BORD, nil, "Q_JUMP_MINE", true, 7)
      end
      addIconBtn(282, 202, 190, 38, "CURRENT HEAT", "zap", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function() jumpTo(q.curRel) end, "Q_JUMP_CUR", true, 7)
    elseif q.queued then
      local myRow = (q.myRel ~= 255) and q.rows[q.myRel] or nil
      local myCh = "--"
      if myRow then
        for ci = 1, 4 do
          if myRow.seats[ci] and myRow.seats[ci].mine then myCh = myRow.seats[ci].ch end
        end
      end
      drawBox(8, 202, 266, 38, C_GOOD_BG, C_GOOD_BORD, 7)
      lcd.drawText(141, vcenter(202, 38, FH_SML), "YOU: " .. heatDisp(myRow and myRow.lbl or me.heatLabel) .. "  on  " .. myCh, C_GOOD + CENTER + SMLSIZE)
      addIconBtn(282, 202, 190, 38, q.auto and "STEP AWAY" or "LEAVE QUEUE", "pause", C_ACCENT, C_ACT_SEC, C_TEXT, C_BORD_SEC, function()
        for _, r in pairs(q.rows) do
          for ci = 1, 4 do
            local s2 = r.seats and r.seats[ci]
            if s2 and s2.mine and r.joinable then s2.mine = false; s2.kind = 1 end
          end
        end
        q.queued = false
        q.myRel = 255
        if q.auto then
          sendCmd(CMD_PILOT_READY, 2, 0, "Stepped away from the queue")
        else
          sendCmd(CMD_PILOT_LEAVE, 0, 0, "Left the queue")
        end
      end, "Q_LEAVE", true, 7)
    else
      local lbl = (q.auto and q.away) and "I'M BACK: REJOIN QUEUE" or "QUICK JOIN NEXT OPEN HEAT"
      addIconBtn(8, 202, LCD_W - 16, 38, lbl, "plus", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        if q.auto and q.away then
          sendCmd(CMD_PILOT_READY, 1, 0, "Rejoining the queue...")
        else
          sendCmd(CMD_PILOT_QUICK_JOIN, 0, 0, "Joining next open heat...")
        end
      end, "Q_QUICK_JOIN", true, 7)
    end

  else
    local tot = me.totalPilots or 0
    local maxSc = math.max(0, tot - 5)
    if (me.statScroll or 0) > maxSc then me.statScroll = maxSc end

    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, "BACK", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Standings", C_TEXT + BOLD)
    drawPill(358, 6, 114, 24, me.rank > 0 and string.format("RANK #%d/%d", me.rank, tot) or "--", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)

    local function paintStatListWindow(isScroll)
      local curSc = math.max(0, math.min(maxSc, me.statScroll or 0))
      me.statScroll = curSc
      _P.drawStandingsTable({
        LCD_W = LCD_W,
        totalPilots = tot,
        scroll = curSc,
        cutline = me.cutline or 0,
        isQualCut = me.isQualCut == true,
        isScrollRepaint = isScroll == true,
        drawBox = drawBox,
        drawPill = drawPill,
        C = {
          BG = C_BG, SURF = C_SURF, SURF2 = C_SURF2, SURF3 = C_SURF3,
          BORDER = C_BORDER, BORD_HI = C_BORD_HI, TEXT = C_TEXT, TEXT2 = C_TEXT2, MUTED = C_MUTED,
          ACCENT = C_ACCENT, ACC_BG = C_ACC_BG, ACC_BORD = C_ACC_BORD,
          GOOD = C_GOOD, GOOD_BG = C_GOOD_BG, GOOD_BORD = C_GOOD_BORD,
        },
        getRow = function(absIdx, i)
          local r = me.statCache and me.statCache[absIdx]
          if (not r) and i <= me.statCount and me.stats[i] and me.stats[i].rank == absIdx + 1 then
            r = me.stats[i]
          end
          return r
        end,
      })
    end
    paintStatListWindow(false)
    me.statListRepaint = function() paintStatListWindow(true) end
  end

  local armedFoot = isQuadArmed()
  local msg = (toastMsg ~= "" and now < toastUntil) and toastMsg
    or (armedFoot and "LOCKED (ARMED)  |  Disarm to unlock touchscreen & keys")
    or ((tab == 2 or tab == 5) and listActive == "queue_row" and "Wheel: pick seat  |  ENTER: join/leave  |  RTN: back to heats")
    or ((tab == 2 or tab == 5) and listActive == "queue" and (activeQ().isOQ and "Wheel: select heat  |  ENTER: pick seat  |  RTN: exit list" or "Wheel: scroll heats  |  RTN: exit list"))
    or (tab == 2 and (not me.q.isOQ and "Heats are assigned by the Race Director  |  Scroll to browse"
      or (me.q.auto and "Auto re-queue ON  |  You're added back after each heat"
        or "Tap an open seat to join  |  Tap YOU to leave")))
    or "Race Pilot  |  Open Profile to sign out"
  lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
  lcd.drawText(12, vcenter(248, 24, FH_SML), msg, (((now < toastUntil) or armedFoot) and C_ACCENT or C_MUTED) + SMLSIZE)
  if _ovOpen then focusIdx = _savedFocus end
  renderColorOverlayModal()
end

local function handleEvents(event, touch)
  local now = getTime()
  if bpWifiState == 2 then
    return _N.handleApEvent(getNetCtx(), event, touch)
  end
  if isQuadArmed() and not isOfflineOverlayActive(now) then
    local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
      or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeLeft and not touch.swipeRight)
    if isTap or event == EVT_VIRTUAL_ENTER or event == EVT_VIRTUAL_EXIT then
      setToast("SCREEN LOCKED - Disarm to unlock", 120)
    end
    return false
  end
  if isOfflineOverlayActive(now) then
    if event == EVT_VIRTUAL_EXIT then return true end
    if event == EVT_VIRTUAL_NEXT and #buttons > 0 then focusIdx = (focusIdx % #buttons) + 1; return false end
    if event == EVT_VIRTUAL_PREV and #buttons > 0 then focusIdx = focusIdx <= 1 and #buttons or (focusIdx - 1); return false end
    if event == EVT_VIRTUAL_ENTER then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.action then _P.fire(b) else lastPollTick = 0; uiDirty = true end
      return false
    end
    local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
      or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeLeft and not touch.swipeRight)
    if isTap and touch and touch.x then
      for i = 1, #buttons do
        local b = buttons[i]
        if b.x and touch.x >= b.x and touch.x <= b.x + b.w and touch.y >= b.y and touch.y <= b.y + b.h then
          if b.action then _P.fire(b, touch) end
          return false
        end
      end
    end
    return false
  end
  if unpairConfirm then
    if event == EVT_VIRTUAL_EXIT then
      unpairConfirm = false
      focusIdx = 0
      uiDirty = true
      return false
    end
    if event == EVT_VIRTUAL_NEXT and #buttons > 0 then focusIdx = (focusIdx % #buttons) + 1; return false end
    if event == EVT_VIRTUAL_PREV and #buttons > 0 then focusIdx = focusIdx <= 1 and #buttons or (focusIdx - 1); return false end
    if event == EVT_VIRTUAL_ENTER then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.action then _P.fire(b) end
      return false
    end
    local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
      or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeLeft and not touch.swipeRight)
    if isTap and touch and touch.x then
      for i = 1, #buttons do
        local b = buttons[i]
        if b.x and touch.x >= b.x and touch.x <= b.x + b.w and touch.y >= b.y and touch.y <= b.y + b.h then
          if b.action then _P.fire(b, touch) end
          return false
        end
      end
    end
    return false
  end
  if me.dncConfirm then
    if event == EVT_VIRTUAL_EXIT then
      me.dncConfirm = nil
      focusIdx = IS_COLOR and 0 or 1
      uiDirty = true
      return false
    end
    if event == EVT_VIRTUAL_NEXT and #buttons > 0 then
      focusIdx = (focusIdx % #buttons) + 1
      return false
    elseif event == EVT_VIRTUAL_PREV and #buttons > 0 then
      focusIdx = focusIdx <= 1 and #buttons or (focusIdx - 1)
      return false
    elseif event == EVT_VIRTUAL_ENTER then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.action then _P.fire(b) end
      return false
    end
    local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
      or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeLeft and not touch.swipeRight)
    if isTap and touch and touch.x then
      for i = 1, #buttons do
        local b = buttons[i]
        if b.x and touch.x >= b.x and touch.x <= b.x + b.w and touch.y >= b.y and touch.y <= b.y + b.h then
          if b.action then _P.fire(b, touch) end
          return false
        end
      end
    end
    return false
  end
  if errModal then
    if event == EVT_VIRTUAL_EXIT or event == EVT_VIRTUAL_ENTER then
      errModal = nil
      focusIdx = IS_COLOR and 0 or 1
      uiDirty = true
      return false
    end
    local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
      or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeLeft and not touch.swipeRight)
    if isTap and touch and touch.x then
      for i = 1, #buttons do
        local b = buttons[i]
        if b.x and touch.x >= b.x and touch.x <= b.x + b.w and touch.y >= b.y and touch.y <= b.y + b.h then
          if b.action then _P.fire(b, touch) end
          return false
        end
      end
    end
    return false
  end
  if modal then
    if event == EVT_VIRTUAL_EXIT then modal = nil; uiDirty = true; return false end
    if event == EVT_VIRTUAL_NEXT then modal.sel = (modal.sel % #modal.items) + 1; uiDirty = true; return false end
    if event == EVT_VIRTUAL_PREV then modal.sel = ((modal.sel - 2) % #modal.items) + 1; uiDirty = true; return false end
    if event == EVT_VIRTUAL_ENTER then
      local it = modal.items[modal.sel]
      modal = nil
      uiDirty = true
      if it and it.fn then it.fn() end
      return false
    end
    return false
  end
  if kbMode and _N.handleKbEvent(getNetCtx(), event, touch) then
    if not wifiMgr.kbFastPainted then uiDirty = true end
    return false
  end
  if wifiMgr.open and _N.handleWifiEvent(getNetCtx(), event, touch) then
    return false
  end

  if tab == 6 and _P.isPilotSettingsEditing() and not kbMode and not wifiMgr.open then
    local handled, fastPainted = _P.handlePilotSettingsEvent(event, function(v, toastTxt) setToast(toastTxt or ("Lap Audio -> " .. _P.lapAudioLabel(v)), 120); uiDirty = true end, function() uiDirty = true end)
    if handled then
      if not fastPainted then uiDirty = true end
      return false
    end
  end

  if event == EVT_VIRTUAL_EXIT then
    if kbMode then kbMode = nil; focusIdx = IS_COLOR and 0 or 1; return false end
    if wifiMgr.open then
      if wifiMgr.startup then return true end
      wifiMgr.open = false; wifiMgr.moreOpen = false; wifiMgr.srvIpOpen = false; wifiMgr.autoClose = false; wifiMgr.listActive = false; focusIdx = IS_COLOR and 0 or 1; lastPollTick = 0; return false
    end
    if listActive == "queue_row" then
      local aq = activeQ()
      listActive = "queue"
      aq.editRow = nil
      focusIdx = 0
      uiDirty = true
      return false
    end
    if listActive then
      listRefocus = listActive
      listActive = nil
      uiDirty = true
      return false
    end
    if isDiscoveringInitial() then return true end
    if claimMode then
      if me.switchingPilot then
        me.switchingPilot = false
        claimMode = false
        focusIdx = IS_COLOR and 0 or 1
        lastPollTick = 0
        return false
      elseif me.claimFromSignIn and me.uidBound and me.boundName ~= "" then
        me.claimFromSignIn = false
        claimMode = false
        focusIdx = IS_COLOR and 0 or 1
        lastPollTick = 0
        return false
      end
      wifiMgr.startup = true
      openWifiManager(true)
      return false
    end
    if not me.identityConfirmed then
      wifiMgr.startup = true
      openWifiManager(true)
      return false
    end
    if me.identityConfirmed and not me.raceConfirmed then
      me.identityConfirmed = false
      focusIdx = IS_COLOR and 0 or 1
      lastPollTick = 0
      return false
    end
    if tab > 0 then goBack(); return false end
    me.raceConfirmed = false
    listActive = nil
    focusIdx = IS_COLOR and 0 or 1
    lastPollTick = 0
    return false
  end
  if not wifiMgr.open and not kbMode and not claimMode and not isDiscoveringInitial() and me.raceConfirmed then
    local order = me.isOpenQual and { 1, 2, 5, 3, 4, 6 } or { 1, 2, 3, 4, 6 }
    if EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE then
      listActive = nil
      local nxt = order[1]
      for i = 1, #order do if order[i] == tab then nxt = order[(i % #order) + 1]; break end end
      navTo(nxt, true); return false
    end
    if EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE then
      listActive = nil
      local prv = order[#order]
      for i = 1, #order do if order[i] == tab then prv = order[i == 1 and #order or (i - 1)]; break end end
      navTo(prv, true); return false
    end
  end

  -- Live finger-drag swipe scrolling for Standings and Claim lists
  if IS_COLOR and touch and not kbMode and not wifiMgr.open and not errModal then
    local curSc, maxSc, rH, minY, maxY, applySc
    if claimMode and (me.claimTotal or 0) > 5 then
      curSc, maxSc, rH, minY, maxY = me.claimScroll or 0, math.max(0, (me.claimTotal or 0) - 5), 30, 76, 232
      applySc = function(n) me.claimScroll = n; lastPollTick = 0 end
    elseif tab == 0 and me.raceConfirmed and not claimMode then
      local consumed, changed = _P.handleMainMenuTouch(me, event, touch, me.menuTotal or 5)
      if changed then
        local prevFoc = focusIdx
        focusIdx = 0
        if prevFoc > 0 and buttons[prevFoc] and buttons[prevFoc].repaint and not buttons[prevFoc].carouselPaint then
          buttons[prevFoc].repaint(false)
        end
        if me._carouselPaint then me._carouselPaint(0) else uiDirty = true end
      end
      if consumed then return false end
    elseif (tab == 2 or tab == 5) and me.raceConfirmed and (activeQ().total or 0) > 5 then
      local aq = activeQ()
      curSc, maxSc, rH, minY, maxY = aq.scroll or 0, math.max(0, (aq.total or 0) - 5), 27, 58, 198
      applySc = function(n)
        aq.scroll = n
        if not (aq.rows and aq.rows[n] and aq.rows[n + 4]) then lastPollTick = 0 end
        uiDirty = true
      end
    elseif tab == 3 and me.raceConfirmed and (me.totalPilots or 0) > 5 then
      curSc, maxSc, rH, minY, maxY = me.statScroll or 0, math.max(0, (me.totalPilots or 0) - 5), 34, 70, 240
      applySc = function(n)
        me.statScroll = n
        if not (me.statCache and me.statCache[n] and me.statCache[n + 4]) then lastPollTick = 0 end
        if me.statListRepaint then me.statListRepaint() else uiDirty = true end
      end
    end
    if applySc then
      local consumed, newSc, changed = _P.handleTouchDrag(wifiMgr, event, touch, minY, maxY, curSc, maxSc, rH)
      if changed then
        local prevFoc = focusIdx
        focusIdx = 0
        if prevFoc > 0 and buttons[prevFoc] and buttons[prevFoc].repaint then
          buttons[prevFoc].repaint(false)
        end
        applySc(newSc)
        if not (tab == 3 and me.statListRepaint) then uiDirty = true end
      end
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
          if IS_COLOR and kbMode and wifiMgr.kbFastPainted then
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

  if EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not kbMode and not wifiMgr.open then
    if claimMode then
      if touch.swipeUp and (me.claimScroll or 0) + 5 < (me.claimTotal or 0) then
        me.claimScroll = math.min(math.max(0, (me.claimTotal or 0) - 5), (me.claimScroll or 0) + 3)
        uiDirty = true
        return false
      elseif touch.swipeDown and (me.claimScroll or 0) > 0 then
        me.claimScroll = math.max(0, (me.claimScroll or 0) - 3)
        uiDirty = true
        return false
      end
    elseif tab == 2 or tab == 5 then
      local q = activeQ()
      local maxSc = math.max(0, (q.total or 0) - 5)
      if touch.swipeUp and q.scroll < maxSc then
        q.scroll = math.min(maxSc, q.scroll + 2)
        lastPollTick = 0
        uiDirty = true
        return false
      elseif touch.swipeDown and q.scroll > 0 then
        q.scroll = math.max(0, q.scroll - 2)
        lastPollTick = 0
        uiDirty = true
        return false
      end
    elseif tab == 3 then
      local maxSc = math.max(0, (me.totalPilots or 0) - 5)
      if touch.swipeUp and (me.statScroll or 0) < maxSc then
        me.statScroll = math.min(maxSc, (me.statScroll or 0) + 2)
        lastPollTick = 0
        uiDirty = true
        return false
      elseif touch.swipeDown and (me.statScroll or 0) > 0 then
        me.statScroll = math.max(0, (me.statScroll or 0) - 2)
        lastPollTick = 0
        uiDirty = true
        return false
      end
    end
  end

  local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
    or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeLeft and not touch.swipeRight and not touch.swipeUp and not touch.swipeDown)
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
          if IS_COLOR and kbMode and wifiMgr.kbFastPainted then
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
  elseif event == EVT_VIRTUAL_NEXT and #buttons > 0 then
    local curB = buttons[focusIdx]
    if kbMode then
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    elseif listActive == "claim" then
      if curB and curB.isClaimRow and curB.rowPos == 5 and (me.claimScroll or 0) + 5 < (me.claimTotal or 0) then
        me.claimScroll = (me.claimScroll or 0) + 1
        uiDirty = true
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif listActive == "queue" then
      local aq = activeQ()
      local tot = aq.total or 0
      local vr = me.qVisRows or 5
      if tot > 0 then
        local curR = aq.selRow or aq.scroll or 0
        if curR < tot - 1 then
          aq.selRow = curR + 1
          if aq.selRow >= (aq.scroll or 0) + vr then
            aq.scroll = aq.selRow - vr + 1
            lastPollTick = 0
          end
          uiDirty = true
        end
      end
    elseif listActive == "queue_row" then
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
    elseif tab == 0 and curB and curB.isMenuRow and curB.rowPos == 5 and (me.menuScroll or 0) + 5 < (me.menuTotal or 0) then
      me.menuScroll = (me.menuScroll or 0) + 1
      uiDirty = true
    elseif tab == 3 and not claimMode and me.raceConfirmed then
      local maxSc = math.max(0, (me.totalPilots or 0) - 5)
      if (me.statScroll or 0) < maxSc then
        me.statScroll = (me.statScroll or 0) + 1
        if not (me.statCache and me.statCache[me.statScroll + 4]) then lastPollTick = 0 end
        if me.statListRepaint then me.statListRepaint() else uiDirty = true end
      end
    else
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    end
  elseif event == EVT_VIRTUAL_PREV and #buttons > 0 then
    local curB = buttons[focusIdx]
    if kbMode then
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    elseif listActive == "claim" then
      if curB and curB.isClaimRow and curB.rowPos == 1 and (me.claimScroll or 0) > 0 then
        me.claimScroll = (me.claimScroll or 0) - 1
        uiDirty = true
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif listActive == "queue" then
      local aq = activeQ()
      local tot = aq.total or 0
      if tot > 0 then
        local curR = aq.selRow or aq.scroll or 0
        if curR > 0 then
          aq.selRow = curR - 1
          if aq.selRow < (aq.scroll or 0) then
            aq.scroll = aq.selRow
            lastPollTick = 0
          end
          uiDirty = true
        end
      end
    elseif listActive == "queue_row" then
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
    elseif tab == 0 and curB and curB.isMenuRow and curB.rowPos == 1 and (me.menuScroll or 0) > 0 then
      me.menuScroll = (me.menuScroll or 0) - 1
      uiDirty = true
    elseif tab == 3 and not claimMode and me.raceConfirmed then
      if (me.statScroll or 0) > 0 then
        me.statScroll = (me.statScroll or 0) - 1
        if not (me.statCache and me.statCache[me.statScroll]) then lastPollTick = 0 end
        if me.statListRepaint then me.statListRepaint() else uiDirty = true end
      end
    else
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    end
  elseif event == EVT_VIRTUAL_ENTER then
    if kbMode then
      local idx = focusIdx > 0 and focusIdx or (wifiMgr.kbSubmitIdx or 1)
      local b = buttons[idx]
      wifiMgr.kbFastPainted = false
      if b and b.action then _P.fire(b) end
      if not (IS_COLOR and kbMode and wifiMgr.kbFastPainted) then uiDirty = true end
    elseif listActive == "queue" then
      local aq = activeQ()
      if aq.isOQ then
        local targetRel = aq.selRow or aq.scroll or 0
        for i = 1, #buttons do
          if buttons[i].isQueueCell and buttons[i].qRel == targetRel then
            listActive = "queue_row"
            aq.editRow = targetRel
            listEnterFocus = true
            focusIdx = i
            uiDirty = true
            break
          end
        end
      end
    else
      uiDirty = true
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.action then _P.fire(b) end
    end
  end
  return false
end

local function init(opts)
  if IS_COLOR then
    C_BG        = rgb(8, 8, 10)
    C_SURF      = rgb(16, 16, 18)
    C_SURF2     = rgb(32, 32, 35)
    C_SURF3     = rgb(40, 40, 43)
    C_ACT_SEC   = rgb(32, 32, 35)
    C_BORDER    = rgb(48, 48, 52)
    C_BORD_HI   = rgb(80, 80, 85)
    C_BORD_SEC  = rgb(80, 80, 85)
    C_TEXT      = rgb(243, 246, 250)
    C_TEXT2     = rgb(182, 192, 206)
    C_MUTED     = rgb(120, 122, 126)
    C_ACCENT    = rgb(212, 255, 58)
    C_ACC_INK   = rgb(8, 8, 10)
    C_ACC_BG    = rgb(38, 48, 22)
    C_ACC_BORD  = rgb(120, 150, 34)
    C_GOOD      = rgb(46, 213, 115)
    C_GOOD_BG   = rgb(18, 42, 30)
    C_GOOD_BORD = rgb(32, 118, 70)
    C_WARN      = rgb(255, 165, 2)
    C_WARN_BG   = rgb(46, 35, 16)
    C_BAD       = rgb(255, 82, 82)
    C_BAD_BG    = rgb(48, 20, 22)
    C_BAD_BORD  = rgb(132, 46, 52)
    C_DIS_BG    = rgb(16, 16, 18)
    C_DIS_BORD  = rgb(32, 32, 35)
    C_DIS_TEXT  = rgb(72, 74, 78)
    C_SEM.revFg = rgb(125, 211, 252)
    C_SEM.revBg = rgb(18, 36, 48)
    C_SEM.revBd = rgb(42, 92, 128)
  end
  bootTick = getTime()
  wifiMgr.hideP17Clk = IS_COLOR
  wifiMgr.fhash = {}
  splashDone = false
  switchViewReq = nil
  navStack = {}
  focusIdx = IS_COLOR and 0 or 1
  listActive = nil
  listEnterFocus = false
  listRefocus = nil
  modal = nil
  errModal = nil
  unpairConfirm = false
  kbMode = nil
  txRetry = nil
  bpTxRetry = nil
  toastMsg = ""
  toastUntil = 0
  lastPollTick = 0
  lastDrawTick = -100
  uiDirty = true
  if opts then
    if opts.bpMdns and opts.bpMdns ~= "" then bpMdns = opts.bpMdns end
    if opts.bpIp and opts.bpIp ~= "" then bpIp = opts.bpIp end
    if opts.bpSsid and opts.bpSsid ~= "" then bpSsid = opts.bpSsid end
    if opts.bpWifiState ~= nil then bpWifiState = opts.bpWifiState end
    if opts.bpServerIp and opts.bpServerIp ~= "" then bpServerIp = opts.bpServerIp end
  end
  unifiedMode = (opts and opts.unified) and true or false
  canDirect = (opts and opts.canDirect) and true or false
  if opts and opts.resetCaches then
    me.hasActiveRace = false
    me.statsSeen = false
    me.statCount = 0
    me.q = { total = 0, curRel = 255, myRel = 255, rev = 0, rows = {}, scroll = 0, seen = false, scrollInit = false }
    me.sched = { total = 0, curRel = 255, myRel = 255, rev = 0, rows = {}, scroll = 0, seen = false, scrollInit = false }
  end
  if unifiedMode then
    splashDone = true
    hasEverConnected = true
    lastServerTick = bootTick
    if opts and opts.fastPoll then bootTick = bootTick - 12 end
    wifiMgr.open = false
    wifiMgr.startup = false
    claimMode = false
    me.identityConfirmed = true
    me.raceConfirmed = true
    if opts.mySlot and opts.mySlot > 0 then me.slot = opts.mySlot end
    if opts.myName and opts.myName ~= "" then me.boundName = opts.myName; me.name = opts.myName; me.uidBound = true end
    tab = 0
  end
  lastArmedState = isQuadArmed(true)
  me._uiArmed = isQuadArmed()
  _P.logInit("RP")
  if (not unifiedMode) and collectgarbage then pcall(collectgarbage, "collect") end
end

local function run(event, touch)
  if event == nil then return 2 end
  local isWheelStep = (event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV)
  local wasSwallow = wifiMgr.swallowTouchEnd
  wifiMgr.kbFastPainted = false
  if not (IS_COLOR and kbMode) and event ~= 0 and (not isWheelStep) and (not EVT_TOUCH_SLIDE or event ~= EVT_TOUCH_SLIDE) and (not EVT_TOUCH_FIRST or event ~= EVT_TOUCH_FIRST) and (not wasSwallow) then
    uiDirty = true
  end
  local now = getTime()
  local armedLive = isQuadArmed()
  if armedLive ~= me._uiArmed then
    me._uiArmed = armedLive
    if armedLive and tab == 0 and me.raceConfirmed and not claimMode and me.heatRunning and me.seated and me.awayHeats == 0 then
      navTo(1)
    end
    lastPollTick = 0
    uiDirty = true
  end
  if not splashDone and (now - bootTick) >= SPLASH_TICKS then
    splashDone = true
    wifiMgr.splashPts = nil
    wifiMgr.startup = true
    openWifiManager(true)
    uiDirty = true
    if collectgarbage then pcall(collectgarbage, "collect") end
  end
  if not splashDone then
    if (now - bootTick) >= 12 then pollTelemetry() end
    if event == EVT_VIRTUAL_EXIT then return 1 end
    if IS_COLOR and not uiDirty and (now - lastDrawTick) < 15 then return 0 end
    uiDirty = false
    lastDrawTick = now
    buttons = {}
    drawColorSplashScreen(now)
    return 0
  end
  local prevFocus = focusIdx
  local isPageStep = (EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE) or (EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE)
  if (isWheelStep or isPageStep) and not (kbMode and (isPageStep or wifiMgr.kbEditing or wifiMgr.kbCaretMode)) then
    _P.wheelTick()
  end
  if handleEvents(event, touch) then return 1 end
  if switchViewReq then local s = switchViewReq; switchViewReq = nil; return s end
  if unifiedMode then
    if claimMode or not me.identityConfirmed then return "BACK_TO_PROFILE" end
    if not me.raceConfirmed then return "BACK_TO_EVENTS" end
  end
  if (now - bootTick) >= 12 then pollTelemetry() end
  if switchViewReq then local s = switchViewReq; switchViewReq = nil; return s end
  now = getTime()
  if canDirect and me.raceConfirmed and not claimMode and not wifiMgr.open and not kbMode and not isOfflineOverlayActive(now) then
    local hs = ""
    if me.heatRunning then
      hs = "running"
    elseif not me.heatInReview and not me.heatConfirmed then
      hs = "staged"
    end
    local swAct = _P.stepDirHeatSwitch(now, {
      canDirect = true,
      allowStartStop = (tab == 1),
      isArmed = isQuadArmed(),
      modalOpen = (modal ~= nil or errModal ~= nil),
      heatState = hs,
      onStart = function() sendCmd(0x10, 0, 0, "Heat Starting!") end,
      onCancel = function() sendCmd(0x11, 0, 0, "Cancelled Countdown") end,
      onStop = function() sendCmd(0x11, 0, 0, "Heat Stopped") end,
      onEstop = function() sendCmd(0x12, 0, 0, "EMERGENCY STOP!") end,
      onToast = setToast,
    })
    if swAct then uiDirty = true end
  end
  local toastOn = (toastMsg ~= "" and now < (toastUntil or 0))
  if event == 0 and wifiMgr.portalOpen and wifiMgr._qrWarm then _N.warmPortalQr(wifiMgr) end
  if toastOn ~= (wifiMgr.wasToastOn == true) then
    wifiMgr.wasToastOn = toastOn
    uiDirty = true
  end
  local alertOn = (now < (alertFlashUntil or 0))
  if alertOn ~= (wifiMgr.wasAlertOn == true) then
    wifiMgr.wasAlertOn = alertOn
    uiDirty = true
  end
  local refOn = (now < (wifiMgr.refreshUntilTick or 0))
  if refOn ~= (wifiMgr.wasRefOn == true) then
    wifiMgr.wasRefOn = refOn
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
      if not (IS_COLOR and _N.clearActiveKbKey(wifiMgr)) then
        wifiMgr.kbActiveUntil = 0; wifiMgr.kbActiveKey = nil; uiDirty = true
      end
    end
    if (wifiMgr.kbPeekUntil or 0) > 0 and now >= wifiMgr.kbPeekUntil then
      if not (IS_COLOR and _N.expireKbPeek(wifiMgr)) then
        wifiMgr.kbPeekUntil = 0; uiDirty = true
      end
    end
    if IS_COLOR and isWheelStep and (not uiDirty) and focusIdx ~= prevFocus then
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
    if IS_COLOR and not uiDirty then
      return 0
    end
  else
    if IS_COLOR and isWheelStep and (not uiDirty) and focusIdx ~= prevFocus then
      if _P.tryFastFocus(buttons, prevFocus, focusIdx) then return 0 end
      uiDirty = true
    end
    if IS_COLOR and not uiDirty then
      local animPeriod = ((refOn
             or (wifiMgr.open and (wifiMgr.scanning or wifiMgr.connecting or (wifiMgr.joinPhase or 0) > 0))
             or isDiscoveringInitial()
             or (isOfflineOverlayActive(now) and now < (wifiMgr.retryUntilTick or 0))) and 25)
        or nil
      if not animPeriod or (now - lastDrawTick) < animPeriod then
        return 0
      end
    end
  end
  uiDirty = false
  lastDrawTick = now
  buttons = {}
  drawColorUI(now)
  if focusIdx > #buttons and #buttons > 0 then focusIdx = 1 end
  return 0
end

return { init = init, run = run, hitboxes = function() return buttons end }
