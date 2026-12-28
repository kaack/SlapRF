// Command publish-youtube uploads, updates, and replaces SlapRF tutorial videos on YouTube
// via the official YouTube Data API v3 without driving a browser UI.
//
// Typical workflows:
//
//  1. One-time OAuth 2.0 PKCE login (saves refresh token to ~/.config/slaprf/youtube_token.json):
//       go run ./cmd/publish-youtube -auth
//
//  2. Inspect authenticated channel (@SlapRF) and playlist sync status:
//       go run ./cmd/publish-youtube -status
//
//  3. Upload all tutorials in tutorials/catalog.json that do not have a youtubeVideoId yet:
//       go run ./cmd/publish-youtube -media-dir ./_tutorials
//
//  4. Replace an existing tutorial with a newly rendered version (uploads new MP4 + thumbnail,
//     swaps it into the exact same playlist slot, sets the old YouTube video to "unlisted",
//     updates tutorials/<id>/video.json, and syncs web + docs catalogs):
//       go run ./cmd/publish-youtube -media-dir ./_tutorials -replace open-qualifier
package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"slaprf/internal/tutorialspec"
)

const (
	defaultGoogleAuthURL  = "https://accounts.google.com/o/oauth2/v2/auth"
	defaultGoogleTokenURL = "https://oauth2.googleapis.com/token"
	defaultYouTubeAPIBase = "https://www.googleapis.com/youtube/v3"
	defaultYouTubeUpBase  = "https://www.googleapis.com/upload/youtube/v3"

	defaultPlaylistTitle = "SlapRF Tutorials"
	defaultPlaylistDesc  = "Step-by-step video walkthroughs for SlapRF FPV 5.8 GHz race timing, wireless ESP32-C5 gate hardware, on-device AI crossing detection, qualifiers, and tournament brackets. Try SlapRF at https://slaprf.app"
)

var youtubeScopes = []string{
	"https://www.googleapis.com/auth/youtube",
	"https://www.googleapis.com/auth/youtube.upload",
}

type oauthClientFile struct {
	Installed *oauthClientCreds `json:"installed"`
	Web       *oauthClientCreds `json:"web"`
}

type oauthClientCreds struct {
	ClientID     string `json:"client_id"`
	ClientSecret string `json:"client_secret"`
	AuthURI      string `json:"auth_uri"`
	TokenURI     string `json:"token_uri"`
}

type storedToken struct {
	AccessToken  string    `json:"access_token"`
	RefreshToken string    `json:"refresh_token"`
	TokenType    string    `json:"token_type"`
	Expiry       time.Time `json:"expiry"`
}

type ytClient struct {
	httpClient *http.Client
	apiBase    string
	uploadBase string
	tokenURL   string
	creds      oauthClientCreds
	tokenPath  string
	tok        storedToken
}

type channelSummary struct {
	ID        string
	Title     string
	CustomURL string
}

type playlistItemInfo struct {
	ItemID   string
	VideoID  string
	Position int
}

func defaultConfigDir() string {
	if env := strings.TrimSpace(os.Getenv("SLAPRF_YOUTUBE_CONFIG_DIR")); env != "" {
		return env
	}
	cfg, err := os.UserConfigDir()
	if err != nil || cfg == "" {
		home, _ := os.UserHomeDir()
		return filepath.Join(home, ".config", "slaprf")
	}
	return filepath.Join(cfg, "slaprf")
}

