package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestSimulatorScriptsAndBinaryFrameProxy(t *testing.T) {
	var gotUID string
	var gotPage string
	fakeSlapRF := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotUID = r.Header.Get("X-SlapRF-UID")
		gotPage = r.URL.Query().Get("p")
		w.Header().Set("Content-Type", "application/octet-stream")
		frame := make([]byte, 54)
		frame[0] = 'S'
		frame[1] = 0x11
		_, _ = w.Write(frame)
	}))
	defer fakeSlapRF.Close()

	h, err := newSimulatorHandler(serverConfig{
		targetURL:  fakeSlapRF.URL,
		scriptsDir: "../../tools/edgetx",
	})
	if err != nil {
		t.Fatalf("newSimulatorHandler: %v", err)
	}
	simSrv := httptest.NewServer(h)
	defer simSrv.Close()

	// 1. Verify /api/scripts loads all 4 EdgeTX Lua apps
	resp, err := http.Get(simSrv.URL + "/api/scripts")
	if err != nil {
		t.Fatalf("GET /api/scripts: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200, got %d", resp.StatusCode)
	}
	var payload struct {
		Scripts []struct {
			Name   string `json:"name"`
			Title  string `json:"title"`
			Source string `json:"source"`
		} `json:"scripts"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		t.Fatalf("decode scripts: %v", err)
	}
	if len(payload.Scripts) < 4 {
		t.Fatalf("expected at least 4 Lua scripts, got %d", len(payload.Scripts))
	}

	// 2. Verify /v1/radio/frame proxies binary 54-byte CRSF payload and X-SlapRF-UID header
	req, _ := http.NewRequest(http.MethodPost, simSrv.URL+"/v1/radio:frame?p=0x11&o=0", bytes.NewReader([]byte{'S', 0x12, 1, 0x01, 0x11, 0}))
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("X-SlapRF-UID", "44F381E29B0D")
	fResp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("POST /v1/radio:frame: %v", err)
	}
	defer fResp.Body.Close()
	raw, _ := io.ReadAll(fResp.Body)
	if len(raw) != 54 || raw[0] != 'S' || raw[1] != 0x11 {
		t.Fatalf("unexpected binary frame len=%d", len(raw))
	}
	if gotUID != "44F381E29B0D" || gotPage != "0x11" {
		t.Fatalf("expected UID=44F381E29B0D and p=0x11, got UID=%q p=%q", gotUID, gotPage)
	}
}
