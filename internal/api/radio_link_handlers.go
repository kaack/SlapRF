package api

import (
	"fmt"
	"net"
	"net/http"
	"strings"

	"slaprf/internal/domain"
	"slaprf/internal/tracker"
)

const radioPageAdminNotice uint8 = 0x20

// encodePageAdminNotice packs Page `0x20` (`54` bytes): per-handset admin notice
// (`1 = BUZZ`, `2 = PRIORITY_MODAL`, `3 = FORCE_LOGOUT`).
// Note: when transported over CRSF (`dest=0xEA, orig=0xCE, subId=0x53`), Lua receives
// `d[1]=0xEA, d[2]=0xCE, d[3]=0x53 ('S'), d[4]=0x20 (pkt[1])`, so `pkt[k]` lands at `d[k+3]`:
//   - pkt[0..1] (d[3..4]):  'S', 0x20
//   - pkt[2]    (d[5]):     noticeSeq (1..250)
//   - pkt[3]    (d[6]):     kind (1=buzz, 2=modal, 3=logout)
//   - pkt[4]    (d[7]):     flags (0x01=urgent, 0x02=broadcast)
//   - pkt[5]    (d[8]):     ackSeq
//   - pkt[6..17]  (d[9..20]):  title (12 ASCII bytes)
//   - pkt[18..53] (d[21..56]): message (36 ASCII bytes)
func encodePageAdminNotice(n *domain.RadioAdminNotice, ackSeq uint8) [RadioDirectorFrameLen]byte {
	var pkt [RadioDirectorFrameLen]byte
	pkt[0] = radioBFFMagic0
	pkt[1] = radioPageAdminNotice
	if n == nil {
		return pkt
	}
	pkt[2] = n.Seq
	pkt[3] = n.Kind
	pkt[4] = n.Flags
	pkt[5] = ackSeq
	radioPutFixedASCII(pkt[6:18], n.Title)
	radioPutFixedASCII(pkt[18:54], n.Message)
	return pkt
}

func extractRadioRemoteIP(r *http.Request) string {
	if r == nil {
		return ""
	}
	if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
		first := strings.TrimSpace(strings.Split(xff, ",")[0])
		if first != "" {
			return first
		}
	}
	host, _, err := net.SplitHostPort(strings.TrimSpace(r.RemoteAddr))
	if err == nil && host != "" {
		return host
	}
	return strings.TrimSpace(r.RemoteAddr)
}

func describeRadioScreen(eng *tracker.Engine, page, off uint8, mySlot int) (screen string, loggedIn bool) {
	switch page {
	case radioPagePilotClaimUID:
		return "Step 2 · Sign in", false
	case radioPageDirSessions:
		if mySlot <= 0 {
			return "Step 2 · Sign in", false
		}
		return "Step 3 · Select event", false
	case radioPageRacePilotMain:
		rs := eng.RaceSnapshot()
		if h, _, away := findPilotNextRaceHeat(&rs, mySlot); h != nil && away == 0 {
			lbl := strings.TrimSpace(h.ShortLabel)
			if lbl == "" {
				lbl = h.ID
			}
			return "My Race · " + lbl, true
		}
		return "My Race", true
	case radioPageRacePilotBoard:
		return "Race · Schedule", true
	case radioPageRacePilotStats, radioPageStandingsNames:
		return "Race · Standings", true
	case radioPagePracPilotMain:
		if (off & 0x0F) == 4 || (off & 0x0F) == 5 {
			return "My Practice", true
		}
		if (off & 0x0F) == 1 || (off & 0x80) != 0 {
			return "Practice · Home", true
		}
		return "Practice · Channels", true
	case radioPagePracPilotHist:
		return "Practice · Laps", true
	case radioPageRaceDirRun, radioPageRaceDirHeatFull:
		rs := eng.RaceSnapshot()
		if strings.TrimSpace(rs.ActiveHeatID) != "" {
			return "Director · Run (" + rs.ActiveHeatID + ")", true
		}
		return "Director · Run", true
	case radioPageRaceDirHeats:
		return "Director · Schedule", true
	case radioPageRaceMarshalRssi:
		return "Director · Review RSSI", true
	case radioPagePracDirLive:
		return "Director · Practice", true
	case radioPagePracDirLaps:
		return "Director · Practice Laps", true
	case radioPageLiveSignals:
		return "Director · Signals", true
	default:
		return "Connected", mySlot > 0
	}
}

