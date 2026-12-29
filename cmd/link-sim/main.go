// Command link-sim launches the standalone SlapRF Link Sim workbench (EdgeTX radios,
// Android phones, iPhones, and tablets) on http://127.0.0.1:8095.
package main

import (
	"flag"
	"log"
	"net/http"
	"time"

	"slaprf/internal/edgetxsim"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:8095", "HTTP listen address for SlapRF Link Sim")
	target := flag.String("target", "http://127.0.0.1:8090", "Upstream SlapRF server base URL providing /v1/radio/frame")
	scriptsDir := flag.String("scripts", "./tools/edgetx", "Directory containing EdgeTX .lua tool scripts for live disk hot-reload")
	basicAuth := flag.String("auth", "", "Optional username:password Basic Auth forwarded to -target")
	assetsDir := flag.String("assets", "./cmd/edgetx-sim/assets", "Assets directory for SlapRF Link Sim UI")
	webStylesDir := flag.String("web-styles", "./web/styles", "SlapRF web/styles directory for shared design system CSS and Mobile Link")
	backpackWebDir := flag.String("backpack-web", "./firmware/slaprf_radio_link_backpack/web", "Directory containing SlapRF backpack web portal files")
	flag.Parse()

	cfg := edgetxsim.Config{
		TargetURL:      *target,
		ScriptsDir:     *scriptsDir,
		BasicAuth:      *basicAuth,
		AssetsDir:      *assetsDir,
		WebStylesDir:   *webStylesDir,
		BackpackWebDir: *backpackWebDir,
	}

	handler, err := edgetxsim.NewHandler(cfg)
	if err != nil {
		log.Fatalf("[link-sim] init handler: %v", err)
	}

	log.Printf("[link-sim] SlapRF Link Sim listening on http://%s (proxying /v1/* -> %s, scripts -> %s)", *addr, cfg.TargetURL, cfg.ScriptsDir)
	srv := &http.Server{
		Addr:              *addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("[link-sim] listen %s: %v", *addr, err)
	}
}
