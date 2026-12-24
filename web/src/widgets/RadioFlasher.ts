import { Component } from "../core/component";
import { formatElrsUidColon, parseOrDeriveElrsUid } from "../core/elrs_uid";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { FlashProgress } from "../services/esp_flasher";
import { hasBrowserWebSerial } from "../services/esptool_flasher";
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
 * Completely separate from the ESP32-C5 Gate Timer Flasher.
 *
 * Step 1: Choose what you are flashing ("TX Backpack" or "EdgeTX Lua App").
 * Step 2: Guided USB / radio preparation checklist (+ optional ELRS phrase & Wi-Fi for Backpack).
 * Step 3: Flash over WebSerial (EdgeTX VCP passthrough or direct UART) or install directly to the
 *         radio SD card via the File System Access API (with .bin and .zip fallbacks).
 */
export class RadioFlasher extends Component {
  private step: RadioWizardStep = "choose";
  private target: RadioFlashTarget = "backpack";
  private connectionMode: BackpackConnectionMode = "edgetx_vcp";
  private bindingPhrase = "";
  private showPhrase = false;
  private wifiSsid = "";
  private wifiPass = "";
  private showWifiPass = false;

  private busy = false;
  private progress: FlashProgress | null = null;
  private errorMsg = "";
  private doneSummary = "";

  constructor(el: HTMLElement, initialTarget?: RadioFlashTarget) {
    super(el);
    if (initialTarget === "backpack" || initialTarget === "lua") {
      this.target = initialTarget;
      this.step = "prepare";
    }
    this.el.classList.add("rf-root");
    this.bindDelegatedEvents();
    this.render();
  }

  public isBusy(): boolean {
    return this.busy;
  }

  public setTarget(target?: RadioFlashTarget): void {
    if (this.busy) return;
    this.errorMsg = "";
    this.doneSummary = "";
    this.progress = null;
    if (target === "backpack" || target === "lua") {
      this.target = target;
      this.step = "prepare";
    } else {
      this.step = "choose";
    }
    this.render();
  }

