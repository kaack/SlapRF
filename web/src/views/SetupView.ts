import { Component } from "../core/component";
import { th } from "../i18n";
import { handleLocaleSelectChange, renderLocaleSelectOptionsHtml } from "../i18n/switcher";
import { Announcer } from "../services/announcer";
import {
  AiAssistantService,
  isDesktopMcpSupported,
  sharedAiAssistantService,
} from "../services/ai_assistant_service";
import { ApiClient } from "../services/api_client";
import {
  capabilitiesSnapshot,
  isServerDisconnectedLockout,
  subscribeCapabilities,
} from "../services/capabilities";
import { AppStore } from "../state/store";
import { isLapRFMode } from "../types/models";
import { AnnouncerSettings } from "../widgets/AnnouncerSettings";
import {
  AuthenticationSettingsCard,
  DataSourceCard,
  MultiGPSettingsCard,
  PersistenceSettings,
} from "../widgets/DataSourceCard";
import { DiagnosticsSettings } from "../widgets/DiagnosticsSettings";
import { ElrsBackpackSettingsCard } from "../widgets/ElrsBackpackSettingsCard";
import { GateCamSettingsCard } from "../widgets/GateCamSettingsCard";
import { LapRFEmulatorCard } from "../widgets/LapRFEmulatorCard";
import { AiAssistantSettingsCard, McpSettingsCard } from "../widgets/McpSettingsCard";
import { RadioLinkSettingsCard } from "../widgets/RadioLinkSettingsCard";
import {
  isDesktopBenchmarkSupported,
  TimerBenchmarkSettingsCard,
} from "../widgets/TimerBenchmarkSettingsCard";

export const DEVELOPER_MODE_STORAGE_KEY = "slaprf.ui.developerMode.v1";

export function isDeveloperModeEnabled(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(DEVELOPER_MODE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDeveloperModeEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(DEVELOPER_MODE_STORAGE_KEY, enabled ? "1" : "0");
    }
  } catch {
    // ignore storage errors
  }
}

/** Settings page: label/description on the left, controls on the right. */
export class SetupView extends Component {
  private readonly store: AppStore;
  private readonly aiSvc: AiAssistantService;
  private readonly mcpCard: McpSettingsCard;
  private readonly elrsCard: ElrsBackpackSettingsCard;
  private readonly radioLinkCard: RadioLinkSettingsCard;
  private developerMode: boolean;

