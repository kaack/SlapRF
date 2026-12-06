package gatecam

import (
	"fmt"
	"math"
	"time"
)

// GenerateSimulatedWalkthroughZIP builds a deterministic, clearly badged (`camInfo.simulated = true`)
// single-pilot GateCam verification `.zip` bundle for previewing the GateCam Inspector application.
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
		cfg:      Config{Version: "demo-sim"},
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
				ReleaseTag:         "demo-sim",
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
				{SlotIndex: 1, Callsign: "OneEye", FrequencyMHz: 5658, Color: "#d4ff3a"},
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
		rfUs     uint64
		speedMph float64
		holdMs   float64
		peakDbm  float32
		biasNs   int64
	}

	// Deterministic 11-pass solo pack (Start pass + 10 consecutive laps) spanning slow, medium, and fast gate entries.
	specs := []passSpec{
		{10_000_000, 33.0, 278.0, -45.4, -3_100_000},
		{19_420_000, 44.5, 202.0, -44.2, -3_350_000},
		{28_310_000, 51.0, 172.0, -43.5, -2_950_000},
		{36_885_000, 57.5, 148.0, -42.9, -3_450_000},
		{45_120_000, 63.0, 121.0, -42.3, -3_200_000},
		{53_090_000, 66.5, 110.0, -41.9, -2_850_000},
		{61_175_000, 64.0, 116.0, -42.1, -3_500_000},
		{69_540_000, 54.5, 158.0, -43.1, -3_150_000},
		{78_290_000, 46.0, 195.0, -44.0, -2_900_000},
		{87_480_000, 36.5, 264.0, -45.1, -3_300_000},
		{97_110_000, 31.5, 292.0, -45.8, -3_050_000},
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

		trace := synthWalkthroughRSSI(sp.rfUs, sp.peakDbm, sp.holdMs, 2500)
		wall := baseWall.Add(time.Duration(sp.rfUs) * time.Microsecond)
		rec := &PassRecord{
			PassID:            i + 1,
			CreatedAt:         wall.Format("15:04:05.000"),
			EventID:           uint64(100 + i + 1),
			GateID:            1,
			GateName:          "Start / Finish",
			SlotIndex:         1,
			Callsign:          "OneEye",
			FrequencyMHz:      5658,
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
	return srv.buildVerificationZIPAt("2026-03-15T18:02:00Z")
}

func synthWalkthroughRSSI(rfUs uint64, peakDbm float32, holdMs float64, halfMs int) []RSSISample {
	const noiseFloor = -95.0
	coreSigmaMs := math.Max(140.0, holdMs*1.15)
	skirtSigmaMs := math.Max(680.0, holdMs*3.8)
	var out []RSSISample
	for relMs := -float64(halfMs); relMs <= float64(halfMs); relMs += 20.0 {
		ts := uint64(0)
		if int64(rfUs)+int64(relMs*1000.0) > 0 {
			ts = uint64(int64(rfUs) + int64(relMs*1000.0))
		}
		zCore := relMs / coreSigmaMs
		zSkirt := relMs / skirtSigmaMs
		span := float64(peakDbm) - noiseFloor
		rise := span * (0.58*math.Exp(-0.5*zCore*zCore) + 0.42*math.Exp(-0.5*zSkirt*zSkirt))
		ripple := 0.7 * math.Sin(relMs*0.045)
		dbm := math.Min(-25.0, math.Max(noiseFloor-1.8, noiseFloor+rise+ripple))
		out = append(out, RSSISample{
			TimestampUs: ts,
			RelMs:       round2(relMs),
			RSSIDbm:     float32(round1(dbm)),
		})
	}
	return out
}
