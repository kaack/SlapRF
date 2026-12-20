package dsp

import (
	"math"
	"testing"
)

// simulatePass feeds a straight-line gate pass at speedMps and returns every confirmed crossing.
// Gates are ~90 m apart on a real track, so the signal never drops to the noise floor between them.
func simulatePass(t *testing.T, speedMps float64, maxDistM float64) []*CrossingCandidate {
	t.Helper()
	det := NewChannelDetector(1, 1)
	const frameUs = 20_000
	var out []*CrossingCandidate
	ts := uint64(1_000_000)
	for x := -maxDistM; x <= maxDistM; x += speedMps * frameUs / 1e6 {
		d := math.Sqrt(x*x + 1.25*1.25)
		rssi := float32(-24.5 - 23.5*math.Log10(d))
		if c := det.ProcessSample(rssi, ts, -58, -68, 1_400_000); c != nil {
			out = append(out, c)
		}
		ts += frameUs
	}
	return out
}

func TestSlowPassBetweenCloseGatesIsDetected(t *testing.T) {
	// 18 m/s (~40 mph) technical section, next gate 45 m away: signal bottoms out around -63 dBm,
	// never reaching the -68 dBm absolute exit threshold.
	crossings := simulatePass(t, 18, 45)
	if len(crossings) != 1 {
		t.Fatalf("expected exactly 1 crossing, got %d", len(crossings))
	}
}

// With only a short debounce (the engine's setting — cool-down is a separate timing rule),
// the tail of a single pass must not re-trigger the detector while the signal is still strong.
func TestSinglePassYieldsOneCandidateWithShortDebounce(t *testing.T) {
	for _, speed := range []float64{15, 25, 35} {
		det := NewChannelDetector(1, 1)
		const frameUs = 20_000
		count := 0
		ts := uint64(1_000_000)
		for x := -60.0; x <= 60; x += speed * frameUs / 1e6 {
			d := math.Sqrt(x*x + 1.25*1.25)
			rssi := float32(-24.5 - 23.5*math.Log10(d))
			if det.ProcessSample(rssi, ts, -58, -68, 300_000) != nil {
				count++
			}
			ts += frameUs
		}
		if count != 1 {
			t.Errorf("%.0f m/s: expected 1 candidate, got %d", speed, count)
		}
	}
}

func TestCrossingTimestampIsNearClosestApproach(t *testing.T) {
	crossings := simulatePass(t, 30, 60)
	if len(crossings) != 1 {
		t.Fatalf("expected exactly 1 crossing, got %d", len(crossings))
	}
	// Closest approach happens 60 m / 30 m/s = 2.0 s after the first sample (t0 = 1.0 s).
	const expectedUs = 3_000_000
	errMs := math.Abs(float64(crossings[0].TimestampUs)-expectedUs) / 1000
	if errMs > 15 {
		t.Fatalf("crossing timestamp off by %.2f ms (want <= 15 ms with zero-phase plateau refinement)", errMs)
	}
}

func TestZeroLagAcrossSpeedsAt100Hz(t *testing.T) {
	for _, speedMps := range []float64{12, 22, 32, 42} {
		det := NewChannelDetector(1, 1)
		const frameUs = 10_000 // 100 Hz hardware sweep rate
		const centerUs = 6_000_000
		var got *CrossingCandidate
		for ts := uint64(1_000_000); ts <= 11_000_000; ts += frameUs {
			dtSec := (float64(ts) - centerUs) / 1e6
			x := speedMps * dtSec
			d := math.Sqrt(x*x + 1.25*1.25)
			rssi := float32(-24.5 - 23.5*math.Log10(d))
			if c := det.ProcessSample(rssi, ts, -58, -68, 1_000_000); c != nil {
				got = c
			}
		}
		if got == nil {
			t.Fatalf("%.0f m/s: expected crossing", speedMps)
		}
		errMs := math.Abs(float64(got.TimestampUs)-centerUs) / 1000.0
		if errMs > 8.0 {
			t.Errorf("%.0f m/s: crossing timestamp error %.2f ms exceeds 8 ms zero-phase budget", speedMps, errMs)
		}
	}
}

func TestMedianPreFilterRejectsSingleSweepSpikesAndSmoothsJitter(t *testing.T) {
	det := NewChannelDetector(1, 1)
	const frameUs = 10_000 // 100 Hz
	ts := uint64(1_000_000)

	// Feed 200 samples of stationary VTX at -75 dBm with ±1.5 dB alternating RF noise plus
	// isolated single-sweep +35 dB interference spikes (to -40 dBm, well above -58 enter).
	for i := 0; i < 200; i++ {
		raw := float32(-75.0)
		if i%2 == 0 {
			raw += 1.5
		} else {
			raw -= 1.5
		}
		if i == 60 || i == 130 {
			raw = -40.0 // Single-sweep spike
		}
		if c := det.ProcessSample(raw, ts, -58, -68, 500_000); c != nil {
			t.Fatalf("unexpected false crossing on single-sweep spike at sample %d", i)
		}
		if i >= 20 {
			if diff := math.Abs(float64(det.SmoothedRSSI() - (-75.0))); diff > 0.6 {
				t.Fatalf("sample %d: smoothed RSSI %.2f dBm drifted %.2f dB from -75 dBm mean", i, det.SmoothedRSSI(), diff)
			}
		}
		ts += frameUs
	}
}

