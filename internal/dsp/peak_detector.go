package dsp

import (
	"math"
)

// CrossingCandidate is returned when a pilot completes a valid gate pass (enter -> peak -> exit nadir).
type CrossingCandidate struct {
	GateID              uint8
	SlotIndex           int
	TimestampUs         uint64
	PeakRSSIDbm         float32
	LapRFPeakHeight     float32
	BeamwidthMs         float64
	EstimatedSpeedMph   float64
	HoldMs              float64
	AboveEnterMs        float64
	AboveEnterAreaDbSec float64
	PassAreaDbSec       float64
	IsStepBurst         bool
}

type samplePoint struct {
	timestampUs uint64
	rssiDbm     float32
}

const (
	// rearmTimeoutUs re-arms a detector whose signal never dropped back below the entry
	// threshold after a crossing (quad lingering by the gate). Duplicate passes that slip
	// through are then handled by the engine's gate cool-down rule.
	rearmTimeoutUs = 2_500_000

	// medianWindowUs bounds the interquartile trimmed-mean window (7-8 samples @ 100 Hz,
	// 4 samples @ 50 Hz), stripping upward sync spikes and short multipath notches without
	// shaving fast 60 ms race passes.
	medianWindowUs  = 70_000
	maxMedianPoints = 9

	// 2-pole cascaded C1-smooth envelope time constants (three regimes):
	// - Rising pass (> +2.5 dB): fast 14 ms + 14 ms attack preserves full peak height at 90+ mph.
	// - Steady / noise floor (within ±2.5 dB): symmetric 45 ms + 35 ms gives zero rectification bias.
	// - Multipath fade / falling (< -2.5 dB): smooth 85 ms + 40 ms glides across 70-150 ms Rayleigh
	//   dropouts without downward sawteeth while still exiting cleanly after the pass.
	attackTauUs       = 14_000.0
	steadyTau1Us      = 45_000.0
	steadyTau2Us      = 35_000.0
	releaseTauUs      = 85_000.0
	releasePole2TauUs = 40_000.0
	asymmetryBandDb   = 2.5

	// zeroPhaseTauUs is the per-direction time constant of the forward-backward (filtfilt)
	// smoother applied to the completed pass window when computing the exact crossing time.
	zeroPhaseTauUs = 35_000.0

	// maxGapResetUs resets filter history after a telemetry gap (> 250 ms) so stale readings
	// never bleed across reconnects or channel changes.
	maxGapResetUs = 250_000

	// disabledCutoffDbm identifies muted / unmeasured channels (-127 dBm) while allowing single-sweep
	// BLE/Wi-Fi coexistence dips (-119..-124 dBm) on active channels to be stripped by the 70 ms median filter.
	disabledCutoffDbm = -125.0

	// prePassRingCap buffers ~200 ms of delay-centered median samples before `smoothedRSSI` crosses
	// `enterThresholdDbm`, ensuring causal envelope attack lag never clips the rising edge of a pass.
	prePassRingCap = 20

	// preRawRingCap buffers ~320 ms of raw hardware RSSI samples prior to causal gate entry so
	// zero-phase linear-power Gaussian peak refinement sees the full unshaved approach flank.
	preRawRingCap = 32

	// linGaussSigmaUs is the symmetric Gaussian kernel width (in us) applied in linear milliwatt
	// power space (`10^(dBm/10)`) over `passRawSamples`, weighting true line-of-sight RF envelopes
	// above destructive indoor Rayleigh multipath fades without causal lag or turn-skirt bias.
	linGaussSigmaUs = 58_000.0
)

// ChannelDetector tracks the real-time 5.8 GHz RSSI envelope for a single (GateID, PilotSlot) pair.
type ChannelDetector struct {
	gateID             uint8
	slotIndex          int
	stage1RSSI         float32
	smoothedRSSI       float32
	initialized        bool
	prevSampleTsUs     uint64
	medRing            [maxMedianPoints]samplePoint
	medCount           int
	prePassRing        [prePassRingCap]samplePoint
	prePassHead        int
	prePassCount       int
	preRawRing         [preRawRingCap]samplePoint
	preRawHead         int
	preRawCount        int
	inGate             bool
	peakRSSI           float32
	peakTimestampUs    uint64
	medPeakRSSI        float32
	medPeakTimestampUs uint64
	enterTimeUs        uint64
	lastCrossingUs     uint64
	prevLastCrossingUs uint64
	hasCrossed         bool
	prevHasCrossed     bool
	awaitingRearm      bool
	typicalPeakRSSI     float32
	prevTypicalPeak     float32
	lastEnterThreshold  float32
	lastConfirmedPeak   float32
	prevConfirmedPeak  float32
	prevMedVal         float32
	carrierWarm        bool
	warmSinceUs        uint64
	enteredFromCold    bool
	coldBenchHold      bool
	rearmMinRSSI       float32
	windowSamples      []samplePoint // Smoothed envelope samples (for -6 dB beamwidth)
	passMedSamples     []samplePoint // Delay-centered median samples (for hold/area & step-burst checks)
	passRawSamples     []samplePoint // Raw hardware samples (for zero-phase linear-power Gaussian peak timing)
}

// NewChannelDetector initializes a stateful RSSI peak detector for one gate timer and one pilot slot.
func NewChannelDetector(gateID uint8, slotIndex int) *ChannelDetector {
	return &ChannelDetector{
		gateID:         gateID,
		slotIndex:      slotIndex,
		stage1RSSI:     -92.0,
		smoothedRSSI:   -92.0,
		windowSamples:  make([]samplePoint, 0, 96),
		passMedSamples: make([]samplePoint, 0, 96),
		passRawSamples: make([]samplePoint, 0, 128),
	}
}

// SmoothedRSSI returns the current spike-rejected, low-pass filtered RSSI in dBm.
func (d *ChannelDetector) SmoothedRSSI() float32 {
	return d.smoothedRSSI
}

// HasCrossed reports whether this detector has confirmed at least one gate crossing.
func (d *ChannelDetector) HasCrossed() bool {
	return d.hasCrossed
}

// RearmIfBelow clears any stale in-gate or awaiting-rearm state when thresholds change while the
// smoothed signal is already at or below the new exit threshold.
func (d *ChannelDetector) RearmIfBelow(exitThresholdDbm float32) {
	if d.initialized && d.smoothedRSSI <= exitThresholdDbm {
		d.inGate = false
		d.awaitingRearm = false
		d.coldBenchHold = false
	}
}

