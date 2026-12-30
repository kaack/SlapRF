// Package tutorialspec loads per-video tutorial directories from `tutorials/<id>/video.json`
// paired with `tutorials/catalog.json`, resolves per-video assets inside `tutorials/<id>/`,
// and generates the slim public catalog JSON consumed by `#/tutorials` and Hugo `/docs/tutorials/`.
package tutorialspec

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// CatalogIndex represents `tutorials/catalog.json`.
type CatalogIndex struct {
	Channel    ChannelInfo    `json:"channel"`
	Categories []CategoryItem `json:"categories"`
	VideoIDs   []string       `json:"videoIds"`
}

type ChannelInfo struct {
	Name        string `json:"name"`
	Handle      string `json:"handle"`
	URL         string `json:"url"`
	PlaylistID  string `json:"playlistId,omitempty"`
	PlaylistURL string `json:"playlistUrl,omitempty"`
	Tagline     string `json:"tagline"`
}

type CategoryItem struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

// VideoSpec represents an individual tutorial's `tutorials/<id>/video.json`.
type VideoSpec struct {
	ID                 string        `json:"id"`
	Title              string        `json:"title"`
	Category           string        `json:"category"`
	CategoryLabel      string        `json:"categoryLabel"`
	TryHash            string        `json:"tryHash,omitempty"`
	TryLabel           string        `json:"tryLabel,omitempty"`
	Summary            string        `json:"summary"`
	YouTubeVideoID     string        `json:"youtubeVideoId"`
	OutputFile         string        `json:"outputFile"`
	ThumbnailFile      string        `json:"thumbnailFile,omitempty"`
	BackdropFile       string        `json:"backdropFile,omitempty"`
	FullBleedIntro     bool          `json:"fullBleedIntro,omitempty"`
	IntroTitle         string        `json:"introTitle,omitempty"`
	IntroSubtitle      string        `json:"introSubtitle,omitempty"`
	IntroNarration     string        `json:"introNarration,omitempty"`
	DurationSec        int           `json:"durationSec"`
	DurationLabel      string        `json:"durationLabel"`
	MaxDurationSec     int           `json:"maxDurationSec"`
	Voice              string        `json:"voice"`
	VoiceRate          string        `json:"voiceRate"`
	SimSpeedMultiplier float64       `json:"simSpeedMultiplier"`
	SimSeed            int64         `json:"simSeed,omitempty"`
	UIScale            float64           `json:"uiScale,omitempty"`
	RadioOverlay       *RadioOverlaySpec `json:"radioOverlay,omitempty"`
	PreSetup           *PreSetupSpec     `json:"preSetup,omitempty"`
	Steps              []StepSpec        `json:"steps"`
}

// RadioOverlaySpec configures an interactive RadioMaster TX16S Picture-in-Picture transmitter
// overlay mounted over the live SlapRF workspace during dual App + Radio tutorial recordings.
type RadioOverlaySpec struct {
	Script       string `json:"script"`                 // Lua script filename in tools/edgetx/ (for example "SlapRF_PracPilot.lua")
	UID          string `json:"uid,omitempty"`          // 12-hex ExpressLRS UID sent in X-SlapRF-UID (defaults to "44F381E29B0D")
	Label        string `json:"label,omitempty"`        // Dock pill badge label (for example "TX16S · Practice Pilot")
	ModelName     string `json:"modelName,omitempty"`     // Model name shown on EdgeTX Home screen when BootToHome is true (defaults to "DD OZR-5X")
	FormFactor    string `json:"formFactor,omitempty"`    // Defaults to "tx16s_color"; also supports "iphone_16_pro", "pixel_9", "ipad_air", "pixel_tablet"
	Orientation   string `json:"orientation,omitempty"`   // "portrait" (default) or "landscape" for mobile/tablet form factors
	Zoom          string `json:"zoom,omitempty"`          // "full" (default) or "top" (close-up on upper ~60% of portrait phone overflowing bottom)
	BindingPhrase string `json:"bindingPhrase,omitempty"` // Pre-filled ExpressLRS binding phrase for mobile PiP when FreshBoot is false
	Corner        string `json:"corner,omitempty"`        // "bottom-right" (default), "bottom-left", or "top-right"
	InitialState string `json:"initialState,omitempty"` // "docked" (default), "expanded", or "hidden"
	BootToHome   bool   `json:"bootToHome,omitempty"`   // Start TX16S on EdgeTX Model Home screen so tutorial shows SYS -> Tools -> SlapRF launch
	ShowSimHud   bool   `json:"showSimHud,omitempty"`   // Show floating simulator HUD pills (CH5 switch / Dock Radio) when expanded
	LinkOffline   bool   `json:"linkOffline,omitempty"`   // Start offline before joining 2.4 GHz Wi-Fi
	FreshBoot     bool   `json:"freshBoot,omitempty"`     // Clear pre-seeded saved Wi-Fi networks for first-time setup tutorials
	ElrsUIDSynced *bool  `json:"elrsUidSynced,omitempty"` // Whether ELRS UID is already synced in backpack EEPROM (defaults to !FreshBoot)
	AuthRequired     bool   `json:"authRequired,omitempty"`     // Start with server HTTP Basic Auth required
	Ch5Armed         bool   `json:"ch5Armed,omitempty"`         // Initial CH5 SF arm switch position
	Sound            *bool  `json:"sound,omitempty"`            // Defaults to true so radio beeps/haptics record into WebAudio
	SpeakLapCallouts bool   `json:"speakLapCallouts,omitempty"` // Synthesize EdgeTX playNumber spoken lap times into WebAudio (for promo/radio-voice demos)
}