  private bindDelegatedEvents(): void {
    this.listen(this.el, "click", (ev) => {
      const targetEl = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-rf-action]");
      if (!targetEl || this.busy) return;
      const action = targetEl.dataset.rfAction;
      if (action === "pick-target") {
        const next = targetEl.dataset.rfTarget as RadioFlashTarget;
        if (next === "backpack" || next === "lua") {
          this.target = next;
          this.step = "prepare";
          this.errorMsg = "";
          this.doneSummary = "";
          this.progress = null;
          this.render();
        }
        return;
      }
      if (action === "back") {
        this.errorMsg = "";
        this.doneSummary = "";
        this.progress = null;
        this.step = this.step === "execute" ? "prepare" : "choose";
        this.render();
        return;
      }
      if (action === "next") {
        this.errorMsg = "";
        this.doneSummary = "";
        this.progress = null;
        this.step = "execute";
        this.render();
        return;
      }
      if (action === "conn-mode") {
        const mode = targetEl.dataset.rfMode as BackpackConnectionMode;
        if (mode === "edgetx_vcp" || mode === "direct_uart") {
          this.connectionMode = mode;
          this.render();
        }
        return;
      }
      if (action === "toggle-phrase") {
        this.showPhrase = !this.showPhrase;
        this.render();
        return;
      }
      if (action === "clear-phrase") {
        this.bindingPhrase = "";
        this.render();
        return;
      }
      if (action === "clear-ssid") {
        this.wifiSsid = "";
        this.render();
        return;
      }
      if (action === "toggle-wpass") {
        this.showWifiPass = !this.showWifiPass;
        this.render();
        return;
      }
      if (action === "clear-wpass") {
        this.wifiPass = "";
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
      if (action === "switch-to-lua") {
        this.target = "lua";
        this.step = "prepare";
        this.errorMsg = "";
        this.doneSummary = "";
        this.progress = null;
        this.render();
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
      hint.textContent = "Optional. Leave blank to flash without a phrase and sync from the radio later.";
      return;
    }
    const derived = parseOrDeriveElrsUid(trimmed);
    hint.textContent = derived.uid
      ? `Derived UID: ${formatElrsUidColon(derived.uid)} (written to flash on boot)`
      : "Enter your ExpressLRS binding phrase or 12-character hex UID.";
  }

  private async runFlashBackpack(): Promise<void> {
    this.busy = true;
    this.errorMsg = "";
    this.doneSummary = "";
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
      this.doneSummary = `Flashed ${Math.round(res.bytesWritten / 1024)} KB to ${res.chipName}. Unplug USB and power-cycle the radio.`;
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async runDownloadBackpackBin(): Promise<void> {
    this.busy = true;
    this.errorMsg = "";
    this.doneSummary = "";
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
      this.doneSummary = `Downloaded ${RADIO_BACKPACK_IMAGE_NAME} (${Math.round(image.length / 1024)} KB). Upload it in the backpack web portal at http://10.0.0.1 or http://elrs_txbp.local.`;
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async runInstallLuaToSd(): Promise<void> {
    this.busy = true;
    this.errorMsg = "";
    this.doneSummary = "";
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
      const cleanedNote = res.staleRemoved > 0 ? ` Removed ${res.staleRemoved} stale .luac/._* file${res.staleRemoved === 1 ? "" : "s"}.` : "";
      this.doneSummary = `Installed ${res.filesWritten} Lua files to ${res.targetPath}.${cleanedNote}`;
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
    this.errorMsg = "";
    this.doneSummary = "";
    this.progress = { stage: "connecting", percent: 30, detail: "Packaging SlapRF-EdgeTX.zip…" };
    this.render();
    try {
      const bundle = await fetchEdgeTXLuaBundle();
      const zipBytes = buildEdgeTXLuaZip(bundle);
      triggerBrowserDownload(zipBytes, "SlapRF-EdgeTX.zip", "application/zip");
      this.progress = { stage: "done", percent: 100, detail: "Downloaded SlapRF-EdgeTX.zip." };
      this.doneSummary = `Downloaded SlapRF-EdgeTX.zip (${bundle.files.length} files). Extract it to the root of your radio SD card and delete any old SlapRF*.luac files.`;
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

  private renderStepBadge(): string {
    const num = this.step === "choose" ? 1 : this.step === "prepare" ? 2 : 3;
    return `<span class="badge">Step ${num} of 3</span>`;
  }

  private renderChooseStep(): string {
    return `
      <p class="rf-desc">Choose what you want to install on your EdgeTX radio. Both steps run directly in your browser without installing the SlapRF app.</p>
      <div class="rf-choice-grid">
        <button type="button" class="rf-choice-card" data-rf-action="pick-target" data-rf-target="backpack">
          <div class="rf-choice-icon">${icons.wifi(22)}</div>
          <div class="rf-choice-body">
            <div class="rf-choice-title">1. TX Backpack</div>
            <div class="rf-choice-sub">Flash SlapRF Link firmware onto the internal ESP8285 ExpressLRS TX Backpack over USB Serial (VCP).</div>
          </div>
          <div class="rf-choice-arrow">${icons.chevronRight(16)}</div>
        </button>

        <button type="button" class="rf-choice-card" data-rf-action="pick-target" data-rf-target="lua">
          <div class="rf-choice-icon">${icons.cpu(22)}</div>
          <div class="rf-choice-body">
            <div class="rf-choice-title">2. EdgeTX Lua App</div>
            <div class="rf-choice-sub">Install SlapRF.lua and its modules onto the radio SD card over USB Storage (SD).</div>
          </div>
          <div class="rf-choice-arrow">${icons.chevronRight(16)}</div>
        </button>
      </div>`;
  }

  private renderPrepareStep(): string {
    if (this.target === "lua") {
      return `
        <ol class="rf-steps-list">
          <li>Power on your EdgeTX radio (TX16S, TX15, Boxer, or Zorro).</li>
          <li>Plug a data USB cable into the <strong>Top USB-C Port</strong>. The bottom USB-C port is for charging only.</li>
          <li>Select <strong>USB Storage (SD)</strong> on the radio popup.</li>
          <li>Wait for the SD card volume (usually <span class="mono">NO NAME</span> or <span class="mono">EDGETX</span>) to appear on your computer.</li>
        </ol>
        <div class="rf-actions">
          <button type="button" class="btn" data-rf-action="back">Back</button>
          <button type="button" class="btn btn-armed" data-rf-action="next">${icons.chevronRight(14)}<span>Continue</span></button>
        </div>`;
    }

    const derived = this.bindingPhrase.trim() ? parseOrDeriveElrsUid(this.bindingPhrase.trim()) : null;
    const uidHint = derived?.uid
      ? `Derived UID: ${formatElrsUidColon(derived.uid)} (written to flash on boot)`
      : "Optional. Leave blank to flash without a phrase and sync from the radio later.";

    return `
      <ol class="rf-steps-list">
        <li>Power on your EdgeTX radio and confirm <strong>Model Setup &rarr; Internal RF &rarr; Mode = <span class="mono">CRSF</span></strong> (External RF <span class="mono">OFF</span>).</li>
        <li>Plug a data USB cable into the <strong>Top USB-C Port</strong> (bottom port is charging only).</li>
        <li>Select <strong>USB Serial (VCP)</strong> on the radio popup.</li>
      </ol>

      <div class="rf-field-group">
        <div class="rf-label">Connection method</div>
        <div class="segmented" role="tablist" aria-label="Backpack connection method">
          <button type="button" class="rf-seg-btn ${this.connectionMode === "edgetx_vcp" ? "is-active" : ""}" data-rf-action="conn-mode" data-rf-mode="edgetx_vcp">EdgeTX USB Serial (VCP)</button>
          <button type="button" class="rf-seg-btn ${this.connectionMode === "direct_uart" ? "is-active" : ""}" data-rf-action="conn-mode" data-rf-mode="direct_uart">Direct USB-UART</button>
        </div>
      </div>

      <div class="rf-field-group">
        <label class="rf-label" for="rfPhraseIn">ExpressLRS binding phrase (optional)</label>
        <div class="rf-input-wrap has-two">
          <input id="rfPhraseIn" class="input mono" type="${this.showPhrase ? "text" : "password"}" placeholder="Your ELRS binding phrase" autocomplete="off" spellcheck="false" value="${esc(this.bindingPhrase)}" data-rf-field="phrase" />
          <div class="rf-inline-actions">
            <button type="button" class="rf-inline-btn" data-rf-action="clear-phrase" title="Clear" aria-label="Clear" ${this.bindingPhrase ? "" : "hidden"}>${icons.close(16)}</button>
            <button type="button" class="rf-inline-btn" data-rf-action="toggle-phrase" title="${this.showPhrase ? "Hide" : "Show"}" aria-label="${this.showPhrase ? "Hide" : "Show"}">${this.showPhrase ? icons.eyeOff(16) : icons.eye(16)}</button>
          </div>
        </div>
        <div class="rf-hint mono" data-rf-uid-hint="1">${esc(uidHint)}</div>
      </div>

      <div class="rf-grid-2">
        <div class="rf-field-group">
          <label class="rf-label" for="rfSsidIn">2.4 GHz Wi-Fi network (optional)</label>
          <div class="rf-input-wrap has-one">
            <input id="rfSsidIn" class="input" type="text" placeholder="SSID" maxlength="32" autocomplete="off" spellcheck="false" value="${esc(this.wifiSsid)}" data-rf-field="ssid" />
            <div class="rf-inline-actions">
              <button type="button" class="rf-inline-btn" data-rf-action="clear-ssid" title="Clear" aria-label="Clear" ${this.wifiSsid ? "" : "hidden"}>${icons.close(16)}</button>
            </div>
          </div>
        </div>
        <div class="rf-field-group">
          <label class="rf-label" for="rfWpassIn">Wi-Fi password (optional)</label>
          <div class="rf-input-wrap has-two">
            <input id="rfWpassIn" class="input" type="${this.showWifiPass ? "text" : "password"}" placeholder="Password" autocomplete="new-password" value="${esc(this.wifiPass)}" data-rf-field="wpass" />
            <div class="rf-inline-actions">
              <button type="button" class="rf-inline-btn" data-rf-action="clear-wpass" title="Clear" aria-label="Clear" ${this.wifiPass ? "" : "hidden"}>${icons.close(16)}</button>
              <button type="button" class="rf-inline-btn" data-rf-action="toggle-wpass" title="${this.showWifiPass ? "Hide" : "Show"}" aria-label="${this.showWifiPass ? "Hide" : "Show"}">${this.showWifiPass ? icons.eyeOff(16) : icons.eye(16)}</button>
            </div>
          </div>
        </div>
      </div>

      <div class="rf-actions">
        <button type="button" class="btn" data-rf-action="back">Back</button>
        <button type="button" class="btn btn-armed" data-rf-action="next">${icons.chevronRight(14)}<span>Continue</span></button>
      </div>`;
  }

  private renderProgressBlock(): string {
    if (!this.progress && !this.errorMsg && !this.doneSummary) return "";
    const pct = this.progress ? Math.max(0, Math.min(100, Math.round(this.progress.percent))) : 0;
    return `
      ${
        this.progress
          ? `<div class="rf-progress ${this.busy ? "is-busy" : ""}">
               <div class="rf-progress-top">
                 <span data-rf-prog-status="1">${esc(this.progress.detail)}</span>
                 <span class="mono" data-rf-prog-pct="1">${pct}%</span>
               </div>
               <div class="rf-meter"><div class="rf-meter-fill" data-rf-prog-bar="1" style="width:${pct}%"></div></div>
             </div>`
          : ""
      }
      ${
        this.errorMsg
          ? `<div class="rf-notice rf-notice-err"><span class="rf-notice-title">Action failed</span><span>${esc(this.errorMsg)}</span></div>`
          : ""
      }
      ${
        this.doneSummary
          ? `<div class="rf-notice rf-notice-ok"><span class="dot is-live tone-good"></span><span>${esc(this.doneSummary)}</span></div>`
          : ""
      }`;
  }

  private renderExecuteStep(): string {
    if (this.target === "backpack") {
      const webSerialOk = hasBrowserWebSerial();
      const derived = this.bindingPhrase.trim() ? parseOrDeriveElrsUid(this.bindingPhrase.trim()) : null;
      return `
        <div class="rf-summary">
          <div class="rf-summary-row"><span>Target</span><span class="mono">ESP8285 TX Backpack</span></div>
          <div class="rf-summary-row"><span>Transport</span><span>${this.connectionMode === "edgetx_vcp" ? "EdgeTX USB Serial (VCP) passthrough" : "Direct USB-UART"}</span></div>
          <div class="rf-summary-row"><span>ELRS UID</span><span class="mono">${derived?.uid ? "Baked in on boot" : "Not set (sync on radio or portal later)"}</span></div>
          <div class="rf-summary-row"><span>2.4 GHz Wi-Fi</span><span class="mono">${this.wifiSsid.trim() ? esc(this.wifiSsid.trim()) : "Configure later"}</span></div>
        </div>
        ${
          !webSerialOk
            ? `<div class="rf-notice"><span>Direct USB flashing requires Chrome, Edge, or Opera on desktop. You can still download the <span class="mono">.bin</span> image below and upload it over Backpack Wi-Fi.</span></div>`
            : ""
        }
        ${this.renderProgressBlock()}
        <div class="rf-actions">
          <button type="button" class="btn" data-rf-action="back" ${this.busy ? "disabled" : ""}>Back</button>
          ${this.doneSummary ? `<button type="button" class="btn" data-rf-action="switch-to-lua">Install Lua App next</button>` : ""}
          <button type="button" class="btn" data-rf-action="download-backpack-bin" ${this.busy ? "disabled" : ""}>Download .bin (OTA)</button>
          <button type="button" class="btn btn-armed" data-rf-action="flash-backpack" ${this.busy || !webSerialOk ? "disabled" : ""}>${icons.zap(14)}<span>${this.busy ? "Flashing…" : "Flash TX Backpack"}</span></button>
        </div>`;
    }

    const canPickDir = supportsDirectoryPicker();
    return `
      <div class="rf-summary">
        <div class="rf-summary-row"><span>Destination</span><span class="mono">SCRIPTS/TOOLS/SlapRF.lua + SlapRF/</span></div>
        <div class="rf-summary-row"><span>Cleanup</span><span>Removes stale <span class="mono">SlapRF*.luac</span> and <span class="mono">._*</span> files automatically</span></div>
      </div>
      ${
        !canPickDir
          ? `<div class="rf-notice"><span>Your browser does not support direct SD card folder writes. Download the <span class="mono">.zip</span> archive below and extract it to the root of your radio SD card.</span></div>`
          : ""
      }
      ${this.renderProgressBlock()}
      ${
        this.doneSummary
          ? `<ol class="rf-steps-list">
               <li>Safely eject the mounted radio drive(s) from your computer.</li>
               <li>Unplug the USB cable and <strong>reboot your radio</strong> (power off, then power back on).</li>
               <li>Open <strong>SYS &rarr; Tools &rarr; SlapRF Link</strong>.</li>
             </ol>`
          : ""
      }
      <div class="rf-actions">
        <button type="button" class="btn" data-rf-action="back" ${this.busy ? "disabled" : ""}>Back</button>
        ${
          canPickDir
            ? `<button type="button" class="btn" data-rf-action="download-lua-zip" ${this.busy ? "disabled" : ""}>Download .zip</button>
               <button type="button" class="btn btn-armed" data-rf-action="install-lua-sd" ${this.busy ? "disabled" : ""}>${icons.download(14)}<span>${this.busy ? "Installing…" : "Select SD Card & Install"}</span></button>`
            : `<button type="button" class="btn btn-armed" data-rf-action="download-lua-zip" ${this.busy ? "disabled" : ""}>${icons.download(14)}<span>${this.busy ? "Packaging…" : "Download SlapRF-EdgeTX.zip"}</span></button>`
        }
      </div>`;
  }

  private render(): void {
    const title =
      this.step === "choose"
        ? "What are you flashing?"
        : this.target === "backpack"
          ? this.step === "prepare"
            ? "Prepare radio (USB Serial VCP)"
            : "Flash TX Backpack"
          : this.step === "prepare"
            ? "Prepare radio (USB Storage SD)"
            : "Install EdgeTX Lua App";

    const body =
      this.step === "choose"
        ? this.renderChooseStep()
        : this.step === "prepare"
          ? this.renderPrepareStep()
          : this.renderExecuteStep();

    this.el.innerHTML = `
      <section class="rf-card">
        <header class="rf-card-head">
          <h2>${esc(title)}</h2>
          ${this.renderStepBadge()}
        </header>
        <div class="rf-card-body">${body}</div>
      </section>`;
  }
}