// RollbackRejectedSpike restores the prior crossing lockout state and clears awaitingRearm when the
// timing engine rejects the latest candidate as a non-pass RF/Wi-Fi spike, ensuring a rejected blip
// never disarms or debounces a real gate pass immediately following it.
func (d *ChannelDetector) RollbackRejectedSpike() {
	d.lastCrossingUs = d.prevLastCrossingUs
	d.hasCrossed = d.prevHasCrossed
	d.typicalPeakRSSI = d.prevTypicalPeak
	d.lastConfirmedPeak = d.prevConfirmedPeak
	d.awaitingRearm = false
	d.coldBenchHold = false
}

func (d *ChannelDetector) resetFilterState(rssi float32, tsUs uint64) {
	d.stage1RSSI = rssi
	d.smoothedRSSI = rssi
	d.prevSampleTsUs = tsUs
	d.medCount = 0
	d.prePassCount = 0
	d.prePassHead = 0
	d.preRawCount = 0
	d.preRawHead = 0
	if rssi > disabledCutoffDbm {
		d.medRing[0] = samplePoint{timestampUs: tsUs, rssiDbm: rssi}
		d.medCount = 1
	}
}

func (d *ChannelDetector) pushMedianSample(rawRSSI float32, tsUs uint64) (float32, uint64) {
	// Evict samples older than medianWindowUs so the window spans <= 105 ms at any sweep rate.
	keepFrom := 0
	for keepFrom < d.medCount && tsUs > d.medRing[keepFrom].timestampUs &&
		tsUs-d.medRing[keepFrom].timestampUs > medianWindowUs {
		keepFrom++
	}
	if keepFrom > 0 {
		copy(d.medRing[:], d.medRing[keepFrom:d.medCount])
		d.medCount -= keepFrom
	}
	if d.medCount == maxMedianPoints {
		copy(d.medRing[:], d.medRing[1:maxMedianPoints])
		d.medCount = maxMedianPoints - 1
	}
	d.medRing[d.medCount] = samplePoint{timestampUs: tsUs, rssiDbm: rawRSSI}
	d.medCount++

	// Insertion sort a tiny stack copy (1..11 elements) and compute the interquartile trimmed mean
	// (averaging the middle ~50% of sorted samples). This completely rejects multi-sweep spikes and
	// short multipath notches while eliminating discrete step jumps between order statistics.
	var vals [maxMedianPoints]float32
	for i := 0; i < d.medCount; i++ {
		v := d.medRing[i].rssiDbm
		j := i
		for j > 0 && vals[j-1] > v {
			vals[j] = vals[j-1]
			j--
		}
		vals[j] = v
	}
	var med float32
	if d.medCount >= 5 {
		trim := d.medCount / 4
		lo := trim
		hi := d.medCount - trim
		var sum float32
		for i := lo; i < hi; i++ {
			sum += vals[i]
		}
		med = sum / float32(hi-lo)
	} else {
		mid := d.medCount / 2
		if d.medCount%2 == 1 {
			med = vals[mid]
		} else {
			med = 0.5 * (vals[mid-1] + vals[mid])
		}
	}
	// Tag the filtered value with the midpoint of the active window so symmetric window delay is removed.
	oldestTs := d.medRing[0].timestampUs
	centerTs := oldestTs + (tsUs-oldestTs)/2
	return med, centerTs
}

func (d *ChannelDetector) pushPrePassSample(pt samplePoint) {
	if d.prePassCount < prePassRingCap {
		idx := (d.prePassHead + d.prePassCount) % prePassRingCap
		d.prePassRing[idx] = pt
		d.prePassCount++
		return
	}
	d.prePassRing[d.prePassHead] = pt
	d.prePassHead = (d.prePassHead + 1) % prePassRingCap
}

func (d *ChannelDetector) pushPreRawSample(pt samplePoint) {
	if d.preRawCount < preRawRingCap {
		idx := (d.preRawHead + d.preRawCount) % preRawRingCap
		d.preRawRing[idx] = pt
		d.preRawCount++
		return
	}
	d.preRawRing[d.preRawHead] = pt
	d.preRawHead = (d.preRawHead + 1) % preRawRingCap
}

// ProcessSample ingests a single RSSI sample (in dBm) at timestampUs and returns a CrossingCandidate
// if a gate crossing peak was just confirmed by an exit nadir.
// FilterSample runs the exact same 70 ms trimmed-mean spike rejection + 2-pole C1-smooth envelope
// filter used by live `Signals` (`ProcessSample`), without running crossing threshold state machines.
func (d *ChannelDetector) FilterSample(rawRSSIDbm float32, timestampUs uint64) float32 {
	if rawRSSIDbm <= disabledCutoffDbm {
		d.resetFilterState(rawRSSIDbm, timestampUs)
		d.initialized = true
		return rawRSSIDbm
	}
	if !d.initialized || d.smoothedRSSI <= disabledCutoffDbm ||
		timestampUs < d.prevSampleTsUs || timestampUs-d.prevSampleTsUs > maxGapResetUs {
		d.initialized = true
		d.resetFilterState(rawRSSIDbm, timestampUs)
		return d.smoothedRSSI
	}
	dtUs := timestampUs - d.prevSampleTsUs
	d.prevSampleTsUs = timestampUs
	medVal, _ := d.pushMedianSample(rawRSSIDbm, timestampUs)
	if dtUs < 1_000 {
		dtUs = 1_000
	}
	diff1 := medVal - d.stage1RSSI
	tau1 := steadyTau1Us
	tau2 := steadyTau2Us
	if diff1 > asymmetryBandDb {
		tau1 = attackTauUs
		tau2 = attackTauUs
	} else if diff1 < -asymmetryBandDb {
		tau1 = releaseTauUs
		tau2 = releasePole2TauUs
	}
	alpha1 := float32(1.0 - math.Exp(-float64(dtUs)/tau1))
	d.stage1RSSI += alpha1 * (medVal - d.stage1RSSI)

	if d.stage1RSSI > d.smoothedRSSI+asymmetryBandDb {
		tau2 = attackTauUs
	}
	alpha2 := float32(1.0 - math.Exp(-float64(dtUs)/tau2))
	d.smoothedRSSI += alpha2 * (d.stage1RSSI - d.smoothedRSSI)
	return d.smoothedRSSI
}

