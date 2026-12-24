package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
)

func TestBackpackSimPortalAndAuth(t *testing.T) {
	mux := http.NewServeMux()
	webDir := filepath.Join("..", "..", "firmware", "slaprf_radio_link_backpack", "web")
	registerBackpackSimRoutes(mux, webDir)

	// 1. Serves split web files from disk
	for _, path := range []string{"/backpack/", "/backpack/styles.css", "/backpack/app.js"} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, nil))
		if rec.Code != http.StatusOK {
			t.Fatalf("GET %s: got %d, want 200", path, rec.Code)
		}
	}

	// 2. Locked in STA mode: /backpack/trace returns 401, /backpack/status omits uid
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/backpack/trace", nil))
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauth /backpack/trace: got %d, want 401", rec.Code)
	}

	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/backpack/status", nil))
	var st map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &st)
	if _, hasUid := st["uid"]; hasUid {
		t.Fatalf("expected unauth /backpack/status to omit uid")
	}

	// 3. Switching into AP mode via /backpack/sim/state unlocks portal & exposes uid
	req := httptest.NewRequest(http.MethodPost, "/backpack/sim/state", strings.NewReader(`{"apActive":true,"apSsid":"SlapRF Link B607"}`))
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /backpack/sim/state: got %d", rec.Code)
	}

	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/backpack/status", nil))
	st = nil
	_ = json.Unmarshal(rec.Body.Bytes(), &st)
	if st["apActive"] != true || st["apSsid"] != "SlapRF Link B607" || st["uid"] != "44F381E29B0D" {
		t.Fatalf("unexpected AP status: %+v", st)
	}

	// 4. Setting binding phrase derives exact ELRS MD5 UID
	form := url.Values{"phrase": {"oneeyefpv"}}
	req = httptest.NewRequest(http.MethodPost, "/backpack/set-phrase", strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	rec = httptest.NewRecorder()
	mux.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /backpack/set-phrase: got %d", rec.Code)
	}
	st = nil
	_ = json.Unmarshal(rec.Body.Bytes(), &st)
	if st["uid"] != "44F381E29B0D" {
		t.Fatalf("expected oneeyefpv UID 44F381E29B0D, got %v", st["uid"])
	}
}
