---
title: AI Assistant & MCP Server
linkTitle: AI Assistant & MCP
weight: 7
---

SlapRF includes a built-in voice and chat **AI Assistant** on both desktop and mobile. Talk or type to manage pilots, channels, practice sessions, race brackets, timers, and screens hands-free.

If you prefer not to use the in-app assistant, desktop builds also include an **MCP server** so you can control SlapRF directly from external AI apps like **Antigravity**, **Claude**, or **Codex**.

## Desktop vs. Mobile

Desktop and mobile connect to AI differently:

| Platform | AI Backend | Sign-In | Audio Routing |
| :--- | :--- | :--- | :--- |
| **Desktop** | Local AI app (**Antigravity**, **Codex**, or **Claude Code**) | Existing app sign-in (no API key) | Separate **Output device** for AI and Announcer |
| **Mobile** | Cloud API (**Gemini**, **Claude**, or **OpenAI**) or **Apple Intelligence** | Your own API key (or on-device with no key on Apple) | Controlled by phone or tablet OS |
| **Browser Demo** | Hidden | None | System default |

> [!NOTE]
> Desktop builds use the AI app already installed on your computer and do not ask for API keys. Mobile builds use your own API key (or on-device Apple Intelligence on supported Apple devices).

---

## 1. Desktop Setup

On desktop, SlapRF uses local AI apps installed on your computer. You do not need an API key:

| Backend | App to Install | Free Tier | In-App Assistant | External MCP | Notes |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Gemini** | **Antigravity** (`agy`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Free with a Google account. |
| **Codex** | **ChatGPT** or **Codex** (`codex`) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Free with an OpenAI account. |
| **Claude Desktop** | **Claude Desktop** | {{< yes >}} | {{< no >}} | {{< yes >}} | Free Claude plan via **Settings -> MCP server**. |
| **Claude** | **Claude Code** (`claude`) | {{< no >}} | {{< yes >}} | {{< yes >}} | Requires a paid Claude plan. |

> [!TIP]
> For a free desktop **In-App AI Assistant** (`Ctrl+K`), install **Antigravity** (Gemini) or **Codex**. If you use a free **Claude** account, connect **Claude Desktop** under **Settings -> MCP server**.

### Steps

1. Install **Antigravity**, **Codex**, or **Claude Code** on your computer.
2. Open **Settings -> AI Assistant** (`#/setup/ai-assistant`) and turn on **AI Assistant**.
3. If more than one app is installed, select **Gemini**, **Claude**, or **Codex** under **AI Provider**.
4. Click **Sign in** to log in with your browser.
5. Under **Output device**, choose **Off (Text only)**, **System Default**, or your headset. Click **Detect** if your headset name does not appear yet.
6. Optional: Open **Settings -> Announcer -> Text to speech** and pick a separate **Output device** (such as your PA speakers) so AI replies stay on your headset while lap callouts play on the main speakers.
7. Choose your **Model** and **Reasoning effort** (`Low` for fast voice commands, higher for complex tournament brackets).

---

## 2. Mobile Setup

Phones and tablets cannot run desktop AI CLIs. On mobile, SlapRF connects directly to **Gemini**, **Claude**, or **OpenAI** using your own API key, or runs offline with **Apple Intelligence** on supported iPhones and iPads.

| Provider | Free Tier | Where to Get a Key | Notes |
| :--- | :---: | :--- | :--- |
| **Gemini** | {{< yes >}} | `aistudio.google.com/apikey` | Best free mobile option. **Automatic** picks `gemini-flash-lite-latest`. |
| **Claude** | {{< no >}} | `console.anthropic.com` | Connects directly to Anthropic. |
| **Codex (OpenAI)** | {{< no >}} | `platform.openai.com/api-keys` | Connects directly to OpenAI. |
| **Apple Intelligence** | {{< yes >}} | None (iOS / iPadOS) | Runs privately on-device on supported Apple hardware. |

### Steps

1. Open **Settings -> AI Assistant** (`#/setup/ai-assistant`) and turn on **AI Assistant**.
2. Toggle **Speak replies aloud** on or off. On mobile, your phone or tablet OS handles speaker vs. Bluetooth headset routing.
3. Select **Gemini**, **Claude**, **Codex**, or **Apple** under **AI Provider**.
4. Tap the provider card below to expand it and paste your API key. SlapRF saves it automatically to your local `slaprf.db` database.
   - Tap the eye icon to show or hide the saved key.
   - Tap `×` to clear the key.
5. Leave **Model** on **Automatic** (SlapRF discovers models available on your key) or choose a specific model.

> [!NOTE]
> Your API key stays on your device in `slaprf.db` and is sent only to the provider you chose.

---

## 3. Using the Voice Circle & Chat Window

Once enabled, SlapRF shows a floating circular microphone button. Drag it anywhere on screen.

- **Talk (`Ctrl+K` / `Cmd+K` on desktop, or tap on mobile)**: Tap once to start listening (red waveform with live transcript underneath). Stop speaking or tap again to send.
- **Thinking and retries**: A centered spinner shows while the assistant works. If a cloud model is temporarily busy (`503`, `429`, or `529`), SlapRF retries automatically and turns the spinner amber.
- **Cancel**: Tap the circle (or press `Ctrl+K`) while thinking, retrying, or speaking (blue waveform) to stop right away.
- **Spoken errors**: If a voice command fails after retries (busy model, rate limit, or invalid key), the assistant tells you aloud while showing the full error in the chat window.
- **Chat window (`Ctrl+Shift+K` / `Cmd+Shift+K`, or tap the chat icon)**: Type or dictate messages, tap `+` to start a new conversation, or tap the sliders icon to open **Settings -> AI Assistant**.

---

## 4. Control SlapRF from External AI Apps (MCP Server)

If you already work inside **Antigravity**, **Claude Desktop**, **Claude Code**, or **Codex**, you can control SlapRF directly from those apps on desktop without opening the in-app assistant.

Open **Settings -> MCP server** (`#/setup/mcp`):

1. Turn on **Local MCP server** (`http://127.0.0.1:8090/mcp`), or click **Copy URL**.
2. Under **Detected apps**, click **Connect** next to any installed app:

| Desktop App | Free Tier | Transport | What `Connect` Configures |
| :--- | :---: | :--- | :--- |
| **Antigravity** | {{< yes >}} | `HTTP · /mcp` | Registers `slaprf` in `~/.gemini/config/mcp_config.json`. |
| **OpenAI Codex** | {{< yes >}} | `HTTP · /mcp` | Registers `slaprf` in `~/.codex/config.toml`. |
| **Claude Desktop** | {{< yes >}} | `stdio · slaprf mcp` | Registers `slaprf mcp` in `claude_desktop_config.json`. Restart Claude Desktop once, then set tool permissions to **Always allow** under **Settings -> Connectors -> slaprf**. |
| **Claude Code** | {{< no >}} | `HTTP · /mcp` | Registers `slaprf` in `~/.claude.json` (paid Claude plan required). |

### Manual CLI Setup

SlapRF supports both **Streamable HTTP** (`http://127.0.0.1:8090/mcp`) and **local `stdio`** (`slaprf mcp`):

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

If HTTP Basic Authentication is enabled in **Settings -> Authentication**, pass `-auth user:pass` (or set `SLAPRF_MCP_AUTH=user:pass`) to `slaprf mcp`, or pass an `Authorization` header with the HTTP `/mcp` URL.

---

## 5. Standalone Agent Skill (`SKILL.md`)

When driving SlapRF from an external AI app, install the `slaprf` agent skill so the agent knows how to start the server, call tools, and edit brackets:

```bash
slaprf skill install
```

| Command | Purpose |
| :--- | :--- |
| `slaprf skill install -target antigravity` | Install into `~/.gemini/antigravity/skills/slaprf/SKILL.md`. |
| `slaprf skill install -target claude` | Install into `~/.claude/skills/slaprf/SKILL.md`. |
| `slaprf skill install -target codex` | Install into `~/.codex/skills/slaprf/SKILL.md`. |
| `slaprf skill install -dir <path>` | Write `SKILL.md` into a custom folder. |
| `slaprf skill print` | Print `SKILL.md` to `stdout`. |

You can also download [SKILL.md](../../skills/slaprf/SKILL.md) directly or fetch `GET /v1/specs/SKILL.md` from a running SlapRF server to upload into a **Claude Desktop** Project.
