package api_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"slaprf/internal/api"
	"slaprf/internal/domain"
	"slaprf/internal/ingest"
	"slaprf/internal/laprf"
	"slaprf/internal/tracker"
)

func radioPostPollBinary(t *testing.T, h http.Handler, uid string, page, offset uint8) []byte {
	t.Helper()
	body, _ := json.Marshal(map[string]any{
		"cmd":  0x01, // CMD_POLL
		"arg":  page,
		"arg1": offset,
	})
	req := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if uid != "" {
		req.Header.Set("X-SlapRF-UID", uid)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /v1/radio:frame poll = %d: %s", rec.Code, rec.Body.String())
	}
	pkt := rec.Body.Bytes()
	if len(pkt) != api.RadioDirectorFrameLen {
		t.Fatalf("expected %d-byte radio frame, got %d", api.RadioDirectorFrameLen, len(pkt))
	}
	return pkt
}

func radioPostCmdBinary(t *testing.T, h http.Handler, uid string, seq, cmd, arg0, arg1 uint8) []byte {
	t.Helper()
	body, _ := json.Marshal(map[string]any{
		"seq":  seq,
		"cmd":  cmd,
		"arg":  arg0,
		"arg1": arg1,
	})
	req := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if uid != "" {
		req.Header.Set("X-SlapRF-UID", uid)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /v1/radio:frame cmd 0x%02X = %d: %s", cmd, rec.Code, rec.Body.String())
	}
	return rec.Body.Bytes()
}

