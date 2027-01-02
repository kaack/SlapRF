package api

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"sort"
	"strconv"
	"strings"
	"time"

	"slaprf/internal/domain"
	"slaprf/internal/elrsosd"
	"slaprf/internal/race"
	"slaprf/internal/tracker"
	"slaprf/tools/edgetx"
)

// RadioDirectorFrameLen is the fixed 54-byte binary payload size exchanged over CRSF `0x2D`
// (`dest=0xEA, orig=0xCE`, max 56 payload bytes per 64-byte CRSF frame) with EdgeTX Lua handsets.
const RadioDirectorFrameLen = 54

const (
	radioBFFMagic0 uint8 = 'S'  // 0x53
	radioBFFCmdV   uint8 = 0x12 // Uplink command frame (EdgeTX Lua -> Backpack -> Go)

	// Downlink 54-byte binary page IDs (`pkt[1]`)
	radioPageRaceDirRun     uint8 = 0x11 // SlapRF_RaceDir.lua: RUN & MARSHAL
	radioPageRaceDirHeats   uint8 = 0x12 // SlapRF_RaceDir.lua: HEATS & On-Deck preview
	radioPagePracDirLive    uint8 = 0x13 // SlapRF_PracDir.lua: LIVE & CHANS
	radioPagePracDirLaps    uint8 = 0x14 // SlapRF_PracDir.lua: LAPS & Track Rules
	radioPagePracPilotMain  uint8 = 0x15 // SlapRF_PracPilot.lua: MY LAPS & PICK CH
	radioPagePracPilotHist  uint8 = 0x16 // SlapRF_PracPilot.lua: HISTORY (My Recent + Fastest)
	radioPageRacePilotMain  uint8 = 0x17 // SlapRF_RacePilot.lua: MY RACE (Alerts + Ready + VTX)
	radioPageRacePilotBoard    uint8 = 0x18 // SlapRF_RacePilot.lua: BOARD (ZippyQ 3x4 Self-Slot Matrix)
	radioPageRacePilotStats    uint8 = 0x19 // SlapRF_RacePilot.lua: STATS (Standings & Cutline)
	radioPagePilotClaimUID     uint8 = 0x1A // First-run Pilot Callsign Claim screen
	radioPageRaceMarshalRssi   uint8 = 0x1B // SlapRF_RaceDir.lua: MARSHAL 52-bin RSSI Waveform & Peak Pins
	radioPageDirSessions       uint8 = 0x1C // Director Setup Wizard: Race Event & Practice Session Directory
	radioPageRaceDirHeatFull   uint8 = 0x1D // SlapRF_RaceDir.lua (Color): Full 9-char callsign 4-seat single-heat card
	radioPageError             uint8 = 0x1E // Downlink modal error frame returned when an action fails
	radioPageLiveSignals       uint8 = 0x1F // Downlink live Start/Finish gate 10 Hz RSSI oscilloscope frame
	radioPageStandingsNames    uint8 = 0x21 // Full 11-char Standings callsign hydration (4 rows x 12 bytes)
	radioPageMax               uint8 = 0x21

	// radioHeartbeatOffBit is toggled by EdgeTX Lua handsets on CMD_POLL offset every 1.0s
	// to force SlapRF-Link 1.0 backpacks to bypass their RAM frame cache and perform a live
	// HTTP GET /v1/radio/frame round-trip without colliding with 0x80 Marshal RSSI or 0..31 offsets.
	radioHeartbeatOffBit uint8 = 0x40
	// radioArmedOffBit is set on Pilot page (0x15..0x1A) CMD_POLL offsets whenever the handset's
	// ExpressLRS CH5 arm switch is active (getValue("ch5") > 150), driving shared-channel attribution.
	radioArmedOffBit uint8 = 0x20
)

const (
	radioAlertNone    uint8 = 0
	radioAlertOnDeck  uint8 = 1
	radioAlertUpNow   uint8 = 2
	radioAlertVtxPush uint8 = 3
	radioAlertEStop   uint8 = 4
)

const (
	radioBFFFlagRaceMode       uint8 = 1 << 0
	radioBFFFlagClockRunning   uint8 = 1 << 1
	radioBFFFlagClockCountdown uint8 = 1 << 2
	radioBFFFlagCanStart       uint8 = 1 << 3
	radioBFFFlagCanStop        uint8 = 1 << 4
	radioBFFFlagCanConfirmNext uint8 = 1 << 5
	radioBFFFlagHasPrevHeat    uint8 = 1 << 6
	radioBFFFlagHasNextHeat    uint8 = 1 << 7
)

const (
	radioBFFPhaseIdle      uint8 = 0
	radioBFFPhaseReady     uint8 = 1
	radioBFFPhaseCountdown uint8 = 2
	radioBFFPhaseRunning   uint8 = 3
	radioBFFPhasePaused    uint8 = 4
	radioBFFPhaseFinished  uint8 = 5
	radioBFFPhaseConfirmed uint8 = 6
	radioBFFPhaseEStop     uint8 = 7
)

// RadioDirectorSeatDTO is the structured representation of each 9-byte seat slot inside page 0x11.
type RadioDirectorSeatDTO struct {
	Slot  int    `json:"slot"`
	Name  string `json:"name"`
	Band  uint8  `json:"band"`
	Ch    uint8  `json:"ch"`
	Ready bool   `json:"ready"`
	Pos   uint8  `json:"pos,omitempty"` // 1..4 live/final heat rank (0 = unranked/staged)
	Laps  uint8  `json:"laps"`
	Fin   bool   `json:"fin"`
	Code  uint16 `json:"code"` // centiseconds (1..65530), 0=none, 65535=DNF, 65534=DQ, 65533=DNS
}

// RadioDirectorStateResponse models page 0x11 / default diagnostic JSON (`?format=json`).
type RadioDirectorStateResponse struct {
	Mode       domain.OperatingMode   `json:"mode"`
	Flags      uint8                  `json:"flags"`
	Phase      uint8                  `json:"phase"`
	ClockSec      uint16                 `json:"clockSec"`
	ClockTenths   uint16                 `json:"clockTenths,omitempty"`
	AckSeq     uint8                  `json:"ackSeq"`
	TargetLaps uint8                  `json:"targetLaps"`
	Label      string                 `json:"label"`
	HeatIndex  uint8                  `json:"heatIndex"`
	HeatTotal  uint8                  `json:"heatTotal"`
	TotalLaps  uint16                 `json:"totalLaps"`
	IsOpenQual    bool                   `json:"isOpenQual"`
	RaceLifecycle uint8                  `json:"raceLifecycle"` // 0=Active, 1=Paused, 2=Emergency, 3=Completed
	Seats         []RadioDirectorSeatDTO `json:"seats"`
}

// RadioDirectorActionRequest is accepted when `POST /v1/radio:frame` is called with JSON
// (`Content-Type: application/json`) or `?encoding=hex` (`{"hex":"5312..."}`).
type RadioDirectorActionRequest struct {
	Hex     string `json:"hex,omitempty"`
	Page    uint8  `json:"page,omitempty"`
	Seq     uint8  `json:"seq,omitempty"`
	Cmd     uint8  `json:"cmd"`
	Arg     uint8  `json:"arg,omitempty"`
	Arg1    uint8  `json:"arg1,omitempty"`
	Payload string `json:"payload,omitempty"`
}

func (s *Server) ensureRadioMapsLocked() {
	if s.radioLastExecByID == nil {
		s.radioLastExecByID = make(map[string]uint8)
	}
	if s.radioLastAckByID == nil {
		s.radioLastAckByID = make(map[string]uint8)
	}
	if s.radioErrSeqByID == nil {
		s.radioErrSeqByID = make(map[string]uint8)
	}
	if s.radioHistBaseByID == nil {
		s.radioHistBaseByID = make(map[string]uint16)
	}
	if s.radioLastErrSeqByID == nil {
		s.radioLastErrSeqByID = make(map[string]uint8)
	}
	if s.radioLastErrPktByID == nil {
		s.radioLastErrPktByID = make(map[string][RadioDirectorFrameLen]byte)
	}
	if s.radioPageByID == nil {
		s.radioPageByID = make(map[string]uint8)
	}
	if s.radioPilotAppByID == nil {
		s.radioPilotAppByID = make(map[string]uint8)
	}
	if s.radioOffsetByID == nil {
		s.radioOffsetByID = make(map[string]uint8)
	}
	if s.radioReadyBySeat == nil {
		s.radioReadyBySeat = make(map[string]bool)
	}
	if s.radioUidToSlot == nil {
		s.radioUidToSlot = make(map[string]int)
	}
	if s.radioPitSavedCh == nil {
		s.radioPitSavedCh = make(map[int]uint8)
	}
	if s.radioVtxPushBySlot == nil {
		s.radioVtxPushBySlot = make(map[int]uint8)
	}
	if s.radioClaimFilter == nil {
		s.radioClaimFilter = make(map[string]string)
	}
	if s.radioRosterFilter == nil {
		s.radioRosterFilter = make(map[string]string)
	}
	if s.radioRosterActiveOnly == nil {
		s.radioRosterActiveOnly = make(map[string]bool)
	}
	if s.radioRaceRosterFilter == nil {
		s.radioRaceRosterFilter = make(map[string]string)
	}
	if s.radioRaceRosterScope == nil {
		s.radioRaceRosterScope = make(map[string]uint8)
	}
	if s.radioRaceQueueFilter == nil {
		s.radioRaceQueueFilter = make(map[string]string)
	}
	if s.radioRaceQueueScope == nil {
		s.radioRaceQueueScope = make(map[string]uint8)
	}
	if s.radioReviewHeatByID == nil {
		s.radioReviewHeatByID = make(map[string]string)
	}
	if s.radioReviewWinPage == nil {
		s.radioReviewWinPage = make(map[string]uint8)
	}
	if s.radioDirRaceByID == nil {
		s.radioDirRaceByID = make(map[string]string)
	}
	if s.radioDirPracByID == nil {
		s.radioDirPracByID = make(map[string]string)
	}
	if s.radioInDirView == nil {
		s.radioInDirView = make(map[string]bool)
	}
	if s.radioPracReviewSlot == nil {
		s.radioPracReviewSlot = make(map[string]int)
	}
	if s.radioPracReviewWinPage == nil {
		s.radioPracReviewWinPage = make(map[string]uint8)
	}
	if s.radioPracReviewWinCrossIDs == nil {
		s.radioPracReviewWinCrossIDs = make(map[string][]uint64)
	}
}

func radioClientKey(uid string) string {
	if uid == "" {
		return "_default"
	}
	return uid
}

func normalizeRadioClientID(r *http.Request) (cid string, isFly bool) {
	if r == nil {
		return "", false
	}
	raw := strings.TrimSpace(r.Header.Get("X-SlapRF-Client"))
	if raw == "" {
		raw = strings.TrimSpace(r.URL.Query().Get("cid"))
	}
	if raw == "" {
		return "", false
	}
	var b strings.Builder
	for i := 0; i < len(raw) && b.Len() < 32; i++ {
		c := raw[i]
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_' {
			b.WriteByte(c)
		}
	}
	cid = b.String()
	low := strings.ToLower(cid)
	isFly = low == "fly" || strings.HasPrefix(low, "fly-") || strings.HasPrefix(low, "fly_")
	return cid, isFly
}

// isPassiveArmPollClientID reports whether cid identifies a software client (`SlapRF Fly` or
// `edgetx-sim`) whose passive BFF frame polls must preserve the engine's singleton armed state
// rather than overwriting it from offset bit 0x20. Explicit arm/disarm changes from these
// clients arrive via `CMD 0x4C` (`PILOT_ARM_STATE`).
func isPassiveArmPollClientID(cid string) bool {
	if cid == "" {
		return false
	}
	low := strings.ToLower(cid)
	return low == "fly" ||
		strings.HasPrefix(low, "fly-") ||
		strings.HasPrefix(low, "fly_") ||
		low == "edgetx-sim" ||
		strings.HasPrefix(low, "edgetx-sim-") ||
		strings.HasPrefix(low, "edgetx_sim")
}

func radioSessionClientKey(uid, cid string) string {
	base := radioClientKey(uid)
	if cid == "" {
		return base
	}
	return base + "#" + cid
}

func isFlySessionKey(sessionKey string) bool {
	idx := strings.IndexByte(sessionKey, '#')
	if idx < 0 {
		return false
	}
	cid := strings.ToLower(strings.TrimSpace(sessionKey[idx+1:]))
	return cid == "fly" || strings.HasPrefix(cid, "fly-") || strings.HasPrefix(cid, "fly_")
}

func (s *Server) setRadioInDirView(uid string, inDir bool) {
	ck := radioClientKey(uid)
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	s.radioInDirView[ck] = inDir
	s.radioMu.Unlock()
}

func (s *Server) isRadioInDirView(uid string) bool {
	ck := radioClientKey(uid)
	s.radioMu.Lock()
	inDir := s.radioInDirView[ck]
	s.radioMu.Unlock()
	return inDir
}

func (s *Server) radioDirectorRaceSnapshot(uid string) domain.RaceTournamentState {
	eng := s.activeEngine()
	rs := eng.RaceSnapshot()
	ck := radioClientKey(uid)
	s.radioMu.Lock()
	wantID := s.radioDirRaceByID[ck]
	s.radioMu.Unlock()
	if wantID == "" || rs.RaceID == wantID {
		return rs
	}
	ev := eng.EventSnapshot()
	for i := range ev.Races {
		if ev.Races[i].RaceID == wantID {
			return ev.Races[i]
		}
	}
	s.radioMu.Lock()
	delete(s.radioDirRaceByID, ck)
	s.radioMu.Unlock()
	return rs
}

func (s *Server) radioDirectorRacePath(uid string) string {
	rs := s.radioDirectorRaceSnapshot(uid)
	if strings.TrimSpace(rs.RaceID) != "" {
		return "/v1/race/sessions/" + strings.TrimSpace(rs.RaceID)
	}
	return "/v1/race/sessions/current"
}

func (s *Server) radioDirectorPracticeSession(pm *domain.PracticeManagerState, uid string) *domain.PracticeSession {
	if pm == nil || len(pm.Sessions) == 0 {
		return nil
	}
	ck := radioClientKey(uid)
	s.radioMu.Lock()
	wantID := s.radioDirPracByID[ck]
	s.radioMu.Unlock()
	if wantID != "" {
		for i := range pm.Sessions {
			if pm.Sessions[i].SessionID == wantID {
				return &pm.Sessions[i]
			}
		}
		s.radioMu.Lock()
		delete(s.radioDirPracByID, ck)
		s.radioMu.Unlock()
	}
	return radioBFFDisplayPractice(pm)
}

func (s *Server) radioDirectorPracticePath(pm *domain.PracticeManagerState, uid string) string {
	sess := s.radioDirectorPracticeSession(pm, uid)
	if sess != nil && strings.TrimSpace(sess.SessionID) != "" {
		return "/v1/practice/sessions/" + strings.TrimSpace(sess.SessionID)
	}
	return "/v1/practice/sessions/current"
}

func (s *Server) internalRadioMux() *http.ServeMux {
	s.radioMu.Lock()
	defer s.radioMu.Unlock()
	if s.radioMux == nil {
		mux := http.NewServeMux()
		s.RegisterRoutes(mux)
		s.radioMux = mux
	}
	return s.radioMux
}

func normalizeRadioClientUID(r *http.Request) string {
	if r == nil {
		return ""
	}
	raw := strings.TrimSpace(r.Header.Get("X-SlapRF-UID"))
	if raw == "" {
		raw = strings.TrimSpace(r.URL.Query().Get("uid"))
	}
	if raw == "" {
		return ""
	}
	var b strings.Builder
	for i := 0; i < len(raw); i++ {
		c := raw[i]
		switch {
		case c >= '0' && c <= '9':
			b.WriteByte(c)
		case c >= 'a' && c <= 'f':
			b.WriteByte(c - 'a' + 'A')
		case c >= 'A' && c <= 'F':
			b.WriteByte(c)
		}
	}
	if b.Len() == 12 {
		return b.String()
	}
	return strings.ToUpper(raw)
}

func isRadioPageOffsetArmedBit(page, rawOffset uint8) bool {
	if page < 0x11 || page > radioPageMax {
		return false
	}
	// Pages 0x1A (Claim UID), 0x1B (Marshal RSSI / Live Signals), 0x1C (Unified Boot & Event Selector),
	// and 0x21 (Standings Names) never encode bit 0x20 as ARMED_OFFSET_BIT on any Color or Mono client.
	switch page {
	case radioPagePilotClaimUID, radioPageRaceMarshalRssi, radioPageDirSessions, radioPageStandingsNames:
		return false
	}
	// Special high sub-page selectors (0xFC..0xFF such as 0xFE Profile/Splits/Heat Detail) already have
	// bit 0x20 set as part of the selector value, never as ARMED_OFFSET_BIT.
	if (rawOffset &^ radioHeartbeatOffBit) >= 0xFC {
		return false
	}
	return true
}

func parseRequestedRadioPageWithRaw(r *http.Request, fallback uint8) (page uint8, offset uint8, explicit bool, rawOffset uint8, hasOffset bool) {
	if r == nil {
		return fallback, 0, false, 0, false
	}
	q := r.URL.Query()
	if offStr := strings.TrimSpace(q.Get("o")); offStr != "" {
		if v, err := strconv.ParseUint(offStr, 10, 8); err == nil {
			rawOffset = uint8(v)
			hasOffset = true
			offset = rawOffset &^ radioHeartbeatOffBit
		}
	}
	page = fallback
	pStr := strings.TrimSpace(q.Get("p"))
	if pStr != "" {
		base := 10
		if strings.HasPrefix(pStr, "0x") || strings.HasPrefix(pStr, "0X") {
			pStr = pStr[2:]
			base = 16
		}
		if v, err := strconv.ParseUint(pStr, base, 8); err == nil && v >= 0x11 && v <= uint64(radioPageMax) {
			page = uint8(v)
			explicit = true
		}
	}
	if isRadioPageOffsetArmedBit(page, rawOffset) {
		offset &^= radioArmedOffBit
	}
	return page, offset, explicit, rawOffset, hasOffset
}

func parseRequestedRadioPage(r *http.Request, fallback uint8) (uint8, uint8, bool) {
	p, off, exp, _, _ := parseRequestedRadioPageWithRaw(r, fallback)
	return p, off, exp
}

// handleGetRadioScripts serves `GET /v1/radio/scripts` returning all EdgeTX `tools/edgetx/*.lua` scripts.
func (s *Server) handleGetRadioScripts(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"scripts": edgetx.LoadScripts(),
		"modules": edgetx.LoadSupportModules(),
	})
}

// handleGetRadioFrame serves `GET /v1/radio/frame` (`?p=<pageId>&o=<offset>&uid=<hex>&cid=<clientId>&encoding=hex`).
func (s *Server) handleGetRadioFrame(w http.ResponseWriter, r *http.Request) {
	uid := normalizeRadioClientUID(r)
	cid, isFly := normalizeRadioClientID(r)
	clientKey := radioSessionClientKey(uid, cid)

	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	savedPage := s.radioPageByID[clientKey]
	if savedPage == 0 {
		savedPage = radioPageRaceDirRun
	}
	savedOff := s.radioOffsetByID[clientKey]
	ack := s.radioLastAckByID[clientKey]
	if clientKey == "_default" && ack == 0 {
		ack = s.radioLastAckSeq
	}
	s.radioMu.Unlock()

	page, off, explicit, rawOff, hasOff := parseRequestedRadioPageWithRaw(r, savedPage)
	if !explicit {
		off = savedOff
	} else {
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		s.radioPageByID[clientKey] = page
		if page == radioPagePracPilotMain || page == radioPagePracPilotHist {
			s.radioPilotAppByID[clientKey] = radioPagePracPilotMain
		} else if page == radioPageRacePilotMain || page == radioPageRacePilotBoard || page == radioPageRacePilotStats || page == radioPageStandingsNames {
			s.radioPilotAppByID[clientKey] = radioPageRacePilotMain
		} else if page == radioPageDirSessions || page == radioPageRaceDirRun || page == radioPagePracDirLive {
			s.radioPilotAppByID[clientKey] = radioPageDirSessions
		}
		s.radioOffsetByID[clientKey] = off
		s.radioMu.Unlock()
	}
	if mySlot := s.resolvePilotSlotByUID(uid); mySlot > 0 {
		eng := s.activeEngine()
		if isFly || isPassiveArmPollClientID(cid) {
			// Passive software client polls (SlapRF Fly & EdgeTX Sim) refresh pilot link liveness
			// while preserving the singleton armed state set via CMD 0x4C or a physical radio CH5 switch.
			if eng.IsPilotRadioOnline(mySlot) || eng.IsPilotRadioArmed(mySlot) || (hasOff && isRadioPageOffsetArmedBit(page, rawOff)) {
				eng.SetPilotRadioHeartbeat(mySlot, eng.IsPilotRadioArmed(mySlot))
			}
		} else if hasOff && isRadioPageOffsetArmedBit(page, rawOff) {
			eng.SetPilotRadioHeartbeat(mySlot, (rawOff&radioArmedOffBit) != 0)
		}
	}

	s.setRadioFrameMetaHeaders(w, uid)

	if r != nil && strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("format")), "json") {
		writeJSON(w, http.StatusOK, s.buildRadioDirectorState(ack))
		return
	}

	if notice := s.recordRadioPollAndPopNotice(r, uid, page, rawOff, true); notice != nil {
		writeRadioBinaryOrHex(w, r, encodePageAdminNotice(notice, ack))
		return
	}

	pkt := s.buildRadioBinaryPageForSession(page, off, uid, clientKey, ack)
	writeRadioBinaryOrHex(w, r, pkt)
}

// handlePostRadioFrame serves `POST /v1/radio:frame`.
func (s *Server) handlePostRadioFrame(w http.ResponseWriter, r *http.Request) {
	uid := normalizeRadioClientUID(r)
	cid, isFly := normalizeRadioClientID(r)
	clientKey := radioSessionClientKey(uid, cid)

	var seq, cmd, arg0, arg1, reqPage uint8
	var extra []byte
	ct := strings.ToLower(strings.TrimSpace(r.Header.Get("Content-Type")))
	if strings.HasPrefix(ct, "application/json") {
		var req RadioDirectorActionRequest
		if err := decodeJSONBody(r, &req); err != nil {
			writeErrorJSON(w, http.StatusBadRequest, err.Error())
			return
		}
		if strings.TrimSpace(req.Hex) != "" {
			raw, err := hex.DecodeString(strings.TrimSpace(req.Hex))
			if err != nil || len(raw) < 4 || raw[0] != radioBFFMagic0 || raw[1] != radioBFFCmdV {
				writeErrorJSON(w, http.StatusBadRequest, "invalid hex radio command frame")
				return
			}
			seq, cmd = raw[2], raw[3]
			if len(raw) >= 5 {
				arg0 = raw[4]
			}
			if len(raw) >= 6 {
				arg1 = raw[5]
			}
			if len(raw) > 6 {
				extra = append([]byte(nil), raw[6:]...)
			}
		} else {
			seq, cmd, arg0, arg1, reqPage = req.Seq, req.Cmd, req.Arg, req.Arg1, req.Page
			if req.Payload != "" {
				extra = []byte(req.Payload)
			}
		}
	} else {
		raw, err := io.ReadAll(io.LimitReader(r.Body, 64))
		if err != nil {
			writeErrorJSON(w, http.StatusBadRequest, "failed to read radio command frame")
			return
		}
		if len(raw) < 4 || raw[0] != radioBFFMagic0 || raw[1] != radioBFFCmdV {
			writeErrorJSON(w, http.StatusBadRequest, "invalid radio command frame magic")
			return
		}
		seq = raw[2]
		cmd = raw[3]
		if len(raw) >= 5 {
			arg0 = raw[4]
		}
		if len(raw) >= 6 {
			arg1 = raw[5]
		}
		if len(raw) > 6 {
			extra = append([]byte(nil), raw[6:]...)
		}
	}

	if cmd != 0x01 {
		// Serialize state-mutating radio commands so concurrent retries of the same `seq`
		// never execute twice while the first request is still mutating engine state.
		s.radioCmdMu.Lock()
		defer s.radioCmdMu.Unlock()
	}

	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	curPage := s.radioPageByID[clientKey]
	if curPage == 0 {
		curPage = radioPageRaceDirRun
	}
	curOff := s.radioOffsetByID[clientKey]
	if reqPage >= 0x11 && reqPage <= radioPageMax {
		curPage = reqPage
		s.radioPageByID[clientKey] = curPage
		if reqPage == radioPagePracPilotMain || reqPage == radioPagePracPilotHist {
			s.radioPilotAppByID[clientKey] = radioPagePracPilotMain
		} else if reqPage == radioPageRacePilotMain || reqPage == radioPageRacePilotBoard || reqPage == radioPageRacePilotStats || reqPage == radioPageStandingsNames {
			s.radioPilotAppByID[clientKey] = radioPageRacePilotMain
		} else if reqPage == radioPageDirSessions || reqPage == radioPageRaceDirRun || reqPage == radioPagePracDirLive {
			s.radioPilotAppByID[clientKey] = radioPageDirSessions
		}
	}
	alreadyExecuted := seq != 0 && seq == s.radioLastExecByID[clientKey]
	ack := s.radioLastAckByID[clientKey]
	s.radioMu.Unlock()

	pageChangedByCmd := false
	if cmd == 0x01 {
		// CMD_POLL carries (arg0=pageId, arg1=pageOffset) so any Lua app can switch pages cleanly!
		if arg0 >= 0x11 && arg0 <= radioPageMax {
			curPage = arg0
			mask := radioHeartbeatOffBit
			if isRadioPageOffsetArmedBit(curPage, arg1) {
				mask |= radioArmedOffBit
				if mySlot := s.resolvePilotSlotByUID(uid); mySlot > 0 {
					eng := s.activeEngine()
					if isFly || isPassiveArmPollClientID(cid) {
						eng.SetPilotRadioHeartbeat(mySlot, eng.IsPilotRadioArmed(mySlot))
					} else {
						eng.SetPilotRadioHeartbeat(mySlot, (arg1&radioArmedOffBit) != 0)
					}
				}
			} else if (isFly || isPassiveArmPollClientID(cid)) && uid != "" {
				if mySlot := s.resolvePilotSlotByUID(uid); mySlot > 0 {
					eng := s.activeEngine()
					if eng.IsPilotRadioOnline(mySlot) || eng.IsPilotRadioArmed(mySlot) {
						eng.SetPilotRadioHeartbeat(mySlot, eng.IsPilotRadioArmed(mySlot))
					}
				}
			}
			curOff = arg1 &^ mask
			s.radioMu.Lock()
			s.ensureRadioMapsLocked()
			s.radioPageByID[clientKey] = curPage
			if curPage == radioPagePracPilotMain || curPage == radioPagePracPilotHist {
				s.radioPilotAppByID[clientKey] = radioPagePracPilotMain
			} else if curPage == radioPageRacePilotMain || curPage == radioPageRacePilotBoard || curPage == radioPageRacePilotStats || curPage == radioPageStandingsNames {
				s.radioPilotAppByID[clientKey] = radioPageRacePilotMain
			} else if curPage == radioPageDirSessions || curPage == radioPageRaceDirRun || curPage == radioPagePracDirLive {
				s.radioPilotAppByID[clientKey] = radioPageDirSessions
			}
			s.radioOffsetByID[clientKey] = curOff
			s.radioMu.Unlock()
		}
	} else if alreadyExecuted {
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		if seq != 0 && s.radioLastErrSeqByID[clientKey] == seq {
			errPkt := s.radioLastErrPktByID[clientKey]
			s.radioMu.Unlock()
			if r != nil && strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("format")), "json") {
				writeJSON(w, http.StatusOK, s.buildRadioDirectorState(ack))
				return
			}
			writeRadioBinaryOrHex(w, r, errPkt)
			return
		}
		s.radioMu.Unlock()
	} else {
		prevPage := curPage
		nextPage, nextOff, errTitle, errDetail, errStatus := s.executeRadioDirectorCmdForSession(uid, clientKey, isFly, extractRadioRemoteIP(r), curPage, curOff, cmd, arg0, arg1, extra)
		pageChangedByCmd = nextPage != prevPage
		var errPkt [RadioDirectorFrameLen]byte
		hasErr := errDetail != ""
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		curPage = nextPage
		curOff = nextOff &^ radioHeartbeatOffBit
		if cmd == 0x41 && (arg1&0x04) != 0 {
			delete(s.radioPageByID, clientKey)
			delete(s.radioOffsetByID, clientKey)
		} else {
			s.radioPageByID[clientKey] = curPage
			s.radioOffsetByID[clientKey] = curOff
		}
		if seq != 0 {
			s.radioLastExecByID[clientKey] = seq
			s.radioLastAckByID[clientKey] = seq
			s.radioLastExecSeq = seq
			s.radioLastAckSeq = seq
			ack = seq
		}
		if hasErr {
			errSeq := s.radioErrSeqByID[clientKey] + 1
			if errSeq == 0 || errSeq > 250 {
				errSeq = 1
			}
			s.radioErrSeqByID[clientKey] = errSeq
			sev := uint8(2)
			if errStatus == http.StatusConflict {
				sev = 1
			}
			if errStatus <= 0 {
				errStatus = http.StatusBadRequest
			}
			errPkt = encodePageRadioError(errSeq, sev, uint16(errStatus), ack, errTitle, errDetail)
			if seq != 0 {
				s.radioLastErrSeqByID[clientKey] = seq
				s.radioLastErrPktByID[clientKey] = errPkt
			}
		} else if seq != 0 {
			delete(s.radioLastErrSeqByID, clientKey)
			delete(s.radioLastErrPktByID, clientKey)
		}
		s.radioMu.Unlock()

		if hasErr && !(r != nil && strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("format")), "json")) {
			writeRadioBinaryOrHex(w, r, errPkt)
			return
		}
	}

	if !pageChangedByCmd && cmd != 0x01 {
		if qPage, qOff, explicit := parseRequestedRadioPage(r, curPage); explicit {
			curPage = qPage
			curOff = qOff
		}
	}
	// Channel claim/release commands should always return the updated Main cells frame (never ChNames bit 0 or ChNames12 bit 0x10).
	if (cmd == 0x47 || cmd == 0x48) && curPage == radioPagePracPilotMain {
		if (curOff & 0x80) != 0 {
			curOff &^= 0x11
		} else if (curOff & 0x0F) == 1 {
			curOff &^= 0x0F
		}
	}
	// Pilot Queue commands issued while on the Queue tab (including mid-fetch of a 0x17 0xFC row-detail sub-page)
	// should always return the 0x18 Queue schedule pair showing the pilot's newly joined seat immediately.
	if cmd == 0x42 || cmd == 0x44 || cmd == 0x45 || cmd == 0x46 {
		if (curPage == radioPageRacePilotMain && (curOff&0x80) != 0) || (curPage == radioPageRacePilotBoard && (curOff&0x80) != 0) {
			curPage = radioPageRacePilotBoard
			if mySlot := s.resolvePilotSlotByUID(uid); mySlot > 0 {
				rsNow := s.activeEngine().RaceSnapshot()
				heatsNow := orderedRadioRaceHeats(&rsNow)
				isOQ, _, _, _ := radioRaceQueueInfo(&rsNow, mySlot)
				start := radioPilotQueueListStart(&rsNow, heatsNow, isOQ)
				for rel := 0; start+rel < len(heatsNow) && rel < 64; rel++ {
					h := &heatsNow[start+rel]
					if h.State == domain.HeatConfirmed || h.State == domain.HeatAborted {
						continue
					}
					found := false
					for _, st := range h.Seats {
						if st.PilotSlotIndex == mySlot {
							curOff = 0x80 | uint8((rel/2)&0x1F)
							found = true
							break
						}
					}
					if found {
						break
					}
				}
			}
			if (curOff & 0x80) == 0 {
				curOff = 0x80
			}
		}
	}

	s.setRadioFrameMetaHeaders(w, uid)

	if r != nil && strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("format")), "json") {
		writeJSON(w, http.StatusOK, s.buildRadioDirectorState(ack))
		return
	}
	rawPollOff := curOff
	if cmd == 0x01 {
		rawPollOff = arg1
	}
	if cmd != 0x52 {
		if notice := s.recordRadioPollAndPopNotice(r, uid, curPage, rawPollOff, cmd == 0x01); notice != nil && cmd == 0x01 {
			writeRadioBinaryOrHex(w, r, encodePageAdminNotice(notice, ack))
			return
		}
	}
	pkt := s.buildRadioBinaryPageForSession(curPage, curOff, uid, clientKey, ack)
	writeRadioBinaryOrHex(w, r, pkt)
}

func (s *Server) isRadioAuthEnabled() bool {
	return s != nil && s.hooks.IsAuthEnabled != nil && s.hooks.IsAuthEnabled()
}

func (s *Server) isRadioPilotSelfClaimAllowed(eng *tracker.Engine) bool {
	if s.isRadioAuthEnabled() {
		return false
	}
	return eng != nil && eng.RadioLinkConfig().AllowPilotSelfClaim
}

func (s *Server) setRadioFrameMetaHeaders(w http.ResponseWriter, uid string) {
	if s.simulator != nil && s.simulator.IsRunning() {
		w.Header().Set("X-SlapRF-Sim", "1")
	} else {
		w.Header().Set("X-SlapRF-Sim", "0")
	}
	eng := s.activeEngine()
	if s.isRadioAuthEnabled() {
		w.Header().Set("X-SlapRF-Auth", "1")
	} else {
		w.Header().Set("X-SlapRF-Auth", "0")
	}
	if s.isRadioPilotSelfClaimAllowed(eng) {
		w.Header().Set("X-SlapRF-Self-Claim", "1")
	} else {
		w.Header().Set("X-SlapRF-Self-Claim", "0")
	}
	if mySlot := s.resolvePilotSlotByUID(uid); mySlot > 0 {
		if eng.IsPilotRadioArmed(mySlot) {
			w.Header().Set("X-SlapRF-Armed", "1")
		} else {
			w.Header().Set("X-SlapRF-Armed", "0")
		}
	}
}

func writeRadioBinaryOrHex(w http.ResponseWriter, r *http.Request, pkt [RadioDirectorFrameLen]byte) {
	if r != nil && strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("encoding")), "hex") {
		writeJSON(w, http.StatusOK, map[string]any{
			"hex": hex.EncodeToString(pkt[:]),
		})
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Length", "54")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(pkt[:])
}

func radioEnginePilots(eng interface {
	StateSnapshot() ([]domain.PilotSlot, []domain.TrackGate, []domain.LapRecord, []domain.GateCrossingEvent, []domain.PilotTrackSummary)
}) []domain.PilotSlot {
	pilots, _, _, _, _ := eng.StateSnapshot()
	return pilots
}

func (s *Server) radioWorkspaceUIDKey(uid string) string {
	if s.simulator != nil && s.simulator.IsRunning() {
		return "sim:" + uid
	}
	return "real:" + uid
}

func (s *Server) resolvePilotSlotByUID(uid string) int {
	uid = normalizeRadioUIDHex(uid)
	if uid == "" {
		return 0
	}
	eng := s.activeEngine()
	pilots := radioEnginePilots(eng)
	authOn := s.isRadioAuthEnabled()

	for _, p := range pilots {
		if strings.EqualFold(strings.ReplaceAll(p.ELRSRadioUID, ":", ""), uid) {
			return p.SlotIndex
		}
	}
	// Unified ExpressLRS binding phrase mode in Pilots stores the derived 6-byte UID in
	// `ELRSGogglesUID` unless a separate Radio TX phrase was configured in `ELRSRadioUID`.
	for _, p := range pilots {
		if strings.EqualFold(strings.ReplaceAll(p.ELRSGogglesUID, ":", ""), uid) {
			return p.SlotIndex
		}
	}
	if authOn {
		return 0
	}

	wsKey := s.radioWorkspaceUIDKey(uid)
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	mappedSlot := s.radioUidToSlot[wsKey]
	if mappedSlot == 0 {
		mappedSlot = s.radioUidToSlot[uid]
	}
	s.radioMu.Unlock()
	if mappedSlot > 0 {
		for _, p := range pilots {
			if p.SlotIndex == mappedSlot {
				return mappedSlot
			}
		}
	}
	return 0
}

func (s *Server) isSeatReady(heatID string, slotIndex int) bool {
	eng := s.activeEngine()
	if eng == nil {
		return false
	}
	return eng.IsPilotSeatReady(heatID, slotIndex)
}

func (s *Server) setSeatReady(heatID string, slotIndex int, ready bool) {
	eng := s.activeEngine()
	if eng == nil {
		return
	}
	eng.SetPilotSeatReady(heatID, slotIndex, ready)
}

type radioCmdErrorRecorder struct {
	status int
	title  string
	detail string
}

func (e *radioCmdErrorRecorder) set(status int, title, detail string) {
	if status <= 0 {
		status = http.StatusBadRequest
	}
	e.status = status
	e.title = strings.TrimSpace(title)
	e.detail = strings.TrimSpace(detail)
}

func (e *radioCmdErrorRecorder) clear() {
	e.status = 0
	e.title = ""
	e.detail = ""
}

func radioBandCodeLetter(b domain.Band) string {
	switch b {
	case domain.BandRaceband:
		return "R"
	case domain.BandFatshark:
		return "F"
	case domain.BandBoscamE:
		return "E"
	case domain.BandBoscamA:
		return "A"
	case domain.BandIMD6:
		return "I"
	case domain.BandBoscamB:
		return "B"
	default:
		return "R"
	}
}

func (s *Server) pilotCallsignBySlot(slotIndex int) string {
	for _, p := range radioEnginePilots(s.activeEngine()) {
		if p.SlotIndex == slotIndex && strings.TrimSpace(p.Callsign) != "" {
			return radioTruncASCII(strings.TrimSpace(p.Callsign), 10)
		}
	}
	return fmt.Sprintf("P%d", slotIndex)
}

func formatRadioCmdError(cmd uint8, status int, raw string) (string, string) {
	msg := strings.TrimSpace(raw)
	low := strings.ToLower(msg)
	switch {
	case strings.Contains(low, "no active timer is mapped to the start/finish gate"):
		return "NO TIMER", "No timer mapped to Start gate"
	case strings.Contains(low, "start/finish gate is not connected") || strings.Contains(low, "start/finish gate is offline"):
		return "NO TIMER", "Start gate timer not connected"
	case strings.Contains(low, "cannot push vtx") || strings.Contains(low, "push vtx channels while"):
		return "VTX BLOCKED", "Heat active - VTX push blocked"
	case strings.Contains(low, "emergency stop") || strings.Contains(low, "emergency-stop"):
		return "E-STOPPED", "Resume race from E-Stop first"
	case strings.Contains(low, "no active race") || strings.Contains(low, "race session not found") || strings.Contains(low, "no race session"):
		return "NO RACE", "Create or select a race first"
	case strings.Contains(low, "no current heat") || strings.Contains(low, "heat not found") || strings.Contains(low, "no heat"):
		return "NO HEAT", "Select or generate a heat first"
	case strings.Contains(low, "must be finished before"):
		return "NOT FINISHED", "Finish heat before confirming"
	case strings.Contains(low, "already running") || strings.Contains(low, "in countdown"):
		return "HEAT ACTIVE", "Heat is already active"
	case strings.Contains(low, "not running") && !strings.Contains(low, "paused"):
		return "NOT RUNNING", "Heat is not currently running"
	case strings.Contains(low, "not paused"):
		return "NOT PAUSED", "Heat is not currently paused"
	case strings.Contains(low, "no practice session") || strings.Contains(low, "practice session not found"):
		return "NO SESSION", "Create a practice session first"
	case strings.Contains(low, "max packs") || strings.Contains(low, "pack limit"):
		return "HEAT LIMIT", "Max qualifying heats reached"
	case strings.Contains(low, "already seated") || strings.Contains(low, "already in"):
		return "ALREADY IN", "Already seated in upcoming heat"
	case strings.Contains(low, "counted heats") || strings.Contains(low, "already raced"):
		return "NOT ALLOWED", "Pilot already raced in this event"
	}

	title := "ACTION ERROR"
	switch {
	case cmd >= 0x10 && cmd <= 0x14, cmd == 0x18:
		title = "HEAT ACTION"
	case cmd == 0x17 || cmd == 0x1A || cmd == 0x1B:
		title = "MARSHAL ERR"
	case cmd == 0x19 || cmd == 0x26 || cmd == 0x43:
		title = "VTX PUSH ERR"
	case cmd >= 0x20 && cmd <= 0x2C:
		title = "PRACTICE ERR"
	case cmd >= 0x30 && cmd <= 0x34:
		title = "SETUP ERROR"
	case cmd >= 0x40 && cmd <= 0x51:
		title = "PILOT ACTION"
	}
	if status == http.StatusConflict && title == "ACTION ERROR" {
		title = "NOT ALLOWED"
	}

	msg = strings.TrimSuffix(msg, ".")
	if len(msg) > 35 {
		cut := msg[:35]
		if sp := strings.LastIndexByte(cut, ' '); sp >= 16 {
			msg = strings.TrimRight(cut[:sp], " ,;:-")
		} else {
			msg = cut
		}
	}
	if len(msg) > 0 && msg[0] >= 'a' && msg[0] <= 'z' {
		msg = string(msg[0]-'a'+'A') + msg[1:]
	}
	if msg == "" {
		msg = fmt.Sprintf("HTTP %d action rejected", status)
	}
	if len(msg) > 35 {
		msg = msg[:35]
	}
	return title, msg
}

// encodePageRadioError packs Page `0x1E` (`54` bytes):
//   - [0..1]:   'S' (0x53), 0x1E
//   - [2]:      errSeq (1..250 rolling per handset so duplicate CRSF frames do not reopen a dismissed modal)
//   - [3]:      severity (1=Warning/Rule, 2=Error)
//   - [4..5]:   HTTP status uint16 LE (e.g. 400, 409)
//   - [6]:      ackSeq (acknowledges txRetry immediately so the handset stops retrying a rejected command)
//   - [7..18]:  Title (12 ASCII bytes)
//   - [19..53]: Detail message (35 ASCII bytes)
func encodePageRadioError(errSeq, severity uint8, statusU16 uint16, ackSeq uint8, title, detail string) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageError
	pkt[2] = errSeq
	pkt[3] = severity
	binary.LittleEndian.PutUint16(pkt[4:6], statusU16)
	pkt[6] = ackSeq
	if strings.TrimSpace(title) == "" {
		title = "ACTION ERROR"
	}
	radioPutFixedASCII(pkt[7:19], strings.ToUpper(strings.TrimSpace(title)))
	radioPutFixedASCII(pkt[19:54], strings.TrimSpace(detail))
	return pkt
}

func cleanRadioASCIIString(raw []byte, maxLen int) string {
	var b strings.Builder
	for i := 0; i < len(raw) && b.Len() < maxLen; i++ {
		c := raw[i]
		if c == 0 {
			break
		}
		if c >= 32 && c <= 126 {
			b.WriteByte(c)
		}
	}
	return strings.TrimSpace(b.String())
}

func normalizeRadioUIDHex(raw string) string {
	s := strings.ToUpper(strings.TrimSpace(raw))
	s = strings.ReplaceAll(s, ":", "")
	s = strings.ReplaceAll(s, "-", "")
	s = strings.ReplaceAll(s, " ", "")
	return s
}

func formatRadioUIDShort(raw string) string {
	h := normalizeRadioUIDHex(raw)
	if len(h) >= 6 {
		return "UID " + h[len(h)-6:]
	}
	if h != "" {
		return "UID " + h
	}
	return "Another Radio"
}

func directorAuthState(boundUID string, boundSlot int, callerUID string, callerSlot int) (authorized bool, unclaimed bool) {
	bUID := normalizeRadioUIDHex(boundUID)
	cUID := normalizeRadioUIDHex(callerUID)
	// No Director assigned in the SlapRF app yet -> no radio can self-promote!
	if bUID == "" && boundSlot <= 0 {
		return false, true
	}
	if cUID == "" && callerSlot <= 0 {
		return false, false
	}
	if bUID != "" && cUID != "" && bUID == cUID {
		return true, false
	}
	if boundSlot > 0 && callerSlot > 0 && boundSlot == callerSlot {
		return true, false
	}
	return false, false
}

func (s *Server) claimOrVerifyRaceDirector(race *domain.RaceTournamentState, uid string) (bool, string) {
	if race == nil {
		return true, ""
	}
	eng := s.activeEngine()
	callerSlot := s.resolvePilotSlotByUID(uid)
	auth, unclaimed := eng.IsPilotAuthorizedDirector("race", race.RaceID, callerSlot, uid)
	if !auth {
		auth, unclaimed = directorAuthState(race.DirectorRadioUID, race.DirectorSlotIndex, uid, callerSlot)
	}
	if !auth {
		if unclaimed {
			return false, "Set Director on your pilot in app"
		}
		return false, "Race managed by a different pilot"
	}
	normUID := normalizeRadioUIDHex(uid)
	if normUID != "" && normalizeRadioUIDHex(race.DirectorRadioUID) == "" && race.DirectorSlotIndex > 0 && race.DirectorSlotIndex == callerSlot {
		dirName := strings.TrimSpace(race.DirectorCallsign)
		if dirName == "" {
			dirName = s.pilotCallsignBySlot(race.DirectorSlotIndex)
		}
		_, _ = eng.EventAction(tracker.EventActionPayload{
			Action:           "set_director",
			RaceID:           race.RaceID,
			SlotIndex:        race.DirectorSlotIndex,
			Callsign:         dirName,
			DirectorRadioUID: normUID,
		})
		if s.hooks.OnMutation != nil {
			s.hooks.OnMutation()
		}
	}
	return true, ""
}

func (s *Server) claimOrVerifyPracticeDirector(sess *domain.PracticeSession, uid string) (bool, string) {
	if sess == nil {
		return true, ""
	}
	eng := s.activeEngine()
	callerSlot := s.resolvePilotSlotByUID(uid)
	auth, unclaimed := eng.IsPilotAuthorizedDirector("practice", sess.SessionID, callerSlot, uid)
	if !auth {
		auth, unclaimed = directorAuthState(sess.DirectorRadioUID, sess.DirectorSlotIndex, uid, callerSlot)
	}
	if !auth {
		if unclaimed {
			return false, "Set Director on your pilot in app"
		}
		return false, "Session managed by another pilot"
	}
	normUID := normalizeRadioUIDHex(uid)
	if normUID != "" && normalizeRadioUIDHex(sess.DirectorRadioUID) == "" && sess.DirectorSlotIndex > 0 && sess.DirectorSlotIndex == callerSlot {
		dirName := strings.TrimSpace(sess.DirectorCallsign)
		if dirName == "" {
			dirName = s.pilotCallsignBySlot(sess.DirectorSlotIndex)
		}
		_, _ = eng.PracticeAction(tracker.PracticeActionPayload{
			Action:           "set_director",
			SessionID:        sess.SessionID,
			SlotIndex:        sess.DirectorSlotIndex,
			Callsign:         dirName,
			DirectorRadioUID: normUID,
		})
		if s.hooks.OnMutation != nil {
			s.hooks.OnMutation()
		}
	}
	return true, ""
}

func (s *Server) executeRadioDirectorCmd(uid, remoteIP string, curPage, curOff, cmd, arg0, arg1 uint8, extra []byte) (uint8, uint8, string, string, int) {
	return s.executeRadioDirectorCmdForSession(uid, radioClientKey(uid), false, remoteIP, curPage, curOff, cmd, arg0, arg1, extra)
}

func (s *Server) executeRadioDirectorCmdForSession(uid, sessionKey string, isFly bool, remoteIP string, curPage, curOff, cmd, arg0, arg1 uint8, extra []byte) (uint8, uint8, string, string, int) {
	if sessionKey == "" {
		sessionKey = radioClientKey(uid)
	}
	eng := s.activeEngine()
	mux := s.internalRadioMux()
	var cmdErr radioCmdErrorRecorder
	didMutate := false

	dispatch := func(method, path string, payload any) int {
		var body []byte
		if payload != nil {
			body, _ = json.Marshal(payload)
		}
		subReq := httptest.NewRequest(method, path, bytes.NewReader(body))
		subReq.Header.Set(internalSkipFullStateHeader, "1")
		if payload != nil {
			subReq.Header.Set("Content-Type", "application/json")
		}
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, subReq)
		if rec.Code >= 400 {
			var parsed struct {
				Error string `json:"error"`
			}
			rawMsg := ""
			if err := json.Unmarshal(rec.Body.Bytes(), &parsed); err == nil && strings.TrimSpace(parsed.Error) != "" {
				rawMsg = parsed.Error
			} else {
				rawMsg = strings.TrimSpace(rec.Body.String())
			}
			t, d := formatRadioCmdError(cmd, rec.Code, rawMsg)
			cmdErr.set(rec.Code, t, d)
		}
		// Successful mutating sub-requests already notify ServerHooks.OnMutation through the
		// RegisterRoutes wrap middleware, so do not set didMutate here (avoids double persist/broadcast).
		return rec.Code
	}

	// Enforce per-Race and per-Practice explicit Director authorization on all control opcodes.
	isRaceTrackGateCmd := cmd == 0x3A && (arg1&0x80) == 0
	isPracTrackGateCmd := (cmd == 0x3A && (arg1&0x80) != 0) || cmd == 0x3B
	isPracMarshalCmd := cmd == 0x1B && (arg0&0x08) != 0
	if !isPracMarshalCmd && ((cmd >= 0x10 && cmd <= 0x1F) || cmd == 0x36 || cmd == 0x37 || cmd == 0x38 || cmd == 0x39 || isRaceTrackGateCmd) {
		rs := s.radioDirectorRaceSnapshot(uid)
		if ok, reason := s.claimOrVerifyRaceDirector(&rs, uid); !ok {
			return curPage, curOff, "DIR LOCKED", reason, http.StatusForbidden
		}
	} else if isPracMarshalCmd || (cmd >= 0x20 && cmd <= 0x2F) || cmd == 0x35 || isPracTrackGateCmd {
		pm := eng.PracticeSnapshot()
		if cur := s.radioDirectorPracticeSession(&pm, uid); cur != nil {
			if ok, reason := s.claimOrVerifyPracticeDirector(cur, uid); !ok {
				return curPage, curOff, "DIR LOCKED", reason, http.StatusForbidden
			}
		}
	}

	switch cmd {
	case 0x30: // SWITCH_MODE (0=practice, 1=race)
		mode := "practice"
		if arg0 == 1 {
			mode = "race"
		}
		dispatch(http.MethodPut, "/v1/timing/mode", map[string]any{"mode": mode})

	case 0x31: // DIR_SELECT_RACE (arg0 = 1-based index in orderedDirectorRaces; arg1 low 7 bits: 0=select only, 1=select+auto-gen if empty, 2=select+activate/resume, 3=pause; bit 7 (0x80) = check in flying director)
		ordered, _ := s.orderedDirectorRaces()
		idx := int(arg0) - 1
		if idx < 0 || idx >= len(ordered) {
			cmdErr.set(http.StatusNotFound, "NO RACE", "Selected race event was not found")
			break
		}
		target := ordered[idx]
		if ok, reason := s.claimOrVerifyRaceDirector(&target, uid); !ok {
			cmdErr.set(http.StatusForbidden, "DIR LOCKED", reason)
			break
		}
		eng.PromoteActiveRadioSession(uid, remoteIP, s.resolvePilotSlotByUID(uid))
		raceID := strings.TrimSpace(target.RaceID)
		if raceID == "" {
			raceID = "current"
		}
		ck := radioClientKey(uid)
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		if target.RaceID != "" {
			s.radioDirRaceByID[ck] = target.RaceID
		}
		s.radioInDirView[ck] = true
		delete(s.radioReviewHeatByID, ck)
		s.radioMu.Unlock()
		flyCheckIn := (arg1 & 0x80) != 0
		actMode := arg1 & 0x7F
		if actMode == 3 {
			dispatch(http.MethodPost, "/v1/race/sessions/"+raceID+":pause", map[string]any{})
			break
		}
		pmNow := eng.PracticeSnapshot()
		practiceIsLive := pmNow.ActiveSessionID != ""
		if actMode == 2 || target.Lifecycle == domain.LifecycleActive || !practiceIsLive {
			dispatch(http.MethodPut, "/v1/timing/mode", map[string]any{"mode": "race"})
		}
		if target.RaceID != "" {
			if dispatch(http.MethodPatch, "/v1/race/sessions/"+raceID, map[string]any{"selected": true}) >= 400 {
				break
			}
		}
		if actMode >= 1 && !target.Generated && len(target.Heats) == 0 {
			dispatch(http.MethodPost, "/v1/race/sessions/"+raceID+"/pilots:checkInAll", map[string]any{})
			if dispatch(http.MethodPost, "/v1/race/sessions/"+raceID+":applyTemplate", map[string]any{
				"templateId":    "open_qualifier",
				"pilotsPerHeat": 4,
			}) < 400 {
				roundID := domain.OpenQualRoundID(1)
				for k := 0; k < 3; k++ {
					if dispatch(http.MethodPost, "/v1/race/sessions/"+raceID+"/rounds/"+roundID+"/heats", map[string]any{}) >= 400 {
						break
					}
				}
			}
		}
		if actMode == 2 && target.Lifecycle != domain.LifecycleCompleted && target.Lifecycle != domain.LifecycleScrapped && !target.IsComplete {
			verb := "start"
			if target.Lifecycle == domain.LifecyclePaused {
				verb = "resume"
			}
			dispatch(http.MethodPost, "/v1/race/sessions/"+raceID+":"+verb, map[string]any{"preemptOngoing": true})
		}
		if flyCheckIn {
			if mySlot := s.resolvePilotSlotByUID(uid); mySlot > 0 {
				if target.RaceID != "" && target.RaceID != eng.RaceSnapshot().RaceID {
					if dispatch(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/%s/pilots/%d", raceID, mySlot), map[string]any{
						"checkedIn":  true,
						"attendance": "active",
					}) >= 400 {
						dispatch(http.MethodPost, "/v1/race/sessions/"+raceID+"/pilots", map[string]any{"slotIndex": mySlot})
					}
				} else {
					s.checkInAndSeatRacePilot(mux, mySlot)
				}
			}
		}

	case 0x32: // DIR_CREATE_RACE (arg0: 0=open_qualifier, 1=double_elimination; extra = optional ASCII event name)
		name := cleanRadioASCIIString(extra, 28)
		tpl := "open_qualifier"
		defaultBase := "Open Qualifier"
		if arg0 == 1 {
			tpl = "double_elimination"
			defaultBase = "Club Bracket"
		}
		if name == "" {
			name = defaultBase
		}
		// Auto-disambiguate colliding race slugs when using default or repeated names from the radio
		evSnap := eng.EventSnapshot()
		slugTaken := func(candidate string) bool {
			wantSlug := domain.SlugifyRaceName(candidate)
			for _, existing := range evSnap.Races {
				if domain.SlugifyRaceName(existing.Config.EventName) == wantSlug {
					return true
				}
			}
			return false
		}
		if slugTaken(name) {
			base := name
			for n := 2; n <= 99; n++ {
				cand := fmt.Sprintf("%s %d", base, n)
				if !slugTaken(cand) {
					name = cand
					break
				}
			}
		}
		dispatch(http.MethodPut, "/v1/timing/mode", map[string]any{"mode": "race"})
		if dispatch(http.MethodPost, "/v1/race/sessions", map[string]any{"name": name}) < 400 {
			evAfter := eng.EventSnapshot()
			newRaceID := "current"
			if len(evAfter.Races) > 0 {
				newRaceID = evAfter.Races[len(evAfter.Races)-1].RaceID
			}
			dispatch(http.MethodPost, "/v1/race/sessions/"+newRaceID+"/pilots:checkInAll", map[string]any{})
			if dispatch(http.MethodPost, "/v1/race/sessions/"+newRaceID+":applyTemplate", map[string]any{
				"templateId":    tpl,
				"pilotsPerHeat": 4,
			}) < 400 {
				if tpl == "open_qualifier" {
					roundID := domain.OpenQualRoundID(1)
					for k := 0; k < 3; k++ {
						if dispatch(http.MethodPost, "/v1/race/sessions/"+newRaceID+"/rounds/"+roundID+"/heats", map[string]any{}) >= 400 {
							break
						}
					}
				}
				dispatch(http.MethodPost, "/v1/race/sessions/"+newRaceID+":start", map[string]any{"preemptOngoing": true})
			}
			ck := radioClientKey(uid)
			s.radioMu.Lock()
			s.ensureRadioMapsLocked()
			if newRaceID != "" && newRaceID != "current" {
				s.radioDirRaceByID[ck] = newRaceID
			}
			s.radioInDirView[ck] = true
			s.radioMu.Unlock()
		}

	case 0x33: // DIR_SELECT_PRAC (arg0 = 1-based index in orderedDirectorPractices; arg1 low 7 bits: 0=select only, 1=start/resume, 2=pause; bit 7 (0x80) = check in flying director)
		ordered, _ := s.orderedDirectorPractices()
		idx := int(arg0) - 1
		if idx < 0 || idx >= len(ordered) {
			cmdErr.set(http.StatusNotFound, "NO SESSION", "Practice session was not found")
			break
		}
		target := ordered[idx]
		if ok, reason := s.claimOrVerifyPracticeDirector(&target, uid); !ok {
			cmdErr.set(http.StatusForbidden, "DIR LOCKED", reason)
			break
		}
		eng.PromoteActiveRadioSession(uid, remoteIP, s.resolvePilotSlotByUID(uid))
		ck := radioClientKey(uid)
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		if target.SessionID != "" {
			s.radioDirPracByID[ck] = target.SessionID
		}
		s.radioInDirView[ck] = true
		s.radioMu.Unlock()
		flyCheckIn := (arg1 & 0x80) != 0
		actMode := arg1 & 0x7F
		if actMode == 2 {
			dispatch(http.MethodPost, "/v1/practice/sessions/"+target.SessionID+":pause", map[string]any{})
			break
		}
		rsNow := eng.RaceSnapshot()
		raceIsLive := rsNow.RaceID != "" && rsNow.Lifecycle == domain.LifecycleActive && !rsNow.EmergencyStopped
		if actMode == 1 || (target.Active && !target.Paused) || !raceIsLive {
			dispatch(http.MethodPut, "/v1/timing/mode", map[string]any{"mode": "practice"})
		}
		if dispatch(http.MethodPatch, "/v1/practice/sessions/"+target.SessionID, map[string]any{"selected": true}) >= 400 {
			break
		}
		if actMode == 1 && !(target.Active && !target.Paused) {
			verb := "start"
			if target.Active && target.Paused {
				verb = "resume"
			}
			dispatch(http.MethodPost, "/v1/practice/sessions/"+target.SessionID+":"+verb, map[string]any{"preemptOngoing": true})
		}
		if flyCheckIn {
			if mySlot := s.resolvePilotSlotByUID(uid); mySlot > 0 {
				pm := eng.PracticeSnapshot()
				s.ensurePilotInPractice(dispatch, s.radioDirectorPracticeSession(&pm, uid), mySlot)
			}
		}

	case 0x34: // DIR_CREATE_PRAC (extra = optional ASCII session name)
		name := cleanRadioASCIIString(extra, 28)
		dispatch(http.MethodPut, "/v1/timing/mode", map[string]any{"mode": "practice"})
		payload := map[string]any{}
		if name != "" {
			payload["name"] = name
		}
		if dispatch(http.MethodPost, "/v1/practice/sessions", payload) < 400 {
			for _, p := range radioEnginePilots(eng) {
				if p.Enabled && p.Channel > 0 {
					dispatch(http.MethodPost, "/v1/practice/sessions/current/pilots", map[string]any{"slotIndex": p.SlotIndex})
				}
			}
			dispatch(http.MethodPost, "/v1/practice/sessions/current:start", map[string]any{"preemptOngoing": true})
			pmAfter := eng.PracticeSnapshot()
			if cur := radioBFFDisplayPractice(&pmAfter); cur != nil && cur.SessionID != "" {
				ck := radioClientKey(uid)
				s.radioMu.Lock()
				s.ensureRadioMapsLocked()
				s.radioDirPracByID[ck] = cur.SessionID
				s.radioInDirView[ck] = true
				s.radioMu.Unlock()
			}
		}

	case 0x35: // DIR_PRAC_LAP_FILTER (arg0 = pilot slotIndex, 0 = clear filter; arg1: 0=0x16 hist, 1=0x14 laps, 2=0x1B practice RSSI review)
		ck := radioClientKey(uid)
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		if s.radioPracLapPilot == nil {
			s.radioPracLapPilot = make(map[string]int)
		}
		if arg1 == 2 {
			if arg0 == 0 {
				delete(s.radioPracReviewSlot, ck)
			} else {
				s.radioPracReviewSlot[ck] = int(arg0)
			}
			s.radioPracReviewWinPage[ck] = 7
		} else {
			if arg0 == 0 {
				delete(s.radioPracLapPilot, ck)
			} else {
				s.radioPracLapPilot[ck] = int(arg0)
			}
			s.radioHistBaseByID[ck] = 0
		}
		s.radioMu.Unlock()
		if arg0 > 0 {
			if arg1 == 2 {
				curPage = radioPageRaceMarshalRssi
				curOff = 0xB7
			} else if arg1 == 1 {
				curPage = radioPagePracDirLaps
				curOff = 0x80
			} else {
				curPage = radioPagePracPilotHist
				curOff = 0x80
			}
		}

	case 0x36: // RACE_QUEUE_ACT (arg0 = slotIndex or scope; arg1: 1=enqueue, 2=dequeue, 3=away, 4=ready, 5=setFilter/scope, 6=add+enqueue)
		rs := s.radioDirectorRaceSnapshot(uid)
		racePath := s.radioDirectorRacePath(uid)
		stgIdx := rs.ActiveStageIndex
		if stgIdx <= 0 {
			stgIdx = 1
		}
		switch arg1 {
		case 1: // Enqueue pilot
			slot := int(arg0)
			if slot > 0 {
				if dispatch(http.MethodPost, fmt.Sprintf("%s/stages/%d/queue:enqueue", racePath, stgIdx), map[string]any{
					"pilotSlotIndex": slot,
				}) >= 400 {
					cmdErr.set(http.StatusBadRequest, "QUEUE FAILED", "Could not enqueue pilot")
				}
			}
		case 2: // Dequeue pilot
			slot := int(arg0)
			if slot > 0 {
				dispatch(http.MethodPost, fmt.Sprintf("%s/stages/%d/queue:dequeue", racePath, stgIdx), map[string]any{
					"pilotSlotIndex": slot,
				})
			}
		case 3: // Mark Away (and dequeue only if currently queued)
			slot := int(arg0)
			if slot > 0 {
				isQueued := false
				for _, h := range rs.Heats {
					inStage := (h.StageIndex == stgIdx) || (stgIdx == 1 && h.StageIndex == 0)
					if !inStage {
						continue
					}
					if h.State != "" && h.State != domain.HeatReady && h.State != domain.HeatStaged && h.State != domain.HeatWaiting {
						continue
					}
					for _, seat := range h.Seats {
						if seat.PilotSlotIndex == slot && seat.Status != domain.PilotHeatDNS {
							isQueued = true
							break
						}
					}
					if isQueued {
						break
					}
				}
				if isQueued {
					dispatch(http.MethodPost, fmt.Sprintf("%s/stages/%d/queue:dequeue", racePath, stgIdx), map[string]any{
						"pilotSlotIndex": slot,
					})
				}
				dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", racePath, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "away",
				})
			}
		case 4: // Mark Ready (Active)
			slot := int(arg0)
			if slot > 0 {
				dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", racePath, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				})
			}
		case 5: // Set Queue filter & scope (arg0: 0=all, 1=queued, 2=flying, 3=away; extra = search)
			ck := uid
			if ck == "" {
				ck = "_default"
			}
			q := strings.TrimSpace(cleanRadioASCIIString(extra, 16))
			s.radioMu.Lock()
			s.ensureRadioMapsLocked()
			if q == "" {
				delete(s.radioRaceQueueFilter, ck)
			} else {
				s.radioRaceQueueFilter[ck] = q
			}
			sc := arg0
			if sc > 3 {
				sc = 0
			}
			s.radioRaceQueueScope[ck] = sc
			s.radioMu.Unlock()
		case 6: // Add / check-in & enqueue pilot (extra = callsign)
			name := strings.TrimSpace(cleanRadioASCIIString(extra, 14))
			if name == "" {
				cmdErr.set(http.StatusBadRequest, "INVALID NAME", "Enter a pilot callsign first")
				break
			}
			slot := 0
			for _, dp := range radioEnginePilots(eng) {
				if strings.EqualFold(strings.TrimSpace(dp.Callsign), name) {
					slot = dp.SlotIndex
					break
				}
			}
			if slot > 0 {
				dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", racePath, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				})
			} else {
				dispatch(http.MethodPost, racePath+"/pilots", map[string]any{
					"callsign": name,
				})
				for _, dp := range radioEnginePilots(eng) {
					if strings.EqualFold(strings.TrimSpace(dp.Callsign), name) {
						slot = dp.SlotIndex
						break
					}
				}
			}
			if slot > 0 {
				dispatch(http.MethodPost, fmt.Sprintf("%s/stages/%d/queue:enqueue", racePath, stgIdx), map[string]any{
					"pilotSlotIndex": slot,
				})
			}
		}

	case 0x37: // RACE_TRACK_RULE (arg1 low nibble: 1=minLapSec, 2=rfSensPct, 3=maxLap5sSteps, 4=minCrossCs, 5=beepMode; high nibble: scopeTimerID 0=All, 1..7=per-gate)
		scopeTID := (arg1 >> 4) & 0x07
		field := arg1 & 0x0F
		rs := s.radioDirectorRaceSnapshot(uid)
		racePath := s.radioDirectorRacePath(uid)
		if scopeTID > 0 {
			gates, _, _, err := eng.RaceTrackSnapshot(rs.RaceID)
			if err == nil {
				var targetGate *domain.TrackGate
				for i := range gates {
					if gates[i].AssignedTimerID == scopeTID {
						targetGate = &gates[i]
						break
					}
				}
				if targetGate != nil {
					ov := targetGate.RuleOverrides
					applyRadioTrackRuleOverride(&ov, field, arg0)
					dispatch(http.MethodPut, fmt.Sprintf("%s/track/gates/%d/rules", racePath, targetGate.GateID), ov)
				}
			}
		} else {
			rules := eng.Rules()
			if rs.Rules != nil {
				rules = rs.Rules.Normalized()
			}
			applyRadioTrackRule(&rules, field, arg0)
			dispatch(http.MethodPut, racePath+"/track/rules", rules)
		}

	case 0x3A: // TRACK_GATE_ACT (arg0 = timerID 1..7; arg1 bit7: 0=race, 1=practice; arg1 bits0..3: 1=add, 2=remove, 3=moveUp, 4=moveDown, 5=resetGateRules)
		isPrac := (arg1 & 0x80) != 0
		verb := arg1 & 0x0F
		tid := arg0
		basePath := s.radioDirectorRacePath(uid) + "/track"
		var gates []domain.TrackGate
		var timers []domain.DetectedTimer
		if isPrac {
			pm := eng.PracticeSnapshot()
			basePath = s.radioDirectorPracticePath(&pm, uid) + "/track"
			if sess := s.radioDirectorPracticeSession(&pm, uid); sess != nil {
				gates, timers, _, _ = eng.PracticeTrackSnapshot(sess.SessionID)
			}
		} else {
			rs := s.radioDirectorRaceSnapshot(uid)
			if rs.RaceID != "" {
				gates, timers, _, _ = eng.RaceTrackSnapshot(rs.RaceID)
			}
		}
		sort.SliceStable(gates, func(i, j int) bool {
			if gates[i].TrackOrder != gates[j].TrackOrder {
				return gates[i].TrackOrder < gates[j].TrackOrder
			}
			return gates[i].GateID < gates[j].GateID
		})
		findGateIdx := func(timerID uint8) int {
			for i := range gates {
				if gates[i].AssignedTimerID == timerID {
					return i
				}
			}
			return -1
		}
		switch verb {
		case 1: // Add timer to track
			if tid > 0 && findGateIdx(tid) < 0 {
				name := fmt.Sprintf("T%d", tid)
				for _, t := range timers {
					if t.TimerID == tid && strings.TrimSpace(t.TimerLabel) != "" {
						name = strings.TrimSpace(t.TimerLabel)
						break
					}
				}
				dispatch(http.MethodPost, basePath+"/gates", map[string]any{
					"name":            name,
					"assignedTimerId": tid,
				})
			}
		case 2: // Remove timer from track
			if idx := findGateIdx(tid); idx >= 0 {
				dispatch(http.MethodDelete, fmt.Sprintf("%s/gates/%d", basePath, gates[idx].GateID), nil)
			}
		case 3: // Move gate up (earlier in physical track order; preserves Start/Finish role)
			if idx := findGateIdx(tid); idx > 0 {
				g := gates[idx]
				dispatch(http.MethodPatch, fmt.Sprintf("%s/gates/%d", basePath, g.GateID), map[string]any{
					"name":            g.Name,
					"role":            g.Role,
					"assignedTimerId": g.AssignedTimerID,
					"trackOrder":      idx - 1,
				})
			}
		case 4: // Move gate down (later in physical track order; preserves Start/Finish role)
			if idx := findGateIdx(tid); idx >= 0 && idx < len(gates)-1 {
				g := gates[idx]
				dispatch(http.MethodPatch, fmt.Sprintf("%s/gates/%d", basePath, g.GateID), map[string]any{
					"name":            g.Name,
					"role":            g.Role,
					"assignedTimerId": g.AssignedTimerID,
					"trackOrder":      idx + 1,
				})
			}
		case 5: // Reset per-gate rule overrides
			if idx := findGateIdx(tid); idx >= 0 {
				dispatch(http.MethodPost, fmt.Sprintf("%s/gates/%d/rules:reset", basePath, gates[idx].GateID), map[string]any{})
			}
		case 6: // Mark gate as Start/Finish (logical role only; preserves physical trackOrder)
			if idx := findGateIdx(tid); idx >= 0 {
				g := gates[idx]
				dispatch(http.MethodPatch, fmt.Sprintf("%s/gates/%d", basePath, g.GateID), map[string]any{
					"name":            g.Name,
					"role":            domain.GateRoleStartFinish,
					"assignedTimerId": g.AssignedTimerID,
					"trackOrder":      g.TrackOrder,
				})
			}
		case 7: // Nudge Start/Finish gate Enter threshold -1 dBm (arg0 = slotIndex, 0=All)
			_, _, _ = eng.NudgeStartGateThresholds(!isPrac, int(arg0), -1.0, 0)
		case 8: // Nudge Start/Finish gate Enter threshold +1 dBm (arg0 = slotIndex, 0=All)
			_, _, _ = eng.NudgeStartGateThresholds(!isPrac, int(arg0), 1.0, 0)
		case 9: // Nudge Start/Finish gate Exit threshold -1 dBm (arg0 = slotIndex, 0=All)
			_, _, _ = eng.NudgeStartGateThresholds(!isPrac, int(arg0), 0, -1.0)
		case 10: // Nudge Start/Finish gate Exit threshold +1 dBm (arg0 = slotIndex, 0=All)
			_, _, _ = eng.NudgeStartGateThresholds(!isPrac, int(arg0), 0, 1.0)
		case 11: // Reset pilot's custom Enter/Exit override on Start/Finish gate back to Global (All)
			_ = eng.ResetStartGatePilotThreshold(!isPrac, int(arg0))
		}

	case 0x3B: // PRAC_TRACK_RULE (arg1 low nibble: 1=minLapSec, 2=rfSensPct, 3=maxLap5sSteps, 4=minCrossCs, 5=beepMode; high nibble: scopeTimerID 0=All, 1..7=per-gate)
		scopeTID := (arg1 >> 4) & 0x07
		field := arg1 & 0x0F
		pm := eng.PracticeSnapshot()
		sess := s.radioDirectorPracticeSession(&pm, uid)
		pracPath := s.radioDirectorPracticePath(&pm, uid)
		if scopeTID > 0 && sess != nil {
			gates, _, _, err := eng.PracticeTrackSnapshot(sess.SessionID)
			if err == nil {
				var targetGate *domain.TrackGate
				for i := range gates {
					if gates[i].AssignedTimerID == scopeTID {
						targetGate = &gates[i]
						break
					}
				}
				if targetGate != nil {
					ov := targetGate.RuleOverrides
					applyRadioTrackRuleOverride(&ov, field, arg0)
					dispatch(http.MethodPut, fmt.Sprintf("%s/track/gates/%d/rules", pracPath, targetGate.GateID), ov)
				}
			}
		} else {
			rules := eng.Rules()
			if sess != nil && sess.Rules != nil {
				rules = sess.Rules.Normalized()
			}
			applyRadioTrackRule(&rules, field, arg0)
			dispatch(http.MethodPut, pracPath+"/track/rules", rules)
		}

	case 0x38: // RACE_REVIEW_ACT (arg0 = 1-based ordered heatIdx or 0=clear; arg1: 0=select review heat, 1=confirm, 2=unlock/review)
		rs := s.radioDirectorRaceSnapshot(uid)
		racePath := s.radioDirectorRacePath(uid)
		heats := orderedRadioRaceHeats(&rs)
		ck := radioClientKey(uid)
		hIdx1 := int(arg0)
		var targetHeat *domain.RaceHeat
		if hIdx1 >= 1 && hIdx1 <= len(heats) {
			h := heats[hIdx1-1]
			targetHeat = &h
		}
		switch arg1 {
		case 0:
			s.radioMu.Lock()
			s.ensureRadioMapsLocked()
			if targetHeat != nil {
				s.radioReviewHeatByID[ck] = targetHeat.ID
			} else {
				delete(s.radioReviewHeatByID, ck)
			}
			s.radioMu.Unlock()
		case 1:
			if targetHeat == nil {
				targetHeat = s.radioMarshalTargetHeat(&rs, uid)
			}
			if targetHeat != nil {
				dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:confirm", racePath, targetHeat.ID), map[string]any{})
			}
		case 2:
			if targetHeat == nil {
				targetHeat = s.radioMarshalTargetHeat(&rs, uid)
			}
			if targetHeat != nil {
				dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:unlock", racePath, targetHeat.ID), map[string]any{})
			}
		}

	case 0x39: // RACE_LIFECYCLE (arg0: 1=Active, 2=Paused, 3=Emergency, 4=End Race, 5=End Qualifier stage)
		if eng.OperatingMode() != domain.ModeRace {
			dispatch(http.MethodPut, "/v1/timing/mode", map[string]any{"mode": "race"})
		}
		rs := s.radioDirectorRaceSnapshot(uid)
		racePath := s.radioDirectorRacePath(uid)
		switch arg0 {
		case 1:
			switch {
			case rs.Lifecycle == domain.LifecycleCompleted || rs.Lifecycle == domain.LifecycleScrapped:
				dispatch(http.MethodPost, racePath+":reopen", map[string]any{})
				dispatch(http.MethodPost, racePath+":resume", map[string]any{"preemptOngoing": true})
			case rs.Lifecycle == domain.LifecyclePaused || rs.EmergencyStopped:
				dispatch(http.MethodPost, racePath+":resume", map[string]any{"preemptOngoing": true})
			case rs.Lifecycle == domain.LifecycleDraft || rs.Lifecycle == "":
				dispatch(http.MethodPost, racePath+":start", map[string]any{"preemptOngoing": true})
			}
		case 2:
			dispatch(http.MethodPost, racePath+":pause", map[string]any{})
		case 3:
			dispatch(http.MethodPost, racePath+":stop", map[string]any{"reason": "Radio Director Emergency Stop"})
			s.radioMu.Lock()
			s.radioAlertSeq++
			s.radioAlertType = radioAlertEStop
			s.radioMu.Unlock()
		case 4:
			dispatch(http.MethodPost, racePath+":complete", map[string]any{})
		case 5:
			dispatch(http.MethodPost, racePath+"/stages/current:complete", map[string]any{})
		}

	// ---------------- Race Director Opcodes (0x10..0x1F) ----------------
	case 0x10: // RACE_START_OR_RESUME
		if eng.OperatingMode() != domain.ModeRace {
			dispatch(http.MethodPut, "/v1/timing/mode", map[string]any{"mode": "race"})
		}
		rs := s.radioDirectorRaceSnapshot(uid)
		racePath := s.radioDirectorRacePath(uid)
		heat := radioBFFDisplayHeat(&rs)
		if heat != nil && heat.State == domain.HeatPaused {
			dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:resume", racePath, heat.ID), map[string]any{"preemptOngoing": true})
		} else if heat != nil {
			dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:start", racePath, heat.ID), map[string]any{"preemptOngoing": true})
		} else {
			dispatch(http.MethodPost, racePath+"/heats/current:start", map[string]any{"preemptOngoing": true})
		}

	case 0x18: // RACE_PAUSE
		dispatch(http.MethodPost, s.radioDirectorRacePath(uid)+"/heats/current:pause", map[string]any{})

	case 0x11: // RACE_STOP (cancels countdown back to staged if heat is still in countdown)
		rs := s.radioDirectorRaceSnapshot(uid)
		racePath := s.radioDirectorRacePath(uid)
		heat := radioBFFDisplayHeat(&rs)
		if heat != nil && heat.State == domain.HeatCountdown {
			dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:cancel", racePath, heat.ID), map[string]any{})
		} else if heat != nil {
			dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:stop", racePath, heat.ID), map[string]any{})
		} else {
			dispatch(http.MethodPost, racePath+"/heats/current:stop", map[string]any{})
		}

	case 0x12: // RACE_ESTOP
		dispatch(http.MethodPost, s.radioDirectorRacePath(uid)+"/heats/current:emergencyStop", map[string]any{})
		s.radioMu.Lock()
		s.radioAlertSeq++
		s.radioAlertType = radioAlertEStop
		s.radioMu.Unlock()

	case 0x13: // RACE_RESTART
		if err := eng.ValidateStartGateTimer(""); err != nil {
			t, d := formatRadioCmdError(cmd, http.StatusConflict, err.Error())
			cmdErr.set(http.StatusConflict, t, d)
			break
		}
		rs := s.radioDirectorRaceSnapshot(uid)
		racePath := s.radioDirectorRacePath(uid)
		if rs.EmergencyStopped {
			dispatch(http.MethodPost, racePath+":resume", map[string]any{"preemptOngoing": true})
		}
		heat := radioBFFDisplayHeat(&rs)
		target := "current"
		if heat != nil {
			target = heat.ID
		}
		if heat != nil && heat.State == domain.HeatConfirmed {
			dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:unlock", racePath, target), map[string]any{})
		}
		dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:reset", racePath, target), map[string]any{})
		dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:start", racePath, target), map[string]any{"preemptOngoing": true})

	case 0x14: // RACE_CONFIRM_NEXT
		rs := s.radioDirectorRaceSnapshot(uid)
		racePath := s.radioDirectorRacePath(uid)
		heat := radioBFFDisplayHeat(&rs)
		target := "current"
		wasFinished := false
		if heat != nil {
			target = heat.ID
			if heat.State == domain.HeatFinished {
				wasFinished = true
				if dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:confirm", racePath, target), map[string]any{}) >= 400 {
					break
				}
			}
		}
		if wasFinished {
			rsAfter := s.radioDirectorRaceSnapshot(uid)
			curAfter := radioBFFDisplayHeat(&rsAfter)
			alreadyStagedNext := curAfter != nil && curAfter.ID != target && (curAfter.State == domain.HeatReady || curAfter.State == domain.HeatStaged)
			if !alreadyStagedNext && !rsAfter.IsComplete && rsAfter.NextReadyHeatID != "" {
				dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:nextHeat", racePath, target), map[string]any{})
			}
		} else {
			dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:nextHeat", racePath, target), map[string]any{})
		}

	case 0x15, 0x16: // RACE_PREV_HEAT / RACE_NEXT_HEAT (or direct 1-based heat index when cmd==0x16 && arg0>=1; arg1==1 unstages)
		rs := s.radioDirectorRaceSnapshot(uid)
		racePath := s.radioDirectorRacePath(uid)
		heats := orderedRadioRaceHeats(&rs)
		targetID := ""
		if cmd == 0x16 && arg0 >= 1 {
			idx := int(arg0) - 1
			if idx >= 0 && idx < len(heats) {
				if arg1 == 1 {
					if err := eng.UnstageRaceHeat(rs.RaceID, heats[idx].ID); err != nil {
						cmdErr.set(http.StatusConflict, "CANNOT UNSTAGE", err.Error())
					} else if s.hooks.OnMutation != nil {
						s.hooks.OnMutation()
					}
					break
				}
				if heats[idx].State == domain.HeatWaiting {
					cmdErr.set(http.StatusConflict, "HEAT WAITING", "Awaiting upstream bracket results")
					break
				}
				targetID = heats[idx].ID
			}
		} else {
			prevID, nextID := radioBFFAdjacentHeats(&rs)
			targetID = nextID
			if cmd == 0x15 {
				targetID = prevID
			}
		}
		if targetID != "" {
			dispatch(http.MethodPost, fmt.Sprintf("%s/heats/%s:select", racePath, targetID), map[string]any{})
		}

	case 0x17: // RACE_TOGGLE_DNF (arg0 = 1..4 seat index)
		s.marshalRaceSeat(dispatch, &cmdErr, uid, int(arg0), 1)

	case 0x19: // RACE_ALERT_AND_PUSH_VTX (arg0: 0=alert+push current/on-deck, 1=buzz on-deck only)
		rs := s.radioDirectorRaceSnapshot(uid)
		heat := radioBFFDisplayHeat(&rs)
		if heat == nil {
			cmdErr.set(http.StatusConflict, "NO HEAT", "Select or generate a heat first")
			break
		}
		heatID := heat.ID
		pushCode := http.StatusOK
		if arg0 == 0 {
			pushCode = dispatch(http.MethodPost, "/v1/elrs-backpack:push-vtx", map[string]any{
				"scope":  "race",
				"heatId": heatID,
			})
		}
		if pushCode < 400 {
			s.radioMu.Lock()
			s.radioAlertSeq++
			s.radioAlertType = radioAlertOnDeck
			s.radioAlertHeatID = heatID
			if arg0 == 0 {
				s.radioVtxPushSeq++
			}
			s.radioMu.Unlock()
			if s.hooks.OnMutation != nil {
				s.hooks.OnMutation()
			}
		}

	case 0x1A: // RACE_MARSHAL_SEAT (arg0 = seatIndex 1..4, arg1 = ruling code 1..6 or 0x80|cxOrd)
		s.marshalRaceSeat(dispatch, &cmdErr, uid, int(arg0), int(arg1))

	case 0x1B: // RACE_MARSHAL_WAVE (arg0 = (op<<4)|(isPrac<<3)|(winMode<<2)|seatZero, arg1 = cxOrd or bin1, extra[0] = target bin1 for op=5)
		if (arg0 & 0x08) != 0 {
			s.marshalPracticeWaveformAction(dispatch, &cmdErr, uid, arg0, arg1, extra)
		} else {
			s.marshalRaceWaveformAction(dispatch, &cmdErr, uid, arg0, arg1, extra)
		}

	case 0x1C: // RACE_SET_PILOT_ATT (arg0 = slotIndex, arg1: 0=OUT/check-out, 1=IN/active, 2=away, 3=dnc, 4=dq)
		slot := int(arg0)
		racePath := s.radioDirectorRacePath(uid)
		if slot > 0 {
			switch arg1 {
			case 0:
				dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", racePath, slot), map[string]any{
					"checkedIn": false,
				})
			case 1:
				if dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", racePath, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "active",
				}) >= 400 {
					dispatch(http.MethodPost, racePath+"/pilots", map[string]any{"slotIndex": slot})
				}
			case 2:
				dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", racePath, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "away",
				})
			case 3:
				dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", racePath, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "dnc",
				})
			case 4:
				dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", racePath, slot), map[string]any{
					"checkedIn":  true,
					"attendance": "dq",
				})
			}
		}

	case 0x1D: // RACE_SET_PILOT_CH / RACE_AUTO_SEAT (arg0 = slotIndex; arg1 == 0xFF -> auto-assign seat, else (band<<4)|ch)
		slot := int(arg0)
		racePath := s.radioDirectorRacePath(uid)
		if slot > 0 {
			if arg1 == 0xFF {
				if dispatch(http.MethodPost, racePath+"/seats:autoAssign", map[string]any{
					"pilotSlotIndex": slot,
				}) >= 400 {
					cmdErr.set(http.StatusBadRequest, "NO OPEN SEAT", "No open heat seat available")
				}
			} else {
				band := int((arg1 >> 4) & 0x07)
				ch := int(arg1 & 0x0F)
				if band == 0 {
					band = 1
				}
				dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", racePath, slot), map[string]any{
					"band":    band,
					"channel": ch,
				})
			}
		}

	case 0x1E: // RACE_SET_ROSTER_FILTER (arg0: 0=all, 1=unassigned, 2=seated, 3=out; extra string = filter query)
		ck := uid
		if ck == "" {
			ck = "_default"
		}
		q := strings.TrimSpace(cleanRadioASCIIString(extra, 16))
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		if q == "" {
			delete(s.radioRaceRosterFilter, ck)
		} else {
			s.radioRaceRosterFilter[ck] = q
		}
		scope := arg0
		if scope > 3 {
			scope = 0
		}
		s.radioRaceRosterScope[ck] = scope
		s.radioMu.Unlock()

	case 0x1F: // RACE_ADD_PILOT (extra string = callsign; creates or reuses pilot & checks into current race)
		name := strings.TrimSpace(cleanRadioASCIIString(extra, 14))
		if name == "" {
			cmdErr.set(http.StatusBadRequest, "INVALID NAME", "Enter a pilot callsign first")
			break
		}
		existingSlot := 0
		for _, dp := range radioEnginePilots(eng) {
			if strings.EqualFold(strings.TrimSpace(dp.Callsign), name) {
				existingSlot = dp.SlotIndex
				break
			}
		}
		racePath := s.radioDirectorRacePath(uid)
		if existingSlot > 0 {
			if dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", racePath, existingSlot), map[string]any{
				"checkedIn":  true,
				"attendance": "active",
			}) >= 400 {
				dispatch(http.MethodPost, racePath+"/pilots", map[string]any{"slotIndex": existingSlot})
			}
		} else {
			dispatch(http.MethodPost, racePath+"/pilots", map[string]any{"callsign": name})
		}
		ck := uid
		if ck == "" {
			ck = "_default"
		}
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		delete(s.radioRaceRosterFilter, ck)
		s.radioMu.Unlock()

	// ---------------- Practice Director Opcodes (0x20..0x2F) ----------------
	case 0x20: // PRAC_START_OR_RESUME
		if eng.OperatingMode() != domain.ModePractice {
			dispatch(http.MethodPut, "/v1/timing/mode", map[string]any{"mode": "practice"})
		}
		pm := eng.PracticeSnapshot()
		sess := s.radioDirectorPracticeSession(&pm, uid)
		pracPath := s.radioDirectorPracticePath(&pm, uid)
		verb := "start"
		if sess != nil && sess.Active && sess.Paused {
			verb = "resume"
		}
		dispatch(http.MethodPost, pracPath+":"+verb, map[string]any{"preemptOngoing": true})

	case 0x21: // PRAC_PAUSE
		pm := eng.PracticeSnapshot()
		dispatch(http.MethodPost, s.radioDirectorPracticePath(&pm, uid)+":pause", map[string]any{})

	case 0x22: // PRAC_SPLIT_PACK
		dispatch(http.MethodPost, "/v1/practice/pack-loop:split", map[string]any{})

	case 0x23: // PRAC_CLEAR_LAPS
		pm := eng.PracticeSnapshot()
		dispatch(http.MethodPost, s.radioDirectorPracticePath(&pm, uid)+":clearLaps", map[string]any{})

	case 0x24: // PRAC_TOGGLE_AUTOPACK
		pm := eng.PracticeSnapshot()
		nextEn := !pm.PackLoopEnabled
		quiet := pm.PackLoopQuietSec
		if quiet <= 0 {
			quiet = 20
		}
		if arg0 > 0 {
			nextEn = true
			quiet = int(arg0)
		}
		dispatch(http.MethodPut, "/v1/practice/pack-loop", map[string]any{
			"enabled":  nextEn,
			"quietSec": quiet,
		})

	case 0x25: // PRAC_ASSIGN_CHANNEL (arg0 = slotIndex, arg1 = (band<<4)|ch)
		slot := int(arg0)
		band := int((arg1 >> 4) & 0x07)
		ch := int(arg1 & 0x0F)
		if band == 0 {
			band = 1
		}
		if slot > 0 {
			pm := eng.PracticeSnapshot()
			pracPath := s.radioDirectorPracticePath(&pm, uid)
			code := dispatch(http.MethodPatch, fmt.Sprintf("%s/pilots/%d", pracPath, slot), map[string]any{
				"band":    band,
				"channel": ch,
			})
			if code < 400 && ch > 0 {
				pCode := dispatch(http.MethodPost, "/v1/elrs-backpack:push-vtx", map[string]any{
					"scope":     "practice",
					"slotIndex": slot,
				})
				if pCode < 400 {
					s.radioMu.Lock()
					s.ensureRadioMapsLocked()
					s.radioVtxPushBySlot[slot]++
					s.radioMu.Unlock()
				}
			}
		}

	case 0x26: // PRAC_PUSH_ALL_VTX
		if dispatch(http.MethodPost, "/v1/elrs-backpack:push-vtx", map[string]any{"scope": "practice"}) < 400 {
			s.radioMu.Lock()
			s.radioVtxPushSeq++
			s.radioMu.Unlock()
			if s.hooks.OnMutation != nil {
				s.hooks.OnMutation()
			}
		}

	case 0x27: // PRAC_TOGGLE_SCRATCH_LAP (arg0=lo, arg1=hi of lapIdLo16)
		targetLo16 := uint16(arg0) | (uint16(arg1) << 8)
		s.togglePracticeLapByLo16ForUID(dispatch, &cmdErr, targetLo16, 0, uid, true)

	case 0x28: // PRAC_NUDGE_MIN_LAP (arg1==1: exact seconds arg0 2..120; arg1==0: 0=-1s, 1=+1s)
		pm := eng.PracticeSnapshot()
		sess := s.radioDirectorPracticeSession(&pm, uid)
		rules := eng.Rules()
		if sess != nil && sess.Rules != nil {
			rules = sess.Rules.Normalized()
		}
		cur := math.Round(rules.MinLapSec)
		if arg1 == 1 || arg0 >= 2 {
			cur = math.Max(2, math.Min(120, float64(arg0)))
		} else if arg0 == 0 {
			cur = math.Max(2, cur-1)
		} else {
			cur = math.Min(120, cur+1)
		}
		rules.MinLapSec = cur
		dispatch(http.MethodPut, s.radioDirectorPracticePath(&pm, uid)+"/track/rules", rules)

	case 0x29: // PRAC_NUDGE_RF_SENS (arg1==1: exact percent arg0 0..100; arg1==0: 0=-5%, 1=+5%)
		pm := eng.PracticeSnapshot()
		sess := s.radioDirectorPracticeSession(&pm, uid)
		rules := eng.Rules()
		if sess != nil && sess.Rules != nil {
			rules = sess.Rules.Normalized()
		}
		cur := rules.RfSensitivityPct
		if arg1 == 1 || arg0 >= 2 {
			cur = int(arg0)
			if cur < 0 {
				cur = 0
			} else if cur > 100 {
				cur = 100
			}
		} else if arg0 == 0 {
			if cur-5 < 0 {
				cur = 0
			} else {
				cur -= 5
			}
		} else {
			if cur+5 > 100 {
				cur = 100
			} else {
				cur += 5
			}
		}
		rules.RfSensitivityPct = cur
		dispatch(http.MethodPut, s.radioDirectorPracticePath(&pm, uid)+"/track/rules", rules)

	case 0x2A: // PRAC_SET_MAX_LAP (uint16 seconds: arg0=lo, arg1=hi; 0=Off, 10..600s)
		pm := eng.PracticeSnapshot()
		sess := s.radioDirectorPracticeSession(&pm, uid)
		rules := eng.Rules()
		if sess != nil && sess.Rules != nil {
			rules = sess.Rules.Normalized()
		}
		sec := int(uint16(arg0) | (uint16(arg1) << 8))
		if sec <= 0 {
			rules.MaxLapSec = 0
		} else {
			if sec < 10 {
				sec = 10
			} else if sec > 600 {
				sec = 600
			}
			rules.MaxLapSec = float64(sec)
		}
		dispatch(http.MethodPut, s.radioDirectorPracticePath(&pm, uid)+"/track/rules", rules)

	case 0x2B: // PRAC_SET_MIN_CROSS (arg0 = centiseconds 0..200 => 0.00s..2.00s)
		pm := eng.PracticeSnapshot()
		sess := s.radioDirectorPracticeSession(&pm, uid)
		rules := eng.Rules()
		if sess != nil && sess.Rules != nil {
			rules = sess.Rules.Normalized()
		}
		cs := int(arg0)
		if cs < 0 {
			cs = 0
		} else if cs > 200 {
			cs = 200
		}
		rules.MinCrossingSec = float64(cs) / 100.0
		dispatch(http.MethodPut, s.radioDirectorPracticePath(&pm, uid)+"/track/rules", rules)

	case 0x2C: // PRAC_SET_BEEP_MODE (arg0: 0=off, 1=enter, 2=peak, 3=exit)
		pm := eng.PracticeSnapshot()
		sess := s.radioDirectorPracticeSession(&pm, uid)
		rules := eng.Rules()
		if sess != nil && sess.Rules != nil {
			rules = sess.Rules.Normalized()
		}
		switch arg0 {
		case 0:
			rules.BeepMode = domain.BeepModeOff
			rules.BeepOnCross = false
		case 1:
			rules.BeepMode = domain.BeepModeEnter
			rules.BeepOnCross = true
		case 2:
			rules.BeepMode = domain.BeepModePeak
			rules.BeepOnCross = true
		case 3:
			rules.BeepMode = domain.BeepModeExit
			rules.BeepOnCross = true
		}
		dispatch(http.MethodPut, s.radioDirectorPracticePath(&pm, uid)+"/track/rules", rules)

	case 0x2D: // PRAC_SET_PILOT_CHECKIN (arg0 = slotIndex, arg1 = 1 check in / 0 check out)
		slot := int(arg0)
		if slot > 0 {
			pm := eng.PracticeSnapshot()
			pracPath := s.radioDirectorPracticePath(&pm, uid)
			if arg1 != 0 {
				dispatch(http.MethodPost, pracPath+"/pilots", map[string]any{"slotIndex": slot})
			} else {
				dispatch(http.MethodDelete, fmt.Sprintf("%s/pilots/%d", pracPath, slot), nil)
			}
		}

	case 0x2E: // PRAC_SET_ROSTER_FILTER (arg0: 0=all pilots, 1=active/checked-in only; extra string = filter query)
		ck := uid
		if ck == "" {
			ck = "_default"
		}
		q := strings.TrimSpace(cleanRadioASCIIString(extra, 16))
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		if q == "" {
			delete(s.radioRosterFilter, ck)
		} else {
			s.radioRosterFilter[ck] = q
		}
		s.radioRosterActiveOnly[ck] = (arg0 != 0)
		s.radioMu.Unlock()

	case 0x2F: // PRAC_ADD_PILOT (extra string = callsign; creates or reuses pilot & checks into current practice)
		name := strings.TrimSpace(cleanRadioASCIIString(extra, 14))
		if name == "" {
			cmdErr.set(http.StatusBadRequest, "INVALID NAME", "Enter a pilot callsign first")
			break
		}
		existingSlot := 0
		for _, dp := range radioEnginePilots(eng) {
			if strings.EqualFold(strings.TrimSpace(dp.Callsign), name) {
				existingSlot = dp.SlotIndex
				break
			}
		}
		pm := eng.PracticeSnapshot()
		pracPath := s.radioDirectorPracticePath(&pm, uid)
		if existingSlot > 0 {
			dispatch(http.MethodPost, pracPath+"/pilots", map[string]any{"slotIndex": existingSlot})
		} else {
			dispatch(http.MethodPost, pracPath+"/pilots", map[string]any{"callsign": name})
		}
		ck := uid
		if ck == "" {
			ck = "_default"
		}
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		delete(s.radioRosterFilter, ck)
		s.radioMu.Unlock()

	// ---------------- Pilot Self-Service Opcodes (0x40..0x4F) ----------------
	case 0x40: // PILOT_CLAIM_SLOT (arg0 = slotIndex, arg1 low nibble: 1=Flying Director, 2=Practice Pilot, 3=Race Pilot; bit 4 (0x10) = pairOnly without session/race check-in; extra = optional ELRS binding phrase)
		slot := int(arg0)
		pairOnly := (arg1 & 0x10) != 0
		roleArg := arg1 & 0x0F
		isDirClaim := roleArg == 1 || curPage == radioPageDirSessions
		if slot > 0 && uid != "" {
			authOn := s.isRadioAuthEnabled()
			// If claiming an existing pilot who already has an ELRS UID configured (or whenever
			// main-app Authentication is enabled), require matching radio UID or ELRS binding phrase!
			if !isDirClaim || authOn {
				var targetPilot *domain.PilotSlot
				for _, dp := range radioEnginePilots(eng) {
					if dp.SlotIndex == slot {
						cp := dp
						targetPilot = &cp
						break
					}
				}
				if targetPilot != nil {
					gUID := strings.ToUpper(strings.TrimSpace(targetPilot.ELRSGogglesUID))
					rUID := strings.ToUpper(strings.TrimSpace(targetPilot.ELRSRadioUID))
					if gUID != "" || rUID != "" {
						normCaller, _ := elrsosd.ParseOrDeriveUID(uid)
						normCaller = strings.ToUpper(strings.TrimSpace(normCaller))
						matched := normCaller != "" && (normCaller == gUID || normCaller == rUID)
						if !matched {
							phrase := cleanRadioASCIIString(extra, 48)
							if phrase != "" {
								if derived, dErr := elrsosd.ParseOrDeriveUID(phrase); dErr == nil {
									derived = strings.ToUpper(strings.TrimSpace(derived))
									matched = derived != "" && (derived == gUID || derived == rUID)
								}
							}
						}
						if !matched {
							cmdErr.set(http.StatusForbidden, "PILOT LOCKED", "Claimed by another radio's ELRS UID")
							break
						}
					} else if authOn {
						cmdErr.set(http.StatusForbidden, "AUTH LOCKED", "Ask Director to set your ELRS bind phrase")
						break
					} else if !s.isRadioPilotSelfClaimAllowed(eng) {
						cmdErr.set(http.StatusForbidden, "CLAIM DISABLED", "Pair your radio UID in SlapRF first")
						break
					}
				} else if authOn {
					cmdErr.set(http.StatusForbidden, "AUTH LOCKED", "Ask Director to set your ELRS bind phrase")
					break
				}
			}
			eng.ClearRadioSignedOutByAdmin(uid)
			eng.PromoteActiveRadioSession(uid, remoteIP, slot)
			s.bindRadioUIDToPilot(dispatch, uid, slot)
			if isDirClaim {
				if !pairOnly {
					if eng.OperatingMode() == domain.ModePractice {
						pm := eng.PracticeSnapshot()
						s.ensurePilotInPractice(dispatch, radioBFFDisplayPractice(&pm), slot)
					} else {
						s.checkInAndSeatRacePilot(mux, slot)
					}
				}
				if curPage == radioPagePilotClaimUID {
					curPage = radioPageDirSessions
					if eng.OperatingMode() == domain.ModePractice {
						curOff = 0x10
					} else {
						curOff = 0
					}
				}
			} else if curPage == radioPagePilotClaimUID {
				// Return the pilot to the exact app (Practice Pilot 0x15 or Race Pilot 0x17) that
				// initiated the claim, even if the server's active operatingMode is currently the
				// opposite mode — otherwise the Lua app drops the foreign page frame and times out!
				if roleArg == 2 {
					curPage = radioPagePracPilotMain
				} else if roleArg == 3 {
					curPage = radioPageRacePilotMain
				} else {
					ck := uid
					if ck == "" {
						ck = "_default"
					}
					s.radioMu.Lock()
					appPage := s.radioPilotAppByID[ck]
					s.radioMu.Unlock()
					if appPage == radioPagePracPilotMain || appPage == radioPageRacePilotMain {
						curPage = appPage
					} else if eng.OperatingMode() == domain.ModePractice {
						curPage = radioPagePracPilotMain
					} else {
						curPage = radioPageRacePilotMain
					}
				}
				curOff = 0
				if !pairOnly && curPage == radioPageRacePilotMain {
					s.checkInAndSeatRacePilot(mux, slot)
				}
			}
		}

	case 0x41: // PILOT_UNBIND_UID / SIGN OUT (arg0: 1=director, 2=practice pilot, 3=race pilot, 0=auto; arg1 bit1 (0x02) = sign-out keeping ELRS UID bind; arg1 bit2 (0x04) = full radio factory wipe)
		factoryWipe := (arg1 & 0x04) != 0
		isDirUnbind := !factoryWipe && (arg0 == 1 || (arg1&0x01) != 0 || (arg0 == 0 && curPage == radioPageDirSessions))
		keepElrsBind := (!factoryWipe && (arg1&0x02) != 0) || s.isRadioAuthEnabled()
		if uid != "" {
			prevSlot := s.resolvePilotSlotByUID(uid)
			ck := uid
			s.radioMu.Lock()
			appPage := s.radioPilotAppByID[ck]
			s.radioMu.Unlock()
			var isRaceCheckout, isPracCheckout bool
			if factoryWipe {
				isRaceCheckout = true
				isPracCheckout = true
			} else if !isDirUnbind {
				switch arg0 {
				case 2:
					isPracCheckout = true
				case 3:
					isRaceCheckout = true
				default:
					isRaceCheckout = curPage == radioPageRacePilotMain || curPage == radioPageRacePilotBoard || curPage == radioPageRacePilotStats || (appPage == radioPageRacePilotMain && curPage != radioPagePracPilotMain && curPage != radioPagePracPilotHist)
					isPracCheckout = !isRaceCheckout
				}
			}

			if !keepElrsBind {
				s.unbindRadioUID(dispatch, uid)
			}
			s.radioMu.Lock()
			s.ensureRadioMapsLocked()
			delete(s.radioClaimFilter, sessionKey)
			if !isFly {
				delete(s.radioClaimFilter, ck) // never carry a stale pilot filter into the next check-in
			}
			if factoryWipe {
				wipeKeys := []string{sessionKey}
				if !isFly {
					wipeKeys = append(wipeKeys, ck)
				}
				for _, key := range wipeKeys {
					delete(s.radioLastExecByID, key)
					delete(s.radioLastAckByID, key)
					delete(s.radioErrSeqByID, key)
					delete(s.radioHistBaseByID, key)
					delete(s.radioLastErrSeqByID, key)
					delete(s.radioLastErrPktByID, key)
					delete(s.radioPageByID, key)
					delete(s.radioPilotAppByID, key)
					delete(s.radioOffsetByID, key)
				}
				if !isFly {
					delete(s.radioRosterFilter, ck)
					delete(s.radioRosterActiveOnly, ck)
					delete(s.radioRaceRosterFilter, ck)
					delete(s.radioRaceRosterScope, ck)
					delete(s.radioRaceQueueFilter, ck)
					delete(s.radioRaceQueueScope, ck)
					delete(s.radioReviewHeatByID, ck)
					delete(s.radioReviewWinPage, ck)
					delete(s.radioDirRaceByID, ck)
					delete(s.radioDirPracByID, ck)
					delete(s.radioInDirView, ck)
					delete(s.radioPracReviewSlot, ck)
					delete(s.radioPracReviewWinPage, ck)
					delete(s.radioPracReviewWinCrossIDs, ck)
				}
			}
			s.radioMu.Unlock()

			if factoryWipe {
				normUID := normalizeRadioUIDHex(uid)
				if normUID != "" {
					clearedRaceIDs := make(map[string]bool)
					for _, rc := range eng.EventSnapshot().Races {
						if normalizeRadioUIDHex(rc.DirectorRadioUID) == normUID {
							clearedRaceIDs[rc.RaceID] = true
							_, _ = eng.EventAction(tracker.EventActionPayload{
								Action:           "set_director",
								RaceID:           rc.RaceID,
								SlotIndex:        rc.DirectorSlotIndex,
								Callsign:         rc.DirectorCallsign,
								DirectorRadioUID: "",
							})
							didMutate = true
						}
					}
					if curRs := eng.RaceSnapshot(); normalizeRadioUIDHex(curRs.DirectorRadioUID) == normUID && !clearedRaceIDs[curRs.RaceID] {
						dispatch(http.MethodPatch, "/v1/race/sessions/current", map[string]any{
							"directorSlotIndex": curRs.DirectorSlotIndex,
							"directorRadioUid":  "",
						})
						didMutate = true
					}
					pm := eng.PracticeSnapshot()
					for _, ps := range pm.Sessions {
						if normalizeRadioUIDHex(ps.DirectorRadioUID) == normUID {
							_, _ = eng.PracticeAction(tracker.PracticeActionPayload{
								Action:           "set_director",
								SessionID:        ps.SessionID,
								SlotIndex:        ps.DirectorSlotIndex,
								Callsign:         ps.DirectorCallsign,
								DirectorRadioUID: "",
							})
							didMutate = true
						}
					}
				}
				if prevSlot > 0 {
					s.unseatAndCheckOutRacePilot(mux, prevSlot)
					eng.PublishRadioRaceEvent("pilot_checked_out", "", prevSlot, "")
					s.checkOutPracticePilot(dispatch, prevSlot)
					didMutate = true
				}
			} else if isRaceCheckout && prevSlot > 0 {
				s.unseatAndCheckOutRacePilot(mux, prevSlot)
				eng.PublishRadioRaceEvent("pilot_checked_out", "", prevSlot, "")
				didMutate = true
			} else if isPracCheckout && prevSlot > 0 {
				s.checkOutPracticePilot(dispatch, prevSlot)
				didMutate = true
			}
			if isDirUnbind {
				if !isDirectorRadioPage(curPage) {
					curPage = radioPageDirSessions
					if eng.OperatingMode() == domain.ModePractice {
						curOff = 0x10
					} else {
						curOff = 0
					}
				}
			} else if keepElrsBind {
				if isRaceCheckout {
					curPage = radioPageRacePilotMain
					curOff = 1
				} else {
					curPage = radioPagePracPilotMain
					curOff = 3
				}
			} else {
				curPage = radioPagePilotClaimUID
				curOff = 0
			}
		}

	case 0x42: // PILOT_TOGGLE_READY (arg0: 0=toggle, 1=explicit join/ready, 2=explicit leave/away; arg1: 1=explicit staged-heat ready)
		mySlot := s.resolvePilotSlotByUID(uid)
		if mySlot <= 0 {
			cmdErr.set(http.StatusBadRequest, "UNBOUND UID", "Claim your pilot callsign first")
			break
		}
		wantJoin := arg0 == 1
		wantLeave := arg0 == 2
		explicitSeatReady := arg1 == 1
		rs := eng.RaceSnapshot()
		if isOQ, auto, away, queued := radioRaceQueueInfo(&rs, mySlot); !explicitSeatReady && (isOQ || (rs.RaceID != "" && !rs.Generated)) {
			if wantLeave || (!wantJoin && queued != nil) {
				leftHeatID := ""
				if queued != nil {
					leftHeatID = queued.ID
					s.pilotLeaveUpcomingHeats(dispatch, mySlot)
				}
				if auto && !away {
					// Step away so auto re-queue skips this pilot until they tap I'M READY again
					dispatch(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/current/pilots/%d", mySlot), map[string]any{"attendance": "away"})
				}
				if cmdErr.status == 0 {
					eng.PublishRadioRaceEvent("pilot_unqueued", leftHeatID, mySlot, "")
				}
			} else {
				// Queue up for the next open heat (re-activating the pilot if they had stepped away)
				s.pilotQuickJoinUpcomingHeat(dispatch, &cmdErr, mySlot)
				if cmdErr.status == 0 {
					rsAfter := eng.RaceSnapshot()
					_, _, _, qAfter := radioRaceQueueInfo(&rsAfter, mySlot)
					qHeatID := ""
					if qAfter != nil {
						qHeatID = qAfter.ID
					}
					eng.PublishRadioRaceEvent("pilot_queued", qHeatID, mySlot, "")
				}
			}
			didMutate = true
			break
		}
		if h, _, _ := findPilotNextRaceHeat(&rs, mySlot); h != nil {
			nowReady := !s.isSeatReady(h.ID, mySlot)
			if wantJoin {
				nowReady = true
			} else if wantLeave {
				nowReady = false
			}
			s.setSeatReady(h.ID, mySlot, nowReady)
			didMutate = true
		} else {
			cmdErr.set(http.StatusConflict, "NOT IN A HEAT", "The Race Director has not seated you in an upcoming heat yet")
		}

	case 0x43: // PILOT_SYNC_MY_VTX
		mySlot := s.resolvePilotSlotByUID(uid)
		if mySlot <= 0 {
			cmdErr.set(http.StatusBadRequest, "UNBOUND UID", "Claim your pilot callsign first")
		} else {
			scope := "practice"
			if curPage == radioPagePracPilotMain || curPage == radioPagePracPilotHist {
				scope = "practice"
			} else if curPage == radioPageRacePilotMain || curPage == radioPageRacePilotBoard || curPage == radioPageRacePilotStats {
				scope = "race"
			} else if eng.OperatingMode() == domain.ModeRace {
				scope = "race"
			}
			if dispatch(http.MethodPost, "/v1/elrs-backpack:push-vtx", map[string]any{
				"scope":     scope,
				"slotIndex": mySlot,
			}) < 400 {
				s.radioMu.Lock()
				s.ensureRadioMapsLocked()
				s.radioVtxPushBySlot[mySlot]++
				s.radioMu.Unlock()
			}
		}

	case 0x44: // PILOT_ZIPPYQ_QUICK_JOIN
		mySlot := s.resolvePilotSlotByUID(uid)
		if mySlot <= 0 {
			cmdErr.set(http.StatusBadRequest, "UNBOUND UID", "Claim your pilot callsign first")
		} else if rsQ := eng.RaceSnapshot(); rsQ.Generated && !isRaceOpenQualifier(&rsQ) {
			cmdErr.set(http.StatusConflict, "FIXED BRACKET", "Heats are assigned by the Race Director")
		} else {
			s.pilotQuickJoinUpcomingHeat(dispatch, &cmdErr, mySlot)
		}

	case 0x45: // PILOT_ZIPPYQ_JOIN_CELL (arg0 = heat index hint, arg1 low nibble = seatIndex 1..8, 0x40 = explicit join, 0x80 = explicit leave, extra = displayed heat label/ID)
		mySlot := s.resolvePilotSlotByUID(uid)
		seatNum := arg1 & 0x0F
		wantJoin := (arg1 & 0x40) != 0
		wantLeave := (arg1 & 0x80) != 0
		if mySlot <= 0 {
			cmdErr.set(http.StatusBadRequest, "UNBOUND UID", "Claim your pilot callsign first")
		} else if rsQ := eng.RaceSnapshot(); rsQ.Generated && !isRaceOpenQualifier(&rsQ) {
			cmdErr.set(http.StatusConflict, "FIXED BRACKET", "Heats are assigned by the Race Director")
		} else if seatNum >= 1 && seatNum <= 8 {
			absIdx := int(arg0)
			if ref := cleanRadioASCIIString(extra, 16); ref != "" {
				absIdx = resolveRadioQueueHeatIndex(&rsQ, ref, int(arg0))
				if absIdx < 0 {
					if wantLeave {
						break
					}
					cmdErr.set(http.StatusConflict, "HEAT GONE", "That heat changed - pick a seat again")
					break
				}
			}
			s.pilotToggleZippyCell(dispatch, &cmdErr, mySlot, absIdx, int(seatNum), wantJoin, wantLeave)
		}

	case 0x46: // PILOT_ZIPPYQ_LEAVE (removes the pilot from EVERY upcoming editable heat)
		mySlot := s.resolvePilotSlotByUID(uid)
		if mySlot > 0 {
			if rsQ := eng.RaceSnapshot(); rsQ.Generated && !isRaceOpenQualifier(&rsQ) {
				cmdErr.set(http.StatusConflict, "FIXED BRACKET", "Ask the Race Director or Check Out instead")
			} else {
				s.pilotLeaveUpcomingHeats(dispatch, mySlot)
			}
		}

	case 0x47: // PILOT_PRAC_CLAIM_CH (arg0 = (band<<4)|ch; supports sharing channels safely via radio arm state!)
		mySlot := s.resolvePilotSlotByUID(uid)
		band := domain.Band((arg0 >> 4) & 0x07)
		if band == 0 {
			band = domain.BandRaceband
		}
		ch := arg0 & 0x0F
		if mySlot <= 0 {
			cmdErr.set(http.StatusBadRequest, "UNBOUND UID", "Claim your pilot callsign first")
		} else if ch == 0 {
			// Explicit channel=0 release (e.g. legacy LINK v0.1.0-v0.1.1 Monochrome `0x47, 0, 0`):
			// idempotently release the pilot's active Practice session channel to Pits.
			pm := eng.PracticeSnapshot()
			if sess := radioBFFDisplayPractice(&pm); sess != nil {
				for _, p := range sess.Pilots {
					if p.SlotIndex == mySlot && p.Channel > 0 {
						s.radioMu.Lock()
						s.ensureRadioMapsLocked()
						s.radioPitSavedCh[mySlot] = (uint8(p.Band) << 4) | (p.Channel & 0x0F)
						s.radioMu.Unlock()
						dispatch(http.MethodPatch, radioPracticePilotPath(sess, mySlot), map[string]any{
							"band":               int(p.Band),
							"channel":            0,
							"allowSharedChannel": true,
						})
						break
					}
				}
			}
		} else if ch >= 1 && ch <= 8 {
			eng.SetPilotRadioHeartbeat(mySlot, eng.IsPilotRadioArmed(mySlot))
			pm := eng.PracticeSnapshot()
			sess := radioBFFDisplayPractice(&pm)
			if sess == nil {
				dispatch(http.MethodPost, "/v1/practice/sessions", map[string]any{"name": "Open Practice"})
				pm = eng.PracticeSnapshot()
				sess = radioBFFDisplayPractice(&pm)
			}
			armedPartner := ""
			if sess != nil {
				for _, p := range sess.Pilots {
					if p.SlotIndex != mySlot && p.Band == band && p.Channel == ch && p.RadioArmed {
						armedPartner = strings.TrimSpace(p.Callsign)
						if armedPartner == "" {
							armedPartner = s.pilotCallsignBySlot(p.SlotIndex)
						}
						break
					}
				}
			}
			s.ensurePilotInPractice(dispatch, sess, mySlot)
			if dispatch(http.MethodPatch, radioPracticePilotPath(sess, mySlot), map[string]any{
				"band":               int(band),
				"channel":            int(ch),
				"allowSharedChannel": true,
			}) < 400 {
				s.radioMu.Lock()
				s.ensureRadioMapsLocked()
				s.radioPitSavedCh[mySlot] = (uint8(band) << 4) | ch
				s.radioMu.Unlock()

				if armedPartner != "" {
					// Safety guard: another pilot sharing this channel is currently ARMED & FLYING — do NOT blast VTX mid-air!
					cmdErr.set(http.StatusConflict, "CH IN AIR", fmt.Sprintf("%s%d active (%s) - wait to power", radioBandCodeLetter(band), ch, radioTruncASCII(armedPartner, 8)))
				} else {
					pCode := dispatch(http.MethodPost, "/v1/elrs-backpack:push-vtx", map[string]any{
						"scope":     "practice",
						"slotIndex": mySlot,
					})
					if pCode < 400 {
						s.radioMu.Lock()
						s.ensureRadioMapsLocked()
						s.radioVtxPushBySlot[mySlot]++
						s.radioMu.Unlock()
					}
				}
			}
		}

	case 0x48: // PILOT_PRAC_TOGGLE_PIT (arg0: 0=legacy toggle, 1=explicit release to pit, 2=explicit restore)
		mySlot := s.resolvePilotSlotByUID(uid)
		if mySlot > 0 {
			pm := eng.PracticeSnapshot()
			sess := radioBFFDisplayPractice(&pm)
			if arg0 != 1 {
				s.ensurePilotInPractice(dispatch, sess, mySlot)
				pm = eng.PracticeSnapshot()
				sess = radioBFFDisplayPractice(&pm)
			}
			if sess != nil {
				for _, p := range sess.Pilots {
					if p.SlotIndex == mySlot {
						if p.Channel > 0 {
							if arg0 != 2 {
								s.radioMu.Lock()
								s.ensureRadioMapsLocked()
								s.radioPitSavedCh[mySlot] = (uint8(p.Band) << 4) | (p.Channel & 0x0F)
								s.radioMu.Unlock()
								dispatch(http.MethodPatch, radioPracticePilotPath(sess, mySlot), map[string]any{
									"band":               int(p.Band),
									"channel":            0,
									"allowSharedChannel": true,
								})
							}
						} else if arg0 != 1 {
							restoreBand, restoreCh := s.pickFreeOrSavedPracticeChannel(sess, mySlot)
							dispatch(http.MethodPatch, radioPracticePilotPath(sess, mySlot), map[string]any{
								"band":               int(restoreBand),
								"channel":            int(restoreCh),
								"allowSharedChannel": true,
							})
						}
						break
					}
				}
			}
		}

	case 0x49: // PILOT_PRAC_SCRATCH_OWN_LAP (arg0=lo, arg1=hi)
		mySlot := s.resolvePilotSlotByUID(uid)
		if mySlot > 0 {
			targetLo16 := uint16(arg0) | (uint16(arg1) << 8)
			s.togglePracticeLapByLo16(dispatch, &cmdErr, targetLo16, mySlot)
		}

	case 0x4A: // PILOT_CREATE_AND_CLAIM (extra = ASCII callsign, arg0 = optional (band<<4)|ch, arg1 = flags: bit0=practice, bit1=director, bit4 (0x10)=pairOnly)
		callsign := cleanRadioASCIIString(extra, 16)
		if callsign == "" {
			cmdErr.set(http.StatusBadRequest, "EMPTY NAME", "Enter at least 1 character")
			break
		}
		authOnCreate := s.isRadioAuthEnabled()
		selfClaimCreate := s.isRadioPilotSelfClaimAllowed(eng)
		pairOnlyCreate := (arg1 & 0x10) != 0
		isDirCreate := (arg1&0x02) != 0 && !authOnCreate
		targetSlot := 0
		var existingPilot *domain.PilotSlot
		for _, p := range radioEnginePilots(eng) {
			if strings.EqualFold(strings.TrimSpace(p.Callsign), callsign) {
				cp := p
				existingPilot = &cp
				targetSlot = p.SlotIndex
				break
			}
		}
		if existingPilot != nil && !isDirCreate && uid != "" {
			gUID := normalizeRadioUIDHex(existingPilot.ELRSGogglesUID)
			rUID := normalizeRadioUIDHex(existingPilot.ELRSRadioUID)
			if gUID != "" || rUID != "" {
				normCaller := normalizeRadioUIDHex(uid)
				if normCaller == "" || (normCaller != gUID && normCaller != rUID) {
					cmdErr.set(http.StatusForbidden, "PILOT LOCKED", "Claimed by another radio's ELRS UID")
					break
				}
			} else if !selfClaimCreate {
				if authOnCreate {
					cmdErr.set(http.StatusForbidden, "AUTH LOCKED", "Ask Director to set your ELRS bind phrase")
				} else {
					cmdErr.set(http.StatusForbidden, "CLAIM DISABLED", "Pair your radio UID in SlapRF first")
				}
				break
			}
		} else if !isDirCreate && !selfClaimCreate {
			if authOnCreate {
				cmdErr.set(http.StatusForbidden, "AUTH LOCKED", "Ask Director to set your ELRS bind phrase")
			} else {
				cmdErr.set(http.StatusForbidden, "CLAIM DISABLED", "Pair your radio UID in SlapRF first")
			}
			break
		}
		ckCreate := uid
		if ckCreate == "" {
			ckCreate = "_default"
		}
		s.radioMu.Lock()
		createAppPage := s.radioPilotAppByID[ckCreate]
		s.radioMu.Unlock()
		isPracticeReq := (arg1&0x01) != 0 || curPage == radioPagePracPilotMain || curPage == radioPagePracPilotHist ||
			(createAppPage == radioPagePracPilotMain && (arg1&0x02) == 0 && curPage != radioPageRacePilotMain && curPage != radioPageRacePilotBoard && curPage != radioPageRacePilotStats) ||
			(createAppPage != radioPageRacePilotMain && (arg1&0x02) == 0 && curPage != radioPageRacePilotMain && eng.OperatingMode() == domain.ModePractice)
		if targetSlot <= 0 {
			if !pairOnlyCreate && isPracticeReq && (arg0&0x0F) >= 1 {
				pm := eng.PracticeSnapshot()
				if radioBFFDisplayPractice(&pm) == nil {
					dispatch(http.MethodPost, "/v1/practice/sessions", map[string]any{"name": "Open Practice"})
				}
				b := int((arg0 >> 4) & 0x07)
				if b == 0 {
					b = int(domain.BandRaceband)
				}
				payload := map[string]any{
					"callsign":           callsign,
					"band":               b,
					"channel":            int(arg0 & 0x0F),
					"allowSharedChannel": true,
				}
				if dispatch(http.MethodPost, "/v1/practice/sessions/current/pilots", payload) >= 400 {
					break
				}
			} else {
				if dispatch(http.MethodPost, "/v1/pilots", map[string]any{
					"callsign": callsign,
					"band":     int(domain.BandRaceband),
					"channel":  0,
					"enabled":  false,
				}) >= 400 {
					break
				}
			}
			for _, p := range radioEnginePilots(eng) {
				if strings.EqualFold(strings.TrimSpace(p.Callsign), callsign) {
					targetSlot = p.SlotIndex
					break
				}
			}
		} else if !pairOnlyCreate && isPracticeReq {
			pm := eng.PracticeSnapshot()
			s.ensurePilotInPractice(dispatch, radioBFFDisplayPractice(&pm), targetSlot)
		}
		if targetSlot > 0 {
			if uid != "" {
				eng.ClearRadioSignedOutByAdmin(uid)
				eng.PromoteActiveRadioSession(uid, remoteIP, targetSlot)
				s.bindRadioUIDToPilot(dispatch, uid, targetSlot)
			}
			if (arg1&0x02) != 0 || curPage == radioPageDirSessions {
				curPage = radioPageDirSessions
				if isPracticeReq {
					curOff = 0x10
				} else {
					curOff = 0
					if !pairOnlyCreate {
						s.checkInAndSeatRacePilot(mux, targetSlot)
					}
				}
			} else if isPracticeReq {
				curPage = radioPagePracPilotMain
				curOff = 0
			} else {
				curPage = radioPageRacePilotMain
				curOff = 0
				if !pairOnlyCreate {
					s.checkInAndSeatRacePilot(mux, targetSlot)
				}
			}
		}

	case 0x4B: // PILOT_SET_BINDING_PHRASE (arg0=0: extra=ASCII phrase or 6-byte UID; arg0=1: use radio's X-SlapRF-UID)
		mySlot := s.resolvePilotSlotByUID(uid)
		if mySlot <= 0 {
			cmdErr.set(http.StatusBadRequest, "UNBOUND UID", "Select or create your pilot first")
			break
		}
		var rawInput string
		if arg0 == 1 {
			if uid == "" {
				cmdErr.set(http.StatusBadRequest, "NO RADIO UID", "Backpack did not report a UID")
				break
			}
			rawInput = uid
		} else {
			rawInput = cleanRadioASCIIString(extra, 48)
			if rawInput == "" {
				cmdErr.set(http.StatusBadRequest, "EMPTY PHRASE", "Enter your ELRS binding phrase")
				break
			}
		}
		if err := eng.SetPilotELRSUIDs(mySlot, rawInput, rawInput, true); err != nil {
			cmdErr.set(http.StatusBadRequest, "INVALID UID", radioTruncASCII(err.Error(), 35))
			break
		}
		if uid != "" {
			s.radioMu.Lock()
			s.ensureRadioMapsLocked()
			s.radioUidToSlot[uid] = mySlot
			s.radioMu.Unlock()
		}
		s.logUserAction("ELRS", "Configured ExpressLRS binding phrase / UID from radio app (slot=%d)", mySlot)
		if s.hooks.OnMutation != nil {
			s.hooks.OnMutation()
		}

	case 0x4C: // PILOT_ARM_STATE (arg0: 1=armed, 0=disarmed)
		if isFly && (s.simulator == nil || !s.simulator.IsRunning()) {
			break
		}
		mySlot := s.resolvePilotSlotByUID(uid)
		if mySlot > 0 {
			wantArmed := arg0 != 0
			eng.SetPilotRadioHeartbeat(mySlot, wantArmed)
			if s.simulator != nil && s.simulator.IsRunning() {
				rs := eng.RaceSnapshot()
				raceActive := eng.OperatingMode() == domain.ModeRace && rs.Lifecycle == domain.LifecycleActive
				if wantArmed {
					if !raceActive || s.isSimRacePilotArmed(&rs, mySlot) {
						s.simulator.SetPilotArmed(mySlot, true)
					}
				} else {
					s.simulator.SetPilotArmed(mySlot, false)
				}
			}
		}

	case 0x4D: // PILOT_CLAIM_FILTER (extraStr = case-insensitive callsign substring; empty clears)
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		q := strings.TrimSpace(cleanRadioASCIIString(extra, 16))
		if q == "" {
			delete(s.radioClaimFilter, sessionKey)
		} else {
			s.radioClaimFilter[sessionKey] = q
		}
		s.radioMu.Unlock()
		curOff = 0

	case 0x4E: // PILOT_JOIN_EVENT (arg0: 0 = practice session check-in, 1 = race event check-in)
		mySlot := s.resolvePilotSlotByUID(uid)
		if mySlot <= 0 {
			cmdErr.set(http.StatusBadRequest, "UNBOUND UID", "Pair your radio to a pilot first")
			break
		}
		if !isFly {
			s.setRadioInDirView(uid, false)
		}
		if arg0 == 0 {
			if !isFly {
				eng.ClearRadioSignedOutByAdmin(uid)
				eng.PromoteActiveRadioSession(uid, remoteIP, mySlot)
			}
			eng.SetPilotRadioHeartbeat(mySlot, eng.IsPilotRadioArmed(mySlot))
			if uid != "" {
				s.radioMu.Lock()
				s.ensureRadioMapsLocked()
				s.radioPilotAppByID[sessionKey] = radioPagePracPilotMain
				if !isFly {
					s.radioPilotAppByID[uid] = radioPagePracPilotMain
				}
				s.radioMu.Unlock()
			}
			pm := eng.PracticeSnapshot()
			s.ensurePilotInPractice(dispatch, radioBFFDisplayPractice(&pm), mySlot)
			curPage = radioPagePracPilotMain
			curOff = 0
			didMutate = true
		} else {
			if !isFly {
				eng.ClearRadioSignedOutByAdmin(uid)
				eng.PromoteActiveRadioSession(uid, remoteIP, mySlot)
			}
			if uid != "" {
				s.radioMu.Lock()
				s.ensureRadioMapsLocked()
				s.radioPilotAppByID[sessionKey] = radioPageRacePilotMain
				if !isFly {
					s.radioPilotAppByID[uid] = radioPageRacePilotMain
				}
				s.radioMu.Unlock()
			}
			s.checkInAndSeatRacePilot(mux, mySlot)
			eng.PublishRadioRaceEvent("pilot_checked_in", "", mySlot, "")
			curPage = radioPageRacePilotMain
			curOff = 0
			didMutate = true
		}

	case 0x4F: // PILOT_PRAC_DELETE_OWN_LAP (arg0=lo, arg1=hi; uses director lap filter slot if set on handset, else caller's own slot)
		dirSlot := 0
		if !isFly {
			ck := radioClientKey(uid)
			s.radioMu.Lock()
			dirSlot = s.radioPracLapPilot[ck]
			s.radioMu.Unlock()
		}
		targetSlot := dirSlot
		if targetSlot <= 0 {
			targetSlot = s.resolvePilotSlotByUID(uid)
		}
		if targetSlot > 0 {
			targetLo16 := uint16(arg0) | (uint16(arg1) << 8)
			s.deletePracticeLapByLo16ForUID(dispatch, &cmdErr, targetLo16, targetSlot, uid, dirSlot > 0)
			curPage = radioPagePracPilotHist
			curOff = 0x80
		}

	case 0x50: // PILOT_HIST_SEEK (arg0=baseLo, arg1=(relVis<<3)|(baseHi&7): sets per-client window base for Page 0x16 and returns visible rows immediately)
		newBase := uint16(arg0) | (uint16(arg1&0x07) << 8)
		relVis := (arg1 >> 3) & 0x1F
		if relVis > 30 {
			relVis = 30
		}
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		s.radioHistBaseByID[sessionKey] = newBase
		s.radioMu.Unlock()
		curPage = radioPagePracPilotHist
		curOff = 0x80 | relVis

	case 0x51: // PILOT_PRAC_CLEAR_OWN_LAPS (deletes all laps for director-filtered pilot if set on handset, else calling pilot's slot only)
		ck := radioClientKey(uid)
		dirSlot := 0
		if !isFly {
			s.radioMu.Lock()
			dirSlot = s.radioPracLapPilot[ck]
			s.radioMu.Unlock()
		}
		targetSlot := dirSlot
		if targetSlot <= 0 {
			targetSlot = s.resolvePilotSlotByUID(uid)
		}
		if targetSlot > 0 {
			pracPath := "/v1/practice/sessions/current"
			if dirSlot > 0 {
				pm := eng.PracticeSnapshot()
				pracPath = s.radioDirectorPracticePath(&pm, uid)
			}
			dispatch(http.MethodDelete, fmt.Sprintf("%s/laps?slotIndex=%d", pracPath, targetSlot), nil)
			s.radioMu.Lock()
			s.ensureRadioMapsLocked()
			s.radioHistBaseByID[sessionKey] = 0
			if !isFly {
				s.radioHistBaseByID[ck] = 0
			}
			s.radioMu.Unlock()
			curPage = radioPagePracPilotHist
			curOff = 0x80
		}

	case 0x52: // ADMIN_ACK_NOTICE (arg0 = noticeSeq)
		if isFly {
			if eng.AckCompanionNotice(uid, arg0) {
				didMutate = true
			}
		} else if acked, wasLogout := eng.AckRadioNotice(uid, remoteIP, arg0); acked {
			didMutate = true
			if wasLogout {
				curPage = radioPageDirSessions
				curOff = 0
				s.radioMu.Lock()
				s.ensureRadioMapsLocked()
				s.radioPageByID[sessionKey] = radioPageDirSessions
				s.radioOffsetByID[sessionKey] = 0
				s.radioPilotAppByID[sessionKey] = radioPageDirSessions
				s.radioMu.Unlock()
			}
		}
	}

	if didMutate && s.hooks.OnMutation != nil {
		s.hooks.OnMutation()
	}

	return curPage, curOff, cmdErr.title, cmdErr.detail, cmdErr.status
}

func (s *Server) radioMarshalTargetHeat(rs *domain.RaceTournamentState, uid string) *domain.RaceHeat {
	if rs == nil {
		return nil
	}
	ck := uid
	if ck == "" {
		ck = "_default"
	}
	s.radioMu.Lock()
	selID := ""
	if s.radioReviewHeatByID != nil {
		selID = s.radioReviewHeatByID[ck]
	}
	s.radioMu.Unlock()
	if selID != "" {
		for i := range rs.Heats {
			if rs.Heats[i].ID == selID {
				return &rs.Heats[i]
			}
		}
	}
	return radioBFFDisplayHeat(rs)
}

func (s *Server) marshalRaceSeat(dispatch func(string, string, any) int, cmdErr *radioCmdErrorRecorder, uid string, seatIdx int, ruling int) {
	rs := s.radioDirectorRaceSnapshot(uid)
	racePath := s.radioDirectorRacePath(uid)
	heat := s.radioMarshalTargetHeat(&rs, uid)
	if heat == nil {
		cmdErr.set(http.StatusConflict, "NO HEAT", "Select or generate a heat first")
		return
	}
	if heat.State == domain.HeatConfirmed {
		cmdErr.set(http.StatusConflict, "HEAT LOCKED", "Switch to Review to edit rulings")
		return
	}
	if seatIdx < 1 || seatIdx > len(heat.Seats) {
		cmdErr.set(http.StatusBadRequest, "INVALID SEAT", "Selected seat is out of range")
		return
	}
	seat := heat.Seats[seatIdx-1]
	if seat.PilotSlotIndex <= 0 {
		cmdErr.set(http.StatusConflict, "EMPTY SEAT", "No pilot assigned to this seat")
		return
	}
	path := fmt.Sprintf("%s/heats/%s/pilots/%d:marshal", racePath, heat.ID, seat.PilotSlotIndex)
	switch ruling {
	case 1:
		dispatch(http.MethodPost, path, map[string]any{"action": "toggle_dnf"})
	case 2:
		dispatch(http.MethodPost, path, map[string]any{"action": "toggle_dns"})
	case 3:
		dispatch(http.MethodPost, path, map[string]any{"action": "toggle_dq"})
	case 4:
		dispatch(http.MethodPost, path, map[string]any{"action": "add_lap"})
	case 5:
		// Scratch last recorded lap for this pilot in this heat
		for i := len(seat.Crossings) - 1; i >= 0; i-- {
			cx := seat.Crossings[i]
			if !cx.Invalidated && !cx.LapInvalidated {
				dispatch(http.MethodPost, path, map[string]any{
					"action":     "toggle_lap",
					"crossingId": cx.CrossingID,
				})
				return
			}
		}
		cmdErr.set(http.StatusConflict, "NO LAPS", "Pilot has no valid lap to scratch")
	case 6:
		dispatch(http.MethodPost, path, map[string]any{"action": "clear_override"})
	case 7:
		if seat.Status == domain.PilotHeatFinished {
			dispatch(http.MethodPost, path, map[string]any{"action": "clear_override"})
		} else {
			dispatch(http.MethodPost, path, map[string]any{"action": "set_finished"})
		}
	default:
		// Ruling 0x80 | cxOrdinal toggles a specific crossing marker tapped on the Marshal RSSI waveform!
		if (ruling & 0x80) != 0 {
			cxIdx := ruling & 0x7F
			if cxIdx >= 0 && cxIdx < len(seat.Crossings) {
				dispatch(http.MethodPost, path, map[string]any{
					"action":     "toggle_crossing",
					"crossingId": seat.Crossings[cxIdx].CrossingID,
				})
			} else {
				cmdErr.set(http.StatusBadRequest, "NO CROSSING", "Crossing marker no longer exists")
			}
		}
	}
}

func (s *Server) togglePracticeLapByLo16(dispatch func(string, string, any) int, cmdErr *radioCmdErrorRecorder, targetLo16 uint16, restrictSlot int) {
	s.togglePracticeLapByLo16ForUID(dispatch, cmdErr, targetLo16, restrictSlot, "", false)
}

func (s *Server) togglePracticeLapByLo16ForUID(dispatch func(string, string, any) int, cmdErr *radioCmdErrorRecorder, targetLo16 uint16, restrictSlot int, uid string, asDir bool) {
	pm := s.activeEngine().PracticeSnapshot()
	sess := radioBFFDisplayPractice(&pm)
	pracPath := "/v1/practice/sessions/current"
	if asDir {
		sess = s.radioDirectorPracticeSession(&pm, uid)
		pracPath = s.radioDirectorPracticePath(&pm, uid)
	} else if sess != nil && sess.SessionID != "" {
		pracPath = "/v1/practice/sessions/" + sess.SessionID
	}
	if sess == nil {
		cmdErr.set(http.StatusConflict, "NO SESSION", "Create a practice session first")
		return
	}
	for i := len(sess.Laps) - 1; i >= 0; i-- {
		lp := sess.Laps[i]
		if uint16(lp.LapID&0xFFFF) == targetLo16 {
			if restrictSlot > 0 && lp.SlotIndex != restrictSlot {
				cmdErr.set(http.StatusForbidden, "NOT YOUR LAP", "You can only scratch your own laps")
				return
			}
			dispatch(http.MethodPatch, fmt.Sprintf("%s/laps/%d", pracPath, lp.LapID), map[string]any{
				"invalidated": !lp.Invalidated,
			})
			return
		}
	}
	cmdErr.set(http.StatusNotFound, "LAP MISSING", "Lap is no longer in this session")
}

func (s *Server) deletePracticeLapByLo16(dispatch func(string, string, any) int, cmdErr *radioCmdErrorRecorder, targetLo16 uint16, restrictSlot int) {
	s.deletePracticeLapByLo16ForUID(dispatch, cmdErr, targetLo16, restrictSlot, "", false)
}

func (s *Server) deletePracticeLapByLo16ForUID(dispatch func(string, string, any) int, cmdErr *radioCmdErrorRecorder, targetLo16 uint16, restrictSlot int, uid string, asDir bool) {
	pm := s.activeEngine().PracticeSnapshot()
	sess := radioBFFDisplayPractice(&pm)
	pracPath := "/v1/practice/sessions/current"
	if asDir {
		sess = s.radioDirectorPracticeSession(&pm, uid)
		pracPath = s.radioDirectorPracticePath(&pm, uid)
	} else if sess != nil && sess.SessionID != "" {
		pracPath = "/v1/practice/sessions/" + sess.SessionID
	}
	if sess == nil {
		cmdErr.set(http.StatusConflict, "NO SESSION", "Create a practice session first")
		return
	}
	for i := len(sess.Laps) - 1; i >= 0; i-- {
		lp := sess.Laps[i]
		if uint16(lp.LapID&0xFFFF) == targetLo16 {
			if restrictSlot > 0 && lp.SlotIndex != restrictSlot {
				cmdErr.set(http.StatusForbidden, "NOT YOUR LAP", "You can only delete your own laps")
				return
			}
			dispatch(http.MethodDelete, fmt.Sprintf("%s/laps/%d", pracPath, lp.LapID), nil)
			return
		}
	}
	cmdErr.set(http.StatusNotFound, "LAP MISSING", "Lap is no longer in this session")
}

func (s *Server) bindRadioUIDToPilot(dispatch func(string, string, any) int, uid string, slotIndex int) {
	normUID := normalizeRadioUIDHex(uid)
	prevSlot := s.resolvePilotSlotByUID(uid)

	wsKey := s.radioWorkspaceUIDKey(normUID)
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	s.radioUidToSlot[uid] = slotIndex
	if normUID != "" {
		s.radioUidToSlot[normUID] = slotIndex
	}
	if wsKey != "" {
		s.radioUidToSlot[wsKey] = slotIndex
	}
	s.radioMu.Unlock()

	eng := s.activeEngine()
	if prevSlot > 0 && prevSlot != slotIndex {
		if dispatch != nil {
			s.checkOutPracticePilot(dispatch, prevSlot)
		}
		for _, p := range radioEnginePilots(eng) {
			if p.SlotIndex == prevSlot {
				pR := normalizeRadioUIDHex(p.ELRSRadioUID)
				pG := normalizeRadioUIDHex(p.ELRSGogglesUID)
				if normUID != "" && (pR == normUID || pG == normUID) && dispatch != nil {
					newG := p.ELRSGogglesUID
					newR := p.ELRSRadioUID
					if pG == normUID {
						newG = ""
					}
					if pR == normUID {
						newR = ""
					}
					dispatch(http.MethodPut, fmt.Sprintf("/v1/pilots/%d", p.SlotIndex), map[string]any{
						"callsign":          p.Callsign,
						"phoneticName":      p.PhoneticName,
						"color":             p.Color,
						"band":              int(p.Band),
						"channel":           int(p.Channel),
						"enabled":           p.Enabled,
						"enterThreshold":    p.EnterThreshold,
						"exitThreshold":     p.ExitThreshold,
						"elrsGogglesPhrase": "",
						"elrsRadioPhrase":   "",
						"elrsGogglesUid":    newG,
						"elrsRadioUid":      newR,
						"elrsOverrides":     p.ELRSOverrides,
					})
				}
				break
			}
		}
	}

	for _, p := range radioEnginePilots(eng) {
		if p.SlotIndex == slotIndex {
			gUID := strings.TrimSpace(p.ELRSGogglesUID)
			rUID := strings.TrimSpace(p.ELRSRadioUID)
			if gUID == "" || rUID == "" {
				setG := ""
				setR := ""
				if gUID == "" {
					setG = uid
				}
				if rUID == "" {
					setR = uid
				}
				_ = eng.SetPilotELRSUIDs(slotIndex, setG, setR, true)
			}
			break
		}
	}
	if s.hooks.OnMutation != nil {
		s.hooks.OnMutation()
	}
}

func (s *Server) unbindRadioUID(dispatch func(string, string, any) int, uid string) {
	normHex := normalizeRadioUIDHex(uid)
	wsKey := s.radioWorkspaceUIDKey(normHex)
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	prevSlot := s.radioUidToSlot[wsKey]
	if prevSlot == 0 {
		prevSlot = s.radioUidToSlot[normHex]
	}
	if prevSlot == 0 {
		prevSlot = s.radioUidToSlot[uid]
	}
	delete(s.radioUidToSlot, uid)
	if normHex != "" {
		delete(s.radioUidToSlot, normHex)
	}
	if wsKey != "" {
		delete(s.radioUidToSlot, wsKey)
	}
	s.radioMu.Unlock()

	eng := s.activeEngine()
	normUID := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(uid), ":", ""))
	cleared := false
	for _, p := range radioEnginePilots(eng) {
		pRadio := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(p.ELRSRadioUID), ":", ""))
		pGoggles := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(p.ELRSGogglesUID), ":", ""))
		if (prevSlot > 0 && p.SlotIndex == prevSlot) || (normUID != "" && (pRadio == normUID || pGoggles == normUID)) {
			// Clear both ELRS UIDs and release the pilot's channel (0 = PIT / unassigned)
			// so both the pilot slot and its VTX channel are immediately open for someone else.
			dispatch(http.MethodPut, fmt.Sprintf("/v1/pilots/%d", p.SlotIndex), map[string]any{
				"callsign":          p.Callsign,
				"phoneticName":      p.PhoneticName,
				"color":             p.Color,
				"band":              int(p.Band),
				"channel":           0,
				"enabled":           p.Enabled,
				"enterThreshold":    p.EnterThreshold,
				"exitThreshold":     p.ExitThreshold,
				"elrsGogglesPhrase": "",
				"elrsRadioPhrase":   "",
				"elrsGogglesUid":    "",
				"elrsRadioUid":      "",
				"elrsOverrides":     p.ELRSOverrides,
			})
			pm := eng.PracticeSnapshot()
			if sess := radioBFFDisplayPractice(&pm); sess != nil {
				for _, sp := range sess.Pilots {
					if sp.SlotIndex == p.SlotIndex && sp.Channel > 0 {
						band := int(sp.Band)
						if band == 0 {
							band = 1
						}
						dispatch(http.MethodPatch, fmt.Sprintf("/v1/practice/sessions/current/pilots/%d", p.SlotIndex), map[string]any{
							"band":    band,
							"channel": 0,
						})
						break
					}
				}
			}
			s.radioMu.Lock()
			delete(s.radioPitSavedCh, p.SlotIndex)
			s.radioMu.Unlock()
			cleared = true
		}
	}
	if cleared && s.hooks.OnMutation != nil {
		s.hooks.OnMutation()
	}
}

func (s *Server) checkOutPracticePilot(dispatch func(string, string, any) int, slotIndex int) {
	if slotIndex <= 0 {
		return
	}
	pm := s.activeEngine().PracticeSnapshot()
	if sess := radioBFFDisplayPractice(&pm); sess != nil {
		for _, p := range sess.Pilots {
			if p.SlotIndex == slotIndex {
				dispatch(http.MethodDelete, fmt.Sprintf("/v1/practice/sessions/current/pilots/%d", slotIndex), nil)
				break
			}
		}
	}
	s.radioMu.Lock()
	delete(s.radioPitSavedCh, slotIndex)
	s.radioMu.Unlock()
}

func (s *Server) ensurePilotInPractice(dispatch func(string, string, any) int, sess *domain.PracticeSession, slotIndex int) {
	if sess == nil || slotIndex <= 0 {
		return
	}
	for _, p := range sess.Pilots {
		if p.SlotIndex == slotIndex {
			return
		}
	}
	dispatch(http.MethodPost, "/v1/practice/sessions/current/pilots", map[string]any{
		"slotIndex":          slotIndex,
		"allowSharedChannel": true,
		"leaveUnassigned":    true,
	})
}

func (s *Server) pickFreeOrSavedPracticeChannel(sess *domain.PracticeSession, mySlot int) (domain.Band, uint8) {
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	saved := s.radioPitSavedCh[mySlot]
	s.radioMu.Unlock()

	taken := make(map[uint8]bool)
	if sess != nil {
		for _, p := range sess.Pilots {
			if p.SlotIndex != mySlot && p.Band == domain.BandRaceband && p.Channel >= 1 && p.Channel <= 8 {
				taken[p.Channel] = true
			}
		}
	}
	if saved != 0 {
		b := domain.Band((saved >> 4) & 0x07)
		c := saved & 0x0F
		if b != domain.BandRaceband || !taken[c] {
			if b == 0 {
				b = domain.BandRaceband
			}
			return b, c
		}
	}
	for _, ch := range []uint8{1, 3, 6, 8, 2, 4, 5, 7} {
		if !taken[ch] {
			return domain.BandRaceband, ch
		}
	}
	return domain.BandRaceband, 1
}

// isHeatEditableForSelfSlot reports whether pilots may still join/leave/swap seats in `h` from
// their radio: only heats whose lineup is known and that have not started (ready / staged).
func isHeatEditableForSelfSlot(h *domain.RaceHeat) bool {
	if h == nil {
		return false
	}
	switch h.State {
	case domain.HeatReady, domain.HeatStaged, "":
		return true
	case domain.HeatWaiting:
		// Freshly spawned / empty Open Qualifier packs sit in "waiting" until a pilot is seated;
		// bracket heats waiting on upstream feeder results stay locked.
		for _, st := range h.Seats {
			if st.Feeder != nil {
				return false
			}
		}
		return true
	default:
		return false
	}
}

// radioRaceQueueInfo summarizes how the Race Pilot QUEUE tab should behave for `mySlot`:
//   - isOQ: active stage is an Open Qualifier (self-queue allowed); false = fixed bracket schedule
//   - auto: Open Qualifier auto re-queues pilots after each heat
//   - away: pilot attendance is "away" (stepped away from the queue)
//   - queued: the upcoming editable heat (ready/staged) holding the pilot's seat, if any
func radioRaceQueueInfo(rs *domain.RaceTournamentState, mySlot int) (isOQ, auto, away bool, queued *domain.RaceHeat) {
	if rs == nil {
		return
	}
	isOQ = isRaceOpenQualifier(rs)
	if isOQ {
		_, stgIdx := findOpenQualRoundAndStage(rs)
		for i := range rs.Stages {
			if rs.Stages[i].Index == stgIdx {
				auto = rs.Stages[i].Settings.AutoRequeue
				break
			}
		}
	}
	if mySlot <= 0 {
		return
	}
	for _, rp := range rs.Roster {
		if rp.SlotIndex == mySlot {
			away = rp.Attendance == domain.AttendanceAway
			break
		}
	}
	for i := range rs.Heats {
		h := &rs.Heats[i]
		if !isHeatEditableForSelfSlot(h) {
			continue
		}
		for _, st := range h.Seats {
			if st.PilotSlotIndex == mySlot {
				queued = h
				return
			}
		}
	}
	return
}

func radioZippyWindowHeats(rs *domain.RaceTournamentState) ([]domain.RaceHeat, int) {
	if rs == nil || len(rs.Heats) == 0 {
		return nil, 0
	}
	cur := radioBFFDisplayHeat(rs)
	startIdx := 0
	if cur != nil {
		for i := range rs.Heats {
			if rs.Heats[i].ID == cur.ID {
				startIdx = i
				break
			}
		}
	}
	return rs.Heats, startIdx
}

func pilotHasCountedRaceHeat(rs *domain.RaceTournamentState, slotIndex int) bool {
	if rs == nil || slotIndex <= 0 {
		return false
	}
	for _, h := range rs.Heats {
		if h.State == domain.HeatWaiting || h.State == domain.HeatReady || h.State == domain.HeatStaged || h.State == domain.HeatAborted || h.Note == "Auto-advance (bye)" {
			continue
		}
		for _, st := range h.Seats {
			if st.PilotSlotIndex == slotIndex && st.Status != domain.PilotHeatDNS {
				return true
			}
		}
	}
	return false
}

func pilotIsSeatedInUpcomingOrLiveRaceHeat(rs *domain.RaceTournamentState, slotIndex int) bool {
	if rs == nil || slotIndex <= 0 {
		return false
	}
	for _, h := range rs.Heats {
		if h.State == domain.HeatFinished || h.State == domain.HeatConfirmed || h.State == domain.HeatAborted {
			continue
		}
		for _, st := range h.Seats {
			if st.PilotSlotIndex == slotIndex && st.Status != domain.PilotHeatDNS {
				return true
			}
		}
	}
	return false
}

func (s *Server) checkInAndSeatRacePilot(mux http.Handler, slot int) {
	if slot <= 0 {
		return
	}
	eng := s.activeEngine()
	rs := eng.RaceSnapshot()
	if rs.RaceID == "" && len(rs.Roster) == 0 && len(rs.Heats) == 0 {
		return
	}
	alreadyCheckedInActive := false
	for _, rp := range rs.Roster {
		if rp.SlotIndex == slot {
			alreadyCheckedInActive = rp.CheckedIn && domain.NormalizeAttendance(rp.Attendance) == domain.AttendanceActive
			break
		}
	}
	alreadySeatedOrRan := pilotIsSeatedInUpcomingOrLiveRaceHeat(&rs, slot) || pilotHasCountedRaceHeat(&rs, slot)
	// If the Director already checked this pilot in and they are already seated (or in Open Qualifier where pilots self-slot), check-in is a pure no-op!
	if alreadyCheckedInActive && (!rs.Generated || isRaceOpenQualifier(&rs) || alreadySeatedOrRan) {
		return
	}
	if !alreadyCheckedInActive {
		subReq := httptest.NewRequest(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/current/pilots/%d", slot), bytes.NewReader([]byte(`{"checkedIn":true,"attendance":"active"}`)))
		subReq.Header.Set("Content-Type", "application/json")
		subReq.Header.Set(internalSkipFullStateHeader, "1")
		mux.ServeHTTP(httptest.NewRecorder(), subReq)
	}
	rsAfter := eng.RaceSnapshot()
	if rsAfter.Generated && !isRaceOpenQualifier(&rsAfter) && !pilotIsSeatedInUpcomingOrLiveRaceHeat(&rsAfter, slot) && !pilotHasCountedRaceHeat(&rsAfter, slot) {
		seatBody := fmt.Sprintf(`{"pilotSlotIndex":%d}`, slot)
		seatReq := httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current/seats:autoAssign", bytes.NewReader([]byte(seatBody)))
		seatReq.Header.Set("Content-Type", "application/json")
		seatReq.Header.Set(internalSkipFullStateHeader, "1")
		mux.ServeHTTP(httptest.NewRecorder(), seatReq)
	}
}

func raceHasStartedForCheckout(rs *domain.RaceTournamentState) bool {
	if rs == nil {
		return false
	}
	if rs.Lifecycle != "" && rs.Lifecycle != domain.LifecycleDraft {
		return true
	}
	for _, h := range rs.Heats {
		if h.State == domain.HeatCountdown || h.State == domain.HeatRunning ||
			h.State == domain.HeatPaused || h.State == domain.HeatFinished ||
			(h.State == domain.HeatConfirmed && h.Note != "Auto-advance (bye)") {
			return true
		}
	}
	return false
}

func pilotCheckoutMarksRaceDNC(rs *domain.RaceTournamentState, slotIndex int) bool {
	if rs == nil || slotIndex <= 0 {
		return false
	}
	if pilotHasCountedRaceHeat(rs, slotIndex) {
		return true
	}
	if !raceHasStartedForCheckout(rs) {
		return false
	}
	if rs.Lifecycle == domain.LifecycleCompleted || rs.Lifecycle == domain.LifecycleScrapped || rs.IsComplete {
		return false
	}
	for _, rp := range rs.Roster {
		if rp.SlotIndex == slotIndex {
			att := domain.NormalizeAttendance(rp.Attendance)
			return rp.CheckedIn && att != domain.AttendanceDNC && att != domain.AttendanceDQ
		}
	}
	return false
}

func (s *Server) unseatAndCheckOutRacePilot(mux http.Handler, slot int) {
	if slot <= 0 {
		return
	}
	eng := s.activeEngine()
	rs := eng.RaceSnapshot()
	if rs.RaceID == "" && len(rs.Roster) == 0 && len(rs.Heats) == 0 {
		return
	}
	silentCall := func(method, path string, bodyJSON string) {
		if bodyJSON == "" {
			bodyJSON = `{}`
		}
		req := httptest.NewRequest(method, path, bytes.NewReader([]byte(bodyJSON)))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set(internalSkipFullStateHeader, "1")
		mux.ServeHTTP(httptest.NewRecorder(), req)
	}

	if pilotCheckoutMarksRaceDNC(&rs, slot) {
		// Race has already started (or pilot already has a counted heat): preserve race history, scratch upcoming seats, and mark DNC.
		silentCall(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/current/pilots/%d", slot), `{"checkedIn":true,"attendance":"dnc"}`)
		for i := range rs.Heats {
			s.setSeatReady(rs.Heats[i].ID, slot, false)
		}
		return
	}

	// No heats run/confirmed for this pilot yet:
	// 1. Check pilot out of the roster FIRST (regenerates cleanly if unstarted Draft without manual locks).
	silentCall(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/current/pilots/%d", slot), `{"checkedIn":false,"attendance":"active"}`)

	// 2. Unseat any remaining unstarted seats across ALL heats in the race (so they are removed from the heat rather than left sitting as DNS).
	rsAfter := eng.RaceSnapshot()
	oqStageByIdx := make(map[int]bool, len(rsAfter.Stages)+1)
	for _, stg := range rsAfter.Stages {
		if stg.Format == domain.FormatOpenQualifier {
			oqStageByIdx[stg.Index] = true
		}
	}
	for _, r := range rsAfter.Rounds {
		if r.StageFormat == domain.FormatOpenQualifier || domain.IsOpenQualRoundID(r.ID) {
			stgIdx := r.StageIndex
			if stgIdx < 1 {
				stgIdx = 1
			}
			oqStageByIdx[stgIdx] = true
		}
	}
	for i := range rsAfter.Heats {
		h := &rsAfter.Heats[i]
		if !isHeatEditableForSelfSlot(h) {
			continue
		}
		for si, st := range h.Seats {
			if st.PilotSlotIndex == slot {
				if oqStageByIdx[h.StageIndex] || h.StageFormat == domain.FormatOpenQualifier {
					silentCall(http.MethodPost, fmt.Sprintf("/v1/race/sessions/current/stages/%d/queue:dequeue", h.StageIndex), fmt.Sprintf(`{"pilotSlotIndex":%d,"heatId":%q,"seatIndex":%d}`, slot, h.ID, si+1))
				} else {
					silentCall(http.MethodPost, fmt.Sprintf("/v1/race/sessions/current/heats/%s/seats/%d:clear", h.ID, si+1), `{}`)
					silentCall(http.MethodPost, fmt.Sprintf("/v1/race/sessions/current/heats/%s/seats/%d:unlock", h.ID, si+1), `{}`)
				}
				s.setSeatReady(h.ID, slot, false)
			}
		}
	}
}

func isRaceOpenQualifier(rs *domain.RaceTournamentState) bool {
	if rs == nil {
		return false
	}
	activeStage := rs.ActiveStageIndex
	if activeStage < 1 {
		activeStage = 1
	}
	for _, stg := range rs.Stages {
		if stg.Index == activeStage || len(rs.Stages) == 1 {
			if stg.Format == domain.FormatOpenQualifier {
				return true
			}
			if stg.Format != "" && stg.Format != domain.FormatCustom {
				return false
			}
		}
	}
	for _, r := range rs.Rounds {
		if r.StageIndex == activeStage || r.StageIndex == 0 {
			if r.StageFormat == domain.FormatOpenQualifier || (r.StageFormat == "" && domain.IsOpenQualRoundID(r.ID)) {
				return true
			}
		}
	}
	if len(rs.Stages) == 0 && len(rs.Rounds) == 0 && rs.Config.MainFormat == domain.FormatOpenQualifier {
		return true
	}
	return false
}

func isRaceQualifierHeat(rs *domain.RaceTournamentState, h *domain.RaceHeat) bool {
	if rs == nil {
		return false
	}
	if h != nil {
		if strings.EqualFold(strings.TrimSpace(h.BracketLane), "qualifying") {
			return true
		}
		for _, r := range rs.Rounds {
			if r.ID == h.RoundID {
				if r.StageFormat == domain.FormatQualifying || r.StageFormat == domain.FormatOpenQualifier {
					return true
				}
				if r.StageFormat != "" && r.StageFormat != domain.FormatCustom {
					return false
				}
			}
		}
		for _, stg := range rs.Stages {
			if stg.Index == h.StageIndex {
				if stg.Format == domain.FormatQualifying || stg.Format == domain.FormatOpenQualifier {
					return true
				}
				if stg.Format != "" && stg.Format != domain.FormatCustom {
					return false
				}
			}
		}
	}
	if isRaceOpenQualifier(rs) {
		return true
	}
	activeStage := rs.ActiveStageIndex
	if activeStage < 1 {
		activeStage = 1
	}
	for _, stg := range rs.Stages {
		if stg.Index == activeStage || len(rs.Stages) == 1 {
			if stg.Format == domain.FormatQualifying || stg.Format == domain.FormatOpenQualifier {
				return true
			}
			if stg.Format != "" && stg.Format != domain.FormatCustom {
				return false
			}
		}
	}
	return rs.Config.MainFormat == domain.FormatQualifying || rs.Config.MainFormat == domain.FormatOpenQualifier
}

func findOpenQualRoundAndStage(rs *domain.RaceTournamentState) (string, int) {
	if rs == nil {
		return "", 1
	}
	activeStage := rs.ActiveStageIndex
	if activeStage < 1 {
		activeStage = 1
	}
	for _, r := range rs.Rounds {
		if r.StageIndex == activeStage && (r.StageFormat == domain.FormatOpenQualifier || domain.IsOpenQualRoundID(r.ID)) {
			return r.ID, activeStage
		}
	}
	for _, r := range rs.Rounds {
		if r.StageFormat == domain.FormatOpenQualifier || domain.IsOpenQualRoundID(r.ID) {
			stgIdx := r.StageIndex
			if stgIdx < 1 {
				stgIdx = activeStage
			}
			return r.ID, stgIdx
		}
	}
	for _, stg := range rs.Stages {
		if stg.Format == domain.FormatOpenQualifier {
			stgIdx := stg.Index
			if stgIdx < 1 {
				stgIdx = activeStage
			}
			return domain.OpenQualRoundID(stgIdx), stgIdx
		}
	}
	if rs.Config.MainFormat == domain.FormatOpenQualifier {
		return domain.OpenQualRoundID(activeStage), activeStage
	}
	return "", activeStage
}

func (s *Server) pilotLeaveUpcomingHeats(dispatch func(string, string, any) int, mySlot int) {
	s.pilotLeaveUpcomingHeatsExcept(dispatch, mySlot, "")
}

// pilotLeaveUpcomingHeatsExcept removes `mySlot` from EVERY upcoming editable heat (except
// `keepHeatID`). It re-reads the race after each removal because dequeuing the last pilot from an
// Open Qualifier heat deletes that heat and shifts the schedule, so stale indices can never leave
// the pilot stranded in an old seat.
func (s *Server) pilotLeaveUpcomingHeatsExcept(dispatch func(string, string, any) int, mySlot int, keepHeatID string) {
	if mySlot <= 0 {
		return
	}
	failed := make(map[string]bool)
	for attempt := 0; attempt < 32; attempt++ {
		rs := s.activeEngine().RaceSnapshot()
		oqStageByIdx := make(map[int]bool, len(rs.Stages)+1)
		for _, stg := range rs.Stages {
			if stg.Format == domain.FormatOpenQualifier {
				oqStageByIdx[stg.Index] = true
			}
		}
		for _, r := range rs.Rounds {
			if r.StageFormat == domain.FormatOpenQualifier || domain.IsOpenQualRoundID(r.ID) {
				stgIdx := r.StageIndex
				if stgIdx < 1 {
					stgIdx = 1
				}
				oqStageByIdx[stgIdx] = true
			}
		}
		var target *domain.RaceHeat
		targetSeat := -1
		for i := range rs.Heats {
			h := &rs.Heats[i]
			if (keepHeatID != "" && h.ID == keepHeatID) || failed[h.ID] || !isHeatEditableForSelfSlot(h) {
				continue
			}
			for si, st := range h.Seats {
				if st.PilotSlotIndex == mySlot {
					target = h
					targetSeat = si
					break
				}
			}
			if target != nil {
				break
			}
		}
		if target == nil {
			return
		}
		var code int
		if oqStageByIdx[target.StageIndex] || target.StageFormat == domain.FormatOpenQualifier {
			code = dispatch(http.MethodPost, fmt.Sprintf("/v1/race/sessions/current/stages/%d/queue:dequeue", target.StageIndex), map[string]any{
				"pilotSlotIndex": mySlot,
				"heatId":         target.ID,
				"seatIndex":      targetSeat + 1,
			})
		} else {
			code = dispatch(http.MethodPost, fmt.Sprintf("/v1/race/sessions/current/heats/%s/seats/%d:clear", target.ID, targetSeat+1), map[string]any{})
		}
		s.setSeatReady(target.ID, mySlot, false)
		if code >= 400 {
			failed[target.ID] = true
		}
	}
}

// resolveRadioQueueHeatIndex maps a Race Pilot QUEUE tap to an absolute `rs.Heats` index using the
// heat label/ID the radio displayed (`ref`), falling back to `absHint` only when it still matches.
func resolveRadioQueueHeatIndex(rs *domain.RaceTournamentState, ref string, absHint int) int {
	ref = strings.TrimSpace(ref)
	labelOf := func(h *domain.RaceHeat) string {
		if l := strings.TrimSpace(h.ShortLabel); l != "" {
			return l
		}
		return h.ID
	}
	if ref == "" {
		if absHint >= 0 && absHint < len(rs.Heats) {
			return absHint
		}
		return -1
	}
	for i := range rs.Heats {
		if strings.EqualFold(rs.Heats[i].ID, ref) || strings.EqualFold(labelOf(&rs.Heats[i]), ref) {
			return i
		}
	}
	up := strings.ToUpper(ref)
	if absHint >= 0 && absHint < len(rs.Heats) && strings.HasPrefix(strings.ToUpper(labelOf(&rs.Heats[absHint])), up) {
		return absHint
	}
	found := -1
	for i := range rs.Heats {
		if strings.HasPrefix(strings.ToUpper(labelOf(&rs.Heats[i])), up) {
			if found >= 0 {
				return -1 // ambiguous
			}
			found = i
		}
	}
	return found
}

func (s *Server) ensureRaceGeneratedForPilotJoin(dispatch func(string, string, any) int, mySlot int) domain.RaceTournamentState {
	rs := s.activeEngine().RaceSnapshot()
	if rs.RaceID == "" {
		return rs
	}
	// Only check in / re-activate the pilot when not already checked in & active,
	// avoiding redundant persistence & WebSocket broadcasts on every queue tap.
	alreadyCheckedInActive := false
	for _, rp := range rs.Roster {
		if rp.SlotIndex == mySlot {
			alreadyCheckedInActive = rp.CheckedIn && domain.NormalizeAttendance(rp.Attendance) == domain.AttendanceActive
			break
		}
	}
	if !alreadyCheckedInActive {
		dispatch(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/current/pilots/%d", mySlot), map[string]any{
			"checkedIn":  true,
			"attendance": "active",
		})
		rs = s.activeEngine().RaceSnapshot()
	}
	if !rs.Generated && len(rs.Stages) == 0 && len(rs.Rounds) == 0 && len(rs.Heats) == 0 {
		cfg := rs.Config.Normalized()
		if rs.TemplateID == "" {
			// Brand-new unconfigured race where pilots are self-queuing: initialize as Open Qualifier
			cfg.MainFormat = domain.FormatOpenQualifier
		}
		if cfg.PilotsPerHeat < 4 {
			cfg.PilotsPerHeat = 4
		}
		dispatch(http.MethodPut, "/v1/race/sessions/current/config", map[string]any{
			"config":   cfg,
			"generate": true,
		})
		rs = s.activeEngine().RaceSnapshot()
	}
	return rs
}

func (s *Server) pilotQuickJoinUpcomingHeat(dispatch func(string, string, any) int, cmdErr *radioCmdErrorRecorder, mySlot int) {
	rs := s.activeEngine().RaceSnapshot()
	if rs.RaceID == "" {
		cmdErr.set(http.StatusConflict, "NO RACE", "Create or select a race first")
		return
	}
	rs = s.ensureRaceGeneratedForPilotJoin(dispatch, mySlot)
	// If the pilot is already seated in an upcoming editable heat, keep their existing seat without spawning duplicate heats.
	if h, _, _ := findPilotNextRaceHeat(&rs, mySlot); h != nil && isHeatEditableForSelfSlot(h) {
		return
	}
	// If active stage is Open Qualifier, try native open_qual_enqueue first (spawns a new heat automatically if full!)
	if isRaceOpenQualifier(&rs) {
		_, stgIdx := findOpenQualRoundAndStage(&rs)
		code := dispatch(http.MethodPost, fmt.Sprintf("/v1/race/sessions/current/stages/%d/queue:enqueue", stgIdx), map[string]any{
			"pilotSlotIndex": mySlot,
		})
		if code >= 200 && code < 300 {
			return
		}
	}
	// Fallback: clear tentative queue:enqueue failure before scanning open non-feeder seats across upcoming heats
	priorErr := *cmdErr
	cmdErr.clear()
	rs = s.activeEngine().RaceSnapshot()
	heats, startIdx := radioZippyWindowHeats(&rs)
	for i := startIdx; i < len(heats); i++ {
		h := &heats[i]
		if !isHeatEditableForSelfSlot(h) {
			continue
		}
		for _, st := range h.Seats {
			if st.PilotSlotIndex == mySlot {
				return
			}
		}
		for si, st := range h.Seats {
			if st.PilotSlotIndex == 0 && st.Feeder == nil {
				dispatch(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/current/heats/%s/seats/%d", h.ID, si+1), map[string]any{
					"pilotSlotIndex": mySlot,
				})
				return
			}
		}
	}
	if priorErr.detail != "" {
		*cmdErr = priorErr
	} else {
		cmdErr.set(http.StatusConflict, "NO OPEN SEAT", "All upcoming heat seats are full")
	}
}

func (s *Server) pilotToggleZippyCell(dispatch func(string, string, any) int, cmdErr *radioCmdErrorRecorder, mySlot int, absHeatIdx int, seatNumber int, wantJoin, wantLeave bool) {
	rs := s.activeEngine().RaceSnapshot()
	if rs.RaceID == "" {
		cmdErr.set(http.StatusConflict, "NO RACE", "Create or select a race first")
		return
	}
	if absHeatIdx < 0 || absHeatIdx > 64 {
		cmdErr.set(http.StatusBadRequest, "INVALID HEAT", "Selected heat is out of range")
		return
	}
	rs = s.ensureRaceGeneratedForPilotJoin(dispatch, mySlot)
	if absHeatIdx >= len(rs.Heats) {
		openRoundID, _ := findOpenQualRoundAndStage(&rs)
		if openRoundID != "" && isRaceOpenQualifier(&rs) {
			for len(rs.Heats) <= absHeatIdx {
				prevLen := len(rs.Heats)
				dispatch(http.MethodPost, fmt.Sprintf("/v1/race/sessions/current/rounds/%s/heats", openRoundID), map[string]any{})
				rs = s.activeEngine().RaceSnapshot()
				if len(rs.Heats) <= prevLen {
					break
				}
			}
		}
	}
	if absHeatIdx < 0 || absHeatIdx >= len(rs.Heats) {
		if cmdErr.detail == "" {
			cmdErr.set(http.StatusConflict, "BRACKET FIXED", "Use Open Qualifier to add heats")
		}
		return
	}
	targetHeat := &rs.Heats[absHeatIdx]
	targetHeatID := targetHeat.ID
	if !isHeatEditableForSelfSlot(targetHeat) {
		cmdErr.set(http.StatusConflict, "HEAT LOCKED", "Heat already started or finished")
		return
	}
	if seatNumber < 1 || seatNumber > len(targetHeat.Seats) {
		cmdErr.set(http.StatusBadRequest, "INVALID SEAT", "Selected seat is out of range")
		return
	}
	targetSeat := targetHeat.Seats[seatNumber-1]
	if targetSeat.PilotSlotIndex == mySlot {
		if wantJoin {
			return
		}
		s.pilotLeaveUpcomingHeats(dispatch, mySlot)
		return
	}
	if wantLeave {
		return
	}
	if targetSeat.PilotSlotIndex != 0 {
		owner := s.pilotCallsignBySlot(targetSeat.PilotSlotIndex)
		cmdErr.set(http.StatusConflict, "SLOT TAKEN", fmt.Sprintf("Seat already taken by %s", owner))
		return
	}
	if targetSeat.Feeder != nil {
		cmdErr.set(http.StatusConflict, "BRACKET SEAT", "Seat awaits upstream bracket winner")
		return
	}
	// Clear any OTHER unstarted future booking first (preserving targetHeatID even if leaving an empty OQ heat deletes that other heat!)
	s.pilotLeaveUpcomingHeatsExcept(dispatch, mySlot, targetHeatID)
	if dispatch(http.MethodPatch, fmt.Sprintf("/v1/race/sessions/current/heats/%s/seats/%d", targetHeatID, seatNumber), map[string]any{
		"pilotSlotIndex": mySlot,
	}) < 400 {
		s.setSeatReady(targetHeatID, mySlot, false)
		s.radioMu.Lock()
		s.radioVtxPushSeq++
		s.radioMu.Unlock()
	}
}

// ============================================================================
// Paged 54-Byte Binary Frame Builders (`0x11` .. `0x1A`)
// ============================================================================

func (s *Server) buildRadioBinaryPage(page, offset uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.buildRadioBinaryPageForSession(page, offset, uid, radioClientKey(uid), ackSeq)
}

func (s *Server) buildRadioBinaryPageForSession(page, offset uint8, uid, sessionKey string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	if sessionKey == "" {
		sessionKey = radioClientKey(uid)
	}
	isFlySession := isFlySessionKey(sessionKey)
	// Pilot pages (0x15..0x19) automatically redirect to 0x1A Callsign Claim if UID isn't bound yet!
	if page >= radioPagePracPilotMain && page <= radioPageRacePilotStats {
		mySlot := s.resolvePilotSlotByUID(uid)
		// Race Pilot Step 1 Event Confirmation (0x17, o & 0x0F == 1) works before or after UID binding
		if page == radioPageRacePilotMain && (offset&0x80) == 0 && (offset&0x0F) == 1 {
			return s.encodePageRacePilotEventInfo(mySlot, ackSeq)
		}
		// Practice Pilot Step 1 Session Confirmation (0x15, (offset&0x80) == 0 && (offset&0x0F) == 3) works before or after UID binding.
		// Must require (offset&0x80) == 0 so multi-band Raceband ChNames (0x83) and ChNames12 half 1 (0x93 -> R5..R8) are never intercepted!
		if page == radioPagePracPilotMain && (offset&0x80) == 0 && (offset&0x0F) == 3 {
			return s.encodePagePracPilotEventInfo(mySlot, ackSeq)
		}
		if !isFlySession && page == radioPagePracPilotMain && (offset&0x80) == 0 && (offset&0x0F) == 5 {
			ck := radioClientKey(uid)
			s.radioMu.Lock()
			dirSlot := s.radioPracLapPilot[ck]
			s.radioMu.Unlock()
			if dirSlot > 0 {
				return s.encodePagePracPilotMyLapsForUID(dirSlot, uid, true, ackSeq)
			}
		}
		if !isFlySession && page == radioPagePracPilotHist {
			ck := radioClientKey(uid)
			s.radioMu.Lock()
			dirSlot := s.radioPracLapPilot[ck]
			s.radioMu.Unlock()
			if dirSlot > 0 {
				return s.encodePagePracPilotHistForSession(dirSlot, offset, uid, sessionKey, true, ackSeq)
			}
		}
		if mySlot <= 0 {
			return s.encodePagePilotClaimUIDForSession(uid, sessionKey, offset, uid != "", ackSeq)
		}
		switch page {
		case radioPagePracPilotMain:
			if !isFlySession {
				s.setRadioInDirView(uid, false)
				ck := radioClientKey(uid)
				s.radioMu.Lock()
				if s.radioPracLapPilot != nil {
					delete(s.radioPracLapPilot, ck)
				}
				s.radioMu.Unlock()
			}
			if (offset & 0x80) != 0 {
				reqBand := domain.Band((offset >> 1) & 0x07)
				if reqBand < domain.BandRaceband || reqBand > domain.BandBoscamB {
					reqBand = domain.BandRaceband
				}
				if (offset & 0x10) != 0 {
					return s.encodePagePracPilotChNames12(mySlot, reqBand, int(offset&0x01), ackSeq)
				}
				if (offset & 0x01) != 0 {
					return s.encodePagePracPilotChNames(mySlot, reqBand, true, ackSeq)
				}
				return s.encodePagePracPilotMainForBand(mySlot, reqBand, true, ackSeq)
			}
			if (offset & 0x0F) == 1 {
				return s.encodePagePracPilotChNames(mySlot, domain.BandRaceband, false, ackSeq)
			}
			if (offset & 0x0F) == 2 {
				return s.encodePagePilotProfile(page, mySlot, ackSeq)
			}
			if (offset & 0x0F) == 4 {
				return s.encodePagePracPilotMyLaps(mySlot, ackSeq)
			}
			return s.encodePagePracPilotMain(mySlot, ackSeq)
		case radioPagePracPilotHist:
			if !isFlySession {
				s.setRadioInDirView(uid, false)
			}
			return s.encodePagePracPilotHistForSession(mySlot, offset, uid, sessionKey, false, ackSeq)
		case radioPageRacePilotMain:
			if !isFlySession {
				s.setRadioInDirView(uid, false)
			}
			if (offset & 0x80) != 0 {
				return s.encodePageRacePilotHeatDetail(mySlot, offset&0x1F, false, ackSeq)
			}
			if (offset & 0x0F) == 2 {
				return s.encodePagePilotProfile(page, mySlot, ackSeq)
			}
			return s.encodePageRacePilotMain(mySlot, ackSeq)
		case radioPageRacePilotBoard:
			if !isFlySession {
				s.setRadioInDirView(uid, false)
			}
			return s.encodePageRacePilotBoard(mySlot, offset, ackSeq)
		case radioPageRacePilotStats:
			if (offset&0x80) == 0 && (offset&0x1F) >= 1 {
				if !isFlySession {
					s.setRadioInDirView(uid, false)
				}
				return s.encodePageRacePilotHeatDetail(mySlot, (offset&0x1F)-1, true, ackSeq)
			}
			return s.encodePageRacePilotStatsForUID(mySlot, offset, uid, ackSeq)
		case radioPageStandingsNames:
			if (offset & 0x80) != 0 {
				s.setRadioInDirView(uid, true)
				return s.encodePageRaceDirQueue(int(offset&0x1F)*2, true, uid, ackSeq)
			}
			return s.encodePageRaceStandingsNamesForUID(offset, uid, ackSeq)
		}
	}

	switch page {
	case radioPageStandingsNames:
		if (offset & 0x80) != 0 {
			s.setRadioInDirView(uid, true)
			return s.encodePageRaceDirQueue(int(offset&0x1F)*2, true, uid, ackSeq)
		}
		return s.encodePageRaceStandingsNamesForUID(offset, uid, ackSeq)
	case radioPagePilotClaimUID:
		return s.encodePagePilotClaimUIDForSession(uid, sessionKey, offset, uid != "", ackSeq)
	case radioPageRacePilotStats:
		if (offset&0x80) == 0 && (offset&0x1F) >= 1 {
			return s.encodePageRacePilotHeatDetail(0, (offset&0x1F)-1, true, ackSeq)
		}
		return s.encodePageRacePilotStatsForUID(0, offset, uid, ackSeq)
	case radioPageRaceDirHeats:
		s.setRadioInDirView(uid, true)
		return s.encodePageRaceDirHeats(offset, uid, ackSeq)
	case radioPagePracDirLive:
		s.setRadioInDirView(uid, true)
		return s.encodePagePracDirLive(offset, uid, ackSeq)
	case radioPagePracDirLaps:
		s.setRadioInDirView(uid, true)
		return s.encodePagePracDirLaps(offset, uid, ackSeq)
	case radioPageRaceMarshalRssi:
		s.setRadioInDirView(uid, true)
		offClean := offset &^ radioHeartbeatOffBit
		if (offClean & 0xF0) == 0xA0 {
			return s.encodePagePracDirPilotNamesForUID(offClean&0x0F, uid, ackSeq)
		}
		if (offClean & 0xF0) == 0xB0 {
			return s.encodePagePracticeMarshalRssi(offClean&0x0F, uid, ackSeq)
		}
		if (offClean & 0x80) != 0 {
			isRace := (offClean & 0x10) == 0
			return s.encodePageLiveSignals(isRace, int(offClean&0x07), ackSeq)
		}
		s.setRadioInDirView(uid, true)
		return s.encodePageRaceMarshalRssi(offClean&0x3F, uid, ackSeq)
	case radioPageDirSessions:
		return s.encodePageDirSessionsForSession(offset, uid, sessionKey, ackSeq)
	case radioPageRaceDirHeatFull:
		s.setRadioInDirView(uid, true)
		return s.encodePageRaceDirHeatFullForUID(offset, uid, ackSeq)
	default:
		if page == radioPageRaceDirRun {
			s.setRadioInDirView(uid, true)
		}
		if page == radioPageRaceDirRun && (offset&0x80) != 0 {
			return s.encodePageRaceMarshalRssi(offset&0x7F, uid, ackSeq)
		}
		if page == radioPageRaceDirRun && (offset&0x1F) >= 0x18 && (offset&0x1F) <= 0x1C {
			soloIdx := int(offset&0x1F) - 0x19
			return s.encodePageLiveSignals(true, soloIdx, ackSeq)
		}
		if page == radioPageRaceDirRun && (offset&0x1F) == 0x1E {
			return s.encodePageLiveSpectrum(true, ackSeq)
		}
		if page == radioPageRaceDirRun && ((offset&0x1F) == 0x1D || (offset&0x1F) == 0x10) {
			startIdx := 0
			if (offset & 0x1F) == 0x10 {
				startIdx = 4
			}
			return s.encodePageLiveSignalsNames(true, startIdx, ackSeq)
		}
		if page == radioPageRaceDirRun && (offset&0x18) == 0x10 && (offset&0x07) > 0 {
			return s.encodePageRaceTrackRulesForUID(offset&0x07, uid, ackSeq)
		}
		if page == radioPageRaceDirRun && (offset&0x1F) == 1 {
			return s.encodePageRaceTrackRulesForUID(0, uid, ackSeq)
		}
		if page == radioPageRaceDirRun && (offset&0x1F) == 2 {
			return s.encodePageRaceReviewSummary(uid, ackSeq)
		}
		if page == radioPageRaceDirRun && (offset&0x1F) == 0x1F {
			return s.encodePageRaceReviewNames(uid, ackSeq)
		}
		if page == radioPageRaceDirRun && (offset&0x1F) >= 3 && (offset&0x1F) <= 0x0F {
			return s.encodePageRaceDirRoster(int((offset&0x1F)-3)*2, true, uid, ackSeq)
		}
		if page == radioPageRaceDirRun {
			rs := s.radioDirectorRaceSnapshot(uid)
			if rs.RaceID != "" {
				st := s.buildRadioRaceBFF(&rs)
				st.AckSeq = ackSeq
				return st.encodeBinaryFrame()
			}
		}
		// Legacy fallback when no race is selected: buildRadioDirectorState handles Practice mode seamlessly.
		st := s.buildRadioDirectorState(ackSeq)
		return st.encodeBinaryFrame()
	}
}

func radioTrackRuleCapsByte(eng *tracker.Engine, beepCode uint8) uint8 {
	hw := eng.TimingHardwareMode()
	isSlapRF := hw == "" || hw == domain.HardwareModeSlapRF || hw == domain.HardwareModeSlapRFBLE || hw == domain.HardwareModeSlapRFWiFi || hw == domain.HardwareModeSlapRFNet
	isAi := isSlapRF && eng.MLStatus().Config.DetectorMode == "ai"
	out := (beepCode & 0x03) | 0x40 // bit 6 = capability flags present
	if !isSlapRF || isAi {
		out |= 0x10 // bit 4 = simple 2-state On/Off beep
	}
	if isSlapRF {
		out |= 0x20 // bit 5 = RF Sensitivity slider supported
	}
	return out
}

func applyRadioTrackRule(rules *domain.TimingRules, field, arg0 uint8) {
	switch field {
	case 1:
		rules.MinLapSec = math.Max(2, math.Min(120, float64(arg0)))
	case 2:
		v := int(arg0)
		if v < 0 {
			v = 0
		} else if v > 100 {
			v = 100
		}
		rules.RfSensitivityPct = v
	case 3:
		sec := int(arg0) * 5
		if sec <= 0 {
			rules.MaxLapSec = 0
		} else {
			if sec < 10 {
				sec = 10
			} else if sec > 600 {
				sec = 600
			}
			rules.MaxLapSec = float64(sec)
		}
	case 4:
		cs := int(arg0)
		if cs < 0 {
			cs = 0
		} else if cs > 200 {
			cs = 200
		}
		rules.MinCrossingSec = float64(cs) / 100.0
	case 5:
		switch arg0 {
		case 0:
			rules.BeepMode = domain.BeepModeOff
			rules.BeepOnCross = false
		case 1:
			rules.BeepMode = domain.BeepModeEnter
			rules.BeepOnCross = true
		case 2:
			rules.BeepMode = domain.BeepModePeak
			rules.BeepOnCross = true
		case 3:
			rules.BeepMode = domain.BeepModeExit
			rules.BeepOnCross = true
		}
	}
}

func applyRadioTrackRuleOverride(ov *domain.GateRuleOverrides, field, arg0 uint8) {
	clear := (arg0 == 0xFF)
	switch field {
	case 1:
		if clear {
			ov.MinLapSec = nil
		} else {
			v := math.Max(2, math.Min(120, float64(arg0)))
			ov.MinLapSec = &v
		}
	case 2:
		if clear {
			ov.RfSensitivityPct = nil
		} else {
			v := int(arg0)
			if v < 0 {
				v = 0
			} else if v > 100 {
				v = 100
			}
			ov.RfSensitivityPct = &v
		}
	case 3:
		if clear {
			ov.MaxLapSec = nil
		} else {
			sec := int(arg0) * 5
			var v float64
			if sec > 0 {
				if sec < 10 {
					sec = 10
				} else if sec > 600 {
					sec = 600
				}
				v = float64(sec)
			}
			ov.MaxLapSec = &v
		}
	case 4:
		if clear {
			ov.MinCrossingSec = nil
		} else {
			cs := int(arg0)
			if cs < 0 {
				cs = 0
			} else if cs > 200 {
				cs = 200
			}
			v := float64(cs) / 100.0
			ov.MinCrossingSec = &v
		}
	case 5:
		if clear {
			ov.BeepMode = nil
			ov.BeepOnCross = nil
		} else {
			var bm domain.CrossingBeepMode
			var bo bool
			switch arg0 {
			case 0:
				bm = domain.BeepModeOff
				bo = false
			case 1:
				bm = domain.BeepModeEnter
				bo = true
			case 2:
				bm = domain.BeepModePeak
				bo = true
			case 3:
				bm = domain.BeepModeExit
				bo = true
			}
			ov.BeepMode = &bm
			ov.BeepOnCross = &bo
		}
	}
}

func radioResolveScopedRules(base domain.TimingRules, gates []domain.TrackGate, scopeTimerID uint8) (domain.TimingRules, uint8, uint8) {
	eff := base.Normalized()
	if scopeTimerID == 0 {
		return eff, 0, 0
	}
	for _, g := range gates {
		if g.AssignedTimerID != scopeTimerID {
			continue
		}
		var mask uint8
		ov := g.RuleOverrides
		if ov.MinLapSec != nil {
			eff.MinLapSec = *ov.MinLapSec
			mask |= 0x01
		}
		if ov.MaxLapSec != nil {
			eff.MaxLapSec = *ov.MaxLapSec
			mask |= 0x02
		}
		if ov.MinCrossingSec != nil {
			eff.MinCrossingSec = *ov.MinCrossingSec
			mask |= 0x04
		}
		if ov.BeepMode != nil || ov.BeepOnCross != nil {
			if ov.BeepMode != nil {
				eff.BeepMode = *ov.BeepMode
			}
			if ov.BeepOnCross != nil {
				eff.BeepOnCross = *ov.BeepOnCross
			}
			mask |= 0x08
		}
		if ov.RfSensitivityPct != nil {
			eff.RfSensitivityPct = *ov.RfSensitivityPct
			mask |= 0x10
		}
		return eff, mask, scopeTimerID
	}
	return eff, 0, 0
}

// radioPackTrackTimers packs up to 6 timer records (6 bytes each, starting at pkt[14..49]):
//   +0: timerID (1..7)
//   +1: flags (bit0=online, bit1=onTrack, bit2=isStartFinish, bits4..7=1-based trackPos)
//   +2: battPct (0..100, or 255 if unknown)
//   +3..+5: 3-char ASCII label (e.g. "T1 ", "L1 ")
func radioPackTrackTimers(eng *tracker.Engine, gates []domain.TrackGate, timers []domain.DetectedTimer, pkt []byte) uint8 {
	orderedGates := append([]domain.TrackGate(nil), gates...)
	sort.SliceStable(orderedGates, func(i, j int) bool {
		if orderedGates[i].TrackOrder != orderedGates[j].TrackOrder {
			return orderedGates[i].TrackOrder < orderedGates[j].TrackOrder
		}
		return orderedGates[i].GateID < orderedGates[j].GateID
	})
	timerByID := make(map[uint8]domain.DetectedTimer, len(timers))
	for _, t := range timers {
		timerByID[t.TimerID] = t
	}
	primaryHubAllowed := domain.IsSlapRFPrimaryGateHubMode(eng.TimingHardwareMode())
	seen := make(map[uint8]bool, 8)
	type rec struct {
		tid     uint8
		flags   uint8
		battPct uint8
		label   string
	}
	var out []rec

	// 1. On-track gates in TrackOrder
	pos := uint8(0)
	for _, g := range orderedGates {
		if g.AssignedTimerID == 0 || seen[g.AssignedTimerID] {
			continue
		}
		pos++
		seen[g.AssignedTimerID] = true
		online := g.Online
		batt := uint8(255)
		lbl := strings.TrimSpace(g.TimerLabel)
		if t, ok := timerByID[g.AssignedTimerID]; ok {
			online = t.Online
			if t.BatteryPct > 0 {
				batt = radioClampU8(int(t.BatteryPct))
			}
			if strings.TrimSpace(t.TimerLabel) != "" {
				lbl = strings.TrimSpace(t.TimerLabel)
			}
		}
		if lbl == "" {
			lbl = fmt.Sprintf("T%d", g.AssignedTimerID)
		}
		var fl uint8 = 0x02 | ((pos & 0x0F) << 4)
		if online {
			fl |= 0x01
		}
		if g.Role == domain.GateRoleStartFinish {
			fl |= 0x04
		}
		ov := g.RuleOverrides
		if ov.MinLapSec != nil || ov.MaxLapSec != nil || ov.MinCrossingSec != nil || ov.BeepMode != nil || ov.BeepOnCross != nil || ov.RfSensitivityPct != nil {
			fl |= 0x08
		}
		out = append(out, rec{tid: g.AssignedTimerID, flags: fl, battPct: batt, label: lbl})
	}

	// 2. Off-track detected timers sorted by TimerID
	sortedTimers := append([]domain.DetectedTimer(nil), timers...)
	sort.SliceStable(sortedTimers, func(i, j int) bool {
		return sortedTimers[i].TimerID < sortedTimers[j].TimerID
	})
	for _, t := range sortedTimers {
		if t.TimerID == 0 || seen[t.TimerID] {
			continue
		}
		if t.IsHub && !primaryHubAllowed {
			continue
		}
		seen[t.TimerID] = true
		batt := uint8(255)
		if t.BatteryPct > 0 {
			batt = radioClampU8(int(t.BatteryPct))
		}
		lbl := strings.TrimSpace(t.TimerLabel)
		if lbl == "" {
			lbl = fmt.Sprintf("T%d", t.TimerID)
		}
		var fl uint8
		if t.Online {
			fl |= 0x01
		}
		out = append(out, rec{tid: t.TimerID, flags: fl, battPct: batt, label: lbl})
	}

	if len(out) > 6 {
		out = out[:6]
	}
	for i, r := range out {
		base := 14 + i*6
		pkt[base] = r.tid
		pkt[base+1] = r.flags
		pkt[base+2] = r.battPct
		copy(pkt[base+3:base+6], radioTruncASCII(r.label, 3))
	}
	return uint8(len(out))
}

func (s *Server) encodePageRaceTrackRules(scopeTimerID uint8, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePageRaceTrackRulesForUID(scopeTimerID, "", ackSeq)
}

func (s *Server) encodePageRaceTrackRulesForUID(scopeTimerID uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRaceDirHeats
	pkt[2] = 0x10 // Bit 4 marks Race Track Rules + Gates frame
	pkt[6] = ackSeq

	eng := s.activeEngine()
	rs := s.radioDirectorRaceSnapshot(uid)
	gates, timers, baseRules, err := eng.RaceTrackSnapshot(rs.RaceID)
	if err != nil {
		baseRules = eng.Rules()
		if rs.Rules != nil {
			baseRules = rs.Rules.Normalized()
		}
		_, gates, _, _, _ = eng.StateSnapshot()
		timers = eng.DetectedTimersSnapshot()
	}
	rules, ovMask, resolvedScope := radioResolveScopedRules(baseRules, gates, scopeTimerID)
	pkt[3] = radioClampU8(int(math.Round(rules.MinLapSec)))
	pkt[4] = radioClampU8(rules.RfSensitivityPct)
	maxSec := int(math.Round(rules.MaxLapSec))
	if maxSec < 0 {
		maxSec = 0
	} else if maxSec > 600 {
		maxSec = 600
	}
	pkt[5] = uint8(maxSec & 0xFF)
	pkt[7] = uint8((maxSec >> 8) & 0xFF)
	minCrossCs := int(math.Round(rules.MinCrossingSec * 100.0))
	if minCrossCs < 0 {
		minCrossCs = 0
	} else if minCrossCs > 200 {
		minCrossCs = 200
	}
	pkt[8] = uint8(minCrossCs)
	var beepCode uint8 = 1
	if !rules.BeepOnCross && rules.BeepMode == "" {
		beepCode = 0
	} else {
		switch rules.BeepMode {
		case domain.BeepModeOff:
			beepCode = 0
		case domain.BeepModeEnter:
			beepCode = 1
		case domain.BeepModePeak:
			beepCode = 2
		case domain.BeepModeExit:
			beepCode = 3
		default:
			if !rules.BeepOnCross {
				beepCode = 0
			}
		}
	}
	pkt[9] = radioTrackRuleCapsByte(eng, beepCode)
	pkt[10] = resolvedScope
	pkt[11] = ovMask
	pkt[12] = radioPackTrackTimers(eng, gates, timers, pkt[:])
	return pkt
}

// encodePageRaceReviewSummary packs the 4-seat summary (name, rank, laps, fin, time/DNF/DQ/DNS,
// and hotlap best time + lap number) of the director's selected Review heat (Page 0x12 flags 0x08).
//
// Wire layout (54 bytes):
//   [0]=magic, [1]=0x12, [2]=flags (0x08 | bit0 confirmed), [3]=targetLaps, [4]=ackSeq, [5]=0,
//   [6..53]=4 seats × 12 bytes (base = 6 + i*12):
//     +0..+5   : Callsign (6 ASCII)
//     +6       : Heat Rank/Position (bits 0..2, 1..7, 0 = unranked) | bestLapNum (bits 3..7, 0..31)
//     +7       : Laps (bits 0..6) | bit 7 = finished
//     +8..+9   : TotalTimeCs (uint16 LE) or 0xFFFF DNF / 0xFFFE DQ / 0xFFFD DNS
//     +10..+11 : bestLapCs (uint16 LE, centiseconds, 0 = none)
func (s *Server) encodePageRaceReviewSummary(uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRaceDirHeats
	pkt[4] = ackSeq

	rs := s.radioDirectorRaceSnapshot(uid)
	heat := s.radioMarshalTargetHeat(&rs, uid)
	var flags uint8 = 0x08 // Bit 3 marks Race Review Heat Summary frame
	if heat == nil {
		pkt[2] = flags
		return pkt
	}
	if heat.State == domain.HeatConfirmed {
		flags |= 0x01 // Bit 0 = confirmed
	}
	pkt[2] = flags
	pkt[3] = radioClampU8(heat.TargetLaps)
	for i := 0; i < 4 && i < len(heat.Seats); i++ {
		st := heat.Seats[i]
		base := 6 + i*12
		radioPutFixedASCII(pkt[base:base+6], st.Callsign)

		// Compute fastest valid lap (matching web RacesView.ts hotlap pill).
		seatOverridden := st.Status == domain.PilotHeatDQ || st.Status == domain.PilotHeatDNS ||
			(st.Status == domain.PilotHeatDNF && st.StatusOverridden)
		bestLapSec := 0.0
		bestLapNum := 0
		if !seatOverridden {
			for _, l := range st.Laps {
				if l.LapNumber >= 1 && !l.Invalidated && l.SplitTimeSec > 0 {
					if bestLapSec == 0 || l.SplitTimeSec < bestLapSec {
						bestLapSec = l.SplitTimeSec
						bestLapNum = l.LapNumber
					}
				}
			}
			if bestLapSec == 0 && st.BestLapSec > 0 {
				bestLapSec = st.BestLapSec
			}
		}
		if bestLapNum > 31 {
			bestLapNum = 31
		}
		var bestLapCs uint16
		if bestLapSec > 0 {
			bestLapCs = radioSecToCs(bestLapSec)
		}

		pos := st.Position
		if pos < 0 {
			pos = 0
		} else if pos > 7 {
			pos = 7
		}
		pkt[base+6] = uint8(pos&0x07) | uint8((bestLapNum&0x1F)<<3)

		lb := radioClampU8(st.LapsCompleted) & 0x7F
		if st.Status == domain.PilotHeatFinished {
			lb |= 0x80
		}
		pkt[base+7] = lb
		var code uint16
		switch st.Status {
		case domain.PilotHeatDNF:
			code = 0xFFFF
		case domain.PilotHeatDQ:
			code = 0xFFFE
		case domain.PilotHeatDNS:
			code = 0xFFFD
		default:
			if st.TotalTimeSec > 0 {
				code = radioSecToCs(st.TotalTimeSec)
			} else if st.BestLapSec > 0 {
				code = radioSecToCs(st.BestLapSec)
			}
		}
		binary.LittleEndian.PutUint16(pkt[base+8:base+10], code)
		binary.LittleEndian.PutUint16(pkt[base+10:base+12], bestLapCs)
	}
	return pkt
}

// encodePageRaceReviewNames packs full 12-char callsigns for the 4 seats of the selected Review heat
// (polled via Page 0x11 offset 0x1F; returns Page 0x12 sub-marker 0x0C).
func (s *Server) encodePageRaceReviewNames(uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRaceDirHeats
	pkt[2] = 0x0C
	pkt[4] = ackSeq

	rs := s.radioDirectorRaceSnapshot(uid)
	heat := s.radioMarshalTargetHeat(&rs, uid)
	if heat == nil {
		return pkt
	}
	for i := 0; i < 4 && i < len(heat.Seats); i++ {
		st := heat.Seats[i]
		base := 6 + i*12
		if st.PilotSlotIndex > 0 {
			radioPutFixedASCII(pkt[base:base+12], st.Callsign)
		}
	}
	return pkt
}

// encodePagePracDirPilotNames packs 3 checked-in Practice session pilots × 16 bytes ([+0]=slot, [+1..+15]=15-char callsign)
// (polled via Page 0x1B offsets 0xA0..0xBF; returns Page 0x14 sub-marker 0xFC).
func (s *Server) encodePagePracDirPilotNames(chunk, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePagePracDirPilotNamesForUID(chunk, "", ackSeq)
}

func (s *Server) encodePagePracDirPilotNamesForUID(chunk uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPagePracDirLaps
	pkt[2] = 0xFC
	pkt[3] = ackSeq

	eng := s.activeEngine()
	pm := eng.PracticeSnapshot()
	sess := s.radioDirectorPracticeSession(&pm, uid)
	if sess == nil {
		return pkt
	}
	start := int(chunk) * 3
	if start >= len(sess.Pilots) {
		start = 0
	}
	pkt[4] = radioClampU8(start)
	pkt[5] = radioClampU8(len(sess.Pilots))
	for c := 0; c < 3 && (start+c) < len(sess.Pilots); c++ {
		p := sess.Pilots[start+c]
		base := 6 + c*16
		pkt[base] = radioClampU8(p.SlotIndex)
		radioPutFixedASCII(pkt[base+1:base+16], p.Callsign)
	}
	return pkt
}

// encodeBinaryFrame packs Page `0x11` (`SlapRF_RaceDir.lua` RUN/MARSHAL + legacy `SlapRF.lua`).
func (st RadioDirectorStateResponse) encodeBinaryFrame() [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRaceDirRun
	pkt[2] = st.Flags
	phaseByte := st.Phase & 0x07
	if st.IsOpenQual {
		phaseByte |= 0x08
	}
	pkt[3] = phaseByte | ((st.TargetLaps & 0x0F) << 4)
	clkWord := st.ClockSec
	if (st.Flags & radioBFFFlagRaceMode) != 0 {
		clkWord = st.ClockTenths
	}
	if clkWord > 0x3FFF {
		clkWord = 0x3FFF
	}
	clkWord |= uint16(st.RaceLifecycle&0x03) << 14
	binary.LittleEndian.PutUint16(pkt[4:6], clkWord)
	pkt[6] = st.AckSeq
	if (st.Flags & radioBFFFlagRaceMode) != 0 {
		pkt[7] = st.HeatIndex
		pkt[13] = st.HeatTotal
	} else {
		pkt[7] = uint8(st.TotalLaps & 0xFF)
		pkt[13] = uint8(st.TotalLaps >> 8)
	}
	radioPutFixedASCII(pkt[8:13], st.Label)

	for i := 0; i < 4 && i < len(st.Seats); i++ {
		s := st.Seats[i]
		base := 14 + i*10
		radioPutFixedASCII(pkt[base:base+6], s.Name)
		bc := ((s.Band & 0x07) << 4) | (s.Ch & 0x0F)
		if s.Ready {
			bc |= 0x80
		}
		pkt[base+6] = bc
		code := s.Code
		lapByte := s.Laps & 0x7F
		if code < 0xFFFD && s.Pos > 0 && s.Pos <= 4 {
			lapByte = s.Laps & 0x3F
			if (s.Pos & 0x01) != 0 {
				lapByte |= 0x40
			}
			if code > 0x3FFF {
				code = 0x3FFF
			}
			code |= uint16((s.Pos>>1)&0x03) << 14
		}
		if s.Fin {
			lapByte |= 0x80
		}
		pkt[base+7] = lapByte
		binary.LittleEndian.PutUint16(pkt[base+8:base+10], code)
	}
	return pkt
}

func heatScheduleRowStateCode(h *domain.RaceHeat, isSelected bool) uint8 {
	if h == nil {
		return 0
	}
	switch h.State {
	case domain.HeatCountdown, domain.HeatRunning, domain.HeatPaused:
		return 3 // LIVE
	case domain.HeatFinished:
		return 4 // REVIEW
	case domain.HeatConfirmed:
		return 5 // DONE
	case domain.HeatWaiting:
		return 6 // WAIT (locked on upstream feeders)
	default:
		if isSelected || h.State == domain.HeatStaged {
			return 2 // STAGED
		}
		return 1 // READY
	}
}

// radioFormatSeatFeederLabel returns a compact bracket/seed feeder placeholder (<= maxLen ASCII bytes),
// such as "W1-H1 #1", "L2-H3 #2", or "Seed #1", for an undetermined seat awaiting upstream results.
func radioFormatSeatFeederLabel(rs *domain.RaceTournamentState, h *domain.RaceHeat, st *domain.HeatSeat, maxLen int) string {
	if st == nil || st.PilotSlotIndex > 0 || st.Feeder == nil || st.Feeder.IsBye {
		return ""
	}
	fd := st.Feeder
	if strings.TrimSpace(fd.FromHeatID) != "" {
		var srcH *domain.RaceHeat
		if rs != nil {
			for i := range rs.Heats {
				if rs.Heats[i].ID == fd.FromHeatID {
					srcH = &rs.Heats[i]
					break
				}
			}
		}
		srcLbl := ""
		if srcH != nil {
			srcLbl = strings.TrimSpace(srcH.ShortLabel)
		}
		if srcLbl == "" || srcLbl == fd.FromHeatID {
			srcLbl = race.FormatHeatShortLabel(fd.FromHeatID)
		}
		// Strip leading "S<N>-" stage prefix when within the same stage (or if needed to fit maxLen).
		if len(srcLbl) >= 4 && (srcLbl[0] == 'S' || srcLbl[0] == 's') && srcLbl[1] >= '0' && srcLbl[1] <= '9' {
			if dash := strings.IndexByte(srcLbl, '-'); dash >= 2 {
				allDigits := true
				for i := 1; i < dash; i++ {
					if srcLbl[i] < '0' || srcLbl[i] > '9' {
						allDigits = false
						break
					}
				}
				sameStage := srcH == nil || h == nil || srcH.StageIndex == h.StageIndex
				if allDigits && (sameStage || (maxLen > 0 && len(srcLbl)+3 > maxLen)) {
					srcLbl = srcLbl[dash+1:]
				}
			}
		}
		rank := fd.FromRank
		if rank <= 0 {
			rank = 1
		}
		suffix := fmt.Sprintf(" #%d", rank)
		out := srcLbl + suffix
		if maxLen > 0 && len(out) > maxLen {
			compact := srcLbl + fmt.Sprintf("#%d", rank)
			if len(compact) <= maxLen {
				return compact
			}
			if maxLen > len(suffix) {
				return srcLbl[:maxLen-len(suffix)] + suffix
			}
			return compact[:maxLen]
		}
		return out
	}
	rk := fd.FromStandingsRank
	if rk <= 0 {
		rk = fd.FromStageSeed
	}
	if rk > 0 {
		out := fmt.Sprintf("Seed #%d", rk)
		if maxLen > 0 && len(out) > maxLen {
			out = fmt.Sprintf("S#%d", rk)
			if len(out) > maxLen {
				out = out[:maxLen]
			}
		}
		return out
	}
	return ""
}

// encodePageRaceDirHeats packs Page `0x12`:
//   - Legacy mode (`offset & 0x80 == 0`, used by 128x64 monochrome): Selected Heat + Up-Next preview (`54` bytes).
//   - Scrollable schedule mode (`offset & 0x80 != 0`, `pairIdx = offset & 0x1F`): 2 consecutive heats at `start = pairIdx * 2` (`0..63`).
// encodePageRaceDirHeatFull packs Page `0x1D`: single heat with full 9-char callsigns (`54` bytes).
func (s *Server) encodePageRaceDirHeatFull(offset, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePageRaceDirHeatFullForUID(offset, "", ackSeq)
}

func (s *Server) encodePageRaceDirHeatFullForUID(offset uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRaceDirHeatFull
	pkt[6] = ackSeq

	rs := s.radioDirectorRaceSnapshot(uid)
	heats := orderedRadioRaceHeats(&rs)
	prevID, nextID := radioBFFAdjacentHeats(&rs)
	var flags uint8
	if prevID != "" {
		flags |= 1 << 0
	}
	if nextID != "" {
		flags |= 1 << 1
	}
	if isRaceOpenQualifier(&rs) {
		flags |= 1 << 2
	}

	curIdx := 0
	if rs.ActiveHeatID != "" {
		for i := range heats {
			if heats[i].ID == rs.ActiveHeatID {
				curIdx = i + 1
				break
			}
		}
	}
	pkt[2] = flags
	pkt[3] = radioClampU8(curIdx)
	pkt[4] = radioClampU8(len(heats))
	if len(heats) == 0 {
		return pkt
	}

	hi := int(offset&0x1F) | (int(offset&0x80) >> 2)
	if hi >= len(heats) {
		hi = len(heats) - 1
	}
	pkt[5] = radioClampU8(hi)
	h := &heats[hi]
	isSel := rs.ActiveHeatID != "" && h.ID == rs.ActiveHeatID
	var feederMask uint8

	lbl := strings.TrimSpace(h.ShortLabel)
	if lbl == "" {
		lbl = h.ID
	}
	radioPutFixedASCII(pkt[8:14], lbl)

	for i := 0; i < 4 && i < len(h.Seats); i++ {
		st := h.Seats[i]
		base := 14 + i*10
		bc := ((uint8(st.Band) & 0x07) << 4) | (st.Channel & 0x0F)
		if st.PilotSlotIndex > 0 && s.isSeatReady(h.ID, st.PilotSlotIndex) {
			bc |= 0x80
		}
		pkt[base] = bc
		if st.PilotSlotIndex > 0 {
			radioPutFixedASCII(pkt[base+1:base+10], st.Callsign)
		} else if fLbl := radioFormatSeatFeederLabel(&rs, h, &st, 9); fLbl != "" {
			feederMask |= 1 << (4 + i)
			radioPutFixedASCII(pkt[base+1:base+10], fLbl)
		}
	}
	pkt[7] = (heatScheduleRowStateCode(h, isSel) & 0x0F) | feederMask
	return pkt
}

func (s *Server) encodePageRaceDirQueue(start int, wide bool, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRaceDirHeats
	pkt[6] = ackSeq

	rs := s.radioDirectorRaceSnapshot(uid)
	ck := uid
	if ck == "" {
		ck = "_default"
	}
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	filterQ := strings.ToLower(strings.TrimSpace(s.radioRaceQueueFilter[ck]))
	scope := s.radioRaceQueueScope[ck] // 0=all, 1=queued, 2=flying, 3=away
	s.radioMu.Unlock()

	curStage := rs.ActiveStageIndex
	if curStage <= 0 {
		curStage = 1
	}
	type qStat struct {
		qState  uint8 // 0=ready, 1=queued, 2=flying, 3=away
		heatNum uint8
		bc      uint8
		packs   uint8
	}
	statsBySlot := make(map[int]*qStat, len(rs.Roster))
	for hIdx, h := range rs.Heats {
		inStage := (h.StageIndex == curStage) || (curStage == 1 && h.StageIndex == 0)
		if !inStage {
			continue
		}
		hNum := radioClampU8(hIdx + 1)
		isLive := (h.State == domain.HeatCountdown || h.State == domain.HeatRunning || h.State == domain.HeatPaused)
		isQueued := (h.State == "" || h.State == domain.HeatReady || h.State == domain.HeatStaged || h.State == domain.HeatWaiting)
		isDone := (h.State == domain.HeatFinished || h.State == domain.HeatConfirmed)
		for _, seat := range h.Seats {
			if seat.PilotSlotIndex <= 0 || seat.Status == domain.PilotHeatDNS {
				continue
			}
			qs := statsBySlot[seat.PilotSlotIndex]
			if qs == nil {
				qs = &qStat{}
				statsBySlot[seat.PilotSlotIndex] = qs
			}
			bc := ((uint8(seat.Band) & 0x07) << 4) | (seat.Channel & 0x0F)
			if isDone {
				qs.packs++
			} else if isLive {
				qs.qState = 2
				qs.heatNum = hNum
				qs.bc = bc
			} else if isQueued && qs.qState == 0 {
				qs.qState = 1
				qs.heatNum = hNum
				qs.bc = bc
			}
		}
	}

	type qRow struct {
		slot     int
		callsign string
		bc       uint8
		qState   uint8
		heatNum  uint8
		packs    uint8
	}
	rows := make([]qRow, 0, len(rs.Roster))
	queuedCnt := 0
	for _, ep := range rs.Roster {
		if !ep.CheckedIn {
			continue
		}
		if ep.Attendance == domain.AttendanceDQ || ep.Attendance == domain.AttendanceDNC || ep.Attendance == domain.AttendanceForfeit {
			continue
		}
		qs := statsBySlot[ep.SlotIndex]
		var stCode, hNum, bc, packs uint8
		if qs != nil {
			stCode, hNum, bc, packs = qs.qState, qs.heatNum, qs.bc, qs.packs
		}
		if bc == 0 && ep.PreferredChannel > 0 {
			bc = ((uint8(ep.PreferredBand) & 0x07) << 4) | (ep.PreferredChannel & 0x0F)
		}
		if ep.Attendance == domain.AttendanceAway {
			stCode = 3
		}
		if stCode == 1 {
			queuedCnt++
		}
		if filterQ != "" && !strings.Contains(strings.ToLower(ep.Callsign), filterQ) {
			continue
		}
		switch scope {
		case 1: // Queued
			if stCode != 1 {
				continue
			}
		case 2: // Flying
			if stCode != 2 {
				continue
			}
		case 3: // Away
			if stCode != 3 {
				continue
			}
		}
		rows = append(rows, qRow{
			slot:     ep.SlotIndex,
			callsign: ep.Callsign,
			bc:       bc,
			qState:   stCode,
			heatNum:  hNum,
			packs:    packs,
		})
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].slot < rows[j].slot })

	if start < 0 || start >= len(rows) {
		start = 0
	}
	var flags uint8 = 0x20 // Bit 5 marks Director Flight Queue frame
	if rs.Lifecycle == domain.LifecycleActive {
		flags |= 0x01
	}
	if wide {
		flags |= 0x08
	}
	pkt[2] = flags
	pkt[3] = 0x80 | (radioClampU8(start) & 0x7F)
	pkt[4] = radioClampU8(queuedCnt)
	pkt[5] = radioClampU8(len(rows))
	pkt[7] = radioClampU8(curStage)
	if wide {
		for r := 0; r < 2 && (start+r) < len(rows); r++ {
			it := rows[start+r]
			base := 8 + r*22
			radioPutFixedASCII(pkt[base:base+16], it.callsign)
			pkt[base+16] = it.bc
			pkt[base+17] = radioClampU8(it.slot)
			pkt[base+18] = it.qState
			pkt[base+19] = it.heatNum
			pkt[base+20] = it.packs
		}
		return pkt
	}
	for r := 0; r < 4 && (start+r) < len(rows); r++ {
		it := rows[start+r]
		base := 8 + r*11
		radioPutFixedASCII(pkt[base:base+6], it.callsign)
		pkt[base+6] = it.bc
		pkt[base+7] = radioClampU8(it.slot)
		pkt[base+8] = it.qState
		pkt[base+9] = it.heatNum
		pkt[base+10] = it.packs
	}
	return pkt
}

func (s *Server) encodePageRaceDirHeats(offset uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRaceDirHeats
	pkt[6] = ackSeq

	if (offset&0x80) == 0 && (offset&0x10) == 0 && (offset&0x0F) >= 1 {
		// Race Director Flight Queue mode (offset = 0x01 + chunkIdx, 4 pilots per frame, up to 60 pilots).
		return s.encodePageRaceDirQueue(int((offset&0x0F)-1)*4, false, uid, ackSeq)
	}

	rs := s.radioDirectorRaceSnapshot(uid)

	if (offset&0x80) == 0 && (offset&0x10) != 0 {
		// Race Roster mode (offset = 0x10 | chunkIdx, 4 pilots per frame, up to 64 pilots).
		return s.encodePageRaceDirRoster(int(offset&0x0F)*4, false, uid, ackSeq)
	}

	heats := orderedRadioRaceHeats(&rs)
	cur := radioBFFDisplayHeat(&rs)
	prevID, nextID := radioBFFAdjacentHeats(&rs)
	var flags uint8
	if prevID != "" {
		flags |= 1 << 0
	}
	if nextID != "" {
		flags |= 1 << 1
	}
	if isRaceOpenQualifier(&rs) {
		flags |= 1 << 2
	}

	curIdx := 0
	var nextHeat *domain.RaceHeat
	if cur != nil {
		for i := range heats {
			if heats[i].ID == cur.ID {
				curIdx = i + 1
			}
			if nextID != "" && heats[i].ID == nextID {
				nextHeat = &heats[i]
			}
		}
	}

	if (offset & 0x80) != 0 {
		flags |= 1 << 7 // Paged schedule list mode marker
		pkt[2] = flags
		pkt[3] = radioClampU8(curIdx)
		pkt[4] = radioClampU8(len(heats))
		start := int(offset&0x1F) * 2
		if start >= len(heats) && len(heats) > 0 {
			start = ((len(heats) - 1) / 2) * 2
		}
		pkt[5] = radioClampU8(start)

		var stNibbles uint8
		for slot := 0; slot < 2; slot++ {
			hi := start + slot
			if hi < 0 || hi >= len(heats) {
				continue
			}
			h := &heats[hi]
			isSel := cur != nil && h.ID == cur.ID
			stCode := heatScheduleRowStateCode(h, isSel) & 0x0F
			if slot == 0 {
				stNibbles |= stCode
			} else {
				stNibbles |= stCode << 4
			}
			lbl := strings.TrimSpace(h.ShortLabel)
			if lbl == "" {
				lbl = h.ID
			}
			lblOff := 8 + slot*6
			radioPutFixedASCII(pkt[lblOff:lblOff+6], lbl)
			seatBase := 20 + slot*16
			for i := 0; i < 4 && i < len(h.Seats); i++ {
				st := h.Seats[i]
				base := seatBase + i*4
				bc := ((uint8(st.Band) & 0x07) << 4) | (st.Channel & 0x0F)
				if s.isSeatReady(h.ID, st.PilotSlotIndex) {
					bc |= 0x80
				}
				pkt[base] = bc
				radioPutFixedASCII(pkt[base+1:base+4], st.Callsign)
			}
		}
		pkt[7] = stNibbles
		return pkt
	}

	if cur == nil {
		radioPutFixedASCII(pkt[8:14], "NONE")
		return pkt
	}
	pkt[2] = flags
	pkt[3] = radioClampU8(curIdx)
	pkt[4] = radioClampU8(len(rs.Heats))
	if cur.State == domain.HeatRunning || cur.State == domain.HeatCountdown {
		pkt[5] = 1
	}

	lbl := strings.TrimSpace(cur.ShortLabel)
	if lbl == "" {
		lbl = cur.ID
	}
	radioPutFixedASCII(pkt[8:14], lbl)

	nxtLbl := "END"
	if nextHeat != nil {
		nxtLbl = strings.TrimSpace(nextHeat.ShortLabel)
		if nxtLbl == "" {
			nxtLbl = nextHeat.ID
		}
	}
	radioPutFixedASCII(pkt[14:20], nxtLbl)

	// 4 current seats × 4 bytes (bandCh + 3-char callsign) at pkt[20..35]
	for i := 0; i < 4 && i < len(cur.Seats); i++ {
		st := cur.Seats[i]
		base := 20 + i*4
		bc := ((uint8(st.Band) & 0x07) << 4) | (st.Channel & 0x0F)
		if s.isSeatReady(cur.ID, st.PilotSlotIndex) {
			bc |= 0x80
		}
		pkt[base] = bc
		radioPutFixedASCII(pkt[base+1:base+4], st.Callsign)
	}
	// 4 on-deck seats × 4 bytes at pkt[36..51]
	if nextHeat != nil {
		for i := 0; i < 4 && i < len(nextHeat.Seats); i++ {
			st := nextHeat.Seats[i]
			base := 36 + i*4
			bc := ((uint8(st.Band) & 0x07) << 4) | (st.Channel & 0x0F)
			if s.isSeatReady(nextHeat.ID, st.PilotSlotIndex) {
				bc |= 0x80
			}
			pkt[base] = bc
			radioPutFixedASCII(pkt[base+1:base+4], st.Callsign)
		}
	}
	return pkt
}

// encodePagePracDirLive packs Page `0x13`: Practice Director LIVE & ROSTER (`54` bytes).
// When (offset & 0xA0) == 0xA0, returns the full Practice Roster (checked-in pilots first,
// then unchecked-in directory pilots, filtered by radioRosterFilter) with pkt[3] bit 0x80 set
// and per-row bc bit 0x80 indicating checked-in status.
func (s *Server) encodePagePracDirLive(offset uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPagePracDirLive
	pkt[6] = ackSeq

	eng := s.activeEngine()
	pm := eng.PracticeSnapshot()
	sess := s.radioDirectorPracticeSession(&pm, uid)
	if sess == nil {
		return pkt
	}
	var flags uint8
	if sess.Active && !sess.Paused {
		flags |= 1 << 0
	}
	if sess.Active && sess.Paused {
		flags |= 1 << 1
	}
	if pm.PackLoopEnabled {
		flags |= 1 << 2
	}
	var rbMask uint8
	for _, p := range sess.Pilots {
		if p.Band == domain.BandRaceband && p.Channel >= 1 && p.Channel <= 8 {
			rbMask |= 1 << (p.Channel - 1)
		}
	}
	pkt[7] = rbMask
	binary.LittleEndian.PutUint16(pkt[4:6], radioClampU16(int(math.Round(sess.TraceDurationSec))))

	sumBySlot := make(map[int]domain.PilotTrackSummary, len(sess.Summaries))
	totalLaps := 0
	for _, sm := range sess.Summaries {
		sumBySlot[sm.SlotIndex] = sm
		totalLaps += sm.LapsCompleted
	}
	pkt[9] = radioClampU8(totalLaps)

	if (offset&0x80) == 0 && ((offset&0x10) != 0 || (offset&0x0F) >= 1) {
		wideRoster := (offset & 0x10) == 0
		ck := uid
		if ck == "" {
			ck = "_default"
		}
		s.radioMu.Lock()
		s.ensureRadioMapsLocked()
		filterQ := strings.ToLower(strings.TrimSpace(s.radioRosterFilter[ck]))
		activeOnly := s.radioRosterActiveOnly[ck]
		s.radioMu.Unlock()

		type rosterRow struct {
			slot      int
			callsign  string
			band      uint8
			channel   uint8
			checkedIn bool
		}
		roster := make([]rosterRow, 0, len(sess.Pilots)+8)
		seen := make(map[int]bool, len(sess.Pilots))
		for _, p := range sess.Pilots {
			seen[p.SlotIndex] = true
			if filterQ != "" && !strings.Contains(strings.ToLower(p.Callsign), filterQ) {
				continue
			}
			roster = append(roster, rosterRow{
				slot:      p.SlotIndex,
				callsign:  p.Callsign,
				band:      uint8(p.Band),
				channel:   p.Channel,
				checkedIn: true,
			})
		}
		if !activeOnly {
			for _, dp := range radioEnginePilots(eng) {
				if seen[dp.SlotIndex] {
					continue
				}
				if filterQ != "" && !strings.Contains(strings.ToLower(dp.Callsign), filterQ) {
					continue
				}
				roster = append(roster, rosterRow{
					slot:      dp.SlotIndex,
					callsign:  dp.Callsign,
					checkedIn: false,
				})
			}
			sort.SliceStable(roster, func(i, j int) bool {
				return roster[i].slot < roster[j].slot
			})
		}
		start := int(offset&0x0F) * 4
		if wideRoster {
			start = int((offset&0x0F)-1) * 2
		}
		if start >= len(roster) {
			start = 0
		}
		if wideRoster {
			pkt[2] = flags | 0x08
			pkt[3] = 0x80 | (radioClampU8(start) & 0x7F)
			pkt[8] = radioClampU8(len(roster))
			for row := 0; row < 2 && (start+row) < len(roster); row++ {
				r := roster[start+row]
				sm := sumBySlot[r.slot]
				base := 10 + row*21
				radioPutFixedASCII(pkt[base:base+16], r.callsign)
				var bc uint8
				if r.checkedIn {
					bc = 0x80 | ((uint8(r.band) & 0x07) << 4) | (r.channel & 0x0F)
				}
				pkt[base+16] = bc
				pkt[base+17] = radioClampU8(r.slot)
				pkt[base+18] = radioClampU8(sm.LapsCompleted)
				binary.LittleEndian.PutUint16(pkt[base+19:base+21], radioSecToCs(sm.LastLapSec))
			}
			return pkt
		}
		pkt[2] = flags
		pkt[3] = 0x80 | (radioClampU8(start) & 0x7F)
		pkt[8] = radioClampU8(len(roster))
		for row := 0; row < 4 && (start+row) < len(roster); row++ {
			r := roster[start+row]
			sm := sumBySlot[r.slot]
			base := 10 + row*11
			radioPutFixedASCII(pkt[base:base+6], r.callsign)
			var bc uint8
			if r.checkedIn {
				bc = 0x80 | ((uint8(r.band) & 0x07) << 4) | (r.channel & 0x0F)
			}
			pkt[base+6] = bc
			pkt[base+7] = radioClampU8(r.slot)
			pkt[base+8] = radioClampU8(sm.LapsCompleted)
			binary.LittleEndian.PutUint16(pkt[base+9:base+11], radioSecToCs(sm.LastLapSec))
		}
		return pkt
	}

	start := int(offset & 0x1F)
	if start >= len(sess.Pilots) {
		start = 0
	}
	for row := 0; row < 4 && (start+row) < len(sess.Pilots); row++ {
		if sess.Pilots[start+row].RadioArmed {
			flags |= 1 << (4 + row)
		}
	}
	pkt[2] = flags
	if (offset & 0x80) != 0 {
		pkt[3] = radioClampU8(start)
	} else {
		quiet := pm.PackLoopQuietSec
		if quiet <= 0 {
			quiet = 20
		}
		pkt[3] = radioClampU8(quiet)
	}
	if (offset & 0x80) != 0 {
		pkt[8] = radioClampU8(len(sess.Pilots))
	} else {
		packNum := len(sess.Breaks) + 1
		pkt[8] = radioClampU8(packNum)
	}

	for row := 0; row < 4 && (start+row) < len(sess.Pilots); row++ {
		p := sess.Pilots[start+row]
		sm := sumBySlot[p.SlotIndex]
		base := 10 + row*11
		radioPutFixedASCII(pkt[base:base+6], p.Callsign)
		bc := ((uint8(p.Band) & 0x07) << 4) | (p.Channel & 0x0F)
		if p.Channel > 0 {
			bc |= 0x80 // Active on track (0 = In Pits)
		}
		pkt[base+6] = bc
		pkt[base+7] = radioClampU8(p.SlotIndex)
		pkt[base+8] = radioClampU8(sm.LapsCompleted)
		binary.LittleEndian.PutUint16(pkt[base+9:base+11], radioSecToCs(sm.LastLapSec))
	}
	return pkt
}

// encodePagePracDirLaps packs Page `0x14`: Practice Director LAPS & Track Rules (`54` bytes).
func (s *Server) encodePagePracDirLaps(offset uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPagePracDirLaps
	pkt[5] = ackSeq

	eng := s.activeEngine()
	if (offset&0x80) == 0 && (offset&0x1F) >= 0x18 && (offset&0x1F) <= 0x1C {
		soloIdx := int(offset&0x1F) - 0x19 // 0x18 -> -1 (All), 0x19..0x1C -> 0..3 (Solo)
		return s.encodePageLiveSignals(false, soloIdx, ackSeq)
	}
	if (offset&0x80) == 0 && (offset&0x1F) == 0x1E {
		return s.encodePageLiveSpectrum(false, ackSeq)
	}
	if (offset&0x80) == 0 && ((offset&0x1F) == 0x1D || (offset&0x1F) == 0x10) {
		startIdx := 0
		if (offset & 0x1F) == 0x10 {
			startIdx = 4
		}
		return s.encodePageLiveSignalsNames(false, startIdx, ackSeq)
	}
	rules := eng.Rules()
	minLapU8 := radioClampU8(int(math.Round(rules.MinLapSec))) & 0x7F
	pkt[2] = minLapU8
	pkt[3] = radioClampU8(rules.RfSensitivityPct)

	if (offset&0x80) == 0 && (offset&0x1F) >= 1 && (offset&0x1F) <= 0x0F {
		// Companion sub-page 0xFD: Practice Director Laps Summary Directory (2 pilots x 21B)
		// Exact 16-bit session totalLaps + per-pilot 16-bit laps, bestLapCs, best3Cs, and previous 3 laps (prev1..prev3).
		pkt[2] = 0xFD
		pkt[3] = ackSeq
		pm := eng.PracticeSnapshot()
		sess := s.radioDirectorPracticeSession(&pm, uid)
		if sess == nil {
			return pkt
		}
			sumBySlot := make(map[int]domain.PilotTrackSummary, len(sess.Summaries))
		totalLaps := 0
		for _, sm := range sess.Summaries {
			sumBySlot[sm.SlotIndex] = sm
			totalLaps += sm.LapsCompleted
		}
		colorBySlot := make(map[int]string, 16)
		for _, dp := range radioEnginePilots(eng) {
			if dp.Color != "" {
				colorBySlot[dp.SlotIndex] = dp.Color
			}
		}
		chunkIdx := int((offset & 0x1F) - 1)
		start := chunkIdx * 2
		if start >= len(sess.Pilots) && len(sess.Pilots) > 0 {
			start = 0
		}
		pkt[4] = radioClampU8(start)
		pkt[5] = radioClampU8(len(sess.Pilots))
		binary.LittleEndian.PutUint16(pkt[6:8], radioClampU16(totalLaps))
		cnt := 0
		for i := start; i < len(sess.Pilots) && cnt < 2; i++ {
			p := sess.Pilots[i]
			sm := sumBySlot[p.SlotIndex]
			best3 := computePracticeBest3Consec(sess.Laps, p.SlotIndex)
			// Collect up to 6 most recent valid laps (oldest -> newest) normalized to 0..254 sparkline heights (254=fastest/top, 255=empty)
			var recentTimes [6]float64
			recentCnt := 0
			for li := len(sess.Laps) - 1; li >= 0 && recentCnt < 6; li-- {
				lp := sess.Laps[li]
				if lp.SlotIndex != p.SlotIndex || lp.Invalidated || lp.LapTimeSec <= 0 {
					continue
				}
				recentTimes[recentCnt] = lp.LapTimeSec
				recentCnt++
			}
			var spark [6]uint8
			for si := 0; si < 6; si++ {
				spark[si] = 0xFF
			}
			if recentCnt > 0 {
				minT, maxT := recentTimes[0], recentTimes[0]
				for si := 1; si < recentCnt; si++ {
					if recentTimes[si] < minT {
						minT = recentTimes[si]
					}
					if recentTimes[si] > maxT {
						maxT = recentTimes[si]
					}
				}
				span := maxT - minT
				if span < 0.5 {
					mid := (minT + maxT) / 2.0
					minT = mid - 0.25
					maxT = mid + 0.25
					span = 0.5
				}
				// Store oldest -> newest at spark[0..recentCnt-1]
				for si := 0; si < recentCnt; si++ {
					t := recentTimes[recentCnt-1-si]
					v := int(math.Round(((maxT - t) / span) * 254.0))
					if v < 0 {
						v = 0
					} else if v > 254 {
						v = 254
					}
					spark[si] = uint8(v)
				}
			}
			base := 9 + cnt*21
			pkt[base] = radioClampU8(p.SlotIndex)
			radioPutFixedASCII(pkt[base+1:base+9], p.Callsign)
			binary.LittleEndian.PutUint16(pkt[base+9:base+11], radioClampU16(sm.LapsCompleted))
			binary.LittleEndian.PutUint16(pkt[base+11:base+13], radioSecToCs(sm.BestLapSec))
			binary.LittleEndian.PutUint16(pkt[base+13:base+15], radioSecToCs(best3))
			copy(pkt[base+15:base+21], spark[:])
			// Encode pilot hex color (#rrggbb) as RGB332 in spare tail bytes pkt[51+cnt]
			var rgb332 uint8
			hexCol := strings.TrimPrefix(strings.TrimSpace(colorBySlot[p.SlotIndex]), "#")
			if len(hexCol) == 6 {
				if v, err := strconv.ParseUint(hexCol, 16, 32); err == nil {
					r := uint8((v >> 16) & 0xFF)
					g := uint8((v >> 8) & 0xFF)
					b := uint8(v & 0xFF)
					rgb332 = (r & 0xE0) | ((g >> 3) & 0x1C) | (b >> 6)
					if rgb332 == 0 {
						rgb332 = 1
					}
				}
			}
			pkt[51+cnt] = rgb332
			cnt++
		}
		pkt[8] = uint8(cnt)
		return pkt
	}
	isPracTrackSubPage := (offset&0x80) == 0 && ((offset&0x1F) == 0x1F || ((offset&0x18) == 0x10 && (offset&0x07) > 0))
	if isPracTrackSubPage {
		var scopeTID uint8
		if (offset&0x18) == 0x10 && (offset&0x07) > 0 {
			scopeTID = offset & 0x07
		}
		pm := eng.PracticeSnapshot()
		sess := s.radioDirectorPracticeSession(&pm, uid)
		var gates []domain.TrackGate
		var timers []domain.DetectedTimer
		baseRules := rules
		if sess != nil {
			g, t, r, err := eng.PracticeTrackSnapshot(sess.SessionID)
			if err == nil {
				gates, timers, baseRules = g, t, r
			}
		}
		if gates == nil && timers == nil {
			_, gates, _, _, _ = eng.StateSnapshot()
		timers = eng.DetectedTimersSnapshot()
		}
		effRules, ovMask, resolvedScope := radioResolveScopedRules(baseRules, gates, scopeTID)
		pkt[2] = radioClampU8(int(math.Round(effRules.MinLapSec))) & 0x7F
		pkt[3] = radioClampU8(effRules.RfSensitivityPct)
		pkt[4] = 0x20
		maxSec := int(math.Round(effRules.MaxLapSec))
		if maxSec < 0 {
			maxSec = 0
		} else if maxSec > 600 {
			maxSec = 600
		}
		binary.LittleEndian.PutUint16(pkt[6:8], uint16(maxSec))
		minCrossCs := int(math.Round(effRules.MinCrossingSec * 100.0))
		if minCrossCs < 0 {
			minCrossCs = 0
		} else if minCrossCs > 200 {
			minCrossCs = 200
		}
		binary.LittleEndian.PutUint16(pkt[8:10], uint16(minCrossCs))
		var beepCode uint8
		if effRules.BeepOnCross || effRules.BeepMode != "" {
			switch effRules.BeepMode {
			case domain.BeepModeOff:
				beepCode = 0
			case domain.BeepModeEnter:
				beepCode = 1
			case domain.BeepModePeak:
				beepCode = 2
			case domain.BeepModeExit:
				beepCode = 3
			default:
				if effRules.BeepOnCross {
					beepCode = 1
				}
			}
		}
		pkt[10] = radioTrackRuleCapsByte(eng, beepCode)
		pkt[11] = resolvedScope
		pkt[12] = ovMask
		pkt[13] = radioPackTrackTimers(eng, gates, timers, pkt[:])
		return pkt
	}

	pm := eng.PracticeSnapshot()
	sess := s.radioDirectorPracticeSession(&pm, uid)
	if sess == nil {
		return pkt
	}

	pilotCh := make(map[int]uint8, len(sess.Pilots))
	for _, p := range sess.Pilots {
		pilotCh[p.SlotIndex] = ((uint8(p.Band) & 0x07) << 4) | (p.Channel & 0x0F)
	}

	filterSlot := 0
	if (offset&0x80) != 0 || (offset&0x40) != 0 {
		ck := uid
		if ck == "" {
			ck = "_default"
		}
		s.radioMu.Lock()
		if s.radioPracLapPilot != nil {
			filterSlot = s.radioPracLapPilot[ck]
		}
		s.radioMu.Unlock()
	}
	laps := sess.Laps
	if filterSlot > 0 {
		filtered := sess.Laps[:0:0]
		for _, lp := range sess.Laps {
			if lp.SlotIndex == filterSlot {
				filtered = append(filtered, lp)
			}
		}
		laps = filtered
	}

	paged := (offset & 0x80) != 0
	start := 0
	if paged {
		start = int(offset & 0x1F)
		if start >= len(laps) && len(laps) > 0 {
			start = len(laps) - 1
		}
	}

	if paged {
		pkt[2] = 0x40 // bit 6 marks extended 11-bit per-lap numbers (0..2047)
		pkt[3] = 0
	}
	count := 0
	for i := len(laps) - 1 - start; i >= 0 && count < 4; i-- {
		lp := laps[i]
		base := 6 + count*12
		binary.LittleEndian.PutUint16(pkt[base:base+2], uint16(lp.LapID&0xFFFF))
		radioPutFixedASCII(pkt[base+2:base+8], lp.Callsign)
		chB := pilotCh[lp.SlotIndex] & 0x7F
		var ln uint8
		if paged {
			n := lp.LapNumber
			if n < 0 {
				n = 0
			} else if n > 2047 {
				n = 2047
			}
			ln = uint8(n & 0x7F)
			if (n & 0x80) != 0 {
				chB |= 0x80
			}
			pkt[3] |= uint8((n>>8)&0x03) << (count * 2)
			pkt[2] |= uint8((n>>10)&0x01) << count
		} else {
			ln = radioClampU8(lp.LapNumber) & 0x7F
		}
		pkt[base+8] = chB
		if lp.Invalidated {
			ln |= 0x80
		}
		pkt[base+9] = ln
		binary.LittleEndian.PutUint16(pkt[base+10:base+12], radioSecToCs(lp.LapTimeSec))
		count++
	}
	if paged {
		if (start + count) < len(laps) {
			pkt[2] |= 0x80
		}
		pkt[4] = (uint8(count) & 0x07) | ((uint8(start) & 0x1F) << 3)
	} else {
		pkt[4] = uint8(count)
	}
	return pkt
}

// encodePagePilotProfile packs sub-page `0xFE` (`o & 0x0F == 2`) on Page `0x15` or `0x17`:
// Pilot Profile details including callsign, channel, and raw 6-byte hashed ELRS Goggles & Radio UIDs.
func (s *Server) encodePagePilotProfile(page uint8, mySlot int, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = page
	pkt[3] = 0xFE // Unambiguous Pilot Profile marker
	pkt[4] = ackSeq
	pkt[5] = radioClampU8(mySlot)

	eng := s.activeEngine()
	var baseFlags uint8
	if s.isRadioAuthEnabled() {
		baseFlags |= 1 << 3 // Bit 3: Main-app Authentication enabled (strict pre-assigned ELRS bind phrase)
	}
	if !s.isRadioPilotSelfClaimAllowed(eng) {
		baseFlags |= 1 << 4 // Bit 4: Pilot self-claim / self-create locked
	}
	pkt[2] = baseFlags
	for _, dp := range radioEnginePilots(eng) {
		if dp.SlotIndex == mySlot {
			profBand := dp.Band
			profCh := dp.Channel
			if page == radioPagePracPilotMain {
				profCh = 0
				pm := eng.PracticeSnapshot()
				if sess := radioBFFDisplayPractice(&pm); sess != nil {
					for _, sp := range sess.Pilots {
						if sp.SlotIndex == mySlot {
							profBand = sp.Band
							profCh = sp.Channel
							break
						}
					}
				}
			}
			pkt[6] = ((uint8(profBand) & 0x07) << 4) | (profCh & 0x0F)
			radioPutFixedASCII(pkt[7:23], dp.Callsign)
			flags := baseFlags
			if b, ok := parseELRSUIDBytes(dp.ELRSGogglesUID); ok {
				flags |= 1 << 0
				copy(pkt[23:29], b[:])
			}
			if b, ok := parseELRSUIDBytes(dp.ELRSRadioUID); ok {
				flags |= 1 << 1
				copy(pkt[29:35], b[:])
			}
			if page == radioPageRacePilotMain {
				rs := eng.RaceSnapshot()
				if pilotCheckoutMarksRaceDNC(&rs, mySlot) {
					flags |= 1 << 2 // Bit 2: Race has started (or pilot has counted heats) — sign-out will mark DNC
				}
			}
			pkt[2] = flags
			break
		}
	}
	return pkt
}

func parseELRSUIDBytes(uid string) ([6]byte, bool) {
	var out [6]byte
	clean := strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(uid), ":", ""), "-", "")
	if len(clean) != 12 {
		return out, false
	}
	b, err := hex.DecodeString(clean)
	if err != nil || len(b) != 6 {
		return out, false
	}
	copy(out[:], b)
	return out, true
}

type practiceBandCell struct {
	band       domain.Band
	ch         uint8
	freq       uint16
	stCode     uint8
	whoShort   string
	whoFull    string
}

func radioLegalBandChannels(band domain.Band) []uint8 {
	switch band {
	case domain.BandBoscamE:
		return []uint8{1, 2, 3, 5, 6, 7}
	case domain.BandIMD6:
		return []uint8{1, 2, 3, 4, 5, 6}
	default:
		return []uint8{1, 2, 3, 4, 5, 6, 7, 8}
	}
}

// buildPracticeBandCells preserves every currently active/occupied channel across ALL bands
// in a stable 8-slot layout (slot = ch-1 if free, else first free slot) so active tiles never
// jump or redraw when switching bands. Only the remaining open slots are populated with legal
// channels from viewBand whose center frequency does not overlap (< 19 MHz) any active channel.
func buildPracticeBandCells(sess *domain.PracticeSession, mySlot int, viewBand domain.Band) [8]practiceBandCell {
	var grid [8]practiceBandCell
	if viewBand < domain.BandRaceband || viewBand > domain.BandBoscamB {
		viewBand = domain.BandRaceband
	}
	type occKey struct {
		band domain.Band
		ch   uint8
	}
	type occAgg struct {
		band       domain.Band
		ch         uint8
		freq       uint16
		hasMe      bool
		meArmed    bool
		otherCount int
		firstOther string
		armedOther string
	}
	aggMap := map[occKey]*occAgg{}
	if sess != nil {
		for _, sp := range sess.Pilots {
			if sp.Channel < 1 || sp.Channel > 8 {
				continue
			}
			b := sp.Band
			if b < domain.BandRaceband || b > domain.BandBoscamB {
				b = domain.BandRaceband
			}
			k := occKey{band: b, ch: sp.Channel}
			a := aggMap[k]
			if a == nil {
				freq := sp.FrequencyMHz
				if freq == 0 {
					freq = domain.FrequencyForBandChannel(b, sp.Channel)
				}
				a = &occAgg{band: b, ch: sp.Channel, freq: freq}
				aggMap[k] = a
			}
			if sp.SlotIndex == mySlot {
				a.hasMe = true
				a.meArmed = sp.RadioArmed
			} else {
				a.otherCount++
				if a.firstOther == "" {
					a.firstOther = sp.Callsign
				}
				if sp.RadioArmed && a.armedOther == "" {
					a.armedOther = sp.Callsign
				}
			}
		}
	}
	active := make([]practiceBandCell, 0, len(aggMap))
	activeFreqs := make([]uint16, 0, len(aggMap))
	for _, a := range aggMap {
		var stCode uint8
		switch {
		case a.hasMe && a.otherCount == 0:
			stCode = 1
		case a.hasMe && a.otherCount > 0:
			stCode = 3
		case !a.hasMe && a.otherCount == 1:
			stCode = 2
		default:
			stCode = 4
		}
		if a.meArmed {
			stCode |= 0x40
		}
		if a.armedOther != "" {
			stCode |= 0x80
		}
		whoShort := ""
		whoFull := a.firstOther
		if a.armedOther != "" {
			whoShort = strings.ToUpper(a.armedOther)
			whoFull = a.armedOther
		} else if a.otherCount > 1 && !a.hasMe {
			whoShort = fmt.Sprintf("%dP", a.otherCount)
		} else if a.firstOther != "" {
			whoShort = strings.ToUpper(a.firstOther)
		}
		active = append(active, practiceBandCell{
			band:     a.band,
			ch:       a.ch,
			freq:     a.freq,
			stCode:   stCode,
			whoShort: whoShort,
			whoFull:  whoFull,
		})
		if a.freq > 0 {
			activeFreqs = append(activeFreqs, a.freq)
		}
	}
	// Collect non-overlapping legal channels from viewBand (capped so active + open <= 8).
	const minSepMHz = 19
	if len(active) > 8 {
		sort.Slice(active, func(i, j int) bool {
			if active[i].ch != active[j].ch {
				return active[i].ch < active[j].ch
			}
			return active[i].band < active[j].band
		})
		active = active[:8]
	}
	allCells := make([]practiceBandCell, 0, 8)
	allCells = append(allCells, active...)
	for _, ch := range radioLegalBandChannels(viewBand) {
		if len(allCells) >= 8 {
			break
		}
		cf := domain.FrequencyForBandChannel(viewBand, ch)
		if cf == 0 {
			continue
		}
		overlaps := false
		for _, af := range activeFreqs {
			diff := int(cf) - int(af)
			if diff < 0 {
				diff = -diff
			}
			if diff < minSepMHz {
				overlaps = true
				break
			}
		}
		if overlaps {
			continue
		}
		allCells = append(allCells, practiceBandCell{
			band: viewBand,
			ch:   ch,
			freq: cf,
		})
	}

	// Unified 2-pass placement across active + open together so claiming or releasing
	// any channel NEVER shifts its slot or swaps neighboring tiles:
	//   Pass 1: Each channel claims slot (ch-1) if free (lower band wins ties, e.g. R5 beats A5).
	//   Pass 2: Remaining overflow channels (active + open together, sorted by ch then band)
	//           fill the remaining empty slots in order.
	sort.Slice(allCells, func(i, j int) bool {
		if allCells[i].ch != allCells[j].ch {
			return allCells[i].ch < allCells[j].ch
		}
		return allCells[i].band < allCells[j].band
	})
	overflow := make([]practiceBandCell, 0, 8)
	for _, c := range allCells {
		idx := int(c.ch) - 1
		if idx >= 0 && idx < 8 && grid[idx].ch == 0 {
			grid[idx] = c
		} else {
			overflow = append(overflow, c)
		}
	}
	oi := 0
	for i := 0; i < 8 && oi < len(overflow); i++ {
		if grid[i].ch == 0 {
			grid[i] = overflow[oi]
			oi++
		}
	}
	return grid
}

// encodePagePracPilotChNames12 packs Page `0x15` sub-page `0xFC`:
// 4 channel owner full 12-character callsigns per half (`half=0` -> cells 0..3, `half=1` -> cells 4..7,
// 4 x 12 = 48 bytes total at pkt[6..53]) so Color LCD 112px channel boxes display full callsigns.
func (s *Server) encodePagePracPilotChNames12(mySlot int, band domain.Band, half int, ackSeq uint8) [RadioDirectorFrameLen]byte {
	if band < domain.BandRaceband || band > domain.BandBoscamB {
		band = domain.BandRaceband
	}
	if half < 0 || half > 1 {
		half = 0
	}
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPagePracPilotMain
	pkt[2] = 0x01
	pkt[3] = 0xFC
	pkt[4] = ackSeq
	pkt[5] = uint8(band) | (uint8(half) << 7)
	eng := s.activeEngine()
	pm := eng.PracticeSnapshot()
	sess := radioBFFDisplayPractice(&pm)
	if sess == nil {
		return pkt
	}
	cells := buildPracticeBandCells(sess, mySlot, band)
	baseIdx := half * 4
	for i := 0; i < 4; i++ {
		ci := baseIdx + i
		if ci < len(cells) && cells[ci].whoFull != "" {
			radioPutFixedASCII(pkt[6+i*12:6+(i+1)*12], cells[ci].whoFull)
		}
	}
	return pkt
}

// encodePagePracPilotChNames packs Page `0x15` sub-page `0xFF`:
// 8 channel owner full callsigns (6 ASCII chars each, 48 bytes total at pkt[6..53]).
// When multiBand is true, cell indices 0..7 match buildPracticeBandCells(sess, mySlot, band).
func (s *Server) encodePagePracPilotChNames(mySlot int, band domain.Band, multiBand bool, ackSeq uint8) [RadioDirectorFrameLen]byte {
	if band < domain.BandRaceband || band > domain.BandBoscamB {
		band = domain.BandRaceband
	}
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPagePracPilotMain
	pkt[2] = 0x01
	pkt[3] = 0xFF // Unambiguous marker (valid mySlot is 1..32)
	pkt[4] = ackSeq
	pkt[5] = uint8(band)
	eng := s.activeEngine()
	pm := eng.PracticeSnapshot()
	sess := radioBFFDisplayPractice(&pm)
	if sess == nil {
		return pkt
	}
	if multiBand {
		cells := buildPracticeBandCells(sess, mySlot, band)
		for i := 0; i < len(cells) && i < 8; i++ {
			if cells[i].whoFull != "" {
				radioPutFixedASCII(pkt[6+i*6:6+(i+1)*6], cells[i].whoFull)
			}
		}
		return pkt
	}
	for ch := uint8(1); ch <= 8; ch++ {
		firstOther := ""
		armedOther := ""
		for _, sp := range sess.Pilots {
			if sp.Band == band && sp.Channel == ch && sp.SlotIndex != mySlot {
				if firstOther == "" {
					firstOther = sp.Callsign
				}
				if sp.RadioArmed && armedOther == "" {
					armedOther = sp.Callsign
				}
			}
		}
		label := firstOther
		if armedOther != "" {
			label = armedOther
		}
		if label != "" {
			radioPutFixedASCII(pkt[6+int(ch-1)*6:6+int(ch)*6], label)
		}
	}
	return pkt
}

// encodePagePracPilotMain packs Page `0x15`: Practice Pilot MY LAPS & PICK CH (`54` bytes) for Raceband.
func (s *Server) encodePagePracPilotMain(mySlot int, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePagePracPilotMainForBand(mySlot, domain.BandRaceband, false, ackSeq)
}

// encodePagePracPilotMainForBand packs Page `0x15`. When multiBand is true, pkt[22..53] holds
// up to 8 merged non-overlapping cells: [stCode, (band<<4)|ch, who0, who1] per cell.
func (s *Server) encodePagePracPilotMainForBand(mySlot int, viewBand domain.Band, multiBand bool, ackSeq uint8) [RadioDirectorFrameLen]byte {
	pm := s.activeEngine().PracticeSnapshot()
	return s.encodePagePracPilotMainWithSnap(mySlot, viewBand, multiBand, ackSeq, &pm, nil)
}

// isSimPracticePilotAirborne returns true when SlapRF is running in Simulator workspace
// and the given pilot's simulated quad is actively moving in flight (SpeedMph > 0.5).
func (s *Server) isSimPracticePilotAirborne(slotIndex int, pracLive bool) bool {
	if !pracLive || slotIndex <= 0 || s.simulator == nil || !s.simulator.IsRunning() {
		return false
	}
	snap := s.simulator.Snapshot()
	for _, p := range snap.Pilots {
		if p.SlotIndex == slotIndex {
			return (p.Status == domain.SimStatusFlying || p.Status == domain.SimStatusAvoiding || p.Status == domain.SimStatusLanding) &&
				p.SpeedMph > 0.5
		}
	}
	return false
}

// isSimRacePilotArmed returns true when SlapRF is running in Simulator workspace and
// the active heat has started its announcer countdown or is actively running for this pilot
// (never while staged/ready/paused/finished).
func (s *Server) isSimRacePilotArmed(rs *domain.RaceTournamentState, slotIndex int) bool {
	if rs == nil || slotIndex <= 0 || s.simulator == nil || !s.simulator.IsRunning() {
		return false
	}
	activeID := strings.TrimSpace(rs.ActiveHeatID)
	if activeID == "" {
		return false
	}
	for i := range rs.Heats {
		h := &rs.Heats[i]
		if h.ID != activeID {
			continue
		}
		if h.State != domain.HeatCountdown && h.State != domain.HeatRunning {
			return false
		}
		for _, seat := range h.Seats {
			if seat.PilotSlotIndex == slotIndex {
				return seat.Status != domain.PilotHeatFinished &&
					seat.Status != domain.PilotHeatDNF &&
					seat.Status != domain.PilotHeatDQ &&
					seat.Status != domain.PilotHeatDNS
			}
		}
		return false
	}
	return false
}

func (s *Server) encodePagePracPilotMainWithSnap(mySlot int, viewBand domain.Band, multiBand bool, ackSeq uint8, pm *domain.PracticeManagerState, overrideSess *domain.PracticeSession) [RadioDirectorFrameLen]byte {
	if viewBand < domain.BandRaceband || viewBand > domain.BandBoscamB {
		viewBand = domain.BandRaceband
	}
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPagePracPilotMain
	pkt[3] = radioClampU8(mySlot)
	pkt[6] = ackSeq

	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	vtxSeq := s.radioVtxPushSeq + s.radioVtxPushBySlot[mySlot]
	s.radioMu.Unlock()
	pkt[5] = vtxSeq

	eng := s.activeEngine()
	sess := overrideSess
	if sess == nil {
		sess = radioBFFDisplayPractice(pm)
	}

	myCallsign := "PILOT"
	var myBand domain.Band = domain.BandRaceband
	var myCh uint8
	hasElrs := false
	for _, dp := range radioEnginePilots(eng) {
		if dp.SlotIndex == mySlot {
			myCallsign = dp.Callsign
			if dp.Band != 0 {
				myBand = dp.Band
			}
			hasElrs = strings.TrimSpace(dp.ELRSGogglesUID) != ""
			break
		}
	}

	var flags uint8
	if hasElrs {
		flags |= 1 << 4 // Bit 4: ELRS Binding Phrase / Goggles UID configured
	}
	if sess != nil {
		if sess.Active && !sess.Paused {
			flags |= 1 << 0
		}
		inSess := false
		myShared := false
		myActiveOnRF := false
		for _, sp := range sess.Pilots {
			if sp.SlotIndex == mySlot {
				inSess = true
				myCallsign = sp.Callsign
				myBand = sp.Band
				myCh = sp.Channel
				myShared = sp.SharedCount > 1
				myActiveOnRF = sp.ActiveOnRF
				break
			}
		}
		if inSess {
			flags |= 1 << 3 // Bit 3: Joined active/selected Practice Session
		}
		if inSess && myCh > 0 {
			flags |= 1 << 1 // Bit 1: Active On Track (0 = In Pits)
		}
		if myShared {
			flags |= 1 << 5 // Bit 5: Sharing my channel with >=1 co-pilot
		}
		if myActiveOnRF {
			flags |= 1 << 6 // Bit 6: My slot is currently receiving RF lap attribution
		}
		if inSess && myCh > 0 {
			for _, sp := range sess.Pilots {
				if sp.SlotIndex != mySlot && sp.Band == myBand && sp.Channel == myCh && sp.RadioArmed {
					flags |= 1 << 7 // Bit 7: Co-pilot on my shared channel is currently ARMED & FLYING!
					break
				}
			}
		}

		packNum := len(sess.Breaks) + 1
		if len(pm.Sessions) > packNum {
			packNum = len(pm.Sessions)
		}
		pkt[7] = radioClampU8(packNum)

		foundSum := false
		for _, sm := range sess.Summaries {
			if sm.SlotIndex == mySlot {
				foundSum = true
				pkt[15] = radioClampU8(sm.LapsCompleted)
				binary.LittleEndian.PutUint16(pkt[16:18], radioSecToCs(sm.LastLapSec))
				binary.LittleEndian.PutUint16(pkt[18:20], radioSecToCs(sm.BestLapSec))
				if sm.LastLapSec > 0 && sm.BestLapSec > 0 && math.Abs(sm.LastLapSec-sm.BestLapSec) < 0.005 {
					flags |= 1 << 2 // New PB!
				}
				break
			}
		}
		if !foundSum && mySlot > 0 {
			// Pilot checked out of the session after recording laps: derive stats directly from sess.Laps
			// so My Practice still shows their Last Lap, Best Lap, and Lap Count.
			lapsCnt := 0
			var lastSec, bestSec float64
			for _, lp := range sess.Laps {
				if lp.SlotIndex != mySlot || lp.Invalidated || lp.LapTimeSec <= 0 {
					continue
				}
				lapsCnt++
				lastSec = lp.LapTimeSec
				if bestSec == 0 || lp.LapTimeSec < bestSec {
					bestSec = lp.LapTimeSec
				}
			}
			if lapsCnt > 0 {
				pkt[15] = radioClampU8(lapsCnt)
				binary.LittleEndian.PutUint16(pkt[16:18], radioSecToCs(lastSec))
				binary.LittleEndian.PutUint16(pkt[18:20], radioSecToCs(bestSec))
				if lastSec > 0 && bestSec > 0 && math.Abs(lastSec-bestSec) < 0.005 {
					flags |= 1 << 2 // New PB!
				}
			}
		}
		best3 := computePracticeBest3Consec(sess.Laps, mySlot)
		binary.LittleEndian.PutUint16(pkt[20:22], radioSecToCs(best3))

		// Populate 8 channel cells at pkt[22..53] (8 × 4 bytes):
		if multiBand {
			cells := buildPracticeBandCells(sess, mySlot, viewBand)
			for i := 0; i < 8; i++ {
				base := 22 + i*4
				var stCode uint8
				if cells[i].ch > 0 {
					c := cells[i]
					stCode = c.stCode
					pkt[base+1] = ((uint8(c.band) & 0x07) << 4) | (c.ch & 0x0F)
					if c.whoShort != "" {
						radioPutFixedASCII(pkt[base+2:base+4], c.whoShort)
					}
				}
				if i == 0 {
					stCode |= (uint8(viewBand) & 0x07) << 3
				}
				pkt[base] = stCode
			}
		} else {
			for ch := uint8(1); ch <= 8; ch++ {
				base := 22 + int(ch-1)*4
				hasMe := false
				meArmed := false
				otherCount := 0
				firstOther := ""
				armedOther := ""
				for _, sp := range sess.Pilots {
					if sp.Band == viewBand && sp.Channel == ch {
						if sp.SlotIndex == mySlot {
							hasMe = true
							meArmed = sp.RadioArmed
						} else {
							otherCount++
							if firstOther == "" {
								firstOther = sp.Callsign
							}
							if sp.RadioArmed && armedOther == "" {
								armedOther = sp.Callsign
							}
						}
					}
				}
				var stCode uint8
				switch {
				case hasMe && otherCount == 0:
					stCode = 1
				case hasMe && otherCount > 0:
					stCode = 3
				case !hasMe && otherCount == 0:
					stCode = 0
				case !hasMe && otherCount == 1:
					stCode = 2
				default:
					stCode = 4
				}
				if meArmed {
					stCode |= 0x40
				}
				if armedOther != "" {
					stCode |= 0x80
				}
				pkt[base] = stCode
				whoTxt := ""
				if armedOther != "" {
					whoTxt = strings.ToUpper(armedOther)
				} else if otherCount > 1 && !hasMe {
					whoTxt = fmt.Sprintf("%dP", otherCount)
				} else if firstOther != "" {
					whoTxt = strings.ToUpper(firstOther)
				}
				if whoTxt != "" {
					radioPutFixedASCII(pkt[base+1:base+4], whoTxt)
				}
			}
		}
	}

	pkt[2] = flags
	pkt[4] = ((uint8(myBand) & 0x07) << 4) | (myCh & 0x0F)
	pracLive := sess != nil && sess.Active && !sess.Paused
	if s.isSimPracticePilotAirborne(mySlot, pracLive) {
		pkt[4] |= 0x80
	}
	radioPutFixedASCII(pkt[8:15], myCallsign)
	return pkt
}

// encodePagePracPilotMyLaps packs Page `0x15` sub-page `offset == 4` or `5` (`54` bytes):
// reuses pkt[0..21] from encodePagePracPilotMain and replaces pkt[22..53] with:
//   - [22]:     0xFD magic marker ("My Laps Extended")
//   - [23..24]: avgLapCs (uint16 LE, average of valid laps for mySlot)
//   - [25..36]: last 3 valid laps in reverse chronological order (3 x 4 bytes: lapNum u16 LE, lapCs u16 LE)
//   - [37..38]: validCnt (uint16 LE, exact 16-bit valid lap count)
//   - [39..53]: fullCallsign (15 bytes ASCII, space/null-padded) so Pilot Hub never truncates long names
func (s *Server) encodePagePracPilotMyLaps(mySlot int, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePagePracPilotMyLapsForUID(mySlot, "", false, ackSeq)
}

func (s *Server) encodePagePracPilotMyLapsForUID(mySlot int, uid string, asDir bool, ackSeq uint8) [RadioDirectorFrameLen]byte {
	eng := s.activeEngine()
	pm := eng.PracticeSnapshot()
	sess := radioBFFDisplayPractice(&pm)
	if asDir {
		sess = s.radioDirectorPracticeSession(&pm, uid)
	}
	pkt := s.encodePagePracPilotMainWithSnap(mySlot, domain.BandRaceband, false, ackSeq, &pm, sess)
	for i := 22; i < RadioDirectorFrameLen; i++ {
		pkt[i] = 0
	}
	pkt[22] = 0xFD
	fullName := ""
	if sess != nil {
		for _, sp := range sess.Pilots {
			if sp.SlotIndex == mySlot {
				fullName = sp.Callsign
				break
			}
		}
	}
	if fullName == "" {
		for _, p := range radioEnginePilots(eng) {
			if p.SlotIndex == mySlot {
				fullName = p.Callsign
				break
			}
		}
	}
	if fullName != "" {
		radioPutFixedASCII(pkt[39:53], fullName)
	}
	if sess == nil {
		return pkt
	}
	var sumSec float64
	validCnt := 0
	recIdx := 0
	for i := len(sess.Laps) - 1; i >= 0; i-- {
		lp := sess.Laps[i]
		if lp.SlotIndex != mySlot || lp.Invalidated || lp.LapTimeSec <= 0 {
			continue
		}
		sumSec += lp.LapTimeSec
		validCnt++
		if recIdx < 3 {
			base := 25 + recIdx*4
			binary.LittleEndian.PutUint16(pkt[base:base+2], radioClampU16(lp.LapNumber))
			binary.LittleEndian.PutUint16(pkt[base+2:base+4], radioSecToCs(lp.LapTimeSec))
			recIdx++
		}
	}
	if validCnt > 0 {
		binary.LittleEndian.PutUint16(pkt[23:25], radioSecToCs(sumSec/float64(validCnt)))
	}
	// Exact 16-bit valid lap count at pkt[37..38] (avoids 255-lap cap on pkt[15])
	binary.LittleEndian.PutUint16(pkt[37:39], radioClampU16(validCnt))
	// Wrapping 8-bit Start/Finish crossing counter at pkt[53] (excludes split/sector gates!)
	startGateID := uint8(1)
	if gates, _, _, err := eng.PracticeTrackSnapshot(sess.SessionID); err == nil {
		for _, g := range gates {
			if g.Role == domain.GateRoleStartFinish && g.GateID > 0 {
				startGateID = g.GateID
				break
			}
		}
	}
	crossCnt := 0
	for _, cx := range sess.Crossings {
		if cx.SlotIndex == mySlot && (cx.GateID == 0 || cx.GateID == startGateID) {
			crossCnt++
		}
	}
	pkt[53] = uint8(crossCnt & 0xFF)
	return pkt
}

// encodePagePracPilotHist packs Page `0x16`: Practice Pilot HISTORY (`54` bytes).
// When offset & 0x80 != 0 (paged flat lap list for monochrome), packs up to 8 of the pilot's own laps
// starting at offset & 0x7F (newest first) with total lap count at pkt[4] and start at pkt[5].
// Otherwise packs the legacy 3 recent + top 4 fastest layout for color.
func (s *Server) encodePagePracPilotHist(mySlot int, offset uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePagePracPilotHistForSession(mySlot, offset, uid, radioClientKey(uid), false, ackSeq)
}

func (s *Server) encodePagePracPilotHistForUID(mySlot int, offset uint8, uid string, asDir bool, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePagePracPilotHistForSession(mySlot, offset, uid, radioClientKey(uid), asDir, ackSeq)
}

func (s *Server) encodePagePracPilotHistForSession(mySlot int, offset uint8, uid, sessionKey string, asDir bool, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPagePracPilotHist
	pkt[3] = ackSeq

	ck := sessionKey
	if ck == "" {
		ck = radioClientKey(uid)
	}
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	histBase := int(s.radioHistBaseByID[ck])
	s.radioMu.Unlock()

	pm := s.activeEngine().PracticeSnapshot()
	sess := radioBFFDisplayPractice(&pm)
	if asDir {
		sess = s.radioDirectorPracticeSession(&pm, uid)
	}
	if sess == nil {
		if offset == 0x9F {
			pkt[2] = 0x7F
			return pkt
		}
		if (offset & 0x80) != 0 {
			pkt[2] = 0x80
		}
		return pkt
	}

	if offset == 0x9F {
		// Companion sub-page 0x7F (requested via offset 0x9F): wall-clock completion timestamps
		// (`uint32` Unix epoch seconds) for up to 12 of the pilot's own laps starting at `histBase`.
		pkt[2] = 0x7F
		myLaps := sess.Laps[:0:0]
		var minUs uint64
		for i := len(sess.Laps) - 1; i >= 0; i-- {
			lp := sess.Laps[i]
			if lp.CompletedAtUs > 0 && (minUs == 0 || lp.CompletedAtUs < minUs) {
				minUs = lp.CompletedAtUs
			}
			if lp.SlotIndex == mySlot {
				myLaps = append(myLaps, lp)
			}
		}
		var baseTime time.Time
		if sess.CreatedAt != "" {
			if parsed, err := time.Parse(time.RFC3339Nano, sess.CreatedAt); err == nil {
				baseTime = parsed
			} else if parsed, err := time.Parse(time.RFC3339, sess.CreatedAt); err == nil {
				baseTime = parsed
			}
		}
		start := histBase
		if start >= len(myLaps) && len(myLaps) > 0 {
			start = len(myLaps) - 1
		}
		count := 0
		for i := start; i < len(myLaps) && count < 12; i++ {
			lp := myLaps[i]
			ms := lp.CompletedAtMs
			if ms <= 0 && !baseTime.IsZero() && lp.CompletedAtUs >= minUs {
				ms = baseTime.Add(time.Duration(lp.CompletedAtUs-minUs)*time.Microsecond + 15*time.Second).UnixMilli()
			}
			var sec32 uint32
			if ms > 0 {
				sec32 = uint32(ms / 1000)
			}
			pos := 6 + count*4
			binary.LittleEndian.PutUint32(pkt[pos:pos+4], sec32)
			count++
		}
		pkt[4] = 0
		pkt[5] = uint8(count & 0xFF)
		return pkt
	}

	if (offset & 0x80) == 0 && (offset & 0x1F) >= 1 {
		// Companion sub-page 0xFE: Sector Splits (5 laps x 4 sectors x 2B) + 12-bit PB index + 5B break durations
		pkt[2] = 0xFE
		myLaps := sess.Laps[:0:0]
		for i := len(sess.Laps) - 1; i >= 0; i-- {
			if sess.Laps[i].SlotIndex == mySlot {
				myLaps = append(myLaps, sess.Laps[i])
			}
		}
		pbIdx12 := uint16(0x0FFF)
		pbSec := 0.0
		maxSectors := 0
		for idx, lp := range myLaps {
			if len(lp.Sectors) > maxSectors {
				maxSectors = len(lp.Sectors)
			}
			if !lp.Invalidated && lp.LapTimeSec > 0 && (pbSec == 0 || lp.LapTimeSec < pbSec) {
				pbSec = lp.LapTimeSec
				if idx < 0x0FFF {
					pbIdx12 = uint16(idx)
				}
			}
		}
		if maxSectors > 4 {
			maxSectors = 4
		}
		relOff := int((offset & 0x1F) - 1)
		start := histBase + relOff
		if start >= len(myLaps) && len(myLaps) > 0 {
			start = len(myLaps) - 1
		}
		pkt[4] = (uint8(maxSectors) & 0x07) | (uint8((pbIdx12>>8)&0x0F) << 4)
		pkt[5] = uint8(relOff & 0xFF)
		for row := 0; row < 5 && (start+row) < len(myLaps); row++ {
			lp := myLaps[start+row]
			for si := 0; si < 4 && si < len(lp.Sectors); si++ {
				sp := lp.Sectors[si]
				cs := radioSecToCs(sp.SplitSeconds) & 0x3FFF
				var badge uint16
				switch sp.Badge {
				case domain.BadgePersonalBest:
					badge = 1
				case domain.BadgeOverallBest:
					badge = 2
				case domain.BadgeOffPace:
					badge = 3
				}
				val := cs | (badge << 14)
				pos := 6 + row*8 + si*2
				binary.LittleEndian.PutUint16(pkt[pos:pos+2], val)
			}
			if (start + row + 1) < len(myLaps) {
				older := myLaps[start+row+1]
				hasManual := false
				if lp.CompletedAtUs > older.CompletedAtUs {
					for _, br := range sess.Breaks {
						if (br.SlotIndex == 0 || br.SlotIndex == mySlot) && br.TimestampUs > older.CompletedAtUs && br.TimestampUs < lp.CompletedAtUs {
							hasManual = true
							break
						}
					}
					deadSec := float64(lp.CompletedAtUs-older.CompletedAtUs)/1e6 - lp.LapTimeSec
					if hasManual || deadSec > 5.0 {
						sec := int(math.Round(deadSec))
						if sec < 1 {
							sec = 1
						}
						var code uint8
						if sec <= 240 {
							code = uint8(sec)
						} else {
							mins := (sec - 240 + 59) / 60
							if mins > 15 {
								mins = 15
							}
							code = uint8(240 + mins)
						}
						pkt[49+row] = code
					}
				}
			}
		}
		binary.LittleEndian.PutUint16(pkt[46:48], radioSecToCs(pbSec))
		pkt[48] = uint8(pbIdx12 & 0xFF)
		return pkt
	}

	var pbLapID uint64
	var pbBestSec float64
	for i := len(sess.Laps) - 1; i >= 0; i-- {
		lp := sess.Laps[i]
		if lp.SlotIndex != mySlot || lp.Invalidated || lp.LapTimeSec <= 0 {
			continue
		}
		if pbLapID == 0 || lp.LapTimeSec < pbBestSec {
			pbBestSec = lp.LapTimeSec
			pbLapID = lp.LapID
		}
	}

	if (offset & 0x80) != 0 {
		myLaps := sess.Laps[:0:0]
		for i := len(sess.Laps) - 1; i >= 0; i-- {
			if sess.Laps[i].SlotIndex == mySlot {
				myLaps = append(myLaps, sess.Laps[i])
			}
		}
		relStart := int(offset & 0x1F)
		start := histBase + relStart
		if start >= len(myLaps) && len(myLaps) > 0 {
			start = len(myLaps) - 1
		}
		count := 0
		for i := start; i < len(myLaps) && count < 8; i++ {
			lp := myLaps[i]
			base := 6 + count*6
			binary.LittleEndian.PutUint16(pkt[base:base+2], uint16(lp.LapID&0xFFFF))
			pkt[base+2] = uint8(lp.LapNumber & 0xFF)
			var lf uint8 = uint8((lp.LapNumber>>8)&0x3F) << 2
			if lp.Invalidated {
				lf |= 1 << 0
			}
			if pbLapID > 0 && lp.LapID == pbLapID {
				lf |= 1 << 1
			}
			pkt[base+3] = lf
			binary.LittleEndian.PutUint16(pkt[base+4:base+6], radioSecToCs(lp.LapTimeSec))
			count++
		}
		totLaps := len(myLaps)
		if totLaps > 2047 {
			totLaps = 2047
		}
		pkt[2] = 0x80 | (uint8((totLaps>>8)&0x07) << 4) | (uint8(count) & 0x0F)
		pkt[4] = uint8(totLaps & 0xFF)
		pkt[5] = uint8(relStart & 0xFF)
		return pkt
	}

	// My last 3 laps at pkt[4..21] (3 × 6 bytes)
	myCount := 0
	for i := len(sess.Laps) - 1; i >= 0 && myCount < 3; i-- {
		lp := sess.Laps[i]
		if lp.SlotIndex != mySlot {
			continue
		}
		base := 4 + myCount*6
		binary.LittleEndian.PutUint16(pkt[base:base+2], uint16(lp.LapID&0xFFFF))
		pkt[base+2] = radioClampU8(lp.LapNumber)
		var lf uint8
		if lp.Invalidated {
			lf |= 1 << 0
		}
		if pbLapID > 0 && lp.LapID == pbLapID {
			lf |= 1 << 1
		}
		pkt[base+3] = lf
		binary.LittleEndian.PutUint16(pkt[base+4:base+6], radioSecToCs(lp.LapTimeSec))
		myCount++
	}

	// Top 4 Practice Fastest Leaderboard at pkt[22..53] (4 × 8 bytes, 6-char callsigns)
	type pracLeader struct {
		slot int
		name string
		pb   float64
	}
	leaders := make([]pracLeader, 0, len(sess.Summaries))
	for _, sm := range sess.Summaries {
		if sm.BestLapSec > 0 {
			leaders = append(leaders, pracLeader{slot: sm.SlotIndex, name: sm.Callsign, pb: sm.BestLapSec})
		}
	}
	sort.Slice(leaders, func(i, j int) bool { return leaders[i].pb < leaders[j].pb })

	lCount := 0
	myLeaderRow := uint8(0)
	for i := 0; i < 4 && i < len(leaders); i++ {
		base := 22 + i*8
		radioPutFixedASCII(pkt[base:base+6], leaders[i].name)
		binary.LittleEndian.PutUint16(pkt[base+6:base+8], radioSecToCs(leaders[i].pb))
		if leaders[i].slot == mySlot {
			myLeaderRow = uint8(i + 1)
		}
		lCount++
	}
	pkt[2] = (uint8(myCount) & 0x03) | ((uint8(lCount) & 0x07) << 2) | ((myLeaderRow & 0x07) << 5)
	return pkt
}

// encodePageRacePilotEventInfo packs Page `0x17` sub-page `0xFF` (`o & 0x0F == 1`):
// Active race name, stage title, pilot/heat counts & status for Race Pilot Join Wizard Step 1.
func (s *Server) encodePagePracPilotEventInfo(mySlot int, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPagePracPilotMain
	pkt[3] = 0xFD // Unambiguous Practice Session Info marker (valid mySlot is 1..32; 0xFE=Profile, 0xFF=ChNames)
	pkt[4] = ackSeq

	eng := s.activeEngine()
	pm := eng.PracticeSnapshot()
	sess := radioBFFDisplayPractice(&pm)
	if sess == nil || !sess.Active || sess.Paused {
		for i := range pm.Sessions {
			if pm.Sessions[i].Active && !pm.Sessions[i].Paused {
				sess = &pm.Sessions[i]
				break
			}
		}
	}

	var flags uint8
	if mySlot > 0 {
		flags |= 1 << 4 // Bit 4: Radio UID already bound to a pilot
	}
	if sess != nil {
		flags |= 1 << 0 // Bit 0: Active/selected practice session exists
		if sess.Active && !sess.Paused {
			flags |= 1 << 1 // Bit 1: Practice running
		} else if sess.Paused {
			flags |= 1 << 2 // Bit 2: Practice paused
		}
		pkt[5] = radioClampU8(len(sess.Pilots))
		packNum := len(sess.Breaks) + 1
		pkt[6] = radioClampU8(packNum)
		totalLaps := 0
		for _, l := range sess.Laps {
			if !l.Invalidated {
				totalLaps++
			}
		}
		binary.LittleEndian.PutUint16(pkt[7:9], radioClampU16(totalLaps))
		name := strings.TrimSpace(sess.Name)
		if name == "" {
			name = "Open Practice"
		}
		radioPutFixedASCII(pkt[9:33], name)
	}
	if mySlot > 0 {
		for _, p := range radioEnginePilots(eng) {
			if p.SlotIndex == mySlot {
				radioPutFixedASCII(pkt[33:49], p.Callsign)
				break
			}
		}
	}
	pkt[2] = flags
	return pkt
}

func (s *Server) encodePageRacePilotEventInfo(mySlot int, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRacePilotMain
	pkt[3] = 0xFF // Unambiguous marker (valid mySlot is 1..32)
	pkt[4] = ackSeq

	eng := s.activeEngine()
	rs := eng.RaceSnapshot()
	isRaceLive := func(item *domain.RaceTournamentState) bool {
		if item == nil {
			return false
		}
		done := item.IsComplete || item.Lifecycle == domain.LifecycleCompleted || item.Lifecycle == domain.LifecycleScrapped
		paused := !done && (item.EmergencyStopped || item.Lifecycle == domain.LifecyclePaused || isRaceActiveStagePaused(item))
		if done || paused {
			return false
		}
		if item.Lifecycle == domain.LifecycleActive {
			return true
		}
		for _, h := range item.Heats {
			if h.State == domain.HeatCountdown || h.State == domain.HeatRunning {
				return true
			}
		}
		return false
	}
	if !isRaceLive(&rs) {
		races, _ := s.orderedDirectorRaces()
		for _, item := range races {
			if isRaceLive(&item) {
				rs = item
				break
			}
		}
	}

	var flags uint8
	if mySlot > 0 {
		flags |= 1 << 4 // Bit 4: Radio UID already bound to a pilot
		if pilotCheckoutMarksRaceDNC(&rs, mySlot) {
			flags |= 1 << 5 // Bit 5: Race has started (or pilot has counted heats) — sign-out marks DNC
		}
	}
	hasRace := rs.RaceID != "" || strings.TrimSpace(rs.Config.EventName) != "" || len(rs.Heats) > 0
	if hasRace {
		flags |= 1 << 0 // Bit 0: Active/selected race exists
	}
	racePaused := rs.Lifecycle == domain.LifecyclePaused || rs.EmergencyStopped || isRaceActiveStagePaused(&rs)
	if isRaceLive(&rs) {
		flags |= 1 << 1 // Bit 1: Race live
	}
	if racePaused {
		flags |= 1 << 2 // Bit 2: Race paused
	}
	for _, stg := range rs.Stages {
		if stg.Format == domain.FormatOpenQualifier {
			flags |= 1 << 3 // Bit 3: Open Qualifier / ZippyQ
			break
		}
	}
	pkt[2] = flags

	pilotCount := 0
	for _, p := range rs.Roster {
		if p.CheckedIn {
			pilotCount++
		}
	}
	if pilotCount == 0 {
		pilotCount = len(rs.Roster)
	}
	completed := 0
	for _, h := range rs.Heats {
		if h.State == domain.HeatConfirmed || h.State == domain.HeatFinished {
			completed++
		}
	}
	pkt[5] = radioClampU8(pilotCount)
	pkt[6] = radioClampU8(len(rs.Heats))
	pkt[7] = radioClampU8(completed)

	evName := strings.TrimSpace(rs.Config.EventName)
	if evName == "" && hasRace {
		evName = "Active Race"
	}
	radioPutFixedASCII(pkt[8:32], evName)

	stageTitle := ""
	if rs.ActiveStageIndex > 0 && rs.ActiveStageIndex <= len(rs.Stages) {
		stageTitle = strings.TrimSpace(rs.Stages[rs.ActiveStageIndex-1].Title)
		if stageTitle == "" {
			stageTitle = string(rs.Stages[rs.ActiveStageIndex-1].Format)
		}
	} else if len(rs.Stages) > 0 {
		stageTitle = strings.TrimSpace(rs.Stages[0].Title)
	}
	radioPutFixedASCII(pkt[32:42], stageTitle)
	if mySlot > 0 {
		for _, p := range radioEnginePilots(eng) {
			if p.SlotIndex == mySlot {
				radioPutFixedASCII(pkt[42:54], p.Callsign)
				break
			}
		}
	}
	return pkt
}

// encodePageRacePilotMain packs Page `0x17`: Race Pilot MY RACE (`54` bytes).
func (s *Server) encodePageRacePilotMain(mySlot int, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRacePilotMain
	pkt[3] = radioClampU8(mySlot)
	pkt[6] = ackSeq

	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	alertSeq := s.radioAlertSeq
	alertType := s.radioAlertType
	vtxSeq := s.radioVtxPushSeq + s.radioVtxPushBySlot[mySlot]
	s.radioMu.Unlock()

	pkt[5] = alertSeq
	pkt[7] = alertType
	pkt[32] = vtxSeq

	eng := s.activeEngine()
	myCallsign := "PILOT"
	var myBand domain.Band = domain.BandRaceband
	var myCh uint8
	var myFreq uint16
	for _, dp := range radioEnginePilots(eng) {
		if dp.SlotIndex == mySlot {
			myCallsign = dp.Callsign
			myBand = dp.Band
			myCh = dp.Channel
			myFreq = dp.FrequencyMHz
			break
		}
	}

	rs := eng.RaceSnapshot()
	var flags uint8
	if rs.EmergencyStopped {
		flags |= 1 << 4
	}
	if isRaceOpenQualifier(&rs) {
		flags |= 1 << 2
	}

	nextHeat, mySeat, away := findPilotNextRaceHeat(&rs, mySlot)
	if _, qAuto, qAway, qHeat := radioRaceQueueInfo(&rs, mySlot); true {
		if qAuto {
			flags |= 1 << 5 // Open Qualifier auto re-queue
		}
		if qAway {
			flags |= 1 << 6 // Pilot stepped away
		}
		if qHeat != nil {
			flags |= 1 << 7 // Holding a seat in an upcoming (not yet started) heat
		}
	}
	if nextHeat != nil && mySeat != nil {
		flags |= 1 << 0
		if s.isSeatReady(nextHeat.ID, mySlot) {
			flags |= 1 << 1
		}
		if nextHeat.State == domain.HeatRunning || nextHeat.State == domain.HeatCountdown {
			flags |= 1 << 3
		}
		if mySeat.Channel > 0 {
			myBand = mySeat.Band
			myCh = mySeat.Channel
			myFreq = mySeat.FrequencyMHz
		}
		pkt[13] = radioClampU8(away)
		lbl := strings.TrimSpace(nextHeat.ShortLabel)
		if lbl == "" {
			lbl = nextHeat.ID
		}
		radioPutFixedASCII(pkt[14:22], lbl)
		binary.LittleEndian.PutUint16(pkt[28:30], radioSecToCs(mySeat.LastLapSec))
		pkt[33] = radioClampU8(mySeat.LapsCompleted)
		pkt[34] = radioClampU8(nextHeat.TargetLaps)
		crossCnt := len(mySeat.Crossings)
		if crossCnt == 0 {
			crossCnt = mySeat.LapsCompleted
			if mySeat.HoleshotSec > 0 {
				crossCnt++
			}
		}
		pkt[46] = uint8(crossCnt & 0xFF)
		// pkt[47] bit 0 (0x01): this pilot won the Holeshot (first across Start/Finish in this heat)
		if mySeat.HoleshotSec > 0 && mySeat.Status != domain.PilotHeatDQ && mySeat.Status != domain.PilotHeatDNS {
			bestHs := mySeat.HoleshotSec
			wonHs := true
			for _, other := range nextHeat.Seats {
				if other.PilotSlotIndex <= 0 || other.PilotSlotIndex == mySlot || other.Status == domain.PilotHeatDQ || other.Status == domain.PilotHeatDNS {
					continue
				}
				if other.HoleshotSec > 0 && other.HoleshotSec < bestHs-1e-6 {
					wonHs = false
					break
				}
			}
			if wonHs {
				pkt[47] |= 0x01
			}
		}
		if nextHeat.State == domain.HeatCountdown {
			pkt[47] |= 0x40 // heatCountdown (pre-horn countdown before start tone)
		} else if nextHeat.State == domain.HeatFinished {
			pkt[47] |= 0x02 // heatInReview (provisional results awaiting confirmation)
		} else if nextHeat.State == domain.HeatConfirmed {
			pkt[47] |= 0x04 // heatConfirmed (results final)
		}
		if mySeat.Status == domain.PilotHeatFinished || mySeat.Status == domain.PilotHeatDNF {
			pkt[47] |= 0x08 // pilot finished their run in this heat
		}
		// pkt[48..49]: live/finished heat position (1-based) and pilot count in this heat
		heatPilotCnt := 0
		for _, seat := range nextHeat.Seats {
			if seat.PilotSlotIndex > 0 {
				heatPilotCnt++
			}
		}
		pkt[48] = radioClampU8(mySeat.Position)
		pkt[49] = radioClampU8(heatPilotCnt)
		if nextHeat.State == domain.HeatCountdown {
			rem := int(math.Ceil(math.Max(0, nextHeat.CountdownRemainingSec)))
			binary.LittleEndian.PutUint16(pkt[52:54], radioClampU16(rem))
		} else if nextHeat.TimeLimitSec > 0 && nextHeat.State == domain.HeatRunning {
			binary.LittleEndian.PutUint16(pkt[52:54], radioClampU16(int(math.Ceil(float64(nextHeat.TimeLimitSec)-nextHeat.ElapsedSec))))
		} else {
			binary.LittleEndian.PutUint16(pkt[52:54], radioClampU16(nextHeat.TimeLimitSec))
		}
	} else {
		pkt[13] = 255 // Not currently queued
		radioPutFixedASCII(pkt[14:22], "UNSEATED")
	}

	if isRaceQualifierHeat(&rs, nextHeat) {
		pkt[47] |= 0x10 // qualifier stage/heat (Best 3-Consec middle card instead of Heat Pos)
	}
	pkt[2] = flags
	pkt[4] = ((uint8(myBand) & 0x07) << 4) | (myCh & 0x0F)
	if s.isSimRacePilotArmed(&rs, mySlot) {
		pkt[4] |= 0x80
	}
	radioPutFixedASCII(pkt[8:13], myCallsign)
	radioPutFixedASCII(pkt[36:46], myCallsign)
	binary.LittleEndian.PutUint16(pkt[30:32], myFreq)

	pkt[23] = radioClampU8(len(rs.Standings))
	cutline, isQualCut := computeRadioStandingsCutline(&rs)
	pkt[35] = cutline
	if isQualCut {
		pkt[47] |= 0x10
	}
	var bestLapSec, best3Sec float64
	for _, st := range rs.Standings {
		if st.PilotSlotIndex == mySlot {
			pkt[22] = radioClampU8(st.Rank)
			if isStandingsEliminatedStatus(st.BracketStatus) {
				pkt[47] |= 0x20 // eliminated / below cutoff
			}
			bestLapSec = st.BestLapSec
			best3Sec = st.BestConsecutive3Sec
			break
		}
	}
	if mySeat != nil && away == 0 {
		if mySeat.BestLapSec > 0 && (bestLapSec <= 0 || mySeat.BestLapSec < bestLapSec) {
			bestLapSec = mySeat.BestLapSec
		}
		if mySeat.BestConsecutive3Sec > 0 && (best3Sec <= 0 || mySeat.BestConsecutive3Sec < best3Sec) {
			best3Sec = mySeat.BestConsecutive3Sec
		}
	}
	metricSec := best3Sec
	if metricSec <= 0 && !isRaceQualifierHeat(&rs, nextHeat) {
		metricSec = bestLapSec
	}
	binary.LittleEndian.PutUint16(pkt[24:26], radioSecToCs(metricSec))
	binary.LittleEndian.PutUint16(pkt[26:28], radioSecToCs(bestLapSec))
	return pkt
}

// encodePageRacePilotBoard packs Page `0x18`: Race Pilot BOARD (3 Upcoming Packs × 4 Seats ZippyQ Matrix, `54` bytes).
// When `offset & 0x80` is set (Color Race Pilot), it returns the paged QUEUE / HEATS schedule instead.
func (s *Server) encodePageRacePilotBoard(mySlot int, offset, ackSeq uint8) [RadioDirectorFrameLen]byte {
	if (offset & 0x80) != 0 {
		return s.encodePageRacePilotQueue(mySlot, offset&0x1F, false, ackSeq)
	}
	return s.encodePageRacePilotQueue(mySlot, offset&0x1F, true, ackSeq)
}

func (s *Server) encodePageRacePilotBoardLegacyUnused(mySlot int, offset, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRacePilotBoard
	pkt[6] = ackSeq

	rs := s.activeEngine().RaceSnapshot()
	heats, curIdx := radioZippyWindowHeats(&rs)
	var flags uint8 = 1 << 1 // CanSelfJoin
	if isRaceOpenQualifier(&rs) {
		flags |= 1 << 0
	}
	isOpenQual := (flags & 0x01) != 0
	canVirtualInitial := rs.RaceID != "" && len(heats) == 0 && len(rs.Stages) == 0 && len(rs.Rounds) == 0
	maxStart := len(heats) - 1
	if isOpenQual {
		maxStart = len(heats) + 2
	} else if canVirtualInitial {
		maxStart = 0
	}
	start := curIdx + int(offset)
	if start > maxStart && maxStart >= 0 {
		start = maxStart
	}
	if start < 0 {
		start = 0
	}
	if start+3 < len(heats) || isOpenQual {
		flags |= 1 << 2 // HasMoreRight
	}
	if start > 0 {
		flags |= 1 << 3 // HasPrevLeft
	}
	pkt[2] = flags
	pkt[3] = radioClampU8(start)

	cols := 0
	for c := 0; c < 3; c++ {
		if (start+c) < len(heats) || isOpenQual || (canVirtualInitial && c == 0) {
			cols++
		}
	}
	pkt[4] = uint8(cols)
	pkt[5] = 4
	pkt[7] = 255

	// Default channel labels from first visible heat (fallback R1, R3, R6, R8)
	defaultCh := [4]uint8{0x11, 0x13, 0x16, 0x18}
	if len(heats) > start {
		h0 := heats[start]
		for r := 0; r < 4 && r < len(h0.Seats); r++ {
			if h0.Seats[r].Channel > 0 {
				defaultCh[r] = ((uint8(h0.Seats[r].Band) & 0x07) << 4) | (h0.Seats[r].Channel & 0x0F)
			}
		}
	}
	for r := 0; r < 4; r++ {
		pkt[12+r] = defaultCh[r]
	}

	// 3 columns × 4 rows × 3 bytes = 36 bytes at pkt[16..51]
	for c := 0; c < cols; c++ {
		absIdx := start + c
		pkt[8+c] = radioClampU8(absIdx + 1) // 1-based pack/heat number
		if absIdx == curIdx {
			pkt[7] = uint8(c)
		}
		if absIdx >= len(heats) {
			// Virtual future Open Qualifier pack: all 4 seats are OPEN (0)!
			continue
		}
		h := &heats[absIdx]
		editable := isHeatEditableForSelfSlot(h)
		for r := 0; r < 4; r++ {
			cellBase := 16 + (c*4+r)*3
			if r >= len(h.Seats) {
				pkt[cellBase] = 2 // CLOSED
				continue
			}
			st := h.Seats[r]
			switch {
			case st.PilotSlotIndex == mySlot:
				pkt[cellBase] = 1 // YOU
				if editable {
					pkt[cellBase+1] = 1
				}
			case st.PilotSlotIndex == 0:
				if editable && st.Feeder == nil {
					pkt[cellBase] = 0 // OPEN (+ JOIN)
				} else {
					pkt[cellBase] = 2 // LOCKED empty / awaiting feeder
				}
			default:
				// 3-char uppercase callsign (>= 32 ASCII)
				cs := strings.ToUpper(strings.TrimSpace(st.Callsign))
				if cs == "" {
					cs = "PIL"
				}
				radioPutFixedASCII(pkt[cellBase:cellBase+3], cs)
			}
		}
	}
	return pkt
}

// radioPilotQueueListStart returns the first `rs.Heats` index shown on the Race Pilot QUEUE / HEATS
// tab: fixed brackets show the whole schedule (0); Open Qualifiers hide finished heats and start at
// the live / current heat (if not yet confirmed/aborted) or the earliest upcoming heat, whichever comes first.
func radioPilotQueueListStart(rs *domain.RaceTournamentState, heats []domain.RaceHeat, isOQ bool) int {
	if !isOQ || len(heats) == 0 {
		return 0
	}
	cur := radioBFFDisplayHeat(rs)
	start := len(heats)
	if cur != nil && cur.State != domain.HeatConfirmed && cur.State != domain.HeatAborted {
		for i := range heats {
			if heats[i].ID == cur.ID {
				start = i
				break
			}
		}
	}
	for i := range heats {
		st := heats[i].State
		if st == domain.HeatReady || st == domain.HeatStaged || st == domain.HeatCountdown || st == domain.HeatRunning || st == domain.HeatPaused || st == domain.HeatWaiting || st == "" {
			if i < start {
				start = i
			}
			break
		}
	}
	return start
}

// encodePageRacePilotHeatDetail packs Page `0x17` sub-page `0xFC` (`offset & 0x80 != 0`):
// returns full 11-character callsigns for all 4 seats of row `rel = offset & 0x1F`.
//
//	[1] 0x17   [2] rel row index   [3] 0xFC marker   [4] ackSeq   [5] seatCount (4)
//	[6+s*12] seat s: bc (band<<4|ch, bit7 = you), callsign[11] (or [0]=0, [1]=1 open/2 locked/3 TBD)
func (s *Server) encodePageRacePilotHeatDetail(mySlot int, rel uint8, allHeats bool, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	if allHeats {
		pkt[1] = radioPageRacePilotStats
	} else {
		pkt[1] = radioPageRacePilotMain
	}
	pkt[2] = rel
	pkt[3] = 0xFC
	pkt[4] = ackSeq
	pkt[5] = 4

	rs := s.activeEngine().RaceSnapshot()
	heats := orderedRadioRaceHeats(&rs)
	isOQ, _, _, _ := radioRaceQueueInfo(&rs, mySlot)
	start := 0
	if !allHeats {
		start = radioPilotQueueListStart(&rs, heats, isOQ)
	} else {
		isOQ = false
	}
	idx := start + int(rel)
	if idx < 0 || idx >= len(heats) {
		return pkt
	}
	h := &heats[idx]
	for si := 0; si < 4; si++ {
		base := 6 + si*12
		if si >= len(h.Seats) {
			pkt[base+1] = 0
			pkt[base+2] = 2
			continue
		}
		st := h.Seats[si]
		bc := ((uint8(st.Band) & 0x07) << 4) | (st.Channel & 0x0F)
		if mySlot > 0 && st.PilotSlotIndex == mySlot {
			bc |= 0x80
		}
		pkt[base] = bc
		if st.PilotSlotIndex > 0 {
			cs := strings.TrimSpace(st.Callsign)
			if cs == "" {
				cs = s.pilotCallsignBySlot(st.PilotSlotIndex)
			}
			if cs != "" {
				radioPutFixedASCII(pkt[base+1:base+11], cs)
			}
			pkt[base+11] = 0x80 | uint8(((st.PilotSlotIndex-1)%32)&0x1F)
		} else if fLbl := radioFormatSeatFeederLabel(&rs, h, &st, 9); fLbl != "" {
			pkt[base+1] = 0
			pkt[base+2] = 3 // TBD (feeder label in base+3..base+11)
			radioPutFixedASCII(pkt[base+3:base+12], fLbl)
		} else if isOQ && (h.State == "" || h.State == domain.HeatReady || h.State == domain.HeatStaged || h.State == domain.HeatWaiting) {
			pkt[base+1] = 0
			pkt[base+2] = 1 // Open
		} else {
			pkt[base+1] = 0
			pkt[base+2] = 2 // Locked / empty
		}
	}
	return pkt
}

// encodePageRacePilotQueue packs Page `0x18` paged mode (`offset & 0x80`): the Color Race Pilot
// QUEUE (Open Qualifier) / HEATS (fixed bracket) schedule, 2 heats per 54-byte frame.
//
//	[2] flags: bit0 Open Qualifier, bit1 self-join allowed, bit2 auto re-queue, bit3 pilot away,
//	           bit4 pilot holds an upcoming seat, bit7 paged-schedule marker
//	[3] total rows   [4] current/live row (255 none)   [5] my next row (255 none)
//	[6] ackSeq       [7] schedule revision (changes whenever any listed heat/seat changes)
//	[8] first row index in this frame   [9] row state nibbles (row0 low, row1 high):
//	    bits0-2 state (1 upcoming, 2 current, 3 live, 4 review, 5 done, 6 waiting, 7 aborted), bit3 joinable
//	[10+r*22] row r: label[6], then 4 seats x {bc (band<<4|ch, bit7 = you), callsign[3]}
//	          empty seat: callsign[0] = 0 and callsign[1] = 1 open / 2 locked / 3 TBD (awaiting results)
func (s *Server) encodePageRacePilotQueue(mySlot int, pairIdx uint8, allHeats bool, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRacePilotBoard
	pkt[6] = ackSeq

	rs := s.activeEngine().RaceSnapshot()
	heats := orderedRadioRaceHeats(&rs)
	isOQ, auto, away, queued := radioRaceQueueInfo(&rs, mySlot)
	var flags uint8 = 1 << 7
	if allHeats {
		flags |= 1 << 5
		isOQ = false
	} else {
		if isOQ {
			flags |= 1<<0 | 1<<1
		}
		if auto {
			flags |= 1 << 2
		}
		if away {
			flags |= 1 << 3
		}
		if queued != nil {
			flags |= 1 << 4
		}
	}
	pkt[2] = flags

	start := 0
	if !allHeats {
		start = radioPilotQueueListStart(&rs, heats, isOQ)
	}
	total := len(heats) - start
	if total < 0 {
		total = 0
	}
	if total > 64 {
		total = 64
	}
	pkt[3] = uint8(total)

	cur := radioBFFDisplayHeat(&rs)
	if cur != nil && (cur.State == domain.HeatConfirmed || cur.State == domain.HeatAborted) {
		cur = nil
	}
	curRel, myRel := 255, 255
	hasher := fnv.New32a()
	for rel := 0; rel < total; rel++ {
		h := &heats[start+rel]
		if cur != nil && h.ID == cur.ID {
			curRel = rel
		} else if cur == nil && curRel == 255 && (h.State == domain.HeatRunning || h.State == domain.HeatCountdown || h.State == domain.HeatPaused || h.State == domain.HeatStaged || h.State == domain.HeatReady) {
			curRel = rel
		}
		if myRel == 255 && mySlot > 0 && h.State != domain.HeatConfirmed && h.State != domain.HeatAborted {
			for _, st := range h.Seats {
				if st.PilotSlotIndex == mySlot {
					myRel = rel
					break
				}
			}
		}
		fmt.Fprintf(hasher, "%s|%s|%s;", h.ID, h.ShortLabel, h.State)
		for _, st := range h.Seats {
			fLbl := radioFormatSeatFeederLabel(&rs, h, &st, 9)
			fmt.Fprintf(hasher, "%d,%d,%d,%s,%s;", st.PilotSlotIndex, st.Band, st.Channel, st.Callsign, fLbl)
		}
	}
	fmt.Fprintf(hasher, "#%d#%d", start, mySlot)
	sum := hasher.Sum32()
	rev := uint8(sum ^ (sum >> 8) ^ (sum >> 16) ^ (sum >> 24))
	if rev == 0 {
		rev = 1
	}
	pkt[4] = uint8(curRel)
	pkt[5] = uint8(myRel)
	pkt[7] = rev

	first := int(pairIdx) * 2
	if first >= total && total > 0 {
		first = ((total - 1) / 2) * 2
	}
	pkt[8] = uint8(first)

	var nibbles uint8
	for r := 0; r < 2; r++ {
		rel := first + r
		if rel >= total {
			continue
		}
		h := &heats[start+rel]
		code := heatScheduleRowStateCode(h, cur != nil && h.ID == cur.ID && isHeatEditableForSelfSlot(h))
		if h.State == domain.HeatAborted {
			code = 7
		}
		joinable := isOQ && isHeatEditableForSelfSlot(h)
		if joinable {
			code |= 0x08
		}
		nibbles |= (code & 0x0F) << (4 * r)

		base := 10 + r*22
		lbl := strings.TrimSpace(h.ShortLabel)
		if lbl == "" {
			lbl = h.ID
		}
		radioPutFixedASCII(pkt[base:base+6], lbl)
		for i := 0; i < 4; i++ {
			cb := base + 6 + i*4
			if i >= len(h.Seats) {
				pkt[cb+2] = 2
				continue
			}
			st := h.Seats[i]
			bc := ((uint8(st.Band) & 0x07) << 4) | (st.Channel & 0x0F)
			if mySlot > 0 && st.PilotSlotIndex == mySlot {
				bc |= 0x80
			}
			pkt[cb] = bc
			switch {
			case st.PilotSlotIndex > 0:
				cs := strings.ToUpper(strings.TrimSpace(st.Callsign))
				if cs == "" {
					cs = s.pilotCallsignBySlot(st.PilotSlotIndex)
				}
				if cs == "" {
					cs = "PIL"
				}
				radioPutFixedASCII(pkt[cb+1:cb+4], strings.ToUpper(cs))
			case radioFormatSeatFeederLabel(&rs, h, &st, 9) != "":
				pkt[cb+2] = 3 // TBD (awaiting upstream results)
			case joinable:
				pkt[cb+2] = 1 // OPEN
			default:
				pkt[cb+2] = 2 // LOCKED empty
			}
		}
	}
	pkt[9] = nibbles
	return pkt
}

// encodePageRacePilotStats packs Page `0x19`: Race Pilot STATS (`54` bytes).
// When `offset & 0x80` is set, returns up to 4 standings rows starting at `offset & 0x1F` for scrollable leaderboards.
func isStandingsEliminatedStatus(bs string) bool {
	s := strings.TrimSpace(bs)
	return strings.HasPrefix(s, "Eliminated") || strings.HasPrefix(s, "Cut") || s == "DQ" || s == "DNC"
}

// computeRadioStandingsCutline returns (cutlineRank, isQualCut) matching the web Standings view:
//   - Qualifier stages: returns the advancing cutoff (from Cut rows, outgoing StageConnections, or Stage2MaxSeeds) with isQualCut=true.
//   - Bracket stages: returns the count of active (non-eliminated) pilots above the first Eliminated/Cut row (clamped to finalists once in Finals) with isQualCut=false.
func computeRadioStandingsCutline(rs *domain.RaceTournamentState) (uint8, bool) {
	if rs == nil || len(rs.Standings) == 0 {
		return 0, false
	}
	isQual := isRaceQualifierHeat(rs, nil)
	if isQual {
		for i, st := range rs.Standings {
			if strings.HasPrefix(strings.TrimSpace(st.BracketStatus), "Cut") {
				if i > 0 {
					return radioClampU8(i), true
				}
				return 0, true
			}
		}
		cut := 0
		activeIdx := rs.ActiveStageIndex
		if activeIdx <= 0 {
			activeIdx = 1
		}
		var activeStageID string
		for _, stg := range rs.Stages {
			if stg.Index == activeIdx {
				activeStageID = stg.ID
				break
			}
		}
		for _, conn := range rs.StageConnections {
			if conn.FromStageID != activeStageID {
				continue
			}
			if conn.Mode == "top_n" && conn.Count > cut {
				cut = conn.Count
			} else if conn.Mode == "seed_range" && conn.SeedEnd > cut {
				cut = conn.SeedEnd
			}
		}
		if cut <= 0 && rs.Config.Stage2MaxSeeds > 0 {
			cut = rs.Config.Stage2MaxSeeds
		}
		if cut > 0 && cut < len(rs.Standings) {
			return radioClampU8(cut), true
		}
		return 0, true
	}

	firstElim := -1
	for i, st := range rs.Standings {
		if isStandingsEliminatedStatus(st.BracketStatus) {
			firstElim = i
			break
		}
	}
	if firstElim <= 0 {
		return 0, false
	}
	// Once the bracket reaches Finals (only Finals heats remain active/staged/completed), cap at finalist count (default 4).
	inFinals := false
	hasNonFinalsPending := false
	for _, h := range rs.Heats {
		if h.BracketLane == "finals" {
			if h.State == domain.HeatStaged || h.State == domain.HeatCountdown || h.State == domain.HeatRunning || h.State == domain.HeatFinished || h.State == domain.HeatConfirmed {
				inFinals = true
			}
		} else if h.State != domain.HeatConfirmed {
			hasNonFinalsPending = true
		}
	}
	if inFinals && !hasNonFinalsPending {
		pph := rs.Config.PilotsPerHeat
		if pph <= 0 {
			pph = 4
		}
		if firstElim > pph {
			firstElim = pph
		}
	}
	return radioClampU8(firstElim), false
}

func (s *Server) encodePageRacePilotStats(mySlot int, offset, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePageRacePilotStatsForUID(mySlot, offset, "", ackSeq)
}

func (s *Server) encodePageRacePilotStatsForUID(mySlot int, offset uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRacePilotStats
	pkt[6] = ackSeq

	rs := s.activeEngine().RaceSnapshot()
	if s.isRadioInDirView(uid) {
		rs = s.radioDirectorRaceSnapshot(uid)
	}
	cutline, isQualCut := computeRadioStandingsCutline(&rs)
	cutByte := cutline & 0x7F
	if isQualCut {
		cutByte |= 0x80
	}
	pkt[3] = cutByte
	pkt[7] = radioClampU8(len(rs.Standings))

	myIdx := -1
	for i, st := range rs.Standings {
		if st.PilotSlotIndex == mySlot {
			pkt[4] = radioClampU8(st.Rank)
			myIdx = i
			break
		}
	}

	indices := make([]int, 0, 4)
	if (offset & 0x80) != 0 {
		start := int(offset & 0x1F)
		maxStart := len(rs.Standings) - 4
		if maxStart < 0 {
			maxStart = 0
		}
		if start > maxStart {
			start = maxStart
		}
		pkt[5] = radioClampU8(start)
		for i := start; i < len(rs.Standings) && len(indices) < 4; i++ {
			indices = append(indices, i)
		}
	} else {
		// Default mode: top 4 (if pilot is outside top 4, slot 4 shows the pilot's own row)
		for i := 0; i < len(rs.Standings) && len(indices) < 4; i++ {
			indices = append(indices, i)
		}
		if myIdx >= 4 && len(indices) == 4 {
			indices[3] = myIdx
		}
	}

	pkt[2] = uint8(len(indices))
	for row, idx := range indices {
		st := rs.Standings[idx]
		base := 8 + row*11
		rf := radioClampU8(st.Rank) & 0x7F
		if mySlot > 0 && st.PilotSlotIndex == mySlot {
			rf |= 0x80
		}
		pkt[base] = rf
		radioPutFixedASCII(pkt[base+1:base+7], st.Callsign)
		metric := st.BestConsecutive3Sec
		if metric <= 0 {
			metric = st.BestLapSec
		}
		binary.LittleEndian.PutUint16(pkt[base+7:base+9], radioSecToCs(metric))
		binary.LittleEndian.PutUint16(pkt[base+9:base+11], radioSecToCs(st.BestLapSec))
		if st.PilotSlotIndex > 0 {
			colIdx := uint8(((st.PilotSlotIndex - 1) % 8) + 1)
			byteIdx := 52 + row/2
			if row%2 == 0 {
				pkt[byteIdx] |= colIdx & 0x0F
			} else {
				pkt[byteIdx] |= (colIdx & 0x0F) << 4
			}
		}
	}
	return pkt
}

// encodePageRaceStandingsNames packs Page `0x21`: full 11-character Standings callsigns
// for up to 4 rows starting at `offset & 0x1F` (`54` bytes).
func (s *Server) encodePageRaceStandingsNames(offset, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePageRaceStandingsNamesForUID(offset, "", ackSeq)
}

func (s *Server) encodePageRaceStandingsNamesForUID(offset uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageStandingsNames
	pkt[5] = ackSeq

	rs := s.activeEngine().RaceSnapshot()
	if s.isRadioInDirView(uid) {
		rs = s.radioDirectorRaceSnapshot(uid)
	}
	tot := len(rs.Standings)
	start := int(offset & 0x1F)
	maxStart := tot - 4
	if maxStart < 0 {
		maxStart = 0
	}
	if start > maxStart {
		start = maxStart
	}
	pkt[2] = radioClampU8(start)
	pkt[4] = radioClampU8(tot)

	cnt := 0
	for row := 0; row < 4 && (start+row) < tot; row++ {
		st := rs.Standings[start+row]
		base := 6 + row*12
		pkt[base] = radioClampU8(st.Rank) & 0x7F
		radioPutFixedASCII(pkt[base+1:base+12], st.Callsign)
		cnt++
	}
	pkt[3] = uint8(cnt)
	return pkt
}

// encodePagePilotClaimUID packs Page `0x1A`: First-run Callsign Claim Grid (5 pilots × 9 bytes at pkt[8..52], 7-char callsigns).
func (s *Server) encodePagePilotClaimUID(uid string, offset uint8, hasUID bool, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePagePilotClaimUIDForSession(uid, radioClientKey(uid), offset, hasUID, ackSeq)
}

func (s *Server) encodePagePilotClaimUIDForSession(uid, sessionKey string, offset uint8, hasUID bool, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPagePilotClaimUID
	eng := s.activeEngine()
	selfClaimAllowed := s.isRadioPilotSelfClaimAllowed(eng)
	var modeFlags uint8
	if hasUID {
		modeFlags |= 1 << 0
	}
	if eng.OperatingMode() == domain.ModePractice {
		modeFlags |= 1 << 1
	}
	if s.isRadioAuthEnabled() {
		modeFlags |= 1 << 3
	}
	if !selfClaimAllowed {
		modeFlags |= 1 << 4
	}
	pkt[5] = modeFlags
	pkt[6] = ackSeq

	pm := eng.PracticeSnapshot()
	sess := radioBFFDisplayPractice(&pm)
	sessChBySlot := make(map[int]uint8)
	inPracBySlot := make(map[int]bool)
	if sess != nil {
		pkt[7] = radioClampU8(len(sess.Pilots))
		for _, sp := range sess.Pilots {
			if sp.Channel > 0 {
				inPracBySlot[sp.SlotIndex] = true
				sessChBySlot[sp.SlotIndex] = ((uint8(sp.Band) & 0x07) << 4) | (sp.Channel & 0x0F)
			}
		}
	}

	rs := eng.RaceSnapshot()
	raceDQBySlot := make(map[int]bool, len(rs.Roster))
	for _, rp := range rs.Roster {
		if rp.Attendance == domain.AttendanceDQ {
			raceDQBySlot[rp.SlotIndex] = true
		}
	}

	ck := sessionKey
	if ck == "" {
		ck = radioClientKey(uid)
	}
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	filterQ := strings.ToLower(strings.TrimSpace(s.radioClaimFilter[ck]))
	appPage := s.radioPilotAppByID[ck]
	normCaller := normalizeRadioUIDHex(uid)
	boundByOther := make(map[int]bool, len(s.radioUidToSlot))
	for u, sl := range s.radioUidToSlot {
		if sl > 0 && normalizeRadioUIDHex(u) != normCaller {
			boundByOther[sl] = true
		}
	}
	s.radioMu.Unlock()

	allPilots := radioEnginePilots(eng)

	pilots := make([]domain.PilotSlot, 0, len(allPilots))
	for _, p := range allPilots {
		gUID := normalizeRadioUIDHex(p.ELRSGogglesUID)
		rUID := normalizeRadioUIDHex(p.ELRSRadioUID)
		isMine := normCaller != "" && (gUID == normCaller || rUID == normCaller)
		if !isMine {
			// When self-claim is locked (or Authentication is enabled), never list unpaired slots.
			if !selfClaimAllowed {
				continue
			}
			// Only return pilots whose UID matches this radio's UID or pilots with no UID yet.
			if gUID != "" || rUID != "" || boundByOther[p.SlotIndex] {
				continue
			}
			if (appPage == radioPageRacePilotMain || appPage == radioPageDirSessions) && eng.OperatingMode() == domain.ModeRace && raceDQBySlot[p.SlotIndex] {
				continue
			}
		}
		pilots = append(pilots, p)
	}
	if filterQ != "" {
		filtered := make([]domain.PilotSlot, 0, len(pilots))
		for _, p := range pilots {
			if strings.Contains(strings.ToLower(p.Callsign), filterQ) {
				filtered = append(filtered, p)
			}
		}
		pilots = filtered
	}
	pkt[4] = radioClampU8(len(pilots))
	wideMode := (offset & 0x80) != 0
	start := int(offset & 0x3F)
	if start >= len(pilots) {
		start = 0
	}
	pkt[3] = uint8(start)

	count := 0
	if wideMode {
		pkt[5] |= 0x40 // Wide callsign mode: 2 pilots × 22 bytes (20-char callsigns)
		for i := 0; i < 2 && (start+i) < len(pilots); i++ {
			p := pilots[start+i]
			base := 8 + i*22
			pkt[base] = radioClampU8(p.SlotIndex)
			bc := ((uint8(p.Band) & 0x07) << 4) | (p.Channel & 0x0F)
			if sc, ok := sessChBySlot[p.SlotIndex]; ok {
				bc = sc
			}
			if strings.TrimSpace(p.ELRSGogglesUID) != "" || strings.TrimSpace(p.ELRSRadioUID) != "" {
				bc |= 0x80
			}
			pkt[base+1] = bc
			radioPutFixedASCII(pkt[base+2:base+22], p.Callsign)
			count++
		}
	} else {
		for i := 0; i < 5 && (start+i) < len(pilots); i++ {
			p := pilots[start+i]
			base := 8 + i*9
			pkt[base] = radioClampU8(p.SlotIndex)
			bc := ((uint8(p.Band) & 0x07) << 4) | (p.Channel & 0x0F)
			if sc, ok := sessChBySlot[p.SlotIndex]; ok {
				bc = sc
			}
			if strings.TrimSpace(p.ELRSGogglesUID) != "" || strings.TrimSpace(p.ELRSRadioUID) != "" {
				bc |= 0x80 // Bit 7 indicates pilot already has ELRS Goggles/Radio UID configured (phrase-protected)
			}
			pkt[base+1] = bc
			radioPutFixedASCII(pkt[base+2:base+9], p.Callsign)
			count++
		}
	}
	pkt[2] = uint8(count)
	return pkt
}

// ============================================================================
// Shared Domain Helpers
// ============================================================================

func findPilotNextRaceHeat(rs *domain.RaceTournamentState, slotIndex int) (*domain.RaceHeat, *domain.HeatSeat, int) {
	if rs == nil || len(rs.Heats) == 0 || slotIndex <= 0 {
		return nil, nil, -1
	}
	heats, curIdx := radioZippyWindowHeats(rs)
	for curIdx < len(heats) && (heats[curIdx].State == domain.HeatConfirmed || heats[curIdx].State == domain.HeatAborted) {
		curIdx++
	}
	for i := curIdx; i < len(heats); i++ {
		h := &heats[i]
		if h.State == domain.HeatConfirmed || h.State == domain.HeatAborted {
			continue
		}
		for si := range h.Seats {
			if h.Seats[si].PilotSlotIndex == slotIndex {
				return h, &h.Seats[si], i - curIdx
			}
		}
	}
	return nil, nil, -1
}

func computePracticeBest3Consec(laps []domain.LapRecord, slotIndex int) float64 {
	var clean []float64
	best := 0.0
	for _, lp := range laps {
		if lp.SlotIndex != slotIndex {
			continue
		}
		if lp.Invalidated || lp.LapTimeSec <= 0 {
			clean = clean[:0]
			continue
		}
		clean = append(clean, lp.LapTimeSec)
		if len(clean) >= 3 {
			n := len(clean)
			sum := clean[n-3] + clean[n-2] + clean[n-1]
			if best == 0 || sum < best {
				best = sum
			}
		}
	}
	return best
}

func (s *Server) buildRadioDirectorState(ackSeq uint8) RadioDirectorStateResponse {
	eng := s.activeEngine()
	mode := eng.OperatingMode()
	if mode == domain.ModeRace {
		rs := eng.RaceSnapshot()
		st := s.buildRadioRaceBFF(&rs)
		st.AckSeq = ackSeq
		return st
	}
	pm := eng.PracticeSnapshot()
	st := buildRadioPracticeBFF(&pm)
	st.AckSeq = ackSeq
	return st
}

func isRaceActiveStagePaused(rs *domain.RaceTournamentState) bool {
	if rs == nil || len(rs.Stages) == 0 {
		return false
	}
	cur := rs.ActiveStageIndex
	if cur <= 0 {
		cur = 1
	}
	for i := range rs.Stages {
		if rs.Stages[i].Index == cur {
			return rs.Stages[i].PausedByUser
		}
	}
	return false
}

func (s *Server) buildRadioRaceBFF(rs *domain.RaceTournamentState) RadioDirectorStateResponse {
	out := RadioDirectorStateResponse{
		Mode:       domain.ModeRace,
		Flags:      radioBFFFlagRaceMode,
		Phase:      radioBFFPhaseIdle,
		Label:      "NO HEAT",
		IsOpenQual: isRaceOpenQualifier(rs),
		Seats:      make([]RadioDirectorSeatDTO, 0, 4),
	}
	switch {
	case rs.EmergencyStopped:
		out.RaceLifecycle = 2
	case rs.Lifecycle == domain.LifecyclePaused || isRaceActiveStagePaused(rs):
		out.RaceLifecycle = 1
	case rs.Lifecycle == domain.LifecycleCompleted || rs.Lifecycle == domain.LifecycleScrapped || rs.IsComplete:
		out.RaceLifecycle = 3
	default:
		out.RaceLifecycle = 0
	}
	heat := radioBFFDisplayHeat(rs)
	if heat == nil {
		return out
	}

	prevID, nextID := radioBFFAdjacentHeats(rs)
	busy := heat.State == domain.HeatCountdown || heat.State == domain.HeatRunning
	if !busy && prevID != "" {
		out.Flags |= radioBFFFlagHasPrevHeat
	}
	if !busy && nextID != "" {
		out.Flags |= radioBFFFlagHasNextHeat
	}

	setHeatClock := func() {
		elapsed := math.Max(0, heat.ElapsedSec)
		if heat.TimeLimitSec > 0 {
			out.Flags |= radioBFFFlagClockCountdown
			rem := math.Max(0, float64(heat.TimeLimitSec)-elapsed)
			out.ClockSec = radioClampU16(int(math.Ceil(rem)))
			out.ClockTenths = radioClampU16(int(math.Floor(rem*10.0 + 1e-6)))
		} else {
			out.ClockSec = radioClampU16(int(math.Floor(elapsed)))
			out.ClockTenths = radioClampU16(int(math.Floor(elapsed*10.0 + 1e-6)))
		}
	}

	switch {
	case rs.EmergencyStopped || heat.State == domain.HeatAborted:
		out.Phase = radioBFFPhaseEStop
		out.Flags |= radioBFFFlagCanStart
		setHeatClock()
	case heat.State == domain.HeatCountdown:
		out.Phase = radioBFFPhaseCountdown
		out.Flags |= radioBFFFlagClockCountdown | radioBFFFlagCanStop
		// During the pre-countdown "Arm your quads" delay, keep ClockRunning clear so the radio
		// holds the countdown duration steady instead of counting down early before the start horn.
		if heat.CountdownArmRemainingSec <= 0 {
			out.Flags |= radioBFFFlagClockRunning
		}
		rem := math.Max(0, heat.CountdownRemainingSec)
		out.ClockSec = radioClampU16(int(math.Ceil(rem)))
		out.ClockTenths = radioClampU16(int(math.Floor(rem*10.0 + 1e-6)))
	case heat.State == domain.HeatRunning:
		out.Phase = radioBFFPhaseRunning
		out.Flags |= radioBFFFlagClockRunning | radioBFFFlagCanStop
		setHeatClock()
	case heat.State == domain.HeatPaused:
		out.Phase = radioBFFPhasePaused
		out.Flags |= radioBFFFlagCanStart | radioBFFFlagCanStop
		setHeatClock()
	case heat.State == domain.HeatFinished:
		out.Phase = radioBFFPhaseFinished
		out.Flags |= radioBFFFlagCanConfirmNext | radioBFFFlagCanStart
		setHeatClock()
	case heat.State == domain.HeatConfirmed:
		out.Phase = radioBFFPhaseConfirmed
		if nextID != "" || rs.NextReadyHeatID != "" {
			out.Flags |= radioBFFFlagCanConfirmNext
		}
		setHeatClock()
	default:
		out.Phase = radioBFFPhaseReady
		out.Flags |= radioBFFFlagCanStart
		if heat.TimeLimitSec > 0 {
			out.Flags |= radioBFFFlagClockCountdown
			out.ClockSec = radioClampU16(heat.TimeLimitSec)
			out.ClockTenths = radioClampU16(heat.TimeLimitSec * 10)
		}
	}

	if heat.TargetLaps > 0 && heat.TargetLaps <= 255 {
		out.TargetLaps = uint8(heat.TargetLaps)
	}
	lbl := strings.TrimSpace(heat.ShortLabel)
	if lbl == "" {
		lbl = strings.TrimSpace(heat.ID)
	}
	if lbl == "" {
		lbl = strings.TrimSpace(heat.Title)
	}
	out.Label = radioTruncASCII(lbl, 8)

	for i := range rs.Heats {
		if rs.Heats[i].ID == heat.ID {
			out.HeatIndex = radioClampU8(i + 1)
			break
		}
	}
	out.HeatTotal = radioClampU8(len(rs.Heats))

	limit := len(heat.Seats)
	if limit > 4 {
		limit = 4
	}
	for i := 0; i < limit; i++ {
		st := heat.Seats[i]
		name := strings.TrimSpace(st.Callsign)
		if name == "" {
			name = "---"
		}
		laps := st.LapsCompleted
		if laps < 0 {
			laps = 0
		}
		if laps > 127 {
			laps = 127
		}
		var code uint16
		switch st.Status {
		case domain.PilotHeatDNF:
			code = 0xFFFF
		case domain.PilotHeatDQ:
			code = 0xFFFE
		case domain.PilotHeatDNS:
			code = 0xFFFD
		default:
			sec := st.LastLapSec
			if st.BestLapSec > 0 && (heat.State == domain.HeatFinished || heat.State == domain.HeatConfirmed || sec <= 0) {
				sec = st.BestLapSec
			}
			code = radioSecToCs(sec)
		}
		pos := uint8(0)
		if code < 0xFFFD && st.Position > 0 && st.Position <= 4 {
			pos = uint8(st.Position)
		}
		out.Seats = append(out.Seats, RadioDirectorSeatDTO{
			Slot:  st.PilotSlotIndex,
			Name:  radioTruncASCII(name, 6),
			Band:  uint8(st.Band),
			Ch:    st.Channel,
			Ready: s.isSeatReady(heat.ID, st.PilotSlotIndex),
			Pos:   pos,
			Laps:  uint8(laps),
			Fin:   st.Status == domain.PilotHeatFinished,
			Code:  code,
		})
	}
	return out
}

func buildRadioPracticeBFF(pm *domain.PracticeManagerState) RadioDirectorStateResponse {
	out := RadioDirectorStateResponse{
		Mode:  domain.ModePractice,
		Phase: radioBFFPhaseIdle,
		Label: "PRACTICE",
		Seats: make([]RadioDirectorSeatDTO, 0, 4),
	}
	sess := radioBFFDisplayPractice(pm)
	if sess == nil {
		return out
	}

	switch {
	case sess.Active && !sess.Paused:
		out.Phase = radioBFFPhaseRunning
		out.Flags |= radioBFFFlagClockRunning | radioBFFFlagCanStop
	case sess.Active && sess.Paused:
		out.Phase = radioBFFPhasePaused
		out.Flags |= radioBFFFlagCanStart
	default:
		out.Phase = radioBFFPhaseReady
		out.Flags |= radioBFFFlagCanStart
	}

	out.ClockSec = radioClampU16(int(math.Round(sess.TraceDurationSec)))
	out.TargetLaps = radioClampU8(len(sess.Pilots))
	lbl := strings.TrimSpace(sess.Name)
	if lbl == "" {
		lbl = "PRACTICE"
	}
	out.Label = radioTruncASCII(lbl, 8)

	sumBySlot := make(map[int]domain.PilotTrackSummary, len(sess.Summaries))
	totalLaps := 0
	for _, sm := range sess.Summaries {
		sumBySlot[sm.SlotIndex] = sm
		totalLaps += sm.LapsCompleted
	}
	out.TotalLaps = radioClampU16(totalLaps)

	limit := len(sess.Pilots)
	if limit > 4 {
		limit = 4
	}
	for i := 0; i < limit; i++ {
		p := sess.Pilots[i]
		sm := sumBySlot[p.SlotIndex]
		laps := sm.LapsCompleted
		if laps < 0 {
			laps = 0
		}
		if laps > 127 {
			laps = 127
		}
		out.Seats = append(out.Seats, RadioDirectorSeatDTO{
			Slot: p.SlotIndex,
			Name: radioTruncASCII(p.Callsign, 6),
			Band: uint8(p.Band),
			Ch:   p.Channel,
			Laps: uint8(laps),
			Code: radioSecToCs(sm.LastLapSec),
		})
	}
	return out
}

func radioBFFDisplayHeat(rs *domain.RaceTournamentState) *domain.RaceHeat {
	if rs == nil || len(rs.Heats) == 0 {
		return nil
	}
	for _, id := range []string{rs.ActiveHeatID, rs.NextReadyHeatID} {
		if id == "" {
			continue
		}
		for i := range rs.Heats {
			if rs.Heats[i].ID == id {
				return &rs.Heats[i]
			}
		}
	}
	return &rs.Heats[0]
}

func radioHeatTrailingNum(s string) int {
	end := len(s)
	start := end
	for start > 0 && s[start-1] >= '0' && s[start-1] <= '9' {
		start--
	}
	if start == end {
		return 0
	}
	n, err := strconv.Atoi(s[start:end])
	if err != nil {
		return 0
	}
	return n
}

func radioLaneRank(lane string) int {
	switch strings.ToLower(strings.TrimSpace(lane)) {
	case "qualifying":
		return 0
	case "winners":
		return 1
	case "losers":
		return 2
	case "mains":
		return 3
	case "finals":
		return 4
	default:
		return 5
	}
}

// orderedRadioRaceHeats returns heats sorted in natural running order:
// StageIndex -> Column (DAG round column) -> BracketLane -> Round -> natural Heat # -> Order -> ID.
func orderedRadioRaceHeats(rs *domain.RaceTournamentState) []domain.RaceHeat {
	if rs == nil || len(rs.Heats) == 0 {
		return nil
	}
	out := make([]domain.RaceHeat, len(rs.Heats))
	copy(out, rs.Heats)
	sort.SliceStable(out, func(i, j int) bool {
		a, b := out[i], out[j]
		if a.StageIndex != b.StageIndex {
			return a.StageIndex < b.StageIndex
		}
		if a.Column != b.Column {
			return a.Column < b.Column
		}
		la, lb := radioLaneRank(a.BracketLane), radioLaneRank(b.BracketLane)
		if la != lb {
			return la < lb
		}
		if a.Round != b.Round {
			return a.Round < b.Round
		}
		na, nb := radioHeatTrailingNum(a.ID), radioHeatTrailingNum(b.ID)
		if na == 0 {
			na = radioHeatTrailingNum(a.ShortLabel)
		}
		if nb == 0 {
			nb = radioHeatTrailingNum(b.ShortLabel)
		}
		if na != nb {
			return na < nb
		}
		if a.Order != b.Order {
			return a.Order < b.Order
		}
		return a.ID < b.ID
	})
	return out
}

func radioBFFAdjacentHeats(rs *domain.RaceTournamentState) (prevID, nextID string) {
	if rs == nil || len(rs.Heats) == 0 {
		return "", ""
	}
	heats := orderedRadioRaceHeats(rs)
	cur := radioBFFDisplayHeat(rs)
	if cur == nil {
		return "", ""
	}
	idx := -1
	for i := range heats {
		if heats[i].ID == cur.ID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return "", ""
	}
	// Skip HeatWaiting heats (unseeded downstream bracket heats) because the race controller
	// rejects staging them until upstream heats complete.
	for i := idx - 1; i >= 0; i-- {
		if heats[i].State != domain.HeatWaiting {
			prevID = heats[i].ID
			break
		}
	}
	for i := idx + 1; i < len(heats); i++ {
		if heats[i].State != domain.HeatWaiting {
			nextID = heats[i].ID
			break
		}
	}
	return prevID, nextID
}

// radioPracticePilotPath targets the practice session the radio is actually showing (`sess`)
// rather than "current" (the UI-selected session), which can differ while an older session is active.
func radioPracticePilotPath(sess *domain.PracticeSession, slot int) string {
	if sess != nil && sess.SessionID != "" {
		return fmt.Sprintf("/v1/practice/sessions/%s/pilots/%d", sess.SessionID, slot)
	}
	return fmt.Sprintf("/v1/practice/sessions/current/pilots/%d", slot)
}

func radioBFFDisplayPractice(pm *domain.PracticeManagerState) *domain.PracticeSession {
	if pm == nil || len(pm.Sessions) == 0 {
		return nil
	}
	for _, id := range []string{pm.ActiveSessionID, pm.SelectedSessionID} {
		if id == "" {
			continue
		}
		for i := range pm.Sessions {
			if pm.Sessions[i].SessionID == id {
				return &pm.Sessions[i]
			}
		}
	}
	return &pm.Sessions[0]
}

func radioSecToCs(sec float64) uint16 {
	if sec <= 0 {
		return 0
	}
	cs := int(math.Round(sec * 100.0))
	if cs > 65530 {
		cs = 65530
	}
	if cs <= 0 {
		return 0
	}
	return uint16(cs)
}

func radioPutFixedASCII(dst []byte, s string) {
	for i := range dst {
		dst[i] = 0
	}
	pos := 0
	for i := 0; i < len(s) && pos < len(dst); i++ {
		if s[i] >= 32 && s[i] <= 126 {
			dst[pos] = s[i]
			pos++
		}
	}
}

func radioTruncASCII(s string, maxLen int) string {
	var b strings.Builder
	for i := 0; i < len(s) && b.Len() < maxLen; i++ {
		if s[i] >= 32 && s[i] <= 126 {
			b.WriteByte(s[i])
		}
	}
	if b.Len() == 0 {
		return "---"
	}
	return b.String()
}

func radioClampU8(v int) uint8 {
	if v <= 0 {
		return 0
	}
	if v >= 255 {
		return 255
	}
	return uint8(v)
}

func radioClampU16(v int) uint16 {
	if v <= 0 {
		return 0
	}
	if v >= 65535 {
		return 65535
	}
	return uint16(v)
}

func dbmToRssiLevel6(dbm float64) uint8 {
	v := int(math.Round(dbm)) + 98
	if v <= 0 {
		return 0
	}
	if v >= 63 {
		return 63
	}
	return uint8(v)
}

func computeMarshalRssiWindow(heat *domain.RaceHeat, seat domain.HeatSeat, winMode uint8) (winStartMs, winEndMs, spanMs int32) {
	var minMs, maxMs int32
	hasAny := false
	if len(seat.RssiTrace) > 0 {
		minMs = seat.RssiTrace[0].OffsetMs
		maxMs = seat.RssiTrace[len(seat.RssiTrace)-1].OffsetMs
		hasAny = true
	}
	if heat != nil && heat.State == domain.HeatRunning {
		if elMs := int32(math.Round(heat.ElapsedSec * 1000.0)); !hasAny || elMs > maxMs {
			maxMs = elMs
			hasAny = true
		}
	}
	for _, cx := range seat.Crossings {
		var offMs int32
		if heat != nil && heat.StartToneUs > 0 && cx.TimestampUs != 0 {
			offMs = int32((int64(cx.TimestampUs) - int64(heat.StartToneUs)) / 1000)
		} else if len(seat.Crossings) > 0 && cx.TimestampUs >= seat.Crossings[0].TimestampUs {
			offMs = int32((cx.TimestampUs - seat.Crossings[0].TimestampUs) / 1000)
		}
		if !hasAny {
			minMs, maxMs = offMs, offMs
			hasAny = true
		} else {
			if offMs < minMs {
				minMs = offMs
			}
			if offMs > maxMs {
				maxMs = offMs
			}
		}
	}
	if !hasAny {
		return 0, 20_000, 20_000
	}
	if winMode == 1 {
		if maxMs-minMs <= 20_000 {
			winStartMs = minMs
			if winStartMs > 0 {
				winStartMs = 0
			}
			winEndMs = winStartMs + 20_000
		} else {
			winEndMs = maxMs + 500
			winStartMs = winEndMs - 20_000
		}
	} else {
		winStartMs = 0
		if minMs < 0 {
			winStartMs = minMs
		}
		winEndMs = maxMs + 600
		if winEndMs-winStartMs < 12_000 {
			winEndMs = winStartMs + 12_000
		}
	}
	spanMs = winEndMs - winStartMs
	if spanMs < 5_000 {
		spanMs = 5_000
	}
	return winStartMs, winEndMs, spanMs
}

func computeMarshalRssiWindowPaged(heat *domain.RaceHeat, seat domain.HeatSeat, winPage int) (winStartMs, winEndMs, spanMs int32, clampedPage, maxPage int) {
	if winPage < 0 {
		winPage = 0
	} else if winPage > 7 {
		winPage = 7
	}
	var minMs, maxMs int32
	hasAny := false
	for _, smp := range seat.RssiTrace {
		if !hasAny || smp.OffsetMs < minMs {
			minMs = smp.OffsetMs
		}
		if !hasAny || smp.OffsetMs > maxMs {
			maxMs = smp.OffsetMs
		}
		hasAny = true
	}
	// Only fall back to crossing timestamps when no RSSI trace samples exist yet,
	// so adding/removing/nudging crossings NEVER shifts the chart window!
	if !hasAny {
		for _, cx := range seat.Crossings {
			var offMs int32
			if heat.StartToneUs > 0 && cx.TimestampUs != 0 {
				offMs = int32((int64(cx.TimestampUs) - int64(heat.StartToneUs)) / 1000)
			} else if len(seat.Crossings) > 0 && cx.TimestampUs >= seat.Crossings[0].TimestampUs {
				offMs = int32((cx.TimestampUs - seat.Crossings[0].TimestampUs) / 1000)
			}
			if !hasAny || offMs < minMs {
				minMs = offMs
			}
			if !hasAny || offMs > maxMs {
				maxMs = offMs
			}
			hasAny = true
		}
	}
	if !hasAny {
		return 0, 20_000, 20_000, 0, 0
	}

	baseStart := int32(0)
	if minMs < 0 {
		baseStart = minMs
	}
	totalEnd := maxMs + 600
	if totalEnd-baseStart < 12_000 {
		totalEnd = baseStart + 12_000
	}
	totalSpan := totalEnd - baseStart

	// Short heats (<= 52s, e.g. 3-lap bracket heats) fit cleanly on 1 single page.
	if totalSpan <= 52_000 {
		return baseStart, totalEnd, totalSpan, 0, 0
	}

	// Fixed time-based sliding window (~40s window, 35s step = 5s overlap, ~3-4 peaks/page).
	// Window bounds depend only on trace duration, so adding/deleting crossings never shifts the graph.
	const winLen int32 = 40_000
	const stepLen int32 = 35_000
	maxPage = int((totalSpan - winLen + stepLen - 1) / stepLen)
	if maxPage < 1 {
		maxPage = 1
	} else if maxPage > 7 {
		maxPage = 7
	}
	if winPage > maxPage {
		winPage = maxPage
	}
	winStartMs = baseStart + int32(winPage)*stepLen
	winEndMs = winStartMs + winLen
	if winEndMs > totalEnd {
		winEndMs = totalEnd
		if winEndMs-winLen > baseStart {
			winStartMs = winEndMs - winLen
		}
	}
	spanMs = winEndMs - winStartMs
	if spanMs < 5_000 {
		spanMs = 5_000
	}
	return winStartMs, winEndMs, spanMs, winPage, maxPage
}

// marshalRaceWaveformAction handles CMD 0x1B (arg0 = (op<<4)|(winMode<<2)|seatZero, arg1 = cxOrd or bin1):
//   - op 1: nudge crossing cxOrd left  (-1 bin / >=250 ms)
//   - op 2: nudge crossing cxOrd right (+1 bin / >=250 ms)
//   - op 3: delete crossing cxOrd permanently
//   - op 4: add manual crossing at 1-based waveform bin1 (snapping to local RF peak when present)
func (s *Server) marshalRaceWaveformAction(dispatch func(string, string, any) int, cmdErr *radioCmdErrorRecorder, uid string, arg0, arg1 uint8, extra []byte) {
	op := (arg0 >> 4) & 0x0F
	winMode := (arg0 >> 2) & 0x01
	seatZero := int(arg0 & 0x03)

	rs := s.radioDirectorRaceSnapshot(uid)
	heat := s.radioMarshalTargetHeat(&rs, uid)
	if heat == nil {
		cmdErr.set(http.StatusConflict, "NO HEAT", "Select or generate a heat first")
		return
	}
	if heat.State == domain.HeatConfirmed {
		cmdErr.set(http.StatusConflict, "HEAT LOCKED", "Switch to Review to edit crossings")
		return
	}
	if seatZero < 0 || seatZero >= len(heat.Seats) {
		cmdErr.set(http.StatusBadRequest, "INVALID SEAT", "Selected seat is out of range")
		return
	}
	seat := heat.Seats[seatZero]
	if seat.PilotSlotIndex <= 0 {
		cmdErr.set(http.StatusConflict, "EMPTY SEAT", "No pilot assigned to this seat")
		return
	}
	path := fmt.Sprintf("%s/heats/%s/pilots/%d:marshal", s.radioDirectorRacePath(uid), heat.ID, seat.PilotSlotIndex)
	ck := uid
	if ck == "" {
		ck = "_default"
	}
	s.radioMu.Lock()
	winPage := int(s.radioReviewWinPage[ck])
	s.radioMu.Unlock()
	if winMode != 0 && winPage == 0 {
		winPage = int(winMode)
	}
	winStartMs, _, spanMs, _, _ := computeMarshalRssiWindowPaged(heat, seat, winPage)

	switch op {
	case 1, 2: // Nudge crossing left / right
		cxIdx := int(arg1 & 0x7F)
		if cxIdx < 0 || cxIdx >= len(seat.Crossings) {
			cmdErr.set(http.StatusBadRequest, "NO CROSSING", "Select a crossing marker first")
			return
		}
		cx := seat.Crossings[cxIdx]
		var curMs int64
		if heat.StartToneUs > 0 && cx.TimestampUs != 0 {
			curMs = (int64(cx.TimestampUs) - int64(heat.StartToneUs)) / 1000
		} else if len(seat.Crossings) > 0 && cx.TimestampUs >= seat.Crossings[0].TimestampUs {
			curMs = int64(cx.TimestampUs-seat.Crossings[0].TimestampUs) / 1000
		}
		stepMs := int64(spanMs) / 51
		if stepMs < 250 {
			stepMs = 250
		}
		newMs := curMs + stepMs
		if op == 1 {
			newMs = curMs - stepMs
			if newMs < 0 {
				newMs = 0
			}
		}
		dispatch(http.MethodPost, path, map[string]any{
			"action":     "move_crossing",
			"crossingId": cx.CrossingID,
			"offsetMs":   newMs,
		})

	case 3: // Delete crossing permanently
		cxIdx := int(arg1 & 0x7F)
		if cxIdx < 0 || cxIdx >= len(seat.Crossings) {
			cmdErr.set(http.StatusBadRequest, "NO CROSSING", "Select a crossing marker first")
			return
		}
		dispatch(http.MethodPost, path, map[string]any{
			"action":     "delete_crossing",
			"crossingId": seat.Crossings[cxIdx].CrossingID,
		})

	case 4: // Add manual crossing at 1-based waveform bin1 (1..52) or fine 0..408 sub-bin position in extra[0:2]
		var targetMs int64
		if len(extra) >= 2 {
			pos408 := int(binary.LittleEndian.Uint16(extra[0:2]))
			if pos408 < 0 {
				pos408 = 0
			} else if pos408 > 408 {
				pos408 = 408
			}
			targetMs = int64(winStartMs) + (int64(pos408)*int64(spanMs)+204)/408
		} else {
			bin1 := int(arg1)
			if bin1 < 1 {
				bin1 = 1
			} else if bin1 > 52 {
				bin1 = 52
			}
			centerMs := int64(winStartMs) + (int64(bin1-1)*int64(spanMs))/51
			if centerMs < 0 {
				centerMs = 0
			}
			targetMs = centerMs
			// Snap to highest RF sample within +-1.2 bins when legacy 1..52 bin is sent without fine cursor
			snapRadius := int64(spanMs) / 42
			if snapRadius < 300 {
				snapRadius = 300
			}
			bestDbm := int16(-999)
			for _, pt := range seat.RssiTrace {
				d := int64(pt.OffsetMs) - centerMs
				if d < 0 {
					d = -d
				}
				if d <= snapRadius && pt.Dbm > bestDbm {
					bestDbm = pt.Dbm
					targetMs = int64(pt.OffsetMs)
				}
			}
		}
		if targetMs < 0 {
			targetMs = 0
		}
		dispatch(http.MethodPost, path, map[string]any{
			"action":   "add_crossing",
			"offsetMs": targetMs,
		})

	case 5: // Move crossing cxOrd directly to 1-based waveform bin1 (extra[0]) or fine 0..408 sub-bin position (extra[1:3])
		cxIdx := int(arg1 & 0x7F)
		if cxIdx < 0 || cxIdx >= len(seat.Crossings) {
			cmdErr.set(http.StatusBadRequest, "NO CROSSING", "Select a crossing marker first")
			return
		}
		var newMs int64
		if len(extra) >= 3 {
			pos408 := int(binary.LittleEndian.Uint16(extra[1:3]))
			if pos408 < 0 {
				pos408 = 0
			} else if pos408 > 408 {
				pos408 = 408
			}
			newMs = int64(winStartMs) + (int64(pos408)*int64(spanMs)+204)/408
		} else {
			bin1 := 26
			if len(extra) > 0 && extra[0] >= 1 && extra[0] <= 52 {
				bin1 = int(extra[0])
			}
			newMs = int64(winStartMs) + (int64(bin1-1)*int64(spanMs))/51
		}
		if newMs < 0 {
			newMs = 0
		}
		dispatch(http.MethodPost, path, map[string]any{
			"action":     "move_crossing",
			"crossingId": seat.Crossings[cxIdx].CrossingID,
			"offsetMs":   newMs,
		})
	}
}

// encodePageRaceMarshalRssi packs Page `0x1B` (`54` bytes):
//   - [0..1]:   'S' (0x53), 0x1B
//   - [2]:      bits0..1 = seatIdx-1 (0..3), bit2 = winMode (0=Full, 1=20s), bit3 = hasSamples, bit4 = isLive, bit5 = seatFin
//   - [3]:      ackSeq
//   - [4]:      enterLevel (0..63 -> -98..-35 dBm)
//   - [5]:      seatLaps (0..127)
//   - [6..7]:   seatCode (uint16 LE: 0xFFFF=DNF, 0xFFFE=DQ, 0xFFFD=DNS, else centiseconds)
//   - [8]:      spanSec (1..255s window span)
//   - [9..13]:  up to 5 crossing markers (0=empty, bits0..5=bin1 1..52, bit6=scratched, bit7=isHoleshot)
//   - [14]:     (firstValidLapNum<<4) | (firstCrossOrdinal & 0x0F)
//   - [15..53]: 39 bytes = 52 x 6-bit peak-preserving RSSI samples (13 x 3-byte groups)
func (s *Server) encodePageRaceMarshalRssi(sel uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRaceMarshalRssi
	pkt[3] = ackSeq

	fine := (sel & 0x20) != 0
	seatZero := int(sel & 0x03)
	winPage := int((sel >> 2) & 0x07)
	flags := uint8(seatZero) | (uint8(winPage&0x01) << 2)
	ck := uid
	if ck == "" {
		ck = "_default"
	}
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	s.radioReviewWinPage[ck] = uint8(winPage)
	s.radioMu.Unlock()

	eng := s.activeEngine()
	rs := s.radioDirectorRaceSnapshot(uid)
	heat := s.radioMarshalTargetHeat(&rs, uid)
	if heat != nil && heat.State == domain.HeatConfirmed {
		flags |= 0x40 // Bit 6 = heat is Confirmed (marshal controls locked until switched to Review)
	}

	enterDbm := -62.0
	var bins [52]uint8
	noiseLevel := dbmToRssiLevel6(-93.0)
	for i := range bins {
		bins[i] = noiseLevel
	}

	if heat == nil || seatZero >= len(heat.Seats) {
		pkt[2] = flags
		pkt[4] = dbmToRssiLevel6(enterDbm)
		pkt[8] = 20
		packRssiBins6(pkt[15:54], bins)
		return pkt
	}

	seat := heat.Seats[seatZero]
	if seat.EnterRssiDbm != 0 {
		enterDbm = float64(seat.EnterRssiDbm)
	} else if seat.PilotSlotIndex > 0 {
		for _, p := range radioEnginePilots(eng) {
			if p.SlotIndex == seat.PilotSlotIndex && p.EnterThreshold != 0 {
				enterDbm = float64(p.EnterThreshold)
				break
			}
		}
	}
	pkt[4] = dbmToRssiLevel6(enterDbm)

	if heat.State == domain.HeatCountdown || heat.State == domain.HeatRunning {
		flags |= 1 << 4
	}
	if seat.Status == domain.PilotHeatFinished {
		flags |= 1 << 5
	}
	laps := seat.LapsCompleted
	if laps < 0 {
		laps = 0
	} else if laps > 127 {
		laps = 127
	}
	pkt[5] = uint8(laps)

	var seatCode uint16
	switch seat.Status {
	case domain.PilotHeatDNF:
		seatCode = 0xFFFF
	case domain.PilotHeatDQ:
		seatCode = 0xFFFE
	case domain.PilotHeatDNS:
		seatCode = 0xFFFD
	default:
		sec := seat.LastLapSec
		if seat.BestLapSec > 0 && (heat.State == domain.HeatFinished || heat.State == domain.HeatConfirmed || sec <= 0) {
			sec = seat.BestLapSec
		}
		seatCode = radioSecToCs(sec)
	}
	binary.LittleEndian.PutUint16(pkt[6:8], seatCode)

	type cxMarkerInfo struct {
		ordinal   int
		offsetMs  int32
		peakDbm   float32
		scratched bool
		isHS      bool
		lapNum    int
	}
	lapByCross := make(map[uint64]domain.HeatLap, len(seat.Laps))
	for _, lp := range seat.Laps {
		lapByCross[lp.CrossingID] = lp
	}
	markers := make([]cxMarkerInfo, 0, len(seat.Crossings))
	for idx, cx := range seat.Crossings {
		scratched := cx.Invalidated || cx.LapInvalidated
		var offMs int32
		var isHS bool
		var lapNum int
		if lp, ok := lapByCross[cx.CrossingID]; ok {
			scratched = scratched || lp.Invalidated
			isHS = lp.LapNumber == 0
			lapNum = lp.LapNumber
		} else {
			scratched = true
		}
		if heat.StartToneUs > 0 && cx.TimestampUs != 0 {
			offMs = int32((int64(cx.TimestampUs) - int64(heat.StartToneUs)) / 1000)
		} else if lp, ok := lapByCross[cx.CrossingID]; ok {
			offMs = int32(math.Round(lp.RaceElapsedSec * 1000.0))
		} else if len(seat.Crossings) > 0 && cx.TimestampUs >= seat.Crossings[0].TimestampUs {
			offMs = int32((cx.TimestampUs - seat.Crossings[0].TimestampUs) / 1000)
		}
		markers = append(markers, cxMarkerInfo{
			ordinal:   idx,
			offsetMs:  offMs,
			peakDbm:   cx.PeakRSSIDbm,
			scratched: scratched,
			isHS:      isHS,
			lapNum:    lapNum,
		})
	}

	if len(seat.RssiTrace) == 0 && len(markers) == 0 {
		pkt[2] = flags
		pkt[8] = 20
		packRssiBins6(pkt[15:54], bins)
		return pkt
	}
	flags |= 1 << 3 // hasSamples
	pkt[2] = flags

	winStartMs, winEndMs, spanMs, clampedPage, maxPage := computeMarshalRssiWindowPaged(heat, seat, winPage)
	if clampedPage > 0 {
		pkt[4] |= 0x80 // Bit 7 = can scroll chart left (<)
	}
	if clampedPage < maxPage {
		pkt[4] |= 0x40 // Bit 6 = can scroll chart right (>)
	}
	spanSec := int((spanMs + 500) / 1000)
	if spanSec < 1 {
		spanSec = 1
	} else if spanSec > 63 && maxPage > 0 {
		spanSec = 63
	}
	nExtra := maxPage
	if nExtra < 0 {
		nExtra = 0
	} else if nExtra > 7 {
		nExtra = 7
	}
	if nExtra > 0 {
		pkt[8] = uint8(spanSec&0x3F) | uint8((nExtra&0x03)<<6)
		if (nExtra & 0x04) != 0 {
			pkt[5] |= 0x80
		}
	} else {
		pkt[8] = radioClampU8(spanSec)
	}

	var rawDbm [52]int16
	var hasBin [52]bool
	carryDbm := int16(-93)
	maxPopBin := -1
	for _, pt := range seat.RssiTrace {
		if pt.OffsetMs < winStartMs {
			carryDbm = pt.Dbm
			continue
		}
		if pt.OffsetMs > winEndMs {
			break
		}
		b := int((int64(pt.OffsetMs-winStartMs) * 52) / int64(spanMs))
		if b < 0 {
			b = 0
		} else if b > 51 {
			b = 51
		}
		if !hasBin[b] || pt.Dbm > rawDbm[b] {
			rawDbm[b] = pt.Dbm
			hasBin[b] = true
		}
		if b > maxPopBin {
			maxPopBin = b
		}
	}

	// Interpolate across internal empty bins up to maxPopBin so sparse traces remain continuous
	lastVal := carryDbm
	for b := 0; b <= maxPopBin; b++ {
		if hasBin[b] {
			lastVal = rawDbm[b]
			bins[b] = dbmToRssiLevel6(float64(rawDbm[b]))
			continue
		}
		nextB := -1
		for nb := b + 1; nb <= maxPopBin; nb++ {
			if hasBin[nb] {
				nextB = nb
				break
			}
		}
		if nextB > b {
			frac := float64(b-(b-1)) / float64(nextB-(b-1))
			interp := float64(lastVal) + frac*float64(rawDbm[nextB]-lastVal)
			lastVal = int16(math.Round(interp))
			bins[b] = dbmToRssiLevel6(interp)
		} else {
			bins[b] = dbmToRssiLevel6(float64(lastVal))
		}
	}

	// Filter crossings inside [winStartMs, winEndMs] (keep latest 5 if >5)
	inWin := make([]cxMarkerInfo, 0, len(markers))
	for _, m := range markers {
		if m.offsetMs >= winStartMs && m.offsetMs <= winEndMs {
			inWin = append(inWin, m)
		}
	}
	if len(inWin) > 5 {
		inWin = inWin[len(inWin)-5:]
	}
	firstOrd := 0
	firstValidLap := 1
	if len(inWin) > 0 {
		firstOrd = inWin[0].ordinal
		for _, m := range inWin {
			if !m.scratched && !m.isHS && m.lapNum > 0 {
				firstValidLap = m.lapNum
				break
			}
		}
	}
	pkt[14] = (uint8(firstValidLap&0x0F) << 4) | uint8(firstOrd&0x0F)

	var sub15 uint16
	for mIdx, m := range inWin {
		pos408 := 0
		if spanMs > 0 {
			pos408 = int(((int64(m.offsetMs-winStartMs) * 408) + int64(spanMs)/2) / int64(spanMs))
		}
		if pos408 < 0 {
			pos408 = 0
		} else if pos408 > 408 {
			pos408 = 408
		}
		b := pos408 / 8
		sub := pos408 % 8
		sub15 |= uint16(sub&0x07) << (mIdx * 3)
		peakDbm := m.peakDbm
		if peakDbm == 0 && m.scratched {
			peakDbm = float32(enterDbm + 4)
		} else if peakDbm == 0 {
			peakDbm = float32(enterDbm + 10)
		}
		if pkLvl := dbmToRssiLevel6(float64(peakDbm)); pkLvl > bins[b] {
			bins[b] = pkLvl
		}
		mb := uint8(b + 1)
		if m.scratched {
			mb |= 0x40
		}
		if m.isHS {
			mb |= 0x80
		}
		pkt[9+mIdx] = mb
	}
	if fine {
		pkt[2] |= 0x80
		binary.LittleEndian.PutUint16(pkt[6:8], sub15)
	}

	packRssiBins6(pkt[15:54], bins)
	return pkt
}

type practiceTracePt struct {
	tsUs uint64
	dbm  int16
}

type practiceSessionTraceCache struct {
	eng         *tracker.Engine
	sessionID   string
	updatedAt   string
	crossingCnt int
	lapCnt      int
	startGateID uint8
	liveBucket  int64
	bySlot      map[int][]practiceTracePt
}

type practiceRssiWindowData struct {
	startGateID  uint8
	startTimerID uint8
	enterDbm     float64
	baseUs       uint64
	winStartMs   int64
	winEndMs     int64
	spanMs       int64
	clampedPage  int
	minPage      int
	maxPage      int
	hasAnyData   bool
	trace        []domain.HeatRssiSample
	markers      []practiceCxMarker
}

type practiceCxMarker struct {
	eventID   uint64
	lapID     uint64
	tsUs      uint64
	offsetMs  int64
	peakDbm   float32
	scratched bool
	isHS      bool
	lapNum    int
}

func (s *Server) getCachedPracticeStartGateTraces(
	eng *tracker.Engine,
	sess *domain.PracticeSession,
	startGateID uint8,
) map[int][]practiceTracePt {
	if eng == nil || sess == nil || sess.SessionID == "" {
		return nil
	}
	var liveBucket int64
	if sess.Active && !sess.Paused {
		liveBucket = time.Now().UnixMilli() / 5000
	}
	updAt := sess.UpdatedAt
	cxCnt := len(sess.Crossings)
	lapCnt := len(sess.Laps)

	s.pracTraceMu.Lock()
	if c := s.pracTraceCache; c != nil &&
		c.eng == eng &&
		c.sessionID == sess.SessionID &&
		c.updatedAt == updAt &&
		c.crossingCnt == cxCnt &&
		c.lapCnt == lapCnt &&
		c.startGateID == startGateID &&
		c.liveBucket == liveBucket {
		res := c.bySlot
		s.pracTraceMu.Unlock()
		return res
	}
	s.pracTraceMu.Unlock()

	frames, replayPilots, _ := eng.SessionTraceFramesWindowWithPilots(sess.SessionID, tracker.TraceQueryOptions{
		MaxFrames: tracker.DefaultMaxReplayTraceFrames,
	})
	if len(frames) == 0 {
		return nil
	}
	matchStartGate := startGateID != 0
	if matchStartGate {
		anyGateMatch := false
		for i := range frames {
			tid := frames[i].TimerID
			if tid == 0 || tid == startGateID {
				anyGateMatch = true
				break
			}
		}
		if !anyGateMatch {
			matchStartGate = false
		}
	}

	bySlot := make(map[int][]practiceTracePt, len(replayPilots))
	for i := range frames {
		fr := &frames[i]
		if matchStartGate && fr.TimerID != 0 && fr.TimerID != startGateID {
			continue
		}
		if fr.TimestampUs == 0 {
			continue
		}
		for idx, rp := range replayPilots {
			if idx >= domain.MaxPilotPoolSize || rp.SlotIndex <= 0 {
				continue
			}
			v := fr.RSSI[idx]
			if v == 0 || v <= -126.5 {
				continue
			}
			bySlot[rp.SlotIndex] = append(bySlot[rp.SlotIndex], practiceTracePt{
				tsUs: fr.TimestampUs,
				dbm:  int16(math.Round(float64(v))),
			})
		}
	}

	s.pracTraceMu.Lock()
	s.pracTraceCache = &practiceSessionTraceCache{
		eng:         eng,
		sessionID:   sess.SessionID,
		updatedAt:   updAt,
		crossingCnt: cxCnt,
		lapCnt:      lapCnt,
		startGateID: startGateID,
		liveBucket:  liveBucket,
		bySlot:      bySlot,
	}
	s.pracTraceMu.Unlock()
	return bySlot
}

func (s *Server) buildPracticeRssiWindow(sess *domain.PracticeSession, targetSlot int, winPage int) practiceRssiWindowData {
	eng := s.activeEngine()
	out := practiceRssiWindowData{
		startGateID: 1,
		enterDbm:    -62.0,
		spanMs:      20000,
		minPage:     7,
		maxPage:     7,
		clampedPage: 7,
	}
	for _, p := range radioEnginePilots(eng) {
		if p.SlotIndex == targetSlot && p.EnterThreshold != 0 {
			out.enterDbm = float64(p.EnterThreshold)
			break
		}
	}
	if sess == nil || targetSlot <= 0 {
		return out
	}
	if gates, _, _, err := eng.PracticeTrackSnapshot(sess.SessionID); err == nil {
		for _, g := range gates {
			if g.Role == domain.GateRoleStartFinish && g.GateID > 0 {
				out.startGateID = g.GateID
				out.startTimerID = g.AssignedTimerID
				break
			}
		}
	}

	cxs := make([]domain.GateCrossingEvent, 0, 16)
	for _, cx := range sess.Crossings {
		if cx.SlotIndex == targetSlot && (cx.GateID == 0 || cx.GateID == out.startGateID || cx.IsStartFinish) {
			cxs = append(cxs, cx)
		}
	}
	sort.SliceStable(cxs, func(i, j int) bool {
		return cxs[i].TimestampUs < cxs[j].TimestampUs
	})

	var pLaps []domain.LapRecord
	for _, lp := range sess.Laps {
		if lp.SlotIndex == targetSlot {
			pLaps = append(pLaps, lp)
		}
	}

	bySlot := s.getCachedPracticeStartGateTraces(eng, sess, out.startGateID)
	pts := bySlot[targetSlot]

	var minUs, lastCxUs, sustainedRfMaxUs, anyMaxUs uint64
	noteAny := func(ts uint64) {
		if ts == 0 {
			return
		}
		if minUs == 0 || ts < minUs {
			minUs = ts
		}
		if ts > anyMaxUs {
			anyMaxUs = ts
		}
	}
	noteCx := func(ts uint64) {
		if ts == 0 {
			return
		}
		noteAny(ts)
		if ts > lastCxUs {
			lastCxUs = ts
		}
	}
	for _, cx := range cxs {
		noteCx(cx.TimestampUs)
	}
	for _, flt := range sess.Filtered {
		if flt.SlotIndex != targetSlot || (flt.GateID != 0 && flt.GateID != out.startGateID) {
			continue
		}
		if strings.EqualFold(string(flt.Reason), "SPIKE") || strings.EqualFold(string(flt.Reason), "OUT_OF_ORDER") {
			continue
		}
		noteCx(flt.TimestampUs)
	}
	activityFloorDbm := math.Max(-85.0, math.Min(-72.0, out.enterDbm-22.0))
	var activeRing [12]uint64
	activeCnt := 0
	for i := range pts {
		ts := pts[i].tsUs
		noteAny(ts)
		if float64(pts[i].dbm) >= activityFloorDbm {
			if activeCnt >= len(activeRing) {
				oldest := activeRing[activeCnt%len(activeRing)]
				if ts >= oldest && (ts-oldest) <= 1_000_000 && ts > sustainedRfMaxUs {
					sustainedRfMaxUs = ts
				}
			}
			activeRing[activeCnt%len(activeRing)] = ts
			activeCnt++
		}
	}
	activeMaxUs := lastCxUs
	if sustainedRfMaxUs > activeMaxUs {
		isLiveNow := sess.Active && !sess.Paused && sustainedRfMaxUs+30_000_000 >= anyMaxUs
		if lastCxUs == 0 || sustainedRfMaxUs <= lastCxUs+45_000_000 || isLiveNow {
			activeMaxUs = sustainedRfMaxUs
		}
	}
	maxUs := activeMaxUs
	if maxUs == 0 {
		maxUs = anyMaxUs
	}
	if minUs == 0 || maxUs == 0 {
		out.baseUs = eng.NowUs()
		if out.baseUs > 20_000_000 {
			out.baseUs -= 20_000_000
		}
		out.winStartMs = 0
		out.winEndMs = 20000
		return out
	}
	out.hasAnyData = true
	if minUs > maxUs {
		minUs = maxUs
	}
	if minUs > 2_000_000 {
		out.baseUs = minUs - 2_000_000
	} else {
		out.baseUs = minUs
	}
	endUs := maxUs + 2_000_000
	totalMs := int64(endUs-out.baseUs) / 1000
	if totalMs < 20000 {
		totalMs = 20000
	}

	// Right-anchored 20s windows: page 7 is ALWAYS this pilot's latest 20s of activity,
	// and pages (7-nBack)..6 step backward in 16s strides (4s overlap) through earlier laps.
	const winSpanMs int64 = 20000
	const strideMs int64 = 16000
	nBack := 0
	if totalMs > winSpanMs {
		nBack = int((totalMs - winSpanMs + strideMs - 1) / strideMs)
		if nBack > 7 {
			nBack = 7
		}
	}
	minPg := 7 - nBack
	pg := winPage
	if pg < minPg {
		pg = minPg
	} else if pg > 7 {
		pg = 7
	}
	backSteps := 7 - pg
	wEnd := totalMs - int64(backSteps)*strideMs
	wStart := wEnd - winSpanMs
	if wStart < 0 {
		wStart = 0
		wEnd = winSpanMs
	}
	out.winStartMs = wStart
	out.winEndMs = wEnd
	out.spanMs = winSpanMs
	out.clampedPage = pg
	out.minPage = minPg
	out.maxPage = 7

	for i := range pts {
		pt := &pts[i]
		if pt.tsUs < out.baseUs {
			continue
		}
		offMs := int64(pt.tsUs-out.baseUs) / 1000
		if offMs < wStart-1000 || offMs > wEnd+1000 {
			continue
		}
		out.trace = append(out.trace, domain.HeatRssiSample{
			OffsetMs: int32(offMs),
			Dbm:      pt.dbm,
		})
	}

	usedLap := make(map[uint64]bool, len(pLaps))
	for i, cx := range cxs {
		if cx.TimestampUs < out.baseUs {
			continue
		}
		offMs := int64(cx.TimestampUs-out.baseUs) / 1000
		var matchedLap *domain.LapRecord
		for li := range pLaps {
			lp := &pLaps[li]
			if usedLap[lp.LapID] {
				continue
			}
			var diff uint64
			if lp.CompletedAtUs >= cx.TimestampUs {
				diff = lp.CompletedAtUs - cx.TimestampUs
			} else {
				diff = cx.TimestampUs - lp.CompletedAtUs
			}
			if diff <= 25_000 {
				matchedLap = lp
				usedLap[lp.LapID] = true
				break
			}
		}
		isHS := cx.StartedLap || (matchedLap == nil && cx.InvalidReason == "" && i == 0)
		scratched := cx.InvalidReason != ""
		lapNum := 0
		var lapID uint64
		if matchedLap != nil {
			lapID = matchedLap.LapID
			lapNum = matchedLap.LapNumber
			if matchedLap.Invalidated {
				scratched = true
			}
			isHS = false
		} else if !isHS {
			scratched = true
		}
		out.markers = append(out.markers, practiceCxMarker{
			eventID:   cx.EventID,
			lapID:     lapID,
			tsUs:      cx.TimestampUs,
			offsetMs:  offMs,
			peakDbm:   cx.PeakRSSIDbm,
			scratched: scratched,
			isHS:      isHS,
			lapNum:    lapNum,
		})
	}
	return out
}

func (s *Server) encodePagePracticeMarshalRssi(winPageArg uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRaceMarshalRssi
	pkt[3] = ackSeq

	ck := radioClientKey(uid)
	pm := s.activeEngine().PracticeSnapshot()
	sess := s.radioDirectorPracticeSession(&pm, uid)

	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	targetSlot := s.radioPracReviewSlot[ck]
	if targetSlot <= 0 {
		targetSlot = s.radioPracLapPilot[ck]
	}
	s.radioMu.Unlock()
	if targetSlot <= 0 && sess != nil && len(sess.Pilots) > 0 {
		targetSlot = sess.Pilots[0].SlotIndex
	}

	fine := (winPageArg & 0x08) != 0
	win := s.buildPracticeRssiWindow(sess, targetSlot, int(winPageArg&0x07))

	var flags uint8 = (uint8(win.clampedPage&0x01) << 2)
	if sess != nil && sess.Active && !sess.Paused {
		flags |= 1 << 4
	}
	pkt[4] = dbmToRssiLevel6(win.enterDbm)
	if win.clampedPage > win.minPage {
		pkt[4] |= 0x80
	}
	if win.clampedPage < win.maxPage {
		pkt[4] |= 0x40
	}

	validLaps := 0
	var bestSec, lastSec float64
	if sess != nil && targetSlot > 0 {
		for _, lp := range sess.Laps {
			if lp.SlotIndex != targetSlot || lp.Invalidated || lp.LapTimeSec <= 0 {
				continue
			}
			validLaps++
			lastSec = lp.LapTimeSec
			if bestSec == 0 || lp.LapTimeSec < bestSec {
				bestSec = lp.LapTimeSec
			}
		}
	}
	if validLaps > 127 {
		pkt[5] = 127
	} else {
		pkt[5] = uint8(validLaps)
	}
	dispSec := bestSec
	if dispSec <= 0 {
		dispSec = lastSec
	}
	binary.LittleEndian.PutUint16(pkt[6:8], radioSecToCs(dispSec))
	spanSec := int((win.spanMs + 500) / 1000)
	if spanSec < 1 {
		spanSec = 1
	} else if spanSec > 63 {
		spanSec = 63
	}
	nExtra := win.maxPage - win.minPage
	if nExtra < 0 {
		nExtra = 0
	} else if nExtra > 7 {
		nExtra = 7
	}
	pkt[8] = uint8(spanSec&0x3F) | uint8((nExtra&0x03)<<6)
	if (nExtra & 0x04) != 0 {
		pkt[5] |= 0x80
	}

	var bins [52]uint8
	noiseLvl := dbmToRssiLevel6(-93.0)
	for i := range bins {
		bins[i] = noiseLvl
	}

	inWin := make([]practiceCxMarker, 0, len(win.markers))
	for _, m := range win.markers {
		if m.offsetMs >= win.winStartMs && m.offsetMs <= win.winEndMs {
			inWin = append(inWin, m)
		}
	}
	if len(inWin) > 5 {
		inWin = inWin[len(inWin)-5:]
	}

	crossIDs := make([]uint64, len(inWin))
	for i := range inWin {
		crossIDs[i] = inWin[i].eventID
	}
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	s.radioPracReviewWinPage[ck] = uint8(win.clampedPage)
	s.radioPracReviewWinCrossIDs[ck] = crossIDs
	s.radioMu.Unlock()

	if len(win.trace) == 0 && len(inWin) == 0 && !win.hasAnyData {
		pkt[2] = flags
		packRssiBins6(pkt[15:54], bins)
		return pkt
	}
	flags |= 1 << 3
	pkt[2] = flags

	var rawDbm [52]int16
	var hasBin [52]bool
	carryDbm := int16(-93)
	maxPopBin := -1
	for _, pt := range win.trace {
		offMs := int64(pt.OffsetMs)
		if offMs < win.winStartMs {
			carryDbm = pt.Dbm
			continue
		}
		if offMs > win.winEndMs {
			continue
		}
		b := int(((offMs - win.winStartMs) * 52) / win.spanMs)
		if b < 0 {
			b = 0
		} else if b > 51 {
			b = 51
		}
		if !hasBin[b] || pt.Dbm > rawDbm[b] {
			rawDbm[b] = pt.Dbm
			hasBin[b] = true
		}
		if b > maxPopBin {
			maxPopBin = b
		}
	}
	lastVal := carryDbm
	for b := 0; b <= maxPopBin; b++ {
		if hasBin[b] {
			lastVal = rawDbm[b]
			bins[b] = dbmToRssiLevel6(float64(rawDbm[b]))
			continue
		}
		nextB := -1
		for nb := b + 1; nb <= maxPopBin; nb++ {
			if hasBin[nb] {
				nextB = nb
				break
			}
		}
		if nextB > b {
			frac := 1.0 / float64(nextB-(b-1))
			interp := float64(lastVal) + frac*float64(rawDbm[nextB]-lastVal)
			lastVal = int16(math.Round(interp))
			bins[b] = dbmToRssiLevel6(interp)
		} else {
			bins[b] = dbmToRssiLevel6(float64(lastVal))
		}
	}

	firstValidLap := 1
	for _, m := range inWin {
		if !m.scratched && !m.isHS && m.lapNum > 0 {
			firstValidLap = m.lapNum
			break
		}
	}
	pkt[14] = uint8((firstValidLap & 0x0F) << 4)

	var sub15 uint16
	for mIdx, m := range inWin {
		pos408 := 0
		if win.spanMs > 0 {
			pos408 = int((((m.offsetMs - win.winStartMs) * 408) + win.spanMs/2) / win.spanMs)
		}
		if pos408 < 0 {
			pos408 = 0
		} else if pos408 > 408 {
			pos408 = 408
		}
		b := pos408 / 8
		sub := pos408 % 8
		sub15 |= uint16(sub&0x07) << (mIdx * 3)
		peakDbm := m.peakDbm
		if peakDbm == 0 {
			peakDbm = float32(win.enterDbm + 10)
		}
		if pkLvl := dbmToRssiLevel6(float64(peakDbm)); pkLvl > bins[b] {
			bins[b] = pkLvl
		}
		if len(win.trace) == 0 {
			midLvl := dbmToRssiLevel6(win.enterDbm + 2)
			if b > 0 && midLvl > bins[b-1] {
				bins[b-1] = midLvl
			}
			if b < 51 && midLvl > bins[b+1] {
				bins[b+1] = midLvl
			}
		}
		mb := uint8(b + 1)
		if m.scratched {
			mb |= 0x40
		}
		if m.isHS {
			mb |= 0x80
		}
		pkt[9+mIdx] = mb
	}
	if fine {
		pkt[2] |= 0x80
		binary.LittleEndian.PutUint16(pkt[6:8], sub15)
	}

	packRssiBins6(pkt[15:54], bins)
	return pkt
}

func (s *Server) marshalPracticeWaveformAction(dispatch func(string, string, any) int, cmdErr *radioCmdErrorRecorder, uid string, arg0, arg1 uint8, extra []byte) {
	op := (arg0 >> 4) & 0x0F
	ck := radioClientKey(uid)
	pm := s.activeEngine().PracticeSnapshot()
	sess := s.radioDirectorPracticeSession(&pm, uid)
	if sess == nil {
		cmdErr.set(http.StatusConflict, "NO SESSION", "Select a practice session first")
		return
	}
	pracPath := s.radioDirectorPracticePath(&pm, uid)

	s.radioMu.Lock()
	targetSlot := s.radioPracReviewSlot[ck]
	if targetSlot <= 0 {
		targetSlot = s.radioPracLapPilot[ck]
	}
	winPage := int(s.radioPracReviewWinPage[ck])
	winCrossIDs := append([]uint64(nil), s.radioPracReviewWinCrossIDs[ck]...)
	s.radioMu.Unlock()
	if targetSlot <= 0 && len(sess.Pilots) > 0 {
		targetSlot = sess.Pilots[0].SlotIndex
	}
	if targetSlot <= 0 {
		cmdErr.set(http.StatusConflict, "NO PILOT", "Select a pilot to review first")
		return
	}

	win := s.buildPracticeRssiWindow(sess, targetSlot, winPage)
	resolveMarker := func(ord int) *practiceCxMarker {
		if ord >= 0 && ord < len(winCrossIDs) {
			wantID := winCrossIDs[ord]
			for i := range win.markers {
				if win.markers[i].eventID == wantID {
					return &win.markers[i]
				}
			}
		}
		if ord >= 0 && ord < len(win.markers) {
			return &win.markers[ord]
		}
		return nil
	}

	switch op {
	case 1, 2:
		mk := resolveMarker(int(arg1 & 0x7F))
		if mk == nil {
			cmdErr.set(http.StatusBadRequest, "NO CROSSING", "Select a crossing marker first")
			return
		}
		stepUs := uint64(win.spanMs*1000) / 51
		if stepUs < 250_000 {
			stepUs = 250_000
		}
		newUs := mk.tsUs + stepUs
		if op == 1 {
			if mk.tsUs > stepUs+1000 {
				newUs = mk.tsUs - stepUs
			} else {
				newUs = 1000
			}
		}
		dispatch(http.MethodPatch, fmt.Sprintf("%s/crossings/%d", pracPath, mk.eventID), map[string]any{
			"timestampUs": newUs,
		})

	case 3:
		mk := resolveMarker(int(arg1 & 0x7F))
		if mk == nil {
			cmdErr.set(http.StatusBadRequest, "NO CROSSING", "Select a crossing marker first")
			return
		}
		dispatch(http.MethodDelete, fmt.Sprintf("%s/crossings/%d", pracPath, mk.eventID), nil)

	case 4:
		snapRadius := win.spanMs / 42
		if snapRadius < 300 {
			snapRadius = 300
		}
		bestDbm := int16(-999)
		var targetMs int64
		if len(extra) >= 2 {
			pos408 := int(binary.LittleEndian.Uint16(extra[0:2]))
			if pos408 < 0 {
				pos408 = 0
			} else if pos408 > 408 {
				pos408 = 408
			}
			targetMs = win.winStartMs + (int64(pos408)*win.spanMs+204)/408
			for _, pt := range win.trace {
				d := int64(pt.OffsetMs) - targetMs
				if d < 0 {
					d = -d
				}
				if d <= snapRadius && pt.Dbm > bestDbm {
					bestDbm = pt.Dbm
				}
			}
		} else {
			bin1 := int(arg1)
			if bin1 < 1 {
				bin1 = 1
			} else if bin1 > 52 {
				bin1 = 52
			}
			centerMs := win.winStartMs + (int64(bin1-1)*win.spanMs)/51
			targetMs = centerMs
			for _, pt := range win.trace {
				d := int64(pt.OffsetMs) - centerMs
				if d < 0 {
					d = -d
				}
				if d <= snapRadius && pt.Dbm > bestDbm {
					bestDbm = pt.Dbm
					targetMs = int64(pt.OffsetMs)
				}
			}
		}
		if targetMs < 0 {
			targetMs = 0
		}
		targetUs := win.baseUs + uint64(targetMs)*1000
		if targetUs == 0 {
			targetUs = 1000
		}
		payload := map[string]any{
			"gateId":      win.startGateID,
			"slotIndex":   targetSlot,
			"timestampUs": targetUs,
		}
		if bestDbm > -900 {
			payload["peakRssiDbm"] = float32(bestDbm)
		}
		dispatch(http.MethodPost, pracPath+"/crossings", payload)

	case 5:
		mk := resolveMarker(int(arg1 & 0x7F))
		if mk == nil {
			cmdErr.set(http.StatusBadRequest, "NO CROSSING", "Select a crossing marker first")
			return
		}
		var newMs int64
		if len(extra) >= 3 {
			pos408 := int(binary.LittleEndian.Uint16(extra[1:3]))
			if pos408 < 0 {
				pos408 = 0
			} else if pos408 > 408 {
				pos408 = 408
			}
			newMs = win.winStartMs + (int64(pos408)*win.spanMs+204)/408
		} else {
			bin1 := 26
			if len(extra) > 0 && extra[0] >= 1 && extra[0] <= 52 {
				bin1 = int(extra[0])
			}
			newMs = win.winStartMs + (int64(bin1-1)*win.spanMs)/51
		}
		if newMs < 0 {
			newMs = 0
		}
		newUs := win.baseUs + uint64(newMs)*1000
		if newUs == 0 {
			newUs = 1000
		}
		dispatch(http.MethodPatch, fmt.Sprintf("%s/crossings/%d", pracPath, mk.eventID), map[string]any{
			"timestampUs": newUs,
		})

	case 6:
		mk := resolveMarker(int(arg1 & 0x7F))
		if mk == nil {
			cmdErr.set(http.StatusBadRequest, "NO CROSSING", "Select a crossing marker first")
			return
		}
		if mk.lapID == 0 {
			cmdErr.set(http.StatusConflict, "HOLESHOT", "First crossing has no lap to scratch")
			return
		}
		dispatch(http.MethodPatch, fmt.Sprintf("%s/laps/%d", pracPath, mk.lapID), map[string]any{
			"invalidated": !mk.scratched,
		})
	}
}

func packRssiBins6(dst []byte, bins [52]uint8) {
	for g := 0; g < 13; g++ {
		i := g * 4
		s0 := bins[i] & 0x3F
		s1 := bins[i+1] & 0x3F
		s2 := bins[i+2] & 0x3F
		s3 := bins[i+3] & 0x3F
		off := g * 3
		dst[off] = s0 | ((s1 & 0x03) << 6)
		dst[off+1] = ((s1 >> 2) & 0x0F) | ((s2 & 0x0F) << 4)
		dst[off+2] = ((s2 >> 4) & 0x03) | (s3 << 2)
	}
}

func isDirectorRadioPage(p uint8) bool {
	return p == radioPageRaceDirRun ||
		p == radioPageRaceDirHeats ||
		p == radioPagePracDirLive ||
		p == radioPagePracDirLaps ||
		p == radioPageRaceMarshalRssi ||
		p == radioPageDirSessions
}

// orderedDirectorRaces returns up to 15 race events ordered newest-first, along with the 1-based index
// of the currently selected/active race event (or 0 if none).
func (s *Server) orderedDirectorRaces() ([]domain.RaceTournamentState, int) {
	eng := s.activeEngine()
	ev := eng.EventSnapshot()
	rs := eng.RaceSnapshot()

	activeID := strings.TrimSpace(rs.RaceID)
	if activeID == "" {
		activeID = strings.TrimSpace(ev.ActiveRaceID)
	}

	raw := make([]domain.RaceTournamentState, 0, len(ev.Races)+1)
	foundRS := false
	for _, item := range ev.Races {
		if rs.RaceID != "" && item.RaceID == rs.RaceID {
			raw = append(raw, rs)
			foundRS = true
		} else {
			raw = append(raw, item)
		}
	}
	if !foundRS && (rs.RaceID != "" || rs.Generated || len(rs.Heats) > 0) {
		raw = append(raw, rs)
	}

	ordered := make([]domain.RaceTournamentState, 0, len(raw))
	for i := len(raw) - 1; i >= 0 && len(ordered) < 15; i-- {
		ordered = append(ordered, raw[i])
	}
	selIdx1 := 0
	for i := range ordered {
		if activeID != "" && ordered[i].RaceID == activeID {
			selIdx1 = i + 1
			break
		}
	}
	if selIdx1 == 0 && len(ordered) > 0 && activeID == "" {
		selIdx1 = 1
	}
	return ordered, selIdx1
}

// orderedDirectorPractices returns up to 15 practice sessions ordered newest-first, along with the
// 1-based index of the currently active/selected session (or 0 if none).
func (s *Server) orderedDirectorPractices() ([]domain.PracticeSession, int) {
	pm := s.activeEngine().PracticeSnapshot()
	cur := radioBFFDisplayPractice(&pm)
	curID := ""
	if cur != nil {
		curID = cur.SessionID
	}
	ordered := make([]domain.PracticeSession, 0, len(pm.Sessions))
	for i := len(pm.Sessions) - 1; i >= 0 && len(ordered) < 15; i-- {
		ordered = append(ordered, pm.Sessions[i])
	}
	selIdx1 := 0
	for i := range ordered {
		if curID != "" && ordered[i].SessionID == curID {
			selIdx1 = i + 1
			break
		}
	}
	return ordered, selIdx1
}

// encodePageDirSessions packs Page `0x1C` (`54` bytes) for the Director Setup Wizard:
//   - [0..1]:   'S' (0x53), 0x1C
//   - [2]:      dirFlags: 0x01=isPracticeList, 0x02=serverInRaceMode, 0x04=directorPairedPilot, 0x08=directorHasElrs, 0x10=sessionReady
//   - [3]:      mySlot (0 if Director Only / unpaired)
//   - [4]:      myBandCh ((band<<4)|ch of paired pilot, or 0)
//   - [5]:      start (0-based window offset 0..14)
//   - [6]:      ackSeq
//   - [7]:      totalSessions (0..15)
//   - [8..14]:  myCallsign (7 ASCII bytes)
//   - [15]:     selectedIdx1 (1-based index of active/selected session, or 0)
//   - [16..34], [35..53]: 2 x 19-byte session rows:
//       [+0]:    idx1 (1..15, or 0 if empty)
//       [+1]:    rowFlags: 0x01=selected, 0x02=active/running, 0x04=paused, 0x08=completed, 0x10=generated/ready
//       [+2..3]: metricCount uint16 LE (heat count for Race, valid lap count for Practice)
//       [+4]:    pilotCount uint8
//       [+5..18]: sessionName (14 ASCII bytes)
func (s *Server) encodePageDirSessions(offset uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	return s.encodePageDirSessionsForSession(offset, uid, radioClientKey(uid), ackSeq)
}

func (s *Server) encodePageDirSessionsForSession(offset uint8, uid, sessionKey string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	// Clear any stale profile-search filter for THIS client session whenever it returns to Step 2/3 (0x1C)
	// so re-entering "Find Existing" never shows an empty list, without wiping an active search filter on
	// another device (e.g. physical radio vs. Mobile Link phone) sharing the same ELRS UID!
	ck := sessionKey
	if ck == "" {
		ck = radioClientKey(uid)
	}
	s.radioMu.Lock()
	if s.radioClaimFilter != nil {
		delete(s.radioClaimFilter, ck)
	}
	s.radioMu.Unlock()
	if (offset & 0x80) != 0 {
		return s.encodePageUnifiedEvents(offset, uid, ackSeq)
	}
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageDirSessions
	pkt[6] = ackSeq

	eng := s.activeEngine()
	isPractice := (offset & 0x10) != 0
	reqStart := int(offset & 0x0F)

	var dirFlags uint8
	if isPractice {
		dirFlags |= 0x01
	}
	if eng.OperatingMode() == domain.ModeRace {
		dirFlags |= 0x02
	}

	mySlot := s.resolvePilotSlotByUID(uid)
	if mySlot > 0 {
		dirFlags |= 0x04
		pkt[3] = radioClampU8(mySlot)
		for _, p := range radioEnginePilots(eng) {
			if p.SlotIndex == mySlot {
				radioPutFixedASCII(pkt[8:15], p.Callsign)
				pkt[4] = ((uint8(p.Band) & 0x07) << 4) | (p.Channel & 0x0F)
				if strings.TrimSpace(p.ELRSGogglesUID) != "" || strings.TrimSpace(p.ELRSRadioUID) != "" {
					dirFlags |= 0x08
				}
				break
			}
		}
		if isPractice {
			pm := eng.PracticeSnapshot()
			if sess := radioBFFDisplayPractice(&pm); sess != nil {
				for _, sp := range sess.Pilots {
					if sp.SlotIndex == mySlot {
						pkt[4] = ((uint8(sp.Band) & 0x07) << 4) | (sp.Channel & 0x0F)
						break
					}
				}
			}
		} else {
			rs := eng.RaceSnapshot()
			if h, seat, _ := findPilotNextRaceHeat(&rs, mySlot); h != nil && seat != nil {
				pkt[4] = ((uint8(seat.Band) & 0x07) << 4) | (seat.Channel & 0x0F)
			}
		}
	}

	if !isPractice {
		rs := eng.RaceSnapshot()
		if eng.OperatingMode() == domain.ModeRace && (rs.Generated || len(rs.Heats) > 0) {
			dirFlags |= 0x10
		}
		ordered, selIdx1 := s.orderedDirectorRaces()
		type visRace struct {
			item domain.RaceTournamentState
			idx1 int
		}
		visible := make([]visRace, 0, len(ordered))
		visSelIdx1 := 0
		for i, item := range ordered {
			auth, _ := eng.IsPilotAuthorizedDirector("race", item.RaceID, mySlot, uid)
			if !auth {
				auth, _ = directorAuthState(item.DirectorRadioUID, item.DirectorSlotIndex, uid, mySlot)
			}
			if !auth {
				continue
			}
			idx1 := i + 1
			visible = append(visible, visRace{item: item, idx1: idx1})
			if idx1 == selIdx1 {
				visSelIdx1 = idx1
			}
		}
		total := len(visible)
		start := reqStart
		if total == 0 {
			start = 0
		} else if start >= total {
			start = ((total - 1) / 2) * 2
		}
		pkt[2] = dirFlags
		pkt[5] = uint8(start)
		pkt[7] = uint8(total)
		pkt[15] = uint8(visSelIdx1)

		for r := 0; r < 2; r++ {
			idx := start + r
			if idx >= total {
				break
			}
			entry := visible[idx]
			item := entry.item
			base := 16 + r*19
			idx1 := entry.idx1
			pkt[base] = uint8(idx1)
			var rf uint8
			if idx1 == visSelIdx1 {
				rf |= 0x01
			}
			if item.IsComplete || item.Lifecycle == domain.LifecycleCompleted || item.Lifecycle == domain.LifecycleScrapped {
				rf |= 0x08
			} else if item.EmergencyStopped || item.Lifecycle == domain.LifecyclePaused || isRaceActiveStagePaused(&item) {
				rf |= 0x04
			} else if item.Lifecycle == domain.LifecycleActive {
				rf |= 0x02
			} else {
				for _, h := range item.Heats {
					if h.State == domain.HeatCountdown || h.State == domain.HeatRunning {
						rf |= 0x02
						break
					} else if h.State == domain.HeatPaused {
						rf |= 0x04
						break
					}
				}
			}
			if item.Generated || len(item.Heats) > 0 {
				rf |= 0x10
			}
			rf |= 0x40
			pkt[base+1] = rf
			heatCnt := len(item.Heats)
			if heatCnt > 65535 {
				heatCnt = 65535
			}
			binary.LittleEndian.PutUint16(pkt[base+2:base+4], uint16(heatCnt))
			checkedIn := 0
			for _, ep := range item.Roster {
				if ep.CheckedIn {
					checkedIn++
				}
			}
			if checkedIn == 0 {
				checkedIn = len(item.Roster)
			}
			pkt[base+4] = radioClampU8(checkedIn)
			evName := strings.TrimSpace(item.Config.EventName)
			if evName == "" {
				evName = fmt.Sprintf("Race #%d", idx1)
			}
			radioPutFixedASCII(pkt[base+5:base+19], evName)
		}
		return pkt
	}

	pm := eng.PracticeSnapshot()
	if cur := radioBFFDisplayPractice(&pm); eng.OperatingMode() == domain.ModePractice && cur != nil && cur.Active {
		dirFlags |= 0x10
	}
	ordered, selIdx1 := s.orderedDirectorPractices()
	type visPrac struct {
		item domain.PracticeSession
		idx1 int
	}
	visible := make([]visPrac, 0, len(ordered))
	visSelIdx1 := 0
	for i, item := range ordered {
		auth, _ := eng.IsPilotAuthorizedDirector("practice", item.SessionID, mySlot, uid)
		if !auth {
			auth, _ = directorAuthState(item.DirectorRadioUID, item.DirectorSlotIndex, uid, mySlot)
		}
		if !auth {
			continue
		}
		idx1 := i + 1
		visible = append(visible, visPrac{item: item, idx1: idx1})
		if idx1 == selIdx1 {
			visSelIdx1 = idx1
		}
	}
	total := len(visible)
	start := reqStart
	if total == 0 {
		start = 0
	} else if start >= total {
		start = ((total - 1) / 2) * 2
	}
	pkt[2] = dirFlags
	pkt[5] = uint8(start)
	pkt[7] = uint8(total)
	pkt[15] = uint8(visSelIdx1)

	for r := 0; r < 2; r++ {
		idx := start + r
		if idx >= total {
			break
		}
		entry := visible[idx]
		item := entry.item
		base := 16 + r*19
		idx1 := entry.idx1
		pkt[base] = uint8(idx1)
		var rf uint8
		if idx1 == visSelIdx1 {
			rf |= 0x01
		}
		if item.Active && !item.Paused {
			rf |= 0x02 | 0x10
		} else if item.Paused {
			rf |= 0x04
		} else if len(item.Laps) > 0 {
			rf |= 0x08
		}
		rf |= 0x40
		pkt[base+1] = rf
		validLaps := 0
		for _, lp := range item.Laps {
			if !lp.Invalidated {
				validLaps++
			}
		}
		if validLaps > 65535 {
			validLaps = 65535
		}
		binary.LittleEndian.PutUint16(pkt[base+2:base+4], uint16(validLaps))
		pkt[base+4] = radioClampU8(len(item.Pilots))
		sName := strings.TrimSpace(item.Name)
		if sName == "" {
			sName = fmt.Sprintf("Practice #%d", idx1)
		}
		radioPutFixedASCII(pkt[base+5:base+19], sName)
	}
	return pkt
}

// encodePageUnifiedEvents packs Page `0x1C` when `offset & 0x80` is set: unified Step 2/3 onboarding
// for the single `SlapRF.lua` app. Auto-detects whether the radio's paired pilot is a Director of
// any Race or Practice event:
//   - Director (`flags & 0x01`): paged list (2 rows/frame) of all Races + Practices directed by this pilot.
//   - Pilot (`flags & 0x01 == 0`): row 0 holds the single active Race or Practice on the server (total=1 or 0).
//
// Frame layout (54 bytes):
//   - [0..1]:   'S', 0x1C
//   - [2]:      flags: 0x80=unified, 0x01=isDirector, 0x02=opModeRace, 0x04=uidBound, 0x08=hasElrs, 0x10=hasActiveEvent
//   - [3]:      mySlot (0..255)
//   - [4]:      myCh ((band<<4)|ch)
//   - [5]:      start row index
//   - [6]:      ackSeq
//   - [7]:      total events
//   - [8..15]:  myCallsign (8 ASCII bytes)
//   - [16..34], [35..53]: 2 x 19-byte event rows:
//       [+0]:    idx1 (1-based index into orderedDirectorRaces or orderedDirectorPractices)
//       [+1]:    rowFlags: 0x01=selected, 0x02=active, 0x04=paused, 0x08=completed, 0x10=generated, 0x20=isPractice
//       [+2..3]: metricCount uint16 LE (heat count for Race, valid lap count for Practice)
//       [+4]:    pilotCount uint8
//       [+5..18]: eventName (14 ASCII bytes)
func (s *Server) encodePageUnifiedEvents(offset uint8, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageDirSessions
	pkt[6] = ackSeq

	eng := s.activeEngine()
	reqStart := int(offset & 0x1F)
	opRace := eng.OperatingMode() == domain.ModeRace

	var flags uint8 = 0x80
	if opRace {
		flags |= 0x02
	}
	if s.isRadioAuthEnabled() {
		flags |= 0x20
	}
	if !s.isRadioPilotSelfClaimAllowed(eng) {
		flags |= 0x40
	}

	mySlot := s.resolvePilotSlotByUID(uid)
	var myColor332 uint8
	if mySlot > 0 {
		flags |= 0x04
		pkt[3] = radioClampU8(mySlot)
		for _, p := range radioEnginePilots(eng) {
			if p.SlotIndex == mySlot {
				radioPutFixedASCII(pkt[8:16], p.Callsign)
				pkt[4] = ((uint8(p.Band) & 0x07) << 4) | (p.Channel & 0x0F)
				if strings.TrimSpace(p.ELRSGogglesUID) != "" || strings.TrimSpace(p.ELRSRadioUID) != "" {
					flags |= 0x08
				}
				hx := strings.TrimPrefix(strings.TrimSpace(p.Color), "#")
				if len(hx) == 6 {
					if raw, err := hex.DecodeString(hx); err == nil && len(raw) == 3 {
						myColor332 = (raw[0] & 0xE0) | ((raw[1] >> 3) & 0x1C) | (raw[2] >> 6)
						if myColor332 == 0 {
							myColor332 = 1
						}
					}
				}
				pkt[RadioDirectorFrameLen-1] = myColor332
				break
			}
		}
	} else if b, err := hex.DecodeString(normalizeRadioUIDHex(uid)); err == nil && len(b) == 6 {
		// Unpaired radio: pack its raw 6-byte ELRS UID into unused pkt[8..13] + 0x55 magic at pkt[14]
		// so Step 2 sign-in screen can display the exact UID for troubleshooting.
		copy(pkt[8:14], b)
		pkt[14] = 0x55
	}

	type uRow struct {
		idx1       int
		isPractice bool
		selected   bool
		active     bool
		paused     bool
		done       bool
		generated  bool
		metric     int
		pilots     int
		name       string
	}

	// Collect all events this pilot directs (active/selected first), and detect any active server event for preemption prompts.
	var dirRows []uRow
	anyActiveRaceID := ""
	anyActivePracID := ""
	racesAll, selRaceIdx1 := s.orderedDirectorRaces()
	for _, item := range racesAll {
		done := item.IsComplete || item.Lifecycle == domain.LifecycleCompleted || item.Lifecycle == domain.LifecycleScrapped
		paused := !done && (item.EmergencyStopped || item.Lifecycle == domain.LifecyclePaused || isRaceActiveStagePaused(&item))
		active := !done && !paused && item.Lifecycle == domain.LifecycleActive
		if !done && !paused && !active {
			for _, h := range item.Heats {
				if h.State == domain.HeatCountdown || h.State == domain.HeatRunning {
					active = true
					break
				}
			}
		}
		if active && anyActiveRaceID == "" {
			anyActiveRaceID = item.RaceID
		}
	}
	pracsAll, selPracIdx1 := s.orderedDirectorPractices()
	for _, item := range pracsAll {
		if item.Active && !item.Paused && anyActivePracID == "" {
			anyActivePracID = item.SessionID
		}
	}

	if mySlot > 0 || uid != "" {
		races := racesAll
		for i, item := range races {
			auth, _ := eng.IsPilotAuthorizedDirector("race", item.RaceID, mySlot, uid)
			if !auth {
				auth, _ = directorAuthState(item.DirectorRadioUID, item.DirectorSlotIndex, uid, mySlot)
			}
			if !auth {
				continue
			}
			idx1 := i + 1
			done := item.IsComplete || item.Lifecycle == domain.LifecycleCompleted || item.Lifecycle == domain.LifecycleScrapped
			paused := !done && (item.EmergencyStopped || item.Lifecycle == domain.LifecyclePaused)
			active := !done && !paused && item.Lifecycle == domain.LifecycleActive
			if !done && !paused && !active {
				for _, h := range item.Heats {
					if h.State == domain.HeatCountdown || h.State == domain.HeatRunning {
						active = true
						break
					} else if h.State == domain.HeatPaused {
						paused = true
						break
					}
				}
			}
			checkedIn := 0
			for _, ep := range item.Roster {
				if ep.CheckedIn {
					checkedIn++
				}
			}
			if checkedIn == 0 {
				checkedIn = len(item.Roster)
			}
			evName := strings.TrimSpace(item.Config.EventName)
			if evName == "" {
				evName = fmt.Sprintf("Race #%d", idx1)
			}
			dirRows = append(dirRows, uRow{
				idx1:       idx1,
				isPractice: false,
				selected:   opRace && idx1 == selRaceIdx1,
				active:     active,
				paused:     paused,
				done:       done,
				generated:  item.Generated || len(item.Heats) > 0,
				metric:     len(item.Heats),
				pilots:     checkedIn,
				name:       evName,
			})
		}

		pracs := pracsAll
		for i, item := range pracs {
			auth, _ := eng.IsPilotAuthorizedDirector("practice", item.SessionID, mySlot, uid)
			if !auth {
				auth, _ = directorAuthState(item.DirectorRadioUID, item.DirectorSlotIndex, uid, mySlot)
			}
			if !auth {
				continue
			}
			idx1 := i + 1
			validLaps := 0
			for _, lp := range item.Laps {
				if !lp.Invalidated {
					validLaps++
				}
			}
			sName := strings.TrimSpace(item.Name)
			if sName == "" {
				sName = fmt.Sprintf("Practice #%d", idx1)
			}
			dirRows = append(dirRows, uRow{
				idx1:       idx1,
				isPractice: true,
				selected:   !opRace && idx1 == selPracIdx1,
				active:     item.Active && !item.Paused,
				paused:     item.Paused,
				done:       !item.Active && !item.Paused && len(item.Laps) > 0,
				generated:  item.Active,
				metric:     validLaps,
				pilots:     len(item.Pilots),
				name:       sName,
			})
		}
	}

	writeRow := func(r uRow) {
		base := 16
		pkt[base] = radioClampU8(r.idx1)
		var rf uint8
		if r.selected {
			rf |= 0x01
		}
		if r.active {
			rf |= 0x02
		}
		if r.paused {
			rf |= 0x04
		}
		if r.done {
			rf |= 0x08
		}
		if r.generated {
			rf |= 0x10
		}
		if r.isPractice {
			rf |= 0x20
			curID := ""
			if r.idx1 >= 1 && r.idx1 <= len(pracsAll) {
				curID = pracsAll[r.idx1-1].SessionID
			}
			if anyActiveRaceID != "" || (anyActivePracID != "" && anyActivePracID != curID) {
				rf |= 0x40
			}
		} else {
			curID := ""
			if r.idx1 >= 1 && r.idx1 <= len(racesAll) {
				curID = racesAll[r.idx1-1].RaceID
			}
			if anyActivePracID != "" || (anyActiveRaceID != "" && anyActiveRaceID != curID) {
				rf |= 0x40
			}
		}
		pkt[base+1] = rf
		m := r.metric
		if m > 65535 {
			m = 65535
		}
		binary.LittleEndian.PutUint16(pkt[base+2:base+4], uint16(m))
		pkt[base+4] = radioClampU8(r.pilots)
		radioPutFixedASCII(pkt[base+5:RadioDirectorFrameLen-1], r.name)
		pkt[RadioDirectorFrameLen-1] = myColor332
	}

	if len(dirRows) > 0 {
		// Sort: current operating mode's active/selected event first, then other live/paused, then ready/draft, then done
		sort.SliceStable(dirRows, func(i, j int) bool {
			score := func(r uRow) int {
				sameMode := (r.isPractice != opRace)
				if sameMode && r.selected && r.active {
					return 0
				}
				if sameMode && r.active {
					return 1
				}
				if sameMode && r.selected {
					return 2
				}
				if r.selected && r.active {
					return 3
				}
				if r.active {
					return 4
				}
				if r.selected {
					return 5
				}
				if r.paused {
					return 6
				}
				if !r.done {
					return 7
				}
				return 8
			}
			return score(dirRows[i]) < score(dirRows[j])
		})
		flags |= 0x01 // isDirector
		if anyActiveRaceID != "" || anyActivePracID != "" {
			flags |= 0x10 // hasActiveEvent
		}
		total := len(dirRows)
		start := reqStart
		if start >= total {
			start = total - 1
		}
		pkt[2] = flags
		pkt[5] = uint8(start)
		pkt[7] = radioClampU8(total)
		writeRow(dirRows[start])
		return pkt
	}

	// Pilot mode: return the single actively running event on the server (Race or Practice).
	// Paused, unstarted, stopped, or completed events are NOT joinable by pilots — pilots wait
	// on "No active event" until a Director starts or resumes an event.
	var activeRow *uRow
	var liveRace *domain.RaceTournamentState
	if anyActiveRaceID != "" {
		for i := range racesAll {
			if racesAll[i].RaceID == anyActiveRaceID {
				liveRace = &racesAll[i]
				break
			}
		}
		if liveRace == nil {
			snap := eng.RaceSnapshot()
			if snap.RaceID == anyActiveRaceID {
				liveRace = &snap
			}
		}
	}
	var livePrac *domain.PracticeSession
	if anyActivePracID != "" {
		for i := range pracsAll {
			if pracsAll[i].SessionID == anyActivePracID {
				livePrac = &pracsAll[i]
				break
			}
		}
		if livePrac == nil {
			pm := eng.PracticeSnapshot()
			for i := range pm.Sessions {
				if pm.Sessions[i].SessionID == anyActivePracID {
					livePrac = &pm.Sessions[i]
					break
				}
			}
		}
	}

	var raceRowPtr, pracRowPtr *uRow
	if liveRace != nil {
		checkedIn := 0
		for _, ep := range liveRace.Roster {
			if ep.CheckedIn {
				checkedIn++
			}
		}
		if checkedIn == 0 {
			checkedIn = len(liveRace.Roster)
		}
		nm := strings.TrimSpace(liveRace.Config.EventName)
		if nm == "" {
			nm = "Race Event"
		}
		r := uRow{
			idx1:       1,
			isPractice: false,
			selected:   true,
			active:     true,
			paused:     false,
			done:       false,
			generated:  liveRace.Generated || len(liveRace.Heats) > 0,
			metric:     len(liveRace.Heats),
			pilots:     checkedIn,
			name:       nm,
		}
		raceRowPtr = &r
	}
	if livePrac != nil {
		validLaps := 0
		for _, lp := range livePrac.Laps {
			if !lp.Invalidated {
				validLaps++
			}
		}
		nm := strings.TrimSpace(livePrac.Name)
		if nm == "" {
			nm = "Practice"
		}
		p := uRow{
			idx1:       1,
			isPractice: true,
			selected:   true,
			active:     true,
			paused:     false,
			done:       false,
			generated:  true,
			metric:     validLaps,
			pilots:     len(livePrac.Pilots),
			name:       nm,
		}
		pracRowPtr = &p
	}

	if raceRowPtr != nil && pracRowPtr == nil {
		activeRow = raceRowPtr
		flags |= 0x02 // opModeRace matches the live race
	} else if pracRowPtr != nil && raceRowPtr == nil {
		activeRow = pracRowPtr
		flags &^= 0x02 // opModeRace=false matches the live practice
	} else if raceRowPtr != nil && pracRowPtr != nil {
		if opRace {
			activeRow = raceRowPtr
			flags |= 0x02
		} else {
			activeRow = pracRowPtr
			flags &^= 0x02
		}
	}

	if activeRow != nil {
		flags |= 0x10 // hasActiveEvent
		pkt[2] = flags
		pkt[5] = 0
		pkt[7] = 1
		writeRow(*activeRow)
	} else {
		pkt[2] = flags
		pkt[5] = 0
		pkt[7] = 0
	}
	return pkt
}

// encodePageLiveSignals packs Page `0x1F` (`54` bytes) for the Start/Finish gate's live 10 Hz RSSI chart:
//   - [0..1]:   'S' (0x53), 0x1F
//   - [2]:      ackSeq
//   - [3]:      flags: bits0..2=pilotCount(0..4), bit3=gateOnline, bit4=isSolo, bits5..6=soloIdx(0..3), bit7=isRace
//   - [4]:      gateTimerID (0=none mapped, 1..15=T1..T15)
//   - [5..6]:   seq (uint16 LE, monotonic 10 Hz bucket counter for zero-gap ring stitching)
//   - [7]:      enterLvl (0..63 -> -98..-35 dBm)
//   - [8]:      exitLvl  (0..63 -> -98..-35 dBm)
//   - [9]:      sampleCountPerPilot (0..12 in All mode, 0..48 in Solo mode)
//   - [10..17]: 4 x 2-byte pilot descriptors: [slotIndex, (above<<7)|(band<<4)|ch]
//   - [18..50]: 33 bytes = 44 x 6-bit RSSI samples (11 x 3-byte groups):
//       - All mode:  4 pilots x 11 samples (p0[0..10], p1[11..21], p2[22..32], p3[33..43])
//       - Solo mode: 1 pilot  x 44 samples (p[0..43])
//   - [51..52]: crossing markers:
//       - All mode:  4 x 4-bit nibbles (1..11 = 1-based crossing sample index in pilot's 11-sample slice, 0 = none)
//       - Solo mode: [51]=latest crossing (1..44, 0=none), [52]=2nd latest crossing (1..44, 0=none)
func (s *Server) encodePageLiveSignals(isRace bool, soloIdx int, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageLiveSignals
	pkt[2] = ackSeq

	eng := s.activeEngine()
	snap := eng.LiveStartGateSignals(isRace, soloIdx)

	totalPilots := len(snap.Pilots)
	if totalPilots > 8 {
		totalPilots = 8
	}
	pCount := totalPilots
	if !snap.IsSolo && pCount > 4 {
		pCount = 4
	}
	var flags uint8 = uint8(pCount & 0x07)
	if snap.GateOnline {
		flags |= 0x08
	}
	var gtHi uint8
	if snap.IsSolo {
		flags |= 0x10
		flags |= uint8(snap.SoloIdx&0x03) << 5
		if snap.SoloIdx >= 4 {
			gtHi |= 0x40
		}
		if totalPilots >= 8 {
			gtHi |= 0x80
		}
	}
	if isRace {
		flags |= 0x80
	}
	pkt[3] = flags
	pkt[4] = (snap.TimerID & 0x0F) | ((snap.ScaleMode & 0x03) << 4) | gtHi
	binary.LittleEndian.PutUint16(pkt[5:7], snap.Seq)

	valToLevel6 := func(v float32) uint8 {
		switch snap.ScaleMode {
		case tracker.SignalScaleNode255:
			lvl := int(math.Round(float64(v) / 4.0))
			if lvl < 0 {
				lvl = 0
			} else if lvl > 63 {
				lvl = 63
			}
			return uint8(lvl)
		case tracker.SignalScaleLapRF:
			lvl := int(math.Round(float64(v) / 50.0))
			if lvl < 0 {
				lvl = 0
			} else if lvl > 63 {
				lvl = 63
			}
			return uint8(lvl)
		default:
			return dbmToRssiLevel6(float64(v))
		}
	}

	pkt[7] = valToLevel6(snap.EnterDbm)
	pkt[8] = valToLevel6(snap.ExitDbm)
	pkt[9] = uint8(snap.SampleCount)

	var customMask uint8
	for i := 0; i < totalPilots; i++ {
		if snap.Pilots[i].Custom {
			customMask |= 1 << i
		}
	}
	metaBase := 0
	if snap.IsSolo && snap.SoloIdx >= 4 {
		metaBase = 4
	}
	for w := 0; w < 4 && metaBase+w < totalPilots; w++ {
		p := snap.Pilots[metaBase+w]
		pkt[10+w*2] = uint8(p.SlotIndex & 0xFF)
		bc := (uint8(p.Band&0x07) << 4) | uint8(p.Channel&0x0F)
		if p.Above {
			bc |= 0x80
		}
		pkt[11+w*2] = bc
	}
	pkt[53] = customMask

	var raw [44]uint8
	noiseLvl := valToLevel6(-93.0)
	if snap.ScaleMode == tracker.SignalScaleNode255 {
		noiseLvl = valToLevel6(30.0)
	} else if snap.ScaleMode == tracker.SignalScaleLapRF {
		noiseLvl = valToLevel6(100.0)
	}
	for i := range raw {
		raw[i] = noiseLvl
	}
	if snap.IsSolo {
		if snap.SoloIdx >= 0 && snap.SoloIdx < totalPilots {
			smps := snap.Pilots[snap.SoloIdx].Samples
			cxs := snap.Pilots[snap.SoloIdx].Crossings
			for k := 0; k < len(smps) && k < 44; k++ {
				raw[k] = valToLevel6(smps[k])
			}
			var cx1, cx2 uint8
			for k := len(cxs) - 1; k >= 0; k-- {
				if k < 44 && cxs[k] {
					if cx1 == 0 {
						cx1 = uint8(k + 1)
					} else if cx2 == 0 {
						cx2 = uint8(k + 1)
						break
					}
				}
			}
			pkt[51] = cx1
			pkt[52] = cx2
		}
	} else {
		var cxIdx [4]uint8
		for i := 0; i < pCount; i++ {
			smps := snap.Pilots[i].Samples
			cxs := snap.Pilots[i].Crossings
			base := i * 11
			for k := 0; k < len(smps) && k < 11; k++ {
				raw[base+k] = valToLevel6(smps[k])
				if k < len(cxs) && cxs[k] {
					cxIdx[i] = uint8(k + 1)
				}
			}
		}
		pkt[51] = (cxIdx[0] & 0x0F) | ((cxIdx[1] & 0x0F) << 4)
		pkt[52] = (cxIdx[2] & 0x0F) | ((cxIdx[3] & 0x0F) << 4)
	}

	for g := 0; g < 11; g++ {
		b0 := raw[g*4+0] & 0x3F
		b1 := raw[g*4+1] & 0x3F
		b2 := raw[g*4+2] & 0x3F
		b3 := raw[g*4+3] & 0x3F
		dst := 18 + g*3
		pkt[dst+0] = b0 | ((b1 & 0x03) << 6)
		pkt[dst+1] = (b1 >> 2) | ((b2 & 0x0F) << 4)
		pkt[dst+2] = (b2 >> 4) | (b3 << 2)
	}
	return pkt
}

func (s *Server) encodePageRaceDirRoster(start int, wide bool, uid string, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageRaceDirHeats
	pkt[6] = ackSeq

	eng := s.activeEngine()
	rs := s.radioDirectorRaceSnapshot(uid)
	ck := uid
	if ck == "" {
		ck = "_default"
	}
	s.radioMu.Lock()
	s.ensureRadioMapsLocked()
	filterQ := strings.ToLower(strings.TrimSpace(s.radioRaceRosterFilter[ck]))
	scope := s.radioRaceRosterScope[ck]
	s.radioMu.Unlock()

	type raceRosterRow struct {
		slot     int
		callsign string
		band     uint8
		channel  uint8
		attCode  uint8
	}
	curStage := rs.ActiveStageIndex
	if curStage <= 0 {
		curStage = 1
	}
	seatedInStage := make(map[int]bool, len(rs.Roster))
	hasCountedHeat := make(map[int]bool, len(rs.Roster))
	for _, h := range rs.Heats {
		inCurStage := (h.StageIndex == curStage) || (curStage == 1 && h.StageIndex == 0)
		if inCurStage {
			for _, seat := range h.Seats {
				if seat.PilotSlotIndex > 0 && seat.Status != domain.PilotHeatDNS {
					seatedInStage[seat.PilotSlotIndex] = true
				}
			}
		}
		if h.State == "" || h.State == domain.HeatWaiting || h.State == domain.HeatReady || h.State == domain.HeatStaged || h.State == domain.HeatAborted || h.Note == "Auto-advance (bye)" {
			continue
		}
		for _, seat := range h.Seats {
			if seat.PilotSlotIndex > 0 && seat.Status != domain.PilotHeatDNS {
				hasCountedHeat[seat.PilotSlotIndex] = true
			}
		}
	}
	checkedInCnt := 0
	inRows := make([]raceRosterRow, 0, len(rs.Roster))
	outRows := make([]raceRosterRow, 0, len(rs.Roster)+8)
	seen := make(map[int]bool, len(rs.Roster))
	for _, ep := range rs.Roster {
		seen[ep.SlotIndex] = true
		if ep.CheckedIn {
			checkedInCnt++
		}
		if filterQ != "" && !strings.Contains(strings.ToLower(ep.Callsign), filterQ) {
			continue
		}
		isActive := ep.CheckedIn && (ep.Attendance == "" || ep.Attendance == domain.AttendanceActive)
		isSeated := seatedInStage[ep.SlotIndex]
		switch scope {
		case 1:
			if !ep.CheckedIn {
				continue
			}
		case 2:
			if !isActive || isSeated {
				continue
			}
		case 3:
			if isActive {
				continue
			}
		}
		if ep.CheckedIn {
			var att uint8 = 1
			switch ep.Attendance {
			case domain.AttendanceAway:
				att = 2
			case domain.AttendanceDNC:
				att = 3
			case domain.AttendanceDQ:
				att = 4
			case domain.AttendanceForfeit:
				att = 5
			}
			if hasCountedHeat[ep.SlotIndex] {
				att |= 0x80
			}
			if isSeated {
				att |= 0x40
			}
			inRows = append(inRows, raceRosterRow{
				slot:     ep.SlotIndex,
				callsign: ep.Callsign,
				band:     uint8(ep.PreferredBand),
				channel:  ep.PreferredChannel,
				attCode:  att,
			})
		} else {
			outRows = append(outRows, raceRosterRow{
				slot:     ep.SlotIndex,
				callsign: ep.Callsign,
				attCode:  0,
			})
		}
	}
	if scope == 0 || scope == 3 {
		for _, dp := range radioEnginePilots(eng) {
			if seen[dp.SlotIndex] {
				continue
			}
			if filterQ != "" && !strings.Contains(strings.ToLower(dp.Callsign), filterQ) {
				continue
			}
			outRows = append(outRows, raceRosterRow{
				slot:     dp.SlotIndex,
				callsign: dp.Callsign,
				attCode:  0,
			})
		}
	}
	roster := append(inRows, outRows...)
	if scope == 0 {
		sort.SliceStable(roster, func(i, j int) bool {
			return roster[i].slot < roster[j].slot
		})
	}
	if start < 0 || start >= len(roster) {
		start = 0
	}
	var flags uint8 = 0x40
	if rs.Lifecycle == domain.LifecycleActive {
		flags |= 0x01
	}
	if isRaceOpenQualifier(&rs) {
		flags |= 0x02
	}
	if wide {
		flags |= 0x08
	}
	pkt[2] = flags
	pkt[3] = 0x80 | (radioClampU8(start) & 0x7F)
	pkt[4] = radioClampU8(checkedInCnt)
	pkt[5] = radioClampU8(len(roster))
	if wide {
		for row := 0; row < 2 && (start+row) < len(roster); row++ {
			r := roster[start+row]
			base := 8 + row*22
			radioPutFixedASCII(pkt[base:base+16], r.callsign)
			var bc uint8
			if r.attCode > 0 && r.channel > 0 {
				bc = ((r.band & 0x07) << 4) | (r.channel & 0x0F)
			}
			pkt[base+16] = bc
			pkt[base+17] = radioClampU8(r.slot)
			pkt[base+18] = r.attCode
		}
		return pkt
	}
	for row := 0; row < 4 && (start+row) < len(roster); row++ {
		r := roster[start+row]
		base := 8 + row*11
		radioPutFixedASCII(pkt[base:base+6], r.callsign)
		var bc uint8
		if r.attCode > 0 && r.channel > 0 {
			bc = ((r.band & 0x07) << 4) | (r.channel & 0x0F)
		}
		pkt[base+6] = bc
		pkt[base+7] = radioClampU8(r.slot)
		pkt[base+8] = r.attCode
	}
	return pkt
}

func (s *Server) encodePageLiveSpectrum(isRace bool, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageLiveSignals
	pkt[2] = ackSeq

	eng := s.activeEngine()
	snap := eng.LiveStartGateSignals(isRace, -2)
	pCount := len(snap.Pilots)
	if pCount > 8 {
		pCount = 8
	}
	flags := uint8(pCount&0x0F) | 0x20 // 0x20 marks 3-sample 10 Hz burst (s0, s1, curLvl) + seq8 in pkt[50..53]
	if snap.GateOnline {
		flags |= 0x10
	}
	if isRace {
		flags |= 0x80
	}
	pkt[3] = flags
	pkt[4] = (snap.TimerID & 0x0F) | ((snap.ScaleMode & 0x03) << 4)

	valToLevel6 := func(v float32) uint8 {
		switch snap.ScaleMode {
		case tracker.SignalScaleNode255:
			lvl := int(math.Round(float64(v) / 4.0))
			if lvl < 0 {
				return 0
			} else if lvl > 63 {
				return 63
			}
			return uint8(lvl)
		case tracker.SignalScaleLapRF:
			lvl := int(math.Round(float64(v) / 50.0))
			if lvl < 0 {
				return 0
			} else if lvl > 63 {
				return 63
			}
			return uint8(lvl)
		default:
			return dbmToRssiLevel6(float64(v))
		}
	}

	noiseLvl := valToLevel6(-93.0)
	if snap.ScaleMode == tracker.SignalScaleNode255 {
		noiseLvl = valToLevel6(30.0)
	} else if snap.ScaleMode == tracker.SignalScaleLapRF {
		noiseLvl = valToLevel6(100.0)
	}
	pkt[5] = valToLevel6(snap.EnterDbm)
	pkt[6] = valToLevel6(snap.ExitDbm)
	pkt[9] = 0xFE

	var customMask, crossMask uint8
	var hi24 uint32
	for i := 0; i < pCount; i++ {
		p := snap.Pilots[i]
		if p.Custom {
			customMask |= 1 << i
		}
		curLvl := noiseLvl
		s0Lvl := noiseLvl
		s1Lvl := noiseLvl
		peakLvl := noiseLvl
		if n := len(p.Samples); n > 0 {
			curLvl = valToLevel6(p.Samples[n-1])
			s0Lvl, s1Lvl, peakLvl = curLvl, curLvl, curLvl
			if n >= 2 {
				s1Lvl = valToLevel6(p.Samples[n-2])
			}
			if n >= 3 {
				if lv := valToLevel6(p.Samples[n-3]); lv > s1Lvl {
					s1Lvl = lv
				}
				s0Lvl = valToLevel6(p.Samples[n-3])
			}
			if n >= 4 {
				s0Lvl = valToLevel6(p.Samples[n-4])
			}
			for k := 0; k < n; k++ {
				if lv := valToLevel6(p.Samples[k]); lv > peakLvl {
					peakLvl = lv
				}
			}
		}
		if nc := len(p.Crossings); nc > 0 {
			startC := nc - 10
			if startC < 0 {
				startC = 0
			}
			for k := startC; k < nc; k++ {
				if p.Crossings[k] {
					crossMask |= 1 << i
					break
				}
			}
		}
		base := 10 + i*5
		pkt[base] = radioClampU8(p.SlotIndex)
		bc := (uint8(p.Band&0x07) << 4) | uint8(p.Channel&0x0F)
		if p.Above {
			bc |= 0x80
		}
		s1q := (s1Lvl >> 1) & 0x1F
		pkt[base+1] = bc
		pkt[base+2] = curLvl
		pkt[base+3] = peakLvl
		pkt[base+4] = (s0Lvl & 0x3F) | ((s1q & 0x03) << 6)
		hi24 |= uint32((s1q>>2)&0x07) << uint(i*3)
	}
	pkt[7] = customMask
	pkt[8] = crossMask
	pkt[50] = uint8(snap.Seq & 0xFF)
	pkt[51] = uint8(hi24 & 0xFF)
	pkt[52] = uint8((hi24 >> 8) & 0xFF)
	pkt[53] = uint8((hi24 >> 16) & 0xFF)
	return pkt
}

func (s *Server) encodePageLiveSignalsNames(isRace bool, startIdx int, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageLiveSignals
	pkt[2] = ackSeq
	pkt[9] = 0xFD // Companion sub-page: active Start-gate pilot callsigns (4 x [slot 1B, callsign 10B])

	eng := s.activeEngine()
	snap := eng.LiveStartGateSignals(isRace, -1)
	total := len(snap.Pilots)
	if total > 8 {
		total = 8
	}
	if startIdx < 0 || startIdx >= total {
		startIdx = 0
	}
	cnt := total - startIdx
	if cnt > 4 {
		cnt = 4
	}
	pkt[3] = uint8(cnt & 0x07)
	pkt[8] = uint8(startIdx)
	nameBySlot := make(map[int]string, 16)
	for _, dp := range radioEnginePilots(eng) {
		if dp.Callsign != "" {
			nameBySlot[dp.SlotIndex] = dp.Callsign
		}
	}
	if isRace {
		rs := eng.RaceSnapshot()
		for _, rp := range rs.Roster {
			if rp.Callsign != "" {
				nameBySlot[rp.SlotIndex] = rp.Callsign
			}
		}
	} else {
		pm := eng.PracticeSnapshot()
		if sess := radioBFFDisplayPractice(&pm); sess != nil {
			for _, pp := range sess.Pilots {
				if pp.Callsign != "" {
					nameBySlot[pp.SlotIndex] = pp.Callsign
				}
			}
		}
	}
	for i := 0; i < cnt; i++ {
		sl := snap.Pilots[startIdx+i].SlotIndex
		base := 10 + i*11
		pkt[base] = radioClampU8(sl)
		radioPutFixedASCII(pkt[base+1:base+11], nameBySlot[sl])
	}
	return pkt
}
