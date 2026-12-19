package api

import (
	"encoding/json"
	"net/http"
	"strings"

	"slaprf/internal/domain"
	"slaprf/internal/elrsosd"
)

// ELRSHubLiveStatus reports whether a SlapRF Hub is currently connected and able to transmit
// ExpressLRS Backpack packets on 2.4 GHz Channel 1.
type ELRSHubLiveStatus struct {
	Connected     bool   `json:"connected"`
	Transport     string `json:"transport,omitempty"`
	WifiChannel   int    `json:"wifiChannel,omitempty"`
	ChannelOk     bool   `json:"channelOk"`
	BlockedReason string `json:"blockedReason,omitempty"`
}

// ELRSBackpackConfigResponse is returned by `GET/PUT/PATCH /v1/elrs-backpack/config`.
type ELRSBackpackConfigResponse struct {
	Config domain.ELRSBackpackConfig `json:"config"`
	Hub    ELRSHubLiveStatus         `json:"hub"`
}

func (s *Server) currentELRSHubStatus() ELRSHubLiveStatus {
	eng := s.activeEngine()
	if s.simulator.IsRunning() {
		conn := false
		for _, t := range eng.DetectedTimersSnapshot() {
			if t.IsHub && t.Online {
				conn = true
				break
			}
		}
		return ELRSHubLiveStatus{
			Connected:   conn,
			Transport:   "sim",
			WifiChannel: 1,
			ChannelOk:   true,
		}
	}
	if s.hooks.ELRSHubStatus != nil {
		return s.hooks.ELRSHubStatus()
	}
	return ELRSHubLiveStatus{ChannelOk: true}
}

func (s *Server) handleGetELRSBackpackConfig(w http.ResponseWriter, _ *http.Request) {
	eng := s.activeEngine()
	writeJSON(w, http.StatusOK, ELRSBackpackConfigResponse{
		Config: eng.ELRSBackpackConfig(),
		Hub:    s.currentELRSHubStatus(),
	})
}

func (s *Server) handlePutELRSBackpackConfig(w http.ResponseWriter, r *http.Request) {
	eng := s.activeEngine()
	cur := eng.ELRSBackpackConfig()

	var patch struct {
		Enabled      *bool                    `json:"enabled"`
		OSDRow       *uint8                   `json:"osdRow"`
		ShowStart    *bool                    `json:"showStart"`
		ShowLaps     *bool                    `json:"showLaps"`
		ShowSectors  *bool                    `json:"showSectors"`
		ShowLastLap  *bool                    `json:"showLastLap"`
		ShowResults  *bool                    `json:"showResults"`
		BeepOnCross  *bool                    `json:"beepOnCross"`
		VTXPowerMode *domain.ELRSVTXPowerMode `json:"vtxPowerMode"`
	}
	if err := decodeJSONBody(r, &patch); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if patch.Enabled != nil {
		cur.Enabled = *patch.Enabled
	}
	if patch.OSDRow != nil {
		cur.OSDRow = *patch.OSDRow
	}
	if patch.ShowStart != nil {
		cur.ShowStart = *patch.ShowStart
	}
	if patch.ShowLaps != nil {
		cur.ShowLaps = *patch.ShowLaps
	}
	if patch.ShowSectors != nil {
		cur.ShowSectors = *patch.ShowSectors
	}
	if patch.ShowLastLap != nil {
		cur.ShowLastLap = *patch.ShowLastLap
	}
	if patch.ShowResults != nil {
		cur.ShowResults = *patch.ShowResults
	}
	if patch.BeepOnCross != nil {
		cur.BeepOnCross = *patch.BeepOnCross
	}
	if patch.VTXPowerMode != nil {
		cur.VTXPowerMode = *patch.VTXPowerMode
	}

	updated := eng.SetELRSBackpackConfig(cur)
	s.logUserAction("Settings", "Updated ELRS Backpack settings (enabled=%v, row=%d, vtxPowerMode=%s)",
		updated.Enabled, updated.OSDRow, updated.VTXPowerMode)
	writeJSON(w, http.StatusOK, ELRSBackpackConfigResponse{
		Config: updated,
		Hub:    s.currentELRSHubStatus(),
	})
}

func (s *Server) handleDeriveELRSUID(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Input  string `json:"input"`
		Phrase string `json:"phrase"`
	}
	if err := decodeJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	var uid string
	var err error
	if strings.TrimSpace(body.Phrase) != "" {
		uid = elrsosd.DeriveUIDHex(strings.TrimSpace(body.Phrase))
	} else {
		uid, err = elrsosd.ParseOrDeriveUID(body.Input)
		if err != nil {
			writeErrorJSON(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"uid":       uid,
		"formatted": elrsosd.FormatUIDColon(uid),
	})
}

