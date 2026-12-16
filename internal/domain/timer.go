package domain

import (
	"fmt"
	"time"
)

// GateRole defines whether a XIAO ESP32-C5 gate timer is the Start/Finish gate
// (which emits detections to the LapRF 8-Way emulator) or an intermediate sector checkpoint.
type GateRole string

const (
	GateRoleStartFinish GateRole = "START_FINISH"
	GateRoleSectorGate  GateRole = "SECTOR_GATE"
)

// TimingHardwareMode selects which timing hardware backend drives an engine:
// "slaprf" (XIAO ESP32-C5 Hub + ESP-NOW Gates over USB), "slaprf_ble" (XIAO ESP32-C5 Bluetooth Hub),
// "slaprf_wifi" (XIAO ESP32-C5 2.4 GHz Wi-Fi AP Hub over UDP :5480),
// "slaprf_net" (PoE Ethernet Bridge + XIAO ESP32-C5 Hub over LAN TCP/UDP :5480),
// "laprf" (LapRF 8-Way timers over Ethernet), "laprf_usb" (LapRF 8-Way timers over USB serial),
// "rotorhazard" (RotorHazard network devices), "rotorhazard_usb" (RotorHazard USB serial nodes),
// "fpvgate" (FPVGate S3 timers over Wi-Fi/Ethernet HTTP/SSE),
// "fpvgate_usbnet" (FPVGate S3 timers over USB-C RNDIS networking at 192.168.7.1),
// or "fpvgate_usb" (FPVGate C5MK / NodeMode over USB serial).
type TimingHardwareMode string

const (
	HardwareModeSlapRF         TimingHardwareMode = "slaprf"
	HardwareModeSlapRFBLE      TimingHardwareMode = "slaprf_ble"
	HardwareModeSlapRFWiFi     TimingHardwareMode = "slaprf_wifi"
	HardwareModeSlapRFNet      TimingHardwareMode = "slaprf_net"
	HardwareModeLapRF          TimingHardwareMode = "laprf"
	HardwareModeLapRFUSB       TimingHardwareMode = "laprf_usb"
	HardwareModeRotorHazard    TimingHardwareMode = "rotorhazard"
	HardwareModeRotorHazardUSB TimingHardwareMode = "rotorhazard_usb"
	HardwareModeFPVGate        TimingHardwareMode = "fpvgate"
	HardwareModeFPVGateUSBNet  TimingHardwareMode = "fpvgate_usbnet"
	HardwareModeFPVGateUSB     TimingHardwareMode = "fpvgate_usb"
)

// NormalizeTimingHardwareMode canonicalizes a hardware mode value, defaulting to "slaprf".
func NormalizeTimingHardwareMode(m TimingHardwareMode) TimingHardwareMode {
	switch m {
	case HardwareModeSlapRFBLE:
		return HardwareModeSlapRFBLE
	case HardwareModeSlapRFWiFi:
		return HardwareModeSlapRFWiFi
	case HardwareModeSlapRFNet:
		return HardwareModeSlapRFNet
	case HardwareModeLapRF:
		return HardwareModeLapRF
	case HardwareModeLapRFUSB:
		return HardwareModeLapRFUSB
	case HardwareModeRotorHazard:
		return HardwareModeRotorHazard
	case HardwareModeRotorHazardUSB:
		return HardwareModeRotorHazardUSB
	case HardwareModeFPVGate:
		return HardwareModeFPVGate
	case HardwareModeFPVGateUSBNet:
		return HardwareModeFPVGateUSBNet
	case HardwareModeFPVGateUSB:
		return HardwareModeFPVGateUSB
	default:
		return HardwareModeSlapRF
	}
}

// IsSlapRFMode returns true for SlapRF (USB), SlapRF (Bluetooth), SlapRF (Wi-Fi), or SlapRF (Network / PoE) mode.
func IsSlapRFMode(m TimingHardwareMode) bool {
	norm := NormalizeTimingHardwareMode(m)
	return norm == HardwareModeSlapRF || norm == HardwareModeSlapRFBLE || norm == HardwareModeSlapRFWiFi || norm == HardwareModeSlapRFNet
}

