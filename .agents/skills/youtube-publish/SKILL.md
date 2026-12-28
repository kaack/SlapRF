---
name: youtube-publish
description: >-
  Publish, update, and replace SlapRF tutorial MP4s and custom Retina thumbnails on YouTube
  (@SlapRF) via cmd/publish-youtube using either (A) a visible desktop Chrome window over Chrome
  DevTools Protocol (-launch-chrome / -cdp http://127.0.0.1:9223, zero API quota limits) or
  (B) the official YouTube Data API v3 over OAuth 2.0 PKCE. Manages the ordered SlapRF Tutorials
  playlist, replaces superseded videos (upload new -> unlist old -> update video.json), and syncs
  web/docs catalogs. Activate whenever uploading, replacing, or auditing SlapRF videos on YouTube.
---

# Publishing & Updating SlapRF YouTube Tutorials (`cmd/publish-youtube`)

[main.go](../../cmd/publish-youtube/main.go) and [cdp_studio.go](../../cmd/publish-youtube/cdp_studio.go) (`go run ./cmd/publish-youtube`) support **two first-class publishing backends** so tutorials can be uploaded, thumbnailed, added to the **`SlapRF Tutorials`** playlist, and replaced cleanly without hitting Antigravity's embedded-webview upload sandbox:

1. **Mode A — Visible Desktop Chrome over CDP (`-launch-chrome` + `-cdp http://127.0.0.1:9223`)**:
   - Zero Google Cloud project setup and **zero `10,000`-unit/day API quota limits** (can publish 12+ videos + custom thumbnails in a single run).
   - Launches genuine desktop Chrome with a persistent profile (`~/.config/slaprf/chrome-youtube-profile`) and **no** `--enable-automation` flag so Google Sign-In works normally and stays logged in across sessions.
2. **Mode B — Official YouTube Data API v3 (`-auth` OAuth 2.0 PKCE)**:
   - Completely headless HTTP API uploads and replacements (`~1,700` quota units/video -> up to ~5 full video uploads/replacements per day on a free `10,000`-unit Google Cloud project).

---

## Mode A: Visible Desktop Chrome + CDP (`-cdp`)

### 1. Launch Persistent Desktop Chrome & Sign In Once
```bash
go run ./cmd/publish-youtube -launch-chrome
```
- Opens a normal desktop Chrome window at `https://studio.youtube.com` with remote debugging bound to `127.0.0.1:9223` and profile stored in `~/.config/slaprf/chrome-youtube-profile`.
- Sign in once to the Google account owning **`@SlapRF`** (if not already signed in from a previous run) and select the **SlapRF** channel.

### 2. Upload All Unpublished Tutorials (or One Specific Video) Over CDP
```bash
# Upload every tutorial in tutorials/catalog.json with an empty youtubeVideoId:
go run ./cmd/publish-youtube -cdp http://127.0.0.1:9223 -media-dir ./_tutorials

# Upload only one specific tutorial:
go run ./cmd/publish-youtube -cdp http://127.0.0.1:9223 -media-dir ./_tutorials -id <video-id>
```
For each video, `cmd/publish-youtube -cdp` attaches over CDP, uploads `<id>-tutorial.mp4` via `SetInputFiles`, fills the title and `0:00 Overview` chapter description, uploads `<id>-thumbnail.png` (skipping cleanly if phone verification for custom thumbnails is not yet unlocked), checks the **`SlapRF Tutorials`** playlist, marks `Not made for kids`, verifies `SAVE_OR_PUBLISH` + `PUBLIC` (`aria-checked="true"`), clicks `Publish`, confirms public visibility via YouTube's `oembed` endpoint (`HTTP 200`) so no upload stays stuck as a Studio Draft, writes the 11-char `youtubeVideoId` to `tutorials/<id>/video.json`, and syncs `web/src/data/tutorials.json` + `docs-site/data/tutorials.json`.

> **Post-Publish Incognito Check**: Always verify anonymous public playback and playlist visibility with `curl -sI "https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=<youtubeVideoId>&format=json"` (must return `HTTP/2 200`; `401`/`403` means the video is still a Draft or Private).

### 3. Replace an Updated Tutorial & Unlist the Old Version Over CDP
```bash
# 1. Re-render locally and get user approval:
go run ./cmd/build-tutorials -out ./_tutorials -id open-qualifier -update-timestamps

# 2. Upload the new version, mark the previous YouTube video Unlisted, and sync catalogs:
go run ./cmd/publish-youtube -cdp http://127.0.0.1:9223 -media-dir ./_tutorials -replace open-qualifier
```

### 4. Upload a Standalone Channel Video or Swap an Existing Thumbnail Over CDP
```bash
# Upload a standalone field demo or announcement video (.mp4 or .mov) outside tutorials/catalog.json:
go run ./cmd/publish-youtube \
  -cdp http://127.0.0.1:9223 \
  -video /path/to/demo.mov \
  -title "SlapRF Field Demo - Split Timing" \
  -description-file /path/to/description.txt \
  -thumbnail /path/to/thumbnail.jpg \
  -privacy public

# Update the custom thumbnail (< 2 MB .jpg or .png) on an already-published YouTube videoId:
go run ./cmd/publish-youtube \
  -cdp http://127.0.0.1:9223 \
  -set-thumbnail-video <11-char-videoId> \
  -thumbnail /path/to/thumbnail.jpg

# Update the description on an existing standalone YouTube videoId (preserves Public/Unlisted visibility):
go run ./cmd/publish-youtube \
  -cdp http://127.0.0.1:9223 \
  -set-description-video <11-char-videoId> \
  -description-file /path/to/description.txt

# Update visibility (public, unlisted, private) or finalize a Draft on an existing YouTube videoId:
go run ./cmd/publish-youtube \
  -cdp http://127.0.0.1:9223 \
  -set-privacy-video <11-char-videoId> \
  -privacy unlisted

# Sync BuildYouTubeDescription (Docs, GitHub, Discord links + chapters) across published catalog tutorials:
go run ./cmd/publish-youtube \
  -cdp http://127.0.0.1:9223 \
  -sync-descriptions
```

---

## Mode B: Headless YouTube Data API v3 (`OAuth 2.0 PKCE`)

### 1. One-Time Google Cloud Desktop OAuth Setup
1. In [Google Cloud Console](https://console.cloud.google.com/), enable **YouTube Data API v3**.
2. Configure **OAuth consent screen** (`External`, add your Gmail under **Test users**).
3. Create **Credentials** -> **OAuth client ID** -> **Desktop app**, and save the JSON to `~/.config/slaprf/youtube_client_secret.json`.
4. Run one-time PKCE login and pick **`@SlapRF`**:
   ```bash
   go run ./cmd/publish-youtube -auth
   ```

### 2. Publish, Check Status, Adopt Drafts, or Replace via API
```bash
# Preview titles & chapter timestamps without calling YouTube:
go run ./cmd/publish-youtube -media-dir ./_tutorials -dry-run

# Check channel & playlist sync status:
go run ./cmd/publish-youtube -status

# Publish new tutorials (up to ~5/day on default 10,000-unit quota):
go run ./cmd/publish-youtube -media-dir ./_tutorials

# Replace an updated tutorial (uploads new -> swaps playlist slot -> unlists old -> syncs catalogs):
go run ./cmd/publish-youtube -media-dir ./_tutorials -replace <video-id>

# Configure 6+ Studio draft uploads in bulk (~150 quota units/video):
go run ./cmd/publish-youtube -media-dir ./_tutorials -adopt-drafts
```
