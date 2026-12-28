package api

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"slaprf/internal/domain"
	"slaprf/internal/ingest"
	"slaprf/internal/laprf"
	"slaprf/internal/tracker"
)

func queueTestSend(t *testing.T, mux http.Handler, uid string, page string, seq uint8, cmd, a0, a1 uint8, extra string) []byte {
	t.Helper()
	body := []byte{'S', 0x12, seq, cmd, a0, a1}
	body = append(body, []byte(extra)...)
	req := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p="+page, bytes.NewReader(body))
	req.Header.Set("X-SlapRF-UID", uid)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec.Body.Bytes()
}

func queueTestGet(t *testing.T, mux http.Handler, uid, query string) []byte {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?"+query, nil)
	req.Header.Set("X-SlapRF-UID", uid)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	return rec.Body.Bytes()
}

func pilotUpcomingHeats(rs *domain.RaceTournamentState, slot int) []string {
	var out []string
	for _, h := range rs.Heats {
		if !isHeatEditableForSelfSlot(&h) {
			continue
		}
		for _, st := range h.Seats {
			if st.PilotSlotIndex == slot {
				out = append(out, h.ID)
			}
		}
	}
	return out
}

func TestRadioBFFPilotQueueJoinSwitchLeaveAndReady(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	post := func(method, path, body string) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		mux.ServeHTTP(httptest.NewRecorder(), req)
	}
	post(http.MethodPost, "/v1/race/sessions", `{"name":"ZippyQ Night"}`)
	post(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	post(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"ZippyQ Night","mainFormat":"open_qualifier","pilotsPerHeat":4}}`)

	uids := map[int]string{}
	var seq uint8 = 1
	for slot := 2; slot <= 6; slot++ {
		uids[slot] = "00:AA:BB:CC:01:0" + string(rune('0'+slot))
		queueTestSend(t, mux, uids[slot], "0x1A", seq, 0x40, uint8(slot), 0, "")
		seq++
	}

	// Pilots 3..6 tap I'M READY first (fills heat 1), then pilot 2 taps I'M READY (lands alone in heat 2).
	for _, slot := range []int{3, 4, 5, 6, 2} {
		pkt := queueTestSend(t, mux, uids[slot], "0x17", seq, 0x42, 0, 0, "")
		seq++
		if len(pkt) == RadioDirectorFrameLen && pkt[1] == radioPageError {
			t.Fatalf("I'M READY for slot %d returned error frame: %q", slot, string(pkt))
		}
	}
	rs := simEng.RaceSnapshot()
	if !isRaceOpenQualifier(&rs) {
		t.Fatalf("expected Open Qualifier race")
	}
	for _, slot := range []int{2, 3, 4, 5, 6} {
		if got := pilotUpcomingHeats(&rs, slot); len(got) != 1 {
			t.Fatalf("slot %d expected exactly 1 upcoming heat after I'M READY, got %v", slot, got)
		}
	}
	p2Heat := pilotUpcomingHeats(&rs, 2)[0]
	p3Heat := pilotUpcomingHeats(&rs, 3)[0]
	if p2Heat == p3Heat {
		t.Fatalf("expected pilot 2 to overflow into a second heat, both in %s", p2Heat)
	}

	// Paged QUEUE frame: Open Qualifier + self-join + queued flags, pilot 2's row marked.
	frame := queueTestGet(t, mux, uids[2], "p=0x18&o=128")
	if len(frame) != RadioDirectorFrameLen || frame[1] != radioPageRacePilotBoard {
		t.Fatalf("unexpected 0x18 paged frame: % x", frame)
	}
	if frame[2]&0x80 == 0 || frame[2]&0x01 == 0 || frame[2]&0x10 == 0 {
		t.Fatalf("expected paged+OQ+queued flags, got 0x%02x", frame[2])
	}
	if frame[3] < 2 || frame[5] == 255 {
		t.Fatalf("expected >=2 rows and a myRel, got total=%d myRel=%d", frame[3], frame[5])
	}

	// Pilot 6 leaves heat 1 -> opens a seat there.
	queueTestSend(t, mux, uids[6], "0x18", seq, 0x46, 0, 0, "")
	seq++
	rs = simEng.RaceSnapshot()
	if got := pilotUpcomingHeats(&rs, 6); len(got) != 0 {
		t.Fatalf("expected pilot 6 out of all upcoming heats after LEAVE, got %v", got)
	}
	openSeat := 0
	var p3Label string
	for _, h := range rs.Heats {
		if h.ID == p3Heat {
			p3Label = h.ShortLabel
			for si, st := range h.Seats {
				if st.PilotSlotIndex == 0 && st.Feeder == nil {
					openSeat = si + 1
					break
				}
			}
		}
	}
	if openSeat == 0 {
		t.Fatalf("expected an open seat in %s after pilot 6 left", p3Heat)
	}

	// Pilot 2 switches into heat 1's open seat by LABEL (its own heat 2 becomes empty and is deleted,
	// shifting the schedule). Pilot 2 must end up ONLY in heat 1.
	pkt := queueTestSend(t, mux, uids[2], "0x18", seq, 0x45, 255, uint8(openSeat), p3Label)
	seq++
	if len(pkt) == RadioDirectorFrameLen && pkt[1] == radioPageError {
		t.Fatalf("switch seat returned error frame: %q", string(pkt))
	}
	rs = simEng.RaceSnapshot()
	if got := pilotUpcomingHeats(&rs, 2); len(got) != 1 || got[0] != p3Heat {
		t.Fatalf("expected pilot 2 only in %s after switching, got %v", p3Heat, got)
	}

	// LEAVE must remove pilot 2 completely (never restore the previous seat).
	queueTestSend(t, mux, uids[2], "0x18", seq, 0x46, 0, 0, "")
	seq++
	rs = simEng.RaceSnapshot()
	if got := pilotUpcomingHeats(&rs, 2); len(got) != 0 {
		t.Fatalf("expected pilot 2 in no upcoming heats after LEAVE, got %v", got)
	}

	// I'M READY toggles: queue up, then tap again to leave.
	queueTestSend(t, mux, uids[2], "0x17", seq, 0x42, 0, 0, "")
	seq++
	rs = simEng.RaceSnapshot()
	if got := pilotUpcomingHeats(&rs, 2); len(got) != 1 {
		t.Fatalf("expected I'M READY to queue pilot 2 into exactly 1 heat, got %v", got)
	}
	main := queueTestGet(t, mux, uids[2], "p=0x17&o=0")
	if main[2]&0x80 == 0 {
		t.Fatalf("expected main page queued flag (bit7), got 0x%02x", main[2])
	}
	queueTestSend(t, mux, uids[2], "0x17", seq, 0x42, 0, 0, "")
	seq++
	rs = simEng.RaceSnapshot()
	if got := pilotUpcomingHeats(&rs, 2); len(got) != 0 {
		t.Fatalf("expected second I'M READY tap to leave the queue, got %v", got)
	}
}

func TestRadioBFFPilotQueueFixedBracketIsReadOnly(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	post := func(method, path, body string) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		mux.ServeHTTP(httptest.NewRecorder(), req)
	}
	post(http.MethodPost, "/v1/race/sessions", `{"name":"Bracket Day"}`)
	post(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	post(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"Bracket Day","mainFormat":"double_elimination","pilotsPerHeat":4}}`)

	uid := "00:AA:BB:CC:02:02"
	queueTestSend(t, mux, uid, "0x1A", 1, 0x40, 2, 0, "")

	frame := queueTestGet(t, mux, uid, "p=0x18&o=128")
	if frame[2]&0x80 == 0 || frame[2]&0x01 != 0 || frame[2]&0x02 != 0 {
		t.Fatalf("expected read-only fixed schedule flags, got 0x%02x", frame[2])
	}
	if frame[3] == 0 {
		t.Fatalf("expected fixed bracket schedule rows")
	}
	// No row may be marked joinable in a fixed bracket.
	if frame[9]&0x88 != 0 {
		t.Fatalf("expected no joinable rows in fixed bracket, nibbles=0x%02x", frame[9])
	}
	rsBefore := simEng.RaceSnapshot()
	pkt := queueTestSend(t, mux, uid, "0x18", 2, 0x45, 0, 1, rsBefore.Heats[0].ShortLabel)
	if len(pkt) != RadioDirectorFrameLen || pkt[1] != radioPageError {
		t.Fatalf("expected FIXED BRACKET error frame on JOIN_CELL, got page 0x%02x", pkt[1])
	}
	pkt = queueTestSend(t, mux, uid, "0x18", 3, 0x46, 0, 0, "")
	if len(pkt) != RadioDirectorFrameLen || pkt[1] != radioPageError {
		t.Fatalf("expected FIXED BRACKET error frame on LEAVE, got page 0x%02x", pkt[1])
	}
}