func TestPlateauCentroidCentersFlatTopAndDipoleNullPass(t *testing.T) {
	det := NewChannelDetector(1, 1)
	const frameUs = 10_000 // 100 Hz
	const centerUs = 3_000_000
	var got *CrossingCandidate

	// Simulate a close gate fly-through centered at t = 3.000 s whose peak is saturated/flat
	// across ±80 ms with a slight +0.8 dB multipath bump on the late shoulder (+70 ms) and a
	// -1.0 dB overhead antenna null at t = 3.000 s. Single-sample argmax would snap +70 ms late;
	// plateau centroid must stay centered near 3.000 s.
	for ts := uint64(2_000_000); ts <= 4_000_000; ts += frameUs {
		dtMs := (float64(ts) - centerUs) / 1000.0
		rssi := -26.0 - 0.00035*dtMs*dtMs
		if rssi > -28.0 {
			rssi = -28.0 // Saturated flat top across ~±75 ms
			if math.Abs(dtMs) < 20 {
				rssi -= 1.0 // Overhead dipole null right at gate plane
			}
			if math.Abs(dtMs-65) < 15 {
				rssi += 0.8 // Multipath ripple on trailing shoulder
			}
		}
		if rssi < -90 {
			rssi = -90
		}
		if c := det.ProcessSample(float32(rssi), ts, -55, -68, 500_000); c != nil {
			got = c
		}
	}
	if got == nil {
		t.Fatalf("expected crossing candidate")
	}
	errMs := math.Abs(float64(got.TimestampUs)-centerUs) / 1000.0
	if errMs > 18.0 {
		t.Fatalf("expected plateau centroid near center (err <= 18 ms), got err=%.1f ms", errMs)
	}
}

func TestDualEntryExitHysteresisRejectsMidPassDip(t *testing.T) {
	det := NewChannelDetector(1, 1)
	const frameUs = 20_000
	ts := uint64(1_000_000)

	// Signal enters at -55 dBm, hits -30 dBm, dips to -48 dBm (antenna null, still > -55 enter & > -66 exit),
	// rises to the true -26 dBm peak, then falls below the -66 dBm exit threshold.
	profile := []float32{
		-80, -76, -70, -62, -54, -46, -38, -31, -30, -35, -42, -48, -46, -36, -28, -26, -26, -26, -31, -40, -50, -60, -68, -74, -80, -80, -80, -80, -80, -80, -80, -80,
	}
	var out []*CrossingCandidate
	for _, rssi := range profile {
		if c := det.ProcessSample(rssi, ts, -55, -66, 300_000); c != nil {
			out = append(out, c)
		}
		ts += frameUs
	}
	if len(out) != 1 {
		t.Fatalf("expected 1 crossing across mid-pass dip, got %d", len(out))
	}
	if out[0].PeakRSSIDbm < -29 {
		t.Fatalf("expected peak near true -26 dBm smoothed maximum, got %.1f dBm", out[0].PeakRSSIDbm)
	}
}

func TestMultipathNotchPassProducesSmoothSingleCrossing(t *testing.T) {
	det := NewChannelDetector(1, 1)
	const frameUs = 10_000 // 100 Hz
	var got []*CrossingCandidate
	var minNearPeak float32 = 0

	// Simulate an indoor pass centered at t = 4.0 s (-75 dBm valley -> -53 dBm peak -> -75 dBm valley)
	// with repeated 70 ms -13 dB destructive Rayleigh multipath dropouts right across the crest.
	for ts := uint64(1_000_000); ts <= 7_000_000; ts += frameUs {
		dtSec := (float64(ts) - 4_000_000.0) / 1e6
		env := -75.0 + 22.0*math.Exp(-0.5*(dtSec/0.65)*(dtSec/0.65))
		// Inject 70 ms deep multipath dropouts at -220 ms, -40 ms, and +160 ms around peak
		if (dtSec >= -0.25 && dtSec <= -0.18) || (dtSec >= -0.07 && dtSec <= 0.00) || (dtSec >= 0.13 && dtSec <= 0.20) {
			env -= 13.0
		}
		if c := det.ProcessSample(float32(env), ts, -63, -70, 500_000); c != nil {
			got = append(got, c)
		}
		if math.Abs(dtSec) <= 0.25 {
			if minNearPeak == 0 || det.SmoothedRSSI() < minNearPeak {
				minNearPeak = det.SmoothedRSSI()
			}
		}
	}
	if len(got) != 1 {
		t.Fatalf("expected 1 clean crossing despite multipath dropouts, got %d", len(got))
	}
	if minNearPeak < -61.0 {
		t.Fatalf("expected 2-pole trimmed-mean envelope to bridge 70 ms multipath dropouts (>= -61 dBm), got %.1f dBm", minNearPeak)
	}
}

