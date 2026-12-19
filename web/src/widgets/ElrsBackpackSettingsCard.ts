import { Component } from "../core/component";
import { isCustomSelectOpenWithin, scanCustomSelects } from "../core/custom_select";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { ApiClient } from "../services/api_client";
import { AppStore } from "../state/store";
import {
  DEFAULT_ELRS_BACKPACK_CONFIG,
  ELRSBackpackConfig,
  ELRSHubLiveStatus,
  ELRSVTXPowerMode,
} from "../types/models";
import { showToast } from "./Toast";

/** Settings cards for ELRS Backpack HDZero OSD callouts and VTX channel pushes. */
export class ElrsBackpackSettingsCard extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
  private hubStatus: ELRSHubLiveStatus = { connected: false, channelOk: true };
  private osdExpanded = false;
  private renderedKey = "";

  constructor(el: HTMLElement, store: AppStore, api: ApiClient) {
    super(el);
    this.store = store;
    this.api = api;

    this.listen(el, "change", this.handleChange);
    this.listen(el, "click", this.handleClick);
    this.onDispose(
      store.subscribe(["config", "status"], () => {
        if (!isCustomSelectOpenWithin(this.el)) {
          this.renderIfChanged();
        }
      })
    );

    this.render();
    void this.refreshStatus();
  }

  public async refreshStatus(): Promise<void> {
    try {
      const resp = await this.api.getELRSBackpackConfig();
      if (resp?.hub) {
        this.hubStatus = resp.hub;
        this.renderIfChanged(true);
      }
    } catch {
      // Ignore transient offline errors
    }
  }

  private computeKey(): string {
    const c = this.store.elrsBackpack ?? DEFAULT_ELRS_BACKPACK_CONFIG;
    const configuredCount = this.store.pilots.filter(
      (p) => Boolean(p.elrsGogglesUid || p.elrsRadioUid)
    ).length;
    return [
      c.enabled,
      c.osdRow,
      c.showStart,
      c.showLaps,
      c.showLastLap,
      c.showResults,
      c.showSectors,
      c.beepOnCross,
      c.vtxPowerMode,
      configuredCount,
      this.hubStatus.connected,
      this.hubStatus.channelOk,
      this.hubStatus.wifiChannel ?? 0,
      this.hubStatus.blockedReason ?? "",
      this.osdExpanded,
    ].join("|");
  }

  private renderIfChanged(force = false): void {
    const next = this.computeKey();
    if (!force && next === this.renderedKey) return;
    this.render();
  }

  private handleClick = (e: Event): void => {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    if (t.closest("[data-elrs-osd-toggle]")) {
      this.osdExpanded = !this.osdExpanded;
      const card = this.el.querySelector<HTMLElement>("[data-elrs-subsections]");
      const btn = this.el.querySelector<HTMLButtonElement>("button[data-elrs-osd-toggle]");
      if (card) card.classList.toggle("is-mobile-expanded", this.osdExpanded);
      if (btn) btn.setAttribute("aria-expanded", String(this.osdExpanded));
    }
  };

  private handleChange = (e: Event): void => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement || t instanceof HTMLSelectElement)) return;
    const patch: Partial<ELRSBackpackConfig> = {};
    switch (t.name) {
      case "elrs_enabled":
        patch.enabled = (t as HTMLInputElement).checked;
        break;
      case "elrs_osdRow":
        patch.osdRow = Math.max(0, Math.min(17, Number(t.value) || 0));
        break;
      case "elrs_showStart":
        patch.showStart = (t as HTMLInputElement).checked;
        break;
      case "elrs_showLaps":
        patch.showLaps = (t as HTMLInputElement).checked;
        break;
      case "elrs_showLastLap":
        patch.showLastLap = (t as HTMLInputElement).checked;
        break;
      case "elrs_showResults":
        patch.showResults = (t as HTMLInputElement).checked;
        break;
      case "elrs_showSectors":
        patch.showSectors = (t as HTMLInputElement).checked;
        break;
      case "elrs_beepOnCross":
        patch.beepOnCross = (t as HTMLInputElement).checked;
        break;
      case "elrs_vtxPowerMode":
        patch.vtxPowerMode = (t.value as ELRSVTXPowerMode) || "25mw";
        break;
      default:
        return;
    }

    void this.api
      .updateELRSBackpackConfig(patch)
      .then((resp) => {
        if (resp?.hub) {
          this.hubStatus = resp.hub;
        }
        this.renderIfChanged(true);
      })
      .catch((err) => {
        showToast(err instanceof Error ? err.message : String(err), "error");
        this.renderIfChanged(true);
      });
  };

  public render(): void {
    const c = this.store.elrsBackpack ?? DEFAULT_ELRS_BACKPACK_CONFIG;
    this.renderedKey = this.computeKey();
    const configuredPilots = this.store.pilots.filter(
      (p) => Boolean(p.elrsGogglesUid || p.elrsRadioUid)
    ).length;

    const rowOptions: string[] = [];
    for (let r = 0; r < 18; r++) {
      let label = `Row ${r}`;
      if (r === 0) label = "Row 0 · Top edge (Recommended)";
      else if (r === 1) label = "Row 1 · Upper top";
      else if (r === 17) label = "Row 17 · Bottom edge";
      rowOptions.push(
        `<option value="${r}" ${c.osdRow === r ? "selected" : ""}>${esc(label)}</option>`
      );
    }

    const warnBanner =
      c.enabled && !this.hubStatus.channelOk && this.hubStatus.blockedReason
        ? `<div class="card"><div class="elrs-channel-warn">${esc(this.hubStatus.blockedReason)}</div></div>`
        : "";

    const activeCuesCount = [c.showStart, c.showLaps, c.showResults].filter(Boolean).length;

    const subSectionsHtml = c.enabled
      ? `
      <div class="card mobile-collapsible-card${this.osdExpanded ? " is-mobile-expanded" : ""}" data-elrs-subsections>
        <div class="mobile-card-head" data-elrs-osd-toggle>
          <div>
            <div class="option-title">HDZero Goggles OSD callouts</div>
            <div class="option-sub">
              Row ${c.osdRow} · ${activeCuesCount} of 3 callout types enabled
            </div>
          </div>
          <button
            type="button"
            class="mobile-card-chevron"
            data-elrs-osd-toggle
            aria-expanded="${this.osdExpanded ? "true" : "false"}"
            aria-label="Toggle HDZero Goggles OSD callouts settings"
          >${icons.chevronDown(16)}</button>
        </div>
        <div class="mobile-card-body elrs-settings-group-body" data-elrs-osd-body>
          <div class="form-grid">
            <label class="field">
              <span>OSD vertical position</span>
              <select class="input" name="elrs_osdRow">
                ${rowOptions.join("")}
              </select>
            </label>
          </div>

          <div class="option-row">
            <div>
              <div class="option-title">Start and countdown cues</div>
              <div class="option-sub">Send race countdown and start cues to pilot goggles.</div>
            </div>
            <label class="switch switch-lg">
              <input type="checkbox" name="elrs_showStart" ${c.showStart ? "checked" : ""} />
              <span></span>
            </label>
          </div>

          <div class="option-row">
            <div>
              <div class="option-title">Lap times and personal bests</div>
              <div class="option-sub">Display holeshot times and completed lap times with personal best and final-lap indicators.</div>
            </div>
            <label class="switch switch-lg">
              <input type="checkbox" name="elrs_showLaps" ${c.showLaps ? "checked" : ""} />
              <span></span>
            </label>
          </div>

          <div class="option-row">
            <div>
              <div class="option-title">Last lap and finish results</div>
              <div class="option-sub">Display final-lap alerts, podium finish rank and total time, and emergency stop warnings.</div>
            </div>
            <label class="switch switch-lg">
              <input type="checkbox" name="elrs_showResults" ${c.showResults ? "checked" : ""} />
              <span></span>
            </label>
          </div>
        </div>
      </div>

      <div class="card elrs-settings-group" data-elrs-vtx-subsection>
        <div class="elrs-settings-group-head">
          <div class="option-title">VTX channel push</div>
          <div class="option-sub">
            Default VTX power mode when pushing heat channels to pilot goggles and ExpressLRS radios.
          </div>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>Default VTX channel push power</span>
            <select class="input" name="elrs_vtxPowerMode">
              <option value="25mw" ${c.vtxPowerMode !== "keep" ? "selected" : ""}>Set 25 mW (power index 1)</option>
              <option value="keep" ${c.vtxPowerMode === "keep" ? "selected" : ""}>Keep pilot VTX power (channel only)</option>
            </select>
          </label>
        </div>
      </div>`
      : "";

    this.el.innerHTML = `
      ${warnBanner}
      <div class="card">
        <div class="option-row">
          <div>
            <div class="option-title">Enable ELRS Backpack</div>
            <div class="option-sub">
              Send HDZero Goggles OSD callouts and VTX channel changes directly from the SlapRF ESP32-C5 Hub to pilots configured on <a href="#/pilots" class="rc-inline-link">Pilots</a> (${configuredPilots} configured).
            </div>
          </div>
          <label class="switch switch-lg">
            <input type="checkbox" name="elrs_enabled" ${c.enabled ? "checked" : ""} />
            <span></span>
          </label>
        </div>
      </div>
      ${subSectionsHtml}`;

    scanCustomSelects(this.el);
  }
}