func TestRadioLinkConfigRolesAndArmedNoticeSafety(t *testing.T) {
	simEng := tracker.NewRealEngine()
	sim := ingest.NewTrackSimulator(simEng)
	sim.SetRunning(false)
	srv := api.NewServer(simEng, sim, laprf.NewServer(simEng), simEng)
	h := srv.Handler()

	// 1. Default GET /v1/radio-link/config returns RadioLinkSnapshot with enabled=false, holdAlertsWhenArmed=true & allowPilotSelfClaim=true.
	cfgRec := reqJSON(t, h, http.MethodGet, "/v1/radio-link/config", nil)
	if cfgRec.Code != http.StatusOK {
		t.Fatalf("GET /v1/radio-link/config = %d: %s", cfgRec.Code, cfgRec.Body.String())
	}
	var snap domain.RadioLinkSnapshot
	if err := json.Unmarshal(cfgRec.Body.Bytes(), &snap); err != nil {
		t.Fatalf("unmarshal RadioLinkSnapshot: %v", err)
	}
	if snap.Config.Enabled || !snap.Config.HoldAlertsWhenArmed || !snap.Config.AllowPilotSelfClaim {
		t.Fatalf("unexpected default RadioLinkConfig: %+v", snap.Config)
	}

	// 2. PATCH /v1/radio-link/config enables Radio Link and disables handset self-claim.
	patchRec := reqJSON(t, h, http.MethodPatch, "/v1/radio-link/config", map[string]any{
		"enabled":             true,
		"allowPilotSelfClaim": false,
	})
	if patchRec.Code != http.StatusOK {
		t.Fatalf("PATCH /v1/radio-link/config = %d: %s", patchRec.Code, patchRec.Body.String())
	}
	if err := json.Unmarshal(patchRec.Body.Bytes(), &snap); err != nil {
		t.Fatalf("unmarshal RadioLinkSnapshot: %v", err)
	}
	if !snap.Config.Enabled || snap.Config.AllowPilotSelfClaim {
		t.Fatalf("unexpected patched snapshot config: %+v", snap.Config)
	}

	// Self-claim (0x40 PILOT_CLAIM_RADIO_UID) must return Page 0x1E error while allowPilotSelfClaim=false.
	claimBlocked := radioPostCmdBinary(t, h, "AA11BB22CC33", 1, 0x40, 4, 0)
	if claimBlocked[1] != 0x1E {
		t.Fatalf("expected error page 0x1E when allowPilotSelfClaim=false, got 0x%02X", claimBlocked[1])
	}

	// Re-enable self-claim and verify Pilot 4 binds UID AA11BB22CC33 cleanly.
	_ = reqJSON(t, h, http.MethodPatch, "/v1/radio-link/config", map[string]any{
		"allowPilotSelfClaim": true,
	})
	_ = radioPostCmdBinary(t, h, "AA11BB22CC33", 2, 0x40, 4, 0)

	// Pair Pilot 1, Pilot 2, and Pilot 3 with distinct radio UIDs.
	st := decodeState(t, reqJSON(t, h, http.MethodGet, "/v1/state", nil))
	bindUID := func(slot int, uidHex string) {
		p := st.Pilots[slot-1]
		res := reqJSON(t, h, http.MethodPut, "/v1/pilots/"+string(rune('0'+slot)), map[string]any{
			"callsign":       p.Callsign,
			"enabled":        true,
			"band":           p.Band,
			"channel":        p.Channel,
			"enterThreshold": p.EnterThreshold,
			"exitThreshold":  p.ExitThreshold,
			"elrsGogglesUid": uidHex,
			"elrsRadioUid":   uidHex,
		})
		if res.Code != http.StatusOK {
			t.Fatalf("bind UID on pilot %d failed: %d %s", slot, res.Code, res.Body.String())
		}
	}
	bindUID(1, "12:22:33:44:55:01")
	bindUID(2, "12:22:33:44:55:02")
	bindUID(3, "12:22:33:44:55:03")
	stAfterBind := decodeState(t, reqJSON(t, h, http.MethodGet, "/v1/state", nil))
	if stAfterBind.Pilots[1].ELRSRadioUID != "122233445502" {
		t.Fatalf("expected Pilot 2 ELRSRadioUID=122233445502, got %q (all pilots=%d)", stAfterBind.Pilots[1].ELRSRadioUID, len(stAfterBind.Pilots))
	}

	// 3. Create a Race + Practice session and test multi-director roles (PUT /v1/radio-link/roles).
	simEng.ConfigureAndGenerateRace(domain.RaceSetupConfig{
		EventName:     "Sunday Club Bracket",
		Structure:     domain.StructureSingleStage,
		MainFormat:    domain.FormatDoubleElimination,
		PilotsPerHeat: 4,
		TargetLaps:    3,
		TimeLimitSec:  120,
	}, true)
	raceID := simEng.RaceSnapshot().RaceID
	if raceID == "" {
		t.Fatalf("expected generated RaceID")
	}
	pracRec := reqJSON(t, h, http.MethodPost, "/v1/practice/sessions", map[string]any{
		"name": "Thursday Practice Night",
	})
	if pracRec.Code != http.StatusOK && pracRec.Code != http.StatusCreated {
		t.Fatalf("POST /v1/practice/sessions = %d: %s", pracRec.Code, pracRec.Body.String())
	}

	// Grant Pilot 2 global director, and Pilot 3 per-event director ONLY on Sunday Club Bracket (not Practice).
	rolesRec := reqJSON(t, h, http.MethodPut, "/v1/radio-link/roles", map[string]any{
		"globalDirectorSlots": []int{2},
		"eventDirectors": map[string][]int{
			"race:" + raceID: {3},
		},
	})
	if rolesRec.Code != http.StatusOK {
		t.Fatalf("PUT /v1/radio-link/roles = %d: %s", rolesRec.Code, rolesRec.Body.String())
	}

	// Query unified onboarding Page 0x1C (offset 0x80) for Pilot 2 (global), Pilot 3 (race-only), and Pilot 1 (pilot-only).
	p2Unified := radioPostPollBinary(t, h, "122233445502", 0x1C, 0x80)
	if (p2Unified[2]&0x01) == 0 || p2Unified[7] < 2 {
		t.Fatalf("expected Pilot 2 (global director) to see isDirector=1 & >=2 events, flags=0x%02X total=%d", p2Unified[2], p2Unified[7])
	}
	p3Unified := radioPostPollBinary(t, h, "122233445503", 0x1C, 0x80)
	if (p3Unified[2]&0x01) == 0 || p3Unified[7] != 1 {
		t.Fatalf("expected Pilot 3 (per-race director) to see isDirector=1 & exactly 1 directed event, flags=0x%02X total=%d", p3Unified[2], p3Unified[7])
	}
	evNameP3 := strings.TrimRight(string(p3Unified[21:35]), "\x00 ")
	if !strings.HasPrefix("Sunday Club Bracket", evNameP3) || evNameP3 == "" {
		t.Fatalf("expected Pilot 3 directed event to be Sunday Club Bracket, got %q", evNameP3)
	}
	p1Unified := radioPostPollBinary(t, h, "122233445501", 0x1C, 0x80)
	if (p1Unified[2] & 0x01) != 0 {
		t.Fatalf("expected Pilot 1 (non-director) to have isDirector=0, flags=0x%02X", p1Unified[2])
	}

	// 4. Armed flight safety deferral for Page 0x20 admin notices + 0x52 CMD_ACK_NOTICE.
	// Pause the practice session so simulated aircraft are not auto-flying, letting handset CH5 (0x20) drive armed state.
	_ = reqJSON(t, h, http.MethodPost, "/v1/practice/sessions/current:pause", map[string]any{})
	// Pilot 1 polls Page 0x17 (My Race) with radioArmedOffBit (0x20) set -> handset is online & armed!
	_ = radioPostPollBinary(t, h, "122233445501", 0x17, 0x20)

	snapRec := reqJSON(t, h, http.MethodGet, "/v1/radio-link", nil)
	if err := json.Unmarshal(snapRec.Body.Bytes(), &snap); err != nil {
		t.Fatalf("GET /v1/radio-link decode: %v", err)
	}
	if snap.OnlineCount < 1 || snap.ArmedCount != 1 {
		t.Fatalf("expected armedCount=1, got online=%d armed=%d sessions=%+v", snap.OnlineCount, snap.ArmedCount, snap.Sessions)
	}

	// Queue priority modal message for Pilot 1 while armed.
	msgRec := reqJSON(t, h, http.MethodPost, "/v1/radio-link/sessions/slot:1:message", map[string]any{
		"title":   "Marshal",
		"message": "Check VTX channel",
	})
	if msgRec.Code != http.StatusOK {
		t.Fatalf("POST :message = %d: %s", msgRec.Code, msgRec.Body.String())
	}

	// Polling while still armed (offset 0x20) MUST hold the alert and return regular Page 0x17!
	armedPkt := radioPostPollBinary(t, h, "122233445501", 0x17, 0x20)
	if armedPkt[1] == 0x20 {
		t.Fatalf("expected Page 0x20 notice to be held while CH5 armed, but got delivered early")
	}

	// Pilot lands & disarms (offset 0x00) -> next poll immediately delivers Page 0x20!
	disarmedPkt := radioPostPollBinary(t, h, "122233445501", 0x17, 0x00)
	if disarmedPkt[1] != 0x20 {
		t.Fatalf("expected Page 0x20 admin notice once disarmed, got page 0x%02X", disarmedPkt[1])
	}
	noticeSeq := disarmedPkt[2]
	if disarmedPkt[3] != uint8(domain.RadioNoticeModal) {
		t.Fatalf("expected kind=2 (modal), got kind=%d", disarmedPkt[3])
	}
	gotTitle := strings.TrimRight(string(disarmedPkt[6:18]), "\x00 ")
	gotMsg := strings.TrimRight(string(disarmedPkt[18:54]), "\x00 ")
	if gotTitle != "Marshal" || gotMsg != "Check VTX channel" {
		t.Fatalf("unexpected Page 0x20 payload: title=%q msg=%q", gotTitle, gotMsg)
	}

	// Until acknowledged with 0x52, Page 0x20 continues to re-transmit against packet loss.
	retryPkt := radioPostPollBinary(t, h, "122233445501", 0x17, 0x00)
	if retryPkt[1] != 0x20 || retryPkt[2] != noticeSeq {
		t.Fatalf("expected unacked Page 0x20 seq=%d to retransmit, got page=0x%02X seq=%d", noticeSeq, retryPkt[1], retryPkt[2])
	}

	// Handset sends CMD_ACK_NOTICE (0x52, arg0=noticeSeq) -> notice is cleared and normal Page 0x17 resumes!
	_ = radioPostCmdBinary(t, h, "122233445501", 10, 0x52, noticeSeq, 0)
	normalPkt := radioPostPollBinary(t, h, "122233445501", 0x17, 0x00)
	if normalPkt[1] != 0x17 {
		t.Fatalf("expected Page 0x17 after 0x52 ack, got 0x%02X", normalPkt[1])
	}

	// 5. :buzz delivers kind=1 and clears once acknowledged by 0x52.
	buzzRec := reqJSON(t, h, http.MethodPost, "/v1/radio-link/sessions/slot:1:buzz", map[string]any{})
	if buzzRec.Code != http.StatusOK {
		t.Fatalf("POST :buzz = %d: %s", buzzRec.Code, buzzRec.Body.String())
	}
	buzzPkt := radioPostPollBinary(t, h, "122233445501", 0x17, 0x00)
	if buzzPkt[1] != 0x20 || buzzPkt[3] != uint8(domain.RadioNoticeBuzz) {
		t.Fatalf("expected buzz Page 0x20, got page=0x%02X kind=%d", buzzPkt[1], buzzPkt[3])
	}
	_ = radioPostCmdBinary(t, h, "122233445501", 11, 0x52, buzzPkt[2], 0)
	afterBuzzPkt := radioPostPollBinary(t, h, "122233445501", 0x17, 0x00)
	if afterBuzzPkt[1] != 0x17 {
		t.Fatalf("expected normal Page 0x17 after 0x52 buzz ack, got 0x%02X", afterBuzzPkt[1])
	}

	// 6. Remote :unpair refuses while armed (409 Conflict), clears BOTH ELRSRadioUID and ELRSGogglesUID once disarmed,
	//    omits the unpaired device from the fleet snapshot table immediately, and still delivers Page 0x20 kind=3
	//    kicking the handset/phone back to Step 2 sign-in.
	_ = radioPostPollBinary(t, h, "122233445501", 0x17, 0x20)
	armedUnpairRec := reqJSON(t, h, http.MethodPost, "/v1/radio-link/sessions/slot:1:unpair", map[string]any{})
	if armedUnpairRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 Conflict for :unpair while armed, got %d: %s", armedUnpairRec.Code, armedUnpairRec.Body.String())
	}
	_ = radioPostPollBinary(t, h, "122233445501", 0x17, 0x00)
	unpairRec := reqJSON(t, h, http.MethodPost, "/v1/radio-link/sessions/slot:1:unpair", map[string]any{})
	if unpairRec.Code != http.StatusOK {
		t.Fatalf("POST :unpair = %d: %s", unpairRec.Code, unpairRec.Body.String())
	}
	var unpairReply struct {
		RadioLink domain.RadioLinkSnapshot `json:"radioLink"`
	}
	if err := json.Unmarshal(unpairRec.Body.Bytes(), &unpairReply); err != nil {
		t.Fatalf("decode :unpair reply: %v", err)
	}
	for _, sess := range unpairReply.RadioLink.Sessions {
		if sess.PilotSlotIndex == 1 || strings.ReplaceAll(sess.UID, ":", "") == "122233445501" {
			t.Fatalf("expected unpaired Pilot 1 removed from fleet snapshot sessions, still found %+v", sess)
		}
	}
	stAfterUnpair := decodeState(t, reqJSON(t, h, http.MethodGet, "/v1/state", nil))
	if stAfterUnpair.Pilots[0].ELRSRadioUID != "" || stAfterUnpair.Pilots[0].ELRSGogglesUID != "" {
		t.Fatalf("expected Pilot 1 ELRSRadioUID and ELRSGogglesUID cleared by :unpair, got radio=%q goggles=%q",
			stAfterUnpair.Pilots[0].ELRSRadioUID, stAfterUnpair.Pilots[0].ELRSGogglesUID)
	}
	unpairPkt := radioPostPollBinary(t, h, "122233445501", 0x17, 0x00)
	if unpairPkt[1] != 0x20 || unpairPkt[3] != uint8(domain.RadioNoticeLogout) {
		t.Fatalf("expected unpair Page 0x20 kind=3, got page=0x%02X kind=%d", unpairPkt[1], unpairPkt[3])
	}
	_ = radioPostCmdBinary(t, h, "122233445501", 12, 0x52, unpairPkt[2], 0)

	// 7. Last sign-in wins: signing in from a second IP (e.g. 127.0.0.1 edgetx-sim vs 192.168.1.28 physical radio)
	//    promotes the new IP and kicks the previous IP back to Step 2 sign-in via Page 0x20 kind=3.
	pollFromIP := func(uid, remoteAddr string, page uint8) []byte {
		body, _ := json.Marshal(map[string]any{"cmd": 0x01, "arg": page, "arg1": 0x00})
		req := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-SlapRF-UID", uid)
		req.RemoteAddr = remoteAddr
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("pollFromIP(%s) = %d", remoteAddr, rec.Code)
		}
		return rec.Body.Bytes()
	}
	cmdFromIP := func(uid, remoteAddr string, seq, cmd, arg0, arg1 uint8) []byte {
		body, _ := json.Marshal(map[string]any{"seq": seq, "cmd": cmd, "arg": arg0, "arg1": arg1})
		req := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-SlapRF-UID", uid)
		req.RemoteAddr = remoteAddr
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("cmdFromIP(%s, 0x%02X) = %d", remoteAddr, cmd, rec.Code)
		}
		return rec.Body.Bytes()
	}
	getP2IP := func() string {
		r := reqJSON(t, h, http.MethodGet, "/v1/radio-link", nil)
		var s domain.RadioLinkSnapshot
		if err := json.Unmarshal(r.Body.Bytes(), &s); err != nil {
			t.Fatalf("decode /v1/radio-link: %v", err)
		}
		for _, sess := range s.Sessions {
			if sess.UID == "122233445502" {
				return sess.RemoteIP
			}
		}
		return ""
	}

	// Physical radio (192.168.1.28) signs in / joins event first -> owns the session.
	_ = cmdFromIP("122233445502", "192.168.1.28:54120", 20, 0x4E, 1, 0)
	_ = pollFromIP("122233445502", "192.168.1.28:54120", 0x17)
	if got := getP2IP(); got != "192.168.1.28" {
		t.Fatalf("expected active IP 192.168.1.28, got %q", got)
	}

	// Simulator (127.0.0.1) now signs in last via CMD_PILOT_JOIN_EVENT (0x4E) -> takes over 127.0.0.1 and kicks 192.168.1.28!
	_ = cmdFromIP("122233445502", "127.0.0.1:59100", 21, 0x4E, 1, 0)
	_ = pollFromIP("122233445502", "127.0.0.1:59100", 0x17)
	if got := getP2IP(); got != "127.0.0.1" {
		t.Fatalf("expected 127.0.0.1 (last sign-in) to take over active IP, got %q", got)
	}

	// Physical radio (192.168.1.28) polls 0x17 -> receives Page 0x20 kind=3 kick-out notice!
	kickedPkt := pollFromIP("122233445502", "192.168.1.28:54120", 0x17)
	if kickedPkt[1] != 0x20 || kickedPkt[3] != uint8(domain.RadioNoticeLogout) {
		t.Fatalf("expected displaced physical radio to receive Page 0x20 kind=3 kick-out, got page=0x%02X kind=%d", kickedPkt[1], kickedPkt[3])
	}
	ackReply := cmdFromIP("122233445502", "192.168.1.28:54120", 22, 0x52, kickedPkt[2], 0)
	if ackReply[1] != 0x1C {
		t.Fatalf("expected CMD_ACK_NOTICE (0x52) for logout to reply with onboarding Page 0x1C, got page=0x%02X", ackReply[1])
	}

	// Regression: even if a trailing active-event poll (e.g. GET /v1/radio/frame?p=0x11 or 0x17)
	// arrives from the displaced IP after ACKing logout, it must NOT re-queue an endless loop of
	// Page 0x20 logout notices (which caused constant haptic vibration + beeping every 450ms).
	trailingActive := pollFromIP("122233445502", "192.168.1.28:54120", 0x11)
	if trailingActive[1] == 0x20 {
		t.Fatalf("expected trailing poll after logout ACK not to re-queue Page 0x20 in a loop, got seq=%d", trailingActive[2])
	}

	// Displaced physical radio sitting on Step 2 Sign In (0x1C) must NOT receive Page 0x20 or steal active IP back from 127.0.0.1.
	onbPkt := pollFromIP("122233445502", "192.168.1.28:54120", 0x1C)
	if onbPkt[1] == 0x20 {
		t.Fatalf("expected onboarding 0x1C poll from displaced IP not to receive Page 0x20 logout notice")
	}
	if got := getP2IP(); got != "127.0.0.1" {
		t.Fatalf("expected displaced 0x1C poll not to overwrite 127.0.0.1, got %q", got)
	}

	// Physical radio now signs back in (0x4E) -> takes back ownership (192.168.1.28) and kicks 127.0.0.1!
	_ = cmdFromIP("122233445502", "192.168.1.28:54120", 23, 0x4E, 1, 0)
	if got := getP2IP(); got != "192.168.1.28" {
		t.Fatalf("expected physical radio re-sign-in to take back 192.168.1.28, got %q", got)
	}
	simKickedPkt := pollFromIP("122233445502", "127.0.0.1:59100", 0x17)
	if simKickedPkt[1] != 0x20 || simKickedPkt[3] != uint8(domain.RadioNoticeLogout) {
		t.Fatalf("expected displaced 127.0.0.1 sim to receive Page 0x20 kind=3 kick-out, got page=0x%02X kind=%d", simKickedPkt[1], simKickedPkt[3])
	}
}

