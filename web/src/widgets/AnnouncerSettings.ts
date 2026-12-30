import { Component } from "../core/component";
import { scanCustomSelects } from "../core/custom_select";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { getActiveLocale, getLocaleMeta, subscribeLocale, t } from "../i18n";
import { isMobileClientRuntime, sharedAiAssistantService } from "../services/ai_assistant_service";
import { Announcer } from "../services/announcer";
import {
  getPhononLicenseTarget,
  isPhononAnnouncerVoiceURI,
  isRemotePhononVoiceURI,
} from "../services/phonon_tts";
import {
  DEFAULT_PIPER_VOICE_URI,
  getPiperVoice,
  isOfflineSystemVoice,
  isPiperVoiceURI,
  PiperVoiceDescriptor,
} from "../services/piper_tts";
import {
  hasAcceptedVoiceLicense,
  requiresVoiceLicense,
} from "../services/voice_license";
import { closeVoiceLicenseModal, openVoiceLicenseModal } from "./VoiceLicenseModal";

/** Setup section for the voice announcer. Settings persist in this browser. */
export class AnnouncerSettings extends Component {
  private readonly announcer: Announcer;
  private renderedDownloadingURI: string | null = null;
  private renderedSettingsKey = "";
  private ttsMobileExpanded = false;
  private pointerDownInEl = false;
  private pendingRenderAfterPointer = false;
  private pointerFlushTimer: number | null = null;

