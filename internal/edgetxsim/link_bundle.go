package edgetxsim

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"slaprf/internal/i18ncatalog"
)

// BuildScriptsBundleJSON packages `tools/edgetx/*.lua`, `tools/edgetx/SlapRF/*.lua`, and high-DPI
// `hires_img/*.png` bitmaps into the exact JSON payload expected by `/api/scripts` and `/link/scripts.json`.
func BuildScriptsBundleJSON(scriptsDir, assetsDir string) ([]byte, error) {
	scripts, err := loadScriptsFromDirOrEmbed(scriptsDir)
	if err != nil {
		return nil, err
	}
	payload := map[string]any{
		"scripts": scripts,
		"modules": loadSupportModulesFromDirOrEmbed(scriptsDir, assetsDir, nil),
	}
	return json.Marshal(payload)
}

// BuildStaticLinkSite compiles and copies the standalone browser-demo EdgeTX simulator into
// `<outLinkDir>` (e.g. `_site/link` -> `https://slaprf.app/link/`).
func BuildStaticLinkSite(repoRoot, outLinkDir string) error {
	assetsDir := filepath.Join(repoRoot, "cmd", "edgetx-sim", "assets")
	scriptsDir := filepath.Join(repoRoot, "tools", "edgetx")

	if err := os.MkdirAll(outLinkDir, 0o755); err != nil {
		return fmt.Errorf("mkdir %s: %w", outLinkDir, err)
	}

	// 1. Copy index.html & static handset SVGs
	if err := copyLinkFile(filepath.Join(assetsDir, "index.html"), filepath.Join(outLinkDir, "index.html")); err != nil {
		return err
	}
	if entries, err := os.ReadDir(assetsDir); err == nil {
		for _, e := range entries {
			if !e.IsDir() && strings.HasSuffix(strings.ToLower(e.Name()), ".svg") {
				if err := copyLinkFile(filepath.Join(assetsDir, e.Name()), filepath.Join(outLinkDir, e.Name())); err != nil {
					return err
				}
			}
		}
	}

	// 2. Copy vendor/fengari/fengari-web.js
	fengariSrc := filepath.Join(assetsDir, "vendor", "fengari", "fengari-web.js")
	fengariDst := filepath.Join(outLinkDir, "vendor", "fengari", "fengari-web.js")
	if err := os.MkdirAll(filepath.Dir(fengariDst), 0o755); err != nil {
		return err
	}
	if err := copyLinkFile(fengariSrc, fengariDst); err != nil {
		return err
	}

	// 3. Bundle cmd/edgetx-sim/assets/src/sim.ts -> <outLinkDir>/sim.js
	simJS, err := BundleSimTypeScriptFromDisk(assetsDir)
	if err != nil {
		return fmt.Errorf("bundle /link/sim.js: %w", err)
	}
	if err := os.WriteFile(filepath.Join(outLinkDir, "sim.js"), simJS, 0o644); err != nil {
		return fmt.Errorf("write %s/sim.js: %w", outLinkDir, err)
	}

	// 3b. Stamp public SlapRF Link social/OpenGraph metadata (for https://slaprf.link -> https://slaprf.app/link/)
	// and content-hashed sim.js cache-busting query string into <outLinkDir>/index.html.
	simHash := sha256.Sum256(simJS)
	simRev := hex.EncodeToString(simHash[:])[:12]
	indexDst := filepath.Join(outLinkDir, "index.html")
	if rawHTML, err := os.ReadFile(indexDst); err == nil {
		const linkMetaBlock = `<title>SlapRF Link · EdgeTX Radio Simulator</title>
  <meta name="description" content="Interactive EdgeTX Lua radio simulator for SlapRF Link — test Race Director heat control, VTX channel sync, and pilot stats live on RadioMaster TX16S and Boxer." />
  <meta property="og:title" content="SlapRF Link · EdgeTX Radio Simulator" />
  <meta property="og:description" content="Interactive EdgeTX Lua radio simulator for SlapRF Link — test Race Director heat control, VTX channel sync, and pilot stats live on RadioMaster TX16S and Boxer." />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="https://slaprf.link/" />`
		rewritten := strings.Replace(
			string(rawHTML),
			`<title>SlapRF · EdgeTX Radio Studio</title>`,
			linkMetaBlock,
			1,
		)
		rewritten = strings.Replace(
			rewritten,
			`<script src="./sim.js"></script>`,
			fmt.Sprintf(`<script src="./sim.js?v=%s"></script>`, simRev),
			1,
		)
		if err := os.WriteFile(indexDst, []byte(rewritten), 0o644); err != nil {
			return fmt.Errorf("rewrite %s: %w", indexDst, err)
		}
	}

	// 4. Emit static scripts.json (Lua 5.2 scripts + support modules + 3x hires bitmaps)
	scriptsJSON, err := BuildScriptsBundleJSON(scriptsDir, assetsDir)
	if err != nil {
		return fmt.Errorf("build /link/scripts.json: %w", err)
	}
	if err := os.WriteFile(filepath.Join(outLinkDir, "scripts.json"), scriptsJSON, 0o644); err != nil {
		return fmt.Errorf("write %s/scripts.json: %w", outLinkDir, err)
	}

	// 5. Copy optional EdgeTX audio callout .wav files -> <outLinkDir>/snd/*.wav
	sndDir := filepath.Join(scriptsDir, "SlapRF", "snd")
	if sndEntries, err := os.ReadDir(sndDir); err == nil {
		outSndDir := filepath.Join(outLinkDir, "snd")
		for _, e := range sndEntries {
			if e.IsDir() || !strings.HasSuffix(strings.ToLower(e.Name()), ".wav") {
				continue
			}
			if err := os.MkdirAll(outSndDir, 0o755); err != nil {
				return err
			}
			if err := copyLinkFile(filepath.Join(sndDir, e.Name()), filepath.Join(outSndDir, e.Name())); err != nil {
				return err
			}
		}
	}

	// 6. Emit compiled YAML locale bundles -> <outLinkDir>/i18n/<lang>.json so /link/ is 100% self-contained.
	webI18nDir := filepath.Join(repoRoot, "web", "i18n")
	if st, err := os.Stat(webI18nDir); err == nil && st.IsDir() {
		if _, err := i18ncatalog.EmitCompiledPayloads(webI18nDir, filepath.Join(outLinkDir, "i18n")); err != nil {
			return fmt.Errorf("emit /link/i18n catalogs: %w", err)
		}
	}

	return nil
}

