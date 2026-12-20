import { Component } from "../core/component";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import {
  DEFAULT_RSSI_SMOOTHING_PCT,
  formatRssiSmoothingReadout,
  resolveRssiSmoothingPct,
} from "../core/rssi_smoothing";
import { ApiClient } from "../services/api_client";
import { playPreviewCrossingBeep } from "../services/crossing_beep";
import { usbPool } from "../services/timer_console";
import {
  gateColor,
  gateLabel,
  gateOverrideBeepMode,
  isAiDetectorActive,
  resolveCrossingBeepMode,
  resolveRfSensitivityPct,
} from "../state/selectors";
import { AppStore } from "../state/store";
import {
  CrossingBeepMode,
  DEFAULT_RF_SENSITIVITY_PCT,
  FilterReason,
  formatRfSensitivityDeltaDb,
  formatTimingHardwareModeLabel,
  GateRuleKey,
  GateRuleOverrides,
  isSlapRFMode,
  NumericGateRuleKey,
  TimingRules,
  TrackNode,
} from "../types/models";
import { isTrackTimerActive } from "./TrackEditor";

interface RuleSpec {
  key: NumericGateRuleKey;
  label: string;
  shortLabel: string;
  help: string;
  step: number;
  min: number;
  max: number;
  decimals: number;
  /** Filter reason this rule produces, to show how often it fired. */
  reason: FilterReason;
}

const RULES: RuleSpec[] = [
  {
    key: "minLapSec",
    label: "Minimum lap time (seconds)",
    shortLabel: "Minimum lap time",
    help: "Shortest valid time before the same timer can count a pilot again.",
    step: 0.5,
    min: 1,
    max: 120,
    decimals: 1,
    reason: "MIN_LAP",
  },
  {
    key: "maxLapSec",
    label: "Maximum lap time (seconds)",
    shortLabel: "Maximum lap time",
    help: "Laps longer than this are discarded (crashes, landings, or pack swaps).",
    step: 5,
    min: 10,
    max: 900,
    decimals: 0,
    reason: "LAP_TOO_LONG",
  },
  {
    key: "minCrossingSec",
    label: "Minimum crossing time (seconds)",
    shortLabel: "Minimum crossing time",
    help: "Minimum signal hold duration required across the gate to reject sharp RF or Wi-Fi spikes.",
    step: 0.02,
    min: 0.04,
    max: 1.5,
    decimals: 2,
    reason: "SPIKE",
  },
];

const DEFAULT_RULES: TimingRules = {
  minLapSec: 5,
  maxLapSec: 120,
  minCrossingSec: 0.12,
  beepOnCross: false,
  beepMode: "off",
  rfSensitivityPct: DEFAULT_RF_SENSITIVITY_PCT,
};

const BEEP_MODES: ReadonlyArray<{ mode: CrossingBeepMode; label: string; title: string }> = [
  { mode: "off", label: "Off", title: "No crossing beep" },
  { mode: "enter", label: "Enter", title: "Beep on Enter — as signal crosses enter threshold" },
  { mode: "peak", label: "Peak", title: "Beep on Peak — right at the signal crest over the gate" },
  { mode: "exit", label: "Exit", title: "Beep on Exit — as signal drops below exit threshold" },
];
const RULES_SCOPE_STORAGE_KEY = "slaprf.ui.rules_scope.v1";

/**
 * Settings section for the detection guardrails. "All timers" edits the global rules; picking a
 * timer lets you override individual rules for just that timer. Every change auto-saves immediately.
 */
export interface TimingRulesEditorOptions {
  readOnly?: () => boolean;
  /** When true (Practice -> Track / Signals in desktop Timer Benchmark mode), uses the All timers / Primary / Reference selector. */
  benchmarkMode?: boolean;
  /** Optional external header slot to render the All timers / Primary / Reference pills directly inside a collapsible title bar. */
  scopeHost?: HTMLElement;
  /** Hide the bottom Restore defaults footer strip (used inside Benchmark Signals collapsible Timer settings). */
  hideFooter?: boolean;
}