func main() {
	cfgDir := defaultConfigDir()
	var (
		tutorialsDir = flag.String("tutorials", "./tutorials", "Path to tutorials directory containing catalog.json and <id>/video.json")
		mediaDir     = flag.String("media-dir", "./_tutorials", "Directory containing rendered *-tutorial.mp4 and *-thumbnail.png files")
		webOut       = flag.String("web-out", "./web/src/data/tutorials.json", "Public web tutorials catalog JSON output path")
		docsOut      = flag.String("docs-out", "./docs-site/data/tutorials.json", "Public Hugo docs tutorials catalog JSON output path")
		clientSecret = flag.String("client-secret", filepath.Join(cfgDir, "youtube_client_secret.json"), "Path to Google Cloud Desktop OAuth 2.0 client_secret.json")
		tokenFile    = flag.String("token-file", filepath.Join(cfgDir, "youtube_token.json"), "Path to cached OAuth 2.0 token JSON")
		expectHandle = flag.String("expect-handle", "@SlapRF", "Require authenticated YouTube channel handle to match (empty disables check)")
		doAuth       = flag.Bool("auth", false, "Run interactive OAuth 2.0 browser consent flow and save refresh token")
		doStatus     = flag.Bool("status", false, "Print authenticated YouTube channel and playlist sync status without uploading")
		onlyID       = flag.String("id", "", "Upload only this tutorial ID (if not yet uploaded)")
		replaceID    = flag.String("replace", "", "Upload a new version of this tutorial ID, swap it in the playlist, and unlist the old video")
		adoptDrafts   = flag.Bool("adopt-drafts", false, "Match uploaded draft/unlisted videos on the channel by filename stem, apply titles/chapters/thumbnails/playlist order, and sync catalogs (uses ~150 quota units/video instead of 1,700)")
		launchChrome  = flag.Bool("launch-chrome", false, "Launch a visible desktop Chrome window with CDP enabled on -cdp-port and exit so the user can sign in once")
		cdpPort       = flag.Int("cdp-port", 9223, "Remote debugging port used by -launch-chrome")
		chromeProfile = flag.String("chrome-profile", filepath.Join(cfgDir, "chrome-youtube-profile"), "Persistent Chrome user-data-dir for -launch-chrome")
		cdpEndpoint     = flag.String("cdp", "", "Attach to a visible Chrome window over CDP (e.g. http://127.0.0.1:9223) and publish via YouTube Studio without API quota limits")
		videoFile       = flag.String("video", "", "Standalone video file (.mp4 or .mov) to upload outside tutorials/catalog.json")
		videoTitle      = flag.String("title", "", "YouTube video title when using -video")
		descFile        = flag.String("description-file", "", "Path to UTF-8 text file containing the YouTube description when using -video")
		thumbFile       = flag.String("thumbnail", "", "Optional custom thumbnail image (.jpg or .png, < 2 MB) when using -video or -set-thumbnail-video")
		playlistName         = flag.String("playlist", "", "Optional YouTube playlist title to add the standalone -video to")
		setThumbVideoID      = flag.String("set-thumbnail-video", "", "Update custom thumbnail (-thumbnail) on an existing 11-char YouTube videoId over -cdp")
		setDescVideoID       = flag.String("set-description-video", "", "Update description (-description-file) on an existing 11-char YouTube videoId over -cdp")
		setPrivacyVideoID    = flag.String("set-privacy-video", "", "Update visibility (-privacy public|unlisted|private) on an existing 11-char YouTube videoId over -cdp")
		syncDescriptions     = flag.Bool("sync-descriptions", false, "Update YouTube descriptions on already-published catalog tutorials over -cdp (filter with -id)")
		privacy              = flag.String("privacy", "public", "Privacy status for newly uploaded videos (public, unlisted, private)")
		dryRun          = flag.Bool("dry-run", false, "Print planned YouTube API operations and chapter descriptions without calling YouTube")
	)
	flag.Parse()

	if *launchChrome {
		if err := LaunchVisibleChromeWithCDP(*cdpPort, *chromeProfile, "https://studio.youtube.com"); err != nil {
			fatalf("launch chrome: %v", err)
		}
		return
	}

	if strings.TrimSpace(*setThumbVideoID) != "" {
		if strings.TrimSpace(*cdpEndpoint) == "" {
			fatalf("-set-thumbnail-video requires -cdp (e.g. -cdp http://127.0.0.1:9223)")
		}
		if strings.TrimSpace(*thumbFile) == "" {
			fatalf("-set-thumbnail-video requires -thumbnail <path>")
		}
		if err := ExecuteUpdateThumbnailOverCDP(strings.TrimSpace(*cdpEndpoint), strings.TrimSpace(*setThumbVideoID), strings.TrimSpace(*thumbFile), *expectHandle); err != nil {
			fatalf("%v", err)
		}
		return
	}

	if strings.TrimSpace(*setPrivacyVideoID) != "" {
		if strings.TrimSpace(*cdpEndpoint) == "" {
			fatalf("-set-privacy-video requires -cdp (e.g. -cdp http://127.0.0.1:9223)")
		}
		if err := ExecuteSetVideoPrivacyOverCDP(strings.TrimSpace(*cdpEndpoint), strings.TrimSpace(*setPrivacyVideoID), strings.TrimSpace(*privacy), *expectHandle); err != nil {
			fatalf("%v", err)
		}
		return
	}

	if strings.TrimSpace(*setDescVideoID) != "" {
		if strings.TrimSpace(*cdpEndpoint) == "" {
			fatalf("-set-description-video requires -cdp (e.g. -cdp http://127.0.0.1:9223)")
		}
		if strings.TrimSpace(*descFile) == "" {
			fatalf("-set-description-video requires -description-file <path>")
		}
		rawDesc, err := os.ReadFile(strings.TrimSpace(*descFile))
		if err != nil {
			fatalf("read -description-file %s: %v", *descFile, err)
		}
		if err := ExecuteUpdateDescriptionOverCDP(strings.TrimSpace(*cdpEndpoint), strings.TrimSpace(*setDescVideoID), sanitizeYouTubeMetadataText(string(rawDesc)), *expectHandle); err != nil {
			fatalf("%v", err)
		}
		return
	}

	if strings.TrimSpace(*videoFile) != "" {
		if err := executeStandaloneVideo(*cdpEndpoint, *videoFile, *videoTitle, *descFile, *thumbFile, *playlistName, *privacy, *expectHandle, *dryRun); err != nil {
			fatalf("%v", err)
		}
		return
	}

	suite, err := tutorialspec.LoadSuite(*tutorialsDir)
	if err != nil {
		fatalf("load tutorials suite: %v", err)
	}

	if *syncDescriptions {
		if *dryRun {
			for idx, v := range suite.Videos {
				if strings.TrimSpace(*onlyID) != "" && v.ID != strings.TrimSpace(*onlyID) {
					continue
				}
				if strings.TrimSpace(v.YouTubeVideoID) == "" {
					continue
				}
				fmt.Printf("=== [%d/%d] SYNC DESCRIPTION %s (https://youtu.be/%s) ===\n%s\n\n",
					idx+1, len(suite.Videos), v.ID, v.YouTubeVideoID, BuildYouTubeDescription(v))
			}
			return
		}
		if strings.TrimSpace(*cdpEndpoint) == "" {
			fatalf("-sync-descriptions requires -cdp (e.g. -cdp http://127.0.0.1:9223)")
		}
		if err := ExecuteSyncCatalogDescriptionsOverCDP(strings.TrimSpace(*cdpEndpoint), suite, strings.TrimSpace(*onlyID), *expectHandle); err != nil {
			fatalf("%v", err)
		}
		return
	}

	if *dryRun {
		runDryRun(suite, *mediaDir, *onlyID, *replaceID, *privacy)
		return
	}

	if strings.TrimSpace(*cdpEndpoint) != "" {
		if err := ExecutePublishOverCDP(strings.TrimSpace(*cdpEndpoint), *tutorialsDir, *mediaDir, *webOut, *docsOut, *onlyID, *replaceID, *privacy, *expectHandle); err != nil {
			fatalf("%v", err)
		}
		return
	}

	creds, err := loadClientCreds(*clientSecret)
	if err != nil {
		fatalf("%v\nSee .agents/skills/youtube-publish/SKILL.md for one-time Google Cloud Desktop OAuth setup.", err)
	}

	yc := &ytClient{
		httpClient: &http.Client{Timeout: 15 * time.Minute},
		apiBase:    defaultYouTubeAPIBase,
		uploadBase: defaultYouTubeUpBase,
		tokenURL:   creds.TokenURI,
		creds:      creds,
		tokenPath:  *tokenFile,
	}
	if yc.tokenURL == "" {
		yc.tokenURL = defaultGoogleTokenURL
	}

	ctx := context.Background()
	if *doAuth {
		if err := yc.runInteractiveAuth(ctx); err != nil {
			fatalf("oauth login failed: %v", err)
		}
		ch, err := yc.getAuthenticatedChannel(ctx)
		if err != nil {
			fatalf("verify channel: %v", err)
		}
		fmt.Printf("Authenticated YouTube channel: %s (%s) [id=%s]\nToken saved to %s\n", ch.Title, ch.CustomURL, ch.ID, *tokenFile)
		if err := verifyHandle(ch, *expectHandle); err != nil {
			fatalf("%v", err)
		}
		return
	}

	if err := yc.loadAndEnsureToken(ctx); err != nil {
		fatalf("%v (run `go run ./cmd/publish-youtube -auth` first)", err)
	}

	ch, err := yc.getAuthenticatedChannel(ctx)
	if err != nil {
		fatalf("get authenticated channel: %v", err)
	}
	if err := verifyHandle(ch, *expectHandle); err != nil {
		fatalf("%v", err)
	}
	fmt.Printf("[publish-youtube] Channel: %s (%s) [%s]\n", ch.Title, ch.CustomURL, ch.ID)

	if *doStatus {
		printStatus(ctx, yc, suite)
		return
	}

	if *adoptDrafts {
		if err := executeAdoptDrafts(ctx, yc, *tutorialsDir, *mediaDir, *webOut, *docsOut, *privacy); err != nil {
			fatalf("%v", err)
		}
		return
	}

	if err := executePublish(ctx, yc, *tutorialsDir, *mediaDir, *webOut, *docsOut, *onlyID, *replaceID, *privacy); err != nil {
		fatalf("%v", err)
	}
}