// RegisterDevLinkRoutes mounts `/link` and `/link/*` onto `cmd/devserver` with live on-the-fly
// esbuild compilation of `sim.ts` and disk hot-reload of `tools/edgetx/*.lua`.
func RegisterDevLinkRoutes(mux *http.ServeMux, repoRoot string) {
	assetsDir := filepath.Join(repoRoot, "cmd", "edgetx-sim", "assets")
	scriptsDir := filepath.Join(repoRoot, "tools", "edgetx")

	mux.HandleFunc("/link", func(w http.ResponseWriter, r *http.Request) {
		target := "/link/"
		if r.URL.RawQuery != "" {
			target += "?" + r.URL.RawQuery
		}
		http.Redirect(w, r, target, http.StatusFound)
	})

	mux.HandleFunc("/link/sim.js", MakeSimJSHandler(assetsDir, nil))

	mux.HandleFunc("/link/scripts.json", func(w http.ResponseWriter, _ *http.Request) {
		raw, err := BuildScriptsBundleJSON(scriptsDir, assetsDir)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]any{"error": err.Error()})
			return
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(raw)
	})

	mux.HandleFunc("/link/snd/", func(w http.ResponseWriter, r *http.Request) {
		name := filepath.Base(strings.TrimPrefix(r.URL.Path, "/link/snd/"))
		if !strings.HasSuffix(strings.ToLower(name), ".wav") || strings.Contains(name, "..") {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "audio/wav")
		w.Header().Set("Cache-Control", "no-store")
		http.ServeFile(w, r, filepath.Join(scriptsDir, "SlapRF", "snd", name))
	})

	mux.Handle("/link/i18n/", http.StripPrefix("/link", i18ncatalog.ServeHTTPHandler(filepath.Join(repoRoot, "web", "i18n"))))

	staticFS := http.StripPrefix("/link/", http.FileServer(http.Dir(assetsDir)))
	mux.HandleFunc("/link/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		staticFS.ServeHTTP(w, r)
	})
}

func copyLinkFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return fmt.Errorf("open %s: %w", src, err)
	}
	defer in.Close()

	out, err := os.Create(dst)
	if err != nil {
		return fmt.Errorf("create %s: %w", dst, err)
	}
	defer out.Close()

	if _, err := io.Copy(out, in); err != nil {
		return fmt.Errorf("copy %s -> %s: %w", src, dst, err)
	}
	return nil
}
