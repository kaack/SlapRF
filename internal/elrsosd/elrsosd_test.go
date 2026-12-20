package elrsosd

import (
	"strings"
	"testing"

	"slaprf/internal/domain"
)

func TestDeriveAndParseUID(t *testing.T) {
	// Verified live against ExpressLRS Backpack v1.5.9 on physical HDZero Goggles v1:
	// phrase "slaprf-test" -> UID 002F6E73011E.
	got := DeriveUIDHex("slaprf-test")
	if got != "002F6E73011E" {
		t.Fatalf("DeriveUIDHex(slaprf-test) = %q, want 002F6E73011E", got)
	}

	// Multicast bit (LSB of byte 0) must always be cleared on explicit hex UIDs.
	parsed, err := ParseUIDHex("01:2f:6e:73:01:1e")
	if err != nil {
		t.Fatalf("ParseUIDHex failed: %v", err)
	}
	if parsed != "002F6E73011E" {
		t.Fatalf("ParseUIDHex multicast clear = %q, want 002F6E73011E", parsed)
	}

	// ParseOrDeriveUID handles phrases, colon hex, bare 12-hex, and clear tokens.
	if u, err := ParseOrDeriveUID("slaprf-test"); err != nil || u != "002F6E73011E" {
		t.Fatalf("ParseOrDeriveUID(phrase) = %q, %v", u, err)
	}
	if u, err := ParseOrDeriveUID("00:2F:6E:73:01:1E"); err != nil || u != "002F6E73011E" {
		t.Fatalf("ParseOrDeriveUID(colon) = %q, %v", u, err)
	}
	if u, err := ParseOrDeriveUID("002F6E73011E"); err != nil || u != "002F6E73011E" {
		t.Fatalf("ParseOrDeriveUID(bare12) = %q, %v", u, err)
	}
	// HDZero Goggles comma-separated decimal Bind UID, plus colon/space decimal & hex variants.
	for _, raw := range []string{
		"0,47,110,115,1,30",
		"0, 47, 110, 115, 1, 30",
		"1,47,110,115,1,30", // bit 0 multicast cleared -> 0
		"0:47:110:115:1:30",
		"0 47 110 115 1 30",
		"00,2F,6E,73,01,1E",
		"00 2F 6E 73 01 1E",
		"0x00,0x2f,0x6e,0x73,0x01,0x1e",
		"uid:0,47,110,115,1,30",
	} {
		if u, err := ParseOrDeriveUID(raw); err != nil || u != "002F6E73011E" {
			t.Fatalf("ParseOrDeriveUID(%q) = %q, %v; want 002F6E73011E", raw, u, err)
		}
	}
	// Comma-separated 6 decimal bytes < 100 vs colon-separated 6 two-digit hex bytes.
	if u, err := ParseOrDeriveUID("12,34,56,78,90,12"); err != nil || u != "0C22384E5A0C" {
		t.Fatalf("ParseOrDeriveUID(comma decimal <100) = %q, %v; want 0C22384E5A0C", u, err)
	}
	if u, err := ParseOrDeriveUID("12:34:56:78:90:12"); err != nil || u != "123456789012" {
		t.Fatalf("ParseOrDeriveUID(colon hex) = %q, %v; want 123456789012", u, err)
	}
	if u, err := ParseOrDeriveUID("OFF"); err != nil || u != "" {
		t.Fatalf("ParseOrDeriveUID(OFF) = %q, %v", u, err)
	}
	if fmtColon := FormatUIDColon("002F6E73011E"); fmtColon != "00:2F:6E:73:01:1E" {
		t.Fatalf("FormatUIDColon = %q", fmtColon)
	}
}

