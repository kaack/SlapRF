---
title: Asistente IA y servidor MCP
linkTitle: Asistente IA y MCP
weight: 7
audience: [practice_directors, race_directors]
---

SlapRF incluye un **Asistente IA** integrado por voz y chat en escritorio y dispositivos móviles. Habla o escribe para gestionar pilotos, canales, sesiones de práctica, brackets de carrera, timers y pantallas sin usar las manos.

Si prefieres trabajar desde herramientas externas, las versiones de escritorio también incluyen un **servidor MCP** para controlar SlapRF directamente desde **Antigravity**, **Claude** o **Codex**.

## Escritorio vs. móvil

Las versiones de escritorio y móvil se conectan a la IA de forma distinta:

| Plataforma | Motor de IA | Inicio de sesión | Salida de audio |
| :--- | :--- | :--- | :--- |
| **Escritorio** | Agente local (**Antigravity**, **Codex** o **Claude Code**) | Cuenta existente (sin clave API) | **Dispositivo de salida** independiente para IA y Locutor |
| **Móvil** | API en la nube (**Gemini**, **Claude** o **ChatGPT**) | Tu propia clave API | Gestionada por el sistema del teléfono o tablet |
| **Demo en navegador** | Oculto | Ninguno | Predeterminado del sistema |

> [!NOTE]
> Las versiones de escritorio usan el agente local instalado en tu ordenador y no piden claves API. Las versiones móviles usan tu propia clave API.

---

## 1. Configuración en escritorio

En escritorio, SlapRF se conecta a un agente local instalado en tu ordenador. No necesitas una clave API:

