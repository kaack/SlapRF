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

const EN_ONES = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
] as const;

const EN_TENS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
] as const;

function englishCardinal(n: number): string {
  const v = Math.floor(Math.abs(n));
  if (v < 20) return EN_ONES[v];
  if (v < 100) {
    const t = Math.floor(v / 10);
    const r = v % 10;
    return r === 0 ? EN_TENS[t] : `${EN_TENS[t]} ${EN_ONES[r]}`;
  }
  if (v < 1000) {
    const h = Math.floor(v / 100);
    const rem = v % 100;
    return rem === 0
      ? `${EN_ONES[h]} hundred`
      : `${EN_ONES[h]} hundred ${englishCardinal(rem)}`;
  }
  return String(v);
}

/**
 * Formats integer centiseconds (`cs`) for spoken lap callouts to match EdgeTX Lua
 * `ui_prim.lua:announceLap` (`playNumber(sec)` + `playNumber(rem)`, no "point" / "dot").
 * Uses a space instead of a hyphen in compound numbers (`"twenty eight"`) so Phonon's
 * SentencePiece Unigram tokenizer keeps atomic whole-word tokens (`▁eight`) rather than
 * splitting `-eight` into `- | e | ight`, and inserts a comma pause between whole seconds
 * and two-digit hundredths so alliterative pairs like `"fourteen, forty eight"` stay distinct:
 * - `1243` (12.43s) -> `"twelve, forty three"` (or `"12, 43"` for non-English voices)
 * - `895`  (8.95s)  -> `"eight, ninety five"`  (or `"8, 95"`)
 * - `1420` (14.20s) -> `"fourteen, twenty"`    (or `"14, 20"`)
 * - `1405` (14.05s) -> `"fourteen zero five"`  (or `"14, 0, 5"`)
 * - `1400` (14.00s) -> `"fourteen"`            (or `"14"`)
 */
export function formatLapTimeForLuaSpeech(cs: number, langCode = "en-US"): string {
  if (!Number.isFinite(cs) || cs <= 0 || cs >= 65530) return "";
  const totalCs = Math.round(cs);
  const sec = Math.floor(totalCs / 100);
  const rem = totalCs % 100;
  const isEn = (langCode || "en").toLowerCase().startsWith("en");

  if (isEn) {
    const wholeWords = englishCardinal(sec);
    if (rem === 0) return wholeWords;
    if (rem < 10) return `${wholeWords} zero ${englishCardinal(rem)}`;
    return `${wholeWords}, ${englishCardinal(rem)}`;
  }

  if (rem === 0) return String(sec);
  if (rem < 10) return `${sec}, 0, ${rem}`;
  return `${sec}, ${rem}`;
}

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

export type SimMobilePlatform = "" | "android" | "ios";

export function resolveSimMobilePlatform(searchOverride?: string): SimMobilePlatform {
  const normalizePlat = (raw: string): SimMobilePlatform => {
    const p = raw.trim().toLowerCase();
    if (p === "android" || p === "pixel") return "android";
    if (p === "ios" || p === "iphone" || p === "ipad") return "ios";
    return "";
  };
  if (typeof searchOverride === "string") {
    try {
      return normalizePlat(new URLSearchParams(searchOverride).get("simPlatform") || "");
    } catch {
      return "";
    }
  }
  if (typeof document !== "undefined") {
    const hit = normalizePlat(document.documentElement?.dataset?.simPlatform || "");
    if (hit) return hit;
  }
  if (typeof window !== "undefined") {
    try {
      return normalizePlat(new URLSearchParams(window.location.search).get("simPlatform") || "");
    } catch {
      // ignore
    }
  }
  return "";
}