func TestBandChannelToELRSIndex(t *testing.T) {
	cases := []struct {
		band domain.Band
		ch   uint8
		want uint8
		ok   bool
	}{
		{domain.BandBoscamA, 1, 0, true},
		{domain.BandBoscamB, 3, 10, true},
		{domain.BandBoscamE, 8, 23, true},
		{domain.BandFatshark, 4, 27, true},
		{domain.BandRaceband, 1, 32, true},
		{domain.BandRaceband, 8, 39, true},
		{domain.BandIMD6, 1, 0, false},
		{domain.BandRaceband, 0, 0, false},
	}
	for _, tc := range cases {
		idx, ok := BandChannelToELRSIndex(tc.band, tc.ch)
		if ok != tc.ok || idx != tc.want {
			t.Fatalf("BandChannelToELRSIndex(%v, %d) = (%d, %v), want (%d, %v)",
				tc.band, tc.ch, idx, ok, tc.want, tc.ok)
		}
	}
}

func TestDispatcherDualUIDVTXPushAndLargeRosterRaceFlow(t *testing.T) {
	var sent []string
	d := NewDispatcher(func(cmd string) bool {
		for _, line := range strings.Split(cmd, "\n") {
			if strings.TrimSpace(line) != "" {
				sent = append(sent, line)
			}
		}
		return true
	})

	// Simulate a large tournament where Pilot #19 has shared Goggles/Radio UID and Pilot #27 has separate Goggles + Radio UIDs.
	p19 := domain.PilotSlot{
		SlotIndex:      19,
		Callsign:       "FAERRY",
		Enabled:        true,
		Band:           domain.BandRaceband,
		Channel:        1,
		ELRSGogglesUID: "002F6E73011E",
	}
	p27 := domain.PilotSlot{
		SlotIndex:      27,
		Callsign:       "OneEye",
		Enabled:        true,
		Band:           domain.BandRaceband,
		Channel:        5,
		ELRSGogglesUID: "123456789ABC",
		ELRSRadioUID:   "2468ACE01357",
	}
	d.SyncPilots([]domain.PilotSlot{p19, p27})

	joined := strings.Join(sent, "\n")
	if !strings.Contains(joined, "ELRSOSD ROW 0") {
		t.Fatalf("expected ELRSOSD ROW 0 sync, got:\n%s", joined)
	}
	if !strings.Contains(joined, "ELRSUID 1 002F6E73011E") {
		t.Fatalf("expected slot 1 sync for Pilot #19, got:\n%s", joined)
	}
	if !strings.Contains(joined, "ELRSUID 2 123456789ABC 2468ACE01357") {
		t.Fatalf("expected dual-UID slot 2 sync for Pilot #27, got:\n%s", joined)
	}

	// Push VTX channels (R1 => 32 = 0x20, R5 => 36 = 0x24; keep power => 00 00).
	sent = nil
	res := d.PushVTXChannels([]VTXPushTarget{
		{PilotSlotIndex: 19, Callsign: "FAERRY", Band: domain.BandRaceband, Channel: 1, GogglesUID: p19.ELRSGogglesUID},
		{PilotSlotIndex: 27, Callsign: "OneEye", Band: domain.BandRaceband, Channel: 5, GogglesUID: p27.ELRSGogglesUID, RadioUID: p27.ELRSRadioUID},
	}, domain.ELRSVTXPowerKeep)
	if !res.HubConnected || res.PushedCount != 2 {
		t.Fatalf("expected 2 pushed, got %+v", res)
	}
	joined = strings.Join(sent, "\n")
	if !strings.Contains(joined, "ELRSOSD 01 40 200000") || !strings.Contains(joined, "ELRSOSD 02 40 240000") {
		t.Fatalf("expected VTX push opcodes for R1 and R5, got:\n%s", joined)
	}

	// SendTestVTX sends MSP_SET_VTX_CONFIG exclusively to the target Radio TX UID and restores saved UIDs.
	sent = nil
	ok, chCode, err := d.SendTestVTX(p27, "AABBCCDDEEFF")
	if err != nil || !ok || chCode != "R5" {
		t.Fatalf("SendTestVTX = (%v, %q, %v), want (true, R5, nil)", ok, chCode, err)
	}
	testJoined := strings.Join(sent, "\n")
	if !strings.Contains(testJoined, "ELRSUID 2 CLEAR AABBCCDDEEFF") ||
		!strings.Contains(testJoined, "ELRSOSD 02 40 240100") ||
		!strings.Contains(testJoined, "ELRSUID 2 123456789ABC 2468ACE01357") {
		t.Fatalf("unexpected SendTestVTX command sequence:\n%s", testJoined)
	}

	// Simulate 2-lap Race lifecycle: countdown_start -> countdown_prompt(5) -> start_horn -> holeshot -> Lap 1 (LAST) -> Finish 1ST!
	heat := domain.RaceHeat{
		ID:          "W1-1",
		StageFormat: domain.FormatDoubleElimination,
		State:       domain.HeatCountdown,
		TargetLaps:  2,
		StartMode:   domain.StartModeHeadsUp,
		Seats: []domain.HeatSeat{
			{SeatIndex: 1, PilotSlotIndex: 19, Callsign: "FAERRY", Status: domain.PilotHeatStaged},
			{SeatIndex: 2, PilotSlotIndex: 27, Callsign: "OneEye", Status: domain.PilotHeatStaged},
		},
	}
	state := domain.RaceTournamentState{ActiveHeatID: "W1-1", Heats: []domain.RaceHeat{heat}}

	sent = nil
	d.OnRaceUpdated(state, domain.EventManagerState{}, &domain.RaceAnnouncement{Kind: "countdown_start", HeatID: "W1-1", CountdownSec: 5})
	d.OnRaceUpdated(state, domain.EventManagerState{}, &domain.RaceAnnouncement{Kind: "countdown_prompt", HeatID: "W1-1", CountdownSec: 5})
	state.Heats[0].State = domain.HeatRunning
	d.OnRaceUpdated(state, domain.EventManagerState{}, &domain.RaceAnnouncement{Kind: "start_horn", HeatID: "W1-1"})

	// Holeshot pass for Pilot #27 (0.62s => 620 ms = 0x026C LE = 6C02)
	state.Heats[0].Seats[1].HoleshotSec = 0.62
	d.OnRaceUpdated(state, domain.EventManagerState{}, &domain.RaceAnnouncement{Kind: "holeshot", HeatID: "W1-1", SlotIndex: 27})

	// Lap 1 of 2 for Pilot #27 -> should fuse LapFlagFinal (0x04) and suppress duplicate standalone LAST LAP!
	d.OnLapCompleted(domain.LapRecord{SlotIndex: 27, LapNumber: 1, LapTimeSec: 12.34}, []domain.PilotTrackSummary{
		{SlotIndex: 27, LapsCompleted: 1, BestLapSec: 12.34},
	})
	d.OnRaceUpdated(state, domain.EventManagerState{}, &domain.RaceAnnouncement{Kind: "pilot_last_lap", HeatID: "W1-1", SlotIndex: 27})

	// Lap 2 of 2 (final lap!) -> OnLapCompleted yields to OnRaceUpdated("pilot_finished") 1ST 2L!
	d.OnLapCompleted(domain.LapRecord{SlotIndex: 27, LapNumber: 2, LapTimeSec: 11.90}, []domain.PilotTrackSummary{
		{SlotIndex: 27, LapsCompleted: 2, BestLapSec: 11.90},
	})
	state.Heats[0].Seats[1].Status = domain.PilotHeatFinished
	state.Heats[0].Seats[1].Position = 1
	state.Heats[0].Seats[1].LapsCompleted = 2
	state.Heats[0].Seats[1].TotalTimeSec = 24.86
	d.OnRaceUpdated(state, domain.EventManagerState{}, &domain.RaceAnnouncement{Kind: "pilot_finished", HeatID: "W1-1", SlotIndex: 27, Position: 1})

	joined = strings.Join(sent, "\n")
	for _, want := range []string{
		"ELRSOSD 03 02",                 // ARMED to both slots (0x01 | 0x02)
		"ELRSOSD 03 11 05",              // IN LESS THAN 5
		"ELRSOSD 03 03",                 // GO!
		"ELRSOSD 02 12 6C02",            // Holeshot 620 ms to slot 2
		"ELRSOSD 02 20 01343000000004",  // Lap 1 = 12340 ms (0x00003034 LE) with LapFlagFinal (0x04)
		"ELRSOSD 02 22 01021C610000",    // Result: 1st, 2 laps, 24860 ms (0x0000611C LE)
	} {
		if !strings.Contains(joined, want) {
			t.Fatalf("missing expected command %q in:\n%s", want, joined)
		}
	}
	if strings.Contains(joined, "ELRSOSD 02 04") {
		t.Fatalf("expected standalone LAST LAP (0x04) to be suppressed after fused LAP+FINAL, got:\n%s", joined)
	}
}

