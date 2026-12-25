package tracker

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"slaprf/internal/domain"
)

const radioHandsetOnlineTimeout = 6 * time.Second

// RadioLinkEventSubscriber is an optional subscriber interface notified when Radio Link config,
// director roles, handset connectivity/screen/arm status, or admin notices change.
type RadioLinkEventSubscriber interface {
	OnRadioLinkUpdated(snap domain.RadioLinkSnapshot, summary string)
}

// RadioLinkConfigPatch carries partial updates to RadioLinkConfig.
type RadioLinkConfigPatch struct {
	Enabled             *bool             `json:"enabled,omitempty"`
	HoldAlertsWhenArmed *bool             `json:"holdAlertsWhenArmed,omitempty"`
	AllowPilotSelfClaim *bool             `json:"allowPilotSelfClaim,omitempty"`
	GlobalDirectorSlots *[]int            `json:"globalDirectorSlots,omitempty"`
	EventDirectors      *map[string][]int `json:"eventDirectors,omitempty"`
}

type radioHandsetLiveEntry struct {
	uid            string
	slotIndex      int
	page           uint8
	screen         string
	remoteIP       string
	armed          bool
	loggedIn       bool
	signedOutAdmin bool
	lastSeenWall   time.Time
	prevSeenWall   time.Time
	pollIntervalMs int
	nextNoticeSeq  uint8
	pendingNotice  *domain.RadioAdminNotice
}

func normalizeRadioLinkUID(raw string) string {
	var b strings.Builder
	for i := 0; i < len(raw); i++ {
		c := raw[i]
		switch {
		case c >= '0' && c <= '9':
			b.WriteByte(c)
		case c >= 'a' && c <= 'f':
			b.WriteByte(c - 'a' + 'A')
		case c >= 'A' && c <= 'F':
			b.WriteByte(c)
		}
	}
	s := b.String()
	if len(s) == 12 {
		return s
	}
	return strings.ToUpper(strings.TrimSpace(raw))
}

// RadioLinkConfig returns the current Radio Link settings and director role assignments.
func (e *Engine) RadioLinkConfig() domain.RadioLinkConfig {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.radioLinkCfg.Normalize().Clone()
}

// UpdateRadioLinkConfig applies partial configuration updates and notifies stream subscribers.
func (e *Engine) UpdateRadioLinkConfig(patch RadioLinkConfigPatch) domain.RadioLinkSnapshot {
	e.mu.Lock()
	cfg := e.radioLinkCfg.Normalize()
	if patch.Enabled != nil {
		cfg.Enabled = *patch.Enabled
	}
	if patch.HoldAlertsWhenArmed != nil {
		cfg.HoldAlertsWhenArmed = *patch.HoldAlertsWhenArmed
	}
	if patch.AllowPilotSelfClaim != nil {
		cfg.AllowPilotSelfClaim = *patch.AllowPilotSelfClaim
	}
	if patch.GlobalDirectorSlots != nil {
		cfg.GlobalDirectorSlots = append([]int(nil), (*patch.GlobalDirectorSlots)...)
	}
	if patch.EventDirectors != nil {
		if len(*patch.EventDirectors) == 0 {
			cfg.EventDirectors = nil
		} else {
			cfg.EventDirectors = make(map[string][]int, len(*patch.EventDirectors))
			for k, v := range *patch.EventDirectors {
				cfg.EventDirectors[k] = append([]int(nil), v...)
			}
		}
		e.syncLegacyEventDirectorsLocked(cfg)
	}
	e.radioLinkCfg = cfg.Normalize()
	snap := e.buildRadioLinkSnapshotLocked(time.Now())
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.Unlock()

	e.notifyRadioLinkUpdated(snap, "Radio Link settings updated", subs)
	return snap
}

// UpdateRadioLinkRoles atomically replaces global director slots and per-event director slot lists,
// synchronizing primary director fields on Race & Practice sessions for backwards compatibility.
func (e *Engine) UpdateRadioLinkRoles(globalSlots []int, eventDirectors map[string][]int) domain.RadioLinkSnapshot {
	e.mu.Lock()
	cfg := e.radioLinkCfg.Normalize()
	cfg.GlobalDirectorSlots = append([]int(nil), globalSlots...)
	if len(eventDirectors) == 0 {
		cfg.EventDirectors = nil
	} else {
		cfg.EventDirectors = make(map[string][]int, len(eventDirectors))
		for k, v := range eventDirectors {
			cfg.EventDirectors[k] = append([]int(nil), v...)
		}
	}
	cfg = cfg.Normalize()
	e.radioLinkCfg = cfg
	e.syncLegacyEventDirectorsLocked(cfg)
	snap := e.buildRadioLinkSnapshotLocked(time.Now())
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.Unlock()

	e.notifyRadioLinkUpdated(snap, "Radio Link director roles updated", subs)
	e.notifyRaceUpdated(domain.RaceTournamentState{}, nil, subs)
	return snap
}