export function isAndroidVibrationPlatform(
  arg?: string | { userAgent?: string; simPlatform?: SimMobilePlatform }
): boolean {
  if (arg && typeof arg === "object") {
    if (arg.simPlatform === "android") return true;
    if (arg.simPlatform === "ios") return false;
    return /Android/i.test(arg.userAgent || "");
  }
  if (arg === undefined) {
    const simPlat = resolveSimMobilePlatform();
    if (simPlat === "android") return true;
    if (simPlat === "ios") return false;
  }
  const ua =
    typeof arg === "string"
      ? arg
      : typeof navigator !== "undefined"
        ? navigator.userAgent || ""
        : "";
  return /Android/i.test(ua);
}

export class FlyPocketAudio {
  public readonly phonon = new PhononNeuralTts("Sterling");
  private mode: FlyLapAudioMode;
  private voiceURI: string;
  private externalMuted = false;
  private onBuzzCallback:
    | ((pattern: number | number[], mode: "vibrate" | "sound") => void)
    | null = null;
  private systemVoices: SpeechSynthesisVoice[] = [];
  private ctx: AudioContext | null = null;
  private gestureUnlocked = false;
  private trackedUid = "";
  private lastPracLaps: number | null = null;
  private lastPracCrossing: number | null = null;
  private highWaterPracLapNum = 0;
  private lastRaceLaps: number | null = null;
  private lastRaceCrossing: number | null = null;
  private highWaterRaceLapNum = 0;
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

