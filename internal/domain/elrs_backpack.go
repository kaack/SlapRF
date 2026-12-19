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
