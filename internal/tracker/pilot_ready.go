package tracker

import (
	"fmt"
	"strings"

	"slaprf/internal/domain"
)

func pilotReadyKey(heatID string, slotIndex int) string {
	return fmt.Sprintf("%s:%d", strings.TrimSpace(heatID), slotIndex)
}

// IsPilotSeatReady reports whether the pilot in `slotIndex` has marked themselves Ready for `heatID`.
func (e *Engine) IsPilotSeatReady(heatID string, slotIndex int) bool {
	hid := strings.TrimSpace(heatID)
	if hid == "" || slotIndex <= 0 {
		return false
	}
	e.mu.RLock()
	defer e.mu.RUnlock()
	if len(e.pilotReadyBySeat) == 0 {
		return false
	}
	return e.pilotReadyBySeat[pilotReadyKey(hid, slotIndex)]
}

// PilotReadySeatsSnapshot returns a copy of all currently marked pilot-ready seats (`"heatId:slotIndex" -> true`).
func (e *Engine) PilotReadySeatsSnapshot() map[string]bool {
	e.mu.RLock()
	defer e.mu.RUnlock()
	if len(e.pilotReadyBySeat) == 0 {
		return nil
	}
	out := make(map[string]bool, len(e.pilotReadyBySeat))
	for k, v := range e.pilotReadyBySeat {
		if v {
			out[k] = true
		}
	}
	return out
}

// SetPilotSeatReady marks or clears a pilot's Ready state for `heatID` and immediately emits a
// first-class `"race"` stream event (`pilot_ready` / `pilot_unready`) to all subscribed WebSocket
// (`/v1/ws/stream`) and Events API (`mcp.EventBroker`) consumers.
func (e *Engine) SetPilotSeatReady(heatID string, slotIndex int, ready bool) bool {
	hid := strings.TrimSpace(heatID)
	if hid == "" || slotIndex <= 0 {
		return false
	}
	key := pilotReadyKey(hid, slotIndex)
	e.mu.Lock()
	if e.pilotReadyBySeat == nil {
		e.pilotReadyBySeat = make(map[string]bool)
	}
	prev := e.pilotReadyBySeat[key]
	if prev == ready {
		e.mu.Unlock()
		return false
	}
	if ready {
		e.pilotReadyBySeat[key] = true
	} else {
		delete(e.pilotReadyBySeat, key)
	}
	callsign := e.pilotCallsignLocked(slotIndex)
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.Unlock()

	kind := "pilot_ready"
	verb := "marked ready"
	if !ready {
		kind = "pilot_unready"
		verb = "cleared ready"
	}
	ann := &domain.RaceAnnouncement{
		Kind:      kind,
		HeatID:    hid,
		SlotIndex: slotIndex,
		Callsign:  callsign,
		Text:      fmt.Sprintf("%s %s for %s", callsign, verb, hid),
	}
	e.notifyRaceUpdated(domain.RaceTournamentState{}, ann, subs)
	return true
}

// PublishRadioRaceEvent emits a discrete race event originating from a pilot's or director's radio
// (e.g., `pilot_queued`, `pilot_unqueued`, `pilot_checked_in`) onto the standard engine event stream
// so `/v1/ws/stream` and `/v1/events` (`events_poll` / `events_wait`) consumers react uniformly.
func (e *Engine) PublishRadioRaceEvent(kind, heatID string, slotIndex int, summary string) {
	if strings.TrimSpace(kind) == "" {
		return
	}
	e.mu.RLock()
	callsign := e.pilotCallsignLocked(slotIndex)
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.RUnlock()

	text := strings.TrimSpace(summary)
	if text == "" {
		if heatID != "" {
			text = fmt.Sprintf("%s %s (%s)", callsign, kind, heatID)
		} else {
			text = fmt.Sprintf("%s %s", callsign, kind)
		}
	}
	ann := &domain.RaceAnnouncement{
		Kind:      kind,
		HeatID:    strings.TrimSpace(heatID),
		SlotIndex: slotIndex,
		Callsign:  callsign,
		Text:      text,
	}
	e.notifyRaceUpdated(domain.RaceTournamentState{}, ann, subs)
}

func (e *Engine) clearPilotReadyForHeatLocked(heatID string) {
	hid := strings.TrimSpace(heatID)
	if hid == "" || len(e.pilotReadyBySeat) == 0 {
		return
	}
	prefix := hid + ":"
	for k := range e.pilotReadyBySeat {
		if strings.HasPrefix(k, prefix) {
			delete(e.pilotReadyBySeat, k)
		}
	}
}

func (e *Engine) pilotCallsignLocked(slotIndex int) string {
	for _, p := range e.pilots {
		if p.SlotIndex == slotIndex && strings.TrimSpace(p.Callsign) != "" {
			return strings.TrimSpace(p.Callsign)
		}
	}
	for _, ep := range e.raceState.Roster {
		if ep.SlotIndex == slotIndex && strings.TrimSpace(ep.Callsign) != "" {
			return strings.TrimSpace(ep.Callsign)
		}
	}
	if slotIndex > 0 {
		return fmt.Sprintf("Pilot #%d", slotIndex)
	}
	return "Pilot"
}
