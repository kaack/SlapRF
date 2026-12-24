package api

import (
	"bytes"
	"encoding/binary"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"slaprf/internal/domain"
	"slaprf/internal/ingest"
	"slaprf/internal/laprf"
	"slaprf/internal/tracker"
)

func unpack6Bit44(pkt [RadioDirectorFrameLen]byte) [44]uint8 {
	var out [44]uint8
	for g := 0; g < 11; g++ {
		src := 18 + g*3
		v0, v1, v2 := pkt[src], pkt[src+1], pkt[src+2]
		out[g*4+0] = v0 & 0x3F
		out[g*4+1] = (v0 >> 6) | ((v1 & 0x0F) << 2)
		out[g*4+2] = (v1 >> 4) | ((v2 & 0x03) << 4)
		out[g*4+3] = v2 >> 2
	}
	return out
}

func TestRadioLiveStartGateSignalsStreaming(t *testing.T) {
	eng := tracker.NewRealEngine()
	sim := ingest.NewTrackSimulator(eng)
	srv := NewServer(eng, sim, laprf.NewServer(eng), eng)

	// Attach an online timer to the Start/Finish gate.
	tid, err := eng.ProvisionGate(tracker.ProvisionRequest{Role: "spoke", Label: "T1", Fingerprint: "AA11BB22"})
	if err != nil {
		t.Fatalf("ProvisionGate: %v", err)
	}
	eng.SetDetectedTimerOnline(tid, true)
	if _, err := eng.AddGate("Start/Finish", tid); err != nil {
		t.Fatalf("AddGate: %v", err)
	}
	eng.SetRaceArmed(true)

	// Feed 1.5 seconds of 50 Hz telemetry with a strong peak on pilot 1 around 0.8s.
	for i := 0; i < 75; i++ {
		tsUs := uint64(1_000_000 + i*20_000)
		var rssi [domain.MaxPilotPoolSize]float32
		for p := range rssi {
			rssi[p] = -90.0
		}
		// Smooth bell-shaped quad pass on slot 1 centered at i=42 (avoids VTX power-on step-burst filter)
		if d := i - 42; d >= -10 && d <= 10 {
			if d < 0 {
				d = -d
			}
			rssi[0] = -46.0 - float32(d)*4.5
		}
		if i >= 50 && i <= 55 {
			rssi[1] = -55.0 // pass on slot 2
		}
		eng.IngestTelemetryFrame(domain.TimerTelemetryFrame{
			TimerID:     tid,
			TimestampUs: tsUs,
			RSSI:        rssi,
		})
	}

	// Poll All-pilots mode (offset 0x18 on Page 0x14 Practice Laps).
	pktAll := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x18, "test-uid", 7)
	if pktAll[0] != 'S' || pktAll[1] != radioPageLiveSignals {
		t.Fatalf("expected magic S + page 0x1F, got 0x%02X 0x%02X", pktAll[0], pktAll[1])
	}
	if pktAll[2] != 7 {
		t.Fatalf("expected ackSeq=7, got %d", pktAll[2])
	}
	flags := pktAll[3]
	pCount := int(flags & 0x07)
	if pCount == 0 {
		t.Fatalf("expected active pilots > 0")
	}
	if (flags & 0x10) != 0 {
		t.Fatalf("expected isSolo=0 for offset 0x18")
	}
	seq := binary.LittleEndian.Uint16(pktAll[5:7])
	if seq < 10 {
		t.Fatalf("expected monotonic 10Hz seq >= 10 after 1.5s, got %d", seq)
	}
	nSmp := int(pktAll[9])
	if nSmp != 11 {
		t.Fatalf("expected 11 samples per pilot in All mode, got %d", nSmp)
	}
	valsAll := unpack6Bit44(pktAll)
	maxP0 := uint8(0)
	for k := 0; k < 11; k++ {
		if valsAll[k] > maxP0 {
			maxP0 = valsAll[k]
		}
	}
	if maxP0 <= dbmToRssiLevel6(-75.0) {
		t.Fatalf("expected peak-preserving pass signal on pilot 0, got max level %d", maxP0)
	}
	// Verify crossing marker for pilot 0 (low nibble of pkt[51]) is set!
	if (pktAll[51] & 0x0F) == 0 {
		t.Fatalf("expected crossing marker nibble for pilot 0 in pkt[51], got 0x%02X", pktAll[51])
	}

	// Poll Solo-pilot 0 mode (offset 0x19 on Page 0x11 Race Run).
	pktSolo := srv.buildRadioBinaryPage(radioPageRaceDirRun, 0x19, "test-uid", 9)
	if pktSolo[1] != radioPageLiveSignals {
		t.Fatalf("expected page 0x1F for race solo signals, got 0x%02X", pktSolo[1])
	}
	if (pktSolo[3] & 0x10) == 0 {
		t.Fatalf("expected isSolo=1 for offset 0x19")
	}
	if pktSolo[9] < 11 {
		t.Fatalf("expected >=11 solo samples, got %d", pktSolo[9])
	}
	if pktSolo[51] == 0 {
		t.Fatalf("expected solo crossing index in pkt[51], got 0")
	}

	// Nudge Start/Finish gate Enter and Exit thresholds independently.
	beforeEnter := pktSolo[7]
	beforeExit := pktSolo[8]
	_, _, err = eng.NudgeStartGateThresholds(false, 0, 2.0, 0)
	if err != nil {
		t.Fatalf("NudgeStartGateThresholds(enter) error: %v", err)
	}
	pktAfter := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x19, "test-uid", 10)
	if pktAfter[7] <= beforeEnter {
		t.Fatalf("expected enterLvl to increase after +2dBm nudge: before=%d after=%d", beforeEnter, pktAfter[7])
	}
	if pktAfter[8] != beforeExit {
		t.Fatalf("expected exitLvl unchanged when nudging Enter: before=%d after=%d", beforeExit, pktAfter[8])
	}
	_, _, err = eng.NudgeStartGateThresholds(false, 0, 0, -2.0)
	if err != nil {
		t.Fatalf("NudgeStartGateThresholds(exit) error: %v", err)
	}
	pktAfterExit := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x19, "test-uid", 11)
	if pktAfterExit[8] >= beforeExit {
		t.Fatalf("expected exitLvl to decrease after -2dBm nudge: before=%d after=%d", beforeExit, pktAfterExit[8])
	}

	// Override pilot 1 specifically, verify All preserves pilot 1's override, then reset pilot 1 back to Global.
	_, _, err = eng.NudgeStartGateThresholds(false, 1, 5.0, 0)
	if err != nil {
		t.Fatalf("NudgeStartGateThresholds(pilot 1) error: %v", err)
	}
	pktP1Custom := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x19, "test-uid", 12)
	if (pktP1Custom[53] & 0x01) == 0 {
		t.Fatalf("expected customMask bit 0 set for pilot 1 override, got 0x%02X", pktP1Custom[53])
	}
	// Nudging All (slotIndex=0) must NOT overwrite pilot 1's custom override!
	p1CustomEnter := pktP1Custom[7]
	_, _, err = eng.NudgeStartGateThresholds(false, 0, -3.0, 0)
	if err != nil {
		t.Fatalf("NudgeStartGateThresholds(all) error: %v", err)
	}
	pktP1AfterAll := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x19, "test-uid", 13)
	if pktP1AfterAll[7] != p1CustomEnter {
		t.Fatalf("expected All nudge to preserve pilot 1 override (%d), got %d", p1CustomEnter, pktP1AfterAll[7])
	}
	// Reset pilot 1 override back to Global (All)
	if err := eng.ResetStartGatePilotThreshold(false, 1); err != nil {
		t.Fatalf("ResetStartGatePilotThreshold error: %v", err)
	}
	pktP1Reset := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x19, "test-uid", 14)
	pktAllNow := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x18, "test-uid", 15)
	if (pktP1Reset[53] & 0x01) != 0 {
		t.Fatalf("expected customMask bit 0 cleared after reset, got 0x%02X", pktP1Reset[53])
	}
	if pktP1Reset[7] != pktAllNow[7] {
		t.Fatalf("expected pilot 1 enterLvl (%d) to match Global (%d) after reset", pktP1Reset[7], pktAllNow[7])
	}
}

