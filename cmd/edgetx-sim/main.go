// Command edgetx-sim launches a standalone EdgeTX Lua 5.2 development workbench and
// demo-recording studio in its own isolated server and browser tab (default http://127.0.0.1:8095).
//
// Extracting the Fengari Lua 5.2 VM into cmd/edgetx-sim keeps the production SlapRF web bundle
// and portable binary free of developer-only VM assets and main-thread timers, while providing
// instant disk hot-reload of tools/edgetx/*.lua, 56-byte CRSF 0xCE hardware guardrail checks,
// DOM-addressable virtual LCD touch hitboxes, and clean Stage / Split-Screen demo layouts.
package main

import (
	"embed"
	"encoding/base64"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"slaprf/tools/edgetx"
)

//go:embed assets
var embeddedAssets embed.FS

type serverConfig struct {
	targetURL      string
	scriptsDir     string
	basicAuth      string
	assetsDir      string
	webStylesDir   string
	backpackWebDir string
}

func main() {
	addr := flag.String("addr", "127.0.0.1:8095", "HTTP listen address for EdgeTX Lua Simulator Studio")
	target := flag.String("target", "http://127.0.0.1:8090", "Upstream SlapRF server base URL providing /v1/radio/frame")
	scriptsDir := flag.String("scripts", "./tools/edgetx", "Directory containing EdgeTX .lua tool scripts for live disk hot-reload")
	basicAuth := flag.String("auth", "", "Optional username:password Basic Auth forwarded to -target")
	assetsDir := flag.String("assets", "./cmd/edgetx-sim/assets", "Optional local assets directory for live UI reload (falls back to embedded assets)")
	webStylesDir := flag.String("web-styles", "./web/styles", "Optional SlapRF web/styles directory for shared design system CSS")
	backpackWebDir := flag.String("backpack-web", "./firmware/slaprf_radio_link_backpack/web", "Directory containing SlapRF backpack web portal files")
	flag.Parse()

	cfg := serverConfig{
		targetURL:      strings.TrimRight(strings.TrimSpace(*target), "/"),
		scriptsDir:     strings.TrimSpace(*scriptsDir),
		basicAuth:      strings.TrimSpace(*basicAuth),
		assetsDir:      strings.TrimSpace(*assetsDir),
		webStylesDir:   strings.TrimSpace(*webStylesDir),
		backpackWebDir: strings.TrimSpace(*backpackWebDir),
	}

	handler, err := newSimulatorHandler(cfg)
	if err != nil {
		log.Fatalf("[edgetx-sim] init handler: %v", err)
	}

	log.Printf("[edgetx-sim] EdgeTX Lua 5.2 Studio listening on http://%s (proxying /v1/* -> %s, scripts -> %s)", *addr, cfg.targetURL, cfg.scriptsDir)
	srv := &http.Server{
		Addr:              *addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("[edgetx-sim] listen %s: %v", *addr, err)
	}
}

func newSimulatorHandler(cfg serverConfig) (http.Handler, error) {
	subFS, err := fs.Sub(embeddedAssets, "assets")
	if err != nil {
		return nil, fmt.Errorf("embed sub assets: %w", err)
	}

	httpClient := &http.Client{
		Timeout: 12 * time.Second,
	}

	mux := http.NewServeMux()

	mux.HandleFunc("/api/sim-meta", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"target":     cfg.targetURL,
			"scriptsDir": cfg.scriptsDir,
		})
	})

	mux.HandleFunc("/api/scripts", func(w http.ResponseWriter, r *http.Request) {
		scripts, err := loadScriptsFromDirOrEmbed(cfg.scriptsDir)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"scripts": scripts,
			"modules": loadSupportModulesFromDirOrEmbed(cfg.scriptsDir, cfg.assetsDir, subFS),
		})
	})

	mux.HandleFunc("/api/snd/", func(w http.ResponseWriter, r *http.Request) {
		name := filepath.Base(strings.TrimPrefix(r.URL.Path, "/api/snd/"))
		if !strings.HasSuffix(name, ".wav") || strings.Contains(name, "..") {
			http.NotFound(w, r)
			return
		}
		full := filepath.Join(cfg.scriptsDir, "SlapRF", "snd", name)
		w.Header().Set("Content-Type", "audio/wav")
		w.Header().Set("Cache-Control", "no-store")
		http.ServeFile(w, r, full)
	})

	mux.HandleFunc("/v1/", func(w http.ResponseWriter, r *http.Request) {
		proxyToSlapRF(w, r, httpClient, cfg)
	})

	registerBackpackSimRoutes(mux, cfg.backpackWebDir)

	webStylesDir := cfg.webStylesDir
	if webStylesDir != "" {
		if info, statErr := os.Stat(webStylesDir); statErr != nil || !info.IsDir() {
			for _, cand := range []string{
				filepath.Join(cfg.assetsDir, "..", "..", "web", "styles"),
				filepath.Join(cfg.scriptsDir, "..", "..", "web", "styles"),
			} {
				if ci, cerr := os.Stat(cand); cerr == nil && ci.IsDir() {
					webStylesDir = cand
					break
				}
			}
		}
	}
	if webStylesDir != "" {
		if info, statErr := os.Stat(webStylesDir); statErr == nil && info.IsDir() {
			stylesFS := http.StripPrefix("/slaprf-styles/", http.FileServer(http.Dir(webStylesDir)))
			mux.HandleFunc("/slaprf-styles/", func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Cache-Control", "no-store")
				stylesFS.ServeHTTP(w, r)
			})
		}
	}

	// Serve live disk assets when available in dev workspace; otherwise use embedded assets.
	var fileServer http.Handler
	if cfg.assetsDir != "" {
		if info, statErr := os.Stat(filepath.Join(cfg.assetsDir, "index.html")); statErr == nil && !info.IsDir() {
			fileServer = http.FileServer(http.Dir(cfg.assetsDir))
		}
	}
	if fileServer == nil {
		fileServer = http.FileServer(http.FS(subFS))
	}

	mux.HandleFunc("/sim.js", makeSimJSHandler(cfg.assetsDir, subFS))

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		fileServer.ServeHTTP(w, r)
	})

	return mux, nil
}

