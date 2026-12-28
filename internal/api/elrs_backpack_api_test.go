package api_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"slaprf/internal/api"
	"slaprf/internal/domain"
	"slaprf/internal/elrsosd"
	"slaprf/internal/ingest"
	"slaprf/internal/laprf"
	"slaprf/internal/tracker"
)

func TestELRSBackpackRESTContractAndSafetyGuards(t *testing.T) {
	simEng := tracker.NewEngine()
	sim := ingest.NewTrackSimulator(simEng)
	sim.SetRunning(true)
	lrf := laprf.NewServer(simEng)
	srv := api.NewServer(simEng, sim, lrf)
	h := srv.Handler()

	// 1. GET /v1/elrs-backpack/config returns default config (enabled=true, osdRow=0, vtxPowerMode=25mw).
	cfgRec := reqJSON(t, h, http.MethodGet, "/v1/elrs-backpack/config", nil)
	if cfgRec.Code != http.StatusOK {
		t.Fatalf("GET /v1/elrs-backpack/config = %d, body=%s", cfgRec.Code, cfgRec.Body.String())
	}
	var cfgResp api.ELRSBackpackConfigResponse
	if err := json.Unmarshal(cfgRec.Body.Bytes(), &cfgResp); err != nil {
		t.Fatalf("unmarshal config response: %v", err)
	}
	if !cfgResp.Config.Enabled || cfgResp.Config.OSDRow != 0 || cfgResp.Config.VTXPowerMode != domain.ELRSVTXPower25mW {
		t.Fatalf("unexpected default config: %+v", cfgResp.Config)
	}

	// 2. PATCH /v1/elrs-backpack/config updates partial fields cleanly.
	patchRec := reqJSON(t, h, http.MethodPatch, "/v1/elrs-backpack/config", map[string]any{
		"osdRow":       2,
		"vtxPowerMode": "keep",
		"beepOnCross":  true,
	})
	if patchRec.Code != http.StatusOK {
		t.Fatalf("PATCH /v1/elrs-backpack/config = %d, body=%s", patchRec.Code, patchRec.Body.String())
	}
	if err := json.Unmarshal(patchRec.Body.Bytes(), &cfgResp); err != nil {
		t.Fatalf("unmarshal patched config: %v", err)
	}
	if cfgResp.Config.OSDRow != 2 || cfgResp.Config.VTXPowerMode != domain.ELRSVTXPowerKeep || !cfgResp.Config.BeepOnCross {
		t.Fatalf("unexpected patched config: %+v", cfgResp.Config)
	}

	// 3. POST /v1/elrs-backpack:derive-uid hashes binding phrase to exact ExpressLRS UID.
	derRec := reqJSON(t, h, http.MethodPost, "/v1/elrs-backpack:derive-uid", map[string]string{
		"input": "slaprf-test",
	})
	if derRec.Code != http.StatusOK {
		t.Fatalf("derive-uid = %d: %s", derRec.Code, derRec.Body.String())
	}
	var derOut map[string]string
	_ = json.Unmarshal(derRec.Body.Bytes(), &derOut)
	if derOut["uid"] != "002F6E73011E" || derOut["formatted"] != "00:2F:6E:73:01:1E" {
		t.Fatalf("unexpected derived UID: %+v", derOut)
	}

	// 4. PUT /v1/pilots/1 with binding phrase + separate radio UID, then verify partial PUT without ELRS fields preserves them!
	st := decodeState(t, reqJSON(t, h, http.MethodGet, "/v1/state", nil))
	p1 := st.Pilots[0]
	putWithELRS := map[string]any{
		"callsign":          p1.Callsign,
		"enabled":           true,
		"band":              p1.Band,
		"channel":           1,
		"enterThreshold":    p1.EnterThreshold,
		"exitThreshold":     p1.ExitThreshold,
		"elrsGogglesPhrase": "slaprf-test",
		"elrsRadioUid":      "12:34:56:78:9A:BC",
	}
	st = decodeState(t, reqJSON(t, h, http.MethodPut, "/v1/pilots/1", putWithELRS))
	if st.Pilots[0].ELRSGogglesUID != "002F6E73011E" || st.Pilots[0].ELRSRadioUID != "123456789ABC" {
		t.Fatalf("expected derived & normalized ELRS UIDs on pilot 1, got %+v", st.Pilots[0])
	}

	// Update channel without mentioning ELRS fields or thresholds -> must preserve saved UIDs and Enter/Exit thresholds!
	putNoELRS := map[string]any{
		"callsign": p1.Callsign,
		"enabled":  true,
		"band":     p1.Band,
		"channel":  3,
	}
	st = decodeState(t, reqJSON(t, h, http.MethodPut, "/v1/pilots/1", putNoELRS))
	if st.Pilots[0].ELRSGogglesUID != "002F6E73011E" || st.Pilots[0].ELRSRadioUID != "123456789ABC" {
		t.Fatalf("expected omitted ELRS keys to preserve saved UIDs, got %+v", st.Pilots[0])
	}
	if st.Pilots[0].EnterThreshold != p1.EnterThreshold || st.Pilots[0].ExitThreshold != p1.ExitThreshold {
		t.Fatalf("expected omitted enterThreshold/exitThreshold to preserve (%v, %v), got (%v, %v)",
			p1.EnterThreshold, p1.ExitThreshold, st.Pilots[0].EnterThreshold, st.Pilots[0].ExitThreshold)
	}

	// 5. POST /v1/elrs-backpack:test-osd succeeds against simulated Hub.
	testRec := reqJSON(t, h, http.MethodPost, "/v1/elrs-backpack:test-osd", map[string]any{
		"slotIndex": 1,
	})
	if testRec.Code != http.StatusOK {
		t.Fatalf("test-osd = %d: %s", testRec.Code, testRec.Body.String())
	}

	// 6. POST /v1/elrs-backpack:push-vtx pushes practice channel while idle, and returns 409 Conflict when a Race Heat is active!
	pushRec := reqJSON(t, h, http.MethodPost, "/v1/elrs-backpack:push-vtx", map[string]any{
		"scope": "practice",
	})
	if pushRec.Code != http.StatusOK {
		t.Fatalf("push-vtx (practice) = %d: %s", pushRec.Code, pushRec.Body.String())
	}
	var pushOut elrsosd.VTXPushResult
	_ = json.Unmarshal(pushRec.Body.Bytes(), &pushOut)
	if pushOut.PushedCount < 1 || !pushOut.HubConnected {
		t.Fatalf("expected pushedCount >= 1 in sim mode, got %+v", pushOut)
	}

	// Generate & start a Race Heat, then verify push-vtx is blocked with 409 Conflict!
	simEng.ConfigureAndGenerateRace(domain.RaceSetupConfig{
		EventName:     "ELRS Cup",
		MainFormat:    domain.FormatSingleElimination,
		PilotsPerHeat: 4,
		TargetLaps:    3,
		TimeLimitSec:  120,
	}, true)
	if _, err := simEng.RaceControlAction("start", ""); err != nil {
		t.Fatalf("start heat failed: %v", err)
	}
	conflictRec := reqJSON(t, h, http.MethodPost, "/v1/elrs-backpack:push-vtx", map[string]any{
		"scope": "race",
	})
	if conflictRec.Code != http.StatusConflict {
		t.Fatalf("expected 409 Conflict pushing VTX during active heat, got %d: %s", conflictRec.Code, conflictRec.Body.String())
	}
}
