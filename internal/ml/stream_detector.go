package ml

import (
	"math"

	"slaprf/internal/domain"
	"slaprf/internal/dsp"
)

const (
	ringWinSize      = 29 // [-14..+14] around center index 14 (280 ms lookahead)
	maxLiveEmbedHist = 9000 // 3 minutes at 50 Hz per active (gate, pilot)
)

type evalSlot struct {
	tsUs     uint64
	prob     float32
	dtMs     float32
	medRssi  float32
	floorDbm float32
}

type excSample struct {
	tsUs    uint64
	rssiDbm float32
	floor   float32
}

const zeroPhasePeakTauUs = 45_000.0

// StreamDetector runs causal 50 Hz (20 ms) 1D TCN crossing detection in real time (`< 15 us`/step)
// with a 280 ms post-peak lookahead, optional live 24-weight per-gate fine-tuning head, and a
// rolling L3 embedding history buffer for `< 5 ms` post-lap online adaptation.
type StreamDetector struct {
	gateID    uint8
	slotIndex int
	model     *TCN

	norm         FeatureNormalizer
	smoothedRSSI float32
	hasSmoothed  bool
	prevRawTsUs  uint64

	nextGridUs   uint64
	binHasSample bool
	binMaxRssi   float32
	binMaxEnv    float32
	binFloor     float32
	lastRssi     float32
	lastEnv      float32
	lastFloor    float32
	lastRawTsUs  uint64

	featRing  [ringWinSize][InputChannels]float32
	medRing   [ringWinSize]float32
	envRing   [ringWinSize]float32
	floorRing [ringWinSize]float32
	tsRing    [ringWinSize]uint64
	ringCount int

	// 7-step sliding probability history for symmetric +-3 step (+-60 ms) causal NMS
	probHist         [7]evalSlot
	probCount        int
	rearmScannedInit bool

	// Thresholded excursion state (`enterDbm < 0`): tracks the full Enter -> Peak -> Turnover/Exit
	// pass window so AI confirmation (`prob >= DetectProbThreshold`) gates the excursion while the
	// crossing timestamp is anchored to the true zero-phase physical peak rather than the rising edge.
	inExcursion        bool
	excEnterTs         uint64
	excPeakRssi        float32
	excPeakTs          uint64
	excPeakFloor       float32
	excMaxProb         float32
	excMaxProbTs       uint64
	excMaxProbDtMs     float32
	excSamples         []excSample
	awaitingBelowEnter bool
	typicalPeakRssi    float32
	prevTypicalPeak    float32

	hasCrossed        bool
	lastCrossingUs    uint64
	prevCrossed       bool
	prevCrossingUs    uint64
	awaitingRearm     bool
	prevAwaitingRearm bool

	embedHistory []EmbeddedStep
}

// NewStreamDetector creates a real-time 1D TCN detector for `(gateID, slotIndex)`.
func NewStreamDetector(gateID uint8, slotIndex int, model *TCN) *StreamDetector {
	if model == nil {
		model, _ = PretrainedBaseModel()
	}
	return &StreamDetector{
		gateID:       gateID,
		slotIndex:    slotIndex,
		model:        model,
		smoothedRSSI: -95.0,
	}
}

// SetModel hot-swaps the underlying TCN weights without losing lockout state.
func (d *StreamDetector) SetModel(model *TCN) {
	if model != nil {
		d.model = model
	}
}

// SmoothedRSSI returns the display-smoothed RSSI matching `ChannelDetector.SmoothedRSSI()`.
func (d *StreamDetector) SmoothedRSSI() float32 {
	return d.smoothedRSSI
}

// RearmIfBelow clears `awaitingRearm` when thresholds are adjusted while the live signal is already
// at or below the new exit threshold (matching `dsp.ChannelDetector.RearmIfBelow`).
func (d *StreamDetector) RearmIfBelow(exitThresholdDbm float32) {
	if !d.awaitingRearm {
		return
	}
	if exitThresholdDbm >= 0 || (d.hasSmoothed && d.smoothedRSSI <= exitThresholdDbm) {
		d.awaitingRearm = false
		return
	}
	startIdx := LookaheadSteps - 3
	if startIdx < 0 {
		startIdx = 0
	}
	for i := startIdx; i < d.ringCount; i++ {
		if d.envRing[i] <= exitThresholdDbm {
			d.awaitingRearm = false
			return
		}
	}
}

