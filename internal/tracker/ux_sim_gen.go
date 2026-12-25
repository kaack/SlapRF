//go:build demo_gen

package tracker

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"

	"slaprf/internal/domain"
	"slaprf/internal/tracestore"
)

const (
	uxSimDirectorCallsign = "OneEye"
	uxSimDirectorUID      = "42:2F:53:CD:CA:5C"
	uxSimDirectorUIDHex   = "422F53CDCA5C"
)

// GenerateUXSimAssets pre-generates a deterministic UX verification simulator dataset
// (`ux_sim_state.json.gz` + `ux-prac-1.rfbin.gz`) with full multi-lap heats, RSSI traces,
// Confirmed & Review heats, Open Qualifier + Double Elimination races, and Practice sessions
// directed by OneEye.
func GenerateUXSimAssets(outDir string) error {
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return err
	}

	tmp := NewEngine()
	tmp.mu.Lock()
	tmp.timingHardwareMode = domain.HardwareModeSlapRF
	tmp.pilots = domain.DefaultPilotSlots()
	// Ensure OneEye is in the roster with ELRS Radio UID bound for Radio Link UX testing.
	dirSlot := 0
	for i := range tmp.pilots {
		if tmp.pilots[i].Callsign == uxSimDirectorCallsign {
			tmp.pilots[i].ELRSRadioUID = uxSimDirectorUID
			tmp.pilots[i].Enabled = true
			dirSlot = tmp.pilots[i].SlotIndex
			break
		}
	}
	if dirSlot == 0 {
		dirSlot = len(tmp.pilots) + 1
		tmp.pilots = append(tmp.pilots, domain.PilotSlot{
			SlotIndex:      dirSlot,
			Callsign:       uxSimDirectorCallsign,
			Band:           domain.BandRaceband,
			Channel:        8,
			FrequencyMHz:   domain.FrequencyForBandChannel(domain.BandRaceband, 8),
			EnterThreshold: -62,
			ExitThreshold:  -72,
			Enabled:        true,
			ELRSRadioUID:   uxSimDirectorUID,
		})
	}
	tmp.gates = domain.DemoTrackGates()
	tmp.detected = make(map[uint8]*domain.DetectedTimer)
	tmp.seedSimTimersLocked()
	tmp.practiceState = domain.PracticeManagerState{}
	tmp.eventState = domain.EventManagerState{}
	tmp.raceState = newDefaultRaceState()
	tmp.resetSessionLocked()
	tmp.initDetectorsLocked()
	tmp.ensureEventStateInitializedLocked()
	tmp.ensurePracticeStateInitializedLocked()
	tmp.mu.Unlock()

	checkInAll := func(raceID string) {
		total := tmp.PilotCount()
		for slot := 1; slot <= total; slot++ {
			checked := true
			_, _ = tmp.EventAction(EventActionPayload{
				Action:    "update_attendance",
				RaceID:    raceID,
				SlotIndex: slot,
				CheckedIn: &checked,
			})
		}
	}

	// Helper to synthesize a multi-lap heat (e.g. 8–10 laps in Open Qualifier) with full crossings.
	confirmUXHeat := func(raceID, heatID string, lapCount, heatSeed int) (recordedHeatOffsets, bool) {
		if _, err := tmp.RaceControlActionWithOptions(raceID, "start", heatID, true); err != nil {
			return recordedHeatOffsets{}, false
		}
		_, _ = tmp.RaceControlActionWithOptions(raceID, "skip_countdown", heatID, true)
		if _, err := tmp.RaceControlActionWithOptions(raceID, "stop", heatID, true); err != nil {
			return recordedHeatOffsets{}, false
		}
		rs := tmp.RaceSnapshot()
		var targetHeat *domain.RaceHeat
		for i := range rs.Heats {
			if rs.Heats[i].ID == heatID {
				targetHeat = &rs.Heats[i]
				break
			}
		}
		if targetHeat == nil {
			return recordedHeatOffsets{}, false
		}
		rec := recordedHeatOffsets{
			raceID: raceID,
			heatID: heatID,
			bySlot: make(map[int][]int64, len(targetHeat.Seats)),
		}
		for sIdx, seat := range targetHeat.Seats {
			if seat.PilotSlotIndex <= 0 {
				continue
			}
			skillBias := int64((seat.PilotSlotIndex%5)*180 + (heatSeed%3)*90 + sIdx*130)
			curMs := int64(1420 + sIdx*165)
			offsets := make([]int64, 0, lapCount+1)
			offsets = append(offsets, curMs) // Holeshot
			for l := 1; l <= lapCount; l++ {
				wave := int64([]int{190, -120, 80, -60, 140, -90, 50, -110, 130, 0}[(l+sIdx)%10])
				curMs += 10850 + skillBias + wave
				offsets = append(offsets, curMs)
			}
			rec.bySlot[seat.PilotSlotIndex] = offsets
			for _, off := range offsets {
				ms := off
				_, _ = tmp.MarshalPilotAction(RaceMarshalPayload{
					RaceID:         raceID,
					HeatID:         heatID,
					PilotSlotIndex: seat.PilotSlotIndex,
					Action:         "add_crossing",
					OffsetMs:       &ms,
				})
			}
		}
		if _, err := tmp.RaceControlActionWithOptions(raceID, "confirm", heatID, true); err != nil {
			return recordedHeatOffsets{}, false
		}
		return rec, true
	}

	var allRecordedHeats []recordedHeatOffsets
	unlockAfterConfirm := map[string]string{} // raceID -> heatID to leave in Review (Finished) state

	// 1. Mid-Tournament Double Elimination Race: "Sunday Club Bracket"
	//    W1-H1..W1-H4 Confirmed (full RSSI traces, seeding W2 & L1!), L1-H1 in Review, L1-H2 & W2-H1/W2-H2 staged & ready to run!
	if rDE, err := tmp.EventAction(EventActionPayload{
		Action: "create_race",
		Name:   "Sunday Club Bracket",
		Tags:   []string{"Double-Elim", "Club"},
	}); err == nil {
		checkInAll(rDE.RaceID)
		_, _ = tmp.BracketEditAction(BracketEditPayload{
			Action:        "apply_template",
			RaceID:        rDE.RaceID,
			TemplateID:    "double_elimination",
			PilotsPerHeat: 4,
			TargetLaps:    3,
			FinalsFormat:  domain.FinalsSingle,
		})
		_, _ = tmp.EventAction(EventActionPayload{
			Action:           "set_director",
			RaceID:           rDE.RaceID,
			SlotIndex:        dirSlot,
			Callsign:         uxSimDirectorCallsign,
			DirectorRadioUID: uxSimDirectorUIDHex,
		})
		_, _ = tmp.EventAction(EventActionPayload{
			Action:          "race_lifecycle",
			RaceID:          rDE.RaceID,
			LifecycleAction: "start_race",
			PreemptOngoing:  true,
		})
		// Run & confirm first 5 heats (all of Winners Round 1 + first Losers/W2 heat),
		// leaving the 5th heat in Review and the next seeded heat staged & ready to run.
		snapDE := tmp.RaceSnapshot()
		ranDE := 0
		var lastReviewDE string
		for idx := 0; idx < len(snapDE.Heats) && ranDE < 5; idx++ {
			curSnap := tmp.RaceSnapshot()
			if idx >= len(curSnap.Heats) {
				break
			}
			h := curSnap.Heats[idx]
			if h.State == domain.HeatWaiting {
				continue
			}
			if rec, ok := confirmShowcaseHeat(tmp, rDE.RaceID, h.ID, 0, 0, ranDE+1); ok {
				allRecordedHeats = append(allRecordedHeats, rec)
				lastReviewDE = h.ID
				ranDE++
			}
		}
		if lastReviewDE != "" {
			unlockAfterConfirm[rDE.RaceID] = lastReviewDE
		}
		// Stage the next ready heat so the director can immediately hit Start Heat from the radio.
		curSnap := tmp.RaceSnapshot()
		for _, h := range curSnap.Heats {
			if h.State == domain.HeatReady || h.State == domain.HeatStaged {
				_, _ = tmp.RaceControlActionWithOptions(rDE.RaceID, "select", h.ID, true)
				break
			}
		}
		_, _ = tmp.EventAction(EventActionPayload{
			Action:          "race_lifecycle",
			RaceID:          rDE.RaceID,
			LifecycleAction: "pause_race",
			Reason:          "Between rounds",
		})
	}

	// 2. Active Open Qualifier Race: "Friday Open Qualifier"
	//    OQ-H1 Confirmed (full RSSI trace), OQ-H2 in Review (full RSSI trace), OQ-H3 Queued (with OneEye).
	if rOQ, err := tmp.EventAction(EventActionPayload{
		Action: "create_race",
		Name:   "Friday Open Qualifier",
		Tags:   []string{"Open-Qualifier", "Packs"},
	}); err == nil {
		checkInAll(rOQ.RaceID)
		maxPacks := 5
		_, _ = tmp.BracketEditAction(BracketEditPayload{
			Action:           "apply_template",
			RaceID:           rOQ.RaceID,
			TemplateID:       "open_qualifier",
			PilotsPerHeat:    4,
			TargetLaps:       3,
			TimeLimitSec:     120,
			QualifyingMetric: domain.QualMetricConsecutive3,
			MaxPacksPerPilot: &maxPacks,
		})
		_, _ = tmp.EventAction(EventActionPayload{
			Action:           "set_director",
			RaceID:           rOQ.RaceID,
			SlotIndex:        dirSlot,
			Callsign:         uxSimDirectorCallsign,
			DirectorRadioUID: uxSimDirectorUIDHex,
		})
		_, _ = tmp.BracketEditAction(BracketEditPayload{
			Action: "open_qual_enqueue_all",
			RaceID: rOQ.RaceID,
		})
		_, _ = tmp.EventAction(EventActionPayload{
			Action:          "race_lifecycle",
			RaceID:          rOQ.RaceID,
			LifecycleAction: "start_race",
			PreemptOngoing:  true,
		})
		snapOQ := tmp.RaceSnapshot()
		if len(snapOQ.Heats) >= 2 {
			// OQ-H1: 8 laps (Confirmed -> 2 scrollable pages in RSSI Viewer)
			if rec, ok := confirmUXHeat(rOQ.RaceID, snapOQ.Heats[0].ID, 8, 3); ok {
				allRecordedHeats = append(allRecordedHeats, rec)
			}
			// OQ-H2: 10 laps (Review -> 3 scrollable pages in RSSI Editor: HS+L1..L4, L5..L8, L9..L10)
			if rec, ok := confirmUXHeat(rOQ.RaceID, snapOQ.Heats[1].ID, 10, 4); ok {
				allRecordedHeats = append(allRecordedHeats, rec)
				unlockAfterConfirm[rOQ.RaceID] = snapOQ.Heats[1].ID
			}
		}
		// Ensure OneEye is queued in an upcoming heat so both Pilot Queue and Director Queue are rich.
		_, _ = tmp.BracketEditAction(BracketEditPayload{
			Action:         "open_qual_enqueue",
			RaceID:         rOQ.RaceID,
			PilotSlotIndex: dirSlot,
		})
		// Stage OQ-H3 (a full 4-pilot heat) so the director can immediately run a full heat from the radio.
		snapOQ2 := tmp.RaceSnapshot()
		if len(snapOQ2.Heats) >= 3 {
			_, _ = tmp.RaceControlActionWithOptions(rOQ.RaceID, "select", snapOQ2.Heats[2].ID, true)
		}
	}

	// Unlock designated Review heats so Directors can immediately test both Confirmed & Review states,
	// then re-select the next ready/staged heat so the Run tab starts ready to launch a heat.
	for raceID, heatID := range unlockAfterConfirm {
		_, _ = tmp.RaceControlActionWithOptions(raceID, "unlock", heatID, true)
	}
	// Re-stage OQ-H3 as the active heat on Friday Open Qualifier after unlocking OQ-H2.
	snapFinal := tmp.RaceSnapshot()
	if len(snapFinal.Heats) >= 3 {
		_, _ = tmp.RaceControlActionWithOptions(snapFinal.RaceID, "select", snapFinal.Heats[2].ID, true)
	}

	// Switch operating mode to Race with Friday Open Qualifier active.
	tmp.SetOperatingMode(domain.ModeRace)
	enTrue := true
	dirSlots := []int{dirSlot}
	tmp.UpdateRadioLinkConfig(RadioLinkConfigPatch{
		Enabled:             &enTrue,
		GlobalDirectorSlots: &dirSlots,
	})

	st := tmp.ExportState()

	// Hydrate full synthetic RSSI waveforms & 3-gate sector splits into every recorded race heat.
	recLookup := make(map[string]map[int][]int64, len(allRecordedHeats))
	for _, rec := range allRecordedHeats {
		recLookup[rec.raceID+"::"+rec.heatID] = rec.bySlot
	}
	enrichRace := func(r *domain.RaceTournamentState) {
		if r == nil {
			return
		}
		var overallBest [3]float64
		for hi := range r.Heats {
			h := &r.Heats[hi]
			bySlot, ok := recLookup[r.RaceID+"::"+h.ID]
			if !ok {
				continue
			}
			var maxEndMs int64
			for _, offs := range bySlot {
				if len(offs) > 0 && offs[len(offs)-1] > maxEndMs {
					maxEndMs = offs[len(offs)-1]
				}
			}
			if maxEndMs > 0 {
				h.ElapsedSec = math.Round(float64(maxEndMs+1800)/100.0) / 10.0
			} else {
				h.ElapsedSec = 42.6
			}
			for si := range h.Seats {
				seat := &h.Seats[si]
				offs := bySlot[seat.PilotSlotIndex]
				if len(offs) == 0 {
					continue
				}
				seat.RssiTrace = buildDemoRssiTrace(offs, int32(offs[len(offs)-1]+3500))
				bestSplit := [3]float64{999, 999, 999}
				for _, lap := range seat.Laps {
					if lap.LapNumber <= 0 || lap.SplitTimeSec <= 0 {
						continue
					}
					s1 := math.Round(lap.SplitTimeSec*0.32*1000) / 1000
					s2 := math.Round(lap.SplitTimeSec*0.35*1000) / 1000
					s3 := math.Round((lap.SplitTimeSec-s1-s2)*1000) / 1000
					cand := [3]float64{s1, s2, s3}
					for k := 0; k < 3; k++ {
						if cand[k] < bestSplit[k] {
							bestSplit[k] = cand[k]
						}
						if overallBest[k] == 0 || cand[k] < overallBest[k] {
							overallBest[k] = cand[k]
						}
					}
				}
				for li := range seat.Laps {
					lap := &seat.Laps[li]
					lap.Manual = false
					if lap.LapNumber <= 0 || lap.SplitTimeSec <= 0 {
						continue
					}
					lap.Sectors = threeGateSectorsForLap(lap.SplitTimeSec, bestSplit, overallBest)
				}
				for ci := range seat.Crossings {
					if ci > 0 && ci < len(seat.Laps) && len(seat.Laps[ci].Sectors) > 0 {
						seat.Crossings[ci].Sectors = append([]domain.SectorSplit(nil), seat.Laps[ci].Sectors...)
					}
					seat.Crossings[ci].PeakRSSIDbm = -40.2
					seat.Crossings[ci].Manual = false
				}
			}
		}
	}
	enrichRace(st.RaceState)
	if st.EventState != nil {
		for i := range st.EventState.Races {
			enrichRace(&st.EventState.Races[i])
		}
	}

	// 3. Practice Session: "Thursday Practice Night" (full multi-lap dataset + `.rfbin.gz` RSSI trace)
	pracSlots := []int{1, 2, 3, dirSlot}
	pracLaps, pracCrossings, pracFiltered := buildDemoPracticeDataset(st.Pilots, pracSlots, 6, 4_000_000, 1, 1, 0.0)
	var maxCompletedUs uint64
	for _, lp := range pracLaps {
		if lp.CompletedAtUs > maxCompletedUs {
			maxCompletedUs = lp.CompletedAtUs
		}
	}
	pilotBySlot := make(map[int]domain.PilotSlot, len(st.Pilots))
	for _, p := range st.Pilots {
		pilotBySlot[p.SlotIndex] = p
	}
	makeSessPilot := func(slot int, ch uint8) domain.PracticeSessionPilot {
		p := pilotBySlot[slot]
		return domain.PracticeSessionPilot{
			SlotIndex:    slot,
			Callsign:     p.Callsign,
			Band:         domain.BandRaceband,
			Channel:      ch,
			FrequencyMHz: domain.FrequencyForBandChannel(domain.BandRaceband, ch),
		}
	}
	pracRules := domain.DefaultTimingRules()
	pracRules.MinLapSec = 4.5
	pracRules.MaxLapSec = 45.0
	pracRules.MinCrossingSec = 0.12
	pracRules.BeepOnCross = true
	pracRules.BeepMode = domain.BeepModePeak

	st.SavedAtUnixUs = 0
	st.ElapsedUs = maxCompletedUs + 15_000_000
	st.Laps = pracLaps
	st.Crossings = pracCrossings
	st.Filtered = pracFiltered
	st.PracticeState = &domain.PracticeManagerState{
		Initialized:       true,
		ActiveSessionID:   "ux-prac-1",
		SelectedSessionID: "ux-prac-1",
		Sessions: []domain.PracticeSession{
			{
				SessionID:         "ux-prac-1",
				Name:              "Thursday Practice Night",
				Tags:              []string{"5-Inch", "Club"},
				Active:            false,
				Paused:            true,
				CreatedAt:         "2026-12-20T18:00:00Z",
				UpdatedAt:         "2026-12-20T18:25:00Z",
				DirectorSlotIndex: dirSlot,
				DirectorCallsign:  uxSimDirectorCallsign,
				DirectorRadioUID:  uxSimDirectorUIDHex,
				Pilots: []domain.PracticeSessionPilot{
					makeSessPilot(1, 1),
					makeSessPilot(2, 3),
					makeSessPilot(3, 5),
					makeSessPilot(dirSlot, 8),
				},
				TrackInitialized: true,
				TrackSnapshot:    cloneTrackGates(st.Gates),
				Rules:            &pracRules,
				Laps:             pracLaps,
				Crossings:        pracCrossings,
				Filtered:         pracFiltered,
			},
		},
	}

	// Pre-encode `.rfbin.gz` trace for Thursday Practice Night.
	mem := tracestore.NewMemoryStore()
	sess := &st.PracticeState.Sessions[0]
	samples := buildDemoPracticeTraceSamples(*sess, st.ElapsedUs)
	for _, smp := range samples {
		mem.Append(sess.SessionID, smp)
	}
	sum := mem.SealSession(sess.SessionID)
	sess.TraceSampleCount = sum.SampleCount
	sess.TraceDurationSec = sum.DurationSec

	rawRfbin, err := mem.ReadRawBytes(sess.SessionID)
	if err != nil || len(rawRfbin) == 0 {
		return fmt.Errorf("encode %s.rfbin: %w", sess.SessionID, err)
	}
	if err := writeGzipDeterministic(filepath.Join(outDir, sess.SessionID+".rfbin.gz"), rawRfbin); err != nil {
		return fmt.Errorf("write %s.rfbin.gz: %w", sess.SessionID, err)
	}

	stateJSON, err := json.Marshal(st)
	if err != nil {
		return err
	}
	if err := writeGzipDeterministic(filepath.Join(outDir, "ux_sim_state.json.gz"), stateJSON); err != nil {
		return err
	}
	return nil
}
