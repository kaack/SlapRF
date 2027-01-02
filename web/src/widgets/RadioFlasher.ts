import { Component } from "../core/component";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { FlashProgress } from "../services/esp_flasher";
import { FLASHER_NEEDS_WEBSERIAL, WebSerialPort, hasBrowserWebSerial } from "../services/esptool_flasher";
import {
  DirectoryHandleLike,
  ElrsMajorTrack,
  RadioFlashAttemptMemory,
  RadioFlashDiagnostics,
  RadioFlashRecoveryPlan,
  RadioFlashStepDef,
  RadioFlashStepSnapshot,
  RadioFlashStepStatus,
  SLAPRF_DISCORD_INVITE_URL,
  SUPPORTED_BACKPACK_RADIOS,
  SupportedBackpackRadio,
  SupportedRadioId,
  appendBackpackConfigTail,
  buildEdgeTXLuaZip,
  buildRadioFlashBugReportUrl,
  buildRadioFlashRecoveryPlan,
  classifyRadioFlashError,
  computeWeightedStepOverallPercent,
  extractBackpackOtaAppImage,
  fetchEdgeTXLuaBundle,
  fetchRadioBackpackBin,
  filterEdgeTXLuaBundleForScreen,
  filterSupportedBackpackRadios,
  flashRadioOneShotWithEsptool,
  getRadioFlashStepDefs,
  getSupportedBackpackRadio,
  installEdgeTXLuaToDirectory,
  isUserCancelRadioFlashError,
  supportsDirectoryPicker,
} from "../services/radio_flasher";

const RADIOS_PER_PAGE = 6;

export type RadioFlashTarget = "backpack" | "lua";
type RadioWizardStep = "choose" | "radio" | "prepare" | "execute";

function triggerBrowserDownload(bytes: Uint8Array, filename: string, mime = "application/octet-stream"): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * Standalone, 100% web-based SlapRF Link Radio Flasher wizard.
 * Uses the exact `.flasher` / `.flasher-wizard` structure, stepper, pictorial cards,
 * slide transitions, summary grid, and progress card as TimerFlasher.
 */
export class RadioFlasher extends Component {
  private step: RadioWizardStep = "choose";
  private slideDir: "next" | "prev" | "none" = "none";
  private target: RadioFlashTarget = "backpack";
  private radioId: SupportedRadioId = "tx16s_mk2";
  private radioFilter = "";
  private radioCarouselPage = 0;
  private saveMainTxBackup = false;
  private forceFlashMainTx = false;
  private fallbackElrsMajor: ElrsMajorTrack = "auto";

  private busy = false;
  private progress: FlashProgress | null = null;
  private errorMsg: string | null = null;
  private recoveryPlan: RadioFlashRecoveryPlan | null = null;
  private lastRawError = "";
  private lastDiagnostics: RadioFlashDiagnostics | null = null;
  private attemptMemory: RadioFlashAttemptMemory;
  private lastFailedRawPort: WebSerialPort | null = null;
  private usbDisconnectedSinceFailure = false;
  private luaFailureCount = 0;
  private copiedLogTimer: number | null = null;
  private creepTimer: number | null = null;
  private activeCreepTarget: { stepId: string; maxPercent: number } | null = null;
  private stepStates: Map<string, { status: RadioFlashStepStatus; percent: number; badge: string | null }> = new Map();
  private serialDisconnectHandler: ((ev: Event) => void) | null = null;
  private lastSuccessMsg: string | null = null;
  private onFinish?: () => void;

  constructor(el: HTMLElement, initialTarget?: RadioFlashTarget, onFinish?: () => void) {
    super(el);
    this.onFinish = onFinish;
    this.attemptMemory = this.emptyAttemptMemory(this.radioId);
    if (initialTarget === "backpack") {
      this.target = "backpack";
      this.step = "radio";
    } else if (initialTarget === "lua") {
      this.target = "lua";
      this.step = "radio";
    }
    this.bindSerialDisconnectWatcher();
    this.bindDelegatedEvents();
    this.render();
  }

  private emptyAttemptMemory(radioId: SupportedRadioId): RadioFlashAttemptMemory {
    return {
      radioId,
      consecutiveFailures: 0,
      samePhaseFailures: 0,
      lastPhase: null,
      mainTxReady: false,
      preservedUidBytes: null,
      lastFailedAtMs: 0,
    };
  }

  private resetAttemptState(): void {
    this.attemptMemory = this.emptyAttemptMemory(this.radioId);
    this.recoveryPlan = null;
    this.lastDiagnostics = null;
    this.lastRawError = "";
    this.lastFailedRawPort = null;
    this.usbDisconnectedSinceFailure = false;
    this.luaFailureCount = 0;
    this.errorMsg = null;
  }

  private stopCreepTimer(): void {
    this.activeCreepTarget = null;
    if (this.creepTimer !== null) {
      window.clearInterval(this.creepTimer);
      this.creepTimer = null;
    }
  }

  private resetStepStates(): void {
    this.stopCreepTimer();
    this.stepStates.clear();
  }

  private currentStepDefs(): RadioFlashStepDef[] {
    return getRadioFlashStepDefs(this.target, { saveMainTxBackup: this.saveMainTxBackup });
  }

  private startCreepTimer(): void {
    if (this.creepTimer !== null) return;
    this.creepTimer = window.setInterval(() => {
      if (!this.busy || !this.activeCreepTarget || !this.progress) {
        this.stopCreepTimer();
        return;
      }
      const { stepId, maxPercent } = this.activeCreepTarget;
      const cur = this.stepStates.get(stepId);
      if (!cur || cur.status !== "active" || cur.percent >= maxPercent - 0.15) {
        this.stopCreepTimer();
        return;
      }
      const nextStepPct = Math.min(maxPercent, cur.percent + Math.max(0.45, (maxPercent - cur.percent) * 0.15));
      this.stepStates.set(stepId, { ...cur, percent: nextStepPct });
      const overall = computeWeightedStepOverallPercent(this.currentStepDefs(), stepId, nextStepPct);
      if (overall > this.progress.percent) {
        this.progress = { ...this.progress, percent: overall, stepPercent: nextStepPct };
      }
      this.updateProgressDom();
    }, 120);
  }

  private syncStepStatesFromProgress(p: FlashProgress): void {
    const defs = this.currentStepDefs();
    if (p.stage === "done" && p.stepId) {
      this.stopCreepTimer();
      for (const d of defs) {
        const prev = this.stepStates.get(d.id);
        this.stepStates.set(d.id, {
          status: "done",
          percent: 100,
          badge: d.id === p.stepId ? p.stepBadge ?? prev?.badge ?? null : prev?.badge ?? null,
        });
      }
      return;
    }
    if (!p.stepId) {
      this.stopCreepTimer();
      return;
    }
    const targetIdx = defs.findIndex((d) => d.id === p.stepId);
    if (targetIdx < 0) return;

    for (let i = 0; i < defs.length; i++) {
      const id = defs[i].id;
      const prev = this.stepStates.get(id);
      if (i < targetIdx) {
        this.stepStates.set(id, {
          status: "done",
          percent: 100,
          badge: prev?.badge ?? null,
        });
      } else if (i === targetIdx) {
        const rawPct = Math.max(0, Math.min(100, p.stepPercent ?? 0));
        const monotonicPct = prev && prev.status === "active" ? Math.max(prev.percent, rawPct) : rawPct;
        const isDone = monotonicPct >= 100;
        this.stepStates.set(id, {
          status: isDone ? "done" : "active",
          percent: isDone ? 100 : monotonicPct,
          badge: p.stepBadge ?? prev?.badge ?? null,
        });
      } else {
        this.stepStates.set(id, {
          status: "upcoming",
          percent: 0,
          badge: null,
        });
      }
    }

    const activeCur = this.stepStates.get(p.stepId);
    if (
      this.busy &&
      activeCur &&
      activeCur.status === "active" &&
      typeof p.stepCreepMax === "number" &&
      p.stepCreepMax > activeCur.percent
    ) {
      this.activeCreepTarget = { stepId: p.stepId, maxPercent: Math.min(99, p.stepCreepMax) };
      this.startCreepTimer();
    } else {
      this.stopCreepTimer();
    }
  }

  private markActiveStepsPausedOnFailure(): void {
    this.stopCreepTimer();
    for (const [id, st] of this.stepStates.entries()) {
      if (st.status === "active") {
        this.stepStates.set(id, { ...st, status: "paused" });
      }
    }
  }

  private buildStepSnapshots(): RadioFlashStepSnapshot[] {
    return this.currentStepDefs().map((def) => {
      const st = this.stepStates.get(def.id);
      return {
        id: def.id,
        label: def.label,
        weight: def.weight,
        status: st?.status ?? "upcoming",
        percent: st?.percent ?? 0,
        badge: st?.badge ?? null,
      };
    });
  }

  public override destroy(): void {
    this.stopCreepTimer();
    if (this.copiedLogTimer !== null) {
      window.clearTimeout(this.copiedLogTimer);
      this.copiedLogTimer = null;
    }
    this.unbindSerialDisconnectWatcher();
    super.destroy();
  }

