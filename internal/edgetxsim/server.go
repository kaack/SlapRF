package edgetxsim

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"slaprf/internal/devbundle"
	"slaprf/internal/i18ncatalog"
	"slaprf/tools/edgetx"
)

// Config configures an EdgeTX Lua 5.2 Studio HTTP handler.
type Config struct {
	TargetURL      string
	ScriptsDir     string
	BasicAuth      string
	AssetsDir      string
	AssetsFS       fs.FS
	WebStylesDir   string
	BackpackWebDir string
}

// NormalizeTargetURL normalizes a user-supplied SlapRF target (`192.168.1.26`, `192.168.1.26:8090`,
// or `http://192.168.1.26:8090/`) into a canonical `http(s)://host[:port]` base URL, defaulting bare
// HTTP hosts without an explicit port to `:8090`.
func NormalizeTargetURL(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" || strings.EqualFold(s, "auto") {
		return ""
	}
	hadScheme := strings.HasPrefix(strings.ToLower(s), "http://") || strings.HasPrefix(strings.ToLower(s), "https://")
	if !hadScheme {
		s = "http://" + s
	}
	parsed, err := url.Parse(s)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return ""
	}
	hostOnly := parsed.Hostname()
	if hostOnly == "" {
		return ""
	}
	if parsed.Port() == "" && parsed.Scheme == "http" {
		parsed.Host = net.JoinHostPort(hostOnly, "8090")
	}
	return parsed.Scheme + "://" + parsed.Host
}

// NewHandler creates the EdgeTX Lua 5.2 Studio HTTP handler, serving /api/scripts,
// /api/sim-meta, /api/snd/*, /v1/* proxy to TargetURL, /backpack/*, /sim.js, and static assets.
func NewHandler(cfg Config) (http.Handler, error) {
	if norm := NormalizeTargetURL(cfg.TargetURL); norm != "" {
		cfg.TargetURL = norm
	} else {
		cfg.TargetURL = strings.TrimRight(strings.TrimSpace(cfg.TargetURL), "/")
	}
	cfg.ScriptsDir = strings.TrimSpace(cfg.ScriptsDir)
	cfg.BasicAuth = strings.TrimSpace(cfg.BasicAuth)
	cfg.AssetsDir = strings.TrimSpace(cfg.AssetsDir)
	cfg.WebStylesDir = strings.TrimSpace(cfg.WebStylesDir)
	cfg.BackpackWebDir = strings.TrimSpace(cfg.BackpackWebDir)

	httpClient := &http.Client{
		Timeout: 12 * time.Second,
	}

	mux := http.NewServeMux()

	mux.HandleFunc("/api/sim-meta", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"target":     cfg.TargetURL,
			"scriptsDir": cfg.ScriptsDir,
		})
	})

	mux.HandleFunc("/api/scripts", func(w http.ResponseWriter, r *http.Request) {
		scripts, err := loadScriptsFromDirOrEmbed(cfg.ScriptsDir)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"scripts": scripts,
			"modules": loadSupportModulesFromDirOrEmbed(cfg.ScriptsDir, cfg.AssetsDir, cfg.AssetsFS),
		})
	})

	mux.HandleFunc("/api/snd/", func(w http.ResponseWriter, r *http.Request) {
		name := filepath.Base(strings.TrimPrefix(r.URL.Path, "/api/snd/"))
		if !strings.HasSuffix(name, ".wav") || strings.Contains(name, "..") {
			http.NotFound(w, r)
			return
		}
		full := filepath.Join(cfg.ScriptsDir, "SlapRF", "snd", name)
		w.Header().Set("Content-Type", "audio/wav")
		w.Header().Set("Cache-Control", "no-store")
		http.ServeFile(w, r, full)
	})

	mux.HandleFunc("/v1/", func(w http.ResponseWriter, r *http.Request) {
		proxyToSlapRF(w, r, httpClient, cfg)
	})

	RegisterBackpackSimRoutes(mux, cfg.BackpackWebDir)

	webStylesDir := cfg.WebStylesDir
	if webStylesDir != "" {
		if info, statErr := os.Stat(webStylesDir); statErr != nil || !info.IsDir() {
			webStylesDir = ""
		}
	}
	if webStylesDir == "" {
		for _, cand := range []string{
			filepath.Join(cfg.AssetsDir, "..", "..", "web", "styles"),
			filepath.Join(cfg.ScriptsDir, "..", "..", "web", "styles"),
			filepath.Join("web", "styles"),
		} {
			if ci, cerr := os.Stat(cand); cerr == nil && ci.IsDir() {
				webStylesDir = cand
				break
			}
		}
	}
	if webStylesDir != "" {
		if info, statErr := os.Stat(webStylesDir); statErr == nil && info.IsDir() {
			rawStyles := http.FileServer(http.Dir(webStylesDir))
			slaprfStylesFS := http.StripPrefix("/slaprf-styles/", rawStyles)
			mux.HandleFunc("/slaprf-styles/", func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Cache-Control", "no-store")
				slaprfStylesFS.ServeHTTP(w, r)
			})
			rootStylesFS := http.StripPrefix("/styles/", rawStyles)
			mux.HandleFunc("/styles/", func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Cache-Control", "no-store")
				rootStylesFS.ServeHTTP(w, r)
			})
		}
		webDir := filepath.Dir(webStylesDir)
		webI18nDir := filepath.Join(webDir, "i18n")
		if info, statErr := os.Stat(webI18nDir); statErr == nil && info.IsDir() {
			mux.Handle("/i18n/", i18ncatalog.ServeHTTPHandler(webI18nDir))
		}
		webFlyDir := filepath.Join(webDir, "fly")
		if info, statErr := os.Stat(webFlyDir); statErr == nil && info.IsDir() {
			mux.HandleFunc("/fly", func(w http.ResponseWriter, r *http.Request) {
				target := "/fly/"
				if r.URL.RawQuery != "" {
					target += "?" + r.URL.RawQuery
				}
				http.Redirect(w, r, target, http.StatusFound)
			})
			mux.HandleFunc("/fly/fly.js", func(w http.ResponseWriter, _ *http.Request) {
				js, err := devbundle.BundleFlyTypeScript(webDir)
				if err != nil {
					w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
					w.WriteHeader(http.StatusInternalServerError)
					_, _ = fmt.Fprintf(w, "console.error(%q);", err.Error())
					return
				}
				w.Header().Set("Content-Type", "application/javascript; charset=utf-8")
				w.Header().Set("Cache-Control", "no-store")
				_, _ = w.Write(js)
			})
			flyStaticFS := http.StripPrefix("/fly/", http.FileServer(http.Dir(webFlyDir)))
			mux.HandleFunc("/fly/", func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Cache-Control", "no-store")
				flyStaticFS.ServeHTTP(w, r)
			})
		}
		// Serve all subdirectories under web/vendor/* (e.g. /vendor/phonon-tts/*)
		// without shadowing /vendor/fengari/* in cmd/edgetx-sim/assets.
		vendorRoot := filepath.Join(webDir, "vendor")
		if vEntries, vErr := os.ReadDir(vendorRoot); vErr == nil {
			for _, ve := range vEntries {
				if !ve.IsDir() || strings.EqualFold(ve.Name(), "fengari") {
					continue
				}
				vSubDir := filepath.Join(vendorRoot, ve.Name())
				vPrefix := "/vendor/" + ve.Name() + "/"
				vFS := http.StripPrefix(vPrefix, http.FileServer(http.Dir(vSubDir)))
				mux.HandleFunc(vPrefix, func(w http.ResponseWriter, r *http.Request) {
					w.Header().Set("Cache-Control", "no-store")
					vFS.ServeHTTP(w, r)
				})
			}
		}
		for _, sub := range []string{"icons", "sounds", "models"} {
			subDir := filepath.Join(webDir, sub)
			if info, statErr := os.Stat(subDir); statErr == nil && info.IsDir() {
				prefix := "/" + sub + "/"
				subFS := http.StripPrefix(prefix, http.FileServer(http.Dir(subDir)))
				mux.HandleFunc(prefix, func(w http.ResponseWriter, r *http.Request) {
					w.Header().Set("Cache-Control", "no-store")
					subFS.ServeHTTP(w, r)
				})
			}
		}
	}

	var fileServer http.Handler
	if cfg.AssetsDir != "" {
		if info, statErr := os.Stat(filepath.Join(cfg.AssetsDir, "index.html")); statErr == nil && !info.IsDir() {
			fileServer = http.FileServer(http.Dir(cfg.AssetsDir))
		}
	}
	if fileServer == nil && cfg.AssetsFS != nil {
		fileServer = http.FileServer(http.FS(cfg.AssetsFS))
	}

	mux.HandleFunc("/sim.js", MakeSimJSHandler(cfg.AssetsDir, cfg.AssetsFS))

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if fileServer == nil {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		fileServer.ServeHTTP(w, r)
	})

	return mux, nil
}