// PreSetupSpec configures server state, browser storage, route hash, and silent UI setup
// inside `video.json` before screen recording and WebAudio capture start.
type PreSetupSpec struct {
	LocalStorage         map[string]any    `json:"localStorage,omitempty"`
	LocalStorageRemove   []string          `json:"localStorageRemove,omitempty"`
	SessionStorage       map[string]any    `json:"sessionStorage,omitempty"`
	SessionStorageRemove []string          `json:"sessionStorageRemove,omitempty"`
	APICalls             []PreSetupAPICall `json:"apiCalls,omitempty"`
	StartHash            string            `json:"startHash,omitempty"`
	Actions              []ActionSpec      `json:"actions,omitempty"`
}

// PreSetupAPICall describes a REST API request executed against the tutorial server before recording begins.
// Responses captured via `SaveAs` can be referenced in subsequent paths, bodies, or `StartHash` via `{{var.field}}`.
type PreSetupAPICall struct {
	Method string `json:"method"`
	Path   string `json:"path"`
	Body   any    `json:"body,omitempty"`
	SaveAs string `json:"saveAs,omitempty"`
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
	Voice              string       `json:"voice,omitempty"`              // Optional per-beat narrator character override ("fola" | "orus") for multi-host dialogue
	StageDirection     string       `json:"stageDirection,omitempty"`
	Narration          string       `json:"narration"`
	ActionTiming       string       `json:"actionTiming,omitempty"`       // "with_narration" (default) | "after_narration"
	SpeedrunMultiplier float64      `json:"speedrunMultiplier,omitempty"` // > 1.0 accelerates raw video of this beat in post-edit while playing normal-speed narration over it
	HoldMS             int          `json:"holdMs,omitempty"`
	Actions            []ActionSpec `json:"actions"`
}

