import { Component } from "../core/component";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { ApiClient } from "../services/api_client";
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
  private modalTitle = "";
  private modalMessage = "";
  private modalSending = false;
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
        if (!this.modalTarget && !this.drawerClosing) {
          this.renderIfChanged();
        }
      })
    );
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
      const cleanUid = stripUidSeparators(s.uid || pilot?.elrsRadioUid || "");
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
      });
    };

    for (const s of snap.sessions) {
      pushSessionRow(s);
    }

    for (const p of this.store.pilots) {
      const cleanUid = stripUidSeparators(p.elrsRadioUid || "");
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
      snap.config.holdAlertsWhenArmed,
      rows
        .map(
          (r) =>
            `${r.targetKey}:${r.online ? 1 : 0}:${r.armed ? 1 : 0}:${r.channelCode}:${r.remoteAddr}:${r.isDirector ? 1 : 0}`
        )
        .join("|"),
      this.store.pilots.map((p) => `${p.slotIndex}:${p.callsign}:${p.elrsRadioUid ?? ""}`).join("|"),
      Array.from(this.revealedUids).sort().join(","),
      this.mobileSelectedRadioKey ?? "",
      this.modalTarget ? `${this.modalTarget.key}:${this.modalSending ? 1 : 0}` : "",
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

  private handleInput = (e: Event): void => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (t.name === "rl_modal_message") {
      this.modalMessage = t.value;
      const clearBtn = this.el.querySelector<HTMLElement>("[data-rl-clear-msg]");
      const wrap = t.closest<HTMLElement>(".ai-key-pass-wrap");
      if (clearBtn) clearBtn.hidden = this.modalMessage.length === 0;
      wrap?.classList.toggle("has-clear", this.modalMessage.length > 0);
    } else if (t.name === "rl_modal_title") {
      this.modalTitle = t.value;
      const clearBtn = this.el.querySelector<HTMLElement>("[data-rl-clear-title]");
      const wrap = t.closest<HTMLElement>(".ai-key-pass-wrap");
      if (clearBtn) clearBtn.hidden = this.modalTitle.length === 0;
      wrap?.classList.toggle("has-clear", this.modalTitle.length > 0);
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
    const title = this.modalTitle.trim() || "Race control";
    this.modalSending = true;
    this.render();
    void messageRadioHandset(this.api, this.store, target.key, msg, title)
      .then((res) => {
        this.modalSending = false;
        this.modalTarget = null;
        this.modalMessage = "";
        this.render();
        showToast(
          target.key === "all"
            ? `Queued priority message for ${res.queued} handset${res.queued === 1 ? "" : "s"}.`
            : `Sent priority message to ${target.label}.`
        );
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
      const label = buzzBtn.dataset.rlLabel || "handset";
      if (!target) return;
      void buzzRadioHandset(this.api, this.store, target)
        .then(() => {
          showToast(`Sent haptic buzz to ${label}.`);
        })
        .catch((err) => {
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
      this.modalTitle = "";
      this.modalMessage = "";
      this.render();
      const input = this.el.querySelector<HTMLInputElement>("input[name='rl_modal_title']");
      input?.focus();
      return;
    }

    if (t.closest("[data-rl-action='open-broadcast']")) {
      this.modalTarget = { key: "all", label: "Broadcast" };
      this.modalTitle = "";
      this.modalMessage = "";
      this.render();
      const input = this.el.querySelector<HTMLInputElement>("input[name='rl_modal_title']");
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

    if (t.closest("[data-rl-clear-title]") && this.modalTarget) {
      this.modalTitle = "";
      const input = this.el.querySelector<HTMLInputElement>("input[name='rl_modal_title']");
      if (input) {
        input.value = "";
        input.focus();
      }
      const clearBtn = this.el.querySelector<HTMLElement>("[data-rl-clear-title]");
      const wrap = input?.closest<HTMLElement>(".ai-key-pass-wrap");
      if (clearBtn) clearBtn.hidden = true;
      wrap?.classList.remove("has-clear");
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
            </div>
            <div class="pilot-dir-mobile-editor-head-actions">
              ${r.remoteAddr ? `<span class="rl-link-meta mono">${esc(r.remoteAddr)}</span>` : ""}
            </div>
          </div>
          <div class="pilot-dir-mobile-grid">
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
      const nextIpHtml = r.remoteAddr ? `<span class="rl-link-meta mono">${esc(r.remoteAddr)}</span>` : "";
      if (headActions.dataset.rlIp !== r.remoteAddr) {
        headActions.dataset.rlIp = r.remoteAddr;
        headActions.innerHTML = nextIpHtml;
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
              </button>`;
          })
          .join("")}
      </div>`;
  }

  private renderDesktopTableInner(rows: FleetRow[]): string {
    if (rows.length === 0) {
      return `<div class="empty">No EdgeTX handsets have connected yet. Pair a pilot radio UID in Pilots or open SlapRF Link on venue Wi-Fi.</div>`;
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
                      </div>
                    </td>
                    <td class="rl-col-uid">${this.renderUidCell(r.uidDisplay, `fleet:${r.targetKey}`)}</td>
                    <td>
                      <div class="rl-link-cell">
                        <span class="rl-link-meta mono">${esc(r.remoteAddr || "—")}</span>
                      </div>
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

  private renderMessageModal(): string {
    if (!this.modalTarget) return "";
    const holdSafety = this.store.radioLink.config.holdAlertsWhenArmed;
    const hasSubject = this.modalTitle.length > 0;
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
              <span>Subject</span>
              <div class="flasher-pass-wrap ai-key-pass-wrap${hasSubject ? " has-clear" : ""}">
                <input
                  type="text"
                  class="input flasher-pass-input"
                  name="rl_modal_title"
                  maxlength="12"
                  placeholder="Race control"
                  value="${esc(this.modalTitle)}"
                  autocomplete="off"
                  ${this.modalSending ? "disabled" : ""}
                />
                <div class="ai-key-inline-actions">
                  <button
                    type="button"
                    class="ai-key-inline-btn ai-key-clear-btn"
                    data-rl-clear-title="1"
                    title="Clear subject"
                    aria-label="Clear subject"
                    ${hasSubject ? "" : "hidden"}
                  >${icons.close(14)}</button>
                </div>
              </div>
            </label>
            <label class="field">
              <span>Body</span>
              <div class="flasher-pass-wrap ai-key-pass-wrap${hasBody ? " has-clear" : ""}">
                <input
                  type="text"
                  class="input flasher-pass-input"
                  name="rl_modal_message"
                  maxlength="36"
                  placeholder="Short message (36 chars max)"
                  value="${esc(this.modalMessage)}"
                  autocomplete="off"
                  ${this.modalSending ? "disabled" : ""}
                />
                <div class="ai-key-inline-actions">
                  <button
                    type="button"
                    class="ai-key-inline-btn ai-key-clear-btn"
                    data-rl-clear-msg="1"
                    title="Clear body"
                    aria-label="Clear body"
                    ${hasBody ? "" : "hidden"}
                  >${icons.close(14)}</button>
                </div>
              </div>
            </label>
            <p class="rl-modal-hint">
              ${
                holdSafety
                  ? "Opens a priority alert with haptic buzz on disarmed radios. Pilots currently armed on CH5 receive it as soon as they land and disarm."
                  : "Delivers immediately to the handset screen with haptic buzz."
              }
            </p>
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
            `${r.targetKey}:${r.online ? 1 : 0}:${r.armed ? 1 : 0}:${r.callsign}:${r.color}:${r.channelCode}:${r.remoteAddr}:${r.isDirector ? 1 : 0}:${r.uidDisplay}`
        )
        .join("|"),
      Array.from(this.revealedUids).sort().join(","),
    ].join("::");

    const mobilePillsSig = [
      rows
        .map(
          (r) =>
            `${r.targetKey}:${r.online ? 1 : 0}:${r.callsign}:${r.color}:${r.channelCode}:${r.isDirector ? 1 : 0}`
        )
        .join("|"),
      this.drawerClosing ? "" : (this.mobileSelectedRadioKey ?? ""),
    ].join("::");

    const modalSig = this.modalTarget
      ? `${this.modalTarget.key}:${this.modalTarget.label}:${this.modalTarget.color ?? ""}:${this.modalSending ? 1 : 0}:${this.store.radioLink.config.holdAlertsWhenArmed ? 1 : 0}`
      : "";

    const existingDesktopSlot = this.el.querySelector<HTMLElement>("[data-rl-desktop-slot]");
    const existingMobilePillsSlot = this.el.querySelector<HTMLElement>("[data-rl-mobile-pills-slot]");
    const existingBroadcastBtn = this.el.querySelector<HTMLButtonElement>("button[data-rl-action='open-broadcast']");
    const existingDrawerSlot = this.el.querySelector<HTMLElement>("[data-rl-mobile-drawer-slot]");
    const existingModalSlot = this.el.querySelector<HTMLElement>("[data-rl-modal-slot]");

    if (
      existingDesktopSlot &&
      existingMobilePillsSlot &&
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
        existingModalSlot.innerHTML = this.renderMessageModal();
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
                data-rl-action="open-broadcast"
                title="Broadcast priority message to all online handsets"
                ${rows.length === 0 ? "disabled" : ""}
              ><span>Broadcast</span></button>
            </div>
            <div class="pilot-dir-mobile-editor-wrap rl-mobile-drawer-wrap" data-rl-mobile-drawer-slot>${this.renderConnectedRadiosMobileDrawer(rows)}</div>
          </div>
          <div data-rl-modal-slot>${this.renderMessageModal()}</div>
        </section>
      </div>`;
  }
}
