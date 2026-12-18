package tracker

import (
	"fmt"
	"math"
	"sync"

	"slaprf/internal/domain"
)

// BenchmarkReferenceTelemetryTimerID is the reserved `TimerTelemetryFrame.TimerID` used to stream
// the co-located Reference timer's ("Timer B") 50 Hz RSSI trace alongside Primary Gate 1 without
// colliding with physical timer IDs (1..16) or course gate IDs.
const BenchmarkReferenceTelemetryTimerID uint8 = 254

const maxBenchmarkPairs = 600

// BenchmarkConfig persists the desktop-only Timer Benchmark configuration.
type BenchmarkConfig struct {
	Enabled       bool                      `json:"enabled"`
	ReferenceMode domain.TimingHardwareMode `json:"referenceMode"`
}

// BenchmarkPassPair records one co-located Start/Finish crossing comparison between Timer A
// (Primary) and Timer B (Reference) for a single pilot slot.
type BenchmarkPassPair struct {
	PairID          uint64   `json:"pairId"`
	SlotIndex       int      `json:"slotIndex"`
	Callsign        string   `json:"callsign"`
	Color           string   `json:"color"`
	ChannelLabel    string   `json:"channelLabel"`
	PassNumber      int      `json:"passNumber"` // 1 = Holeshot, 2 = Lap 1, ...
	LapNumber       int      `json:"lapNumber"`  // 0 = Holeshot, 1 = Lap 1, ...
	Status          string   `json:"status"`     // "matched" | "only_a" | "only_b"
	PrimaryTimeUs   uint64   `json:"primaryTimeUs,omitempty"`
	ReferenceTimeUs uint64   `json:"referenceTimeUs,omitempty"`
	PrimaryPeak     float32  `json:"primaryPeak,omitempty"`
	ReferencePeak   float32  `json:"referencePeak,omitempty"`
	PrimaryLapSec   float64  `json:"primaryLapSec,omitempty"`
	ReferenceLapSec float64  `json:"referenceLapSec,omitempty"`
	LapDeltaMs      *float64 `json:"lapDeltaMs,omitempty"`
	TriggerDeltaMs  *float64 `json:"triggerDeltaMs,omitempty"`
}

// BenchmarkStats summarizes paired accuracy, jitter, and miss counts across recorded passes.
type BenchmarkStats struct {
	TotalEvents        int     `json:"totalEvents"`
	MatchedPasses      int     `json:"matchedPasses"`
	OnlyAPasses        int     `json:"onlyAPasses"`
	OnlyBPasses        int     `json:"onlyBPasses"`
	MatchedLaps        int     `json:"matchedLaps"`
	MeanLapDeltaMs     float64 `json:"meanLapDeltaMs"`
	StdLapDeltaMs      float64 `json:"stdLapDeltaMs"`
	MaxAbsLapDeltaMs   float64 `json:"maxAbsLapDeltaMs"`
	MeanTriggerDeltaMs float64 `json:"meanTriggerDeltaMs"`
}

// BenchmarkSnapshot is returned by `GET /v1/benchmark` and pushed on `"benchmark"` stream events.
type BenchmarkSnapshot struct {
	Enabled                   bool                   `json:"enabled"`
	PrimaryMode               domain.TimingHardwareMode `json:"primaryMode"`
	ReferenceMode             domain.TimingHardwareMode `json:"referenceMode"`
	PrimaryOnline             bool                   `json:"primaryOnline"`
	ReferenceOnline           bool                   `json:"referenceOnline"`
	PrimaryLabel              string                 `json:"primaryLabel"`
	ReferenceLabel            string                 `json:"referenceLabel"`
	ReferenceTelemetryTimerID uint8                  `json:"referenceTelemetryTimerId"`
	ReferencePilots           []domain.PilotSlot     `json:"referencePilots"`
	ReferenceGates            []domain.TrackGate     `json:"referenceGates"`
	Pairs                     []BenchmarkPassPair    `json:"pairs"`
	Stats                     BenchmarkStats         `json:"stats"`
	ByPilot                   map[int]BenchmarkStats `json:"byPilot"`
}

