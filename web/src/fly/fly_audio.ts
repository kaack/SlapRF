import { installWakeLock, setWakeLockEnabled } from "../core/wake_lock";
import { getActiveLocale, LocaleCode, tx } from "../i18n";
import {
  ANNOUNCER_PHONON_VOICES,
  isPhononAnnouncerVoiceURI,
  PhononNeuralTts,
  PhononStatusSnapshot,
  PhononVoiceOption,
} from "../services/phonon_tts";
import {
  PracPilotMyLapsFrame,
  RADIO_ALERT_ESTOP,
  RADIO_ALERT_ON_DECK,
  RADIO_ALERT_UP_NOW,
  RADIO_ALERT_VTX_PUSH,
  RadioAdminNoticeFrame,
  RacePilotMainFrame,
  formatBandCh,
} from "./radio_bff_codec";

export const FLY_AUDIO_STORAGE_KEY = "slaprf.fly.audio.v1";
export const FLY_VOICE_STORAGE_KEY = "slaprf.fly.voice.v1";

/** Matches EdgeTX Lua `LAP_AUDIO_LBLS` (`0 = off`, `1 = beep`, `2 = voice`). */
export type FlyLapAudioMode = "off" | "beep" | "voice";

const KEEP_WAKE_GAIN = 0.0001;

const LOCALE_SPEECH_LANG: Record<LocaleCode, string> = {
  en: "en-US",
  es: "es-ES",
  fr: "fr-FR",
  de: "de-DE",
};

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

export class FlyPocketAudio {
  public readonly phonon = new PhononNeuralTts("Sterling");
  private mode: FlyLapAudioMode;
  private voiceURI: string;
  private systemVoices: SpeechSynthesisVoice[] = [];
  private ctx: AudioContext | null = null;
  private gestureUnlocked = false;
  private trackedUid = "";
  private lastPracCrossing: number | null = null;
  private lastRaceCrossing: number | null = null;
  private lastRaceAlertSeq: number | null = null;
  private lastNoticeSeq: number | null = null;
  private readonly listeners = new Set<(mode: FlyLapAudioMode) => void>();

  constructor(defaultEnabled = true) {
    this.mode = this.readStoredMode(defaultEnabled ? "voice" : "off");
    this.voiceURI = this.readStoredVoiceURI();
    if (isPhononAnnouncerVoiceURI(this.voiceURI)) {
      this.phonon.setVoice(this.voiceURI);
    }
    this.phonon.subscribe(() => this.notify());
    this.initSystemVoices();
    installWakeLock();
    this.bindGestureUnlock();
  }

  private readStoredVoiceURI(): string {
    try {
      if (typeof localStorage !== "undefined") {
        const raw = (localStorage.getItem(FLY_VOICE_STORAGE_KEY) || "").trim();
        if (raw) return raw;
      }
    } catch {
      // ignore
    }
    return "system";
  }