func TestBriefExitNadirAndRejectedSpikeNeverSwallowFollowingPass(t *testing.T) {
	// Regression for live flight telemetry (enter = -67 dBm, exit = -73 dBm):
	// A 50 ms -66.5 dBm pre-blip dips to -73.0 dBm for a single 20 ms sample, then the signal
	// immediately climbs through a -65.5 dBm shoulder / -69.5 dBm notch into a real -52.5 dBm pass.
	// Previously, setting awaitingRearm = true even when s <= effectiveExit required s <= -73.0 dBm
	// a second time and swallowed the entire -52.5 dBm pass!
	det := NewChannelDetector(1, 7)
	const frameUs = 20_000 // 50 Hz BLE Hub
	ts := uint64(10_000_000)

	feed := func(rssi float32, count int) []*CrossingCandidate {
		var out []*CrossingCandidate
		for i := 0; i < count; i++ {
			if c := det.ProcessSample(rssi, ts, -67, -73, 300_000); c != nil {
				out = append(out, c)
			}
			ts += frameUs
		}
		return out
	}

	// Settle at -78 dBm, then create a brief -66 dBm blip that dips to -74 dBm just long enough to exit
	// at s <= -73 dBm on a single sample before rebounding above -73 dBm.
	_ = feed(-78, 15)
	var blipOut []*CrossingCandidate
	blipProfile := []float32{
		-70, -64.5, -64.5, -64.5, -64.5, -65.0, -71, -77, -77, -77, -77, -77, -77, -77, -77,
	}
	for _, rssi := range blipProfile {
		c := det.ProcessSample(rssi, ts, -67, -73, 300_000)
		ts += frameUs
		if c != nil {
			blipOut = append(blipOut, c)
			// Simulate engine rejecting this short blip as FilterSpike and rolling back lockout:
			det.RollbackRejectedSpike()
			break
		}
	}
	if len(blipOut) != 1 {
		t.Fatalf("expected 1 short blip candidate before the real pass, got %d", len(blipOut))
	}

	// Immediately rebound above -73 dBm (-71 -> -65.5 shoulder -> -69.5 notch, never touching <= -70 dBm!)
	// and climb into the real -52.5 dBm gate pass over 2.8 seconds, then exit to -79 dBm.
	var realPass []*CrossingCandidate
	approachAndPass := []struct {
		rssi  float32
		steps int
	}{
		{-71.0, 5},  // rebounds right above -73 dBm exit
		{-65.5, 12}, // pre-shoulder
		{-69.5, 12}, // notch stays 0.5 dB above (enter - 3 dB = -70.0 dBm)!
		{-61.0, 20}, // rising flank
		{-52.5, 25}, // obvious -52.5 dBm gate pass apex
		{-60.0, 15}, // falling flank
		{-79.0, 25}, // clean exit to -79 dBm
	}
	for _, seg := range approachAndPass {
		realPass = append(realPass, feed(seg.rssi, seg.steps)...)
	}

	if len(realPass) != 1 {
		t.Fatalf("expected real -52.5 dBm pass to be detected cleanly, got %d candidates", len(realPass))
	}
	if realPass[0].PeakRSSIDbm < -54.0 {
		t.Fatalf("expected real pass peak near -52.5 dBm, got %.1f dBm", realPass[0].PeakRSSIDbm)
	}
}

