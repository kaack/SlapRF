package tracker

import (
	"fmt"
	"strings"

	"slaprf/internal/domain"
	"slaprf/internal/elrsosd"
)

// ELRSDispatcher returns the engine's ExpressLRS Backpack OSD & VTX channel dispatcher.
func (e *Engine) ELRSDispatcher() *elrsosd.Dispatcher {
	return e.elrsDispatcher
}

// ELRSBackpackConfig returns the workspace's ExpressLRS Backpack settings.
func (e *Engine) ELRSBackpackConfig() domain.ELRSBackpackConfig {
	e.mu.RLock()
	cfg := e.elrsBackpack
	e.mu.RUnlock()
	return cfg
}

// SetELRSBackpackConfig updates the workspace's ExpressLRS Backpack settings and pushes
// updated row/clear state to the connected SlapRF Hub.
func (e *Engine) SetELRSBackpackConfig(cfg domain.ELRSBackpackConfig) domain.ELRSBackpackConfig {
	norm := cfg.Normalize()
	e.mu.Lock()
	e.elrsBackpack = norm
	disp := e.elrsDispatcher
	pilots := append([]domain.PilotSlot(nil), e.pilots...)
	e.mu.Unlock()

	if disp != nil {
		disp.SetConfig(norm)
		disp.SyncPilots(pilots)
	}
	return norm
}

// SetELRSHubSender attaches a physical or simulated SlapRF Hub command writer (`SendToHub`)
// to the engine's ExpressLRS Backpack dispatcher.
func (e *Engine) SetELRSHubSender(fn func(cmd string) bool) {
	if e.elrsDispatcher == nil {
		return
	}
	e.elrsDispatcher.SetSender(fn)
	e.mu.RLock()
	pilots := append([]domain.PilotSlot(nil), e.pilots...)
	cfg := e.elrsBackpack
	e.mu.RUnlock()
	e.elrsDispatcher.SetConfig(cfg)
	e.elrsDispatcher.SyncPilots(pilots)
}

// NotifyELRSHubConnected forces a full re-sync of `ELRSOSD ROW` and active `ELRSUID` slot
// bindings onto a newly connected or reconnected SlapRF Hub.
func (e *Engine) NotifyELRSHubConnected() {
	if e.elrsDispatcher == nil {
		return
	}
	e.mu.RLock()
	pilots := append([]domain.PilotSlot(nil), e.pilots...)
	e.mu.RUnlock()
	e.elrsDispatcher.SyncPilots(pilots)
	e.elrsDispatcher.ForceResync()
}

