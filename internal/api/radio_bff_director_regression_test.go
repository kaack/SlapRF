package api

import (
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

func newDirectorTestServer(t *testing.T) (*tracker.Engine, http.Handler, func(method, path, body string)) {
	t.Helper()
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()
	post := func(method, path, body string) {
		t.Helper()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code >= 400 {
			t.Fatalf("%s %s failed (%d): %s", method, path, rec.Code, rec.Body.String())
		}
	}
	return simEng, mux, post
}

func decodeQueueFrameRows(pkt []byte) (start, queued, total uint8, rows []struct {
	name    string
	slot    uint8
	qState  uint8
	heatNum uint8
	packs   uint8
}) {
	start = pkt[3] & 0x7F
	queued = pkt[4]
	total = pkt[5]
	for r := 0; r < 4; r++ {
		b := 8 + r*11
		slot := pkt[b+7]
		if slot == 0 {
			continue
		}
		nm := strings.TrimRight(string(pkt[b:b+6]), "\x00 ")
		rows = append(rows, struct {
			name    string
			slot    uint8
			qState  uint8
			heatNum uint8
			packs   uint8
		}{
			name:    nm,
			slot:    slot,
			qState:  pkt[b+8],
			heatNum: pkt[b+9],
			packs:   pkt[b+10],
		})
	}
	return start, queued, total, rows
}

func decodeRosterFrameRows(pkt []byte) (start, checkedIn, total uint8, rows []struct {
	name   string
	slot   uint8
	att    uint8
	seated bool
}) {
	start = pkt[3] & 0x7F
	checkedIn = pkt[4]
	total = pkt[5]
	for r := 0; r < 4; r++ {
		b := 8 + r*11
		slot := pkt[b+7]
		if slot == 0 {
			continue
		}
		nm := strings.TrimRight(string(pkt[b:b+6]), "\x00 ")
		rawAtt := pkt[b+8]
		rows = append(rows, struct {
			name   string
			slot   uint8
			att    uint8
			seated bool
		}{
			name:   nm,
			slot:   slot,
			att:    rawAtt & 0x0F,
			seated: (rawAtt & 0x40) != 0,
		})
	}
	return start, checkedIn, total, rows
}

// TestRadioBFFDirectorFlightQueuePaginationAndStates guards against:
// 1. Open Qualifier bit (0x08) in Page 0x11 corrupting phase or missing on OQ races.
// 2. Odd/even chunk pagination gaps in Director Flight Queue (Page 0x12, o=1..N).
func TestRadioBFFDirectorFlightQueuePaginationAndStates(t *testing.T) {
	simEng, mux, post := newDirectorTestServer(t)

	// Create 11 pilots total so Flight Queue spans 3 chunks (o=1, o=2, o=3).
	post(http.MethodPost, "/v1/race/sessions", `{"name":"Friday Open Qualifier"}`)
	for i := 1; i <= 11; i++ {
		post(http.MethodPost, "/v1/race/sessions/current/pilots", fmt.Sprintf(`{"callsign":"Pilot%02d"}`, i))
	}
	post(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	post(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"Friday Open Qualifier","mainFormat":"open_qualifier","pilotsPerHeat":4}}`)
	post(http.MethodPost, "/v1/race/sessions/current:start", `{}`)
	simEng.SetOperatingMode(domain.ModeRace)

	uid := "00:DD:EE:FF:01:01"

	// Page 0x11 must set IsOpenQual (bit 3 = 0x08) and keep phase in bits 0..2.
	runPkt := queueTestGet(t, mux, uid, "p=0x11&o=0")
	if len(runPkt) != RadioDirectorFrameLen {
		t.Fatalf("expected %d-byte run frame, got %d", RadioDirectorFrameLen, len(runPkt))
	}
	if runPkt[3]&0x08 == 0 {
		t.Fatalf("expected IsOpenQual bit (0x08) set on Page 0x11, got pkt[3]=0x%02x", runPkt[3])
	}
	if phase := runPkt[3] & 0x07; phase > 7 {
		t.Fatalf("phase out of range: %d", phase)
	}

	// Fetch chunks o=1, o=2, o=3 and verify all pilots are returned without duplicates or gaps.
	seenSlots := map[uint8]bool{}
	var expectedTotal uint8
	for chunk := 0; chunk < 3; chunk++ {
		pkt := queueTestGet(t, mux, uid, fmt.Sprintf("p=0x12&o=%d", chunk+1))
		if len(pkt) != RadioDirectorFrameLen {
			t.Fatalf("chunk %d: unexpected len %d", chunk, len(pkt))
		}
		if pkt[2]&0x20 == 0 {
			t.Fatalf("chunk %d: expected Flight Queue flag bit 0x20, got 0x%02x", chunk, pkt[2])
		}
		start, _, total, rows := decodeQueueFrameRows(pkt)
		if int(start) != chunk*4 {
			t.Fatalf("chunk %d: expected start=%d, got %d", chunk, chunk*4, start)
		}
		if chunk == 0 {
			expectedTotal = total
			if total < 11 {
				t.Fatalf("expected at least 11 checked-in pilots in queue, got %d", total)
			}
		}
		for _, r := range rows {
			if seenSlots[r.slot] {
				t.Fatalf("duplicate slot %d across chunks", r.slot)
			}
			seenSlots[r.slot] = true
		}
	}
	if len(seenSlots) < 11 {
		t.Fatalf("expected at least 11 unique pilots across 3 chunks (total=%d), got %d", expectedTotal, len(seenSlots))
	}

	// Non-Open-Qualifier race must NOT set IsOpenQual bit.
	post(http.MethodPost, "/v1/race/sessions", `{"name":"Club Double Elim"}`)
	post(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	post(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"Club Double Elim","mainFormat":"double_elimination","pilotsPerHeat":4}}`)
	post(http.MethodPost, "/v1/race/sessions/current:start", `{"preemptOngoing":true}`)
	runBracket := queueTestGet(t, mux, uid, "p=0x11&o=0")
	if runBracket[3]&0x08 != 0 {
		t.Fatalf("expected IsOpenQual bit clear on double_elimination race, got pkt[3]=0x%02x", runBracket[3])
	}
}

