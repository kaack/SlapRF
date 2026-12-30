package tracestore

import (
	"math"
	"testing"

	"slaprf/internal/domain"
)

func TestFileAndMemoryStoreRoundTripAndTruncatedTailRecovery(t *testing.T) {
	dir := t.TempDir()
	fs, err := NewFileStore(dir)
	if err != nil {
		t.Fatalf("NewFileStore: %v", err)
	}
	defer fs.Close()

	ms := NewMemoryStore()
	defer ms.Close()

	for name, st := range map[string]Store{"file": fs, "memory": ms} {
		t.Run(name, func(t *testing.T) {
			sid := "session-1001"
			ts := uint64(5_000_000)
			for i := 0; i < 300; i++ {
				gateID := uint8((i % 4) + 1)
				st.Append(sid, Sample{
					GateID:        gateID,
					SeqNum:        uint32(i),
					TimestampUs:   ts,
					NoiseFloorDbm: -91.0,
					SlotIndices:   []uint8{1},
					RSSIDbm:       []float32{-91.0 + float32(i%35)*0.75},
				})
				if i == 150 {
					// Simulate a 12-second lull exceeding the 6.55s delta window.
					ts += 12_000_000
				} else {
					ts += 10_000
				}
			}
			// Append second pilot mid-session.
			st.Append(sid, Sample{
				GateID:        1,
				SeqNum:        301,
				TimestampUs:   ts,
				NoiseFloorDbm: -90.0,
				SlotIndices:   []uint8{1, 4},
				RSSIDbm:       []float32{-54.25, -67.80},
			})

			sum := st.SealSession(sid)
			if sum.SampleCount != 301 {
				t.Fatalf("expected 301 samples, got %d", sum.SampleCount)
			}
			if sum.DurationSec < 14.9 || sum.DurationSec > 15.1 {
				t.Fatalf("expected ~15.0s duration, got %.3f", sum.DurationSec)
			}

			got, err := st.ReadSession(sid)
			if err != nil {
				t.Fatalf("ReadSession: %v", err)
			}
			if len(got) != 301 {
				t.Fatalf("expected 301 decoded samples, got %d", len(got))
			}
			last := got[len(got)-1]
			if len(last.SlotIndices) != 2 || last.SlotIndices[1] != 4 {
				t.Fatalf("expected [1,4] slots on last sample, got %v", last.SlotIndices)
			}
			if math.Abs(float64(last.RSSIDbm[0] - -54.25)) > 0.06 || math.Abs(float64(last.RSSIDbm[1] - -67.80)) > 0.06 {
				t.Fatalf("unexpected quantized RSSI: %v", last.RSSIDbm)
			}

			frames := ToTelemetryFrames(got[len(got)-1:])
			if len(frames) != 1 || math.Abs(float64(frames[0].RSSI[0] - -54.25)) > 0.06 || math.Abs(float64(frames[0].RSSI[3] - -67.80)) > 0.06 {
				t.Fatalf("unexpected ToTelemetryFrames conversion: rssi[0]=%.2f rssi[3]=%.2f", frames[0].RSSI[0], frames[0].RSSI[3])
			}

			raw, err := st.ReadRawBytes(sid)
			if err != nil || len(raw) < 32 {
				t.Fatalf("ReadRawBytes failed: len=%d err=%v", len(raw), err)
			}
			// Simulate abrupt power loss mid-record by chopping the last 3 bytes.
			truncated, err := DecodeSamples(raw[:len(raw)-3])
			if err != nil {
				t.Fatalf("expected clean partial recovery on truncated tail, got err=%v", err)
			}
			if len(truncated) != 300 {
				t.Fatalf("expected 300 intact samples before truncated tail, got %d", len(truncated))
			}
		})
	}
}

