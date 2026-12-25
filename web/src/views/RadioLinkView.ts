import { Component } from "../core/component";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import {
  getCurrentParsedHash,
  onSectionAnchorChange,
  pushAppHash,
} from "../core/router";
import { ApiClient } from "../services/api_client";
import {
  buzzRadioHandset,
  fetchRadioLinkSnapshot,
  logoutRadioHandset,
  messageRadioHandset,
  updateRadioLinkRoles,
} from "../services/radio_link_api";
import { AppStore } from "../state/store";
import { PilotSlot } from "../types/models";
import {
  formatBandChannelCode,
  handsetIcon,
  RadioHandsetSession,
  RadioLinkEventRoleSummary,
} from "../types/radio_link";
import { showToast } from "../widgets/Toast";

type RadioLinkTab = "radios" | "roles";

interface FleetRow {
  targetKey: string;
  uidDisplay: string;
  slotIndex: number;
  callsign: string;
  color: string;
  channelCode: string;
  online: boolean;
  armed: boolean;
  cadenceLabel: string;
  isDirector: boolean;
  remoteAddr: string;
  lastSeenAgoMs: number;
  hasSeen: boolean;
}

const QUICK_MESSAGE_PRESETS: readonly string[] = [
  "Report to start line",
  "Check VTX channel",
  "Swap battery pack now",
  "Report to race director",
];

function formatChannelBadge(pilot?: PilotSlot, fallbackCode?: string): string {
  if (fallbackCode && fallbackCode.trim() !== "") return fallbackCode.trim();
  if (!pilot || !pilot.channel || pilot.channel <= 0) return "—";
  return formatBandChannelCode(pilot.band, pilot.channel) || "—";
}