// TestRadioBFFDirectorQueueAwayKeepsOrderAndNoError guards against:
// 1. Marking a non-queued pilot Away returning a 404 error modal from queue:dequeue.
// 2. Marking a pilot Away jumping/removing them from their slot position in All view.
// 3. Scope filters (All/Queued/Flying/Away) and + ADD PILOT working end-to-end.
func TestRadioBFFDirectorQueueAwayKeepsOrderAndNoError(t *testing.T) {
	simEng, mux, post := newDirectorTestServer(t)

	post(http.MethodPost, "/v1/race/sessions", `{"name":"OQ Away Regression"}`)
	post(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	post(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"OQ Away Regression","mainFormat":"open_qualifier","pilotsPerHeat":4}}`)

	uid := "00:DD:EE:FF:01:02"
	var seq uint8 = 1
	queueTestSend(t, mux, uid, "0x1A", seq, 0x40, 1, 0, "")
	seq++
	rs := simEng.RaceSnapshot()
	if _, err := simEng.EventAction(tracker.EventActionPayload{
		Action: "set_director", RaceID: rs.RaceID, SlotIndex: 1, DirectorRadioUID: normalizeRadioUIDHex(uid),
	}); err != nil {
		t.Fatalf("set_director failed: %v", err)
	}

	// Unauthorized UID must be rejected with DIR LOCKED on CMD_RACE_QUEUE_ACT (0x36).
	unauth := queueTestSend(t, mux, "00:99:99:99:99:99", "0x12", 99, 0x36, 1, 3, "")
	if len(unauth) < 2 || unauth[1] != radioPageError || !strings.Contains(string(unauth), "DIR LOCKED") {
		t.Fatalf("expected DIR LOCKED for unauthorized CMD_RACE_QUEUE_ACT, got %q", string(unauth))
	}

	// Baseline order in All view (o=1).
	pkt0 := queueTestGet(t, mux, uid, "p=0x12&o=1")
	_, _, totalBefore, rowsBefore := decodeQueueFrameRows(pkt0)
	if len(rowsBefore) < 2 {
		t.Fatalf("expected at least 2 pilots in baseline queue, got %d", len(rowsBefore))
	}
	firstSlot := rowsBefore[0].slot
	secondSlot := rowsBefore[1].slot

	// 1. Mark non-queued firstSlot Away -> must NOT return radioPageError (0x1E).
	resp := queueTestSend(t, mux, uid, "0x12", seq, 0x36, firstSlot, 3, "")
	seq++
	if len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("marking non-queued pilot Away returned error modal: %q", string(resp))
	}

	// Pilot must stay at row index 0 in All view with qState == 3 (Away).
	pktAfterAway := queueTestGet(t, mux, uid, "p=0x12&o=1")
	_, _, totalAfterAway, rowsAfterAway := decodeQueueFrameRows(pktAfterAway)
	if totalAfterAway != totalBefore {
		t.Fatalf("total changed in All view after Away: before=%d after=%d", totalBefore, totalAfterAway)
	}
	if rowsAfterAway[0].slot != firstSlot || rowsAfterAway[0].qState != 3 {
		t.Fatalf("expected slot %d to stay at row 0 with qState=3 (Away), got slot=%d qState=%d",
			firstSlot, rowsAfterAway[0].slot, rowsAfterAway[0].qState)
	}

	// 2. Enqueue secondSlot, verify qState==1 and queued count increments.
	resp = queueTestSend(t, mux, uid, "0x12", seq, 0x36, secondSlot, 1, "")
	seq++
	if len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("enqueueing pilot returned error modal: %q", string(resp))
	}
	pktQueued := queueTestGet(t, mux, uid, "p=0x12&o=1")
	_, queuedCnt, _, rowsQueued := decodeQueueFrameRows(pktQueued)
	if queuedCnt < 1 || rowsQueued[1].slot != secondSlot || rowsQueued[1].qState != 1 {
		t.Fatalf("expected slot %d queued at row 1, got queuedCnt=%d row1=%+v", secondSlot, queuedCnt, rowsQueued[1])
	}

	// 3. Mark queued secondSlot Away -> must dequeue AND mark away with no error, staying at row 1.
	resp = queueTestSend(t, mux, uid, "0x12", seq, 0x36, secondSlot, 3, "")
	seq++
	if len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("marking queued pilot Away returned error modal: %q", string(resp))
	}
	pktAfterQueuedAway := queueTestGet(t, mux, uid, "p=0x12&o=1")
	_, queuedCnt2, _, rowsAfterQA := decodeQueueFrameRows(pktAfterQueuedAway)
	if queuedCnt2 != queuedCnt-1 {
		t.Fatalf("expected queuedCnt to drop from %d to %d, got %d", queuedCnt, queuedCnt-1, queuedCnt2)
	}
	if rowsAfterQA[1].slot != secondSlot || rowsAfterQA[1].qState != 3 {
		t.Fatalf("expected slot %d to stay at row 1 with qState=3, got %+v", secondSlot, rowsAfterQA[1])
	}

	// 4. Filter scope=3 (Away) must show both firstSlot and secondSlot.
	queueTestSend(t, mux, uid, "0x12", seq, 0x36, 3, 5, "")
	seq++
	pktAwayScope := queueTestGet(t, mux, uid, "p=0x12&o=1")
	_, _, awayTotal, awayRows := decodeQueueFrameRows(pktAwayScope)
	if awayTotal != 2 || len(awayRows) != 2 {
		t.Fatalf("expected 2 away pilots in Away scope, got total=%d rows=%+v", awayTotal, awayRows)
	}

	// Reset scope=0 (All), mark firstSlot Ready (arg1=4) -> qState returns to 0 at row 0.
	queueTestSend(t, mux, uid, "0x12", seq, 0x36, 0, 5, "")
	seq++
	queueTestSend(t, mux, uid, "0x12", seq, 0x36, firstSlot, 4, "")
	seq++
	pktReady := queueTestGet(t, mux, uid, "p=0x12&o=1")
	_, _, _, rowsReady := decodeQueueFrameRows(pktReady)
	if rowsReady[0].slot != firstSlot || rowsReady[0].qState != 0 {
		t.Fatalf("expected slot %d Ready (qState=0) at row 0, got %+v", firstSlot, rowsReady[0])
	}

	// 5. + ADD PILOT (arg1=6) creates & enqueues a brand new pilot.
	resp = queueTestSend(t, mux, uid, "0x12", seq, 0x36, 0, 6, "NewAce")
	seq++
	if len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("+ ADD PILOT to queue returned error: %q", string(resp))
	}
	rsAfterAdd := simEng.RaceSnapshot()
	// Filter by "NewAce" and confirm qState == 1 (Queued).
	respF := queueTestSend(t, mux, uid, "0x12", seq, 0x36, 0, 5, "NewAce")
	seq++
	pktNew := queueTestGet(t, mux, uid, "p=0x12&o=1")
	_, _, newTot, newRows := decodeQueueFrameRows(pktNew)
	if newTot != 1 || len(newRows) != 1 || newRows[0].qState != 1 {
		t.Fatalf("expected NewAce queued in filtered view (dirUID=%q dirSlot=%d respF=%q), got total=%d rows=%+v", rsAfterAdd.DirectorRadioUID, rsAfterAdd.DirectorSlotIndex, string(respF), newTot, newRows)
	}
}

// TestRadioBFFDirectorRosterStableOrderAndScopes guards against:
// 1. Toggling check-in or AWY/DQ/DNC reordering pilots in the All roster view.
// 2. All | In | Free | Out scope filtering.
func TestRadioBFFDirectorRosterStableOrderAndScopes(t *testing.T) {
	simEng, mux, post := newDirectorTestServer(t)

	post(http.MethodPost, "/v1/race/sessions", `{"name":"Roster Order Test"}`)
	post(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	post(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"Roster Order Test","mainFormat":"double_elimination","pilotsPerHeat":4}}`)

	uid := "00:DD:EE:FF:01:03"
	var seq uint8 = 1
	queueTestSend(t, mux, uid, "0x1A", seq, 0x40, 1, 0, "")
	seq++
	rs := simEng.RaceSnapshot()
	if _, err := simEng.EventAction(tracker.EventActionPayload{
		Action: "set_director", RaceID: rs.RaceID, SlotIndex: 1, DirectorRadioUID: normalizeRadioUIDHex(uid),
	}); err != nil {
		t.Fatalf("set_director failed: %v", err)
	}

	pkt0 := queueTestGet(t, mux, uid, "p=0x12&o=16")
	if pkt0[2]&0x40 == 0 {
		t.Fatalf("expected Race Roster flag bit 0x40, got 0x%02x", pkt0[2])
	}
	_, _, _, rows0 := decodeRosterFrameRows(pkt0)
	if len(rows0) < 3 {
		t.Fatalf("expected at least 3 pilots in roster, got %d", len(rows0))
	}
	orderBefore := []uint8{rows0[0].slot, rows0[1].slot, rows0[2].slot}

	// Check out pilot at index 0 (CMD_RACE_SET_ATT = 0x1C, att=0).
	respAtt := queueTestSend(t, mux, uid, "0x12", seq, 0x1C, orderBefore[0], 0, "")
	seq++
	if len(respAtt) >= 2 && respAtt[1] == radioPageError {
		t.Fatalf("CMD_RACE_SET_ATT checkout returned error: %q", string(respAtt))
	}
	pkt1 := queueTestGet(t, mux, uid, "p=0x12&o=16")
	_, _, _, rows1 := decodeRosterFrameRows(pkt1)
	if rows1[0].slot != orderBefore[0] || rows1[1].slot != orderBefore[1] || rows1[2].slot != orderBefore[2] {
		t.Fatalf("All roster view reordered pilots after checkout: before=%v after=[%d %d %d]",
			orderBefore, rows1[0].slot, rows1[1].slot, rows1[2].slot)
	}
	if rows1[0].att != 0 {
		t.Fatalf("expected slot %d att=0 (OUT), got %d", orderBefore[0], rows1[0].att)
	}

	// Scope=3 (Out) must include only checked-out pilots.
	queueTestSend(t, mux, uid, "0x12", seq, 0x1E, 3, 0, "")
	seq++
	pktOut := queueTestGet(t, mux, uid, "p=0x12&o=16")
	_, _, outTot, outRows := decodeRosterFrameRows(pktOut)
	if outTot == 0 || len(outRows) == 0 || outRows[0].slot != orderBefore[0] {
		t.Fatalf("expected slot %d in Out scope, got total=%d rows=%+v", orderBefore[0], outTot, outRows)
	}
}