func proxyToSlapRF(w http.ResponseWriter, r *http.Request, client *http.Client, cfg serverConfig) {
	baseTarget := cfg.targetURL
	if override := strings.TrimSpace(r.Header.Get("X-EdgeTX-Target")); override != "" {
		if parsed, err := url.Parse(override); err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Host != "" {
			baseTarget = strings.TrimRight(override, "/")
		}
	}

	upstreamURL := baseTarget + r.URL.RequestURI()
	req, err := http.NewRequestWithContext(r.Context(), r.Method, upstreamURL, r.Body)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
		return
	}

	for _, hdr := range []string{"Accept", "Content-Type", "X-SlapRF-UID", "Authorization"} {
		if v := r.Header.Get(hdr); v != "" {
			req.Header.Set(hdr, v)
		}
	}
	if req.Header.Get("Authorization") == "" && cfg.basicAuth != "" {
		encoded := base64.StdEncoding.EncodeToString([]byte(cfg.basicAuth))
		req.Header.Set("Authorization", "Basic "+encoded)
	}

	resp, err := client.Do(req)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"error": fmt.Sprintf("upstream SlapRF (%s) unreachable: %v", baseTarget, err),
		})
		return
	}
	defer resp.Body.Close()

	for _, hdr := range []string{"Content-Type", "X-SlapRF-Page", "X-SlapRF-Mode"} {
		if v := resp.Header.Get(hdr); v != "" {
			w.Header().Set(hdr, v)
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, resp.Body)
}

func loadScriptsFromDirOrEmbed(dir string) ([]edgetx.ScriptAsset, error) {
	if dir != "" {
		if entries, err := os.ReadDir(dir); err == nil {
			var out []edgetx.ScriptAsset
			for _, e := range entries {
				if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".lua") {
					continue
				}
				raw, readErr := os.ReadFile(filepath.Join(dir, e.Name()))
				if readErr != nil {
					continue
				}
				src := string(raw)
				out = append(out, edgetx.ScriptAsset{
					Name:   e.Name(),
					Title:  parseEdgeTXToolTitle(src, e.Name()),
					Source: src,
				})
			}
			if len(out) > 0 {
				sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
				return out, nil
			}
		}
	}
	return edgetx.LoadScripts(), nil
}

func loadSupportModulesFromDirOrEmbed(dir, assetsDir string, subFS fs.FS) map[string]string {
	out := edgetx.LoadSupportModules()
	if dir != "" {
		sub := filepath.Join(dir, "SlapRF")
		if entries, err := os.ReadDir(sub); err == nil {
			diskOut := make(map[string]string)
			for _, e := range entries {
				if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".lua") {
					continue
				}
				if raw, rErr := os.ReadFile(filepath.Join(sub, e.Name())); rErr == nil {
					diskOut["/SCRIPTS/TOOLS/SlapRF/"+e.Name()] = string(raw)
				}
			}
			if imgEntries, iErr := os.ReadDir(filepath.Join(sub, "img")); iErr == nil {
				for _, e := range imgEntries {
					if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".png") {
						continue
					}
					if raw, rErr := os.ReadFile(filepath.Join(sub, "img", e.Name())); rErr == nil {
						diskOut["/SCRIPTS/TOOLS/SlapRF/img/"+e.Name()] = "data:image/png;base64," + base64.StdEncoding.EncodeToString(raw)
					}
				}
			}
			if len(diskOut) > 0 {
				out = diskOut
			}
		}
	}
	// Overlay @3x Retina simulator sprites when present so 3x Retina canvas blits stay razor-sharp
	// while preserving exact 1x logical dimensions in Bitmap.getSize / lcd.drawBitmap.
	appliedHires := false
	if assetsDir != "" {
		hiresDir := filepath.Join(assetsDir, "hires_img")
		if hEntries, err := os.ReadDir(hiresDir); err == nil {
			for _, e := range hEntries {
				if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".png") {
					continue
				}
				if raw, rErr := os.ReadFile(filepath.Join(hiresDir, e.Name())); rErr == nil {
					out["/SCRIPTS/TOOLS/SlapRF/img/"+e.Name()] = "data:image/png;scale=3;base64," + base64.StdEncoding.EncodeToString(raw)
					appliedHires = true
				}
			}
		}
	}
	if !appliedHires && subFS != nil {
		if hEntries, err := fs.ReadDir(subFS, "hires_img"); err == nil {
			for _, e := range hEntries {
				if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".png") {
					continue
				}
				if raw, rErr := fs.ReadFile(subFS, "hires_img/"+e.Name()); rErr == nil {
					out["/SCRIPTS/TOOLS/SlapRF/img/"+e.Name()] = "data:image/png;scale=3;base64," + base64.StdEncoding.EncodeToString(raw)
				}
			}
		}
	}
	return out
}

func parseEdgeTXToolTitle(src, fallback string) string {
	firstLine := src
	if idx := strings.IndexByte(src, '\n'); idx >= 0 {
		firstLine = src[:idx]
	}
	if start := strings.Index(firstLine, "TNS|"); start >= 0 {
		rest := firstLine[start+4:]
		if end := strings.Index(rest, "|TNE"); end >= 0 {
			if title := strings.TrimSpace(rest[:end]); title != "" {
				return title
			}
		}
	}
	return strings.TrimSuffix(fallback, ".lua")
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