// IsSlapRFPrimaryGateHubMode returns true when the SlapRF Hub (`H1`) itself sits at the
// Start/Finish gate by default (`slaprf_ble` Bluetooth Hub, `slaprf_wifi` Wi-Fi Hub, or `slaprf_net` PoE Ethernet Hub).
func IsSlapRFPrimaryGateHubMode(m TimingHardwareMode) bool {
	norm := NormalizeTimingHardwareMode(m)
	return norm == HardwareModeSlapRFBLE || norm == HardwareModeSlapRFWiFi || norm == HardwareModeSlapRFNet
}

// IsLapRFMode returns true for either LapRF 8-Way (Network) or LapRF 8-Way (USB) mode.
func IsLapRFMode(m TimingHardwareMode) bool {
	norm := NormalizeTimingHardwareMode(m)
	return norm == HardwareModeLapRF || norm == HardwareModeLapRFUSB
}

// IsRotorHazardMode returns true for either RotorHazard (Network) or RotorHazard (USB) mode.
func IsRotorHazardMode(m TimingHardwareMode) bool {
	norm := NormalizeTimingHardwareMode(m)
	return norm == HardwareModeRotorHazard || norm == HardwareModeRotorHazardUSB
}

// IsFPVGateMode returns true for FPVGate (Network), FPVGate (USB Networking), or FPVGate (USB Serial) mode.
func IsFPVGateMode(m TimingHardwareMode) bool {
	norm := NormalizeTimingHardwareMode(m)
	return norm == HardwareModeFPVGate || norm == HardwareModeFPVGateUSBNet || norm == HardwareModeFPVGateUSB
}

// IsNode255ScaleMode returns true for external timers using 0..255 Enter/Exit hysteresis thresholds
// (`rotorhazard`, `rotorhazard_usb`, `fpvgate`, `fpvgate_usbnet`, and `fpvgate_usb`).
func IsNode255ScaleMode(m TimingHardwareMode) bool {
	return IsRotorHazardMode(m) || IsFPVGateMode(m)
}

// LatestFirmwareVersion is the current XIAO ESP32-C5 SDR timer firmware build (firmware/slaprf).
const LatestFirmwareVersion = "v0.1.8"

// IsValidSlapRFFingerprint reports whether `fp` is a non-zero 8-hex-digit SlapRF board fingerprint.
func IsValidSlapRFFingerprint(fp string) bool {
	if len(fp) != 8 {
		return false
	}
	nonZero := false
	for i := 0; i < 8; i++ {
		c := fp[i]
		switch {
		case c >= '0' && c <= '9':
			if c != '0' {
				nonZero = true
			}
		case c >= 'A' && c <= 'F', c >= 'a' && c <= 'f':
			nonZero = true
		default:
			return false
		}
	}
	return nonZero
}

// DetectedTimer represents a physical Seeed Studio XIAO ESP32-C5 board discovered over
// the USB Hub (ESP-NOW) or flashed over USB, whether or not it is currently assigned to a gate.
type DetectedTimer struct {
	TimerID         uint8                     `json:"timerId"`
	TimerLabel      string                    `json:"timerLabel"`
	Fingerprint     string                    `json:"fingerprint,omitempty"` // Stable 8-hex-digit board identity stamped at flash time
	Color           string                    `json:"color"`
	IsHub           bool                      `json:"isHub"`
	FirmwareVersion string                    `json:"firmwareVersion,omitempty"`
	BatteryMv       uint16                    `json:"batteryMv"`
	BatteryPct      uint8                     `json:"batteryPct"`
	NoiseFloorDbm   float32                   `json:"noiseFloorDbm"`
	LastRSSI        [MaxPilotPoolSize]float32 `json:"lastRssi"`
	FramesRxCount   uint64                    `json:"framesRxCount"`
	Online          bool                      `json:"online"`
	LastSeenAt      time.Time                 `json:"lastSeenAt"`
}

