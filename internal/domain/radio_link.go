package domain

import "sort"

// RadioNoticeKind enumerates admin actions pushed to a handset via BFF Page 0x1F.
const (
	RadioNoticeBuzz   uint8 = 1 // Haptic + double-chime + footer banner
	RadioNoticeModal  uint8 = 2 // High-contrast priority message modal on handset LCD
	RadioNoticeLogout uint8 = 3 // Remote sign-out returning handset to Step 2 onboarding
)

// RadioLinkConfig holds workspace-scoped settings and multi-director role assignments for SlapRF Pilot Link
// (Radio Link for EdgeTX handsets and Mobile Link for phone browsers).
type RadioLinkConfig struct {
	Enabled             bool             `json:"enabled"`
	MobileEnabled       bool             `json:"mobileEnabled"`
	HoldAlertsWhenArmed bool             `json:"holdAlertsWhenArmed"`
	AllowPilotSelfClaim bool             `json:"allowPilotSelfClaim"`
	GlobalDirectorSlots []int            `json:"globalDirectorSlots,omitempty"`
	EventDirectors      map[string][]int `json:"eventDirectors,omitempty"` // key: "race:<raceId>" or "practice:<sessionId>"
	Initialized         bool             `json:"initialized,omitempty"`
}

// DefaultRadioLinkConfig returns the safe default Pilot Link configuration.
func DefaultRadioLinkConfig() RadioLinkConfig {
	return RadioLinkConfig{
		Enabled:             false,
		MobileEnabled:       false,
		HoldAlertsWhenArmed: true,
		AllowPilotSelfClaim: true,
		Initialized:         true,
	}
}

// Normalize sanitizes slice/map fields and fills defaults when loading uninitialized snapshots.
func (c RadioLinkConfig) Normalize() RadioLinkConfig {
	if !c.Initialized {
		def := DefaultRadioLinkConfig()
		c.HoldAlertsWhenArmed = def.HoldAlertsWhenArmed
		c.AllowPilotSelfClaim = def.AllowPilotSelfClaim
		c.Initialized = true
	}
	c.GlobalDirectorSlots = cleanPositiveInts(c.GlobalDirectorSlots)
	if len(c.EventDirectors) > 0 {
		cleanMap := make(map[string][]int, len(c.EventDirectors))
		for k, slots := range c.EventDirectors {
			if k == "" {
				continue
			}
			cs := cleanPositiveInts(slots)
			if len(cs) > 0 {
				cleanMap[k] = cs
			}
		}
		if len(cleanMap) > 0 {
			c.EventDirectors = cleanMap
		} else {
			c.EventDirectors = nil
		}
	} else {
		c.EventDirectors = nil
	}
	return c
}

// Clone returns a deep copy of RadioLinkConfig.
func (c RadioLinkConfig) Clone() RadioLinkConfig {
	out := c
	if len(c.GlobalDirectorSlots) > 0 {
		out.GlobalDirectorSlots = append([]int(nil), c.GlobalDirectorSlots...)
	}
	if len(c.EventDirectors) > 0 {
		out.EventDirectors = make(map[string][]int, len(c.EventDirectors))
		for k, v := range c.EventDirectors {
			out.EventDirectors[k] = append([]int(nil), v...)
		}
	}
	return out
}

func cleanPositiveInts(in []int) []int {
	if len(in) == 0 {
		return nil
	}
	seen := make(map[int]bool, len(in))
	out := make([]int, 0, len(in))
	for _, v := range in {
		if v > 0 && !seen[v] {
			seen[v] = true
			out = append(out, v)
		}
	}
	sort.Ints(out)
	if len(out) == 0 {
		return nil
	}
	return out
}

// RadioAdminNotice represents an unacknowledged admin action queued for delivery to an EdgeTX handset via Page 0x1F.
type RadioAdminNotice struct {
	Seq       uint8  `json:"seq"`
	Kind      uint8  `json:"kind"` // 1=buzz, 2=modal, 3=logout
	Flags     uint8  `json:"flags,omitempty"`
	Title     string `json:"title,omitempty"`
	Message   string `json:"message,omitempty"`
	HeldArmed bool   `json:"heldArmed,omitempty"`
	CreatedAt string `json:"createdAt,omitempty"`
}

// RadioHandsetSession describes one active or paired EdgeTX radio handset known to SlapRF.
type RadioHandsetSession struct {
	UID            string            `json:"uid"`
	PilotSlotIndex int               `json:"pilotSlotIndex"`
	Callsign       string            `json:"callsign"`
	Color          string            `json:"color,omitempty"`
	Band           Band              `json:"band,omitempty"`
	Channel        uint8             `json:"channel,omitempty"`
	FrequencyMHz   uint16            `json:"frequencyMhz,omitempty"`
	Online         bool              `json:"online"`
	LoggedIn       bool              `json:"loggedIn"`
	Armed          bool              `json:"armed"`
	IsDirector     bool              `json:"isDirector"`
	DeviceKind     string            `json:"deviceKind,omitempty"` // "radio" | "fly" | "both"
	Screen         string            `json:"screen"`
	Page           uint8             `json:"page"`
	RemoteIP       string            `json:"remoteIp,omitempty"`
	MdnsHost       string            `json:"mdnsHost,omitempty"`
	PollIntervalMs int               `json:"pollIntervalMs,omitempty"`
	LastSeenAgoMs  int64             `json:"lastSeenAgoMs"`
	LastSeenAt     string            `json:"lastSeenAt,omitempty"`
	PendingNotice  *RadioAdminNotice `json:"pendingNotice,omitempty"`
}

// RadioLinkEventRoleSummary summarizes an event (Race or Practice) and the pilot slots authorized to direct it.
type RadioLinkEventRoleSummary struct {
	Key           string `json:"key"`  // "race:<raceId>" or "practice:<sessionId>"
	Kind          string `json:"kind"` // "race" | "practice"
	ID            string `json:"id"`
	Name          string `json:"name"`
	Active        bool   `json:"active"`
	DirectorSlots []int  `json:"directorSlots"`
}

// RadioLinkSnapshot is the full real-time Radio Link state exposed via REST and `/v1/ws/stream`.
type RadioLinkSnapshot struct {
	Config        RadioLinkConfig             `json:"config"`
	Sessions      []RadioHandsetSession       `json:"sessions"`
	Events        []RadioLinkEventRoleSummary `json:"events"`
	OnlineCount   int                         `json:"onlineCount"`
	ArmedCount    int                         `json:"armedCount"`
	DirectorCount int                         `json:"directorCount"`
}
