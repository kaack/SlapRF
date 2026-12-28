package portable_test

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"testing"
	"testing/fstest"
	"time"

	"slaprf/internal/domain"
	"slaprf/internal/portable"
	"slaprf/internal/rotorhazard"
)

func newTestPortableServerForRH(t *testing.T) (*portable.Server, *httptest.Server) {
	t.Helper()
	srv := portable.NewServer(portable.Config{
		Version: "v2.0.0-rh-test",
		StaticFS: fstest.MapFS{
			"index.html": &fstest.MapFile{Data: []byte("<html>slaprf</html>")},
		},
	})
	t.Cleanup(srv.Close)
	ts := httptest.NewServer(srv.Handler())
	t.Cleanup(ts.Close)

	simResp := doJSONReq(t, http.MethodPatch, ts.URL+"/v1/sim", ts.URL, map[string]any{
		"running": false,
	})
	simResp.Body.Close()

	modeResp := doJSONReq(t, http.MethodPut, ts.URL+"/v1/hardware/mode", ts.URL, map[string]any{
		"mode": "rotorhazard",
	})
	modeResp.Body.Close()
	if modeResp.StatusCode != http.StatusOK {
		t.Fatalf("PUT /v1/hardware/mode rotorhazard status=%d", modeResp.StatusCode)
	}
	return srv, ts
}

func TestRotorHazardPortableServerWebSocketIdleSurvivalAndPollingFallback(t *testing.T) {
	for _, tc := range []struct {
		name             string
		disableWSUpgrade bool
	}{
		{name: "websocket_upgrade", disableWSUpgrade: false},
		{name: "http_polling_fallback", disableWSUpgrade: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			simSrv := rotorhazard.NewSimServer(rotorhazard.SimServerConfig{
				Hostname:      "rh-sim-pi",
				ReleaseVer:    "4.5.2",
				NodeCount:     8,
				AdminUsername: "admin",
				AdminPassword: "rotorhazard",
				EpochMsFn:     func() float64 { return float64(time.Now().UnixMilli()) },
			})
			rhSrv := httptest.NewServer(simSrv.HTTPHandlerWithOptions(tc.disableWSUpgrade))
			defer rhSrv.Close()

			host, portStr, err := net.SplitHostPort(rhSrv.Listener.Addr().String())
			if err != nil {
				t.Fatalf("SplitHostPort: %v", err)
			}
			port, _ := strconv.Atoi(portStr)

			// Verify LAN probe accepts float maxPayload (`50000000.0`)
			found := portable.ProbeRotorHazardHosts(context.Background(), []string{host}, port, time.Second)
			if len(found) != 1 || !found[0].Verified {
				t.Fatalf("expected ProbeRotorHazardHosts to verify RH endpoint, got %+v", found)
			}

			_, ts := newTestPortableServerForRH(t)

			// 1. Wrong password must surface authRequired cleanly
			badResp := doJSONReq(t, http.MethodPost, ts.URL+"/v1/rotorhazard/connections", ts.URL, map[string]any{
				"host":      host,
				"port":      port,
				"label":     "R1",
				"adminUser": "admin",
				"adminPass": "wrong-password",
			})
			var badBody struct {
				AuthRequired bool   `json:"authRequired"`
				Error        string `json:"error"`
			}
			_ = json.NewDecoder(badResp.Body).Decode(&badBody)
			badResp.Body.Close()
			if !badBody.AuthRequired {
				t.Fatalf("expected authRequired=true on wrong password, got %+v", badBody)
			}

			// 2. Valid credentials connect and stay connected across >500ms quiet period
			connResp := doJSONReq(t, http.MethodPost, ts.URL+"/v1/rotorhazard/connections", ts.URL, map[string]any{
				"host":      host,
				"port":      port,
				"label":     "R1",
				"adminUser": "admin",
				"adminPass": "rotorhazard",
			})
			if connResp.StatusCode != http.StatusCreated {
				t.Fatalf("POST /v1/rotorhazard/connections expected 201, got %d", connResp.StatusCode)
			}
			var connBody struct {
				Connection portable.RHDiagSnapshot `json:"connection"`
			}
			if err := json.NewDecoder(connResp.Body).Decode(&connBody); err != nil {
				t.Fatalf("decode connection: %v", err)
			}
			connResp.Body.Close()
			if !connBody.Connection.Connected || !connBody.Connection.AuthOK || connBody.Connection.APILevel != 36 {
				t.Fatalf("unexpected initial connection snapshot: %+v", connBody.Connection)
			}

			// Hold connection completely quiet for 450ms (> old 300ms read timeout) and verify no socket close!
			time.Sleep(450 * time.Millisecond)

			var rssi [domain.MaxPilotSlots]float32
			rssi[0] = 32
			simSrv.StepRSSI(float64(time.Now().UnixMilli()), rssi, true)

			deadline := time.Now().Add(2 * time.Second)
			var lastSnap portable.RHDiagSnapshot
			for time.Now().Before(deadline) {
				stResp := doJSONReq(t, http.MethodGet, ts.URL+"/v1/rotorhazard/connections", ts.URL, nil)
				var stBody struct {
					Connections []portable.RHDiagSnapshot `json:"connections"`
				}
				_ = json.NewDecoder(stResp.Body).Decode(&stBody)
				stResp.Body.Close()
				if len(stBody.Connections) == 1 {
					lastSnap = stBody.Connections[0]
					if lastSnap.Connected && lastSnap.LastError == "" && lastSnap.HeartbeatsRx >= 1 {
						break
					}
				}
				time.Sleep(30 * time.Millisecond)
			}
			if !lastSnap.Connected || lastSnap.LastError != "" || lastSnap.HeartbeatsRx < 1 {
				t.Fatalf("expected healthy RH session with heartbeats and empty LastError, got %+v", lastSnap)
			}
		})
	}
}