func TestDispatcherPracticeFirstCrossingSendsCrossingOSD(t *testing.T) {
	var sent []string
	d := NewDispatcher(func(cmd string) bool {
		sent = append(sent, cmd)
		return true
	})
	d.SyncPilots([]domain.PilotSlot{
		{SlotIndex: 1, Callsign: "OneEye", Enabled: true, ELRSGogglesUID: "002F6E73011E"},
	})
	sent = nil

	// First Start/Finish pass in Practice (StartedLap=true) -> sends compact zero-payload OpcodeCross (0x07).
	d.OnGateCrossing(domain.GateCrossingEvent{
		SlotIndex:     1,
		IsStartFinish: true,
		StartedLap:    true,
	})
	joined := strings.Join(sent, "\n")
	want := "ELRSOSD 01 07"
	if !strings.Contains(joined, want) {
		t.Fatalf("expected practice initial crossing to send %q, got:\n%s", want, joined)
	}

	// Subsequent lap-completing Start/Finish pass (StartedLap=false) -> does NOT send "CROSSING".
	sent = nil
	d.OnGateCrossing(domain.GateCrossingEvent{
		SlotIndex:     1,
		IsStartFinish: true,
		StartedLap:    false,
	})
	if len(sent) != 0 {
		t.Fatalf("expected non-initial Start/Finish crossing not to send CROSSING, got:\n%s", strings.Join(sent, "\n"))
	}

	// Heads-up race initial crossing -> yields to Holeshot (does NOT send "CROSSING").
	d.OnRaceUpdated(domain.RaceTournamentState{
		ActiveHeatID: "W1-1",
		Heats: []domain.RaceHeat{{
			ID:        "W1-1",
			State:     domain.HeatRunning,
			StartMode: domain.StartModeHeadsUp,
			Seats:     []domain.HeatSeat{{PilotSlotIndex: 1}},
		}},
	}, domain.EventManagerState{}, nil)
	sent = nil
	d.OnGateCrossing(domain.GateCrossingEvent{
		SlotIndex:     1,
		IsStartFinish: true,
		StartedLap:    true,
	})
	if len(sent) != 0 {
		t.Fatalf("expected heads-up race initial crossing to yield to Holeshot, got:\n%s", strings.Join(sent, "\n"))
	}
}

