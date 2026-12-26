package edgetxsim_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"slaprf/internal/edgetxsim"
)

func TestNewHandlerServesScriptsBundleAndProxiesBFF(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/v1/radio/frame" {
			if got := r.Header.Get("X-SlapRF-UID"); got != "44F381E29B0D" {
				t.Errorf("expected X-SlapRF-UID forwarded, got %q", got)
			}
			w.Header().Set("Content-Type", "application/octet-stream")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte{'S', 0x1C, 0x01, 0x00})
			return
		}
		http.NotFound(w, r)
	}))
	defer upstream.Close()

	repoRoot := filepath.Join("..", "..")
	h, err := edgetxsim.NewHandler(edgetxsim.Config{
		TargetURL:      upstream.URL,
		ScriptsDir:     filepath.Join(repoRoot, "tools", "edgetx"),
		AssetsDir:      filepath.Join(repoRoot, "cmd", "edgetx-sim", "assets"),
		WebStylesDir:   filepath.Join(repoRoot, "web", "styles"),
		BackpackWebDir: filepath.Join(repoRoot, "firmware", "slaprf_radio_link_backpack", "data"),
	})
	if err != nil {
		t.Fatalf("NewHandler: %v", err)
	}

	// 1. /api/scripts returns SlapRF.lua + SlapRF/* sub-modules.
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/scripts", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/scripts: got %d", rec.Code)
	}
	var scriptsResp struct {
		Scripts []struct {
			Name string `json:"name"`
		} `json:"scripts"`
		Modules map[string]string `json:"modules"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &scriptsResp); err != nil {
		t.Fatalf("decode /api/scripts: %v", err)
	}
	if len(scriptsResp.Scripts) == 0 || scriptsResp.Modules["/SCRIPTS/TOOLS/SlapRF/boot_color.lua"] == "" {
		t.Fatalf("expected SlapRF.lua and boot_color.lua in /api/scripts response")
	}

	// 2. /sim.js bundles window.__etxE2E and persistent screen-text layer helpers.
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/sim.js", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET /sim.js: got %d", rec.Code)
	}
	body := rec.Body.String()
	for _, want := range []string{"__etxE2E", "getScreenTextSnapshot", "evictTextInRect", "invertTextInRect", "advanceClockMs"} {
		if !strings.Contains(body, want) {
			t.Fatalf("expected /sim.js bundle to contain %q", want)
		}
	}

	// 3. /v1/radio/frame proxies binary octet-stream + X-SlapRF-UID header.
	req := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1c&o=0", nil)
	req.Header.Set("X-SlapRF-UID", "44F381E29B0D")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.Len() != 4 || rec.Body.Bytes()[1] != 0x1C {
		t.Fatalf("unexpected proxied /v1/radio/frame response: status=%d len=%d", rec.Code, rec.Body.Len())
	}
}