// DefaultGateColors is the canonical palette assigned to physical timers.
var DefaultGateColors = []string{
	"#d4ff3a",
	"#38bdf8",
	"#f472b6",
	"#fb923c",
	"#a78bfa",
	"#2dd4bf",
	"#facc15",
	"#f87171",
}

// DefaultTimerColor returns the default color for a physical timer ID (1-based).
func DefaultTimerColor(timerID uint8) string {
	if timerID == 0 || len(DefaultGateColors) == 0 {
		return "#d4ff3a"
	}
	return DefaultGateColors[int(timerID-1)%len(DefaultGateColors)]
}

// TrackGate represents a gate on the track and the optional physical XIAO timer assigned to it.
type TrackGate struct {
	GateID          uint8                     `json:"gateId"`                    // Unique gate ID on the course (1..16)
	AssignedTimerID uint8                     `json:"assignedTimerId"`           // Bound hardware timer ID (0 = no timer assigned)
	TimerLabel      string                    `json:"timerLabel"`                // Flashed timer ID / hardware name of the assigned timer
	FirmwareVersion string                    `json:"firmwareVersion,omitempty"` // Running firmware version on the assigned timer (e.g. "v0.1.4")
	Name            string                    `json:"name"`                      // Gate name from Setup; empty means "Gate N" by track position
	Color           string                    `json:"color"`                     // Hex color originating from the Gates section in System
	Role            GateRole                  `json:"role"`                      // START_FINISH or SECTOR_GATE
	TrackOrder      int                       `json:"trackOrder"`                // 0-based sequence index around the track
	MapX            float64                   `json:"mapX"`                      // Normalized 0..1 X coordinate for the 2D track topology view
	MapY            float64                   `json:"mapY"`                      // Normalized 0..1 Y coordinate for the 2D track topology view
	BatteryMv       uint16                    `json:"batteryMv"`                 // 1S LiPo voltage in millivolts (3300..4200 mV)
	BatteryPct      uint8                     `json:"batteryPct"`                // Calculated battery percentage (0..100%)
	NoiseFloorDbm   float32                   `json:"noiseFloorDbm"`             // Ambient 5.8 GHz noise floor in dBm
	LastRSSI        [MaxPilotPoolSize]float32 `json:"lastRssi"`                  // Latest 5.8 GHz RSSI values (dBm)
	// Gate-wide ("All pilots") thresholds at this gate; 0 means unset (fall back to pilot defaults).
	GlobalEnterThreshold   float32 `json:"globalEnterThreshold,omitempty"`
	GlobalExitThreshold    float32 `json:"globalExitThreshold,omitempty"`
	GlobalLapRFThreshold   float32 `json:"globalLaprfThreshold,omitempty"`
	GlobalRHEnterThreshold float32 `json:"globalRhEnterThreshold,omitempty"`
	GlobalRHExitThreshold  float32 `json:"globalRhExitThreshold,omitempty"`
	GlobalThresholdsPinned bool    `json:"globalThresholdsPinned,omitempty"`
	// ThresholdsOverridden is true when this individual gate's "All pilots" thresholds were customized
	// relative to the track-wide ("All timers") baseline. Setting thresholds on "All timers" clears it.
	ThresholdsOverridden bool `json:"thresholdsOverridden,omitempty"`
	// EnterThresholds and ExitThresholds calibrate this gate per pilot slot (same order as LastRSSI).
	// Precedence: per-pilot threshold -> gate Global*Threshold ("All") -> pilot's own default.
	EnterThresholds           [MaxPilotPoolSize]float32 `json:"enterThresholds"`
	ExitThresholds            [MaxPilotPoolSize]float32 `json:"exitThresholds"`
	LapRFThresholds           [MaxPilotPoolSize]float32 `json:"laprfThresholds,omitempty"`
	RHEnterThresholds         [MaxPilotPoolSize]float32 `json:"rhEnterThresholds,omitempty"`
	RHExitThresholds          [MaxPilotPoolSize]float32 `json:"rhExitThresholds,omitempty"`
	PilotCustomThresholds     [MaxPilotPoolSize]bool    `json:"pilotCustomThresholds,omitempty"`
	PilotThresholdsOverridden [MaxPilotPoolSize]bool    `json:"pilotThresholdsOverridden,omitempty"`
	// RuleOverrides are this gate's own timing-rule values across all pilots; unset fields use global rules.
	RuleOverrides GateRuleOverrides `json:"ruleOverrides"`
	// PilotRuleOverrides are per-pilot timing-rule overrides at this gate (keyed by 1-based PilotSlot.SlotIndex).
	// Precedence: PilotRuleOverrides[slotIndex] -> RuleOverrides -> global TimingRules.
	// Treated as immutable copy-on-write so TrackGate struct copies are safe across snapshots.
	PilotRuleOverrides map[int]GateRuleOverrides `json:"pilotRuleOverrides,omitempty"`
	Online        bool              `json:"online"`        // True if frames arrived within the last 2 seconds
	LastSeenAt    time.Time         `json:"lastSeenAt"`    // Host timestamp of last frame
	FramesRxCount uint64            `json:"framesRxCount"` // Total telemetry frames received from this timer
}