func (e *Engine) syncLegacyEventDirectorsLocked(cfg domain.RadioLinkConfig) {
	slotInfo := func(slot int) (string, string) {
		if slot <= 0 {
			return "", ""
		}
		for _, p := range e.pilots {
			if p.SlotIndex == slot {
				uid := strings.TrimSpace(p.ELRSRadioUID)
				if uid == "" {
					uid = strings.TrimSpace(p.ELRSGogglesUID)
				}
				return p.Callsign, normalizeRadioLinkUID(uid)
			}
		}
		return "", ""
	}

	applyRace := func(r *domain.RaceTournamentState) {
		if r == nil || strings.TrimSpace(r.RaceID) == "" {
			return
		}
		key := "race:" + strings.TrimSpace(r.RaceID)
		slots, exists := cfg.EventDirectors[key]
		if !exists {
			// Clear if eventDirectors map explicitly omitted it
			r.DirectorSlotIndex = 0
			r.DirectorCallsign = ""
			r.DirectorRadioUID = ""
			return
		}
		if len(slots) > 0 {
			r.DirectorSlotIndex = slots[0]
			cs, uid := slotInfo(slots[0])
			r.DirectorCallsign = cs
			r.DirectorRadioUID = uid
		} else {
			r.DirectorSlotIndex = 0
			r.DirectorCallsign = ""
			r.DirectorRadioUID = ""
		}
	}

	applyRace(&e.raceState)
	for i := range e.eventState.Races {
		applyRace(&e.eventState.Races[i])
	}
	for i := range e.practiceState.Sessions {
		s := &e.practiceState.Sessions[i]
		if strings.TrimSpace(s.SessionID) == "" {
			continue
		}
		key := "practice:" + strings.TrimSpace(s.SessionID)
		slots := cfg.EventDirectors[key]
		if len(slots) > 0 {
			s.DirectorSlotIndex = slots[0]
			cs, uid := slotInfo(slots[0])
			s.DirectorCallsign = cs
			s.DirectorRadioUID = uid
		} else {
			s.DirectorSlotIndex = 0
			s.DirectorCallsign = ""
			s.DirectorRadioUID = ""
		}
	}
}

// IsPilotAuthorizedDirector checks whether `(slotIndex, radioUID)` is authorized to direct
// the specified `"race"` or `"practice"` event (via GlobalDirectorSlots, multi-director EventDirectors,
// or legacy single-director fields). Also returns `unclaimed=true` when the event has zero directors assigned.
func (e *Engine) IsPilotAuthorizedDirector(kind, eventID string, slotIndex int, radioUID string) (authorized bool, unclaimed bool) {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.isPilotAuthorizedDirectorLocked(kind, eventID, slotIndex, radioUID)
}

func (e *Engine) isPilotAuthorizedDirectorLocked(kind, eventID string, slotIndex int, radioUID string) (bool, bool) {
	cfg := e.radioLinkCfg.Normalize()
	if slotIndex > 0 {
		for _, gs := range cfg.GlobalDirectorSlots {
			if gs == slotIndex {
				return true, false
			}
		}
	}
	normUID := normalizeRadioLinkUID(radioUID)
	key := strings.TrimSpace(kind) + ":" + strings.TrimSpace(eventID)
	evSlots := cfg.EventDirectors[key]

	var legacySlot int
	var legacyUID string
	if kind == "race" {
		if strings.TrimSpace(e.raceState.RaceID) == strings.TrimSpace(eventID) {
			legacySlot = e.raceState.DirectorSlotIndex
			legacyUID = normalizeRadioLinkUID(e.raceState.DirectorRadioUID)
		} else {
			for i := range e.eventState.Races {
				if strings.TrimSpace(e.eventState.Races[i].RaceID) == strings.TrimSpace(eventID) {
					legacySlot = e.eventState.Races[i].DirectorSlotIndex
					legacyUID = normalizeRadioLinkUID(e.eventState.Races[i].DirectorRadioUID)
					break
				}
			}
		}
	} else if kind == "practice" {
		for i := range e.practiceState.Sessions {
			if strings.TrimSpace(e.practiceState.Sessions[i].SessionID) == strings.TrimSpace(eventID) {
				legacySlot = e.practiceState.Sessions[i].DirectorSlotIndex
				legacyUID = normalizeRadioLinkUID(e.practiceState.Sessions[i].DirectorRadioUID)
				break
			}
		}
	}

	hasAnyDirector := len(cfg.GlobalDirectorSlots) > 0 || len(evSlots) > 0 || legacySlot > 0 || legacyUID != ""
	if slotIndex > 0 {
		for _, s := range evSlots {
			if s == slotIndex {
				return true, false
			}
		}
		if legacySlot > 0 && legacySlot == slotIndex {
			return true, false
		}
	}
	if normUID != "" && legacyUID != "" && normUID == legacyUID {
		return true, false
	}
	if !hasAnyDirector {
		return false, true
	}
	return false, false
}

