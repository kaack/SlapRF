package main

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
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
		assetsDir:  "./assets",
	})
	if err != nil {
		t.Fatalf("newSimulatorHandler: %v", err)
	}
	simSrv := httptest.NewServer(h)
	defer simSrv.Close()

	// 1. Verify /api/scripts loads unified SlapRF.lua + @3x Retina PNG sprites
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
		Modules map[string]string `json:"modules"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		t.Fatalf("decode scripts: %v", err)
	}
	if len(payload.Scripts) < 1 || payload.Scripts[0].Name != "SlapRF.lua" {
		t.Fatalf("expected unified SlapRF.lua script, got %+v", payload.Scripts)
	}

	logoURI := payload.Modules["/SCRIPTS/TOOLS/SlapRF/img/logo.png"]
	const prefix3x = "data:image/png;scale=3;base64,"
	if !strings.HasPrefix(logoURI, prefix3x) {
		t.Fatalf("expected @3x scale=3 PNG data URI for logo.png in simulator, got prefix %.40q", logoURI)
	}
	pngBytes, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(logoURI, prefix3x))
	if err != nil || len(pngBytes) < 24 {
		t.Fatalf("decode @3x logo.png failed: %v (len=%d)", err, len(pngBytes))
	}
	rawW := binary.BigEndian.Uint32(pngBytes[16:20])
	rawH := binary.BigEndian.Uint32(pngBytes[20:24])
	if rawW != 52*3 || rawH != 52*3 {
		t.Fatalf("expected @3x logo.png physical PNG size 156x156 (3x of 52x52), got %dx%d", rawW, rawH)
	}

	for _, reqSprite := range []string{
		"chev_l_txt.png", "chev_l_acc.png",
		"chev_u_txt.png", "chev_u_acc.png",
		"chev_d_txt.png", "chev_d_acc.png",
		"minus_txt.png", "minus_acc.png",
		"flag_on.png", "flag_foc.png", "flag_off.png",
	} {
		u := payload.Modules["/SCRIPTS/TOOLS/SlapRF/img/"+reqSprite]
		if !strings.HasPrefix(u, prefix3x) {
			t.Fatalf("missing @3x sprite %s in /api/scripts modules", reqSprite)
		}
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
