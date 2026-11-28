package tutorialspec_test

import (
	"bytes"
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