// BenchmarkCoordinator pairs co-located Start/Finish crossings between `primary` ("Timer A") and
// its synchronized shadow `ref` ("Timer B"), forwarding Timer B's 50 Hz telemetry on TimerID 254.
type BenchmarkCoordinator struct {
	primary *Engine
	ref     *Engine
	isSim   bool

	mu          sync.Mutex
	cfg         BenchmarkConfig
	nextID      uint64
	pairs       []BenchmarkPassPair
	simNoise    uint32
	simInPass   [domain.MaxPilotSlots]bool
	simPeakVal  [domain.MaxPilotSlots]float32
	simPeakUs   [domain.MaxPilotSlots]uint64
	simPassSeq  uint32
	onUpdate    func(BenchmarkSnapshot)
}

// NewBenchmarkCoordinator creates and wires a shadow reference coordinator onto `primary`.
func NewBenchmarkCoordinator(primary *Engine) *BenchmarkCoordinator {
	ref := NewShadowEngine(primary)
	defRef := DefaultComplementReferenceMode(primary.TimingHardwareMode())
	ref.SetTimingHardwareMode(defRef, ref.isSimEngine)
	ref.MirrorPilotsAndRulesFrom(primary)

	bc := &BenchmarkCoordinator{
		primary: primary,
		ref:     ref,
		isSim:   primary.isSimEngine,
		cfg: BenchmarkConfig{
			Enabled:       false,
			ReferenceMode: defRef,
		},
		pairs: []BenchmarkPassPair{},
	}

	primary.Subscribe(&benchmarkPrimarySub{bc: bc})
	ref.Subscribe(&benchmarkRefSub{bc: bc})
	return bc
}

// ManagerGroupKey identifies which singleton physical hardware manager owns `mode` so Primary and
// Reference never fight over the same physical connection pool.
func ManagerGroupKey(mode domain.TimingHardwareMode) string {
	switch domain.NormalizeTimingHardwareMode(mode) {
	case domain.HardwareModeSlapRF:
		return "slaprf_usb"
	case domain.HardwareModeSlapRFBLE:
		return "slaprf_ble"
	case domain.HardwareModeSlapRFNet, domain.HardwareModeSlapRFWiFi:
		return "slaprf_net"
	case domain.HardwareModeLapRF, domain.HardwareModeLapRFUSB:
		return "laprf"
	case domain.HardwareModeRotorHazard, domain.HardwareModeRotorHazardUSB:
		return "rotorhazard"
	case domain.HardwareModeFPVGate, domain.HardwareModeFPVGateUSBNet, domain.HardwareModeFPVGateUSB:
		return "fpvgate"
	default:
		return "slaprf_usb"
	}
}

// DefaultComplementReferenceMode picks a non-colliding Reference hardware mode (defaulting to
// `laprf` when Primary is not LapRF, or `slaprf` when Primary is LapRF).
func DefaultComplementReferenceMode(primaryMode domain.TimingHardwareMode) domain.TimingHardwareMode {
	if ManagerGroupKey(primaryMode) == "laprf" {
		return domain.HardwareModeSlapRF
	}
	return domain.HardwareModeLapRF
}

func (bc *BenchmarkCoordinator) RefEngine() *Engine {
	return bc.ref
}

func (bc *BenchmarkCoordinator) SetOnUpdate(fn func(BenchmarkSnapshot)) {
	bc.mu.Lock()
	bc.onUpdate = fn
	bc.mu.Unlock()
}

func (bc *BenchmarkCoordinator) Config() BenchmarkConfig {
	bc.mu.Lock()
	defer bc.mu.Unlock()
	return bc.cfg
}

func (bc *BenchmarkCoordinator) SetConfig(enabled *bool, refMode *domain.TimingHardwareMode) BenchmarkSnapshot {
	primMode := domain.NormalizeTimingHardwareMode(bc.primary.TimingHardwareMode())

	bc.mu.Lock()
	if enabled != nil {
		bc.cfg.Enabled = *enabled
	}
	if refMode != nil && *refMode != "" {
		norm := domain.NormalizeTimingHardwareMode(*refMode)
		bc.cfg.ReferenceMode = norm
	}
	if bc.cfg.ReferenceMode == "" {
		bc.cfg.ReferenceMode = DefaultComplementReferenceMode(primMode)
	}
	wantMode := bc.cfg.ReferenceMode
	isEnabled := bc.cfg.Enabled
	bc.mu.Unlock()

	if bc.ref.TimingHardwareMode() != wantMode {
		bc.ref.SetTimingHardwareMode(wantMode, bc.isSim)
	}
	bc.ref.MirrorPilotsAndRulesFrom(bc.primary)
	if isEnabled {
		bc.primary.EnsureSingleBenchmarkGate()
		if bc.isSim {
			bc.seedSimReferenceGate(wantMode)
		} else {
			bc.ref.EnsureSingleBenchmarkGate()
		}
	}

	snap := bc.Snapshot()
	bc.notify(snap)
	return snap
}

