//go:generate go run -tags=demo_gen ../../cmd/gen-ux-sim-assets -out ./ux_sim_assets

package tracker

import (
	"bytes"
	"compress/gzip"
	"embed"
	"encoding/json"
	"io"
	"sync"

	"slaprf/internal/tracestore"
)

//go:embed all:ux_sim_assets
var embeddedUXSimAssetsFS embed.FS

var (
	uxSimOnce   sync.Once
	uxSimJSON   []byte
	uxSimTraces map[string][]byte
)

func gunzipUXSimAsset(relPath string) []byte {
	compressed, err := embeddedUXSimAssetsFS.ReadFile(relPath)
	if err != nil || len(compressed) == 0 {
		return nil
	}
	gr, err := gzip.NewReader(bytes.NewReader(compressed))
	if err != nil {
		return nil
	}
	defer gr.Close()
	raw, err := io.ReadAll(gr)
	if err != nil {
		return nil
	}
	return raw
}

func ensureEmbeddedUXSimAssetsLoaded() {
	uxSimOnce.Do(func() {
		uxSimJSON = gunzipUXSimAsset("ux_sim_assets/ux_sim_state.json.gz")
		uxSimTraces = make(map[string][]byte, 1)
		if raw := gunzipUXSimAsset("ux_sim_assets/ux-prac-1.rfbin.gz"); len(raw) > 0 {
			uxSimTraces["ux-prac-1"] = raw
		}
	})
}

func uxSimEngineState() PersistedEngineState {
	ensureEmbeddedUXSimAssetsLoaded()
	var st PersistedEngineState
	if len(uxSimJSON) > 0 {
		_ = json.Unmarshal(uxSimJSON, &st)
	}
	return st
}

// SeedUXSimDataset restores the pre-generated UX verification simulator dataset
// (races, Confirmed & Review heats with full RSSI traces, and Practice session with `.rfbin` trace).
func (e *Engine) SeedUXSimDataset() {
	st := uxSimEngineState()
	e.RestoreState(st, true)

	e.mu.Lock()
	ensureEmbeddedUXSimAssetsLoaded()
	ts := e.ensureTraceStoreLocked()
	for sid, raw := range uxSimTraces {
		if len(raw) > 0 {
			if sum, err := ts.WriteRawBytes(sid, raw); err == nil {
				for i := range e.practiceState.Sessions {
					if e.practiceState.Sessions[i].SessionID == sid {
						e.practiceState.Sessions[i].TraceSampleCount = sum.SampleCount
						e.practiceState.Sessions[i].TraceDurationSec = sum.DurationSec
					}
				}
			}
		}
	}
	e.mu.Unlock()
	_ = tracestore.Sample{} // ensure package stays referenced cleanly
}
