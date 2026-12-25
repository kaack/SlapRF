-- TNS|SlapRF: Race - Director|TNE
-- SlapRF Race Director (128x64 / 212x64 monochrome, key navigation)
-- Wheel/NEXT/PREV = move focus or scroll lists, ENTER = activate, RTN = back, PAGE = switch tabs.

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
  CMD_RACE_START = 0x10,
  CMD_RACE_STOP = 0x11,
  CMD_RACE_ESTOP = 0x12,
  CMD_RACE_RESTART = 0x13,
  CMD_RACE_CONFIRM = 0x14,
  CMD_RACE_NEXT_HEAT = 0x16,
  CMD_RACE_PAUSE = 0x18,
  CMD_RACE_ALERT_VTX = 0x19,
  CMD_RACE_MARSHAL = 0x1A,
  CMD_RACE_MARSHAL_WAVE = 0x1B,
  CMD_RACE_SET_ATT = 0x1C,
  CMD_RACE_SET_CH = 0x1D,
  CMD_RACE_ROSTER_FILTER = 0x1E,
  CMD_RACE_ADD_PILOT = 0x1F,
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
  CMD_PILOT_FILTER = 0x4D,
}
local HB_OFFSET_BIT     = 0x40
local ARMED_OFFSET_BIT  = 0x20
local lastNoticeSeq     = -1

