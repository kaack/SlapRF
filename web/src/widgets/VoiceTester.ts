import { Component } from "../core/component";
import { closeCustomSelect, scanCustomSelects } from "../core/custom_select";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import {
  DEFAULT_PIPER_VOICE_URI,
  isOfflineSystemVoice,
  isPiperVoiceURI,
  PIPER_VOICES,
  PiperNeuralTts,
  PiperVoiceDescriptor,
  readPreviewVoiceQuery,
  registerPiperVoiceDescriptor,
} from "../services/piper_tts";
import {
  fetchVoiceLicenseDocument,
  hasAcceptedVoiceLicense,
  requiresVoiceLicense,
} from "../services/voice_license";
import { closeVoiceLicenseModal, openVoiceLicenseModal } from "./VoiceLicenseModal";

const DEFAULT_TEST_PHRASE = "MeWo, 14.08";

export const VOICE_TESTER_SAMPLES: string[] = [
  "MeWo, 14.08",
  "Faerry, 11.23",
  "Din, 9.4",
  "BigRamon, 13.47, last lap",
  "Holeshot MeWo. MeWo, 14.08. Faerry, 14.31. Din, 9.4. BigRamon, 13.47, last lap.",
  "Pilots, arm your quads.",
  "In less than 5",
  "SwampDog finishes 1st",
  "Time expired. Finish your lap and land.",
];

export interface VoiceTesterOptions {
  piper?: PiperNeuralTts;
  onExternalStatus?: (cb: () => void) => () => void;
  search?: string;
  hash?: string;
}

const PLAY_ICON = `<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M4.5 3.2a.7.7 0 0 1 1.06-.6l7.2 4.8a.7.7 0 0 1 0 1.2l-7.2 4.8a.7.7 0 0 1-1.06-.6V3.2z"/></svg>`;

export class VoiceTester extends Component {
  private readonly piper: PiperNeuralTts;
  private readonly voices: PiperVoiceDescriptor[];
  private selectedUri: string;
  private rate = 1.0;
  private volume = 1.0;
  private testPhrase = "";
  private audioCtx: AudioContext | null = null;
  private errorMsg = "";
  private playbackSeqId = 0;
  private browserPauseTimer = 0;

  constructor(el: HTMLElement, opts: VoiceTesterOptions = {}) {
    super(el);
    this.piper = opts.piper ?? new PiperNeuralTts(() => this.onStatusUpdate());
    if (opts.onExternalStatus) {
      this.onDispose(opts.onExternalStatus(() => this.onStatusUpdate()));
    }

    const rawSearch = opts.search ?? (typeof window !== "undefined" ? window.location.search : "");
    const hasExplicitFolder =
      Boolean(rawSearch) &&
      (new URLSearchParams(rawSearch).has("folder") || new URLSearchParams(rawSearch).has("repo"));
    const previewDesc = readPreviewVoiceQuery(opts.search, opts.hash);
    const knownMatch =
      previewDesc && !hasExplicitFolder
        ? PIPER_VOICES.find(
            (v) =>
              v.uri === previewDesc.uri || v.voiceId.toLowerCase() === previewDesc.voiceId.toLowerCase()
          )
        : undefined;

    let initialTarget: PiperVoiceDescriptor | undefined;
    if (previewDesc && !knownMatch) {
      registerPiperVoiceDescriptor(previewDesc);
      this.voices = [previewDesc, ...PIPER_VOICES];
      initialTarget = previewDesc;
    } else {
      this.voices = [...PIPER_VOICES];
      initialTarget = knownMatch;
    }

    if (initialTarget && !this.needsUnlockModal(initialTarget)) {
      this.selectedUri = initialTarget.uri;
    } else {
      this.selectedUri = DEFAULT_PIPER_VOICE_URI;
    }

    this.listen(this.el, "change", this.handleChange);
    this.listen(this.el, "input", this.handleInput);
    this.listen(this.el, "click", this.handleClick);
    this.listen(this.el, "keydown", this.handleKeyDown);

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      const onVoicesChanged = () => this.renderTtsCard();
      speechSynthesis.addEventListener("voiceschanged", onVoicesChanged);
      this.onDispose(() => {
        speechSynthesis.removeEventListener("voiceschanged", onVoicesChanged);
      });
    }

