package tutorialspec_test

import (
	"bytes"
	"math"
	"os"
	"path/filepath"
	"testing"

	"slaprf/internal/tutorialspec"
)

func TestRepositoryTutorialDirectoriesAndSyncedCatalogs(t *testing.T) {
	repoRoot := filepath.Join("..", "..")
	tutorialsDir := filepath.Join(repoRoot, "tutorials")

	suite, err := tutorialspec.LoadSuite(tutorialsDir)
	if err != nil {
		t.Fatalf("LoadSuite(%s) failed: %v", tutorialsDir, err)
	}
	if len(suite.Videos) < 2 {
		t.Fatalf("expected at least 2 tutorial video directories, got %d", len(suite.Videos))
	}

	validCats := make(map[string]bool, len(suite.Categories))
	for _, c := range suite.Categories {
		if c.ID != "all" {
			validCats[c.ID] = true
		}
	}

	defaultBackdrop := filepath.Join(repoRoot, "assets", "youtube", "title-card-backdrop.png")
	for _, v := range suite.Videos {
		if !validCats[v.Category] {
			t.Fatalf("video %q uses unknown category %q", v.ID, v.Category)
		}
		assetsDir := filepath.Join(tutorialspec.VideoDir(tutorialsDir, v.ID), "assets")
		if info, sErr := os.Stat(assetsDir); sErr != nil || !info.IsDir() {
			t.Fatalf("expected per-video assets directory %s to exist: %v", assetsDir, sErr)
		}
		backdrop := tutorialspec.ResolveVideoAssetPath(tutorialsDir, v.ID, v.BackdropFile, defaultBackdrop)
		if _, bErr := os.Stat(backdrop); bErr != nil {
			t.Fatalf("video %q resolved backdrop %s missing: %v", v.ID, backdrop, bErr)
		}
		if len(v.Steps) == 0 {
			t.Fatalf("video %q defines zero steps", v.ID)
		}
		for si, st := range v.Steps {
			if len(st.Beats) == 0 {
				t.Fatalf("video %q step %d (%s) defines zero beats", v.ID, si+1, st.ID)
			}
			for bi, bt := range st.Beats {
				if bt.StageDirection == "" {
					t.Fatalf("video %q step %q beat %d is missing stageDirection", v.ID, st.ID, bi+1)
				}
				if bt.ActionTiming != "" && bt.ActionTiming != "with_narration" && bt.ActionTiming != "after_narration" {
					t.Fatalf("video %q step %q beat %d has invalid actionTiming %q", v.ID, st.ID, bi+1, bt.ActionTiming)
				}
			}
		}
	}

	wantPubBytes, err := tutorialspec.MarshalPrettyJSON(tutorialspec.BuildPublicCatalog(suite))
	if err != nil {
		t.Fatalf("MarshalPrettyJSON(PublicCatalog): %v", err)
	}

	for _, rel := range []string{
		filepath.Join("web", "src", "data", "tutorials.json"),
		filepath.Join("docs-site", "data", "tutorials.json"),
	} {
		full := filepath.Join(repoRoot, rel)
		gotBytes, rErr := os.ReadFile(full)
		if rErr != nil {
			t.Fatalf("read %s: %v", full, rErr)
		}
		if !bytes.Equal(gotBytes, wantPubBytes) {
			t.Fatalf("%s is out of sync with tutorials/ (run `go run ./cmd/build-tutorials -sync-only`)", rel)
		}
	}
}

func TestResolveVideoAssetPathAndSaveVideo(t *testing.T) {
	tmp := t.TempDir()
	got := tutorialspec.ResolveVideoAssetPath(tmp, "poe-setup", "assets/custom-backdrop.png", "/default/bg.png")
	want := filepath.Join(tmp, "poe-setup", "assets", "custom-backdrop.png")
	if got != want {
		t.Fatalf("expected %q, got %q", want, got)
	}
	if def := tutorialspec.ResolveVideoAssetPath(tmp, "poe-setup", "", "/default/bg.png"); def != "/default/bg.png" {
		t.Fatalf("expected fallback path, got %q", def)
	}

	err := tutorialspec.SaveVideo(tmp, tutorialspec.VideoSpec{
		ID:    "poe-setup",
		Title: "PoE Bridge & Split Gates",
	})
	if err != nil {
		t.Fatalf("SaveVideo: %v", err)
	}
	savedBytes, err := os.ReadFile(tutorialspec.VideoJSONPath(tmp, "poe-setup"))
	if err != nil {
		t.Fatalf("read saved video.json: %v", err)
	}
	if !bytes.Contains(savedBytes, []byte(`"PoE Bridge & Split Gates"`)) {
		t.Fatalf("expected unescaped '&' in saved JSON, got:\n%s", string(savedBytes))
	}
}