func TestRadioLinkRecordsMdnsHostFromHeader(t *testing.T) {
	simEng := tracker.NewRealEngine()
	sim := ingest.NewTrackSimulator(simEng)
	sim.SetRunning(false)
	srv := api.NewServer(simEng, sim, laprf.NewServer(simEng), simEng)
	h := srv.Handler()

	req := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x11&o=0", nil)
	req.RemoteAddr = "192.168.1.44:51234"
	req.Header.Set("X-SlapRF-UID", "44F381E29B0D")
	req.Header.Set("X-SlapRF-Host", "SLAPRF-LINK-9B0D.LOCAL")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /v1/radio/frame = %d: %s", rec.Code, rec.Body.String())
	}

	snapRec := reqJSON(t, h, http.MethodGet, "/v1/radio-link", nil)
	var snap domain.RadioLinkSnapshot
	if err := json.Unmarshal(snapRec.Body.Bytes(), &snap); err != nil {
		t.Fatalf("decode /v1/radio-link: %v", err)
	}
	var found *domain.RadioHandsetSession
	for i := range snap.Sessions {
		if snap.Sessions[i].UID == "44F381E29B0D" {
			found = &snap.Sessions[i]
			break
		}
	}
	if found == nil {
		t.Fatalf("expected session 44F381E29B0D in RadioLinkSnapshot")
	}
	if found.MdnsHost != "slaprf-link-9b0d.local" {
		t.Fatalf("expected mdnsHost %q, got %q", "slaprf-link-9b0d.local", found.MdnsHost)
	}
	if found.RemoteIP != "192.168.1.44" {
		t.Fatalf("expected remoteIp %q, got %q", "192.168.1.44", found.RemoteIP)
	}
}

func TestRadioLinkFlyCompanionCoexistsWithPhysicalRadio(t *testing.T) {
	simEng := tracker.NewRealEngine()
	sim := ingest.NewTrackSimulator(simEng)
	sim.SetRunning(false)
	srv := api.NewServer(simEng, sim, laprf.NewServer(simEng), simEng)
	h := srv.Handler()

	const uid = "44F381E29B0D"

	// 1. Pair Pilot #1 on physical radio (192.168.1.44) with seq=5.
	claimBody := []byte{'S', 0x12, 5, 0x40, 1, 2}
	claimReq := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1A&o=0", bytes.NewReader(claimBody))
	claimReq.RemoteAddr = "192.168.1.44:50100"
	claimReq.Header.Set("X-SlapRF-UID", uid)
	claimRec := httptest.NewRecorder()
	h.ServeHTTP(claimRec, claimReq)
	if claimRec.Code != http.StatusOK {
		t.Fatalf("radio claim failed: %d", claimRec.Code)
	}

	// Physical radio polls Practice page 0x15 with CH5 armed bit (0x20).
	radPoll := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=32", nil)
	radPoll.RemoteAddr = "192.168.1.44:50100"
	radPoll.Header.Set("X-SlapRF-UID", uid)
	radRec := httptest.NewRecorder()
	h.ServeHTTP(radRec, radReqOr(radPoll))
	if radRec.Code != http.StatusOK || radRec.Body.Bytes()[1] != 0x15 {
		t.Fatalf("expected radio 0x15 frame, got code=%d page=0x%02X", radRec.Code, radRec.Body.Bytes()[1])
	}
	if !simEng.IsPilotRadioArmed(1) {
		t.Fatal("expected Pilot #1 CH5 armed=true after physical radio poll o=0x20")
	}

	// 2. Simultaneously, phone opens SlapRF Fly from a DIFFERENT IP (192.168.1.88) with cid=fly-tab1 and o=0 (unarmed).
	flyPoll := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x16&o=0&uid="+uid+"&cid=fly-tab1", nil)
	flyPoll.RemoteAddr = "192.168.1.88:60200"
	flyRec := httptest.NewRecorder()
	h.ServeHTTP(flyRec, flyPoll)
	if flyRec.Code != http.StatusOK || flyRec.Body.Bytes()[1] != 0x16 {
		t.Fatalf("expected phone 0x16 frame (no logout kick), got code=%d page=0x%02X", flyRec.Code, flyRec.Body.Bytes()[1])
	}

	// Phone passive poll must NOT clobber the physical radio's CH5 armed state, nor kick the physical radio on its next poll!
	if !simEng.IsPilotRadioArmed(1) {
		t.Fatal("phone passive poll clobbered physical radio CH5 armed state")
	}
	radRec2 := httptest.NewRecorder()
	radPoll2 := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=32", nil)
	radPoll2.RemoteAddr = "192.168.1.44:50100"
	radPoll2.Header.Set("X-SlapRF-UID", uid)
	h.ServeHTTP(radRec2, radPoll2)
	if radRec2.Body.Bytes()[1] != 0x15 {
		t.Fatalf("physical radio was unexpectedly kicked or redirected: page=0x%02X", radRec2.Body.Bytes()[1])
	}

	// 3. Phone sends a command using the SAME seq=5 that the physical radio already used -> isolated cid must execute it!
	flyClaimCh := []byte{'S', 0x12, 5, 0x47, 0x17, 0} // Claim R7
	flyCmdReq := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0&uid="+uid+"&cid=fly-tab1", bytes.NewReader(flyClaimCh))
	flyCmdReq.RemoteAddr = "192.168.1.88:60200"
	flyCmdRec := httptest.NewRecorder()
	h.ServeHTTP(flyCmdRec, flyCmdReq)
	if flyCmdRec.Code != http.StatusOK || flyCmdRec.Body.Bytes()[6] != 5 {
		t.Fatalf("expected fly seq=5 ack=5, got code=%d ack=%d", flyCmdRec.Code, flyCmdRec.Body.Bytes()[6])
	}

	// Snapshot reports unified row with DeviceKind == "both" and Armed == true.
	snapRec := reqJSON(t, h, http.MethodGet, "/v1/radio-link", nil)
	var snap domain.RadioLinkSnapshot
	_ = json.Unmarshal(snapRec.Body.Bytes(), &snap)
	var sess *domain.RadioHandsetSession
	for i := range snap.Sessions {
		if snap.Sessions[i].UID == uid {
			sess = &snap.Sessions[i]
			break
		}
	}
	if sess == nil || sess.DeviceKind != "both" || !sess.Armed || !sess.Online {
		t.Fatalf("expected Online=true Armed=true DeviceKind=both, got %+v", sess)
	}

	// 4. Disarm radio and send a Director Buzz -> BOTH physical radio and phone companion receive Page 0x20 independently!
	radDisarm := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=0", nil)
	radDisarm.RemoteAddr = "192.168.1.44:50100"
	radDisarm.Header.Set("X-SlapRF-UID", uid)
	h.ServeHTTP(httptest.NewRecorder(), radDisarm)

	buzzRec := reqJSON(t, h, http.MethodPost, "/v1/radio-link/sessions/"+uid+":buzz", map[string]any{"message": "Report to gate"})
	if buzzRec.Code != http.StatusOK {
		t.Fatalf("POST :buzz failed: %d %s", buzzRec.Code, buzzRec.Body.String())
	}

	// Phone polls -> receives Page 0x20 Buzz and acknowledges it.
	flyBuzzPoll := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=0&uid="+uid+"&cid=fly-tab1", nil)
	flyBuzzPoll.RemoteAddr = "192.168.1.88:60200"
	flyBuzzRec := httptest.NewRecorder()
	h.ServeHTTP(flyBuzzRec, flyBuzzPoll)
	if flyBuzzRec.Body.Bytes()[1] != 0x20 || flyBuzzRec.Body.Bytes()[3] != uint8(domain.RadioNoticeBuzz) {
		t.Fatalf("expected phone to receive Page 0x20 Buzz, got page=0x%02X", flyBuzzRec.Body.Bytes()[1])
	}
	noticeSeq := flyBuzzRec.Body.Bytes()[2]
	flyAck := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0&uid="+uid+"&cid=fly-tab1", bytes.NewReader([]byte{'S', 0x12, 6, 0x52, noticeSeq, 0}))
	flyAck.RemoteAddr = "192.168.1.88:60200"
	h.ServeHTTP(httptest.NewRecorder(), flyAck)

	// Physical radio polls AFTER phone already acked -> must STILL receive its own copy of Page 0x20 Buzz!
	radBuzzPoll := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=0", nil)
	radBuzzPoll.RemoteAddr = "192.168.1.44:50100"
	radBuzzPoll.Header.Set("X-SlapRF-UID", uid)
	radBuzzRec := httptest.NewRecorder()
	h.ServeHTTP(radBuzzRec, radBuzzPoll)
	if radBuzzRec.Body.Bytes()[1] != 0x20 || radBuzzRec.Body.Bytes()[3] != uint8(domain.RadioNoticeBuzz) {
		t.Fatalf("expected physical radio to still receive Page 0x20 Buzz after phone ack, got page=0x%02X", radBuzzRec.Body.Bytes()[1])
	}
}

