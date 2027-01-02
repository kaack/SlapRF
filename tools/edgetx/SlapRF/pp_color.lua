local _P, _N = ...
-- TNS|SlapRF: Practice - Pilot|TNE
-- SlapRF Practice Pilot Companion (Server Discovery, 3-Step Join Wizard, ELRS Phrase & Shared-Channel Arm Tracking)

local BP_ADDR    = 0xCE
local RADIO_ADDR = 0xEA
local CRSF_WRITE = 0x2D

local PAGE_BP_WIFI    = 0x0F
local PAGE_BP_LINK    = 0x10
local PAGE_PILOT_MAIN = 0x15
local PAGE_PILOT_HIST = 0x16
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
local CMD_PRAC_SPLIT       = 0x22
local CMD_PILOT_CLAIM      = 0x40
local CMD_PILOT_UNBIND     = 0x41
local CMD_PILOT_SYNC_VTX   = 0x43
local CMD_PILOT_CLAIM_CH   = 0x47
local CMD_PILOT_TOGGLE_PIT = 0x48
local CMD_PILOT_SCRATCH    = 0x49
local CMD_PILOT_DELETE_LAP = 0x4F
local CMD_PILOT_HIST_SEEK  = 0x50
local CMD_PILOT_CLEAR_LAPS = 0x51
local CMD_PILOT_CREATE     = 0x4A
local CMD_PILOT_JOIN_EVENT = 0x4E
local CMD_PILOT_SET_PHRASE = 0x4B
local CMD_PILOT_ARM_STATE  = 0x4C

local BAND_CHARS = { [1]="R", [2]="F", [3]="E", [4]="A", [5]="I", [6]="B" }
local FREQ_TABLE = {
  [1] = { 5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917 },
  [2] = { 5740, 5760, 5780, 5800, 5820, 5840, 5860, 5880 },
  [3] = { 5705, 5685, 5665, 5645, 5885, 5905, 5925, 5945 },
  [4] = { 5865, 5845, 5825, 5805, 5785, 5765, 5745, 5725 },
  [5] = { 5362, 5399, 5436, 5473, 5510, 5547, 5584, 5621 },
  [6] = { 5733, 5752, 5771, 5790, 5809, 5828, 5847, 5866 },
}
local IS_COLOR = (lcd.RGB ~= nil and LCD_W >= 320)

local MONO_CHARSET = "abcdefghijklmnopqrstuvwxyz0123456789-_!@#$%&*+=?."

local tab = 0 -- 0=LANDING MENU, 1=MY LAPS, 2=CHANNELS, 3=HISTORY, 4=PROFILE
local unifiedMode = false
local canDirect = false
local switchViewReq = nil
local navStack = {}
local focusIdx = IS_COLOR and 0 or 1
local listActive = nil
local listEnterFocus = false
local listRefocus = nil

local modal = nil
local errModal = nil
local unpairConfirm = false
local lastErrSeq = 0

local claimMode = false
local claimOffset = 0

-- 3-Step Onboarding Wizard & In-Radio Wi-Fi Manager state:
--   wizMode: true while guiding pilot through Step 1 (Profile), Step 2 (ELRS Phrase), Step 3 (Channel)
--   kbMode:  nil | "callsign" | "phrase" | "wifi_pass" | "wifi_ssid" | "wifi_manual_pass"
local wizMode = false
local wizStep = 1
local onboardingChecked = false
local pendingStepAfterClaim = 0
local kbMode = nil
local kbText = ""
local kbLayer = 2 -- 1=abc, 2=ABC, 3=#+=
local monoCharIdx = 1

local bootTick = 0
local hasEverConnected = false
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
local bpSavedCount = 0
local wasOfflineOverlay = false
local lastVtxSeq = -1
local lastArmedState = false
local collisionWarnTick = 0

local wifiMgr = {
  open = false,
  offset = 0,
  total = 0,
  savedCount = 0,
  scanning = false,
  savedView = false,
  connecting = false,
  serverKnown = false,
  autoClose = false,
  joinPhase = 0,
  joinSsid = "",
  connectedUntilTick = 0,
  pollAlt = 0,
  selIdx = 0,
  selSsid = "",
  rows = {
    { present=false, secured=false, saved=false, connected=false, connecting=false, rssi=0, ssid="" },
    { present=false, secured=false, saved=false, connected=false, connecting=false, rssi=0, ssid="" },
  },
}
local SPLASH_TICKS = 130
local splashDone = false
local bpTxRetry = nil

local me = {
  slot = 0,
  name = "PILOT",
  ch = "PIT",
  freq = 0,
  sessRunning = false,
  onTrack = false,
  isNewPb = false,
  inSess = false,
  hasElrs = false,
  chShared = false,
  activeOnRf = false,
  otherArmed = false,
  identityConfirmed = false,
  sessConfirmed = false,
  hasActivePrac = false,
  pracRunning = false,
  pracPaused = false,
  uidBound = false,
  sessName = "",
  sessPilotCount = 0,
  sessPackNum = 1,
  sessTotalLaps = 0,
  ackSeq = 0,
  packNum = 1,
  laps = 0,
  lastCs = 0,
  pbCs = 0,
  best3Cs = 0,
  viewBand = nil,
  bandModal = false,
  rbSlots = {
    { band=1, ch=1, st=0, who="", whoFull="", youArm=false, othArm=false },
    { band=1, ch=2, st=0, who="", whoFull="", youArm=false, othArm=false },
    { band=1, ch=3, st=0, who="", whoFull="", youArm=false, othArm=false },
    { band=1, ch=4, st=0, who="", whoFull="", youArm=false, othArm=false },
    { band=1, ch=5, st=0, who="", whoFull="", youArm=false, othArm=false },
    { band=1, ch=6, st=0, who="", whoFull="", youArm=false, othArm=false },
    { band=1, ch=7, st=0, who="", whoFull="", youArm=false, othArm=false },
    { band=1, ch=8, st=0, who="", whoFull="", youArm=false, othArm=false },
  },
  myLapCount = 0,
  histTotal = 0,
  histScroll = 0,
  histBase = -1,
  histSectorCount = 0,
  pbLapIdx = 4095,
  lapCache = {},
  splitCache = {},
  selLap = nil,
  myLaps = {
    { idLo=0, idHi=0, num=0, scratched=false, pb=false, cs=0 },
    { idLo=0, idHi=0, num=0, scratched=false, pb=false, cs=0 },
    { idLo=0, idHi=0, num=0, scratched=false, pb=false, cs=0 },
    { idLo=0, idHi=0, num=0, scratched=false, pb=false, cs=0 },
    { idLo=0, idHi=0, num=0, scratched=false, pb=false, cs=0 },
    { idLo=0, idHi=0, num=0, scratched=false, pb=false, cs=0 },
    { idLo=0, idHi=0, num=0, scratched=false, pb=false, cs=0 },
    { idLo=0, idHi=0, num=0, scratched=false, pb=false, cs=0 },
  },
  leaderCount = 0,
  myLeaderRow = 0,
  leaders = {
    { name="---", pbCs=0 }, { name="---", pbCs=0 }, { name="---", pbCs=0 }, { name="---", pbCs=0 },
  },
  claimCount = 0,
  claimTotal = 0,
  claimSessName = "PRACTICE",
  claimList = {
    { slot=0, ch="--", name="---", hasElrs=false },
    { slot=0, ch="--", name="---", hasElrs=false },
    { slot=0, ch="--", name="---", hasElrs=false },
    { slot=0, ch="--", name="---", hasElrs=false },
    { slot=0, ch="--", name="---", hasElrs=false },
    { slot=0, ch="--", name="---", hasElrs=false },
  },
}

local nextSeq = 1
local txRetry = nil
local lastPollTick = 0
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
local FH_DBL = 36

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

local function isQuadArmed(rawSwitch)
  if getValue and (tonumber(getValue("sim_unlock")) or 0) > 150 then return false end
  if not rawSwitch and me and me.simFlying then return true end
  local v = getValue("ch5")
  return type(v) == "number" and v > 150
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

local savedMenuFocus = 1
local function clearChannelSlots()
  for i = 1, 8 do
    local sl = me.rbSlots[i]
    if sl.st == 0 then
      sl.whoFull = ""
    end
  end
end

local function setViewBand(b)
  local nb = (_P.VTX_BAND_BY_ID[b] and b) or 1
  if me.viewBand ~= nb then
    me.viewBand = nb
    clearChannelSlots()
  end
  me.chNamePhase = 2
  me.chWarmLeft = 3
  me.bandModal = false
  focusIdx = 0
  lastPollTick = 0
  uiDirty = true
end