func loadClientCreds(path string) (oauthClientCreds, error) {
	envID := strings.TrimSpace(os.Getenv("SLAPRF_YT_CLIENT_ID"))
	envSecret := strings.TrimSpace(os.Getenv("SLAPRF_YT_CLIENT_SECRET"))
	if envID != "" && envSecret != "" {
		return oauthClientCreds{
			ClientID:     envID,
			ClientSecret: envSecret,
			AuthURI:      defaultGoogleAuthURL,
			TokenURI:     defaultGoogleTokenURL,
		}, nil
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return oauthClientCreds{}, fmt.Errorf("missing OAuth client credentials at %s (or SLAPRF_YT_CLIENT_ID / SLAPRF_YT_CLIENT_SECRET): %w", path, err)
	}
	var parsed oauthClientFile
	if err := json.Unmarshal(b, &parsed); err != nil {
		return oauthClientCreds{}, fmt.Errorf("parse %s: %w", path, err)
	}
	c := parsed.Installed
	if c == nil {
		c = parsed.Web
	}
	if c == nil || strings.TrimSpace(c.ClientID) == "" || strings.TrimSpace(c.ClientSecret) == "" {
		return oauthClientCreds{}, fmt.Errorf("%s does not contain `installed.client_id` and `installed.client_secret`", path)
	}
	if c.AuthURI == "" {
		c.AuthURI = defaultGoogleAuthURL
	}
	if c.TokenURI == "" {
		c.TokenURI = defaultGoogleTokenURL
	}
	return *c, nil
}

func verifyHandle(ch channelSummary, expect string) error {
	want := strings.TrimSpace(expect)
	if want == "" {
		return nil
	}
	if !strings.HasPrefix(want, "@") {
		want = "@" + want
	}
	if !strings.EqualFold(strings.TrimSpace(ch.CustomURL), want) {
		return fmt.Errorf("authenticated channel handle is %q (%s), expected %q — re-run `-auth` and choose the %s brand/channel account", ch.CustomURL, ch.Title, want, want)
	}
	return nil
}

// BuildYouTubeTitle formats a <= 100 character STE-clean YouTube video title.
func BuildYouTubeTitle(v tutorialspec.VideoSpec) string {
	raw := strings.TrimSpace(strings.ReplaceAll(v.Title, "\u2014", "-"))
	if strings.HasPrefix(strings.ToLower(raw), "slaprf") {
		if len(raw) <= 100 {
			return raw
		}
		return strings.TrimSpace(raw[:100])
	}
	prefixed := "SlapRF: " + raw
	if len(prefixed) <= 100 {
		return prefixed
	}
	if len(raw) <= 100 {
		return raw
	}
	return strings.TrimSpace(raw[:100])
}

const (
	slaprfDocsURL     = "https://slaprf.app/docs/"
	slaprfGitHubURL   = "https://github.com/kaack/SlapRF"
	slaprfDiscordURL  = "https://discord.gg/zNrV3auRss"
	slaprfAppDemoURL  = "https://slaprf.app"
	slaprfLinkDemoURL = "https://slaprf.link"
)

// BuildYouTubeDescription generates a YouTube-compliant description (<= 4800 chars, no `<` or `>`,
// official Documentation / GitHub / Discord links, and `0:00 Overview` chapters).
func BuildYouTubeDescription(v tutorialspec.VideoSpec) string {
	chapters := make([]string, 0, len(v.Steps)+1)
	chapters = append(chapters, "0:00 Overview")
	acronyms := []string{"Rssi", "Vtx", "Ai", "Dsp", "Usb", "Poe", "Rf", "1D", "Cnn", "Pa", "Dnc", "Dns", "Elrs"}
	sanitize := func(s string) string {
		s = strings.ReplaceAll(s, "\u2014", "-")
		s = strings.ReplaceAll(s, "<", "")
		s = strings.ReplaceAll(s, ">", "")
		return strings.TrimSpace(s)
	}
	for _, st := range v.Steps {
		badge := st.Badge
		if idx := strings.Index(badge, "·"); idx >= 0 {
			badge = badge[idx+len("·"):]
		}
		badge = strings.Title(strings.ToLower(strings.TrimSpace(badge)))
		for _, acr := range acronyms {
			badge = strings.ReplaceAll(badge, acr, strings.ToUpper(acr))
		}
		badge = strings.ReplaceAll(badge, "Fpvgate", "FPVGate")
		badge = strings.ReplaceAll(badge, "Rotorhazard", "RotorHazard")
		badge = strings.ReplaceAll(badge, "Laprf", "LapRF")
		badge = strings.ReplaceAll(badge, "Slaprf", "SlapRF")
		badge = strings.ReplaceAll(badge, "Edgetx", "EdgeTX")
		badge = strings.ReplaceAll(badge, "Expresslrs", "ExpressLRS")
		badge = strings.ReplaceAll(badge, "Wi-Fi", "Wi-Fi")
		badge = strings.ReplaceAll(badge, "Wifi", "Wi-Fi")
		badge = strings.ReplaceAll(badge, "Vs ", "vs. ")
		capClean := sanitize(st.Caption)
		badge = sanitize(badge)
		m := st.StartSec / 60
		s := st.StartSec % 60
		chapters = append(chapters, fmt.Sprintf("%d:%02d %s: %s", m, s, badge, capClean))
	}
	summary := sanitize(tutorialspec.StripPronunciationHints(v.Summary))
	linksLines := []string{
		"Documentation: " + slaprfDocsURL,
		"GitHub Project: " + slaprfGitHubURL,
		"Discord Community: " + slaprfDiscordURL,
		"Try the Live Browser Demo: " + slaprfAppDemoURL,
	}
	if strings.EqualFold(strings.TrimSpace(v.Category), "slaprf-link") || strings.HasPrefix(strings.ToLower(strings.TrimSpace(v.ID)), "slaprf-link") {
		linksLines = append(linksLines, "Try the SlapRF Link Radio Simulator: "+slaprfLinkDemoURL)
	}
	desc := fmt.Sprintf("%s\n\n%s\n\nChapters:\n%s", summary, strings.Join(linksLines, "\n"), strings.Join(chapters, "\n"))
	if len(desc) > 4800 {
		desc = strings.TrimSpace(desc[:4800])
	}
	return desc
}