func TestPilotDescriptorRecordRoundTripAndResolver(t *testing.T) {
	ms := NewMemoryStore()
	defer ms.Close()

	sid := "session-pilot-meta"
	pOneEye := PilotDescriptor{
		SlotIndex:    9,
		Band:         domain.BandRaceband,
		Channel:      7,
		FrequencyMHz: 5880,
		Callsign:     "OneEye",
	}
	pWingman := PilotDescriptor{
		SlotIndex:    12,
		Band:         domain.BandRaceband,
		Channel:      3,
		FrequencyMHz: 5732,
		Callsign:     "Wingman",
	}

	for i := 0; i < 50; i++ {
		ms.Append(sid, Sample{
			GateID:        1,
			SeqNum:        uint32(i),
			TimestampUs:   uint64(1_000_000 + i*20_000),
			NoiseFloorDbm: -91.0,
			SlotIndices:   []uint8{9, 12},
			Pilots:        []PilotDescriptor{pOneEye, pWingman},
			RSSIDbm:       []float32{-42.5, -61.0},
		})
	}
	raw, err := ms.ReadRawBytes(sid)
	if err != nil {
		t.Fatalf("ReadRawBytes: %v", err)
	}
	// Self-describing pilot metadata is written once (not repeated on every 20 ms sample).
	if len(raw) > 850 {
		t.Fatalf("expected compact .rfbin without per-sample callsign bloat, got %d bytes", len(raw))
	}

	decoded, err := ms.ReadSession(sid)
	if err != nil || len(decoded) != 50 {
		t.Fatalf("ReadSession: len=%d err=%v", len(decoded), err)
	}
	pilots := ExtractTracePilots(decoded)
	if len(pilots) != 2 || pilots[0].Callsign != "OneEye" || pilots[0].Channel != 7 || pilots[1].Callsign != "Wingman" {
		t.Fatalf("unexpected ExtractTracePilots: %+v", pilots)
	}

	frames := ToTelemetryFramesWithResolver(decoded[:1], func(_ uint8, desc *PilotDescriptor) int {
		if desc != nil && desc.Callsign == "OneEye" && desc.FrequencyMHz == 5880 {
			return 0
		}
		if desc != nil && desc.Callsign == "Wingman" && desc.FrequencyMHz == 5732 {
			return 1
		}
		return -1
	})
	if len(frames) != 1 || math.Abs(float64(frames[0].RSSI[0] - -42.5)) > 0.06 || math.Abs(float64(frames[0].RSSI[1] - -61.0)) > 0.06 {
		t.Fatalf("unexpected resolved RSSI values: rssi[0]=%.2f rssi[1]=%.2f", frames[0].RSSI[0], frames[0].RSSI[1])
	}
}

func TestEncodeDecodeHighRangeLapRFSamples(t *testing.T) {
	samples := []Sample{
		{
			GateID:        254,
			SeqNum:        1,
			TimestampUs:   1_000_000,
			NoiseFloorDbm: 300.0,
			SlotIndices:   []uint8{1, 2, 3, 4},
			RSSIDbm:       []float32{751.0, 2215.5, 875.25, 3140.0},
		},
		{
			GateID:        254,
			SeqNum:        2,
			TimestampUs:   1_020_000,
			NoiseFloorDbm: 300.0,
			SlotIndices:   []uint8{1, 2, 3, 4},
			RSSIDbm:       []float32{752.0, 2418.75, 874.0, 955.0},
		},
	}
	raw, err := EncodeSamples(samples)
	if err != nil {
		t.Fatalf("EncodeSamples: %v", err)
	}
	dec, err := DecodeSamples(raw)
	if err != nil || len(dec) != 2 {
		t.Fatalf("DecodeSamples: len=%d err=%v", len(dec), err)
	}
	if math.Abs(float64(dec[0].RSSIDbm[1]-2215.5)) > 0.26 ||
		math.Abs(float64(dec[0].RSSIDbm[3]-3140.0)) > 0.26 ||
		math.Abs(float64(dec[1].RSSIDbm[1]-2418.75)) > 0.26 {
		t.Fatalf("high-range LapRF RSSI clipped in .rfbin: got %+v and %+v", dec[0].RSSIDbm, dec[1].RSSIDbm)
	}
}

