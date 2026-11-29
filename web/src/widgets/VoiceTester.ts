import { Component } from "../core/component";
import { closeCustomSelect, scanCustomSelects } from "../core/custom_select";
import { esc } from "../core/format";
import {
  DEFAULT_PIPER_VOICE_URI,
  PIPER_VOICES,
  PiperNeuralTts,
  PiperVoiceDescriptor,
  readPreviewVoiceQuery,
  SLAPRF_HF_VOICES_BASE,
} from "../services/piper_tts";

export const TESTER_GUEST_VOICE_URI = "piper:en_US-slaprf_guest1-medium";

const TESTER_VOICES: PiperVoiceDescriptor[] = [
  ...PIPER_VOICES,
  {
    uri: TESTER_GUEST_VOICE_URI,
    voiceId: "en_US-slaprf_guest1-medium",
    name: "Piper Neural · Guest Studio (Offline)",
    lang: "en-US",
    localModelPath: "./voices/en_US-slaprf_guest1-medium.onnx",
    modelPath: `${SLAPRF_HF_VOICES_BASE}/en_US-slaprf_guest1-medium.onnx`,
  },
];

export const VOICE_TESTER_SAMPLES: string[] = [
  "Vanover, 14.08",
  "Heads Up, 11.23",
  "Sofia, 13.47, last lap",
  "MinChan, 9.4",
  "Pilots, arm your quads.",
  "In less than 5",
  "Vanover finishes 1st",
  "Time expired, finish your lap and land.",
  "Flight line call for Qualifying Round 1, Heat 2. Vanover on Raceband 1, Heads Up on Raceband 3, MinChan on Raceband 6, Sofia on Raceband 8.",
  "Attention pilots. Mateo, switch to Fatshark 4. Evelyn, switch to Raceband 7.",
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
  private customPhrase = "Vanover, 14.08";
  private audioCtx: AudioContext | null = null;
  private errorMsg = "";

  constructor(el: HTMLElement, opts: VoiceTesterOptions = {}) {
    super(el);
    this.piper = opts.piper ?? new PiperNeuralTts(() => this.syncStatusDom());
    if (opts.onExternalStatus) {
      this.onDispose(opts.onExternalStatus(() => this.syncStatusDom()));
    }

    const previewDesc = readPreviewVoiceQuery(opts.search, opts.hash);
    const knownMatch = previewDesc
      ? TESTER_VOICES.find(
          (v) => v.uri === previewDesc.uri || v.voiceId.toLowerCase() === previewDesc.voiceId.toLowerCase()
        )
      : undefined;
    if (previewDesc && !knownMatch) {
      this.voices = [previewDesc, ...TESTER_VOICES];
      this.selectedUri = previewDesc.uri;
    } else {
      this.voices = [...TESTER_VOICES];
      this.selectedUri = knownMatch?.uri ?? DEFAULT_PIPER_VOICE_URI;
    }

    this.renderInitial();

    if (previewDesc) {
      this.preloadSelected();
    }

    this.onDispose(() => {
      closeCustomSelect();
      this.piper.stop();
      if (this.audioCtx) {
        if (typeof this.audioCtx.close === "function") {
          void this.audioCtx.close().catch(() => undefined);
        }
        this.audioCtx = null;
      }
    });
  }

  public preloadSelected(): void {
    void this.piper.preloadVoice(this.selectedUri).catch((err) => {
      this.errorMsg = err instanceof Error ? err.message : String(err);
      this.syncStatusDom();
    });
    this.syncStatusDom();
  }

  public stopPlayback(): void {
    this.piper.stop();
    this.syncStatusDom();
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

  private async playPhrase(phrase: string): Promise<void> {
    const clean = phrase.trim();
    if (!clean) return;
    this.errorMsg = "";
    this.syncStatusDom();
    try {
      const ctx = this.ensureAudioCtx();
      if (ctx.state !== "running") {
        await ctx.resume();
      }
      this.piper.stop();
      await this.piper.speak(clean, this.selectedUri, 1.0, 1.0, ctx);
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.syncStatusDom();
    }
  }

  private renderInitial(): void {
    this.el.innerHTML = `
      <div style="padding-top: 0.5rem;">
        <h1 style="margin: 0 0 1rem 0; font-size: 1.45rem; font-weight: 600; color: var(--doc-text-strong);">Announcer</h1>

        <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; max-width: 680px;">
          <input
            type="text"
            class="input"
            data-demo-custom-input
            value="${esc(this.customPhrase)}"
            placeholder="Enter text to speak..."
            style="flex: 1 1 280px;"
          />
          <button
            type="button"
            class="sw-action-btn"
            data-demo-speak-custom
            style="height: 34px; padding: 0 0.85rem; font-size: 0.84rem;"
          >Speak</button>
          <button
            type="button"
            class="sw-action-btn"
            data-demo-stop
            style="height: 34px; padding: 0 0.85rem; font-size: 0.84rem;"
          >Stop</button>
        </div>

        <div style="margin-top: 0.65rem; display: flex; align-items: center; gap: 0.75rem; flex-wrap: wrap;">
          <div style="width: 240px; max-width: 100%;">
            <select
              class="input"
              data-demo-voice
              aria-label="Voice model"
            >
              ${this.voices
                .map(
                  (v) =>
                    `<option value="${esc(v.uri)}"${
                      v.uri === this.selectedUri ? " selected" : ""
                    }>${esc(v.name.replace(/^Piper Neural\s*·\s*/i, ""))}</option>`
                )
                .join("")}
            </select>
          </div>
          <span
            data-demo-status-badge
            style="font-size: 0.8125rem; color: var(--doc-text-muted); font-variant-numeric: tabular-nums;"
          ></span>
        </div>

        <div
          data-demo-error
          style="display: none; margin-top: 0.6rem; font-size: 0.82rem; color: #ef4444;"
        ></div>

        <ul style="list-style: none; padding: 0; margin: 1.5rem 0 0 0; display: flex; flex-direction: column; gap: 0.45rem;">
          ${VOICE_TESTER_SAMPLES.map(
            (phrase) => `
            <li style="margin: 0; padding: 0;">
              <button
                type="button"
                data-demo-sample="${esc(phrase)}"
                style="display: inline-flex; align-items: baseline; gap: 0.5rem; background: none; border: none; padding: 0.15rem 0; margin: 0; color: var(--doc-text); font: inherit; font-size: 0.92rem; line-height: 1.55; text-align: left; cursor: pointer;"
              >
                <span style="color: var(--doc-text-muted); flex-shrink: 0; transform: translateY(1px);">${PLAY_ICON}</span>
                <span>${esc(phrase)}</span>
              </button>
            </li>`
          ).join("")}
        </ul>
      </div>
    `;

    scanCustomSelects(this.el);
    const voiceSel = this.el.querySelector<HTMLSelectElement>("[data-demo-voice]");
    if (voiceSel) {
      this.listen(voiceSel, "change", () => {
        this.selectedUri = voiceSel.value;
        this.errorMsg = "";
        this.piper.stop();
        this.preloadSelected();
      });
    }

    const customIn = this.el.querySelector<HTMLInputElement>("[data-demo-custom-input]");
    if (customIn) {
      this.listen(customIn, "input", () => {
        this.customPhrase = customIn.value;
      });
      this.listen(customIn, "keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void this.playPhrase(this.customPhrase);
        }
      });
    }

    this.listen(this.el, "click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const sampleBtn = target.closest<HTMLButtonElement>("[data-demo-sample]");
      if (sampleBtn) {
        const phrase = sampleBtn.dataset.demoSample ?? "";
        void this.playPhrase(phrase);
        return;
      }
      if (target.closest("[data-demo-speak-custom]")) {
        void this.playPhrase(this.customPhrase);
        return;
      }
      if (target.closest("[data-demo-stop]")) {
        this.stopPlayback();
      }
    });

    this.syncStatusDom();
  }

  private syncStatusDom(): void {
    const badge = this.el.querySelector<HTMLElement>("[data-demo-status-badge]");
    const errEl = this.el.querySelector<HTMLElement>("[data-demo-error]");
    const dlPct = this.piper.getDownloadProgress(this.selectedUri);

    if (badge) {
      badge.textContent = dlPct !== null ? `Downloading ${dlPct}%` : "";
    }

    if (errEl) {
      if (this.errorMsg) {
        errEl.textContent = this.errorMsg;
        errEl.style.display = "block";
      } else {
        errEl.textContent = "";
        errEl.style.display = "none";
      }
    }
  }
}
