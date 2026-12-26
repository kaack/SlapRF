// Command edgetx-sim launches a standalone EdgeTX Lua 5.2 development workbench and
// demo-recording studio in its own isolated server and browser tab (default http://127.0.0.1:8095).
package main

import (
	"embed"
	"flag"
	"io/fs"
	"log"
	"net/http"
	"time"

	"slaprf/internal/edgetxsim"
)

//go:embed assets
var embeddedAssets embed.FS

func main() {
	addr := flag.String("addr", "127.0.0.1:8095", "HTTP listen address for EdgeTX Lua Simulator Studio")
	target := flag.String("target", "http://127.0.0.1:8090", "Upstream SlapRF server base URL providing /v1/radio/frame")
	scriptsDir := flag.String("scripts", "./tools/edgetx", "Directory containing EdgeTX .lua tool scripts for live disk hot-reload")
	basicAuth := flag.String("auth", "", "Optional username:password Basic Auth forwarded to -target")
	assetsDir := flag.String("assets", "./cmd/edgetx-sim/assets", "Optional local assets directory for live UI reload (falls back to embedded assets)")
	webStylesDir := flag.String("web-styles", "./web/styles", "Optional SlapRF web/styles directory for shared design system CSS")
	backpackWebDir := flag.String("backpack-web", "./firmware/slaprf_radio_link_backpack/web", "Directory containing SlapRF backpack web portal files")
	flag.Parse()

	subFS, err := fs.Sub(embeddedAssets, "assets")
	if err != nil {
		log.Fatalf("[edgetx-sim] embed sub assets: %v", err)
	}

	cfg := edgetxsim.Config{
		TargetURL:      *target,
		ScriptsDir:     *scriptsDir,
		BasicAuth:      *basicAuth,
		AssetsDir:      *assetsDir,
		AssetsFS:       subFS,
		WebStylesDir:   *webStylesDir,
		BackpackWebDir: *backpackWebDir,
	}

	handler, err := edgetxsim.NewHandler(cfg)
	if err != nil {
		log.Fatalf("[edgetx-sim] init handler: %v", err)
	}

	log.Printf("[edgetx-sim] EdgeTX Lua 5.2 Studio listening on http://%s (proxying /v1/* -> %s, scripts -> %s)", *addr, cfg.TargetURL, cfg.ScriptsDir)
	srv := &http.Server{
		Addr:              *addr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("[edgetx-sim] listen %s: %v", *addr, err)
	}
}
