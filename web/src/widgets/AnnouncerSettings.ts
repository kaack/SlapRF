import { Component } from "../core/component";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { Announcer } from "../services/announcer";
import { DEFAULT_PIPER_VOICE_URI, isPiperVoiceURI } from "../services/piper_tts";

/** Setup section for the voice announcer. Settings persist in this browser. */
export class AnnouncerSettings extends Component {
  private readonly announcer: Announcer;
  private renderedDownloadingURI: string | null = null;
  private renderedSettingsKey = "";

  constructor(el: HTMLElement, announcer: Announcer) {
    super(el);
    this.announcer = announcer;
    el.addEventListener("change", this.handleChange);
    el.addEventListener("input", this.handleInput);
    el.addEventListener("click", this.handleClick);
    el.addEventListener("keydown", this.handleKeyDown);
    this.onDispose(() => {
      el.removeEventListener("change", this.handleChange);
      el.removeEventListener("input", this.handleInput);
      el.removeEventListener("click", this.handleClick);
      el.removeEventListener("keydown", this.handleKeyDown);
    });
    this.onDispose(
      announcer.subscribe(() => {
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && active.name === "testPhrase" && this.el.contains(active)) {
          return;
        }
        const activeURI = this.announcer.activeVoiceURI();
        const trackedURI = isPiperVoiceURI(activeURI) ? activeURI : DEFAULT_PIPER_VOICE_URI;
        const dlPct = this.announcer.piper.getDownloadProgress(trackedURI);
        if (
          dlPct !== null &&
          this.renderedDownloadingURI === trackedURI &&
          this.settingsKey() === this.renderedSettingsKey
        ) {
          const pctEl = this.el.querySelector<HTMLElement>("[data-neural-pct]");
          if (pctEl) {
            pctEl.textContent = `${dlPct}%`;
            return;
          }
        }
        this.render();
      })
    );
    this.render();
  }

  private settingsKey(): string {
    const p = this.announcer.settings;
    return [
      p.enabled,
      p.qualifierLapCallouts,
      p.raceLapCallouts,
      p.keepScreenAwake,
      p.voiceURI,
      p.rate,
      p.volume,
      p.testPhrase ?? "",
    ].join("|");
  }

  private handleChange = (e: Event): void => {
    const input = e.target as HTMLInputElement | HTMLSelectElement;
    switch (input.name) {
      case "enabled":
        this.announcer.update({ enabled: (input as HTMLInputElement).checked });
        break;
      case "qualifierLapCallouts":
        this.announcer.update({ qualifierLapCallouts: (input as HTMLInputElement).checked });
        break;
      case "raceLapCallouts":
        this.announcer.update({ raceLapCallouts: (input as HTMLInputElement).checked });
        break;
      case "keepScreenAwake":
        this.announcer.update({ keepScreenAwake: (input as HTMLInputElement).checked });
        break;
      case "voice":
        this.announcer.update({ voiceURI: input.value });
        break;
      case "rate":
        this.announcer.update({ rate: Number(input.value) });
        break;
      case "volume":
        this.announcer.update({ volume: Number(input.value) });
        break;
    }
  };

  /** Live readout while dragging a slider (the setting itself is saved on release). */
  private handleInput = (e: Event): void => {
    const input = e.target as HTMLInputElement;
    if (input.name === "testPhrase") {
      this.announcer.update({ testPhrase: input.value });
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
    }
    const out = this.el.querySelector<HTMLElement>(`[data-out="${input.name}"]`);
    if (!out) return;
    out.textContent = input.name === "rate" ? `${Number(input.value).toFixed(2)}×` : `${Math.round(Number(input.value) * 100)}%`;
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const input = e.target as HTMLInputElement;
    if (input.name === "testPhrase" && e.key === "Enter") {
      e.preventDefault();
      this.announcer.test(input.value);
    }
  };

  private handleClick = (e: Event): void => {
    const target = e.target as HTMLElement;
    if (target.closest("[data-action=test]")) {
      const phraseInput = this.el.querySelector<HTMLInputElement>('input[name="testPhrase"]');
      this.announcer.test(phraseInput ? phraseInput.value : undefined);
    } else if (target.closest("[data-action=cache-neural]")) {
      void this.announcer.piper.preloadVoice(this.announcer.activeVoiceURI()).catch(() => undefined);
    } else if (target.closest("[data-action=restore-defaults]")) {
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.announcer.resetVoiceDefaults();
    } else if (target.closest("[data-action=reset-rate]")) {
      this.announcer.update({ rate: 1.0 });
    } else if (target.closest("[data-action=reset-volume]")) {
      this.announcer.update({ volume: 1.0 });
    } else if (target.closest("[data-action=reset-phrase]")) {
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.announcer.update({ testPhrase: "" });
    }
  };

  private render(): void {
    if (!this.announcer.supported) {
      this.el.innerHTML = `<div class="card"><p class="note">This browser doesn't support speech synthesis. Use Chrome, Edge or Safari.</p></div>`;
      return;
    }
    const p = this.announcer.settings;
    const voices = this.announcer.voices();
    const piperVoices = this.announcer.piperVoices();
    const activeURI = this.announcer.activeVoiceURI();

    const piperGroup = `<optgroup label="Built-in Neural Voices (Offline WASM)">${piperVoices
      .map((v) => {
        const cached = this.announcer.piper.isVoiceCached(v.uri);
        const suffix = cached ? " · ✓ Cached" : "";
        return `<option value="${esc(v.uri)}" ${v.uri === activeURI ? "selected" : ""}>${esc(v.name)}${suffix}</option>`;
      })
      .join("")}</optgroup>`;

    const browserOpts = [`<option value="system" ${activeURI === "system" ? "selected" : ""}>System default (English)</option>`]
      .concat(
        voices.map(
          (v) =>
            `<option value="${esc(v.voiceURI)}" ${v.voiceURI === activeURI ? "selected" : ""}>${esc(v.name)} · ${esc(v.lang)}</option>`
        )
      )
      .join("");
    const browserGroup = `<optgroup label="Browser & OS Voices (English)">${browserOpts}</optgroup>`;

    let neuralStatusHtml = "";
    this.renderedSettingsKey = this.settingsKey();
    this.renderedDownloadingURI = null;
    if (isPiperVoiceURI(activeURI)) {
      const dlPct = this.announcer.piper.getDownloadProgress(activeURI);
      const cached = this.announcer.piper.isVoiceCached(activeURI);
      if (dlPct !== null) {
        this.renderedDownloadingURI = activeURI;
        neuralStatusHtml = `<span class="note announcer-dl-note">Downloading offline neural voice model…<span class="announcer-dl-pct" data-neural-pct>${dlPct}%</span></span>`;
      } else if (cached) {
        neuralStatusHtml = `<span class="note">Offline neural voice cached in browser storage (OPFS) ✓</span>`;
      } else {
        neuralStatusHtml = `<button class="btn btn-sm btn-ghost" data-action="cache-neural" type="button">Download for offline use</button>`;
      }
    } else if (!p.voiceExplicit) {
      const bgPct = this.announcer.piper.getDownloadProgress(DEFAULT_PIPER_VOICE_URI);
      if (bgPct !== null) {
        this.renderedDownloadingURI = DEFAULT_PIPER_VOICE_URI;
        neuralStatusHtml = `<span class="note announcer-dl-note">Downloading offline neural voice model…<span class="announcer-dl-pct" data-neural-pct>${bgPct}%</span></span>`;
      }
    }

    const defaultSample = this.announcer.defaultTestPhrase();
    const samplePhrase = p.testPhrase !== undefined && p.testPhrase !== "" ? p.testPhrase : defaultSample;
    const rateVal = Number.isFinite(p.rate) ? p.rate : 1.0;
    const volVal = Number.isFinite(p.volume) ? p.volume : 1.0;
    const ratePct = Math.max(0, Math.min(100, ((rateVal - 0.8) / (1.6 - 0.8)) * 100)).toFixed(1);
    const volPct = Math.max(0, Math.min(100, volVal * 100)).toFixed(1);

    this.el.innerHTML = `
      <div class="card">
        <div class="option-row">
          <div>
            <div class="option-title">Voice announcer</div>
            <div class="option-sub">Calls out pilot name and lap time at the start timer (e.g. “Vanover, 14.08”). Built-in Piper neural voices run offline in the browser.</div>
          </div>
          <label class="switch switch-lg"><input type="checkbox" name="enabled" ${p.enabled ? "checked" : ""} /><span></span></label>
        </div>
      </div>

      <div class="card">
        <div class="option-row">
          <div>
            <div class="option-title">Qualifier lap callouts</div>
            <div class="option-sub">Speak pilot name and lap time during Qualifying and Open Qualifier heats (enabled by default; can also be toggled next to the Race Control clock).</div>
          </div>
          <label class="switch switch-lg"><input type="checkbox" name="qualifierLapCallouts" ${p.qualifierLapCallouts !== false ? "checked" : ""} /><span></span></label>
        </div>
      </div>

      <div class="card">
        <div class="option-row">
          <div>
            <div class="option-title">Race heat lap callouts</div>
            <div class="option-sub">Speak pilot name and lap time during head-to-head bracket &amp; mains heats. When off, Start/Finish crossings play an instant gate-pass beep only while start horns, holeshot, and finish callouts stay active.</div>
          </div>
          <label class="switch switch-lg"><input type="checkbox" name="raceLapCallouts" ${p.raceLapCallouts ? "checked" : ""} /><span></span></label>
        </div>
      </div>

      <div class="card">
        <div class="option-row">
          <div>
            <div class="option-title">Keep screen awake</div>
            <div class="option-sub">Prevents your phone, tablet, or laptop from dimming or auto-locking while SlapRF is open on the bench.</div>
          </div>
          <label class="switch switch-lg"><input type="checkbox" name="keepScreenAwake" ${p.keepScreenAwake !== false ? "checked" : ""} /><span></span></label>
        </div>
      </div>

      <div class="card card-flush">
        <div class="card-body">
          <div>
            <div class="option-title">Text to speech</div>
            <div class="option-sub">Choose an offline neural or system voice, adjust speaking speed and volume, and test a sample callout.</div>
          </div>
          <div class="form-grid">
            <label class="field">
              <span>Voice</span>
              <select class="input" name="voice">${piperGroup}${browserGroup}</select>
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
                class="input ${p.testPhrase ? "flasher-pass-input" : ""}"
                type="text"
                name="testPhrase"
                value="${esc(samplePhrase)}"
                placeholder="${esc(defaultSample)}"
                aria-label="Sample voice test sentence"
              />
              ${
                p.testPhrase
                  ? `<button type="button" class="flasher-pass-toggle rule-inline-btn is-active" data-action="reset-phrase" title="Reset sample phrase to default">${icons.reset(14)}</button>`
                  : ""
              }
            </div>
            <button class="btn btn-sm" data-action="test" type="button">Test voice</button>
            ${neuralStatusHtml}
          </div>
        </div>
        <div class="rules-foot">
          <p class="note">Applies to spoken lap and holeshot callouts.</p>
          <button class="btn btn-ghost btn-sm" type="button" data-action="restore-defaults">Restore defaults</button>
        </div>
      </div>`;
  }
}