func TestRadioSingletonDroneArmSyncAcrossFlyAndEdgeTXSim(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	sim.SetRunning(true)
	srv := api.NewServer(simEng, sim, laprf.NewServer(simEng), simEng)
	h := srv.Handler()

	const uid = "44F381E29B0D"
	const slot = 4

	// Pair Pilot #4 (BigRamon) to UID.
	claimReq := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1A&o=0", bytes.NewReader([]byte{'S', 0x12, 1, 0x40, slot, 2}))
	claimReq.RemoteAddr = "192.168.1.88:60100"
	claimReq.Header.Set("X-SlapRF-UID", uid)
	claimReq.Header.Set("X-SlapRF-Client", "fly-phone1")
	claimRec := httptest.NewRecorder()
	h.ServeHTTP(claimRec, claimReq)
	if claimRec.Code != http.StatusOK {
		t.Fatalf("claim failed: %d", claimRec.Code)
	}

	// Start disarmed via Fly CMD 0x4C (arg0=0) so pilot is online & disarmed on the pad.
	disarmInit := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=4", bytes.NewReader([]byte{'S', 0x12, 2, 0x4C, 0, 0}))
	disarmInit.RemoteAddr = "192.168.1.88:60100"
	disarmInit.Header.Set("X-SlapRF-UID", uid)
	disarmInit.Header.Set("X-SlapRF-Client", "fly-phone1")
	disarmInitRec := httptest.NewRecorder()
	h.ServeHTTP(disarmInitRec, disarmInit)
	if disarmInitRec.Header().Get("X-SlapRF-Armed") != "0" || simEng.IsPilotRadioArmed(slot) {
		t.Fatalf("expected initial disarmed state, header=%q armed=%v", disarmInitRec.Header().Get("X-SlapRF-Armed"), simEng.IsPilotRadioArmed(slot))
	}

	// 1. Arm from Phone (SlapRF Fly logo tap -> CMD 0x4C, arg0=1).
	flyArm := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=4", bytes.NewReader([]byte{'S', 0x12, 3, 0x4C, 1, 0}))
	flyArm.RemoteAddr = "192.168.1.88:60100"
	flyArm.Header.Set("X-SlapRF-UID", uid)
	flyArm.Header.Set("X-SlapRF-Client", "fly-phone1")
	flyArmRec := httptest.NewRecorder()
	h.ServeHTTP(flyArmRec, flyArm)
	if flyArmRec.Code != http.StatusOK || flyArmRec.Header().Get("X-SlapRF-Armed") != "1" || !simEng.IsPilotRadioArmed(slot) {
		t.Fatalf("expected Fly arm to set singleton armed=true, code=%d hdr=%q armed=%v",
			flyArmRec.Code, flyArmRec.Header().Get("X-SlapRF-Armed"), simEng.IsPilotRadioArmed(slot))
	}

	// 2. Simultaneously, EdgeTX Sim Studio (`X-SlapRF-Client: edgetx-sim-A`) polls BOTH Step 3 onboarding
	// (`p=0x1c&o=128`) and Practice Pilot (`p=0x15&o=4`) WITHOUT bit 0x20 set (e.g. before syncing or with UNLOCK on).
	// Neither passive poll may disarm the singleton drone, and both must return `X-SlapRF-Armed: 1`!
	for _, path := range []string{
		"/v1/radio/frame?p=0x1c&o=128",
		"/v1/radio/frame?p=0x15&o=4",
		"/v1/radio/frame?p=0x15&o=254",
	} {
		etxPoll := httptest.NewRequest(http.MethodGet, path, nil)
		etxPoll.RemoteAddr = "127.0.0.1:54100"
		etxPoll.Header.Set("X-SlapRF-UID", uid)
		etxPoll.Header.Set("X-SlapRF-Client", "edgetx-sim-A")
		etxRec := httptest.NewRecorder()
		h.ServeHTTP(etxRec, etxPoll)
		if etxRec.Code != http.StatusOK {
			t.Fatalf("GET %s failed: %d", path, etxRec.Code)
		}
		if etxRec.Header().Get("X-SlapRF-Armed") != "1" || !simEng.IsPilotRadioArmed(slot) {
			t.Fatalf("passive edgetx-sim poll %s clobbered singleton armed state: hdr=%q armed=%v",
				path, etxRec.Header().Get("X-SlapRF-Armed"), simEng.IsPilotRadioArmed(slot))
		}
	}

	// Even a physical EdgeTX radio (no X-SlapRF-Client) polling boot wizard `0x1C` (`o=0x80`) or profile `0x15` (`o=0xFE`)
	// must NOT clear an armed pilot's state because those pages do not carry ARMED_OFFSET_BIT.
	for _, path := range []string{
		"/v1/radio/frame?p=0x1c&o=128",
		"/v1/radio/frame?p=0x1a&o=128",
		"/v1/radio/frame?p=0x15&o=254",
	} {
		physBootPoll := httptest.NewRequest(http.MethodGet, path, nil)
		physBootPoll.RemoteAddr = "192.168.1.45:51000"
		physBootPoll.Header.Set("X-SlapRF-UID", uid)
		physRec := httptest.NewRecorder()
		h.ServeHTTP(physRec, physBootPoll)
		if !simEng.IsPilotRadioArmed(slot) || physRec.Header().Get("X-SlapRF-Armed") != "1" {
			t.Fatalf("physical non-arm-bit page %s clobbered armed state: hdr=%q armed=%v",
				path, physRec.Header().Get("X-SlapRF-Armed"), simEng.IsPilotRadioArmed(slot))
		}
	}

	// Verify simulated Pilot #4 is flying with non-zero speed.
	findSimPilot := func() domain.SimPilotState {
		for _, p := range sim.Snapshot().Pilots {
			if p.SlotIndex == slot {
				return p
			}
		}
		t.Fatalf("sim pilot slot %d not found", slot)
		return domain.SimPilotState{}
	}
	if p := findSimPilot(); p.SpeedMph <= 0.5 || p.Status != domain.SimStatusFlying {
		t.Fatalf("expected simulated pilot #%d flying after Fly arm, got status=%s speed=%.2f", slot, p.Status, p.SpeedMph)
	}

	// 3. Disarm from EdgeTX Sim Studio (`Disarm` button -> CMD 0x4C, arg0=0).
	etxDisarm := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=4", bytes.NewReader([]byte{'S', 0x12, 1, 0x4C, 0, 0}))
	etxDisarm.RemoteAddr = "127.0.0.1:54100"
	etxDisarm.Header.Set("X-SlapRF-UID", uid)
	etxDisarm.Header.Set("X-SlapRF-Client", "edgetx-sim-A")
	etxDisarmRec := httptest.NewRecorder()
	h.ServeHTTP(etxDisarmRec, etxDisarm)
	if etxDisarmRec.Code != http.StatusOK || etxDisarmRec.Header().Get("X-SlapRF-Armed") != "0" || simEng.IsPilotRadioArmed(slot) {
		t.Fatalf("expected edgetx-sim disarm to clear singleton armed state, code=%d hdr=%q armed=%v",
			etxDisarmRec.Code, etxDisarmRec.Header().Get("X-SlapRF-Armed"), simEng.IsPilotRadioArmed(slot))
	}
	disarmedProgress := findSimPilot().TrackProgress
	if p := findSimPilot(); p.SpeedMph != 0 {
		t.Fatalf("expected simulated pilot #%d speed=0 immediately after disarm, got %.2f", slot, p.SpeedMph)
	}

	// Phone (`SlapRF Fly`) polls and immediately sees `X-SlapRF-Armed: 0`.
	flyPollAfterDisarm := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=4&cid=fly-phone1", nil)
	flyPollAfterDisarm.RemoteAddr = "192.168.1.88:60100"
	flyPollAfterDisarm.Header.Set("X-SlapRF-UID", uid)
	flyDisarmObs := httptest.NewRecorder()
	h.ServeHTTP(flyDisarmObs, flyPollAfterDisarm)
	if flyDisarmObs.Header().Get("X-SlapRF-Armed") != "0" {
		t.Fatalf("expected Fly poll to observe X-SlapRF-Armed=0 after edgetx-sim disarm, got %q",
			flyDisarmObs.Header().Get("X-SlapRF-Armed"))
	}

	// 4. Re-arm from EdgeTX Sim Studio (`Arm` button -> CMD 0x4C, arg0=1): resumes from disarmedProgress without teleporting!
	etxRearm := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=4", bytes.NewReader([]byte{'S', 0x12, 2, 0x4C, 1, 0}))
	etxRearm.RemoteAddr = "127.0.0.1:54100"
	etxRearm.Header.Set("X-SlapRF-UID", uid)
	etxRearm.Header.Set("X-SlapRF-Client", "edgetx-sim-A")
	etxRearmRec := httptest.NewRecorder()
	h.ServeHTTP(etxRearmRec, etxRearm)
	if etxRearmRec.Header().Get("X-SlapRF-Armed") != "1" || !simEng.IsPilotRadioArmed(slot) {
		t.Fatalf("expected edgetx-sim re-arm to set singleton armed=true, hdr=%q armed=%v",
			etxRearmRec.Header().Get("X-SlapRF-Armed"), simEng.IsPilotRadioArmed(slot))
	}
	rearmedPilot := findSimPilot()
	if rearmedPilot.SpeedMph <= 0.5 || rearmedPilot.TrackProgress != disarmedProgress {
		t.Fatalf("expected smooth resume from progress=%.5f without teleport, got progress=%.5f speed=%.2f",
			disarmedProgress, rearmedPilot.TrackProgress, rearmedPilot.SpeedMph)
	}

	// Phone (`SlapRF Fly`) polls and immediately sees `X-SlapRF-Armed: 1`.
	flyPollAfterRearm := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=4&cid=fly-phone1", nil)
	flyPollAfterRearm.RemoteAddr = "192.168.1.88:60100"
	flyPollAfterRearm.Header.Set("X-SlapRF-UID", uid)
	flyRearmObs := httptest.NewRecorder()
	h.ServeHTTP(flyRearmObs, flyPollAfterRearm)
	if flyRearmObs.Header().Get("X-SlapRF-Armed") != "1" {
		t.Fatalf("expected Fly poll to observe X-SlapRF-Armed=1 after edgetx-sim arm, got %q",
			flyRearmObs.Header().Get("X-SlapRF-Armed"))
	}
}