  private bindSerialDisconnectWatcher(): void {
    const serial = (navigator as unknown as {
      serial?: {
        addEventListener?: (type: string, cb: (ev: Event) => void) => void;
      };
    }).serial;
    if (!serial || typeof serial.addEventListener !== "function" || this.serialDisconnectHandler) {
      return;
    }
    this.serialDisconnectHandler = (ev: Event) => {
      const targetPort = (ev as unknown as { target?: unknown }).target;
      if (
        this.lastFailedRawPort &&
        (!targetPort || targetPort === this.lastFailedRawPort) &&
        !this.usbDisconnectedSinceFailure
      ) {
        this.usbDisconnectedSinceFailure = true;
        this.lastFailedRawPort = null;
        if (!this.busy && this.recoveryPlan) {
          this.slideDir = "none";
          this.render();
        }
      }
    };
    serial.addEventListener("disconnect", this.serialDisconnectHandler);
  }

  private unbindSerialDisconnectWatcher(): void {
    if (!this.serialDisconnectHandler) return;
    const serial = (navigator as unknown as {
      serial?: {
        removeEventListener?: (type: string, cb: (ev: Event) => void) => void;
      };
    }).serial;
    serial?.removeEventListener?.("disconnect", this.serialDisconnectHandler);
    this.serialDisconnectHandler = null;
  }

  public isBusy(): boolean {
    return this.busy;
  }

  public setTarget(target?: RadioFlashTarget): void {
    if (this.busy) return;
    this.resetAttemptState();
    this.resetStepStates();
    this.lastSuccessMsg = null;
    this.progress = null;
    this.slideDir = "none";
    if (target === "backpack") {
      this.target = "backpack";
      this.step = "radio";
    } else if (target === "lua") {
      this.target = "lua";
      this.step = "radio";
    } else {
      this.step = "choose";
    }
    this.render();
  }

  private get orderedSteps(): Array<{ id: RadioWizardStep; title: string; short: string }> {
    return this.target === "backpack"
      ? [
          { id: "choose", title: "Target", short: "Target" },
          { id: "radio", title: "Radio", short: "Radio" },
          { id: "prepare", title: "Connect", short: "Connect" },
          { id: "execute", title: "Flash", short: "Flash" },
        ]
      : [
          { id: "choose", title: "Target", short: "Target" },
          { id: "radio", title: "Radio", short: "Radio" },
          { id: "prepare", title: "Connect SD", short: "Connect" },
          { id: "execute", title: "Install", short: "Install" },
        ];
  }

  private goToStep(next: RadioWizardStep): void {
    if (this.busy || next === this.step) return;
    const steps = this.orderedSteps.map((s) => s.id);
    if (!steps.includes(next)) return;
    const curIdx = steps.indexOf(this.step);
    const nextIdx = steps.indexOf(next);
    this.slideDir = nextIdx > curIdx ? "next" : "prev";
    this.step = next;
    this.resetStepStates();
    this.errorMsg = null;
    this.recoveryPlan = null;
    this.lastSuccessMsg = null;
    this.progress = null;
    this.render();
  }

  private stepForward(): void {
    const steps = this.orderedSteps.map((s) => s.id);
    const idx = steps.indexOf(this.step);
    if (idx >= 0 && idx + 1 < steps.length) {
      this.goToStep(steps[idx + 1]);
    }
  }

  private stepBack(): void {
    const steps = this.orderedSteps.map((s) => s.id);
    const idx = steps.indexOf(this.step);
    if (idx > 0) {
      this.goToStep(steps[idx - 1]);
    }
  }

