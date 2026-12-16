package domain

import (
	"encoding/json"
	"math"
)

// CrossingBeepMode selects when crossing audio feedback fires during a gate pass.
type CrossingBeepMode string

const (
	BeepModeOff   CrossingBeepMode = "off"
	BeepModeEnter CrossingBeepMode = "enter"
	BeepModePeak  CrossingBeepMode = "peak"
	BeepModeExit  CrossingBeepMode = "exit"

	// DefaultRfSensitivityPct is the default 5.8 GHz LNA/VGA receive sensitivity percentage (50% = gain index 38).
	DefaultRfSensitivityPct = 50
	// DefaultRfGainIndex is the default ESP32-C5 5.8 GHz forced receive gain index (0 dB reference).
	DefaultRfGainIndex uint8 = 38
	// MinRfGainIndex is the hardware gain index at 0% sensitivity (-20 dB for tight indoor tracks).
	MinRfGainIndex uint8 = 18
	// MaxRfGainIndex is the hardware gain index at 100% sensitivity (+20 dB for wide outdoor tracks).
	MaxRfGainIndex uint8 = 58
)

// RfSensitivityPctToGainIndex maps a user-facing 0..100% sensitivity value linearly onto ESP32-C5
// 5.8 GHz hardware gain index 18..58 (0.4 dB per 1%, 50% -> 38).
func RfSensitivityPctToGainIndex(pct int) uint8 {
	if pct < 0 {
		pct = 0
	} else if pct > 100 {
		pct = 100
	}
	return uint8(int(MinRfGainIndex) + (pct*int(MaxRfGainIndex-MinRfGainIndex)+50)/100)
}

// RfGainIndexDeltaDb returns the 5.8 GHz gain offset in dB relative to the 50% (index 38) baseline.
func RfGainIndexDeltaDb(pct int) float64 {
	return float64(int(RfSensitivityPctToGainIndex(pct)) - int(DefaultRfGainIndex))
}

// NormalizeBeepMode canonicalizes a CrossingBeepMode (migrating legacy "short"->"enter" and "long"->"peak"),
// falling back to legacyOn ("enter" vs "off") when mode is empty or unrecognized.
func NormalizeBeepMode(mode CrossingBeepMode, legacyOn bool) CrossingBeepMode {
	switch mode {
	case BeepModeOff, BeepModeEnter, BeepModePeak, BeepModeExit:
		return mode
	case "short":
		return BeepModeEnter
	case "long":
		return BeepModePeak
	default:
		if legacyOn {
			return BeepModeEnter
		}
		return BeepModeOff
	}
}

// TimingRules are the guardrails applied to every RF detection before it becomes a gate
// crossing. Each timer evaluates crossings independently using minimum lap time, maximum lap
// time, minimum crossing time (RF spike hold/area filter), and optional crossing beep feedback.
type TimingRules struct {
	// MinLapSec: shortest valid time before the same timer can count the same pilot again.
	// Every gate applies this independently; at Start/Finish it is the minimum lap time.
	MinLapSec float64 `json:"minLapSec"`
	// MaxLapSec: a lap longer than this is discarded (crash, landing, battery swap) and a
	// fresh lap starts at that crossing. Also the gap after which stale progress is reset.
	MaxLapSec float64 `json:"maxLapSec"`
	// MinCrossingSec: minimum gate beam hold duration (and proportional dB*s curve area)
	// required for an RF excursion to count as a genuine drone pass rather than a sharp spike.
	MinCrossingSec float64 `json:"minCrossingSec"`
	// BeepOnCross: true whenever BeepMode is "enter", "peak", or "exit" (kept synchronized for backward compatibility).
	BeepOnCross bool `json:"beepOnCross"`
	// BeepMode: crossing tone trigger point ("off", "enter", "peak", or "exit").
	BeepMode CrossingBeepMode `json:"beepMode"`
	// RfSensitivityPct: 5.8 GHz LNA/VGA receive sensitivity (0..100, default 50 => gain index 38).
	RfSensitivityPct int `json:"rfSensitivityPct"`

	// Track-wide ("All timers + All pilots") threshold baseline; 0 means unset (fall back to pilot defaults).
	GlobalEnterThreshold   float32 `json:"globalEnterThreshold,omitempty"`
	GlobalExitThreshold    float32 `json:"globalExitThreshold,omitempty"`
	GlobalLapRFThreshold   float32 `json:"globalLaprfThreshold,omitempty"`
	GlobalRHEnterThreshold float32 `json:"globalRhEnterThreshold,omitempty"`
	GlobalRHExitThreshold  float32 `json:"globalRhExitThreshold,omitempty"`

	rfSensitivitySet bool
}