func TestRadioBFFPracticeChNames12RacebandHalf1NotInterceptedByEventInfo(t *testing.T) {
	eng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(eng)
	srv := api.NewServer(eng, sim, laprf.NewServer(eng))
	h := srv.Handler()

	// Configure pilot #1 (FAERRY -> R1), #2 (MeWo -> R3), #4 (BigRamon -> R8), and #5 (Red5 -> R7, paired to red5UID) via REST API.
	const red5UID = "80FE61C57179"
	putJSON := func(method, path string, payload map[string]any) {
		body, _ := json.Marshal(payload)
		req := httptest.NewRequest(method, path, bytes.NewReader(body))
		req.RemoteAddr = "127.0.0.1:51000"
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code >= 300 {
			t.Fatalf("%s %s = %d: %s", method, path, rec.Code, rec.Body.String())
		}
	}
	putJSON(http.MethodPut, "/v1/pilots/1", map[string]any{"callsign": "FAERRY", "band": 1, "channel": 1, "enabled": true})
	putJSON(http.MethodPut, "/v1/pilots/2", map[string]any{"callsign": "MeWo", "band": 1, "channel": 3, "enabled": true})
	putJSON(http.MethodPut, "/v1/pilots/4", map[string]any{"callsign": "BigRamon", "band": 1, "channel": 8, "enabled": true})
	putJSON(http.MethodPut, "/v1/pilots/5", map[string]any{"callsign": "Red5", "band": 1, "channel": 7, "elrsRadioUid": red5UID, "enabled": true})
	putJSON(http.MethodPost, "/v1/practice/sessions", map[string]any{"name": "Evening Packs"})
	for _, slot := range []int{1, 2, 4, 5} {
		putJSON(http.MethodPost, "/v1/practice/sessions/current/pilots", map[string]any{"slotIndex": slot})
	}

	// 1. Offset 0x03 (and 0x43 with heartbeat bit) MUST still return Practice Event Info (pkt[3] == 0xFD).
	for _, off := range []int{0x03, 0x43} {
		req := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o="+itoaTest(off)+"&cid=fly-test", nil)
		req.RemoteAddr = "127.0.0.1:51000"
		req.Header.Set("X-SlapRF-UID", red5UID)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK || rec.Body.Len() != api.RadioDirectorFrameLen {
			t.Fatalf("offset 0x%02X: expected 54B 200 OK, got code=%d len=%d", off, rec.Code, rec.Body.Len())
		}
		pkt := rec.Body.Bytes()
		if pkt[3] != 0xFD {
			t.Fatalf("offset 0x%02X: expected Practice Event Info sub-page 0xFD, got 0x%02X", off, pkt[3])
		}
	}

	// 2. Offset 0x93 (0x90 | (BandRaceband<<1) | half=1 -> R5..R8 12-char callsigns) MUST return 0xFC with "BigRamon" in R8!
	req93 := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=147&cid=fly-test", nil)
	req93.RemoteAddr = "127.0.0.1:51000"
	req93.Header.Set("X-SlapRF-UID", red5UID)
	rec93 := httptest.NewRecorder()
	h.ServeHTTP(rec93, req93)
	if rec93.Code != http.StatusOK || rec93.Body.Len() != api.RadioDirectorFrameLen {
		t.Fatalf("offset 0x93: expected 54B 200 OK, got code=%d len=%d", rec93.Code, rec93.Body.Len())
	}
	pkt93 := rec93.Body.Bytes()
	if pkt93[3] != 0xFC {
		t.Fatalf("offset 0x93: expected ChNames12 sub-page 0xFC (not 0xFD EventInfo!), got 0x%02X", pkt93[3])
	}
	r8Name := strings.TrimRight(string(pkt93[6+3*12:6+4*12]), " \x00")
	if r8Name != "BigRamon" {
		t.Fatalf("expected full callsign %q for R8 in ChNames12 half 1, got %q", "BigRamon", r8Name)
	}

	// 3. Switching viewBand to Fatshark (band=2 -> offset 0x84 = 132) preserves R1/R3/R7/R8 and fills only non-overlapping F channels!
	req84 := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=132&cid=fly-test", nil)
	req84.RemoteAddr = "127.0.0.1:51000"
	req84.Header.Set("X-SlapRF-UID", red5UID)
	rec84 := httptest.NewRecorder()
	h.ServeHTTP(rec84, req84)
	pkt84 := rec84.Body.Bytes()
	if ((pkt84[22] >> 3) & 0x07) != uint8(domain.BandFatshark) {
		t.Fatalf("expected viewBand=2 (Fatshark) in pkt[22], got %d", (pkt84[22]>>3)&0x07)
	}
	// Slot 0 remains R1 (0x11), Slot 2 remains R3 (0x13), Slot 6 remains R7 (0x17), Slot 7 remains R8 (0x18);
	// F1 (5740, 8 MHz from R3 5732) and F8 (5880, 0 MHz from R7 5880) are excluded!
	if pkt84[22+0*4+1] != 0x11 || pkt84[22+2*4+1] != 0x13 || pkt84[22+6*4+1] != 0x17 || pkt84[22+7*4+1] != 0x18 {
		t.Fatalf("expected active Raceband pilots pinned at R1/R3/R7/R8, got [0]=0x%02X [2]=0x%02X [6]=0x%02X [7]=0x%02X",
			pkt84[23], pkt84[31], pkt84[47], pkt84[51])
	}
	for i := 0; i < 8; i++ {
		bc := pkt84[22+i*4+1]
		if bc == 0x21 || bc == 0x28 {
			t.Fatalf("expected overlapping Fatshark channel 0x%02X to be excluded from slot %d", bc, i)
		}
	}
}

