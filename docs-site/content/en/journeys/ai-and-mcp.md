---
title: AI Assistant & MCP Server
linkTitle: AI Assistant & MCP
weight: 7
audience: [practice_directors, race_directors]
---

SlapRF includes a built-in voice and chat **AI Assistant** on both desktop and mobile. Talk or type to manage pilots, channels, practice sessions, race brackets, timers, and screens hands-free.

If you prefer not to use the in-app assistant, desktop builds also include an **MCP server** so you can control SlapRF directly from external AI apps like **Antigravity**, **Claude**, or **Codex**.

## Desktop vs. Mobile

Desktop and mobile connect to AI differently:

| Platform | AI Backend | Sign-In | Audio Routing |
| :--- | :--- | :--- | :--- |
| **Desktop** | Local agent harness (**Antigravity**, **Codex**, or **Claude Code**) | Existing account sign-in (no API key) | Separate **Output device** for AI and Announcer |
| **Mobile** | Cloud API (**Gemini**, **Claude**, or **ChatGPT**) | Your own API key | Controlled by phone or tablet OS |
| **Browser Demo** | Hidden | None | System default |

> [!NOTE]
> Desktop builds use the local agent harness already installed on your computer and do not ask for API keys. Mobile builds use your own API key.

---

## 1. Desktop Setup

On desktop, SlapRF connects to a local agent harness installed on your computer. You do not need an API key:

| Provider | Harness to Install | Free Tier | In-App Assistant | External MCP | Notes |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Gemini**<span class="doc-enclosure-sub">Google</span> | [Antigravity](https://antigravity.google) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Free with a Google account. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Claude Desktop](https://claude.ai/download) | {{< yes >}} | {{< no >}} | {{< yes >}} | Free Claude plan via **Settings -> MCP server**. |
| **ChatGPT**<span class="doc-enclosure-sub">OpenAI</span> | [Codex](https://openai.com/codex/) | {{< no >}} | {{< yes >}} | {{< yes >}} | Requires ChatGPT Plus/Pro or API billing. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Claude Code](https://claude.com/product/claude-code) | {{< no >}} | {{< yes >}} | {{< yes >}} | Requires a paid Claude plan or API billing. |

> [!TIP]
> To use the desktop **In-App AI Assistant** for free, install **Antigravity** and sign in with your Google account.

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

Phones and tablets cannot run desktop AI CLIs. On mobile, SlapRF connects directly to **Gemini**, **Claude**, or **ChatGPT** using your own API key.

| Provider | API Key Portal | Free Tier | Notes |
| :--- | :--- | :---: | :--- |
| **Gemini**<span class="doc-enclosure-sub">Google</span> | [Google AI Studio](https://aistudio.google.com/apikey) | {{< yes >}} | Best free mobile option. **Automatic** picks `gemini-flash-lite-latest`. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Anthropic Console](https://console.anthropic.com) | {{< no >}} | Connects directly to Anthropic. |
| **ChatGPT**<span class="doc-enclosure-sub">OpenAI</span> | [OpenAI Platform](https://platform.openai.com/api-keys) | {{< no >}} | Connects directly to OpenAI. |

### Steps

1. Open **Settings -> AI Assistant** (`#/setup/ai-assistant`) and turn on **AI Assistant**.
2. Toggle **Speak replies aloud** on or off. On mobile, your phone or tablet OS handles speaker vs. Bluetooth headset routing.
3. Select **Gemini**, **Claude**, or **ChatGPT** under **AI Provider**.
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

## 4. Control SlapRF from External AI Apps

If you already work inside **Antigravity**, **Claude Desktop**, **Claude Code**, or **Codex**, you can control SlapRF directly from those apps on desktop without opening the in-app assistant.

Open **Settings -> MCP server** (`#/setup/mcp`):

1. Turn on **Local MCP server** (`http://127.0.0.1:8090/mcp`), or click **Copy URL**.
2. Under **Detected apps**, click **Connect** next to any installed app:

| Desktop App | Free Tier | Transport | What `Connect` Configures |
| :--- | :---: | :--- | :--- |
| **Antigravity** | {{< yes >}} | `HTTP` | Registers `slaprf` in `~/.gemini/config/mcp_config.json`. |
| **Claude Desktop** | {{< yes >}} | `stdio` | Registers `slaprf mcp` in `claude_desktop_config.json`. Restart Claude Desktop once, then set tool permissions to **Always allow** under **Settings -> Connectors -> slaprf**. |
| **OpenAI Codex** | {{< no >}} | `HTTP` | Registers `slaprf` in `~/.codex/config.toml` (paid ChatGPT Plus/Pro or API billing required). |
| **Claude Code** | {{< no >}} | `HTTP` | Registers `slaprf` in `~/.claude.json` (paid Claude plan required). |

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

A **skill** is a plain text Markdown file (`SKILL.md`) that explains in everyday language how SlapRF works, how its screens and race workflows are organized, and which tools handle each task. When you control SlapRF from an external AI agent (Antigravity, Claude Desktop, Claude Code, or Codex), the skill helps the agent match your plain-English requests to the right tools instead of guessing.

### Quick Install (Paste into Your AI Agent)

Paste this prompt into **Antigravity**, **Claude Code**, **Codex**, or **Claude Desktop** and let your agent install the skill for you:

{{< prompt >}}
Install the SlapRF agent skill so you know how to control my SlapRF lap timer via MCP. Run `slaprf skill install` if the SlapRF CLI is available, or download `SKILL.md` from `https://slaprf.app/docs/skills/slaprf/SKILL.md` (or `http://127.0.0.1:8090/v1/specs/SKILL.md`) and save it in your skills folder.
{{< /prompt >}}

### Manual CLI Install

If you prefer to install the skill yourself from a terminal, run:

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