  public setExternalMuted(muted: boolean): void {
    const next = Boolean(muted);
    if (this.externalMuted === next) return;
    this.externalMuted = next;
    if (next) {
      this.phonon.stopPlayback();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }
    }
  }

  public isExternalMuted(): boolean {
    return this.externalMuted;
  }

  public setOnBuzz(
    cb: ((pattern: number | number[], mode: "vibrate" | "sound") => void) | null
  ): void {
    this.onBuzzCallback = cb;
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
    const simPlat = resolveSimMobilePlatform();
    const scorePlatformVoice = (v: SpeechSynthesisVoice): number => {
      if (!simPlat) return 0;
      const hay = `${v.name || ""} ${v.voiceURI || ""}`.toLowerCase();
      if (simPlat === "android") {
        return hay.includes("google") || hay.includes("android") ? -1 : 0;
      }
      return hay.includes("apple") ||
        hay.includes("samantha") ||
        hay.includes("daniel") ||
        hay.includes("karen") ||
        hay.includes("moira")
        ? -1
        : 0;
    };
    return this.systemVoices.slice().sort((a, b) => {
      const aMatch = (a.lang || "").toLowerCase().startsWith(activePrefix) ? 0 : 1;
      const bMatch = (b.lang || "").toLowerCase().startsWith(activePrefix) ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      const aPlat = scorePlatformVoice(a);
      const bPlat = scorePlatformVoice(b);
      if (aPlat !== bPlat) return aPlat - bPlat;
      return (a.name || "").localeCompare(b.name || "");
    });
  }

  public previewVoice(_sampleCallsign = "OneEye"): void {
    this.gestureUnlocked = true;
    this.warmAudio();
    if (this.mode !== "voice") {
      this.setMode("voice");
    }
    this.speak(this.formatSpokenLapTime(1428), true);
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

  /**
   * Toggles announcer from a direct user button tap, matching `announcer.ts:toggleEnabledFromGesture`
   * in the main web app: speaks `"Announcer on"` or `"Announcer off"` aloud without altering button text.
   */
  public toggleFromGesture(): FlyLapAudioMode {
    this.gestureUnlocked = true;
    this.warmAudio();
    const next: FlyLapAudioMode = this.mode !== "off" ? "off" : "voice";
    this.setMode(next);
    this.speak(next !== "off" ? tx("Announcer on") : tx("Announcer off"), true, true);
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
    this.lastPracLaps = null;
    this.lastPracCrossing = null;
    this.highWaterPracLapNum = 0;
    this.lastRaceLaps = null;
    this.lastRaceCrossing = null;
    this.highWaterRaceLapNum = 0;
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
    if (this.mode === "off" || this.externalMuted) return;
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

  /**
   * Synthesizes the low-frequency mechanical purr of a smartphone vibrating (`148 Hz` LRA motor
   * fundamental + `296 Hz` low-passed chassis harmonic + `34 Hz` amplitude flutter) across the
   * exact `[onMs, offMs, onMs, ...]` vibration pattern for iOS / macOS / non-Android devices
   * where `navigator.vibrate` is unsupported.
   */
  public playPhoneVibrationSound(
    pattern: number | number[],
    ignoreMute = false
  ): boolean {
    if (this.externalMuted || (!ignoreMute && this.mode === "off")) return false;
    const ctx = this.warmAudio();
    if (!ctx) return false;
    const seq = Array.isArray(pattern) ? pattern : [pattern];
    try {
      let cursorSec = ctx.currentTime + 0.005;
      let scheduled = false;
      for (let i = 0; i < seq.length; i++) {
        const durSec = Math.max(0, (seq[i] || 0) / 1000);
        if (i % 2 === 1) {
          cursorSec += durSec;
          continue;
        }
        if (durSec < 0.02) {
          cursorSec += durSec;
          continue;
        }
        scheduled = true;
        const start = cursorSec;
        const end = start + durSec;
        const attackEnd = Math.min(end, start + 0.014);
        const sustainEnd = Math.max(attackEnd, end - 0.02);

        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.setValueAtTime(520, start);
        lp.Q.setValueAtTime(1.2, start);

        const flutterGain = ctx.createGain();
        flutterGain.gain.setValueAtTime(0.76, start);

        const lfo = ctx.createOscillator();
        const lfoDepth = ctx.createGain();
        lfo.type = "sine";
        lfo.frequency.setValueAtTime(34, start);
        lfoDepth.gain.setValueAtTime(0.18, start);
        lfo.connect(lfoDepth).connect(flutterGain.gain);

        const env = ctx.createGain();
        env.gain.setValueAtTime(KEEP_WAKE_GAIN, start);
        env.gain.linearRampToValueAtTime(0.46, attackEnd);
        env.gain.setValueAtTime(0.46, sustainEnd);
        env.gain.exponentialRampToValueAtTime(KEEP_WAKE_GAIN, end + 0.012);

        const osc1 = ctx.createOscillator();
        osc1.type = "sine";
        osc1.frequency.setValueAtTime(148, start);

        const osc2 = ctx.createOscillator();
        const osc2Mix = ctx.createGain();
        osc2.type = "triangle";
        osc2.frequency.setValueAtTime(296, start);
        osc2Mix.gain.setValueAtTime(0.32, start);

        osc1.connect(lp);
        osc2.connect(osc2Mix).connect(lp);
        lp.connect(flutterGain).connect(env).connect(ctx.destination);

        osc1.start(start);
        osc2.start(start);
        lfo.start(start);
        osc1.stop(end + 0.02);
        osc2.stop(end + 0.02);
        lfo.stop(end + 0.02);

        cursorSec = end;
      }
      return scheduled;
    } catch {
      return false;
    }
  }

  /**
   * Vibrates the physical motor on Android (`navigator.vibrate`), or plays a realistic
   * phone-vibrating haptic sound on iOS / macOS / non-Android platforms.
   */
  public triggerBuzzFeedback(
    pattern: number | number[],
    ignoreMute = false
  ): "vibrate" | "sound" | "none" {
    if (!ignoreMute && this.mode === "off") return "none";
    const simPlat = resolveSimMobilePlatform();
    if (simPlat === "android") {
      try {
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(pattern);
        }
      } catch {
        // ignore
      }
      this.onBuzzCallback?.(pattern, "vibrate");
      return "vibrate";
    }
    if (
      simPlat !== "ios" &&
      isAndroidVibrationPlatform() &&
      typeof navigator !== "undefined" &&
      typeof navigator.vibrate === "function"
    ) {
      try {
        if (navigator.vibrate(pattern)) {
          this.onBuzzCallback?.(pattern, "vibrate");
          return "vibrate";
        }
      } catch {
        // Fall through to synthesized vibration sound
      }
    }
    this.onBuzzCallback?.(pattern, "sound");
    return this.playPhoneVibrationSound(pattern, ignoreMute) ? "sound" : "none";
  }

  private vibrate(pattern: number | number[]): void {
    if (this.mode === "off") return;
    const simPlat = resolveSimMobilePlatform();
    if (simPlat === "android") {
      try {
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(pattern);
        }
      } catch {
        // ignore
      }
      this.onBuzzCallback?.(pattern, "vibrate");
      return;
    }
    if (
      simPlat !== "ios" &&
      isAndroidVibrationPlatform() &&
      typeof navigator !== "undefined" &&
      typeof navigator.vibrate === "function"
    ) {
      try {
        navigator.vibrate(pattern);
        this.onBuzzCallback?.(pattern, "vibrate");
      } catch {
        // ignore
      }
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

  private speak(text: string, interrupt = false, force = false): void {
    if (this.externalMuted || (!force && this.mode !== "voice") || !this.gestureUnlocked || !text.trim()) return;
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
          .speakOnContext(text.trim(), this.voiceURI, 1.0, 1.0, ctx)
          .catch(() => this.speakWithSystemVoice(text, interrupt));
        return;
      }
    }
    this.phonon.stopPlayback();
    this.speakWithSystemVoice(text, interrupt);
  }

  private activeVoiceLang(): string {
    if (isPhononAnnouncerVoiceURI(this.voiceURI)) {
      return "en-US";
    }
    if (this.voiceURI && this.voiceURI !== "system") {
      const voices = this.getSystemVoices();
      const match = voices.find((v) => v.voiceURI === this.voiceURI || v.name === this.voiceURI);
      if (match?.lang) {
        return match.lang;
      }
    }
    return LOCALE_SPEECH_LANG[getActiveLocale()] || "en-US";
  }

  private formatSpokenLapTime(cs: number): string {
    return formatLapTimeForLuaSpeech(cs, this.activeVoiceLang());
  }

  public onPracticeFrame(frame: PracPilotMyLapsFrame): void {
    const latestValidLapNum = frame.recentValidLaps[0]?.lapNumber ?? frame.lapsCompleted;
    const prevCrossing = this.lastPracCrossing;
    const prevLaps = this.lastPracLaps;

    if (frame.lapsCompleted === 0 && frame.crossingCounter === 0) {
      this.highWaterPracLapNum = 0;
    }

    const crossingDelta =
      prevCrossing !== null ? (frame.crossingCounter - prevCrossing) & 0xff : 0;
    const crossingAdvanced =
      prevCrossing !== null &&
      frame.crossingCounter > 0 &&
      crossingDelta > 0 &&
      crossingDelta < 128;
    const crossingDecreased =
      prevCrossing !== null && crossingDelta >= 128;

    if (crossingDecreased) {
      // A lap/crossing was permanently deleted: lower high-water mark to current latest lap
      this.highWaterPracLapNum = Math.max(0, latestValidLapNum);
    }

    if (prevLaps === null) {
      this.lastPracLaps = frame.lapsCompleted;
      this.highWaterPracLapNum = Math.max(this.highWaterPracLapNum, latestValidLapNum);
    }

    let lapAnnounced = false;
    if (prevLaps !== null && frame.lapsCompleted !== prevLaps) {
      const gainedLap = frame.lapsCompleted > prevLaps;
      this.lastPracLaps = frame.lapsCompleted;
      // Require BOTH a genuine forward start-gate crossing AND a new lap above highWaterPracLapNum
      // so scratching (`5 -> 4`) or restoring (`4 -> 5`) an existing lap NEVER re-voices `lastLapCs`!
      if (
        gainedLap &&
        crossingAdvanced &&
        latestValidLapNum > this.highWaterPracLapNum &&
        frame.lastLapCs > 0 &&
        frame.lastLapCs < 65530
      ) {
        this.highWaterPracLapNum = latestValidLapNum;
        lapAnnounced = true;
        const isPb =
          frame.isNewPb ||
          (frame.bestLapCs > 0 &&
            frame.lastLapCs <= frame.bestLapCs &&
            frame.lapsCompleted > 1);
        if (isPb) {
          this.playToneSequence([
            { freq: 1560, delaySec: 0, durSec: 0.09 },
            { freq: 2180, delaySec: 0.11, durSec: 0.14 },
          ]);
          this.vibrate([80, 50, 110]);
        } else {
          this.playToneSequence([{ freq: 1860, delaySec: 0, durSec: 0.12 }]);
        }
        const spoken = this.formatSpokenLapTime(frame.lastLapCs);
        if (spoken) {
          this.speak(spoken);
        }
      }
    }

    if (prevCrossing === null || frame.crossingCounter === 0) {
      this.lastPracCrossing = frame.crossingCounter;
    } else if (frame.crossingCounter !== prevCrossing) {
      this.lastPracCrossing = frame.crossingCounter;
      if (crossingAdvanced && !lapAnnounced) {
        // Start gate pass (holeshot / first pass after a pack break): beep only, matches Lua `pp_color.lua:898-907`
        this.playToneSequence([{ freq: 1860, delaySec: 0, durSec: 0.11 }]);
      }
    }
  }

  public onRaceMainFrame(frame: RacePilotMainFrame): void {
    const prevCrossing = this.lastRaceCrossing;
    const prevLaps = this.lastRaceLaps;
    if (frame.lapsCompleted === 0) {
      this.highWaterRaceLapNum = 0;
    }
    const crossingDelta =
      prevCrossing !== null ? (frame.crossingCounter - prevCrossing) & 0xff : 0;
    const crossingAdvanced =
      prevCrossing !== null &&
      frame.crossingCounter > 0 &&
      crossingDelta > 0 &&
      crossingDelta < 128;
    if (prevCrossing !== null && crossingDelta >= 128) {
      this.highWaterRaceLapNum = frame.lapsCompleted;
    }

    if (prevLaps === null) {
      this.lastRaceLaps = frame.lapsCompleted;
      this.highWaterRaceLapNum = Math.max(this.highWaterRaceLapNum, frame.lapsCompleted);
    }

    let lapAnnounced = false;
    if (prevLaps !== null && frame.lapsCompleted !== prevLaps) {
      const gainedLap = frame.lapsCompleted > prevLaps;
      this.lastRaceLaps = frame.lapsCompleted;
      if (
        gainedLap &&
        crossingAdvanced &&
        frame.lapsCompleted > this.highWaterRaceLapNum &&
        frame.lastLapCs > 0 &&
        frame.lastLapCs < 65530
      ) {
        this.highWaterRaceLapNum = frame.lapsCompleted;
        lapAnnounced = true;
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
      }
    }

    if (prevCrossing === null || frame.crossingCounter === 0) {
      this.lastRaceCrossing = frame.crossingCounter;
    } else if (frame.crossingCounter !== this.lastRaceCrossing) {
      this.lastRaceCrossing = frame.crossingCounter;
      if (crossingAdvanced && !lapAnnounced) {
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
    if (notice.noticeSeq !== 0 && this.lastNoticeSeq === notice.noticeSeq) return;
    this.lastNoticeSeq = notice.noticeSeq;
    const pattern =
      notice.noticeKind === 1 || notice.urgent
        ? [260, 90, 260, 90, 260]
        : [180, 80, 180];
    // Always deliver physical vibration on Android or phone-vibration audio elsewhere,
    // even if the pilot set Lap audio to Off!
    this.triggerBuzzFeedback(pattern, true);
    if (notice.noticeKind === 2) {
      const spoken = notice.message || notice.title;
      if (spoken) {
        this.speak(spoken, true);
      }
    }
  }
}