func (d *ChannelDetector) ProcessSample(
	rawRSSIDbm float32,
	timestampUs uint64,
	enterThresholdDbm float32,
	exitThresholdDbm float32,
	minLockoutUs uint64,
) *CrossingCandidate {
	// Handle disabled / survey-muted channels (-127 dBm) immediately without filter lag.
	if rawRSSIDbm <= disabledCutoffDbm {
		d.resetFilterState(rawRSSIDbm, timestampUs)
		d.initialized = true
		d.carrierWarm = false
		d.warmSinceUs = 0
		return nil
	}

	// 1. Spike-rejecting 45 ms time-window median + dt-weighted EMA low-pass filter.
	wasColdBeforeGap := !d.initialized || d.smoothedRSSI <= -85.0
	var medVal float32
	var medCenterTs uint64
	if !d.initialized || d.smoothedRSSI <= disabledCutoffDbm ||
		timestampUs < d.prevSampleTsUs || timestampUs-d.prevSampleTsUs > maxGapResetUs {
		d.initialized = true
		d.resetFilterState(rawRSSIDbm, timestampUs)
		if wasColdBeforeGap {
			d.carrierWarm = false
			d.warmSinceUs = 0
		}
		medVal = rawRSSIDbm
		medCenterTs = timestampUs
	} else {
		dtUs := timestampUs - d.prevSampleTsUs
		d.prevSampleTsUs = timestampUs
		medVal, medCenterTs = d.pushMedianSample(rawRSSIDbm, timestampUs)
		if dtUs < 1_000 {
			dtUs = 1_000
		}
		diff1 := medVal - d.stage1RSSI
		tau1 := steadyTau1Us
		tau2 := steadyTau2Us
		if diff1 > asymmetryBandDb {
			tau1 = attackTauUs
			tau2 = attackTauUs
		} else if diff1 < -asymmetryBandDb {
			tau1 = releaseTauUs
			tau2 = releasePole2TauUs
		}
		alpha1 := float32(1.0 - math.Exp(-float64(dtUs)/tau1))
		d.stage1RSSI += alpha1 * (medVal - d.stage1RSSI)

		if d.stage1RSSI > d.smoothedRSSI+asymmetryBandDb {
			tau2 = attackTauUs
		}
		alpha2 := float32(1.0 - math.Exp(-float64(dtUs)/tau2))
		d.smoothedRSSI += alpha2 * (d.stage1RSSI - d.smoothedRSSI)
	}

	s := d.smoothedRSSI
	medPt := samplePoint{timestampUs: medCenterTs, rssiDbm: medVal}
	rawPt := samplePoint{timestampUs: timestampUs, rssiDbm: rawRSSIDbm}

	effectiveExit := exitThresholdDbm
	if effectiveExit == 0 || effectiveExit > enterThresholdDbm-2.0 {
		effectiveExit = enterThresholdDbm - 2.0
	}
	if enterThresholdDbm < 0 {
		if d.lastEnterThreshold < 0 && math.Abs(float64(enterThresholdDbm-d.lastEnterThreshold)) >= 3.0 {
			d.typicalPeakRSSI = 0
		}
		d.lastEnterThreshold = enterThresholdDbm
	}

	// Track whether an active VTX carrier is already on the air before entering the gate, vs
	// dead thermal receiver noise jumping abruptly into a bench VTX power-on.
	// At low RF sensitivity (e.g. 0% "Indoor Whoop" where Enter ~ -83 dBm, Exit ~ -86 dBm, and
	// the attenuated floor is ~ -89 dBm), normal far-side track valleys drop to -88..-89 dBm on
	// every lap, so require `medVal` to sit at least 8 dB below `effectiveExit` (capped at
	// `-86.5 dBm`) before treating the channel as an unpowered cold receiver.
	if enterThresholdDbm < 0 {
		coldFloorDbm := float32(-86.5)
		if relCold := effectiveExit - 8.0; relCold < coldFloorDbm {
			coldFloorDbm = relCold
		}
		warmFloorDbm := coldFloorDbm + 1.5
		if warmFloorDbm > effectiveExit-0.5 {
			warmFloorDbm = effectiveExit - 0.5
		}
		if medVal <= coldFloorDbm {
			d.carrierWarm = false
			d.warmSinceUs = 0
		} else if !d.inGate && !d.carrierWarm && medVal > warmFloorDbm && s < enterThresholdDbm {
			if d.warmSinceUs == 0 {
				d.warmSinceUs = timestampUs
			} else if timestampUs >= d.warmSinceUs+350_000 {
				d.carrierWarm = true
			}
		}
	}

	// 2. Check gate entry.
	if !d.inGate {
		// Dual-threshold hysteresis: after a crossing, stay disarmed until the signal drops to or
		// below the exit threshold (or stays clearly below the entry threshold past a close-gate /
		// lingering timeout), so the tail of one pass cannot re-trigger as a second pass.
		if d.awaitingRearm {
			if s < d.rearmMinRSSI {
				d.rearmMinRSSI = s
			}
			valleyRearmWaitUs := uint64(1_400_000)
			if minLockoutUs > valleyRearmWaitUs {
				valleyRearmWaitUs = minLockoutUs
			}
			rearmed := s <= effectiveExit ||
				(d.coldBenchHold && s <= enterThresholdDbm-1.5) ||
				(s <= enterThresholdDbm-3.0 && timestampUs >= d.lastCrossingUs+600_000) ||
				(s < enterThresholdDbm && timestampUs >= d.lastCrossingUs+rearmTimeoutUs) ||
				(enterThresholdDbm < 0 && d.lastConfirmedPeak < 0 && s >= d.lastConfirmedPeak+5.5 && timestampUs >= d.lastCrossingUs+300_000) ||
				(enterThresholdDbm < 0 && d.lastConfirmedPeak < 0 && timestampUs >= d.lastCrossingUs+valleyRearmWaitUs &&
					d.rearmMinRSSI <= d.lastConfirmedPeak-6.0 && d.rearmMinRSSI <= enterThresholdDbm+2.0 && s >= d.rearmMinRSSI+4.0)
			if !rearmed {
				d.prevMedVal = medVal
				d.pushPrePassSample(medPt)
				d.pushPreRawSample(rawPt)
				return nil
			}
			d.awaitingRearm = false
			d.coldBenchHold = false
		}
		lockedOut := d.hasCrossed && timestampUs <= d.lastCrossingUs+minLockoutUs
		if s >= enterThresholdDbm && !lockedOut {
			d.inGate = true
			d.enteredFromCold = enterThresholdDbm < 0 && !d.carrierWarm
			d.peakRSSI = s
			d.peakTimestampUs = medCenterTs
			d.medPeakRSSI = medVal
			d.medPeakTimestampUs = medCenterTs
			d.enterTimeUs = timestampUs
			d.prevMedVal = medVal
			d.windowSamples = d.windowSamples[:0]
			d.windowSamples = append(d.windowSamples, samplePoint{timestampUs: timestampUs, rssiDbm: s})

			// Seed passMedSamples and passRawSamples with recent pre-entry samples so zero-phase
			// peak refinement sees the full rising flank without causal gate-entry lag.
			d.passMedSamples = d.passMedSamples[:0]
			for i := 0; i < d.prePassCount; i++ {
				pt := d.prePassRing[(d.prePassHead+i)%prePassRingCap]
				if medCenterTs >= pt.timestampUs && medCenterTs-pt.timestampUs <= maxGapResetUs {
					d.passMedSamples = append(d.passMedSamples, pt)
					if pt.rssiDbm > d.medPeakRSSI {
						d.medPeakRSSI = pt.rssiDbm
						d.medPeakTimestampUs = pt.timestampUs
					}
				}
			}
			d.passMedSamples = append(d.passMedSamples, medPt)
			d.prePassCount = 0
			d.prePassHead = 0

			d.passRawSamples = d.passRawSamples[:0]
			for i := 0; i < d.preRawCount; i++ {
				pt := d.preRawRing[(d.preRawHead+i)%preRawRingCap]
				if timestampUs >= pt.timestampUs && timestampUs-pt.timestampUs <= 320_000 {
					d.passRawSamples = append(d.passRawSamples, pt)
				}
			}
			d.passRawSamples = append(d.passRawSamples, rawPt)
			d.preRawCount = 0
			d.preRawHead = 0
		} else {
			d.prevMedVal = medVal
			d.pushPrePassSample(medPt)
			d.pushPreRawSample(rawPt)
		}
		return nil
	}

	// 3. Inside gate proximity window: record sample & update both envelope and delay-centered peaks.
	d.windowSamples = append(d.windowSamples, samplePoint{timestampUs: timestampUs, rssiDbm: s})
	if len(d.passMedSamples) == 0 || medPt.timestampUs >= d.passMedSamples[len(d.passMedSamples)-1].timestampUs {
		d.passMedSamples = append(d.passMedSamples, medPt)
	}
	if len(d.passRawSamples) == 0 || rawPt.timestampUs >= d.passRawSamples[len(d.passRawSamples)-1].timestampUs {
		d.passRawSamples = append(d.passRawSamples, rawPt)
	}
	if s > d.peakRSSI {
		d.peakRSSI = s
		d.peakTimestampUs = medCenterTs
	}
	if medVal > d.medPeakRSSI {
		d.medPeakRSSI = medVal
		d.medPeakTimestampUs = medCenterTs
	}

	// 4. Check gate exit / post-peak turnover confirmation:
	// Once `s >= enterThresholdDbm` has opened the gate window and a genuine pass crest has turned
	// over, confirm immediately (~180-220 ms post-peak) rather than waiting 1-2 s to decay all the
	// way down to `exitThresholdDbm`. `awaitingRearm` holds Schmitt hysteresis until `effectiveExit`
	// is crossed so the departure tail cannot re-trigger and late room reflections cannot shift t_RF.
	// On shallow passes (`peak < enter + 5.5 dB`), require `s <= enterThresholdDbm - 0.5` before
	// confirming early turnover so a mid-pass multipath dip never cuts the window off while `s` is
	// still above `enterThresholdDbm`.
	exitedBelowThreshold := s <= effectiveExit
	exited := exitedBelowThreshold
	hystSpan := enterThresholdDbm - effectiveExit
	compressedLowSens := enterThresholdDbm < 0 && (enterThresholdDbm <= -75.0 || hystSpan <= 4.5)
	crestPeak := d.peakRSSI
	if d.medPeakRSSI > crestPeak {
		crestPeak = d.medPeakRSSI
	}
	allowColdFlyThroughTurnover := !d.enteredFromCold ||
		(!d.hasAbruptStepUp() &&
			((d.peakRSSI >= enterThresholdDbm+14.0 && (d.peakRSSI-s) >= 15.0) ||
				(compressedLowSens && crestPeak >= enterThresholdDbm+4.2 && (crestPeak-s) >= 3.5)))
	crestDropReq := float32(5.5)
	medDropReq := float32(2.6)
	minEnvPeakMargin := float32(1.8)
	if compressedLowSens {
		// At 0% "Indoor Whoop" sensitivity (Enter ~ -83 dBm, Exit ~ -86 dBm, floor ~ -88.5 dBm),
		// the attenuated front-end compresses the entire pass dynamic range into ~6-11 dB, and the
		// 2-pole causal envelope peak can sit ~0.8-1.2 dB below medPeakRSSI on brisk passes.
		crestDropReq = 3.0
		medDropReq = 1.8
		minEnvPeakMargin = 0.8
	}
	envelopeLeftCrest := (s <= enterThresholdDbm-0.4 && rawRSSIDbm <= enterThresholdDbm) ||
		((d.peakRSSI-s) >= crestDropReq && (!compressedLowSens || rawRSSIDbm <= crestPeak-3.3))
	droppedOffCrest := medVal <= enterThresholdDbm+1.8 ||
		((d.medPeakRSSI-medVal) >= 6.5 && (d.peakRSSI-s) >= 4.5) ||
		(compressedLowSens && (d.medPeakRSSI-medVal) >= 3.0 && (d.peakRSSI-s) >= 2.8)
	if !exited && allowColdFlyThroughTurnover && enterThresholdDbm < 0 &&
		envelopeLeftCrest &&
		d.peakRSSI >= enterThresholdDbm+minEnvPeakMargin &&
		crestPeak >= enterThresholdDbm+1.8 &&
		(d.typicalPeakRSSI == 0 || crestPeak >= d.typicalPeakRSSI-8.5 || crestPeak >= enterThresholdDbm+7.5 ||
			(s <= enterThresholdDbm-0.15 && medVal <= enterThresholdDbm-0.2)) &&
		timestampUs >= d.enterTimeUs+140_000 &&
		medCenterTs >= d.medPeakTimestampUs+150_000 &&
		(d.medPeakRSSI-medVal) >= medDropReq &&
		(crestPeak-s) >= 1.5 &&
		(d.peakRSSI-s) >= 1.0 &&
		droppedOffCrest &&
		medVal <= d.prevMedVal+0.15 &&
		!d.hasAbruptStepUp() {
		exited = true
	}
	belowEnterMedMargin := float32(2.0)
	belowEnterEnvMargin := float32(1.0)
	belowEnterDropReq := float32(2.8)
	if compressedLowSens {
		// Once a shallow indoor pass (+2..+4 dB above Enter) has returned back below Enter, confirm
		// immediately instead of stalling 1-2 s on room reverberations hovering between Enter and Exit.
		belowEnterMedMargin = 0.2
		belowEnterEnvMargin = 0.15
		belowEnterDropReq = 1.8
	}
	if !exited && !d.enteredFromCold && enterThresholdDbm < 0 &&
		rawRSSIDbm <= enterThresholdDbm &&
		d.peakRSSI >= enterThresholdDbm+minEnvPeakMargin &&
		crestPeak >= enterThresholdDbm+1.8 &&
		medVal <= enterThresholdDbm-belowEnterMedMargin &&
		s <= enterThresholdDbm-belowEnterEnvMargin &&
		(d.medPeakRSSI-medVal) >= belowEnterDropReq &&
		(crestPeak-s) >= 1.5 &&
		(d.peakRSSI-s) >= 1.0 &&
		timestampUs >= d.enterTimeUs+140_000 &&
		medCenterTs >= d.medPeakTimestampUs+150_000 &&
		medVal <= d.prevMedVal+0.15 &&
		!d.hasAbruptStepUp() {
		exited = true
	}
	coldBenchLimitUs := uint64(1_100_000)
	if enterThresholdDbm <= -76.0 && !d.hasAbruptStepUp() {
		// At heavily attenuated Indoor Whoop thresholds (Enter <= -76 dBm, Exit ~ -86 dBm), a
		// slower 1.4-2.2 s cornering fly-by from the -89 dBm floor is a normal pass, not a bench plug-in.
		coldBenchLimitUs = 2_600_000
	}
	if !exited && d.enteredFromCold && timestampUs-d.enterTimeUs >= coldBenchLimitUs &&
		(d.hasAbruptStepUp() || d.peakRSSI < enterThresholdDbm+14.0 || (d.peakRSSI-s) < 12.0) {
		// Stationary VTX power-on / battery plug-in: jumped from thermal noise above enterThresholdDbm
		// and lingered continuously above effectiveExit for >= 1.1 s without flying away.
		d.inGate = false
		d.enteredFromCold = false
		d.carrierWarm = true
		d.prevMedVal = medVal
		if s >= enterThresholdDbm-1.5 {
			d.awaitingRearm = true
			d.coldBenchHold = true
			d.rearmMinRSSI = s
			if d.lastConfirmedPeak == 0 || d.peakRSSI > d.lastConfirmedPeak {
				d.lastConfirmedPeak = d.peakRSSI
			}
			d.lastCrossingUs = timestampUs
		} else {
			d.awaitingRearm = false
			d.coldBenchHold = false
		}
		return nil
	}
	if !exited && timestampUs-d.enterTimeUs > 8_000_000 &&
		(medCenterTs >= d.peakTimestampUs+3_000_000 || timestampUs-d.enterTimeUs > 14_000_000) {
		if d.peakRSSI >= enterThresholdDbm+3.0 && s <= enterThresholdDbm-2.0 && (d.peakRSSI-s) >= 6.0 {
			exited = true
		} else {
			d.inGate = false
			d.prevMedVal = medVal
			return nil
		}
	}
	d.prevMedVal = medVal

	if exited {
		d.inGate = false
		d.enteredFromCold = false
		d.carrierWarm = true
		d.coldBenchHold = false
		holdMs, aboveEnterMs, aboveEnterAreaDbSec, areaDbSec := d.measurePassHoldAndArea(enterThresholdDbm, effectiveExit)
		// Discard sub-45 ms micro-grazes (< 4 dB above enter in dBm mode) immediately without arming
		// lockout so an ambient Wi-Fi/RF impulse never blocks an approaching drone right behind it.
		if enterThresholdDbm < 0 && aboveEnterMs < 45.0 && d.peakRSSI < enterThresholdDbm+4.0 {
			return nil
		}

		refinedTimeUs, zeroPhasePeak := d.refineCrossingPeak(enterThresholdDbm)
		if zeroPhasePeak > d.peakRSSI {
			d.peakRSSI = zeroPhasePeak
		}
		isStepBurst := enterThresholdDbm < 0 && d.isRectangularStepBurst()
		d.prevLastCrossingUs = d.lastCrossingUs
		d.prevHasCrossed = d.hasCrossed
		d.prevTypicalPeak = d.typicalPeakRSSI
		d.prevConfirmedPeak = d.lastConfirmedPeak
		d.lastCrossingUs = refinedTimeUs
		d.hasCrossed = true
		d.lastConfirmedPeak = d.peakRSSI
		d.rearmMinRSSI = s
		if enterThresholdDbm < 0 && !isStepBurst {
			if d.typicalPeakRSSI == 0 {
				d.typicalPeakRSSI = d.peakRSSI
			} else {
				d.typicalPeakRSSI = 0.7*d.typicalPeakRSSI + 0.3*d.peakRSSI
			}
		}
		// Only wait for a subsequent re-arm drop when exiting early above effectiveExit (post-peak or
		// high-valley confirmation); when s <= effectiveExit already, Schmitt hysteresis is satisfied.
		d.awaitingRearm = !exitedBelowThreshold

		beamwidthMs, speedMph := d.estimateBeamwidthAndSpeed()

		// Convert dBm (-85..-20 dBm) to ImmersionRC LapRF peak height scale (approx 600..3600)
		laprfHeight := float32(math.Max(400, math.Min(3900, float64(d.peakRSSI+95.0)*46.0)))

		return &CrossingCandidate{
			GateID:              d.gateID,
			SlotIndex:           d.slotIndex,
			TimestampUs:         refinedTimeUs,
			PeakRSSIDbm:         d.peakRSSI,
			LapRFPeakHeight:     laprfHeight,
			BeamwidthMs:         beamwidthMs,
			EstimatedSpeedMph:   speedMph,
			HoldMs:              holdMs,
			AboveEnterMs:        aboveEnterMs,
			AboveEnterAreaDbSec: aboveEnterAreaDbSec,
			PassAreaDbSec:       areaDbSec,
			IsStepBurst:         isStepBurst,
		}
	}

	return nil
}

