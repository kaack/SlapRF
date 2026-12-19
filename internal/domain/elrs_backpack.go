package domain

// ELRSVTXPowerMode controls the power and pitmode bytes sent in MSP_SET_VTX_CONFIG (0x0059)
// when a race director pushes assigned VTX channels to pilots' ExpressLRS Backpacks.
type ELRSVTXPowerMode string

const (
	ELRSVTXPowerKeep    ELRSVTXPowerMode = "keep"    // power=0, pitmode=0: change channel only
	ELRSVTXPower25mW    ELRSVTXPowerMode = "25mw"    // power=1 (25 mW), pitmode=0
	ELRSVTXPowerPitmode ELRSVTXPowerMode = "pitmode" // power=0, pitmode=1
)

// ELRSBackpackConfig stores workspace settings for ExpressLRS Backpack HDZero OSD callouts
// and VTX channel pushes transmitted from the SlapRF ESP32-C5 Hub.
type ELRSBackpackConfig struct {
	Enabled      bool             `json:"enabled"`
	OSDRow       uint8            `json:"osdRow"`       // 0..17 on HDZero 50x18 canvas (default 0 = top row)
	ShowStart    bool             `json:"showStart"`    // ARMED, IN LESS THAN N, START IN N, GO!
	ShowLaps     bool             `json:"showLaps"`     // Holeshot and completed lap times + PB/TOP/LAST
	ShowSectors  bool             `json:"showSectors"`  // Intermediate split-gate times
	ShowLastLap  bool             `json:"showLastLap"`  // LAST LAP banner in multi-lap heats
	ShowResults  bool             `json:"showResults"`  // Finish rank + total laps/time and STOP banner
	BeepOnCross  bool             `json:"beepOnCross"`  // Goggles buzzer pulse (MSP 0x030B) on start/pass
	VTXPowerMode ELRSVTXPowerMode `json:"vtxPowerMode"` // "keep" (default) | "25mw" | "pitmode"
}

// DefaultELRSBackpackConfig returns the default ExpressLRS Backpack configuration.
func DefaultELRSBackpackConfig() ELRSBackpackConfig {
	return ELRSBackpackConfig{
		Enabled:      true,
		OSDRow:       0,
		ShowStart:    true,
		ShowLaps:     true,
		ShowSectors:  false,
		ShowLastLap:  true,
		ShowResults:  true,
		BeepOnCross:  false,
		VTXPowerMode: ELRSVTXPowerKeep,
	}
}

// Normalize clamps out-of-range row numbers and normalizes VTXPowerMode.
func (c ELRSBackpackConfig) Normalize() ELRSBackpackConfig {
	if c.OSDRow > 17 {
		c.OSDRow = 0
	}
	switch c.VTXPowerMode {
	case ELRSVTXPowerKeep, ELRSVTXPower25mW, ELRSVTXPowerPitmode:
	default:
		c.VTXPowerMode = ELRSVTXPowerKeep
	}
	return c
}

// ELRSBackpackOverrides stores optional per-pilot overrides for global ELRS Backpack settings.
// Any nil field inherits the global workspace ELRSBackpackConfig value.
type ELRSBackpackOverrides struct {
	Enabled      *bool             `json:"enabled,omitempty"`
	OSDRow       *uint8            `json:"osdRow,omitempty"`
	ShowStart    *bool             `json:"showStart,omitempty"`
	ShowLaps     *bool             `json:"showLaps,omitempty"`
	ShowResults  *bool             `json:"showResults,omitempty"`
	VTXPowerMode *ELRSVTXPowerMode `json:"vtxPowerMode,omitempty"`
}

// Normalize clamps out-of-range fields and returns nil when no overrides are set.
func (o *ELRSBackpackOverrides) Normalize() *ELRSBackpackOverrides {
	if o == nil {
		return nil
	}
	cp := o.Clone()
	if cp.OSDRow != nil && *cp.OSDRow > 17 {
		r := uint8(0)
		cp.OSDRow = &r
	}
	if cp.VTXPowerMode != nil {
		switch *cp.VTXPowerMode {
		case ELRSVTXPowerKeep, ELRSVTXPower25mW, ELRSVTXPowerPitmode:
		default:
			cp.VTXPowerMode = nil
		}
	}
	if cp.Enabled == nil && cp.OSDRow == nil && cp.ShowStart == nil &&
		cp.ShowLaps == nil && cp.ShowResults == nil && cp.VTXPowerMode == nil {
		return nil
	}
	return cp
}

// Clone returns a deep copy of the overrides struct (or nil if nil).
func (o *ELRSBackpackOverrides) Clone() *ELRSBackpackOverrides {
	if o == nil {
		return nil
	}
	out := &ELRSBackpackOverrides{}
	if o.Enabled != nil {
		v := *o.Enabled
		out.Enabled = &v
	}
	if o.OSDRow != nil {
		v := *o.OSDRow
		out.OSDRow = &v
	}
	if o.ShowStart != nil {
		v := *o.ShowStart
		out.ShowStart = &v
	}
	if o.ShowLaps != nil {
		v := *o.ShowLaps
		out.ShowLaps = &v
	}
	if o.ShowResults != nil {
		v := *o.ShowResults
		out.ShowResults = &v
	}
	if o.VTXPowerMode != nil {
		v := *o.VTXPowerMode
		out.VTXPowerMode = &v
	}
	return out
}

// ResolveForPilot returns the effective ELRSBackpackConfig for a pilot after applying any overrides.
func (c ELRSBackpackConfig) ResolveForPilot(ov *ELRSBackpackOverrides) ELRSBackpackConfig {
	eff := c.Normalize()
	if ov == nil {
		return eff
	}
	if ov.Enabled != nil {
		eff.Enabled = *ov.Enabled
	}
	if ov.OSDRow != nil {
		eff.OSDRow = *ov.OSDRow
	}
	if ov.ShowStart != nil {
		eff.ShowStart = *ov.ShowStart
	}
	if ov.ShowLaps != nil {
		eff.ShowLaps = *ov.ShowLaps
	}
	if ov.ShowResults != nil {
		eff.ShowResults = *ov.ShowResults
		eff.ShowLastLap = *ov.ShowResults
	}
	if ov.VTXPowerMode != nil {
		eff.VTXPowerMode = *ov.VTXPowerMode
	}
	return eff.Normalize()
}
