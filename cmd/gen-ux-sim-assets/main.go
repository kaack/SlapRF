//go:build demo_gen

// Command gen-ux-sim-assets pre-generates SlapRF's embedded UX verification simulator dataset
// (`ux_sim_state.json.gz` + `ux-prac-1.rfbin.gz`) with full multi-lap heats, RSSI traces,
// Confirmed & Review heats, and Practice sessions directed by OneEye.
package main

import (
	"flag"
	"log"

	"slaprf/internal/tracker"
)

func main() {
	outDir := flag.String("out", "internal/tracker/ux_sim_assets", "Output directory for pre-generated UX simulator assets")
	flag.Parse()

	if err := tracker.GenerateUXSimAssets(*outDir); err != nil {
		log.Fatalf("[gen-ux-sim-assets] failed: %v", err)
	}
	log.Printf("[gen-ux-sim-assets] wrote pre-generated UX simulator assets to %s", *outDir)
}