func (bc *BenchmarkCoordinator) seedSimReferenceGate(mode domain.TimingHardwareMode) {
	switch {
	case domain.IsLapRFMode(mode):
		bc.ref.EnsureLapRFTimerRegistered(2, "L1", 12100, true)
	case domain.IsRotorHazardMode(mode) || domain.IsFPVGateMode(mode):
		lbl := "R1"
		if domain.IsFPVGateMode(mode) {
			lbl = "F1"
		}
		bc.ref.EnsureRHTimerRegistered(2, lbl, true)
	default:
		_, _ = bc.ref.RegisterTimerHello("B4C50002", true, "H1")
		bc.ref.EnsureSingleBenchmarkGate()
	}
}

func (bc *BenchmarkCoordinator) UpdateThresholds(
	slotIndex int,
	enterDbm *float32,
	exitDbm *float32,
	laprfThr *float32,
	rhEnter *float32,
	rhExit *float32,
) BenchmarkSnapshot {
	bc.ref.UpdateBenchmarkPilotThresholds(slotIndex, enterDbm, exitDbm, laprfThr, rhEnter, rhExit)
	snap := bc.Snapshot()
	bc.notify(snap)
	return snap
}

func (bc *BenchmarkCoordinator) Reset() BenchmarkSnapshot {
	bc.mu.Lock()
	bc.pairs = []BenchmarkPassPair{}
	bc.nextID = 0
	bc.mu.Unlock()
	snap := bc.Snapshot()
	bc.notify(snap)
	return snap
}

// SwapRoles exchanges Primary ("Timer A") and Reference ("Timer B") hardware modes and clears
// accumulated pass pairs so subsequent A − B deltas reflect the new role assignment.
func (bc *BenchmarkCoordinator) SwapRoles() BenchmarkSnapshot {
	primMode := domain.NormalizeTimingHardwareMode(bc.primary.TimingHardwareMode())
	bc.mu.Lock()
	refMode := domain.NormalizeTimingHardwareMode(bc.cfg.ReferenceMode)
	bc.cfg.ReferenceMode = primMode
	bc.pairs = []BenchmarkPassPair{}
	bc.nextID = 0
	bc.mu.Unlock()

	if refMode != "" && bc.primary.TimingHardwareMode() != refMode {
		bc.primary.SetTimingHardwareMode(refMode, bc.isSim)
	}
	if primMode != "" && bc.ref.TimingHardwareMode() != primMode {
		bc.ref.SetTimingHardwareMode(primMode, bc.isSim)
	}
	bc.ref.MirrorPilotsAndRulesFrom(bc.primary)
	snap := bc.Snapshot()
	bc.notify(snap)
	return snap
}

func (bc *BenchmarkCoordinator) notify(snap BenchmarkSnapshot) {
	bc.mu.Lock()
	fn := bc.onUpdate
	bc.mu.Unlock()
	if fn != nil {
		fn(snap)
	}
}

func (bc *BenchmarkCoordinator) ensureNonCollidingMode() {
	primMode := domain.NormalizeTimingHardwareMode(bc.primary.TimingHardwareMode())
	bc.mu.Lock()
	curRef := bc.cfg.ReferenceMode
	enabled := bc.cfg.Enabled
	changed := false
	if curRef == "" {
		bc.cfg.ReferenceMode = DefaultComplementReferenceMode(primMode)
		curRef = bc.cfg.ReferenceMode
		changed = true
	}
	bc.mu.Unlock()
	if changed {
		bc.ref.SetTimingHardwareMode(curRef, bc.isSim)
		if enabled && bc.isSim {
			bc.seedSimReferenceGate(curRef)
		}
	}
}

func (bc *BenchmarkCoordinator) coincidenceWindowUs() int64 {
	rules := bc.primary.Rules()
	minLapUs := int64(math.Round(rules.MinLapSec * 1_000_000))
	win := int64(1_500_000) // 1.5 s default coincidence window
	if minLapUs > 400_000 && minLapUs*45/100 < win {
		win = minLapUs * 45 / 100
	}
	if win < 350_000 {
		win = 350_000
	}
	return win
}

