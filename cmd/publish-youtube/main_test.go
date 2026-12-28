package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"slaprf/internal/tutorialspec"
)

func TestPublishAndReplaceUnlistsOldVideo(t *testing.T) {
	tmp := t.TempDir()
	tutDir := filepath.Join(tmp, "tutorials")
	mediaDir := filepath.Join(tmp, "_tutorials")
	webOut := filepath.Join(tmp, "web_tutorials.json")
	docsOut := filepath.Join(tmp, "docs_tutorials.json")
	if err := os.MkdirAll(filepath.Join(tutDir, "open-qualifier", "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(mediaDir, 0o755); err != nil {
		t.Fatal(err)
	}

	cat := tutorialspec.CatalogIndex{
		Channel: tutorialspec.ChannelInfo{
			Name:   "SlapRF",
			Handle: "@SlapRF",
			URL:    "https://www.youtube.com/@SlapRF",
		},
		Categories: []tutorialspec.CategoryItem{{ID: "qualifying", Label: "Qualifying"}},
		VideoIDs:   []string{"open-qualifier"},
	}
	catBytes, _ := tutorialspec.MarshalPrettyJSON(cat)
	if err := os.WriteFile(filepath.Join(tutDir, "catalog.json"), catBytes, 0o644); err != nil {
		t.Fatal(err)
	}

	vid := tutorialspec.VideoSpec{
		ID:            "open-qualifier",
		Title:         "Running an Open Qualifier",
		Category:      "qualifying",
		CategoryLabel: "Qualifying",
		TryHash:       "#/races",
		Summary:       "Run {live|lyve} qualifying heats.",
		OutputFile:    "open-qualifier-tutorial.mp4",
		ThumbnailFile: "open-qualifier-thumbnail.png",
		DurationSec:   302,
		DurationLabel: "5:02",
		Steps: []tutorialspec.StepSpec{
			{ID: "s1", StartSec: 14, Badge: "STEP 1 · SETUP & RSSI", Caption: "Create race"},
		},
	}
	if err := tutorialspec.SaveVideo(tutDir, vid); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(mediaDir, "open-qualifier-tutorial.mp4"), []byte("fake-mp4"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(mediaDir, "open-qualifier-thumbnail.png"), []byte("fake-png"), 0o644); err != nil {
		t.Fatal(err)
	}

	desc := BuildYouTubeDescription(vid)
	if !strings.Contains(desc, "0:00 Overview\n0:14 Setup & RSSI: Create race") {
		t.Fatalf("unexpected chapter formatting:\n%s", desc)
	}
	for _, wantLink := range []string{
		"Documentation: https://slaprf.app/docs/",
		"GitHub Project: https://github.com/kaack/SlapRF",
		"Discord Community: https://discord.gg/zNrV3auRss",
	} {
		if !strings.Contains(desc, wantLink) {
			t.Fatalf("expected %q in description:\n%s", wantLink, desc)
		}
	}
	if strings.Contains(desc, "{live|lyve}") {
		t.Fatalf("expected pronunciation hints stripped in description:\n%s", desc)
	}

	linkVid := vid
	linkVid.ID = "slaprf-link-practice-pilot"
	linkVid.Category = "slaprf-link"
	linkDesc := BuildYouTubeDescription(linkVid)
	if !strings.Contains(linkDesc, "Try the SlapRF Link Radio Simulator: https://slaprf.link") {
		t.Fatalf("expected slaprf.link simulator link in slaprf-link description:\n%s", linkDesc)
	}

	var (
		mu              sync.Mutex
		uploadSeq       int
		unlistedIDs     []string
		deletedItemIDs  []string
		playlistRecords []playlistItemInfo
		thumbsSet       []string
	)

	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()

		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/youtube/v3/channels":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"items": []any{map[string]any{
					"id":      "UC_SLAPRF",
					"snippet": map[string]any{"title": "SlapRF", "customUrl": "@SlapRF"},
				}},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/youtube/v3/playlists":
			_ = json.NewEncoder(w).Encode(map[string]any{"items": []any{}})
		case r.Method == http.MethodPost && r.URL.Path == "/youtube/v3/playlists":
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "PL_SLAPRF_123"})
		case r.Method == http.MethodPost && r.URL.Path == "/upload/youtube/v3/videos":
			w.Header().Set("Location", srv.URL+"/upload-session")
			w.WriteHeader(http.StatusOK)
		case r.Method == http.MethodPut && r.URL.Path == "/upload-session":
			uploadSeq++
			newID := "VID_V1_AAAA"
			if uploadSeq == 2 {
				newID = "VID_V2_BBBB"
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"id": newID})
		case r.Method == http.MethodPost && r.URL.Path == "/upload/youtube/v3/thumbnails/set":
			thumbsSet = append(thumbsSet, r.URL.Query().Get("videoId"))
			_ = json.NewEncoder(w).Encode(map[string]any{"items": []any{}})
		case r.Method == http.MethodGet && r.URL.Path == "/youtube/v3/playlistItems":
			items := make([]any, 0, len(playlistRecords))
			for _, it := range playlistRecords {
				items = append(items, map[string]any{
					"id": it.ItemID,
					"snippet": map[string]any{
						"position":   it.Position,
						"resourceId": map[string]any{"videoId": it.VideoID},
					},
				})
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"items": items})
		case r.Method == http.MethodPost && r.URL.Path == "/youtube/v3/playlistItems":
			var body struct {
				Snippet struct {
					Position   int `json:"position"`
					ResourceID struct {
						VideoID string `json:"videoId"`
					} `json:"resourceId"`
				} `json:"snippet"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			playlistRecords = append(playlistRecords, playlistItemInfo{
				ItemID:   "PLI_" + body.Snippet.ResourceID.VideoID,
				VideoID:  body.Snippet.ResourceID.VideoID,
				Position: body.Snippet.Position,
			})
			_ = json.NewEncoder(w).Encode(map[string]any{"id": "PLI_" + body.Snippet.ResourceID.VideoID})
		case r.Method == http.MethodDelete && r.URL.Path == "/youtube/v3/playlistItems":
			delID := r.URL.Query().Get("id")
			deletedItemIDs = append(deletedItemIDs, delID)
			kept := playlistRecords[:0]
			for _, it := range playlistRecords {
				if it.ItemID != delID {
					kept = append(kept, it)
				}
			}
			playlistRecords = kept
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodPut && r.URL.Path == "/youtube/v3/videos":
			var body struct {
				ID     string `json:"id"`
				Status struct {
					PrivacyStatus string `json:"privacyStatus"`
				} `json:"status"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body.Status.PrivacyStatus == "unlisted" {
				unlistedIDs = append(unlistedIDs, body.ID)
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"id": body.ID})
		default:
			t.Fatalf("unexpected request: %s %s", r.Method, r.URL.String())
		}
	}))
	defer srv.Close()

	tokPath := filepath.Join(tmp, "token.json")
	tokBytes, _ := json.Marshal(storedToken{
		AccessToken:  "test-access-token",
		RefreshToken: "test-refresh-token",
		Expiry:       time.Now().Add(time.Hour),
	})
	_ = os.WriteFile(tokPath, tokBytes, 0o600)

	yc := &ytClient{
		httpClient: srv.Client(),
		apiBase:    srv.URL + "/youtube/v3",
		uploadBase: srv.URL + "/upload/youtube/v3",
		tokenURL:   srv.URL + "/token",
		tokenPath:  tokPath,
	}

	ctx := context.Background()
	ch, err := yc.getAuthenticatedChannel(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if err := verifyHandle(ch, "@SlapRF"); err != nil {
		t.Fatal(err)
	}

	// 1. Initial publish creates playlist, uploads v1 + thumbnail, and syncs catalog.
	if err := executePublish(ctx, yc, tutDir, mediaDir, webOut, docsOut, "", "", "public"); err != nil {
		t.Fatalf("initial publish: %v", err)
	}
	s1, err := tutorialspec.LoadSuite(tutDir)
	if err != nil {
		t.Fatal(err)
	}
	if s1.Channel.PlaylistID != "PL_SLAPRF_123" || s1.Videos[0].YouTubeVideoID != "VID_V1_AAAA" {
		t.Fatalf("unexpected suite state after initial publish: %+v / %+v", s1.Channel, s1.Videos[0])
	}

	// 2. Replace uploads v2, swaps playlist item, marks VID_V1_AAAA unlisted, and updates catalogs.
	if err := executePublish(ctx, yc, tutDir, mediaDir, webOut, docsOut, "", "open-qualifier", "public"); err != nil {
		t.Fatalf("replace publish: %v", err)
	}
	s2, err := tutorialspec.LoadSuite(tutDir)
	if err != nil {
		t.Fatal(err)
	}
	if s2.Videos[0].YouTubeVideoID != "VID_V2_BBBB" {
		t.Fatalf("expected replaced youtubeVideoId VID_V2_BBBB, got %q", s2.Videos[0].YouTubeVideoID)
	}
	if len(unlistedIDs) != 1 || unlistedIDs[0] != "VID_V1_AAAA" {
		t.Fatalf("expected old video VID_V1_AAAA marked unlisted, got %+v", unlistedIDs)
	}
	if len(deletedItemIDs) != 1 || deletedItemIDs[0] != "PLI_VID_V1_AAAA" {
		t.Fatalf("expected old playlist item deleted, got %+v", deletedItemIDs)
	}
	if len(thumbsSet) != 2 {
		t.Fatalf("expected 2 thumbnails uploaded, got %+v", thumbsSet)
	}
}