// IsPilotAnyDirector reports whether `(slotIndex, radioUID)` directs at least one event or is a Global Director.
func (e *Engine) IsPilotAnyDirector(slotIndex int, radioUID string) bool {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.isPilotAnyDirectorLocked(slotIndex, radioUID)
}

func (e *Engine) isPilotAnyDirectorLocked(slotIndex int, radioUID string) bool {
	cfg := e.radioLinkCfg.Normalize()
	if slotIndex > 0 {
		for _, gs := range cfg.GlobalDirectorSlots {
			if gs == slotIndex {
				return true
			}
		}
		for _, slots := range cfg.EventDirectors {
			for _, s := range slots {
				if s == slotIndex {
					return true
				}
			}
		}
	}
	normUID := normalizeRadioLinkUID(radioUID)
	checkLegacy := func(lSlot int, lUID string) bool {
		if slotIndex > 0 && lSlot == slotIndex {
			return true
		}
		u := normalizeRadioLinkUID(lUID)
		return normUID != "" && u != "" && normUID == u
	}
	if checkLegacy(e.raceState.DirectorSlotIndex, e.raceState.DirectorRadioUID) {
		return true
	}
	for i := range e.eventState.Races {
		if checkLegacy(e.eventState.Races[i].DirectorSlotIndex, e.eventState.Races[i].DirectorRadioUID) {
			return true
		}
	}
	for i := range e.practiceState.Sessions {
		if checkLegacy(e.practiceState.Sessions[i].DirectorSlotIndex, e.practiceState.Sessions[i].DirectorRadioUID) {
			return true
		}
	}
	return false
}

// RecordRadioHandsetPoll updates live telemetry for an EdgeTX handset polling `/v1/radio/frame`
// and emits a debounced stream update only when visible session state changes.
func (e *Engine) RecordRadioHandsetPoll(uid string, slotIndex int, page uint8, screen, remoteIP string, armed, loggedIn bool) {
	normUID := normalizeRadioLinkUID(uid)
	if normUID == "" {
		return
	}
	now := time.Now()
	e.mu.Lock()
	if e.radioHandsets == nil {
		e.radioHandsets = make(map[string]*radioHandsetLiveEntry)
	}
	ent, ok := e.radioHandsets[normUID]
	wasOnline := ok && now.Sub(ent.lastSeenWall) <= radioHandsetOnlineTimeout
	if !ok {
		ent = &radioHandsetLiveEntry{uid: normUID}
		e.radioHandsets[normUID] = ent
	}
	// If admin forced sign-out, keep loggedIn=false until the handset leaves active app pages back to onboarding (0x10/0x11/0x1A/0x1C) or explicitly signs in again.
	if ent.signedOutAdmin {
		if page == 0x10 || page == 0x11 || page == 0x1A || page == 0x1C {
			loggedIn = false
		} else if loggedIn {
			ent.signedOutAdmin = false
		}
	}
	changed := !wasOnline ||
		ent.slotIndex != slotIndex ||
		ent.screen != screen ||
		ent.armed != armed ||
		ent.loggedIn != loggedIn ||
		(remoteIP != "" && ent.remoteIP != remoteIP)

	if !ent.lastSeenWall.IsZero() {
		dtMs := int(now.Sub(ent.lastSeenWall).Milliseconds())
		if dtMs >= 40 && dtMs <= 5000 {
			if ent.pollIntervalMs == 0 {
				ent.pollIntervalMs = dtMs
			} else {
				ent.pollIntervalMs = (ent.pollIntervalMs*3 + dtMs) / 4
			}
		}
	}
	ent.prevSeenWall = ent.lastSeenWall
	ent.lastSeenWall = now
	ent.slotIndex = slotIndex
	ent.page = page
	ent.screen = screen
	if remoteIP != "" {
		ent.remoteIP = remoteIP
	}
	ent.armed = armed
	ent.loggedIn = loggedIn

	if !changed {
		e.mu.Unlock()
		return
	}
	snap := e.buildRadioLinkSnapshotLocked(now)
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.Unlock()

	e.notifyRadioLinkUpdated(snap, "", subs)
}