func formatPilotChanShort(p domain.PilotSlot) string {
	if p.FrequencyMHz == 0 || p.Channel == 0 {
		return ""
	}
	bandCode := "R"
	switch p.Band {
	case 1:
		bandCode = "R"
	case 2:
		bandCode = "F"
	case 3:
		bandCode = "E"
	case 4:
		bandCode = "A"
	case 5:
		bandCode = "I"
	case 6:
		bandCode = "B"
	}
	return fmt.Sprintf("%s%d · %d", bandCode, p.Channel, p.FrequencyMHz)
}

func (bc *BenchmarkCoordinator) pilotMeta(slotIndex int) (callsign, color, chanLbl string) {
	pilots, _, _, _, _ := bc.primary.StateSnapshot()
	for _, p := range pilots {
		if p.SlotIndex == slotIndex {
			return p.Callsign, p.Color, formatPilotChanShort(p)
		}
	}
	return fmt.Sprintf("Pilot %d", slotIndex), "#38bdf8", ""
}

func (bc *BenchmarkCoordinator) isPrimaryStartFinishGate(gateID uint8) bool {
	_, gates, _, _, _ := bc.primary.StateSnapshot()
	if len(gates) == 0 {
		return gateID == 1
	}
	for _, g := range gates {
		if g.GateID == gateID {
			return g.Role == domain.GateRoleStartFinish || g.TrackOrder == 0
		}
	}
	return gateID == gates[0].GateID
}

func crossingNativePeak(mode domain.TimingHardwareMode, ev domain.GateCrossingEvent) float32 {
	if domain.IsLapRFMode(mode) && ev.LapRFPeakHeight > 0 {
		return ev.LapRFPeakHeight
	}
	return ev.PeakRSSIDbm
}

func (bc *BenchmarkCoordinator) ingestCrossing(fromPrimary bool, ev domain.GateCrossingEvent) {
	bc.mu.Lock()
	if !bc.cfg.Enabled {
		bc.mu.Unlock()
		return
	}
	refMode := bc.cfg.ReferenceMode
	bc.mu.Unlock()

	if fromPrimary && !bc.isPrimaryStartFinishGate(ev.GateID) {
		return
	}
	var nativePeak float32
	if fromPrimary {
		nativePeak = crossingNativePeak(bc.primary.TimingHardwareMode(), ev)
	} else {
		nativePeak = crossingNativePeak(refMode, ev)
	}

	winUs := bc.coincidenceWindowUs()
	maxLapSec := bc.primary.Rules().MaxLapSec
	callsign, color, chanLbl := bc.pilotMeta(ev.SlotIndex)

	bc.mu.Lock()
	matchedIdx := -1
	bestDiff := winUs + 1
	for i := len(bc.pairs) - 1; i >= 0; i-- {
		p := &bc.pairs[i]
		if p.SlotIndex != ev.SlotIndex {
			continue
		}
		if fromPrimary && p.Status == "only_b" {
			diff := int64(ev.TimestampUs) - int64(p.ReferenceTimeUs)
			if diff < 0 {
				diff = -diff
			}
			if diff <= winUs && diff < bestDiff {
				bestDiff = diff
				matchedIdx = i
			}
		} else if !fromPrimary && p.Status == "only_a" {
			diff := int64(ev.TimestampUs) - int64(p.PrimaryTimeUs)
			if diff < 0 {
				diff = -diff
			}
			if diff <= winUs && diff < bestDiff {
				bestDiff = diff
				matchedIdx = i
			}
		}
	}

	if matchedIdx >= 0 {
		p := &bc.pairs[matchedIdx]
		if fromPrimary {
			p.PrimaryTimeUs = ev.TimestampUs
			p.PrimaryPeak = nativePeak
		} else {
			p.ReferenceTimeUs = ev.TimestampUs
			p.ReferencePeak = nativePeak
		}
		p.Status = "matched"
		if callsign != "" {
			p.Callsign = callsign
		}
		if color != "" {
			p.Color = color
		}
		if chanLbl != "" {
			p.ChannelLabel = chanLbl
		}
	} else {
		bc.nextID++
		p := BenchmarkPassPair{
			PairID:       bc.nextID,
			SlotIndex:    ev.SlotIndex,
			Callsign:     callsign,
			Color:        color,
			ChannelLabel: chanLbl,
		}
		if fromPrimary {
			p.Status = "only_a"
			p.PrimaryTimeUs = ev.TimestampUs
			p.PrimaryPeak = nativePeak
		} else {
			p.Status = "only_b"
			p.ReferenceTimeUs = ev.TimestampUs
			p.ReferencePeak = nativePeak
		}
		bc.pairs = append(bc.pairs, p)
		if len(bc.pairs) > maxBenchmarkPairs {
			bc.pairs = append([]BenchmarkPassPair(nil), bc.pairs[len(bc.pairs)-maxBenchmarkPairs:]...)
		}
	}

	bc.recomputePilotLapsLocked(ev.SlotIndex, maxLapSec)
	bc.mu.Unlock()

	snap := bc.Snapshot()
	bc.notify(snap)
}