func TestRadioBFFPilotQueueDuplicateSeqAndExplicitIntentNeverUnqueues(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	post := func(method, path, body string) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		mux.ServeHTTP(httptest.NewRecorder(), req)
	}
	post(http.MethodPost, "/v1/race/sessions", `{"name":"TX16S Queue Reliability"}`)
	post(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	post(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"TX16S Queue Reliability","mainFormat":"open_qualifier","pilotsPerHeat":4}}`)
	post(http.MethodPost, "/v1/race/sessions/current/rounds/stage1-open-qual/heats", `{}`)

	uid := "44:F3:81:E2:9B:0D"
	queueTestSend(t, mux, uid, "0x1A", 1, 0x40, 2, 0, "")

	rs0 := simEng.RaceSnapshot()
	if len(rs0.Heats) == 0 {
		t.Fatalf("expected initial Open Qualifier heat")
	}
	lbl := rs0.Heats[0].ShortLabel

	// 1. Concurrent duplicate retries with the SAME seq=10 on legacy toggle JOIN_CELL must never toggle IN -> OUT!
	done := make(chan []byte, 2)
	for k := 0; k < 2; k++ {
		go func() {
			body := []byte{'S', 0x12, 10, 0x45, 255, 1}
			body = append(body, []byte(lbl)...)
			req := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x17&o=128", bytes.NewReader(body))
			req.Header.Set("X-SlapRF-UID", uid)
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, req)
			done <- rec.Body.Bytes()
		}()
	}
	respA := <-done
	respB := <-done
	if len(respA) != RadioDirectorFrameLen || respA[1] != radioPageRacePilotBoard {
		t.Fatalf("expected POST on p=0x17&o=128 to return 0x18 Queue schedule frame immediately, got 0x%02x", respA[1])
	}
	if len(respB) != RadioDirectorFrameLen || respB[6] != 10 {
		t.Fatalf("expected ackSeq=10 on concurrent retry, got %d", respB[6])
	}
	rs1 := simEng.RaceSnapshot()
	if got := pilotUpcomingHeats(&rs1, 2); len(got) != 1 {
		t.Fatalf("concurrent retries of same seq=10 must keep pilot seated in 1 heat, got %v", got)
	}

	// 2. Explicit JOIN flag (0x40 | seat 1) with a NEW seq=11 must be idempotent (never dequeue!).
	queueTestSend(t, mux, uid, "0x18&o=128", 11, 0x45, 255, 0x40|1, lbl)
	rs2 := simEng.RaceSnapshot()
	if got := pilotUpcomingHeats(&rs2, 2); len(got) != 1 {
		t.Fatalf("explicit JOIN (0x40) on already-owned seat must stay seated, got %v", got)
	}

	// 3. Explicit READY-JOIN (cmd=0x42, arg0=1) with NEW seq=12 must also stay seated.
	queueTestSend(t, mux, uid, "0x17", 12, 0x42, 1, 0, "")
	rs3 := simEng.RaceSnapshot()
	if got := pilotUpcomingHeats(&rs3, 2); len(got) != 1 {
		t.Fatalf("explicit READY-JOIN (arg0=1) when already queued must stay seated, got %v", got)
	}

	// 4. Explicit LEAVE flag (0x80 | seat 1) removes the pilot, and repeating explicit LEAVE with seq=14 stays unseated.
	queueTestSend(t, mux, uid, "0x18&o=128", 13, 0x45, 255, 0x80|1, lbl)
	queueTestSend(t, mux, uid, "0x18&o=128", 14, 0x45, 255, 0x80|1, lbl)
	rs4 := simEng.RaceSnapshot()
	if got := pilotUpcomingHeats(&rs4, 2); len(got) != 0 {
		t.Fatalf("explicit LEAVE (0x80) must leave pilot unseated, got %v", got)
	}
}

func TestRadioBFFOpenQualQueueHidesOldUnconfirmedFinishedHeats(t *testing.T) {
	rs := domain.RaceTournamentState{
		RaceID:           "race-oq-test",
		ActiveStageIndex: 1,
		ActiveHeatID:     "OQ-6",
		Stages: []domain.RaceStage{
			{ID: "stage-1", Index: 1, Format: domain.FormatOpenQualifier},
		},
		Heats: []domain.RaceHeat{
			{ID: "OQ-1", ShortLabel: "OQ-H1", StageIndex: 1, StageFormat: domain.FormatOpenQualifier, State: domain.HeatConfirmed},
			{ID: "OQ-2", ShortLabel: "OQ-H2", StageIndex: 1, StageFormat: domain.FormatOpenQualifier, State: domain.HeatFinished},
			{ID: "OQ-3", ShortLabel: "OQ-H3", StageIndex: 1, StageFormat: domain.FormatOpenQualifier, State: domain.HeatConfirmed},
			{ID: "OQ-4", ShortLabel: "OQ-H4", StageIndex: 1, StageFormat: domain.FormatOpenQualifier, State: domain.HeatConfirmed},
			{ID: "OQ-5", ShortLabel: "OQ-H5", StageIndex: 1, StageFormat: domain.FormatOpenQualifier, State: domain.HeatConfirmed},
			{ID: "OQ-6", ShortLabel: "OQ-H6", StageIndex: 1, StageFormat: domain.FormatOpenQualifier, State: domain.HeatFinished},
			{ID: "OQ-7", ShortLabel: "OQ-H7", StageIndex: 1, StageFormat: domain.FormatOpenQualifier, State: domain.HeatReady},
		},
	}
	heats := orderedRadioRaceHeats(&rs)
	if start := radioPilotQueueListStart(&rs, heats, true); start != 5 {
		t.Fatalf("expected Open Qualifier Queue tab to start at active OQ-6 (index 5), not old finished OQ-2; got %d", start)
	}
}

func TestRadioBFFOpenQualQueueHidesConfirmedHeatWhenNextIsEmptyWaiting(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	uid := "B4:00:DB:16:93:19"
	call := func(method, path, body string) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code >= 400 {
			t.Fatalf("%s %s failed: %d %s", method, path, rec.Code, rec.Body.String())
		}
	}
	call(http.MethodPut, "/v1/timing/mode", `{"mode":"race"}`)
	call(http.MethodPost, "/v1/race/sessions", `{"name":"OQ Confirmed Filter"}`)
	call(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	call(http.MethodPost, "/v1/race/sessions/current:applyTemplate", `{"templateId":"open_qualifier","pilotsPerHeat":4}`)
	call(http.MethodPost, "/v1/race/sessions/current/rounds/stage1-open-qual/heats", `{}`)
	call(http.MethodPost, "/v1/race/sessions/current/rounds/stage1-open-qual/heats", `{}`)
	call(http.MethodPost, "/v1/race/sessions/current/rounds/stage1-open-qual/heats", `{}`)
	queueTestSend(t, mux, uid, "0x1A", 1, 0x40, 1, 3, "")

	// Join Heat 1 Seat 3 via 0x45: must NOT mark pilot Ready until explicit 0x42 READY UP.
	rs0 := simEng.RaceSnapshot()
	h1Label := rs0.Heats[0].ShortLabel
	h2Label := rs0.Heats[1].ShortLabel
	queueTestSend(t, mux, uid, "0x18&o=128", 2, 0x45, 255, 0x40|3, h1Label)
	if srv.isSeatReady(rs0.Heats[0].ID, 1) {
		t.Fatalf("expected 0x45 seat claim to leave pilot unready until explicit READY UP")
	}
	queueTestSend(t, mux, uid, "0x17", 3, 0x42, 1, 1, "")
	if !srv.isSeatReady(rs0.Heats[0].ID, 1) {
		t.Fatalf("expected 0x42 READY UP (arg0=1,arg1=1) to mark pilot Ready on staged heat")
	}

	// Start, record 3 laps in Heat 1, and stop Heat 1 (into Review, BEFORE Confirm!):
	// Page 0x17 must already report Best 3-Consecutive (pkt[24:26]) and Fastest Lap (pkt[26:28]) while In Review!
	call(http.MethodPost, "/v1/race/sessions/current:start", `{"preemptOngoing":true}`)
	call(http.MethodPost, "/v1/race/sessions/current/heats/"+rs0.Heats[0].ID+":start", `{}`)
	call(http.MethodPost, "/v1/race/sessions/current/heats/"+rs0.Heats[0].ID+":stop", `{}`)
	baseUs := simEng.NowUs() + 2_000_000
	for _, offUs := range []uint64{0, 14_200_000, 28_900_000, 43_400_000} {
		call(http.MethodPost, "/v1/race/sessions/current/crossings", fmt.Sprintf(`{"gateId":1,"slotIndex":1,"timestampUs":%d,"peakRssiDbm":-45}`, baseUs+offUs))
	}
	revMain := queueTestGet(t, mux, uid, "p=0x17")
	if (revMain[47] & 0x02) == 0 {
		t.Fatalf("expected heatInReview bit (0x02) set on Page 0x17 before Confirm, got extFl=0x%02x", revMain[47])
	}
	got3Cs := binary.LittleEndian.Uint16(revMain[24:26])
	gotPbCs := binary.LittleEndian.Uint16(revMain[26:28])
	if gotPbCs == 0 || got3Cs == 0 {
		t.Fatalf("expected provisional Fastest Lap (%d cs) and Best 3-Consecutive (%d cs) populated on Page 0x17 while heat is In Review", gotPbCs, got3Cs)
	}
	call(http.MethodPost, "/v1/race/sessions/current/heats/"+rs0.Heats[0].ID+":confirm", `{}`)

	// Open Qualifier Queue (p=0x18&o=128) must hide confirmed Heat 1 and start at Heat 2 with curRel=255 (not green!).
	qFrame := queueTestGet(t, mux, uid, "p=0x18&o=128")
	if gotTot := int(qFrame[3]); gotTot != 2 {
		t.Fatalf("expected 2 upcoming heats (H2, H3) after H1 confirmed, got total=%d", gotTot)
	}
	if gotCur := qFrame[4]; gotCur != 255 {
		t.Fatalf("expected curRel=255 when remaining heats are empty HeatWaiting, got %d", gotCur)
	}
	row0Lbl := strings.TrimRight(string(qFrame[10:16]), "\x00 ")
	if row0Lbl != h2Label {
		t.Fatalf("expected first Queue row to be %q (not confirmed %q), got %q", h2Label, h1Label, row0Lbl)
	}
}

func TestRadioBFFStandingsFullNamesPage21(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	uid := "AA:BB:CC:DD:EE:01"
	post := func(method, path, body string) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		mux.ServeHTTP(httptest.NewRecorder(), req)
	}
	post(http.MethodPost, "/v1/pilots", `{"callsign":"CaptainVanover","channelCode":"R2"}`)
	queueTestSend(t, mux, uid, "0x1A", 1, 0x40, 1, 0, "")
	post(http.MethodPost, "/v1/race/sessions", `{"name":"Standings Test"}`)
	post(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	post(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"Standings Test","mainFormat":"double_elimination","pilotsPerHeat":4}}`)

	var gotNames []string
	for _, off := range []string{"0", "4", "8"} {
		frame := queueTestGet(t, mux, uid, "p=0x21&o="+off)
		if len(frame) != RadioDirectorFrameLen || frame[0] != 'S' || frame[1] != radioPageStandingsNames {
			t.Fatalf("expected 54-byte Page 0x21 frame, got len=%d p=0x%02x", len(frame), frame[1])
		}
		for r := 0; r < int(frame[3]); r++ {
			base := 6 + r*12
			gotNames = append(gotNames, strings.TrimRight(string(frame[base+1:base+12]), "\x00 "))
		}
	}
	foundLong, foundSwamp := false, false
	for _, n := range gotNames {
		if n == "CaptainVano" {
			foundLong = true
		}
		if n == "SwampDog" {
			foundSwamp = true
		}
	}
	if !foundLong || !foundSwamp {
		t.Fatalf("expected Page 0x21 to hydrate 11-char callsigns (CaptainVano, SwampDog), got %v", gotNames)
	}
}