local function navTo(nextTab, replace)
  if nextTab ~= tab then
    if tab == 0 and focusIdx > 0 then savedMenuFocus = focusIdx end
    if nextTab == 0 then
      navStack = {}
    elseif not replace then
      navStack[#navStack + 1] = { tab = tab, focus = focusIdx }
    end
    tab = nextTab
    if nextTab == 2 then
      if not me.viewBand then
        me.viewBand = _P.vtxBandFromCh(me.ch)
      end
      me.chNamePhase = 2
      me.chWarmLeft = 3
    end
    listActive = (nextTab == 3) and "laps" or nil
    listEnterFocus = (nextTab == 3)
    focusIdx = IS_COLOR and 0 or 1
    lastPollTick = 0
  end
end

local function goBack()
  local prev = table.remove(navStack)
  tab = prev and prev.tab or 0
  listActive = nil
  if tab == 0 then
    focusIdx = (savedMenuFocus and savedMenuFocus > 0) and savedMenuFocus or (IS_COLOR and 0 or 1)
  else
    focusIdx = (prev and prev.focus and prev.focus > 0) and prev.focus or (IS_COLOR and 0 or 1)
  end
  lastPollTick = 0
end

local function openWizard(step)
  wizMode = true
  wizStep = step or 1
  kbMode = nil
  focusIdx = IS_COLOR and 0 or 1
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
  monoCharIdx = 1
  focusIdx = IS_COLOR and 0 or 1
  uiDirty = true
end

local function sendBpCmd(cmd, a0, a1, label, extraStr, onAckFn, silentTone)
  local now = getTime()
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  local ok = false
  if crossfireTelemetryPush then
    local pkt = { BP_ADDR, RADIO_ADDR, 0x53, 0x12, seq, cmd, a0 or 0, a1 or 0 }
    if extraStr and #extraStr > 0 then
      local lim = math.min(#extraStr, 48)
      for i = 1, lim do pkt[#pkt + 1] = string.byte(extraStr, i) end
    end
    ok = (crossfireTelemetryPush(CRSF_WRITE, pkt) ~= false)
    if ok then wifiMgr.lastPushTick = now end
  end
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

local function activePageId()
  if claimMode or (wizMode and wizStep == 1) then return PAGE_CLAIM_UID end
  if not me.identityConfirmed or not me.sessConfirmed then return PAGE_PILOT_MAIN end
  if pendingStepAfterClaim > 0 then return PAGE_PILOT_MAIN end
  if not wizMode and tab == 3 then return PAGE_PILOT_HIST end
  return PAGE_PILOT_MAIN
end

local function nextClaimPollOffset()
  local sc = me.claimScroll or 0
  local tot = me.claimTotal or 0
  local cache = me.claimCache
  if not cache then
    me.claimCache = {}
    return sc
  end
  -- 1. Priority: ensure all 5 currently visible rows are cached
  for i = sc, math.min(math.max(tot - 1, sc), sc + 4) do
    if not cache[i] then return math.floor(i / 5) * 5 end
  end
  -- 2. Prefetch 1 page ahead for instant downward jog-wheel scroll
  if sc + 5 < tot then
    local ahead = math.floor((sc + 5) / 5) * 5
    if not cache[ahead] then return ahead end
  end
  -- 3. Prefetch 1 page behind for instant upward jog-wheel scroll
  if sc > 0 then
    local behind = math.max(0, math.floor((sc - 1) / 5) * 5)
    if not cache[behind] then return behind end
  end
  return math.floor(sc / 5) * 5
end

local function trimLapCache(center)
  local c = center or 0
  if me.lapCache then
    for k in pairs(me.lapCache) do
      if math.abs(k - c) > 30 then me.lapCache[k] = nil end
    end
  end
  if me.splitCache then
    for k in pairs(me.splitCache) do
      if math.abs(k - c) > 30 then me.splitCache[k] = nil end
    end
  end
end

local pushCRSF

local function seekHistBase(newBase, visSc)
  local nb = math.max(0, math.min(2047, math.floor(newBase or 0)))
  if nb == (me.histPendingBase or me.histBase or -1) then return end
  -- Center the 8-lap immediate reply with 2 rows above visSc + all 5 visible rows + 1 below
  local relVis = math.max(0, math.min(23, math.floor((visSc or nb) - nb) - 2))
  local a0 = nb % 256
  local a1 = math.floor(nb / 256) + relVis * 8
  me.histPendingBase = nb
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  me.histSeekSeq = seq
  local ok = pushCRSF(seq, CMD_PILOT_HIST_SEEK, a0, a1)
  txRetry = {
    seq = seq, cmd = CMD_PILOT_HIST_SEEK, a0 = a0, a1 = a1, label = "",
    left = 5, busyLeft = 30,
    nextTick = ok and (getTime() + 18) or (getTime() + 2),
  }
  lastPollTick = getTime()
end

local function ensureHistBase(sc)
  local tot = me.histTotal or 0
  local curBase = me.histPendingBase or me.histBase
  -- Always sync server radioHistBaseByID on first entry / reload / reconnect (histBase == -1)
  if curBase == nil or curBase < 0 then
    local nb = (tot <= 30) and 0 or math.max(0, math.min(math.max(0, tot - 30), sc - 12))
    seekHistBase(nb, sc)
    return
  end
  if tot <= 30 then
    if curBase ~= 0 then seekHistBase(0, sc) end
    return
  end
  local base = curBase
  local needUp = base > 0 and sc < (base + 10)
  local needDown = (base + 30) < tot and (sc + 14) > (base + 30)
  if needUp or needDown then
    local nb = math.max(0, math.min(math.max(0, tot - 30), sc - 12))
    if math.abs(nb - base) >= 6 or sc < base or (sc + 5) > (base + 30) then
      seekHistBase(nb, sc)
    end
  end
end

local function nextHistPollOffset()
  local sc = math.max(0, me.histScroll or 0)
  local tot = me.histTotal or 0
  ensureHistBase(sc)
  if me.histPendingBase ~= nil then
    me.histNeedVis = true
    me.histPrefetching = true
    return 0x80
  end
  local base = me.histBase or 0
  local lc = me.lapCache or {}
  local spc = me.splitCache or {}
  me.histNeedVis = false
  me.histPrefetching = false
  local winEnd = math.min(math.max(0, tot - 1), base + 30)
  -- 1. Priority: ensure all 5 visible lap rows are cached
  local visEnd = math.min(winEnd, sc + 4)
  for i = math.max(base, sc), visEnd do
    if not lc[i] then
      me.histNeedVis = true
      me.histPrefetching = true
      local reqIdx = (i == sc and lc[sc + 1]) and math.max(base, i - 7) or i
      return 0x80 + math.max(0, math.min(30, reqIdx - base))
    end
  end
  -- 2. Priority: 1-chunk direction-aware lap lookahead so fast scrolling never hits "..."
  local dir = me.histScrollDir or 1
  if dir < 0 then
    local bStart = math.max(base, sc - 8)
    for i = sc - 1, bStart, -1 do
      if i >= base and not lc[i] then
        me.histNeedVis = true
        me.histPrefetching = true
        return 0x80 + math.max(0, math.min(30, math.max(base, i - 7) - base))
      end
    end
  else
    local aEnd = math.min(winEnd, sc + 12)
    for i = math.max(base, sc + 5), aEnd do
      if not lc[i] then
        me.histNeedVis = true
        me.histPrefetching = true
        return 0x80 + math.min(30, i - base)
      end
    end
  end
  -- 3. Priority: ensure all 5 visible split rows are cached
  for i = math.max(base, sc), visEnd do
    if not spc[i] then
      me.histNeedVis = true
      me.histPrefetching = true
      return 1 + math.max(0, math.min(30, i - base))
    end
  end
  -- 4. Hole-free preload: scan up to 16 laps ahead and 12 behind inside [base, winEnd]
  local aheadEnd = math.min(winEnd, sc + 16)
  for i = math.max(base, sc + 5), aheadEnd do
    if not lc[i] then
      me.histPrefetching = true
      return 0x80 + math.min(30, i - base)
    end
  end
  local behindStart = math.max(base, sc - 12)
  for i = sc - 1, behindStart, -1 do
    if i >= base and not lc[i] then
      me.histPrefetching = true
      return 0x80 + math.max(0, math.min(30, math.max(base, i - 7) - base))
    end
  end
  for i = math.max(base, sc + 5), aheadEnd do
    if not spc[i] then
      me.histPrefetching = true
      return 1 + math.min(30, i - base)
    end
  end
  for i = sc - 1, behindStart, -1 do
    if i >= base and not spc[i] then
      me.histPrefetching = true
      return 1 + math.max(0, math.min(30, math.max(base, i - 4) - base))
    end
  end
  -- 4. Cache is warm: alternate live refresh of visible laps & splits
  local relSc = math.max(0, math.min(30, sc - base))
  me.histSplitAlt = 1 - (me.histSplitAlt or 0)
  if me.histSplitAlt == 1 then
    return 1 + relSc
  end
  return 0x80 + relSc
end

local function activeBaseOffset()
  if claimMode or (wizMode and wizStep == 1) then return nextClaimPollOffset() end
  if not me.identityConfirmed or not me.sessConfirmed then return 3 end
  if pendingStepAfterClaim > 0 then return 0 end
  if not wizMode and not claimMode and (tab == 0 or tab == 1) then return 4 end
  if not wizMode and not claimMode and tab == 3 then return nextHistPollOffset() end
  if not wizMode and not claimMode and tab == 4 then return 2 end
  if (wizMode and wizStep == 3) or (not wizMode and not claimMode and tab == 2) then
    local ph = ((me.chNamePhase or 2) + 1) % 3
    me.chNamePhase = ph
    if (me.chWarmLeft or 0) > 0 then me.chWarmLeft = me.chWarmLeft - 1 end
    local vb = me.viewBand or 1
    if ph == 0 then
      return 0x80 + bit32.lshift(bit32.band(vb, 0x07), 1)
    end
    return 0x90 + bit32.lshift(bit32.band(vb, 0x07), 1) + (ph - 1)
  end
  return 0
end

pushCRSF = function(seq, cmd, a0, a1, extraStr)
  if not crossfireTelemetryPush then return false end
  local nowT = getTime()
  if seq == 0 and cmd == 0x01 and wifiMgr.lastPushTick == nowT then return false end
  local pkt = { BP_ADDR, RADIO_ADDR, 0x53, 0x12, seq, cmd, a0 or 0, a1 or 0 }
  if extraStr and #extraStr > 0 then
    local lim = math.min(#extraStr, 48)
    for i = 1, lim do
      pkt[#pkt + 1] = string.byte(extraStr, i)
    end
  end
  local ok = crossfireTelemetryPush(CRSF_WRITE, pkt)
  if ok ~= false then wifiMgr.lastPushTick = nowT end
  return ok ~= false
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
    nextTick = ok and (now + 32) or (now + 2),
  }
  lastPollTick = now
  if label and label ~= "" then
    setToast(label, 130)
  end
  if playTone then playTone(1240, 40, 0) end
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
  return "PIT"
end

local function optimisticSetChannel(newBand, newCh, isShare)
  for i = 1, 8 do
    local sl = me.rbSlots[i]
    if sl then
      if sl.st == 1 then sl.st = 0; sl.who = ""; sl.whoFull = ""
      elseif sl.st == 3 then sl.st = 2 end
    end
  end
  if not newCh or newCh == 0 then
    me.onTrack = false
    me.ch = "PIT"
    me.freq = 0
  else
    me.onTrack = true
    me.ch = _P.vtxBandInfo(newBand).prefix .. tostring(newCh)
    me.freq = _P.vtxFreq(newBand, newCh)
    for i = 1, 8 do
      local sl = me.rbSlots[i]
      if sl and sl.band == newBand and sl.ch == newCh then
        sl.st = isShare and 3 or 1
        break
      end
    end
  end
  me.chNameAlt = 1
  uiDirty = true
end

local function handleAck(ack)
  if ack ~= 0 then
    if ack ~= me.ackSeq then
      me.ackSeq = ack
    end
    if txRetry and txRetry.seq == ack then
      if txRetry.cmd == CMD_PILOT_HIST_SEEK and me.histPendingBase ~= nil then
        me.histBase = me.histPendingBase
        me.histPendingBase = nil
        lastPollTick = 0
      end
      txRetry = nil
      if (wizMode and wizStep == 3) or (not wizMode and not claimMode and tab == 2) then
        me.chNamePhase = 2
        me.chWarmLeft = 3
        lastPollTick = 0
      end
    end
    if not txRetry and nextSeq == ack then
      nextSeq = (ack % 250) + 1
    end
  end
end

local function parseMainPage(d)
  if #d < 56 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  if not me.claimFromSignIn then claimMode = false end

  -- Companion sub-page 0xFD: Practice Session Info for Step 1 Confirm Practice
  if (d[6] or 0) == 0xFD then
    local fl = d[5] or 0
    me.hasActivePrac = bit32.btest(fl, 0x01)
    me.pracRunning   = bit32.btest(fl, 0x02)
    me.pracPaused    = bit32.btest(fl, 0x04)
    me.uidBound      = bit32.btest(fl, 0x10)
    handleAck(d[7] or 0)
    me.sessPilotCount = d[8] or 0
    me.sessPackNum    = math.max(1, d[9] or 1)
    me.sessTotalLaps  = (d[10] or 0) + (d[11] or 0) * 256
    local sn = readAscii(d, 12, 24)
    me.sessName = (sn ~= "---") and sn or ""
    local bn = readAscii(d, 36, 16)
    me.boundName = (bn ~= "---") and bn or ""
    if not me.identityConfirmed and not me.uidBound and not me.switchingPilot then
      claimMode = true
      wizMode = true
      wizStep = 1
      me.claimCache = {}
      me.claimScroll = 0
      claimOffset = 0
      focusIdx = 0
      lastPollTick = 0
    end
    return
  end

  -- Companion sub-page 0xFE: Pilot Profile with exact hashed 6-byte ELRS UIDs
  if (d[6] or 0) == 0xFE then
    local fl = d[5] or 0
    handleAck(d[7] or 0)
    me.authOn = bit32.btest(fl, 0x08)
    local nm = readAscii(d, 10, 16)
    if nm ~= "---" then me.name = nm end
    if bit32.btest(fl, 0x01) then
      me.elrsGogglesUid = string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[26] or 0, d[27] or 0, d[28] or 0, d[29] or 0, d[30] or 0, d[31] or 0)
      me.hasElrs = true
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

  -- Companion sub-page 0xFC: 4x12 full 12-char channel owner callsigns per half (Color Pick Channel cards)
  if (d[6] or 0) == 0xFC then
    handleAck(d[7] or 0)
    local rawBand = d[8] or 0
    local respBand = bit32.band(rawBand, 0x7F)
    local half = bit32.btest(rawBand, 0x80) and 1 or 0
    if respBand == 0 or respBand == (me.viewBand or 1) then
      local baseSlot = half * 4
      for i = 1, 4 do
        local sl = me.rbSlots[baseSlot + i]
        if sl then
          local full = readAscii(d, 9 + (i - 1) * 12, 12)
          sl.whoFull = (full ~= "---") and full or ""
        end
      end
    end
    return
  end

  -- Companion sub-page 0xFF: 8x6 full channel owner callsigns for Pick Channel cards
  if (d[6] or 0) == 0xFF then
    handleAck(d[7] or 0)
    local respBand = d[8] or 0
    if respBand == 0 or respBand == (me.viewBand or 1) then
      for ch = 1, 8 do
        me.rbSlots[ch].whoFull = readAscii(d, 9 + (ch - 1) * 6, 6)
      end
    end
    return
  end

  local fl = d[5] or 0
  me.sessRunning = bit32.btest(fl, 0x01)
  me.onTrack     = bit32.btest(fl, 0x02)
  me.isNewPb     = bit32.btest(fl, 0x04)
  me.inSess      = bit32.btest(fl, 0x08)
  me.hasElrs     = bit32.btest(fl, 0x10)
  me.chShared    = bit32.btest(fl, 0x20)
  me.activeOnRf  = bit32.btest(fl, 0x40)
  me.otherArmed  = bit32.btest(fl, 0x80)

  me.slot = d[6] or 0
  local rawBc = d[7] or 0
  me.simFlying = bit32.btest(rawBc, 0x80)
  me.ch = me.onTrack and decodeCh(rawBc) or "PIT"
  local bIdx = bit32.band(bit32.rshift(rawBc, 4), 0x07)
  local cIdx = me.onTrack and bit32.band(rawBc, 0x0F) or 0
  me.freq = (FREQ_TABLE[bIdx] and FREQ_TABLE[bIdx][cIdx]) or 0
  local vSeq = d[8] or 0
  if lastVtxSeq >= 0 and vSeq ~= lastVtxSeq and me.ch ~= "PIT" then
    setToast("VTX Synced -> " .. me.ch, 170)
  end
  lastVtxSeq = vSeq
  handleAck(d[9] or 0)
  me.packNum = d[10] or 1
  local shortNm = readAscii(d, 11, 7)
  if (d[25] or 0) == 0xFD then
    local fullNm = readAscii(d, 42, 14)
    if fullNm ~= "" and fullNm ~= "---" then
      me.name = fullNm
      me.boundName = fullNm
    elseif shortNm ~= "" and shortNm ~= "---" then
      me.name = shortNm
    end
  elseif shortNm ~= "" and shortNm ~= "---" then
    if not me.name or me.name == "" or me.name == "---" or string.sub(me.name, 1, #shortNm) ~= shortNm then
      me.name = shortNm
    end
  end
  me.laps = d[18] or 0
  me.lastCs = (d[19] or 0) + (d[20] or 0) * 256
  me.pbCs = (d[21] or 0) + (d[22] or 0) * 256
  me.best3Cs = (d[23] or 0) + (d[24] or 0) * 256
  local finalLaps = me.laps
  if (d[25] or 0) == 0xFD then
    local laps16 = (d[40] or 0) + (d[41] or 0) * 256
    if laps16 > 0 or finalLaps == 0 then finalLaps = laps16 end
  end
  local crossCnt = ((d[25] or 0) == 0xFD) and (d[56] or 0) or nil
  local lapAnnounced = false
  if me.lastAnnouncedLaps == nil or finalLaps == 0 then
    me.lastAnnouncedLaps = finalLaps
  elseif finalLaps ~= me.lastAnnouncedLaps then
    me.lastAnnouncedLaps = finalLaps
    if tab == 1 and me.sessConfirmed and not claimMode and me.lastCs > 0 then
      _P.announceLap(me.lastCs, me.pbCs, finalLaps)
      lapAnnounced = true
    end
  end
  if crossCnt ~= nil then
    if me.lastCrossCount == nil or crossCnt == 0 then
      me.lastCrossCount = crossCnt
    elseif crossCnt ~= me.lastCrossCount then
      me.lastCrossCount = crossCnt
      if (not lapAnnounced) and tab == 1 and me.sessConfirmed and not claimMode then
        _P.beepCrossing()
      end
    end
  end

  if (d[25] or 0) == 0xFD then
    me.avgCs = (d[26] or 0) + (d[27] or 0) * 256
    local laps16 = (d[40] or 0) + (d[41] or 0) * 256
    if laps16 > 0 or me.laps == 0 then me.laps = laps16 end
    me.recent3 = {}
    for k = 0, 2 do
      local base = 28 + k * 4
      local lNum = (d[base] or 0) + (d[base + 1] or 0) * 256
      local lCs  = (d[base + 2] or 0) + (d[base + 3] or 0) * 256
      if lNum > 0 and lCs > 0 then
        me.recent3[#me.recent3 + 1] = { num = lNum, cs = lCs }
      end
    end
  else
    local respBand = bit32.band(bit32.rshift(d[25] or 0, 3), 0x07)
    if respBand == 0 or respBand == (me.viewBand or 1) then
      for i = 1, 8 do
        local base = 25 + (i - 1) * 4
        local rawSt = d[base] or 0
        local sl = me.rbSlots[i]
        sl.st = bit32.band(rawSt, 0x07)
        sl.youArm = bit32.btest(rawSt, 0x40)
        sl.othArm = bit32.btest(rawSt, 0x80)
        if respBand > 0 then
          local bc = d[base + 1] or 0
          local nBand = bit32.band(bit32.rshift(bc, 4), 0x07)
          local nCh = bit32.band(bc, 0x0F)
          if sl.band ~= nBand or sl.ch ~= nCh or sl.st == 0 then
            sl.whoFull = ""
          end
          sl.band = nBand
          sl.ch = nCh
          sl.who = readAscii(d, base + 2, 2)
        else
          sl.band = 1
          sl.ch = i
          sl.who = readAscii(d, base + 1, 3)
        end
      end
    end
  end

  if pendingStepAfterClaim > 0 then
    wizMode = true
    wizStep = pendingStepAfterClaim
    pendingStepAfterClaim = 0
    kbMode = nil
    focusIdx = IS_COLOR and 0 or 1
  elseif not onboardingChecked then
    onboardingChecked = true
    -- Auto-guide newly arrived pilots who haven't joined this Practice session or picked a channel yet!
    if not me.inSess or (me.ch == "PIT" and me.laps == 0) then
      wizMode = true
      wizStep = 3
      kbMode = nil
      focusIdx = IS_COLOR and 0 or 1
    end
  end
end

local function parseHistPage(d)
  if #d < 56 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  if not me.claimFromSignIn then claimMode = false end
  local cb = d[5] or 0
  handleAck(d[6] or 0)
  if cb == 0xFE then
    local rawMeta = d[7] or 0
    me.histSectorCount = math.min(4, bit32.band(rawMeta, 0x07))
    local pbHi = bit32.rshift(rawMeta, 4)
    local respRel = d[8] or 0
    local absStart = (me.histBase or 0) + respRel
    if not me.histPendingBase and (me.histBase or -1) >= 0 then
      if not me.splitCache then me.splitCache = {} end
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
        me.splitCache[absStart + row] = rSp
      end
      trimLapCache(me.histScroll or 0)
    end
    local pbCs = (d[49] or 0) + (d[50] or 0) * 256
    if pbCs > 0 then me.pbCs = pbCs end
    me.pbLapIdx = (d[51] or 255) + pbHi * 256
    return
  end
  if bit32.btest(cb, 0x80) then
    local cnt = math.min(8, bit32.band(cb, 0x0F))
    local newTot = (d[7] or cnt) + bit32.band(bit32.rshift(cb, 4), 0x07) * 256
    local respRel = d[8] or 0
    local delta = newTot - (me.histTotal or 0)
    if delta > 0 and delta <= 5 and (me.histTotal or 0) > 0 then
      local nL, nS = {}, {}
      for k, v in pairs(me.lapCache or {}) do nL[k + delta] = v end
      for k, v in pairs(me.splitCache or {}) do nS[k + delta] = v end
      me.lapCache, me.splitCache = nL, nS
      if (me.histScroll or 0) > 0 then
        me.histScroll = math.min(math.max(0, newTot - 1), me.histScroll + delta)
      end
    elseif delta ~= 0 then
      me.lapCache = {}
      me.splitCache = {}
    end
    me.myLapCount = cnt
    me.histTotal = newTot
    if me.histPendingBase or (me.histBase or -1) < 0 then return end
    local absStart = (me.histBase or 0) + respRel
    if not me.lapCache then me.lapCache = {} end
    for i = 1, cnt do
      local base = 9 + (i - 1) * 6
      local r = me.myLaps[i]
      if not r then r = {}; me.myLaps[i] = r end
      local idLo = d[base] or 0
      local idHi = d[base + 1] or 0
      local lf = d[base + 3] or 0
      local num = (d[base + 2] or 0) + bit32.rshift(lf, 2) * 256
      local scr = bit32.btest(lf, 0x01)
      local pb = bit32.btest(lf, 0x02)
      local cs = (d[base + 4] or 0) + (d[base + 5] or 0) * 256
      r.idLo = idLo; r.idHi = idHi; r.num = num; r.scratched = scr; r.pb = pb; r.cs = cs
      me.lapCache[absStart + i - 1] = { idLo = idLo, idHi = idHi, num = num, scratched = scr, pb = pb, cs = cs }
    end
    trimLapCache(me.histScroll or 0)
    return
  end
  me.myLapCount = bit32.band(cb, 0x03)
  me.histTotal = me.myLapCount
  me.leaderCount = bit32.band(bit32.rshift(cb, 2), 0x07)
  me.myLeaderRow = bit32.band(bit32.rshift(cb, 5), 0x07)
  for i = 1, 3 do
    local base = 7 + (i - 1) * 6
    local r = me.myLaps[i]
    r.idLo = d[base] or 0
    r.idHi = d[base + 1] or 0
    r.num = d[base + 2] or 0
    local lf = d[base + 3] or 0
    r.scratched = bit32.btest(lf, 0x01)
    r.pb = bit32.btest(lf, 0x02)
    r.cs = (d[base + 4] or 0) + (d[base + 5] or 0) * 256
  end
  for i = 1, 4 do
    local base = 25 + (i - 1) * 8
    me.leaders[i].name = readAscii(d, base, 6)
    me.leaders[i].pbCs = (d[base + 6] or 0) + (d[base + 7] or 0) * 256
  end
end

local function parseClaimPage(d)
  if #d < 55 then return end
  hasEverConnected = true
  lastServerTick = getTime()
  onboardingChecked = true
  if me.sessConfirmed and not wizMode then
    claimMode = true
    wizMode = true
    wizStep = 1
  end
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
    if bpWifiState == 1 and bit32.btest(bpFlags, 0x01) then
      wifiMgr.serverKnown = true
    end
    bpSavedCount = d[13] or 0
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
      _P.logEvent("PP", "WIFI_FAIL ssid=" .. failSsid .. " st=" .. tostring(bpWifiState))
      showErrorModal("CONNECTION FAILED", "Could not join " .. clipStr(failSsid, 14) .. " - check password", 2)
    elseif bpWifiState == 1 and (now - (wifiMgr.joinStartTick or 0)) >= 120 then
      wifiMgr.joinPhase = 2
      wifiMgr.connectedUntilTick = now + 600
      _P.logEvent("PP", "WIFI_OK ssid=" .. tostring(bpSsid) .. " ip=" .. tostring(bpIp))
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
  bpSavedCount = wifiMgr.savedCount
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
      if d[4] == PAGE_PILOT_MAIN then parseMainPage(d)
      elseif d[4] == PAGE_PILOT_HIST then parseHistPage(d)
      elseif d[4] == PAGE_CLAIM_UID then parseClaimPage(d)
      elseif d[4] == PAGE_ERROR then parseErrorPage(d)
      elseif d[4] == _P.PAGE_ADMIN_NOTICE then
        hasEverConnected = true; lastServerTick = now
        _P.handleAdminNotice(d, {
          readAscii = readAscii, onAck = handleAck,
          sendAck = function(cmd, a0) pushCRSF(0, cmd, a0, 0) end,
          onToast = setToast, onModal = showErrorModal,
          onLogout = function(m)
            me.identityConfirmed = false; me.sessConfirmed = false; tab = 0; wizMode = false; focusIdx = 0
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
      _P.logEvent("PP", "LINK_LOST bpSt=" .. tostring(bpWifiState) .. " ip=" .. tostring(bpIp))
      if playTone then playTone(300, 160, 0) end
    else
      focusIdx = IS_COLOR and 0 or 1
      _P.logEvent("PP", "LINK_OK ip=" .. tostring(bpIp))
      setToast("Reconnected to SlapRF", 130)
      if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate caches after reconnect/server restart.
      me.claimCache = {}
      me.lapCache = {}
      me.splitCache = {}
      me.histBase = -1
      me.histPendingBase = nil
      lastPollTick = 0
    end
  end

  -- Instant CH5 Arm / Disarm push for shared-channel Practice lap attribution & collision warning!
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
  local armedNow = isQuadArmed()
  if armedNow and me.otherArmed and (now - collisionWarnTick) >= 180 then
    collisionWarnTick = now
    uiDirty = true
    if playTone then playTone(440, 150, 0) end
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
      if wasStartup then me.identityConfirmed = false; me.sessConfirmed = false end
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
  local inHistTab = (not wizMode and not claimMode and tab == 3)
  local histVis = (inHistTab and me.histNeedVis)
  local histWarm = (inHistTab and me.histPrefetching)
  local inChTab = (wizMode and wizStep == 3) or (not wizMode and not claimMode and tab == 2)
  local chWarm = false
  if inChTab then
    if (me.chWarmLeft or 0) > 0 then
      chWarm = true
    else
      for i = 1, 8 do
        local sl = me.rbSlots[i]
        if sl and (sl.st == 2 or sl.st == 3 or sl.st == 4) and (not sl.whoFull or sl.whoFull == "") then
          chWarm = true
          break
        end
      end
    end
  end
  local flyingLive = (tab == 1 and me.sessConfirmed and not claimMode and _P.getLapAudioMode() > 0 and (me.sessRunning or isQuadArmed()))
  local pollPeriod = kbMode and 90 or ((histVis or chWarm) and 2 or (histWarm and 4 or (fastScan and 35 or (flyingLive and 12 or 40))))
  if (now - lastPollTick) >= pollPeriod and wifiMgr.lastPushTick ~= now then
    lastPollTick = now
    if fastScan then
      wifiMgr.offAlt = 1 - (wifiMgr.offAlt or 0)
      if wifiMgr.offAlt == 1 then
        pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
        return
      end
    end
    local poff = composePollOffset(activeBaseOffset(), now, fastScan)
    pushCRSF(0, CMD_POLL, activePageId(), poff)
  end
end

local function fmtCs(cs)
  if not cs or cs <= 0 then return "--" end
  return string.format("%.2fs", cs / 100.0)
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
  elseif kbMode == "callsign" then
    if trimmed == "" then
      showErrorModal("EMPTY CALLSIGN", "Type at least 1 character", 1)
      return
    end
    local fromSignIn = me.claimFromSignIn
    claimMode = false
    wizMode = false
    me.claimFromSignIn = false
    pendingStepAfterClaim = 0
    me.boundName = clipStr(trimmed, 16)
    me.uidBound = true
    me.identityConfirmed = not fromSignIn
    if me.switchingPilot then
      me.switchingPilot = false
      tab = 0
      kbMode = nil
      sendCmd(CMD_PILOT_CREATE, 0, 1, "Created " .. trimmed, trimmed)
    else
      kbMode = nil
      focusIdx = 0
      sendCmd(CMD_PILOT_CREATE, 0, 0x11, "Paired " .. trimmed, trimmed)
    end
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
      wizMode = false
      me.claimFromSignIn = false
      pendingStepAfterClaim = 0
      me.boundName = vp.name
      me.uidBound = true
      me.identityConfirmed = not fromSignIn
      if me.switchingPilot then
        me.switchingPilot = false
        tab = 0
        sendCmd(CMD_PILOT_CLAIM, vp.slot, 2, "Verifying " .. vp.name, trimmed)
      else
        sendCmd(CMD_PILOT_CLAIM, vp.slot, 0x12, "Paired " .. vp.name, trimmed)
      end
      lastPollTick = 0
    end
  elseif kbMode == "phrase" then
    if trimmed == "" then
      showErrorModal("EMPTY PHRASE", "Enter phrase or tap SKIP", 1)
      return
    end
    kbMode = nil
    if wizMode then wizStep = 3 end
    focusIdx = IS_COLOR and 0 or 1
    sendCmd(CMD_PILOT_SET_PHRASE, 0, 0, "Saved ELRS Binding Phrase", trimmed)
    lastPollTick = 0
  elseif kbMode == "wifi_pass" then
    local pass = kbText -- preserve exact Wi-Fi password characters/spaces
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
      _P.logEvent("PP", "WIFI_JOIN 0x0B ssid=" .. ssid .. " plen=" .. tostring(#pass))
      sendBpCmd(0x0B, #ssid, useSaved, nil, ssid .. pass)
    elseif #ssid > 0 then
      _P.logEvent("PP", "WIFI_JOIN 0x04+0x05 ssid=" .. ssid .. " plen=" .. tostring(#pass))
      sendBpCmd(CMD_BP_WIFI_SET_SSID, 0, 0, nil, ssid, function()
        sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass, nil, true)
      end)
    else
      _P.logEvent("PP", "WIFI_JOIN 0x05 plen=" .. tostring(#pass))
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
    if wasStartup then me.identityConfirmed = false; me.sessConfirmed = false end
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

local function selectExistingPilotInWizard(c)
  if not c or c.slot <= 0 then return end
  local fromSignIn = me.claimFromSignIn
  claimMode = false
  wizMode = false
  me.claimFromSignIn = false
  pendingStepAfterClaim = 0
  me.boundName = c.name
  me.uidBound = true
  me.identityConfirmed = not fromSignIn
  if me.switchingPilot then
    me.switchingPilot = false
    tab = 0
    sendCmd(CMD_PILOT_CLAIM, c.slot, 2, "Pairing " .. c.name)
  else
    focusIdx = 0
    sendCmd(CMD_PILOT_CLAIM, c.slot, 0x12, "Paired " .. c.name)
  end
  lastPollTick = 0
end

local function selectPracticeChannelInWizard(ch, bandId)
  local bId = (_P.VTX_BAND_BY_ID[bandId] and bandId) or (me.viewBand or 1)
  local pfx = _P.vtxBandInfo(bId).prefix
  wizMode = false
  claimMode = false
  kbMode = nil
  tab = 0
  focusIdx = IS_COLOR and 0 or 1
  sendCmd(CMD_PILOT_CLAIM_CH, bit32.bor(bit32.lshift(bId, 4), ch), 0, "Joined Practice on " .. pfx .. tostring(ch))
  lastPollTick = 0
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

local function addPillBtn(x, y, w, h, lbl, bg, fg, bord, fn, hitKey, outerBg, tiny, dotPhase, icon)
  local idx = #buttons + 1
  local defBord = bord or C_BORD_HI
  local outBg = outerBg or C_SURF
  local function paint(foc)
    _P.drawStadiumPill(x, y, w, h, lbl, fg, bg, foc and C_ACCENT or defBord, outBg, foc, icon, dotPhase)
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

local function slotDisplayWho(sl)
  if sl.whoFull and sl.whoFull ~= "" then return sl.whoFull end
  return sl.who or ""
end

local function channelCardAppearance(sl, isWizard)
  -- Matches Director Channel Chooser: big R1..R8 hero, subtle status/pilot subtitle underneath
  -- sl.st: 0=OPEN, 1=SOLO_YOU, 2=1_OTHER, 3=SHARED_YOU, 4=MULTI_OTHERS
  local nm = slotDisplayWho(sl)
  if sl.othArm then
    local lbl = nm ~= "" and _P.clipToPx(nm, 100, SMLSIZE, false) or "IN AIR"
    return lbl, C_BAD_BG, C_BAD, C_BAD_BORD, C_BAD
  elseif sl.st == 1 then
    return sl.youArm and "FLYING" or "RELEASE", C_GOOD_BG, C_GOOD, C_GOOD_BORD, C_GOOD
  elseif sl.st == 3 then
    local sub = sl.youArm and "FLYING" or (nm ~= "" and _P.clipToPx("+ " .. nm, 100, SMLSIZE, false) or "SHARED")
    return sub, C_GOOD_BG, C_GOOD, C_GOOD_BORD, C_GOOD
  elseif sl.st == 0 then
    return "--", C_BG, C_TEXT, C_BORD_HI, C_MUTED
  else
    local lbl = nm ~= "" and _P.clipToPx(nm, 100, SMLSIZE, false) or "IN USE"
    return lbl, C_SURF, C_MUTED, C_BORDER, C_MUTED
  end
end

local function drawChannelCard(cx, cy, ch, sl, fn, hitKey, pfx)
  local chLabel = (pfx or "R") .. tostring(ch)
  local sub, bg, chFg, bord, subFg = channelCardAppearance(sl, false)
  local idx = #buttons + 1
  buttons[idx] = {
    x=cx, y=cy, w=112, h=78, label=chLabel .. " " .. sub, target=hitKey, action=fn,
    repaint=function(foc) _P.repaintBoxBorder(cx, cy, 112, 78, foc and C_ACCENT or bord, C_BG) end,
  }
  local foc = (focusIdx == idx)
  drawBox(cx, cy, 112, 78, bg, foc and C_ACCENT or bord, 7)
  lcd.drawText(cx + 56, cy + 14, chLabel, chFg + CENTER + DBLSIZE)
  lcd.drawText(cx + 56, cy + 52, sub, subFg + CENTER + SMLSIZE)
end

-- Ultra-low-LVGL Touch & Roller Keyboard (~78 LVGL ops total, well inside 135 STM32 watchdog ceiling!)
local function getNetCtx()
  if not wifiMgr._ctx then
    wifiMgr._ctx = {
      prim = _P, wifiMgr = wifiMgr,
      C = { BG=C_BG, SURF=C_SURF, SURF2=C_SURF2, SURF3=C_SURF3, ACT_SEC=C_ACT_SEC, BORDER=C_BORDER, BORD_HI=C_BORD_HI, BORD_SEC=C_BORD_SEC, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, ACC_BG=C_ACC_BG, ACC_BORD=C_ACC_BORD, GOOD=C_GOOD, GOOD_BG=C_GOOD_BG, GOOD_BORD=C_GOOD_BORD, WARN=C_WARN, WARN_BG=C_WARN_BG, BAD=C_BAD, BAD_BG=C_BAD_BG, BAD_BORD=C_BAD_BORD, DIS_BG=C_DIS_BG, DIS_BORD=C_DIS_BORD, DIS_TEXT=C_DIS_TEXT },
      drawBox = drawBox, drawPill = drawPill, drawDotsPill = drawDotsPill, clipStr = clipStr,
      addBtn = addBtn, addIconBtn = addIconBtn, addNavBtn = addNavBtn, addPillBtn = addPillBtn,
      CMD_BP_WIFI_SCAN = CMD_BP_WIFI_SCAN, CMD_BP_WIFI_FORGET = CMD_BP_WIFI_FORGET, CMD_BP_STOP_AP = CMD_BP_STOP_AP, CMD_BP_START_AP = CMD_BP_START_AP,
      appTitle = "SlapRF  |  Practice Pilot", splashBadge = "PRACTICE  |  PILOT", splashPillW = 168,
      srvLabel = "3. SlapRF Practice Server", discoverTitle = "DISCOVERING SLAPRF SERVER", discoverSub = "Automatic LAN discovery via mDNS (_slaprf._tcp) & UDP :5489", discoverFooter = "Wizard opens automatically as soon as SlapRF responds  |  RTN exits",
      getButtons = function() return buttons end,
      getFocus = function() return focusIdx end,
      setFocus = function(v) focusIdx = tonumber(v) or 0 end,
      getKb = function() return { mode=kbMode, text=kbText, layer=kbLayer } end,
      setKbText = function(v) kbText = v end,
      setKbLayer = function(v) kbLayer = v end,
      closeKb = function() kbMode = nil; focusIdx = 0 end,
      openKb = openKeyboard, submitKb = submitKeyboardInput,
      openWifi = openWifiManager, selectWifiRow = selectWifiRow, sendBpCmd = sendBpCmd,
      onWifiStartupDone = function() me.identityConfirmed = false; me.sessConfirmed = false end,
      triggerPoll = function() lastPollTick = 0; uiDirty = true end,
      getNet = function() return { bpWifiState=bpWifiState, bpIp=bpIp, bpSsid=bpSsid, bpMdns=bpMdns, bpFlags=bpFlags, bpServerIp=bpServerIp, bpServerPort=bpServerPort, lastBpTick=lastBpTick, toastMsg=toastMsg, toastUntil=toastUntil, bootTick=bootTick, splashTicks=SPLASH_TICKS } end,
      getKbMeta = function(m)
        if m == "filter" then
          return { maxLen=12, title="Search or Add Pilot", pill="SEARCH", placeholder="Type part of your callsign...", submit="SEARCH", footer="Type part of your callsign  |  RTN cancels" }
        elseif m == "verify_phrase" then
          local vn = (me.verifyPilot and me.verifyPilot.name) or "Pilot"
          return { maxLen=32, title="Verify: "..clipStr(vn, 14), pill="ELRS KEY", placeholder="Enter pilot's ELRS binding phrase...", submit="VERIFY & CLAIM", footer="Verifies against pilot's hashed 6-byte ELRS UID" }
        elseif m == "callsign" then
          return { maxLen=12, title="New Pilot Callsign", pill="STEP 1 OF 3", placeholder="Type your callsign...", submit="CREATE PILOT", footer="Tap keys or roll wheel  |  Saved to SlapRF Pilot Directory" }
        elseif m == "wifi_ssid" then
          return { maxLen=32, title="Hidden 2.4 GHz SSID", pill="2.4GHZ WI-FI", placeholder="Type 2.4 GHz network SSID...", submit="NEXT: PASS", footer="Saved to radio backpack (remembers up to 5 Wi-Fi networks)" }
        elseif m == "wifi_pass" or m == "wifi_manual_pass" then
          return { maxLen=48, title="Wi-Fi: "..clipStr(wifiMgr.selSsid, 15), pill="2.4GHZ WI-FI", placeholder="Type Wi-Fi password (blank = open)...", submit="JOIN WI-FI", footer="Saved to radio backpack (remembers up to 5 Wi-Fi networks)" }
        elseif m == "server_ip" then
          return { maxLen=36, isSrvIp=true, title="SlapRF Server IP / Host", pill="MANUAL LINK", placeholder="e.g. 192.168.1.50 (blank = auto)...", submit="SAVE TARGET", footer="Leave blank and tap AUTO LAN to restore mDNS/UDP discovery" }
        elseif m == "server_auth" then
          return { maxLen=44, title="SlapRF Server Login", pill="HTTP 401 AUTH", placeholder="Type password or user:password...", submit="LOGIN", footer="Stored on backpack; type user:pass or password only" }
        end
        return { maxLen=32, title="ELRS Binding Phrase", pill="STEP 2 OF 3", placeholder="Type your ELRS binding phrase...", submit="SAVE PHRASE", footer="SlapRF hashes your phrase to 6-byte UID for Goggles OSD & VTX sync" }
      end,
    }
  end
  return wifiMgr._ctx
end

local function drawColorKeyboardScreen(now) _N.drawKeyboard(getNetCtx(), now) end
local function drawColorWifiManagerScreen(now) _N.drawWifiManager(getNetCtx(), now) end
local function drawColorDiscoveryScreen(now) _N.drawDiscovery(getNetCtx(), now) end

local function drawColorWizardScreen(now)
  if kbMode then
    drawColorKeyboardScreen(now)
    return
  end

  if wizStep == 1 then
    if me.switchingPilot then
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        wizMode = false
        me.switchingPilot = false
        focusIdx = 0
      end, "WIZ_CLOSE", true, 6, C_SURF)
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Switch Pilot", C_TEXT + BOLD)
    else
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
        if me.claimFromSignIn and me.uidBound and me.boundName ~= "" then
          me.claimFromSignIn = false
          claimMode = false
          wizMode = false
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

    -- Top control row: Search/Filter box + optional CLR + separate "+ NEW PILOT" button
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
    end, "WIZ_NEW_PILOT", true, 6)

    -- Smooth vertical scrolling list (5 visible rows x 30px + proportional scrollbar)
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
      local boxIdx = 0
      if not inClaim then
        boxIdx = #buttons + 1
        if focusIdx == 0 and listRefocus ~= "claim" then
          listActive = "claim"
          listEnterFocus = true
          inClaim = true
        end
      end
      if not inClaim then
        buttons[boxIdx] = {
          x = 8, y = 78, w = rowW, h = listH,
          label = "PILOT LIST", target = "CLAIM_LIST",
          wheelOnly = true,
          action = function()
            listActive = "claim"
            listEnterFocus = true
          end,
          repaint = function(foc) _P.repaintBoxBorder(8, 78, rowW, listH, foc and C_ACCENT or C_BORDER, C_BG) end,
        }
        if listRefocus == "claim" then
          listRefocus = nil
          focusIdx = boxIdx
        end
      elseif listRefocus == "claim" then
        listRefocus = nil
      end
      local boxFocused = (not inClaim) and (boxIdx > 0) and (focusIdx == boxIdx)
      drawBox(8, 78, rowW, listH, C_SURF, boxFocused and C_ACCENT or C_BORDER, 7)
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
          action = function() if picked then listActive = nil; selectExistingPilotInWizard(picked) end end,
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

    lcd.drawText(12, 234, total > 0 and string.format("Showing %d-%d of %d pilots  |  %s", sc + 1, sc + visCount, total, (listActive == "claim") and "ENTER select  |  RTN exit list" or "ENTER list to scroll") or "Step 2: Pair your radio to your pilot profile", C_MUTED + SMLSIZE)

    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    lcd.drawText(12, vcenter(248, 24, FH_SML), "Step 2: Pair your radio to your pilot profile", C_MUTED + SMLSIZE)

  else
    local vb = _P.vtxBandInfo(me.viewBand)
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
      wizStep = 1
      lastPollTick = 0
    end, "WIZ_BACK_1", true, 6, C_SURF)
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Pick channel (3/3)", C_TEXT + BOLD)
    _P.drawBandPill(buttons, focusIdx, 376, 6, 96, 24, vb.id, getNetCtx().C, function()
      me.bandModal = true
      focusIdx = 0
      uiDirty = true
    end)

    lcd.drawText(12, 41, "PICK AN OPEN CHANNEL OR TAP AN OCCUPIED CHANNEL TO SHARE", C_MUTED + SMLSIZE)
    for i = 1, 8 do
      local sl = me.rbSlots[i]
      if sl and (sl.ch or 0) > 0 then
        local cBand = (sl.band and sl.band > 0) and sl.band or vb.id
        local cPfx = _P.vtxBandInfo(cBand).prefix
        local cx = 8 + ((i - 1) % 4) * 117
        local cy = 62 + math.floor((i - 1) / 4) * 86
        local pickCh = sl.ch
        local pickSl = sl
        local pickBand = cBand
        drawChannelCard(cx, cy, pickCh, sl, function()
          if pickSl.st == 2 or pickSl.st == 4 then
            local nm = slotDisplayWho(pickSl)
            me.shareConfirm = { band = pickBand, ch = pickCh, who = nm ~= "" and nm or "another pilot", inWizard = true }
            focusIdx = 0
          else
            selectPracticeChannelInWizard(pickCh, pickBand)
          end
        end, "WIZ_CH_" .. cPfx .. tostring(pickCh), cPfx)
      end
    end

    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    lcd.drawText(12, vcenter(248, 24, FH_SML), "Step 3: Pick an open green channel to start flying right away", C_MUTED + SMLSIZE)
  end
end

local function drawColorSplashScreen(now) _N.drawSplash(getNetCtx(), now) end

local function drawColorUI(now)
  if not splashDone then
    drawColorSplashScreen(now)
    return
  end
  local _ovOpen = (isOfflineOverlayActive(now) or (errModal ~= nil) or (me.shareConfirm ~= nil) or me.bandModal or me.clearLapsConfirm or (me.deleteLapConfirm ~= nil) or unpairConfirm)
  local _savedFocus = focusIdx
  if _ovOpen then focusIdx = 0 end
  local _skipCarouselBg = (bpWifiState ~= 2 and not wifiMgr.open and not isDiscoveringInitial() and not claimMode and not wizMode and me.identityConfirmed and me.sessConfirmed and not kbMode and tab == 0 and _P.getMenuStyle() == "carousel")
  lcd.drawFilledRectangle(0, 0, LCD_W, 36, C_SURF)
  lcd.drawFilledRectangle(0, 35, LCD_W, 1, C_BORDER)
  if not _skipCarouselBg then
    lcd.drawFilledRectangle(0, 36, LCD_W, LCD_H - 36, C_BG)
  end

  local function renderColorOverlayModal()
    if not isOfflineOverlayActive(now) and not errModal and not me.shareConfirm and not me.bandModal and not me.clearLapsConfirm and not me.deleteLapConfirm and not unpairConfirm then return end
    buttons = {}
    if me.bandModal and not isOfflineOverlayActive(now) then
      if focusIdx < 1 or focusIdx > #_P.VTX_BANDS then
        for i = 1, #_P.VTX_BANDS do
          if _P.VTX_BANDS[i].id == (me.viewBand or 1) then focusIdx = i; break end
        end
      end
      _P.drawBandPickerModal(buttons, focusIdx, me.viewBand or 1, getNetCtx().C, function(bId)
        setViewBand(bId)
      end)
      return
    end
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
    elseif me.deleteLapConfirm then
      local dl = me.deleteLapConfirm
      drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
      lcd.drawText(mx + 16, my + 13, "DELETE LAP?", C_TEXT + BOLD)
      drawPill(mx + mw - 88, my + 12, 76, 22, "CONFIRM", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
      local tStr = ((dl.cs or 0) > 0) and string.format(" (%.2fs)", dl.cs / 100.0) or ""
      lcd.drawText(mx + 16, my + 56, "Permanently delete Lap " .. tostring(dl.num or 0) .. tStr .. "?", C_TEXT + SMLSIZE)
      lcd.drawText(mx + 16, my + 76, "This action cannot be undone.", C_TEXT + SMLSIZE)
      if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
      addBtn(mx + 16, my + 114, 160, 36, "CANCEL", C_SURF2, C_TEXT2, C_BORDER, function()
        me.deleteLapConfirm = nil
        focusIdx = 0
        uiDirty = true
      end, "DELETE_LAP_CANCEL", true, 6, C_SURF)
      addBtn(mx + 186, my + 114, 166, 36, "DELETE LAP", C_SURF3, C_TEXT, C_BORD_HI, function()
        me.deleteLapConfirm = nil
        me.selLap = nil
        me.lapCache = {}
        me.splitCache = {}
        listActive = "laps"
        listEnterFocus = true
        focusIdx = 0
        sendCmd(CMD_PILOT_DELETE_LAP, dl.idLo, dl.idHi, "Deleted Lap " .. tostring(dl.num or 0))
        lastPollTick = 0
        uiDirty = true
      end, "DELETE_LAP_CONFIRM", true, 6, C_SURF)
    elseif me.clearLapsConfirm then
      drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
      lcd.drawText(mx + 16, my + 13, "CLEAR YOUR LAPS?", C_TEXT + BOLD)
      drawPill(mx + mw - 88, my + 12, 76, 22, "CONFIRM", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
      lcd.drawText(mx + 16, my + 56, "This will permanently delete all of your laps", C_TEXT + SMLSIZE)
      lcd.drawText(mx + 16, my + 76, "in this practice session. Continue?", C_TEXT + SMLSIZE)
      if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
      addBtn(mx + 16, my + 114, 160, 36, "CANCEL", C_SURF2, C_TEXT2, C_BORDER, function()
        me.clearLapsConfirm = false
        focusIdx = 0
        uiDirty = true
      end, "CLEAR_LAPS_CANCEL", true, 6, C_SURF)
      addBtn(mx + 186, my + 114, 166, 36, "CLEAR LAPS", C_SURF3, C_TEXT, C_BORD_HI, function()
        me.clearLapsConfirm = false
        me.selLap = nil
        me.lapCache = {}
        me.splitCache = {}
        me.histTotal = 0
        me.myLapCount = 0
        me.histScroll = 0
        me.histBase = 0
        me.histPendingBase = nil
        me.pbLapIdx = 4095
        me.pbCs = 0
        focusIdx = 0
        sendCmd(CMD_PILOT_CLEAR_LAPS, 0, 0, "Cleared Your Laps")
        lastPollTick = 0
        uiDirty = true
      end, "CLEAR_LAPS_CONFIRM", true, 6, C_SURF)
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
        me.switchingPilot = true
        me.identityConfirmed = false
        me.sessConfirmed = false
        me.uidBound = false
        me.boundName = ""
        tab = 0
        wizMode = false
        claimMode = true
        focusIdx = 0
        sendCmd(CMD_PILOT_UNBIND, 2, 0, "Unpaired Radio")
        lastPollTick = 0
      end, "UNPAIR_CONFIRM", true, 6, C_SURF)
    elseif me.shareConfirm then
      local sc = me.shareConfirm
      local scBand = sc.band or (me.viewBand or 1)
      local scLabel = _P.vtxBandInfo(scBand).prefix .. tostring(sc.ch)
      drawBox(mx, my, mw, mh, C_SURF, C_BORD_HI, 8, C_BG)
      lcd.drawText(mx + 16, my + 13, "SHARE CHANNEL " .. scLabel .. "?", C_TEXT + BOLD)
      drawPill(mx + mw - 88, my + 12, 76, 22, "CONFIRM", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)
      lcd.drawLine(mx + 16, my + 42, mx + mw - 16, my + 42, SOLID, C_BORDER)
      lcd.drawText(mx + 16, my + 56, "You will share " .. scLabel .. " with " .. clipStr(sc.who, 10) .. ".", C_TEXT + SMLSIZE)
      lcd.drawText(mx + 16, my + 76, "You cannot fly at the same time as they fly.", C_TEXT + SMLSIZE)
      if focusIdx < 1 or focusIdx > 2 then focusIdx = 0 end
      addBtn(mx + 16, my + 114, 160, 36, "CANCEL", C_SURF2, C_TEXT2, C_BORDER, function()
        me.shareConfirm = nil
        focusIdx = 0
        uiDirty = true
      end, "SHARE_CANCEL", true, 6, C_SURF)
      addBtn(mx + 186, my + 114, 162, 36, "CONFIRM SHARE", C_SURF3, C_TEXT, C_BORD_SEC, function()
        local chosenCh = sc.ch
        local chosenBand = scBand
        local fromWiz = sc.inWizard
        me.shareConfirm = nil
        focusIdx = 0
        if fromWiz then
          selectPracticeChannelInWizard(chosenCh, chosenBand)
        else
          optimisticSetChannel(chosenBand, chosenCh, true)
          sendCmd(CMD_PILOT_CLAIM_CH, bit32.bor(bit32.lshift(chosenBand, 4), chosenCh), 0, "Shared " .. scLabel)
        end
      end, "SHARE_CONFIRM", true, 6, C_SURF)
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

  if claimMode or wizMode then
    drawColorWizardScreen(now)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  if not me.identityConfirmed then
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
    lcd.drawText(28, 124, "Pairs your radio profile - check-in happens on the next screen", C_TEXT2 + SMLSIZE)

    if focusIdx == 0 then focusIdx = #buttons + 1 end
    addIconBtn(8, 178, 296, 54, "SIGN IN AS " .. string.upper(clipStr(me.boundName, 9)), "check", C_GOOD, C_GOOD_BG, C_TEXT, C_GOOD_BORD, function()
      me.identityConfirmed = true
      focusIdx = 0
      lastPollTick = 0
    end, "CONFIRM_IDENTITY", true, 8)
    addIconBtn(312, 178, 160, 54, "NOT ME", "swap", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
      claimMode = true
      wizMode = true
      wizStep = 1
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
    lcd.drawText(12, vcenter(248, 24, FH_SML), "Step 1: Confirm your pilot profile or switch pilot", C_MUTED + SMLSIZE)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  if not me.sessConfirmed then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
      me.identityConfirmed = false
      focusIdx = 0
      lastPollTick = 0
    end, "WIZ_BACK_1", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    local stTxt = not me.hasActivePrac and "NO SESSION" or (me.pracRunning and "LIVE" or (me.pracPaused and "PAUSED" or "READY"))
    local stCol = not me.hasActivePrac and C_MUTED or (me.pracRunning and C_GOOD or C_WARN)
    local stBg  = not me.hasActivePrac and C_SURF2 or (me.pracRunning and C_GOOD_BG or C_WARN_BG)
    local stBrd = not me.hasActivePrac and C_BORDER or (me.pracRunning and C_GOOD_BORD or C_BORD_SEC)
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Join practice (3/3)", C_TEXT + BOLD)
    drawPill(368, 6, 104, 24, stTxt, stCol, stBg, stBrd, C_SURF)

    drawBox(8, 46, LCD_W - 16, 120, C_SURF, me.hasActivePrac and C_GOOD_BORD or C_BORDER, 8)
    lcd.drawFilledRectangle(16, 56, 3, 100, me.hasActivePrac and (me.pracRunning and C_GOOD or C_ACCENT) or C_MUTED)
    lcd.drawText(28, 56, "ACTIVE PRACTICE ON SERVER", C_MUTED + SMLSIZE)

    local sDisp = (me.sessName ~= "") and clipStr(me.sessName, 22) or "No Active Practice"
    lcd.drawText(28, 82, sDisp, C_TEXT + MIDSIZE)

    local meta = me.hasActivePrac
      and string.format("%d Pilots  |  %d Laps", me.sessPilotCount or 0, me.sessTotalLaps or 0)
      or "Wait for the Practice Director to open a session"
    lcd.drawText(28, 120, meta, C_TEXT2 + SMLSIZE)
    lcd.drawText(28, 140, "Signed in as " .. clipStr(me.boundName ~= "" and me.boundName or me.name, 16), C_MUTED + SMLSIZE)

    if focusIdx == 0 then focusIdx = #buttons + 1 end
    if me.hasActivePrac then
      addIconBtn(8, 178, 464, 54, "JOIN PRACTICE", "check", C_GOOD, C_GOOD_BG, C_TEXT, C_GOOD_BORD, function()
        me.sessConfirmed = true
        tab = 0
        focusIdx = 0
        sendCmd(CMD_PILOT_JOIN_EVENT, 0, 0, "Joined Practice")
        lastPollTick = 0
      end, "CONFIRM_PRAC", false, 8)
    else
      local refNow = now < (wifiMgr.refreshUntilTick or 0)
      local rPhase = math.floor(now / 25) % 4
      addBtn(8, 178, 304, 54, refNow and "" or "REFRESH", refNow and C_ACC_BG or C_SURF2, refNow and C_ACCENT or C_TEXT, refNow and C_ACC_BORD or C_BORD_HI, function()
        wifiMgr.refreshUntilTick = getTime() + 180
        lastPollTick = 0
        uiDirty = true
      end, "REFRESH_PRAC", false, 8)
      if refNow then
        drawDotsText(8 + 152, vcenter(178, 54, FH_STD), "REFRESHING", rPhase, C_ACCENT, BOLD, false)
      end
      addIconBtn(320, 178, 152, 54, "WI-FI", "gear", C_TEXT2, C_SURF2, C_TEXT2, C_BORDER, function()
        openWifiManager(true)
      end, "CONFIRM_WIFI", false, 8)
    end

    lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
    lcd.drawText(12, vcenter(248, 24, FH_SML), "Step 2: Confirm and check into this practice session", C_MUTED + SMLSIZE)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  local online = isLinkOnline(now)
  local armedNow = isQuadArmed()
  local collisionNow = armedNow and me.otherArmed

  if kbMode then
    drawColorKeyboardScreen(now)
    if _ovOpen then focusIdx = _savedFocus end
    renderColorOverlayModal()
    return
  end

  if tab == 5 then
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
        me.switchingPilot = false; me.identityConfirmed = false; me.sessConfirmed = false
        tab = 0; wizMode = false; claimMode = false; focusIdx = 0
        sendCmd(CMD_PILOT_UNBIND, 2, 2, me.authOn and "Signed Out" or "Switched")
        lastPollTick = 0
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

  local statusTxt = "--"
  local statusCol = C_MUTED
  local statusBg  = C_SURF2
  local statusBrd = C_BORDER
  if collisionNow then
    statusTxt = "DISARM!"
    statusCol = C_BAD
    statusBg  = C_BAD_BG
    statusBrd = C_BAD_BORD
  elseif armedNow and me.onTrack then
    statusTxt = "FLYING " .. me.ch
    statusCol = C_GOOD
    statusBg  = C_GOOD_BG
    statusBrd = C_GOOD_BORD
  elseif me.otherArmed then
    statusTxt = me.ch .. " IN AIR"
    statusCol = C_WARN
    statusBg  = C_WARN_BG
    statusBrd = C_BORD_SEC
  elseif me.onTrack and me.chShared then
    statusTxt = "SHARING " .. me.ch
    statusCol = C_TEXT2
    statusBg  = C_SURF2
    statusBrd = C_BORD_HI
  elseif me.onTrack then
    statusTxt = "USING " .. me.ch
    statusCol = C_GOOD
    statusBg  = C_GOOD_BG
    statusBrd = C_GOOD_BORD
  end

  if tab == 0 then
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, function()
      me.sessConfirmed = false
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
      lcd.drawText(50, vcenter(0, 36, FH_STD), "Practice Pilot", C_TEXT + BOLD)
    end
    if unifiedMode and canDirect then
      _P.drawRoleSwitcher(buttons, focusIdx, 246, 6, 112, true, getNetCtx().C, function() switchViewReq = "SWITCH_TO_DIR" end, false)
    end
    drawPill(366, 6, 106, 24, statusTxt, statusCol, statusBg, statusBrd, C_SURF)

    local chTone = (me.onTrack and not collisionNow and not me.otherArmed and not me.chShared) and "good" or nil
    local menuRows = {
      { "My Practice", me.laps > 0 and (tostring(me.laps) .. " LAPS") or "--", function() navTo(1) end, "MENU_MY_LAPS",  nil, "flag",     me.laps > 0 and "good" or nil },
      { "Channels",    statusTxt,                                              function() navTo(2) end, "MENU_CHANNELS", nil, "channels", chTone },
      { "Laps",        "PB " .. fmtCs(me.pbCs),                                function() me.histScroll = 0; navTo(3) end, "MENU_HISTORY", nil, "laps", me.pbCs > 0 and "accent" or nil },
      { "Profile",     clipStr(me.name, 12),                                   function() navTo(4) end, "MENU_PROFILE",  nil, "profile",  nil },
      { "Settings",    _P.lapAudioLabel(),                                     function() _P.cancelPilotSettingsEdit(); navTo(5) end, "MENU_SETTINGS", nil, "sliders", nil },
    }
    me.menuTotal = #menuRows
    _P.drawMainMenu({
      LCD_W = LCD_W, isDirector = false, state = me, rows = menuRows,
      buttons = buttons, getFocus = function() return focusIdx end, setFocus = function(v) focusIdx = v end,
      drawBox = drawBox, onSelect = function(bIdx) savedMenuFocus = bIdx end,
      C = { BG=C_BG, SURF=C_SURF, SURF2=C_SURF2, BORDER=C_BORDER, BORD_HI=C_BORD_HI, TEXT=C_TEXT, TEXT2=C_TEXT2, MUTED=C_MUTED, ACCENT=C_ACCENT, GOOD=C_GOOD, INFO=C_SEM.revFg },
    })

  elseif tab == 1 then
    if not armedNow then
      addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, "BACK", true, 6, C_SURF)
    end
    local myRaw = (me.name and me.name ~= "" and me.name ~= "---") and me.name or me.boundName
    local myHdr = (myRaw and myRaw ~= "" and myRaw ~= "---") and _P.clipToPx(myRaw, 240, BOLD, true) or "My Practice"
    lcd.drawText(armedNow and 14 or 50, vcenter(0, 36, FH_STD), myHdr, C_TEXT + BOLD)
    if armedNow then
      local aOn = _P.getLapAudioMode() > 0
      _P.drawBtnIcon(335, 18, aOn and "megaphone" or "megaphone_off", aOn and C_TEXT or C_MUTED, C_SURF)
    else
      _P.addLapAudioBtn(buttons, focusIdx, 318, 5, getNetCtx().C, function(m)
        setToast(m > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
      end)
    end
    drawPill(358, 6, 114, 24, statusTxt, statusCol, statusBg, statusBrd, C_SURF)

    drawBox(8, 42, LCD_W - 16, 66, collisionNow and C_BAD_BG or C_SURF, collisionNow and C_BAD_BORD or (armedNow and C_GOOD_BORD or C_BORDER), 8)
    lcd.drawFilledRectangle(14, 50, 3, 50, collisionNow and C_BAD or statusCol)

    lcd.drawText(24, 48, me.laps > 0 and string.format("LAST LAP  |  %d LAPS", me.laps) or "LAST LAP  |  --", C_MUTED + SMLSIZE)
    local lastTxt = fmtCs(me.lastCs)
    lcd.drawText(24, 67, lastTxt, C_TEXT + DBLSIZE)

    lcd.drawText(LCD_W - 18, 50, (me.ch ~= "PIT" and me.ch or "--") .. (me.freq > 0 and ("  " .. tostring(me.freq)) or ""), C_TEXT + RIGHT + MIDSIZE)
    local trackLine = "IN PITS (MUTED)"
    if collisionNow then
      trackLine = "! CO-PILOT IN AIR !"
    elseif armedNow and me.onTrack then
      trackLine = "ARMED - TRACKING YOU"
    elseif me.otherArmed then
      trackLine = "SHARED - CO-PILOT FLYING"
    elseif me.onTrack and me.chShared then
      trackLine = "SHARED - ARM TO TRACK"
    elseif me.onTrack then
      trackLine = "ON TRACK"
    end
    lcd.drawText(LCD_W - 18, 82, trackLine, statusCol + RIGHT + SMLSIZE)

    -- Reverse-chronological recent laps inline along the bottom immediately to the right of the big Last Lap
    if me.recent3 and #me.recent3 > 0 then
      local rx = 24 + #lastTxt * 17 + 12
      local maxX = (LCD_W - 18) - _P.measureTextW(trackLine, SMLSIZE, false) - 12
      for ri = 1, math.min(3, #me.recent3) do
        local lp = me.recent3[ri]
        local lbl = "L" .. tostring(lp.num)
        local tStr = fmtCs(lp.cs)
        local lw = _P.measureTextW(lbl, SMLSIZE, false)
        local tw = _P.measureTextW(tStr, SMLSIZE, false)
        if rx + lw + 3 + tw > maxX then break end
        local isPb = (me.pbCs > 0 and lp.cs == me.pbCs)
        lcd.drawText(rx, 82, lbl, (isPb and C_WARN or C_MUTED) + SMLSIZE)
        lcd.drawText(rx + lw + 3, 82, tStr, C_TEXT2 + SMLSIZE)
        rx = rx + lw + 3 + tw + 10
      end
    end

    local boxes = {
      { t="PERSONAL BEST", v=fmtCs(me.pbCs),    c=C_TEXT },
      { t="BEST 3-CONSEC", v=fmtCs(me.best3Cs), c=C_TEXT },
      { t="AVG LAP",       v=fmtCs(me.avgCs),   c=C_TEXT },
    }
    for i = 1, 3 do
      local bx = 8 + (i - 1) * 157
      drawBox(bx, 114, 150, 60, C_SURF, C_BORDER, 8)
      lcd.drawText(bx + 12, 121, boxes[i].t, C_MUTED + SMLSIZE)
      lcd.drawText(bx + 12, 140, boxes[i].v, boxes[i].c + MIDSIZE)
    end

    if armedNow then
      _P.drawFlightLockBanner(
        8, 183, 464, 56, getNetCtx().C, collisionNow,
        collisionNow and ("CO-PILOT IN AIR ON " .. me.ch .. "  -  DISARM!") or "SCREEN LOCKED  -  IN FLIGHT",
        collisionNow and "Land immediately to avoid video interference" or "Disarm to unlock controls"
      )
    elseif me.onTrack and me.ch ~= "PIT" then
      addIconBtn(8, 183, 228, 56, "SYNC VTX (" .. me.ch .. ")", "pulse", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        if me.otherArmed then
          showErrorModal("CHANNEL IN AIR", me.ch .. " is active in air - wait to sync", 1)
        else
          sendCmd(CMD_PILOT_SYNC_VTX, 0, 0, "Syncing VTX " .. me.ch)
        end
      end, "SYNC VTX", true)
      addIconBtn(244, 183, 228, 56, "RELEASE " .. me.ch, "pause", C_ACCENT, C_ACT_SEC, C_TEXT, C_BORD_SEC, function()
        local oldCh = me.ch
        optimisticSetChannel(0, 0, false)
        sendCmd(CMD_PILOT_TOGGLE_PIT, 1, 0, "Released " .. oldCh)
      end, "TOGGLE_PIT", true)
    else
      addIconBtn(8, 183, 228, 56, "SYNC VTX", "pulse", C_DIS_TEXT, C_DIS_BG, C_DIS_TEXT, C_DIS_BORD, nil, "SYNC VTX", true)
      addIconBtn(244, 183, 228, 56, "PICK CHANNEL", "plus", C_ACCENT, C_SURF2, C_TEXT, C_BORD_HI, function()
        navTo(2)
      end, "PICK CH", true)
    end

  elseif tab == 2 then
    local vb = _P.vtxBandInfo(me.viewBand)
    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, "BACK", true, 6, C_SURF)
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Channels", C_TEXT + BOLD)
    _P.drawBandPill(buttons, focusIdx, 256, 6, 96, 24, vb.id, getNetCtx().C, function()
      me.bandModal = true
      focusIdx = 0
      uiDirty = true
    end)
    drawPill(358, 6, 114, 24, statusTxt, statusCol, statusBg, statusBrd, C_SURF)

    lcd.drawText(12, 41, "PICK AN OPEN CHANNEL, SHARE OCCUPIED, OR TAP YOURS TO RELEASE", C_MUTED + SMLSIZE)
    for i = 1, 8 do
      local sl = me.rbSlots[i]
      if sl and (sl.ch or 0) > 0 then
        local cBand = (sl.band and sl.band > 0) and sl.band or vb.id
        local cPfx = _P.vtxBandInfo(cBand).prefix
        local cx = 8 + ((i - 1) % 4) * 117
        local cy = 62 + math.floor((i - 1) / 4) * 86
        local pickCh = sl.ch
        local pickSl = sl
        local pickBand = cBand
        local pickLabel = cPfx .. tostring(pickCh)
        drawChannelCard(cx, cy, pickCh, sl, function()
          if pickSl.st == 1 or pickSl.st == 3 then
            optimisticSetChannel(0, 0, false)
            sendCmd(CMD_PILOT_TOGGLE_PIT, 1, 0, "Released " .. pickLabel)
          elseif pickSl.st == 2 or pickSl.st == 4 then
            local nm = slotDisplayWho(pickSl)
            me.shareConfirm = { band = pickBand, ch = pickCh, who = nm ~= "" and nm or "another pilot", inWizard = false }
            focusIdx = 0
          else
            optimisticSetChannel(pickBand, pickCh, false)
            sendCmd(CMD_PILOT_CLAIM_CH, bit32.bor(bit32.lshift(pickBand, 4), pickCh), 0, "Claimed " .. pickLabel)
          end
        end, "CH_" .. pickLabel, cPfx)
      end
    end

  else
    local tot = math.max(me.histTotal or 0, me.myLapCount or 0)
    local vis = 5
    local maxSc = math.max(0, tot - vis)
    if (me.histScroll or 0) > maxSc then me.histScroll = maxSc end
    local sc = me.histScroll or 0

    local inLaps = (listActive == "laps")
    local hasTop = (sc > 0 and tot > 0)
    local hasClear = (not hasTop and tot > 0)
    local pillCnt = (hasTop or hasClear) and 1 or 0
    local prevPillCnt = me.hadTopPills or 0
    if pillCnt ~= prevPillCnt and focusIdx >= 2 then
      focusIdx = math.max(2, focusIdx + (pillCnt - prevPillCnt))
    end
    me.hadTopPills = pillCnt

    addNavBtn(8, 5, 34, 26, "", -1, C_SURF, C_TEXT2, C_BORDER, goBack, "BACK", true, 6, C_SURF)
    buttons[#buttons].isBack = true
    lcd.drawText(50, vcenter(0, 36, FH_STD), "Laps", C_TEXT + BOLD)
    if hasTop then
      addPillBtn(190, 6, 64, 24, "TOP", C_SURF2, C_TEXT, C_BORD_HI, function()
        me.histScroll = 0
        ensureHistBase(0)
        me.histJumpRow = 1
        listActive = "laps"
        lastPollTick = 0
        uiDirty = true
      end, "LAPS_TOP_PILL", C_SURF, false, nil, "up")
      buttons[#buttons].touchOnly = inLaps
    elseif hasClear then
      addPillBtn(152, 6, 102, 24, "CLEAR ALL", C_SURF2, C_TEXT2, C_BORDER, function()
        me.clearLapsConfirm = true
        focusIdx = 1
        uiDirty = true
      end, "LAPS_CLEAR_PILL", C_SURF, false, nil, "close")
      buttons[#buttons].touchOnly = inLaps
    end
    if (me.pbLapIdx or 4095) < 4095 and tot > 0 then
      local bestLbl = ((me.pbCs or 0) > 0) and string.format("BEST %.2f", me.pbCs / 100.0) or "BEST"
      addPillBtn(260, 6, 102, 24, bestLbl, C_GOOD_BG, C_GOOD, C_GOOD_BORD, function()
        local rawPb = me.pbLapIdx or 0
        local nextSc = math.min(maxSc, rawPb)
        me.histScroll = nextSc
        me.histJumpRow = math.max(1, math.min(vis, (rawPb - nextSc) + 1))
        ensureHistBase(nextSc)
        me.histSplitAlt = 1
        listActive = "laps"
        lastPollTick = 0
        uiDirty = true
      end, "LAPS_BEST_PILL", C_SURF)
      buttons[#buttons].touchOnly = inLaps
    end
    drawPill(368, 6, 104, 24, tot > 0 and (tostring(tot) .. " LAPS") or "--", C_TEXT2, C_SURF2, C_BORD_HI, C_SURF)

    local hasBar = (tot > vis)
    local rowW = hasBar and 452 or (LCD_W - 16)
    me.histRowFirstBtn = 0
    me.histRowLastBtn = 0

    if tot == 0 then
      drawBox(8, 42, LCD_W - 16, 198, C_SURF, C_BORDER, 8)
      lcd.drawText(240, vcenter(42, 198, FH_STD), "No laps recorded yet", C_MUTED + CENTER)
    else
      local cnt = math.min(vis, math.max(0, tot - sc))
      local nSec = math.min(4, me.histSectorCount or 0)
      -- Focusable outer table box when exited (listActive ~= "laps")
      local tblIdx = #buttons + 1
      buttons[tblIdx] = {
        x = 8, y = 42, w = rowW, h = 198,
        label = "Laps Table", target = "LAPS_TABLE",
        wheelOnly = true, touchOnly = inLaps,
        action = function()
          listActive = "laps"
          listEnterFocus = true
          uiDirty = true
        end,
        repaint = function(foc)
          _P.repaintBoxBorder(8, 42, rowW, 198, foc and C_ACCENT or C_BORDER, C_BG)
        end,
      }
      if listRefocus == "laps" then
        focusIdx = tblIdx
        listRefocus = nil
      end
      local boxFocused = (not inLaps) and (focusIdx == tblIdx)
      drawBox(8, 42, rowW, 198, C_SURF, boxFocused and C_ACCENT or C_BORDER, 8)
      -- 26px table header bar
      lcd.drawFilledRectangle(9, 43, rowW - 2, 26, C_BG)
      lcd.drawLine(9, 69, 8 + rowW - 1, 69, SOLID, C_BORDER)
      local hy = vcenter(43, 26, FH_SML)
      lcd.drawText(30, hy, "LAP", C_MUTED + SMLSIZE)
      local secCols
      if nSec == 4 then
        secCols = { 138, 206, 274, 342 }
      elseif nSec == 3 then
        secCols = { 152, 234, 316 }
      elseif nSec == 2 then
        secCols = { 196, 296 }
      elseif nSec == 1 then
        secCols = { 240 }
      end
      if secCols then
        for si = 1, #secCols do
          lcd.drawText(secCols[si], hy, "S" .. tostring(si), C_MUTED + RIGHT + SMLSIZE)
        end
      else
        lcd.drawText(260, hy, "DELTA", C_MUTED + RIGHT + SMLSIZE)
      end
      local timeX = 8 + rowW - 12
      lcd.drawText(timeX, hy, "TIME", C_MUTED + RIGHT + SMLSIZE)

      local curY = 70
      local drawnRows = 0
      local prevHadBreak = false
      local function drawZigzag(x1, x2, cy, col)
        local pt = lcd.drawPoint
        if not pt then lcd.drawLine(x1, cy, x2, cy, DOTTED, col); return end
        for x = x1, x2 do
          local m = (x - x1) % 12
          local dy = (m <= 3) and (-m) or ((m <= 9) and (m - 6) or (12 - m))
          pt(x, cy + dy, col)
        end
      end
      for i = 1, cnt do
        if curY + 34 > 240 then break end
        drawnRows = i
        local absIdx = sc + i - 1
        local r = me.lapCache and me.lapCache[absIdx]
        local ry = curY
        local rObj = r
        local rIdx = #buttons + 1
        if me.histRowFirstBtn == 0 then me.histRowFirstBtn = rIdx end
        me.histRowLastBtn = rIdx
        buttons[rIdx] = {
          x = 10, y = ry + 1, w = rowW - 4, h = 32,
          label = r and tostring(r.num) or "--", target = "MY_LAP_ROW_" .. tostring(i),
          isHistRow = true, rowPos = i, visLimit = vis, lap = rObj,
          touchOnly = not inLaps, inActiveList = inLaps,
          action = function()
            if not rObj then return end
            rObj.scratched = not rObj.scratched
            me.selLap = { idLo = rObj.idLo, idHi = rObj.idHi, num = rObj.num, scratched = rObj.scratched }
            sendCmd(CMD_PILOT_SCRATCH, rObj.idLo, rObj.idHi, nil)
            uiDirty = true
          end,
        }
        if me.histJumpRow == i then
          focusIdx = rIdx
          me.histJumpRow = nil
        end
        if inLaps and (listEnterFocus or focusIdx == 0) and i == 1 then
          listEnterFocus = false
          focusIdx = rIdx
        end
        local hadBreakAbove = prevHadBreak
        prevHadBreak = false
        local rowSp = me.splitCache and me.splitCache[absIdx]
        local isPbRow = (r ~= nil and r.pb == true and not r.scratched)
        local function paintHistRow(foc, clearSurf)
          local rowBg = isPbRow and C_GOOD_BG or (foc and C_SURF2 or C_SURF)
          if foc or isPbRow or clearSurf then
            lcd.drawFilledRectangle(9, ry, rowW - 2, 34, rowBg)
          end
          if foc then
            if r then
              me.selLap = { idLo = r.idLo, idHi = r.idHi, num = r.num, scratched = r.scratched }
            end
            lcd.drawFilledRectangle(11, ry + 6, 3, 22, C_ACCENT)
          elseif i > 1 and not hadBreakAbove then
            lcd.drawLine(9, ry, 8 + rowW - 1, ry, SOLID, C_BORDER)
          end
          if not r then
            lcd.drawText(30, vcenter(ry, 34, FH_SML), "...", C_MUTED + SMLSIZE)
          else
            local rowCol = r.scratched and C_MUTED or (r.pb and C_GOOD or C_TEXT)
            lcd.drawText(30, vcenter(ry, 34, FH_STD), tostring(r.num), rowCol)
            if isPbRow then
              drawPill(66, ry + 9, 24, 16, "PB", C_GOOD, C_GOOD_BG, C_GOOD_BORD, rowBg, true)
            end
            if secCols then
              for si = 1, #secCols do
                local sp = rowSp and rowSp[si]
                local dotX = secCols[si] - 18
                if sp and sp.cs and sp.cs > 0 then
                  local sCol = r.scratched and C_MUTED or (sp.badge == 2 and (me.cPurple or C_TEXT2) or (sp.badge == 1 and C_GOOD or C_TEXT2))
                  local sy = vcenter(ry, 34, FH_SML)
                  lcd.drawText(dotX, sy, tostring(math.floor(sp.cs / 100)), sCol + RIGHT + SMLSIZE)
                  lcd.drawText(dotX, sy, string.format(".%02d", sp.cs % 100), sCol + SMLSIZE)
                else
                  lcd.drawText(secCols[si], vcenter(ry, 34, FH_SML), "--", C_MUTED + RIGHT + SMLSIZE)
                end
              end
            else
              local dTxt = "--"
              if r.pb and not r.scratched then
                dTxt = "PB"
              elseif (me.pbCs or 0) > 0 and (r.cs or 0) > 0 then
                local diff = (r.cs - me.pbCs) / 100.0
                dTxt = (diff <= 0.005) and "PB" or string.format("+%.2f", diff)
              end
              lcd.drawText(260, vcenter(ry, 34, FH_SML), dTxt, (r.scratched and C_MUTED or (r.pb and C_GOOD or C_TEXT2)) + RIGHT + SMLSIZE)
            end
            if (r.cs or 0) > 0 then
              local ty = vcenter(ry, 34, FH_STD)
              local tDotX = timeX - 24
              lcd.drawText(tDotX, ty, tostring(math.floor(r.cs / 100)), rowCol + RIGHT)
              lcd.drawText(tDotX, ty, string.format(".%02d", r.cs % 100), rowCol)
            else
              lcd.drawText(timeX, vcenter(ry, 34, FH_STD), "--", rowCol + RIGHT)
            end
            if r.scratched then
              lcd.drawLine(28, ry + 17, timeX, ry + 17, SOLID, C_MUTED)
            end
          end
        end
        if r and not r.scratched then
          buttons[rIdx].repaint = function(foc) paintHistRow(foc, true) end
        end
        paintHistRow(inLaps and (focusIdx == rIdx), false)
        curY = curY + 34
        -- Half-row zigzag Break divider (20px tall, same C_SURF background, no borders, no pill)
        local bSec = rowSp and rowSp.breakSec or 0
        if bSec > 0 and i < cnt and curY + 20 <= 240 then
          local by = curY
          local bLbl = "Break"
          if bSec >= 60 then
            local bm = math.floor(bSec / 60)
            local bs = bSec % 60
            bLbl = (bs > 0) and string.format("Break  %dm %ds", bm, bs) or string.format("Break  %dm", bm)
          elseif bSec > 1 then
            bLbl = string.format("Break  %ds", bSec)
          end
          local tw = measureTextW(bLbl, SMLSIZE, true)
          local midX = 8 + math.floor(rowW / 2)
          local gapHalf = math.floor(tw / 2) + 10
          drawZigzag(14, midX - gapHalf, by + 10, C_BORD_HI)
          drawZigzag(midX + gapHalf, 8 + rowW - 14, by + 10, C_BORD_HI)
          lcd.drawText(midX, vcenter(by, 20, FH_SML), bLbl, C_TEXT2 + CENTER + SMLSIZE)
          curY = curY + 20
          prevHadBreak = true
        end
      end
      me.histDrawnRows = drawnRows
      -- Clamp focusIdx inside visible rows when a Break reduces drawnRows from 5 -> 4
      if inLaps and (me.histRowLastBtn or 0) > 0 and (focusIdx or 0) > me.histRowLastBtn then
        focusIdx = me.histRowLastBtn
      end
      if hasBar then
        local bx, by, bw, bh = 467, 42, 4, 198
        lcd.drawFilledRectangle(bx, by, bw, bh, C_SURF)
        local thumbH = math.max(22, math.floor((bh - 2) * vis / tot))
        local thumbY = by + 1 + math.floor(((bh - 2) - thumbH) * sc / math.max(1, maxSc))
        lcd.drawFilledRectangle(bx, thumbY, bw, thumbH, C_BORD_HI)
      end
    end
  end

  local focLap = (tab == 3 and listActive == "laps" and buttons[focusIdx] and buttons[focusIdx].lap) or nil
  local scrHint = (not armedNow and focLap ~= nil and focLap.scratched == true)
  local msg = (toastMsg ~= "" and now < toastUntil) and toastMsg
    or (armedNow and (collisionNow and "DISARM IMMEDIATELY  |  Co-pilot active on " .. me.ch or "LOCKED (ARMED)  |  Disarm to unlock touchscreen & keys"))
    or (scrHint and "Hold ENTER to delete")
    or (tab == 0 and "Select a section above  |  Open Profile to sign out"
      or (me.chShared and "Practice Pilot  |  Arming claims shared-channel lap tracking"
        or ("Practice Pilot  |  Live lap timing on " .. me.ch)))
  lcd.drawFilledRectangle(0, 248, LCD_W, 24, C_SURF)
  lcd.drawFilledRectangle(0, 248, LCD_W, 1, C_BORDER)
  lcd.drawText(12, vcenter(248, 24, FH_SML), msg, ((now < toastUntil or scrHint) and C_ACCENT or (armedNow and (collisionNow and C_BAD or C_ACCENT) or C_MUTED)) + SMLSIZE)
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
  if me.deleteLapConfirm then
    if event == EVT_VIRTUAL_EXIT then
      me.deleteLapConfirm = nil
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
  if me.clearLapsConfirm then
    if event == EVT_VIRTUAL_EXIT then
      me.clearLapsConfirm = false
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
  if me.bandModal then
    if event == EVT_VIRTUAL_EXIT then
      me.bandModal = false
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
    elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 3 and listActive == "laps" then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        me.deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
        uiDirty = true
      end
    end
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
  if me.shareConfirm then
    if event == EVT_VIRTUAL_EXIT then
      me.shareConfirm = nil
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
    elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 3 and listActive == "laps" then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        me.deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
        uiDirty = true
      end
    end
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

  if tab == 5 and _P.isPilotSettingsEditing() and not kbMode and not wifiMgr.open then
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
      wifiMgr.open = false
      wifiMgr.moreOpen = false
      wifiMgr.srvIpOpen = false
      wifiMgr.autoClose = false
      wifiMgr.listActive = false
      focusIdx = IS_COLOR and 0 or 1
      lastPollTick = 0
      return false
    end
    if listActive then
      listRefocus = listActive
      listActive = nil
      uiDirty = true
      return false
    end
    if isDiscoveringInitial() then return true end
    if wizMode then
      if wizStep == 3 then
        wizStep = 1
        lastPollTick = 0
        return false
      elseif me.switchingPilot then
        wizMode = false
        me.switchingPilot = false
        return false
      elseif me.claimFromSignIn and me.uidBound and me.boundName ~= "" then
        me.claimFromSignIn = false
        claimMode = false
        wizMode = false
        focusIdx = 0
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
    if me.identityConfirmed and not me.sessConfirmed then
      me.identityConfirmed = false
      focusIdx = 0
      lastPollTick = 0
      return false
    end
    if tab > 0 then goBack(); return false end
    me.sessConfirmed = false
    listActive = nil
    focusIdx = 0
    lastPollTick = 0
    return false
  end

  if not wifiMgr.open and not wizMode and not claimMode and not kbMode and not isDiscoveringInitial() and me.sessConfirmed then
    if EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE then listActive = nil; navTo((tab >= 5 or tab == 0) and 1 or (tab + 1), true); return false end
    if EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE then listActive = nil; navTo((tab <= 1) and 5 or (tab - 1), true); return false end
  end

  -- Live finger-drag swipe scrolling for My Laps and Claim lists
  if IS_COLOR and touch and not kbMode and not wifiMgr.open and not errModal then
    local curSc, maxSc, rH, minY, maxY, applySc
    if (wizMode or claimMode) and (me.claimTotal or 0) > 5 then
      curSc, maxSc, rH, minY, maxY = me.claimScroll or 0, math.max(0, (me.claimTotal or 0) - 5), 30, 76, 232
      applySc = function(n) me.claimScroll = n; lastPollTick = 0 end
    elseif tab == 0 and me.sessConfirmed and not claimMode and not wizMode then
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
    elseif tab == 3 and me.sessConfirmed then
      local tot = math.max(me.histTotal or 0, me.myLapCount or 0)
      curSc, maxSc, rH, minY, maxY = me.histScroll or 0, math.max(0, tot - 5), 34, 42, 242
      applySc = function(n) me.histScroll = n; lastPollTick = 0 end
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
    elseif tab == 3 then
      local tot = math.max(me.histTotal or 0, me.myLapCount or 0)
      local maxSc = math.max(0, tot - 5)
      if touch.swipeUp and (me.histScroll or 0) < maxSc then
        me.histScrollDir = 1
        me.histScroll = math.min(maxSc, (me.histScroll or 0) + 3)
        ensureHistBase(me.histScroll)
        lastPollTick = 0
        uiDirty = true
        return false
      elseif touch.swipeDown and (me.histScroll or 0) > 0 then
        me.histScrollDir = -1
        me.histScroll = math.max(0, (me.histScroll or 0) - 3)
        ensureHistBase(me.histScroll)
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
    elseif listActive == "laps" then
      local tot = math.max(me.histTotal or 0, me.myLapCount or 0)
      local visRows = me.histDrawnRows or 5
      if curB and curB.isHistRow and curB.rowPos >= visRows then
        if (me.histScroll or 0) + visRows < tot then
          me.histScrollDir = 1
          me.histScroll = (me.histScroll or 0) + 1
          ensureHistBase(me.histScroll)
          if not (me.lapCache and me.lapCache[me.histScroll + visRows + 3]) then lastPollTick = 0 end
          uiDirty = true
        end
      elseif curB and curB.isHistRow and focusIdx < (me.histRowLastBtn or #buttons) then
        focusIdx = focusIdx + 1
      elseif (me.histRowFirstBtn or 0) > 0 then
        focusIdx = me.histRowFirstBtn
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
    elseif listActive == "laps" then
      if curB and curB.isHistRow and curB.rowPos <= 1 then
        if (me.histScroll or 0) > 0 then
          me.histScrollDir = -1
          me.histScroll = (me.histScroll or 0) - 1
          ensureHistBase(me.histScroll)
          if not (me.lapCache and me.lapCache[math.max(0, me.histScroll - 4)]) then lastPollTick = 0 end
          uiDirty = true
        end
      elseif curB and curB.isHistRow and focusIdx > (me.histRowFirstBtn or 1) then
        focusIdx = focusIdx - 1
      elseif (me.histRowFirstBtn or 0) > 0 then
        focusIdx = me.histRowFirstBtn
      end
    else
      focusIdx = _N.cycleWheel(buttons, focusIdx, event, false)
    end
  elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if tab == 3 and listActive == "laps" then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        me.deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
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
    me.cPurple  = rgb(192, 132, 252)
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
    me.lapCache = {}
    me.splitCache = {}
    me.histTotal = 0
    me.histScroll = 0
    me.histBase = -1
    me.selLap = nil
    me.bandModal = false
  end
  if unifiedMode then
    splashDone = true
    hasEverConnected = true
    lastServerTick = bootTick
    if opts and opts.fastPoll then bootTick = bootTick - 12 end
    wifiMgr.open = false
    wifiMgr.startup = false
    claimMode = false
    wizMode = false
    onboardingChecked = true
    me.identityConfirmed = true
    me.sessConfirmed = true
    if opts.mySlot and opts.mySlot > 0 then me.slot = opts.mySlot end
    if opts.myName and opts.myName ~= "" then me.boundName = opts.myName; me.name = opts.myName; me.uidBound = true end
    tab = 0
  end
  lastArmedState = isQuadArmed(true)
  me._uiArmed = isQuadArmed()
  _P.logInit("PP")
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
    lastPollTick = 0
    uiDirty = true
  end
  if not splashDone then
    if (now - bootTick) >= SPLASH_TICKS then
      splashDone = true
      wifiMgr.splashPts = nil
      wifiMgr.startup = true
      openWifiManager(true)
      uiDirty = true
      if collectgarbage then pcall(collectgarbage, "collect") end
    end
  end
  if not splashDone then
    if (now - bootTick) >= 12 then pollTelemetry() end
    if event == EVT_VIRTUAL_EXIT then return 1 end
    if IS_COLOR and not uiDirty and (now - lastDrawTick) < 15 then
      return 0
    end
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
    if not me.sessConfirmed then return "BACK_TO_EVENTS" end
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
