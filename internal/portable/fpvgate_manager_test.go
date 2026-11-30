package portable_test

import (
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"testing/fstest"
	"time"

	"slaprf/internal/domain"
	"slaprf/internal/fpvgate"
	"slaprf/internal/portable"
)

func TestFPVGatePortableServerConnectSyncPassAndMirrorRace(t *testing.T) {
	gate1 := fpvgate.NewSimGate(fpvgate.SimGateConfig{
		Board:           "FPVGateC5MKAIO",
		FirmwareVersion: "1.9.0-Multi-Alpha-6",
		Radio:           2, // 8-pilot C5 (10-bit 0..1023)
	})
	gateSrv := httptest.NewServer(gate1)
	defer gateSrv.Close()

	host, portStr, err := net.SplitHostPort(gateSrv.Listener.Addr().String())
	if err != nil {
		t.Fatalf("SplitHostPort: %v", err)
	}
	port, _ := strconv.Atoi(portStr)

	srv := portable.NewServer(portable.Config{
		Version: "v2.0.0-fpvgate-test",
		StaticFS: fstest.MapFS{
			"index.html": &fstest.MapFile{Data: []byte("<html>slaprf</html>")},
		},
	})
	defer srv.Close()

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	// 1. Capabilities advertises fpvgateDiscover: true
	capResp := doJSONReq(t, http.MethodGet, ts.URL+"/v1/capabilities", ts.URL, nil)
	defer capResp.Body.Close()
	var caps portable.CapabilitiesResponse
	if err := json.NewDecoder(capResp.Body).Decode(&caps); err != nil {
		t.Fatalf("decode capabilities: %v", err)
	}
	if !caps.FPVGateDiscover {
		t.Fatalf("expected capabilities.fpvgateDiscover=true, got %+v", caps)
	}

	// 2. Switch to real hardware mode (`running: false`) and select `fpvgate`
	simResp := doJSONReq(t, http.MethodPatch, ts.URL+"/v1/sim", ts.URL, map[string]any{
		"running": false,
	})
	simResp.Body.Close()

	modeResp := doJSONReq(t, http.MethodPut, ts.URL+"/v1/hardware/mode", ts.URL, map[string]any{
		"mode": "fpvgate",
	})
	modeResp.Body.Close()
	if modeResp.StatusCode != http.StatusOK {
		t.Fatalf("POST /v1/hardware/mode fpvgate status=%d", modeResp.StatusCode)
	}

	// 3. Connect portable server to simulated FPVGate S3 HTTP+SSE server
	connResp := doJSONReq(t, http.MethodPost, ts.URL+"/v1/fpvgate/connections", ts.URL, map[string]any{
		"host":       host,
		"port":       port,
		"label":      "F1",
		"mirrorRace": true,
	})
	defer connResp.Body.Close()
	if connResp.StatusCode != http.StatusCreated && connResp.StatusCode != http.StatusOK {
		t.Fatalf("POST /v1/fpvgate/connections expected 201/200, got %d", connResp.StatusCode)
	}

	var connPayload struct {
		Connection struct {
			TimerID   int    `json:"timerId"`
			Label     string `json:"label"`
			Connected bool   `json:"connected"`
			NodeCount int    `json:"nodeCount"`
			RawMax    int    `json:"rawMax"`
		} `json:"connection"`
	}
	if err := json.NewDecoder(connResp.Body).Decode(&connPayload); err != nil {
		t.Fatalf("decode connection payload: %v", err)
	}
	if !connPayload.Connection.Connected || connPayload.Connection.NodeCount != 8 || connPayload.Connection.RawMax != 1023 {
		t.Fatalf("unexpected FPVGate connection snapshot: %+v", connPayload.Connection)
	}

	// Wait briefly for the SSE subscriber goroutine to attach on /api/rh/events
	time.Sleep(40 * time.Millisecond)

	// 4. Emit SSE rhRssi + two rhPass events to verify end-to-end portable engine ingest
	gate1.FeedSamples([domain.MaxPilotSlots]uint16{320, 0, 0, 0, 0, 0, 0, 0}, [domain.MaxPilotSlots]bool{}, true)
	baseUs := time.Now().UnixMicro()
	gate1.EmitPass(0, baseUs, 720)
	time.Sleep(30 * time.Millisecond)
	gate1.EmitPass(0, baseUs+12_500_000, 740)

	deadline := time.Now().Add(2 * time.Second)
	var passesRx uint64
	for time.Now().Before(deadline) {
		listResp := doJSONReq(t, http.MethodGet, ts.URL+"/v1/fpvgate/connections", ts.URL, nil)
		var listPayload struct {
			Connections []struct {
				PassesRx uint64 `json:"passesRx"`
			} `json:"connections"`
		}
		_ = json.NewDecoder(listResp.Body).Decode(&listPayload)
		listResp.Body.Close()
		if len(listPayload.Connections) > 0 && listPayload.Connections[0].PassesRx >= 2 {
			passesRx = listPayload.Connections[0].PassesRx
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	if passesRx < 2 {
		t.Fatalf("expected >= 2 passes received over SSE, got %d", passesRx)
	}

	// 5. Disconnect cleanly
	delResp := doJSONReq(t, http.MethodDelete, ts.URL+"/v1/fpvgate/connections/"+strconv.Itoa(connPayload.Connection.TimerID), ts.URL, nil)
	delResp.Body.Close()
	if delResp.StatusCode != http.StatusOK {
		t.Fatalf("DELETE /v1/fpvgate/connections/{id} status=%d", delResp.StatusCode)
	}
}