// SetPilotELRSUIDs updates a pilot's ExpressLRS Goggles and Radio Backpack 6-byte UIDs in place
// without disturbing active Practice shared-channel assignments, and syncs the Hub OSD dispatcher.
func (e *Engine) SetPilotELRSUIDs(slotIndex int, gogglesUID, radioUID string, autoEnableOSD bool) error {
	var normGoggles, normRadio string
	var err error
	if strings.TrimSpace(gogglesUID) != "" {
		normGoggles, err = elrsosd.ParseOrDeriveUID(gogglesUID)
		if err != nil {
			return err
		}
	}
	if strings.TrimSpace(radioUID) != "" {
		normRadio, err = elrsosd.ParseOrDeriveUID(radioUID)
		if err != nil {
			return err
		}
	}

	e.mu.Lock()
	targetIdx := -1
	for i := range e.pilots {
		if e.pilots[i].SlotIndex == slotIndex {
			targetIdx = i
			break
		}
	}
	if targetIdx < 0 {
		e.mu.Unlock()
		return fmt.Errorf("pilot slot %d not found", slotIndex)
	}
	if normGoggles != "" {
		e.pilots[targetIdx].ELRSGogglesUID = normGoggles
		for i := range e.pilots {
			if i != targetIdx {
				if strings.EqualFold(e.pilots[i].ELRSGogglesUID, normGoggles) {
					e.pilots[i].ELRSGogglesUID = ""
				}
				if strings.EqualFold(e.pilots[i].ELRSRadioUID, normGoggles) {
					e.pilots[i].ELRSRadioUID = ""
				}
			}
		}
		for i := range e.practiceSnap.Pilots {
			if e.practiceSnap.Pilots[i].SlotIndex == slotIndex {
				e.practiceSnap.Pilots[i].ELRSGogglesUID = normGoggles
			} else {
				if strings.EqualFold(e.practiceSnap.Pilots[i].ELRSGogglesUID, normGoggles) {
					e.practiceSnap.Pilots[i].ELRSGogglesUID = ""
				}
				if strings.EqualFold(e.practiceSnap.Pilots[i].ELRSRadioUID, normGoggles) {
					e.practiceSnap.Pilots[i].ELRSRadioUID = ""
				}
			}
		}
	}
	if normRadio != "" {
		e.pilots[targetIdx].ELRSRadioUID = normRadio
		for i := range e.pilots {
			if i != targetIdx {
				if strings.EqualFold(e.pilots[i].ELRSRadioUID, normRadio) {
					e.pilots[i].ELRSRadioUID = ""
				}
				if strings.EqualFold(e.pilots[i].ELRSGogglesUID, normRadio) {
					e.pilots[i].ELRSGogglesUID = ""
				}
			}
		}
		for i := range e.practiceSnap.Pilots {
			if e.practiceSnap.Pilots[i].SlotIndex == slotIndex {
				e.practiceSnap.Pilots[i].ELRSRadioUID = normRadio
			} else {
				if strings.EqualFold(e.practiceSnap.Pilots[i].ELRSRadioUID, normRadio) {
					e.practiceSnap.Pilots[i].ELRSRadioUID = ""
				}
				if strings.EqualFold(e.practiceSnap.Pilots[i].ELRSGogglesUID, normRadio) {
					e.practiceSnap.Pilots[i].ELRSGogglesUID = ""
				}
			}
		}
	}
	if autoEnableOSD && !e.elrsBackpack.Enabled {
		e.elrsBackpack.Enabled = true
	}
	cfg := e.elrsBackpack
	disp := e.elrsDispatcher
	pilotsCopy := append([]domain.PilotSlot(nil), e.pilots...)
	gatesCopy := append([]domain.TrackGate(nil), e.gates...)
	subs := append([]EventSubscriber(nil), e.subscribers...)
	e.mu.Unlock()

	if disp != nil {
		disp.SetConfig(cfg)
		disp.SyncPilots(pilotsCopy)
	}
	for _, s := range subs {
		s.OnConfigUpdated(pilotsCopy, gatesCopy)
	}
	return nil
}

// SendELRSTestOSD sends a live verification OSD banner to a pilot's Goggles Backpack UID.
// Optional `overrideUID` allows testing an unsaved phrase/UID directly from the Pilot editor UI.
func (e *Engine) SendELRSTestOSD(slotIndex int, overrideUID string, customText string) (bool, error) {
	if e.elrsDispatcher == nil {
		return false, fmt.Errorf("ELRS Backpack dispatcher not initialized")
	}
	e.mu.RLock()
	var found *domain.PilotSlot
	for i := range e.pilots {
		if e.pilots[i].SlotIndex == slotIndex {
			cp := e.pilots[i]
			found = &cp
			break
		}
	}
	e.mu.RUnlock()

	var target domain.PilotSlot
	if found != nil {
		target = *found
	} else if strings.TrimSpace(overrideUID) != "" {
		target = domain.PilotSlot{
			SlotIndex: slotIndex,
			Callsign:  fmt.Sprintf("Pilot %d", slotIndex),
		}
	} else {
		return false, fmt.Errorf("pilot slot %d not found", slotIndex)
	}
	if strings.TrimSpace(overrideUID) != "" {
		uid, err := elrsosd.ParseOrDeriveUID(overrideUID)
		if err != nil {
			return false, err
		}
		target.ELRSGogglesUID = uid
	}
	return e.elrsDispatcher.SendTestOSD(target, customText)
}

