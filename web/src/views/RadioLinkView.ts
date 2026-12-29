import {
  ANDROID_LAN_CHANGED_EVENT,
  copyTextToClipboard,
  getAndroidLanStatus,
  isNativeHostApp,
} from "../core/android_bridge";
import { Component } from "../core/component";
import { scanCustomSelects } from "../core/custom_select";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { renderQrSvg } from "../core/qr_svg";
import { ApiClient } from "../services/api_client";
import {
  capabilitiesSnapshot,
  probeCapabilities,
  subscribeCapabilities,
} from "../services/capabilities";
import {
  buzzRadioHandset,
  fetchRadioLinkSnapshot,
  messageRadioHandset,
  unpairRadioHandset,
} from "../services/radio_link_api";
import { AppStore } from "../state/store";
import { PilotSlot } from "../types/models";
import {
  formatBandChannelCode,
  handsetIcon,
  RadioHandsetSession,
} from "../types/radio_link";
import { showToast } from "../widgets/Toast";

interface FleetRow {
  targetKey: string;
  uidDisplay: string;
  slotIndex: number;
  callsign: string;
  color: string;
  channelCode: string;
  online: boolean;
  armed: boolean;
  isDirector: boolean;
  remoteAddr: string;
  mdnsHost: string;
  deviceKind?: "radio" | "fly" | "both";
}

function formatPortalHref(hostOrIp: string): string {
  const clean = (hostOrIp || "").trim();
  if (!clean || clean === "—" || clean.toLowerCase() === "sim") return "";
  if (!/^[a-z0-9.:-]+$/i.test(clean)) return "";
  if (clean.includes(":") && !clean.startsWith("[")) {
    return `http://[${clean}]`;
  }
  return `http://${clean}`;
}

function renderPortalEndpointHtml(hostOrIp: string, online: boolean): string {
  const clean = (hostOrIp || "").trim();
  if (!clean) return "";
  const href = online ? formatPortalHref(clean) : "";
  if (!href) {
    return `<span class="rl-link-meta mono">${esc(clean)}</span>`;
  }
  return `<a class="rl-link-anchor mono" href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="Open ${esc(clean)} web portal">${esc(clean)}</a>`;
}

function renderDeviceKindIconsHtml(
  online: boolean,
  deviceKind?: "radio" | "fly" | "both"
): string {
  if (!online || !deviceKind) return "";
  if (deviceKind === "fly") {
    return `<span class="rl-device-ico" data-rl-device="fly" title="Mobile Link phone app" aria-label="Mobile Link phone app">${icons.smartphone(14)}</span>`;
  }
  if (deviceKind === "both") {
    return `<span class="rl-device-ico" data-rl-device="both" title="EdgeTX radio and Mobile Link phone app" aria-label="EdgeTX radio and Mobile Link phone app">${handsetIcon(14)}${icons.smartphone(14)}</span>`;
  }
  return `<span class="rl-device-ico" data-rl-device="radio" title="EdgeTX radio" aria-label="EdgeTX radio">${handsetIcon(14)}</span>`;
}

function resolveKnownChannelCode(pilot?: PilotSlot, fallbackCode?: string): string {
  const trimmed = (fallbackCode ?? "").trim();
  if (trimmed && trimmed !== "—" && trimmed.toUpperCase() !== "OFF") {
    return trimmed;
  }
  if (!pilot || !pilot.channel || pilot.channel <= 0) return "";
  return formatBandChannelCode(pilot.band, pilot.channel) || "";
}