// PreserveTrackThresholdsFrom carries forward track-wide ("All timers") threshold baselines from
// `prev` when updating non-threshold timing rules (`MinLapSec`, `MaxLapSec`, `MinCrossingSec`,
// `BeepMode`, `RfSensitivityPct`).
func (r TimingRules) PreserveTrackThresholdsFrom(prev TimingRules) TimingRules {
	if r.GlobalEnterThreshold == 0 && r.GlobalExitThreshold == 0 {
		r.GlobalEnterThreshold = prev.GlobalEnterThreshold
		r.GlobalExitThreshold = prev.GlobalExitThreshold
	}
	if r.GlobalLapRFThreshold == 0 {
		r.GlobalLapRFThreshold = prev.GlobalLapRFThreshold
	}
	if r.GlobalRHEnterThreshold == 0 && r.GlobalRHExitThreshold == 0 {
		r.GlobalRHEnterThreshold = prev.GlobalRHEnterThreshold
		r.GlobalRHExitThreshold = prev.GlobalRHExitThreshold
	}
	return r
}

// WithoutTrackThresholds returns a copy of `r` with all track-wide ("All timers") threshold baselines cleared.
func (r TimingRules) WithoutTrackThresholds() TimingRules {
	r.GlobalEnterThreshold = 0
	r.GlobalExitThreshold = 0
	r.GlobalLapRFThreshold = 0
	r.GlobalRHEnterThreshold = 0
	r.GlobalRHExitThreshold = 0
	return r
}

// WithRfSensitivityPct returns a copy of `r` with an explicit `pct` (including `0%`) marked set.
func (r TimingRules) WithRfSensitivityPct(pct int) TimingRules {
	r.RfSensitivityPct = clampInt(pct, 0, 100)
	r.rfSensitivitySet = true
	return r
}

// UnmarshalJSON decodes TimingRules while migrating legacy `minPassHoldSec` and boolean-only `beepOnCross` values.
func (r *TimingRules) UnmarshalJSON(data []byte) error {
	type rawTimingRules struct {
		MinLapSec              float64           `json:"minLapSec"`
		MaxLapSec              float64           `json:"maxLapSec"`
		MinCrossingSec         *float64          `json:"minCrossingSec"`
		LegacyHoldSec          *float64          `json:"minPassHoldSec"`
		BeepOnCross            *bool             `json:"beepOnCross"`
		BeepMode               *CrossingBeepMode `json:"beepMode"`
		RfSensitivityPct       *int              `json:"rfSensitivityPct"`
		GlobalEnterThreshold   float32           `json:"globalEnterThreshold"`
		GlobalExitThreshold    float32           `json:"globalExitThreshold"`
		GlobalLapRFThreshold   float32           `json:"globalLaprfThreshold"`
		GlobalRHEnterThreshold float32           `json:"globalRhEnterThreshold"`
		GlobalRHExitThreshold  float32           `json:"globalRhExitThreshold"`
	}
	var raw rawTimingRules
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	r.MinLapSec = raw.MinLapSec
	r.MaxLapSec = raw.MaxLapSec
	if raw.MinCrossingSec != nil {
		r.MinCrossingSec = *raw.MinCrossingSec
	} else if raw.LegacyHoldSec != nil {
		r.MinCrossingSec = *raw.LegacyHoldSec
	}
	if raw.BeepOnCross != nil && !*raw.BeepOnCross {
		r.BeepMode = BeepModeOff
		r.BeepOnCross = false
	} else if raw.BeepMode != nil && *raw.BeepMode != "" {
		r.BeepMode = NormalizeBeepMode(*raw.BeepMode, raw.BeepOnCross != nil && *raw.BeepOnCross)
		r.BeepOnCross = r.BeepMode != BeepModeOff
	} else {
		r.BeepMode = NormalizeBeepMode("", raw.BeepOnCross != nil && *raw.BeepOnCross)
		r.BeepOnCross = r.BeepMode != BeepModeOff
	}
	if raw.RfSensitivityPct != nil {
		r.RfSensitivityPct = clampInt(*raw.RfSensitivityPct, 0, 100)
	} else {
		r.RfSensitivityPct = DefaultRfSensitivityPct
	}
	r.GlobalEnterThreshold = raw.GlobalEnterThreshold
	r.GlobalExitThreshold = raw.GlobalExitThreshold
	r.GlobalLapRFThreshold = raw.GlobalLapRFThreshold
	r.GlobalRHEnterThreshold = raw.GlobalRHEnterThreshold
	r.GlobalRHExitThreshold = raw.GlobalRHExitThreshold
	r.rfSensitivitySet = true
	return nil
}