// refineCrossingPeak computes the exact zero-lag crossing timestamp over the completed pass window.
//
// In 5.8 GHz dBm mode (`enterThresholdDbm < 0`), it evaluates a symmetric Gaussian kernel
// (`linGaussSigmaUs = 58 ms`) in linear milliwatt power space (`10^((v - vMax)/10)`) directly over
// `d.passRawSamples` (with isolated 1-sample `> +6 dB` impulse clamping and symmetric skirt
// trimming), then integrates the top `2.0 dB` crest centroid. Operating in linear power on raw
// hardware sweeps weights the true line-of-sight `1/r^2` envelope above destructive Rayleigh
// multipath nulls (unlike a dBm trimmed-mean pre-filter, which shaves narrow line-of-sight peaks)
// while ignoring low turn-approach skirts and adding 0 ms phase delay at any speed.
func (d *ChannelDetector) refineCrossingPeak(enterThresholdDbm float32) (uint64, float32) {
	if enterThresholdDbm < 0 && len(d.passRawSamples) >= 3 {
		rawPts := d.passRawSamples
		rn := len(rawPts)
		clean := make([]samplePoint, rn)
		for i := 0; i < rn; i++ {
			v := rawPts[i].rssiDbm
			if i > 0 && i < rn-1 {
				nb := rawPts[i-1].rssiDbm
				if rawPts[i+1].rssiDbm > nb {
					nb = rawPts[i+1].rssiDbm
				}
				if v > nb+6.0 {
					v = nb + 1.5
				}
			}
			clean[i] = samplePoint{timestampUs: rawPts[i].timestampUs, rssiDbm: v}
		}

		if rn >= 7 {
			pkIdx := 0
			for i := 1; i < rn; i++ {
				if clean[i].rssiDbm > clean[pkIdx].rssiDbm {
					pkIdx = i
				}
			}
			cutThr := enterThresholdDbm - 3.0
			if skirt := clean[pkIdx].rssiDbm - 9.0; skirt < cutThr {
				cutThr = skirt
			}
			endIdx := rn
			for i := pkIdx + 1; i < rn; i++ {
				if clean[i].rssiDbm <= cutThr {
					if i+6 < endIdx {
						endIdx = i + 6
					}
					break
				}
			}
			startIdx := 0
			for i := pkIdx - 1; i >= 0; i-- {
				if clean[i].rssiDbm <= cutThr {
					if i > 5 {
						startIdx = i - 5
					}
					break
				}
			}
			if endIdx-startIdx >= 5 {
				clean = clean[startIdx:endIdx]
			}
		}

		m := len(clean)
		maxClean := float64(clean[0].rssiDbm)
		for i := 1; i < m; i++ {
			if float64(clean[i].rssiDbm) > maxClean {
				maxClean = float64(clean[i].rssiDbm)
			}
		}
		linPwr := make([]float64, m)
		for i := 0; i < m; i++ {
			linPwr[i] = math.Pow(10.0, (float64(clean[i].rssiDbm)-maxClean)/10.0)
		}

		zp := make([]float64, m)
		maxIdx := 0
		maxVal := -1e9
		const maxKernelRadiusUs = uint64(linGaussSigmaUs * 3.2)
		for i := 0; i < m; i++ {
			ti := clean[i].timestampUs
			var sw, sv float64
			for j := i; j >= 0; j-- {
				dtUs := ti - clean[j].timestampUs
				if dtUs > maxKernelRadiusUs {
					break
				}
				u := float64(dtUs) / linGaussSigmaUs
				w := math.Exp(-0.5 * u * u)
				sw += w
				sv += w * linPwr[j]
			}
			for j := i + 1; j < m; j++ {
				dtUs := clean[j].timestampUs - ti
				if dtUs > maxKernelRadiusUs {
					break
				}
				u := float64(dtUs) / linGaussSigmaUs
				w := math.Exp(-0.5 * u * u)
				sw += w
				sv += w * linPwr[j]
			}
			valDbm := maxClean + 10.0*math.Log10(math.Max(1e-12, sv/math.Max(1e-12, sw)))
			zp[i] = valDbm
			if valDbm > maxVal {
				maxVal = valDbm
				maxIdx = i
			}
		}

		const crestCapDb = 2.0
		const crestBaseMarginDb = 0.25
		const maxCrestSpanUs = 380_000

		peakTs := clean[maxIdx].timestampUs
		cutoff := maxVal - crestCapDb
		base := cutoff - crestBaseMarginDb
		tRef := float64(peakTs)
		var sumW, sumWT float64
		count := 0
		for i := 0; i < m; i++ {
			if zp[i] < cutoff {
				continue
			}
			var dist uint64
			if clean[i].timestampUs > peakTs {
				dist = clean[i].timestampUs - peakTs
			} else {
				dist = peakTs - clean[i].timestampUs
			}
			if dist > maxCrestSpanUs {
				continue
			}
			excess := zp[i] - base
			w := excess * math.Sqrt(excess)
			sumW += w
			sumWT += w * (float64(clean[i].timestampUs) - tRef)
			count++
		}
		if count <= 1 && maxIdx > 0 && maxIdx < m-1 {
			y0, y1, y2 := zp[maxIdx-1], zp[maxIdx], zp[maxIdx+1]
			denom := 2.0 * (2.0*y1 - y0 - y2)
			if math.Abs(denom) > 1e-5 {
				delta := (y2 - y0) / denom
				if delta < -0.5 {
					delta = -0.5
				} else if delta > 0.5 {
					delta = 0.5
				}
				if delta >= 0 {
					dt := float64(clean[maxIdx+1].timestampUs - clean[maxIdx].timestampUs)
					return uint64(tRef + delta*dt), float32(maxVal)
				}
				dt := float64(clean[maxIdx].timestampUs - clean[maxIdx-1].timestampUs)
				return uint64(tRef + delta*dt), float32(maxVal)
			}
		}
		if sumW > 0 {
			if refined := tRef + sumWT/sumW; refined > 0 {
				return uint64(math.Round(refined)), float32(maxVal)
			}
		}
		return peakTs, float32(maxVal)
	}

	pts := d.passMedSamples
	n := len(pts)
	if n < 3 {
		return d.medPeakTimestampUs, d.peakRSSI
	}

	fwd := make([]float64, n)
	fwd[0] = float64(pts[0].rssiDbm)
	for i := 1; i < n; i++ {
		dt := float64(pts[i].timestampUs - pts[i-1].timestampUs)
		if dt < 1_000 {
			dt = 1_000
		} else if dt > 100_000 {
			dt = 100_000
		}
		a := 1.0 - math.Exp(-dt/zeroPhaseTauUs)
		fwd[i] = fwd[i-1] + a*(float64(pts[i].rssiDbm)-fwd[i-1])
	}

	zp := make([]float64, n)
	zp[n-1] = fwd[n-1]
	maxIdx := n - 1
	maxVal := zp[n-1]
	for i := n - 2; i >= 0; i-- {
		dt := float64(pts[i+1].timestampUs - pts[i].timestampUs)
		if dt < 1_000 {
			dt = 1_000
		} else if dt > 100_000 {
			dt = 100_000
		}
		a := 1.0 - math.Exp(-dt/zeroPhaseTauUs)
		zp[i] = zp[i+1] + a*(fwd[i]-zp[i+1])
		if zp[i] > maxVal {
			maxVal = zp[i]
			maxIdx = i
		}
	}

	const plateauCapDb = 2.0
	const weightBaseDb = 2.2
	const maxSpanFromPeakUs = 600_000

	peakTs := pts[maxIdx].timestampUs
	cutoff := maxVal - plateauCapDb
	base := maxVal - weightBaseDb
	tRef := float64(peakTs)
	var sumW, sumWT float64
	count := 0
	for i := 0; i < n; i++ {
		if zp[i] < cutoff {
			continue
		}
		var dist uint64
		if pts[i].timestampUs > peakTs {
			dist = pts[i].timestampUs - peakTs
		} else {
			dist = peakTs - pts[i].timestampUs
		}
		if dist > maxSpanFromPeakUs {
			continue
		}
		excess := zp[i] - base
		w := excess * excess
		sumW += w
		sumWT += w * (float64(pts[i].timestampUs) - tRef)
		count++
	}
	if count <= 1 && maxIdx > 0 && maxIdx < n-1 {
		y0, y1, y2 := zp[maxIdx-1], zp[maxIdx], zp[maxIdx+1]
		denom := 2.0 * (2.0*y1 - y0 - y2)
		if math.Abs(denom) > 1e-5 {
			delta := (y2 - y0) / denom
			if delta < -0.5 {
				delta = -0.5
			} else if delta > 0.5 {
				delta = 0.5
			}
			if delta >= 0 {
				dt := float64(pts[maxIdx+1].timestampUs - pts[maxIdx].timestampUs)
				return uint64(tRef + delta*dt), float32(maxVal)
			}
			dt := float64(pts[maxIdx].timestampUs - pts[maxIdx-1].timestampUs)
			return uint64(tRef + delta*dt), float32(maxVal)
		}
	}
	if sumW > 0 {
		if refined := tRef + sumWT/sumW; refined > 0 {
			return uint64(math.Round(refined)), float32(maxVal)
		}
	}
	return peakTs, float32(maxVal)
}

