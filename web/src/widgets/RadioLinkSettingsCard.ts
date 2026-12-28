import { Component } from "../core/component";
import { isCustomSelectOpenWithin, scanCustomSelects } from "../core/custom_select";
import { pushAppHash } from "../core/router";
import { ApiClient } from "../services/api_client";
import {
  fetchRadioLinkSnapshot,
  updateRadioLinkConfig,
} from "../services/radio_link_api";
import { AppStore } from "../state/store";
import {
  DEFAULT_ELRS_BACKPACK_CONFIG,
  ELRSVTXPowerMode,
} from "../types/models";
import { handsetIcon } from "../types/radio_link";
import { showToast } from "./Toast";

/** Settings card for Radio Link (EdgeTX handsets over venue Wi-Fi and Radio TX VTX channel pushes). */
export class RadioLinkSettingsCard extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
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
      await fetchRadioLinkSnapshot(this.api, this.store);
      this.renderIfChanged(true);
    } catch {
      // Ignore transient offline errors
    }
  }

  private computeKey(): string {
    const snap = this.store.radioLink;
    const c = snap.config;
    const elrsCfg = this.store.elrsBackpack ?? DEFAULT_ELRS_BACKPACK_CONFIG;
    const pairedPilots = this.store.pilots.filter((p) => Boolean(p.elrsRadioUid)).length;
    const docsFlasherHref =
      typeof window !== "undefined" && window.location.hostname === "slaprf.app"
        ? "/docs/slaprf-link/flashing-and-installation/"
        : "https://slaprf.app/docs/slaprf-link/flashing-and-installation/";
    return [
      c.enabled,
      c.holdAlertsWhenArmed,
      c.allowPilotSelfClaim,
      elrsCfg.vtxPowerMode,
      snap.onlineCount,
      pairedPilots,
    ].join("|");
  }

  private renderIfChanged(force = false): void {
    const next = this.computeKey();
    if (!force && next === this.renderedKey) return;
    this.render();
  }

  private handleChange = (e: Event): void => {
    const t = e.target;
    if (t instanceof HTMLSelectElement && t.name === "elrs_vtxPowerMode") {
      const vtxPowerMode: ELRSVTXPowerMode = (t.value as ELRSVTXPowerMode) || "25mw";
      void this.api
        .updateELRSBackpackConfig({ vtxPowerMode })
        .then(() => {
          this.renderIfChanged(true);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : String(err), "error");
          this.renderIfChanged(true);
        });
      return;
    }
    if (!(t instanceof HTMLInputElement)) return;
    if (t.name === "radio_link_enabled") {
      void updateRadioLinkConfig(this.api, this.store, { enabled: t.checked })
        .then(() => {
          this.renderIfChanged(true);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : String(err), "error");
          this.renderIfChanged(true);
        });
    } else if (t.name === "radio_link_self_claim") {
      void updateRadioLinkConfig(this.api, this.store, { allowPilotSelfClaim: t.checked })
        .then(() => {
          this.renderIfChanged(true);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : String(err), "error");
          this.renderIfChanged(true);
        });
    }
  };

  private handleClick = (e: Event): void => {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    const safetyBtn = t.closest<HTMLButtonElement>("button[data-rl-hold-armed]");
    if (safetyBtn) {
      const hold = safetyBtn.dataset.rlHoldArmed === "1";
      if (hold === this.store.radioLink.config.holdAlertsWhenArmed) return;
      void updateRadioLinkConfig(this.api, this.store, { holdAlertsWhenArmed: hold })
        .then(() => {
          this.renderIfChanged(true);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : String(err), "error");
          this.renderIfChanged(true);
        });
      return;
    }
    const navBtn = t.closest<HTMLButtonElement>("button[data-rl-nav]");
    if (navBtn?.dataset.rlNav) {
      pushAppHash(navBtn.dataset.rlNav);
    }
  };

  public render(): void {
    this.renderedKey = this.computeKey();
    const snap = this.store.radioLink;
    const c = snap.config;
    const elrsCfg = this.store.elrsBackpack ?? DEFAULT_ELRS_BACKPACK_CONFIG;
    const pairedPilots = this.store.pilots.filter((p) => Boolean(p.elrsRadioUid)).length;
    const docsFlasherHref =
      typeof window !== "undefined" && window.location.hostname === "slaprf.app"
        ? "/docs/slaprf-link/flashing-and-installation/"
        : "https://slaprf.app/docs/slaprf-link/flashing-and-installation/";

    const subCardHtml = c.enabled
      ? `
      <div class="card elrs-settings-group" data-elrs-vtx-subsection>
        <div class="elrs-settings-group-head">
          <div class="option-title">VTX channel push</div>
          <div class="option-sub">
            Default VTX power mode when pushing heat channels to pilot Radio TX Backpacks and goggles.
          </div>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>Default VTX channel push power</span>
            <select class="input" name="elrs_vtxPowerMode">
              <option value="25mw" ${elrsCfg.vtxPowerMode !== "keep" ? "selected" : ""}>Set 25 mW (power index 1)</option>
              <option value="keep" ${elrsCfg.vtxPowerMode === "keep" ? "selected" : ""}>Keep pilot VTX power (channel only)</option>
            </select>
          </label>
        </div>
      </div>

      <div class="card elrs-settings-group" data-radio-link-options>
        <div class="option-row">
          <div>
            <div class="option-title">In-flight alert safety</div>
            <div class="option-sub">
              Hold admin buzzes, priority messages, and remote logouts until the pilot disarms CH5.
            </div>
          </div>
          <div class="segmented" role="group" aria-label="In-flight alert safety">
            <button
              type="button"
              class="${c.holdAlertsWhenArmed ? "is-active" : ""}"
              data-rl-hold-armed="1"
              aria-pressed="${c.holdAlertsWhenArmed ? "true" : "false"}"
            >Hold while armed</button>
            <button
              type="button"
              class="${!c.holdAlertsWhenArmed ? "is-active" : ""}"
              data-rl-hold-armed="0"
              aria-pressed="${!c.holdAlertsWhenArmed ? "true" : "false"}"
            >Deliver immediately</button>
          </div>
        </div>

        <div class="option-row">
          <div>
            <div class="option-title">Allow pilot self-claim on handset</div>
            <div class="option-sub">
              Let unpaired EdgeTX radios bind themselves to a pilot slot during Step 2 sign-in.
            </div>
          </div>
          <label class="switch switch-lg">
            <input type="checkbox" name="radio_link_self_claim" ${c.allowPilotSelfClaim ? "checked" : ""} />
            <span></span>
          </label>
        </div>

        <div class="option-row">
          <div>
            <div class="option-title">Connected handsets</div>
            <div class="option-sub">
              ${snap.onlineCount} online now · ${pairedPilots} paired in <a href="#/pilots" class="rc-inline-link">Pilots</a>. Flash radios in a web browser from the SlapRF Link docs.
            </div>
          </div>
          <div class="option-actions">
            <a class="btn btn-sm" style="text-decoration:none" href="${docsFlasherHref}" target="_blank" rel="noopener noreferrer" data-rl-docs-flasher>Radio Flasher</a>
            <button type="button" class="btn btn-sm btn-armed" data-rl-nav="#/radio-link">${handsetIcon(14)}<span>Open Radio Link</span></button>
          </div>
        </div>
      </div>`
      : "";

    this.el.innerHTML = `
      <div class="card">
        <div class="option-row">
          <div>
            <div class="option-title">Enable Radio Link</div>
            <div class="option-sub">
              Show the top-level Radio Link workspace for EdgeTX handsets on local Wi-Fi, enable VTX channel pushes, and send priority messages or buzz cues. Assign per-race or per-practice directors from each event's pilot roster.
            </div>
          </div>
          <label class="switch switch-lg">
            <input type="checkbox" name="radio_link_enabled" ${c.enabled ? "checked" : ""} />
            <span></span>
          </label>
        </div>
      </div>
      ${subCardHtml}`;

    scanCustomSelects(this.el);
  }
}