func TestCompactTrackNearBaselineConfirmsPostPeakWithoutWaitingForExit(t *testing.T) {
	det := NewChannelDetector(1, 0)
	const frameUs = 20_000 // 50 Hz BLE Hub rate
	ts := uint64(1_000_000)

	feedVal := func(rssi float32) (*CrossingCandidate, uint64) {
		sampleTs := ts
		c := det.ProcessSample(rssi, sampleTs, -70, -76, 1_500_000)
		ts += frameUs
		return c, sampleTs
	}

	// Settle ambient floor at -82 dBm.
	for i := 0; i < 20; i++ {
		_, _ = feedVal(-82.0)
	}

	runCompactPass := func(peakDbm float32) (cand *CrossingCandidate, emitDelayUs uint64, truePeakTs uint64, extras int) {
		// 300 ms approach climb (-78 -> peakDbm), 80 ms crest, 260 ms descent to -68.5 dBm,
		// then 2.2 seconds cruising near the track at -68.5 dBm (7.5 dB ABOVE -76 dBm exit!).
		for i := 0; i < 15; i++ {
			frac := float32(i+1) / 15.0
			v := -78.0 + frac*(peakDbm - -78.0)
			if c, sampleTs := feedVal(v); c != nil && cand == nil {
				cand = c
				emitDelayUs = sampleTs
			}
		}
		crestStart := ts
		for i := 0; i < 4; i++ {
			if c, sampleTs := feedVal(peakDbm); c != nil {
				if cand == nil {
					cand = c
					emitDelayUs = sampleTs
				} else {
					extras++
				}
			}
		}
		crestEnd := ts - frameUs
		truePeakTs = crestStart + (crestEnd-crestStart)/2

		// 13 samples (260 ms) descending from peakDbm to -68.5 dBm.
		for i := 0; i < 13; i++ {
			frac := float32(i+1) / 13.0
			v := peakDbm + frac*(-68.5-peakDbm)
			if c, sampleTs := feedVal(v); c != nil {
				if cand == nil {
					cand = c
					emitDelayUs = sampleTs - truePeakTs
				} else {
					extras++
				}
			}
		}

		// 110 samples (2.2 seconds) staying at -68.5 dBm above exitThreshold (-76 dBm).
		for i := 0; i < 110; i++ {
			if c, sampleTs := feedVal(-68.5); c != nil {
				if cand == nil {
					cand = c
					emitDelayUs = sampleTs - truePeakTs
				} else {
					extras++
				}
			}
		}

		// Far side of track drops to -81 dBm for 1.0 s before next lap.
		for i := 0; i < 50; i++ {
			if c, sampleTs := feedVal(-81.0); c != nil {
				if cand == nil {
					cand = c
					emitDelayUs = sampleTs - truePeakTs
				} else {
					extras++
				}
			}
		}
		return cand, emitDelayUs, truePeakTs, extras
	}

	c1, delay1Us, peak1Ts, extras1 := runCompactPass(-53.0)
	if c1 == nil {
		t.Fatalf("expected Pass 1 (-53.0 dBm) to emit a crossing candidate")
	}
	if extras1 != 0 {
		t.Fatalf("expected zero duplicate crossings on 2.2 s near-track tail, got %d", extras1)
	}
	if delay1Us > 420_000 {
		t.Fatalf("expected Pass 1 to confirm in real time (<= 420 ms post-peak), got %.1f ms", float64(delay1Us)/1000.0)
	}
	diff1Ms := float64(int64(c1.TimestampUs)-int64(peak1Ts)) / 1000.0
	if diff1Ms < -45.0 || diff1Ms > 45.0 {
		t.Fatalf("expected Pass 1 refined peak timestamp within +-45 ms of crest, got %+.1f ms", diff1Ms)
	}

	// Pass 2 on a wider line (-58.5 dBm, 5.5 dB below Pass 1) should also confirm in real time.
	c2, delay2Us, peak2Ts, extras2 := runCompactPass(-58.5)
	if c2 == nil {
		t.Fatalf("expected Pass 2 (-58.5 dBm) to emit a crossing candidate")
	}
	if extras2 != 0 {
		t.Fatalf("expected zero duplicate crossings on Pass 2 tail, got %d", extras2)
	}
	if delay2Us > 420_000 {
		t.Fatalf("expected Pass 2 (-58.5 dBm) to confirm in real time (<= 420 ms post-peak), got %.1f ms", float64(delay2Us)/1000.0)
	}
	diff2Ms := float64(int64(c2.TimestampUs)-int64(peak2Ts)) / 1000.0
	if diff2Ms < -45.0 || diff2Ms > 45.0 {
		t.Fatalf("expected Pass 2 refined peak timestamp within +-45 ms of crest, got %+.1f ms", diff2Ms)
	}
}