func TestPreSetupInterpolationAndPublicCatalogStripping(t *testing.T) {
	vars := map[string]any{
		"race": map[string]any{
			"raceState": map[string]any{
				"raceId": "race-sunday-1",
			},
			"pilots": []any{
				map[string]any{"slotIndex": float64(9), "callsign": "Valkyrie"},
			},
		},
	}

	gotPath, err := tutorialspec.InterpolatePreSetupString("/v1/race/sessions/{{race.raceState.raceId}}/pilots/{{race.pilots.0.slotIndex}}", vars)
	if err != nil {
		t.Fatalf("InterpolatePreSetupString failed: %v", err)
	}
	if gotPath != "/v1/race/sessions/race-sunday-1/pilots/9" {
		t.Fatalf("unexpected interpolated path: %q", gotPath)
	}

	gotBody, err := tutorialspec.InterpolatePreSetupValue(map[string]any{
		"slotIndex": "{{race.pilots.0.slotIndex}}",
		"label":     "Pilot {{race.pilots.0.callsign}}",
	}, vars)
	if err != nil {
		t.Fatalf("InterpolatePreSetupValue failed: %v", err)
	}
	bodyMap, _ := gotBody.(map[string]any)
	if bodyMap["slotIndex"] != float64(9) {
		t.Fatalf("expected typed float64(9) for exact placeholder, got %#v", bodyMap["slotIndex"])
	}
	if bodyMap["label"] != "Pilot Valkyrie" {
		t.Fatalf("expected interpolated string, got %#v", bodyMap["label"])
	}

	pub := tutorialspec.BuildPublicCatalog(&tutorialspec.Suite{
		Videos: []tutorialspec.VideoSpec{
			{
				ID:      "cta-demo",
				Title:   "Chase the Ace",
				Summary: "Run {live|L AY1 V} heats in under one {millisecond|M IH1 L IH0 S EH2 K AH0 N D}.",
				RadioOverlay: &tutorialspec.RadioOverlaySpec{
					Script:       "SlapRF_RaceDir.lua",
					UID:          "44F381E29B0D",
					Label:        "TX16S · Race Director",
					Corner:       "bottom-right",
					InitialState: "docked",
				},
				PreSetup: &tutorialspec.PreSetupSpec{
					StartHash: "#/races",
					APICalls: []tutorialspec.PreSetupAPICall{
						{Method: "POST", Path: "/v1/pilots", Body: map[string]any{"callsign": "Valkyrie"}},
					},
				},
				Steps: []tutorialspec.StepSpec{
					{
						ID:        "step-1",
						Narration: "Switch to {live|L AY1 V} detection.",
					},
				},
			},
		},
	})
	if pub.Videos[0].Summary != "Run live heats in under one millisecond." {
		t.Fatalf("expected stripped summary, got %q", pub.Videos[0].Summary)
	}
	if pub.Videos[0].Steps[0].Narration != "Switch to live detection." {
		t.Fatalf("expected stripped step narration, got %q", pub.Videos[0].Steps[0].Narration)
	}
	pubBytes, err := tutorialspec.MarshalPrettyJSON(pub)
	if err != nil {
		t.Fatalf("MarshalPrettyJSON(pub): %v", err)
	}
	if bytes.Contains(pubBytes, []byte("preSetup")) || bytes.Contains(pubBytes, []byte("Valkyrie")) || bytes.Contains(pubBytes, []byte("radioOverlay")) || bytes.Contains(pubBytes, []byte("SlapRF_RaceDir.lua")) {
		t.Fatalf("expected preSetup and radioOverlay to be stripped from PublicCatalog, got:\n%s", string(pubBytes))
	}
}

func TestBuildTimelineSegmentsAndSpeedrunMapping(t *testing.T) {
	// 100s raw video:
	// - [0, 20]: normal (20s)
	// - [20, 60]: 40s raw speedrun at 5x -> 8s edited (minEdit=6.5s fits inside 8s!)
	// - [60, 70]: normal (10s) -> edited [28, 38]
	// - [70, 85]: 15s raw speedrun requested 5x (=3s), clamped by minEdit=6s -> effMult=2.5x -> 6s edited [38, 44]
	// - [85, 100]: normal (15s) -> edited [44, 59]
	segs, totalEdit := tutorialspec.BuildTimelineSegments(100.0, []tutorialspec.SpeedrunSpan{
		{RawStartSec: 20, RawEndSec: 60, RequestedMult: 5.0, MinEditDurSec: 6.5},
		{RawStartSec: 70, RawEndSec: 85, RequestedMult: 5.0, MinEditDurSec: 6.0},
	})
	if len(segs) != 5 {
		t.Fatalf("expected 5 segments, got %d: %+v", len(segs), segs)
	}
	if math.Abs(totalEdit-59.0) > 1e-6 {
		t.Fatalf("expected totalEdit=59.0s, got %.6f", totalEdit)
	}
	if got := tutorialspec.MapRawToEditSec(segs, 12.5); math.Abs(got-12.5) > 1e-6 {
		t.Fatalf("expected 12.5 -> 12.5, got %.6f", got)
	}
	if got := tutorialspec.MapRawToEditSec(segs, 20.0); math.Abs(got-20.0) > 1e-6 {
		t.Fatalf("expected 20.0 -> 20.0, got %.6f", got)
	}
	if got := tutorialspec.MapRawToEditSec(segs, 40.0); math.Abs(got-24.0) > 1e-6 {
		t.Fatalf("expected midpoint 40.0 -> 24.0, got %.6f", got)
	}
	if got := tutorialspec.MapRawToEditSec(segs, 65.0); math.Abs(got-33.0) > 1e-6 {
		t.Fatalf("expected post-speedrun 65.0 -> 33.0, got %.6f", got)
	}
	if got := tutorialspec.MapRawToEditSec(segs, 90.0); math.Abs(got-49.0) > 1e-6 {
		t.Fatalf("expected post-second-speedrun 90.0 -> 49.0, got %.6f", got)
	}
}
