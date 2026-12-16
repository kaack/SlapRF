package domain

// Enter/exit thresholds outside this range can't be right for a 5.8 GHz video signal.
const (
	MinThresholdDbm         float32 = -95
	MaxThresholdDbm         float32 = -20
	MinHysteresisGapDb      float32 = 2
	MinLapRFThreshold       float32 = 300
	MaxLapRFThreshold       float32 = 3500
	DefaultLapRFThreshold   float32 = 800
	DefaultLapRFGain        uint16  = 59
	MinRHThreshold          float32 = 10
	MaxRHThreshold          float32 = 250
	MinRHHysteresisGap      float32 = 4
	DefaultRHEnterThreshold float32 = 95
	DefaultRHExitThreshold  float32 = 70
)

// GateThresholdUpdate calibrates one gate (`GateID > 0`) or all gates on the track (`GateID == 0`,
// "All timers", clearing per-timer threshold override flags) for one pilot (`SlotIndex > 0`) or
// across all pilots (`SlotIndex == 0`, clearing per-pilot overrides). `EnterDbm == 0` clears the
// target override so an individual pilot or timer falls back to the parent ("All pilots" /
// "All timers") threshold (if set) or the pilot's own default threshold.
type GateThresholdUpdate struct {
	GateID           uint8   `json:"gateId"`
	SlotIndex        int     `json:"slotIndex"`
	EnterDbm         float32 `json:"enterDbm"`
	ExitDbm          float32 `json:"exitDbm,omitempty"`
	LapRFThreshold   float32 `json:"laprfThreshold,omitempty"`
	RHEnterThreshold float32 `json:"rhEnterThreshold,omitempty"`
	RHExitThreshold  float32 `json:"rhExitThreshold,omitempty"`
	// Auto marks updates computed by the UI's one-click Calibrate button (`(calibrated)` badge)
	// rather than manual Enter/Exit dragging (`(custom)` badge).
	Auto bool `json:"auto,omitempty"`
}