// RulesForPilot resolves the effective TimingRules for `slotIndex` at this gate:
// Global `base` -> `g.RuleOverrides` (all pilots at this gate) -> `g.PilotRuleOverrides[slotIndex]`.
func (g TrackGate) RulesForPilot(base TimingRules, slotIndex int) TimingRules {
	if g.PilotRuleOverrides != nil {
		if po, ok := g.PilotRuleOverrides[slotIndex]; ok {
			return base.ForPilotGate(g.RuleOverrides, &po)
		}
	}
	return base.ForGate(g.RuleOverrides)
}

// ComputeBatteryPct converts a 1S LiPo voltage in millivolts (3300..4200 mV) to 0..100%.
func ComputeBatteryPct(mv uint16) uint8 {
	if mv >= 4200 {
		return 100
	}
	if mv <= 3300 {
		return 0
	}
	return uint8(float64(mv-3300) / 900.0 * 100.0)
}

// SimHubTimerID is the timer ID of the simulated Hub. Like the real Hub it is a USB collector
// dongle that holds no gate by default; the user may drag it onto a gate to make it sweep too.
const SimHubTimerID uint8 = 1

// DefaultSimHubLabel is the flashed name of the simulated Hub.
const DefaultSimHubLabel = "H1"

// DefaultTimerLabel returns the default short label for a physical timer:
// "H1" for the Hub, or "T1".."T6" for Spokes (timer IDs 2..7).
func DefaultTimerLabel(timerID uint8, isHub bool) string {
	if isHub {
		return DefaultSimHubLabel
	}
	idx := int(timerID) - 1
	if idx < 1 {
		idx = 1
	}
	return fmt.Sprintf("T%d", idx)
}