// DefaultTimingRules suit a typical FPV practice or race track.
func DefaultTimingRules() TimingRules {
	return TimingRules{
		MinLapSec:        5,
		MaxLapSec:        120,
		MinCrossingSec:   0.12,
		BeepOnCross:      false,
		BeepMode:         BeepModeOff,
		RfSensitivityPct: DefaultRfSensitivityPct,
		rfSensitivitySet: true,
	}
}

// Normalized clamps every rule into a sane range (defaulting unset MinCrossingSec to 0.12 s).
func (r TimingRules) Normalized() TimingRules {
	r.MinLapSec = clampRule(r.MinLapSec, 1, 120)
	r.MaxLapSec = clampRule(r.MaxLapSec, r.MinLapSec+5, 900)
	if r.MinCrossingSec <= 0 {
		r.MinCrossingSec = 0.12
	}
	r.MinCrossingSec = clampRule(r.MinCrossingSec, 0.04, 1.5)
	if !r.rfSensitivitySet && r.RfSensitivityPct == 0 {
		r.RfSensitivityPct = DefaultRfSensitivityPct
	} else {
		r.RfSensitivityPct = clampInt(r.RfSensitivityPct, 0, 100)
	}
	r.rfSensitivitySet = true
	switch r.BeepMode {
	case BeepModeEnter, BeepModePeak, BeepModeExit:
		r.BeepOnCross = true
	case "short":
		r.BeepMode = BeepModeEnter
		r.BeepOnCross = true
	case "long":
		r.BeepMode = BeepModePeak
		r.BeepOnCross = true
	default:
		if r.BeepOnCross {
			r.BeepMode = BeepModeEnter
			r.BeepOnCross = true
		} else {
			r.BeepMode = BeepModeOff
			r.BeepOnCross = false
		}
	}
	return r
}

func clampRule(v, lo, hi float64) float64 { return math.Max(lo, math.Min(hi, v)) }

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// GateRuleOverrides lets one gate (or one pilot at one gate) use different values from the
// parent tier. nil fields inherit from the parent tier.
type GateRuleOverrides struct {
	MinLapSec        *float64          `json:"minLapSec,omitempty"`
	MaxLapSec        *float64          `json:"maxLapSec,omitempty"`
	MinCrossingSec   *float64          `json:"minCrossingSec,omitempty"`
	BeepOnCross      *bool             `json:"beepOnCross,omitempty"`
	BeepMode         *CrossingBeepMode `json:"beepMode,omitempty"`
	RfSensitivityPct *int              `json:"rfSensitivityPct,omitempty"`
}

// UnmarshalJSON decodes GateRuleOverrides while migrating legacy `minPassHoldSec` and boolean-only `beepOnCross` overrides.
func (o *GateRuleOverrides) UnmarshalJSON(data []byte) error {
	type rawOverrides struct {
		MinLapSec        *float64          `json:"minLapSec,omitempty"`
		MaxLapSec        *float64          `json:"maxLapSec,omitempty"`
		MinCrossingSec   *float64          `json:"minCrossingSec,omitempty"`
		LegacyHoldSec    *float64          `json:"minPassHoldSec,omitempty"`
		BeepOnCross      *bool             `json:"beepOnCross,omitempty"`
		BeepMode         *CrossingBeepMode `json:"beepMode,omitempty"`
		RfSensitivityPct *int              `json:"rfSensitivityPct,omitempty"`
	}
	var raw rawOverrides
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	minCross := raw.MinCrossingSec
	if minCross == nil {
		minCross = raw.LegacyHoldSec
	}
	var modePtr *CrossingBeepMode
	var beepPtr *bool
	if raw.BeepMode != nil {
		m := NormalizeBeepMode(*raw.BeepMode, raw.BeepOnCross != nil && *raw.BeepOnCross)
		on := m != BeepModeOff
		modePtr = &m
		beepPtr = &on
	} else if raw.BeepOnCross != nil {
		m := NormalizeBeepMode("", *raw.BeepOnCross)
		on := *raw.BeepOnCross
		modePtr = &m
		beepPtr = &on
	}
	var sensPtr *int
	if raw.RfSensitivityPct != nil {
		v := clampInt(*raw.RfSensitivityPct, 0, 100)
		sensPtr = &v
	}
	*o = GateRuleOverrides{
		MinLapSec:        raw.MinLapSec,
		MaxLapSec:        raw.MaxLapSec,
		MinCrossingSec:   minCross,
		BeepOnCross:      beepPtr,
		BeepMode:         modePtr,
		RfSensitivityPct: sensPtr,
	}
	return nil
}