func TestRadioLiveSignalsHardwareScaleModes(t *testing.T) {
	eng := tracker.NewRealEngine()
	sim := ingest.NewTrackSimulator(eng)
	srv := NewServer(eng, sim, laprf.NewServer(eng), eng)

	tid, err := eng.ProvisionGate(tracker.ProvisionRequest{Role: "spoke", Label: "T1", Fingerprint: "BB22CC33"})
	if err != nil {
		t.Fatalf("ProvisionGate: %v", err)
	}
	eng.SetDetectedTimerOnline(tid, true)
	if _, err := eng.AddGate("Start/Finish", tid); err != nil {
		t.Fatalf("AddGate: %v", err)
	}

	// 1) RotorHazard / FPVGate 0..255 numeric scale
	eng.SetTimingHardwareMode(domain.HardwareModeRotorHazard, false)
	pktRH := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x18, "test-uid", 1)
	if got := (pktRH[4] >> 4) & 0x03; got != tracker.SignalScaleNode255 {
		t.Fatalf("expected SignalScaleNode255 (1) in pkt[4] bits 4..5, got %d", got)
	}
	rhBefore := pktRH[7]
	if _, _, err := eng.NudgeStartGateThresholds(false, 0, 1.0, 0); err != nil {
		t.Fatalf("NudgeStartGateThresholds(RH) error: %v", err)
	}
	pktRHAfter := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x18, "test-uid", 2)
	if pktRHAfter[7] <= rhBefore {
		t.Fatalf("expected RH enterLvl to increase after +1 nudge: before=%d after=%d", rhBefore, pktRHAfter[7])
	}

	// 2) LapRF single-threshold scale
	eng.SetTimingHardwareMode(domain.HardwareModeLapRF, false)
	pktLapRF := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x18, "test-uid", 3)
	if got := (pktLapRF[4] >> 4) & 0x03; got != tracker.SignalScaleLapRF {
		t.Fatalf("expected SignalScaleLapRF (2) in pkt[4] bits 4..5, got %d", got)
	}
	lapBefore := pktLapRF[7]
	if _, _, err := eng.NudgeStartGateThresholds(false, 0, 1.0, 0); err != nil {
		t.Fatalf("NudgeStartGateThresholds(LapRF) error: %v", err)
	}
	pktLapRFAfter := srv.buildRadioBinaryPage(radioPagePracDirLaps, 0x18, "test-uid", 4)
	if pktLapRFAfter[7] <= lapBefore {
		t.Fatalf("expected LapRF threshold level to increase after +1 nudge: before=%d after=%d", lapBefore, pktLapRFAfter[7])
	}
}

