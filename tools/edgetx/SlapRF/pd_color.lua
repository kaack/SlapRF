local _P, _N = ...
-- TNS|SlapRF: Practice - Director|TNE
-- SlapRF Practice Director (Adaptive 480x272 Color Touch + 128x64 / 212x64 TBS-Agent Monochrome)

local BP_ADDR    = 0xCE
local RADIO_ADDR = 0xEA
local CRSF_WRITE = 0x2D

local K = {
  PAGE_BP_WIFI = 0x0F,
  PAGE_BP_LINK = 0x10,
  PAGE_PRAC_LIVE = 0x13,
  PAGE_PRAC_LAPS = 0x14,
  PAGE_PRAC_PILOT_MAIN = 0x15,
  PAGE_PRAC_PILOT_HIST = 0x16,
  PAGE_CLAIM_UID = 0x1A,
  PAGE_DIR_SESSIONS = 0x1C,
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
  CMD_PRAC_START = 0x20,
  CMD_PRAC_PAUSE = 0x21,
  CMD_PRAC_SPLIT = 0x22,
  CMD_PRAC_CLEAR = 0x23,
  CMD_PRAC_AUTOPACK = 0x24,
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
  CMD_PRAC_ADD_PILOT = 0x2F,
  CMD_DIR_SELECT_PRAC = 0x33,
  CMD_DIR_CREATE_PRAC = 0x34,
  CMD_PRAC_LAP_FILTER = 0x35,
  CMD_TRACK_GATE_ACT = 0x3A,
  CMD_PRAC_TRACK_RULE = 0x3B,
  CMD_PILOT_CLAIM = 0x40,
  CMD_PILOT_UNBIND = 0x41,
  CMD_PILOT_CREATE = 0x4A,
  CMD_PILOT_ARM_STATE = 0x4C,
  CMD_PILOT_DELETE_LAP = 0x4F,
  CMD_PILOT_HIST_SEEK = 0x50,
  CMD_PILOT_CLEAR_LAPS = 0x51,
}
local HB_OFFSET_BIT     = 0x40
local ARMED_OFFSET_BIT  = 0x20


local BAND_CHARS = { [1]="R", [2]="F", [3]="E", [4]="A", [5]="I", [6]="B" }
local IS_COLOR = (lcd.RGB ~= nil and LCD_W >= 320)

local MONO_CHARSET  = "abcdefghijklmnopqrstuvwxyz0123456789-_!@#$%&*+=?."

local tab = 0
local unifiedMode = false
local switchViewReq = nil -- 0=LANDING MENU, 1=OVERVIEW, 2=CHANNELS, 3=LAPS, 4=RULES
local navStack = {}
local focusIdx = IS_COLOR and 0 or 1
local listActive = nil
local listEnterFocus = false
local listRefocus = nil
local lapFilterSlot = nil -- nil=pilot chooser submenu, >0=single pilot slot
local lapFilterName = ""
local lapMenuScroll = 0
local chanEditPilot = nil -- { slot, name, ch, laps, lastCs, mode="hub"|"channel", returnTab }
local lapReturnPilot = nil -- pilot hub to return to when exiting Laps opened from Pilot Hub
local rosterEditSlot = nil -- slotIndex when inside inline Toggle/Channel focus on Pilots Roster
local rosterEditSub = 1 -- 1 = Check-In Toggle, 2 = Channel Pill
local savedMenuFocus = 1
local savedChanFocus = 0
local savedLapMenuFocus = 0
local ruleEdit = nil -- { key, val, step, min, max } for inline wheel editing
local lastPollTick = 0
local st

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
    ruleEdit = nil
    _P.cancelDirSwitchEdit()
    if nextTab ~= 2 then
      chanEditPilot = nil
      rosterEditSlot = nil
    end
    if nextTab ~= 3 then
      lapFilterSlot = nil
      lapMenuScroll = 0
    end
    if nextTab ~= 8 then
      st.revSlot = nil
      st.revSelOrd = -1
      st.revAddMode = false
      if st.resetRevRssiNav then st.resetRevRssiNav() end
    end
    focusIdx = IS_COLOR and 0 or 1
    if nextTab == 2 then
      st.rosterPendingList = true
      listActive = "roster"
      listEnterFocus = true
    elseif nextTab == 4 then
      st.trackPendingGates = ((st.trackSubTab or 1) == 1)
      listActive = ((st.trackSubTab or 1) == 2) and "track_rules" or "track_gates"
      listEnterFocus = true
    end
    lastPollTick = 0
  end
end

local function goBack()
  local prev = table.remove(navStack)
  tab = prev and prev.tab or 0
  listActive = nil
  chanEditPilot = nil
  lapReturnPilot = nil
  rosterEditSlot = nil
  ruleEdit = nil
  _P.cancelDirSwitchEdit()
  if tab == 0 then
    focusIdx = (savedMenuFocus and savedMenuFocus > 0) and savedMenuFocus or (IS_COLOR and 0 or 1)
  else
    focusIdx = (prev and prev.focus and prev.focus > 0) and prev.focus or (IS_COLOR and 0 or 1)
  end
  lastPollTick = 0
end
local armOverride = false
local clearConfirmUntil = 0
local selPilotIdx = 1
local modal = nil -- TBS Agent style floating modal on monochrome
local errModal = nil
local unpairConfirm = false
local lastErrSeq = 0

local bootTick = 0
local hasEverConnected = false
local onboardingChecked = false
local wizMode = false
local wizStep = 1 -- 1=Identity / Pair Radio, 2=Select Practice Session
local claimOffset = 0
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

local wiz = {
  offset = 0,
  scroll = 0,
  total = 0,
  selIdx1 = 0,
  sessionReady = false,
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
    { idx1=0, selected=false, active=false, paused=false, done=false, metric=0, pilots=0, name="" },
    { idx1=0, selected=false, active=false, paused=false, done=false, metric=0, pilots=0, name="" },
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
  lapsMod = _P and _P._lapsMod or nil,
  sigMod = _P and _P._sigMod or nil,
  running = false,
  paused = false,
  autoPack = false,
  quietSec = 20,
  clockSec = 0,
  ackSeq = 0,
  rbMask = 0,
  packNum = 1,
  totalLaps = 0,
  pilotCount = 0,
  pilots = {
    { slot=0, name="---", ch="--", active=false, armed=false, laps=0, lastCs=0 },
    { slot=0, name="---", ch="--", active=false, armed=false, laps=0, lastCs=0 },
    { slot=0, name="---", ch="--", active=false, armed=false, laps=0, lastCs=0 },
    { slot=0, name="---", ch="--", active=false, armed=false, laps=0, lastCs=0 },
  },
  minLapSec = 10,
  maxLapSec = 0,
  minCrossCs = 10,
  beepMode = 1,
  rfSensPct = 50,
  lapCount = 0,
  recentLaps = {
    { idLo=0, idHi=0, name="---", ch="--", num=0, scratched=false, cs=0 },
    { idLo=0, idHi=0, name="---", ch="--", num=0, scratched=false, cs=0 },
    { idLo=0, idHi=0, name="---", ch="--", num=0, scratched=false, cs=0 },
    { idLo=0, idHi=0, name="---", ch="--", num=0, scratched=false, cs=0 },
  },
}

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
local C_GOOD, C_GOOD_BG, C_GOOD_BORD, C_PAUSE, C_PAUSE_BG, C_PAUSE_BORD, C_WARN, C_WARN_BG, C_BAD, C_BAD_BG, C_BAD_BORD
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

local function nextPilotPollOffset()
  local sc, vis, tot, cache = 0, 4, st.pilotTotal or 0, st.pilotCache
  if tab == 1 then
    sc, vis = (tot <= 8) and 0 or (st.pilotScroll or 0), (tot <= 8) and 8 or 6
  elseif tab == 2 then
    sc, vis, tot, cache = st.rosterScroll or 0, 5, st.rosterTotal or 0, st.rosterCache
  elseif tab == 3 and lapFilterSlot == nil then
    sc, vis = lapMenuScroll or 0, 5
  else
    return 0
  end
  if not cache then
    if tab == 2 then st.rosterCache = {} else st.pilotCache = {} end
    return math.floor(sc / 4) * 4
  end
  if tot <= 0 then return 0 end
  local lastVis = math.min(tot - 1, sc + vis - 1)
  for i = sc, lastVis do
    if not cache[i] then return math.floor(i / 4) * 4 end
  end
  if tab == 2 then
    local nextStart = (math.floor(lastVis / 4) + 1) * 4
    if nextStart < tot and not cache[nextStart] then return nextStart end
    return math.floor(sc / 4) * 4
  end
  return sc
end

local pushCRSF

local function ensureLapsMod()
  if not st.lapsMod then
    local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_laps.lua", "bt")
    if fn then st.lapsMod = fn() end
  end
  if st.lapsMod and not st.lapsState then
    st.lapsState = st.lapsMod.newState()
  end
  return st.lapsMod, st.lapsState
end

local function onLapsSeek(a0, a1)
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  local ok = pushCRSF(seq, K.CMD_PILOT_HIST_SEEK, a0, a1)
  txRetry = {
    seq = seq, cmd = K.CMD_PILOT_HIST_SEEK, a0 = a0, a1 = a1, label = "",
    left = 5, busyLeft = 30,
    nextTick = ok and (getTime() + 18) or (getTime() + 2),
  }
  lastPollTick = getTime()
end

local function nextLapSummaryChunk()
  local tot = st.lapSummaryTotal or st.pilotTotal or 0
  local sc = (tab == 1 and tot <= 8) and 0 or (lapMenuScroll or 0)
  local visSpan = (tab == 1 and tot <= 8) and 7 or 4
  local cache = st.lapSummaryCache
  if not cache then
    st.lapSummaryCache = {}
    return math.min(14, math.floor(sc / 2))
  end
  if tot <= 0 then return 0 end
  local lastVis = math.min(tot - 1, sc + visSpan)
  for i = sc, lastVis do
    if not cache[i] then return math.min(14, math.floor(i / 2)) end
  end
  local nextStart = (math.floor(lastVis / 2) + 1) * 2
  if nextStart < tot and not cache[nextStart] then
    return math.min(14, math.floor(nextStart / 2))
  end
  return math.min(14, math.floor(sc / 2))
end

st.menuWarmTarget = function()
  if not st.liveSeen then return nil, nil end
  if st.trackTimers == nil then
    return K.PAGE_PRAC_LAPS, 0x1F
  end
  if not st.rosterSeen then
    return K.PAGE_PRAC_LIVE, 0x10
  end
  if (st.rosterTotal or 0) > 4 and not (st.rosterCache and st.rosterCache[4]) then
    return K.PAGE_PRAC_LIVE, 0x11
  end
  local pTot = st.pilotTotal or 0
  if pTot > 4 and not (st.pilotCache and st.pilotCache[4]) then
    return K.PAGE_PRAC_LIVE, 0x84
  end
  if not st.lapSumSeen then
    return K.PAGE_PRAC_LAPS, 1
  end
  local lsTot = st.lapSummaryTotal or 0
  for i = 0, math.min(lsTot - 1, 7) do
    if not (st.lapSummaryCache and st.lapSummaryCache[i]) then
      return K.PAGE_PRAC_LAPS, 1 + bit32.band(math.floor(i / 2), 0x0F)
    end
  end
  return nil, nil
end

local function activePollTarget()
  if not onboardingChecked then
    return K.PAGE_DIR_SESSIONS, 0x10 + bit32.band(nextSessPollOffset(), 0x0F)
  end
  if wizMode then
    if wizStep == 1 then
      if wiz.mySlot == 0 or wiz.pickingPilot then
        return K.PAGE_CLAIM_UID, bit32.band(nextClaimPollOffset(), 0x1F)
      end
      return K.PAGE_DIR_SESSIONS, 0x10 + bit32.band(nextSessPollOffset(), 0x0F)
    end
    return K.PAGE_DIR_SESSIONS, 0x10 + bit32.band(nextSessPollOffset(), 0x0F)
  end
  if tab == 3 and lapFilterSlot == nil then
    return K.PAGE_PRAC_LAPS, 1 + nextLapSummaryChunk()
  end
  if tab == 8 then
    if st.revSlot == nil then
      return K.PAGE_PRAC_LAPS, 1 + nextLapSummaryChunk()
    end
    return 0x1B, 0xB0 + bit32.band(st.revZoom or 0, 0x07)
  end
  if tab == 3 and lapFilterSlot ~= nil then
    local lm, ls = ensureLapsMod()
    if lm and ls then
      return K.PAGE_PRAC_PILOT_HIST, lm.nextPollOffset(ls, onLapsSeek)
    end
    return K.PAGE_PRAC_PILOT_HIST, 0x80
  end
  if tab == 6 then
    if st.sigMod and st.sig and st.sigMod.pollTarget then
      return st.sigMod.pollTarget(st.sig, false)
    end
    return K.PAGE_PRAC_LAPS, 0x1E
  end
  if tab == 5 then
    return 0x17, 2
  end
  if tab == 4 then
    local sc = ((st.trackSubTab or 1) == 2) and (st.trackRuleScope or 0) or 0
    if sc > 0 and sc <= 7 then
      return K.PAGE_PRAC_LAPS, 0x10 + sc
    end
    return K.PAGE_PRAC_LAPS, 0x1F
  end
  if tab == 2 and chanEditPilot ~= nil and (chanEditPilot.mode or "hub") == "hub" then
    return K.PAGE_PRAC_PILOT_MAIN, 5
  end
  if tab == 2 and (chanEditPilot == nil or chanEditPilot.mode ~= "hub") then
    local chunkIdx = math.floor(nextPilotPollOffset() / 4)
    return K.PAGE_PRAC_LIVE, 0x10 + bit32.band(chunkIdx, 0x0F)
  end
  if tab == 1 then
    -- Prioritize missing pilotCache rows first so pilots 5..8 appear immediately before alternating 0xFD stats
    local pTot = st.pilotTotal or 0
    local pSc = (pTot <= 8) and 0 or (st.pilotScroll or 0)
    local pEnd = math.min(pTot - 1, pSc + ((pTot <= 8) and 7 or 5))
    for i = pSc, pEnd do
      if not (st.pilotCache and st.pilotCache[i]) then
        return K.PAGE_PRAC_LIVE, 0x80 + bit32.band(math.floor(i / 4) * 4, 0x1F)
      end
    end
    st.runPollAlt = 1 - (st.runPollAlt or 0)
    if st.runPollAlt == 1 then
      return K.PAGE_PRAC_LAPS, 1 + nextLapSummaryChunk()
    end
    return K.PAGE_PRAC_LIVE, 0x80 + bit32.band(nextPilotPollOffset(), 0x1F)
  end
  if tab == 0 and (st.totalLaps or 0) >= 255 then
    if not st.totalLapsExact then
      return K.PAGE_PRAC_LAPS, 1
    end
  end
  if tab == 0 then
    local wp, wo = st.menuWarmTarget()
    if wp ~= nil then
      st.menuWarmAlt = 1 - (st.menuWarmAlt or 0)
      if st.menuWarmAlt == 1 then
        return wp, wo
      end
    elseif (st.totalLaps or 0) >= 255 then
      st.menuPollAlt = 1 - (st.menuPollAlt or 0)
      if st.menuPollAlt == 1 then
        return K.PAGE_PRAC_LAPS, 1
      end
    end
  end
  return K.PAGE_PRAC_LIVE, 0x80 + bit32.band(nextPilotPollOffset(), 0x1F)
end

pushCRSF = function(seq, cmd, a0, a1, extraStr)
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
  kbLayer = (mode == "callsign" or mode == "new_prac") and 2 or 1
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
    nextTick = ok and (now + 32) or (now + 2),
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
    if ack ~= st.ackSeq then
      st.ackSeq = ack
    end
    if txRetry and txRetry.seq == ack then
      if txRetry.cmd == K.CMD_PILOT_HIST_SEEK and st.lapsMod and st.lapsState then
        st.lapsMod.onSeekAck(st.lapsState)
        lastPollTick = 0
      elseif txRetry.cmd == K.CMD_PRAC_LAP_FILTER and st.lapsState then
        st.lapsState.histBase = 0
        st.lapsState.histPendingBase = nil
        lastPollTick = 0
      end
      txRetry = nil
    end
    if not txRetry and nextSeq == ack then
      nextSeq = (ack % 250) + 1
    end
  end
end

local function parseLivePage(d)
  if #d < 56 then return end
  local nowT = getTime()
  st.liveSeen = true
  local prevRun = st.running
  local fl = d[5] or 0
  st.running = bit32.btest(fl, 0x01)
  st.paused = bit32.btest(fl, 0x02)
  local rawOff = d[6] or 0
  local isRoster = bit32.btest(rawOff, 0x80)
  local respOff = isRoster and bit32.band(rawOff, 0x7F) or bit32.band(rawOff, 0x1F)
  local srvClk = (d[7] or 0) + (d[8] or 0) * 256
  st.clockSec = srvClk
  local estClk = (st.clockAnchorSec or srvClk) + ((st.running and st.clockAnchorTick) and math.floor(math.max(0, (nowT - st.clockAnchorTick) / 100.0)) or 0)
  if (not st.running) or (not prevRun) or (st.clockAnchorTick == nil) or (math.abs(srvClk - estClk) >= 3) or ((nowT - (st.clockLastSync or 0)) >= 3000) then
    st.clockAnchorSec = srvClk
    st.clockAnchorTick = nowT
    st.clockLastSync = nowT
  end
  handleAck(d[9] or 0)
  st.rbMask = d[10] or 0
  local laps8 = d[12] or 0
  if laps8 < 255 then
    st.totalLaps = laps8
    st.totalLapsExact = true
  elseif (st.totalLaps or 0) < 255 then
    st.totalLaps = 255
    st.totalLapsExact = false
  end
  if isRoster then
    st.rosterSeen = true
    local prevRTot = st.rosterTotal or 0
    st.rosterTotal = d[11] or 0
    if st.rosterTotal ~= prevRTot or not st.rosterCache then
      st.rosterCache = {}
      if (st.rosterScroll or 0) > math.max(0, st.rosterTotal - 4) then
        st.rosterScroll = math.max(0, st.rosterTotal - 4)
      end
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
    if tab == 2 and st.rosterTotal > 0 then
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
  local prevTot = st.pilotTotal or 0
  st.pilotTotal = d[11] or 0
  if st.pilotTotal ~= prevTot or not st.pilotCache then
    st.pilotCache = {}
    if (st.pilotScroll or 0) > math.max(0, st.pilotTotal - 4) then
      st.pilotScroll = math.max(0, st.pilotTotal - 4)
    end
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
      st.pilotCache[respOff + i - 1] = { slot = slot, name = nm, active = act, armed = arm, ch = ch, laps = laps, lastCs = lcs }
    end
  end
  hasEverConnected = true
  lastServerTick = getTime()
  -- If the current visible window still has uncached rows (e.g. Overview shows 6 rows while each 0x13 frame carries 4),
  -- immediately schedule the next chunk poll instead of waiting for the 1s heartbeat.
  if (tab == 1 or tab == 2 or (tab == 3 and lapFilterSlot == nil)) and st.pilotTotal > 4 then
    local sc = (tab == 3) and (lapMenuScroll or 0) or ((tab == 1 and st.pilotTotal <= 8) and 0 or (st.pilotScroll or 0))
    local vis = (tab == 1) and ((st.pilotTotal <= 8) and 8 or 6) or 5
    for i = sc, math.min(st.pilotTotal - 1, sc + vis - 1) do
      if not st.pilotCache[i] then
        lastPollTick = 0
        break
      end
    end
  end
end