| Proveedor | Agente a instalar | Plan gratuito | Asistente integrado | MCP externo | Notas |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Gemini**<span class="doc-enclosure-sub">Google</span> | [Antigravity](https://antigravity.google) | {{< yes >}} | {{< yes >}} | {{< yes >}} | Gratuito con una cuenta de Google. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Claude Desktop](https://claude.ai/download) | {{< yes >}} | {{< no >}} | {{< yes >}} | Plan gratuito de Claude mediante **Ajustes -> Servidor MCP**. |
| **ChatGPT**<span class="doc-enclosure-sub">OpenAI</span> | [Codex](https://openai.com/codex/) | {{< no >}} | {{< yes >}} | {{< yes >}} | Requiere ChatGPT Plus/Pro o facturación por API. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Claude Code](https://claude.com/product/claude-code) | {{< no >}} | {{< yes >}} | {{< yes >}} | Requiere un plan de pago de Claude o facturación por API. |

> [!TIP]
> Para usar el **Asistente IA integrado** de forma gratuita en escritorio, instala **Antigravity** e inicia sesión con tu cuenta de Google.

### Pasos

1. Instala **Antigravity**, **Codex** o **Claude Code** en tu ordenador.
2. Abre **Ajustes -> Asistente IA** (`#/setup/ai-assistant`) y activa **Asistente IA**.
3. Si tienes más de una aplicación instalada, selecciona **Gemini**, **Claude** o **Codex** en **Proveedor de IA**.
4. Haz clic en **Iniciar sesión** para autenticarte en tu navegador.
5. En **Dispositivo de salida**, elige **Desactivado (solo texto)**, **Predeterminado del sistema** o tus auriculares. Si tus auriculares aún no aparecen, haz clic en **Detectar**.
6. Opcional: abre **Ajustes -> Locutor -> Texto a voz** y elige otro **Dispositivo de salida** (por ejemplo, la megafonía de pista) para escuchar las respuestas de la IA en tus auriculares y los anuncios de vueltas por los altavoces principales.
7. Elige tu **Modelo** y **Nivel de razonamiento** (`Bajo` para comandos de voz rápidos, más alto para brackets complejos).

---

## 2. Configuración en móvil

Los teléfonos y tablets no ejecutan agentes CLI de escritorio. En móvil, SlapRF se conecta directamente a **Gemini**, **Claude** o **ChatGPT** con tu propia clave API.

| Proveedor | Portal de claves API | Plan gratuito | Notas |
| :--- | :--- | :---: | :--- |
| **Gemini**<span class="doc-enclosure-sub">Google</span> | [Google AI Studio](https://aistudio.google.com/apikey) | {{< yes >}} | Mejor opción gratuita en móvil. **Automático** selecciona `gemini-flash-lite-latest`. |
| **Claude**<span class="doc-enclosure-sub">Anthropic</span> | [Anthropic Console](https://console.anthropic.com) | {{< no >}} | Conecta directamente con Anthropic. |
| **ChatGPT**<span class="doc-enclosure-sub">OpenAI</span> | [OpenAI Platform](https://platform.openai.com/api-keys) | {{< no >}} | Conecta directamente con OpenAI. |

### Pasos

1. Abre **Ajustes -> Asistente IA** (`#/setup/ai-assistant`) y activa **Asistente IA**.
2. Activa o desactiva **Leer respuestas en voz alta**. En móvil, el sistema operativo gestiona el audio entre el altavoz y los auriculares Bluetooth.
3. Selecciona **Gemini**, **Claude** o **ChatGPT** en **Proveedor de IA**.
4. Toca la tarjeta del proveedor para desplegarla y pega tu clave API. SlapRF la guarda automáticamente en tu base de datos local `slaprf.db`.
   - Toca el icono del ojo para mostrar u ocultar la clave guardada.
   - Toca `×` para borrar la clave.
5. Deja **Modelo** en **Automático** (SlapRF detecta los modelos disponibles en tu clave) o selecciona un modelo específico.

> [!NOTE]
> Tu clave API permanece en tu dispositivo dentro de `slaprf.db` y solo se envía al proveedor seleccionado.

---

## 3. Uso del botón de voz y la ventana de chat

Una vez activado, SlapRF muestra un botón circular flotante con un micrófono. Arrástralo a cualquier parte de la pantalla.

- **Hablar (`Ctrl+K` / `Cmd+K` en escritorio, o tocar en móvil)**: toca una vez para empezar a escuchar (forma de onda roja con transcripción en vivo debajo). Deja de hablar o toca de nuevo para enviar.
- **Procesamiento y reintentos**: un indicador giratorio aparece mientras el asistente trabaja. Si un modelo en la nube está ocupado (`503`, `429` o `529`), SlapRF reintenta automáticamente y cambia el indicador a ámbar.
- **Cancelar**: toca el círculo (o pulsa `Ctrl+K`) mientras procesa, reintenta o habla (forma de onda azul) para detenerlo al instante.
- **Errores hablados**: si un comando de voz falla tras los reintentos (modelo saturado, límite de cuota o clave inválida), el asistente te avisa en voz alta y muestra el error completo en el chat.
- **Ventana de chat (`Ctrl+Shift+K` / `Cmd+Shift+K`, o tocar el icono de chat)**: escribe o dicta mensajes, toca `+` para iniciar una nueva conversación o toca el icono de ajustes para abrir **Ajustes -> Asistente IA**.

---

## 4. Controlar SlapRF desde aplicaciones externas de IA

Si ya trabajas en **Antigravity**, **Claude Desktop**, **Claude Code** o **Codex**, puedes controlar SlapRF directamente desde esas aplicaciones en escritorio.

Abre **Ajustes -> Servidor MCP** (`#/setup/mcp`):

1. Activa **Servidor MCP local** (`http://127.0.0.1:8090/mcp`) o haz clic en **Copiar URL**.
2. En **Aplicaciones detectadas**, haz clic en **Conectar** junto a cualquier aplicación instalada:

| Aplicación de escritorio | Plan gratuito | Transporte | Qué configura `Conectar` |
| :--- | :---: | :--- | :--- |
| **Antigravity** | {{< yes >}} | `HTTP` | Registra `slaprf` en `~/.gemini/config/mcp_config.json`. |
| **Claude Desktop** | {{< yes >}} | `stdio` | Registra `slaprf mcp` en `claude_desktop_config.json`. Reinicia Claude Desktop una vez y cambia los permisos a **Permitir siempre** en **Settings -> Connectors -> slaprf**. |
| **OpenAI Codex** | {{< no >}} | `HTTP` | Registra `slaprf` en `~/.codex/config.toml` (requiere ChatGPT Plus/Pro o facturación por API). |
| **Claude Code** | {{< no >}} | `HTTP` | Registra `slaprf` en `~/.claude.json` (requiere plan de pago de Claude). |

### Configuración manual por CLI

SlapRF admite tanto **Streamable HTTP** (`http://127.0.0.1:8090/mcp`) como **`stdio` local** (`slaprf mcp`):

```bash
# Antigravity
agy mcp add slaprf http://127.0.0.1:8090/mcp

# Claude Code
claude mcp add --transport http slaprf http://127.0.0.1:8090/mcp

# OpenAI Codex
codex mcp add slaprf --url http://127.0.0.1:8090/mcp
```

Para **Claude Desktop** (`claude_desktop_config.json`):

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

Si la autenticación básica HTTP está activada en **Ajustes -> Autenticación**, pasa `-auth user:pass` (o define `SLAPRF_MCP_AUTH=user:pass`) a `slaprf mcp`, o envía una cabecera `Authorization` con la URL HTTP `/mcp`.

---

## 5. Skill autónoma para agentes (`SKILL.md`)

Una **skill** es un archivo Markdown de texto plano (`SKILL.md`) que explica cómo funciona SlapRF, cómo se organizan sus pantallas y flujos de carrera, y qué herramientas resuelven cada tarea. Al controlar SlapRF desde un agente externo (Antigravity, Claude Desktop, Claude Code o Codex), la skill ayuda al agente a elegir las herramientas exactas para tus peticiones en lenguaje natural.

### Instalación rápida (pegar en tu agente de IA)

Pega este prompt en **Antigravity**, **Claude Code**, **Codex** o **Claude Desktop** para que el agente instale la skill por ti:

{{< prompt >}}
Instala la skill de agente de SlapRF para saber cómo controlar mi sistema de cronometraje SlapRF mediante MCP. Ejecuta `slaprf skill install` si el CLI de SlapRF está disponible, o descarga `SKILL.md` desde `https://slaprf.app/docs/skills/slaprf/SKILL.md` (o `http://127.0.0.1:8090/v1/specs/SKILL.md`) y guárdalo en tu carpeta de skills.
{{< /prompt >}}

### Instalación manual por CLI

Para instalar la skill directamente desde una terminal, ejecuta:

```bash
slaprf skill install
```

| Comando | Función |
| :--- | :--- |
| `slaprf skill install -target antigravity` | Instala en `~/.gemini/antigravity/skills/slaprf/SKILL.md`. |
| `slaprf skill install -target claude` | Instala en `~/.claude/skills/slaprf/SKILL.md`. |
| `slaprf skill install -target codex` | Instala en `~/.codex/skills/slaprf/SKILL.md`. |
| `slaprf skill install -dir <path>` | Escribe `SKILL.md` en una carpeta personalizada. |
| `slaprf skill print` | Imprime `SKILL.md` en `stdout`. |

También puedes descargar [SKILL.md](/docs/skills/slaprf/SKILL.md) directamente o consultar `GET /v1/specs/SKILL.md` en un servidor SlapRF activo para subirlo a un proyecto de **Claude Desktop**.
