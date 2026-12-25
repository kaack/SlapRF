-- SlapRF Unified Onboarding Shell (128x64 Monochrome, EdgeTX 2.10+)
-- Shared Splash -> Step 1 Wi-Fi -> Step 2 Pilot Profile (+ Not Me subpage) -> Step 3 Auto-Role Event Picker
-- Hands off to pp_mono / rp_mono / pd_mono / rd_mono with zero splash replay.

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

local CMD_DIR_SELECT_RACE  = 0x31
local CMD_DIR_SELECT_PRAC  = 0x33
local CMD_PILOT_CLAIM      = 0x40
local CMD_PILOT_CREATE     = 0x4A
local CMD_PILOT_FILTER     = 0x4D
local CMD_PILOT_JOIN_EVENT = 0x4E

local KB_SETS = {
  "abcdefghijklmnopqrstuvwxyz0123456789-_.",
  "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.",
  "0123456789.+-_/:!@#$%&*?",
}

local SPLASH_TICKS = 90
local splashDone = false
local bootTick = 0
local step = 2
local pendingLaunch = nil
local reentry = nil

local focusIdx = 1
local listActive = nil
local listRefocus = nil
local listEnterFocus = false
local lastPollTick = 0
local lastServerTick = 0
local lastBpTick = 0
local hasEverConnected = false
local bpWifiState = 0
local bpIp = "0.0.0.0"
local bpSsid = ""
local bpFlags = 0
local bpServerIp = ""
local bpAckSeq = 0
local bpTxRetry = nil
local txRetry = nil
local nextSeq = 1
local lastErrSeq = 0
local lastNoticeSeq = -1
local errModal = nil
local modal = nil
local toastMsg = ""
local toastUntil = 0

local kbMode = nil
local kbText = ""
local kbCur = 1
local kbSet = 1
local kbFieldFoc = true
local kbEditing = false

local wifiMgr = {
  open = false, startup = false, offset = 0, total = 0, savedCount = 0,
  scanning = false, savedView = false, connecting = false, serverKnown = false,
  joinPhase = 0, joinSsid = "", connectedUntilTick = 0, pollAlt = 0,
  selIdx = 0, selSsid = "", selSaved = false,
  rows = {
    { present=false, secured=false, saved=false, connected=false, connecting=false, rssi=0, ssid="" },
    { present=false, secured=false, saved=false, connected=false, connecting=false, rssi=0, ssid="" },
  },
  cache = {},
}

local st = {
  seen = false,
  isDirector = false,
  uidBound = false,
  hasActiveEvent = false,
  mySlot = 0,
  myName = "",
  pickingPilot = false,
  claimTotal = 0,
  claimScroll = 0,
  claimFilter = "",
  claimCache = {},
  evTotal = 0,
  evScroll = 0,
  evCache = {},
  elrsUidSynced = true,
  elrsUidSyncedLocal = false,
  elrsSyncAckPending = false,
  elrsSyncPhase = 0,
  elrsScanIdx = 1,
  elrsScanDir = 1,
  elrsScanLimit = 48,
  elrsBindId = 0,
  elrsSyncTick = 0,
  elrsNextScanTick = 0,
  radioUid = "",
  webSyncRequested = false,
}

local buttons = {}

local function clipStr(s, n)
  if not s then return "" end
  if #s <= n then return s end
  return string.sub(s, 1, n)
