package api

import (
	"encoding/binary"
	"testing"

	"slaprf/internal/domain"
	"slaprf/internal/ingest"
	"slaprf/internal/laprf"
	"slaprf/internal/tracker"
)

func unpack6Bit48(pkt [RadioDirectorFrameLen]byte) [48]uint8 {
	var out [48]uint8
	for g := 0; g < 12; g++ {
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

	// Feed 1.5 seconds of 50 Hz telemetry with a strong peak on pilot 1 around 0.8s.
	for i := 0; i < 75; i++ {
		tsUs := uint64(1_000_000 + i*20_000)
		var rssi [domain.MaxPilotPoolSize]float32
		for p := range rssi {
			rssi[p] = -90.0
		}
		if i >= 35 && i <= 42 {
			rssi[0] = -48.0 // strong pass on slot 1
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
	if nSmp != 12 {
		t.Fatalf("expected 12 samples per pilot in All mode, got %d", nSmp)
	}
	valsAll := unpack6Bit48(pktAll)
	maxP0 := uint8(0)
	for k := 0; k < 12; k++ {
		if valsAll[k] > maxP0 {
			maxP0 = valsAll[k]
		}
	}
	if maxP0 <= dbmToRssiLevel6(-75.0) {
		t.Fatalf("expected peak-preserving pass signal on pilot 0, got max level %d", maxP0)
	}

	// Poll Solo-pilot 0 mode (offset 0x19 on Page 0x11 Race Run).
	pktSolo := srv.buildRadioBinaryPage(radioPageRaceDirRun, 0x19, "test-uid", 9)
	if pktSolo[1] != radioPageLiveSignals {
		t.Fatalf("expected page 0x1F for race solo signals, got 0x%02X", pktSolo[1])
	}
	if (pktSolo[3] & 0x10) == 0 {
		t.Fatalf("expected isSolo=1 for offset 0x19")
	}
	if pktSolo[9] < 12 {
		t.Fatalf("expected >=12 solo samples, got %d", pktSolo[9])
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
}
