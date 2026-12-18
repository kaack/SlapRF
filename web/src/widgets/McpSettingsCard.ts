import { Component } from "../core/component";
import { scanCustomSelects } from "../core/custom_select";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import {
  AIAssistantSnapshot,
  AIEffortLevel,
  AIModelOption,
  AIProviderID,
  AIProviderInfo,
  AiAssistantService,
  isDesktopMcpSupported,
  isMobileClientRuntime,
  sharedAiAssistantService,
} from "../services/ai_assistant_service";
import {
  capabilitiesSnapshot,
  resolveBackendUrl,
  subscribeCapabilities,
} from "../services/capabilities";
import { PHONON_VOICES, PhononStatusSnapshot } from "../services/phonon_tts";
import {
  resolvePublicMcpEndpointUrl,
  subscribeWebMCPStatus,
  WebMCPStatus,
  webMCPStatusSnapshot,
} from "../services/webmcp_bridge";

function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackExecCopy(text));
  }
  return Promise.resolve(fallbackExecCopy(text));
}

function fallbackExecCopy(text: string): boolean {
  if (typeof document === "undefined") return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

const DEFAULT_GEMINI_MODELS: AIModelOption[] = [
  { id: "", label: "Automatic (Default)" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
  { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
  { id: "gemini-4-neon", label: "Gemini 4 Neon" },
  { id: "gemini-pro-orchestrator-neon", label: "Orchestrator (Neon)" },
  { id: "gemini-pro-orchestrator", label: "Orchestrator (Carbon)" },
  { id: "gemini-pro-orchestrator-argon", label: "Orchestrator (Argon)" },
];

const DEFAULT_CLAUDE_MODELS: AIModelOption[] = [
  { id: "", label: "Automatic (Default)" },
  { id: "sonnet", label: "Claude Sonnet (Latest)" },
  { id: "opus", label: "Claude Opus (Latest)" },
  { id: "haiku", label: "Claude Haiku (Fast)" },
  { id: "fable", label: "Claude Fable" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-opus-4-6", label: "Claude Opus 4.6" },
  { id: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" },
];

const DEFAULT_CLAUDE_FALLBACKS: AIModelOption[] = [
  { id: "", label: "None" },
  { id: "sonnet", label: "Claude Sonnet" },
  { id: "haiku", label: "Claude Haiku" },
];

const DEFAULT_CODEX_MODELS: AIModelOption[] = [{ id: "", label: "Automatic (Default)" }];

const DEFAULT_APPLE_MODELS: AIModelOption[] = [
  { id: "", label: "Apple Intelligence (On-Device)" },
];

function isKnownProviderId(raw: unknown): raw is AIProviderID {
  return raw === "antigravity" || raw === "claude" || raw === "codex" || raw === "apple";
}

function effortDisplayLabel(lvl: AIEffortLevel): string {
  switch (lvl) {
    case "low":
      return "Low";
    case "medium":
      return "Medium";
    case "high":
      return "High";
    case "xhigh":
      return "Extra High";
    case "max":
      return "Max";
  }
}

function providerDisplayTitle(prov: Pick<AIProviderInfo, "id" | "authMode">): string {
  if (prov.id === "antigravity") return "Gemini";
  if (prov.id === "codex") return prov.authMode === "api_key" ? "ChatGPT" : "Codex";
  if (prov.id === "apple") return "Apple Intelligence";
  return "Claude";
}

function providerBadgeTag(prov: Pick<AIProviderInfo, "id" | "authMode">): string {
  if (prov.authMode === "api_key") {
    if (prov.id === "antigravity") return "Gemini API";
    if (prov.id === "codex") return "OpenAI API";
    return "Claude API";
  }
  if (prov.id === "antigravity") return "Antigravity";
  if (prov.id === "codex") return "OpenAI Codex";
  if (prov.id === "apple") return "FoundationModels";
  return "Claude Code";
}

function providerSubtitle(prov: Pick<AIProviderInfo, "id" | "authMode">): string {
  if (prov.authMode === "api_key") {
    if (prov.id === "antigravity") {
      return "Google Gemini API with direct SlapRF MCP tool execution (free tier available via Google AI Studio).";
    }
    if (prov.id === "codex") {
      return "OpenAI API with direct SlapRF MCP tool execution.";
    }
    return "Anthropic Messages API with direct SlapRF MCP tool execution.";
  }
  if (prov.id === "antigravity") {
    return "Local Gemini models via Antigravity (Hydrogen, Carbon, Neon, and Orchestrator).";
  }
  if (prov.id === "codex") {
    return "Local OpenAI models via ChatGPT / Codex Desktop (exec --json & multi-turn session resume).";
  }
  if (prov.id === "apple") {
    return "Built-in on-device Apple Intelligence model running privately via FoundationModels + SlapRF MCP.";
  }
  return "Local Claude models via Claude Desktop / Claude Code (Sonnet, Opus, Haiku, and Fable).";
}

function apiKeyHelpHtml(id: AIProviderID): string {
  if (id === "antigravity") {
    return `Stored locally on this device. Create a Gemini API key at <code class="ai-key-url">aistudio.google.com/apikey</code>.`;
  }
  if (id === "codex") {
    return `Stored locally on this device. Create an OpenAI API key at <code class="ai-key-url">platform.openai.com/api-keys</code>.`;
  }
  return `Stored locally on this device. Create an Anthropic API key at <code class="ai-key-url">console.anthropic.com</code>.`;
}

function apiKeyPlaceholder(): string {
  return "Paste API key here";
}

/**
 * Settings cards for the top-level `Settings -> AI Assistant` section:
 * - Box 1: `AI Assistant` (master enable, active AI chooser when >1 AI provider is available, voice replies, and headset output)
 * - Box 2: Selected AI provider box (`Gemini`, `Claude`, or `Codex`) with account/API-key status, model selector, and reasoning effort.
 */
export class AiAssistantSettingsCard extends Component {
  private readonly aiSvc: AiAssistantService;
  private aiSnap: AIAssistantSnapshot;
  private readonly apiKeyDrafts: Partial<Record<AIProviderID, string>> = {};
  private revealedApiKeys: Partial<Record<AIProviderID, string>> = {};
  private revealApiKey = false;
  private providerCardMobileExpanded = false;
  private apiKeyAutoSaveTimer: number | null = null;

  constructor(el: HTMLElement, aiSvc: AiAssistantService = sharedAiAssistantService) {
    super(el);
    this.aiSvc = aiSvc;
    this.aiSnap = aiSvc.snapshot;
    this.onDispose(() => {
      if (this.apiKeyAutoSaveTimer !== null) {
        window.clearTimeout(this.apiKeyAutoSaveTimer);
        this.apiKeyAutoSaveTimer = null;
      }
    });

    this.listen(el, "input", (e) => {
      const target = e.target as HTMLElement;
      const keyIn = target.closest<HTMLInputElement>("input[data-ai-provider-apikey-input]");
      if (keyIn) {
        const prov = keyIn.dataset.aiProviderApikeyInput;
        if (isKnownProviderId(prov)) {
          const val = keyIn.value;
          this.apiKeyDrafts[prov] = val;
          if (this.apiKeyAutoSaveTimer !== null) {
            window.clearTimeout(this.apiKeyAutoSaveTimer);
            this.apiKeyAutoSaveTimer = null;
          }
          if (val.trim().length >= 8) {
            this.apiKeyAutoSaveTimer = window.setTimeout(() => {
              this.apiKeyAutoSaveTimer = null;
              if ((this.apiKeyDrafts[prov] ?? "").trim() === val.trim()) {
                void this.submitApiKey(prov, val);
              }
            }, 650);
          }
        }
      }
    });

    this.listen(el, "keydown", (e) => {
      if ((e as KeyboardEvent).key !== "Enter") return;
      const target = e.target as HTMLElement;
      const keyIn = target.closest<HTMLInputElement>("input[data-ai-provider-apikey-input]");
      if (keyIn) {
        const prov = keyIn.dataset.aiProviderApikeyInput;
        if (isKnownProviderId(prov) && keyIn.value.trim().length > 0) {
          e.preventDefault();
          if (this.apiKeyAutoSaveTimer !== null) {
            window.clearTimeout(this.apiKeyAutoSaveTimer);
            this.apiKeyAutoSaveTimer = null;
          }
          void this.submitApiKey(prov, keyIn.value);
        }
      }
    });

    this.listen(el, "change", (e) => {
      const target = e.target as HTMLElement;

      const keyIn = target.closest<HTMLInputElement>("input[data-ai-provider-apikey-input]");
      if (keyIn) {
        const prov = keyIn.dataset.aiProviderApikeyInput;
        if (isKnownProviderId(prov) && keyIn.value.trim().length > 0) {
          if (this.apiKeyAutoSaveTimer !== null) {
            window.clearTimeout(this.apiKeyAutoSaveTimer);
            this.apiKeyAutoSaveTimer = null;
          }
          void this.submitApiKey(prov, keyIn.value);
        }
        return;
      }

      const sinkSel = target.closest<HTMLSelectElement>("select[data-ai-settings-sink]");
      if (sinkSel) {
        if (sinkSel.value === "__off__") {
          void this.aiSvc.updateConfig({ speakReplies: false });
        } else {
          void this.aiSvc.setAudioSinkId(sinkSel.value);
          if (!this.aiSnap.config.speakReplies) {
            void this.aiSvc.updateConfig({ speakReplies: true });
          }
        }
        return;
      }

      const voiceSel = target.closest<HTMLSelectElement>("select[data-ai-settings-voice]");
      if (voiceSel) {
        this.aiSvc.setPhononVoiceId(voiceSel.value);
        return;
      }

      const modelSel = target.closest<HTMLSelectElement>("select[data-ai-provider-model]");
      if (modelSel) {
        const prov = modelSel.dataset.aiProviderModel;
        if (isKnownProviderId(prov)) {
          void this.aiSvc.updateProviderSettings(prov, { model: modelSel.value });
        }
        return;
      }

      const fallbackSel = target.closest<HTMLSelectElement>("select[data-ai-provider-fallback]");
      if (fallbackSel) {
        const prov = fallbackSel.dataset.aiProviderFallback;
        if (isKnownProviderId(prov)) {
          void this.aiSvc.updateProviderSettings(prov, { fallbackModel: fallbackSel.value });
        }
        return;
      }

      const toggleIn = target.closest<HTMLInputElement>("input[data-ai-settings-toggle]");
      if (toggleIn) {
        const key = toggleIn.dataset.aiSettingsToggle;
        if (key === "enabled") {
          void this.aiSvc.updateConfig({ enabled: toggleIn.checked });
        } else if (key === "speakReplies") {
          void this.aiSvc.updateConfig({ speakReplies: toggleIn.checked });
        }
      }
    });

    this.listen(el, "click", (e) => {
      const target = e.target as HTMLElement;

      const provBtn = target.closest<HTMLButtonElement>("button[data-ai-select-provider]");
      if (provBtn) {
        const next = provBtn.dataset.aiSelectProvider;
        if (isKnownProviderId(next)) {
          void this.aiSvc.updateConfig({ provider: next });
        }
        return;
      }

      const effortBtn = target.closest<HTMLButtonElement>("button[data-ai-provider-effort]");
      if (effortBtn) {
        const prov = effortBtn.dataset.aiProviderEffort;
        const effort = effortBtn.dataset.effortValue as AIEffortLevel;
        if (
          isKnownProviderId(prov) &&
          (effort === "low" ||
            effort === "medium" ||
            effort === "high" ||
            effort === "xhigh" ||
            effort === "max")
        ) {
          void this.aiSvc.updateProviderSettings(prov, { effort });
        }
        return;
      }

      const loginBtn = target.closest<HTMLButtonElement>("button[data-ai-provider-login]");
      if (loginBtn) {
        const prov = loginBtn.dataset.aiProviderLogin;
        if (isKnownProviderId(prov)) {
          void this.aiSvc.startProviderLogin(prov);
        }
        return;
      }

      const toggleProvMobile = target.closest<HTMLElement>("[data-ai-toggle-provider-mobile]");
      if (toggleProvMobile && !target.closest("button:not([data-ai-toggle-provider-mobile])")) {
        this.providerCardMobileExpanded = !this.providerCardMobileExpanded;
        const card = el.querySelector<HTMLElement>(".mcp-provider-settings-box");
        const chev = el.querySelector<HTMLButtonElement>("button[data-ai-toggle-provider-mobile]");
        if (card) card.classList.toggle("is-mobile-expanded", this.providerCardMobileExpanded);
        if (chev) chev.setAttribute("aria-expanded", String(this.providerCardMobileExpanded));
        return;
      }

      const toggleRevealBtn = target.closest<HTMLButtonElement>("button[data-ai-toggle-key-reveal]");
      if (toggleRevealBtn) {
        this.revealApiKey = !this.revealApiKey;
        const prov = toggleRevealBtn.dataset.aiToggleKeyReveal;
        if (!this.revealApiKey) {
          this.revealedApiKeys = {};
          this.render();
          return;
        }
        if (isKnownProviderId(prov) && !this.apiKeyDrafts[prov]) {
          const provInfo = this.aiSnap.providers.find((p) => p.id === prov);
          if (provInfo?.loggedIn) {
            this.render();
            void this.aiSvc.fetchProviderApiKey(prov).then((raw) => {
              if (this.revealApiKey && raw) {
                this.revealedApiKeys[prov] = raw;
                this.render();
              }
            });
            return;
          }
        }
        this.render();
        return;
      }

      const saveKeyBtn = target.closest<HTMLButtonElement>("button[data-ai-provider-save-key]");
      if (saveKeyBtn) {
        const prov = saveKeyBtn.dataset.aiProviderSaveKey;
        if (isKnownProviderId(prov)) {
          const inputEl = el.querySelector<HTMLInputElement>(
            `input[data-ai-provider-apikey-input="${prov}"]`
          );
          const rawVal = inputEl?.value ?? this.apiKeyDrafts[prov] ?? "";
          if (rawVal.trim().length > 0) {
            void this.submitApiKey(prov, rawVal);
          }
        }
        return;
      }

      const logoutBtn = target.closest<HTMLButtonElement>("button[data-ai-provider-logout]");
      if (logoutBtn) {
        const prov = logoutBtn.dataset.aiProviderLogout;
        if (isKnownProviderId(prov)) {
          delete this.apiKeyDrafts[prov];
          delete this.revealedApiKeys[prov];
          void this.aiSvc.logoutProvider(prov);
        }
        return;
      }

      const aiActBtn = target.closest<HTMLButtonElement>("button[data-ai-settings-action]");
      if (aiActBtn) {
        const act = aiActBtn.dataset.aiSettingsAction;
        if (act === "open-drawer") {
          if (!this.aiSnap.config.enabled) {
            void this.aiSvc.updateConfig({ enabled: true }).then(() => this.aiSvc.openDrawer());
          } else {
            this.aiSvc.openDrawer();
          }
        } else if (act === "detect-audio") {
          void this.aiSvc.detectAudioOutputs(true);
        } else if (act === "preview-voice") {
          void this.aiSvc.previewPhononVoice();
        } else if (act === "rescan-providers") {
          void this.aiSvc.refreshNow(true);
        }
      }
    });

    this.onDispose(
      this.aiSvc.subscribe((next) => {
        const prev = this.aiSnap;
        this.aiSnap = next;
        const prevPhonon = prev.audioOutput?.phonon;
        const nextPhonon = next.audioOutput?.phonon;
        if (
          prevPhonon &&
          nextPhonon &&
          prevPhonon.state === "loading" &&
          nextPhonon.state === "loading" &&
          prevPhonon.voiceId === nextPhonon.voiceId &&
          prev.config.enabled === next.config.enabled &&
          prev.config.speakReplies === next.config.speakReplies &&
          prev.config.provider === next.config.provider &&
          prev.busy === next.busy &&
          prev.audioOutput.speaking === next.audioOutput.speaking
        ) {
          const statusEl = el.querySelector<HTMLElement>("[data-ai-phonon-status]");
          if (statusEl) {
            statusEl.textContent = this.describePhononStatus(nextPhonon);
            return;
          }
        }
        this.render();
      })
    );
    this.onDispose(
      subscribeCapabilities(() => {
        this.render();
      })
    );

    void this.aiSvc.detectAudioOutputs(false);
    this.render();
  }

  private async submitApiKey(prov: AIProviderID, rawValue: string): Promise<void> {
    const trimmed = rawValue.trim();
    const revealed = (this.revealedApiKeys[prov] ?? "").trim();
    if (!trimmed || (revealed && trimmed === revealed)) {
      delete this.apiKeyDrafts[prov];
      return;
    }
    const ok = await this.aiSvc.saveProviderApiKey(prov, trimmed);
    if (ok) {
      delete this.apiKeyDrafts[prov];
      if (this.revealApiKey) {
        this.revealedApiKeys[prov] = trimmed;
      } else {
        delete this.revealedApiKeys[prov];
      }
      this.render();
    }
  }

  private renderInAppAiCard(): string {
    const snap = this.aiSnap;
    const installedProviders = snap.providers.filter((p) => p.installed);
    const loggedInProviders = installedProviders.filter((p) => p.loggedIn);
    if (installedProviders.length === 0 || (loggedInProviders.length === 0 && !snap.settingsAvailable)) {
      return "";
    }

    const isApiKeyMode = installedProviders.some((p) => p.authMode === "api_key");
    const isEnabled = Boolean(snap.config.enabled);
    const selectedProv =
      installedProviders.find((p) => p.id === snap.config.provider) ??
      loggedInProviders[0] ??
      installedProviders[0];
    const selectedLabel = providerDisplayTitle(selectedProv);
    const connectionStatusLine =
      selectedProv.id === "apple"
        ? `Powered by ${selectedLabel} (On-Device).`
        : isApiKeyMode
          ? selectedProv.loggedIn
            ? `Connected to ${selectedProv.account ? `${selectedLabel} (${selectedProv.account})` : selectedLabel}.`
            : isEnabled
              ? `${selectedLabel} is selected — enter an API key below.`
              : "Toggle on and enter a Gemini, Claude, or ChatGPT API key for mobile voice & chat control."
          : selectedProv.loggedIn
            ? `Connected to ${selectedProv.account ? `${selectedLabel} (${selectedProv.account})` : selectedLabel}.`
            : `${selectedLabel} is selected, not signed in yet.`;

    // Show the backend chooser whenever AI Assistant is enabled and >1 AI provider is available
    const chooserProviders = installedProviders.length > 1 ? installedProviders : loggedInProviders;
    const multiProviderRow =
      isEnabled && chooserProviders.length > 1
        ? `
        <div class="option-row">
          <div>
            <div class="option-title">AI Provider</div>
            <div class="option-sub">${
              isApiKeyMode
                ? "Choose which cloud AI provider powers the floating AI Assistant."
                : "Choose which detected local AI provider powers the floating AI Assistant."
            }</div>
          </div>
          <div class="segmented" role="group" aria-label="AI Provider">
            ${chooserProviders
              .map((p) => {
                const isSelected = selectedProv.id === p.id;
                const title = providerDisplayTitle(p);
                return `
              <button
                type="button"
                data-ai-select-provider="${esc(p.id)}"
                data-testid="ai-provider-option-${esc(p.id)}"
                class="${isSelected ? "is-active" : ""}"
                title="Switch to ${esc(title)}"
              >${esc(title)}</button>`;
              })
              .join("")}
          </div>
        </div>`
        : "";

    const useDesktopOutputSelector =
      snap.audioOutput.sinkSelectionSupported && !isMobileClientRuntime();
    const voiceOutputRowHtml = useDesktopOutputSelector
      ? this.renderAiAudioSinkRow(snap)
      : `<div class="option-row mcp-ai-voice-row">
            <div>
              <div class="option-title">Speak replies aloud</div>
              <div class="option-sub">Stream natural conversational replies on an isolated audio channel separate from the PA Race Announcer.</div>
            </div>
            <div class="option-actions">
              <label class="switch switch-lg">
                <input
                  type="checkbox"
                  data-ai-settings-toggle="speakReplies"
                  data-testid="inapp-ai-speak-toggle"
                  ${snap.config.speakReplies ? "checked" : ""}
                />
                <span></span>
              </label>
            </div>
          </div>`;

    const phononVoiceRowHtml = snap.config.speakReplies ? this.renderPhononVoiceRow(snap) : "";

    const enabledSubRowsHtml = isEnabled
      ? `
          ${voiceOutputRowHtml}
          ${phononVoiceRowHtml}
          ${multiProviderRow}`
      : "";

    const buttonSubHint = isApiKeyMode
      ? "Show the floating voice-first AI Assistant button."
      : 'Show the floating voice-first AI Assistant button below Theme (<code class="mono">Ctrl+K</code> to talk).';

    return `
      <div class="card mcp-settings-card" data-testid="inapp-ai-settings-section">
        <div class="mcp-inapp-ai-section">
          <div class="option-row">
            <div>
              <div class="option-title">AI Assistant</div>
              <div class="option-sub">${esc(connectionStatusLine)} ${buttonSubHint}</div>
            </div>
            <div class="option-actions mcp-inapp-ai-actions">
              <label class="switch switch-lg">
                <input
                  type="checkbox"
                  data-ai-settings-toggle="enabled"
                  data-testid="inapp-ai-enable-toggle"
                  ${isEnabled ? "checked" : ""}
                />
                <span></span>
              </label>
            </div>
          </div>
          ${enabledSubRowsHtml}
        </div>
      </div>`;
  }

  private renderProviderBox(prov: AIProviderInfo): string {
    if (!prov.installed) {
      return "";
    }

    const snap = this.aiSnap;
    const ps = this.aiSvc.getProviderSettings(prov.id);
    const title = providerDisplayTitle(prov);
    const isActive = snap.config.provider === prov.id && prov.loggedIn;
    const isLoggingIn = snap.loggingInProvider === prov.id;
    const isLoggingOut = snap.loggingOutProvider === prov.id;

    const models: AIModelOption[] =
      prov.models && prov.models.length > 0
        ? prov.models
        : prov.id === "claude"
          ? DEFAULT_CLAUDE_MODELS
          : prov.id === "codex"
            ? DEFAULT_CODEX_MODELS
            : prov.id === "apple"
              ? DEFAULT_APPLE_MODELS
              : DEFAULT_GEMINI_MODELS;

    const selectedModel = ps.model ?? "";
    const modelListHasCurrent = models.some((m) => m.id === selectedModel);
    const effectiveModels = modelListHasCurrent
      ? models
      : [...models, { id: selectedModel, label: selectedModel }];

    const efforts: AIEffortLevel[] =
      prov.efforts && prov.efforts.length > 0
        ? prov.efforts
        : prov.id === "apple"
          ? ["low", "medium", "high"]
          : prov.id === "claude" || prov.id === "codex"
            ? ["low", "medium", "high", "xhigh", "max"]
            : ["low", "medium", "high", "xhigh"];
    const selectedEffort: AIEffortLevel = efforts.includes(ps.effort ?? "low")
      ? (ps.effort ?? "low")
      : "low";

    const isAppleOnDevice = prov.id === "apple";
    const isApiKeyAuth = prov.authMode === "api_key";
    const isSavingKey = snap.savingApiKeyProvider === prov.id;
    const keyValue =
      this.apiKeyDrafts[prov.id] !== undefined
        ? this.apiKeyDrafts[prov.id]!
        : this.revealApiKey
          ? (this.revealedApiKeys[prov.id] ?? "")
          : "";

    const statusMetaParts: string[] = [];
    if (isAppleOnDevice) {
      statusMetaParts.push("Ready on device — no sign-in or API key required");
    } else if (!isApiKeyAuth) {
      if (prov.loggedIn) {
        statusMetaParts.push(prov.account ? `Signed in as ${prov.account}` : "Signed in");
      } else {
        statusMetaParts.push("Detected on this machine — sign in once to use with AI Assistant");
      }
    }
    if (prov.version) {
      statusMetaParts.push(prov.version);
    }

    const signOutLabel = isLoggingOut ? "Signing out…" : "Sign out";
    const signOutBtnHtml =
      isAppleOnDevice || isApiKeyAuth
        ? ""
        : `
      <button
        type="button"
        class="btn btn-sm"
        data-ai-provider-logout="${esc(prov.id)}"
        data-testid="ai-provider-logout-${esc(prov.id)}"
        ${isLoggingOut ? "disabled" : ""}
      >${esc(signOutLabel)}</button>`;

    let rightActionsHtml = "";
    if (prov.loggedIn) {
      rightActionsHtml = isActive
        ? signOutBtnHtml
        : `<button
             type="button"
             class="btn btn-sm"
             data-ai-select-provider="${esc(prov.id)}"
             data-testid="ai-provider-use-${esc(prov.id)}"
           >Use ${esc(title)}</button>${signOutBtnHtml}`;
    } else if (!isAppleOnDevice && !isApiKeyAuth) {
      rightActionsHtml = `
        <button
          type="button"
          class="btn btn-sm btn-primary"
          data-ai-provider-login="${esc(prov.id)}"
          data-testid="ai-provider-login-${esc(prov.id)}"
          ${isLoggingIn ? "disabled" : ""}
        >${esc(isLoggingIn ? `Waiting for ${title} browser sign-in…` : `Sign in with ${title}`)}</button>`;
    }

    const activeBadgeHtml =
      prov.loggedIn && isActive
        ? `<span class="badge badge-good" data-testid="ai-provider-badge-${esc(prov.id)}">Active</span>`
        : "";
    const binTagHtml = !isApiKeyAuth
      ? `<span class="mcp-ai-bin-tag mono">${esc(providerBadgeTag(prov))}</span>`
      : "";

    const keyPlaceholder =
      prov.loggedIn && prov.account
        ? prov.account
        : apiKeyPlaceholder();
    const inlineClearKeyHtml = prov.loggedIn
      ? `<button
            type="button"
            class="ai-key-inline-btn ai-key-clear-btn"
            data-ai-provider-logout="${esc(prov.id)}"
            data-testid="ai-provider-logout-${esc(prov.id)}"
            title="Clear saved API key"
            aria-label="Clear key"
            ${isLoggingOut ? "disabled" : ""}
          >${icons.close(14)}</button>`
      : "";
    const apiKeyRowHtml = isApiKeyAuth
      ? `
          <div class="option-row" data-testid="ai-provider-apikey-row-${esc(prov.id)}">
            <div class="mgp-key-info">
              <div class="option-title">API key</div>
              <div class="option-sub">${apiKeyHelpHtml(prov.id)}</div>
            </div>
            <div class="option-actions mgp-key-actions">
              <div class="flasher-pass-wrap ai-key-pass-wrap${prov.loggedIn ? " has-clear" : ""}">
                <input
                  type="text"
                  class="input flasher-pass-input mono${!this.revealApiKey ? " is-masked-key" : ""}"
                  data-ai-provider-apikey-input="${esc(prov.id)}"
                  data-testid="ai-provider-apikey-input-${esc(prov.id)}"
                  aria-label="${esc(title)} API key"
                  autocomplete="off"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                  placeholder="${esc(keyPlaceholder)}"
                  value="${esc(keyValue)}"
                  ${isSavingKey ? "disabled" : ""}
                />
                <div class="ai-key-inline-actions">
                  ${inlineClearKeyHtml}
                  <button
                    type="button"
                    class="ai-key-inline-btn"
                    data-ai-toggle-key-reveal="${esc(prov.id)}"
                    title="${this.revealApiKey ? "Hide API key" : "Show API key"}"
                    aria-label="${this.revealApiKey ? "Hide API key" : "Show API key"}"
                  >${this.revealApiKey ? icons.eyeOff(15) : icons.eye(15)}</button>
                </div>
              </div>
            </div>
          </div>`
      : "";

    const fallbackOptions =
      prov.id === "claude" && !isApiKeyAuth
        ? prov.fallbackModels && prov.fallbackModels.length > 0
          ? prov.fallbackModels
          : DEFAULT_CLAUDE_FALLBACKS
        : [];
    const selectedFallback = ps.fallbackModel ?? "";
    const fallbackRowHtml =
      prov.id === "claude" && !isApiKeyAuth
        ? `
        <div class="option-row">
          <div>
            <div class="option-title">Overload fallback model</div>
            <div class="option-sub">Automatic backup model when the primary Claude model is at capacity.</div>
          </div>
          <div class="option-actions">
            <select
              class="input input-sm mcp-ai-model-select"
              data-ai-provider-fallback="${esc(prov.id)}"
              data-testid="ai-provider-fallback-${esc(prov.id)}"
              aria-label="${esc(title)} fallback model"
            >
              ${fallbackOptions
                .map(
                  (opt) =>
                    `<option value="${esc(opt.id)}" ${opt.id === selectedFallback ? "selected" : ""}>${esc(opt.label)}</option>`
                )
                .join("")}
            </select>
          </div>
        </div>`
        : "";

    const modelSubText = isApiKeyAuth
      ? prov.id === "antigravity"
        ? "Select Gemini Flash for fast voice control or Gemini Pro for complex tournament brackets."
        : prov.id === "codex"
          ? "Select which ChatGPT model powers voice and chat commands on your API key."
          : "Select Sonnet for responsive everyday control, Opus for deep bracket planning, or Haiku for fastest replies."
      : prov.id === "antigravity"
        ? "Select Hydrogen for fastest voice control, Carbon for balanced tasks, or Neon / Orchestrator for deep planning."
        : prov.id === "codex"
          ? "Select which OpenAI model powers Codex commands, or leave Automatic to follow your Codex default."
          : prov.id === "apple"
            ? "Runs Apple's on-device Neural Engine language model privately with direct SlapRF MCP tool execution."
            : "Select Sonnet for responsive everyday control, Opus for deep bracket planning, or Haiku for fastest replies.";

    return `
      <div
        class="card mcp-settings-card mcp-provider-settings-box mobile-collapsible-card ${isActive ? "is-active-provider" : ""}${this.providerCardMobileExpanded ? " is-mobile-expanded" : ""}"
        data-testid="ai-provider-card-${esc(prov.id)}"
      >
        <div class="mobile-card-head" data-ai-toggle-provider-mobile="1">
          <div class="mcp-provider-box-head">
            <div class="mcp-provider-box-top">
              <div class="mcp-provider-box-heading">
                <span class="option-title">${esc(title)}</span>
                ${activeBadgeHtml}
                ${binTagHtml}
              </div>
              ${rightActionsHtml ? `<div class="mcp-provider-box-actions">${rightActionsHtml}</div>` : ""}
            </div>
            <div class="option-sub">${esc(providerSubtitle(prov))}</div>
            ${statusMetaParts.length > 0 ? `<div class="mcp-provider-account-line" data-testid="ai-provider-account-${esc(prov.id)}">${esc(statusMetaParts.join(" · "))}</div>` : ""}
          </div>
          <button
            type="button"
            class="mobile-card-chevron"
            data-ai-toggle-provider-mobile="1"
            aria-expanded="${this.providerCardMobileExpanded ? "true" : "false"}"
            aria-label="Toggle ${esc(title)} settings"
          >${icons.chevronDown(16)}</button>
        </div>

        <div class="mcp-inapp-ai-section mobile-card-body">
          ${apiKeyRowHtml}
          <div class="option-row">
            <div>
              <div class="option-title">Model</div>
              <div class="option-sub">${modelSubText}</div>
            </div>
            <div class="option-actions">
              <select
                class="input input-sm mcp-ai-model-select"
                data-ai-provider-model="${esc(prov.id)}"
                data-testid="ai-provider-model-${esc(prov.id)}"
                aria-label="${esc(title)} model"
              >
                ${effectiveModels
                  .map(
                    (m) =>
                      `<option value="${esc(m.id)}" ${m.id === selectedModel ? "selected" : ""}>${esc(m.label)}</option>`
                  )
                  .join("")}
              </select>
            </div>
          </div>

          <div class="option-row">
            <div>
              <div class="option-title">Reasoning effort</div>
              <div class="option-sub">Lower effort responds faster for live voice commands; higher effort thinks longer on complex multi-stage brackets.</div>
            </div>
            <div class="segmented" role="group" aria-label="${esc(title)} reasoning effort">
              ${efforts
                .map(
                  (lvl) => `
                <button
                  type="button"
                  data-ai-provider-effort="${esc(prov.id)}"
                  data-effort-value="${esc(lvl)}"
                  data-testid="ai-provider-effort-${esc(prov.id)}-${esc(lvl)}"
                  class="${selectedEffort === lvl ? "is-active" : ""}"
                >${esc(effortDisplayLabel(lvl))}</button>`
                )
                .join("")}
            </div>
          </div>

          ${fallbackRowHtml}
        </div>
      </div>`;
  }

  private renderAiAudioSinkRow(snap: AIAssistantSnapshot): string {
    const out = snap.audioOutput;
    if (!out.sinkSelectionSupported || isMobileClientRuntime()) {
      return "";
    }
    const speakOn = Boolean(snap.config.speakReplies);
    const effective = !speakOn
      ? "__off__"
      : out.devices.some((d) => d.deviceId === out.selectedSinkId)
        ? out.selectedSinkId
        : "";
    const deviceOptions =
      out.devices.length > 0
        ? out.devices
            .map(
              (d) =>
                `<option value="${esc(d.deviceId)}" ${speakOn && d.deviceId === effective ? "selected" : ""}>${esc(d.label)}</option>`
            )
            .join("")
        : `<option value="" ${speakOn ? "selected" : ""}>System Default</option>`;
    const detectBtn =
      !out.labelsUnlocked && out.devices.length <= 1
        ? `<button type="button" class="btn btn-sm" data-ai-settings-action="detect-audio" data-testid="inapp-ai-detect-audio-btn">${icons.headphones(14)}<span>Detect</span></button>`
        : "";
    return `
      <div class="option-row mcp-ai-voice-row" data-testid="inapp-ai-sink-row">
        <div>
          <div class="option-title">Output device</div>
          <div class="option-sub">Choose where AI Assistant replies are spoken aloud (for example your headset), or select Off for text-only replies.</div>
        </div>
        <div class="option-actions">
          <select class="input input-sm" data-ai-settings-sink data-testid="inapp-ai-sink-select" aria-label="AI Assistant output device">
            <option value="__off__" ${!speakOn ? "selected" : ""}>Off (Text only)</option>
            ${deviceOptions}
          </select>
          ${detectBtn}
        </div>
      </div>`;
  }

  private describePhononStatus(phonon: PhononStatusSnapshot): string {
    if (phonon.state === "loading") {
      return `Downloading local Phonon 31M voice model (${phonon.progressPct}%) — cached offline after first load.`;
    }
    if (phonon.state === "ready") {
      const accel = phonon.device === "webgpu" ? "WebGPU" : "WASM SIMD";
      return `Running locally on-device via Phonon 31M (${accel} · 100% offline).`;
    }
    if (phonon.cachedOffline) {
      return "Cached locally on-device via Phonon 31M (100% offline, separate from the PA Race Announcer).";
    }
    return "Runs locally on-device via Phonon 31M (~65 MB one-time download, then 100% offline).";
  }

  private renderPhononVoiceRow(snap: AIAssistantSnapshot): string {
    const phonon = snap.audioOutput.phonon;
    const selectedVoice = phonon.voiceId;
    const isLoading = phonon.state === "loading";
    const voiceOptions = PHONON_VOICES.map(
      (v) =>
        `<option value="${esc(v.id)}" ${v.id === selectedVoice ? "selected" : ""}>${esc(v.label)}</option>`
    ).join("");
    return `
      <div class="option-row mcp-ai-voice-row" data-testid="inapp-ai-voice-row">
        <div>
          <div class="option-title">Assistant voice</div>
          <div class="option-sub" data-ai-phonon-status>${esc(this.describePhononStatus(phonon))}</div>
        </div>
        <div class="option-actions">
          <select class="input input-sm" data-ai-settings-voice data-testid="inapp-ai-voice-select" aria-label="AI Assistant Phonon voice">
            ${voiceOptions}
          </select>
          <button
            type="button"
            class="btn btn-sm"
            data-ai-settings-action="preview-voice"
            data-testid="inapp-ai-preview-voice-btn"
            ${isLoading ? "disabled" : ""}
          >${icons.speaker(14)}<span>${isLoading ? `${phonon.progressPct}%` : "Preview"}</span></button>
        </div>
      </div>`;
  }

  private render(): void {
    const caps = capabilitiesSnapshot();
    if (!caps.portable || !this.aiSnap.settingsAvailable) {
      this.el.innerHTML = "";
      return;
    }

    const aiAssistantCardHtml = this.renderInAppAiCard();

    // Render ONLY the single box for the currently selected detected AI backend while AI Assistant is enabled
    let providerBoxesHtml = "";
    if (this.aiSnap.supported && this.aiSnap.settingsAvailable && this.aiSnap.config.enabled) {
      const installed = this.aiSnap.providers.filter((p) => p.installed);
      const selectedProv =
        installed.find((p) => p.id === this.aiSnap.config.provider) ??
        installed.find((p) => p.loggedIn) ??
        installed[0];
      if (selectedProv) {
        providerBoxesHtml = this.renderProviderBox(selectedProv);
      }
    }

    this.el.innerHTML = `
      ${aiAssistantCardHtml}
      ${providerBoxesHtml}`;

    scanCustomSelects(this.el);
  }
}

export type MCPClientID = "antigravity" | "claude-code" | "claude-desktop" | "codex";

export interface MCPClientInfo {
  id: MCPClientID;
  name: string;
  transport: "http" | "stdio";
  installed: boolean;
  connected: boolean;
  configPath?: string;
  detail: string;
  needsRestart?: boolean;
}

export interface MCPServerStatusResponse {
  supported?: boolean;
  enabled: boolean;
  endpoint: string;
  toolCount: number;
  clients: MCPClientInfo[];
}

function isKnownMcpClientId(raw: unknown): raw is MCPClientID {
  return (
    raw === "antigravity" ||
    raw === "claude-code" ||
    raw === "claude-desktop" ||
    raw === "codex"
  );
}

/**
 * Settings card for the top-level `Settings -> MCP server` section:
 * - Master Start / Stop toggle for SlapRF's local `/mcp` server + endpoint URL copy button
 * - 1-click `Connect` / `Disconnect` rows for detected local AI apps (`Antigravity`, `Claude Code`, `Claude Desktop`, `OpenAI Codex`).
 */
export class McpSettingsCard extends Component {
  private copiedKey = "";
  private copyResetTimer: number | null = null;
  private status: WebMCPStatus = webMCPStatusSnapshot();
  private mcpStatus: MCPServerStatusResponse = {
    enabled: true,
    endpoint: "",
    toolCount: 41,
    clients: [],
  };
  private busyServerToggle = false;
  private busyClientId: MCPClientID | null = null;
  private readonly justToggledClients = new Set<MCPClientID>();
  private errorMessage = "";

  constructor(el: HTMLElement, _aiSvc?: AiAssistantService) {
    super(el);

    this.listen(el, "change", (e) => {
      const target = e.target as HTMLElement;
      const toggle = target.closest<HTMLInputElement>("input[data-mcp-server-toggle]");
      if (toggle) {
        void this.setServerEnabled(toggle.checked);
      }
    });

    this.listen(el, "click", (e) => {
      const target = e.target as HTMLElement;

      const connectBtn = target.closest<HTMLButtonElement>("button[data-mcp-client-connect]");
      if (connectBtn) {
        const id = connectBtn.dataset.mcpClientConnect;
        if (isKnownMcpClientId(id)) {
          void this.setClientConnection(id, "connect");
        }
        return;
      }

      const disconnectBtn = target.closest<HTMLButtonElement>("button[data-mcp-client-disconnect]");
      if (disconnectBtn) {
        const id = disconnectBtn.dataset.mcpClientDisconnect;
        if (isKnownMcpClientId(id)) {
          void this.setClientConnection(id, "disconnect");
        }
        return;
      }

      const copyBtn = target.closest<HTMLButtonElement>("button[data-copy-key]");
      if (copyBtn) {
        const key = copyBtn.dataset.copyKey || "";
        const val = copyBtn.dataset.copyValue || "";
        if (!val) return;
        void copyToClipboard(val).then((ok) => {
          if (!ok) return;
          this.copiedKey = key;
          if (this.copyResetTimer !== null) {
            window.clearTimeout(this.copyResetTimer);
          }
          this.render();
          this.copyResetTimer = window.setTimeout(() => {
            this.copiedKey = "";
            this.copyResetTimer = null;
            this.render();
          }, 1800);
        });
      }
    });

    this.onDispose(() => {
      if (this.copyResetTimer !== null) {
        window.clearTimeout(this.copyResetTimer);
      }
    });
    this.onDispose(
      subscribeWebMCPStatus((next) => {
        this.status = next;
        this.render();
      })
    );
    this.onDispose(
      subscribeCapabilities(() => {
        void this.refresh();
        this.render();
      })
    );

    this.render();
    void this.refresh();
  }

  public async refresh(): Promise<void> {
    if (!isDesktopMcpSupported()) return;
    try {
      const res = await fetch(resolveBackendUrl("/v1/mcp/status"));
      if (!res.ok) return;
      const data = (await res.json()) as Partial<MCPServerStatusResponse>;
      this.applyMcpStatus(data);
    } catch {
      // Keep last known status on transient network failure
    }
  }

  private applyMcpStatus(data: Partial<MCPServerStatusResponse>): void {
    if (typeof data.supported === "boolean") {
      this.mcpStatus.supported = data.supported;
    }
    if (typeof data.enabled === "boolean") {
      this.mcpStatus.enabled = data.enabled;
    }
    if (typeof data.endpoint === "string" && data.endpoint) {
      this.mcpStatus.endpoint = data.endpoint;
    }
    if (typeof data.toolCount === "number" && data.toolCount > 0) {
      this.mcpStatus.toolCount = data.toolCount;
    }
    if (Array.isArray(data.clients)) {
      this.mcpStatus.clients = data.clients;
    }
    this.render();
  }

  private async setServerEnabled(enabled: boolean): Promise<void> {
    if (this.busyServerToggle) return;
    const prev = this.mcpStatus.enabled;
    this.mcpStatus.enabled = enabled;
    this.busyServerToggle = true;
    this.errorMessage = "";
    this.render();
    try {
      const res = await fetch(resolveBackendUrl("/v1/mcp/config"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) {
        this.mcpStatus.enabled = prev;
        return;
      }
      const data = (await res.json()) as Partial<MCPServerStatusResponse>;
      this.applyMcpStatus(data);
    } catch {
      this.mcpStatus.enabled = prev;
    } finally {
      this.busyServerToggle = false;
      this.render();
    }
  }

  private async setClientConnection(
    clientId: MCPClientID,
    action: "connect" | "disconnect"
  ): Promise<void> {
    if (this.busyClientId) return;
    this.busyClientId = clientId;
    this.errorMessage = "";
    this.render();
    try {
      const res = await fetch(
        resolveBackendUrl(`/v1/mcp/clients/${clientId}:${action}`),
        { method: "POST" }
      );
      if (!res.ok) {
        let msg = `Failed to ${action} ${clientId} (HTTP ${res.status}).`;
        try {
          const errJson = (await res.json()) as { error?: string };
          if (errJson?.error) msg = errJson.error;
        } catch {
          // Ignore parse error
        }
        this.errorMessage = msg;
        return;
      }
      this.justToggledClients.add(clientId);
      const data = (await res.json()) as Partial<MCPServerStatusResponse>;
      this.applyMcpStatus(data);
    } catch (err) {
      this.errorMessage = err instanceof Error ? err.message : String(err);
    } finally {
      this.busyClientId = null;
      this.render();
    }
  }

  private renderCopyButton(key: string, label: string, value: string): string {
    const isCopied = this.copiedKey === key;
    return `
      <button
        type="button"
        class="laprf-emulator-copy-pill ${isCopied ? "is-copied" : ""}"
        data-copy-key="${esc(key)}"
        data-copy-value="${esc(value)}"
      >
        <span class="laprf-emulator-copy-icon">${isCopied ? icons.check(14) : icons.copy(14)}</span>
        <span>${esc(isCopied ? "Copied" : label)}</span>
      </button>`;
  }

  private renderClientRow(client: MCPClientInfo): string {
    const isBusy = this.busyClientId === client.id;
    const disabled = !this.mcpStatus.enabled || this.busyClientId !== null;
    const transportTag = client.transport === "stdio" ? "stdio · slaprf mcp" : "HTTP · /mcp";
    const showRestartHint =
      Boolean(client.needsRestart) && this.justToggledClients.has(client.id);

    const statusBadge = client.connected
      ? `<span class="badge badge-good" data-testid="mcp-client-badge-${esc(client.id)}">Connected</span>`
      : `<span class="note" data-testid="mcp-client-badge-${esc(client.id)}">Not connected</span>`;

    const actionBtn = client.connected
      ? `<button
           type="button"
           class="btn btn-sm"
           data-mcp-client-disconnect="${esc(client.id)}"
           data-testid="mcp-client-disconnect-${esc(client.id)}"
           ${disabled ? "disabled" : ""}
         >${esc(isBusy ? "Disconnecting…" : "Disconnect")}</button>`
      : `<button
           type="button"
           class="btn btn-sm btn-primary"
           data-mcp-client-connect="${esc(client.id)}"
           data-testid="mcp-client-connect-${esc(client.id)}"
           ${disabled ? "disabled" : ""}
         >${esc(isBusy ? "Connecting…" : "Connect")}</button>`;

    return `
      <div class="option-row" data-testid="mcp-client-row-${esc(client.id)}">
        <div>
          <div class="mcp-provider-box-heading">
            <span class="option-title">${esc(client.name)}</span>
            <span class="mcp-ai-bin-tag mono">${esc(transportTag)}</span>
          </div>
          <div class="option-sub">
            ${esc(client.detail)}${
              showRestartHint
                ? `<span class="mcp-restart-hint"> · Restart ${esc(client.name)} to apply</span>`
                : ""
            }
          </div>
        </div>
        <div class="option-actions">
          ${statusBadge}
          ${actionBtn}
        </div>
      </div>`;
  }

  private render(): void {
    if (!isDesktopMcpSupported() || this.mcpStatus.supported === false) {
      this.el.innerHTML = "";
      return;
    }

    const enabled = this.mcpStatus.enabled;
    const endpointUrl = this.mcpStatus.endpoint || resolvePublicMcpEndpointUrl();
    const toolCount =
      this.mcpStatus.toolCount ||
      this.status.registeredCount ||
      this.status.catalogCount ||
      41;
    const installedClients = this.mcpStatus.clients.filter((c) => c.installed);

    const badgeHtml = enabled
      ? `<span class="badge badge-good" data-testid="native-mcp-status-badge">Running · ${toolCount} tools</span>`
      : `<span class="badge" data-testid="native-mcp-status-badge">Stopped</span>`;

    const endpointHtml = enabled
      ? `<div class="mcp-endpoint-inline" data-testid="mcp-endpoint-row">
           <code class="mono mcp-endpoint-code">${esc(endpointUrl)}</code>
           ${this.renderCopyButton("http-endpoint", "Copy URL", endpointUrl)}
         </div>`
      : `<div class="note">Local MCP server is stopped. Turn on the switch to accept connections from desktop AI apps.</div>`;

    const clientsSectionHtml =
      installedClients.length > 0
        ? `
        <div class="mcp-setup-divider"></div>
        <div class="mcp-clients-section ${enabled ? "" : "is-disabled"}" data-testid="mcp-detected-clients">
          <div class="mcp-clients-header">Detected apps</div>
          ${installedClients.map((c) => this.renderClientRow(c)).join("")}
        </div>`
        : "";

    const errorHtml = this.errorMessage
      ? `<div class="mcp-auth-note note" role="alert">${esc(this.errorMessage)}</div>`
      : "";

    this.el.innerHTML = `
      <div class="card mcp-settings-card" data-testid="mcp-settings-card">
        <div class="option-row">
          <div>
            <div class="mcp-provider-box-heading">
              <span class="option-title">Local MCP server</span>
              ${badgeHtml}
            </div>
            ${endpointHtml}
          </div>
          <div class="option-actions">
            <label class="switch switch-lg">
              <input
                type="checkbox"
                data-mcp-server-toggle
                data-testid="mcp-server-enable-toggle"
                aria-label="Enable local MCP server"
                ${enabled ? "checked" : ""}
                ${this.busyServerToggle ? "disabled" : ""}
              />
              <span></span>
            </label>
          </div>
        </div>
        ${clientsSectionHtml}
        ${errorHtml}
      </div>`;
  }
}
