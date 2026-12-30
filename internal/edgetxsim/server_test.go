package edgetxsim_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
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
			if got := r.Header.Get("X-SlapRF-Client"); got != "" && got != "edgetx-sim-A" && got != "fly-sim-A" {
				t.Errorf("unexpected X-SlapRF-Client %q", got)
			}
			w.Header().Set("Content-Type", "application/octet-stream")
			w.Header().Set("X-SlapRF-Sim", "1")
			w.Header().Set("X-SlapRF-Armed", "1")
			w.Header().Set("X-SlapRF-Auth", "0")
			w.Header().Set("X-SlapRF-Self-Claim", "1")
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

	// 3. /v1/radio/frame proxies binary octet-stream + X-SlapRF-UID/Client/Sim/Armed headers.
	req := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1c&o=0", nil)
	req.Header.Set("X-SlapRF-UID", "44F381E29B0D")
	req.Header.Set("X-SlapRF-Client", "edgetx-sim-A")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.Len() != 4 || rec.Body.Bytes()[1] != 0x1C {
		t.Fatalf("unexpected proxied /v1/radio/frame response: status=%d len=%d", rec.Code, rec.Body.Len())
	}
	if rec.Header().Get("X-SlapRF-Sim") != "1" || rec.Header().Get("X-SlapRF-Armed") != "1" || rec.Header().Get("X-SlapRF-Auth") != "0" || rec.Header().Get("X-SlapRF-Self-Claim") != "1" {
		t.Fatalf("expected X-SlapRF-Sim/Armed/Auth/Self-Claim forwarded, got sim=%q armed=%q auth=%q self=%q",
			rec.Header().Get("X-SlapRF-Sim"), rec.Header().Get("X-SlapRF-Armed"), rec.Header().Get("X-SlapRF-Auth"), rec.Header().Get("X-SlapRF-Self-Claim"))
	}

	// 3b. Standalone Link Sim server also serves /fly/ and /fly/fly.js for embedded mobile/tablet frames.
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/fly/", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "fly-app") {
		t.Fatalf("expected standalone Link Sim /fly/ to serve Mobile Link HTML, got status=%d", rec.Code)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/fly/fly.js", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "slaprf-fly-sim-state") {
		t.Fatalf("expected standalone Link Sim /fly/fly.js to bundle Mobile Link JS, got status=%d len=%d", rec.Code, rec.Body.Len())
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/models/phonon-4.5m/config.json", nil))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "voice_name") {
		t.Fatalf("expected standalone Link Sim /models/phonon-4.5m/config.json to serve Phonon voice model config, got status=%d", rec.Code)
	}

	// 4. NormalizeTargetURL accepts bare IPs ("192.168.1.26"), host:port, and full URLs,
	// and X-EdgeTX-Target works even when given without an http:// scheme.
	cases := map[string]string{
		"192.168.1.26":               "http://192.168.1.26:8090",
		"192.168.1.26:8091":          "http://192.168.1.26:8091",
		"http://192.168.1.26":        "http://192.168.1.26:8090",
		"http://192.168.1.26:8090/":  "http://192.168.1.26:8090",
		"https://slaprf.app/":        "https://slaprf.app",
		"auto":                       "",
		"":                           "",
	}
	for in, want := range cases {
		if got := edgetxsim.NormalizeTargetURL(in); got != want {
			t.Fatalf("NormalizeTargetURL(%q) = %q, want %q", in, got, want)
		}
	}

	bareTarget := strings.TrimPrefix(upstream.URL, "http://")
	reqOverride := httptest.NewRequest(http.MethodGet, "/v1/radio/frame?p=0x1c&o=0", nil)
	reqOverride.Header.Set("X-SlapRF-UID", "44F381E29B0D")
	reqOverride.Header.Set("X-EdgeTX-Target", bareTarget)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, reqOverride)
	if rec.Code != http.StatusOK || rec.Body.Len() != 4 {
		t.Fatalf("expected bare host:port X-EdgeTX-Target %q to proxy cleanly, got %d", bareTarget, rec.Code)
	}
}

func TestBuildStaticLinkSiteAndDevRoutes(t *testing.T) {
	repoRoot := filepath.Join("..", "..")
	outDir := filepath.Join(t.TempDir(), "link")
	if err := edgetxsim.BuildStaticLinkSite(repoRoot, outDir); err != nil {
		t.Fatalf("BuildStaticLinkSite: %v", err)
	}

	for _, rel := range []string{
		"index.html",
		"sim.js",
		"scripts.json",
		"vendor/fengari/fengari-web.js",
	} {
		info, err := os.Stat(filepath.Join(outDir, filepath.FromSlash(rel)))
		if err != nil || info.Size() == 0 {
			t.Fatalf("expected non-empty %s in static /link bundle (err=%v)", rel, err)
		}
	}

	scriptsBytes, err := os.ReadFile(filepath.Join(outDir, "scripts.json"))
	if err != nil {
		t.Fatal(err)
	}
	var bundle struct {
		Scripts []struct {
			Name string `json:"name"`
		} `json:"scripts"`
		Modules map[string]string `json:"modules"`
	}
	if err := json.Unmarshal(scriptsBytes, &bundle); err != nil {
		t.Fatalf("decode scripts.json: %v", err)
	}
	if len(bundle.Scripts) == 0 || bundle.Modules["/SCRIPTS/TOOLS/SlapRF/boot_color.lua"] == "" {
		t.Fatalf("expected SlapRF.lua and boot_color.lua in /link/scripts.json")
	}

	linkIndexHTML, err := os.ReadFile(filepath.Join(outDir, "index.html"))
	if err != nil {
		t.Fatal(err)
	}
	for _, wantMeta := range []string{
		"<title>SlapRF Link Sim</title>",
		`property="og:url" content="https://slaprf.link/"`,
		`src="./sim.js?v=`,
		"boxer-console-light.svg",
	} {
		if wantMeta == "boxer-console-light.svg" {
			if _, statErr := os.Stat(filepath.Join(outDir, wantMeta)); statErr != nil {
				t.Fatalf("expected %s copied into /link bundle: %v", wantMeta, statErr)
			}
			continue
		}
		if !strings.Contains(string(linkIndexHTML), wantMeta) {
			t.Fatalf("expected /link/index.html to contain %q", wantMeta)
		}
	}

	// Verify devserver /link routes
	mux := http.NewServeMux()
	edgetxsim.RegisterDevLinkRoutes(mux, repoRoot)

	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/link?dual=0", nil))
	if rec.Code != http.StatusFound || rec.Header().Get("Location") != "/link/?dual=0" {
		t.Fatalf("expected /link?dual=0 -> 302 /link/?dual=0, got %d %q", rec.Code, rec.Header().Get("Location"))
	}

	for _, path := range []string{"/link/", "/link/sim.js", "/link/scripts.json"} {
		rec = httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK || rec.Body.Len() == 0 {
			t.Fatalf("GET %s: got status=%d len=%d", path, rec.Code, rec.Body.Len())
		}
	}
}
