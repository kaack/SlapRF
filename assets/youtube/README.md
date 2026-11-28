# SlapRF YouTube Channel Branding & Copy

Tracked source art, generated YouTube channel branding images, and channel metadata for the official `@SlapRF` YouTube channel.

## Files in `assets/youtube/`

| File | Dimensions | Purpose |
| :--- | :--- | :--- |
| `banner-waves-source.jpg` | `2752 x 1536` | Raw RF neon wave + perspective floor illustration |
| `title-card-reference.jpg` | `2752 x 1536` | Reference Gemini title card with 3D beveled SlapRF medallion |
| `title-card-backdrop.png` | `1920 x 1080` | Reusable TPDF-dithered title card and thumbnail backdrop (`cmd/build-tutorials`) |
| `slaprf-youtube-avatar.png` | `1024 x 1024` | Channel profile picture rendered from `web/icons/icon.svg` |
| `slaprf-youtube-banner.png` | `2560 x 1440` | Uploadable YouTube banner (`< 6 MB`) with C1-continuous wing taper |
| `preview-desktop-2560x423.png` | `2560 x 423` | Exact YouTube Desktop banner crop (`y = 508..931`) |
| `preview-mobile-1546x423.png` | `1546 x 423` | Exact YouTube Mobile safe-zone crop (`x = 507..2053`, `y = 508..931`) |

### Regenerating Channel Branding Assets

```bash
go run ./cmd/build-youtube-assets
```

---

## Channel Description

```text
Official video tutorials and hardware guides for SlapRF: open-source 5.8 GHz FPV drone lap timing, S1/S2/S3 section splits, and race control.

Run SlapRF on Windows, macOS, Linux, Android, iOS, or directly in your browser. Time laps with DIY ~$25 Seeed Studio XIAO ESP32-C5 timers (zero soldering), RotorHazard timers, or ImmersionRC LapRF 8-Way timers.

Each tutorial on this channel is under 5 minutes and walks step by step through practice sessions, multi-gate section splits, race formats, and firmware flashing.

Join the Community & Get Started:
- Discord Community: https://discord.gg/zNrV3auRss
- Documentation & Web Flasher: https://slaprf.app/docs/
- GitHub Repository (Source & Issues): https://github.com/kaack/SlapRF
- Download Latest Releases: https://github.com/kaack/SlapRF/releases/latest
- Try Live in Your Browser: https://slaprf.app
```

---

## Official Channel Links

| Link Title | URL |
| :--- | :--- |
| **Discord Community** | `https://discord.gg/zNrV3auRss` |
| **Documentation & Web Flasher** | `https://slaprf.app/docs/` |
| **GitHub Repository** | `https://github.com/kaack/SlapRF` |
| **Download Releases** | `https://github.com/kaack/SlapRF/releases/latest` |
| **Live Browser App** | `https://slaprf.app` |

---

## Playlists

1. **SlapRF Tutorials (Under 5 Minutes)**: Short step-by-step guides (under 5 minutes each) for using SlapRF across practice, race control, and DIY `5.8 GHz` gate hardware.
2. **Race Setup, Qualifying & Finals**: How to run Open Qualifiers, scheduled club qualifying rounds, fixed VTX heat lineups, and Bump-Up Mains in SlapRF.