func proxyToSlapRF(w http.ResponseWriter, r *http.Request, client *http.Client, cfg Config) {
	baseTarget := cfg.TargetURL
	if override := NormalizeTargetURL(r.Header.Get("X-EdgeTX-Target")); override != "" {
		baseTarget = override
	}

	upstreamURL := baseTarget + r.URL.RequestURI()
	req, err := http.NewRequestWithContext(r.Context(), r.Method, upstreamURL, r.Body)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{"error": err.Error()})
		return
	}

	for _, hdr := range []string{"Accept", "Content-Type", "X-SlapRF-UID", "X-SlapRF-Client", "X-SlapRF-Host", "Authorization"} {
		if v := r.Header.Get(hdr); v != "" {
			req.Header.Set(hdr, v)
		}
	}
	if req.Header.Get("Authorization") == "" && cfg.BasicAuth != "" {
		encoded := base64.StdEncoding.EncodeToString([]byte(cfg.BasicAuth))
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

	for _, hdr := range []string{
		"Content-Type",
		"X-SlapRF-Page",
		"X-SlapRF-Mode",
		"X-SlapRF-Sim",
		"X-SlapRF-Armed",
		"X-SlapRF-Auth",
		"X-SlapRF-Self-Claim",
	} {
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

// LoadSupportModulesWithHires loads all EdgeTX support Lua modules and PNG bitmaps,
// overlaying 3x Retina PNG sprites from assetsDir/hires_img (or subFS/hires_img) when present.
func LoadSupportModulesWithHires(dir, assetsDir string, subFS fs.FS) map[string]string {
	return loadSupportModulesFromDirOrEmbed(dir, assetsDir, subFS)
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