  constructor(
    el: HTMLElement,
    store: AppStore,
    api: ApiClient,
    announcer: Announcer,
    aiSvc: AiAssistantService = sharedAiAssistantService
  ) {
    super(el);
    this.store = store;
    this.aiSvc = aiSvc;
    this.developerMode = isDeveloperModeEnabled();

    el.innerHTML = `
      <div class="settings">
        <section class="settings-section" data-section-anchor="language">
          <div class="settings-intro">
            <h2>${th("common.language")}</h2>
            <p>${th("setup.language.section_desc")}</p>
          </div>
          <div class="card" data-slot="language-card">
            <div class="option-row">
              <div>
                <div class="option-title">${th("setup.language.card_title")}</div>
                <div class="option-sub">${th("setup.language.card_desc")}</div>
              </div>
              <div class="option-actions">
                <select class="input" data-locale-select="full" data-testid="setup-locale-select" aria-label="${th("setup.language.card_title")}">
                  ${renderLocaleSelectOptionsHtml("full")}
                </select>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="datasource">
          <div class="settings-intro">
            <h2>${th("setup.datasource.title")}</h2>
            <p data-datasource-intro-copy>${th("setup.datasource.desc")}</p>
          </div>
          <div class="settings-cards" data-slot="source"></div>
        </section>

        <section class="settings-section" data-section-anchor="ai-assistant" data-slot="ai-assistant-section">
          <div class="settings-intro">
            <h2>AI Assistant</h2>
            <p>Control pilots, channels, practice sessions, race brackets, and hardware links by voice or chat.</p>
          </div>
          <div class="settings-cards" data-slot="ai-assistant"></div>
        </section>

        <section class="settings-section" data-section-anchor="mcp" data-slot="mcp-section">
          <div class="settings-intro">
            <h2>MCP server</h2>
            <p>Host SlapRF's local Model Context Protocol server and connect installed desktop AI apps in one click.</p>
          </div>
          <div class="settings-cards" data-slot="mcp"></div>
        </section>

        <section class="settings-section" data-section-anchor="multigp" data-slot="multigp-section">
          <div class="settings-intro">
            <h2>MultiGP</h2>
            <p>Import chapter races, pull ZippyQ rounds, and push official heat times &amp; podium results directly to MultiGP.</p>
          </div>
          <div class="settings-cards" data-slot="multigp"></div>
        </section>

        <section class="settings-section" data-section-anchor="announcer">
          <div class="settings-intro">
            <h2>Announcer</h2>
            <p>Calls out lap times at the start timer using offline voices built into the app and browser.</p>
          </div>
          <div class="settings-cards" data-slot="announcer"></div>
        </section>

        <section class="settings-section" data-section-anchor="slaprf-link" data-slot="slaprf-link-section">
          <div class="settings-intro">
            <h2>SlapRF Link</h2>
            <p>Deliver live OSD lap callouts to HDZero Goggles over ExpressLRS Backpack ESP-NOW, and connect EdgeTX radios or pilot phones over local Wi-Fi for VTX channel picks, voice callouts, pilot alerts, and director control.</p>
          </div>
          <div class="settings-cards">
            <div class="settings-cards" data-slot="elrs-backpack"></div>
            <div class="settings-cards" data-slot="radio-link"></div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="authentication">
          <div class="settings-intro">
            <h2>Authentication</h2>
            <p>Optionally require a username and password to sign in to this SlapRF instance.</p>
          </div>
          <div class="settings-cards" data-slot="authentication"></div>
        </section>

        <section class="settings-section" data-section-anchor="persistence">
          <div class="settings-intro">
            <h2>Persistence</h2>
            <p>Back up, restore, or reset all saved app data in this browser.</p>
          </div>
          <div class="settings-cards" data-slot="persistence"></div>
        </section>

        <section class="settings-section" data-section-anchor="developer-mode" data-slot="developer-mode-section">
          <div class="settings-intro">
            <h2>Developer mode</h2>
            <p>Show advanced diagnostics, hardware verification, and protocol testing tools below.</p>
          </div>
          <div class="card" data-slot="developer-mode">
            <div class="option-row">
              <div>
                <div class="option-title">Developer mode</div>
                <div class="option-sub">Reveals Diagnostics, GateCam, Timer benchmark, and the LapRF 8-Way emulator settings. Hiding them does not disable any active feature.</div>
              </div>
              <div class="option-actions">
                <label class="switch switch-lg"><input type="checkbox" data-action="toggle-developer-mode" ${this.developerMode ? "checked" : ""} /><span></span></label>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="diagnostics" data-slot="diagnostics-section">
          <div class="settings-intro">
            <h2>Diagnostics</h2>
            <p>Inspect, download, or clear diagnostic logs and adjust runtime log verbosity.</p>
          </div>
          <div class="settings-cards" data-slot="diagnostics"></div>
        </section>

        <section class="settings-section" data-section-anchor="gatecam" data-slot="gatecam-section">
          <div class="settings-intro">
            <h2>GateCam</h2>
            <p>Unlock a dedicated high-speed start-gate camera verification section to correlate 60–240 FPS video trajectories with 50 Hz RF passes.</p>
          </div>
          <div class="card" data-slot="gatecam"></div>
        </section>

        <section class="settings-section benchmark-desktop-only" data-section-anchor="timer-benchmark" data-slot="timer-benchmark-section">
          <div class="settings-intro">
            <h2>Timer benchmark</h2>
            <p>Compare two single-gate timing systems face to face on the same Start/Finish gate with independent signal scales, locked timelines, and live pass latency &amp; jitter metrics.</p>
          </div>
          <div class="card" data-slot="timer-benchmark"></div>
        </section>

        <section class="settings-section" data-section-anchor="laprf-emulator" data-slot="emulator-section">
          <div class="settings-intro">
            <h2>LapRF 8-Way emulator</h2>
            <p>Hosts a local TCP :5403 LapRF 8-Way server so external LapRF-compatible timing clients can receive passes from SlapRF hardware.</p>
          </div>
          <div class="card" data-slot="laprf-emulator"></div>
        </section>
      </div>`;

    this.listen(el, "change", (e) => {
      if (handleLocaleSelectChange(e.target)) {
        return;
      }
      const input = (e.target as HTMLElement).closest<HTMLInputElement>("input[data-action='toggle-developer-mode']");
      if (input) {
        this.developerMode = input.checked;
        setDeveloperModeEnabled(this.developerMode);
        this.syncVisibility();
      }
    });

    this.adopt(new DataSourceCard(this.slot("source"), store, api));
    this.adopt(new AiAssistantSettingsCard(this.slot("ai-assistant"), aiSvc));
    this.mcpCard = this.adopt(new McpSettingsCard(this.slot("mcp"), aiSvc));
    this.adopt(new MultiGPSettingsCard(this.slot("multigp"), store, api));
    this.adopt(new AnnouncerSettings(this.slot("announcer"), announcer));
    this.elrsCard = this.adopt(new ElrsBackpackSettingsCard(this.slot("elrs-backpack"), store, api));
    this.radioLinkCard = this.adopt(new RadioLinkSettingsCard(this.slot("radio-link"), store, api));
    this.adopt(new AuthenticationSettingsCard(this.slot("authentication")));
    this.adopt(new PersistenceSettings(this.slot("persistence"), api, announcer));
    this.adopt(new DiagnosticsSettings(this.slot("diagnostics"), api));
    this.adopt(new GateCamSettingsCard(this.slot("gatecam")));
    this.adopt(new TimerBenchmarkSettingsCard(this.slot("timer-benchmark"), store, api));
    this.adopt(new LapRFEmulatorCard(this.slot("laprf-emulator"), store));

    this.onDispose(store.subscribe(["status", "config", "benchmark"], () => this.syncVisibility()));
    this.onDispose(subscribeCapabilities(() => this.syncVisibility()));
    this.onDispose(aiSvc.subscribe(() => this.syncVisibility()));
    if (typeof window !== "undefined") {
      this.listen(window, "resize", () => this.syncVisibility());
    }
    this.syncVisibility();
  }