// estimateBeamwidthAndSpeed computes the -6 dB width of the RF pass curve and estimates airspeed in mph.
// By inverse-square path loss, -6 dB corresponds to 2x distance from the closest approach h (~1.25m for a race gate),
// meaning the drone travels Δx = 2 * sqrt(3) * h ≈ 4.33 meters during the -6 dB window.
func (d *ChannelDetector) estimateBeamwidthAndSpeed() (float64, float64) {
	if len(d.windowSamples) < 2 {
		return 150.0, 55.0
	}
	cutoffDbm := d.peakRSSI - 6.0
	var firstUs, lastUs uint64
	for _, pt := range d.windowSamples {
		if pt.rssiDbm >= cutoffDbm {
			if firstUs == 0 {
				firstUs = pt.timestampUs
			}
			lastUs = pt.timestampUs
		}
	}
	if lastUs <= firstUs {
		return 140.0, 58.0
	}
	beamwidthMs := float64(lastUs-firstUs) / 1000.0
	if beamwidthMs < 40.0 {
		beamwidthMs = 40.0
	}
	// Effective -6dB chord distance across a standard 5ft race gate is ~3.6 meters
	const effectiveChordMeters = 3.60
	speedMetersPerSec := effectiveChordMeters / (beamwidthMs / 1000.0)
	speedMph := speedMetersPerSec * 2.23694
	if speedMph > 98.0 {
		speedMph = 98.0
	} else if speedMph < 18.0 {
		speedMph = 18.0
	}
	return math.Round(beamwidthMs*10) / 10, math.Round(speedMph*10) / 10
}