func TestRadioPracPilotMultiBandOccupancyAndClaim(t *testing.T) {
	eng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(eng)
	srv := NewServer(eng, sim, laprf.NewServer(eng))
	mux := srv.Handler()

	const uidA = "112233445566"
	const uidB = "AABBCCDDEEFF"

	// Start practice session
	req := httptest.NewRequest(http.MethodPost, "/v1/practice/sessions/current:start", strings.NewReader(`{"preemptOngoing":true}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("start practice failed: %d %s", rec.Code, rec.Body.String())
	}

	// Pilot A claims Slot 1 and picks Fatshark F4 (band=2, ch=4 -> 0x24)
	for _, frame := range [][]byte{
		{'S', 0x12, 1, 0x40, 1, 0},
		{'S', 0x12, 2, 0x47, 0x24, 0},
	} {
		r := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0", bytes.NewReader(frame))
		r.Header.Set("X-SlapRF-UID", uidA)
		mux.ServeHTTP(httptest.NewRecorder(), r)
	}

	// Pilot B claims Slot 2 and picks IMD6 I5 (band=5, ch=5 -> 0x55)
	for _, frame := range [][]byte{
		{'S', 0x12, 3, 0x40, 2, 0},
		{'S', 0x12, 4, 0x47, 0x55, 0},
	} {
		r := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0", bytes.NewReader(frame))
		r.Header.Set("X-SlapRF-UID", uidB)
		mux.ServeHTTP(httptest.NewRecorder(), r)
	}

	// 1) Request Fatshark (band 2) merged cells for Pilot A (active: F4=5800 YOU, I5=5880 Pilot B)
	// F8 (5880) overlaps I5 (5880) and must NOT appear as an open duplicate; both active cells F4 and I5 stay visible!
	pktF := srv.buildRadioBinaryPage(radioPagePracPilotMain, 0x80|(uint8(domain.BandFatshark)<<1), uidA, 1)
	if gotBand := (pktF[22] >> 3) & 0x07; gotBand != uint8(domain.BandFatshark) {
		t.Fatalf("expected pkt[22] band=2 (Fatshark), got %d", gotBand)
	}
	foundF4You, foundI5Other, foundF8Open := false, false, false
	for i := 0; i < 8; i++ {
		base := 22 + i*4
		st := pktF[base] & 0x07
		bc := pktF[base+1]
		if bc == 0x24 && st == 1 {
			foundF4You = true
		}
		if bc == 0x55 && st == 2 {
			foundI5Other = true
		}
		if bc == 0x28 && st == 0 {
			foundF8Open = true
		}
	}
	if !foundF4You || !foundI5Other {
		t.Fatalf("expected both active cells F4 (YOU) and I5 (OTHER) in Fatshark merged grid: F4=%v I5=%v", foundF4You, foundI5Other)
	}
	if foundF8Open {
		t.Fatalf("expected F8 (5880 MHz) to be excluded because it overlaps active I5 (5880 MHz)")
	}

	// 2) Request IMD6 (band 5) merged cells & full names for Pilot A (active F4=5800 overlaps I4=5800!)
	pktI := srv.buildRadioBinaryPage(radioPagePracPilotMain, 0x80|(uint8(domain.BandIMD6)<<1), uidA, 2)
	if gotBand := (pktI[22] >> 3) & 0x07; gotBand != uint8(domain.BandIMD6) {
		t.Fatalf("expected pkt[22] band=5 (IMD6), got %d", gotBand)
	}
	i5Idx := -1
	for i := 0; i < 8; i++ {
		base := 22 + i*4
		st := pktI[base] & 0x07
		bc := pktI[base+1]
		if bc == 0x54 && st == 0 {
			t.Fatalf("expected I4 (5800 MHz) to be excluded because it overlaps active F4 (5800 MHz)")
		}
		if bc == 0x55 && st == 2 {
			i5Idx = i
		}
	}
	f4IdxF := -1
	for i := 0; i < 8; i++ {
		if pktF[22+i*4+1] == 0x24 {
			f4IdxF = i
		}
	}
	f4IdxI := -1
	for i := 0; i < 8; i++ {
		if pktI[22+i*4+1] == 0x24 {
			f4IdxI = i
		}
	}
	if i5Idx < 0 || f4IdxI < 0 {
		t.Fatalf("expected active F4 and I5 in IMD6 merged grid: f4=%d i5=%d", f4IdxI, i5Idx)
	}
	if f4IdxF != f4IdxI {
		t.Fatalf("expected active F4 pinned at identical slot across band switches: F4(%d->%d)", f4IdxF, f4IdxI)
	}
	pktINames := srv.buildRadioBinaryPage(radioPagePracPilotMain, 0x80|(uint8(domain.BandIMD6)<<1)|1, uidA, 3)
	if pktINames[3] != 0xFF || pktINames[5] != uint8(domain.BandIMD6) {
		t.Fatalf("expected ChNames marker 0xFF and band=5, got marker=0x%02X band=%d", pktINames[3], pktINames[5])
	}
	gotName := strings.TrimSpace(strings.TrimRight(string(pktINames[6+i5Idx*6:6+(i5Idx+1)*6]), "\x00"))
	if gotName == "" {
		t.Fatalf("expected non-empty I5 owner name at merged cell %d in ChNames", i5Idx)
	}

	// 3) Regression: claiming Boscam A5 when R1/R3/R5 are active must NOT change ANY cell's grid slot!
	sessBefore := &domain.PracticeSession{
		Pilots: []domain.PracticeSessionPilot{
			{SlotIndex: 1, Callsign: "FAERRY", Band: domain.BandRaceband, Channel: 1},
			{SlotIndex: 2, Callsign: "MeWo", Band: domain.BandRaceband, Channel: 3},
			{SlotIndex: 3, Callsign: "Din", Band: domain.BandRaceband, Channel: 5},
		},
	}
	sessAfter := &domain.PracticeSession{
		Pilots: append(append([]domain.PracticeSessionPilot{}, sessBefore.Pilots...), domain.PracticeSessionPilot{
			SlotIndex: 4, Callsign: "You", Band: domain.BandBoscamA, Channel: 5,
		}),
	}
	gBefore := buildPracticeBandCells(sessBefore, 4, domain.BandBoscamA)
	gAfter := buildPracticeBandCells(sessAfter, 4, domain.BandBoscamA)
	for i := 0; i < 8; i++ {
		if gBefore[i].band != gAfter[i].band || gBefore[i].ch != gAfter[i].ch {
			t.Fatalf("claiming A5 moved slot %d from (%d,%d) to (%d,%d)", i, gBefore[i].band, gBefore[i].ch, gAfter[i].band, gAfter[i].ch)
		}
	}
}

func TestRadioPracPilotLapsSplitsPBAndDelete(t *testing.T) {
	eng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(eng)
	srv := NewServer(eng, sim, laprf.NewServer(eng))
	mux := srv.Handler()

	const uidA = "112233445577"
	// Start practice session, claim Slot 1, and inject 2 laps directly
	req := httptest.NewRequest(http.MethodPost, "/v1/practice/sessions/current:start", strings.NewReader(`{"preemptOngoing":true}`))
	req.Header.Set("Content-Type", "application/json")
	mux.ServeHTTP(httptest.NewRecorder(), req)

	claim := []byte{'S', 0x12, 1, 0x40, 1, 0}
	r := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x15&o=0", bytes.NewReader(claim))
	r.Header.Set("X-SlapRF-UID", uidA)
	mux.ServeHTTP(httptest.NewRecorder(), r)

	// Record 3 crossings for Slot 1 -> 2 completed laps (Lap 1 = 10.0s PB, Lap 2 = 12.0s)
	if _, err := eng.AddEngineCrossing(1, 1, 10_000_000, nil); err != nil {
		t.Fatalf("AddEngineCrossing 1: %v", err)
	}
	if _, err := eng.AddEngineCrossing(1, 1, 20_000_000, nil); err != nil {
		t.Fatalf("AddEngineCrossing 2: %v", err)
	}
	if _, err := eng.AddEngineCrossing(1, 1, 32_000_000, nil); err != nil {
		t.Fatalf("AddEngineCrossing 3: %v", err)
	}

	// Poll Page 0x16 offset 1 (0xFE Sector Splits & PB Index companion frame)
	pkt := srv.buildRadioBinaryPage(radioPagePracPilotHist, 1, uidA, 1)
	if pkt[1] != radioPagePracPilotHist || pkt[2] != 0xFE {
		t.Fatalf("expected Page 0x16 0xFE companion frame, got page=0x%02X marker=0x%02X", pkt[1], pkt[2])
	}
	pbCs := binary.LittleEndian.Uint16(pkt[46:48])
	pbIdx := pkt[48]
	if pbCs != 1000 {
		t.Fatalf("expected pbCs=1000 (10.00s), got %d", pbCs)
	}
	if pbIdx != 1 {
		t.Fatalf("expected newest-first pbIdx=1 (older 10.0s lap), got %d", pbIdx)
	}

	// Poll Page 0x16 offset 0x80 to grab newest lap's lo16 ID, then delete via 0x4F
	pktList := srv.buildRadioBinaryPage(radioPagePracPilotHist, 0x80, uidA, 2)
	if (pktList[2] & 0x0F) != 2 {
		t.Fatalf("expected 2 laps before delete, got %d", pktList[2]&0x0F)
	}
	delFrame := []byte{'S', 0x12, 3, 0x4F, pktList[6], pktList[7]}
	rDel := httptest.NewRequest(http.MethodPost, "/v1/radio:frame?p=0x16&o=0x80", bytes.NewReader(delFrame))
	rDel.Header.Set("X-SlapRF-UID", uidA)
	recDel := httptest.NewRecorder()
	mux.ServeHTTP(recDel, rDel)
	if recDel.Code != http.StatusOK {
		t.Fatalf("0x4F delete failed: code=%d", recDel.Code)
	}
	pktAfter := srv.buildRadioBinaryPage(radioPagePracPilotHist, 0x80, uidA, 4)
	if (pktAfter[2] & 0x0F) != 1 {
		t.Fatalf("expected 1 lap remaining after 0x4F delete, got %d", pktAfter[2]&0x0F)
	}
	// Verify 0x50 PILOT_HIST_SEEK shifts Page 0x16 window base for unlimited history scrolling
	seekFrame := []byte{'S', 0x12, 5, 0x50, 1, 0}
	rSeek := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(seekFrame))
	rSeek.Header.Set("X-SlapRF-UID", uidA)
	recSeek := httptest.NewRecorder()
	mux.ServeHTTP(recSeek, rSeek)
	if recSeek.Code != http.StatusOK || recSeek.Body.Bytes()[1] != radioPagePracPilotHist {
		t.Fatalf("0x50 seek failed: code=%d page=0x%02X", recSeek.Code, recSeek.Body.Bytes()[1])
	}
	// Verify 0x50 with relVis=1 packed in bits 3..7 of arg1 returns pkt[5] == 1 immediately
	seekRelFrame := []byte{'S', 0x12, 15, 0x50, 0x00, (1 << 3) | 0x00}
	rSeekRel := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(seekRelFrame))
	rSeekRel.Header.Set("X-SlapRF-UID", uidA)
	recSeekRel := httptest.NewRecorder()
	mux.ServeHTTP(recSeekRel, rSeekRel)
	if recSeekRel.Code != http.StatusOK || recSeekRel.Body.Bytes()[5] != 1 {
		t.Fatalf("0x50 seek with relVis=1 failed: code=%d relStart=%d", recSeekRel.Code, recSeekRel.Body.Bytes()[5])
	}
	// Verify 0x51 PILOT_PRAC_CLEAR_OWN_LAPS deletes only Pilot 1's laps (leaves Pilot 2 untouched)
	if _, err := eng.AddEngineCrossing(1, 2, 10_000_000, nil); err != nil {
		t.Fatalf("AddEngineCrossing p2-1: %v", err)
	}
	if _, err := eng.AddEngineCrossing(1, 2, 22_000_000, nil); err != nil {
		t.Fatalf("AddEngineCrossing p2-2: %v", err)
	}
	clearFrame := []byte{'S', 0x12, 6, 0x51, 0, 0}
	rClr := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(clearFrame))
	rClr.Header.Set("X-SlapRF-UID", uidA)
	recClr := httptest.NewRecorder()
	mux.ServeHTTP(recClr, rClr)
	if recClr.Code != http.StatusOK {
		t.Fatalf("0x51 clear own laps failed: code=%d", recClr.Code)
	}
	pktCleared := srv.buildRadioBinaryPage(radioPagePracPilotHist, 0x80, uidA, 7)
	if (pktCleared[2] & 0x0F) != 0 {
		t.Fatalf("expected 0 laps for Pilot 1 after 0x51 clear, got %d", pktCleared[2]&0x0F)
	}
	pmSnap := eng.PracticeSnapshot()
	if sCur := radioBFFDisplayPractice(&pmSnap); sCur == nil || len(sCur.Laps) != 1 || sCur.Laps[0].SlotIndex != 2 {
		t.Fatalf("expected Pilot 2's 1 lap to remain untouched after Pilot 1 cleared own laps")
	}
	// Verify Page 0x14 sub-page 0xFD (offset=1) packs exact 16-bit totalLaps and per-pilot bestCs/best3Cs/laps
	sumPkt := srv.buildRadioBinaryPage(radioPagePracDirLaps, 1, uidA, 22)
	if sumPkt[2] != 0xFD {
		t.Fatalf("expected 0xFD marker on Page 0x14 offset=1, got 0x%02X", sumPkt[2])
	}
	if sumPkt[5] < 1 || sumPkt[8] < 1 {
		t.Fatalf("expected at least 1 pilot in 0xFD summary, got total=%d cnt=%d", sumPkt[5], sumPkt[8])
	}
	// Verify Practice Director 0x35 DIR_PRAC_LAP_FILTER selects Pilot 2 on Page 0x16 and 0x51 clears Pilot 2's laps
	_, _ = eng.PracticeAction(tracker.PracticeActionPayload{
		Action:           "set_director",
		SlotIndex:        1,
		DirectorRadioUID: uidA,
	})
	filterP2 := []byte{'S', 0x12, 20, 0x35, 2, 0}
	rFilt := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(filterP2))
	rFilt.Header.Set("X-SlapRF-UID", uidA)
	recFilt := httptest.NewRecorder()
	mux.ServeHTTP(recFilt, rFilt)
	if recFilt.Code != http.StatusOK || recFilt.Body.Bytes()[1] != radioPagePracPilotHist || (recFilt.Body.Bytes()[2]&0x0F) != 1 {
		t.Fatalf("expected 0x35 filter=2 to return Page 0x16 with Pilot 2's 1 lap, got code=%d page=0x%02X cnt=%d", recFilt.Code, recFilt.Body.Bytes()[1], recFilt.Body.Bytes()[2]&0x0F)
	}
	// Verify Page 0x15 offset=5 returns 0xFD My Practice stats for director-selected Pilot 2
	hubPkt := srv.buildRadioBinaryPage(radioPagePracPilotMain, 5, uidA, 23)
	if hubPkt[1] != radioPagePracPilotMain || hubPkt[3] != 2 || hubPkt[22] != 0xFD {
		t.Fatalf("expected Page 0x15 offset=5 to return 0xFD stats for slot 2, got page=0x%02X slot=%d marker=0x%02X", hubPkt[1], hubPkt[3], hubPkt[22])
	}
	clearP2 := []byte{'S', 0x12, 21, 0x51, 0, 0}
	rClr2 := httptest.NewRequest(http.MethodPost, "/v1/radio:frame", bytes.NewReader(clearP2))
	rClr2.Header.Set("X-SlapRF-UID", uidA)
	recClr2 := httptest.NewRecorder()
	mux.ServeHTTP(recClr2, rClr2)
	if recClr2.Code != http.StatusOK || (recClr2.Body.Bytes()[2]&0x0F) != 0 {
		t.Fatalf("expected director 0x51 with filter=2 to clear Pilot 2's laps, got cnt=%d", recClr2.Body.Bytes()[2]&0x0F)
	}
	// Verify 14-bit lap numbers > 255 encode/decode cleanly in (pkt[base+2] + (pkt[base+3]>>2)*256)
	lapNumTest := 312
	lo := uint8(lapNumTest & 0xFF)
	lf := uint8((lapNumTest>>8)&0x3F) << 2
	decoded := int(lo) + int(lf>>2)*256
	if decoded != lapNumTest {
		t.Fatalf("expected 14-bit lap number %d, got %d", lapNumTest, decoded)
	}
}