// SendELRSTestVTX sends a single MSP_SET_VTX_CONFIG verification packet exclusively to a pilot's
// Radio TX Backpack UID (or `overrideUID` when testing an unsaved input in the Pilot ELRS modal).
// Refuses while any Race Heat is actively in countdown or running.
func (e *Engine) SendELRSTestVTX(slotIndex int, overrideUID string) (bool, string, error) {
	if e.elrsDispatcher == nil {
		return false, "", fmt.Errorf("ELRS Backpack dispatcher not initialized")
	}
	e.mu.RLock()
	if e.isLiveRaceHeatActiveLocked() {
		e.mu.RUnlock()
		return false, "", fmt.Errorf("cannot test VTX channel push while a race heat is active; pause or finish the heat first")
	}
	for i := range e.raceState.Heats {
		st := e.raceState.Heats[i].State
		if st == domain.HeatCountdown || st == domain.HeatRunning {
			e.mu.RUnlock()
			return false, "", fmt.Errorf("cannot test VTX channel push while heat %s is active; pause or finish the heat first", e.raceState.Heats[i].ID)
		}
	}
	var found *domain.PilotSlot
	for i := range e.pilots {
		if e.pilots[i].SlotIndex == slotIndex {
			cp := e.pilots[i]
			found = &cp
			break
		}
	}
	e.mu.RUnlock()

	var target domain.PilotSlot
	if found != nil {
		target = *found
	} else if strings.TrimSpace(overrideUID) != "" {
		target = domain.PilotSlot{
			SlotIndex: slotIndex,
			Callsign:  fmt.Sprintf("Pilot %d", slotIndex),
			Band:      domain.BandRaceband,
			Channel:   1,
		}
	} else {
		return false, "", fmt.Errorf("pilot slot %d not found", slotIndex)
	}

	radioTarget := strings.TrimSpace(overrideUID)
	if radioTarget == "" {
		if target.ELRSRadioUID != "" {
			radioTarget = target.ELRSRadioUID
		} else {
			radioTarget = target.ELRSGogglesUID
		}
	}
	return e.elrsDispatcher.SendTestVTX(target, radioTarget)
}

