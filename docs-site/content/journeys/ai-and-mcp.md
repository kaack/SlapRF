---
title: AI Assistant & MCP Server
linkTitle: AI Assistant & MCP
weight: 7
---

SlapRF includes a built-in voice and chat **AI Assistant** on both desktop (`Windows`, `macOS`, and `Linux`) and mobile (`Android`, `iOS`, and `iPadOS`), plus a local **Model Context Protocol (MCP)** server with 42 tools on desktop. Control pilots, channels, practice sessions, race brackets, heats, hardware links, and UI screens by voice or chat.

## Desktop vs. Mobile User Journeys

Desktop and mobile builds use different AI backends so each platform fits how you run SlapRF at the track:

| Platform | AI Assistant Backend | Authentication | Local MCP Server | Audio Output Routing |
| :--- | :--- | :--- | :---: | :--- |
| **Desktop** (`Windows`, `macOS`, `Linux`) | Installed local coding harness (**Antigravity**, **Codex**, or **Claude Code**) | Existing app/CLI subscription sign-in (no API key) | {{< yes >}} | Choose separate **Output device** (`setSinkId`) for AI Assistant and Race Announcer |
| **Mobile** (`Android`, `iOS`, `iPadOS`) | Cloud API (**Gemini**, **Claude**, or **OpenAI**) or **Apple Intelligence** (iOS/iPadOS) | Bring Your Own API Key (BYOK), or on-device with no key for Apple Intelligence | {{< no >}} | Phone or tablet OS controls speaker vs. Bluetooth headset routing |
| **Browser Demo** (`https://slaprf.app`) | Hidden | Not applicable | {{< no >}} | System default |

> [!NOTE]
> Desktop builds do not ask for API keys. Install **Antigravity**, **Codex**, or **Claude Code** on your computer to sign in with your existing account. Mobile builds use your own API key (or on-device Apple Intelligence on supported iOS/iPadOS devices) and run all 42 MCP tools directly inside the app.

---

## 1. Desktop User Journey (Local Coding Harnesses)

On Windows, macOS, and Linux, SlapRF detects local AI harnesses installed on your computer, including CLIs bundled inside desktop applications:

| Backend | Local App or CLI | Free Tier | In-App AI Assistant | External MCP Client | Notes |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Gemini** | **Antigravity** (`agy`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Free tier included with a Google account in Antigravity. |
| **Codex** | **ChatGPT Desktop** or **Codex** (`codex`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Free tier included with an OpenAI account. |
| **Claude Desktop** | **Claude Desktop** | {{< yes >}} | {{< no >}} | {{< yes >}} | Free Claude plan works via **Settings -> MCP server -> Claude Desktop**. |
| **Claude** | **Claude Code** (`claude`, standalone or bundled) | {{< no >}} | {{< yes >}} | {{< yes >}} | Requires a paid Claude subscription (Pro / Max) or API billing. |

> [!TIP]
> To use the desktop **In-App AI Assistant** (`Ctrl+K`) at zero cost, install **Antigravity** (Gemini) or **Codex**. If you use a free **Claude** account, connect **Claude Desktop** under **Settings -> MCP server**.

### Set Up Desktop AI Assistant

1. Install **Antigravity**, **Codex**, or **Claude Code** on your computer.
2. Open **Settings -> AI Assistant** (`#/setup/ai-assistant`).
3. Turn on the **AI Assistant** switch.
4. If two or more harnesses are installed, select **Gemini**, **Claude**, or **Codex** under **AI Provider**.
5. Click **Sign in with Gemini**, **Sign in with Claude**, or **Sign in with Codex** to authenticate in your browser.
6. Under **Output device**, select **Off (Text only)**, **System Default**, or a dedicated headset. Click **Detect** if your browser has not unlocked device names yet.
7. Optional: Open **Settings -> Announcer -> Text to speech** and pick a separate **Output device** (for example your PA speakers) so AI replies stay on your headset while lap callouts play on the flight-line speakers.
8. Select your **Model** and **Reasoning effort** (`Low` for fast live voice commands, higher for complex multi-stage bracket setup).

---

## 2. Mobile User Journey (`Android`, `iOS`, and `iPadOS`)

Mobile devices cannot run desktop coding CLIs. On Android, iOS, and iPadOS, SlapRF connects directly to your chosen cloud API with your own API key (BYOK), or runs on-device with **Apple Intelligence** on supported Apple devices. Every tool call executes in-process against SlapRF's local timing engine.

| Provider | Free Tier | Where to Get a Key | Notes |
| :--- | :---: | :--- | :--- |
| **Gemini** | {{< yes >}} | `aistudio.google.com/apikey` | Recommended zero-cost mobile option. **Automatic** selects `gemini-flash-lite-latest` for fast replies. |
| **Claude** | {{< no >}} | `console.anthropic.com` | Connects directly to the Anthropic Messages API. |
| **Codex (OpenAI)** | {{< no >}} | `platform.openai.com/api-keys` | Connects directly to the OpenAI API. |
| **Apple Intelligence** | {{< yes >}} | No key required (iOS / iPadOS) | Runs Apple's on-device FoundationModels Neural Engine privately offline on supported hardware. |

### Set Up Mobile AI Assistant

1. Open **Settings -> AI Assistant** (`#/setup/ai-assistant`).
2. Turn on the **AI Assistant** switch.
3. Toggle **Speak replies aloud** on or off. On mobile, your phone or tablet OS controls speaker vs. Bluetooth headset audio routing.
4. Select **Gemini**, **Claude**, **Codex**, or **Apple** under **AI Provider**.
5. Tap the provider card below to expand it and paste your API key into **API key**. SlapRF saves the key automatically into your local `slaprf.db` database.
   - Tap the eye icon to reveal or hide the saved key.
   - Tap the `×` icon to clear the saved key.
6. Leave **Model** on **Automatic** (SlapRF discovers models available on your key) or pick a specific model from the list.

> [!NOTE]
> Your API key stays on your device inside `slaprf.db` and is sent only to the provider you selected. Status polls (`/v1/ai/status`) return only a masked preview (for example `AIza••••1234`).

---

## 3. Voice Circle & Chat Window (Desktop & Mobile)

When AI Assistant is enabled and signed in (or has a saved API key), SlapRF shows a floating circular microphone button. Drag the circle anywhere on screen to reposition it.

- **Speak a command (`Ctrl+K` or `Cmd+K` on desktop, or tap the circle on mobile)**: Tap once to start listening. The circle displays a red recording waveform with a live transcript strip underneath. Stop speaking or tap again to send.
- **Thinking and busy-model retries**: While waiting for a reply, the circle shows a centered spinner. If a cloud model returns a temporary high-demand error (`503`, `429`, or `529`), SlapRF automatically retries and turns the spinner amber while showing the retry status in the chat window.
- **Stop an active reply**: While the assistant is thinking, retrying, or speaking back (blue waveform), tap the circle once (or press `Ctrl+K`) to cancel immediately.
- **Spoken error feedback**: If a voice request fails after retries (for example high demand, rate limit, or an invalid API key), the assistant speaks a short plain-language summary while showing the full error in the chat window.
- **Open the Chat Window (`Ctrl+Shift+K` / `Cmd+Shift+K` or tap the chat icon)**: Type commands, dictate into the text box before sending, tap `+` to start a new conversation, or tap the sliders icon to jump to **Settings -> AI Assistant**.

---

## 4. Desktop Local MCP Server (`Settings -> MCP server`)

On desktop builds (`Windows`, `macOS`, and `Linux`), open **Settings -> MCP server** (`#/setup/mcp`) to connect external AI apps to your running SlapRF instance:

1. Use the **Local MCP server** switch to start or stop `http://127.0.0.1:8090/mcp`, or click **Copy URL** to copy the endpoint.
2. Under **Detected apps**, click **Connect** or **Disconnect** next to any installed desktop client:

| Desktop App | Free Tier | Transport | What `Connect` Configures |
| :--- | :---: | :--- | :--- |
| **Antigravity** | {{< yes >}} | `HTTP · /mcp` | Registers `slaprf` in `~/.gemini/config/mcp_config.json` with 27 core timing and UI tools marked eager. |
| **OpenAI Codex** | {{< yes >}} | `HTTP · /mcp` | Registers `slaprf` in `~/.codex/config.toml` over Streamable HTTP. |
| **Claude Desktop** | {{< yes >}} | `stdio · slaprf mcp` | Registers `slaprf mcp` in `claude_desktop_config.json`. Restart Claude Desktop once after connecting, then open **Claude Desktop -> Settings -> Connectors -> slaprf** and set tool permissions to **Always allow**. |
| **Claude Code** | {{< no >}} | `HTTP · /mcp` | Registers `slaprf` in `~/.claude.json` over Streamable HTTP (paid Claude plan required). |

### MCP Transports & Manual CLI Setup

SlapRF supports two MCP transports at the same time:

| Transport | Endpoint or Command | Behavior |
| :--- | :--- | :--- |
| **Streamable HTTP** | `http://127.0.0.1:8090/mcp` | Connects directly to the running `slaprf` server over HTTP POST and SSE, including live browser UI navigation (`ui_control`). |
| **Local `stdio`** | `slaprf mcp` | Bridges `stdio` JSON-RPC to the live `http://127.0.0.1:8090/mcp` server when running, or opens `slaprf.db` directly when headless (`-standalone`). |

To register SlapRF from a terminal or over a LAN (`slaprf -lan`):

```bash
# Antigravity
agy mcp add slaprf http://127.0.0.1:8090/mcp

# Claude Code
claude mcp add --transport http slaprf http://127.0.0.1:8090/mcp

# OpenAI Codex
codex mcp add slaprf --url http://127.0.0.1:8090/mcp
```

For **Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "slaprf": {
      "command": "slaprf",
      "args": ["mcp"]
    }
  }
}
```

If HTTP Basic Authentication is enabled in **Settings -> Authentication**, pass `-auth user:pass` (or set `SLAPRF_MCP_AUTH=user:pass`) to `slaprf mcp`, or pass an `Authorization` header when registering the HTTP `/mcp` URL.

---

## 5. Standalone SlapRF Agent Skill (`SKILL.md`)

If you drive SlapRF directly from Antigravity, Claude Code, Claude Desktop, or Codex without using the in-app assistant, install the standalone `slaprf` agent skill. The skill documents how to check if `slaprf` is running, start the server, call MCP tools, inspect OpenAPI and AsyncAPI schemas, and edit multi-stage race brackets.

### Install with the `slaprf` CLI

Run one command to install `SKILL.md` into `~/.gemini/antigravity/skills/slaprf/SKILL.md`, `~/.claude/skills/slaprf/SKILL.md`, and `~/.codex/skills/slaprf/SKILL.md`:

```bash
slaprf skill install
```

| Command | Purpose |
| :--- | :--- |
| `slaprf skill install -target antigravity` | Install only into `~/.gemini/antigravity/skills/slaprf/SKILL.md`. |
| `slaprf skill install -target claude` | Install only into `~/.claude/skills/slaprf/SKILL.md`. |
| `slaprf skill install -target codex` | Install only into `~/.codex/skills/slaprf/SKILL.md`. |
| `slaprf skill install -dir <path>` | Write `SKILL.md` into a custom folder (for example `./.agents/skills/slaprf`). |
| `slaprf skill print` | Print `SKILL.md` to `stdout`. |

### Download `SKILL.md` Directly

Download [SKILL.md](../../skills/slaprf/SKILL.md) from this documentation site or fetch `GET /v1/specs/SKILL.md` from a running SlapRF server to upload it to a **Claude Desktop** Project.