  constructor(el: HTMLElement, announcer: Announcer) {
    super(el);
    this.announcer = announcer;
    el.addEventListener("pointerdown", this.handlePointerDown);
    el.addEventListener("change", this.handleChange);
    el.addEventListener("input", this.handleInput);
    el.addEventListener("click", this.handleClick);
    el.addEventListener("keydown", this.handleKeyDown);
    this.onDispose(() => {
      closeVoiceLicenseModal();
      if (this.pointerFlushTimer !== null) {
        window.clearTimeout(this.pointerFlushTimer);
        this.pointerFlushTimer = null;
      }
      el.removeEventListener("pointerdown", this.handlePointerDown);
      el.removeEventListener("change", this.handleChange);
      el.removeEventListener("input", this.handleInput);
      el.removeEventListener("click", this.handleClick);
      el.removeEventListener("keydown", this.handleKeyDown);
    });
    this.onDispose(
      announcer.subscribe(() => {
        this.handleSubscriberUpdate();
      })
    );
    this.onDispose(
      subscribeLocale(() => {
        this.render();
      })
    );
    this.onDispose(
      sharedAiAssistantService.audioOutput.subscribe(() => {
        if (this.pointerDownInEl) {
          this.pendingRenderAfterPointer = true;
          return;
        }
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && active.name === "testPhrase" && this.el.contains(active)) {
          return;
        }
        this.render();
      })
    );
    void sharedAiAssistantService.audioOutput.refreshDevices(false);
    this.render();
  }

  private handlePointerDown = (): void => {
    this.pointerDownInEl = true;
    const onRelease = () => {
      window.removeEventListener("pointerup", onRelease, true);
      window.removeEventListener("pointercancel", onRelease, true);
      // Defer releasing pointer guard until after `mouseup` + `click` finish in this turn,
      // so background voice download progress ticks never detach a button mid-click.
      if (this.pointerFlushTimer !== null) {
        window.clearTimeout(this.pointerFlushTimer);
      }
      this.pointerFlushTimer = window.setTimeout(() => {
        this.pointerFlushTimer = null;
        this.pointerDownInEl = false;
        if (this.pendingRenderAfterPointer) {
          this.pendingRenderAfterPointer = false;
          this.handleSubscriberUpdate();
        }
      }, 0);
    };
    window.addEventListener("pointerup", onRelease, true);
    window.addEventListener("pointercancel", onRelease, true);
  };

  private handleSubscriberUpdate(): void {
    const testBtn = this.el.querySelector<HTMLButtonElement>('[data-action="test"]');
    if (testBtn) {
      testBtn.disabled = this.isDownloadingActiveVoice();
    }
    if (this.pointerDownInEl) {
      this.pendingRenderAfterPointer = true;
      return;
    }
    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.name === "testPhrase" && this.el.contains(active)) {
      return;
    }
    const activeURI = this.announcer.activeVoiceURI();
    const isRemotePhonon = isRemotePhononVoiceURI(activeURI);
    const trackedURI = isRemotePhonon
      ? activeURI
      : isPiperVoiceURI(activeURI)
        ? activeURI
        : DEFAULT_PIPER_VOICE_URI;
    const dlPct = isRemotePhonon
      ? this.announcer.phonon.getDownloadProgress(trackedURI)
      : this.announcer.piper.getDownloadProgress(trackedURI);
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
  }

  private settingsKey(): string {
    const p = this.announcer.settings;
    return [
      getActiveLocale(),
      p.enabled,
      p.qualifierLapCallouts,
      p.raceLapCallouts,
      p.idleEasterEggs,
      p.keepScreenAwake,
      this.announcer.activeVoiceURI(),
      p.rate,
      p.volume,
      p.testPhrase ?? "",
      p.audioSinkId ?? "",
    ].join("|");
  }

  private needsVoiceUnlock(desc: PiperVoiceDescriptor): boolean {
    return !hasAcceptedVoiceLicense(desc);
  }

  private isDownloadingActiveVoice(): boolean {
    const activeURI = this.announcer.activeVoiceURI();
    if (isRemotePhononVoiceURI(activeURI)) {
      return this.announcer.phonon.getDownloadProgress(activeURI) !== null;
    }
    return (
      isPiperVoiceURI(activeURI) && this.announcer.piper.getDownloadProgress(activeURI) !== null
    );
  }

  private revertVoiceSelectDom(): void {
    const sel = this.el.querySelector<HTMLSelectElement>('select[name="voice"]');
    if (sel) {
      sel.value = this.announcer.activeVoiceURI();
      scanCustomSelects(this.el);
    }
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
      case "idleEasterEggs":
        this.announcer.update({ idleEasterEggs: (input as HTMLInputElement).checked });
        break;
      case "keepScreenAwake":
        this.announcer.update({ keepScreenAwake: (input as HTMLInputElement).checked });
        break;
      case "voice": {
        const nextURI = input.value;
        if (isRemotePhononVoiceURI(nextURI)) {
          const licTarget = getPhononLicenseTarget(nextURI);
          if (licTarget && !hasAcceptedVoiceLicense(licTarget)) {
            this.revertVoiceSelectDom();
            openVoiceLicenseModal(licTarget, {
              isCached:
                this.announcer.phonon.isVoiceCached(nextURI) ||
                this.announcer.phonon.isVoiceLoaded(nextURI),
              onAgree: () => {
                this.announcer.update({ voiceURI: nextURI });
              },
              onCancel: () => {
                this.revertVoiceSelectDom();
              },
            });
            break;
          }
        }
        if (isPiperVoiceURI(nextURI)) {
          const desc = this.announcer.piperVoices().find((v) => v.uri === nextURI) ?? getPiperVoice(nextURI);
          if (this.needsVoiceUnlock(desc)) {
            this.revertVoiceSelectDom();
            openVoiceLicenseModal(desc, {
              isCached:
                this.announcer.piper.isVoiceCached(desc.uri) ||
                this.announcer.piper.isVoiceLoaded(desc.uri),
              onAgree: () => {
                this.announcer.update({ voiceURI: desc.uri });
              },
              onCancel: () => {
                this.revertVoiceSelectDom();
              },
            });
            break;
          }
        }
        this.announcer.update({ voiceURI: nextURI });
        break;
      }
      case "rate":
        this.announcer.update({ rate: Number(input.value) });
        break;
      case "volume":
        this.announcer.update({ volume: Number(input.value) });
        break;
      case "audioSinkId":
        this.announcer.update({ audioSinkId: input.value });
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
      if (this.isDownloadingActiveVoice()) return;
      this.announcer.test(input.value);
    }
  };

  private handleClick = (e: Event): void => {
    const target = e.target as HTMLElement;
    if (target.closest("[data-action=toggle-tts-mobile]")) {
      this.ttsMobileExpanded = !this.ttsMobileExpanded;
      const card = this.el.querySelector<HTMLElement>("[data-tts-mobile-card]");
      const btn = this.el.querySelector<HTMLButtonElement>("[data-action=toggle-tts-mobile]");
      if (card) card.classList.toggle("is-mobile-expanded", this.ttsMobileExpanded);
      if (btn) btn.setAttribute("aria-expanded", String(this.ttsMobileExpanded));
      return;
    }
    if (target.closest("[data-action=detect-announcer-audio]")) {
      void sharedAiAssistantService.audioOutput.refreshDevices(true);
      return;
    }
    if (target.closest("[data-action=test]")) {
      if (this.isDownloadingActiveVoice()) return;
      const phraseInput = this.el.querySelector<HTMLInputElement>('input[name="testPhrase"]');
      this.announcer.test(phraseInput ? phraseInput.value : undefined);
    } else if (target.closest("[data-action=cache-neural]")) {
      const activeURI = this.announcer.activeVoiceURI();
      if (isRemotePhononVoiceURI(activeURI)) {
        const licTarget = getPhononLicenseTarget(activeURI);
        if (licTarget && !hasAcceptedVoiceLicense(licTarget)) {
          openVoiceLicenseModal(licTarget, {
            isCached:
              this.announcer.phonon.isVoiceCached(activeURI) ||
              this.announcer.phonon.isVoiceLoaded(activeURI),
            onAgree: () => {
              void this.announcer.phonon.preload(false, activeURI).catch(() => undefined);
            },
          });
          return;
        }
        void this.announcer.phonon.preload(false, activeURI).catch(() => undefined);
        return;
      }
      if (isPiperVoiceURI(activeURI)) {
        const desc = this.announcer.piperVoices().find((v) => v.uri === activeURI) ?? getPiperVoice(activeURI);
        if (this.needsVoiceUnlock(desc)) {
          openVoiceLicenseModal(desc, {
            isCached:
              this.announcer.piper.isVoiceCached(desc.uri) ||
              this.announcer.piper.isVoiceLoaded(desc.uri),
            onAgree: () => {
              void this.announcer.piper.preloadVoice(desc.uri).catch(() => undefined);
            },
          });
          return;
        }
      }
      void this.announcer.piper.preloadVoice(activeURI).catch(() => undefined);
    } else if (target.closest("[data-action=view-voice-license]")) {
      const activeURI = this.announcer.activeVoiceURI();
      if (isRemotePhononVoiceURI(activeURI)) {
        const licTarget = getPhononLicenseTarget(activeURI);
        if (licTarget) {
          openVoiceLicenseModal(licTarget, {
            isCached:
              this.announcer.phonon.isVoiceCached(activeURI) ||
              this.announcer.phonon.isVoiceLoaded(activeURI),
            readOnly: true,
          });
        }
        return;
      }
      if (isPiperVoiceURI(activeURI)) {
        const desc = this.announcer.piperVoices().find((v) => v.uri === activeURI) ?? getPiperVoice(activeURI);
        if (requiresVoiceLicense(desc)) {
          openVoiceLicenseModal(desc, {
            isCached:
              this.announcer.piper.isVoiceCached(desc.uri) ||
              this.announcer.piper.isVoiceLoaded(desc.uri),
            readOnly: true,
          });
        }
      }
    } else if (target.closest("[data-action=reset-rate]")) {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.pointerDownInEl = false;
      this.pendingRenderAfterPointer = false;
      this.announcer.update({ rate: 1.0 });
    } else if (target.closest("[data-action=reset-volume]")) {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.pointerDownInEl = false;
      this.pendingRenderAfterPointer = false;
      this.announcer.update({ volume: 1.0 });
    } else if (target.closest("[data-action=reset-phrase]")) {
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur?.();
      this.pointerDownInEl = false;
      this.pendingRenderAfterPointer = false;
      this.announcer.update({ testPhrase: "" });
    }
  };

  private render(): void {
    if (!this.announcer.supported) {
      this.el.innerHTML = `<div class="card"><p class="note">This browser doesn't support speech synthesis. Use Chrome, Edge or Safari.</p></div>`;
      return;
    }
    const p = this.announcer.settings;
    const locale = getActiveLocale();
    const isEn = locale === "en";
    const langName = getLocaleMeta(locale).nativeName;
    const voices = this.announcer.voices();
    const piperVoices = this.announcer.piperVoices();
    const phononVoices = this.announcer.phononVoices();
    const activeURI = this.announcer.activeVoiceURI();

    const piperGroup = isEn
      ? `<optgroup label="Studio Voices (Offline)">${piperVoices
          .map((v) => {
            const cached = this.announcer.piper.isVoiceCached(v.uri);
            const suffix = cached ? " · ✓ Cached" : "";
            return `<option value="${esc(v.uri)}" ${v.uri === activeURI ? "selected" : ""}>${esc(v.name)}${suffix}</option>`;
          })
          .join("")}</optgroup>`
      : "";

    const phononGroupLabel = isEn
      ? "Built-in Phonon Voices (Offline)"
      : t("announcer.phonon_offline_group", { lang: langName });
    const cachedBadge = t("announcer.cached_badge");
    const phononGroup =
      phononVoices.length > 0
        ? `<optgroup label="${esc(phononGroupLabel)}">${phononVoices
            .map((v) => {
              const suffix =
                !isEn && this.announcer.phonon.isVoiceCached(v.uri)
                  ? ` · ✓ ${esc(cachedBadge)}`
                  : "";
              return `<option value="${esc(v.uri)}" ${v.uri === activeURI ? "selected" : ""}>${esc(v.name)}${suffix}</option>`;
            })
            .join("")}</optgroup>`
        : "";

    const sysDefaultLabel = t("announcer.system_default_lang", { lang: langName });
    const offlineGroupLabel = t("announcer.offline_voices_group", { lang: langName });
    const onlineGroupLabel = t("announcer.online_voices_group", { lang: langName });
    const offlineVoices = voices.filter((v) => isOfflineSystemVoice(v));
    const onlineVoices = voices.filter((v) => !isOfflineSystemVoice(v));
    const renderVoiceOpt = (v: SpeechSynthesisVoice) =>
      `<option value="${esc(v.voiceURI)}" ${v.voiceURI === activeURI ? "selected" : ""}>${esc(v.name)} · ${esc(v.lang)}</option>`;

    const offlineOpts = [
      `<option value="system" ${activeURI === "system" ? "selected" : ""}>${esc(sysDefaultLabel)}</option>`,
    ]
      .concat(offlineVoices.map(renderVoiceOpt))
      .join("");
    const onlineGroup =
      onlineVoices.length > 0
        ? `<optgroup label="${esc(onlineGroupLabel)}">${onlineVoices.map(renderVoiceOpt).join("")}</optgroup>`
        : "";
    const browserGroup = `<optgroup label="${esc(offlineGroupLabel)}">${offlineOpts}</optgroup>${onlineGroup}`;

    let neuralStatusHtml = "";
    this.renderedSettingsKey = this.settingsKey();
    this.renderedDownloadingURI = null;
    if (isRemotePhononVoiceURI(activeURI)) {
      const licTarget = getPhononLicenseTarget(activeURI);
      const licLinkHtml = licTarget
        ? ` <button class="btn btn-sm btn-ghost" data-action="view-voice-license" type="button">${esc(t("announcer.voice_license_btn"))}</button>`
        : "";
      const dlPct = this.announcer.phonon.getDownloadProgress(activeURI);
      const cached = this.announcer.phonon.isVoiceCached(activeURI);
      const dlLabel = t("announcer.downloading_neural_model");
      if (dlPct !== null) {
        this.renderedDownloadingURI = activeURI;
        neuralStatusHtml = `<span class="note announcer-dl-note" role="status" aria-live="polite"><span class="announcer-dl-text">${esc(dlLabel)}<span class="announcer-dl-pct" data-neural-pct>${dlPct}%</span></span><span class="slaprf-indeterminate-track announcer-dl-track" role="progressbar" aria-label="${esc(dlLabel)}"><span class="slaprf-indeterminate-bar"></span></span></span>${licLinkHtml}`;
      } else if (cached) {
        neuralStatusHtml = `<span class="note">${esc(t("announcer.phonon_cached_note"))}</span>${licLinkHtml}`;
      } else {
        neuralStatusHtml = `<button class="btn btn-sm btn-ghost" data-action="cache-neural" type="button">${esc(t("announcer.download_offline_btn"))}</button>${licLinkHtml}`;
      }
    } else if (!isEn) {
      neuralStatusHtml = `<span class="note">${esc(t("announcer.native_voice_note", { lang: langName }))}</span>`;
    } else if (isPhononAnnouncerVoiceURI(activeURI)) {
      neuralStatusHtml = `<span class="note">Built-in offline Phonon neural voice ✓</span>`;
    } else if (isPiperVoiceURI(activeURI)) {
      const activeDesc =
        piperVoices.find((v) => v.uri === activeURI) ?? getPiperVoice(activeURI);
      const licLinkHtml = requiresVoiceLicense(activeDesc)
        ? ` <button class="btn btn-sm btn-ghost" data-action="view-voice-license" type="button">Voice license</button>`
        : "";
      const dlPct = this.announcer.piper.getDownloadProgress(activeURI);
      const cached = this.announcer.piper.isVoiceCached(activeURI);
      if (dlPct !== null) {
        this.renderedDownloadingURI = activeURI;
        neuralStatusHtml = `<span class="note announcer-dl-note" role="status" aria-live="polite"><span class="announcer-dl-text">Downloading offline neural voice model…<span class="announcer-dl-pct" data-neural-pct>${dlPct}%</span></span><span class="slaprf-indeterminate-track announcer-dl-track" role="progressbar" aria-label="Downloading offline neural voice model"><span class="slaprf-indeterminate-bar"></span></span></span>${licLinkHtml}`;
      } else if (cached) {
        neuralStatusHtml = `<span class="note">Offline neural voice cached in browser storage (OPFS) ✓</span>${licLinkHtml}`;
      } else {
        neuralStatusHtml = `<button class="btn btn-sm btn-ghost" data-action="cache-neural" type="button">Download for offline use</button>${licLinkHtml}`;
      }
    } else if (!p.voiceExplicit) {
      const bgPct = this.announcer.piper.getDownloadProgress(DEFAULT_PIPER_VOICE_URI);
      if (bgPct !== null) {
        this.renderedDownloadingURI = DEFAULT_PIPER_VOICE_URI;
        neuralStatusHtml = `<span class="note announcer-dl-note" role="status" aria-live="polite"><span class="announcer-dl-text">Downloading offline neural voice model…<span class="announcer-dl-pct" data-neural-pct>${bgPct}%</span></span><span class="slaprf-indeterminate-track announcer-dl-track" role="progressbar" aria-label="Downloading offline neural voice model"><span class="slaprf-indeterminate-bar"></span></span></span>`;
      }
    }

    const defaultSample = this.announcer.defaultTestPhrase();
    const samplePhrase = p.testPhrase !== undefined && p.testPhrase !== "" ? p.testPhrase : defaultSample;
    const rateVal = Number.isFinite(p.rate) ? p.rate : 1.0;
    const volVal = Number.isFinite(p.volume) ? p.volume : 1.0;
    const ratePct = Math.max(0, Math.min(100, ((rateVal - 0.8) / (1.6 - 0.8)) * 100)).toFixed(1);
    const volPct = Math.max(0, Math.min(100, volVal * 100)).toFixed(1);

    const subCardsHtml = p.enabled
      ? `
      <div class="card" data-announcer-subcard>
        <div class="option-row">
          <div>
            <div class="option-title">Qualifier lap callouts</div>
            <div class="option-sub">Speak pilot name and lap time during Qualifying and Open Qualifier heats (enabled by default; can also be toggled next to the Race Control clock).</div>
          </div>
          <label class="switch switch-lg"><input type="checkbox" name="qualifierLapCallouts" ${p.qualifierLapCallouts !== false ? "checked" : ""} /><span></span></label>
        </div>
      </div>

      <div class="card" data-announcer-subcard>
        <div class="option-row">
          <div>
            <div class="option-title">Race heat lap callouts</div>
            <div class="option-sub">Speak pilot name and lap time during head-to-head bracket &amp; mains heats (enabled by default; can also be toggled next to the Race Control clock). When off, Start/Finish crossings play an instant gate-pass beep only.</div>
          </div>
          <label class="switch switch-lg"><input type="checkbox" name="raceLapCallouts" ${p.raceLapCallouts !== false ? "checked" : ""} /><span></span></label>
        </div>
      </div>

      <div class="card" data-announcer-subcard>
        <div class="option-row">
          <div>
            <div class="option-title">Idle track easter eggs</div>
            <div class="option-sub">Speak at most one quiet-track joke line per week after a long pause in gate passes. Turn off to announce only timing and race events.</div>
          </div>
          <label class="switch switch-lg"><input type="checkbox" name="idleEasterEggs" ${p.idleEasterEggs !== false ? "checked" : ""} /><span></span></label>
        </div>
      </div>

      <div class="card" data-announcer-subcard>
        <div class="option-row">
          <div>
            <div class="option-title">Keep screen awake</div>
            <div class="option-sub">Prevents your phone, tablet, or laptop from dimming or auto-locking while SlapRF is open on the bench.</div>
          </div>
          <label class="switch switch-lg"><input type="checkbox" name="keepScreenAwake" ${p.keepScreenAwake !== false ? "checked" : ""} /><span></span></label>
        </div>
      </div>

      <div class="card card-flush mobile-collapsible-card${this.ttsMobileExpanded ? " is-mobile-expanded" : ""}" data-tts-mobile-card data-announcer-subcard>
        <div class="card-body">
          <div class="mobile-card-head" data-action="toggle-tts-mobile">
            <div>
              <div class="option-title">Text to speech</div>
              <div class="option-sub">Choose an offline studio or system voice, adjust speaking speed and volume, and test a sample callout.</div>
            </div>
            <button
              type="button"
              class="mobile-card-chevron"
              data-action="toggle-tts-mobile"
              aria-expanded="${this.ttsMobileExpanded ? "true" : "false"}"
              aria-label="Toggle Text to speech settings"
            >${icons.chevronDown(16)}</button>
          </div>
          <div class="mobile-card-body">
            <div class="form-grid">
            <label class="field">
              <span>Voice</span>
              <select class="input" name="voice">${piperGroup}${phononGroup}${browserGroup}</select>
            </label>
            ${(() => {
              const out = sharedAiAssistantService.audioOutput.snapshot;
              if (!out.sinkSelectionSupported || isMobileClientRuntime()) return "";
              const effectiveSink = out.devices.some((d) => d.deviceId === (p.audioSinkId ?? ""))
                ? (p.audioSinkId ?? "")
                : "";
              const sinkOptions =
                out.devices.length > 0
                  ? out.devices
                      .map(
                        (d) =>
                          `<option value="${esc(d.deviceId)}" ${d.deviceId === effectiveSink ? "selected" : ""}>${esc(d.label)}</option>`
                      )
                      .join("")
                  : `<option value="" selected>System Default</option>`;
              const detectBtn =
                !out.labelsUnlocked && out.devices.length <= 1
                  ? `<button type="button" class="btn btn-sm" data-action="detect-announcer-audio" title="Detect audio output devices">${icons.headphones(14)}<span>Detect</span></button>`
                  : "";
              return `<label class="field">
                <span>Output device</span>
                <div style="display:flex;align-items:center;gap:8px;min-width:0">
                  <select class="input" name="audioSinkId" data-testid="announcer-sink-select" aria-label="Announcer output device" style="flex:1 1 auto;min-width:0">${sinkOptions}</select>
                  ${detectBtn}
                </div>
              </label>`;
            })()}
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
            <button class="btn btn-sm" data-action="test" type="button"${
              this.isDownloadingActiveVoice() ? " disabled" : ""
            }>Test voice</button>
            ${neuralStatusHtml}
          </div>
          </div>
        </div>
      </div>`
      : "";

    this.el.innerHTML = `
      <div class="card">
        <div class="option-row">
          <div>
            <div class="option-title">Voice announcer</div>
            <div class="option-sub">Calls out pilot name and lap time at the start timer (e.g. “MeWo, 14.08”). Built-in Piper neural voices run offline in the browser.</div>
          </div>
          <label class="switch switch-lg"><input type="checkbox" name="enabled" ${p.enabled ? "checked" : ""} /><span></span></label>
        </div>
      </div>
      ${subCardsHtml}`;
    scanCustomSelects(this.el);
  }
}