func TestRadioBFFStrictAuthLocksPilotIdentityToAssignedELRSUID(t *testing.T) {
	eng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(eng)
	laprfSrv := laprf.NewServer(eng)
	srv := api.NewServer(eng, sim, laprfSrv, eng)

	authEnabled := true
	srv.SetHooks(api.ServerHooks{
		IsAuthEnabled: func() bool { return authEnabled },
	})
	mux := http.NewServeMux()
	srv.RegisterRoutes(mux)

	putJSON := func(method, path string, body map[string]any) {
		raw, _ := json.Marshal(body)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code >= 300 {
			t.Fatalf("%s %s = %d: %s", method, path, rec.Code, rec.Body.String())
		}
	}

	// Pre-assign Pilot 1 via unified Goggles binding phrase ("apexonefpv") and leave Pilot 2 unpaired.
	putJSON(http.MethodPut, "/v1/pilots/1", map[string]any{
		"callsign":          "ApexOne",
		"band":              1,
		"channel":           4,
		"elrsGogglesPhrase": "apexonefpv",
		"enabled":           true,
	})
	putJSON(http.MethodPut, "/v1/pilots/2", map[string]any{
		"callsign": "UnpairedBob",
		"band":     1,
		"channel":  2,
		"enabled":  true,
	})
	putJSON(http.MethodPost, "/v1/practice/sessions", map[string]any{"name": "Locked Practice"})

	var st struct {
		Pilots []domain.PilotSlot `json:"pilots"`
	}
	stRec := reqJSON(t, mux, http.MethodGet, "/v1/state", nil)
	_ = json.Unmarshal(stRec.Body.Bytes(), &st)
	oneEyeUID := st.Pilots[0].ELRSGogglesUID
	if len(oneEyeUID) != 12 {
		t.Fatalf("expected 12-hex derived ELRS UID for OneEye, got %q", oneEyeUID)
	}
	unknownUID := "AABBCCDDEEFF"

	// 1. Matched pre-assigned UID resolves immediately via unified Goggles UID on Page 0x1C (offset 0x80),
	//    and sets authEnabled (0x20) + selfClaimLocked (0x40) flags + X-SlapRF-Auth: 1 header!
	req1C := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1C&o=128&cid=fly-auth", nil)
	req1C.Header.Set("X-SlapRF-UID", oneEyeUID)
	rec1C := httptest.NewRecorder()
	mux.ServeHTTP(rec1C, req1C)
	if rec1C.Header().Get("X-SlapRF-Auth") != "1" || rec1C.Header().Get("X-SlapRF-Self-Claim") != "0" {
		t.Fatalf("expected X-SlapRF-Auth=1 and X-SlapRF-Self-Claim=0 headers, got auth=%q self=%q",
			rec1C.Header().Get("X-SlapRF-Auth"), rec1C.Header().Get("X-SlapRF-Self-Claim"))
	}
	pkt1C := rec1C.Body.Bytes()
	if (pkt1C[2]&0x04) == 0 || (pkt1C[2]&0x20) == 0 || (pkt1C[2]&0x40) == 0 || pkt1C[3] != 1 {
		t.Fatalf("expected uidBound|authEnabled|selfClaimLocked and mySlot=1 on 0x1C, got flags=0x%02X slot=%d", pkt1C[2], pkt1C[3])
	}

	// 2. Profile sub-page 0xFE reports authEnabled (1<<3 = 0x08) and selfClaimLocked (1<<4 = 0x10).
	reqProf := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=2&cid=fly-auth", nil)
	reqProf.Header.Set("X-SlapRF-UID", oneEyeUID)
	recProf := httptest.NewRecorder()
	mux.ServeHTTP(recProf, reqProf)
	pktProf := recProf.Body.Bytes()
	if pktProf[3] != 0xFE || (pktProf[2]&0x18) != 0x18 {
		t.Fatalf("expected 0xFE profile sub-page with authEnabled|selfClaimLocked bits 0x18, got marker=0x%02X flags=0x%02X", pktProf[3], pktProf[2])
	}

	// 3. Unknown UID cannot self-claim unpaired Pilot 2 (0x40) or self-create a new pilot (0x4A),
	//    even if a crafted packet sets director role flags!
	claimUnpaired := radioPostCmdBinary(t, mux, unknownUID, 1, 0x40, 2, 0x01)
	if claimUnpaired[1] != 0x1E {
		t.Fatalf("expected 0x1E AUTH LOCKED error when claiming unpaired slot with auth on, got page 0x%02X", claimUnpaired[1])
	}
	createCmd := append([]byte{'S', 0x12, 2, 0x4A, 0, 0x02}, []byte("SNEAKY")...)
	reqCreate := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(createCmd))
	reqCreate.Header.Set("Content-Type", "application/octet-stream")
	reqCreate.Header.Set("X-SlapRF-UID", unknownUID)
	recCreate := httptest.NewRecorder()
	mux.ServeHTTP(recCreate, reqCreate)
	if recCreate.Body.Bytes()[1] != 0x1E {
		t.Fatalf("expected 0x1E AUTH LOCKED error when creating pilot with auth on, got page 0x%02X", recCreate.Body.Bytes()[1])
	}

	// 4. Attempting an unpair (0x41 with arg1=0) while Authentication is ON checks the pilot out
	//    WITHOUT erasing the Director-assigned ELRS UID on Pilot 1!
	_ = radioPostCmdBinary(t, mux, oneEyeUID, 3, 0x4E, 0, 0) // join practice
	_ = radioPostCmdBinary(t, mux, oneEyeUID, 4, 0x41, 2, 0) // attempt unpair (arg1=0)
	stAfter := reqJSON(t, mux, http.MethodGet, "/v1/state", nil)
	_ = json.Unmarshal(stAfter.Body.Bytes(), &st)
	if st.Pilots[0].ELRSGogglesUID != oneEyeUID {
		t.Fatalf("expected Director-assigned ELRSGogglesUID %q preserved on sign-out when auth is ON, got %q",
			oneEyeUID, st.Pilots[0].ELRSGogglesUID)
	}

	// 5. Once the admin creates a new pilot profile in SlapRF with that pilot's ELRS binding phrase,
	//    polling Page 0x1C immediately resolves uidBound=true and their callsign so they can sign right in!
	newPilotPhrase := "skywalkerfpvphrase"
	createPilotRec := reqJSON(t, mux, http.MethodPost, "/v1/pilots", map[string]any{
		"callsign":          "Skywalker",
		"elrsGogglesPhrase": newPilotPhrase,
	})
	if createPilotRec.Code != http.StatusCreated && createPilotRec.Code != http.StatusOK {
		t.Fatalf("POST /v1/pilots = %d: %s", createPilotRec.Code, createPilotRec.Body.String())
	}
	stWithNew := reqJSON(t, mux, http.MethodGet, "/v1/state", nil)
	_ = json.Unmarshal(stWithNew.Body.Bytes(), &st)
	skyUID := st.Pilots[len(st.Pilots)-1].ELRSGogglesUID
	if len(skyUID) != 12 {
		t.Fatalf("expected derived 12-hex UID for Skywalker, got %q", skyUID)
	}
	reqSky := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1C&o=128&cid=fly-auth2", nil)
	reqSky.Header.Set("X-SlapRF-UID", skyUID)
	recSky := httptest.NewRecorder()
	mux.ServeHTTP(recSky, reqSky)
	pktSky := recSky.Body.Bytes()
	if (pktSky[2]&0x04) == 0 || !strings.HasPrefix(string(pktSky[8:16]), "Skywalke") {
		t.Fatalf("expected newly added pilot with binding phrase to immediately resolve uidBound=1 ('Skywalke'), got flags=0x%02X name=%q",
			pktSky[2], string(pktSky[8:16]))
	}
}