// IsEmpty reports whether every override field is nil.
func (o GateRuleOverrides) IsEmpty() bool {
	return o.MinLapSec == nil &&
		o.MaxLapSec == nil &&
		o.MinCrossingSec == nil &&
		o.BeepOnCross == nil &&
		o.BeepMode == nil &&
		o.RfSensitivityPct == nil
}

// Normalized clamps each set override into the same range as the global rule.
func (o GateRuleOverrides) Normalized() GateRuleOverrides {
	clampPtr := func(p *float64, lo, hi float64) *float64 {
		if p == nil {
			return nil
		}
		v := clampRule(*p, lo, hi)
		return &v
	}
	var beepPtr *bool
	var modePtr *CrossingBeepMode
	if o.BeepMode != nil {
		m := NormalizeBeepMode(*o.BeepMode, o.BeepOnCross != nil && *o.BeepOnCross)
		on := m != BeepModeOff
		modePtr = &m
		beepPtr = &on
	} else if o.BeepOnCross != nil {
		m := NormalizeBeepMode("", *o.BeepOnCross)
		on := *o.BeepOnCross
		modePtr = &m
		beepPtr = &on
	}
	var sensPtr *int
	if o.RfSensitivityPct != nil {
		v := clampInt(*o.RfSensitivityPct, 0, 100)
		sensPtr = &v
	}
	out := GateRuleOverrides{
		MinLapSec:        clampPtr(o.MinLapSec, 1, 120),
		MaxLapSec:        clampPtr(o.MaxLapSec, 6, 900),
		MinCrossingSec:   clampPtr(o.MinCrossingSec, 0.04, 1.5),
		BeepOnCross:      beepPtr,
		BeepMode:         modePtr,
		RfSensitivityPct: sensPtr,
	}
	if out.MinLapSec != nil && out.MaxLapSec != nil && *out.MaxLapSec < *out.MinLapSec+5 {
		v := clampRule(*out.MinLapSec+5, 6, 900)
		out.MaxLapSec = &v
	}
	return out
}

// ForGate returns the rules a gate actually applies: the global rules with that gate's
// overrides on top.
func (r TimingRules) ForGate(o GateRuleOverrides) TimingRules {
	r = r.Normalized()
	if o.MinLapSec != nil {
		r.MinLapSec = *o.MinLapSec
	}
	if o.MaxLapSec != nil {
		r.MaxLapSec = *o.MaxLapSec
	}
	if r.MaxLapSec < r.MinLapSec+5 {
		r.MaxLapSec = clampRule(r.MinLapSec+5, 6, 900)
	}
	if o.MinCrossingSec != nil {
		r.MinCrossingSec = *o.MinCrossingSec
	}
	if o.BeepMode != nil {
		r.BeepMode = NormalizeBeepMode(*o.BeepMode, o.BeepOnCross != nil && *o.BeepOnCross)
		r.BeepOnCross = r.BeepMode != BeepModeOff
	} else if o.BeepOnCross != nil {
		if *o.BeepOnCross {
			if r.BeepMode == BeepModeOff {
				r.BeepMode = BeepModeEnter
			}
			r.BeepOnCross = true
		} else {
			r.BeepMode = BeepModeOff
			r.BeepOnCross = false
		}
	}
	if o.RfSensitivityPct != nil {
		r.RfSensitivityPct = clampInt(*o.RfSensitivityPct, 0, 100)
		r.rfSensitivitySet = true
	}
	return r
}

