local _P, _N = ...
-- TNS|SlapRF: Race - Director|TNE
-- SlapRF Race Director (Adaptive 480x272 Color Touch + 128x64 / 212x64 TBS-Agent Monochrome)

local BP_ADDR    = 0xCE
local RADIO_ADDR = 0xEA
local CRSF_WRITE = 0x2D

local K = {
  PAGE_BP_WIFI = 0x0F,
  PAGE_BP_LINK = 0x10,
  PAGE_RACE_RUN = 0x11,
  PAGE_RACE_HEATS = 0x12,
  PAGE_CLAIM_UID = 0x1A,
  PAGE_RACE_STATS = 0x19,
  PAGE_MARSHAL_RSSI = 0x1B,
  PAGE_DIR_SESSIONS = 0x1C,
  PAGE_RACE_HEAT_FULL = 0x1D,
  PAGE_ERROR = 0x1E,
  PAGE_LIVE_SIGNALS = 0x1F,
  CMD_POLL = 0x01,
  CMD_BP_WIFI_SCAN = 0x02,
  CMD_BP_WIFI_JOIN_IDX = 0x03,
  CMD_BP_WIFI_SET_SSID = 0x04,
  CMD_BP_WIFI_JOIN_MAN = 0x05,
  CMD_BP_WIFI_FORGET = 0x06,
  CMD_BP_SET_AUTH = 0x07,
  CMD_BP_SET_SERVER_IP = 0x08,
  CMD_BP_STOP_AP = 0x0D,
  CMD_BP_START_AP = 0x0E,
  CMD_RACE_START = 0x10,
  CMD_RACE_STOP = 0x11,
  CMD_RACE_ESTOP = 0x12,
  CMD_RACE_RESTART = 0x13,
  CMD_RACE_CONFIRM = 0x14,
  CMD_RACE_PREV_HEAT = 0x15,
  CMD_RACE_NEXT_HEAT = 0x16,
  CMD_RACE_PAUSE = 0x18,
  CMD_RACE_ALERT_VTX = 0x19,
  CMD_RACE_MARSHAL = 0x1A,
  CMD_RACE_MARSHAL_WAVE = 0x1B,
  CMD_RACE_SET_ATT = 0x1C,
  CMD_RACE_SET_CH = 0x1D,
  CMD_RACE_ROSTER_FILTER = 0x1E,
  CMD_RACE_ADD_PILOT = 0x1F,
  CMD_SWITCH_MODE = 0x30,
  CMD_DIR_SELECT_RACE = 0x31,
  CMD_DIR_CREATE_RACE = 0x32,
  CMD_RACE_QUEUE_ACT = 0x36,
  CMD_RACE_TRACK_RULE = 0x37,
  CMD_RACE_REVIEW_ACT = 0x38,
  CMD_RACE_LIFECYCLE = 0x39,
  CMD_TRACK_GATE_ACT = 0x3A,
  CMD_PILOT_CLAIM = 0x40,
  CMD_PILOT_UNBIND = 0x41,
  CMD_PILOT_CREATE = 0x4A,
  CMD_PILOT_ARM_STATE = 0x4C,
}
local HB_OFFSET_BIT     = 0x40
local ARMED_OFFSET_BIT  = 0x20


local BAND_CHARS = { [1]="R", [2]="F", [3]="E", [4]="A", [5]="I", [6]="B" }
local PHASE_NAMES = {
  [0]="IDLE", [1]="READY", [2]="COUNT", [3]="RACING",
  [4]="PAUSED", [5]="REVIEW", [6]="CONFIRMED", [7]="E-STOP"
}
local IS_COLOR = (lcd.RGB ~= nil and LCD_W >= 320)

local MONO_CHARSET  = "abcdefghijklmnopqrstuvwxyz0123456789-_!@#$%&*+=?."

local tab = 0 -- 0=LANDING MENU, 1=RUN HEAT, 2=MARSHAL, 3=HEATS
local unifiedMode = false
local switchViewReq = nil
local navStack = {}
local focusIdx = IS_COLOR and 0 or 1
local listActive = nil
local listEnterFocus = false
local listRefocus = nil
local heatDetailIdx = nil -- nil=Heats list, 0..N-1=Heat Detail submenu
local rosterEditSlot = nil -- slotIndex when inside inline Status/Channel focus on Race Pilots Roster
local rosterEditSub = 1 -- 1 = Status/Toggle, 2 = Preferred Channel Pill
local rosterChPilot = nil -- { slot, name, ch } when editing preferred VTX channel on Race Pilots Roster
local queueEditSlot = nil -- slotIndex when inside inline Queue/Dequeue/Away focus on Race Flight Queue
local queueEditSub = 1 -- 1 = Primary action (+Queue/Dequeue/Ready), 2 = Away
local ruleEdit = nil -- { key, val, step, min, max } when editing a Track timing rule
local menuScroll = 0 -- scroll offset for Main Menu when > 5 items
local menuTotal = 0
local reviewHeatIdx = nil -- nil=Completed Heats list, 0..N-1=Reviewing that heat
local reviewRssiOpen = false -- false=Level 2 Heat Summary, true=Level 3 Race RSSI Viewer/Editor
local reviewScroll = 0
local reviewCount = 0
local reviewAutoFocus = false
local savedMenuFocus = 1
local savedHeatFocus = 0
local savedHeatInList = false
local savedRosterFocus = 0
local st
local lastPollTick = 0

local function navTo(nextTab, replace)
  if nextTab ~= tab then
    if tab == 0 and focusIdx > 0 then savedMenuFocus = focusIdx end
    if nextTab == 0 then
      navStack = {}
    elseif not replace then
      navStack[#navStack + 1] = { tab = tab, focus = focusIdx }
    end
    tab = nextTab
    listActive = nil
    if nextTab == 2 then
      if reviewHeatIdx == nil then
        reviewScroll = 0
        reviewAutoFocus = true
        listActive = "review"
        listEnterFocus = true
      end
    elseif nextTab == 3 then
      st.heatScrollInit = false
      heatDetailIdx = nil
      st.heatsPendingList = true
      listActive = "heats"
      listEnterFocus = true
    elseif nextTab == 5 then
      rosterEditSlot = nil
      rosterChPilot = nil
      st.rosterPendingList = true
      listActive = "roster"
      listEnterFocus = true
    elseif nextTab == 6 then
      queueEditSlot = nil
      queueEditSub = 1
      st.queuePendingList = true
      listActive = "queue"
      listEnterFocus = true
    elseif nextTab == 7 then
      ruleEdit = nil
      st.trackPendingGates = ((st.trackSubTab or 1) == 1)
      listActive = ((st.trackSubTab or 1) == 2) and "track_rules" or "track_gates"
      listEnterFocus = true
    end
    if nextTab ~= 5 then
      rosterEditSlot = nil
      rosterChPilot = nil
    end
    if nextTab ~= 6 then
      queueEditSlot = nil
      queueEditSub = 1
    end
    if nextTab ~= 7 then
      ruleEdit = nil
    end
    if nextTab ~= 2 then
      if reviewHeatIdx ~= nil then
        reviewHeatIdx = nil
      end
      reviewRssiOpen = false
      selPeakOrd = -1
      addLapMode = false
      if st.resetRssiNav then st.resetRssiNav() end
    end
    focusIdx = IS_COLOR and 0 or 1
    lastPollTick = 0
  end
end

local function goBack()
  local prev = table.remove(navStack)
  tab = prev and prev.tab or 0
  listActive = nil
  heatDetailIdx = nil
  rosterEditSlot = nil
  rosterChPilot = nil
  queueEditSlot = nil
  queueEditSub = 1
  ruleEdit = nil
  reviewHeatIdx = nil
  reviewRssiOpen = false
  selPeakOrd = -1
  addLapMode = false
  if st.resetRssiNav then st.resetRssiNav() end
  if tab == 0 then
    focusIdx = (savedMenuFocus and savedMenuFocus > 0) and savedMenuFocus or (IS_COLOR and 0 or 1)
  else
    focusIdx = (prev and prev.focus and prev.focus > 0) and prev.focus or (IS_COLOR and 0 or 1)
  end
  lastPollTick = 0
end
local marshalSeat = 1
local marshalZoom = 0 -- 0=FULL HEAT, 1=LAST 20s
local selPeakOrd = -1 -- selected crossing ordinal on Marshal RSSI chart (-1 = none)
local addLapMode = false -- true when placing a new manual crossing cursor on the RSSI chart
local addLapBin = 36 -- 1..52 waveform bin for manual crossing placement
local armOverride = false
local modal = nil
local errModal = nil
local unpairConfirm = false
local lastErrSeq = 0
local switchedToRaceOnce = false

local bootTick = 0
local hasEverConnected = false
local onboardingChecked = false
local wizMode = false
local wizStep = 1 -- 1=Identity / Pair Radio, 2=Select Race Event
local claimOffset = 0
local lastArmedState = false

local lastServerTick = 0
local lastBpTick = 0
local bpWifiState = 0
local bpIp = "0.0.0.0"
local bpSsid = ""
local bpFlags = 0
local bpServerIp = ""
local bpServerPort = 8090
local bpAckSeq = 0
local wasOfflineOverlay = false

local wiz = {
  offset = 0,
  scroll = 0,
  total = 0,
  selIdx1 = 0,
  sessionReady = false,
  serverInRace = false,
  mySlot = 0,
  myName = "",
  myCh = "--",
  hasElrs = false,
  flyingDir = false,
  pickingPilot = false,
  rowCache = {},
  rowFirstBtn = 0,
  rowLastBtn = 0,
  rows = {
    { idx1=0, selected=false, active=false, paused=false, done=false, generated=false, metric=0, pilots=0, name="" },
    { idx1=0, selected=false, active=false, paused=false, done=false, generated=false, metric=0, pilots=0, name="" },
  },
  claimCount = 0,
  claimTotal = 0,
  claimScroll = 0,
  claimFilter = "",
  claimCache = {},
  claimRowFirstBtn = 0,
  claimRowLastBtn = 0,
  claimList = {
    { slot=0, ch="--", name="---", hasElrs=false },
    { slot=0, ch="--", name="---", hasElrs=false },
    { slot=0, ch="--", name="---", hasElrs=false },
    { slot=0, ch="--", name="---", hasElrs=false },
    { slot=0, ch="--", name="---", hasElrs=false },
  },
}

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

st = {
  sigMod = _P and _P._sigMod or nil,
  isRace = true,
  isOpenQual = false,
  flags = 0,
  phase = 1,
  clockSec = 0,
  ackSeq = 0,
  targetLaps = 3,
  label = "WAITING",
  heatIdx = 0,
  heatTotal = 0,
  heatScroll = 0,
  heatScrollInit = false,
  heatCache = {},
  queueTotal = 0,
  queueQueued = 0,
  queueScroll = 0,
  queueScope = 0,
  queueFilter = "",
  queueCache = {},
  minLapSec = 4,
  maxLapSec = 0,
  minCrossCs = 10,
  beepMode = 1,
  rfSensPct = 50,
  reviewSummary = {
    label = "",
    targetLaps = 3,
    confirmed = false,
    seats = {
      { name="---", ch="--", pos=0, laps=0, fin=false, code=0, bestCs=0, bestNum=0 },
      { name="---", ch="--", pos=0, laps=0, fin=false, code=0, bestCs=0, bestNum=0 },
      { name="---", ch="--", pos=0, laps=0, fin=false, code=0, bestCs=0, bestNum=0 },
      { name="---", ch="--", pos=0, laps=0, fin=false, code=0, bestCs=0, bestNum=0 },
    },
  },
  seats = {
    { name="---", ch="--", ready=false, laps=0, fin=false, code=0 },
    { name="---", ch="--", ready=false, laps=0, fin=false, code=0 },
    { name="---", ch="--", ready=false, laps=0, fin=false, code=0 },
    { name="---", ch="--", ready=false, laps=0, fin=false, code=0 },
  },
  curShort = "---",
  nxtShort = "---",
  curPrev = { {ch="--",name="---"}, {ch="--",name="---"}, {ch="--",name="---"}, {ch="--",name="---"} },
  nxtPrev = { {ch="--",name="---"}, {ch="--",name="---"}, {ch="--",name="---"}, {ch="--",name="---"} },
  rssi = {
    seat = 1,
    zoom = 0,
    hasSamples = false,
    isLive = false,
    enterLvl = 36,
    spanSec = 20,
    firstOrd = 0,
    firstLap = 1,
    markers = {},
    bins = {},
    chartActive = false,
    chartOrd = -1,
    edgeSeek = nil,
    refocusChart = false,
    returnToChart = false,
  },
}
for i = 1, 52 do st.rssi.bins[i] = 5 end
st.resetRssiNav = function()
  local r = st.rssi
  r.chartActive = false
  r.chartOrd = -1
  r.edgeSeek = nil
  r.refocusChart = false
  r.returnToChart = false
  st.rssiKeepKey = nil
end
st.syncRssiChart = function()
  local r = st.rssi
  local ms = r.markers or {}
  if r.confirmed or (not r.chartActive) or r.seat ~= marshalSeat or (not r.hasSamples) or #ms == 0 then
    if #ms == 0 and r.seat == marshalSeat and r.hasSamples and r.zoom == bit32.band(marshalZoom or 0, 1) then
      r.edgeSeek = nil
    end
    r.chartOrd = -1
    return 0, nil
  end
  if r.edgeSeek == "last" then
    r.chartOrd = ms[#ms].ord
    r.edgeSeek = nil
    return #ms, ms[#ms]
  elseif r.edgeSeek == "first" then
    r.chartOrd = ms[1].ord
    r.edgeSeek = nil
    return 1, ms[1]
  end
  for i = 1, #ms do
    if ms[i].ord == r.chartOrd then return i, ms[i] end
  end
  r.chartOrd = ms[1].ord
  return 1, ms[1]
end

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
  toastUntil = getTime() + (dur or 140)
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

local function isQuadArmed()
  if getValue and (tonumber(getValue("sim_unlock")) or 0) > 150 then return false end
  local v = getValue("ch5")
  return type(v) == "number" and v > 150
end

local function composePollOffset(baseOff, now, fastToggle)
  local off = baseOff or 0
  local period = fastToggle and 55 or 100
  if bit32.band(math.floor(now / period), 1) == 1 then
    off = bit32.bor(off, HB_OFFSET_BIT)
  end
  if isQuadArmed() then
    off = bit32.bor(off, ARMED_OFFSET_BIT)
  end
  return off
end

local function openWizard(step, fromMenu)
  wizMode = true
  wizStep = step or 1
  wiz.fromMenu = (fromMenu == true)
  wiz.pickingPilot = false
  kbMode = nil
  focusIdx = IS_COLOR and 0 or 1
  lastPollTick = 0
  uiDirty = true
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

local function nextSessPollOffset()
  local sc = wiz.scroll or 0
  local tot = wiz.total or 0
  local cache = wiz.rowCache
  if not cache then
    wiz.rowCache = {}
    return math.floor(sc / 2) * 2
  end
  for i = sc, math.min(math.max(tot - 1, sc), sc + 1) do
    if not cache[i] then return math.floor(i / 2) * 2 end
  end
  if sc + 2 < tot then
    local ahead = math.floor((sc + 2) / 2) * 2
    if not cache[ahead] then return ahead end
  end
  return math.floor(sc / 2) * 2
end

local function nextClaimPollOffset()
  local sc = wiz.claimScroll or 0
  local tot = wiz.claimTotal or 0
  local cache = wiz.claimCache
  if not cache then
    wiz.claimCache = {}
    return math.floor(sc / 5) * 5
  end
  for i = sc, math.min(math.max(tot - 1, sc), sc + 3) do
    if not cache[i] then return math.floor(i / 5) * 5 end
  end
  if sc + 4 < tot then
    local ahead = math.floor((sc + 4) / 5) * 5
    if not cache[ahead] then return ahead end
  end
  return math.floor(sc / 5) * 5
end

local function encodeHeatFullOffset(idx0)
  local i = math.max(0, math.min(63, idx0 or 0))
  return bit32.bor(bit32.band(i, 0x1F), bit32.band(bit32.lshift(i, 2), 0x80))
end

local function nextHeatFullPollOffset()
  local sc = st.heatScroll or 0
  local tot = st.heatTotal or 0
  local cache = st.heatCache
  if not cache then
    st.heatCache = {}
    return encodeHeatFullOffset(sc)
  end
  if heatDetailIdx ~= nil and not cache[heatDetailIdx] then
    return encodeHeatFullOffset(heatDetailIdx)
  end
  -- 1. Visible 5 rows
  for i = sc, math.min(math.max(tot - 1, sc), sc + 4) do
    if not cache[i] then return encodeHeatFullOffset(i) end
  end
  -- 2. Look-ahead 5 rows + look-behind 1 row
  for i = sc + 5, math.min(tot - 1, sc + 9) do
    if not cache[i] then return encodeHeatFullOffset(i) end
  end
  if sc > 0 and not cache[sc - 1] then
    return encodeHeatFullOffset(sc - 1)
  end
  if heatDetailIdx ~= nil then
    return encodeHeatFullOffset(heatDetailIdx)
  end
  local vis = math.min(5, math.max(1, tot - sc))
  st.heatPollHold = ((st.heatPollHold or 0) + 1) % 3
  if st.heatPollHold == 0 then
    st.heatPollAlt = ((st.heatPollAlt or 0) + 1) % vis
  end
  local target = sc + ((st.heatPollAlt or 0) % vis)
  if target >= tot then target = sc end
  return encodeHeatFullOffset(target)
end

local function nextRaceRosterPollOffset()
  local sc = st.rosterScroll or 0
  local tot = st.rosterTotal or 0
  local cache = st.rosterCache
  if not cache then
    st.rosterCache = {}
    return math.floor(sc / 4) * 4
  end
  if tot <= 0 then return 0 end
  local lastVis = math.min(tot - 1, sc + 4)
  for i = sc, lastVis do
    if not cache[i] then return math.floor(i / 4) * 4 end
  end
  local nextStart = (math.floor(lastVis / 4) + 1) * 4
  if nextStart < tot and not cache[nextStart] then return nextStart end
  return math.floor(sc / 4) * 4
end

local function nextRaceQueuePollOffset()
  local sc = st.queueScroll or 0
  local tot = st.queueTotal or 0
  local cache = st.queueCache
  if not cache then
    st.queueCache = {}
    return math.floor(sc / 4) * 4
  end
  if tot <= 0 then return 0 end
  local lastVis = math.min(tot - 1, sc + 4)
  for i = sc, lastVis do
    if not cache[i] then return math.floor(i / 4) * 4 end
  end
  local nextStart = (math.floor(lastVis / 4) + 1) * 4
  if nextStart < tot and not cache[nextStart] then return nextStart end
  return math.floor(sc / 4) * 4
end

local function nextReviewHeatPollOffset()
  local tot = st.heatTotal or 0
  if tot <= 0 then return encodeHeatFullOffset(0) end
  local cache = st.heatCache
  if not cache then
    st.heatCache = {}
    return encodeHeatFullOffset(0)
  end
  for i = 0, tot - 1 do
    if not cache[i] then return encodeHeatFullOffset(i) end
  end
  st.reviewPollHold = ((st.reviewPollHold or 0) + 1) % 3
  if st.reviewPollHold == 0 then
    st.reviewPollAlt = ((st.reviewPollAlt or 0) + 1) % tot
  end
  return encodeHeatFullOffset((st.reviewPollAlt or 0) % tot)
end

st.menuWarmTarget = function()
  if not st.runSeen then return nil, nil end
  if st.trackTimers == nil then
    return K.PAGE_RACE_RUN, 1
  end
  if not st.rosterSeen then
    return K.PAGE_RACE_HEATS, 0x10
  end
  if (st.rosterTotal or 0) > 4 and not (st.rosterCache and st.rosterCache[4]) then
    return K.PAGE_RACE_HEATS, 0x11
  end
  if st.isOpenQual then
    if not st.queueSeen then
      return K.PAGE_RACE_HEATS, 0x01
    end
    if (st.queueTotal or 0) > 4 and not (st.queueCache and st.queueCache[4]) then
      return K.PAGE_RACE_HEATS, 0x02
    end
  end
  local hTot = st.heatTotal or 0
  if hTot > 0 then
    local sc = st.heatScrollInit and (st.heatScroll or 0) or math.max(0, math.min(math.max(0, hTot - 2), math.max(0, (st.heatIdx or 1) - 1)))
    for i = sc, math.min(hTot - 1, sc + 4) do
      if not (st.heatCache and st.heatCache[i]) then
        return K.PAGE_RACE_HEAT_FULL, bit32.band(i, 0x1F) + (bit32.btest(i, 0x20) and 0x80 or 0)
      end
    end
  end
  return nil, nil
end

st.needsFastHydrate = function()
  if wizMode or wifiMgr.open or kbMode then return false end
  if tab == 0 then
    local wp = st.menuWarmTarget()
    return wp ~= nil
  elseif tab == 7 then
    return st.trackTimers == nil
  elseif tab == 6 then
    if not st.queueSeen then return true end
    local qTot = st.queueTotal or 0
    local sc = st.queueScroll or 0
    for i = sc, math.min(qTot - 1, sc + 4) do
      if not (st.queueCache and st.queueCache[i]) then return true end
    end
  elseif tab == 5 then
    if not st.rosterSeen then return true end
    local rTot = st.rosterTotal or 0
    local sc = st.rosterScroll or 0
    for i = sc, math.min(rTot - 1, sc + 4) do
      if not (st.rosterCache and st.rosterCache[i]) then return true end
    end
  elseif tab == 3 then
    local hTot = st.heatTotal or 0
    if hTot == 0 then return not st.runSeen end
    local sc = st.heatScroll or 0
    for i = sc, math.min(hTot - 1, sc + 4) do
      if not (st.heatCache and st.heatCache[i]) then return true end
    end
  elseif tab == 2 and reviewHeatIdx == nil then
    local hTot = st.heatTotal or 0
    for i = 0, math.min(hTot - 1, 7) do
      if not (st.heatCache and st.heatCache[i]) then return true end
    end
  end
  return false
end

local function activePollTarget()
  if not onboardingChecked then
    return K.PAGE_DIR_SESSIONS, bit32.band(nextSessPollOffset(), 0x0F)
  end
  if wizMode then
    if wizStep == 1 then
      if wiz.mySlot == 0 or wiz.pickingPilot then
        return K.PAGE_CLAIM_UID, bit32.band(nextClaimPollOffset(), 0x1F)
      end
      return K.PAGE_DIR_SESSIONS, bit32.band(nextSessPollOffset(), 0x0F)
    end
    return K.PAGE_DIR_SESSIONS, bit32.band(nextSessPollOffset(), 0x0F)
  end
  if tab == 11 then
    local sc = st.statScroll or 0
    local tot = st.statTotal or 0
    local cache = st.statCache
    if cache and tot > 0 then
      local lastVis = math.min(tot - 1, sc + 4)
      for i = sc, lastVis do
        if not cache[i] then return K.PAGE_RACE_STATS, 0x80 + math.min(31, math.floor(i / 4) * 4) end
      end
      for i = sc, lastVis do
        if not (st.statFull and st.statFull[i + 1]) then return 0x21, math.min(31, math.floor(i / 4) * 4) end
      end
      local ahead = (math.floor(lastVis / 4) + 1) * 4
      if ahead < tot and not cache[ahead] then
        return K.PAGE_RACE_STATS, 0x80 + math.min(31, ahead)
      end
    end
    return K.PAGE_RACE_STATS, 0x80 + math.min(31, sc)
  end
  if tab == 8 then
    if st.sigMod and st.sig and st.sigMod.pollTarget then
      return st.sigMod.pollTarget(st.sig, true)
    end
    return K.PAGE_RACE_RUN, 0x1E
  end
  if tab == 7 then
    local sc = ((st.trackSubTab or 1) == 2) and (st.trackRuleScope or 0) or 0
    if sc > 0 and sc <= 7 then
      return K.PAGE_RACE_RUN, 0x10 + sc
    end
    return K.PAGE_RACE_RUN, 1
  end
  if tab == 4 then
    return 0x15, 2
  end
  if tab == 6 then
    local qTot, sc = st.queueTotal or 0, st.queueScroll or 0
    if st.queueSeen and st.queueCache and qTot > 0 then
      local need4 = nil
      for i = sc, math.min(qTot - 1, sc + 4) do
        if not st.queueCache[i] then need4 = i; break end
      end
      if need4 == nil then
        for i = sc, math.min(qTot - 1, sc + 4) do
          if not st.queueCache[i].full then
            return 0x21, 0x80 + bit32.band(math.floor(i / 2), 0x1F)
          end
        end
      end
    end
    return K.PAGE_RACE_HEATS, 0x01 + math.min(14, math.floor(nextRaceQueuePollOffset() / 4))
  end
  if tab == 5 then
    return K.PAGE_RACE_HEATS, 0x10 + bit32.band(math.floor(nextRaceRosterPollOffset() / 4), 0x0F)
  end
  if tab == 3 then return K.PAGE_RACE_HEAT_FULL, nextHeatFullPollOffset() end
  if tab == 2 then
    if reviewHeatIdx == nil then
      return K.PAGE_RACE_HEAT_FULL, nextReviewHeatPollOffset()
    end
    if not reviewRssiOpen then
      return K.PAGE_RACE_RUN, 2
    end
    local sel = ((marshalSeat - 1) % 4) + bit32.band(marshalZoom or 0, 0x07) * 4
    return K.PAGE_RACE_RUN, 0x80 + sel
  end
  if tab == 1 and (st.heatIdx or 0) > 0 and not (st.heatCache and st.heatCache[st.heatIdx - 1]) then
    local hi = st.heatIdx - 1
    return K.PAGE_RACE_HEAT_FULL, bit32.band(hi, 0x1F) + (bit32.btest(hi, 0x20) and 0x80 or 0)
  end
  if tab == 0 then
    local wp, wo = st.menuWarmTarget()
    if wp ~= nil then
      st.menuWarmAlt = 1 - (st.menuWarmAlt or 0)
      if st.menuWarmAlt == 1 then
        return wp, wo
      end
    end
  end
  return K.PAGE_RACE_RUN, 0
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
  kbLayer = (mode == "callsign" or mode == "new_race_oq" or mode == "new_race_de") and 2 or 1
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
  if not silentTone and playTone then playTone(1220, 35, 0) end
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
    sendBpCmd(K.CMD_BP_WIFI_SCAN, 0, 0, "Scanning 2.4 GHz Wi-Fi...")
  else
    lastPollTick = 0
    uiDirty = true
  end
end

local function sendCmd(cmd, a0, a1, label, bypassLock, extraStr)
  local now = getTime()
  if not isLinkOnline(now) then
    lastPollTick = 0
    uiDirty = true
    if hasEverConnected and not isOfflineOverlayActive(now) then
      showErrorModal("NOT CONNECTED", "Waiting for SlapRF server link", 1)
    end
    return
  end
  if isQuadArmed() and not armOverride and not bypassLock then
    showErrorModal("CONTROLS LOCKED", "Radio is ARMED - disarm or tap LOCKED", 1)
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
  if playTone then playTone(1200, 45, 0) end
end

local function sendWaveOp(op, arg1, label)
  local a0 = op * 16 + bit32.band(marshalZoom or 0, 1) * 4 + ((marshalSeat - 1) % 4)
  sendCmd(K.CMD_RACE_MARSHAL_WAVE, a0, arg1 or 0, label, false)
  lastPollTick = 0
end

local function findSelectedMarker()
  if selPeakOrd < 0 or st.rssi.seat ~= marshalSeat then return nil end
  for m = 1, #st.rssi.markers do
    if st.rssi.markers[m].ord == selPeakOrd then return st.rssi.markers[m] end
  end
  return nil
end

local function enterAddLapMode()
  selPeakOrd = -1
  addLapMode = true
  local r = st.rssi
  local bestBin = 0
  local bestLvl = -1
  if r.seat == marshalSeat and r.hasSamples then
    for b = 3, 50 do
      local near = false
      for m = 1, #r.markers do
        if math.abs(r.markers[m].bin - b) <= 4 then near = true; break end
      end
      if not near and (r.bins[b] or 0) > bestLvl then
        bestLvl = r.bins[b] or 0
        bestBin = b
      end
    end
  end
  if bestBin >= 3 and bestLvl >= (r.enterLvl - 8) then
    addLapBin = bestBin
  elseif #r.markers > 0 then
    local lastBin = r.markers[#r.markers].bin
    addLapBin = (lastBin + 8 <= 50) and (lastBin + 8) or math.max(4, lastBin - 8)
  else
    addLapBin = 26
  end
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

local function decodeBandChReady(bc)
  local ready = bit32.btest(bc, 0x80)
  local band = bit32.band(bit32.rshift(bc, 4), 0x07)
  local ch = bit32.band(bc, 0x0F)
  local txt = (BAND_CHARS[band] and ch > 0) and (BAND_CHARS[band] .. tostring(ch)) or "--"
  return txt, ready
end

local function handleAck(ack)
  if ack ~= 0 then
    if ack ~= st.ackSeq then
      st.ackSeq = ack
    end
    if txRetry and txRetry.seq == ack then txRetry = nil end
    if not txRetry and nextSeq == ack then
      nextSeq = (ack % 250) + 1
    end
  end
end

local function parseRunPage(d)
  if #d < 56 then return end
  local nowT = getTime()
  hasEverConnected = true
  st.runSeen = true
  lastServerTick = nowT
  local prevPhase = st.phase
  local prevHeat  = st.heatIdx
  local prevRun   = bit32.btest(st.flags or 0, 0x02)
  local prevDown  = bit32.btest(st.flags or 0, 0x04)
  st.flags = d[5] or 0
  st.isRace = bit32.btest(st.flags, 0x01)
  local pt = d[6] or 0
  st.phase = bit32.band(pt, 0x07)
  st.isOpenQual = bit32.btest(pt, 0x08)
  st.targetLaps = bit32.rshift(pt, 4)
  local clkHi = d[8] or 0
  st.raceLife = bit32.rshift(clkHi, 6)
  local srvClk = ((d[7] or 0) + bit32.band(clkHi, 0x3F) * 256) / 10.0
  st.clockSec = srvClk
  handleAck(d[9] or 0)
  st.heatIdx = d[10] or 0
  st.label = readAscii(d, 11, 5)
  st.heatTotal = d[16] or 0
  local isRunning = bit32.btest(st.flags, 0x02)
  local isDown    = bit32.btest(st.flags, 0x04)
  if (not isRunning) or (not prevRun) or (st.phase ~= prevPhase) or (st.heatIdx ~= prevHeat) or (isDown ~= prevDown) or (st.clockAnchorTick == nil) then
    st.clockAnchorSec  = srvClk
    st.clockAnchorTick = nowT
    st.clockLastSync   = nowT
  elseif st.phase == 2 and srvClk ~= st.clockAnchorSec then
    -- During short countdown, re-anchor immediately on each server second tick
    st.clockAnchorSec  = srvClk
    st.clockAnchorTick = nowT
    st.clockLastSync   = nowT
  elseif (nowT - (st.clockLastSync or 0)) >= 3000 then
    st.clockAnchorSec  = srvClk
    st.clockAnchorTick = nowT
    st.clockLastSync   = nowT
  end
  for i = 0, 3 do
    local base = 17 + i * 10
    local s = st.seats[i + 1]
    s.name = readAscii(d, base, 6)
    s.ch, s.ready = decodeBandChReady(d[base + 6] or 0)
    local lb = d[base + 7] or 0
    s.fin = bit32.btest(lb, 0x80)
    local rawCode = (d[base + 8] or 0) + (d[base + 9] or 0) * 256
    if rawCode >= 0xFFFD then
      s.laps = bit32.band(lb, 0x7F)
      s.pos = 0
      s.code = rawCode
    else
      local posLo = bit32.btest(lb, 0x40) and 1 or 0
      local posHi = bit32.rshift(rawCode, 14)
      s.pos = posLo + posHi * 2
      s.laps = bit32.band(lb, 0x3F)
      s.code = bit32.band(rawCode, 0x3FFF)
    end
  end
  if not onboardingChecked then
    onboardingChecked = true
    openWizard(1, false)
  end
end

local function parseDirSessionsPage(d)
  if #d < 56 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  local fl = d[5] or 0
  wiz.serverInRace = bit32.btest(fl, 0x02)
  local paired     = bit32.btest(fl, 0x04)
  wiz.hasElrs      = bit32.btest(fl, 0x08)
  wiz.sessionReady = bit32.btest(fl, 0x10)
  wiz.mySlot       = paired and (d[6] or 0) or 0
  wiz.myCh         = decodeBandChReady(d[7] or 0)
  local respOff    = d[8] or 0
  wiz.offset       = respOff
  handleAck(d[9] or 0)
  local prevTotal  = wiz.total or 0
  wiz.total        = d[10] or 0
  if wiz.total ~= prevTotal or not wiz.rowCache then
    wiz.rowCache = {}
    if (wiz.scroll or 0) > math.max(0, wiz.total - 2) then
      wiz.scroll = math.max(0, wiz.total - 2)
    end
  end
  local nm         = readAscii(d, 11, 7)
  wiz.myName       = (paired and nm ~= "---") and nm or ""
  wiz.selIdx1      = d[18] or 0
  for r = 1, 2 do
    local base = 19 + (r - 1) * 19
    local row = wiz.rows[r]
    row.idx1 = d[base] or 0
    local rf = d[base + 1] or 0
    row.selected  = bit32.btest(rf, 0x01)
    row.active    = bit32.btest(rf, 0x02)
    row.paused    = bit32.btest(rf, 0x04)
    row.done      = bit32.btest(rf, 0x08)
    row.generated = bit32.btest(rf, 0x10)
    row.dirLocked = bit32.btest(rf, 0x20)
    row.dirIsMe   = bit32.btest(rf, 0x40)
    row.metric    = (d[base + 2] or 0) + (d[base + 3] or 0) * 256
    row.pilots    = d[base + 4] or 0
    local sn      = readAscii(d, base + 5, 14)
    row.name      = (row.idx1 > 0 and sn ~= "---") and sn or ""
    if row.idx1 > 0 and row.name ~= "" then
      wiz.rowCache[respOff + r - 1] = {
        idx1 = row.idx1, selected = row.selected, active = row.active, paused = row.paused,
        done = row.done, generated = row.generated, dirLocked = row.dirLocked, dirIsMe = row.dirIsMe, metric = row.metric, pilots = row.pilots, name = row.name,
      }
    end
  end
  if not onboardingChecked then
    onboardingChecked = true
    wizMode = true
    wizStep = 1
    focusIdx = IS_COLOR and 0 or 1
    lastPollTick = 0
  end
end

local function parseClaimPage(d)
  if #d < 55 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  wiz.claimCount = math.min(5, d[5] or 0)
  local respOff  = d[6] or 0
  claimOffset    = respOff
  local prevTot  = wiz.claimTotal or 0
  wiz.claimTotal = d[7] or 0
  if wiz.claimTotal ~= prevTot or not wiz.claimCache then
    wiz.claimCache = {}
    if (wiz.claimScroll or 0) > math.max(0, wiz.claimTotal - 4) then
      wiz.claimScroll = math.max(0, wiz.claimTotal - 4)
    end
  end
  handleAck(d[9] or 0)
  for i = 1, 5 do
    local base = 11 + (i - 1) * 9
    local slot = d[base] or 0
    local bc = d[base + 1] or 0
    local hasElrs = bit32.btest(bc, 0x80)
    local ch = decodeBandChReady(bit32.band(bc, 0x7F))
    local nm = readAscii(d, base + 2, 7)
    wiz.claimList[i].slot = slot
    wiz.claimList[i].hasElrs = hasElrs
    wiz.claimList[i].ch = ch
    wiz.claimList[i].name = nm
    if i <= wiz.claimCount and slot > 0 then
      wiz.claimCache[respOff + i - 1] = { slot = slot, hasElrs = hasElrs, ch = ch, name = nm }
    end
  end
end

local function parseHeatFullPage(d)
  if #d < 56 then return end
  local fl = d[5] or 0
  st.hasPrevHeat = bit32.btest(fl, 0x01)
  st.hasNextHeat = bit32.btest(fl, 0x02)
  st.heatIdx = d[6] or 0
  local prevTot = st.heatTotal or 0
  st.heatTotal = d[7] or 0
  if st.heatTotal ~= prevTot or not st.heatCache then
    st.heatCache = {}
    if (st.heatScroll or 0) > math.max(0, st.heatTotal - 2) then
      st.heatScroll = math.max(0, st.heatTotal - 2)
    end
  end
  if not st.heatScrollInit and st.heatIdx > 0 and st.heatTotal > 0 then
    st.heatScrollInit = true
    st.heatScroll = math.max(0, math.min(math.max(0, st.heatTotal - 2), st.heatIdx - 1))
  end
  local absIdx = d[8] or 0
  handleAck(d[9] or 0)
  if absIdx < st.heatTotal then
    local rawSt = d[10] or 1
    local stCode = bit32.band(rawSt, 0x0F)
    local lbl = readAscii(d, 11, 6)
    local seats = {}
    for i = 1, 4 do
      local b = 17 + (i - 1) * 10
      local ch, rdy = decodeBandChReady(d[b] or 0)
      local isFeeder = bit32.btest(rawSt, bit32.lshift(1, 3 + i))
      seats[i] = { ch = ch, ready = rdy, feeder = isFeeder, name = readAscii(d, b + 1, 9) }
    end
    st.heatCache[absIdx] = {
      idx1 = absIdx + 1,
      stCode = stCode,
      lbl = (lbl ~= "---" and lbl ~= "") and lbl or ("H" .. tostring(absIdx + 1)),
      seats = seats,
    }
    -- If second visible row is not yet cached, trigger immediate follow-up poll
    if tab == 2 and reviewHeatIdx == nil then
      for i = 0, st.heatTotal - 1 do
        if not st.heatCache[i] then lastPollTick = 0; break end
      end
    else
      local sc = st.heatScroll or 0
      for i = sc, math.min(st.heatTotal - 1, sc + 4) do
        if not st.heatCache[i] then
          lastPollTick = 0
          break
        end
      end
    end
  end
  hasEverConnected = true
  lastServerTick = getTime()
end

local function parseHeatsPage(d)
  if #d < 54 then return end
  local fl = d[5] or 0
  if bit32.btest(fl, 0x08) then
    -- Race Review Heat Summary frame (Page 0x12 with flags bit 0x08)
    local rs = st.reviewSummary
    rs.confirmed = bit32.btest(fl, 0x01)
    st.rssi.confirmed = rs.confirmed
    rs.targetLaps = d[6] or 0
    handleAck(d[7] or 0)
    for i = 1, 4 do
      local b = 9 + (i - 1) * 12
      local s = rs.seats[i]
      s.name = readAscii(d, b, 6)
      local pb = d[b + 6] or 0
      s.pos = bit32.band(pb, 0x07)
      s.bestNum = bit32.rshift(pb, 3)
      local lb = d[b + 7] or 0
      s.fin = bit32.btest(lb, 0x80)
      s.laps = bit32.band(lb, 0x7F)
      s.code = (d[b + 8] or 0) + (d[b + 9] or 0) * 256
      s.bestCs = (d[b + 10] or 0) + (d[b + 11] or 0) * 256
    end
    if reviewHeatIdx ~= nil and st.heatCache and st.heatCache[reviewHeatIdx] then
      st.heatCache[reviewHeatIdx].stCode = rs.confirmed and 5 or 4
    end
    hasEverConnected = true
    lastServerTick = getTime()
    return
  end
  if bit32.btest(fl, 0x10) then
    -- Race Track Rules frame (Page 0x12 with flags bit 0x10)
    st.minLapSec = d[6] or 4
    st.rfSensPct = d[7] or 50
    st.maxLapSec = (d[8] or 0) + (d[10] or 0) * 256
    handleAck(d[9] or 0)
    st.minCrossCs = d[11] or 10
    local rawBeep = d[12] or 1
    st.beepMode = bit32.band(rawBeep, 0x03)
    if bit32.btest(rawBeep, 0x40) then
      st.beepSimple = bit32.btest(rawBeep, 0x10)
      st.hasRfSens = bit32.btest(rawBeep, 0x20)
    else
      st.beepSimple = false
      st.hasRfSens = true
    end
    st.trackRuleScopeResp = d[13] or 0
    st.trackOvMask = d[14] or 0
    local tCnt = math.min(6, d[15] or 0)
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
          hasOv = bit32.btest(tfl, 0x08),
          pos1 = bit32.rshift(tfl, 4),
          batt = d[tb + 2] or 255,
          label = lbl,
        }
      end
    end
    if not st.trackEdgeFlash then
      st.trackTimers = tList
    end
    if (st.trackRuleScope or 0) > 0 then
      local foundSc = false
      for _, tm in ipairs(tList) do
        if tm.tid == st.trackRuleScope and tm.onTrack then foundSc = true; break end
      end
      if not foundSc then st.trackRuleScope = 0 end
    end
    hasEverConnected = true
    lastServerTick = getTime()
    return
  end
  if bit32.btest(fl, 0x20) then
    -- Open Qualifier Director Flight Queue frame (Page 0x12 with flags bit 0x20; bit 0x08 = wide 16-char 2-row mode)
    st.queueSeen = true
    local respOff = bit32.band(d[6] or 0, 0x7F)
    local wide = bit32.btest(fl, 0x08)
    st.queueQueued = d[7] or 0
    local prevQTot = st.queueTotal or 0
    st.queueTotal = d[8] or 0
    handleAck(d[9] or 0)
    if st.queueTotal ~= prevQTot or not st.queueCache then
      st.queueCache = {}
      if (st.queueScroll or 0) > math.max(0, st.queueTotal - 5) then
        st.queueScroll = math.max(0, st.queueTotal - 5)
      end
    end
    local cnt, stp, nL = wide and 2 or 4, wide and 22 or 11, wide and 16 or 6
    for i = 1, cnt do
      local base = 11 + (i - 1) * stp
      local nm = readAscii(d, base, nL)
      local bc = d[base + nL] or 0
      local slot = d[base + nL + 1] or 0
      local qState = d[base + nL + 2] or 0
      local heatNum = d[base + nL + 3] or 0
      local packs = d[base + nL + 4] or 0
      local ch = (bc > 0) and decodeBandChReady(bc) or "--"
      if slot > 0 and nm ~= "" and nm ~= "---" then
        local ex = st.queueCache[respOff + i - 1]
        local isFull = wide or (ex and ex.slot == slot and ex.full) or false
        if not wide and ex and ex.slot == slot and ex.full then nm = ex.name end
        st.queueCache[respOff + i - 1] = {
          slot = slot, name = nm, full = isFull, ch = ch, qState = qState, heatNum = heatNum, packs = packs,
        }
        if not st.pilotSlots then st.pilotSlots = {} end
        st.pilotSlots[string.sub(nm, 1, 6)] = slot
      end
    end
    hasEverConnected = true
    lastServerTick = getTime()
    if tab == 6 and st.queueTotal > 0 then
      local sc = st.queueScroll or 0
      local lastVis = math.min(st.queueTotal - 1, sc + 4)
      local needMore = false
      for i = sc, lastVis do
        if not st.queueCache[i] then needMore = true; break end
      end
      if not needMore then
        local nextStart = (math.floor(lastVis / 4) + 1) * 4
        if nextStart < st.queueTotal and not st.queueCache[nextStart] then needMore = true end
      end
      if needMore then lastPollTick = 0 end
    end
    return
  end
  if bit32.btest(fl, 0x40) then
    -- Race Roster frame (Page 0x12 with flags bit 0x40)
    st.rosterSeen = true
    local respOff = bit32.band(d[6] or 0, 0x7F)
    st.rosterCheckedIn = d[7] or 0
    local prevRTot = st.rosterTotal or 0
    st.rosterTotal = d[8] or 0
    handleAck(d[9] or 0)
    if st.rosterTotal ~= prevRTot or not st.rosterCache then
      st.rosterCache = {}
      if (st.rosterScroll or 0) > math.max(0, st.rosterTotal - 4) then
        st.rosterScroll = math.max(0, st.rosterTotal - 4)
      end
    end
    for i = 1, 4 do
      local base = 11 + (i - 1) * 11
      local nm = readAscii(d, base, 6)
      local bc = d[base + 6] or 0
      local slot = d[base + 7] or 0
      local rawAtt = d[base + 8] or 0
      local att = bit32.band(rawAtt, 0x0F)
      local locked = bit32.btest(rawAtt, 0x80)
      local seated = bit32.btest(rawAtt, 0x40)
      local ch = (att > 0 and bc > 0) and decodeBandChReady(bc) or "--"
      if slot > 0 and nm ~= "" and nm ~= "---" then
        st.rosterCache[respOff + i - 1] = { slot = slot, name = nm, att = att, checkedIn = (att > 0), locked = locked, seated = seated, ch = ch }
        if not st.pilotSlots then st.pilotSlots = {} end
        st.pilotSlots[string.sub(nm, 1, 6)] = slot
      end
    end
    hasEverConnected = true
    lastServerTick = getTime()
    if tab == 5 and st.rosterTotal > 0 then
      local sc = st.rosterScroll or 0
      local lastVis = math.min(st.rosterTotal - 1, sc + 4)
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
  st.hasPrevHeat = bit32.btest(fl, 0x01)
  st.hasNextHeat = bit32.btest(fl, 0x02)
  st.heatIdx = d[6] or 0
  local prevTot = st.heatTotal or 0
  st.heatTotal = d[7] or 0
  if st.heatTotal ~= prevTot or not st.heatCache then
    st.heatCache = {}
    if (st.heatScroll or 0) > math.max(0, st.heatTotal - 4) then
      st.heatScroll = math.max(0, st.heatTotal - 4)
    end
  end
  if not st.heatScrollInit and st.heatIdx > 0 and st.heatTotal > 0 then
    st.heatScrollInit = true
    st.heatScroll = math.max(0, math.min(math.max(0, st.heatTotal - 4), st.heatIdx - 2))
  end
  handleAck(d[9] or 0)
  if bit32.btest(fl, 0x80) then
    local respStart = d[8] or 0
    local stNibbles = d[10] or 0
    for slot = 0, 1 do
      local absIdx = respStart + slot
      if absIdx < st.heatTotal then
        local stCode = (slot == 0) and bit32.band(stNibbles, 0x0F) or bit32.rshift(stNibbles, 4)
        local lbl = readAscii(d, 11 + slot * 6, 6)
        local seats = {}
        local seatBase = 23 + slot * 16
        for i = 1, 4 do
          local b = seatBase + (i - 1) * 4
          local ch, rdy = decodeBandChReady(d[b] or 0)
          seats[i] = { ch = ch, ready = rdy, name = readAscii(d, b + 1, 3) }
        end
        st.heatCache[absIdx] = {
          idx1 = absIdx + 1,
          stCode = stCode,
          lbl = (lbl ~= "---" and lbl ~= "") and lbl or ("H" .. tostring(absIdx + 1)),
          seats = seats,
        }
      end
    end
  else
    st.curShort = readAscii(d, 11, 6)
    st.nxtShort = readAscii(d, 17, 6)
    for i = 1, 4 do
      local b1 = 23 + (i - 1) * 4
      st.curPrev[i].ch = decodeBandChReady(d[b1] or 0)
      st.curPrev[i].name = readAscii(d, b1 + 1, 3)
      local b2 = 39 + (i - 1) * 4
      st.nxtPrev[i].ch = decodeBandChReady(d[b2] or 0)
      st.nxtPrev[i].name = readAscii(d, b2 + 1, 3)
    end
  end
  hasEverConnected = true
  lastServerTick = getTime()
end

local function parseMarshalRssiPage(d)
  if #d < 56 then return end
  hasEverConnected = true
  local sf = d[5] or 0
  local rSeat = bit32.band(sf, 0x03) + 1
  local r = st.rssi
  r.seat = rSeat
  r.zoom = bit32.band(bit32.rshift(sf, 2), 0x01)
  r.hasSamples = bit32.btest(sf, 0x08)
  r.isLive = bit32.btest(sf, 0x10)
  r.confirmed = bit32.btest(sf, 0x40)
  if reviewHeatIdx ~= nil and st.heatCache and st.heatCache[reviewHeatIdx] then
    st.heatCache[reviewHeatIdx].stCode = r.confirmed and 5 or 4
  end
  handleAck(d[6] or 0)
  local rawEnter = d[7] or 36
  r.enterLvl = bit32.band(rawEnter, 0x3F)
  r.canPrev = bit32.btest(rawEnter, 0x80)
  r.canNext = bit32.btest(rawEnter, 0x40)
  local s = st.seats[rSeat]
  if s then
    s.fin = bit32.btest(sf, 0x20)
    s.laps = bit32.band(d[8] or 0, 0x7F)
    s.code = (d[9] or 0) + (d[10] or 0) * 256
  end
  local d11 = d[11] or 20
  r.spanSec = math.max(1, bit32.band(d11, 0x3F))
  r.nExtra = bit32.rshift(d11, 6) + (bit32.btest(d[8] or 0, 0x80) and 4 or 0)
  local ordByte = d[17] or 0x10
  r.firstOrd = bit32.band(ordByte, 0x0F)
  r.firstLap = math.max(1, bit32.rshift(ordByte, 4))

  local mList = {}
  local nextLap = r.firstLap
  for m = 0, 4 do
    local mb = d[12 + m] or 0
    local bin1 = bit32.band(mb, 0x3F)
    if bin1 >= 1 and bin1 <= 52 then
      local scr = bit32.btest(mb, 0x40)
      local isHS = bit32.btest(mb, 0x80)
      local lbl
      if scr then
        lbl = "X"
      elseif isHS then
        lbl = "HS"
      else
        lbl = "L" .. tostring(nextLap)
        nextLap = nextLap + 1
      end
      mList[#mList + 1] = {
        bin = bin1,
        scratched = scr,
        isHS = isHS,
        ord = r.firstOrd + m,
        lbl = lbl,
      }
    end
  end
  r.markers = mList
  if r.chartActive then
    if #mList > 0 and not r.confirmed then
      st.syncRssiChart()
    elseif r.zoom == bit32.band(marshalZoom or 0, 1) then
      r.edgeSeek = nil
      r.chartOrd = -1
    end
  end

  local bins = r.bins
  for g = 0, 12 do
    local base = 18 + g * 3
    local b0 = d[base] or 0
    local b1 = d[base + 1] or 0
    local b2 = d[base + 2] or 0
    local idx = g * 4
    bins[idx + 1] = bit32.band(b0, 0x3F)
    bins[idx + 2] = bit32.bor(bit32.rshift(b0, 6), bit32.lshift(bit32.band(b1, 0x0F), 2))
    bins[idx + 3] = bit32.bor(bit32.rshift(b1, 4), bit32.lshift(bit32.band(b2, 0x03), 4))
    bins[idx + 4] = bit32.rshift(b2, 2)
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
    pendIpSet = (bpTxRetry ~= nil and bpTxRetry.cmd == K.CMD_BP_SET_SERVER_IP)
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
    wifiMgr.bpMdns = string.format("slaprf-link-%02x%02x.local", d[47] or 0, d[48] or 0)
  end
  if wifiMgr.open and wifiMgr.joinPhase == 1 then
    if bpWifiState == 3 and (now - (wifiMgr.joinStartTick or 0)) >= 150 then
      local failSsid = (wifiMgr.joinSsid ~= "" and wifiMgr.joinSsid) or (wifiMgr.selSsid ~= "" and wifiMgr.selSsid) or "Wi-Fi"
      wifiMgr.joinPhase = 0
      wifiMgr.autoClose = false
      wifiMgr.connectedUntilTick = 0
      _P.logEvent("RD", "WIFI_FAIL ssid=" .. failSsid .. " st=" .. tostring(bpWifiState))
      showErrorModal("CONNECTION FAILED", "Could not join " .. clipStr(failSsid, 14) .. " - check password", 2)
    elseif bpWifiState == 1 and (now - (wifiMgr.joinStartTick or 0)) >= 120 then
      wifiMgr.joinPhase = 2
      wifiMgr.connectedUntilTick = now + 600
      _P.logEvent("RD", "WIFI_OK ssid=" .. tostring(bpSsid) .. " ip=" .. tostring(bpIp))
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
  if kbMode == "wifi_pass" then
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
      _P.logEvent("RD", "WIFI_JOIN 0x0B ssid=" .. ssid .. " plen=" .. tostring(#pass))
      sendBpCmd(0x0B, #ssid, useSaved, nil, ssid .. pass)
    elseif #ssid > 0 then
      _P.logEvent("RD", "WIFI_JOIN 0x04+0x05 ssid=" .. ssid .. " plen=" .. tostring(#pass))
      sendBpCmd(K.CMD_BP_WIFI_SET_SSID, 0, 0, nil, ssid, function()
        sendBpCmd(K.CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass, nil, true)
      end)
    else
      _P.logEvent("RD", "WIFI_JOIN 0x05 plen=" .. tostring(#pass))
      sendBpCmd(K.CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass)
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
      sendBpCmd(K.CMD_BP_WIFI_SET_SSID, 0, 0, nil, ssid, function()
        sendBpCmd(K.CMD_BP_WIFI_JOIN_MAN, 0, 0, nil, pass, nil, true)
      end)
    else
      sendBpCmd(K.CMD_BP_WIFI_JOIN_MAN, 0, 0, nil, pass)
    end
  elseif kbMode == "server_ip" then
    kbMode = nil
    focusIdx = IS_COLOR and 0 or 1
    if trimmed == "" or string.lower(trimmed) == "auto" then
      bpServerIp = ""
      bpFlags = bit32.band(bpFlags, 0xDF)
      sendBpCmd(K.CMD_BP_SET_SERVER_IP, 1, 0, "Auto LAN discovery enabled", "")
    else
      bpServerIp = string.match(trimmed, "^([^:]+)") or trimmed
      bpFlags = bit32.bor(bpFlags, 0x20)
      sendBpCmd(K.CMD_BP_SET_SERVER_IP, 0, 0, "Target -> " .. clipStr(trimmed, 18), trimmed)
    end
  elseif kbMode == "server_auth" then
    kbMode = nil
    focusIdx = IS_COLOR and 0 or 1
    if trimmed == "" then
      sendBpCmd(K.CMD_BP_SET_AUTH, 1, 0, "Cleared server login", "")
    else
      sendBpCmd(K.CMD_BP_SET_AUTH, 0, 0, "Authenticating with SlapRF...", trimmed)
    end
  elseif kbMode == "roster_filter" then
    st.rosterFilter = trimmed
    st.rosterCache = {}
    st.rosterScroll = 0
    rosterEditSlot = nil
    kbMode = nil
    focusIdx = 0
    st.rosterReturnTarget = "ROSTER_FILTER"
    listActive = "roster"
    listEnterFocus = true
    sendCmd(K.CMD_RACE_ROSTER_FILTER, st.rosterScope or 0, 0, trimmed ~= "" and ("Filter: " .. clipStr(trimmed, 12)) or "Cleared Filter", true, trimmed)
    lastPollTick = 0
  elseif kbMode == "roster_add" then
    kbMode = nil
    focusIdx = 0
    rosterEditSlot = nil
    if trimmed ~= "" then
      st.rosterFilter = ""
      st.rosterCache = {}
      st.rosterScroll = 0
      st.rosterReturnTarget = "ROSTER_ADD_PILOT"
      listActive = "roster"
      listEnterFocus = true
      sendCmd(K.CMD_RACE_ADD_PILOT, 0, 0, "Added " .. clipStr(trimmed, 12), false, trimmed)
      lastPollTick = 0
    end
  elseif kbMode == "queue_filter" then
    st.queueFilter = trimmed
    st.queueCache = {}
    st.queueScroll = 0
    queueEditSlot = nil
    kbMode = nil
    focusIdx = 0
    st.queueReturnTarget = "QUEUE_FILTER"
    listActive = "queue"
    listEnterFocus = true
    sendCmd(K.CMD_RACE_QUEUE_ACT, st.queueScope or 0, 5, trimmed ~= "" and ("Filter: " .. clipStr(trimmed, 12)) or "Cleared Filter", true, trimmed)
    lastPollTick = 0
  elseif kbMode == "queue_add" then
    kbMode = nil
    focusIdx = 0
    queueEditSlot = nil
    if trimmed ~= "" then
      st.queueFilter = ""
      st.queueCache = {}
      st.queueScroll = 0
      listActive = "queue"
      listEnterFocus = true
      sendCmd(K.CMD_RACE_QUEUE_ACT, 0, 6, "Queued " .. clipStr(trimmed, 12), false, trimmed)
      lastPollTick = 0
    end
  elseif kbMode == "filter" then
    wiz.claimFilter = trimmed
    wiz.claimCache = {}
    wiz.claimScroll = 0
    claimOffset = 0
    kbMode = nil
    focusIdx = 0
    sendCmd(0x4D, 0, 0, trimmed ~= "" and ("Filter: " .. clipStr(trimmed, 12)) or "Cleared Filter", true, trimmed)
    lastPollTick = 0
  elseif kbMode == "new_race_oq" or kbMode == "new_race_de" then
    local tplCode = (kbMode == "new_race_de") and 1 or 0
    local evName = trimmed ~= "" and trimmed or (tplCode == 1 and "Club Bracket" or "Open Qualifier")
    kbMode = nil
    wiz.rowCache = {}
    wizStep = 2
    wiz.pickingPilot = false
    focusIdx = IS_COLOR and 0 or 1
    sendCmd(K.CMD_DIR_CREATE_RACE, tplCode, 0, "Created " .. clipStr(evName, 14), true, evName)
    lastPollTick = 0
  elseif kbMode == "callsign" then
    if trimmed == "" then
      showErrorModal("EMPTY CALLSIGN", "Type at least 1 character", 1)
      return
    end
    local fromSignIn = wiz.pickingPilot
    kbMode = nil
    wiz.pickingPilot = false
    wiz.flyingDir = true
    wiz.myName = clipStr(trimmed, 7)
    wiz.mySlot = 99
    wiz.rowCache = {}
    wizStep = fromSignIn and 1 or 2
    listActive = nil
    focusIdx = IS_COLOR and 0 or 1
    sendCmd(K.CMD_PILOT_CREATE, 0, 0x12, "Paired: " .. clipStr(trimmed, 10), true, trimmed)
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
    if wasStartup then
      onboardingChecked = true
      openWizard(1, false)
    else
      focusIdx = 0
      lastPollTick = 0
      uiDirty = true
    end
    return
  end
  if not editPass and not r.secured then
    wifiMgr.autoClose = true
    wifiMgr.joinPhase = 1
    wifiMgr.joinStartTick = getTime()
    wifiMgr.joinSsid = r.ssid
    wifiMgr.connectedUntilTick = 0
    sendBpCmd(K.CMD_BP_WIFI_JOIN_IDX, absIdx, 2, nil, r.ssid)
  elseif not editPass and r.saved then
    wifiMgr.autoClose = true
    wifiMgr.joinPhase = 1
    wifiMgr.joinStartTick = getTime()
    wifiMgr.joinSsid = r.ssid
    wifiMgr.connectedUntilTick = 0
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

local function parseStatsPage(d)
  if #d < 54 then return end
  if (d[6] or 0) == 0xFC then return end
  st.statCount = math.min(4, d[5] or 0)
  local rawCut = d[6] or 0
  st.cutline = bit32.band(rawCut, 0x7F)
  st.isQualCut = bit32.btest(rawCut, 0x80)
  handleAck(d[9] or 0)
  local prevTot = st.statTotal or 0
  st.statTotal = d[10] or 0
  if not st.statCache or st.statTotal ~= prevTot then st.statCache, st.statFull = {}, {} end
  st.statFull = st.statFull or {}
  if not st.stats then st.stats = { {}, {}, {}, {} } end
  local cB0, cB1 = d[55] or 0, d[56] or 0
  for i = 1, 4 do
    local base = 11 + (i - 1) * 11
    local rf = d[base] or 0
    local isMe = bit32.btest(rf, 0x80)
    local rk = bit32.band(rf, 0x7F)
    local nm = st.statFull[rk] or readAscii(d, base + 1, 6)
    local mCs = (d[base + 7] or 0) + (d[base + 8] or 0) * 256
    local pCs = (d[base + 9] or 0) + (d[base + 10] or 0) * 256
    local cb = (i <= 2) and cB0 or cB1
    local colIdx = ((i % 2) == 1) and bit32.band(cb, 0x0F) or bit32.rshift(cb, 4)
    st.stats[i] = { isMe = isMe, rank = rk, name = nm, metricCs = mCs, pbCs = pCs, colIdx = colIdx }
    if i <= st.statCount and rk > 0 then
      st.statCache[rk - 1] = st.stats[i]
    end
  end
  hasEverConnected = true
  lastServerTick = getTime()
end

local function pollTelemetry()
  if not crossfireTelemetryPop then return end
  local now = getTime()
  wifiMgr.hideClk = (wizMode or tab ~= 1)
  local _cBase = tonumber(st.clockAnchorSec or st.clockSec or 0)
  local _cElap = (bit32.btest(st.flags or 0, 0x02) and st.clockAnchorTick) and math.max(0, (now - st.clockAnchorTick) / 100.0) or 0
  local _estSec = bit32.btest(st.flags or 0, 0x04) and math.max(0, _cBase - _cElap) or (_cBase + _cElap)
  wifiMgr.estClk = math.floor(_estSec * 10 + 0.5)
  for _ = 1, 8 do
    local cmd, d = crossfireTelemetryPop()
    if cmd == nil then break end
    if cmd == CRSF_WRITE and d and d[1] == RADIO_ADDR and d[2] == BP_ADDR and d[3] == 0x53 then
      local _preDirty = uiDirty
      local _chg = _P.frameChanged(wifiMgr, d)
      uiDirty = true
      if d[4] == K.PAGE_RACE_RUN then parseRunPage(d)
      elseif d[4] == K.PAGE_RACE_HEATS then parseHeatsPage(d)
      elseif d[4] == K.PAGE_RACE_HEAT_FULL then parseHeatFullPage(d)
      elseif d[4] == K.PAGE_RACE_STATS then parseStatsPage(d)
      elseif d[4] == 0x21 and #d >= 54 then
        handleAck(d[8] or 0); st.statFull = st.statFull or {}
        for i = 1, math.min(4, d[6] or 0) do
          local b = 9 + (i - 1) * 12; local rk, nm = bit32.band(d[b] or 0, 0x7F), readAscii(d, b + 1, 11)
          if rk > 0 and nm ~= "" and nm ~= "---" then
            st.statFull[rk] = nm
            if st.statCache and st.statCache[rk - 1] then st.statCache[rk - 1].name = nm end
            if st.stats then for j = 1, 4 do if st.stats[j] and st.stats[j].rank == rk then st.stats[j].name = nm end end end
          end
        end
        hasEverConnected = true; lastServerTick = now
        if st.statListRepaint then st.statListRepaint() end
      elseif d[4] == K.PAGE_MARSHAL_RSSI then parseMarshalRssiPage(d)
      elseif d[4] == K.PAGE_DIR_SESSIONS then parseDirSessionsPage(d)
      elseif d[4] == K.PAGE_CLAIM_UID then parseClaimPage(d)
      elseif d[4] == 0x15 and #d >= 37 and (d[6] or 0) == 0xFE then
        local fl = d[5] or 0
        handleAck(d[7] or 0)
        wiz.authOn = bit32.btest(fl, 0x08)
        if bit32.btest(fl, 0x01) then
          wiz.elrsGogglesUid = string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[26] or 0, d[27] or 0, d[28] or 0, d[29] or 0, d[30] or 0, d[31] or 0)
        else
          wiz.elrsGogglesUid = ""
        end
        if bit32.btest(fl, 0x02) then
          wiz.elrsRadioUid = string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[32] or 0, d[33] or 0, d[34] or 0, d[35] or 0, d[36] or 0, d[37] or 0)
        else
          wiz.elrsRadioUid = ""
        end
        hasEverConnected = true
        lastServerTick = now
      elseif d[4] == K.PAGE_ERROR then parseErrorPage(d)
      elseif d[4] == _P.PAGE_ADMIN_NOTICE then
        _chg = true; hasEverConnected = true; lastServerTick = now
        _P.handleAdminNotice(d, {
          readAscii = readAscii, onAck = handleAck,
          sendAck = function(cmd, a0) pushCRSF(0, cmd, a0, 0) end,
          onToast = setToast, onModal = showErrorModal,
          onLogout = function(m)
            tab = 0; setToast(m, 220)
            if unifiedMode then switchViewReq = "BACK_TO_PROFILE" else openWizard(1, false) end
            uiDirty = true
          end,
        })
      elseif d[4] == K.PAGE_LIVE_SIGNALS then
        if st.sigMod and st.sig then
          local _, sigChromeChg = st.sigMod.parseFrame(st.sig, d, handleAck)
          hasEverConnected = true
          lastServerTick = now
          if not sigChromeChg and tab == 8 and not isOfflineOverlayActive(now) and not modal and not errModal then
            _chg = false
          end
        end
      elseif d[4] == K.PAGE_BP_WIFI then parseWifiScanPage(d, now)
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
      elseif d[4] == K.PAGE_BP_LINK and #d >= 10 then parseBpLinkPage(d, now)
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
      _P.logEvent("RD", "LINK_LOST bpSt=" .. tostring(bpWifiState) .. " ip=" .. tostring(bpIp))
      if playTone then playTone(300, 160, 0) end
    else
      focusIdx = IS_COLOR and 0 or 1
      _P.logEvent("RD", "LINK_OK ip=" .. tostring(bpIp))
      setToast("Reconnected to SlapRF", 130)
      if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate server-side ephemeral UI state and clear stale caches after reconnect/server restart.
      st.heatCache = {}
      st.rosterCache = {}
      st.queueCache = {}
      st.runSeen = false
      st.rosterSeen = false
      st.queueSeen = false
      st.trackTimers = nil
      st.clockAnchorTick = nil
      wiz.rowCache = {}
      wiz.claimCache = {}
      if tab == 2 and reviewHeatIdx ~= nil then
        sendCmd(K.CMD_RACE_REVIEW_ACT, reviewHeatIdx + 1, 0, "", true)
      elseif tab == 5 and ((st.rosterScope or 0) ~= 0 or (st.rosterFilter or "") ~= "") then
        sendCmd(K.CMD_RACE_ROSTER_FILTER, st.rosterScope or 0, 0, "", true, st.rosterFilter or "")
      elseif tab == 6 and ((st.queueScope or 0) ~= 0 or (st.queueFilter or "") ~= "") then
        sendCmd(K.CMD_RACE_QUEUE_ACT, st.queueScope or 0, 5, "", true, st.queueFilter or "")
      end
      lastPollTick = 0
    end
  end

  local armedNow = isQuadArmed()
  if armedNow ~= lastArmedState then
    lastArmedState = armedNow
    uiDirty = true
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
      if wasStartup then onboardingChecked = true; openWizard(1, false) end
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
          pushCRSF(0, K.CMD_POLL, K.PAGE_BP_LINK, 0)
        else
          pushCRSF(0, K.CMD_POLL, K.PAGE_BP_WIFI, bit32.band(wifiMgr.offset, 0x1F))
        end
      end
      return
    end
  end

  if bpWifiState == 2 then
    if (now - lastPollTick) >= 35 then
      lastPollTick = now
      pushCRSF(0, K.CMD_POLL, K.PAGE_BP_LINK, 0)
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
  local isSigTab = (not wizMode) and (not wifiMgr.open) and (tab == 8)
  local fastHydrate = (not fastScan) and st.needsFastHydrate()
  local pollPeriod = kbMode and 90 or (isSigTab and 10 or (fastHydrate and ((tab == 0) and 8 or 6) or (fastScan and 35 or 35)))
  if (now - lastPollTick) >= pollPeriod then
    lastPollTick = now
    if fastScan then
      wifiMgr.offAlt = 1 - (wifiMgr.offAlt or 0)
      if wifiMgr.offAlt == 1 then
        pushCRSF(0, K.CMD_POLL, K.PAGE_BP_LINK, 0)
        return
      end
    end
    local pid, poff = activePollTarget()
    local sendOff = composePollOffset(poff, now, fastScan)
    if isSigTab then
      st.sigHb = 1 - (st.sigHb or 0)
      local armBit = (pid ~= 0x1B and isQuadArmed()) and ARMED_OFFSET_BIT or 0
      sendOff = bit32.band(poff, 0x9F) + (st.sigHb == 1 and HB_OFFSET_BIT or 0) + armBit
    end
    pushCRSF(0, K.CMD_POLL, pid, sendOff)
  end
end

local function drawClockTabular(rightX, y, txt, col, prevTxt, bgCol, clearY, clearH)
  -- Fixed-width tabular digit slots so proportional MIDSIZE font never jitters horizontally.
  -- When prevTxt and bgCol are provided, repaints ONLY the changed character slot(s) (~2 LVGL ops)!
  local slots = { 15, 15, 7, 15, 15, 7, 15 } -- M M : S S . t
  local n = math.min(#txt, #slots)
  local x = rightX
  local partial = (prevTxt ~= nil and bgCol ~= nil and #prevTxt == #txt)
  for i = n, 1, -1 do
    local w = slots[i]
    local ch = string.sub(txt, i, i)
    if (not partial) or ch ~= string.sub(prevTxt, i, i) then
      if partial then
        lcd.drawFilledRectangle(x - w, clearY or y, w + 1, clearH or FH_MID, bgCol)
      end
      lcd.drawText(x - math.floor(w / 2), y, ch, col + CENTER + MIDSIZE)
    end
    x = x - w
  end
end

local function fmtClockLive(now)
  local base = st.clockAnchorSec or st.clockSec or 0
  local sec = base
  if bit32.btest(st.flags or 0, 0x02) and st.clockAnchorTick then
    local elapsed = math.max(0, (now - st.clockAnchorTick) / 100.0)
    if bit32.btest(st.flags or 0, 0x04) then
      sec = math.max(0, base - elapsed)
    else
      sec = base + elapsed
    end
  end
  if sec < 0 then sec = 0 end
  local tenths = math.floor(sec * 10 + 0.0001)
  local whole  = math.floor(tenths / 10)
  return string.format("%02d:%02d.%d", math.floor(whole / 60), whole % 60, tenths % 10)
end

local function seatTimeAndCol(s)
  if s.code == 0xFFFF then return "DNF", C_WARN end
  if s.code == 0xFFFE then return "DQ", C_WARN end
  if s.code == 0xFFFD then return "DNS", C_MUTED end
  if s.name == "---" then return "OPEN", C_MUTED end
  if st.phase == 1 and s.code == 0 then
    return s.ready and "READY" or "WAIT", (s.ready and C_GOOD or C_WARN)
  end
  if s.code == 0 then return "--", C_MUTED end
  local t = string.format("%.2fs", s.code / 100.0)
  if s.fin then return "FIN " .. t, C_GOOD end
  return t, C_TEXT
end

local function countReady()
  local rdy, tot = 0, 0
  for i = 1, 4 do
    if st.seats[i].name ~= "---" then
      tot = tot + 1
      if st.seats[i].ready then rdy = rdy + 1 end
    end
  end
  return rdy, tot
end

-- ===================== 480x272 COLOR TOUCH UI (SlapRF Matte Carbon + Volt) =====================
-- Fast STM32 rounded box: only 2 lv_canvas_draw_rect calls + direct-RAM lcd.drawPoint corner sculpting!
local function drawBox(x, y, w, h, bg, bord, r, outerBg) return _P.drawBox(x, y, w, h, bg, bord, r, outerBg, C_BG) end

local function btnTextFlags(fg, smallFont)
  if smallFont then return fg + CENTER + SMLSIZE end
  return fg + CENTER + BOLD
end

local function addBtn(x, y, w, h, lbl, bg, fg, bord, fn, bypass, hitKey, smallFont, radius, outerBg)
  local idx = #buttons + 1
  local rad = radius or (h < 34 and 5 or 8)
  local fh = smallFont and FH_SML or FH_STD
  local tx, ty, tfl = x + math.floor(w / 2), vcenter(y, h, fh), btnTextFlags(fg, smallFont)
  local defBord = bord or C_BORD_HI
  local function paint(foc)
    drawBox(x, y, w, h, bg, foc and C_ACCENT or defBord, rad, outerBg)
    lcd.drawText(tx, ty, lbl, tfl)
  end
  buttons[idx] = { x=x, y=y, w=w, h=h, label=lbl, target=hitKey or lbl, action=fn, bypass=bypass, repaint=paint }
  paint(focusIdx == idx)
end

local function drawSegmentedTabs(tabs, activeIdx, onSelect, x, w, targets, themes, widths, sy, sh, bypass)
  _P.drawSegmentedTabs(buttons, focusIdx, tabs, activeIdx, onSelect, x or 238, w or 234, {
    BG = C_BG, SURF = C_SURF, SURF3 = C_SURF3, BORDER = C_BORDER, BORD_HI = C_BORD_HI, ACCENT = C_ACCENT, TEXT = C_TEXT, TEXT2 = C_TEXT2, MUTED = C_MUTED,
  }, bypass, targets, themes, widths, sy, sh)
end

local drawChevron = _P.drawChevron

local function addNavBtn(x, y, w, h, lbl, chevDir, bg, fg, bord, fn, bypass, hitKey, smallFont, radius, outerBg, disabled)
  local rad = radius or (h < 34 and 5 or 8)
  local bBg = disabled and C_DIS_BG or bg
  local defBord = disabled and C_DIS_BORD or (bord or C_BORD_HI)
  local tFg = disabled and C_DIS_TEXT or fg
  local cy = y + math.floor(h / 2)
  local key = hitKey or lbl
  local sticky = (y >= 36)
  local function paint(foc)
    drawBox(x, y, w, h, bBg, (foc and ((not disabled) or sticky)) and C_ACCENT or defBord, rad, outerBg)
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
  if (not disabled) or sticky then
    local idx = #buttons + 1
    local isKept = sticky and (st.rssiKeepKey == key)
    if isKept then focusIdx = idx end
    buttons[idx] = {
      x=x, y=y, w=w, h=h, label=lbl, target=key,
      action = sticky and function()
        st.rssiKeepKey = key
        if not disabled and fn then fn() end
      end or fn,
      bypass=bypass, repaint=paint,
      keepFocus = sticky or nil,
      isDisabled = disabled and true or false,
      touchOnly = (disabled and not isKept) and true or nil,
    }
    if lbl == "" and chevDir < 0 and y < 36 then buttons[idx].isBack = true end
    paint(focusIdx == idx)
  else
    paint(false)
  end
end

local drawBtnIcon = _P.drawBtnIcon

local measureTextW = _P.measureTextW

local function addIconBtn(x, y, w, h, lbl, iconKind, iconCol, bg, fg, bord, fn, bypass, hitKey, smallFont, radius, outerBg)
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
  buttons[idx] = { x=x, y=y, w=w, h=h, label=lbl, target=hitKey or lbl, action=fn, bypass=bypass, repaint=paint }
  paint(focusIdx == idx)
end

local drawDotsText = _P.drawDotsText

local function drawPill(x, y, w, h, txt, fg, bg, bord, outerBg, tiny)
  _P.drawStadiumPill(x, y, w, h, txt, fg, bg, bord, outerBg or C_SURF, false, nil, nil)
end

local function drawDotsPill(x, y, w, h, baseTxt, phase, fg, bg, bord, outerBg)
  _P.drawStadiumPill(x, y, w, h, baseTxt, fg, bg, bord, outerBg or C_SURF, false, nil, phase)
end

local function addPillBtn(x, y, w, h, lbl, bg, fg, bord, fn, bypass, hitKey, outerBg, tiny, dotPhase)
  local idx = #buttons + 1
  local defBord = bord or C_BORD_HI
  local outBg = outerBg or C_SURF
  local function paint(foc)
    _P.drawStadiumPill(x, y, w, h, lbl, fg, bg, foc and C_ACCENT or defBord, outBg, foc, nil, dotPhase)
  end
  buttons[idx] = { x=x, y=y, w=w, h=h, label=lbl, target=hitKey or lbl, action=fn, bypass=bypass, repaint=(dotPhase == nil and paint or nil) }
  paint(focusIdx == idx)
end

local function drawColorMarshalRssiCard(target, cardH)
  local cx, cy, cw, ch = 8, 42, LCD_W - 16, cardH or 165
  drawBox(cx, cy, cw, ch, C_SURF, C_BORDER, 8)

  local r = st.rssi
  local selMk = findSelectedMarker()
  if selPeakOrd >= 0 and not selMk then selPeakOrd = -1 end
  local seatMatched = (r.seat == marshalSeat)
  local chartIdx, chartMk = 0, nil
  if r.chartActive then
    chartIdx, chartMk = st.syncRssiChart()
  end

  local tTxt, tCol = seatTimeAndCol(target)
  local lapStr = st.targetLaps > 0 and string.format("L%d/%d", target.laps, st.targetLaps) or ("L" .. tostring(target.laps))
  local hTxt = clipStr(target.heatLbl or "", 8)
  if addLapMode then
    lcd.drawText(cx + 10, vcenter(cy + 2, 19, FH_SML), "ADD MANUAL LAP  |  TAP OR NUDGE CURSOR", C_ACCENT + SMLSIZE)
  elseif selMk then
    lcd.drawText(cx + 10, vcenter(cy + 2, 19, FH_SML), string.format("EDIT %s  |  %s %s (%s)", selMk.lbl, hTxt, target.ch, lapStr), C_ACCENT + SMLSIZE)
  elseif r.chartActive then
    local cHdr = chartMk
      and string.format("CROSSING %s (%d/%d)  |  %s (%s)", chartMk.lbl, chartIdx, #r.markers, target.ch, lapStr)
      or  "CHART ACTIVE  |  ROLL WHEEL TO SCROLL"
    lcd.drawText(cx + 10, vcenter(cy + 2, 19, FH_SML), cHdr, C_ACCENT + SMLSIZE)
  else
    local leftTxt = (hTxt ~= "" and (hTxt .. "  |  ") or "") .. target.ch .. "  |  " .. lapStr
    lcd.drawText(cx + 10, vcenter(cy + 2, 19, FH_SML), leftTxt, C_TEXT + SMLSIZE)
    local tX = math.max(cx + 168, cx + 10 + _P.measureTextW(leftTxt, SMLSIZE, false) + 14)
    lcd.drawText(tX, vcenter(cy + 2, 19, FH_SML), tTxt, tCol + SMLSIZE)
  end

  local thrDbm = (r.enterLvl or 36) - 98
  local thrTxt = (r.canPrev or r.canNext)
    and string.format("THR %ddB  |  PG %d", thrDbm, (marshalZoom or 0) + 1)
    or  string.format("THR %ddB", thrDbm)
  lcd.drawText(cx + cw - 10, vcenter(cy + 2, 19, FH_SML), thrTxt, C_TEXT2 + RIGHT + SMLSIZE)

  -- Expanded Recessed Oscilloscope Viewport (137 px tall!)
  local gx, gy, gw, gh = cx + 8, cy + 22, cw - 16, ch - 28
  local chartBtnIdx = 0
  if (not r.chartActive) and (not addLapMode) and (selMk == nil) then
    chartBtnIdx = #buttons + 1
    if r.refocusChart or focusIdx == 0 then
      r.refocusChart = false
      st.rssiKeepKey = nil
      focusIdx = chartBtnIdx
    end
    buttons[chartBtnIdx] = {
      x = gx, y = gy, w = gw, h = gh,
      label = "RSSI CHART", target = "RSSI_CHART", bypass = true,
      wheelOnly = true,
      repaint = function(foc)
        _P.repaintBoxBorder(gx, gy, gw, gh, foc and C_ACCENT or C_BORDER, C_SURF)
        lcd.drawRectangle(gx + 1, gy + 1, gw - 2, gh - 2, foc and C_ACCENT or C_BG)
      end,
      action = function()
        if (not seatMatched) or (not r.hasSamples) then
          setToast(target.name == "---" and "Empty seat" or "Waiting for RSSI trace...", 110)
          r.refocusChart = true
          return
        end
        st.rssiKeepKey = nil
        r.chartActive = true
        r.edgeSeek = nil
        st.syncRssiChart()
        focusIdx = 0
        uiDirty = true
      end,
    }
  else
    r.refocusChart = false
  end
  local chartFoc = (chartBtnIdx > 0 and focusIdx == chartBtnIdx)
  drawBox(gx, gy, gw, gh, C_BG, chartFoc and C_ACCENT or ((addLapMode or r.chartActive) and C_ACC_BORD or C_BORDER), 6, C_SURF)
  if chartFoc then
    lcd.drawRectangle(gx + 1, gy + 1, gw - 2, gh - 2, C_ACCENT)
  end

  local plotX0 = gx + 6
  local plotW  = gw - 12
  local plotY0 = gy + 24 -- top 24 px cleanly reserved for peak pins & placement badge
  local plotH  = gh - 32 -- 81 px signal trace height

  local function levelToY(lvl)
    local cl = math.max(0, math.min(63, lvl or 0))
    return plotY0 + plotH - math.floor((cl * plotH) / 63)
  end
  local function binToX(bin1)
    return plotX0 + math.floor(((bin1 - 1) * plotW) / 51)
  end

  local pt = lcd.drawPoint
  local function drawPixelLine(x1, y1, x2, y2, col)
    if not pt then
      lcd.drawLine(x1, y1, x2, y2, SOLID, col)
      return
    end
    local dx = math.abs(x2 - x1)
    local dy = math.abs(y2 - y1)
    local sx = (x1 < x2) and 1 or -1
    local sy = (y1 < y2) and 1 or -1
    local err = dx - dy
    local x, y = x1, y1
    while true do
      pt(x, y, col)
      if x == x2 and y == y2 then break end
      local e2 = err * 2
      if e2 > -dy then err = err - dy; x = x + sx end
      if e2 < dx then err = err + dx; y = y + sy end
    end
  end

  -- Horizontal reference grid + dotted Enter Threshold line (0 LVGL ops via cached local drawPoint!)
  local midY = plotY0 + math.floor(plotH / 2)
  local thrY = levelToY(r.enterLvl)
  if pt then
    for px = plotX0, plotX0 + plotW, 4 do
      pt(px, midY, C_SURF2)
      pt(px + 1, midY, C_SURF2)
      pt(px, thrY, C_BORD_HI)
      pt(px + 1, thrY, C_BORD_HI)
    end
  else
    lcd.drawLine(plotX0, midY, plotX0 + plotW, midY, 0x55, C_SURF2)
    lcd.drawLine(plotX0, thrY, plotX0 + plotW, thrY, 0x55, C_BORD_HI)
  end

  local baseLineY = plotY0 + plotH

  if seatMatched and r.hasSamples then
    local bins = r.bins
    for i = 1, 51 do
      local x1 = binToX(i)
      local v1 = bins[i] or 5
      local y1 = levelToY(v1)
      local above1 = (v1 >= r.enterLvl)
      if pt and baseLineY - y1 > 3 then
        local fillCol = above1 and C_GOOD_BG or C_SURF
        for py = y1 + 2, baseLineY - 1, 2 do
          pt(x1, py, fillCol)
        end
      end
      local x2 = binToX(i + 1)
      local v2 = bins[i + 1] or 5
      local y2 = levelToY(v2)
      local lCol = (above1 or v2 >= r.enterLvl) and C_GOOD or C_TEXT2
      drawPixelLine(x1, y1, x2, y2, lCol)
    end
    local hasHBar = (r.canPrev or r.canNext) or ((r.nExtra or 0) > 0)
    lcd.drawText(gx + gw - 6, gy + gh - (hasHBar and 18 or 14), tostring(r.spanSec) .. "s", C_TEXT2 + RIGHT + SMLSIZE)
    if hasHBar then
      local nE = ((r.nExtra or 0) > 0) and r.nExtra or ((r.canPrev and r.canNext) and 2 or 1)
      local cI = math.max(0, math.min(nE, marshalZoom or 0))
      local sbY = gy + gh - 5
      local tw = math.max(24, math.floor(plotW * 40 / (40 + nE * 35)))
      lcd.drawFilledRectangle(plotX0, sbY, plotW, 3, C_SURF2)
      lcd.drawFilledRectangle(plotX0 + math.floor((plotW - tw) * cI / nE), sbY, tw, 3, C_BORD_HI)
    end
  elseif not addLapMode then
    lcd.drawText(gx + math.floor(gw / 2), vcenter(plotY0, plotH, FH_SML),
      target.name == "---" and "Empty seat" or "Waiting for heat 5.8 GHz RSSI trace...", C_MUTED + CENTER + SMLSIZE)
  end

  -- Interactive Crossing Peak Pins (lightweight 3-op pills + 0-op drawPoint stems)
  if seatMatched and r.hasSamples then
    local prevPinX = -100
    local stagger = 0
    for m = 1, #r.markers do
      local mk = r.markers[m]
      local px = binToX(mk.bin)
      local pw = mk.lbl == "HS" and 28 or 26
      local bx = math.max(gx + 3, math.min(gx + gw - pw - 3, px - math.floor(pw / 2)))
      if bx - prevPinX < pw + 2 then
        stagger = 1 - stagger
      else
        stagger = 0
      end
      prevPinX = bx
      local by = gy + 4 + stagger * 17
      local isSel = (selPeakOrd == mk.ord) or (r.chartActive and not r.confirmed and r.chartOrd == mk.ord)
      local stemCol = isSel and C_ACCENT or (mk.scratched and C_BORD_SEC or C_GOOD_BORD)
      if lcd.drawPoint then
        local step = isSel and 1 or 3
        for sy = by + 16, baseLineY, step do
          lcd.drawPoint(px, sy, stemCol)
          if isSel then lcd.drawPoint(px + 1, sy, stemCol) end
        end
      else
        lcd.drawLine(px, by + 16, px, baseLineY, isSel and SOLID or 0x55, stemCol)
      end
      local cxOrd = mk.ord
      local pLbl = mk.lbl
      local bg   = isSel and C_SURF3   or (mk.scratched and C_ACT_SEC  or C_GOOD_BG)
      local fg   = isSel and C_ACCENT  or (mk.scratched and C_WARN     or C_GOOD)
      local defBord = isSel and C_ACCENT or (mk.scratched and C_BORD_SEC or C_GOOD_BORD)
      if not r.confirmed then
        local pIdx = #buttons + 1
        buttons[pIdx] = {
          x = bx, y = by, w = pw, h = 16, label = pLbl, target = "PEAK_" .. tostring(m), bypass = true,
          touchOnly = true,
          action = function()
            addLapMode = false
            r.chartActive = false
            r.returnToChart = false
            st.rssiKeepKey = nil
            if selPeakOrd == cxOrd then selPeakOrd = -1 else selPeakOrd = cxOrd end
          end,
        }
      end
      lcd.drawFilledRectangle(bx, by, pw, 16, bg)
      lcd.drawRectangle(bx, by, pw, 16, defBord)
      lcd.drawText(bx + math.floor(pw / 2), vcenter(by, 16, FH_SML), pLbl, fg + CENTER + SMLSIZE)
    end
  end

  -- Manual Lap Placement Cursor (when in + ADD LAP mode)
  if addLapMode then
    local cxPos = binToX(addLapBin)
    lcd.drawLine(cxPos, gy + 20, cxPos, baseLineY, SOLID, C_ACCENT)
    lcd.drawLine(cxPos + 1, gy + 20, cxPos + 1, baseLineY, SOLID, C_ACCENT)
    if seatMatched and r.hasSamples and lcd.drawFilledCircle then
      lcd.drawFilledCircle(cxPos, levelToY(r.bins[addLapBin] or 5), 3, C_ACCENT)
    end
    local pw = 34
    local bx = math.max(gx + 3, math.min(gx + gw - pw - 3, cxPos - math.floor(pw / 2)))
    drawPill(bx, gy + 3, pw, 16, "+NEW", C_ACCENT, C_ACC_BG, C_ACC_BORD, C_BG, true)

    -- Tap anywhere on the RSSI waveform to position the manual lap cursor directly!
    local idx = #buttons + 1
    buttons[idx] = {
      x = gx, y = gy, w = gw, h = gh,
      label = "WAVEFORM", target = "RSSI_CANVAS", bypass = true,
      touchOnly = true,
      action = function(touch)
        if touch and touch.x then
          local nb = math.floor(((touch.x - plotX0) * 51) / plotW + 0.5) + 1
          addLapBin = math.max(1, math.min(52, nb))
        end
      end,
    }
  elseif seatMatched and r.hasSamples and not r.chartActive then
    buttons[#buttons + 1] = {
      x = gx, y = gy, w = gw, h = gh,
      label = "RSSI CHART", target = "RSSI_TAP_BG", bypass = true,
      touchOnly = true,
      action = function()
        if selPeakOrd >= 0 then
          selPeakOrd = -1
        else
          st.rssiKeepKey = nil
          r.chartActive = true
          r.edgeSeek = nil
          st.syncRssiChart()
          focusIdx = 0
        end
      end,
    }
  end
end

local function drawHomeTile(x, y, w, h, title, sub, badgeTxt, badgeCol, badgeBg, badgeBord, accentBar, isNav, fn, hitKey)
  local idx = #buttons + 1
  buttons[idx] = { x=x, y=y, w=w, h=h, label=title, target=hitKey or title, action=fn, bypass=true }
  local foc = (focusIdx == idx)
  drawBox(x, y, w, h, C_SURF, foc and C_ACCENT or (accentBar and C_BORD_HI or C_BORDER), 8)
  if accentBar then
    lcd.drawFilledRectangle(x + 6, y + 10, 3, h - 20, accentBar)
  end
  local tx = accentBar and (x + 16) or (x + 12)
  lcd.drawText(tx, y + 10, title, C_TEXT + BOLD)
  lcd.drawText(tx, y + 35, sub, C_MUTED + SMLSIZE)
  if badgeTxt and badgeTxt ~= "" then
    local bw = math.max(46, measureTextW(badgeTxt, SMLSIZE, true) + 16)
    local bx = x + w - bw - 10
    drawPill(bx, y + 9, bw, 21, badgeTxt, badgeCol or C_TEXT2, badgeBg or C_SURF2, badgeBord or C_BORD_HI, C_SURF)
  end
  if isNav then
    drawChevron(x + w - 15, y + h - 20, 1, 4, C_MUTED)
  end
end

local function keyboardMeta()
  if kbMode == "wifi_ssid" then
    return 32, "Hidden 2.4 GHz SSID", "2.4GHZ WI-FI", "Type 2.4 GHz network SSID...", "NEXT: PASS",
      "Saved to radio backpack (remembers up to 5 Wi-Fi networks)"
  elseif kbMode == "wifi_pass" or kbMode == "wifi_manual_pass" then
    return 48, "Wi-Fi: " .. clipStr(wifiMgr.selSsid, 15), "2.4GHZ WI-FI", "Type Wi-Fi password (blank = open)...", "JOIN WI-FI",
      "Saved to radio backpack (remembers up to 5 Wi-Fi networks)"
  elseif kbMode == "server_ip" then
    return 36, "SlapRF Server IP / Host", "MANUAL LINK", "e.g. 192.168.1.50 (blank = auto)...", "SAVE TARGET",
      "Use when router blocks mDNS/UDP  |  Blank resets auto-discovery"
  elseif kbMode == "server_auth" then
    return 44, "SlapRF Server Login", "HTTP 401 AUTH", "Type password or user:password...", "LOGIN",
      "Username defaults to admin if omitted  |  Saved in backpack EEPROM"
  elseif kbMode == "new_race_de" then
    return 24, "New Double Elim Bracket", "STEP 1 OF 2", "Type race event name...", "CREATE RACE",
      "Checks in roster pilots and generates Double Elimination bracket"
  elseif kbMode == "new_race_oq" then
    return 24, "New Open Qualifier", "STEP 1 OF 2", "Type qualifier event name...", "CREATE RACE",
      "Checks in roster pilots and opens flight-line Open Qualifier heats"
  else
    return 12, "Flying Director Callsign", "STEP 2 OF 2", "Type your pilot callsign...", "PAIR RADIO",
      "Pairs your radio for ELRS Goggles OSD, VTX push & arm lock"
  end
end

local function getNetCtx()
  if not wifiMgr._ctx then
    wifiMgr._ctx = {
      prim = _P, wifiMgr = wifiMgr,
      C = { BG=C_BG, SURF=C_SURF, SURF2=C_SURF2, SURF3=C_SURF3, ACT_SEC=C_ACT_SEC, BORDER=C_BORDER, BORD_HI=C_BORD_HI, BORD_SEC=C_BORD_SEC, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, ACC_BG=C_ACC_BG, ACC_BORD=C_ACC_BORD, GOOD=C_GOOD, GOOD_BG=C_GOOD_BG, GOOD_BORD=C_GOOD_BORD, WARN=C_WARN, WARN_BG=C_WARN_BG, BAD=C_BAD, BAD_BG=C_BAD_BG, BAD_BORD=C_BAD_BORD, DIS_BG=C_DIS_BG, DIS_BORD=C_DIS_BORD, DIS_TEXT=C_DIS_TEXT },
      drawBox = drawBox, drawPill = drawPill, drawDotsPill = drawDotsPill, clipStr = clipStr,
      addBtn = function(x,y,w,h,l,bg,fg,bd,fn,hk,sf,r,ob) addBtn(x,y,w,h,l,bg,fg,bd,fn,true,hk,sf,r,ob) end,
      addIconBtn = function(x,y,w,h,l,ik,ic,bg,fg,bd,fn,hk,sf,r,ob) addIconBtn(x,y,w,h,l,ik,ic,bg,fg,bd,fn,true,hk,sf,r,ob) end,
      addNavBtn = function(x,y,w,h,l,cd,bg,fg,bd,fn,hk,sf,r,ob,dis) addNavBtn(x,y,w,h,l,cd,bg,fg,bd,fn,true,hk,sf,r,ob,dis) end,
      addPillBtn = function(x,y,w,h,l,bg,fg,bd,fn,hk,ob,tn,dp) addPillBtn(x,y,w,h,l,bg,fg,bd,fn,true,hk,ob,tn,dp) end,
      CMD_BP_WIFI_SCAN = K.CMD_BP_WIFI_SCAN, CMD_BP_WIFI_FORGET = K.CMD_BP_WIFI_FORGET, CMD_BP_STOP_AP = K.CMD_BP_STOP_AP, CMD_BP_START_AP = K.CMD_BP_START_AP,
      appTitle = "SlapRF  |  Race Director", splashBadge = "RACE  |  DIRECTOR", splashPillW = 168,
      srvLabel = "3. SlapRF Race Server", discoverTitle = "CONNECTING TO SLAPRF RACE SERVER", discoverSub = "Auto-discovers via mDNS & UDP :5489, or set manual Server IP", discoverFooter = "Director Setup Wizard opens automatically on connect  |  RTN exits",
      getButtons = function() return buttons end,
      getFocus = function() return focusIdx end,
      setFocus = function(v) focusIdx = tonumber(v) or 0 end,
      getKb = function() return { mode=kbMode, text=kbText, layer=kbLayer } end,
      setKbText = function(v) kbText = v end,
      setKbLayer = function(v) kbLayer = v end,
      closeKb = function() kbMode = nil; focusIdx = 0 end,
      openKb = openKeyboard, submitKb = submitKeyboardInput,
      openWifi = openWifiManager, selectWifiRow = selectWifiRow, sendBpCmd = sendBpCmd,
      onWifiStartupDone = function() onboardingChecked = true; openWizard(1, false) end,
      triggerPoll = function() lastPollTick = 0; uiDirty = true end,
      getNet = function() return { bpWifiState=bpWifiState, bpIp=bpIp, bpSsid=bpSsid, bpMdns=wifiMgr.bpMdns or "", bpFlags=bpFlags, bpServerIp=bpServerIp, bpServerPort=bpServerPort, lastBpTick=lastBpTick, toastMsg=toastMsg, toastUntil=toastUntil, bootTick=bootTick, splashTicks=SPLASH_TICKS } end,
      getKbMeta = function(m)
        if m == "roster_filter" then
          return { maxLen=16, title="Search or Add Pilot", pill="ROSTER", placeholder="Type callsign letters...", submit="SEARCH", footer="Search race roster by callsign  |  Submit empty to show all" }
        elseif m == "roster_add" then
          return { maxLen=14, title="Add Pilot to Race", pill="ROSTER", placeholder="Type pilot callsign...", submit="ADD PILOT", footer="Creates pilot (or reuses existing match) & checks them in" }
        elseif m == "queue_filter" then
          return { maxLen=16, title="Search or Add to Queue", pill="QUEUE", placeholder="Type callsign letters...", submit="SEARCH", footer="Search flight queue by callsign  |  Submit empty to show all" }
        elseif m == "queue_add" then
          return { maxLen=14, title="Add & Queue Pilot", pill="QUEUE", placeholder="Type pilot callsign...", submit="ADD & QUEUE", footer="Adds or checks in pilot and immediately enqueues them" }
        elseif m == "filter" then
          return { maxLen=16, title="Search or Add Pilot", pill="SEARCH", placeholder="Type callsign letters...", submit="SEARCH", footer="Search pilot list by callsign  |  Submit empty to show all" }
        elseif m == "callsign" then
          return { maxLen=14, title="New Pilot Profile", pill="STEP 2 OF 2", placeholder="Type your callsign...", submit="CREATE & PAIR", footer="Creates pilot & pairs this radio automatically" }
        elseif m == "new_race_oq" then
          return { maxLen=24, title="New Open Qualifier", pill="STEP 1 OF 2", placeholder="Type race event name...", submit="CREATE RACE", footer="Creates race event & generates heats immediately" }
        elseif m == "new_race_de" then
          return { maxLen=24, title="New Club Bracket", pill="STEP 1 OF 2", placeholder="Type race event name...", submit="CREATE RACE", footer="Creates race event & generates heats immediately" }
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

local function selectDirectorRaceRow(r, activate)
  if not r or r.idx1 <= 0 then return end
  if r.dirLocked then
    showErrorModal("DIRECTOR LOCKED", "This race is already managed by a different pilot.", 2)
    return
  end
  wizMode = false
  wiz.fromMenu = false
  wiz.pickingPilot = false
  listActive = nil
  tab = 0
  focusIdx = IS_COLOR and 0 or 1
  local flags = (activate and 2 or 0) + (wiz.flyingDir and 0x80 or 0)
  sendCmd(K.CMD_DIR_SELECT_RACE, r.idx1, flags, (activate and "Activated " or "Selected ") .. clipStr(r.name, 14), true)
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
  focusIdx = IS_COLOR and 0 or 1
  sendCmd(K.CMD_PILOT_CLAIM, c.slot, 0x11, "Paired: " .. clipStr(c.name, 10), true)
  lastPollTick = 0
end

local function finishDirectorOnlyMode()
  wiz.flyingDir = false
  wiz.pickingPilot = false
  listActive = nil
  wiz.rowCache = {}
  wizStep = 2
  focusIdx = IS_COLOR and 0 or 1
  setToast("Directing without flying", 120)
  lastPollTick = 0
end

local function drawColorWizardScreen(now)
  if kbMode then
    drawColorKeyboardScreen(now)
    return
  end
  if wizStep == 2 then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
      if wiz.fromMenu then
        wizMode = false
        wiz.fromMenu = false
        tab = 0
        focusIdx = (savedMenuFocus and savedMenuFocus > 0) and savedMenuFocus or 0
      else
        wizStep = 1
        wiz.pickingPilot = false
        focusIdx = 0
      end
      lastPollTick = 0
    end, true, wiz.fromMenu and "WIZ_CLOSE" or "WIZ_BACK_1", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    lcd.drawText(50, vcenter(0, 36, FH_STD), wiz.fromMenu and "Races" or "Select race (3/3)", C_TEXT + BOLD)

    lcd.drawText(12, 41, "SELECT A RACE TO DIRECT", C_MUTED + SMLSIZE)
    local total = wiz.total or 0
    local sc = wiz.scroll or 0
    local maxSc = math.max(0, total - 3)
    if sc > maxSc then sc = maxSc; wiz.scroll = sc end
    local hasBar = (total > 3)
    local fullW = hasBar and 452 or (LCD_W - 16)
    wiz.rowFirstBtn = 0
    wiz.rowLastBtn = 0
    if total > 0 and focusIdx == 0 then focusIdx = #buttons + 1 end

    for s = 1, 3 do
      local absIdx = sc + s - 1
      local r = (wiz.rowCache and wiz.rowCache[absIdx]) or ((absIdx >= wiz.offset and absIdx < wiz.offset + 2) and wiz.rows[absIdx - wiz.offset + 1] or nil)
      local cy = 62 + (s - 1) * 60
      if r and r.idx1 > 0 and r.name ~= "" then
        local idx = #buttons + 1
        if wiz.rowFirstBtn == 0 then wiz.rowFirstBtn = idx end
        wiz.rowLastBtn = idx
        local rowObj = r
        local defBord = r.active and C_GOOD_BORD or (r.selected and C_BORD_HI or C_BORDER)
        local defBarCol = r.active and C_GOOD or (r.selected and C_BORD_HI or C_BORDER)
        buttons[idx] = {
          x = 8, y = cy, w = fullW, h = 54,
          label = r.name, target = "RACE_ROW_" .. tostring(s), bypass = true,
          isSessRow = true, rowPos = s,
          repaint = function(foc)
            _P.repaintBoxBorder(8, cy, fullW, 54, foc and C_BORD_HI or defBord, C_BG)
            lcd.drawFilledRectangle(14, cy + 10, 3, 34, r.active and C_GOOD or (foc and C_ACCENT or defBarCol))
          end,
          action = function()
            if rowObj.dirLocked then
              showErrorModal("DIRECTOR LOCKED", "This race is already managed by a different pilot.", 2)
              return
            end
            if (not rowObj.active) and (not rowObj.done) and (rowObj.paused or rowObj.generated) then
              local isPaused = (rowObj.paused == true)
              modal = {
                kind = "confirm",
                title = isPaused and "RESUME RACE?" or "START RACE?",
                badge = isPaused and "PAUSED" or "READY",
                line1 = clipStr(rowObj.name, 26),
                line2 = isPaused and "Resume this paused race now?" or "Start this race now?",
                sel = 1,
                items = {
                  { lbl = isPaused and "RESUME" or "START", icon = "play", fn = function() selectDirectorRaceRow(rowObj, true) end },
                  { lbl = isPaused and "KEEP PAUSED" or "OPEN ONLY", fn = function() selectDirectorRaceRow(rowObj, false) end },
                },
              }
              uiDirty = true
            else
              selectDirectorRaceRow(rowObj, false)
            end
          end,
        }
        local rowFoc = (focusIdx == idx)
        local bCol = rowFoc and C_BORD_HI or (r.active and C_GOOD_BORD or (r.selected and C_BORD_HI or C_BORDER))
        drawBox(8, cy, fullW, 54, r.selected and C_SURF2 or C_SURF, bCol, 8)
        local barCol = r.active and C_GOOD or (rowFoc and C_ACCENT or (r.selected and C_BORD_HI or C_BORDER))
        lcd.drawFilledRectangle(14, cy + 10, 3, 34, barCol)
        lcd.drawText(24, cy + 7, clipStr(r.name, 20), C_TEXT + BOLD)
        local sub = r.generated
          and string.format("%d heats  |  %d pilots", r.metric, r.pilots)
          or string.format("Draft (%d pilots)", r.pilots)
        lcd.drawText(24, cy + 30, sub, C_MUTED + SMLSIZE)

        local pTxt = r.dirLocked and "LOCKED" or (r.done and "DONE" or (r.active and "ACTIVE" or (r.paused and "PAUSED" or (r.selected and "SELECTED" or (r.generated and "READY" or "DRAFT")))))
        local pCol = r.dirLocked and C_BAD or (r.active and C_GOOD or (r.paused and C_SEM.PAUSE or (r.selected and C_ACCENT or C_TEXT2)))
        local pBg  = r.dirLocked and C_BAD_BG or (r.active and C_GOOD_BG or (r.paused and C_SEM.PAUSE_BG or (r.selected and C_ACC_BG or C_SURF2)))
        local pBrd = r.dirLocked and C_BAD_BORD or (r.active and C_GOOD_BORD or (r.paused and C_SEM.PAUSE_BORD or (r.selected and C_ACC_BORD or C_BORDER)))
        drawPill(8 + fullW - 88, cy + 16, 78, 22, pTxt, pCol, pBg, pBrd, r.selected and C_SURF2 or C_SURF)
      elseif absIdx < total then
        drawBox(8, cy, fullW, 54, C_SURF, C_BORDER, 8)
        lcd.drawText(18, vcenter(cy, 54, FH_SML), "Loading race...", C_MUTED + SMLSIZE)
      elseif s == 1 then
        drawBox(8, cy, fullW, 54, C_SURF, C_BORDER, 8)
        lcd.drawText(18, vcenter(cy, 54, FH_SML), "No races assigned to you. Enable Director in the SlapRF app.", C_MUTED + SMLSIZE)
      end
    end

    if hasBar then
      local bx, by, bw, bh = 467, 62, 4, 174
      lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
      local thumbH = math.max(22, math.floor((bh - 2) * 3 / total))
      local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * sc / math.max(1, maxSc))
      lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, C_BORD_HI)
    end

    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    local foot = total > 0
      and string.format("Showing %d-%d of %d races  |  Roll wheel to browse  |  ENTER selects", sc + 1, math.min(total, sc + 3), total)
      or "Enable Director on your pilot in the SlapRF app to manage a race"
    lcd.drawText(12, vcenter(248, 24, FH_SML), foot, C_MUTED + SMLSIZE)
  else
    if wiz.pickingPilot and wiz.mySlot > 0 then
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        wiz.pickingPilot = false
        listActive = nil
        focusIdx = 0
        lastPollTick = 0
      end, true, "WIZ_BACK_1", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Find or create my profile", C_TEXT + BOLD)
    else
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        wifiMgr.startup = true
        openWifiManager(true)
      end, true, "WIZ_BACK_WIFI", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Choose pilot profile (2/3)", C_TEXT + BOLD)
    end

    if wiz.mySlot > 0 and wiz.myName ~= "" and not wiz.pickingPilot then
      drawBox(8, 46, LCD_W - 16, 118, C_SURF, C_BORD_HI, 8)
      lcd.drawFilledRectangle(15, 58, 4, 94, C_GOOD)
      lcd.drawText(28, 56, "RADIO PAIRED  |  WELCOME BACK", C_MUTED + SMLSIZE)
      drawPill(LCD_W - 108, 54, 90, 22, "ELRS MATCH", C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_SURF)
      lcd.drawText(28, 86, "Sign in as " .. clipStr(wiz.myName, 14) .. "?", C_TEXT + BOLD)
      lcd.drawText(28, 120, "Pairs your radio profile - check-in happens when you pick a race", C_TEXT2 + SMLSIZE)

      if focusIdx == 0 then focusIdx = #buttons + 1 end
      addIconBtn(8, 178, 296, 54, "SIGN IN AS " .. string.upper(clipStr(wiz.myName, 9)), "check", C_GOOD, C_GOOD_BG, C_TEXT, C_GOOD_BORD, function()
        wiz.flyingDir = true
        wiz.rowCache = {}
        wizStep = 2
        focusIdx = 0
        lastPollTick = 0
      end, true, "DIR_KEEP_PILOT", true, 8)
      addIconBtn(312, 178, 160, 54, "NOT ME", "swap", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        wiz.pickingPilot = true
        wiz.claimCache = {}
        wiz.claimScroll = 0
        claimOffset = 0
        focusIdx = 0
        lastPollTick = 0
      end, true, "DIR_NOT_ME", true, 8)

      lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
      lcd.drawText(12, vcenter(248, 24, FH_SML), "Step 1: Confirm your pilot identity or switch pilot", C_MUTED + SMLSIZE)
      return
    end

    local flt = wiz.claimFilter or ""
    local fltW = (flt ~= "") and 276 or 326
    local fltIdx = #buttons + 1
    local fltDefBord = (flt ~= "") and C_ACC_BORD or C_BORDER
    buttons[fltIdx] = {
      x = 8, y = 41, w = fltW, h = 28,
      label = flt ~= "" and ("Search: " .. flt) or "Search or add pilot...", target = "CLAIM_FILTER", bypass = true,
      action = function() openKeyboard("filter", flt) end,
      repaint = function(foc) _P.repaintBoxBorder(8, 41, fltW, 28, foc and C_ACCENT or fltDefBord, C_BG) end,
    }
    drawBox(8, 41, fltW, 28, C_SURF, (focusIdx == fltIdx) and C_ACCENT or fltDefBord, 6)
    lcd.drawText(16, vcenter(41, 28, FH_SML), flt ~= "" and ("Search: " .. clipStr(flt, 16)) or "Search or add pilot...", (flt ~= "" and C_TEXT or C_MUTED) + SMLSIZE)
    if flt ~= "" then
      addBtn(290, 41, 44, 28, "CLR", C_SURF2, C_TEXT2, C_BORDER, function()
        wiz.claimFilter = ""
        wiz.claimCache = {}
        wiz.claimScroll = 0
        claimOffset = 0
        sendCmd(0x4D, 0, 0, "Cleared Filter", true, "")
        lastPollTick = 0
      end, true, "CLAIM_FILTER_CLR", true, 6)
    end
    addIconBtn(340, 41, 132, 28, "ADD PILOT", "plus", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
      openKeyboard("callsign", flt)
    end, true, "DIR_NEW_PILOT", true, 6)

    local total = wiz.claimTotal or 0
    local sc = wiz.claimScroll or 0
    local visLimit = 5
    wiz.claimVisLimit = visLimit
    local maxScroll = math.max(0, total - visLimit)
    if sc > maxScroll then sc = maxScroll; wiz.claimScroll = sc end
    local visCount = math.min(visLimit, math.max(0, total - sc))
    local listH = 148
    local hasBar = (total > visLimit)
    local rowW = hasBar and 452 or (LCD_W - 16)
    wiz.claimRowFirstBtn = 0
    wiz.claimRowLastBtn = 0

    if total == 0 then
      if listActive == "claim" then listActive = nil end
      drawBox(8, 74, LCD_W - 16, listH, C_SURF, C_BORDER, 7)
      lcd.drawText(240, 126, flt ~= "" and ('No match for "' .. clipStr(flt, 14) .. '" - tap + ADD PILOT') or "No unclaimed pilots - tap + ADD PILOT", C_MUTED + CENTER + SMLSIZE)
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
          x = 8, y = 74, w = rowW, h = listH,
          label = "PILOT LIST", target = "CLAIM_LIST", bypass = true,
          wheelOnly = true,
          action = function()
            listActive = "claim"
            listEnterFocus = true
          end,
          repaint = function(foc) _P.repaintBoxBorder(8, 74, rowW, listH, foc and C_ACCENT or C_BORDER, C_BG) end,
        }
        if listRefocus == "claim" then
          listRefocus = nil
          focusIdx = claimBoxIdx
        end
      elseif listRefocus == "claim" then
        listRefocus = nil
      end
      local boxFoc = (not inClaim) and (claimBoxIdx > 0) and (focusIdx == claimBoxIdx)
      drawBox(8, 74, rowW, listH, C_SURF, boxFoc and C_ACCENT or C_BORDER, 7)
      for i = 1, visCount do
        local absIdx = sc + i - 1
        local c = (wiz.claimCache and wiz.claimCache[absIdx]) or ((absIdx >= claimOffset and absIdx < claimOffset + wiz.claimCount) and wiz.claimList[absIdx - claimOffset + 1] or nil)
        local ry = 76 + (i - 1) * 29
        local rIdx = #buttons + 1
        if wiz.claimRowFirstBtn == 0 then wiz.claimRowFirstBtn = rIdx end
        wiz.claimRowLastBtn = rIdx
        local picked = c
        local rowTxt = c and clipStr(c.name, 22) or "Loading..."
        local rowFl = (c and C_TEXT or C_MUTED) + SMLSIZE
        local function paintClaimRow(foc, clearSurf)
          if foc or clearSurf then
            lcd.drawFilledRectangle(9, ry, rowW - 2, 29, foc and C_SURF2 or C_SURF)
          end
          if foc then lcd.drawFilledRectangle(12, ry + 5, 3, 18, C_ACCENT) end
          lcd.drawText(30, vcenter(ry + 1, 27, FH_SML), rowTxt, rowFl)
        end
        buttons[rIdx] = {
          x = 10, y = ry + 1, w = rowW - 4, h = 27,
          label = c and c.name or "Loading...", target = c and ("DIR_CLAIM_" .. tostring(c.slot)) or ("DIR_CLAIM_LOAD_" .. tostring(i)),
          bypass = true, isClaimRow = true, rowPos = i,
          touchOnly = not inClaim, inActiveList = inClaim,
          repaint = function(foc) paintClaimRow(foc, true) end,
          action = function()
            if picked then listActive = nil; selectFlyingDirectorPilot(picked) end
          end,
        }
        if inClaim and listEnterFocus and i == 1 then
          listEnterFocus = false
          focusIdx = rIdx
        end
        paintClaimRow(inClaim and (focusIdx == rIdx), false)
      end
      if hasBar then
        local bx, by, bw, bh = 467, 74, 4, listH
        lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
        local thumbH = math.max(20, math.floor((bh - 2) * visLimit / total))
        local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * sc / math.max(1, maxScroll))
        lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, inClaim and C_BORD_HI or C_BORDER)
      end
    end

    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    local foot = total > 0
      and string.format("Showing %d-%d of %d pilots  |  %s", sc + 1, sc + visCount, total, (listActive == "claim") and "ENTER select  |  RTN exit list" or "ENTER list to scroll")
      or "Step 2: Select your pilot slot if flying, or tap Director Only"
    lcd.drawText(12, vcenter(248, 24, FH_SML), foot, C_MUTED + SMLSIZE)
  end
end

local function resolvePilotSlot(nm, fallbackIdx)
  if nm and nm ~= "" and nm ~= "---" then
    local pfx = string.sub(nm, 1, 6)
    if st.pilotSlots and st.pilotSlots[pfx] then return st.pilotSlots[pfx] end
    if wiz.mySlot and wiz.mySlot > 0 and wiz.myName and wiz.myName ~= "" and string.sub(wiz.myName, 1, 6) == pfx then
      return wiz.mySlot
    end
  end
  return fallbackIdx or 1
end

local function fullSeatName(shortNm, heatIdx0, seatIdx)
  local nm = (shortNm and shortNm ~= "---") and shortNm or ""
  local ho = (heatIdx0 ~= nil and st.heatCache) and st.heatCache[heatIdx0] or nil
  local cn = ho and ho.seats and ho.seats[seatIdx] and ho.seats[seatIdx].name
  if cn and cn ~= "" and cn ~= "---" then
    if nm == "" or (#cn > #nm and string.sub(cn, 1, #nm) == nm) then
      return cn
    end
  end
  return nm ~= "" and nm or "---"
end

function st.openPilotActionsPage(cfg)
  if not cfg then return end
  st.pilotAct = cfg
  navTo(9)
  uiDirty = true
end

local function openRunPilotActions(seatIdx)
  local s = st.seats[seatIdx]
  if not s or not s.name or s.name == "---" or s.name == "" then return end
  local fullNm = fullSeatName(s.name, (st.heatIdx or 1) - 1, seatIdx)
  local nm = clipStr(fullNm, 12)
  local function toggleRuling(targetCode, marshalCode, lbl)
    local cur = st.seats[seatIdx]
    if cur then
      if targetCode == 1 then
        cur.fin = not cur.fin
        if cur.fin then cur.code = (cur.code >= 0xFFFD) and 0 or cur.code end
      else
        cur.code = (cur.code == targetCode) and 0 or targetCode
        if cur.code == targetCode then cur.fin = false end
      end
    end
    sendCmd(K.CMD_RACE_MARSHAL, seatIdx, marshalCode, lbl .. " " .. nm, false)
    lastPollTick = 0
  end
  st.openPilotActionsPage({
    context = "race_run",
    seatIdx = seatIdx,
    title = (fullNm ~= "---" and fullNm ~= "") and fullNm or ("Seat " .. tostring(seatIdx)),
    getChannel = function()
      local cur = st.seats[seatIdx]
      return (cur and cur.ch and cur.ch ~= "") and cur.ch or "--"
    end,
    getBadge = function()
      local cur = st.seats[seatIdx]
      return (cur and (cur.laps or 0) > 0) and (tostring(cur.laps) .. " L") or "PILOT"
    end,
    getColor = function()
      local cur = st.seats[seatIdx]
      return _P.pilotColor(resolvePilotSlot(cur and cur.name or fullNm, seatIdx))
    end,
    footerHint = "Pilot actions  |  Back or RTN returns to Run",
    rows = {
      {
        kind = "action",
        title = "Alert pilot",
        getSubtitle = function()
          return (getTime() < (st.buzzCooldownUntil or 0)) and "Alert sent..." or "Call to line & buzz"
        end,
        isCooling = function() return getTime() < (st.buzzCooldownUntil or 0) end,
        btnLabel = "Buzz",
        btnW = 76,
        target = "PILOT_BUZZ",
        action = function()
          local nowT = getTime()
          if nowT < (st.buzzCooldownUntil or 0) then return end
          st.buzzCooldownUntil = nowT + 250
          sendCmd(K.CMD_RACE_ALERT_VTX, 0, 0, "Buzzed " .. nm, false)
        end,
      },
      {
        kind = "action",
        title = "RSSI trace",
        subtitle = "Inspect or edit crossings",
        disabledSubtitle = "Available once heat starts",
        isDisabled = function() return (st.phase == 0 or st.phase == 1) end,
        icon = "signal",
        btnW = 54,
        target = "PILOT_RSSI",
        action = function()
          if st.phase == 0 or st.phase == 1 then return end
          local hi = math.max(0, (st.heatIdx or 1) - 1)
          reviewHeatIdx = hi
          reviewRssiOpen = true
          st.rssiReturnTab = 1
          marshalSeat = seatIdx
          marshalZoom = 0
          selPeakOrd = -1
          addLapMode = false
          st.resetRssiNav()
          st.rssi.confirmed = (st.phase == 6)
          st.reviewSummary.confirmed = (st.phase == 6)
          st.reviewSummary.label = (st.label and st.label ~= "" and st.label ~= "---") and st.label or ("H" .. tostring(hi + 1))
          sendCmd(K.CMD_RACE_REVIEW_ACT, hi + 1, 0, "", true)
          navTo(2)
        end,
      },
      {
        kind = "segment",
        title = "Heat status",
        subtitle = "Override heat finish",
        segW = 44,
        segments = {
          { lbl = "FIN", target = "PILOT_FIN", theme = "good",
            isActive = function() local c = st.seats[seatIdx]; return (c and c.fin == true) and ((c.code or 0) < 0xFFFD) end,
            action = function() toggleRuling(1, 7, "FIN") end },
          { lbl = "DNF", target = "PILOT_DNF", theme = "warn",
            isActive = function() local c = st.seats[seatIdx]; return c and c.code == 0xFFFF end,
            action = function() toggleRuling(0xFFFF, 1, "DNF") end },
          { lbl = "DQ",  target = "PILOT_DQ",  theme = "bad",
            isActive = function() local c = st.seats[seatIdx]; return c and c.code == 0xFFFE end,
            action = function() toggleRuling(0xFFFE, 3, "DQ") end },
          { lbl = "DNS", target = "PILOT_DNS", theme = "pause",
            isActive = function() local c = st.seats[seatIdx]; return c and c.code == 0xFFFD end,
            action = function() toggleRuling(0xFFFD, 2, "DNS") end },
        },
      },
    },
  })
end

function st.drawPilotActionsPage()
  local cfg = st.pilotAct
  if not cfg then goBack(); return end
  addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
  buttons[#buttons].isBack = true

  local chTxt = cfg.getChannel and cfg.getChannel() or (cfg.ch or "--")
  local hasCh = (chTxt ~= "--")
  drawPill(48, 7, 42, 22, chTxt, hasCh and C_SEM.INFO or C_MUTED, hasCh and C_SEM.INFO_BG or C_SURF2, hasCh and C_SEM.INFO_BORD or C_BORDER, C_BG, true)
  if cfg.getColor then
    lcd.drawFilledRectangle(96, 8, 3, 20, cfg.getColor())
  end
  lcd.drawText(105, vcenter(0, 36, FH_STD), _P.clipToPx(cfg.title or "Pilot", 270, BOLD, true), C_TEXT + BOLD)
  local bTxt = cfg.getBadge and cfg.getBadge() or (cfg.badge or "PILOT")
  drawPill(LCD_W - 76, 7, 68, 22, bTxt, C_TEXT2, C_SURF2, C_BORDER, C_BG, true)

  local rows = cfg.rows or {}
  local cardX, cardW, rowH, gap = 8, LCD_W - 16, 54, 6
  local rightEdge = cardX + cardW - 12
  for ri = 1, #rows do
    local row = rows[ri]
    local ry = 44 + (ri - 1) * (rowH + gap)
    local isDis = (type(row.isDisabled) == "function") and row.isDisabled() or (row.disabled == true)
    if row.kind == "action" then
      local bIdx = 0
      local function paintActionRow(foc)
        local cool = row.isCooling and row.isCooling() or false
        local rBg = (foc and not isDis) and C_SURF2 or C_SURF
        drawBox(cardX, ry, cardW, rowH, rBg, rBg, 7, C_BG)
        if foc and not isDis then
          lcd.drawFilledRectangle(cardX + 6, ry + 11, 3, rowH - 22, C_ACCENT)
        end
        lcd.drawText(cardX + 18, ry + 8, row.title or "", (isDis and C_DIS_TEXT or C_TEXT) + BOLD)
        local sub = isDis and (row.disabledSubtitle or row.subtitle or "")
          or (row.getSubtitle and row.getSubtitle() or row.subtitle or "")
        lcd.drawText(cardX + 18, ry + 30, sub, (isDis and C_DIS_TEXT or C_MUTED) + SMLSIZE)
        local bw = row.btnW or 72
        local bx = rightEdge - bw
        local by = ry + math.floor((rowH - 28) / 2)
        if row.icon == "signal" then
          drawBox(bx, by, bw, 28, isDis and C_DIS_BG or C_SURF2, isDis and C_DIS_BORD or (foc and C_ACCENT or C_BORD_HI), 5, rBg)
          _P.drawSignalIcon(bx + math.floor(bw / 2), by + 13, isDis and C_DIS_TEXT or (foc and C_ACCENT or C_TEXT))
        else
          local btnBg = (isDis or cool) and C_DIS_BG or C_SURF2
          local btnBd = (isDis or cool) and C_DIS_BORD or (foc and C_ACCENT or C_BORD_HI)
          local btnFg = (isDis or cool) and C_DIS_TEXT or C_TEXT
          drawBox(bx, by, bw, 28, btnBg, btnBd, 5, rBg)
          lcd.drawText(bx + math.floor(bw / 2), vcenter(by, 28, FH_SML), row.btnLabel or "", btnFg + CENTER + SMLSIZE)
        end
      end
      if not isDis then
        bIdx = #buttons + 1
        if focusIdx == 0 then focusIdx = bIdx end
        buttons[bIdx] = {
          x = cardX, y = ry, w = cardW, h = rowH,
          label = row.btnLabel or row.title or "", target = row.target or ("PILOT_ACT_" .. tostring(ri)),
          bypass = true,
          action = function()
            if row.action then row.action() end
          end,
          repaint = paintActionRow,
        }
      end
      paintActionRow(bIdx > 0 and focusIdx == bIdx)
    elseif row.kind == "segment" then
      local segs = row.segments or {}
      local segW = row.segW or 44
      local sw = segW * #segs
      local sx = rightEdge - sw
      local sy = ry + math.floor((rowH - 28) / 2)
      local firstSegIdx = #buttons + 1
      local lastSegIdx = firstSegIdx + #segs - 1
      local function paintSegRow(forcedFocIdx)
        local fNow = (forcedFocIdx ~= nil) and forcedFocIdx or focusIdx
        local anyFoc = (not isDis) and (fNow >= firstSegIdx and fNow <= lastSegIdx)
        local rBg = anyFoc and C_SURF2 or C_SURF
        drawBox(cardX, ry, cardW, rowH, rBg, rBg, 7, C_BG)
        if anyFoc then
          lcd.drawFilledRectangle(cardX + 6, ry + 11, 3, rowH - 22, C_ACCENT)
        end
        lcd.drawText(cardX + 18, ry + 8, row.title or "", (isDis and C_DIS_TEXT or C_TEXT) + BOLD)
        lcd.drawText(cardX + 18, ry + 30, row.subtitle or "", (isDis and C_DIS_TEXT or C_MUTED) + SMLSIZE)
        local mItems = {}
        for si = 1, #segs do
          local sg = segs[si]
          mItems[si] = {
            lbl = sg.lbl, w = segW,
            active = (sg.isActive and sg.isActive() or false),
            focused = (not isDis) and (fNow == firstSegIdx + si - 1),
            theme = sg.theme,
          }
        end
        _P.drawMiniSegmented(sx, sy, sw, mItems, isDis, getNetCtx().C, rBg)
      end
      if not isDis then
        for si = 1, #segs do
          local sg = segs[si]
          local sIdx = #buttons + 1
          if focusIdx == 0 then focusIdx = sIdx end
          buttons[sIdx] = {
            x = sx + (si - 1) * segW, y = ry, w = segW, h = rowH,
            label = sg.lbl, target = sg.target or ("PILOT_" .. sg.lbl),
            bypass = true,
            action = function()
              if sg.action then sg.action() end
            end,
            repaint = function(foc)
              paintSegRow(foc and sIdx or -1)
            end,
          }
        end
      end
      paintSegRow(focusIdx)
    end
  end
end

local function renderColorMenuModal()
  if not modal then return end
  buttons = {}
  lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, C_BG, 4)
  if modal.kind == "band" then
    focusIdx = modal.sel or 1
    _P.drawBandPickerModal(buttons, focusIdx, modal.curBand or 1, getNetCtx().C, function(bId)
      local fn = modal and modal.onPick
      modal = nil
      if fn then fn(bId) end
    end)
    return
  end
  if modal.kind == "confirm" then
    focusIdx = modal.sel or 1
    local mx, my, mw, mh = 60, 56, 360, 160
    drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
    lcd.drawText(mx + 16, my + 12, clipStr(modal.title, 20), C_TEXT + BOLD)
    if modal.badge then
      drawPill(mx + mw - 88, my + 11, 74, 22, modal.badge, C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
    end
    lcd.drawLine(mx + 14, my + 40, mx + mw - 14, my + 40, SOLID, C_BORDER)
    lcd.drawText(mx + 16, my + 56, modal.line1 or "", C_TEXT + SMLSIZE)
    lcd.drawText(mx + 16, my + 76, modal.line2 or "", C_TEXT + SMLSIZE)
    local bw = 158
    for i = 1, #modal.items do
      local it = modal.items[i]
      local bx = mx + 16 + (i - 1) * (bw + 12)
      local by = my + 106
      local idx = #buttons + 1
      local itemIdx = i
      local foc = (modal.sel == i)
      buttons[idx] = {
        x = bx, y = by, w = bw, h = 40,
        label = it.lbl, target = "CONFIRM_OPT_" .. tostring(i), bypass = true,
        repaint = function(f)
          _P.repaintBoxBorder(bx, by, bw, 40, f and C_ACCENT or C_BORD_HI, C_SURF)
          lcd.drawRectangle(bx + 1, by + 1, bw - 2, 38, f and C_ACCENT or C_SURF2)
        end,
        action = function()
          modal.sel = itemIdx
          local fn = it.fn
          modal = nil
          if fn then fn() end
        end,
      }
      drawBox(bx, by, bw, 40, C_SURF2, foc and C_ACCENT or C_BORD_HI, 7, C_SURF)
      if foc then lcd.drawRectangle(bx + 1, by + 1, bw - 2, 38, C_ACCENT) end
      if it.icon then
        local tw = _P.measureTextW(it.lbl, SMLSIZE, true)
        local startX = bx + math.floor((bw - (tw + 14)) / 2)
        _P.drawBtnIcon(startX + 4, by + 20, it.icon, C_ACCENT)
        lcd.drawText(startX + 14, vcenter(by, 40, FH_SML), it.lbl, C_TEXT + SMLSIZE)
      else
        lcd.drawText(bx + math.floor(bw / 2), vcenter(by, 40, FH_SML), it.lbl, C_TEXT + CENTER + SMLSIZE)
      end
    end
    return
  end
  focusIdx = modal.sel or 1
  local mx, my, mw, mh = 64, 24, 352, 224
  drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
  lcd.drawText(mx + 16, my + 10, clipStr(modal.title, 20), C_TEXT + BOLD)
  drawPill(mx + mw - 88, my + 9, 74, 22, "PILOT", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
  lcd.drawLine(mx + 14, my + 36, mx + mw - 14, my + 36, SOLID, C_BORDER)
  for i = 1, #modal.items do
    local it = modal.items[i]
    local ry = my + 40 + (i - 1) * 30
    local idx = #buttons + 1
    local itemIdx = i
    local function paintActRow(foc, clearSurf)
      if foc or clearSurf then
        lcd.drawFilledRectangle(mx + 1, ry, mw - 2, 28, foc and C_SURF2 or C_SURF)
      end
      if foc then lcd.drawFilledRectangle(mx + 14, ry + 5, 3, 18, C_ACCENT) end
      lcd.drawText(mx + 34, vcenter(ry, 28, FH_SML), it.lbl, C_TEXT + SMLSIZE)
    end
    buttons[idx] = {
      x = mx + 12, y = ry, w = mw - 24, h = 28,
      label = it.lbl, target = "PILOT_ACT_" .. tostring(i), bypass = true,
      repaint = function(foc) paintActRow(foc, true) end,
      action = function()
        modal.sel = itemIdx
        local fn = it.fn
        modal = nil
        if fn then fn() end
      end,
    }
    paintActRow(modal.sel == i, false)
  end
end

local function renderColorOverlayModal(now)
  if not isOfflineOverlayActive(now) and not errModal and not unpairConfirm and not st.lifeConfirm then return end
  buttons = {}
  lcd.drawFilledRectangle(0, 0, LCD_W, LCD_H, C_BG, 4)
  local mx, my, mw, mh = 56, 54, 368, 164
  if isOfflineOverlayActive(now) then
    local authReq = bit32.btest(bpFlags, 0x10)
    drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
    lcd.drawText(mx + 16, my + 13, authReq and "SERVER LOGIN REQUIRED" or "CONNECTION LOST", C_TEXT + BOLD)
    drawPill(mx + mw - 88, my + 12, 76, 22, authReq and "HTTP 401" or "OFFLINE", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
    lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
    local diag1 = "Cannot reach SlapRF server over Wi-Fi."
    if authReq then
      diag1 = "SlapRF Basic Auth enabled (" .. (bpServerIp ~= "" and bpServerIp or "server") .. ")."
    elseif (now - lastBpTick) > 500 and lastServerTick == 0 then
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
    lcd.drawText(mx + 16, my + 76, authReq and "Tap LOGIN to authenticate with SlapRF." or "Join Wi-Fi, set IP, or retry link.", C_TEXT + SMLSIZE)
    if focusIdx < 1 or focusIdx > 3 then focusIdx = 1 end
    addBtn(mx + 16, my + 114, 106, 36, "WI-FI", C_SURF2, C_TEXT, C_BORD_HI, function()
      openWifiManager(true)
    end, true, "MODAL_WIFI", true, 6, C_SURF)
    addBtn(mx + 130, my + 114, 108, 36, authReq and "LOGIN" or "SERVER IP", C_SURF2, C_TEXT, C_BORD_HI, function()
      hasEverConnected = false
      openKeyboard(authReq and "server_auth" or "server_ip", (authReq or not bit32.btest(bpFlags, 0x20)) and "" or bpServerIp)
    end, true, "MODAL_IP_AUTH", true, 6, C_SURF)
    local retrying = now < (wifiMgr.retryUntilTick or 0)
    local rPhase = math.floor(now / 25) % 4
    addBtn(mx + 246, my + 114, 106, 36, retrying and "" or "RETRY", C_SURF2, C_TEXT, C_BORD_HI, function()
      wifiMgr.retryUntilTick = getTime() + 240
      lastPollTick = 0
      uiDirty = true
    end, true, "MODAL_RETRY", true, 6, C_SURF)
    if retrying then
      drawDotsText(mx + 246 + 53, vcenter(my + 114, 36, FH_SML), "RETRY", rPhase, C_TEXT, SMLSIZE, true)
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
    end, true, "UNPAIR_CANCEL", true, 6, C_SURF)
    addBtn(mx + 186, my + 114, 166, 36, "UNPAIR", C_SURF3, C_TEXT, C_BORD_HI, function()
      unpairConfirm = false
      wiz.mySlot = 0; wiz.myName = ""; wiz.myCh = "--"; wiz.rowCache = {}
      sendCmd(K.CMD_PILOT_UNBIND, 1, 0, "Unpaired Radio", true)
      tab = 0
      openWizard(1, true)
    end, true, "UNPAIR_CONFIRM", true, 6, C_SURF)
  elseif st.lifeConfirm then
    local isQual = (st.lifeConfirm == "end_qual")
    drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
    lcd.drawText(mx + 16, my + 13, isQual and "END QUALIFIER?" or "END RACE?", C_TEXT + BOLD)
    drawPill(mx + mw - 88, my + 12, 76, 22, "CONFIRM", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
    lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
    if isQual then
      lcd.drawText(mx + 16, my + 56, "This will finalize Open Qualifier results and", C_TEXT + SMLSIZE)
      lcd.drawText(mx + 16, my + 76, "lock the qualifier stage. Continue?", C_TEXT + SMLSIZE)
    else
      lcd.drawText(mx + 16, my + 56, "This will mark the race as completed and lock", C_TEXT + SMLSIZE)
      lcd.drawText(mx + 16, my + 76, "heat progression. Do you want to continue?", C_TEXT + SMLSIZE)
    end
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 0 end
    addBtn(mx + 16, my + 114, 160, 36, "CANCEL", C_SURF2, C_TEXT2, C_BORDER, function()
      st.lifeConfirm = nil
      focusIdx = 0
      uiDirty = true
    end, true, "LIFE_CANCEL", true, 6, C_SURF)
    addBtn(mx + 186, my + 114, 166, 36, isQual and "END QUALIFIER" or "END RACE", C_SURF3, C_TEXT, C_BORD_HI, function()
      local actArg = isQual and 5 or 4
      local msg = isQual and "Qualifier Completed" or "Race Completed"
      st.lifeConfirm = nil
      focusIdx = 0
      sendCmd(K.CMD_RACE_LIFECYCLE, actArg, 0, msg, false)
      lastPollTick = 0
      uiDirty = true
    end, true, "LIFE_CONFIRM", true, 6, C_SURF)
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
    end, true, "MODAL_DISMISS", true, 6, C_SURF)
  end
end

local function drawColorSplashScreen(now) _N.drawSplash(getNetCtx(), now) end

local function drawColorUI(now)
  if not splashDone then
    drawColorSplashScreen(now)
    return
  end
  local _ovOpen = (isOfflineOverlayActive(now) or (errModal ~= nil) or (modal ~= nil) or unpairConfirm or (st.lifeConfirm ~= nil))
  local _savedFocus = focusIdx
  if _ovOpen then focusIdx = 0 end
  st.heatListRepaint = nil
  st.rosterListRepaint = nil
  st.queueListRepaint = nil
  st.repaintRunClock = nil
  local _skipCarouselBg = (bpWifiState ~= 2 and not wifiMgr.open and not kbMode and not isDiscoveringInitial() and not wizMode and tab == 0 and _P.getMenuStyle() == "carousel")
  lcd.drawFilledRectangle(0, 0, LCD_W, 36, C_SURF)
  lcd.drawFilledRectangle(0, 35, LCD_W, 1, C_BORDER)
  if not _skipCarouselBg then
    lcd.drawFilledRectangle(0, 36, LCD_W, LCD_H - 36, C_BG)
  end

  if bpWifiState == 2 then
    _N.drawApMode(getNetCtx(), now)
    return
  end

  if wifiMgr.open then
    drawColorWifiManagerScreen(now)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal(now)
    return
  end

  if kbMode then
    drawColorKeyboardScreen(now)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal(now)
    return
  end

  if isDiscoveringInitial() then
    drawColorDiscoveryScreen(now)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal(now)
    return
  end

  if wizMode then
    drawColorWizardScreen(now)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorMenuModal()
    renderColorOverlayModal(now)
    return
  end

  local online = isLinkOnline(now)
  local armedNow = isQuadArmed()
  local pName = PHASE_NAMES[st.phase] or "IDLE"
  local pCol  = (st.phase == 3 and C_GOOD) or (st.phase == 6 and C_GOOD) or (st.phase == 2 and C_ACCENT) or (st.phase == 5 and C_SEM.INFO) or (st.phase == 4 and C_SEM.PAUSE) or (st.phase == 7 and C_BAD) or C_TEXT2
  local pBg   = (st.phase == 3 and C_GOOD_BG) or (st.phase == 6 and C_GOOD_BG) or (st.phase == 2 and C_ACC_BG) or (st.phase == 5 and C_SEM.INFO_BG) or (st.phase == 4 and C_SEM.PAUSE_BG) or (st.phase == 7 and C_BAD_BG) or C_SURF2
  local pBord = (st.phase == 3 and C_GOOD_BORD) or (st.phase == 6 and C_GOOD_BORD) or (st.phase == 2 and C_ACC_BORD) or (st.phase == 5 and C_SEM.INFO_BORD) or (st.phase == 4 and C_SEM.PAUSE_BORD) or (st.phase == 7 and C_BAD_BORD) or C_BORDER
  local rdy, tot = countReady()

  local function drawArmLockPill(rx)
    if not armedNow then return end
    local locked = not armOverride
    addPillBtn(rx, 6, 70, 24, locked and "LOCKED" or "UNLOCK", locked and C_ACT_SEC or C_SURF2, locked and C_WARN or C_TEXT2, locked and C_BORD_SEC or C_BORDER, function()
      armOverride = not armOverride
      setToast(armOverride and "Touchscreen Unlocked" or "Touchscreen Locked (Armed)", 140)
    end, true, "ARM_LOCK", C_SURF)
  end

  if tab == 0 then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
      openWizard(2, false)
    end, true, "BACK", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    if (wiz.mySlot or 0) > 0 and wiz.myName and wiz.myName ~= "" then
      _P.drawPilotDot(54, 18, _P.pilotColor(wiz.mySlot))
      lcd.drawText(64, vcenter(0, 36, FH_STD), _P.clipToPx(wiz.myName, 174, BOLD, true), C_TEXT + BOLD)
    else
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Race Director", C_TEXT + BOLD)
    end
    if unifiedMode then
      _P.drawRoleSwitcher(buttons, focusIdx, 246, 6, 112, false, getNetCtx().C, function() switchViewReq = "SWITCH_TO_PILOT" end, true)
    elseif armedNow then
      drawArmLockPill(292)
    end
    local hasHeatLbl = (st.label ~= nil and st.label ~= "" and st.label ~= "---")
    drawPill(366, 6, 106, 24, hasHeatLbl and clipStr(st.label, 10) or "NO HEAT", hasHeatLbl and pCol or C_MUTED, hasHeatLbl and pBg or C_SURF2, hasHeatLbl and pBord or C_BORDER, C_SURF)

    local htBadge = (st.heatTotal or 0) > 0 and (tostring(st.heatIdx or 0) .. "/" .. tostring(st.heatTotal)) or "NONE"
    local profBadge = (wiz.mySlot > 0 and wiz.myName ~= "") and clipStr(wiz.myName, 10) or "DIR ONLY"
    local rosBadge = (st.rosterCheckedIn and st.rosterCheckedIn > 0) and (tostring(st.rosterCheckedIn) .. " IN") or "ROSTER"
    local runTone = (st.phase == 2 or st.phase == 3 or st.phase == 1) and "good" or (st.phase == 5 and "info" or nil)
    local menuRows = {
      { "Track",    string.format("MIN %ds  |  %d%%", st.minLapSec or 4, st.rfSensPct or 50), function() ruleEdit = nil; navTo(7) end, "MENU_TRACK", nil, "track", nil, bypass = true },
      { "Pilots",   rosBadge, function() navTo(5) end, "MENU_PILOTS", nil, "pilots", nil, bypass = true },
    }
    if st.isOpenQual then
      local qBadge = (st.queueQueued and st.queueQueued > 0) and (tostring(st.queueQueued) .. " Q") or "QUEUE"
      menuRows[#menuRows + 1] = { "Queue", qBadge, function() navTo(6) end, "MENU_QUEUE", nil, "queue", nil, bypass = true }
    end
    menuRows[#menuRows + 1] = { "Run",       pName,      function() navTo(1) end, "MENU_RUN", nil, "stopwatch", runTone, bypass = true }
    menuRows[#menuRows + 1] = { "Schedule",  htBadge,    function() heatDetailIdx = nil; navTo(3) end, "MENU_HEATS", nil, "grid", nil, bypass = true }
    menuRows[#menuRows + 1] = { "Review",    "HEATS",    function() reviewHeatIdx = nil; navTo(2) end, "MENU_MARSHAL", nil, "review", "info", bypass = true }
    menuRows[#menuRows + 1] = { "Standings", (st.statTotal and st.statTotal > 0) and (tostring(st.statTotal) .. " PIL") or "RANKS", function() st.statScroll = 0; navTo(11) end, "MENU_STANDINGS", nil, "trophy", nil, bypass = true }
    menuRows[#menuRows + 1] = { "Signals",   "LIVE RF", function()
        if not st.sigMod then
          local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua", "bt")
          if fn then st.sigMod = fn() end
        end
        if st.sigMod then
          if not st.sig then st.sig = st.sigMod.newState() else st.sig.scope = 0; st.sigMod.resetBuffers(st.sig) end
        end
        navTo(8)
      end, "MENU_SIGNALS", nil, "signals", "accent", bypass = true }
    menuRows[#menuRows + 1] = { "Settings", _P.getDirHeatSwitch(), function() navTo(10) end, "MENU_SETTINGS", nil, "sliders", nil, bypass = true }
    menuRows[#menuRows + 1] = { "Profile",  profBadge,  function() navTo(4) end, "MENU_PROFILE", nil, "profile", nil, bypass = true }

    menuTotal = #menuRows
    menuScroll = 0
    _P.drawMainMenu({
      LCD_W = LCD_W, isDirector = true, state = st, rows = menuRows,
      buttons = buttons, getFocus = function() return focusIdx end, setFocus = function(v) focusIdx = v end,
      drawBox = drawBox, onSelect = function(bIdx) savedMenuFocus = bIdx end,
      C = { BG=C_BG, SURF=C_SURF, SURF2=C_SURF2, BORDER=C_BORDER, BORD_HI=C_BORD_HI, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, GOOD=C_GOOD, INFO=C_SEM.INFO },
    })

  elseif tab == 1 then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Run", C_TEXT + BOLD)
    if armedNow then drawArmLockPill(92) end

    -- Title bar Race Lifecycle controls matching web app: [End Race]  [Active | Paused | Emergency]
    local life = st.raceLife or 0 -- 0=Active, 1=Paused, 2=Emergency, 3=Completed
    local isLiveHeat = (st.phase == 2 or st.phase == 3)
    if life == 3 then
      drawPill(280, 6, 92, 24, "COMPLETED", C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_SURF)
      addBtn(378, 5, 94, 26, "Reopen", C_SURF2, C_TEXT, C_BORD_HI, function()
        st.raceLife = 0
        sendCmd(K.CMD_RACE_LIFECYCLE, 1, 0, "Race Reopened", false)
        lastPollTick = 0
      end, false, "REOPEN_RACE", true, 6, C_SURF)
    else
      addBtn(166, 5, 72, 26, "End Race", isLiveHeat and C_DIS_BG or C_SURF2, isLiveHeat and C_DIS_TEXT or C_TEXT, isLiveHeat and C_DIS_BORD or C_BORDER, function()
        if isLiveHeat then
          setToast("Finish or pause live heat first", 130)
          return
        end
        st.lifeConfirm = "end_race"
        focusIdx = 0
        uiDirty = true
      end, false, "END_RACE", true, 6, C_SURF)

      drawSegmentedTabs(
        { "Active", "Paused", "Emergency" },
        life + 1,
        function(idx)
          if idx == 1 and life ~= 0 then
            st.raceLife = 0
            sendCmd(K.CMD_RACE_LIFECYCLE, 1, 0, "Race Active", false)
            lastPollTick = 0
          elseif idx == 2 and life ~= 1 then
            st.raceLife = 1
            sendCmd(K.CMD_RACE_LIFECYCLE, 2, 0, "Race Paused", false)
            lastPollTick = 0
          elseif idx == 3 and life ~= 2 then
            st.raceLife = 2
            sendCmd(K.CMD_RACE_LIFECYCLE, 3, 0, "EMERGENCY STOP!", true)
            lastPollTick = 0
          end
        end,
        244, 228,
        { "LIFE_ACTIVE", "LIFE_PAUSED", "LIFE_EMERG" },
        { "good", "pause", "bad" },
        { 66, 68, 84 },
        5, 26,
        { false, false, true }
      )
    end

    -- Heat sub-header bar: [OQ-H3] [READY]   4/4 READY · TIMED   02:00
    local sy, sh = 42, 34
    local hTitle = (st.label and st.label ~= "" and st.label ~= "---") and clipStr(st.label, 8) or ("H" .. tostring(st.heatIdx or 1))
    drawBox(8, sy, LCD_W - 16, sh, C_SURF, C_BORDER, 8)
    lcd.drawText(16, vcenter(sy, sh, FH_STD), hTitle, C_TEXT + BOLD)
    drawPill(88, sy + 6, 82, 22, pName, pCol, pBg, pBord, C_SURF, true)
    local metaTxt = string.format("%d/%d READY  ·  %s", rdy, tot, st.targetLaps > 0 and (tostring(st.targetLaps) .. " LAPS") or "TIMED")
    lcd.drawText(178, vcenter(sy, sh, FH_SML), metaTxt, (rdy == tot and tot > 0 and C_GOOD or C_TEXT2) + SMLSIZE)
    local clkStr = fmtClockLive(now)
    st._lastRunClk = clkStr
    local clkY = vcenter(sy, sh, FH_MID)
    if (not _ovOpen) and bit32.btest(st.flags or 0, 0x02) then
      drawClockTabular(LCD_W - 14, clkY, clkStr, C_TEXT)
      st.repaintRunClock = function(newTxt)
        local prev = st._lastRunClk
        if newTxt == prev then return false end
        drawClockTabular(LCD_W - 14, clkY, newTxt, C_TEXT, prev, C_SURF, sy + 2, sh - 4)
        st._lastRunClk = newTxt
        return true
      end
    else
      lcd.drawText(LCD_W - 14, clkY, clkStr, C_TEXT + RIGHT + MIDSIZE)
    end

    local filledSeats = 0
    for i = 1, 4 do
      local s = st.seats[i]
      if s and s.name and s.name ~= "---" and s.name ~= "" then filledSeats = filledSeats + 1 end
    end
    if filledSeats == 0 and listActive == "run_seats" then listActive = nil end
    local inSeats = (listActive == "run_seats") and (filledSeats > 0)
    local seatBoxIdx = 0
    if not inSeats and filledSeats > 0 then
      seatBoxIdx = #buttons + 1
      buttons[seatBoxIdx] = {
        x = 5, y = 79, w = LCD_W - 10, h = 99,
        label = "PILOTS GRID", target = "RUN_SEATS_BOX", bypass = true, wheelOnly = true,
        repaint = function(foc) lcd.drawRectangle(5, 79, LCD_W - 10, 99, foc and C_ACCENT or C_BG) end,
        action = function()
          listActive = "run_seats"
          listEnterFocus = true
          focusIdx = 0
          uiDirty = true
        end,
      }
      if listRefocus == "run_seats" then
        focusIdx = seatBoxIdx
        listRefocus = nil
      end
      if focusIdx == seatBoxIdx then
        lcd.drawRectangle(5, 79, LCD_W - 10, 99, C_ACCENT)
      end
    end

    st.seat1BtnIdx = #buttons + 1
    if inSeats and (listEnterFocus or focusIdx == 0) then
      listEnterFocus = false
      focusIdx = st.seat1BtnIdx
    end
    for i = 1, 4 do
      local s = st.seats[i]
      local x = 8 + ((i - 1) % 2) * 234
      local y = 82 + math.floor((i - 1) / 2) * 49
      local cw, ch = 228, 44
      local seatIdx = i
      local hasSeatPilot = (s and s.name and s.name ~= "---" and s.name ~= "")
      local idx = 0
      if hasSeatPilot then
        idx = #buttons + 1
        buttons[idx] = {
          x=x, y=y, w=cw, h=ch,
          label=s.ch .. " " .. s.name,
          target="SEAT " .. tostring(seatIdx),
          inActiveList = inSeats, touchOnly = not inSeats,
          repaint=function(foc) _P.repaintBoxBorder(x, y, cw, ch, foc and C_ACCENT or C_BORDER, C_BG) end,
          action=function() listActive = "run_seats"; openRunPilotActions(seatIdx) end
        }
      end
      drawBox(x, y, cw, ch, C_SURF, (inSeats and idx > 0 and focusIdx == idx) and C_ACCENT or C_BORDER, 8)

      local swCol = hasSeatPilot and _P.pilotColor(resolvePilotSlot(s.name, i)) or C_BORDER
      lcd.drawFilledRectangle(x + 6, y + 8, 3, 28, swCol)

      drawBox(x + 12, y + 4, 46, 36, C_SURF2, C_BORD_HI, 6, C_SURF)
      local chTxt = s.ch or "--"
      if #chTxt <= 2 then
        lcd.drawText(x + 35, vcenter(y + 4, 36, FH_MID), chTxt, C_TEXT + CENTER + MIDSIZE)
      else
        lcd.drawText(x + 35, vcenter(y + 4, 36, FH_STD), chTxt, C_TEXT + CENTER + BOLD)
      end

      local dispNm = fullSeatName(s.name, (st.heatIdx or 1) - 1, i)
      local tTxt, tCol = seatTimeAndCol(s)
      local posVal = (hasSeatPilot and (s.pos or 0) > 0) and s.pos or 0
      local rightTopW = (posVal > 0) and 26 or _P.measureTextW(tTxt, SMLSIZE, false)
      local nameMaxPx = math.max(52, (cw - 12 - rightTopW - 8) - 64)
      lcd.drawText(x + 64, y + 5, dispNm == "---" and "---" or _P.clipToPx(dispNm, nameMaxPx, BOLD, true), (dispNm == "---" and C_MUTED or C_TEXT) + BOLD)
      local lapStr = st.targetLaps > 0 and string.format("L%d/%d", s.laps, st.targetLaps) or ("L" .. tostring(s.laps))
      lcd.drawText(x + 64, y + 24, lapStr, C_MUTED + SMLSIZE)

      if posVal > 0 then
        local posCol = (posVal == 1) and C_GOOD or C_TEXT
        lcd.drawText(x + cw - 12, y + 5, "P" .. tostring(posVal), posCol + RIGHT + BOLD)
        lcd.drawText(x + cw - 12, y + 24, tTxt, tCol + RIGHT + SMLSIZE)
      else
        lcd.drawText(x + cw - 12, vcenter(y, ch, FH_SML), tTxt, tCol + RIGHT + SMLSIZE)
      end
    end

    -- Primary Action Row (skip heavy vector icons when an overlay modal covers the screen to stay well below 135 LVGL ops)
    local y, h = 185, 55
    local raceBlocked = (life ~= 0)
    if _ovOpen then
      drawBox(8, y, LCD_W - 16, h, C_SURF, C_BORDER, 8)
    elseif st.phase == 2 then
      -- Countdown
      st.wasOngoing = true
      if (not inSeats) and focusIdx == 0 then focusIdx = #buttons + 1 end
      addIconBtn(8,   y, 228, h, "Starting...", "play",  C_DIS_TEXT, C_DIS_BG, C_DIS_TEXT, C_DIS_BORD, nil, false, "STARTING", true)
      addIconBtn(244, y, 228, h, "Cancel",      "close", C_TEXT2,    C_SURF,   C_TEXT2,    C_BORDER, function() sendCmd(K.CMD_RACE_STOP, 0, 0, "Cancelled Countdown", false) end, false, "CANCEL", true)
    elseif st.phase == 3 then
      -- Running / Live
      if st.wasOngoing ~= true then
        st.wasOngoing = true
        if not inSeats then focusIdx = #buttons + 1 end
      elseif (not inSeats) and focusIdx == 0 then
        focusIdx = #buttons + 1
      end
      addIconBtn(8,   y, 228, h, "Finish", "check", C_ACCENT, C_SURF2, C_TEXT,  C_BORD_HI, function() sendCmd(K.CMD_RACE_STOP, 0, 0, "Finish Heat", false) end, false, "FINISH")
      addIconBtn(244, y, 228, h, "Pause",  "pause", C_TEXT2,  C_SURF,  C_TEXT2, C_BORDER,  function() sendCmd(K.CMD_RACE_PAUSE, 0, 0, "Pause Heat", false) end, false, "PAUSE")
    else
      st.wasOngoing = false
      if st.phase == 4 then
        -- Paused heat
        if focusIdx == 0 then focusIdx = #buttons + 1 end
        addIconBtn(8,   y, 152, h, "Resume", "play",  raceBlocked and C_DIS_TEXT or C_ACCENT, raceBlocked and C_DIS_BG or C_SURF2, raceBlocked and C_DIS_TEXT or C_TEXT, raceBlocked and C_DIS_BORD or C_BORD_HI,
          raceBlocked and nil or function() focusIdx = st.seat1BtnIdx or 0; sendCmd(K.CMD_RACE_START, 0, 0, "Resume Heat", false) end, false, "RESUME", true)
        addIconBtn(166, y, 148, h, "Finish", "check", C_TEXT2, C_SURF, C_TEXT2, C_BORDER, function() sendCmd(K.CMD_RACE_STOP, 0, 0, "Finish Heat", false) end, false, "FINISH", true)
        addBtn(320,     y, 152, h, "Re-run", C_SURF, C_TEXT2, C_BORDER, function() sendCmd(K.CMD_RACE_RESTART, 0, 0, "Re-run Heat", false) end, false, "RERUN", true)
      elseif st.phase == 5 then
        -- Finished (In Review)
        if focusIdx == 0 then focusIdx = #buttons + 1 end
        addIconBtn(8,   y, 228, h, "Confirm", "check", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function() sendCmd(K.CMD_RACE_CONFIRM, 0, 0, "Confirm Heat", false) end, false, "CONFIRM")
        addBtn(244,     y, 228, h, "Re-run",  C_SURF,  C_TEXT2,  C_BORDER, function() sendCmd(K.CMD_RACE_RESTART, 0, 0, "Re-run Heat", false) end, false, "RERUN")
      elseif st.phase == 6 then
        -- Confirmed (supports Next Heat + Re-run when an old confirmed heat is re-staged)
        local hasNext = bit32.btest(st.flags or 0, 0x20) or bit32.btest(st.flags or 0, 0x80)
        if focusIdx == 0 then focusIdx = #buttons + 1 end
        if hasNext then
          addIconBtn(8,   y, 228, h, "Next Heat", "play", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function() sendCmd(K.CMD_RACE_CONFIRM, 0, 0, "Next Heat", false) end, false, "NEXT_HEAT")
          addBtn(244,     y, 228, h, "Re-run",    C_SURF, C_TEXT2,  C_BORDER, function() sendCmd(K.CMD_RACE_RESTART, 0, 0, "Re-run Heat", false) end, false, "RERUN")
        elseif raceBlocked then
          addIconBtn(8, y, LCD_W - 16, h, "Confirmed", "check", C_DIS_TEXT, C_DIS_BG, C_DIS_TEXT, C_DIS_BORD, nil, false, "CONFIRMED")
        else
          addIconBtn(8, y, LCD_W - 16, h, "Re-run Heat", "play", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function() sendCmd(K.CMD_RACE_RESTART, 0, 0, "Re-run Heat", false) end, false, "RERUN")
        end
      elseif st.phase == 7 then
        -- Aborted / Emergency
        if focusIdx == 0 then focusIdx = #buttons + 1 end
        if raceBlocked then
          addIconBtn(8, y, LCD_W - 16, h, "Start Heat", "play", C_DIS_TEXT, C_DIS_BG, C_DIS_TEXT, C_DIS_BORD, nil, false, "START_DISABLED")
        else
          addIconBtn(8, y, LCD_W - 16, h, "Re-run Heat", "play", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function() sendCmd(K.CMD_RACE_RESTART, 0, 0, "Re-run Heat", false) end, false, "RERUN")
        end
      else
        -- Ready / Staged (matches mobile web app: [▶ Start Heat] [⚡ Push VTX] [✓ End Qualifier])
        if focusIdx == 0 then focusIdx = #buttons + 1 end
        if st.isOpenQual then
          addIconBtn(8,   y, 152, h, "Start Heat",    "play",  raceBlocked and C_DIS_TEXT or C_ACCENT, raceBlocked and C_DIS_BG or C_SURF2, raceBlocked and C_DIS_TEXT or C_TEXT, raceBlocked and C_DIS_BORD or C_BORD_HI,
            raceBlocked and nil or function() focusIdx = st.seat1BtnIdx or 0; sendCmd(K.CMD_RACE_START, 0, 0, "Start Heat", false) end, false, "START HEAT", true)
          addIconBtn(166, y, 148, h, "Push VTX",      "zap",   raceBlocked and C_DIS_TEXT or C_TEXT2,  raceBlocked and C_DIS_BG or C_SURF,  raceBlocked and C_DIS_TEXT or C_TEXT2, raceBlocked and C_DIS_BORD or C_BORDER,
            raceBlocked and nil or function() sendCmd(K.CMD_RACE_ALERT_VTX, 0, 0, "Pushed VTX Channels", false) end, false, "PUSH VTX", true)
          addIconBtn(320, y, 152, h, "End Qualifier", "check", raceBlocked and C_DIS_TEXT or C_TEXT2,  raceBlocked and C_DIS_BG or C_SURF,  raceBlocked and C_DIS_TEXT or C_TEXT2, raceBlocked and C_DIS_BORD or C_BORDER,
            raceBlocked and nil or function() st.lifeConfirm = "end_qual"; focusIdx = 0; uiDirty = true end, false, "END QUALIFIER", true)
        else
          addIconBtn(8,   y, 228, h, "Start Heat", "play", raceBlocked and C_DIS_TEXT or C_ACCENT, raceBlocked and C_DIS_BG or C_SURF2, raceBlocked and C_DIS_TEXT or C_TEXT, raceBlocked and C_DIS_BORD or C_BORD_HI,
            raceBlocked and nil or function() focusIdx = st.seat1BtnIdx or 0; sendCmd(K.CMD_RACE_START, 0, 0, "Start Heat", false) end, false, "START HEAT")
          addIconBtn(244, y, 228, h, "Push VTX",   "zap",  raceBlocked and C_DIS_TEXT or C_TEXT2,  raceBlocked and C_DIS_BG or C_SURF,  raceBlocked and C_DIS_TEXT or C_TEXT2, raceBlocked and C_DIS_BORD or C_BORDER,
            raceBlocked and nil or function() sendCmd(K.CMD_RACE_ALERT_VTX, 0, 0, "Pushed VTX Channels", false) end, false, "PUSH VTX")
        end
      end
    end

  elseif tab == 2 then
    if reviewHeatIdx == nil then
      -- Level 1: Completed Heats List (Finished/Review & Confirmed)
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Review", C_TEXT + BOLD)

      local doneHeats = {}
      local loadedCnt = 0
      local hTot = st.heatTotal or 0
      for idx0 = hTot - 1, 0, -1 do
        local ho = st.heatCache and st.heatCache[idx0]
        if ho then
          loadedCnt = loadedCnt + 1
          if ho.stCode == 4 or ho.stCode == 5 then
            doneHeats[#doneHeats + 1] = { idx0 = idx0, h = ho }
          end
        end
      end
      reviewCount = #doneHeats
      drawPill(380, 6, 92, 24, tostring(reviewCount) .. " DONE", C_TEXT2, C_SURF2, C_BORDER, C_SURF)

      local vis = 5
      local maxSc = math.max(0, reviewCount - vis)
      if reviewScroll > maxSc then reviewScroll = maxSc end
      if reviewScroll < 0 then reviewScroll = 0 end
      local hasBar = (reviewCount > vis)
      local rowW = hasBar and 452 or (LCD_W - 16)

      if reviewCount == 0 then
        if listActive == "review" then listActive = nil end
        drawBox(8, 44, LCD_W - 16, 196, C_SURF, C_BORDER, 8)
        local emptyTxt = (hTot > 0 and loadedCnt < hTot) and "Loading completed heats..." or "No completed heats to review yet"
        lcd.drawText(LCD_W / 2, vcenter(44, 196, FH_STD), emptyTxt, C_MUTED + CENTER)
      else
        if reviewAutoFocus then
          reviewAutoFocus = false
          listActive = "review"
          listEnterFocus = true
        end
        local inRev = (listActive == "review")
        local revBoxIdx = 0
        if not inRev then
          revBoxIdx = #buttons + 1
          buttons[revBoxIdx] = {
            x = 8, y = 44, w = rowW, h = 196,
            label = "REVIEW LIST", target = "REVIEW_LIST", bypass = true,
            wheelOnly = true,
            repaint = function(foc) _P.repaintBoxBorder(8, 44, rowW, 196, foc and C_ACCENT or C_BORDER, C_BG) end,
            action = function()
              listActive = "review"
              listEnterFocus = true
            end,
          }
          if listRefocus == "review" then
            listRefocus = nil
            focusIdx = revBoxIdx
          elseif focusIdx == 0 then
            focusIdx = revBoxIdx
          end
        elseif listRefocus == "review" then
          listRefocus = nil
        end
        local boxFoc = (not inRev) and (revBoxIdx > 0) and (focusIdx == revBoxIdx)
        drawBox(8, 44, rowW, 196, C_SURF, boxFoc and C_ACCENT or C_BORDER, 8)

        if inRev and listEnterFocus and st.reviewSummary.lastHeatIdx ~= nil then
          for k = 1, reviewCount do
            if doneHeats[k].idx0 == st.reviewSummary.lastHeatIdx then
              if k <= reviewScroll then reviewScroll = k - 1
              elseif k > reviewScroll + vis then reviewScroll = math.min(maxSc, k - vis) end
              break
            end
          end
        end
        for i = 1, math.min(vis, reviewCount - reviewScroll) do
          local item = doneHeats[reviewScroll + i]
          local ho = item.h
          local idx0 = item.idx0
          local ry = 46 + (i - 1) * 38
          local rIdx = #buttons + 1
          buttons[rIdx] = {
            x = 12, y = ry, w = rowW - 8, h = 36,
            label = ho.lbl or ("H" .. tostring(idx0 + 1)),
            target = "REV_HEAT_" .. tostring(i), bypass = true,
            isReviewRow = true, rowPos = i,
            touchOnly = not inRev, inActiveList = inRev,
            action = function()
              reviewHeatIdx = idx0
              reviewRssiOpen = false
              marshalSeat = 1
              selPeakOrd = -1
              addLapMode = false
              st.rssi.confirmed = (ho.stCode == 5)
              st.reviewSummary.confirmed = (ho.stCode == 5)
              st.reviewSummary.label = ho.lbl or ""
              st.reviewSummary.focusSeat = 1
              listActive = nil
              focusIdx = 0
              sendCmd(K.CMD_RACE_REVIEW_ACT, idx0 + 1, 0, "", true)
              lastPollTick = 0
              uiDirty = true
            end,
          }
          if inRev and listEnterFocus then
            if st.reviewSummary.lastHeatIdx ~= nil then
              if idx0 == st.reviewSummary.lastHeatIdx then
                st.reviewSummary.lastHeatIdx = nil
                listEnterFocus = false
                focusIdx = rIdx
              end
            elseif i == 1 then
              listEnterFocus = false
              focusIdx = rIdx
            end
          end
          local hTitleLbl = clipStr(ho.lbl or ("H" .. tostring(idx0 + 1)), 8)
          local isConf = (ho.stCode == 5)
          local pLbl = isConf and "CONFIRMED" or "REVIEW"
          local pFg  = isConf and C_GOOD or C_SEM.INFO
          local pBg  = isConf and C_GOOD_BG or C_SEM.INFO_BG
          local pBrd = isConf and C_GOOD_BORD or C_SEM.INFO_BORD
          local function paintRevRow(foc, clearSurf)
            local rowBg = foc and C_SURF2 or C_SURF
            if foc or clearSurf then
              lcd.drawFilledRectangle(9, ry, rowW - 2, 36, rowBg)
            end
            if foc then lcd.drawFilledRectangle(11, ry + 7, 3, 22, C_ACCENT) end
            lcd.drawText(26, vcenter(ry, 36, FH_STD), hTitleLbl, C_TEXT + BOLD)
            local drewAny = false
            local px = 98
            local maxPx = 8 + rowW - 98
            local pyTxt = vcenter(ry, 36, FH_SML)
            if ho.seats then
              for si = 1, 4 do
                local sn = ho.seats[si] and ho.seats[si].name
                if sn and sn ~= "---" and sn ~= "" then
                  local lbl = clipStr(sn, 6)
                  local lblW = _P.measureTextW(lbl, SMLSIZE, false)
                  if px + 8 + lblW <= maxPx then
                    _P.drawSmallPilotDot(px + 2, ry + 18, _P.pilotColor(resolvePilotSlot(sn, si)))
                    lcd.drawText(px + 8, pyTxt, lbl, C_TEXT2 + SMLSIZE)
                    px = px + 8 + lblW + 9
                    drewAny = true
                  elseif px + 24 <= maxPx then
                    local clipped = _P.clipToPx(lbl, maxPx - (px + 8), SMLSIZE, false)
                    _P.drawSmallPilotDot(px + 2, ry + 18, _P.pilotColor(resolvePilotSlot(sn, si)))
                    lcd.drawText(px + 8, pyTxt, clipped, C_TEXT2 + SMLSIZE)
                    px = maxPx
                    drewAny = true
                    break
                  else
                    break
                  end
                end
              end
            end
            if not drewAny then
              lcd.drawText(98, pyTxt, "No pilots", C_MUTED + SMLSIZE)
            end
            drawPill(8 + rowW - 92, ry + 7, 84, 22, pLbl, pFg, pBg, pBrd, rowBg, true)
          end
          buttons[rIdx].repaint = function(foc) paintRevRow(foc, true) end
          paintRevRow(inRev and (focusIdx == rIdx), false)
        end
        if hasBar then
          local bx, by, bw, bh = 467, 44, 4, 196
          lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
          local thumbH = math.max(24, math.floor((bh - 2) * vis / reviewCount))
          local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * reviewScroll / math.max(1, maxSc))
          lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, inRev and C_BORD_HI or C_BORDER)
        end
      end
    elseif not reviewRssiOpen then
      -- Level 2: Heat Review Summary (pilot cards with laps, time/status, and RSSI button)
      local hObj = st.heatCache and st.heatCache[reviewHeatIdx]
      local hIdx1 = reviewHeatIdx + 1
      local hLbl = (st.reviewSummary.label ~= "" and st.reviewSummary.label) or (hObj and hObj.lbl) or ("H" .. tostring(hIdx1))
      local isConfirmed = (st.rssi.confirmed == true)

      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        st.reviewSummary.lastHeatIdx = reviewHeatIdx
        reviewHeatIdx = nil
        reviewRssiOpen = false
        selPeakOrd = -1
        addLapMode = false
        listActive = "review"
        listEnterFocus = true
        sendCmd(K.CMD_RACE_REVIEW_ACT, 0, 0, "", true)
        lastPollTick = 0
        uiDirty = true
      end, true, "REVIEW_BACK", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Review (" .. clipStr(hLbl, 8) .. ")", C_TEXT + BOLD)

      -- Title bar 2-way Confirmed | Review toggler (Green when Confirmed, Sky Blue when Review)
      drawSegmentedTabs(
        { "Confirmed", "Review" },
        isConfirmed and 1 or 2,
        function(idx)
          if idx == 1 and not isConfirmed then
            st.rssi.confirmed = true
            st.reviewSummary.confirmed = true
            if hObj then hObj.stCode = 5 end
            sendCmd(K.CMD_RACE_REVIEW_ACT, hIdx1, 1, "Confirmed " .. hLbl, false)
            lastPollTick = 0
            uiDirty = true
          elseif idx == 2 and isConfirmed then
            st.rssi.confirmed = false
            st.reviewSummary.confirmed = false
            if hObj then hObj.stCode = 4 end
            sendCmd(K.CMD_RACE_REVIEW_ACT, hIdx1, 2, "Unlocked " .. hLbl .. " for Review", false)
            lastPollTick = 0
            uiDirty = true
          end
        end,
        290, 182,
        { "REV_CONFIRMED", "REV_UNLOCK" },
        { "good", "sky" },
        nil,
        5, 26,
        false
      )

      drawBox(8, 44, LCD_W - 16, 196, C_SURF, C_BORDER, 8)
      local tgtLaps = st.reviewSummary.targetLaps or st.targetLaps or 0
      if focusIdx == 0 then
        local fs = st.reviewSummary.focusSeat or 1
        if fs < 1 or fs > 4 then fs = 1 end
        st.reviewSummary.focusSeat = nil
        focusIdx = #buttons + fs
      end
      for i = 1, 4 do
        local s = st.reviewSummary.seats[i]
        local cacheSeat = hObj and hObj.seats and hObj.seats[i]
        local nm = fullSeatName((s and s.name) or "", reviewHeatIdx, i)
        local ch = (s and s.ch and s.ch ~= "--") and s.ch or ((cacheSeat and cacheSeat.ch) or "--")
        local hasPilot = (nm ~= "---" and nm ~= "")
        local ry = 48 + (i - 1) * 47
        local seatIdx = i
        local rIdx = #buttons + 1
        buttons[rIdx] = {
          x = 12, y = ry, w = LCD_W - 24, h = 44,
          label = ch .. " " .. nm, target = "REV_SEAT_" .. tostring(i), bypass = true,
          action = function()
            if hasPilot then
              marshalSeat = seatIdx
              marshalZoom = 0
              st.rssiReturnTab = nil
              reviewRssiOpen = true
              selPeakOrd = -1
              addLapMode = false
              st.resetRssiNav()
              focusIdx = 0
              lastPollTick = 0
              uiDirty = true
            end
          end,
        }
        local posVal = (s and s.pos) or 0
        local posTxt = (hasPilot and posVal > 0) and tostring(posVal) or "-"
        local dotCol = hasPilot and _P.pilotColor(resolvePilotSlot(nm, i)) or nil
        local dispNm = hasPilot and _P.clipToPx(nm, 74, BOLD, true) or "--"
        local function paintRevSeat(foc, clearSurf)
          local rowBg = foc and C_SURF2 or C_SURF
          if foc or clearSurf then
            lcd.drawFilledRectangle(9, ry, LCD_W - 18, 44, rowBg)
          end
          if foc then lcd.drawFilledRectangle(11, ry + 9, 3, 26, C_ACCENT) end
          drawBox(26, ry + 9, 28, 26, C_SURF2, C_BORD_HI, 5, rowBg)
          lcd.drawText(40, vcenter(ry + 9, 26, FH_SML), posTxt, ((hasPilot and posVal > 0) and C_TEXT or C_MUTED) + CENTER + SMLSIZE)
          if dotCol then _P.drawPilotDot(64, ry + 22, dotCol) end
          lcd.drawText(74, vcenter(ry, 44, FH_STD), dispNm, (hasPilot and C_TEXT or C_MUTED) + BOLD)
          if hasPilot and s then
            local lapStr = (tgtLaps > 0) and string.format("%d/%d L", s.laps or 0, tgtLaps) or (tostring(s.laps or 0) .. " L")
            lcd.drawText(152, vcenter(ry, 44, FH_SML), lapStr, C_TEXT2 + SMLSIZE)
            if (s.bestCs or 0) > 0 then
              local px, pw = 200, 108
              local py, ph = ry + 11, 22
              drawBox(px, py, pw, ph, C_SURF2, C_BORD_HI, 5, rowBg)
              local tBest = string.format("%.2fs", s.bestCs / 100.0)
              local ty = vcenter(py, ph, FH_SML)
              if (s.bestNum or 0) > 0 then
                local lTag = "L" .. tostring(s.bestNum)
                local lw = (#lTag) * 7
                local tw = (#tBest) * 7
                local grpW = 7 + 4 + lw + 5 + tw
                local gx = px + math.floor((pw - grpW) / 2)
                _P.drawFlameIcon(gx, py + 6, C_SEM.HOT, C_SEM.HOT_CORE)
                lcd.drawText(gx + 11, ty, lTag, C_SEM.HOT + SMLSIZE)
                lcd.drawText(gx + 11 + lw + 5, ty, tBest, C_TEXT + SMLSIZE)
              else
                local tw = (#tBest) * 7
                local grpW = 7 + 4 + tw
                local gx = px + math.floor((pw - grpW) / 2)
                _P.drawFlameIcon(gx, py + 6, C_SEM.HOT, C_SEM.HOT_CORE)
                lcd.drawText(gx + 11, ty, tBest, C_TEXT + SMLSIZE)
              end
            end
            local tTxt, tCol = seatTimeAndCol(s)
            lcd.drawText(404, vcenter(ry, 44, FH_SML), tTxt, tCol + RIGHT + SMLSIZE)
            local bx, bw = 418, 44
            drawBox(bx, ry + 9, bw, 26, C_SURF2, foc and C_ACCENT or C_BORD_HI, 5, rowBg)
            _P.drawSignalIcon(bx + math.floor(bw / 2), ry + 21, foc and C_ACCENT or C_TEXT)
          end
        end
        buttons[rIdx].repaint = function(foc) paintRevSeat(foc, true) end
        paintRevSeat(focusIdx == rIdx, false)
      end
    else
      -- Level 3: Single-Pilot Race RSSI Viewer (Confirmed) / RSSI Editor (Review)
      local hObj = st.heatCache and st.heatCache[reviewHeatIdx]
      local hIdx1 = reviewHeatIdx + 1
      local hLbl = (st.reviewSummary.label ~= "" and st.reviewSummary.label) or (hObj and hObj.lbl) or ("H" .. tostring(hIdx1))
      local isConfirmed = (st.rssi.confirmed == true)

      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        reviewRssiOpen = false
        selPeakOrd = -1
        addLapMode = false
        st.resetRssiNav()
        if st.rssiReturnTab ~= nil then
          local ret = st.rssiReturnTab
          st.rssiReturnTab = nil
          reviewHeatIdx = nil
          sendCmd(K.CMD_RACE_REVIEW_ACT, 0, 0, "", true)
          tab = ret
          focusIdx = (ret == 1 and st.seat1BtnIdx) and (st.seat1BtnIdx + marshalSeat - 1) or 0
        else
          st.reviewSummary.focusSeat = marshalSeat
          focusIdx = 0
        end
        lastPollTick = 0
        uiDirty = true
      end, true, "RSSI_BACK", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      local target = st.seats[marshalSeat]
      local sumSeat = st.reviewSummary and st.reviewSummary.seats and st.reviewSummary.seats[marshalSeat]
      local cacheSeat = hObj and hObj.seats and hObj.seats[marshalSeat]
      local rawNm = (sumSeat and sumSeat.name and sumSeat.name ~= "---" and sumSeat.name) or (cacheSeat and cacheSeat.name) or target.name
      local pName = fullSeatName(rawNm, reviewHeatIdx, marshalSeat)
      target = {
        name = pName,
        ch   = (sumSeat and sumSeat.ch and sumSeat.ch ~= "--" and sumSeat.ch) or (cacheSeat and cacheSeat.ch) or target.ch,
        laps = (target.laps and target.laps > 0) and target.laps or ((sumSeat and sumSeat.laps) or 0),
        fin  = target.fin or (sumSeat and sumSeat.fin) or false,
        code = (target.code and target.code ~= 0) and target.code or ((sumSeat and sumSeat.code) or 0),
        heatLbl = hLbl,
      }

      local modeLbl = isConfirmed and "RSSI Viewer" or "RSSI Editor"
      lcd.drawText(50, vcenter(0, 36, FH_STD), modeLbl, C_TEXT2 + BOLD)
      local dotX = 50 + _P.measureTextW(modeLbl, BOLD, true) + 14
      if pName and pName ~= "---" and pName ~= "" then
        _P.drawPilotDot(dotX, 18, _P.pilotColor(resolvePilotSlot(pName, marshalSeat)))
        local nameX = dotX + 10
        lcd.drawText(nameX, vcenter(0, 36, FH_STD), _P.clipToPx(pName, 374 - nameX, BOLD, true), C_TEXT + BOLD)
      end
      drawPill(380, 6, 92, 24, isConfirmed and "CONFIRMED" or "REVIEW",
        isConfirmed and C_GOOD or C_SEM.INFO,
        isConfirmed and C_GOOD_BG or C_SEM.INFO_BG,
        isConfirmed and C_GOOD_BORD or C_SEM.INFO_BORD, C_SURF, true)
      if isConfirmed then
        selPeakOrd = -1
        addLapMode = false
      end
      local canScroll = (st.rssi.canPrev == true or st.rssi.canNext == true)
      drawColorMarshalRssiCard(target, (isConfirmed and not canScroll and not st.rssi.chartActive) and 200 or 165)

      local by, bh = 212, 31
      if st.rssi.chartActive then
        local cIdx, cMk = st.syncRssiChart()
        drawBox(8, by, LCD_W - 16, bh, C_SURF, C_ACC_BORD, 6)
        local lHint = isConfirmed and "ROLL: Scroll timeline"
          or (cMk and string.format("%s (%d/%d)  |  ROLL: Prev / Next", cMk.lbl, cIdx, #st.rssi.markers) or "ROLL: Scroll timeline")
        local rHint = isConfirmed and "RTN: Exit chart"
          or (cMk and "ENTER: Edit  |  RTN: Exit" or "ENTER: Add  |  RTN: Exit")
        lcd.drawText(18, vcenter(by, bh, FH_SML), lHint, (isConfirmed and C_TEXT or C_ACCENT) + SMLSIZE)
        lcd.drawText(LCD_W - 18, vcenter(by, bh, FH_SML), rHint, C_TEXT2 + RIGHT + SMLSIZE)
        buttons[#buttons + 1] = {
          x = 8, y = by, w = LCD_W - 16, h = bh, label = "EXIT CHART", target = "RSSI_CHART_EXIT", bypass = true,
          touchOnly = true,
          action = function()
            st.rssi.chartActive = false
            st.rssi.chartOrd = -1
            st.rssi.edgeSeek = nil
            st.rssi.refocusChart = true
          end,
        }
      elseif isConfirmed then
        if canScroll then
          local maxZ = ((st.rssi.nExtra or 0) > 0) and st.rssi.nExtra or 7
          addNavBtn(8,   by, 54, bh, "", -1, C_SURF2, C_TEXT, C_BORD_HI, function()
            if st.rssi.canPrev and marshalZoom > 0 then
              marshalZoom = marshalZoom - 1
              st.rssi.markers = {}; st.rssi.canPrev = (marshalZoom > 0); st.rssi.canNext = true
              lastPollTick = 0
            end
          end, true, "RSSI_PG_PREV", true, 6, nil, not st.rssi.canPrev)
          lcd.drawText(LCD_W / 2, vcenter(by, bh, FH_SML), "Page " .. tostring((marshalZoom or 0) + 1) .. "  |  Read-Only", C_MUTED + CENTER + SMLSIZE)
          addNavBtn(418, by, 54, bh, "",  1, C_SURF2, C_TEXT, C_BORD_HI, function()
            if st.rssi.canNext and marshalZoom < maxZ then
              marshalZoom = marshalZoom + 1
              st.rssi.markers = {}; st.rssi.canPrev = true
              if (st.rssi.nExtra or 0) > 0 then st.rssi.canNext = (marshalZoom < maxZ) end
              lastPollTick = 0
            end
          end, true, "RSSI_PG_NEXT", true, 6, nil, not st.rssi.canNext)
        end
      else
        local selMk = findSelectedMarker()
        if addLapMode then
          addNavBtn(8,    by, 54,  bh, "", -1, C_SURF2, C_TEXT, C_BORD_HI, function()
            addLapBin = math.max(1, addLapBin - 1)
          end, true, "ADD_LEFT", true, 6, nil, addLapBin <= 1)
          addNavBtn(68,   by, 54,  bh, "",  1, C_SURF2, C_TEXT, C_BORD_HI, function()
            addLapBin = math.min(52, addLapBin + 1)
          end, true, "ADD_RIGHT", true, 6, nil, addLapBin >= 52)
          if focusIdx == 0 then focusIdx = #buttons + 1 end
          addIconBtn(128, by, 224, bh, "PLACE LAP HERE", "plus", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
            sendWaveOp(4, addLapBin, "Added Manual Crossing")
            addLapMode = false
            st.rssiKeepKey = nil
            if st.rssi.returnToChart then
              st.rssi.returnToChart = false
              st.rssi.chartActive = true
              focusIdx = 0
            end
          end, false, "ADD_CONFIRM", true, 6)
          addBtn(358,     by, 114, bh, "CANCEL", C_SURF, C_TEXT2, C_BORDER, function()
            addLapMode = false
            st.rssiKeepKey = nil
            if st.rssi.returnToChart then
              st.rssi.returnToChart = false
              st.rssi.chartActive = true
              focusIdx = 0
            end
          end, true, "ADD_CANCEL", true, 6)
        elseif selMk then
          local cxOrd = selMk.ord
          local pLbl  = selMk.lbl
          addNavBtn(8,    by, 48,  bh, "", -1, C_SURF2, C_TEXT, C_BORD_HI, function()
            sendWaveOp(1, cxOrd, "Moved " .. pLbl .. " Left")
          end, false, "CX_NUDGE_L", true, 6)
          addNavBtn(62,   by, 48,  bh, "",  1, C_SURF2, C_TEXT, C_BORD_HI, function()
            sendWaveOp(2, cxOrd, "Moved " .. pLbl .. " Right")
          end, false, "CX_NUDGE_R", true, 6)
          if focusIdx == 0 then focusIdx = #buttons + 1 end
          addIconBtn(116, by, 126, bh, selMk.scratched and "RESTORE" or "SCRATCH", selMk.scratched and "check" or "close",
            selMk.scratched and C_GOOD or C_WARN, selMk.scratched and C_GOOD_BG or C_ACT_SEC, C_TEXT, selMk.scratched and C_GOOD_BORD or C_BORD_SEC,
            function()
              st.rssiKeepKey = nil
              sendCmd(K.CMD_RACE_MARSHAL, marshalSeat, 0x80 + cxOrd, (selMk.scratched and "Restored " or "Scratched ") .. pLbl, false)
              lastPollTick = 0
            end, false, "CX_TOGGLE", true, 6)
          addIconBtn(248, by, 118, bh, "REMOVE", "close", C_BAD, C_SURF2, C_TEXT, C_BORD_HI, function()
            sendWaveOp(3, cxOrd, "Removed " .. pLbl)
            selPeakOrd = -1
            st.rssiKeepKey = nil
            if st.rssi.returnToChart then
              st.rssi.returnToChart = false
              st.rssi.chartActive = true
              st.rssi.chartOrd = -1
              focusIdx = 0
            end
          end, false, "CX_DELETE", true, 6)
          addBtn(372,     by, 100, bh, "DONE", C_SURF2, C_TEXT, C_BORD_HI, function()
            selPeakOrd = -1
            st.rssiKeepKey = nil
            if st.rssi.returnToChart then
              st.rssi.returnToChart = false
              st.rssi.chartActive = true
              st.rssi.chartOrd = cxOrd
              focusIdx = 0
            end
          end, true, "CX_DONE", true, 6)
        else
          local maxZ = ((st.rssi.nExtra or 0) > 0) and st.rssi.nExtra or 7
          addNavBtn(8,   by, 54,  bh, "", -1, C_SURF2, C_TEXT, C_BORD_HI, function()
            if st.rssi.canPrev and marshalZoom > 0 then
              marshalZoom = marshalZoom - 1; selPeakOrd = -1
              st.rssi.markers = {}; st.rssi.canPrev = (marshalZoom > 0); st.rssi.canNext = true
              lastPollTick = 0
            end
          end, true, "RSSI_PG_PREV", true, 6, nil, not st.rssi.canPrev)
          addIconBtn(68, by, 344, bh, "ADD CROSSING", "plus", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
            st.rssiKeepKey = nil
            st.rssi.returnToChart = false
            enterAddLapMode()
          end, true, "+1 MANUAL LAP", true, 6)
          addNavBtn(418, by, 54,  bh, "",  1, C_SURF2, C_TEXT, C_BORD_HI, function()
            if st.rssi.canNext and marshalZoom < maxZ then
              marshalZoom = marshalZoom + 1; selPeakOrd = -1
              st.rssi.markers = {}; st.rssi.canPrev = true
              if (st.rssi.nExtra or 0) > 0 then st.rssi.canNext = (marshalZoom < maxZ) end
              lastPollTick = 0
            end
          end, true, "RSSI_PG_NEXT", true, 6, nil, not st.rssi.canNext)
        end
      end
    end

  elseif tab == 3 then
    if heatDetailIdx ~= nil then
      local hObj = st.heatCache and st.heatCache[heatDetailIdx]
      local idx1 = heatDetailIdx + 1
      local isSel = (idx1 == st.heatIdx)
      local stCode = hObj and hObj.stCode or (isSel and 2 or 1)
      local hLbl = (hObj and hObj.lbl) or ("H" .. tostring(idx1))
      local pTxt = (stCode == 3 and "LIVE") or (stCode == 4 and "REVIEW") or (stCode == 5 and "DONE") or (stCode == 6 and "WAIT") or (isSel and "STAGE" or "READY")
      local hCol = (stCode == 3 and C_GOOD) or (stCode == 4 and C_SEM.INFO) or (stCode == 5 and C_GOOD) or (stCode == 6 and C_MUTED) or (isSel and C_ACCENT or C_TEXT2)
      local hBg  = (stCode == 3 and C_GOOD_BG) or (stCode == 4 and C_SEM.INFO_BG) or (stCode == 5 and C_GOOD_BG) or (isSel and C_ACC_BG or C_SURF2)
      local hBrd = (stCode == 3 and C_GOOD_BORD) or (stCode == 4 and C_SEM.INFO_BORD) or (stCode == 5 and C_GOOD_BORD) or (isSel and C_ACC_BORD or C_BORDER)

      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        heatDetailIdx = nil
        if savedHeatInList and (savedHeatFocus or 0) > 0 then
          listActive = "heats"
          focusIdx = savedHeatFocus
        else
          focusIdx = 0
        end
      end, true, "HEAT_DETAIL_BACK", true, 6, C_SURF)
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Heat  |  " .. clipStr(hLbl, 14), C_TEXT + BOLD)
      if armedNow then drawArmLockPill(302) end
      drawPill(380, 6, 92, 24, pTxt, hCol, hBg, hBrd, C_SURF)

      for i = 1, 4 do
        local x = 8 + ((i - 1) % 2) * 234
        local y = 50 + math.floor((i - 1) / 2) * 66
        local cw, ch = 228, 58
        drawBox(x, y, cw, ch, C_SURF, C_BORDER, 8)
        local stSeat = hObj and hObj.seats and hObj.seats[i]
        local liveSeat = isSel and st.seats[i] or nil
        local chTxt = (liveSeat and liveSeat.ch ~= "--" and liveSeat.ch) or (stSeat and stSeat.ch ~= "--" and stSeat.ch) or ("S" .. tostring(i))
        local nm = (liveSeat and liveSeat.name ~= "---" and liveSeat.name) or (stSeat and stSeat.name ~= "---" and stSeat.name ~= "" and stSeat.name) or "(open)"
        local rdySeat = (liveSeat and liveSeat.ready) or (stSeat and stSeat.ready)
        local isOpen = (nm == "(open)")
        lcd.drawFilledRectangle(x + 6, y + 10, 3, 38, isOpen and C_BORDER or (rdySeat and C_GOOD or C_ACCENT))
        drawBox(x + 14, y + 13, 38, 32, C_SURF2, C_BORD_HI, 5, C_SURF)
        lcd.drawText(x + 33, vcenter(y + 13, 32, FH_SML), chTxt, C_TEXT + CENTER + SMLSIZE)
        lcd.drawText(x + 62, vcenter(y, ch, FH_STD), clipStr(nm, 12), (isOpen and C_MUTED or C_TEXT) + BOLD)
        if not isOpen and rdySeat then
          drawPill(x + cw - 70, y + 18, 60, 22, "READY", C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_SURF, true)
        end
      end

      if stCode == 6 then
        drawBox(8, 190, 304, 48, C_SURF, C_BORDER, 8)
        lcd.drawText(160, vcenter(190, 48, FH_SML), "Waiting on upstream bracket heats", C_MUTED + CENTER + SMLSIZE)
        addBtn(320, 190, 152, 48, "BACK", C_SURF2, C_TEXT, C_BORD_HI, function()
          heatDetailIdx = nil
          if savedHeatInList and savedHeatFocus > 0 then
            listActive = "heats"
            focusIdx = savedHeatFocus
          else
            focusIdx = 0
          end
        end, true, "HEAT_WAIT_BACK", true, 7)
      else
        if not isSel then
          if focusIdx == 0 then focusIdx = #buttons + 1 end
          addIconBtn(8, 190, 228, 48, "STAGE HEAT", "check", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
            st.heatIdx = idx1
            focusIdx = 0
            sendCmd(K.CMD_RACE_NEXT_HEAT, idx1, 0, "Staged " .. hLbl, false)
            lastPollTick = 0
          end, false, "STAGE_HEAT", true, 7)
          addIconBtn(244, 190, 228, 48, "RUN HEAT", "play", C_DIS_TEXT, C_DIS_BG, C_DIS_TEXT, C_DIS_BORD, nil, false, "RUN_DETAIL_HEAT", true, 7)
        else
          addIconBtn(8, 190, 228, 48, "STAGED", "check", C_GOOD, C_GOOD_BG, C_GOOD, C_GOOD_BORD, nil, false, "STAGE_HEAT", true, 7)
          if focusIdx == 0 then focusIdx = #buttons + 1 end
          addIconBtn(244, 190, 228, 48, "RUN HEAT", "play", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
            heatDetailIdx = nil
            navTo(1)
          end, false, "RUN_DETAIL_HEAT", true, 7)
        end
      end
    else
      local hTot = st.heatTotal or 0
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Schedule", C_TEXT + BOLD)
      if armedNow then drawArmLockPill(292) end
      drawPill(370, 6, 102, 24, hTot > 0 and (tostring(hTot) .. " HEATS") or "NO HEATS", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)

      local hSc = st.heatScroll or 0
      local visLimit = 5
      local maxHSc = math.max(0, hTot - visLimit)
      if hSc > maxHSc then hSc = maxHSc; st.heatScroll = hSc end
      local visCount = math.min(visLimit, math.max(0, hTot - hSc))
      local hasBar = (hTot > visLimit)
      local colW = hasBar and 91 or 94
      local colStep = hasBar and 95 or 98
      local rowW = hasBar and 452 or (LCD_W - 16)
      st.heatFirstBtn = 0
      st.heatLastBtn = 0

      local hdrObj = (st.heatCache and (st.heatCache[hSc] or st.heatCache[0])) or nil
      if not hdrObj and st.heatCache then
        for _, v in pairs(st.heatCache) do hdrObj = v; break end
      end
      lcd.drawText(42, 39, "HEAT", C_MUTED + CENTER + SMLSIZE)
      for ch = 1, 4 do
        local cx = 82 + (ch - 1) * colStep
        local s = hdrObj and hdrObj.seats and hdrObj.seats[ch]
        local lbl = (s and s.ch and s.ch ~= "--") and s.ch or ("SEAT " .. tostring(ch))
        lcd.drawText(cx + math.floor(colW / 2), 39, lbl, C_TEXT2 + CENTER + SMLSIZE)
      end

      if hTot == 0 then
        if listActive == "heats" then listActive = nil end
        drawBox(8, 61, LCD_W - 16, 132, C_SURF, C_BORDER, 8)
        lcd.drawText(240, vcenter(61, 132, FH_SML), "No heats generated yet", C_MUTED + CENTER + SMLSIZE)
      else
        if st.heatsPendingList then
          st.heatsPendingList = false
          listActive = "heats"
          listEnterFocus = true
        end
        local inHeats = (listActive == "heats")
        local hBoxIdx = 0
        if not inHeats then
          local qbw = hasBar and 456 or (LCD_W - 12)
          hBoxIdx = #buttons + 1
          buttons[hBoxIdx] = {
            x = 6, y = 59, w = qbw, h = 136,
            label = "SCHEDULE LIST", target = "HEATS_LIST",
            wheelOnly = true,
            repaint = function(foc)
              local c = foc and C_ACCENT or C_BG
              lcd.drawRectangle(6, 59, qbw, 136, c)
              lcd.drawRectangle(7, 60, qbw - 2, 134, c)
            end,
            action = function()
              listActive = "heats"
              listEnterFocus = true
            end,
          }
          if listRefocus == "heats" then
            listRefocus = nil
            focusIdx = hBoxIdx
          end
        elseif listRefocus == "heats" then
          listRefocus = nil
        end

        local heatBaseIdx = #buttons + 1
        local function paintHeatListWindow(isScrollRepaint)
          local curHSc = math.max(0, math.min(maxHSc, st.heatScroll or 0))
          st.heatScroll = curHSc
          st.heatFirstBtn = 0
          st.heatLastBtn = 0
          for r = 1, visCount do
            local absIdx = curHSc + r - 1
            local hObj = st.heatCache and st.heatCache[absIdx]
            local ry = 61 + (r - 1) * 27
            local idx1 = absIdx + 1
            local isSel = (idx1 == st.heatIdx)
            local stCode = hObj and hObj.stCode or (isSel and 2 or 1)
            local isLive = (stCode == 3)
            local isDone = (stCode == 4 or stCode == 5 or stCode == 7)
            local isWait = (stCode == 6)

            local rIdx = heatBaseIdx + r - 1
            if st.heatFirstBtn == 0 then st.heatFirstBtn = rIdx end
            st.heatLastBtn = rIdx
            buttons[rIdx] = {
              x = 8, y = ry, w = rowW, h = 24,
              label = hObj and hObj.lbl or ("H" .. tostring(idx1)),
              target = "HEAT_ROW_" .. tostring(idx1),
              isHeatRow = true, rowPos = r,
              touchOnly = not inHeats, inActiveList = inHeats,
              action = function()
                local hName = (hObj and hObj.lbl) or ("H" .. tostring(idx1))
                if stCode == 6 then
                  setToast("Waiting on upstream heats", 120)
                  return
                end
                if isSel then
                  if stCode == 3 then
                    setToast("Heat is live - cannot unstage", 120)
                    return
                  end
                  st.heatIdx = 0
                  st.label = ""
                  st.phase = 0
                  sendCmd(K.CMD_RACE_NEXT_HEAT, idx1, 1, "Unstaged " .. hName, false)
                else
                  st.heatIdx = idx1
                  st.label = hName
                  st.phase = (stCode == 5 and 6) or (stCode == 4 and 5) or (stCode == 3 and 3) or 1
                  sendCmd(K.CMD_RACE_NEXT_HEAT, idx1, 0, "Staged " .. hName, false)
                end
                lastPollTick = 0
              end,
            }
            if (not isScrollRepaint) and inHeats and listEnterFocus and r == 1 then
              listEnterFocus = false
              focusIdx = rIdx
            end
            local hLbl = hObj and clipStr(hObj.lbl, 7) or ("H" .. tostring(idx1))
            local isStagedOrLive = (isSel or isLive)
            local showDone = isDone and (not isStagedOrLive)
            local function paintHeatBadgeAndFrame(foc)
              local lblBg = showDone and C_DIS_BG or (isStagedOrLive and C_GOOD_BG or C_SURF)
              local lblCol = isStagedOrLive and C_TEXT or (showDone and C_DIS_TEXT or (foc and C_TEXT or C_TEXT2))
              lcd.drawFilledRectangle(8, ry, 68, 24, lblBg)
              if foc then
                lcd.drawFilledRectangle(8, ry + 3, 3, 18, C_ACCENT)
              end
              if showDone then
                _P.drawBtnIcon(17, ry + 12, "check", C_DIS_TEXT)
                lcd.drawText(48, vcenter(ry, 24, FH_SML), hLbl, lblCol + CENTER + SMLSIZE)
              else
                lcd.drawText(43, vcenter(ry, 24, FH_SML), hLbl, lblCol + CENTER + SMLSIZE)
              end
            end
            buttons[rIdx].repaint = paintHeatBadgeAndFrame

            local sList = hObj and hObj.seats
            for ch = 1, 4 do
              local cx = 82 + (ch - 1) * colStep
              local s = sList and sList[ch]
              local isFeeder = (s and s.feeder == true)
              local rawNm = (s and s.name and s.name ~= "---" and s.name ~= "") and s.name or "--"
              local isEmpty = (rawNm == "--")
              local cBg = showDone and C_DIS_BG or (isStagedOrLive and C_GOOD_BG or C_SURF)
              local cFg = showDone and C_DIS_TEXT or (isStagedOrLive and C_TEXT or ((isEmpty or isFeeder) and C_MUTED or C_TEXT2))
              lcd.drawFilledRectangle(cx, ry, colW, 24, cBg)
              if (not isEmpty) and (not isFeeder) then
                _P.drawPilotBar(cx + 4, ry + 5, 14, _P.pilotColor(resolvePilotSlot(rawNm, ch)))
                lcd.drawText(cx + 3 + math.floor((colW - 3) / 2), vcenter(ry, 24, FH_SML), _P.clipToPx(rawNm, colW - 12, SMLSIZE, false), cFg + CENTER + SMLSIZE)
              else
                lcd.drawText(cx + math.floor(colW / 2), vcenter(ry, 24, FH_SML), _P.clipToPx(rawNm, colW - 6, SMLSIZE, false), cFg + CENTER + SMLSIZE)
              end
            end
            paintHeatBadgeAndFrame(inHeats and (focusIdx == rIdx))
          end
          if hasBar then
            local bx, by, bw, bh = 467, 61, 4, 132
            lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
            local thumbH = math.max(20, math.floor((bh - 2) * visLimit / hTot))
            local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * curHSc / math.max(1, maxHSc))
            lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, inHeats and C_BORD_HI or C_BORDER)
          end
        end
        paintHeatListWindow(false)
        st.heatListRepaint = function() paintHeatListWindow(true) end

        if (not inHeats) and hBoxIdx > 0 and focusIdx == hBoxIdx then
          local qbw = hasBar and 456 or (LCD_W - 12)
          lcd.drawRectangle(6, 59, qbw, 136, C_ACCENT)
          lcd.drawRectangle(7, 60, qbw - 2, 134, C_ACCENT)
        end
      end

      local hasNextHeat = (st.hasNextHeat == true)
      local hasStaged = (st.heatIdx or 0) > 0
      local selObj = hasStaged and st.heatCache and st.heatCache[(st.heatIdx or 1) - 1] or nil
      local isRerunStaged = hasStaged and ((selObj and (selObj.stCode == 4 or selObj.stCode == 5 or selObj.stCode == 7)) or st.phase == 5 or st.phase == 6 or st.phase == 7)
      local runVerb = isRerunStaged and "RE-RUN STAGED" or "RUN STAGED"
      local stagedLbl = (hasStaged and st.label and st.label ~= "" and st.label ~= "WAITING")
        and (runVerb .. " (" .. clipStr(st.label, 8) .. ")")
        or (runVerb .. " HEAT")
      if hasStaged then
        addIconBtn(8, 202, 232, 38, stagedLbl, "play", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
          navTo(1)
        end, true, "RUN THIS HEAT", true, 7)
      else
        addIconBtn(8, 202, 232, 38, "RUN STAGED HEAT", "play", C_DIS_TEXT, C_DIS_BG, C_DIS_TEXT, C_DIS_BORD, nil, true, "RUN THIS HEAT", true, 7)
      end
      if hasNextHeat then
        addIconBtn(248, 202, 224, 38, "BUZZ UP NEXT", "pulse", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
          sendCmd(K.CMD_RACE_ALERT_VTX, 1, 0, "Buzzed Next Heat!", false)
        end, false, "BUZZ ON-DECK", true, 7)
      else
        addIconBtn(248, 202, 224, 38, "BUZZ UP NEXT", "pulse", C_DIS_TEXT, C_DIS_BG, C_DIS_TEXT, C_DIS_BORD, nil, false, "BUZZ ON-DECK", true, 7)
      end
    end
  elseif tab == 4 then
    local paired = (wiz.mySlot > 0 and wiz.myName ~= "")
    local uidStr = (wiz.elrsGogglesUid and wiz.elrsGogglesUid ~= "") and wiz.elrsGogglesUid or ((wiz.elrsRadioUid and wiz.elrsRadioUid ~= "") and wiz.elrsRadioUid or "")
    _P.drawProfile({
      title = "Director Profile", paired = paired, uid = uidStr, authOn = wiz.authOn,
      name = paired and clipStr(wiz.myName, 18) or "Director Only", ch = wiz.myCh,
      buttons = buttons, getFocus = function() return focusIdx end, setFocus = function(v) focusIdx = v end,
      drawBox = drawBox, drawPill = drawPill, onBack = goBack,
      addBackBtn = function(x, y, w, h, fn) addNavBtn(x, y, w, h, "", -1, C_SURF, C_TEXT2, C_BORDER, fn, true, "BACK", true, 6, C_SURF) end,
      addActionBtn = function(x, y, w, h, lbl, ico, col, fn, tgt) addIconBtn(x, y, w, h, lbl, ico, col, C_SURF2, C_TEXT, C_BORD_HI, fn, true, tgt, true, 8) end,
      onSignOut = function() tab = 0; setToast(wiz.authOn and "Signed Out" or "Switched", 120); openWizard(1, false) end,
      onUnpair = function() if not wiz.authOn then unpairConfirm = true; focusIdx = 0; uiDirty = true end end,
      C = { SURF=C_SURF, SURF2=C_SURF2, BORDER=C_BORDER, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, GOOD=C_GOOD, GOOD_BG=C_GOOD_BG, GOOD_BORD=C_GOOD_BORD, BAD=C_BAD, CH_FG=C_SEM.INFO, CH_BG=C_SEM.INFO_BG, CH_BD=C_SEM.INFO_BORD },
    })

  elseif tab == 5 then
    local ATT_LABELS = { [0] = "OUT", [1] = "IN", [2] = "AWAY", [3] = "DNC", [4] = "DQ", [5] = "FF" }
    local function openRaceAttModal(pObj)
      if not pObj or not pObj.slot or pObj.slot <= 0 then return end
      local sl, nm = pObj.slot, pObj.name or "Pilot"
      local function setAtt(code, lbl)
        pObj.att = code
        pObj.checkedIn = (code > 0)
        if code == 0 then pObj.ch = "--" end
        rosterEditSlot = nil
        rosterEditSub = 1
        sendCmd(K.CMD_RACE_SET_ATT, sl, code, nm .. " -> " .. lbl, false)
        st.rosterCache = {}
        lastPollTick = 0
        uiDirty = true
      end
      modal = {
        kind = "menu",
        title = clipStr(nm, 16) .. "  (" .. (ATT_LABELS[pObj.att or 0] or "IN") .. ")",
        sel = 1,
        items = {
          { lbl = "Active (IN)", fn = function() setAtt(1, "IN") end },
          { lbl = "Away", fn = function() setAtt(2, "AWAY") end },
          { lbl = "Check Out (OUT)", fn = function() setAtt(0, "OUT") end },
          { lbl = "Did Not Complete (DNC)", fn = function() setAtt(3, "DNC") end },
          { lbl = "Disqualified (DQ)", fn = function() setAtt(4, "DQ") end },
        },
      }
      uiDirty = true
    end
    local function openRaceChPicker(pObj, rIdx)
      if not pObj or not pObj.slot or pObj.slot <= 0 then return end
      savedRosterFocus = rIdx
      rosterChPilot = { slot = pObj.slot, name = pObj.name, ch = pObj.ch or "--", viewBand = _P.vtxBandFromCh(pObj.ch) }
      rosterEditSlot = nil
      listActive = nil
      focusIdx = 0
      uiDirty = true
    end

    if rosterChPilot ~= nil then
      local liveCh = rosterChPilot.ch or "--"
      for k = 0, math.max(0, (st.rosterTotal or 0) - 1) do
        local cp = st.rosterCache and st.rosterCache[k]
        if cp and cp.slot == rosterChPilot.slot then liveCh = cp.ch or "--"; rosterChPilot.ch = liveCh; break end
      end
      local hasLive = (liveCh ~= "--")
      if not rosterChPilot.viewBand then rosterChPilot.viewBand = _P.vtxBandFromCh(liveCh) end
      local vb = _P.vtxBandInfo(rosterChPilot.viewBand)
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        rosterChPilot = nil
        listActive = "roster"
        focusIdx = (savedRosterFocus and savedRosterFocus > 0) and savedRosterFocus or 0
        uiDirty = true
      end, true, "BACK", true, 6, C_SURF)
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Pilots  |  " .. clipStr(rosterChPilot.name or "Pilot", 12), C_TEXT + BOLD)
      _P.drawBandPill(buttons, focusIdx, 294, 6, 96, 24, vb.id, getNetCtx().C, function()
        local bItems = {}
        local selIdx = 1
        for bi = 1, #_P.VTX_BANDS do
          local bSpec = _P.VTX_BANDS[bi]
          if bSpec.id == vb.id then selIdx = bi end
          local pickId = bSpec.id
          bItems[bi] = {
            lbl = bSpec.name,
            fn = function()
              if rosterChPilot then rosterChPilot.viewBand = pickId end
              focusIdx = 0
              uiDirty = true
            end,
          }
        end
        modal = {
          kind = "band",
          curBand = vb.id,
          sel = selIdx,
          items = bItems,
          onPick = function(bId)
            if rosterChPilot then rosterChPilot.viewBand = bId end
            focusIdx = 0
            uiDirty = true
          end,
        }
        uiDirty = true
      end)
      drawPill(396, 6, 76, 24, liveCh, hasLive and C_ACCENT or C_MUTED, hasLive and C_ACC_BG or C_SURF2, hasLive and C_ACC_BORD or C_BORDER, C_SURF)
      lcd.drawText(12, 42, "PREFERRED VTX CHANNEL  |  TAP CURRENT TO CLEAR", C_MUTED + SMLSIZE)
      for i = 1, #vb.chs do
        local ch = vb.chs[i]
        local chName = vb.prefix .. tostring(ch)
        local isCur = (liveCh == chName)
        local col = (i - 1) % 4
        local row = math.floor((i - 1) / 4)
        local cw, chH = 110, 82
        local cx = 8 + col * (cw + 8)
        local cy = 62 + row * (chH + 10)
        local chIdx = #buttons + 1
        if focusIdx == 0 and (isCur or (not hasLive and i == 1)) then focusIdx = chIdx end
        local pickBand = vb.id
        local pickCh = ch
        local bg = isCur and C_ACC_BG or C_SURF
        local defBord = isCur and C_ACC_BORD or C_BORD_HI
        buttons[chIdx] = {
          x = cx, y = cy, w = cw, h = chH,
          label = chName, target = "ASSIGN_" .. chName, bypass = false,
          repaint = function(f)
            _P.repaintBoxBorder(cx, cy, cw, chH, f and C_ACCENT or defBord, C_BG)
            lcd.drawRectangle(cx + 1, cy + 1, cw - 2, chH - 2, f and C_ACCENT or bg)
          end,
          action = function()
            local slot = rosterChPilot and rosterChPilot.slot or 0
            local nm = (rosterChPilot and rosterChPilot.name) or "Pilot"
            if slot > 0 then
              if isCur then
                sendCmd(K.CMD_RACE_SET_CH, slot, 0x10, "Cleared " .. nm .. " Ch", false)
              else
                sendCmd(K.CMD_RACE_SET_CH, slot, bit32.bor(bit32.lshift(pickBand, 4), pickCh), nm .. " -> " .. chName, false)
              end
            end
            st.rosterCache = {}
            rosterChPilot = nil
            listActive = "roster"
            focusIdx = (savedRosterFocus and savedRosterFocus > 0) and savedRosterFocus or 0
            lastPollTick = 0
            uiDirty = true
          end,
        }
        local foc = (focusIdx == chIdx)
        local bord = foc and C_ACCENT or defBord
        drawBox(cx, cy, cw, chH, bg, bord, 8)
        if foc then lcd.drawRectangle(cx + 1, cy + 1, cw - 2, chH - 2, C_ACCENT) end
        lcd.drawText(cx + math.floor(cw / 2), vcenter(cy + 12, 32, FH_MID), chName, (isCur and C_ACCENT or C_TEXT) + MIDSIZE + CENTER)
        lcd.drawText(cx + math.floor(cw / 2), vcenter(cy + 50, 20, FH_SML), isCur and "CLEAR" or "SELECT", (isCur and C_ACCENT or C_MUTED) + SMLSIZE + CENTER)
      end
    else
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Pilots", C_TEXT + BOLD)
      if armedNow then drawArmLockPill(236) end
      local rScope = st.rosterScope or 0
      local SCOPE_TOAST = { [0] = "All Pilots", [1] = "Checked-In Pilots", [2] = "Free Pilots", [3] = "Out Pilots" }
      local function setRosterScope(newScope, srcTarget)
        st.rosterReturnTarget = srcTarget or "ROSTER_LIST"
        if (st.rosterScope or 0) ~= newScope then
          st.rosterScope = newScope
          st.rosterCache = {}
          st.rosterScroll = 0
          rosterEditSlot = nil
          sendCmd(K.CMD_RACE_ROSTER_FILTER, newScope, 0, SCOPE_TOAST[newScope] or "All Pilots", true, st.rosterFilter or "")
          lastPollTick = 0
        end
        st.rosterPendingList = true
        listActive = "roster"
        listEnterFocus = true
        uiDirty = true
      end
      drawSegmentedTabs({ "All", "In", "Free", "Out" }, rScope + 1, function(idx, stgt)
        setRosterScope(idx - 1, stgt)
      end, 224, 248, { "ROSTER_SCOPE_ALL", "ROSTER_SCOPE_IN", "ROSTER_SCOPE_FREE", "ROSTER_SCOPE_OUT" })

      st.rosterEditRepaint = nil
      local flt = st.rosterFilter or ""
      local fltW = (flt ~= "") and 276 or 326
      local fltIdx = #buttons + 1
      local fltDefBord = (flt ~= "") and C_ACC_BORD or C_BORDER
      buttons[fltIdx] = {
        x = 8, y = 41, w = fltW, h = 28,
        label = flt ~= "" and ("Search: " .. flt) or "Search or add pilot...", target = "ROSTER_FILTER", bypass = true,
        action = function() openKeyboard("roster_filter", flt) end,
        repaint = function(foc) _P.repaintBoxBorder(8, 41, fltW, 28, foc and C_ACCENT or fltDefBord, C_BG) end,
      }
      drawBox(8, 41, fltW, 28, C_SURF, (focusIdx == fltIdx) and C_ACCENT or fltDefBord, 6)
      lcd.drawText(16, vcenter(41, 28, FH_SML), flt ~= "" and ("Search: " .. clipStr(flt, 16)) or "Search or add pilot...", (flt ~= "" and C_TEXT or C_MUTED) + SMLSIZE)
      if flt ~= "" then
        addBtn(290, 41, 44, 28, "CLR", C_SURF2, C_TEXT2, C_BORDER, function()
          st.rosterFilter = ""
          st.rosterCache = {}
          st.rosterScroll = 0
          rosterEditSlot = nil
          sendCmd(K.CMD_RACE_ROSTER_FILTER, st.rosterScope or 0, 0, "Cleared Filter", true, "")
          lastPollTick = 0
        end, true, "ROSTER_FILTER_CLR", true, 6)
      end
      addBtn(340, 41, 132, 28, "+ ADD PILOT", C_SURF2, C_TEXT, C_BORD_HI, function()
        local q = string.lower(string.gsub(flt, "^%s*(.-)%s*$", "%1"))
        if q ~= "" and st.rosterCache then
          for k = 0, math.max(0, (st.rosterTotal or 0) - 1) do
            local cp = st.rosterCache[k]
            if cp and cp.slot > 0 and string.lower(cp.name or "") == q then
              if not cp.checkedIn then
                cp.checkedIn = true; cp.att = 1
                sendCmd(K.CMD_RACE_SET_ATT, cp.slot, 1, "Checked In " .. cp.name, false)
                st.rosterCache = {}
                lastPollTick = 0
              else
                setToast(cp.name .. " already checked in", 120)
              end
              return
            end
          end
        end
        openKeyboard("roster_add", flt)
      end, true, "ROSTER_ADD_PILOT", true, 6)

      local total = st.rosterTotal or 0
      local vis = 5
      local maxSc = math.max(0, total - vis)
      local sc = st.rosterScroll or 0
      if sc > maxSc then sc = maxSc; st.rosterScroll = sc end
      local hasBar = (total > vis)
      local rowW = hasBar and 452 or (LCD_W - 16)

      if total == 0 then
        if listActive == "roster" then listActive = nil end
        rosterEditSlot = nil
        if focusIdx == 0 then focusIdx = fltIdx end
        drawBox(8, 75, LCD_W - 16, 165, C_SURF, C_BORDER, 8)
        local emptyMsg = flt ~= "" and ("No pilots match '" .. clipStr(flt, 14) .. "'  - tap + ADD PILOT")
          or (rScope == 1 and "No checked-in pilots"
            or (rScope == 2 and "No free (unseated) pilots"
              or (rScope == 3 and "No out / inactive pilots" or "Loading race roster...")))
        lcd.drawText(24, 150, emptyMsg, C_MUTED + SMLSIZE)
      else
        if st.rosterPendingList then
          st.rosterPendingList = false
          listActive = "roster"
          listEnterFocus = true
        end
        local inRos = (listActive == "roster")
        local rosBoxIdx = 0
        if not inRos then
          rosterEditSlot = nil
          rosBoxIdx = #buttons + 1
          buttons[rosBoxIdx] = {
            x = 8, y = 75, w = rowW, h = 165,
            label = "ROSTER LIST", target = "ROSTER_LIST", bypass = true,
            wheelOnly = true,
            repaint = function(foc) _P.repaintBoxBorder(8, 75, rowW, 165, foc and C_ACCENT or C_BORDER, C_BG) end,
            action = function()
              st.rosterReturnTarget = "ROSTER_LIST"
              listActive = "roster"
              listEnterFocus = true
            end,
          }
          if listRefocus == "roster" then
            listRefocus = nil
            local want = st.rosterReturnTarget or "ROSTER_LIST"
            local found = rosBoxIdx
            for bi = 1, #buttons do
              if buttons[bi].target == want then found = bi; break end
            end
            focusIdx = found
          elseif focusIdx == 0 then
            focusIdx = rosBoxIdx
          end
        elseif listRefocus == "roster" then
          listRefocus = nil
        end
        local boxFoc = (not inRos) and (rosBoxIdx > 0) and (focusIdx == rosBoxIdx)
        drawBox(8, 75, rowW, 165, C_SURF, boxFoc and C_ACCENT or C_BORDER, 8)

        local rosBaseIdx = #buttons + 1
        local function paintRosterListWindow(isScrollRepaint)
          local curSc = math.max(0, math.min(maxSc, st.rosterScroll or 0))
          st.rosterScroll = curSc
          if isScrollRepaint then
            for bi = #buttons, rosBaseIdx, -1 do buttons[bi] = nil end
            lcd.drawFilledRectangle(9, 77, rowW - 2, 160, C_SURF)
            st.rosterEditRepaint = nil
          end
          local rowChildBtns = {}
          for i = 1, math.min(vis, total - curSc) do
            local absIdx = curSc + i - 1
            local p = st.rosterCache and st.rosterCache[absIdx] or nil
            local hasPilot = p and p.slot and p.slot > 0 and p.name ~= "---"
            local ry = 77 + (i - 1) * 32
            local pObj = p
            local rIdx = #buttons + 1
            local rowEditing = hasPilot and (rosterEditSlot == pObj.slot)
            buttons[rIdx] = {
              x = 64, y = ry, w = math.max(80, rowW - 240), h = 32,
              label = hasPilot and pObj.name or "...", target = "PILOT_" .. tostring(i), bypass = true,
              isRosterRow = true, rowPos = i,
              touchOnly = not inRos, inActiveList = inRos,
              action = function()
                if hasPilot then
                  rosterEditSlot = pObj.slot
                  rosterEditSub = (pObj.locked and pObj.checkedIn) and 2 or 1
                  focusIdx = rIdx
                  uiDirty = true
                end
              end,
            }
            if (not isScrollRepaint) and inRos and listEnterFocus and i == 1 then
              listEnterFocus = false
              focusIdx = rIdx
            end
            local togX, togY, togW, togH = 28, ry + 8, 28, 16
            local togDis = hasPilot and (pObj.locked == true and pObj.checkedIn == true)
            local attDefs = {
              { sub = 2, code = 2, lbl = "AWY", w = 38, dx = 0,  theme = "warn"  },
              { sub = 3, code = 4, lbl = "DQ",  w = 36, dx = 38, theme = "bad"   },
              { sub = 4, code = 3, lbl = "DNC", w = 40, dx = 74, theme = "pause" },
            }
            if hasPilot then
              if not togDis then
                rowChildBtns[#rowChildBtns + 1] = {
                  x = togX - 4, y = ry, w = togW + 8, h = 32,
                  label = "TOGGLE_" .. tostring(i), target = "PILOT_TOG_" .. tostring(i), bypass = true,
                  touchOnly = true, keepFocus = true,
                  action = function()
                    local nextIn = not (pObj.checkedIn == true)
                    pObj.checkedIn = nextIn
                    pObj.att = nextIn and 1 or 0
                    if not nextIn then pObj.ch = "--" end
                    rosterEditSlot = nil
                    rosterEditSub = 1
                    sendCmd(K.CMD_RACE_SET_ATT, pObj.slot, nextIn and 1 or 0, (nextIn and "Checked In " or "Checked Out ") .. (pObj.name or "Pilot"), false)
                    if (st.rosterScope or 0) ~= 0 then st.rosterCache = {} end
                    lastPollTick = 0
                    uiDirty = true
                  end,
                }
              end
              if pObj.checkedIn then
                local swX = 8 + rowW - 180
                for _, ad in ipairs(attDefs) do
                  local targetCode, targetLbl = ad.code, ad.lbl
                  rowChildBtns[#rowChildBtns + 1] = {
                    x = swX + ad.dx, y = ry, w = ad.w, h = 32,
                    label = targetLbl, target = "PILOT_" .. targetLbl .. "_" .. tostring(i), bypass = true,
                    touchOnly = true, keepFocus = true,
                    action = function()
                      local nextAtt = (pObj.att == targetCode) and 1 or targetCode
                      pObj.att = nextAtt
                      pObj.checkedIn = true
                      rosterEditSlot = nil
                      rosterEditSub = 1
                      sendCmd(K.CMD_RACE_SET_ATT, pObj.slot, nextAtt, (pObj.name or "Pilot") .. " -> " .. (nextAtt == 1 and "IN" or targetLbl), false)
                      if (st.rosterScope or 0) ~= 0 then st.rosterCache = {} end
                      lastPollTick = 0
                      uiDirty = true
                    end,
                  }
                end
                if not pObj.seated then
                  rowChildBtns[#rowChildBtns + 1] = {
                    x = 8 + rowW - 64, y = ry, w = 60, h = 32,
                    label = "+ Seat", target = "PILOT_SEAT_" .. tostring(i), bypass = true,
                    touchOnly = true, keepFocus = true,
                    action = function()
                      pObj.seated = true
                      sendCmd(K.CMD_RACE_SET_CH, pObj.slot, 0xFF, "Seated " .. (pObj.name or "Pilot"), false)
                      if (st.rosterScope or 0) == 2 then st.rosterCache = {} end
                      lastPollTick = 0
                      uiDirty = true
                    end,
                  }
                end
              end
            end
            local function paintRosterFocus(foc, skipClear)
              if not skipClear or foc then
                lcd.drawFilledRectangle(11, ry + 6, 3, 20, foc and C_ACCENT or C_SURF)
              end
            end
            local function paintRosterRow(foc, clearSurf)
              local rowBg = C_SURF
              if clearSurf then
                lcd.drawFilledRectangle(9, ry, rowW - 2, 32, rowBg)
              end
              paintRosterFocus(foc, true)
              if hasPilot then
                local isEd = (rosterEditSlot == pObj.slot)
                local togFoc = (not togDis) and isEd and (rosterEditSub == 1)
                _P.drawSwitch(togX, togY, pObj.checkedIn == true, togDis == true, togFoc, rowBg)
                _P.drawPilotDot(72, ry + 16, _P.pilotColor(pObj.slot))
                lcd.drawText(82, vcenter(ry, 32, FH_STD), clipStr(pObj.name, 12), (pObj.checkedIn and C_TEXT or C_TEXT2) + BOLD)
                if pObj.checkedIn then
                  local att = pObj.att or 1
                  local swX, swY, swW, swH = 8 + rowW - 180, ry + 5, 114, 22
                  local segFoc = isEd and (rosterEditSub >= 2 and rosterEditSub <= 4)
                  local attItems = {}
                  for ai, ad in ipairs(attDefs) do
                    attItems[ai] = { lbl = ad.lbl, w = ad.w, theme = ad.theme, active = (att == ad.code), focused = (isEd and rosterEditSub == ad.sub) }
                  end
                  _P.drawMiniSegmented(swX, swY, swW, attItems, segFoc, getNetCtx().C, rowBg)
                  local seatX, seatY, seatW, seatH = 8 + rowW - 60, ry + 5, 52, 22
                  local seatFoc = isEd and (rosterEditSub == 5)
                  if not pObj.seated then
                    _P.drawStadiumPill(seatX, seatY, seatW, seatH, "+ Seat", C_TEXT, C_SURF3, seatFoc and C_ACCENT or C_BORD_HI, rowBg, seatFoc, nil, nil)
                  else
                    _P.drawStadiumPill(seatX, seatY, seatW, seatH, "Seated", C_MUTED, C_DIS_BG, seatFoc and C_ACCENT or C_BORDER, rowBg, seatFoc, nil, nil)
                  end
                end
              else
                lcd.drawText(68, vcenter(ry, 32, FH_STD), "...", C_MUTED)
              end
            end
            buttons[rIdx].repaint = paintRosterFocus
            if rowEditing then
              st.rosterEditRepaint = function() paintRosterRow(true, true) end
            end
            paintRosterRow(inRos and (focusIdx == rIdx), false)
          end
          for ci = 1, #rowChildBtns do buttons[#buttons + 1] = rowChildBtns[ci] end
          if hasBar then
            local bx, by, bw, bh = 467, 75, 4, 165
            lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
            local thumbH = math.max(24, math.floor((bh - 2) * vis / total))
            local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * curSc / math.max(1, maxSc))
            lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, inRos and C_BORD_HI or C_BORDER)
          end
        end
        paintRosterListWindow(false)
        st.rosterListRepaint = function() paintRosterListWindow(true) end
      end
    end

  elseif tab == 6 then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Queue", C_TEXT + BOLD)
    local qScope = st.queueScope or 0
    local Q_SCOPE_TOAST = { [0] = "All Pilots", [1] = "Queued Pilots", [2] = "Flying Pilots", [3] = "Away Pilots" }
    local function setQueueScope(newScope, srcTarget)
      st.queueReturnTarget = srcTarget or "QUEUE_LIST"
      if (st.queueScope or 0) ~= newScope then
        st.queueScope = newScope
        st.queueCache = {}
        st.queueScroll = 0
        queueEditSlot = nil
        queueEditSub = 1
        sendCmd(K.CMD_RACE_QUEUE_ACT, newScope, 5, Q_SCOPE_TOAST[newScope] or "All Pilots", true, st.queueFilter or "")
        lastPollTick = 0
      end
      st.queuePendingList = true
      listActive = "queue"
      listEnterFocus = true
      uiDirty = true
    end
    drawSegmentedTabs(
      { "All Pilots", "Queued", "Flying", "Away" },
      qScope + 1,
      function(idx, stgt)
        setQueueScope(idx - 1, stgt)
      end,
      180, 292,
      { "QUEUE_SCOPE_ALL", "QUEUE_SCOPE_QUEUED", "QUEUE_SCOPE_FLYING", "QUEUE_SCOPE_AWAY" },
      { "hi", "sky", "good", "warn" },
      { 80, 70, 66, 64 },
      5, 26,
      true
    )

    st.queueEditRepaint = nil
    local flt = st.queueFilter or ""
    local fltW = (flt ~= "") and 276 or 326
    local fltIdx = #buttons + 1
    local fltDefBord = (flt ~= "") and C_ACC_BORD or C_BORDER
    buttons[fltIdx] = {
      x = 8, y = 41, w = fltW, h = 28,
      label = flt ~= "" and ("Search: " .. flt) or "Search or add pilot...", target = "QUEUE_FILTER", bypass = true,
      action = function() openKeyboard("queue_filter", flt) end,
      repaint = function(foc) _P.repaintBoxBorder(8, 41, fltW, 28, foc and C_ACCENT or fltDefBord, C_BG) end,
    }
    drawBox(8, 41, fltW, 28, C_SURF, (focusIdx == fltIdx) and C_ACCENT or fltDefBord, 6)
    lcd.drawText(16, vcenter(41, 28, FH_SML), flt ~= "" and ("Search: " .. clipStr(flt, 16)) or "Search or add pilot...", (flt ~= "" and C_TEXT or C_MUTED) + SMLSIZE)
    if flt ~= "" then
      addBtn(290, 41, 44, 28, "CLR", C_SURF2, C_TEXT2, C_BORDER, function()
        st.queueFilter = ""
        st.queueCache = {}
        st.queueScroll = 0
        queueEditSlot = nil
        sendCmd(K.CMD_RACE_QUEUE_ACT, st.queueScope or 0, 5, "Cleared Filter", true, "")
        lastPollTick = 0
      end, true, "QUEUE_FILTER_CLR", true, 6)
    end
    addBtn(340, 41, 132, 28, "+ ADD PILOT", C_SURF2, C_TEXT, C_BORD_HI, function()
      local q = string.lower(string.gsub(flt, "^%s*(.-)%s*$", "%1"))
      if q ~= "" and st.queueCache then
        for k = 0, math.max(0, (st.queueTotal or 0) - 1) do
          local cp = st.queueCache[k]
          if cp and cp.slot > 0 and string.lower(cp.name or "") == q then
            if cp.qState == 0 or cp.qState == 3 then
              cp.qState = 1
              st.queueQueued = (st.queueQueued or 0) + 1
              sendCmd(K.CMD_RACE_QUEUE_ACT, cp.slot, 1, "Queued " .. cp.name, false)
              if (st.queueScope or 0) ~= 0 then st.queueCache = {} end
              lastPollTick = 0
            else
              setToast(cp.name .. (cp.qState == 2 and " is flying" or " already queued"), 120)
            end
            return
          end
        end
      end
      openKeyboard("queue_add", flt)
    end, true, "QUEUE_ADD_PILOT", true, 6)

    local total = st.queueTotal or 0
    local vis = 5
    local maxSc = math.max(0, total - vis)
    local sc = st.queueScroll or 0
    if sc > maxSc then sc = maxSc; st.queueScroll = sc end
    local hasBar = (total > vis)
    local rowW = hasBar and 452 or (LCD_W - 16)

    if total == 0 then
      if listActive == "queue" then listActive = nil end
      queueEditSlot = nil
      if focusIdx == 0 then focusIdx = fltIdx end
      drawBox(8, 75, LCD_W - 16, 165, C_SURF, C_BORDER, 8)
      local emptyMsg = flt ~= "" and ("No pilots match '" .. clipStr(flt, 14) .. "'  - tap + ADD PILOT")
        or (qScope == 1 and "No pilots currently queued"
          or (qScope == 2 and "No pilots currently flying"
            or (qScope == 3 and "No pilots marked away" or "Loading flight queue...")))
      lcd.drawText(24, 150, emptyMsg, C_MUTED + SMLSIZE)
    else
      if st.queuePendingList then
        st.queuePendingList = false
        listActive = "queue"
        listEnterFocus = true
      end
      local inQ = (listActive == "queue")
      local qBoxIdx = 0
      if not inQ then
        queueEditSlot = nil
        qBoxIdx = #buttons + 1
        buttons[qBoxIdx] = {
          x = 8, y = 75, w = rowW, h = 165,
          label = "QUEUE LIST", target = "QUEUE_LIST", bypass = true,
          wheelOnly = true,
          repaint = function(foc) _P.repaintBoxBorder(8, 75, rowW, 165, foc and C_ACCENT or C_BORDER, C_BG) end,
          action = function()
            st.queueReturnTarget = "QUEUE_LIST"
            listActive = "queue"
            listEnterFocus = true
          end,
        }
        if listRefocus == "queue" then
          listRefocus = nil
          local want = st.queueReturnTarget or "QUEUE_LIST"
          local found = qBoxIdx
          for bi = 1, #buttons do
            if buttons[bi].target == want then found = bi; break end
          end
          focusIdx = found
        elseif focusIdx == 0 then
          focusIdx = qBoxIdx
        end
      elseif listRefocus == "queue" then
        listRefocus = nil
      end
      local boxFoc = (not inQ) and (qBoxIdx > 0) and (focusIdx == qBoxIdx)
      drawBox(8, 75, rowW, 165, C_SURF, boxFoc and C_ACCENT or C_BORDER, 8)

      local qBaseIdx = #buttons + 1
      local function paintQueueListWindow(isScrollRepaint)
        local curSc = math.max(0, math.min(maxSc, st.queueScroll or 0))
        st.queueScroll = curSc
        if isScrollRepaint then
          for bi = #buttons, qBaseIdx, -1 do buttons[bi] = nil end
          lcd.drawFilledRectangle(9, 77, rowW - 2, 160, C_SURF)
          st.queueEditRepaint = nil
        end
        local rowChildBtns = {}
        for i = 1, math.min(vis, total - curSc) do
          local absIdx = curSc + i - 1
          local p = st.queueCache and st.queueCache[absIdx] or nil
          local hasPilot = p and p.slot and p.slot > 0 and p.name ~= "---"
          local ry = 77 + (i - 1) * 32
          local pObj = p
          local rIdx = #buttons + 1
          local rowEditing = hasPilot and (queueEditSlot == pObj.slot)
          buttons[rIdx] = {
            x = 12, y = ry, w = math.max(80, rowW - 180), h = 32,
            label = hasPilot and pObj.name or "...", target = "QPILOT_" .. tostring(i), bypass = true,
            isQueueRow = true, rowPos = i,
            touchOnly = not inQ, inActiveList = inQ,
            action = function()
              if hasPilot and pObj.qState ~= 2 then
                queueEditSlot = pObj.slot
                queueEditSub = 1
                focusIdx = rIdx
                uiDirty = true
              end
            end,
          }
          if (not isScrollRepaint) and inQ and listEnterFocus and i == 1 then
            listEnterFocus = false
            focusIdx = rIdx
          end
          if hasPilot and (pObj.qState or 0) ~= 2 then
            local qsInit = pObj.qState or 0
            local dx, dw = 8 + rowW - 170, 82
            if qsInit == 1 then
              rowChildBtns[#rowChildBtns + 1] = {
                x = dx - 2, y = ry, w = dw + 4, h = 32,
                label = "- Dequeue", target = "Q_DEQ_" .. tostring(i), bypass = true,
                touchOnly = true, keepFocus = true,
                action = function()
                  pObj.qState = 0
                  pObj.heatNum = 0
                  st.queueQueued = math.max(0, (st.queueQueued or 1) - 1)
                  queueEditSlot = nil; queueEditSub = 1
                  sendCmd(K.CMD_RACE_QUEUE_ACT, pObj.slot, 2, "Dequeued " .. (pObj.name or "Pilot"), false)
                  if (st.queueScope or 0) ~= 0 then st.queueCache = {} end
                  lastPollTick = 0
                  uiDirty = true
                end,
              }
            elseif qsInit == 0 then
              rowChildBtns[#rowChildBtns + 1] = {
                x = dx - 2, y = ry, w = dw + 4, h = 32,
                label = "+ Queue", target = "Q_ENQ_" .. tostring(i), bypass = true,
                touchOnly = true, keepFocus = true,
                action = function()
                  pObj.qState = 1
                  st.queueQueued = (st.queueQueued or 0) + 1
                  queueEditSlot = nil; queueEditSub = 1
                  sendCmd(K.CMD_RACE_QUEUE_ACT, pObj.slot, 1, "Queued " .. (pObj.name or "Pilot"), false)
                  if (st.queueScope or 0) ~= 0 then st.queueCache = {} end
                  lastPollTick = 0
                  uiDirty = true
                end,
              }
            end
            local swX, halfW = 8 + rowW - 82, 38
            rowChildBtns[#rowChildBtns + 1] = {
              x = swX - 2, y = ry, w = halfW + 2, h = 32,
              label = "AWY", target = "Q_AWY_" .. tostring(i), bypass = true,
              touchOnly = true, keepFocus = true,
              action = function()
                if pObj.qState ~= 3 then
                  if pObj.qState == 1 then
                    st.queueQueued = math.max(0, (st.queueQueued or 1) - 1)
                  end
                  pObj.qState = 3
                  pObj.heatNum = 0
                  queueEditSlot = nil; queueEditSub = 1
                  sendCmd(K.CMD_RACE_QUEUE_ACT, pObj.slot, 3, (pObj.name or "Pilot") .. " -> Away", false)
                  if (st.queueScope or 0) ~= 0 then st.queueCache = {} end
                  lastPollTick = 0
                  uiDirty = true
                end
              end,
            }
            rowChildBtns[#rowChildBtns + 1] = {
              x = swX + halfW, y = ry, w = halfW + 2, h = 32,
              label = "RDY", target = "Q_RDY_" .. tostring(i), bypass = true,
              touchOnly = true, keepFocus = true,
              action = function()
                if pObj.qState == 3 then
                  pObj.qState = 0
                  queueEditSlot = nil; queueEditSub = 1
                  sendCmd(K.CMD_RACE_QUEUE_ACT, pObj.slot, 4, (pObj.name or "Pilot") .. " -> Ready", false)
                  if (st.queueScope or 0) ~= 0 then st.queueCache = {} end
                  lastPollTick = 0
                  uiDirty = true
                end
              end,
            }
          end
          local function paintQueueFocus(foc, skipClear)
            if not skipClear or foc then
              lcd.drawFilledRectangle(11, ry + 6, 3, 20, foc and C_ACCENT or C_SURF)
            end
          end
          local function paintQueueRow(foc, clearSurf)
            local rowBg = C_SURF
            if clearSurf then
              lcd.drawFilledRectangle(9, ry, rowW - 2, 32, rowBg)
            end
            paintQueueFocus(foc, true)
            if hasPilot then
              local isEd = (queueEditSlot == pObj.slot)
              local qs = pObj.qState or 0
              local nmCol = (qs == 3) and C_MUTED or C_TEXT
              local badgeX = 8 + rowW - 252
              local nmMaxPx = (qs == 2) and (8 + rowW - 148 - 40) or (badgeX - 46)
              _P.drawPilotDot(30, ry + 16, _P.pilotColor(pObj.slot))
              lcd.drawText(40, vcenter(ry, 32, FH_STD), _P.clipToPx(pObj.name, math.max(96, nmMaxPx), BOLD, true), nmCol + BOLD)
              if qs == 2 then
                local fStr = (pObj.heatNum and pObj.heatNum > 0) and ("Flying · H" .. tostring(pObj.heatNum)) or "Flying"
                if pObj.ch and pObj.ch ~= "--" then fStr = fStr .. " · " .. pObj.ch end
                drawPill(8 + rowW - 140, ry + 5, 132, 22, fStr, C_GOOD, C_GOOD_BG, C_GOOD_BORD, rowBg, true)
              else
                if qs == 1 then
                  local hStr = (pObj.heatNum and pObj.heatNum > 0) and ("H" .. tostring(pObj.heatNum)) or "Queued"
                  if pObj.heatNum and pObj.heatNum > 0 and pObj.ch and pObj.ch ~= "--" then hStr = hStr .. " · " .. pObj.ch end
                  drawPill(badgeX, ry + 5, 76, 22, hStr, C_GOOD, C_GOOD_BG, C_GOOD_BORD, rowBg, true)
                  local dx, dw = 8 + rowW - 170, 82
                  local dFoc = isEd and (queueEditSub == 1)
                  drawBox(dx, ry + 5, dw, 22, C_SURF2, dFoc and C_ACCENT or C_BORD_HI, 5, rowBg)
                  lcd.drawText(dx + math.floor(dw / 2), vcenter(ry + 5, 22, FH_SML), "- Dequeue", C_TEXT + CENTER + SMLSIZE)
                else
                  local pTxt = tostring(pObj.packs or 0) .. ((pObj.packs == 1) and " pack" or " packs")
                  lcd.drawText(badgeX + 74, vcenter(ry, 32, FH_SML), pTxt, C_MUTED + RIGHT + SMLSIZE)
                  if qs == 0 then
                    local qx, qw = 8 + rowW - 170, 82
                    local qFoc = isEd and (queueEditSub == 1)
                    drawBox(qx, ry + 5, qw, 22, C_SURF2, qFoc and C_ACCENT or C_BORD_HI, 5, rowBg)
                    lcd.drawText(qx + math.floor(qw / 2), vcenter(ry + 5, 22, FH_SML), "+ Queue", C_TEXT + CENTER + SMLSIZE)
                  end
                end
                local isAway = (qs == 3)
                local swX, swY, swW = 8 + rowW - 82, ry + 5, 76
                local segFoc = isEd and ((isAway and queueEditSub == 1) or ((not isAway) and queueEditSub == 2))
                _P.drawMiniSegmented(swX, swY, swW, {
                  { lbl = "AWY", active = isAway, focused = false, theme = "warn" },
                  { lbl = "RDY", active = (not isAway), focused = false, theme = "good" },
                }, segFoc, getNetCtx().C, rowBg)
              end
            else
              lcd.drawText(26, vcenter(ry, 32, FH_STD), "...", C_MUTED)
            end
          end
          buttons[rIdx].repaint = paintQueueFocus
          if rowEditing then
            st.queueEditRepaint = function() paintQueueRow(true, true) end
          end
          paintQueueRow(inQ and (focusIdx == rIdx), false)
        end
        for ci = 1, #rowChildBtns do buttons[#buttons + 1] = rowChildBtns[ci] end
        if hasBar then
          local bx, by, bw, bh = 467, 75, 4, 165
          lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
          local thumbH = math.max(24, math.floor((bh - 2) * vis / total))
          local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * curSc / math.max(1, maxSc))
          lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, inQ and C_BORD_HI or C_BORDER)
        end
      end
      paintQueueListWindow(false)
      st.queueListRepaint = function() paintQueueListWindow(true) end
    end

  elseif tab == 7 then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    local tSub = st.trackSubTab or 1
    local tList = st.trackTimers or {}
    local titleStr = "Track Gates"
    if tSub == 2 then
      local scName = "All"
      if (st.trackRuleScope or 0) > 0 then
        for _, tm in ipairs(tList) do
          if tm.tid == st.trackRuleScope then scName = tm.label; break end
        end
      end
      titleStr = "Track Rules (" .. scName .. ")"
    end
    lcd.drawText(50, vcenter(0, 36, FH_STD), titleStr, C_TEXT + BOLD)
    drawSegmentedTabs({ "Gates", "Rules" }, tSub, function(idx)
      st.trackSubTab = idx
      ruleEdit = nil
      st.trackPendingGates = (idx == 1)
      listActive = (idx == 2) and "track_rules" or "track_gates"
      listEnterFocus = true
      st.trackReturnFocus = (idx == 1) and "Gates" or "Rules"
      focusIdx = 0
      lastPollTick = 0
      uiDirty = true
    end, 296, 176)

    local onTrack = {}
    for _, tm in ipairs(tList) do
      if tm.onTrack then onTrack[#onTrack + 1] = tm end
    end

    if tSub == 1 then
      -- Visual Track Strip (y=42..88): dashed line + dashed empty circle or colored timer circles
      drawBox(8, 42, LCD_W - 16, 46, C_SURF, C_BORDER, 8)
      lcd.drawLine(22, 65, LCD_W - 22, 65, DOTTED or 0x55, C_BORD_HI)
      if #onTrack == 0 then
        _P.drawTrackEmptyNode(math.floor(LCD_W / 2), 65, C_BORD_HI, C_SURF)
      else
        local stepX = math.min(72, math.floor(380 / math.max(1, #onTrack)))
        local startX = 240 - math.floor(((#onTrack - 1) * stepX) / 2)
        for gi, tm in ipairs(onTrack) do
          local cx = startX + (gi - 1) * stepX
          local col = tm.online and _P.pilotColor(tm.tid) or C_MUTED
          _P.drawTrackNode(cx, 65, tm.tid, tm.online, tm.isSF, col, C_SURF2, C_GOOD)
          lcd.drawText(cx, vcenter(52, 26, FH_SML), clipStr(tm.label, 3), (tm.online and C_TEXT or C_MUTED) + CENTER + SMLSIZE)
          if gi < #onTrack then
            drawChevron(cx + math.floor(stepX / 2), 65, 1, 3, C_MUTED)
          end
        end
      end

      -- Detected Timers & Track Order Card (y=94..242, enterable/exitable list)
      if #tList == 0 then
        if listActive == "track_gates" then listActive = nil end
      elseif st.trackPendingGates then
        st.trackPendingGates = false
        listActive = "track_gates"
        listEnterFocus = true
      end
      local inGates = (listActive == "track_gates") and (#tList > 0)
      local gBoxIdx = 0
      if not inGates and #tList > 0 then
        gBoxIdx = #buttons + 1
        buttons[gBoxIdx] = {
          x = 8, y = 94, w = LCD_W - 16, h = 148,
          label = "TIMERS LIST", target = "TRACK_GATES_LIST", bypass = true, wheelOnly = true,
          action = function()
            listActive = "track_gates"
            listEnterFocus = true
            st.trackReturnFocus = "TRACK_GATES_LIST"
            focusIdx = 0
            uiDirty = true
          end,
        }
        if listRefocus == "track_gates" then
          local ret = st.trackReturnFocus
          focusIdx = gBoxIdx
          if ret then
            for bi = 1, #buttons do
              if buttons[bi].target == ret or buttons[bi].label == ret then focusIdx = bi; break end
            end
          end
          listRefocus = nil
        end
      end
      local gCardBrd = ((not inGates) and gBoxIdx > 0 and focusIdx == gBoxIdx) and C_ACCENT or C_BORDER
      drawBox(8, 94, LCD_W - 16, 148, C_SURF, gCardBrd, 8)
      lcd.drawFilledRectangle(9, 95, LCD_W - 18, 20, C_BG)
      lcd.drawText(18, vcenter(95, 20, FH_SML), string.format("TIMERS (%d ON TRACK)", #onTrack), C_TEXT2 + SMLSIZE)
      lcd.drawText(LCD_W - 18, vcenter(95, 20, FH_SML), "ORDER & TRACK", C_TEXT2 + RIGHT + SMLSIZE)

      if #tList == 0 then
        if focusIdx == 0 then focusIdx = 2 end
        lcd.drawText(LCD_W / 2, 152, "No Timers Detected", C_TEXT + CENTER + BOLD)
        lcd.drawText(LCD_W / 2, 174, "Power on a timer or connect via USB / BLE / LAN", C_MUTED + CENTER + SMLSIZE)
      else
        local maxVis = 4
        local tSc = math.max(0, math.min(math.max(0, #tList - maxVis), st.trackScroll or 0))
        st.trackScroll = tSc
        if inGates and (listEnterFocus or focusIdx == 0) then
          listEnterFocus = false
          focusIdx = #buttons + 1
        end
        -- Resolve pending focus follow (auto-scrolls to keep the moved timer visible & survives in-flight polls!)
        if inGates and st.trackFollowFocus then
          if st.trackFollowFocus.untilTick and now >= st.trackFollowFocus.untilTick then
            st.trackFollowFocus = nil
          else
            local wantTid = st.trackFollowFocus.tid
            local wantKind = st.trackFollowFocus.kind
            for li = 1, #tList do
              if tList[li].tid == wantTid then
                if li <= tSc then
                  tSc = math.max(0, li - 1)
                  st.trackScroll = tSc
                elseif li > tSc + maxVis then
                  tSc = math.min(math.max(0, #tList - maxVis), li - maxVis)
                  st.trackScroll = tSc
                end
                break
              end
            end
            local scanIdx = #buttons
            for vi = 1, math.min(maxVis, #tList - tSc) do
              local tm = tList[tSc + vi]
              local idxSf, idxUp, idxDn, idxRem, idxAdd
              if tm.onTrack then
                scanIdx = scanIdx + 1; idxSf = scanIdx
                scanIdx = scanIdx + 1; idxUp = scanIdx
                scanIdx = scanIdx + 1; idxDn = scanIdx
                scanIdx = scanIdx + 1; idxRem = scanIdx
              else
                scanIdx = scanIdx + 1; idxAdd = scanIdx
              end
              if tm.tid == wantTid then
                if wantKind == "up" then
                  focusIdx = idxUp or idxRem or focusIdx
                elseif wantKind == "down" then
                  focusIdx = idxDn or idxRem or focusIdx
                elseif wantKind == "sf" then
                  focusIdx = idxSf or idxRem or focusIdx
                else
                  focusIdx = idxRem or idxAdd or focusIdx
                end
                break
              end
            end
          end
        end
        local function reindexLocalTrack()
          local onL, offL = {}, {}
          for _, item in ipairs(tList) do
            if item.onTrack then onL[#onL + 1] = item else offL[#offL + 1] = item end
          end
          table.sort(offL, function(a, b) return a.tid < b.tid end)
          local out = {}
          local hasAnySF = false
          for k, item in ipairs(onL) do
            item.pos1 = k
            if item.isSF then hasAnySF = true end
            out[#out + 1] = item
          end
          if not hasAnySF and #onL > 0 then
            onL[1].isSF = true
          end
          for _, item in ipairs(offL) do
            item.pos1 = 0
            item.isSF = false
            out[#out + 1] = item
          end
          st.trackTimers = out
        end
        for vi = 1, math.min(maxVis, #tList - tSc) do
          local tm = tList[tSc + vi]
          local ry = 116 + (vi - 1) * 31
          local isStart = tm.onTrack and tm.isSF
          local canUp = tm.onTrack and (tm.pos1 > 1)
          local canDn = tm.onTrack and (tm.pos1 > 0 and tm.pos1 < #onTrack)
          local tid = tm.tid
          local tLbl = tm.label
          local listPos = tSc + vi
          local edgeFlash = (st.trackEdgeFlash ~= nil and st.trackEdgeFlash.tid == tid and now < st.trackEdgeFlash.untilTick)
          local rowBg = edgeFlash and C_ACC_BG or C_SURF
          if edgeFlash then
            lcd.drawFilledRectangle(9, ry, LCD_W - 18, 30, C_ACC_BG)
          end
          if vi > 1 then
            lcd.drawLine(14, ry, LCD_W - 14, ry, DOTTED or 0x55, C_BORDER)
          end

          -- Checkered flag on EVERY timer row (green on active Start/Finish; always focusable on on-track gates so focus stays put on toggle)
          local function paintSf(foc)
            local sfBg = isStart and C_GOOD_BG or (foc and C_ACC_BG or C_BG)
            local sfBrd = foc and C_ACCENT or (isStart and C_GOOD_BORD or C_BORDER)
            drawBox(18, ry + 5, 22, 20, sfBg, sfBrd, 4, rowBg)
            _P.drawCheckeredFlag(23, ry + 10, isStart and C_GOOD or (foc and C_ACCENT or C_MUTED))
          end
          if tm.onTrack then
            local sfIdx = #buttons + 1
            buttons[sfIdx] = {
              x = 18, y = ry + 5, w = 22, h = 20, label = "SF_" .. tostring(tid), target = "TRK_SF_" .. tostring(tid),
              inActiveList = inGates, touchOnly = not inGates,
              repaint = (inGates and not edgeFlash) and paintSf or nil,
              action = function()
                listActive = "track_gates"
                st.trackFollowFocus = { tid = tid, kind = "sf", untilTick = getTime() + 150 }
                if not isStart then
                  for _, item in ipairs(tList) do item.isSF = (item.tid == tid) end
                  sendCmd(K.CMD_TRACK_GATE_ACT, tid, 6, tLbl .. " set as Start/Finish", false)
                end
              end,
            }
            paintSf(inGates and focusIdx == sfIdx)
          else
            paintSf(false)
          end

          -- Timer color LED + label + ON/OFF badge + battery
          _P.drawSmallPilotDot(51, ry + 15, tm.online and _P.pilotColor(tid) or C_MUTED)
          lcd.drawText(60, vcenter(ry, 31, FH_STD), clipStr(tLbl, 4), (tm.online and C_TEXT or C_MUTED) + BOLD)
          drawPill(96, ry + 6, 36, 18, tm.online and "ON" or "OFF",
            tm.online and C_GOOD or C_MUTED,
            tm.online and C_GOOD_BG or C_SURF2,
            tm.online and C_GOOD_BORD or C_BORDER, rowBg, true)
          if tm.online and tm.batt <= 100 then
            lcd.drawText(140, vcenter(ry, 31, FH_SML), tostring(tm.batt) .. "%", C_MUTED + SMLSIZE)
          end

          -- Right-aligned action controls: [▲] [▼] [−] when on-track (always enabled; edge flashes row), or identical [+] pinned on right
          local addTinyIconBtn = function(bx, by, bw, bh, glyph, hitKey, fn)
            local idx = #buttons + 1
            local gcx, gcy = bx + math.floor(bw / 2), by + math.floor(bh / 2)
            local function paintTiny(foc)
              drawBox(bx, by, bw, bh, foc and C_ACC_BG or C_SURF2, foc and C_ACCENT or C_BORD_HI, 5, rowBg)
              _P.drawTinyBtnGlyph(gcx, gcy, glyph, foc and C_ACCENT or C_TEXT)
            end
            buttons[idx] = {
              x = bx, y = by, w = bw, h = bh, label = hitKey, target = hitKey,
              inActiveList = inGates, touchOnly = not inGates,
              repaint = (inGates and not edgeFlash) and paintTiny or nil,
              action = function() listActive = "track_gates"; fn() end,
            }
            paintTiny(inGates and focusIdx == idx)
          end

          local swapLocalTrackOrder = function(curIdx, dstIdx)
            if curIdx < 1 or dstIdx < 1 or curIdx > #tList or dstIdx > #tList then return end
            tList[curIdx], tList[dstIdx] = tList[dstIdx], tList[curIdx]
            reindexLocalTrack()
          end

          if tm.onTrack then
            addTinyIconBtn(366, ry + 3, 28, 24, "up", "TRK_UP_" .. tostring(tid), function()
              local nowT = getTime()
              st.trackFollowFocus = { tid = tid, kind = "up", untilTick = nowT + 150 }
              if canUp then
                -- Beat 1: flash source row (0..100ms), then swap & Beat 2: flash landing row (100..260ms)
                st.trackEdgeFlash = {
                  tid = tid, swapAt = nowT + 10, untilTick = nowT + 26,
                  swapFn = function() swapLocalTrackOrder(listPos, listPos - 1) end,
                }
                sendCmd(K.CMD_TRACK_GATE_ACT, tid, 3, "Moved " .. tLbl .. " up", false)
                uiDirty = true
              else
                st.trackEdgeFlash = { tid = tid, untilTick = nowT + 20 }
                uiDirty = true
              end
            end)
            addTinyIconBtn(399, ry + 3, 28, 24, "down", "TRK_DN_" .. tostring(tid), function()
              local nowT = getTime()
              st.trackFollowFocus = { tid = tid, kind = "down", untilTick = nowT + 150 }
              if canDn then
                -- Beat 1: flash source row (0..100ms), then swap & Beat 2: flash landing row (100..260ms)
                st.trackEdgeFlash = {
                  tid = tid, swapAt = nowT + 10, untilTick = nowT + 26,
                  swapFn = function() swapLocalTrackOrder(listPos, listPos + 1) end,
                }
                sendCmd(K.CMD_TRACK_GATE_ACT, tid, 4, "Moved " .. tLbl .. " down", false)
                uiDirty = true
              else
                st.trackEdgeFlash = { tid = tid, untilTick = nowT + 20 }
                uiDirty = true
              end
            end)
            addTinyIconBtn(432, ry + 3, 30, 24, "minus", "TRK_REM_" .. tostring(tid), function()
              st.trackFollowFocus = { tid = tid, kind = "toggle", untilTick = getTime() + 150 }
              tm.onTrack = false
              reindexLocalTrack()
              sendCmd(K.CMD_TRACK_GATE_ACT, tid, 2, "Removed " .. tLbl, false)
            end)
          else
            addTinyIconBtn(432, ry + 3, 30, 24, "plus", "TRK_ADD_" .. tostring(tid), function()
              st.trackFollowFocus = { tid = tid, kind = "toggle", untilTick = getTime() + 150 }
              tm.onTrack = true
              reindexLocalTrack()
              sendCmd(K.CMD_TRACK_GATE_ACT, tid, 1, "Added " .. tLbl .. " to track", false)
            end)
          end
        end
      end
    else
      -- Rules Sub-tab with All Timers | T1 (S/F) | T2 | T3 Scope Bar
      local scopeTID = st.trackRuleScope or 0
      local ovMask = st.trackOvMask or 0
      local scopeShift = bit32.lshift(bit32.band(scopeTID, 0x07), 4)

      drawBox(8, 42, LCD_W - 16, 36, C_SURF, C_BORDER, 7)
      lcd.drawText(16, vcenter(42, 36, FH_SML), "SCOPE", C_MUTED + SMLSIZE)
      local scopeItems = { { tid = 0, lbl = "All", multiDot = true } }
      for _, tm in ipairs(onTrack) do
        scopeItems[#scopeItems + 1] = {
          tid = tm.tid,
          lbl = tm.label,
          dot = tm.online and _P.pilotColor(tm.tid) or C_MUTED,
          hasOv = tm.hasOv,
        }
      end
      local sx = 72
      for _, sc in ipairs(scopeItems) do
        local isAct = (scopeTID == sc.tid)
        local txtW = _P.measureTextW(sc.lbl, SMLSIZE, false)
        local ovExtra = sc.hasOv and 11 or 0
        local pw = math.max(52, txtW + 24 + ovExtra)
        if sx + pw <= LCD_W - 14 then
          local scId, scItem, pX, pW = sc.tid, sc, sx, pw
          local bIdx = #buttons + 1
          local cW = 11 + txtW + ovExtra
          local cX = pX + math.floor((pW - cW) / 2)
          local function paintScope(foc)
            local bBrd = foc and C_ACCENT or (isAct and C_BORD_HI or C_SURF)
            drawBox(pX, 47, pW, 26, isAct and C_SURF3 or C_SURF, bBrd, 5, C_SURF)
            if scItem.multiDot then
              _P.drawMultiColorDot(cX + 3, 60)
            else
              _P.drawPilotDot(cX + 3, 60, scItem.dot)
            end
            lcd.drawText(cX + 11, vcenter(47, 26, FH_SML), scItem.lbl, (isAct and C_TEXT or C_TEXT2) + SMLSIZE)
            if scItem.hasOv then
              _P.drawTinyBtnGlyph(cX + 11 + txtW + 6, 60, "pencil", C_SEM.INFO)
            end
          end
          buttons[bIdx] = {
            x = pX, y = 47, w = pW, h = 26, label = scItem.lbl, target = "TRK_SCOPE_" .. tostring(scId), bypass = true,
            repaint = (listActive ~= "track_rules") and paintScope or nil,
            action = function()
              st.trackRuleScope = scId
              ruleEdit = nil
              listActive = "track_rules"
              listEnterFocus = true
              st.trackReturnFocus = "TRK_SCOPE_" .. tostring(scId)
              focusIdx = 0
              lastPollTick = 0
              uiDirty = true
            end,
          }
          paintScope(listActive ~= "track_rules" and focusIdx == bIdx)
          sx = sx + pw + 5
        end
      end

      local showRfSens = (st.hasRfSens ~= false)
      local inRules = (listActive == "track_rules")
      local rBoxIdx = 0
      if not inRules then
        rBoxIdx = #buttons + 1
        buttons[rBoxIdx] = {
          x = 8, y = 84, w = LCD_W - 16, h = showRfSens and 156 or 126,
          label = "RULES LIST", target = "TRACK_RULES_LIST", bypass = true, wheelOnly = true,
          action = function()
            listActive = "track_rules"
            listEnterFocus = true
            st.trackReturnFocus = "TRACK_RULES_LIST"
            focusIdx = 0
            uiDirty = true
          end,
        }
        if listRefocus == "track_rules" then
          local ret = st.trackReturnFocus
          focusIdx = rBoxIdx
          if ret then
            for bi = 1, #buttons do
              if buttons[bi].target == ret or buttons[bi].label == ret then focusIdx = bi; break end
            end
          end
          listRefocus = nil
        end
      end
      if inRules and (listEnterFocus or (focusIdx == 0 and ruleEdit == nil)) then
        listEnterFocus = false
        focusIdx = #buttons + 1
      end
      local rCardBrd = ((not inRules) and rBoxIdx > 0 and focusIdx == rBoxIdx) and C_ACCENT or C_BORDER
      drawBox(8, 84, LCD_W - 16, showRfSens and 156 or 126, C_SURF, rCardBrd, 8)

      local function addRuleResetBtn(rx, ry, fieldNum, hitKey, outerBg)
        local rstIdx = #buttons + 1
        local function paintRst(rFoc)
          drawBox(rx, ry, 22, 22, outerBg, rFoc and C_ACCENT or outerBg, 4, outerBg)
          _P.drawTinyBtnGlyph(rx + 11, ry + 11, "reset", rFoc and C_ACCENT or C_SEM.INFO)
        end
        buttons[rstIdx] = {
          x = rx, y = ry, w = 22, h = 22, label = hitKey, target = hitKey,
          inActiveList = inRules, touchOnly = not inRules,
          repaint = (inRules and ruleEdit == nil) and paintRst or nil,
          action = function()
            listActive = "track_rules"
            ruleEdit = nil
            sendCmd(K.CMD_RACE_TRACK_RULE, 0xFF, scopeShift + fieldNum, "Reset override", false)
            lastPollTick = 0
          end,
        }
        local rFoc = (inRules and focusIdx == rstIdx)
        if rFoc then drawBox(rx, ry, 22, 22, outerBg, C_ACCENT, 4, outerBg) end
        _P.drawTinyBtnGlyph(rx + 11, ry + 11, "reset", rFoc and C_ACCENT or C_SEM.INFO)
      end

      local numRows = {
        {
          key = "minLap", lbl = "Min Lap Time", target = "RULE_MINLAP", ovBit = 0x01, fieldNum = 1,
          val = (ruleEdit and ruleEdit.key == "minLap") and ruleEdit.val or (st.minLapSec or 4),
          fmt = function(v) return tostring(v) .. "s" end,
          step = 1, min = 2, max = 120,
          commit = function(v) st.minLapSec = v; sendCmd(K.CMD_RACE_TRACK_RULE, v, scopeShift + 1, "Min-Lap " .. v .. "s", false) end,
        },
        {
          key = "maxLap", lbl = "Max Lap Time", target = "RULE_MAXLAP", ovBit = 0x02, fieldNum = 3,
          val = (ruleEdit and ruleEdit.key == "maxLap") and ruleEdit.val or (st.maxLapSec or 0),
          fmt = function(v) return (v <= 0) and "OFF" or (tostring(v) .. "s") end,
          step = 5, min = 0, max = 300,
          commit = function(v)
            st.maxLapSec = v
            sendCmd(K.CMD_RACE_TRACK_RULE, math.floor(v / 5), scopeShift + 3, v <= 0 and "Max-Lap OFF" or ("Max-Lap " .. v .. "s"), false)
          end,
        },
        {
          key = "minCross", lbl = "Min Crossing", target = "RULE_MINCROSS", ovBit = 0x04, fieldNum = 4,
          val = (ruleEdit and ruleEdit.key == "minCross") and ruleEdit.val or (st.minCrossCs or 10),
          fmt = function(v) return string.format("%.2fs", v / 100.0) end,
          step = 5, min = 0, max = 200,
          commit = function(v)
            st.minCrossCs = v
            sendCmd(K.CMD_RACE_TRACK_RULE, v, scopeShift + 4, string.format("Min-Cross %.2fs", v / 100.0), false)
          end,
        },
      }

      for i = 1, #numRows do
        local r = numRows[i]
        local ry = 87 + (i - 1) * 29
        local editing = (ruleEdit ~= nil and ruleEdit.key == r.key)
        local isCust = (scopeTID > 0) and bit32.btest(ovMask, r.ovBit)
        local rstX = 34 + _P.measureTextW(r.lbl, BOLD, true) + 10
        local rIdx = #buttons + 1
        local rowAction = function()
          listActive = "track_rules"
          if ruleEdit and ruleEdit.key == r.key then
            local v = ruleEdit.val
            ruleEdit = nil
            r.commit(v)
          else
            ruleEdit = { key = r.key, val = r.val, step = r.step, min = r.min, max = r.max }
          end
        end
        local function paintNumVal(v, isEd, outer)
          drawBox(372, ry + 2, 86, 23, isEd and C_ACC_BG or C_SURF2, isEd and C_ACCENT or (isCust and C_SEM.INFO_BORD or C_BORD_HI), 5, outer)
          lcd.drawText(415, vcenter(ry + 2, 23, FH_SML), r.fmt(v), (isEd and C_ACCENT or (isCust and C_SEM.INFO or C_TEXT)) + CENTER + SMLSIZE)
        end
        local function paintNumRow(foc)
          local rBg = foc and C_SURF2 or C_SURF
          lcd.drawFilledRectangle(9, ry, LCD_W - 18, 28, rBg)
          if foc then lcd.drawFilledRectangle(14, ry + 5, 3, 18, C_ACCENT) end
          lcd.drawText(34, vcenter(ry, 28, FH_STD), r.lbl, C_TEXT + BOLD)
          if isCust then _P.drawTinyBtnGlyph(rstX + 11, ry + 14, "reset", C_SEM.INFO) end
          paintNumVal(r.val, false, rBg)
        end
        buttons[rIdx] = {
          x = 12, y = ry, w = isCust and (rstX - 14) or (LCD_W - 24), h = 28,
          label = r.lbl, target = r.target, inActiveList = inRules, touchOnly = not inRules,
          repaint = (inRules and ruleEdit == nil) and paintNumRow or nil,
          action = rowAction,
        }
        if isCust then
          buttons[#buttons + 1] = {
            x = rstX + 26, y = ry, w = (LCD_W - 12) - (rstX + 26), h = 28,
            label = r.lbl, target = r.target .. "_VAL", touchOnly = true, action = rowAction,
          }
        end
        local foc = inRules and (ruleEdit == nil) and (focusIdx == rIdx)
        local rBg = foc and C_SURF2 or C_SURF
        if foc then lcd.drawFilledRectangle(9, ry, LCD_W - 18, 28, C_SURF2) end
        if editing or foc then lcd.drawFilledRectangle(14, ry + 5, 3, 18, C_ACCENT) end
        lcd.drawText(34, vcenter(ry, 28, FH_STD), r.lbl, C_TEXT + BOLD)
        if isCust then
          addRuleResetBtn(rstX, ry + 3, r.fieldNum, "RST_" .. r.key, rBg)
        end
        paintNumVal(r.val, editing, rBg)
        if editing then
          ruleEdit.repaint = function(v) paintNumVal(v, true, C_SURF) end
        end
      end

      -- Row 4: Beep on Cross
      local beepY = 87 + 3 * 29
      local beepEditing = (ruleEdit ~= nil and ruleEdit.key == "beepMode")
      local beepVal = beepEditing and ruleEdit.val or (st.beepMode or 1)
      local isSimpleBeep = (st.beepSimple == true)
      local isBeepCust = (scopeTID > 0) and bit32.btest(ovMask, 0x08)
      local beepOpts = isSimpleBeep
        and { { code = 0, lbl = "OFF", toast = "Beep OFF" }, { code = 2, lbl = "ON", toast = "Beep ON" } }
        or  { { code = 0, lbl = "OFF", toast = "Beep OFF" }, { code = 1, lbl = "ENT", toast = "Beep ENTER" }, { code = 2, lbl = "PK", toast = "Beep PEAK" }, { code = 3, lbl = "EXT", toast = "Beep EXIT" } }
      local segW = isSimpleBeep and 104 or 176
      local cellW = math.floor(segW / #beepOpts)
      local segX = 458 - segW
      local beepRstX = 34 + _P.measureTextW("Beep on Cross", BOLD, true) + 10
      local bRowIdx = #buttons + 1
      local function paintBeepSeg(curVal, isEd, outer)
        local segItems = {}
        for oi, opt in ipairs(beepOpts) do
          local isOn = isSimpleBeep
            and ((opt.code == 0 and curVal == 0) or (opt.code ~= 0 and curVal ~= 0))
            or (curVal == opt.code)
          segItems[oi] = { lbl = opt.lbl, active = isOn, focused = (isEd and isOn), good = (isSimpleBeep and isOn and opt.code ~= 0) }
        end
        _P.drawMiniSegmented(segX, beepY + 3, segW, segItems, isEd, getNetCtx().C, outer)
      end
      local function paintBeepRow(foc)
        local rBg = foc and C_SURF2 or C_SURF
        lcd.drawFilledRectangle(9, beepY, LCD_W - 18, 28, rBg)
        if foc then lcd.drawFilledRectangle(14, beepY + 5, 3, 18, C_ACCENT) end
        lcd.drawText(34, vcenter(beepY, 28, FH_STD), "Beep on Cross", C_TEXT + BOLD)
        if isBeepCust then _P.drawTinyBtnGlyph(beepRstX + 11, beepY + 14, "reset", C_SEM.INFO) end
        paintBeepSeg(beepVal, false, rBg)
      end
      buttons[bRowIdx] = {
        x = 12, y = beepY, w = (isBeepCust and (beepRstX - 14) or (segX - 16)), h = 28,
        label = "Beep on Cross", target = "RULE_BEEPMODE", inActiveList = inRules, touchOnly = not inRules,
        repaint = (inRules and ruleEdit == nil) and paintBeepRow or nil,
        action = function()
          listActive = "track_rules"
          if beepEditing then
            local v = ruleEdit.val
            ruleEdit = nil
            st.beepMode = v
            sendCmd(K.CMD_RACE_TRACK_RULE, v, scopeShift + 5, (v == 0) and "Beep OFF" or (isSimpleBeep and "Beep ON" or ("Beep " .. (({[1]="ENTER",[2]="PEAK",[3]="EXIT"})[v] or "ON"))), false)
          elseif isSimpleBeep then
            local nxt = (beepVal == 0) and 2 or 0
            st.beepMode = nxt
            sendCmd(K.CMD_RACE_TRACK_RULE, nxt, scopeShift + 5, nxt == 0 and "Beep OFF" or "Beep ON", false)
          else
            ruleEdit = { key = "beepMode", val = beepVal, step = 1, min = 0, max = 3 }
          end
        end,
      }
      local bFoc = inRules and (ruleEdit == nil) and (focusIdx == bRowIdx)
      if bFoc then lcd.drawFilledRectangle(9, beepY, LCD_W - 18, 28, C_SURF2) end
      if beepEditing or bFoc then lcd.drawFilledRectangle(14, beepY + 5, 3, 18, C_ACCENT) end
      lcd.drawText(34, vcenter(beepY, 28, FH_STD), "Beep on Cross", C_TEXT + BOLD)
      if isBeepCust then
        addRuleResetBtn(beepRstX, beepY + 3, 5, "RST_beepMode", bFoc and C_SURF2 or C_SURF)
      end
      paintBeepSeg(beepVal, beepEditing, bFoc and C_SURF2 or C_SURF)
      if beepEditing then
        ruleEdit.repaint = function(v) paintBeepSeg(v, true, C_SURF) end
      end
      for oi, opt in ipairs(beepOpts) do
        local ox = segX + (oi - 1) * cellW
        local cCode, cToast = opt.code, opt.toast
        buttons[#buttons + 1] = {
          x = ox, y = beepY, w = cellW, h = 28,
          label = opt.lbl, target = "BEEP_" .. opt.lbl, touchOnly = true, keepFocus = true,
          action = function()
            ruleEdit = nil
            st.beepMode = cCode
            sendCmd(K.CMD_RACE_TRACK_RULE, cCode, scopeShift + 5, cToast, false)
          end,
        }
      end

      if showRfSens then
        local rfY = 87 + 4 * 29
        local rfVal = (ruleEdit and ruleEdit.key == "rfSens") and ruleEdit.val or (st.rfSensPct or 50)
        local rfEdit = (ruleEdit ~= nil and ruleEdit.key == "rfSens")
        local isRfCust = (scopeTID > 0) and bit32.btest(ovMask, 0x10)
        local trackX, trackW, trackY, trackH = 282, 130, rfY + 11, 6
        local rfIdx = #buttons + 1
        local function pctFromTouch(t)
          if not t or not t.x then return nil end
          local raw = (t.x - trackX) / trackW
          if raw < 0 then raw = 0 elseif raw > 1 then raw = 1 end
          return math.floor((raw * 100 + 2.5) / 5) * 5
        end
        local rfRstX = 34 + _P.measureTextW("RF Sensitivity", BOLD, true) + 10
        local rfAction = function(t)
          listActive = "track_rules"
          local p = pctFromTouch(t)
          if p ~= nil and t and t.x and t.x >= (trackX - 8) and t.x <= (trackX + trackW + 8) then
            ruleEdit = nil
            st.rfSensPct = p
            sendCmd(K.CMD_RACE_TRACK_RULE, p, scopeShift + 2, "RF Sens " .. p .. "%", false)
          elseif ruleEdit and ruleEdit.key == "rfSens" then
            local v = ruleEdit.val
            ruleEdit = nil
            st.rfSensPct = v
            sendCmd(K.CMD_RACE_TRACK_RULE, v, scopeShift + 2, "RF Sens " .. v .. "%", false)
          else
            ruleEdit = { key = "rfSens", val = st.rfSensPct or 50, step = 5, min = 0, max = 100 }
          end
        end
        local function paintRfSlider(v, isEd, outer, clearBg)
          if clearBg then
            lcd.drawFilledRectangle(trackX - 7, rfY + 1, (LCD_W - 10) - (trackX - 7), 26, outer)
          end
          drawBox(trackX, trackY, trackW, trackH, C_BG, C_BORDER, 3, outer)
          local fillW = math.floor(trackW * math.max(0, math.min(100, v)) / 100)
          if fillW >= 4 then
            lcd.drawFilledRectangle(trackX + 1, trackY + 1, math.max(2, fillW - 2), trackH - 2, isRfCust and C_SEM.INFO or C_BORD_HI)
          end
          local knobX = trackX + fillW
          local knobHot = isEd or (outer == C_SURF2)
          drawBox(knobX - 5, trackY - 5, 10, 16, knobHot and C_ACCENT or C_TEXT2, knobHot and C_ACCENT or C_BORD_HI, 3, outer)
          lcd.drawText(458, vcenter(rfY, 28, FH_SML), tostring(v) .. "%", (isEd and C_ACCENT or (isRfCust and C_SEM.INFO or C_TEXT)) + RIGHT + SMLSIZE)
        end
        local function paintRfRow(foc)
          local rfRowBg = foc and C_SURF2 or C_SURF
          lcd.drawFilledRectangle(9, rfY, LCD_W - 18, 28, rfRowBg)
          if foc then lcd.drawFilledRectangle(14, rfY + 5, 3, 18, C_ACCENT) end
          lcd.drawText(34, vcenter(rfY, 28, FH_STD), "RF Sensitivity", C_TEXT + BOLD)
          if isRfCust then _P.drawTinyBtnGlyph(rfRstX + 11, rfY + 14, "reset", C_SEM.INFO) end
          paintRfSlider(rfVal, false, rfRowBg, false)
        end
        buttons[rfIdx] = {
          x = 12, y = rfY, w = isRfCust and (rfRstX - 14) or (LCD_W - 24), h = 28,
          label = "RF Sensitivity", target = "RULE_RFSENS", inActiveList = inRules, touchOnly = not inRules,
          isRfSlider = true, trackX = trackX, trackW = trackW,
          repaint = (inRules and ruleEdit == nil) and paintRfRow or nil,
          action = rfAction,
        }
        if isRfCust then
          buttons[#buttons + 1] = {
            x = rfRstX + 26, y = rfY, w = (LCD_W - 12) - (rfRstX + 26), h = 28,
            label = "RF Sensitivity", target = "RULE_RFSENS_VAL", touchOnly = true,
            isRfSlider = true, trackX = trackX, trackW = trackW, action = rfAction,
          }
        end
        local rfFoc = inRules and (ruleEdit == nil) and (focusIdx == rfIdx)
        local rfRowBg = rfFoc and C_SURF2 or C_SURF
        if rfFoc then lcd.drawFilledRectangle(9, rfY, LCD_W - 18, 28, C_SURF2) end
        if rfEdit or rfFoc then lcd.drawFilledRectangle(14, rfY + 5, 3, 18, C_ACCENT) end
        lcd.drawText(34, vcenter(rfY, 28, FH_STD), "RF Sensitivity", C_TEXT + BOLD)
        if isRfCust then
          addRuleResetBtn(rfRstX, rfY + 3, 2, "RST_rfSens", rfRowBg)
        end
        paintRfSlider(rfVal, rfEdit, rfRowBg, false)
        if rfEdit then
          ruleEdit.repaint = function(v) paintRfSlider(v, true, C_SURF, true) end
        end
      end
    end
  elseif tab == 8 then
    if not st.sigMod then
      local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua", "bt")
      if fn then st.sigMod = fn() end
    end
    if st.sigMod and not st.sig then st.sig = st.sigMod.newState() end
    if st.sigMod and st.sig then
      st.sigMod.drawColor(st.sig, {
        _P = _P, LCD_W = LCD_W, BOLD = BOLD,
        SMLSIZE = SMLSIZE,
        C = {
          BG = C_BG, SURF = C_SURF, SURF2 = C_SURF2, BORDER = C_BORDER, BORD_HI = C_BORD_HI,
          TEXT = C_TEXT, TEXT2 = C_TEXT2, MUTED = C_MUTED, ACCENT = C_ACCENT,
          GREEN = C_GOOD, GREEN_BG = C_GOOD_BG, RED = C_BAD, RED_BG = C_BAD_BG,
          BLUE = C_SEM.INFO, AMBER = C_WARN,
          PAUSE = C_SEM.PAUSE, PAUSE_BG = C_SEM.PAUSE_BG, PAUSE_BORD = C_SEM.PAUSE_BORD,
        },
        drawBox = drawBox, drawPill = drawPill, addBtn = addBtn, addNavBtn = addNavBtn,
        buttons = buttons,
        getFocusIdx = function() return focusIdx end,
        setFocusIdx = function(v) focusIdx = v end,
        resolveName = function(slot)
          if st.roster then
            for _, r in pairs(st.roster) do
              if r and r.slot == slot and r.name and r.name ~= "" then return r.name end
            end
          end
          local hc = st.heatCache and st.heatCache[(st.heatIdx or 1) - 1]
          if hc and hc.seats then
            for i = 1, 4 do
              if hc.seats[i] and hc.seats[i].slot == slot and hc.seats[i].name ~= "" then
                return hc.seats[i].name
              end
            end
          end
          return nil
        end,
        onBack = function()
          if st.sigMod and st.sig then st.sigMod.resetBuffers(st.sig) end
          goBack()
        end,
        onScopeChange = function() focusIdx = 0; lastPollTick = 0; uiDirty = true end,
        onNudgeThresh = function(slotIdx, delta, isExit)
          local verb = isExit and ((delta > 0) and 10 or 9) or ((delta > 0) and 8 or 7)
          local lbl = (isExit and "Exit " or "Enter ") .. ((delta > 0) and "+1 dBm" or "-1 dBm")
          sendCmd(K.CMD_TRACK_GATE_ACT, slotIdx or 0, verb, lbl, false)
        end,
        onResetThresh = function(slotIdx)
          sendCmd(K.CMD_TRACK_GATE_ACT, slotIdx or 0, 11, "Reset to All", false)
        end,
      })
    end
  elseif tab == 9 then
    st.drawPilotActionsPage()
  elseif tab == 10 then
    _P.drawDirSwitchSettings({
      title = "Director Settings",
      buttons = buttons, getFocus = function() return focusIdx end, setFocus = function(v) focusIdx = v end,
      drawBox = drawBox, drawPill = drawPill, onBack = goBack,
      addBackBtn = function(x, y, w, h, fn) addNavBtn(x, y, w, h, "", -1, C_SURF, C_TEXT2, C_BORDER, fn, true, "BACK", true, 6, C_SURF) end,
      onEditToggle = function() uiDirty = true end,
      onChanged = function(which, sw, toastTxt)
        if toastTxt then
          setToast(toastTxt, 140)
        else
          local lbl = (which == "estop") and "Emergency Stop" or "Start / Stop Heat"
          setToast(sw == "OFF" and (lbl .. " disabled") or (lbl .. " -> " .. sw), 140)
        end
        uiDirty = true
      end,
      C = { SURF=C_SURF, SURF2=C_SURF2, BORDER=C_BORDER, BORD_HI=C_BORD_HI, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, ACC_BG=C_ACC_BG, GOOD=C_GOOD, GOOD_BG=C_GOOD_BG, GOOD_BORD=C_GOOD_BORD, BAD=C_BAD },
    })
  elseif tab == 11 then
    local tot = st.statTotal or 0
    local maxSc = math.max(0, tot - 5)
    if (st.statScroll or 0) > maxSc then st.statScroll = maxSc end
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Standings", C_TEXT + BOLD)
    drawPill(358, 6, 114, 24, tot > 0 and (tostring(tot) .. " PILOTS") or "--", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
    local function paintStatListWindow(isScroll)
      local curSc = math.max(0, math.min(maxSc, st.statScroll or 0))
      st.statScroll = curSc
      _P.drawStandingsTable({
        LCD_W = LCD_W,
        totalPilots = tot,
        scroll = curSc,
        cutline = st.cutline or 0,
        isQualCut = st.isQualCut == true,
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
          local r = st.statCache and st.statCache[absIdx]
          if (not r) and st.stats and i <= (st.statCount or 0) and st.stats[i] and st.stats[i].rank == absIdx + 1 then
            r = st.stats[i]
          end
          return r
        end,
      })
    end
    paintStatListWindow(false)
    st.statListRepaint = function() paintStatListWindow(true) end
  end

  if tab ~= 8 then
    local msg = (toastMsg ~= "" and now < toastUntil) and toastMsg
      or (tab == 10 and (_P.isDirSwitchEditing() and "Flip any switch to bind  |  Wheel to pick  |  Enter to save" or "Start/Stop disabled while armed  |  E-Stop active anytime")
      or (tab == 9 and ((st.pilotAct and st.pilotAct.footerHint) or "Pilot actions  |  Back or RTN returns")
        or (tab == 0 and "Select a section above  |  Back or RTN returns to Events"
        or (tab == 2 and (reviewHeatIdx == nil and (reviewCount > 0 and "Select a completed heat to review or confirm" or "Completed heats appear here once finished")
            or ((not reviewRssiOpen) and (st.rssi.confirmed and "Select a pilot for RSSI Viewer  |  Switch to Review to unlock edits" or "Select a pilot to open Race RSSI Editor")
              or (st.rssi.confirmed and "RSSI Viewer (Read-Only)  |  Switch to Review above to unlock edits"
                or (addLapMode and "Tap waveform or use < > to position cursor, then Place Lap"
                  or (selPeakOrd >= 0 and "Use < > to adjust crossing time, Scratch, or Remove"
                    or "Tap any HS/L1/L2 pin to adjust/remove  |  + Add Lap to place on chart")))))
          or (tab == 3 and (st.heatTotal > 0 and string.format("Showing %d-%d of %d heats  |  Select a heat to stage/unstage", (st.heatScroll or 0) + 1, math.min(st.heatTotal, (st.heatScroll or 0) + 5), st.heatTotal) or "No heats generated yet")
            or (tab == 4 and "Director Profile  |  Back chevron or RTN returns to menu"
              or (tab == 6 and (st.queueTotal > 0 and string.format("%d queued  |  Showing %d-%d of %d pilots", st.queueQueued or 0, (st.queueScroll or 0) + 1, math.min(st.queueTotal, (st.queueScroll or 0) + 5), st.queueTotal) or "Open Qualifier Flight Queue")
                or "Race Director  |  Select any pilot seat for Ready Up & Marshal actions"))))) ))
    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    lcd.drawText(12, vcenter(248, 24, FH_SML), msg, ((now < toastUntil) and C_ACCENT or C_MUTED) + SMLSIZE)
  end
  if _ovOpen then focusIdx = _savedFocus end
  renderColorMenuModal()
  renderColorOverlayModal(now)
end

local function handleEvents(event, touch)
  local now = getTime()
  if bpWifiState == 2 then
    return _N.handleApEvent(getNetCtx(), event, touch)
  end
  if isQuadArmed() and not armOverride and not isOfflineOverlayActive(now) then
    local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
      or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeLeft and not touch.swipeRight)
    if isTap and touch and touch.x then
      for i = 1, #buttons do
        local b = buttons[i]
        if b.target == "ARM_LOCK" and b.x and touch.x >= b.x and touch.x <= b.x + b.w and touch.y >= b.y and touch.y <= b.y + b.h then
          if b.action then _P.fire(b, touch) end
          uiDirty = true
          return false
        end
      end
      setToast("SCREEN LOCKED - Disarm to unlock", 120)
    elseif event == EVT_VIRTUAL_ENTER or event == EVT_VIRTUAL_EXIT then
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
          if b.action then _P.fire(b) end
          return false
        end
      end
    end
    return false
  end
  if unpairConfirm or st.lifeConfirm then
    if event == EVT_VIRTUAL_EXIT then
      unpairConfirm = false
      st.lifeConfirm = nil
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
          if b.action then _P.fire(b) end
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
          if b.action then _P.fire(b) end
          return false
        end
      end
    end
    return false
  end
  if modal then
    if event == EVT_VIRTUAL_EXIT then modal = nil; uiDirty = true; return false end
    if event == EVT_VIRTUAL_NEXT then
      modal.sel = (modal.sel % #modal.items) + 1
      modal.tappedSeg = false
      if IS_COLOR and #buttons == #modal.items then focusIdx = modal.sel else uiDirty = true end
      return false
    end
    if event == EVT_VIRTUAL_PREV then
      modal.sel = ((modal.sel - 2) % #modal.items) + 1
      modal.tappedSeg = false
      if IS_COLOR and #buttons == #modal.items then focusIdx = modal.sel else uiDirty = true end
      return false
    end
    if event == EVT_VIRTUAL_ENTER then
      local it = modal.items[modal.sel]
      if not (it and it.keepOpen) then modal = nil else modal.tappedSeg = true end
      uiDirty = true
      if it and it.fn then it.fn() end
      return false
    end
    local isTap = (EVT_TOUCH_TAP and event == EVT_TOUCH_TAP)
      or (EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not touch.swipeLeft and not touch.swipeRight)
    if isTap and touch and touch.x then
      for i = 1, #buttons do
        local b = buttons[i]
        if b.x and touch.x >= b.x and touch.x <= b.x + b.w and touch.y >= b.y and touch.y <= b.y + b.h then
          if b.action then _P.fire(b, touch) end
          uiDirty = true
          return false
        end
      end
      modal = nil
      uiDirty = true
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

  if tab == 8 and st.sigMod and st.sig and not kbMode and not wifiMgr.open and not wizMode then
    local handled, fastPainted = st.sigMod.handleColorEvent(st.sig, event, {
      onScopeChange = function() focusIdx = 0; lastPollTick = 0; uiDirty = true end,
      onNudgeThresh = function(slotIdx, delta, isExit)
        local verb = isExit and ((delta > 0) and 10 or 9) or ((delta > 0) and 8 or 7)
        sendCmd(K.CMD_TRACK_GATE_ACT, slotIdx or 0, verb, "", false)
      end,
    }, touch)
    if handled then
      if fastPainted then uiDirty = false else uiDirty = true end
      return false
    end
  end
  if tab == 10 and _P.isDirSwitchEditing() and not kbMode and not wifiMgr.open and not wizMode then
    local handled, fastPainted = _P.handleDirSwitchEditEvent(event, function(which, sw, toastTxt)
      if toastTxt then
        setToast(toastTxt, 140)
      else
        local lbl = (which == "estop") and "Emergency Stop" or "Start / Stop Heat"
        setToast(sw == "OFF" and (lbl .. " disabled") or (lbl .. " -> " .. sw), 140)
      end
      uiDirty = true
    end)
    if handled then
      if not fastPainted then uiDirty = true end
      return false
    end
  end
  if tab == 7 and ruleEdit ~= nil and not kbMode and not wifiMgr.open and not wizMode then
    if event == EVT_VIRTUAL_EXIT then
      ruleEdit = nil
      uiDirty = true
      return false
    elseif event == EVT_VIRTUAL_NEXT then
      if ruleEdit.key == "maxLap" and ruleEdit.val <= 0 then
        ruleEdit.val = 10
      else
        ruleEdit.val = math.min(ruleEdit.max, ruleEdit.val + ruleEdit.step)
      end
      if IS_COLOR and ruleEdit.repaint then ruleEdit.repaint(ruleEdit.val) else uiDirty = true end
      return false
    elseif event == EVT_VIRTUAL_PREV then
      if ruleEdit.key == "maxLap" and ruleEdit.val <= 10 then
        ruleEdit.val = 0
      else
        ruleEdit.val = math.max(ruleEdit.min, ruleEdit.val - ruleEdit.step)
      end
      if IS_COLOR and ruleEdit.repaint then ruleEdit.repaint(ruleEdit.val) else uiDirty = true end
      return false
    elseif event == EVT_VIRTUAL_ENTER then
      local re = ruleEdit
      ruleEdit = nil
      uiDirty = true
      local scopeShift = bit32.lshift(bit32.band(st.trackRuleScope or 0, 0x07), 4)
      if re.key == "minLap" then
        st.minLapSec = re.val
        sendCmd(K.CMD_RACE_TRACK_RULE, re.val, scopeShift + 1, "Min-Lap " .. re.val .. "s", false)
      elseif re.key == "maxLap" then
        st.maxLapSec = re.val
        sendCmd(K.CMD_RACE_TRACK_RULE, math.floor(re.val / 5), scopeShift + 3, re.val <= 0 and "Max-Lap OFF" or ("Max-Lap " .. re.val .. "s"), false)
      elseif re.key == "minCross" then
        st.minCrossCs = re.val
        sendCmd(K.CMD_RACE_TRACK_RULE, re.val, scopeShift + 4, string.format("Min-Cross %.2fs", re.val / 100.0), false)
      elseif re.key == "beepMode" then
        local bmNames = { [0] = "OFF", [1] = "ENTER", [2] = "PEAK", [3] = "EXIT" }
        st.beepMode = re.val
        sendCmd(K.CMD_RACE_TRACK_RULE, re.val, scopeShift + 5, "Beep " .. (bmNames[re.val] or "ENTER"), false)
      else
        st.rfSensPct = re.val
        sendCmd(K.CMD_RACE_TRACK_RULE, re.val, scopeShift + 2, "RF Sens " .. re.val .. "%", false)
      end
      return false
    end
  end

  if tab == 6 and queueEditSlot ~= nil and not kbMode and not wifiMgr.open and not wizMode then
    local pObj = nil
    for k = 0, math.max(0, (st.queueTotal or 0) - 1) do
      local cp = st.queueCache and st.queueCache[k]
      if cp and cp.slot == queueEditSlot then pObj = cp; break end
    end
    if event == EVT_VIRTUAL_EXIT then
      queueEditSlot = nil
      queueEditSub = 1
      uiDirty = true
      return false
    elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      if pObj and (pObj.qState == 0 or pObj.qState == 1) then
        queueEditSub = (queueEditSub == 1) and 2 or 1
      else
        queueEditSub = 1
      end
      if IS_COLOR and st.queueEditRepaint then st.queueEditRepaint() else uiDirty = true end
      return false
    elseif event == EVT_VIRTUAL_ENTER then
      if pObj then
        local qs = pObj.qState or 0
        if qs == 0 then
          if queueEditSub == 1 then
            pObj.qState = 1
            st.queueQueued = (st.queueQueued or 0) + 1
            sendCmd(K.CMD_RACE_QUEUE_ACT, pObj.slot, 1, "Queued " .. (pObj.name or "Pilot"), false)
          else
            pObj.qState = 3
            pObj.heatNum = 0
            sendCmd(K.CMD_RACE_QUEUE_ACT, pObj.slot, 3, (pObj.name or "Pilot") .. " -> Away", false)
          end
        elseif qs == 1 then
          if queueEditSub == 1 then
            pObj.qState = 0
            pObj.heatNum = 0
            st.queueQueued = math.max(0, (st.queueQueued or 1) - 1)
            sendCmd(K.CMD_RACE_QUEUE_ACT, pObj.slot, 2, "Dequeued " .. (pObj.name or "Pilot"), false)
          else
            pObj.qState = 3
            pObj.heatNum = 0
            st.queueQueued = math.max(0, (st.queueQueued or 1) - 1)
            sendCmd(K.CMD_RACE_QUEUE_ACT, pObj.slot, 3, (pObj.name or "Pilot") .. " -> Away", false)
          end
        elseif qs == 3 then
          pObj.qState = 0
          sendCmd(K.CMD_RACE_QUEUE_ACT, pObj.slot, 4, (pObj.name or "Pilot") .. " -> Ready", false)
        end
        if (st.queueScope or 0) ~= 0 then st.queueCache = {} end
        lastPollTick = 0
      end
      queueEditSlot = nil
      queueEditSub = 1
      uiDirty = true
      return false
    end
  end

  if tab == 5 and rosterChPilot == nil and rosterEditSlot ~= nil and not kbMode and not wifiMgr.open and not wizMode then
    local pObj = nil
    for k = 0, math.max(0, (st.rosterTotal or 0) - 1) do
      local cp = st.rosterCache and st.rosterCache[k]
      if cp and cp.slot == rosterEditSlot then pObj = cp; break end
    end
    if event == EVT_VIRTUAL_EXIT then
      rosterEditSlot = nil
      uiDirty = true
      return false
    elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      if pObj and pObj.checkedIn then
        local minSub = pObj.locked and 2 or 1
        local dir = (event == EVT_VIRTUAL_NEXT) and 1 or -1
        local span = 5 - minSub + 1
        rosterEditSub = minSub + ((rosterEditSub - minSub + dir) % span)
      else
        rosterEditSub = 1
      end
      if IS_COLOR and st.rosterEditRepaint then st.rosterEditRepaint() else uiDirty = true end
      return false
    elseif event == EVT_VIRTUAL_ENTER then
      if pObj then
        if rosterEditSub == 5 and pObj.checkedIn then
          if not pObj.seated then
            pObj.seated = true
            sendCmd(K.CMD_RACE_SET_CH, pObj.slot, 0xFF, "Seated " .. (pObj.name or "Pilot"), false)
            if (st.rosterScope or 0) == 2 then st.rosterCache = {} end
            lastPollTick = 0
          end
          rosterEditSlot = nil
          rosterEditSub = 1
          uiDirty = true
        elseif (rosterEditSub >= 2 and rosterEditSub <= 4) and pObj.checkedIn then
          local mapCode = { [2] = 2, [3] = 4, [4] = 3 }
          local mapLbl  = { [2] = "AWY", [3] = "DQ", [4] = "DNC" }
          local tc = mapCode[rosterEditSub]
          local nextAtt = (pObj.att == tc) and 1 or tc
          pObj.att = nextAtt
          pObj.checkedIn = true
          sendCmd(K.CMD_RACE_SET_ATT, pObj.slot, nextAtt, (pObj.name or "Pilot") .. " -> " .. (nextAtt == 1 and "IN" or mapLbl[rosterEditSub]), false)
          if (st.rosterScope or 0) ~= 0 then st.rosterCache = {} end
          lastPollTick = 0
          uiDirty = true
        elseif not (pObj.locked and pObj.checkedIn) then
          local nextIn = not (pObj.checkedIn == true)
          pObj.checkedIn = nextIn
          pObj.att = nextIn and 1 or 0
          if not nextIn then pObj.ch = "--" end
          rosterEditSlot = nil
          rosterEditSub = 1
          sendCmd(K.CMD_RACE_SET_ATT, pObj.slot, nextIn and 1 or 0, (nextIn and "Checked In " or "Checked Out ") .. (pObj.name or "Pilot"), false)
          if (st.rosterScope or 0) ~= 0 then st.rosterCache = {} end
          lastPollTick = 0
          uiDirty = true
        end
      else
        rosterEditSlot = nil
        uiDirty = true
      end
      return false
    end
  end

  if event == EVT_VIRTUAL_EXIT then
    if kbMode then kbMode = nil; focusIdx = IS_COLOR and 0 or 1; return false end
    if wifiMgr.open then
      if wifiMgr.startup then return true end
      wifiMgr.open = false; wifiMgr.moreOpen = false; wifiMgr.srvIpOpen = false; wifiMgr.autoClose = false; wifiMgr.listActive = false; focusIdx = IS_COLOR and 0 or 1; lastPollTick = 0; return false
    end
    if listActive then
      listRefocus = listActive
      listActive = nil
      st.heatsPendingList = false
      st.rosterPendingList = false
      st.queuePendingList = false
      st.trackPendingGates = false
      uiDirty = true
      return false
    end
    if isDiscoveringInitial() then return true end
    if wizMode then
      if wizStep == 2 then
        if wiz.fromMenu then
          wizMode = false
          wiz.fromMenu = false
          tab = 0
          focusIdx = (savedMenuFocus and savedMenuFocus > 0) and savedMenuFocus or (IS_COLOR and 0 or 1)
          lastPollTick = 0
          return false
        end
        wizStep = 1
        wiz.pickingPilot = false
        focusIdx = IS_COLOR and 0 or 1
        lastPollTick = 0
        return false
      end
      if wiz.pickingPilot and wiz.mySlot > 0 then
        wiz.pickingPilot = false
        listActive = nil
        focusIdx = IS_COLOR and 0 or 1
        lastPollTick = 0
        return false
      end
      wifiMgr.startup = true
      openWifiManager(true)
      return false
    end
    if tab == 2 and reviewRssiOpen and st.rssi.chartActive then
      st.rssi.chartActive = false
      st.rssi.chartOrd = -1
      st.rssi.edgeSeek = nil
      st.rssi.refocusChart = true
      uiDirty = true
      return false
    end
    if tab == 2 and addLapMode then
      addLapMode = false
      st.rssiKeepKey = nil
      if st.rssi.returnToChart then
        st.rssi.returnToChart = false
        st.rssi.chartActive = true
        focusIdx = 0
      end
      uiDirty = true
      return false
    end
    if tab == 2 and selPeakOrd >= 0 then
      local prevOrd = selPeakOrd
      selPeakOrd = -1
      st.rssiKeepKey = nil
      if st.rssi.returnToChart then
        st.rssi.returnToChart = false
        st.rssi.chartActive = true
        st.rssi.chartOrd = prevOrd
        focusIdx = 0
      end
      uiDirty = true
      return false
    end
    if tab == 2 and reviewRssiOpen then
      reviewRssiOpen = false
      st.resetRssiNav()
      if st.rssiReturnTab ~= nil then
        local ret = st.rssiReturnTab
        st.rssiReturnTab = nil
        reviewHeatIdx = nil
        sendCmd(K.CMD_RACE_REVIEW_ACT, 0, 0, "", true)
        tab = ret
        focusIdx = (ret == 1 and st.seat1BtnIdx) and (st.seat1BtnIdx + marshalSeat - 1) or 0
      else
        st.reviewSummary.focusSeat = marshalSeat
        focusIdx = 0
      end
      lastPollTick = 0
      uiDirty = true
      return false
    end
    if tab == 2 and reviewHeatIdx ~= nil then
      st.reviewSummary.lastHeatIdx = reviewHeatIdx
      reviewHeatIdx = nil
      listActive = "review"
      listEnterFocus = true
      sendCmd(K.CMD_RACE_REVIEW_ACT, 0, 0, "", true)
      lastPollTick = 0
      uiDirty = true
      return false
    end
    if tab == 3 and heatDetailIdx ~= nil then
      heatDetailIdx = nil
      if savedHeatInList and savedHeatFocus > 0 then
        listActive = "heats"
        focusIdx = savedHeatFocus
      else
        focusIdx = 0
      end
      uiDirty = true
      return false
    end
    if tab == 5 and rosterChPilot ~= nil then
      rosterChPilot = nil
      listActive = "roster"
      focusIdx = (savedRosterFocus and savedRosterFocus > 0) and savedRosterFocus or 0
      uiDirty = true
      return false
    end
    if tab > 0 then goBack(); return false end
    openWizard(2, false)
    return false
  end
  if not wifiMgr.open and not kbMode and not wizMode and not isDiscoveringInitial() then
    local RD_TABS = st.isOpenQual and { 7, 5, 6, 1, 3, 2, 11, 8, 10, 4 } or { 7, 5, 1, 3, 2, 11, 8, 10, 4 }
    local function stepRdTab(dir)
      local pos = 0
      for i = 1, #RD_TABS do if RD_TABS[i] == tab then pos = i; break end end
      local nxt = (pos == 0) and (dir > 0 and RD_TABS[1] or RD_TABS[#RD_TABS]) or RD_TABS[((pos - 1 + dir) % #RD_TABS) + 1]
      listActive = nil; selPeakOrd = -1; addLapMode = false; heatDetailIdx = nil; rosterChPilot = nil; rosterEditSlot = nil; queueEditSlot = nil; ruleEdit = nil; _P.cancelDirSwitchEdit()
      navTo(nxt, true)
    end
    if EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE then stepRdTab(1); return false end
    if EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE then stepRdTab(-1); return false end
  end

  -- Live finger-drag swipe scrolling for all scrollable Race Director lists (Menu, Review, Schedule, Pilots, Queue, Track, Wizard)
  if IS_COLOR and touch and not kbMode and not wifiMgr.open and not modal and not errModal then
    local curSc, maxSc, rH, minY, maxY, applySc
    if wizMode then
      if wizStep == 2 then
        curSc, maxSc, rH, minY, maxY = wiz.scroll or 0, math.max(0, (wiz.total or 0) - 3), 58, 58, 240
        applySc = function(n) wiz.scroll = n; lastPollTick = 0 end
      else
        curSc, maxSc, rH, minY, maxY = wiz.claimScroll or 0, math.max(0, (wiz.claimTotal or 0) - 5), 29, 72, 228
        applySc = function(n) wiz.claimScroll = n; lastPollTick = 0 end
      end
    elseif tab == 0 then
      local consumed, changed = _P.handleMainMenuTouch(st, event, touch, menuTotal or 9)
      if changed then
        local prevFoc = focusIdx
        focusIdx = 0
        if prevFoc > 0 and buttons[prevFoc] and buttons[prevFoc].repaint and not buttons[prevFoc].carouselPaint then
          buttons[prevFoc].repaint(false)
        end
        if st._carouselPaint then st._carouselPaint(0) else uiDirty = true end
      end
      if consumed then return false end
    elseif tab == 2 and reviewHeatIdx == nil then
      curSc, maxSc, rH, minY, maxY = reviewScroll or 0, math.max(0, (reviewCount or 0) - 5), 38, 42, 242
      applySc = function(n) reviewScroll = n end
    elseif tab == 3 and (st.heatSubTab or 1) == 1 then
      curSc, maxSc, rH, minY, maxY = st.heatScroll or 0, math.max(0, (st.heatTotal or 0) - 5), 27, 58, 198
      applySc = function(n)
        st.heatScroll = n
        if not (st.heatCache and st.heatCache[n + 4] and st.heatCache[n]) then lastPollTick = 0 end
        if st.heatListRepaint then st.heatListRepaint() else uiDirty = true end
      end
    elseif tab == 3 and (st.heatSubTab or 1) == 2 then
      curSc, maxSc, rH, minY, maxY = st.standScroll or 0, math.max(0, (st.standTotal or 0) - 5), 32, 42, 242
      applySc = function(n) st.standScroll = n; lastPollTick = 0; uiDirty = true end
    elseif tab == 5 and rosterChPilot == nil then
      curSc, maxSc, rH, minY, maxY = st.rosterScroll or 0, math.max(0, (st.rosterTotal or 0) - 5), 32, 74, 242
      applySc = function(n)
        st.rosterScroll = n
        if not (st.rosterCache and st.rosterCache[n + 4] and st.rosterCache[n]) then lastPollTick = 0 end
        if st.rosterListRepaint then st.rosterListRepaint() else uiDirty = true end
      end
    elseif tab == 6 then
      curSc, maxSc, rH, minY, maxY = st.queueScroll or 0, math.max(0, (st.queueTotal or 0) - 5), 32, 74, 242
      applySc = function(n)
        st.queueScroll = n
        if not (st.queueCache and st.queueCache[n + 4] and st.queueCache[n]) then lastPollTick = 0 end
        if st.queueListRepaint then st.queueListRepaint() else uiDirty = true end
      end
    elseif tab == 7 and (st.trackSubTab or 1) == 1 then
      local tCnt = st.trackTimers and #st.trackTimers or 0
      curSc, maxSc, rH, minY, maxY = st.trackScroll or 0, math.max(0, tCnt - 4), 31, 94, 242
      applySc = function(n) st.trackScroll = n; uiDirty = true end
    end
    if applySc then
      local consumed, newSc, changed = _P.handleTouchDrag(wifiMgr, event, touch, minY, maxY, curSc, maxSc, rH)
      if changed then
        local prevFoc = focusIdx
        focusIdx = 0
        rosterEditSlot = nil
        queueEditSlot = nil
        if prevFoc > 0 and buttons[prevFoc] and buttons[prevFoc].repaint then
          buttons[prevFoc].repaint(false)
        end
        applySc(newSc)
        if not (tab == 3 and (st.heatSubTab or 1) == 1 and st.heatListRepaint)
          and not (tab == 5 and rosterChPilot == nil and st.rosterListRepaint)
          and not (tab == 6 and st.queueListRepaint) then
          uiDirty = true
        end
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
    if wizMode then
      if wizStep == 2 then
        if touch.swipeUp and (wiz.scroll or 0) + 3 < (wiz.total or 0) then
          wiz.scroll = math.min(math.max(0, (wiz.total or 0) - 3), (wiz.scroll or 0) + 1)
          lastPollTick = 0
          uiDirty = true
          return false
        elseif touch.swipeDown and (wiz.scroll or 0) > 0 then
          wiz.scroll = math.max(0, (wiz.scroll or 0) - 1)
          lastPollTick = 0
          uiDirty = true
          return false
        end
      else
        if touch.swipeUp and (wiz.claimScroll or 0) + 4 < (wiz.claimTotal or 0) then
          wiz.claimScroll = math.min(math.max(0, (wiz.claimTotal or 0) - 4), (wiz.claimScroll or 0) + 2)
          lastPollTick = 0
          uiDirty = true
          return false
        elseif touch.swipeDown and (wiz.claimScroll or 0) > 0 then
          wiz.claimScroll = math.max(0, (wiz.claimScroll or 0) - 2)
          lastPollTick = 0
          uiDirty = true
          return false
        end
      end
    elseif tab == 0 then
      if touch.swipeUp and (menuScroll or 0) + 5 < (menuTotal or 0) then
        menuScroll = math.min(math.max(0, (menuTotal or 0) - 5), (menuScroll or 0) + 1)
        uiDirty = true
        return false
      elseif touch.swipeDown and (menuScroll or 0) > 0 then
        menuScroll = math.max(0, (menuScroll or 0) - 1)
        uiDirty = true
        return false
      end
    elseif tab == 2 and reviewHeatIdx == nil then
      if touch.swipeUp and (reviewScroll or 0) + 5 < (reviewCount or 0) then
        reviewScroll = math.min(math.max(0, (reviewCount or 0) - 5), (reviewScroll or 0) + 1)
        uiDirty = true
        return false
      elseif touch.swipeDown and (reviewScroll or 0) > 0 then
        reviewScroll = math.max(0, (reviewScroll or 0) - 1)
        uiDirty = true
        return false
      end
    elseif tab == 3 then
      if touch.swipeUp and (st.heatScroll or 0) + 5 < (st.heatTotal or 0) then
        st.heatScroll = math.min(math.max(0, (st.heatTotal or 0) - 5), (st.heatScroll or 0) + 2)
        lastPollTick = 0
        uiDirty = true
        return false
      elseif touch.swipeDown and (st.heatScroll or 0) > 0 then
        st.heatScroll = math.max(0, (st.heatScroll or 0) - 2)
        lastPollTick = 0
        uiDirty = true
        return false
      end
    elseif tab == 5 and rosterChPilot == nil then
      if touch.swipeUp and (st.rosterScroll or 0) + 5 < (st.rosterTotal or 0) then
        st.rosterScroll = math.min(math.max(0, (st.rosterTotal or 0) - 5), (st.rosterScroll or 0) + 2)
        lastPollTick = 0
        uiDirty = true
        return false
      elseif touch.swipeDown and (st.rosterScroll or 0) > 0 then
        st.rosterScroll = math.max(0, (st.rosterScroll or 0) - 2)
        lastPollTick = 0
        uiDirty = true
        return false
      end
    elseif tab == 6 then
      if touch.swipeUp and (st.queueScroll or 0) + 5 < (st.queueTotal or 0) then
        st.queueScroll = math.min(math.max(0, (st.queueTotal or 0) - 5), (st.queueScroll or 0) + 2)
        lastPollTick = 0
        uiDirty = true
        return false
      elseif touch.swipeDown and (st.queueScroll or 0) > 0 then
        st.queueScroll = math.max(0, (st.queueScroll or 0) - 2)
        lastPollTick = 0
        uiDirty = true
        return false
      end
    end
  end

  if tab == 2 and reviewRssiOpen and st.rssi.chartActive and not kbMode and not wifiMgr.open and not wizMode then
    local r = st.rssi
    if event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      local dir = (event == EVT_VIRTUAL_NEXT) and 1 or -1
      local ms = (r.seat == marshalSeat and r.hasSamples and not r.confirmed) and (r.markers or {}) or {}
      if #ms > 0 then
        local idx = st.syncRssiChart()
        local nxt = idx + dir
        if nxt >= 1 and nxt <= #ms then
          r.chartOrd = ms[nxt].ord
          uiDirty = true
          return false
        end
      end
      local nE = r.nExtra or 0
      local maxZ = (nE > 0) and nE or 7
      local curZ = marshalZoom or 0
      if dir < 0 and (r.canPrev or (nE > 0 and curZ > 0)) and curZ > 0 then
        marshalZoom = curZ - 1
        r.chartOrd = -1
        r.markers = {}
        r.edgeSeek = "last"
        r.canPrev = (marshalZoom > 0)
        r.canNext = true
        lastPollTick = 0
        uiDirty = true
      elseif dir > 0 and (r.canNext or (nE > 0 and curZ < maxZ)) and curZ < maxZ then
        marshalZoom = curZ + 1
        r.chartOrd = -1
        r.markers = {}
        r.edgeSeek = "first"
        r.canPrev = true
        if nE > 0 then r.canNext = (marshalZoom < maxZ) end
        lastPollTick = 0
        uiDirty = true
      end
      return false
    elseif event == EVT_VIRTUAL_ENTER then
      if r.confirmed then
        setToast("Unlock heat to edit", 110)
        return false
      end
      local _, mk = st.syncRssiChart()
      st.rssiKeepKey = nil
      r.chartActive = false
      r.returnToChart = true
      focusIdx = 0
      if mk then
        selPeakOrd = mk.ord
      else
        enterAddLapMode()
      end
      uiDirty = true
      return false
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
          if not b.keepFocus then focusIdx = 0 end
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
    elseif wizMode and wizStep == 2 then
      if curB and (curB.isSessRow or curB.isSessAux) and focusIdx == wiz.rowLastBtn and (wiz.scroll or 0) + 3 < (wiz.total or 0) then
        wiz.scroll = (wiz.scroll or 0) + 1
        lastPollTick = 0
        uiDirty = true
      elseif curB and (curB.isSessRow or curB.isSessAux) and focusIdx >= (wiz.rowLastBtn or #buttons) then
        -- clamp at bottom of solo races list
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
      end
    elseif listActive == "claim" then
      local vl = wiz.claimVisLimit or 4
      if curB and curB.isClaimRow and curB.rowPos == vl and (wiz.claimScroll or 0) + vl < (wiz.claimTotal or 0) then
        wiz.claimScroll = (wiz.claimScroll or 0) + 1
        lastPollTick = 0
        uiDirty = true
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif listActive == "review" then
      if curB and curB.isReviewRow and curB.rowPos == 5 and (reviewScroll or 0) + 5 < (reviewCount or 0) then
        reviewScroll = (reviewScroll or 0) + 1
        uiDirty = true
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif listActive == "heats" then
      if curB and curB.isHeatRow and curB.rowPos == 5 and (st.heatScroll or 0) + 5 < (st.heatTotal or 0) then
        st.heatScroll = (st.heatScroll or 0) + 1
        if not (st.heatCache and st.heatCache[st.heatScroll + 4]) then lastPollTick = 0 end
        if st.heatListRepaint then st.heatListRepaint() else uiDirty = true end
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif tab == 5 and rosterChPilot == nil and listActive == "roster" and not wizMode then
      if curB and curB.isRosterRow and curB.rowPos == 5 and (st.rosterScroll or 0) + 5 < (st.rosterTotal or 0) then
        st.rosterScroll = (st.rosterScroll or 0) + 1
        if not (st.rosterCache and st.rosterCache[st.rosterScroll + 4]) then lastPollTick = 0 end
        if st.rosterListRepaint then st.rosterListRepaint() else uiDirty = true end
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif tab == 0 and curB and curB.isMenuRow and curB.rowPos == 5 and (menuScroll or 0) + 5 < (menuTotal or 0) then
      menuScroll = (menuScroll or 0) + 1
      uiDirty = true
    elseif tab == 6 and listActive == "queue" and not wizMode then
      if curB and curB.isQueueRow and curB.rowPos == 5 and (st.queueScroll or 0) + 5 < (st.queueTotal or 0) then
        st.queueScroll = (st.queueScroll or 0) + 1
        if not (st.queueCache and st.queueCache[st.queueScroll + 4]) then lastPollTick = 0 end
        if st.queueListRepaint then st.queueListRepaint() else uiDirty = true end
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif tab == 1 and listActive == "run_seats" and not wizMode then
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
    elseif tab == 7 and (listActive == "track_gates" or listActive == "track_rules") and not wizMode then
      st.trackFollowFocus = nil
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
    elseif tab == 11 and not wizMode then
      local maxSc = math.max(0, (st.statTotal or 0) - 5)
      if (st.statScroll or 0) < maxSc then
        st.statScroll = (st.statScroll or 0) + 1
        if not (st.statCache and st.statCache[st.statScroll + 4]) then lastPollTick = 0 end
        if st.statListRepaint then st.statListRepaint() else uiDirty = true end
      end
    else
      st.rssiKeepKey = nil
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
      if curB and curB.isDisabled then curB.touchOnly = true end
    end
  elseif event == EVT_VIRTUAL_PREV and #buttons > 0 then
    local curB = buttons[focusIdx]
    if kbMode then
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    elseif wizMode and wizStep == 2 then
      if curB and (curB.isSessRow or curB.isSessAux) and focusIdx == wiz.rowFirstBtn and (wiz.scroll or 0) > 0 then
        wiz.scroll = (wiz.scroll or 0) - 1
        lastPollTick = 0
        uiDirty = true
      elseif curB and (curB.isSessRow or curB.isSessAux) and focusIdx <= (wiz.rowFirstBtn or 1) then
        -- clamp at top of solo races list
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
      end
    elseif listActive == "claim" then
      if curB and curB.isClaimRow and curB.rowPos == 1 and (wiz.claimScroll or 0) > 0 then
        wiz.claimScroll = (wiz.claimScroll or 0) - 1
        lastPollTick = 0
        uiDirty = true
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif listActive == "review" then
      if curB and curB.isReviewRow and curB.rowPos == 1 and (reviewScroll or 0) > 0 then
        reviewScroll = (reviewScroll or 0) - 1
        uiDirty = true
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif listActive == "heats" then
      if curB and curB.isHeatRow and curB.rowPos == 1 and (st.heatScroll or 0) > 0 then
        st.heatScroll = (st.heatScroll or 0) - 1
        if not (st.heatCache and st.heatCache[st.heatScroll]) then lastPollTick = 0 end
        if st.heatListRepaint then st.heatListRepaint() else uiDirty = true end
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif tab == 5 and rosterChPilot == nil and listActive == "roster" and not wizMode then
      if curB and curB.isRosterRow and curB.rowPos == 1 and (st.rosterScroll or 0) > 0 then
        st.rosterScroll = (st.rosterScroll or 0) - 1
        if not (st.rosterCache and st.rosterCache[st.rosterScroll]) then lastPollTick = 0 end
        if st.rosterListRepaint then st.rosterListRepaint() else uiDirty = true end
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif tab == 0 and curB and curB.isMenuRow and curB.rowPos == 1 and (menuScroll or 0) > 0 then
      menuScroll = (menuScroll or 0) - 1
      uiDirty = true
    elseif tab == 6 and listActive == "queue" and not wizMode then
      if curB and curB.isQueueRow and curB.rowPos == 1 and (st.queueScroll or 0) > 0 then
        st.queueScroll = (st.queueScroll or 0) - 1
        if not (st.queueCache and st.queueCache[st.queueScroll]) then lastPollTick = 0 end
        if st.queueListRepaint then st.queueListRepaint() else uiDirty = true end
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif tab == 1 and listActive == "run_seats" and not wizMode then
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
    elseif tab == 7 and (listActive == "track_gates" or listActive == "track_rules") and not wizMode then
      st.trackFollowFocus = nil
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
    elseif tab == 11 and not wizMode then
      if (st.statScroll or 0) > 0 then
        st.statScroll = (st.statScroll or 0) - 1
        if not (st.statCache and st.statCache[st.statScroll]) then lastPollTick = 0 end
        if st.statListRepaint then st.statListRepaint() else uiDirty = true end
      end
    else
      st.rssiKeepKey = nil
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
      if curB and curB.isDisabled then curB.touchOnly = true end
    end
  elseif event == EVT_VIRTUAL_ENTER then
    if kbMode then
      local idx = focusIdx > 0 and focusIdx or (wifiMgr.kbSubmitIdx or 1)
      local b = buttons[idx]
      wifiMgr.kbFastPainted = false
      if b and b.action then _P.fire(b) end
      if not (IS_COLOR and kbMode and wifiMgr.kbFastPainted) then uiDirty = true end
    else
      uiDirty = true
      local defIdx = (tab == 1 and (st.phase == 2 or st.phase == 3) and st.seat1BtnIdx) or 1
      local b = buttons[focusIdx > 0 and focusIdx or defIdx]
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
    C_GOOD      = rgb(52, 211, 153)
    C_GOOD_BG   = rgb(18, 42, 34)
    C_GOOD_BORD = rgb(32, 118, 86)
    C_SEM.INFO       = rgb(125, 211, 252)
    C_SEM.INFO_BG    = rgb(18, 36, 48)
    C_SEM.INFO_BORD  = rgb(36, 104, 138)
    C_SEM.HOT        = rgb(251, 146, 60)
    C_SEM.HOT_CORE   = rgb(254, 215, 170)
    C_SEM.HOT_BG     = rgb(44, 28, 16)
    C_SEM.HOT_BORD   = rgb(148, 84, 34)
    C_SEM.PAUSE      = rgb(165, 180, 252)
    C_SEM.PAUSE_BG   = rgb(28, 30, 52)
    C_SEM.PAUSE_BORD = rgb(78, 84, 148)
    C_WARN      = rgb(251, 191, 36)
    C_WARN_BG   = rgb(46, 35, 16)
    C_BAD       = rgb(248, 113, 113)
    C_BAD_BG    = rgb(48, 22, 26)
    C_BAD_BORD  = rgb(138, 52, 60)
    C_DIS_BG    = rgb(16, 16, 18)
    C_DIS_BORD  = rgb(32, 32, 35)
    C_DIS_TEXT  = rgb(72, 74, 78)
  end
  bootTick = getTime()
  wifiMgr.fhash = {}
  splashDone = false
  switchViewReq = nil
  navStack = {}
  focusIdx = IS_COLOR and 0 or 1
  listActive = nil
  listEnterFocus = false
  listRefocus = nil
  heatDetailIdx = nil
  rosterEditSlot = nil
  rosterEditSub = 1
  rosterChPilot = nil
  queueEditSlot = nil
  queueEditSub = 1
  ruleEdit = nil
  menuScroll = 0
  reviewHeatIdx = nil
  reviewRssiOpen = false
  reviewScroll = 0
  reviewAutoFocus = false
  selPeakOrd = -1
  addLapMode = false
  st.resetRssiNav()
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
    if opts.bpMdns and opts.bpMdns ~= "" then wifiMgr.bpMdns = opts.bpMdns end
    if opts.bpIp and opts.bpIp ~= "" then bpIp = opts.bpIp end
    if opts.bpSsid and opts.bpSsid ~= "" then bpSsid = opts.bpSsid end
    if opts.bpWifiState ~= nil then bpWifiState = opts.bpWifiState end
    if opts.bpServerIp and opts.bpServerIp ~= "" then bpServerIp = opts.bpServerIp end
  end
  unifiedMode = (opts and opts.unified) and true or false
  if opts and opts.resetCaches then
    st.runSeen = false
    st.rosterSeen = false
    st.queueSeen = false
    st.trackTimers = nil
    st.heatCache = {}
    st.rosterCache = {}
    st.queueCache = {}
    st.heatTotal = 0
    st.rosterTotal = 0
    st.queueTotal = 0
    st.heatScroll = 0
    st.rosterScroll = 0
    st.queueScroll = 0
    st.heatScrollInit = false
    if st.sig and st.sigMod then st.sigMod.resetBuffers(st.sig) end
  end
  if unifiedMode then
    splashDone = true
    hasEverConnected = true
    lastServerTick = bootTick
    if opts and opts.fastPoll then bootTick = bootTick - 12 end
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
  _P.logInit("RD")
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
  if armedLive ~= lastArmedState then
    lastArmedState = armedLive
    if not armedLive then armOverride = false end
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
  if unifiedMode and wizMode then
    return (wizStep == 1) and "BACK_TO_PROFILE" or "BACK_TO_EVENTS"
  end
  if (now - bootTick) >= 12 then pollTelemetry() end
  if switchViewReq then local s = switchViewReq; switchViewReq = nil; return s end
  now = getTime()
  if tab == 10 then
    local cap, fastPainted = _P.pollDirSwitchCapture()
    if cap and not fastPainted then
      uiDirty = true
    end
  elseif not wizMode and not wifiMgr.open and not kbMode and not isOfflineOverlayActive(now) then
    local hs = (st.phase == 1 and "staged")
      or (st.phase == 2 and "countdown")
      or (st.phase == 3 and "running")
      or ""
    local swAct = _P.stepDirHeatSwitch(now, {
      canDirect = true,
      allowStartStop = (tab == 1),
      isArmed = isQuadArmed(),
      modalOpen = (modal ~= nil or errModal ~= nil),
      heatState = hs,
      onStart = function() sendCmd(K.CMD_RACE_START, 0, 0, "Heat Starting!", false) end,
      onCancel = function() sendCmd(K.CMD_RACE_STOP, 0, 0, "Cancelled Countdown", false) end,
      onStop = function() sendCmd(K.CMD_RACE_STOP, 0, 0, "Heat Stopped", false) end,
      onEstop = function() sendCmd(K.CMD_RACE_ESTOP, 0, 0, "EMERGENCY STOP!", true) end,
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
  if st.trackEdgeFlash then
    if st.trackEdgeFlash.swapFn and now >= (st.trackEdgeFlash.swapAt or 0) then
      local fn = st.trackEdgeFlash.swapFn
      st.trackEdgeFlash.swapFn = nil
      fn()
      uiDirty = true
    elseif now >= st.trackEdgeFlash.untilTick then
      st.trackEdgeFlash = nil
      uiDirty = true
    end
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
      local sigLiveAnim = (tab == 8 and st.sig and (not st.sig.paused) and (not st.sig.dragMode) and st.sig.gateOnline and (st.sig.gateTimerId or 0) > 0 and not wizMode and not wifiMgr.open and not modal and not errModal and not isOfflineOverlayActive(now))
      local runClockLive = (tab == 1 and bit32.btest(st.flags or 0, 0x02) and not wizMode and not wifiMgr.open and not modal and not errModal and not unpairConfirm and not st.lifeConfirm and not isOfflineOverlayActive(now))
      if runClockLive and st.repaintRunClock then
        local curClk = fmtClockLive(now)
        if curClk ~= st._lastRunClk then
          st.repaintRunClock(curClk)
          lastDrawTick = now
        end
        return 0
      end
      local animPeriod = (sigLiveAnim and 8)
        or (runClockLive and 10)
        or (((wifiMgr.open and (wifiMgr.scanning or wifiMgr.connecting or (wifiMgr.joinPhase or 0) > 0))
             or isDiscoveringInitial()
             or (isOfflineOverlayActive(now) and now < (wifiMgr.retryUntilTick or 0))) and 25)
        or nil
      if not animPeriod or (now - lastDrawTick) < animPeriod then
        return 0
      end
      if sigLiveAnim then
        if st.sigMod and st.sigMod.tryFastPlotTick and st.sigMod.tryFastPlotTick(st.sig, now) then
          lastDrawTick = now
        end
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