// PushELRSVTXChannels pushes assigned VTX channels over ExpressLRS Backpack (`MSP_SET_VTX_CONFIG`)
// for either a staged Race Heat (`scope="race"`) or active Practice session (`scope="practice"`).
// Refuses with a conflict error whenever a Race Heat is actively in countdown or running so
// mid-flight pilots are never stepped on.
func (e *Engine) PushELRSVTXChannels(
	scope string,
	heatID string,
	slotIndex int,
	modeOverride domain.ELRSVTXPowerMode,
) (elrsosd.VTXPushResult, error) {
	if e.elrsDispatcher == nil {
		return elrsosd.VTXPushResult{}, fmt.Errorf("ELRS Backpack dispatcher not initialized")
	}

	e.mu.RLock()
	// Safety lock: never push VTX channels while any heat is actively in countdown or running!
	if e.isLiveRaceHeatActiveLocked() {
		e.mu.RUnlock()
		return elrsosd.VTXPushResult{}, fmt.Errorf("cannot push VTX channels while a race heat is active; pause or finish the heat first")
	}
	for i := range e.raceState.Heats {
		st := e.raceState.Heats[i].State
		if st == domain.HeatCountdown || st == domain.HeatRunning {
			e.mu.RUnlock()
			return elrsosd.VTXPushResult{}, fmt.Errorf("cannot push VTX channels while heat %s is active; pause or finish the heat first", e.raceState.Heats[i].ID)
		}
	}

	pilotBySlot := make(map[int]domain.PilotSlot, len(e.pilots))
	for _, p := range e.pilots {
		pilotBySlot[p.SlotIndex] = p
	}

	normScope := strings.ToLower(strings.TrimSpace(scope))
	if normScope == "" {
		if e.raceState.Mode == domain.ModeRace || strings.TrimSpace(heatID) != "" {
			normScope = "race"
		} else {
			normScope = "practice"
		}
	}

	var targets []elrsosd.VTXPushTarget
	switch normScope {
	case "race":
		targetHeatID := strings.TrimSpace(heatID)
		if targetHeatID == "" || strings.EqualFold(targetHeatID, "current") {
			targetHeatID = e.raceState.ActiveHeatID
		}
		var heat *domain.RaceHeat
		if targetHeatID != "" {
			heat = e.findHeatLocked(targetHeatID)
		}
		if heat == nil && len(e.raceState.Heats) > 0 {
			for i := range e.raceState.Heats {
				if e.raceState.Heats[i].State == domain.HeatStaged {
					heat = &e.raceState.Heats[i]
					break
				}
			}
		}
		if heat == nil {
			e.mu.RUnlock()
			if targetHeatID != "" {
				return elrsosd.VTXPushResult{}, fmt.Errorf("heat %q not found", targetHeatID)
			}
			return elrsosd.VTXPushResult{}, fmt.Errorf("no staged race heat not found")
		}
		for _, seat := range heat.Seats {
			if seat.PilotSlotIndex <= 0 || seat.Status == domain.PilotHeatDNS || seat.Status == domain.PilotHeatDQ {
				continue
			}
			if slotIndex > 0 && seat.PilotSlotIndex != slotIndex {
				continue
			}
			p := pilotBySlot[seat.PilotSlotIndex]
			band := seat.Band
			if band == 0 {
				band = domain.BandRaceband
			}
			cs := seat.Callsign
			if cs == "" {
				cs = p.Callsign
			}
			targets = append(targets, elrsosd.VTXPushTarget{
				PilotSlotIndex: seat.PilotSlotIndex,
				Callsign:       cs,
				Band:           band,
				Channel:        seat.Channel,
				GogglesUID:     p.ELRSGogglesUID,
				RadioUID:       p.ELRSRadioUID,
			})
		}
		if slotIndex > 0 && len(targets) == 0 {
			e.mu.RUnlock()
			return elrsosd.VTXPushResult{}, fmt.Errorf("pilot slot %d is not in heat %s", slotIndex, heat.ID)
		}

	case "practice":
		sess := e.targetPracticeSessionForRFSlotsLocked()
		sessBySlot := make(map[int]domain.PracticeSessionPilot)
		if sess != nil {
			for _, sp := range sess.Pilots {
				sessBySlot[sp.SlotIndex] = sp
			}
		}
		if slotIndex > 0 {
			p, ok := pilotBySlot[slotIndex]
			if !ok {
				e.mu.RUnlock()
				return elrsosd.VTXPushResult{}, fmt.Errorf("pilot slot %d not found", slotIndex)
			}
			band, ch := p.Band, p.Channel
			if sp, inSess := sessBySlot[slotIndex]; inSess && sp.Channel > 0 {
				band, ch = sp.Band, sp.Channel
			}
			targets = append(targets, elrsosd.VTXPushTarget{
				PilotSlotIndex: p.SlotIndex,
				Callsign:       p.Callsign,
				Band:           band,
				Channel:        ch,
				GogglesUID:     p.ELRSGogglesUID,
				RadioUID:       p.ELRSRadioUID,
			})
		} else {
			for _, p := range e.pilots {
				if !p.Enabled {
					continue
				}
				targets = append(targets, elrsosd.VTXPushTarget{
					PilotSlotIndex: p.SlotIndex,
					Callsign:       p.Callsign,
					Band:           p.Band,
					Channel:        p.Channel,
					GogglesUID:     p.ELRSGogglesUID,
					RadioUID:       p.ELRSRadioUID,
				})
			}
		}

	default:
		e.mu.RUnlock()
		return elrsosd.VTXPushResult{}, fmt.Errorf("invalid VTX push scope %q (expected 'race' or 'practice')", scope)
	}
	e.mu.RUnlock()

	return e.elrsDispatcher.PushVTXChannels(targets, modeOverride), nil
}
