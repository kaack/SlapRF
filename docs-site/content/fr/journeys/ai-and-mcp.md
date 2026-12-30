---
title: Assistant IA et serveur MCP
linkTitle: Assistant IA et MCP
weight: 7
audience: [practice_directors, race_directors]
---

SlapRF intègre un **Assistant IA** vocal et textuel sur ordinateur et mobile. Parlez ou écrivez pour gérer les pilotes, les canaux, les sessions d'entraînement, les tableaux de course, les timers et les écrans en gardant les mains libres.

Si vous préférez passer par vos propres outils, les versions pour ordinateur incluent également un **serveur MCP** pour contrôler SlapRF directement depuis des applications IA externes comme **Antigravity**, **Claude** ou **Codex**.

## Ordinateur vs mobile

Les versions ordinateur et mobile se connectent à l'IA différemment :

| Plateforme | Moteur IA | Connexion | Routage audio |
| :--- | :--- | :--- | :--- |
| **Ordinateur** | Agent local (**Antigravity**, **Codex** ou **Claude Code**) | Compte existant (sans clé API) | **Périphérique de sortie** séparé pour l'IA et l'Annonceur |
| **Mobile** | API cloud (**Gemini**, **Claude** ou **ChatGPT**) | Votre propre clé API | Géré par le système du téléphone ou de la tablette |
| **Démo navigateur** | Masqué | Aucune | Par défaut du système |

> [!NOTE]
> Les versions ordinateur utilisent l'agent local déjà installé sur votre machine et ne demandent aucune clé API. Les versions mobiles utilisent votre propre clé API.

---

## 1. Configuration sur ordinateur

Sur ordinateur, SlapRF se connecte à un agent local installé sur votre machine. Aucune clé API n'est requise :

