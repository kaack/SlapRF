---
name: youtube-publish
description: >-
  Authenticate with the official YouTube Data API v3 over OAuth 2.0 PKCE, upload SlapRF tutorial
  MP4s and custom Retina thumbnails directly from the CLI (cmd/publish-youtube) without browser
  automation, manage the ordered SlapRF Tutorials playlist, and replace updated tutorial videos
  (upload new version, swap playlist position, unlist superseded video, and sync web/docs catalogs).
  Activate whenever uploading, replacing, or auditing SlapRF videos on YouTube (@SlapRF).
---

# Publishing & Updating SlapRF YouTube Tutorials (`cmd/publish-youtube`)

Use [main.go](../../cmd/publish-youtube/main.go) (`go run ./cmd/publish-youtube`) to publish new or updated tutorial videos directly to the `@SlapRF` YouTube channel via the **YouTube Data API v3** instead of driving YouTube Studio in a browser.

---

## 1. One-Time Google Cloud Desktop OAuth 2.0 Setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) under your Google account (`1ifpv`).
2. Create or select a project and enable **YouTube Data API v3** (`APIs & Services` -> `Library` -> `YouTube Data API v3` -> `Enable`).
3. Under `APIs & Services` -> `OAuth consent screen` (`Google Auth Platform`):
   - User Type: **External** (Testing mode is fine; add your `1ifpv` Gmail address under **Test users**).
   - Scopes: `.../auth/youtube` and `.../auth/youtube.upload`.
4. Under `APIs & Services` -> `Credentials` -> `+ Create Credentials` -> **OAuth client ID**:
   - Application type: **Desktop app**
   - Download the JSON file and save it to `~/.config/slaprf/youtube_client_secret.json` (or set `SLAPRF_YT_CLIENT_ID` and `SLAPRF_YT_CLIENT_SECRET`).
5. Run the one-time PKCE loopback login and select the **`@SlapRF`** channel when prompted:
   ```bash
   go run ./cmd/publish-youtube -auth
   ```
   - Verifies that the selected channel's handle matches `@SlapRF` (preventing accidental uploads to a personal channel) and caches the refresh token with `0600` permissions in `~/.config/slaprf/youtube_token.json`.

> [!NOTE]
> **Default YouTube Data API v3 Quota (`10,000` units/day)**:
> Each `videos.insert` upload costs `1,600` units + `50` (`thumbnails.set`) + `50` (`playlistItems.insert`) = **`1,700` units per video** (~5 video uploads/replacements per day on a free unverified project, resetting at midnight Pacific Time). That covers normal 1–5 video updates easily; only use YouTube Studio web upload if publishing 6+ brand-new videos in a single day without a quota extension.

---

## 2. Core CLI Commands

### Preview Titles, Chapters & Planned Actions (`-dry-run`)
```bash
go run ./cmd/publish-youtube -media-dir ./_tutorials -dry-run
go run ./cmd/publish-youtube -media-dir ./_tutorials -replace open-qualifier -dry-run
```

### Check Channel & Playlist Sync Status (`-status`)
```bash
go run ./cmd/publish-youtube -status
```

### Publish New Tutorials (`youtubeVideoId == ""`)
Uploads any video in [catalog.json](../../tutorials/catalog.json) that does not yet have a `youtubeVideoId`, sets its custom `*-thumbnail.png`, inserts it into the **`SlapRF Tutorials`** playlist at its catalog position, writes `youtubeVideoId` + `playlistId` + `playlistUrl`, and syncs `web/src/data/tutorials.json` and `docs-site/data/tutorials.json`:
```bash
# Publish all unpublished tutorials in catalog order:
go run ./cmd/publish-youtube -media-dir ./_tutorials

# Or publish one specific newly created tutorial:
go run ./cmd/publish-youtube -media-dir ./_tutorials -id <video-id>
```

### Bulk-Configure 6+ New Videos Without Hitting Daily Upload Quota (`-adopt-drafts`)
When publishing more than 5 brand-new videos in a single day on a default `10,000`-unit project, drag all `*-tutorial.mp4` files into YouTube Studio's `Upload videos` dialog as drafts (`0` API quota), then run `-adopt-drafts` (`~150` quota units/video) to set all titles, chapter descriptions, custom thumbnails, `Public` visibility, ordered `SlapRF Tutorials` playlist items, and `video.json` IDs automatically:
```bash
go run ./cmd/publish-youtube -media-dir ./_tutorials -adopt-drafts
```

### Replace an Updated Tutorial & Unlist the Old Version (`-replace <id>`)
Whenever a tutorial is re-recorded after UI or narration updates, re-render it first with `cmd/build-tutorials`, get user approval on the local MP4, and run `-replace`:
```bash
# 1. Re-render the updated tutorial locally and verify frames/audio:
go run ./cmd/build-tutorials -out ./_tutorials -id open-qualifier -update-timestamps

# 2. Upload the new MP4 + thumbnail, swap its exact slot in the SlapRF Tutorials playlist,
#    mark the previous YouTube video as "Unlisted", and sync tutorials/ + web/ + docs-site/:
go run ./cmd/publish-youtube -media-dir ./_tutorials -replace open-qualifier

# 3. Rebuild Hugo docs if deploying docs, run unit tests, and commit:
go run ./cmd/build-docs
go test ./cmd/publish-youtube/... ./internal/tutorialspec/... ./web/...
```
