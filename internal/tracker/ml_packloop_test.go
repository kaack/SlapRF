package tracker

import (
	"bytes"
	"context"
	"strings"
	"testing"
	"time"

	"slaprf/internal/domain"
	"slaprf/internal/ml"
	"slaprf/internal/tracestore"
)

func TestHandsFreePackLoopTraceReplayAndOnDeviceMLTraining(t *testing.T) {
	eng := NewRealEngine()
	eng.SetTimingHardwareMode(domain.HardwareModeSlapRFBLE, false)
	dir := t.TempDir()
	fs, err := tracestore.NewFileStore(dir)
	if err != nil {
		t.Fatalf("NewFileStore: %v", err)
	}
	defer fs.Close()
	eng.SetTraceStore(fs)

	// Provision Hub H1 (Start/Finish) + Spoke T1 (Sector)
	if _, err := eng.ProvisionGate(ProvisionRequest{Role: "hub", Label: "H1", Fingerprint: "EFE44224", FromHubHello: true}); err != nil {
		t.Fatalf("ProvisionGate H1: %v", err)
	}
	t1TimerID, err := eng.ProvisionGate(ProvisionRequest{Role: "spoke", Label: "T1", Fingerprint: "D3FEDE5D"})
	if err != nil {
		t.Fatalf("ProvisionGate T1: %v", err)
	}
	if _, err := eng.AddGate("T1", t1TimerID); err != nil {
		t.Fatalf("AddGate T1: %v", err)
	}

	// Enable Hands-Free Pack Loop with a 12-second quiet timeout
	enable := true
	quietSec := 12
	ps, err := eng.PracticeAction(PracticeActionPayload{
		Action:           "set_pack_loop",
		PackLoopEnabled:  &enable,
		PackLoopQuietSec: &quietSec,
	})
	if err != nil {
		t.Fatalf("set_pack_loop: %v", err)
	}
	if !ps.PackLoopEnabled || ps.ActiveSessionID == "" {
		t.Fatalf("expected active Pack 1 session, got %+v", ps)
	}
	pack1ID := ps.ActiveSessionID

	ts := uint64(2_000_000)
	feedBoth := func(h1Dbm, t1Dbm float32, steps int) {
		for i := 0; i < steps; i++ {
			var rH1, rT1 [domain.MaxPilotPoolSize]float32
			for k := range rH1 {
				rH1[k] = -127
				rT1[k] = -127
			}
			rH1[0] = h1Dbm
			rT1[0] = t1Dbm
			eng.IngestTelemetryFrame(domain.TimerTelemetryFrame{
				TimerID:       1,
				SeqNum:        uint32(i),
				TimestampUs:   ts,
				RSSI:          rH1,
				BatteryMv:     4100,
				NoiseFloorDbm: -91,
			})
			eng.IngestTelemetryFrame(domain.TimerTelemetryFrame{
				TimerID:       t1TimerID,
				SeqNum:        uint32(i),
				TimestampUs:   ts + 5_000,
				RSSI:          rT1,
				BatteryMv:     4100,
				NoiseFloorDbm: -91,
			})
			ts += 20_000
		}
	}

	flyPass := func(isH1 bool) {
		for s := 0; s < 35; s++ {
			dt := (float64(s) - 17.0) * 0.02
			v := float32(-82.0 + 34.0/(1.0+(dt/0.18)*(dt/0.18)))
			if isH1 {
				feedBoth(v, -83.0, 1)
			} else {
				feedBoth(-83.0, v, 1)
			}
		}
	}

	// Settle floor, then fly 2 complete laps: H1 (start) -> T1 -> H1 (lap 1) -> T1 -> H1 (lap 2)
	feedBoth(-91.0, -91.0, 20)
	feedBoth(-81.0, -83.0, 25) // VTX powered on
	flyPass(true)
	feedBoth(-82.0, -82.0, 150) // 3.0s cruise
	flyPass(false)
	feedBoth(-82.0, -82.0, 150) // 3.0s cruise
	flyPass(true)               // Lap 1 complete (~7.4s)
	feedBoth(-82.0, -82.0, 150)
	flyPass(false)
	feedBoth(-82.0, -82.0, 150)
	flyPass(true) // Lap 2 complete

	snapMid := eng.PracticeSnapshot()
	if snapMid.ActiveSessionID != pack1ID {
		t.Fatalf("expected Pack 1 still active while VTX on, got %q", snapMid.ActiveSessionID)
	}

	// Unplug VTX (-91 dBm on all timers) for 13 seconds (> 12s quietSec) -> auto-seals Pack 1 & creates Pack 2!
	feedBoth(-91.0, -91.0, 660)

	snapAfter := eng.PracticeSnapshot()
	if snapAfter.ActiveSessionID == "" || snapAfter.ActiveSessionID == pack1ID {
		t.Fatalf("expected Hands-Free Pack Loop to seal %q and arm Pack 2, got active=%q", pack1ID, snapAfter.ActiveSessionID)
	}
	if snapAfter.LastSealedSessionID != pack1ID || snapAfter.LastSealedLapCount < 1 {
		t.Fatalf("expected LastSealedSessionID=%q with >=1 lap, got id=%q laps=%d", pack1ID, snapAfter.LastSealedSessionID, snapAfter.LastSealedLapCount)
	}
	pack2ID := snapAfter.ActiveSessionID

	// Verify `.rfbin` trace replay works for sealed Pack 1
	replayFrames, err := eng.SessionTraceFrames(pack1ID)
	if err != nil || len(replayFrames) < 500 {
		t.Fatalf("expected replayable .rfbin frames for Pack 1, len=%d err=%v", len(replayFrames), err)
	}

	// Pause Pack 2 so idle base training is permitted, mark Pack 1 verified, and train AI Base v1
	if _, err := eng.PracticeAction(PracticeActionPayload{Action: "pause_session", SessionID: pack2ID}); err != nil {
		t.Fatalf("pause_session: %v", err)
	}
	verified := true
	if _, err := eng.PracticeAction(PracticeActionPayload{
		Action:           "set_training_verified",
		SessionID:        pack1ID,
		TrainingVerified: &verified,
	}); err != nil {
		t.Fatalf("set_training_verified: %v", err)
	}

	createdSt, err := eng.CreateMLModel("Backyard 2-Gate")
	if err != nil {
		t.Fatalf("CreateMLModel: %v", err)
	}
	untrainedID := createdSt.Models[0].ModelID
	if createdSt.Models[0].EpochsTrained != 0 || createdSt.Models[0].Ready {
		t.Fatalf("expected newly created model to start untrained, got %+v", createdSt.Models[0])
	}

	if _, err := eng.StartMLTraining(MLTrainRequest{Epochs: 8, ContinueModelID: untrainedID}); err != nil {
		t.Fatalf("StartMLTraining: %v", err)
	}
	deadline := time.Now().Add(15 * time.Second)
	var trainedID string
	for time.Now().Before(deadline) {
		st := eng.MLStatus()
		if !st.Training.Running && st.Training.CompletedModelID != "" {
			trainedID = st.Training.CompletedModelID
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if trainedID != untrainedID {
		t.Fatalf("expected untrained model %q to train in-place, got completed=%q (training=%+v)", untrainedID, trainedID, eng.MLStatus().Training)
	}

	// Fine-tuning the trained model creates a new `FT` copy (`ftID != trainedID`) instead of overwriting `trainedID`!
	if _, err := eng.StartMLTraining(MLTrainRequest{
		Epochs:          16,
		SessionIDs:      []string{pack1ID},
		BaseModelID:     trainedID,
	}); err != nil {
		t.Fatalf("StartMLTraining fine-tune copy: %v", err)
	}
	var ftID string
	for time.Now().Before(deadline) {
		st := eng.MLStatus()
		if !st.Training.Running && st.Training.CompletedModelID != "" && st.Training.CompletedModelID != trainedID {
			ftID = st.Training.CompletedModelID
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if ftID == "" || ftID == trainedID {
		t.Fatalf("expected fine-tuning %q to create a new FT copy, got ftID=%q (status=%+v)", trainedID, ftID, eng.MLStatus())
	}
	stAfterFT := eng.MLStatus()
	if stAfterFT.Models[0].ModelID != ftID || stAfterFT.Models[0].Name != "Backyard 2-Gate FT" || !stAfterFT.Models[0].Ready {
		t.Fatalf("expected newest model to be Ready copy %q named \"Backyard 2-Gate FT\", got %+v", ftID, stAfterFT.Models[0])
	}
	foundOriginal := false
	for _, m := range stAfterFT.Models {
		if m.ModelID == trainedID && m.Name == "Backyard 2-Gate" && m.EpochsTrained == 8 {
			foundOriginal = true
		}
	}
	if !foundOriginal {
		t.Fatalf("expected original trained model %q (\"Backyard 2-Gate\", 8ep) preserved untouched, got %+v", trainedID, stAfterFT.Models)
	}

	if !strings.HasPrefix(ftID, "mdl-") {
		t.Fatalf("expected immutable internal mdl-* ModelID, got %q", ftID)
	}

	// Activate fine-tuned model + Live 2-Lap Tune, then rename it and verify ActiveModelID stays linked!
	aiMode := "ai"
	liveTune := true
	if _, err := eng.UpdateMLConfig(MLConfigPayload{
		DetectorMode:    &aiMode,
		ActiveModelID:   &ftID,
		LiveTuneEnabled: &liveTune,
	}); err != nil {
		t.Fatalf("UpdateMLConfig: %v", err)
	}
	renamedTitle := "Indoor Championship Model"
	stRenamed, err := eng.UpdateMLModel(ftID, MLModelUpdatePayload{Name: &renamedTitle})
	if err != nil {
		t.Fatalf("UpdateMLModel rename: %v", err)
	}
	if stRenamed.Config.ActiveModelID != ftID || stRenamed.Models[0].ModelID != ftID || stRenamed.Models[0].Name != renamedTitle {
		t.Fatalf("expected immutable ModelID=%q to remain active after rename, got cfg=%+v mod=%+v", ftID, stRenamed.Config, stRenamed.Models[0])
	}
	if _, err := eng.PracticeAction(PracticeActionPayload{Action: "resume_session", SessionID: pack2ID}); err != nil {
		t.Fatalf("resume_session: %v", err)
	}

	feedBoth(-91.0, -91.0, 20)
	flyPass(true)
	feedBoth(-82.0, -82.0, 150)
	flyPass(false)
	feedBoth(-82.0, -82.0, 150)
	flyPass(true) // Lap 1
	feedBoth(-82.0, -82.0, 150)
	flyPass(false)
	feedBoth(-82.0, -82.0, 150)
	flyPass(true) // Lap 2
	feedBoth(-91.0, -91.0, 25) // flush 280 ms lookahead

	pack2Snap := eng.PracticeSnapshot()
	var pack2 *domain.PracticeSession
	for i := range pack2Snap.Sessions {
		if pack2Snap.Sessions[i].SessionID == pack2ID {
			pack2 = &pack2Snap.Sessions[i]
			break
		}
	}
	if pack2 == nil || len(pack2.Laps) < 2 {
		t.Fatalf("expected AI Detector to record >= 2 laps in Pack 2, got %+v", pack2)
	}
	mlSt := eng.MLStatus()
	if len(mlSt.LiveTunes) == 0 {
		t.Fatalf("expected Live 2-Lap Adapter to populate LiveTunes after 2 laps in Pack 2")
	}

	// Test portable .tar.gz dataset + model export/import into a fresh engine
	var bundle bytes.Buffer
	if err := eng.ExportMLDatasetTarGz(&bundle); err != nil {
		t.Fatalf("ExportMLDatasetTarGz: %v", err)
	}
	eng2 := NewRealEngine()
	impSess, impMod, err := eng2.ImportMLDatasetTarGz(&bundle)
	if err != nil {
		t.Fatalf("ImportMLDatasetTarGz: %v", err)
	}
	if impSess < 1 || impMod < 1 {
		t.Fatalf("expected >=1 imported session and >=1 model, got sess=%d mod=%d", impSess, impMod)
	}
	frames2, err := eng2.SessionTraceFrames(pack1ID)
	if err != nil || len(frames2) != len(replayFrames) {
		t.Fatalf("expected imported trace frames (%d) to match exported (%d), err=%v", len(frames2), len(replayFrames), err)
	}
}

type stubSystem1Teacher struct{}

func (stubSystem1Teacher) LabelCandidates(
	_ context.Context,
	_ domain.PracticeSession,
	cands []ml.CandidatePeak,
	onProgress func(done, total int),
) ([]ml.CandidateDecision, error) {
	out := make([]ml.CandidateDecision, 0, len(cands))
	for i, c := range cands {
		lbl := "crossing"
		conf := float32(0.95)
		if c.ProminenceDb < 22.0 {
			lbl = "bleed"
			conf = 0.91
		}
		out = append(out, ml.CandidateDecision{
			ID:         c.ID,
			GateID:     c.GateID,
			SlotIndex:  c.SlotIndex,
			Label:      lbl,
			AnchorTsUs: c.AnchorTsUs,
			DeltaMs:    c.MDipOffsetMs,
			FinalTsUs:  c.AnchorTsUs,
			PeakDbm:    c.PeakRSSIDbm,
			Confidence: conf,
		})
		if onProgress != nil {
			onProgress(i+1, len(cands))
		}
	}
	return out, nil
}

func TestSystem1TeacherDistillationAndDryRunLabeling(t *testing.T) {
	eng := NewRealEngine()
	eng.SetTimingHardwareMode(domain.HardwareModeSlapRFBLE, false)
	fs, err := tracestore.NewFileStore(t.TempDir())
	if err != nil {
		t.Fatalf("NewFileStore: %v", err)
	}
	defer fs.Close()
	eng.SetTraceStore(fs)

	tm := ml.NewTeacherManager(t.TempDir(), nil)
	tm.SetCustomLabeler(stubSystem1Teacher{})
	eng.SetTeacherManager(tm)

	if _, err := eng.ProvisionGate(ProvisionRequest{Role: "hub", Label: "H1", Fingerprint: "EFE44224", FromHubHello: true}); err != nil {
		t.Fatalf("ProvisionGate H1: %v", err)
	}
	t1TimerID, err := eng.ProvisionGate(ProvisionRequest{Role: "spoke", Label: "T1", Fingerprint: "D3FEDE5D"})
	if err != nil {
		t.Fatalf("ProvisionGate T1: %v", err)
	}
	if _, err := eng.AddGate("T1", t1TimerID); err != nil {
		t.Fatalf("AddGate T1: %v", err)
	}

	enable := true
	quietSec := 12
	ps, err := eng.PracticeAction(PracticeActionPayload{
		Action:           "set_pack_loop",
		PackLoopEnabled:  &enable,
		PackLoopQuietSec: &quietSec,
	})
	if err != nil {
		t.Fatalf("set_pack_loop: %v", err)
	}
	sessID := ps.ActiveSessionID

	var tsUs uint64 = 2_000_000
	var seq uint32
	feed := func(rH1, rT1 float32, n int) {
		for i := 0; i < n; i++ {
			seq++
			tsUs += 20_000
			var a1, a2 [domain.MaxPilotPoolSize]float32
			for k := range a1 {
				a1[k] = -127
				a2[k] = -127
			}
			a1[0] = rH1
			a2[0] = rT1
			eng.IngestTelemetryFrame(domain.TimerTelemetryFrame{TimerID: 1, SeqNum: seq, TimestampUs: tsUs, BatteryMv: 4100, NoiseFloorDbm: -90, RSSI: a1})
			eng.IngestTelemetryFrame(domain.TimerTelemetryFrame{TimerID: t1TimerID, SeqNum: seq, TimestampUs: tsUs + 5_000, BatteryMv: 4100, NoiseFloorDbm: -90, RSSI: a2})
		}
	}
	pass := func(h1 bool) {
		for k := -10; k <= 10; k++ {
			u := float32(k) / 4.0
			mainDbm := -90.0 + 40.0/(1.0+u*u)
			bleedDbm := -90.0 + 14.0/(1.0+u*u)
			if h1 {
				feed(mainDbm, bleedDbm, 1)
			} else {
				feed(bleedDbm, mainDbm, 1)
			}
		}
	}
	feed(-90, -90, 20)
	pass(true)
	feed(-90, -90, 140)
	pass(false)
	feed(-90, -90, 140)
	pass(true)
	feed(-90, -90, 30)

	if _, err := eng.PracticeAction(PracticeActionPayload{Action: "stop_session"}); err != nil {
		t.Fatalf("stop_session: %v", err)
	}

	// Clear crossings so session starts completely unlabeled before System 1 distillation
	if _, err := eng.PracticeAction(PracticeActionPayload{Action: "clear_pilot_laps", SessionID: sessID, SlotIndex: 1}); err != nil {
		t.Fatalf("clear_pilot_laps: %v", err)
	}

	// 1. Dry-run preview does not mutate stored crossings
	dryRes, err := eng.LabelPracticeSession(context.Background(), sessID, MLSessionLabelRequest{DryRun: true, SlotIndex: 1})
	if err != nil {
		t.Fatalf("LabelPracticeSession dryRun: %v", err)
	}
	if !dryRes.DryRun || dryRes.CrossingsCount != 3 || dryRes.HardNegsCount != 3 {
		t.Fatalf("expected 3 crossings + 3 bleed hardNegs in dryRun, got %+v", dryRes)
	}
	if len(eng.PracticeSnapshot().Sessions[len(eng.PracticeSnapshot().Sessions)-1].Crossings) != 0 {
		t.Fatalf("expected dryRun to leave stored crossings untouched")
	}

	// 2. StartMLTraining with autoLabel=true automatically labels the unlabeled `.rfbin` session,
	// recomputes its laps, and trains the 1D TCN student!
	created, err := eng.CreateMLModel("Distilled Model")
	if err != nil {
		t.Fatalf("CreateMLModel: %v", err)
	}
	modID := created.Models[0].ModelID
	autoTrue := true
	if _, err := eng.StartMLTraining(MLTrainRequest{
		Epochs:          6,
		AutoLabel:       &autoTrue,
		SessionIDs:      []string{sessID},
		ContinueModelID: modID,
	}); err != nil {
		t.Fatalf("StartMLTraining autoLabel: %v", err)
	}
	deadline := time.Now().Add(12 * time.Second)
	for time.Now().Before(deadline) {
		st := eng.MLStatus()
		if !st.Training.Running && st.Training.CompletedModelID == modID {
			break
		}
		time.Sleep(30 * time.Millisecond)
	}

	var labeledSess *domain.PracticeSession
	for _, s := range eng.PracticeSnapshot().Sessions {
		if s.SessionID == sessID {
			cp := s
			labeledSess = &cp
			break
		}
	}
	if labeledSess == nil || labeledSess.TeacherLabeledAt == "" || len(labeledSess.Crossings) != 3 || len(labeledSess.Laps) != 1 || len(labeledSess.TeacherHardNegs) != 3 {
		t.Fatalf("expected session auto-labeled with 3 crossings, 1 lap, and 3 hardNegs; got %+v", labeledSess)
	}
}

func TestFineTuneBaseModelCopiesAndUntrainedBaseSelection(t *testing.T) {
	eng := NewRealEngine()
	waitDone := func() string {
		t.Helper()
		deadline := time.Now().Add(15 * time.Second)
		for time.Now().Before(deadline) {
			st := eng.MLStatus()
			if !st.Training.Running && st.Training.CompletedModelID != "" {
				return st.Training.CompletedModelID
			}
			time.Sleep(25 * time.Millisecond)
		}
		t.Fatalf("timed out waiting for training completion: %+v", eng.MLStatus().Training)
		return ""
	}

	// 1. Repeatedly fine-tuning `ai-base-v0` ("SlapRF Base") creates "SlapRF Base FT", "SlapRF Base FT (1)", "SlapRF Base FT (2)"
	//    and fine-tuning "SlapRF Base FT" creates "SlapRF Base FT (3)" while leaving "SlapRF Base" untouched!
	wantNames := []string{
		"SlapRF Base FT",
		"SlapRF Base FT (1)",
		"SlapRF Base FT (2)",
	}
	var firstFTID string
	for i, wantName := range wantNames {
		if _, err := eng.StartMLTraining(MLTrainRequest{
			Epochs:      3,
			BaseModelID: "ai-base-v0",
		}); err != nil {
			t.Fatalf("StartMLTraining fine-tune #%d: %v", i+1, err)
		}
		newID := waitDone()
		if i == 0 {
			firstFTID = newID
		}
		if newID == "ai-base-v0" {
			t.Fatalf("fine-tune #%d must never overwrite ai-base-v0", i+1)
		}
		st := eng.MLStatus()
		var got *domain.MLModelSummary
		var baseStillBuiltIn bool
		for j := range st.Models {
			m := &st.Models[j]
			if m.ModelID == newID {
				got = m
			}
			if m.ModelID == "ai-base-v0" && m.BuiltIn && m.Name == "SlapRF Base" {
				baseStillBuiltIn = true
			}
		}
		if got == nil || got.Name != wantName || got.BuiltIn {
			t.Fatalf("fine-tune #%d: expected non-builtin %q, got %+v", i+1, wantName, got)
		}
		if !baseStillBuiltIn {
			t.Fatalf("fine-tune #%d: built-in SlapRF Base missing or mutated: %+v", i+1, st.Models)
		}
	}

	// Fine-tuning an existing FT copy ("SlapRF Base FT") continues numbering ("SlapRF Base FT (3)") rather than "FT FT"!
	if _, err := eng.StartMLTraining(MLTrainRequest{
		Epochs:      3,
		BaseModelID: firstFTID,
	}); err != nil {
		t.Fatalf("StartMLTraining chained fine-tune: %v", err)
	}
	chainedID := waitDone()
	var chainedName string
	for _, m := range eng.MLStatus().Models {
		if m.ModelID == chainedID {
			chainedName = m.Name
		}
	}
	if chainedName != "SlapRF Base FT (3)" {
		t.Fatalf("expected chained fine-tune name %q, got %q", "SlapRF Base FT (3)", chainedName)
	}

	// 2. Untrained model with chosen BaseModelID ("ai-base-v0") fine-tunes into that untrained model keeping its user-chosen name!
	created, err := eng.CreateMLModel("Indoor Whoop")
	if err != nil {
		t.Fatalf("CreateMLModel: %v", err)
	}
	var whoopID string
	for _, m := range created.Models {
		if m.Name == "Indoor Whoop" {
			whoopID = m.ModelID
		}
	}
	if _, err := eng.StartMLTraining(MLTrainRequest{
		Epochs:        3,
		TargetModelID: whoopID,
		BaseModelID:   "ai-base-v0",
	}); err != nil {
		t.Fatalf("StartMLTraining untrained+base: %v", err)
	}
	doneWhoopID := waitDone()
	if doneWhoopID != whoopID {
		t.Fatalf("expected untrained target %q populated in-place, got %q", whoopID, doneWhoopID)
	}
	var whoopMod *domain.MLModelSummary
	for _, m := range eng.MLStatus().Models {
		if m.ModelID == whoopID {
			cp := m
			whoopMod = &cp
		}
	}
	if whoopMod == nil || !whoopMod.Ready || whoopMod.Name != "Indoor Whoop" {
		t.Fatalf("expected trained \"Indoor Whoop\" model, got %+v", whoopMod)
	}
}

func TestPracticeSessionTraceSurvivesNonContiguousSlotAndRosterReplacement(t *testing.T) {
	eng := NewRealEngine()
	eng.SetTimingHardwareMode(domain.HardwareModeSlapRFBLE, false)
	eng.SetTraceStore(tracestore.NewMemoryStore())
	if _, err := eng.ProvisionGate(ProvisionRequest{Role: "hub", Label: "H1", Fingerprint: "AFD6BE61", FromHubHello: true}); err != nil {
		t.Fatalf("ProvisionGate(H1): %v", err)
	}

	// 1. Add "OneEye" while defaults 1..8 exist (assigning SlotIndex=9), then remove 1..8 so OneEye sits at pilots[0]!
	if err := eng.AddPilot("OneEye", ""); err != nil {
		t.Fatalf("AddPilot(OneEye): %v", err)
	}
	for slot := 1; slot <= 8; slot++ {
		if err := eng.RemovePilot(slot); err != nil {
			t.Fatalf("RemovePilot(%d): %v", slot, err)
		}
	}
	eng.mu.RLock()
	pilots := append([]domain.PilotSlot(nil), eng.pilots...)
	eng.mu.RUnlock()
	if len(pilots) != 1 || pilots[0].SlotIndex != 9 {
		t.Fatalf("expected single pilot OneEye at SlotIndex=9, got %+v", pilots)
	}
	oneEye := pilots[0]
	oneEye.Enabled = true
	oneEye.Band = domain.BandRaceband
	oneEye.Channel = 7
	oneEye.FrequencyMHz = 5880
	if err := eng.UpdatePilotSlot(oneEye); err != nil {
		t.Fatalf("UpdatePilotSlot(9): %v", err)
	}

	initSnap := eng.PracticeSnapshot()
	if len(initSnap.Sessions) == 0 {
		t.Fatalf("expected default Open Practice session")
	}
	sessID := initSnap.Sessions[0].SessionID
	if _, err := eng.PracticeAction(PracticeActionPayload{
		Action:    "add_session_pilot",
		SessionID: sessID,
		SlotIndex: 9,
		Band:      domain.BandRaceband,
		Channel:   7,
	}); err != nil {
		t.Fatalf("add_session_pilot: %v", err)
	}
	if _, err := eng.PracticeAction(PracticeActionPayload{Action: "start_session", SessionID: sessID}); err != nil {
		t.Fatalf("start_session: %v", err)
	}

	tsUs := uint64(10_000_000)
	seq := uint32(1)
	feed := func(dbm float32, count int) {
		for i := 0; i < count; i++ {
			var rssi [domain.MaxPilotPoolSize]float32
			for k := range rssi {
				rssi[k] = -127
			}
			rssi[0] = dbm // OneEye is at pilots[0], even though SlotIndex == 9!
			eng.IngestTelemetryFrame(domain.TimerTelemetryFrame{
				TimerID:       1,
				SeqNum:        seq,
				TimestampUs:   tsUs,
				RSSI:          rssi,
				BatteryMv:     4100,
				NoiseFloorDbm: -91,
			})
			seq++
			tsUs += 20_000
		}
	}
	flyGate := func() {
		for s := 0; s < 35; s++ {
			dt := (float64(s) - 17.0) * 0.02
			v := float32(-82.0 + 41.0/(1.0+(dt/0.18)*(dt/0.18)))
			feed(v, 1)
		}
	}

	feed(-91, 20)
	feed(-82, 25)
	flyGate() // start lap
	feed(-82, 320)
	flyGate() // complete Lap 1
	feed(-91, 30)

	// Verify active session trace maps SlotIndex=9 onto rssi[0] (matching store.pilots[0])!
	activeFrames, err := eng.SessionTraceFrames(sessID)
	if err != nil || len(activeFrames) == 0 {
		t.Fatalf("SessionTraceFrames(active): len=%d err=%v", len(activeFrames), err)
	}
	maxActiveR0 := float32(-127)
	for _, fr := range activeFrames {
		if fr.RSSI[0] > maxActiveR0 {
			maxActiveR0 = fr.RSSI[0]
		}
	}
	if maxActiveR0 < -46 {
		t.Fatalf("expected OneEye active waveform peak > -46 dBm at rssi[0], got %.1f dBm", maxActiveR0)
	}

	// Verify .rfbin embedded OneEye's callsign + R7 channel metadata directly
	rawSamples, err := eng.TraceStore().ReadSession(sessID)
	if err != nil || len(rawSamples) == 0 {
		t.Fatalf("ReadSession: len=%d err=%v", len(rawSamples), err)
	}
	tracePilots := tracestore.ExtractTracePilots(rawSamples)
	if len(tracePilots) != 1 || tracePilots[0].Callsign != "OneEye" || tracePilots[0].Channel != 7 || tracePilots[0].FrequencyMHz != 5880 {
		t.Fatalf("expected embedded PilotDescriptor for OneEye R7 5880, got %+v", tracePilots)
	}

	// 2. Stop session, wipe OneEye from the global pilot list, and add 3 totally different pilots!
	if _, err := eng.PracticeAction(PracticeActionPayload{Action: "stop_session", SessionID: sessID}); err != nil {
		t.Fatalf("stop_session: %v", err)
	}
	if err := eng.RemovePilot(9); err != nil {
		t.Fatalf("RemovePilot(9): %v", err)
	}
	for _, name := range []string{"Alpha", "Bravo", "Charlie"} {
		if err := eng.AddPilot(name, ""); err != nil {
			t.Fatalf("AddPilot(%s): %v", name, err)
		}
	}

	// Historical Practice session MUST still retain OneEye in sess.Pilots and replay OneEye's RSSI waveform!
	snapAfter := eng.PracticeSnapshot()
	var histSess *domain.PracticeSession
	for i := range snapAfter.Sessions {
		if snapAfter.Sessions[i].SessionID == sessID {
			histSess = &snapAfter.Sessions[i]
			break
		}
	}
	if histSess == nil || len(histSess.Pilots) != 1 || histSess.Pilots[0].Callsign != "OneEye" || histSess.Pilots[0].Channel != 7 {
		t.Fatalf("expected historical session to preserve OneEye (R7) after global RemovePilot, got %+v", histSess)
	}
	if len(histSess.Laps) != 1 {
		t.Fatalf("expected 1 preserved lap in historical session, got %d", len(histSess.Laps))
	}

	// Global pilots are [Alpha(10), Bravo(11), Charlie(12)] (indices 0..2), so historical OneEye(9) appends at index 3!
	histFrames, err := eng.SessionTraceFrames(sessID)
	if err != nil || len(histFrames) == 0 {
		t.Fatalf("SessionTraceFrames(historical): len=%d err=%v", len(histFrames), err)
	}
	maxHistR3 := float32(-127)
	for _, fr := range histFrames {
		if fr.RSSI[3] > maxHistR3 {
			maxHistR3 = fr.RSSI[3]
		}
	}
	if maxHistR3 < -46 {
		t.Fatalf("expected historical OneEye waveform peak > -46 dBm at rssi[3] after roster replacement, got %.1f dBm", maxHistR3)
	}
}
