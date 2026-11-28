// Package tutorialspec loads per-video tutorial directories from `tutorials/<id>/video.json`
// paired with `tutorials/catalog.json`, resolves per-video assets inside `tutorials/<id>/`,
// and generates the slim public catalog JSON consumed by `#/tutorials` and Hugo `/docs/tutorials/`.
package tutorialspec

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// CatalogIndex represents `tutorials/catalog.json`.
type CatalogIndex struct {
	Channel    ChannelInfo    `json:"channel"`
	Categories []CategoryItem `json:"categories"`
	VideoIDs   []string       `json:"videoIds"`
}

type ChannelInfo struct {
	Name    string `json:"name"`
	Handle  string `json:"handle"`
	URL     string `json:"url"`
	Tagline string `json:"tagline"`
}

type CategoryItem struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// VideoSpec represents an individual tutorial's `tutorials/<id>/video.json`.
type VideoSpec struct {
	ID                 string     `json:"id"`
	Title              string     `json:"title"`
	Category           string     `json:"category"`
	CategoryLabel      string     `json:"categoryLabel"`
	TryHash            string     `json:"tryHash,omitempty"`
	TryLabel           string     `json:"tryLabel,omitempty"`
	Summary            string     `json:"summary"`
	YouTubeVideoID     string     `json:"youtubeVideoId"`
	OutputFile         string     `json:"outputFile"`
	ThumbnailFile      string     `json:"thumbnailFile,omitempty"`
	BackdropFile       string     `json:"backdropFile,omitempty"`
	IntroTitle         string     `json:"introTitle,omitempty"`
	IntroSubtitle      string     `json:"introSubtitle,omitempty"`
	IntroNarration     string     `json:"introNarration,omitempty"`
	DurationSec        int        `json:"durationSec"`
	DurationLabel      string     `json:"durationLabel"`
	MaxDurationSec     int        `json:"maxDurationSec"`
	Voice              string     `json:"voice"`
	VoiceRate          string     `json:"voiceRate"`
	SimSpeedMultiplier float64    `json:"simSpeedMultiplier"`
	Steps              []StepSpec `json:"steps"`
}

type StepSpec struct {
	ID        string       `json:"id"`
	StartSec  int          `json:"startSec"`
	Badge     string       `json:"badge"`
	Caption   string       `json:"caption"`
	Narration string       `json:"narration"`
	Beats     []BeatSpec   `json:"beats,omitempty"`
	Actions   []ActionSpec `json:"actions,omitempty"`
}

type BeatSpec struct {
	StageDirection string       `json:"stageDirection,omitempty"`
	Narration      string       `json:"narration"`
	ActionTiming   string       `json:"actionTiming,omitempty"` // "with_narration" (default) | "after_narration"
	HoldMS         int          `json:"holdMs,omitempty"`
	Actions        []ActionSpec `json:"actions"`
}

type ActionSpec struct {
	Type          string  `json:"type"`
	URL           string  `json:"url,omitempty"`
	Selector      string  `json:"selector,omitempty"`
	Value         string  `json:"value,omitempty"`
	FromSelector  string  `json:"fromSelector,omitempty"`
	OptionID      string  `json:"optionId,omitempty"`
	DX            float64 `json:"dx,omitempty"`
	DY            float64 `json:"dy,omitempty"`
	AtMS          int     `json:"atMs,omitempty"`
	MS            int     `json:"ms,omitempty"`
	GlideMS       int     `json:"glideMs,omitempty"`
	TypeDelayMS   int     `json:"typeDelayMs,omitempty"`
	MinElapsedMS  int     `json:"minElapsedMs,omitempty"`
	Confirm       bool    `json:"confirm,omitempty"`
	PauseBeforeMS int     `json:"pauseBeforeMs,omitempty"`
	PauseAfterMS  int     `json:"pauseAfterMs,omitempty"`
}

// Suite holds the loaded `CatalogIndex` and ordered per-directory `Videos`.
type Suite struct {
	Dir        string
	Channel    ChannelInfo
	Categories []CategoryItem
	Videos     []VideoSpec
}

// PublicCatalog is the slim runtime catalog written to `web/src/data/tutorials.json`
// and `docs-site/data/tutorials.json` (excluding Playwright selectors and recording beats).
type PublicCatalog struct {
	Channel    ChannelInfo       `json:"channel"`
	Categories []CategoryItem    `json:"categories"`
	Videos     []PublicVideoItem `json:"videos"`
}

type PublicVideoItem struct {
	ID             string           `json:"id"`
	Title          string           `json:"title"`
	Category       string           `json:"category"`
	CategoryLabel  string           `json:"categoryLabel"`
	TryHash        string           `json:"tryHash,omitempty"`
	TryLabel       string           `json:"tryLabel,omitempty"`
	Summary        string           `json:"summary"`
	YouTubeVideoID string           `json:"youtubeVideoId"`
	DurationSec    int              `json:"durationSec"`
	DurationLabel  string           `json:"durationLabel"`
	Steps          []PublicStepItem `json:"steps,omitempty"`
}

type PublicStepItem struct {
	ID        string `json:"id"`
	StartSec  int    `json:"startSec"`
	Badge     string `json:"badge"`
	Caption   string `json:"caption"`
	Narration string `json:"narration"`
}

// VideoDir returns `<tutorialsDir>/<videoID>`.
func VideoDir(tutorialsDir, videoID string) string {
	return filepath.Join(tutorialsDir, videoID)
}

