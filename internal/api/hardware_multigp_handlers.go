package api

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"slaprf/internal/domain"
	"slaprf/internal/ingest"
	"slaprf/internal/multigp"
	"slaprf/internal/tracker"
)

// --- Hardware Mode Singleton & RotorHazard Debug Stream Singleton ---

func (s *Server) handleGetHardwareMode(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]domain.TimingHardwareMode{
		"mode": s.activeEngine().TimingHardwareMode(),
	})
}

func (s *Server) handlePutHardwareMode(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Mode domain.TimingHardwareMode `json:"mode"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	isSim := s.simulator.IsRunning()
	prevMode := s.activeEngine().TimingHardwareMode()
	s.activeEngine().SetRHDebugStream(0, false)
	if isSim {
		_ = s.simulator.SetRHUSBScanLive(0, false, 0, 0, 0)
		_ = s.simulator.SetFPVGateUSBScanLive(0, false, 0, 0, 0)
	}
	s.activeEngine().SetTimingHardwareMode(body.Mode, isSim)
	if isSim {
		s.simulator.SyncHardwareMode()
	}
	if prevMode != s.activeEngine().TimingHardwareMode() {
		s.logUserAction("Hardware", "Timing hardware mode changed from %s to %s", prevMode, s.activeEngine().TimingHardwareMode())
	}
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handlePutRHDebugStream(w http.ResponseWriter, r *http.Request) {
	rawTimerID := strings.TrimSpace(r.PathValue("timerId"))
	if !rejectColonInPathValue(w, rawTimerID) {
		return
	}
	tidInt, err := strconv.Atoi(rawTimerID)
	if err != nil || tidInt < 0 || tidInt > 255 {
		writeErrorJSON(w, http.StatusBadRequest, fmt.Sprintf("invalid timerId %q", rawTimerID))
		return
	}
	timerID := uint8(tidInt)

	var body struct {
		Active   bool `json:"active"`
		ChanMask *int `json:"chanMask,omitempty"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	var maskPtr *uint8
	if body.ChanMask != nil {
		if *body.ChanMask < 0 || *body.ChanMask > 255 {
			writeErrorJSON(w, http.StatusBadRequest, "chanMask must be between 0 and 255")
			return
		}
		m := uint8(*body.ChanMask)
		maskPtr = &m
	}
	if body.Active && s.simulator.IsRunning() {
		_ = s.simulator.SetRHUSBScanLive(timerID, false, 0, 0, 0)
	}
	s.activeEngine().SetRHDebugStreamWithMask(timerID, body.Active, maskPtr)
	if s.simulator.IsRunning() {
		s.simulator.SyncRHNodesNow()
		s.simulator.SyncFPVGateNodesNow()
	}
	s.logUserAction("RotorHazard", "Set debug RSSI stream active=%v on timer=#%d", body.Active, timerID)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handlePutFPVGateDebugStream(w http.ResponseWriter, r *http.Request) {
	rawTimerID := strings.TrimSpace(r.PathValue("timerId"))
	if !rejectColonInPathValue(w, rawTimerID) {
		return
	}
	tidInt, err := strconv.Atoi(rawTimerID)
	if err != nil || tidInt < 0 || tidInt > 255 {
		writeErrorJSON(w, http.StatusBadRequest, fmt.Sprintf("invalid timerId %q", rawTimerID))
		return
	}
	timerID := uint8(tidInt)

	var body struct {
		Active   bool `json:"active"`
		ChanMask *int `json:"chanMask,omitempty"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
	} else {
		var maskPtr *uint8
		if body.ChanMask != nil {
			if *body.ChanMask < 0 || *body.ChanMask > 255 {
				writeErrorJSON(w, http.StatusBadRequest, "chanMask must be between 0 and 255")
				return
			}
			m := uint8(*body.ChanMask)
			maskPtr = &m
		}
		if body.Active && s.simulator.IsRunning() {
			_ = s.simulator.SetFPVGateUSBScanLive(timerID, false, 0, 0, 0)
		}
		s.activeEngine().SetRHDebugStreamWithMask(timerID, body.Active, maskPtr)
		if s.simulator.IsRunning() {
			s.simulator.SyncFPVGateNodesNow()
		}
		s.logUserAction("FPVGate", "Set debug RSSI stream active=%v on timer=#%d", body.Active, timerID)
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	}
}

// --- MultiGP Race Sync (`/v1/race/sessions:importMultiGP`, `/v1/race/sessions/{sessionId}/multigp...`) ---

func (s *Server) handleMultiGPImportRace(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Race       multigp.RaceViewData `json:"race"`
		ImportMode string               `json:"importMode"` // "schedule" | "zippyq" | "bracket"
		TemplateID string               `json:"templateId,omitempty"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	created, err := s.activeEngine().ImportMultiGPRace(body.Race, body.ImportMode, body.TemplateID)
	if err != nil {
		writeEngineError(w, err)
		return
	}
	if s.simulator.IsRunning() {
		s.simulator.SyncMultiGPPilotPool()
	}
	if created.RaceID != "" {
		w.Header().Set("Location", "/v1/race/sessions/"+created.RaceID)
	}
	s.logUserAction("Race", "Imported MultiGP race %q (id=%s, importMode=%s)", created.Config.EventName, created.RaceID, body.ImportMode)
	writeJSON(w, http.StatusCreated, map[string]any{
		"createdRace": created,
		"state":       s.buildFullStateResponse(),
	})
}

func (s *Server) handleMultiGPAppendZippyQ(w http.ResponseWriter, r *http.Request) {
	rawID := r.PathValue("sessionId")
	eng := s.activeEngine()
	targetRaceID, ok := resolveRaceTargetID(w, eng, rawID)
	if !ok {
		return
	}
	var body struct {
		Rounds []multigp.ScheduleRound `json:"rounds"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	updatedRace, added, err := eng.AppendMultiGPZippyQRounds(targetRaceID, body.Rounds)
	if err != nil {
		writeEngineError(w, err)
		return
	}
	s.logUserAction("Race", "Appended %d MultiGP ZippyQ heat(s) to race %q (id=%s)", added, updatedRace.Config.EventName, updatedRace.RaceID)
	writeJSON(w, http.StatusOK, map[string]any{
		"addedHeats": added,
		"raceState":  updatedRace,
		"eventState": eng.EventSnapshot(),
	})
}

func (s *Server) handleMultiGPSyncPlan(w http.ResponseWriter, r *http.Request) {
	rawID := r.PathValue("sessionId")
	eng := s.activeEngine()
	targetRaceID, ok := resolveRaceTargetID(w, eng, rawID)
	if !ok {
		return
	}
	forceAll := r.URL.Query().Get("forceAll") == "1" || strings.EqualFold(r.URL.Query().Get("forceAll"), "true")
	plan, err := eng.BuildMultiGPSyncPlan(targetRaceID, forceAll)
	if err != nil {
		writeEngineError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, plan)
}

func (s *Server) handleMultiGPMarkSynced(w http.ResponseWriter, r *http.Request) {
	rawID := r.PathValue("sessionId")
	eng := s.activeEngine()
	targetRaceID, ok := resolveRaceTargetID(w, eng, rawID)
	if !ok {
		return
	}
	var body tracker.MultiGPMarkSyncedParams
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if targetRaceID != "" {
		body.RaceID = targetRaceID
	}
	if _, err := eng.MarkMultiGPSynced(body.RaceID, body.SyncedHeatIDs, body.OverallSynced, body); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logUserAction("Race", "Synced MultiGP results for race id=%s (heats=%d, overall=%v)", body.RaceID, len(body.SyncedHeatIDs), body.OverallSynced)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

// --- Simulator Singleton & Sub-resources (`/v1/sim`) ---

func (s *Server) handleGetSim(w http.ResponseWriter, _ *http.Request) {
	snap := s.simulator.Snapshot()
	writeJSON(w, http.StatusOK, map[string]any{
		"running":  s.simulator.IsRunning(),
		"simState": snap,
	})
}

func (s *Server) handlePatchSim(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Running         *bool  `json:"running,omitempty"`
		SpeedMultiplier *int   `json:"speedMultiplier,omitempty"`
		TrackWalker     *bool  `json:"trackWalker,omitempty"`
		Seed            *int64 `json:"seed,omitempty"`
		ClearTrack      *bool  `json:"clearTrack,omitempty"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.Seed != nil {
		s.simulator.SetSeed(*body.Seed)
	}
	if body.ClearTrack != nil && *body.ClearTrack {
		s.simulator.ClearTrack()
	}
	if body.Running != nil && s.simulator.IsRunning() != *body.Running {
		s.simulator.SetRunning(*body.Running)
		if *body.Running {
			s.logSimAction("", "Simulation mode ENABLED")
		} else {
			s.logRealAction("Server", "Simulation mode DISABLED (active workspace=real hardware)")
		}
		if s.hooks.OnModeChanged != nil {
			s.hooks.OnModeChanged(*body.Running)
		}
	}
	if body.SpeedMultiplier != nil {
		s.simulator.SetSpeedMultiplier(*body.SpeedMultiplier)
		s.logSimAction("", "Playback speed set to %dx", *body.SpeedMultiplier)
	}
	if body.TrackWalker != nil {
		s.simulator.SetTrackWalker(*body.TrackWalker)
		s.logSimAction("", "Track walk set to %v", *body.TrackWalker)
	}
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handleSimPackBurst(w http.ResponseWriter, r *http.Request) {
	if err := decodeOptionalJSONBody(r, &struct{}{}); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	s.simulator.TriggerPackBurst()
	s.logSimAction("", "Triggered synchronized flight pack burst")
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

// handleSimSeedUx serves `POST /v1/sim:seedUx`: switches to Simulator mode (1x)
// and hydrates the pre-generated UX verification dataset (races, Confirmed & Review heats
// with full RSSI traces, and Practice session with `.rfbin` trace, directed by OneEye).
func (s *Server) handleSimSeedUx(w http.ResponseWriter, r *http.Request) {
	if err := decodeOptionalJSONBody(r, &struct{}{}); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if s.simulator != nil {
		s.simulator.SetSpeedMultiplier(1)
		s.simulator.Start()
		s.simulator.SetRunning(true)
	}
	s.simEngine.SeedUXSimDataset()
	s.logSimAction("", "Hydrated pre-generated UX verification simulator dataset")
	rs := s.simEngine.RaceSnapshot()
	pm := s.simEngine.PracticeSnapshot()
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":          true,
		"workspace":   "sim",
		"activeRace":  rs.Config.EventName,
		"raceCount":   len(s.simEngine.EventSnapshot().Races),
		"practiceCnt": len(pm.Sessions),
	})
}

// handleSimPilotCustomAction serves `POST /v1/sim/pilots/{slotIndex}:action`.
func (s *Server) handleSimPilotCustomAction(w http.ResponseWriter, r *http.Request) {
	rawSlot, customVerb, ok := cutCustomActionPathValue(w, r, "slotIndex", "")
	if !ok {
		return
	}
	if customVerb != "action" {
		writeErrorJSON(w, http.StatusNotFound, fmt.Sprintf("unknown simulated pilot custom method %q", customVerb))
		return
	}
	slotIndex, ok := parsePositiveIntString(w, "slotIndex", rawSlot)
	if !ok {
		return
	}
	var body struct {
		Action string `json:"action"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	s.simulator.TriggerPilotAction(slotIndex, body.Action)
	if eng := s.activeEngine(); eng != nil && eng.IsPilotRadioOnline(slotIndex) {
		switch body.Action {
		case "launch", "resume", "refill-launch":
			eng.SetPilotRadioHeartbeat(slotIndex, true)
		case "pause", "break", "pit", "crash":
			eng.SetPilotRadioHeartbeat(slotIndex, false)
		}
	}
	s.logSimAction("Pilot", "Triggered pilot slot=%d action=%s", slotIndex, body.Action)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handleCreateSimTimer(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Role  string `json:"role,omitempty"`
		Label string `json:"label,omitempty"`
	}
	if err := decodeOptionalJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	createdID, err := s.simulator.AddTimer(body.Role, body.Label)
	if err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("Timers", "Added simulated board timer=#%d (role=%s, label=%q)", createdID, body.Role, body.Label)
	w.Header().Set("Location", fmt.Sprintf("/v1/sim/slaprf/timers/%d", createdID))
	writeJSON(w, http.StatusCreated, s.buildFullStateResponse())
}

func (s *Server) handleResetSimTimers(w http.ResponseWriter, r *http.Request) {
	if err := decodeOptionalJSONBody(r, &struct{}{}); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	s.simulator.ResetTimersAndTrackToDefault()
	s.logSimAction("Timers", "Reset simulated boards and track to defaults")
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

// handlePatchSimTimer updates stored diagnostic state on a simulated timer (`PATCH /v1/sim/slaprf/timers/{timerId}`).
func (s *Server) handlePatchSimTimer(w http.ResponseWriter, r *http.Request) {
	timerID, ok := parseUint8PathValue(w, r, "timerId")
	if !ok {
		return
	}
	var body struct {
		Diag *struct {
			RFEnabled     bool  `json:"rfEnabled"`
			EmergencyMode bool  `json:"emergencyMode"`
			ScanLive      bool  `json:"scanLive"`
			ChanMask      uint8 `json:"chanMask"`
		} `json:"diag,omitempty"`
		RFEnabled     *bool  `json:"rfEnabled,omitempty"`
		EmergencyMode *bool  `json:"emergencyMode,omitempty"`
		ScanLive      *bool  `json:"scanLive,omitempty"`
		ChanMask      *uint8 `json:"chanMask,omitempty"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.Diag != nil {
		s.simulator.SetTimerDiagState(timerID, body.Diag.RFEnabled, body.Diag.EmergencyMode, body.Diag.ScanLive, body.Diag.ChanMask)
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}
	if body.RFEnabled != nil && body.EmergencyMode != nil && body.ScanLive != nil && body.ChanMask != nil {
		s.simulator.SetTimerDiagState(timerID, *body.RFEnabled, *body.EmergencyMode, *body.ScanLive, *body.ChanMask)
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}
	writeErrorJSON(w, http.StatusBadRequest, "PATCH /v1/sim/slaprf/timers/{timerId} expects diagnostic fields; use POST /v1/sim/slaprf/timers/{timerId}:action for imperative board actions")
}

// handleSimTimerCustomAction serves `POST /v1/sim/slaprf/timers/{timerId}:action` (or `:togglePower`, `:erase`, `:flash`).
func (s *Server) handleSimTimerCustomAction(w http.ResponseWriter, r *http.Request) {
	rawTimerID, customVerb, ok := cutCustomActionPathValue(w, r, "timerId", "PATCH, DELETE")
	if !ok {
		return
	}
	timerID, ok := parseUint8String(w, "timerId", rawTimerID)
	if !ok {
		return
	}
	var body struct {
		Action          string `json:"action,omitempty"`
		Role            string `json:"role,omitempty"`
		Label           string `json:"label,omitempty"`
		Fingerprint     string `json:"fingerprint,omitempty"`
		FirmwareVersion string `json:"firmwareVersion,omitempty"`
	}
	if err := decodeOptionalJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	op := strings.TrimSpace(body.Action)
	switch customVerb {
	case "togglePower":
		op = "toggle-power"
	case "erase":
		op = "erase"
	case "flash":
		op = "flash"
	case "action":
	default:
		writeErrorJSON(w, http.StatusNotFound, fmt.Sprintf("unknown simulated timer custom method %q", customVerb))
		return
	}
	switch op {
	case "toggle-power":
		s.simulator.ToggleTimerPower(timerID)
	case "erase":
		if err := s.simulator.EraseBoard(timerID); err != nil {
			writeEngineError(w, err)
			return
		}
	case "flash":
		if err := s.simulator.FlashBoard(timerID, body.Role, body.Label, body.Fingerprint, body.FirmwareVersion); err != nil {
			writeEngineError(w, err)
			return
		}
	default:
		writeErrorJSON(w, http.StatusBadRequest, fmt.Sprintf("unknown simulated timer action %q", op))
		return
	}
	s.logSimAction("Timers", "Board timer=#%d action=%s", timerID, op)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handleDeleteSimTimer(w http.ResponseWriter, r *http.Request) {
	timerID, ok := parseUint8PathValue(w, r, "timerId")
	if !ok {
		return
	}
	if err := s.simulator.DeleteTimer(timerID); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("Timers", "Deleted simulated board timer=#%d", timerID)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handleGetSimTimerRSSI(w http.ResponseWriter, r *http.Request) {
	timerID, ok := parseUint8PathValue(w, r, "timerId")
	if !ok {
		return
	}
	rssi, found := s.simulator.TimerRSSI(timerID)
	if !found {
		writeJSON(w, http.StatusOK, map[string]any{"rssi": nil})
		return
	}
	out := make([]float32, len(rssi))
	copy(out, rssi[:])
	writeJSON(w, http.StatusOK, map[string]any{"rssi": out})
}

func (s *Server) handleSimUSBHellos(w http.ResponseWriter, _ *http.Request) {
	raw := s.simulator.BuildHubHelloStream()
	w.Header().Set("Content-Type", "application/octet-stream")
	w.WriteHeader(http.StatusOK)
	if len(raw) > 0 {
		_, _ = w.Write(raw)
	}
}

type simPoeBridgeState struct {
	bootAt        time.Time
	dhcp          bool
	ip            string
	netmask       string
	gateway       string
	staticIP      string
	staticNetmask string
	staticGateway string
	baud          int
	dtr           bool
	rts           bool
	rxResetBytes  uint64
	txResetBytes  uint64
}

func defaultSimPoeBridgeState() simPoeBridgeState {
	return simPoeBridgeState{
		bootAt:        time.Now(),
		dhcp:          true,
		ip:            "192.168.1.110",
		netmask:       "255.255.255.0",
		gateway:       "192.168.1.1",
		staticIP:      "192.168.1.110",
		staticNetmask: "255.255.255.0",
		staticGateway: "192.168.1.1",
		baud:          115200,
		dtr:           true,
		rts:           false,
	}
}

func (s *Server) snapshotSimPoeBridge() map[string]any {
	timers := s.simEngine.DetectedTimersSnapshot()
	hubLabel := "H1"
	hubFP := "A1B2C3D4"
	hubOnline := true
	for _, tm := range timers {
		if tm.IsHub {
			if tm.TimerLabel != "" {
				hubLabel = tm.TimerLabel
			}
			if tm.Fingerprint != "" {
				hubFP = tm.Fingerprint
			}
			hubOnline = tm.Online
			break
		}
	}

	s.simPoeMu.Lock()
	st := s.simPoe
	if st.bootAt.IsZero() {
		st = defaultSimPoeBridgeState()
		s.simPoe = st
	}
	s.simPoeMu.Unlock()

	upMs := uint64(time.Since(st.bootAt).Milliseconds())
	rawRx := upMs * 4
	rawTx := upMs / 5
	rxBytes := uint64(0)
	if rawRx > st.rxResetBytes {
		rxBytes = rawRx - st.rxResetBytes
	}
	txBytes := uint64(0)
	if rawTx > st.txResetBytes {
		txBytes = rawTx - st.txResetBytes
	}
	ep := fmt.Sprintf("%s:5480", st.ip)

	return map[string]any{
		"host":          st.ip,
		"port":          5480,
		"endpoint":      ep,
		"board":         "ESP32-P4-WIFI6-POE-ETH",
		"fp":            hubFP,
		"label":         hubLabel,
		"fw":            domain.LatestFirmwareVersion,
		"bridgeFw":      "0.2.0",
		"upMs":          upMs,
		"usbConnected":  hubOnline,
		"usbVid":        "303A",
		"usbPid":        "1001",
		"baud":          st.baud,
		"dtr":           st.dtr,
		"rts":           st.rts,
		"ip":            st.ip,
		"netmask":       st.netmask,
		"gateway":       st.gateway,
		"staticIp":      st.staticIP,
		"staticNetmask": st.staticNetmask,
		"staticGateway": st.staticGateway,
		"mac":           "AA:BB:CC:54:80:01",
		"linkUp":        true,
		"linkSpeedMbps": 100,
		"fullDuplex":    true,
		"dhcp":          st.dhcp,
		"tcpConnected":  false,
		"tcpClients":    0,
		"maxClients":    1,
		"tcpPeer":       "",
		"rxBytes":       rxBytes,
		"txBytes":       txBytes,
		"connected":     false,
		"verified":      true,
	}
}

func (s *Server) handleSimSlapRFNetDiscover(w http.ResponseWriter, _ *http.Request) {
	dev := s.snapshotSimPoeBridge()
	if s.activeEngine().TimingHardwareMode() == domain.HardwareModeSlapRFWiFi {
		fp, _ := dev["fp"].(string)
		lbl, _ := dev["label"].(string)
		if lbl == "" {
			lbl = "H1"
		}
		suffix := "SIM1"
		if len(fp) >= 4 {
			suffix = fp[len(fp)-4:]
		}
		wifiDev := map[string]any{
			"host":         "192.168.4.1",
			"port":         5480,
			"endpoint":     "192.168.4.1:5480",
			"transport":    "wifi",
			"ssid":         fmt.Sprintf("SlapRF-%s-%s", lbl, suffix),
			"channel":      1,
			"stations":     1,
			"subs":         0,
			"board":        "XIAO-ESP32-C5",
			"fp":           fp,
			"label":        lbl,
			"fw":           domain.LatestFirmwareVersion,
			"usbConnected": true,
			"maxClients":   1,
			"tcpConnected": false,
			"connected":    false,
			"verified":     true,
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"subnet":  "192.168.4.0/24 (Simulated Wi-Fi Hub AP)",
			"devices": []map[string]any{wifiDev},
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"subnet":  "192.168.1.0/24 (Simulated LAN)",
		"devices": []map[string]any{dev},
	})
}

func (s *Server) handleSimSlapRFNetBridgeStatus(w http.ResponseWriter, _ *http.Request) {
	dev := s.snapshotSimPoeBridge()
	ep, _ := dev["endpoint"].(string)
	writeJSON(w, http.StatusOK, map[string]any{
		"target":        ep,
		"activeTarget":  ep,
		"connectedSlot": 0,
		"subnet":        "192.168.1.0/24 (Simulated LAN)",
		"bridge":        dev,
		"devices":       []map[string]any{dev},
		"error":         "",
	})
}

func (s *Server) handleSimSlapRFNetBridgeAction(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeErrorJSON(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}
	var req struct {
		Target  string `json:"target"`
		Action  string `json:"action"`
		Baud    int    `json:"baud"`
		DHCP    *bool  `json:"dhcp"`
		IP      string `json:"ip"`
		Netmask string `json:"netmask"`
		Gateway string `json:"gateway"`
		DTR     *bool  `json:"dtr"`
		RTS     *bool  `json:"rts"`
	}
	if err := decodeJSONBody(r, &req); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, "invalid JSON request body")
		return
	}

	action := strings.ToLower(strings.TrimSpace(req.Action))
	var msg string

	s.simPoeMu.Lock()
	if s.simPoe.bootAt.IsZero() {
		s.simPoe = defaultSimPoeBridgeState()
	}
	switch action {
	case "baud":
		if req.Baud < 1200 || req.Baud > 4000000 {
			s.simPoeMu.Unlock()
			writeErrorJSON(w, http.StatusBadRequest, "baud rate must be between 1200 and 4000000")
			return
		}
		s.simPoe.baud = req.Baud
		msg = fmt.Sprintf("USB-A baud rate set to %d.", req.Baud)
	case "lines":
		if req.DTR == nil && req.RTS == nil {
			s.simPoeMu.Unlock()
			writeErrorJSON(w, http.StatusBadRequest, "specify dtr or rts")
			return
		}
		if req.DTR != nil {
			s.simPoe.dtr = *req.DTR
		}
		if req.RTS != nil {
			s.simPoe.rts = *req.RTS
		}
		msg = "USB-A serial control lines updated."
	case "reset-usb":
		s.simPoe.dtr = true
		s.simPoe.rts = false
		msg = "Reset pulse sent to attached USB-A device."
	case "reset-counters":
		upMs := uint64(time.Since(s.simPoe.bootAt).Milliseconds())
		s.simPoe.rxResetBytes = upMs * 4
		s.simPoe.txResetBytes = upMs / 5
		msg = "USB-A serial traffic counters cleared."
	case "netcfg":
		useDHCP := true
		if req.DHCP != nil {
			useDHCP = *req.DHCP
		}
		if useDHCP {
			s.simPoe.dhcp = true
			s.simPoe.ip = "192.168.1.110"
			s.simPoe.netmask = "255.255.255.0"
			s.simPoe.gateway = "192.168.1.1"
			msg = "Network mode set to automatic DHCP + Link-Local."
		} else {
			ip := strings.TrimSpace(req.IP)
			mask := strings.TrimSpace(req.Netmask)
			gw := strings.TrimSpace(req.Gateway)
			if mask == "" {
				mask = "255.255.255.0"
			}
			if gw == "" {
				gw = "0.0.0.0"
			}
			if ip == "" || strings.Count(ip, ".") != 3 {
				s.simPoeMu.Unlock()
				writeErrorJSON(w, http.StatusBadRequest, "enter a valid IPv4 address (for example 192.168.1.110)")
				return
			}
			s.simPoe.dhcp = false
			s.simPoe.ip = ip
			s.simPoe.netmask = mask
			s.simPoe.gateway = gw
			s.simPoe.staticIP = ip
			s.simPoe.staticNetmask = mask
			s.simPoe.staticGateway = gw
			msg = fmt.Sprintf("Static IPv4 %s (%s) saved and applied.", ip, mask)
		}
	case "reboot":
		s.simPoe.bootAt = time.Now()
		s.simPoe.rxResetBytes = 0
		s.simPoe.txResetBytes = 0
		msg = "Rebooted simulated PoE Bridge."
	default:
		s.simPoeMu.Unlock()
		writeErrorJSON(w, http.StatusBadRequest, fmt.Sprintf("unsupported PoE Bridge action %q", req.Action))
		return
	}
	s.simPoeMu.Unlock()

	dev := s.snapshotSimPoeBridge()
	ep, _ := dev["endpoint"].(string)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"action":  action,
		"target":  ep,
		"message": msg,
		"bridge":  dev,
	})
}

func (s *Server) handleSimLapRFDiscover(w http.ResponseWriter, _ *http.Request) {
	type discoveredItem struct {
		Host      string `json:"host"`
		Port      int    `json:"port"`
		Label     string `json:"label"`
		TimerID   uint8  `json:"timerId"`
		Connected bool   `json:"connected"`
		VoltageMv uint16 `json:"voltageMv"`
	}
	units := s.simulator.DiscoverSimLapRFUnits()
	devices := make([]discoveredItem, 0, len(units))
	for _, u := range units {
		devices = append(devices, discoveredItem{
			Host:      u.Host,
			Port:      u.Port,
			Label:     u.Label,
			TimerID:   u.TimerID,
			Connected: u.Connected,
			VoltageMv: u.VoltageMv,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"subnet":  "192.168.1.0/24 (Simulated LAN)",
		"devices": devices,
	})
}

func (s *Server) handleCreateSimLapRFUnit(w http.ResponseWriter, r *http.Request) {
	var req ingest.SimLapRFActionRequest
	if err := decodeOptionalJSONBody(r, &req); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.Action == "" {
		if strings.TrimSpace(req.Host) != "" {
			req.Action = "connect-host"
		} else {
			req.Action = "add"
		}
	}
	if _, err := s.simulator.ApplyLapRFAction(req); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("LapRF", "Unit action=%s host=%q port=%d label=%q", req.Action, req.Host, req.Port, req.Label)
	w.Header().Set("Location", "/v1/sim/laprf/timers")
	writeJSON(w, http.StatusCreated, s.buildFullStateResponse())
}

func (s *Server) handleResetSimLapRFUnits(w http.ResponseWriter, r *http.Request) {
	if err := decodeOptionalJSONBody(r, &struct{}{}); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if _, err := s.simulator.ApplyLapRFAction(ingest.SimLapRFActionRequest{Action: "reset"}); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("LapRF", "Reset simulated LapRF 8-Way units to defaults")
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handlePatchSimLapRFUnit(w http.ResponseWriter, r *http.Request) {
	timerID, ok := parseUint8PathValue(w, r, "timerId")
	if !ok {
		return
	}
	var req ingest.SimLapRFActionRequest
	if err := decodeJSONBody(r, &req); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	req.TimerID = timerID
	req.Action = "update"
	if _, err := s.simulator.ApplyLapRFAction(req); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("LapRF", "Updated simulated LapRF unit timer=#%d", timerID)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handleSimLapRFUnitCustomAction(w http.ResponseWriter, r *http.Request) {
	rawTimerID, customVerb, ok := cutCustomActionPathValue(w, r, "timerId", "PATCH, DELETE")
	if !ok {
		return
	}
	if customVerb != "action" {
		writeErrorJSON(w, http.StatusNotFound, fmt.Sprintf("unknown simulated LapRF custom method %q", customVerb))
		return
	}
	timerID, ok := parseUint8String(w, "timerId", rawTimerID)
	if !ok {
		return
	}
	var req ingest.SimLapRFActionRequest
	if err := decodeJSONBody(r, &req); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	req.TimerID = timerID
	if _, err := s.simulator.ApplyLapRFAction(req); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("LapRF", "Unit timer=#%d action=%s", timerID, req.Action)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handleDeleteSimLapRFUnit(w http.ResponseWriter, r *http.Request) {
	timerID, ok := parseUint8PathValue(w, r, "timerId")
	if !ok {
		return
	}
	if _, err := s.simulator.ApplyLapRFAction(ingest.SimLapRFActionRequest{
		Action:  "delete",
		TimerID: timerID,
	}); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("LapRF", "Deleted simulated LapRF unit timer=#%d", timerID)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handleSimRHDiscover(w http.ResponseWriter, _ *http.Request) {
	type discoveredRHItem struct {
		Transport     string `json:"transport,omitempty"`
		PortName      string `json:"portName,omitempty"`
		BaudRate      int    `json:"baudRate,omitempty"`
		APILevel      int    `json:"apiLevel,omitempty"`
		Host          string `json:"host"`
		Port          int    `json:"port"`
		Label         string `json:"label"`
		TimerID       uint8  `json:"timerId"`
		Connected     bool   `json:"connected"`
		NodeCount     int    `json:"nodeCount"`
		ServerVersion string `json:"serverVersion"`
		Verified      bool   `json:"verified"`
	}
	units := s.simulator.DiscoverSimRotorHazardUnits()
	devices := make([]discoveredRHItem, 0, len(units))
	for _, u := range units {
		devices = append(devices, discoveredRHItem{
			Transport:     u.Transport,
			PortName:      u.PortName,
			BaudRate:      u.BaudRate,
			APILevel:      u.APILevel,
			Host:          u.Host,
			Port:          u.Port,
			Label:         u.Label,
			TimerID:       u.TimerID,
			Connected:     u.Connected,
			NodeCount:     u.NodeCount,
			ServerVersion: u.ServerVersion,
			Verified:      true,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"subnet":  "192.168.1.0/24 (Simulated LAN)",
		"devices": devices,
	})
}

func (s *Server) handleCreateSimRHUnit(w http.ResponseWriter, r *http.Request) {
	var req ingest.SimRotorHazardActionRequest
	if err := decodeOptionalJSONBody(r, &req); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.Action == "" {
		if strings.TrimSpace(req.PortName) != "" {
			req.Action = "connect-port"
		} else if strings.TrimSpace(req.Host) != "" {
			req.Action = "connect-host"
		} else {
			req.Action = "add"
		}
	}
	if _, err := s.simulator.ApplyRotorHazardAction(req); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("RotorHazard", "Unit action=%s host=%q portName=%q label=%q", req.Action, req.Host, req.PortName, req.Label)
	w.Header().Set("Location", "/v1/sim/rotorhazard/timers")
	writeJSON(w, http.StatusCreated, s.buildFullStateResponse())
}

func (s *Server) handleResetSimRHUnits(w http.ResponseWriter, r *http.Request) {
	if err := decodeOptionalJSONBody(r, &struct{}{}); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if _, err := s.simulator.ApplyRotorHazardAction(ingest.SimRotorHazardActionRequest{Action: "reset"}); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("RotorHazard", "Reset simulated RotorHazard units to defaults")
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handlePatchSimRHUnit(w http.ResponseWriter, r *http.Request) {
	timerID, ok := parseUint8PathValue(w, r, "timerId")
	if !ok {
		return
	}
	var req ingest.SimRotorHazardActionRequest
	if err := decodeJSONBody(r, &req); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	req.TimerID = timerID
	req.Action = "update"
	if _, err := s.simulator.ApplyRotorHazardAction(req); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("RotorHazard", "Updated simulated RotorHazard unit timer=#%d", timerID)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

// handleSimRHUnitCustomAction serves `POST /v1/sim/rotorhazard/timers/{timerId}:{action|scan}`.
func (s *Server) handleSimRHUnitCustomAction(w http.ResponseWriter, r *http.Request) {
	rawTimerID, customVerb, ok := cutCustomActionPathValue(w, r, "timerId", "PATCH, DELETE")
	if !ok {
		return
	}
	timerID, ok := parseUint8String(w, "timerId", rawTimerID)
	if !ok {
		return
	}

	switch customVerb {
	case "action":
		var req ingest.SimRotorHazardActionRequest
		if err := decodeJSONBody(r, &req); err != nil {
			writeErrorJSON(w, http.StatusBadRequest, err.Error())
			return
		}
		req.TimerID = timerID
		if _, err := s.simulator.ApplyRotorHazardAction(req); err != nil {
			writeEngineError(w, err)
			return
		}
		s.logSimAction("RotorHazard", "Unit timer=#%d action=%s", timerID, req.Action)
		writeJSON(w, http.StatusOK, s.buildFullStateResponse())

	case "scan":
		var body struct {
			Mode  string `json:"mode"` // "once" | "live" | "stop"
			Start int    `json:"start"`
			Stop  int    `json:"stop"`
			Step  int    `json:"step"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			writeErrorJSON(w, http.StatusBadRequest, err.Error())
			return
		}
		if !s.simulator.IsRunning() {
			writeErrorJSON(w, http.StatusConflict, "simulator is not running (use POST /v1/rotorhazard/connections/{timerId}:scan for physical RotorHazard USB devices)")
			return
		}
		mode := strings.ToLower(strings.TrimSpace(body.Mode))
		switch mode {
		case "once":
			pass, err := s.simulator.RunRHUSBScanOnce(timerID, body.Start, body.Stop, body.Step)
			if err != nil {
				writeEngineError(w, err)
				return
			}
			s.logSimAction("RotorHazard", "Spectrum scan mode=once on timer=#%d (%d..%d MHz)", timerID, body.Start, body.Stop)
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "scan": pass})
		case "live":
			if err := s.simulator.SetRHUSBScanLive(timerID, true, body.Start, body.Stop, body.Step); err != nil {
				writeEngineError(w, err)
				return
			}
			s.activeEngine().SetRHDebugStream(timerID, false)
			s.logSimAction("RotorHazard", "Spectrum scan mode=live on timer=#%d (%d..%d MHz)", timerID, body.Start, body.Stop)
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "scanLive": true})
		case "stop":
			if err := s.simulator.SetRHUSBScanLive(timerID, false, body.Start, body.Stop, body.Step); err != nil {
				writeEngineError(w, err)
				return
			}
			s.logSimAction("RotorHazard", "Spectrum scan mode=stop on timer=#%d", timerID)
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "scanLive": false})
		default:
			writeErrorJSON(w, http.StatusBadRequest, "invalid scan mode (expected once, live, or stop)")
		}

	default:
		writeErrorJSON(w, http.StatusNotFound, fmt.Sprintf("unknown simulated RotorHazard custom method %q", customVerb))
	}
}

func (s *Server) handleDeleteSimRHUnit(w http.ResponseWriter, r *http.Request) {
	timerID, ok := parseUint8PathValue(w, r, "timerId")
	if !ok {
		return
	}
	if _, err := s.simulator.ApplyRotorHazardAction(ingest.SimRotorHazardActionRequest{
		Action:  "delete",
		TimerID: timerID,
	}); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("RotorHazard", "Deleted simulated RotorHazard unit timer=#%d", timerID)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handleSimFPVGateDiscover(w http.ResponseWriter, _ *http.Request) {
	type discoveredFPVGateItem struct {
		Transport       string `json:"transport,omitempty"`
		PortName        string `json:"portName,omitempty"`
		BaudRate        int    `json:"baudRate,omitempty"`
		APILevel        int    `json:"apiLevel,omitempty"`
		Host            string `json:"host"`
		Port            int    `json:"port"`
		Label           string `json:"label"`
		TimerID         uint8  `json:"timerId"`
		Connected       bool   `json:"connected"`
		NodeCount       int    `json:"nodeCount"`
		Radio           int    `json:"radio,omitempty"`
		RawMax          int    `json:"rawMax,omitempty"`
		Board           string `json:"board,omitempty"`
		FirmwareVersion string `json:"firmwareVersion,omitempty"`
		Verified        bool   `json:"verified"`
	}
	units := s.simulator.DiscoverSimFPVGateUnits()
	devices := make([]discoveredFPVGateItem, 0, len(units))
	for _, u := range units {
		devices = append(devices, discoveredFPVGateItem{
			Transport:       u.Transport,
			PortName:        u.PortName,
			BaudRate:        u.BaudRate,
			APILevel:        u.APILevel,
			Host:            u.Host,
			Port:            u.Port,
			Label:           u.Label,
			TimerID:         u.TimerID,
			Connected:       u.Connected,
			NodeCount:       u.NodeCount,
			Radio:           u.Radio,
			RawMax:          u.RawMax,
			Board:           u.Board,
			FirmwareVersion: u.FirmwareVersion,
			Verified:        true,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"subnet":  "192.168.7.1 + 192.168.1.0/24 (Simulated FPVGate)",
		"devices": devices,
	})
}

func (s *Server) handleCreateSimFPVGateUnit(w http.ResponseWriter, r *http.Request) {
	var req ingest.SimFPVGateActionRequest
	if err := decodeOptionalJSONBody(r, &req); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.Action == "" {
		if strings.TrimSpace(req.PortName) != "" {
			req.Action = "connect-port"
		} else if strings.TrimSpace(req.Host) != "" {
			req.Action = "connect-host"
		} else {
			req.Action = "add"
		}
	}
	if _, err := s.simulator.ApplyFPVGateAction(req); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("FPVGate", "Unit action=%s host=%q portName=%q label=%q", req.Action, req.Host, req.PortName, req.Label)
	w.Header().Set("Location", "/v1/sim/fpvgate/timers")
	writeJSON(w, http.StatusCreated, s.buildFullStateResponse())
}

func (s *Server) handleResetSimFPVGateUnits(w http.ResponseWriter, r *http.Request) {
	if err := decodeOptionalJSONBody(r, &struct{}{}); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if _, err := s.simulator.ApplyFPVGateAction(ingest.SimFPVGateActionRequest{Action: "reset"}); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("FPVGate", "Reset simulated FPVGate units to defaults")
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handlePatchSimFPVGateUnit(w http.ResponseWriter, r *http.Request) {
	timerID, ok := parseUint8PathValue(w, r, "timerId")
	if !ok {
		return
	}
	var req ingest.SimFPVGateActionRequest
	if err := decodeJSONBody(r, &req); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	req.TimerID = timerID
	req.Action = "update"
	if _, err := s.simulator.ApplyFPVGateAction(req); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("FPVGate", "Updated simulated FPVGate unit timer=#%d", timerID)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

// handleSimFPVGateUnitCustomAction serves `POST /v1/sim/fpvgate/timers/{timerId}:{action|scan}`.
func (s *Server) handleSimFPVGateUnitCustomAction(w http.ResponseWriter, r *http.Request) {
	rawTimerID, customVerb, ok := cutCustomActionPathValue(w, r, "timerId", "PATCH, DELETE")
	if !ok {
		return
	}
	timerID, ok := parseUint8String(w, "timerId", rawTimerID)
	if !ok {
		return
	}

	switch customVerb {
	case "action":
		var req ingest.SimFPVGateActionRequest
		if err := decodeJSONBody(r, &req); err != nil {
			writeErrorJSON(w, http.StatusBadRequest, err.Error())
			return
		}
		req.TimerID = timerID
		if _, err := s.simulator.ApplyFPVGateAction(req); err != nil {
			writeEngineError(w, err)
			return
		}
		s.logSimAction("FPVGate", "Unit timer=#%d action=%s", timerID, req.Action)
		writeJSON(w, http.StatusOK, s.buildFullStateResponse())

	case "scan":
		var body struct {
			Mode  string `json:"mode"` // "once" | "live" | "stop"
			Start int    `json:"start"`
			Stop  int    `json:"stop"`
			Step  int    `json:"step"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			writeErrorJSON(w, http.StatusBadRequest, err.Error())
			return
		}
		if !s.simulator.IsRunning() {
			writeErrorJSON(w, http.StatusConflict, "simulator is not running (use POST /v1/fpvgate/connections/{timerId}:scan for physical FPVGate USB devices)")
			return
		}
		mode := strings.ToLower(strings.TrimSpace(body.Mode))
		switch mode {
		case "once":
			pass, err := s.simulator.RunFPVGateUSBScanOnce(timerID, body.Start, body.Stop, body.Step)
			if err != nil {
				writeEngineError(w, err)
				return
			}
			s.logSimAction("FPVGate", "Spectrum scan mode=once on timer=#%d (%d..%d MHz)", timerID, body.Start, body.Stop)
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "scan": pass})
		case "live":
			if err := s.simulator.SetFPVGateUSBScanLive(timerID, true, body.Start, body.Stop, body.Step); err != nil {
				writeEngineError(w, err)
				return
			}
			s.activeEngine().SetRHDebugStream(timerID, false)
			s.logSimAction("FPVGate", "Spectrum scan mode=live on timer=#%d (%d..%d MHz)", timerID, body.Start, body.Stop)
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "scanLive": true})
		case "stop":
			if err := s.simulator.SetFPVGateUSBScanLive(timerID, false, body.Start, body.Stop, body.Step); err != nil {
				writeEngineError(w, err)
				return
			}
			s.logSimAction("FPVGate", "Spectrum scan mode=stop on timer=#%d", timerID)
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "scanLive": false})
		default:
			writeErrorJSON(w, http.StatusBadRequest, "invalid scan mode (expected once, live, or stop)")
		}

	default:
		writeErrorJSON(w, http.StatusNotFound, fmt.Sprintf("unknown simulated FPVGate custom method %q", customVerb))
	}
}

func (s *Server) handleDeleteSimFPVGateUnit(w http.ResponseWriter, r *http.Request) {
	timerID, ok := parseUint8PathValue(w, r, "timerId")
	if !ok {
		return
	}
	if _, err := s.simulator.ApplyFPVGateAction(ingest.SimFPVGateActionRequest{
		Action:  "delete",
		TimerID: timerID,
	}); err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("FPVGate", "Deleted simulated FPVGate unit timer=#%d", timerID)
	writeJSON(w, http.StatusOK, s.buildFullStateResponse())
}

func (s *Server) handleSimMultiGPWebService(w http.ResponseWriter, r *http.Request) {
	s.simulator.SyncMultiGPPilotPool()
	subPath := r.PathValue("subPath")
	if subPath == "" {
		subPath = strings.TrimPrefix(r.URL.Path, "/v1/sim/multigp/")
	}
	s.simulator.MultiGPBackend().ServeWebServiceHTTP(w, r, subPath)
}

func (s *Server) handleGetSimMultiGPAdmin(w http.ResponseWriter, _ *http.Request) {
	s.simulator.SyncMultiGPPilotPool()
	writeJSON(w, http.StatusOK, s.simulator.MultiGPBackend().ExportState())
}

func (s *Server) handleSimMultiGPAdminAction(w http.ResponseWriter, r *http.Request) {
	s.simulator.SyncMultiGPPilotPool()
	var req multigp.SimAdminAction
	if err := decodeJSONBody(r, &req); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	updated, err := s.simulator.MultiGPBackend().ApplyAdminAction(req)
	if err != nil {
		writeEngineError(w, err)
		return
	}
	s.logSimAction("MultiGP", "Admin action=%s", req.Action)
	writeJSON(w, http.StatusOK, updated)
}
