-- TNS|SlapRF: Race - Pilot|TNE
-- SlapRF Race Pilot (128x64 / 212x64 monochrome, key navigation)
-- Flow mirrors rp_color.lua: Step 1 confirm race -> Select Pilot -> MY RACE | QUEUE/HEATS | STATS (+ Profile)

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

local function announceHoleshot()
  local mode = getLapAudioMode()
  if mode == 0 then return end
  if playTone then playTone(1860, 115, 0, PLAY_NOW or 0) end
  if mode >= 2 and playFile then playFile("/SCRIPTS/TOOLS/SlapRF/snd/holeshot.wav") end
end

local function announceLap(lastCs, pbCs, laps, targetLaps)
  local mode = getLapAudioMode()
  if mode == 0 or not lastCs or lastCs <= 0 then return end
  local isPb = (pbCs and pbCs > 0 and lastCs <= pbCs and (laps or 0) > 1)
  if playTone then
    if isPb then playTone(1560, 80, 25, PLAY_NOW or 0); playTone(2180, 120, 0)
    else playTone(1860, 115, 0, PLAY_NOW or 0) end
  end
  if mode >= 2 then
    if playNumber then
      local sec = math.floor(lastCs / 100)
      local rem = lastCs % 100
      playNumber(sec, 0, 0)
      if rem > 0 and rem < 10 then playNumber(0, 0, 0); playNumber(rem, 0, 0)
      elseif rem >= 10 then playNumber(rem, 0, 0) end
    end
    if playFile and targetLaps and targetLaps > 0 and laps and laps > 0 then
      if laps >= targetLaps then playFile("/SCRIPTS/TOOLS/SlapRF/snd/heat_done.wav")
      elseif laps == targetLaps - 1 then playFile("/SCRIPTS/TOOLS/SlapRF/snd/last_lap.wav") end
    end
  end
end

-- Director physical & logical switch bindings for flying directors in Pilot view
local DIR_SW_PATH = "/LOGS/slaprf_dir_sw.txt"
local DIR_SW_NAMES = { "SH", "SF", "SA", "SB", "SC", "SD", "SE", "SG" }
local DIR_LS_COUNT = 16
local dirSwCache, dirEstopCache = nil, nil
local dirSwState = { startPrev = nil, startCooldownUntil = 0, estopPrev = nil, estopCooldownUntil = 0 }

local function normalizeDirSwitch(raw)
  local s = string.upper(tostring(raw or ""))
  s = string.gsub(s, "^%s+", ""); s = string.gsub(s, "%s+$", ""); s = string.gsub(s, "%s+", " ")
  if s == "" or s == "OFF" then return "OFF" end
  local lsNum = tonumber(string.match(s, "^LS?(%d+)$") or "")
  if lsNum and lsNum >= 1 and lsNum <= DIR_LS_COUNT then return string.format("L%02d", lsNum) end
  for i = 1, #DIR_SW_NAMES do if s == DIR_SW_NAMES[i] then return s .. " DN" end end
  local swN, pN = string.match(s, "^(%a+)%s+(%a+)$")
  if swN and (pN == "UP" or pN == "MID" or pN == "DN") then return swN .. " " .. pN end
  return "OFF"
end

local function loadDirSwitches()
  if dirSwCache ~= nil and dirEstopCache ~= nil then return end
  dirSwCache, dirEstopCache = "OFF", "OFF"
  if io and io.open then
    pcall(function()
      local f = io.open(DIR_SW_PATH, "r")
      if not f then return end
      local raw = ""
      if type(f) == "userdata" and type(f.read) == "function" then
        raw = f:read(48) or ""; if type(f.close) == "function" then f:close() end
      elseif io.read then
        raw = io.read(f, 48) or ""; if io.close then io.close(f) end
      end
      local a, b = string.match(raw, "^([^,\r\n]+),([^,\r\n]+)")
      if a then dirSwCache = normalizeDirSwitch(a); dirEstopCache = normalizeDirSwitch(b)
      else dirSwCache = normalizeDirSwitch(raw) end
    end)
  end
end

local function isDirSwitchActive(spec)
  local norm = normalizeDirSwitch(spec)
  if norm == "OFF" or not getValue then return false end
  local lsNum = tonumber(string.match(norm, "^L(%d+)$") or "")
  if lsNum then
    local ok, v = pcall(getValue, "ls" .. lsNum)
    return ok and type(v) == "number" and v > 200
  end
  local swName, pos = string.match(norm, "^(%a+)%s+(%a+)$")
  if not swName or not pos then return false end
  local ok, v = pcall(getValue, string.lower(swName))
  if not ok or type(v) ~= "number" then return false end
  if pos == "UP" then return v < -300 end
  if pos == "MID" then return v >= -300 and v <= 300 end
  return v > 300
end

local function stepDirHeatSwitchMono(now, allowStart, armed, modalOpen, hs, onStart, onStop, onEstop)
  loadDirSwitches()
  local eSw = dirEstopCache or "OFF"
  if eSw ~= "OFF" then
    local eAct = isDirSwitchActive(eSw)
    local ePrev = dirSwState.estopPrev
    dirSwState.estopPrev = eAct
    if ePrev ~= nil and (not ePrev) and eAct and now >= (dirSwState.estopCooldownUntil or 0) then
      dirSwState.estopCooldownUntil = now + 60
      if playHaptic then playHaptic(220, 40, 0) end
      if playTone then playTone(620, 90, 30, PLAY_NOW or 0); playTone(440, 160, 0) end
      if onEstop then onEstop() end
      return
    end
  else dirSwState.estopPrev = nil end
  local sw = dirSwCache or "OFF"
  if sw == "OFF" then dirSwState.startPrev = nil; return end
  local act = isDirSwitchActive(sw)
  local prev = dirSwState.startPrev
  dirSwState.startPrev = act
  if prev == nil or (not allowStart) or armed or modalOpen or prev or (not act) or now < (dirSwState.startCooldownUntil or 0) then return end
  if hs == "staged" then
    dirSwState.startCooldownUntil = now + 60
    if playHaptic then playHaptic(120, 30, 0) end
    if playTone then playTone(1320, 70, 25, PLAY_NOW or 0); playTone(1760, 110, 0) end
    if onStart then onStart() end
  elseif hs == "countdown" or hs == "running" then
    dirSwState.startCooldownUntil = now + 60
    if playHaptic then playHaptic(160, 35, 0) end
    if playTone then playTone(880, 140, 0, PLAY_NOW or 0) end
    if onStop then onStop() end
  end
end

local CMD_POLL             = 0x01
local CMD_BP_WIFI_SCAN     = 0x02
local CMD_BP_WIFI_JOIN_IDX = 0x03
local CMD_BP_WIFI_SET_SSID = 0x04
local CMD_BP_WIFI_JOIN_MAN = 0x05
local CMD_BP_SET_AUTH      = 0x07
local CMD_BP_SET_SERVER_IP = 0x08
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
local CMD_PILOT_FILTER     = 0x4D

local BAND_CHARS = { [1]="R", [2]="F", [3]="E", [4]="A", [5]="I", [6]="B" }
local KB_MODES = {
  [1] = { lbl = "abc", cs = "abcdefghijklmnopqrstuvwxyz0123456789 " },
  [2] = { lbl = "ABC", cs = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 " },
  [3] = { lbl = "#+=", cs = "-_.:/@!#$%&*+=?()[]{}<>~'\"\\|^,;0123456789 " },
}
local kbCursor, kbEditing, kbEditPrev, kbEditPrevCur = 1, false, nil, 1
local QV = 3 -- visible heat rows on the QUEUE / HEATS tab (below R1..R8 channel header)
local CV = 5 -- visible rows on the pilot selection list

-- Forward-declared state (Lua 5.2: functions must see these as locals, not nil globals)
local tab = 0 -- 0=MENU, 1=MY RACE, 2=QUEUE/HEATS, 3=STATS, 4=PROFILE
local unifiedMode = false
local canDirect = false
local switchViewReq = nil
local focusIdx = 1
local listActive = nil
local listEnterFocus = false
local listRefocus = nil
local lastPollTick = 0
local claimMode = false
local claimOffset = 0
local modal = nil
local errModal = nil
local unpairConfirm = false
local lastErrSeq = 0
local uiDirty = true
local buttons = {}

local function navTo(nextTab)
  if nextTab ~= tab then
    tab = nextTab
    listActive = nil
    lastPollTick = 0
  end
end

local bootTick = 0
local hasEverConnected = false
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
  identityConfirmed = false, raceConfirmed = false, hasActiveRace = false, raceLive = false, racePaused = false,
  uidBound = false, boundName = "", hasRunRaceHeat = false,
  eventName = "", stageTitle = "", pilotCount = 0, heatCount = 0,
  seated = false, ready = false, isOpenQual = false, heatRunning = false, eStop = false,
  qAuto = false, qAway = false, qQueued = false,
  slot = 0, ch = "--", freq = 0, ackSeq = 0, alertType = 0, name = "PILOT",
  awayHeats = 255, heatLabel = "", rank = 0, totalPilots = 0,
  metricCs = 0, pbCs = 0, lastCs = 0, laps = 0, targetLaps = 3, cutline = 4,
  elrsGogglesUid = "", elrsRadioUid = "",
  statCount = 0,
  stats = {
    { rank=1, isMe=false, name="---", metricCs=0, pbCs=0 },
    { rank=2, isMe=false, name="---", metricCs=0, pbCs=0 },
    { rank=3, isMe=false, name="---", metricCs=0, pbCs=0 },
    { rank=4, isMe=false, name="---", metricCs=0, pbCs=0 },
  },
  claimCount = 0, claimTotal = 0, claimScroll = 0, claimCache = {}, claimFilter = "",
  cSel = 0, cTop = 0,
}
-- Paged QUEUE / HEATS schedule cache (rows keyed by relative index, tagged with schedule revision)
me.q = { total = 0, curRel = 255, myRel = 255, rev = 0, rows = {}, scroll = 0, sel = 0, seen = false, scrollInit = false }
me.sched = { total = 0, curRel = 255, myRel = 255, rev = 0, rows = {}, scroll = 0, sel = 0, seen = false, scrollInit = false }

local nextSeq = 1
local txRetry = nil
local toastMsg = ""
local toastUntil = 0

local function clipStr(s, maxLen)
  if not s then return "" end
  if #s <= maxLen then return s end
  return string.sub(s, 1, maxLen)
end

local function setToast(msg, dur)
  toastMsg = msg
  toastUntil = getTime() + (dur or 150)
end

local function isLinkOnline(now)
  return (lastServerTick > 0) and ((now - lastServerTick) < 420)
end

local function isDiscoveringInitial()
  return not hasEverConnected
end

local function isOfflineOverlayActive(now)
  if wifiMgr.open then return false end
  if not hasEverConnected then return false end
  return not isLinkOnline(now)
end

local function isQuadArmed()
  if getValue and (tonumber(getValue("sim_unlock")) or 0) > 150 then return false end
  if me and me.simFlying then return true end
  local v = getValue and getValue("ch5")
  return type(v) == "number" and v > 150
end

local function composePollOffset(baseOff, now, fastToggle)
  local off = bit32.band(baseOff or 0, 0x9F) -- keep 0x80 (paged QUEUE mode)
  local period = fastToggle and 55 or 100
  if bit32.band(math.floor(now / period), 1) == 1 then
    off = bit32.bor(off, HB_OFFSET_BIT)
  end
  if isQuadArmed() then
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

local function splitLines(msg, maxChars)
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

local function activeQ() return (tab == 5) and me.sched or me.q end

local function activePageId()
  if claimMode then return PAGE_CLAIM_UID end
  if not me.identityConfirmed or not me.raceConfirmed then return PAGE_RACE_MAIN end
  if tab == 2 then return (modal and modal.rel ~= nil) and PAGE_RACE_MAIN or PAGE_RACE_BOARD end
  if tab == 5 then return (modal and modal.rel ~= nil) and PAGE_RACE_STATS or PAGE_RACE_BOARD end
  if tab == 3 then return PAGE_RACE_STATS end
  return PAGE_RACE_MAIN
end