  private bindDelegatedEvents(): void {
    this.listen(this.el, "click", (ev) => {
      const gotoBtn = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-goto-step]");
      if (gotoBtn && !this.busy) {
        const nextStep = gotoBtn.dataset.gotoStep as RadioWizardStep;
        this.goToStep(nextStep);
        return;
      }

      const targetEl = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-rf-action]");
      if (!targetEl || this.busy) return;
      const action = targetEl.dataset.rfAction;
      if (action === "pick-target") {
        const next = targetEl.dataset.rfTarget as RadioFlashTarget;
        if ((next === "backpack" || next === "lua") && next !== this.target) {
          this.target = next;
          this.slideDir = "none";
          this.resetAttemptState();
          this.lastSuccessMsg = null;
          this.progress = null;
          this.render();
        }
        return;
      }
      if (action === "pick-radio") {
        const id = targetEl.dataset.rfRadio as SupportedRadioId;
        if (SUPPORTED_BACKPACK_RADIOS.some((r) => r.id === id)) {
          this.radioId = id;
          this.resetAttemptState();
          this.goToStep("prepare");
        }
        return;
      }
      if (action === "change-radio") {
        this.goToStep("radio");
        return;
      }
      if (action === "copy-error-log") {
        void this.copyTerminalErrorLog(targetEl);
        return;
      }
      if (action === "radio-page-prev") {
        this.setRadioCarouselPageInDom(this.radioCarouselPage - 1);
        return;
      }
      if (action === "radio-page-next") {
        this.setRadioCarouselPageInDom(this.radioCarouselPage + 1);
        return;
      }
      if (action === "radio-page-goto") {
        const idx = Number(targetEl.dataset.rfPage ?? "0");
        if (Number.isFinite(idx)) {
          this.setRadioCarouselPageInDom(idx);
        }
        return;
      }
      if (action === "clear-radio-filter") {
        this.radioFilter = "";
        this.radioCarouselPage = this.pageIndexForSelectedRadio(SUPPORTED_BACKPACK_RADIOS);
        const input = this.el.querySelector<HTMLInputElement>('[data-rf-field="radio-filter"]');
        if (input) {
          input.value = "";
          this.syncRadioFilterDom();
          input.focus();
        } else {
          this.slideDir = "none";
          this.render();
        }
        return;
      }
      if (action === "back") {
        this.stepBack();
        return;
      }
      if (action === "next") {
        this.stepForward();
        return;
      }
      if (action === "flash-backpack") {
        void this.runFlashBackpack();
        return;
      }
      if (action === "download-backpack-bin") {
        void this.runDownloadBackpackBin();
        return;
      }
      if (action === "install-lua-sd") {
        void this.runInstallLuaToSd();
        return;
      }
      if (action === "download-lua-zip") {
        void this.runDownloadLuaZip();
        return;
      }
      if (action === "finish") {
        if (this.onFinish) {
          this.onFinish();
        } else {
          this.setTarget();
        }
      }
    });

    this.listen(this.el, "dblclick", (ev) => {
      const card = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-rf-action="pick-target"]');
      if (!card || this.busy) return;
      const next = card.dataset.rfTarget as RadioFlashTarget;
      if (next === "backpack" || next === "lua") {
        this.target = next;
        this.stepForward();
      }
    });

    this.listen(this.el, "input", (ev) => {
      const input = ev.target as HTMLInputElement | null;
      if (!input) return;
      if (input.dataset.rfField === "radio-filter") {
        this.radioFilter = input.value;
        this.radioCarouselPage = 0;
        this.syncRadioFilterDom();
      }
    });

    this.listen(this.el, "change", (ev) => {
      const target = ev.target as HTMLInputElement | HTMLSelectElement | null;
      if (!target) return;
      if (target.dataset.rfField === "save-backup" && target instanceof HTMLInputElement) {
        this.saveMainTxBackup = target.checked;
        this.resetStepStates();
        return;
      }
      if (target.dataset.rfField === "force-main-tx" && target instanceof HTMLInputElement) {
        this.forceFlashMainTx = target.checked;
        return;
      }
      if (target.dataset.rfField === "fallback-elrs-major") {
        const val = target.value;
        this.fallbackElrsMajor = val === "4" ? "4" : val === "3" ? "3" : "auto";
      }
    });
  }

  private pageIndexForSelectedRadio(list: readonly SupportedBackpackRadio[]): number {
    const idx = list.findIndex((r) => r.id === this.radioId);
    return idx >= 0 ? Math.floor(idx / RADIOS_PER_PAGE) : 0;
  }

  private setRadioCarouselPageInDom(nextPage: number): void {
    const filtered = filterSupportedBackpackRadios(this.radioFilter);
    const pageCount = Math.max(1, Math.ceil(filtered.length / RADIOS_PER_PAGE));
    const clamped = Math.max(0, Math.min(pageCount - 1, nextPage));
    if (clamped === this.radioCarouselPage) return;
    this.radioCarouselPage = clamped;

    const track = this.el.querySelector<HTMLElement>("[data-rf-carousel-track]");
    if (!track) {
      this.slideDir = "none";
      this.render();
      return;
    }
    track.dataset.carouselPage = String(clamped);
    track.style.transform = `translate3d(calc(${-clamped} * (100% + var(--carousel-gap))), 0, 0)`;

    track.querySelectorAll<HTMLElement>("[data-rf-page-slot]").forEach((pageEl) => {
      const slotIdx = Number(pageEl.dataset.rfPageSlot ?? "0");
      const active = slotIdx === clamped;
      pageEl.setAttribute("aria-hidden", String(!active));
      pageEl.querySelectorAll<HTMLButtonElement>("button[data-rf-radio]").forEach((btn) => {
        if (active) {
          btn.removeAttribute("tabindex");
        } else {
          btn.setAttribute("tabindex", "-1");
        }
      });
    });

    const prevBtn = this.el.querySelector<HTMLButtonElement>('[data-rf-action="radio-page-prev"]');
    const nextBtn = this.el.querySelector<HTMLButtonElement>('[data-rf-action="radio-page-next"]');
    if (prevBtn) prevBtn.hidden = clamped <= 0;
    if (nextBtn) nextBtn.hidden = clamped >= pageCount - 1;

    this.el.querySelectorAll<HTMLButtonElement>('[data-rf-action="radio-page-goto"]').forEach((dot) => {
      const idx = Number(dot.dataset.rfPage ?? "0");
      dot.classList.toggle("is-active", idx === clamped);
      dot.setAttribute("aria-current", idx === clamped ? "true" : "false");
    });
    const metaEl = this.el.querySelector<HTMLElement>("[data-rf-page-meta]");
    if (metaEl) {
      metaEl.textContent = `Page ${clamped + 1} of ${pageCount} · ${filtered.length} radios`;
    }
  }

  private syncRadioFilterDom(): void {
    const wrap = this.el.querySelector<HTMLElement>("[data-rf-filter-wrap]");
    const clearBtn = this.el.querySelector<HTMLElement>('[data-rf-action="clear-radio-filter"]');
    const hasQuery = this.radioFilter.length > 0;
    if (wrap) wrap.classList.toggle("has-clear", hasQuery);
    if (clearBtn) clearBtn.hidden = !hasQuery;

    const slot = this.el.querySelector<HTMLElement>("[data-rf-carousel-slot]");
    if (slot) {
      slot.innerHTML = this.renderRadioCarouselBody();
    }
  }

  private async runFlashBackpack(): Promise<void> {
    const spec = getSupportedBackpackRadio(this.radioId);
    this.busy = true;
    this.slideDir = "none";
    this.errorMsg = null;
    this.recoveryPlan = null;
    this.lastSuccessMsg = null;
    this.resetStepStates();
    const initProgress: FlashProgress = {
      stage: "connecting",
      percent: 1,
      detail: `Preparing ${spec.name} one-shot flasher…`,
      stepId: "inspect",
      stepPercent: 4,
      stepCreepMax: 12,
    };
    this.progress = initProgress;
    this.syncStepStatesFromProgress(initProgress);
    this.render();

    let selectedRawPort: WebSerialPort | null = null;
    let retriedWithoutUsbReplug = false;
    let mainTxCompletedThisRun = false;
    const priorMem =
      this.attemptMemory.radioId === this.radioId ? this.attemptMemory : this.emptyAttemptMemory(this.radioId);
    const skipMainTxStage = Boolean(priorMem.mainTxReady) && !this.forceFlashMainTx && !this.saveMainTxBackup;
    let capturedPreservedUid: number[] | null =
      Array.isArray(priorMem.preservedUidBytes) && priorMem.preservedUidBytes.length === 6
        ? [...priorMem.preservedUidBytes]
        : null;
    const prevDiag = this.lastDiagnostics?.radioId === this.radioId ? this.lastDiagnostics : null;
    const runDiag: RadioFlashDiagnostics = {
      target: "backpack",
      radioId: this.radioId,
      saveMainTxBackup: this.saveMainTxBackup,
      forceFlashMainTx: this.forceFlashMainTx,
      fallbackElrsMajor: this.fallbackElrsMajor,
      // Carry forward previously detected Main TX metadata if a retry skips Stage 1 or fails before readFlash
      detectedMainChip: prevDiag?.detectedMainChip ?? null,
      activeAppAddrHex: prevDiag?.activeAppAddrHex ?? null,
      spiffsAddrHex: prevDiag?.spiffsAddrHex ?? null,
      firmwareEndHex: prevDiag?.firmwareEndHex ?? null,
      detectedElrsVersion: prevDiag?.detectedElrsVersion ?? null,
      detectedElrsMajor: prevDiag?.detectedElrsMajor ?? null,
      detectedElrsTarget: prevDiag?.detectedElrsTarget ?? null,
      hadBridgeMarkerBefore: prevDiag?.hadBridgeMarkerBefore ?? null,
      preservedOptionsSource: prevDiag?.preservedOptionsSource ?? null,
      hasExplicitUid: prevDiag?.hasExplicitUid ?? null,
      flashedElrsRelease: prevDiag?.flashedElrsRelease ?? null,
    };

    try {
      const res = await flashRadioOneShotWithEsptool(
        {
          radioId: this.radioId,
          fallbackElrsMajor: this.fallbackElrsMajor,
          forceFlashMainTx: this.forceFlashMainTx,
          downloadMainTxBackup: this.saveMainTxBackup,
          skipMainTxStage,
          preservedUidBytes: capturedPreservedUid,
          diagnostics: runDiag,
          onPortSelected: (rawPort) => {
            selectedRawPort = rawPort;
            retriedWithoutUsbReplug =
              this.lastFailedRawPort !== null &&
              rawPort === this.lastFailedRawPort &&
              !this.usbDisconnectedSinceFailure;
            runDiag.retriedWithoutUsbReplug = retriedWithoutUsbReplug;
            runDiag.usbDisconnectedSinceFailure = this.usbDisconnectedSinceFailure;
          },
          onMainTxReady: (_action, uidBytes) => {
            mainTxCompletedThisRun = true;
            if (Array.isArray(uidBytes) && uidBytes.length === 6) {
              capturedPreservedUid = [...uidBytes];
            }
          },
          onBackupReady: (filename, bytes) => {
            triggerBrowserDownload(bytes, filename);
          },
        },
        (p) => {
          this.progress = p;
          this.syncStepStatesFromProgress(p);
          this.updateProgressDom();
        }
      );
      this.stopCreepTimer();
      this.resetAttemptState();

      const bpKb = Math.round(res.bytesWritten / 1024);
      this.lastSuccessMsg =
        res.mainTxAction === "flashed"
          ? `Updated Main ExpressLRS TX to ${res.flashedElrsVersion} (binding phrase preserved) and flashed ${bpKb} KB to ${res.chipName} backpack. Unplug USB and reboot your radio.`
          : `Main ExpressLRS TX already bridged; flashed ${bpKb} KB to ${res.chipName} backpack. Unplug USB and reboot your radio.`;
    } catch (err) {
      if (isUserCancelRadioFlashError(err)) {
        this.resetStepStates();
        this.progress = null;
      } else {
        this.markActiveStepsPausedOnFailure();
        const mainTxReady = mainTxCompletedThisRun || (!this.forceFlashMainTx && priorMem.mainTxReady);
        const { phase, rawMessage } = classifyRadioFlashError(err, { mainTxReady });
        this.attemptMemory = {
          radioId: this.radioId,
          consecutiveFailures: priorMem.consecutiveFailures + 1,
          samePhaseFailures: priorMem.lastPhase === phase ? priorMem.samePhaseFailures + 1 : 1,
          lastPhase: phase,
          mainTxReady,
          preservedUidBytes: capturedPreservedUid,
          lastFailedAtMs: Date.now(),
        };
        this.lastDiagnostics = runDiag;
        this.lastRawError = rawMessage;
        if (selectedRawPort) {
          this.lastFailedRawPort = selectedRawPort;
          this.usbDisconnectedSinceFailure = false;
        }
        this.recoveryPlan = buildRadioFlashRecoveryPlan({
          radio: spec,
          memory: this.attemptMemory,
          phase,
          rawMessage,
          retriedWithoutUsbReplug,
          brownoutDetected: Boolean(runDiag.stage1CliSummary?.toLowerCase().includes("brownout")),
        });
        this.errorMsg = null;
      }
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async runDownloadBackpackBin(): Promise<void> {
    const spec = getSupportedBackpackRadio(this.radioId);
    this.busy = true;
    this.slideDir = "none";
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.progress = { stage: "connecting", percent: 25, detail: `Building ${spec.chipLabel} backpack OTA image…` };
    this.render();
    try {
      const base = await fetchRadioBackpackBin(this.radioId);
      const otaApp = extractBackpackOtaAppImage(base, spec.chip);
      const preservedUid =
        this.attemptMemory.radioId === this.radioId &&
        Array.isArray(this.attemptMemory.preservedUidBytes) &&
        this.attemptMemory.preservedUidBytes.length === 6
          ? this.attemptMemory.preservedUidBytes
          : undefined;
      const image = appendBackpackConfigTail(otaApp, { uidBytes: preservedUid });
      const dlName = spec.chip === "esp32c3" ? "slaprf-radio-link-backpack-c3-ota.bin" : spec.imageName;
      triggerBrowserDownload(image, dlName);
      this.progress = { stage: "done", percent: 100, detail: `Downloaded ${dlName}.` };
      this.lastSuccessMsg = `Downloaded ${dlName} (${Math.round(image.length / 1024)} KB) for wireless backpack OTA updates at http://10.0.0.1 or http://slaprf-link-xxxx.local.`;
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async runInstallLuaToSd(): Promise<void> {
    const picker = (window as unknown as {
      showDirectoryPicker: (opts?: { id?: string; mode?: "read" | "readwrite" }) => Promise<DirectoryHandleLike>;
    }).showDirectoryPicker;
    // Kick off bundle fetch and OS folder picker concurrently in the click gesture tick
    // so the picker opens with zero network delay and the bundle downloads while the user picks NO NAME.
    const bundlePromise = fetchEdgeTXLuaBundle();
    bundlePromise.catch(() => undefined);
    const pickerPromise = picker({ id: "slaprf-edgetx-sd", mode: "readwrite" });

    this.busy = true;
    this.slideDir = "none";
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.resetStepStates();
    const pickProg: FlashProgress = {
      stage: "connecting",
      percent: 4,
      detail: "Select your radio SD card drive (NO NAME or EDGETX)…",
      stepId: "verify_sd",
      stepPercent: 24,
    };
    this.progress = pickProg;
    this.syncStepStatesFromProgress(pickProg);
    this.render();
    try {
      const radioSpec = getSupportedBackpackRadio(this.radioId);
      const dirHandle = await pickerPromise;
      const bundle = await bundlePromise;
      const res = await installEdgeTXLuaToDirectory(
        dirHandle,
        bundle,
        (p) => {
          this.progress = p;
          this.syncStepStatesFromProgress(p);
          this.updateProgressDom();
        },
        radioSpec.screen
      );
      this.stopCreepTimer();
      const cleanedNote =
        res.staleRemoved > 0
          ? ` Removed ${res.staleRemoved} stale file${res.staleRemoved === 1 ? "" : "s"}.`
          : "";
      const screenLabel = radioSpec.screen === "mono" ? "Monochrome" : "Color";
      const deltaNote =
        res.filesUnchanged && res.filesUnchanged > 0
          ? res.filesUpdated === 0
            ? " (all files already up to date)"
            : ` (${res.filesUpdated} updated, ${res.filesUnchanged} unchanged)`
          : "";
      this.luaFailureCount = 0;
      this.lastSuccessMsg = `Installed ${res.filesWritten} ${screenLabel} files to ${res.targetPath}${deltaNote}.${cleanedNote}`;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        this.resetStepStates();
        this.progress = null;
      } else {
        this.markActiveStepsPausedOnFailure();
        this.luaFailureCount += 1;
        this.errorMsg = err instanceof Error ? err.message : String(err);
      }
    } finally {
      this.stopCreepTimer();
      this.busy = false;
      this.render();
    }
  }

  private async runDownloadLuaZip(): Promise<void> {
    this.busy = true;
    this.slideDir = "none";
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.progress = { stage: "connecting", percent: 30, detail: "Packaging SlapRF-EdgeTX.zip…" };
    this.render();
    try {
      const radioSpec = getSupportedBackpackRadio(this.radioId);
      const bundle = filterEdgeTXLuaBundleForScreen(await fetchEdgeTXLuaBundle(), radioSpec.screen);
      const zipName = radioSpec.screen === "mono" ? "SlapRF-EdgeTX-Mono.zip" : "SlapRF-EdgeTX-Color.zip";
      const zipBytes = buildEdgeTXLuaZip(bundle);
      triggerBrowserDownload(zipBytes, zipName, "application/zip");
      this.progress = { stage: "done", percent: 100, detail: `Downloaded ${zipName}.` };
      this.lastSuccessMsg = `Downloaded ${zipName} (${bundle.files.length} files). Extract it to the root of your radio SD card and delete any old .luac files under SCRIPTS/TOOLS/SlapRF*.`;
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private renderStepIndicatorHtml(status: RadioFlashStepStatus): string {
    if (status === "done") {
      return `<span class="rf-step-check" aria-hidden="true">${icons.check(12)}</span>`;
    }
    const liveCls = status === "active" && this.busy ? "is-live" : "";
    return `<span class="dot rf-step-dot ${liveCls}" aria-hidden="true"></span>`;
  }

  private formatStepValueText(snap: RadioFlashStepSnapshot): string {
    if (snap.status === "done") {
      return snap.badge || "100%";
    }
    if (snap.status === "active" || snap.status === "paused") {
      return `${Math.max(0, Math.min(100, Math.round(snap.percent)))}%`;
    }
    return "—";
  }

  private renderStepProgressRows(): string {
    const snapshots = this.buildStepSnapshots();
    return `
      <div class="rf-step-bars" data-rf-step-bars="1">
        ${snapshots
          .map((snap) => {
            const pctRound = Math.max(0, Math.min(100, Math.round(snap.percent)));
            const valText = this.formatStepValueText(snap);
            return `
              <div class="rf-step-row is-${snap.status}" data-rf-step-row="${snap.id}" data-rf-step-status="${snap.status}">
                <div class="rf-step-label-wrap">
                  <span class="rf-step-ind" data-rf-step-ind="${snap.id}">${this.renderStepIndicatorHtml(snap.status)}</span>
                  <span class="rf-step-label">${esc(snap.label)}</span>
                </div>
                <div
                  class="meter rf-step-meter"
                  role="progressbar"
                  aria-label="${esc(snap.label)}"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow="${pctRound}"
                  data-rf-step-meter="${snap.id}"
                >
                  <span class="meter-fill rf-step-fill" data-rf-step-fill="${snap.id}" style="width:${Math.max(0, Math.min(100, snap.percent)).toFixed(1)}%"></span>
                </div>
                <span class="mono rf-step-val" data-rf-step-val="${snap.id}">${esc(valText)}</span>
              </div>`;
          })
          .join("")}
      </div>`;
  }

  private updateProgressDom(): void {
    if (!this.progress) return;
    const pct = Math.max(0, Math.min(100, Math.round(this.progress.percent)));
    const statusEl = this.el.querySelector<HTMLElement>("[data-rf-prog-status]");
    const pctEl = this.el.querySelector<HTMLElement>("[data-rf-prog-pct]");
    const btnLabelEl = this.el.querySelector<HTMLElement>("[data-rf-flash-btn-label]");
    if (statusEl) statusEl.textContent = this.progress.detail;
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (btnLabelEl && this.busy) {
      btnLabelEl.textContent = this.target === "lua" ? `Installing… (${pct}%)` : `Flashing… (${pct}%)`;
    }

    for (const snap of this.buildStepSnapshots()) {
      const rowEl = this.el.querySelector<HTMLElement>(`[data-rf-step-row="${snap.id}"]`);
      const indEl = this.el.querySelector<HTMLElement>(`[data-rf-step-ind="${snap.id}"]`);
      const meterEl = this.el.querySelector<HTMLElement>(`[data-rf-step-meter="${snap.id}"]`);
      const fillEl = this.el.querySelector<HTMLElement>(`[data-rf-step-fill="${snap.id}"]`);
      const valEl = this.el.querySelector<HTMLElement>(`[data-rf-step-val="${snap.id}"]`);
      const pctRound = Math.max(0, Math.min(100, Math.round(snap.percent)));
      if (rowEl && rowEl.dataset.rfStepStatus !== snap.status) {
        rowEl.className = `rf-step-row is-${snap.status}`;
        rowEl.dataset.rfStepStatus = snap.status;
        if (indEl) indEl.innerHTML = this.renderStepIndicatorHtml(snap.status);
      }
      if (meterEl) meterEl.setAttribute("aria-valuenow", String(pctRound));
      if (fillEl) fillEl.style.width = `${Math.max(0, Math.min(100, snap.percent)).toFixed(1)}%`;
      if (valEl) valEl.textContent = this.formatStepValueText(snap);
    }
  }

  private renderStepper(): string {
    const steps = this.orderedSteps;
    const currentIndex = steps.findIndex((s) => s.id === this.step);
    const checkSvg = `<svg class="flasher-step-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4.5 12.5 9.5 17.5 19.5 7"/></svg>`;

    return `
      <div class="flasher-wizard-stepper" role="tablist" aria-label="Radio flasher steps">
        ${steps
          .map((s, idx) => {
            const isCurrent = idx === currentIndex;
            const isDone = idx < currentIndex;
            const stateCls = isCurrent ? "is-current" : isDone ? "is-done" : "is-upcoming";
            const badgeInner = isDone ? checkSvg : `<span class="flasher-step-digit">${idx + 1}</span>`;
            return `
              <button
                type="button"
                class="flasher-step-pill ${stateCls}"
                data-goto-step="${s.id}"
                ${this.busy ? "disabled" : ""}
                aria-current="${isCurrent ? "step" : "false"}"
              >
                <span class="flasher-step-circle">${badgeInner}</span>
                <span class="flasher-step-label-full">${esc(s.title)}</span>
                <span class="flasher-step-label-short">${esc(s.short)}</span>
              </button>`;
          })
          .join(`<span class="flasher-step-divider" aria-hidden="true"></span>`)}
      </div>`;
  }

  private renderFileIconSvg(ext: ".bin" | ".lua", arrowMarkerId: string): string {
    return `
      <defs>
        <marker id="${arrowMarkerId}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
          <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="currentColor" />
        </marker>
      </defs>
      <path d="M60 9h22l10 10v36a4 4 0 0 1-4 4H60a4 4 0 0 1-4-4V13a4 4 0 0 1 4-4Z" class="flasher-pic-node is-host-node" stroke-linejoin="round"/>
      <path d="M82 9v8a2.5 2.5 0 0 0 2.5 2.5H92" fill="none" stroke="var(--accent)" stroke-opacity="0.6" stroke-width="1.35" stroke-linejoin="round"/>
      <line x1="63" y1="22" x2="76" y2="22" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.5" stroke-linecap="round"/>
      <line x1="63" y1="27.5" x2="83" y2="27.5" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.5" stroke-linecap="round"/>
      <line x1="63" y1="33" x2="79" y2="33" stroke="currentColor" stroke-opacity="0.24" stroke-width="1.5" stroke-linecap="round"/>
      <text x="74" y="49.5" text-anchor="middle" class="flasher-pic-node-title is-host-title">${ext}</text>
      <line x1="103" y1="34" x2="155" y2="34" class="flasher-pic-link" marker-end="url(#${arrowMarkerId})" />`;
  }

  private renderBoxerShellSvg(): string {
    return `
      <g transform="translate(167, 7.2) scale(0.0555)">
        <!-- Boxer T-Antenna -->
        <rect x="490" y="54" width="44" height="36" rx="4" fill="var(--surface-2)" stroke="currentColor" stroke-opacity="0.55" stroke-width="20"/>
        <line x1="512" y1="-44" x2="512" y2="54" stroke="currentColor" stroke-opacity="0.65" stroke-width="24" stroke-linecap="round"/>
        <rect x="378" y="-76" width="268" height="34" rx="14" fill="var(--surface-2)" stroke="currentColor" stroke-opacity="0.72" stroke-width="22"/>
        <!-- Shoulder switches & S1/S2 pots -->
        <line x1="112" y1="168" x2="96" y2="124" stroke="currentColor" stroke-opacity="0.45" stroke-width="24" stroke-linecap="round"/>
        <line x1="222" y1="134" x2="210" y2="92" stroke="currentColor" stroke-opacity="0.45" stroke-width="22" stroke-linecap="round"/>
        <line x1="802" y1="134" x2="814" y2="92" stroke="currentColor" stroke-opacity="0.45" stroke-width="22" stroke-linecap="round"/>
        <line x1="912" y1="168" x2="928" y2="124" stroke="currentColor" stroke-opacity="0.45" stroke-width="24" stroke-linecap="round"/>
        <rect x="318" y="90" width="60" height="24" rx="8" fill="var(--surface-2)" stroke="currentColor" stroke-opacity="0.42" stroke-width="18"/>
        <rect x="646" y="90" width="60" height="24" rx="8" fill="var(--surface-2)" stroke="currentColor" stroke-opacity="0.42" stroke-width="18"/>
        <!-- Boxer chamfered outer body -->
        <path d="M35 280C36 214 50 180 94 154 158 118 252 104 336 95 424 90 600 90 688 95 774 104 868 118 930 154 974 180 988 214 989 280L990 636 984 808Q981 874 926 912 872 946 734 958H290Q152 946 98 912 43 874 40 808L34 636Z" fill="var(--surface-2)" stroke="currentColor" stroke-opacity="0.58" stroke-width="25" stroke-linejoin="round"/>
        <!-- Top Boxer badge recess -->
        <rect x="424" y="185" width="176" height="74" rx="18" fill="none" stroke="currentColor" stroke-opacity="0.24" stroke-width="18"/>
        <!-- Rectangular CNC gimbal frames with crosshairs (not round pupils) -->
        <rect x="116" y="305" width="210" height="210" rx="44" fill="none" stroke="currentColor" stroke-opacity="0.26" stroke-width="18"/>
        <line x1="184" y1="410" x2="258" y2="410" stroke="currentColor" stroke-opacity="0.24" stroke-width="16" stroke-linecap="round"/>
        <line x1="221" y1="373" x2="221" y2="447" stroke="currentColor" stroke-opacity="0.24" stroke-width="16" stroke-linecap="round"/>
        <rect x="698" y="305" width="210" height="210" rx="44" fill="none" stroke="currentColor" stroke-opacity="0.26" stroke-width="18"/>
        <line x1="766" y1="410" x2="840" y2="410" stroke="currentColor" stroke-opacity="0.24" stroke-width="16" stroke-linecap="round"/>
        <line x1="803" y1="373" x2="803" y2="447" stroke="currentColor" stroke-opacity="0.24" stroke-width="16" stroke-linecap="round"/>
        <!-- Boxer lower panel seam -->
        <path d="M42 622H161L276 686H748L863 622H982" fill="none" stroke="currentColor" stroke-opacity="0.26" stroke-width="18"/>
      </g>`;
  }

  private renderPictorialBackpack(): string {
    return `
      <svg class="flasher-pic-svg" viewBox="0 0 280 68" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        ${this.renderFileIconSvg(".bin", "rf-arrow-bp")}
        ${this.renderBoxerShellSvg()}
        <!-- Highlighted internal TX Backpack Wi-Fi chip inside Boxer -->
        <rect x="183.5" y="33.5" width="24" height="24" rx="5" fill="var(--bg)" fill-opacity="0.92"/>
        <line x1="190.5" y1="32" x2="190.5" y2="35.5" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="195.5" y1="32" x2="195.5" y2="35.5" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="200.5" y1="32" x2="200.5" y2="35.5" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="190.5" y1="55.5" x2="190.5" y2="59" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="195.5" y1="55.5" x2="195.5" y2="59" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="200.5" y1="55.5" x2="200.5" y2="59" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="182" y1="40.5" x2="185.5" y2="40.5" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="182" y1="45.5" x2="185.5" y2="45.5" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="182" y1="50.5" x2="185.5" y2="50.5" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="205.5" y1="40.5" x2="209" y2="40.5" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="205.5" y1="45.5" x2="209" y2="45.5" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <line x1="205.5" y1="50.5" x2="209" y2="50.5" stroke="var(--accent)" stroke-width="1.4" stroke-linecap="round"/>
        <rect x="185.5" y="35.5" width="20" height="20" rx="3.2" class="flasher-pic-node is-host-node"/>
        <path d="M190.5 44.8a7.2 7.2 0 0 1 10 0" stroke="var(--accent)" stroke-width="1.45" stroke-linecap="round"/>
        <path d="M192.8 47.8a4 4 0 0 1 5.4 0" stroke="var(--accent)" stroke-width="1.45" stroke-linecap="round"/>
        <circle cx="195.5" cy="50.6" r="1.25" fill="var(--accent)"/>
      </svg>`;
  }

  private renderPictorialLua(): string {
    return `
      <svg class="flasher-pic-svg" viewBox="0 0 280 68" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        ${this.renderFileIconSvg(".lua", "rf-arrow-lua")}
        ${this.renderBoxerShellSvg()}
        <!-- Highlighted SD Card inside Boxer -->
        <rect x="185" y="33" width="21" height="25" rx="4" fill="var(--bg)" fill-opacity="0.92"/>
        <path d="M189 35h10.5l5 5v14.5a2.5 2.5 0 0 1-2.5 2.5H189a2.5 2.5 0 0 1-2.5-2.5v-17A2.5 2.5 0 0 1 189 35Z" class="flasher-pic-node is-host-node" stroke-linejoin="round"/>
        <line x1="190.5" y1="38.8" x2="190.5" y2="43.5" stroke="var(--accent)" stroke-width="1.45" stroke-linecap="round"/>
        <line x1="194" y1="38.8" x2="194" y2="43.5" stroke="var(--accent)" stroke-width="1.45" stroke-linecap="round"/>
        <line x1="197.5" y1="38.8" x2="197.5" y2="43.5" stroke="var(--accent)" stroke-width="1.45" stroke-linecap="round"/>
        <rect x="189.8" y="47.5" width="11.4" height="6.2" rx="1.4" fill="var(--accent)" fill-opacity="0.18" stroke="var(--accent)" stroke-opacity="0.65" stroke-width="1"/>
      </svg>`;
  }

  private renderChooseStep(): string {
    const isBp = this.target === "backpack";
    const isLua = this.target === "lua";
    const total = this.orderedSteps.length;
    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">What are you flashing?</h3>
            <span class="note flasher-step-count">Step 1 of ${total}</span>
          </div>
          <p>Select whether you want to flash <strong>SlapRF Link radio firmware</strong> or install the <strong>EdgeTX Lua App</strong> onto your radio SD card.</p>
        </div>

        <div class="flasher-pictorial-grid" role="radiogroup" aria-label="Radio flash target">
          <button
            type="button"
            role="radio"
            aria-checked="${isBp}"
            class="flasher-pictorial-card ${isBp ? "is-active" : ""}"
            data-rf-action="pick-target"
            data-rf-target="backpack"
            ${this.busy ? "disabled" : ""}
          >
            <div class="flasher-pictorial-head">
              <span class="flasher-pictorial-title">1. Radio Firmware</span>
              <span class="badge ${isBp ? "tone-good" : ""}">Built-in ELRS</span>
            </div>
            <div class="flasher-pictorial-art">
              ${this.renderPictorialBackpack()}
            </div>
            <p class="flasher-pictorial-desc">
              Auto-detects your ExpressLRS version (<span class="mono">3.x</span> or <span class="mono">4.x</span>), preserves your binding phrase &amp; settings, and flashes SlapRF Link over USB.
            </p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked="${isLua}"
            class="flasher-pictorial-card ${isLua ? "is-active" : ""}"
            data-rf-action="pick-target"
            data-rf-target="lua"
            ${this.busy ? "disabled" : ""}
          >
            <div class="flasher-pictorial-head">
              <span class="flasher-pictorial-title">2. EdgeTX Lua App</span>
              <span class="badge ${isLua ? "tone-good" : ""}">SD Card</span>
            </div>
            <div class="flasher-pictorial-art">
              ${this.renderPictorialLua()}
            </div>
            <p class="flasher-pictorial-desc">
              Copies <span class="mono">SlapRF.lua</span> and all modules to <span class="mono">SCRIPTS/TOOLS/</span> on your radio SD card and clears old <span class="mono">.luac</span> files.
            </p>
          </button>
        </div>

        <div class="flasher-wizard-nav is-end">
          <button type="button" class="btn" data-wizard-next="1" data-rf-action="next" ${this.busy ? "disabled" : ""}>
            <span>Next</span>
            ${icons.chevronRight(15)}
          </button>
        </div>
      </div>`;
  }

  private renderRadioCarouselBody(): string {
    const filtered = filterSupportedBackpackRadios(this.radioFilter);
    if (filtered.length === 0) {
      return `<div class="empty rf-radio-empty">No matching radios found. Try searching by brand, model, or chip (<span class="mono">ESP8285</span> / <span class="mono">ESP32-C3</span>).</div>`;
    }

    const pageCount = Math.max(1, Math.ceil(filtered.length / RADIOS_PER_PAGE));
    const page = Math.max(0, Math.min(pageCount - 1, this.radioCarouselPage));
    this.radioCarouselPage = page;

    const pages: SupportedBackpackRadio[][] = [];
    for (let i = 0; i < filtered.length; i += RADIOS_PER_PAGE) {
      pages.push(filtered.slice(i, i + RADIOS_PER_PAGE));
    }

    const renderCard = (r: SupportedBackpackRadio, onActivePage: boolean) => {
      const active = r.id === this.radioId;
      return `
        <button
          type="button"
          role="radio"
          aria-checked="${active}"
          class="flasher-pictorial-card rf-radio-card ${active ? "is-active" : ""}"
          data-rf-action="pick-radio"
          data-rf-radio="${r.id}"
          ${!onActivePage ? 'tabindex="-1"' : ""}
          ${this.busy ? "disabled" : ""}
        >
          <div class="flasher-pictorial-head">
            <span class="flasher-pictorial-title">${esc(r.name)}</span>
            <span class="badge ${active ? "tone-good" : ""}">${esc(r.chipLabel)}</span>
          </div>
          <p class="flasher-pictorial-desc">${esc(r.screenNote)}</p>
        </button>`;
    };

    if (pageCount === 1) {
      return `
        <div class="rf-radio-grid" role="radiogroup" aria-label="EdgeTX radio model">
          ${pages[0].map((r) => renderCard(r, true)).join("")}
        </div>`;
    }

    return `
      <div class="flasher-device-carousel rf-radio-carousel" role="radiogroup" aria-label="EdgeTX radio model">
        <button
          type="button"
          class="flasher-carousel-chevron is-prev"
          data-rf-action="radio-page-prev"
          aria-label="Previous radios"
          title="Previous radios"
          ${page <= 0 ? "hidden" : ""}
          ${this.busy ? "disabled" : ""}
        >
          ${icons.chevronLeft(16)}
        </button>
        <div class="flasher-device-carousel-viewport">
          <div
            class="flasher-device-carousel-track rf-radio-carousel-track"
            data-rf-carousel-track="1"
            data-carousel-page="${page}"
            style="transform: translate3d(calc(${-page} * (100% + var(--carousel-gap))), 0, 0)"
          >
            ${pages
              .map(
                (items, idx) => `
                  <div class="rf-radio-grid flasher-device-carousel-page" data-rf-page-slot="${idx}" aria-hidden="${idx !== page}">
                    ${items.map((r) => renderCard(r, idx === page)).join("")}
                  </div>`
              )
              .join("")}
          </div>
        </div>
        <button
          type="button"
          class="flasher-carousel-chevron is-next"
          data-rf-action="radio-page-next"
          aria-label="More radios"
          title="More radios"
          ${page >= pageCount - 1 ? "hidden" : ""}
          ${this.busy ? "disabled" : ""}
        >
          ${icons.chevronRight(16)}
        </button>
      </div>
      <div class="rf-radio-pager">
        <div class="rf-radio-dots" role="navigation" aria-label="Radio pages">
          ${pages
            .map(
              (_items, idx) => `
                <button
                  type="button"
                  class="rf-radio-dot ${idx === page ? "is-active" : ""}"
                  data-rf-action="radio-page-goto"
                  data-rf-page="${idx}"
                  aria-label="Page ${idx + 1} of ${pageCount}"
                  aria-current="${idx === page ? "true" : "false"}"
                  ${this.busy ? "disabled" : ""}
                ></button>`
            )
            .join("")}
        </div>
        <span class="note rf-radio-page-meta" data-rf-page-meta="1">Page ${page + 1} of ${pageCount} · ${filtered.length} radios</span>
      </div>`;
  }

  private renderRadioStep(): string {
    if (!this.radioFilter) {
      const filtered = filterSupportedBackpackRadios("");
      const selectedPage = this.pageIndexForSelectedRadio(filtered);
      if (this.radioCarouselPage >= Math.ceil(filtered.length / RADIOS_PER_PAGE)) {
        this.radioCarouselPage = selectedPage;
      }
    }
    const hasFilter = this.radioFilter.length > 0;
    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">Which radio are you flashing?</h3>
            <span class="note flasher-step-count">Step 2 of 4</span>
          </div>
          <p>Select your EdgeTX radio so SlapRF chooses the matching backpack firmware (<span class="mono">ESP8285</span> or <span class="mono">ESP32-C3</span>).</p>
        </div>

        <div class="rf-radio-filter-wrap flasher-pass-wrap ai-key-pass-wrap ${hasFilter ? "has-clear" : ""}" data-rf-filter-wrap="1">
          <span class="rf-radio-filter-icon" aria-hidden="true">${icons.search(15)}</span>
          <input
            type="text"
            class="input rf-radio-filter-input"
            placeholder="Filter radios by brand, model, or chip (e.g. TX16S, Jumper, HelloRadio)"
            autocomplete="off"
            spellcheck="false"
            value="${esc(this.radioFilter)}"
            aria-label="Filter radios"
            data-rf-field="radio-filter"
            ${this.busy ? "disabled" : ""}
          />
          <div class="ai-key-inline-actions">
            <button
              type="button"
              class="ai-key-inline-btn ai-key-clear-btn"
              data-rf-action="clear-radio-filter"
              title="Clear filter"
              aria-label="Clear filter"
              ${hasFilter ? "" : "hidden"}
            >${icons.close(16)}</button>
          </div>
        </div>

        <div class="rf-radio-carousel-slot" data-rf-carousel-slot="1">
          ${this.renderRadioCarouselBody()}
        </div>

        <div class="flasher-wizard-nav">
          <button type="button" class="btn" data-wizard-prev="1" data-rf-action="back" ${this.busy ? "disabled" : ""}>
            ${icons.chevronLeft(15)}
            <span>Back</span>
          </button>
          <button type="button" class="btn" data-wizard-next="1" data-rf-action="next" ${this.busy ? "disabled" : ""}>
            <span>Next</span>
            ${icons.chevronRight(15)}
          </button>
        </div>
      </div>`;
  }

  private renderPrepareStep(): string {
    const spec = getSupportedBackpackRadio(this.radioId);
    const portHint =
      spec.vendor === "RadioMaster"
        ? " (the top USB-C port on RadioMaster radios)"
        : " (use the USB-C data port, not a charge-only port)";

    if (this.target === "lua") {
      return `
        <div class="flasher-wizard-body">
          <div class="flasher-wizard-intro">
            <div class="flasher-wizard-head">
              <h3 class="flasher-pane-title">Connect ${esc(spec.name)} in USB Storage (SD) mode</h3>
              <span class="note flasher-step-count">Step 3 of 4</span>
            </div>
            <p>Mount your EdgeTX radio's SD card so the browser can copy the ${spec.screen === "mono" ? "Monochrome" : "Color"} <span class="mono">SlapRF.lua</span> app to <span class="mono">SCRIPTS/TOOLS/</span>.</p>
          </div>

          <div class="flasher-tips" role="note" aria-label="SD card preparation steps">
            <div class="flasher-tips-head">${icons.info(14)}<span>Before continuing</span></div>
            <ul class="flasher-tips-list">
              <li><strong>Power on your EdgeTX radio.</strong></li>
              <li><strong>Connect your computer to the radio's USB-C data port</strong>${esc(portHint)}.</li>
              <li><strong>Select USB Storage (SD)</strong> on the radio screen and wait for <span class="mono">NO NAME</span> or <span class="mono">EDGETX</span> to mount.</li>
            </ul>
          </div>

          <div class="flasher-wizard-nav">
            <button type="button" class="btn" data-wizard-prev="1" data-rf-action="back" ${this.busy ? "disabled" : ""}>
              ${icons.chevronLeft(15)}
              <span>Back</span>
            </button>
            <button type="button" class="btn" data-wizard-next="1" data-rf-action="next" ${this.busy ? "disabled" : ""}>
              <span>Next</span>
              ${icons.chevronRight(15)}
            </button>
          </div>
        </div>`;
    }

    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">Connect ${esc(spec.name)}</h3>
            <span class="note flasher-step-count">Step 3 of 4</span>
          </div>
          <p>Connect your radio in <strong>USB Serial (VCP)</strong> mode. Your existing ExpressLRS binding phrase, model settings, and <span class="mono">3.x</span> / <span class="mono">4.x</span> receiver compatibility are preserved automatically.</p>
        </div>

        <div class="flasher-tips" role="note" aria-label="USB Serial preparation steps">
          <div class="flasher-tips-head">${icons.info(14)}<span>Before continuing</span></div>
          <ul class="flasher-tips-list">
            <li><strong>Use your radio's built-in ExpressLRS</strong> (not an external module).</li>
            <li><strong>Connect your computer to the radio's USB-C data port</strong>${esc(portHint)}.</li>
            <li><strong>Select USB Serial (VCP)</strong> on the radio screen.</li>
          </ul>
        </div>

        <div class="flasher-device-more-row rf-flash-options">
          <label class="flasher-show-other-toggle">
            <input
              type="checkbox"
              data-rf-field="save-backup"
              ${this.saveMainTxBackup ? "checked" : ""}
              ${this.busy ? "disabled" : ""}
            />
            <span>Save a backup copy of current ExpressLRS TX firmware (.bin) before updating</span>
          </label>
          <label class="flasher-show-other-toggle">
            <input
              type="checkbox"
              data-rf-field="force-main-tx"
              ${this.forceFlashMainTx ? "checked" : ""}
              ${this.busy ? "disabled" : ""}
            />
            <span>Re-flash ExpressLRS TX firmware even if already up to date</span>
          </label>
        </div>

        <div class="flasher-wizard-nav">
          <button type="button" class="btn" data-wizard-prev="1" data-rf-action="back" ${this.busy ? "disabled" : ""}>
            ${icons.chevronLeft(15)}
            <span>Back</span>
          </button>
          <button type="button" class="btn" data-wizard-next="1" data-rf-action="next" ${this.busy ? "disabled" : ""}>
            <span>Next</span>
            ${icons.chevronRight(15)}
          </button>
        </div>
      </div>`;
  }

  private async copyTerminalErrorLog(btn: HTMLElement): Promise<void> {
    const termWrap = btn.closest(".rf-recovery-term");
    const pre = termWrap?.querySelector<HTMLElement>("[data-rf-error-log]");
    const text = (pre?.textContent || this.lastRawError || this.errorMsg || "").trim();
    if (!text) return;

    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      } catch {
        // Ignore clipboard fallback errors.
      }
    }

    btn.classList.add("is-copied");
    btn.innerHTML = `${icons.check(12)}<span>Copied</span>`;
    if (this.copiedLogTimer !== null) {
      window.clearTimeout(this.copiedLogTimer);
    }
    this.copiedLogTimer = window.setTimeout(() => {
      this.copiedLogTimer = null;
      if (btn.isConnected) {
        btn.classList.remove("is-copied");
        btn.innerHTML = `${icons.copy(12)}<span>Copy</span>`;
      }
    }, 1800);
  }

  private renderTerminalErrorBox(logText: string): string {
    return `
      <div class="rf-recovery-term">
        <button
          type="button"
          class="rf-recovery-term-copy"
          data-rf-action="copy-error-log"
          title="Copy error log"
          aria-label="Copy error log"
        >
          ${icons.copy(12)}
          <span>Copy</span>
        </button>
        <pre class="rf-recovery-term-pre" data-rf-error-log="1">${esc(logText)}</pre>
      </div>`;
  }

  private buildFirmwareTerminalLog(plan: RadioFlashRecoveryPlan, spec: SupportedBackpackRadio, diag: Partial<RadioFlashDiagnostics>): string {
    const lines: string[] = [];
    const metaParts = [`radio=${spec.id}`, `phase=${plan.phase}`, `attempt=${plan.attemptNumber}`];
    if (diag.usbVidPid) metaParts.push(`usb=${diag.usbVidPid}`);
    if (diag.detectedElrsVersion) metaParts.push(`elrs=${diag.detectedElrsVersion}`);
    if (diag.stage2TransitionMethod && diag.stage2TransitionMethod !== "not_reached") {
      metaParts.push(`stage2=${diag.stage2TransitionMethod}`);
    }
    lines.push(`[flasher] ${metaParts.join(" ")}`);
    lines.push(`[error] ${(this.lastRawError || plan.technicalNote).trim()}`);
    if (diag.stage1CliSummary) {
      lines.push(`[cli] ${diag.stage1CliSummary}`);
    }
    return lines.join("\n");
  }

  private renderRecoveryCard(): string {
    const plan = this.recoveryPlan;
    if (!plan || this.busy || this.lastSuccessMsg) return "";

    const showUsbBadge = plan.needsUsbReplug && (this.lastFailedRawPort !== null || this.usbDisconnectedSinceFailure);
    const usbBadgeHtml = showUsbBadge
      ? this.usbDisconnectedSinceFailure
        ? `<span class="badge" data-rf-usb-state="unplugged">${icons.check(12)}<span>USB unplugged</span></span>`
        : `<span class="badge" data-rf-usb-state="connected">${icons.plugOff(12)}<span>Unplug USB first</span></span>`
      : "";

    const mainReadyHtml = plan.mainTxReadyBadge
      ? `<span class="badge" data-rf-main-tx-ready="1">${icons.check(12)}<span>Main TX updated</span></span>`
      : "";

    const spec = getSupportedBackpackRadio(this.radioId);
    const diagSnapshot: Partial<RadioFlashDiagnostics> = {
      ...(this.lastDiagnostics ?? {
        target: "backpack",
        radioId: this.radioId,
        saveMainTxBackup: this.saveMainTxBackup,
        forceFlashMainTx: this.forceFlashMainTx,
        fallbackElrsMajor: this.fallbackElrsMajor,
      }),
      usbDisconnectedSinceFailure: this.usbDisconnectedSinceFailure,
    };
    const bugReportUrl = plan.recommendBugReport
      ? buildRadioFlashBugReportUrl({
          radio: spec,
          diagnostics: diagSnapshot,
          memory: this.attemptMemory,
          phase: plan.phase,
          rawError: this.lastRawError || plan.technicalNote,
        })
      : "";

    return `
      <div class="rf-recovery-card is-${plan.tone}" role="alert" data-rf-recovery="1" data-rf-phase="${plan.phase}" data-rf-attempt="${plan.attemptNumber}">
        <div class="rf-recovery-head">
          <div class="rf-recovery-title-wrap">
            <span class="rf-recovery-icon" aria-hidden="true">${icons.info(15)}</span>
            <strong class="rf-recovery-title">${esc(plan.headline)}</strong>
          </div>
          <div class="rf-recovery-badges">
            ${mainReadyHtml}
            ${usbBadgeHtml}
            <span class="badge">Attempt ${plan.attemptNumber}</span>
          </div>
        </div>

        <ol class="rf-recovery-steps">
          ${plan.steps.map((s) => `<li>${esc(s)}</li>`).join("")}
        </ol>

        ${this.renderTerminalErrorBox(this.buildFirmwareTerminalLog(plan, spec, diagSnapshot))}

        ${
          plan.recommendWifiOta || plan.recommendChangeRadio || plan.recommendBugReport
            ? `<div class="rf-recovery-actions">
                 ${
                   plan.recommendChangeRadio
                     ? `<button type="button" class="btn btn-sm" data-rf-action="change-radio">
                          <span>Change Radio</span>
                        </button>`
                     : ""
                 }
                 ${
                   plan.recommendWifiOta
                     ? `<button type="button" class="btn btn-sm" data-rf-action="download-backpack-bin">
                          ${icons.wifi(13)}
                          <span>Download Backpack .bin</span>
                        </button>`
                     : ""
                 }
                 ${
                   plan.recommendBugReport
                     ? `<a class="btn btn-sm" href="${esc(SLAPRF_DISCORD_INVITE_URL)}" target="_blank" rel="noopener noreferrer" data-rf-discord="1">
                          ${icons.discord(13)}
                          <span>Join Discord</span>
                        </a>
                        <a class="btn btn-sm" href="${esc(bugReportUrl)}" target="_blank" rel="noopener noreferrer" data-rf-bug-report="1">
                          ${icons.bug(13)}
                          <span>Report Bug</span>
                        </a>`
                     : ""
                 }
               </div>`
            : ""
        }
      </div>`;
  }

  private renderExecuteStep(): string {
    const pct = this.progress ? Math.max(0, Math.min(100, Math.round(this.progress.percent))) : 0;

    if (this.target === "backpack") {
      const spec = getSupportedBackpackRadio(this.radioId);
      const webSerialOk = hasBrowserWebSerial();
      const mem = this.attemptMemory;
      const prevMainReady = !this.forceFlashMainTx && (mem.mainTxReady || this.recoveryPlan?.mainTxReadyBadge);
      const txSummaryLabel = this.forceFlashMainTx
        ? "Force re-flash (3.x / 4.x)"
        : prevMainReady
          ? "Ready (auto-skip)"
          : "Auto-detect 3.x / 4.x";
      const hasPriorFailure = Boolean(this.recoveryPlan) || mem.consecutiveFailures > 0;
      const statusText = this.busy
        ? this.progress?.detail || `Flashing ${spec.name}…`
        : this.lastSuccessMsg
          ? this.lastSuccessMsg
          : this.recoveryPlan
            ? `Attempt ${this.recoveryPlan.attemptNumber} paused. Follow the steps below, then click Retry Flash.`
            : prevMainReady
              ? `Main ExpressLRS TX already updated. Ready to flash ${spec.chipLabel} backpack on ${spec.name}.`
              : `Ready to flash SlapRF Link on ${spec.name}.`;

      return `
        <div class="flasher-wizard-body">
          <div class="flasher-wizard-intro">
            <div class="flasher-wizard-head">
              <h3 class="flasher-pane-title">Flash SlapRF Link</h3>
              <span class="note flasher-step-count">Step 4 of 4</span>
            </div>
            <p>Click <strong>${hasPriorFailure ? "Retry Flash" : "Flash Radio"}</strong> below and select your radio's USB Serial port. SlapRF updates both your built-in ExpressLRS TX and <span class="mono">${esc(spec.chipLabel)}</span> backpack chips in one pass while preserving your binding phrase and settings.</p>
          </div>

          <div class="flasher-summary-grid">
            <div class="flasher-summary-cell">
              <span class="flasher-summary-label">Radio</span>
              <strong class="flasher-summary-value">${esc(spec.name)}</strong>
            </div>
            <div class="flasher-summary-cell">
              <span class="flasher-summary-label">Backpack Chip</span>
              <span class="flasher-summary-value"><span class="badge tone-good">${esc(spec.chipLabel)}</span></span>
            </div>
            <div class="flasher-summary-cell">
              <span class="flasher-summary-label">ExpressLRS TX</span>
              <span class="flasher-summary-value" data-rf-tx-summary="1">${esc(txSummaryLabel)}</span>
            </div>
            <div class="flasher-summary-cell">
              <span class="flasher-summary-label">Binding Phrase</span>
              <span class="flasher-summary-value">Preserved automatically</span>
            </div>
          </div>

          <div class="flasher-progress ${this.busy ? "is-flashing" : ""} ${this.lastSuccessMsg && !this.busy ? "is-complete" : ""}">
            <div class="flasher-progress-top">
              <span class="flasher-progress-status" data-rf-prog-status="1">${esc(statusText)}</span>
              <span class="mono flasher-progress-pct" data-rf-prog-pct="1">${pct}%</span>
            </div>
            ${this.renderStepProgressRows()}
            <div class="flasher-progress-foot">
              <span class="note">One-shot USB flash, or download backpack .bin to update an existing install over Wi-Fi</span>
              <div class="flasher-progress-foot-actions">
                <button
                  type="button"
                  class="btn btn-sm btn-ghost"
                  data-rf-action="download-backpack-bin"
                  ${this.busy ? "disabled" : ""}
                >
                  <span>Download .bin</span>
                </button>
              </div>
            </div>
          </div>

          ${this.renderRecoveryCard()}

          ${!webSerialOk ? `<p class="note">${FLASHER_NEEDS_WEBSERIAL}</p>` : ""}

          <div class="flasher-wizard-nav">
            <button type="button" class="btn" data-wizard-prev="1" data-rf-action="back" ${this.busy ? "disabled" : ""}>
              ${icons.chevronLeft(15)}
              <span>Back</span>
            </button>
            ${
              this.lastSuccessMsg && !this.busy
                ? `<button type="button" class="btn flasher-btn-flash" data-rf-action="finish">
                     ${icons.check(15)}
                     <span>Finish</span>
                   </button>`
                : `<button type="button" class="btn flasher-btn-flash" data-rf-action="flash-backpack" ${this.busy || !webSerialOk ? "disabled" : ""}>
                     <span class="flasher-zap-icon">${hasPriorFailure ? icons.reset(15) : icons.zap(15)}</span>
                     <span data-rf-flash-btn-label="1">${this.busy ? `Flashing… (${pct}%)` : hasPriorFailure ? "Retry Flash" : "Flash Radio"}</span>
                   </button>`
            }
          </div>
        </div>`;
    }

    const spec = getSupportedBackpackRadio(this.radioId);
    const canPickDir = supportsDirectoryPicker();
    const statusText = this.busy
      ? this.progress?.detail || "Installing EdgeTX Lua scripts…"
      : this.lastSuccessMsg
        ? this.lastSuccessMsg
        : `Ready to install ${spec.screen === "mono" ? "Monochrome" : "Color"} SlapRF.lua onto ${spec.name}.`;

    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">Install Lua App</h3>
            <span class="note flasher-step-count">Step 4 of 4</span>
          </div>
          <p>Click <strong>Install Lua App</strong> below and select your radio's mounted SD card drive.</p>
        </div>

        <div class="flasher-summary-grid">
          <div class="flasher-summary-cell">
            <span class="flasher-summary-label">Destination</span>
            <strong class="flasher-summary-value mono">SCRIPTS/TOOLS/SlapRF.lua</strong>
          </div>
          <div class="flasher-summary-cell">
            <span class="flasher-summary-label">Modules</span>
            <span class="flasher-summary-value mono">SCRIPTS/TOOLS/SlapRF/</span>
          </div>
          <div class="flasher-summary-cell">
            <span class="flasher-summary-label">Cleanup</span>
            <span class="flasher-summary-value"><span class="badge tone-good">Auto-clears .luac</span></span>
          </div>
          <div class="flasher-summary-cell">
            <span class="flasher-summary-label">After Install</span>
            <span class="flasher-summary-value">Eject &amp; reboot radio</span>
          </div>
        </div>

        <div class="flasher-progress ${this.busy ? "is-flashing" : ""} ${this.lastSuccessMsg && !this.busy ? "is-complete" : ""}">
          <div class="flasher-progress-top">
            <span class="flasher-progress-status" data-rf-prog-status="1">${esc(statusText)}</span>
            <span class="mono flasher-progress-pct" data-rf-prog-pct="1">${pct}%</span>
          </div>
          ${this.renderStepProgressRows()}
          <div class="flasher-progress-foot">
            <span class="note">Copies straight to your SD card, or download a .zip archive to extract manually</span>
            <div class="flasher-progress-foot-actions">
              <button
                type="button"
                class="btn btn-sm btn-ghost"
                data-rf-action="download-lua-zip"
                ${this.busy ? "disabled" : ""}
              >
                <span>Download .zip</span>
              </button>
            </div>
          </div>
        </div>

        ${
          this.lastSuccessMsg && !this.busy
            ? `<div class="flasher-tips" role="note" aria-label="Next steps after installing Lua app">
                 <div class="flasher-tips-head">${icons.info(14)}<span>Next steps</span></div>
                 <ul class="flasher-tips-list">
                   <li><strong>Safely eject</strong> the mounted radio drive(s) from your computer.</li>
                   <li><strong>Unplug USB and reboot your radio</strong> (power off, then power back on).</li>
                   <li>Open <strong>SYS &rarr; Tools &rarr; SlapRF Link</strong>.</li>
                 </ul>
               </div>`
            : ""
        }

        ${
          this.errorMsg && !this.busy && this.target === "lua" && this.luaFailureCount >= 2
            ? (() => {
                const luaBugUrl = buildRadioFlashBugReportUrl({
                  radio: spec,
                  diagnostics: {
                    target: "lua",
                    radioId: this.radioId,
                    lastProgressPercent: pct,
                    lastProgressDetail: this.progress?.detail ?? null,
                  },
                  memory: { consecutiveFailures: this.luaFailureCount, samePhaseFailures: this.luaFailureCount },
                  phase: "lua_sd_install",
                  rawError: this.errorMsg,
                });
                return `<div class="rf-recovery-card is-warn" role="alert" data-rf-lua-recovery="1">
                 <div class="rf-recovery-head">
                   <div class="rf-recovery-title-wrap">
                     <span class="rf-recovery-icon" aria-hidden="true">${icons.info(15)}</span>
                     <strong class="rf-recovery-title">SD folder write failed ${this.luaFailureCount} times: use the .zip archive instead</strong>
                   </div>
                   <div class="rf-recovery-badges">
                     <span class="badge">Attempt ${this.luaFailureCount}</span>
                   </div>
                 </div>
                 <ol class="rf-recovery-steps">
                   <li>Make sure you selected the SD card drive (<span class="mono">NO NAME</span> or <span class="mono">EDGETX</span>), not the radio's read-only firmware drive (<span class="mono">RM TX16S</span>).</li>
                   <li>Or click <strong>Download .zip</strong> below and extract it directly onto the root of your SD card.</li>
                 </ol>
                 ${this.renderTerminalErrorBox(`[flasher] radio=${spec.id} target=lua_sd attempt=${this.luaFailureCount}\n[error] ${this.errorMsg}`)}
                 <div class="rf-recovery-actions">
                   <button type="button" class="btn btn-sm" data-rf-action="download-lua-zip">
                     ${icons.download(13)}
                     <span>Download .zip</span>
                   </button>
                   <a class="btn btn-sm" href="${esc(SLAPRF_DISCORD_INVITE_URL)}" target="_blank" rel="noopener noreferrer" data-rf-discord="1">
                     ${icons.discord(13)}
                     <span>Join Discord</span>
                   </a>
                   <a class="btn btn-sm" href="${esc(luaBugUrl)}" target="_blank" rel="noopener noreferrer" data-rf-bug-report="1">
                     ${icons.bug(13)}
                     <span>Report Bug</span>
                   </a>
                 </div>
               </div>`;
              })()
            : ""
        }

        <div class="flasher-wizard-nav">
          <button type="button" class="btn" data-wizard-prev="1" data-rf-action="back" ${this.busy ? "disabled" : ""}>
            ${icons.chevronLeft(15)}
            <span>Back</span>
          </button>
          ${
            this.lastSuccessMsg && !this.busy
              ? `<button type="button" class="btn flasher-btn-flash" data-rf-action="finish">
                   ${icons.check(15)}
                   <span>Finish</span>
                 </button>`
              : canPickDir
                ? `<button type="button" class="btn flasher-btn-flash" data-rf-action="install-lua-sd" ${this.busy ? "disabled" : ""}>
                     <span class="flasher-zap-icon">${icons.download(15)}</span>
                     <span data-rf-flash-btn-label="1">${this.busy ? `Installing… (${pct}%)` : "Install Lua App"}</span>
                   </button>`
                : `<button type="button" class="btn flasher-btn-flash" data-rf-action="download-lua-zip" ${this.busy ? "disabled" : ""}>
                     <span class="flasher-zap-icon">${icons.download(15)}</span>
                     <span>${this.busy ? "Packaging…" : "Download SlapRF-EdgeTX.zip"}</span>
                   </button>`
          }
        </div>
      </div>`;
  }

  private render(): void {
    const animClass =
      this.slideDir === "next"
        ? "is-slide-next"
        : this.slideDir === "prev"
          ? "is-slide-prev"
          : "";

    let stepContent = "";
    switch (this.step) {
      case "choose":
        stepContent = this.renderChooseStep();
        break;
      case "radio":
        stepContent = this.renderRadioStep();
        break;
      case "prepare":
        stepContent = this.renderPrepareStep();
        break;
      case "execute":
        stepContent = this.renderExecuteStep();
        break;
    }

    this.el.innerHTML = `
      <div class="flasher flasher-wizard">
        ${this.renderStepper()}

        <div class="flasher-wizard-viewport">
          <div class="flasher-wizard-stage ${animClass}">
            ${stepContent}
          </div>
        </div>

        ${this.errorMsg && !this.busy && !(this.target === "lua" && this.luaFailureCount >= 2) ? `<div class="flasher-banner is-err">${esc(this.errorMsg)}</div>` : ""}
      </div>`;
  }
}
