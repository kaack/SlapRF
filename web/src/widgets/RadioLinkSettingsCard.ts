import {
  ANDROID_LAN_CHANGED_EVENT,
  copyTextToClipboard,
  getAndroidLanStatus,
  isNativeHostApp,
  setAndroidLanEnabled,
} from "../core/android_bridge";
import { Component } from "../core/component";
import { isCustomSelectOpenWithin, scanCustomSelects } from "../core/custom_select";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { pushAppHash } from "../core/router";
import { docsUrl } from "../i18n";
import { ApiClient } from "../services/api_client";
import { capabilitiesSnapshot, subscribeCapabilities } from "../services/capabilities";
import {
  fetchRadioLinkSnapshot,
  updateRadioLinkConfig,
} from "../services/radio_link_api";
import { AppStore } from "../state/store";
import {
  DEFAULT_ELRS_BACKPACK_CONFIG,
  ELRSVTXPowerMode,
} from "../types/models";
import { showToast } from "./Toast";

/** Settings card for Radio Link & Mobile Link (EdgeTX handsets and phone browsers over venue Wi-Fi). */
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
        this.ensureNativeLanEnabledIfRadioLinkActive();
        if (!isCustomSelectOpenWithin(this.el)) {
          this.renderIfChanged();
        }
      })
    );
    this.onDispose(
      subscribeCapabilities(() => {
        if (!isCustomSelectOpenWithin(this.el)) {
          this.renderIfChanged();
        }
      })
    );
    if (typeof window !== "undefined") {
      const onLanChanged = () => {
        if (!isCustomSelectOpenWithin(this.el)) {
          this.renderIfChanged(true);
        }
      };
      window.addEventListener(ANDROID_LAN_CHANGED_EVENT, onLanChanged);
      this.onDispose(() => window.removeEventListener(ANDROID_LAN_CHANGED_EVENT, onLanChanged));
    }

    this.ensureNativeLanEnabledIfRadioLinkActive();
    this.render();
    void this.refreshStatus();
  }

  private ensureNativeLanEnabledIfRadioLinkActive(): void {
    const c = this.store.radioLink.config;
    if (!(c.enabled || c.mobileEnabled) || !isNativeHostApp()) return;
    const lan = getAndroidLanStatus();
    if (lan && !lan.enabled) {
      setAndroidLanEnabled(true);
    }
  }

  private resolveServerEndpointInfo(): { ips: string[]; port: number; showRow: boolean } {
    const caps = capabilitiesSnapshot();
    if (isNativeHostApp()) {
      const lan = getAndroidLanStatus();
      const port = lan?.port && lan.port > 0 ? lan.port : 8090;
      return {
        ips: lan?.ips ?? [],
        port,
        showRow: true,
      };
    }
    if (caps.portable) {
      let port = caps.lanPort && caps.lanPort > 0 ? caps.lanPort : 8090;
      if (!caps.lanPort) {
        try {
          const rawOrigin = caps.backendBaseUrl || (typeof window !== "undefined" ? window.location.origin : "");
          if (rawOrigin) {
            const u = new URL(rawOrigin);
            if (u.port) {
              const p = Number(u.port);
              if (Number.isFinite(p) && p > 0) port = p;
            }
          }
        } catch {
          // Default 8090
        }
      }
      return {
        ips: caps.lanIPs ?? [],
        port,
        showRow: true,
      };
    }
    return { ips: [], port: 8090, showRow: false };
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
    const pairedPilots = this.store.pilots.filter(
      (p) => Boolean(p.elrsRadioUid || p.elrsGogglesUid)
    ).length;
    const localFlasherPath = docsUrl("slaprf-link/flashing-and-installation/");
    const docsFlasherHref =
      typeof window !== "undefined" && window.location.hostname === "slaprf.app"
        ? localFlasherPath
        : `https://slaprf.app${localFlasherPath}`;
    const ep = this.resolveServerEndpointInfo();
    const authRequired = Boolean(capabilitiesSnapshot().authRequired);
    return [
      c.enabled,
      c.mobileEnabled,
      c.holdAlertsWhenArmed,
      c.allowPilotSelfClaim,
      authRequired ? "1" : "0",
      elrsCfg.vtxPowerMode,
      snap.onlineCount,
      pairedPilots,
      docsFlasherHref,
      ep.showRow ? "1" : "0",
      ep.port,
      ep.ips.join(","),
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
      const wantEnabled = t.checked;
      if (wantEnabled && isNativeHostApp()) {
        setAndroidLanEnabled(true);
      }
      void updateRadioLinkConfig(this.api, this.store, { enabled: wantEnabled })
        .then(() => {
          if (wantEnabled && isNativeHostApp()) {
            setAndroidLanEnabled(true);
          }
          this.renderIfChanged(true);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : String(err), "error");
          this.renderIfChanged(true);
        });
    } else if (t.name === "mobile_link_enabled") {
      const wantMobileEnabled = t.checked;
      if (wantMobileEnabled && isNativeHostApp()) {
        setAndroidLanEnabled(true);
      }
      void updateRadioLinkConfig(this.api, this.store, { mobileEnabled: wantMobileEnabled })
        .then(() => {
          if (wantMobileEnabled && isNativeHostApp()) {
            setAndroidLanEnabled(true);
          }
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
    const copyIpBtn = t.closest<HTMLButtonElement>("button[data-rl-copy-ip]");
    if (copyIpBtn) {
      const ipVal = (copyIpBtn.dataset.rlCopyIp || "").trim();
      if (ipVal) {
        void copyTextToClipboard(ipVal).then((ok) => {
          if (!ok) return;
          copyIpBtn.textContent = "Copied";
          window.setTimeout(() => {
            if (!copyIpBtn.isConnected) return;
            copyIpBtn.textContent = "Copy IP";
          }, 1500);
        });
      }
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
    const anyPilotLinkOn = Boolean(c.enabled || c.mobileEnabled);
    const authRequired = Boolean(capabilitiesSnapshot().authRequired);
    const elrsCfg = this.store.elrsBackpack ?? DEFAULT_ELRS_BACKPACK_CONFIG;
    const pairedPilots = this.store.pilots.filter(
      (p) => Boolean(p.elrsRadioUid || p.elrsGogglesUid)
    ).length;
    const localFlasherPath = docsUrl("slaprf-link/flashing-and-installation/");
    const docsFlasherHref =
      typeof window !== "undefined" && window.location.hostname === "slaprf.app"
        ? localFlasherPath
        : `https://slaprf.app${localFlasherPath}`;

    const ep = this.resolveServerEndpointInfo();
    const primaryIp = ep.ips[0] || "";
    const copyValue = primaryIp ? (ep.port !== 8090 ? `${primaryIp}:${ep.port}` : primaryIp) : "";
    const serverIpRowHtml = ep.showRow
      ? `
        <div class="option-row" data-rl-server-ip-row>
          <div>
            <div class="option-title">Server IP address</div>
            <div class="option-sub" data-no-sub-collapse>
              ${
                ep.ips.length > 0
                  ? `${ep.ips
                      .map((ip) => `<span class="mono" data-rl-server-ip>${esc(ip)}</span>`)
                      .join(", ")} <span class="mono">(:${ep.port})</span> · <span>Radios and phones on Wi-Fi or Hotspot connect automatically.</span>`
                  : `<span>Connect to Wi-Fi or turn on your phone Hotspot so radios and phones can reach this device.</span> <span class="mono">:${ep.port}</span>`
              }
            </div>
          </div>
          ${
            copyValue
              ? `<div class="option-actions">
                  <button type="button" class="btn btn-sm" data-rl-copy-ip="${esc(copyValue)}">Copy IP</button>
                </div>`
              : ""
          }
        </div>`
      : "";

    const vtxSubCardHtml = c.enabled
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
      </div>`
      : "";

    const sharedOptionsCardHtml = anyPilotLinkOn
      ? `
      <div class="card elrs-settings-group" data-radio-link-options>
        ${serverIpRowHtml}
        <div class="option-row">
          <div>
            <div class="option-title">In-flight alert safety</div>
            <div class="option-sub">
              Hold admin buzzes, priority messages, and remote logouts until the pilot disarms.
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
            <div class="option-title">Allow pilot self-claim</div>
            <div class="option-sub">
              ${
                authRequired
                  ? "Turned off automatically while Authentication is enabled. Pilots sign in with the ExpressLRS binding phrase assigned in Pilots."
                  : "Let unpaired radios and phones bind themselves to a pilot slot during sign-in."
              }
            </div>
          </div>
          <label class="switch switch-lg">
            <input
              type="checkbox"
              name="radio_link_self_claim"
              ${!authRequired && c.allowPilotSelfClaim ? "checked" : ""}
              ${authRequired ? "disabled" : ""}
            />
            <span></span>
          </label>
        </div>

        <div class="option-row">
          <div>
            <div class="option-title">Connected devices</div>
            <div class="option-sub">
              ${snap.onlineCount} online now · ${pairedPilots} paired in <a href="#/pilots" class="rc-inline-link">Pilots</a>.${
                c.enabled ? " Flash radios in a web browser from the SlapRF Link docs." : ""
              }
            </div>
          </div>
          <div class="option-actions">
            ${
              c.enabled
                ? `<a class="btn btn-sm" style="text-decoration:none" href="${docsFlasherHref}" target="_blank" rel="noopener noreferrer" data-rl-docs-flasher>Radio Flasher</a>`
                : ""
            }
            <button type="button" class="btn btn-sm btn-armed" data-rl-nav="#/radio-link">${icons.pilotLink(14)}<span>Open Pilot Link</span></button>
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
              Connect EdgeTX radios over local Wi-Fi for live telemetry, voice callouts, VTX channel pushes, and flight-line director controls.
            </div>
          </div>
          <label class="switch switch-lg">
            <input type="checkbox" name="radio_link_enabled" ${c.enabled ? "checked" : ""} />
            <span></span>
          </label>
        </div>
      </div>
      ${vtxSubCardHtml}
      <div class="card">
        <div class="option-row">
          <div>
            <div class="option-title">Enable Mobile Link</div>
            <div class="option-sub">
              Allow pilots on local Wi-Fi to scan a QR code and open Mobile Link in their phone browser for check-in, VTX channel picks, heat queues, and live lap callouts.
            </div>
          </div>
          <label class="switch switch-lg">
            <input type="checkbox" name="mobile_link_enabled" ${c.mobileEnabled ? "checked" : ""} />
            <span></span>
          </label>
        </div>
      </div>
      ${sharedOptionsCardHtml}`;

    scanCustomSelects(this.el);
  }
}