func TestRadioBFFRacePilotMainDistinguishesPreHornCountdownFromRunningGo(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	uid := "AA:BB:CC:DD:EE:99"
	call := func(method, path, body string) {
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code >= 300 {
			t.Fatalf("%s %s failed (%d): %s", method, path, rec.Code, rec.Body.String())
		}
	}
	call(http.MethodPut, "/v1/timing/mode", `{"mode":"race"}`)
	call(http.MethodPost, "/v1/race/sessions", `{"name":"Countdown Test"}`)
	call(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	call(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"Countdown Test","mainFormat":"open_qualifier","pilotsPerHeat":4,"countdownSec":5}}`)
	queueTestSend(t, mux, uid, "0x1A", 1, 0x40, 1, 0, "")
	call(http.MethodPost, "/v1/race/sessions/current/stages/stage1/queue:enqueue", `{"pilotSlotIndex":1}`)
	call(http.MethodPost, "/v1/race/sessions/current:start", `{"preemptOngoing":true}`)

	rs0 := simEng.RaceSnapshot()
	if len(rs0.Heats) == 0 {
		t.Fatalf("expected generated heat")
	}
	call(http.MethodPost, "/v1/race/sessions/current/heats/"+rs0.Heats[0].ID+":start", `{}`)

	rsCount := simEng.RaceSnapshot()
	if rsCount.Heats[0].State != domain.HeatCountdown {
		t.Fatalf("expected HeatCountdown immediately after :start, got %s", rsCount.Heats[0].State)
	}
	cntFrame := queueTestGet(t, mux, uid, "p=0x17")
	if (cntFrame[2] & (1 << 3)) == 0 {
		t.Fatalf("expected live polling flag (bit 3) during HeatCountdown, got flags=0x%02x", cntFrame[2])
	}
	if (cntFrame[47] & 0x40) == 0 {
		t.Fatalf("expected extFl bit 0x40 (heatCountdown) set during pre-horn countdown, got extFl=0x%02x", cntFrame[47])
	}
	cntRem := binary.LittleEndian.Uint16(cntFrame[52:54])
	if cntRem == 0 || cntRem > 15 {
		t.Fatalf("expected countdown remaining seconds (1..15) in pkt[52:54], got %d", cntRem)
	}
}
