package portable

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"slaprf/internal/firmware"
)

const (
	// DefaultGitHubReleasesDownloadBase is GitHub's direct release-asset CDN entrypoint
	// (302 redirect to objects.githubusercontent.com, with no api.github.com rate limit).
	DefaultGitHubReleasesDownloadBase = "https://github.com/kaack/SlapRF/releases"

	// DefaultHostedFirmwareBase is the GitHub Pages Fastly CDN fallback hosting the latest
	// compiled firmware/*.bin assets.
	DefaultHostedFirmwareBase = "https://slaprf.app/firmware"

	maxFirmwareDownloadBytes = 32 << 20 // 32 MB ceiling per .bin
	firmwareDownloadTimeout  = 60 * time.Second
)

type firmwareUpstreamCandidate struct {
	url               string
	verifyManifestSHA bool
}

type fwInflightCall struct {
	done chan struct{}
	raw  []byte
	err  error
}

type firmwareCacheState struct {
	dir        string
	ownsTemp   bool
	manifest   firmware.Manifest
	mu         sync.Mutex
	inflight   map[string]*fwInflightCall
	httpClient *http.Client
}

func newFirmwareCacheState(cfg Config, dbPath string, tempDB string, baseClient *http.Client) *firmwareCacheState {
	cacheDir := strings.TrimSpace(cfg.FirmwareCacheDir)
	ownsTemp := false
	if cacheDir == "" {
		if tempDB != "" || dbPath == "" {
			if td, err := os.MkdirTemp("", "slaprf-fw-cache-*"); err == nil {
				cacheDir = td
				ownsTemp = true
			}
		} else {
			cacheDir = filepath.Join(filepath.Dir(dbPath), "firmware")
		}
	}

	var manifest firmware.Manifest
	if cfg.StaticFS != nil {
		if raw, err := fs.ReadFile(cfg.StaticFS, "firmware/"+firmware.ManifestFilename); err == nil && len(raw) > 0 {
			_ = json.Unmarshal(raw, &manifest)
		}
	}
	if manifest.Images == nil {
		manifest.Images = make(map[string]firmware.ManifestEntry)
	}

	dlClient := &http.Client{Timeout: firmwareDownloadTimeout}
	if cfg.HTTPClient != nil && baseClient != nil {
		cp := *baseClient
		if cp.Timeout <= 0 || cp.Timeout < firmwareDownloadTimeout {
			cp.Timeout = firmwareDownloadTimeout
		}
		dlClient = &cp
	}

	return &firmwareCacheState{
		dir:        cacheDir,
		ownsTemp:   ownsTemp,
		manifest:   manifest,
		inflight:   make(map[string]*fwInflightCall),
		httpClient: dlClient,
	}
}

func (fc *firmwareCacheState) close() {
	if fc != nil && fc.ownsTemp && fc.dir != "" {
		_ = os.RemoveAll(fc.dir)
	}
}

func sanitizeFirmwareVersionDir(version string) string {
	v := strings.TrimSpace(version)
	if v == "" {
		return "dev"
	}
	var b strings.Builder
	for _, r := range v {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '.' || r == '-' || r == '_' {
			b.WriteRune(r)
		} else {
			b.WriteByte('_')
		}
	}
	out := strings.Trim(b.String(), "._")
	if out == "" {
		return "dev"
	}
	return out
}

func normalizeReleaseTag(version string) (string, bool) {
	v := strings.TrimSpace(version)
	if v == "" || strings.EqualFold(v, "dev") {
		return "", false
	}
	if !strings.HasPrefix(v, "v") {
		v = "v" + v
	}
	return v, true
}

func (s *Server) firmwareUpstreamURLs(filename string) []firmwareUpstreamCandidate {
	if !firmware.IsKnownImageName(filename) {
		return nil
	}
	if len(s.cfg.FirmwareBaseURLs) > 0 {
		out := make([]firmwareUpstreamCandidate, 0, len(s.cfg.FirmwareBaseURLs))
		for _, base := range s.cfg.FirmwareBaseURLs {
			trimmed := strings.TrimRight(strings.TrimSpace(base), "/")
			if trimmed == "" {
				continue
			}
			out = append(out, firmwareUpstreamCandidate{
				url:               trimmed + "/" + filename,
				verifyManifestSHA: true,
			})
		}
		return out
	}
	if s.cfg.DisableRemoteFirmware {
		return nil
	}
	if tag, ok := normalizeReleaseTag(s.cfg.Version); ok {
		return []firmwareUpstreamCandidate{
			{
				url:               fmt.Sprintf("%s/download/%s/%s", DefaultGitHubReleasesDownloadBase, tag, filename),
				verifyManifestSHA: true,
			},
			{
				url:               fmt.Sprintf("%s/%s", DefaultHostedFirmwareBase, filename),
				verifyManifestSHA: false,
			},
		}
	}
	return []firmwareUpstreamCandidate{
		{
			url:               fmt.Sprintf("%s/latest/download/%s", DefaultGitHubReleasesDownloadBase, filename),
			verifyManifestSHA: false,
		},
		{
			url:               fmt.Sprintf("%s/%s", DefaultHostedFirmwareBase, filename),
			verifyManifestSHA: false,
		},
	}
}

