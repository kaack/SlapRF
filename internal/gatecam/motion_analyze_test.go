package gatecam

import (
	"math"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAnalyzeMJPGBurst200FPSGlobalShutter(t *testing.T) {
	gate := DefaultGateLine() // Vertical line at x = 0.50, Left -> Right
	const (
		fps            = 200
		periodNs       = int64(1_000_000_000 / fps) // 5,000,000 ns (5.0 ms)
		exposureNs     = int64(500_000)             // 1/2000 s global shutter
		rfTsUs         = uint64(10_000_000)         // 10.000000 s
		clockOffsetUs  = int64(0)
		trueBiasMs     = 4.2 // RF timestamp is +4.20 ms after optical crossing
		trueCrossMidNs = int64(rfTsUs)*1000 - int64(trueBiasMs*1_000_000)
	)

	startNs := int64(rfTsUs)*1000 - 450_000_000
	endNs := int64(rfTsUs)*1000 + 450_000_000

	const w = 1280
	const h = 720
	speedPxPerSec := 3200.0 // Fast 1280px crossing in ~0.4 s

	var raw []CapturedMJPGFrame
	for ts := startNs; ts <= endNs; ts += periodNs {
		midNs := ts + exposureNs/2
		dtSec := float64(midNs-trueCrossMidNs) / 1e9
		droneX := float64(w)*0.50 + dtSec*speedPxPerSec
		droneY := float64(h) * 0.48
		inFrame := droneX >= 16 && droneX <= float64(w-16)
		jpg := renderSimGateScene(w, h, gate, droneX, droneY, inFrame)
		raw = append(raw, CapturedMJPGFrame{
			JPEG:                 jpg,
			SensorTimestampNs:    ts,
			ExposureTimeNs:       exposureNs,
			RollingShutterSkewNs: 0, // Global shutter
			CaptureWidth:         w,
			CaptureHeight:        h,
		})
	}

	frames, err := AnalyzeMJPGBurst(raw, LookbackRequest{
		StartSensorNs: startNs,
		EndSensorNs:   endNs,
		RFSensorNs:    int64(rfTsUs) * 1000,
		Gate:          gate,
		MotionModel:   "mog2",
		Sensitivity:   16.0,
	})
	if err != nil {
		t.Fatalf("AnalyzeMJPGBurst error: %v", err)
	}
	if len(frames) == 0 {
		t.Fatalf("expected non-empty analyzed frames")
	}

	rec := &PassRecord{
		Callsign:      "VANOVER",
		SlotIndex:     1,
		GateID:        1,
		FrequencyMHz:  5658,
		PeakRSSIDbm:   -46.5,
		RFTimestampUs: rfTsUs,
	}
	SolveLookback(rec, frames, gate, clockOffsetUs, false)

	if rec.Status != PassStatusAuto {
		t.Fatalf("expected AUTO solve status, got %s (frames=%d)", rec.Status, len(frames))
	}
	if rec.GateBiasMs == nil {
		t.Fatalf("expected non-nil GateBiasMs")
	}
	errMs := math.Abs(*rec.GateBiasMs - trueBiasMs)
	if errMs > 1.2 {
		t.Fatalf("expected sub-frame GateBiasMs near +%.2f ms, got %+.2f ms (|err|=%.2f ms)", trueBiasMs, *rec.GateBiasMs, errMs)
	}
}

func TestCamBridgeServerAndClientRoundTrip(t *testing.T) {
	sim := NewSimCameraProvider()
	bridge := NewCamBridgeServer(sim, 0)
	defer bridge.Close()

	ts := httptest.NewServer(bridge.Handler())
	defer ts.Close()

	cfg := DefaultCameraConfig()
	cfg.SourceMode = "network"
	cfg.BridgeEndpoint = strings.TrimPrefix(ts.URL, "http://")

	cli := NewBridgeCameraProvider(cfg, true)
	defer cli.Close()

	st, err := cli.Configure(cfg)
	if err != nil {
		t.Fatalf("Configure bridge client: %v", err)
	}
	if !st.Active || st.SourceMode != "network" {
		t.Fatalf("expected active network status, got %+v", st)
	}

	jpg, _, err := cli.LatestPreviewJPEG()
	if err != nil || len(jpg) < 128 {
		t.Fatalf("expected preview JPEG from bridge, err=%v len=%d", err, len(jpg))
	}

	nowNs := cli.CurrentSensorClockNs()
	frames, err := cli.ExtractAndAnalyzeBurst(LookbackRequest{
		StartSensorNs: nowNs - 300_000_000,
		EndSensorNs:   nowNs + 300_000_000,
		RFSensorNs:    nowNs,
		Gate:          DefaultGateLine(),
		MotionModel:   "mog2",
		Sensitivity:   16,
	})
	if err != nil || len(frames) == 0 {
		t.Fatalf("expected extracted burst frames from bridge, err=%v count=%d", err, len(frames))
	}
	if len(frames[0].JPEG) < 128 {
		t.Fatalf("expected binary JPEG payload inside bridge burst frame")
	}
}