func (s *Server) isSimPilotCurrentlyArmed(mySlot int) bool {
	if mySlot <= 0 || s.simulator == nil || !s.simulator.IsRunning() {
		return false
	}
	eng := s.activeEngine()
	pm := eng.PracticeSnapshot()
	sess := radioBFFDisplayPractice(&pm)
	pracLive := sess != nil && sess.Active && !sess.Paused
	if pracLive {
		return s.isSimPracticePilotAirborne(mySlot, true)
	}
	rs := eng.RaceSnapshot()
	if rs.Lifecycle == domain.LifecycleActive {
		return s.isSimRacePilotArmed(&rs, mySlot)
	}
	return false
}

func (s *Server) recordRadioPollAndPopNotice(r *http.Request, uid string, page, rawOff uint8, isPoll bool) *domain.RadioAdminNotice {
	normUID := normalizeRadioUIDHex(uid)
	if normUID == "" {
		return nil
	}
	cid, isFly := normalizeRadioClientID(r)
	eng := s.activeEngine()
	remoteIP := extractRadioRemoteIP(r)
	var mdnsHost string
	if r != nil {
		mdnsHost = strings.TrimSpace(r.Header.Get("X-SlapRF-Host"))
	}
	mySlot := s.resolvePilotSlotByUID(normUID)
	screen, loggedIn := describeRadioScreen(eng, page, rawOff, mySlot)
	if isFly {
		currentlyArmed := mySlot > 0 && eng.IsPilotRadioArmed(mySlot)
		eng.RecordRadioCompanionPoll(normUID, mySlot, page, screen, remoteIP, loggedIn)
		return eng.PopDeliverableCompanionNotice(normUID, currentlyArmed)
	}
	isPilotFlightPage := page >= radioPagePracPilotMain && page <= radioPageRacePilotStats
	isInEventPage := page != radioPagePilotClaimUID && page != radioPageDirSessions
	armed := (isPoll && isPilotFlightPage && (rawOff&radioArmedOffBit) != 0) || (isInEventPage && s.isSimPilotCurrentlyArmed(mySlot))
	if isPassiveArmPollClientID(cid) && mySlot > 0 {
		armed = eng.IsPilotRadioArmed(mySlot)
	}
	eng.RecordRadioHandsetPollHost(normUID, mySlot, page, screen, remoteIP, mdnsHost, armed, loggedIn)
	return eng.PopDeliverableRadioNotice(normUID, remoteIP, armed)
}

// --- REST Handlers (`/v1/radio-link/*`) ---

// handleGetRadioLink serves `GET /v1/radio-link` and `GET /v1/radio-link/sessions`.
func (s *Server) handleGetRadioLink(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, s.activeEngine().RadioLinkSnapshot())
}

// handleGetRadioLinkConfig serves `GET /v1/radio-link/config`.
func (s *Server) handleGetRadioLinkConfig(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, s.activeEngine().RadioLinkSnapshot())
}

// handlePatchRadioLinkConfig serves `PATCH /v1/radio-link/config`.
func (s *Server) handlePatchRadioLinkConfig(w http.ResponseWriter, r *http.Request) {
	var patch tracker.RadioLinkConfigPatch
	if err := decodeJSONBody(r, &patch); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	snap := s.activeEngine().UpdateRadioLinkConfig(patch)
	if s.hooks.OnMutation != nil {
		s.hooks.OnMutation()
	}
	writeJSON(w, http.StatusOK, snap)
}