func runDryRun(suite *tutorialspec.Suite, mediaDir, onlyID, replaceID, privacy string) {
	targetID := strings.TrimSpace(replaceID)
	isReplace := targetID != ""
	if !isReplace {
		targetID = strings.TrimSpace(onlyID)
	}
	for idx, v := range suite.Videos {
		if targetID != "" && v.ID != targetID {
			continue
		}
		if !isReplace && targetID == "" && strings.TrimSpace(v.YouTubeVideoID) != "" {
			continue
		}
		mp4Path := filepath.Join(mediaDir, v.OutputFile)
		thumbPath := filepath.Join(mediaDir, v.ThumbnailFile)
		action := "UPLOAD NEW"
		if isReplace && v.YouTubeVideoID != "" {
			action = fmt.Sprintf("REPLACE %s (unlist old -> swap playlist pos #%d)", v.YouTubeVideoID, idx+1)
		}
		fmt.Printf("=== [%d/%d] %s: %s (%s, privacy=%s) ===\nMP4: %s\nThumbnail: %s\nTitle: %s\n\n%s\n\n",
			idx+1, len(suite.Videos), v.ID, action, v.DurationLabel, privacy, mp4Path, thumbPath, BuildYouTubeTitle(v), BuildYouTubeDescription(v))
	}
}

func printStatus(ctx context.Context, yc *ytClient, suite *tutorialspec.Suite) {
	plID := strings.TrimSpace(suite.Channel.PlaylistID)
	fmt.Printf("Catalog playlistId: %q (%s)\n", plID, suite.Channel.PlaylistURL)
	var remoteItems []playlistItemInfo
	if plID != "" {
		items, err := yc.listPlaylistItems(ctx, plID)
		if err != nil {
			fmt.Printf("Warning: listPlaylistItems(%s): %v\n", plID, err)
		} else {
			remoteItems = items
		}
	}
	posByVid := make(map[string]int, len(remoteItems))
	for _, it := range remoteItems {
		posByVid[it.VideoID] = it.Position + 1
	}
	for i, v := range suite.Videos {
		ytID := strings.TrimSpace(v.YouTubeVideoID)
		status := "MISSING"
		if ytID != "" {
			if p, ok := posByVid[ytID]; ok {
				status = fmt.Sprintf("https://youtu.be/%s (playlist #%d)", ytID, p)
			} else {
				status = fmt.Sprintf("https://youtu.be/%s (not in playlist)", ytID)
			}
		}
		fmt.Printf("  %2d. %-28s %s\n", i+1, v.ID, status)
	}
}