  public onActivate(): void {
    void this.aiSvc.refreshNow(false);
    void this.mcpCard.refresh();
    void this.elrsCard.refreshStatus();
    void this.radioLinkCard.refreshStatus();
  }

  private syncVisibility(): void {
    const caps = capabilitiesSnapshot();
    const lockedOut = isServerDisconnectedLockout();
    const sim = lockedOut ? false : this.store.simulatorRunning;
    const isLapRF =
      isLapRFMode(this.store.timingHardwareMode) ||
      (this.store.benchmark.enabled && isLapRFMode(this.store.benchmark.referenceMode));
    const aiVisible = caps.portable && this.aiSvc.snapshot.settingsAvailable;

    const dsIntroP = this.el.querySelector<HTMLElement>("[data-datasource-intro-copy]");
    if (dsIntroP) {
      const nextText =
        caps.portable && !caps.remoteBackend
          ? "Inspect your local SlapRF Server connection or toggle track simulation."
          : "Choose between standalone Demo mode and a SlapRF Server backend, or toggle track simulation.";
      const firstTextNode = Array.from(dsIntroP.childNodes).find(
        (n) => n.nodeType === Node.TEXT_NODE
      );
      if (firstTextNode) {
        if (firstTextNode.textContent !== nextText + " " && firstTextNode.textContent !== nextText) {
          firstTextNode.textContent = dsIntroP.querySelector(".settings-intro-less")
            ? nextText + " "
            : nextText;
        }
      } else if (dsIntroP.textContent !== nextText) {
        dsIntroP.textContent = nextText;
      }
    }

    const mgpSec = this.el.querySelector<HTMLElement>('[data-slot="multigp-section"]');
    if (mgpSec) {
      mgpSec.style.display = sim || caps.portable || lockedOut ? "" : "none";
    }
    const aiSec = this.el.querySelector<HTMLElement>('[data-slot="ai-assistant-section"]');
    if (aiSec) {
      aiSec.style.display = aiVisible ? "" : "none";
    }
    const mcpSec = this.el.querySelector<HTMLElement>('[data-slot="mcp-section"]');
    if (mcpSec) {
      mcpSec.style.display = isDesktopMcpSupported() ? "" : "none";
    }
    const devToggle = this.el.querySelector<HTMLInputElement>("input[data-action='toggle-developer-mode']");
    if (devToggle && devToggle.checked !== this.developerMode) {
      devToggle.checked = this.developerMode;
    }
    const diagSec = this.el.querySelector<HTMLElement>('[data-slot="diagnostics-section"]');
    if (diagSec) {
      diagSec.style.display = this.developerMode ? "" : "none";
    }
    const emuSec = this.el.querySelector<HTMLElement>('[data-slot="emulator-section"]');
    if (emuSec) {
      emuSec.style.display = this.developerMode && caps.portable && !isLapRF ? "" : "none";
    }
    const gcSec = this.el.querySelector<HTMLElement>('[data-slot="gatecam-section"]');
    if (gcSec) {
      gcSec.style.display = this.developerMode && caps.portable && (caps.gatecamSupported ?? true) ? "" : "none";
    }
    const bmSec = this.el.querySelector<HTMLElement>('[data-slot="timer-benchmark-section"]');
    if (bmSec) {
      bmSec.style.display = this.developerMode && isDesktopBenchmarkSupported() ? "" : "none";
    }

    this.el.querySelectorAll<HTMLElement>(".settings-section").forEach((sec) => {
      if (sec.dataset.sectionAnchor === "datasource" || sec.dataset.sectionAnchor === "language") return;
      sec.classList.toggle("is-server-locked", lockedOut);
      (sec as HTMLElement & { inert?: boolean }).inert = lockedOut;
      if (lockedOut) {
        sec.setAttribute("aria-disabled", "true");
      } else {
        sec.removeAttribute("aria-disabled");
      }
    });
  }
}