func TestRadioBFFUnifiedEventsRequiresLiveUnpausedEventForPilots(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	srv := api.NewServer(simEng, sim, laprf.NewServer(simEng), simEng)
	h := srv.Handler()

	const pilotUID = "44F381E29B0D"
	const dirUID = "122233445501"

	_ = reqJSON(t, h, http.MethodPatch, "/v1/radio-link/config", map[string]any{
		"enabled":             true,
		"allowPilotSelfClaim": true,
	})
	st0 := decodeState(t, reqJSON(t, h, http.MethodGet, "/v1/state", nil))
	bindUID := func(slot int, uidHex string) {
		p := st0.Pilots[slot-1]
		res := reqJSON(t, h, http.MethodPut, "/v1/pilots/"+string(rune('0'+slot)), map[string]any{
			"callsign":       p.Callsign,
			"enabled":        true,
			"band":           p.Band,
			"channel":        p.Channel,
			"enterThreshold": p.EnterThreshold,
			"exitThreshold":  p.ExitThreshold,
			"elrsGogglesUid": uidHex,
			"elrsRadioUid":   uidHex,
		})
		if res.Code != http.StatusOK {
			t.Fatalf("bind UID on pilot %d failed: %d %s", slot, res.Code, res.Body.String())
		}
	}
	bindUID(1, "12:22:33:44:55:01")
	bindUID(2, "44:F3:81:E2:9B:0D")
	_ = reqJSON(t, h, http.MethodPut, "/v1/radio-link/roles", map[string]any{
		"globalDirectorSlots": []int{1},
	})

	// 1. Pause the default boot practice session and create an unstarted Practice session ->
	//    all events on the server are now paused/unstarted, so Pilot sees hasActiveEvent=false (0x10 bit clear, total=0),
	//    while Director still sees the practice sessions so they can start or resume one!
	_ = reqJSON(t, h, http.MethodPost, "/v1/practice/sessions/current:pause", map[string]any{})
	_ = reqJSON(t, h, http.MethodPost, "/v1/practice/sessions", map[string]any{"name": "Evening Practice"})
	pUnstarted := radioPostPollBinary(t, h, pilotUID, 0x1C, 0x80)
	if (pUnstarted[2]&0x10) != 0 || pUnstarted[7] != 0 {
		t.Fatalf("expected paused+unstarted practices to report hasActiveEvent=0 & total=0 for pilot, got flags=0x%02X total=%d",
			pUnstarted[2], pUnstarted[7])
	}
	dUnstarted := radioPostPollBinary(t, h, dirUID, 0x1C, 0x80)
	if (dUnstarted[2]&0x01) == 0 || (dUnstarted[2]&0x10) != 0 || dUnstarted[7] == 0 {
		t.Fatalf("expected director to still see paused/unstarted practices with hasActiveEvent=0, got flags=0x%02X total=%d",
			dUnstarted[2], dUnstarted[7])
	}

	// 2. Start the Practice session -> Pilot AND Director both see hasActiveEvent=true (0x10 bit set).
	_ = reqJSON(t, h, http.MethodPost, "/v1/practice/sessions/current:start", map[string]any{"preemptOngoing": true})
	pLivePrac := radioPostPollBinary(t, h, pilotUID, 0x1C, 0x80)
	if (pLivePrac[2]&0x10) == 0 || pLivePrac[7] != 1 || (pLivePrac[2]&0x02) != 0 {
		t.Fatalf("expected live practice to report hasActiveEvent=1, total=1, opModeRace=0, got flags=0x%02X total=%d",
			pLivePrac[2], pLivePrac[7])
	}
	dLivePrac := radioPostPollBinary(t, h, dirUID, 0x1C, 0x80)
	if (dLivePrac[2]&0x01) == 0 || (dLivePrac[2]&0x10) == 0 || dLivePrac[7] == 0 {
		t.Fatalf("expected director to also see hasActiveEvent=1 during live practice, got flags=0x%02X total=%d",
			dLivePrac[2], dLivePrac[7])
	}

	// 3. Pause the Practice session -> Pilot and Director immediately see hasActiveEvent=false!
	_ = reqJSON(t, h, http.MethodPost, "/v1/practice/sessions/current:pause", map[string]any{})
	pPausedPrac := radioPostPollBinary(t, h, pilotUID, 0x1C, 0x80)
	if (pPausedPrac[2]&0x10) != 0 || pPausedPrac[7] != 0 {
		t.Fatalf("expected paused practice to report hasActiveEvent=0 & total=0 for pilot, got flags=0x%02X total=%d",
			pPausedPrac[2], pPausedPrac[7])
	}
	dPausedPrac := radioPostPollBinary(t, h, dirUID, 0x1C, 0x80)
	if (dPausedPrac[2]&0x01) == 0 || (dPausedPrac[2]&0x10) != 0 {
		t.Fatalf("expected director to see hasActiveEvent=0 when practice is paused, got flags=0x%02X",
			dPausedPrac[2])
	}

	// 4. Create, generate, start, and pause a Race -> while live, Pilot sees hasActiveEvent=true & opModeRace=1;
	//    once paused (so both Practice and Race are paused), Pilot immediately sees hasActiveEvent=false!
	raceRec := reqJSON(t, h, http.MethodPost, "/v1/race/sessions", map[string]any{
		"name": "Friday Night Bracket",
	})
	var created struct {
		RaceState struct {
			RaceID string `json:"raceId"`
		} `json:"raceState"`
	}
	_ = json.Unmarshal(raceRec.Body.Bytes(), &created)
	raceID := created.RaceState.RaceID
	if raceID == "" {
		t.Fatalf("expected created raceId")
	}
	for slot := 1; slot <= 4; slot++ {
		_ = reqJSON(t, h, http.MethodPatch, "/v1/race/sessions/"+raceID+"/pilots/"+itoaTest(slot), map[string]any{
			"checkedIn":  true,
			"attendance": "active",
		})
	}
	cfgRaceRec := reqJSON(t, h, http.MethodPut, "/v1/race/sessions/"+raceID+"/config", map[string]any{
		"generate": true,
		"config": map[string]any{
			"eventName":     "Friday Night Bracket",
			"structure":     "single_stage",
			"mainFormat":    "double_elimination",
			"pilotsPerHeat": 4,
			"targetLaps":    3,
			"timeLimitSec":  120,
		},
	})
	if cfgRaceRec.Code != http.StatusOK {
		t.Fatalf("PUT /v1/race/sessions/%s/config = %d: %s", raceID, cfgRaceRec.Code, cfgRaceRec.Body.String())
	}
	startRec := reqJSON(t, h, http.MethodPost, "/v1/race/sessions/"+raceID+":start", map[string]any{"preemptOngoing": true})
	if startRec.Code != http.StatusOK {
		t.Fatalf("POST /v1/race/sessions/%s:start = %d: %s", raceID, startRec.Code, startRec.Body.String())
	}
	pLiveRace := radioPostPollBinary(t, h, pilotUID, 0x1C, 0x80)
	if (pLiveRace[2]&0x10) == 0 || pLiveRace[7] != 1 || (pLiveRace[2]&0x02) == 0 {
		t.Fatalf("expected live race to report hasActiveEvent=1, total=1, opModeRace=1, got flags=0x%02X total=%d",
			pLiveRace[2], pLiveRace[7])
	}

	_ = reqJSON(t, h, http.MethodPost, "/v1/race/sessions/"+raceID+":pause", map[string]any{})
	pPausedBoth := radioPostPollBinary(t, h, pilotUID, 0x1C, 0x80)
	if (pPausedBoth[2]&0x10) != 0 || pPausedBoth[7] != 0 {
		t.Fatalf("expected paused race + paused practice to report hasActiveEvent=0 & total=0 for pilot, got flags=0x%02X total=%d",
			pPausedBoth[2], pPausedBoth[7])
	}
}

func TestRadioAndMobileLinkCoexistencePreservesRadioClaimFilter(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	srv := api.NewServer(simEng, sim, laprf.NewServer(simEng), simEng)
	h := srv.Handler()

	_ = reqJSON(t, h, http.MethodPatch, "/v1/radio-link/config", map[string]any{
		"enabled":             true,
		"mobileEnabled":       true,
		"allowPilotSelfClaim": true,
	})

	sharedUID := "44:F3:81:E2:9B:0D"
	_ = reqJSON(t, h, http.MethodPut, "/v1/pilots/1", map[string]any{
		"callsign":       "OneEye",
		"band":           1,
		"channel":        4,
		"enabled":        true,
		"elrsGogglesUid": sharedUID,
		"elrsRadioUid":   sharedUID,
	})
	_ = reqJSON(t, h, http.MethodPut, "/v1/pilots/2", map[string]any{
		"callsign": "Knife",
		"band":     1,
		"channel":  1,
		"enabled":  true,
	})
	_ = reqJSON(t, h, http.MethodPut, "/v1/pilots/3", map[string]any{
		"callsign": "FAERRY",
		"band":     1,
		"channel":  2,
		"enabled":  true,
	})

	// 1. Physical Color TX16S radio (no cid) taps "Not me" -> enters Page 0x1A and filters by "Knif".
	filterCmd := append([]byte{'S', 0x12, 1, 0x4D, 0, 0}, []byte("Knif")...)
	reqFilter := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=26&o=128", bytes.NewReader(filterCmd))
	reqFilter.Header.Set("Content-Type", "application/octet-stream")
	reqFilter.Header.Set("X-SlapRF-UID", sharedUID)
	recFilter := httptest.NewRecorder()
	h.ServeHTTP(recFilter, reqFilter)
	pktFiltered := recFilter.Body.Bytes()
	if len(pktFiltered) != api.RadioDirectorFrameLen || pktFiltered[1] != 0x1A || pktFiltered[4] != 1 {
		t.Fatalf("expected physical radio filter 'K' to return 1 matching pilot ('Knife'), got page=0x%02X total=%d",
			pktFiltered[1], pktFiltered[4])
	}

	// 2. Simultaneously, Mobile Link on the pilot's phone (same UID, cid=fly-phone-1) polls 0x1C (unified status every 1.2s)
	//    and 0x15 (My Practice) in the background, and even signs out via 0x41.
	reqFlyStatus := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=28&o=128&cid=fly-phone-1", nil)
	reqFlyStatus.Header.Set("X-SlapRF-UID", sharedUID)
	recFlyStatus := httptest.NewRecorder()
	h.ServeHTTP(recFlyStatus, reqFlyStatus)
	if recFlyStatus.Code != http.StatusOK {
		t.Fatalf("Mobile Link 0x1C poll failed: %d", recFlyStatus.Code)
	}

	flySignOut := []byte{'S', 0x12, 2, 0x41, 2, 0x02}
	reqFlyOut := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?cid=fly-phone-1", bytes.NewReader(flySignOut))
	reqFlyOut.Header.Set("Content-Type", "application/octet-stream")
	reqFlyOut.Header.Set("X-SlapRF-UID", sharedUID)
	recFlyOut := httptest.NewRecorder()
	h.ServeHTTP(recFlyOut, reqFlyOut)

	// 3. One second later, the physical Color TX16S radio polls Page 0x1A (o=0x80) again:
	//    its "K" filter MUST still be intact (total == 1, "Knife"), NOT overwritten by Mobile Link's 0x1C poll!
	reqRadioPoll := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=26&o=128", nil)
	reqRadioPoll.Header.Set("X-SlapRF-UID", sharedUID)
	recRadioPoll := httptest.NewRecorder()
	h.ServeHTTP(recRadioPoll, reqRadioPoll)
	pktAfter := recRadioPoll.Body.Bytes()
	if len(pktAfter) != api.RadioDirectorFrameLen || pktAfter[1] != 0x1A || pktAfter[4] != 1 {
		t.Fatalf("Mobile Link 0x1C poll clobbered physical radio's 0x1A filter: expected total=1 ('Knife'), got page=0x%02X total=%d",
			pktAfter[1], pktAfter[4])
	}
	if !strings.HasPrefix(string(pktAfter[10:15]), "Knife") {
		t.Fatalf("expected filtered pilot 'Knife', got %q", string(pktAfter[10:20]))
	}

	// 4. When the physical radio ITSELF returns to Step 2/3 (Page 0x1C), its own stale filter IS cleared.
	_ = radioPostPollBinary(t, h, sharedUID, 0x1C, 0x80)
	reqRadioUnfiltered := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=26&o=128", nil)
	reqRadioUnfiltered.Header.Set("X-SlapRF-UID", sharedUID)
	recRadioUnfiltered := httptest.NewRecorder()
	h.ServeHTTP(recRadioUnfiltered, reqRadioUnfiltered)
	pktUnfiltered := recRadioUnfiltered.Body.Bytes()
	if pktUnfiltered[4] < 3 {
		t.Fatalf("expected physical radio returning to 0x1C to clear its own 0x1A filter (total>=3), got total=%d", pktUnfiltered[4])
	}
}