func TestCentisecondRoundingMatchesTwoDecimalAnnouncer(t *testing.T) {
	cases := []struct {
		sec    float64
		wantMs uint32
	}{
		{14.326, 14330},  // 14.33s (.XX6 rounds to nearest centisecond)
		{18.466, 18470},  // 18.47s
		{12.646, 12650},  // 12.65s
		{10.953, 10950},  // 10.95s
		{8.996, 9000},    // 9.00s carry across whole-second boundary
		{14.3249, 14320}, // single-step round to 14.32s
		{6.395, 6390},    // exact .XX5 stays 6.39s (matching Voice Announcer "6.39", never rounded up to 6.40!)
		{8.995, 8990},    // exact .XX5 stays 8.99s
		{9.475, 9470},    // exact .XX5 stays 9.47s
		{9.645, 9640},    // exact .XX5 stays 9.64s
		{13.245, 13240},  // exact .XX5 stays 13.24s
	}
	for _, tc := range cases {
		if got := roundToCentisecondMs(tc.sec); got != tc.wantMs {
			t.Fatalf("roundToCentisecondMs(%.4f) = %d, want %d", tc.sec, got, tc.wantMs)
		}
	}
}

func TestPerPilotOSDRowOverrideDoesNotPingPongRowOnEveryLap(t *testing.T) {
	var sent []string
	d := NewDispatcher(func(cmd string) bool {
		sent = append(sent, cmd)
		return true
	})
	row3 := uint8(3)
	d.SyncPilots([]domain.PilotSlot{{
		SlotIndex:      4,
		Callsign:       "Tomy",
		Enabled:        true,
		ELRSGogglesUID: "44F381E29B0D",
		ELRSOverrides:  &domain.ELRSBackpackOverrides{OSDRow: &row3},
	}})

	sent = nil
	d.OnLapCompleted(domain.LapRecord{SlotIndex: 4, LapNumber: 1, LapTimeSec: 10.50}, nil)
	if len(sent) != 2 || sent[0] != "ELRSOSD ROW 3" {
		t.Fatalf("Lap 1 expected [ELRSOSD ROW 3, ELRSOSD ...], got %v", sent)
	}

	sent = nil
	d.OnLapCompleted(domain.LapRecord{SlotIndex: 4, LapNumber: 2, LapTimeSec: 10.25}, nil)
	if len(sent) != 1 || !strings.HasPrefix(sent[0], "ELRSOSD ") || strings.HasPrefix(sent[0], "ELRSOSD ROW") {
		t.Fatalf("Lap 2 expected single ELRSOSD packet without ROW 0->3 ping-pong, got %v", sent)
	}
}

