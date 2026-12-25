-- TNS|SlapRF: Practice - Pilot|TNE
-- SlapRF Practice Pilot (128x64 mono): Self Check-In -> Pilot -> Channel -> MY LAPS | CHANNELS | HISTORY

local BP_ADDR    = 0xCE
local RADIO_ADDR = 0xEA
local CRSF_WRITE = 0x2D

local PAGE_BP_PASS    = 0x0E
local PAGE_BP_WIFI    = 0x0F
local PAGE_BP_LINK    = 0x10
local PAGE_PILOT_MAIN = 0x15
local PAGE_PILOT_HIST = 0x16
local PAGE_CLAIM_UID  = 0x1A
local PAGE_ERROR      = 0x1E

local HB_OFFSET_BIT    = 0x40
local ARMED_OFFSET_BIT = 0x20
local lastNoticeSeq    = -1

-- Lap Voice Announcer (shared /LOGS/slaprf_audio.txt with Color app)
local LAP_AUDIO_PATH = "/LOGS/slaprf_audio.txt"
local lapAudioCache = nil

local function getLapAudioMode()
  if lapAudioCache ~= nil then return lapAudioCache end
  lapAudioCache = 2
  if io and io.open then
    pcall(function()
      local f = io.open(LAP_AUDIO_PATH, "r")
      if not f then return end
      local raw = ""
      if type(f) == "userdata" and type(f.read) == "function" then
        raw = f:read(4) or ""; if type(f.close) == "function" then f:close() end
      elseif io.read then
        raw = io.read(f, 4) or ""; if io.close then io.close(f) end
      end
      local v = tonumber(string.match(raw, "(%d)"))
      if v == 0 or v == 1 or v == 2 then lapAudioCache = v end
    end)
  end
  return lapAudioCache
end

local function setLapAudioMode(mode)
  local m = (mode == 0 or mode == 1 or mode == 2) and mode or 2
  lapAudioCache = m
  if io and io.open then
    pcall(function()
      local f = io.open(LAP_AUDIO_PATH, "w")
      if not f then return end
      local s = tostring(m)
      if type(f) == "userdata" and type(f.write) == "function" then
        f:write(s); if type(f.close) == "function" then f:close() end
      elseif io.write then
        io.write(f, s); if io.close then io.close(f) end
      end
    end)
  end
end

local function beepCrossing()
  if getLapAudioMode() == 0 then return end
  if playTone then playTone(1860, 115, 0, PLAY_NOW or 0) end
end

local function announceLap(lastCs, pbCs, laps)
  local mode = getLapAudioMode()
  if mode == 0 or not lastCs or lastCs <= 0 then return end
  local isPb = (pbCs and pbCs > 0 and lastCs <= pbCs and (laps or 0) > 1)
  if playTone then
    if isPb then playTone(1560, 80, 25, PLAY_NOW or 0); playTone(2180, 120, 0)
    else playTone(1860, 115, 0, PLAY_NOW or 0) end
  end
  if mode >= 2 and playNumber then
    local sec = math.floor(lastCs / 100)
    local rem = lastCs % 100
    playNumber(sec, 0, 0)
    if rem > 0 and rem < 10 then playNumber(0, 0, 0); playNumber(rem, 0, 0)
    elseif rem >= 10 then playNumber(rem, 0, 0) end
  end
end

local CMD_POLL             = 0x01
local CMD_BP_WIFI_SCAN     = 0x02
local CMD_BP_WIFI_JOIN_IDX = 0x03
local CMD_BP_WIFI_SET_SSID = 0x04
local CMD_BP_WIFI_JOIN_MAN = 0x05
local CMD_BP_WIFI_FORGET   = 0x06
local CMD_BP_SET_AUTH      = 0x07
local CMD_BP_SET_SERVER_IP = 0x08
local CMD_BP_WIFI_RECALL   = 0x09
local CMD_BP_WIFI_ATOMIC   = 0x0B
local CMD_PILOT_CLAIM      = 0x40
local CMD_PILOT_UNBIND     = 0x41
local CMD_PILOT_SYNC_VTX   = 0x43
local CMD_PILOT_CLAIM_CH   = 0x47
local CMD_PILOT_TOGGLE_PIT = 0x48
local CMD_PILOT_SCRATCH    = 0x49
local CMD_PILOT_CREATE     = 0x4A
local CMD_PILOT_ARM_STATE  = 0x4C
local CMD_PILOT_DELETE_LAP = 0x4F
local CMD_PILOT_FILTER     = 0x4D
local CMD_PILOT_JOIN_EVENT = 0x4E