// handlePutRadioLinkRoles serves `PUT /v1/radio-link/roles`.
func (s *Server) handlePutRadioLinkRoles(w http.ResponseWriter, r *http.Request) {
	var body struct {
		GlobalDirectorSlots []int            `json:"globalDirectorSlots"`
		EventDirectors      map[string][]int `json:"eventDirectors"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	snap := s.activeEngine().UpdateRadioLinkRoles(body.GlobalDirectorSlots, body.EventDirectors)
	if s.hooks.OnMutation != nil {
		s.hooks.OnMutation()
	}
	writeJSON(w, http.StatusOK, snap)
}

// handlePostRadioLinkSessionAction serves `POST /v1/radio-link/sessions/{target}:{buzz|message|unpair|logout}`.
func (s *Server) handlePostRadioLinkSessionAction(w http.ResponseWriter, r *http.Request) {
	seg := strings.TrimSpace(r.PathValue("target"))
	sepIdx := strings.LastIndexByte(seg, ':')
	if sepIdx <= 0 || sepIdx == len(seg)-1 {
		writeErrorJSON(w, http.StatusNotFound, "missing custom action verb on radio session target")
		return
	}
	rawTarget, verb := strings.TrimSpace(seg[:sepIdx]), strings.TrimSpace(seg[sepIdx+1:])
	var body struct {
		Title   string `json:"title,omitempty"`
		Message string `json:"message,omitempty"`
		Urgent  bool   `json:"urgent,omitempty"`
	}
	if err := decodeOptionalJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}

	if verb == "unpair" || verb == "logout" {
		unpaired, clearedUIDs, snap, err := s.activeEngine().UnpairRadioHandset(rawTarget, body.Title, body.Message)
		if err != nil {
			writeErrorJSON(w, http.StatusConflict, err.Error())
			return
		}
		if len(clearedUIDs) > 0 {
			s.radioMu.Lock()
			s.ensureRadioMapsLocked()
			for _, u := range clearedUIDs {
				wsKey := s.radioWorkspaceUIDKey(u)
				delete(s.radioUidToSlot, u)
				delete(s.radioUidToSlot, wsKey)
				delete(s.radioClaimFilter, u)
				delete(s.radioClaimFilter, wsKey)
				delete(s.radioPilotAppByID, u)
				delete(s.radioPilotAppByID, wsKey)
			}
			s.radioMu.Unlock()
		}
		if s.hooks.OnChannelsUpdated != nil {
			s.hooks.OnChannelsUpdated()
		}
		if s.hooks.OnMutation != nil {
			s.hooks.OnMutation()
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":        true,
			"queued":    unpaired,
			"radioLink": snap,
		})
		return
	}

	var kind uint8
	var flags uint8
	if body.Urgent {
		flags |= 0x01
	}
	if strings.EqualFold(rawTarget, "all") || strings.EqualFold(rawTarget, "staged") {
		flags |= 0x02
	}

	switch verb {
	case "buzz":
		kind = domain.RadioNoticeBuzz
		if strings.TrimSpace(body.Message) == "" {
			body.Message = "Race Director buzzed your radio"
		}
	case "message":
		kind = domain.RadioNoticeModal
		if strings.TrimSpace(body.Message) == "" {
			writeErrorJSON(w, http.StatusBadRequest, "message text is required")
			return
		}
	default:
		writeErrorJSON(w, http.StatusNotFound, fmt.Sprintf("unknown radio session custom action %q", verb))
		return
	}

	queued, snap, err := s.activeEngine().EnqueueRadioNotice(rawTarget, kind, flags, body.Title, body.Message)
	if err != nil {
		writeErrorJSON(w, http.StatusConflict, err.Error())
		return
	}
	if s.hooks.OnMutation != nil {
		s.hooks.OnMutation()
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":        true,
		"queued":    queued,
		"radioLink": snap,
	})
}