// VideoJSONPath returns `<tutorialsDir>/<videoID>/video.json`.
func VideoJSONPath(tutorialsDir, videoID string) string {
	return filepath.Join(VideoDir(tutorialsDir, videoID), "video.json")
}

// ResolveVideoAssetPath resolves a video-scoped relative asset path inside `<tutorialsDir>/<videoID>/`,
// or returns `fallbackPath` when `assetPath` is empty.
func ResolveVideoAssetPath(tutorialsDir, videoID, assetPath, fallbackPath string) string {
	trimmed := strings.TrimSpace(assetPath)
	if trimmed == "" {
		return fallbackPath
	}
	if filepath.IsAbs(trimmed) {
		return trimmed
	}
	return filepath.Join(VideoDir(tutorialsDir, videoID), filepath.FromSlash(trimmed))
}

// LoadSuite loads `<tutorialsDir>/catalog.json` and every `<tutorialsDir>/<id>/video.json`.
func LoadSuite(tutorialsDir string) (*Suite, error) {
	catPath := filepath.Join(tutorialsDir, "catalog.json")
	catBytes, err := os.ReadFile(catPath)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", catPath, err)
	}
	var idx CatalogIndex
	if err := json.Unmarshal(catBytes, &idx); err != nil {
		return nil, fmt.Errorf("parse %s: %w", catPath, err)
	}
	if len(idx.VideoIDs) == 0 {
		return nil, fmt.Errorf("%s defines zero videoIds", catPath)
	}

	seen := make(map[string]bool, len(idx.VideoIDs))
	videos := make([]VideoSpec, 0, len(idx.VideoIDs))
	for _, rawID := range idx.VideoIDs {
		id := strings.TrimSpace(rawID)
		if id == "" {
			return nil, fmt.Errorf("%s contains an empty videoId", catPath)
		}
		if seen[id] {
			return nil, fmt.Errorf("%s lists duplicate videoId %q", catPath, id)
		}
		seen[id] = true

		vPath := VideoJSONPath(tutorialsDir, id)
		vBytes, err := os.ReadFile(vPath)
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", vPath, err)
		}
		var v VideoSpec
		if err := json.Unmarshal(vBytes, &v); err != nil {
			return nil, fmt.Errorf("parse %s: %w", vPath, err)
		}
		if v.ID == "" {
			v.ID = id
		}
		if v.ID != id {
			return nil, fmt.Errorf("%s id=%q does not match directory name %q", vPath, v.ID, id)
		}
		videos = append(videos, v)
	}

	return &Suite{
		Dir:        tutorialsDir,
		Channel:    idx.Channel,
		Categories: idx.Categories,
		Videos:     videos,
	}, nil
}

// MarshalPrettyJSON formats `v` with 2-space indentation and unescaped `&` / `->` characters.
func MarshalPrettyJSON(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// SaveVideo writes `v` to `<tutorialsDir>/<v.ID>/video.json` and ensures `<tutorialsDir>/<v.ID>/assets` exists.
func SaveVideo(tutorialsDir string, v VideoSpec) error {
	if strings.TrimSpace(v.ID) == "" {
		return fmt.Errorf("video ID is empty")
	}
	assetsDir := filepath.Join(VideoDir(tutorialsDir, v.ID), "assets")
	if err := os.MkdirAll(assetsDir, 0o755); err != nil {
		return err
	}
	b, err := MarshalPrettyJSON(v)
	if err != nil {
		return err
	}
	return os.WriteFile(VideoJSONPath(tutorialsDir, v.ID), b, 0o644)
}

// BuildPublicCatalog converts a full `Suite` into the slim `PublicCatalog` for web/docs bundles.
func BuildPublicCatalog(s *Suite) PublicCatalog {
	pubVideos := make([]PublicVideoItem, 0, len(s.Videos))
	for _, v := range s.Videos {
		steps := make([]PublicStepItem, 0, len(v.Steps))
		for _, st := range v.Steps {
			steps = append(steps, PublicStepItem{
				ID:        st.ID,
				StartSec:  st.StartSec,
				Badge:     st.Badge,
				Caption:   st.Caption,
				Narration: st.Narration,
			})
		}
		pubVideos = append(pubVideos, PublicVideoItem{
			ID:             v.ID,
			Title:          v.Title,
			Category:       v.Category,
			CategoryLabel:  v.CategoryLabel,
			TryHash:        v.TryHash,
			TryLabel:       v.TryLabel,
			Summary:        v.Summary,
			YouTubeVideoID: v.YouTubeVideoID,
			DurationSec:    v.DurationSec,
			DurationLabel:  v.DurationLabel,
			Steps:          steps,
		})
	}
	return PublicCatalog{
		Channel:    s.Channel,
		Categories: s.Categories,
		Videos:     pubVideos,
	}
}

// SyncPublicCatalogs loads `tutorialsDir` and writes the generated slim `PublicCatalog` to each non-empty path in `outPaths`.
func SyncPublicCatalogs(tutorialsDir string, outPaths ...string) error {
	s, err := LoadSuite(tutorialsDir)
	if err != nil {
		return err
	}
	pub := BuildPublicCatalog(s)
	b, err := MarshalPrettyJSON(pub)
	if err != nil {
		return err
	}
	for _, out := range outPaths {
		if strings.TrimSpace(out) == "" {
			continue
		}
		if err := os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(out, b, 0o644); err != nil {
			return err
		}
	}
	return nil
}