local function nextClaimPollOffset()
  local sc = me.claimScroll or 0
  local tot = me.claimTotal or 0
  local cache = me.claimCache
  for i = sc, math.min(math.max(tot - 1, sc), sc + 4) do
    if not cache[i] then return math.floor(i / 5) * 5 end
  end
  if sc + 5 < tot then
    local ahead = math.floor((sc + 5) / 5) * 5
    if not cache[ahead] then return ahead end
  end
  return math.floor(sc / 5) * 5
end

local function nextQueuePollOffset(isSched)
  -- 0x80 | pairIdx (Queue) or 0x00 | pairIdx (Full Schedule): fetch missing/stale visible pairs first, then 1-page look-ahead & look-behind
  local q = isSched and me.sched or me.q
  local base = isSched and 0x00 or 0x80
  if not q.seen or (q.total or 0) == 0 then return base end
  local maxP = math.floor((q.total - 1) / 2)
  local firstP = math.max(0, math.floor(q.scroll / 2))
  local lastP = math.floor(math.min(q.total - 1, q.scroll + QV - 1) / 2)
  if lastP < firstP then return base end
  for p = firstP, lastP do
    local r0 = q.rows[p * 2]
    if not r0 or r0.rev ~= q.rev then return base + math.min(31, p) end
  end
  local aheadLastP = math.min(maxP, lastP + 2)
  for p = lastP + 1, aheadLastP do
    local r0 = q.rows[p * 2]
    if not r0 or r0.rev ~= q.rev then return base + math.min(31, p) end
  end
  if firstP > 0 then
    local prevP = firstP - 1
    local r0 = q.rows[prevP * 2]
    if not r0 or r0.rev ~= q.rev then return base + math.min(31, prevP) end
  end
  local span = math.max(1, lastP - firstP + 1)
  q.rrHold = ((q.rrHold or 0) + 1) % 3
  if q.rrHold == 0 then
    q.rr = ((q.rr or 0) + 1) % span
  end
  return base + math.min(31, firstP + ((q.rr or 0) % span))
end

local function activeOffset()
  if claimMode then return nextClaimPollOffset() end
  if not me.identityConfirmed or not me.raceConfirmed then return 1 end
  if tab == 4 then return 2 end
  if tab == 2 then
    if modal and modal.rel ~= nil then return 0x80 + bit32.band(modal.rel, 0x1F) end
    return nextQueuePollOffset(false)
  end
  if tab == 5 then
    if modal and modal.rel ~= nil then return 1 + math.min(30, modal.rel) end
    return nextQueuePollOffset(true)
  end
  if tab == 3 then return 0x80 + math.min(31, me.statScroll or 0) end
  return 0
end