end
local function readAscii(d, startIdx, len)
  local chars = {}
  for i = 0, len - 1 do
    local b = d[startIdx + i] or 0
    if b == 0 then break end
    if b >= 32 and b <= 126 then chars[#chars + 1] = string.char(b) end
  end
  return table.concat(chars)
end

local function setToast(msg, ticks) toastMsg = msg or ""; toastUntil = getTime() + (ticks or 130) end
local function showErrorModal(title, msg) errModal = { title = title or "ERROR", msg = msg or "Failed" }; focusIdx = 1 end

local function splitModalLines(msg, maxChars)
  if not msg or msg == "" then return "", nil end
  if #msg <= maxChars then return msg, nil end
  local cut = maxChars
  for i = maxChars, math.max(1, maxChars - 8), -1 do
    if string.sub(msg, i, i) == " " then cut = i - 1; break end
  end
  local l1 = string.gsub(string.sub(msg, 1, cut), "%s+$", "")
  local l2 = string.gsub(string.sub(msg, cut + 1), "^%s+", "")
  return l1, clipStr(l2, maxChars)
end

local function addItem(fn, meta)
  local idx = #buttons + 1
  local b = { action = fn }
  if meta then for k, v in pairs(meta) do b[k] = v end end
  buttons[idx] = b
  return focusIdx == idx
end

local function drawModalPtr(x, cy)
  lcd.drawLine(x, cy - 1, x, cy + 1, SOLID, 0)
  lcd.drawPoint(x + 1, cy)
end

local function drawCheck(x, cy, inv)
  local c = inv and (ERASE or 0) or 0
  lcd.drawPoint(x - 2, cy, c); lcd.drawPoint(x - 1, cy + 1, c); lcd.drawPoint(x, cy + 2, c)
  lcd.drawPoint(x + 1, cy + 1, c); lcd.drawPoint(x + 2, cy, c); lcd.drawPoint(x + 3, cy - 1, c)
end

local function drawLock(x, cy, inv)
  local rf = inv and (ERASE or 0) or SOLID
  local lf = inv and (ERASE or 0) or 0
  lcd.drawRectangle(x, cy, 5, 4, rf)
  lcd.drawLine(x + 1, cy - 1, x + 1, cy - 2, SOLID, lf)
  lcd.drawLine(x + 3, cy - 1, x + 3, cy - 2, SOLID, lf)
  lcd.drawPoint(x + 2, cy - 2, lf)
end

local function drawScrollbar(y, h, sc, vis, tot)
  if tot <= vis then return end
  local x = LCD_W - 2
  for yy = y, y + h - 1, 2 do lcd.drawPoint(x, yy) end
  local th = math.max(5, math.floor(h * vis / tot))
  local ty = y + math.floor((h - th) * sc / math.max(1, tot - vis))
  lcd.drawFilledRectangle(x - 1, ty, 2, th, SOLID)
end

local function drawBtn(x, y, w, h, lbl, fn)
  local foc = addItem(fn)
  if foc then lcd.drawFilledRectangle(x, y, w, h, SOLID) else lcd.drawRectangle(x, y, w, h, SOLID) end
  lcd.drawText(x + math.floor(w / 2), y + math.floor((h - 7) / 2), lbl, SMLSIZE + CENTER + (foc and INVERS or 0))
end

local function drawHeader(title, rightTxt, now)
  lcd.drawFilledRectangle(0, 0, LCD_W, 10, SOLID)
  if now and now < toastUntil and toastMsg ~= "" then
    lcd.drawText(2, 2, clipStr(toastMsg, 21), SMLSIZE + INVERS)
    return
  end
  lcd.drawText(2, 2, title, SMLSIZE + INVERS)
  if rightTxt and rightTxt ~= "" then
    lcd.drawText(LCD_W - 2, 2, rightTxt, SMLSIZE + RIGHT + INVERS)
  end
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

local function sendCmd(cmd, a0, a1, msg, extraStr)
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  txRetry = { seq=seq, cmd=cmd, a0=a0 or 0, a1=a1 or 0, extra=extraStr, sentAt=getTime(), retries=0 }
  pushCRSF(seq, cmd, a0, a1, extraStr)
  if msg and msg ~= "" then setToast(msg, 120) end
end

local function sendBpCmd(cmd, a0, a1, msg, extraStr)
  local seq = nextSeq
  nextSeq = (nextSeq % 250) + 1
  bpTxRetry = { seq=seq, cmd=cmd, a0=a0 or 0, a1=a1 or 0, extra=extraStr, sentAt=getTime(), retries=0 }
  pushCRSF(seq, cmd, a0, a1, extraStr)
  if msg and msg ~= "" then setToast(msg, 120) end
end

local function handleAck(ack)
  if ack and ack > 0 then
    if txRetry and txRetry.seq == ack then txRetry = nil; lastPollTick = 0 end
    if not txRetry and nextSeq == ack then nextSeq = (ack % 250) + 1 end
  end
end

local function openWifiManager(isStartup)
  wifiMgr.open = true
  wifiMgr.startup = (isStartup == true)
  wifiMgr.savedView = false
  wifiMgr.offset = 0
  wifiMgr.cache = {}
  wifiMgr.joinPhase = 0
  kbMode = nil
  listActive = nil
  focusIdx = 1
  sendBpCmd(CMD_BP_WIFI_SCAN, 0, 0, nil)
  lastPollTick = 0
end

local function openKeyboard(mode, initial)
  kbMode = mode
  kbText = initial or ""
  kbCur = #kbText + 1
  kbSet = (mode == "callsign") and 2 or 1
  kbFieldFoc = true
  kbEditing = false
  focusIdx = 1
end

local function submitKeyboard()
  local trimmed = string.gsub(kbText or "", "^%s*(.-)%s*$", "%1")
  if kbMode == "wifi_ssid" then
    if trimmed == "" then showErrorModal("EMPTY SSID", "Type 2.4G Wi-Fi name"); return end
    wifiMgr.selSsid = trimmed
    sendBpCmd(CMD_BP_WIFI_SET_SSID, 0, 0, nil, trimmed)
    openKeyboard("wifi_manual_pass", "")
  elseif kbMode == "wifi_pass" or kbMode == "wifi_manual_pass" then
    local manual = (kbMode == "wifi_manual_pass")
    kbMode = nil
    wifiMgr.joinPhase = 1
    wifiMgr.joinSsid = wifiMgr.selSsid
    wifiMgr.connectedUntilTick = 0
    if manual then sendBpCmd(CMD_BP_WIFI_JOIN_MAN, 0, 0, "Joining...", kbText or "")
    else
      local useSaved = (wifiMgr.selSaved and (kbText or "") == "") and 1 or 0
      sendBpCmd(CMD_BP_WIFI_JOIN_IDX, wifiMgr.selIdx or 0, useSaved, "Joining...", kbText or "")
    end
    focusIdx = 1
  elseif kbMode == "filter" then
    st.claimFilter = trimmed; st.claimCache = {}; st.claimScroll = 0
    kbMode = nil; focusIdx = 1
    sendCmd(CMD_PILOT_FILTER, 0, 0, trimmed ~= "" and ("Flt: "..clipStr(trimmed, 8)) or "Cleared", trimmed)
    lastPollTick = 0
  elseif kbMode == "callsign" then
    if trimmed == "" then showErrorModal("EMPTY NAME", "Type at least 1 char"); return end
    local fromSignIn = st.pickingPilot and st.mySlot > 0
    kbMode = nil
    st.pickingPilot = false
    st.myName = clipStr(trimmed, 14)
    st.uidBound = true
    st.evCache = {}; st.seen = false
    step = fromSignIn and 2 or 3
    listActive = nil; focusIdx = 1
    sendCmd(CMD_PILOT_CREATE, 0, 0x10, "Paired " .. clipStr(trimmed, 10), trimmed)
    lastPollTick = 0
  elseif kbMode == "elrs_phrase" then
    if trimmed == "" then showErrorModal("EMPTY PHRASE", "Type ELRS bind phrase"); return end
    kbMode = nil; focusIdx = 1
    st.elrsUidSynced = true
    st.elrsUidSyncedLocal = true
    st.elrsSyncAckPending = true
    st.seen = false
    sendBpCmd(CMD_BP_SET_PHRASE, 0, 0, "ELRS UID saved", trimmed)
    lastPollTick = 0
  elseif kbMode == "server_ip" then
    kbMode = nil; focusIdx = 1
    if trimmed == "" then sendBpCmd(CMD_BP_SET_SERVER_IP, 1, 0, "Auto LAN", "")
    else sendBpCmd(CMD_BP_SET_SERVER_IP, 0, 0, "IP set", trimmed) end
  end
end

local function isNeedsElrsSync()
  return ((not st.elrsUidSynced) and (not st.uidBound)) or st.elrsSyncAckPending
end

local function isPickingPilot() return step == 2 and (not isNeedsElrsSync()) and (st.pickingPilot or (st.seen and not st.uidBound)) end

local function nextClaimPollOffset()
  local sc = st.claimScroll or 0
  local tot = st.claimTotal or 0
  for i = sc, math.min(math.max(tot - 1, sc), sc + 3) do
    if not st.claimCache[i] then return math.floor(i / 5) * 5 end
  end
  if sc + 4 < tot then
    local ahead = math.floor((sc + 4) / 5) * 5
    if not st.claimCache[ahead] then return ahead end
  end
  return math.floor(sc / 5) * 5
end

local function nextEvPollOffset()
  local sc = st.evScroll or 0
  local tot = st.evTotal or 0
  if tot <= 1 then return 0x80 end
  for i = sc, math.min(tot - 1, sc + 4) do
    if not st.evCache[i] then return 0x80 + math.min(31, i) end
  end
  st.evRR = ((st.evRR or 0) + 1) % math.min(5, math.max(1, tot - sc))
  return 0x80 + math.min(31, sc + st.evRR)
end

local function parseUnifiedEvents(d)
  if #d < 56 then return end
  local fl = d[5] or 0
  if not bit32.btest(fl, 0x80) then return end
  hasEverConnected = true; lastServerTick = getTime()
  st.seen = true
  st.isDirector     = bit32.btest(fl, 0x01)
  st.uidBound       = bit32.btest(fl, 0x04)
  st.hasActiveEvent = bit32.btest(fl, 0x10)
  st.mySlot         = d[6] or 0
  local start       = d[8] or 0
  handleAck(d[9] or 0)
  local prevTot     = st.evTotal or 0
  st.evTotal        = d[10] or 0
  if st.evTotal ~= prevTot then st.evCache = {} end
  if st.uidBound then
    local nm = readAscii(d, 11, 8)
    if nm ~= "" then st.myName = nm end
  end
  local base = 19
  local idx1 = d[base] or 0
  if idx1 > 0 then
    local rf = d[base + 1] or 0
    st.evCache[start] = {
      idx1       = idx1,
      selected   = bit32.btest(rf, 0x01),
      active     = bit32.btest(rf, 0x02),
      paused     = bit32.btest(rf, 0x04),
      done       = bit32.btest(rf, 0x08),
      generated  = bit32.btest(rf, 0x10),
      isPractice = bit32.btest(rf, 0x20),
      metric     = (d[base + 2] or 0) + (d[base + 3] or 0) * 256,
      pilots     = d[base + 4] or 0,
      name       = readAscii(d, base + 5, 33),
    }
  end
end

local function parseClaimPage(d)
  if #d < 55 then return end
  hasEverConnected = true; lastServerTick = getTime()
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
    if slot > 0 and nm ~= "" then st.claimCache[respOff + i - 1] = { slot = slot, name = nm } end
  end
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
  bpWifiState = d[5] or 0
  bpIp = string.format("%d.%d.%d.%d", d[7] or 0, d[8] or 0, d[9] or 0, d[10] or 0)
  if #d >= 16 then
    bpFlags = d[11] or 0
    if bit32.btest(bpFlags, 0x80) then
      st.elrsUidSynced = true
    elseif (not st.elrsUidSyncedLocal) and (not st.uidBound) then
      st.elrsUidSynced = false
    end
    handleBpAck(d[12] or 0)
    local s = readAscii(d, 15, math.min(18, #d - 14))
    bpSsid = (s ~= "---") and s or ""
    if bpWifiState == 1 and bit32.btest(bpFlags, 0x01) then wifiMgr.serverKnown = true end
  end
  if #d >= 38 then
    local sip = string.format("%d.%d.%d.%d", d[33] or 0, d[34] or 0, d[35] or 0, d[36] or 0)
    bpServerIp = (sip ~= "0.0.0.0") and sip or ""
  end
  if #d >= 45 and (d[45] or 0) == 0x55 then
    st.radioUid = string.format("%02X:%02X:%02X:%02X:%02X:%02X", d[39] or 0, d[40] or 0, d[41] or 0, d[42] or 0, d[43] or 0, d[44] or 0)
  end
  if #d >= 46 and bit32.btest(d[46] or 0, 0x01) then
    st.webSyncRequested = true
  end
  if wifiMgr.open and wifiMgr.joinPhase == 1 then
    if bpWifiState == 3 and (now - (wifiMgr.joinStartTick or 0)) >= 150 then
      wifiMgr.joinPhase = 0; showErrorModal("WI-FI ERR", "Wrong password")
    elseif bpWifiState == 1 and (now - (wifiMgr.joinStartTick or 0)) >= 120 then
      wifiMgr.joinPhase = 2; wifiMgr.connectedUntilTick = now + 70
    end
  end
end

local function parseBackpackWifiList(d)
  if #d < 54 then return end
  local now = getTime()
  lastBpTick = now
  bpWifiState = d[5] or 0
  local fl = d[6] or 0
  wifiMgr.serverKnown = bit32.btest(fl, 0x01)
  wifiMgr.scanning    = bit32.btest(fl, 0x02)
  wifiMgr.savedView   = bit32.btest(fl, 0x04)
  handleBpAck(d[7] or 0)
  wifiMgr.offset     = d[8] or 0
  wifiMgr.total      = d[9] or 0
  wifiMgr.savedCount = d[10] or 0
  for s = 1, 2 do
    local base = 11 + (s - 1) * 22
    local rf = d[base] or 0
    local r = wifiMgr.rows[s]
    r.present = bit32.btest(rf, 0x01); r.secured = bit32.btest(rf, 0x02); r.saved = bit32.btest(rf, 0x04); r.connected = bit32.btest(rf, 0x08)
    local nm = readAscii(d, base + 2, 20)
    r.ssid = (r.present and nm ~= "---") and nm or ""
    if r.connected and r.ssid ~= "" then bpSsid = r.ssid end
    if r.present and r.ssid ~= "" then
      wifiMgr.cache[wifiMgr.offset + s - 1] = { present=true, secured=r.secured, saved=r.saved, connected=r.connected, ssid=r.ssid }
    end
  end
  if wifiMgr.open and wifiMgr.joinPhase == 1 then
    if bpWifiState == 3 and (now - (wifiMgr.joinStartTick or 0)) >= 150 then
      wifiMgr.joinPhase = 0; showErrorModal("WI-FI ERR", "Wrong password")
    elseif bpWifiState == 1 and (now - (wifiMgr.joinStartTick or 0)) >= 120 then
      wifiMgr.joinPhase = 2; wifiMgr.connectedUntilTick = now + 70
    end
  end
end

local function parseErrorPage(d)
  if #d < 24 then return end
  local seq = d[5] or 0
  handleAck(d[9] or 0)
  if seq ~= 0 and seq == lastErrSeq then return end
  lastErrSeq = seq
  showErrorModal(readAscii(d, 10, 12), readAscii(d, 22, 35))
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
  setToast("Syncing ELRS UID...", 250)
  crossfireTelemetryPush(0x28, { 0x00, 0xEA })
  crossfireTelemetryPush(0x2C, { 0xEE, 0xEA, 1, 0 })
  st.elrsScanIdx = 2
  st.elrsNextScanTick = st.elrsSyncTick + 3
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
      setToast("Bind not found - use PHRASE", 220)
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
        crossfireTelemetryPush(0x2D, { 0xEE, 0xEA, st.elrsBindId, 0x05 })
      end
      st.elrsSyncPhase = 0
      st.elrsBindId = 0
      st.elrsUidSynced = true
      st.elrsUidSyncedLocal = true
      st.elrsSyncAckPending = true
      st.seen = false
      focusIdx = 1
      lastPollTick = 0
      pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
      setToast("ELRS UID synced", 180)
    end
  end
end

local function drainCRSF()
  if not crossfireTelemetryPop then return end
  for _ = 1, 16 do
    local cmd, d = crossfireTelemetryPop()
    if not cmd then break end
    if cmd == 0x29 and st.elrsSyncPhase == 1 and d and #d >= 6 and d[1] == 0xEA and d[2] == 0xEE then
      local fc = d[#d - 1] or 0
      if fc >= 1 and fc <= 60 then
        st.elrsScanIdx = fc
        st.elrsScanDir = -1
        st.elrsNextScanTick = 0
      end
    elseif cmd == 0x2B and st.elrsSyncPhase == 1 and d and #d >= 8 and d[1] == 0xEA and d[2] == 0xEE then
      local fType = bit32.band(d[6] or 0, 0x7F)
      if fType == 13 then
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
          crossfireTelemetryPush(0x2D, { 0xEE, 0xEA, st.elrsBindId, 0x01 })
        end
      end
    elseif cmd == CRSF_READ and d and #d >= 4 and d[3] == 0x53 then
      local pg = d[4]
      if pg == PAGE_BP_LINK then parseBackpackStatus(d)
      elseif pg == PAGE_BP_WIFI then parseBackpackWifiList(d)
      elseif pg == PAGE_DIR_SESSIONS then parseUnifiedEvents(d)
      elseif pg == PAGE_CLAIM_UID then parseClaimPage(d)
      elseif pg == PAGE_ERROR then parseErrorPage(d)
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
          elseif kd == 2 then
            if playHaptic then playHaptic(180, 40, 0) end
            if playTone then playTone(1320, 110, 30); playTone(1640, 140, 0) end
            showErrorModal(ttl, (m ~= "" and m ~= "---") and m or "Message from Race Director")
          elseif kd == 3 then
            if playHaptic then playHaptic(120, 30, 0) end
            if playTone then playTone(880, 120, 0) end
            st.uidBound = false; st.mySlot = 0; st.myName = ""; st.pickingPilot = true
            st.claimCache = {}; st.claimScroll = 0; st.evCache = {}
            step = 2; listActive = nil; focusIdx = 1; lastPollTick = 0
            setToast((m ~= "" and m ~= "---") and m or "Signed out by Director", 200)
          end
        end
      end
    end
  end
end

local function launchDirectorEvent(row, activate)
  if row.isPractice then
    sendCmd(CMD_DIR_SELECT_PRAC, row.idx1, (activate and 1 or 0) + 0x80, "Opening...")
    pendingLaunch = { launch = "pd", mySlot = st.mySlot, myName = st.myName, canDirect = true }
  else
    sendCmd(CMD_DIR_SELECT_RACE, row.idx1, (activate and 2 or 0) + 0x80, "Opening...")
    pendingLaunch = { launch = "rd", mySlot = st.mySlot, myName = st.myName, canDirect = true }
  end
end

local function drawMonoKb(now)
  local kbTitle = kbMode == "callsign" and "NEW PILOT"
    or (kbMode == "filter" and "SEARCH PILOT"
    or (kbMode == "elrs_phrase" and "ELRS BIND PHRASE" or "TEXT INPUT"))
  drawHeader(kbTitle, nil, now)
  lcd.drawRectangle(2, 14, LCD_W - 4, 15, SOLID)
  local txt = kbText or ""
  local maxVis = 19
  local start = math.max(1, kbCur - maxVis + 1)
  local sub = string.sub(txt, start, start + maxVis - 1)
  lcd.drawText(5, 18, sub, SMLSIZE)
  local cx = 5 + (kbCur - start) * 6
  local blink = (not kbFieldFoc) or kbEditing or (math.floor(now / 45) % 2 == 0)
  if blink then lcd.drawLine(cx, 26, cx + 4, 26, SOLID, 0) end
  lcd.drawText(2, 33, kbEditing and "ROLL:CHAR  RTN:DONE" or (kbFieldFoc and "ROLL:POS  ENT:EDIT" or "ENT:SELECT"), SMLSIZE)
  local setLbl = (kbSet == 1 and "abc") or (kbSet == 2 and "ABC") or "123"
  drawBtn(0, 52, 30, 12, setLbl, function() kbSet = (kbSet % 3) + 1 end)
  drawBtn(32, 52, 30, 12, "DEL", function()
    if kbCur > 1 and #kbText > 0 then
      local pos = math.min(#kbText, kbCur - 1)
      kbText = string.sub(kbText, 1, pos - 1) .. string.sub(kbText, pos + 1)
      kbCur = math.max(1, kbCur - 1)
    end
  end)
  drawBtn(64, 52, 64, 12, "OK", submitKeyboard)
end

local function drawMonoWifi(now)
  drawHeader(wifiMgr.savedView and "SAVED WI-FI" or "JOIN WI-FI", wifiMgr.savedView and nil or "1/3", now)
  local tot = wifiMgr.total or 0
  local vis = 4
  local sc = wifiMgr.offset or 0
  local rw = (tot > vis) and (LCD_W - 4) or LCD_W
  local inList = (listActive == "wifi")
  local boxFoc = false
  if tot > 0 and not inList then
    local idx = #buttons + 1
    if listRefocus == "wifi" then listRefocus = nil; focusIdx = idx end
    boxFoc = addItem(function() listActive = "wifi"; listEnterFocus = true end)
  elseif listRefocus == "wifi" then listRefocus = nil end

  if tot == 0 then
    lcd.drawText(64, 26, wifiMgr.scanning and "Scanning..." or "No networks", SMLSIZE + CENTER)
  else
    for i = 1, math.min(vis, tot - sc) do
      local absIdx = sc + i - 1
      local r = wifiMgr.cache[absIdx] or ((absIdx >= wifiMgr.offset and absIdx < wifiMgr.offset + 2) and wifiMgr.rows[absIdx - wifiMgr.offset + 1] or nil)
      local ry = 11 + (i - 1) * 10
      if inList and listEnterFocus and i == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
      local foc = inList and addItem(function()
        if not r or not r.present then return end
        wifiMgr.selIdx = absIdx; wifiMgr.selSsid = r.ssid; wifiMgr.selSaved = r.saved
        if wifiMgr.savedView then
          modal = { title = clipStr(r.ssid, 16), sel = 1, items = {
            { lbl = "JOIN", fn = function() wifiMgr.joinPhase = 1; wifiMgr.joinSsid = r.ssid; sendBpCmd(CMD_BP_WIFI_JOIN_IDX, absIdx, 3, "Joining...", r.ssid) end },
            { lbl = "EDIT PASS", fn = function() openKeyboard("wifi_pass", ""); sendBpCmd(CMD_BP_WIFI_RECALL, absIdx, 1, nil, r.ssid) end },
            { lbl = "FORGET", fn = function() sendBpCmd(CMD_BP_WIFI_FORGET, absIdx, 0, "Forgotten", r.ssid); wifiMgr.cache = {} end },
          }}
        elseif r.connected then
          wifiMgr.open = false; wifiMgr.startup = false; listActive = nil; step = 2; st.pickingPilot = false; focusIdx = 1; lastPollTick = 0
        elseif not r.secured then
          wifiMgr.joinPhase = 1; wifiMgr.joinSsid = r.ssid; sendBpCmd(CMD_BP_WIFI_JOIN_IDX, absIdx, 2, "Joining...", r.ssid)
        elseif r.saved then
          wifiMgr.joinPhase = 1; wifiMgr.joinSsid = r.ssid; sendBpCmd(CMD_BP_WIFI_JOIN_IDX, absIdx, 3, "Joining...", r.ssid)
        else
          openKeyboard("wifi_pass", "")
        end
      end, { lst = "wifi", pos = i, vis = vis }) or false
      if foc then lcd.drawFilledRectangle(0, ry, rw, 9, SOLID) end
      lcd.drawText(2, ry + 1, r and clipStr(r.ssid, 16) or "Loading...", SMLSIZE + (foc and INVERS or 0))
      if r and r.connected then drawCheck(rw - 14, ry + 4, foc) end
      if r and r.secured then drawLock(rw - 7, ry + 4, foc) end
    end
    if boxFoc then lcd.drawRectangle(0, 11, rw, math.min(vis, tot - sc) * 10, SOLID) end
    drawScrollbar(11, 40, sc, vis, tot)
  end

  if wifiMgr.savedView then
    drawBtn(0, 52, LCD_W, 12, "BACK TO SCAN", function() wifiMgr.savedView = false; wifiMgr.offset = 0; wifiMgr.cache = {}; listActive = nil; focusIdx = 1 end)
  else
    drawBtn(0, 52, 41, 12, "SCAN", function() wifiMgr.cache = {}; sendBpCmd(CMD_BP_WIFI_SCAN, 0, 0, "Scanning...") end)
    drawBtn(43, 52, 41, 12, "SSID", function() openKeyboard("wifi_ssid", "") end)
    drawBtn(86, 52, 42, 12, "SAVED", function() wifiMgr.savedView = true; wifiMgr.offset = 0; wifiMgr.cache = {}; listActive = nil; focusIdx = 1 end)
  end
end

local function drawMonoReentry(now)
  local TGT_NAMES = { rd = "RACE DIR", pd = "PRAC DIR", rp = "RACE PIL", pp = "PRAC PIL" }
  drawHeader("RESUMING", TGT_NAMES[reentry.target] or "SLAPRF", now)
  local p = reentry.phase or 1
  local ec = reentry.errCode
  local isCanc = (ec == "cancelled")
  local dots = string.rep(".", (math.floor(now / 25) % 3) + 1)

  local function drawStepRow(rowIdx, lbl, val, state)
    local ry = 12 + (rowIdx - 1) * 9
    local mk = (state == "ok" and "+") or (state == "fail" and "x") or (state == "busy" and ".") or "-"
    lcd.drawText(2, ry + 1, mk, SMLSIZE)
    lcd.drawText(10, ry + 1, lbl, SMLSIZE)
    lcd.drawText(LCD_W - 2, ry + 1, clipStr(val, 11), SMLSIZE + RIGHT)
  end

  local s1 = (ec == "wifi") and "fail" or ((p > 1) and "ok" or (isCanc and "wait" or "busy"))
  local t1 = (s1 == "ok") and (bpSsid ~= "" and bpSsid or "OK") or ((s1 == "fail") and (reentry.errMsg or "ERR") or (isCanc and "Cancel" or dots))
  drawStepRow(1, "Wi-Fi", t1, s1)

  local s2 = (ec == "server") and "fail" or ((p > 2) and "ok" or ((p == 2 and not isCanc) and "busy" or "wait"))
  local srvTxt = (bpServerIp ~= "" and bpServerIp ~= "0.0.0.0") and bpServerIp or ((bpIp ~= "" and bpIp ~= "0.0.0.0") and bpIp or "OK")
  local t2 = (s2 == "ok") and srvTxt or ((s2 == "fail") and "Offline" or ((s2 == "busy") and dots or "-"))
  drawStepRow(2, "Server", t2, s2)

  local profOk = (p > 3) or (p == 3 and ec ~= nil and ec ~= "profile" and not isCanc)
  local s3 = (ec == "profile") and "fail" or (profOk and "ok" or ((p == 3 and not isCanc) and "busy" or "wait"))
  local t3 = (s3 == "ok") and (st.myName ~= "" and st.myName or "OK") or ((s3 == "fail") and "Sign in" or ((s3 == "busy") and dots or "-"))
  drawStepRow(3, "Pilot", t3, s3)

  local s4 = (ec == "event") and "fail" or ((p > 3) and "ok" or ((p == 3 and not ec) and "busy" or "wait"))
  local evName = (st.evCache and st.evCache[0] and st.evCache[0].name and st.evCache[0].name ~= "") and st.evCache[0].name or "Ready"
  local t4 = (s4 == "ok") and evName or ((s4 == "fail") and "None" or ((s4 == "busy") and dots or "-"))
  drawStepRow(4, "Event", t4, s4)

  if reentry.ready then
    drawBtn(0, 52, 62, 12, "RESUME", function()
      local tgt = reentry.target
      reentry = nil
      pendingLaunch = { launch = tgt, mySlot = st.mySlot, myName = st.myName, canDirect = st.isDirector or (tgt == "rd" or tgt == "pd") }
    end)
    drawBtn(64, 52, 64, 12, "WIZARD", function() reentry = nil; focusIdx = 1; openWifiManager(true) end)
  elseif not ec then
    drawBtn(0, 52, LCD_W, 12, "CANCEL", function()
      reentry.errCode = "cancelled"
      reentry.errMsg = "Cancelled"
      focusIdx = 1
    end)
  elseif ec == "wifi" or ec == "server" then
    drawBtn(0, 52, 62, 12, "WI-FI", function() reentry = nil; focusIdx = 1; openWifiManager(true) end)
    drawBtn(64, 52, 64, 12, "RETRY", function()
      reentry.phase = (ec == "wifi") and 1 or 2
      reentry.phaseTick = now
      reentry.errCode = nil
      reentry.errMsg = nil
      lastPollTick = 0
      focusIdx = 1
    end)
  elseif ec == "profile" then
    drawBtn(0, 52, 62, 12, "SIGN IN", function() reentry = nil; step = 2; st.pickingPilot = false; focusIdx = 1; lastPollTick = 0 end)
    drawBtn(64, 52, 64, 12, "WIZARD", function() reentry = nil; focusIdx = 1; openWifiManager(true) end)
  elseif ec == "event" then
    drawBtn(0, 52, 62, 12, "EVENTS", function() reentry = nil; step = 3; focusIdx = 1; lastPollTick = 0 end)
    drawBtn(64, 52, 64, 12, "WIZARD", function() reentry = nil; focusIdx = 1; openWifiManager(true) end)
  else
    drawBtn(0, 52, 62, 12, "RETRY", function()
      reentry.errCode = nil
      reentry.errMsg = nil
      reentry.phaseTick = now
      lastPollTick = 0
      focusIdx = 1
    end)
    drawBtn(64, 52, 64, 12, "WIZARD", function() reentry = nil; focusIdx = 1; openWifiManager(true) end)
  end
end

local function drawUI(now)
  buttons = {}
  lcd.clear()
  if not splashDone then
    lcd.drawText(64, 18, "SLAPRF", MIDSIZE + CENTER + BOLD)
    lcd.drawText(64, 38, "LINK v1.0", SMLSIZE + CENTER)
    return
  end
  local _ovOpen = (modal ~= nil or errModal ~= nil)
  local _savedFocus = focusIdx
  if _ovOpen then focusIdx = 0 end
  if kbMode then drawMonoKb(now); return end
  if reentry and reentry.active then drawMonoReentry(now); return end
  if wifiMgr.open then drawMonoWifi(now); return end
  if not hasEverConnected then
    drawHeader("DISCOVERING", nil, now)
    lcd.drawText(2, 16, "Searching SlapRF...", SMLSIZE)
    lcd.drawText(2, 28, "Wi-Fi: " .. (bpSsid ~= "" and clipStr(bpSsid, 12) or bpIp), SMLSIZE)
    drawBtn(0, 52, 62, 12, "WI-FI", function() openWifiManager(true) end)
    drawBtn(64, 52, 64, 12, "SET IP", function() openKeyboard("server_ip", bpServerIp) end)
    return
  end

  if step == 2 then
    if isNeedsElrsSync() then
      drawHeader("SYNC ELRS UID", "2/3", now)
      local syncing = (st.elrsSyncPhase or 0) > 0
      local syncedDone = st.elrsSyncAckPending and (not syncing)
      if syncedDone then
        lcd.drawText(2, 14, "ELRS UID synced!", SMLSIZE)
        lcd.drawText(2, 25, (st.radioUid and st.radioUid ~= "") and st.radioUid or "Saved to backpack", SMLSIZE)
        lcd.drawText(2, 36, "Press CONTINUE", SMLSIZE)
        drawBtn(0, 52, 68, 12, "CONTINUE", function()
          st.elrsSyncAckPending = false
          focusIdx = 1
          lastPollTick = 0
        end)
        drawBtn(70, 52, 58, 12, "RE-SYNC", function()
          st.elrsSyncAckPending = false
          startElrsUidSync()
        end)
      else
        lcd.drawText(2, 14, syncing and "Reading ELRS UID..." or "Set ExpressLRS UID", SMLSIZE)
        lcd.drawText(2, 25, syncing and "Scanning TX Bind..." or "Read from radio or", SMLSIZE)
        lcd.drawText(2, 36, syncing and "Please wait" or "enter bind phrase.", SMLSIZE)
        drawBtn(0, 52, 63, 12, syncing and "SYNCING.." or "SYNC RADIO", function()
          if not syncing then startElrsUidSync() end
        end)
        drawBtn(65, 52, 63, 12, "PHRASE", function() openKeyboard("elrs_phrase", "") end)
      end
    elseif isPickingPilot() then
      local fromSignIn = st.pickingPilot and st.uidBound and st.myName ~= ""
      drawHeader(fromSignIn and "FIND / ADD PILOT" or "PILOT PROFILE", fromSignIn and nil or "2/3", now)
      local flt = st.claimFilter or ""
      drawBtn(0, 11, 52, 11, flt ~= "" and ("S:"..clipStr(flt, 6)) or "SEARCH", function() openKeyboard("filter", flt) end)
      drawBtn(54, 11, LCD_W - 54, 11, "+ ADD PILOT", function() openKeyboard("callsign", flt) end)
      local tot = st.claimTotal or 0
      local vis = 4
      local maxSc = math.max(0, tot - vis)
      if st.claimScroll > maxSc then st.claimScroll = maxSc end
      local sc = st.claimScroll
      if tot == 0 then
        if listActive == "claim" then listActive = nil end
        lcd.drawText(2, 34, flt ~= "" and ('No "'..clipStr(flt, 10)..'"') or "No pilots", SMLSIZE)
      else
        local rw = (tot > vis) and (LCD_W - 4) or LCD_W
        local inClaim = (listActive == "claim")
        local boxFoc = false
        if not inClaim then
          local idx = #buttons + 1
          if listRefocus == "claim" then listRefocus = nil; focusIdx = idx end
          boxFoc = addItem(function() listActive = "claim"; listEnterFocus = true end)
        elseif listRefocus == "claim" then listRefocus = nil end
        for i = 1, math.min(vis, tot - sc) do
          local c = st.claimCache[sc + i - 1]
          local ry = 24 + (i - 1) * 10
          if inClaim and listEnterFocus and i == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
          local foc = inClaim and addItem(function()
            if c then
              listActive = nil; st.pickingPilot = false
              st.mySlot = c.slot; st.myName = c.name; st.uidBound = true
              st.evCache = {}; st.seen = false
              step = fromSignIn and 2 or 3
              focusIdx = 1
              sendCmd(CMD_PILOT_CLAIM, c.slot, 0x13, "Paired "..c.name)
              lastPollTick = 0
            end
          end, { lst = "claim", pos = i, vis = vis }) or false
          if foc then lcd.drawFilledRectangle(0, ry, rw, 9, SOLID) end
          lcd.drawText(2, ry + 1, c and clipStr(c.name, 20) or "Loading...", SMLSIZE + (foc and INVERS or 0))
        end
        if boxFoc then lcd.drawRectangle(0, 24, rw, math.min(vis, tot - sc) * 10, SOLID) end
        drawScrollbar(24, 39, sc, vis, tot)
      end
    else
      drawHeader("PILOT PROFILE", "2/3", now)
      lcd.drawRectangle(2, 13, LCD_W - 4, 34, SOLID)
      lcd.drawText(64, 20, clipStr(st.myName ~= "" and st.myName or "Pilot", 16), BOLD + CENTER)
      lcd.drawText(64, 32, "ELRS radio paired", SMLSIZE + CENTER)
      drawBtn(2, 51, 70, 12, "CONTINUE", function() step = 3; focusIdx = 1; lastPollTick = 0 end)
      drawBtn(75, 51, LCD_W - 77, 12, "NOT ME", function()
        st.pickingPilot = true; st.claimCache = {}; st.claimScroll = 0; listActive = nil; focusIdx = 1; lastPollTick = 0
      end)
    end
  else
    -- Step 3
    if st.isDirector then
      drawHeader("SELECT EVENT", "3/3", now)
      local tot = st.evTotal or 0
      local vis = 5
      local maxSc = math.max(0, tot - vis)
      if st.evScroll > maxSc then st.evScroll = maxSc end
      local sc = st.evScroll
      local rw = (tot > vis) and (LCD_W - 4) or LCD_W
      for i = 1, math.min(vis, tot - sc) do
        local r = st.evCache[sc + i - 1]
        local ry = 12 + (i - 1) * 10
        local foc = addItem(function()
          if not r then return end
          if not r.active and not r.done then
            modal = {
              title = clipStr(r.name, 16), sel = 1,
              items = {
                { lbl = r.paused and "RESUME & OPEN" or "START & OPEN", fn = function() launchDirectorEvent(r, true) end },
                { lbl = "OPEN ONLY", fn = function() launchDirectorEvent(r, false) end },
              },
            }
          else
            launchDirectorEvent(r, false)
          end
        end, { lst = "ev", pos = i, vis = vis })
        if foc then lcd.drawFilledRectangle(0, ry, rw, 9, SOLID) end
        local tag = r and (r.isPractice and "P:" or "R:") or ""
        lcd.drawText(2, ry + 1, r and (tag .. clipStr(r.name, 16)) or "Loading...", SMLSIZE + (foc and INVERS or 0))
        local icLf = foc and (ERASE or 0) or 0
        local icRf = foc and (ERASE or 0) or SOLID
        if r and r.active then
          -- Crisp solid Play triangle icon
          local ix, cy = rw - 7, ry + 4
          lcd.drawLine(ix,     cy - 3, ix,     cy + 3, SOLID, icLf)
          lcd.drawLine(ix + 1, cy - 2, ix + 1, cy + 2, SOLID, icLf)
          lcd.drawLine(ix + 2, cy - 1, ix + 2, cy + 1, SOLID, icLf)
          lcd.drawLine(ix + 3, cy,     ix + 3, cy,     SOLID, icLf)
        elseif r and r.paused then
          -- Crisp solid Pause bars icon
          local ix, iy = rw - 7, ry + 1
          lcd.drawFilledRectangle(ix,     iy, 2, 7, icRf)
          lcd.drawFilledRectangle(ix + 3, iy, 2, 7, icRf)
        end
      end
      drawScrollbar(12, 50, sc, vis, tot)
    else
      local ev = st.evCache[0]
      local hasEv = st.hasActiveEvent and ev ~= nil
      local isPrac = hasEv and ev.isPractice
      drawHeader(not hasEv and "JOIN EVENT" or (isPrac and "JOIN PRACTICE" or "JOIN RACE"), "3/3", now)
      lcd.drawRectangle(2, 13, LCD_W - 4, 34, SOLID)
      lcd.drawText(64, 20, hasEv and clipStr(ev.name, 16) or "No Active Event", BOLD + CENTER)
      local meta = not hasEv and "Waiting for Director"
        or (isPrac and string.format("%d pilots|%d laps", ev.pilots, ev.metric) or string.format("%d pilots|%d heats", ev.pilots, ev.metric))
      lcd.drawText(64, 32, meta, SMLSIZE + CENTER)
      if hasEv then
        drawBtn(2, 51, LCD_W - 4, 12, isPrac and "JOIN PRACTICE" or "JOIN RACE", function()
          sendCmd(CMD_PILOT_JOIN_EVENT, isPrac and 0 or 1, 0, "Joined!")
          pendingLaunch = { launch = isPrac and "pp" or "rp", mySlot = st.mySlot, myName = st.myName, canDirect = st.isDirector }
        end)
      else
        drawBtn(2, 51, LCD_W - 4, 12, "REFRESH", function() lastPollTick = 0; setToast("Refreshing...", 80) end)
      end
    end
  end

  if _ovOpen then focusIdx = _savedFocus end
  if modal then
    local mx, my, mw = 4, 8, LCD_W - 8
    lcd.drawFilledRectangle(mx, my, mw, 48, ERASE)
    lcd.drawRectangle(mx, my, mw, 48, SOLID)
    lcd.drawFilledRectangle(mx, my, mw, 10, SOLID)
    lcd.drawText(mx + 3, my + 2, clipStr(modal.title, 18), SMLSIZE + INVERS)
    for i = 1, math.min(3, #modal.items) do
      local ry = my + 12 + (i - 1) * 11
      if modal.sel == i then drawModalPtr(mx + 3, ry + 4) end
      lcd.drawText(mx + 7, ry + 1, modal.items[i].lbl, SMLSIZE)
    end
  elseif errModal then
    buttons = {}
    local l1, l2 = splitModalLines(errModal.msg, 19)
    local mh = l2 and 52 or 44
    local mx, my, mw = 4, math.floor((LCD_H - mh) / 2), LCD_W - 8
    lcd.drawFilledRectangle(mx, my, mw, mh, ERASE)
    lcd.drawRectangle(mx, my, mw, mh, SOLID)
    lcd.drawFilledRectangle(mx, my, mw, 10, SOLID)
    lcd.drawText(mx + 3, my + 2, clipStr(errModal.title, 18), SMLSIZE + INVERS)
    lcd.drawText(mx + 4, my + 13, l1, SMLSIZE)
    if l2 and l2 ~= "" then lcd.drawText(mx + 4, my + 22, l2, SMLSIZE) end
    local by = my + mh - 14
    drawBtn(mx + 4, by, mw - 8, 11, "DISMISS", function() errModal = nil; focusIdx = 1 end)
  end
end

local function handleKbEvent(event)
  if event == EVT_VIRTUAL_NEXT_PAGE or event == EVT_VIRTUAL_PREV_PAGE then return true end
  if kbFieldFoc then
    local cs = KB_SETS[kbSet]
    if kbEditing then
      if event == EVT_VIRTUAL_EXIT then kbEditing = false; return true
      elseif event == EVT_VIRTUAL_ENTER then kbEditing = false; kbCur = math.min(#kbText + 1, kbCur + 1); return true
      elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
        local ch = (kbCur <= #kbText) and string.sub(kbText, kbCur, kbCur) or ""
        local idx = (ch ~= "") and string.find(cs, ch, 1, true) or 0
        local dir = (event == EVT_VIRTUAL_NEXT) and 1 or -1
        local nxt = ((idx + dir - 1) % #cs) + 1
        local nc = string.sub(cs, nxt, nxt)
        if kbCur <= #kbText then kbText = string.sub(kbText, 1, kbCur - 1) .. nc .. string.sub(kbText, kbCur + 1)
        else kbText = kbText .. nc end
        return true
      end
      return true
    else
      if event == EVT_VIRTUAL_EXIT then kbMode = nil; focusIdx = 1; return true
      elseif event == EVT_VIRTUAL_ENTER then kbEditing = true; return true
      elseif event == EVT_VIRTUAL_NEXT then
        if kbCur <= #kbText then kbCur = kbCur + 1 else kbFieldFoc = false; focusIdx = 1 end
        return true
      elseif event == EVT_VIRTUAL_PREV then
        if kbCur > 1 then kbCur = kbCur - 1 else kbFieldFoc = false; focusIdx = #buttons end
        return true
      end
    end
    return false
  else
    if event == EVT_VIRTUAL_EXIT then kbFieldFoc = true; return true
    elseif event == EVT_VIRTUAL_NEXT then
      if focusIdx >= #buttons then kbFieldFoc = true; kbCur = 1 else focusIdx = focusIdx + 1 end
      return true
    elseif event == EVT_VIRTUAL_PREV then
      if focusIdx <= 1 then kbFieldFoc = true; kbCur = #kbText + 1 else focusIdx = focusIdx - 1 end
      return true
    elseif event == EVT_VIRTUAL_ENTER then
      local b = buttons[focusIdx]; if b and b.action then b.action() end
      return true
    end
  end
  return false
end

local function handleEvents(event)
  if not splashDone then
    if event and event ~= 0 then splashDone = true end
    return false
  end
  if errModal then
    if event == EVT_VIRTUAL_EXIT or event == EVT_VIRTUAL_ENTER then errModal = nil; focusIdx = 1 end
    return false
  end
  if modal then
    if event == EVT_VIRTUAL_EXIT then modal = nil; return false
    elseif event == EVT_VIRTUAL_NEXT then if modal.sel < #modal.items then modal.sel = modal.sel + 1 end; return false
    elseif event == EVT_VIRTUAL_PREV then if modal.sel > 1 then modal.sel = modal.sel - 1 end; return false
    elseif event == EVT_VIRTUAL_ENTER then
      local it = modal.items[modal.sel]; modal = nil; if it and it.fn then it.fn() end
      return false
    end
    return false
  end
  if kbMode then handleKbEvent(event); return false end
  if event == EVT_VIRTUAL_EXIT then
    if listActive then listRefocus = listActive; listActive = nil; return false end
    if reentry and reentry.active then
      reentry = nil; focusIdx = 1; openWifiManager(true); return false
    end
    if wifiMgr.open then
      if wifiMgr.savedView then wifiMgr.savedView = false; wifiMgr.offset = 0; wifiMgr.cache = {}; focusIdx = 1; return false end
      if wifiMgr.startup then return true end
      wifiMgr.open = false; focusIdx = 1; lastPollTick = 0; return false
    end
    if not hasEverConnected then return true end
    if step == 3 then step = 2; st.pickingPilot = false; focusIdx = 1; lastPollTick = 0; return false end
    if isPickingPilot() and st.pickingPilot and st.uidBound and st.myName ~= "" then
      st.pickingPilot = false; focusIdx = 1; lastPollTick = 0; return false
    end
    openWifiManager(true); return false
  end
  if #buttons == 0 then return false end
  local cur = buttons[focusIdx]
  if event == EVT_VIRTUAL_NEXT then
    if listActive then
      local firstL, lastL = 0, 0
      for i = 1, #buttons do
        if buttons[i].lst == listActive then
          if firstL == 0 then firstL = i end
          lastL = i
        end
      end
      if firstL > 0 then
        if focusIdx >= lastL then
          if listActive == "claim" and st.claimScroll + cur.vis < st.claimTotal then
            st.claimScroll = st.claimScroll + 1; lastPollTick = 0
          elseif listActive == "wifi" and wifiMgr.offset + cur.vis < wifiMgr.total then
            wifiMgr.offset = wifiMgr.offset + 1; lastPollTick = 0
          end
        elseif focusIdx < firstL then
          focusIdx = firstL
        else
          focusIdx = focusIdx + 1
        end
        return false
      end
    end
    if cur and cur.lst == "ev" and cur.pos == cur.vis and st.evScroll + cur.vis < st.evTotal then
      st.evScroll = st.evScroll + 1; lastPollTick = 0
    elseif focusIdx < #buttons then
      focusIdx = focusIdx + 1
    end
  elseif event == EVT_VIRTUAL_PREV then
    if listActive then
      local firstL, lastL = 0, 0
      for i = 1, #buttons do
        if buttons[i].lst == listActive then
          if firstL == 0 then firstL = i end
          lastL = i
        end
      end
      if firstL > 0 then
        if focusIdx <= firstL then
          if listActive == "claim" and st.claimScroll > 0 then
            st.claimScroll = st.claimScroll - 1; lastPollTick = 0
          elseif listActive == "wifi" and wifiMgr.offset > 0 then
            wifiMgr.offset = wifiMgr.offset - 1; lastPollTick = 0
          end
        elseif focusIdx > lastL then
          focusIdx = lastL
        else
          focusIdx = focusIdx - 1
        end
        return false
      end
    end
    if cur and cur.lst == "ev" and cur.pos == 1 and st.evScroll > 0 then
      st.evScroll = st.evScroll - 1; lastPollTick = 0
    elseif focusIdx > 1 then
      focusIdx = focusIdx - 1
    end
  elseif event == EVT_VIRTUAL_ENTER then
    local b = buttons[focusIdx]; if b and b.action then b.action() end
  end
  return false
end

local function pollTick(now)
  if bpTxRetry and (now - bpTxRetry.sentAt) >= 45 then
    if bpTxRetry.retries < 3 then bpTxRetry.retries = bpTxRetry.retries + 1; bpTxRetry.sentAt = now; pushCRSF(bpTxRetry.seq, bpTxRetry.cmd, bpTxRetry.a0, bpTxRetry.a1, bpTxRetry.extra)
    else bpTxRetry = nil end
    return
  end
  if txRetry and (now - txRetry.sentAt) >= 55 then
    if txRetry.retries < 3 then txRetry.retries = txRetry.retries + 1; txRetry.sentAt = now; pushCRSF(txRetry.seq, txRetry.cmd, txRetry.a0, txRetry.a1, txRetry.extra)
    else txRetry = nil end
    return
  end
  if reentry and reentry.active then
    if reentry.errCode or reentry.ready then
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
        reentry.phase = 2; reentry.phaseTick = now; lastPollTick = 0; return
      elseif (lastBpTick > 0 and bpWifiState == 3 and elapsed >= 150) or elapsed >= 1200 then
        reentry.errCode = "wifi"
        reentry.errMsg = (lastBpTick == 0) and "No link" or (bpWifiState == 3 and "Auth err" or "Offline")
        focusIdx = 1; return
      end
      if (now - lastPollTick) >= 20 then
        lastPollTick = now
        pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
      end
      return
    elseif reentry.phase == 2 then
      if st.seen then
        reentry.phase = 3; reentry.phaseTick = now
      elseif elapsed >= 1000 then
        reentry.errCode = "server"; reentry.errMsg = "Offline"; focusIdx = 1; return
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
      if (not st.uidBound) or (st.mySlot or 0) == 0 or (wantDir and not st.isDirector) then
        reentry.errCode = "profile"; reentry.errMsg = "Sign in"; focusIdx = 1; return
      end
      local ev = st.evCache[0]
      if ev == nil and ((st.evTotal or 0) > 0 or st.hasActiveEvent) and elapsed < 300 then
        if (now - lastPollTick) >= 20 then
          lastPollTick = now
          local hb = (math.floor(now / 20) % 2 == 1) and 0x40 or 0
          pushCRSF(0, CMD_POLL, PAGE_DIR_SESSIONS, bit32.bor(0x80, hb))
        end
        return
      end
      local hasEv = (st.isDirector and (st.evTotal or 0) > 0 and ev ~= nil and (not ev.done)) or (st.hasActiveEvent and ev ~= nil)
      if not hasEv then
        reentry.errCode = "event"; reentry.errMsg = "No event"; focusIdx = 1; return
      end
      local evPrac = ev.isPractice and true or false
      reentry.target = wantDir and (evPrac and "pd" or "rd") or (evPrac and "pp" or "rp")
      reentry.phase = 4; reentry.ready = true; focusIdx = 1; return
    end
  end
  if wifiMgr.open then
    if (now - lastPollTick) >= 35 then
      lastPollTick = now
      wifiMgr.pollAlt = 1 - (wifiMgr.pollAlt or 0)
      if wifiMgr.pollAlt == 0 then pushCRSF(0, CMD_POLL, PAGE_BP_LINK, 0)
      else pushCRSF(0, CMD_POLL, PAGE_BP_WIFI, bit32.band(wifiMgr.offset or 0, 0x1F)) end
    end
    return
  end
  local period = kbMode and 90 or 35
  if (now - lastPollTick) >= period then
    lastPollTick = now
    local pg, off = isPickingPilot() and PAGE_CLAIM_UID or PAGE_DIR_SESSIONS, isPickingPilot() and nextClaimPollOffset() or nextEvPollOffset()
    local hb = (math.floor(now / 100) % 2 == 1) and 0x40 or 0
    pushCRSF(0, CMD_POLL, pg, bit32.bor(bit32.band(off, 0xBF), hb))
  end
end

local function init(opts)
  bootTick = getTime()
  pendingLaunch = nil; errModal = nil; modal = nil; kbMode = nil; listActive = nil; focusIdx = 1; lastPollTick = 0
  st.evCache = {}; st.claimCache = {}
  if opts and opts.skipSplash then
    reentry = nil
    splashDone = true; hasEverConnected = true; lastServerTick = getTime()
    step = opts.startStep or 3
    if opts.mySlot then st.mySlot = opts.mySlot end
    if opts.myName then st.myName = opts.myName; st.uidBound = true end
    wifiMgr.open = false; wifiMgr.startup = false
  elseif opts and opts.savedTarget then
    splashDone = true; hasEverConnected = false; st.seen = false; st.elrsSyncAckPending = false
    lastBpTick = 0; bpWifiState = 0; step = 2
    wifiMgr.open = false; wifiMgr.startup = false
    reentry = { active = true, target = opts.savedTarget, phase = 1, phaseTick = bootTick, errCode = nil, errMsg = nil, ready = false }
  else
    reentry = nil
    splashDone = false; hasEverConnected = false; st.elrsSyncAckPending = false; step = 2
    openWifiManager(true)
  end
end

local function run(event)
  if event == nil then return 2 end
  local now = getTime()
  drainCRSF()
  stepElrsUidSync(now)
  if not splashDone and (now - bootTick) >= SPLASH_TICKS then splashDone = true end
  if wifiMgr.open and wifiMgr.joinPhase == 2 and now >= (wifiMgr.connectedUntilTick or 0) then
    wifiMgr.open = false; wifiMgr.startup = false; wifiMgr.joinPhase = 0
    step = 2; st.pickingPilot = false; focusIdx = 1; lastPollTick = 0
  end
  if event ~= 0 then
    if splashDone and (event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV or (EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE) or (EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE)) and playTone then
      playTone(1320, 30, 0, PLAY_NOW or 0, -24)
    end
    if handleEvents(event) then return 1 end
  end
  if pendingLaunch then
    local out = pendingLaunch; pendingLaunch = nil; return out
  end
  pollTick(now)
  drawUI(now)
  return 0
end

return { init = init, run = run }