type ActionSpec struct {
	Type          string  `json:"type"`
	URL           string  `json:"url,omitempty"`
	Method        string  `json:"method,omitempty"`
	Path          string  `json:"path,omitempty"`
	Body          any     `json:"body,omitempty"`
	Selector      string  `json:"selector,omitempty"`
	Value         string  `json:"value,omitempty"`
	FromSelector  string  `json:"fromSelector,omitempty"`
	FromDX        float64 `json:"fromDx,omitempty"`
	FromDY        float64 `json:"fromDy,omitempty"`
	OptionID      string  `json:"optionId,omitempty"`
	DX            float64 `json:"dx,omitempty"`
	DY            float64 `json:"dy,omitempty"`
	Zoom          float64 `json:"zoom,omitempty"`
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

var pronunciationHintRE = regexp.MustCompile(`\{([^{}|]+)\|([^{}|]+)\}`)

// StripPronunciationHints converts inline `{word|CMU ARPABET}` pronunciation hints
// (such as `{live|L AY1 V}` or `{millisecond|M IH1 L IH0 S EH2 K AH0 N D}`) back to
// plain display text (`word`) for public catalogs and TTS engines that do not accept ARPAbet.
func StripPronunciationHints(s string) string {
	if !strings.Contains(s, "{") {
		return s
	}
	return pronunciationHintRE.ReplaceAllString(s, "$1")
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
				Narration: StripPronunciationHints(st.Narration),
			})
		}
		pubVideos = append(pubVideos, PublicVideoItem{
			ID:             v.ID,
			Title:          v.Title,
			Category:       v.Category,
			CategoryLabel:  v.CategoryLabel,
			TryHash:        v.TryHash,
			TryLabel:       v.TryLabel,
			Summary:        StripPronunciationHints(v.Summary),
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

var preSetupPlaceholderRE = regexp.MustCompile(`\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}`)

// LookupPreSetupVar resolves a dot-separated variable path (for example "race.raceState.raceId"
// or "race.pilots.0.slotIndex") against saved API response payloads in `vars`.
func LookupPreSetupVar(vars map[string]any, expr string) (any, bool) {
	parts := strings.Split(strings.TrimSpace(expr), ".")
	if len(parts) == 0 || parts[0] == "" {
		return nil, false
	}
	cur, ok := vars[parts[0]]
	if !ok {
		return nil, false
	}
	for _, seg := range parts[1:] {
		switch typed := cur.(type) {
		case map[string]any:
			val, exists := typed[seg]
			if !exists {
				return nil, false
			}
			cur = val
		case []any:
			idx, err := strconv.Atoi(seg)
			if err != nil || idx < 0 || idx >= len(typed) {
				return nil, false
			}
			cur = typed[idx]
		default:
			return nil, false
		}
	}
	return cur, true
}

// InterpolatePreSetupString replaces `{{var.path}}` placeholders in `s` using `vars`.
func InterpolatePreSetupString(s string, vars map[string]any) (string, error) {
	if !strings.Contains(s, "{{") {
		return s, nil
	}
	var firstErr error
	out := preSetupPlaceholderRE.ReplaceAllStringFunc(s, func(match string) string {
		if firstErr != nil {
			return match
		}
		sub := preSetupPlaceholderRE.FindStringSubmatch(match)
		if len(sub) < 2 {
			return match
		}
		val, ok := LookupPreSetupVar(vars, sub[1])
		if !ok {
			firstErr = fmt.Errorf("unresolved preSetup variable %q", sub[1])
			return match
		}
		switch v := val.(type) {
		case string:
			return v
		case float64:
			if v == float64(int64(v)) {
				return strconv.FormatInt(int64(v), 10)
			}
			return strconv.FormatFloat(v, 'f', -1, 64)
		default:
			return fmt.Sprint(v)
		}
	})
	if firstErr != nil {
		return "", firstErr
	}
	return out, nil
}

// InterpolatePreSetupValue recursively interpolates `{{var.path}}` placeholders inside strings,
// maps, and slices. Exact `"{{var.path}}"` strings return the underlying typed value directly.
func InterpolatePreSetupValue(val any, vars map[string]any) (any, error) {
	switch typed := val.(type) {
	case nil:
		return nil, nil
	case string:
		trimmed := strings.TrimSpace(typed)
		if sub := preSetupPlaceholderRE.FindStringSubmatch(trimmed); len(sub) == 2 && sub[0] == trimmed {
			resolved, ok := LookupPreSetupVar(vars, sub[1])
			if !ok {
				return nil, fmt.Errorf("unresolved preSetup variable %q", sub[1])
			}
			return resolved, nil
		}
		return InterpolatePreSetupString(typed, vars)
	case map[string]any:
		out := make(map[string]any, len(typed))
		for k, v := range typed {
			interpVal, err := InterpolatePreSetupValue(v, vars)
			if err != nil {
				return nil, err
			}
			out[k] = interpVal
		}
		return out, nil
	case []any:
		out := make([]any, len(typed))
		for i, v := range typed {
			interpVal, err := InterpolatePreSetupValue(v, vars)
			if err != nil {
				return nil, err
			}
			out[i] = interpVal
		}
		return out, nil
	default:
		return val, nil
	}
}

// SpeedrunSpan marks a raw video interval `[RawStartSec, RawEndSec]` to be accelerated in post-edit.
// If `MinEditDurSec > 0` (for example narration length + breathing room), the effective multiplier is
// automatically clamped so the sped-up visual segment never finishes before its voiceover ends.
type SpeedrunSpan struct {
	RawStartSec   float64
	RawEndSec     float64
	RequestedMult float64
	MinEditDurSec float64
}

// TimelineSegment represents one contiguous slice of `[0, rawDurSec]` and its mapped `[EditStart, EditEnd]`.
type TimelineSegment struct {
	RawStart   float64
	RawEnd     float64
	EditStart  float64
	EditEnd    float64
	Mult       float64
	IsSpeedrun bool
}

// BuildTimelineSegments partitions `[0, rawDurSec]` into normal (`Mult == 1`) and speedrun (`Mult > 1`) segments.
func BuildTimelineSegments(rawDurSec float64, spans []SpeedrunSpan) ([]TimelineSegment, float64) {
	if rawDurSec <= 0 {
		return nil, 0
	}
	if len(spans) == 0 {
		return []TimelineSegment{{
			RawStart:  0,
			RawEnd:    rawDurSec,
			EditStart: 0,
			EditEnd:   rawDurSec,
			Mult:      1.0,
		}}, rawDurSec
	}

	sorted := append([]SpeedrunSpan(nil), spans...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].RawStartSec < sorted[j].RawStartSec })

	var segs []TimelineSegment
	rawCursor := 0.0
	editCursor := 0.0

	for _, sp := range sorted {
		if sp.RequestedMult <= 1.001 {
			continue
		}
		s := math.Max(rawCursor, math.Min(rawDurSec, sp.RawStartSec))
		e := math.Max(s, math.Min(rawDurSec, sp.RawEndSec))
		rawLen := e - s
		if rawLen < 0.15 {
			continue
		}
		effMult := sp.RequestedMult
		if sp.MinEditDurSec > 0 && rawLen/effMult < sp.MinEditDurSec {
			effMult = math.Max(1.0, rawLen/sp.MinEditDurSec)
		}
		if effMult <= 1.001 {
			continue
		}
		if s-rawCursor >= 0.02 {
			normLen := s - rawCursor
			segs = append(segs, TimelineSegment{
				RawStart:  rawCursor,
				RawEnd:    s,
				EditStart: editCursor,
				EditEnd:   editCursor + normLen,
				Mult:      1.0,
			})
			editCursor += normLen
		} else {
			s = rawCursor
			rawLen = e - s
		}
		editLen := rawLen / effMult
		segs = append(segs, TimelineSegment{
			RawStart:   s,
			RawEnd:     e,
			EditStart:  editCursor,
			EditEnd:    editCursor + editLen,
			Mult:       effMult,
			IsSpeedrun: true,
		})
		rawCursor = e
		editCursor += editLen
	}

	if rawDurSec-rawCursor >= 0.02 {
		rem := rawDurSec - rawCursor
		segs = append(segs, TimelineSegment{
			RawStart:  rawCursor,
			RawEnd:    rawDurSec,
			EditStart: editCursor,
			EditEnd:   editCursor + rem,
			Mult:      1.0,
		})
		editCursor += rem
	} else if len(segs) > 0 {
		last := &segs[len(segs)-1]
		last.RawEnd = rawDurSec
		last.EditEnd = last.EditStart + (last.RawEnd-last.RawStart)/last.Mult
		editCursor = last.EditEnd
	}

	if len(segs) == 0 {
		return []TimelineSegment{{
			RawStart:  0,
			RawEnd:    rawDurSec,
			EditStart: 0,
			EditEnd:   rawDurSec,
			Mult:      1.0,
		}}, rawDurSec
	}
	return segs, editCursor
}

// MapRawToEditSec converts a raw capture timestamp (in seconds relative to frame 0)
// into its exact post-edit timestamp across any speedrun segments.
func MapRawToEditSec(segs []TimelineSegment, rawSec float64) float64 {
	if rawSec <= 0 || len(segs) == 0 {
		return 0
	}
	for _, seg := range segs {
		if rawSec <= seg.RawEnd {
			if rawSec <= seg.RawStart {
				return seg.EditStart
			}
			return seg.EditStart + (rawSec-seg.RawStart)/seg.Mult
		}
	}
	last := segs[len(segs)-1]
	return last.EditEnd + (rawSec - last.RawEnd)
}
