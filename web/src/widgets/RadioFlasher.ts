import { Component } from "../core/component";
import { formatElrsUidColon, parseOrDeriveElrsUid } from "../core/elrs_uid";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { FlashProgress } from "../services/esp_flasher";
import { FLASHER_NEEDS_WEBSERIAL, hasBrowserWebSerial } from "../services/esptool_flasher";
import {
  DirectoryHandleLike,
  SUPPORTED_BACKPACK_RADIOS,
  SupportedBackpackRadio,
  SupportedRadioId,
  appendBackpackConfigTail,
  buildEdgeTXLuaZip,
  extractBackpackOtaAppImage,
  fetchEdgeTXLuaBundle,
  fetchRadioBackpackBin,
  filterSupportedBackpackRadios,
  flashRadioBackpackWithEsptool,
  getSupportedBackpackRadio,
  installEdgeTXLuaToDirectory,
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
  private bindingPhrase = "";
  private showPhrase = false;

  private busy = false;
  private progress: FlashProgress | null = null;
  private errorMsg: string | null = null;
  private lastSuccessMsg: string | null = null;
  private onFinish?: () => void;

  constructor(el: HTMLElement, initialTarget?: RadioFlashTarget, onFinish?: () => void) {
    super(el);
    this.onFinish = onFinish;
    if (initialTarget === "backpack") {
      this.target = "backpack";
      this.step = "radio";
    } else if (initialTarget === "lua") {
      this.target = "lua";
      this.step = "prepare";
    }
    this.bindDelegatedEvents();
    this.render();
  }

  public isBusy(): boolean {
    return this.busy;
  }

  public setTarget(target?: RadioFlashTarget): void {
    if (this.busy) return;
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.progress = null;
    this.slideDir = "none";
    if (target === "backpack") {
      this.target = "backpack";
      this.step = "radio";
    } else if (target === "lua") {
      this.target = "lua";
      this.step = "prepare";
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
    this.errorMsg = null;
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
          this.errorMsg = null;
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
          this.goToStep("prepare");
        }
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
      if (action === "toggle-phrase") {
        this.showPhrase = !this.showPhrase;
        const input = this.el.querySelector<HTMLInputElement>('[data-rf-field="phrase"]');
        const btn = this.el.querySelector<HTMLButtonElement>('[data-rf-action="toggle-phrase"]');
        if (input && btn) {
          input.classList.toggle("is-masked-key", !this.showPhrase);
          btn.innerHTML = this.showPhrase ? icons.eyeOff(15) : icons.eye(15);
          const lbl = this.showPhrase ? "Hide" : "Show";
          btn.title = lbl;
          btn.setAttribute("aria-label", lbl);
        } else {
          this.slideDir = "none";
          this.render();
        }
        return;
      }
      if (action === "clear-phrase") {
        this.bindingPhrase = "";
        const input = this.el.querySelector<HTMLInputElement>('[data-rf-field="phrase"]');
        const wrap = input?.closest<HTMLElement>(".ai-key-pass-wrap");
        if (input) {
          input.value = "";
          wrap?.classList.remove("has-clear", "has-two-actions");
          this.syncInlinePhrasePreview();
          input.focus();
        } else {
          this.slideDir = "none";
          this.render();
        }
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
      if (input.dataset.rfField === "phrase") {
        this.bindingPhrase = input.value;
        this.syncInlinePhrasePreview();
        return;
      }
      if (input.dataset.rfField === "radio-filter") {
        this.radioFilter = input.value;
        this.radioCarouselPage = 0;
        this.syncRadioFilterDom();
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

  private syncInlinePhrasePreview(): void {
    const clr = this.el.querySelector<HTMLElement>('[data-rf-action="clear-phrase"]');
    if (clr) {
      clr.hidden = !this.bindingPhrase;
      const wrap = clr.closest<HTMLElement>(".ai-key-pass-wrap");
      wrap?.classList.toggle("has-clear", Boolean(this.bindingPhrase));
      wrap?.classList.toggle("has-two-actions", Boolean(this.bindingPhrase));
    }
    const hint = this.el.querySelector<HTMLElement>("[data-rf-uid-hint]");
    if (!hint) return;
    const trimmed = this.bindingPhrase.trim();
    if (!trimmed) {
      hint.textContent = "Leave blank to sync from your radio later.";
      return;
    }
    const derived = parseOrDeriveElrsUid(trimmed);
    hint.textContent = derived.uid
      ? `Derived UID: ${formatElrsUidColon(derived.uid)} · Written to flash on first boot.`
      : "Enter your ExpressLRS binding phrase or 12-character hex UID.";
  }

  private async runFlashBackpack(): Promise<void> {
    const spec = getSupportedBackpackRadio(this.radioId);
    this.busy = true;
    this.slideDir = "none";
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.progress = { stage: "connecting", percent: 2, detail: `Preparing ${spec.chipLabel} backpack flasher…` };
    this.render();
    try {
      const res = await flashRadioBackpackWithEsptool(
        {
          radioId: this.radioId,
          bindingPhrase: this.bindingPhrase,
        },
        (p) => {
          this.progress = p;
          this.updateProgressDom();
        }
      );
      this.lastSuccessMsg = `Flashed ${Math.round(res.bytesWritten / 1024)} KB to ${res.chipName}. Unplug USB and reboot your radio.`;
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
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
    this.progress = { stage: "connecting", percent: 25, detail: `Building ${spec.chipLabel} backpack image…` };
    this.render();
    try {
      const base = await fetchRadioBackpackBin(this.radioId);
      const otaApp = extractBackpackOtaAppImage(base, spec.chip);
      const image = appendBackpackConfigTail(otaApp, { bindingPhrase: this.bindingPhrase });
      const dlName = spec.chip === "esp32c3" ? "slaprf-radio-link-backpack-c3-ota.bin" : spec.imageName;
      triggerBrowserDownload(image, dlName);
      this.progress = { stage: "done", percent: 100, detail: `Downloaded ${dlName}.` };
      this.lastSuccessMsg = `Downloaded ${dlName} (${Math.round(image.length / 1024)} KB). Upload it in the backpack web portal at http://10.0.0.1 or http://elrs_txbp.local.`;
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async runInstallLuaToSd(): Promise<void> {
    this.busy = true;
    this.slideDir = "none";
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.progress = { stage: "connecting", percent: 3, detail: "Downloading SlapRF.lua bundle…" };
    this.render();
    try {
      const bundle = await fetchEdgeTXLuaBundle();
      this.progress = { stage: "connecting", percent: 10, detail: "Select your radio SD card drive (NO NAME or EDGETX)…" };
      this.updateProgressDom();
      const picker = (window as unknown as {
        showDirectoryPicker: (opts?: { mode?: "read" | "readwrite" }) => Promise<DirectoryHandleLike>;
      }).showDirectoryPicker;
      const dirHandle = await picker({ mode: "readwrite" });
      const res = await installEdgeTXLuaToDirectory(dirHandle, bundle, (p) => {
        this.progress = p;
        this.updateProgressDom();
      });
      const cleanedNote =
        res.staleRemoved > 0
          ? ` Removed ${res.staleRemoved} stale .luac/._* file${res.staleRemoved === 1 ? "" : "s"}.`
          : "";
      this.lastSuccessMsg = `Installed ${res.filesWritten} Lua files to ${res.targetPath}.${cleanedNote}`;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        this.progress = null;
      } else {
        this.errorMsg = err instanceof Error ? err.message : String(err);
      }
    } finally {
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
      const bundle = await fetchEdgeTXLuaBundle();
      const zipBytes = buildEdgeTXLuaZip(bundle);
      triggerBrowserDownload(zipBytes, "SlapRF-EdgeTX.zip", "application/zip");
      this.progress = { stage: "done", percent: 100, detail: "Downloaded SlapRF-EdgeTX.zip." };
      this.lastSuccessMsg = `Downloaded SlapRF-EdgeTX.zip (${bundle.files.length} files). Extract it to the root of your radio SD card and delete any old SlapRF*.luac files.`;
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private updateProgressDom(): void {
    if (!this.progress) return;
    const statusEl = this.el.querySelector<HTMLElement>("[data-rf-prog-status]");
    const pctEl = this.el.querySelector<HTMLElement>("[data-rf-prog-pct]");
    const barEl = this.el.querySelector<HTMLElement>("[data-rf-prog-bar]");
    if (statusEl) statusEl.textContent = this.progress.detail;
    if (pctEl) pctEl.textContent = `${Math.round(this.progress.percent)}%`;
    if (barEl) barEl.style.width = `${Math.max(0, Math.min(100, this.progress.percent))}%`;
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
          <p>Select whether you want to flash your radio's built-in <strong>ExpressLRS TX Backpack</strong> or install the <strong>EdgeTX Lua App</strong> onto your radio SD card.</p>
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
              <span class="flasher-pictorial-title">1. TX Backpack</span>
              <span class="badge ${isBp ? "tone-good" : ""}">Built-in ELRS</span>
            </div>
            <div class="flasher-pictorial-art">
              ${this.renderPictorialBackpack()}
            </div>
            <p class="flasher-pictorial-desc">
              Flashes SlapRF Link firmware onto your radio's built-in ExpressLRS Wi-Fi backpack over USB.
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
    if (this.target === "lua") {
      return `
        <div class="flasher-wizard-body">
          <div class="flasher-wizard-intro">
            <div class="flasher-wizard-head">
              <h3 class="flasher-pane-title">Connect radio in USB Storage (SD) mode</h3>
              <span class="note flasher-step-count">Step 2 of 3</span>
            </div>
            <p>Mount your EdgeTX radio's SD card so the browser can copy <span class="mono">SlapRF.lua</span> and its modules directly to <span class="mono">SCRIPTS/TOOLS/</span>.</p>
          </div>

          <div class="flasher-tips" role="note" aria-label="SD card preparation steps">
            <div class="flasher-tips-head">${icons.info(14)}<span>Before continuing</span></div>
            <ul class="flasher-tips-list">
              <li><strong>Power on your EdgeTX radio.</strong></li>
              <li><strong>Connect your computer to the radio's USB-C data port</strong> (use the data port, not a charge-only port).</li>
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

    const spec = getSupportedBackpackRadio(this.radioId);
    const derived = this.bindingPhrase.trim() ? parseOrDeriveElrsUid(this.bindingPhrase.trim()) : null;
    const uidHint = derived?.uid
      ? `Derived UID: ${formatElrsUidColon(derived.uid)} · Written to flash on first boot.`
      : "Leave blank to sync from your radio later.";

    const portHint =
      spec.vendor === "RadioMaster"
        ? " (the top USB-C port on RadioMaster radios)"
        : " (use the USB-C data port, not a charge-only port)";

    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">Connect ${esc(spec.name)}</h3>
            <span class="note flasher-step-count">Step 3 of 4</span>
          </div>
          <p>Connect your radio in <strong>USB Serial (VCP)</strong> mode and optionally enter your ExpressLRS binding phrase.</p>
        </div>

        <div class="flasher-tips" role="note" aria-label="USB Serial preparation steps">
          <div class="flasher-tips-head">${icons.info(14)}<span>Before continuing</span></div>
          <ul class="flasher-tips-list">
            <li><strong>Use your radio's built-in ExpressLRS</strong> (not an external module).</li>
            <li><strong>Connect your computer to the radio's USB-C data port</strong>${esc(portHint)}.</li>
            <li><strong>Select USB Serial (VCP)</strong> on the radio screen.</li>
          </ul>
        </div>

        <div class="flasher-field">
          <label class="flasher-field-label" for="rfPhraseIn">ExpressLRS binding phrase (optional)</label>
          <div class="flasher-pass-wrap ai-key-pass-wrap ${this.bindingPhrase ? "has-clear has-two-actions" : ""}">
            <input
              id="rfPhraseIn"
              type="text"
              class="input flasher-pass-input mono${!this.showPhrase ? " is-masked-key" : ""}"
              placeholder="Your ELRS binding phrase"
              autocomplete="off"
              autocapitalize="off"
              autocorrect="off"
              spellcheck="false"
              data-lpignore="true"
              data-1p-ignore="true"
              value="${esc(this.bindingPhrase)}"
              data-rf-field="phrase"
            />
            <div class="ai-key-inline-actions">
              <button type="button" class="ai-key-inline-btn ai-key-clear-btn" data-rf-action="clear-phrase" title="Clear" aria-label="Clear" ${this.bindingPhrase ? "" : "hidden"}>${icons.close(14)}</button>
              <button type="button" class="ai-key-inline-btn" data-rf-action="toggle-phrase" title="${this.showPhrase ? "Hide" : "Show"}" aria-label="${this.showPhrase ? "Hide" : "Show"}">${this.showPhrase ? icons.eyeOff(15) : icons.eye(15)}</button>
            </div>
          </div>
          <span class="flasher-field-help mono" data-rf-uid-hint="1">${esc(uidHint)}</span>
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

  private renderExecuteStep(): string {
    const pct = this.progress ? Math.max(0, Math.min(100, Math.round(this.progress.percent))) : 0;

    if (this.target === "backpack") {
      const spec = getSupportedBackpackRadio(this.radioId);
      const webSerialOk = hasBrowserWebSerial();
      const derived = this.bindingPhrase.trim() ? parseOrDeriveElrsUid(this.bindingPhrase.trim()) : null;
      const statusText = this.busy
        ? this.progress?.detail || `Flashing ${spec.chipLabel} backpack…`
        : this.lastSuccessMsg
          ? this.lastSuccessMsg
          : `Ready to flash ${spec.chipLabel} TX Backpack on ${spec.name}.`;

      return `
        <div class="flasher-wizard-body">
          <div class="flasher-wizard-intro">
            <div class="flasher-wizard-head">
              <h3 class="flasher-pane-title">Flash TX Backpack</h3>
              <span class="note flasher-step-count">Step 4 of 4</span>
            </div>
            <p>Review your settings below, then click <strong>Flash TX Backpack</strong> to select your radio's USB port.</p>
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
              <span class="flasher-summary-label">Connection</span>
              <span class="flasher-summary-value">USB Serial (VCP)</span>
            </div>
            <div class="flasher-summary-cell">
              <span class="flasher-summary-label">ELRS UID</span>
              <span class="flasher-summary-value">${derived?.uid ? "Baked in on boot" : "Sync on radio later"}</span>
            </div>
          </div>

          <div class="flasher-progress ${this.busy ? "is-flashing" : ""} ${this.lastSuccessMsg && !this.busy ? "is-complete" : ""}">
            <div class="flasher-progress-top">
              <span class="flasher-progress-status" data-rf-prog-status="1">${esc(statusText)}</span>
              <span class="mono flasher-progress-pct" data-rf-prog-pct="1">${pct}%</span>
            </div>
            <div class="meter flasher-meter">
              <span class="meter-fill ${this.lastSuccessMsg && !this.busy ? "tone-good" : ""}" data-rf-prog-bar="1" style="width:${pct}%"></span>
            </div>
            <div class="flasher-progress-foot">
              <span class="note">Flashes over USB Serial (VCP), or download the .bin image for wireless OTA</span>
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
                     <span class="flasher-zap-icon">${icons.zap(15)}</span>
                     <span>${this.busy ? `Flashing… (${pct}%)` : "Flash TX Backpack"}</span>
                   </button>`
            }
          </div>
        </div>`;
    }

    const canPickDir = supportsDirectoryPicker();
    const statusText = this.busy
      ? this.progress?.detail || "Installing EdgeTX Lua scripts…"
      : this.lastSuccessMsg
        ? this.lastSuccessMsg
        : "Ready to install SlapRF.lua onto your radio SD card.";

    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">Install EdgeTX Lua App</h3>
            <span class="note flasher-step-count">Step 3 of 3</span>
          </div>
          <p>Select your mounted radio SD card drive to copy <span class="mono">SlapRF.lua</span> and clean up old bytecode files.</p>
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
          <div class="meter flasher-meter">
            <span class="meter-fill ${this.lastSuccessMsg && !this.busy ? "tone-good" : ""}" data-rf-prog-bar="1" style="width:${pct}%"></span>
          </div>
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
                     <span>${this.busy ? `Installing… (${pct}%)` : "Select SD Card & Install"}</span>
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

        ${this.errorMsg && !this.busy ? `<div class="flasher-banner is-err">${esc(this.errorMsg)}</div>` : ""}
      </div>`;
  }
}
