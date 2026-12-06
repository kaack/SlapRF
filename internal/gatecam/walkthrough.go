package gatecam

import (
	"fmt"
	"math"
	"time"
)

// GenerateSimulatedWalkthroughZIP builds a deterministic, clearly badged (`camInfo.simulated = true`)
// GateCam verification `.zip` bundle for the interactive `/docs/hardware/timing-accuracy/` viewer.
// It exercises the real `SolveLookback`, `RecomputeLapsAndStats`, and `SHA256SUMS` pipeline without
// claiming to be physical field hardware data.
func GenerateSimulatedWalkthroughZIP() ([]byte, error) {
	simCam := NewSimCameraProvider()
	gate := GateLine{
		P1X:               0.50,
		P1Y:               0.14,
		P2X:               0.50,
		P2Y:               0.86,
		DirSign:           1,
		BandHalfWidthNorm: 0.18,
		Locked:            true,
	}
	camCfg := DefaultCameraConfig()
	_, _ = simCam.Configure(camCfg)

	srv := &Server{
		cfg:      Config{Version: "walkthrough-sim"},
		cam:      simCam,
		gate:     gate,
		camCfg:   camCfg,
		linkCfg:  LinkConfig{SlapRFURL: "http://127.0.0.1:18090"},
		passByID: make(map[int]*PassRecord),
		stopCh:   make(chan struct{}),
	}
	srv.client = &slaprfClient{
		cam: simCam,
		cfg: srv.linkCfg,
		syncSt: SyncStatus{
			Connected:        true,
			SlapRFURL:        "http://127.0.0.1:18090",
			ClockLocked:      true,
			ClockOffsetUs:    125_000,
			MinRTTUs:         640,
			SyncErrorBoundMs: 0.32,
			Provenance: SlapRFProvenance{
				ReleaseTag:         "walkthrough-sim",
				CommitHash:         "simulated",
				TimingHardwareMode: "slaprf",
				SimulatorRunning:   true,
				TimerLabel:         "SIM-GATE-01",
				FirmwareVersion:    "sim",
				NoiseFloorDbm:      -96.0,
				EnterThresholdDbm:  -68.0,
				ExitThresholdDbm:   -74.0,
				MinCrossingSec:     0.06,
				RfSensitivityPct:   50,
			},
			Pilots: []PilotChannelInfo{
				{SlotIndex: 1, Callsign: "FAERRY", FrequencyMHz: 5658, Color: "#38bdf8"},
				{SlotIndex: 2, Callsign: "MeWo", FrequencyMHz: 5732, Color: "#f472b6"},
			},
			Gates: []GateInfo{
				{GateID: 1, Name: "Start / Finish", Role: "START_FINISH"},
			},
		},
		gateToTimer: map[uint8]uint8{1: 1},
		rssiRing:    make(map[string][]rssiPoint),
		reconnCh:    make(chan struct{}, 1),
		stopCh:      make(chan struct{}),
	}

	type passSpec struct {
		slot     int
		callsign string
		freqMHz  uint16
		rfUs     uint64
		speedMph float64
		holdMs   float64
		peakDbm  float32
		biasNs   int64
	}

	// Deterministic 12-pass (2 pilots x 6 passes = 10 paired laps) sequence spanning slow, medium, and fast passes.
	specs := []passSpec{
		{1, "FAERRY", 5658, 10_000_000, 34.0, 275.0, -45.2, -3_100_000},
		{2, "MeWo", 5732, 11_400_000, 31.5, 290.0, -46.8, -2_800_000},
		{1, "FAERRY", 5658, 19_620_000, 47.5, 190.0, -43.6, -3_400_000},
		{2, "MeWo", 5732, 21_510_000, 44.0, 205.0, -44.9, -3_200_000},
		{1, "FAERRY", 5658, 28_805_000, 56.0, 152.0, -42.8, -2_900_000},
		{2, "MeWo", 5732, 31_180_000, 51.5, 170.0, -44.1, -3_600_000},
		{1, "FAERRY", 5658, 37_740_000, 64.5, 115.0, -42.1, -3_300_000},
		{2, "MeWo", 5732, 40_590_000, 59.0, 124.0, -43.4, -2_700_000},
		{1, "FAERRY", 5658, 46_610_000, 67.0, 108.0, -41.9, -3_500_000},
		{2, "MeWo", 5732, 49_880_000, 62.5, 118.0, -43.0, -3_100_000},
		{1, "FAERRY", 5658, 55_595_000, 52.0, 165.0, -43.2, -3_000_000},
		{2, "MeWo", 5732, 59_320_000, 36.5, 262.0, -45.5, -3_300_000},
	}

	const clockOffsetUs = int64(125_000)
	const halfMs = 450
	baseWall := time.Date(2026, 3, 15, 18, 0, 0, 0, time.UTC)

	for i, sp := range specs {
		simCam.SetSimulatedOpticalOffsetNs(sp.biasNs)
		targetSensorNs := (int64(sp.rfUs) - clockOffsetUs) * 1000
		frames, err := simCam.ExtractAndAnalyzeBurst(LookbackRequest{
			StartSensorNs: targetSensorNs - int64(halfMs)*1_000_000,
			EndSensorNs:   targetSensorNs + int64(halfMs)*1_000_000,
			Gate:          gate,
			MotionModel:   camCfg.MotionModel,
			Sensitivity:   camCfg.Sensitivity,
		})
		if err != nil {
			return nil, fmt.Errorf("simulate burst #%d: %w", i+1, err)
		}

		trace := synthWalkthroughRSSI(sp.rfUs, sp.peakDbm, sp.holdMs, halfMs)
		wall := baseWall.Add(time.Duration(sp.rfUs) * time.Microsecond)
		rec := &PassRecord{
			PassID:            i + 1,
			CreatedAt:         wall.Format("15:04:05.000"),
			EventID:           uint64(100 + i + 1),
			GateID:            1,
			GateName:          "Start / Finish",
			SlotIndex:         sp.slot,
			Callsign:          sp.callsign,
			FrequencyMHz:      sp.freqMHz,
			PeakRSSIDbm:       sp.peakDbm,
			HoldMs:            sp.holdMs,
			EstimatedSpeedMph: sp.speedMph,
			RFTimestampUs:     sp.rfUs,
			MotionModel:       camCfg.MotionModel,
			RSSITrace:         trace,
		}
		SolveLookback(rec, frames, gate, clockOffsetUs, true)
		srv.passes = append(srv.passes, rec)
		srv.passByID[rec.PassID] = rec
		srv.nextPassID = rec.PassID
	}

	srv.stats = RecomputeLapsAndStats(srv.passes)
	return srv.buildVerificationZIPAt("2026-03-15T18:01:00Z")
}

func synthWalkthroughRSSI(rfUs uint64, peakDbm float32, holdMs float64, halfMs int) []RSSISample {
	const noiseFloor = -96.0
	sigmaMs := math.Max(42.0, holdMs*0.44)
	var out []RSSISample
	for relMs := -float64(halfMs); relMs <= float64(halfMs); relMs += 20.0 {
		ts := uint64(int64(rfUs) + int64(relMs*1000.0))
		z := relMs / sigmaMs
		rise := (float64(peakDbm) - noiseFloor) * math.Exp(-0.5*z*z)
		ripple := 0.8 * math.Sin(relMs*0.09)
		dbm := math.Min(-25.0, math.Max(noiseFloor-2.0, noiseFloor+rise+ripple))
		out = append(out, RSSISample{
			TimestampUs: ts,
			RelMs:       round2(relMs),
			RSSIDbm:     float32(round1(dbm)),
		})
	}
	return out
}