func TestIndoorTinyWhoopConfirmsOnPeakTurnoverWithoutWaitingForExit(t *testing.T) {
	// Models an indoor 25 mW TinyWhoop pass (enter = -58 dBm, exit = -68 dBm, 50 Hz BLE Hub):
	// Peak reaches -55.5 dBm (+2.5 dB above enter), dips to -62.0 dBm after passing the gate, and
	// then experiences a -55.0 dBm room reflection +500 ms later while staying above -68 dBm exit
	// for 1.6 seconds. Post-peak turnover must confirm in <= 340 ms and lock t_RF to the real gate
	// pass instead of waiting 1.6 s or snapping +500 ms late onto the wall reflection.
	det := NewChannelDetector(1, 9)
	const frameUs = 20_000
	ts := uint64(2_000_000)

	feed := func(rssi float32) (*CrossingCandidate, uint64) {
		cur := ts
		c := det.ProcessSample(rssi, cur, -58, -68, 1_500_000)
		ts += frameUs
		return c, cur
	}

	for i := 0; i < 20; i++ {
		_, _ = feed(-76.0)
	}
	// 240 ms approach (-72 -> -55.5 dBm)
	for i := 0; i < 12; i++ {
		frac := float32(i+1) / 12.0
		_, _ = feed(-72.0 + frac*(-55.5 - -72.0))
	}
	truePeakUs := ts + frameUs
	for i := 0; i < 3; i++ {
		_, _ = feed(-55.5)
	}

	var cand *CrossingCandidate
	var confirmDelayUs uint64
	var extras int
	// 240 ms initial departure past gate (-55.5 -> -62.5 dBm, still 5.5 dB above -68 dBm exit)
	for i := 0; i < 12; i++ {
		frac := float32(i+1) / 12.0
		if c, cur := feed(-55.5 + frac*(-62.5 - -55.5)); c != nil {
			if cand == nil {
				cand = c
				confirmDelayUs = cur - truePeakUs
			} else {
				extras++
			}
		}
	}
	// +500 ms post-gate room reflection (-55.0 dBm) followed by 1.2 s lingering at -63 dBm before dropping to -75 dBm
	for i := 0; i < 12; i++ {
		if c, cur := feed(-55.0); c != nil {
			if cand == nil {
				cand = c
				confirmDelayUs = cur - truePeakUs
			} else {
				extras++
			}
		}
	}
	for i := 0; i < 60; i++ {
		if c, _ := feed(-63.0); c != nil && cand != nil {
			extras++
		}
	}
	for i := 0; i < 25; i++ {
		if c, _ := feed(-75.0); c != nil && cand != nil {
			extras++
		}
	}

	if cand == nil {
		t.Fatalf("expected indoor TinyWhoop pass to confirm")
	}
	if extras != 0 {
		t.Fatalf("expected 0 duplicate crossings across room reflection & tail, got %d", extras)
	}
	if confirmDelayUs > 360_000 {
		t.Fatalf("expected post-peak confirmation <= 360 ms (without waiting for -68 dBm exit), got %.1f ms", float64(confirmDelayUs)/1000.0)
	}
	errMs := math.Abs(float64(int64(cand.TimestampUs)-int64(truePeakUs))) / 1000.0
	if errMs > 45.0 {
		t.Fatalf("expected crossing timestamp locked to gate peak (err <= 45 ms), got %.1f ms", errMs)
	}
}

func TestVTXPowerOnFromThermalNoiseAbsorbedAndSubsequentTakeoffArmsLap(t *testing.T) {
	// Reproduces live Run #4 BLE TinyWhoop session (enter = -61.6 dBm, exit = -71.3 dBm):
	// 1. Channel sits in thermal noise (-93 dBm), then pilot plugs in battery: RSSI jumps to
	//    -55.2 dBm in hand and settles on the launch pad at -65.5 dBm (above -71.3 dBm exit).
	//    Must absorb the VTX power-on with 0 false crossings.
	// 2. Pilot takes off 6 seconds later and flies through the gate (-65.5 -> -52.5 -> -64.5 dBm),
	//    followed by a tight indoor lap whose far turn only dips to -61.0 dBm (0.6 dB above enter)
	//    before the next -51.5 dBm pass. Both real passes must confirm cleanly.
	det := NewChannelDetector(1, 9)
	const frameUs = 20_000
	ts := uint64(5_000_000)

	feed := func(rssi float32, n int) []*CrossingCandidate {
		var out []*CrossingCandidate
		for i := 0; i < n; i++ {
			if c := det.ProcessSample(rssi, ts, -61.6, -71.3, 1_500_000); c != nil {
				out = append(out, c)
			}
			ts += frameUs
		}
		return out
	}

	// 1. Cold thermal noise (-93 dBm) + 400 ms BLE squelch gap + VTX battery plug-in (-55.2 dBm -> -65.5 dBm bench plateau)
	if got := feed(-93.0, 25); len(got) != 0 {
		t.Fatalf("unexpected crossing in thermal noise: %d", len(got))
	}
	ts += 400_000 // BLE squelch wakeup gap
	var plugInOut []*CrossingCandidate
	plugInOut = append(plugInOut, feed(-55.2, 8)...)  // 160 ms in hand during plug-in
	plugInOut = append(plugInOut, feed(-65.5, 250)...) // 5.0 s sitting powered on launch pad (> -71.3 exit)
	if len(plugInOut) != 0 {
		t.Fatalf("expected 0 false crossings on VTX battery plug-in from thermal noise, got %d", len(plugInOut))
	}

	// 2. Real Pass #1 (Start Pass): approach -65.5 -> -52.5 dBm, depart to -64.5 dBm
	var pass1 []*CrossingCandidate
	for i := 0; i < 12; i++ {
		v := -65.5 + (float32(i+1)/12.0)*(-52.5 - -65.5)
		pass1 = append(pass1, feed(v, 1)...)
	}
	pass1 = append(pass1, feed(-52.5, 4)...)
	for i := 0; i < 12; i++ {
		v := -52.5 + (float32(i+1)/12.0)*(-64.5 - -52.5)
		pass1 = append(pass1, feed(v, 1)...)
	}
	pass1 = append(pass1, feed(-64.5, 60)...)
	if len(pass1) != 1 {
		t.Fatalf("expected real takeoff Pass #1 to confirm after bench VTX warm-up, got %d", len(pass1))
	}

	// 3. Real Pass #2 on a tight indoor course where far-side RSSI only dips to -61.0 dBm (>= -61.6 enter!)
	var pass2 []*CrossingCandidate
	pass2 = append(pass2, feed(-61.0, 90)...) // 1.8 s across tight room at -61.0 dBm
	for i := 0; i < 12; i++ {
		v := -61.0 + (float32(i+1)/12.0)*(-51.5 - -61.0)
		pass2 = append(pass2, feed(v, 1)...)
	}
	pass2 = append(pass2, feed(-51.5, 4)...)
	for i := 0; i < 12; i++ {
		v := -51.5 + (float32(i+1)/12.0)*(-63.5 - -51.5)
		pass2 = append(pass2, feed(v, 1)...)
	}
	pass2 = append(pass2, feed(-63.5, 40)...)
	if len(pass2) != 1 {
		t.Fatalf("expected tight-room Pass #2 (valley -61.0 dBm) to re-arm and confirm, got %d", len(pass2))
	}
}