function formatRelativeAge(lastSeenAgoMs: number, hasSeen: boolean): string {
  if (!hasSeen) return "Never polled";
  const sec = Math.max(0, Math.round(lastSeenAgoMs / 1000));
  if (sec < 2) return "Just now";
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  return `${hr}h ago`;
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

/** Top-level Radio Link workspace (`#/radio-link`): connected EdgeTX handsets & event director permissions. */
export class RadioLinkView extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
  private activeTab: RadioLinkTab = "radios";
  private readonly revealedUids = new Set<string>();
  private mobileSelectedRadioKey: string | null = null;
  private lastOpenedRadioKey: string | null = null;
  private mobileSelectedRoleSlot: number | null = null;
  private lastOpenedRoleSlot: number | null = null;
  private drawerClosing = false;
  private drawerCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private drawerDragStartY: number | null = null;
  private modalTarget: { key: string; label: string } | null = null;
  private modalTitle = "Race control";
  private modalMessage = "";
  private modalSending = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private isActiveView = true;
  private renderedSig = "";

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
        if (!this.modalTarget && !this.drawerClosing) {
          this.renderIfChanged();
        }
      })
    );
    this.onDispose(
      onSectionAnchorChange((anchor, route) => {
        if (route !== "radio-link") return;
        const clean = (anchor || "").trim().toLowerCase();
        const nextTab: RadioLinkTab = clean === "roles" ? "roles" : "radios";
        if (nextTab !== this.activeTab) {
          this.activeTab = nextTab;
          this.mobileSelectedRadioKey = null;
          this.mobileSelectedRoleSlot = null;
          this.render();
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

    const initParsed = getCurrentParsedHash();
    if (initParsed.route === "radio-link" && (initParsed.sectionAnchor || "").trim().toLowerCase() === "roles") {
      this.activeTab = "roles";
    }

    this.render();
    this.startPolling();
    void this.refreshNow();
  }

  public onActivate(): void {
    this.isActiveView = true;
    const parsed = getCurrentParsedHash();
    if (parsed.route === "radio-link") {
      const nextTab: RadioLinkTab =
        (parsed.sectionAnchor || "").trim().toLowerCase() === "roles" ? "roles" : "radios";
      if (nextTab !== this.activeTab) {
        this.activeTab = nextTab;
        this.render();
      }
    }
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
      if (!this.modalTarget) {
        this.renderIfChanged();
      }
    } catch {
      // Keep last known store snapshot on transient offline hiccup
    }
  }

  private buildEventsList(): RadioLinkEventRoleSummary[] {
    const snapEvents = this.store.radioLink.events;
    if (snapEvents.length > 0) {
      return snapEvents;
    }
    const cfg = this.store.radioLink.config;
    const out: RadioLinkEventRoleSummary[] = [];
      for (const r of this.store.races) {
        if (!r.raceId) continue;
        const key = `race:${r.raceId}`;
        out.push({
          key,
          kind: "race",
          id: r.raceId,
          name: r.config?.eventName || "Club Race",
          active: r.lifecycle === "active",
          directorSlots: cfg.eventDirectors[key] ?? [],
        });
      }
      for (const p of this.store.practiceSessions) {
        if (!p.sessionId) continue;
        const key = `practice:${p.sessionId}`;
        out.push({
          key,
          kind: "practice",
          id: p.sessionId,
          name: p.name || "Practice",
          active: Boolean(p.active),
          directorSlots: cfg.eventDirectors[key] ?? [],
        });
      }
    return out;
  }

  private isPilotAnyDirector(slotIndex: number): boolean {
    if (slotIndex <= 0) return false;
    const cfg = this.store.radioLink.config;
    if (cfg.globalDirectorSlots.includes(slotIndex)) return true;
    for (const slots of Object.values(cfg.eventDirectors)) {
      if (Array.isArray(slots) && slots.includes(slotIndex)) {
        return true;
      }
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
      let cadenceLabel = "2 Hz";
      if (s.pollIntervalMs && s.pollIntervalMs > 0) {
        const hz = Math.max(1, Math.min(20, Math.round(1000 / s.pollIntervalMs)));
        cadenceLabel = `${hz} Hz`;
      }
      rows.push({
        targetKey,
        uidDisplay,
        slotIndex: slot,
        callsign: s.callsign || pilot?.callsign || (slot > 0 ? `Pilot ${slot}` : "Unassigned handset"),
        color: s.color || pilot?.color || "#64748b",
        channelCode: formatChannelBadge(pilot, s.channelCode),
        online: Boolean(s.online),
        armed: Boolean(s.online && s.armed),
        cadenceLabel,
        isDirector: Boolean(s.isDirector || this.isPilotAnyDirector(slot)),
        remoteAddr: s.remoteIp || "",
        lastSeenAgoMs: s.lastSeenAgoMs || 0,
        hasSeen: Boolean(s.lastSeenAt || s.lastSeenAgoMs > 0 || s.online),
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
        channelCode: formatChannelBadge(p),
        online: false,
        armed: false,
        cadenceLabel: "",
        isDirector: this.isPilotAnyDirector(p.slotIndex),
        remoteAddr: "",
        lastSeenAgoMs: 0,
        hasSeen: false,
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
    const events = this.buildEventsList();
    const rows = this.buildFleetRows();
    return [
      this.activeTab,
      snap.onlineCount,
      snap.armedCount,
      snap.config.holdAlertsWhenArmed,
      snap.config.globalDirectorSlots.join(","),
      events.map((e) => `${e.key}:${e.active ? 1 : 0}:${e.directorSlots.join(".")}`).join("|"),
      rows
        .map(
          (r) =>
            `${r.targetKey}:${r.online ? 1 : 0}:${r.armed ? 1 : 0}:${r.cadenceLabel}:${r.isDirector ? 1 : 0}:${r.channelCode}`
        )
        .join("|"),
      this.store.pilots.map((p) => `${p.slotIndex}:${p.callsign}:${p.elrsRadioUid ?? ""}`).join("|"),
      Array.from(this.revealedUids).sort().join(","),
      this.mobileSelectedRadioKey ?? "",
      this.mobileSelectedRoleSlot ?? "",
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
      this.mobileSelectedRoleSlot = null;
      this.render();
      onClosed?.();
      return;
    }
    if (this.drawerClosing) return;
    this.drawerClosing = true;
    overlay.classList.add("is-closing");
    if (this.drawerCloseTimer !== null) {
      clearTimeout(this.drawerCloseTimer);
    }
    this.drawerCloseTimer = setTimeout(() => {
      this.drawerCloseTimer = null;
      this.drawerClosing = false;
      this.mobileSelectedRadioKey = null;
      this.mobileSelectedRoleSlot = null;
      this.render();
      onClosed?.();
    }, 195);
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
      if (this.mobileSelectedRadioKey !== null || this.mobileSelectedRoleSlot !== null) {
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
    }
  };

  private handleChange = (e: Event): void => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    const globalSlotAttr = t.dataset.rlGlobalDir;
    if (globalSlotAttr) {
      const slot = Number(globalSlotAttr);
      if (!(slot > 0)) return;
      const cur = new Set(this.store.radioLink.config.globalDirectorSlots);
      if (t.checked) cur.add(slot);
      else cur.delete(slot);
      const nextGlobal = Array.from(cur).sort((a, b) => a - b);
      void updateRadioLinkRoles(this.api, this.store, {
        globalDirectorSlots: nextGlobal,
        eventDirectors: this.store.radioLink.config.eventDirectors,
      })
        .then(() => {
          this.renderIfChanged(true);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : String(err), "error");
          this.renderIfChanged(true);
        });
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

    const tabBtn = t.closest<HTMLButtonElement>("button[data-rl-tab]");
    if (tabBtn) {
      const next = tabBtn.dataset.rlTab as RadioLinkTab;
      if (next && next !== this.activeTab) {
        this.activeTab = next;
        this.mobileSelectedRadioKey = null;
        this.mobileSelectedRoleSlot = null;
        if (getCurrentParsedHash().route === "radio-link") {
          pushAppHash(next === "roles" ? "#/radio-link/roles" : "#/radio-link");
        }
        this.render();
      }
      return;
    }

    const mobRadioPill = t.closest<HTMLButtonElement>("button[data-rl-mobile-radio]");
    if (mobRadioPill) {
      const key = mobRadioPill.dataset.rlMobileRadio || "";
      if (!key) return;
      this.mobileSelectedRadioKey = this.mobileSelectedRadioKey === key ? null : key;
      this.render();
      return;
    }

    const mobRolePill = t.closest<HTMLButtonElement>("button[data-rl-mobile-role]");
    if (mobRolePill) {
      const slot = Number(mobRolePill.dataset.rlMobileRole || 0);
      if (!(slot > 0)) return;
      this.mobileSelectedRoleSlot = this.mobileSelectedRoleSlot === slot ? null : slot;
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
      if (!key) return;
      this.mobileSelectedRadioKey = null;
      this.modalTarget = { key, label };
      this.modalTitle = "Race control";
      this.modalMessage = "";
      this.render();
      const input = this.el.querySelector<HTMLInputElement>("input[name='rl_modal_message']");
      input?.focus();
      return;
    }

    if (t.closest("[data-rl-action='open-broadcast']")) {
      this.modalTarget = { key: "all", label: "all online handsets" };
      this.modalTitle = "Race control";
      this.modalMessage = "";
      this.render();
      const input = this.el.querySelector<HTMLInputElement>("input[name='rl_modal_message']");
      input?.focus();
      return;
    }

    const logoutBtn = t.closest<HTMLButtonElement>("button[data-rl-logout]");
    if (logoutBtn) {
      const target = logoutBtn.dataset.rlLogout || "";
      const label = logoutBtn.dataset.rlLabel || "handset";
      if (!target) return;
      void logoutRadioHandset(this.api, this.store, target)
        .then(() => {
          showToast(`Queued remote sign-out for ${label}.`);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : String(err), "error");
        });
      return;
    }

    const presetBtn = t.closest<HTMLButtonElement>("button[data-rl-preset]");
    if (presetBtn && this.modalTarget) {
      this.modalMessage = presetBtn.dataset.rlPreset || "";
      const input = this.el.querySelector<HTMLInputElement>("input[name='rl_modal_message']");
      if (input) {
        input.value = this.modalMessage;
        input.focus();
      }
      const clearBtn = this.el.querySelector<HTMLElement>("[data-rl-clear-msg]");
      const wrap = input?.closest<HTMLElement>(".ai-key-pass-wrap");
      if (clearBtn) clearBtn.hidden = this.modalMessage.length === 0;
      wrap?.classList.toggle("has-clear", this.modalMessage.length > 0);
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

    if (t.closest("[data-rl-modal-close]") && !this.modalSending) {
      this.modalTarget = null;
      this.render();
      return;
    }

    const evChip = t.closest<HTMLButtonElement>("button[data-rl-event-key]");
    if (evChip) {
      const evKey = evChip.dataset.rlEventKey || "";
      const slot = Number(evChip.dataset.rlPilotSlot || 0);
      if (!evKey || !(slot > 0)) return;
      const curMap: Record<string, number[]> = {};
      for (const [k, arr] of Object.entries(this.store.radioLink.config.eventDirectors)) {
        curMap[k] = [...arr];
      }
      const list = new Set(curMap[evKey] ?? []);
      if (list.has(slot)) list.delete(slot);
      else list.add(slot);
      if (list.size > 0) {
        curMap[evKey] = Array.from(list).sort((a, b) => a - b);
      } else {
        delete curMap[evKey];
      }
      void updateRadioLinkRoles(this.api, this.store, {
        globalDirectorSlots: this.store.radioLink.config.globalDirectorSlots,
        eventDirectors: curMap,
      })
        .then(() => {
          this.renderIfChanged(true);
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : String(err), "error");
          this.renderIfChanged(true);
        });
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
    const linkFacts: string[] = [];
    if (r.online) {
      if (r.cadenceLabel) linkFacts.push(r.cadenceLabel);
      if (r.remoteAddr) linkFacts.push(r.remoteAddr);
    } else {
      linkFacts.push(formatRelativeAge(r.lastSeenAgoMs, r.hasSeen));
    }
    const logoutTitle = r.armed
      ? "Disarm CH5 before signing out handset"
      : `Log out ${r.callsign}`;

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
              ${r.isDirector ? `<span class="race-state-pill is-review">Director</span>` : ""}
            </div>
            <div class="pilot-dir-mobile-editor-head-actions">
              <span class="badge mono">${esc(r.channelCode)}</span>
              <span class="rl-link-meta mono">${esc(linkFacts.join(" · "))}</span>
            </div>
          </div>
          <div class="pilot-dir-mobile-grid">
            <div class="field">
              <span>Handset UID</span>
              <div>${this.renderUidCell(r.uidDisplay, `fleet:${r.targetKey}`)}</div>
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
              aria-label="Message ${esc(r.callsign)}"
            >${icons.chat(15)}<span>Message</span></button>
            <button
              type="button"
              class="btn btn-ghost dir-mobile-drawer-btn"
              data-rl-logout="${esc(r.targetKey)}"
              data-rl-label="${esc(r.callsign)}"
              title="${esc(logoutTitle)}"
              aria-label="Log out ${esc(r.callsign)}"
              ${r.armed || (r.slotIndex === 0 && !r.uidDisplay) ? "disabled" : ""}
            >${icons.power(15)}<span>Log out</span></button>
          </div>
        </div>
      </div>`;
  }

  private renderConnectedRadiosPanel(rows: FleetRow[]): string {
    const mobilePillsHtml =
      rows.length === 0
        ? ""
        : `<div class="pilot-dir-mobile-view rl-mobile-pills-view">
             <div class="pilot-dir-mobile-pills" role="listbox" aria-label="Connected radios">
               ${rows
                 .map((r) => {
                   const isSelected = this.mobileSelectedRadioKey === r.targetKey;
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
                       ${r.channelCode !== "—" ? `<span class="badge mono">${esc(r.channelCode)}</span>` : ""}
                       ${r.isDirector ? `<span class="badge pilot-elrs-badge mono">DIR</span>` : ""}
                     </button>`;
                 })
                 .join("")}
             </div>
           </div>`;

    const bodyHtml =
      rows.length === 0
        ? `<div class="empty">No EdgeTX handsets have connected yet. Pair a pilot radio UID in Pilots or open SlapRF Link on venue Wi-Fi.</div>`
        : `
          <div class="table-scroll rl-desktop-table">
            <table class="table rl-fleet-table">
              <thead>
                <tr>
                  <th>Pilot</th>
                  <th class="rl-col-uid">UID</th>
                  <th>Channel &amp; link</th>
                  <th class="rl-col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${rows
                  .map((r) => {
                    const linkFacts: string[] = [];
                    if (r.online) {
                      if (r.cadenceLabel) linkFacts.push(r.cadenceLabel);
                      if (r.remoteAddr) linkFacts.push(r.remoteAddr);
                    } else {
                      linkFacts.push(formatRelativeAge(r.lastSeenAgoMs, r.hasSeen));
                    }
                    const logoutTitle = r.armed
                      ? "Disarm CH5 before signing out handset"
                      : `Log out ${r.callsign}`;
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
                            ${r.isDirector ? `<span class="race-state-pill is-review">Director</span>` : ""}
                          </div>
                        </td>
                        <td class="rl-col-uid">${this.renderUidCell(r.uidDisplay, `fleet:${r.targetKey}`)}</td>
                        <td>
                          <div class="rl-link-cell">
                            <span class="badge mono">${esc(r.channelCode)}</span>
                            <span class="rl-link-meta mono">${esc(linkFacts.join(" · "))}</span>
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
                              title="Message ${esc(r.callsign)}"
                              aria-label="Message ${esc(r.callsign)}"
                            >${icons.chat(14)}<span>Message</span></button>
                            <button
                              type="button"
                              class="btn btn-sm rl-act-btn"
                              data-rl-logout="${esc(r.targetKey)}"
                              data-rl-label="${esc(r.callsign)}"
                              title="${esc(logoutTitle)}"
                              aria-label="Log out ${esc(r.callsign)}"
                              ${r.armed || (r.slotIndex === 0 && !r.uidDisplay) ? "disabled" : ""}
                            >${icons.power(14)}<span>Log out</span></button>
                          </div>
                        </td>
                      </tr>`;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
          ${mobilePillsHtml}`;

    return `
      <div class="card card-flush">
        ${bodyHtml}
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
      <div class="pilot-dir-mobile-editor-wrap rl-mobile-drawer-wrap">${this.renderConnectedRadiosMobileDrawer(rows)}</div>`;
  }

  private renderDirectorRolesMobileDrawer(
    pilots: PilotSlot[],
    events: RadioLinkEventRoleSummary[],
    globalSet: Set<number>,
    onlineSlots: Set<number>
  ): string {
    if (this.mobileSelectedRoleSlot === null) {
      this.lastOpenedRoleSlot = null;
      return "";
    }
    const p = pilots.find((x) => x.slotIndex === this.mobileSelectedRoleSlot);
    if (!p) {
      this.lastOpenedRoleSlot = null;
      return "";
    }
    const shouldAnimateEntry = this.lastOpenedRoleSlot !== p.slotIndex;
    this.lastOpenedRoleSlot = p.slotIndex;
    const isGlobal = globalSet.has(p.slotIndex);
    const isOnline = onlineSlots.has(p.slotIndex);
    const uid = formatUidColons(p.elrsRadioUid || "");
    const cfg = this.store.radioLink.config;

    let eventsHtml = "";
    if (isGlobal) {
      eventsHtml = `<span class="race-state-pill is-review">All races &amp; practice sessions</span>`;
    } else if (events.length === 0) {
      eventsHtml = `<span class="rl-muted-note">No races or practice sessions created yet</span>`;
    } else {
      eventsHtml = `<div class="rl-event-chips">${events
        .map((ev) => {
          const assigned =
            ev.directorSlots.includes(p.slotIndex) ||
            (cfg.eventDirectors[ev.key] ?? []).includes(p.slotIndex);
          const kindTag = ev.kind === "race" ? "Race" : "Practice";
          return `
            <button
              type="button"
              class="rl-event-chip${assigned ? " is-active" : ""}"
              data-rl-event-key="${esc(ev.key)}"
              data-rl-pilot-slot="${p.slotIndex}"
              aria-pressed="${assigned ? "true" : "false"}"
            >
              ${assigned ? icons.check(13) : ""}
              <span class="rl-event-chip-kind">${kindTag}</span>
              <span>${esc(ev.name)}</span>
            </button>`;
        })
        .join("")}</div>`;
    }

    return `
      <div class="pilot-dir-mobile-drawer-overlay" data-rl-role-drawer="${p.slotIndex}" role="dialog" aria-modal="true" aria-label="Director roles for ${esc(p.callsign)}">
        <div class="pilot-dir-mobile-drawer-backdrop" data-rl-drawer-close="1"></div>
        <div class="pilot-dir-mobile-editor ${shouldAnimateEntry ? "is-entering" : ""}">
          <div class="dir-mobile-drawer-top-bar" data-rl-drawer-handle="1">
            <button
              type="button"
              class="pilot-dir-mobile-drawer-handle"
              data-rl-drawer-handle="1"
              data-rl-drawer-close="1"
              aria-label="Dismiss director roles"
              title="Pull down or tap to dismiss"
            >
              <span class="pilot-dir-mobile-drawer-grip" aria-hidden="true"></span>
            </button>
          </div>
          <div class="pilot-dir-mobile-editor-head">
            <div class="pilot-dir-mobile-editor-title">
              <span
                class="dot rl-pilot-led ${isOnline ? "is-live" : "is-flat"}"
                style="--c:${esc(p.color || "#64748b")}"
                title="${isOnline ? "Online" : "Offline"}"
              ></span>
              <strong class="rl-pilot-name">${esc(p.callsign)}</strong>
            </div>
          </div>
          <div class="pilot-dir-mobile-grid">
            <div class="field">
              <span>Handset UID</span>
              <div>${this.renderUidCell(uid, `role:${p.slotIndex}`)}</div>
            </div>
            <div class="option-row">
              <div>
                <div class="option-title">Global director</div>
                <div class="option-sub">Direct all races and practice sessions on handset.</div>
              </div>
              <label class="switch" aria-label="Global director for ${esc(p.callsign)}">
                <input
                  type="checkbox"
                  data-rl-global-dir="${p.slotIndex}"
                  ${isGlobal ? "checked" : ""}
                />
                <span></span>
              </label>
            </div>
            <div class="field">
              <span>Event director access</span>
              <div>${eventsHtml}</div>
            </div>
          </div>
        </div>
      </div>`;
  }

  private renderDirectorRolesPanel(events: RadioLinkEventRoleSummary[]): string {
    const pilots = this.store.pilots;
    const cfg = this.store.radioLink.config;
    const globalSet = new Set(cfg.globalDirectorSlots);
    const onlineSlots = new Set(
      this.store.radioLink.sessions
        .filter((s) => s.online && s.pilotSlotIndex > 0)
        .map((s) => s.pilotSlotIndex)
    );

    const mobileRolesPillsHtml =
      pilots.length === 0
        ? ""
        : `<div class="pilot-dir-mobile-view rl-mobile-pills-view">
             <div class="pilot-dir-mobile-pills" role="listbox" aria-label="Director roles">
               ${pilots
                 .map((p) => {
                   const isSelected = this.mobileSelectedRoleSlot === p.slotIndex;
                   const isOnline = onlineSlots.has(p.slotIndex);
                   const isGlobal = globalSet.has(p.slotIndex);
                   const evCount = events.filter(
                     (ev) =>
                       ev.directorSlots.includes(p.slotIndex) ||
                       (cfg.eventDirectors[ev.key] ?? []).includes(p.slotIndex)
                   ).length;
                   const roleBadge = isGlobal
                     ? `<span class="badge pilot-elrs-badge mono">ALL</span>`
                     : evCount > 0
                       ? `<span class="badge pilot-elrs-badge mono">${evCount}</span>`
                       : "";
                   return `
                     <button
                       type="button"
                       role="option"
                       aria-selected="${isSelected ? "true" : "false"}"
                       class="pilot-dir-mobile-pill ${isSelected ? "is-selected" : ""}"
                       data-rl-mobile-role="${p.slotIndex}"
                       title="${esc(p.callsign)}"
                     >
                       <span
                         class="dot rl-pilot-led ${isOnline ? "is-live" : "is-flat"}"
                         style="--c:${esc(p.color || "#64748b")}"
                       ></span>
                       <span class="pilot-dir-mobile-pill-name">${esc(p.callsign)}</span>
                       ${roleBadge}
                     </button>`;
                 })
                 .join("")}
             </div>
           </div>`;

    const bodyHtml =
      pilots.length === 0
        ? `<div class="empty">No pilots in the directory yet. Add pilots in Pilots to assign event director permissions.</div>`
        : `
          <div class="table-scroll rl-desktop-table">
            <table class="table rl-roles-table">
              <thead>
                <tr>
                  <th>Pilot</th>
                  <th class="rl-col-uid">Handset UID</th>
                  <th>Global director</th>
                  <th>Event director access</th>
                </tr>
              </thead>
              <tbody>
                ${pilots
                  .map((p) => {
                    const isGlobal = globalSet.has(p.slotIndex);
                    const uid = formatUidColons(p.elrsRadioUid || "");
                    let eventsCellHtml = "";
                    if (isGlobal) {
                      eventsCellHtml = `<span class="race-state-pill is-review">All races &amp; practice sessions</span>`;
                    } else if (events.length === 0) {
                      eventsCellHtml = `<span class="rl-muted-note">No races or practice sessions created yet</span>`;
                    } else {
                      eventsCellHtml = `<div class="rl-event-chips">${events
                        .map((ev) => {
                          const assigned =
                            ev.directorSlots.includes(p.slotIndex) ||
                            (cfg.eventDirectors[ev.key] ?? []).includes(p.slotIndex);
                          const kindTag = ev.kind === "race" ? "Race" : "Practice";
                          return `
                            <button
                              type="button"
                              class="rl-event-chip${assigned ? " is-active" : ""}"
                              data-rl-event-key="${esc(ev.key)}"
                              data-rl-pilot-slot="${p.slotIndex}"
                              aria-pressed="${assigned ? "true" : "false"}"
                              title="${assigned ? `Revoke director role on ${ev.name}` : `Grant director role on ${ev.name}`}"
                            >
                              ${assigned ? icons.check(13) : ""}
                              <span class="rl-event-chip-kind">${kindTag}</span>
                              <span>${esc(ev.name)}</span>
                            </button>`;
                        })
                        .join("")}</div>`;
                    }
                    const isOnline = onlineSlots.has(p.slotIndex);
                    return `
                      <tr data-rl-role-pilot="${p.slotIndex}">
                        <td>
                          <div class="rl-pilot-cell">
                            <span
                              class="dot rl-pilot-led ${isOnline ? "is-live" : "is-flat"}"
                              style="--c:${esc(p.color || "#64748b")}"
                              title="${isOnline ? "Online" : "Offline"}"
                              aria-label="${isOnline ? "Online" : "Offline"}"
                            ></span>
                            <strong class="rl-pilot-name">${esc(p.callsign)}</strong>
                          </div>
                        </td>
                        <td class="rl-col-uid">${this.renderUidCell(uid, `role:${p.slotIndex}`)}</td>
                        <td>
                          <label class="switch" aria-label="Global director for ${esc(p.callsign)}">
                            <input
                              type="checkbox"
                              data-rl-global-dir="${p.slotIndex}"
                              ${isGlobal ? "checked" : ""}
                            />
                            <span></span>
                          </label>
                        </td>
                        <td>${eventsCellHtml}</td>
                      </tr>`;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>
          ${mobileRolesPillsHtml}`;

    return `
      <div class="card card-flush">
        ${bodyHtml}
      </div>
      <div class="pilot-dir-mobile-editor-wrap rl-mobile-drawer-wrap">${this.renderDirectorRolesMobileDrawer(pilots, events, globalSet, onlineSlots)}</div>`;
  }

  private renderMessageModal(): string {
    if (!this.modalTarget) return "";
    const holdSafety = this.store.radioLink.config.holdAlertsWhenArmed;
    const hasVal = this.modalMessage.length > 0;
    return `
      <div class="rl-modal-backdrop" data-rl-modal-backdrop>
        <div class="rl-modal-dialog card card-flush" role="dialog" aria-modal="true" aria-label="Send priority message">
          <div class="rl-panel-head">
            <div class="rl-panel-head-title">
              <strong>Send priority message</strong>
            </div>
            <div class="rl-panel-head-actions">
              <button
                type="button"
                class="btn btn-sm btn-icon btn-ghost"
                data-rl-modal-close="1"
                title="Close"
                aria-label="Close"
                ${this.modalSending ? "disabled" : ""}
              >${icons.close(17)}</button>
            </div>
          </div>
          <form class="rl-modal-body" data-rl-msg-form>
            <div class="rl-modal-target-row">
              <span class="rl-muted-note">Recipient</span>
              <span class="race-state-pill is-review">${esc(this.modalTarget.label)}</span>
            </div>
            <div class="rl-preset-row">
              ${QUICK_MESSAGE_PRESETS.map(
                (preset) =>
                  `<button type="button" class="btn btn-sm" data-rl-preset="${esc(preset)}">${esc(preset)}</button>`
              ).join("")}
            </div>
            <label class="field">
              <span>Message on handset screen (36 characters max)</span>
              <div class="flasher-pass-wrap ai-key-pass-wrap${hasVal ? " has-clear" : ""}">
                <input
                  type="text"
                  class="input flasher-pass-input"
                  name="rl_modal_message"
                  maxlength="36"
                  placeholder="Type a short instruction"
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
                    ${hasVal ? "" : "hidden"}
                  >${icons.close(18)}</button>
                </div>
              </div>
            </label>
            <label class="field">
              <span>Modal heading (12 characters max)</span>
              <input
                type="text"
                class="input"
                name="rl_modal_title"
                maxlength="12"
                placeholder="Race control"
                value="${esc(this.modalTitle)}"
                autocomplete="off"
                ${this.modalSending ? "disabled" : ""}
              />
            </label>
            <p class="rl-modal-hint">
              ${
                holdSafety
                  ? "Opens a priority alert with haptic buzz on disarmed radios. Pilots currently armed on CH5 receive it as soon as they land and disarm."
                  : "Delivers immediately to the handset screen with haptic buzz."
              }
            </p>
            <div class="rl-modal-actions">
              <button
                type="button"
                class="btn"
                data-rl-modal-close="1"
                ${this.modalSending ? "disabled" : ""}
              >Cancel</button>
              <button
                type="submit"
                class="btn btn-armed"
                ${this.modalSending ? "disabled" : ""}
              >${icons.send(14)}<span>${this.modalSending ? "Sending…" : "Send to radio"}</span></button>
            </div>
          </form>
        </div>
      </div>`;
  }

  public render(): void {
    if (this.drawerClosing) {
      if (this.drawerCloseTimer !== null) {
        clearTimeout(this.drawerCloseTimer);
        this.drawerCloseTimer = null;
      }
      this.drawerClosing = false;
      this.mobileSelectedRadioKey = null;
      this.mobileSelectedRoleSlot = null;
    }
    this.renderedSig = this.computeSig();
    const rows = this.buildFleetRows();
    const events = this.buildEventsList();

    const topBarHtml = `
      <div class="races-page-topbar radiolink-page-topbar">
        <div class="rc-topbar-side is-left" aria-hidden="true"></div>
        <div class="rc-topleft-bar">
          <div class="sched-lineup-wrap rc-topleft-scroll-wrap">
            <div class="rc-topleft-seg sched-lineup" role="tablist" aria-label="Radio Link workspace mode">
              <button
                type="button"
                role="tab"
                aria-selected="${this.activeTab === "radios" ? "true" : "false"}"
                class="rc-topleft-btn rc-mode-btn ${this.activeTab === "radios" ? "is-active" : ""}"
                data-rl-tab="radios"
              >
                ${handsetIcon(15)}<span>Connected radios</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected="${this.activeTab === "roles" ? "true" : "false"}"
                class="rc-topleft-btn rc-mode-btn ${this.activeTab === "roles" ? "is-active" : ""}"
                data-rl-tab="roles"
              >
                ${icons.marshal(15)}<span>Director roles</span>
              </button>
            </div>
          </div>
        </div>
        <div class="rc-topbar-side is-right" aria-hidden="true"></div>
      </div>`;

    this.el.innerHTML = `
      <div class="radiolink-page" data-rl-subtab="${this.activeTab}">
        ${topBarHtml}
        <div class="radiolink-stack">
          ${
            this.activeTab === "radios"
              ? this.renderConnectedRadiosPanel(rows)
              : this.renderDirectorRolesPanel(events)
          }
        </div>
        ${this.renderMessageModal()}
      </div>`;
  }
}
