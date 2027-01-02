package api

import (
	"bytes"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"slaprf/internal/domain"
	"slaprf/internal/elrsosd"
	"slaprf/internal/ingest"
	"slaprf/internal/laprf"
	"slaprf/internal/tracker"
)

func TestRadioDirectorBinaryFrameBFF(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mutations := 0
	srv.SetHooks(ServerHooks{
		OnMutation: func() { mutations++ },
	})
	mux := srv.Handler()

	// 0. GET /v1/radio/scripts returns embedded/disk EdgeTX Lua tools.
	req := httptest.NewRequest(http.MethodGet, "/v1/radio/scripts", nil)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /v1/radio/scripts status = %d", rec.Code)
	}
	var scriptsResp struct {
		Scripts []struct {
			Name   string `json:"name"`
			Title  string `json:"title"`
			Source string `json:"source"`
		} `json:"scripts"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &scriptsResp); err != nil || len(scriptsResp.Scripts) == 0 {
		t.Fatalf("expected >=1 script from /v1/radio/scripts, err=%v", err)
	}

	// 1. Default Practice Mode: GET /v1/radio/frame returns 54-byte binary EdgeTX Lua payload.
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame", nil)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /v1/radio/frame status = %d, want 200", rec.Code)
	}
	pkt := rec.Body.Bytes()
	if len(pkt) != RadioDirectorFrameLen || pkt[0] != 'S' || pkt[1] != 0x11 {
		t.Fatalf("unexpected header/len: len=%d [0x%02x, 0x%02x]", len(pkt), pkt[0], pkt[1])
	}

	// 2. Switch to Race Mode via binary CRSF command frame ('S', 0x12, seq=7, cmd=0x30, arg=1).
	cmdSwitchRace := []byte{'S', 0x12, 7, 0x30, 1, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(cmdSwitchRace))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if (pkt[2]&radioBFFFlagRaceMode) == 0 || pkt[6] != 7 {
		t.Fatalf("expected race mode & ackSeq=7, got flags=0x%02x ack=%d", pkt[2], pkt[6])
	}

	// 3. Configure Double Elimination race and test idempotent DNF toggle.
	cfgBody := `{"checkInAll":true,"generate":true,"templateId":"double_elimination"}`
	req = httptest.NewRequest(http.MethodPut, "/v1/race/sessions/current/config", strings.NewReader(cfgBody))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("PUT /v1/race/sessions/current/config status = %d: %s", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current", strings.NewReader(`{"directorRadioUid":"AA1122334455"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	mutBefore := mutations
	cmdToggleDNF := []byte{'S', 0x12, 8, 0x17, 1, 0}
	for attempt := 0; attempt < 2; attempt++ {
		req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(cmdToggleDNF))
		req.Header.Set("X-SlapRF-UID", "AA1122334455")
		rec = httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		pkt = rec.Body.Bytes()
		seat1Code := binary.LittleEndian.Uint16(pkt[14+8 : 14+10])
		if seat1Code != 0xFFFF {
			t.Fatalf("attempt %d seat1Code = 0x%04x, want 0xFFFF", attempt, seat1Code)
		}
	}
	if mutations != mutBefore+1 {
		t.Fatalf("mutations = %d, want %d", mutations, mutBefore+1)
	}
}