local BAND_CHARS = { "R", "F", "E", "A", "I", "B" }
local R_FREQ = { 5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917 }
local FREQ_TABLE = {
  R_FREQ,
  { 5740, 5760, 5780, 5800, 5820, 5840, 5860, 5880 },
  { 5705, 5685, 5665, 5645, 5885, 5905, 5925, 5945 },
  { 5865, 5845, 5825, 5805, 5785, 5765, 5745, 5725 },
  { 5362, 5399, 5436, 5473, 5510, 5547, 5584, 5621 },
  { 5733, 5752, 5771, 5790, 5809, 5828, 5847, 5866 },
}
local KB_MODES = {
  [1] = { lbl = "abc", cs = "abcdefghijklmnopqrstuvwxyz0123456789 " },
  [2] = { lbl = "ABC", cs = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 " },
  [3] = { lbl = "#+=", cs = "-_.:/@!#$%&*+=?()[]{}<>~'\"\\|^,;0123456789 " },
}
local kbCursor, kbEditing, kbEditPrev, kbEditPrevCur = 1, false, nil, 1
local CLAIM_VIS = 4
local CH_VIS = 6
local SPLASH_TICKS = 130

-- ===== State (all locals declared up-front so every function below sees them) =====
local tab = 0        -- 0=MENU, 1=MY LAPS, 2=CHANNELS, 3=HISTORY, 4=PROFILE
local unifiedMode = false
local canDirect = false
local switchViewReq = nil
local histSub = 1    -- 1=MY RECENT, 2=FASTEST
local chTop = 0
local focusIdx = 1
local listActive = nil
local listEnterFocus = false
local listRefocus = nil
local buttons = {}

local errModal = nil
local unpairConfirm = false
local lastErrSeq = 0
local claimMode = false
local wizMode = false
local wizStep = 1    -- 1=pilot list, 3=pick channel
local onboardingChecked = false
local pendingStepAfterClaim = 0
local kbMode = nil   -- nil|"callsign"|"filter"|"wifi_pass"|"wifi_ssid"|"wifi_manual_pass"|"server_ip"|"server_auth"
local kbText = ""
local kbLayer = 2
local monoCharIdx = 1

local bootTick = 0
local splashDone = false
local hasEverConnected = false
local lastServerTick = 0
local lastBpTick = 0
local bpWifiState = 0
local bpIp = "0.0.0.0"
local bpSsid = ""
local bpFlags = 0
local bpServerIp = ""
local wasOfflineOverlay = false
local lastVtxSeq = -1
local lastArmedState = false
local collisionWarnTick = 0

local nextSeq = 1
local txRetry = nil
local bpTxRetry = nil
local lastPollTick = 0
local toastMsg = ""
local toastUntil = 0

local wifiMgr = {
  open = false, offset = 0, total = 0, savedCount = 0,
  scanning = false, savedView = false, connecting = false, serverKnown = false,
  autoClose = false, joinPhase = 0, joinSsid = "", joinStartTick = 0, connectedUntilTick = 0,
  pollAlt = 0, selIdx = 0, selSsid = "", selSaved = false, atomicJoin = false,
  awaitingPass = false, awaitingUntil = 0, lastPushTick = -1, refreshUntilTick = 0, retryUntilTick = 0,
  rows = {
    { present=false, secured=false, saved=false, connected=false, connecting=false, ssid="" },
    { present=false, secured=false, saved=false, connected=false, connecting=false, ssid="" },
  },
}

local me = {
  slot = 0, name = "PILOT", ch = "PIT", freq = 0,
  onTrack = false, isNewPb = false, inSess = false, hasElrs = false,
  chShared = false, otherArmed = false,
  identityConfirmed = false, sessConfirmed = false, hasActivePrac = false, pracRunning = false, pracPaused = false,
  uidBound = false, boundName = "", sessName = "", sessPilotCount = 0, sessTotalLaps = 0,
  elrsUid = "", ackSeq = 0,
  laps = 0, lastCs = 0, pbCs = 0, best3Cs = 0,
  rbSlots = {},
  myLapCount = 0, histTotal = 0, histScroll = 0,
  myLaps = {},
  leaderCount = 0, myLeaderRow = 0,
  leaders = {},
  claimTotal = 0, claimScroll = 0, claimFilter = "", claimCache = {},
  shareConfirm = nil, chNameAlt = 0,
}
for i = 1, 8 do me.rbSlots[i] = { st=0, who="", whoFull="", youArm=false, othArm=false } end
for i = 1, 3 do me.myLaps[i] = { idLo=0, idHi=0, num=0, scratched=false, pb=false, cs=0 } end
for i = 1, 4 do me.leaders[i] = { name="---", pbCs=0 } end

-- ===== Helpers =====
local function clipStr(s, n)
  if not s then return "" end
  if #s <= n then return s end
  return string.sub(s, 1, n)
end

local function setToast(msg, dur)
  toastMsg = msg
  toastUntil = getTime() + (dur or 140)
end

local function isQuadArmed()
  if getValue and (tonumber(getValue("sim_unlock")) or 0) > 150 then return false end
  if me and me.simFlying then return true end
  local v = getValue("ch5")
  return type(v) == "number" and v > 150
end

local function isLinkOnline(now)
  return (lastServerTick > 0) and ((now - lastServerTick) < 420)
end

local function isOfflineOverlayActive(now)
  if wifiMgr.open or not hasEverConnected then return false end
  return not isLinkOnline(now)
end

local function fmtCs(cs)
  if not cs or cs <= 0 then return "--" end
  return string.format("%.2fs", cs / 100.0)
end

local function resetClaimList()
  me.claimCache = {}
  me.claimScroll = 0
end

local function openKeyboard(mode, initial)
  kbMode = mode
  kbText = initial or ""
  kbLayer = (mode == "callsign") and 2 or 1
  kbCursor = #kbText + 1
  kbEditing = false
  kbEditPrev = nil
  kbEditPrevCur = kbCursor
  wifiMgr.awaitingPass = false
  focusIdx = 1
end

local function showErrorModal(title, msg)
  errModal = {
    title = clipStr((title and title ~= "") and title or "ACTION ERROR", 20),
    msg = (msg and msg ~= "") and msg or "Request could not be completed",
  }
  focusIdx = 1
  if playTone then playTone(360, 130, 0) end
end

local function splitModalLines(msg, n)
  if #msg <= n then return msg, nil end
  local cut = n
  for i = n, math.max(1, n - 10), -1 do
    if string.sub(msg, i, i) == " " then cut = i - 1; break end
  end
  local l2 = string.gsub(string.sub(msg, cut + 1), "^%s+", "")
  return string.sub(msg, 1, cut), clipStr(l2, n)
end

local function pushCRSF(seq, cmd, a0, a1, extraStr)
  if not crossfireTelemetryPush then return false end
  local now = getTime()
  if seq == 0 and cmd == CMD_POLL and wifiMgr.lastPushTick == now then return false end
  local pkt = { BP_ADDR, RADIO_ADDR, 0x53, 0x12, seq, cmd, a0 or 0, a1 or 0 }
  if extraStr and #extraStr > 0 then
    for i = 1, math.min(#extraStr, 48) do pkt[#pkt + 1] = string.byte(extraStr, i) end
  end
  local ok = crossfireTelemetryPush(CRSF_WRITE, pkt)
  if ok ~= false then wifiMgr.lastPushTick = now end
  return ok ~= false
end

local function sendBpCmd(cmd, a0, a1, label, extraStr, onAckFn, silent)
  local now = getTime()
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  local ok = pushCRSF(seq, cmd, a0, a1, extraStr)
  bpTxRetry = { seq=seq, cmd=cmd, a0=a0 or 0, a1=a1 or 0, extra=extraStr, left=6, busyLeft=30,
    nextTick = ok and (now + 22) or (now + 2), onAck = onAckFn }
  if label and label ~= "" then setToast(label, 130) end
  if not silent and playTone then playTone(1240, 35, 0) end
  lastPollTick = now
end

local function sendCmd(cmd, a0, a1, label, extraStr)
  local now = getTime()
  if not isLinkOnline(now) then
    lastPollTick = 0
    if hasEverConnected and not isOfflineOverlayActive(now) then
      showErrorModal("NOT CONNECTED", "Waiting for SlapRF server link")
    end
    return
  end
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  local ok = pushCRSF(seq, cmd, a0, a1, extraStr)
  txRetry = { seq=seq, cmd=cmd, a0=a0 or 0, a1=a1 or 0, extra=extraStr, label=label, left=5, busyLeft=30,
    nextTick = ok and (now + 32) or (now + 2) }
  lastPollTick = now
  if label and label ~= "" then setToast(label, 130) end
  if playTone then playTone(1240, 40, 0) end
end

local function openWifiManager()
  wifiMgr.open = true
  wifiMgr.offset = 0
  wifiMgr.autoClose = false
  wifiMgr.joinPhase = 0
  wifiMgr.joinSsid = ""
  listActive = nil
  kbMode = nil
  errModal = nil
  focusIdx = 1
  sendBpCmd(CMD_BP_WIFI_SCAN, 0, 0, "Scanning Wi-Fi...")
end

-- ===== Poll routing =====
local function nextClaimPollOffset()
  local sc = me.claimScroll or 0
  local tot = me.claimTotal or 0
  local cache = me.claimCache
  for k in pairs(cache) do
    if k < sc - 5 or k > sc + CLAIM_VIS + 5 then cache[k] = nil end
  end
  for i = sc, math.min(math.max(tot - 1, sc), sc + CLAIM_VIS - 1) do
    if not cache[i] then return math.floor(i / 5) * 5 end
  end
  if sc + CLAIM_VIS < tot then
    local ahead = math.floor((sc + CLAIM_VIS) / 5) * 5
    if not cache[ahead] then return ahead end
  end
  return math.floor(sc / 5) * 5
end

local function activePageId()
  if claimMode or (wizMode and wizStep == 1) then return PAGE_CLAIM_UID end
  if not me.identityConfirmed or not me.sessConfirmed or pendingStepAfterClaim > 0 then return PAGE_PILOT_MAIN end
  if not wizMode and tab == 3 then return PAGE_PILOT_HIST end
  return PAGE_PILOT_MAIN
end

local function activeBaseOffset()
  if claimMode or (wizMode and wizStep == 1) then return nextClaimPollOffset() end
  if not me.identityConfirmed or not me.sessConfirmed then return 3 end
  if pendingStepAfterClaim > 0 then return 0 end
  if not wizMode and not claimMode and tab == 1 then return 4 end
  if not wizMode and tab == 3 then return 0x80 + bit32.band(me.histScroll or 0, 0x1F) end
  if not wizMode and tab == 4 then return 2 end
  if wizMode or tab == 2 then
    me.chNameAlt = 1 - me.chNameAlt
    return me.chNameAlt
  end
  return 0
end

local function composePollOffset(baseOff, now, fast)
  local off = bit32.band(baseOff or 0, 0x9F)
  if bit32.band(math.floor(now / (fast and 55 or 100)), 1) == 1 then off = bit32.bor(off, HB_OFFSET_BIT) end
  if isQuadArmed() then off = bit32.bor(off, ARMED_OFFSET_BIT) end
  return off
end

-- ===== Telemetry parsing =====
local function readAscii(d, idx, len)
  local t = {}
  for i = 0, len - 1 do
    local b = d[idx + i]
    if not b or b == 0 then break end
    if b >= 32 and b <= 126 then t[#t + 1] = string.char(b) end
  end
  local s = string.gsub(table.concat(t), "%s+$", "")
  return s
end

local function decodeCh(bc)
  local band = bit32.band(bit32.rshift(bc, 4), 0x07)
  local ch = bit32.band(bc, 0x0F)
  if BAND_CHARS[band] and ch > 0 then return BAND_CHARS[band] .. tostring(ch) end
  return "PIT"
end

local function handleAck(ack)
  if ack == 0 then return end
  me.ackSeq = ack
  if txRetry and txRetry.seq == ack then txRetry = nil end
  if not txRetry and nextSeq == ack then nextSeq = (ack % 250) + 1 end
end

local function markServer()
  hasEverConnected = true
  lastServerTick = getTime()
end

local function parseMainPage(d)
  if #d < 56 then return end
  markServer()
  if not me.claimFromSignIn then claimMode = false end
  local sub = d[6] or 0
  if sub == 0xFD then -- Practice session info (Step 1)
    local fl = d[5] or 0
    me.hasActivePrac = bit32.btest(fl, 0x01)
    me.pracRunning   = bit32.btest(fl, 0x02)
    me.pracPaused    = bit32.btest(fl, 0x04)
    me.uidBound      = bit32.btest(fl, 0x10)
    handleAck(d[7] or 0)
    me.sessPilotCount = d[8] or 0
    me.sessTotalLaps  = (d[10] or 0) + (d[11] or 0) * 256
    me.sessName = readAscii(d, 12, 24)
    me.boundName = readAscii(d, 36, 16)
    if not me.identityConfirmed and not me.uidBound then
      claimMode = true
      wizMode = true
      wizStep = 1
      resetClaimList()
      focusIdx = 1
      lastPollTick = 0
    end
    return
  elseif sub == 0xFE then -- Pilot profile
    local fl = d[5] or 0
    handleAck(d[7] or 0)
    local nm = readAscii(d, 10, 16)
    if nm ~= "" then me.name = nm end
    local b = bit32.btest(fl, 0x01) and 26 or (bit32.btest(fl, 0x02) and 32 or 0)
    me.hasElrs = b > 0
    me.elrsUid = b > 0 and string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[b] or 0, d[b+1] or 0, d[b+2] or 0, d[b+3] or 0, d[b+4] or 0, d[b+5] or 0) or ""
    return
  elseif sub == 0xFF then -- Full channel owner names
    handleAck(d[7] or 0)
    for ch = 1, 8 do me.rbSlots[ch].whoFull = readAscii(d, 9 + (ch - 1) * 6, 6) end
    return
  end

  local fl = d[5] or 0
  me.sessRunning = bit32.btest(fl, 0x01)
  me.onTrack    = bit32.btest(fl, 0x02)
  me.isNewPb    = bit32.btest(fl, 0x04)
  me.inSess     = bit32.btest(fl, 0x08)
  me.hasElrs    = bit32.btest(fl, 0x10)
  me.chShared   = bit32.btest(fl, 0x20)
  me.otherArmed = bit32.btest(fl, 0x80)
  me.slot = sub
  local rawBc = d[7] or 0
  me.simFlying = bit32.btest(rawBc, 0x80)
  me.ch = decodeCh(rawBc)
  local ft = FREQ_TABLE[bit32.band(bit32.rshift(rawBc, 4), 0x07)]
  me.freq = (ft and ft[bit32.band(rawBc, 0x0F)]) or 0
  local vSeq = d[8] or 0
  if lastVtxSeq >= 0 and vSeq ~= lastVtxSeq and me.ch ~= "PIT" then setToast("VTX synced " .. me.ch, 170) end
  lastVtxSeq = vSeq
  handleAck(d[9] or 0)
  local nm = readAscii(d, 11, 7)
  if nm ~= "" then me.name = nm end
  me.laps = d[18] or 0
  me.lastCs = (d[19] or 0) + (d[20] or 0) * 256
  me.pbCs = (d[21] or 0) + (d[22] or 0) * 256
  me.best3Cs = (d[23] or 0) + (d[24] or 0) * 256
  local crossCnt = nil
  if (d[25] or 0) == 0xFD then
    local laps16 = (d[40] or 0) + (d[41] or 0) * 256
    if laps16 > 0 or me.laps == 0 then me.laps = laps16 end
    crossCnt = d[56] or 0
  else
    for ch = 1, 8 do
      local base = 25 + (ch - 1) * 4
      local rawSt = d[base] or 0
      local sl = me.rbSlots[ch]
      sl.st = bit32.band(rawSt, 0x07)
      sl.youArm = bit32.btest(rawSt, 0x40)
      sl.othArm = bit32.btest(rawSt, 0x80)
      sl.who = readAscii(d, base + 1, 3)
    end
  end
  local lapAnnounced = false
  if me.lastAnnouncedLaps == nil or me.laps == 0 then
    me.lastAnnouncedLaps = me.laps
  elseif me.laps ~= me.lastAnnouncedLaps then
    me.lastAnnouncedLaps = me.laps
    if tab == 1 and me.sessConfirmed and not claimMode and me.lastCs > 0 then
      announceLap(me.lastCs, me.pbCs, me.laps)
      lapAnnounced = true
    end
  end
  if crossCnt ~= nil then
    if me.lastCrossCount == nil or crossCnt == 0 then
      me.lastCrossCount = crossCnt
    elseif crossCnt ~= me.lastCrossCount then
      me.lastCrossCount = crossCnt
      if (not lapAnnounced) and tab == 1 and me.sessConfirmed and not claimMode then
        beepCrossing()
      end
    end
  end

  if pendingStepAfterClaim > 0 then
    wizMode = true
    wizStep = pendingStepAfterClaim
    pendingStepAfterClaim = 0
    kbMode = nil
    chTop = 0
    focusIdx = 1
  elseif not onboardingChecked then
    onboardingChecked = true
    if not me.inSess or (me.ch == "PIT" and me.laps == 0) then
      wizMode = true
      wizStep = 3
      kbMode = nil
      chTop = 0
      focusIdx = 1
    end
  end
end

local function parseHistPage(d)
  if #d < 56 then return end
  markServer()
  claimMode = false
  local cb = d[5] or 0
  me.myLapCount = bit32.band(cb, 0x03)
  me.leaderCount = bit32.band(bit32.rshift(cb, 2), 0x07)
  me.myLeaderRow = bit32.band(bit32.rshift(cb, 5), 0x07)
  handleAck(d[6] or 0)
  if bit32.btest(d[5] or 0, 0x80) then
    local cnt = math.min(8, bit32.band(d[5] or 0, 0x0F))
    me.myLapCount = cnt
    me.histTotal = d[7] or cnt
    for i = 1, cnt do
      local base = 9 + (i - 1) * 6
      local r = me.myLaps[i]
      if not r then r = {}; me.myLaps[i] = r end
      r.idLo = d[base] or 0
      r.idHi = d[base + 1] or 0
      r.num = d[base + 2] or 0
      local lf = d[base + 3] or 0
      r.scratched = bit32.btest(lf, 0x01)
      r.pb = bit32.btest(lf, 0x02)
      r.cs = (d[base + 4] or 0) + (d[base + 5] or 0) * 256
    end
    return
  end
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
  me.histTotal = me.myLapCount
  for i = 1, 4 do
    local base = 25 + (i - 1) * 8
    me.leaders[i].name = readAscii(d, base, 6)
    me.leaders[i].pbCs = (d[base + 6] or 0) + (d[base + 7] or 0) * 256
  end
end

local function parseClaimPage(d)
  if #d < 55 then return end
  markServer()
  onboardingChecked = true
  if me.sessConfirmed and not wizMode then
    claimMode = true
    wizMode = true
    wizStep = 1
    focusIdx = 1
  end
  local isWide = bit32.btest(d[8] or 0, 0x40)
  local stride = isWide and 22 or 9
  local nameLen = isWide and 20 or 7
  local maxCnt = isWide and 2 or 5
  local cnt = math.min(maxCnt, d[5] or 0)
  local respOff = d[6] or 0
  local prevTotal = me.claimTotal
  me.claimTotal = d[7] or 0
  if me.claimTotal ~= prevTotal then
    me.claimCache = {}
    if me.claimScroll > math.max(0, me.claimTotal - CLAIM_VIS) then
      me.claimScroll = math.max(0, me.claimTotal - CLAIM_VIS)
    end
  end
  handleAck(d[9] or 0)
  for i = 1, cnt do
    local base = 11 + (i - 1) * stride
    local slot = d[base] or 0
    if slot > 0 then
      me.claimCache[respOff + i - 1] = { slot = slot, name = readAscii(d, base + 2, nameLen) }
    end
  end
end

local function parseErrorPage(d)
  if #d < 24 then return end
  markServer()
  local eSeq = d[5] or 0
  handleAck(d[9] or 0)
  if eSeq ~= 0 and eSeq == lastErrSeq then return end
  lastErrSeq = eSeq
  pendingStepAfterClaim = 0
  local title = readAscii(d, 10, 12)
  local detail = readAscii(d, 22, 35)
  showErrorModal(title ~= "" and title or "ACTION ERROR", detail ~= "" and detail or "Server rejected command")
end

local function handleBpAck(ack)
  if ack ~= 0 and bpTxRetry and bpTxRetry.seq == ack then
    local cb = bpTxRetry.onAck
    bpTxRetry = nil
    if cb then cb() end
  end
end

local function checkJoinProgress(now)
  if not wifiMgr.open or wifiMgr.joinPhase ~= 1 then return end
  local dt = now - wifiMgr.joinStartTick
  if bpWifiState == 3 and dt >= 150 then
    local failSsid = (wifiMgr.joinSsid ~= "" and wifiMgr.joinSsid) or "Wi-Fi"
    wifiMgr.joinPhase = 0
    wifiMgr.autoClose = false
    showErrorModal("CONNECTION FAILED", "Could not join " .. clipStr(failSsid, 14) .. " - check password")
  elseif bpWifiState == 1 and dt >= 120 then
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
    bpSsid = readAscii(d, 15, math.min(18, #d - 14))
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
  wifiMgr.connecting  = bit32.btest(fl, 0x08)
  if bit32.btest(fl, 0x40) then wifiMgr.atomicJoin = true end
  handleBpAck(d[7] or 0)
  local respOff = d[8] or 0
  local tot = d[9] or 0
  wifiMgr.savedCount = d[10] or 0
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
    r.ssid = r.present and readAscii(d, base + 2, 20) or ""
    if r.present and r.ssid ~= "" then
      wifiMgr.cache[respOff + s - 1] = {
        present = true, secured = r.secured, saved = r.saved, connected = r.connected, connecting = r.connecting, ssid = r.ssid,
      }
    end
    if r.connected and r.ssid ~= "" then bpSsid = r.ssid end
  end
  checkJoinProgress(now)
end

local function pollTelemetry()
  if not crossfireTelemetryPop then return end
  local now = getTime()
  for _ = 1, 8 do
    local cmd, d = crossfireTelemetryPop()
    if cmd == nil then break end
    if cmd == CRSF_WRITE and d and d[1] == RADIO_ADDR and d[2] == BP_ADDR and d[3] == 0x53 then
      local pg = d[4]
      if pg == PAGE_PILOT_MAIN then parseMainPage(d)
      elseif pg == PAGE_PILOT_HIST then parseHistPage(d)
      elseif pg == PAGE_CLAIM_UID then parseClaimPage(d)
      elseif pg == PAGE_ERROR then parseErrorPage(d)
      elseif pg == 0x20 and #d >= 20 then
        markServer()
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
          elseif kd == 2 then showErrorModal(ttl, (m ~= "" and m ~= "---") and m or "Message from Race Director")
          elseif kd == 3 then
            me.identityConfirmed = false; me.sessConfirmed = false; tab = 0; wizMode = false
            setToast("Signed out", 180)
            if unifiedMode then switchViewReq = "BACK_TO_PROFILE" end
          end
        end
      elseif pg == PAGE_BP_WIFI then parseWifiScanPage(d, now)
      elseif pg == PAGE_BP_LINK and #d >= 10 then parseBpLinkPage(d, now)
      elseif pg == PAGE_BP_PASS and #d >= 6 then
        handleBpAck(d[5] or 0)
        if kbMode == "wifi_pass" and wifiMgr.awaitingPass then
          local c = {}
          for i = 1, math.min(48, d[6] or 0) do
            local b = d[6 + i] or 0
            if b >= 32 and b <= 126 then c[#c + 1] = string.char(b) end
          end
          kbText = table.concat(c)
          wifiMgr.awaitingPass = false
        end
      end
    end
  end

  local offlineNow = isOfflineOverlayActive(now)
  if offlineNow ~= wasOfflineOverlay then
    wasOfflineOverlay = offlineNow
    focusIdx = 1
    if offlineNow then
      txRetry = nil
      me.shareConfirm = nil
      if playTone then playTone(300, 160, 0) end
    else
      setToast("Reconnected", 130)
      if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate caches after reconnect/server restart.
      me.claimCache = {}
      lastPollTick = 0
    end
  end

  -- CH5 arm state drives shared-channel lap attribution
  local armedNow = isQuadArmed()
  if armedNow ~= lastArmedState then
    lastArmedState = armedNow
    if isLinkOnline(now) and me.slot > 0 then
      local seq = nextSeq
      nextSeq = (nextSeq % 250) + 1
      pushCRSF(seq, CMD_PILOT_ARM_STATE, armedNow and 1 or 0, 0)
      lastPollTick = 0
    end
  end
  if armedNow and me.otherArmed and (now - collisionWarnTick) >= 180 then
    collisionWarnTick = now
    if playTone then playTone(440, 150, 0) end
  end

  if bpTxRetry then
    if now >= bpTxRetry.nextTick then
      local r = bpTxRetry
      if r.left > 0 then
        if pushCRSF(r.seq, r.cmd, r.a0, r.a1, r.extra) then
          r.left = r.left - 1
          r.nextTick = now + 22
        elseif r.busyLeft > 0 then
          r.busyLeft = r.busyLeft - 1
          r.nextTick = now + 2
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
      setToast("Connected " .. (bpSsid ~= "" and bpSsid or "Wi-Fi"), 150)
      lastPollTick = 0
    elseif (now - lastPollTick) >= ((wifiMgr.joinPhase > 0) and 20 or 35) then
      lastPollTick = now
      wifiMgr.pollAlt = 1 - wifiMgr.pollAlt
      if wifiMgr.joinPhase > 0 and wifiMgr.pollAlt == 1 then
        pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
      else
        local wOff = wifiMgr.offset or 0
        local wCache = wifiMgr.cache or {}
        for i = wOff, math.min((wifiMgr.total or 0) - 1, wOff + 3) do
          if not wCache[i] then wOff = math.floor(i / 2) * 2; break end
        end
        pushCRSF(0, CMD_POLL, PAGE_BP_WIFI, bit32.band(wOff, 0x1F))
      end
    end
    return
  end

  if txRetry then
    if now >= txRetry.nextTick then
      local r = txRetry
      if r.left > 0 and isLinkOnline(now) then
        if pushCRSF(r.seq, r.cmd, r.a0, r.a1, r.extra) then
          r.left = r.left - 1
          r.nextTick = now + 32
        elseif r.busyLeft > 0 then
          r.busyLeft = r.busyLeft - 1
          r.nextTick = now + 2
        else
          txRetry = nil
        end
      else
        txRetry = nil
        if isLinkOnline(now) then showErrorModal("CMD TIMEOUT", "No ACK for " .. clipStr(r.label or "command", 22)) end
      end
    end
    return
  end

  -- Keep polling while typing (wheel typing is slow; skipping polls would trip the offline overlay)
  local fast = (not hasEverConnected) or offlineNow
  local flyingLive = (tab == 1 and me.sessConfirmed and not claimMode and not wizMode and getLapAudioMode() > 0 and (me.sessRunning or isQuadArmed()))
  local pollPeriod = fast and 55 or (flyingLive and 12 or 40)
  if (now - lastPollTick) >= pollPeriod then
    lastPollTick = now
    pushCRSF(0, CMD_POLL, activePageId(), composePollOffset(activeBaseOffset(), now, fast))
  end
end

-- ===== Actions =====
local function startJoin(ssid)
  wifiMgr.autoClose = true
  wifiMgr.joinPhase = 1
  wifiMgr.joinStartTick = getTime()
  wifiMgr.joinSsid = ssid
  wifiMgr.connectedUntilTick = 0
  focusIdx = 1
end

local function joinWithPass(ssid, pass, useSaved)
  startJoin(ssid)
  if wifiMgr.atomicJoin and #ssid > 0 and #ssid <= 32 and (#ssid + #pass) <= 48 then
    sendBpCmd(CMD_BP_WIFI_ATOMIC, #ssid, useSaved, nil, ssid .. pass)
  elseif #ssid > 0 then
    sendBpCmd(CMD_BP_WIFI_SET_SSID, 0, 0, nil, ssid, function()
      sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass, nil, true)
    end)
  else
    sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass)
  end
end

local function submitKeyboardInput()
  local trimmed = string.gsub(string.gsub(kbText, "^%s+", ""), "%s+$", "")
  local m = kbMode
  if m == "filter" then
    kbMode = nil
    me.claimFilter = trimmed
    resetClaimList()
    focusIdx = 1
    sendCmd(CMD_PILOT_FILTER, 0, 0, trimmed ~= "" and ("Filter: " .. clipStr(trimmed, 12)) or "Cleared filter", trimmed)
    lastPollTick = 0
  elseif m == "callsign" then
    if trimmed == "" then showErrorModal("EMPTY CALLSIGN", "Type at least 1 character"); return end
    local fromSignIn = me.claimFromSignIn
    kbMode = nil
    claimMode = false
    wizMode = false
    me.claimFromSignIn = false
    pendingStepAfterClaim = 0
    me.boundName = clipStr(trimmed, 16)
    me.uidBound = true
    me.identityConfirmed = not fromSignIn
    focusIdx = 1
    sendCmd(CMD_PILOT_CREATE, 0, 0x11, "Paired " .. trimmed, trimmed)
    lastPollTick = 0
  elseif m == "wifi_pass" then
    kbMode = nil
    joinWithPass(wifiMgr.selSsid, kbText, (wifiMgr.selSaved and kbText == "") and 1 or 0)
  elseif m == "wifi_ssid" then
    if trimmed == "" then showErrorModal("EMPTY SSID", "Type the 2.4 GHz Wi-Fi name"); return end
    wifiMgr.selSsid = trimmed
    wifiMgr.selSaved = false
    openKeyboard("wifi_manual_pass", "")
  elseif m == "wifi_manual_pass" then
    kbMode = nil
    joinWithPass(wifiMgr.selSsid, kbText, 0)
  elseif m == "server_ip" then
    kbMode = nil
    focusIdx = 1
    if trimmed == "" or string.lower(trimmed) == "auto" then
      sendBpCmd(CMD_BP_SET_SERVER_IP, 1, 0, "Auto LAN discovery", "")
    else
      sendBpCmd(CMD_BP_SET_SERVER_IP, 0, 0, "Target " .. clipStr(trimmed, 18), trimmed)
    end
  elseif m == "server_auth" then
    kbMode = nil
    focusIdx = 1
    if trimmed == "" then
      sendBpCmd(CMD_BP_SET_AUTH, 1, 0, "Cleared login", "")
    else
      sendBpCmd(CMD_BP_SET_AUTH, 0, 0, "Logging in...", trimmed)
    end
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
    if wasStartup then me.identityConfirmed = false; me.sessConfirmed = false end
    focusIdx = 1
    lastPollTick = 0
    return
  end
  if not editPass and not r.secured then
    startJoin(r.ssid)
    sendBpCmd(CMD_BP_WIFI_JOIN_IDX, absIdx, 2, nil, r.ssid)
  elseif not editPass and r.saved then
    startJoin(r.ssid)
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

local function selectExistingPilot(c)
  if not c or c.slot <= 0 then return end
  local fromSignIn = me.claimFromSignIn
  claimMode = false
  wizMode = false
  me.claimFromSignIn = false
  pendingStepAfterClaim = 0
  me.boundName = c.name
  me.uidBound = true
  me.identityConfirmed = not fromSignIn
  focusIdx = 1
  sendCmd(CMD_PILOT_CLAIM, c.slot, 0x12, "Paired " .. c.name)
  lastPollTick = 0
end

local function selectPracticeChannelInWizard(ch)
  wizMode = false
  claimMode = false
  kbMode = nil
  tab = 0
  focusIdx = 1
  sendCmd(CMD_PILOT_CLAIM_CH, 0x10 + ch, 0, "Joined on R" .. tostring(ch))
  lastPollTick = 0
end

local function slotWho(sl)
  if sl.whoFull ~= "" then return sl.whoFull end
  return sl.who
end

local function pickChannel(ch, inWiz)
  local sl = me.rbSlots[ch]
  if sl.st == 2 or sl.st == 4 then
    local nm = slotWho(sl)
    me.shareConfirm = { ch = ch, who = nm ~= "" and nm or "another pilot", inWizard = inWiz }
    focusIdx = 1
  elseif inWiz then
    selectPracticeChannelInWizard(ch)
  elseif sl.st == 1 or sl.st == 3 then
    sendCmd(CMD_PILOT_TOGGLE_PIT, 0, 0, "Released R" .. ch)
  else
    sendCmd(CMD_PILOT_CLAIM_CH, 0x10 + ch, 0, "Using R" .. ch)
  end
end

local function clearPilotState()
  me.slot = 0
  me.uidBound = false
  me.boundName = ""
  me.elrsUid = ""
  me.hasElrs = false
  me.ch = "PIT"
  me.freq = 0
  me.onTrack = false
  me.chShared = false
  me.otherArmed = false
  me.isNewPb = false
  me.laps = 0
  me.lastCs = 0
  me.pbCs = 0
  me.best3Cs = 0
  me.claimFilter = ""
  onboardingChecked = false
  resetClaimList()
end

local function checkOut()
  me.identityConfirmed = false
  me.sessConfirmed = false
  tab = 0
  wizMode = false
  claimMode = false
  focusIdx = 1
  sendCmd(CMD_PILOT_UNBIND, 2, 2, "Signed Out")
  lastPollTick = 0
end

local function myStatus(armed)
  if armed and me.otherArmed then return "DISARM!" end
  if not me.onTrack or me.ch == "PIT" then return "--" end
  if armed then return "FLYING " .. me.ch end
  if me.otherArmed then return me.ch .. " IN AIR" end
  if me.chShared then return "SHARING " .. me.ch end
  return "USING " .. me.ch
end

-- ===== 128x64 drawing primitives =====
local function addItem(fn, extra)
  local b = extra or {}
  b.action = fn
  buttons[#buttons + 1] = b
  return focusIdx == #buttons
end

local function drawBtn(x, y, w, h, lbl, fn)
  local foc = addItem(fn)
  if foc then lcd.drawFilledRectangle(x, y, w, h, SOLID) else lcd.drawRectangle(x, y, w, h, SOLID) end
  lcd.drawText(x + math.floor(w / 2), y + math.floor((h - 7) / 2), lbl, SMLSIZE + CENTER + (foc and INVERS or 0))
end

local function drawChevron(x, cy)
  lcd.drawLine(x, cy - 2, x + 2, cy, SOLID, 0)
  lcd.drawLine(x + 2, cy, x, cy + 2, SOLID, 0)
end

local function drawRow(y, w, txt, rtxt, fn, extra, useChev)
  local foc = fn and addItem(fn, extra) or false
  if useChev then
    if foc then drawChevron(2, y + 4) end
    lcd.drawText(8, y + 1, txt, SMLSIZE)
    if rtxt and rtxt ~= "" then lcd.drawText(w - 2, y + 1, rtxt, SMLSIZE + RIGHT) end
  else
    if foc then lcd.drawFilledRectangle(0, y, w, 9, SOLID) end
    local fl = SMLSIZE + (foc and INVERS or 0)
    lcd.drawText(2, y + 1, txt, fl)
    if rtxt and rtxt ~= "" then lcd.drawText(w - 2, y + 1, rtxt, fl + RIGHT) end
  end
  return foc
end

local function drawScrollbar(y, h, top, vis, total)
  if total <= vis then return end
  lcd.drawLine(LCD_W - 1, y, LCD_W - 1, y + h - 1, DOTTED, 0)
  local th = math.max(4, math.floor(h * vis / total))
  local ty = y + math.floor((h - th) * top / math.max(1, total - vis))
  lcd.drawFilledRectangle(LCD_W - 2, ty, 2, th, SOLID)
end

local function drawHeader(left, right, now)
  lcd.drawFilledRectangle(0, 0, LCD_W, 10, SOLID)
  if now and now < toastUntil and toastMsg ~= "" then
    lcd.drawText(2, 1, clipStr(toastMsg, 22), SMLSIZE + INVERS)
    return
  end
  lcd.drawText(2, 1, left, SMLSIZE + INVERS)
  if right and right ~= "" then lcd.drawText(LCD_W - 2, 1, right, SMLSIZE + INVERS + RIGHT) end
end

local function hdrItem(x, w, lbl, fn)
  local foc = addItem(fn)
  if foc then lcd.drawFilledRectangle(x, 1, w, 8, ERASE or 0) end
  lcd.drawText(x + math.floor(w / 2), 1, lbl, SMLSIZE + CENTER + (foc and 0 or INVERS))
end

local function drawModalFrame(title)
  local mx, my, mw, mh = 4, 6, LCD_W - 10, 52
  lcd.drawFilledRectangle(mx, my, mw, mh, ERASE or 0)
  lcd.drawRectangle(mx, my, mw, mh, SOLID)
  lcd.drawFilledRectangle(mx + mw, my + 2, 2, mh, SOLID)
  lcd.drawFilledRectangle(mx + 2, my + mh, mw, 2, SOLID)
  lcd.drawFilledRectangle(mx + 1, my + 1, mw - 2, 9, SOLID)
  lcd.drawText(mx + 3, my + 2, title, SMLSIZE + INVERS)
  return mx, my, mw
end

local function drawTwoBtns(mx, my, mw, l1, f1, l2, f2)
  local bw = math.floor((mw - 12) / 2)
  drawBtn(mx + 4, my + 37, bw, 11, l1, f1)
  drawBtn(mx + 8 + bw, my + 37, bw, 11, l2, f2)
end

local function drawOverlayModal(now)
  local offline = isOfflineOverlayActive(now)
  if not offline and not errModal and not me.shareConfirm and not unpairConfirm and not me.deleteLapConfirm then return end
  buttons = {}
  if offline then
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    local mx, my, mw = drawModalFrame("CONNECTION LOST")
    local d1 = "No server heartbeat"
    if bpWifiState == 2 then d1 = "Not on Wi-Fi yet"
    elseif bpWifiState == 3 then d1 = "Wi-Fi password failed"
    elseif bpWifiState == 0 or bpIp == "0.0.0.0" then d1 = "Wi-Fi connecting..." end
    lcd.drawText(mx + 4, my + 13, d1, SMLSIZE)
    lcd.drawText(mx + 4, my + 23, "Wi-Fi or retry", SMLSIZE)
    local retrying = now < wifiMgr.retryUntilTick
    drawTwoBtns(mx, my, mw, "WI-FI", openWifiManager, retrying and "RETRYING" or "RETRY", function()
      wifiMgr.retryUntilTick = getTime() + 240
      lastPollTick = 0
    end)
  elseif me.deleteLapConfirm then
    local dl = me.deleteLapConfirm
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    local mx, my, mw = drawModalFrame("DELETE LAP?")
    local dlTm = string.format("%d.%02d", math.floor((dl.cs or 0) / 100), (dl.cs or 0) % 100)
    lcd.drawText(mx + 4, my + 13, clipStr("Delete L" .. tostring(dl.num or 0) .. " (" .. dlTm .. ")?", 19), SMLSIZE)
    lcd.drawText(mx + 4, my + 23, "Cannot be undone.", SMLSIZE)
    drawTwoBtns(mx, my, mw, "CANCEL", function() me.deleteLapConfirm = nil; focusIdx = 1 end, "DELETE", function()
      me.deleteLapConfirm = nil
      focusIdx = 1
      sendCmd(CMD_PILOT_DELETE_LAP, dl.idLo, dl.idHi, "Deleted L" .. tostring(dl.num or 0))
      lastPollTick = 0
    end)
  elseif unpairConfirm then
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    local mx, my, mw = drawModalFrame("UNPAIR RADIO?")
    lcd.drawText(mx + 4, my + 13, "Remove bind from", SMLSIZE)
    lcd.drawText(mx + 4, my + 23, "SlapRF profile?", SMLSIZE)
    drawTwoBtns(mx, my, mw, "CANCEL", function() unpairConfirm = false; focusIdx = 1 end, "UNPAIR", function()
      unpairConfirm = false
      me.switchingPilot = true
      me.identityConfirmed = false
      me.sessConfirmed = false
      me.uidBound = false
      me.boundName = ""
      tab = 0
      wizMode = false
      claimMode = true
      focusIdx = 1
      sendCmd(CMD_PILOT_UNBIND, 2, 0, "Unpaired Radio")
      lastPollTick = 0
    end)
  elseif errModal then
    focusIdx = 1
    local mx, my, mw = drawModalFrame(errModal.title)
    local l1, l2 = splitModalLines(errModal.msg, 22)
    lcd.drawText(mx + 4, my + 13, l1, SMLSIZE)
    if l2 and l2 ~= "" then lcd.drawText(mx + 4, my + 23, l2, SMLSIZE) end
    drawBtn(mx + 4, my + 37, mw - 8, 11, "DISMISS", function() errModal = nil; focusIdx = 1 end)
  else
    local sc = me.shareConfirm
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    local mx, my, mw = drawModalFrame("SHARE R" .. sc.ch .. "?")
    lcd.drawText(mx + 4, my + 13, "Share with " .. clipStr(sc.who, 7), SMLSIZE)
    lcd.drawText(mx + 4, my + 23, "Fly one at a time!", SMLSIZE)
    drawTwoBtns(mx, my, mw, "CANCEL", function() me.shareConfirm = nil; focusIdx = 1 end, "SHARE", function()
      me.shareConfirm = nil
      focusIdx = 1
      if sc.inWizard then selectPracticeChannelInWizard(sc.ch)
      else sendCmd(CMD_PILOT_CLAIM_CH, 0x10 + sc.ch, 0, "Sharing R" .. sc.ch) end
    end)
  end
end

local function kbMaxLen()
  local m = kbMode
  return (m == "callsign" or m == "filter") and 12 or ((m == "wifi_pass" or m == "wifi_manual_pass") and 48 or (m == "server_auth" and 44 or 36))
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
  local maxLen = kbMaxLen()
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
  local maxLen = kbMaxLen()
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
    if not overlay and not wifiMgr.open and not kbMode and not wizMode and not claimMode and tab == 3 then
      local b = buttons[(focusIdx >= 1 and focusIdx <= n) and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        me.deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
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
    if not overlay and not wifiMgr.open and not kbMode and not wizMode and not claimMode and tab == 3 then
      local b = buttons[(focusIdx >= 1 and focusIdx <= n) and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        me.deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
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

local function drawKeyboardScreen()
  local m = kbMode
  local isPass = (m == "wifi_pass" or m == "wifi_manual_pass")
  local maxLen = kbMaxLen()
  local hdr = (m == "callsign" and "ADD PILOT") or (m == "filter" and "SEARCH OR ADD")
    or (m == "wifi_ssid" and "HIDDEN SSID") or (isPass and ("PW:" .. clipStr(wifiMgr.selSsid, 12)))
    or (m == "server_ip" and "SERVER IP/HOST") or "SERVER LOGIN"
  local modeLbl = KB_MODES[kbLayer].lbl
  drawHeader(hdr, modeLbl)

  if kbCursor < 1 then kbCursor = 1 end
  if kbCursor > #kbText + 1 then kbCursor = #kbText + 1 end
  local fField = addItem(kbBeginEdit)
  local blinkOn = (math.floor((getTime() or 0) / 45) % 2) == 0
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
  drawBtn(0, 53, w3, 11, modeLbl, function()
    kbLayer = (kbLayer % 3) + 1
  end)
  drawBtn(w3 + 2, 53, w3, 11, "DEL", function()
    wifiMgr.awaitingPass = false
    if #kbText > 0 then
      local delPos = (kbCursor <= #kbText) and kbCursor or #kbText
      kbText = (delPos > 1 and string.sub(kbText, 1, delPos - 1) or "") .. string.sub(kbText, delPos + 1)
      kbCursor = math.max(1, math.min(#kbText + 1, delPos))
    else
      kbMode = nil; kbEditing = false; focusIdx = 1
    end
  end)
  drawBtn((w3 + 2) * 2, 53, LCD_W - (w3 + 2) * 2, 11, isPass and "JOIN" or (m == "filter" and "APPLY" or "SAVE"), submitKeyboardInput)
end

local function drawWifiManagerScreen(now)
  if kbMode then drawKeyboardScreen(); return end
  if wifiMgr.joinPhase > 0 then
    local isConn = (wifiMgr.joinPhase == 2)
    drawHeader(isConn and "WI-FI CONNECTED" or "JOINING WI-FI")
    lcd.drawText(4, 15, clipStr((isConn and bpSsid ~= "") and bpSsid or wifiMgr.joinSsid, 22), SMLSIZE)
    if isConn then
      lcd.drawText(4, 27, "IP " .. ((bpIp ~= "0.0.0.0") and bpIp or "DHCP"), SMLSIZE)
      lcd.drawText(4, 38, wifiMgr.serverKnown and "SlapRF server found" or "Locating SlapRF...", SMLSIZE)
      drawBtn(0, 53, LCD_W, 11, "CONTINUE", function()
        wifiMgr.open = false; wifiMgr.autoClose = false; wifiMgr.joinPhase = 0; lastPollTick = 0; focusIdx = 1
      end)
    else
      lcd.drawText(4, 29, "Connecting...", SMLSIZE)
      drawBtn(0, 53, LCD_W, 11, "CANCEL", function() wifiMgr.joinPhase = 0; wifiMgr.autoClose = false end)
    end
    return
  end
  drawHeader(wifiMgr.savedView and "SAVED WI-FI" or "JOIN WI-FI", wifiMgr.savedView and tostring(wifiMgr.total) or "1/3", now)
  local any = false
  for s = 1, 2 do
    local r = wifiMgr.rows[s]
    if r.present and r.ssid ~= "" and not (wifiMgr.scanning and not wifiMgr.savedView) then any = true; break end
  end
  local vis = 4
  local any = (wifiMgr.total or 0) > 0 and not (wifiMgr.scanning and not wifiMgr.savedView)
  if not any and listActive == "wifi" then listActive = nil end
  local inWifi = any and (listActive == "wifi")
  local boxFoc = false
  if any and not inWifi then
    local idx = #buttons + 1
    if listRefocus == "wifi" then listRefocus = nil; focusIdx = idx end
    boxFoc = addItem(function() listActive = "wifi"; listEnterFocus = true end)
  elseif listRefocus == "wifi" then
    listRefocus = nil
  end
  if any then
    local sc = math.min(math.max(0, wifiMgr.total - vis), wifiMgr.offset or 0)
    wifiMgr.offset = sc
    for s = 1, math.min(vis, wifiMgr.total - sc) do
      local absIdx = sc + s - 1
      local r = wifiMgr.cache and wifiMgr.cache[absIdx] or nil
      local ry = 11 + (s - 1) * 10
      if inWifi and listEnterFocus and s == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
      local function drawWifiIcons(rightX, y, inv)
        if not r then return end
        local ix = rightX
        local lf = inv and (ERASE or 0) or 0
        local rf = inv and (ERASE or 0) or SOLID
        if r.secured then
          local lx = ix - 5
          lcd.drawLine(lx + 1, y + 1, lx + 3, y + 1, SOLID, lf)
          lcd.drawPoint(lx + 1, y + 2, lf)
          lcd.drawPoint(lx + 3, y + 2, lf)
          lcd.drawFilledRectangle(lx, y + 3, 5, 4, rf)
          ix = lx - 3
        end
        if r.connected then
          local cx = ix - 5
          lcd.drawLine(cx, y + 4, cx + 1, y + 5, SOLID, lf)
          lcd.drawLine(cx + 1, y + 5, cx + 4, y + 2, SOLID, lf)
        elseif r.connecting then
          lcd.drawText(ix, y + 1, "..", SMLSIZE + RIGHT + (inv and INVERS or 0))
        end
      end
      if wifiMgr.savedView then
        local rowSsid = r and r.ssid or ""
        local focRow = drawRow(ry, LCD_W - 28, r and clipStr(r.ssid, 13) or "Loading...", "", inWifi and function() if r then selectWifiRow(absIdx, false) end end or nil, { lst = "wifi", pos = s, vis = vis })
        drawWifiIcons(LCD_W - 30, ry, focRow)
        local focDel = inWifi and addItem(function()
          if r then sendBpCmd(CMD_BP_WIFI_FORGET, absIdx, 0, "Forgot " .. clipStr(rowSsid, 10)); wifiMgr.cache = {} end
        end, { lst = "wifi", pos = s, vis = vis }) or false
        if focDel then lcd.drawFilledRectangle(LCD_W - 26, ry - 1, 24, 11, SOLID) else lcd.drawRectangle(LCD_W - 26, ry - 1, 24, 11, SOLID) end
        lcd.drawText(LCD_W - 14, ry + 1, "DEL", SMLSIZE + CENTER + (focDel and INVERS or 0))
      else
        local focRow = drawRow(ry, LCD_W - 4, r and clipStr(r.ssid, 17) or "Loading...", "", inWifi and function() if r then selectWifiRow(absIdx, false) end end or nil, { lst = "wifi", pos = s, vis = vis })
        drawWifiIcons(LCD_W - 6, ry, focRow)
      end
    end
  end
  if boxFoc then
    lcd.drawRectangle(0, 11, LCD_W - 3, 40, SOLID)
  end
  if not any then
    lcd.drawText(4, 24, wifiMgr.scanning and "Scanning 2.4GHz..." or (wifiMgr.savedView and "No saved networks" or "No networks - SCAN"), SMLSIZE)
  end
  drawScrollbar(11, 40, wifiMgr.offset or 0, vis, wifiMgr.total or 0)
  drawBtn(0, 53, 30, 11, "SCAN", function()
    wifiMgr.savedView = false; wifiMgr.offset = 0; wifiMgr.total = 0; wifiMgr.cache = {}; wifiMgr.scanning = true; listActive = nil
    sendBpCmd(CMD_BP_WIFI_SCAN, 0, 0, nil)
  end)
  drawBtn(32, 53, 30, 11, "SSID", function() openKeyboard("wifi_ssid", "") end)
  drawBtn(64, 53, 38, 11, wifiMgr.savedView and "LIST" or "SAVED", function()
    wifiMgr.savedView = not wifiMgr.savedView
    wifiMgr.offset = 0
    wifiMgr.cache = {}
    listActive = nil
    focusIdx = 1
    sendBpCmd(CMD_BP_WIFI_SCAN, wifiMgr.savedView and 1 or 0, 0, nil)
  end)
  drawBtn(104, 53, LCD_W - 104, 11, "IP", function() openKeyboard("server_ip", bpServerIp) end)
end

local function drawSplashScreen(now)
  lcd.drawRectangle(2, 2, LCD_W - 4, LCD_H - 4, SOLID)
  lcd.drawText(math.floor(LCD_W / 2), 10, "SLAPRF", BOLD + CENTER)
  lcd.drawText(math.floor(LCD_W / 2), 25, "PRACTICE - PILOT", SMLSIZE + CENTER)
  local bw = LCD_W - 28
  lcd.drawRectangle(14, 41, bw, 7, SOLID)
  local fillW = math.max(4, math.min(bw - 4, math.floor((bw - 4) * math.max(0, now - bootTick) / SPLASH_TICKS)))
  lcd.drawFilledRectangle(16, 43, fillW, 3, SOLID)
end

local function drawDiscoveryScreen(now)
  local authReq = bit32.btest(bpFlags, 0x10)
  drawHeader(authReq and "LOGIN REQUIRED" or "DISCOVERING SLAPRF")
  local bpOk = (lastBpTick > 0) and ((now - lastBpTick) < 500)
  lcd.drawText(2, 13, "1.Backpack: " .. (bpOk and "OK" or "WAIT"), SMLSIZE)
  local wLine = (bpWifiState == 1 and bpIp ~= "0.0.0.0") and clipStr(bpSsid ~= "" and bpSsid or bpIp, 13)
    or (bpWifiState == 3 and "AUTH ERR" or "JOIN WI-FI")
  lcd.drawText(2, 24, "2.Wi-Fi: " .. wLine, SMLSIZE)
  lcd.drawText(2, 35, "3.Srv: " .. (authReq and "HTTP 401" or (bpServerIp ~= "" and clipStr(bpServerIp, 15) or "auto")), SMLSIZE)
  local w3 = math.floor((LCD_W - 4) / 3)
  drawBtn(0, 53, w3, 11, "WI-FI", openWifiManager)
  drawBtn(w3 + 2, 53, w3, 11, "IP", function() openKeyboard("server_ip", bpServerIp) end)
  drawBtn((w3 + 2) * 2, 53, LCD_W - (w3 + 2) * 2, 11, authReq and "LOGIN" or "SCAN", function()
    if authReq then openKeyboard("server_auth", "") else lastPollTick = 0 end
  end)
end

local function drawIdentityScreen(now)
  drawHeader("PILOT PROFILE", "2/3", now)
  local cx = math.floor(LCD_W / 2)
  lcd.drawRectangle(2, 13, LCD_W - 4, 34, SOLID)
  lcd.drawText(cx, 20, clipStr(me.boundName ~= "" and me.boundName or "Pilot", 16), BOLD + CENTER)
  lcd.drawText(cx, 32, "ELRS radio paired", SMLSIZE + CENTER)
  drawBtn(2, 51, 70, 12, "CONTINUE", function()
    me.identityConfirmed = true
    focusIdx = 1
    lastPollTick = 0
  end)
  drawBtn(75, 51, LCD_W - 77, 12, "NOT ME", function()
    claimMode = true
    wizMode = true
    wizStep = 1
    me.claimFromSignIn = true
    resetClaimList()
    listActive = nil
    focusIdx = 1
    lastPollTick = 0
  end)
end

local function drawConfirmScreen(now)
  drawHeader("JOIN PRACTICE", "3/3")
  local cx = math.floor(LCD_W / 2)
  lcd.drawRectangle(2, 13, LCD_W - 4, 34, SOLID)
  local title = me.hasActivePrac and (me.sessName ~= "" and me.sessName or "Practice") or "No Active Practice"
  lcd.drawText(cx, 20, clipStr(title, 16), BOLD + CENTER)
  local meta = me.hasActivePrac
    and string.format("%d pilots|%d laps", me.sessPilotCount, me.sessTotalLaps)
    or "Waiting for Director"
  lcd.drawText(cx, 32, meta, SMLSIZE + CENTER)
  if me.hasActivePrac then
    drawBtn(2, 51, LCD_W - 4, 12, "JOIN SESSION", function()
      me.sessConfirmed = true
      tab = 0
      focusIdx = 1
      sendCmd(CMD_PILOT_JOIN_EVENT, 0, 0, "Joined Practice")
      lastPollTick = 0
    end)
  else
    drawBtn(2, 51, LCD_W - 4, 12, now < wifiMgr.refreshUntilTick and "REFRESHING..." or "REFRESH", function()
      wifiMgr.refreshUntilTick = getTime() + 180
      lastPollTick = 0
    end)
  end
end

local function drawPilotListScreen(now)
  if me.claimFromSignIn and me.uidBound and me.boundName ~= "" then
    drawHeader("FIND / ADD PILOT", nil, now)
  else
    drawHeader("PILOT PROFILE", "2/3", now)
  end
  local flt = me.claimFilter
  drawBtn(0, 11, 52, 11, flt ~= "" and ("S:" .. clipStr(flt, 6)) or "SEARCH", function() openKeyboard("filter", flt) end)
  drawBtn(54, 11, LCD_W - 54, 11, "+ ADD PILOT", function() openKeyboard("callsign", flt) end)
  local total = me.claimTotal
  local maxSc = math.max(0, total - CLAIM_VIS)
  if me.claimScroll > maxSc then me.claimScroll = maxSc end
  local sc = me.claimScroll
  if total == 0 then
    if listActive == "claim" then listActive = nil end
    lcd.drawText(2, 34, flt ~= "" and ('No match "' .. clipStr(flt, 10) .. '"') or "No pilots - ADD PILOT", SMLSIZE)
    return
  end
  local vis = math.min(CLAIM_VIS, total - sc)
  local rw = (total > CLAIM_VIS) and (LCD_W - 4) or LCD_W
  local inClaim = (listActive == "claim")
  local boxFoc = false
  if not inClaim then
    local idx = #buttons + 1
    if listRefocus == "claim" then listRefocus = nil; focusIdx = idx end
    boxFoc = addItem(function() listActive = "claim"; listEnterFocus = true end)
  elseif listRefocus == "claim" then
    listRefocus = nil
  end
  for i = 1, vis do
    local c = me.claimCache[sc + i - 1]
    if inClaim and listEnterFocus and i == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
    drawRow(24 + (i - 1) * 10, rw, c and clipStr(c.name, 20) or "Loading...", "", inClaim and function()
      if c then listActive = nil; selectExistingPilot(c) end
    end or nil, { lst = "claim", pos = i, vis = CLAIM_VIS })
  end
  if boxFoc then
    lcd.drawRectangle(0, 24, rw, vis * 10, SOLID)
  end
  drawScrollbar(24, 39, sc, CLAIM_VIS, total)
end

local function chRowStatus(sl)
  local nm = slotWho(sl)
  if sl.othArm then return "AIR " .. clipStr(nm, 6)
  elseif sl.st == 1 then return sl.youArm and "FLYING" or "YOU"
  elseif sl.st == 3 then return sl.youArm and "FLYING" or ("YOU+" .. clipStr(nm, 5))
  elseif sl.st == 0 then return "--" end
  return clipStr(nm, 8)
end

local function drawChannelList(y0, inWiz)
  local vis = CH_VIS
  if chTop > 8 - vis then chTop = 8 - vis end
  for i = 1, math.min(vis, 8) do
    local ch = chTop + i
    drawRow(y0 + (i - 1) * 9, LCD_W - 4, "R" .. ch .. " " .. R_FREQ[ch], chRowStatus(me.rbSlots[ch]), function()
      pickChannel(ch, inWiz)
    end, { lst = "ch", pos = i, vis = vis })
  end
  drawScrollbar(y0, vis * 9, chTop, vis, 8)
end

local function lapAudioLbl(m)
  local v = (m ~= nil) and m or getLapAudioMode()
  return (v == 0 and "OFF") or (v == 1 and "BEEP") or "VOICE"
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

local function drawSettings(now)
  local isEd = (me.audioEdit ~= nil)
  drawHeader("SETTINGS", isEd and "ROLL" or "AUDIO", now)
  local ry = 13
  local curVal = isEd and me.audioEdit or getLapAudioMode()
  local foc = addItem(function()
    if me.audioEdit ~= nil then
      local v = me.audioEdit
      me.audioEdit = nil
      setLapAudioMode(v)
      if v == 1 and playTone then playTone(1760, 65, 0, PLAY_NOW or 0)
      elseif v == 2 then announceLap(1243, 0, 1) end
      setToast("Lap Audio -> " .. lapAudioLbl(v), 120)
    else
      me.audioEdit = getLapAudioMode()
    end
  end)
  if foc or isEd then drawChevron(2, ry + 4) end
  lcd.drawText(8, ry + 1, "Lap Audio", SMLSIZE)
  local vx, vw = LCD_W - 44, 42
  if isEd then
    drawDottedEditBoxMono(vx, ry - 1, vw, 11)
    lcd.drawText(vx + math.floor(vw / 2), ry + 1, lapAudioLbl(curVal), SMLSIZE + CENTER + INVERS)
  else
    lcd.drawRectangle(vx, ry - 1, vw, 11, SOLID)
    lcd.drawText(vx + math.floor(vw / 2), ry + 1, lapAudioLbl(curVal), SMLSIZE + CENTER)
  end
end

local function drawProfile(now)
  drawHeader("PROFILE", me.hasElrs and "PAIRED" or "UNPAIRED", now)
  lcd.drawText(2, 12, clipStr(me.name, 14), BOLD)
  lcd.drawText(LCD_W - 2, 13, me.ch ~= "PIT" and me.ch or "--", SMLSIZE + RIGHT)
  lcd.drawText(2, 25, "ELRS UID", SMLSIZE)
  lcd.drawText(2, 34, me.elrsUid ~= "" and me.elrsUid or "Auto-bound on claim", SMLSIZE)
  drawBtn(0, 53, 63, 11, "SIGN OUT", checkOut)
  drawBtn(65, 53, 63, 11, "UNPAIR", function()
    unpairConfirm = true
    focusIdx = 1
  end)
end

local function drawMyLaps(now, armed)
  local hdrRight = armed and ("FLY " .. (me.ch ~= "PIT" and me.ch or "--")) or (me.ch ~= "PIT" and me.ch or "--")
  drawHeader("MY PRACTICE", hdrRight, now)
  lcd.drawText(2, 13, armed and "IN FLIGHT" or "LAST", SMLSIZE)
  local aOn = (getLapAudioMode() > 0)
  if armed and me.otherArmed then
    lcd.drawText(LCD_W - 2, 13, "DISARM!", SMLSIZE + RIGHT + INVERS)
  elseif armed then
    lcd.drawText(LCD_W - 2, 13, "LOCKED", SMLSIZE + RIGHT + INVERS)
  else
    if me.isNewPb then
      lcd.drawText(84, 13, "PB!", SMLSIZE + RIGHT + INVERS)
    end
    drawBtn(88, 11, 38, 11, aOn and "V:ON" or "V:OFF", function()
      local nxt = (getLapAudioMode() > 0) and 0 or 2
      setLapAudioMode(nxt)
      if playFile then playFile(nxt > 0 and "/SCRIPTS/TOOLS/SlapRF/snd/ann_on.wav" or "/SCRIPTS/TOOLS/SlapRF/snd/ann_off.wav")
      elseif playTone then playTone(nxt > 0 and 1760 or 880, 55, 0, PLAY_NOW or 0) end
      setToast(nxt > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
    end)
  end
  lcd.drawText(2, 23, fmtCs(me.lastCs), DBLSIZE + (me.isNewPb and INVERS or 0))
  lcd.drawLine(0, 41, LCD_W - 1, 41, DOTTED, 0)

  local c1, c2, c3 = 18, 64, 110
  lcd.drawText(c1, 45, "LAPS", SMLSIZE + CENTER)
  lcd.drawText(c2, 45, "BEST", SMLSIZE + CENTER)
  lcd.drawText(c3, 45, "3-CON", SMLSIZE + CENTER)
  lcd.drawText(c1, 54, me.laps > 0 and tostring(me.laps) or "--", SMLSIZE + CENTER)
  lcd.drawText(c2, 54, fmtCs(me.pbCs), SMLSIZE + CENTER)
  lcd.drawText(c3, 54, fmtCs(me.best3Cs), SMLSIZE + CENTER)
end

local function drawHistory(now)
  local tot = math.max(me.histTotal or 0, me.myLapCount or 0)
  local vis = math.min(5, me.myLapCount or 0)
  local fl = (focusIdx >= 1 and focusIdx <= vis) and me.myLaps[focusIdx] or nil
  if fl and fl.scratched then
    drawHeader("Hold ENT to delete", nil, now)
  else
    drawHeader("LAPS", tot > 0 and (tostring(tot) .. " LAPS") or nil, now)
  end
  if me.myLapCount == 0 then
    lcd.drawText(math.floor(LCD_W / 2), 32, "No laps recorded yet", SMLSIZE + CENTER)
    return
  end
  local maxSc = math.max(0, tot - 5)
  if (me.histScroll or 0) > maxSc then me.histScroll = maxSc end
  local rw = (tot > 5) and (LCD_W - 4) or LCD_W
  for i = 1, vis do
    local r = me.myLaps[i]
    if r then
      local y = 12 + (i - 1) * 10
      local foc = addItem(function()
        sendCmd(CMD_PILOT_SCRATCH, r.idLo, r.idHi, nil)
      end, { lst = "hist", pos = i, vis = vis, lap = r })
      if foc then lcd.drawFilledRectangle(0, y, rw, 9, SOLID) end
      local rFl = SMLSIZE + (foc and INVERS or 0)
      local tag = (not r.scratched and r.pb) and " PB" or ""
      local leftTxt = "L" .. tostring(r.num) .. tag
      local timeTxt = fmtCs(r.cs)
      lcd.drawText(2, y + 1, leftTxt, rFl)
      lcd.drawText(rw - 2, y + 1, timeTxt, rFl + RIGHT)
      if r.scratched then
        local sy = y + 4
        local lf = foc and (ERASE or 0) or 0
        lcd.drawLine(2, sy, 2 + #leftTxt * 6 - 1, sy, SOLID, lf)
        lcd.drawLine(rw - 2 - #timeTxt * 6, sy, rw - 2, sy, SOLID, lf)
      end
    end
  end
  drawScrollbar(12, 50, me.histScroll or 0, 5, tot)
end

local function drawLandingMenu(now, armed)
  drawHeader("PRACTICE PILOT", me.ch ~= "PIT" and me.ch or "--", now)
  local rows = {
    { "My Practice", me.laps > 0 and (me.laps .. " LAPS") or "--",      function() tab = 1; focusIdx = 1; lastPollTick = 0 end },
    { "Channels", myStatus(armed),                                   function() tab = 2; focusIdx = 1; lastPollTick = 0 end },
    { "Laps",     "PB " .. fmtCs(me.pbCs),                           function() tab = 3; focusIdx = 1; lastPollTick = 0 end },
    { "Profile",  clipStr(me.name, 9),                               function() tab = 4; focusIdx = 1; lastPollTick = 0 end },
    { "Settings", lapAudioLbl(),                                     function() me.audioEdit = nil; tab = 5; focusIdx = 1; lastPollTick = 0 end },
  }
  if unifiedMode and canDirect then
    rows[#rows + 1] = { "Director", "DIR", function() switchViewReq = "SWITCH_TO_DIR" end }
  end
  local vis = 5
  local nRows = #rows
  local maxSc = math.max(0, nRows - vis)
  me.menuScroll = math.max(0, math.min(maxSc, me.menuScroll or 0))
  local sc = me.menuScroll
  local rw = (nRows > vis) and (LCD_W - 4) or LCD_W
  for i = 1, math.min(vis, nRows - sc) do
    local idx = sc + i
    drawRow(12 + (i - 1) * 10, rw, rows[idx][1], rows[idx][2], rows[idx][3], { lst = "menu", pos = i, vis = vis, n = nRows }, true)
  end
  drawScrollbar(12, 50, sc, vis, nRows)
end

local function drawUI(now)
  if not splashDone then drawSplashScreen(now); return end
  local _ovOpen = (isOfflineOverlayActive(now) or errModal ~= nil or me.shareConfirm ~= nil or unpairConfirm or me.deleteLapConfirm ~= nil)
  local _savedFocus = focusIdx
  if _ovOpen then focusIdx = 0 end
  lcd.drawFilledRectangle(0, 0, LCD_W, 10, SOLID)
  if wifiMgr.open then
    drawWifiManagerScreen(now)
  elseif kbMode then
    drawKeyboardScreen()
  elseif not hasEverConnected then
    drawDiscoveryScreen(now)
  elseif claimMode or wizMode then
    if wizStep == 1 then
      drawPilotListScreen(now)
    else
      drawHeader("PICK CHANNEL", "CH", now)
      drawChannelList(10, true)
    end
  elseif not me.identityConfirmed then
    drawIdentityScreen(now)
  elseif not me.sessConfirmed then
    drawConfirmScreen(now)
  elseif tab == 0 then
    drawLandingMenu(now, isQuadArmed())
  elseif tab == 4 then
    drawProfile(now)
  elseif tab == 5 then
    drawSettings(now)
  elseif tab == 2 then
    drawHeader("CHANNELS", myStatus(isQuadArmed()), now)
    drawChannelList(10, false)
  elseif tab == 3 then
    drawHistory(now)
  else
    tab = 1
    drawMyLaps(now, isQuadArmed())
  end
  if _ovOpen then focusIdx = _savedFocus end
  drawOverlayModal(now)
end

-- ===== Key handling =====
local function listScroll(lst, d)
  local t
  if lst == "ch" then
    t = chTop + d
    if t < 0 or t > 8 - CH_VIS then return false end
    chTop = t
  elseif lst == "claim" then
    t = me.claimScroll + d
    if t < 0 or t > math.max(0, me.claimTotal - CLAIM_VIS) then return false end
    me.claimScroll = t
    lastPollTick = 0
  elseif lst == "wifi" then
    t = wifiMgr.offset + d
    if t < 0 or t > math.max(0, wifiMgr.total - 2) then return false end
    wifiMgr.offset = t
    lastPollTick = 0
  elseif lst == "menu" then
    local maxSc = math.max(0, (buttons[focusIdx] and buttons[focusIdx].n or 5) - 5)
    t = (me.menuScroll or 0) + d
    if t < 0 or t > maxSc then return false end
    me.menuScroll = t
  elseif lst == "hist" then
    local tot = math.max(me.histTotal or 0, me.myLapCount or 0)
    t = (me.histScroll or 0) + d
    if t < 0 or t > math.max(0, tot - 5) then return false end
    me.histScroll = t
    lastPollTick = 0
  else
    return false
  end
  return true
end

local function setTab(t)
  if t ~= tab then tab = t; listActive = nil; lastPollTick = 0 end
  focusIdx = 1
end

local function handleEvents(event)
  local now = getTime()
  if isQuadArmed() and not isOfflineOverlayActive(now) then
    if event ~= 0 then setToast("LOCKED - IN FLIGHT", 110) end
    return false
  end
  local n = #buttons
  local overlay = isOfflineOverlayActive(now) or errModal or me.shareConfirm or unpairConfirm or me.deleteLapConfirm

  if overlay then
    if event == EVT_VIRTUAL_EXIT then
      if isOfflineOverlayActive(now) then return true end
      errModal = nil; me.deleteLapConfirm = nil; unpairConfirm = false; me.shareConfirm = nil
      focusIdx = 1
      return false
    elseif event == EVT_VIRTUAL_NEXT then
      if focusIdx < n then focusIdx = focusIdx + 1 end
      return false
    elseif event == EVT_VIRTUAL_PREV then
      if focusIdx > 1 then focusIdx = focusIdx - 1 end
      return false
    elseif event == EVT_VIRTUAL_ENTER then
      local b = buttons[(focusIdx >= 1 and focusIdx <= n) and focusIdx or 1]
      if b and b.action then b.action() end
      return false
    end
    return false
  end

  if kbMode and handleMonoKbEvent(event) then return false end
  if not overlay and not wifiMgr.open and not kbMode and not wizMode and not claimMode and tab == 5 and me.audioEdit ~= nil then
    if event == EVT_VIRTUAL_EXIT then
      me.audioEdit = nil
      return false
    elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      local dir = (event == EVT_VIRTUAL_NEXT) and 1 or -1
      me.audioEdit = (me.audioEdit + dir) % 3
      return false
    elseif event == EVT_VIRTUAL_ENTER then
      local v = me.audioEdit
      me.audioEdit = nil
      setLapAudioMode(v)
      if v == 1 and playTone then playTone(1760, 65, 0, PLAY_NOW or 0)
      elseif v == 2 then announceLap(1243, 0, 1) end
      setToast("Lap Audio -> " .. lapAudioLbl(v), 120)
      return false
    end
  end

  if event == EVT_VIRTUAL_EXIT then
    if isOfflineOverlayActive(now) then return true end
    if errModal then errModal = nil; focusIdx = 1; return false end
    if me.deleteLapConfirm then me.deleteLapConfirm = nil; focusIdx = 1; return false end
    if unpairConfirm then unpairConfirm = false; focusIdx = 1; return false end
    if me.shareConfirm then me.shareConfirm = nil; focusIdx = 1; return false end
    if kbMode then kbMode = nil; focusIdx = 1; return false end
    if listActive then
      listRefocus = listActive
      listActive = nil
      return false
    end
    if wifiMgr.open then
      if wifiMgr.startup then return true end
      wifiMgr.open = false; wifiMgr.autoClose = false; wifiMgr.joinPhase = 0; focusIdx = 1; lastPollTick = 0
      return false
    end
    if not hasEverConnected then return true end
    if wizMode or claimMode then
      if wizStep == 3 then
        wizStep = 1
        focusIdx = 1
        lastPollTick = 0
        return false
      elseif me.claimFromSignIn and me.uidBound and me.boundName ~= "" then
        me.claimFromSignIn = false
        claimMode = false
        wizMode = false
        focusIdx = 1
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
    if not me.sessConfirmed then
      me.identityConfirmed = false
      focusIdx = 1
      lastPollTick = 0
      return false
    end
    if tab > 0 then setTab(0); return false end
    me.sessConfirmed = false
    focusIdx = 1
    lastPollTick = 0
    return false
  end

  if not overlay and not wifiMgr.open and not kbMode and not wizMode and not claimMode and me.sessConfirmed and hasEverConnected then
    if event == EVT_VIRTUAL_NEXT_PAGE then setTab((tab >= 5 or tab == 0) and 1 or (tab + 1)); return false end
    if event == EVT_VIRTUAL_PREV_PAGE then setTab((tab <= 1) and 5 or (tab - 1)); return false end
  end

  if n == 0 then return false end
  local cur = buttons[focusIdx]
  if event == EVT_VIRTUAL_NEXT then
    if listActive then
      local firstL, lastL = 0, 0
      for i = 1, n do
        if buttons[i].lst == listActive then
          if firstL == 0 then firstL = i end
          lastL = i
        end
      end
      if firstL > 0 then
        if focusIdx >= lastL then
          listScroll(listActive, 1)
        elseif focusIdx < firstL then
          focusIdx = firstL
        else
          focusIdx = focusIdx + 1
        end
        return false
      end
    end
    if not (cur and cur.lst and cur.pos == cur.vis and listScroll(cur.lst, 1)) then
      if focusIdx < n then focusIdx = focusIdx + 1 end
    end
  elseif event == EVT_VIRTUAL_PREV then
    if listActive then
      local firstL, lastL = 0, 0
      for i = 1, n do
        if buttons[i].lst == listActive then
          if firstL == 0 then firstL = i end
          lastL = i
        end
      end
      if firstL > 0 then
        if focusIdx <= firstL then
          listScroll(listActive, -1)
        elseif focusIdx > lastL then
          focusIdx = lastL
        else
          focusIdx = focusIdx - 1
        end
        return false
      end
    end
    if not (cur and cur.lst and cur.pos == 1 and listScroll(cur.lst, -1)) then
      if focusIdx > 1 then focusIdx = focusIdx - 1 end
    end
  elseif EVT_VIRTUAL_ENTER_LONG and event == EVT_VIRTUAL_ENTER_LONG then
    if not overlay and not wifiMgr.open and not kbMode and not wizMode and not claimMode and tab == 3 then
      local b = buttons[(focusIdx >= 1 and focusIdx <= n) and focusIdx or 1]
      if b and b.lap and b.lap.scratched then
        me.deleteLapConfirm = { idLo = b.lap.idLo, idHi = b.lap.idHi, num = b.lap.num, cs = b.lap.cs }
        focusIdx = 1
      end
    end
  elseif event == EVT_VIRTUAL_ENTER then
    local b = buttons[(focusIdx >= 1 and focusIdx <= n) and focusIdx or 1]
    if b and b.action then b.action() end
  end
  return false
end

local function init(opts)
  bootTick = getTime()
  splashDone = false
  switchViewReq = nil
  me.menuScroll = 0
  me.audioEdit = nil
  focusIdx = 1
  unifiedMode = (opts and opts.unified) and true or false
  canDirect = (opts and opts.canDirect) and true or false
  if unifiedMode then
    splashDone = true
    hasEverConnected = true
    lastServerTick = bootTick
    wifiMgr.open = false
    wifiMgr.startup = false
    claimMode = false
    wizMode = false
    onboardingChecked = true
    me.identityConfirmed = true
    me.sessConfirmed = true
    if opts.myName and opts.myName ~= "" then me.boundName = opts.myName; me.name = opts.myName; me.uidBound = true end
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
  elseif event ~= 0 then
    if (event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV or (EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE) or (EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE)) and playTone then
      playTone(1320, 30, 0, PLAY_NOW or 0, -24)
    end
    if handleEvents(event) then return 1 end
  end
  if switchViewReq then local s = switchViewReq; switchViewReq = nil; return s end
  if unifiedMode then
    if claimMode or not me.identityConfirmed then return "BACK_TO_PROFILE" end
    if not me.sessConfirmed then return "BACK_TO_EVENTS" end
  end
  lcd.clear()
  buttons = {}
  drawUI(getTime())
  if focusIdx > #buttons and #buttons > 0 then focusIdx = 1 end
  return 0
end

return { init = init, run = run, hitboxes = function() return buttons end }