    this.renderInitial();

    if (initialTarget) {
      if (requiresVoiceLicense(initialTarget)) {
        void fetchVoiceLicenseDocument(initialTarget)
          .then((doc) => {
            if (!this.el.isConnected) return;
            if (doc.voiceLabel) {
              initialTarget!.name = doc.voiceLabel;
              this.renderTtsCard();
            }
          })
          .catch(() => undefined);
      }
      if (!this.needsUnlockModal(initialTarget)) {
        this.applyVoiceSelection(initialTarget.uri);
      } else {
        this.promptVoiceUnlock(initialTarget);
      }
    }

    void this.piper.refreshCachedVoices(this.voices.map((v) => v.voiceId));

    this.onDispose(() => {
      closeVoiceLicenseModal();
      closeCustomSelect();
      this.stopPlayback();
      if (this.audioCtx) {
        if (typeof this.audioCtx.close === "function") {
          void this.audioCtx.close().catch(() => undefined);
        }
        this.audioCtx = null;
      }
    });
  }

  private browserVoices(): SpeechSynthesisVoice[] {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
    const all = speechSynthesis.getVoices();
    const english = all.filter((v) => /^en(?:[-_]|$)/i.test(v.lang));
    return english.length > 0 ? english : all;
  }

  private findVoice(uri: string): PiperVoiceDescriptor | undefined {
    return this.voices.find((v) => v.uri === uri);
  }

  private needsUnlockModal(desc: PiperVoiceDescriptor): boolean {
    return !hasAcceptedVoiceLicense(desc);
  }

  private isDownloadingSelected(): boolean {
    return (
      isPiperVoiceURI(this.selectedUri) && this.piper.getDownloadProgress(this.selectedUri) !== null
    );
  }

  private syncPlaybackControlsDisabled(): void {
    const disabled = this.isDownloadingSelected();
    const testBtn = this.el.querySelector<HTMLButtonElement>('[data-action="test"]');
    if (testBtn) {
      testBtn.disabled = disabled;
    }
    for (const btn of Array.from(this.el.querySelectorAll<HTMLButtonElement>("[data-demo-sample]"))) {
      btn.disabled = disabled;
    }
  }

  private onStatusUpdate(): void {
    this.syncPlaybackControlsDisabled();
    const dlPct = isPiperVoiceURI(this.selectedUri)
      ? this.piper.getDownloadProgress(this.selectedUri)
      : null;
    const pctEl = this.el.querySelector<HTMLElement>("[data-neural-pct]");
    if (dlPct !== null && pctEl) {
      pctEl.textContent = `${dlPct}%`;
      return;
    }
    this.renderTtsCard();
  }

  private syncSelectDom(): void {
    const sel = this.el.querySelector<HTMLSelectElement>("[data-demo-voice]");
    if (sel) {
      sel.value = this.selectedUri;
      scanCustomSelects(this.el);
    }
  }

  private applyVoiceSelection(uri: string): void {
    this.selectedUri = uri;
    this.errorMsg = "";
    this.stopPlayback();
    this.renderTtsCard();
    if (isPiperVoiceURI(uri)) {
      this.preloadSelected();
    }
  }

  private promptVoiceUnlock(desc: PiperVoiceDescriptor, afterUnlock?: () => void): void {
    openVoiceLicenseModal(desc, {
      isCached: this.piper.isVoiceCached(desc.uri) || this.piper.isVoiceLoaded(desc.uri),
      onLicenseLoaded: (doc) => {
        if (doc.voiceLabel) {
          desc.name = doc.voiceLabel;
          this.renderTtsCard();
        }
      },
      onAgree: () => {
        this.applyVoiceSelection(desc.uri);
        if (afterUnlock) {
          afterUnlock();
        }
      },
      onCancel: () => {
        this.syncSelectDom();
      },
    });
  }

  public preloadSelected(): void {
    if (!isPiperVoiceURI(this.selectedUri)) return;
    const desc = this.findVoice(this.selectedUri);
    if (desc && this.needsUnlockModal(desc)) {
      this.promptVoiceUnlock(desc);
      return;
    }
    void this.piper.preloadVoice(this.selectedUri).catch((err) => {
      this.errorMsg = err instanceof Error ? err.message : String(err);
      this.renderTtsCard();
    });
    this.renderTtsCard();
  }

  public stopPlayback(): void {
    this.playbackSeqId++;
    if (this.browserPauseTimer) {
      window.clearTimeout(this.browserPauseTimer);
      this.browserPauseTimer = 0;
    }
    this.piper.stop();
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        speechSynthesis.cancel();
      } catch {
        // ignore cancel errors
      }
    }
  }

  private ensureAudioCtx(): AudioContext {
    if (!this.audioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new Ctor();
    }
    return this.audioCtx;
  }

  private speakSingleBrowserSegment(segment: string): Promise<void> {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      try {
        const utt = new SpeechSynthesisUtterance(segment);
        const list = this.browserVoices();
        const chosen =
          this.selectedUri !== "system"
            ? list.find((v) => v.voiceURI === this.selectedUri)
            : list.find((v) => v.default && /^en/i.test(v.lang)) ?? list[0];
        if (chosen) {
          try {
            utt.voice = chosen;
          } catch {
            // ignore mock SpeechSynthesisVoice assignment errors
          }
          if (chosen.lang) utt.lang = chosen.lang;
        } else {
          utt.lang = "en-US";
        }
        utt.rate = this.rate;
        utt.volume = this.volume;
        utt.onend = () => resolve();
        utt.onerror = () => resolve();
        speechSynthesis.speak(utt);
      } catch (err) {
        this.errorMsg = err instanceof Error ? err.message : String(err);
        this.renderTtsCard();
        resolve();
      }
    });
  }

  private async speakWithBrowserVoice(phrase: string): Promise<void> {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    this.stopPlayback();
    const seqId = this.playbackSeqId;
    const segments = phrase
      .split(/[.!?]*\s*(?:\.\.\.+|…)\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (let i = 0; i < segments.length; i++) {
      if (this.playbackSeqId !== seqId) return;
      await this.speakSingleBrowserSegment(segments[i]);
      if (this.playbackSeqId !== seqId || i >= segments.length - 1) return;
      const pauseMs = Math.round(1400 / Math.max(0.7, Math.min(1.8, this.rate || 1.0)));
      await new Promise<void>((resolve) => {
        this.browserPauseTimer = window.setTimeout(() => {
          this.browserPauseTimer = 0;
          resolve();
        }, pauseMs);
      });
    }
  }

  private async playPhrase(phrase: string): Promise<void> {
    const clean = phrase.trim();
    if (!clean || this.isDownloadingSelected()) return;
    if (!isPiperVoiceURI(this.selectedUri)) {
      this.errorMsg = "";
      await this.speakWithBrowserVoice(clean);
      return;
    }
    const desc = this.findVoice(this.selectedUri);
    if (desc && this.needsUnlockModal(desc)) {
      this.promptVoiceUnlock(desc, () => {
        void this.playPhrase(clean);
      });
      return;
    }
    this.errorMsg = "";
    this.renderTtsCard();
    try {
      const ctx = this.ensureAudioCtx();
      if (ctx.state !== "running") {
        await ctx.resume();
      }
      this.stopPlayback();
      await this.piper.speak(clean, this.selectedUri, this.rate, this.volume, ctx);
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.renderTtsCard();
    }
  }

  private handleChange = (e: Event): void => {
    const input = e.target as HTMLInputElement | HTMLSelectElement;
    if (input.name === "voice") {
      const nextUri = input.value;
      const desc = this.findVoice(nextUri);
      if (desc && this.needsUnlockModal(desc)) {
        this.syncSelectDom();
        this.promptVoiceUnlock(desc);
        return;
      }
      this.applyVoiceSelection(nextUri);
    } else if (input.name === "rate") {
      this.rate = Number(input.value) || 1.0;
      this.renderTtsCard();
    } else if (input.name === "volume") {
      this.volume = Number(input.value);
      if (!Number.isFinite(this.volume)) this.volume = 1.0;
      this.renderTtsCard();
    }
  };

  private handleInput = (e: Event): void => {
    const input = e.target as HTMLInputElement;
    if (input.name === "testPhrase") {
      this.testPhrase = input.value;
      input.classList.toggle("flasher-pass-input", Boolean(input.value));
      const wrap = input.parentElement;
      const existingReset = wrap?.querySelector<HTMLButtonElement>('[data-action="reset-phrase"]');
      if (input.value && wrap && !existingReset) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "flasher-pass-toggle rule-inline-btn is-active";
        btn.dataset.action = "reset-phrase";
        btn.title = "Reset sample phrase to default";
        btn.innerHTML = icons.reset(14);
        wrap.appendChild(btn);
      } else if (!input.value && existingReset) {
        existingReset.remove();
      }
      return;
    }
    if (input.type === "range") {
      const min = Number(input.min || 0);
      const max = Number(input.max || 1);
      const val = Number(input.value);
      const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
      input.style.setProperty("--range-pct", `${pct.toFixed(1)}%`);
      const out = this.el.querySelector<HTMLElement>(`[data-out="${input.name}"]`);
      if (out) {
        out.textContent =
          input.name === "rate" ? `${val.toFixed(2)}×` : `${Math.round(val * 100)}%`;
      }
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const input = e.target as HTMLInputElement;
    if (input.name === "testPhrase" && e.key === "Enter") {
      e.preventDefault();
      void this.playPhrase(input.value || DEFAULT_TEST_PHRASE);
    }
  };

  private handleClick = (e: Event): void => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const sampleBtn = target.closest<HTMLButtonElement>("[data-demo-sample]");
    if (sampleBtn) {
      const phrase = sampleBtn.dataset.demoSample ?? "";
      void this.playPhrase(phrase);
      return;
    }
    if (target.closest("[data-action=test]") || target.closest("[data-demo-speak-custom]")) {
      const phraseInput = this.el.querySelector<HTMLInputElement>('input[name="testPhrase"]');
      const text = phraseInput ? phraseInput.value || DEFAULT_TEST_PHRASE : DEFAULT_TEST_PHRASE;
      void this.playPhrase(text);
      return;
    }
    if (target.closest("[data-action=cache-neural]")) {
      this.preloadSelected();
      return;
    }
    if (target.closest("[data-action=reset-rate]")) {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.rate = 1.0;
      this.renderTtsCard();
      return;
    }
    if (target.closest("[data-action=reset-volume]")) {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.volume = 1.0;
      this.renderTtsCard();
      return;
    }
    if (target.closest("[data-action=reset-phrase]")) {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.testPhrase = "";
      this.renderTtsCard();
      return;
    }
    if (target.closest("[data-demo-stop]")) {
      this.stopPlayback();
      return;
    }
    if (target.closest("[data-demo-view-license]")) {
      const desc = this.findVoice(this.selectedUri);
      if (desc && requiresVoiceLicense(desc)) {
        openVoiceLicenseModal(desc, {
          isCached: this.piper.isVoiceCached(desc.uri) || this.piper.isVoiceLoaded(desc.uri),
          readOnly: true,
        });
      }
    }
  };

  private buildTtsCardInnerHtml(): string {
    const activeURI = this.selectedUri;
    const osVoices = this.browserVoices();

    const piperGroup = `<optgroup label="Studio Voices (Offline)">${this.voices
      .map((v) => {
        const cached = this.piper.isVoiceCached(v.uri);
        const suffix = cached ? " · ✓ Cached" : "";
        return `<option value="${esc(v.uri)}"${v.uri === activeURI ? " selected" : ""}>${esc(
          v.name
        )}${suffix}</option>`;
      })
      .join("")}</optgroup>`;

    const offlineOsVoices = osVoices.filter((v) => isOfflineSystemVoice(v));
    const onlineOsVoices = osVoices.filter((v) => !isOfflineSystemVoice(v));
    const renderOsOpt = (v: SpeechSynthesisVoice) =>
      `<option value="${esc(v.voiceURI)}"${
        v.voiceURI === activeURI ? " selected" : ""
      }>${esc(v.name)} · ${esc(v.lang)}</option>`;

    const offlineBrowserOpts = [
      `<option value="system"${activeURI === "system" ? " selected" : ""}>System default (English)</option>`,
    ]
      .concat(offlineOsVoices.map(renderOsOpt))
      .join("");
    const onlineBrowserGroup =
      onlineOsVoices.length > 0
        ? `<optgroup label="Online Voices (English)">${onlineOsVoices.map(renderOsOpt).join("")}</optgroup>`
        : "";
    const browserGroup = `<optgroup label="Device Voices · Offline (English)">${offlineBrowserOpts}</optgroup>${onlineBrowserGroup}`;

    const activeDesc = this.findVoice(activeURI);
    const showLicBtn = Boolean(activeDesc && requiresVoiceLicense(activeDesc));
    const licBtnHtml = `<button class="btn btn-sm btn-ghost" data-demo-view-license type="button" style="display:${
      showLicBtn ? "inline" : "none"
    };">About &amp; license</button>`;

    let neuralStatusHtml = "";
    if (isPiperVoiceURI(activeURI)) {
      const dlPct = this.piper.getDownloadProgress(activeURI);
      const cached = this.piper.isVoiceCached(activeURI);
      if (dlPct !== null) {
        neuralStatusHtml = `<span class="note announcer-dl-note" data-demo-status-badge role="status" aria-live="polite"><span class="announcer-dl-text">Downloading offline neural voice model…<span class="announcer-dl-pct" data-neural-pct>${dlPct}%</span></span><span class="slaprf-indeterminate-track announcer-dl-track" role="progressbar" aria-label="Downloading offline neural voice model"><span class="slaprf-indeterminate-bar"></span></span></span> ${licBtnHtml}`;
      } else if (cached) {
        neuralStatusHtml = `<span class="note" data-demo-status-badge>Offline neural voice cached in browser storage (OPFS) ✓</span> ${licBtnHtml}`;
      } else {
        neuralStatusHtml = `<button class="btn btn-sm btn-ghost" data-action="cache-neural" type="button">Download for offline use</button> ${licBtnHtml}`;
      }
    } else {
      neuralStatusHtml = licBtnHtml;
    }

    const samplePhrase = this.testPhrase !== "" ? this.testPhrase : DEFAULT_TEST_PHRASE;
    const rateVal = Number.isFinite(this.rate) ? this.rate : 1.0;
    const volVal = Number.isFinite(this.volume) ? this.volume : 1.0;
    const ratePct = Math.max(0, Math.min(100, ((rateVal - 0.8) / (1.6 - 0.8)) * 100)).toFixed(1);
    const volPct = Math.max(0, Math.min(100, volVal * 100)).toFixed(1);

    return `
      <div class="card-body">
        <div>
          <div class="option-title">Text to speech</div>
          <div class="option-sub">Choose an offline studio or system voice, adjust speaking speed and volume, and test a sample callout.</div>
        </div>
        <div class="form-grid">
          <label class="field">
            <span>Voice</span>
            <select class="input" name="voice" data-demo-voice aria-label="Voice model">${piperGroup}${browserGroup}</select>
          </label>
          <label class="field">
            <span><span>Speed</span><span class="field-meta"><em data-out="rate">${rateVal.toFixed(2)}×</em>${
              Math.abs(rateVal - 1.0) > 0.001
                ? `<button type="button" class="field-reset-btn" data-action="reset-rate" title="Reset speed to default (1.00×)">${icons.reset(12)}</button>`
                : ""
            }</span></span>
            <input type="range" name="rate" min="0.8" max="1.6" step="0.05" value="${rateVal}" style="--range-pct:${ratePct}%" />
          </label>
          <label class="field">
            <span><span>Volume</span><span class="field-meta"><em data-out="volume">${Math.round(volVal * 100)}%</em>${
              Math.abs(volVal - 1.0) > 0.001
                ? `<button type="button" class="field-reset-btn" data-action="reset-volume" title="Reset volume to default (100%)">${icons.reset(12)}</button>`
                : ""
            }</span></span>
            <input type="range" name="volume" min="0" max="1" step="0.05" value="${volVal}" style="--range-pct:${volPct}%" />
          </label>
        </div>
        <div class="check-row announcer-test-row" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <div class="flasher-pass-wrap has-inline-action" style="flex:1 1 220px;max-width:340px;">
            <input
              class="input ${this.testPhrase ? "flasher-pass-input" : ""}"
              type="text"
              name="testPhrase"
              data-demo-custom-input
              value="${esc(samplePhrase)}"
              placeholder="${esc(DEFAULT_TEST_PHRASE)}"
              aria-label="Sample voice test sentence"
            />
            ${
              this.testPhrase
                ? `<button type="button" class="flasher-pass-toggle rule-inline-btn is-active" data-action="reset-phrase" title="Reset sample phrase to default">${icons.reset(14)}</button>`
                : ""
            }
          </div>
          <button class="btn btn-sm" data-action="test" data-demo-speak-custom type="button"${
            this.isDownloadingSelected() ? " disabled" : ""
          }>Test voice</button>
          ${neuralStatusHtml}
        </div>
        ${
          this.errorMsg
            ? `<div data-demo-error style="margin-top: 10px; font-size: 12.5px; color: #ef4444;">${esc(
                this.errorMsg
              )}</div>`
            : `<div data-demo-error style="display: none;"></div>`
        }
      </div>`;
  }

  private renderTtsCard(): void {
    this.syncPlaybackControlsDisabled();
    const active = document.activeElement;
    if (
      active instanceof HTMLInputElement &&
      active.name === "testPhrase" &&
      this.el.contains(active)
    ) {
      return;
    }
    const ttsCard = this.el.querySelector<HTMLElement>("[data-vt-tts-card]");
    if (!ttsCard) return;
    ttsCard.innerHTML = this.buildTtsCardInnerHtml();
    scanCustomSelects(ttsCard);
    this.syncPlaybackControlsDisabled();
  }

  private renderInitial(): void {
    const samplesDisabled = this.isDownloadingSelected() ? " disabled" : "";
    this.el.innerHTML = `
      <div class="vt-stack">
        <div class="card card-flush" data-vt-tts-card>
          ${this.buildTtsCardInnerHtml()}
        </div>

        <div class="card card-flush">
          <div class="card-body">
            <div class="vt-samples-head">
              <div>
                <div class="option-title">Sample callouts</div>
                <div class="option-sub">Click any race callout below to hear it with the selected voice, speed, and volume.</div>
              </div>
              <button type="button" class="btn btn-ghost btn-sm" data-demo-stop>Stop</button>
            </div>
            <ul class="vt-samples-list">
              ${VOICE_TESTER_SAMPLES.map(
                (phrase) => `
                <li>
                  <button
                    type="button"
                    class="vt-sample-btn"
                    data-demo-sample="${esc(phrase)}"${samplesDisabled}
                  >
                    <span class="vt-sample-play">${PLAY_ICON}</span>
                    <span>${esc(phrase)}</span>
                  </button>
                </li>`
              ).join("")}
            </ul>
          </div>
        </div>
      </div>
    `;
    scanCustomSelects(this.el);
  }
}