func executePublish(
	ctx context.Context,
	yc *ytClient,
	tutorialsDir, mediaDir, webOut, docsOut, onlyID, replaceID, privacy string,
) error {
	suite, err := tutorialspec.LoadSuite(tutorialsDir)
	if err != nil {
		return err
	}
	privacy = strings.ToLower(strings.TrimSpace(privacy))
	if privacy != "public" && privacy != "unlisted" && privacy != "private" {
		return fmt.Errorf("invalid -privacy %q (expected public, unlisted, or private)", privacy)
	}

	isReplace := strings.TrimSpace(replaceID) != ""
	targetID := strings.TrimSpace(replaceID)
	if !isReplace {
		targetID = strings.TrimSpace(onlyID)
	}
	if targetID != "" {
		found := false
		for _, v := range suite.Videos {
			if v.ID == targetID {
				found = true
				break
			}
		}
		if !found {
			return fmt.Errorf("unknown tutorial id %q in %s/catalog.json", targetID, tutorialsDir)
		}
	}

	// Ensure playlist exists before uploading.
	plID := strings.TrimSpace(suite.Channel.PlaylistID)
	if plID == "" {
		existingID, err := yc.findPlaylistByTitle(ctx, defaultPlaylistTitle)
		if err != nil {
			return fmt.Errorf("search existing playlists: %w", err)
		}
		if existingID != "" {
			plID = existingID
		} else {
			createdID, err := yc.createPlaylist(ctx, defaultPlaylistTitle, defaultPlaylistDesc, privacy)
			if err != nil {
				return fmt.Errorf("create playlist: %w", err)
			}
			plID = createdID
		}
		if err := saveCatalogPlaylist(tutorialsDir, plID); err != nil {
			return fmt.Errorf("save catalog playlistId: %w", err)
		}
		fmt.Printf("[publish-youtube] Using playlist %s (https://www.youtube.com/playlist?list=%s)\n", defaultPlaylistTitle, plID)
	}

	for idx, v := range suite.Videos {
		if targetID != "" && v.ID != targetID {
			continue
		}
		oldVideoID := strings.TrimSpace(v.YouTubeVideoID)
		if !isReplace && oldVideoID != "" {
			fmt.Printf("[publish-youtube] [%d/%d] %s already published (%s) — skipping (use -replace %s to publish a new version)\n",
				idx+1, len(suite.Videos), v.ID, oldVideoID, v.ID)
			continue
		}

		mp4Path := filepath.Join(mediaDir, v.OutputFile)
		if _, err := os.Stat(mp4Path); err != nil {
			return fmt.Errorf("missing MP4 for %s at %s: %w", v.ID, mp4Path, err)
		}
		title := BuildYouTubeTitle(v)
		desc := BuildYouTubeDescription(v)

		fmt.Printf("[publish-youtube] [%d/%d] Uploading %s (%s)...\n", idx+1, len(suite.Videos), v.ID, mp4Path)
		newVideoID, err := yc.uploadVideoResumable(ctx, mp4Path, title, desc, privacy)
		if err != nil {
			return fmt.Errorf("upload %s: %w", v.ID, err)
		}
		fmt.Printf("[publish-youtube] [%d/%d] Uploaded %s -> https://youtu.be/%s\n", idx+1, len(suite.Videos), v.ID, newVideoID)

		if strings.TrimSpace(v.ThumbnailFile) != "" {
			thumbPath := filepath.Join(mediaDir, v.ThumbnailFile)
			if _, err := os.Stat(thumbPath); err == nil {
				if tErr := yc.uploadThumbnail(ctx, newVideoID, thumbPath); tErr != nil {
					fmt.Printf("[publish-youtube] Warning: custom thumbnail upload for %s (%s) skipped/failed: %v\n", v.ID, newVideoID, tErr)
				} else {
					fmt.Printf("[publish-youtube] [%d/%d] Set custom thumbnail %s\n", idx+1, len(suite.Videos), v.ThumbnailFile)
				}
			}
		}

		// Insert into playlist (at old item's position if replacing, or at catalog index).
		insertPos := idx
		var oldPlaylistItemID string
		if plID != "" {
			items, lErr := yc.listPlaylistItems(ctx, plID)
			if lErr == nil {
				if oldVideoID != "" {
					for _, it := range items {
						if it.VideoID == oldVideoID {
							insertPos = it.Position
							oldPlaylistItemID = it.ItemID
							break
						}
					}
				}
				if insertPos > len(items) {
					insertPos = len(items)
				}
			}
			if err := yc.insertPlaylistItem(ctx, plID, newVideoID, insertPos); err != nil {
				return fmt.Errorf("insert %s into playlist %s: %w", newVideoID, plID, err)
			}
			if oldPlaylistItemID != "" {
				if err := yc.deletePlaylistItem(ctx, oldPlaylistItemID); err != nil {
					fmt.Printf("[publish-youtube] Warning: failed to remove superseded playlistItem %s: %v\n", oldPlaylistItemID, err)
				}
			}
		}

		// When replacing an existing tutorial, set the old YouTube video to "unlisted".
		if isReplace && oldVideoID != "" && oldVideoID != newVideoID {
			if err := yc.setVideoPrivacy(ctx, oldVideoID, "unlisted"); err != nil {
				fmt.Printf("[publish-youtube] Warning: could not mark superseded video %s unlisted: %v\n", oldVideoID, err)
			} else {
				fmt.Printf("[publish-youtube] Marked superseded video https://youtu.be/%s as Unlisted\n", oldVideoID)
			}
		}

		// Persist new youtubeVideoId immediately after each upload so partial runs never lose IDs!
		v.YouTubeVideoID = newVideoID
		if err := tutorialspec.SaveVideo(tutorialsDir, v); err != nil {
			return fmt.Errorf("save %s/video.json: %w", v.ID, err)
		}
		if err := tutorialspec.SyncPublicCatalogs(tutorialsDir, webOut, docsOut); err != nil {
			return fmt.Errorf("sync public catalogs: %w", err)
		}
	}

	return tutorialspec.SyncPublicCatalogs(tutorialsDir, webOut, docsOut)
}

func saveCatalogPlaylist(tutorialsDir, playlistID string) error {
	catPath := filepath.Join(tutorialsDir, "catalog.json")
	b, err := os.ReadFile(catPath)
	if err != nil {
		return err
	}
	var idx tutorialspec.CatalogIndex
	if err := json.Unmarshal(b, &idx); err != nil {
		return err
	}
	idx.Channel.PlaylistID = playlistID
	idx.Channel.PlaylistURL = "https://www.youtube.com/playlist?list=" + playlistID
	out, err := tutorialspec.MarshalPrettyJSON(idx)
	if err != nil {
		return err
	}
	return os.WriteFile(catPath, out, 0o644)
}

// ---------------------------------------------------------------------------
// OAuth 2.0 PKCE + Token Refresh
// ---------------------------------------------------------------------------

func randomURLSafe(nBytes int) (string, error) {
	b := make([]byte, nBytes)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func (c *ytClient) runInteractiveAuth(ctx context.Context) error {
	verifier, err := randomURLSafe(32)
	if err != nil {
		return err
	}
	sum := sha256.Sum256([]byte(verifier))
	challenge := base64.RawURLEncoding.EncodeToString(sum[:])
	state, err := randomURLSafe(16)
	if err != nil {
		return err
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return fmt.Errorf("listen loopback callback: %w", err)
	}
	defer ln.Close()
	port := ln.Addr().(*net.TCPAddr).Port
	redirectURI := fmt.Sprintf("http://127.0.0.1:%d/callback", port)

	codeCh := make(chan string, 1)
	errCh := make(chan error, 1)
	mux := http.NewServeMux()
	mux.HandleFunc("/callback", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("state") != state {
			http.Error(w, "state mismatch", http.StatusBadRequest)
			errCh <- errors.New("oauth callback state mismatch")
			return
		}
		if e := r.URL.Query().Get("error"); e != "" {
			http.Error(w, "oauth error: "+e, http.StatusBadRequest)
			errCh <- fmt.Errorf("oauth consent error: %s", e)
			return
		}
		code := r.URL.Query().Get("code")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = io.WriteString(w, "<html><body style='font-family:sans-serif;padding:2rem'><h2>SlapRF YouTube authorization complete.</h2><p>You can close this tab and return to your terminal.</p></body></html>")
		codeCh <- code
	})
	srv := &http.Server{Handler: mux}
	go func() { _ = srv.Serve(ln) }()
	defer func() { _ = srv.Shutdown(context.Background()) }()

	authURL, _ := url.Parse(c.creds.AuthURI)
	q := authURL.Query()
	q.Set("client_id", c.creds.ClientID)
	q.Set("redirect_uri", redirectURI)
	q.Set("response_type", "code")
	q.Set("scope", strings.Join(youtubeScopes, " "))
	q.Set("access_type", "offline")
	q.Set("prompt", "consent select_account")
	q.Set("state", state)
	q.Set("code_challenge", challenge)
	q.Set("code_challenge_method", "S256")
	authURL.RawQuery = q.Encode()

	fmt.Printf("Opening browser for YouTube OAuth consent (select the @SlapRF channel):\n\n  %s\n\n", authURL.String())
	openBrowser(authURL.String())

	var code string
	select {
	case code = <-codeCh:
	case err := <-errCh:
		return err
	case <-time.After(5 * time.Minute):
		return errors.New("timed out waiting 5m for OAuth callback")
	}

	form := url.Values{}
	form.Set("client_id", c.creds.ClientID)
	form.Set("client_secret", c.creds.ClientSecret)
	form.Set("code", code)
	form.Set("code_verifier", verifier)
	form.Set("grant_type", "authorization_code")
	form.Set("redirect_uri", redirectURI)

	return c.exchangeTokenForm(ctx, form)
}