// DefaultTrackGates returns the 4-timer default simulator track layout. Every track slot is a
// simulated Spoke (timers 2..5, T1..T4); the first Spoke is the MultiGP Start/Finish
// timer. The simulated Hub (SimHubTimerID) is registered separately off-track.
func DefaultTrackGates() []TrackGate {
	now := time.Now()
	var defaultRssi [MaxPilotPoolSize]float32
	for i := range defaultRssi {
		defaultRssi[i] = -92
	}

	return []TrackGate{
		{
			GateID:          1,
			AssignedTimerID: 2,
			FirmwareVersion: LatestFirmwareVersion,
			Color:           DefaultGateColors[0],
			Role:            GateRoleStartFinish,
			TrackOrder:      0,
			MapX:            0.22,
			MapY:            0.78,
			BatteryMv:       4120,
			BatteryPct:      ComputeBatteryPct(4120),
			NoiseFloorDbm:   -92.0,
			LastRSSI:        defaultRssi,
			Online:          true,
			LastSeenAt:      now,
		},
		{
			GateID:          2,
			AssignedTimerID: 3,
			FirmwareVersion: LatestFirmwareVersion,
			Color:           DefaultGateColors[1],
			Role:            GateRoleSectorGate,
			TrackOrder:      1,
			MapX:            0.24,
			MapY:            0.22,
			BatteryMv:       4080,
			BatteryPct:      ComputeBatteryPct(4080),
			NoiseFloorDbm:   -92.5,
			LastRSSI:        defaultRssi,
			Online:          true,
			LastSeenAt:      now,
		},
		{
			GateID:          3,
			AssignedTimerID: 4,
			FirmwareVersion: LatestFirmwareVersion,
			Color:           DefaultGateColors[2],
			Role:            GateRoleSectorGate,
			TrackOrder:      2,
			MapX:            0.78,
			MapY:            0.24,
			BatteryMv:       3990,
			BatteryPct:      ComputeBatteryPct(3990),
			NoiseFloorDbm:   -91.8,
			LastRSSI:        defaultRssi,
			Online:          true,
			LastSeenAt:      now,
		},
		{
			GateID:          4,
			AssignedTimerID: 5,
			FirmwareVersion: LatestFirmwareVersion,
			Color:           DefaultGateColors[3],
			Role:            GateRoleSectorGate,
			TrackOrder:      3,
			MapX:            0.76,
			MapY:            0.76,
			BatteryMv:       4050,
			BatteryPct:      ComputeBatteryPct(4050),
			NoiseFloorDbm:   -92.2,
			LastRSSI:        defaultRssi,
			Online:          true,
			LastSeenAt:      now,
		},
	}
}

// DemoTrackGates returns the 3-gate showcase track layout used by the browser demo and
// "Restore Demo Data" action: 3 Spoke timers (timers 2..4, T1..T3) paired with off-track
// Hub H1 (timer 1) for 4 SlapRF timers total.
func DemoTrackGates() []TrackGate {
	now := time.Now()
	var defaultRssi [MaxPilotPoolSize]float32
	for i := range defaultRssi {
		defaultRssi[i] = -92
	}

	return []TrackGate{
		{
			GateID:          1,
			AssignedTimerID: 2,
			FirmwareVersion: LatestFirmwareVersion,
			Color:           DefaultGateColors[0],
			Role:            GateRoleStartFinish,
			TrackOrder:      0,
			MapX:            0.24,
			MapY:            0.76,
			BatteryMv:       4140,
			BatteryPct:      ComputeBatteryPct(4140),
			NoiseFloorDbm:   -92.0,
			LastRSSI:        defaultRssi,
			Online:          true,
			LastSeenAt:      now,
		},
		{
			GateID:          2,
			AssignedTimerID: 3,
			FirmwareVersion: LatestFirmwareVersion,
			Color:           DefaultGateColors[1],
			Role:            GateRoleSectorGate,
			TrackOrder:      1,
			MapX:            0.50,
			MapY:            0.22,
			BatteryMv:       4090,
			BatteryPct:      ComputeBatteryPct(4090),
			NoiseFloorDbm:   -92.4,
			LastRSSI:        defaultRssi,
			Online:          true,
			LastSeenAt:      now,
		},
		{
			GateID:          3,
			AssignedTimerID: 4,
			FirmwareVersion: LatestFirmwareVersion,
			Color:           DefaultGateColors[2],
			Role:            GateRoleSectorGate,
			TrackOrder:      2,
			MapX:            0.78,
			MapY:            0.74,
			BatteryMv:       4030,
			BatteryPct:      ComputeBatteryPct(4030),
			NoiseFloorDbm:   -91.9,
			LastRSSI:        defaultRssi,
			Online:          true,
			LastSeenAt:      now,
		},
	}
}

