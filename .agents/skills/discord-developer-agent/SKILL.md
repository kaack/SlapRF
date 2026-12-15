---
name: discord-developer-agent
description: >-
  Human-in-the-loop Discord inbox and reply workflow for the SlapRF Developer Agent bot account
  (Guild ID 1573225738059124837). Scan channels for bot mentions or replies, summarize community
  feedback for OneEyeFPV's review, and post user-approved quote-replies with screenshots or MP4
  evidence clips via Discord REST API v10. LLM-agnostic across any coding agent. Activate whenever
  checking messages sent to the developer agent bot or posting approved replies on Discord.
---

# SlapRF Discord Developer Agent (Human-in-the-Loop)

Review community feedback sent to the dedicated **Developer Agent** bot on the official **SlapRF** Discord server and post approved replies via [`scripts/main.go`](./scripts/main.go) (isolated in its own `go.mod` so SlapRF's root `go.mod` stays untouched).

---

## 1. Strict Human-in-the-Loop Guardrails

1. **Never act autonomously**: Never run an always-on listener/daemon, never auto-reply to Discord messages, and never modify code or post to Discord solely because a community member tagged the bot.
2. **Always review first**: When asked to check the inbox, summarize every new mention/reply (author, channel, message ID, request, attachments) and wait for **OneEyeFPV** to decide which items to act on, defer, or ignore.
3. **Always draft before posting**: Before calling `reply`, show the exact draft message (and any attached screenshots/videos) to **OneEyeFPV** and wait for explicit approval.
4. **Persona & tone**:
   - Speak clearly as the coding agent acting on behalf of **OneEyeFPV** in first person (`I`), never `"we"`.
   - Use native Discord `<@userID>` mentions (from `inbox` output) and `-reply-to <messageId>` quote-replies so the requester gets notified.
   - Keep replies concise, direct, and free of em-dashes (`—`) or AI-slop filler.
5. **Secret hygiene**: Never commit `DISCORD_DEV_AGENT_TOKEN` to Git or print it in chat/logs. Store it exclusively in `~/.config/slaprf/discord-dev-agent.env` (`chmod 600`).

---

## 2. Non-Secret Bot Identifiers

| Item | Value |
| :--- | :--- |
| **Discord Server** | `SlapRF` (`1573225738059124837`) |
| **Current Bot Display Name** | `Google Antigravity` |
| **Application / Client ID** | `1582521930861514774` |
| **Developer Portal (Bot Tab)** | `https://discord.com/developers/applications/1582521930861514774/bot` |
| **Bot OAuth2 Authorize URL** | `https://discord.com/oauth2/authorize?client_id=1582521930861514774&permissions=274878008384&scope=bot` |
| **Permissions Bitmask** | `274878008384` (`View Channels`, `Read Message History`, `Send Messages`, `Send Messages in Threads`, `Attach Files`, `Add Reactions`) |
| **Privileged Intents** | `Message Content Intent` enabled; `Public Bot` disabled |

---

## 3. Local Credential Setup (`~/.config/slaprf/discord-dev-agent.env`)

```bash
mkdir -p ~/.config/slaprf && chmod 700 ~/.config/slaprf
printf 'DISCORD_DEV_AGENT_TOKEN=<paste-bot-token>\n' > ~/.config/slaprf/discord-dev-agent.env
chmod 600 ~/.config/slaprf/discord-dev-agent.env
```

Verify connectivity:

```bash
go -C .agents/skills/discord-developer-agent/scripts run . status
```

---

## 4. Common Recipes

### Scan for New Mentions & Replies (Review Queue)
```bash
go -C .agents/skills/discord-developer-agent/scripts run . inbox
```

Include previously reviewed messages (`-all`) or advance the local watermark (`~/.config/slaprf/discord-dev-agent-inbox.json`) after OneEyeFPV finishes reviewing (`-mark-seen`):
```bash
go -C .agents/skills/discord-developer-agent/scripts run . inbox -mark-seen
```

### Read Context Around a Channel Thread
```bash
go -C .agents/skills/discord-developer-agent/scripts run . read -channel software-dev -limit 20
```

### Post an Approved Quote-Reply (with Optional Video/Screenshot)
Always preview with `-dry-run` or get explicit user approval on the exact text first:
```bash
go -C .agents/skills/discord-developer-agent/scripts run . reply \
  -channel software-dev \
  -reply-to 1234567890123456789 \
  -content "Hey <@USER_ID>, ..." \
  -file /absolute/path/to/evidence.mp4
```