func TestEarlyGatePassDroneFlashDeduplicatesStartAndSingleBeepOnLap(t *testing.T) {
	var sent []string
	d := NewDispatcher(func(cmd string) bool {
		sent = append(sent, cmd)
		return true
	})
	cfg := d.Config()
	cfg.BeepOnCross = true
	d.SetConfig(cfg)
	d.SyncPilots([]domain.PilotSlot{{
		SlotIndex:      4,
		Callsign:       "Tomy",
		Enabled:        true,
		ELRSGogglesUID: "44F381E29B0D",
	}})

	// 1. Start pass: instant zero-payload `OpcodeCross` (0x07) + beep on crest, then OnGateCrossing(StartedLap=true) does NOT duplicate it.
	sent = nil
	d.OnGatePassStarted(4, true)
	if len(sent) != 2 || sent[0] != "ELRSOSD 08 07" || sent[1] != "ELRSOSD 08 30 5000" {
		t.Fatalf("expected instant OpcodeCross (0x07) + 80ms beep, got %v", sent)
	}
	sent = nil
	d.OnGateCrossing(domain.GateCrossingEvent{SlotIndex: 4, IsStartFinish: true, StartedLap: true})
	if len(sent) != 0 {
		t.Fatalf("expected OnGateCrossing(StartedLap=true) to skip duplicate after early flash, got %v", sent)
	}

	// 2. Practice Lap 1 (no prior early flash on regular laps): OnLapCompleted emits practice time-only OpcodeLap (`lap=0`) + single 80ms beep!
	d.mu.Lock()
	delete(d.lastGatePassSentAt, 4)
	d.mu.Unlock()
	sent = nil
	d.OnLapCompleted(domain.LapRecord{SlotIndex: 4, LapNumber: 1, LapTimeSec: 11.20}, nil)
	if len(sent) != 2 || sent[0] != "ELRSOSD 08 20 00C02B00000000" || sent[1] != "ELRSOSD 08 30 5000" {
		t.Fatalf("expected practice OpcodeLap (lap=0) + single beep on regular lap, got %v", sent)
	}

	// 3. If a rare pass flashes early and is subsequently rejected by timing rules, OnDetectionFiltered clears it immediately.
	sent = nil
	d.OnGatePassStarted(4, true)
	sent = nil
	d.OnDetectionFiltered(domain.FilteredDetection{SlotIndex: 4, Reason: domain.FilterSpike, Detail: "Rejected spike"})
	if len(sent) != 1 || sent[0] != "ELRSOSD 08 01" {
		t.Fatalf("expected OpcodeClear after filtered pass, got %v", sent)
	}
}