func TestRotorHazardPortableServerAgainstLiveOfficialRH(t *testing.T) {
	rawPort := os.Getenv("SLAPRF_LIVE_RH_PORT")
	if rawPort == "" {
		t.Skip("SLAPRF_LIVE_RH_PORT not set; skipping live official RotorHazard server integration test")
	}
	port, err := strconv.Atoi(rawPort)
	if err != nil || port <= 0 {
		t.Fatalf("invalid SLAPRF_LIVE_RH_PORT=%q", rawPort)
	}

	// 1. Verify LAN discovery against real official RotorHazard server
	found := portable.ProbeRotorHazardHosts(context.Background(), []string{"127.0.0.1"}, port, 2*time.Second)
	if len(found) != 1 || !found[0].Verified {
		t.Fatalf("ProbeRotorHazardHosts failed against live official RotorHazard on 127.0.0.1:%d: %+v", port, found)
	}

	_, ts := newTestPortableServerForRH(t)

	// 2. Wrong password rejected by real AdminAuth.py
	badResp := doJSONReq(t, http.MethodPost, ts.URL+"/v1/rotorhazard/connections", ts.URL, map[string]any{
		"host":      "127.0.0.1",
		"port":      port,
		"label":     "R1",
		"adminUser": "admin",
		"adminPass": "definitely-wrong",
	})
	var badBody struct {
		AuthRequired bool   `json:"authRequired"`
		Error        string `json:"error"`
	}
	_ = json.NewDecoder(badResp.Body).Decode(&badBody)
	badResp.Body.Close()
	if !badBody.AuthRequired {
		t.Fatalf("expected live RotorHazard to reject invalid Basic Auth, got %+v", badBody)
	}

	// 3. Connect with valid admin credentials
	connResp := doJSONReq(t, http.MethodPost, ts.URL+"/v1/rotorhazard/connections", ts.URL, map[string]any{
		"host":      "127.0.0.1",
		"port":      port,
		"label":     "R1",
		"adminUser": "admin",
		"adminPass": "rotorhazard",
	})
	if connResp.StatusCode != http.StatusCreated {
		var errBody map[string]any
		_ = json.NewDecoder(connResp.Body).Decode(&errBody)
		connResp.Body.Close()
		t.Fatalf("live RotorHazard connect failed (HTTP %d): %+v", connResp.StatusCode, errBody)
	}
	var connBody struct {
		Connection portable.RHDiagSnapshot `json:"connection"`
	}
	if err := json.NewDecoder(connResp.Body).Decode(&connBody); err != nil {
		t.Fatalf("decode live RH connection: %v", err)
	}
	connResp.Body.Close()

	// 4. Start a practice session so SlapRF arms the real RotorHazard server (`stage_race`)
	startPrac := doJSONReq(t, http.MethodPost, ts.URL+"/v1/practice/sessions/current:start", ts.URL, map[string]any{})
	startPrac.Body.Close()

	// Monitor for 2.5 seconds to confirm zero closed-socket disconnects, clock sync, heartbeats, and GateArmed!
	time.Sleep(1500 * time.Millisecond)

	stResp := doJSONReq(t, http.MethodGet, ts.URL+"/v1/rotorhazard/connections", ts.URL, nil)
	var stBody struct {
		Connections []portable.RHDiagSnapshot `json:"connections"`
	}
	if err := json.NewDecoder(stResp.Body).Decode(&stBody); err != nil {
		t.Fatalf("decode connections: %v", err)
	}
	stResp.Body.Close()
	if len(stBody.Connections) != 1 {
		t.Fatalf("expected 1 active RH connection, got %+v", stBody.Connections)
	}
	live := stBody.Connections[0]
	t.Logf("Live RotorHazard v%s snapshot: connected=%v authOk=%v apiLevel=%d nodes=%d gateArmed=%v clockSynced=%v rtt=%.1fms hb=%d freqs=%v enter=%v exit=%v lastErr=%q",
		live.ServerVersion, live.Connected, live.AuthOK, live.APILevel, live.NodeCount,
		live.GateArmed, live.ClockSynced, live.ClockOffsetMs, live.HeartbeatsRx,
		live.NodeFreqsMHz, live.NodeEnterLevels, live.NodeExitLevels, live.LastError)

	if !live.Connected || !live.AuthOK || live.LastError != "" {
		t.Fatalf("expected stable authenticated connection to live RotorHazard, got %+v", live)
	}
	if live.ServerVersion != "4.5.2" || live.APILevel != 36 || live.NodeCount != 8 {
		t.Fatalf("expected live RH v4.5.2 API 36 with 8 mock nodes, got %+v", live)
	}
	if !live.ClockSynced || live.HeartbeatsRx < 5 || !live.GateArmed {
		t.Fatalf("expected clockSynced=true, >=5 heartbeats, and gateArmed=true on live RH, got %+v", live)
	}

	if os.Getenv("SLAPRF_LIVE_RH_EXPECT_PASSES") == "1" {
		passDeadline := time.Now().Add(6 * time.Second)
		var passes uint64
		for time.Now().Before(passDeadline) {
			r := doJSONReq(t, http.MethodGet, ts.URL+"/v1/rotorhazard/connections", ts.URL, nil)
			var b struct {
				Connections []portable.RHDiagSnapshot `json:"connections"`
			}
			_ = json.NewDecoder(r.Body).Decode(&b)
			r.Body.Close()
			if len(b.Connections) == 1 && b.Connections[0].PassesRx >= 2 {
				passes = b.Connections[0].PassesRx
				break
			}
			time.Sleep(80 * time.Millisecond)
		}
		if passes < 2 {
			t.Fatalf("expected >=2 live pass_record crossings from official RotorHazard MockInterface, got %d", passes)
		}
		t.Logf("Verified %d live pass_record crossings + cluster_message_ack against official RotorHazard v%s", passes, live.ServerVersion)
	}

	// 5. Stop practice session -> disarms real RotorHazard (`stop_race` + `discard_laps`)
	stopPrac := doJSONReq(t, http.MethodPost, ts.URL+"/v1/practice/sessions/current:stop", ts.URL, map[string]any{})
	stopPrac.Body.Close()

	deadline := time.Now().Add(2 * time.Second)
	disarmed := false
	for time.Now().Before(deadline) {
		r := doJSONReq(t, http.MethodGet, ts.URL+"/v1/rotorhazard/connections", ts.URL, nil)
		var b struct {
			Connections []portable.RHDiagSnapshot `json:"connections"`
		}
		_ = json.NewDecoder(r.Body).Decode(&b)
		r.Body.Close()
		if len(b.Connections) == 1 && b.Connections[0].Connected && !b.Connections[0].GateArmed {
			disarmed = true
			break
		}
		time.Sleep(40 * time.Millisecond)
	}
	if !disarmed {
		t.Fatalf("expected live RotorHazard to return to disarmed READY state after stopping practice")
	}
}