// RollbackRejectedSpike restores the prior crossing lockout when `crossing_rules` rejects a blip.
func (d *StreamDetector) RollbackRejectedSpike() {
	d.hasCrossed = d.prevCrossed
	d.lastCrossingUs = d.prevCrossingUs
	d.typicalPeakRssi = d.prevTypicalPeak
	d.awaitingRearm = false
	d.awaitingBelowEnter = false
}

// ResetSession clears session state and cached L3 embeddings when starting a new session/pack.
func (d *StreamDetector) ResetSession() {
	d.norm.Reset()
	d.hasSmoothed = false
	d.prevRawTsUs = 0
	d.nextGridUs = 0
	d.binHasSample = false
	d.ringCount = 0
	d.probCount = 0
	d.rearmScannedInit = false
	d.inExcursion = false
	d.excSamples = d.excSamples[:0]
	d.awaitingBelowEnter = false
	d.typicalPeakRssi = 0
	d.prevTypicalPeak = 0
	d.hasCrossed = false
	d.lastCrossingUs = 0
	d.prevCrossed = false
	d.prevCrossingUs = 0
	d.awaitingRearm = false
	d.prevAwaitingRearm = false
	d.embedHistory = d.embedHistory[:0]
}

// Embeddings returns the rolling session L3 embeddings for live 2-lap adaptation.
func (d *StreamDetector) Embeddings() []EmbeddedStep {
	return d.embedHistory
}

// ProcessSample ingests one raw hardware telemetry sample and returns a `*dsp.CrossingCandidate`
// if a crossing crest was just confirmed `280 ms` behind the live sample edge.
func (d *StreamDetector) ProcessSample(
	rawRSSIDbm float32,
	noiseFloorDbm float32,
	timestampUs uint64,
	enterThresholdDbm float32,
	exitThresholdDbm float32,
	minLockoutUs uint64,
	liveTune *domain.MLLiveGateTune,
) *dsp.CrossingCandidate {
	return d.processSampleInternal(rawRSSIDbm, 0, false, noiseFloorDbm, timestampUs, enterThresholdDbm, exitThresholdDbm, minLockoutUs, liveTune)
}

// ProcessSampleWithEnvelope ingests one raw hardware telemetry sample alongside the exact smoothed
// `plottedRSSIDbm` envelope rendered on `PilotRssiChart` (`ChannelDetector.SmoothedRSSI()`), so
// Enter/Exit threshold comparisons match the visible chart curve 1-for-1 while TCN features and
// zero-phase peak timestamp refinement still operate on un-lagged raw/median samples.
func (d *StreamDetector) ProcessSampleWithEnvelope(
	rawRSSIDbm float32,
	plottedRSSIDbm float32,
	noiseFloorDbm float32,
	timestampUs uint64,
	enterThresholdDbm float32,
	exitThresholdDbm float32,
	minLockoutUs uint64,
	liveTune *domain.MLLiveGateTune,
) *dsp.CrossingCandidate {
	return d.processSampleInternal(rawRSSIDbm, plottedRSSIDbm, true, noiseFloorDbm, timestampUs, enterThresholdDbm, exitThresholdDbm, minLockoutUs, liveTune)
}