// IsRadioSignedOutByAdmin reports whether an admin remotely signed out `uid` and the handset has not yet re-authenticated.
func (e *Engine) IsRadioSignedOutByAdmin(uid string) bool {
	normUID := normalizeRadioLinkUID(uid)
	if normUID == "" {
		return false
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	if ent, ok := e.radioHandsets[normUID]; ok {
		return ent.signedOutAdmin
	}
	return false
}

// ClearRadioSignedOutByAdmin clears the admin sign-out latch when the user completes sign-in / event join on the handset.
func (e *Engine) ClearRadioSignedOutByAdmin(uid string) {
	normUID := normalizeRadioLinkUID(uid)
	if normUID == "" {
		return
	}
	e.mu.Lock()
	if ent, ok := e.radioHandsets[normUID]; ok {
		ent.signedOutAdmin = false
		ent.loggedIn = true
	}
	e.mu.Unlock()
}

// PopDeliverableRadioNotice returns the pending Page 0x1F admin notice for `uid` if ready for delivery.
// When `HoldAlertsWhenArmed` is enabled (or for `RadioNoticeLogout`), notices are safely held while `currentlyArmed`.
func (e *Engine) PopDeliverableRadioNotice(uid string, currentlyArmed bool) *domain.RadioAdminNotice {
	normUID := normalizeRadioLinkUID(uid)
	if normUID == "" {
		return nil
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	ent, ok := e.radioHandsets[normUID]
	if !ok || ent.pendingNotice == nil {
		return nil
	}
	n := ent.pendingNotice
	cfg := e.radioLinkCfg.Normalize()
	if currentlyArmed && (n.Kind == domain.RadioNoticeLogout || cfg.HoldAlertsWhenArmed) {
		n.HeldArmed = true
		return nil
	}
	n.HeldArmed = false
	cp := *n
	return &cp
}

// AckRadioNotice acknowledges receipt of Page 0x1F `seq` from handset `uid`.
func (e *Engine) AckRadioNotice(uid string, seq uint8) bool {
	normUID := normalizeRadioLinkUID(uid)
	if normUID == "" || seq == 0 {
		return false
	}
	e.mu.Lock()
	ent, ok := e.radioHandsets[normUID]
	if !ok || ent.pendingNotice == nil || ent.pendingNotice.Seq != seq {
		e.mu.Unlock()
		return false
	}
	kind := ent.pendingNotice.Kind
	ent.pendingNotice = nil
	if kind == domain.RadioNoticeLogout {
		ent.loggedIn = false
		ent.signedOutAdmin = true
		ent.screen = "Step 2 · Sign in"
	}
	snap := e.buildRadioLinkSnapshotLocked(time.Now())
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.Unlock()

	e.notifyRadioLinkUpdated(snap, "Handset acknowledged admin notice", subs)
	return true
}

// EnqueueRadioNotice queues a Page 0x1F admin notice (`RadioNoticeBuzz`, `RadioNoticeModal`, or `RadioNoticeLogout`)
// for `target` (`"all"`, `"staged"`, `"slot:<N>"`, numeric slot, or 12-hex radio UID).
func (e *Engine) EnqueueRadioNotice(target string, kind uint8, flags uint8, title, message string) (int, domain.RadioLinkSnapshot, error) {
	t := strings.TrimSpace(target)
	if t == "" {
		return 0, domain.RadioLinkSnapshot{}, fmt.Errorf("target is required")
	}
	now := time.Now()
	e.mu.Lock()
	if e.radioHandsets == nil {
		e.radioHandsets = make(map[string]*radioHandsetLiveEntry)
	}

	targetUIDs := e.resolveNoticeTargetUIDsLocked(t, now)
	if len(targetUIDs) == 0 {
		snap := e.buildRadioLinkSnapshotLocked(now)
		e.mu.Unlock()
		return 0, snap, fmt.Errorf("no matching handset found for %q", target)
	}

	cleanTitle := strings.TrimSpace(title)
	if cleanTitle == "" {
		switch kind {
		case domain.RadioNoticeBuzz:
			cleanTitle = "BUZZ"
		case domain.RadioNoticeLogout:
			cleanTitle = "SIGNED OUT"
		default:
			cleanTitle = "RACE CONTROL"
		}
	}
	if len(cleanTitle) > 12 {
		cleanTitle = cleanTitle[:12]
	}
	cleanMsg := strings.TrimSpace(message)
	if len(cleanMsg) > 40 {
		cleanMsg = cleanMsg[:40]
	}
	cfg := e.radioLinkCfg.Normalize()

	queued := 0
	for _, u := range targetUIDs {
		ent, ok := e.radioHandsets[u]
		if !ok {
			ent = &radioHandsetLiveEntry{uid: u}
			e.radioHandsets[u] = ent
		}
		if kind == domain.RadioNoticeLogout && ent.armed {
			continue // Never force-logout an armed pilot in flight
		}
		ent.nextNoticeSeq = (ent.nextNoticeSeq % 250) + 1
		held := ent.armed && (kind == domain.RadioNoticeLogout || cfg.HoldAlertsWhenArmed)
		ent.pendingNotice = &domain.RadioAdminNotice{
			Seq:       ent.nextNoticeSeq,
			Kind:      kind,
			Flags:     flags,
			Title:     cleanTitle,
			Message:   cleanMsg,
			HeldArmed: held,
			CreatedAt: now.Format(time.RFC3339),
		}
		if kind == domain.RadioNoticeLogout {
			ent.signedOutAdmin = true
		}
		queued++
	}
	if queued == 0 {
		snap := e.buildRadioLinkSnapshotLocked(now)
		e.mu.Unlock()
		return 0, snap, fmt.Errorf("cannot sign out handset while pilot's quad is armed")
	}

	snap := e.buildRadioLinkSnapshotLocked(now)
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.Unlock()

	actionName := "notice"
	switch kind {
	case domain.RadioNoticeBuzz:
		actionName = "buzz"
	case domain.RadioNoticeModal:
		actionName = "priority message"
	case domain.RadioNoticeLogout:
		actionName = "remote logout"
	}
	e.notifyRadioLinkUpdated(snap, fmt.Sprintf("Sent %s to %d handset(s)", actionName, queued), subs)
	return queued, snap, nil
}

// UnpairRadioHandset clears the paired `ELRSRadioUID` on matching pilot slot(s) and, if the handset
// is currently online, queues a `RadioNoticeLogout` notice kicking it back to Step 2 sign-in.
// Offline handset entries are pruned immediately. Refuses if any target handset is currently armed.
func (e *Engine) UnpairRadioHandset(target, title, message string) (int, []string, domain.RadioLinkSnapshot, error) {
	t := strings.TrimSpace(target)
	if t == "" {
		return 0, nil, domain.RadioLinkSnapshot{}, fmt.Errorf("target is required")
	}
	now := time.Now()

	e.mu.Lock()
	if e.radioHandsets == nil {
		e.radioHandsets = make(map[string]*radioHandsetLiveEntry)
	}

	targetUIDs := e.resolveNoticeTargetUIDsLocked(t, now)
	uidSet := make(map[string]bool, len(targetUIDs))
	for _, u := range targetUIDs {
		uidSet[u] = true
	}

	slotSet := make(map[int]bool)
	low := strings.ToLower(t)
	slotStr := strings.TrimPrefix(low, "slot:")
	if slotNum, err := strconv.Atoi(slotStr); err == nil && slotNum > 0 && len(slotStr) <= 4 {
		slotSet[slotNum] = true
	}
	for u := range uidSet {
		if ent, ok := e.radioHandsets[u]; ok && ent.slotIndex > 0 {
			slotSet[ent.slotIndex] = true
		}
	}
	for _, p := range e.pilots {
		pu := normalizeRadioLinkUID(p.ELRSRadioUID)
		if slotSet[p.SlotIndex] || (pu != "" && uidSet[pu]) {
			slotSet[p.SlotIndex] = true
			if pu != "" && !uidSet[pu] {
				uidSet[pu] = true
				targetUIDs = append(targetUIDs, pu)
			}
		}
	}
	for u, ent := range e.radioHandsets {
		if ent.slotIndex > 0 && slotSet[ent.slotIndex] && !uidSet[u] {
			uidSet[u] = true
			targetUIDs = append(targetUIDs, u)
		}
	}

	if len(targetUIDs) == 0 && len(slotSet) == 0 {
		snap := e.buildRadioLinkSnapshotLocked(now)
		e.mu.Unlock()
		return 0, nil, snap, fmt.Errorf("no matching handset found for %q", target)
	}

	for _, u := range targetUIDs {
		if ent, ok := e.radioHandsets[u]; ok {
			online := !ent.lastSeenWall.IsZero() && now.Sub(ent.lastSeenWall) <= radioHandsetOnlineTimeout
			if online && ent.armed {
				snap := e.buildRadioLinkSnapshotLocked(now)
				e.mu.Unlock()
				return 0, nil, snap, fmt.Errorf("cannot unpair handset while pilot's quad is armed")
			}
		}
	}

	cleanTitle := strings.TrimSpace(title)
	if cleanTitle == "" {
		cleanTitle = "UNPAIRED"
	}
	if len(cleanTitle) > 12 {
		cleanTitle = cleanTitle[:12]
	}
	cleanMsg := strings.TrimSpace(message)
	if cleanMsg == "" {
		cleanMsg = "Unpaired by Race Director"
	}
	if len(cleanMsg) > 40 {
		cleanMsg = cleanMsg[:40]
	}

	var pilotsToClear []domain.PilotSlot
	for _, p := range e.pilots {
		if slotSet[p.SlotIndex] && strings.TrimSpace(p.ELRSRadioUID) != "" {
			cp := p
			cp.ELRSRadioUID = ""
			pilotsToClear = append(pilotsToClear, cp)
		}
	}

	unpairedCount := 0
	for _, u := range targetUIDs {
		ent, ok := e.radioHandsets[u]
		if !ok {
			unpairedCount++
			continue
		}
		online := !ent.lastSeenWall.IsZero() && now.Sub(ent.lastSeenWall) <= radioHandsetOnlineTimeout
		if !online {
			delete(e.radioHandsets, u)
			unpairedCount++
			continue
		}
		ent.slotIndex = 0
		ent.loggedIn = false
		ent.signedOutAdmin = true
		ent.nextNoticeSeq = (ent.nextNoticeSeq % 250) + 1
		ent.pendingNotice = &domain.RadioAdminNotice{
			Seq:       ent.nextNoticeSeq,
			Kind:      domain.RadioNoticeLogout,
			Title:     cleanTitle,
			Message:   cleanMsg,
			HeldArmed: false,
			CreatedAt: now.Format(time.RFC3339),
		}
		unpairedCount++
	}
	if unpairedCount == 0 && len(pilotsToClear) > 0 {
		unpairedCount = len(pilotsToClear)
	}
	e.mu.Unlock()

	for _, slot := range pilotsToClear {
		_ = e.UpdatePilotSlot(slot)
	}

	e.mu.RLock()
	snap := e.buildRadioLinkSnapshotLocked(time.Now())
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.RUnlock()

	e.notifyRadioLinkUpdated(snap, fmt.Sprintf("Unpaired %d handset(s)", unpairedCount), subs)
	return unpairedCount, targetUIDs, snap, nil
}

func (e *Engine) resolveNoticeTargetUIDsLocked(target string, now time.Time) []string {
	low := strings.ToLower(strings.TrimSpace(target))
	seen := make(map[string]bool)
	var out []string
	add := func(u string) {
		nu := normalizeRadioLinkUID(u)
		if nu != "" && !seen[nu] {
			seen[nu] = true
			out = append(out, nu)
		}
	}

	pilotUID := func(slot int) string {
		for _, p := range e.pilots {
			if p.SlotIndex == slot {
				if u := strings.TrimSpace(p.ELRSRadioUID); u != "" {
					return normalizeRadioLinkUID(u)
				}
				if u := strings.TrimSpace(p.ELRSGogglesUID); u != "" {
					return normalizeRadioLinkUID(u)
				}
			}
		}
		return ""
	}

	switch low {
	case "all":
		for u, ent := range e.radioHandsets {
			if now.Sub(ent.lastSeenWall) <= radioHandsetOnlineTimeout {
				add(u)
			}
		}
		return out
	case "staged":
		activeID := strings.TrimSpace(e.raceState.ActiveHeatID)
		for i := range e.raceState.Heats {
			h := &e.raceState.Heats[i]
			if h.ID != activeID {
				continue
			}
			for _, seat := range h.Seats {
				if seat.PilotSlotIndex <= 0 {
					continue
				}
				for u, ent := range e.radioHandsets {
					if ent.slotIndex == seat.PilotSlotIndex && now.Sub(ent.lastSeenWall) <= radioHandsetOnlineTimeout {
						add(u)
					}
				}
				if u := pilotUID(seat.PilotSlotIndex); u != "" {
					if ent, ok := e.radioHandsets[u]; ok && now.Sub(ent.lastSeenWall) <= radioHandsetOnlineTimeout {
						add(u)
					}
				}
			}
			break
		}
		return out
	}

	slotStr := strings.TrimPrefix(low, "slot:")
	if slotNum, err := strconv.Atoi(slotStr); err == nil && slotNum > 0 && len(slotStr) <= 4 {
		for u, ent := range e.radioHandsets {
			if ent.slotIndex == slotNum && now.Sub(ent.lastSeenWall) <= radioHandsetOnlineTimeout {
				add(u)
			}
		}
		if len(out) == 0 {
			for u, ent := range e.radioHandsets {
				if ent.slotIndex == slotNum {
					add(u)
				}
			}
		}
		if len(out) == 0 {
			if u := pilotUID(slotNum); u != "" {
				add(u)
			}
		}
		return out
	}

	nu := normalizeRadioLinkUID(target)
	if nu != "" {
		add(nu)
	}
	return out
}

// RadioLinkSnapshot returns a point-in-time snapshot of Radio Link config, handsets, and event roles.
func (e *Engine) RadioLinkSnapshot() domain.RadioLinkSnapshot {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return e.buildRadioLinkSnapshotLocked(time.Now())
}

func (e *Engine) buildRadioLinkSnapshotLocked(now time.Time) domain.RadioLinkSnapshot {
	cfg := e.radioLinkCfg.Normalize().Clone()

	pilotBySlot := make(map[int]domain.PilotSlot, len(e.pilots))
	pilotByUID := make(map[string]domain.PilotSlot, len(e.pilots))
	for _, p := range e.pilots {
		pilotBySlot[p.SlotIndex] = p
		if u := normalizeRadioLinkUID(p.ELRSRadioUID); len(u) == 12 {
			pilotByUID[u] = p
		}
	}

	seenUID := make(map[string]bool)
	sessions := make([]domain.RadioHandsetSession, 0, len(e.radioHandsets)+len(pilotByUID))
	onlineCount := 0
	armedCount := 0

	for uid, ent := range e.radioHandsets {
		seenUID[uid] = true
		online := !ent.lastSeenWall.IsZero() && now.Sub(ent.lastSeenWall) <= radioHandsetOnlineTimeout
		slot := ent.slotIndex
		var p domain.PilotSlot
		var hasPilot bool
		if slot > 0 {
			p, hasPilot = pilotBySlot[slot]
		}
		if !hasPilot {
			if mp, ok := pilotByUID[uid]; ok {
				p = mp
				hasPilot = true
				slot = mp.SlotIndex
			}
		}
		cs := p.Callsign
		if cs == "" {
			if slot > 0 {
				cs = fmt.Sprintf("Pilot #%d", slot)
			} else {
				cs = "Unpaired handset"
			}
		}
		armed := online && ent.armed
		if online {
			onlineCount++
		}
		if armed {
			armedCount++
		}
		agoMs := int64(0)
		lastSeenStr := ""
		if !ent.lastSeenWall.IsZero() {
			agoMs = now.Sub(ent.lastSeenWall).Milliseconds()
			if agoMs < 0 {
				agoMs = 0
			}
			lastSeenStr = ent.lastSeenWall.Format(time.RFC3339)
		}
		scr := ent.screen
		if !online {
			scr = "Offline"
		} else if scr == "" {
			scr = "Connected"
		}
		var pendCopy *domain.RadioAdminNotice
		if ent.pendingNotice != nil {
			cp := *ent.pendingNotice
			pendCopy = &cp
		}
		sessions = append(sessions, domain.RadioHandsetSession{
			UID:            uid,
			PilotSlotIndex: slot,
			Callsign:       cs,
			Color:          p.Color,
			Band:           p.Band,
			Channel:        p.Channel,
			FrequencyMHz:   p.FrequencyMHz,
			Online:         online,
			LoggedIn:       ent.loggedIn && !ent.signedOutAdmin && slot > 0,
			Armed:          armed,
			IsDirector:     e.isPilotAnyDirectorLocked(slot, uid),
			Screen:         scr,
			Page:           ent.page,
			RemoteIP:       ent.remoteIP,
			PollIntervalMs: ent.pollIntervalMs,
			LastSeenAgoMs:  agoMs,
			LastSeenAt:     lastSeenStr,
			PendingNotice:  pendCopy,
		})
	}

	// Append paired directory pilots whose handsets have not polled yet so admins can inspect roles & pairing.
	for _, p := range e.pilots {
		uid := normalizeRadioLinkUID(p.ELRSRadioUID)
		if len(uid) != 12 || seenUID[uid] {
			continue
		}
		seenUID[uid] = true
		sessions = append(sessions, domain.RadioHandsetSession{
			UID:            uid,
			PilotSlotIndex: p.SlotIndex,
			Callsign:       p.Callsign,
			Color:          p.Color,
			Band:           p.Band,
			Channel:        p.Channel,
			FrequencyMHz:   p.FrequencyMHz,
			Online:         false,
			LoggedIn:       false,
			Armed:          false,
			IsDirector:     e.isPilotAnyDirectorLocked(p.SlotIndex, uid),
			Screen:         "Offline",
			LastSeenAgoMs:  -1,
		})
	}

	sort.SliceStable(sessions, func(i, j int) bool {
		if sessions[i].Online != sessions[j].Online {
			return sessions[i].Online
		}
		if sessions[i].Armed != sessions[j].Armed {
			return sessions[i].Armed
		}
		if sessions[i].PilotSlotIndex != sessions[j].PilotSlotIndex {
			if sessions[i].PilotSlotIndex == 0 {
				return false
			}
			if sessions[j].PilotSlotIndex == 0 {
				return true
			}
			return sessions[i].PilotSlotIndex < sessions[j].PilotSlotIndex
		}
		return sessions[i].UID < sessions[j].UID
	})

	// Build unified Event Role Summary across all Races and Practice sessions.
	events := e.collectEventRoleSummariesLocked(cfg)

	dirSet := make(map[int]bool)
	for _, gs := range cfg.GlobalDirectorSlots {
		if gs > 0 {
			dirSet[gs] = true
		}
	}
	for _, ev := range events {
		for _, ds := range ev.DirectorSlots {
			if ds > 0 {
				dirSet[ds] = true
			}
		}
	}

	return domain.RadioLinkSnapshot{
		Config:        cfg,
		Sessions:      sessions,
		Events:        events,
		OnlineCount:   onlineCount,
		ArmedCount:    armedCount,
		DirectorCount: len(dirSet),
	}
}

func (e *Engine) collectEventRoleSummariesLocked(cfg domain.RadioLinkConfig) []domain.RadioLinkEventRoleSummary {
	var events []domain.RadioLinkEventRoleSummary
	seenRace := make(map[string]bool)

	mergeSlots := func(key string, legacySlot int) []int {
		seen := make(map[int]bool)
		var res []int
		for _, s := range cfg.EventDirectors[key] {
			if s > 0 && !seen[s] {
				seen[s] = true
				res = append(res, s)
			}
		}
		if legacySlot > 0 && !seen[legacySlot] {
			if _, explicit := cfg.EventDirectors[key]; !explicit {
				res = append(res, legacySlot)
			}
		}
		sort.Ints(res)
		return res
	}

	addRace := func(r *domain.RaceTournamentState) {
		if r == nil {
			return
		}
		rid := strings.TrimSpace(r.RaceID)
		if rid == "" || seenRace[rid] {
			return
		}
		seenRace[rid] = true
		nm := strings.TrimSpace(r.Config.EventName)
		if nm == "" {
			nm = "Race Event"
		}
		key := "race:" + rid
		events = append(events, domain.RadioLinkEventRoleSummary{
			Key:           key,
			Kind:          "race",
			ID:            rid,
			Name:          nm,
			Active:        r.Lifecycle == domain.LifecycleActive && !r.IsComplete,
			DirectorSlots: mergeSlots(key, r.DirectorSlotIndex),
		})
	}

	for i := range e.eventState.Races {
		addRace(&e.eventState.Races[i])
	}
	addRace(&e.raceState)

	for i := range e.practiceState.Sessions {
		s := &e.practiceState.Sessions[i]
		sid := strings.TrimSpace(s.SessionID)
		if sid == "" {
			continue
		}
		nm := strings.TrimSpace(s.Name)
		if nm == "" {
			nm = "Practice Session"
		}
		key := "practice:" + sid
		events = append(events, domain.RadioLinkEventRoleSummary{
			Key:           key,
			Kind:          "practice",
			ID:            sid,
			Name:          nm,
			Active:        s.Active && !s.Paused,
			DirectorSlots: mergeSlots(key, s.DirectorSlotIndex),
		})
	}
	return events
}

func (e *Engine) notifyRadioLinkUpdated(snap domain.RadioLinkSnapshot, summary string, subs []EventSubscriber) {
	for _, s := range subs {
		if rl, ok := s.(RadioLinkEventSubscriber); ok {
			rl.OnRadioLinkUpdated(snap, summary)
		}
	}
}