// ForPilotGate resolves the 3-tier timing rules hierarchy:
// Global TimingRules -> Gate overrides (all pilots at this gate) -> Pilot-at-Gate overrides.
// Note: RfSensitivityPct is hardware timer-wide and is never overridden per pilot.
func (r TimingRules) ForPilotGate(gateOverrides GateRuleOverrides, pilotOverrides *GateRuleOverrides) TimingRules {
	eff := r.ForGate(gateOverrides)
	if pilotOverrides != nil {
		po := *pilotOverrides
		po.RfSensitivityPct = nil
		eff = eff.ForGate(po)
	}
	return eff
}

// PrunedAgainst clears any override field whose value already agrees with `parent`, so a child
// tier is only marked overridden when its effective setting diverges from its parent tier.
func (o GateRuleOverrides) PrunedAgainst(parent TimingRules) GateRuleOverrides {
	parent = parent.Normalized()
	out := o.Normalized()
	if out.MinLapSec != nil && math.Abs(*out.MinLapSec-parent.MinLapSec) < 1e-6 {
		out.MinLapSec = nil
	}
	effMinLap := parent.MinLapSec
	if out.MinLapSec != nil {
		effMinLap = *out.MinLapSec
	}
	effParentMax := math.Max(parent.MaxLapSec, effMinLap+5)
	if out.MaxLapSec != nil && math.Abs(*out.MaxLapSec-effParentMax) < 1e-6 {
		out.MaxLapSec = nil
	}
	if out.MinCrossingSec != nil && math.Abs(*out.MinCrossingSec-parent.MinCrossingSec) < 1e-6 {
		out.MinCrossingSec = nil
	}
	if out.BeepMode != nil && *out.BeepMode == parent.BeepMode {
		out.BeepMode = nil
		out.BeepOnCross = nil
	}
	if out.RfSensitivityPct != nil && *out.RfSensitivityPct == parent.RfSensitivityPct {
		out.RfSensitivityPct = nil
	}
	return out
}

// PruneTrackGateRuleOverrides collapses any gate-level or per-pilot override fields across `gates`
// that match their parent tier under `globalRules`.
func PruneTrackGateRuleOverrides(gates []TrackGate, globalRules TimingRules) {
	base := globalRules.Normalized()
	for i := range gates {
		gates[i].RuleOverrides = gates[i].RuleOverrides.PrunedAgainst(base)
		if len(gates[i].PilotRuleOverrides) == 0 {
			continue
		}
		gateEff := base.ForGate(gates[i].RuleOverrides)
		next := make(map[int]GateRuleOverrides, len(gates[i].PilotRuleOverrides))
		for slot, po := range gates[i].PilotRuleOverrides {
			po.RfSensitivityPct = nil
			pruned := po.PrunedAgainst(gateEff)
			if !pruned.IsEmpty() {
				next[slot] = pruned
			}
		}
		if len(next) == 0 {
			gates[i].PilotRuleOverrides = nil
		} else {
			gates[i].PilotRuleOverrides = next
		}
	}
}

// FilterReason explains why a detection did not become a crossing (or a lap did not count).
type FilterReason string

const (
	FilterSpike      FilterReason = "SPIKE"        // Short RF / Wi-Fi spike lacking minimum crossing time or curve area
	FilterMinLap     FilterReason = "MIN_LAP"      // Same gate again before the minimum lap time
	FilterLapTooLong FilterReason = "LAP_TOO_LONG" // Crossing accepted, but the lap exceeded maximum lap time
	FilterOutOfOrder FilterReason = "OUT_OF_ORDER" // Sector gate detected before Start/Finish or behind current track order
)

// IsValid reports whether `r` is one of the supported FilterReason values.
func (r FilterReason) IsValid() bool {
	return r == FilterSpike || r == FilterMinLap || r == FilterLapTooLong || r == FilterOutOfOrder
}

// FilteredDetection is a detection the timing rules set aside, kept for inspection on the chart.
type FilteredDetection struct {
	TimestampUs uint64       `json:"timestampUs"`
	GateID      uint8        `json:"gateId"`
	SlotIndex   int          `json:"slotIndex"`
	Callsign    string       `json:"callsign"`
	Reason      FilterReason `json:"reason"`
	Detail      string       `json:"detail"`
	PeakRSSIDbm float32      `json:"peakRssiDbm"`
}