func (s *Server) allowDevRepoFirmwareFallback() bool {
	return strings.EqualFold(strings.TrimSpace(s.cfg.Version), "dev") &&
		len(s.cfg.FirmwareBaseURLs) == 0 &&
		!s.cfg.DisableRemoteFirmware
}

func (s *Server) readLocalFirmwareBytes(filename string) ([]byte, bool) {
	if !firmware.IsKnownImageName(filename) {
		return nil, false
	}
	// 1. Embedded StaticFS (if built without -skip-firmware or injected in tests).
	if s.cfg.StaticFS != nil {
		if b, err := fs.ReadFile(s.cfg.StaticFS, "firmware/"+filename); err == nil && len(b) > 0 {
			return b, true
		}
	}
	// 2. Local repository checkout during `dev` runs (freshly built web/firmware/*.bin wins over cache).
	if s.allowDevRepoFirmwareFallback() {
		for _, candidate := range []string{
			filepath.Join("web", "firmware", filename),
			filepath.Join("_site", "firmware", filename),
		} {
			if b, err := os.ReadFile(candidate); err == nil && len(b) > 0 {
				if firmware.ValidateBinaryImage(filename, b) == nil {
					return b, true
				}
			}
		}
	}
	// 3. User drop-in override (<cacheDir>/<filename>) and version-scoped disk cache (<cacheDir>/<ver>/<filename>).
	if s.fwCache != nil && s.fwCache.dir != "" {
		verDir := sanitizeFirmwareVersionDir(s.cfg.Version)
		for _, p := range []string{
			filepath.Join(s.fwCache.dir, filename),
			filepath.Join(s.fwCache.dir, verDir, filename),
		} {
			raw, err := os.ReadFile(p)
			if err != nil || len(raw) == 0 {
				continue
			}
			if err := firmware.ValidateBinaryImage(filename, raw); err != nil {
				continue
			}
			return raw, true
		}
	}
	return nil, false
}

// inspectFirmwareImageStatus reports whether filename is available (locally or via on-demand CDN),
// whether it is already cached/staged locally on disk, and its known byte size without downloading.
func (s *Server) inspectFirmwareImageStatus(filename string) (available bool, cached bool, sizeBytes int) {
	if !firmware.IsKnownImageName(filename) {
		return false, false, 0
	}
	if raw, ok := s.readLocalFirmwareBytes(filename); ok {
		return true, true, len(raw)
	}
	if s.fwCache != nil {
		if entry, ok := s.fwCache.manifest.Images[filename]; ok && entry.SizeBytes > 0 {
			sizeBytes = entry.SizeBytes
		}
	}
	if len(s.firmwareUpstreamURLs(filename)) > 0 {
		return true, false, sizeBytes
	}
	return false, false, 0
}