func TestIndoorDipoleTwinShoulderAlternationMinimizesLapJitter(t *testing.T) {
	// Models back-to-back indoor 100 Hz Tiny Whoop passes over a gate where the vertical whip
	// antenna creates a ~240 ms twin-shoulder crest (approach lobe at -90 ms, -3.2 dB overhead
	// dipole dip at 0 ms, departure lobe at +90 ms). Even when multipath tilts Shoulder #1 vs
	// Shoulder #2 by ±1.8 dB on consecutive laps, symmetric crest framing + -5 dB FWHM blending
	// must keep lap-to-lap timestamp jitter tight instead of flipping 180 ms across lobes.
	det := NewChannelDetector(1, 2)
	const frameUs = 10_000
	ts := uint64(1_000_000)

	var crossings []uint64
	centers := []uint64{3_000_000, 14_000_000, 25_000_000}
	tilts := []float64{-1.8, +1.8, -1.8} // Alternate louder shoulder across consecutive 11.000 s laps

	for ; ts <= 28_000_000; ts += frameUs {
		rssi := -74.0
		for k, cUs := range centers {
			dtMs := (float64(ts) - float64(cUs)) / 1000.0
			if math.Abs(dtMs) <= 900 {
				env := -74.0 + 27.5*math.Exp(-0.5*(dtMs/175.0)*(dtMs/175.0))
				dip := -3.2 * math.Exp(-0.5*(dtMs/38.0)*(dtMs/38.0))
				tilt := 0.5 * tilts[k] * math.Tanh(dtMs/75.0)
				if v := env + dip + tilt; v > rssi {
					rssi = v
				}
			}
		}
		if c := det.ProcessSample(float32(rssi), ts, -58, -68, 1_500_000); c != nil {
			crossings = append(crossings, c.TimestampUs)
		}
	}

	if len(crossings) != 3 {
		t.Fatalf("expected 3 crossings, got %d", len(crossings))
	}
	for i, gotUs := range crossings {
		errMs := math.Abs(float64(int64(gotUs)-int64(centers[i]))) / 1000.0
		if errMs > 32.0 {
			t.Fatalf("pass %d: crossing timestamp off center by %.1f ms (want <= 32 ms despite 1.8 dB shoulder tilt)", i+1, errMs)
		}
	}
	for i := 1; i < len(crossings); i++ {
		lapErrMs := math.Abs(float64(int64(crossings[i]-crossings[i-1])-11_000_000)) / 1000.0
		if lapErrMs > 50.0 {
			t.Fatalf("lap %d: twin-shoulder alternation caused %.1f ms lap error (want <= 50 ms)", i, lapErrMs)
		}
	}
}