func pairAnchorUs(p BenchmarkPassPair) uint64 {
	if p.PrimaryTimeUs > 0 && p.ReferenceTimeUs > 0 {
		return (p.PrimaryTimeUs + p.ReferenceTimeUs) / 2
	}
	if p.PrimaryTimeUs > 0 {
		return p.PrimaryTimeUs
	}
	return p.ReferenceTimeUs
}

// recomputePilotLapsLocked orders passes chronologically for `slotIndex` and recomputes
// `PassNumber`, `LapNumber`, `PrimaryLapSec`, `ReferenceLapSec`, `TriggerDeltaMs`, and
// back-to-back matched `LapDeltaMs`.
func (bc *BenchmarkCoordinator) recomputePilotLapsLocked(slotIndex int, maxLapSec float64) {
	idxs := make([]int, 0, 32)
	for i := range bc.pairs {
		if bc.pairs[i].SlotIndex == slotIndex {
			idxs = append(idxs, i)
		}
	}
	// Simple insertion sort in chronological order for this pilot's events.
	for i := 1; i < len(idxs); i++ {
		j := i
		for j > 0 && pairAnchorUs(bc.pairs[idxs[j-1]]) > pairAnchorUs(bc.pairs[idxs[j]]) {
			idxs[j-1], idxs[j] = idxs[j], idxs[j-1]
			j--
		}
	}

	var prevA uint64
	var prevB uint64
	prevWasMatched := false
	passNum := 0

	for _, idx := range idxs {
		p := &bc.pairs[idx]
		passNum++
		p.PassNumber = passNum
		p.LapNumber = passNum - 1
		p.PrimaryLapSec = 0
		p.ReferenceLapSec = 0
		p.LapDeltaMs = nil
		p.TriggerDeltaMs = nil

		if p.PrimaryTimeUs > 0 {
			if prevA > 0 && p.PrimaryTimeUs > prevA {
				dt := float64(p.PrimaryTimeUs-prevA) / 1_000_000.0
				if maxLapSec <= 0 || dt <= maxLapSec {
					p.PrimaryLapSec = dt
				} else {
					// Gap exceeded MaxLapSec -> start of a new pack/run
					passNum = 1
					p.PassNumber = 1
					p.LapNumber = 0
					prevWasMatched = false
				}
			}
			prevA = p.PrimaryTimeUs
		}

		if p.ReferenceTimeUs > 0 {
			if prevB > 0 && p.ReferenceTimeUs > prevB {
				dt := float64(p.ReferenceTimeUs-prevB) / 1_000_000.0
				if maxLapSec <= 0 || dt <= maxLapSec {
					p.ReferenceLapSec = dt
				}
			}
			prevB = p.ReferenceTimeUs
		}

		if p.Status == "matched" && p.PrimaryTimeUs > 0 && p.ReferenceTimeUs > 0 {
			trigMs := math.Round(float64(int64(p.PrimaryTimeUs)-int64(p.ReferenceTimeUs))/100.0) / 10.0
			p.TriggerDeltaMs = &trigMs
			if prevWasMatched && p.PrimaryLapSec > 0 && p.ReferenceLapSec > 0 {
				dLapMs := math.Round((p.PrimaryLapSec-p.ReferenceLapSec)*10000.0) / 10.0
				p.LapDeltaMs = &dLapMs
			}
			prevWasMatched = true
		} else {
			prevWasMatched = false
		}
	}
}

