package portable

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"testing/fstest"
	"time"

	"slaprf/internal/firmware"
)

func TestOnDemandFirmwareFetchCacheAndSHA256Verification(t *testing.T) {
	validXiao := firmware.SyntheticBase()
	sum := sha256.Sum256(validXiao)
	validSHA := hex.EncodeToString(sum[:])

	validBridge := make([]byte, 8192)
	validBridge[0] = 0xE9
	bridgeSum := sha256.Sum256(validBridge)
	bridgeSHA := hex.EncodeToString(bridgeSum[:])

	manifest := firmware.Manifest{
		Images: map[string]firmware.ManifestEntry{
			firmware.ImageName: {
				Filename:  firmware.ImageName,
				SizeBytes: len(validXiao),
				SHA256:    validSHA,
			},
			firmware.S3PoEBridgeImageName: {
				Filename:  firmware.S3PoEBridgeImageName,
				SizeBytes: len(validBridge),
				SHA256:    bridgeSHA,
			},
		},
	}
	manifestBytes, err := json.Marshal(manifest)
	if err != nil {
		t.Fatalf("marshal manifest: %v", err)
	}

	var cdnObjectHits atomic.Int32
	var releaseRedirectHits atomic.Int32

	cdnMux := http.NewServeMux()
	cdnMux.HandleFunc("/objects/"+firmware.ImageName, func(w http.ResponseWriter, _ *http.Request) {
		cdnObjectHits.Add(1)
		time.Sleep(25 * time.Millisecond) // exercise singleflight deduplication under concurrent GETs
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = w.Write(validXiao)
	})
	cdnMux.HandleFunc("/objects/"+firmware.S3PoEBridgeImageName, func(w http.ResponseWriter, _ *http.Request) {
		cdnObjectHits.Add(1)
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = w.Write(validBridge)
	})
	cdnMux.HandleFunc("/objects/"+firmware.BLEImageName, func(w http.ResponseWriter, _ *http.Request) {
		cdnObjectHits.Add(1)
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte("missing"))
	})
	cdnSrv := httptest.NewServer(cdnMux)
	defer cdnSrv.Close()

	// Simulate GitHub's 302 redirect from releases/download/<tag>/<asset> -> objects.githubusercontent.com
	ghSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		releaseRedirectHits.Add(1)
		http.Redirect(w, r, cdnSrv.URL+"/objects"+r.URL.Path, http.StatusFound)
	}))
	defer ghSrv.Close()

	tmpDir := t.TempDir()
	cacheDir := filepath.Join(tmpDir, "fw-cache")
	staticFS := fstest.MapFS{
		"index.html":             {Data: []byte("<!doctype html><title>SlapRF</title>")},
		"firmware/manifest.json": {Data: manifestBytes},
	}

	srv := NewServer(Config{
		Version:             "v0.9.0",
		DBPath:              filepath.Join(tmpDir, "slaprf.db"),
		FirmwareCacheDir:    cacheDir,
		FirmwareBaseURLs:    []string{ghSrv.URL},
		StaticFS:            staticFS,
		DisableTeacher:      true,
		DisableHostAIProbes: true,
	})
	defer srv.Close()

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	// 1. HEAD probe resolves locally from manifest with ZERO upstream CDN traffic.
	headReq, _ := http.NewRequest(http.MethodHead, ts.URL+"/firmware/"+firmware.ImageName, nil)
	headResp, err := http.DefaultClient.Do(headReq)
	if err != nil {
		t.Fatalf("HEAD firmware: %v", err)
	}
	_ = headResp.Body.Close()
	if headResp.StatusCode != http.StatusOK {
		t.Fatalf("expected HEAD 200, got %d", headResp.StatusCode)
	}
	if got := headResp.Header.Get("X-SlapRF-Firmware-Cached"); got != "false" {
		t.Fatalf("expected X-SlapRF-Firmware-Cached=false before download, got %q", got)
	}
	if got := headResp.Header.Get("Content-Length"); got != strconv.Itoa(len(validXiao)) {
		t.Fatalf("expected HEAD Content-Length=%d from manifest, got %q", len(validXiao), got)
	}
	if releaseRedirectHits.Load() != 0 || cdnObjectHits.Load() != 0 {
		t.Fatalf("expected zero upstream calls on HEAD, got redirect=%d cdn=%d", releaseRedirectHits.Load(), cdnObjectHits.Load())
	}

	// 2. Unknown filenames are strictly rejected (404) without touching upstream.
	evilResp, err := http.Get(ts.URL + "/firmware/not-a-slaprf-image.bin")
	if err != nil {
		t.Fatalf("GET unknown firmware: %v", err)
	}
	_ = evilResp.Body.Close()
	if evilResp.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 for non-allowlisted filename, got %d", evilResp.StatusCode)
	}
	if releaseRedirectHits.Load() != 0 {
		t.Fatalf("expected zero upstream calls for unknown filename, got %d", releaseRedirectHits.Load())
	}

	// 3. Concurrent GETs deduplicate via singleflight into 1 download and populate persistent cache.
	const callers = 4
	var wg sync.WaitGroup
	errs := make(chan error, callers)
	for i := 0; i < callers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			resp, gErr := http.Get(ts.URL + "/firmware/" + firmware.ImageName)
			if gErr != nil {
				errs <- gErr
				return
			}
			defer resp.Body.Close()
			body, rErr := io.ReadAll(resp.Body)
			if rErr != nil {
				errs <- rErr
				return
			}
			if resp.StatusCode != http.StatusOK || !bytes.Equal(body, validXiao) {
				errs <- io.ErrUnexpectedEOF
			}
		}()
	}
	wg.Wait()
	close(errs)
	for e := range errs {
		t.Fatalf("concurrent GET error: %v", e)
	}
	if got := cdnObjectHits.Load(); got != 1 {
		t.Fatalf("expected singleflight to perform exactly 1 CDN download, got %d", got)
	}

	cachedPath := filepath.Join(cacheDir, "v0.9.0", firmware.ImageName)
	onDisk, err := os.ReadFile(cachedPath)
	if err != nil || !bytes.Equal(onDisk, validXiao) {
		t.Fatalf("expected cached file at %s matching downloaded bytes (err=%v)", cachedPath, err)
	}

	// 4. Subsequent GET serves directly from persistent disk cache even after upstream shuts down.
	ghSrv.Close()
	cdnSrv.Close()

	cachedResp, err := http.Get(ts.URL + "/firmware/" + firmware.ImageName)
	if err != nil {
		t.Fatalf("GET cached firmware while offline: %v", err)
	}
	cachedBody, _ := io.ReadAll(cachedResp.Body)
	_ = cachedResp.Body.Close()
	if cachedResp.StatusCode != http.StatusOK || !bytes.Equal(cachedBody, validXiao) {
		t.Fatalf("expected 200 cached firmware offline, got status=%d len=%d", cachedResp.StatusCode, len(cachedBody))
	}
	if got := cachedResp.Header.Get("X-SlapRF-Firmware-Cached"); got != "true" {
		t.Fatalf("expected X-SlapRF-Firmware-Cached=true, got %q", got)
	}

	// 5. Uncached image when offline returns 502 JSON error (never index.html).
	missResp, err := http.Get(ts.URL + "/firmware/" + firmware.BLEImageName)
	if err != nil {
		t.Fatalf("GET uncached firmware while offline: %v", err)
	}
	missBody, _ := io.ReadAll(missResp.Body)
	_ = missResp.Body.Close()
	if missResp.StatusCode != http.StatusBadGateway {
		t.Fatalf("expected 502 Bad Gateway when offline and uncached, got %d (%s)", missResp.StatusCode, string(missBody))
	}
	if !strings.Contains(string(missBody), "Could not download firmware image") {
		t.Fatalf("expected friendly JSON error body, got %s", string(missBody))
	}

	// 6. GET /v1/firmware/images reports cached=true for downloaded image and cached=false for others.
	catReq, _ := http.NewRequest(http.MethodGet, ts.URL+"/v1/firmware/images", nil)
	catResp, err := http.DefaultClient.Do(catReq)
	if err != nil {
		t.Fatalf("GET /v1/firmware/images: %v", err)
	}
	var catPayload struct {
		Images []firmwareImageCatalogEntry `json:"images"`
	}
	if err := json.NewDecoder(catResp.Body).Decode(&catPayload); err != nil {
		_ = catResp.Body.Close()
		t.Fatalf("decode catalog: %v", err)
	}
	_ = catResp.Body.Close()
	foundXiao := false
	for _, img := range catPayload.Images {
		if img.Filename == firmware.ImageName {
			foundXiao = true
			if !img.Available || !img.Cached || img.SizeBytes != len(validXiao) {
				t.Fatalf("unexpected catalog entry for %s: %+v", firmware.ImageName, img)
			}
		}
	}
	if !foundXiao {
		t.Fatalf("catalog missing %s", firmware.ImageName)
	}
}