function stripUidSeparators(uid: string): string {
  return (uid || "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
}

function formatUidColons(uid: string): string {
  const clean = stripUidSeparators(uid);
  if (clean.length === 12) {
    return clean.match(/.{1,2}/g)!.join(":");
  }
  return (uid || "").trim().toUpperCase();
}

/** Top-level Radio Link workspace (`#/radio-link`): connected & paired EdgeTX handsets on venue Wi-Fi. */
export class RadioLinkView extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
  private readonly revealedUids = new Set<string>();
  private mobileSelectedRadioKey: string | null = null;
  private lastOpenedRadioKey: string | null = null;
  private drawerClosing = false;
  private drawerCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private drawerDragStartY: number | null = null;
  private modalTarget: { key: string; label: string; color?: string } | null = null;
  private modalMessage = "";
  private modalSending = false;
  private qrModalOpen = false;
  private selectedQrIp = "";
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private isActiveView = true;
  private renderedSig = "";
  private renderedDesktopSig = "";
  private renderedMobilePillsSig = "";
  private renderedModalSig = "";

  constructor(el: HTMLElement, store: AppStore, api: ApiClient) {
    super(el);
    this.store = store;
    this.api = api;

    this.listen(el, "click", this.handleClick);
    this.listen(el, "change", this.handleChange);
    this.listen(el, "input", this.handleInput);
    this.listen(el, "submit", this.handleSubmit);
    this.listen(el, "pointerdown", this.handleDrawerPointerDown);
    this.listen(el, "pointermove", this.handleDrawerPointerMove);
    this.listen(el, "pointerup", this.handleDrawerPointerUp);
    this.listen(el, "pointercancel", this.handleDrawerPointerUp);
    this.listen(el, "animationend", (ev) => {
      const ae = ev as AnimationEvent;
      if (ae.animationName === "pilot-drawer-slide-up" && ae.target instanceof HTMLElement) {
        ae.target.classList.remove("is-entering");
      }
    });
    if (typeof window !== "undefined") {
      this.listen(window, "keydown", this.handleKeyDown);
    }

    this.onDispose(
      store.subscribe(["config", "status", "race", "practice"], () => {
        if (!this.modalTarget && !this.qrModalOpen && !this.drawerClosing) {
          this.renderIfChanged();
        }
      })
    );
    this.onDispose(
      subscribeCapabilities(() => {
        if (this.qrModalOpen) {
          this.render();
        }
      })
    );
    if (typeof window !== "undefined") {
      this.listen(window, ANDROID_LAN_CHANGED_EVENT, () => {
        if (this.qrModalOpen) {
          this.render();
        }
      });
    }
    this.onDispose(() => {
      this.stopPolling();
      if (this.drawerCloseTimer !== null) {
        clearTimeout(this.drawerCloseTimer);
        this.drawerCloseTimer = null;
      }
    });

    this.render();
    this.startPolling();
    void this.refreshNow();
  }

  public onActivate(): void {
    this.isActiveView = true;
    this.startPolling();
    void this.refreshNow();
  }

  public onDeactivate(): void {
    this.isActiveView = false;
    this.stopPolling();
  }

  private startPolling(): void {
    if (this.pollTimer !== null || typeof window === "undefined") return;
    this.pollTimer = window.setInterval(() => {
      if (!this.isActiveView || this.modalTarget) return;
      void this.refreshNow();
    }, 2000);
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async refreshNow(): Promise<void> {
    try {
      await fetchRadioLinkSnapshot(this.api, this.store);
      if (!this.modalTarget && !this.drawerClosing) {
        this.renderIfChanged();
      }
    } catch {
      // Keep last known store snapshot on transient offline hiccup
    }
  }

  private isPilotAnyEventDirector(slotIndex: number, cleanUid: string): boolean {
    if (slotIndex <= 0 && !cleanUid) return false;
    const cfg = this.store.radioLink.config;
    for (const slots of Object.values(cfg.eventDirectors)) {
      if (slotIndex > 0 && Array.isArray(slots) && slots.includes(slotIndex)) {
        return true;
      }
    }
    for (const r of this.store.races) {
      if (slotIndex > 0 && r.directorSlotIndex === slotIndex) return true;
      if (cleanUid && stripUidSeparators(r.directorRadioUid ?? "") === cleanUid) return true;
    }
    for (const p of this.store.practiceSessions) {
      if (slotIndex > 0 && p.directorSlotIndex === slotIndex) return true;
      if (cleanUid && stripUidSeparators(p.directorRadioUid ?? "") === cleanUid) return true;
    }
    return false;
  }

  private buildFleetRows(): FleetRow[] {
    const snap = this.store.radioLink;
    const pilotsBySlot = new Map<number, PilotSlot>();
    for (const p of this.store.pilots) {
      pilotsBySlot.set(p.slotIndex, p);
    }

    const seenSlots = new Set<number>();
    const seenUids = new Set<string>();
    const rows: FleetRow[] = [];

    const pushSessionRow = (s: RadioHandsetSession) => {
      const slot = s.pilotSlotIndex;
      const pilot = slot > 0 ? pilotsBySlot.get(slot) : undefined;
      const cleanUid = stripUidSeparators(
        s.uid || pilot?.elrsRadioUid || pilot?.elrsGogglesUid || ""
      );
      const uidDisplay = cleanUid ? formatUidColons(cleanUid) : "";
      if (slot > 0) seenSlots.add(slot);
      if (cleanUid) seenUids.add(cleanUid);
      const targetKey = cleanUid || `slot:${slot}`;
      rows.push({
        targetKey,
        uidDisplay,
        slotIndex: slot,
        callsign:
          s.callsign ||
          pilot?.callsign ||
          (slot > 0 ? `Pilot ${slot}` : "Unassigned handset"),
        color: s.color || pilot?.color || "#64748b",
        channelCode: resolveKnownChannelCode(pilot, s.channelCode),
        online: Boolean(s.online),
        armed: Boolean(s.online && s.armed),
        isDirector: Boolean(s.isDirector || this.isPilotAnyEventDirector(slot, cleanUid)),
        remoteAddr: (s.remoteIp || "").trim(),
        mdnsHost: (s.mdnsHost || "").trim().toLowerCase(),
        deviceKind: s.deviceKind,
      });
    };

    for (const s of snap.sessions) {
      pushSessionRow(s);
    }

    for (const p of this.store.pilots) {
      const cleanUid = stripUidSeparators(p.elrsRadioUid || p.elrsGogglesUid || "");
      if (!cleanUid) continue;
      if (seenSlots.has(p.slotIndex) || seenUids.has(cleanUid)) continue;
      rows.push({
        targetKey: cleanUid,
        uidDisplay: formatUidColons(cleanUid),
        slotIndex: p.slotIndex,
        callsign: p.callsign,
        color: p.color || "#64748b",
        channelCode: resolveKnownChannelCode(p),
        online: false,
        armed: false,
        isDirector: this.isPilotAnyEventDirector(p.slotIndex, cleanUid),
        remoteAddr: "",
        mdnsHost: "",
      });
    }

    rows.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      if (a.armed !== b.armed) return a.armed ? -1 : 1;
      if (a.slotIndex !== b.slotIndex) {
        if (a.slotIndex === 0) return 1;
        if (b.slotIndex === 0) return -1;
        return a.slotIndex - b.slotIndex;
      }
      return a.callsign.localeCompare(b.callsign);
    });

    return rows;
  }

  private computeSig(): string {
    const snap = this.store.radioLink;
    const rows = this.buildFleetRows();
    return [
      snap.onlineCount,
      snap.armedCount,
      snap.config.enabled ? 1 : 0,
      snap.config.mobileEnabled ? 1 : 0,
      snap.config.holdAlertsWhenArmed,
      rows
        .map(
          (r) =>
            `${r.targetKey}:${r.online ? 1 : 0}:${r.armed ? 1 : 0}:${r.channelCode}:${r.remoteAddr}:${r.mdnsHost}:${r.isDirector ? 1 : 0}:${r.deviceKind ?? ""}`
        )
        .join("|"),
      this.store.pilots
        .map((p) => `${p.slotIndex}:${p.callsign}:${p.elrsRadioUid ?? ""}:${p.elrsGogglesUid ?? ""}`)
        .join("|"),
      Array.from(this.revealedUids).sort().join(","),
      this.mobileSelectedRadioKey ?? "",
      this.modalTarget ? `${this.modalTarget.key}:${this.modalSending ? 1 : 0}` : "",
      this.qrModalOpen ? `qr:${this.selectedQrIp}` : "",
    ].join("::");
  }

  private closeMobileDrawer(immediate = false, onClosed?: () => void): void {
    const overlay = this.el.querySelector<HTMLElement>(".pilot-dir-mobile-drawer-overlay");
    if (!overlay || immediate) {
      if (this.drawerCloseTimer !== null) {
        clearTimeout(this.drawerCloseTimer);
        this.drawerCloseTimer = null;
      }
      this.drawerClosing = false;
      this.mobileSelectedRadioKey = null;
      this.lastOpenedRadioKey = null;
      this.render();
      onClosed?.();
      return;
    }
    if (this.mobileSelectedRadioKey === null || this.drawerClosing) return;
    this.drawerClosing = true;
    overlay.classList.add("is-closing");
    this.el.querySelectorAll<HTMLElement>(".pilot-dir-mobile-pill.is-selected").forEach((pill) => {
      pill.classList.remove("is-selected");
      pill.setAttribute("aria-selected", "false");
    });
    if (this.drawerCloseTimer !== null) {
      clearTimeout(this.drawerCloseTimer);
    }
    this.drawerCloseTimer = setTimeout(() => {
      this.drawerCloseTimer = null;
      if (!this.drawerClosing) return;
      this.drawerClosing = false;
      this.mobileSelectedRadioKey = null;
      this.lastOpenedRadioKey = null;
      this.render();
      onClosed?.();
    }, 305);
  }

  private handleDrawerPointerDown = (e: Event): void => {
    const pe = e as PointerEvent;
    const t = pe.target as HTMLElement | null;
    if (!t || !t.closest("[data-rl-drawer-handle]")) return;
    if (pe.button !== 0 && pe.pointerType === "mouse") return;
    this.drawerDragStartY = pe.clientY;
  };

  private handleDrawerPointerMove = (e: Event): void => {
    if (this.drawerDragStartY === null) return;
    const pe = e as PointerEvent;
    if (pe.clientY - this.drawerDragStartY >= 22) {
      this.drawerDragStartY = null;
      this.closeMobileDrawer();
    }
  };

  private handleDrawerPointerUp = (): void => {
    this.drawerDragStartY = null;
  };

  private renderIfChanged(force = false): void {
    const next = this.computeSig();
    if (!force && next === this.renderedSig) return;
    this.render();
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      if (this.qrModalOpen) {
        e.preventDefault();
        this.qrModalOpen = false;
        this.render();
        return;
      }
      if (this.modalTarget && !this.modalSending) {
        e.preventDefault();
        this.modalTarget = null;
        this.render();
        return;
      }
      if (this.mobileSelectedRadioKey !== null) {
        e.preventDefault();
        this.closeMobileDrawer();
      }
    }
  };

  private handleChange = (e: Event): void => {
    const t = e.target;
    if (t instanceof HTMLSelectElement && t.hasAttribute("data-rl-qr-ip")) {
      this.selectedQrIp = t.value;
      this.render();
    }
  };

  private handleInput = (e: Event): void => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (t.name === "rl_modal_message") {
      this.modalMessage = t.value;
      const clearBtn = this.el.querySelector<HTMLElement>("[data-rl-clear-msg]");
      const wrap = t.closest<HTMLElement>(".ai-key-pass-wrap");
      if (clearBtn) clearBtn.hidden = this.modalMessage.length === 0;
      wrap?.classList.toggle("has-clear", this.modalMessage.length > 0);
    }
  };

  private handleSubmit = (e: Event): void => {
    const form = (e.target as HTMLElement | null)?.closest<HTMLFormElement>("form[data-rl-msg-form]");
    if (!form || !this.modalTarget) return;
    e.preventDefault();
    const msg = this.modalMessage.trim();
    if (!msg) {
      const input = form.querySelector<HTMLInputElement>("input[name='rl_modal_message']");
      input?.focus();
      return;
    }
    const target = this.modalTarget;
    this.modalSending = true;
    this.render();
    void messageRadioHandset(this.api, this.store, target.key, msg, "Notification")
      .then(() => {
        this.modalSending = false;
        this.modalTarget = null;
        this.modalMessage = "";
        this.render();
      })
      .catch((err) => {
        this.modalSending = false;
        this.render();
        showToast(err instanceof Error ? err.message : String(err), "error");
      });
  };

  private handleClick = (e: Event): void => {
    const t = e.target as HTMLElement | null;
    if (!t) return;

    const mobRadioPill = t.closest<HTMLButtonElement>("button[data-rl-mobile-radio]");
    if (mobRadioPill) {
      const key = mobRadioPill.dataset.rlMobileRadio || "";
      if (!key) return;
      if (this.mobileSelectedRadioKey === key && !this.drawerClosing) {
        this.closeMobileDrawer();
        return;
      }
      if (this.drawerCloseTimer !== null) {
        clearTimeout(this.drawerCloseTimer);
        this.drawerCloseTimer = null;
      }
      this.drawerClosing = false;
      this.mobileSelectedRadioKey = key;
      this.render();
      return;
    }

    if (t.closest("[data-rl-drawer-close]")) {
      e.preventDefault();
      this.closeMobileDrawer();
      return;
    }

    const eyeBtn = t.closest<HTMLButtonElement>("button[data-rl-toggle-uid]");
    if (eyeBtn) {
      const uidKey = eyeBtn.dataset.rlToggleUid || "";
      if (!uidKey) return;
      if (this.revealedUids.has(uidKey)) this.revealedUids.delete(uidKey);
      else this.revealedUids.add(uidKey);
      this.render();
      return;
    }

    const buzzBtn = t.closest<HTMLButtonElement>("button[data-rl-buzz]");
    if (buzzBtn) {
      const target = buzzBtn.dataset.rlBuzz || "";
      if (!target) return;
      void buzzRadioHandset(this.api, this.store, target).catch((err) => {
        showToast(err instanceof Error ? err.message : String(err), "error");
      });
      return;
    }

    const msgBtn = t.closest<HTMLButtonElement>("button[data-rl-msg]");
    if (msgBtn) {
      const key = msgBtn.dataset.rlMsg || "";
      const label = msgBtn.dataset.rlLabel || "Pilot";
      const color = msgBtn.dataset.rlColor || undefined;
      if (!key) return;
      if (this.drawerCloseTimer !== null) {
        clearTimeout(this.drawerCloseTimer);
        this.drawerCloseTimer = null;
      }
      this.drawerClosing = false;
      this.mobileSelectedRadioKey = null;
      this.lastOpenedRadioKey = null;
      this.modalTarget = { key, label, color };
      this.modalMessage = "";
      this.render();
      const input = this.el.querySelector<HTMLInputElement>("input[name='rl_modal_message']");
      input?.focus();
      return;
    }

    if (t.closest("[data-rl-action='open-pilot-qr']")) {
      if (!this.store.radioLink.config.mobileEnabled) return;
      this.qrModalOpen = true;
      this.render();
      void probeCapabilities();
      return;
    }

    const copyFlyBtn = t.closest<HTMLButtonElement>("button[data-rl-copy-fly-url]");
    if (copyFlyBtn) {
      const flyUrl = copyFlyBtn.dataset.rlCopyFlyUrl || "";
      if (flyUrl) {
        void copyTextToClipboard(flyUrl).then((ok) => {
          if (!ok) return;
          showToast("Copied Mobile Link URL.", "success", { title: "Copied", durationMs: 2200 });
        });
      }
      return;
    }

    if (t.hasAttribute("data-rl-qr-backdrop") || t.closest("[data-rl-qr-close]")) {
      this.qrModalOpen = false;
      this.render();
      return;
    }

    if (t.closest("[data-rl-action='open-broadcast']")) {
      this.modalTarget = { key: "all", label: "Broadcast" };
      this.modalMessage = "";
      this.render();
      const input = this.el.querySelector<HTMLInputElement>("input[name='rl_modal_message']");
      input?.focus();
      return;
    }

    const unpairBtn = t.closest<HTMLButtonElement>("button[data-rl-unpair]");
    if (unpairBtn) {
      const target = unpairBtn.dataset.rlUnpair || "";
      const label = unpairBtn.dataset.rlLabel || "handset";
      if (!target) return;
      void unpairRadioHandset(this.api, this.store, target)
        .then(() => {
          if (this.drawerCloseTimer !== null) {
            clearTimeout(this.drawerCloseTimer);
            this.drawerCloseTimer = null;
          }
          this.drawerClosing = false;
          this.mobileSelectedRadioKey = null;
          this.lastOpenedRadioKey = null;
          this.render();
          showToast(`Unpaired ${label}.`);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : String(err), "error");
        });
      return;
    }

    if (t.closest("[data-rl-clear-msg]") && this.modalTarget) {
      this.modalMessage = "";
      const input = this.el.querySelector<HTMLInputElement>("input[name='rl_modal_message']");
      if (input) {
        input.value = "";
        input.focus();
      }
      const clearBtn = this.el.querySelector<HTMLElement>("[data-rl-clear-msg]");
      const wrap = input?.closest<HTMLElement>(".ai-key-pass-wrap");
      if (clearBtn) clearBtn.hidden = true;
      wrap?.classList.remove("has-clear");
      return;
    }

    if ((t.hasAttribute("data-rl-modal-backdrop") || t.closest("[data-rl-modal-close]")) && !this.modalSending) {
      this.modalTarget = null;
      this.render();
    }
  };

  private renderUidCell(uidHex: string, rowId: string): string {
    if (!uidHex) {
      return `<span class="rl-muted-note">—</span>`;
    }
    const revealed = this.revealedUids.has(rowId);
    const display = revealed ? esc(uidHex) : "••••••••••••";
    const btnTitle = revealed ? "Hide UID" : "Show UID";
    return `
      <div class="rl-uid-cell">
        <span class="mono rl-uid-text">${display}</span>
        <button
          type="button"
          class="ai-key-inline-btn rl-uid-eye"
          data-rl-toggle-uid="${esc(rowId)}"
          title="${btnTitle}"
          aria-label="${btnTitle}"
        >${revealed ? icons.eyeOff(18) : icons.eye(18)}</button>
      </div>`;
  }

  private renderConnectedRadiosMobileDrawer(rows: FleetRow[]): string {
    if (!this.mobileSelectedRadioKey) {
      this.lastOpenedRadioKey = null;
      return "";
    }
    const r = rows.find((x) => x.targetKey === this.mobileSelectedRadioKey);
    if (!r) {
      this.lastOpenedRadioKey = null;
      return "";
    }
    const shouldAnimateEntry = this.lastOpenedRadioKey !== r.targetKey;
    this.lastOpenedRadioKey = r.targetKey;
    const unpairTitle = r.armed
      ? "Disarm CH5 before unpairing handset"
      : `Unpair ${r.callsign}`;

    return `
      <div class="pilot-dir-mobile-drawer-overlay" data-rl-radio-drawer="${esc(r.targetKey)}" role="dialog" aria-modal="true" aria-label="${esc(r.callsign)} handset">
        <div class="pilot-dir-mobile-drawer-backdrop" data-rl-drawer-close="1"></div>
        <div class="pilot-dir-mobile-editor ${shouldAnimateEntry ? "is-entering" : ""}">
          <div class="dir-mobile-drawer-top-bar" data-rl-drawer-handle="1">
            <button
              type="button"
              class="pilot-dir-mobile-drawer-handle"
              data-rl-drawer-handle="1"
              data-rl-drawer-close="1"
              aria-label="Dismiss handset actions"
              title="Pull down or tap to dismiss"
            >
              <span class="pilot-dir-mobile-drawer-grip" aria-hidden="true"></span>
            </button>
          </div>
          <div class="pilot-dir-mobile-editor-head">
            <div class="pilot-dir-mobile-editor-title">
              <span
                class="dot rl-pilot-led ${r.online ? "is-live" : "is-flat"}"
                style="--c:${esc(r.color)}"
                title="${r.online ? "Online" : "Offline"}"
              ></span>
              <strong class="rl-pilot-name">${esc(r.callsign)}</strong>
              ${r.channelCode ? `<span class="badge mono">${esc(r.channelCode)}</span>` : ""}
              ${r.isDirector ? `<span class="race-state-pill is-review">Director</span>` : ""}
              ${renderDeviceKindIconsHtml(r.online, r.deviceKind)}
            </div>
            <div class="pilot-dir-mobile-editor-head-actions" data-rl-ip="${esc(`${r.online ? 1 : 0}:${r.remoteAddr}`)}">
              ${
                r.remoteAddr
                  ? r.deviceKind === "fly"
                    ? `<span class="rl-link-meta mono">${esc(r.remoteAddr)}</span>`
                    : renderPortalEndpointHtml(r.remoteAddr, r.online)
                  : ""
              }
            </div>
          </div>
          <div class="pilot-dir-mobile-grid">
            <div class="rl-drawer-uid-row" data-rl-drawer-portal-row ${r.mdnsHost ? "" : "hidden"}>
              <div class="rl-drawer-uid-meta">
                <div class="rl-drawer-uid-label">Web portal</div>
                <div class="rl-drawer-uid-desc">Backpack Wi-Fi settings</div>
              </div>
              <span class="rl-drawer-uid-val" data-rl-drawer-portal>${
                r.mdnsHost ? renderPortalEndpointHtml(r.mdnsHost, r.online) : "—"
              }</span>
            </div>
            <div class="rl-drawer-uid-row" data-rl-drawer-uid-row>
              <div class="rl-drawer-uid-meta">
                <div class="rl-drawer-uid-label">Handset UID</div>
                <div class="rl-drawer-uid-desc">ExpressLRS TX address</div>
              </div>
              <span class="mono rl-drawer-uid-val" data-rl-drawer-uid>${esc(r.uidDisplay || "—")}</span>
            </div>
          </div>
          <div class="dir-mobile-drawer-actions rl-mobile-drawer-actions">
            <button
              type="button"
              class="btn btn-ghost dir-mobile-drawer-btn"
              data-rl-buzz="${esc(r.targetKey)}"
              data-rl-label="${esc(r.callsign)}"
              aria-label="Buzz ${esc(r.callsign)}"
            >${icons.megaphone(15)}<span>Buzz</span></button>
            <button
              type="button"
              class="btn btn-ghost dir-mobile-drawer-btn"
              data-rl-msg="${esc(r.targetKey)}"
              data-rl-label="${esc(r.callsign)}"
              data-rl-color="${esc(r.color)}"
              aria-label="Message ${esc(r.callsign)}"
            >${icons.chat(15)}<span>Message</span></button>
            <button
              type="button"
              class="btn btn-ghost dir-mobile-drawer-btn"
              data-rl-unpair="${esc(r.targetKey)}"
              data-rl-label="${esc(r.callsign)}"
              title="${esc(unpairTitle)}"
              aria-label="Unpair ${esc(r.callsign)}"
              ${r.armed || (r.slotIndex === 0 && !r.uidDisplay) ? "disabled" : ""}
            >${icons.ban(15)}<span>Unpair</span></button>
          </div>
        </div>
      </div>`;
  }

  private patchOpenMobileRadioDrawer(
    overlay: HTMLElement,
    slotHost: HTMLElement,
    rows: FleetRow[]
  ): void {
    const r =
      this.mobileSelectedRadioKey !== null
        ? rows.find((x) => x.targetKey === this.mobileSelectedRadioKey)
        : undefined;
    if (!r) {
      this.mobileSelectedRadioKey = null;
      this.lastOpenedRadioKey = null;
      slotHost.innerHTML = "";
      return;
    }

    overlay.setAttribute("aria-label", `${r.callsign} handset`);
    const titleWrap = overlay.querySelector<HTMLElement>(".pilot-dir-mobile-editor-title");
    if (titleWrap) {
      const titleHtml = `
        <span
          class="dot rl-pilot-led ${r.online ? "is-live" : "is-flat"}"
          style="--c:${esc(r.color)}"
          title="${r.online ? "Online" : "Offline"}"
        ></span>
        <strong class="rl-pilot-name">${esc(r.callsign)}</strong>
        ${r.channelCode ? `<span class="badge mono">${esc(r.channelCode)}</span>` : ""}
        ${r.isDirector ? `<span class="race-state-pill is-review">Director</span>` : ""}`;
      if (titleWrap.dataset.rlTitleSig !== `${r.online}:${r.color}:${r.callsign}:${r.channelCode}:${r.isDirector}`) {
        titleWrap.dataset.rlTitleSig = `${r.online}:${r.color}:${r.callsign}:${r.channelCode}:${r.isDirector}`;
        titleWrap.innerHTML = titleHtml;
      }
    }

    const headActions = overlay.querySelector<HTMLElement>(".pilot-dir-mobile-editor-head-actions");
    if (headActions) {
      const nextIpSig = `${r.online ? 1 : 0}:${r.remoteAddr}`;
      const nextIpHtml = r.remoteAddr ? renderPortalEndpointHtml(r.remoteAddr, r.online) : "";
      if (headActions.dataset.rlIp !== nextIpSig) {
        headActions.dataset.rlIp = nextIpSig;
        headActions.innerHTML = nextIpHtml;
      }
    }

    const portalRow = overlay.querySelector<HTMLElement>("[data-rl-drawer-portal-row]");
    const portalVal = overlay.querySelector<HTMLElement>("[data-rl-drawer-portal]");
    if (portalRow && portalVal) {
      portalRow.hidden = !r.mdnsHost;
      const nextPortalSig = `${r.online ? 1 : 0}:${r.mdnsHost}`;
      if (portalVal.dataset.rlPortalSig !== nextPortalSig) {
        portalVal.dataset.rlPortalSig = nextPortalSig;
        portalVal.innerHTML = r.mdnsHost ? renderPortalEndpointHtml(r.mdnsHost, r.online) : "—";
      }
    }

    const uidEl = overlay.querySelector<HTMLElement>("[data-rl-drawer-uid]");
    const nextUid = r.uidDisplay || "—";
    if (uidEl && uidEl.textContent !== nextUid) {
      uidEl.textContent = nextUid;
    }

    const buzzBtn = overlay.querySelector<HTMLButtonElement>("button[data-rl-buzz]");
    if (buzzBtn) {
      buzzBtn.dataset.rlLabel = r.callsign;
      buzzBtn.setAttribute("aria-label", `Buzz ${r.callsign}`);
    }
    const msgBtn = overlay.querySelector<HTMLButtonElement>("button[data-rl-msg]");
    if (msgBtn) {
      msgBtn.dataset.rlLabel = r.callsign;
      msgBtn.dataset.rlColor = r.color;
      msgBtn.setAttribute("aria-label", `Message ${r.callsign}`);
    }
    const unpairBtn = overlay.querySelector<HTMLButtonElement>("button[data-rl-unpair]");
    if (unpairBtn) {
      const unpairDisabled = r.armed || (r.slotIndex === 0 && !r.uidDisplay);
      const unpairTitle = r.armed ? "Disarm CH5 before unpairing handset" : `Unpair ${r.callsign}`;
      unpairBtn.disabled = unpairDisabled;
      unpairBtn.title = unpairTitle;
      unpairBtn.dataset.rlLabel = r.callsign;
      unpairBtn.setAttribute("aria-label", `Unpair ${r.callsign}`);
    }
  }

  private renderMobilePillsInner(rows: FleetRow[]): string {
    if (rows.length === 0) return "";
    return `
      <div class="pilot-dir-mobile-pills" role="listbox" aria-label="Connected radios">
        ${rows
          .map((r) => {
            const isSelected = !this.drawerClosing && this.mobileSelectedRadioKey === r.targetKey;
            return `
              <button
                type="button"
                role="option"
                aria-selected="${isSelected ? "true" : "false"}"
                class="pilot-dir-mobile-pill ${isSelected ? "is-selected" : ""}"
                data-rl-mobile-radio="${esc(r.targetKey)}"
                title="${esc(r.callsign)}"
              >
                <span
                  class="dot rl-pilot-led ${r.online ? "is-live" : "is-flat"}"
                  style="--c:${esc(r.color)}"
                ></span>
                <span class="pilot-dir-mobile-pill-name">${esc(r.callsign)}</span>
                ${r.channelCode ? `<span class="badge mono">${esc(r.channelCode)}</span>` : ""}
                ${r.isDirector ? `<span class="badge pilot-elrs-badge mono">DIR</span>` : ""}
                ${renderDeviceKindIconsHtml(r.online, r.deviceKind)}
              </button>`;
          })
          .join("")}
      </div>`;
  }

  private renderDesktopLinkCell(r: FleetRow): string {
    const parts: string[] = [];
    if (r.mdnsHost) {
      parts.push(renderPortalEndpointHtml(r.mdnsHost, r.online));
    }
    if (r.remoteAddr && r.remoteAddr.toLowerCase() !== r.mdnsHost) {
      parts.push(
        r.deviceKind === "fly"
          ? `<span class="rl-link-meta mono">${esc(r.remoteAddr)}</span>`
          : renderPortalEndpointHtml(r.remoteAddr, r.online)
      );
    }
    if (parts.length === 0) {
      return `<span class="rl-link-meta mono">—</span>`;
    }
    return parts.join(`<span class="rl-link-sep" aria-hidden="true">·</span>`);
  }

  private renderDesktopTableInner(rows: FleetRow[]): string {
    if (rows.length === 0) {
      return `<div class="empty">No radios or phones have connected yet. Pair a pilot binding phrase in Pilots or connect over local Wi-Fi.</div>`;
    }
    return `
      <div class="table-scroll rl-desktop-table">
        <table class="table rl-fleet-table">
          <thead>
            <tr>
              <th>Pilot</th>
              <th class="rl-col-uid">UID</th>
              <th>Link</th>
              <th class="rl-col-actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${rows
              .map((r) => {
                const unpairTitle = r.armed
                  ? "Disarm CH5 before unpairing handset"
                  : `Unpair ${r.callsign}`;
                return `
                  <tr data-rl-row="${esc(r.targetKey)}">
                    <td>
                      <div class="rl-pilot-cell">
                        <span
                          class="dot rl-pilot-led ${r.online ? "is-live" : "is-flat"}"
                          style="--c:${esc(r.color)}"
                          title="${r.online ? "Online" : "Offline"}"
                          aria-label="${r.online ? "Online" : "Offline"}"
                        ></span>
                        <strong class="rl-pilot-name">${esc(r.callsign)}</strong>
                        ${r.channelCode ? `<span class="badge mono">${esc(r.channelCode)}</span>` : ""}
                        ${r.isDirector ? `<span class="race-state-pill is-review">Director</span>` : ""}
                        ${renderDeviceKindIconsHtml(r.online, r.deviceKind)}
                      </div>
                    </td>
                    <td class="rl-col-uid">${this.renderUidCell(r.uidDisplay, `fleet:${r.targetKey}`)}</td>
                    <td>
                      <div class="rl-link-cell">${this.renderDesktopLinkCell(r)}</div>
                    </td>
                    <td class="rl-col-actions">
                      <div class="rl-row-actions">
                        <button
                          type="button"
                          class="btn btn-sm rl-act-btn"
                          data-rl-buzz="${esc(r.targetKey)}"
                          data-rl-label="${esc(r.callsign)}"
                          title="Buzz ${esc(r.callsign)}"
                          aria-label="Buzz ${esc(r.callsign)}"
                        >${icons.megaphone(14)}<span>Buzz</span></button>
                        <button
                          type="button"
                          class="btn btn-sm rl-act-btn"
                          data-rl-msg="${esc(r.targetKey)}"
                          data-rl-label="${esc(r.callsign)}"
                          data-rl-color="${esc(r.color)}"
                          title="Message ${esc(r.callsign)}"
                          aria-label="Message ${esc(r.callsign)}"
                        >${icons.chat(14)}<span>Message</span></button>
                        <button
                          type="button"
                          class="btn btn-sm rl-act-btn"
                          data-rl-unpair="${esc(r.targetKey)}"
                          data-rl-label="${esc(r.callsign)}"
                          title="${esc(unpairTitle)}"
                          aria-label="Unpair ${esc(r.callsign)}"
                          ${r.armed || (r.slotIndex === 0 && !r.uidDisplay) ? "disabled" : ""}
                        >${icons.ban(14)}<span>Unpair</span></button>
                      </div>
                    </td>
                  </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  private resolvePilotFlyEndpoint(): {
    ips: string[];
    activeIp: string;
    url: string;
    needsWifiHint: boolean;
  } {
    const caps = capabilitiesSnapshot();
    if (isNativeHostApp()) {
      const lan = getAndroidLanStatus();
      const ips = lan?.ips ?? [];
      const port = lan?.port && lan.port > 0 ? lan.port : caps.lanPort || 8090;
      const activeIp = ips.includes(this.selectedQrIp) ? this.selectedQrIp : (ips[0] || "");
      const url = activeIp ? `http://${activeIp}:${port}/fly/` : `http://127.0.0.1:${port}/fly/`;
      return { ips, activeIp, url, needsWifiHint: ips.length === 0 };
    }
    if (caps.portable) {
      const ips = caps.lanIPs ?? [];
      let port = caps.lanPort && caps.lanPort > 0 ? caps.lanPort : 8090;
      if (!caps.lanPort) {
        try {
          const rawOrigin =
            caps.backendBaseUrl || (typeof window !== "undefined" ? window.location.origin : "");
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
      const activeIp = ips.includes(this.selectedQrIp) ? this.selectedQrIp : (ips[0] || "");
      if (activeIp) {
        const host = activeIp.includes(":") && !activeIp.startsWith("[") ? `[${activeIp}]` : activeIp;
        return { ips, activeIp, url: `http://${host}:${port}/fly/`, needsWifiHint: false };
      }
      const fallbackOrigin =
        caps.backendBaseUrl || (typeof window !== "undefined" ? window.location.origin : `http://127.0.0.1:${port}`);
      return {
        ips: [],
        activeIp: "",
        url: `${fallbackOrigin.replace(/\/+$/, "")}/fly/`,
        needsWifiHint: true,
      };
    }
    const origin = typeof window !== "undefined" ? window.location.origin : "https://slaprf.fly";
    return {
      ips: [],
      activeIp: "",
      url: `${origin.replace(/\/+$/, "")}/fly/`,
      needsWifiHint: false,
    };
  }

  private renderPilotQrModal(): string {
    if (!this.qrModalOpen) return "";
    const ep = this.resolvePilotFlyEndpoint();
    const qrSvg = renderQrSvg(ep.url, 212);
    const ipPickerHtml =
      ep.ips.length > 1
        ? `<label class="field">
            <span>Network address</span>
            <select class="input mono" data-rl-qr-ip aria-label="Network address">
              ${ep.ips
                .map(
                  (ip) =>
                    `<option value="${esc(ip)}" ${ip === ep.activeIp ? "selected" : ""}>${esc(ip)}</option>`
                )
                .join("")}
            </select>
          </label>`
        : "";

    return `
      <div class="slaprf-modal-backdrop is-entered" data-rl-qr-backdrop role="dialog" aria-modal="true" aria-label="Mobile Link QR code">
        <div class="slaprf-modal card elrs-pilot-modal rl-qr-modal-dialog" data-rl-qr-modal>
          <div class="slaprf-modal-head elrs-clean-head">
            <div class="slaprf-modal-title-row">
              <h3 class="rl-modal-title">Mobile Link · QR code</h3>
            </div>
            <button
              type="button"
              class="btn btn-ghost btn-xs"
              data-rl-qr-close="1"
              aria-label="Close"
            >${icons.close(15)}</button>
          </div>
          <div class="slaprf-modal-body elrs-modal-body rl-qr-modal-body">
            <div class="rl-qr-frame">${qrSvg}</div>
            <p class="rl-qr-caption">Pilots on the same Wi-Fi network can scan this code with their phone camera to claim their callsign, pick VTX channels, and join heats.</p>
            ${
              ep.needsWifiHint
                ? `<p class="rl-qr-caption">Connect this device to track Wi-Fi or turn on a Hotspot so phones can reach it.</p>`
                : ""
            }
            ${ipPickerHtml}
            <a
              class="rl-qr-url mono"
              href="${esc(ep.url)}"
              target="_blank"
              rel="noopener noreferrer"
              data-rl-fly-url
            >${esc(ep.url)}</a>
          </div>
          <div class="slaprf-modal-foot elrs-clean-foot">
            <div class="elrs-modal-foot-right">
              <button
                type="button"
                class="btn btn-armed"
                data-rl-copy-fly-url="${esc(ep.url)}"
              >${icons.copy(14)}<span>Copy link</span></button>
            </div>
          </div>
        </div>
      </div>`;
  }

  private renderMessageModal(): string {
    if (!this.modalTarget) return "";
    const hasBody = this.modalMessage.length > 0;
    const headingText = `${this.modalTarget.label} · Priority Message`;
    return `
      <div class="slaprf-modal-backdrop is-entered" data-rl-modal-backdrop role="dialog" aria-modal="true" aria-label="${esc(headingText)}">
        <form class="slaprf-modal card elrs-pilot-modal rl-modal-dialog" data-rl-msg-form>
          <div class="slaprf-modal-head elrs-clean-head">
            <div class="slaprf-modal-title-row">
              ${this.modalTarget.color ? `<span class="dot" style="--c:${esc(this.modalTarget.color)}"></span>` : ""}
              <h3 class="rl-modal-title">${esc(headingText)}</h3>
            </div>
            <button
              type="button"
              class="btn btn-ghost btn-xs"
              data-rl-modal-close="1"
              aria-label="Close"
              ${this.modalSending ? "disabled" : ""}
            >${icons.close(15)}</button>
          </div>
          <div class="slaprf-modal-body elrs-modal-body">
            <label class="field">
              <span>Message</span>
              <div class="flasher-pass-wrap ai-key-pass-wrap${hasBody ? " has-clear" : ""}">
                <input
                  type="text"
                  class="input flasher-pass-input"
                  name="rl_modal_message"
                  maxlength="36"
                  placeholder="Up to 36 characters"
                  value="${esc(this.modalMessage)}"
                  autocomplete="off"
                  ${this.modalSending ? "disabled" : ""}
                />
                <div class="ai-key-inline-actions">
                  <button
                    type="button"
                    class="ai-key-inline-btn ai-key-clear-btn"
                    data-rl-clear-msg="1"
                    title="Clear message"
                    aria-label="Clear message"
                    ${hasBody ? "" : "hidden"}
                  >${icons.close(14)}</button>
                </div>
              </div>
            </label>
          </div>
          <div class="slaprf-modal-foot elrs-clean-foot">
            <div class="elrs-modal-foot-right">
              <button
                type="submit"
                class="btn btn-armed"
                ${this.modalSending ? "disabled" : ""}
              >${icons.send(14)}<span>${this.modalSending ? "Sending…" : "Send to radio"}</span></button>
            </div>
          </div>
        </form>
      </div>`;
  }

  public render(): void {
    this.renderedSig = this.computeSig();
    const rows = this.buildFleetRows();

    const desktopSig = [
      rows
        .map(
          (r) =>
            `${r.targetKey}:${r.online ? 1 : 0}:${r.armed ? 1 : 0}:${r.callsign}:${r.color}:${r.channelCode}:${r.remoteAddr}:${r.isDirector ? 1 : 0}:${r.uidDisplay}:${r.deviceKind ?? ""}`
        )
        .join("|"),
      Array.from(this.revealedUids).sort().join(","),
    ].join("::");

    const mobilePillsSig = [
      rows
        .map(
          (r) =>
            `${r.targetKey}:${r.online ? 1 : 0}:${r.callsign}:${r.color}:${r.channelCode}:${r.isDirector ? 1 : 0}:${r.deviceKind ?? ""}`
        )
        .join("|"),
      this.drawerClosing ? "" : (this.mobileSelectedRadioKey ?? ""),
    ].join("::");

    const qrEp = this.qrModalOpen ? this.resolvePilotFlyEndpoint() : null;
    const modalSig = [
      this.modalTarget
        ? `${this.modalTarget.key}:${this.modalTarget.label}:${this.modalTarget.color ?? ""}:${this.modalSending ? 1 : 0}:${this.store.radioLink.config.holdAlertsWhenArmed ? 1 : 0}`
        : "",
      qrEp ? `qr:${qrEp.url}:${qrEp.ips.join(",")}` : "",
    ].join("::");

    const existingDesktopSlot = this.el.querySelector<HTMLElement>("[data-rl-desktop-slot]");
    const existingMobilePillsSlot = this.el.querySelector<HTMLElement>("[data-rl-mobile-pills-slot]");
    const existingQrBtn = this.el.querySelector<HTMLButtonElement>("button[data-rl-action='open-pilot-qr']");
    const existingBroadcastBtn = this.el.querySelector<HTMLButtonElement>("button[data-rl-action='open-broadcast']");
    const existingDrawerSlot = this.el.querySelector<HTMLElement>("[data-rl-mobile-drawer-slot]");
    const existingModalSlot = this.el.querySelector<HTMLElement>("[data-rl-modal-slot]");
    const mobileLinkOn = Boolean(this.store.radioLink.config.mobileEnabled);
    const qrBtnTitle = mobileLinkOn
      ? "Show QR code for Mobile Link"
      : "Enable Mobile Link in Settings to allow phone connections";

    if (
      existingDesktopSlot &&
      existingMobilePillsSlot &&
      existingQrBtn &&
      existingBroadcastBtn &&
      existingDrawerSlot &&
      existingModalSlot
    ) {
      if (desktopSig !== this.renderedDesktopSig) {
        this.renderedDesktopSig = desktopSig;
        existingDesktopSlot.innerHTML = this.renderDesktopTableInner(rows);
      }
      if (mobilePillsSig !== this.renderedMobilePillsSig) {
        this.renderedMobilePillsSig = mobilePillsSig;
        existingMobilePillsSlot.innerHTML = this.renderMobilePillsInner(rows);
        existingMobilePillsSlot.hidden = rows.length === 0;
      }
      existingQrBtn.disabled = !mobileLinkOn;
      existingQrBtn.title = qrBtnTitle;
      existingBroadcastBtn.disabled = rows.length === 0;

      if (!this.drawerClosing) {
        const existingOverlay = existingDrawerSlot.querySelector<HTMLElement>(
          ".pilot-dir-mobile-drawer-overlay"
        );
        if (
          this.mobileSelectedRadioKey !== null &&
          existingOverlay &&
          existingOverlay.dataset.rlRadioDrawer === this.mobileSelectedRadioKey
        ) {
          this.patchOpenMobileRadioDrawer(existingOverlay, existingDrawerSlot, rows);
        } else {
          existingDrawerSlot.innerHTML = this.renderConnectedRadiosMobileDrawer(rows);
        }
      }

      if (modalSig !== this.renderedModalSig) {
        this.renderedModalSig = modalSig;
        existingModalSlot.innerHTML = this.renderMessageModal() + this.renderPilotQrModal();
        scanCustomSelects(existingModalSlot);
      }
      return;
    }

    this.renderedDesktopSig = desktopSig;
    this.renderedMobilePillsSig = mobilePillsSig;
    this.renderedModalSig = modalSig;

    this.el.innerHTML = `
      <div class="settings">
        <section class="settings-section is-single-col">
          <div class="radiolink-stack">
            <div class="card card-flush">
              <div data-rl-desktop-slot>${this.renderDesktopTableInner(rows)}</div>
              <div class="pilot-dir-mobile-view rl-mobile-pills-view" data-rl-mobile-pills-slot ${rows.length === 0 ? "hidden" : ""}>${this.renderMobilePillsInner(rows)}</div>
            </div>
            <div class="pilot-dir-mobile-footer rl-fleet-footer">
              <button
                type="button"
                class="btn btn-sm pilot-dir-mgp-btn"
                data-rl-action="open-pilot-qr"
                title="${esc(qrBtnTitle)}"
                ${mobileLinkOn ? "" : "disabled"}
              ><span>Mobile Link QR</span></button>
              <button
                type="button"
                class="btn btn-sm pilot-dir-mgp-btn"
                data-rl-action="open-broadcast"
                title="Broadcast priority message to all online devices"
                ${rows.length === 0 ? "disabled" : ""}
              ><span>Broadcast</span></button>
            </div>
            <div class="pilot-dir-mobile-editor-wrap rl-mobile-drawer-wrap" data-rl-mobile-drawer-slot>${this.renderConnectedRadiosMobileDrawer(rows)}</div>
          </div>
          <div data-rl-modal-slot>${this.renderMessageModal()}${this.renderPilotQrModal()}</div>
        </section>
      </div>`;
    scanCustomSelects(this.el);
  }
}