func computeStatsForSlice(pairs []BenchmarkPassPair) BenchmarkStats {
	var st BenchmarkStats
	var lapDeltas []float64
	var sumSignedLap float64
	var sumAbsLap float64
	var sumTrig float64
	var trigCount int

	for _, p := range pairs {
		st.TotalEvents++
		switch p.Status {
		case "matched":
			st.MatchedPasses++
			if p.TriggerDeltaMs != nil {
				sumTrig += *p.TriggerDeltaMs
				trigCount++
			}
			if p.LapDeltaMs != nil {
				d := *p.LapDeltaMs
				absD := math.Abs(d)
				lapDeltas = append(lapDeltas, d)
				sumSignedLap += d
				sumAbsLap += absD
				if absD > st.MaxAbsLapDeltaMs {
					st.MaxAbsLapDeltaMs = absD
				}
			}
		case "only_a":
			st.OnlyAPasses++
		case "only_b":
			st.OnlyBPasses++
		}
	}
	st.MatchedLaps = len(lapDeltas)
	if len(lapDeltas) > 0 {
		signedMean := sumSignedLap / float64(len(lapDeltas))
		absMean := sumAbsLap / float64(len(lapDeltas))
		st.MeanLapDeltaMs = math.Round(absMean*10.0) / 10.0
		var sq float64
		for _, d := range lapDeltas {
			diff := d - signedMean
			sq += diff * diff
		}
		st.StdLapDeltaMs = math.Round(math.Sqrt(sq/float64(len(lapDeltas)))*10.0) / 10.0
		st.MaxAbsLapDeltaMs = math.Round(st.MaxAbsLapDeltaMs*10.0) / 10.0
	}
	if trigCount > 0 {
		st.MeanTriggerDeltaMs = math.Round((sumTrig/float64(trigCount))*10.0) / 10.0
	}
	return st
}

func resolveEngineGateBadge(eng *Engine) (online bool, label string) {
	_, gates, _, _, _ := eng.StateSnapshot()
	for _, g := range gates {
		if g.Role == domain.GateRoleStartFinish || g.TrackOrder == 0 {
			lbl := g.TimerLabel
			if lbl == "" {
				lbl = g.Name
			}
			return g.Online, lbl
		}
	}
	timers := eng.DetectedTimersSnapshot()
	for _, t := range timers {
		if t.Online {
			return true, t.TimerLabel
		}
	}
	if len(timers) > 0 {
		return false, timers[0].TimerLabel
	}
	return false, ""
}

func (bc *BenchmarkCoordinator) Snapshot() BenchmarkSnapshot {
	bc.ensureNonCollidingMode()
	primMode := domain.NormalizeTimingHardwareMode(bc.primary.TimingHardwareMode())
	primOnline, primLbl := resolveEngineGateBadge(bc.primary)
	refOnline, refLbl := resolveEngineGateBadge(bc.ref)
	refPilots, refGates, _, _, _ := bc.ref.StateSnapshot()

	bc.mu.Lock()
	cfg := bc.cfg
	pairsCopy := make([]BenchmarkPassPair, len(bc.pairs))
	copy(pairsCopy, bc.pairs)
	bc.mu.Unlock()

	overall := computeStatsForSlice(pairsCopy)
	byPilotMap := make(map[int][]BenchmarkPassPair)
	for _, p := range pairsCopy {
		byPilotMap[p.SlotIndex] = append(byPilotMap[p.SlotIndex], p)
	}
	byPilot := make(map[int]BenchmarkStats, len(byPilotMap))
	for slot, list := range byPilotMap {
		byPilot[slot] = computeStatsForSlice(list)
	}

	return BenchmarkSnapshot{
		Enabled:                   cfg.Enabled,
		PrimaryMode:               primMode,
		ReferenceMode:             cfg.ReferenceMode,
		PrimaryOnline:             primOnline,
		ReferenceOnline:           refOnline,
		PrimaryLabel:              primLbl,
		ReferenceLabel:            refLbl,
		ReferenceTelemetryTimerID: BenchmarkReferenceTelemetryTimerID,
		ReferencePilots:           refPilots,
		ReferenceGates:            refGates,
		Pairs:                     pairsCopy,
		Stats:                     overall,
		ByPilot:                   byPilot,
	}
}