local function parseLapsPage(d)
  if #d < 56 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  if (d[5] or 0) == 0xFD then
    st.lapSumSeen = true
    handleAck(d[6] or 0)
    local start = d[7] or 0
    local totPilots = d[8] or 0
    local totLaps16 = (d[9] or 0) + (d[10] or 0) * 256
    local cnt = math.min(2, d[11] or 0)
    st.totalLaps = totLaps16
    st.totalLapsExact = true
    if st.lapSummaryTotal ~= totPilots or not st.lapSummaryCache then
      st.lapSummaryCache = {}
    end
    st.lapSummaryTotal = totPilots
    for i = 1, cnt do
      local base = 12 + (i - 1) * 21
      local slot = d[base] or 0
      if slot > 0 then
        local spk = {}
        for si = 0, 5 do
          local sv = d[base + 15 + si] or 255
          if sv <= 254 then spk[#spk + 1] = sv end
        end
        st.lapSummaryCache[start + i - 1] = {
          slot = slot,
          name = readAscii(d, base + 1, 8),
          laps = (d[base + 9] or 0) + (d[base + 10] or 0) * 256,
          bestCs = (d[base + 11] or 0) + (d[base + 12] or 0) * 256,
          best3Cs = (d[base + 13] or 0) + (d[base + 14] or 0) * 256,
          spark = spk,
          col332 = d[53 + i] or 0,
        }
      end
    end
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
    lastServerTick = getTime()
    return
  end
  st.hasMoreLaps = bit32.btest(d[5] or 0, 0x80)
  st.lapCount = bit32.band(rawCnt, 0x07)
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
  wiz.myCh         = decodeCh(d[7] or 0)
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
        done = row.done, dirLocked = row.dirLocked, dirIsMe = row.dirIsMe, metric = row.metric, pilots = row.pilots, name = row.name,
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
    local ch = decodeCh(bit32.band(bc, 0x7F))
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
    if bpWifiState == 1 and bit32.btest(bpFlags, 0x01) then
      wifiMgr.serverKnown = true
    end
    local s = readAscii(d, 15, math.min(18, #d - 14))
    bpSsid = (s ~= "---") and s or ""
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
      _P.logEvent("PD", "WIFI_FAIL ssid=" .. failSsid .. " st=" .. tostring(bpWifiState))
      showErrorModal("CONNECTION FAILED", "Could not join " .. clipStr(failSsid, 14) .. " - check password", 2)
    elseif bpWifiState == 1 and (now - (wifiMgr.joinStartTick or 0)) >= 120 then
      wifiMgr.joinPhase = 2
      wifiMgr.connectedUntilTick = now + 600
      _P.logEvent("PD", "WIFI_OK ssid=" .. tostring(bpSsid) .. " ip=" .. tostring(bpIp))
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
      _P.logEvent("PD", "WIFI_JOIN 0x0B ssid=" .. ssid .. " plen=" .. tostring(#pass))
      sendBpCmd(0x0B, #ssid, useSaved, nil, ssid .. pass)
    elseif #ssid > 0 then
      _P.logEvent("PD", "WIFI_JOIN 0x04+0x05 ssid=" .. ssid .. " plen=" .. tostring(#pass))
      sendBpCmd(K.CMD_BP_WIFI_SET_SSID, 0, 0, nil, ssid, function()
        sendBpCmd(K.CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass, nil, true)
      end)
    else
      _P.logEvent("PD", "WIFI_JOIN 0x05 plen=" .. tostring(#pass))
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
    listActive = "roster"
    listEnterFocus = true
    sendCmd(K.CMD_PRAC_ROSTER_FILTER, st.rosterActiveOnly and 1 or 0, 0, trimmed ~= "" and ("Filter: " .. clipStr(trimmed, 12)) or "Cleared Filter", true, trimmed)
    lastPollTick = 0
  elseif kbMode == "roster_add" then
    kbMode = nil
    focusIdx = 0
    rosterEditSlot = nil
    if trimmed ~= "" then
      st.rosterFilter = ""
      st.rosterCache = {}
      st.pilotCache = {}
      st.rosterScroll = 0
      listActive = "roster"
      listEnterFocus = true
      sendCmd(K.CMD_PRAC_ADD_PILOT, 0, 0, "Added " .. clipStr(trimmed, 12), false, trimmed)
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
  elseif kbMode == "new_prac" then
    local sName = trimmed ~= "" and trimmed or "Open Practice"
    kbMode = nil
    wiz.rowCache = {}
    wizStep = 2
    wiz.pickingPilot = false
    focusIdx = IS_COLOR and 0 or 1
    sendCmd(K.CMD_DIR_CREATE_PRAC, 0, 0, "Started " .. clipStr(sName, 14), true, sName)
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
    sendCmd(K.CMD_PILOT_CREATE, 0, 0x13, "Paired: " .. clipStr(trimmed, 10), true, trimmed)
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

local function pollTelemetry()
  if not crossfireTelemetryPop then return end
  local now = getTime()
  wifiMgr.hideClk = (wizMode or tab >= 2)
  wifiMgr.estClk = (st.clockAnchorSec or st.clockSec or 0) + ((st.running and st.clockAnchorTick) and math.floor(math.max(0, (now - st.clockAnchorTick) / 100.0)) or 0)
  for _ = 1, 8 do
    local cmd, d = crossfireTelemetryPop()
    if cmd == nil then break end
    if cmd == CRSF_WRITE and d and d[1] == RADIO_ADDR and d[2] == BP_ADDR and d[3] == 0x53 then
      local _preDirty = uiDirty
      local _chg = _P.frameChanged(wifiMgr, d)
      uiDirty = true
      if d[4] == K.PAGE_PRAC_LIVE then parseLivePage(d)
      elseif d[4] == K.PAGE_PRAC_LAPS then parseLapsPage(d)
      elseif d[4] == K.PAGE_PRAC_PILOT_MAIN and #d >= 56 and (d[25] or 0) == 0xFD then
        hasEverConnected = true
        lastServerTick = now
        handleAck(d[9] or 0)
        local fl = d[5] or 0
        local rawBc = d[7] or 0
        local bIdx = bit32.band(bit32.rshift(rawBc, 4), 0x07)
        local cIdx = bit32.band(rawBc, 0x0F)
        local chStr = (bIdx > 0 and cIdx > 0) and (_P.vtxBandInfo(bIdx).prefix .. tostring(cIdx)) or "--"
        local freq = (bIdx > 0 and cIdx > 0) and _P.vtxFreq(bIdx, cIdx) or 0
        local laps16 = (d[40] or 0) + (d[41] or 0) * 256
        local rec3 = {}
        for k = 0, 2 do
          local base = 28 + k * 4
          local lNum = (d[base] or 0) + (d[base + 1] or 0) * 256
          local lCs = (d[base + 2] or 0) + (d[base + 3] or 0) * 256
          if lNum > 0 and lCs > 0 then
            rec3[#rec3 + 1] = { num = lNum, cs = lCs }
          end
        end
        local hubName = readAscii(d, 42, 15)
        st.pilotHub = {
          slot = d[6] or 0,
          name = hubName,
          onTrack = bit32.btest(fl, 0x02),
          ch = chStr,
          freq = freq,
          laps = (laps16 > 0) and laps16 or (d[18] or 0),
          lastCs = (d[19] or 0) + (d[20] or 0) * 256,
          pbCs = (d[21] or 0) + (d[22] or 0) * 256,
          best3Cs = (d[23] or 0) + (d[24] or 0) * 256,
          avgCs = (d[26] or 0) + (d[27] or 0) * 256,
          recent3 = rec3,
        }
        if chanEditPilot and chanEditPilot.slot == st.pilotHub.slot and hubName ~= "" then
          chanEditPilot.name = hubName
        end
      elseif d[4] == K.PAGE_PRAC_PILOT_HIST then
        local lm, ls = ensureLapsMod()
        if lm and ls then
          hasEverConnected = true
          lastServerTick = now
          lm.parseHistPage(ls, d, handleAck)
        end
      elseif d[4] == K.PAGE_DIR_SESSIONS then parseDirSessionsPage(d)
      elseif d[4] == K.PAGE_CLAIM_UID then parseClaimPage(d)
      elseif d[4] == 0x17 and #d >= 37 and (d[6] or 0) == 0xFE then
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
          if not sigChromeChg and tab == 6 and not isOfflineOverlayActive(now) and not modal and not errModal then
            _chg = false
          end
        end
      elseif d[4] == 0x1B and #d >= 56 then
        hasEverConnected = true
        lastServerTick = now
        local sf = d[5] or 0
        local r = st.revRssi
        if not r then
          r = { bins = {}, markers = {} }
          for bi = 1, 52 do r.bins[bi] = 5 end
          st.revRssi = r
        end
        r.hasSamples = bit32.btest(sf, 0x08)
        r.isLive = bit32.btest(sf, 0x10)
        handleAck(d[6] or 0)
        local rawEnter = d[7] or 36
        r.enterLvl = bit32.band(rawEnter, 0x3F)
        r.canPrev = bit32.btest(rawEnter, 0x80)
        r.canNext = bit32.btest(rawEnter, 0x40)
        r.laps = bit32.band(d[8] or 0, 0x7F)
        r.lastCs = (d[9] or 0) + (d[10] or 0) * 256
        local d11 = d[11] or 20
        r.spanSec = math.max(1, bit32.band(d11, 0x3F))
        r.nExtra = bit32.rshift(d11, 6) + (bit32.btest(d[8] or 0, 0x80) and 4 or 0)
        local ordByte = d[17] or 0x10
        r.firstOrd = bit32.band(ordByte, 0x0F)
        r.firstLap = math.max(1, bit32.rshift(ordByte, 4))
        local mList, nextLap = {}, r.firstLap
        for m = 0, 4 do
          local mb = d[12 + m] or 0
          local bin1 = bit32.band(mb, 0x3F)
          if bin1 >= 1 and bin1 <= 52 then
            local scr = bit32.btest(mb, 0x40)
            local isHS = bit32.btest(mb, 0x80)
            local lbl = scr and "X" or (isHS and "HS" or ("L" .. tostring(nextLap)))
            if not scr and not isHS then nextLap = nextLap + 1 end
            mList[#mList + 1] = { bin = bin1, scratched = scr, isHS = isHS, ord = r.firstOrd + m, lbl = lbl }
          end
        end
        r.markers = mList
        if st.revChartActive then
          if #mList > 0 then
            if st.revEdgeSeek == "last" then
              st.revChartOrd = mList[#mList].ord
              st.revEdgeSeek = nil
            elseif st.revEdgeSeek == "first" then
              st.revChartOrd = mList[1].ord
              st.revEdgeSeek = nil
            else
              local found = false
              for mi = 1, #mList do
                if mList[mi].ord == st.revChartOrd then found = true; break end
              end
              if not found then st.revChartOrd = mList[1].ord end
            end
          elseif bit32.band(bit32.rshift(sf, 2), 1) == bit32.band(st.revZoom or 7, 1) then
            st.revEdgeSeek = nil
            st.revChartOrd = -1
          end
        end
        local bins = r.bins
        for g = 0, 12 do
          local base = 18 + g * 3
          local b0, b1, b2, idx = d[base] or 0, d[base + 1] or 0, d[base + 2] or 0, g * 4
          bins[idx + 1] = bit32.band(b0, 0x3F)
          bins[idx + 2] = bit32.bor(bit32.rshift(b0, 6), bit32.lshift(bit32.band(b1, 0x0F), 2))
          bins[idx + 3] = bit32.bor(bit32.rshift(b1, 4), bit32.lshift(bit32.band(b2, 0x03), 4))
          bins[idx + 4] = bit32.rshift(b2, 2)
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
      _P.logEvent("PD", "LINK_LOST bpSt=" .. tostring(bpWifiState) .. " ip=" .. tostring(bpIp))
      if playTone then playTone(300, 160, 0) end
    else
      focusIdx = IS_COLOR and 0 or 1
      _P.logEvent("PD", "LINK_OK ip=" .. tostring(bpIp))
      setToast("Reconnected to SlapRF", 130)
      if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate caches and ephemeral server-side filters after reconnect/server restart.
      st.rosterCache = {}
      st.pilotCache = {}
      st.lapSummaryCache = {}
      st.liveSeen = false
      st.rosterSeen = false
      st.lapSumSeen = false
      st.trackTimers = nil
      wiz.rowCache = {}
      wiz.claimCache = {}
      if tab == 2 and (st.rosterActiveOnly or (st.rosterFilter or "") ~= "") then
        sendCmd(K.CMD_PRAC_ROSTER_FILTER, st.rosterActiveOnly and 1 or 0, 0, "", true, st.rosterFilter or "")
      elseif tab == 3 and lapFilterSlot ~= nil and lapFilterSlot > 0 then
        if st.lapsMod and st.lapsState then st.lapsMod.reset(st.lapsState) end
        sendCmd(K.CMD_PRAC_LAP_FILTER, lapFilterSlot, 0, "", true)
      elseif tab == 8 and st.revSlot ~= nil and st.revSlot > 0 then
        sendCmd(K.CMD_PRAC_LAP_FILTER, st.revSlot, 2, "", true)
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
          txRetry.nextTick = now + 32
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
  local isSigTab = (not wizMode) and (not wifiMgr.open) and (tab == 6)
  local inLapsTbl = (not wizMode) and (not wifiMgr.open) and (tab == 3) and (lapFilterSlot ~= nil) and (st.lapsState ~= nil)
  local lapsVis = inLapsTbl and st.lapsState.histNeedVis
  local lapsWarm = inLapsTbl and st.lapsState.histPrefetching
  local fastHydrate = false
  local menuWarm = false
  if (not wizMode) and (not wifiMgr.open) and (not kbMode) then
    if tab == 0 then
      if (st.totalLaps or 0) >= 255 and not st.totalLapsExact then
        fastHydrate = true
      elseif st.menuWarmTarget() ~= nil then
        menuWarm = true
      end
    elseif tab == 4 then
      if st.trackTimers == nil then fastHydrate = true end
    elseif tab == 2 and (chanEditPilot == nil or chanEditPilot.mode ~= "hub") then
      if not st.rosterSeen then
        fastHydrate = true
      else
        local rTot = st.rosterTotal or 0
        local sc = st.rosterScroll or 0
        for i = sc, math.min(rTot - 1, sc + 4) do
          if not (st.rosterCache and st.rosterCache[i]) then fastHydrate = true; break end
        end
      end
    elseif (tab == 1) or (tab == 3 and lapFilterSlot == nil) or (tab == 8 and st.revSlot == nil) then
      local pTot = st.lapSummaryTotal or st.pilotTotal or 0
      if pTot > 0 then
        local sc = (tab == 1 and pTot <= 8) and 0 or ((tab == 3) and (lapMenuScroll or 0) or ((tab == 8) and (st.revScroll or 0) or (st.pilotScroll or 0)))
        local span = (tab == 1 and pTot <= 8) and 7 or 4
        for i = sc, math.min(pTot - 1, sc + span) do
          if (tab == 1 and not (st.pilotCache and st.pilotCache[i])) or not (st.lapSummaryCache and st.lapSummaryCache[i]) then
            fastHydrate = true
            break
          end
        end
      end
    end
  end
  local pollPeriod = kbMode and 90 or (lapsVis and 2 or ((lapsWarm or fastHydrate) and 3 or (menuWarm and 8 or (isSigTab and 10 or (fastScan and 35 or 40)))))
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
    if isSigTab or pid == 0x1B then
      st.sigHb = 1 - (st.sigHb or 0)
      local armBit = (pid ~= 0x1B and isQuadArmed()) and ARMED_OFFSET_BIT or 0
      sendOff = bit32.band(poff, pid == 0x1B and 0xBF or 0x9F) + (st.sigHb == 1 and HB_OFFSET_BIT or 0) + armBit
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

local function fmtClockLive(now)
  local base = st.clockAnchorSec or st.clockSec or 0
  local sec = base
  if st.running and st.clockAnchorTick then
    sec = base + math.floor(math.max(0, (now - st.clockAnchorTick) / 100.0))
  end
  return fmtClock(sec)
end

local function triggerClearLaps()
  st.clearAllConfirm = true
  focusIdx = 1
  uiDirty = true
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
  _P.drawSegmentedTabs(buttons, focusIdx, tabs, activeIdx, onSelect, x or 242, w or 230, {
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

st.resetRevRssiNav = function()
  st.revChartActive = false
  st.revChartOrd = -1
  st.revEdgeSeek = nil
  st.revRefocusChart = false
  st.revReturnToChart = false
  st.rssiKeepKey = nil
end

st.syncRevRssiChart = function()
  local r = st.revRssi
  local ms = (r and r.hasSamples and r.markers) or {}
  if (not st.revChartActive) or #ms == 0 then
    st.revChartOrd = -1
    return 0, nil
  end
  if st.revEdgeSeek == "last" then
    st.revChartOrd = ms[#ms].ord
    st.revEdgeSeek = nil
    return #ms, ms[#ms]
  elseif st.revEdgeSeek == "first" then
    st.revChartOrd = ms[1].ord
    st.revEdgeSeek = nil
    return 1, ms[1]
  end
  for i = 1, #ms do
    if ms[i].ord == st.revChartOrd then return i, ms[i] end
  end
  st.revChartOrd = ms[1].ord
  return 1, ms[1]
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

local function addPillBtn(x, y, w, h, lbl, bg, fg, bord, fn, bypass, hitKey, outerBg, tiny, dotPhase, icon)
  local idx = #buttons + 1
  local defBord = bord or C_BORD_HI
  local outBg = outerBg or C_SURF
  local function paint(foc)
    _P.drawStadiumPill(x, y, w, h, lbl, fg, bg, foc and C_ACCENT or defBord, outBg, foc, icon, dotPhase)
  end
  buttons[idx] = { x=x, y=y, w=w, h=h, label=lbl, target=hitKey or lbl, action=fn, bypass=bypass, repaint=(dotPhase == nil and paint or nil) }
  paint(focusIdx == idx)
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
  elseif kbMode == "new_prac" then
    return 24, "New Practice Session", "STEP 1 OF 2", "Type practice session name...", "START PRACTICE",
      "Creates and starts a fresh Practice session in SlapRF immediately"
  else
    return 12, "Flying Director Callsign", "STEP 2 OF 2", "Type your pilot callsign...", "PAIR RADIO",
      "Pairs your radio for ELRS Goggles OSD, VTX push & arm tracking"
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
      appTitle = "SlapRF  |  Practice Director", splashBadge = "PRACTICE  |  DIRECTOR", splashPillW = 176,
      srvLabel = "3. SlapRF Practice Server", discoverTitle = "CONNECTING TO SLAPRF PRACTICE SERVER", discoverSub = "Auto-discovers via mDNS & UDP :5489, or set manual Server IP", discoverFooter = "Director Setup Wizard opens automatically on connect  |  RTN exits",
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
      getNet = function() return { bpWifiState=bpWifiState, bpIp=bpIp, bpSsid=bpSsid, bpMdns=bpMdns, bpFlags=bpFlags, bpServerIp=bpServerIp, bpServerPort=bpServerPort, lastBpTick=lastBpTick, toastMsg=toastMsg, toastUntil=toastUntil, bootTick=bootTick, splashTicks=SPLASH_TICKS } end,
      getKbMeta = function(m)
        if m == "roster_filter" then
          return { maxLen=16, title="Search or Add Pilot", pill="ROSTER", placeholder="Type callsign letters...", submit="SEARCH", footer="Search practice roster by callsign  |  Submit empty to show all" }
        elseif m == "roster_add" then
          return { maxLen=14, title="Add Pilot to Practice", pill="ROSTER", placeholder="Type pilot callsign...", submit="ADD PILOT", footer="Creates pilot (or reuses existing match) & checks them in" }
        elseif m == "filter" then
          return { maxLen=16, title="Search or Add Pilot", pill="SEARCH", placeholder="Type callsign letters...", submit="SEARCH", footer="Search pilot list by callsign  |  Submit empty to show all" }
        elseif m == "callsign" then
          return { maxLen=14, title="New Pilot Profile", pill="STEP 2 OF 2", placeholder="Type your callsign...", submit="CREATE & PAIR", footer="Creates pilot & pairs this radio automatically" }
        elseif m == "new_prac" then
          return { maxLen=24, title="New Practice Session", pill="STEP 1 OF 2", placeholder="e.g. Evening Whoop Practice...", submit="CREATE SESSION", footer="Creates & starts Practice session immediately" }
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

local function selectDirectorPracticeRow(r)
  if not r or r.idx1 <= 0 then return end
  if r.dirLocked then
    showErrorModal("DIRECTOR LOCKED", "This session is already managed by a different pilot.", 2)
    return
  end
  wizMode = false
  wiz.fromMenu = false
  wiz.pickingPilot = false
  listActive = nil
  tab = 0
  focusIdx = IS_COLOR and 0 or 1
  local flags = 1 + (wiz.flyingDir and 0x80 or 0)
  sendCmd(K.CMD_DIR_SELECT_PRAC, r.idx1, flags, "Selected " .. clipStr(r.name, 14), true)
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
    lcd.drawText(50, vcenter(0, 36, FH_STD), wiz.fromMenu and "Sessions" or "Select session (3/3)", C_TEXT + BOLD)

    lcd.drawText(12, 41, "SELECT A PRACTICE SESSION TO DIRECT", C_MUTED + SMLSIZE)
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
          label = r.name, target = "PRAC_ROW_" .. tostring(s), bypass = true,
          isSessRow = true, rowPos = s,
          repaint = function(foc)
            _P.repaintBoxBorder(8, cy, fullW, 54, foc and C_BORD_HI or defBord, C_BG)
            lcd.drawFilledRectangle(14, cy + 10, 3, 34, r.active and C_GOOD or (foc and C_ACCENT or defBarCol))
          end,
          action = function() selectDirectorPracticeRow(rowObj) end,
        }
        local rowFoc = (focusIdx == idx)
        local bCol = rowFoc and C_BORD_HI or (r.active and C_GOOD_BORD or (r.selected and C_BORD_HI or C_BORDER))
        drawBox(8, cy, fullW, 54, r.selected and C_SURF2 or C_SURF, bCol, 8)
        local barCol = r.active and C_GOOD or (rowFoc and C_ACCENT or (r.selected and C_BORD_HI or C_BORDER))
        lcd.drawFilledRectangle(14, cy + 10, 3, 34, barCol)
        lcd.drawText(24, cy + 7, clipStr(r.name, 18), C_TEXT + BOLD)
        lcd.drawText(24, cy + 30, string.format("%d laps recorded  |  %d pilots in session", r.metric, r.pilots), C_MUTED + SMLSIZE)

        local pTxt = r.dirLocked and "LOCKED" or (r.active and "RUNNING" or (r.paused and "PAUSED" or (r.selected and "SELECTED" or (r.done and "HISTORY" or "READY"))))
        local pCol = r.dirLocked and C_BAD or (r.active and C_GOOD or (r.paused and C_WARN or (r.selected and C_ACCENT or C_TEXT2)))
        local pBg  = r.dirLocked and C_BAD_BG or (r.active and C_GOOD_BG or (r.paused and C_WARN_BG or (r.selected and C_ACC_BG or C_SURF2)))
        local pBrd = r.dirLocked and C_BAD_BORD or (r.active and C_GOOD_BORD or (r.paused and C_BORD_SEC or (r.selected and C_ACC_BORD or C_BORDER)))
        drawPill(8 + fullW - 98, cy + 16, 88, 22, pTxt, pCol, pBg, pBrd, r.selected and C_SURF2 or C_SURF)
      elseif absIdx < total then
        drawBox(8, cy, fullW, 54, C_SURF, C_BORDER, 8)
        lcd.drawText(18, vcenter(cy, 54, FH_SML), "Loading practice session...", C_MUTED + SMLSIZE)
      elseif s == 1 then
        drawBox(8, cy, fullW, 54, C_SURF, C_BORDER, 8)
        lcd.drawText(18, vcenter(cy, 54, FH_SML), "No sessions assigned to you. Enable Director in the SlapRF app.", C_MUTED + SMLSIZE)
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
      and string.format("Showing %d-%d of %d sessions  |  Roll wheel to browse  |  ENTER selects", sc + 1, math.min(total, sc + 3), total)
      or "Enable Director on your pilot in the SlapRF app to manage a session"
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
      lcd.drawText(28, 120, "Pairs your radio profile - check-in happens when you pick a session", C_TEXT2 + SMLSIZE)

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

local function openPilotLaps(slot, name)
  local lm, ls = ensureLapsMod()
  if lm and ls then lm.reset(ls) end
  lapFilterSlot = slot
  lapFilterName = name or "Pilot"
  listActive = "laps"
  listEnterFocus = true
  focusIdx = 0
  sendCmd(K.CMD_PRAC_LAP_FILTER, slot, 0, nil, true)
  lastPollTick = 0
  uiDirty = true
end

local function closePilotLaps()
  sendCmd(K.CMD_PRAC_LAP_FILTER, 0, 0, nil, true)
  if lapReturnPilot then
    chanEditPilot = lapReturnPilot
    lapReturnPilot = nil
    lapFilterSlot = nil
    listActive = nil
    tab = 2
    focusIdx = 0
    uiDirty = true
    return
  end
  lapFilterSlot = nil
  listActive = nil
  focusIdx = (savedLapMenuFocus and savedLapMenuFocus > 0) and savedLapMenuFocus or 0
  lastPollTick = 0
  uiDirty = true
end

local function makeLapsCtx()
  return {
    _P = _P,
    C = {
      BG = C_BG, SURF = C_SURF, SURF2 = C_SURF2, SURF3 = C_SURF3,
      BORDER = C_BORDER, BORD_HI = C_BORD_HI, TEXT = C_TEXT, TEXT2 = C_TEXT2, MUTED = C_MUTED,
      ACCENT = C_ACCENT, GOOD = C_GOOD, GOOD_BG = C_GOOD_BG, GOOD_BORD = C_GOOD_BORD,
      PURPLE = st.cPurple or C_TEXT2,
    },
    title = clipStr(lapFilterName or "Laps", 11),
    clearTitle = "CLEAR LAPS?",
    clearLine1 = "This will permanently delete all laps for",
    clearLine2 = clipStr(lapFilterName or "this pilot", 20) .. " in this session. Continue?",
    buttons = buttons,
    getFocusIdx = function() return focusIdx end,
    setFocusIdx = function(v) focusIdx = v end,
    getListActive = function() return listActive end,
    setListActive = function(v, enterFoc) listActive = v; if enterFoc then listEnterFocus = true end end,
    consumeEnterFocus = function() local v = listEnterFocus; listEnterFocus = false; return v end,
    consumeRefocusLaps = function()
      if listRefocus == "laps" then listRefocus = nil; return true end
      return false
    end,
    markDirty = function() uiDirty = true end,
    onPollNow = function() lastPollTick = 0; uiDirty = true end,
    onBack = closePilotLaps,
    onSeek = onLapsSeek,
    onScratchLap = function(rObj)
      sendCmd(K.CMD_PRAC_SCRATCH_LAP, rObj.idLo, rObj.idHi, nil, false)
      uiDirty = true
    end,
    onDeleteLap = function(dl)
      sendCmd(K.CMD_PILOT_DELETE_LAP, dl.idLo, dl.idHi, "Deleted Lap " .. tostring(dl.num), false)
      lastPollTick = 0
      uiDirty = true
    end,
    onClearAllLaps = function()
      sendCmd(K.CMD_PILOT_CLEAR_LAPS, 0, 0, "Cleared " .. clipStr(lapFilterName or "pilot", 10) .. " laps", false)
      lastPollTick = 0
      uiDirty = true
    end,
    addBackBtn = function(act)
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, act, true, "LAP_SUB_BACK", true, 6, C_SURF)
    end,
    addPillBtn = function(x, y, w, h, lbl, bg, fg, bd, act, tgt, outerBg, icon)
      addPillBtn(x, y, w, h, lbl, bg, fg, bd, act, true, tgt, outerBg, false, nil, icon)
    end,
    addBtn = function(x, y, w, h, lbl, bg, fg, bd, act, tgt, small, rad, outerBg)
      addBtn(x, y, w, h, lbl, bg, fg, bd, act, true, tgt, small, rad, outerBg)
    end,
    drawBox = drawBox,
    drawPill = drawPill,
  }
end

local function renderColorOverlayModal(now)
  local clearConfirm = (st.lapsState and st.lapsState.clearLapsConfirm)
  local delConfirm = (st.lapsState and st.lapsState.deleteLapConfirm)
  if not isOfflineOverlayActive(now) and not errModal and not unpairConfirm and not st.bandModal and not clearConfirm and not delConfirm and not st.clearAllConfirm then return end
  buttons = {}
  if st.bandModal and not isOfflineOverlayActive(now) then
    local curB = (chanEditPilot and chanEditPilot.viewBand) or 1
    if focusIdx < 1 or focusIdx > #_P.VTX_BANDS then
      for i = 1, #_P.VTX_BANDS do
        if _P.VTX_BANDS[i].id == curB then focusIdx = i; break end
      end
    end
    _P.drawBandPickerModal(buttons, focusIdx, curB, getNetCtx().C, function(bId)
      if chanEditPilot then chanEditPilot.viewBand = bId end
      st.bandModal = false
      focusIdx = 0
      uiDirty = true
    end)
    return
  end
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
  elseif st.clearAllConfirm then
    drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
    lcd.drawText(mx + 16, my + 13, "CLEAR ALL LAPS?", C_TEXT + BOLD)
    drawPill(mx + mw - 88, my + 12, 76, 22, "CONFIRM", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
    lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
    lcd.drawText(mx + 16, my + 56, "This will permanently delete all laps for", C_TEXT + SMLSIZE)
    lcd.drawText(mx + 16, my + 76, "every pilot in this session. Continue?", C_TEXT + SMLSIZE)
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    addBtn(mx + 16, my + 114, 160, 36, "CANCEL", C_SURF2, C_TEXT2, C_BORDER, function()
      st.clearAllConfirm = false
      focusIdx = 0
      uiDirty = true
    end, true, "CLEAR_ALL_CANCEL", true, 6, C_SURF)
    addBtn(mx + 186, my + 114, 166, 36, "CLEAR LAPS", C_SURF3, C_TEXT, C_BORD_HI, function()
      st.clearAllConfirm = false
      st.lapSummaryCache = {}
      st.totalLaps = 0
      focusIdx = 0
      sendCmd(K.CMD_PRAC_CLEAR, 0, 0, "Cleared Practice Laps", false)
      lastPollTick = 0
      uiDirty = true
    end, true, "CLEAR_ALL_OK", true, 6, C_SURF)
  elseif delConfirm then
    if st.lapsMod and st.lapsState then
      st.lapsMod.drawDeleteModal(st.lapsState, makeLapsCtx())
    end
  elseif clearConfirm then
    if st.lapsMod and st.lapsState then
      st.lapsMod.drawClearModal(st.lapsState, makeLapsCtx())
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
  local _ovOpen = (isOfflineOverlayActive(now) or (errModal ~= nil) or unpairConfirm or st.bandModal or st.clearAllConfirm or (st.lapsState and (st.lapsState.clearLapsConfirm or st.lapsState.deleteLapConfirm ~= nil)))
  local _savedFocus = focusIdx
  if _ovOpen then focusIdx = 0 end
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
    renderColorOverlayModal(now)
    return
  end

  local online = isLinkOnline(now)
  local armedNow = isQuadArmed()
  local runCol  = st.running and C_GOOD or C_PAUSE
  local runBg   = st.running and C_GOOD_BG or C_PAUSE_BG
  local runBord = st.running and C_GOOD_BORD or C_PAUSE_BORD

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
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Practice Director", C_TEXT + BOLD)
    end
    if unifiedMode then
      _P.drawRoleSwitcher(buttons, focusIdx, 246, 6, 112, false, getNetCtx().C, function() switchViewReq = "SWITCH_TO_PILOT" end, true)
    elseif armedNow then
      drawArmLockPill(302)
    end
    drawPill(366, 6, 106, 24, st.running and "LIVE" or "PAUSED", runCol, runBg, runBord, C_SURF)

    local profBadge = (wiz.mySlot > 0 and wiz.myName ~= "") and clipStr(wiz.myName, 10) or "DIR ONLY"
    local curClk = fmtClockLive(now)
    st._lastMenuClk = curClk
    local runMono = (st.running or st.paused or (st.clockSec or 0) > 0) and { prefix = st.running and "LIVE" or "PAUSED", clock = curClk } or nil
    st._menuRunMono = runMono
    local runTone = st.running and "good" or (st.paused and "pause" or nil)
    local menuRows = {
      { "Track",    string.format("MIN %ds  |  RF %d%%", st.minLapSec, st.rfSensPct), function() ruleEdit = nil; navTo(4) end, "MENU_TRACK", nil, "track", nil, bypass = true },
      { "Pilots",   tostring(st.pilotTotal or 0) .. " PILOTS",                        function() navTo(2) end, "MENU_PILOTS", nil, "pilots", nil, bypass = true },
      { "Run",      runMono and "" or "READY",                                        function() navTo(1) end, "MENU_RUN", runMono, "stopwatch", runTone, bypass = true },
      { "Laps",     st.totalLaps > 0 and (tostring(st.totalLaps) .. " LAPS") or "--", function() lapReturnPilot = nil; lapFilterSlot = nil; lapMenuScroll = 0; navTo(3) end, "MENU_LAPS", nil, "laps", nil, bypass = true },
      { "Review",   "RSSI", function() st.revSlot = nil; st.revZoom = 7; st.revSelOrd = -1; st.revAddMode = false; st.resetRevRssiNav(); st.revScroll = 0; navTo(8) end, "MENU_REVIEW", nil, "review", "info", bypass = true },
      { "Signals",  "LIVE RF", function()
          if not st.sigMod then
            local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua", "bt")
            if fn then st.sigMod = fn() end
          end
          if st.sigMod then
            if not st.sig then st.sig = st.sigMod.newState() else st.sig.scope = 0; st.sigMod.resetBuffers(st.sig) end
          end
          navTo(6)
        end, "MENU_SIGNALS", nil, "signals", "accent", bypass = true },
      { "Settings", _P.menuStyleLabel(),                                              function() _P.cancelDirSwitchEdit(); navTo(7) end, "MENU_SETTINGS", nil, "sliders", nil, bypass = true },
      { "Profile",  profBadge,                                                        function() navTo(5) end, "MENU_PROFILE", nil, "profile", nil, bypass = true },
    }
    st.menuTotal = #menuRows
    _P.drawMainMenu({
      LCD_W = LCD_W, isDirector = true, state = st, rows = menuRows,
      buttons = buttons, getFocus = function() return focusIdx end, setFocus = function(v) focusIdx = v end,
      drawBox = drawBox, onSelect = function(bIdx) savedMenuFocus = bIdx end,
      C = { BG=C_BG, SURF=C_SURF, SURF2=C_SURF2, BORDER=C_BORDER, BORD_HI=C_BORD_HI, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, GOOD=C_GOOD, PAUSE=C_PAUSE, INFO=C_SEM.revFg },
    })

  elseif tab == 1 then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Run", C_TEXT + BOLD)
    if lcd.drawFilledCircle then
      lcd.drawFilledCircle(94, 18, 4, runCol)
    else
      lcd.drawFilledRectangle(90, 14, 8, 8, runCol)
    end
    local runClkStr = fmtClockLive(now)
    st._lastRunClk = runClkStr
    local runClkY = vcenter(0, 36, FH_STD)
    _P.drawMonoText(104, runClkY, runClkStr, 10, 6, C_TEXT + BOLD, false)
    st.repaintRunClock = function(newTxt)
      if newTxt == st._lastRunClk then return false end
      lcd.drawFilledRectangle(102, 5, 96, 26, C_SURF)
      _P.drawMonoText(104, runClkY, newTxt, 10, 6, C_TEXT + BOLD, false)
      st._lastRunClk = newTxt
      return true
    end
    if armedNow then drawArmLockPill(208) end
    local inRun = (listActive == "run")
    if (not inRun) and (focusIdx == 0) and (listRefocus ~= "run") then
      focusIdx = 2 -- Default focus on PAUSE / START button
    end
    addIconBtn(286, 5, 90, 26, st.running and "PAUSE" or "START", st.running and "pause" or "play", C_TEXT, C_SURF2, C_TEXT, C_BORD_HI, function()
      sendCmd(st.running and K.CMD_PRAC_PAUSE or K.CMD_PRAC_START, 0, 0, st.running and "Pause Practice" or "Start Practice", false)
    end, false, "TOGGLE_RUN", true)
    addIconBtn(382, 5, 90, 26, "CLEAR", "close", C_TEXT, C_SURF2, C_TEXT, C_BORD_HI, triggerClearLaps, false, "CLEAR", true)

    local pTot = st.pilotTotal or 0
    local vis = 6
    local pMaxSc = math.max(0, pTot - vis)
    if (st.pilotScroll or 0) > pMaxSc then st.pilotScroll = pMaxSc end
    local pSc = st.pilotScroll or 0
    local hasBar = (pTot > 8)
    local rowW = hasBar and 452 or (LCD_W - 16)
    st.ovFirstBtn = 0
    st.ovLastBtn = 0

    if pTot == 0 then
      if listActive == "run" then listActive = nil end
      if focusIdx == 0 then focusIdx = 2 end
      drawBox(8, 42, LCD_W - 16, 198, C_SURF, C_BORDER, 8)
      lcd.drawText(240, vcenter(42, 198, FH_SML), "No pilots in this practice session yet", C_MUTED + CENTER + SMLSIZE)
    elseif pTot <= 8 then
      -- Dynamic responsive tile grid (1x1, 2x1, 2x2, 3x2, 4x2) for up to 8 pilots (enterable/exitable section)
      local cols = (pTot == 1) and 1 or ((pTot <= 4) and 2 or ((pTot <= 6) and 3 or 4))
      local rows = (pTot <= 2) and 1 or 2
      local gap = 8
      local tileW = math.floor((464 - (cols - 1) * gap) / cols)
      local tileH = math.floor((198 - (rows - 1) * gap) / rows)
      local inRun = (listActive == "run")
      local runBoxIdx = 0
      if not inRun then
        runBoxIdx = #buttons + 1
        buttons[runBoxIdx] = {
          x = 8, y = 42, w = 464, h = 198,
          label = "RUN TILES", target = "RUN_LIST", bypass = true,
          wheelOnly = true,
          repaint = function(foc) lcd.drawRectangle(5, 39, 470, 204, foc and C_ACCENT or C_BG) end,
          action = function()
            listActive = "run"
            listEnterFocus = true
          end,
        }
        if listRefocus == "run" then
          listRefocus = nil
          focusIdx = runBoxIdx
        elseif focusIdx == 0 then
          focusIdx = 2 -- Default focus on PAUSE / START button
        end
      elseif listRefocus == "run" then
        listRefocus = nil
      end
      local boxFoc = (not inRun) and (runBoxIdx > 0) and (focusIdx == runBoxIdx)
      if boxFoc then
        lcd.drawRectangle(5, 39, 470, 204, C_ACCENT)
      end
      for i = 1, pTot do
        local absIdx = i - 1
        local p = (st.pilotCache and st.pilotCache[absIdx]) or (absIdx < 4 and st.pilots[absIdx + 1] and st.pilots[absIdx + 1].slot > 0 and st.pilots[absIdx + 1]) or nil
        local sp = st.lapSummaryCache and st.lapSummaryCache[absIdx]
        local c = (i - 1) % cols
        local r = math.floor((i - 1) / cols)
        local tx = 8 + c * (tileW + gap)
        local ty = 42 + r * (tileH + gap)
        local rIdx = #buttons + 1
        if st.ovFirstBtn == 0 then st.ovFirstBtn = rIdx end
        st.ovLastBtn = rIdx
        local pObj = p
        buttons[rIdx] = {
          x = tx, y = ty, w = tileW, h = tileH,
          label = (pObj and pObj.name) or (sp and sp.name) or "Loading...",
          target = "OV_PILOT_" .. tostring(i), bypass = true,
          isOvRow = true, rowPos = i,
          touchOnly = not inRun, inActiveList = inRun,
          action = function()
            local slot = (pObj and pObj.slot) or (sp and sp.slot) or 0
            if slot > 0 then
              savedChanFocus = rIdx
              st.selPilotSlot = slot
              st.selPilotName = (pObj and pObj.name) or (sp and sp.name) or "Pilot"
              st.selPilotCh = (pObj and pObj.ch) or "--"
              chanEditPilot = {
                slot = slot, name = st.selPilotName, ch = st.selPilotCh,
                laps = (sp and sp.laps) or (pObj and pObj.laps) or 0,
                lastCs = (pObj and pObj.lastCs) or 0,
                bestCs = (sp and sp.bestCs) or 0,
                best3Cs = (sp and sp.best3Cs) or 0,
                mode = "hub", returnTab = 1,
              }
              st.pilotHub = nil
              sendCmd(K.CMD_PRAC_LAP_FILTER, slot, 0, nil, true)
              listActive = nil
              tab = 2
              focusIdx = 0
              lastPollTick = 0
              uiDirty = true
            end
          end,
        }
        if inRun and listEnterFocus and i == 1 then
          listEnterFocus = false
          focusIdx = rIdx
        end
        local foc = inRun and (focusIdx == rIdx)
        buttons[rIdx].repaint = function(f)
          _P.repaintBoxBorder(tx, ty, tileW, tileH, f and C_ACCENT or C_BORDER, C_BG)
          lcd.drawRectangle(tx + 1, ty + 1, tileW - 2, tileH - 2, f and C_ACCENT or C_SURF)
        end
        drawBox(tx, ty, tileW, tileH, C_SURF, foc and C_ACCENT or C_BORDER, 8)
        if foc then lcd.drawRectangle(tx + 1, ty + 1, tileW - 2, tileH - 2, C_ACCENT) end
        local nm = (p and p.name) or (sp and sp.name)
        if not nm then
          lcd.drawText(tx + math.floor(tileW / 2), vcenter(ty, tileH, FH_SML), "...", C_MUTED + CENTER + SMLSIZE)
        else
          local ch = (p and p.ch) or "--"
          local armed = (p and p.armed) == true
          local lCnt = (sp and sp.laps) or (p and p.laps) or 0
          local lastCs = (p and p.lastCs) or 0
          local bestCs = (sp and sp.bestCs) or 0
          local best3Cs = (sp and sp.best3Cs) or 0
          local spark = (sp and sp.spark) or nil
          local lapTxt = (lastCs > 0) and string.format("%.2f", lastCs / 100.0) or "--"
          local pbTxt = (bestCs > 0) and string.format("%.2f", bestCs / 100.0) or "--"
          local b3Txt = (best3Cs > 0) and string.format("%.2f", best3Cs / 100.0) or "--"
          local tileBg = C_SURF
          -- 3px pilot color light bar on the left edge of each tile
          local pBarCol = C_ACCENT
          local c332 = (sp and sp.col332) or 0
          if c332 > 0 then
            local cr = math.min(255, bit32.rshift(bit32.band(c332, 0xE0), 5) * 36)
            local cg = math.min(255, bit32.rshift(bit32.band(c332, 0x1C), 2) * 36)
            local cb = math.min(255, bit32.band(c332, 0x03) * 85)
            pBarCol = rgb(cr, cg, cb)
          else
            local pal = {
              rgb(239, 68, 68), rgb(59, 130, 246), rgb(16, 185, 129), rgb(245, 158, 11), rgb(168, 85, 247),
              rgb(6, 182, 212), rgb(236, 72, 153), rgb(132, 204, 22), rgb(249, 115, 22), rgb(20, 184, 166),
            }
            local slIdx = ((p and p.slot) or (sp and sp.slot) or i)
            pBarCol = pal[((slIdx - 1) % #pal) + 1]
          end
          local function drawSparkline(sx, sy, sw, sh, pts, lineCol, dotCol)
            if not pts or #pts < 2 then return end
            local n = #pts
            local px, py
            for k = 1, n do
              local x = sx + math.floor((k - 1) * (sw - 4) / (n - 1)) + 2
              local y = sy + sh - 3 - math.floor(pts[k] * (sh - 6) / 254)
              if px then
                _P.drawPixelLine(px, py, x, y, lineCol)
                _P.drawPixelLine(px, py + 1, x, y + 1, lineCol)
              end
              px, py = x, y
            end
            if px and lcd.drawPoint then
              for dx = -1, 1 do
                for dy = -1, 1 do lcd.drawPoint(px + dx, py + dy, dotCol) end
              end
            end
          end
          local spkDot = (lastCs > 0 and bestCs > 0 and lastCs <= bestCs) and C_GOOD or pBarCol
          if cols == 1 then
            -- 1x1 hero tile (464x198): header-only pilot swatch bar to the left of channel
            local rx = tx + tileW - 14
            lcd.drawFilledRectangle(tx + 10, ty + 12, 3, 24, pBarCol)
            drawBox(tx + 18, ty + 12, 42, 24, C_SURF2, C_BORD_HI, 5, tileBg)
            lcd.drawText(tx + 39, vcenter(ty + 12, 24, FH_SML), ch, C_TEXT + CENTER + SMLSIZE)
            lcd.drawText(tx + 68, vcenter(ty + 12, 24, FH_STD), clipStr(nm, 16), (armed and C_GOOD or C_TEXT) + BOLD)
            lcd.drawText(rx, vcenter(ty + 12, 24, FH_SML), lCnt > 0 and (tostring(lCnt) .. " LAPS") or "--", C_MUTED + RIGHT + SMLSIZE)
            lcd.drawText(tx + 14, vcenter(ty + 36, tileH - 68, 36), lapTxt, (lastCs > 0 and C_TEXT or C_MUTED) + DBLSIZE)
            drawSparkline(tx + 174, ty + 54, tileW - 190, 92, spark, pBarCol, spkDot)
            lcd.drawText(tx + 14, ty + tileH - 26, "PB " .. pbTxt, C_TEXT2 + SMLSIZE)
            lcd.drawText(rx, ty + tileH - 26, "3C " .. b3Txt, C_TEXT2 + RIGHT + SMLSIZE)
          elseif cols == 2 and rows == 1 then
            -- 2x1 split hero tiles (228x198)
            local rx = tx + tileW - 10
            lcd.drawFilledRectangle(tx + 8, ty + 10, 3, 22, pBarCol)
            drawBox(tx + 16, ty + 10, 36, 22, C_SURF2, C_BORD_HI, 5, tileBg)
            lcd.drawText(tx + 34, vcenter(ty + 10, 22, FH_SML), ch, C_TEXT + CENTER + SMLSIZE)
            lcd.drawText(tx + 58, vcenter(ty + 10, 22, FH_STD), clipStr(nm, 10), (armed and C_GOOD or C_TEXT) + BOLD)
            lcd.drawText(rx, vcenter(ty + 10, 22, FH_SML), lCnt > 0 and (tostring(lCnt) .. "L") or "--", C_MUTED + RIGHT + SMLSIZE)
            lcd.drawText(tx + 10, ty + 52, lapTxt, (lastCs > 0 and C_TEXT or C_MUTED) + DBLSIZE)
            drawSparkline(tx + 10, ty + 104, tileW - 20, 56, spark, pBarCol, spkDot)
            lcd.drawText(tx + 10, ty + tileH - 26, "PB " .. pbTxt, C_TEXT2 + SMLSIZE)
            lcd.drawText(rx, ty + tileH - 26, "3C " .. b3Txt, C_TEXT2 + RIGHT + SMLSIZE)
          elseif cols == 2 then
            -- 2x2 tiles (228x95): header-only swatch left of channel, DBLSIZE Last Lap + pilot-colored sparkline
            local rx = tx + tileW - 10
            lcd.drawFilledRectangle(tx + 8, ty + 7, 3, 18, pBarCol)
            drawBox(tx + 15, ty + 7, 32, 18, C_SURF2, C_BORD_HI, 4, tileBg)
            lcd.drawText(tx + 31, vcenter(ty + 7, 18, FH_SML), ch, C_TEXT + CENTER + SMLSIZE)
            lcd.drawText(tx + 53, vcenter(ty + 7, 18, FH_STD), clipStr(nm, 9), (armed and C_GOOD or C_TEXT) + BOLD)
            lcd.drawText(rx, vcenter(ty + 7, 18, FH_SML), lCnt > 0 and (tostring(lCnt) .. "L") or "--", C_MUTED + RIGHT + SMLSIZE)
            lcd.drawText(tx + 10, vcenter(ty + 25, 46, 36), lapTxt, (lastCs > 0 and C_TEXT or C_MUTED) + DBLSIZE)
            drawSparkline(tx + 128, ty + 32, tileW - 138, 34, spark, pBarCol, spkDot)
            lcd.drawText(tx + 10, ty + tileH - 20, "PB " .. pbTxt, C_TEXT2 + SMLSIZE)
            lcd.drawText(rx, ty + tileH - 20, "3C " .. b3Txt, C_TEXT2 + RIGHT + SMLSIZE)
          elseif cols == 3 then
            -- 3x2 tiles (149x95)
            local rx = tx + tileW - 6
            lcd.drawFilledRectangle(tx + 6, ty + 6, 3, 17, pBarCol)
            drawBox(tx + 12, ty + 6, 28, 17, C_SURF2, C_BORD_HI, 4, tileBg)
            lcd.drawText(tx + 26, vcenter(ty + 6, 17, FH_SML), ch, C_TEXT + CENTER + SMLSIZE)
            lcd.drawText(tx + 44, vcenter(ty + 6, 17, FH_SML), clipStr(nm, 7), (armed and C_GOOD or C_TEXT) + SMLSIZE)
            lcd.drawText(rx, vcenter(ty + 6, 17, FH_SML), lCnt > 0 and (tostring(lCnt) .. "L") or "--", C_MUTED + RIGHT + SMLSIZE)
            lcd.drawText(tx + 8, vcenter(ty + 25, 46, 29), lapTxt, (lastCs > 0 and C_TEXT or C_MUTED) + MIDSIZE)
            drawSparkline(tx + 86, ty + 33, tileW - 94, 30, spark, pBarCol, spkDot)
            lcd.drawText(tx + 8, ty + tileH - 20, "PB " .. pbTxt, C_TEXT2 + SMLSIZE)
            lcd.drawText(rx, ty + tileH - 20, "3C " .. b3Txt, C_TEXT2 + RIGHT + SMLSIZE)
          else
            -- 4x2 ultra-compact tiles (110x95)
            local rx = tx + tileW - 6
            local cx = tx + math.floor(tileW / 2)
            lcd.drawFilledRectangle(tx + 5, ty + 7, 3, 14, pBarCol)
            lcd.drawText(tx + 12, ty + 6, ch, C_MUTED + SMLSIZE)
            lcd.drawText(tx + 34, ty + 6, clipStr(nm, 6), (armed and C_GOOD or C_TEXT) + SMLSIZE)
            lcd.drawText(cx, vcenter(ty + 24, 46, 29), lapTxt, (lastCs > 0 and C_TEXT or C_MUTED) + CENTER + MIDSIZE)
            lcd.drawText(tx + 6, ty + tileH - 20, "PB " .. pbTxt, C_TEXT2 + SMLSIZE)
            lcd.drawText(rx, ty + tileH - 20, lCnt > 0 and (tostring(lCnt) .. "L") or "--", C_TEXT2 + RIGHT + SMLSIZE)
          end
        end
      end
    else
      local inRun = (listActive == "run")
      local runBoxIdx = 0
      if not inRun then
        runBoxIdx = #buttons + 1
        buttons[runBoxIdx] = {
          x = 8, y = 42, w = rowW, h = 198,
          label = "RUN LIST", target = "RUN_LIST", bypass = true,
          wheelOnly = true,
          repaint = function(foc) _P.repaintBoxBorder(8, 42, rowW, 198, foc and C_ACCENT or C_BORDER, C_BG) end,
          action = function()
            listActive = "run"
            listEnterFocus = true
          end,
        }
        if listRefocus == "run" then
          listRefocus = nil
          focusIdx = runBoxIdx
        elseif focusIdx == 0 then
          focusIdx = 2
        end
      elseif listRefocus == "run" then
        listRefocus = nil
      end
      local boxFoc = (not inRun) and (runBoxIdx > 0) and (focusIdx == runBoxIdx)
      drawBox(8, 42, rowW, 198, C_SURF, boxFoc and C_ACCENT or C_BORDER, 8)

      for i = 1, math.min(vis, pTot - pSc) do
        local absIdx = pSc + i - 1
        local p = (st.pilotCache and st.pilotCache[absIdx]) or (absIdx < 4 and st.pilots[absIdx + 1] and st.pilots[absIdx + 1].slot > 0 and st.pilots[absIdx + 1]) or nil
        local ry = 45 + (i - 1) * 32
        local rIdx = #buttons + 1
        if st.ovFirstBtn == 0 then st.ovFirstBtn = rIdx end
        st.ovLastBtn = rIdx
        buttons[rIdx] = {
          x = 10, y = ry + 1, w = rowW - 4, h = 30,
          label = p and p.name or "Loading...", target = "OV_PILOT_" .. tostring(i), bypass = true,
          isOvRow = true, rowPos = i,
          touchOnly = not inRun, inActiveList = inRun,
          action = function()
            if p and p.slot and p.slot > 0 then
              savedChanFocus = rIdx
              st.selPilotSlot = p.slot
              st.selPilotName = p.name
              st.selPilotCh = p.ch
              chanEditPilot = { slot = p.slot, name = p.name, ch = p.ch, laps = p.laps or 0, lastCs = p.lastCs or 0, mode = "hub", returnTab = 1 }
              listActive = nil
              tab = 2
              focusIdx = 0
              uiDirty = true
            end
          end,
        }
        if inRun and listEnterFocus and i == 1 then
          listEnterFocus = false
          focusIdx = rIdx
        end
        local function paintOvRow(foc, clearSurf)
          local rowBg = foc and C_SURF2 or C_SURF
          if foc or clearSurf then
            lcd.drawFilledRectangle(9, ry, rowW - 2, 32, rowBg)
          end
          if foc then lcd.drawFilledRectangle(12, ry + 6, 3, 20, C_ACCENT) end
          if p then
            drawBox(30, ry + 4, 36, 24, C_SURF2, C_BORD_HI, 5, rowBg)
            lcd.drawText(48, vcenter(ry + 4, 24, FH_SML), p.ch, (p.ch ~= "--" and C_TEXT or C_MUTED) + CENTER + SMLSIZE)
            local dispName = clipStr(p.name, 14) .. ((p.armed and "  [ARM]") or "")
            lcd.drawText(74, vcenter(ry + 1, 30, FH_STD), dispName, (p.armed and C_GOOD or C_TEXT) + BOLD)
            lcd.drawText(8 + rowW - 110, vcenter(ry + 1, 30, FH_SML), p.laps > 0 and (tostring(p.laps) .. " LAPS") or "--", C_MUTED + RIGHT + SMLSIZE)
            lcd.drawText(8 + rowW - 14, vcenter(ry + 1, 30, FH_STD), fmtCs(p.lastCs), ((p.lastCs or 0) > 0 and C_GOOD or C_MUTED) + RIGHT + BOLD)
          else
            lcd.drawText(30, vcenter(ry + 1, 30, FH_SML), "Loading...", C_MUTED + SMLSIZE)
          end
        end
        buttons[rIdx].repaint = function(foc) paintOvRow(foc, true) end
        paintOvRow(inRun and (focusIdx == rIdx), false)
      end
      if hasBar then
        local bx, by, bw, bh = 467, 42, 4, 198
        lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
        local thumbH = math.max(22, math.floor((bh - 2) * vis / pTot))
        local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * pSc / math.max(1, pMaxSc))
        lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, inRun and C_BORD_HI or C_BORDER)
      end
    end

  elseif tab == 2 then
    if chanEditPilot == nil then
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Pilots", C_TEXT + BOLD)
      if armedNow then drawArmLockPill(236) end
      local actOnly = (st.rosterActiveOnly == true)
      local function setRosterScope(onlyAct)
        if (st.rosterActiveOnly == true) == onlyAct then return end
        st.rosterActiveOnly = onlyAct
        st.rosterCache = {}
        st.rosterScroll = 0
        rosterEditSlot = nil
        sendCmd(K.CMD_PRAC_ROSTER_FILTER, onlyAct and 1 or 0, 0, onlyAct and "Active Pilots" or "All Pilots", true, st.rosterFilter or "")
        lastPollTick = 0
        uiDirty = true
      end
      drawSegmentedTabs({ "Active", "All" }, actOnly and 1 or 2, function(idx)
        setRosterScope(idx == 1)
      end, 314, 158, { "ROSTER_SCOPE_ACTIVE", "ROSTER_SCOPE_ALL" })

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
          sendCmd(K.CMD_PRAC_ROSTER_FILTER, st.rosterActiveOnly and 1 or 0, 0, "Cleared Filter", true, "")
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
                cp.checkedIn = true
                sendCmd(K.CMD_PRAC_SET_CHECKIN, cp.slot, 1, "Checked In " .. cp.name, false)
                st.rosterCache = {}
                st.pilotCache = {}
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
      st.pRowFirstBtn = 0
      st.pRowLastBtn = 0

      if total == 0 then
        if listActive == "roster" then listActive = nil end
        rosterEditSlot = nil
        if focusIdx == 0 then focusIdx = fltIdx end
        drawBox(8, 75, LCD_W - 16, 165, C_SURF, C_BORDER, 8)
        lcd.drawText(24, 150, flt ~= "" and ("No pilots match '" .. clipStr(flt, 14) .. "'  — tap + ADD PILOT") or "Loading pilot roster...", C_MUTED + SMLSIZE)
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
              listActive = "roster"
              listEnterFocus = true
            end,
          }
          if listRefocus == "roster" then
            listRefocus = nil
            focusIdx = rosBoxIdx
          elseif focusIdx == 0 then
            focusIdx = rosBoxIdx
          end
        elseif listRefocus == "roster" then
          listRefocus = nil
        end
        local boxFoc = (not inRos) and (rosBoxIdx > 0) and (focusIdx == rosBoxIdx)
        drawBox(8, 75, rowW, 165, C_SURF, boxFoc and C_ACCENT or C_BORDER, 8)
        local function togglePilotCheckIn(pObj)
          if not pObj or not pObj.slot or pObj.slot <= 0 then return end
          local nextIn = not (pObj.checkedIn == true)
          pObj.checkedIn = nextIn
          if not nextIn then
            pObj.ch = "--"
            if rosterEditSlot == pObj.slot then rosterEditSub = 1 end
          end
          sendCmd(K.CMD_PRAC_SET_CHECKIN, pObj.slot, nextIn and 1 or 0, (nextIn and "Checked In " or "Checked Out ") .. (pObj.name or "Pilot"), false)
          if st.rosterActiveOnly then st.rosterCache = {} end
          st.pilotCache = {}
          lastPollTick = 0
          uiDirty = true
        end
        local function openPilotChannelPicker(pObj, rIdx)
          if not pObj or not pObj.slot or pObj.slot <= 0 then return end
          savedChanFocus = rIdx
          st.selPilotSlot = pObj.slot
          st.selPilotName = pObj.name
          st.selPilotCh = pObj.ch
          chanEditPilot = {
            slot = pObj.slot, name = pObj.name, ch = pObj.ch,
            checkedIn = true,
            laps = pObj.laps or 0, lastCs = pObj.lastCs or 0,
            mode = "channel", prevMode = "roster", returnTab = 2,
          }
          rosterEditSlot = nil
          listActive = nil
          focusIdx = 0
          uiDirty = true
        end

        local rowChildBtns = {}
        for i = 1, math.min(vis, total - sc) do
          local absIdx = sc + i - 1
          local p = st.rosterCache and st.rosterCache[absIdx] or nil
          local hasPilot = p and p.slot and p.slot > 0 and p.name ~= "---"
          local ry = 77 + (i - 1) * 32
          local pObj = p
          local rIdx = #buttons + 1
          if st.pRowFirstBtn == 0 then st.pRowFirstBtn = rIdx end
          st.pRowLastBtn = rIdx
          local rowEditing = hasPilot and (rosterEditSlot == pObj.slot)
          buttons[rIdx] = {
            x = 64, y = ry, w = math.max(80, rowW - 130), h = 32,
            label = hasPilot and pObj.name or "...", target = "PILOT_" .. tostring(i), bypass = true,
            isPilotChRow = true, rowPos = i,
            touchOnly = not inRos, inActiveList = inRos,
            action = function()
              if hasPilot then
                rosterEditSlot = pObj.slot
                rosterEditSub = 1
                focusIdx = rIdx
                uiDirty = true
              end
            end,
          }
          if inRos and listEnterFocus and i == 1 then
            listEnterFocus = false
            focusIdx = rIdx
          end
          local togX, togY, togW, togH = 28, ry + 8, 28, 16
          if hasPilot then
            rowChildBtns[#rowChildBtns + 1] = {
              x = togX - 4, y = ry, w = togW + 8, h = 32,
              label = "TOGGLE_" .. tostring(i), target = "PILOT_TOG_" .. tostring(i), bypass = true,
              touchOnly = true, keepFocus = true,
              action = function() togglePilotCheckIn(pObj) end,
            }
            if pObj.checkedIn then
              rowChildBtns[#rowChildBtns + 1] = {
                x = 8 + rowW - 66, y = ry, w = 58, h = 32,
                label = pObj.ch or "--", target = "PILOT_CH_" .. tostring(i), bypass = true,
                touchOnly = true,
                action = function() openPilotChannelPicker(pObj, rIdx) end,
              }
            end
          end
          local function paintPracRosterFocus(foc, skipClear)
            if not skipClear or foc then
              lcd.drawFilledRectangle(11, ry + 6, 3, 20, foc and C_ACCENT or C_SURF)
            end
          end
          local function paintPracRosterRow(foc, clearSurf)
            local rowBg = C_SURF
            if clearSurf then
              lcd.drawFilledRectangle(9, ry, rowW - 2, 32, rowBg)
            end
            paintPracRosterFocus(foc, true)
            if hasPilot then
              local isEd = (rosterEditSlot == pObj.slot)
              local togFoc = isEd and (rosterEditSub == 1)
              _P.drawSwitch(togX, togY, pObj.checkedIn == true, false, togFoc, rowBg)
              _P.drawPilotDot(72, ry + 16, _P.pilotColor(pObj.slot))
              lcd.drawText(82, vcenter(ry, 32, FH_STD), clipStr(pObj.name, 15), (pObj.checkedIn and C_TEXT or C_TEXT2) + BOLD)
              if pObj.checkedIn then
                local chStr = pObj.ch or "--"
                local isAssigned = (chStr ~= "--")
                local chX, chY, chW, chH = 8 + rowW - 62, ry + 5, 50, 22
                local chFoc = isEd and (rosterEditSub == 2)
                _P.drawStadiumPill(chX, chY, chW, chH, chStr, isAssigned and C_TEXT or C_MUTED, isAssigned and C_SURF3 or C_SURF2, chFoc and C_ACCENT or (isAssigned and C_BORD_HI or C_BORDER), rowBg, chFoc, nil, nil)
              end
            else
              lcd.drawText(34, vcenter(ry, 32, FH_STD), "...", C_MUTED)
            end
          end
          buttons[rIdx].repaint = paintPracRosterFocus
          if rowEditing then
            st.rosterEditRepaint = function() paintPracRosterRow(true, true) end
          end
          paintPracRosterRow(inRos and (focusIdx == rIdx), false)
        end
        for ci = 1, #rowChildBtns do buttons[#buttons + 1] = rowChildBtns[ci] end
        if hasBar then
          local bx, by, bw, bh = 467, 75, 4, 165
          lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
          local thumbH = math.max(24, math.floor((bh - 2) * vis / total))
          local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * sc / math.max(1, maxSc))
          lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, inRos and C_BORD_HI or C_BORDER)
        end
      end
    else
      -- Sync live pilot stats/channel/check-in from cache
      local liveCh = chanEditPilot.ch or "--"
      local liveLaps = chanEditPilot.laps or 0
      local liveLastCs = chanEditPilot.lastCs or 0
      local liveIn = (chanEditPilot.checkedIn ~= false)
      local srcCache = (chanEditPilot.mode == "roster" or chanEditPilot.prevMode == "roster") and st.rosterCache or st.pilotCache
      local srcTot = (chanEditPilot.mode == "roster" or chanEditPilot.prevMode == "roster") and (st.rosterTotal or 0) or (st.pilotTotal or 0)
      for k = 0, math.max(0, srcTot - 1) do
        local cp = srcCache and srcCache[k]
        if cp and cp.slot == chanEditPilot.slot then
          liveCh = cp.ch; chanEditPilot.ch = cp.ch
          liveLaps = cp.laps or liveLaps; chanEditPilot.laps = liveLaps
          liveLastCs = cp.lastCs or liveLastCs; chanEditPilot.lastCs = liveLastCs
          if cp.checkedIn ~= nil then liveIn = cp.checkedIn; chanEditPilot.checkedIn = liveIn end
          break
        end
      end
      local hasLive = (liveCh ~= "--")

      if chanEditPilot.mode == "roster" then
        addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
          chanEditPilot = nil
          listActive = "roster"
          focusIdx = (savedChanFocus and savedChanFocus > 0) and savedChanFocus or 0
          uiDirty = true
        end, true, "BACK", true, 6, C_SURF)
        buttons[#buttons].isBack = true
        lcd.drawText(50, vcenter(0, 36, FH_STD), "Pilots  |  " .. clipStr(chanEditPilot.name or "Pilot", 14), C_TEXT + BOLD)
        drawPill(374, 6, 98, 24, liveIn and (hasLive and liveCh or "CHECKED IN") or "NOT IN", liveIn and (hasLive and C_ACCENT or C_GOOD) or C_MUTED, liveIn and (hasLive and C_ACC_BG or C_GOOD_BG) or C_SURF2, liveIn and (hasLive and C_ACC_BORD or C_GOOD_BORD) or C_BORDER, C_SURF)

        drawBox(8, 44, LCD_W - 16, 64, C_SURF, C_BORDER, 8)
        lcd.drawText(20, 52, clipStr(chanEditPilot.name or "Pilot", 18), C_TEXT + MIDSIZE)
        lcd.drawText(20, 82, liveIn and (hasLive and ("Checked in  |  Channel " .. liveCh) or "Checked in  |  No channel assigned") or "Not checked into this practice session", C_MUTED + SMLSIZE)

        local rosRows
        if liveIn then
          rosRows = {
            {
              hasLive and "Change Channel" or "Set Channel",
              liveCh,
              function()
                chanEditPilot.prevMode = "roster"
                chanEditPilot.mode = "channel"
                focusIdx = 0
                uiDirty = true
              end,
              "PILOT_EDIT_CH",
            },
            {
              "Check Out",
              "REMOVE",
              function()
                local sl = chanEditPilot.slot
                local nm = chanEditPilot.name or "Pilot"
                sendCmd(K.CMD_PRAC_SET_CHECKIN, sl, 0, "Checked Out " .. nm, false)
                st.rosterCache = {}
                st.pilotCache = {}
                chanEditPilot = nil
                listActive = "roster"
                listEnterFocus = true
                focusIdx = 0
                lastPollTick = 0
                uiDirty = true
              end,
              "ROSTER_CHECKOUT",
            },
          }
        else
          rosRows = {
            {
              "Check In",
              "JOIN SESSION",
              function()
                local sl = chanEditPilot.slot
                local nm = chanEditPilot.name or "Pilot"
                sendCmd(K.CMD_PRAC_SET_CHECKIN, sl, 1, "Checked In " .. nm, false)
                chanEditPilot.checkedIn = true
                chanEditPilot.ch = "--"
                st.rosterCache = {}
                st.pilotCache = {}
                focusIdx = 0
                lastPollTick = 0
                uiDirty = true
              end,
              "ROSTER_CHECKIN",
            },
          }
        end
        if focusIdx == 0 then focusIdx = #buttons + 1 end
        local boxH = (#rosRows == 2) and 92 or 50
        drawBox(8, 120, LCD_W - 16, boxH, C_SURF, C_BORDER, 8)
        for i = 1, #rosRows do
          local hr = rosRows[i]
          local ry = 123 + (i - 1) * 44
          local rIdx = #buttons + 1
          local function paintRosAct(foc, clearSurf)
            if foc or clearSurf then
              lcd.drawFilledRectangle(9, ry, LCD_W - 18, 44, foc and C_SURF2 or C_SURF)
            end
            if foc then lcd.drawFilledRectangle(12, ry + 9, 3, 26, C_ACCENT) end
            lcd.drawText(34, vcenter(ry + 1, 42, FH_STD), hr[1], C_TEXT + BOLD)
            lcd.drawText(LCD_W - 22, vcenter(ry + 1, 42, FH_SML), hr[2], C_TEXT2 + RIGHT + SMLSIZE)
          end
          buttons[rIdx] = {
            x = 10, y = ry + 1, w = LCD_W - 20, h = 42,
            label = hr[1], target = hr[4], bypass = true,
            repaint = function(foc) paintRosAct(foc, true) end,
            action = hr[3],
          }
          paintRosAct(focusIdx == rIdx, false)
        end
      elseif (chanEditPilot.mode or "hub") == "hub" then
        local hub = (st.pilotHub and st.pilotHub.slot == chanEditPilot.slot) and st.pilotHub or nil
        local hCh = (hub and hub.ch) or liveCh
        local hOnTrack = (hub and hub.onTrack) or hasLive
        local hFreq = (hub and hub.freq) or 0
        if hFreq == 0 and hCh and hCh ~= "--" and #hCh >= 2 then
          local pfx = string.sub(hCh, 1, 1)
          local cNum = tonumber(string.sub(hCh, 2)) or 0
          for _, b in ipairs(_P.VTX_BANDS) do
            if b.prefix == pfx and cNum >= 1 and cNum <= 8 then hFreq = _P.vtxFreq(b.id, cNum); break end
          end
        end
        local hLaps = (hub and hub.laps) or liveLaps
        local hLastCs = (hub and hub.lastCs) or liveLastCs
        local hPbCs = (hub and hub.pbCs) or (chanEditPilot.bestCs or 0)
        local hBest3Cs = (hub and hub.best3Cs) or (chanEditPilot.best3Cs or 0)
        local hAvgCs = (hub and hub.avgCs) or 0
        local hRec3 = (hub and hub.recent3) or nil
        local statusTxt = (hOnTrack and hCh ~= "--") and ("USING " .. hCh) or "IN PITS"
        local statusCol = (hOnTrack and hCh ~= "--") and C_GOOD or C_MUTED
        local statusBg = (hOnTrack and hCh ~= "--") and C_GOOD_BG or C_SURF2
        local statusBrd = (hOnTrack and hCh ~= "--") and C_GOOD_BORD or C_BORDER

        addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
          local retTab = chanEditPilot and chanEditPilot.returnTab
          chanEditPilot = nil
          st.pilotHub = nil
          if retTab then tab = retTab; if retTab == 1 then listActive = "run" end end
          focusIdx = (savedChanFocus and savedChanFocus > 0) and savedChanFocus or 0
          uiDirty = true
        end, true, "BACK", true, 6, C_SURF)
        buttons[#buttons].isBack = true
        local hName = (hub and hub.name and hub.name ~= "") and hub.name or (chanEditPilot.name or "Pilot")
        lcd.drawText(50, vcenter(0, 36, FH_STD), clipStr(hName, 20), C_TEXT + BOLD)
        drawPill(358, 6, 114, 24, statusTxt, statusCol, statusBg, statusBrd, C_SURF)

        -- Exact My Practice hero card
        drawBox(8, 42, LCD_W - 16, 66, C_SURF, C_BORDER, 8)
        lcd.drawFilledRectangle(14, 50, 3, 50, statusCol)
        lcd.drawText(24, 48, hLaps > 0 and string.format("LAST LAP  |  %d LAPS", hLaps) or "LAST LAP  |  --", C_MUTED + SMLSIZE)
        local lastTxt = fmtCs(hLastCs)
        lcd.drawText(24, 67, lastTxt, C_TEXT + DBLSIZE)

        lcd.drawText(LCD_W - 18, 50, (hCh ~= "--" and hCh or "--") .. (hFreq > 0 and ("  " .. tostring(hFreq)) or ""), C_TEXT + RIGHT + MIDSIZE)
        local trackLine = (hOnTrack and hCh ~= "--") and "ON TRACK" or "IN PITS"
        lcd.drawText(LCD_W - 18, 82, trackLine, statusCol + RIGHT + SMLSIZE)

        if hRec3 and #hRec3 > 0 then
          local rx = 24 + #lastTxt * 17 + 12
          local maxX = (LCD_W - 18) - _P.measureTextW(trackLine, SMLSIZE, false) - 12
          for ri = 1, math.min(3, #hRec3) do
            local lp = hRec3[ri]
            local lbl = "L" .. tostring(lp.num)
            local tStr = fmtCs(lp.cs)
            local lw = _P.measureTextW(lbl, SMLSIZE, false)
            local tw = _P.measureTextW(tStr, SMLSIZE, false)
            if rx + lw + 3 + tw > maxX then break end
            local isPb = (hPbCs > 0 and lp.cs == hPbCs)
            lcd.drawText(rx, 82, lbl, (isPb and C_WARN or C_MUTED) + SMLSIZE)
            lcd.drawText(rx + lw + 3, 82, tStr, C_TEXT2 + SMLSIZE)
            rx = rx + lw + 3 + tw + 10
          end
        end

        local boxes = {
          { t = "PERSONAL BEST", v = fmtCs(hPbCs),    c = C_TEXT },
          { t = "BEST 3-CONSEC", v = fmtCs(hBest3Cs), c = C_TEXT },
          { t = "AVG LAP",       v = fmtCs(hAvgCs),   c = C_TEXT },
        }
        for i = 1, 3 do
          local bx = 8 + (i - 1) * 157
          drawBox(bx, 114, 150, 60, C_SURF, C_BORDER, 8)
          lcd.drawText(bx + 12, 121, boxes[i].t, C_MUTED + SMLSIZE)
          lcd.drawText(bx + 12, 140, boxes[i].v, boxes[i].c + MIDSIZE)
        end

        if focusIdx == 0 then focusIdx = #buttons + 1 end
        addIconBtn(8, 183, 228, 56, "VIEW LAPS", "steps", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
          lapReturnPilot = chanEditPilot
          tab = 3
          openPilotLaps(chanEditPilot.slot, hName)
        end, true, "PILOT_VIEW_LAPS", false, 8)
        addIconBtn(244, 183, 228, 56, hOnTrack and "CHANGE CHANNEL" or "SET CHANNEL", "swap", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
          chanEditPilot.mode = "channel"
          focusIdx = 0
          uiDirty = true
        end, true, "PILOT_EDIT_CH", false, 8)
      else
      -- Level 2: Pick or toggle-release channel for selected pilot (mirrors Monochrome)
      if not chanEditPilot.viewBand then
        chanEditPilot.viewBand = _P.vtxBandFromCh(liveCh)
      end
      local vb = _P.vtxBandInfo(chanEditPilot.viewBand)
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        if chanEditPilot and chanEditPilot.prevMode == "roster" then
          chanEditPilot = nil
          listActive = "roster"
          focusIdx = (savedChanFocus and savedChanFocus > 0) and savedChanFocus or 0
          uiDirty = true
          return
        end
        chanEditPilot.mode = chanEditPilot.prevMode or "hub"
        focusIdx = 0
        uiDirty = true
      end, true, "BACK", true, 6, C_SURF)
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Pilots  |  " .. clipStr(chanEditPilot.name or "Pilot", 12), C_TEXT + BOLD)
      _P.drawBandPill(buttons, focusIdx, 294, 6, 96, 24, vb.id, getNetCtx().C, function()
        st.bandModal = true
        focusIdx = 0
        uiDirty = true
      end)
      drawPill(396, 6, 76, 24, liveCh, hasLive and C_ACCENT or C_MUTED, hasLive and C_ACC_BG or C_SURF2, hasLive and C_ACC_BORD or C_BORDER, C_SURF)

      lcd.drawText(12, 42, "SELECT A CHANNEL  |  TAP CURRENT CHANNEL TO RELEASE", C_MUTED + SMLSIZE)
      local activeList, seenKey = {}, {}
      local function addActiveCell(bId, ch, isCurCell, isBusyCell)
        local k = bId * 16 + ch
        if seenKey[k] then
          if isCurCell then seenKey[k].isCur = true end
          if isBusyCell then seenKey[k].busy = true end
          return
        end
        local entry = { band = bId, ch = ch, isCur = isCurCell, busy = isBusyCell }
        seenKey[k] = entry
        activeList[#activeList + 1] = entry
      end
      local curB, curC = _P.vtxParseCh(liveCh)
      if curB and curC then addActiveCell(curB, curC, true, false) end
      if st.rosterCache then
        for _, cp in pairs(st.rosterCache) do
          if cp and cp.ch and cp.ch ~= "--" then
            local cb, cc = _P.vtxParseCh(cp.ch)
            if cb and cc then
              local isMine = (chanEditPilot and cp.slot == chanEditPilot.slot)
              addActiveCell(cb, cc, isMine, not isMine)
            end
          end
        end
      end
      for rch = 1, 8 do
        if bit32.btest(st.rbMask, bit32.lshift(1, rch - 1)) then
          local isMine = (curB == 1 and curC == rch)
          addActiveCell(1, rch, isMine, not isMine)
        end
      end
      local cells = _P.buildMergedBandCells(activeList, vb.id)
      local defChBtn = 0
      for i = 1, 8 do
        local cell = cells[i]
        if cell then
        local ch = cell.ch
        local cBand = cell.band
        local chName = _P.vtxBandInfo(cBand).prefix .. tostring(ch)
        local isCur = cell.isCur or (liveCh == chName)
        local busy = cell.busy and not isCur
        local cx = 8 + ((i - 1) % 4) * 118
        local cy = 62 + math.floor((i - 1) / 4) * 90
        local cw, chH = 110, 82
        local chIdx = #buttons + 1
        if defChBtn == 0 then defChBtn = chIdx end
        if isCur then defChBtn = chIdx end
        if focusIdx == 0 and (isCur or (not hasLive and defChBtn == chIdx)) then focusIdx = chIdx end
        local pickBand = cBand
        local pickCh = ch
        local bg = isCur and C_ACC_BG or (busy and C_SURF2 or C_SURF)
        local defBord = isCur and C_ACC_BORD or (busy and C_BORDER or C_BORD_HI)
        buttons[chIdx] = {
          x = cx, y = cy, w = cw, h = chH,
          label = chName, target = "ASSIGN_" .. chName, bypass = false,
          repaint = function(f)
            _P.repaintBoxBorder(cx, cy, cw, chH, f and C_ACCENT or defBord, C_BG)
            lcd.drawRectangle(cx + 1, cy + 1, cw - 2, chH - 2, f and C_ACCENT or bg)
          end,
          action = function()
            local slot = chanEditPilot and chanEditPilot.slot or 0
            local nm = (chanEditPilot and chanEditPilot.name) or "Pilot"
            if slot > 0 then
              if isCur then
                st.selPilotCh = "--"
                if chanEditPilot then chanEditPilot.ch = "--" end
                sendCmd(K.CMD_PRAC_ASSIGN_CH, slot, 0x10, "Released " .. nm .. " Ch", false)
              else
                st.selPilotCh = chName
                if chanEditPilot then chanEditPilot.ch = chName end
                sendCmd(K.CMD_PRAC_ASSIGN_CH, slot, bit32.bor(bit32.lshift(pickBand, 4), pickCh), nm .. " -> " .. chName, false)
              end
            end
            local newCh = isCur and "--" or chName
            if st.rosterCache then
              for _, rp in pairs(st.rosterCache) do
                if rp and rp.slot == slot then rp.ch = newCh end
              end
            end
            if st.pilots then
              for _, sp in ipairs(st.pilots) do
                if sp and sp.slot == slot then sp.ch = newCh end
              end
            end
            lastPollTick = 0
            if chanEditPilot and chanEditPilot.prevMode == "roster" then
              chanEditPilot = nil
              listActive = "roster"
              focusIdx = (savedChanFocus and savedChanFocus > 0) and savedChanFocus or 0
              uiDirty = true
            else
              if chanEditPilot then chanEditPilot.mode = chanEditPilot.prevMode or "hub" end
              focusIdx = 0
              uiDirty = true
            end
          end,
        }
        local foc = (focusIdx == chIdx)
        local bord = foc and C_ACCENT or defBord
        drawBox(cx, cy, cw, chH, bg, bord, 8)
        if foc then lcd.drawRectangle(cx + 1, cy + 1, cw - 2, chH - 2, C_ACCENT) end
        lcd.drawText(cx + math.floor(cw / 2), vcenter(cy + 12, 32, FH_MID), chName, (isCur and C_ACCENT or (busy and C_MUTED or C_TEXT)) + MIDSIZE + CENTER)
        local sub = isCur and "RELEASE" or (busy and "IN USE" or "--")
        lcd.drawText(cx + math.floor(cw / 2), vcenter(cy + 50, 20, FH_SML), sub, (isCur and C_ACCENT or C_MUTED) + SMLSIZE + CENTER)
        end
      end
      end
    end

  elseif tab == 3 then
    if lapFilterSlot == nil then
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Laps", C_TEXT + BOLD)
      if armedNow then drawArmLockPill(286) end
      drawPill(364, 6, 108, 24, st.totalLaps > 0 and (tostring(st.totalLaps) .. " LAPS") or "--", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)

      local total = st.lapSummaryTotal or st.pilotTotal or 0
      local vis = 5
      local maxSc = math.max(0, total - vis)
      if lapMenuScroll > maxSc then lapMenuScroll = maxSc end
      local sc = lapMenuScroll
      local hasBar = (total > vis)
      local rowW = hasBar and 452 or (LCD_W - 16)
      st.lapMenuFirstBtn = 0
      st.lapMenuLastBtn = 0

      if total == 0 then
        drawBox(8, 42, LCD_W - 16, 198, C_SURF, C_BORDER, 8)
        lcd.drawText(240, vcenter(42, 198, FH_STD), "No pilots in practice session", C_MUTED + CENTER)
      else
        if focusIdx == 0 then focusIdx = #buttons + 1 end
        drawBox(8, 42, rowW, 198, C_SURF, C_BORDER, 8)
        -- 26px tabular header bar matching ui_laps.lua
        lcd.drawFilledRectangle(9, 43, rowW - 2, 26, C_BG)
        lcd.drawLine(9, 69, 8 + rowW - 1, 69, SOLID, C_BORDER)
        local hy = vcenter(43, 26, FH_SML)
        local bestColX = 278
        local b3ColX = 374
        local lapsColX = 8 + rowW - 12
        lcd.drawText(30, hy, "PILOT", C_MUTED + SMLSIZE)
        lcd.drawText(bestColX, hy, "BEST", C_MUTED + RIGHT + SMLSIZE)
        lcd.drawText(b3ColX, hy, "3-CON", C_MUTED + RIGHT + SMLSIZE)
        lcd.drawText(lapsColX, hy, "LAPS", C_MUTED + RIGHT + SMLSIZE)

        for i = 1, math.min(vis, total - sc) do
          local pIdx = sc + i - 1
          local ry = 70 + (i - 1) * 34
          local rIdx = #buttons + 1
          if st.lapMenuFirstBtn == 0 then st.lapMenuFirstBtn = rIdx end
          st.lapMenuLastBtn = rIdx
          local sp = st.lapSummaryCache and st.lapSummaryCache[pIdx]
          local p = sp or (st.pilotCache and st.pilotCache[pIdx]) or (pIdx < 4 and st.pilots[pIdx + 1] and st.pilots[pIdx + 1].slot > 0 and st.pilots[pIdx + 1]) or nil
          local pObj = p
          buttons[rIdx] = {
            x = 10, y = ry + 1, w = rowW - 4, h = 32,
            label = p and p.name or "Loading...", target = p and ("LAP_FILTER_" .. tostring(p.slot)) or ("LAP_FILTER_LOAD_" .. tostring(i)), bypass = true,
            isLapMenuRow = true, rowPos = i,
            action = function()
              if pObj and pObj.slot and pObj.slot > 0 then
                savedLapMenuFocus = rIdx
                openPilotLaps(pObj.slot, pObj.name)
              end
            end,
          }
          local function paintLapMenuRow(foc, clearSurf)
            if foc or clearSurf then
              lcd.drawFilledRectangle(9, ry, rowW - 2, 34, foc and C_SURF2 or C_SURF)
            end
            if foc then
              lcd.drawFilledRectangle(11, ry + 6, 3, 22, C_ACCENT)
            elseif i > 1 then
              lcd.drawLine(9, ry, 8 + rowW - 1, ry, SOLID, C_BORDER)
            end
            if p then
              lcd.drawText(30, vcenter(ry, 34, FH_STD), clipStr(p.name, 14), C_TEXT)
              local sy = vcenter(ry, 34, FH_SML)
              local bCs = sp and sp.bestCs or 0
              if bCs > 0 then
                local dotX = bestColX - 18
                lcd.drawText(dotX, sy, tostring(math.floor(bCs / 100)), C_GOOD + RIGHT + SMLSIZE)
                lcd.drawText(dotX, sy, string.format(".%02d", bCs % 100), C_GOOD + SMLSIZE)
              else
                lcd.drawText(bestColX, sy, "--", C_MUTED + RIGHT + SMLSIZE)
              end
              local b3Cs = sp and sp.best3Cs or 0
              if b3Cs > 0 then
                local dotX = b3ColX - 18
                lcd.drawText(dotX, sy, tostring(math.floor(b3Cs / 100)), C_TEXT2 + RIGHT + SMLSIZE)
                lcd.drawText(dotX, sy, string.format(".%02d", b3Cs % 100), C_TEXT2 + SMLSIZE)
              else
                lcd.drawText(b3ColX, sy, "--", C_MUTED + RIGHT + SMLSIZE)
              end
              local lCnt = sp and sp.laps or (p.laps or 0)
              lcd.drawText(lapsColX, sy, lCnt > 0 and tostring(lCnt) or "--", C_TEXT + RIGHT + SMLSIZE)
            else
              lcd.drawText(30, vcenter(ry, 34, FH_SML), "...", C_MUTED + SMLSIZE)
            end
          end
          buttons[rIdx].repaint = function(foc) paintLapMenuRow(foc, true) end
          paintLapMenuRow(focusIdx == rIdx, false)
        end
        if hasBar then
          local bx, by, bw, bh = 467, 42, 4, 198
          lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
          local thumbH = math.max(22, math.floor((bh - 2) * vis / total))
          local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * sc / math.max(1, maxSc))
          lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, C_BORD_HI)
        end
      end
    else
      local lm, ls = ensureLapsMod()
      if lm and ls then
        lm.drawColor(ls, makeLapsCtx())
      end
    end

  elseif tab == 4 then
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
      -- Visual Track Strip (y=42..88)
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
                  sendCmd(K.CMD_TRACK_GATE_ACT, tid, 0x80 + 6, tLbl .. " set as Start/Finish", false)
                end
              end,
            }
            paintSf(inGates and focusIdx == sfIdx)
          else
            paintSf(false)
          end

          _P.drawSmallPilotDot(51, ry + 15, tm.online and _P.pilotColor(tid) or C_MUTED)
          lcd.drawText(60, vcenter(ry, 31, FH_STD), clipStr(tLbl, 4), (tm.online and C_TEXT or C_MUTED) + BOLD)
          drawPill(96, ry + 6, 36, 18, tm.online and "ON" or "OFF",
            tm.online and C_GOOD or C_MUTED,
            tm.online and C_GOOD_BG or C_SURF2,
            tm.online and C_GOOD_BORD or C_BORDER, rowBg, true)
          if tm.online and tm.batt <= 100 then
            lcd.drawText(140, vcenter(ry, 31, FH_SML), tostring(tm.batt) .. "%", C_MUTED + SMLSIZE)
          end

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
                st.trackEdgeFlash = {
                  tid = tid, swapAt = nowT + 10, untilTick = nowT + 26,
                  swapFn = function() swapLocalTrackOrder(listPos, listPos - 1) end,
                }
                sendCmd(K.CMD_TRACK_GATE_ACT, tid, 0x80 + 3, "Moved " .. tLbl .. " up", false)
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
                st.trackEdgeFlash = {
                  tid = tid, swapAt = nowT + 10, untilTick = nowT + 26,
                  swapFn = function() swapLocalTrackOrder(listPos, listPos + 1) end,
                }
                sendCmd(K.CMD_TRACK_GATE_ACT, tid, 0x80 + 4, "Moved " .. tLbl .. " down", false)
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
              sendCmd(K.CMD_TRACK_GATE_ACT, tid, 0x80 + 2, "Removed " .. tLbl, false)
            end)
          else
            addTinyIconBtn(432, ry + 3, 30, 24, "plus", "TRK_ADD_" .. tostring(tid), function()
              st.trackFollowFocus = { tid = tid, kind = "toggle", untilTick = getTime() + 150 }
              tm.onTrack = true
              reindexLocalTrack()
              sendCmd(K.CMD_TRACK_GATE_ACT, tid, 0x80 + 1, "Added " .. tLbl .. " to track", false)
            end)
          end
        end
      end
    else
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
              _P.drawTinyBtnGlyph(cX + 11 + txtW + 6, 60, "pencil", C_SEM.revFg)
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
          _P.drawTinyBtnGlyph(rx + 11, ry + 11, "reset", rFoc and C_ACCENT or C_SEM.revFg)
        end
        buttons[rstIdx] = {
          x = rx, y = ry, w = 22, h = 22, label = hitKey, target = hitKey,
          inActiveList = inRules, touchOnly = not inRules,
          repaint = (inRules and ruleEdit == nil) and paintRst or nil,
          action = function()
            listActive = "track_rules"
            ruleEdit = nil
            sendCmd(K.CMD_PRAC_TRACK_RULE, 0xFF, scopeShift + fieldNum, "Reset override", false)
            lastPollTick = 0
          end,
        }
        local rFoc = (inRules and focusIdx == rstIdx)
        if rFoc then drawBox(rx, ry, 22, 22, outerBg, C_ACCENT, 4, outerBg) end
        _P.drawTinyBtnGlyph(rx + 11, ry + 11, "reset", rFoc and C_ACCENT or C_SEM.revFg)
      end

      local numRows = {
        {
          key = "minLap", lbl = "Min Lap Time", target = "RULE_MINLAP", ovBit = 0x01, fieldNum = 1,
          val = (ruleEdit and ruleEdit.key == "minLap") and ruleEdit.val or st.minLapSec,
          fmt = function(v) return tostring(v) .. "s" end,
          step = 1, min = 2, max = 120,
          commit = function(v) st.minLapSec = v; sendCmd(K.CMD_PRAC_TRACK_RULE, v, scopeShift + 1, "Min-Lap " .. v .. "s", false) end,
        },
        {
          key = "maxLap", lbl = "Max Lap Time", target = "RULE_MAXLAP", ovBit = 0x02, fieldNum = 3,
          val = (ruleEdit and ruleEdit.key == "maxLap") and ruleEdit.val or (st.maxLapSec or 0),
          fmt = function(v) return (v <= 0) and "OFF" or (tostring(v) .. "s") end,
          step = 5, min = 0, max = 300,
          commit = function(v)
            st.maxLapSec = v
            sendCmd(K.CMD_PRAC_TRACK_RULE, math.floor(v / 5), scopeShift + 3, v <= 0 and "Max-Lap OFF" or ("Max-Lap " .. v .. "s"), false)
          end,
        },
        {
          key = "minCross", lbl = "Min Crossing", target = "RULE_MINCROSS", ovBit = 0x04, fieldNum = 4,
          val = (ruleEdit and ruleEdit.key == "minCross") and ruleEdit.val or (st.minCrossCs or 10),
          fmt = function(v) return string.format("%.2fs", v / 100.0) end,
          step = 5, min = 0, max = 200,
          commit = function(v)
            st.minCrossCs = v
            sendCmd(K.CMD_PRAC_TRACK_RULE, v, scopeShift + 4, string.format("Min-Cross %.2fs", v / 100.0), false)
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
          drawBox(372, ry + 2, 86, 23, isEd and C_ACC_BG or C_SURF2, isEd and C_ACCENT or (isCust and C_SEM.revBd or C_BORD_HI), 5, outer)
          lcd.drawText(415, vcenter(ry + 2, 23, FH_SML), r.fmt(v), (isEd and C_ACCENT or (isCust and C_SEM.revFg or C_TEXT)) + CENTER + SMLSIZE)
        end
        local function paintNumRow(foc)
          local rBg = foc and C_SURF2 or C_SURF
          lcd.drawFilledRectangle(9, ry, LCD_W - 18, 28, rBg)
          if foc then lcd.drawFilledRectangle(14, ry + 5, 3, 18, C_ACCENT) end
          lcd.drawText(34, vcenter(ry, 28, FH_STD), r.lbl, C_TEXT + BOLD)
          if isCust then _P.drawTinyBtnGlyph(rstX + 11, ry + 14, "reset", C_SEM.revFg) end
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
        if isBeepCust then _P.drawTinyBtnGlyph(beepRstX + 11, beepY + 14, "reset", C_SEM.revFg) end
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
            sendCmd(K.CMD_PRAC_TRACK_RULE, v, scopeShift + 5, (v == 0) and "Beep OFF" or (isSimpleBeep and "Beep ON" or ("Beep " .. (({[1]="ENTER",[2]="PEAK",[3]="EXIT"})[v] or "ON"))), false)
          elseif isSimpleBeep then
            local nxt = (beepVal == 0) and 2 or 0
            st.beepMode = nxt
            sendCmd(K.CMD_PRAC_TRACK_RULE, nxt, scopeShift + 5, nxt == 0 and "Beep OFF" or "Beep ON", false)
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
            sendCmd(K.CMD_PRAC_TRACK_RULE, cCode, scopeShift + 5, cToast, false)
          end,
        }
      end

      if showRfSens then
        local rfY = 87 + 4 * 29
        local rfVal = (ruleEdit and ruleEdit.key == "rfSens") and ruleEdit.val or st.rfSensPct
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
            sendCmd(K.CMD_PRAC_TRACK_RULE, p, scopeShift + 2, "RF Sens " .. p .. "%", false)
          elseif ruleEdit and ruleEdit.key == "rfSens" then
            local v = ruleEdit.val
            ruleEdit = nil
            st.rfSensPct = v
            sendCmd(K.CMD_PRAC_TRACK_RULE, v, scopeShift + 2, "RF Sens " .. v .. "%", false)
          else
            ruleEdit = { key = "rfSens", val = st.rfSensPct, step = 5, min = 0, max = 100 }
          end
        end
        local function paintRfSlider(v, isEd, outer, clearBg)
          if clearBg then
            lcd.drawFilledRectangle(trackX - 7, rfY + 1, (LCD_W - 10) - (trackX - 7), 26, outer)
          end
          drawBox(trackX, trackY, trackW, trackH, C_BG, C_BORDER, 3, outer)
          local fillW = math.floor(trackW * math.max(0, math.min(100, v)) / 100)
          if fillW >= 4 then
            lcd.drawFilledRectangle(trackX + 1, trackY + 1, math.max(2, fillW - 2), trackH - 2, isRfCust and C_SEM.revFg or C_BORD_HI)
          end
          local knobX = trackX + fillW
          local knobHot = isEd or (outer == C_SURF2)
          drawBox(knobX - 5, trackY - 5, 10, 16, knobHot and C_ACCENT or C_TEXT2, knobHot and C_ACCENT or C_BORD_HI, 3, outer)
          lcd.drawText(458, vcenter(rfY, 28, FH_SML), tostring(v) .. "%", (isEd and C_ACCENT or (isRfCust and C_SEM.revFg or C_TEXT)) + RIGHT + SMLSIZE)
        end
        local function paintRfRow(foc)
          local rfRowBg = foc and C_SURF2 or C_SURF
          lcd.drawFilledRectangle(9, rfY, LCD_W - 18, 28, rfRowBg)
          if foc then lcd.drawFilledRectangle(14, rfY + 5, 3, 18, C_ACCENT) end
          lcd.drawText(34, vcenter(rfY, 28, FH_STD), "RF Sensitivity", C_TEXT + BOLD)
          if isRfCust then _P.drawTinyBtnGlyph(rfRstX + 11, rfY + 14, "reset", C_SEM.revFg) end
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
  elseif tab == 5 then
    local paired = (wiz.mySlot > 0 and wiz.myName ~= "")
    local uidStr = (wiz.elrsGogglesUid and wiz.elrsGogglesUid ~= "") and wiz.elrsGogglesUid or ((wiz.elrsRadioUid and wiz.elrsRadioUid ~= "") and wiz.elrsRadioUid or "")
    local myCh = (wiz.myCh and wiz.myCh ~= "" and wiz.myCh ~= "--") and wiz.myCh or "--"
    if myCh == "--" and paired and st.pilotCache then
      for _, p in pairs(st.pilotCache) do
        if p and p.slot == wiz.mySlot and p.ch and p.ch ~= "" and p.ch ~= "--" then myCh = p.ch; break end
      end
    end
    _P.drawProfile({
      title = "Director Profile", paired = paired, uid = uidStr, authOn = wiz.authOn,
      name = paired and clipStr(wiz.myName, 18) or "Director", ch = myCh,
      buttons = buttons, getFocus = function() return focusIdx end, setFocus = function(v) focusIdx = v end,
      drawBox = drawBox, drawPill = drawPill, onBack = goBack,
      addBackBtn = function(x, y, w, h, fn) addNavBtn(x, y, w, h, "", -1, C_SURF, C_TEXT2, C_BORDER, fn, true, "BACK", true, 6, C_SURF) end,
      addActionBtn = function(x, y, w, h, lbl, ico, col, fn, tgt) addIconBtn(x, y, w, h, lbl, ico, col, C_SURF2, C_TEXT, C_BORD_HI, fn, true, tgt, true, 8) end,
      onSignOut = function() tab = 0; setToast(wiz.authOn and "Signed Out" or "Switched", 120); openWizard(1, false) end,
      onUnpair = function() if not wiz.authOn then unpairConfirm = true; focusIdx = 0; uiDirty = true end end,
      C = { SURF=C_SURF, SURF2=C_SURF2, BORDER=C_BORDER, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, GOOD=C_GOOD, GOOD_BG=C_GOOD_BG, GOOD_BORD=C_GOOD_BORD, BAD=C_BAD, CH_FG=C_SEM.revFg, CH_BG=C_SEM.revBg, CH_BD=C_SEM.revBd },
    })
  elseif tab == 6 then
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
          BLUE = C_SEM.revFg, AMBER = C_WARN,
          PAUSE = C_PAUSE, PAUSE_BG = C_PAUSE_BG, PAUSE_BORD = C_PAUSE_BORD,
        },
        drawBox = drawBox, drawPill = drawPill, addBtn = addBtn, addNavBtn = addNavBtn,
        buttons = buttons,
        getFocusIdx = function() return focusIdx end,
        setFocusIdx = function(v) focusIdx = v end,
        resolveName = function(slot)
          if st.pilots then
            for _, p in pairs(st.pilots) do
              if p and p.slot == slot and p.name and p.name ~= "" then return p.name end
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
          sendCmd(K.CMD_TRACK_GATE_ACT, slotIdx or 0, 0x80 + verb, lbl, false)
        end,
        onResetThresh = function(slotIdx)
          sendCmd(K.CMD_TRACK_GATE_ACT, slotIdx or 0, 0x80 + 11, "Reset to All", false)
        end,
      })
    end
  elseif tab == 7 then
    _P.drawDirSwitchSettings({
      title = "Settings",
      hideSwitches = true,
      buttons = buttons, getFocus = function() return focusIdx end, setFocus = function(v) focusIdx = v end,
      drawBox = drawBox, drawPill = drawPill, onBack = goBack,
      addBackBtn = function(x, y, w, h, fn) addNavBtn(x, y, w, h, "", -1, C_SURF, C_TEXT2, C_BORDER, fn, true, "BACK", true, 6, C_SURF) end,
      onEditToggle = function() uiDirty = true end,
      onChanged = function(which, sw, toastTxt)
        if toastTxt then setToast(toastTxt, 140) end
        uiDirty = true
      end,
      C = { SURF=C_SURF, SURF2=C_SURF2, BORDER=C_BORDER, BORD_HI=C_BORD_HI, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, ACC_BG=C_ACC_BG, GOOD=C_GOOD, GOOD_BG=C_GOOD_BG, GOOD_BORD=C_GOOD_BORD, BAD=C_BAD },
    })
  elseif tab == 8 then
    if st.revSlot == nil then
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, true, "BACK", true, 6, C_SURF)
      buttons[#buttons].isBack = true
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Review", C_TEXT + BOLD)
      if armedNow then drawArmLockPill(286) end
      local total = st.lapSummaryTotal or st.pilotTotal or 0
      drawPill(364, 6, 108, 24, total > 0 and (tostring(total) .. " PILOTS") or "--", C_SEM.revFg, C_SEM.revBg, C_SEM.revBd, C_SURF)

      local vis = 5
      local maxSc = math.max(0, total - vis)
      local sc = math.max(0, math.min(maxSc, st.revScroll or 0))
      st.revScroll = sc
      local hasBar = (total > vis)
      local rowW = hasBar and 452 or (LCD_W - 16)
      st.revMenuFirstBtn = 0
      st.revMenuLastBtn = 0

      if total == 0 then
        drawBox(8, 42, LCD_W - 16, 198, C_SURF, C_BORDER, 8)
        lcd.drawText(240, vcenter(42, 198, FH_STD), st.liveSeen and "No pilots in practice session" or "Loading practice pilots...", C_MUTED + CENTER)
      else
        if focusIdx == 0 then focusIdx = #buttons + 1 end
        drawBox(8, 42, rowW, 198, C_SURF, C_BORDER, 8)
        lcd.drawFilledRectangle(9, 43, rowW - 2, 26, C_BG)
        lcd.drawLine(9, 69, 8 + rowW - 1, 69, SOLID, C_BORDER)
        local hy = vcenter(43, 26, FH_SML)
        lcd.drawText(30, hy, "PILOT", C_MUTED + SMLSIZE)
        lcd.drawText(286, hy, "BEST", C_MUTED + RIGHT + SMLSIZE)
        lcd.drawText(374, hy, "LAPS", C_MUTED + RIGHT + SMLSIZE)
        lcd.drawText(8 + rowW - 16, hy, "RSSI", C_MUTED + RIGHT + SMLSIZE)

        for i = 1, math.min(vis, total - sc) do
          local pIdx = sc + i - 1
          local ry = 70 + (i - 1) * 34
          local rIdx = #buttons + 1
          if st.revMenuFirstBtn == 0 then st.revMenuFirstBtn = rIdx end
          st.revMenuLastBtn = rIdx
          local sp = st.lapSummaryCache and st.lapSummaryCache[pIdx]
          local pc = (st.pilotCache and st.pilotCache[pIdx]) or (pIdx < 4 and st.pilots[pIdx + 1] and st.pilots[pIdx + 1].slot > 0 and st.pilots[pIdx + 1]) or nil
          local p = sp or pc
          local pObj = p
          buttons[rIdx] = {
            x = 10, y = ry + 1, w = rowW - 4, h = 32,
            label = p and p.name or "Loading...", target = p and ("REV_PILOT_" .. tostring(p.slot)) or ("REV_LOAD_" .. tostring(i)), bypass = true,
            isRevMenuRow = true, rowPos = i,
            action = function()
              if pObj and pObj.slot and pObj.slot > 0 then
                st.savedRevFocus = rIdx
                st.revSlot = pObj.slot
                st.revName = pObj.name or "Pilot"
                st.revCh = (pc and pc.ch) or (pObj.ch) or "--"
                st.revLaps = (sp and sp.laps) or (pObj.laps) or 0
                st.revZoom = 7
                st.revSelOrd = -1
                st.revAddMode = false
                st.resetRevRssiNav()
                st.revAddBin = 26
                st.revRssi = nil
                focusIdx = 0
                sendCmd(K.CMD_PRAC_LAP_FILTER, pObj.slot, 2, "", true)
                lastPollTick = 0
                uiDirty = true
              end
            end,
          }
          local function paintRevMenuRow(foc, clearSurf)
            local rowBg = foc and C_SURF2 or C_SURF
            if foc or clearSurf then
              lcd.drawFilledRectangle(9, ry, rowW - 2, 34, rowBg)
            end
            if foc then
              lcd.drawFilledRectangle(11, ry + 6, 3, 22, C_ACCENT)
            elseif i > 1 then
              lcd.drawLine(9, ry, 8 + rowW - 1, ry, SOLID, C_BORDER)
            end
            if p then
              _P.drawPilotDot(22, ry + 17, _P.pilotColor(p.slot or i))
              lcd.drawText(32, vcenter(ry, 34, FH_STD), clipStr(p.name, 14), C_TEXT)
              local sy = vcenter(ry, 34, FH_SML)
              local bCs = sp and sp.bestCs or 0
              lcd.drawText(286, sy, bCs > 0 and fmtCs(bCs) or "--", (bCs > 0 and C_GOOD or C_MUTED) + RIGHT + SMLSIZE)
              local lCnt = (sp and sp.laps) or (p.laps or 0)
              lcd.drawText(374, sy, lCnt > 0 and tostring(lCnt) or "--", C_TEXT + RIGHT + SMLSIZE)
              local bx, bw = 8 + rowW - 46, 36
              drawBox(bx, ry + 6, bw, 22, C_SURF2, foc and C_ACCENT or C_BORD_HI, 5, rowBg)
              _P.drawSignalIcon(bx + math.floor(bw / 2), ry + 16, foc and C_ACCENT or C_TEXT)
            else
              lcd.drawText(30, vcenter(ry, 34, FH_SML), "Loading...", C_MUTED + SMLSIZE)
            end
          end
          buttons[rIdx].repaint = function(foc) paintRevMenuRow(foc, true) end
          paintRevMenuRow(focusIdx == rIdx, false)
        end
        if hasBar then
          local bx, by, bw, bh = 467, 42, 4, 198
          lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
          local thumbH = math.max(22, math.floor((bh - 2) * vis / total))
          local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * sc / math.max(1, maxSc))
          lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, C_BORD_HI)
        end
      end
    else
      local function sendPracWaveOp(op, arg1, label)
        local a0 = op * 16 + 8 + bit32.band(st.revZoom or 0, 1) * 4
        sendCmd(0x1B, a0, arg1 or 0, label, false)
        lastPollTick = 0
      end
      local r = st.revRssi
      local selMk = nil
      if r and (st.revSelOrd or -1) >= 0 and r.markers then
        for m = 1, #r.markers do
          if r.markers[m].ord == st.revSelOrd then selMk = r.markers[m]; break end
        end
      end
      if (st.revSelOrd or -1) >= 0 and not selMk then st.revSelOrd = -1 end

      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        st.revSlot = nil
        st.revSelOrd = -1
        st.revAddMode = false
        st.resetRevRssiNav()
        focusIdx = st.savedRevFocus or 0
        lastPollTick = 0
        uiDirty = true
      end, true, "RSSI_BACK", true, 6, C_SURF)
      buttons[#buttons].isBack = true

      local chartIdx, chartMk = 0, nil
      if st.revChartActive then
        chartIdx, chartMk = st.syncRevRssiChart()
      end

      local modeLbl = "RSSI Editor"
      lcd.drawText(50, vcenter(0, 36, FH_STD), modeLbl, C_TEXT2 + BOLD)
      local pName = st.revName or "Pilot"
      local dotX = 50 + _P.measureTextW(modeLbl, BOLD, true) + 14
      _P.drawPilotDot(dotX, 18, _P.pilotColor(st.revSlot or 1))
      local nameX = dotX + 10
      lcd.drawText(nameX, vcenter(0, 36, FH_STD), _P.clipToPx(pName, 374 - nameX, BOLD, true), C_TEXT + BOLD)
      drawPill(380, 6, 92, 24, "REVIEW", C_SEM.revFg, C_SEM.revBg, C_SEM.revBd, C_SURF, true)

      local cx, cy, cw, ch = 8, 42, LCD_W - 16, 165
      drawBox(cx, cy, cw, ch, C_SURF, C_BORDER, 8)
      local pCh = (st.revCh and st.revCh ~= "") and st.revCh or "--"
      local lapCnt = (r and r.laps) or (st.revLaps or 0)
      local lapStr = "L" .. tostring(lapCnt)
      if st.revAddMode then
        lcd.drawText(cx + 10, vcenter(cy + 2, 19, FH_SML), "ADD CROSSING  |  TAP OR NUDGE CURSOR", C_ACCENT + SMLSIZE)
      elseif selMk then
        lcd.drawText(cx + 10, vcenter(cy + 2, 19, FH_SML), string.format("EDIT %s  |  %s (%s)", selMk.lbl, pCh, lapStr), C_ACCENT + SMLSIZE)
      elseif st.revChartActive then
        local cHdr = chartMk
          and string.format("CROSSING %s (%d/%d)  |  %s (%s)", chartMk.lbl, chartIdx, #r.markers, pCh, lapStr)
          or  "CHART ACTIVE  |  ROLL WHEEL TO SCROLL"
        lcd.drawText(cx + 10, vcenter(cy + 2, 19, FH_SML), cHdr, C_ACCENT + SMLSIZE)
      else
        local leftTxt = "PRACTICE  |  " .. pCh .. "  |  " .. lapStr
        lcd.drawText(cx + 10, vcenter(cy + 2, 19, FH_SML), leftTxt, C_TEXT + SMLSIZE)
        if r and (r.lastCs or 0) > 0 then
          local tX = cx + 10 + _P.measureTextW(leftTxt, SMLSIZE, false) + 14
          lcd.drawText(tX, vcenter(cy + 2, 19, FH_SML), fmtCs(r.lastCs), C_GOOD + SMLSIZE)
        end
      end
      local thrDbm = ((r and r.enterLvl) or 36) - 98
      local zPg = st.revZoom or 7
      local thrTxt = (r and (r.canPrev or r.canNext))
        and ((zPg >= 7) and string.format("THR %ddB  |  LAST 20S", thrDbm) or string.format("THR %ddB  |  -%dS", thrDbm, (7 - zPg) * 16))
        or  string.format("THR %ddB", thrDbm)
      lcd.drawText(cx + cw - 10, vcenter(cy + 2, 19, FH_SML), thrTxt, C_TEXT2 + RIGHT + SMLSIZE)

      local gx, gy, gw, gh = cx + 8, cy + 22, cw - 16, ch - 28
      local chartBtnIdx = 0
      if (not st.revChartActive) and (not st.revAddMode) and (selMk == nil) then
        chartBtnIdx = #buttons + 1
        if st.revRefocusChart or focusIdx == 0 then
          st.revRefocusChart = false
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
            if (not r) or (not r.hasSamples) then
              setToast("Waiting for RSSI trace...", 110)
              st.revRefocusChart = true
              return
            end
            st.rssiKeepKey = nil
            st.revChartActive = true
            st.revEdgeSeek = nil
            st.syncRevRssiChart()
            focusIdx = 0
            uiDirty = true
          end,
        }
      else
        st.revRefocusChart = false
      end
      local chartFoc = (chartBtnIdx > 0 and focusIdx == chartBtnIdx)
      drawBox(gx, gy, gw, gh, C_BG, chartFoc and C_ACCENT or ((st.revAddMode or st.revChartActive) and C_ACC_BORD or C_BORDER), 6, C_SURF)
      if chartFoc then
        lcd.drawRectangle(gx + 1, gy + 1, gw - 2, gh - 2, C_ACCENT)
      end
      local plotX0, plotW, plotY0, plotH = gx + 6, gw - 12, gy + 24, gh - 32
      local function levelToY(lvl)
        local cl = math.max(0, math.min(63, lvl or 0))
        return plotY0 + plotH - math.floor((cl * plotH) / 63)
      end
      local function binToX(bin1)
        return plotX0 + math.floor(((bin1 - 1) * plotW) / 51)
      end
      local pt = lcd.drawPoint
      local midY = plotY0 + math.floor(plotH / 2)
      local entLvl = (r and r.enterLvl) or 36
      local thrY = levelToY(entLvl)
      if pt then
        for px = plotX0, plotX0 + plotW, 4 do
          pt(px, midY, C_SURF2); pt(px + 1, midY, C_SURF2)
          pt(px, thrY, C_BORD_HI); pt(px + 1, thrY, C_BORD_HI)
        end
      else
        lcd.drawLine(plotX0, midY, plotX0 + plotW, midY, 0x55, C_SURF2)
        lcd.drawLine(plotX0, thrY, plotX0 + plotW, thrY, 0x55, C_BORD_HI)
      end
      local baseLineY = plotY0 + plotH
      if r and r.hasSamples then
        local bins = r.bins
        for i = 1, 51 do
          local x1, v1 = binToX(i), bins[i] or 5
          local y1 = levelToY(v1)
          local above1 = (v1 >= entLvl)
          if pt and baseLineY - y1 > 3 then
            local fillCol = above1 and C_GOOD_BG or C_SURF
            for py = y1 + 2, baseLineY - 1, 2 do pt(x1, py, fillCol) end
          end
          local x2, v2 = binToX(i + 1), bins[i + 1] or 5
          local y2 = levelToY(v2)
          lcd.drawLine(x1, y1, x2, y2, SOLID, (above1 or v2 >= entLvl) and C_GOOD or C_TEXT2)
        end
        local hasHBar = (r.canPrev or r.canNext) or ((r.nExtra or 0) > 0)
        lcd.drawText(gx + gw - 6, gy + gh - (hasHBar and 18 or 14), tostring(r.spanSec or 20) .. "s", C_TEXT2 + RIGHT + SMLSIZE)
        if hasHBar then
          local nE = ((r.nExtra or 0) > 0) and r.nExtra or ((r.canPrev and r.canNext) and 2 or 1)
          local cI = math.max(0, math.min(nE, (st.revZoom or 7) - (7 - nE)))
          local sbY = gy + gh - 5
          local tw = math.max(24, math.floor(plotW * 20 / (20 + nE * 16)))
          lcd.drawFilledRectangle(plotX0, sbY, plotW, 3, C_SURF2)
          lcd.drawFilledRectangle(plotX0 + math.floor((plotW - tw) * cI / nE), sbY, tw, 3, C_BORD_HI)
        end
        local prevPinX, stagger = -100, 0
        for m = 1, #r.markers do
          local mk = r.markers[m]
          local px = binToX(mk.bin)
          local pw = mk.lbl == "HS" and 28 or 26
          local bx = math.max(gx + 3, math.min(gx + gw - pw - 3, px - math.floor(pw / 2)))
          if bx - prevPinX < pw + 2 then stagger = 1 - stagger else stagger = 0 end
          prevPinX = bx
          local py = gy + 4 + stagger * 17
          local isSel = (st.revSelOrd == mk.ord) or (st.revChartActive and st.revChartOrd == mk.ord)
          local stemCol = isSel and C_ACCENT or (mk.scratched and C_BORD_SEC or C_GOOD_BORD)
          lcd.drawLine(px, py + 16, px, baseLineY, isSel and SOLID or 0x55, stemCol)
          local cxOrd, pLbl = mk.ord, mk.lbl
          local bg = isSel and C_SURF3 or (mk.scratched and C_ACT_SEC or C_GOOD_BG)
          local fg = isSel and C_ACCENT or (mk.scratched and C_WARN or C_GOOD)
          local defBord = isSel and C_ACCENT or (mk.scratched and C_BORD_SEC or C_GOOD_BORD)
          local pIdx = #buttons + 1
          buttons[pIdx] = {
            x = bx, y = py, w = pw, h = 16, label = pLbl, target = "PEAK_" .. tostring(m), bypass = true,
            touchOnly = true,
            action = function()
              st.revAddMode = false
              st.revChartActive = false
              st.revReturnToChart = false
              st.rssiKeepKey = nil
              if st.revSelOrd == cxOrd then st.revSelOrd = -1 else st.revSelOrd = cxOrd end
            end,
          }
          lcd.drawFilledRectangle(bx, py, pw, 16, bg)
          lcd.drawRectangle(bx, py, pw, 16, defBord)
          lcd.drawText(bx + math.floor(pw / 2), vcenter(py, 16, FH_SML), pLbl, fg + CENTER + SMLSIZE)
        end
      elseif not st.revAddMode then
        lcd.drawText(gx + math.floor(gw / 2), vcenter(plotY0, plotH, FH_SML),
          r == nil and "Loading 5.8 GHz RSSI trace..." or "Waiting for practice 5.8 GHz RSSI trace...", C_MUTED + CENTER + SMLSIZE)
      end
      if st.revAddMode then
        local ab = st.revAddBin or 26
        local cxPos = binToX(ab)
        lcd.drawLine(cxPos, gy + 20, cxPos, baseLineY, SOLID, C_ACCENT)
        lcd.drawLine(cxPos + 1, gy + 20, cxPos + 1, baseLineY, SOLID, C_ACCENT)
        local pw = 34
        local bx = math.max(gx + 3, math.min(gx + gw - pw - 3, cxPos - math.floor(pw / 2)))
        drawPill(bx, gy + 3, pw, 16, "+NEW", C_ACCENT, C_ACC_BG, C_ACC_BORD, C_BG, true)
        buttons[#buttons + 1] = {
          x = gx, y = gy, w = gw, h = gh, label = "WAVEFORM", target = "RSSI_CANVAS", bypass = true,
          touchOnly = true,
          action = function(touch)
            if touch and touch.x then
              local nb = math.floor(((touch.x - plotX0) * 51) / plotW + 0.5) + 1
              st.revAddBin = math.max(1, math.min(52, nb))
            end
          end,
        }
      elseif r and r.hasSamples and not st.revChartActive then
        buttons[#buttons + 1] = {
          x = gx, y = gy, w = gw, h = gh, label = "RSSI CHART", target = "RSSI_TAP_BG", bypass = true,
          touchOnly = true,
          action = function()
            if (st.revSelOrd or -1) >= 0 then
              st.revSelOrd = -1
            else
              st.rssiKeepKey = nil
              st.revChartActive = true
              st.revEdgeSeek = nil
              st.syncRevRssiChart()
              focusIdx = 0
            end
          end,
        }
      end

      local by, bh = 212, 31
      local canPrev = r and r.canPrev == true
      local canNext = r and r.canNext == true
      if st.revChartActive then
        local cIdx, cMk = st.syncRevRssiChart()
        drawBox(8, by, LCD_W - 16, bh, C_SURF, C_ACC_BORD, 6)
        local lHint = cMk and string.format("%s (%d/%d)  |  ROLL: Prev / Next", cMk.lbl, cIdx, #(r and r.markers or {})) or "ROLL: Scroll timeline"
        local rHint = cMk and "ENTER: Edit  |  RTN: Exit" or "ENTER: Add  |  RTN: Exit"
        lcd.drawText(18, vcenter(by, bh, FH_SML), lHint, C_ACCENT + SMLSIZE)
        lcd.drawText(LCD_W - 18, vcenter(by, bh, FH_SML), rHint, C_TEXT2 + RIGHT + SMLSIZE)
        buttons[#buttons + 1] = {
          x = 8, y = by, w = LCD_W - 16, h = bh, label = "EXIT CHART", target = "RSSI_CHART_EXIT", bypass = true,
          touchOnly = true,
          action = function()
            st.revChartActive = false
            st.revChartOrd = -1
            st.revEdgeSeek = nil
            st.revRefocusChart = true
          end,
        }
      elseif st.revAddMode then
        local ab = st.revAddBin or 26
        addNavBtn(8, by, 54, bh, "", -1, C_SURF2, C_TEXT, C_BORD_HI, function()
          st.revAddBin = math.max(1, (st.revAddBin or 26) - 1)
        end, true, "ADD_LEFT", true, 6, nil, ab <= 1)
        addNavBtn(68, by, 54, bh, "", 1, C_SURF2, C_TEXT, C_BORD_HI, function()
          st.revAddBin = math.min(52, (st.revAddBin or 26) + 1)
        end, true, "ADD_RIGHT", true, 6, nil, ab >= 52)
        if focusIdx == 0 then focusIdx = #buttons + 1 end
        addIconBtn(128, by, 224, bh, "PLACE CROSSING", "plus", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
          sendPracWaveOp(4, st.revAddBin or 26, "Added Crossing")
          st.revAddMode = false
          st.rssiKeepKey = nil
          if st.revReturnToChart then
            st.revReturnToChart = false
            st.revChartActive = true
            focusIdx = 0
          end
        end, false, "ADD_CONFIRM", true, 6)
        addBtn(358, by, 114, bh, "CANCEL", C_SURF, C_TEXT2, C_BORDER, function()
          st.revAddMode = false
          st.rssiKeepKey = nil
          if st.revReturnToChart then
            st.revReturnToChart = false
            st.revChartActive = true
            focusIdx = 0
          end
        end, true, "ADD_CANCEL", true, 6)
      elseif selMk then
        local cxOrd, pLbl = selMk.ord, selMk.lbl
        addNavBtn(8, by, 48, bh, "", -1, C_SURF2, C_TEXT, C_BORD_HI, function()
          sendPracWaveOp(1, cxOrd, "Moved " .. pLbl .. " Left")
        end, false, "CX_NUDGE_L", true, 6)
        addNavBtn(62, by, 48, bh, "", 1, C_SURF2, C_TEXT, C_BORD_HI, function()
          sendPracWaveOp(2, cxOrd, "Moved " .. pLbl .. " Right")
        end, false, "CX_NUDGE_R", true, 6)
        if focusIdx == 0 then focusIdx = #buttons + 1 end
        addIconBtn(116, by, 126, bh, selMk.scratched and "RESTORE" or "SCRATCH", selMk.scratched and "check" or "close",
          selMk.scratched and C_GOOD or C_WARN, selMk.scratched and C_GOOD_BG or C_ACT_SEC, C_TEXT, selMk.scratched and C_GOOD_BORD or C_BORD_SEC,
          function()
            st.rssiKeepKey = nil
            sendPracWaveOp(6, cxOrd, (selMk.scratched and "Restored " or "Scratched ") .. pLbl)
          end, false, "CX_TOGGLE", true, 6)
        addIconBtn(248, by, 118, bh, "REMOVE", "close", C_BAD, C_SURF2, C_TEXT, C_BORD_HI, function()
          sendPracWaveOp(3, cxOrd, "Removed " .. pLbl)
          st.revSelOrd = -1
          st.rssiKeepKey = nil
          if st.revReturnToChart then
            st.revReturnToChart = false
            st.revChartActive = true
            st.revChartOrd = -1
            focusIdx = 0
          end
        end, false, "CX_DELETE", true, 6)
        addBtn(372, by, 100, bh, "DONE", C_SURF2, C_TEXT, C_BORD_HI, function()
          st.revSelOrd = -1
          st.rssiKeepKey = nil
          if st.revReturnToChart then
            st.revReturnToChart = false
            st.revChartActive = true
            st.revChartOrd = cxOrd
            focusIdx = 0
          end
        end, true, "CX_DONE", true, 6)
      else
        local minZ = ((r and r.nExtra or 0) > 0) and math.max(0, 7 - r.nExtra) or 0
        addNavBtn(8, by, 54, bh, "", -1, C_SURF2, C_TEXT, C_BORD_HI, function()
          if canPrev and (st.revZoom or 0) > minZ then
            st.revZoom = (st.revZoom or 0) - 1
            st.revSelOrd = -1
            if r then r.markers = {}; r.canPrev = (st.revZoom > minZ); r.canNext = true end
            lastPollTick = 0
          end
        end, true, "RSSI_PG_PREV", true, 6, nil, not canPrev)
        if r == nil then
          drawBox(68, by, 344, bh, C_DIS_BG, C_DIS_BORD, 6)
          lcd.drawText(68 + 172, vcenter(by, bh, FH_SML), "ADD CROSSING", C_DIS_TEXT + CENTER + SMLSIZE)
        else
          addIconBtn(68, by, 344, bh, "ADD CROSSING", "plus", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
            st.rssiKeepKey = nil
            st.revReturnToChart = false
            st.revSelOrd = -1
            st.revAddMode = true
            st.revAddBin = 26
          end, true, "+1 MANUAL LAP", true, 6)
        end
        addNavBtn(418, by, 54, bh, "", 1, C_SURF2, C_TEXT, C_BORD_HI, function()
          if canNext and (st.revZoom or 0) < 7 then
            st.revZoom = (st.revZoom or 0) + 1
            st.revSelOrd = -1
            if r then r.markers = {}; r.canPrev = true; r.canNext = (st.revZoom < 7) end
            lastPollTick = 0
          end
        end, true, "RSSI_PG_NEXT", true, 6, nil, not canNext)
      end
    end
  end

  if tab ~= 6 then
    local focLap = (tab == 3 and lapFilterSlot ~= nil and listActive == "laps" and buttons[focusIdx] and buttons[focusIdx].lap) or nil
    local scrHint = (focLap ~= nil and focLap.scratched == true)
    local dirSwEditing = (tab == 7 and _P.isDirSwitchEditing())
    local msg = (toastMsg ~= "" and now < toastUntil) and toastMsg
      or (ruleEdit and "Roll jog wheel to adjust  |  ENTER saves  |  RTN cancels"
        or (dirSwEditing and "Roll jog wheel to adjust  |  ENTER saves  |  RTN cancels"
          or (scrHint and "Hold ENTER to delete"
            or (tab == 0 and "Select a section above  |  Back or RTN returns to Events"
              or (tab == 5 and "Director Profile  |  Back chevron or RTN returns to menu"
                or (tab == 7 and "Settings  |  Back chevron or RTN returns to menu"
                  or "Practice Director  |  Back chevron or RTN returns to menu"))))))
    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
    lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    lcd.drawText(12, vcenter(248, 24, FH_SML), msg, ((now < toastUntil or ruleEdit or dirSwEditing or scrHint) and C_ACCENT or C_MUTED) + SMLSIZE)
  end
  if _ovOpen then focusIdx = _savedFocus end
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
          if b.action then _P.fire(b, touch) end
          return false
        end
      end
    end
    return false
  end
  if st.clearAllConfirm then
    if event == EVT_VIRTUAL_EXIT then
      st.clearAllConfirm = false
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
  if st.lapsState and st.lapsState.deleteLapConfirm then
    if event == EVT_VIRTUAL_EXIT then
      st.lapsState.deleteLapConfirm = nil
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
  if st.lapsState and st.lapsState.clearLapsConfirm then
    if event == EVT_VIRTUAL_EXIT then
      st.lapsState.clearLapsConfirm = false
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
  if st.bandModal then
    if event == EVT_VIRTUAL_EXIT then
      st.bandModal = false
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

  if tab == 6 and st.sigMod and st.sig and not kbMode and not wifiMgr.open and not wizMode then
    local handled, fastPainted = st.sigMod.handleColorEvent(st.sig, event, {
      onScopeChange = function() focusIdx = 0; lastPollTick = 0; uiDirty = true end,
      onNudgeThresh = function(slotIdx, delta, isExit)
        local verb = isExit and ((delta > 0) and 10 or 9) or ((delta > 0) and 8 or 7)
        sendCmd(K.CMD_TRACK_GATE_ACT, slotIdx or 0, 0x80 + verb, "", false)
      end,
    }, touch)
    if handled then
      if fastPainted then uiDirty = false else uiDirty = true end
      return false
    end
  end
  if tab == 7 and _P.isDirSwitchEditing() and not kbMode and not wifiMgr.open and not wizMode then
    local handled, fastPainted = _P.handleDirSwitchEditEvent(event, function(which, sw, toastTxt)
      if toastTxt then setToast(toastTxt, 140) end
      uiDirty = true
    end)
    if handled then
      if not fastPainted then uiDirty = true end
      return false
    end
  end
  if ruleEdit and not kbMode and not wifiMgr.open and not wizMode then
    if event == EVT_VIRTUAL_EXIT then
      ruleEdit = nil
      uiDirty = true
      return false
    elseif event == EVT_VIRTUAL_NEXT then
      if ruleEdit.key == "maxLap" and ruleEdit.val == 0 then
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
    elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 3 and lapFilterSlot ~= nil and listActive == "laps" and st.lapsState then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        st.lapsState.deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
        uiDirty = true
      end
    end
  elseif event == EVT_VIRTUAL_ENTER then
      local re = ruleEdit
      ruleEdit = nil
      uiDirty = true
      local scopeShift = bit32.lshift(bit32.band(st.trackRuleScope or 0, 0x07), 4)
      if re.key == "minLap" then
        st.minLapSec = re.val
        sendCmd(K.CMD_PRAC_TRACK_RULE, re.val, scopeShift + 1, "Min-Lap " .. re.val .. "s", false)
      elseif re.key == "maxLap" then
        st.maxLapSec = re.val
        sendCmd(K.CMD_PRAC_TRACK_RULE, math.floor(re.val / 5), scopeShift + 3, re.val <= 0 and "Max-Lap OFF" or ("Max-Lap " .. re.val .. "s"), false)
      elseif re.key == "minCross" then
        st.minCrossCs = re.val
        sendCmd(K.CMD_PRAC_TRACK_RULE, re.val, scopeShift + 4, string.format("Min-Cross %.2fs", re.val / 100.0), false)
      elseif re.key == "beepMode" then
        local bmNames = { [0] = "OFF", [1] = "ENTER", [2] = "PEAK", [3] = "EXIT" }
        st.beepMode = re.val
        sendCmd(K.CMD_PRAC_TRACK_RULE, re.val, scopeShift + 5, "Beep " .. (bmNames[re.val] or "ENTER"), false)
      else
        st.rfSensPct = re.val
        sendCmd(K.CMD_PRAC_TRACK_RULE, re.val, scopeShift + 2, "RF Sens " .. re.val .. "%", false)
      end
      return false
    end
  end

  if tab == 2 and chanEditPilot == nil and rosterEditSlot ~= nil and not kbMode and not wifiMgr.open and not wizMode then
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
        rosterEditSub = (rosterEditSub == 1) and 2 or 1
      else
        rosterEditSub = 1
      end
      if IS_COLOR and st.rosterEditRepaint then st.rosterEditRepaint() else uiDirty = true end
      return false
    elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 3 and lapFilterSlot ~= nil and listActive == "laps" and st.lapsState then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        st.lapsState.deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
        uiDirty = true
      end
    end
  elseif event == EVT_VIRTUAL_ENTER then
      if pObj then
        if rosterEditSub == 2 and pObj.checkedIn then
          savedChanFocus = focusIdx
          st.selPilotSlot = pObj.slot
          st.selPilotName = pObj.name
          st.selPilotCh = pObj.ch
          chanEditPilot = {
            slot = pObj.slot, name = pObj.name, ch = pObj.ch,
            checkedIn = true,
            laps = pObj.laps or 0, lastCs = pObj.lastCs or 0,
            mode = "channel", prevMode = "roster", returnTab = 2,
          }
          rosterEditSlot = nil
          listActive = nil
          focusIdx = 0
          uiDirty = true
        else
          local nextIn = not (pObj.checkedIn == true)
          pObj.checkedIn = nextIn
          if not nextIn then
            pObj.ch = "--"
          end
          rosterEditSlot = nil
          rosterEditSub = 1
          sendCmd(K.CMD_PRAC_SET_CHECKIN, pObj.slot, nextIn and 1 or 0, (nextIn and "Checked In " or "Checked Out ") .. (pObj.name or "Pilot"), false)
          if st.rosterActiveOnly then st.rosterCache = {} end
          st.pilotCache = {}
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
    if tab == 2 and chanEditPilot == nil and rosterEditSlot ~= nil then
      rosterEditSlot = nil
      uiDirty = true
      return false
    end
    if listActive then
      listRefocus = listActive
      listActive = nil
      st.rosterPendingList = false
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
    if tab == 2 and chanEditPilot ~= nil then
      if chanEditPilot.mode == "channel" and chanEditPilot.prevMode ~= "roster" then
        chanEditPilot.mode = chanEditPilot.prevMode or "hub"
        focusIdx = 0
        uiDirty = true
        return false
      end
      local retTab = chanEditPilot.returnTab
      chanEditPilot = nil
      if retTab then tab = retTab; if retTab == 1 then listActive = "run" elseif retTab == 2 then listActive = "roster" end end
      focusIdx = (savedChanFocus and savedChanFocus > 0) and savedChanFocus or 0
      uiDirty = true
      return false
    end
    if tab == 3 and lapFilterSlot ~= nil then
      if listActive == "laps" then
        listActive = nil
        listRefocus = "laps"
        uiDirty = true
        return false
      end
      closePilotLaps()
      return false
    end
    if tab == 8 and st.revSlot ~= nil then
      if st.revChartActive then
        st.revChartActive = false
        st.revChartOrd = -1
        st.revEdgeSeek = nil
        st.revRefocusChart = true
        uiDirty = true
        return false
      end
      if st.revAddMode then
        st.revAddMode = false
        st.rssiKeepKey = nil
        if st.revReturnToChart then
          st.revReturnToChart = false
          st.revChartActive = true
          focusIdx = 0
        end
        uiDirty = true
        return false
      end
      if (st.revSelOrd or -1) >= 0 then
        local prevOrd = st.revSelOrd
        st.revSelOrd = -1
        st.rssiKeepKey = nil
        if st.revReturnToChart then
          st.revReturnToChart = false
          st.revChartActive = true
          st.revChartOrd = prevOrd
          focusIdx = 0
        end
        uiDirty = true
        return false
      end
      st.revSlot = nil
      st.resetRevRssiNav()
      focusIdx = st.savedRevFocus or 0
      lastPollTick = 0
      uiDirty = true
      return false
    end
    if tab > 0 then goBack(); return false end
    openWizard(2, false)
    return false
  end
  if not wifiMgr.open and not kbMode and not wizMode and not isDiscoveringInitial() then
    local PD_TABS = { 4, 2, 1, 3, 8, 6, 7, 5 }
    local function stepPdTab(dir)
      local pos = 0
      for i = 1, #PD_TABS do if PD_TABS[i] == tab then pos = i; break end end
      local nxt = (pos == 0) and (dir > 0 and PD_TABS[1] or PD_TABS[#PD_TABS]) or PD_TABS[((pos - 1 + dir) % #PD_TABS) + 1]
      listActive = nil; chanEditPilot = nil; rosterEditSlot = nil; ruleEdit = nil; _P.cancelDirSwitchEdit()
      navTo(nxt, true)
    end
    if EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE then stepPdTab(1); return false end
    if EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE then stepPdTab(-1); return false end
  end

  -- Live finger-drag swipe scrolling for all scrollable Practice Director lists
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
      local consumed, changed = _P.handleMainMenuTouch(st, event, touch, st.menuTotal or 7)
      if changed then
        local prevFoc = focusIdx
        focusIdx = 0
        if prevFoc > 0 and buttons[prevFoc] and buttons[prevFoc].repaint and not buttons[prevFoc].carouselPaint then
          buttons[prevFoc].repaint(false)
        end
        if st._carouselPaint then st._carouselPaint(0) else uiDirty = true end
      end
      if consumed then return false end
    elseif tab == 1 then
      curSc, maxSc, rH, minY, maxY = st.pilotScroll or 0, math.max(0, (st.pilotTotal or 0) - 6), 28, 72, 242
      applySc = function(n) st.pilotScroll = n; lastPollTick = 0 end
    elseif tab == 2 and chanEditPilot == nil then
      curSc, maxSc, rH, minY, maxY = st.rosterScroll or 0, math.max(0, (st.rosterTotal or 0) - 5), 32, 74, 242
      applySc = function(n) st.rosterScroll = n; if not (st.rosterCache and st.rosterCache[n + 4] and st.rosterCache[n]) then lastPollTick = 0 end end
    elseif tab == 3 and lapFilterSlot == nil then
      local tot = st.lapSummaryTotal or st.pilotTotal or 0
      curSc, maxSc, rH, minY, maxY = lapMenuScroll or 0, math.max(0, tot - 4), 44, 42, 242
      applySc = function(n) lapMenuScroll = n; lastPollTick = 0 end
    elseif tab == 8 and st.revSlot == nil then
      local tot = st.lapSummaryTotal or st.pilotTotal or 0
      curSc, maxSc, rH, minY, maxY = st.revScroll or 0, math.max(0, tot - 5), 34, 42, 242
      applySc = function(n) st.revScroll = n; lastPollTick = 0 end
    elseif tab == 3 and st.lapsMod and st.lapsState then
      local ls = st.lapsState
      local tot = math.max(ls.histTotal or 0, ls.myLapCount or 0)
      curSc, maxSc, rH, minY, maxY = ls.histScroll or 0, math.max(0, tot - 5), 34, 42, 242
      applySc = function(n) ls.histScrollDir = (n > (ls.histScroll or 0)) and 1 or -1; ls.histScroll = n; st.lapsMod.ensureBase(ls, n, onLapsSeek); lastPollTick = 0 end
    elseif tab == 4 and (st.trackSubTab or 1) == 1 then
      local tCnt = st.trackTimers and #st.trackTimers or 0
      curSc, maxSc, rH, minY, maxY = st.trackScroll or 0, math.max(0, tCnt - 4), 31, 94, 242
      applySc = function(n) st.trackScroll = n end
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

  if EVT_TOUCH_SLIDE and event == EVT_TOUCH_SLIDE and tab == 4 and not wizMode and not kbMode and not wifiMgr.open and touch and touch.x and touch.y and touch.y >= 194 and touch.y <= 240 then
    local raw = (touch.x - 30) / 420
    if raw < 0 then raw = 0 elseif raw > 1 then raw = 1 end
    local p = math.floor((raw * 100 + 2.5) / 5) * 5
    ruleEdit = { key = "rfSens", val = p, step = 5, min = 0, max = 100 }
    uiDirty = true
    return false
  end

  if EVT_TOUCH_BREAK and event == EVT_TOUCH_BREAK and touch and not kbMode and not wifiMgr.open then
    if tab == 4 and not wizMode and ruleEdit and ruleEdit.key == "rfSens" and touch.x and touch.y and touch.y >= 194 and touch.y <= 240 then
      local raw = (touch.x - 30) / 420
      if raw < 0 then raw = 0 elseif raw > 1 then raw = 1 end
      local p = math.floor((raw * 100 + 2.5) / 5) * 5
      ruleEdit = nil
      st.rfSensPct = p
      sendCmd(K.CMD_PRAC_RF_SENS, p, 1, "RF Sens " .. p .. "%", false)
      uiDirty = true
      return false
    end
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
    elseif tab == 1 or (tab == 2 and chanEditPilot == nil) then
      local vis = (tab == 2) and 5 or 6
      if touch.swipeUp and (st.pilotScroll or 0) + vis < (st.pilotTotal or 0) then
        st.pilotScroll = math.min(math.max(0, (st.pilotTotal or 0) - vis), (st.pilotScroll or 0) + 2)
        lastPollTick = 0
        uiDirty = true
        return false
      elseif touch.swipeDown and (st.pilotScroll or 0) > 0 then
        st.pilotScroll = math.max(0, (st.pilotScroll or 0) - 2)
        lastPollTick = 0
        uiDirty = true
        return false
      end
    elseif tab == 3 then
      if lapFilterSlot == nil then
        local tot = st.pilotTotal or 0
        if touch.swipeUp and lapMenuScroll + 5 < tot then
          lapMenuScroll = math.min(math.max(0, tot - 5), lapMenuScroll + 2)
          lastPollTick = 0
          uiDirty = true
          return false
        elseif touch.swipeDown and lapMenuScroll > 0 then
          lapMenuScroll = math.max(0, lapMenuScroll - 2)
          lastPollTick = 0
          uiDirty = true
          return false
        end
      elseif st.lapsMod and st.lapsState then
        local ls = st.lapsState
        local tot = math.max(ls.histTotal or 0, ls.myLapCount or 0)
        local maxSc = math.max(0, tot - 5)
        if touch.swipeUp and (ls.histScroll or 0) < maxSc then
          ls.histScrollDir = 1
          ls.histScroll = math.min(maxSc, (ls.histScroll or 0) + 3)
          st.lapsMod.ensureBase(ls, ls.histScroll, onLapsSeek)
          lastPollTick = 0
          uiDirty = true
          return false
        elseif touch.swipeDown and (ls.histScroll or 0) > 0 then
          ls.histScrollDir = -1
          ls.histScroll = math.max(0, (ls.histScroll or 0) - 3)
          st.lapsMod.ensureBase(ls, ls.histScroll, onLapsSeek)
          lastPollTick = 0
          uiDirty = true
          return false
        end
      end
    end
  end

  if tab == 8 and st.revSlot ~= nil and st.revChartActive and not kbMode and not wifiMgr.open and not wizMode then
    local r = st.revRssi
    if event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      local dir = (event == EVT_VIRTUAL_NEXT) and 1 or -1
      local ms = (r and r.hasSamples and r.markers) or {}
      if #ms > 0 then
        local idx = st.syncRevRssiChart()
        local nxt = idx + dir
        if nxt >= 1 and nxt <= #ms then
          st.revChartOrd = ms[nxt].ord
          uiDirty = true
          return false
        end
      end
      local nE = (r and r.nExtra) or 0
      local minZ = (nE > 0) and math.max(0, 7 - nE) or 0
      local curZ = st.revZoom or 7
      if dir < 0 and ((r and r.canPrev) or (nE > 0 and curZ > minZ)) and curZ > minZ then
        st.revZoom = curZ - 1
        st.revChartOrd = -1
        if r then r.markers = {}; r.canPrev = (st.revZoom > minZ); r.canNext = true end
        st.revEdgeSeek = "last"
        lastPollTick = 0
        uiDirty = true
      elseif dir > 0 and ((r and r.canNext) or (nE > 0 and curZ < 7)) and curZ < 7 then
        st.revZoom = curZ + 1
        st.revChartOrd = -1
        if r then r.markers = {}; r.canPrev = true; r.canNext = (st.revZoom < 7) end
        st.revEdgeSeek = "first"
        lastPollTick = 0
        uiDirty = true
      end
      return false
    elseif event == EVT_VIRTUAL_ENTER then
      local _, mk = st.syncRevRssiChart()
      st.rssiKeepKey = nil
      st.revChartActive = false
      st.revReturnToChart = true
      focusIdx = 0
      if mk then
        st.revSelOrd = mk.ord
      else
        st.revSelOrd = -1
        st.revAddMode = true
        st.revAddBin = 26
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
          local wasFocused = (focusIdx == i)
          if b.isHistRow then
            local alreadyIn = (listActive == "laps") and wasFocused
            listActive = "laps"
            focusIdx = i
            uiDirty = true
            if alreadyIn and b.action then _P.fire(b, touch) end
            return false
          end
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
      if curB and curB.isSessRow and curB.rowPos == 3 and focusIdx == wiz.rowLastBtn and (wiz.scroll or 0) + 3 < (wiz.total or 0) then
        wiz.scroll = (wiz.scroll or 0) + 1
        lastPollTick = 0
        uiDirty = true
      elseif curB and curB.isSessRow and focusIdx >= (wiz.rowLastBtn or #buttons) then
        -- clamp at bottom of solo sessions list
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
    elseif tab == 1 and listActive == "run" and not wizMode then
      if (st.pilotTotal or 0) > 8 and curB and curB.isOvRow and curB.rowPos == 6 and (st.pilotScroll or 0) + 6 < (st.pilotTotal or 0) then
        st.pilotScroll = (st.pilotScroll or 0) + 1
        lastPollTick = 0
        uiDirty = true
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif tab == 2 and chanEditPilot == nil and listActive == "roster" and not wizMode then
      if curB and curB.isPilotChRow and curB.rowPos == 5 and (st.rosterScroll or 0) + 5 < (st.rosterTotal or 0) then
        st.rosterScroll = (st.rosterScroll or 0) + 1
        lastPollTick = 0
        uiDirty = true
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif tab == 3 and not wizMode then
      if lapFilterSlot == nil then
        local tot = st.pilotTotal or 0
        if curB and curB.isLapMenuRow and curB.rowPos == 5 and lapMenuScroll + 5 < tot then
          lapMenuScroll = lapMenuScroll + 1
          lastPollTick = 0
          uiDirty = true
        elseif curB and curB.isLapMenuRow and focusIdx >= (st.lapMenuLastBtn or #buttons) then
          -- clamp at bottom of solo pilot-filter list
        else
          focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
        end
      elseif listActive == "laps" and st.lapsMod and st.lapsState then
        local ls = st.lapsState
        local tot = math.max(ls.histTotal or 0, ls.myLapCount or 0)
        local visRows = ls.histDrawnRows or 5
        if curB and curB.isHistRow and curB.rowPos >= visRows then
          if (ls.histScroll or 0) + visRows < tot then
            ls.histScrollDir = 1
            ls.histScroll = (ls.histScroll or 0) + 1
            st.lapsMod.ensureBase(ls, ls.histScroll, onLapsSeek)
            if not (ls.lapCache and ls.lapCache[ls.histScroll + visRows + 3]) then lastPollTick = 0 end
            uiDirty = true
          end
        elseif curB and curB.isHistRow and focusIdx < (ls.histRowLastBtn or #buttons) then
          focusIdx = focusIdx + 1
        elseif (ls.histRowFirstBtn or 0) > 0 then
          focusIdx = ls.histRowFirstBtn
        end
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
      end
    elseif tab == 8 and st.revSlot == nil and not wizMode then
      local tot = st.lapSummaryTotal or st.pilotTotal or 0
      if curB and curB.isRevMenuRow and curB.rowPos == 5 and (st.revScroll or 0) + 5 < tot then
        st.revScroll = (st.revScroll or 0) + 1
        lastPollTick = 0
        uiDirty = true
      elseif curB and curB.isRevMenuRow and focusIdx >= (st.revMenuLastBtn or #buttons) then
        -- clamp at bottom
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
      end
    elseif tab == 4 and (listActive == "track_gates" or listActive == "track_rules") and not wizMode then
      st.trackFollowFocus = nil
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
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
      if curB and curB.isSessRow and curB.rowPos == 1 and (wiz.scroll or 0) > 0 then
        wiz.scroll = (wiz.scroll or 0) - 1
        lastPollTick = 0
        uiDirty = true
      elseif curB and curB.isSessRow and focusIdx <= (wiz.rowFirstBtn or 1) then
        -- clamp at top of solo sessions list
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
    elseif tab == 1 and listActive == "run" and not wizMode then
      if curB and curB.isOvRow and curB.rowPos == 1 and (st.pilotScroll or 0) > 0 then
        st.pilotScroll = (st.pilotScroll or 0) - 1
        lastPollTick = 0
        uiDirty = true
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif tab == 2 and chanEditPilot == nil and listActive == "roster" and not wizMode then
      if curB and curB.isPilotChRow and curB.rowPos == 1 and (st.rosterScroll or 0) > 0 then
        st.rosterScroll = (st.rosterScroll or 0) - 1
        lastPollTick = 0
        uiDirty = true
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
      end
    elseif tab == 3 and not wizMode then
      if lapFilterSlot == nil then
        if curB and curB.isLapMenuRow and curB.rowPos == 1 and lapMenuScroll > 0 then
          lapMenuScroll = lapMenuScroll - 1
          lastPollTick = 0
          uiDirty = true
        elseif curB and curB.isLapMenuRow and focusIdx <= (st.lapMenuFirstBtn or 1) then
          -- clamp at top of solo pilot-filter list
        else
          focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
        end
      elseif listActive == "laps" and st.lapsMod and st.lapsState then
        local ls = st.lapsState
        if curB and curB.isHistRow and curB.rowPos <= 1 then
          if (ls.histScroll or 0) > 0 then
            ls.histScrollDir = -1
            ls.histScroll = (ls.histScroll or 0) - 1
            st.lapsMod.ensureBase(ls, ls.histScroll, onLapsSeek)
            if not (ls.lapCache and ls.lapCache[math.max(0, ls.histScroll - 4)]) then lastPollTick = 0 end
            uiDirty = true
          end
        elseif curB and curB.isHistRow and focusIdx > (ls.histRowFirstBtn or 1) then
          focusIdx = focusIdx - 1
        elseif (ls.histRowFirstBtn or 0) > 0 then
          focusIdx = ls.histRowFirstBtn
        end
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
      end
    elseif tab == 8 and st.revSlot == nil and not wizMode then
      if curB and curB.isRevMenuRow and curB.rowPos == 1 and (st.revScroll or 0) > 0 then
        st.revScroll = (st.revScroll or 0) - 1
        lastPollTick = 0
        uiDirty = true
      elseif curB and curB.isRevMenuRow and focusIdx <= (st.revMenuFirstBtn or 1) then
        -- clamp at top
      else
        focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
      end
    elseif tab == 4 and (listActive == "track_gates" or listActive == "track_rules") and not wizMode then
      st.trackFollowFocus = nil
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, true)
    else
      st.rssiKeepKey = nil
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
      if curB and curB.isDisabled then curB.touchOnly = true end
    end
  elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 3 and lapFilterSlot ~= nil and listActive == "laps" and st.lapsState then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        st.lapsState.deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
        uiDirty = true
      end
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
    st.cPurple  = rgb(192, 132, 252)
    C_TEXT2     = rgb(182, 192, 206)
    C_MUTED     = rgb(120, 122, 126)
    C_ACCENT    = rgb(212, 255, 58)
    C_ACC_INK   = rgb(8, 8, 10)
    C_ACC_BG    = rgb(38, 48, 22)
    C_ACC_BORD  = rgb(120, 150, 34)
    C_GOOD      = rgb(52, 211, 153)
    C_GOOD_BG   = rgb(18, 42, 34)
    C_GOOD_BORD = rgb(32, 118, 86)
    C_PAUSE     = rgb(165, 180, 252)
    C_PAUSE_BG  = rgb(28, 30, 52)
    C_PAUSE_BORD = rgb(78, 84, 148)
    C_WARN      = rgb(251, 191, 36)
    C_WARN_BG   = rgb(46, 35, 16)
    C_BAD       = rgb(248, 113, 113)
    C_BAD_BG    = rgb(48, 22, 26)
    C_BAD_BORD  = rgb(138, 52, 60)
    C_DIS_BG    = rgb(16, 16, 18)
    C_DIS_BORD  = rgb(32, 32, 35)
    C_DIS_TEXT  = rgb(72, 74, 78)
    C_SEM.revFg = rgb(125, 211, 252)
    C_SEM.revBg = rgb(18, 36, 48)
    C_SEM.revBd = rgb(42, 92, 128)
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
  lapFilterSlot = nil
  lapFilterName = ""
  lapMenuScroll = 0
  chanEditPilot = nil
  lapReturnPilot = nil
  rosterEditSlot = nil
  rosterEditSub = 1
  ruleEdit = nil
  st.resetRevRssiNav()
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
  if opts and opts.resetCaches then
    st.liveSeen = false
    st.rosterSeen = false
    st.lapSumSeen = false
    st.trackTimers = nil
    st.pilotCache = {}
    st.rosterCache = {}
    st.lapSummaryCache = {}
    st.pilotTotal = 0
    st.rosterTotal = 0
    st.lapSummaryTotal = 0
    st.totalLaps = 0
    st.totalLapsExact = nil
    if st.lapsMod and st.lapsState then st.lapsMod.reset(st.lapsState) end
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
  _P.logInit("PD")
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
  if event == 0 and wifiMgr.portalOpen and wifiMgr._qrWarm then _N.warmPortalQr(wifiMgr) end
  local toastOn = (toastMsg ~= "" and now < (toastUntil or 0))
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
      local sigLiveAnim = (tab == 6 and st.sig and (not st.sig.paused) and (not st.sig.dragMode) and st.sig.gateOnline and (st.sig.gateTimerId or 0) > 0 and not wizMode and not wifiMgr.open and not modal and not errModal and not isOfflineOverlayActive(now))
      if tab == 0 and st.running and not wizMode and not wifiMgr.open and not modal and not errModal and not isOfflineOverlayActive(now) then
        local curClk = fmtClockLive(now)
        if curClk ~= st._lastMenuClk then
          st._lastMenuClk = curClk
          if st._menuRunMono then st._menuRunMono.clock = curClk end
          if _P.getMenuStyle() == "carousel" and st._carouselPaint then
            if (st.carouselStart or 1) <= 3 then
              st._carouselPaint(focusIdx)
              lastDrawTick = now
            end
            return 0
          end
          uiDirty = true
        end
      end
      if tab == 1 and st.running and st.repaintRunClock and not wizMode and not wifiMgr.open and not modal and not errModal and not unpairConfirm and not st.clearAllConfirm and not isOfflineOverlayActive(now) then
        local curClk = fmtClockLive(now)
        if curClk ~= st._lastRunClk then
          st.repaintRunClock(curClk)
          lastDrawTick = now
        end
        return 0
      end
      if not uiDirty then
        local animPeriod = (sigLiveAnim and 8)
          or ((tab == 1 and st.running) and 50)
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
  end
  uiDirty = false
  lastDrawTick = now
  buttons = {}
  drawColorUI(now)
  if focusIdx > #buttons and #buttons > 0 then focusIdx = 1 end
  return 0
end

return { init = init, run = run, hitboxes = function() return buttons end }