func TestShallowPassWithMidPassMultipathNotchLocksToLineOfSightApex(t *testing.T) {
	// Regression for live Pair 9 (session-832078-1, 25% RF sensitivity, enter = -58 dBm, exit = -68 dBm):
	// An approach ripple at -220 ms reaches -53.5 dBm, dips into a -62 dBm Rayleigh multipath notch at
	// -110 ms while smoothedRSSI is still -57.2 dBm (above -58 dBm enter!), and then hits the true
	// -51.0 dBm line-of-sight gate apex at t = 4.000 s interspersed with fast Rayleigh fades.
	// The detector must not exit early inside the -110 ms notch and must lock to the true 4.000 s LOS apex.
	det := NewChannelDetector(1, 2)
	const frameUs = 10_000
	const trueApexUs = 4_000_000
	var got []*CrossingCandidate

	for ts := uint64(2_000_000); ts <= 6_000_000; ts += frameUs {
		dtMs := (float64(ts) - float64(trueApexUs)) / 1000.0
		rssi := -72.0
		// Approach shoulder around -220 ms (-54.0 dBm)
		lobe1 := -72.0 + 18.0*math.Exp(-0.5*((dtMs+220.0)/65.0)*((dtMs+220.0)/65.0))
		// True gate LOS apex around 0 ms (-51.0 dBm) with fast 20 ms Rayleigh destructive fades
		lobe2 := -72.0 + 21.0*math.Exp(-0.5*(dtMs/75.0)*(dtMs/75.0))
		if math.Abs(dtMs) <= 80 && (int((ts/frameUs)%3) == 1) {
			lobe2 -= 8.5 // Destructive Rayleigh multipath dip every 3rd sample near apex
		}
		if lobe1 > rssi {
			rssi = lobe1
		}
		if lobe2 > rssi {
			rssi = lobe2
		}
		// Deep -62 dBm multipath notch at -110 ms between approach ripple and true apex
		if math.Abs(dtMs+110.0) <= 30.0 {
			rssi = -62.0
		}
		if c := det.ProcessSample(float32(rssi), ts, -58, -68, 1_000_000); c != nil {
			got = append(got, c)
		}
	}

	if len(got) != 1 {
		t.Fatalf("expected 1 unified crossing across mid-pass notch, got %d", len(got))
	}
	errMs := math.Abs(float64(int64(got[0].TimestampUs)-int64(trueApexUs))) / 1000.0
	if errMs > 35.0 {
		t.Fatalf("expected crossing locked to 4.000s LOS apex (<= 35 ms), got %+.1f ms", float64(int64(got[0].TimestampUs)-int64(trueApexUs))/1000.0)
	}
}

func TestLowSensitivityIndoorWhoopSlowPassConfirmsCleanly(t *testing.T) {
	// Regression for live 0% RF sensitivity Indoor Whoop flight (enter = -83.1 dBm, exit = -86.0 dBm,
	// attenuated noise floor = -88.8 dBm):
	// Between laps RSSI drops to -88.8 dBm (below the old hardcoded -86.5 dBm cold threshold), and a
	// slower 2.0 s cornering pass peaks at -73.8 dBm (+9.3 dB above enter) with a secondary -77 dBm
	// departure shoulder before dropping below -86.0 dBm exit at +2.0 s. Neither Pass #1 nor Pass #2
	// may be swallowed by the 1.1 s stationary bench VTX power-on filter.
	det := NewChannelDetector(1, 4)
	const frameUs = 10_000
	ts := uint64(10_000_000)

	runSlowWhoopPass := func() []*CrossingCandidate {
		var out []*CrossingCandidate
		// 3.0 s far-side track baseline at -88.8 dBm
		for i := 0; i < 300; i++ {
			if c := det.ProcessSample(-88.8, ts, -83.1, -86.0, 1_500_000); c != nil {
				out = append(out, c)
			}
			ts += frameUs
		}
		// 2.4 s smooth asymmetric pass: rises -88.8 -> -73.8 dBm over 450 ms, holds a -77 dBm
		// departure shoulder around +850 ms, and crosses -86.0 dBm exit around +2.01 s.
		for i := 0; i < 240; i++ {
			tSec := float64(i) * 0.01
			mainLobe := 15.0 * math.Exp(-0.5*((tSec-0.45)/0.28)*((tSec-0.45)/0.28))
			shoulder := 11.8 * math.Exp(-0.5*((tSec-1.05)/0.45)*((tSec-1.05)/0.45))
			gain := mainLobe
			if shoulder > gain {
				gain = shoulder
			}
			rssi := float32(-88.8 + gain)
			if c := det.ProcessSample(rssi, ts, -83.1, -86.0, 1_500_000); c != nil {
				out = append(out, c)
			}
			ts += frameUs
		}
		for i := 0; i < 100; i++ {
			if c := det.ProcessSample(-88.8, ts, -83.1, -86.0, 1_500_000); c != nil {
				out = append(out, c)
			}
			ts += frameUs
		}
		return out
	}

	p1 := runSlowWhoopPass()
	if len(p1) != 1 {
		t.Fatalf("Pass #1 (from cold -88.8 dBm floor): expected 1 crossing, got %d", len(p1))
	}
	p2 := runSlowWhoopPass()
	if len(p2) != 1 {
		t.Fatalf("Pass #2 (after -88.8 dBm far-side valley): expected 1 crossing, got %d", len(p2))
	}
}