// measurePassHoldAndArea computes the pass hold duration (in ms), linearly interpolated time spent
// at or above enterThresholdDbm (in ms), and integrated area above effectiveExit (dB*s).
//
// It evaluates `d.passMedSamples` (the symmetric interquartile-trimmed median curve) when >= 3
// samples are available rather than `d.windowSamples` (`smoothedRSSI`), because `smoothedRSSI`
// uses an asymmetric 85 ms + 40 ms slow release to bridge indoor multipath fades. Measuring hold
// and area on `smoothedRSSI` artificially stretches a 40 ms 5 GHz Wi-Fi packet burst into a
// ~260 ms decay tail; `passMedSamples` preserves true physical duration for both indoor and
// high-speed outdoor passes while exposing short RF packet bursts at their true 40-80 ms width.
func (d *ChannelDetector) measurePassHoldAndArea(enterThresholdDbm, effectiveExit float32) (holdMs, aboveEnterMs, aboveEnterAreaDbSec, areaDbSec float64) {
	pts := d.passMedSamples
	if len(pts) < 3 {
		pts = d.windowSamples
	}
	n := len(pts)
	if n < 2 {
		return 0, 0, 0, 0
	}

	var firstExitUs, lastExitUs uint64
	hasExitSpan := false

	for i := 1; i < n; i++ {
		p0 := pts[i-1]
		p1 := pts[i]
		if p1.timestampUs <= p0.timestampUs {
			continue
		}
		dtUs := float64(p1.timestampUs - p0.timestampUs)
		if dtUs > 120_000 {
			dtUs = 120_000
		}
		dtMs := dtUs / 1000.0
		dtSec := dtUs / 1e6

		// Track first rising crossing and last falling crossing of effectiveExit.
		if p0.rssiDbm >= effectiveExit || p1.rssiDbm >= effectiveExit {
			segStartUs := p0.timestampUs
			if p0.rssiDbm < effectiveExit && p1.rssiDbm >= effectiveExit {
				span := float64(p1.rssiDbm - p0.rssiDbm)
				if span > 1e-4 {
					frac := float64(effectiveExit-p0.rssiDbm) / span
					segStartUs = p0.timestampUs + uint64(dtUs*frac)
				}
			}
			segEndUs := p1.timestampUs
			if p0.rssiDbm >= effectiveExit && p1.rssiDbm < effectiveExit {
				span := float64(p0.rssiDbm - p1.rssiDbm)
				if span > 1e-4 {
					frac := float64(p0.rssiDbm-effectiveExit) / span
					segEndUs = p0.timestampUs + uint64(dtUs*frac)
				}
			}
			if !hasExitSpan {
				firstExitUs = segStartUs
				lastExitUs = segEndUs
				hasExitSpan = true
			} else {
				if segStartUs < firstExitUs {
					firstExitUs = segStartUs
				}
				if segEndUs > lastExitUs {
					lastExitUs = segEndUs
				}
			}
		}

		// Linearly interpolated time above enterThresholdDbm.
		if p0.rssiDbm >= enterThresholdDbm && p1.rssiDbm >= enterThresholdDbm {
			aboveEnterMs += dtMs
		} else if p0.rssiDbm >= enterThresholdDbm && p1.rssiDbm < enterThresholdDbm {
			span := float64(p0.rssiDbm - p1.rssiDbm)
			if span > 1e-4 {
				aboveEnterMs += dtMs * float64(p0.rssiDbm-enterThresholdDbm) / span
			}
		} else if p1.rssiDbm >= enterThresholdDbm && p0.rssiDbm < enterThresholdDbm {
			span := float64(p1.rssiDbm - p0.rssiDbm)
			if span > 1e-4 {
				aboveEnterMs += dtMs * float64(p1.rssiDbm-enterThresholdDbm) / span
			}
		}

		// Trapezoidal area above enterThresholdDbm and effectiveExit (dB*s).
		he0 := math.Max(0, float64(p0.rssiDbm-enterThresholdDbm))
		he1 := math.Max(0, float64(p1.rssiDbm-enterThresholdDbm))
		aboveEnterAreaDbSec += 0.5 * (he0 + he1) * dtSec

		h0 := math.Max(0, float64(p0.rssiDbm-effectiveExit))
		h1 := math.Max(0, float64(p1.rssiDbm-effectiveExit))
		areaDbSec += 0.5 * (h0 + h1) * dtSec
	}

	if hasExitSpan && lastExitUs > firstExitUs {
		holdMs = float64(lastExitUs-firstExitUs) / 1000.0
	}
	if holdMs < aboveEnterMs {
		holdMs = aboveEnterMs
	}
	return math.Round(holdMs*10) / 10,
		math.Round(aboveEnterMs*10) / 10,
		math.Round(aboveEnterAreaDbSec*100) / 100,
		math.Round(areaDbSec*100) / 100
}

