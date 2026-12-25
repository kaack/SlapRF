-- TNS|SlapRF: Practice - Director|TNE
-- SlapRF Practice Director (128x64 / 212x64 monochrome, key navigation)
-- Mirrors pd_color.lua flow: Step 1 session list -> Step 2 pilot (or Director Only) -> LIVE | CHANNELS | LAPS

local BP_ADDR    = 0xCE
local RADIO_ADDR = 0xEA
local CRSF_WRITE = 0x2D

local K = {
  PAGE_BP_WIFI = 0x0F,
  PAGE_BP_LINK = 0x10,
  PAGE_PRAC_LIVE = 0x13,
  PAGE_PRAC_LAPS = 0x14,
  PAGE_CLAIM_UID = 0x1A,
  PAGE_DIR_SESSIONS = 0x1C,
  PAGE_ERROR = 0x1E,
  PAGE_LIVE_SIGNALS = 0x1F,
  CMD_POLL = 0x01,
  CMD_BP_WIFI_SCAN = 0x02,
  CMD_BP_WIFI_JOIN_IDX = 0x03,
  CMD_BP_WIFI_SET_SSID = 0x04,
  CMD_BP_WIFI_JOIN_MAN = 0x05,
  CMD_BP_SET_AUTH = 0x07,
  CMD_BP_SET_SERVER_IP = 0x08,
  CMD_PRAC_START = 0x20,
  CMD_PRAC_PAUSE = 0x21,
  CMD_PRAC_CLEAR = 0x23,
  CMD_PRAC_ASSIGN_CH = 0x25,
  CMD_PRAC_PUSH_VTX = 0x26,
  CMD_PRAC_SCRATCH_LAP = 0x27,
  CMD_PRAC_MIN_LAP = 0x28,
  CMD_PRAC_RF_SENS = 0x29,
  CMD_PRAC_MAX_LAP = 0x2A,
  CMD_PRAC_MIN_CROSS = 0x2B,
  CMD_PRAC_BEEP_MODE = 0x2C,
  CMD_PRAC_SET_CHECKIN = 0x2D,
  CMD_PRAC_ROSTER_FILTER = 0x2E,
  CMD_DIR_SELECT_PRAC = 0x33,
  CMD_DIR_CREATE_PRAC = 0x34,
  CMD_PRAC_LAP_FILTER = 0x35,
  CMD_TRACK_GATE_ACT = 0x3A,
  CMD_PRAC_TRACK_RULE = 0x3B,
  CMD_PILOT_CLAIM = 0x40,
  CMD_PILOT_UNBIND = 0x41,
  CMD_PILOT_CREATE = 0x4A,
  CMD_PILOT_ARM_STATE = 0x4C,
  CMD_PILOT_FILTER = 0x4D,
  CMD_PILOT_DELETE_LAP = 0x4F,
}
local HB_OFFSET_BIT    = 0x40
local ARMED_OFFSET_BIT = 0x20
local lastNoticeSeq    = -1

