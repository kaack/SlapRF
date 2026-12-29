import { installWakeLock, setWakeLockEnabled } from "../core/wake_lock";
import { getActiveLocale, LocaleCode, tx } from "../i18n";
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
  private enabled: boolean;
  private ctx: AudioContext | null = null;
  private gestureUnlocked = false;
  private trackedUid = "";
  private lastPracCrossing: number | null = null;
  private lastRaceCrossing: number | null = null;
  private lastRaceAlertSeq: number | null = null;
  private lastNoticeSeq: number | null = null;
  private readonly listeners = new Set<(enabled: boolean) => void>();

  constructor(defaultEnabled = true) {
    this.enabled = this.readStoredEnabled(defaultEnabled);
    installWakeLock();
    this.bindGestureUnlock();
  }

  private readStoredEnabled(fallback: boolean): boolean {
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(FLY_AUDIO_STORAGE_KEY);
        if (raw === "on") return true;
        if (raw === "off") return false;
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
    this.enabled = defaultEnabled;
    this.notify();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(FLY_AUDIO_STORAGE_KEY, next ? "on" : "off");
      }
    } catch {
      // ignore
    }
    if (next) {
      this.warmAudio();
    } else if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.notify();
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  public subscribe(fn: (enabled: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) {
      try {
        fn(this.enabled);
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
      if (this.enabled) {
        this.warmAudio();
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
    if (!this.enabled) return;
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
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate(pattern);
      }
    } catch {
      // ignore
    }
  }

  private speak(text: string, interrupt = false): void {
    if (!this.enabled || !this.gestureUnlocked || !text.trim()) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      if (interrupt) {
        window.speechSynthesis.cancel();
      }
      const u = new SpeechSynthesisUtterance(text.trim());
      u.lang = LOCALE_SPEECH_LANG[getActiveLocale()] || "en-US";
      u.rate = 1.08;
      window.speechSynthesis.speak(u);
    } catch {
      // Ignore speech synthesis failures
    }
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
          { freq: 1479.98, delaySec: 0, durSec: 0.12 },
          { freq: 1975.53, delaySec: 0.13, durSec: 0.16 },
        ]);
        this.vibrate([80, 50, 110]);
        const spoken = this.formatSpokenLapTime(frame.lastLapCs);
        if (spoken) {
          this.speak(tx("Personal best, {time}", { time: spoken }));
        }
      } else {
        this.playToneSequence([{ freq: 1479.98, delaySec: 0, durSec: 0.14 }]);
        const spoken = this.formatSpokenLapTime(frame.lastLapCs);
        if (spoken) {
          this.speak(spoken);
        }
      }
    } else {
      // Holeshot / gate start
      this.playToneSequence([{ freq: 1318.51, delaySec: 0, durSec: 0.12 }]);
    }
  }

  public onRaceMainFrame(frame: RacePilotMainFrame): void {
    if (this.lastRaceCrossing === null) {
      this.lastRaceCrossing = frame.crossingCounter;
    } else if (frame.crossingCounter !== this.lastRaceCrossing) {
      this.lastRaceCrossing = frame.crossingCounter;
      if (frame.lastLapCs > 0 && frame.lastLapCs < 65530) {
        this.playToneSequence([{ freq: 1661.22, delaySec: 0, durSec: 0.14 }]);
        const spoken = this.formatSpokenLapTime(frame.lastLapCs);
        if (spoken) {
          this.speak(spoken);
        }
      } else {
        this.playToneSequence([{ freq: 1318.51, delaySec: 0, durSec: 0.12 }]);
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