local function pushCRSF(seq, cmd, a0, a1, extraStr)
  if not crossfireTelemetryPush then return false end
  local pkt = { BP_ADDR, RADIO_ADDR, 0x53, 0x12, seq, cmd, a0 or 0, a1 or 0 }
  if extraStr and #extraStr > 0 then
    local lim = math.min(#extraStr, 48)
    for i = 1, lim do pkt[#pkt + 1] = string.byte(extraStr, i) end
  end
  return crossfireTelemetryPush(CRSF_WRITE, pkt) ~= false
end

local function openKeyboard(mode, initial)
  kbMode = mode
  kbText = initial or ""
  kbLayer = (mode == "callsign") and 2 or 1
  kbCursor = #kbText + 1
  kbEditing = false
  kbEditPrev = nil
  kbEditPrevCur = kbCursor
  focusIdx = 1
  uiDirty = true
end

local function sendBpCmd(cmd, a0, a1, label, extraStr, onAckFn)
  local now = getTime()
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  local ok = pushCRSF(seq, cmd, a0 or 0, a1 or 0, extraStr)
  bpTxRetry = { seq = seq, cmd = cmd, a0 = a0 or 0, a1 = a1 or 0, extra = extraStr, left = 6, busyLeft = 30,
    nextTick = ok and (now + 22) or (now + 2), onAck = onAckFn }
  if label and label ~= "" then setToast(label, 130) end
  if playTone then playTone(1240, 35, 0) end
  lastPollTick = now
  uiDirty = true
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
  txRetry = { seq = seq, cmd = cmd, a0 = a0 or 0, a1 = a1 or 0, extra = extraStr, label = label,
    left = 5, busyLeft = 30, nextTick = ok and (now + 32) or (now + 2) }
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
    me.ackSeq = ack
    if txRetry and txRetry.seq == ack then txRetry = nil end
    if not txRetry and nextSeq == ack then nextSeq = (ack % 250) + 1 end
  end
end

local function markLink()
  hasEverConnected = true
  lastServerTick = getTime()
end

local function hex6(d, i)
  return string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[i] or 0, d[i + 1] or 0, d[i + 2] or 0, d[i + 3] or 0, d[i + 4] or 0, d[i + 5] or 0)
end

local function parseHeatDetailPage(d, tgtQ)
  if #d < 54 then return end
  markLink()
  local rel = d[5] or 0
  handleAck(d[7] or 0)
  local q = tgtQ or me.q
  local row = q.rows[rel]
  if not row then return end
  local canJoin = q.isOQ and row.joinable
  for i = 1, 4 do
    local base = 9 + (i - 1) * 12
    local seat = row.seats[i]
    if seat then
      if (d[base + 1] or 0) ~= 0 then
        local full = readAscii(d, base + 1, 11)
        if full ~= "" then seat.fullName = full end
      end
      if modal and modal.rel == rel and modal.items[i] then
        local txt = (seat.fullName and seat.fullName ~= "") and seat.fullName
          or (seat.mine and "YOU" or (seat.kind == 0 and seat.txt or (seat.kind == 1 and "JOIN" or "--")))
        if canJoin and (seat.mine or seat.kind == 1) then
          txt = seat.mine and "YOU - LEAVE" or "+ JOIN"
        end
        modal.items[i].lbl = seat.ch .. "  " .. txt
      end
    end
  end
  uiDirty = true
end

local function parseMainPage(d)
  if #d < 54 then return end
  if (d[6] or 0) == 0xFC then
    parseHeatDetailPage(d)
    return
  end
  if #d < 56 then return end
  markLink()
  local sub = d[6] or 0
  local fl = d[5] or 0
  if sub == 0xFE then -- Pilot Profile (hashed 6-byte ELRS UIDs)
    handleAck(d[7] or 0)
    local nm = readAscii(d, 10, 16)
    if nm ~= "---" then me.name = nm end
    me.hasRunRaceHeat = bit32.btest(fl, 0x04)
    me.elrsGogglesUid = bit32.btest(fl, 0x01) and hex6(d, 26) or ""
    me.elrsRadioUid = bit32.btest(fl, 0x02) and hex6(d, 32) or ""
    return
  end
  if sub == 0xFF then -- Active race event info (Step 1 confirmation)
    me.hasActiveRace = bit32.btest(fl, 0x01)
    me.raceLive      = bit32.btest(fl, 0x02)
    me.racePaused    = bit32.btest(fl, 0x04)
    me.isOpenQual    = bit32.btest(fl, 0x08)
    me.uidBound      = bit32.btest(fl, 0x10)
    me.hasRunRaceHeat = bit32.btest(fl, 0x20)
    handleAck(d[7] or 0)
    me.pilotCount = d[8] or 0
    me.heatCount  = d[9] or 0
    local nm = readAscii(d, 11, 24)
    me.eventName = (nm ~= "---") and nm or ""
    local st = readAscii(d, 35, 10)
    me.stageTitle = (st ~= "---") and st or ""
    local bn = readAscii(d, 45, 12)
    me.boundName = (bn ~= "---") and bn or ""
    if not me.identityConfirmed and not me.uidBound then
      claimMode = true
      me.claimCache = {}
      me.claimScroll = 0
      me.cSel, me.cTop = 0, 0
      claimOffset = 0
      focusIdx = 1
      lastPollTick = 0
    end
    return
  end
  if not me.claimFromSignIn then claimMode = false end
  me.seated = bit32.btest(fl, 0x01)
  me.ready = bit32.btest(fl, 0x02)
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
  handleAck(d[9] or 0)
  me.alertType = d[10] or 0
  me.heatLabel = readAscii(d, 17, 8)
  if lastAlertSeq >= 0 and aSeq ~= lastAlertSeq then
    alertFlashUntil = getTime() + 450
    if playHaptic then playHaptic(140, 40, 0) end
    if playTone then playTone(me.alertType == 4 and 420 or 1480, 160, 0) end
    setToast(me.alertType == 4 and "EMERGENCY STOP!" or ("CALLOUT: " .. me.heatLabel .. " ON " .. me.ch), 300)
  end
  lastAlertSeq = aSeq
  local fullNm = readAscii(d, 39, 10)
  me.name = (fullNm ~= "---") and fullNm or readAscii(d, 11, 5)
  me.awayHeats = d[16] or 255
  me.rank = d[25] or 0
  me.totalPilots = d[26] or 0
  me.metricCs = (d[27] or 0) + (d[28] or 0) * 256
  me.pbCs = (d[29] or 0) + (d[30] or 0) * 256
  me.lastCs = (d[31] or 0) + (d[32] or 0) * 256
  me.freq = (d[33] or 0) + (d[34] or 0) * 256
  local vSeq = d[35] or 0
  if lastVtxSeq >= 0 and vSeq ~= lastVtxSeq then setToast("VTX Synced -> " .. me.ch, 180) end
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
  me.heatPos = d[51] or 0
  me.heatPilots = d[52] or 0
  local lapAnnounced = false
  if me.lastAnnouncedLaps == nil or me.laps == 0 then
    me.lastAnnouncedLaps = me.laps
  elseif me.laps ~= me.lastAnnouncedLaps then
    me.lastAnnouncedLaps = me.laps
    if tab == 1 and me.raceConfirmed and not claimMode and me.lastCs > 0 then
      announceLap(me.lastCs, me.pbCs, me.laps, me.targetLaps)
      lapAnnounced = true
    end
  end
  if me.lastCrossCount == nil or crossCnt == 0 then
    me.lastCrossCount = crossCnt
  elseif crossCnt ~= me.lastCrossCount then
    me.lastCrossCount = crossCnt
    if (not lapAnnounced) and tab == 1 and me.raceConfirmed and not claimMode then
      if me.laps == 0 and wonHoleshot then announceHoleshot() else beepCrossing() end
    end
  end
  me.cutline = d[38] or 4
  me.clockSec = (d[55] or 0) + (d[56] or 0) * 256
end

local function qEnsureSelVisible(q)
  if q.sel < (q.total or 0) then
    local old = q.scroll
    if q.sel < q.scroll then q.scroll = q.sel end
    if q.sel >= q.scroll + QV then q.scroll = q.sel - QV + 1 end
    if q.scroll ~= old then lastPollTick = 0 end
  end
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
  local tot = d[6] or 0
  q.total = tot
  q.curRel = d[7] or 255
  q.myRel = d[8] or 255
  handleAck(d[9] or 0)
  q.rev = d[10] or 0
  markLink()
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
        local row = { lbl = lbl, st = bit32.band(code, 0x07), joinable = (not allHeats) and bit32.btest(code, 0x08), rev = q.rev, seats = {} }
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
          if oldSeat and oldSeat.kind == seat.kind and oldSeat.mine == seat.mine and oldSeat.txt == seat.txt and oldSeat.fullName and oldSeat.fullName ~= "" then
            seat.fullName = oldSeat.fullName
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
  if not q.scrollInit then
    local target = (q.myRel ~= 255 and q.myRel) or ((q.curRel ~= 255) and q.curRel) or 0
    q.sel = (tot > 0) and math.min(target, tot - 1) or 0
    q.scroll = math.max(0, math.min(math.max(0, tot - QV), q.sel - 1))
    q.scrollInit = true
  end
  if q.scroll > math.max(0, tot - QV) then q.scroll = math.max(0, tot - QV) end
  uiDirty = true
end

local function parseBoardPage(d)
  if #d < 54 then return end
  if bit32.btest(d[5] or 0, 0x80) then
    if not me.claimFromSignIn then claimMode = false end
    parseQueuePage(d)
  else
    markLink()
    handleAck(d[9] or 0)
  end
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
  me.totalPilots = d[10] or 0
  for i = 1, 4 do
    local base = 11 + (i - 1) * 11
    local rf = d[base] or 0
    local s = me.stats[i]
    s.isMe = bit32.btest(rf, 0x80)
    s.rank = bit32.band(rf, 0x7F)
    s.name = readAscii(d, base + 1, 6)
    s.metricCs = (d[base + 7] or 0) + (d[base + 8] or 0) * 256
    s.pbCs = (d[base + 9] or 0) + (d[base + 10] or 0) * 256
  end
  markLink()
end

local function parseClaimPage(d)
  if #d < 55 then return end
  markLink()
  if me.raceConfirmed then claimMode = true end
  local isWide = bit32.btest(d[8] or 0, 0x40)
  local stride = isWide and 22 or 9
  local nameLen = isWide and 20 or 7
  local maxCnt = isWide and 2 or 5
  me.claimCount = math.min(maxCnt, d[5] or 0)
  local respOff = d[6] or 0
  claimOffset = respOff
  local prevTotal = me.claimTotal or 0
  me.claimTotal = d[7] or 0
  if me.claimTotal ~= prevTotal then
    me.claimCache = {}
    local maxV = math.max(0, me.claimTotal + 1)
    if me.cSel > maxV then me.cSel = maxV end
  end
  handleAck(d[9] or 0)
  for i = 1, me.claimCount do
    local base = 11 + (i - 1) * stride
    local slot = d[base] or 0
    if slot > 0 then
      me.claimCache[respOff + i - 1] = { slot = slot, name = readAscii(d, base + 2, nameLen) }
    end
  end
end

local function parseErrorPage(d)
  if #d < 24 then return end
  markLink()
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

local function checkJoinProgress(now)
  if not wifiMgr.open or wifiMgr.joinPhase ~= 1 then return end
  if bpWifiState == 3 and (now - (wifiMgr.joinStartTick or 0)) >= 150 then
    local failSsid = (wifiMgr.joinSsid ~= "" and wifiMgr.joinSsid) or (wifiMgr.selSsid ~= "" and wifiMgr.selSsid) or "Wi-Fi"
    wifiMgr.joinPhase = 0
    wifiMgr.autoClose = false
    wifiMgr.connectedUntilTick = 0
    showErrorModal("CONNECTION FAILED", "Could not join " .. clipStr(failSsid, 14) .. " - check password", 2)
  elseif bpWifiState == 1 and (now - (wifiMgr.joinStartTick or 0)) >= 120 then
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
    handleBpAck(d[12] or 0)
    local s = readAscii(d, 15, math.min(18, #d - 14))
    bpSsid = (s ~= "---") and s or ""
    if bpWifiState == 1 and bit32.btest(bpFlags, 0x01) then wifiMgr.serverKnown = true end
  end
  if #d >= 38 then
    local sip = string.format("%d.%d.%d.%d", d[33] or 0, d[34] or 0, d[35] or 0, d[36] or 0)
    bpServerIp = (sip ~= "0.0.0.0") and sip or ""
    local sp = (d[37] or 0) + (d[38] or 0) * 256
    if sp > 0 then bpServerPort = sp end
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
    r.rssi       = d[base + 1] or 0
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

local function startWifiJoin(ssid, pass, useSaved)
  wifiMgr.autoClose = true
  wifiMgr.joinPhase = 1
  wifiMgr.joinStartTick = getTime()
  wifiMgr.joinSsid = ssid
  wifiMgr.connectedUntilTick = 0
  focusIdx = 1
  if wifiMgr.atomicJoin and #ssid > 0 and #ssid <= 32 and (#ssid + #pass) <= 48 then
    sendBpCmd(0x0B, #ssid, useSaved, nil, ssid .. pass)
  elseif #ssid > 0 then
    sendBpCmd(CMD_BP_WIFI_SET_SSID, 0, 0, nil, ssid, function()
      sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass)
    end)
  else
    sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, useSaved, nil, pass)
  end
end

local function submitKeyboardInput()
  local trimmed = string.gsub(string.gsub(kbText, "^%s+", ""), "%s+$", "")
  local mode = kbMode
  if mode == "filter" then
    kbMode = nil
    me.claimFilter = trimmed
    me.claimCache = {}
    me.claimScroll = 0
    me.cSel, me.cTop = 0, 0
    claimOffset = 0
    focusIdx = 1
    sendCmd(CMD_PILOT_FILTER, 0, 0, trimmed ~= "" and ("Filter: " .. clipStr(trimmed, 12)) or "Cleared Filter", trimmed)
    lastPollTick = 0
  elseif mode == "wifi_pass" or mode == "wifi_manual_pass" then
    kbMode = nil
    local useSaved = (mode == "wifi_pass" and wifiMgr.selSaved and kbText == "") and 1 or 0
    startWifiJoin(wifiMgr.selSsid or "", kbText, useSaved)
  elseif mode == "wifi_ssid" then
    if trimmed == "" then
      showErrorModal("EMPTY SSID", "Type the 2.4 GHz Wi-Fi name", 1)
      return
    end
    wifiMgr.selSsid = trimmed
    wifiMgr.selSaved = false
    openKeyboard("wifi_manual_pass", "")
  elseif mode == "server_ip" then
    kbMode = nil
    focusIdx = 1
    if trimmed == "" or string.lower(trimmed) == "auto" then
      sendBpCmd(CMD_BP_SET_SERVER_IP, 1, 0, "Auto LAN discovery enabled", "")
    else
      sendBpCmd(CMD_BP_SET_SERVER_IP, 0, 0, "Target -> " .. clipStr(trimmed, 18), trimmed)
    end
  elseif mode == "server_auth" then
    kbMode = nil
    focusIdx = 1
    if trimmed == "" then
      sendBpCmd(CMD_BP_SET_AUTH, 1, 0, "Cleared server login", "")
    else
      sendBpCmd(CMD_BP_SET_AUTH, 0, 0, "Authenticating with SlapRF...", trimmed)
    end
  elseif mode == "callsign" then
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
    focusIdx = 1
    sendCmd(CMD_PILOT_CREATE, 0, 0x10, "Paired " .. clipStr(trimmed, 12), trimmed)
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
    if wasStartup then me.identityConfirmed = false; me.raceConfirmed = false end
    focusIdx = 1
    lastPollTick = 0
    return
  end
  if not editPass and (not r.secured or r.saved) then
    wifiMgr.autoClose = true
    wifiMgr.joinPhase = 1
    wifiMgr.joinStartTick = getTime()
    wifiMgr.joinSsid = r.ssid
    wifiMgr.connectedUntilTick = 0
    sendBpCmd(CMD_BP_WIFI_JOIN_IDX, absIdx, r.secured and 3 or 2, nil, r.ssid)
  else
    openKeyboard("wifi_pass", "")
  end
end

local function pollTelemetry()
  if not crossfireTelemetryPop then return end
  local now = getTime()
  for _ = 1, 8 do
    local cmd, d = crossfireTelemetryPop()
    if cmd == nil then break end
    if cmd == CRSF_WRITE and d and d[1] == RADIO_ADDR and d[2] == BP_ADDR and d[3] == 0x53 then
      uiDirty = true
      local pg = d[4]
      if pg == PAGE_RACE_MAIN then parseMainPage(d)
      elseif pg == PAGE_RACE_BOARD then parseBoardPage(d)
      elseif pg == PAGE_RACE_STATS then parseStatsPage(d)
      elseif pg == PAGE_CLAIM_UID then parseClaimPage(d)
      elseif pg == PAGE_ERROR then parseErrorPage(d)
      elseif pg == 0x20 and #d >= 20 then
        markLink()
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
            me.identityConfirmed = false; me.raceConfirmed = false; tab = 0
            setToast("Signed out", 180)
            if unifiedMode then switchViewReq = "BACK_TO_PROFILE" end
          end
        end
      elseif pg == PAGE_BP_WIFI then parseWifiScanPage(d, now)
      elseif pg == PAGE_BP_LINK and #d >= 10 then parseBpLinkPage(d, now)
      end
    end
  end

  local offlineNow = isOfflineOverlayActive(now)
  if offlineNow ~= wasOfflineOverlay then
    wasOfflineOverlay = offlineNow
    uiDirty = true
    focusIdx = 1
    if offlineNow then
      modal = nil
      txRetry = nil
      if playTone then playTone(300, 160, 0) end
    else
      setToast("Reconnected to SlapRF", 130)
      if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate caches after reconnect/server restart.
      me.claimCache = {}
      if me.qCache then me.qCache = {} end
      lastPollTick = 0
    end
  end

  local armedNow = isQuadArmed()
  if armedNow ~= lastArmedState then
    lastArmedState = armedNow
    uiDirty = true
    if isLinkOnline(now) and me.slot > 0 then
      local seq = nextSeq
      nextSeq = (nextSeq % 250) + 1
      pushCRSF(seq, CMD_PILOT_ARM_STATE, armedNow and 1 or 0, 0)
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
    if kbMode then return end
    if wifiMgr.joinPhase == 2 and wifiMgr.autoClose and now >= wifiMgr.connectedUntilTick and wifiMgr.serverKnown then
      wifiMgr.open = false
      wifiMgr.autoClose = false
      wifiMgr.joinPhase = 0
      focusIdx = 1
      setToast("Connected to " .. (bpSsid ~= "" and bpSsid or "Wi-Fi"), 150)
      lastPollTick = 0
      uiDirty = true
    else
      local wpPeriod = (wifiMgr.joinPhase > 0) and 20 or 35
      if (now - lastPollTick) >= wpPeriod then
        lastPollTick = now
        wifiMgr.pollAlt = 1 - (wifiMgr.pollAlt or 0)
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
  end

  if txRetry then
    if now >= txRetry.nextTick then
      if txRetry.left > 0 and isLinkOnline(now) then
        if pushCRSF(txRetry.seq, txRetry.cmd, txRetry.a0, txRetry.a1, txRetry.extra) then
          txRetry.left = txRetry.left - 1
          txRetry.nextTick = now + 45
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

  -- Keep polling while the mono keyboard is open (wheel typing is slow; the link must not drop)
  local fastScan = (not hasEverConnected) or offlineNow
  local flyingLive = (tab == 1 and me.raceConfirmed and not claimMode and getLapAudioMode() > 0 and (me.heatRunning or isQuadArmed()))
  local pollPeriod = fastScan and 55 or (flyingLive and 12 or 40)
  if (now - lastPollTick) >= pollPeriod then
    lastPollTick = now
    pushCRSF(0, CMD_POLL, activePageId(), composePollOffset(activeOffset(), now, fastScan))
  end
end

local function fmtCs(cs)
  if not cs or cs <= 0 then return "--" end
  return string.format("%.2fs", cs / 100.0)
end

-- ===================== ACTIONS =====================
local function performRaceCheckout(goClaimAfter)
  me.dncConfirm = nil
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
    me.cSel, me.cTop = 0, 0
    claimOffset = 0
    sendCmd(CMD_PILOT_UNBIND, 3, 0, "Unpaired Radio")
  else
    sendCmd(CMD_PILOT_UNBIND, 3, 2, "Signed Out")
  end
  focusIdx = 1
  lastPollTick = 0
end

local function requestCheckout(goClaim)
  if me.hasRunRaceHeat then
    me.dncConfirm = { goClaim = goClaim }
    focusIdx = 1
    uiDirty = true
  else
    performRaceCheckout(goClaim)
  end
end

local function qHeatDisp(lbl, isOQ)
  if not lbl or lbl == "---" then return "" end
  if isOQ then
    local n = string.match(lbl, "^OQ%-H(%d+)$")
    if n then return "H" .. n end
  end
  return clipStr(lbl, 6)
end

local function qClearMine(q)
  for _, r in pairs(q.rows) do
    for ci = 1, 4 do
      local s2 = r.seats[ci]
      if s2 and s2.mine and r.joinable then s2.mine = false; s2.kind = 1 end
    end
  end
end

local function qToggleSeat(rel, lbl, seatNum)
  local q = me.q
  local row = q.rows[rel]
  if not row or row.lbl ~= lbl then setToast("Heat moved - try again", 150); return end
  local seat = row.seats[seatNum]
  local wasMine = seat.mine
  qClearMine(q)
  if not wasMine then
    seat.mine = true
    q.queued = true
    q.myRel = rel
  else
    q.queued = false
    q.myRel = 255
  end
  local disp = qHeatDisp(lbl, true)
  sendCmd(CMD_PILOT_JOIN_CELL, 255, seatNum + (wasMine and 0x80 or 0x40), wasMine and ("Left " .. disp) or ("Joining " .. disp .. " " .. seat.ch), lbl)
end

local function seatText(seat)
  if seat.mine then return "YOU" end
  if seat.kind == 0 then return seat.txt end
  if seat.kind == 1 then return "JOIN" end
  if seat.kind == 3 then return "--" end
  return "--"
end

local function openHeatModal(rel)
  local q = activeQ()
  local row = q.rows[rel]
  if not row then return end
  local items = {}
  local canJoin = q.isOQ and row.joinable
  local defSel, firstOpen = 1, nil
  for i = 1, 4 do
    local seat = row.seats[i]
    local txt = (seat.fullName and seat.fullName ~= "") and seat.fullName or seatText(seat)
    local fn = nil
    if canJoin and (seat.mine or seat.kind == 1) then
      local lbl, seatNum = row.lbl, i
      txt = seat.mine and "YOU - LEAVE" or "+ JOIN"
      fn = function() qToggleSeat(rel, lbl, seatNum) end
      if seat.mine then defSel = i elseif not firstOpen then firstOpen = i end
    end
    items[i] = { lbl = seat.ch .. "  " .. txt, fn = fn }
  end
  if defSel == 1 and firstOpen and not (canJoin and row.seats[1].mine) then defSel = firstOpen end
  local dLbl = qHeatDisp(row.lbl, q.isOQ)
  local ttl = (q.isOQ and string.match(dLbl, "^H%d+$")) and ("HEAT " .. string.sub(dLbl, 2)) or clipStr(row.lbl, 8)
  modal = { title = ttl .. (canJoin and " - PICK SEAT" or ""), items = items, sel = defSel, rel = rel }
  lastPollTick = 0
end

local function queueLeave()
  local q = me.q
  qClearMine(q)
  q.queued = false
  q.myRel = 255
  if q.auto then
    sendCmd(CMD_PILOT_READY, 2, 0, "Stepped away from the queue")
  else
    sendCmd(CMD_PILOT_LEAVE, 0, 0, "Left the queue")
  end
end

local function qJump(rel)
  local q = activeQ()
  if rel and rel ~= 255 and rel < (q.total or 0) then
    q.sel = rel
    q.scroll = math.max(0, math.min(math.max(0, q.total - QV), rel - 1))
    listActive = "queue"
    lastPollTick = 0
  end
end

-- Bottom action list for the QUEUE / HEATS tab (part of the vertical focus list after the heat rows)
local function queueActions()
  local q = activeQ()
  if not q.isOQ then
    return {
      { l = "MY HEAT", fn = (q.myRel ~= 255) and function() qJump(q.myRel) end or nil },
      { l = "CURRENT", fn = function() qJump(q.curRel) end },
    }
  elseif q.queued then
    return { { l = q.auto and "STEP AWAY" or "LEAVE QUEUE", fn = queueLeave } }
  elseif q.auto and q.away then
    return { { l = "I'M BACK: REJOIN QUEUE", fn = function() sendCmd(CMD_PILOT_READY, 1, 0, "Rejoining the queue...") end } }
  end
  return { { l = "QUEUE UP", fn = function() sendCmd(CMD_PILOT_QUICK_JOIN, 0, 0, "Joining next open heat...") end } }
end

-- ================= 128x64 MONOCHROME UI =================
local function drawMonoChevron(cx, cy, dir, inv)
  local fl = inv and ERASE or 0
  local tipX = cx + dir
  local armX = cx - dir
  lcd.drawLine(armX, cy - 2, tipX, cy, SOLID, fl)
  lcd.drawLine(tipX, cy, armX, cy + 2, SOLID, fl)
end

local function drawMonoCheck(cx, cy, inv)
  local fl = inv and ERASE or 0
  lcd.drawLine(cx - 3, cy,     cx - 1, cy + 2, SOLID, fl)
  lcd.drawLine(cx - 1, cy + 2, cx + 3, cy - 2, SOLID, fl)
end

local function addMonoItem(fn)
  local idx = #buttons + 1
  buttons[idx] = { action = fn }
  return focusIdx == idx
end

local function drawDottedBox(x, y, w, h)
  lcd.drawLine(x, y, x + w - 1, y, DOTTED, 0)
  lcd.drawLine(x, y + h - 1, x + w - 1, y + h - 1, DOTTED, 0)
  lcd.drawLine(x, y, x, y + h - 1, DOTTED, 0)
  lcd.drawLine(x + w - 1, y, x + w - 1, y + h - 1, DOTTED, 0)
end

-- Softkey button; fn == nil draws it disabled (dotted, not focusable)
local function drawMonoSoftkey(x, w, lbl, fn, y)
  y = y or 53
  local cx = x + math.floor(w / 2)
  if not fn then
    drawDottedBox(x, y, w, 11)
    lcd.drawText(cx, y + 2, lbl, SMLSIZE + CENTER)
    return
  end
  local act = addMonoItem(fn)
  if act then
    lcd.drawFilledRectangle(x, y, w, 11, SOLID)
  else
    lcd.drawRectangle(x, y, w, 11, SOLID)
  end
  lcd.drawText(cx, y + 2, lbl, SMLSIZE + CENTER + (act and INVERS or 0))
end

-- Full-width menu row with chevron (focusable)
local function drawMonoRow(y, lbl, fn)
  local foc = addMonoItem(fn)
  if foc then drawMonoChevron(3, y + 5, 1, false) end
  lcd.drawText(8, y + 2, lbl, SMLSIZE)
end

local function drawScrollbar(y, h, total, vis, first)
  if total <= vis then return end
  lcd.drawLine(LCD_W - 1, y, LCD_W - 1, y + h - 1, DOTTED, 0)
  local th = math.max(4, math.floor(h * vis / total))
  local ty = y + math.floor((h - th) * first / math.max(1, total - vis))
  lcd.drawFilledRectangle(LCD_W - 2, ty, 2, th, SOLID)
end

local function drawModalFrame(mx, my, mw, mh, title)
  lcd.drawFilledRectangle(mx, my, mw, mh, ERASE)
  lcd.drawRectangle(mx, my, mw, mh, SOLID)
  lcd.drawFilledRectangle(mx + mw, my + 2, 2, mh, SOLID)
  lcd.drawFilledRectangle(mx + 2, my + mh, mw, 2, SOLID)
  lcd.drawFilledRectangle(mx + 1, my + 1, mw - 2, 9, SOLID)
  lcd.drawText(mx + 3, my + 2, title, SMLSIZE + INVERS)
end

local function drawModalPtr(x, cy)
  lcd.drawLine(x, cy - 1, x, cy + 1, SOLID, 0)
  lcd.drawPoint(x + 1, cy)
end

local function drawMonoModal()
  if not modal then return end
  local mx, my, mw = 4, 6, LCD_W - 10
  drawModalFrame(mx, my, mw, 48, modal.title)
  local vis = 4
  modal.scroll = modal.scroll or 0
  if modal.sel <= modal.scroll then modal.scroll = modal.sel - 1 end
  if modal.sel > modal.scroll + vis then modal.scroll = modal.sel - vis end
  for r = 1, math.min(vis, #modal.items) do
    local idx = modal.scroll + r
    local it = modal.items[idx]
    if it then
      local ry = my + 11 + (r - 1) * 9
      local act = (idx == modal.sel)
      if act then
        drawModalPtr(mx + 3, ry + 4)
      end
      lcd.drawText(mx + 7, ry + 1, it.lbl, SMLSIZE)
    end
  end
  if #modal.items > vis then
    local sx = mx + mw - 3
    lcd.drawLine(sx, my + 11, sx, my + 44, DOTTED, 0)
    local th = math.max(4, math.floor(34 * vis / #modal.items))
    local ty = my + 11 + math.floor((34 - th) * modal.scroll / math.max(1, #modal.items - vis))
    lcd.drawFilledRectangle(sx - 1, ty, 2, th, SOLID)
  end
end

local function drawModalButtons(mx, my, mw, l1, fn1, l2, fn2)
  if not l2 then
    local bw = mw - 8
    local bx = mx + 4
    addMonoItem(fn1)
    lcd.drawFilledRectangle(bx, my + 36, bw, 11, SOLID)
    lcd.drawText(bx + math.floor(bw / 2), my + 38, l1, SMLSIZE + INVERS + CENTER)
    return
  end
  local bw = math.floor((mw - 12) / 2)
  local f1 = addMonoItem(fn1)
  local f2 = addMonoItem(fn2)
  local bx2 = mx + 8 + bw
  if f1 then lcd.drawFilledRectangle(mx + 4, my + 36, bw, 11, SOLID) else lcd.drawRectangle(mx + 4, my + 36, bw, 11, SOLID) end
  lcd.drawText(mx + 4 + math.floor(bw / 2), my + 38, l1, SMLSIZE + (f1 and INVERS or 0) + CENTER)
  if f2 then lcd.drawFilledRectangle(bx2, my + 36, bw, 11, SOLID) else lcd.drawRectangle(bx2, my + 36, bw, 11, SOLID) end
  lcd.drawText(bx2 + math.floor(bw / 2), my + 38, l2, SMLSIZE + (f2 and INVERS or 0) + CENTER)
end

local function drawMonoOverlayModal(now)
  local offline = isOfflineOverlayActive(now)
  if not offline and not errModal and not me.dncConfirm and not unpairConfirm then return end
  buttons = {}
  local mx, my, mw = 5, 6, LCD_W - 12
  local maxCh = math.max(16, math.floor((mw - 8) / 5))
  if offline then
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    drawModalFrame(mx, my, mw, 50, "CONNECTION LOST")
    local d1 = (bpWifiState == 1 and bpIp ~= "0.0.0.0") and ("No reply from server " .. bpIp) or "Not connected to Wi-Fi"
    local l1, l2 = splitLines(d1, maxCh)
    lcd.drawText(mx + 4, my + 13, l1, SMLSIZE)
    lcd.drawText(mx + 4, my + 22, l2 or "Wi-Fi or retry", SMLSIZE)
    drawModalButtons(mx, my, mw, "WI-FI", function() openWifiManager(true) end, "RETRY", function() lastPollTick = 0; uiDirty = true end)
  elseif unpairConfirm then
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    drawModalFrame(mx, my, mw, 50, "UNPAIR RADIO?")
    lcd.drawText(mx + 4, my + 13, "Remove bind from", SMLSIZE)
    lcd.drawText(mx + 4, my + 22, "SlapRF profile?", SMLSIZE)
    drawModalButtons(mx, my, mw, "CANCEL", function() unpairConfirm = false; focusIdx = 1 end, "UNPAIR", function()
      unpairConfirm = false
      requestCheckout(true)
    end)
  elseif me.dncConfirm then
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    local goClaim = me.dncConfirm.goClaim
    drawModalFrame(mx, my, mw, 50, "FORFEIT & SIGN OUT?")
    lcd.drawText(mx + 4, my + 13, "Checkout forfeits", SMLSIZE)
    lcd.drawText(mx + 4, my + 22, "your heats (DNC).", SMLSIZE)
    drawModalButtons(mx, my, mw, "CANCEL", function() me.dncConfirm = nil; focusIdx = 1 end, "FORFEIT", function() performRaceCheckout(goClaim) end)
  else
    focusIdx = 1
    drawModalFrame(mx, my, mw, 50, clipStr(errModal.title, maxCh))
    local l1, l2 = splitLines(errModal.msg, maxCh)
    lcd.drawText(mx + 4, my + 13, l1, SMLSIZE)
    if l2 and l2 ~= "" then lcd.drawText(mx + 4, my + 22, l2, SMLSIZE) end
    drawModalButtons(mx, my, mw, "DISMISS", function() errModal = nil; uiDirty = true end)
  end
end

local function kbMaxLen()
  return ((kbMode == "callsign" or kbMode == "filter") and 12) or ((kbMode == "wifi_pass" or kbMode == "wifi_manual_pass") and 48) or 36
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

local function drawMonoKeyboardScreen()
  local maxLen = kbMaxLen()
  local hdr = (kbMode == "wifi_ssid" and "HIDDEN SSID")
    or ((kbMode == "wifi_pass" or kbMode == "wifi_manual_pass") and ("PW:" .. clipStr(wifiMgr.selSsid, 12)))
    or (kbMode == "server_ip" and "SERVER IP/HOST")
    or (kbMode == "server_auth" and "SERVER LOGIN")
    or (kbMode == "filter" and "SEARCH OR ADD PILOT")
    or "ADD PILOT CALLSIGN"
  local modeLbl = KB_MODES[kbLayer].lbl
  lcd.drawFilledRectangle(0, 0, LCD_W, 9, SOLID)
  lcd.drawText(2, 1, hdr, SMLSIZE + INVERS)
  lcd.drawText(LCD_W - 2, 1, modeLbl, SMLSIZE + INVERS + RIGHT)
  if kbCursor < 1 then kbCursor = 1 end
  if kbCursor > #kbText + 1 then kbCursor = #kbText + 1 end
  local fField = addMonoItem(kbBeginEdit)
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
  drawMonoSoftkey(0, w3, modeLbl, function() kbLayer = (kbLayer % 3) + 1 end)
  drawMonoSoftkey(w3 + 2, w3, "DEL", function()
    if #kbText > 0 then
      local delPos = (kbCursor <= #kbText) and kbCursor or #kbText
      kbText = (delPos > 1 and string.sub(kbText, 1, delPos - 1) or "") .. string.sub(kbText, delPos + 1)
      kbCursor = math.max(1, math.min(#kbText + 1, delPos))
    else
      kbMode = nil; kbEditing = false; focusIdx = 1
    end
  end)
  local okLbl = (kbMode == "wifi_ssid" and "NEXT") or ((kbMode == "wifi_pass" or kbMode == "wifi_manual_pass") and "JOIN")
    or (kbMode == "filter" and "APPLY") or (kbMode == "callsign" and "CREATE") or "SAVE"
  drawMonoSoftkey((w3 + 2) * 2, LCD_W - (w3 + 2) * 2, okLbl, submitKeyboardInput)
end

local function drawMonoWifiManagerScreen()
  if kbMode then
    drawMonoKeyboardScreen()
    return
  end
  if wifiMgr.joinPhase > 0 then
    local isConn = (wifiMgr.joinPhase == 2)
    local netName = (bpSsid ~= "" and isConn) and bpSsid or (wifiMgr.joinSsid ~= "" and wifiMgr.joinSsid or wifiMgr.selSsid)
    lcd.drawText(2, 2, isConn and "WI-FI CONNECTED" or "JOINING WI-FI", SMLSIZE + INVERS)
    lcd.drawText(4, 15, clipStr(netName, 18), SMLSIZE)
    if isConn then
      lcd.drawText(4, 27, "IP " .. ((bpIp ~= "" and bpIp ~= "0.0.0.0") and bpIp or "DHCP"), SMLSIZE)
      lcd.drawText(4, 38, wifiMgr.serverKnown and "SlapRF Server Found" or "Locating SlapRF...", SMLSIZE)
      drawMonoSoftkey(0, LCD_W, "CONTINUE", function()
        wifiMgr.open = false; wifiMgr.autoClose = false; wifiMgr.joinPhase = 0; lastPollTick = 0
      end)
    else
      lcd.drawText(4, 29, "Connecting WPA2...", SMLSIZE)
      drawMonoSoftkey(0, LCD_W, "CANCEL", function()
        wifiMgr.joinPhase = 0; wifiMgr.autoClose = false
      end)
    end
    return
  end
  lcd.drawText(2, 2, wifiMgr.savedView and "SAVED WI-FI" or "JOIN WI-FI", SMLSIZE + INVERS)
  lcd.drawText(LCD_W - 2, 2, wifiMgr.savedView and tostring(wifiMgr.total) or "1/3", SMLSIZE + INVERS + RIGHT)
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
    boxFoc = addMonoItem(function() listActive = "wifi"; listEnterFocus = true end)
  elseif listRefocus == "wifi" then
    listRefocus = nil
  end
  if not hasRows then
    lcd.drawText(4, 24, wifiMgr.scanning and "Scanning 2.4GHz..." or (wifiMgr.savedView and "No saved networks" or "No APs - tap SCAN"), SMLSIZE)
  else
    local sc = math.min(math.max(0, wifiMgr.total - vis), wifiMgr.offset or 0)
    wifiMgr.offset = sc
    for s = 1, math.min(vis, wifiMgr.total - sc) do
      local absIdx = sc + s - 1
      local r = wifiMgr.cache and wifiMgr.cache[absIdx] or nil
      local ry = 11 + (s - 1) * 10
      if inWifi and listEnterFocus and s == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
      local foc = false
      if inWifi then
        foc = addMonoItem(function() if r then selectWifiRow(absIdx, false) end end)
        buttons[#buttons].isWifiRow = true
        buttons[#buttons].rowPos = s
      end
      if foc then lcd.drawFilledRectangle(0, ry, rw, 9, SOLID) end
      local rFl = SMLSIZE + (foc and INVERS or 0)
      if r then
        lcd.drawText(2, ry + 1, clipStr(r.ssid, 17), rFl)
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
          lcd.drawText(ix, ry + 1, "..", rFl + RIGHT)
        end
      else
        lcd.drawText(2, ry + 1, "Loading...", rFl)
      end
    end
  end
  if boxFoc then
    lcd.drawRectangle(0, 11, rw, 40, SOLID)
  end
  drawScrollbar(11, 40, wifiMgr.total or 0, vis, wifiMgr.offset or 0)
  local w3 = math.floor((LCD_W - 4) / 3)
  drawMonoSoftkey(0, w3, "SCAN", function() wifiMgr.offset = 0; wifiMgr.cache = {}; listActive = nil; sendBpCmd(CMD_BP_WIFI_SCAN, 0, 0, "Scanning...") end)
  drawMonoSoftkey(w3 + 2, w3, "+SSID", function() openKeyboard("wifi_ssid", "") end)
  drawMonoSoftkey((w3 + 2) * 2, LCD_W - (w3 + 2) * 2, wifiMgr.savedView and "LIST" or "SAVED", function()
    wifiMgr.offset = 0; wifiMgr.cache = {}; listActive = nil; focusIdx = 1; sendBpCmd(CMD_BP_WIFI_SCAN, wifiMgr.savedView and 0 or 1, 0, nil)
  end)
end

local function drawMonoSplashScreen(now)
  lcd.clear()
  lcd.drawRectangle(2, 2, LCD_W - 4, LCD_H - 4, SOLID)
  lcd.drawText(math.floor(LCD_W / 2), 10, "SLAPRF", BOLD + CENTER)
  lcd.drawText(math.floor(LCD_W / 2), 25, "RACE - PILOT", SMLSIZE + CENTER)
  local bw = LCD_W - 28
  lcd.drawRectangle(14, 41, bw, 7, SOLID)
  local fillW = math.max(4, math.min(bw - 4, math.floor((bw - 4) * math.max(0, now - bootTick) / SPLASH_TICKS)))
  lcd.drawFilledRectangle(16, 43, fillW, 3, SOLID)
end

local function drawToastOrTitle(now, title, right)
  lcd.drawFilledRectangle(0, 0, LCD_W, 10, SOLID)
  if now < toastUntil and toastMsg ~= "" then
    lcd.drawText(2, 1, clipStr(toastMsg, 22), SMLSIZE + INVERS)
    return true
  end
  if title then lcd.drawText(2, 1, title, SMLSIZE + INVERS) end
  if right then lcd.drawText(LCD_W - 2, 1, right, SMLSIZE + INVERS + RIGHT) end
  return false
end

local function drawIdentityStep(now)
  drawToastOrTitle(now, "PILOT PROFILE", "2/3")
  local cx = math.floor(LCD_W / 2)
  lcd.drawRectangle(2, 13, LCD_W - 4, 34, SOLID)
  lcd.drawText(cx, 20, clipStr(me.boundName ~= "" and me.boundName or "Pilot", 16), BOLD + CENTER)
  lcd.drawText(cx, 32, "ELRS radio paired", SMLSIZE + CENTER)
  drawMonoSoftkey(2, 70, "CONTINUE", function()
    me.identityConfirmed = true; focusIdx = 1; lastPollTick = 0
  end)
  drawMonoSoftkey(75, LCD_W - 77, "NOT ME", function()
    claimMode = true
    me.claimFromSignIn = true
    me.claimCache = {}
    me.claimScroll = 0
    me.cSel, me.cTop = 0, 0
    claimOffset = 0
    listActive = nil
    focusIdx = 1
    lastPollTick = 0
  end)
end

local function drawStep1(now)
  drawToastOrTitle(now, "JOIN RACE", "3/3")
  local cx = math.floor(LCD_W / 2)
  lcd.drawRectangle(2, 13, LCD_W - 4, 34, SOLID)
  local title = me.hasActiveRace and (me.eventName ~= "" and me.eventName or "Race Event") or "No Active Race"
  lcd.drawText(cx, 20, clipStr(title, 16), BOLD + CENTER)
  local meta = me.hasActiveRace
    and string.format("%d pilots|%d heats", me.pilotCount, me.heatCount)
    or "Waiting for Director"
  lcd.drawText(cx, 32, meta, SMLSIZE + CENTER)
  if me.hasActiveRace then
    drawMonoSoftkey(2, LCD_W - 4, "JOIN RACE", function()
      me.raceConfirmed = true
      tab = 0
      focusIdx = 1
      sendCmd(CMD_PILOT_JOIN_EVENT, 1, 0, "Checked In")
      lastPollTick = 0
    end)
  else
    drawMonoSoftkey(2, LCD_W - 4, "REFRESH", function() lastPollTick = 0; setToast("Refreshing...", 100) end)
  end
end

local function claimRowAt(v)
  -- v: 0 = filter, 1 = new pilot, 2.. = pilots
  if v == 0 then
    local flt = me.claimFilter or ""
    return flt ~= "" and ("SEARCH: " .. clipStr(flt, 12)) or "SEARCH OR ADD"
  elseif v == 1 then
    return "+ ADD PILOT"
  end
  local c = me.claimCache[v - 2]
  return c and clipStr(c.name, 18) or "Loading..."
end

local function activateClaimRow(v)
  if v == 0 then
    openKeyboard("filter", me.claimFilter or "")
  elseif v == 1 then
    openKeyboard("callsign", me.claimFilter or "")
  else
    local c = me.claimCache[v - 2]
    if c then
      local fromSignIn = me.claimFromSignIn
      claimMode = false
      me.claimFromSignIn = false
      me.boundName = c.name
      me.uidBound = true
      me.identityConfirmed = not fromSignIn
      focusIdx = 1
      sendCmd(CMD_PILOT_CLAIM, c.slot, 0x13, "Paired " .. c.name)
      lastPollTick = 0
    end
  end
end

local function drawClaim(now)
  if me.claimFromSignIn and me.uidBound and me.boundName ~= "" then
    drawToastOrTitle(now, "FIND / ADD PILOT", nil)
  else
    drawToastOrTitle(now, "PILOT PROFILE", "2/3")
  end
  local flt = me.claimFilter or ""
  drawMonoSoftkey(0, 52, flt ~= "" and ("S:" .. clipStr(flt, 6)) or "SEARCH", function() openKeyboard("filter", flt) end, 11)
  drawMonoSoftkey(54, LCD_W - 54, "+ ADD PILOT", function() openKeyboard("callsign", flt) end, 11)
  local total = me.claimTotal or 0
  local vis = 4
  local maxSc = math.max(0, total - vis)
  if (me.claimScroll or 0) > maxSc then me.claimScroll = maxSc end
  local sc = me.claimScroll or 0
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
    boxFoc = addMonoItem(function() listActive = "claim"; listEnterFocus = true end)
  elseif listRefocus == "claim" then
    listRefocus = nil
  end
  for i = 1, vCnt do
    local absIdx = sc + i - 1
    local c = me.claimCache[absIdx]
    local ry = 24 + (i - 1) * 10
    if inClaim and listEnterFocus and i == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
    local foc = false
    if inClaim then
      foc = addMonoItem(function()
        if c then
          local fromSignIn = me.claimFromSignIn
          listActive = nil
          claimMode = false
          me.claimFromSignIn = false
          me.boundName = c.name
          me.uidBound = true
          me.identityConfirmed = not fromSignIn
          focusIdx = 1
          sendCmd(CMD_PILOT_CLAIM, c.slot, 0x13, "Paired " .. c.name)
          lastPollTick = 0
        end
      end)
      buttons[#buttons].isClaimRow = true
      buttons[#buttons].rowPos = i
    end
    if foc then lcd.drawFilledRectangle(0, ry, rw, 9, SOLID) end
    lcd.drawText(2, ry + 1, c and clipStr(c.name, 20) or "Loading...", SMLSIZE + (foc and INVERS or 0))
  end
  if boxFoc then
    lcd.drawRectangle(0, 24, rw, vCnt * 10, SOLID)
  end
  drawScrollbar(24, 39, total, vis, sc)
end

local function lapAudioLbl(m)
  local v = (m ~= nil) and m or getLapAudioMode()
  return (v == 0 and "OFF") or (v == 1 and "BEEP") or "VOICE"
end

local function drawLandingMenu(now)
  drawToastOrTitle(now, "RACE PILOT", me.ch)
  local stBadge = (me.seated and me.awayHeats == 0 and (me.heatInReview and "REVIEW" or (me.heatConfirmed and "CONF" or "UP NOW")))
    or (me.seated and me.awayHeats == 1 and "UP NEXT")
    or (me.qQueued and "QUEUED")
    or (me.ready and "READY")
    or (me.qAway and "AWAY")
    or "WAIT"
  local qBadge = me.isOpenQual and (me.qAuto and "AUTO" or "OPEN") or (me.heatCount > 0 and (me.heatCount .. "H") or "--")
  local sBadge = me.heatCount > 0 and (me.heatCount .. "H") or "--"
  local rows
  if me.isOpenQual then
    rows = {
      { "My Race",   stBadge,                                 function() navTo(1); focusIdx = 1 end },
      { "Queue",     qBadge,                                  function() navTo(2); me.q.scrollInit = false; focusIdx = 1 end },
      { "Schedule",  sBadge,                                  function() navTo(5); me.sched.scrollInit = false; focusIdx = 1 end },
      { "Standings", me.rank > 0 and ("#" .. me.rank) or "--", function() navTo(3); focusIdx = 1 end },
      { "Profile",   clipStr(me.name, 9),                     function() navTo(4); focusIdx = 1 end },
      { "Settings",  lapAudioLbl(),                           function() me.audioEdit = nil; navTo(6); focusIdx = 1 end },
    }
  else
    rows = {
      { "My Race",   stBadge,                                 function() navTo(1); focusIdx = 1 end },
      { "Schedule",  sBadge,                                  function() navTo(2); me.q.scrollInit = false; focusIdx = 1 end },
      { "Standings", me.rank > 0 and ("#" .. me.rank) or "--", function() navTo(3); focusIdx = 1 end },
      { "Profile",   clipStr(me.name, 9),                     function() navTo(4); focusIdx = 1 end },
      { "Settings",  lapAudioLbl(),                           function() me.audioEdit = nil; navTo(6); focusIdx = 1 end },
    }
  end
  if unifiedMode and canDirect then
    rows[#rows + 1] = { "Director", "DIR", function() switchViewReq = "SWITCH_TO_DIR" end }
  end
  local vis = 5
  local nRows = #rows
  local maxSc = math.max(0, nRows - vis)
  local sc = math.min(maxSc, math.max(0, me.menuScroll or 0))
  me.menuScroll = sc
  local rw = (nRows > vis) and (LCD_W - 4) or LCD_W
  for i = 1, math.min(vis, nRows - sc) do
    local idx = sc + i
    local ry = 12 + (i - 1) * 10
    local foc = addMonoItem(rows[idx][3])
    buttons[#buttons].isMenuRow = true
    buttons[#buttons].rowPos = i
    buttons[#buttons].menuVis = vis
    buttons[#buttons].menuTot = nRows
    if foc then drawMonoChevron(3, ry + 4, 1, false) end
    lcd.drawText(8, ry + 1, rows[idx][1], SMLSIZE)
    lcd.drawText(rw - 3, ry + 1, rows[idx][2], SMLSIZE + RIGHT)
  end
  if nRows > vis then
    local th = math.max(8, math.floor(48 * vis / nRows))
    local ty = 12 + math.floor((48 - th) * sc / math.max(1, maxSc))
    lcd.drawFilledRectangle(LCD_W - 2, ty, 2, th, SOLID)
  end
end

local function drawPageHeader(now)
  if tab == 1 then
    local armedNow = isQuadArmed()
    local isReview = me.seated and me.awayHeats == 0 and me.heatInReview
    local isDone   = me.seated and me.awayHeats == 0 and me.heatConfirmed
    local rTag = armedNow and ("FLY " .. me.ch)
      or (me.eStop and "E-STOP")
      or (isReview and ("REV " .. me.ch))
      or (isDone and ("DONE " .. me.ch))
      or me.ch
    drawToastOrTitle(now, "MY RACE", rTag)
  elseif tab == 2 or tab == 5 then
    local q = activeQ()
    local isSchedTab = (tab == 5) or (not me.isOpenQual)
    local hdr = isSchedTab and "SCHEDULE" or "QUEUE"
    if (not isSchedTab) and q.queued then
      local myRow = (q.myRel ~= 255) and q.rows[q.myRel] or nil
      local myHeat = myRow and qHeatDisp(myRow.lbl, true) or qHeatDisp(me.heatLabel, true)
      if myHeat == "" then myHeat = clipStr(me.heatLabel, 5) end
      local myCh = (me.ch and me.ch ~= "" and me.ch ~= "PIT") and me.ch or "--"
      if myRow then
        for ci = 1, 4 do
          if myRow.seats[ci].mine and myRow.seats[ci].ch ~= "--" then myCh = myRow.seats[ci].ch end
        end
      end
      if myHeat ~= "" then hdr = "QUEUE(" .. myHeat .. "-" .. myCh .. ")" end
    elseif isSchedTab then
      local away = (q.myRel ~= 255 and q.curRel ~= 255 and q.myRel >= q.curRel) and (q.myRel - q.curRel)
        or (me.seated and me.awayHeats or nil)
      if away == 0 then hdr = "SCHEDULE(NOW)"
      elseif away == 1 then hdr = "SCHEDULE(NEXT)"
      elseif away and away > 1 and away < 255 then hdr = string.format("SCHED(IN %d)", away) end
    end
    local rBadge = (not isSchedTab) and (me.qAuto and "AUTO" or "OQ") or ((q.total or 0) > 0 and (q.total .. "H") or (me.heatCount > 0 and (me.heatCount .. "H") or nil))
    drawToastOrTitle(now, hdr, rBadge)
  else
    drawToastOrTitle(now, "STANDINGS", me.rank > 0 and ("#" .. me.rank .. "/" .. me.totalPilots) or "--")
  end
end

local function drawMyRace(now)
  local armedNow = isQuadArmed()
  local isReview = me.seated and me.awayHeats == 0 and me.heatInReview
  local isDone   = me.seated and me.awayHeats == 0 and me.heatConfirmed
  local inFlight = armedNow or (me.heatRunning and me.seated and me.awayHeats == 0 and not me.seatFinished and not isReview and not isDone)
  local isUpNow  = me.seated and me.awayHeats == 0 and not isReview and not isDone and not me.seatFinished
  local isUpNext = me.seated and me.awayHeats == 1
  local shortLbl = qHeatDisp(me.heatLabel, me.isOpenQual)
  if shortLbl == "" then shortLbl = clipStr(me.heatLabel, 6) end

  if inFlight then
    local posStr = (me.heatPos and me.heatPos > 0)
      and string.format("P%d/%d", me.heatPos, math.max(me.heatPos, me.heatPilots or 0))
      or (me.rank > 0 and string.format("#%d/%d", me.rank, me.totalPilots) or me.ch)
    lcd.drawText(2, 12, (armedNow and "IN FLIGHT " or "LIVE ") .. shortLbl, SMLSIZE)
    lcd.drawText(LCD_W - 2, 12, posStr, SMLSIZE + RIGHT)
    local bigTxt = (me.laps > 0 and me.lastCs > 0) and fmtCs(me.lastCs) or (me.heatRunning and "GO!" or "ARMED")
    lcd.drawText(2, 22, bigTxt, DBLSIZE)
    local lapStr = (me.targetLaps and me.targetLaps > 0) and string.format("L%d/%d", me.laps or 0, me.targetLaps) or ("L" .. tostring(me.laps or 0))
    lcd.drawText(LCD_W - 2, 23, lapStr, SMLSIZE + RIGHT)
    if me.clockSec and me.clockSec > 0 then
      lcd.drawText(LCD_W - 2, 33, string.format("%d:%02d", math.floor(me.clockSec / 60), me.clockSec % 60), SMLSIZE + RIGHT)
    end
    lcd.drawFilledRectangle(0, 52, LCD_W, 12, SOLID)
    lcd.drawText(64, 54, armedNow and "LOCKED - IN FLIGHT" or "HEAT LIVE - ARM TO FLY", SMLSIZE + CENTER + INVERS)
    return
  end

  local alerted = (now < alertFlashUntil) or me.eStop or (isUpNow and not me.ready) or isUpNext
  local head
  if me.eStop then
    head = "E-STOP: HOLD ON PADS"
  elseif me.seated then
    if isReview then
      head = (me.heatPos and me.heatPos > 0) and string.format("IN REVIEW: %s (P%d)", shortLbl, me.heatPos) or ("IN REVIEW: " .. shortLbl)
    elseif isDone then
      head = (me.heatPos and me.heatPos > 0) and string.format("CONFIRMED: %s (P%d)", shortLbl, me.heatPos) or ("CONFIRMED: " .. shortLbl)
    elseif me.seatFinished and me.awayHeats == 0 then
      head = (me.heatPos and me.heatPos > 0) and string.format("FINISHED P%d: %s", me.heatPos, shortLbl) or ("FINISHED: " .. shortLbl)
    elseif isUpNow then head = "UP NOW: " .. shortLbl
    elseif isUpNext then head = "UP NEXT: " .. shortLbl
    else head = string.format("UP IN %d HEATS (%s)", me.awayHeats, shortLbl) end
  elseif me.isOpenQual then
    head = me.qAway and "STEPPED AWAY" or "NOT QUEUED"
  elseif me.eliminated then
    head = me.isQualifier and "BELOW CUTOFF" or "ELIMINATED"
  else
    head = "NOT SEATED YET"
  end
  if alerted then
    lcd.drawFilledRectangle(0, 11, LCD_W, 11, SOLID)
    lcd.drawText(64, 13, head, SMLSIZE + CENTER + INVERS)
  else
    lcd.drawText(64, 13, head, SMLSIZE + CENTER)
    lcd.drawLine(0, 22, LCD_W - 1, 22, DOTTED, 0)
  end

  local rankVal = me.rank > 0 and string.format("#%d/%d", me.rank, me.totalPilots) or "--"
  local hasHeatPos = (me.heatPos and me.heatPos > 0)
  local midTitle = me.isQualifier and "3-CON" or "POS"
  local midVal   = me.isQualifier and fmtCs(me.metricCs) or (hasHeatPos and string.format("P%d/%d", me.heatPos, math.max(me.heatPos, me.heatPilots or 0)) or "--")
  lcd.drawText(21,  26, "RANK",   SMLSIZE + CENTER)
  lcd.drawText(21,  36, rankVal,  SMLSIZE + CENTER)
  lcd.drawLine(42,  26, 42, 46, DOTTED, 0)
  lcd.drawText(64,  26, midTitle, SMLSIZE + CENTER)
  lcd.drawText(64,  36, midVal,   SMLSIZE + CENTER)
  lcd.drawLine(85,  26, 85, 46, DOTTED, 0)
  lcd.drawText(107, 26, "BEST",   SMLSIZE + CENTER)
  lcd.drawText(107, 36, fmtCs(me.pbCs), SMLSIZE + CENTER)

  if isUpNow and not me._wasUpNow and not me.ready then
    focusIdx = 1
  end
  me._wasUpNow = isUpNow

  local rLbl, rFn
  if isUpNow then
    rLbl = me.ready and "READY(STG)" or "READY UP"
    rFn = function() sendCmd(CMD_PILOT_READY, me.ready and 2 or 1, 1, me.ready and "Cleared Ready" or "Marked Ready!") end
  elseif me.isOpenQual then
    if me.qQueued then
      rLbl = "QUEUED (" .. shortLbl .. ")"
      rFn = function()
        me.qQueued = false
        sendCmd(CMD_PILOT_READY, 2, 0, me.qAuto and "Stepped away" or "Left queue")
      end
    else
      rLbl = "QUEUE UP"
      rFn = function() sendCmd(CMD_PILOT_READY, 1, 0, "Queuing for next heat...") end
    end
  end
  local aOn = (getLapAudioMode() > 0)
  local function toggleVoice()
    local nxt = (getLapAudioMode() > 0) and 0 or 2
    setLapAudioMode(nxt)
    if playFile then playFile(nxt > 0 and "/SCRIPTS/TOOLS/SlapRF/snd/ann_on.wav" or "/SCRIPTS/TOOLS/SlapRF/snd/ann_off.wav")
    elseif playTone then playTone(nxt > 0 and 1760 or 880, 55, 0, PLAY_NOW or 0) end
    setToast(nxt > 0 and "Lap Voice: ON" or "Lap Voice: OFF", 120)
  end
  local canSyncVtx = (isUpNow and me.ch ~= "--")
  if not rFn then
    drawMonoSoftkey(0, LCD_W, aOn and "LAP VOICE: ON" or "LAP VOICE: OFF", toggleVoice, 52)
  elseif canSyncVtx then
    drawMonoSoftkey(0,  62, rLbl, rFn, 52)
    drawMonoSoftkey(64, 30, "VTX", function() sendCmd(CMD_PILOT_SYNC_VTX, 0, 0, "Sync VTX " .. me.ch) end, 52)
    drawMonoSoftkey(96, 32, aOn and "V:ON" or "V:OFF", toggleVoice, 52)
  else
    drawMonoSoftkey(0,  86, rLbl, rFn, 52)
    drawMonoSoftkey(88, 40, aOn and "V:ON" or "V:OFF", toggleVoice, 52)
  end
end

local function drawQueue()
  local q = activeQ()
  local tot = q.total or 0
  local isOQ = q.isOQ
  local acts = queueActions()
  me.qActs = acts
  local n = tot + #acts
  if q.sel < 0 then q.sel = 0 end
  if q.sel > n - 1 then q.sel = math.max(0, n - 1) end
  if q.sel >= tot then
    local a = acts[q.sel - tot + 1]
    if a and not a.fn then
      q.sel = (tot > 0) and math.min(math.max(q.myRel ~= 255 and q.myRel or 0, 0), tot - 1) or (tot + #acts - 1)
    end
  end
  if q.scroll > math.max(0, tot - QV) then q.scroll = math.max(0, tot - QV) end

  local inQueue = (tot > 0) and (listActive == "queue")
  if tot == 0 and listActive == "queue" then listActive = nil end
  local qBoxFoc = false
  if tot > 0 and not inQueue then
    local idx = #buttons + 1
    if listRefocus == "queue" then listRefocus = nil; focusIdx = idx end
    qBoxFoc = addMonoItem(function()
      listActive = "queue"
      q.sel = math.max(q.scroll, math.min(tot - 1, q.scroll))
    end)
  elseif listRefocus == "queue" then
    listRefocus = nil
  end

  if not q.seen then
    lcd.drawText(4, 26, "Loading heats...", SMLSIZE)
  elseif tot == 0 then
    lcd.drawText(2, 14, isOQ and "No upcoming heats yet" or "No heats generated yet", SMLSIZE)
    lcd.drawText(2, 24, isOQ and "Tap QUEUE UP below" or "The Race Director will", SMLSIZE)
    lcd.drawText(2, 32, isOQ and "to start the next heat" or "publish the schedule", SMLSIZE)
  else
    local rw = (tot > QV) and (LCD_W - 4) or LCD_W
    local hdrRow = q.rows[q.scroll] or q.rows[0]
    if not hdrRow then
      for _, r in pairs(q.rows) do hdrRow = r; break end
    end
    lcd.drawText(2, 11, "HEAT", SMLSIZE)
    for i = 1, 4 do
      local chLbl = (hdrRow and hdrRow.seats[i] and hdrRow.seats[i].ch ~= "--") and hdrRow.seats[i].ch or ("S" .. tostring(i))
      lcd.drawText(46 + (i - 1) * 19 + 9, 11, chLbl, SMLSIZE + CENTER)
    end
    for h = 1, math.min(QV, tot - q.scroll) do
      local rel = q.scroll + h - 1
      local row = q.rows[rel]
      local ry = 20 + (h - 1) * 9
      local foc = inQueue and (rel == q.sel)
      if foc then drawMonoChevron(2, ry + 4, 1, false) end
      local fl = SMLSIZE
      if row then
        local isDone = (row.st == 4 or row.st == 5 or row.st == 7)
        if isDone then lcd.drawFilledRectangle(6, ry, rw - 6, 9, SOLID) end
        local rfl = fl + (isDone and INVERS or 0)
        local hLbl = qHeatDisp(row.lbl, isOQ)
        lcd.drawText(7, ry + 1, hLbl, rfl)
        for i = 1, 4 do
          local mx = 46 + (i - 1) * 19 + 9
          local seat = row.seats[i]
          if isOQ then
            if seat.mine then
              drawMonoCheck(mx, ry + 4, isDone)
            elseif seat.kind == 0 then
              lcd.drawText(mx, ry + 1, "X", rfl + CENTER)
            elseif seat.kind == 1 then
              -- Open slot: intentionally empty space
            else
              lcd.drawText(mx, ry + 1, "-", rfl + CENTER)
            end
          else
            if seat.mine then
              drawMonoCheck(mx, ry + 4, isDone)
            elseif seat.kind == 0 then
              lcd.drawText(mx, ry + 1, "X", rfl + CENTER)
            else
              lcd.drawText(mx, ry + 1, "--", rfl + CENTER)
            end
          end
        end
      end
    end
    if qBoxFoc then
      lcd.drawRectangle(0, 20, rw, math.min(QV, tot - q.scroll) * 9, SOLID)
    end
    drawScrollbar(20, QV * 9, tot, QV, q.scroll)
  end

  local na = #acts
  local w = math.floor((LCD_W - 2 * (na - 1)) / na)
  for i = 1, na do
    local a = acts[i]
    local x = (i - 1) * (w + 2)
    local foc = (not inQueue) and a.fn ~= nil and addMonoItem(a.fn) or false
    local cx = x + math.floor(w / 2)
    if not a.fn then
      drawDottedBox(x, 53, w, 11)
      lcd.drawText(cx, 55, a.l, SMLSIZE + CENTER)
    else
      if foc then lcd.drawFilledRectangle(x, 53, w, 11, SOLID) else lcd.drawRectangle(x, 53, w, 11, SOLID) end
      lcd.drawText(cx, 55, a.l, SMLSIZE + CENTER + (foc and INVERS or 0))
    end
  end
end

local function fmtCs1(cs)
  if not cs or cs <= 0 then return "--" end
  return string.format("%.1f", cs / 100.0)
end

local function drawStats()
  local tot = me.totalPilots or 0
  local maxSc = math.max(0, tot - 4)
  if (me.statScroll or 0) > maxSc then me.statScroll = maxSc end
  local hasBar = tot > 4
  local rw = hasBar and (LCD_W - 4) or LCD_W
  local lapX = rw - 35
  lcd.drawText(2, 11, "# PILOT", SMLSIZE)
  lcd.drawText(lapX, 11, "LAP", SMLSIZE + RIGHT)
  lcd.drawText(rw - 2, 11, "3C", SMLSIZE + RIGHT)
  if me.statCount == 0 then
    lcd.drawText(math.floor(LCD_W / 2), 34, "No laps recorded yet", SMLSIZE + CENTER)
    return
  end
  local cut = me.cutline or 0
  local curY = 21
  for i = 1, me.statCount do
    if curY + 9 > LCD_H then break end
    local r = me.stats[i]
    local ry = curY
    local maxNm = (r.rank >= 10) and 7 or 8
    lcd.drawText(2, ry + 1, string.format("%d %s", r.rank, clipStr(r.name, maxNm)), SMLSIZE)
    lcd.drawText(lapX, ry + 1, fmtCs1(r.pbCs), SMLSIZE + RIGHT)
    lcd.drawText(rw - 2, ry + 1, fmtCs1(r.metricCs), SMLSIZE + RIGHT)
    curY = curY + 10
    if cut > 0 and r.rank == cut and r.rank < tot and curY + 8 <= LCD_H then
      local cLbl = me.isQualCut and "CUTOFF" or "ELIM"
      local cw = #cLbl * 6 + 2
      local cx0 = math.floor((rw - cw) / 2)
      lcd.drawLine(0, curY + 3, cx0 - 2, curY + 3, DOTTED, 0)
      lcd.drawLine(cx0 + cw + 1, curY + 3, rw - 1, curY + 3, DOTTED, 0)
      lcd.drawText(math.floor(rw / 2), curY, cLbl, SMLSIZE + CENTER)
      curY = curY + 8
    end
  end
  drawScrollbar(21, 40, tot, 4, me.statScroll or 0)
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
  drawToastOrTitle(now, "SETTINGS", isEd and "ROLL" or "AUDIO")
  local ry = 13
  local curVal = isEd and me.audioEdit or getLapAudioMode()
  local foc = addMonoItem(function()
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
  if foc or isEd then drawMonoChevron(2, ry + 4, 1, false) end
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
  local uid = (me.elrsGogglesUid ~= "" and me.elrsGogglesUid) or me.elrsRadioUid or ""
  local paired = (uid ~= "")
  drawToastOrTitle(now, "PROFILE", paired and "PAIRED" or "UNPAIRED")
  lcd.drawText(2, 12, clipStr(me.name, 14), BOLD)
  lcd.drawText(LCD_W - 2, 13, (me.ch and me.ch ~= "" and me.ch ~= "PIT") and me.ch or "--", SMLSIZE + RIGHT)
  lcd.drawText(2, 25, "ELRS UID", SMLSIZE)
  lcd.drawText(2, 34, uid ~= "" and uid or "Auto-bound on claim", SMLSIZE)
  drawMonoSoftkey(0, 63, "SIGN OUT", function() requestCheckout(false) end)
  drawMonoSoftkey(65, 63, "UNPAIR", function() unpairConfirm = true; focusIdx = 1 end)
end

local function drawMonoUI(now)
  if not splashDone then
    drawMonoSplashScreen(now)
    return
  end
  local _ovOpen = (isOfflineOverlayActive(now) or errModal ~= nil or me.dncConfirm ~= nil or unpairConfirm or modal ~= nil)
  local _savedFocus = focusIdx
  if _ovOpen then focusIdx = 0 end
  lcd.clear()
  lcd.drawFilledRectangle(0, 0, LCD_W, 10, SOLID)

  if wifiMgr.open then
    drawMonoWifiManagerScreen()
  elseif kbMode then
    drawMonoKeyboardScreen()
  elseif isDiscoveringInitial() then
    local authReq = bit32.btest(bpFlags, 0x10)
    lcd.drawText(2, 2, authReq and "LOGIN REQUIRED" or "DISCOVERING SLAPRF", SMLSIZE + INVERS)
    local bpOk = (lastBpTick > 0) and ((now - lastBpTick) < 500)
    lcd.drawText(2, 13, "1.Backpack: " .. (bpOk and "OK" or "WAIT"), SMLSIZE)
    local wLine = (bpWifiState == 1 and bpIp ~= "0.0.0.0") and clipStr(bpSsid ~= "" and bpSsid or bpIp, 13)
      or (bpWifiState == 3 and "AUTH ERR" or "TAP WI-FI")
    lcd.drawText(2, 24, "2.Wi-Fi: " .. wLine, SMLSIZE)
    lcd.drawText(2, 35, "3.Srv: " .. (authReq and "HTTP 401" or (bpServerIp ~= "" and clipStr(bpServerIp, 14) or "mDNS/5489")), SMLSIZE)
    local w3 = math.floor((LCD_W - 4) / 3)
    drawMonoSoftkey(0, w3, "WI-FI", function() openWifiManager(true) end)
    drawMonoSoftkey(w3 + 2, w3, "IP", function() openKeyboard("server_ip", bpServerIp) end)
    drawMonoSoftkey((w3 + 2) * 2, LCD_W - (w3 + 2) * 2, authReq and "LOGIN" or "SCAN", function()
      if authReq then openKeyboard("server_auth", "") else lastPollTick = 0 end
    end)
  elseif claimMode then
    drawClaim(now)
  elseif not me.identityConfirmed then
    drawIdentityStep(now)
  elseif not me.raceConfirmed then
    drawStep1(now)
  elseif tab == 0 then
    drawLandingMenu(now)
    drawMonoModal()
  elseif tab == 4 then
    drawProfile(now)
  elseif tab == 6 then
    drawSettings(now)
  else
    if tab < 1 or tab > 6 then tab = 0; drawLandingMenu(now); drawMonoModal() else
      drawPageHeader(now)
      if tab == 1 then drawMyRace(now)
      elseif tab == 2 or tab == 5 then drawQueue()
      else drawStats() end
      drawMonoModal()
    end
  end
  if _ovOpen then focusIdx = _savedFocus end
  drawMonoOverlayModal(now)
end

-- ===================== KEY EVENTS =====================
local function cycleButtons(event)
  if #buttons == 0 then return end
  local cur = buttons[focusIdx]
  if event == EVT_VIRTUAL_NEXT then
    if cur and cur.isMenuRow and cur.rowPos == cur.menuVis and ((me.menuScroll or 0) + cur.menuVis) < (cur.menuTot or 0) then
      me.menuScroll = (me.menuScroll or 0) + 1
      return
    end
    if focusIdx < #buttons then focusIdx = focusIdx + 1 end
  elseif event == EVT_VIRTUAL_PREV then
    if cur and cur.isMenuRow and cur.rowPos == 1 and (me.menuScroll or 0) > 0 then
      me.menuScroll = (me.menuScroll or 0) - 1
      return
    end
    if focusIdx > 1 then focusIdx = focusIdx - 1 end
  elseif event == EVT_VIRTUAL_ENTER then
    local b = buttons[focusIdx > 0 and focusIdx or 1]
    if b and b.action then b.action() end
  end
end

local function queueStep(dir)
  local q = me.q
  local acts = me.qActs or {}
  local tot = q.total or 0
  local n = tot + #acts
  if n == 0 then return end
  local s = q.sel
  for _ = 1, n do
    s = (s + dir) % n
    if s < tot or (acts[s - tot + 1] and acts[s - tot + 1].fn) then break end
  end
  q.sel = s
  qEnsureSelVisible(q)
end

local function handleEvents(event)
  local now = getTime()
  if isQuadArmed() and not isOfflineOverlayActive(now) then
    if event ~= 0 then setToast("LOCKED - IN FLIGHT", 110) end
    return false
  end
  if isOfflineOverlayActive(now) then
  if event == EVT_VIRTUAL_EXIT then return true end
  cycleButtons(event)
    return false
  end
  if unpairConfirm then
    if event == EVT_VIRTUAL_EXIT then unpairConfirm = false; focusIdx = 1; return false end
    cycleButtons(event)
    return false
  end
  if me.dncConfirm then
  if event == EVT_VIRTUAL_EXIT then me.dncConfirm = nil; focusIdx = 1; return false end
  cycleButtons(event)
    return false
  end
  if errModal then
    if event == EVT_VIRTUAL_EXIT or event == EVT_VIRTUAL_ENTER then
      errModal = nil
      focusIdx = 1
      uiDirty = true
    end
    return false
  end
  if modal then
  if event == EVT_VIRTUAL_EXIT then modal = nil; return false end
    if event == EVT_VIRTUAL_NEXT then if modal.sel < #modal.items then modal.sel = modal.sel + 1 end; return false end
    if event == EVT_VIRTUAL_PREV then if modal.sel > 1 then modal.sel = modal.sel - 1 end; return false end
    if event == EVT_VIRTUAL_ENTER then
      local it = modal.items[modal.sel]
      modal = nil
      if it and it.fn then it.fn() end
    end
    return false
  end
  if kbMode and handleMonoKbEvent(event) then uiDirty = true; return false end
  if tab == 6 and me.audioEdit ~= nil then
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
    if kbMode then kbMode = nil; focusIdx = 1; return false end
    if listActive then
      listRefocus = listActive
      listActive = nil
      return false
    end
    if wifiMgr.open then
      if wifiMgr.startup then return true end
      wifiMgr.open = false; wifiMgr.autoClose = false; focusIdx = 1; lastPollTick = 0; return false
    end
    if isDiscoveringInitial() then return true end
    if claimMode then
      if me.claimFromSignIn and me.uidBound and me.boundName ~= "" then
        me.claimFromSignIn = false
        claimMode = false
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
    if not me.raceConfirmed then
      me.identityConfirmed = false
      focusIdx = 1
      lastPollTick = 0
      return false
    end
    if tab > 0 then listActive = nil; tab = 0; focusIdx = 1; lastPollTick = 0; return false end
    me.raceConfirmed = false
    focusIdx = 1
    lastPollTick = 0
    return false
  end
  local inTabs = not wifiMgr.open and not kbMode and not isDiscoveringInitial() and me.raceConfirmed and not claimMode
  if inTabs then
    local order = me.isOpenQual and { 1, 2, 5, 3, 4, 6 } or { 1, 2, 3, 4, 6 }
    if EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE then
      local nxt = order[1]
      for i = 1, #order do if order[i] == tab then nxt = order[(i % #order) + 1]; break end end
      navTo(nxt); focusIdx = 1
      if tab == 2 then me.q.scrollInit = false end
      if tab == 5 then me.sched.scrollInit = false end
      return false
    end
    if EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE then
      local prv = order[#order]
      for i = 1, #order do if order[i] == tab then prv = order[i == 1 and #order or (i - 1)]; break end end
      navTo(prv); focusIdx = 1
      if tab == 2 then me.q.scrollInit = false end
      if tab == 5 then me.sched.scrollInit = false end
      return false
    end
    if tab == 2 or tab == 5 then
      if listActive == "queue" then
        local q = activeQ()
        local tot = q.total or 0
        if event == EVT_VIRTUAL_NEXT and tot > 0 then
          if q.sel < tot - 1 then
            q.sel = q.sel + 1
            if q.sel >= q.scroll + QV then q.scroll = q.sel - QV + 1; lastPollTick = 0 end
          end
        elseif event == EVT_VIRTUAL_PREV and tot > 0 then
          if q.sel > 0 then
            q.sel = q.sel - 1
            if q.sel < q.scroll then q.scroll = q.sel; lastPollTick = 0 end
          end
        elseif event == EVT_VIRTUAL_ENTER and tot > 0 and q.sel < tot then
          openHeatModal(q.sel)
        end
        return false
      end
      cycleButtons(event)
      return false
    elseif tab == 3 then
      local maxSc = math.max(0, (me.totalPilots or 0) - 4)
      if event == EVT_VIRTUAL_NEXT and (me.statScroll or 0) < maxSc then
        me.statScroll = (me.statScroll or 0) + 1
        lastPollTick = 0
      elseif event == EVT_VIRTUAL_PREV and (me.statScroll or 0) > 0 then
        me.statScroll = (me.statScroll or 0) - 1
        lastPollTick = 0
      end
      return false
    end
  end
  if not wifiMgr.open and not kbMode and not isDiscoveringInitial() and claimMode and listActive == "claim" then
    local firstL, lastL = 0, 0
    for i = 1, #buttons do
      if buttons[i].isClaimRow then
        if firstL == 0 then firstL = i end
        lastL = i
      end
    end
    if firstL > 0 then
      if event == EVT_VIRTUAL_NEXT then
        if focusIdx >= lastL then
          if ((me.claimScroll or 0) + 4) < (me.claimTotal or 0) then
            me.claimScroll = (me.claimScroll or 0) + 1
            lastPollTick = 0
          end
        elseif focusIdx < firstL then
          focusIdx = firstL
        else
          focusIdx = focusIdx + 1
        end
        return false
      elseif event == EVT_VIRTUAL_PREV then
        if focusIdx <= firstL then
          if (me.claimScroll or 0) > 0 then
            me.claimScroll = (me.claimScroll or 0) - 1
            lastPollTick = 0
          end
        elseif focusIdx > lastL then
          focusIdx = lastL
        else
          focusIdx = focusIdx - 1
        end
        return false
      end
    end
  end
  if wifiMgr.open and not kbMode and wifiMgr.joinPhase == 0 and listActive == "wifi" then
    local firstL, lastL = 0, 0
    for i = 1, #buttons do
      if buttons[i].isWifiRow then
        if firstL == 0 then firstL = i end
        lastL = i
      end
    end
    if firstL > 0 then
      if event == EVT_VIRTUAL_NEXT then
        if focusIdx >= lastL then
          if (wifiMgr.offset + 4) < (wifiMgr.total or 0) then
            wifiMgr.offset = wifiMgr.offset + 1
            lastPollTick = 0
          end
        elseif focusIdx < firstL then
          focusIdx = firstL
        else
          focusIdx = focusIdx + 1
        end
        return false
      elseif event == EVT_VIRTUAL_PREV then
        if focusIdx <= firstL then
          if (wifiMgr.offset or 0) > 0 then
            wifiMgr.offset = wifiMgr.offset - 1
            lastPollTick = 0
          end
        elseif focusIdx > lastL then
          focusIdx = lastL
        else
          focusIdx = focusIdx - 1
        end
        return false
      end
    end
  end
  cycleButtons(event)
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
    me.identityConfirmed = true
    me.raceConfirmed = true
    if opts.myName and opts.myName ~= "" then me.boundName = opts.myName; me.name = opts.myName; me.uidBound = true end
    tab = 0
  end
  lastArmedState = isQuadArmed()
  if collectgarbage then pcall(collectgarbage, "collect") end
end

local function run(event)
  if event == nil then return 2 end
  if event ~= 0 then uiDirty = true end
  local now = getTime()
  if not splashDone and (now - bootTick) >= SPLASH_TICKS then
    splashDone = true
    wifiMgr.startup = true
    openWifiManager(true)
    uiDirty = true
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
  if handleEvents(event) then return 1 end
  if switchViewReq then local s = switchViewReq; switchViewReq = nil; return s end
  if unifiedMode then
    if claimMode or not me.identityConfirmed then return "BACK_TO_PROFILE" end
    if not me.raceConfirmed then return "BACK_TO_EVENTS" end
  end
  if lastPollTick == 0 then pollTelemetry() end
  now = getTime()
  if canDirect and me.raceConfirmed and not claimMode and not wifiMgr.open and not kbMode and not isOfflineOverlayActive(now) then
    local hs = me.heatRunning and "running" or ((not me.heatInReview and not me.heatConfirmed) and "staged" or "")
    stepDirHeatSwitchMono(
      now, tab == 1, isQuadArmed(), (modal ~= nil or errModal ~= nil or unpairConfirm or me.dncConfirm ~= nil), hs,
      function() sendCmd(0x10, 0, 0, "Heat Starting!") end,
      function() sendCmd(0x11, 0, 0, "Heat Stopped") end,
      function() sendCmd(0x12, 0, 0, "EMERGENCY STOP!") end
    )
  end
  uiDirty = false
  buttons = {}
  drawMonoUI(now)
  if focusIdx > #buttons and #buttons > 0 then focusIdx = 1 end
  if focusIdx < 1 then focusIdx = 1 end
  return 0
end

return { init = init, run = run, hitboxes = function() return buttons end }