func TestLowSensitivityShallowPassConfirmsPromptlyDespiteReflectionShelfAndPriorGain(t *testing.T) {
	// Reproduces live CROSS 1051 (session-72868-1, 0% RF sensitivity, enter = -83.8 dBm, exit = -86.9 dBm):
	// 1. Detector previously confirmed a -52 dBm pass at higher RF gain (setting typicalPeakRSSI ~ -52 dBm).
	// 2. User drops RF sensitivity to 0% (enter = -83.8 dBm, exit = -86.9 dBm, floor = -88.6 dBm).
	// 3. A shallow cornering pass peaks at -81.5 dBm (+2.3 dB above enter) and then lingers for 1.8 s on
	//    a -84.1 dBm room-reflection shelf (between enter and exit) before finally decaying below -86.9 dBm.
	// Must confirm within <= 380 ms of the true gate apex (not 2.17 s later!) with 0 duplicate crossings.
	det := NewChannelDetector(1, 4)
	const frameUs = 10_000
	ts := uint64(1_000_000)

	// 1. Prior high-gain pass (-60 enter / -70 exit, peak -51 dBm)
	for i := 0; i < 60; i++ {
		det.ProcessSample(-75.0, ts, -60.0, -70.0, 1_500_000)
		ts += frameUs
	}
	for i := 0; i < 30; i++ {
		tSec := float64(i) * 0.01
		rssi := float32(-75.0 + 24.0*math.Exp(-0.5*((tSec-0.15)/0.06)*((tSec-0.15)/0.06)))
		det.ProcessSample(rssi, ts, -60.0, -70.0, 1_500_000)
		ts += frameUs
	}
	for i := 0; i < 60; i++ {
		det.ProcessSample(-75.0, ts, -60.0, -70.0, 1_500_000)
		ts += frameUs
	}

	// 2. Switch to 0% "Indoor Whoop" sensitivity (enter = -83.8, exit = -86.9); warm carrier via Pass #1
	ts += 3_000_000
	for i := 0; i < 100; i++ {
		det.ProcessSample(-88.6, ts, -83.8, -86.9, 1_500_000)
		ts += frameUs
	}
	for i := 0; i < 80; i++ {
		tSec := float64(i) * 0.01
		rssi := float32(-88.6 + 10.5*math.Exp(-0.5*((tSec-0.35)/0.14)*((tSec-0.35)/0.14)))
		det.ProcessSample(rssi, ts, -83.8, -86.9, 1_500_000)
		ts += frameUs
	}
	for i := 0; i < 200; i++ {
		det.ProcessSample(-88.6, ts, -83.8, -86.9, 1_500_000)
		ts += frameUs
	}

	// 3. Shallow pass peaking at -81.5 dBm (+2.3 dB above enter), followed by a 1.8 s -84.1 dBm reflection shelf
	apexUs := ts + 350_000
	var confirmedAtUs uint64
	var got []*CrossingCandidate
	for i := 0; i < 60; i++ {
		tSec := float64(i) * 0.01
		rssi := float32(-88.6 + 7.1*math.Exp(-0.5*((tSec-0.35)/0.13)*((tSec-0.35)/0.13)))
		if tSec > 0.45 && rssi < -84.1 {
			rssi = -84.1
		}
		if c := det.ProcessSample(rssi, ts, -83.8, -86.9, 1_500_000); c != nil {
			if confirmedAtUs == 0 {
				confirmedAtUs = ts
			}
			got = append(got, c)
		}
		ts += frameUs
	}
	for i := 0; i < 180; i++ {
		if c := det.ProcessSample(-84.1, ts, -83.8, -86.9, 1_500_000); c != nil {
			if confirmedAtUs == 0 {
				confirmedAtUs = ts
			}
			got = append(got, c)
		}
		ts += frameUs
	}
	for i := 0; i < 60; i++ {
		if c := det.ProcessSample(-88.6, ts, -83.8, -86.9, 1_500_000); c != nil {
			if confirmedAtUs == 0 {
				confirmedAtUs = ts
			}
			got = append(got, c)
		}
		ts += frameUs
	}

	if len(got) != 1 {
		t.Fatalf("expected 1 crossing across shallow pass + 1.8s reflection shelf, got %d", len(got))
	}
	lagMs := float64(int64(confirmedAtUs)-int64(apexUs)) / 1000.0
	if lagMs > 380.0 {
		t.Fatalf("expected shallow pass confirmation <= 380 ms post-apex (without waiting 1.8s for -86.9 exit), got %.1f ms", lagMs)
	}
}