func TestRadioPagedPilotAndDirectorFlows(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	pilotUID := "44F381E29B0D"

	// 1. Unbound pilot radio requesting Pilot Practice page 0x15 gets redirected to 0x1A Claim Callsign page.
	req := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15", nil)
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt := rec.Body.Bytes()
	if len(pkt) != RadioDirectorFrameLen || pkt[1] != radioPagePilotClaimUID {
		t.Fatalf("expected 0x1A claim page for unbound UID, got 0x%02x", pkt[1])
	}
	firstChoiceSlot := pkt[8]
	if firstChoiceSlot == 0 {
		t.Fatalf("expected non-zero first pilot slot in 0x1A claim grid")
	}

	// 2. Pilot taps their callsign (PILOT_CLAIM_SLOT = 0x40) -> returns 0x15 Practice Pilot page!
	claimCmd := []byte{'S', 0x12, 1, 0x40, firstChoiceSlot, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(claimCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if pkt[1] != radioPagePracPilotMain || pkt[3] != firstChoiceSlot {
		t.Fatalf("expected page 0x15 for slot %d after claim, got page=0x%02x slot=%d", firstChoiceSlot, pkt[1], pkt[3])
	}

	// 3. Practice Pilot claims an unoccupied Raceband channel (R7 = 0x17) via 0x47, then toggles GO TO PITS via 0x48.
	claimChCmd := []byte{'S', 0x12, 2, 0x47, 0x17, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(claimChCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	// pkt[4] bit 7 (0x80) is the simulator "pilot airborne" flag (25bd10ae); the channel is the low 7 bits.
	if (pkt[4]&0x7F) != 0x17 || (pkt[2]&0x02) == 0 {
		t.Fatalf("expected pilot channel R7 (0x17) active on track, got ch=0x%02x flags=0x%02x", pkt[4], pkt[2])
	}

	pitCmd := []byte{'S', 0x12, 3, 0x48, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(pitCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if (pkt[2] & 0x02) != 0 {
		t.Fatalf("expected pilot in pits (bit1=0), got flags=0x%02x", pkt[2])
	}

	// 4. Configure an Open Qualifier race, self-slot onto ZippyQ BOARD (0x18 + 0x45), mark READY (0x42), and verify Director sees Ready dot!
	cfgBody := `{"checkInAll":false,"generate":true,"config":{"mainFormat":"open_qualifier"}}`
	req = httptest.NewRequest(http.MethodPut, "/v1/race/sessions/current/config", strings.NewReader(cfgBody))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("configure open_qualifier failed: %d %s", rec.Code, rec.Body.String())
	}
	req = httptest.NewRequest(http.MethodPut, "/v1/timing/mode", strings.NewReader(`{"mode":"race"}`))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)

	// Starting from 0 Open Qualifier packs, Pilot taps (col=0 -> Pack 1, seat=2) via 0x45 -> Pack 1 is created on demand and Seat 2 == YOU!
	joinCmd := []byte{'S', 0x12, 4, 0x45, 0, 2}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x18", bytes.NewReader(joinCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if pkt[1] != radioPageRacePilotBoard {
		t.Fatalf("expected 0x18 board page, got 0x%02x", pkt[1])
	}
	// Page 0x18 uses encodePageRacePilotQueue: row 0 starts at pkt[10] (6-byte label + 4×4-byte seats),
	// so Seat 2 (index 1) has its band/channel+YOU byte at pkt[10 + 6 + 1*4] = pkt[20] with bit 7 (0x80) = YOU.
	if (pkt[20] & 0x80) == 0 {
		t.Fatalf("expected ZippyQ Pack 1 Seat 2 YOU bit (0x80) set at pkt[20], got 0x%02x", pkt[20])
	}

	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current", strings.NewReader(`{"directorRadioUid":"BB1122334455"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// Joining a queue seat does not prematurely mark the pilot staged Ready on the pads until they tap READY UP (0x42).
	readyCmd := []byte{'S', 0x12, 5, 0x42, 1, 1}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x17", bytes.NewReader(readyCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if (rec.Body.Bytes()[2] & 0x02) == 0 {
		t.Fatalf("expected pilot Ready bit (0x02) set on 0x17 after 0x42 READY UP, got flags=0x%02x", rec.Body.Bytes()[2])
	}

	alertCmd := []byte{'S', 0x12, 12, 0x19, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x11", bytes.NewReader(alertCmd))
	req.Header.Set("X-SlapRF-UID", "BB1122334455")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	dirPkt := rec.Body.Bytes()
	seat2BandCh := dirPkt[14+1*10+6]
	if (seat2BandCh & 0x80) == 0 {
		t.Fatalf("expected Director seat 2 Ready bit (0x80) set, got 0x%02x", seat2BandCh)
	}

	// Verify ?encoding=hex response for WasmSimTransport
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x17&encoding=hex", nil)
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	var hexOut struct {
		Hex string `json:"hex"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &hexOut); err != nil {
		t.Fatalf("unmarshal hex response failed: %v", err)
	}
	decoded, err := hex.DecodeString(hexOut.Hex)
	if err != nil || len(decoded) != RadioDirectorFrameLen || decoded[1] != radioPageRacePilotMain {
		t.Fatalf("invalid decoded hex frame: err=%v len=%d", err, len(decoded))
	}
	if decoded[5] == 0 {
		t.Fatalf("expected non-zero alertSeq on Pilot 0x17 page after Director ALERT + VTX")
	}
}

func TestRadioBFFMarshalRssiWaveformAndPeakToggle(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	// Configure & start a race heat so we can ingest real Start/Finish RSSI peaks for Seat 1.
	cfgBody := `{"checkInAll":true,"generate":true,"templateId":"double_elimination"}`
	req := httptest.NewRequest(http.MethodPut, "/v1/race/sessions/current/config", strings.NewReader(cfgBody))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("configure race failed: %d", rec.Code)
	}

	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current/heats/current:start", strings.NewReader(`{"preemptOngoing":true}`))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("start heat failed: %d %s", rec.Code, rec.Body.String())
	}

	rs := simEng.RaceSnapshot()
	h0 := rs.Heats[0]
	seat0 := h0.Seats[0]
	pilotIdx := seat0.PilotSlotIndex - 1
	_, gates, _, _, _ := simEng.StateSnapshot()
	sfTimerID := gates[0].AssignedTimerID

	pushSample := func(tsUs uint64, dbm float32) {
		var f domain.TimerTelemetryFrame
		f.TimerID = sfTimerID
		f.TimestampUs = tsUs
		for i := range f.RSSI {
			f.RSSI[i] = -93
		}
		if pilotIdx >= 0 && pilotIdx < len(f.RSSI) {
			f.RSSI[pilotIdx] = dbm
		}
		simEng.IngestTelemetryFrame(f)
	}

	hornUs := h0.CountdownEndUs
	pushSample(hornUs+200_000, -90)
	// Holeshot pass at +1.2s
	pushSample(hornUs+1_000_000, -58)
	pushSample(hornUs+1_200_000, -40)
	pushSample(hornUs+1_500_000, -85)
	// Lap 1 pass at +12.0s
	pushSample(hornUs+6_000_000, -91)
	pushSample(hornUs+11_800_000, -55)
	pushSample(hornUs+12_000_000, -38)
	pushSample(hornUs+12_400_000, -88)
	pushSample(hornUs+16_000_000, -92)

	// Poll Marshal RSSI via zero-reflash ?p=0x11&o=128 (0x80 | seat=0) AND explicit ?p=0x1b&o=0
	for _, url := range []string{"/v1/radio/frame?p=0x11&o=128", "/v1/radio/frame?p=0x1b&o=0"} {
		req = httptest.NewRequest(http.MethodGet, url, nil)
		rec = httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s status = %d", url, rec.Code)
		}
		pkt := rec.Body.Bytes()
		if len(pkt) != RadioDirectorFrameLen || pkt[0] != 'S' || pkt[1] != radioPageRaceMarshalRssi {
			t.Fatalf("%s returned len=%d hdr=[0x%02x,0x%02x]", url, len(pkt), pkt[0], pkt[1])
		}
		if (pkt[2] & (1 << 3)) == 0 {
			t.Fatalf("%s expected hasSamples bit3 set, got flags=0x%02x", url, pkt[2])
		}
		if pkt[5] != 1 {
			t.Fatalf("%s expected seatLaps=1 (HS + L1), got %d", url, pkt[5])
		}
		if pkt[9] == 0 || pkt[10] == 0 {
			t.Fatalf("%s expected >=2 crossing markers in pkt[9..10], got [0x%02x, 0x%02x]", url, pkt[9], pkt[10])
		}
		// Unpack all 52 x 6-bit bins and verify peak rises well above enterLevel
		var maxBin uint8
		for g := 0; g < 13; g++ {
			off := 15 + g*3
			b0, b1, b2 := pkt[off], pkt[off+1], pkt[off+2]
			s := [4]uint8{
				b0 & 0x3F,
				(b0 >> 6) | ((b1 & 0x0F) << 2),
				(b1 >> 4) | ((b2 & 0x03) << 4),
				b2 >> 2,
			}
			for _, v := range s {
				if v > maxBin {
					maxBin = v
				}
			}
		}
		if maxBin <= pkt[4] {
			t.Fatalf("%s expected unpacked RSSI peak (%d) > enterLevel (%d)", url, maxBin, pkt[4])
		}
	}

	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current", strings.NewReader(`{"directorRadioUid":"CC1122334455"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// Tap Peak #2 (ordinal 1 -> Lap 1) via CMD_RACE_MARSHAL (0x1A, seat=1, ruling=0x80|1) -> scratches Lap 1!
	togglePeakCmd := []byte{'S', 0x12, 21, 0x1A, 1, 0x80 | 1}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1b&o=0", bytes.NewReader(togglePeakCmd))
	req.Header.Set("X-SlapRF-UID", "CC1122334455")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt := rec.Body.Bytes()
	if pkt[1] != radioPageRaceMarshalRssi || pkt[3] != 21 {
		t.Fatalf("expected 0x1B response with ack=21, got page=0x%02x ack=%d", pkt[1], pkt[3])
	}
	if pkt[5] != 0 || (pkt[10]&0x40) == 0 {
		t.Fatalf("expected seatLaps=0 and marker #2 scratched bit6 (0x40) set, got laps=%d m2=0x%02x", pkt[5], pkt[10])
	}

	// Restore Peak #2, then nudge Peak #2 right via CMD 0x1B (op=2, seatZero=0, cxOrd=1)
	restoreCmd := []byte{'S', 0x12, 22, 0x1A, 1, 0x80 | 1}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1b&o=0", bytes.NewReader(restoreCmd))
	req.Header.Set("X-SlapRF-UID", "CC1122334455")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	binBefore := rec.Body.Bytes()[10] & 0x3F

	nudgeRightCmd := []byte{'S', 0x12, 23, 0x1B, (2 << 4) | 0, 1}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1b&o=0", bytes.NewReader(nudgeRightCmd))
	req.Header.Set("X-SlapRF-UID", "CC1122334455")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	binAfterRight := rec.Body.Bytes()[10] & 0x3F
	if binAfterRight <= binBefore {
		t.Fatalf("expected nudge right to advance crossing bin: before=%d after=%d", binBefore, binAfterRight)
	}

	// Add a manual crossing at bin 46 via CMD 0x1B (op=4, seatZero=0, bin1=46) -> laps becomes 2 and marker #3 appears!
	addManualCmd := []byte{'S', 0x12, 24, 0x1B, (4 << 4) | 0, 46}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1b&o=0", bytes.NewReader(addManualCmd))
	req.Header.Set("X-SlapRF-UID", "CC1122334455")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if pkt[5] != 2 || pkt[11] == 0 {
		t.Fatalf("expected seatLaps=2 and 3rd marker populated after manual add_crossing, got laps=%d m3=0x%02x", pkt[5], pkt[11])
	}

	// Delete the 3rd crossing (ordinal 2) via CMD 0x1B (op=3, seatZero=0, cxOrd=2) -> laps returns to 1 and marker #3 clears!
	delCmd := []byte{'S', 0x12, 25, 0x1B, (3 << 4) | 0, 2}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1b&o=0", bytes.NewReader(delCmd))
	req.Header.Set("X-SlapRF-UID", "CC1122334455")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if pkt[5] != 1 || pkt[11] != 0 {
		t.Fatalf("expected seatLaps=1 and 3rd marker cleared after delete_crossing, got laps=%d m3=0x%02x", pkt[5], pkt[11])
	}
}

func TestRadioBFFErrorModalAndHeartbeatOffset(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	// 1. Verify heartbeat bit 0x40 on offset is masked cleanly on both normal pages and 0x80 Marshal RSSI.
	req := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x11&o=64", nil) // 0x40
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.Len() != RadioDirectorFrameLen {
		t.Fatalf("GET ?p=0x11&o=64: code=%d len=%d", rec.Code, rec.Body.Len())
	}
	if rec.Body.Bytes()[1] != radioPageRaceDirRun {
		t.Fatalf("expected page 0x11 when only heartbeat bit 0x40 is set, got 0x%02x", rec.Body.Bytes()[1])
	}

	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x11&o=193", nil) // 0x80 | 0x40 | 1 -> seat 2 Marshal RSSI
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.Bytes()[1] != radioPageRaceMarshalRssi {
		t.Fatalf("expected page 0x1B when 0x80|0x40|1 is requested, got 0x%02x", rec.Body.Bytes()[1])
	}
	if (rec.Body.Bytes()[2] & 0x03) != 1 {
		t.Fatalf("expected seatZero=1 after stripping heartbeat bit 0x40, got flags=0x%02x", rec.Body.Bytes()[2])
	}

	// 2. Configure a 4-seat Open Qualifier race (with 1 empty seat), start the heat, then attempt CMD_RACE_ALERT_VTX (0x19, arg0=0) while running -> Page 0x1E Error Modal!
	cfgBody := `{"checkInAll":true,"generate":true,"templateId":"open_qualifier","config":{"pilotsPerHeat":4}}`
	req = httptest.NewRequest(http.MethodPut, "/v1/race/sessions/current/config", strings.NewReader(cfgBody))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("configure race failed: %d", rec.Code)
	}

	firstHeatID := simEng.RaceSnapshot().Heats[0].ID
	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current/heats/"+firstHeatID+"/seats/4", strings.NewReader(`{"pilotSlotIndex":0}`))
	req.Header.Set("Content-Type", "application/json")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("clear seat 4 failed: %d %s", rec.Code, rec.Body.String())
	}

	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current", strings.NewReader(`{"directorRadioUid":"44F381E29B0D"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	startCmd := []byte{'S', 0x12, 31, 0x10, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(startCmd))
	req.Header.Set("X-SlapRF-UID", "44F381E29B0D")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("start heat: %d", rec.Code)
	}

	srv.radioMu.Lock()
	vtxSeqBefore := srv.radioVtxPushSeq
	srv.radioMu.Unlock()

	pushWhileRunning := []byte{'S', 0x12, 32, 0x19, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(pushWhileRunning))
	req.Header.Set("X-SlapRF-UID", "44F381E29B0D")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.Len() != RadioDirectorFrameLen {
		t.Fatalf("pushWhileRunning: code=%d len=%d", rec.Code, rec.Body.Len())
	}
	errPkt := rec.Body.Bytes()
	if errPkt[0] != 'S' || errPkt[1] != radioPageError {
		t.Fatalf("expected Page 0x1E error frame, got [0x%02x, 0x%02x]", errPkt[0], errPkt[1])
	}
	if errPkt[6] != 32 {
		t.Fatalf("expected ackSeq=32 in Page 0x1E pkt[6], got %d", errPkt[6])
	}
	title := strings.TrimRight(string(errPkt[7:19]), "\x00")
	detail := strings.TrimRight(string(errPkt[19:54]), "\x00")
	if title != "VTX BLOCKED" || !strings.Contains(detail, "VTX push blocked") {
		t.Fatalf("unexpected Page 0x1E title/detail: %q / %q", title, detail)
	}

	srv.radioMu.Lock()
	vtxSeqAfter := srv.radioVtxPushSeq
	srv.radioMu.Unlock()
	if vtxSeqAfter != vtxSeqBefore {
		t.Fatalf("expected radioVtxPushSeq unchanged on 409 error: before=%d after=%d", vtxSeqBefore, vtxSeqAfter)
	}

	// Duplicate retry of seq=32 replays identical errSeq so CRSF retries are idempotent.
	reqRetry := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(pushWhileRunning))
	reqRetry.Header.Set("X-SlapRF-UID", "44F381E29B0D")
	recRetry := httptest.NewRecorder()
	mux.ServeHTTP(recRetry, reqRetry)
	if recRetry.Body.Bytes()[1] != radioPageError || recRetry.Body.Bytes()[2] != errPkt[2] {
		t.Fatalf("expected duplicate retry to replay same Page 0x1E errSeq=%d, got page=0x%02x seq=%d",
			errPkt[2], recRetry.Body.Bytes()[1], recRetry.Body.Bytes()[2])
	}

	// 3. Marshal empty seat -> Page 0x1E "EMPTY SEAT".
	marshalEmpty := []byte{'S', 0x12, 33, 0x1A, 4, 1}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(marshalEmpty))
	req.Header.Set("X-SlapRF-UID", "44F381E29B0D")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	errPkt = rec.Body.Bytes()
	if errPkt[1] != radioPageError || strings.TrimRight(string(errPkt[7:19]), "\x00") != "EMPTY SEAT" {
		t.Fatalf("expected EMPTY SEAT error modal, got page=0x%02x title=%q", errPkt[1], strings.TrimRight(string(errPkt[7:19]), "\x00"))
	}
}