func TestOnDemandFirmwareRejectsTamperedSHA256AndFallsBack(t *testing.T) {
	good := firmware.SyntheticBase()
	sum := sha256.Sum256(good)
	goodSHA := hex.EncodeToString(sum[:])

	tampered := append([]byte(nil), good...)
	tampered[64] ^= 0xFF

	manifestBytes, _ := json.Marshal(firmware.Manifest{
		Images: map[string]firmware.ManifestEntry{
			firmware.ImageName: {
				Filename:  firmware.ImageName,
				SizeBytes: len(good),
				SHA256:    goodSHA,
			},
		},
	})

	badPrimary := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = w.Write(tampered)
	}))
	defer badPrimary.Close()

	goodFallback := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = w.Write(good)
	}))
	defer goodFallback.Close()

	tmpDir := t.TempDir()
	srv := NewServer(Config{
		Version:             "v0.9.1",
		DBPath:              filepath.Join(tmpDir, "slaprf.db"),
		FirmwareCacheDir:    filepath.Join(tmpDir, "fw-cache"),
		FirmwareBaseURLs:    []string{badPrimary.URL, goodFallback.URL},
		StaticFS:            fstest.MapFS{"firmware/manifest.json": {Data: manifestBytes}},
		DisableTeacher:      true,
		DisableHostAIProbes: true,
	})
	defer srv.Close()

	ts := httptest.NewServer(srv.Handler())
	defer ts.Close()

	resp, err := http.Get(ts.URL + "/firmware/" + firmware.ImageName)
	if err != nil {
		t.Fatalf("GET firmware with tampered primary: %v", err)
	}
	body, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK || !bytes.Equal(body, good) {
		t.Fatalf("expected fallback to verified secondary mirror, got status=%d", resp.StatusCode)
	}
}