// synthesizeSimReferenceFromPrimary converts a simulated Primary Gate 1 telemetry frame into the
// Reference timer's native RSSI scale in Simulation Mode so Timer Benchmark works offline in Sim/Demo.
func (bc *BenchmarkCoordinator) synthesizeSimReferenceFromPrimary(frame domain.TimerTelemetryFrame) {
	if !bc.isSim || frame.TimerID == BenchmarkReferenceTelemetryTimerID || frame.TimerID != 1 {
		return
	}
	bc.mu.Lock()
	if !bc.cfg.Enabled {
		bc.mu.Unlock()
		return
	}
	refMode := bc.cfg.ReferenceMode
	bc.simNoise = bc.simNoise*1664525 + 1013904223
	jitterSeed := bc.simNoise
	bc.mu.Unlock()

	primMode := bc.primary.TimingHardwareMode()
	// Normalize Primary RSSI[0..7] to [0..1] signal intensity first.
	var norm [domain.MaxPilotSlots]float32
	for i := 0; i < domain.MaxPilotSlots; i++ {
		v := frame.RSSI[i]
		var u float32
		switch {
		case domain.IsLapRFMode(primMode):
			u = (v - 480.0) / (3200.0 - 480.0)
		case domain.IsRotorHazardMode(primMode) || domain.IsFPVGateMode(primMode):
			u = (v - 24.0) / (230.0 - 24.0)
		default:
			u = (v - (-92.0)) / (-24.0 - (-92.0))
		}
		if u < 0 {
			u = 0
		} else if u > 1 {
			u = 1
		}
		jitter := (float32((jitterSeed>>(uint(i)*3))&0x1F)/31.0 - 0.5) * 0.025
		u = float32(math.Max(0, math.Min(1, float64(u+jitter))))
		norm[i] = u
	}

	switch {
	case domain.IsLapRFMode(refMode):
		var slotRssi [domain.MaxPilotSlots]float32
		for i := 0; i < domain.MaxPilotSlots; i++ {
			slotRssi[i] = 520.0 + norm[i]*2650.0
		}
		bc.ref.IngestExternalLapRFStatus(2, "L1", 12100, slotRssi)
		refPilots, _, _, _, _ := bc.ref.StateSnapshot()
		for i := 0; i < domain.MaxPilotSlots && i < len(refPilots); i++ {
			if !refPilots[i].Enabled || refPilots[i].Channel == 0 {
				continue
			}
			thr := refPilots[i].LapRFThreshold
			if thr < domain.MinLapRFThreshold {
				thr = 800
			}
			bc.stepSimExternalPass(i, frame.TimestampUs, slotRssi[i], thr, thr*0.88, true)
		}
	case domain.IsRotorHazardMode(refMode) || domain.IsFPVGateMode(refMode):
		var slotRssi [domain.MaxPilotSlots]float32
		for i := 0; i < domain.MaxPilotSlots; i++ {
			slotRssi[i] = 26.0 + norm[i]*205.0
		}
		lbl := "R1"
		if domain.IsFPVGateMode(refMode) {
			lbl = "F1"
		}
		bc.ref.IngestExternalRHHeartbeat(2, lbl, slotRssi)
		refPilots, _, _, _, _ := bc.ref.StateSnapshot()
		for i := 0; i < domain.MaxPilotSlots && i < len(refPilots); i++ {
			if !refPilots[i].Enabled || refPilots[i].Channel == 0 {
				continue
			}
			en := float32(refPilots[i].RHEnterThreshold)
			ex := float32(refPilots[i].RHExitThreshold)
			if en <= 0 {
				en = 95
			}
			if ex <= 0 || ex >= en {
				ex = en * 0.75
			}
			bc.stepSimExternalPass(i, frame.TimestampUs, slotRssi[i], en, ex, false)
		}
	default:
		var rssi [domain.MaxPilotPoolSize]float32
		for i := range rssi {
			rssi[i] = -92.0
		}
		for i := 0; i < domain.MaxPilotSlots; i++ {
			rssi[i] = -91.5 + norm[i]*66.0
		}
		bc.ref.IngestTelemetryFrame(domain.TimerTelemetryFrame{
			TimerID:       1,
			SeqNum:        frame.SeqNum,
			TimestampUs:   frame.TimestampUs,
			RSSI:          rssi,
			BatteryMv:     4200,
			NoiseFloorDbm: -92,
		})
	}
}