// resolveFirmwareBytes returns the validated firmware binary for filename from local cache/staging,
// or downloads and caches it on demand from GitHub Releases CDN (with slaprf.app fallback).
func (s *Server) resolveFirmwareBytes(ctx context.Context, filename string) ([]byte, bool, error) {
	filename = strings.TrimSpace(filename)
	if !firmware.IsKnownImageName(filename) {
		return nil, false, fmt.Errorf("unknown firmware image %q", filename)
	}
	if raw, ok := s.readLocalFirmwareBytes(filename); ok {
		return raw, true, nil
	}
	upstreams := s.firmwareUpstreamURLs(filename)
	if len(upstreams) == 0 {
		return nil, false, fmt.Errorf("firmware image %q is not staged on this server", filename)
	}
	if s.fwCache == nil {
		return nil, false, fmt.Errorf("firmware cache is not initialized")
	}

	s.fwCache.mu.Lock()
	if call, ok := s.fwCache.inflight[filename]; ok {
		s.fwCache.mu.Unlock()
		select {
		case <-call.done:
			return call.raw, false, call.err
		case <-ctx.Done():
			return nil, false, ctx.Err()
		}
	}
	call := &fwInflightCall{done: make(chan struct{})}
	s.fwCache.inflight[filename] = call
	s.fwCache.mu.Unlock()

	defer func() {
		s.fwCache.mu.Lock()
		delete(s.fwCache.inflight, filename)
		s.fwCache.mu.Unlock()
		close(call.done)
	}()

	// Re-check local cache after acquiring singleflight slot.
	if raw, ok := s.readLocalFirmwareBytes(filename); ok {
		call.raw = raw
		return raw, true, nil
	}

	raw, err := s.downloadAndCacheFirmware(ctx, filename, upstreams)
	call.raw = raw
	call.err = err
	return raw, false, err
}

func (s *Server) downloadAndCacheFirmware(ctx context.Context, filename string, upstreams []firmwareUpstreamCandidate) ([]byte, error) {
	var manifestEntry firmware.ManifestEntry
	hasManifestSHA := false
	if s.fwCache != nil {
		if entry, ok := s.fwCache.manifest.Images[filename]; ok && entry.SHA256 != "" {
			manifestEntry = entry
			hasManifestSHA = true
		}
	}

	uaVersion := strings.TrimSpace(s.cfg.Version)
	if uaVersion == "" {
		uaVersion = "dev"
	}

	var errs []string
	for _, cand := range upstreams {
		reqCtx, cancel := context.WithTimeout(ctx, firmwareDownloadTimeout)
		req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, cand.url, nil)
		if err != nil {
			cancel()
			errs = append(errs, fmt.Sprintf("%s: %v", cand.url, err))
			continue
		}
		req.Header.Set("User-Agent", "SlapRF/"+uaVersion)
		req.Header.Set("Accept", "application/octet-stream")

		resp, err := s.fwCache.httpClient.Do(req)
		if err != nil {
			cancel()
			errs = append(errs, fmt.Sprintf("%s: %v", cand.url, err))
			continue
		}
		ct := strings.ToLower(resp.Header.Get("Content-Type"))
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, maxFirmwareDownloadBytes+1))
		_ = resp.Body.Close()
		cancel()

		if resp.StatusCode != http.StatusOK {
			errs = append(errs, fmt.Sprintf("%s: HTTP %d", cand.url, resp.StatusCode))
			continue
		}
		if readErr != nil {
			errs = append(errs, fmt.Sprintf("%s: %v", cand.url, readErr))
			continue
		}
		if len(body) > maxFirmwareDownloadBytes {
			errs = append(errs, fmt.Sprintf("%s: response exceeds %d MB", cand.url, maxFirmwareDownloadBytes>>20))
			continue
		}
		if strings.Contains(ct, "text/html") {
			errs = append(errs, fmt.Sprintf("%s: unexpected HTML response", cand.url))
			continue
		}
		if err := firmware.ValidateBinaryImage(filename, body); err != nil {
			errs = append(errs, fmt.Sprintf("%s: %v", cand.url, err))
			continue
		}
		if cand.verifyManifestSHA && hasManifestSHA {
			sum := sha256.Sum256(body)
			gotHex := hex.EncodeToString(sum[:])
			if !strings.EqualFold(gotHex, manifestEntry.SHA256) {
				errs = append(errs, fmt.Sprintf("%s: SHA-256 mismatch (got %s, want %s)", cand.url, gotHex[:12], manifestEntry.SHA256[:12]))
				continue
			}
		}

		if err := s.persistCachedFirmware(filename, body); err != nil && s.appLog != nil {
			s.appLog.Warnf("[Firmware] Downloaded %s (%d bytes) from %s, but disk cache write failed: %v", filename, len(body), cand.url, err)
		} else if s.appLog != nil {
			s.appLog.Infof("[Firmware] Cached %s (%d bytes) from %s", filename, len(body), cand.url)
		}
		return body, nil
	}

	return nil, errors.New(strings.Join(errs, "; "))
}

