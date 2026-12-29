// Command devserver is a DEV-ONLY local web server for working on the SlapRF browser app.
// It is never shipped: the product is the static site at https://slaprf.app (built by
// cmd/build-web), where all timing logic runs in the browser (WASM engine + WebSerial Hub).
//
// It serves ./web with no caching and builds the generated assets on the fly:
//
//	/dist/app.js        TypeScript bundle of web/src (pure-Go esbuild, rebuilt on every request)
//	/wasm/wasm_exec.js  Go's JS runtime shim from the local toolchain
//	/wasm/slaprf.wasm   ./cmd/slaprf-wasm, rebuilt when Go sources change
//
// Usage: go run ./cmd/devserver [-addr 127.0.0.1:8090] [-web ./web] [-open]
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"slaprf/internal/applog"
	"slaprf/internal/devbundle"
	"slaprf/internal/edgetxsim"
	"slaprf/internal/i18ncatalog"
	"slaprf/internal/portable"
)

func main() {
	var pureBrowser bool
	addr := flag.String("addr", "127.0.0.1:8090", "listen address")
	webDir := flag.String("web", "./web", "path to the web/ directory")
	dbFlag := flag.String("db", "", "optional path to persistent bbolt database file (default: isolated temp DB)")
	openBrowser := flag.Bool("open", false, "open the app in the default browser")
	logFlag := flag.String("log", "", "path to rolling diagnostic log file (default: slaprf.log in repo root)")
	logLevelFlag := flag.String("log-level", "", "diagnostic log level: trace, debug, info, warn, error (default: info)")
	portableMode := flag.Bool("portable", true, "enable SlapRF Portable /v1/* bridges (set -portable=false or -browser to mimic static GitHub Pages)")
	mobileBYOK := flag.Bool("mobile-byok", false, "enable mobile Bring-Your-Own-API-Key AI assistant mode on desktop devserver")
	flag.BoolVar(&pureBrowser, "browser", false, "start in Pure Browser Mode (disables Go /v1/* backend to mimic https://slaprf.app)")
	flag.BoolVar(&pureBrowser, "pure-browser", false, "alias for -browser")
	flag.BoolVar(&pureBrowser, "browser-only", false, "alias for -browser")
	flag.Parse()
	if pureBrowser {
		*portableMode = false
	}

	absWeb, err := filepath.Abs(*webDir)
	if err != nil {
		log.Fatalf("bad -web: %v", err)
	}
	repoRoot := filepath.Dir(absWeb)

	mux := http.NewServeMux()
	if *portableMode {
		logPath := applog.ResolveDefaultLogPath(filepath.Join(repoRoot, "slaprf.db"), *logFlag)
		appLogger := applog.New(applog.Options{
			FilePath: logPath,
			Console:  os.Stdout,
		})
		defer appLogger.Close()
		pSrv := portable.NewServer(portable.Config{
			Version:          "dev",
			DBPath:           strings.TrimSpace(*dbFlag),
			TeacherDir:       filepath.Join(repoRoot, ".cache", "teacher_models"),
			FirmwareCacheDir: filepath.Join(repoRoot, ".cache", "firmware"),
			LogPath:          logPath,
			LogLevel:         *logLevelFlag,
			AppLog:           appLogger,
			Log:              appLogger.StdLogger(),
			EnableMobileBYOK: *mobileBYOK,
		})
		pSrv.RegisterAPIRoutes(mux)
		mux.HandleFunc("/firmware/", pSrv.ServeFirmwareAsset)
		if mcpSrv := pSrv.MCPServer(); mcpSrv != nil {
			mux.Handle("/mcp", mcpSrv)
			mux.Handle("/mcp/", mcpSrv)
		}
	}
	mux.HandleFunc("/dist/app.js", func(w http.ResponseWriter, _ *http.Request) {
		js, err := devbundle.BundleTypeScript(absWeb)
		if err != nil {
			log.Printf("[devserver] TypeScript bundle error: %v", err)
			w.Header().Set("Content-Type", "application/javascript")
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = fmt.Fprintf(w, "console.error(%q);", err.Error())
			return
		}
		serveBytes(w, "application/javascript; charset=utf-8", js)
	})
	mux.HandleFunc("/wasm/wasm_exec.js", func(w http.ResponseWriter, _ *http.Request) {
		b, err := devbundle.WasmExecJS()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		serveBytes(w, "application/javascript; charset=utf-8", b)
	})
	mux.HandleFunc("/wasm/slaprf.wasm", func(w http.ResponseWriter, _ *http.Request) {
		b, err := devbundle.SlaprfWasm(repoRoot)
		if err != nil {
			log.Printf("[devserver] %v", err)
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		serveBytes(w, "application/wasm", b)
	})
	edgetxsim.RegisterDevLinkRoutes(mux, repoRoot)
	mux.HandleFunc("/fly", func(w http.ResponseWriter, r *http.Request) {
		target := "/fly/"
		if r.URL.RawQuery != "" {
			target += "?" + r.URL.RawQuery
		}
		http.Redirect(w, r, target, http.StatusFound)
	})
	mux.HandleFunc("/fly/fly.js", func(w http.ResponseWriter, _ *http.Request) {
		js, err := devbundle.BundleFlyTypeScript(absWeb)
		if err != nil {
			log.Printf("[devserver] Fly TypeScript bundle error: %v", err)
			w.Header().Set("Content-Type", "application/javascript")
			w.WriteHeader(http.StatusInternalServerError)
			_, _ = fmt.Fprintf(w, "console.error(%q);", err.Error())
			return
		}
		serveBytes(w, "application/javascript; charset=utf-8", js)
	})
	mux.Handle("/i18n/", i18ncatalog.ServeHTTPHandler(filepath.Join(absWeb, "i18n")))
	files := http.FileServer(http.Dir(absWeb))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		files.ServeHTTP(w, r)
	})

	url := "http://" + *addr
	if strings.HasPrefix(*addr, ":") || strings.HasPrefix(*addr, "0.0.0.0:") {
		url = "http://localhost:" + (*addr)[strings.LastIndex(*addr, ":")+1:]
	}
	if *portableMode {
		stopBeacon := portable.StartLANDiscoveryBeacon(context.Background(), *addr, log.Default())
		defer stopBeacon()
	}
	log.Printf("[devserver] DEV ONLY - serving %s at %s", absWeb, url)
	if *openBrowser {
		launchBrowser(url)
	}
	log.Fatal(http.ListenAndServe(*addr, mux))
}

func serveBytes(w http.ResponseWriter, contentType string, b []byte) {
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Length", fmt.Sprintf("%d", len(b)))
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(b)
}

func launchBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	_ = cmd.Start()
}