export class TimingRulesEditor extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
  private readonly isReadOnlyFn: () => boolean;
  private readonly benchmarkMode: boolean;
  private readonly scopeHost?: HTMLElement;
  private readonly hideFooter: boolean;
  private readonly bodyEl: HTMLElement;
  private readonly mobileDrawerEl: HTMLElement;
  /** null = track-wide rules; otherwise the gate being edited. */
  private scope: number | null = null;
  /** Active timer selection when benchmarkMode is enabled. */
  private benchmarkScope: "all" | "primary" | "reference" = "all";
  private mobileDrawerOpen = false;
  private mobileDrawerClosing = false;
  private mobileDrawerCloseTimer: number | null = null;
  private lastBodyHtml = "";
  private lastScopeHostHtml = "";
  private lastMobileDrawerHtml = "";
  private bodyPointerDown = false;
  private deferredRefreshPending = false;
  private sensPushTimer: number | null = null;
  private pendingSensitivityPct: number | null = null;
  private inFlightSensitivityPct: number | null = null;
  private inFlightSensitivitySeq = 0;

  constructor(el: HTMLElement, store: AppStore, api: ApiClient, opts: TimingRulesEditorOptions = {}) {
    super(el);
    this.store = store;
    this.api = api;
    this.isReadOnlyFn = opts.readOnly ?? (() => false);
    this.benchmarkMode = Boolean(opts.benchmarkMode);
    this.scopeHost = opts.scopeHost;
    this.hideFooter = Boolean(opts.hideFooter);
    if (this.scopeHost) {
      this.listen(this.scopeHost, "pointerdown", () => {
        this.bodyPointerDown = true;
      });
      this.listen(this.scopeHost, "click", (e) => {
        const bmScopeEl = (e.target as HTMLElement).closest<HTMLElement>("[data-bm-scope]");
        if (!bmScopeEl || !this.isBenchmarkMode()) return;
        e.preventDefault();
        e.stopPropagation();
        const next = bmScopeEl.dataset.bmScope;
        if (next === "all" || next === "primary" || next === "reference") {
          this.benchmarkScope = next;
          this.scope = null;
          const collapseEl = this.scopeHost?.closest<HTMLElement>('[data-slot="bm-rules-collapse"]');
          if (collapseEl) {
            if (collapseEl instanceof HTMLDetailsElement) {
              collapseEl.open = true;
            } else {
              collapseEl.classList.add("is-open");
              const summaryEl = collapseEl.querySelector<HTMLElement>('[data-slot="bm-rules-summary"]');
              if (summaryEl) summaryEl.setAttribute("aria-expanded", "true");
              const body = collapseEl.querySelector<HTMLElement>('[data-slot="bm-rules-host"]');
              if (body) body.hidden = false;
            }
          }
          this.render();
        }
      });
    }
    el.innerHTML = `
      <div class="rules-editor-body" data-slot="body"></div>
      <div class="scope-tune-drawer is-track-rules-drawer is-mobile-closed" data-slot="mobile-tune-drawer"></div>`;
    this.bodyEl = this.slot("body");
    this.mobileDrawerEl = this.slot("mobile-tune-drawer");
    this.onDispose(() => {
      if (this.mobileDrawerCloseTimer !== null) {
        window.clearTimeout(this.mobileDrawerCloseTimer);
        this.mobileDrawerCloseTimer = null;
      }
      if (this.sensPushTimer !== null) {
        window.clearTimeout(this.sensPushTimer);
        this.sensPushTimer = null;
      }
    });
    this.listen(el, "input", (e) => {
      const target = e.target;
      if (target instanceof HTMLInputElement && target.hasAttribute("data-tune-smoothing")) {
        const rawPct = Math.max(0, Math.min(100, Number(target.value)));
        if (!Number.isFinite(rawPct)) return;
        const pct = Math.round(rawPct);
        target.style.setProperty("--range-pct", `${rawPct}%`);
        const cardEl = target.closest<HTMLElement>('[data-tune-card="rssiSmoothingPct"]');
        const readoutEl = cardEl?.querySelector<HTMLElement>("[data-tune-smooth-readout]");
        if (readoutEl) {
          readoutEl.textContent = formatRssiSmoothingReadout(pct);
        }
        cardEl?.classList.toggle("is-overridden", pct !== DEFAULT_RSSI_SMOOTHING_PCT);
        this.setSmoothingForCurrentScope(pct);
        return;
      }
      if (this.isReadOnlyFn()) return;
      if (!(target instanceof HTMLInputElement) || !target.hasAttribute("data-tune-sensitivity")) return;
      const rawPct = Math.max(0, Math.min(100, Number(target.value)));
      if (!Number.isFinite(rawPct)) return;
      const pct = Math.round(rawPct);
      target.style.setProperty("--range-pct", `${rawPct}%`);
      const cardEl = target.closest<HTMLElement>('[data-tune-card="rfSensitivityPct"]');
      const readoutEl = cardEl?.querySelector<HTMLElement>("[data-tune-sens-readout]");
      if (readoutEl) {
        readoutEl.textContent = `${pct}% · ${formatRfSensitivityDeltaDb(pct)}`;
      }
      const inherited =
        this.scope === null
          ? DEFAULT_RF_SENSITIVITY_PCT
          : resolveRfSensitivityPct(this.store.rules.rfSensitivityPct);
      cardEl?.classList.toggle("is-overridden", pct !== inherited);
      this.pendingSensitivityPct = pct;
      if (this.sensPushTimer === null) {
        this.sensPushTimer = window.setTimeout(() => {
          this.sensPushTimer = null;
          this.flushPendingSensitivity();
        }, 75);
      }
    });
    if (!this.benchmarkMode) {
      try {
        const savedScope = window.localStorage.getItem(RULES_SCOPE_STORAGE_KEY);
        if (savedScope && savedScope !== "all") {
          const num = Number(savedScope);
          if (Number.isFinite(num) && num >= 1) this.scope = num;
        }
      } catch {
        // Ignore storage access errors
      }
    }
    this.listen(el, "change", (e) => {
      const target = e.target;
      if (target instanceof HTMLInputElement && target.hasAttribute("data-tune-smoothing")) {
        const pct = Math.max(0, Math.min(100, Math.round(Number(target.value))));
        if (Number.isFinite(pct)) {
          this.setSmoothingForCurrentScope(pct);
          target.blur();
          this.render();
        }
        return;
      }
      if (this.isReadOnlyFn()) return;
      if (target instanceof HTMLInputElement && target.hasAttribute("data-tune-sensitivity")) {
        const pct = Math.max(0, Math.min(100, Math.round(Number(target.value))));
        if (Number.isFinite(pct)) {
          this.pendingSensitivityPct = pct;
          this.flushPendingSensitivity();
          target.blur();
        }
        return;
      }
      if (target instanceof HTMLInputElement && target.dataset.tuneInput) {
        if (target.value.trim() === "") return;
        const key = target.dataset.tuneInput as NumericGateRuleKey;
        const raw = Number(target.value);
        if (Number.isFinite(raw)) {
          target.dataset.originalValue = target.value.trim();
          void this.applyTuneRuleValue(key, raw);
        }
        return;
      }
      const form = this.el.querySelector<HTMLFormElement>("form.rules");
      if (form) void this.save(form);
    });
    this.listen(el, "focusin", (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement) || !target.classList.contains("scope-tune-input")) return;
      target.dataset.originalValue = target.value;
    });
    this.listen(el, "beforeinput", (e: InputEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement) || !target.classList.contains("scope-tune-input")) return;
      if (e.inputType === "insertLineBreak" || e.inputType === "insertParagraph") {
        e.preventDefault();
        target.blur();
      }
    });
    this.listen(el, "focusout", (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement) || !target.classList.contains("scope-tune-input")) return;
      const trimmed = target.value.trim();
      if (trimmed === "" && target.dataset.originalValue !== undefined) {
        target.value = target.dataset.originalValue;
        return;
      }
      const key = target.dataset.tuneInput as NumericGateRuleKey | undefined;
      if (!this.isReadOnlyFn() && key && trimmed !== "" && trimmed !== target.dataset.originalValue) {
        const raw = Number(trimmed);
        if (Number.isFinite(raw)) {
          target.dataset.originalValue = trimmed;
          void this.applyTuneRuleValue(key, raw);
        }
      } else if (this.el.contains(target) && target.closest("form.rules")) {
        // Re-sync locked/inherited state if an unlocked gate input was blurred without diverging from All timers.
        window.setTimeout(() => {
          const active = document.activeElement;
          if (!(active instanceof HTMLInputElement && this.el.contains(active))) {
            this.render();
          }
        }, 0);
      }
    });
    this.listen(el, "keydown", (e) => {
      const target = e.target;
      if (target instanceof HTMLElement) {
        const dismissEl = target.closest<HTMLElement>("[data-dismiss-gate]");
        if (dismissEl && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          e.stopPropagation();
          void this.handleDismissGateButton(dismissEl);
          return;
        }
      }
      if (!(target instanceof HTMLInputElement)) return;
      if (e.key === "Enter" || e.keyCode === 13) {
        e.preventDefault();
        target.blur();
      } else if (e.key === "Escape") {
        target.value = target.dataset.originalValue ?? target.defaultValue;
        target.blur();
      }
    });
    this.listen(el, "submit", (e) => {
      e.preventDefault();
      if (this.isReadOnlyFn()) return;
      void this.save(e.target as HTMLFormElement);
    });

    let drawerSwipeStartY: number | null = null;
    this.listen(this.mobileDrawerEl, "pointerdown", (e: PointerEvent) => {
      if (!this.isMobileLayout || !this.mobileDrawerOpen || this.mobileDrawerClosing) return;
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest(".scope-tune-mobile-handle-bar, .scope-tune-head")) return;
      if (target.closest("button:not(.pilot-dir-mobile-drawer-handle)")) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      drawerSwipeStartY = e.clientY;
    });
    this.listen(window as unknown as HTMLElement, "pointermove", (e: PointerEvent) => {
      if (drawerSwipeStartY === null) return;
      if (e.clientY - drawerSwipeStartY >= 22) {
        drawerSwipeStartY = null;
        this.dismissMobileDrawer();
      }
    });
    const endDrawerSwipe = () => {
      drawerSwipeStartY = null;
    };
    this.listen(window as unknown as HTMLElement, "pointerup", endDrawerSwipe);
    this.listen(window as unknown as HTMLElement, "pointercancel", endDrawerSwipe);

    // Dismiss mobile drawer when tapping outside the drawer and outside the timer selector boxes
    this.listen(window as unknown as HTMLElement, "pointerdown", (e: PointerEvent) => {
      if (!this.isMobileLayout || !this.mobileDrawerOpen || this.mobileDrawerClosing) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (this.mobileDrawerEl.contains(target) || target.closest("[data-scope]")) return;
      this.dismissMobileDrawer();
    });

    this.listen(el, "click", (e) => {
      const target = e.target as HTMLElement;
      const tuneBtn = target.closest<HTMLElement>(
        "[data-tune-act], [data-tune-step], [data-tune-reset-key], [data-beep-mode]"
      );
      if (tuneBtn && this.mobileDrawerEl.contains(tuneBtn)) {
        if (tuneBtn.dataset.tuneAct === "close") {
          this.dismissMobileDrawer();
          return;
        }
        if (tuneBtn.dataset.tuneAct === "reset-smoothing") {
          this.resetSmoothingForCurrentScope();
          return;
        }
        if (this.isReadOnlyFn()) return;
        if (tuneBtn.dataset.beepMode) {
          this.setBeepModeForCurrentScope(tuneBtn.dataset.beepMode as CrossingBeepMode);
          return;
        }
        if (tuneBtn.dataset.tuneAct === "reset-beep") {
          this.resetBeepForCurrentScope();
          return;
        }
        if (tuneBtn.dataset.tuneAct === "reset-sensitivity") {
          this.resetSensitivityForCurrentScope();
          return;
        }
        if (tuneBtn.dataset.tuneResetKey) {
          void this.resetSingleTuneRule(tuneBtn.dataset.tuneResetKey as NumericGateRuleKey);
          return;
        }
        if (tuneBtn.dataset.tuneStep && tuneBtn.dataset.tuneKey) {
          const dir = Number(tuneBtn.dataset.tuneStep);
          const key = tuneBtn.dataset.tuneKey as NumericGateRuleKey;
          void this.stepTuneRule(key, dir);
          return;
        }
      }

      const dismissBtn = target.closest<HTMLElement>("[data-dismiss-gate]");
      if (dismissBtn) {
        e.preventDefault();
        e.stopPropagation();
        void this.handleDismissGateButton(dismissBtn);
        return;
      }

      const bmScopeEl = target.closest<HTMLElement>("[data-bm-scope]");
      if (bmScopeEl && this.isBenchmarkMode()) {
        const next = bmScopeEl.dataset.bmScope;
        if (next === "all" || next === "primary" || next === "reference") {
          this.benchmarkScope = next;
          this.scope = null;
          this.render();
        }
        return;
      }

      const scope = target.closest<HTMLElement>("[data-scope]");
      if (scope) {
        const nextScope = scope.dataset.scope === "all" ? null : Number(scope.dataset.scope);
        if (this.isMobileLayout) {
          if (this.mobileDrawerOpen && !this.mobileDrawerClosing && this.scope === nextScope) {
            this.dismissMobileDrawer();
            return;
          }
          if (this.mobileDrawerCloseTimer !== null) {
            window.clearTimeout(this.mobileDrawerCloseTimer);
            this.mobileDrawerCloseTimer = null;
          }
          this.mobileDrawerClosing = false;
          this.mobileDrawerEl.classList.remove("is-closing");
          this.mobileDrawerOpen = true;
        }
        this.scope = nextScope;
        try {
          window.localStorage.setItem(RULES_SCOPE_STORAGE_KEY, this.scope === null ? "all" : String(this.scope));
        } catch {
          // Ignore storage access errors
        }
        this.render();
        return;
      }
      const smoothResetBtn = target.closest<HTMLButtonElement>('[data-tune-act="reset-smoothing"]');
      if (smoothResetBtn) {
        this.resetSmoothingForCurrentScope();
        return;
      }
      if (this.isReadOnlyFn()) return;
      const resetGlobalBtn = target.closest<HTMLButtonElement>("[data-reset-global]");
      if (resetGlobalBtn) {
        const key = resetGlobalBtn.dataset.resetGlobal as keyof TimingRules;
        if (key in DEFAULT_RULES) {
          void this.api.updateRules({ ...this.store.rules, [key]: DEFAULT_RULES[key] });
        }
        return;
      }
      const beepModeBtn = target.closest<HTMLButtonElement>("[data-beep-mode]");
      if (beepModeBtn && !beepModeBtn.disabled) {
        this.setBeepModeForCurrentScope(beepModeBtn.dataset.beepMode as CrossingBeepMode);
        return;
      }
      const beepResetBtn = target.closest<HTMLButtonElement>("[data-beep-reset]");
      if (beepResetBtn) {
        this.resetBeepForCurrentScope();
        return;
      }
      const sensResetBtn = target.closest<HTMLButtonElement>('[data-tune-act="reset-sensitivity"]');
      if (sensResetBtn) {
        this.resetSensitivityForCurrentScope();
        return;
      }
      const toggleBtn = target.closest<HTMLButtonElement>("[data-override-toggle]");
      if (toggleBtn) {
        const key = toggleBtn.dataset.overrideToggle as GateRuleKey;
        const row = toggleBtn.closest<HTMLElement>(".rule-row");
        const input = row?.querySelector<HTMLInputElement>(`input[name="${key}"]`);
        const form = this.el.querySelector<HTMLFormElement>("form.rules");
        if (row && input && form) {
          const nextOn = input.disabled;
          input.disabled = !nextOn;
          row.classList.toggle("is-overridden", nextOn);
          if (!nextOn) {
            input.value = String(this.store.rules[key]);
          } else {
            input.focus();
          }
          this.syncToggleBtn(toggleBtn, nextOn, this.store.rules[key]);
          void this.save(form);
        }
        return;
      }
      const action = target.closest<HTMLElement>("[data-action]")?.dataset.action;
      if (action === "defaults") void this.api.updateRules(DEFAULT_RULES);
      if (action === "clear" && this.scope !== null) {
        const targetGate = this.scope;
        this.scope = null;
        try {
          window.localStorage.setItem(RULES_SCOPE_STORAGE_KEY, "all");
        } catch {
          // Ignore storage access errors
        }
        void this.api.setGateRules(targetGate, {});
        this.render();
      }
    });
    // Prevent background status/telemetry refreshes from replacing innerHTML while dragging or clicking.
    this.listen(el, "pointerdown", () => {
      this.bodyPointerDown = true;
    });
    const releaseBodyPointer = () => {
      if (!this.bodyPointerDown) return;
      this.bodyPointerDown = false;
      if (this.deferredRefreshPending) {
        this.deferredRefreshPending = false;
        window.setTimeout(() => refreshIfIdle(), 0);
      }
    };
    this.listen(window as unknown as HTMLElement, "pointerup", releaseBodyPointer);
    this.listen(window as unknown as HTMLElement, "pointercancel", releaseBodyPointer);

    // Re-render on rule / gate / session / race changes, unless the user is actively typing or pressing a button.
    const refreshIfIdle = () => {
      if (this.bodyPointerDown) {
        this.deferredRefreshPending = true;
        return;
      }
      if (this.scope !== null && !store.node(this.scope)) {
        this.scope = null;
        if (this.mobileDrawerOpen) {
          this.mobileDrawerOpen = false;
          this.mobileDrawerClosing = false;
          this.mobileDrawerEl.classList.remove("is-closing");
          this.mobileDrawerEl.classList.add("is-mobile-closed");
        }
      }
      const active = document.activeElement;
      const editing = active instanceof HTMLInputElement && this.el.contains(active);
      if (!editing) this.render();
    };
    this.onDispose(store.subscribe(["rules", "config", "status", "practice", "race", "ml", "benchmark"], refreshIfIdle));
    const unsubPool = usbPool.onChange(refreshIfIdle);
    const unsubSlots = usbPool.slots.map((c) =>
      c.subscribe({
        onConnect: refreshIfIdle,
        onStatus: refreshIfIdle,
        onDisconnect: refreshIfIdle,
      })
    );
    this.onDispose(() => {
      unsubPool();
      unsubSlots.forEach((fn) => fn());
    });
    this.listen(window, "resize", () => this.syncScopeLayout());
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => this.syncScopeLayout());
      ro.observe(this.el);
      this.onDispose(() => ro.disconnect());
    }
    this.render();
  }

  private get isMobileLayout(): boolean {
    return typeof window !== "undefined" && window.matchMedia("(max-width: 860px)").matches;
  }

  private overridesOf(p: TrackNode | undefined): GateRuleOverrides {
    return p?.ruleOverrides ?? {};
  }

  private formatTuneVal(val: number, decimals: number): string {
    if (decimals <= 0) return String(Math.round(val));
    const fixed = val.toFixed(decimals);
    return fixed.replace(/\.0+$/, "").replace(/(\.\d*?[1-9])0+$/, "$1");
  }

  private setBeepModeForCurrentScope(nextMode: CrossingBeepMode): void {
    if (
      nextMode !== "off" &&
      nextMode !== "enter" &&
      nextMode !== "peak" &&
      nextMode !== "exit"
    ) {
      return;
    }
    const isAiMode = isAiDetectorActive(this.store);
    if (this.scope === null) {
      const curMode = resolveCrossingBeepMode(this.store.rules.beepMode, this.store.rules.beepOnCross);
      this.optimisticallySelectBeepMode(nextMode);
      const previewGateId = this.store.nodes[0]?.gateId ?? 1;
      playPreviewCrossingBeep(this.store, previewGateId, nextMode);
      const unchanged = isAiMode
        ? (nextMode !== "off") === (curMode !== "off")
        : nextMode === curMode;
      if (unchanged) return;
      void this.api.updateRules({
        ...this.store.rules,
        beepMode: nextMode,
        beepOnCross: nextMode !== "off",
      });
      return;
    }
    const curGate = this.store.node(this.scope);
    if (!curGate) return;
    const curOvr = { ...this.overridesOf(curGate) };
    const globalMode = resolveCrossingBeepMode(this.store.rules.beepMode, this.store.rules.beepOnCross);
    this.optimisticallySelectBeepMode(nextMode);
    playPreviewCrossingBeep(this.store, this.scope, nextMode);
    const sameAsGlobal = isAiMode
      ? (nextMode !== "off") === (globalMode !== "off")
      : nextMode === globalMode;
    if (sameAsGlobal) {
      delete curOvr.beepMode;
      delete curOvr.beepOnCross;
    } else {
      curOvr.beepMode = nextMode;
      curOvr.beepOnCross = nextMode !== "off";
    }
    void this.api.setGateRules(this.scope, curOvr);
  }

  private optimisticallySelectBeepMode(nextMode: CrossingBeepMode): void {
    const isAiMode = isAiDetectorActive(this.store);
    this.el.querySelectorAll<HTMLButtonElement>("[data-beep-mode]").forEach((btn) => {
      const active = isAiMode
        ? btn.dataset.beepMode === "off"
          ? nextMode === "off"
          : nextMode !== "off"
        : btn.dataset.beepMode === nextMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    });
  }

  private flushPendingSensitivity(): void {
    if (this.sensPushTimer !== null) {
      window.clearTimeout(this.sensPushTimer);
      this.sensPushTimer = null;
    }
    if (this.pendingSensitivityPct === null) return;
    const pct = this.pendingSensitivityPct;
    this.pendingSensitivityPct = null;
    this.setSensitivityForCurrentScope(pct);
  }

  private currentScopeSmoothingPct(): number {
    if (this.isBenchmarkMode()) {
      if (this.benchmarkScope === "reference") {
        return resolveRssiSmoothingPct(this.store.referenceRssiSmoothingPct);
      }
      if (this.benchmarkScope === "all") {
        return resolveRssiSmoothingPct(
          Math.round((this.store.rssiSmoothingPct + this.store.referenceRssiSmoothingPct) / 2)
        );
      }
    }
    return resolveRssiSmoothingPct(this.store.rssiSmoothingPct);
  }

  private setSmoothingForCurrentScope(pct: number): void {
    const clamped = resolveRssiSmoothingPct(pct);
    if (this.isBenchmarkMode()) {
      if (this.benchmarkScope === "reference") {
        this.store.setReferenceRssiSmoothingPct(clamped);
        return;
      }
      if (this.benchmarkScope === "all") {
        this.store.setRssiSmoothingPct(clamped);
        this.store.setReferenceRssiSmoothingPct(clamped);
        return;
      }
    }
    this.store.setRssiSmoothingPct(clamped);
  }

  private resetSmoothingForCurrentScope(): void {
    this.setSmoothingForCurrentScope(DEFAULT_RSSI_SMOOTHING_PCT);
    this.render();
  }

  private setSensitivityForCurrentScope(pct: number): void {
    if (this.isReadOnlyFn()) return;
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const seq = ++this.inFlightSensitivitySeq;
    this.inFlightSensitivityPct = clamped;
    const clearInFlight = () => {
      if (this.inFlightSensitivitySeq === seq) {
        this.inFlightSensitivityPct = null;
        if (!this.bodyPointerDown) this.render();
      }
    };
    if (this.scope === null || this.isBenchmarkMode()) {
      void this.api.updateRules({ ...this.store.rules, rfSensitivityPct: clamped }).finally(clearInFlight);
      return;
    }
    const curGate = this.store.node(this.scope);
    if (!curGate) {
      clearInFlight();
      return;
    }
    const baseSens = resolveRfSensitivityPct(this.store.rules.rfSensitivityPct);
    const nextOvr = { ...this.overridesOf(curGate) };
    if (clamped === baseSens) {
      delete nextOvr.rfSensitivityPct;
    } else {
      nextOvr.rfSensitivityPct = clamped;
    }
    void this.api.setGateRules(this.scope, nextOvr).finally(clearInFlight);
  }

  private resetSensitivityForCurrentScope(): void {
    if (this.isReadOnlyFn()) return;
    const seq = ++this.inFlightSensitivitySeq;
    this.inFlightSensitivityPct = DEFAULT_RF_SENSITIVITY_PCT;
    const clearInFlight = () => {
      if (this.inFlightSensitivitySeq === seq) {
        this.inFlightSensitivityPct = null;
        if (!this.bodyPointerDown) this.render();
      }
    };
    if (this.scope === null || this.isBenchmarkMode()) {
      void this.api
        .updateRules({
          ...this.store.rules,
          rfSensitivityPct: DEFAULT_RF_SENSITIVITY_PCT,
        })
        .finally(clearInFlight);
      return;
    }
    const curGate = this.store.node(this.scope);
    if (!curGate) {
      clearInFlight();
      return;
    }
    const nextOvr = { ...this.overridesOf(curGate) };
    delete nextOvr.rfSensitivityPct;
    void this.api.setGateRules(this.scope, nextOvr).finally(clearInFlight);
  }

  private resetBeepForCurrentScope(): void {
    if (this.scope === null) {
      this.optimisticallySelectBeepMode("off");
      playPreviewCrossingBeep(this.store, 1, "off");
      void this.api.updateRules({ ...this.store.rules, beepMode: "off", beepOnCross: false });
    } else {
      const curGate = this.store.node(this.scope);
      if (!curGate) return;
      const nextOvr = { ...this.overridesOf(curGate) };
      delete nextOvr.beepMode;
      delete nextOvr.beepOnCross;
      const globalMode = resolveCrossingBeepMode(this.store.rules.beepMode, this.store.rules.beepOnCross);
      this.optimisticallySelectBeepMode(globalMode);
      if (globalMode === "off") {
        playPreviewCrossingBeep(this.store, this.scope, "off");
      }
      void this.api.setGateRules(this.scope, nextOvr);
    }
  }

  private async applyTuneRuleValue(key: NumericGateRuleKey, rawVal: number): Promise<void> {
    if (this.isReadOnlyFn()) return;
    const spec = RULES.find((s) => s.key === key);
    if (!spec) return;
    const clamped = Math.max(spec.min, Math.min(spec.max, Number(rawVal.toFixed(spec.decimals + 1))));
    if (this.scope === null) {
      await this.api.updateRules({ ...this.store.rules, [key]: clamped });
      return;
    }
    const nextOverrides: GateRuleOverrides = {
      ...this.overridesOf(this.store.node(this.scope)),
    };
    if (Math.abs(clamped - this.store.rules[key]) <= 1e-6) {
      delete nextOverrides[key];
    } else {
      nextOverrides[key] = clamped;
    }
    await this.api.setGateRules(this.scope, nextOverrides);
  }

  private async stepTuneRule(key: NumericGateRuleKey, dir: number): Promise<void> {
    if (this.isReadOnlyFn()) return;
    const spec = RULES.find((s) => s.key === key);
    if (!spec) return;
    const gate = this.scope === null ? undefined : this.store.node(this.scope);
    const ovr = this.overridesOf(gate);
    const curVal = gate && ovr[key] !== undefined ? ovr[key]! : this.store.rules[key];
    await this.applyTuneRuleValue(key, curVal + dir * spec.step);
  }

  private async resetSingleTuneRule(key: NumericGateRuleKey): Promise<void> {
    if (this.isReadOnlyFn()) return;
    if (this.scope === null) {
      await this.api.updateRules({ ...this.store.rules, [key]: DEFAULT_RULES[key] });
      return;
    }
    const nextOverrides: GateRuleOverrides = {
      ...this.overridesOf(this.store.node(this.scope)),
    };
    delete nextOverrides[key];
    await this.api.setGateRules(this.scope, nextOverrides);
  }

  private dismissMobileDrawer(): void {
    if (!this.mobileDrawerOpen || this.mobileDrawerClosing) return;
    if (!this.isMobileLayout) {
      this.mobileDrawerOpen = false;
      this.render();
      return;
    }
    this.mobileDrawerClosing = true;
    this.mobileDrawerEl.classList.add("is-closing");
    this.syncScopeFocusClasses();
    if (this.mobileDrawerCloseTimer !== null) {
      window.clearTimeout(this.mobileDrawerCloseTimer);
    }
    this.mobileDrawerCloseTimer = window.setTimeout(() => {
      this.mobileDrawerCloseTimer = null;
      if (!this.mobileDrawerClosing) return;
      this.mobileDrawerClosing = false;
      this.mobileDrawerEl.classList.remove("is-closing");
      this.mobileDrawerOpen = false;
      this.renderMobileDrawer();
      this.syncScopeFocusClasses();
    }, 200);
  }

  private syncScopeFocusClasses(): void {
    const showActive = !this.isMobileLayout || (this.mobileDrawerOpen && !this.mobileDrawerClosing);
    const btns = this.bodyEl.querySelectorAll<HTMLElement>(".rules-scope-grid > [data-scope]");
    btns.forEach((btn) => {
      const isTarget =
        btn.dataset.scope === "all"
          ? this.scope === null
          : Number(btn.dataset.scope) === this.scope;
      btn.classList.toggle("is-focus", showActive && isTarget);
      btn.classList.toggle("is-dim", showActive && !isTarget);
    });
  }

  private async handleDismissGateButton(btn: HTMLElement): Promise<void> {
    if (this.isReadOnlyFn()) return;
    const gateId = Number(btn.dataset.dismissGate);
    const timerId = Number(btn.dataset.dismissTimer || "0");
    const fp = btn.dataset.dismissFp || "";
    const label = btn.dataset.dismissLabel || "";
    if (this.scope === gateId) {
      this.scope = null;
      try {
        window.localStorage.setItem(RULES_SCOPE_STORAGE_KEY, "all");
      } catch {
        // Ignore storage access errors
      }
      if (this.mobileDrawerOpen) {
        this.mobileDrawerOpen = false;
        this.mobileDrawerClosing = false;
        this.mobileDrawerEl.classList.remove("is-closing");
        this.mobileDrawerEl.classList.add("is-mobile-closed");
      }
    }
    if (timerId > 0) {
      await this.api.deleteTimer(timerId, fp, label);
    } else if (gateId > 0) {
      await this.api.removeTrackNode(gateId);
    }
  }

  private isBenchmarkMode(): boolean {
    return Boolean(this.benchmarkMode && this.store.benchmark.enabled);
  }

  private render(): void {
    const r = this.store.rules;
    const isBm = this.isBenchmarkMode();
    const gate = isBm || this.scope === null ? undefined : this.store.node(this.scope);
    const overrides = this.overridesOf(gate);
    const readOnly = this.isReadOnlyFn();

    const primaryHasSens = isSlapRFMode(this.store.timingHardwareMode);
    const refHasSens = isSlapRFMode(this.store.benchmark.referenceMode);
    const hasSens = isBm
      ? this.benchmarkScope === "all"
        ? primaryHasSens && refHasSens
        : this.benchmarkScope === "reference"
          ? refHasSens
          : primaryHasSens
      : primaryHasSens;
    const baseSensPct = resolveRfSensitivityPct(r.rfSensitivityPct);
    const globalBeepMode = resolveCrossingBeepMode(r.beepMode, r.beepOnCross);
    const allPillHasSens = isBm ? primaryHasSens && refHasSens : primaryHasSens;
    let globalOvrCount = globalBeepMode !== "off" ? 1 : 0;
    if (allPillHasSens && baseSensPct !== DEFAULT_RF_SENSITIVITY_PCT) globalOvrCount++;
    for (const s of RULES) {
      if (Math.abs(r[s.key] - DEFAULT_RULES[s.key]) > 1e-6) globalOvrCount++;
    }

    const showActive = !this.isMobileLayout || (this.mobileDrawerOpen && !this.mobileDrawerClosing);
    const allFocus = showActive && (isBm ? this.benchmarkScope === "all" : this.scope === null);
    const allDim = showActive && (isBm ? this.benchmarkScope !== "all" : this.scope !== null);

    let scopes: string;
    if (isBm) {
      const bm = this.store.benchmark;
      const primLabel = bm.primaryLabel || formatTimingHardwareModeLabel(this.store.timingHardwareMode);
      const refLabel = bm.referenceLabel || formatTimingHardwareModeLabel(bm.referenceMode);
      const primFocus = showActive && this.benchmarkScope === "primary";
      const primDim = showActive && this.benchmarkScope !== "primary";
      const refFocus = showActive && this.benchmarkScope === "reference";
      const refDim = showActive && this.benchmarkScope !== "reference";
      scopes = [
        `<button type="button" class="channel channel-all ${allFocus ? "is-focus" : ""} ${allDim ? "is-dim" : ""}" data-bm-scope="all" title="Common settings shared by Primary and Reference timers">
          <span class="dot channel-all-dot"></span>
          <span class="channel-name">All timers</span>
          ${globalOvrCount > 0 ? `<span class="channel-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>` : ""}
        </button>`,
        `<button type="button" class="channel ${primFocus ? "is-focus" : ""} ${primDim ? "is-dim" : ""}" data-bm-scope="primary" title="Primary timer settings (${esc(primLabel)})">
          <span class="dot" style="--c:#38bdf8"></span>
          <span class="channel-name">Primary · ${esc(primLabel)}</span>
        </button>`,
        `<button type="button" class="channel ${refFocus ? "is-focus" : ""} ${refDim ? "is-dim" : ""}" data-bm-scope="reference" title="Reference timer settings (${esc(refLabel)})">
          <span class="dot" style="--c:#a78bfa"></span>
          <span class="channel-name">Reference · ${esc(refLabel)}</span>
        </button>`,
      ].join("");
    } else {
      scopes = [
        `<button type="button" class="channel channel-all ${allFocus ? "is-focus" : ""} ${allDim ? "is-dim" : ""}" data-scope="all" title="Global rules for all timers">
          <span class="dot channel-all-dot"></span>
          <span class="channel-name">All timers</span>
          ${globalOvrCount > 0 ? `<span class="channel-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>` : ""}
        </button>`,
        ...this.store.nodes.map((p) => {
          const ovr = this.overridesOf(p);
          const ovrBeepMode = gateOverrideBeepMode(ovr);
          let n = ovrBeepMode !== undefined && ovrBeepMode !== globalBeepMode ? 1 : 0;
          if (
            hasSens &&
            ovr.rfSensitivityPct !== undefined &&
            Math.round(ovr.rfSensitivityPct) !== baseSensPct
          ) {
            n++;
          }
          for (const s of RULES) {
            if (ovr[s.key] !== undefined && Math.abs(ovr[s.key]! - r[s.key]) > 1e-6) n++;
          }
          const assignedId = p.assignedTimerId ?? 0;
          const tiedTimer = assignedId > 0 ? this.store.detectedTimers.find((d) => d.timerId === assignedId) : undefined;
          const isOnline = assignedId > 0 ? isTrackTimerActive(this.store, tiedTimer, p) : false;
          const canDismiss = !isOnline && !readOnly;
          const label = gateLabel(this.store, p.gateId);
          const on = showActive && this.scope === p.gateId;
          const dim = showActive && this.scope !== p.gateId;
          return `<button type="button" class="channel ${on ? "is-focus" : ""} ${dim ? "is-dim" : ""} ${canDismiss ? "has-dismiss" : ""}" data-scope="${p.gateId}"
                    title="${n ? `${n} rule${n > 1 ? "s" : ""} overridden at this timer` : "Uses the global rules"}">
                    <span class="dot" style="--c:${gateColor(this.store, p.gateId)}"></span>
                    <span class="channel-name">${esc(label)}</span>
                    ${n ? `<span class="channel-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>` : ""}
                    ${
                      canDismiss
                        ? `<span
                            role="button"
                            tabindex="0"
                            class="channel-dismiss-btn"
                            data-dismiss-gate="${p.gateId}"
                            data-dismiss-timer="${assignedId}"
                            data-dismiss-fp="${esc(tiedTimer?.fingerprint || "")}"
                            data-dismiss-label="${esc(label)}"
                            title="Remove disconnected timer ${esc(label)}"
                            aria-label="Remove disconnected timer ${esc(label)}"
                          >${icons.close(13)}</span>`
                        : ""
                    }
                  </button>`;
        }),
      ].join("");
    }

    const rows = RULES.map((spec) => {
      if (gate) return this.renderGateRow(spec, r, overrides);
      const defVal = DEFAULT_RULES[spec.key];
      const isCustom = Math.abs(r[spec.key] - defVal) > 1e-6;
      return `
        <div class="rule-row ${isCustom ? "is-overridden" : ""}">
          <div class="rule-text">
            <div class="rule-label">${spec.label}</div>
            <div class="rule-help">${spec.help}</div>
          </div>
          <div class="flasher-pass-wrap rule-input ${isCustom ? "has-inline-action" : ""}">
            <input class="input mono ${isCustom ? "flasher-pass-input" : ""}" type="number" name="${spec.key}" value="${r[spec.key]}" step="${spec.step}" min="${spec.min}" max="${spec.max}" />
            ${
              isCustom
                ? `<button class="flasher-pass-toggle rule-inline-btn is-active" type="button" data-reset-global="${spec.key}" title="Restore default (${defVal} s)" aria-label="Restore default (${defVal} s)">${icons.reset(17)}</button>`
                : ""
            }
          </div>
        </div>`;
    }).join("");

    const storedSensPct = gate && overrides.rfSensitivityPct !== undefined
      ? Math.max(0, Math.min(100, Math.round(overrides.rfSensitivityPct)))
      : baseSensPct;
    const optimisticSensPct = this.pendingSensitivityPct ?? this.inFlightSensitivityPct;
    const effSensPct =
      optimisticSensPct !== null
        ? Math.max(0, Math.min(100, Math.round(optimisticSensPct)))
        : storedSensPct;
    const sensOverridden = gate
      ? effSensPct !== baseSensPct
      : effSensPct !== DEFAULT_RF_SENSITIVITY_PCT;
    const sensResetTitle = gate
      ? `Reset to All timers (${baseSensPct}%)`
      : `Restore default (${DEFAULT_RF_SENSITIVITY_PCT}%)`;
    const sensHelp = gate
      ? `Adjusts 5.8 GHz VTX gain (±20 dB) at ${esc(gateLabel(this.store, gate.gateId))} (inherits ${baseSensPct}%). Lower indoors for reflections, raise outdoors; 2.4 GHz unaffected.`
      : "Adjusts 5.8 GHz VTX gain (±20 dB). Turn down for indoor reflections (Indoor Whoop) or up outdoors (Open Field); 2.4 GHz link unaffected.";
    const sensRow = hasSens
      ? `
        <div class="rule-row is-sensitivity-row ${sensOverridden ? "is-overridden" : ""}" data-tune-card="rfSensitivityPct">
          <div class="rule-text">
            <div class="rule-label">5.8 GHz RF sensitivity</div>
            <div class="rule-help">${sensHelp}</div>
          </div>
          <div class="rule-input rule-sens-wrap">
            <div class="scope-tune-sens-stack">
              <span class="mono scope-tune-sens-val" data-tune-sens-readout>${effSensPct}% · ${formatRfSensitivityDeltaDb(effSensPct)}</span>
              <input
                type="range"
                class="scope-tune-sens-slider"
                min="0"
                max="100"
                step="any"
                value="${effSensPct}"
                style="--range-pct:${effSensPct}%"
                data-tune-sensitivity
                aria-label="5.8 GHz RF sensitivity percentage"
              />
              <div class="scope-tune-sens-ends" aria-hidden="true">
                <span>Indoor Whoop</span>
                <span>Open Field</span>
              </div>
            </div>
            ${
              sensOverridden && !readOnly
                ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-sensitivity" title="${sensResetTitle}" aria-label="${sensResetTitle}">${icons.reset(17)}</button>`
                : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
            }
          </div>
        </div>`
      : "";

    const effSmoothPct = this.currentScopeSmoothingPct();
    const smoothOverridden = effSmoothPct !== DEFAULT_RSSI_SMOOTHING_PCT;
    const smoothResetTitle = `Restore default (${DEFAULT_RSSI_SMOOTHING_PCT}%)`;
    const smoothHelp =
      "Adjusts visual RSSI waveform smoothing (0% raw samples to 100% envelope). Crossing detection is unaffected.";
    const smoothRow = hasSens
      ? `
        <div class="rule-row is-sensitivity-row ${smoothOverridden ? "is-overridden" : ""}" data-tune-card="rssiSmoothingPct">
          <div class="rule-text">
            <div class="rule-label">RSSI graph smoothing</div>
            <div class="rule-help">${smoothHelp}</div>
          </div>
          <div class="rule-input rule-sens-wrap">
            <div class="scope-tune-sens-stack">
              <span class="mono scope-tune-sens-val" data-tune-smooth-readout>${formatRssiSmoothingReadout(effSmoothPct)}</span>
              <input
                type="range"
                class="scope-tune-sens-slider"
                min="0"
                max="100"
                step="any"
                value="${effSmoothPct}"
                style="--range-pct:${effSmoothPct}%"
                data-tune-smoothing
                aria-label="RSSI graph smoothing percentage"
              />
            </div>
            ${
              smoothOverridden
                ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-smoothing" title="${smoothResetTitle}" aria-label="${smoothResetTitle}">${icons.reset(17)}</button>`
                : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
            }
          </div>
        </div>`
      : "";

    const beepRow = gate
      ? this.renderGateBeepRow(gate, r, overrides)
      : this.renderGlobalBeepRow(r);

    const bmFootText =
      this.benchmarkScope === "all"
        ? "Common settings shared by Primary and Reference timers."
        : this.benchmarkScope === "reference"
          ? `Settings for Reference (${esc(this.store.benchmark.referenceLabel || formatTimingHardwareModeLabel(this.store.benchmark.referenceMode))}).`
          : `Settings for Primary (${esc(this.store.benchmark.primaryLabel || formatTimingHardwareModeLabel(this.store.timingHardwareMode))}).`;

    const foot = readOnly
      ? `<p class="note">Recorded timing rules for this closed race · reopen the race to modify rules.</p>`
      : isBm
        ? `<p class="note">${bmFootText}</p>
           <button class="btn btn-ghost btn-sm" type="button" data-action="defaults">Restore defaults</button>`
        : gate
          ? `<p class="note">Edited rules apply only to ${esc(gateLabel(this.store, gate.gateId))}.</p>
             <button class="btn btn-ghost btn-sm" type="button" data-action="clear">Restore defaults</button>`
          : `<p class="note">Applies to new detections on this track.</p>
             <button class="btn btn-ghost btn-sm" type="button" data-action="defaults">Restore defaults</button>`;

    let scopeHeaderHtml = "";
    if (this.scopeHost && isBm) {
      const scopePillsHtml = `<div class="channel-legend rules-scope-grid is-inline-title-scopes" role="tablist" aria-label="Timer settings for">${scopes}</div>`;
      if (scopePillsHtml !== this.lastScopeHostHtml) {
        this.lastScopeHostHtml = scopePillsHtml;
        this.scopeHost.innerHTML = scopePillsHtml;
      }
    } else if (isBm) {
      scopeHeaderHtml = `
        <div class="rules-scope is-bm-title-bar">
          <span class="bm-rules-summary-left">
            ${icons.sliders(15)}
            <strong>Timer settings</strong>
          </span>
          <div class="channel-legend rules-scope-grid is-inline-title-scopes" role="tablist" aria-label="Timer settings for">${scopes}</div>
        </div>`;
    } else {
      scopeHeaderHtml = `
        <div class="rules-scope">
          <div class="channel-legend rules-scope-grid" role="tablist" aria-label="Rules for">${scopes}</div>
        </div>`;
    }

    const nextBodyHtml = `
      ${scopeHeaderHtml}
      <form class="rules ${readOnly ? "is-readonly-rules" : ""}">
        <fieldset ${readOnly ? "disabled" : ""} style="border:0;margin:0;padding:0;min-width:0;display:contents">
          ${sensRow}
          ${smoothRow}
          ${rows}
          ${beepRow}
          ${this.hideFooter ? "" : `<div class="rules-foot">${foot}</div>`}
        </fieldset>
      </form>`;
    if (nextBodyHtml !== this.lastBodyHtml) {
      this.lastBodyHtml = nextBodyHtml;
      this.bodyEl.innerHTML = nextBodyHtml;
    }
    this.renderMobileDrawer();
    this.syncScopeLayout();
  }

  private renderMobileDrawer(): void {
    const drawerEl = this.mobileDrawerEl;
    if (this.mobileDrawerClosing) return;

    drawerEl.classList.toggle("is-mobile-closed", !this.mobileDrawerOpen);
    if (this.mobileDrawerOpen && this.isMobileLayout) {
      this.syncMobileDrawerTop(drawerEl);
    }

    const r = this.store.rules;
    const gate = this.scope === null ? undefined : this.store.node(this.scope);
    const isGlobalScope = !gate;
    const gateName = gate ? gateLabel(this.store, gate.gateId) : "All timers";
    const color = gate ? gateColor(this.store, gate.gateId) : "";
    const activeOverrides = this.overridesOf(gate);
    const readOnly = this.isReadOnlyFn();
    const disAttr = readOnly ? "disabled" : "";

    const isBm = this.isBenchmarkMode();
    const primaryHasSens = isSlapRFMode(this.store.timingHardwareMode);
    const refHasSens = isSlapRFMode(this.store.benchmark.referenceMode);
    const hasSens = isBm
      ? this.benchmarkScope === "all"
        ? primaryHasSens && refHasSens
        : this.benchmarkScope === "reference"
          ? refHasSens
          : primaryHasSens
      : primaryHasSens;
    const baseSensPct = resolveRfSensitivityPct(r.rfSensitivityPct);
    const effSensPct =
      !isGlobalScope && activeOverrides.rfSensitivityPct !== undefined
        ? Math.max(0, Math.min(100, Math.round(activeOverrides.rfSensitivityPct)))
        : baseSensPct;
    const sensOverridden = isGlobalScope
      ? baseSensPct !== DEFAULT_RF_SENSITIVITY_PCT
      : activeOverrides.rfSensitivityPct !== undefined &&
        Math.round(activeOverrides.rfSensitivityPct) !== baseSensPct;
    const sensResetTitle = isGlobalScope
      ? `Restore default (${DEFAULT_RF_SENSITIVITY_PCT}%)`
      : `Reset to All timers (${baseSensPct}%)`;
    const sensCardHtml = hasSens
      ? `
      <div class="scope-tune-card is-sens-card ${sensOverridden ? "is-overridden" : ""}" data-tune-card="rfSensitivityPct">
        <div class="scope-tune-card-info">
          <div class="scope-tune-card-title-row">
            <span class="scope-tune-card-label">RF sensitivity</span>
            ${
              sensOverridden
                ? `<span class="scope-tune-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>`
                : ""
            }
          </div>
          <div class="scope-tune-card-help">Adjusts 5.8 GHz VTX receive gain (±20 dB). Turn down for indoor reflections (Indoor Whoop) or up outdoors (Open Field); 2.4 GHz link unaffected.</div>
        </div>
        <div class="scope-tune-card-controls is-sens-controls">
          <div class="scope-tune-sens-stack">
            <span class="mono scope-tune-sens-val" data-tune-sens-readout>${effSensPct}% · ${formatRfSensitivityDeltaDb(effSensPct)}</span>
            <input
              type="range"
              class="scope-tune-sens-slider"
              min="0"
              max="100"
              step="any"
              value="${effSensPct}"
              style="--range-pct:${effSensPct}%"
              data-tune-sensitivity
              aria-label="RF sensitivity percentage"
              ${disAttr}
            />
            <div class="scope-tune-sens-ends" aria-hidden="true">
              <span>Indoor Whoop</span>
              <span>Open Field</span>
            </div>
          </div>
          ${
            sensOverridden && !readOnly
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-sensitivity" title="${sensResetTitle}" aria-label="${sensResetTitle}">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`
      : "";

    const mobSmoothPct = this.currentScopeSmoothingPct();
    const mobSmoothOverridden = mobSmoothPct !== DEFAULT_RSSI_SMOOTHING_PCT;
    const mobSmoothResetTitle = `Restore default (${DEFAULT_RSSI_SMOOTHING_PCT}%)`;
    const smoothCardHtml = hasSens
      ? `
      <div class="scope-tune-card is-sens-card ${mobSmoothOverridden ? "is-overridden" : ""}" data-tune-card="rssiSmoothingPct">
        <div class="scope-tune-card-info">
          <div class="scope-tune-card-title-row">
            <span class="scope-tune-card-label">Graph smoothing</span>
            ${
              mobSmoothOverridden
                ? `<span class="scope-tune-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>`
                : ""
            }
          </div>
          <div class="scope-tune-card-help">Visual RSSI waveform smoothing (0% raw to 100% envelope; detection unaffected).</div>
        </div>
        <div class="scope-tune-card-controls is-sens-controls">
          <div class="scope-tune-sens-stack">
            <span class="mono scope-tune-sens-val" data-tune-smooth-readout>${formatRssiSmoothingReadout(mobSmoothPct)}</span>
            <input
              type="range"
              class="scope-tune-sens-slider"
              min="0"
              max="100"
              step="any"
              value="${mobSmoothPct}"
              style="--range-pct:${mobSmoothPct}%"
              data-tune-smoothing
              aria-label="RSSI graph smoothing percentage"
            />
          </div>
          ${
            mobSmoothOverridden
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-smoothing" title="${mobSmoothResetTitle}" aria-label="${mobSmoothResetTitle}">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`
      : "";

    const globalBeepMode = resolveCrossingBeepMode(r.beepMode, r.beepOnCross);
    const gateOvrBeepMode = gateOverrideBeepMode(activeOverrides);
    const beepOverridden = isGlobalScope
      ? globalBeepMode !== "off"
      : gateOvrBeepMode !== undefined && gateOvrBeepMode !== globalBeepMode;
    const beepEffMode: CrossingBeepMode = isGlobalScope
      ? globalBeepMode
      : gateOvrBeepMode !== undefined
        ? gateOvrBeepMode
        : globalBeepMode;

    const beepCardHtml = `
      <div class="scope-tune-card is-beep-card ${beepOverridden ? "is-overridden" : ""}" data-tune-card="beepOnCross">
        <div class="scope-tune-card-info">
          <div class="scope-tune-card-title-row">
            <span class="scope-tune-card-label">Beep on crossing</span>
            ${
              beepOverridden
                ? `<span class="scope-tune-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>`
                : ""
            }
          </div>
          <div class="scope-tune-card-help">Plays a single beep on gate enter, at the signal peak, or on gate exit ${isGlobalScope ? "for all timers" : "at this timer"}.</div>
        </div>
        <div class="scope-tune-card-controls">
          ${this.renderBeepModeSegHtml(beepEffMode, disAttr)}
          ${
            beepOverridden && !readOnly
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-beep" title="Restore default Beep on crossing" aria-label="Restore default Beep on crossing">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`;

    const cardsHtml = RULES.map((spec) => {
      const isOverridden = isGlobalScope
        ? Math.abs(r[spec.key] - DEFAULT_RULES[spec.key]) > 1e-6
        : activeOverrides[spec.key] !== undefined &&
          Math.abs(activeOverrides[spec.key]! - r[spec.key]) > 1e-6;
      const curVal =
        !isGlobalScope && activeOverrides[spec.key] !== undefined
          ? activeOverrides[spec.key]!
          : r[spec.key];
      const valStr = this.formatTuneVal(curVal, spec.decimals);
      return `
        <div class="scope-tune-card ${isOverridden ? "is-overridden" : ""}" data-tune-card="${spec.key}">
          <div class="scope-tune-card-info">
            <div class="scope-tune-card-title-row">
              <span class="scope-tune-card-label">${esc(spec.shortLabel)}</span>
              ${
                isOverridden
                  ? `<span class="scope-tune-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>`
                  : ""
              }
            </div>
            <div class="scope-tune-card-help">${esc(spec.help)}</div>
          </div>
          <div class="scope-tune-card-controls">
            <div class="scope-tune-stepper">
              <button type="button" class="scope-tune-step-btn" data-tune-step="-1" data-tune-key="${spec.key}" title="Decrease ${esc(spec.shortLabel)}" aria-label="Decrease ${esc(spec.shortLabel)}" ${disAttr}>${icons.minus(12)}</button>
              <div class="scope-tune-input-wrap">
                <input
                  class="input mono scope-tune-input"
                  type="text"
                  inputmode="decimal"
                  enterkeyhint="done"
                  data-tune-input="${spec.key}"
                  value="${valStr}"
                  step="${spec.step}"
                  min="${spec.min}"
                  max="${spec.max}"
                  aria-label="${esc(spec.shortLabel)} in seconds"
                  ${disAttr}
                />
                <span class="scope-tune-unit">s</span>
              </div>
              <button type="button" class="scope-tune-step-btn" data-tune-step="1" data-tune-key="${spec.key}" title="Increase ${esc(spec.shortLabel)}" aria-label="Increase ${esc(spec.shortLabel)}" ${disAttr}>${icons.plus(12)}</button>
            </div>
            ${
              isOverridden && !readOnly
                ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-reset-key="${spec.key}" title="Restore default ${esc(spec.shortLabel)}" aria-label="Restore default ${esc(spec.shortLabel)}">${icons.reset(17)}</button>`
                : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
            }
          </div>
        </div>`;
    }).join("");

    const headDotHtml = isGlobalScope
      ? `<span class="dot channel-all-dot"></span>`
      : `<span class="dot" style="--c:${color}"></span>`;

    const nextHtml = `
      <div class="dir-mobile-drawer-top-bar scope-tune-mobile-handle-bar">
        <button
          type="button"
          class="pilot-dir-mobile-drawer-handle"
          data-tune-act="close"
          title="Close fine-tuning drawer"
          aria-label="Close fine-tuning drawer"
        >
          <span class="pilot-dir-mobile-drawer-grip" aria-hidden="true"></span>
        </button>
      </div>
      <div class="scope-tune-head">
        <div class="scope-tune-title-group">
          ${headDotHtml}
          <strong>${esc(gateName)} · Fine-tune</strong>
        </div>
        <div class="scope-tune-head-actions">
          ${readOnly ? `<span class="badge">Locked</span>` : ""}
        </div>
      </div>
      <div class="scope-tune-grid">
        ${sensCardHtml}
        ${smoothCardHtml}
        ${cardsHtml}
        ${beepCardHtml}
      </div>`;

    if (nextHtml !== this.lastMobileDrawerHtml) {
      this.lastMobileDrawerHtml = nextHtml;
      drawerEl.innerHTML = nextHtml;
    }
  }

  /** Anchors the mobile bottom drawer right below the top Track card so the Track card stays visible. */
  private syncMobileDrawerTop(drawerEl: HTMLElement): void {
    const trackCard =
      this.el.closest(".scoped-track-workspace")?.querySelector<HTMLElement>('[data-slot="track"]') ??
      document.querySelector<HTMLElement>('.scoped-track-workspace [data-slot="track"]');
    if (trackCard) {
      const rect = trackCard.getBoundingClientRect();
      if (rect.bottom > 80) {
        drawerEl.style.setProperty("--scope-graph-bottom", `${Math.ceil(rect.bottom + 8)}px`);
        return;
      }
    }
    drawerEl.style.removeProperty("--scope-graph-bottom");
  }

  /**
   * On mobile (<= 860px), keep all timer selector boxes in one horizontal row when they fit,
   * and stack them vertically at full width when they would overflow or wrap onto multiple rows.
   */
  private syncScopeLayout(): void {
    const grid = this.el.querySelector<HTMLElement>(".rules-scope-grid");
    if (!grid) return;
    const isMobile = this.isMobileLayout;
    if (!isMobile) {
      grid.classList.remove("is-mobile-stacked");
      if (this.mobileDrawerOpen || this.mobileDrawerClosing) {
        this.mobileDrawerOpen = false;
        this.mobileDrawerClosing = false;
        this.mobileDrawerEl.classList.remove("is-closing");
        this.mobileDrawerEl.classList.add("is-mobile-closed");
      }
      this.syncScopeFocusClasses();
      return;
    }
    if (this.mobileDrawerOpen && !this.mobileDrawerClosing) {
      this.syncMobileDrawerTop(this.mobileDrawerEl);
    }
    this.syncScopeFocusClasses();
    grid.classList.add("is-mobile-stacked");
  }

  private renderBeepModeSegHtml(activeMode: CrossingBeepMode, disAttr = ""): string {
    const isAiMode = isAiDetectorActive(this.store);
    const opts = isAiMode
      ? [
          { mode: "off" as CrossingBeepMode, label: "Off", title: "No crossing beep" },
          {
            mode: "peak" as CrossingBeepMode,
            label: "On",
            title: "Play confirmation beep when the AI detector confirms a crossing",
          },
        ]
      : BEEP_MODES;
    return `<div class="scope-tune-seg beep-mode-seg" role="radiogroup" aria-label="Beep on crossing">
      ${opts
        .map((opt) => {
          const isActive = isAiMode
            ? opt.mode === "off"
              ? activeMode === "off"
              : activeMode !== "off"
            : activeMode === opt.mode;
          return `<button
          type="button"
          role="radio"
          aria-checked="${isActive}"
          class="scope-tune-seg-btn ${isActive ? "is-active" : ""}"
          data-beep-mode="${opt.mode}"
          title="${opt.title}"
          ${disAttr}
        >${opt.label}</button>`;
        })
        .join("")}
    </div>`;
  }

  private renderGlobalBeepRow(r: TimingRules): string {
    const isAiMode = isAiDetectorActive(this.store);
    const effMode = resolveCrossingBeepMode(r.beepMode, r.beepOnCross);
    const isCustom = effMode !== "off";
    const helpText = isAiMode
      ? "Plays a confirmation beep when the AI detector confirms a crossing for all timers."
      : "Plays a single beep on gate enter, at the signal peak, or on gate exit for all timers.";
    return `
      <div class="rule-row ${isCustom ? "is-overridden" : ""}">
        <div class="rule-text">
          <div class="rule-label">Beep on crossing</div>
          <div class="rule-help">${helpText}</div>
        </div>
        <div class="rule-input rule-switch-wrap">
          ${this.renderBeepModeSegHtml(effMode)}
          ${
            isCustom
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-beep-reset title="Restore default (Off)" aria-label="Restore default Beep on crossing">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`;
  }

  private renderGateBeepRow(_gate: TrackNode, r: TimingRules, overrides: GateRuleOverrides): string {
    const isAiMode = isAiDetectorActive(this.store);
    const globalMode = resolveCrossingBeepMode(r.beepMode, r.beepOnCross);
    const ovrMode = gateOverrideBeepMode(overrides);
    const hasOwn =
      ovrMode !== undefined &&
      (isAiMode ? (ovrMode !== "off") !== (globalMode !== "off") : ovrMode !== globalMode);
    const effMode = ovrMode !== undefined ? ovrMode : globalMode;
    const helpText = isAiMode
      ? "Plays a confirmation beep when the AI detector confirms a crossing at this timer."
      : "Plays a single beep on gate enter, at the signal peak, or on gate exit at this timer.";
    return `
      <div class="rule-row ${hasOwn ? "is-overridden" : ""}">
        <div class="rule-text">
          <div class="rule-label">Beep on crossing</div>
          <div class="rule-help">${helpText}</div>
        </div>
        <div class="rule-input rule-switch-wrap">
          ${this.renderBeepModeSegHtml(effMode)}
          ${
            hasOwn
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-beep-reset title="Restore default Beep on crossing" aria-label="Restore default Beep on crossing">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`;
  }

  /** A rule for one timer: click the inline pencil icon inside the input to edit/override, or reset icon to revert. */
  private renderGateRow(spec: RuleSpec, r: TimingRules, overrides: GateRuleOverrides): string {
    const key = spec.key;
    const own = overrides[key];
    const on = own !== undefined && Math.abs(own - r[key]) > 1e-6;
    const title = on
      ? `Revert to All timers default (${r[key]} s)`
      : `Edit to override at this timer (inherits ${r[key]} s)`;
    return `
      <div class="rule-row ${on ? "is-overridden" : ""}">
        <div class="rule-text">
          <div class="rule-label">${spec.label}</div>
          <div class="rule-help">${spec.help}</div>
        </div>
        <div class="flasher-pass-wrap rule-input has-inline-action">
          <input class="input mono flasher-pass-input" type="number" name="${key}" value="${on ? own : r[key]}" step="${spec.step}" min="${spec.min}" max="${spec.max}" ${on ? "" : "disabled"} />
          <button
            class="flasher-pass-toggle rule-inline-btn ${on ? "is-active" : ""}"
            type="button"
            data-override-toggle="${key}"
            title="${title}"
            aria-label="${title}"
            aria-pressed="${on}"
          >
            ${on ? icons.reset(17) : icons.pencil(16)}
          </button>
        </div>
      </div>`;
  }

  private syncToggleBtn(btn: HTMLButtonElement, on: boolean, globalVal: number): void {
    const title = on
      ? `Revert to All timers default (${globalVal} s)`
      : `Edit to override at this timer (inherits ${globalVal} s)`;
    btn.className = `flasher-pass-toggle rule-inline-btn ${on ? "is-active" : ""}`;
    btn.title = title;
    btn.setAttribute("aria-label", title);
    btn.setAttribute("aria-pressed", String(on));
    btn.innerHTML = on ? icons.reset(17) : icons.pencil(16);
  }

  private async save(form: HTMLFormElement): Promise<void> {
    const data = new FormData(form);
    if (this.scope === null) {
      const next = { ...this.store.rules };
      for (const spec of RULES) {
        const raw = data.get(spec.key);
        if (raw !== null && raw !== "") next[spec.key] = Number(raw);
      }
      await this.api.updateRules(next);
      return;
    }
    // Only unlocked/edited rules become overrides (disabled inputs aren't in the form data).
    const prevOvr = this.overridesOf(this.store.node(this.scope));
    const overrides: GateRuleOverrides = {};
    if (prevOvr.beepMode !== undefined) {
      overrides.beepMode = prevOvr.beepMode;
    }
    if (prevOvr.beepOnCross !== undefined) {
      overrides.beepOnCross = prevOvr.beepOnCross;
    }
    if (prevOvr.rfSensitivityPct !== undefined) {
      overrides.rfSensitivityPct = prevOvr.rfSensitivityPct;
    }
    for (const spec of RULES) {
      const v = data.get(spec.key);
      if (v !== null && v !== "") overrides[spec.key] = Number(v);
    }
    await this.api.setGateRules(this.scope, overrides);
  }
}
