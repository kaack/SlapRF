import { Component } from "../core/component";
import { formatElrsUidColon, parseOrDeriveElrsUid } from "../core/elrs_uid";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { FlashProgress } from "../services/esp_flasher";
import { FLASHER_NEEDS_WEBSERIAL, hasBrowserWebSerial } from "../services/esptool_flasher";
import {
  BackpackConnectionMode,
  DirectoryHandleLike,
  RADIO_BACKPACK_IMAGE_NAME,
  appendBackpackConfigTail,
  buildEdgeTXLuaZip,
  fetchEdgeTXLuaBundle,
  fetchRadioBackpackBin,
  flashRadioBackpackWithEsptool,
  installEdgeTXLuaToDirectory,
  supportsDirectoryPicker,
} from "../services/radio_flasher";

export type RadioFlashTarget = "backpack" | "lua";
type RadioWizardStep = "choose" | "prepare" | "execute";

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
 * Uses the exact same `.flasher` / `.flasher-wizard` structure, stepper, pictorial cards,
 * slide transitions, summary strip, and progress card as TimerFlasher.
 */
export class RadioFlasher extends Component {
  private step: RadioWizardStep = "choose";
  private slideDir: "next" | "prev" | "none" = "none";
  private target: RadioFlashTarget = "backpack";
  private connectionMode: BackpackConnectionMode = "edgetx_vcp";
  private bindingPhrase = "";
  private showPhrase = false;
  private wifiSsid = "";
  private wifiPass = "";
  private showWifiPass = false;

  private busy = false;
  private progress: FlashProgress | null = null;
  private errorMsg: string | null = null;
  private lastSuccessMsg: string | null = null;
  private onFinish?: () => void;