func (c *ytClient) loadAndEnsureToken(ctx context.Context) error {
	b, err := os.ReadFile(c.tokenPath)
	if err != nil {
		return fmt.Errorf("read token %s: %w", c.tokenPath, err)
	}
	if err := json.Unmarshal(b, &c.tok); err != nil {
		return fmt.Errorf("parse token %s: %w", c.tokenPath, err)
	}
	if strings.TrimSpace(c.tok.AccessToken) != "" && time.Now().Add(60*time.Second).Before(c.tok.Expiry) {
		return nil
	}
	if strings.TrimSpace(c.tok.RefreshToken) == "" {
		return errors.New("stored token expired and has no refresh_token")
	}
	form := url.Values{}
	form.Set("client_id", c.creds.ClientID)
	form.Set("client_secret", c.creds.ClientSecret)
	form.Set("refresh_token", c.tok.RefreshToken)
	form.Set("grant_type", "refresh_token")
	return c.exchangeTokenForm(ctx, form)
}

func (c *ytClient) exchangeTokenForm(ctx context.Context, form url.Values) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		return fmt.Errorf("token endpoint HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	var res struct {
		AccessToken  string `json:"access_token"`
		RefreshToken string `json:"refresh_token"`
		TokenType    string `json:"token_type"`
		ExpiresIn    int    `json:"expires_in"`
	}
	if err := json.Unmarshal(body, &res); err != nil {
		return err
	}
	c.tok.AccessToken = res.AccessToken
	if res.RefreshToken != "" {
		c.tok.RefreshToken = res.RefreshToken
	}
	c.tok.TokenType = res.TokenType
	if res.ExpiresIn <= 0 {
		res.ExpiresIn = 3600
	}
	c.tok.Expiry = time.Now().Add(time.Duration(res.ExpiresIn) * time.Second)
	if err := os.MkdirAll(filepath.Dir(c.tokenPath), 0o700); err != nil {
		return err
	}
	out, _ := json.MarshalIndent(c.tok, "", "  ")
	return os.WriteFile(c.tokenPath, out, 0o600)
}