func TestRadioPracticeWizardBindingPhraseAndSharedChannelArming(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	// Start the default Practice session and put Pilot 1 on R1 (5658 MHz) with radio UID_A.
	const uidA = "44F381E29B0D"
	const uidB = "7C00FF31A844"

	req := httptest.NewRequest(http.MethodPost, "/v1/practice/sessions/current:start", strings.NewReader(`{"preemptOngoing":true}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("start practice failed: %d %s", rec.Code, rec.Body.String())
	}

	// Pair UID_A to Slot 1 and claim R1 (0x11)
	claimP1 := []byte{'S', 0x12, 1, 0x40, 1, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0", bytes.NewReader(claimP1))
	req.Header.Set("X-SlapRF-UID", uidA)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	claimR1P1 := []byte{'S', 0x12, 2, 0x47, 0x11, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0", bytes.NewReader(claimR1P1))
	req.Header.Set("X-SlapRF-UID", uidA)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// Step 1 of Wizard: Arriving Pilot B (unpaired UID_B) creates brand-new pilot "WHOOP" via 0x4A!
	createP2 := append([]byte{'S', 0x12, 10, 0x4A, 0, 1}, []byte("WHOOP")...)
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(createP2))
	req.Header.Set("X-SlapRF-UID", uidB)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.Bytes()[1] != radioPagePracPilotMain {
		t.Fatalf("expected 0x4A create to return Page 0x15, got code=%d page=0x%02x", rec.Code, rec.Body.Bytes()[1])
	}
	whoopSlot := int(rec.Body.Bytes()[3])
	if whoopSlot <= 1 {
		t.Fatalf("expected newly created pilot slot > 1, got %d", whoopSlot)
	}

	// Step 2 of Wizard: Pilot B sends ExpressLRS binding phrase "pilot-whoop-phrase" via 0x4B!
	const phrase = "pilot-whoop-phrase"
	wantDerivedUID := elrsosd.DeriveUIDHex(phrase)
	setPhrase := append([]byte{'S', 0x12, 11, 0x4B, 0, 0}, []byte(phrase)...)
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0", bytes.NewReader(setPhrase))
	req.Header.Set("X-SlapRF-UID", uidB)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.Bytes()[1] != radioPagePracPilotMain {
		t.Fatalf("expected 0x4B set_phrase to return Page 0x15, got code=%d page=0x%02x", rec.Code, rec.Body.Bytes()[1])
	}
	if (rec.Body.Bytes()[2] & (1 << 4)) == 0 {
		t.Fatalf("expected hasElrs bit4 set on Page 0x15 after 0x4B, got flags=0x%02x", rec.Body.Bytes()[2])
	}
	pilots, gates, _, _, _ := simEng.StateSnapshot()
	var foundWhoop *domain.PilotSlot
	for i := range pilots {
		if pilots[i].SlotIndex == whoopSlot {
			foundWhoop = &pilots[i]
			break
		}
	}
	if foundWhoop == nil || foundWhoop.ELRSGogglesUID != wantDerivedUID || foundWhoop.ELRSRadioUID != wantDerivedUID {
		t.Fatalf("expected WHOOP ELRS UIDs = %s, got %+v", wantDerivedUID, foundWhoop)
	}
	if !simEng.ELRSBackpackConfig().Enabled {
		t.Fatalf("expected ELRSBackpackConfig.Enabled auto-enabled after phrase setup")
	}

	// Step 3 of Wizard: Pilot B ALSO picks R1 (0x11) to SHARE R1 with Pilot 1!
	shareR1P2 := []byte{'S', 0x12, 12, 0x47, 0x11, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0", bytes.NewReader(shareR1P2))
	req.Header.Set("X-SlapRF-UID", uidB)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pktB := rec.Body.Bytes()
	if pktB[1] != radioPagePracPilotMain || (pktB[2]&(1<<5)) == 0 {
		t.Fatalf("expected myChannelShared bit5 set on Page 0x15 when sharing R1, got page=0x%02x flags=0x%02x", pktB[1], pktB[2])
	}

	// Verify BOTH Pilot 1 and WHOOP remain on R1 in PracticeSnapshot (neither was blanked to 0)!
	ps := simEng.PracticeSnapshot()
	r1Count := 0
	for _, sp := range ps.Sessions[0].Pilots {
		if sp.Band == domain.BandRaceband && sp.Channel == 1 {
			r1Count++
		}
	}
	if r1Count != 2 {
		t.Fatalf("expected 2 pilots sharing R1 in practice session, got %d (%+v)", r1Count, ps.Sessions[0].Pilots)
	}

	// Helper to simulate a clean 5.8 GHz gate pass across all course gates on whichever RF slot is currently Enabled for 5658 MHz!
	flyGatePass := func(tsUs uint64, gateIdx int) {
		curPilots, curGates, _, _, _ := simEng.StateSnapshot()
		g := curGates[gateIdx]
		sendFrame := func(t uint64, peak float32) {
			var f domain.TimerTelemetryFrame
			f.TimerID = g.AssignedTimerID
			f.TimestampUs = t
			for i := range f.RSSI {
				f.RSSI[i] = -92
			}
			for i := range curPilots {
				if curPilots[i].FrequencyMHz == 5658 && curPilots[i].Enabled {
					f.RSSI[i] = peak
				}
			}
			simEng.IngestTelemetryFrame(f)
		}
		sendFrame(tsUs, -90)
		sendFrame(tsUs+120_000, -42)
		sendFrame(tsUs+320_000, -90)
	}
	orderedGates := append([]domain.TrackGate(nil), gates...)
	flyOneFullLap := func(startUs uint64) uint64 {
		tCur := startUs
		// Pass start/finish (holeshot) + any sector gates + start/finish again (> minLapSec)
		flyGatePass(tCur, 0)
		stepUs := uint64(4_000_000)
		for gi := 1; gi < len(orderedGates); gi++ {
			tCur += stepUs
			flyGatePass(tCur, gi)
		}
		tCur += 8_000_000
		flyGatePass(tCur, 0)
		return tCur + 2_000_000
	}

	// 4. Pilot 1 ARMS CH5 (0x4C, arg0=1) -> R1 RF attribution routes to Slot 1!
	armP1 := []byte{'S', 0x12, 3, 0x4C, 1, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=32", bytes.NewReader(armP1))
	req.Header.Set("X-SlapRF-UID", uidA)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// While Pilot 1 is ARMED on R1, Pilot B sees otherArmed bit7 on Page 0x15, and trying to push/claim R1 returns Page 0x1E "SHARED IN AIR"!
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=0", nil)
	req.Header.Set("X-SlapRF-UID", uidB)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if (rec.Body.Bytes()[2] & (1 << 7)) == 0 {
		t.Fatalf("expected otherArmedOnMyCh bit7 set for Pilot B while Pilot 1 is armed, got flags=0x%02x", rec.Body.Bytes()[2])
	}
	tryBlast := []byte{'S', 0x12, 13, 0x47, 0x11, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0", bytes.NewReader(tryBlast))
	req.Header.Set("X-SlapRF-UID", uidB)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Body.Bytes()[1] != radioPageError || strings.TrimRight(string(rec.Body.Bytes()[7:19]), "\x00") != "CH IN AIR" {
		t.Fatalf("expected CH IN AIR safety modal when co-pilot is flying, got page=0x%02x title=%q",
			rec.Body.Bytes()[1], strings.TrimRight(string(rec.Body.Bytes()[7:19]), "\x00"))
	}

	nextTs := flyOneFullLap(10_000_000)
	ps = simEng.PracticeSnapshot()
	if len(ps.Sessions[0].Laps) != 1 || ps.Sessions[0].Laps[0].SlotIndex != 1 {
		t.Fatalf("expected Lap 1 attributed to armed Pilot 1 (slot 1), got %+v", ps.Sessions[0].Laps)
	}

	// 5. Pilot 1 DISARMS, then Pilot B ("WHOOP") ARMS via CMD_POLL offset bit 0x20 -> R1 hands off to WHOOP!
	disarmP1 := []byte{'S', 0x12, 4, 0x4C, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0", bytes.NewReader(disarmP1))
	req.Header.Set("X-SlapRF-UID", uidA)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x15&o=32", nil) // o=0x20 (radioArmedOffBit)
	req.Header.Set("X-SlapRF-UID", uidB)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if (rec.Body.Bytes()[2] & (1 << 6)) == 0 {
		t.Fatalf("expected myActiveOnRF bit6 set for WHOOP after arming, got flags=0x%02x", rec.Body.Bytes()[2])
	}

	_ = flyOneFullLap(nextTs + 20_000_000)
	ps = simEng.PracticeSnapshot()
	if len(ps.Sessions[0].Laps) != 2 || ps.Sessions[0].Laps[1].SlotIndex != whoopSlot || ps.Sessions[0].Laps[1].Callsign != "WHOOP" {
		t.Fatalf("expected 2nd R1 lap attributed to armed WHOOP (slot %d), got %+v", whoopSlot, ps.Sessions[0].Laps)
	}
}

func TestRadioDirectorSetupWizardSessionsAndFlyingDirector(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	const dirUID = "D12EC702FACE"

	// 1. Cold-connect Race Director polls Page 0x1C (o=0: Race Events list).
	// Initially server is in Practice mode with no generated races, so sessionReady (bit 4) must be 0.
	req := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1C&o=0", nil)
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.Len() != RadioDirectorFrameLen {
		t.Fatalf("GET Page 0x1C failed: code=%d len=%d", rec.Code, rec.Body.Len())
	}
	pkt := rec.Body.Bytes()
	if pkt[0] != 'S' || pkt[1] != radioPageDirSessions {
		t.Fatalf("expected Page 0x1C magic, got [0]=0x%02x [1]=0x%02x", pkt[0], pkt[1])
	}
	if (pkt[2] & 0x10) != 0 {
		t.Fatalf("expected sessionReady=0 before race creation, got dirFlags=0x%02x", pkt[2])
	}

	// 2. Race Director creates a brand-new Open Qualifier ("Friday Whoops") via 0x32,
	//    then the SlapRF app assigns dirUID as Director so it appears in Page 0x1C.
	createRace := append([]byte{'S', 0x12, 1, 0x32, 0, 0}, []byte("Friday Whoops")...)
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1C&o=0", bytes.NewReader(createRace))
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("0x32 DIR_CREATE_RACE failed: %d", rec.Code)
	}
	pkt = rec.Body.Bytes()
	if pkt[1] != radioPageDirSessions {
		t.Fatalf("expected 0x32 to stay on Page 0x1C, got 0x%02x", pkt[1])
	}
	if (pkt[2]&0x02) == 0 || (pkt[2]&0x10) == 0 {
		t.Fatalf("expected serverInRaceMode (0x02) and sessionReady (0x10) set, got dirFlags=0x%02x", pkt[2])
	}
	if pkt[7] != 0 {
		t.Fatalf("expected unassigned race to be hidden from Page 0x1C until Director is assigned in app, got total=%d", pkt[7])
	}
	for _, r := range simEng.EventSnapshot().Races {
		if r.Config.EventName == "Friday Whoops" {
			req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/"+r.RaceID, strings.NewReader(`{"directorRadioUid":"`+dirUID+`"}`))
			req.Header.Set("Content-Type", "application/json")
			mux.ServeHTTP(httptest.NewRecorder(), req)
		}
	}
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1C&o=0", nil)
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	rowName := strings.TrimRight(string(pkt[21:35]), "\x00 ")
	if rowName != "Friday Whoops" {
		t.Fatalf("expected newest race row name 'Friday Whoops', got %q", rowName)
	}
	heatCount := binary.LittleEndian.Uint16(pkt[18:20])
	if heatCount == 0 {
		t.Fatalf("expected generated Open Qualifier heats > 0, got 0")
	}

	// 3. Create a second race ("Sunday Bracket", arg0=1 double_elimination), authorize dirUID, then switch back to "Friday Whoops" (idx1=2) via 0x31!
	createDe := append([]byte{'S', 0x12, 2, 0x32, 1, 0}, []byte("Sunday Bracket")...)
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1C&o=0", bytes.NewReader(createDe))
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	for _, r := range simEng.EventSnapshot().Races {
		if r.Config.EventName == "Sunday Bracket" {
			req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/"+r.RaceID, strings.NewReader(`{"directorRadioUid":"`+dirUID+`"}`))
			req.Header.Set("Content-Type", "application/json")
			mux.ServeHTTP(httptest.NewRecorder(), req)
		}
	}
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1C&o=0", nil)
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if pkt[7] < 2 || pkt[15] != 1 {
		t.Fatalf("expected >=2 races with idx 1 selected, got total=%d sel=%d", pkt[7], pkt[15])
	}
	// Plain selection (arg1=0) selects without activating; explicit activate (arg1=2) activates 'Friday Whoops'.
	selectFirstCreated := []byte{'S', 0x12, 3, 0x31, 2, 2}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1C&o=0", bytes.NewReader(selectFirstCreated))
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if pkt[15] != 2 || simEng.RaceSnapshot().Config.EventName != "Friday Whoops" {
		t.Fatalf("expected 0x31 to select 'Friday Whoops' (selIdx=2), got sel=%d active=%q", pkt[15], simEng.RaceSnapshot().Config.EventName)
	}

	// 4. Wizard Step 2 ("Are You Also Flying?"): Director polls Page 0x1A, then claims Pilot Slot 1 with arg1=1 (Flying Director).
	// Must stay on Director page 0x1C rather than hijacking onto Pilot page 0x17!
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1A&o=0", nil)
	req.Header.Set("X-SlapRF-UID", dirUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	claimFlyingDir := []byte{'S', 0x12, 4, 0x40, 1, 1}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(claimFlyingDir))
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if pkt[1] != radioPageDirSessions || (pkt[2]&0x04) == 0 || pkt[3] != 1 {
		t.Fatalf("expected Flying Director 0x40(arg1=1) to return Page 0x1C paired to slot 1, got page=0x%02x flags=0x%02x slot=%d", pkt[1], pkt[2], pkt[3])
	}

	// 5. Director switches to Practice Director Wizard (0x34 DIR_CREATE_PRAC "Evening Whoop"), then unbinds to "Director Only" (0x41, arg0=1).
	createPrac := append([]byte{'S', 0x12, 5, 0x34, 0, 0}, []byte("Evening Whoop")...)
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1C&o=16", bytes.NewReader(createPrac))
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if pkt[1] != radioPageDirSessions || (pkt[2]&0x01) == 0 || (pkt[2]&0x10) == 0 {
		t.Fatalf("expected Practice Page 0x1C with sessionReady=1 after 0x34, got page=0x%02x flags=0x%02x", pkt[1], pkt[2])
	}
	for _, ps := range simEng.PracticeSnapshot().Sessions {
		if ps.Name == "Evening Whoop" {
			req = httptest.NewRequest(http.MethodPatch, "/v1/practice/sessions/"+ps.SessionID, strings.NewReader(`{"directorRadioUid":"`+dirUID+`"}`))
			req.Header.Set("Content-Type", "application/json")
			mux.ServeHTTP(httptest.NewRecorder(), req)
		}
	}
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1C&o=16", nil)
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	pracRowName := strings.TrimRight(string(pkt[21:35]), "\x00 ")
	if pracRowName != "Evening Whoop" {
		t.Fatalf("expected newest practice row 'Evening Whoop', got %q", pracRowName)
	}

	unbindDirOnly := []byte{'S', 0x12, 6, 0x41, 1, 1}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x11&o=0", bytes.NewReader(unbindDirOnly))
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if pkt[1] == radioPagePilotClaimUID {
		t.Fatalf("expected Director Only 0x41(arg0=1) NOT to redirect onto Pilot Claim 0x1A")
	}
}

func TestRadioBFFZippyQAutoGenerateAndEditingRaceIsolation(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	const pilotUID = "00:44:55:66:77:88"

	// 1. Bind pilotUID to slot 2 via 0x40
	claimCmd := []byte{'S', 0x12, 1, 0x40, 2, 2}
	req := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x18", bytes.NewReader(claimCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("claim failed: %d", rec.Code)
	}

	// 2. Create an active Open Qualifier race (kept in LifecycleActive so it stays the ongoing active race),
	//    then create a SEPARATE draft race so e.editingRaceID points to a different race!
	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions", strings.NewReader(`{"name":"Active ZippyQ"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	cfgBody := `{"checkInAll":false,"generate":true,"config":{"eventName":"Active ZippyQ","mainFormat":"open_qualifier","pilotsPerHeat":4}}`
	req = httptest.NewRequest(http.MethodPut, "/v1/race/sessions/current/config", strings.NewReader(cfgBody))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current:start", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	activeRaceID := simEng.RaceSnapshot().RaceID
	if activeRaceID == "" {
		t.Fatalf("expected activeRaceID")
	}

	// Create a second draft race (sets editingRaceID inside Engine while activeRaceID stays ongoing)
	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions", strings.NewReader(`{"name":"Other Draft Bracket"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	if simEng.RaceSnapshot().RaceID != activeRaceID {
		t.Fatalf("expected active race %q to remain active while Other Draft Bracket is in editingRaceID", activeRaceID)
	}

	// 3. Pilot taps + JOIN on Pack 1 Seat 3 via 0x45: must auto-generate Pack 1 in activeRaceID (NOT error with NO HEAT!)
	joinPack1 := []byte{'S', 0x12, 2, 0x45, 0, 3}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x18", bytes.NewReader(joinPack1))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt := rec.Body.Bytes()
	if pkt[1] == radioPageError {
		t.Fatalf("unexpected 0x1E error page when joining Pack 1: title=%q detail=%q", string(pkt[4:20]), string(pkt[20:54]))
	}
	if pkt[1] != radioPageRacePilotBoard {
		t.Fatalf("expected 0x18 board page, got 0x%02x", pkt[1])
	}
	// Page 0x18 now uses the paged Queue layout (see encodePageRacePilotQueue), so assert the
	// authoritative engine state instead of fixed byte offsets: slot 2 must sit in Seat 3 of a heat.
	foundSeat3 := false
	for _, h := range simEng.RaceSnapshot().Heats {
		if len(h.Seats) >= 3 && h.Seats[2].PilotSlotIndex == 2 {
			foundSeat3 = true
		}
	}
	if !foundSeat3 {
		t.Fatalf("expected pilot slot 2 seated on Pack 1 Seat 3 after 0x45 join")
	}

	// 4. Pilot moves from Pack 1 (sole occupant) to virtual Pack 2 Seat 4 via 0x45:
	//    Pack 2 is auto-generated, vacated empty Pack 1 is cleaned up without breaking targetHeatID, and pilot is seated!
	joinPack2 := []byte{'S', 0x12, 3, 0x45, 1, 4}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x18", bytes.NewReader(joinPack2))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if pkt[1] == radioPageError {
		t.Fatalf("unexpected 0x1E error page when moving to Pack 2: title=%q detail=%q", string(pkt[4:20]), string(pkt[20:54]))
	}
	rs := simEng.RaceSnapshot()
	if rs.RaceID != activeRaceID {
		t.Fatalf("expected active race %q unchanged, got %q", activeRaceID, rs.RaceID)
	}
	foundSeat4 := false
	for _, h := range rs.Heats {
		if len(h.Seats) >= 4 && h.Seats[3].PilotSlotIndex == 2 {
			foundSeat4 = true
		}
	}
	if !foundSeat4 {
		t.Fatalf("expected pilot slot 2 seated on Seat 4 of newly generated Open Qualifier heat; heats=%+v", rs.Heats)
	}
}

func TestRadioBFFRaceCheckInOutUnseatAndRecheckIn(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	const pilotUID = "00:AA:BB:CC:DD:22"

	// 1. Director creates a race, checks in all roster pilots, and generates a Double Elimination bracket.
	req := httptest.NewRequest(http.MethodPost, "/v1/race/sessions", strings.NewReader(`{"name":"Sunday Bracket"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	cfgBody := `{"generate":true,"config":{"eventName":"Sunday Bracket","mainFormat":"double_elimination","pilotsPerHeat":4}}`
	req = httptest.NewRequest(http.MethodPut, "/v1/race/sessions/current/config", strings.NewReader(cfgBody))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// 2. Pilot 2 polls Page 0x1A (Self Check-In): even though Director pre-checked-in all pilots,
	//    Slot 2 has no radio UID bound yet so Slot 2 MUST appear in the list!
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x17&o=1", nil)
	req.Header.Set("X-SlapRF-UID", pilotUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1A&o=0", nil)
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt := rec.Body.Bytes()
	foundSlot2 := false
	for i := 0; i < int(pkt[2]) && i < 5; i++ {
		if pkt[8+i*9] == 2 {
			foundSlot2 = true
			break
		}
	}
	if !foundSlot2 {
		t.Fatalf("expected pre-checked-in unbound Slot 2 to appear in 0x1A Self Check-In list")
	}

	// 3. Pilot 2 claims Slot 2 via 0x40 (arg1=3): roster/seating is a no-op, and hasRunRaceHeat MUST be false on HeatReady!
	claimCmd := []byte{'S', 0x12, 1, 0x40, 2, 3}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1A", bytes.NewReader(claimCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Body.Bytes()[1] != radioPageRacePilotMain {
		t.Fatalf("expected 0x17 after Race Pilot claim, got 0x%02x", rec.Body.Bytes()[1])
	}

	// Check 0x17 sub-page 0xFF (o=1) & 0xFE (o=2): hasRunRaceHeat bit MUST NOT be set before heat runs!
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x17&o=1", nil)
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if (rec.Body.Bytes()[2] & 0x20) != 0 {
		t.Fatalf("expected EventInfo hasRunRaceHeat (bit 5) == false on unstarted HeatReady, got flags=0x%02x", rec.Body.Bytes()[2])
	}
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x17&o=2", nil)
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if (rec.Body.Bytes()[2] & 0x04) != 0 {
		t.Fatalf("expected Profile hasRunRaceHeat (bit 2) == false on unstarted HeatReady, got flags=0x%02x", rec.Body.Bytes()[2])
	}

	// 4. Before the race starts (Draft lifecycle, no heats started), Pilot 2 signs out (0x41, arg0=3, arg1=2):
	//    Must unseat Pilot 2 AND set checkedIn=false (NOT mark DNC!), and Slot 2 must reappear in 0x1A!
	checkoutCmd := []byte{'S', 0x12, 2, 0x41, 3, 2}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x17", bytes.NewReader(checkoutCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)

	rs := simEng.RaceSnapshot()
	for _, rp := range rs.Roster {
		if rp.SlotIndex == 2 {
			if rp.CheckedIn || rp.Attendance == domain.AttendanceDNC {
				t.Fatalf("expected pre-start race sign-out to uncheck pilot without DNC, got checkedIn=%v attendance=%q", rp.CheckedIn, rp.Attendance)
			}
		}
	}
	if pilotIsSeatedInUpcomingOrLiveRaceHeat(&rs, 2) {
		t.Fatalf("expected Pilot 2 to be completely unseated from unstarted heats after pre-start sign-out")
	}

	// 5. Pilot 2 checks BACK IN via 0x40: must appear in 0x1A, become CheckedIn=true & Active, AND get seated back into the bracket!
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1A&o=0", nil)
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	foundSlot2 = false
	for i := 0; i < int(pkt[2]) && i < 5; i++ {
		if pkt[8+i*9] == 2 {
			foundSlot2 = true
			break
		}
	}
	if !foundSlot2 {
		t.Fatalf("expected checked-out Slot 2 to reappear in 0x1A so pilot can check back in")
	}

	reclaimCmd := []byte{'S', 0x12, 3, 0x40, 2, 3}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1A", bytes.NewReader(reclaimCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	rs = simEng.RaceSnapshot()
	if !pilotIsSeatedInUpcomingOrLiveRaceHeat(&rs, 2) {
		t.Fatalf("expected Pilot 2 to be automatically re-seated into the bracket upon checking back in")
	}

	// 6. Start the race (:start -> LifecycleActive), even BEFORE Pilot 2's own heat runs:
	//    Profile hasRunRaceHeat bit MUST be true and signing out MUST mark Pilot 2 as DNC!
	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current:start", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x17&o=2", nil)
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if (rec.Body.Bytes()[2] & 0x04) == 0 {
		t.Fatalf("expected Profile DNC flag (bit 2) == true once race has started")
	}

	checkoutAfterStart := []byte{'S', 0x12, 4, 0x41, 3, 2}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x17", bytes.NewReader(checkoutAfterStart))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	rs = simEng.RaceSnapshot()
	for _, rp := range rs.Roster {
		if rp.SlotIndex == 2 && rp.Attendance != domain.AttendanceDNC {
			t.Fatalf("expected sign-out after race started to mark attendance=dnc, got %q", rp.Attendance)
		}
	}

	// Verify Pilot 2 STILL appears in 0x1A and can check back in (restoring attendance to active)!
	req = httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1A&o=0", nil)
	req.Header.Set("X-SlapRF-UID", pilotUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	foundSlot2 = false
	for i := 0; i < int(pkt[2]) && i < 5; i++ {
		if pkt[8+i*9] == 2 {
			foundSlot2 = true
			break
		}
	}
	if !foundSlot2 {
		t.Fatalf("expected DNC checked-out Slot 2 to remain in 0x1A so pilot can check back in")
	}

	reclaimAfterDnc := []byte{'S', 0x12, 5, 0x40, 2, 3}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1A", bytes.NewReader(reclaimAfterDnc))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	rs = simEng.RaceSnapshot()
	for _, rp := range rs.Roster {
		if rp.SlotIndex == 2 && rp.Attendance != domain.AttendanceActive {
			t.Fatalf("expected re-checking-in after DNC to restore attendance=active, got %q", rp.Attendance)
		}
	}
}

func TestRadioBFFConfirmAndNextHeatAction(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	req := httptest.NewRequest(http.MethodPost, "/v1/race/sessions", strings.NewReader(`{"name":"Confirm Next Test"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current/pilots:checkInAll", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	cfgBody := `{"generate":true,"config":{"eventName":"Confirm Next Test","mainFormat":"double_elimination","pilotsPerHeat":4,"countdownSec":0}}`
	req = httptest.NewRequest(http.MethodPut, "/v1/race/sessions/current/config", strings.NewReader(cfgBody))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	rs := simEng.RaceSnapshot()
	if len(rs.Heats) < 2 {
		t.Fatalf("expected at least 2 heats, got %d", len(rs.Heats))
	}
	heat1ID := rs.Heats[0].ID
	heat2ID := rs.Heats[1].ID

	// Start and stop Heat 1 so it enters HeatFinished (phase 5).
	if _, err := simEng.RaceControlActionWithOptions("", "start", heat1ID, true); err != nil {
		t.Fatalf("start heat1: %v", err)
	}
	if _, err := simEng.RaceControlActionWithOptions("", "stop", heat1ID, true); err != nil {
		t.Fatalf("stop heat1: %v", err)
	}

	// Send 0x14 (RACE_CONFIRM_NEXT) from authorized Race Director radio — must confirm Heat 1 and stage Heat 2 with ZERO error frame!
	dirUID := "AA:BB:CC:DD:EE:99"
	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current", strings.NewReader(`{"directorRadioUid":"`+dirUID+`"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)
	confirmNextCmd := []byte{'S', 0x12, 1, 0x14, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x11", bytes.NewReader(confirmNextCmd))
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 on 0x14, got %d", rec.Code)
	}
	pkt := rec.Body.Bytes()
	if len(pkt) != RadioDirectorFrameLen || pkt[1] == radioPageError {
		t.Fatalf("unexpected error frame on 0x14 CONFIRM & NEXT: page=0x%02X body=%q", pkt[1], string(pkt))
	}

	rs = simEng.RaceSnapshot()
	if rs.ActiveHeatID != heat2ID {
		t.Fatalf("expected ActiveHeatID=%s after 0x14 CONFIRM & NEXT, got %s", heat2ID, rs.ActiveHeatID)
	}

	// Select confirmed Heat 1 again (phase 6), then invoke 0x14 (NEXT HEAT) directly to verify standalone :nextHeat!
	if _, err := simEng.RaceControlActionWithOptions("", "select", heat1ID, false); err != nil {
		t.Fatalf("select heat1: %v", err)
	}
	nextOnlyCmd := []byte{'S', 0x12, 2, 0x14, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x11", bytes.NewReader(nextOnlyCmd))
	req.Header.Set("X-SlapRF-UID", dirUID)
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	pkt = rec.Body.Bytes()
	if len(pkt) != RadioDirectorFrameLen || pkt[1] == radioPageError {
		t.Fatalf("unexpected error frame on standalone 0x14 NEXT HEAT: page=0x%02X body=%q", pkt[1], string(pkt))
	}
	rs = simEng.RaceSnapshot()
	if rs.ActiveHeatID != heat2ID {
		t.Fatalf("expected standalone :nextHeat to advance from confirmed %s to %s, got %s", heat1ID, heat2ID, rs.ActiveHeatID)
	}
}

func TestRadioBFFPracticePilotSignOutChecksOutOfRoster(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	const pilotUID = "00:11:22:33:44:88"

	// Create and start a practice session.
	req := httptest.NewRequest(http.MethodPost, "/v1/practice/sessions", strings.NewReader(`{"name":"Evening Practice"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	req = httptest.NewRequest(http.MethodPost, "/v1/practice/sessions/current:start", strings.NewReader(`{}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// Pair radio UID to Slot 2 (pairOnly=true: arg1=0x12).
	pairCmd := []byte{'S', 0x12, 1, 0x40, 2, 0x12}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1C", bytes.NewReader(pairCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// Pilot joins practice from Step 3 via CMD_PILOT_JOIN_EVENT (0x4E, arg0=0).
	joinCmd := []byte{'S', 0x12, 2, 0x4E, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1C", bytes.NewReader(joinCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	pm := simEng.PracticeSnapshot()
	sess := radioBFFDisplayPractice(&pm)
	if sess == nil {
		t.Fatalf("expected active practice session")
	}
	inPractice := false
	for _, p := range sess.Pilots {
		if p.SlotIndex == 2 {
			inPractice = true
			break
		}
	}
	if !inPractice {
		t.Fatalf("expected Slot 2 to be checked in to practice after 0x4E join")
	}

	// Pilot goes to Profile and taps SIGN OUT (0x41, arg0=2, arg1=2 -> keep ELRS UID bind, check out of practice).
	signOutCmd := []byte{'S', 0x12, 3, 0x41, 2, 2}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15", bytes.NewReader(signOutCmd))
	req.Header.Set("X-SlapRF-UID", pilotUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	pmAfter := simEng.PracticeSnapshot()
	sessAfter := radioBFFDisplayPractice(&pmAfter)
	for _, p := range sessAfter.Pilots {
		if p.SlotIndex == 2 {
			t.Fatalf("expected Slot 2 to be checked out of practice roster after SIGN OUT, still present: %+v", p)
		}
	}

	// Newly created profile (channel=0) joining practice via 0x4E must start unassigned (channel=0),
	// and once a channel is claimed via 0x47, TrackSimulator must hold the quad disarmed (0 laps) until CH5 arms!
	newUID := "7C00FF31A844"
	createCmd := append([]byte{'S', 0x12, 10, 0x4A, 0, 0x11}, []byte("NewArriver")...)
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1C", bytes.NewReader(createCmd))
	req.Header.Set("X-SlapRF-UID", newUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	joinNew := []byte{'S', 0x12, 11, 0x4E, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1C", bytes.NewReader(joinNew))
	req.Header.Set("X-SlapRF-UID", newUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	newSlot := srv.resolvePilotSlotByUID(newUID)
	if newSlot <= 0 {
		t.Fatalf("expected NewArriver bound to a valid slot")
	}
	pmNew := simEng.PracticeSnapshot()
	sessNew := radioBFFDisplayPractice(&pmNew)
	for _, p := range sessNew.Pilots {
		if p.SlotIndex == newSlot && p.Channel != 0 {
			t.Fatalf("expected newly created pilot joining practice via 0x4E to start unassigned (channel=0), got ch=%d", p.Channel)
		}
	}

	// Claim R4 (0x14) while CH5 is disarmed -> step simulator -> must record 0 laps while disarmed!
	claimR4 := []byte{'S', 0x12, 12, 0x47, 0x14, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=4", bytes.NewReader(claimR4))
	req.Header.Set("X-SlapRF-UID", newUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	sim.Prewarm(25 * time.Second)
	pmDisarmed := simEng.PracticeSnapshot()
	sessDisarmed := radioBFFDisplayPractice(&pmDisarmed)
	for _, lp := range sessDisarmed.Laps {
		if lp.SlotIndex == newSlot {
			t.Fatalf("expected 0 simulated laps while live Practice Pilot radio has CH5 disarmed, got lap=%+v", lp)
		}
	}

	// Arm CH5 (0x4C, arg0=1) -> simulator launches quad!
	armCmd := []byte{'S', 0x12, 13, 0x4C, 1, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=36", bytes.NewReader(armCmd))
	req.Header.Set("X-SlapRF-UID", newUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)
	if !simEng.IsPilotRadioArmed(newSlot) {
		t.Fatalf("expected slot %d marked RadioArmed after 0x4C arm", newSlot)
	}
	if gotSlot := srv.resolvePilotSlotByUID(pilotUID); gotSlot != 2 {
		t.Fatalf("expected SIGN OUT (arg1=2) to preserve ELRS UID pairing to Slot 2, got %d", gotSlot)
	}
}

func TestRadioBFF_RaceStopCancelsCountdownToStaged(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	const dirUID = "44F381E29B0D"

	// Configure a 4-pilot heads-up race with a 5s start countdown on the default session.
	req := httptest.NewRequest(http.MethodPut, "/v1/race/sessions/current/config", strings.NewReader(`{"checkInAll":true,"generate":true,"templateId":"single_elimination","config":{"pilotsPerHeat":4,"targetLaps":2,"timeLimitSec":120,"startMode":"heads_up","countdownSec":5}}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current", strings.NewReader(`{"directorRadioUid":"`+dirUID+`"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	req = httptest.NewRequest(http.MethodPost, "/v1/race/sessions/current:start", strings.NewReader(`{"preemptOngoing":true}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// Send CMD_RACE_START (0x10) -> heat transitions to HeatCountdown.
	startCmd := []byte{'S', 0x12, 1, 0x10, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x11", bytes.NewReader(startCmd))
	req.Header.Set("X-SlapRF-UID", dirUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	rs := simEng.RaceSnapshot()
	h := radioBFFDisplayHeat(&rs)
	if h == nil || h.State != domain.HeatCountdown {
		t.Fatalf("expected heat in HeatCountdown after CMD_RACE_START, got %+v", h)
	}

	// Send CMD_RACE_STOP (0x11) during countdown -> MUST cancel back to HeatStaged (never HeatFinished)!
	stopCmd := []byte{'S', 0x12, 2, 0x11, 0, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x11", bytes.NewReader(stopCmd))
	req.Header.Set("X-SlapRF-UID", dirUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	rsAfter := simEng.RaceSnapshot()
	hAfter := radioBFFDisplayHeat(&rsAfter)
	if hAfter == nil || hAfter.State != domain.HeatStaged {
		t.Fatalf("expected CMD_RACE_STOP during countdown to return heat to HeatStaged, got %+v", hAfter)
	}
}

func TestRadioBFF_FactoryWipeResetsPairingDirectorAndSeqState(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	lapSrv := laprf.NewServer(simEng)
	srv := NewServer(simEng, sim, lapSrv)
	mux := srv.Handler()

	const radioUID = "9A12C07741E2"

	// 1. Pair radioUID to Slot 1 using seq=1 (CMD_PILOT_CLAIM_UID = 0x40, arg0=1).
	claimCmd := []byte{'S', 0x12, 1, 0x40, 1, 0}
	req := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1A", bytes.NewReader(claimCmd))
	req.Header.Set("X-SlapRF-UID", radioUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	if got := srv.resolvePilotSlotByUID(radioUID); got != 1 {
		t.Fatalf("expected radioUID paired to Slot 1, got %d", got)
	}

	// Stamp DirectorRadioUID on the current race session for Slot 1 + radioUID.
	req = httptest.NewRequest(http.MethodPatch, "/v1/race/sessions/current", strings.NewReader(`{"directorSlotIndex":1,"directorRadioUid":"`+radioUID+`"}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	// 2. Trigger full radio factory wipe: seq=0, cmd=0x41, arg0=0, arg1=0x04.
	wipeCmd := []byte{'S', 0x12, 0, 0x41, 0, 0x04}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(wipeCmd))
	req.Header.Set("X-SlapRF-UID", radioUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	if got := srv.resolvePilotSlotByUID(radioUID); got != 0 {
		t.Fatalf("expected radioUID unpaired after factory wipe, got slot %d", got)
	}
	rs := simEng.RaceSnapshot()
	if rs.DirectorRadioUID != "" {
		t.Fatalf("expected race DirectorRadioUID cleared after factory wipe, got %q", rs.DirectorRadioUID)
	}
	if rs.DirectorSlotIndex != 1 {
		t.Fatalf("expected race DirectorSlotIndex=1 preserved on the pilot profile, got %d", rs.DirectorSlotIndex)
	}

	// 3. Poll PAGE_BOOT_EVENTS (0x1C) and confirm neither uidBound (0x04) nor isDirector (0x01) is set.
	pollReq := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1C&o=0x80", nil)
	pollReq.Header.Set("X-SlapRF-UID", radioUID)
	pollRec := httptest.NewRecorder()
	mux.ServeHTTP(pollRec, pollReq)
	pkt := pollRec.Body.Bytes()
	if len(pkt) < 6 || pkt[1] != 0x1C {
		t.Fatalf("expected 0x1C boot events packet, len=%d page=0x%02X", len(pkt), pkt[1])
	}
	if (pkt[2]&0x04) != 0 || (pkt[2]&0x01) != 0 {
		t.Fatalf("expected wiped radio to report uidBound=false and isDirector=false, flags=0x%02X", pkt[2])
	}

	// 4. Fresh boot starts at seq=1 again — verify seq=1 is NOT ignored as a duplicate!
	reclaimSlot2 := []byte{'S', 0x12, 1, 0x40, 2, 0}
	req = httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1A", bytes.NewReader(reclaimSlot2))
	req.Header.Set("X-SlapRF-UID", radioUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)
	if got := srv.resolvePilotSlotByUID(radioUID); got != 2 {
		t.Fatalf("expected fresh seq=1 claim after factory wipe to pair Slot 2 (not dropped as duplicate seq=1), got %d", got)
	}
}

func TestRadioBFFPracticeHistoryMarksOnlySingleFastestLapAsPB(t *testing.T) {
	eng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(eng)
	lapSrv := laprf.NewServer(eng)
	srv := NewServer(eng, sim, lapSrv)
	mux := srv.Handler()
	const radioUID = "B400DB169319"

	// Pair Slot 1 to radioUID and start a single-gate Practice session.
	claim := []byte{'S', 0x12, 1, 0x40, 1, 0}
	req := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1A", bytes.NewReader(claim))
	req.Header.Set("X-SlapRF-UID", radioUID)
	mux.ServeHTTP(httptest.NewRecorder(), req)

	call := func(method, path, body string) {
		t.Helper()
		var r *bytes.Reader
		if body != "" {
			r = bytes.NewReader([]byte(body))
		} else {
			r = bytes.NewReader(nil)
		}
		req := httptest.NewRequest(method, path, r)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code >= 400 {
			t.Fatalf("%s %s -> %d: %s", method, path, rec.Code, rec.Body.String())
		}
	}

	ps, err := eng.PracticeAction(tracker.PracticeActionPayload{
		Action: "create_session",
		Name:   "PB Uniqueness Practice",
	})
	if err != nil {
		t.Fatalf("create_session: %v", err)
	}
	sid := ps.SelectedSessionID
	for _, gid := range []string{"4", "3", "2"} {
		call(http.MethodDelete, "/v1/practice/sessions/"+sid+"/track/gates/"+gid, "")
	}
	call(http.MethodPost, "/v1/practice/sessions/"+sid+"/pilots", `{"slotIndex":1}`)
	call(http.MethodPost, "/v1/practice/sessions/"+sid+":start", `{"preemptOngoing":true}`)

	// Fly 3 progressively faster laps (L1=16.2s, L2=15.4s, L3=14.8s):
	// Previously, every progressive improvement kept IsBestLap=true so ALL rows rendered green with PB!
	baseUs := eng.NowUs() + 2_000_000
	for _, offUs := range []uint64{0, 16_200_000, 31_600_000, 46_400_000} {
		call(http.MethodPost, "/v1/practice/sessions/"+sid+"/crossings",
			`{"gateId":1,"slotIndex":1,"timestampUs":`+strings.TrimSpace(strconv.FormatUint(baseUs+offUs, 10))+`,"peakRssiDbm":-54}`)
	}

	pollReq := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x16&o=128", nil)
	pollReq.Header.Set("X-SlapRF-UID", radioUID)
	pollRec := httptest.NewRecorder()
	mux.ServeHTTP(pollRec, pollReq)
	pkt := pollRec.Body.Bytes()
	if len(pkt) < 54 || pkt[1] != 0x16 {
		t.Fatalf("expected 54-byte 0x16 history packet, len=%d", len(pkt))
	}
	cnt := int(pkt[2] & 0x0F)
	if cnt != 3 {
		t.Fatalf("expected 3 recorded laps, got %d (pkt[2]=0x%02X)", cnt, pkt[2])
	}
	pbRows := 0
	var pbLapNum uint8
	for i := 0; i < cnt; i++ {
		base := 6 + i*6
		lapNum := pkt[base+2]
		lf := pkt[base+3]
		if (lf & 0x02) != 0 {
			pbRows++
			pbLapNum = lapNum
		}
	}
	if pbRows != 1 || pbLapNum != 3 {
		t.Fatalf("expected ONLY Lap 3 (14.8s) marked PB, got pbRows=%d pbLapNum=%d", pbRows, pbLapNum)
	}
}

func TestRadioClaimSwitchingProfileAutoUnpairsPreviousSlot(t *testing.T) {
	eng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(eng)
	lapSrv := laprf.NewServer(eng)
	srv := NewServer(eng, sim, lapSrv)
	mux := srv.Handler()

	radioUID := "A0B2C3D4E5F6"
	formattedUID := "A0:B2:C3:D4:E5:F6"

	// Pre-populate Slot 1 with both ELRSGogglesUID and ELRSRadioUID and start an active practice session.
	req := httptest.NewRequest(http.MethodPut, "/v1/pilots/1", strings.NewReader(
		`{"elrsGogglesUid":"`+formattedUID+`","elrsRadioUid":"`+formattedUID+`"}`,
	))
	req.Header.Set("Content-Type", "application/json")
	if rec := httptest.NewRecorder(); func() int { mux.ServeHTTP(rec, req); return rec.Code }() >= 400 {
		t.Fatalf("PUT /v1/pilots/1 failed")
	}

	ps, err := eng.PracticeAction(tracker.PracticeActionPayload{
		Action: "create_session",
		Name:   "Profile Switch Auto-Unpair Practice",
	})
	if err != nil {
		t.Fatalf("create_session: %v", err)
	}
	sid := ps.SelectedSessionID
	startReq := httptest.NewRequest(http.MethodPost, "/v1/practice/sessions/"+sid+":start", strings.NewReader(`{"preemptOngoing":true}`))
	startReq.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), startReq)

	// Pair & join practice as Slot 1 first (`0x40` slot=1, arg1=0).
	claim1 := []byte{'S', 0x12, 1, 0x40, 1, 0x00}
	cReq1 := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(claim1))
	cReq1.Header.Set("X-SlapRF-UID", radioUID)
	mux.ServeHTTP(httptest.NewRecorder(), cReq1)

	if got := srv.resolvePilotSlotByUID(radioUID); got != 1 {
		t.Fatalf("resolvePilotSlotByUID after claiming slot 1 = %d, want 1", got)
	}

	// Sign out (`0x41`, arg1=0x02 checkOutOnly) and then claim Slot 2 with pairOnly (`0x40`, slot=2, arg1=0x13).
	signOut := []byte{'S', 0x12, 2, 0x41, 1, 0x02}
	soReq := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(signOut))
	soReq.Header.Set("X-SlapRF-UID", radioUID)
	mux.ServeHTTP(httptest.NewRecorder(), soReq)

	// Even if Slot 1 were still checked into practice before switching, claiming Slot 2 must auto-checkout & unpair Slot 1.
	addReq := httptest.NewRequest(http.MethodPost, "/v1/practice/sessions/"+sid+"/pilots", strings.NewReader(`{"slotIndex":1}`))
	addReq.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), addReq)

	claim2 := []byte{'S', 0x12, 3, 0x40, 2, 0x13}
	cReq2 := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x1C", bytes.NewReader(claim2))
	cReq2.Header.Set("X-SlapRF-UID", radioUID)
	rec2 := httptest.NewRecorder()
	mux.ServeHTTP(rec2, cReq2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("claim slot 2 status = %d", rec2.Code)
	}

	if got := srv.resolvePilotSlotByUID(radioUID); got != 2 {
		t.Fatalf("resolvePilotSlotByUID after switching to slot 2 = %d, want 2", got)
	}

	// Verify Slot 1's ELRSGogglesUID and ELRSRadioUID were cleared and Slot 1 was checked out of active practice,
	// while Slot 2 now owns the paired UID.
	pilots := radioEnginePilots(eng)
	var slot1, slot2 *domain.PilotSlot
	for i := range pilots {
		switch pilots[i].SlotIndex {
		case 1:
			slot1 = &pilots[i]
		case 2:
			slot2 = &pilots[i]
		}
	}
	if slot1 == nil || slot2 == nil {
		t.Fatalf("expected slots 1 and 2 in StateSnapshot")
	}
	if slot1.ELRSGogglesUID != "" || slot1.ELRSRadioUID != "" {
		t.Fatalf("expected Slot 1 UIDs cleared on profile switch, got goggles=%q radio=%q", slot1.ELRSGogglesUID, slot1.ELRSRadioUID)
	}
	if normalizeRadioUIDHex(slot2.ELRSGogglesUID) != radioUID {
		t.Fatalf("expected Slot 2 ELRSGogglesUID=%q, got %q", radioUID, slot2.ELRSGogglesUID)
	}
	stReq := httptest.NewRequest(http.MethodGet, "/v1/state", nil)
	stRec := httptest.NewRecorder()
	mux.ServeHTTP(stRec, stReq)
	var stResp struct {
		Practice *struct {
			Sessions []struct {
				SessionID  string `json:"sessionId"`
				PilotSlots []int  `json:"pilotSlots"`
			} `json:"sessions"`
		} `json:"practice"`
	}
	if err := json.Unmarshal(stRec.Body.Bytes(), &stResp); err != nil {
		t.Fatalf("decode /v1/state: %v", err)
	}
	if stResp.Practice != nil {
		for _, s := range stResp.Practice.Sessions {
			if s.SessionID == sid {
				for _, psSlot := range s.PilotSlots {
					if psSlot == 1 {
						t.Fatalf("expected previous Slot 1 to be checked out of active practice after switching to Slot 2")
					}
				}
			}
		}
	}
}

func TestRadioMobileLinkArmCommandIgnoredWhenBackendNotSim(t *testing.T) {
	eng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(eng)
	sim.SetRunning(false)
	lapSrv := laprf.NewServer(eng)
	srv := NewServer(eng, sim, lapSrv)
	mux := srv.Handler()

	uid := "B01122334455"
	claim := []byte{'S', 0x12, 1, 0x40, 1, 0x13}
	cReq := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(claim))
	cReq.Header.Set("X-SlapRF-UID", uid)
	cReq.Header.Set("X-SlapRF-Client", "fly-phone1")
	cRec := httptest.NewRecorder()
	mux.ServeHTTP(cRec, cReq)
	if gotSim := cRec.Header().Get("X-SlapRF-Sim"); gotSim != "0" {
		t.Fatalf("expected X-SlapRF-Sim=0 on real backend, got %q", gotSim)
	}

	// Mobile Link client (`cid=fly-...`) sending CMD 0x4C (PILOT_ARM_STATE=1) on a REAL backend must be ignored.
	armCmd := []byte{'S', 0x12, 2, 0x4C, 1, 0}
	aReq := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?cid=fly-phone1", bytes.NewReader(armCmd))
	aReq.Header.Set("X-SlapRF-UID", uid)
	aReq.Header.Set("X-SlapRF-Client", "fly-phone1")
	aRec := httptest.NewRecorder()
	mux.ServeHTTP(aRec, aReq)
	if eng.IsPilotRadioArmed(1) {
		t.Fatalf("expected Mobile Link 0x4C arm command to be ignored when backend simulator is not running")
	}

	// Once backend simulator is running, Mobile Link client (`cid=fly-...`) CAN arm/disarm via CMD 0x4C.
	sim.SetRunning(true)
	cReqSim := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?cid=fly-phone1", bytes.NewReader([]byte{'S', 0x12, 3, 0x40, 1, 0x13}))
	cReqSim.Header.Set("X-SlapRF-UID", uid)
	cReqSim.Header.Set("X-SlapRF-Client", "fly-phone1")
	mux.ServeHTTP(httptest.NewRecorder(), cReqSim)

	sArmReq := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?cid=fly-phone1", bytes.NewReader([]byte{'S', 0x12, 4, 0x4C, 1, 0}))
	sArmReq.Header.Set("X-SlapRF-UID", uid)
	sArmReq.Header.Set("X-SlapRF-Client", "fly-phone1")
	sArmRec := httptest.NewRecorder()
	mux.ServeHTTP(sArmRec, sArmReq)
	if gotSim := sArmRec.Header().Get("X-SlapRF-Sim"); gotSim != "1" {
		t.Fatalf("expected X-SlapRF-Sim=1 when simulator is running, got %q", gotSim)
	}
	if !eng.IsPilotRadioArmed(1) {
		t.Fatalf("expected Mobile Link 0x4C arm command to arm simulated pilot when backend simulator is running")
	}
}

func TestRadioBFFPracticeLeaveTrackAndChannelRelease(t *testing.T) {
	eng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(eng)
	lapSrv := laprf.NewServer(eng)
	srv := NewServer(eng, sim, lapSrv)
	mux := srv.Handler()
	_ = eng.SetOperatingMode(domain.ModePractice)

	const pilotUID = "CC3344556677"
	send := func(url string, body []byte) []byte {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, url, bytes.NewReader(body))
		req.Header.Set("X-SlapRF-UID", pilotUID)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("POST %s failed: status=%d body=%s", url, rec.Code, rec.Body.String())
		}
		return rec.Body.Bytes()
	}
	poll := func(page, off uint8) []byte {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, fmt.Sprintf("/v1/radio/frame?p=0x%02x&o=%d", page, off), nil)
		req.Header.Set("X-SlapRF-UID", pilotUID)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("GET page=0x%02x off=0x%02x failed: %d", page, off, rec.Code)
		}
		return rec.Body.Bytes()
	}

	// Remove Slot 3 from the active Practice Session so Slot 3 is unjoined (!inSess) while retaining its global Pilot Directory channel.
	delReq := httptest.NewRequest(http.MethodDelete, "/v1/practice/sessions/current/pilots/3", nil)
	delRec := httptest.NewRecorder()
	mux.ServeHTTP(delRec, delReq)
	if delRec.Code >= 300 {
		t.Fatalf("remove slot 3 from practice session failed: %d %s", delRec.Code, delRec.Body.String())
	}

	// Pair to Slot 3 without yet claiming a practice channel.
	_ = send("/v1/radio:frame", []byte{'S', 0x12, 1, 0x40, 3, 2})
	pkt0 := poll(radioPagePracPilotMain, 0)
	if (pkt0[2]&0x02) != 0 || (pkt0[4]&0x0F) != 0 {
		t.Fatalf("expected unjoined practice pilot to report onTrack=false and ch=0 (never leaking directory R3), got flags=0x%02x chByte=0x%02x", pkt0[2], pkt0[4])
	}
	prof0 := poll(radioPagePracPilotMain, 2)
	if prof0[3] != 0xFE || (prof0[6]&0x0F) != 0 {
		t.Fatalf("expected unjoined practice pilot 0xFE profile to report ch=0, got marker=0x%02x chByte=0x%02x", prof0[3], prof0[6])
	}

	// 1. Claim unoccupied R7 (0x47, arg0=0x17) -> onTrack=true, pkt[4]=0x17, R7 cell (pkt[22+6*4]) = 1 (YOU), 0xFE profile = 0x17.
	pktClaim := send("/v1/radio:frame?p=0x15", []byte{'S', 0x12, 2, 0x47, 0x17, 0})
	if (pktClaim[2]&0x02) == 0 || (pktClaim[4]&0x7F) != 0x17 || (pktClaim[22+6*4]&0x07) != 1 {
		t.Fatalf("expected pilot active on R7, got flags=0x%02x ch=0x%02x cellR7=0x%02x", pktClaim[2], pktClaim[4], pktClaim[22+6*4])
	}
	profActive := poll(radioPagePracPilotMain, 2)
	if (profActive[6] & 0x7F) != 0x17 {
		t.Fatalf("expected 0xFE profile to report active R7 (0x17), got 0x%02x", profActive[6])
	}

	// 2. Explicit LEAVE TRACK / Release (0x48, arg0=1) -> releases to Pits (ch=0, onTrack=false, R7 cell=0 FREE, 0xFE profile ch=0).
	pktRel := send("/v1/radio:frame?p=0x15", []byte{'S', 0x12, 3, 0x48, 1, 0})
	if (pktRel[2]&0x02) != 0 || (pktRel[4]&0x0F) != 0 || (pktRel[22+6*4]&0x07) != 0 {
		t.Fatalf("expected 0x48 arg0=1 to release R7 to pits, got flags=0x%02x ch=0x%02x cellR7=0x%02x", pktRel[2], pktRel[4], pktRel[22+6*4])
	}
	profRel := poll(radioPagePracPilotMain, 2)
	if (profRel[6] & 0x0F) != 0 {
		t.Fatalf("expected 0xFE profile to report ch=0 after releasing R7, got 0x%02x", profRel[6])
	}

	// 3. Duplicate explicit release (0x48, arg0=1) MUST stay in pits (idempotent — never toggle back onto R7!).
	pktRel2 := send("/v1/radio:frame?p=0x15", []byte{'S', 0x12, 4, 0x48, 1, 0})
	if (pktRel2[2]&0x02) != 0 || (pktRel2[4]&0x0F) != 0 {
		t.Fatalf("expected duplicate 0x48 arg0=1 to stay off-track (ch=0), got flags=0x%02x ch=0x%02x", pktRel2[2], pktRel2[4])
	}

	// 4. Share occupied R3 (cell=3 SHAR), then send legacy LINK v0.1.0-v0.1.1 Monochrome `0x47, 0, 0` -> releases to pits leaving co-pilot (cell=2)!
	pktShare := send("/v1/radio:frame?p=0x15", []byte{'S', 0x12, 5, 0x47, 0x13, 0})
	if (pktShare[2]&0x02) == 0 || (pktShare[4]&0x7F) != 0x13 || (pktShare[22+2*4]&0x07) != 3 {
		t.Fatalf("expected pilot sharing R3 (cell=3), got flags=0x%02x ch=0x%02x cellR3=0x%02x", pktShare[2], pktShare[4], pktShare[22+2*4])
	}
	pktLegacyRel := send("/v1/radio:frame?p=0x15", []byte{'S', 0x12, 6, 0x47, 0, 0})
	if (pktLegacyRel[2]&0x02) != 0 || (pktLegacyRel[4]&0x0F) != 0 || (pktLegacyRel[22+2*4]&0x07) != 2 {
		t.Fatalf("expected legacy 0x47 arg0=0 to release shared R3 to pits leaving co-pilot (cell=2), got flags=0x%02x ch=0x%02x cellR3=0x%02x", pktLegacyRel[2], pktLegacyRel[4], pktLegacyRel[22+2*4])
	}
}