func (d *StreamDetector) processSampleInternal(
	rawRSSIDbm float32,
	plottedRSSIDbm float32,
	hasPlottedEnv bool,
	noiseFloorDbm float32,
	timestampUs uint64,
	enterThresholdDbm float32,
	exitThresholdDbm float32,
	minLockoutUs uint64,
	liveTune *domain.MLLiveGateTune,
) *dsp.CrossingCandidate {
	if rawRSSIDbm <= -120.0 {
		d.smoothedRSSI = rawRSSIDbm
		d.hasSmoothed = false
		return nil
	}
	if noiseFloorDbm > -65.0 || noiseFloorDbm < -115.0 {
		noiseFloorDbm = -91.0
	}

	// Absorb small out-of-order BLE batch timestamp jitter (<= 1.5 s) into the current bin without
	// wiping the normalizer or 29-step lookahead ring!
	if d.hasSmoothed && timestampUs < d.prevRawTsUs && d.prevRawTsUs-timestampUs <= 1_500_000 {
		if !d.binHasSample || rawRSSIDbm > d.binMaxRssi {
			d.binMaxRssi = rawRSSIDbm
			if hasPlottedEnv {
				d.binMaxEnv = plottedRSSIDbm
			}
			d.binFloor = noiseFloorDbm
			d.binHasSample = true
		} else if hasPlottedEnv && plottedRSSIDbm > d.binMaxEnv {
			d.binMaxEnv = plottedRSSIDbm
		}
		return nil
	}

	// Maintain clean display EMA for live Signals chart curve
	if !d.hasSmoothed || timestampUs < d.prevRawTsUs || timestampUs-d.prevRawTsUs > 1_500_000 {
		var flushed *dsp.CrossingCandidate
		if d.hasSmoothed && timestampUs > d.prevRawTsUs {
			flushTs := d.nextGridUs
			if d.binHasSample {
				if cand := d.pushGridStep(flushTs, d.binMaxRssi, d.binMaxEnv, hasPlottedEnv, d.binFloor, enterThresholdDbm, exitThresholdDbm, minLockoutUs, liveTune); cand != nil {
					flushed = cand
				}
				d.lastRssi = d.binMaxRssi
				d.lastEnv = d.binMaxEnv
				d.lastFloor = d.binFloor
				d.binHasSample = false
				flushTs += StepUs
			}
			tailRssi := d.lastRssi
			tailEnv := d.lastEnv
			tailFloor := d.lastFloor
			for k := 0; k < LookaheadSteps+4; k++ {
				tailRssi = 0.55*tailRssi + 0.45*tailFloor
				tailEnv = 0.55*tailEnv + 0.45*tailFloor
				if cand := d.pushGridStep(flushTs, tailRssi, tailEnv, hasPlottedEnv, tailFloor, enterThresholdDbm, exitThresholdDbm, minLockoutUs, liveTune); cand != nil && flushed == nil {
					flushed = cand
				}
				flushTs += StepUs
			}
		}

		d.norm.Reset()
		if hasPlottedEnv {
			d.smoothedRSSI = plottedRSSIDbm
		} else {
			d.smoothedRSSI = rawRSSIDbm
		}
		d.hasSmoothed = true
		d.prevRawTsUs = timestampUs
		d.lastRawTsUs = timestampUs
		d.nextGridUs = timestampUs + StepUs
		d.binHasSample = false
		d.lastRssi = rawRSSIDbm
		d.lastEnv = d.smoothedRSSI
		d.lastFloor = noiseFloorDbm
		d.inExcursion = false
		d.excSamples = d.excSamples[:0]
		d.awaitingBelowEnter = false
		// Pre-fill left-side receptive field (`LookaheadSteps = 14`) with replicate edge padding
		// matching `TCN.forwardInto` so peaks right at stint start (t = 0..340 ms) are never dropped!
		initFeat, initMed, initFl := d.norm.Step(rawRSSIDbm, noiseFloorDbm)
		initEnv := initMed
		if hasPlottedEnv {
			initEnv = plottedRSSIDbm
		}
		for i := 0; i < LookaheadSteps; i++ {
			d.featRing[i] = initFeat
			d.medRing[i] = initMed
			d.envRing[i] = initEnv
			d.floorRing[i] = initFl
			if timestampUs > uint64(LookaheadSteps-i)*StepUs {
				d.tsRing[i] = timestampUs - uint64(LookaheadSteps-i)*StepUs
			} else {
				d.tsRing[i] = timestampUs
			}
		}
		d.featRing[LookaheadSteps] = initFeat
		d.medRing[LookaheadSteps] = initMed
		d.envRing[LookaheadSteps] = initEnv
		d.floorRing[LookaheadSteps] = initFl
		d.tsRing[LookaheadSteps] = timestampUs
		d.ringCount = LookaheadSteps + 1
		d.probCount = 0
		d.rearmScannedInit = false
		if d.awaitingRearm {
			effEx := exitThresholdDbm
			if enterThresholdDbm < 0 && (effEx >= 0 || effEx > enterThresholdDbm-2.0) {
				effEx = enterThresholdDbm - 6.0
			}
			if enterThresholdDbm >= 0 || initEnv <= effEx {
				d.awaitingRearm = false
			}
		}
		return flushed
	}

	dtUs := timestampUs - d.prevRawTsUs
	d.prevRawTsUs = timestampUs
	if hasPlottedEnv {
		d.smoothedRSSI = plottedRSSIDbm
	} else {
		alpha := float32(1.0 - math.Exp(-float64(dtUs)/38_000.0))
		d.smoothedRSSI += alpha * (rawRSSIDbm - d.smoothedRSSI)
	}

	// Accumulate max RSSI inside current 20 ms bin (so 100 Hz Spokes preserve full peak height)
	if !d.binHasSample {
		d.binMaxRssi = rawRSSIDbm
		d.binMaxEnv = d.smoothedRSSI
		d.binFloor = noiseFloorDbm
		d.binHasSample = true
	} else {
		if rawRSSIDbm > d.binMaxRssi {
			d.binMaxRssi = rawRSSIDbm
			d.binFloor = noiseFloorDbm
		}
		if d.smoothedRSSI > d.binMaxEnv {
			d.binMaxEnv = d.smoothedRSSI
		}
	}

	var emitted *dsp.CrossingCandidate
	if timestampUs >= d.nextGridUs {
		anchorTs := d.lastRawTsUs
		anchorRssi := d.lastRssi
		anchorEnv := d.lastEnv
		anchorFloor := d.lastFloor
		spanUs := float64(0)
		if timestampUs > anchorTs {
			spanUs = float64(timestampUs - anchorTs)
		}
		stepsGuard := 0
		for timestampUs >= d.nextGridUs && stepsGuard < 80 {
			stepsGuard++
			gridTs := d.nextGridUs
			d.nextGridUs += StepUs
			var stepRssi, stepEnv, stepFloor float32
			if timestampUs < d.nextGridUs && d.binHasSample {
				stepRssi = d.binMaxRssi
				stepEnv = d.binMaxEnv
				stepFloor = d.binFloor
				d.binHasSample = false
			} else if spanUs > 0 && gridTs > anchorTs {
				frac := float32(math.Min(1.0, float64(gridTs-anchorTs)/spanUs))
				stepRssi = anchorRssi + frac*(rawRSSIDbm-anchorRssi)
				stepEnv = anchorEnv + frac*(d.smoothedRSSI-anchorEnv)
				stepFloor = anchorFloor + frac*(noiseFloorDbm-anchorFloor)
			} else {
				stepRssi = anchorRssi
				stepEnv = anchorEnv
				stepFloor = anchorFloor
			}
			d.lastRssi = stepRssi
			d.lastEnv = stepEnv
			d.lastFloor = stepFloor
			d.lastRawTsUs = gridTs
			if cand := d.pushGridStep(gridTs, stepRssi, stepEnv, hasPlottedEnv, stepFloor, enterThresholdDbm, exitThresholdDbm, minLockoutUs, liveTune); cand != nil {
				emitted = cand
			}
		}
		d.binHasSample = false
		if timestampUs >= d.nextGridUs {
			d.nextGridUs = timestampUs + StepUs
		}
	}
	return emitted
}