  constructor(el: HTMLElement, initialTarget?: RadioFlashTarget, onFinish?: () => void) {
    super(el);
    this.onFinish = onFinish;
    if (initialTarget === "backpack" || initialTarget === "lua") {
      this.target = initialTarget;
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
    if (target === "backpack" || target === "lua") {
      this.target = target;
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
          { id: "prepare", title: "Prepare & Configure", short: "Prepare" },
          { id: "execute", title: "Flash Backpack", short: "Flash" },
        ]
      : [
          { id: "choose", title: "Target", short: "Target" },
          { id: "prepare", title: "Prepare SD Card", short: "Prepare" },
          { id: "execute", title: "Install Lua App", short: "Install" },
        ];
  }

  private goToStep(next: RadioWizardStep): void {
    if (this.busy || next === this.step) return;
    const order: RadioWizardStep[] = ["choose", "prepare", "execute"];
    const curIdx = order.indexOf(this.step);
    const nextIdx = order.indexOf(next);
    this.slideDir = nextIdx > curIdx ? "next" : "prev";
    this.step = next;
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.progress = null;
    this.render();
  }

  private bindDelegatedEvents(): void {
    this.listen(this.el, "click", (ev) => {
      const gotoBtn = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-goto-step]");
      if (gotoBtn && !this.busy) {
        const nextStep = gotoBtn.dataset.gotoStep as RadioWizardStep;
        if (nextStep === "choose" || nextStep === "prepare" || nextStep === "execute") {
          this.goToStep(nextStep);
        }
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
      if (action === "back") {
        this.goToStep(this.step === "execute" ? "prepare" : "choose");
        return;
      }
      if (action === "next") {
        this.goToStep(this.step === "choose" ? "prepare" : "execute");
        return;
      }
      if (action === "conn-mode") {
        const mode = targetEl.dataset.rfMode as BackpackConnectionMode;
        if ((mode === "edgetx_vcp" || mode === "direct_uart") && mode !== this.connectionMode) {
          this.connectionMode = mode;
          this.slideDir = "none";
          this.render();
        }
        return;
      }
      if (action === "toggle-phrase") {
        this.showPhrase = !this.showPhrase;
        this.slideDir = "none";
        this.render();
        return;
      }
      if (action === "clear-phrase") {
        this.bindingPhrase = "";
        this.slideDir = "none";
        this.render();
        return;
      }
      if (action === "clear-ssid") {
        this.wifiSsid = "";
        this.slideDir = "none";
        this.render();
        return;
      }
      if (action === "toggle-wpass") {
        this.showWifiPass = !this.showWifiPass;
        this.slideDir = "none";
        this.render();
        return;
      }
      if (action === "clear-wpass") {
        this.wifiPass = "";
        this.slideDir = "none";
        this.render();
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
        this.goToStep("prepare");
      }
    });

    this.listen(this.el, "input", (ev) => {
      const input = ev.target as HTMLInputElement | null;
      if (!input || !input.dataset.rfField) return;
      if (input.dataset.rfField === "phrase") {
        this.bindingPhrase = input.value;
        this.syncInlinePhrasePreview();
      } else if (input.dataset.rfField === "ssid") {
        this.wifiSsid = input.value;
        const clr = this.el.querySelector<HTMLElement>('[data-rf-action="clear-ssid"]');
        if (clr) clr.hidden = !this.wifiSsid;
      } else if (input.dataset.rfField === "wpass") {
        this.wifiPass = input.value;
        const clr = this.el.querySelector<HTMLElement>('[data-rf-action="clear-wpass"]');
        if (clr) clr.hidden = !this.wifiPass;
      }
    });
  }

  private syncInlinePhrasePreview(): void {
    const clr = this.el.querySelector<HTMLElement>('[data-rf-action="clear-phrase"]');
    if (clr) clr.hidden = !this.bindingPhrase;
    const hint = this.el.querySelector<HTMLElement>("[data-rf-uid-hint]");
    if (!hint) return;
    const trimmed = this.bindingPhrase.trim();
    if (!trimmed) {
      hint.textContent = "Optional · Leave blank to flash without a phrase and sync from the radio later.";
      return;
    }
    const derived = parseOrDeriveElrsUid(trimmed);
    hint.textContent = derived.uid
      ? `Derived UID: ${formatElrsUidColon(derived.uid)} · Written to flash on first boot.`
      : "Enter your ExpressLRS binding phrase or 12-character hex UID.";
  }

  private async runFlashBackpack(): Promise<void> {
    this.busy = true;
    this.slideDir = "none";
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.progress = { stage: "connecting", percent: 2, detail: "Preparing ESP8285 backpack flasher…" };
    this.render();
    try {
      const res = await flashRadioBackpackWithEsptool(
        {
          connectionMode: this.connectionMode,
          bindingPhrase: this.bindingPhrase,
          wifiSsid: this.wifiSsid,
          wifiPass: this.wifiPass,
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
    this.busy = true;
    this.slideDir = "none";
    this.errorMsg = null;
    this.lastSuccessMsg = null;
    this.progress = { stage: "connecting", percent: 25, detail: "Building backpack firmware image…" };
    this.render();
    try {
      const base = await fetchRadioBackpackBin();
      const image = appendBackpackConfigTail(base, {
        bindingPhrase: this.bindingPhrase,
        wifiSsid: this.wifiSsid,
        wifiPass: this.wifiPass,
      });
      triggerBrowserDownload(image, RADIO_BACKPACK_IMAGE_NAME);
      this.progress = { stage: "done", percent: 100, detail: `Downloaded ${RADIO_BACKPACK_IMAGE_NAME}.` };
      this.lastSuccessMsg = `Downloaded ${RADIO_BACKPACK_IMAGE_NAME} (${Math.round(image.length / 1024)} KB). Upload it in the backpack web portal at http://10.0.0.1 or http://elrs_txbp.local.`;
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

  private renderFileWithLogoSvg(ext: ".bin" | ".lua"): string {
    return `
      <!-- File document with folded corner -->
      <path d="M26 16h33l13 13v45a5 5 0 0 1-5 5H26a5 5 0 0 1-5-5V21a5 5 0 0 1 5-5Z" fill="var(--accent)" fill-opacity="0.07" stroke="var(--accent)" stroke-opacity="0.65" stroke-width="1.5" stroke-linejoin="round"/>
      <path d="M59 16v10a3 3 0 0 0 3 3h10" fill="none" stroke="var(--accent)" stroke-opacity="0.55" stroke-width="1.4" stroke-linejoin="round"/>
      <!-- Official SlapRF brand mark inside file -->
      <g transform="translate(34.5 25.5) scale(0.92)" stroke="var(--accent)" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <g transform="translate(0.6 -1.1)">
          <path d="M18.21 16.30A8.2 8.2 0 1 1 13.30 5.79" stroke-width="2.15"/>
          <circle cx="10.5" cy="13.5" r="1.8" fill="var(--accent)" stroke="none"/>
          <path d="M10.5 13.5L15.2 9.8" stroke-width="2.15"/>
          <path d="M15.77 7.22A8.2 8.2 0 0 1 18.70 13.50" stroke-width="2.15"/>
          <path d="M17.64 4.36A11.6 11.6 0 0 1 22.09 13.90" stroke-width="2.15" opacity="0.65"/>
        </g>
      </g>
      <!-- Extension pill (.bin / .lua) -->
      <rect x="29" y="57" width="35" height="15" rx="4" fill="var(--accent)" fill-opacity="0.16" stroke="var(--accent)" stroke-opacity="0.5" stroke-width="1"/>
      <text x="46.5" y="67.8" text-anchor="middle" fill="var(--accent)" font-family="var(--font-mono, monospace)" font-size="10" font-weight="700">${ext}</text>
      <!-- Dashed arrow pointing into the radio -->
      <path d="M81 48H114" stroke="var(--accent)" stroke-width="2" stroke-dasharray="4 3" stroke-linecap="round"/>
      <polyline points="109 43 115 48 109 53" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
  }

  private renderRadioShellSvg(): string {
    return `
      <!-- Radio shoulder switches & angled whip antenna -->
      <rect x="131" y="18.5" width="13" height="3.5" rx="1.5" fill="currentColor" fill-opacity="0.22"/>
      <rect x="178" y="18.5" width="13" height="3.5" rx="1.5" fill="currentColor" fill-opacity="0.22"/>
      <path d="M161 21L170 9" stroke="currentColor" stroke-opacity="0.45" stroke-width="2.3" stroke-linecap="round"/>
      <!-- Radio transmitter body -->
      <rect x="124" y="21" width="74" height="57" rx="10" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.32" stroke-width="1.5"/>
      <!-- Subtle dual gimbals framing the center -->
      <circle cx="137.5" cy="43" r="8.5" stroke="currentColor" stroke-opacity="0.20" stroke-width="1.3"/>
      <circle cx="137.5" cy="43" r="2.2" fill="currentColor" fill-opacity="0.22"/>
      <circle cx="184.5" cy="43" r="8.5" stroke="currentColor" stroke-opacity="0.20" stroke-width="1.3"/>
      <circle cx="184.5" cy="43" r="2.2" fill="currentColor" fill-opacity="0.22"/>`;
  }

  private renderPictorialBackpack(): string {
    return `
      <svg viewBox="0 0 220 96" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        ${this.renderFileWithLogoSvg(".bin")}
        ${this.renderRadioShellSvg()}
        <!-- Internal TX Backpack Wi-Fi chip inside the radio -->
        <line x1="155" y1="41" x2="155" y2="45" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="161" y1="41" x2="161" y2="45" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="167" y1="41" x2="167" y2="45" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="155" y1="67" x2="155" y2="71" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="161" y1="67" x2="161" y2="71" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="167" y1="67" x2="167" y2="71" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="146" y1="50" x2="150" y2="50" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="146" y1="56" x2="150" y2="56" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="146" y1="62" x2="150" y2="62" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="172" y1="50" x2="176" y2="50" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="172" y1="56" x2="176" y2="56" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <line x1="172" y1="62" x2="176" y2="62" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <rect x="150" y="45" width="22" height="22" rx="3.5" fill="var(--accent)" fill-opacity="0.14" stroke="var(--accent)" stroke-width="1.6"/>
        <path d="M155.5 55.5a8 8 0 0 1 11 0" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <path d="M158 58.8a4.5 4.5 0 0 1 6 0" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round"/>
        <circle cx="161" cy="62" r="1.4" fill="var(--accent)"/>
      </svg>`;
  }

  private renderPictorialLua(): string {
    return `
      <svg viewBox="0 0 220 96" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        ${this.renderFileWithLogoSvg(".lua")}
        ${this.renderRadioShellSvg()}
        <!-- Internal SD card inside the radio -->
        <path d="M152 43h13l6 6v19a3 3 0 0 1-3 3h-16a3 3 0 0 1-3-3V46a3 3 0 0 1 3-3Z" fill="var(--accent)" fill-opacity="0.14" stroke="var(--accent)" stroke-width="1.6" stroke-linejoin="round"/>
        <line x1="154.5" y1="47.5" x2="154.5" y2="53" stroke="var(--accent)" stroke-width="1.6" stroke-linecap="round"/>
        <line x1="158.5" y1="47.5" x2="158.5" y2="53" stroke="var(--accent)" stroke-width="1.6" stroke-linecap="round"/>
        <line x1="162.5" y1="47.5" x2="162.5" y2="53" stroke="var(--accent)" stroke-width="1.6" stroke-linecap="round"/>
        <rect x="153.5" y="58" width="13" height="8" rx="1.8" fill="var(--accent)" fill-opacity="0.20" stroke="var(--accent)" stroke-opacity="0.65" stroke-width="1.1"/>
      </svg>`;
  }

  private renderChooseStep(): string {
    const isBp = this.target === "backpack";
    const isLua = this.target === "lua";
    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">What are you flashing?</h3>
            <span class="note flasher-step-count">Step 1 of 3</span>
          </div>
          <p>Select whether you want to flash the internal <strong>ExpressLRS TX Backpack</strong> or install the <strong>EdgeTX Lua App</strong> onto your radio SD card.</p>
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
              <span class="badge ${isBp ? "tone-good" : ""}">ESP8285 · VCP</span>
            </div>
            <div class="flasher-pictorial-art">
              ${this.renderPictorialBackpack()}
            </div>
            <p class="flasher-pictorial-desc">
              Flashes SlapRF Link firmware onto the internal ExpressLRS TX Backpack over USB Serial (VCP) passthrough or direct USB-UART.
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
              Copies <span class="mono">SlapRF.lua</span> and all modules to <span class="mono">SCRIPTS/TOOLS/</span> over USB Storage (SD) and clears stale <span class="mono">.luac</span> files.
            </p>
          </button>
        </div>

        <div class="flasher-wizard-nav is-end">
          <button type="button" class="btn" data-rf-action="next" ${this.busy ? "disabled" : ""}>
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
              <li><strong>Power on your EdgeTX radio</strong> (TX16S, TX15, Boxer, or Zorro).</li>
              <li><strong>Plug a data USB cable into the Top USB-C Port</strong> (the bottom port is charging only).</li>
              <li><strong>Select USB Storage (SD)</strong> on the radio popup and wait for <span class="mono">NO NAME</span> or <span class="mono">EDGETX</span> to mount.</li>
            </ul>
          </div>

          <div class="flasher-wizard-nav">
            <button type="button" class="btn" data-rf-action="back" ${this.busy ? "disabled" : ""}>
              ${icons.chevronLeft(15)}
              <span>Back</span>
            </button>
            <button type="button" class="btn" data-rf-action="next" ${this.busy ? "disabled" : ""}>
              <span>Next</span>
              ${icons.chevronRight(15)}
            </button>
          </div>
        </div>`;
    }

    const derived = this.bindingPhrase.trim() ? parseOrDeriveElrsUid(this.bindingPhrase.trim()) : null;
    const uidHint = derived?.uid
      ? `Derived UID: ${formatElrsUidColon(derived.uid)} · Written to flash on first boot.`
      : "Optional · Leave blank to flash without a phrase and sync from the radio later.";

    return `
      <div class="flasher-wizard-body">
        <div class="flasher-wizard-intro">
          <div class="flasher-wizard-head">
            <h3 class="flasher-pane-title">Prepare &amp; Configure TX Backpack</h3>
            <span class="note flasher-step-count">Step 2 of 3</span>
          </div>
          <p>Connect your radio in <strong>USB Serial (VCP)</strong> mode and optionally pre-fill your ExpressLRS binding phrase and venue Wi-Fi.</p>
        </div>

        <div class="flasher-tips" role="note" aria-label="USB Serial preparation steps">
          <div class="flasher-tips-head">${icons.info(14)}<span>Before continuing</span></div>
          <ul class="flasher-tips-list">
            <li><strong>Set Internal RF = CRSF</strong> (and External RF = OFF) on the active model so the backpack has power.</li>
            <li><strong>Plug a data USB cable into the Top USB-C Port</strong> (the bottom port is charging only).</li>
            <li><strong>Select USB Serial (VCP)</strong> on the radio popup.</li>
          </ul>
        </div>

        <div class="flasher-field">
          <label class="flasher-field-label">Connection method</label>
          <div class="segmented" role="tablist" aria-label="Backpack connection method">
            <button type="button" class="seg-btn ${this.connectionMode === "edgetx_vcp" ? "is-active" : ""}" data-rf-action="conn-mode" data-rf-mode="edgetx_vcp">EdgeTX USB Serial (VCP)</button>
            <button type="button" class="seg-btn ${this.connectionMode === "direct_uart" ? "is-active" : ""}" data-rf-action="conn-mode" data-rf-mode="direct_uart">Direct USB-UART</button>
          </div>
        </div>

        <div class="flasher-field">
          <label class="flasher-field-label" for="rfPhraseIn">ExpressLRS binding phrase (optional)</label>
          <div class="flasher-pass-wrap ai-key-pass-wrap ${this.bindingPhrase ? "has-clear has-two-actions" : ""}">
            <input
              id="rfPhraseIn"
              class="input flasher-pass-input mono"
              type="${this.showPhrase ? "text" : "password"}"
              placeholder="Your ELRS binding phrase"
              autocomplete="off"
              spellcheck="false"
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

        <div class="flasher-wifi-inputs flasher-two-col">
          <div class="flasher-field">
            <label class="flasher-field-label" for="rfSsidIn">2.4 GHz Wi-Fi network (optional)</label>
            <div class="flasher-pass-wrap ai-key-pass-wrap ${this.wifiSsid ? "has-clear" : ""}">
              <input
                id="rfSsidIn"
                class="input flasher-pass-input"
                type="text"
                placeholder="SSID"
                maxlength="32"
                autocomplete="off"
                spellcheck="false"
                value="${esc(this.wifiSsid)}"
                data-rf-field="ssid"
              />
              <div class="ai-key-inline-actions">
                <button type="button" class="ai-key-inline-btn ai-key-clear-btn" data-rf-action="clear-ssid" title="Clear" aria-label="Clear" ${this.wifiSsid ? "" : "hidden"}>${icons.close(14)}</button>
              </div>
            </div>
          </div>

          <div class="flasher-field">
            <label class="flasher-field-label" for="rfWpassIn">Wi-Fi password (optional)</label>
            <div class="flasher-pass-wrap ai-key-pass-wrap ${this.wifiPass ? "has-clear has-two-actions" : ""}">
              <input
                id="rfWpassIn"
                class="input flasher-pass-input"
                type="${this.showWifiPass ? "text" : "password"}"
                placeholder="Password"
                autocomplete="new-password"
                value="${esc(this.wifiPass)}"
                data-rf-field="wpass"
              />
              <div class="ai-key-inline-actions">
                <button type="button" class="ai-key-inline-btn ai-key-clear-btn" data-rf-action="clear-wpass" title="Clear" aria-label="Clear" ${this.wifiPass ? "" : "hidden"}>${icons.close(14)}</button>
                <button type="button" class="ai-key-inline-btn" data-rf-action="toggle-wpass" title="${this.showWifiPass ? "Hide" : "Show"}" aria-label="${this.showWifiPass ? "Hide" : "Show"}">${this.showWifiPass ? icons.eyeOff(15) : icons.eye(15)}</button>
              </div>
            </div>
          </div>
        </div>

        <div class="flasher-wizard-nav">
          <button type="button" class="btn" data-rf-action="back" ${this.busy ? "disabled" : ""}>
            ${icons.chevronLeft(15)}
            <span>Back</span>
          </button>
          <button type="button" class="btn" data-rf-action="next" ${this.busy ? "disabled" : ""}>
            <span>Next</span>
            ${icons.chevronRight(15)}
          </button>
        </div>
      </div>`;
  }

  private renderExecuteStep(): string {
    const pct = this.progress ? Math.max(0, Math.min(100, Math.round(this.progress.percent))) : 0;

    if (this.target === "backpack") {
      const webSerialOk = hasBrowserWebSerial();
      const derived = this.bindingPhrase.trim() ? parseOrDeriveElrsUid(this.bindingPhrase.trim()) : null;
      const statusText = this.busy
        ? this.progress?.detail || "Flashing ESP8285 backpack…"
        : this.lastSuccessMsg
          ? this.lastSuccessMsg
          : "Ready to flash ESP8285 TX Backpack over USB.";

      return `
        <div class="flasher-wizard-body">
          <div class="flasher-wizard-intro">
            <div class="flasher-wizard-head">
              <h3 class="flasher-pane-title">Flash TX Backpack</h3>
              <span class="note flasher-step-count">Step 3 of 3</span>
            </div>
            <p>Review your settings below, then click <strong>Flash TX Backpack</strong> to select your radio's USB port.</p>
          </div>

          <div class="flasher-summary-grid">
            <div class="flasher-summary-cell">
              <span class="flasher-summary-label">Target</span>
              <strong class="flasher-summary-value mono">ESP8285 TX Backpack</strong>
            </div>
            <div class="flasher-summary-cell">
              <span class="flasher-summary-label">Transport</span>
              <span class="flasher-summary-value">${this.connectionMode === "edgetx_vcp" ? "EdgeTX VCP Passthrough" : "Direct USB-UART"}</span>
            </div>
            <div class="flasher-summary-cell">
              <span class="flasher-summary-label">ELRS UID</span>
              <span class="flasher-summary-value"><span class="badge ${derived?.uid ? "tone-good" : ""}">${derived?.uid ? "Baked in on boot" : "Sync later"}</span></span>
            </div>
            <div class="flasher-summary-cell">
              <span class="flasher-summary-label">2.4 GHz Wi-Fi</span>
              <span class="flasher-summary-value mono">${this.wifiSsid.trim() ? esc(this.wifiSsid.trim()) : "Configure later"}</span>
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
              <span class="note">Flashes over USB Serial, or download the pre-configured .bin for wireless OTA</span>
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
            <button type="button" class="btn" data-rf-action="back" ${this.busy ? "disabled" : ""}>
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
          <button type="button" class="btn" data-rf-action="back" ${this.busy ? "disabled" : ""}>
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

    const stepContent =
      this.step === "choose"
        ? this.renderChooseStep()
        : this.step === "prepare"
          ? this.renderPrepareStep()
          : this.renderExecuteStep();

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