// hasAbruptStepUp reports whether `passMedSamples` began from thermal noise (<= -87.5 dBm) with a
// non-physical >= 20 dB step-on jump in <= 85 ms (characteristic of a 5 GHz Wi-Fi TXOP burst).
func (d *ChannelDetector) hasAbruptStepUp() bool {
	pts := d.passMedSamples
	n := len(pts)
	if n < 5 {
		return false
	}
	quietCount := 0
	lastQuietIdx := -1
	for i := 0; i < n && i < prePassRingCap; i++ {
		if i > 0 && pts[i].timestampUs-pts[i-1].timestampUs > 35_000 {
			return false
		}
		if pts[i].rssiDbm <= -87.5 {
			quietCount++
			lastQuietIdx = i
		} else {
			break
		}
	}
	if quietCount < 2 || lastQuietIdx < 1 {
		return false
	}
	baseDbm := pts[lastQuietIdx].rssiDbm
	for i := lastQuietIdx + 1; i < n; i++ {
		if pts[i].timestampUs-pts[lastQuietIdx].timestampUs > 85_000 {
			break
		}
		if pts[i].rssiDbm >= baseDbm+20.0 {
			return true
		}
	}
	return false
}

// isRectangularStepBurst detects a 5 GHz Wi-Fi TXOP / digital packet burst on an unused FPV
// channel: the channel sits at dead thermal receiver noise (<= -87.5 dBm, no VTX carrier) right up
// to the burst, steps up >= 20 dB in <= 80 ms (> 250 mph impossible inverse-square approach), and
// steps back down >= 18 dB to thermal noise on exit without a physical departure skirt.
func (d *ChannelDetector) isRectangularStepBurst() bool {
	pts := d.passMedSamples
	n := len(pts)
	if n < 6 {
		return false
	}
	// Require fine hardware sample cadence (<= 30 ms spacing = 50/100 Hz) in the pre-entry samples
	// and >= 3 consecutive thermal-noise samples <= -87.5 dBm before the rising step.
	quietCount := 0
	lastQuietIdx := -1
	for i := 0; i < n && i < prePassRingCap; i++ {
		if i > 0 && pts[i].timestampUs-pts[i-1].timestampUs > 35_000 {
			return false
		}
		if pts[i].rssiDbm <= -87.5 {
			quietCount++
			lastQuietIdx = i
		} else {
			break
		}
	}
	if quietCount < 2 || lastQuietIdx < 1 {
		return false
	}
	baseDbm := pts[lastQuietIdx].rssiDbm
	// Find first sample reaching >= baseDbm + 20 dB (step-on transmitter key-up).
	stepUpIdx := -1
	for i := lastQuietIdx + 1; i < n; i++ {
		if pts[i].rssiDbm >= baseDbm+20.0 {
			stepUpIdx = i
			break
		}
	}
	if stepUpIdx < 0 || pts[stepUpIdx].timestampUs-pts[lastQuietIdx].timestampUs > 85_000 {
		return false
	}
	// Check abrupt step-off at the end of the burst (back down <= -85.0 dBm within <= 100 ms of a high sample).
	endDbm := pts[n-1].rssiDbm
	if endDbm > -85.0 {
		return false
	}
	for i := n - 2; i >= stepUpIdx; i-- {
		if pts[n-1].timestampUs-pts[i].timestampUs > 105_000 {
			break
		}
		if pts[i].rssiDbm >= endDbm+18.0 {
			return true
		}
	}
	return false
}