func (d *StreamDetector) pushGridStep(
	gridTsUs uint64,
	rssiDbm float32,
	plottedEnvDbm float32,
	hasPlottedEnv bool,
	floorDbm float32,
	enterDbm float32,
	exitDbm float32,
	minLockoutUs uint64,
	liveTune *domain.MLLiveGateTune,
) *dsp.CrossingCandidate {
	feat, med, fl := d.norm.Step(rssiDbm, floorDbm)
	env := med
	if hasPlottedEnv {
		env = plottedEnvDbm
	}

	if d.ringCount < ringWinSize {
		idx := d.ringCount
		d.featRing[idx] = feat
		d.medRing[idx] = med
		d.envRing[idx] = env
		d.floorRing[idx] = fl
		d.tsRing[idx] = gridTsUs
		d.ringCount++
		if d.ringCount < ringWinSize {
			return nil
		}
	} else {
		copy(d.featRing[:], d.featRing[1:])
		copy(d.medRing[:], d.medRing[1:])
		copy(d.envRing[:], d.envRing[1:])
		copy(d.floorRing[:], d.floorRing[1:])
		copy(d.tsRing[:], d.tsRing[1:])
		d.featRing[ringWinSize-1] = feat
		d.medRing[ringWinSize-1] = med
		d.envRing[ringWinSize-1] = env
		d.floorRing[ringWinSize-1] = fl
		d.tsRing[ringWinSize-1] = gridTsUs
	}

	// Center index 14 is `gridTsUs - 14*20ms = gridTsUs - 280ms`!
	var customW *[HiddenDim]float32
	var customB float32
	useCustom := false
	if liveTune != nil {
		customW = &liveTune.Weights
		customB = liveTune.Bias
		useCustom = true
	}
	prob, dtMs, emb := d.model.EvalWindow29(&d.featRing, customW, customB, useCustom)
	centerTs := d.tsRing[LookaheadSteps]
	centerMed := d.medRing[LookaheadSteps]
	centerFloor := d.floorRing[LookaheadSteps]

	// Append embedding to rolling history for live 2-lap fine-tuning
	if len(d.embedHistory) >= maxLiveEmbedHist {
		drop := maxLiveEmbedHist / 4
		copy(d.embedHistory, d.embedHistory[drop:])
		d.embedHistory = d.embedHistory[:len(d.embedHistory)-drop]
	}
	d.embedHistory = append(d.embedHistory, EmbeddedStep{
		TimestampUs: centerTs,
		MedRSSIDbm:  centerMed,
		FloorDbm:    centerFloor,
		Embed:       emb,
	})

	slot := evalSlot{
		tsUs:     centerTs,
		prob:     prob,
		dtMs:     dtMs,
		medRssi:  centerMed,
		floorDbm: centerFloor,
	}
	if d.probCount < 7 {
		d.probHist[d.probCount] = slot
		d.probCount++
	} else {
		copy(d.probHist[:], d.probHist[1:])
		d.probHist[6] = slot
	}

	if enterDbm < 0 {
		return d.pushThresholdedStep(centerTs, centerMed, centerFloor, prob, dtMs, enterDbm, exitDbm, minLockoutUs)
	}
	if d.probCount < 7 {
		return nil
	}

	// Unthresholded mode (`enterDbm >= 0`, used by offline `BenchmarkTraces`):
	// evaluate center of 7-step NMS buffer (index 3 -> +-60 ms local maximum check).
	d.awaitingRearm = false
	cand := d.probHist[3]
	if cand.prob < DetectProbThreshold {
		return nil
	}
	for k := 0; k < 7; k++ {
		if k == 3 {
			continue
		}
		if d.probHist[k].prob > cand.prob || (k < 3 && d.probHist[k].prob == cand.prob) {
			return nil
		}
	}

	// Compute physical peak RSSI around `cand` (`d.medRing[11]`, `[-100ms..+120ms]`)
	peakRssi := cand.medRssi
	for i := 6; i <= 17; i++ {
		if d.medRing[i] > peakRssi {
			peakRssi = d.medRing[i]
		}
	}
	if peakRssi < cand.floorDbm+7.5 {
		return nil
	}

	refinedInt := int64(cand.tsUs) + int64(math.Round(float64(cand.dtMs)*1000.0))
	if refinedInt < 0 {
		refinedInt = 0
	}
	refinedTs := uint64(refinedInt)
	if d.hasCrossed && refinedTs <= d.lastCrossingUs+minLockoutUs {
		return nil
	}

	d.prevCrossed = d.hasCrossed
	d.prevCrossingUs = d.lastCrossingUs
	d.prevAwaitingRearm = d.awaitingRearm
	d.prevTypicalPeak = d.typicalPeakRssi
	d.hasCrossed = true
	d.lastCrossingUs = refinedTs

	// Compute pass shape descriptors so downstream `crossing_rules` & analytics work seamlessly
	refEnter := peakRssi - 8.0
	refExit := refEnter - 6.0
	var above6Steps, aboveEnterSteps, aboveExitSteps int
	var aboveEnterArea, passArea float64
	for i := 0; i < ringWinSize; i++ {
		v := d.medRing[i]
		if v >= peakRssi-6.0 {
			above6Steps++
		}
		if v >= refEnter {
			aboveEnterSteps++
			aboveEnterArea += float64(v-refEnter) * 0.02
		}
		if v >= refExit {
			aboveExitSteps++
			passArea += float64(v-refExit) * 0.02
		}
	}
	beamwidthMs := math.Max(120.0, float64(above6Steps)*20.0)
	speedMph := math.Max(8.0, math.Min(65.0, 8000.0/beamwidthMs))
	holdMs := math.Max(beamwidthMs, float64(aboveExitSteps)*20.0)
	aboveEnterMs := math.Max(140.0, float64(aboveEnterSteps)*20.0)
	if aboveEnterArea < 1.5 {
		aboveEnterArea = math.Max(1.5, float64(peakRssi-cand.floorDbm)*0.08)
	}
	if passArea < aboveEnterArea {
		passArea = aboveEnterArea * 1.6
	}
	laprfHeight := float32(math.Max(400, math.Min(3900, float64(peakRssi+95.0)*46.0)))

	return &dsp.CrossingCandidate{
		GateID:              d.gateID,
		SlotIndex:           d.slotIndex,
		TimestampUs:         refinedTs,
		PeakRSSIDbm:         peakRssi,
		LapRFPeakHeight:     laprfHeight,
		BeamwidthMs:         beamwidthMs,
		EstimatedSpeedMph:   math.Round(speedMph*10) / 10,
		HoldMs:              holdMs,
		AboveEnterMs:        aboveEnterMs,
		AboveEnterAreaDbSec: math.Round(aboveEnterArea*100) / 100,
		PassAreaDbSec:       math.Round(passArea*100) / 100,
		IsStepBurst:         false,
	}
}