local BAND_CHARS = { [1]="R", [2]="F", [3]="E", [4]="A", [5]="I", [6]="B" }
local KB_MODES = {
  [1] = { lbl = "abc", cs = "abcdefghijklmnopqrstuvwxyz0123456789 " },
  [2] = { lbl = "ABC", cs = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 " },
  [3] = { lbl = "#+=", cs = "-_.:/@!#$%&*+=?()[]{}<>~'\"\\|^,;0123456789 " },
}
local kbCursor, kbEditing, kbEditPrev, kbEditPrevCur = 1, false, nil, 1
local FT = TINSIZE or SMLSIZE
local TAB_NAMES = { "LIVE", "CHANNELS", "LAPS" }
local TAB_X = { 1, 25, 70 }

-- ---------------------------------------------------------------- state
-- (all locals referenced by functions are declared up here: Lua 5.2 forward-reference pitfall)
local tab = 0 -- 0=MENU, 1=OVERVIEW, 2=CONTROL, 3=CHANNELS, 4=LAPS, 5=RULES
local unifiedMode = false
local switchViewReq = nil
local menuScroll = 0
local lapFilterSlot = nil -- nil=Laps chooser submenu, 0=All Pilots, >0=specific pilot slot
local lapFilterName = ""
local lapMenuScroll = 0
local ruleEdit = nil -- { key="minLap"|"rfSens", val=n, step=1|5, min=2|5, max=120|100 }
local focusIdx = 1
local listActive = nil
local listEnterFocus = false
local listRefocus = nil
local lastPollTick = 0
local armOverride = false
local clearConfirmUntil = 0
local modal = nil
local errModal = nil
local unpairConfirm = false
local deleteLapConfirm = nil
local lastErrSeq = 0

local bootTick = 0
local hasEverConnected = false
local onboardingChecked = false
local wizMode = false
local wizStep = 1 -- 1=Who Are You? (Pair Radio), 2=Practice Sessions
local claimOffset = 0
local lastArmedState = false

local lastServerTick = 0
local lastBpTick = 0
local bpWifiState = 0
local bpIp = "0.0.0.0"
local bpSsid = ""
local bpFlags = 0
local bpServerIp = ""
local bpAckSeq = 0
local wasOfflineOverlay = false

local wiz = {
  offset = 0, scroll = 0, total = 0,
  sessionReady = false, mySlot = 0, myName = "", hasElrs = false, pickingPilot = false,
  rowCache = {},
  rows = {
    { idx1=0, selected=false, active=false, paused=false, done=false, metric=0, pilots=0, name="" },
    { idx1=0, selected=false, active=false, paused=false, done=false, metric=0, pilots=0, name="" },
  },
  claimCount = 0, claimTotal = 0, claimScroll = 0, claimFilter = "",
  claimCache = {},
}

local kbMode = nil
local kbText = ""
local kbLayer = 1
local monoCharIdx = 1
local bpTxRetry = nil
local wifiMgr = {
  open = false, offset = 0, total = 0,
  scanning = false, savedView = false, serverKnown = false, atomicJoin = false,
  autoClose = false, joinPhase = 0, joinSsid = "", joinStartTick = 0, connectedUntilTick = 0, pollAlt = 0,
  selIdx = 0, selSsid = "", selSaved = false, awaitingPass = false, awaitingUntil = 0, lastPushTick = -1,
  rows = {
    { present=false, secured=false, saved=false, connected=false, connecting=false, ssid="" },
    { present=false, secured=false, saved=false, connected=false, connecting=false, ssid="" },
  },
}
local SPLASH_TICKS = 130
local splashDone = false

local st = {
  running = false, paused = false, clockSec = 0, ackSeq = 0, rbMask = 0, totalLaps = 0,
  pilotTotal = 0, pilotScroll = 0, pilotCache = {}, selPilotSlot = 0, selPilotName = "",
  rosterTotal = 0, rosterScroll = 0, rosterCache = {}, rosterFilter = "",
  pilots = {
    { slot=0, name="---", ch="--", active=false, armed=false, laps=0, lastCs=0 },
    { slot=0, name="---", ch="--", active=false, armed=false, laps=0, lastCs=0 },
    { slot=0, name="---", ch="--", active=false, armed=false, laps=0, lastCs=0 },
    { slot=0, name="---", ch="--", active=false, armed=false, laps=0, lastCs=0 },
  },
  minLapSec = 10, maxLapSec = 0, minCrossCs = 10, beepMode = 1, rfSensPct = 50, lapCount = 0, lapScroll = 0, hasMoreLaps = false,
  recentLaps = {
    { idLo=0, idHi=0, name="---", ch="--", num=0, scratched=false, cs=0 },
    { idLo=0, idHi=0, name="---", ch="--", num=0, scratched=false, cs=0 },
    { idLo=0, idHi=0, name="---", ch="--", num=0, scratched=false, cs=0 },
    { idLo=0, idHi=0, name="---", ch="--", num=0, scratched=false, cs=0 },
  },
}

local nextSeq = 1
local txRetry = nil
local toastMsg = ""
local toastUntil = 0
local buttons = {}

-- ---------------------------------------------------------------- helpers
local function clipStr(s, maxLen)
  if not s then return "" end
  if #s <= maxLen then return s end
  return string.sub(s, 1, maxLen)
end

local function setToast(msg, dur)
  toastMsg = msg
  toastUntil = getTime() + (dur or 140)
end

local function isLinkOnline(now)
  return (lastServerTick > 0) and ((now - lastServerTick) < 420)
end

local function isOfflineOverlayActive(now)
  if wifiMgr.open or not hasEverConnected then return false end
  return not isLinkOnline(now)
end

local function isQuadArmed()
  if getValue and (tonumber(getValue("sim_unlock")) or 0) > 150 then return false end
  local v = getValue("ch5")
  return type(v) == "number" and v > 150
end

local function composePollOffset(baseOff, now, fastToggle)
  local off = baseOff or 0
  local period = fastToggle and 55 or 100
  if bit32.band(math.floor(now / period), 1) == 1 then off = bit32.bor(off, HB_OFFSET_BIT) end
  if isQuadArmed() then off = bit32.bor(off, ARMED_OFFSET_BIT) end
  return off
end

local function navTo(nextTab)
  if nextTab ~= tab then
    tab = nextTab
    listActive = nil
    ruleEdit = nil
    if nextTab ~= 4 then lapFilterSlot = nil; lapMenuScroll = 0 end
    lastPollTick = 0
  end
  focusIdx = 1
end

local function openWizard(step, fromMenu)
  wizMode = true
  wizStep = step or 1
  wiz.fromMenu = (fromMenu == true)
  wiz.pickingPilot = false
  kbMode = nil
  modal = nil
  focusIdx = 1
  lastPollTick = 0
end

local function closeWizard()
  wizMode = false
  wiz.fromMenu = false
  wiz.pickingPilot = false
  tab = 0
  focusIdx = 1
  lastPollTick = 0
end

local function resetSessionView()
  st.pilotTotal = 0
  st.pilotScroll = 0
  st.pilotCache = {}
  st.selPilotSlot = 0
  st.selPilotName = ""
  st.totalLaps = 0
  st.lapCount = 0
  st.lapScroll = 0
  st.hasMoreLaps = false
  for i = 1, 4 do
    local p = st.pilots[i]
    p.slot = 0; p.name = "---"; p.ch = "--"; p.active = false; p.armed = false; p.laps = 0; p.lastCs = 0
  end
end

local function showErrorModal(title, msg, sev)
  errModal = {
    title = clipStr((title and title ~= "") and title or "ACTION ERROR", 18),
    msg = (msg and msg ~= "") and msg or "Request could not be completed",
    sev = sev or 2,
  }
  if playTone then playTone(360, 130, 0) end
end

local function splitModalLines(msg, maxChars)
  if not msg or msg == "" then return "", nil end
  if #msg <= maxChars then return msg, nil end
  local cut = maxChars
  for i = maxChars, math.max(1, maxChars - 12), -1 do
    if string.sub(msg, i, i) == " " then cut = i - 1; break end
  end
  local l1 = string.gsub(string.sub(msg, 1, cut), "%s+$", "")
  local l2 = string.gsub(string.sub(msg, cut + 1), "^%s+", "")
  return l1, clipStr(l2, maxChars)
end

-- first uncached row inside the visible window (page-aligned), else refresh the visible window
local function windowPollOffset(cache, sc, vis, total, page)
  for i = sc, math.min(total - 1, sc + vis - 1) do
    if not cache[i] then return math.floor(i / page) * page end
  end
  return sc
end

-- first uncached row inside visible window, else 1 off-screen page ahead, else refresh visible page
local function rosterLookaheadOffset(cache, sc, vis, total, page)
  if total <= 0 then return 0 end
  local lastVis = math.min(total - 1, sc + vis - 1)
  for i = sc, lastVis do
    if not cache[i] then return math.floor(i / page) * page end
  end
  local nextStart = (math.floor(lastVis / page) + 1) * page
  if nextStart < total and not cache[nextStart] then return nextStart end
  return math.floor(sc / page) * page
end

local function activePollTarget()
  if not onboardingChecked or (wizMode and wizStep == 2) then
    return K.PAGE_DIR_SESSIONS, 0x10 + bit32.band(windowPollOffset(wiz.rowCache, wiz.scroll, 5, wiz.total, 2), 0x0F)
  end
  if wizMode then
    if wiz.mySlot == 0 or wiz.pickingPilot then
      return K.PAGE_CLAIM_UID, bit32.band(windowPollOffset(wiz.claimCache, wiz.claimScroll, 3, wiz.claimTotal, 5), 0x1F)
    end
    return K.PAGE_DIR_SESSIONS, 0x10 + bit32.band(windowPollOffset(wiz.rowCache, wiz.scroll, 5, wiz.total, 2), 0x0F)
  end
  if tab == 7 then
    local sc = (st.sig and st.sig.scope) or 1
    if sc < 1 or sc > 4 then sc = 1 end
    return K.PAGE_PRAC_LAPS, 0x18 + sc
  end
  if tab == 6 then
    return 0x15, 2
  end
  if tab == 4 and lapFilterSlot ~= nil then
    return K.PAGE_PRAC_LAPS, 0x80 + bit32.band(st.lapScroll, 0x1F)
  end
  if tab == 5 then
    local sc = ((st.trackSubTab or 1) == 2) and (st.trackRuleScope or 0) or 0
    if sc > 0 and sc <= 7 then
      return K.PAGE_PRAC_LAPS, 0x10 + sc
    end
    return K.PAGE_PRAC_LAPS, 0x1F
  end
  if tab == 3 then
    local off = rosterLookaheadOffset(st.rosterCache, st.rosterScroll, 4, st.rosterTotal, 4)
    return K.PAGE_PRAC_LIVE, 0x10 + bit32.band(math.floor(off / 4), 0x0F)
  end
  if tab == 0 and (st.totalLaps or 0) >= 255 then
    if not st.totalLapsExact then
      return K.PAGE_PRAC_LAPS, 1
    end
    st.menuPollAlt = 1 - (st.menuPollAlt or 0)
    if st.menuPollAlt == 1 then
      return K.PAGE_PRAC_LAPS, 1
    end
  end
  local off = 0
  if tab == 1 then
    off = windowPollOffset(st.pilotCache, st.pilotScroll, 5, st.pilotTotal, 4)
  elseif tab == 4 and lapFilterSlot == nil then
    off = windowPollOffset(st.pilotCache, lapMenuScroll, 5, st.pilotTotal, 4)
  end
  return K.PAGE_PRAC_LIVE, 0x80 + bit32.band(off, 0x1F)
end

local function pushCRSF(seq, cmd, a0, a1, extraStr)
  if not crossfireTelemetryPush then return false end
  local nowT = getTime()
  if seq == 0 and cmd == K.CMD_POLL and wifiMgr.lastPushTick == nowT then return false end
  local pkt = { BP_ADDR, RADIO_ADDR, 0x53, 0x12, seq, cmd, a0 or 0, a1 or 0 }
  if extraStr and #extraStr > 0 then
    for i = 1, math.min(#extraStr, 48) do pkt[#pkt + 1] = string.byte(extraStr, i) end
  end
  local ok = crossfireTelemetryPush(CRSF_WRITE, pkt)
  if ok ~= false then wifiMgr.lastPushTick = nowT end
  return ok ~= false
end

local function openKeyboard(mode, initial)
  kbMode = mode
  kbText = initial or ""
  kbLayer = (mode == "callsign" or mode == "new_prac") and 2 or 1
  kbCursor = #kbText + 1
  kbEditing = false
  kbEditPrev = nil
  kbEditPrevCur = kbCursor
  wifiMgr.awaitingPass = false
  focusIdx = 1
end

local function sendBpCmd(cmd, a0, a1, label, extraStr, onAckFn, silentTone)
  local now = getTime()
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  local ok = pushCRSF(seq, cmd, a0 or 0, a1 or 0, extraStr)
  bpTxRetry = {
    seq = seq, cmd = cmd, a0 = a0 or 0, a1 = a1 or 0, extra = extraStr,
    left = 6, busyLeft = 30, nextTick = ok and (now + 22) or (now + 2), onAck = onAckFn,
  }
  if label and label ~= "" then setToast(label, 130) end
  if not silentTone and playTone then playTone(1220, 35, 0) end
  lastPollTick = now
end

local function openWifiManager(triggerScan)
  wifiMgr.open = true
  wifiMgr.offset = 0
  wifiMgr.autoClose = false
  wifiMgr.joinPhase = 0
  wifiMgr.joinSsid = ""
  wifiMgr.connectedUntilTick = 0
  listActive = nil
  kbMode = nil
  errModal = nil
  modal = nil
  focusIdx = 1
  if triggerScan ~= false then
    sendBpCmd(K.CMD_BP_WIFI_SCAN, 0, 0, "Scanning Wi-Fi...")
  else
    lastPollTick = 0
  end
end

local function sendCmd(cmd, a0, a1, label, bypassLock, extraStr)
  local now = getTime()
  if not isLinkOnline(now) then
    lastPollTick = 0
    if hasEverConnected and not isOfflineOverlayActive(now) then
      showErrorModal("NOT CONNECTED", "Waiting for SlapRF server link", 1)
    end
    return
  end
  if isQuadArmed() and not armOverride and not bypassLock then
    showErrorModal("CONTROLS LOCKED", "Radio is ARMED. Disarm to unlock", 1)
    return
  end
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  local ok = pushCRSF(seq, cmd, a0 or 0, a1 or 0, extraStr)
  txRetry = {
    seq = seq, cmd = cmd, a0 = a0 or 0, a1 = a1 or 0, extra = extraStr, label = label,
    left = 5, busyLeft = 30, nextTick = ok and (now + 32) or (now + 2),
  }
  lastPollTick = now
  if label and label ~= "" then setToast(label, 120) end
  if playTone then playTone(1180, 40, 0) end
end

local function readAscii(data, idx, len)
  local t = {}
  for i = 0, len - 1 do
    local b = data[idx + i]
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
    st.ackSeq = ack
    if txRetry and txRetry.seq == ack then txRetry = nil end
    if not txRetry and nextSeq == ack then nextSeq = (ack % 250) + 1 end
  end
end

-- ---------------------------------------------------------------- page parsers
local function parseLivePage(d)
  if #d < 56 then return end
  local fl = d[5] or 0
  st.running = bit32.btest(fl, 0x01)
  st.paused = bit32.btest(fl, 0x02)
  local rawOff = d[6] or 0
  local isRoster = bit32.btest(rawOff, 0x80)
  local respOff = isRoster and bit32.band(rawOff, 0x7F) or bit32.band(rawOff, 0x1F)
  st.clockSec = (d[7] or 0) + (d[8] or 0) * 256
  handleAck(d[9] or 0)
  st.rbMask = d[10] or 0
  local rawLaps = d[12] or 0
  if rawLaps < 255 or not st.totalLapsExact then
    st.totalLaps = rawLaps
    if rawLaps < 255 then st.totalLapsExact = false end
  end
  if isRoster then
    local prevRTot = st.rosterTotal
    st.rosterTotal = d[11] or 0
    if st.rosterTotal ~= prevRTot then
      st.rosterCache = {}
      if st.rosterScroll > math.max(0, st.rosterTotal - 4) then st.rosterScroll = math.max(0, st.rosterTotal - 4) end
    end
    for i = 1, 4 do
      local base = 13 + (i - 1) * 11
      local nm = readAscii(d, base, 6)
      local bc = d[base + 6] or 0
      local checkedIn = bit32.btest(bc, 0x80)
      local ch = checkedIn and decodeCh(bc) or "--"
      local slot = d[base + 7] or 0
      local laps = d[base + 8] or 0
      local lcs = (d[base + 9] or 0) + (d[base + 10] or 0) * 256
      if slot > 0 and nm ~= "---" then
        st.rosterCache[respOff + i - 1] = { slot = slot, name = nm, checkedIn = checkedIn, ch = ch, laps = laps, lastCs = lcs }
      end
    end
    hasEverConnected = true
    lastServerTick = getTime()
    if tab == 3 and st.rosterTotal > 0 then
      local sc = st.rosterScroll or 0
      local lastVis = math.min(st.rosterTotal - 1, sc + 3)
      local needMore = false
      for i = sc, lastVis do
        if not st.rosterCache[i] then needMore = true; break end
      end
      if not needMore then
        local nextStart = (math.floor(lastVis / 4) + 1) * 4
        if nextStart < st.rosterTotal and not st.rosterCache[nextStart] then needMore = true end
      end
      if needMore then lastPollTick = 0 end
    end
    return
  end
  local prevTot = st.pilotTotal
  st.pilotTotal = d[11] or 0
  if st.pilotTotal ~= prevTot then
    st.pilotCache = {}
    if st.pilotScroll > math.max(0, st.pilotTotal - 4) then st.pilotScroll = math.max(0, st.pilotTotal - 4) end
  end
  for i = 1, 4 do
    local base = 13 + (i - 1) * 11
    local nm = readAscii(d, base, 6)
    local bc = d[base + 6] or 0
    local act = bit32.btest(bc, 0x80)
    local arm = bit32.btest(fl, bit32.lshift(1, 3 + i))
    local ch = decodeCh(bc)
    local slot = d[base + 7] or 0
    local laps = d[base + 8] or 0
    local lcs = (d[base + 9] or 0) + (d[base + 10] or 0) * 256
    if respOff == 0 then
      local p = st.pilots[i]
      p.name = nm; p.active = act; p.armed = arm; p.ch = ch; p.slot = slot; p.laps = laps; p.lastCs = lcs
    end
    if slot > 0 and nm ~= "---" then
      st.pilotCache[respOff + i - 1] = { slot = slot, name = nm, ch = ch, active = act, armed = arm, laps = laps, lastCs = lcs }
    end
  end
  hasEverConnected = true
  lastServerTick = getTime()
end

local function parseLapsPage(d)
  if #d < 56 then return end
  hasEverConnected = true
  if (d[5] or 0) == 0xFD then
    handleAck(d[6] or 0)
    st.totalLaps = (d[9] or 0) + (d[10] or 0) * 256
    st.totalLapsExact = true
    lastServerTick = getTime()
    return
  end
  st.minLapSec = bit32.band(d[5] or 10, 0x7F)
  st.rfSensPct = d[6] or 50
  local rawCnt = d[7] or 0
  handleAck(d[8] or 0)
  if rawCnt == 0x20 then
    st.maxLapSec = (d[9] or 0) + (d[10] or 0) * 256
    st.minCrossCs = (d[11] or 0) + (d[12] or 0) * 256
    local rawBeep = d[13] or 0
    st.beepMode = bit32.band(rawBeep, 0x03)
    if bit32.btest(rawBeep, 0x40) then
      st.beepSimple = bit32.btest(rawBeep, 0x10)
      st.hasRfSens = bit32.btest(rawBeep, 0x20)
    else
      st.beepSimple = false
      st.hasRfSens = true
    end
    st.trackRuleScopeResp = d[14] or 0
    st.trackOvMask = d[15] or 0
    local tCnt = math.min(6, d[16] or 0)
    local tList = {}
    for ti = 1, tCnt do
      local tb = 17 + (ti - 1) * 6
      local tid = d[tb] or 0
      if tid > 0 then
        local tfl = d[tb + 1] or 0
        local lbl = string.gsub(readAscii(d, tb + 3, 3), "%s+$", "")
        if lbl == "" then lbl = "T" .. tostring(tid) end
        tList[#tList + 1] = {
          tid = tid,
          online = bit32.btest(tfl, 0x01),
          onTrack = bit32.btest(tfl, 0x02),
          isSF = bit32.btest(tfl, 0x04),
          pos1 = bit32.rshift(tfl, 4),
          batt = d[tb + 2] or 255,
          label = lbl,
        }
      end
    end
    st.trackTimers = tList
    if (st.trackRuleScope or 0) > 0 then
      local foundSc = false
      for _, tm in ipairs(tList) do
        if tm.tid == st.trackRuleScope and tm.onTrack then foundSc = true; break end
      end
      if not foundSc then st.trackRuleScope = 0 end
    end
    lastServerTick = getTime()
    return
  end
  st.hasMoreLaps = bit32.btest(d[5] or 0, 0x80)
  st.lapCount = bit32.band(rawCnt, 0x07)
  if st.lapCount == 0 and st.lapScroll > 0 then
    st.lapScroll = 0
    lastPollTick = 0
  end
  handleAck(d[8] or 0)
  for i = 1, 4 do
    local base = 9 + (i - 1) * 12
    local r = st.recentLaps[i]
    r.idLo = d[base] or 0
    r.idHi = d[base + 1] or 0
    r.name = readAscii(d, base + 2, 6)
    r.ch = decodeCh(d[base + 8] or 0)
    local lb = d[base + 9] or 0
    r.scratched = bit32.btest(lb, 0x80)
    r.num = bit32.band(lb, 0x7F)
    r.cs = (d[base + 10] or 0) + (d[base + 11] or 0) * 256
  end
  lastServerTick = getTime()
end

local function parseDirSessionsPage(d)
  if #d < 56 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  local fl = d[5] or 0
  local paired     = bit32.btest(fl, 0x04)
  wiz.hasElrs      = bit32.btest(fl, 0x08)
  wiz.sessionReady = bit32.btest(fl, 0x10)
  wiz.mySlot       = paired and (d[6] or 0) or 0
  local respOff    = d[8] or 0
  wiz.offset       = respOff
  handleAck(d[9] or 0)
  local prevTotal  = wiz.total
  wiz.total        = d[10] or 0
  if wiz.total ~= prevTotal then
    wiz.rowCache = {}
    if wiz.scroll > math.max(0, wiz.total - 3) then wiz.scroll = math.max(0, wiz.total - 3) end
  end
  local nm         = readAscii(d, 11, 7)
  wiz.myName       = (paired and nm ~= "---") and nm or ""
  for r = 1, 2 do
    local base = 19 + (r - 1) * 19
    local row = wiz.rows[r]
    row.idx1 = d[base] or 0
    local rf = d[base + 1] or 0
    row.selected = bit32.btest(rf, 0x01)
    row.active   = bit32.btest(rf, 0x02)
    row.paused   = bit32.btest(rf, 0x04)
    row.done      = bit32.btest(rf, 0x08)
    row.dirLocked = bit32.btest(rf, 0x20)
    row.dirIsMe   = bit32.btest(rf, 0x40)
    row.metric    = (d[base + 2] or 0) + (d[base + 3] or 0) * 256
    row.pilots    = d[base + 4] or 0
    local sn      = readAscii(d, base + 5, 14)
    row.name      = (row.idx1 > 0 and sn ~= "---") and sn or ""
    if row.idx1 > 0 and row.name ~= "" then
      wiz.rowCache[respOff + r - 1] = {
        idx1 = row.idx1, selected = row.selected, active = row.active, paused = row.paused,
        done = row.done, dirLocked = row.dirLocked, dirIsMe = row.dirIsMe, metric = row.metric, name = row.name,
      }
    end
  end
  if not onboardingChecked then
    onboardingChecked = true
    wizMode = true
    wizStep = 1
    focusIdx = 1
    lastPollTick = 0
  end
end

local function parseProfilePage(d)
  if #d < 37 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  local fl = d[5] or 0
  handleAck(d[7] or 0)
  local nm = readAscii(d, 10, 16)
  if nm ~= "" then wiz.myName = nm end
  local b = bit32.btest(fl, 0x01) and 26 or (bit32.btest(fl, 0x02) and 32 or 0)
  wiz.hasElrs = b > 0
  wiz.elrsUid = b > 0 and string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[b] or 0, d[b+1] or 0, d[b+2] or 0, d[b+3] or 0, d[b+4] or 0, d[b+5] or 0) or ""
end

local function parseClaimPage(d)
  if #d < 55 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  local isWide = bit32.btest(d[8] or 0, 0x40)
  local stride = isWide and 22 or 9
  local nameLen = isWide and 20 or 7
  local maxCnt = isWide and 2 or 5
  wiz.claimCount = math.min(maxCnt, d[5] or 0)
  local respOff  = d[6] or 0
  claimOffset    = respOff
  local prevTot  = wiz.claimTotal
  wiz.claimTotal = d[7] or 0
  if wiz.claimTotal ~= prevTot then
    wiz.claimCache = {}
    if wiz.claimScroll > math.max(0, wiz.claimTotal - 3) then wiz.claimScroll = math.max(0, wiz.claimTotal - 3) end
  end
  handleAck(d[9] or 0)
  for i = 1, wiz.claimCount do
    local base = 11 + (i - 1) * stride
    local slot = d[base] or 0
    if slot > 0 then
      wiz.claimCache[respOff + i - 1] = { slot = slot, name = readAscii(d, base + 2, nameLen) }
    end
  end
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
  if ack ~= 0 then bpAckSeq = ack end
  if ack ~= 0 and bpTxRetry and bpTxRetry.seq == ack then
    local cb = bpTxRetry.onAck
    bpTxRetry = nil
    if cb then cb() end
  end
end

local function checkJoinProgress(now, needPhase1)
  if not (wifiMgr.open and wifiMgr.joinPhase > 0) then return end
  if bpWifiState == 3 and (now - wifiMgr.joinStartTick) >= 150 then
    local failSsid = (wifiMgr.joinSsid ~= "" and wifiMgr.joinSsid) or (wifiMgr.selSsid ~= "" and wifiMgr.selSsid) or "Wi-Fi"
    wifiMgr.joinPhase = 0
    wifiMgr.autoClose = false
    wifiMgr.connectedUntilTick = 0
    showErrorModal("CONNECTION FAILED", "Could not join " .. clipStr(failSsid, 14) .. " - check password", 2)
  elseif bpWifiState == 1 and wifiMgr.joinPhase == 1 and (now - wifiMgr.joinStartTick) >= 120 then
    wifiMgr.joinPhase = 2
    wifiMgr.connectedUntilTick = now + 600
    if playTone then playTone(1360, 60, 0) end
  end
end

local function parseBpLinkPage(d, now)
  bpWifiState = d[5] or 0
  bpIp = string.format("%d.%d.%d.%d", d[7] or 0, d[8] or 0, d[9] or 0, d[10] or 0)
  if #d >= 16 then
    bpFlags = d[11] or 0
    if bit32.btest(bpFlags, 0x40) then wifiMgr.atomicJoin = true end
    if bpWifiState == 1 and bit32.btest(bpFlags, 0x01) then wifiMgr.serverKnown = true end
    handleBpAck(d[12] or 0)
    local s = readAscii(d, 15, math.min(18, #d - 14))
    bpSsid = (s ~= "---") and s or ""
  end
  if #d >= 38 then
    local sip = string.format("%d.%d.%d.%d", d[33] or 0, d[34] or 0, d[35] or 0, d[36] or 0)
    bpServerIp = (sip ~= "0.0.0.0") and sip or ""
  end
  checkJoinProgress(now)
  lastBpTick = now
end

local function parseWifiScanPage(d, now)
  if #d < 54 then return end
  lastBpTick = now
  bpWifiState = d[5] or 0
  local fl = d[6] or 0
  wifiMgr.serverKnown = bit32.btest(fl, 0x01)
  wifiMgr.scanning    = bit32.btest(fl, 0x02)
  local sv = bit32.btest(fl, 0x04)
  if bit32.btest(fl, 0x40) then wifiMgr.atomicJoin = true end
  handleBpAck(d[7] or 0)
  local respOff = d[8] or 0
  local tot = d[9] or 0
  if tot ~= wifiMgr.total or sv ~= wifiMgr.savedView or not wifiMgr.cache then
    wifiMgr.cache = {}
    wifiMgr.total = tot
    if wifiMgr.offset > math.max(0, tot - 4) then wifiMgr.offset = math.max(0, tot - 4) end
  end
  wifiMgr.savedView = sv
  for s = 1, 2 do
    local base = 11 + (s - 1) * 22
    local nf = d[base] or 0
    local r = wifiMgr.rows[s]
    r.present    = bit32.btest(nf, 0x01)
    r.secured    = bit32.btest(nf, 0x02)
    r.saved      = bit32.btest(nf, 0x04)
    r.connected  = bit32.btest(nf, 0x08)
    r.connecting = bit32.btest(nf, 0x10)
    local nm = readAscii(d, base + 2, 20)
    r.ssid = (r.present and nm ~= "---") and nm or ""
    if r.present and r.ssid ~= "" then
      wifiMgr.cache[respOff + s - 1] = {
        present = true, secured = r.secured, saved = r.saved, connected = r.connected, connecting = r.connecting, ssid = r.ssid,
      }
    end
    if r.connected and r.ssid ~= "" then bpSsid = r.ssid end
  end
  checkJoinProgress(now)
end

-- ---------------------------------------------------------------- actions
local function startJoin(ssid)
  wifiMgr.autoClose = true
  wifiMgr.joinPhase = 1
  wifiMgr.joinStartTick = getTime()
  wifiMgr.joinSsid = ssid
  wifiMgr.connectedUntilTick = 0
end

local function joinWithPassword(ssid, pass, useSaved)
  kbMode = nil
  wifiMgr.awaitingPass = false
  startJoin(ssid)
  focusIdx = 1
  if wifiMgr.atomicJoin and #ssid > 0 and #ssid <= 32 and (#ssid + #pass) <= 48 then
    sendBpCmd(0x0B, #ssid, useSaved, nil, ssid .. pass)
  elseif #ssid > 0 then
    sendBpCmd(K.CMD_BP_WIFI_SET_SSID, 0, 0, nil, ssid, function()
      sendBpCmd(K.CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass, nil, true)
    end)
  else
    sendBpCmd(K.CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass)
  end
end

local function submitKeyboardInput()
  local trimmed = string.gsub(string.gsub(kbText, "^%s+", ""), "%s+$", "")
  if kbMode == "wifi_pass" then
    joinWithPassword(wifiMgr.selSsid or "", kbText, (wifiMgr.selSaved and kbText == "") and 1 or 0)
  elseif kbMode == "wifi_ssid" then
    if trimmed == "" then
      showErrorModal("EMPTY SSID", "Type the 2.4 GHz Wi-Fi name", 1)
      return
    end
    wifiMgr.selSsid = trimmed
    wifiMgr.selSaved = false
    openKeyboard("wifi_manual_pass", "")
  elseif kbMode == "wifi_manual_pass" then
    joinWithPassword(wifiMgr.selSsid or "", kbText, 0)
  elseif kbMode == "server_ip" then
    kbMode = nil
    focusIdx = 1
    if trimmed == "" or string.lower(trimmed) == "auto" then
      sendBpCmd(K.CMD_BP_SET_SERVER_IP, 1, 0, "Auto LAN discovery", "")
    else
      sendBpCmd(K.CMD_BP_SET_SERVER_IP, 0, 0, "Target " .. clipStr(trimmed, 15), trimmed)
    end
  elseif kbMode == "server_auth" then
    kbMode = nil
    focusIdx = 1
    if trimmed == "" then
      sendBpCmd(K.CMD_BP_SET_AUTH, 1, 0, "Cleared server login", "")
    else
      sendBpCmd(K.CMD_BP_SET_AUTH, 0, 0, "Logging in...", trimmed)
    end
  elseif kbMode == "roster_filter" then
    st.rosterFilter = trimmed
    st.rosterCache = {}
    st.rosterScroll = 0
    kbMode = nil
    focusIdx = 1
    sendCmd(K.CMD_PRAC_ROSTER_FILTER, st.rosterActiveOnly and 1 or 0, 0, trimmed ~= "" and ("Flt:" .. clipStr(trimmed, 8)) or "Cleared Filter", true, trimmed)
    lastPollTick = 0
  elseif kbMode == "filter" then
    wiz.claimFilter = trimmed
    wiz.claimCache = {}
    wiz.claimScroll = 0
    claimOffset = 0
    kbMode = nil
    focusIdx = 1
    sendCmd(K.CMD_PILOT_FILTER, 0, 0, trimmed ~= "" and ("Filter: " .. clipStr(trimmed, 12)) or "Cleared Filter", true, trimmed)
    lastPollTick = 0
  elseif kbMode == "new_prac" then
    local sName = trimmed ~= "" and trimmed or "Open Practice"
    kbMode = nil
    wiz.rowCache = {}
    wiz.claimCache = {}
    resetSessionView()
    wizStep = 2
    wiz.pickingPilot = false
    focusIdx = 1
    sendCmd(K.CMD_DIR_CREATE_PRAC, 0, 0, "Started " .. clipStr(sName, 12), true, sName)
    lastPollTick = 0
  elseif kbMode == "callsign" then
    if trimmed == "" then
      showErrorModal("EMPTY CALLSIGN", "Type at least 1 character", 1)
      return
    end
    local fromSignIn = wiz.pickingPilot
    kbMode = nil
    wiz.myName = clipStr(trimmed, 7)
    wiz.mySlot = 99
    wiz.flyingDir = true
    wiz.pickingPilot = false
    wiz.rowCache = {}
    wizStep = fromSignIn and 1 or 2
    listActive = nil
    focusIdx = 1
    sendCmd(K.CMD_PILOT_CREATE, 0, 0x13, "Paired: " .. clipStr(trimmed, 10), true, trimmed)
    lastPollTick = 0
  end
end

local function selectWifiRow(absIdx, editPass)
  local r = (wifiMgr.cache and wifiMgr.cache[absIdx]) or wifiMgr.rows[absIdx - (wifiMgr.offset or 0) + 1]
  if not r or not r.present or r.ssid == "" then return end
  wifiMgr.selIdx = absIdx
  wifiMgr.selSsid = r.ssid
  wifiMgr.selSaved = r.saved
  if not editPass and r.connected then
    local wasStartup = wifiMgr.startup
    wifiMgr.open = false
    wifiMgr.startup = false
    wifiMgr.autoClose = false
    wifiMgr.joinPhase = 0
    listActive = nil
    if wasStartup then
      onboardingChecked = true
      openWizard(1, false)
    else
      focusIdx = 1
      lastPollTick = 0
    end
    return
  end
  if not editPass and not r.secured then
    startJoin(r.ssid)
    sendBpCmd(K.CMD_BP_WIFI_JOIN_IDX, absIdx, 2, nil, r.ssid)
  elseif not editPass and r.saved then
    startJoin(r.ssid)
    sendBpCmd(K.CMD_BP_WIFI_JOIN_IDX, absIdx, 3, nil, r.ssid)
  else
    openKeyboard("wifi_pass", "")
    if r.saved then
      wifiMgr.awaitingPass = true
      wifiMgr.awaitingUntil = getTime() + 150
      sendBpCmd(0x09, absIdx, wifiMgr.savedView and 1 or 0, nil, r.ssid, nil, true)
    end
  end
end

local function selectDirectorPracticeRow(r)
  if not r or r.idx1 <= 0 then return end
  if r.dirLocked then
    showErrorModal("DIRECTOR LOCKED", "Managed by a different pilot.", 2)
    return
  end
  resetSessionView()
  closeWizard()
  local flags = 1 + (wiz.flyingDir and 0x80 or 0)
  sendCmd(K.CMD_DIR_SELECT_PRAC, r.idx1, flags, "Selected " .. clipStr(r.name, 12), true)
  lastPollTick = 0
end

local function selectFlyingDirectorPilot(c)
  if not c or c.slot <= 0 then return end
  local fromSignIn = wiz.pickingPilot
  wiz.mySlot = c.slot
  wiz.myName = c.name
  wiz.flyingDir = true
  wiz.pickingPilot = false
  listActive = nil
  wiz.rowCache = {}
  wizStep = fromSignIn and 1 or 2
  focusIdx = 1
  sendCmd(K.CMD_PILOT_CLAIM, c.slot, 0x11, "Paired: " .. clipStr(c.name, 10), true)
  lastPollTick = 0
end

local function finishDirectorOnlyMode()
  wiz.flyingDir = false
  wiz.pickingPilot = false
  listActive = nil
  wiz.rowCache = {}
  wizStep = 2
  focusIdx = 1
  setToast("Directing only", 120)
  lastPollTick = 0
end

local function triggerClearLaps()
  local now = getTime()
  if now < clearConfirmUntil then
    clearConfirmUntil = 0
    st.lapScroll = 0
    sendCmd(K.CMD_PRAC_CLEAR, 0, 0, "Cleared Practice Laps", false)
  else
    clearConfirmUntil = now + 220
    setToast("Press CLEAR again!", 220)
  end
end

local openChannelModal

local function openRosterModal(p)
  if not p or not p.slot or p.slot <= 0 then return end
  st.selPilotSlot = p.slot
  st.selPilotName = p.name
  local items
  if p.checkedIn then
    local hasCh = (p.ch ~= nil and p.ch ~= "" and p.ch ~= "--")
    items = {
      {
        lbl = hasCh and ("Change Ch (" .. p.ch .. ")") or "Set Channel",
        fn = function() openChannelModal(p) end,
      },
      {
        lbl = "Check Out",
        fn = function()
          sendCmd(K.CMD_PRAC_SET_CHECKIN, p.slot, 0, "Out " .. clipStr(p.name, 8), false)
          st.rosterCache = {}
          st.pilotCache = {}
          lastPollTick = 0
        end,
      },
    }
  else
    items = {
      {
        lbl = "Check In",
        fn = function()
          sendCmd(K.CMD_PRAC_SET_CHECKIN, p.slot, 1, "In " .. clipStr(p.name, 8), false)
          st.rosterCache = {}
          st.pilotCache = {}
          lastPollTick = 0
        end,
      },
    }
  end
  modal = { title = clipStr(p.name, 14), items = items, sel = 1, scroll = 0 }
end

local function openPilotHubModal(p)
  if not p or not p.slot or p.slot <= 0 then return end
  st.selPilotSlot = p.slot
  st.selPilotName = p.name
  local hasCh = (p.ch ~= nil and p.ch ~= "" and p.ch ~= "--")
  modal = {
    title = clipStr(p.name, 14),
    items = {
      {
        lbl = "View Laps",
        fn = function()
          lapFilterSlot = p.slot
          lapFilterName = p.name
          st.lapScroll = 0
          listActive = nil
          tab = 4
          focusIdx = 1
          sendCmd(K.CMD_PRAC_LAP_FILTER, p.slot, 0, nil, true)
          lastPollTick = 0
        end,
      },
      {
        lbl = hasCh and ("Change Ch (" .. p.ch .. ")") or "Set Channel",
        fn = function() openChannelModal(p) end,
      },
    },
    sel = 1,
    scroll = 0,
  }
end

openChannelModal = function(p)
  if not p or not p.slot or p.slot <= 0 then return end
  st.selPilotSlot = p.slot
  st.selPilotName = p.name
  local items = {}
  local curSel = 1
  for ch = 1, 8 do
    local isMine = (p.ch == ("R" .. ch))
    local busy = bit32.btest(st.rbMask, bit32.lshift(1, ch - 1))
    if isMine then
      curSel = ch
      items[ch] = { lbl = "R" .. ch .. "  (release)", code = 0x10 }
    else
      items[ch] = { lbl = "R" .. ch .. (busy and "  (in use)" or ""), code = 0x10 + ch }
    end
  end
  modal = { title = clipStr(p.name, 8) .. " CHANNEL", items = items, sel = curSel, scroll = math.max(0, curSel - 4), slot = p.slot, name = p.name }
end

local function releaseSelectedCh()
  if st.selPilotSlot > 0 then
    sendCmd(K.CMD_PRAC_ASSIGN_CH, st.selPilotSlot, 0x10, "Released " .. clipStr(st.selPilotName, 7) .. " Ch", false)
  else
    setToast("Select a pilot first", 120)
  end
end

-- ---------------------------------------------------------------- telemetry loop
local function pollTelemetry()
  if not crossfireTelemetryPop then return end
  local now = getTime()
  for _ = 1, 8 do
    local cmd, d = crossfireTelemetryPop()
    if cmd == nil then break end
    if cmd == CRSF_WRITE and d and d[1] == RADIO_ADDR and d[2] == BP_ADDR and d[3] == 0x53 then
      local pg = d[4]
      if pg == K.PAGE_PRAC_LIVE then parseLivePage(d)
      elseif pg == K.PAGE_PRAC_LAPS then parseLapsPage(d)
      elseif pg == 0x16 and #d >= 8 then
        hasEverConnected = true; lastServerTick = now; handleAck(d[6] or 0)
      elseif pg == K.PAGE_DIR_SESSIONS then parseDirSessionsPage(d)
      elseif pg == K.PAGE_CLAIM_UID then parseClaimPage(d)
      elseif pg == 0x15 and (d[6] or 0) == 0xFE then parseProfilePage(d)
      elseif pg == K.PAGE_ERROR then parseErrorPage(d)
      elseif pg == 0x20 and #d >= 20 then
        hasEverConnected = true; lastServerTick = getTime()
        local ns, kd = d[5] or 0, d[6] or 0
        handleAck(d[8] or 0)
        if ns ~= 0 then pushCRSF(0, 0x52, ns, 0) end
        if ns == 0 or ns ~= lastNoticeSeq then
          lastNoticeSeq = ns
          local t = readAscii(d, 9, 12); local m = readAscii(d, 21, 36)
          local ttl = (t ~= "" and t ~= "---") and t or "Notification"
          if kd == 1 then
            if playHaptic then playHaptic(160, 40, 0) end
            if playTone then playTone(1480, 120, 40); playTone(1760, 140, 0) end
            setToast((m ~= "" and m ~= "---") and m or "Buzzed by Director", 220)
          elseif kd == 2 then showErrorModal(ttl, (m ~= "" and m ~= "---") and m or "Message from Race Director", 1)
          elseif kd == 3 then
            tab = 0; setToast("Signed out", 180)
            if unifiedMode then switchViewReq = "BACK_TO_PROFILE" else openWizard(1, false) end
          end
        end
      elseif pg == K.PAGE_LIVE_SIGNALS then
        if st.sigMod and st.sig then
          st.sigMod.parseFrame(st.sig, d, handleAck)
          hasEverConnected = true
          lastServerTick = now
        end
      elseif pg == K.PAGE_BP_WIFI then parseWifiScanPage(d, now)
      elseif pg == 0x0E and #d >= 6 then
        handleBpAck(d[5] or 0)
        if kbMode == "wifi_pass" and wifiMgr.awaitingPass then
          local chars = {}
          for i = 1, math.min(48, d[6] or 0) do
            local b = d[6 + i] or 0
            if b >= 32 and b <= 126 then chars[#chars + 1] = string.char(b) end
          end
          kbText = table.concat(chars)
          wifiMgr.awaitingPass = false
        end
      elseif pg == K.PAGE_BP_LINK and #d >= 10 then parseBpLinkPage(d, now)
      end
    end
  end

  local offlineNow = isOfflineOverlayActive(now)
  if offlineNow ~= wasOfflineOverlay then
    wasOfflineOverlay = offlineNow
    if offlineNow then
      modal = nil
      txRetry = nil
      focusIdx = 1
      if playTone then playTone(300, 160, 0) end
    else
      focusIdx = 1
      setToast("Reconnected", 130)
      if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate caches and server-side filters after reconnect/server restart.
      st.rosterCache = {}
      st.pilotCache = {}
      wiz.rowCache = {}
      wiz.claimCache = {}
      if tab == 2 and (st.rosterActiveOnly or (st.rosterFilter or "") ~= "") then
        sendCmd(K.CMD_PRAC_ROSTER_FILTER, st.rosterActiveOnly and 1 or 0, 0, "", true, st.rosterFilter or "")
      end
      lastPollTick = 0
    end
  end

  local armedNow = isQuadArmed()
  if armedNow ~= lastArmedState then
    lastArmedState = armedNow
    if isLinkOnline(now) and wiz.mySlot > 0 then
      local seq = nextSeq
      nextSeq = (nextSeq % 250) + 1
      pushCRSF(seq, K.CMD_PILOT_ARM_STATE, armedNow and 1 or 0, 0)
      lastPollTick = 0
    end
  end

  if bpTxRetry then
    if now >= bpTxRetry.nextTick then
      if bpTxRetry.left > 0 then
        if pushCRSF(bpTxRetry.seq, bpTxRetry.cmd, bpTxRetry.a0, bpTxRetry.a1, bpTxRetry.extra) then
          bpTxRetry.left = bpTxRetry.left - 1
          bpTxRetry.nextTick = now + 22
        elseif bpTxRetry.busyLeft > 0 then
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
      if wifiMgr.awaitingPass and now >= wifiMgr.awaitingUntil then wifiMgr.awaitingPass = false end
      return
    end
    if wifiMgr.joinPhase == 2 and wifiMgr.autoClose and now >= wifiMgr.connectedUntilTick and wifiMgr.serverKnown then
      wifiMgr.open = false
      wifiMgr.autoClose = false
      wifiMgr.joinPhase = 0
      focusIdx = 1
      setToast("Connected " .. clipStr(bpSsid ~= "" and bpSsid or "Wi-Fi", 12), 150)
      lastPollTick = 0
    else
      local wpPeriod = (wifiMgr.joinPhase > 0) and 20 or 35
      if (now - lastPollTick) >= wpPeriod then
        lastPollTick = now
        wifiMgr.pollAlt = 1 - wifiMgr.pollAlt
        if wifiMgr.joinPhase > 0 and wifiMgr.pollAlt == 1 then
          pushCRSF(0, K.CMD_POLL, K.PAGE_BP_LINK, 0)
        else
          local wOff = windowPollOffset(wifiMgr.cache or {}, wifiMgr.offset or 0, 4, wifiMgr.total or 0, 2)
          pushCRSF(0, K.CMD_POLL, K.PAGE_BP_WIFI, bit32.band(wOff, 0x1F))
        end
      end
      return
    end
  end

  if txRetry then
    if now >= txRetry.nextTick then
      if txRetry.left > 0 and isLinkOnline(now) then
        if pushCRSF(txRetry.seq, txRetry.cmd, txRetry.a0, txRetry.a1, txRetry.extra) then
          txRetry.left = txRetry.left - 1
          txRetry.nextTick = now + 32
        elseif txRetry.busyLeft > 0 then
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
  local isSigTab = (not wizMode) and (not wifiMgr.open) and (tab == 7)
  local pollPeriod = isSigTab and 15 or (fastScan and 55 or 40)
  if (now - lastPollTick) >= pollPeriod then
    lastPollTick = now
    local pid, poff = activePollTarget()
    local sendOff = composePollOffset(poff, now, fastScan)
    if isSigTab then
      st.sigHb = 1 - (st.sigHb or 0)
      sendOff = bit32.band(poff, 0x1F) + (st.sigHb == 1 and HB_OFFSET_BIT or 0) + (isQuadArmed() and ARMED_OFFSET_BIT or 0)
    end
    pushCRSF(0, K.CMD_POLL, pid, sendOff)
  end
end

local function fmtCs(cs)
  if not cs or cs <= 0 then return "--" end
  return string.format("%.2fs", cs / 100.0)
end

local function fmtClock(sec)
  if sec < 0 then sec = 0 end
  return string.format("%02d:%02d", math.floor(sec / 60), sec % 60)
end

-- ================= 128x64 MONOCHROME UI =================
local function addItem(fn, b)
  b = b or {}
  b.action = fn
  local idx = #buttons + 1
  buttons[idx] = b
  return focusIdx == idx
end

local function fl(foc) return foc and INVERS or 0 end

local function drawChevron(x, cy)
  lcd.drawLine(x, cy - 2, x + 2, cy, SOLID, 0)
  lcd.drawLine(x + 2, cy, x, cy + 2, SOLID, 0)
end

local function drawModalPtr(x, cy)
  lcd.drawLine(x, cy - 1, x, cy + 1, SOLID, 0)
  lcd.drawPoint(x + 1, cy)
end

local function drawSel(y, h, foc, w)
  if foc then drawChevron(2, y + math.floor(h / 2)) end
end

local function drawInvRow(y, h, foc, w)
  if foc then lcd.drawFilledRectangle(0, y, w, h, SOLID) end
end

local function drawDottedEditBoxMono(bx, by, bw, bh)
  lcd.drawFilledRectangle(bx, by, bw, bh, SOLID)
  if lcd.drawPoint then
    local ers = ERASE or 0
    for px = bx, bx + bw - 1, 2 do
      lcd.drawPoint(px, by, ers)
      lcd.drawPoint(px, by + bh - 1, ers)
    end
    for py = by, by + bh - 1, 2 do
      lcd.drawPoint(bx, py, ers)
      lcd.drawPoint(bx + bw - 1, py, ers)
    end
  end
end

local function drawScrollbar(y, h, sc, vis, total)
  if total <= vis then return end
  local x = LCD_W - 2
  lcd.drawLine(x, y, x, y + h - 1, DOTTED, 0)
  local th = math.max(3, math.floor(h * vis / total))
  local maxSc = math.max(1, total - vis)
  local ty = y + math.floor((h - th) * math.min(sc, maxSc) / maxSc)
  lcd.drawFilledRectangle(x - 1, ty, 2, th, SOLID)
end

local function drawSoftkey(x, w, lbl, fn, font)
  local foc = addItem(fn)
  if foc then lcd.drawFilledRectangle(x, 53, w, 11, SOLID) else lcd.drawRectangle(x, 53, w, 11, SOLID) end
  lcd.drawText(x + math.floor(w / 2), 55, lbl, (font or SMLSIZE) + CENTER + fl(foc))
end

-- header bar: title + right badge, or full-width toast replacing both so text never collides
local function drawHeader(now, title, rightTxt)
  lcd.drawFilledRectangle(0, 0, LCD_W, 10, SOLID)
  if now < toastUntil and toastMsg ~= "" then
    lcd.drawText(2, 1, clipStr(toastMsg, 22), SMLSIZE + INVERS)
    return
  end
  if title then
    lcd.drawText(2, 1, title, SMLSIZE + INVERS)
  end
  if rightTxt and rightTxt ~= "" then
    lcd.drawText(LCD_W - 2, 1, rightTxt, SMLSIZE + INVERS + RIGHT)
  end
end

local function drawHeaderItem(lbl, fn)
  local foc = addItem(fn)
  local w = #lbl * 5 + 4
  local x = LCD_W - w
  if foc then
    lcd.drawFilledRectangle(x, 1, w - 1, 8, ERASE)
    lcd.drawText(x + 2, 1, lbl, SMLSIZE)
  else
    lcd.drawText(LCD_W - 2, 1, lbl, SMLSIZE + INVERS + RIGHT)
  end
end

local function drawMonoModal()
  if not modal then return end
  local mx, my, mw, mh = 9, 8, LCD_W - 20, 48
  lcd.drawFilledRectangle(mx, my, mw, mh, ERASE)
  lcd.drawRectangle(mx, my, mw, mh, SOLID)
  lcd.drawFilledRectangle(mx + 1, my + 1, mw - 2, 9, SOLID)
  lcd.drawText(mx + 3, my + 2, modal.title, SMLSIZE + INVERS)
  local vis = 4
  if modal.sel <= modal.scroll then modal.scroll = modal.sel - 1 end
  if modal.sel > modal.scroll + vis then modal.scroll = modal.sel - vis end
  for r = 1, vis do
    local idx = modal.scroll + r
    local it = modal.items[idx]
    if it then
      local ry = my + 11 + (r - 1) * 9
      local act = (idx == modal.sel)
      if act then drawModalPtr(mx + 3, ry + 4) end
      lcd.drawText(mx + 7, ry + 1, it.lbl, SMLSIZE)
    end
  end
  if #modal.items > vis then
    local th = math.max(5, math.floor(34 * vis / #modal.items))
    local ty = my + 11 + math.floor((34 - th) * modal.scroll / math.max(1, #modal.items - vis))
    lcd.drawLine(mx + mw - 3, my + 11, mx + mw - 3, my + 44, DOTTED, 0)
    lcd.drawFilledRectangle(mx + mw - 4, ty, 2, th, SOLID)
  end
end

local function drawModalButton(x, y, w, lbl, fn)
  local foc = addItem(fn)
  if foc then lcd.drawFilledRectangle(x, y, w, 11, SOLID) else lcd.drawRectangle(x, y, w, 11, SOLID) end
  lcd.drawText(x + math.floor(w / 2), y + 2, lbl, SMLSIZE + CENTER + fl(foc))
end

local function drawMonoOverlayModal(now)
  local offline = isOfflineOverlayActive(now)
  if not offline and not errModal and not unpairConfirm and not deleteLapConfirm then return end
  buttons = {}
  local mx, my, mw, mh = 4, 6, LCD_W - 8, 52
  local maxCh = math.floor((mw - 8) / 6)
  lcd.drawFilledRectangle(mx, my, mw, mh, ERASE)
  lcd.drawRectangle(mx, my, mw, mh, SOLID)
  lcd.drawFilledRectangle(mx + 1, my + 1, mw - 2, 9, SOLID)
  if offline then
    local authReq = bit32.btest(bpFlags, 0x10)
    if focusIdx < 1 or focusIdx > 3 then focusIdx = 1 end
    lcd.drawText(mx + 3, my + 2, authReq and "LOGIN REQUIRED" or "CONNECTION LOST", SMLSIZE + INVERS)
    local d1 = "No server heartbeat"
    if authReq then d1 = "Server needs login"
    elseif bpWifiState == 2 then d1 = "Not on Wi-Fi yet"
    elseif bpWifiState == 3 then d1 = "Wi-Fi password failed"
    elseif bpWifiState == 0 or bpIp == "0.0.0.0" then d1 = "Wi-Fi connecting..."
    else d1 = "No reply from " .. bpIp end
    lcd.drawText(mx + 4, my + 14, clipStr(d1, maxCh), SMLSIZE)
    lcd.drawText(mx + 4, my + 24, clipStr("Wi-Fi, IP or retry", maxCh), SMLSIZE)
    local bw = math.floor((mw - 16) / 3)
    drawModalButton(mx + 4, my + 37, bw, "WI-FI", function() openWifiManager(true) end)
    drawModalButton(mx + 8 + bw, my + 37, bw, authReq and "LOGIN" or "IP", function()
      hasEverConnected = false
      openKeyboard(authReq and "server_auth" or "server_ip", authReq and "" or bpServerIp)
    end)
    drawModalButton(mx + 12 + bw * 2, my + 37, bw, "RETRY", function() lastPollTick = 0 end)
  elseif deleteLapConfirm then
    local dl = deleteLapConfirm
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    lcd.drawText(mx + 3, my + 2, "DELETE LAP?", SMLSIZE + INVERS)
    lcd.drawText(mx + 4, my + 14, clipStr("Delete L" .. tostring(dl.num or 0) .. " (" .. fmtCs(dl.cs) .. ")?", maxCh), SMLSIZE)
    lcd.drawText(mx + 4, my + 24, "Cannot be undone.", SMLSIZE)
    local bw = math.floor((mw - 12) / 2)
    drawModalButton(mx + 4, my + 37, bw, "CANCEL", function() deleteLapConfirm = nil; focusIdx = 1 end)
    drawModalButton(mx + 8 + bw, my + 37, bw, "DELETE", function()
      deleteLapConfirm = nil
      focusIdx = 1
      sendCmd(K.CMD_PILOT_DELETE_LAP, dl.idLo, dl.idHi, "Deleted L" .. tostring(dl.num or 0), false)
      lastPollTick = 0
    end)
  elseif unpairConfirm then
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    lcd.drawText(mx + 3, my + 2, "UNPAIR RADIO?", SMLSIZE + INVERS)
    lcd.drawText(mx + 4, my + 14, "Remove bind from", SMLSIZE)
    lcd.drawText(mx + 4, my + 24, "SlapRF profile?", SMLSIZE)
    local bw = math.floor((mw - 12) / 2)
    drawModalButton(mx + 4, my + 37, bw, "CANCEL", function() unpairConfirm = false; focusIdx = 1 end)
    drawModalButton(mx + 8 + bw, my + 37, bw, "UNPAIR", function()
      unpairConfirm = false
      wiz.mySlot = 0; wiz.myName = ""; wiz.myCh = "--"; wiz.rowCache = {}
      sendCmd(K.CMD_PILOT_UNBIND, 1, 0, "Unpaired Radio", true)
      tab = 0
      openWizard(1, true)
    end)
  else
    focusIdx = 1
    lcd.drawText(mx + 3, my + 2, clipStr(errModal.title, maxCh), SMLSIZE + INVERS)
    local l1, l2 = splitModalLines(errModal.msg, maxCh)
    lcd.drawText(mx + 4, my + 14, l1, SMLSIZE)
    if l2 and l2 ~= "" then lcd.drawText(mx + 4, my + 24, l2, SMLSIZE) end
    local bw = mw - 8
    drawModalButton(mx + 4, my + 37, bw, "DISMISS", function() errModal = nil end)
  end
end

local function kbMeta()
  if kbMode == "wifi_ssid" then return 32, "HIDDEN SSID", "NEXT" end
  if kbMode == "wifi_pass" or kbMode == "wifi_manual_pass" then return 48, "PW:" .. clipStr(wifiMgr.selSsid, 14), "JOIN" end
  if kbMode == "server_ip" then return 36, "SERVER IP/HOST", "SAVE" end
  if kbMode == "server_auth" then return 44, "SERVER LOGIN", "LOGIN" end
  if kbMode == "roster_filter" then return 16, "FILTER PILOTS", "FILTER" end
  if kbMode == "filter" then return 16, "SEARCH OR ADD PILOT", "SEARCH" end
  if kbMode == "new_prac" then return 24, "NEW PRACTICE SESSION", "CREATE" end
  return 14, "ADD PILOT CALLSIGN", "ADD"
end

local function kbSetCharAt(pos, ch)
  kbText = (pos > 1 and string.sub(kbText, 1, pos - 1) or "") .. ch .. (pos <= #kbText and string.sub(kbText, pos + 1) or "")
end

local function kbSyncCharToMode(layer)
  if not kbEditing or kbCursor < 1 or kbCursor > #kbText then return end
  local cs = KB_MODES[layer].cs
  local ch = string.sub(kbText, kbCursor, kbCursor)
  if string.find(cs, ch, 1, true) then return end
  local alt = (layer == 2) and string.upper(ch) or ((layer == 1) and string.lower(ch) or nil)
  kbSetCharAt(kbCursor, (alt and string.find(cs, alt, 1, true)) and alt or string.sub(cs, 1, 1))
end

local function kbBeginEdit()
  local maxLen = kbMeta()
  if kbCursor < 1 then kbCursor = 1 end
  if kbCursor > #kbText + 1 then kbCursor = #kbText + 1 end
  kbEditPrev = kbText
  kbEditPrevCur = kbCursor
  wifiMgr.awaitingPass = false
  local cs = KB_MODES[kbLayer].cs
  if kbCursor > #kbText then
    if #kbText >= maxLen then return end
    kbText = kbText .. string.sub(cs, 1, 1)
    kbCursor = #kbText
    kbEditing = true
  else
    kbEditing = true
    kbSyncCharToMode(kbLayer)
  end
end

local function handleMonoKbEvent(event)
  local maxLen = kbMeta()
  if kbCursor < 1 then kbCursor = 1 end
  if kbCursor > #kbText + 1 then kbCursor = #kbText + 1 end
  if event == EVT_VIRTUAL_EXIT then
    if kbEditing then
      if kbEditPrev ~= nil then kbText = kbEditPrev end
      kbCursor = math.max(1, math.min(#kbText + 1, kbEditPrevCur or (#kbText + 1)))
      kbEditing = false
      kbEditPrev = nil
      return true
    end
    kbMode = nil
    kbEditing = false
    focusIdx = 1
    return true
  end
  if (EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE) or (EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE) then
    return true
  end
  if kbEditing then
    if event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      if kbCursor >= 1 and kbCursor <= #kbText then
        local cs = KB_MODES[kbLayer].cs
        local ch = string.sub(kbText, kbCursor, kbCursor)
        local idx = string.find(cs, ch, 1, true) or 1
        idx = ((idx - 1 + (event == EVT_VIRTUAL_NEXT and 1 or -1)) % #cs) + 1
        kbSetCharAt(kbCursor, string.sub(cs, idx, idx))
      end
      return true
    elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 4 and lapFilterSlot ~= nil then
      b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
      end
    end
  elseif event == EVT_VIRTUAL_ENTER then
      kbEditing = false
      kbEditPrev = nil
      kbCursor = math.min(maxLen, math.min(#kbText + 1, kbCursor + 1))
      return true
    end
    return true
  end
  local n = #buttons
  if focusIdx == 1 then
    if event == EVT_VIRTUAL_NEXT then
      if kbCursor <= #kbText then kbCursor = kbCursor + 1 else focusIdx = math.min(n, 2) end
      return true
    elseif event == EVT_VIRTUAL_PREV then
      if kbCursor > 1 then kbCursor = kbCursor - 1 else focusIdx = n end
      return true
    elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 4 and lapFilterSlot ~= nil then
      b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
      end
    end
  elseif event == EVT_VIRTUAL_ENTER then
      kbBeginEdit()
      return true
    end
  else
    if event == EVT_VIRTUAL_PREV and focusIdx == 2 then
      focusIdx = 1
      kbCursor = #kbText + 1
      return true
    elseif event == EVT_VIRTUAL_NEXT and focusIdx == n then
      focusIdx = 1
      kbCursor = 1
      return true
    end
  end
  return false
end

local function drawMonoKeyboardScreen(now)
  local maxLen, hdr, okLbl = kbMeta()
  local modeLbl = KB_MODES[kbLayer].lbl
  drawHeader(now, hdr)
  lcd.drawText(LCD_W - 2, 1, modeLbl, SMLSIZE + INVERS + RIGHT)
  if kbCursor < 1 then kbCursor = 1 end
  if kbCursor > #kbText + 1 then kbCursor = #kbText + 1 end
  local fField = addItem(kbBeginEdit)
  local blinkOn = (math.floor((now or getTime() or 0) / 45) % 2) == 0
  lcd.drawRectangle(1, 12, LCD_W - 2, 18, SOLID)
  local maxVis = 19
  local viewStart = (kbCursor > maxVis) and (kbCursor - maxVis + 1) or 1
  local lastPos = math.min(#kbText + 1, viewStart + maxVis - 1)
  for pos = viewStart, lastPos do
    local cx = 5 + (pos - viewStart) * 6
    local ch = (pos <= #kbText) and string.sub(kbText, pos, pos) or " "
    if pos == kbCursor and kbEditing then
      lcd.drawFilledRectangle(cx - 1, 15, 7, 10, SOLID)
      lcd.drawText(cx, 16, ch, SMLSIZE + INVERS)
      if blinkOn then
        lcd.drawLine(cx, 26, cx + 4, 26, SOLID, 0)
        lcd.drawLine(cx, 27, cx + 4, 27, SOLID, 0)
      end
    else
      if ch ~= " " then lcd.drawText(cx, 16, ch, SMLSIZE) end
      if pos == kbCursor and (not fField or blinkOn) then
        lcd.drawLine(cx, 25, cx + 4, 25, SOLID, 0)
        lcd.drawLine(cx, 26, cx + 4, 26, SOLID, 0)
      end
    end
  end
  local hint = kbEditing and "WHEEL:CHAR  ENT:OK" or (fField and "WHEEL:MOVE  ENT:EDIT" or "WHEEL:NAV  ENT:PRESS")
  lcd.drawText(3, 37, hint, SMLSIZE)
  local w3 = math.floor((LCD_W - 4) / 3)
  drawSoftkey(0, w3, modeLbl, function() kbLayer = (kbLayer % 3) + 1 end)
  drawSoftkey(w3 + 2, w3, "DEL", function()
    wifiMgr.awaitingPass = false
    if #kbText > 0 then
      local delPos = (kbCursor <= #kbText) and kbCursor or #kbText
      kbText = (delPos > 1 and string.sub(kbText, 1, delPos - 1) or "") .. string.sub(kbText, delPos + 1)
      kbCursor = math.max(1, math.min(#kbText + 1, delPos))
    else
      kbMode = nil; kbEditing = false; focusIdx = 1
    end
  end)
  drawSoftkey((w3 + 2) * 2, LCD_W - (w3 + 2) * 2, okLbl, submitKeyboardInput)
end

local function drawMonoWifiManagerScreen(now)
  if kbMode then
    drawMonoKeyboardScreen(now)
    return
  end
  if wifiMgr.joinPhase > 0 then
    local isConn = (wifiMgr.joinPhase == 2)
    local netName = (bpSsid ~= "" and isConn) and bpSsid or (wifiMgr.joinSsid ~= "" and wifiMgr.joinSsid or wifiMgr.selSsid)
    drawHeader(now, isConn and "WI-FI CONNECTED" or "JOINING WI-FI")
    lcd.drawText(4, 15, clipStr(netName, 22), SMLSIZE)
    if isConn then
      lcd.drawText(4, 27, "IP " .. ((bpIp ~= "" and bpIp ~= "0.0.0.0") and bpIp or "DHCP"), SMLSIZE)
      lcd.drawText(4, 38, wifiMgr.serverKnown and "SlapRF server found" or "Locating SlapRF...", SMLSIZE)
      drawSoftkey(0, LCD_W, "CONTINUE", function()
        wifiMgr.open = false; wifiMgr.autoClose = false; wifiMgr.joinPhase = 0; focusIdx = 1; lastPollTick = 0
      end)
    else
      lcd.drawText(4, 29, "Connecting...", SMLSIZE)
      drawSoftkey(0, LCD_W, "CANCEL", function() wifiMgr.joinPhase = 0; wifiMgr.autoClose = false end)
    end
    return
  end
  drawHeader(now, wifiMgr.savedView and "SAVED WI-FI" or "JOIN WI-FI")
  lcd.drawText(LCD_W - 2, 1, wifiMgr.savedView and tostring(wifiMgr.total) or "1/3", SMLSIZE + INVERS + RIGHT)
  local vis = 4
  local hasBar = (wifiMgr.total or 0) > vis
  local rw = hasBar and (LCD_W - 4) or LCD_W
  local hasRows = (wifiMgr.total or 0) > 0 and not (wifiMgr.scanning and not wifiMgr.savedView)
  if not hasRows and listActive == "wifi" then listActive = nil end
  local inWifi = hasRows and (listActive == "wifi")
  local boxFoc = false
  if hasRows and not inWifi then
    local idx = #buttons + 1
    if listRefocus == "wifi" then listRefocus = nil; focusIdx = idx end
    boxFoc = addItem(function() listActive = "wifi"; listEnterFocus = true end)
  elseif listRefocus == "wifi" then
    listRefocus = nil
  end
  if not hasRows then
    lcd.drawText(4, 24, wifiMgr.scanning and "Scanning 2.4GHz..." or (wifiMgr.savedView and "No saved networks" or "No networks - SCAN"), SMLSIZE)
  else
    local sc = math.min(math.max(0, wifiMgr.total - vis), wifiMgr.offset or 0)
    wifiMgr.offset = sc
    for s = 1, math.min(vis, wifiMgr.total - sc) do
      local absIdx = sc + s - 1
      local r = wifiMgr.cache and wifiMgr.cache[absIdx] or nil
      local ry = 11 + (s - 1) * 10
      if inWifi and listEnterFocus and s == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
      local foc = inWifi and addItem(function() if r then selectWifiRow(absIdx, false) end end, { lst = "wifi", lt = wifiMgr, lk = "offset", lv = vis, ln = wifiMgr.total, rp = s }) or false
      drawInvRow(ry, 9, foc, rw)
      if r then
        lcd.drawText(2, ry + 1, clipStr(r.ssid, 17), SMLSIZE + fl(foc))
        local ix = rw - 2
        local lf = foc and (ERASE or 0) or 0
        local rf = foc and (ERASE or 0) or SOLID
        if r.secured then
          local lx = ix - 5
          lcd.drawLine(lx + 1, ry + 1, lx + 3, ry + 1, SOLID, lf)
          lcd.drawPoint(lx + 1, ry + 2, lf)
          lcd.drawPoint(lx + 3, ry + 2, lf)
          lcd.drawFilledRectangle(lx, ry + 3, 5, 4, rf)
          ix = lx - 3
        end
        if r.connected then
          local cx = ix - 5
          lcd.drawLine(cx, ry + 4, cx + 1, ry + 5, SOLID, lf)
          lcd.drawLine(cx + 1, ry + 5, cx + 4, ry + 2, SOLID, lf)
        elseif r.connecting then
          lcd.drawText(ix, ry + 1, "..", SMLSIZE + RIGHT + fl(foc))
        end
      else
        lcd.drawText(2, ry + 1, "Loading...", SMLSIZE + fl(foc))
      end
    end
  end
  if boxFoc then
    lcd.drawRectangle(0, 11, rw, 40, SOLID)
  end
  drawScrollbar(11, 40, wifiMgr.offset or 0, vis, wifiMgr.total or 0)
  local w3 = math.floor((LCD_W - 4) / 3)
  drawSoftkey(0, w3, "SCAN", function() wifiMgr.offset = 0; wifiMgr.cache = {}; listActive = nil; sendBpCmd(K.CMD_BP_WIFI_SCAN, 0, 0, "Scanning...") end)
  drawSoftkey(w3 + 2, w3, "+SSID", function() openKeyboard("wifi_ssid", "") end)
  drawSoftkey((w3 + 2) * 2, LCD_W - (w3 + 2) * 2, wifiMgr.savedView and "LIST" or "SAVED", function() wifiMgr.offset = 0; wifiMgr.cache = {}; listActive = nil; sendBpCmd(K.CMD_BP_WIFI_SCAN, wifiMgr.savedView and 0 or 1, 0, nil) end)
end

local function drawMonoSplashScreen(now)
  lcd.clear()
  lcd.drawRectangle(2, 2, LCD_W - 4, LCD_H - 4, SOLID)
  lcd.drawText(math.floor(LCD_W / 2), 10, "SLAPRF", BOLD + CENTER)
  lcd.drawText(math.floor(LCD_W / 2), 25, "PRACTICE - DIRECTOR", SMLSIZE + CENTER)
  local bw, bx = LCD_W - 28, 14
  lcd.drawRectangle(bx, 41, bw, 7, SOLID)
  local fillW = math.max(4, math.min(bw - 4, math.floor((bw - 4) * math.max(0, now - bootTick) / SPLASH_TICKS)))
  lcd.drawFilledRectangle(bx + 2, 43, fillW, 3, SOLID)
end

local function drawDiscovery(now)
  local authReq = bit32.btest(bpFlags, 0x10)
  drawHeader(now, authReq and "LOGIN REQUIRED" or "CONNECTING TO SLAPRF")
  local bpOk = (lastBpTick > 0) and ((now - lastBpTick) < 500)
  lcd.drawText(2, 13, "1.Backpack: " .. (bpOk and "OK" or "WAIT"), SMLSIZE)
  local wLine = (bpWifiState == 1 and bpIp ~= "0.0.0.0") and clipStr(bpSsid ~= "" and bpSsid or bpIp, 13)
    or (bpWifiState == 3 and "AUTH ERR" or "JOIN WI-FI")
  lcd.drawText(2, 24, "2.Wi-Fi: " .. wLine, SMLSIZE)
  lcd.drawText(2, 35, "3.Server: " .. (authReq and "HTTP 401" or (bpServerIp ~= "" and clipStr(bpServerIp, 14) or "auto")), SMLSIZE)
  local w3 = math.floor((LCD_W - 4) / 3)
  drawSoftkey(0, w3, "WI-FI", function() openWifiManager(true) end)
  drawSoftkey(w3 + 2, w3, authReq and "LOGIN" or "IP", function()
    if authReq then openKeyboard("server_auth", "") else openKeyboard("server_ip", bpServerIp) end
  end)
  drawSoftkey((w3 + 2) * 2, LCD_W - (w3 + 2) * 2, "RETRY", function() lastPollTick = 0 end)
end

local function sessionRowAt(absIdx)
  local r = wiz.rowCache[absIdx]
  if r then return r end
  if absIdx >= wiz.offset and absIdx < wiz.offset + 2 then
    local w = wiz.rows[absIdx - wiz.offset + 1]
    if w.idx1 > 0 and w.name ~= "" then return w end
  end
  return nil
end

local function drawWizardStep1(now)
  if wiz.pickingPilot and wiz.mySlot > 0 then
    drawHeader(now, "FIND / ADD PILOT")
  else
    drawHeader(now, "PILOT PROFILE")
    lcd.drawText(LCD_W - 2, 1, "2/3", SMLSIZE + INVERS + RIGHT)
  end
  if wiz.mySlot > 0 and wiz.myName ~= "" and not wiz.pickingPilot then
    local cx = math.floor(LCD_W / 2)
    lcd.drawRectangle(2, 13, LCD_W - 4, 34, SOLID)
    lcd.drawText(cx, 20, clipStr(wiz.myName, 16), BOLD + CENTER)
    lcd.drawText(cx, 32, "ELRS radio paired", SMLSIZE + CENTER)
    drawSoftkey(2, 70, "CONTINUE", function()
      wiz.flyingDir = true
      wiz.rowCache = {}
      wizStep = 2
      focusIdx = 1
      lastPollTick = 0
    end)
    drawSoftkey(75, LCD_W - 77, "NOT ME", function() wiz.pickingPilot = true; focusIdx = 1; lastPollTick = 0 end)
    return
  end
  local flt = wiz.claimFilter or ""
  local fFlt = addItem(function() openKeyboard("filter", flt) end)
  if fFlt then lcd.drawFilledRectangle(0, 11, 52, 11, SOLID) else lcd.drawRectangle(0, 11, 52, 11, SOLID) end
  lcd.drawText(26, 13, flt ~= "" and ("S:" .. clipStr(flt, 6)) or "SEARCH", SMLSIZE + CENTER + fl(fFlt))
  local fNew = addItem(function() openKeyboard("callsign", flt) end)
  if fNew then lcd.drawFilledRectangle(54, 11, LCD_W - 54, 11, SOLID) else lcd.drawRectangle(54, 11, LCD_W - 54, 11, SOLID) end
  lcd.drawText(54 + math.floor((LCD_W - 54) / 2), 13, "+ ADD PILOT", SMLSIZE + CENTER + fl(fNew))

  local vis = 4
  local total = wiz.claimTotal
  local maxSc = math.max(0, total - vis)
  if wiz.claimScroll > maxSc then wiz.claimScroll = maxSc end
  local sc = wiz.claimScroll
  if total == 0 then
    if listActive == "claim" then listActive = nil end
    lcd.drawText(2, 34, flt ~= "" and ('No match "' .. clipStr(flt, 10) .. '"') or "No pilots - ADD PILOT", SMLSIZE)
    return
  end
  local vCnt = math.min(vis, total - sc)
  local rw = (total > vis) and (LCD_W - 4) or LCD_W
  local inClaim = (listActive == "claim")
  local boxFoc = false
  if not inClaim then
    local idx = #buttons + 1
    if listRefocus == "claim" then listRefocus = nil; focusIdx = idx end
    boxFoc = addItem(function() listActive = "claim"; listEnterFocus = true end)
  elseif listRefocus == "claim" then
    listRefocus = nil
  end
  for i = 1, vCnt do
    local absIdx = sc + i - 1
    local ry = 24 + (i - 1) * 10
    local c = wiz.claimCache[absIdx]
    if inClaim and listEnterFocus and i == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
    local foc = inClaim and addItem(c and function() listActive = nil; selectFlyingDirectorPilot(c) end or nil, { lst = "claim", lt = wiz, lk = "claimScroll", lv = vis, ln = total, rp = i }) or false
    drawInvRow(ry, 9, foc, rw)
    lcd.drawText(2, ry + 1, c and clipStr(c.name, 20) or "Loading...", SMLSIZE + fl(foc))
  end
  if boxFoc then
    lcd.drawRectangle(0, 24, rw, vCnt * 10, SOLID)
  end
  drawScrollbar(24, 39, sc, vis, total)
end

local function drawStatusIcon(x, y, r, inv)
  local lf = inv and (ERASE or 0) or 0
  local rf = inv and (ERASE or 0) or SOLID
  if r.active then
    -- Play triangle (4x5)
    lcd.drawLine(x, y, x, y + 4, SOLID, lf)
    lcd.drawLine(x + 1, y, x + 1, y + 4, SOLID, lf)
    lcd.drawLine(x + 2, y + 1, x + 2, y + 3, SOLID, lf)
    lcd.drawLine(x + 3, y + 2, x + 3, y + 2, SOLID, lf)
  elseif r.paused then
    -- Pause bars (5x5)
    lcd.drawFilledRectangle(x, y, 2, 5, rf)
    lcd.drawFilledRectangle(x + 3, y, 2, 5, rf)
  elseif r.done then
    -- Checkmark (5x5)
    lcd.drawLine(x, y + 2, x + 1, y + 4, SOLID, lf)
    lcd.drawLine(x + 2, y + 3, x + 4, y + 1, SOLID, lf)
  end
end

local function drawWizardStep2(now)
  drawHeader(now, "PRACTICE SESSIONS", (not wiz.fromMenu) and "3/3" or nil)
  local total = wiz.total
  local vis = 5
  local maxSc = math.max(0, total - vis)
  if wiz.scroll > maxSc then wiz.scroll = maxSc end
  local sc = wiz.scroll
  local rw = (total > vis) and (LCD_W - 4) or LCD_W
  for s = 1, vis do
    local absIdx = sc + s - 1
    local ry = 12 + (s - 1) * 10
    if absIdx < total then
      local r = sessionRowAt(absIdx)
      local foc = addItem(r and function() selectDirectorPracticeRow(r) end or nil, { lt = wiz, lk = "scroll", lv = vis, ln = total, rp = s })
      drawInvRow(ry, 9, foc, rw)
      if r then
        lcd.drawText(2, ry + 1, clipStr(r.name, 19), SMLSIZE + fl(foc))
        drawStatusIcon(rw - 7, ry + 2, r, foc)
      else
        lcd.drawText(2, ry + 1, "Loading...", SMLSIZE + fl(foc))
      end
    elseif s == 1 then
      lcd.drawText(2, 22, "No sessions assigned", SMLSIZE)
      lcd.drawText(2, 32, "Set Director in app", SMLSIZE)
    end
  end
  drawScrollbar(12, 50, sc, vis, total)
end

local function drawLandingMenu(now)
  drawHeader(now, "PRACTICE DIR", st.running and "LIVE" or "PAUSED")
  local profBadge = (wiz.mySlot > 0 and wiz.myName ~= "") and clipStr(wiz.myName, 7) or "DIR"
  local rows = {
    { "Track",     "MIN " .. st.minLapSec .. "s",   function() navTo(5) end },
    { "Pilots",    st.pilotTotal .. " PIL",         function() navTo(3) end },
    { "Run",       "",                              function() navTo(1) end, { active = st.running, paused = not st.running } },
    { "Laps",      st.totalLaps > 0 and (st.totalLaps .. "L") or "--", function() lapFilterSlot = nil; lapMenuScroll = 0; navTo(4) end },
    { "Signals",   "LIVE RF", function()
        if not st.sigMod then
          local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua", "btx")
          if fn then st.sigMod = fn() end
        end
        if st.sigMod then
          if not st.sig then st.sig = st.sigMod.newState() else st.sigMod.resetBuffers(st.sig) end
          st.sig.scope = 1
        end
        navTo(7)
      end },
    { "Profile",   profBadge,                       function() navTo(6) end },
  }
  if unifiedMode then
    rows[#rows + 1] = { "Pilot View", "PILOT", function() switchViewReq = "SWITCH_TO_PILOT" end }
  end
  local vis = 5
  local maxSc = math.max(0, #rows - vis)
  if menuScroll > maxSc then menuScroll = maxSc end
  local rw = (#rows > vis) and (LCD_W - 4) or LCD_W
  for i = 1, vis do
    local idx = menuScroll + i
    local r = rows[idx]
    if r then
      local ry = 12 + (i - 1) * 10
      local foc = addItem(r[3], { menuSc = true, lv = vis, ln = #rows, rp = i })
      drawSel(ry, 9, foc, rw)
      lcd.drawText(8, ry + 1, r[1], SMLSIZE)
      if r[4] then
        drawStatusIcon(rw - 8, ry + 2, r[4])
      else
        lcd.drawText(rw - 3, ry + 1, r[2], SMLSIZE + RIGHT)
      end
    end
  end
  drawScrollbar(12, 50, menuScroll, vis, #rows)
end

local function drawPageHeader(now)
  if tab == 1 then
    drawHeader(now, st.running and "RUN (LIVE)" or "RUN (PAUSE)", fmtClock(st.clockSec))
  elseif tab == 3 then
    drawHeader(now, "PILOTS", st.pilotTotal .. " PIL")
  elseif tab == 4 then
    if lapFilterSlot == nil then
      drawHeader(now, "LAPS", st.totalLaps > 0 and (st.totalLaps .. "L") or "--")
    else
      local fl = (focusIdx >= 1 and focusIdx <= (st.lapCount or 0)) and st.recentLaps[focusIdx] or nil
      if fl and fl.scratched then
        drawHeader(now, "Hold ENT to delete", nil)
      else
        drawHeader(now, clipStr(lapFilterName, 14), nil)
      end
    end
  else
    drawHeader(now, "TRACK", nil)
  end
end

local function drawOverviewTab()
  local total = st.pilotTotal
  local vis = 4
  local maxSc = math.max(0, total - vis)
  if st.pilotScroll > maxSc then st.pilotScroll = maxSc end
  local sc = st.pilotScroll
  local rw = (total > vis) and (LCD_W - 4) or LCD_W
  if total == 0 then
    lcd.drawText(2, 24, "No pilots in session", SMLSIZE)
  else
    for i = 1, math.min(vis, total - sc) do
      local absIdx = sc + i - 1
      local ry = 11 + (i - 1) * 10
      local p = st.pilotCache[absIdx] or (absIdx < 4 and st.pilots[absIdx + 1].slot > 0 and st.pilots[absIdx + 1]) or nil
      local foc = addItem(p and function() openPilotHubModal(p) end or nil, { lt = st, lk = "pilotScroll", lv = vis, ln = total, rp = i })
      drawInvRow(ry, 9, foc, rw)
      local rFl = SMLSIZE + fl(foc)
      if p then
        lcd.drawText(2, ry + 1, p.ch, rFl)
        lcd.drawText(19, ry + 1, clipStr(p.name, 8) .. (p.armed and "*" or ""), rFl)
        lcd.drawText(91, ry + 1, "L" .. p.laps, rFl + RIGHT)
        local tStr = (p.lastCs and p.lastCs > 0) and string.format("%.2f", p.lastCs / 100.0) or "--"
        lcd.drawText(rw - 2, ry + 1, tStr, rFl + RIGHT)
      else
        lcd.drawText(2, ry + 1, "...", rFl)
      end
    end
    drawScrollbar(11, 40, sc, vis, total)
  end
  local runLbl = st.running and "PAUSE" or "START"
  local runFn = function()
    sendCmd(st.running and K.CMD_PRAC_PAUSE or K.CMD_PRAC_START, 0, 0, st.running and "Pause Practice" or "Start Practice", false)
  end
  if isQuadArmed() then
    drawSoftkey(0, 42, runLbl, runFn)
    drawSoftkey(44, 40, "CLEAR", triggerClearLaps)
    drawSoftkey(86, 42, armOverride and "LOCK" or "UNLK", function()
      armOverride = not armOverride
      setToast(armOverride and "Controls Unlocked" or "Controls Locked", 140)
    end)
  else
    drawSoftkey(0, 63, runLbl, runFn)
    drawSoftkey(65, 63, "CLEAR", triggerClearLaps)
  end
end

local function drawChannelsTab()
  local flt = st.rosterFilter or ""
  local actOnly = (st.rosterActiveOnly == true)
  local fltLbl = flt ~= "" and ("Filter: " .. clipStr(flt, 12)) or (actOnly and "Filter: Checked In" or "Filter: All Pilots")
  local fFlt = addItem(function()
    modal = {
      title = "FILTER PILOTS",
      sel = actOnly and 2 or 1,
      scroll = 0,
      items = {
        {
          lbl = "All Pilots",
          fn = function()
            st.rosterActiveOnly = false
            st.rosterFilter = ""
            st.rosterCache = {}
            st.rosterScroll = 0
            sendCmd(K.CMD_PRAC_ROSTER_FILTER, 0, 0, "All Pilots", true, "")
            lastPollTick = 0
          end,
        },
        {
          lbl = "Checked In",
          fn = function()
            st.rosterActiveOnly = true
            st.rosterCache = {}
            st.rosterScroll = 0
            sendCmd(K.CMD_PRAC_ROSTER_FILTER, 1, 0, "Checked In", true, st.rosterFilter or "")
            lastPollTick = 0
          end,
        },
        {
          lbl = "By Name...",
          fn = function() openKeyboard("roster_filter", st.rosterFilter or "") end,
        },
      },
    }
  end)
  drawInvRow(12, 9, fFlt, LCD_W)
  lcd.drawText(2, 13, fltLbl, SMLSIZE + fl(fFlt))

  local total = st.rosterTotal
  local vis = 4
  local maxSc = math.max(0, total - vis)
  if st.rosterScroll > maxSc then st.rosterScroll = maxSc end
  local sc = st.rosterScroll
  local rw = (total > vis) and (LCD_W - 4) or LCD_W
  if total == 0 then
    lcd.drawText(2, 30, flt ~= "" and "No matching pilots" or (actOnly and "No checked-in pilots" or "Loading roster..."), SMLSIZE)
    return
  end
  for i = 1, math.min(vis, total - sc) do
    local absIdx = sc + i - 1
    local ry = 22 + (i - 1) * 10
    local p = st.rosterCache[absIdx] or nil
    local foc = addItem(p and function() openRosterModal(p) end or nil, { lt = st, lk = "rosterScroll", lv = vis, ln = total, rp = i })
    drawInvRow(ry, 9, foc, rw)
    local rFl = SMLSIZE + fl(foc)
    if p then
      lcd.drawText(2, ry + 1, clipStr(p.name, 13), rFl)
      local tag = p.checkedIn and (p.ch ~= "--" and p.ch or "IN") or "OUT"
      lcd.drawText(rw - 2, ry + 1, tag, rFl + RIGHT)
    else
      lcd.drawText(2, ry + 1, "...", rFl)
    end
  end
  drawScrollbar(22, 40, sc, vis, total)
end

local function drawLapsTab()
  if lapFilterSlot == nil then
    local total = st.pilotTotal or 0
    local vis = 5
    local maxSc = math.max(0, total - vis)
    if lapMenuScroll > maxSc then lapMenuScroll = maxSc end
    local sc = lapMenuScroll
    local rw = (total > vis) and (LCD_W - 4) or LCD_W
    if total == 0 then
      lcd.drawText(2, 26, "No pilots in session", SMLSIZE)
      return
    end
    for i = 1, math.min(vis, total - sc) do
      local pIdx = sc + i - 1
      local ry = 12 + (i - 1) * 10
      local p = st.pilotCache[pIdx] or (pIdx < 4 and st.pilots[pIdx + 1].slot > 0 and st.pilots[pIdx + 1]) or nil
      local foc = addItem(p and function()
        lapFilterSlot = p.slot
        lapFilterName = p.name
        st.lapScroll = 0
        listActive = nil
        focusIdx = 1
        sendCmd(K.CMD_PRAC_LAP_FILTER, p.slot, 1, nil, true)
        lastPollTick = 0
      end or nil, { lapMenu = true, lv = vis, ln = total, rp = i })
      drawInvRow(ry, 9, foc, rw)
      local rFl = SMLSIZE + fl(foc)
      if p then
        lcd.drawText(2, ry + 1, clipStr(p.name, 15), rFl)
        lcd.drawText(rw - 2, ry + 1, p.laps .. "L", rFl + RIGHT)
      else
        lcd.drawText(2, ry + 1, "...", rFl)
      end
    end
    drawScrollbar(12, 50, sc, vis, total)
    return
  end

  local sc = st.lapScroll
  local hasBar = (sc > 0) or st.hasMoreLaps
  local rw = hasBar and (LCD_W - 4) or LCD_W
  local ln = sc + 4 + (st.hasMoreLaps and 1 or 0)
  local hasLaps = (st.lapCount or 0) > 0
  if not hasLaps then
    lcd.drawText(2, 26, "No laps recorded yet", SMLSIZE)
    return
  end
  for i = 1, st.lapCount do
    local r = st.recentLaps[i]
    local ry = 12 + (i - 1) * 11
    local rr = r
    local foc = addItem(function()
      sendCmd(K.CMD_PRAC_SCRATCH_LAP, rr.idLo, rr.idHi, nil, false)
    end, { lt = st, lk = "lapScroll", lv = 4, ln = ln, rp = i, lap = rr })
    drawInvRow(ry + 1, 9, foc, rw)
    local rFl = SMLSIZE + fl(foc)
    local leftTxt = string.format("L%d", r.num)
    local timeTxt = fmtCs(r.cs)
    lcd.drawText(2, ry + 2, leftTxt, rFl)
    lcd.drawText(rw - 2, ry + 2, timeTxt, rFl + RIGHT)
    if r.scratched then
      local sy = ry + 5
      local lf = foc and (ERASE or 0) or 0
      lcd.drawLine(2, sy, 2 + #leftTxt * 6 - 1, sy, SOLID, lf)
      lcd.drawLine(rw - 2 - #timeTxt * 6, sy, rw - 2, sy, SOLID, lf)
    end
  end
  if hasBar then
    local estTot = math.max(5, sc + st.lapCount + (st.hasMoreLaps and 2 or 0))
    drawScrollbar(12, 44, sc, 4, estTot)
  end
end

local function drawRulesTab()
  local tSub = st.trackSubTab or 1
  local tList = st.trackTimers or {}
  local onTrack = {}
  for _, tm in ipairs(tList) do if tm.onTrack then onTrack[#onTrack + 1] = tm end end

  if tSub == 1 then
    -- Top visualization (y=10..22): dotted track line + dashed empty circle or gate circles
    for lx = 4, LCD_W - 5, 3 do lcd.drawPoint(lx, 16) end
    if #onTrack == 0 then
      local cx, cy, r = math.floor(LCD_W / 2), 16, 4
      lcd.drawFilledRectangle(cx - 3, cy - 3, 7, 7, ERASE)
      for dy = -r, r do
        for dx = -r, r do
          local d2 = dx * dx + dy * dy
          if d2 >= 9 and d2 <= 17 and ((math.abs(dx) + math.abs(dy)) % 2 == 0) then
            lcd.drawPoint(cx + dx, cy + dy)
          end
        end
      end
    else
      local stepX = math.min(26, math.floor((LCD_W - 24) / math.max(1, #onTrack)))
      local startX = math.floor(LCD_W / 2) - math.floor(((#onTrack - 1) * stepX) / 2)
      for gi, tm in ipairs(onTrack) do
        local cx = startX + (gi - 1) * stepX
        if tm.isSF then
          lcd.drawFilledRectangle(cx - 7, 11, 15, 10, SOLID)
          lcd.drawText(cx, 12, clipStr(tm.label, 3), SMLSIZE + CENTER + INVERS)
        else
          lcd.drawFilledRectangle(cx - 7, 11, 15, 10, ERASE)
          lcd.drawRectangle(cx - 7, 11, 15, 10, SOLID)
          lcd.drawText(cx, 12, clipStr(tm.label, 3), SMLSIZE + CENTER)
        end
      end
    end
    lcd.drawLine(0, 23, LCD_W - 1, 23, SOLID, 0)

    -- Middle scrolling list of timers (y=25..51, 3 visible rows, enterable via ENT / exitable via RTN)
    local sc = math.max(0, math.min(math.max(0, #tList - 3), st.trackScroll or 0))
    st.trackScroll = sc
    if #tList == 0 then
      if listActive == "trk_gates" then listActive = nil end
      lcd.drawText(math.floor(LCD_W / 2), 34, "NO TIMERS DETECTED", SMLSIZE + CENTER)
    else
      local visG = math.min(3, #tList - sc)
      local rwG = (#tList > 3) and (LCD_W - 4) or LCD_W
      local inGates = (listActive == "trk_gates")
      local boxFoc = false
      if not inGates then
        local idx = #buttons + 1
        if listRefocus == "trk_gates" then listRefocus = nil; focusIdx = idx end
        boxFoc = addItem(function() listActive = "trk_gates"; listEnterFocus = true end)
      elseif listRefocus == "trk_gates" then
        listRefocus = nil
      end
      for i = 0, visG - 1 do
        local tm = tList[sc + i + 1]
        local tid, tLbl = tm.tid, tm.label
        local isStart = tm.onTrack and tm.isSF
        local canUp = tm.onTrack and (tm.pos1 > 1)
        local canDn = tm.onTrack and (tm.pos1 > 0 and tm.pos1 < #onTrack)
        local ry = 25 + i * 9
        if inGates and listEnterFocus and i == 0 then listEnterFocus = false; focusIdx = #buttons + 1 end
        local foc = inGates and addItem(function()
          if tm.onTrack then
            local items = {}
            if not isStart then
              items[#items + 1] = { lbl = "Set Start/Finish", fn = function() sendCmd(K.CMD_TRACK_GATE_ACT, tid, 0x80 + 6, tLbl .. " Start/Finish", false) end }
            end
            if canUp then
              items[#items + 1] = { lbl = "Move Up", fn = function() sendCmd(K.CMD_TRACK_GATE_ACT, tid, 0x80 + 3, "Moved " .. tLbl .. " up", false) end }
            end
            if canDn then
              items[#items + 1] = { lbl = "Move Down", fn = function() sendCmd(K.CMD_TRACK_GATE_ACT, tid, 0x80 + 4, "Moved " .. tLbl .. " down", false) end }
            end
            items[#items + 1] = { lbl = "Remove (-)", fn = function() sendCmd(K.CMD_TRACK_GATE_ACT, tid, 0x80 + 2, "Removed " .. tLbl, false) end }
            modal = { title = tLbl .. " GATE", sel = 1, scroll = 0, items = items }
          else
            sendCmd(K.CMD_TRACK_GATE_ACT, tid, 0x80 + 1, "Added " .. tLbl, false)
          end
        end, { lst = "trk_gates", lt = st, lk = "trackScroll", lv = 3, ln = #tList, rp = i + 1 }) or false
        drawSel(ry, 9, foc, rwG)
        local prefix = (isStart and "* " or "  ") .. clipStr(tLbl, 4) .. " " .. (tm.online and "ON" or "OFF")
        local tag = tm.onTrack and string.format("[#%d -]", tm.pos1) or "[ + ]"
        lcd.drawText(6, ry + 1, prefix, SMLSIZE)
        lcd.drawText(rwG - 2, ry + 1, tag, SMLSIZE + RIGHT)
      end
      if boxFoc then
        lcd.drawRectangle(0, 25, rwG, visG * 9, SOLID)
      end
      drawScrollbar(25, 27, sc, 3, #tList)
    end
  else
    -- Rules scrolling list (y=11..50, 4 visible rows; each non-binary setting is enterable via ENT, wheel-adjusted, confirmed via ENT, cancelled via RTN)
    local scopeTID = st.trackRuleScope or 0
    local ovMask = st.trackOvMask or 0
    local scopeShift = bit32.lshift(bit32.band(scopeTID, 0x07), 4)
    local scopes = { 0 }
    for _, tm in ipairs(onTrack) do scopes[#scopes + 1] = tm.tid end
    local function fmtScopeLbl(tid)
      if tid <= 0 then return "All Timers" end
      for _, tm in ipairs(onTrack) do
        if tm.tid == tid then return tm.label .. " (Gate)" end
      end
      return "T" .. tostring(tid) .. " (Gate)"
    end
    local BEEP_MODES = { [0] = "OFF", [1] = "ENT", [2] = "PK", [3] = "EXT" }
    local BEEP_TOAST = { [0] = "OFF", [1] = "ENTER", [2] = "PEAK", [3] = "EXIT" }
    local function ovPre(bit)
      return (scopeTID > 0 and bit32.btest(ovMask, bit)) and "*" or ""
    end
    local scVal = (ruleEdit and ruleEdit.key == "scope") and ruleEdit.val or scopeTID
    local minLapVal = (ruleEdit and ruleEdit.key == "minLap") and ruleEdit.val or (st.minLapSec or 4)
    local maxLapVal = (ruleEdit and ruleEdit.key == "maxLap") and ruleEdit.val or (st.maxLapSec or 0)
    local minCrossVal = (ruleEdit and ruleEdit.key == "minCross") and ruleEdit.val or (st.minCrossCs or 10)
    local beepVal = (ruleEdit and ruleEdit.key == "beepMode") and ruleEdit.val or (st.beepMode or 1)
    local bLbl = st.beepSimple and ((beepVal == 0) and "OFF" or "ON") or (BEEP_MODES[beepVal] or "ENT")
    local rows = {
      {
        key = "scope", lbl = "Scope", valTxt = fmtScopeLbl(scVal),
        act = function()
          ruleEdit = {
            key = "scope", val = scopeTID, scopes = scopes,
            commit = function(v) st.trackRuleScope = v; lastPollTick = 0 end,
          }
        end,
      },
      {
        key = "minLap", lbl = "Min Lap", valTxt = ovPre(0x01) .. tostring(minLapVal) .. "s",
        act = function()
          ruleEdit = {
            key = "minLap", val = st.minLapSec or 4, min = 2, max = 120, step = 1,
            commit = function(v)
              st.minLapSec = v
              sendCmd(K.CMD_PRAC_TRACK_RULE, v, scopeShift + 1, "Min Lap " .. v .. "s", false)
            end,
          }
        end,
      },
      {
        key = "maxLap", lbl = "Max Lap", valTxt = ovPre(0x02) .. ((maxLapVal > 0) and (tostring(maxLapVal) .. "s") or "OFF"),
        act = function()
          ruleEdit = {
            key = "maxLap", val = st.maxLapSec or 0, min = 0, max = 300, step = 5,
            commit = function(v)
              st.maxLapSec = v
              sendCmd(K.CMD_PRAC_TRACK_RULE, math.floor(v / 5), scopeShift + 3, v > 0 and ("Max Lap " .. v .. "s") or "Max Lap OFF", false)
            end,
          }
        end,
      },
      {
        key = "minCross", lbl = "Min Cross", valTxt = ovPre(0x04) .. string.format("%.2fs", minCrossVal / 100.0),
        act = function()
          ruleEdit = {
            key = "minCross", val = st.minCrossCs or 10, min = 0, max = 200, step = 5,
            commit = function(v)
              st.minCrossCs = v
              sendCmd(K.CMD_PRAC_TRACK_RULE, v, scopeShift + 4, string.format("Min Cross %.2fs", v / 100.0), false)
            end,
          }
        end,
      },
      {
        key = "beepMode", lbl = "Beep", valTxt = ovPre(0x08) .. bLbl,
        act = function()
          if st.beepSimple then
            local nxt = ((st.beepMode or 1) == 0) and 2 or 0
            st.beepMode = nxt
            sendCmd(K.CMD_PRAC_TRACK_RULE, nxt, scopeShift + 5, nxt == 0 and "Beep OFF" or "Beep ON", false)
          else
            ruleEdit = {
              key = "beepMode", val = st.beepMode or 1, min = 0, max = 3, step = 1,
              commit = function(v)
                st.beepMode = v
                sendCmd(K.CMD_PRAC_TRACK_RULE, v, scopeShift + 5, "Beep " .. (BEEP_TOAST[v] or "ENTER"), false)
              end,
            }
          end
        end,
      },
    }
    if st.hasRfSens ~= false then
      local rfVal = (ruleEdit and ruleEdit.key == "rfSens") and ruleEdit.val or (st.rfSensPct or 50)
      rows[#rows + 1] = {
        key = "rfSens", lbl = "RF Sens", valTxt = ovPre(0x10) .. tostring(rfVal) .. "%",
        act = function()
          ruleEdit = {
            key = "rfSens", val = st.rfSensPct or 50, min = 0, max = 100, step = 5,
            commit = function(v)
              st.rfSensPct = v
              sendCmd(K.CMD_PRAC_TRACK_RULE, v, scopeShift + 2, "RF Sens " .. v .. "%", false)
            end,
          }
        end,
      }
    end
    local rSc = math.max(0, math.min(math.max(0, #rows - 4), st.ruleScroll or 0))
    st.ruleScroll = rSc
    local visR = math.min(4, #rows - rSc)
    local rwR = (#rows > 4) and (LCD_W - 4) or LCD_W
    local inRules = (listActive == "trk_rules")
    local boxFoc = false
    if not inRules then
      local idx = #buttons + 1
      if listRefocus == "trk_rules" then listRefocus = nil; focusIdx = idx end
      boxFoc = addItem(function() listActive = "trk_rules"; listEnterFocus = true end)
    elseif listRefocus == "trk_rules" then
      listRefocus = nil
    end
    for i = 0, visR - 1 do
      local row = rows[rSc + i + 1]
      local ry = 11 + i * 10
      if inRules and listEnterFocus and i == 0 then listEnterFocus = false; focusIdx = #buttons + 1 end
      local foc = inRules and addItem(row.act, { lst = "trk_rules", lt = st, lk = "ruleScroll", lv = 4, ln = #rows, rp = i + 1 }) or false
      local isEd = (ruleEdit ~= nil and ruleEdit.key == row.key)
      drawSel(ry, 9, foc or isEd, rwR)
      lcd.drawText(8, ry + 1, row.lbl, SMLSIZE)
      if isEd then
        local vw = math.max(28, #row.valTxt * 5 + 8)
        local vx = rwR - 1 - vw
        drawDottedEditBoxMono(vx, ry - 1, vw, 11)
        lcd.drawText(vx + math.floor(vw / 2), ry + 1, row.valTxt, SMLSIZE + CENTER + INVERS)
      else
        lcd.drawText(rwR - 2, ry + 1, row.valTxt, SMLSIZE + RIGHT)
      end
    end
    if boxFoc then
      lcd.drawRectangle(0, 11, rwR, visR * 10, SOLID)
    end
    drawScrollbar(11, 40, rSc, 4, #rows)
  end

  -- Bottom tab switcher buttons: [GATES] | [RULES]
  drawSoftkey(0, 63, tSub == 1 and "*GATES" or "GATES", function()
    if st.trackSubTab ~= 1 then st.trackSubTab = 1; listActive = nil; ruleEdit = nil; focusIdx = 1; lastPollTick = 0 end
  end)
  drawSoftkey(65, 63, tSub == 2 and "*RULES" or "RULES", function()
    if st.trackSubTab ~= 2 then st.trackSubTab = 2; listActive = nil; ruleEdit = nil; focusIdx = 1; lastPollTick = 0 end
  end)
end

local function drawMonoUI(now)
  if not splashDone then
    drawMonoSplashScreen(now)
    return
  end
  lcd.clear()
  if wifiMgr.open then
    drawMonoWifiManagerScreen(now)
  elseif kbMode then
    drawMonoKeyboardScreen(now)
  elseif not hasEverConnected then
    drawDiscovery(now)
  elseif wizMode then
    if wizStep == 1 then drawWizardStep1(now) else drawWizardStep2(now) end
  elseif tab == 0 then
    drawLandingMenu(now)
    drawMonoModal()
  elseif tab == 6 then
    local paired = wiz.hasElrs or (wiz.mySlot > 0 and wiz.myName ~= "")
    drawHeader(now, "PROFILE", paired and "PAIRED" or "UNPAIRED")
    lcd.drawText(2, 12, clipStr((wiz.myName and wiz.myName ~= "") and wiz.myName or "Director", 14), BOLD)
    lcd.drawText(LCD_W - 2, 13, (wiz.myCh and wiz.myCh ~= "" and wiz.myCh ~= "PIT") and wiz.myCh or "--", SMLSIZE + RIGHT)
    lcd.drawText(2, 25, "ELRS UID", SMLSIZE)
    lcd.drawText(2, 34, (wiz.elrsUid and wiz.elrsUid ~= "") and wiz.elrsUid or "Auto-bound on claim", SMLSIZE)
    drawSoftkey(0, 63, "SIGN OUT", function()
      tab = 0
      setToast("Signed Out", 120)
      openWizard(1, false)
    end)
    drawSoftkey(65, 63, "UNPAIR", function()
      unpairConfirm = true
      focusIdx = 1
    end)
  elseif tab == 7 then
    if not st.sigMod then
      local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua", "btx")
      if fn then st.sigMod = fn() end
    end
    if st.sigMod and not st.sig then st.sig = st.sigMod.newState(); st.sig.scope = 1 end
    if st.sigMod and st.sig then
      st.sigMod.drawMono(st.sig, {
        LCD_W = LCD_W, LCD_H = LCD_H, SMLSIZE = SMLSIZE, INVERS = INVERS, RIGHT = RIGHT, CENTER = CENTER,
        resolveName = function(slot)
          if st.rosterCache then
            for _, r in pairs(st.rosterCache) do
              if r and r.slot == slot and r.name and r.name ~= "" and r.name ~= "---" then return r.name end
            end
          end
          if st.pilotCache then
            for _, r in pairs(st.pilotCache) do
              if r and r.slot == slot and r.name and r.name ~= "" and r.name ~= "---" then return r.name end
            end
          end
          if st.pilots then
            for i = 1, 4 do
              local p = st.pilots[i]
              if p and p.slot == slot and p.name and p.name ~= "" and p.name ~= "---" then return p.name end
            end
          end
          return nil
        end,
      })
    end
  else
    drawPageHeader(now)
    if tab == 1 then drawOverviewTab()
    elseif tab == 3 then drawChannelsTab()
    elseif tab == 4 then drawLapsTab()
    else drawRulesTab() end
    drawMonoModal()
  end
  drawMonoOverlayModal(now)
end

local function handleEvents(event)
  local now = getTime()
  if isOfflineOverlayActive(now) or unpairConfirm or deleteLapConfirm or errModal then
    if deleteLapConfirm and not isOfflineOverlayActive(now) then
      if event == EVT_VIRTUAL_EXIT then deleteLapConfirm = nil; focusIdx = 1; return false end
      if event == EVT_VIRTUAL_NEXT and #buttons > 0 then focusIdx = (focusIdx % #buttons) + 1 end
      if event == EVT_VIRTUAL_PREV and #buttons > 0 then focusIdx = focusIdx <= 1 and #buttons or (focusIdx - 1) end
      if event == EVT_VIRTUAL_ENTER then
        local b = buttons[focusIdx > 0 and focusIdx or 1]
        if b and b.action then b.action() end
      end
      return false
    end
    if unpairConfirm and not isOfflineOverlayActive(now) then
      if event == EVT_VIRTUAL_EXIT then unpairConfirm = false; focusIdx = 1; return false end
      if event == EVT_VIRTUAL_NEXT and #buttons > 0 then focusIdx = (focusIdx % #buttons) + 1 end
      if event == EVT_VIRTUAL_PREV and #buttons > 0 then focusIdx = focusIdx <= 1 and #buttons or (focusIdx - 1) end
      if event == EVT_VIRTUAL_ENTER then
        local b = buttons[focusIdx > 0 and focusIdx or 1]
        if b and b.action then b.action() end
      end
      return false
    end
    if errModal and not isOfflineOverlayActive(now) then
      if event == EVT_VIRTUAL_EXIT or event == EVT_VIRTUAL_ENTER then errModal = nil; focusIdx = 1 end
      return false
    end

  if event == EVT_VIRTUAL_EXIT then return true end
    if event == EVT_VIRTUAL_NEXT and #buttons > 0 then focusIdx = (focusIdx % #buttons) + 1 end
    if event == EVT_VIRTUAL_PREV and #buttons > 0 then focusIdx = focusIdx <= 1 and #buttons or (focusIdx - 1) end
    if event == EVT_VIRTUAL_ENTER then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.action then b.action() else lastPollTick = 0 end
    end
    return false
  end
  if modal then

  if event == EVT_VIRTUAL_EXIT then modal = nil
    elseif event == EVT_VIRTUAL_NEXT then modal.sel = (modal.sel % #modal.items) + 1
    elseif event == EVT_VIRTUAL_PREV then modal.sel = ((modal.sel - 2) % #modal.items) + 1
    elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 4 and lapFilterSlot ~= nil then
      b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
      end
    end
  elseif event == EVT_VIRTUAL_ENTER then
      local m = modal
      local it = m.items[m.sel]
      modal = nil
      if it and it.fn then it.fn()
      elseif it and it.code and m.slot then
        local chLbl = (it.code == 0x10) and ("Released " .. clipStr(m.name, 7) .. " Ch") or (clipStr(m.name, 7) .. " -> R" .. (it.code - 0x10))
        sendCmd(K.CMD_PRAC_ASSIGN_CH, m.slot, it.code, chLbl, false)
      end
    end
    return false
  end

  if kbMode and handleMonoKbEvent(event) then return false end

  if ruleEdit then
    if event == EVT_VIRTUAL_EXIT then
      ruleEdit = nil
    elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      local dir = (event == EVT_VIRTUAL_NEXT) and 1 or -1
      if ruleEdit.scopes then
        local scs = ruleEdit.scopes
        if #scs > 1 then
          local curIdx = 1
          for si = 1, #scs do if scs[si] == ruleEdit.val then curIdx = si; break end end
          ruleEdit.val = scs[((curIdx - 1 + dir) % #scs) + 1]
        end
      elseif dir > 0 then
        if ruleEdit.key == "maxLap" and ruleEdit.val <= 0 then
          ruleEdit.val = 10
        else
          ruleEdit.val = math.min(ruleEdit.max, ruleEdit.val + ruleEdit.step)
        end
      else
        if ruleEdit.key == "maxLap" and ruleEdit.val <= 10 then
          ruleEdit.val = 0
        else
          ruleEdit.val = math.max(ruleEdit.min, ruleEdit.val - ruleEdit.step)
        end
      end
    elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 4 and lapFilterSlot ~= nil then
      b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
      end
    end
  elseif event == EVT_VIRTUAL_ENTER then
      local re = ruleEdit
      ruleEdit = nil
      if re.commit then re.commit(re.val) end
    end
    return false
  end

  if not wifiMgr.open and not kbMode and not wizMode and hasEverConnected and tab == 7 and st.sigMod and st.sig then
    if st.sigMod.handleMonoEvent(st.sig, event, {
      onBack = function() listActive = nil; navTo(0) end,
      onScopeChange = function() lastPollTick = 0 end,
      onNudgeThresh = function(slotIdx, delta, isExit)
        local verb = isExit and ((delta > 0) and 10 or 9) or ((delta > 0) and 8 or 7)
        sendCmd(K.CMD_TRACK_GATE_ACT, slotIdx or 0, 0x80 + verb, "", false)
      end,
      onResetThresh = function(slotIdx)
        sendCmd(K.CMD_TRACK_GATE_ACT, slotIdx or 0, 0x80 + 11, "Reset to All", false)
      end,
    }) then return false end
  end

  if event == EVT_VIRTUAL_EXIT then
    if kbMode then kbMode = nil; focusIdx = 1; return false end
    if listActive then
      listRefocus = listActive
      listActive = nil
      return false
    end
    if wifiMgr.open then
      if wifiMgr.startup then return true end
      wifiMgr.open = false; wifiMgr.autoClose = false; wifiMgr.joinPhase = 0; focusIdx = 1; lastPollTick = 0; return false
    end
    if not hasEverConnected then return true end
    if wizMode then
      if wizStep == 2 then
        if wiz.fromMenu then closeWizard(); return false end
        wizStep = 1
        wiz.pickingPilot = false
        focusIdx = 1
        lastPollTick = 0
        return false
      end
      if wiz.pickingPilot and wiz.mySlot > 0 then
        wiz.pickingPilot = false
        focusIdx = 1
        lastPollTick = 0
        return false
      end
      wifiMgr.startup = true
      openWifiManager(true)
      return false
    end
    if tab == 4 and lapFilterSlot ~= nil then
      lapFilterSlot = nil
      listActive = nil
      focusIdx = 1
      lastPollTick = 0
      return false
    end
    if tab > 0 then listActive = nil; navTo(0); return false end
    openWizard(2, false)
    return false
  end
  if not wifiMgr.open and not kbMode and not wizMode and hasEverConnected then
    local PD_TABS = { 5, 3, 1, 4, 7, 6 }
    local function cyclePdTab(dir)
      local pos = 0
      for i = 1, #PD_TABS do if PD_TABS[i] == tab then pos = i; break end end
      local nxt = (pos == 0) and (dir > 0 and PD_TABS[1] or PD_TABS[#PD_TABS]) or PD_TABS[((pos - 1 + dir) % #PD_TABS) + 1]
      listActive = nil; navTo(nxt)
    end
    if EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE then cyclePdTab(1); return false end
    if EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE then cyclePdTab(-1); return false end
  end

  if #buttons == 0 then return false end
  local b = buttons[focusIdx]
  if event == EVT_VIRTUAL_NEXT then
    if b and b.menuSc and b.rp == b.lv and menuScroll + b.lv < b.ln then
      menuScroll = menuScroll + 1
      return false
    elseif b and b.lapMenu and b.rp == b.lv and lapMenuScroll + b.lv < b.ln then
      lapMenuScroll = lapMenuScroll + 1
      lastPollTick = 0
      return false
    elseif listActive then
      local firstL, lastL = 0, 0
      for i = 1, #buttons do
        if buttons[i].lst == listActive then
          if firstL == 0 then firstL = i end
          lastL = i
        end
      end
      if firstL > 0 then
        if focusIdx >= lastL then
          if b and b.lt and (b.lt[b.lk] or 0) + b.lv < b.ln then
            b.lt[b.lk] = math.min(31, (b.lt[b.lk] or 0) + 1)
            lastPollTick = 0
          end
        elseif focusIdx < firstL then
          focusIdx = firstL
        else
          focusIdx = focusIdx + 1
        end
        return false
      end
    elseif b and b.lt and b.rp == b.lv and (b.lt[b.lk] or 0) + b.lv < b.ln then
      b.lt[b.lk] = math.min(math.max(0, b.ln - b.lv), (b.lt[b.lk] or 0) + 1)
      lastPollTick = 0
      return false
    end
    focusIdx = (focusIdx % #buttons) + 1
  elseif event == EVT_VIRTUAL_PREV then
    if b and b.menuSc and b.rp == 1 and menuScroll > 0 then
      menuScroll = menuScroll - 1
      return false
    elseif b and b.lapMenu and b.rp == 1 and lapMenuScroll > 0 then
      lapMenuScroll = lapMenuScroll - 1
      lastPollTick = 0
      return false
    elseif listActive then
      local firstL, lastL = 0, 0
      for i = 1, #buttons do
        if buttons[i].lst == listActive then
          if firstL == 0 then firstL = i end
          lastL = i
        end
      end
      if firstL > 0 then
        if focusIdx <= firstL then
          if b and b.lt and (b.lt[b.lk] or 0) > 0 then
            b.lt[b.lk] = b.lt[b.lk] - 1
            lastPollTick = 0
          end
        elseif focusIdx > lastL then
          focusIdx = lastL
        else
          focusIdx = focusIdx - 1
        end
        return false
      end
    elseif b and b.lt and b.rp == 1 and (b.lt[b.lk] or 0) > 0 then
      b.lt[b.lk] = b.lt[b.lk] - 1
      lastPollTick = 0
      return false
    end
    focusIdx = focusIdx <= 1 and #buttons or (focusIdx - 1)
  elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 4 and lapFilterSlot ~= nil then
      b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
      end
    end
  elseif event == EVT_VIRTUAL_ENTER then
    b = buttons[focusIdx > 0 and focusIdx or 1]
    if b and b.action then b.action() end
  end
  return false
end

local function init(opts)
  bootTick = getTime()
  splashDone = false
  switchViewReq = nil
  unifiedMode = (opts and opts.unified) and true or false
  if unifiedMode then
    splashDone = true
    hasEverConnected = true
    lastServerTick = bootTick
    wifiMgr.open = false
    wifiMgr.startup = false
    wizMode = false
    onboardingChecked = true
    wiz.flyingDir = true
    if opts.mySlot then wiz.mySlot = opts.mySlot end
    if opts.myName and opts.myName ~= "" then wiz.myName = opts.myName end
    tab = 0
  end
  lastArmedState = isQuadArmed()
  if collectgarbage then pcall(collectgarbage, "collect") end
end

local function run(event)
  if event == nil then return 2 end
  local now = getTime()
  if not splashDone and (now - bootTick) >= SPLASH_TICKS then
    splashDone = true
    wifiMgr.startup = true
    openWifiManager(true)
    if collectgarbage then pcall(collectgarbage, "collect") end
  end
  if (now - bootTick) >= 12 then pollTelemetry() end
  if not splashDone then

  if event == EVT_VIRTUAL_EXIT then return 1 end
    buttons = {}
    drawMonoSplashScreen(now)
    return 0
  end
  if (event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV or (EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE) or (EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE)) and playTone then
    playTone(1320, 30, 0, PLAY_NOW or 0, -24)
  end
  if event ~= 0 and handleEvents(event) then return 1 end
  if switchViewReq then local s = switchViewReq; switchViewReq = nil; return s end
  if unifiedMode and wizMode then
    return (wizStep == 1) and "BACK_TO_PROFILE" or "BACK_TO_EVENTS"
  end
  if lastPollTick == 0 then pollTelemetry() end
  now = getTime()
  buttons = {}
  drawMonoUI(now)
  if #buttons > 0 and (focusIdx > #buttons or focusIdx < 1) then focusIdx = 1 end
  return 0
end

return { init = init, run = run, hitboxes = function() return buttons end }
