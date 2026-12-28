//go:generate go run -tags=demo_gen ../../cmd/gen-demo-assets -out ./demo_assets

package tracker

import (
	"bytes"
	"compress/gzip"
	"embed"
	"encoding/json"
	"io"
	"sync"

	"slaprf/internal/domain"
	"slaprf/internal/elrsosd"
	"slaprf/internal/tracestore"
)

// ShowcaseDemoPilotPhrases defines the pre-populated ExpressLRS binding phrases for 8 of the 10
// showcase demo pilots (leaving Kyosanym and FreeLove unpaired so users can also test pairing
// an unpaired pilot on a fresh or wiped radio).
var ShowcaseDemoPilotPhrases = map[string]string{
	"FAERRY":   "faerryfpv",
	"MeWo":     "mewofpv",
	"Din":      "dinfpv",
	"BigRamon": "bigramonfpv",
	"Red5":     "red5fpv",
	"SwampDog": "swampdogfpv",
	"Morbid":   "morbidfpv",
	"OneEye":   "oneeyefpv",
}

//go:embed all:demo_assets
var embeddedDemoAssetsFS embed.FS

var (
	demoShowcaseOnce   sync.Once
	demoShowcaseJSON   []byte
	demoShowcaseTraces map[string][]byte
)

func gunzipEmbeddedAsset(relPath string) []byte {
	compressed, err := embeddedDemoAssetsFS.ReadFile(relPath)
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

func ensureEmbeddedDemoAssetsLoaded() {
	demoShowcaseOnce.Do(func() {
		demoShowcaseJSON = gunzipEmbeddedAsset("demo_assets/showcase_state.json.gz")
		demoShowcaseTraces = make(map[string][]byte, 3)
		for _, sid := range []string{"session-1", "session-2", "session-3"} {
			if raw := gunzipEmbeddedAsset("demo_assets/" + sid + ".rfbin.gz"); len(raw) > 0 {
				demoShowcaseTraces[sid] = raw
			}
		}
	})
}

func showcaseDemoEngineState() PersistedEngineState {
	ensureEmbeddedDemoAssetsLoaded()
	var st PersistedEngineState
	if len(demoShowcaseJSON) > 0 {
		_ = json.Unmarshal(demoShowcaseJSON, &st)
	}
	return st
}

func isShowcaseDemoPracticeSession(sess domain.PracticeSession) bool {
	switch sess.SessionID {
	case "session-1":
		return sess.CreatedAt == "2026-11-15T18:10:00Z"
	case "session-2":
		return sess.CreatedAt == "2026-11-15T17:15:00Z"
	case "session-3":
		return sess.CreatedAt == "2026-11-15T16:20:00Z"
	default:
		return false
	}
}

// hydrateShowcaseDemoPilotELRSLocked backfills pre-populated demo ExpressLRS UIDs and the OneEye
// default director role onto legacy cached browser `sim.state` snapshots that predate demo ELRS seeding.
// When >= 3 pilots already have ELRS UIDs configured, it leaves the roster untouched so intentional
// `Wipe radio` unpairings persist across reloads.
func (e *Engine) hydrateShowcaseDemoPilotELRSLocked() {
	configured := 0
	usedUIDs := make(map[string]bool, len(e.pilots))
	oneEyeSlot := 0
	for _, p := range e.pilots {
		if p.Callsign == "OneEye" {
			oneEyeSlot = p.SlotIndex
		}
		if p.ELRSRadioUID != "" || p.ELRSGogglesUID != "" {
			configured++
			if p.ELRSRadioUID != "" {
				usedUIDs[p.ELRSRadioUID] = true
			}
			if p.ELRSGogglesUID != "" {
				usedUIDs[p.ELRSGogglesUID] = true
			}
		}
	}
	if configured >= 3 {
		return
	}
	for i := range e.pilots {
		phrase, ok := ShowcaseDemoPilotPhrases[e.pilots[i].Callsign]
		if !ok || e.pilots[i].ELRSRadioUID != "" || e.pilots[i].ELRSGogglesUID != "" {
			continue
		}
		uid := elrsosd.DeriveUIDHex(phrase)
		if usedUIDs[uid] {
			continue
		}
		usedUIDs[uid] = true
		e.pilots[i].ELRSRadioUID = uid
		e.pilots[i].ELRSGogglesUID = uid
	}
	if e.practiceSnap.Saved {
		e.practiceSnap.Pilots = append([]domain.PilotSlot(nil), e.pilots...)
	}
	if oneEyeSlot > 0 {
		if e.raceState.RaceID != "" && e.raceState.DirectorSlotIndex == 0 && e.raceState.DirectorRadioUID == "" {
			e.raceState.DirectorSlotIndex = oneEyeSlot
			e.raceState.DirectorCallsign = "OneEye"
		}
		for i := range e.eventState.Races {
			if e.eventState.Races[i].DirectorSlotIndex == 0 && e.eventState.Races[i].DirectorRadioUID == "" {
				e.eventState.Races[i].DirectorSlotIndex = oneEyeSlot
				e.eventState.Races[i].DirectorCallsign = "OneEye"
			}
		}
		for i := range e.practiceState.Sessions {
			if e.practiceState.Sessions[i].DirectorSlotIndex == 0 && e.practiceState.Sessions[i].DirectorRadioUID == "" {
				e.practiceState.Sessions[i].DirectorSlotIndex = oneEyeSlot
				e.practiceState.Sessions[i].DirectorCallsign = "OneEye"
			}
		}
	}
}

// hydrateShowcasePracticeTracesLocked copies pre-generated `.rfbin` demo traces directly from
// `embeddedDemoAssetsFS` into `e.traceStore` (with zero runtime waveform generation).
func (e *Engine) hydrateShowcasePracticeTracesLocked(_ uint64) {
	if len(e.practiceState.Sessions) == 0 {
		return
	}
	hasDemo := false
	for i := range e.practiceState.Sessions {
		if isShowcaseDemoPracticeSession(e.practiceState.Sessions[i]) {
			hasDemo = true
			break
		}
	}
	if !hasDemo {
		return
	}
	e.hydrateShowcaseDemoPilotELRSLocked()
	ensureEmbeddedDemoAssetsLoaded()
	ts := e.ensureTraceStoreLocked()

	for i := range e.practiceState.Sessions {
		sess := &e.practiceState.Sessions[i]
		if !isShowcaseDemoPracticeSession(*sess) {
			continue
		}
		prebaked := demoShowcaseTraces[sess.SessionID]
		if len(prebaked) == 0 {
			continue
		}

		// Fast path: if raw `.rfbin` bytes are not yet present in `ts` (e.g. fresh RestoreDemoData
		// or WASM IndexedDB page reload into MemoryStore), write the pre-baked `.rfbin` bytes directly!
		existingRaw, _ := ts.ReadRawBytes(sess.SessionID)
		if len(existingRaw) == 0 {
			if sum, err := ts.WriteRawBytes(sess.SessionID, prebaked); err == nil {
				sess.TraceSampleCount = sum.SampleCount
				sess.TraceDurationSec = sum.DurationSec
			}
			continue
		}

		// Healing path for legacy workspaces that already ran live frames after `166s` before
		// pre-baked demo traces existed: prepend pre-baked samples ahead of `existing[0].TimestampUs`.
		firstCrossUs := uint64(0)
		for _, c := range sess.Crossings {
			if c.TimestampUs > 0 && (firstCrossUs == 0 || c.TimestampUs < firstCrossUs) {
				firstCrossUs = c.TimestampUs
			}
		}
		existing, _ := ts.ReadSession(sess.SessionID)
		if len(existing) > 0 && firstCrossUs > 0 && existing[0].TimestampUs > firstCrossUs {
			demoSamples, decErr := tracestore.DecodeSamples(prebaked)
			if decErr == nil && len(demoSamples) > 0 {
				cutoffUs := existing[0].TimestampUs
				_ = ts.DeleteSession(sess.SessionID)
				for _, ds := range demoSamples {
					if ds.TimestampUs < cutoffUs {
						ts.Append(sess.SessionID, ds)
					}
				}
				for _, ex := range existing {
					ts.Append(sess.SessionID, ex)
				}
				sum := ts.SealSession(sess.SessionID)
				sess.TraceSampleCount = sum.SampleCount
				sess.TraceDurationSec = sum.DurationSec
			}
		}
	}
}