func medCenterTimestampUs(gridTsUs uint64) uint64 {
	if gridTsUs >= StepUs {
		return gridTsUs - StepUs
	}
	return gridTsUs
}

// pushThresholdedStep implements two-layer AI + Enter/Exit Schmitt hysteresis crossing confirmation:
//  1. Tracks each excursion from `>= effEnter` through its full physical crest until the signal
//     exits `<= effExit` (or satisfies post-peak turnover with no higher sample in the 280 ms
//     lookahead ring), preventing rising-slope multipath ripples at the Enter line from firing early.
//  2. Requires the 1D-TCN neural detector (`excMaxProb >= DetectProbThreshold`) to confirm that the
//     excursion contains a genuine crossing waveform.
//  3. Refines the crossing timestamp to the true physical peak of the excursion via zero-phase
//     forward-backward smoothing and top-plateau squared-excess centroid (matching `ChannelDetector`).
func (d *StreamDetector) pushThresholdedStep(
	centerGridTs uint64,
	centerMed float32,
	centerFloor float32,
	prob float32,
	dtMs float32,
	enterDbm float32,
	exitDbm float32,
	minLockoutUs uint64,
) *dsp.CrossingCandidate {
	effEnter := enterDbm
	effExit := exitDbm
	if effExit >= 0 || effExit > effEnter-2.0 {
		effExit = effEnter - 6.0
	}

	centerMedTs := medCenterTimestampUs(centerGridTs)
	centerEnv := d.envRing[LookaheadSteps]
	liveMedTs := medCenterTimestampUs(d.tsRing[ringWinSize-1])
	liveEnv := d.envRing[ringWinSize-1]

	if !d.rearmScannedInit {
		d.rearmScannedInit = true
		if d.awaitingRearm {
			for i := 0; i <= LookaheadSteps; i++ {
				if d.envRing[i] <= effExit {
					d.awaitingRearm = false
					break
				}
			}
		}
	} else if !d.inExcursion && d.awaitingRearm && centerEnv <= effExit {
		d.awaitingRearm = false
	}
	if d.awaitingBelowEnter && centerEnv < effEnter {
		d.awaitingBelowEnter = false
	}

	if !d.inExcursion {
		if d.awaitingRearm || d.awaitingBelowEnter || centerEnv < effEnter {
			return nil
		}
		d.inExcursion = true
		d.excEnterTs = centerMedTs
		d.excPeakRssi = centerEnv
		d.excPeakTs = centerMedTs
		d.excPeakFloor = centerFloor
		d.excMaxProb = prob
		d.excMaxProbTs = centerGridTs
		d.excMaxProbDtMs = dtMs
		d.excSamples = d.excSamples[:0]

		startPre := LookaheadSteps - 5
		if startPre < 0 {
			startPre = 0
		}
		for i := startPre; i < LookaheadSteps; i++ {
			d.excSamples = append(d.excSamples, excSample{
				tsUs:    medCenterTimestampUs(d.tsRing[i]),
				rssiDbm: d.medRing[i],
				floor:   d.floorRing[i],
			})
		}
		for k := 0; k < d.probCount-1; k++ {
			ps := d.probHist[k]
			if centerGridTs >= ps.tsUs && centerGridTs-ps.tsUs <= 4*StepUs && ps.prob > d.excMaxProb {
				d.excMaxProb = ps.prob
				d.excMaxProbTs = ps.tsUs
				d.excMaxProbDtMs = ps.dtMs
			}
		}
		d.excSamples = append(d.excSamples, excSample{
			tsUs:    centerMedTs,
			rssiDbm: centerMed,
			floor:   centerFloor,
		})
	} else {
		if len(d.excSamples) < 750 {
			d.excSamples = append(d.excSamples, excSample{
				tsUs:    centerMedTs,
				rssiDbm: centerMed,
				floor:   centerFloor,
			})
		}
		if centerEnv > d.excPeakRssi {
			d.excPeakRssi = centerEnv
			d.excPeakTs = centerMedTs
			d.excPeakFloor = centerFloor
		}
		if prob > d.excMaxProb {
			d.excMaxProb = prob
			d.excMaxProbTs = centerGridTs
			d.excMaxProbDtMs = dtMs
		}
	}

	// Never close an excursion while a higher plotted peak is already visible in the 280 ms lookahead ring.
	for i := LookaheadSteps + 1; i < ringWinSize; i++ {
		if d.envRing[i] > d.excPeakRssi {
			return nil
		}
	}

	exitedAtCenter := centerEnv <= effExit
	exitedEarly := false
	if !exitedAtCenter && centerMedTs >= d.excPeakTs+3*StepUs {
		nonRising := liveEnv <= d.envRing[ringWinSize-3]+0.5
		dropFromPeak := d.excPeakRssi - liveEnv
		strongEnoughForEarly := d.typicalPeakRssi == 0 ||
			d.excPeakRssi >= d.typicalPeakRssi-8.0 ||
			d.excPeakRssi >= effEnter+10.0
		if liveEnv <= effExit && nonRising {
			exitedEarly = true
		} else if d.excPeakRssi >= effEnter+5.0 &&
			strongEnoughForEarly &&
			liveMedTs >= d.excEnterTs+240_000 &&
			liveMedTs >= d.excPeakTs+260_000 &&
			((liveEnv <= effEnter && dropFromPeak >= 6.0 && nonRising) ||
				(dropFromPeak >= 9.0 && nonRising) ||
				dropFromPeak >= 13.0) {
			exitedEarly = true
		} else if liveEnv <= effEnter-3.0 && dropFromPeak >= 10.0 && liveMedTs >= d.excPeakTs+500_000 {
			exitedEarly = true
		}
	}
	if !exitedAtCenter && !exitedEarly && liveMedTs > d.excEnterTs+8_000_000 {
		if d.excPeakRssi >= effEnter+3.0 && liveEnv <= effEnter-2.0 && (d.excPeakRssi-liveEnv) >= 6.0 {
			exitedEarly = true
		} else if liveMedTs > d.excEnterTs+14_000_000 {
			d.inExcursion = false
			d.excSamples = d.excSamples[:0]
			d.awaitingBelowEnter = centerEnv >= effEnter
			return nil
		}
	}
	if !exitedAtCenter && !exitedEarly {
		return nil
	}

	d.inExcursion = false
	fullPts := d.excSamples
	for i := LookaheadSteps + 1; i < ringWinSize; i++ {
		fullPts = append(fullPts, excSample{
			tsUs:    medCenterTimestampUs(d.tsRing[i]),
			rssiDbm: d.medRing[i],
			floor:   d.floorRing[i],
		})
		if d.envRing[i] <= effExit {
			break
		}
	}

	// Both layers must agree:
	//   Layer 1 (AI 1D-TCN): `excMaxProb >= DetectProbThreshold`
	//   Layer 2 (Enter/Exit hysteresis + SNR on plotted curve): `excPeakRssi >= effEnter` and `>= floor + 7.5 dB`
	if d.excPeakRssi < effEnter || d.excPeakRssi < d.excPeakFloor+7.5 || d.excMaxProb < DetectProbThreshold {
		d.excSamples = d.excSamples[:0]
		d.awaitingBelowEnter = centerEnv >= effEnter
		return nil
	}

	refinedTs, _ := refineExcursionPeak(fullPts, d.excPeakTs, d.excPeakRssi)
	peakRssi := d.excPeakRssi

	if d.hasCrossed && refinedTs <= d.lastCrossingUs+minLockoutUs {
		d.excSamples = d.excSamples[:0]
		d.awaitingRearm = !exitedAtCenter
		return nil
	}

	d.prevCrossed = d.hasCrossed
	d.prevCrossingUs = d.lastCrossingUs
	d.prevAwaitingRearm = d.awaitingRearm
	d.prevTypicalPeak = d.typicalPeakRssi
	d.hasCrossed = true
	d.lastCrossingUs = refinedTs
	d.awaitingRearm = !exitedAtCenter
	if d.typicalPeakRssi == 0 {
		d.typicalPeakRssi = peakRssi
	} else {
		d.typicalPeakRssi = 0.7*d.typicalPeakRssi + 0.3*peakRssi
	}

	var above6Steps, aboveEnterSteps, aboveExitSteps int
	var aboveEnterArea, passArea float64
	for i := range fullPts {
		v := fullPts[i].rssiDbm
		if v >= peakRssi-6.0 {
			above6Steps++
		}
		if v >= effEnter {
			aboveEnterSteps++
			aboveEnterArea += float64(v-effEnter) * 0.02
		}
		if v >= effExit {
			aboveExitSteps++
			passArea += float64(v-effExit) * 0.02
		}
	}
	beamwidthMs := math.Max(120.0, float64(above6Steps)*20.0)
	speedMph := math.Max(8.0, math.Min(65.0, 8000.0/beamwidthMs))
	holdMs := math.Max(beamwidthMs, float64(aboveExitSteps)*20.0)
	aboveEnterMs := math.Max(60.0, float64(aboveEnterSteps)*20.0)
	if aboveEnterArea < 0.5 {
		aboveEnterArea = math.Max(0.5, float64(peakRssi-d.excPeakFloor)*0.05)
	}
	if passArea < aboveEnterArea {
		passArea = aboveEnterArea * 1.4
	}
	laprfHeight := float32(math.Max(400, math.Min(3900, float64(peakRssi+95.0)*46.0)))
	d.excSamples = d.excSamples[:0]

	return &dsp.CrossingCandidate{
		GateID:              d.gateID,
		SlotIndex:           d.slotIndex,
		TimestampUs:         refinedTs,
		PeakRSSIDbm:         peakRssi,
		LapRFPeakHeight:     laprfHeight,
		BeamwidthMs:         beamwidthMs,
		EstimatedSpeedMph:   math.Round(speedMph*10) / 10,
		HoldMs:              holdMs,
		AboveEnterMs:        aboveEnterMs,
		AboveEnterAreaDbSec: math.Round(aboveEnterArea*100) / 100,
		PassAreaDbSec:       math.Round(passArea*100) / 100,
		IsStepBurst:         false,
	}
}