func TestDecodeSamplesWindowTailRangeAndMaxSamplesCap(t *testing.T) {
	ms := NewMemoryStore()
	defer ms.Close()

	sid := "session-multi-hour-sim"
	pilots := []PilotDescriptor{
		{SlotIndex: 1, Band: domain.BandRaceband, Channel: 1, FrequencyMHz: 5658, Callsign: "FAERRY"},
		{SlotIndex: 2, Band: domain.BandRaceband, Channel: 3, FrequencyMHz: 5732, Callsign: "MeWo"},
	}

	// 120,000 samples at 20 ms spacing = 2,400 seconds (40 minutes), with a sharp -25 dBm peak early at t=100s.
	const total = 120_000
	earlyPeakIdx := 5_000 // t = 100s
	for i := 0; i < total; i++ {
		tsUs := uint64(1_000_000 + i*20_000)
		r1 := float32(-90.0)
		if i == earlyPeakIdx {
			r1 = -25.0
		} else if i == total-50 {
			r1 = -27.5
		}
		var pMeta []PilotDescriptor
		if i == 0 {
			pMeta = pilots
		}
		ms.Append(sid, Sample{
			GateID:        uint8((i % 2) + 1),
			SeqNum:        uint32(i),
			TimestampUs:   tsUs,
			NoiseFloorDbm: -91.0,
			SlotIndices:   []uint8{1, 2},
			Pilots:        pMeta,
			RSSIDbm:       []float32{r1, -89.0},
		})
	}

	// 1. Tail query (last 60 seconds + 1s warmup) returns only ~3,050 samples while preserving header PilotDescriptors.
	tailSamples, tailPilots, err := ReadSessionWindow(ms, sid, WindowOptions{
		TailUs:     60_000_000,
		WarmupUs:   1_000_000,
		MaxSamples: 50_000,
	})
	if err != nil {
		t.Fatalf("ReadSessionWindow(tail): %v", err)
	}
	if len(tailPilots) != 2 || tailPilots[0].Callsign != "FAERRY" {
		t.Fatalf("expected header PilotDescriptors preserved on tail query, got %+v", tailPilots)
	}
	if len(tailSamples) < 2900 || len(tailSamples) > 3200 {
		t.Fatalf("expected ~3,050 tail samples, got %d", len(tailSamples))
	}

	// 2. Explicit sub-window around early t=100s peak (`[99s, 103s]`) returns full-resolution samples capturing -25 dBm.
	earlyTsUs := uint64(1_000_000 + earlyPeakIdx*20_000)
	subSamples, _, err := ReadSessionWindow(ms, sid, WindowOptions{
		MinTsUs:    earlyTsUs - 1_000_000,
		MaxTsUs:    earlyTsUs + 1_000_000,
		MaxSamples: 10_000,
	})
	if err != nil {
		t.Fatalf("ReadSessionWindow(sub-window): %v", err)
	}
	foundEarlyPeak := false
	for _, s := range subSamples {
		if len(s.RSSIDbm) > 0 && s.RSSIDbm[0] > -26.0 {
			foundEarlyPeak = true
			break
		}
	}
	if !foundEarlyPeak {
		t.Fatalf("expected -25 dBm peak preserved in sub-window query (got %d samples)", len(subSamples))
	}

	// 3. Full-range query with tight `MaxSamples: 10_000` caps total samples while preserving the early -25 dBm peak.
	cappedSamples, _, err := ReadSessionWindow(ms, sid, WindowOptions{
		MaxSamples: 10_000,
	})
	if err != nil {
		t.Fatalf("ReadSessionWindow(capped): %v", err)
	}
	if len(cappedSamples) > 11_024 {
		t.Fatalf("expected capped sample count <= 11024, got %d", len(cappedSamples))
	}
	foundCappedPeak := false
	for _, s := range cappedSamples {
		if len(s.RSSIDbm) > 0 && s.RSSIDbm[0] > -26.0 {
			foundCappedPeak = true
			break
		}
	}
	if !foundCappedPeak {
		t.Fatalf("expected peak-preserving historical decimation to retain -25 dBm early pass peak")
	}
}