func (bc *BenchmarkCoordinator) stepSimExternalPass(
	ch int,
	tsUs uint64,
	val float32,
	enterThr float32,
	exitThr float32,
	isLapRF bool,
) {
	bc.mu.Lock()
	inPass := bc.simInPass[ch]
	if !inPass {
		if val >= enterThr {
			bc.simInPass[ch] = true
			bc.simPeakVal[ch] = val
			bc.simPeakUs[ch] = tsUs
		}
		bc.mu.Unlock()
		return
	}
	if val > bc.simPeakVal[ch] {
		bc.simPeakVal[ch] = val
		bc.simPeakUs[ch] = tsUs
	}
	if val > exitThr {
		bc.mu.Unlock()
		return
	}
	peakVal := bc.simPeakVal[ch]
	peakUs := bc.simPeakUs[ch]
	bc.simInPass[ch] = false
	bc.simPeakVal[ch] = 0
	bc.simPeakUs[ch] = 0
	bc.simPassSeq++
	seq := bc.simPassSeq
	bc.mu.Unlock()

	if isLapRF {
		bc.ref.InjectExternalLapRFCrossing(2, ch+1, peakUs, peakVal, seq)
	} else {
		bc.ref.InjectExternalRHCrossing(2, ch+1, peakUs, peakVal, seq)
	}
}

type benchmarkPrimarySub struct {
	bc *BenchmarkCoordinator
}

func (s *benchmarkPrimarySub) OnTelemetryFrame(f domain.TimerTelemetryFrame) {
	if s.bc.isSim {
		s.bc.synthesizeSimReferenceFromPrimary(f)
		return
	}
	if s.bc.Config().Enabled && s.bc.primary.NeedsBenchmarkGateRebind() {
		s.bc.primary.EnsureSingleBenchmarkGate()
		s.bc.notify(s.bc.Snapshot())
	}
}
func (s *benchmarkPrimarySub) OnGateCrossing(ev domain.GateCrossingEvent) {
	s.bc.ingestCrossing(true, ev)
}
func (s *benchmarkPrimarySub) OnDetectionFiltered(domain.FilteredDetection) {}
func (s *benchmarkPrimarySub) OnLapCompleted(domain.LapRecord, []domain.PilotTrackSummary) {
}
func (s *benchmarkPrimarySub) OnConfigUpdated([]domain.PilotSlot, []domain.TrackGate) {
	s.bc.ensureNonCollidingMode()
	s.bc.ref.MirrorPilotsAndRulesFrom(s.bc.primary)
	if s.bc.Config().Enabled {
		if s.bc.primary.NeedsBenchmarkGateRebind() {
			s.bc.primary.EnsureSingleBenchmarkGate()
		}
		s.bc.notify(s.bc.Snapshot())
	}
}
func (s *benchmarkPrimarySub) OnPracticeUpdated(domain.PracticeManagerState) {
	s.bc.ref.MirrorPilotsAndRulesFrom(s.bc.primary)
}

type benchmarkRefSub struct {
	bc *BenchmarkCoordinator
}

func (s *benchmarkRefSub) OnTelemetryFrame(f domain.TimerTelemetryFrame) {
	s.bc.mu.Lock()
	enabled := s.bc.cfg.Enabled
	refMode := s.bc.cfg.ReferenceMode
	s.bc.mu.Unlock()
	if !enabled {
		return
	}
	if s.bc.ref.NeedsBenchmarkGateRebind() {
		s.bc.ref.EnsureSingleBenchmarkGate()
		s.bc.notify(s.bc.Snapshot())
	}
	f.TimerID = BenchmarkReferenceTelemetryTimerID
	s.bc.primary.RecordBenchmarkReferenceTraceFrame(f, refMode)
	s.bc.primary.DispatchRawTelemetryFrame(f)
}
func (s *benchmarkRefSub) OnGateCrossing(ev domain.GateCrossingEvent) {
	s.bc.ingestCrossing(false, ev)
}
func (s *benchmarkRefSub) OnDetectionFiltered(domain.FilteredDetection) {}
func (s *benchmarkRefSub) OnLapCompleted(domain.LapRecord, []domain.PilotTrackSummary) {
}
func (s *benchmarkRefSub) OnConfigUpdated(_ []domain.PilotSlot, _ []domain.TrackGate) {
	if s.bc.ref.NeedsBenchmarkGateRebind() {
		s.bc.ref.EnsureSingleBenchmarkGate()
		return
	}
	if s.bc.Config().Enabled {
		s.bc.notify(s.bc.Snapshot())
	}
}