func (c *ytClient) doAuthJSON(ctx context.Context, method, fullURL string, reqBody any, respOut any) error {
	if err := c.loadAndEnsureToken(ctx); err != nil && c.tok.AccessToken == "" {
		return err
	}
	var bodyReader io.Reader
	if reqBody != nil {
		b, err := json.Marshal(reqBody)
		if err != nil {
			return err
		}
		bodyReader = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, fullURL, bodyReader)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.tok.AccessToken)
	if reqBody != nil {
		req.Header.Set("Content-Type", "application/json; charset=utf-8")
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		return fmt.Errorf("%s %s -> HTTP %d: %s", method, fullURL, resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	if respOut != nil && len(raw) > 0 {
		return json.Unmarshal(raw, respOut)
	}
	return nil
}

// ---------------------------------------------------------------------------
// YouTube Data API v3 Operations
// ---------------------------------------------------------------------------

func (c *ytClient) getAuthenticatedChannel(ctx context.Context) (channelSummary, error) {
	var res struct {
		Items []struct {
			ID      string `json:"id"`
			Snippet struct {
				Title     string `json:"title"`
				CustomURL string `json:"customUrl"`
			} `json:"snippet"`
		} `json:"items"`
	}
	u := c.apiBase + "/channels?part=snippet&mine=true"
	if err := c.doAuthJSON(ctx, http.MethodGet, u, nil, &res); err != nil {
		return channelSummary{}, err
	}
	if len(res.Items) == 0 {
		return channelSummary{}, errors.New("authenticated Google account has no YouTube channel")
	}
	return channelSummary{
		ID:        res.Items[0].ID,
		Title:     res.Items[0].Snippet.Title,
		CustomURL: res.Items[0].Snippet.CustomURL,
	}, nil
}

func (c *ytClient) findPlaylistByTitle(ctx context.Context, title string) (string, error) {
	var res struct {
		Items []struct {
			ID      string `json:"id"`
			Snippet struct {
				Title string `json:"title"`
			} `json:"snippet"`
		} `json:"items"`
	}
	u := c.apiBase + "/playlists?part=snippet&mine=true&maxResults=50"
	if err := c.doAuthJSON(ctx, http.MethodGet, u, nil, &res); err != nil {
		return "", err
	}
	for _, it := range res.Items {
		if strings.EqualFold(strings.TrimSpace(it.Snippet.Title), strings.TrimSpace(title)) {
			return it.ID, nil
		}
	}
	return "", nil
}

func (c *ytClient) createPlaylist(ctx context.Context, title, description, privacy string) (string, error) {
	payload := map[string]any{
		"snippet": map[string]any{
			"title":           title,
			"description":     description,
			"defaultLanguage": "en",
		},
		"status": map[string]any{
			"privacyStatus": privacy,
		},
	}
	var res struct {
		ID string `json:"id"`
	}
	u := c.apiBase + "/playlists?part=snippet,status"
	if err := c.doAuthJSON(ctx, http.MethodPost, u, payload, &res); err != nil {
		return "", err
	}
	return res.ID, nil
}

func (c *ytClient) listPlaylistItems(ctx context.Context, playlistID string) ([]playlistItemInfo, error) {
	var out []playlistItemInfo
	pageToken := ""
	for {
		u := fmt.Sprintf("%s/playlistItems?part=snippet&maxResults=50&playlistId=%s", c.apiBase, url.QueryEscape(playlistID))
		if pageToken != "" {
			u += "&pageToken=" + url.QueryEscape(pageToken)
		}
		var res struct {
			NextPageToken string `json:"nextPageToken"`
			Items         []struct {
				ID      string `json:"id"`
				Snippet struct {
					Position   int `json:"position"`
					ResourceID struct {
						VideoID string `json:"videoId"`
					} `json:"resourceId"`
				} `json:"snippet"`
			} `json:"items"`
		}
		if err := c.doAuthJSON(ctx, http.MethodGet, u, nil, &res); err != nil {
			return nil, err
		}
		for _, it := range res.Items {
			out = append(out, playlistItemInfo{
				ItemID:   it.ID,
				VideoID:  it.Snippet.ResourceID.VideoID,
				Position: it.Snippet.Position,
			})
		}
		if res.NextPageToken == "" {
			break
		}
		pageToken = res.NextPageToken
	}
	return out, nil
}

func (c *ytClient) insertPlaylistItem(ctx context.Context, playlistID, videoID string, position int) error {
	payload := map[string]any{
		"snippet": map[string]any{
			"playlistId": playlistID,
			"position":   position,
			"resourceId": map[string]any{
				"kind":    "youtube#video",
				"videoId": videoID,
			},
		},
	}
	u := c.apiBase + "/playlistItems?part=snippet"
	return c.doAuthJSON(ctx, http.MethodPost, u, payload, nil)
}

func (c *ytClient) deletePlaylistItem(ctx context.Context, playlistItemID string) error {
	u := c.apiBase + "/playlistItems?id=" + url.QueryEscape(playlistItemID)
	return c.doAuthJSON(ctx, http.MethodDelete, u, nil, nil)
}

func (c *ytClient) setVideoPrivacy(ctx context.Context, videoID, privacy string) error {
	payload := map[string]any{
		"id": videoID,
		"status": map[string]any{
			"privacyStatus":           privacy,
			"selfDeclaredMadeForKids": false,
		},
	}
	u := c.apiBase + "/videos?part=status"
	return c.doAuthJSON(ctx, http.MethodPut, u, payload, nil)
}

func (c *ytClient) uploadVideoResumable(ctx context.Context, mp4Path, title, description, privacy string) (string, error) {
	if err := c.loadAndEnsureToken(ctx); err != nil && c.tok.AccessToken == "" {
		return "", err
	}
	fi, err := os.Stat(mp4Path)
	if err != nil {
		return "", err
	}
	meta := map[string]any{
		"snippet": map[string]any{
			"title":                title,
			"description":          description,
			"categoryId":           "28", // Science & Technology
			"defaultLanguage":      "en",
			"defaultAudioLanguage": "en",
		},
		"status": map[string]any{
			"privacyStatus":           privacy,
			"selfDeclaredMadeForKids": false,
		},
	}
	metaBytes, err := json.Marshal(meta)
	if err != nil {
		return "", err
	}

	initURL := c.uploadBase + "/videos?uploadType=resumable&part=snippet,status"
	initReq, err := http.NewRequestWithContext(ctx, http.MethodPost, initURL, bytes.NewReader(metaBytes))
	if err != nil {
		return "", err
	}
	initReq.Header.Set("Authorization", "Bearer "+c.tok.AccessToken)
	initReq.Header.Set("Content-Type", "application/json; charset=UTF-8")
	initReq.Header.Set("X-Upload-Content-Length", fmt.Sprintf("%d", fi.Size()))
	initReq.Header.Set("X-Upload-Content-Type", "video/mp4")

	initResp, err := c.httpClient.Do(initReq)
	if err != nil {
		return "", err
	}
	initRaw, _ := io.ReadAll(initResp.Body)
	initResp.Body.Close()
	if initResp.StatusCode >= 300 {
		return "", fmt.Errorf("resumable init HTTP %d: %s", initResp.StatusCode, strings.TrimSpace(string(initRaw)))
	}
	uploadURL := initResp.Header.Get("Location")
	if uploadURL == "" {
		return "", errors.New("resumable init response missing Location header")
	}

	f, err := os.Open(mp4Path)
	if err != nil {
		return "", err
	}
	defer f.Close()

	putReq, err := http.NewRequestWithContext(ctx, http.MethodPut, uploadURL, f)
	if err != nil {
		return "", err
	}
	putReq.ContentLength = fi.Size()
	putReq.Header.Set("Content-Type", "video/mp4")

	putResp, err := c.httpClient.Do(putReq)
	if err != nil {
		return "", err
	}
	defer putResp.Body.Close()
	putRaw, _ := io.ReadAll(putResp.Body)
	if putResp.StatusCode >= 300 {
		return "", fmt.Errorf("video upload PUT HTTP %d: %s", putResp.StatusCode, strings.TrimSpace(string(putRaw)))
	}
	var uploaded struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(putRaw, &uploaded); err != nil {
		return "", fmt.Errorf("parse video upload response: %w", err)
	}
	if strings.TrimSpace(uploaded.ID) == "" {
		return "", errors.New("video upload succeeded without returning id")
	}
	return uploaded.ID, nil
}

func (c *ytClient) uploadThumbnail(ctx context.Context, videoID, pngPath string) error {
	if err := c.loadAndEnsureToken(ctx); err != nil && c.tok.AccessToken == "" {
		return err
	}
	fi, err := os.Stat(pngPath)
	if err != nil {
		return err
	}
	f, err := os.Open(pngPath)
	if err != nil {
		return err
	}
	defer f.Close()

	u := fmt.Sprintf("%s/thumbnails/set?uploadType=media&videoId=%s", c.uploadBase, url.QueryEscape(videoID))
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u, f)
	if err != nil {
		return err
	}
	req.ContentLength = fi.Size()
	req.Header.Set("Authorization", "Bearer "+c.tok.AccessToken)
	req.Header.Set("Content-Type", "image/png")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		return fmt.Errorf("thumbnails.set HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}
	return nil
}

type uploadedVideoEntry struct {
	VideoID string
	Title   string
}

func (c *ytClient) listChannelUploads(ctx context.Context) ([]uploadedVideoEntry, error) {
	var chRes struct {
		Items []struct {
			ContentDetails struct {
				RelatedPlaylists struct {
					Uploads string `json:"uploads"`
				} `json:"relatedPlaylists"`
			} `json:"contentDetails"`
		} `json:"items"`
	}
	u := c.apiBase + "/channels?part=contentDetails&mine=true"
	if err := c.doAuthJSON(ctx, http.MethodGet, u, nil, &chRes); err != nil {
		return nil, err
	}
	if len(chRes.Items) == 0 || chRes.Items[0].ContentDetails.RelatedPlaylists.Uploads == "" {
		return nil, errors.New("channel uploads playlist not found")
	}
	uploadsPL := chRes.Items[0].ContentDetails.RelatedPlaylists.Uploads

	var out []uploadedVideoEntry
	pageToken := ""
	for {
		plURL := fmt.Sprintf("%s/playlistItems?part=snippet&maxResults=50&playlistId=%s", c.apiBase, url.QueryEscape(uploadsPL))
		if pageToken != "" {
			plURL += "&pageToken=" + url.QueryEscape(pageToken)
		}
		var res struct {
			NextPageToken string `json:"nextPageToken"`
			Items         []struct {
				Snippet struct {
					Title      string `json:"title"`
					ResourceID struct {
						VideoID string `json:"videoId"`
					} `json:"resourceId"`
				} `json:"snippet"`
			} `json:"items"`
		}
		if err := c.doAuthJSON(ctx, http.MethodGet, plURL, nil, &res); err != nil {
			return nil, err
		}
		for _, it := range res.Items {
			out = append(out, uploadedVideoEntry{
				VideoID: it.Snippet.ResourceID.VideoID,
				Title:   it.Snippet.Title,
			})
		}
		if res.NextPageToken == "" {
			break
		}
		pageToken = res.NextPageToken
	}
	return out, nil
}

func (c *ytClient) updateVideoMetadataAndPrivacy(ctx context.Context, videoID, title, description, privacy string) error {
	payload := map[string]any{
		"id": videoID,
		"snippet": map[string]any{
			"title":                title,
			"description":          description,
			"categoryId":           "28",
			"defaultLanguage":      "en",
			"defaultAudioLanguage": "en",
		},
		"status": map[string]any{
			"privacyStatus":           privacy,
			"selfDeclaredMadeForKids": false,
		},
	}
	u := c.apiBase + "/videos?part=snippet,status"
	return c.doAuthJSON(ctx, http.MethodPut, u, payload, nil)
}

func executeAdoptDrafts(ctx context.Context, yc *ytClient, tutorialsDir, mediaDir, webOut, docsOut, privacy string) error {
	suite, err := tutorialspec.LoadSuite(tutorialsDir)
	if err != nil {
		return err
	}
	uploads, err := yc.listChannelUploads(ctx)
	if err != nil {
		return fmt.Errorf("list channel uploads: %w", err)
	}
	plID := strings.TrimSpace(suite.Channel.PlaylistID)
	if plID == "" {
		existingID, err := yc.findPlaylistByTitle(ctx, defaultPlaylistTitle)
		if err != nil {
			return err
		}
		if existingID != "" {
			plID = existingID
		} else {
			createdID, err := yc.createPlaylist(ctx, defaultPlaylistTitle, defaultPlaylistDesc, privacy)
			if err != nil {
				return err
			}
			plID = createdID
		}
		if err := saveCatalogPlaylist(tutorialsDir, plID); err != nil {
			return err
		}
	}
	existingPLItems, _ := yc.listPlaylistItems(ctx, plID)
	inPlaylist := make(map[string]bool, len(existingPLItems))
	for _, it := range existingPLItems {
		inPlaylist[it.VideoID] = true
	}

	norm := func(s string) string {
		s = strings.ToLower(strings.TrimSpace(s))
		s = strings.TrimSuffix(s, ".mp4")
		s = strings.ReplaceAll(s, "_", "-")
		s = strings.ReplaceAll(s, " ", "-")
		return s
	}

	adopted := 0
	for idx, v := range suite.Videos {
		stem := norm(v.OutputFile)
		wantTitle := BuildYouTubeTitle(v)
		var matchedID string
		if strings.TrimSpace(v.YouTubeVideoID) != "" {
			matchedID = strings.TrimSpace(v.YouTubeVideoID)
		} else {
			for _, up := range uploads {
				nt := norm(up.Title)
				if nt == stem || nt == norm(v.ID) || strings.EqualFold(strings.TrimSpace(up.Title), wantTitle) || strings.EqualFold(strings.TrimSpace(up.Title), v.Title) {
					matchedID = up.VideoID
					break
				}
			}
		}
		if matchedID == "" {
			fmt.Printf("[publish-youtube] [%d/%d] No uploaded draft matched %s (stem %q) — skipping\n", idx+1, len(suite.Videos), v.ID, stem)
			continue
		}
		desc := BuildYouTubeDescription(v)
		if err := yc.updateVideoMetadataAndPrivacy(ctx, matchedID, wantTitle, desc, privacy); err != nil {
			return fmt.Errorf("update video %s (%s): %w", v.ID, matchedID, err)
		}
		if strings.TrimSpace(v.ThumbnailFile) != "" {
			thumbPath := filepath.Join(mediaDir, v.ThumbnailFile)
			if _, err := os.Stat(thumbPath); err == nil {
				if tErr := yc.uploadThumbnail(ctx, matchedID, thumbPath); tErr != nil {
					fmt.Printf("[publish-youtube] Warning: thumbnail for %s (%s): %v\n", v.ID, matchedID, tErr)
				}
			}
		}
		if !inPlaylist[matchedID] {
			if err := yc.insertPlaylistItem(ctx, plID, matchedID, idx); err != nil {
				fmt.Printf("[publish-youtube] Warning: playlist insert for %s (%s): %v\n", v.ID, matchedID, err)
			} else {
				inPlaylist[matchedID] = true
			}
		}
		v.YouTubeVideoID = matchedID
		if err := tutorialspec.SaveVideo(tutorialsDir, v); err != nil {
			return err
		}
		adopted++
		fmt.Printf("[publish-youtube] [%d/%d] Adopted & configured %s -> https://youtu.be/%s\n", idx+1, len(suite.Videos), v.ID, matchedID)
	}
	fmt.Printf("[publish-youtube] Adopted %d/%d videos into %s\n", adopted, len(suite.Videos), plID)
	return tutorialspec.SyncPublicCatalogs(tutorialsDir, webOut, docsOut)
}

func openBrowser(u string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", u)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", u)
	default:
		cmd = exec.Command("xdg-open", u)
	}
	_ = cmd.Start()
}

func fatalf(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "[publish-youtube] ERROR: "+format+"\n", args...)
	os.Exit(1)
}