// refineExcursionPeak runs a zero-phase forward-backward (filtfilt) pass over the buffered
// median samples of the crossing and computes the squared-excess centroid across the top
// 2.0 dB peak plateau (matching `dsp.ChannelDetector.refineCrossingPeak`).
func refineExcursionPeak(pts []excSample, fallbackTs uint64, fallbackPeak float32) (uint64, float32) {
	n := len(pts)
	if n < 3 {
		return fallbackTs, fallbackPeak
	}

	fwd := make([]float64, n)
	fwd[0] = float64(pts[0].rssiDbm)
	for i := 1; i < n; i++ {
		var dt float64
		if pts[i].tsUs > pts[i-1].tsUs {
			dt = float64(pts[i].tsUs - pts[i-1].tsUs)
		}
		if dt < 1_000 {
			dt = 1_000
		} else if dt > 100_000 {
			dt = 100_000
		}
		a := 1.0 - math.Exp(-dt/zeroPhasePeakTauUs)
		fwd[i] = fwd[i-1] + a*(float64(pts[i].rssiDbm)-fwd[i-1])
	}

	zp := make([]float64, n)
	zp[n-1] = fwd[n-1]
	maxIdx := n - 1
	maxVal := zp[n-1]
	for i := n - 2; i >= 0; i-- {
		var dt float64
		if pts[i+1].tsUs > pts[i].tsUs {
			dt = float64(pts[i+1].tsUs - pts[i].tsUs)
		}
		if dt < 1_000 {
			dt = 1_000
		} else if dt > 100_000 {
			dt = 100_000
		}
		a := 1.0 - math.Exp(-dt/zeroPhasePeakTauUs)
		zp[i] = zp[i+1] + a*(fwd[i]-zp[i+1])
		if zp[i] > maxVal {
			maxVal = zp[i]
			maxIdx = i
		}
	}

	const plateauCapDb = 2.0
	const weightBaseDb = 2.2
	const maxSpanFromPeakUs = 600_000

	peakTs := pts[maxIdx].tsUs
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
		if pts[i].tsUs > peakTs {
			dist = pts[i].tsUs - peakTs
		} else {
			dist = peakTs - pts[i].tsUs
		}
		if dist > maxSpanFromPeakUs {
			continue
		}
		excess := zp[i] - base
		w := excess * excess
		sumW += w
		sumWT += w * (float64(pts[i].tsUs) - tRef)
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
			if delta >= 0 && pts[maxIdx+1].tsUs > pts[maxIdx].tsUs {
				dt := float64(pts[maxIdx+1].tsUs - pts[maxIdx].tsUs)
				return peakTs + uint64(math.Round(delta*dt)), float32(maxVal)
			} else if delta < 0 && pts[maxIdx].tsUs > pts[maxIdx-1].tsUs {
				dt := float64(pts[maxIdx].tsUs - pts[maxIdx-1].tsUs)
				off := uint64(math.Round(-delta * dt))
				if peakTs > off {
					return peakTs - off, float32(maxVal)
				}
			}
		}
		return peakTs, float32(maxVal)
	}

	if sumW > 0 {
		refined := int64(math.Round(tRef + sumWT/sumW))
		if refined > 0 {
			return uint64(refined), float32(maxVal)
		}
	}
	return peakTs, float32(maxVal)
}