| Fournisseur | Agent à installer | Offre gratuite | Assistant intégré | MCP externe | Notes |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Gemini**<span class="doc-enclosure-sub">Google</span> | [Antigravity](https://antigravity.google) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Gratuit avec un compte Google. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Claude Desktop](https://claude.ai/download) | {{< yes >}} | {{< no >}} | {{< yes >}} | Offre gratuite Claude via **Réglages -> Serveur MCP**. |
| **ChatGPT**<span class="doc-enclosure-sub">OpenAI</span> | [Codex](https://openai.com/codex/) | {{< no >}} | {{< yes >}} | {{< yes >}} | Nécessite ChatGPT Plus/Pro ou une facturation API. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Claude Code](https://claude.com/product/claude-code) | {{< no >}} | {{< yes >}} | {{< yes >}} | Nécessite un abonnement Claude payant ou une facturation API. |

> [!TIP]
> Pour utiliser gratuitement l'**Assistant IA intégré** sur ordinateur, installez **Antigravity** et connectez-vous avec votre compte Google.

### Étapes

1. Installez **Antigravity**, **Codex** ou **Claude Code** sur votre ordinateur.
2. Ouvrez **Réglages -> Assistant IA** (`#/setup/ai-assistant`) et activez **Assistant IA**.
3. Si plusieurs applications sont installées, sélectionnez **Gemini**, **Claude** ou **Codex** dans **Fournisseur IA**.
4. Cliquez sur **Se connecter** pour vous authentifier dans votre navigateur.
5. Sous **Périphérique de sortie**, choisissez **Désactivé (texte seul)**, **Par défaut du système** ou votre casque. Cliquez sur **Détecter** si votre casque n'apparaît pas encore.
6. Facultatif : ouvrez **Réglages -> Annonceur -> Synthèse vocale** et choisissez un autre **Périphérique de sortie** (comme la sonorisation de piste) afin de garder les réponses de l'IA dans votre casque et les annonces de tours sur les haut-parleurs principaux.
7. Choisissez votre **Modèle** et le **Niveau de raisonnement** (`Faible` pour des commandes vocales rapides, plus élevé pour des tableaux de tournoi complexes).

---

## 2. Configuration sur mobile

Les téléphones et tablettes ne peuvent pas exécuter d'outils CLI de bureau. Sur mobile, SlapRF se connecte directement à **Gemini**, **Claude** ou **ChatGPT** avec votre propre clé API.

| Fournisseur | Portail de clés API | Offre gratuite | Notes |
| :--- | :--- | :---: | :--- |
| **Gemini**<span class="doc-enclosure-sub">Google</span> | [Google AI Studio](https://aistudio.google.com/apikey) | {{< yes >}} | Meilleure option gratuite sur mobile. **Automatique** sélectionne `gemini-flash-lite-latest`. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Anthropic Console](https://console.anthropic.com) | {{< no >}} | Connexion directe à Anthropic. |
| **ChatGPT**<span class="doc-enclosure-sub">OpenAI</span> | [OpenAI Platform](https://platform.openai.com/api-keys) | {{< no >}} | Connexion directe à OpenAI. |

### Étapes

1. Ouvrez **Réglages -> Assistant IA** (`#/setup/ai-assistant`) et activez **Assistant IA**.
2. Activez ou désactivez **Lire les réponses à voix haute**. Sur mobile, le système d'exploitation gère le routage entre le haut-parleur et un casque Bluetooth.
3. Sélectionnez **Gemini**, **Claude** ou **ChatGPT** dans **Fournisseur IA**.
4. Appuyez sur la carte du fournisseur ci-dessous pour la déplier et collez votre clé API. SlapRF l'enregistre automatiquement dans votre base de données locale `slaprf.db`.
   - Appuyez sur l'icône d'œil pour afficher ou masquer la clé enregistrée.
   - Appuyez sur `×` pour effacer la clé.
5. Laissez **Modèle** sur **Automatique** (SlapRF détecte les modèles disponibles sur votre clé) ou choisissez un modèle précis.

> [!NOTE]
> Votre clé API reste sur votre appareil dans `slaprf.db` et n'est envoyée qu'au fournisseur choisi.

---

## 3. Utiliser le bouton vocal et la fenêtre de chat

Une fois activé, SlapRF affiche un bouton microphone circulaire flottant. Faites-le glisser n'importe où à l'écran.

- **Parler (`Ctrl+K` / `Cmd+K` sur ordinateur, ou appui sur mobile)** : appuyez une fois pour lancer l'écoute (onde rouge avec transcription en direct en dessous). Arrêtez de parler ou appuyez à nouveau pour envoyer.
- **Traitement et nouvelles tentatives** : un indicateur tournant s'affiche pendant que l'assistant travaille. Si un modèle cloud est temporairement occupé (`503`, `429` ou `529`), SlapRF réessaie automatiquement et l'indicateur passe à l'ambre.
- **Annuler** : appuyez sur le cercle (ou sur `Ctrl+K`) pendant la réflexion, une nouvelle tentative ou la lecture vocale (onde bleue) pour interrompre immédiatement.
- **Erreurs vocales** : si une commande vocale échoue après plusieurs tentatives (modèle saturé, limite de débit ou clé invalide), l'assistant vous prévient à voix haute et affiche l'erreur complète dans la fenêtre de chat.
- **Fenêtre de chat (`Ctrl+Shift+K` / `Cmd+Shift+K`, ou appui sur l'icône de chat)** : saisissez ou dictez des messages, appuyez sur `+` pour démarrer une nouvelle conversation ou appuyez sur l'icône de curseurs pour ouvrir **Réglages -> Assistant IA**.

---

## 4. Contrôler SlapRF depuis des applications IA externes

Si vous travaillez déjà dans **Antigravity**, **Claude Desktop**, **Claude Code** ou **Codex**, vous pouvez piloter SlapRF directement depuis ces applications sur ordinateur.

Ouvrez **Réglages -> Serveur MCP** (`#/setup/mcp`) :

1. Activez **Serveur MCP local** (`http://127.0.0.1:8090/mcp`) ou cliquez sur **Copier l'URL**.
2. Sous **Applications détectées**, cliquez sur **Connecter** à côté d'une application installée :

| Application de bureau | Offre gratuite | Transport | Configuration effectuée par `Connecter` |
| :--- | :---: | :--- | :--- |
| **Antigravity** | {{< yes >}} | `HTTP` | Enregistre `slaprf` dans `~/.gemini/config/mcp_config.json`. |
| **Claude Desktop** | {{< yes >}} | `stdio` | Enregistre `slaprf mcp` dans `claude_desktop_config.json`. Redémarrez Claude Desktop une fois, puis réglez les autorisations sur **Toujours autoriser** dans **Settings -> Connectors -> slaprf**. |
| **OpenAI Codex** | {{< no >}} | `HTTP` | Enregistre `slaprf` dans `~/.codex/config.toml` (abonnement ChatGPT Plus/Pro ou facturation API requis). |
| **Claude Code** | {{< no >}} | `HTTP` | Enregistre `slaprf` dans `~/.claude.json` (abonnement Claude payant requis). |

### Configuration manuelle par CLI

SlapRF prend en charge **Streamable HTTP** (`http://127.0.0.1:8090/mcp`) et **`stdio` local** (`slaprf mcp`) :

```bash
# Antigravity
agy mcp add slaprf http://127.0.0.1:8090/mcp

# Claude Code
claude mcp add --transport http slaprf http://127.0.0.1:8090/mcp

# OpenAI Codex
codex mcp add slaprf --url http://127.0.0.1:8090/mcp
```

Pour **Claude Desktop** (`claude_desktop_config.json`) :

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

Si l'authentification HTTP Basic est activée dans **Réglages -> Authentification**, passez `-auth user:pass` (ou définissez `SLAPRF_MCP_AUTH=user:pass`) à `slaprf mcp`, ou envoyez un en-tête `Authorization` avec l'URL HTTP `/mcp`.

---

## 5. Skill autonome pour agent (`SKILL.md`)

Une **skill** est un fichier Markdown en texte brut (`SKILL.md`) qui décrit le fonctionnement de SlapRF, l'organisation de ses écrans et de ses formats de course, ainsi que les outils adaptés à chaque tâche. Lorsque vous pilotez SlapRF depuis un agent IA externe (Antigravity, Claude Desktop, Claude Code ou Codex), la skill permet à l'agent d'associer directement vos demandes en langage naturel aux bons outils.

### Installation rapide (à coller dans votre agent IA)

Collez cette invite dans **Antigravity**, **Claude Code**, **Codex** ou **Claude Desktop** pour laisser votre agent installer la skill :

{{< prompt >}}
Installe la skill d'agent SlapRF afin de savoir contrôler mon système de chronométrage SlapRF via MCP. Exécute `slaprf skill install` si le CLI SlapRF est disponible, ou télécharge `SKILL.md` depuis `https://slaprf.app/docs/skills/slaprf/SKILL.md` (ou `http://127.0.0.1:8090/v1/specs/SKILL.md`) et enregistre-le dans ton dossier de skills.
{{< /prompt >}}

### Installation manuelle par CLI

Pour installer la skill vous-même depuis un terminal, exécutez :

```bash
slaprf skill install
```

| Commande | Rôle |
| :--- | :--- |
| `slaprf skill install -target antigravity` | Installe dans `~/.gemini/antigravity/skills/slaprf/SKILL.md`. |
| `slaprf skill install -target claude` | Installe dans `~/.claude/skills/slaprf/SKILL.md`. |
| `slaprf skill install -target codex` | Installe dans `~/.codex/skills/slaprf/SKILL.md`. |
| `slaprf skill install -dir <path>` | Écrit `SKILL.md` dans un dossier personnalisé. |
| `slaprf skill print` | Affiche `SKILL.md` sur `stdout`. |

Vous pouvez aussi télécharger [SKILL.md](/docs/skills/slaprf/SKILL.md) directement ou appeler `GET /v1/specs/SKILL.md` sur un serveur SlapRF actif pour l'importer dans un projet **Claude Desktop**.