func (s *Server) persistCachedFirmware(filename string, raw []byte) error {
	if s.fwCache == nil || s.fwCache.dir == "" {
		return nil
	}
	targetDir := filepath.Join(s.fwCache.dir, sanitizeFirmwareVersionDir(s.cfg.Version))
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		return err
	}
	tmpFile, err := os.CreateTemp(targetDir, ".tmp-"+filename+"-*")
	if err != nil {
		return err
	}
	tmpPath := tmpFile.Name()
	if _, err := tmpFile.Write(raw); err != nil {
		_ = tmpFile.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err := tmpFile.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	finalPath := filepath.Join(targetDir, filename)
	if err := os.Rename(tmpPath, finalPath); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}

// handleStaticFirmwareAsset serves `GET /firmware/<filename>` and `HEAD /firmware/<filename>`.
// HEAD probes resolve immediately from local cache or embedded manifest without network traffic;
// GET fetches from local cache first and downloads + caches on demand from GitHub Releases CDN.
func (s *Server) handleStaticFirmwareAsset(w http.ResponseWriter, r *http.Request) {
	cleanPath := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
	if !strings.HasPrefix(cleanPath, "firmware/") {
		http.NotFound(w, r)
		return
	}
	filename := strings.TrimPrefix(cleanPath, "firmware/")
	if filename == "" || strings.Contains(filename, "/") {
		http.NotFound(w, r)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	if filename == firmware.ManifestFilename {
		if s.cfg.StaticFS != nil {
			if raw, err := fs.ReadFile(s.cfg.StaticFS, "firmware/"+firmware.ManifestFilename); err == nil {
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.Header().Set("Cache-Control", "no-cache")
				w.Header().Set("Content-Length", strconv.Itoa(len(raw)))
				w.WriteHeader(http.StatusOK)
				if r.Method == http.MethodGet {
					_, _ = w.Write(raw)
				}
				return
			}
		}
		http.NotFound(w, r)
		return
	}

	if filename == firmware.EdgeTXLuaBundleFilename {
		var raw []byte
		var err error
		if _, statErr := os.Stat(filepath.Join("tools", "edgetx", "SlapRF.lua")); statErr == nil {
			raw, err = firmware.BuildEdgeTXLuaBundleJSON(filepath.Join("tools", "edgetx"))
		} else if s.cfg.StaticFS != nil {
			raw, err = fs.ReadFile(s.cfg.StaticFS, "firmware/"+firmware.EdgeTXLuaBundleFilename)
		} else {
			raw, err = os.ReadFile(filepath.Join("web", "firmware", firmware.EdgeTXLuaBundleFilename))
		}
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Content-Length", strconv.Itoa(len(raw)))
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = w.Write(raw)
		}
		return
	}

	if filename == firmware.ElrsTxTargetsFilename {
		var raw []byte
		var err error
		if diskRaw, diskErr := os.ReadFile(filepath.Join("web", "firmware", firmware.ElrsTxTargetsFilename)); diskErr == nil {
			raw = diskRaw
		} else if s.cfg.StaticFS != nil {
			raw, err = fs.ReadFile(s.cfg.StaticFS, "firmware/"+firmware.ElrsTxTargetsFilename)
		} else {
			err = diskErr
		}
		if err != nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Content-Length", strconv.Itoa(len(raw)))
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = w.Write(raw)
		}
		return
	}

	if !firmware.IsKnownImageName(filename) {
		http.NotFound(w, r)
		return
	}

	if r.Method == http.MethodHead {
		avail, cached, sizeBytes := s.inspectFirmwareImageStatus(filename)
		if !avail {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("X-SlapRF-Firmware-Cached", strconv.FormatBool(cached))
		if sizeBytes > 0 {
			w.Header().Set("Content-Length", strconv.Itoa(sizeBytes))
		}
		w.WriteHeader(http.StatusOK)
		return
	}

	raw, cached, err := s.resolveFirmwareBytes(r.Context(), filename)
	if err != nil {
		if len(s.firmwareUpstreamURLs(filename)) == 0 {
			http.NotFound(w, r)
			return
		}
		if s.appLog != nil {
			s.appLog.Warnf("[Firmware] On-demand download failed for %s: %v", filename, err)
		}
		writeJSONNoStore(w, http.StatusBadGateway, map[string]any{
			"error": fmt.Sprintf(
				"Could not download firmware image %s. Connect to the internet once to download and cache this board's firmware, then try again.",
				filename,
			),
			"detail": err.Error(),
		})
		return
	}

	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Content-Length", strconv.Itoa(len(raw)))
	w.Header().Set("X-SlapRF-Firmware-Cached", strconv.FormatBool(cached))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(raw)
}