func (s *Server) handleTestELRSOSD(w http.ResponseWriter, r *http.Request) {
	var body struct {
		SlotIndex int    `json:"slotIndex"`
		UID       string `json:"uid"`
		Phrase    string `json:"phrase"`
		Text      string `json:"text"`
	}
	if err := decodeOptionalJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.SlotIndex <= 0 {
		body.SlotIndex = 1
	}
	override := strings.TrimSpace(body.UID)
	if strings.TrimSpace(body.Phrase) != "" {
		override = "phrase:" + strings.TrimSpace(body.Phrase)
	}
	eng := s.activeEngine()
	sent, err := eng.SendELRSTestOSD(body.SlotIndex, override, body.Text)
	if err != nil {
		writeEngineError(w, err)
		return
	}
	s.logUserAction("Pilots", "Sent ELRS Backpack test OSD (slot=%d, sent=%v)", body.SlotIndex, sent)
	writeJSON(w, http.StatusOK, map[string]any{
		"sent": sent,
		"hub":  s.currentELRSHubStatus(),
	})
}

func (s *Server) handleTestELRSVTX(w http.ResponseWriter, r *http.Request) {
	var body struct {
		SlotIndex int    `json:"slotIndex"`
		UID       string `json:"uid"`
		Phrase    string `json:"phrase"`
	}
	if err := decodeOptionalJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.SlotIndex <= 0 {
		body.SlotIndex = 1
	}
	override := strings.TrimSpace(body.UID)
	if strings.TrimSpace(body.Phrase) != "" {
		override = "phrase:" + strings.TrimSpace(body.Phrase)
	}
	eng := s.activeEngine()
	sent, channelCode, err := eng.SendELRSTestVTX(body.SlotIndex, override)
	if err != nil {
		writeEngineError(w, err)
		return
	}
	s.logUserAction("Pilots", "Sent ELRS Backpack test VTX %s (slot=%d, sent=%v)", channelCode, body.SlotIndex, sent)
	writeJSON(w, http.StatusOK, map[string]any{
		"sent":        sent,
		"channelCode": channelCode,
		"hub":         s.currentELRSHubStatus(),
	})
}

func (s *Server) handlePushELRSVTX(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Scope     string                  `json:"scope"`
		HeatID    string                  `json:"heatId"`
		SlotIndex int                     `json:"slotIndex"`
		PowerMode domain.ELRSVTXPowerMode `json:"powerMode"`
	}
	if err := decodeOptionalJSONBody(r, &body); err != nil {
		writeErrorJSON(w, http.StatusBadRequest, err.Error())
		return
	}
	eng := s.activeEngine()
	res, err := eng.PushELRSVTXChannels(body.Scope, body.HeatID, body.SlotIndex, body.PowerMode)
	if err != nil {
		writeEngineError(w, err)
		return
	}
	s.logUserAction("ELRS", "Pushed VTX channels (scope=%q, heat=%q, pushed=%d, skipped=%d, mode=%s)",
		body.Scope, body.HeatID, res.PushedCount, res.SkippedCount, res.PowerMode)
	writeJSON(w, http.StatusOK, res)
}

// applyOptionalPilotELRSFields merges optional ELRS UID or binding-phrase fields from a raw JSON
// object onto `slot`, preserving `existing` UIDs when the caller omitted the keys completely.
func applyOptionalPilotELRSFields(rawMap map[string]json.RawMessage, slot *domain.PilotSlot, existing *domain.PilotSlot) error {
	_, hasGogglesUID := rawMap["elrsGogglesUid"]
	rawGPhrase, hasGogglesPhrase := rawMap["elrsGogglesPhrase"]
	if hasGogglesPhrase {
		var phrase string
		if err := json.Unmarshal(rawGPhrase, &phrase); err != nil {
			return err
		}
		phrase = strings.TrimSpace(phrase)
		if phrase == "" {
			slot.ELRSGogglesUID = ""
		} else {
			slot.ELRSGogglesUID = elrsosd.DeriveUIDHex(phrase)
		}
	} else if hasGogglesUID {
		uid, err := elrsosd.ParseOrDeriveUID(slot.ELRSGogglesUID)
		if err != nil {
			return err
		}
		slot.ELRSGogglesUID = uid
	} else if existing != nil {
		slot.ELRSGogglesUID = existing.ELRSGogglesUID
	}

	_, hasRadioUID := rawMap["elrsRadioUid"]
	rawRPhrase, hasRadioPhrase := rawMap["elrsRadioPhrase"]
	if hasRadioPhrase {
		var phrase string
		if err := json.Unmarshal(rawRPhrase, &phrase); err != nil {
			return err
		}
		phrase = strings.TrimSpace(phrase)
		if phrase == "" {
			slot.ELRSRadioUID = ""
		} else {
			slot.ELRSRadioUID = elrsosd.DeriveUIDHex(phrase)
		}
	} else if hasRadioUID {
		uid, err := elrsosd.ParseOrDeriveUID(slot.ELRSRadioUID)
		if err != nil {
			return err
		}
		slot.ELRSRadioUID = uid
	} else if existing != nil {
		slot.ELRSRadioUID = existing.ELRSRadioUID
	}

	if _, hasOverrides := rawMap["elrsOverrides"]; hasOverrides {
		slot.ELRSOverrides = slot.ELRSOverrides.Normalize()
	} else if existing != nil {
		slot.ELRSOverrides = existing.ELRSOverrides.Clone()
	}
	return nil
}
