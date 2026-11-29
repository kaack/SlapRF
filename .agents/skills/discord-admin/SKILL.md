---
name: discord-admin
description: >-
  Manage the official SlapRF Discord community server (Guild ID 1573225738059124837, invite
  https://discord.gg/zNrV3auRss) via the SlapBot bot account (Application/User ID
  1573393823617515624) and Discord REST API v10. List categories and channels, create or update
  channels and topics, and post or pin server announcements without exposing bot tokens in Git.
  Activate whenever creating/editing Discord channels, posting release or community announcements,
  or administering the SlapRF Discord server.
---

# SlapRF Discord Server Administration (`SlapBot`)

Manage the official **SlapRF** Discord server headlessly through the `SlapBot` application and [`github.com/bwmarrin/discordgo`](https://github.com/bwmarrin/discordgo) in [main.go](./scripts/main.go) (isolated in its own `.agents/skills/discord-admin/scripts/go.mod` so SlapRF's root `go.mod` stays untouched).

---

## 1. Non-Secret Server & Bot Identifiers (Tracked in Git)

| Item | Value |
| :--- | :--- |
| **Discord Server Name** | `SlapRF` |
| **Guild ID (`guild_id`)** | `1573225738059124837` |
| **Rules Channel ID** | `1573226526063853679` (`#rules`) |
| **Public Invite URL** | `https://discord.gg/zNrV3auRss` |
| **Bot Account** | `SlapBot#2232` |
| **Bot Application / Client ID** | `1573393823617515624` |
| **Developer Portal (Bot Tab)** | `https://discord.com/developers/applications/1573393823617515624/bot` |
| **Bot OAuth2 Authorize URL** | `https://discord.com/oauth2/authorize?client_id=1573393823617515624&permissions=268561489&scope=bot` |

### Server Channel Map (`Text Channels`)

| Channel | Channel ID | Purpose |
| :--- | :--- | :--- |
| `#rules` | `1573226526063853679` | Server rules and verification gate |
| `#announcements` | `1573226493629300736` | Official SlapRF releases and news |
| `#general` | `1573225738952249397` | General FPV timing and community chat |
| `#help` | `1573226262112247808` | Setup, flashing, and troubleshooting support |
| `#hardware-builds` | `1573398194665160857` | XIAO ESP32-C5, PoE Bridge, and 3D enclosure builds |
| `#software-dev` | `1573226156843606046` | Go, TypeScript, firmware, and wire-protocol engineering |
| `#ux-ui-design` | `1576446818215006248` | User experience, race-day workflows, mockups, and UI design |
| `#spam-zone` | `1573226213101535403` | Off-topic and bot testing |

> **Security Rule:** Never commit `DISCORD_BOT_TOKEN` into the Git repository, commit messages, or tracked files. Always store the secret token exclusively in `~/.config/slaprf/discord.env` (`chmod 600`).

---

## 2. Local Credential Setup (`~/.config/slaprf/discord.env`)

On a new workstation, save the `SlapBot` token from `https://discord.com/developers/applications/1573393823617515624/bot` into `~/.config/slaprf/discord.env`:

```bash
mkdir -p ~/.config/slaprf
chmod 700 ~/.config/slaprf
printf 'DISCORD_BOT_TOKEN=<paste-slapbot-token>\n' > ~/.config/slaprf/discord.env
chmod 600 ~/.config/slaprf/discord.env
```

Verify connectivity and permissions:

```bash
go -C .agents/skills/discord-admin/scripts run . status
go -C .agents/skills/discord-admin/scripts run . list-channels
```

---

## 3. Common Server Administration Recipes

### Create a Channel Inside a Category
```bash
go -C .agents/skills/discord-admin/scripts run . create-channel \
  -name ux-ui-design \
  -category "Text Channels" \
  -topic "User experience, race-day workflows, layout mockups, and UI design discussions for SlapRF."
```

### Update a Channel's Topic, Name, or Position
```bash
go -C .agents/skills/discord-admin/scripts run . update-channel \
  -channel ux-ui-design \
  -position 5 \
  -topic "User experience, race-day workflows, layout mockups, and UI design discussions for SlapRF."
```

### Post (and Optionally Pin) a Message as `SlapBot`
```bash
go -C .agents/skills/discord-admin/scripts run . post-message \
  -channel ux-ui-design \
  -pin \
  -content "Use **#ux-ui-design** for user workflows, screen layouts, mockups, and race-director UX feedback. Keep Go/TypeScript/firmware code and protocol implementation details in **#software-dev**."
```

### Announce a Release in `#announcements` (Automatic via CI or Manual)
Formal GitHub Releases (`release: published`) automatically trigger `.github/workflows/discord-release.yml` using the `DISCORD_BOT_TOKEN` GitHub Actions repository secret. To preview (`-dry-run`) or post manually:
```bash
go -C .agents/skills/discord-admin/scripts run . announce-release \
  -tag v0.0.22 \
  -notes ../../../../docs/releases/v0.0.22.md \
  -dry-run
```