  private initSystemVoices(): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const refresh = () => {
      try {
        const list = window.speechSynthesis.getVoices() || [];
        if (list.length !== this.systemVoices.length || list.some((v, i) => v.voiceURI !== this.systemVoices[i]?.voiceURI)) {
          this.systemVoices = list.slice();
          this.notify();
        }
      } catch {
        // ignore
      }
    };
    refresh();
    try {
      if (typeof window.speechSynthesis.addEventListener === "function") {
        window.speechSynthesis.addEventListener("voiceschanged", refresh);
      } else {
        window.speechSynthesis.onvoiceschanged = refresh;
      }
    } catch {
      // ignore
    }
  }

  public getVoiceURI(): string {
    return this.voiceURI;
  }

  public setVoiceURI(nextRaw: string): void {
    const next = (nextRaw || "system").trim() || "system";
    this.voiceURI = next;
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(FLY_VOICE_STORAGE_KEY, next);
      }
    } catch {
      // ignore
    }
    if (isPhononAnnouncerVoiceURI(next)) {
      this.phonon.setVoice(next);
      void this.phonon.preload(false, next).catch(() => undefined);
    } else {
      this.phonon.stopPlayback();
    }
    this.notify();
  }

  public getPhononVoices(): readonly PhononVoiceOption[] {
    return ANNOUNCER_PHONON_VOICES;
  }

  public getPhononStatus(): PhononStatusSnapshot {
    return this.phonon.snapshot;
  }

  public getSystemVoices(): SpeechSynthesisVoice[] {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        const live = window.speechSynthesis.getVoices();
        if (live && live.length > 0 && live.length !== this.systemVoices.length) {
          this.systemVoices = live.slice();
        }
      } catch {
        // ignore
      }
    }
    const activePrefix = (getActiveLocale() || "en").toLowerCase();
    return this.systemVoices.slice().sort((a, b) => {
      const aMatch = (a.lang || "").toLowerCase().startsWith(activePrefix) ? 0 : 1;
      const bMatch = (b.lang || "").toLowerCase().startsWith(activePrefix) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return (a.name || "").localeCompare(b.name || "");
    });
  }

  public previewVoice(sampleCallsign = "OneEye"): void {
    this.gestureUnlocked = true;
    this.warmAudio();
    if (this.mode !== "voice") {
      this.setMode("voice");
    }
    const cleanName = (sampleCallsign || "OneEye").trim() || "OneEye";
    this.speak(`${cleanName}, 14.28`, true);
  }

  private readStoredMode(fallback: FlyLapAudioMode): FlyLapAudioMode {
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(FLY_AUDIO_STORAGE_KEY);
        if (raw === "voice" || raw === "on") return "voice";
        if (raw === "beep") return "beep";
        if (raw === "off") return "off";
      }
    } catch {
      // ignore
    }
    return fallback;
  }

  public applyDefaultIfUnset(defaultEnabled: boolean): void {
    try {
      if (typeof localStorage !== "undefined" && localStorage.getItem(FLY_AUDIO_STORAGE_KEY) !== null) {
        return;
      }
    } catch {
      // ignore
    }
    this.mode = defaultEnabled ? "voice" : "off";
    this.notify();
  }

  public getMode(): FlyLapAudioMode {
    return this.mode;
  }

  public isEnabled(): boolean {
    return this.mode !== "off";
  }

  public setMode(next: FlyLapAudioMode): void {
    this.mode = next;
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(FLY_AUDIO_STORAGE_KEY, next);
      }
    } catch {
      // ignore
    }
    if (next !== "off") {
      this.warmAudio();
      if (next === "voice" && isPhononAnnouncerVoiceURI(this.voiceURI)) {
        void this.phonon.preload(false, this.voiceURI).catch(() => undefined);
      }
      if (next === "beep") {
        this.phonon.stopPlayback();
        if (typeof window !== "undefined" && "speechSynthesis" in window) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // ignore
          }
        }
      }
    } else {
      this.phonon.stopPlayback();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    }
    this.notify();
  }

  public setEnabled(next: boolean): void {
    this.setMode(next ? "voice" : "off");
  }

  /** Matches Lua header megaphone button (`nxt = mode > 0 ? 0 : 2`). */
  public toggle(): FlyLapAudioMode {
    const next: FlyLapAudioMode = this.mode !== "off" ? "off" : "voice";
    this.setMode(next);
    return next;
  }

  public subscribe(fn: (mode: FlyLapAudioMode) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) {
      try {
        fn(this.mode);
      } catch {
        // ignore
      }
    }
  }

  public setKeepAwake(awake: boolean): void {
    setWakeLockEnabled(awake);
  }

  public resetTrackingForUid(uidHex: string): void {
    if (this.trackedUid === uidHex) return;
    this.trackedUid = uidHex;
    this.lastPracCrossing = null;
    this.lastRaceCrossing = null;
    this.lastRaceAlertSeq = null;
    this.lastNoticeSeq = null;
  }

  private bindGestureUnlock(): void {
    if (typeof window === "undefined") return;
    const unlock = () => {
      this.gestureUnlocked = true;
      if (this.mode !== "off") {
        this.warmAudio();
        if (this.mode === "voice" && isPhononAnnouncerVoiceURI(this.voiceURI)) {
          void this.phonon.preload(false, this.voiceURI).catch(() => undefined);
        }
      }
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
  }

  public warmAudio(): AudioContext | null {
    const Ctx = getAudioContextConstructor();
    if (!Ctx) return null;
    try {
      if (!this.ctx || !(this.ctx instanceof Ctx)) {
        const ctx = new Ctx({ latencyHint: "interactive" });
        const keepOsc = ctx.createOscillator();
        const keepGain = ctx.createGain();
        keepOsc.frequency.value = 440;
        keepGain.gain.value = KEEP_WAKE_GAIN;
        keepOsc.connect(keepGain).connect(ctx.destination);
        keepOsc.start();
        this.ctx = ctx;
      }
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => undefined);
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private playToneSequence(tones: Array<{ freq: number; delaySec: number; durSec: number }>): void {
    if (this.mode === "off") return;
    const ctx = this.warmAudio();
    if (!ctx) return;
    try {
      const base = ctx.currentTime;
      for (const t of tones) {
        const start = base + t.delaySec;
        const attack = start + 0.006;
        const sustain = start + Math.max(0.03, t.durSec - 0.025);
        const g = ctx.createGain();
        g.gain.setValueAtTime(KEEP_WAKE_GAIN, start);
        g.gain.linearRampToValueAtTime(0.32, attack);
        g.gain.setValueAtTime(0.32, sustain);
        g.gain.exponentialRampToValueAtTime(KEEP_WAKE_GAIN, sustain + 0.025);
        g.connect(ctx.destination);

        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(t.freq, start);
        osc.connect(g);
        osc.start(start);
        osc.stop(sustain + 0.03);
      }
    } catch {
      // Ignore in headless environments
    }
  }

  private vibrate(pattern: number | number[]): void {
    if (this.mode === "off") return;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch {
      // ignore
    }
  }

  private speakWithSystemVoice(text: string, interrupt = false): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      if (interrupt) {
        window.speechSynthesis.cancel();
      }
      const u = new SpeechSynthesisUtterance(text.trim());
      if (this.voiceURI && this.voiceURI !== "system" && !isPhononAnnouncerVoiceURI(this.voiceURI)) {
        const voices = this.getSystemVoices();
        const match = voices.find((v) => v.voiceURI === this.voiceURI || v.name === this.voiceURI);
        if (match) {
          u.voice = match;
          u.lang = match.lang || LOCALE_SPEECH_LANG[getActiveLocale()] || "en-US";
        } else {
          u.lang = LOCALE_SPEECH_LANG[getActiveLocale()] || "en-US";
        }
      } else {
        u.lang = LOCALE_SPEECH_LANG[getActiveLocale()] || "en-US";
      }
      u.rate = 1.08;
      window.speechSynthesis.speak(u);
    } catch {
      // Ignore speech synthesis failures
    }
  }

  private speak(text: string, interrupt = false): void {
    if (this.mode !== "voice" || !this.gestureUnlocked || !text.trim()) return;
    if (isPhononAnnouncerVoiceURI(this.voiceURI)) {
      const ctx = this.warmAudio();
      if (ctx) {
        if (interrupt && typeof window !== "undefined" && "speechSynthesis" in window) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // ignore
          }
        }
        void this.phonon
          .speakOnContext(text.trim(), this.voiceURI, 1.06, 1.0, ctx)
          .catch(() => this.speakWithSystemVoice(text, interrupt));
        return;
      }
    }
    this.phonon.stopPlayback();
    this.speakWithSystemVoice(text, interrupt);
  }

  private formatSpokenLapTime(cs: number): string {
    if (!cs || cs <= 0 || cs >= 65530) return "";
    return (cs / 100).toFixed(2);
  }

  public onPracticeFrame(frame: PracPilotMyLapsFrame): void {
    if (this.lastPracCrossing === null) {
      this.lastPracCrossing = frame.crossingCounter;
      return;
    }
    if (frame.crossingCounter === this.lastPracCrossing) {
      return;
    }
    this.lastPracCrossing = frame.crossingCounter;
    if (frame.lastLapCs > 0 && frame.lastLapCs < 65530) {
      if (frame.isNewPb) {
        this.playToneSequence([
          { freq: 1560, delaySec: 0, durSec: 0.09 },
          { freq: 2180, delaySec: 0.11, durSec: 0.14 },
        ]);
        this.vibrate([80, 50, 110]);
        const spoken = this.formatSpokenLapTime(frame.lastLapCs);
        if (spoken) {
          this.speak(tx("Personal best, {time}", { time: spoken }));
        }
      } else {
        this.playToneSequence([{ freq: 1860, delaySec: 0, durSec: 0.12 }]);
        const spoken = this.formatSpokenLapTime(frame.lastLapCs);
        if (spoken) {
          this.speak(spoken);
        }
      }
    } else {
      // First gate crossing after pack break (beep only, matches Lua `beepCrossing`)
      this.playToneSequence([{ freq: 1860, delaySec: 0, durSec: 0.11 }]);
    }
  }

  public onRaceMainFrame(frame: RacePilotMainFrame): void {
    if (this.lastRaceCrossing === null) {
      this.lastRaceCrossing = frame.crossingCounter;
    } else if (frame.crossingCounter !== this.lastRaceCrossing) {
      this.lastRaceCrossing = frame.crossingCounter;
      if (frame.lastLapCs > 0 && frame.lastLapCs < 65530) {
        const isPb =
          frame.bestLapCs > 0 && frame.lastLapCs <= frame.bestLapCs && frame.lapsCompleted > 1;
        if (isPb) {
          this.playToneSequence([
            { freq: 1560, delaySec: 0, durSec: 0.09 },
            { freq: 2180, delaySec: 0.11, durSec: 0.14 },
          ]);
        } else {
          this.playToneSequence([{ freq: 1860, delaySec: 0, durSec: 0.12 }]);
        }
        const spoken = this.formatSpokenLapTime(frame.lastLapCs);
        if (spoken) {
          let phrase = spoken;
          if (frame.targetLaps > 0 && frame.lapsCompleted >= frame.targetLaps) {
            phrase = `${spoken}. ${tx("Heat complete, land now.")}`;
          } else if (frame.targetLaps > 1 && frame.lapsCompleted === frame.targetLaps - 1) {
            phrase = `${spoken}. ${tx("Last lap.")}`;
          }
          this.speak(phrase);
        }
      } else {
        this.playToneSequence([{ freq: 1860, delaySec: 0, durSec: 0.11 }]);
        if (frame.lapsCompleted === 0 && frame.wonHoleshot) {
          this.speak(tx("Holeshot"));
        }
      }
    }

    if (this.lastRaceAlertSeq === null) {
      this.lastRaceAlertSeq = frame.alertSeq;
      return;
    }
    if (frame.alertSeq === this.lastRaceAlertSeq) {
      return;
    }
    this.lastRaceAlertSeq = frame.alertSeq;
    const heat = frame.heatLabel || tx("your heat");
    const ch = formatBandCh(frame.myBand, frame.myCh);

    switch (frame.alertType) {
      case RADIO_ALERT_ESTOP:
        this.vibrate([280, 90, 280, 90, 280]);
        this.playToneSequence([
          { freq: 987.77, delaySec: 0, durSec: 0.16 },
          { freq: 783.99, delaySec: 0.18, durSec: 0.22 },
        ]);
        this.speak(tx("Emergency stop. Land and disarm."), true);
        break;
      case RADIO_ALERT_UP_NOW:
        this.vibrate([180, 80, 180]);
        this.playToneSequence([
          { freq: 1567.98, delaySec: 0, durSec: 0.13 },
          { freq: 2093.0, delaySec: 0.15, durSec: 0.17 },
        ]);
        this.speak(
          ch
            ? tx("Up now for {heat} on {channel}", { heat, channel: ch })
            : tx("Up now for {heat}", { heat }),
          true
        );
        break;
      case RADIO_ALERT_ON_DECK:
        this.vibrate([140, 70, 140]);
        this.playToneSequence([{ freq: 1567.98, delaySec: 0, durSec: 0.15 }]);
        this.speak(tx("On deck for {heat}", { heat }));
        break;
      case RADIO_ALERT_VTX_PUSH:
        if (ch) {
          this.playToneSequence([{ freq: 1760.0, delaySec: 0, durSec: 0.12 }]);
          this.speak(tx("Channel {channel}", { channel: ch }));
        }
        break;
      default:
        break;
    }
  }

  public onAdminNotice(notice: RadioAdminNoticeFrame): void {
    if (this.lastNoticeSeq === notice.noticeSeq) return;
    this.lastNoticeSeq = notice.noticeSeq;
    this.vibrate(notice.noticeKind === 1 || notice.urgent ? [260, 90, 260, 90, 260] : [160, 80, 160]);
    this.playToneSequence([
      { freq: 1760.0, delaySec: 0, durSec: 0.14 },
      { freq: 1760.0, delaySec: 0.18, durSec: 0.14 },
    ]);
    const spoken = notice.message || notice.title;
    if (spoken) {
      this.speak(spoken, true);
    }
  }
}