-- Director physical & logical switch bindings (shared /LOGS/slaprf_dir_sw.txt with Color app)
local DIR_SW_PATH = "/LOGS/slaprf_dir_sw.txt"
local DIR_SW_NAMES = { "SH", "SF", "SA", "SB", "SC", "SD", "SE", "SG" }
local DIR_LS_COUNT = 16
local DIR_SWITCH_OPTS = {
  "OFF", "SH DN", "SH UP", "SF DN", "SF UP",
  "SA UP", "SA MID", "SA DN", "SB UP", "SB MID", "SB DN",
  "SC UP", "SC MID", "SC DN", "SD UP", "SD MID", "SD DN",
  "SE UP", "SE MID", "SE DN", "SG UP", "SG MID", "SG DN",
}
for _i = 1, DIR_LS_COUNT do DIR_SWITCH_OPTS[#DIR_SWITCH_OPTS + 1] = string.format("L%02d", _i) end
local dirSwCache, dirEstopCache = nil, nil
local dirSwState = { startPrev = nil, startCooldownUntil = 0, estopPrev = nil, estopCooldownUntil = 0 }
local dirSwEdit = nil

local function normalizeDirSwitch(raw)
  local s = string.upper(tostring(raw or ""))
  s = string.gsub(s, "^%s+", ""); s = string.gsub(s, "%s+$", ""); s = string.gsub(s, "%s+", " ")
  if s == "" or s == "OFF" then return "OFF" end
  local lsNum = tonumber(string.match(s, "^LS?(%d+)$") or "")
  if lsNum and lsNum >= 1 and lsNum <= DIR_LS_COUNT then return string.format("L%02d", lsNum) end
  for i = 1, #DIR_SW_NAMES do if s == DIR_SW_NAMES[i] then return s .. " DN" end end
  for i = 1, #DIR_SWITCH_OPTS do if DIR_SWITCH_OPTS[i] == s then return s end end
  return "OFF"
end

local function splitDirSwitchMono(spec)
  local swName, pos = string.match(tostring(spec or "OFF"), "^(%a+)%s+(%a+)$")
  if not swName or (pos ~= "UP" and pos ~= "MID" and pos ~= "DN") then
    return tostring(spec or "OFF"), nil
  end
  return swName, pos
end

-- Draws a symmetric 5x7 switch-position glyph (UP arrow, MID bar, or DN arrow) matching SMLSIZE cap-height.
local function drawDirSwitchArrowMono(gx, gy, pos, inv)
  local fl = inv and ERASE or 0
  if pos == "UP" then
    lcd.drawLine(gx + 2, gy, gx + 2, gy + 6, SOLID, fl)
    lcd.drawPoint(gx + 1, gy + 1, fl); lcd.drawPoint(gx + 3, gy + 1, fl)
    lcd.drawPoint(gx, gy + 2, fl);     lcd.drawPoint(gx + 4, gy + 2, fl)
  elseif pos == "DN" then
    lcd.drawLine(gx + 2, gy, gx + 2, gy + 6, SOLID, fl)
    lcd.drawPoint(gx, gy + 4, fl);     lcd.drawPoint(gx + 4, gy + 4, fl)
    lcd.drawPoint(gx + 1, gy + 5, fl); lcd.drawPoint(gx + 3, gy + 5, fl)
  else
    lcd.drawLine(gx, gy + 3, gx + 4, gy + 3, SOLID, fl)
  end
end

local function drawDirSwitchBoxValMono(vx, vw, ty, spec, inv)
  local swName, pos = splitDirSwitchMono(spec)
  local tFl = (SMLSIZE or 0) + (inv and INVERS or 0)
  if not pos then
    lcd.drawText(vx + math.floor(vw / 2), ty, swName, tFl + CENTER)
    return
  end
  -- 5x7 SMLSIZE advance is 6px/char; swName + 1px gap + 5px arrow = (#swName + 1)*6 - 1 px wide
  local totalW = (#swName + 1) * 6 - 1
  local tx = vx + math.floor((vw - totalW) / 2)
  lcd.drawText(tx, ty, swName, tFl)
  drawDirSwitchArrowMono(tx + #swName * 6, ty, pos, inv)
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

local function saveDirSwitches()
  if io and io.open then
    pcall(function()
      local f = io.open(DIR_SW_PATH, "w")
      if not f then return end
      local payload = (dirSwCache or "OFF") .. "," .. (dirEstopCache or "OFF")
      if type(f) == "userdata" and type(f.write) == "function" then
        f:write(payload); if type(f.close) == "function" then f:close() end
      elseif io.write then
        io.write(f, payload); if io.close then io.close(f) end
      end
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

local function setDirSwitch(which, sw)
  loadDirSwitches()
  local norm = normalizeDirSwitch(sw)
  if which == "estop" then
    dirEstopCache = norm
    if norm ~= "OFF" and dirSwCache == norm then dirSwCache = "OFF" end
    dirSwState.estopPrev = isDirSwitchActive(norm)
  else
    dirSwCache = norm
    if norm ~= "OFF" and dirEstopCache == norm then dirEstopCache = "OFF" end
    dirSwState.startPrev = isDirSwitchActive(norm)
  end
  saveDirSwitches()
  return norm
end

local function beginDirSwitchEdit(which)
  loadDirSwitches()
  local cur = (which == "estop") and dirEstopCache or dirSwCache
  local base, lsBase = {}, {}
  if getValue then
    for i = 1, #DIR_SW_NAMES do
      local nm = DIR_SW_NAMES[i]
      local ok, v = pcall(getValue, string.lower(nm))
      base[nm] = (ok and type(v) == "number") and v or -1024
    end
    for i = 1, DIR_LS_COUNT do
      local ok, v = pcall(getValue, "ls" .. i)
      lsBase[i] = (ok and type(v) == "number" and v > 200)
    end
  end
  dirSwEdit = { which = which, val = cur, base = base, lsBase = lsBase }
  if playTone then playTone(1200, 30, 0, PLAY_NOW or 0) end
end

local function pollDirSwitchCapture()
  if not dirSwEdit or not getValue then return false end
  local lsBase = dirSwEdit.lsBase or {}
  for i = 1, DIR_LS_COUNT do
    local ok, v = pcall(getValue, "ls" .. i)
    local act = (ok and type(v) == "number" and v > 200)
    local was = (lsBase[i] == true)
    lsBase[i] = act
    if (not was) and act then
      local cand = string.format("L%02d", i)
      if cand ~= dirSwEdit.val then
        dirSwEdit.val = cand
        if playTone then playTone(1480, 30, 0, PLAY_NOW or 0) end
        return true
      end
    end
  end
  for i = 1, #DIR_SW_NAMES do
    local nm = DIR_SW_NAMES[i]
    local ok, v = pcall(getValue, string.lower(nm))
    if ok and type(v) == "number" then
      local b = dirSwEdit.base[nm] or -1024
      if math.abs(v - b) > 350 then
        dirSwEdit.base[nm] = v
        local pos = (v < -300) and "UP" or ((v > 300) and "DN" or "MID")
        local cand = normalizeDirSwitch(nm .. " " .. pos)
        if cand ~= dirSwEdit.val then
          dirSwEdit.val = cand
          if playTone then playTone(1360, 28, 0, PLAY_NOW or 0) end
          return true
        end
      end
    end
  end
  return false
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
    if onStop then onStop(hs) end
  end
end

local BAND_CHARS = { [1]="R", [2]="F", [3]="E", [4]="A", [5]="I", [6]="B" }
local PHASE_NAMES = {
  [0]="IDLE", [1]="READY", [2]="COUNT", [3]="RACING",
  [4]="PAUSED", [5]="REVIEW", [6]="CONFIRMED", [7]="E-STOP"
}
local TAB_NAMES = { "RUN", "REVIEW", "SCHED" }
local TAB_X = { 3, 23, 64 }
local KB_MODES = {
  [1] = { lbl = "abc", cs = "abcdefghijklmnopqrstuvwxyz0123456789 " },
  [2] = { lbl = "ABC", cs = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 " },
  [3] = { lbl = "#+=", cs = "-_.:/@!#$%&*+=?()[]{}<>~'\"\\|^,;0123456789 " },
}
local kbCursor, kbEditing, kbEditPrev, kbEditPrevCur = 1, false, nil, 1
local SML = SMLSIZE or 0
local DOT = DOTTED or 0x55

-- ===================== STATE (declared before every function that uses it) =====================
local tab = 0 -- 0=MENU, 1=RUN, 2=REVIEW, 3=SCHEDULE, 4=PROFILE, 5=PILOTS, 6=QUEUE, 7=TRACK
local unifiedMode = false
local switchViewReq = nil
local focusIdx = 0 -- 0 = "use screen default" (resolved after each draw)
local listActive = nil
local listEnterFocus = false
local listRefocus = nil
local ruleEdit = nil
local heatDetailIdx = nil -- 0-based heat index when viewing a heat's pilots & actions
local defFocus = 1
local buttons = {}
local lastPollTick = 0
local lastDrawTick = -100
local uiDirty = true
local toastMsg = ""
local toastUntil = 0
local nextSeq = 1
local txRetry = nil
local bpTxRetry = nil
local pollRot = 0

local marshalSeat = 1
local marshalZoom = 0 -- 0=FULL HEAT, 1=LAST 20s
local selPeakOrd = -1
local addLapMode = false
local addLapBin = 36
local armOverride = false
local modal = nil
local errModal = nil
local unpairConfirm = false
local lastErrSeq = 0

local bootTick = 0
local hasEverConnected = false
local onboardingChecked = false
local wizMode = false
local wizStep = 1 -- 1=Who Are You? (Pair Radio), 2=Race Events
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

local kbMode = nil
local kbText = ""
local kbLayer = 1
local monoCharIdx = 1

local SPLASH_TICKS = 130
local splashDone = false

-- Vertical list scroll states: sc = first visible index, n = total items, vis = visible rows
local evL = { sc = 0, n = 0, vis = 5 }   -- race events (Step 1)
local plL = { sc = 0, n = 2, vis = 5 }   -- filter + new pilot + pilots (Step 2)
local htL = { sc = 0, n = 0, vis = 5 }   -- heat schedule (HEATS)
local rosL = { sc = 0, n = 0, vis = 4 }  -- race roster (PILOTS)
local wfL = { sc = 0, n = 0, vis = 4 }   -- Wi-Fi networks

local wiz = {
  sessionReady = false,
  mySlot = 0,
  myName = "",
  pickingPilot = false,
  rowCache = {},
  claimTotal = 0,
  claimFilter = "",
  claimCache = {},
}

local wifiMgr = {
  open = false, offset = 0, savedCount = 0,
  scanning = false, savedView = false, connecting = false, serverKnown = false,
  autoClose = false, joinPhase = 0, joinSsid = "", joinStartTick = 0, connectedUntilTick = 0, pollAlt = 0,
  selIdx = 0, selSsid = "", selSaved = false, atomicJoin = false, awaitingPass = false, awaitingUntil = 0,
  lastPushTick = -1, retryUntilTick = 0,
  cache = {},
}

local st = {
  isRace = true,
  phase = 1,
  clockSec = 0,
  ackSeq = 0,
  targetLaps = 3,
  label = "WAITING",
  heatIdx = 0,
  hasNextHeat = false,
  heatScrollInit = false,
  heatCache = {},
  seats = {
    { name="---", ch="--", ready=false, laps=0, fin=false, code=0 },
    { name="---", ch="--", ready=false, laps=0, fin=false, code=0 },
    { name="---", ch="--", ready=false, laps=0, fin=false, code=0 },
    { name="---", ch="--", ready=false, laps=0, fin=false, code=0 },
  },
  rssi = {
    seat = 1, zoom = 0, hasSamples = false, isLive = false, enterLvl = 36,
    spanSec = 20, firstOrd = 0, firstLap = 1, markers = {}, bins = {},
  },
}
for i = 1, 52 do st.rssi.bins[i] = 5 end

-- ===================== HELPERS =====================
local function clipStr(s, maxLen)
  if not s then return "" end
  if #s <= maxLen then return s end
  return string.sub(s, 1, maxLen)
end

local function clampList(L)
  local mx = math.max(0, L.n - L.vis)
  if L.sc > mx then L.sc = mx end
  if L.sc < 0 then L.sc = 0 end
end

local function setToast(msg, dur)
  toastMsg = msg
  toastUntil = getTime() + (dur or 140)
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

local function navTo(nextTab)
  if nextTab ~= tab then
    if tab == 0 and focusIdx > 0 then st.savedMenuFocus = focusIdx end
    tab = nextTab
    if nextTab == 3 then st.heatScrollInit = false end
  end
  listActive = nil
  ruleEdit = nil
  heatDetailIdx = nil
  selPeakOrd = -1
  addLapMode = false
  focusIdx = (nextTab == 0 and st.savedMenuFocus and st.savedMenuFocus > 0) and st.savedMenuFocus or 0
  lastPollTick = 0
end

local function openWizard(step, fromMenu)
  wizMode = true
  wizStep = step or 1
  wiz.fromMenu = (fromMenu == true)
  wiz.pickingPilot = false
  kbMode = nil
  modal = nil
  focusIdx = 0
  lastPollTick = 0
  uiDirty = true
end

local function showErrorModal(title, msg, sev)
  errModal = {
    title = clipStr((title and title ~= "") and title or "ACTION ERROR", 20),
    msg = (msg and msg ~= "") and msg or "Request could not be completed",
    sev = sev or 2,
  }
  focusIdx = 1
  uiDirty = true
  if playTone then playTone(360, 130, 0) end
end

-- Word-wrap into up to 3 lines of maxChars
local function wrapLines(msg, maxChars)
  local out = {}
  local rest = msg or ""
  while rest ~= "" and #out < 3 do
    if #rest <= maxChars then
      out[#out + 1] = rest
      break
    end
    local cut = maxChars
    for i = maxChars, math.max(1, maxChars - 10), -1 do
      if string.sub(rest, i, i) == " " then cut = i - 1; break end
    end
    out[#out + 1] = string.gsub(string.sub(rest, 1, cut), "%s+$", "")
    rest = string.gsub(string.sub(rest, cut + 1), "^%s+", "")
  end
  return out
end

-- Picks the next poll offset for a cached, paged list: first missing visible row, else rotate refresh.
local function listPollOff(cache, sc, vis, tot, per)
  if tot <= 0 then return 0 end
  local last = math.min(tot - 1, sc + vis - 1)
  for i = sc, last do
    if not cache[i] then return math.floor(i / per) * per end
  end
  local b0 = math.floor(sc / per)
  local nb = math.max(1, math.floor(last / per) - b0 + 1)
  pollRot = pollRot + 1
  return (b0 + (pollRot % nb)) * per
end

-- Picks the next poll offset for a cached, paged list: visible window first, then 1 off-screen page ahead.
local function rosterLookaheadOff(cache, sc, vis, tot, per)
  if tot <= 0 then return 0 end
  local lastVis = math.min(tot - 1, sc + vis - 1)
  for i = sc, lastVis do
    if not cache[i] then return math.floor(i / per) * per end
  end
  local nextStart = (math.floor(lastVis / per) + 1) * per
  if nextStart < tot and not cache[nextStart] then return nextStart end
  return math.floor(sc / per) * per
end

local function activePollTarget()
  if not onboardingChecked or (wizMode and wizStep == 2) then
    return K.PAGE_DIR_SESSIONS, bit32.band(listPollOff(wiz.rowCache, evL.sc, evL.vis, evL.n, 2), 0x0F)
  end
  if wizMode then
    if wiz.mySlot == 0 or wiz.pickingPilot then
      return K.PAGE_CLAIM_UID, bit32.band(listPollOff(wiz.claimCache, plL.sc, 4, wiz.claimTotal, 5), 0x1F)
    end
    return K.PAGE_DIR_SESSIONS, bit32.band(listPollOff(wiz.rowCache, evL.sc, evL.vis, evL.n, 2), 0x0F)
  end
  if tab == 11 then
    return K.PAGE_RACE_STATS, 0x80 + math.min(31, st.statScroll or 0)
  end
  if tab == 8 then
    local sc = (st.sig and st.sig.scope) or 1
    if sc < 1 or sc > 4 then sc = 1 end
    return K.PAGE_RACE_RUN, 0x18 + sc
  end
  if tab == 7 then
    local sc = ((st.trackSubTab or 1) == 2) and (st.trackRuleScope or 0) or 0
    if sc > 0 and sc <= 7 then
      return K.PAGE_RACE_RUN, 0x10 + sc
    end
    return K.PAGE_RACE_RUN, 1
  end
  if tab == 6 then
    local qOff = rosterLookaheadOff(st.queueCache or {}, (st.qL and st.qL.sc) or 0, 4, st.queueTotal or 0, 4)
    return K.PAGE_RACE_HEATS, 0x01 + math.min(14, math.floor(qOff / 4))
  end
  if tab == 4 then
    return 0x15, 2
  end
  if tab == 5 then
    local off = rosterLookaheadOff(st.rosterCache or {}, rosL.sc, rosL.vis, st.rosterTotal or 0, 4)
    return K.PAGE_RACE_HEATS, 0x10 + bit32.band(math.floor(off / 4), 0x0F)
  end
  if tab == 3 then
    if heatDetailIdx ~= nil then
      return K.PAGE_RACE_HEAT_FULL, bit32.band(heatDetailIdx, 0x1F) + (bit32.btest(heatDetailIdx, 0x20) and 0x80 or 0)
    end
    local pair = math.min(31, math.floor(listPollOff(st.heatCache, htL.sc, htL.vis, htL.n, 2) / 2))
    return K.PAGE_RACE_HEATS, 0x80 + pair
  end
  if tab == 2 then
    if st.reviewHeatIdx == nil then
      local pair = math.min(31, math.floor(listPollOff(st.heatCache, (st.revL and st.revL.sc) or 0, 5, htL.n, 2) / 2))
      return K.PAGE_RACE_HEATS, 0x80 + pair
    end
    if not st.reviewRssiOpen then
      return K.PAGE_RACE_RUN, 2
    end
    local sel = ((marshalSeat - 1) % 4) + bit32.band(marshalZoom or 0, 0x07) * 4
    return K.PAGE_RACE_RUN, 0x80 + sel
  end
  return K.PAGE_RACE_RUN, 0
end

local function pushCRSF(seq, cmd, a0, a1, extraStr)
  if not crossfireTelemetryPush then return false end
  local nowT = getTime()
  if seq == 0 and cmd == K.CMD_POLL and wifiMgr.lastPushTick == nowT then return false end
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
  kbCursor = #kbText + 1
  kbEditing = false
  kbEditPrev = nil
  kbEditPrevCur = kbCursor
  wifiMgr.awaitingPass = false
  focusIdx = 1
  uiDirty = true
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
  uiDirty = true
end

local function openWifiManager(triggerScan)
  wifiMgr.open = true
  wifiMgr.autoClose = false
  wifiMgr.joinPhase = 0
  wifiMgr.joinSsid = ""
  wifiMgr.connectedUntilTick = 0
  wfL.sc = 0
  listActive = nil
  kbMode = nil
  errModal = nil
  modal = nil
  focusIdx = 0
  if triggerScan ~= false then
    wifiMgr.cache = {}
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
  if label and label ~= "" then setToast(label, 130) end
  if playTone then playTone(1200, 45, 0) end
end

local function sendWaveOp(op, arg1, label)
  local a0 = op * 16 + marshalZoom * 4 + ((marshalSeat - 1) % 4)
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
  local bestBin, bestLvl = 0, -1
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
    st.ackSeq = ack
    if txRetry and txRetry.seq == ack then txRetry = nil end
    if not txRetry and nextSeq == ack then nextSeq = (ack % 250) + 1 end
  end
end

local function markOnline()
  hasEverConnected = true
  lastServerTick = getTime()
end

-- ===================== PAGE PARSERS =====================
local function parseStatsPage(d)
  if #d < 54 then return end
  if (d[6] or 0) == 0xFC then return end
  markOnline()
  st.statCount = math.min(4, d[5] or 0)
  local rawCut = d[6] or 0
  st.cutline = bit32.band(rawCut, 0x7F)
  st.isQualCut = bit32.btest(rawCut, 0x80)
  handleAck(d[9] or 0)
  st.statTotal = d[10] or 0
  if not st.stats then st.stats = { {}, {}, {}, {} } end
  for i = 1, 4 do
    local base = 11 + (i - 1) * 11
    local rf = d[base] or 0
    st.stats[i] = {
      isMe = bit32.btest(rf, 0x80),
      rank = bit32.band(rf, 0x7F),
      name = readAscii(d, base + 1, 6),
      metricCs = (d[base + 7] or 0) + (d[base + 8] or 0) * 256,
      pbCs = (d[base + 9] or 0) + (d[base + 10] or 0) * 256,
    }
  end
end

local function parseRunPage(d)
  if #d < 56 then return end
  markOnline()
  local nowT = getTime()
  local flags = d[5] or 0
  local prevFlags = st.flags or 0
  st.flags = flags
  st.isRace = bit32.btest(flags, 0x01)
  local pt = d[6] or 0
  local prevPhase = st.phase
  local prevHeat = st.heatIdx
  st.phase = bit32.band(pt, 0x07)
  st.isOpenQual = bit32.btest(pt, 0x08)
  if (st.phase == 2 or st.phase == 3) and prevPhase ~= 2 and prevPhase ~= 3 and tab == 1 and not listActive then
    focusIdx = 1
  end
  st.targetLaps = bit32.rshift(pt, 4)
  local clkHi = d[8] or 0
  st.raceLife = bit32.rshift(clkHi, 6)
  local srvClk = ((d[7] or 0) + bit32.band(clkHi, 0x3F) * 256) / 10.0
  st.clockSec = srvClk
  handleAck(d[9] or 0)
  st.heatIdx = d[10] or 0
  st.label = readAscii(d, 11, 5)
  local isRunning = bit32.btest(flags, 0x02)
  local isDown = bit32.btest(flags, 0x04)
  local prevRun = bit32.btest(prevFlags, 0x02)
  local prevDown = bit32.btest(prevFlags, 0x04)
  if (not isRunning) or (not prevRun) or (st.phase ~= prevPhase) or (st.heatIdx ~= prevHeat) or (isDown ~= prevDown) or (st.clockAnchorTick == nil) then
    st.clockAnchorSec = srvClk
    st.clockAnchorTick = nowT
    st.clockLastSync = nowT
  elseif st.phase == 2 and srvClk ~= st.clockAnchorSec then
    st.clockAnchorSec = srvClk
    st.clockAnchorTick = nowT
    st.clockLastSync = nowT
  elseif (nowT - (st.clockLastSync or 0)) >= 3000 then
    st.clockAnchorSec = srvClk
    st.clockAnchorTick = nowT
    st.clockLastSync = nowT
  end
  local tot = d[16] or 0
  if tot ~= htL.n then htL.n = tot; st.heatCache = {}; clampList(htL) end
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
    if not st.isRace or htL.n == 0 or st.label == "WAITING" then
      openWizard(1)
    end
  end
end

local function parseDirSessionsPage(d)
  if #d < 56 then return end
  markOnline()
  local fl = d[5] or 0
  local paired = bit32.btest(fl, 0x04)
  wiz.sessionReady = bit32.btest(fl, 0x10)
  wiz.mySlot = paired and (d[6] or 0) or 0
  local respOff = d[8] or 0
  handleAck(d[9] or 0)
  local tot = d[10] or 0
  if tot ~= evL.n then evL.n = tot; wiz.rowCache = {}; clampList(evL) end
  local nm = readAscii(d, 11, 7)
  wiz.myName = (paired and nm ~= "---") and nm or ""
  for r = 1, 2 do
    local base = 19 + (r - 1) * 19
    local idx1 = d[base] or 0
    local sn = readAscii(d, base + 5, 14)
    if idx1 > 0 and sn ~= "---" then
      local rf = d[base + 1] or 0
      wiz.rowCache[respOff + r - 1] = {
        idx1 = idx1,
        selected = bit32.btest(rf, 0x01),
        active = bit32.btest(rf, 0x02),
        paused = bit32.btest(rf, 0x04),
        done = bit32.btest(rf, 0x08),
        generated = bit32.btest(rf, 0x10),
        dirLocked = bit32.btest(rf, 0x20),
        dirIsMe = bit32.btest(rf, 0x40),
        name = sn,
      }
    end
  end
  if not onboardingChecked then
    onboardingChecked = true
    openWizard(1)
  end
end

local function parseProfilePage(d)
  if #d < 37 then return end
  markOnline()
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
  markOnline()
  local isWide = bit32.btest(d[8] or 0, 0x40)
  local stride = isWide and 22 or 9
  local nameLen = isWide and 20 or 7
  local maxCnt = isWide and 2 or 5
  local cnt = math.min(maxCnt, d[5] or 0)
  local respOff = d[6] or 0
  local tot = d[7] or 0
  if tot ~= wiz.claimTotal then
    wiz.claimTotal = tot
    wiz.claimCache = {}
  end
  handleAck(d[9] or 0)
  for i = 1, cnt do
    local base = 11 + (i - 1) * stride
    local slot = d[base] or 0
    if slot > 0 then
      wiz.claimCache[respOff + i - 1] = { slot = slot, name = readAscii(d, base + 2, nameLen) }
    end
  end
end

local function parseHeatsPage(d)
  if #d < 54 then return end
  markOnline()
  local fl = d[5] or 0
  if bit32.btest(fl, 0x08) then
    -- Race Review Heat Summary frame (Page 0x12 flags 0x08)
    if not st.reviewSummary then
      st.reviewSummary = { label = "", targetLaps = 3, confirmed = false, seats = { {}, {}, {}, {} } }
    end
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
    if st.reviewHeatIdx ~= nil and st.heatCache and st.heatCache[st.reviewHeatIdx] then
      st.heatCache[st.reviewHeatIdx].stCode = rs.confirmed and 5 or 4
    end
    return
  end
  if bit32.btest(fl, 0x10) then
    -- Race Track Rules frame (Page 0x12 flags 0x10)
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
    return
  end
  if bit32.btest(fl, 0x20) then
    -- Open Qualifier Director Flight Queue frame (Page 0x12 flags 0x20)
    local respOff = bit32.band(d[6] or 0, 0x7F)
    st.queueQueued = d[7] or 0
    local prevQTot = st.queueTotal or 0
    st.queueTotal = d[8] or 0
    handleAck(d[9] or 0)
    if not st.qL then st.qL = { n = 0, sc = 0, vis = 4 } end
    st.qL.n = st.queueTotal
    if st.queueTotal ~= prevQTot or not st.queueCache then
      st.queueCache = {}
      clampList(st.qL)
    end
    for i = 1, 4 do
      local base = 11 + (i - 1) * 11
      local nm = readAscii(d, base, 6)
      local slot = d[base + 7] or 0
      local qState = bit32.band(d[base + 8] or 0, 0x03)
      local packs = d[base + 9] or 0
      if slot > 0 and nm ~= "" and nm ~= "---" then
        st.queueCache[respOff + i - 1] = { slot = slot, name = nm, qState = qState, packs = packs }
      end
    end
    return
  end
  if bit32.btest(fl, 0x40) then
    local respOff = bit32.band(d[6] or 0, 0x7F)
    st.rosterCheckedIn = d[7] or 0
    local prevRTot = st.rosterTotal or 0
    st.rosterTotal = d[8] or 0
    rosL.n = st.rosterTotal
    handleAck(d[9] or 0)
    if st.rosterTotal ~= prevRTot or not st.rosterCache then
      st.rosterCache = {}
      clampList(rosL)
      st.rosterScroll = rosL.sc
    end
    for i = 1, 4 do
      local base = 11 + (i - 1) * 11
      local nm = readAscii(d, base, 6)
      local bc = d[base + 6] or 0
      local slot = d[base + 7] or 0
      local rawAtt = d[base + 8] or 0
      local att = bit32.band(rawAtt, 0x0F)
      local locked = bit32.btest(rawAtt, 0x80)
      local ch = (att > 0 and bc > 0) and decodeBandChReady(bc) or "--"
      if slot > 0 and nm ~= "" and nm ~= "---" then
        st.rosterCache[respOff + i - 1] = { slot = slot, name = nm, att = att, checkedIn = (att > 0), locked = locked, ch = ch }
      end
    end
    if tab == 5 and st.rosterTotal > 0 then
      local lastVis = math.min(st.rosterTotal - 1, rosL.sc + rosL.vis - 1)
      local needMore = false
      for i = rosL.sc, lastVis do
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
  st.hasNextHeat = bit32.btest(fl, 0x02)
  st.heatIdx = d[6] or 0
  local tot = d[7] or 0
  if tot ~= htL.n then htL.n = tot; st.heatCache = {}; clampList(htL) end
  if not st.heatScrollInit and st.heatIdx > 0 and htL.n > 0 then
    st.heatScrollInit = true
    htL.sc = st.heatIdx - 2
    clampList(htL)
    if tab == 3 then focusIdx = 0 end
  end
  handleAck(d[9] or 0)
  if not bit32.btest(fl, 0x80) then return end
  local respStart = d[8] or 0
  local stNibbles = d[10] or 0
  for slot = 0, 1 do
    local absIdx = respStart + slot
    if absIdx < htL.n then
      local seats = {}
      local seatBase = 23 + slot * 16
      for i = 1, 4 do
        seats[i] = readAscii(d, seatBase + (i - 1) * 4 + 1, 3)
      end
      local prev = st.heatCache[absIdx]
      local lbl = readAscii(d, 11 + slot * 6, 6)
      local newLbl = (lbl ~= "---") and lbl or ("H" .. tostring(absIdx + 1))
      st.heatCache[absIdx] = {
        stCode = (slot == 0) and bit32.band(stNibbles, 0x0F) or bit32.rshift(stNibbles, 4),
        lbl = newLbl,
        seats = seats,
        fullSeats = (prev and prev.lbl == newLbl) and prev.fullSeats or nil,
      }
    end
  end
end

local function parseHeatFullPage(d)
  if #d < 56 then return end
  markOnline()
  st.hasNextHeat = bit32.btest(d[5] or 0, 0x02)
  st.heatIdx = d[6] or 0
  local tot = d[7] or 0
  if tot ~= htL.n then htL.n = tot; st.heatCache = {}; clampList(htL) end
  local absIdx = d[8] or 0
  handleAck(d[9] or 0)
  if absIdx < htL.n then
    local stCode = bit32.band(d[10] or 1, 0x0F)
    local lbl = readAscii(d, 11, 6)
    local fullSeats = {}
    for i = 1, 4 do
      fullSeats[i] = readAscii(d, 17 + (i - 1) * 10 + 1, 9)
    end
    st.heatCache[absIdx] = {
      stCode = stCode,
      lbl = (lbl ~= "---" and lbl ~= "") and lbl or ("H" .. tostring(absIdx + 1)),
      seats = fullSeats,
      fullSeats = fullSeats,
    }
  end
end

local function parseMarshalRssiPage(d)
  if #d < 56 then return end
  markOnline()
  local sf = d[5] or 0
  local rSeat = bit32.band(sf, 0x03) + 1
  local r = st.rssi
  r.seat = rSeat
  r.zoom = bit32.band(bit32.rshift(sf, 2), 0x01)
  r.hasSamples = bit32.btest(sf, 0x08)
  r.isLive = bit32.btest(sf, 0x10)
  r.confirmed = bit32.btest(sf, 0x40)
  handleAck(d[6] or 0)
  local b7 = d[7] or 36
  r.enterLvl = bit32.band(b7, 0x3F)
  r.canPrev = bit32.btest(b7, 0x80)
  r.canNext = bit32.btest(b7, 0x40)
  local s = st.seats[rSeat]
  if s then
    s.fin = bit32.btest(sf, 0x20)
    s.laps = bit32.band(d[8] or 0, 0x7F)
    s.code = (d[9] or 0) + (d[10] or 0) * 256
  end
  r.spanSec = math.max(1, d[11] or 20)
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
      if scr then lbl = "X"
      elseif isHS then lbl = "HS"
      else lbl = "L" .. tostring(nextLap); nextLap = nextLap + 1 end
      mList[#mList + 1] = { bin = bin1, scratched = scr, isHS = isHS, ord = r.firstOrd + m, lbl = lbl }
    end
  end
  r.markers = mList
  local bins = r.bins
  for g = 0, 12 do
    local base = 18 + g * 3
    local b0, b1, b2 = d[base] or 0, d[base + 1] or 0, d[base + 2] or 0
    local idx = g * 4
    bins[idx + 1] = bit32.band(b0, 0x3F)
    bins[idx + 2] = bit32.bor(bit32.rshift(b0, 6), bit32.lshift(bit32.band(b1, 0x0F), 2))
    bins[idx + 3] = bit32.bor(bit32.rshift(b1, 4), bit32.lshift(bit32.band(b2, 0x03), 4))
    bins[idx + 4] = bit32.rshift(b2, 2)
  end
end

local function parseErrorPage(d)
  if #d < 24 then return end
  markOnline()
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
  local el = now - (wifiMgr.joinStartTick or 0)
  if bpWifiState == 3 and el >= 150 then
    local failSsid = (wifiMgr.joinSsid ~= "" and wifiMgr.joinSsid) or (wifiMgr.selSsid ~= "" and wifiMgr.selSsid) or "Wi-Fi"
    wifiMgr.joinPhase = 0
    wifiMgr.autoClose = false
    wifiMgr.connectedUntilTick = 0
    showErrorModal("CONNECTION FAILED", "Could not join " .. clipStr(failSsid, 14) .. " - check password", 2)
  elseif bpWifiState == 1 and el >= 120 then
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
  local sv            = bit32.btest(fl, 0x04)
  wifiMgr.connecting  = bit32.btest(fl, 0x08)
  if bit32.btest(fl, 0x40) then wifiMgr.atomicJoin = true end
  handleBpAck(d[7] or 0)
  local off = d[8] or 0
  local tot = d[9] or 0
  wifiMgr.savedCount = d[10] or 0
  if tot ~= wfL.n or sv ~= wifiMgr.savedView then
    wfL.n = tot
    wifiMgr.cache = {}
    clampList(wfL)
  end
  wifiMgr.savedView = sv
  for s = 1, 2 do
    local base = 11 + (s - 1) * 22
    local nf = d[base] or 0
    local nm = readAscii(d, base + 2, 20)
    if bit32.btest(nf, 0x01) and nm ~= "---" then
      local conn = bit32.btest(nf, 0x08)
      wifiMgr.cache[off + s - 1] = {
        secured = bit32.btest(nf, 0x02),
        saved = bit32.btest(nf, 0x04),
        connected = conn,
        connecting = bit32.btest(nf, 0x10),
        ssid = nm,
      }
      if conn then bpSsid = nm end
    end
  end
  checkJoinProgress(now)
end

-- ===================== ACTIONS =====================
local function startJoin(ssid)
  wifiMgr.autoClose = true
  wifiMgr.joinPhase = 1
  wifiMgr.joinStartTick = getTime()
  wifiMgr.joinSsid = ssid
  wifiMgr.connectedUntilTick = 0
  focusIdx = 0
end

local function sendJoinWithPass(ssid, pass, useSaved)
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
  local mode = kbMode
  if mode == "wifi_pass" or mode == "wifi_manual_pass" then
    local pass = kbText
    local ssid = wifiMgr.selSsid or ""
    local useSaved = (mode == "wifi_pass" and wifiMgr.selSaved and pass == "") and 1 or 0
    kbMode = nil
    wifiMgr.awaitingPass = false
    startJoin(ssid)
    sendJoinWithPass(ssid, pass, useSaved)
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
    focusIdx = 0
    if trimmed == "" or string.lower(trimmed) == "auto" then
      sendBpCmd(K.CMD_BP_SET_SERVER_IP, 1, 0, "Auto LAN discovery enabled", "")
    else
      sendBpCmd(K.CMD_BP_SET_SERVER_IP, 0, 0, "Target -> " .. clipStr(trimmed, 18), trimmed)
    end
  elseif mode == "server_auth" then
    kbMode = nil
    focusIdx = 0
    if trimmed == "" then
      sendBpCmd(K.CMD_BP_SET_AUTH, 1, 0, "Cleared server login", "")
    else
      sendBpCmd(K.CMD_BP_SET_AUTH, 0, 0, "Authenticating with SlapRF...", trimmed)
    end
  elseif mode == "roster_filter" then
    st.rosterFilter = trimmed
    st.rosterCache = {}
    st.rosterScroll = 0
    kbMode = nil
    focusIdx = 0
    sendCmd(K.CMD_RACE_ROSTER_FILTER, st.rosterScope or 0, 0, trimmed ~= "" and ("Flt:" .. clipStr(trimmed, 8)) or "Cleared Filter", true, trimmed)
    lastPollTick = 0
  elseif mode == "filter" then
    wiz.claimFilter = trimmed
    wiz.claimCache = {}
    plL.sc = 0
    kbMode = nil
    focusIdx = 0
    sendCmd(K.CMD_PILOT_FILTER, 0, 0, trimmed ~= "" and ("Filter: " .. clipStr(trimmed, 12)) or "Cleared Filter", true, trimmed)
    lastPollTick = 0
  elseif mode == "new_race_oq" or mode == "new_race_de" then
    local tplCode = (mode == "new_race_de") and 1 or 0
    local evName = trimmed ~= "" and trimmed or (tplCode == 1 and "Club Bracket" or "Open Qualifier")
    kbMode = nil
    wiz.rowCache = {}
    wizStep = 2
    wiz.pickingPilot = false
    focusIdx = 0
    sendCmd(K.CMD_DIR_CREATE_RACE, tplCode, 0, "Created " .. clipStr(evName, 14), true, evName)
    lastPollTick = 0
  elseif mode == "callsign" then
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
    focusIdx = 0
    sendCmd(K.CMD_PILOT_CREATE, 0, 0x12, "Paired: " .. clipStr(trimmed, 10), true, trimmed)
    lastPollTick = 0
  end
end

local function selectWifiRow(absIdx, r, editPass)
  if not r or r.ssid == "" then return end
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
      focusIdx = 0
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

local function closeWizardToRun()
  wiz.pickingPilot = false
  wiz.fromMenu = false
  wizMode = false
  tab = 0
  focusIdx = 0
  lastPollTick = 0
end

local function selectDirectorRaceRow(r, activate)
  if not r or r.idx1 <= 0 then return end
  if r.dirLocked then
    showErrorModal("DIRECTOR LOCKED", "Managed by a different pilot.", 2)
    return
  end
  local flags = (activate and 2 or 0) + (wiz.flyingDir and 0x80 or 0)
  sendCmd(K.CMD_DIR_SELECT_RACE, r.idx1, flags, (activate and "Activated " or "Selected ") .. clipStr(r.name, 14), true)
  closeWizardToRun()
end

local function pickRaceRow(r)
  if not r then return end
  if r.dirLocked then
    showErrorModal("DIRECTOR LOCKED", "Managed by a different pilot.", 2)
    return
  end
  if (not r.active) and (not r.done) then
    modal = {
      title = clipStr(r.name, 18), sel = 1, scroll = 0,
      items = {
        { lbl = "SELECT", fn = function() selectDirectorRaceRow(r, false) end },
        { lbl = r.paused and "RESUME" or "ACTIVATE", fn = function() selectDirectorRaceRow(r, true) end },
      },
    }
  else
    selectDirectorRaceRow(r, false)
  end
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
  focusIdx = 0
  sendCmd(K.CMD_PILOT_CLAIM, c.slot, 0x11, "Paired: " .. clipStr(c.name, 10), true)
  lastPollTick = 0
end

local function finishDirectorOnlyMode()
  wiz.flyingDir = false
  wiz.pickingPilot = false
  listActive = nil
  wiz.rowCache = {}
  wizStep = 2
  focusIdx = 0
  setToast("Directing only", 120)
  lastPollTick = 0
end

local function checkOutNotFlying()
  wiz.mySlot = 0
  wiz.myName = ""
  wiz.claimCache = {}
  plL.sc = 0
  sendCmd(K.CMD_PILOT_UNBIND, 1, 1, "Signed Out", true)
  closeWizardToRun()
end

local function openRulingModal(seatIdx)
  local s = st.seats[seatIdx]
  if not s or s.name == "---" then
    showErrorModal("EMPTY SEAT", "No pilot assigned to this seat", 1)
    return
  end
  modal = {
    title = clipStr(s.ch .. " " .. s.name .. " RULING", 20), sel = 1, scroll = 0,
    items = {
      { lbl = "Toggle DNF", fn = function() sendCmd(K.CMD_RACE_MARSHAL, seatIdx, 1, "Toggled DNF", false) end },
      { lbl = "Toggle DNS", fn = function() sendCmd(K.CMD_RACE_MARSHAL, seatIdx, 2, "Toggled DNS", false) end },
      { lbl = "Toggle DQ", fn = function() sendCmd(K.CMD_RACE_MARSHAL, seatIdx, 3, "Toggled DQ", false) end },
      { lbl = "Scratch Last Lap", fn = function() sendCmd(K.CMD_RACE_MARSHAL, seatIdx, 5, "Scratched Lap", false) end },
      { lbl = "Clear Ruling", fn = function() sendCmd(K.CMD_RACE_MARSHAL, seatIdx, 6, "Cleared Ruling", false) end },
    },
  }
end

local function cycleNextPeak()
  local r = st.rssi
  if r.seat ~= marshalSeat or #r.markers == 0 then
    showErrorModal("NO CROSSINGS", "No gate crossings recorded yet", 1)
    return
  end
  for m = 1, #r.markers do
    if r.markers[m].ord == selPeakOrd then
      selPeakOrd = r.markers[(m % #r.markers) + 1].ord
      return
    end
  end
  selPeakOrd = r.markers[1].ord
end

local function openPeakModal(mk)
  local cxOrd, pLbl = mk.ord, mk.lbl
  local items = {
    { lbl = mk.scratched and ("Restore " .. pLbl) or ("Scratch " .. pLbl), fn = function()
      sendCmd(K.CMD_RACE_MARSHAL, marshalSeat, 0x80 + cxOrd, (mk.scratched and "Restored " or "Scratched ") .. pLbl, false)
      lastPollTick = 0
    end },
    { lbl = "Remove " .. pLbl, fn = function()
      sendWaveOp(3, cxOrd, "Removed " .. pLbl)
      selPeakOrd = -1
    end },
  }
  if #st.rssi.markers > 1 then items[#items + 1] = { lbl = "Select Next Peak", fn = cycleNextPeak } end
  items[#items + 1] = { lbl = "Done", fn = function() selPeakOrd = -1 end }
  modal = { title = "EDIT " .. pLbl, sel = 1, scroll = 0, items = items }
end

local function openMainMenu()
  local pilotLbl = (wiz.mySlot > 0 and wiz.myName ~= "") and ("PILOT: " .. clipStr(wiz.myName, 9)) or "PILOT: NOT FLYING"
  local items = {
    { lbl = "RACES", fn = function() openWizard(2, true) end },
    { lbl = pilotLbl, fn = function() openWizard(1, true) end },
    { lbl = "WI-FI", fn = function() openWifiManager(true) end },
  }
  if isQuadArmed() then
    items[#items + 1] = { lbl = armOverride and "LOCK CONTROLS" or "UNLOCK CONTROLS", fn = function()
      armOverride = not armOverride
      setToast(armOverride and "Controls Unlocked" or "Controls Locked (CH5)", 140)
    end }
  end
  modal = { title = "RACE DIRECTOR", sel = 1, scroll = 0, items = items }
end

-- ===================== TELEMETRY LOOP =====================
local function pollTelemetry()
  if not crossfireTelemetryPop then return end
  local now = getTime()
  for _ = 1, 8 do
    local cmd, d = crossfireTelemetryPop()
    if cmd == nil then break end
    if cmd == CRSF_WRITE and d and d[1] == RADIO_ADDR and d[2] == BP_ADDR and d[3] == 0x53 then
      uiDirty = true
      local p = d[4]
      if p == K.PAGE_RACE_RUN then parseRunPage(d)
      elseif p == K.PAGE_RACE_HEATS then parseHeatsPage(d)
      elseif p == K.PAGE_RACE_HEAT_FULL then parseHeatFullPage(d)
      elseif p == K.PAGE_MARSHAL_RSSI then parseMarshalRssiPage(d)
      elseif p == K.PAGE_DIR_SESSIONS then parseDirSessionsPage(d)
      elseif p == K.PAGE_CLAIM_UID then parseClaimPage(d)
      elseif p == 0x15 and (d[6] or 0) == 0xFE then parseProfilePage(d)
      elseif p == K.PAGE_ERROR then parseErrorPage(d)
      elseif p == 0x20 and #d >= 20 then
        markOnline()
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
      elseif p == K.PAGE_RACE_STATS then parseStatsPage(d)
      elseif p == K.PAGE_LIVE_SIGNALS then
        if st.sigMod and st.sig then
          st.sigMod.parseFrame(st.sig, d, handleAck)
          hasEverConnected = true
          lastServerTick = now
        end
      elseif p == K.PAGE_BP_WIFI then parseWifiScanPage(d, now)
      elseif p == 0x0E and #d >= 6 then
        handleBpAck(d[5] or 0)
        if kbMode == "wifi_pass" and wifiMgr.awaitingPass then
          local plen = math.min(48, d[6] or 0)
          local chars = {}
          for i = 1, plen do
            local b = d[6 + i] or 0
            if b >= 32 and b <= 126 then chars[#chars + 1] = string.char(b) end
          end
          kbText = table.concat(chars)
          wifiMgr.awaitingPass = false
        end
      elseif p == K.PAGE_BP_LINK and #d >= 10 then parseBpLinkPage(d, now)
      end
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
      if playTone then playTone(300, 160, 0) end
    else
      focusIdx = 0
      setToast("Reconnected to SlapRF", 130)
      if playTone then playTone(1360, 55, 0) end
      -- Re-hydrate caches and server-side ephemeral UI state after reconnect/server restart.
      st.heatCache = {}
      st.rosterCache = {}
      st.queueCache = {}
      st.clockAnchorTick = nil
      wiz.rowCache = {}
      wiz.claimCache = {}
      if tab == 2 and st.reviewHeatIdx ~= nil then
        sendCmd(K.CMD_RACE_REVIEW_ACT, st.reviewHeatIdx + 1, 0, "", true)
      elseif tab == 5 and ((st.rosterScope or 0) ~= 0 or (st.rosterFilter or "") ~= "") then
        sendCmd(K.CMD_RACE_ROSTER_FILTER, st.rosterScope or 0, 0, "", true, st.rosterFilter or "")
      elseif tab == 6 and (st.queueScope or 0) ~= 0 then
        sendCmd(K.CMD_RACE_QUEUE_ACT, st.queueScope or 0, 5, "", true, "")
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
        if pushCRSF(bpTxRetry.seq, bpTxRetry.cmd, bpTxRetry.a0, bpTxRetry.a1, bpTxRetry.extra) then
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
      if wifiMgr.awaitingPass and now >= (wifiMgr.awaitingUntil or 0) then wifiMgr.awaitingPass = false end
      return
    end
    if wifiMgr.joinPhase == 2 and wifiMgr.autoClose and now >= wifiMgr.connectedUntilTick and wifiMgr.serverKnown then
      wifiMgr.open = false
      wifiMgr.autoClose = false
      wifiMgr.joinPhase = 0
      focusIdx = 0
      setToast("Connected to " .. (bpSsid ~= "" and bpSsid or "Wi-Fi"), 150)
      lastPollTick = 0
      uiDirty = true
    else
      local wpPeriod = (wifiMgr.joinPhase > 0) and 20 or 35
      if (now - lastPollTick) >= wpPeriod then
        lastPollTick = now
        wifiMgr.pollAlt = 1 - (wifiMgr.pollAlt or 0)
        if wifiMgr.joinPhase > 0 and wifiMgr.pollAlt == 1 then
          pushCRSF(0, K.CMD_POLL, K.PAGE_BP_LINK, 0)
        else
          local off = listPollOff(wifiMgr.cache, wfL.sc, wfL.vis, wfL.n, 2)
          pushCRSF(0, K.CMD_POLL, K.PAGE_BP_WIFI, bit32.band(off, 0x1F))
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

  do
    local fastScan = (not hasEverConnected) or offlineNow
    local isSigTab = (not wizMode) and (not wifiMgr.open) and (tab == 8)
    local pollPeriod = isSigTab and 15 or (fastScan and 55 or 35)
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
end

local function fmtClock(sec)
  if sec < 0 then sec = 0 end
  return string.format("%02d:%02d", math.floor(sec / 60), sec % 60)
end

local function seatTimeText(s)
  if s.code == 0xFFFF then return "DNF" end
  if s.code == 0xFFFE then return "DQ" end
  if s.code == 0xFFFD then return "DNS" end
  if s.name == "---" then return "OPEN" end
  if st.phase == 1 and s.code == 0 then return s.ready and "READY" or "WAIT" end
  if s.code == 0 then return "--" end
  local t = string.format("%.2fs", s.code / 100.0)
  if s.fin then return "FIN " .. t end
  return t
end

-- ===================== MONO DRAW PRIMITIVES =====================
-- Registers a focusable item; L/pos mark rows of a vertically scrolling list.
local function addItem(fn, L, pos)
  local idx = #buttons + 1
  buttons[idx] = { action = fn, L = L, pos = pos }
  return focusIdx == idx
end

local function drawChevron(x, cy)
  lcd.drawLine(x, cy - 2, x + 2, cy, SOLID, 0)
  lcd.drawLine(x + 2, cy, x, cy + 2, SOLID, 0)
end

local function drawModalPtr(x, cy)
  lcd.drawLine(x, cy - 1, x, cy + 1, SOLID, 0)
  lcd.drawPoint(x + 1, cy)
end

local function drawWifiIcons(rightX, y, connected, connecting, secured, inv)
  local x = rightX
  local lf = inv and (ERASE or 0) or 0
  local rf = inv and (ERASE or 0) or SOLID
  if secured then
    local lx = x - 5
    lcd.drawLine(lx + 1, y + 1, lx + 3, y + 1, SOLID, lf)
    lcd.drawPoint(lx + 1, y + 2, lf)
    lcd.drawPoint(lx + 3, y + 2, lf)
    lcd.drawFilledRectangle(lx, y + 3, 5, 4, rf)
    x = lx - 3
  end
  if connected then
    local cx = x - 5
    lcd.drawLine(cx, y + 4, cx + 1, y + 5, SOLID, lf)
    lcd.drawLine(cx + 1, y + 5, cx + 4, y + 2, SOLID, lf)
  elseif connecting then
    lcd.drawText(x, y + 1, "..", SML + RIGHT + (inv and INVERS or 0))
  end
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

local function drawRow(y, txt, rtxt, foc, h, rw)
  local w = rw or LCD_W
  if foc then lcd.drawFilledRectangle(0, y, w, h or 9, SOLID) end
  local rFl = SML + (foc and INVERS or 0)
  lcd.drawText(2, y + 1, txt, rFl)
  if rtxt then lcd.drawText(w < LCD_W and (w - 2) or 125, y + 1, rtxt, rFl + RIGHT) end
end

local function drawScrollbar(y, h, L)
  if L.n <= L.vis then return end
  lcd.drawLine(127, y, 127, y + h - 1, DOT, 0)
  local th = math.max(4, math.floor(h * L.vis / L.n))
  local ty = y + math.floor((h - th) * L.sc / math.max(1, L.n - L.vis))
  lcd.drawFilledRectangle(126, ty, 2, th, SOLID)
end

local function softkey(x, w, lbl, fn)
  local cx = x + math.floor(w / 2)
  if fn then
    local act = addItem(fn)
    if act then lcd.drawFilledRectangle(x, 53, w, 11, SOLID) else lcd.drawRectangle(x, 53, w, 11, SOLID) end
    lcd.drawText(cx, 55, lbl, SML + CENTER + (act and INVERS or 0))
  else
    lcd.drawLine(x, 53, x + w - 1, 53, DOT, 0)
    lcd.drawLine(x, 63, x + w - 1, 63, DOT, 0)
    lcd.drawLine(x, 53, x, 63, DOT, 0)
    lcd.drawLine(x + w - 1, 53, x + w - 1, 63, DOT, 0)
    lcd.drawText(cx, 55, lbl, SML + CENTER)
  end
end

-- Bottom softkey row (1..3 keys), widths proportional to label length. fn=nil draws a disabled key.
local function drawSoftkeys(l1, f1, l2, f2, l3, f3)
  local c1 = #l1 + 2
  local c2 = l2 and (#l2 + 2) or 0
  local c3 = l3 and (#l3 + 2) or 0
  local gaps = l3 and 2 or (l2 and 1 or 0)
  local avail = LCD_W - gaps * 2
  local tot = c1 + c2 + c3
  if not l2 then softkey(0, LCD_W, l1, f1); return end
  local w1 = math.floor(avail * c1 / tot)
  softkey(0, w1, l1, f1)
  if not l3 then softkey(w1 + 2, LCD_W - w1 - 2, l2, f2); return end
  local w2 = math.floor(avail * c2 / tot)
  softkey(w1 + 2, w2, l2, f2)
  softkey(w1 + w2 + 4, LCD_W - (w1 + w2 + 4), l3, f3)
end

local function drawHeaderBar(title, rightLbl, rightFn)
  lcd.drawFilledRectangle(0, 0, LCD_W, 9, SOLID)
  lcd.drawText(2, 1, title, SML + INVERS)
  if rightLbl then
    if rightFn then
      local foc = addItem(rightFn)
      if foc then
        local w = #rightLbl * 5 + 3
        lcd.drawFilledRectangle(LCD_W - w - 1, 0, w + 1, 9, ERASE)
        lcd.drawText(LCD_W - 3, 1, rightLbl, SML + RIGHT)
      else
        lcd.drawText(LCD_W - 3, 1, "[" .. rightLbl .. "]", SML + RIGHT + INVERS)
      end
    else
      lcd.drawText(LCD_W - 2, 1, rightLbl, SML + RIGHT + INVERS)
    end
  end
end

local function drawStatusIcon(x, y, row, inv)
  local lf = inv and (ERASE or 0) or 0
  local rf = inv and (ERASE or 0) or SOLID
  if row.active then
    lcd.drawLine(x, y, x, y + 4, SOLID, lf)
    lcd.drawLine(x + 1, y, x + 1, y + 4, SOLID, lf)
    lcd.drawLine(x + 2, y + 1, x + 2, y + 3, SOLID, lf)
    lcd.drawLine(x + 3, y + 2, x + 3, y + 2, SOLID, lf)
  elseif row.paused then
    lcd.drawFilledRectangle(x, y, 2, 5, rf)
    lcd.drawFilledRectangle(x + 3, y, 2, 5, rf)
  elseif row.done then
    lcd.drawLine(x, y + 2, x + 1, y + 4, SOLID, lf)
    lcd.drawLine(x + 2, y + 3, x + 4, y + 1, SOLID, lf)
  end
end

local function drawLandingMenu()
  drawHeaderBar("RACE DIRECTOR", clipStr(st.label, 8))
  local htBadge = (htL.n or 0) > 0 and (tostring(st.heatIdx or 0) .. "/" .. tostring(htL.n)) or "NONE"
  local profBadge = (wiz.mySlot > 0 and wiz.myName ~= "") and clipStr(wiz.myName, 7) or "DIR"
  local rosBadge = (st.rosterCheckedIn and st.rosterCheckedIn > 0) and (tostring(st.rosterCheckedIn) .. " IN") or "ROSTER"
  local rows = {
    { "Track",    "MIN " .. tostring(st.minLapSec or 4) .. "s", function() navTo(7) end },
    { "Pilots",   rosBadge,                                      function() navTo(5) end },
  }
  if st.isOpenQual then
    local qBadge = (st.queueQueued and st.queueQueued > 0) and (tostring(st.queueQueued) .. " Q") or "QUEUE"
    rows[#rows + 1] = { "Queue", qBadge, function() navTo(6) end }
  end
  local runIcon = nil
  local runTxt = PHASE_NAMES[st.phase] or "IDLE"
  if st.phase == 7 then
    runTxt = "E-STOP"
  elseif st.phase == 4 or (st.raceLife or 1) == 2 then
    runIcon = { paused = true }
  elseif st.phase == 2 or st.phase == 3 then
    runIcon = { active = true }
  elseif st.phase == 1 then
    runIcon = { done = true }
  end
  rows[#rows + 1] = { "Run", runTxt, function() navTo(1) end, nil, runIcon }
  rows[#rows + 1] = { "Schedule",  htBadge,                         function() navTo(3) end }
  rows[#rows + 1] = { "Review",    "HEATS",                         function() st.reviewHeatIdx = nil; st.reviewRssiOpen = false; navTo(2) end }
  rows[#rows + 1] = { "Standings", (st.statTotal and st.statTotal > 0) and (tostring(st.statTotal) .. " PIL") or "RANKS", function() st.statScroll = 0; navTo(11) end }
  rows[#rows + 1] = { "Signals",   "LIVE RF", function()
      if not st.sigMod then
        local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua", "btx")
        if fn then st.sigMod = fn() end
      end
      if st.sigMod then
        if not st.sig then st.sig = st.sigMod.newState() else st.sigMod.resetBuffers(st.sig) end
        st.sig.scope = 1
      end
      navTo(8)
    end }
  rows[#rows + 1] = { "Profile",  profBadge,                       function() navTo(4) end }
  loadDirSwitches()
  local swRaw = (dirSwCache ~= "OFF") and dirSwCache or ((dirEstopCache ~= "OFF") and dirEstopCache or nil)
  rows[#rows + 1] = { "Settings", "SW",                            function() dirSwEdit = nil; navTo(10) end, swRaw }
  if unifiedMode then
    rows[#rows + 1] = { "Pilot View", "PILOT", function() switchViewReq = "SWITCH_TO_PILOT" end }
  end
  local vis = 5
  local nRows = #rows
  if not st.menuL then st.menuL = { sc = 0, vis = vis, n = nRows } end
  st.menuL.vis = vis
  st.menuL.n = nRows
  local maxSc = math.max(0, nRows - vis)
  if st.menuL.sc > maxSc then st.menuL.sc = maxSc end
  local sc = st.menuL.sc
  st.menuScroll = sc
  local rw = (nRows > vis) and (LCD_W - 4) or LCD_W
  for i = 1, math.min(vis, nRows - sc) do
    local idx = sc + i
    local ry = 12 + (i - 1) * 10
    local foc = addItem(rows[idx][3], st.menuL, i)
    if foc then drawChevron(2, ry + 4) end
    lcd.drawText(8, ry + 1, rows[idx][1], SML)
    local swSpec = rows[idx][4]
    local stIcon = rows[idx][5]
    if swSpec then
      local swN, swP = splitDirSwitchMono(swSpec)
      if swP then
        local gx = rw - 8
        lcd.drawText(gx - 1, ry + 1, swN, SML + RIGHT)
        drawDirSwitchArrowMono(gx, ry + 1, swP, false)
      else
        lcd.drawText(rw - 3, ry + 1, swN, SML + RIGHT)
      end
    elseif stIcon then
      drawStatusIcon(rw - 8, ry + 2, stIcon)
    else
      lcd.drawText(rw - 3, ry + 1, rows[idx][2], SML + RIGHT)
    end
  end
  if nRows > vis then
    local th = math.max(8, math.floor(48 * vis / nRows))
    local ty = 12 + math.floor((48 - th) * sc / math.max(1, maxSc))
    lcd.drawFilledRectangle(LCD_W - 2, ty, 2, th, SOLID)
  end
end

local function drawPageHeader()
  if tab == 1 then
    local lbl = (st.label and st.label ~= "") and clipStr(st.label, 7) or ("H" .. tostring(st.heatIdx or 1))
    local base = st.clockAnchorSec or st.clockSec or 0
    local sec = base
    if bit32.btest(st.flags or 0, 0x02) and st.clockAnchorTick then
      local el = math.max(0, (getTime() - st.clockAnchorTick) / 100.0)
      sec = bit32.btest(st.flags or 0, 0x04) and math.max(0, base - el) or (base + el)
    end
    local t10 = math.floor(math.max(0, sec) * 10 + 0.0001)
    local wh = math.floor(t10 / 10)
    local clkTxt = string.format("%02d:%02d.%d", math.floor(wh / 60), wh % 60, t10 % 10)
    drawHeaderBar("RUN (" .. lbl .. ")", clkTxt)
  elseif tab == 2 then
    if st.reviewHeatIdx == nil then
      drawHeaderBar("REVIEW", "HEATS")
    else
      local hObj = st.heatCache and st.heatCache[st.reviewHeatIdx]
      local hLbl = (st.reviewSummary and st.reviewSummary.label and st.reviewSummary.label ~= "" and st.reviewSummary.label)
        or (hObj and hObj.lbl) or ("H" .. tostring(st.reviewHeatIdx + 1))
      local isConf = (st.rssi and st.rssi.confirmed == true)
      if st.reviewRssiOpen then
        local rsSeat = st.reviewSummary and st.reviewSummary.seats and st.reviewSummary.seats[marshalSeat]
        local pNm = (rsSeat and rsSeat.name and rsSeat.name ~= "---" and rsSeat.name ~= "") and rsSeat.name
          or (st.seats[marshalSeat] and st.seats[marshalSeat].name) or hLbl
        drawHeaderBar("RSSI " .. clipStr(pNm, 8), isConf and "CONF" or "REV")
      else
        drawHeaderBar("REV " .. clipStr(hLbl, 7), isConf and "CONF" or "REV")
      end
    end
  elseif tab == 11 then
    drawHeaderBar("STANDINGS", (st.statTotal and st.statTotal > 0) and (tostring(st.statTotal) .. " PIL") or "--")
  elseif tab == 10 then
    drawHeaderBar("SETTINGS", dirSwEdit and "FLIP SW" or "SW")
  elseif tab == 6 then
    local Q_B = { [0] = "ALL", [1] = "Q", [2] = "FLY", [3] = "AWY" }
    drawHeaderBar("QUEUE", Q_B[st.queueScope or 0] or "ALL")
  elseif tab == 7 then
    local tSub = st.trackSubTab or 1
    if tSub == 2 then
      local scLbl = "ALL"
      if (st.trackRuleScope or 0) > 0 then
        for _, tm in ipairs(st.trackTimers or {}) do
          if tm.tid == st.trackRuleScope then scLbl = tm.label; break end
        end
      end
      drawHeaderBar("TRACK RULES", scLbl)
    else
      local onC = 0
      for _, tm in ipairs(st.trackTimers or {}) do if tm.onTrack then onC = onC + 1 end end
      drawHeaderBar("TRACK GATES", string.format("%d/%d", onC, #(st.trackTimers or {})))
    end
  elseif tab == 5 then
    local SCOPE_B = { [0] = "ALL", [1] = "IN", [2] = "FREE", [3] = "OUT" }
    drawHeaderBar("PILOTS", SCOPE_B[st.rosterScope or 0] or "ALL")
  elseif heatDetailIdx ~= nil then
    local h = st.heatCache[heatDetailIdx]
    local idx1 = heatDetailIdx + 1
    local isSel = (idx1 == st.heatIdx)
    local stCode = h and h.stCode or (isSel and 2 or 1)
    local lbl = h and h.lbl or ("H" .. tostring(idx1))
    local tag = (stCode == 3 and "LIVE") or (stCode == 4 and "REVIEW") or (stCode == 5 and "DONE")
      or (stCode == 6 and "WAIT") or (isSel and "STAGE" or "READY")
    drawHeaderBar(clipStr(lbl, 14), tag)
  else
    drawHeaderBar("SCHEDULE", (htL.n or 0) > 0 and (tostring(st.heatIdx or 0) .. "/" .. tostring(htL.n)) or "NONE")
  end
end

local function drawToast(now)
  if now < toastUntil and toastMsg ~= "" then
    lcd.drawFilledRectangle(0, 0, LCD_W, 9, SOLID)
    local pre, swP = string.match(toastMsg, "^(.-%s+S[A-H])%s+(%u+)$")
    if pre and (swP == "UP" or swP == "MID" or swP == "DN") then
      local cPre = clipStr(pre, 20)
      lcd.drawText(2, 1, cPre, SML + INVERS)
      drawDirSwitchArrowMono(2 + #cPre * 6, 1, swP, true)
    else
      lcd.drawText(2, 1, clipStr(toastMsg, 22), SML + INVERS)
    end
  end
end

local function drawFramedBox(mx, my, mw, mh)
  lcd.drawFilledRectangle(mx, my, mw, mh, ERASE)
  lcd.drawRectangle(mx, my, mw, mh, SOLID)
  lcd.drawFilledRectangle(mx + mw, my + 2, 2, mh, SOLID)
  lcd.drawFilledRectangle(mx + 2, my + mh, mw, 2, SOLID)
  lcd.drawFilledRectangle(mx + 1, my + 1, mw - 2, 9, SOLID)
end

local function drawMenuModal()
  if not modal then return end
  local mx, my, mw, mh = 7, 10, LCD_W - 16, 48
  drawFramedBox(mx, my, mw, mh)
  lcd.drawText(mx + 3, my + 1, modal.title, SML + INVERS)
  local vis = 4
  if modal.sel <= modal.scroll then modal.scroll = modal.sel - 1 end
  if modal.sel > modal.scroll + vis then modal.scroll = modal.sel - vis end
  for r = 1, vis do
    local idx = modal.scroll + r
    local it = modal.items[idx]
    if it then
      local ry = my + 10 + (r - 1) * 9
      local act = (idx == modal.sel)
      if act then drawModalPtr(mx + 3, ry + 4) end
      lcd.drawText(mx + 7, ry + 1, it.lbl, SML)
    end
  end
  if #modal.items > vis then
    local sx = mx + mw - 3
    lcd.drawLine(sx, my + 11, sx, my + 44, DOT, 0)
    local th = math.max(4, math.floor(34 * vis / #modal.items))
    local ty = my + 11 + math.floor((34 - th) * modal.scroll / math.max(1, #modal.items - vis))
    lcd.drawFilledRectangle(sx - 1, ty, 2, th, SOLID)
  end
end

local function overlayBtn(x, y, w, lbl, fn)
  local act = addItem(fn)
  if act then lcd.drawFilledRectangle(x, y, w, 11, SOLID) else lcd.drawRectangle(x, y, w, 11, SOLID) end
  lcd.drawText(x + math.floor(w / 2), y + 2, lbl, SML + CENTER + (act and INVERS or 0))
end

-- Plain notice/error modal (title, message, DISMISS) and the CONNECTION LOST overlay.
local function drawOverlay(now)
  local offline = isOfflineOverlayActive(now)
  if not offline and not errModal and not unpairConfirm then return end
  buttons = {}
  local mx, my, mw, mh = 4, 5, LCD_W - 10, 52
  drawFramedBox(mx, my, mw, mh)
  if offline then
    local authReq = bit32.btest(bpFlags, 0x10)
    if focusIdx < 1 or focusIdx > 3 then focusIdx = 1 end
    lcd.drawText(mx + 3, my + 1, authReq and "LOGIN REQUIRED" or "CONNECTION LOST", SML + INVERS)
    local d1 = authReq and "Server needs login"
      or ((bpWifiState == 1 and bpIp ~= "0.0.0.0") and ("No server (IP " .. bpIp .. ")")
      or (bpWifiState == 3 and "Wi-Fi password failed" or "Wi-Fi not connected"))
    lcd.drawText(mx + 4, my + 13, clipStr(d1, 18), SML)
    lcd.drawText(mx + 4, my + 22, "Wi-Fi, IP or retry", SML)
    local bw = math.floor((mw - 16) / 3)
    overlayBtn(mx + 4, my + 37, bw, "WI-FI", function() openWifiManager(true) end)
    overlayBtn(mx + 8 + bw, my + 37, bw, authReq and "LOGIN" or "IP", function()
      hasEverConnected = false
      openKeyboard(authReq and "server_auth" or "server_ip", authReq and "" or bpServerIp)
    end)
    local retrying = now < (wifiMgr.retryUntilTick or 0)
    overlayBtn(mx + 12 + bw * 2, my + 37, bw, retrying and "..." or "RETRY", function()
      wifiMgr.retryUntilTick = getTime() + 240
      lastPollTick = 0
      uiDirty = true
    end)
  elseif unpairConfirm then
    if focusIdx < 1 or focusIdx > 2 then focusIdx = 1 end
    lcd.drawText(mx + 3, my + 1, "UNPAIR RADIO?", SML + INVERS)
    lcd.drawText(mx + 4, my + 13, "Remove bind from", SML)
    lcd.drawText(mx + 4, my + 22, "SlapRF profile?", SML)
    local bw = math.floor((mw - 12) / 2)
    overlayBtn(mx + 4, my + 37, bw, "CANCEL", function() unpairConfirm = false; focusIdx = 0 end)
    overlayBtn(mx + 8 + bw, my + 37, bw, "UNPAIR", function()
      unpairConfirm = false
      wiz.mySlot = 0; wiz.myName = ""; wiz.myCh = "--"; wiz.rowCache = {}
      sendCmd(K.CMD_PILOT_UNBIND, 1, 0, "Unpaired Radio", true)
      tab = 0
      openWizard(1, true)
    end)
  else
    focusIdx = 1
    lcd.drawText(mx + 3, my + 1, errModal.title, SML + INVERS)
    local lines = wrapLines(errModal.msg, 18)
    for i = 1, #lines do
      lcd.drawText(mx + 4, my + 4 + i * 8, lines[i], SML)
    end
    overlayBtn(mx + 4, my + 39, mw - 8, "DISMISS", function() errModal = nil; focusIdx = 0; uiDirty = true end)
  end
end

-- ===================== SCREENS =====================
local KB_TITLES = {
  wifi_ssid = "HIDDEN SSID", server_ip = "SERVER IP/HOST", server_auth = "SERVER LOGIN",
  new_race_de = "NEW CLUB BRACKET", new_race_oq = "NEW OPEN QUAL", filter = "SEARCH OR ADD PILOT", roster_filter = "FILTER PILOTS", callsign = "ADD PILOT",
}

local function kbMaxLen()
  local isPass = (kbMode == "wifi_pass" or kbMode == "wifi_manual_pass")
  return (kbMode == "callsign" and 14) or ((kbMode == "filter" or kbMode == "roster_filter") and 16) or (isPass and 48)
    or ((kbMode == "new_race_oq" or kbMode == "new_race_de") and 24) or 36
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
    focusIdx = 0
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

local function drawKeyboardScreen()
  local isPass = (kbMode == "wifi_pass" or kbMode == "wifi_manual_pass")
  local maxLen = kbMaxLen()
  local hdr = isPass and ("PW:" .. clipStr(wifiMgr.selSsid, 12)) or (KB_TITLES[kbMode] or "INPUT")
  local modeLbl = KB_MODES[kbLayer].lbl
  lcd.drawFilledRectangle(0, 0, LCD_W, 9, SOLID)
  lcd.drawText(2, 1, hdr, SML + INVERS)
  lcd.drawText(LCD_W - 2, 1, modeLbl, SML + INVERS + RIGHT)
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
      lcd.drawText(cx, 16, ch, SML + INVERS)
      if blinkOn then
        lcd.drawLine(cx, 26, cx + 4, 26, SOLID, 0)
        lcd.drawLine(cx, 27, cx + 4, 27, SOLID, 0)
      end
    else
      if ch ~= " " then lcd.drawText(cx, 16, ch, SML) end
      if pos == kbCursor and (not fField or blinkOn) then
        lcd.drawLine(cx, 25, cx + 4, 25, SOLID, 0)
        lcd.drawLine(cx, 26, cx + 4, 26, SOLID, 0)
      end
    end
  end
  local hint = kbEditing and "WHEEL:CHAR  ENT:OK" or (fField and "WHEEL:MOVE  ENT:EDIT" or "WHEEL:NAV  ENT:PRESS")
  lcd.drawText(3, 37, hint, SML)
  local okLbl = (kbMode == "wifi_ssid" and "NEXT") or (isPass and "JOIN") or ((kbMode == "filter" or kbMode == "roster_filter") and "APPLY")
    or ((kbMode == "callsign" or kbMode == "new_race_oq" or kbMode == "new_race_de") and "CREATE") or "SAVE"
  drawSoftkeys(modeLbl, function() kbLayer = (kbLayer % 3) + 1 end,
    "DEL", function()
      wifiMgr.awaitingPass = false
      if #kbText > 0 then
        local delPos = (kbCursor <= #kbText) and kbCursor or #kbText
        kbText = (delPos > 1 and string.sub(kbText, 1, delPos - 1) or "") .. string.sub(kbText, delPos + 1)
        kbCursor = math.max(1, math.min(#kbText + 1, delPos))
      else
        kbMode = nil; kbEditing = false; focusIdx = 0
      end
    end,
    okLbl, submitKeyboardInput)
end

local function drawWifiManagerScreen(now)
  if kbMode then drawKeyboardScreen(); return end
  if wifiMgr.joinPhase > 0 then
    local isConn = (wifiMgr.joinPhase == 2)
    local netName = (bpSsid ~= "" and isConn) and bpSsid or (wifiMgr.joinSsid ~= "" and wifiMgr.joinSsid or wifiMgr.selSsid)
    drawHeaderBar(isConn and "WI-FI CONNECTED" or "JOINING WI-FI")
    lcd.drawText(4, 14, clipStr(netName, 22), SML)
    if isConn then
      lcd.drawText(4, 25, "IP " .. ((bpIp ~= "" and bpIp ~= "0.0.0.0") and bpIp or "DHCP"), SML)
      lcd.drawText(4, 36, wifiMgr.serverKnown and "SlapRF Server Found" or "Locating SlapRF...", SML)
      drawSoftkeys("CONTINUE", function()
        wifiMgr.open = false; wifiMgr.autoClose = false; wifiMgr.joinPhase = 0; focusIdx = 0; lastPollTick = 0
      end)
    else
      lcd.drawText(4, 28, "Connecting" .. string.rep(".", math.floor(now / 25) % 4), SML)
      drawSoftkeys("CANCEL", function() wifiMgr.joinPhase = 0; wifiMgr.autoClose = false; lastPollTick = 0 end)
    end
    return
  end
  drawHeaderBar(wifiMgr.savedView and "SAVED WI-FI" or "JOIN WI-FI", wifiMgr.savedView and tostring(wfL.n) or "1/3")
  clampList(wfL)
  if wfL.n == 0 and listActive == "wifi" then listActive = nil end
  local inWifi = (wfL.n > 0) and (listActive == "wifi")
  local boxFoc = false
  if wfL.n > 0 and not inWifi then
    local idx = #buttons + 1
    if listRefocus == "wifi" then listRefocus = nil; focusIdx = idx end
    boxFoc = addItem(function() listActive = "wifi"; listEnterFocus = true end)
    defFocus = #buttons
  elseif listRefocus == "wifi" then
    listRefocus = nil
  end
  for r = 1, wfL.vis do
    local abs = wfL.sc + r - 1
    local y = 11 + (r - 1) * 10
    if abs < wfL.n then
      local w = wifiMgr.cache[abs]
      if inWifi and listEnterFocus and r == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
      local foc = false
      if inWifi then
        foc = addItem(function()
          if not w then return end
          if wifiMgr.savedView then
            local mItems = {
              { lbl = w.connected and "CONTINUE" or "JOIN", fn = function() selectWifiRow(abs, w, false) end },
            }
            if w.secured then
              mItems[#mItems + 1] = { lbl = "EDIT PASS", fn = function() selectWifiRow(abs, w, true) end }
            end
            mItems[#mItems + 1] = { lbl = "FORGET", fn = function()
              sendBpCmd(K.CMD_BP_WIFI_FORGET, abs, 0, "Forgot " .. clipStr(w.ssid, 12))
              wifiMgr.cache = {}
            end }
            modal = { title = clipStr(w.ssid, 18), sel = 1, scroll = 0, items = mItems }
          else
            selectWifiRow(abs, w, false)
          end
        end, wfL, r)
        buttons[#buttons].lst = "wifi"
      end
      local rwWf = (wfL.n > wfL.vis) and (LCD_W - 4) or LCD_W
      if w then
        drawRow(y, clipStr(w.ssid, 17), nil, foc, 9, rwWf)
        drawWifiIcons(rwWf - 2, y, w.connected, w.connecting, w.secured, foc)
      else
        drawRow(y, "Loading...", nil, foc, 9, rwWf)
      end
    elseif r == 1 then
      lcd.drawText(2, y + 1, wifiMgr.scanning and "Scanning 2.4GHz..." or (wifiMgr.savedView and "No saved networks" or "No networks - SCAN"), SML)
    end
  end
  if boxFoc then
    lcd.drawRectangle(0, 11, 125, math.min(wfL.vis, wfL.n) * 10, SOLID)
  end
  drawScrollbar(11, 40, wfL)
  if bpWifiState == 3 then
    lcd.drawText(2, 46, "Auth failed - retype PW", SML)
  end
  drawSoftkeys("SCAN", function()
      wifiMgr.cache = {}; wfL.sc = 0; wfL.n = 0; wifiMgr.scanning = true; listActive = nil; focusIdx = 0
      sendBpCmd(K.CMD_BP_WIFI_SCAN, 0, 0, "Scanning...")
    end,
    "+SSID", function() openKeyboard("wifi_ssid", "") end,
    wifiMgr.savedView and "ALL" or "SAVED", function()
      local toSaved = not wifiMgr.savedView
      wifiMgr.cache = {}; wfL.sc = 0; listActive = nil; focusIdx = 0
      sendBpCmd(K.CMD_BP_WIFI_SCAN, toSaved and 1 or 0, 0, nil)
    end)
end

local function drawSplashScreen(now)
  lcd.clear()
  lcd.drawRectangle(2, 2, LCD_W - 4, LCD_H - 4, SOLID)
  lcd.drawText(math.floor(LCD_W / 2), 10, "SLAPRF", BOLD + CENTER)
  lcd.drawText(math.floor(LCD_W / 2), 25, "RACE - DIRECTOR", SML + CENTER)
  local bw, bx = LCD_W - 28, 14
  lcd.drawRectangle(bx, 41, bw, 7, SOLID)
  local fillW = math.max(4, math.min(bw - 4, math.floor((bw - 4) * math.max(0, now - bootTick) / SPLASH_TICKS)))
  lcd.drawFilledRectangle(bx + 2, 43, fillW, 3, SOLID)
end

local function drawDiscoveryScreen(now)
  local authReq = bit32.btest(bpFlags, 0x10)
  drawHeaderBar(authReq and "LOGIN REQUIRED" or "CONNECTING...")
  local bpOk = (lastBpTick > 0) and ((now - lastBpTick) < 500)
  lcd.drawText(2, 13, "1.Backpack: " .. (bpOk and "OK" or "WAIT"), SML)
  local wLine = (bpWifiState == 1 and bpIp ~= "0.0.0.0") and clipStr(bpSsid ~= "" and bpSsid or bpIp, 14)
    or (bpWifiState == 3 and "AUTH ERR" or "NOT JOINED")
  lcd.drawText(2, 24, "2.Wi-Fi: " .. wLine, SML)
  lcd.drawText(2, 35, "3.Server: " .. (authReq and "HTTP 401" or (bpServerIp ~= "" and clipStr(bpServerIp, 15) or "searching")), SML)
  drawSoftkeys("WI-FI", function() openWifiManager(true) end,
    "IP", function() openKeyboard("server_ip", bpServerIp) end,
    authReq and "LOGIN" or "RETRY", function()
      if authReq then openKeyboard("server_auth", "") else lastPollTick = 0 end
    end)
end

local function drawEventsStep()
  drawHeaderBar("RACES", wiz.fromMenu and nil or "3/3")
  clampList(evL)
  local rw = (evL.n > evL.vis) and (LCD_W - 4) or LCD_W
  for r = 1, evL.vis do
    local abs = evL.sc + r - 1
    local y = 11 + (r - 1) * 10
    if abs < evL.n then
      local row = wiz.rowCache[abs]
      local foc = addItem(function() pickRaceRow(row) end, evL, r)
      if r == 1 then defFocus = #buttons end
      if row then
        drawRow(y, clipStr(row.name, 19), nil, foc, 9, rw)
        drawStatusIcon(rw - 7, y + 2, row, foc)
      else
        drawRow(y, "Loading...", nil, foc, 9, rw)
      end
    elseif r == 1 then
      lcd.drawText(2, y + 6, "No races assigned", SML)
      lcd.drawText(2, y + 16, "Set Director in app", SML)
    end
  end
  drawScrollbar(11, 50, evL)
end

local function drawPilotStep()
  if wiz.pickingPilot and wiz.mySlot > 0 then
    drawHeaderBar("FIND / ADD PILOT", nil)
  else
    drawHeaderBar("PILOT PROFILE", "2/3")
  end
  if wiz.mySlot > 0 and wiz.myName ~= "" and not wiz.pickingPilot then
    local cx = math.floor(LCD_W / 2)
    lcd.drawRectangle(2, 13, LCD_W - 4, 34, SOLID)
    lcd.drawText(cx, 20, clipStr(wiz.myName, 16), BOLD + CENTER)
    lcd.drawText(cx, 32, "ELRS radio paired", SML + CENTER)
    defFocus = #buttons + 1
    drawSoftkeys("CONTINUE", function()
      wiz.flyingDir = true
      wiz.rowCache = {}
      wizStep = 2
      focusIdx = 0
      lastPollTick = 0
    end, "NOT ME", function()
      wiz.pickingPilot = true; plL.sc = 0; wiz.claimCache = {}; focusIdx = 0; lastPollTick = 0
    end)
    return
  end
  local flt = wiz.claimFilter or ""
  overlayBtn(0, 11, 52, flt ~= "" and ("S:" .. clipStr(flt, 6)) or "SEARCH", function() openKeyboard("filter", flt) end)
  overlayBtn(54, 11, LCD_W - 54, "+ ADD PILOT", function() openKeyboard("callsign", flt) end)
  plL.vis = 4
  plL.n = wiz.claimTotal or 0
  clampList(plL)
  if plL.n == 0 then
    if listActive == "claim" then listActive = nil end
    lcd.drawText(2, 34, flt ~= "" and ('No match "' .. clipStr(flt, 10) .. '"') or "No pilots - ADD PILOT", SML)
    return
  end
  local vis = math.min(plL.vis, plL.n - plL.sc)
  local rw = (plL.n > plL.vis) and (LCD_W - 4) or LCD_W
  local inClaim = (listActive == "claim")
  local boxFoc = false
  if not inClaim then
    local idx = #buttons + 1
    if listRefocus == "claim" then listRefocus = nil; focusIdx = idx end
    defFocus = idx
    boxFoc = addItem(function() listActive = "claim"; listEnterFocus = true end)
  elseif listRefocus == "claim" then
    listRefocus = nil
  end
  for r = 1, vis do
    local absIdx = plL.sc + r - 1
    local c = wiz.claimCache[absIdx]
    local y = 24 + (r - 1) * 10
    if inClaim and listEnterFocus and r == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
    local foc = false
    if inClaim then
      foc = addItem(function() if c then listActive = nil; selectFlyingDirectorPilot(c) end end, plL, r)
      buttons[#buttons].lst = "claim"
    end
    drawRow(y, c and clipStr(c.name, 20) or "Loading...", nil, foc, 9, rw)
  end
  if boxFoc then
    lcd.drawRectangle(0, 24, rw, vis * 10, SOLID)
  end
  drawScrollbar(24, 39, plL)
end

local function openRunPilotModal(seatIdx)
  local s = st.seats[seatIdx]
  if not s or not s.name or s.name == "---" or s.name == "" then return end
  local nm = clipStr(s.name, 10)
  local items = {
    { lbl = "Buzz", fn = function()
      sendCmd(K.CMD_RACE_ALERT_VTX, 0, 0, "Buzzed " .. nm, false)
    end },
  }
  if st.phase ~= 0 and st.phase ~= 1 then
    items[#items + 1] = { lbl = "RSSI", fn = function()
      local hi = math.max(0, (st.heatIdx or 1) - 1)
      st.reviewHeatIdx = hi
      st.reviewRssiOpen = true
      st.rssiReturnTab = 1
      marshalSeat = seatIdx
      marshalZoom = 0
      selPeakOrd = -1
      addLapMode = false
      st.rssi.confirmed = (st.phase == 6)
      if not st.reviewSummary then st.reviewSummary = { label = "", targetLaps = 3, confirmed = false, seats = { {}, {}, {}, {} } } end
      st.reviewSummary.confirmed = (st.phase == 6)
      st.reviewSummary.label = (st.label and st.label ~= "" and st.label ~= "---") and st.label or ("H" .. tostring(hi + 1))
      sendCmd(K.CMD_RACE_REVIEW_ACT, hi + 1, 0, "", true)
      navTo(2)
    end }
  end
  items[#items + 1] = { lbl = (s.fin and s.code < 0xFFFD) and "FIN [ON]" or "FIN", fn = function()
    sendCmd(K.CMD_RACE_MARSHAL, seatIdx, 7, "FIN " .. nm, false)
  end }
  items[#items + 1] = { lbl = (s.code == 0xFFFF) and "DNF [ON]" or "DNF", fn = function()
    sendCmd(K.CMD_RACE_MARSHAL, seatIdx, 1, "DNF " .. nm, false)
  end }
  items[#items + 1] = { lbl = (s.code == 0xFFFE) and "DQ  [ON]" or "DQ", fn = function()
    sendCmd(K.CMD_RACE_MARSHAL, seatIdx, 3, "DQ " .. nm, false)
  end }
  items[#items + 1] = { lbl = (s.code == 0xFFFD) and "DNS [ON]" or "DNS", fn = function()
    sendCmd(K.CMD_RACE_MARSHAL, seatIdx, 2, "DNS " .. nm, false)
  end }
  modal = {
    title = s.ch .. " " .. nm,
    sel = 1, scroll = 0,
    items = items,
  }
end

local function openRaceLifecycleModal()
  local life = st.raceLife or 0
  local items = {
    { lbl = (life == 0 and "* " or "  ") .. "Active",    fn = function() st.raceLife = 0; sendCmd(K.CMD_RACE_LIFECYCLE, 1, 0, "Race Active", false) end },
    { lbl = (life == 1 and "* " or "  ") .. "Paused",    fn = function() st.raceLife = 1; sendCmd(K.CMD_RACE_LIFECYCLE, 2, 0, "Race Paused", false) end },
    { lbl = (life == 2 and "* " or "  ") .. "Emergency", fn = function() st.raceLife = 2; sendCmd(K.CMD_RACE_LIFECYCLE, 3, 0, "EMERGENCY STOP!", true) end },
    { lbl = (life == 3) and "  Reopen Race" or "  End Race", fn = function()
      local arg = (life == 3) and 1 or 4
      sendCmd(K.CMD_RACE_LIFECYCLE, arg, 0, (life == 3) and "Race Reopened" or "Race Completed", false)
    end },
  }
  if st.isOpenQual and life == 0 then
    items[#items + 1] = { lbl = "  End Qualifier", fn = function() sendCmd(K.CMD_RACE_LIFECYCLE, 5, 0, "Qualifier Ended", false) end }
  end
  modal = { title = "RACE STATUS", sel = math.min(3, life + 1), scroll = 0, items = items }
end

local function drawRunTab()
  local inRun = (listActive == "runPilots")
  local boxFoc = false
  if not inRun then
    local idx = #buttons + 1
    if listRefocus == "runPilots" then listRefocus = nil; focusIdx = idx end
    boxFoc = addItem(function() listActive = "runPilots"; listEnterFocus = true end)
  elseif listRefocus == "runPilots" then
    listRefocus = nil
  end
  for i = 1, 4 do
    local s = st.seats[i]
    local y = 12 + (i - 1) * 10
    local seatIdx = i
    if inRun and listEnterFocus and i == 1 then listEnterFocus = false; focusIdx = #buttons + 1 end
    local foc = false
    if inRun then
      foc = addItem(function() openRunPilotModal(seatIdx) end)
      buttons[#buttons].lst = "runPilots"
    end
    if foc then lcd.drawFilledRectangle(0, y, LCD_W, 9, SOLID) end
    local rFl = SML + (foc and INVERS or 0)
    local posVal = (s.name and s.name ~= "---" and s.name ~= "" and (s.pos or 0) > 0) and s.pos or 0
    local lapStr = st.targetLaps > 0 and string.format("L%d/%d", s.laps, st.targetLaps) or ("L" .. tostring(s.laps))
    lcd.drawText(2, y + 1, s.ch, rFl)
    if posVal > 0 then
      lcd.drawText(16, y + 1, "P" .. tostring(posVal), rFl)
      lcd.drawText(30, y + 1, clipStr(s.name, 6), rFl)
      lcd.drawText(67, y + 1, lapStr, rFl)
    else
      lcd.drawText(16, y + 1, clipStr(s.name, 7), rFl)
      lcd.drawText(56, y + 1, lapStr, rFl)
    end
    lcd.drawText(LCD_W - 2, y + 1, seatTimeText(s), rFl + RIGHT)
  end
  if boxFoc then
    lcd.drawRectangle(0, 11, LCD_W, 41, SOLID)
  end
  local ph = st.phase
  local life = st.raceLife or 0
  local lifeLbl = (life == 1 and "PAUSD") or (life == 2 and "EMERG") or (life == 3 and "DONE") or "RACE"
  defFocus = (ph == 2 or ph == 3) and 1 or (#buttons + 1)
  if ph == 2 then
    drawSoftkeys("CANCEL", function() sendCmd(K.CMD_RACE_STOP, 0, 0, "Cancelled", false) end,
      lifeLbl, openRaceLifecycleModal)
  elseif ph == 3 then
    drawSoftkeys("FINISH", function() sendCmd(K.CMD_RACE_STOP, 0, 0, "Finish Heat", false) end,
      "PAUSE", function() sendCmd(K.CMD_RACE_PAUSE, 0, 0, "Pause Heat", false) end,
      lifeLbl, openRaceLifecycleModal)
  elseif ph == 4 then
    drawSoftkeys("RESUME", function() focusIdx = 1; sendCmd(K.CMD_RACE_START, 0, 0, "Resume Heat", false) end,
      "FINISH", function() sendCmd(K.CMD_RACE_STOP, 0, 0, "Finish Heat", false) end,
      "RE-RUN", function() sendCmd(K.CMD_RACE_RESTART, 0, 0, "Re-run Heat", false) end)
  elseif ph == 5 then
    drawSoftkeys("CONFIRM", function() sendCmd(K.CMD_RACE_CONFIRM, 0, 0, "Confirm Heat", false) end,
      "RE-RUN", function() sendCmd(K.CMD_RACE_RESTART, 0, 0, "Re-Run Heat", false) end,
      lifeLbl, openRaceLifecycleModal)
  elseif ph == 6 then
    drawSoftkeys("NEXT", function() sendCmd(K.CMD_RACE_CONFIRM, 0, 0, "Next Heat", false) end,
      "RE-RUN", function() sendCmd(K.CMD_RACE_RESTART, 0, 0, "Re-run Heat", false) end,
      lifeLbl, openRaceLifecycleModal)
  elseif ph == 7 then
    drawSoftkeys("RE-RUN", function() sendCmd(K.CMD_RACE_RESTART, 0, 0, "Re-run Heat", false) end,
      lifeLbl, openRaceLifecycleModal)
  else
    drawSoftkeys("START", function() focusIdx = 1; sendCmd(K.CMD_RACE_START, 0, 0, "Start Heat", false) end,
      "VTX", function() sendCmd(K.CMD_RACE_ALERT_VTX, 0, 0, "Pushed VTX", false) end,
      lifeLbl, openRaceLifecycleModal)
  end
end

local function drawMarshalTab()
  if st.reviewHeatIdx == nil then
    -- Level 1: Completed Heats List (Finished/Review & Confirmed, newest first)
    local doneHeats = {}
    for idx0 = (htL.n or 0) - 1, 0, -1 do
      local ho = st.heatCache and st.heatCache[idx0]
      if ho and (ho.stCode == 4 or ho.stCode == 5) then
        doneHeats[#doneHeats + 1] = { idx0 = idx0, h = ho }
      end
    end
    if not st.revL then st.revL = { n = 0, sc = 0, vis = 5 } end
    st.revL.n = #doneHeats
    clampList(st.revL)
    if #doneHeats == 0 then
      lcd.drawText(2, 28, (htL.n or 0) > 0 and "No completed heats yet" or "Loading heats...", SML)
      return
    end
    local wantLast = st.reviewSummary and st.reviewSummary.lastHeatIdx
    if wantLast ~= nil then
      for k = 1, #doneHeats do
        if doneHeats[k].idx0 == wantLast then
          if k <= st.revL.sc then st.revL.sc = k - 1
          elseif k > st.revL.sc + st.revL.vis then st.revL.sc = math.max(0, k - st.revL.vis) end
          break
        end
      end
    end
    for r = 1, math.min(st.revL.vis, #doneHeats - st.revL.sc) do
      local item = doneHeats[st.revL.sc + r]
      local ho, idx0 = item.h, item.idx0
      local y = 12 + (r - 1) * 10
      local btnIdx = #buttons + 1
      if wantLast ~= nil and idx0 == wantLast then
        st.reviewSummary.lastHeatIdx = nil
        defFocus = btnIdx
        focusIdx = btnIdx
      end
      local foc = addItem(function()
        st.reviewHeatIdx = idx0
        st.reviewRssiOpen = false
        marshalSeat = 1
        marshalZoom = 0
        selPeakOrd = -1
        addLapMode = false
        st.rssi.confirmed = (ho.stCode == 5)
        if not st.reviewSummary then st.reviewSummary = { label = "", targetLaps = 3, confirmed = false, seats = { {}, {}, {}, {} } } end
        st.reviewSummary.confirmed = (ho.stCode == 5)
        st.reviewSummary.label = ho.lbl or ("H" .. tostring(idx0 + 1))
        st.reviewSummary.focusSeat = 1
        focusIdx = 0
        sendCmd(K.CMD_RACE_REVIEW_ACT, idx0 + 1, 0, "", true)
        lastPollTick = 0
      end, st.revL, r)
      local rwRev = (#doneHeats > st.revL.vis) and (LCD_W - 4) or LCD_W
      if foc then lcd.drawFilledRectangle(0, y, rwRev, 9, SOLID) end
      local rFl = SML + (foc and INVERS or 0)
      lcd.drawText(2, y + 1, clipStr(ho.lbl or ("H" .. tostring(idx0 + 1)), 13), rFl)
      lcd.drawText(rwRev - 2, y + 1, (ho.stCode == 5) and "CONF" or "REVIEW", rFl + RIGHT)
    end
    drawScrollbar(12, 50, st.revL)
    return
  end

  if not st.reviewRssiOpen then
    -- Level 2: Heat Review Summary (Rank, Callsign, Hotlap, Confirm/Unlock)
    local rs = st.reviewSummary
    local hObj = st.heatCache and st.heatCache[st.reviewHeatIdx]
    local hIdx1 = st.reviewHeatIdx + 1
    local isConf = (st.rssi and st.rssi.confirmed == true)
    if rs and rs.focusSeat then
      local fs = math.max(1, math.min(4, rs.focusSeat))
      rs.focusSeat = nil
      defFocus = #buttons + fs
      if focusIdx == 0 then focusIdx = defFocus end
    end
    for i = 1, 4 do
      local s = rs and rs.seats and rs.seats[i]
      local cs = hObj and hObj.seats and hObj.seats[i]
      local nm = (s and s.name and s.name ~= "---" and s.name ~= "") and s.name or ((cs and cs.name) or "---")
      local hasP = (nm ~= "---" and nm ~= "")
      local y = 12 + (i - 1) * 10
      local seatIdx = i
      local foc = addItem(function()
        if hasP then
          marshalSeat = seatIdx
          marshalZoom = 0
          st.rssiReturnTab = nil
          st.reviewRssiOpen = true
          selPeakOrd = -1
          addLapMode = false
          focusIdx = 0
          lastPollTick = 0
        end
      end)
      if foc then lcd.drawFilledRectangle(0, y, LCD_W, 9, SOLID) end
      local rFl = SML + (foc and INVERS or 0)
      local posTxt = (hasP and s and (s.pos or 0) > 0) and tostring(s.pos) or "-"
      lcd.drawText(2, y + 1, posTxt, rFl)
      lcd.drawText(12, y + 1, hasP and clipStr(nm, 8) or "--", rFl)
      if hasP and s then
        local hl = ((s.bestCs or 0) > 0) and (string.format("L%d %.2f", s.bestNum or 0, s.bestCs / 100.0)) or (tostring(s.laps or 0) .. "L")
        lcd.drawText(LCD_W - 2, y + 1, hl, rFl + RIGHT)
      end
    end
    drawSoftkeys(isConf and "UNLOCK" or "CONFIRM", function()
      local act = isConf and 2 or 1
      st.rssi.confirmed = not isConf
      if rs then rs.confirmed = not isConf end
      if hObj then hObj.stCode = isConf and 4 or 5 end
      sendCmd(K.CMD_RACE_REVIEW_ACT, hIdx1, act, isConf and "Unlocked for Review" or "Heat Confirmed", false)
      lastPollTick = 0
    end)
    return
  end

  -- Level 3: Single-Pilot RSSI Viewer (Confirmed) / RSSI Editor (Review)
  local s = st.seats[marshalSeat]
  local rsSeat = st.reviewSummary and st.reviewSummary.seats and st.reviewSummary.seats[marshalSeat]
  local pCh = (rsSeat and rsSeat.ch and rsSeat.ch ~= "--") and rsSeat.ch or (s and s.ch or "--")
  local hObj3 = st.heatCache and st.heatCache[st.reviewHeatIdx]
  local hLbl3 = (st.reviewSummary and st.reviewSummary.label and st.reviewSummary.label ~= "" and st.reviewSummary.label)
    or (hObj3 and hObj3.lbl) or ("H" .. tostring((st.reviewHeatIdx or 0) + 1))
  local isConf = (st.rssi and st.rssi.confirmed == true)
  if isConf then selPeakOrd = -1; addLapMode = false end
  local selMk = findSelectedMarker()
  if selPeakOrd >= 0 and not selMk then selPeakOrd = -1 end
  if addLapMode then
    lcd.drawText(2, 11, "ADD LAP: MOVE CURSOR", SML)
  elseif selMk then
    lcd.drawText(2, 11, string.format("EDIT %s | %s %s", selMk.lbl, clipStr(hLbl3, 6), pCh), SML)
  else
    lcd.drawText(2, 11, clipStr(hLbl3, 7) .. " | " .. pCh, SML)
    local r = st.rssi
    local spanTxt = (r and (r.spanSec or 0) > 0) and (tostring(r.spanSec) .. "s") or ""
    lcd.drawText(LCD_W - 2, 11, spanTxt, SML + RIGHT)
  end

  local gx, gy, gw, gh = 1, 19, LCD_W - 2, 33
  lcd.drawRectangle(gx, gy, gw, gh, SOLID)
  local px0, pw = gx + 2, gw - 5
  local py0, ph = gy + 2, gh - 5
  local r = st.rssi
  local function lvlY(lvl)
    local cl = math.max(0, math.min(63, lvl or 0))
    return py0 + ph - math.floor((cl * ph) / 63)
  end
  local function binX(b1)
    return px0 + math.floor(((b1 - 1) * pw) / 51)
  end
  local thrY = lvlY(r.enterLvl)
  lcd.drawLine(px0, thrY, px0 + pw, thrY, DOT, 0)
  if r.seat == marshalSeat and r.hasSamples then
    for i = 1, 51 do
      lcd.drawLine(binX(i), lvlY(r.bins[i]), binX(i + 1), lvlY(r.bins[i + 1]), SOLID, 0)
    end
    for m = 1, #r.markers do
      local mk = r.markers[m]
      local mx = binX(mk.bin)
      local isSel = (selPeakOrd == mk.ord)
      lcd.drawLine(mx, py0 + 8, mx, py0 + ph, isSel and SOLID or DOT, 0)
      local tag = mk.scratched and "X" or (mk.isHS and "H" or string.sub(mk.lbl, 2))
      local tw = (#tag > 1) and 11 or 7
      local tx = math.max(px0 + 1, math.min(gx + gw - tw, mx - math.floor(tw / 2) + 1))
      if mk.scratched and not isSel then
        lcd.drawFilledRectangle(tx - 1, py0, tw, 8, ERASE)
        lcd.drawText(tx, py0 + 1, tag, SML)
      else
        lcd.drawFilledRectangle(tx - 1, py0, tw, 8, SOLID)
        lcd.drawText(tx, py0 + 1, tag, SML + INVERS)
      end
    end
  else
    lcd.drawText(math.floor(LCD_W / 2), gy + 13, s.name == "---" and "EMPTY SEAT" or "WAITING FOR RSSI", SML + CENTER)
  end
  if addLapMode then
    local cxPos = binX(addLapBin)
    lcd.drawLine(cxPos, py0 + 8, cxPos, py0 + ph, SOLID, 0)
    local tx = math.max(px0 + 1, math.min(gx + gw - 7, cxPos - 2))
    lcd.drawFilledRectangle(tx - 1, py0, 7, 8, SOLID)
    lcd.drawText(tx, py0 + 1, "+", SML + INVERS)
  end

  if addLapMode then
    defFocus = #buttons + 2
    drawSoftkeys("<", function() addLapBin = math.max(1, addLapBin - 1) end,
      "PLACE LAP", function() sendWaveOp(4, addLapBin, "Added Manual Crossing"); addLapMode = false; focusIdx = 0 end,
      ">", function() addLapBin = math.min(52, addLapBin + 1) end)
  elseif selMk then
    local cxOrd, pLbl = selMk.ord, selMk.lbl
    defFocus = #buttons + 3
    drawSoftkeys("<", function() sendWaveOp(1, cxOrd, "Moved " .. pLbl .. " Left") end,
      ">", function() sendWaveOp(2, cxOrd, "Moved " .. pLbl .. " Right") end,
      "EDIT", function() openPeakModal(selMk) end)
  elseif isConf then
    if r.canPrev or r.canNext then
      drawSoftkeys(r.canPrev and "<" or " ", function() if r.canPrev then marshalZoom = math.max(0, (marshalZoom or 0) - 1); lastPollTick = 0 end end,
        "LOCKED", function() setToast("Unlock heat to edit", 100) end,
        r.canNext and ">" or " ", function() if r.canNext then marshalZoom = math.min(7, (marshalZoom or 0) + 1); lastPollTick = 0 end end)
    end
  elseif r.canPrev or r.canNext then
    drawSoftkeys(r.canPrev and "<" or " ", function() if r.canPrev then marshalZoom = math.max(0, (marshalZoom or 0) - 1); selPeakOrd = -1; lastPollTick = 0 end end,
      "ADD/PK", function()
        modal = { title = "RSSI EDIT", sel = 1, scroll = 0, items = {
          { lbl = "Add Crossing", fn = function() enterAddLapMode(); focusIdx = 0 end },
          { lbl = "Select Peak",  fn = function() cycleNextPeak(); if selPeakOrd >= 0 then focusIdx = 0 end end },
        } }
      end,
      r.canNext and ">" or " ", function() if r.canNext then marshalZoom = math.min(7, (marshalZoom or 0) + 1); selPeakOrd = -1; lastPollTick = 0 end end)
  else
    drawSoftkeys("ADD LAP", function() enterAddLapMode(); focusIdx = 0 end,
      "PEAK", function() cycleNextPeak(); if selPeakOrd >= 0 then focusIdx = 0 end end)
  end
end

local function heatTag(stCode, isSel)
  return (stCode == 3 and "LIVE") or (isSel and "STAGE") or (stCode == 4 and "REVIEW")
    or (stCode == 5 and "DONE") or (stCode == 6 and "WAIT") or "READY"
end

local function drawHeatsTab()
  if heatDetailIdx ~= nil then
    local h = st.heatCache[heatDetailIdx]
    local idx1 = heatDetailIdx + 1
    local isSel = (idx1 == st.heatIdx)
    local stCode = h and h.stCode or (isSel and 2 or 1)
    local isRerun = (stCode == 4 or stCode == 5 or stCode == 7)
    local lbl = h and h.lbl or ("H" .. tostring(idx1))
    local sArr = h and (h.fullSeats or h.seats)
    for i = 1, 4 do
      local y = 12 + (i - 1) * 9
      local sn = (sArr and sArr[i] and sArr[i] ~= "---" and sArr[i] ~= "") and sArr[i] or "--"
      lcd.drawText(3, y, tostring(i) .. ". " .. clipStr(sn, 18), SML)
    end
    if stCode == 6 then
      lcd.drawText(3, 52, "Waiting on upstream heats", SML)
    else
      defFocus = #buttons + 1
      drawSoftkeys(isSel and "STAGED" or "STAGE HEAT", function()
        st.heatIdx = idx1
        sendCmd(K.CMD_RACE_NEXT_HEAT, idx1, 0, "Staged " .. lbl, false)
        lastPollTick = 0
      end, isRerun and "RE-RUN" or "RUN HEAT", function()
        st.heatIdx = idx1
        sendCmd(K.CMD_RACE_NEXT_HEAT, idx1, 0, (isRerun and "Re-running " or "Running ") .. lbl, false)
        navTo(1)
      end)
    end
    return
  end

  clampList(htL)
  if htL.n == 0 then
    lcd.drawText(2, 24, "No heats generated yet", SML)
    lcd.drawText(2, 34, "Open Races to select race", SML)
    return
  end
  for r = 1, htL.vis do
    local abs = htL.sc + r - 1
    if abs < htL.n then
      local h = st.heatCache[abs]
      local idx1 = abs + 1
      local isSel = (idx1 == st.heatIdx)
      local stCode = h and h.stCode or (isSel and 2 or 1)
      local lbl = h and h.lbl or ("H" .. tostring(idx1))
      local foc = addItem(function()
        heatDetailIdx = abs
        focusIdx = 0
      end, htL, r)
      if isSel or (r == 1 and defFocus == 1) then defFocus = #buttons end
      local rwHt = (htL.n > htL.vis) and (LCD_W - 4) or LCD_W
      local y = 12 + (r - 1) * 10
      if foc then lcd.drawFilledRectangle(0, y, rwHt, 9, SOLID) end
      local rFl = SML + (foc and INVERS or 0)
      local lblStr = (isSel and "*" or " ") .. clipStr(lbl, 15)
      lcd.drawText(2, y + 1, lblStr, rFl)
      lcd.drawText(rwHt - 2, y + 1, heatTag(stCode, isSel), rFl + RIGHT)
    end
  end
  drawScrollbar(12, 50, htL)
end

local function drawUI(now)
  if not splashDone then drawSplashScreen(now); return end
  local _ovOpen = (isOfflineOverlayActive(now) or unpairConfirm or errModal ~= nil or modal ~= nil)
  local _savedFocus = focusIdx
  if _ovOpen then focusIdx = 0 end
  lcd.clear()
  defFocus = 1
  if wifiMgr.open then
    drawWifiManagerScreen(now)
  elseif kbMode then
    drawKeyboardScreen()
  elseif isDiscoveringInitial() then
    drawDiscoveryScreen(now)
  elseif wizMode then
    if wizStep == 1 then drawPilotStep() else drawEventsStep() end
  elseif tab == 0 then
    drawLandingMenu()
    drawToast(now)
  elseif tab == 4 then
    local paired = wiz.hasElrs or (wiz.mySlot > 0 and wiz.myName ~= "")
    drawHeaderBar("PROFILE", paired and "PAIRED" or "UNPAIRED")
    lcd.drawText(2, 12, clipStr((wiz.myName and wiz.myName ~= "") and wiz.myName or "Director", 14), BOLD)
    lcd.drawText(LCD_W - 2, 13, (wiz.myCh and wiz.myCh ~= "" and wiz.myCh ~= "PIT") and wiz.myCh or "--", SML + RIGHT)
    lcd.drawText(2, 25, "ELRS UID", SML)
    lcd.drawText(2, 34, (wiz.elrsUid and wiz.elrsUid ~= "") and wiz.elrsUid or "Auto-bound on claim", SML)
    defFocus = #buttons + 1
    drawSoftkeys("SIGN OUT", function()
      tab = 0
      setToast("Signed Out", 120)
      openWizard(1, false)
    end, "UNPAIR", function()
      unpairConfirm = true
      focusIdx = 1
    end)
    drawToast(now)
  elseif tab == 8 then
    if not st.sigMod then
      local fn = loadScript("/SCRIPTS/TOOLS/SlapRF/ui_sig.lua", "btx")
      if fn then st.sigMod = fn() end
    end
    if st.sigMod and not st.sig then st.sig = st.sigMod.newState(); st.sig.scope = 1 end
    if st.sigMod and st.sig then
      st.sigMod.drawMono(st.sig, {
        LCD_W = LCD_W, LCD_H = LCD_H, SMLSIZE = SMLSIZE, INVERS = INVERS, RIGHT = RIGHT, CENTER = CENTER,
        resolveName = function(slot, chTxt, seatIdx)
          if st.rosterCache then
            for _, r in pairs(st.rosterCache) do
              if r and r.slot == slot and r.name and r.name ~= "" and r.name ~= "---" then return r.name end
            end
          end
          local hc = st.heatCache and st.heatCache[(st.heatIdx or 1) - 1]
          if hc and hc.seats then
            for i = 1, 4 do
              if hc.seats[i] and hc.seats[i].slot == slot and hc.seats[i].name and hc.seats[i].name ~= "" and hc.seats[i].name ~= "---" then
                return hc.seats[i].name
              end
            end
          end
          if st.seats then
            local s0 = seatIdx and st.seats[seatIdx]
            if s0 and s0.name and s0.name ~= "" and s0.name ~= "---" and (not chTxt or chTxt == "--" or s0.ch == chTxt) then
              return s0.name
            end
            if chTxt and chTxt ~= "--" then
              for i = 1, 4 do
                local s = st.seats[i]
                if s and s.ch == chTxt and s.name and s.name ~= "" and s.name ~= "---" then return s.name end
              end
            end
          end
          return nil
        end,
      })
    end
    drawToast(now)
  else
    drawPageHeader()
    if tab == 1 then drawRunTab()
    elseif tab == 2 then drawMarshalTab()
    elseif tab == 6 then
      -- Open Qualifier Flight Queue
      local qScope = st.queueScope or 0
      local Q_L = { [0] = "All", [1] = "Queued", [2] = "Flying", [3] = "Away" }
      local function applyQScope(scVal)
        st.queueScope = scVal
        st.queueCache = {}
        if st.qL then st.qL.sc = 0 end
        sendCmd(K.CMD_RACE_QUEUE_ACT, scVal, 5, Q_L[scVal] or "All", true, "")
        lastPollTick = 0
      end
      local fQ = addItem(function()
        modal = { title = "QUEUE FILTER", sel = qScope + 1, scroll = 0, items = {
          { lbl = "All Pilots", fn = function() applyQScope(0) end },
          { lbl = "Queued",     fn = function() applyQScope(1) end },
          { lbl = "Flying",     fn = function() applyQScope(2) end },
          { lbl = "Away",       fn = function() applyQScope(3) end },
        } }
      end)
      drawRow(12, "Filter: " .. (Q_L[qScope] or "All"), nil, fQ, 9)
      if not st.qL then st.qL = { n = 0, sc = 0, vis = 4 } end
      st.qL.n = st.queueTotal or 0
      clampList(st.qL)
      if st.qL.n == 0 then
        lcd.drawText(2, 30, "No pilots in view", SML)
      else
        local Q_ST = { [0] = "--", [1] = "QUEUED", [2] = "FLYING", [3] = "AWAY" }
        for r = 1, math.min(st.qL.vis, st.qL.n - st.qL.sc) do
          local pObj = st.queueCache and st.queueCache[st.qL.sc + r - 1]
          local y = 23 + (r - 1) * 10
          local foc = addItem(function()
            if not pObj then return end
            local sl, nm, qs = pObj.slot, pObj.name or "Pilot", pObj.qState or 0
            local items = {}
            if qs == 1 then
              items[#items + 1] = { lbl = "Dequeue", fn = function() sendCmd(K.CMD_RACE_QUEUE_ACT, sl, 2, "Dequeued " .. nm, false); st.queueCache = {}; lastPollTick = 0 end }
            elseif qs ~= 2 then
              items[#items + 1] = { lbl = "+ Queue", fn = function() sendCmd(K.CMD_RACE_QUEUE_ACT, sl, 1, "Queued " .. nm, false); st.queueCache = {}; lastPollTick = 0 end }
            end
            if qs == 3 then
              items[#items + 1] = { lbl = "Mark Ready", fn = function() sendCmd(K.CMD_RACE_QUEUE_ACT, sl, 4, nm .. " Ready", false); st.queueCache = {}; lastPollTick = 0 end }
            else
              items[#items + 1] = { lbl = "Mark Away", fn = function() sendCmd(K.CMD_RACE_QUEUE_ACT, sl, 3, nm .. " Away", false); st.queueCache = {}; lastPollTick = 0 end }
            end
            modal = { title = clipStr(nm, 16), sel = 1, scroll = 0, items = items }
          end, st.qL, r)
            drawRow(y, pObj and clipStr(pObj.name, 13) or "...", pObj and (Q_ST[pObj.qState or 0] or "--") or "", foc, 9, (st.qL.n > st.qL.vis) and (LCD_W - 4) or LCD_W)
        end
        drawScrollbar(23, 40, st.qL)
      end
    elseif tab == 7 then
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
              lcd.drawText(cx, 12, clipStr(tm.label, 3), SML + CENTER + INVERS)
            else
              lcd.drawFilledRectangle(cx - 7, 11, 15, 10, ERASE)
              lcd.drawRectangle(cx - 7, 11, 15, 10, SOLID)
              lcd.drawText(cx, 12, clipStr(tm.label, 3), SML + CENTER)
            end
          end
        end
        lcd.drawLine(0, 23, LCD_W - 1, 23, SOLID, 0)

        -- Middle scrolling list of timers (y=24..51, 3 visible rows, enterable via ENT / exitable via RTN)
        if not st.trkL then st.trkL = { n = 0, sc = 0, vis = 3 } end
        st.trkL.n = #tList
        st.trkL.vis = 3
        clampList(st.trkL)
        if #tList == 0 then
          if listActive == "trk_gates" then listActive = nil end
          lcd.drawText(math.floor(LCD_W / 2), 34, "NO TIMERS DETECTED", SML + CENTER)
        else
          local visG = math.min(st.trkL.vis, #tList - st.trkL.sc)
          local rwG = (#tList > st.trkL.vis) and (LCD_W - 4) or LCD_W
          local inGates = (listActive == "trk_gates")
          local boxFoc = false
          if not inGates then
            local idx = #buttons + 1
            if listRefocus == "trk_gates" then listRefocus = nil; focusIdx = idx end
            defFocus = idx
            boxFoc = addItem(function() listActive = "trk_gates"; listEnterFocus = true end)
          elseif listRefocus == "trk_gates" then
            listRefocus = nil
          end
          for i = 0, visG - 1 do
            local r = st.trkL.sc + i + 1
            local tm = tList[r]
            local tid, tLbl = tm.tid, tm.label
            local isStart = tm.onTrack and tm.isSF
            local canUp = tm.onTrack and (tm.pos1 > 1)
            local canDn = tm.onTrack and (tm.pos1 > 0 and tm.pos1 < #onTrack)
            local ry = 25 + i * 9
            if inGates and listEnterFocus and i == 0 then listEnterFocus = false; focusIdx = #buttons + 1 end
            local foc = false
            if inGates then
              foc = addItem(function()
                if tm.onTrack then
                  local items = {}
                  if not isStart then
                    items[#items + 1] = { lbl = "Set Start/Finish", fn = function() sendCmd(K.CMD_TRACK_GATE_ACT, tid, 6, tLbl .. " Start/Finish", false) end }
                  end
                  if canUp then
                    items[#items + 1] = { lbl = "Move Up", fn = function() sendCmd(K.CMD_TRACK_GATE_ACT, tid, 3, "Moved " .. tLbl .. " up", false) end }
                  end
                  if canDn then
                    items[#items + 1] = { lbl = "Move Down", fn = function() sendCmd(K.CMD_TRACK_GATE_ACT, tid, 4, "Moved " .. tLbl .. " down", false) end }
                  end
                  items[#items + 1] = { lbl = "Remove (-)", fn = function() sendCmd(K.CMD_TRACK_GATE_ACT, tid, 2, "Removed " .. tLbl, false) end }
                  modal = { title = tLbl .. " GATE", sel = 1, scroll = 0, items = items }
                else
                  sendCmd(K.CMD_TRACK_GATE_ACT, tid, 1, "Added " .. tLbl, false)
                end
              end, st.trkL, i + 1)
              buttons[#buttons].lst = "trk_gates"
            end
            local tag = tm.onTrack and string.format("[#%d -]", tm.pos1) or "[ + ]"
            local prefix = (isStart and "* " or "  ") .. clipStr(tLbl, 4) .. " " .. (tm.online and "ON" or "OFF")
            if foc then drawChevron(2, ry + 4) end
            lcd.drawText(8, ry + 1, prefix, SML)
            lcd.drawText(rwG - 2, ry + 1, tag, SML + RIGHT)
          end
          if boxFoc then
            lcd.drawRectangle(0, 25, rwG, visG * 9, SOLID)
          end
          drawScrollbar(25, 27, st.trkL)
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
                  sendCmd(K.CMD_RACE_TRACK_RULE, v, scopeShift + 1, "Min Lap " .. v .. "s", false)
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
                  sendCmd(K.CMD_RACE_TRACK_RULE, math.floor(v / 5), scopeShift + 3, v > 0 and ("Max Lap " .. v .. "s") or "Max Lap OFF", false)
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
                  sendCmd(K.CMD_RACE_TRACK_RULE, v, scopeShift + 4, string.format("Min Cross %.2fs", v / 100.0), false)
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
                sendCmd(K.CMD_RACE_TRACK_RULE, nxt, scopeShift + 5, nxt == 0 and "Beep OFF" or "Beep ON", false)
              else
                ruleEdit = {
                  key = "beepMode", val = st.beepMode or 1, min = 0, max = 3, step = 1,
                  commit = function(v)
                    st.beepMode = v
                    sendCmd(K.CMD_RACE_TRACK_RULE, v, scopeShift + 5, "Beep " .. (BEEP_TOAST[v] or "ENTER"), false)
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
                  sendCmd(K.CMD_RACE_TRACK_RULE, v, scopeShift + 2, "RF Sens " .. v .. "%", false)
                end,
              }
            end,
          }
        end
        if not st.trkRL then st.trkRL = { n = 0, sc = 0, vis = 4 } end
        st.trkRL.n = #rows
        st.trkRL.vis = 4
        clampList(st.trkRL)
        local visR = math.min(st.trkRL.vis, #rows - st.trkRL.sc)
        local rwR = (#rows > st.trkRL.vis) and (LCD_W - 4) or LCD_W
        local inRules = (listActive == "trk_rules")
        local boxFoc = false
        if not inRules then
          local idx = #buttons + 1
          if listRefocus == "trk_rules" then listRefocus = nil; focusIdx = idx end
          defFocus = idx
          boxFoc = addItem(function() listActive = "trk_rules"; listEnterFocus = true end)
        elseif listRefocus == "trk_rules" then
          listRefocus = nil
        end
        for i = 0, visR - 1 do
          local row = rows[st.trkRL.sc + i + 1]
          local ry = 11 + i * 10
          if inRules and listEnterFocus and i == 0 then listEnterFocus = false; focusIdx = #buttons + 1 end
          local foc = false
          if inRules then
            foc = addItem(row.act, st.trkRL, i + 1)
            buttons[#buttons].lst = "trk_rules"
          end
          local isEd = (ruleEdit ~= nil and ruleEdit.key == row.key)
          if foc or isEd then drawChevron(2, ry + 4) end
          lcd.drawText(8, ry + 1, row.lbl, SML)
          if isEd then
            local vw = math.max(28, #row.valTxt * 5 + 8)
            local vx = rwR - 1 - vw
            drawDottedEditBoxMono(vx, ry - 1, vw, 11)
            lcd.drawText(vx + math.floor(vw / 2), ry + 1, row.valTxt, SML + CENTER + INVERS)
          else
            lcd.drawText(rwR - 2, ry + 1, row.valTxt, SML + RIGHT)
          end
        end
        if boxFoc then
          lcd.drawRectangle(0, 11, rwR, visR * 10, SOLID)
        end
        drawScrollbar(11, 40, st.trkRL)
      end

      -- Bottom tab switcher buttons: [GATES] | [RULES]
      drawSoftkeys(tSub == 1 and "*GATES" or "GATES", function()
        if st.trackSubTab ~= 1 then st.trackSubTab = 1; listActive = nil; ruleEdit = nil; focusIdx = 1; lastPollTick = 0 end
      end, tSub == 2 and "*RULES" or "RULES", function()
        if st.trackSubTab ~= 2 then st.trackSubTab = 2; listActive = nil; ruleEdit = nil; focusIdx = 1; lastPollTick = 0 end
      end)
    elseif tab == 5 then
      local ATT_L = { [0] = "OUT", [1] = "IN", [2] = "AWAY", [3] = "DNC", [4] = "DQ", [5] = "FF" }
      local rScope = st.rosterScope or 0
      local SCOPE_L = { [0] = "All Pilots", [1] = "In", [2] = "Free", [3] = "Out" }
      local flt = st.rosterFilter or ""
      local fltLbl = flt ~= "" and ("Filter: " .. clipStr(flt, 12)) or ("Filter: " .. (SCOPE_L[rScope] or "All Pilots"))
      local function applyMonoScope(scVal)
        st.rosterScope = scVal
        if scVal == 0 then st.rosterFilter = "" end
        st.rosterCache = {}
        rosL.sc = 0
        st.rosterScroll = 0
        sendCmd(K.CMD_RACE_ROSTER_FILTER, scVal, 0, SCOPE_L[scVal] or "All Pilots", true, st.rosterFilter or "")
        lastPollTick = 0
      end
      local fScope = addItem(function()
        modal = {
          title = "FILTER PILOTS",
          sel = rScope + 1,
          scroll = 0,
          items = {
            { lbl = "All Pilots", fn = function() applyMonoScope(0) end },
            { lbl = "In",         fn = function() applyMonoScope(1) end },
            { lbl = "Free",       fn = function() applyMonoScope(2) end },
            { lbl = "Out",        fn = function() applyMonoScope(3) end },
            { lbl = "By Name...", fn = function() openKeyboard("roster_filter", st.rosterFilter or "") end },
          },
        }
      end)
      drawRow(12, fltLbl, nil, fScope, 9)
      local tot = st.rosterTotal or 0
      rosL.n = tot
      clampList(rosL)
      st.rosterScroll = rosL.sc
      if tot == 0 then
        local emptyMsg = flt ~= "" and "No matching pilots"
          or (rScope == 1 and "No unseated pilots"
            or (rScope == 2 and "No seated pilots"
              or (rScope == 3 and "No out pilots" or "Loading roster...")))
        lcd.drawText(2, 30, emptyMsg, SML)
      else
        for i = 1, math.min(rosL.vis, tot - rosL.sc) do
          local p = st.rosterCache and st.rosterCache[rosL.sc + i - 1]
          local ry = 22 + (i - 1) * 10
          local foc = addItem(p and function()
            local sl, nm = p.slot, p.name
            local function setAtt(c, l)
              sendCmd(K.CMD_RACE_SET_ATT, sl, c, nm .. "->" .. l, false)
              st.rosterCache = {}; lastPollTick = 0
            end
            local items = {
              { lbl = "Active (IN)", fn = function() setAtt(1, "IN") end },
              { lbl = "Away", fn = function() setAtt(2, "AWAY") end },
            }
            if not p.locked then
              items[#items + 1] = { lbl = "Check Out (OUT)", fn = function() setAtt(0, "OUT") end }
            end
            items[#items + 1] = { lbl = "DNC", fn = function() setAtt(3, "DNC") end }
            items[#items + 1] = { lbl = "DQ", fn = function() setAtt(4, "DQ") end }
            modal = { title = clipStr(nm, 14), sel = 1, scroll = 0, items = items }
          end or nil, rosL, i)
          local rwRos = (tot > rosL.vis) and (LCD_W - 4) or LCD_W
          if p then
            local tag = (p.att or 0) > 0 and ((p.ch ~= "--") and (p.ch .. " " .. (ATT_L[p.att] or "IN")) or (ATT_L[p.att] or "IN")) or "OUT"
            drawRow(ry, clipStr(p.name, 12), tag, foc, 9, rwRos)
          else
            drawRow(ry, "...", "", foc, 9, rwRos)
          end
        end
        drawScrollbar(22, 40, rosL)
      end
    elseif tab == 11 then
      local tot = st.statTotal or 0
      local maxSc = math.max(0, tot - 4)
      if (st.statScroll or 0) > maxSc then st.statScroll = maxSc end
      local hasBar = tot > 4
      local rw = hasBar and (LCD_W - 4) or LCD_W
      local lapX = rw - 35
      lcd.drawText(2, 11, "# PILOT", SML)
      lcd.drawText(lapX, 11, "LAP", SML + RIGHT)
      lcd.drawText(rw - 2, 11, "3C", SML + RIGHT)
      local sCnt = st.statCount or 0
      if sCnt == 0 then
        lcd.drawText(math.floor(LCD_W / 2), 34, "No laps recorded yet", SML + CENTER)
      else
        local cut = st.cutline or 0
        local curY = 21
        for i = 1, sCnt do
          if curY + 9 > LCD_H then break end
          local r = st.stats[i]
          local ry = curY
          local maxNm = (r.rank >= 10) and 7 or 8
          lcd.drawText(2, ry + 1, string.format("%d %s", r.rank, clipStr(r.name, maxNm)), SML)
          lcd.drawText(lapX, ry + 1, (r.pbCs and r.pbCs > 0) and string.format("%.1f", r.pbCs / 100.0) or "--", SML + RIGHT)
          lcd.drawText(rw - 2, ry + 1, (r.metricCs and r.metricCs > 0) and string.format("%.1f", r.metricCs / 100.0) or "--", SML + RIGHT)
          curY = curY + 10
          if cut > 0 and r.rank == cut and r.rank < tot and curY + 8 <= LCD_H then
            local cLbl = st.isQualCut and "CUTOFF" or "ELIM"
            local cw = #cLbl * 6 + 2
            local cx0 = math.floor((rw - cw) / 2)
            lcd.drawLine(0, curY + 3, cx0 - 2, curY + 3, DOT, 0)
            lcd.drawLine(cx0 + cw + 1, curY + 3, rw - 1, curY + 3, DOT, 0)
            lcd.drawText(math.floor(rw / 2), curY, cLbl, SML + CENTER)
            curY = curY + 8
          end
        end
        if hasBar then
          drawScrollbar(21, 40, { n = tot, sc = st.statScroll or 0, vis = 4 })
        end
      end
    elseif tab == 10 then
      loadDirSwitches()
      local sRows = {
        { which = "start", lbl = "Start/Stop", val = dirSwCache or "OFF" },
        { which = "estop", lbl = "E-Stop",     val = dirEstopCache or "OFF" },
      }
      for i = 1, #sRows do
        local sr = sRows[i]
        local ry = 13 + (i - 1) * 13
        local isEd = (dirSwEdit ~= nil and dirSwEdit.which == sr.which)
        local curSpec = isEd and dirSwEdit.val or sr.val
        local foc = addItem(function()
          if dirSwEdit and dirSwEdit.which == sr.which then
            local picked = setDirSwitch(sr.which, dirSwEdit.val)
            dirSwEdit = nil
            if playTone then playTone(picked == "OFF" and 880 or 1560, 45, 0, PLAY_NOW or 0) end
            setToast(sr.lbl .. " -> " .. picked, 130)
          else
            beginDirSwitchEdit(sr.which)
          end
        end)
        if foc or isEd then drawChevron(2, ry + 4) end
        lcd.drawText(8, ry + 1, sr.lbl, SML)
        local vx, vw = LCD_W - 44, 42
        if isEd then
          drawDottedEditBoxMono(vx, ry - 1, vw, 11)
          drawDirSwitchBoxValMono(vx, vw, ry + 1, curSpec, true)
        else
          lcd.drawRectangle(vx, ry - 1, vw, 11, SOLID)
          drawDirSwitchBoxValMono(vx, vw, ry + 1, curSpec, false)
        end
      end
    else drawHeatsTab() end
    drawToast(now)
  end
  drawMenuModal()
  if _ovOpen then focusIdx = _savedFocus end
  drawOverlay(now)
end

-- ===================== EVENTS =====================
local function cycleTab(dir)
  local RD_TABS = st.isOpenQual and { 7, 5, 6, 1, 3, 2, 11, 8, 4, 10 } or { 7, 5, 1, 3, 2, 11, 8, 4, 10 }
  local pos = 0
  for i = 1, #RD_TABS do if RD_TABS[i] == tab then pos = i; break end end
  local nxt = (pos == 0) and (dir > 0 and RD_TABS[1] or RD_TABS[#RD_TABS]) or RD_TABS[((pos - 1 + dir) % #RD_TABS) + 1]
  navTo(nxt)
end

local function handleEvents(event)
  local now = getTime()
  if isOfflineOverlayActive(now) or unpairConfirm or errModal then
    if unpairConfirm and not isOfflineOverlayActive(now) then
      if event == EVT_VIRTUAL_EXIT then unpairConfirm = false; focusIdx = 0; return false end
      if event == EVT_VIRTUAL_NEXT and focusIdx < #buttons then focusIdx = focusIdx + 1; return false end
      if event == EVT_VIRTUAL_PREV and focusIdx > 1 then focusIdx = focusIdx - 1; return false end
      if event == EVT_VIRTUAL_ENTER then
        local b = buttons[focusIdx > 0 and focusIdx or 1]
        if b and b.action then b.action() end
      end
      return false
    end
    if event == EVT_VIRTUAL_EXIT then
      if errModal then errModal = nil; focusIdx = 0; return false end
      return true
    end
    if errModal and event == EVT_VIRTUAL_ENTER then errModal = nil; focusIdx = 0; return false end
    if event == EVT_VIRTUAL_NEXT and focusIdx < #buttons then focusIdx = focusIdx + 1; return false end
    if event == EVT_VIRTUAL_PREV and focusIdx > 1 then focusIdx = focusIdx - 1; return false end
    if event == EVT_VIRTUAL_ENTER then
      local b = buttons[focusIdx > 0 and focusIdx or 1]
      if b and b.action then b.action() else lastPollTick = 0 end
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
  if tab == 7 and ruleEdit ~= nil and not kbMode and not wifiMgr.open and not wizMode then
    if event == EVT_VIRTUAL_EXIT then
      ruleEdit = nil
      return false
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
      return false
    elseif event == EVT_VIRTUAL_ENTER then
      local re = ruleEdit
      ruleEdit = nil
      if re.commit then re.commit(re.val) end
      return false
    end
  end
  if tab == 10 and dirSwEdit ~= nil and not kbMode and not wifiMgr.open and not wizMode then
    if event == EVT_VIRTUAL_EXIT then
      dirSwEdit = nil
      return false
    elseif event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV then
      local delta = (event == EVT_VIRTUAL_NEXT) and 1 or -1
      local curIdx = 1
      for i = 1, #DIR_SWITCH_OPTS do
        if DIR_SWITCH_OPTS[i] == dirSwEdit.val then curIdx = i; break end
      end
      dirSwEdit.val = DIR_SWITCH_OPTS[((curIdx - 1 + delta) % #DIR_SWITCH_OPTS) + 1]
      return false
    elseif event == EVT_VIRTUAL_ENTER then
      local ed = dirSwEdit
      dirSwEdit = nil
      local picked = setDirSwitch(ed.which, ed.val)
      if playTone then playTone(picked == "OFF" and 880 or 1560, 45, 0, PLAY_NOW or 0) end
      setToast(((ed.which == "estop") and "E-Stop" or "Start/Stop") .. " -> " .. picked, 130)
      return false
    end
  end
  if not wifiMgr.open and not kbMode and not wizMode and not isDiscoveringInitial() and tab == 8 and st.sigMod and st.sig then
    if st.sigMod.handleMonoEvent(st.sig, event, {
      onBack = function() listActive = nil; navTo(0) end,
      onScopeChange = function() lastPollTick = 0 end,
      onNudgeThresh = function(slotIdx, delta, isExit)
        local verb = isExit and ((delta > 0) and 10 or 9) or ((delta > 0) and 8 or 7)
        sendCmd(K.CMD_TRACK_GATE_ACT, slotIdx or 0, verb, "", false)
      end,
      onResetThresh = function(slotIdx)
        sendCmd(K.CMD_TRACK_GATE_ACT, slotIdx or 0, 11, "Reset to All", false)
      end,
    }) then return false end
  end
  if event == EVT_VIRTUAL_EXIT then
    if kbMode then kbMode = nil; focusIdx = 0; return false end
    if listActive then
      listRefocus = listActive
      listActive = nil
      return false
    end
    if wifiMgr.open then
      if wifiMgr.startup then return true end
      wifiMgr.open = false; wifiMgr.autoClose = false; focusIdx = 0; lastPollTick = 0; return false
    end
    if isDiscoveringInitial() then return true end
    if wizMode then
      if wizStep == 2 then
        if wiz.fromMenu then closeWizardToRun(); return false end
        wizStep = 1
        wiz.pickingPilot = false
        focusIdx = 0
        lastPollTick = 0
        return false
      end
      if wiz.pickingPilot and wiz.mySlot > 0 then
        wiz.pickingPilot = false
        focusIdx = 0
        lastPollTick = 0
        return false
      end
      if wiz.fromMenu then closeWizardToRun(); return false end
      wifiMgr.startup = true
      openWifiManager(true)
      return false
    end
    if tab == 2 and addLapMode then addLapMode = false; focusIdx = 0; return false end
    if tab == 2 and selPeakOrd >= 0 then selPeakOrd = -1; focusIdx = 0; return false end
    if tab == 2 and st.reviewRssiOpen then
      st.reviewRssiOpen = false
      if st.rssiReturnTab ~= nil then
        local ret = st.rssiReturnTab
        st.rssiReturnTab = nil
        st.reviewHeatIdx = nil
        sendCmd(K.CMD_RACE_REVIEW_ACT, 0, 0, "", true)
        tab = ret
        focusIdx = 0
      else
        if st.reviewSummary then st.reviewSummary.focusSeat = marshalSeat end
        focusIdx = 0
      end
      lastPollTick = 0
      return false
    end
    if tab == 2 and st.reviewHeatIdx ~= nil then
      if not st.reviewSummary then st.reviewSummary = { label = "", targetLaps = 3, confirmed = false, seats = { {}, {}, {}, {} } } end
      st.reviewSummary.lastHeatIdx = st.reviewHeatIdx
      st.reviewHeatIdx = nil
      focusIdx = 0
      sendCmd(K.CMD_RACE_REVIEW_ACT, 0, 0, "", true)
      lastPollTick = 0
      return false
    end
    if tab == 3 and heatDetailIdx ~= nil then heatDetailIdx = nil; focusIdx = 0; return false end
    if tab > 0 then listActive = nil; navTo(0); return false end
    openWizard(2, false)
    return false
  end
  if not wifiMgr.open and not kbMode and not wizMode and not isDiscoveringInitial() then
    if EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE then cycleTab(1); return false end
    if EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE then cycleTab(-1); return false end
  end
  if not wifiMgr.open and not kbMode and not wizMode and not isDiscoveringInitial() and tab == 11 then
    local maxSc = math.max(0, (st.statTotal or 0) - 4)
    if event == EVT_VIRTUAL_NEXT and (st.statScroll or 0) < maxSc then
      st.statScroll = (st.statScroll or 0) + 1
      lastPollTick = 0
      return false
    elseif event == EVT_VIRTUAL_PREV and (st.statScroll or 0) > 0 then
      st.statScroll = (st.statScroll or 0) - 1
      lastPollTick = 0
      return false
    end
  end
  if #buttons == 0 then return false end
  local b = buttons[focusIdx]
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
        local L = b and b.L
        if focusIdx >= lastL then
          if L and L.sc + L.vis < L.n then
            L.sc = L.sc + 1
            lastPollTick = 0
          end
        elseif focusIdx < firstL then
          focusIdx = firstL
        else
          focusIdx = focusIdx + 1
        end
        return false
      end
    end
    local L = b and b.L
    if L and b.pos == L.vis and L.sc + L.vis < L.n then
      L.sc = L.sc + 1
      lastPollTick = 0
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
        local L = b and b.L
        if focusIdx <= firstL then
          if L and L.sc > 0 then
            L.sc = L.sc - 1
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
    local L = b and b.L
    if L and b.pos == 1 and L.sc > 0 then
      L.sc = L.sc - 1
      lastPollTick = 0
    elseif focusIdx > 1 then
      focusIdx = focusIdx - 1
    end
  elseif event == EVT_VIRTUAL_ENTER then
    local tb = buttons[focusIdx > 0 and focusIdx or 1]
    if tb and tb.action then tb.action() end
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
    drawSplashScreen(now)
    return 0
  end
  if (event == EVT_VIRTUAL_NEXT or event == EVT_VIRTUAL_PREV or (EVT_VIRTUAL_NEXT_PAGE and event == EVT_VIRTUAL_NEXT_PAGE) or (EVT_VIRTUAL_PREV_PAGE and event == EVT_VIRTUAL_PREV_PAGE)) and playTone then
    playTone(1320, 30, 0, PLAY_NOW or 0, -24)
  end
  if handleEvents(event) then return 1 end
  if switchViewReq then local s = switchViewReq; switchViewReq = nil; return s end
  if unifiedMode and wizMode then
    return (wizStep == 1) and "BACK_TO_PROFILE" or "BACK_TO_EVENTS"
  end
  if lastPollTick == 0 then pollTelemetry() end
  now = getTime()
  if tab == 10 then
    pollDirSwitchCapture()
  elseif not wizMode and not wifiMgr.open and not kbMode and not isOfflineOverlayActive(now) then
    local hs = (st.phase == 1 and "staged") or (st.phase == 2 and "countdown") or (st.phase == 3 and "running") or ""
    stepDirHeatSwitchMono(
      now, tab == 1, isQuadArmed(), (modal ~= nil or errModal ~= nil or unpairConfirm), hs,
      function() sendCmd(K.CMD_RACE_START, 0, 0, "Heat Starting!", false) end,
      function(curHs) sendCmd(K.CMD_RACE_STOP, 0, 0, curHs == "countdown" and "Cancelled" or "Heat Stopped", false) end,
      function() sendCmd(K.CMD_RACE_ESTOP, 0, 0, "EMERGENCY STOP!", true) end
    )
  end
  lastDrawTick = now
  uiDirty = false
  buttons = {}
  drawUI(now)
  if #buttons > 0 and (focusIdx < 1 or focusIdx > #buttons) then
    focusIdx = (defFocus >= 1 and defFocus <= #buttons) and defFocus or 1
  end
  return 0
end

return { init = init, run = run, hitboxes = function() return buttons end }
