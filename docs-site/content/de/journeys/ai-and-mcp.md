---
title: KI-Assistent & MCP-Server
linkTitle: KI-Assistent & MCP
weight: 7
audience: [practice_directors, race_directors]
---

SlapRF enthält auf Desktop und Mobilgeräten einen integrierten **KI-Assistenten** für Sprache und Chat. Verwalte Piloten, Kanäle, Trainingssessions, Turnierbäume, Timer und Ansichten freihändig per Sprache oder Text.

Wenn du lieber in externen KI-Tools arbeitest, enthalten die Desktop-Versionen zusätzlich einen **MCP-Server**, über den du SlapRF direkt aus **Antigravity**, **Claude** oder **Codex** steuerst.

## Desktop vs. Mobilgerät

Desktop- und Mobilversionen verbinden sich auf unterschiedliche Weise mit der KI:

| Plattform | KI-Backend | Anmeldung | Audioausgabe |
| :--- | :--- | :--- | :--- |
| **Desktop** | Lokaler Agent (**Antigravity**, **Codex** oder **Claude Code**) | Bestehendes Konto (kein API-Schlüssel) | Getrenntes **Ausgabegerät** für KI und Ansager |
| **Mobil** | Cloud-API (**Gemini**, **Claude** oder **ChatGPT**) | Eigener API-Schlüssel | Gesteuert durch Smartphone- oder Tablet-OS |
| **Browser-Demo** | Ausgeblendet | Keine | Systemstandard |

> [!NOTE]
> Desktop-Versionen nutzen den lokal auf deinem Computer installierten Agenten und benötigen keinen API-Schlüssel. Mobilversionen verwenden deinen eigenen API-Schlüssel.

---

## 1. Einrichtung am Desktop

Am Desktop verbindet sich SlapRF mit einem lokal installierten Agenten auf deinem Computer. Ein API-Schlüssel ist nicht erforderlich:

| Anbieter | Zu installierender Agent | Kostenloser Tarif | Integrierter Assistent | Externes MCP | Hinweise |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Gemini**<span class="doc-enclosure-sub">Google</span> | [Antigravity](https://antigravity.google) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Kostenlos mit einem Google-Konto. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Claude Desktop](https://claude.ai/download) | {{< yes >}} | {{< no >}} | {{< yes >}} | Kostenloser Claude-Tarif über **Einstellungen -> MCP-Server**. |
| **ChatGPT**<span class="doc-enclosure-sub">OpenAI</span> | [Codex](https://openai.com/codex/) | {{< no >}} | {{< yes >}} | {{< yes >}} | Erfordert ChatGPT Plus/Pro oder API-Abrechnung. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Claude Code](https://claude.com/product/claude-code) | {{< no >}} | {{< yes >}} | {{< yes >}} | Erfordert einen kostenpflichtigen Claude-Tarif oder API-Abrechnung. |

> [!TIP]
> Um den integrierten **KI-Assistenten** am Desktop kostenlos zu nutzen, installiere **Antigravity** und melde dich mit deinem Google-Konto an.

### Schritte

1. Installiere **Antigravity**, **Codex** oder **Claude Code** auf deinem Computer.
2. Öffne **Einstellungen -> KI-Assistent** (`#/setup/ai-assistant`) und aktiviere **KI-Assistent**.
3. Wenn mehrere Apps installiert sind, wähle unter **KI-Anbieter** zwischen **Gemini**, **Claude** oder **Codex**.
4. Klicke auf **Anmelden**, um dich im Browser einzuloggen.
5. Wähle unter **Ausgabegerät** die Option **Aus (nur Text)**, **Systemstandard** oder dein Headset. Klicke auf **Erkennen**, falls dein Headset noch nicht angezeigt wird.
6. Optional: Öffne **Einstellungen -> Ansager -> Sprachausgabe** und wähle ein separates **Ausgabegerät** (zum Beispiel die Streckenlautsprecher), damit KI-Antworten auf deinem Headset bleiben und Rundenansagen über die Hauptanlage laufen.
7. Wähle **Modell** und **Denkaufwand** (`Niedrig` für schnelle Sprachbefehle, höher für komplexe Turnierbäume).

---

## 2. Einrichtung auf Mobilgeräten

Smartphones und Tablets können keine Desktop-KI-CLIs ausführen. Auf Mobilgeräten verbindet sich SlapRF über deinen eigenen API-Schlüssel direkt mit **Gemini**, **Claude** oder **ChatGPT**.

| Anbieter | API-Schlüssel-Portal | Kostenloser Tarif | Hinweise |
| :--- | :--- | :---: | :--- |
| **Gemini**<span class="doc-enclosure-sub">Google</span> | [Google AI Studio](https://aistudio.google.com/apikey) | {{< yes >}} | Beste kostenlose Mobiloption. **Automatisch** wählt `gemini-flash-lite-latest`. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Anthropic Console](https://console.anthropic.com) | {{< no >}} | Verbindet sich direkt mit Anthropic. |
| **ChatGPT**<span class="doc-enclosure-sub">OpenAI</span> | [OpenAI Platform](https://platform.openai.com/api-keys) | {{< no >}} | Verbindet sich direkt mit OpenAI. |

### Schritte

1. Öffne **Einstellungen -> KI-Assistent** (`#/setup/ai-assistant`) und aktiviere **KI-Assistent**.
2. Schalte **Antworten vorlesen** ein oder aus. Auf Mobilgeräten regelt das Betriebssystem die Ausgabe zwischen Lautsprecher und Bluetooth-Headset.
3. Wähle unter **KI-Anbieter** zwischen **Gemini**, **Claude** oder **ChatGPT**.
4. Tippe auf die Anbieterkarte darunter, um sie aufzuklappen, und füge deinen API-Schlüssel ein. SlapRF speichert ihn automatisch in deiner lokalen Datenbank `slaprf.db`.
   - Tippe auf das Augensymbol, um den gespeicherten Schlüssel ein- oder auszublenden.
   - Tippe auf `×`, um den Schlüssel zu löschen.
5. Belasse **Modell** auf **Automatisch** (SlapRF erkennt die für deinen Schlüssel verfügbaren Modelle) oder wähle ein bestimmtes Modell.

> [!NOTE]
> Dein API-Schlüssel bleibt lokal auf deinem Gerät in `slaprf.db` gespeichert und wird ausschließlich an den gewählten Anbieter gesendet.

---

## 3. Sprachbutton & Chatfenster nutzen

Sobald der Assistent aktiviert ist, zeigt SlapRF einen schwebenden runden Mikrofonbutton an. Ziehe ihn an eine beliebige Stelle auf dem Bildschirm.

- **Sprechen (`Ctrl+K` / `Cmd+K` am Desktop oder Tippen auf Mobilgeräten)**: Tippe einmal, um zuzuhören (roter Signalverlauf mit Live-Transkript darunter). Höre auf zu sprechen oder tippe erneut, um abzusenden.
- **Verarbeitung und Wiederholungen**: Während der Assistent arbeitet, dreht sich ein Spinner in der Mitte. Ist ein Cloud-Modell kurzzeitig ausgelastet (`503`, `429` oder `529`), versucht es SlapRF automatisch erneut und färbt den Spinner gelb.
- **Abbrechen**: Tippe während der Verarbeitung, Wiederholung oder Sprachausgabe (blauer Signalverlauf) auf den Kreis (oder drücke `Ctrl+K`), um sofort abzubrechen.
- **Gesprochene Fehlermeldungen**: Schlägt ein Sprachbefehl nach mehreren Versuchen fehl (ausgelastetes Modell, Ratenlimit oder ungültiger Schlüssel), informiert dich der Assistent per Sprache und zeigt den vollständigen Fehler im Chatfenster an.
- **Chatfenster (`Ctrl+Shift+K` / `Cmd+Shift+K` oder Tippen auf das Chatsymbol)**: Schreibe oder diktiere Nachrichten, tippe auf `+` für ein neues Gespräch oder tippe auf das Reglersymbol, um **Einstellungen -> KI-Assistent** zu öffnen.

---

## 4. SlapRF aus externen KI-Apps steuern

Wenn du am Desktop bereits mit **Antigravity**, **Claude Desktop**, **Claude Code** oder **Codex** arbeitest, kannst du SlapRF direkt aus diesen Apps steuern.

Öffne **Einstellungen -> MCP-Server** (`#/setup/mcp`):

1. Aktiviere **Lokaler MCP-Server** (`http://127.0.0.1:8090/mcp`) oder klicke auf **URL kopieren**.
2. Klicke unter **Erkannte Apps** neben einer installierten App auf **Verbinden**:

| Desktop-App | Kostenloser Tarif | Transport | Was `Verbinden` einrichtet |
| :--- | :---: | :--- | :--- |
| **Antigravity** | {{< yes >}} | `HTTP` | Registriert `slaprf` in `~/.gemini/config/mcp_config.json`. |
| **Claude Desktop** | {{< yes >}} | `stdio` | Registriert `slaprf mcp` in `claude_desktop_config.json`. Starte Claude Desktop einmal neu und setze die Tool-Berechtigungen unter **Settings -> Connectors -> slaprf** auf **Always allow**. |
| **OpenAI Codex** | {{< no >}} | `HTTP` | Registriert `slaprf` in `~/.codex/config.toml` (erfordert ChatGPT Plus/Pro oder API-Abrechnung). |
| **Claude Code** | {{< no >}} | `HTTP` | Registriert `slaprf` in `~/.claude.json` (erfordert kostenpflichtigen Claude-Tarif). |

### Manuelle CLI-Einrichtung

SlapRF unterstützt sowohl **Streamable HTTP** (`http://127.0.0.1:8090/mcp`) als auch **lokales `stdio`** (`slaprf mcp`):

```bash
# Antigravity
agy mcp add slaprf http://127.0.0.1:8090/mcp

# Claude Code
claude mcp add --transport http slaprf http://127.0.0.1:8090/mcp

# OpenAI Codex
codex mcp add slaprf --url http://127.0.0.1:8090/mcp
```

Für **Claude Desktop** (`claude_desktop_config.json`):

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

Falls die HTTP-Basisauthentifizierung unter **Einstellungen -> Authentifizierung** aktiviert ist, übergib `-auth user:pass` (oder setze `SLAPRF_MCP_AUTH=user:pass`) an `slaprf mcp` oder sende einen `Authorization`-Header an die HTTP-URL `/mcp`.

---

## 5. Eigenständiger Agent-Skill (`SKILL.md`)

Ein **Skill** ist eine reine Markdown-Textdatei (`SKILL.md`), die in klarer Sprache erklärt, wie SlapRF aufgebaut ist, wie Ansichten und Rennabläufe strukturiert sind und welche Tools jede Aufgabe übernehmen. Wenn du SlapRF über einen externen KI-Agenten (Antigravity, Claude Desktop, Claude Code oder Codex) steuerst, ordnet der Agent deine Anfragen mithilfe des Skills direkt den passenden Tools zu.

### Schnellinstallation (In deinen KI-Agenten einfügen)

Füge diesen Prompt in **Antigravity**, **Claude Code**, **Codex** oder **Claude Desktop** ein, damit dein Agent den Skill automatisch installiert:

{{< prompt >}}
Installiere den SlapRF-Agent-Skill, damit du meinen SlapRF-Timer über MCP steuern kannst. Führe `slaprf skill install` aus, falls das SlapRF-CLI verfügbar ist, oder lade `SKILL.md` von `https://slaprf.app/docs/skills/slaprf/SKILL.md` (bzw. `http://127.0.0.1:8090/v1/specs/SKILL.md`) herunter und speichere die Datei in deinem Skills-Ordner.
{{< /prompt >}}

### Manuelle CLI-Installation

Um den Skill selbst über ein Terminal zu installieren, führe folgenden Befehl aus:

```bash
slaprf skill install
```

| Befehl | Funktion |
| :--- | :--- |
| `slaprf skill install -target antigravity` | Installiert nach `~/.gemini/antigravity/skills/slaprf/SKILL.md`. |
| `slaprf skill install -target claude` | Installiert nach `~/.claude/skills/slaprf/SKILL.md`. |
| `slaprf skill install -target codex` | Installiert nach `~/.codex/skills/slaprf/SKILL.md`. |
| `slaprf skill install -dir <path>` | Schreibt `SKILL.md` in einen benutzerdefinierten Ordner. |
| `slaprf skill print` | Gibt `SKILL.md` auf `stdout` aus. |

Alternativ kannst du [SKILL.md](/docs/skills/slaprf/SKILL.md) direkt herunterladen oder `GET /v1/specs/SKILL.md` von einem laufenden SlapRF-Server abrufen, um die Datei in ein **Claude Desktop**-Projekt hochzuladen.