type signalsPerfTestSub struct {
	lapEvents       int
	practiceEvents  int
	radioLinkEvents int
}

func (s *signalsPerfTestSub) OnTelemetryFrame(domain.TimerTelemetryFrame)                     {}
func (s *signalsPerfTestSub) OnGateCrossing(domain.GateCrossingEvent)                         {}
func (s *signalsPerfTestSub) OnDetectionFiltered(domain.FilteredDetection)                    {}
func (s *signalsPerfTestSub) OnLapCompleted(domain.LapRecord, []domain.PilotTrackSummary)     { s.lapEvents++ }
func (s *signalsPerfTestSub) OnConfigUpdated([]domain.PilotSlot, []domain.TrackGate)          {}
func (s *signalsPerfTestSub) OnRaceUpdated(domain.RaceTournamentState, domain.EventManagerState, *domain.RaceAnnouncement) {
}
func (s *signalsPerfTestSub) OnPracticeUpdated(domain.PracticeManagerState) { s.practiceEvents++ }
func (s *signalsPerfTestSub) OnRadioLinkUpdated(domain.RadioLinkSnapshot, string) {
	s.radioLinkEvents++
}

func TestPracticeLapDeltaAvoidsFullPracticeBroadcastTraceTailQueryAndLinkSlotIsolation(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	sim.SetRunning(true)
	srv := api.NewServer(simEng, sim, laprf.NewServer(simEng), simEng)
	h := srv.Handler()

	en := true
	const sharedUID = "44F381E29B0D"
	_ = simEng.UpdateRadioLinkConfig(tracker.RadioLinkConfigPatch{
		Enabled:       &en,
		MobileEnabled: &en,
	})
	pilots, _, _, _, _ := simEng.StateSnapshot()
	p0 := pilots[0]
	p0.Callsign = "FAERRY"
	p0.Enabled = true
	p0.Band = domain.BandRaceband
	p0.Channel = 1
	p0.FrequencyMHz = 5658
	p0.EnterThreshold = -55
	p0.ExitThreshold = -65
	p0.ELRSRadioUID = sharedUID
	if err := simEng.UpdatePilotSlot(p0); err != nil {
		t.Fatalf("UpdatePilotSlot: %v", err)
	}

	sub := &signalsPerfTestSub{}
	simEng.Subscribe(sub)

	// 1. Coexisting physical radio on "Not me" (slotIndex=0) + signed-in Mobile Link (slotIndex=1)
	//    must NOT ping-pong `OnRadioLinkUpdated` on steady-state polls!
	simEng.RecordRadioHandsetPollHost(sharedUID, 0, 0x1A, "Switch Pilot", "192.168.1.50", "", false, false)
	simEng.RecordRadioCompanionPoll(sharedUID, 1, 0x12, "Practice Pilot", "192.168.1.60", true)
	afterInitial := sub.radioLinkEvents
	for i := 0; i < 5; i++ {
		simEng.RecordRadioHandsetPollHost(sharedUID, 0, 0x1A, "Switch Pilot", "192.168.1.50", "", false, false)
		simEng.RecordRadioCompanionPoll(sharedUID, 1, 0x12, "Practice Pilot", "192.168.1.60", true)
	}
	if sub.radioLinkEvents != afterInitial {
		t.Fatalf("coexisting radio (slot=0) and mobile (slot=1) steady-state polls ping-ponged OnRadioLinkUpdated: got %d extra broadcasts, want 0",
			sub.radioLinkEvents-afterInitial)
	}

	// 2. Simulate a full course lap across all assigned gates in Practice:
	//    `OnLapCompleted` MUST fire (`lapEvents == 1`) with active session Laps & Summaries updated,
	//    while `OnPracticeUpdated` (`practiceEvents`) MUST remain 0 (no multi-MB full-session broadcast per lap!).
	_, gates, _, _, _ := simEng.StateSnapshot()
	if len(gates) == 0 || gates[0].AssignedTimerID == 0 {
		t.Fatalf("expected default course gates with assigned timers, got %+v", gates)
	}
	sub.lapEvents = 0
	sub.practiceEvents = 0
	var seq uint32
	feedPass := func(timerID uint8, baseTsUs uint64) {
		var rssi [domain.MaxPilotPoolSize]float32
		for k := range rssi {
			rssi[k] = -90
		}
		for step := 0; step < 30; step++ {
			seq++
			ts := baseTsUs + uint64(step)*20_000
			v := float32(-90)
			if step >= 8 && step <= 18 {
				v = -30
			}
			rssi[0] = v
			simEng.IngestTelemetryFrame(domain.TimerTelemetryFrame{
				TimerID:       timerID,
				SeqNum:        seq,
				TimestampUs:   ts,
				RSSI:          rssi,
				NoiseFloorDbm: -91,
			})
		}
	}
	curTs := uint64(10_000_000)
	for _, g := range gates {
		feedPass(g.AssignedTimerID, curTs)
		curTs += 3_500_000
	}
	feedPass(gates[0].AssignedTimerID, curTs)
	if sub.lapEvents != 1 {
		t.Fatalf("expected 1 OnLapCompleted delta event, got %d", sub.lapEvents)
	}
	if sub.practiceEvents != 0 {
		t.Fatalf("expected 0 redundant OnPracticeUpdated broadcasts on routine lap completion, got %d", sub.practiceEvents)
	}
	ps := simEng.PracticeSnapshot()
	var activeLaps int
	for _, sess := range ps.Sessions {
		if sess.SessionID == ps.ActiveSessionID {
			activeLaps = len(sess.Laps)
		}
	}
	if activeLaps == 0 {
		t.Fatalf("expected active PracticeSession to retain recorded lap incrementally")
	}

	// 3. Verify `GET /v1/practice/sessions/{id}/trace?tailSec=5&maxFrames=500` honors window & frame cap.
	reqTrace := httptest.NewRequest(
		http.MethodGet,
		"/v1/practice/sessions/"+ps.ActiveSessionID+"/trace?tailSec=5&maxFrames=500",
		nil,
	)
	recTrace := httptest.NewRecorder()
	h.ServeHTTP(recTrace, reqTrace)
	if recTrace.Code != http.StatusOK {
		t.Fatalf("GET /trace?tailSec=5&maxFrames=500 failed: status=%d body=%s", recTrace.Code, recTrace.Body.String())
	}
	var traceResp api.SessionTraceResponse
	if err := json.Unmarshal(recTrace.Body.Bytes(), &traceResp); err != nil {
		t.Fatalf("decode SessionTraceResponse: %v", err)
	}
	if traceResp.SampleCount <= 0 || traceResp.SampleCount > 500 {
		t.Fatalf("expected windowed trace sampleCount in 1..500, got %d", traceResp.SampleCount)
	}
}

func itoaTest(v int) string {
	if v == 0 {
		return "0"
	}
	var buf [12]byte
	i := len(buf)
	for v > 0 {
		i--
		buf[i] = byte('0' + v%10)
		v /= 10
	}
	return string(buf[i:])
}

func radReqOr(r *http.Request) *http.Request { return r }