// TestRadioBFFDirectorRaceTrackRules verifies reading (Page 0x11, o=1 -> Page 0x12 flags 0x10)
// and updating (CMD 0x37) Race Track timing rules (minLap, rfSens, maxLap, minCross, beepMode)
// as well as Director authorization enforcement.
func TestRadioBFFDirectorRaceTrackRules(t *testing.T) {
	simEng, mux, post := newDirectorTestServer(t)

	post(http.MethodPost, "/v1/race/sessions", `{"name":"Track Rules Race"}`)
	post(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	post(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"Track Rules Race","mainFormat":"open_qualifier","pilotsPerHeat":4}}`)

	uid := "00:DD:EE:FF:01:04"
	var seq uint8 = 1
	queueTestSend(t, mux, uid, "0x1A", seq, 0x40, 1, 0, "")
	seq++
	rs := simEng.RaceSnapshot()
	if _, err := simEng.EventAction(tracker.EventActionPayload{
		Action: "set_director", RaceID: rs.RaceID, SlotIndex: 1, DirectorRadioUID: normalizeRadioUIDHex(uid),
	}); err != nil {
		t.Fatalf("set_director failed: %v", err)
	}

	// Unauthorized UID rejected with DIR LOCKED on CMD_RACE_TRACK_RULE (0x37).
	unauth := queueTestSend(t, mux, "00:88:88:88:88:88", "0x11", 99, 0x37, 7, 1, "")
	if len(unauth) < 2 || unauth[1] != radioPageError || !strings.Contains(string(unauth), "DIR LOCKED") {
		t.Fatalf("expected DIR LOCKED for unauthorized CMD_RACE_TRACK_RULE, got %q", string(unauth))
	}

	// Update all 5 Track timing rules: minLap=7s, rfSens=75%, maxLap=90s (18*5), minCross=0.35s (35cs), beepMode=2 (PEAK).
	for _, tc := range [][2]uint8{{7, 1}, {75, 2}, {18, 3}, {35, 4}, {2, 5}} {
		resp := queueTestSend(t, mux, uid, "0x11", seq, 0x37, tc[0], tc[1], "")
		seq++
		if len(resp) >= 2 && resp[1] == radioPageError {
			t.Fatalf("CMD_RACE_TRACK_RULE (%d,%d) failed: %q", tc[0], tc[1], string(resp))
		}
	}

	// Poll Race Track Rules frame (p=0x11&o=1 -> returns Page 0x12 with flags bit 0x10).
	pkt := queueTestGet(t, mux, uid, "p=0x11&o=1")
	if len(pkt) != RadioDirectorFrameLen || pkt[1] != radioPageRaceDirHeats || (pkt[2]&0x10) == 0 {
		t.Fatalf("unexpected Race Track Rules frame: len=%d page=0x%02x flags=0x%02x", len(pkt), pkt[1], pkt[2])
	}
	minLap := pkt[3]
	rfSens := pkt[4]
	maxLap := uint16(pkt[5]) | (uint16(pkt[7]) << 8)
	minCross := pkt[8]
	rawBeep := pkt[9]
	beepMode := rawBeep & 0x03
	if minLap != 7 || rfSens != 75 || maxLap != 90 || minCross != 35 || beepMode != 2 {
		t.Fatalf("track rules mismatch: got minLap=%d rfSens=%d maxLap=%d minCross=%d beepMode=%d",
			minLap, rfSens, maxLap, minCross, beepMode)
	}
	// Default SlapRF RSSI mode: capsPresent(0x40)=1, hasRfSens(0x20)=1, beepSimple(0x10)=0.
	if (rawBeep & 0x70) != 0x60 {
		t.Fatalf("expected SlapRF RSSI caps (0x60), got rawBeep=0x%02x", rawBeep)
	}

	// Switch to LapRF external timer -> beepSimple(0x10)=1, hasRfSens(0x20)=0.
	simEng.SetTimingHardwareMode(domain.HardwareModeLapRF, false)
	pktLapRF := queueTestGet(t, mux, uid, "p=0x11&o=1")
	if (pktLapRF[9] & 0x70) != 0x50 {
		t.Fatalf("expected LapRF caps (0x50: capsPresent+beepSimple, no RF sens), got rawBeep=0x%02x", pktLapRF[9])
	}
}

// TestRadioBFFDirectorReviewConfirmUnlockAndMarshalLock verifies:
// 1. Selecting a completed heat for Review via CMD_RACE_REVIEW_ACT (0x38, arg1=0).
// 2. Confirming (arg1=1) sets bit 0x40 on Marshal RSSI frames and blocks Marshal rulings (HEAT CONFIRMED).
// 3. Unlocking to Review (arg1=2) clears bit 0x40 and unlocks Marshal rulings.
func TestRadioBFFDirectorReviewConfirmUnlockAndMarshalLock(t *testing.T) {
	simEng, mux, post := newDirectorTestServer(t)

	post(http.MethodPost, "/v1/race/sessions", `{"name":"Review Lock Race"}`)
	post(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", `{}`)
	post(http.MethodPut, "/v1/race/sessions/current/config", `{"generate":true,"config":{"eventName":"Review Lock Race","mainFormat":"double_elimination","pilotsPerHeat":4}}`)
	post(http.MethodPost, "/v1/race/sessions/current:start", `{}`)

	uid := "00:DD:EE:FF:01:05"
	var seq uint8 = 1
	queueTestSend(t, mux, uid, "0x1A", seq, 0x40, 1, 0, "")
	seq++
	rs := simEng.RaceSnapshot()
	if _, err := simEng.EventAction(tracker.EventActionPayload{
		Action: "set_director", RaceID: rs.RaceID, SlotIndex: 1, DirectorRadioUID: normalizeRadioUIDHex(uid),
	}); err != nil {
		t.Fatalf("set_director failed: %v", err)
	}

	// Start & finish Heat 1 so it enters Finished (Review) state, then confirm it.
	post(http.MethodPost, "/v1/race/sessions/current/heats/"+rs.Heats[0].ID+":start", `{}`)
	post(http.MethodPost, "/v1/race/sessions/current/heats/"+rs.Heats[0].ID+":stop", `{}`)

	// Select Heat 1 for Review (arg0=1, arg1=0).
	resp := queueTestSend(t, mux, uid, "0x1B", seq, 0x38, 1, 0, "")
	seq++
	if len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("select review heat failed: %q", string(resp))
	}

	// Confirm Heat 1 (arg0=1, arg1=1) -> RSSI frame bit 0x40 and Review Summary (o=2) bit 0x01 must be set.
	resp = queueTestSend(t, mux, uid, "0x1B", seq, 0x38, 1, 1, "")
	seq++
	if len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("confirm review heat failed: %q", string(resp))
	}
	sumConf := queueTestGet(t, mux, uid, "p=0x11&o=2")
	if len(sumConf) != RadioDirectorFrameLen || sumConf[1] != radioPageRaceDirHeats || (sumConf[2]&0x09) != 0x09 {
		t.Fatalf("expected Review Summary frame with confirmed bit (0x09), got page=0x%02x flags=0x%02x", sumConf[1], sumConf[2])
	}
	// Verify Seat 1 hotlap decoding from Review Summary (12-byte seat records starting at pkt[6]).
	// Seed a manual lap on seat 1 after unlock, or verify seat 1 name is non-empty at pkt[6:12].
	if strings.TrimRight(string(sumConf[6:12]), "\x00 ") == "" {
		t.Fatalf("expected Seat 1 callsign at pkt[6:12] in Review Summary frame, got %q", string(sumConf[6:12]))
	}
	rssiConf := queueTestGet(t, mux, uid, "p=0x11&o=128")
	if (rssiConf[2] & 0x40) == 0 {
		t.Fatalf("expected Confirmed bit (0x40) set on Marshal RSSI frame, got flags=0x%02x", rssiConf[2])
	}

	// Marshal ruling while Confirmed must be rejected with HEAT LOCKED.
	lockedResp := queueTestSend(t, mux, uid, "0x1B", seq, 0x1A, 1, 1, "")
	seq++
	if len(lockedResp) < 2 || lockedResp[1] != radioPageError || !strings.Contains(string(lockedResp), "HEAT LOCKED") {
		t.Fatalf("expected HEAT LOCKED error when marshaling confirmed heat, got %q", string(lockedResp))
	}

	// Unlock Heat 1 to Review (arg0=1, arg1=2) -> bit 0x40 clears and Marshal ruling succeeds!
	resp = queueTestSend(t, mux, uid, "0x1B", seq, 0x38, 1, 2, "")
	seq++
	if len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("unlock review heat failed: %q", string(resp))
	}
	rssiRev := queueTestGet(t, mux, uid, "p=0x11&o=128")
	if (rssiRev[2] & 0x40) != 0 {
		t.Fatalf("expected Confirmed bit (0x40) clear after unlock to Review, got flags=0x%02x", rssiRev[2])
	}
	okResp := queueTestSend(t, mux, uid, "0x1B", seq, 0x1A, 1, 1, "")
	seq++
	if len(okResp) >= 2 && okResp[1] == radioPageError {
		t.Fatalf("expected Marshal DNF ruling to succeed in Review mode, got %q", string(okResp))
	}

	// Confirming an unfinished heat (Heat 2) must return a crisp, untruncated NOT FINISHED message.
	unfinResp := queueTestSend(t, mux, uid, "0x1B", seq, 0x38, 2, 1, "")
	seq++
	if len(unfinResp) < 2 || unfinResp[1] != radioPageError || !strings.Contains(string(unfinResp), "NOT FINISHED") || !strings.Contains(string(unfinResp), "Finish heat before confirming") {
		t.Fatalf("expected crisp NOT FINISHED error for unfinished heat, got %q", string(unfinResp))
	}
}

// TestComputeMarshalRssiWindowPaged verifies fixed time-based sliding pagination (~40s windows)
// and guarantees adding a crossing never shifts the chart window.
func TestComputeMarshalRssiWindowPaged(t *testing.T) {
	heat := &domain.RaceHeat{StartToneUs: 1_000_000}
	seat := domain.HeatSeat{
		RssiTrace: []domain.HeatRssiSample{
			{OffsetMs: 0, Dbm: -92},
			{OffsetMs: 112_000, Dbm: -92},
		},
	}
	for i := 0; i < 11; i++ {
		seat.Crossings = append(seat.Crossings, domain.HeatCrossing{
			CrossingID:  uint64(i + 1),
			TimestampUs: heat.StartToneUs + uint64(i*10_000+2_000)*1000,
		})
	}
	s0, e0, _, p0, maxP := computeMarshalRssiWindowPaged(heat, seat, 0)
	if maxP != 3 || p0 != 0 || s0 != 0 || e0 != 40_000 {
		t.Fatalf("page 0 unexpected: start=%d end=%d p=%d maxP=%d", s0, e0, p0, maxP)
	}
	s1, e1, _, p1, _ := computeMarshalRssiWindowPaged(heat, seat, 1)
	if p1 != 1 || s1 != 35_000 || e1 != 75_000 {
		t.Fatalf("page 1 unexpected: p=%d start=%d end=%d", p1, s1, e1)
	}
	// Adding a new crossing inside page 0 must NOT shift page 0 or page 1 bounds!
	seat.Crossings = append(seat.Crossings, domain.HeatCrossing{
		CrossingID:  99,
		TimestampUs: heat.StartToneUs + 17_500*1000,
	})
	s0b, e0b, _, _, maxPb := computeMarshalRssiWindowPaged(heat, seat, 0)
	if s0b != s0 || e0b != e0 || maxPb != maxP {
		t.Fatalf("adding crossing shifted window: before=(%d..%d,maxP=%d) after=(%d..%d,maxP=%d)", s0, e0, maxP, s0b, e0b, maxPb)
	}
}

// TestRadioBFFReviewSummaryHotlapEncoding verifies the 12-byte seat packing in
// encodePageRaceReviewSummary encodes both 14-bit bestLapCs and 5-bit bestLapNum (up to L31).
func TestRadioBFFReviewSummaryHotlapEncoding(t *testing.T) {
	simEng, mux, post := newDirectorTestServer(t)
	post(http.MethodPost, "/v1/sim:seedUx", `{}`)
	simEng.SetOperatingMode(domain.ModeRace)

	uid := "42:2F:53:CD:CA:5C" // OneEye director in UX sim dataset
	// Select OQ-H2 (10-lap Review heat) via CMD_RACE_REVIEW_ACT (arg0=2, arg1=0).
	resp := queueTestSend(t, mux, uid, "0x1B", 1, 0x38, 2, 0, "")
	if len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("select OQ-H2 failed: %q", string(resp))
	}
	pkt := queueTestGet(t, mux, uid, "p=0x11&o=2")
	if len(pkt) != RadioDirectorFrameLen || pkt[1] != radioPageRaceDirHeats || (pkt[2]&0x08) == 0 {
		t.Fatalf("expected Review Summary frame, got page=0x%02x flags=0x%02x", pkt[1], pkt[2])
	}
	for i := 0; i < 4; i++ {
		b := 6 + i*12
		name := strings.TrimRight(string(pkt[b:b+6]), "\x00 ")
		if name == "" {
			t.Fatalf("seat %d missing callsign", i+1)
		}
		pb := pkt[b+6]
		pos := int(pb & 0x07)
		bestNum := int(pb >> 3)
		bestCs := uint16(pkt[b+10]) | (uint16(pkt[b+11]) << 8)
		if pos < 1 || pos > 4 {
			t.Fatalf("seat %d (%s): expected heat rank 1..4, got %d", i+1, name, pos)
		}
		if bestCs == 0 || bestNum < 1 || bestNum > 10 {
			t.Fatalf("seat %d (%s): expected valid hotlap (1..10), got L%d %.2fs", i+1, name, bestNum, float64(bestCs)/100.0)
		}
	}
}

// TestRadioBFFDirectorRaceLifecycleControls verifies CMD_RACE_LIFECYCLE (0x39) transitions
// (Active / Paused / Emergency / End Race) and 2-bit lifecycle packing in Page 0x11 pkt[5]>>6.
func TestRadioBFFDirectorRaceLifecycleControls(t *testing.T) {
	simEng, mux, post := newDirectorTestServer(t)
	post(http.MethodPost, "/v1/sim:seedUx", `{}`)
	simEng.SetOperatingMode(domain.ModeRace)

	uid := "42:2F:53:CD:CA:5C" // OneEye director
	checkLife := func(want uint8, label string) {
		t.Helper()
		pkt := queueTestGet(t, mux, uid, "p=0x11&o=0")
		if len(pkt) != RadioDirectorFrameLen {
			t.Fatalf("%s: unexpected frame len %d", label, len(pkt))
		}
		got := pkt[5] >> 6
		if got != want {
			t.Fatalf("%s: expected raceLife=%d, got %d (pkt[5]=0x%02x)", label, want, got, pkt[5])
		}
	}

	checkLife(0, "initial active")

	// Verify Page 0x11 does not chop 6-char callsigns (e.g. "OneEye" must fill all 6 bytes, not "OneEy").
	runPkt := queueTestGet(t, mux, uid, "p=0x11&o=0")
	foundOneEye := false
	for i := 0; i < 4; i++ {
		base := 14 + i*10
		nm := strings.TrimRight(string(runPkt[base:base+6]), "\x00 ")
		if nm == "OneEye" {
			foundOneEye = true
		}
		if nm == "OneEy" {
			t.Fatalf("Page 0x11 seat %d chopped 6-char callsign to 5 chars: %q", i+1, nm)
		}
	}
	if !foundOneEye {
		t.Fatalf("expected 6-char callsign OneEye in OQ-H3 Page 0x11 frame")
	}

	// Pause (arg0=2) -> raceLife=1
	if resp := queueTestSend(t, mux, uid, "0x1B", 1, 0x39, 2, 0, ""); len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("pause race failed: %q", string(resp))
	}
	checkLife(1, "paused")

	// Emergency Stop (arg0=3) -> raceLife=2
	if resp := queueTestSend(t, mux, uid, "0x1B", 2, 0x39, 3, 0, ""); len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("emergency stop failed: %q", string(resp))
	}
	checkLife(2, "emergency")

	// Resume Active (arg0=1) -> raceLife=0
	if resp := queueTestSend(t, mux, uid, "0x1B", 3, 0x39, 1, 0, ""); len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("resume active failed: %q", string(resp))
	}
	checkLife(0, "resumed active")

	// End Race (arg0=4) -> raceLife=3
	if resp := queueTestSend(t, mux, uid, "0x1B", 4, 0x39, 4, 0, ""); len(resp) >= 2 && resp[1] == radioPageError {
		t.Fatalf("end race failed: %q", string(resp))
	}
	checkLife(3, "completed")
}

// TestRadioBFFCountdownArmDelayHoldsClockRunning verifies that during the pre-countdown
// "Arm your quads" delay (CountdownArmRemainingSec > 0), radioBFFFlagClockRunning is NOT set,
// preventing the radio's local timer from counting down early before the actual countdown starts.
func TestRadioBFFCountdownArmDelayHoldsClockRunning(t *testing.T) {
	srv := &Server{}
	rsArm := &domain.RaceTournamentState{
		RaceID:       "r1",
		ActiveHeatID: "H1",
		Lifecycle:    domain.LifecycleActive,
		Heats: []domain.RaceHeat{{
			ID:                       "H1",
			ShortLabel:               "H1",
			State:                    domain.HeatCountdown,
			CountdownArmRemainingSec: 3.2,
			CountdownRemainingSec:    5.0,
		}},
	}
	dtoArm := srv.buildRadioRaceBFF(rsArm)
	if (dtoArm.Flags & radioBFFFlagClockRunning) != 0 {
		t.Fatalf("expected ClockRunning clear during arm delay, got flags=0x%02x", dtoArm.Flags)
	}
	if dtoArm.ClockSec != 5 {
		t.Fatalf("expected ClockSec=5 during arm delay, got %d", dtoArm.ClockSec)
	}

	rsArm.Heats[0].CountdownArmRemainingSec = 0
	rsArm.Heats[0].CountdownRemainingSec = 4.3
	dtoGo := srv.buildRadioRaceBFF(rsArm)
	if (dtoGo.Flags & radioBFFFlagClockRunning) == 0 {
		t.Fatalf("expected ClockRunning set once countdown starts, got flags=0x%02x", dtoGo.Flags)
	}
	if dtoGo.ClockSec != 5 {
		t.Fatalf("expected ClockSec=5 (ceil 4.3), got %d", dtoGo.ClockSec)
	}
}

func TestRadioStartHeatBlockedWithoutStartGateTimer(t *testing.T) {
	simEng := tracker.NewEngine()
	realEng := tracker.NewRealEngine()
	sim := ingest.NewTrackSimulator(simEng)
	sim.SetRunning(false)
	srv := NewServer(simEng, sim, laprf.NewServer(simEng), realEng)
	mux := srv.Handler()

	// Create, check in pilots, and generate a race on the real engine with NO timers connected/mapped
	req := httptest.NewRequest(http.MethodPost, "/v1/race/sessions", strings.NewReader(`{"name":"No Timer Race"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code >= 400 {
		t.Fatalf("create race failed: %d %s", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code >= 400 {
		t.Fatalf("checkInAll failed: %d %s", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest(http.MethodPut, "/v1/race/sessions/current/config", strings.NewReader(`{"checkInAll":true,"generate":true,"config":{"mainFormat":"single_elimination","pilotsPerHeat":4}}`))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code >= 400 {
		t.Fatalf("configure race failed: %d %s", rec.Code, rec.Body.String())
	}

	uid := "DD1122334455"
	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current", strings.NewReader(`{"directorRadioUid":"`+uid+`"}`))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code >= 400 {
		t.Fatalf("set director failed: %d %s", rec.Code, rec.Body.String())
	}

	resp := queueTestSend(t, mux, uid, "0x11", 1, 0x10, 0, 0, "")
	if len(resp) < 2 || resp[1] != radioPageError {
		t.Fatalf("expected radio Page 0x1E error modal when starting heat with no Start/Finish timer, got page=0x%02x", resp[1])
	}
	title := strings.TrimRight(string(resp[7:19]), "\x00 ")
	detail := strings.TrimRight(string(resp[19:54]), "\x00 ")
	if title != "NO TIMER" || !strings.Contains(detail, "Start gate") {
		t.Fatalf("expected NO TIMER / Start gate modal detail, got title=%q detail=%q", title, detail)
	}
}

func TestRadioTrackGatesAddReorderRemoveAndScopedRules(t *testing.T) {
	simEng := tracker.NewEngine()
	realEng := tracker.NewRealEngine()
	sim := ingest.NewTrackSimulator(simEng)
	sim.SetRunning(false)
	srv := NewServer(simEng, sim, laprf.NewServer(simEng), realEng)
	mux := srv.Handler()

	uid := "EE1122334455"
	req := httptest.NewRequest(http.MethodPost, "/v1/race/sessions", strings.NewReader(`{"name":"Track Gate Test"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current", strings.NewReader(`{"directorRadioUid":"`+uid+`"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// Provision two online Spokes (T1, T2) after race creation so the race track starts empty
	t1, err := realEng.ProvisionGate(tracker.ProvisionRequest{Role: "spoke", Label: "T1", Fingerprint: "AA001122", FromHubHello: true})
	if err != nil {
		t.Fatalf("provision T1: %v", err)
	}
	t2, err := realEng.ProvisionGate(tracker.ProvisionRequest{Role: "spoke", Label: "T2", Fingerprint: "BB003344", FromHubHello: true})
	if err != nil {
		t.Fatalf("provision T2: %v", err)
	}
	realEng.SetDetectedTimerOnline(t1, true)
	realEng.SetDetectedTimerOnline(t2, true)

	// 1. Poll Track frame (p=0x11&o=1): expect 2 detected timers, both off-track initially
	pkt := queueTestGet(t, mux, uid, "p=0x11&o=1")
	if pkt[12] != 2 {
		t.Fatalf("expected 2 detected timers in Track frame, got %d", pkt[12])
	}
	if (pkt[14+1] & 0x02) != 0 {
		t.Fatalf("expected timer 1 initially off-track, flags=0x%02x", pkt[14+1])
	}

	// 2. Add T1 then T2 to track via CMD_TRACK_GATE_ACT (0x3A, verb=1)
	queueTestSend(t, mux, uid, "0x11", 1, 0x3A, t1, 1, "")
	queueTestSend(t, mux, uid, "0x11", 2, 0x3A, t2, 1, "")
	pkt = queueTestGet(t, mux, uid, "p=0x11&o=1")
	if pkt[14] != t1 || (pkt[14+1]&0x06) != 0x06 || (pkt[14+1]>>4) != 1 {
		t.Fatalf("expected T1 as Start/Finish #1, got tid=%d flags=0x%02x", pkt[14], pkt[14+1])
	}
	if pkt[20] != t2 || (pkt[20+1]&0x02) == 0 || (pkt[20+1]>>4) != 2 {
		t.Fatalf("expected T2 as Gate #2, got tid=%d flags=0x%02x", pkt[20], pkt[20+1])
	}

	// 3. Move T2 up (verb=3) -> physical order becomes [T2, T1], while T1 KEEPS logical Start/Finish!
	queueTestSend(t, mux, uid, "0x11", 3, 0x3A, t2, 3, "")
	pkt = queueTestGet(t, mux, uid, "p=0x11&o=1")
	if pkt[14] != t2 || (pkt[14+1]&0x04) != 0 || (pkt[14+1]>>4) != 1 {
		t.Fatalf("expected T2 at physical #1 (sector), got tid=%d flags=0x%02x", pkt[14], pkt[14+1])
	}
	if pkt[20] != t1 || (pkt[20+1]&0x04) == 0 || (pkt[20+1]>>4) != 2 {
		t.Fatalf("expected T1 at physical #2 keeping Start/Finish, got tid=%d flags=0x%02x", pkt[20], pkt[20+1])
	}

	// 3b. Toggle Checkered Flag on T2 (verb=6) -> T2 becomes Start/Finish WITHOUT changing physical order!
	queueTestSend(t, mux, uid, "0x11", 6, 0x3A, t2, 6, "")
	pkt = queueTestGet(t, mux, uid, "p=0x11&o=1")
	if pkt[14] != t2 || (pkt[14+1]&0x04) == 0 || (pkt[14+1]>>4) != 1 {
		t.Fatalf("expected T2 as Start/Finish at physical #1, got tid=%d flags=0x%02x", pkt[14], pkt[14+1])
	}
	if pkt[20] != t1 || (pkt[20+1]&0x04) != 0 || (pkt[20+1]>>4) != 2 {
		t.Fatalf("expected T1 demoted to sector at physical #2, got tid=%d flags=0x%02x", pkt[20], pkt[20+1])
	}

	// 4. Set per-gate RF sensitivity override on T2 via CMD_RACE_TRACK_RULE (0x37, arg1 = (t2<<4)|2)
	queueTestSend(t, mux, uid, "0x11", 4, 0x37, 75, (t2<<4)|2, "")
	pktScoped := queueTestGet(t, mux, uid, fmt.Sprintf("p=0x11&o=%d", 0x10+int(t2)))
	if pktScoped[10] != t2 || pktScoped[4] != 75 || (pktScoped[11]&0x10) == 0 {
		t.Fatalf("expected scoped T2 RF=75 with override bit 0x10, got scope=%d rf=%d mask=0x%02x", pktScoped[10], pktScoped[4], pktScoped[11])
	}
	if (pktScoped[14+1] & 0x08) == 0 {
		t.Fatalf("expected T2 timer record hasOverrides bit 0x08 set, got flags=0x%02x", pktScoped[14+1])
	}

	// 4b. Clear ONLY the RF sensitivity override on T2 via arg0=0xFF -> override bit clears!
	queueTestSend(t, mux, uid, "0x11", 7, 0x37, 0xFF, (t2<<4)|2, "")
	pktScoped = queueTestGet(t, mux, uid, fmt.Sprintf("p=0x11&o=%d", 0x10+int(t2)))
	if (pktScoped[11] & 0x10) != 0 || (pktScoped[14+1] & 0x08) != 0 {
		t.Fatalf("expected RF override cleared on T2, got mask=0x%02x flags=0x%02x", pktScoped[11], pktScoped[14+1])
	}

	// 5. Remove T1 from track (verb=2)
	queueTestSend(t, mux, uid, "0x11", 5, 0x3A, t1, 2, "")
	pkt = queueTestGet(t, mux, uid, "p=0x11&o=1")
	if pkt[14] != t2 || (pkt[20+1]&0x02) != 0 {
		t.Fatalf("expected T1 removed from track, got slot0=(%d,0x%02x) slot1=(%d,0x%02x)", pkt[14], pkt[14+1], pkt[20], pkt[20+1])
	}
}

func TestDirectorOpenOnlyPausedPracticeDuringActiveRaceKeepsSimInRacePit(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	srv := NewServer(simEng, sim, laprf.NewServer(simEng))
	mux := srv.Handler()

	uid := "AA1122334455"

	// 1. Create a Practice session, assign director UID, start it, then pause it.
	req := httptest.NewRequest(http.MethodPost, "/v1/practice/sessions", strings.NewReader(`{"name":"Morning Practice"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	req = httptest.NewRequest(http.MethodPatch, "/v1/practice/sessions/current", strings.NewReader(`{"directorRadioUid":"`+uid+`"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	req = httptest.NewRequest(http.MethodPost, "/v1/practice/sessions/current:start", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	req = httptest.NewRequest(http.MethodPost, "/v1/practice/sessions/current:pause", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// When Practice is paused and no Race is active, simulated pilots must stay PAUSED (not flying).
	snapPaused := sim.Snapshot()
	for _, p := range snapPaused.Pilots {
		if p.Status != domain.SimStatusPaused {
			t.Fatalf("expected sim pilot %d PAUSED while practice is paused, got %s", p.SlotIndex, p.Status)
		}
	}

	// 2. Create, generate, and start an active Race (staged heat, not running yet).
	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions", strings.NewReader(`{"name":"Main Bracket"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current", strings.NewReader(`{"directorRadioUid":"`+uid+`"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current:applyTemplate", strings.NewReader(`{"templateId":"double_elimination","pilotsPerHeat":4}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	req = httptest.NewRequest(http.MethodPut, "/v1/timing/mode", strings.NewReader(`{"mode":"race"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current:start", strings.NewReader(`{"preemptOngoing":true}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	if simEng.OperatingMode() != domain.ModeRace {
		t.Fatalf("expected OperatingMode=race after starting race, got %s", simEng.OperatingMode())
	}

	// 3. Director selects paused Practice #1 with OPEN ONLY (CMD_DIR_SELECT_PRAC 0x33, arg1=0).
	queueTestSend(t, mux, uid, "0x1C", 1, 0x33, 1, 0, "")

	if simEng.OperatingMode() != domain.ModeRace {
		t.Fatalf("OPEN ONLY on paused practice must NOT hijack OperatingMode away from active race; got %s", simEng.OperatingMode())
	}
	snapOpenOnly := sim.Snapshot()
	for _, p := range snapOpenOnly.Pilots {
		if p.Status != domain.SimStatusPaused {
			t.Fatalf("expected sim pilot %d to remain PAUSED in race pit after OPEN ONLY on paused practice, got %s", p.SlotIndex, p.Status)
		}
	}

	// 4. Now Director explicitly resumes Practice #1 (CMD_PRAC_START 0x20) -> preempts race and launches practice flying.
	queueTestSend(t, mux, uid, "0x13", 2, 0x20, 0, 0, "")
	if simEng.OperatingMode() != domain.ModePractice {
		t.Fatalf("expected OperatingMode=practice after resuming practice, got %s", simEng.OperatingMode())
	}
	rsAfter := simEng.RaceSnapshot()
	if rsAfter.Lifecycle != domain.LifecyclePaused {
		t.Fatalf("expected active race to be preempted to paused when practice resumed, got %s", rsAfter.Lifecycle)
	}
	snapResumed := sim.Snapshot()
	flyingCount := 0
	for _, p := range snapResumed.Pilots {
		if p.Status == domain.SimStatusFlying {
			flyingCount++
		}
	}
	if flyingCount == 0 {
		t.Fatalf("expected sim pilots to launch into FLYING once practice is resumed")
	}
}
