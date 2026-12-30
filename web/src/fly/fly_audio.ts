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
  FOLA_PIPER_VOICE_URI,
  isPiperVoiceURI,
  ORUS_PIPER_VOICE_URI,
  PIPER_VOICES,
  PiperNeuralTts,
  PiperVoiceDescriptor,
} from "../services/piper_tts";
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

export interface FlySystemVoiceOption {
  key: string;
  name: string;
  lang: string;
  voice: SpeechSynthesisVoice;
}

export class FlyPocketAudio {
  public readonly phonon = new PhononNeuralTts("Sterling");
  public readonly piper: PiperNeuralTts;
  private mode: FlyLapAudioMode;
  private voiceURI: string;
  private voiceExplicit = false;
  private orusPreloadTimer = 0;
  private externalMuted = false;
  private onBuzzCallback:
    | ((pattern: number | number[], mode: "vibrate" | "sound") => void)
    | null = null;
  private systemVoices: SpeechSynthesisVoice[] = [];
  private readonly liveUtterances = new Set<SpeechSynthesisUtterance>();
  private speechSeq = 0;
  private phononSpeakSeq = 0;
  private speechDelayTimer: number | null = null;
  private rattleNoiseBuffer: AudioBuffer | null = null;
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
    this.piper = new PiperNeuralTts(() => this.notify());
    this.mode = this.readStoredMode(defaultEnabled ? "voice" : "off");
    this.voiceURI = this.readStoredVoiceURI();
    if (isPhononAnnouncerVoiceURI(this.voiceURI)) {
      this.phonon.setVoice(this.voiceURI);
    }
    this.phonon.subscribe(() => this.notify());
    this.initSystemVoices();
    installWakeLock();
    this.bindGestureUnlock();
    this.scheduleBackgroundOrusPreload();
  }

  private isUnitTestHost(): boolean {
    return typeof document !== "undefined" && document.getElementById("test-root") !== null;
  }

  private scheduleBackgroundOrusPreload(): void {
    if (typeof window === "undefined" || this.isUnitTestHost()) return;
    window.clearTimeout(this.orusPreloadTimer);
    this.orusPreloadTimer = 0;
    if (getActiveLocale() !== "en") return;
    const target = isPiperVoiceURI(this.voiceURI) ? this.voiceURI : ORUS_PIPER_VOICE_URI;
    if (this.voiceExplicit && !isPiperVoiceURI(this.voiceURI)) return;
    this.orusPreloadTimer = window.setTimeout(() => {
      this.orusPreloadTimer = 0;
      if (getActiveLocale() !== "en") return;
      void this.piper
        .preloadVoice(target)
        .then(() => this.piper.warmNumberBank(target, 1.0, true))
        .catch(() => undefined);
    }, 120);
  }

  private readStoredVoiceURI(): string {
    try {
      if (typeof localStorage !== "undefined") {
        const raw = (localStorage.getItem(FLY_VOICE_STORAGE_KEY) || "").trim();
        if (raw) {
          // Phonon is hidden from the Mobile Link UI for now; migrate stale persisted `phonon:*`
          // preferences to Orus Studio while keeping runtime `setVoiceURI("phonon:...")` intact.
          if (isPhononAnnouncerVoiceURI(raw)) {
            this.voiceExplicit = false;
            return ORUS_PIPER_VOICE_URI;
          }
          this.voiceExplicit = true;
          return raw;
        }
      }
    } catch {
      // ignore
    }
    this.voiceExplicit = false;
    return ORUS_PIPER_VOICE_URI;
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

  /**
   * Returns the voice URI actually used for speech in the current UI locale.
   * For non-English locales (`es`, `fr`, `de`), English-only Piper (`Orus`/`Fola`) and Phonon
   * voices automatically yield to native device/browser TTS (`"system"`).
   */
  public getEffectiveVoiceURI(): string {
    if (getActiveLocale() !== "en") {
      if (
        !this.voiceURI ||
        isPiperVoiceURI(this.voiceURI) ||
        isPhononAnnouncerVoiceURI(this.voiceURI)
      ) {
        return "system";
      }
      return this.voiceURI;
    }
    return this.voiceURI;
  }

  public setVoiceURI(nextRaw: string): void {
    const next = (nextRaw || ORUS_PIPER_VOICE_URI).trim() || ORUS_PIPER_VOICE_URI;
    this.voiceURI = next;
    this.voiceExplicit = true;
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(FLY_VOICE_STORAGE_KEY, next);
      }
    } catch {
      // ignore
    }
    this.cancelSystemSpeech();
    if (isPiperVoiceURI(next)) {
      this.phonon.stopPlayback();
      if (!this.isUnitTestHost()) {
        void this.piper
          .preloadVoice(next)
          .then(() => this.piper.warmNumberBank(next, 1.0, true))
          .catch(() => undefined);
      }
    } else if (isPhononAnnouncerVoiceURI(next)) {
      this.piper.stop();
      this.phonon.setVoice(next);
      void this.phonon.preload(false, next).catch(() => undefined);
    } else {
      this.piper.stop();
      this.phonon.stopPlayback();
    }
    this.notify();
  }

  public getPiperVoices(): readonly PiperVoiceDescriptor[] {
    return PIPER_VOICES.length > 0
      ? PIPER_VOICES
      : [
          {
            uri: ORUS_PIPER_VOICE_URI,
            voiceId: "en_US-slaprf_orus-medium",
            name: "Orus Studio (Offline)",
            lang: "en-US",
            modelPath: "",
          },
          {
            uri: FOLA_PIPER_VOICE_URI,
            voiceId: "en_US-slaprf_fola-medium",
            name: "Fola Studio (Offline)",
            lang: "en-US",
            modelPath: "",
          },
        ];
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
      this.piper.stop();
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
        if (live && live.length > 0) {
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

  public getSystemVoiceOptions(): FlySystemVoiceOption[] {
    const voices = this.getSystemVoices();
    const uriCounts = new Map<string, number>();
    for (const v of voices) {
      const u = (v.voiceURI || "").trim();
      if (u) {
        uriCounts.set(u, (uriCounts.get(u) || 0) + 1);
      }
    }
    const seenKeys = new Set<string>();
    return voices.map((v, idx) => {
      const rawUri = (v.voiceURI || "").trim();
      const normLang = (v.lang || "").trim().replace(/_/g, "-");
      let key =
        rawUri && (uriCounts.get(rawUri) || 0) === 1
          ? rawUri
          : `sys:${(v.name || "").trim()}|${normLang}`;
      if (!key || seenKeys.has(key)) {
        key = `sys:${(v.name || "").trim()}|${normLang}|${idx}`;
      }
      seenKeys.add(key);
      return {
        key,
        name: v.name || rawUri || `Voice ${idx + 1}`,
        lang: normLang || v.lang || "",
        voice: v,
      };
    });
  }

  private resolveSystemVoice(targetKey: string): SpeechSynthesisVoice | undefined {
    const opts = this.getSystemVoiceOptions();
    if (opts.length === 0) return undefined;
    if (
      targetKey &&
      targetKey !== "system" &&
      !isPiperVoiceURI(targetKey) &&
      !isPhononAnnouncerVoiceURI(targetKey)
    ) {
      const byKey = opts.find((o) => o.key === targetKey);
      if (byKey) return byKey.voice;
      const byUriOrName = opts.find(
        (o) =>
          o.voice.voiceURI === targetKey ||
          o.voice.name === targetKey ||
          o.voice.name.toLowerCase() === targetKey.toLowerCase()
      );
      if (byUriOrName) return byUriOrName.voice;
    }
    const activePrefix = (getActiveLocale() || "en").toLowerCase();
    const localeMatch = (v: SpeechSynthesisVoice): boolean => {
      const lang = (v.lang || "").trim().replace(/_/g, "-").toLowerCase();
      return lang === activePrefix || lang.startsWith(`${activePrefix}-`);
    };
    const exactLang = (LOCALE_SPEECH_LANG[getActiveLocale()] || "en-US").toLowerCase();
    return (
      opts.find((o) => o.voice.default && localeMatch(o.voice))?.voice ??
      opts.find(
        (o) =>
          o.voice.localService &&
          (o.voice.lang || "").trim().replace(/_/g, "-").toLowerCase() === exactLang
      )?.voice ??
      opts.find((o) => o.voice.localService && localeMatch(o.voice))?.voice ??
      opts.find((o) => localeMatch(o.voice))?.voice
    );
  }

  private cancelSystemSpeech(): void {
    this.speechSeq++;
    if (this.speechDelayTimer !== null && typeof window !== "undefined") {
      window.clearTimeout(this.speechDelayTimer);
      this.speechDelayTimer = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // ignore
      }
    }
    this.liveUtterances.clear();
  }

  public previewVoice(_sampleCallsign = "OneEye"): Promise<void> {
    this.gestureUnlocked = true;
    this.warmAudio();
    if (this.mode !== "voice") {
      this.setMode("voice");
    }
    return this.speak(this.formatSpokenLapTime(1428), true);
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
      if (next === "voice") {
        if (isPiperVoiceURI(this.voiceURI) && !this.isUnitTestHost()) {
          void this.piper
            .preloadVoice(this.voiceURI)
            .then(() => this.piper.warmNumberBank(this.voiceURI, 1.0, true))
            .catch(() => undefined);
        } else if (isPhononAnnouncerVoiceURI(this.voiceURI)) {
          void this.phonon.preload(false, this.voiceURI).catch(() => undefined);
        }
      }
      if (next === "beep") {
        this.piper.stop();
        this.phonon.stopPlayback();
        this.cancelSystemSpeech();
      }
    } else {
      this.piper.stop();
      this.phonon.stopPlayback();
      this.cancelSystemSpeech();
    }
    this.notify();
  }

  /**
   * Updates Lap audio mode from a user Settings interaction, speaking `"Announcer on"` when
   * transitioning from `off` or `beep` to `voice`, and `"Announcer off"` when transitioning
   * from `voice` to `off` or `beep`.
   */
  public setModeFromGesture(next: FlyLapAudioMode): void {
    this.gestureUnlocked = true;
    this.warmAudio();
    const prev = this.mode;
    this.setMode(next);
    if (prev !== "voice" && next === "voice") {
      this.speak(tx("Announcer on"), true, true);
    } else if (prev === "voice" && next !== "voice") {
      this.speak(tx("Announcer off"), true, true);
    }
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
        if (this.mode === "voice") {
          if (isPiperVoiceURI(this.voiceURI) && !this.isUnitTestHost()) {
            void this.piper
              .preloadVoice(this.voiceURI)
              .then(() => this.piper.warmNumberBank(this.voiceURI, 1.0, true))
              .catch(() => undefined);
          } else if (isPhononAnnouncerVoiceURI(this.voiceURI)) {
            void this.phonon.preload(false, this.voiceURI).catch(() => undefined);
          }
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

  private ensureRattleNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (typeof ctx.createBuffer !== "function") return null;
    if (this.rattleNoiseBuffer && this.rattleNoiseBuffer.sampleRate === ctx.sampleRate) {
      return this.rattleNoiseBuffer;
    }
    try {
      const sr = ctx.sampleRate || 44100;
      const frames = Math.max(2048, Math.floor(sr * 0.6));
      const buf = ctx.createBuffer(1, frames, sr);
      const data = buf.getChannelData(0);
      // Deterministic PRNG so contact rattle texture sounds organic and consistent
      let seed = 0x51a94f2d;
      for (let i = 0; i < frames; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[i] = (seed / 0xffffffff) * 2 - 1;
      }
      this.rattleNoiseBuffer = buf;
      return buf;
    } catch {
      return null;
    }
  }

  /**
   * Synthesizes a realistic physical smartphone haptic motor buzzing sound across `[onMs, offMs, ...]`
   * bursts consistently across Android, iOS, and desktop:
   * - `156 Hz` LRA/ERM motor fundamental with realistic spin-up (`124 -> 156 Hz`) and braking (`156 -> 114 Hz`)
   * - `312 Hz` + `468 Hz` phone chassis & glass harmonics
   * - `960 Hz` band-passed mechanical surface rattle modulated at motor rate (simulating phone body buzz)
   * - `31 Hz` subtle motor beat flutter through a resonant body lowpass (`1080 Hz`)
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
      const rattleBuf = this.ensureRattleNoiseBuffer(ctx);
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
        const spinUpEnd = Math.min(end, start + 0.022);
        const brakeStart = Math.max(spinUpEnd, end - 0.024);

        const bodyLp = ctx.createBiquadFilter();
        bodyLp.type = "lowpass";
        bodyLp.frequency.setValueAtTime(1080, start);
        bodyLp.Q.setValueAtTime(1.35, start);

        const flutterGain = ctx.createGain();
        flutterGain.gain.setValueAtTime(0.84, start);

        const lfo = ctx.createOscillator();
        const lfoDepth = ctx.createGain();
        lfo.type = "sine";
        lfo.frequency.setValueAtTime(31, start);
        lfoDepth.gain.setValueAtTime(0.14, start);
        lfo.connect(lfoDepth).connect(flutterGain.gain);

        const env = ctx.createGain();
        env.gain.setValueAtTime(KEEP_WAKE_GAIN, start);
        env.gain.linearRampToValueAtTime(0.56, Math.min(end, start + 0.015));
        env.gain.setValueAtTime(0.56, brakeStart);
        env.gain.exponentialRampToValueAtTime(KEEP_WAKE_GAIN, end + 0.018);

        // 1) LRA/ERM motor fundamental (`156 Hz`) with realistic spin-up & braking pitch curve
        const osc1 = ctx.createOscillator();
        osc1.type = "sine";
        osc1.frequency.setValueAtTime(124, start);
        osc1.frequency.exponentialRampToValueAtTime(156, spinUpEnd);
        osc1.frequency.setValueAtTime(156, brakeStart);
        osc1.frequency.exponentialRampToValueAtTime(114, end + 0.016);

        // 2) 2nd chassis harmonic (`312 Hz` triangle)
        const osc2 = ctx.createOscillator();
        const osc2Mix = ctx.createGain();
        osc2.type = "triangle";
        osc2.frequency.setValueAtTime(248, start);
        osc2.frequency.exponentialRampToValueAtTime(312, spinUpEnd);
        osc2.frequency.setValueAtTime(312, brakeStart);
        osc2.frequency.exponentialRampToValueAtTime(228, end + 0.016);
        osc2Mix.gain.setValueAtTime(0.36, start);

        // 3) 3rd phone-housing buzz harmonic (`468 Hz` sawtooth)
        const osc3 = ctx.createOscillator();
        const osc3Mix = ctx.createGain();
        osc3.type = "sawtooth";
        osc3.frequency.setValueAtTime(372, start);
        osc3.frequency.exponentialRampToValueAtTime(468, spinUpEnd);
        osc3.frequency.setValueAtTime(468, brakeStart);
        osc3.frequency.exponentialRampToValueAtTime(342, end + 0.016);
        osc3Mix.gain.setValueAtTime(0.14, start);

        osc1.connect(bodyLp);
        osc2.connect(osc2Mix).connect(bodyLp);
        osc3.connect(osc3Mix).connect(bodyLp);

        // 4) Mechanical casing/tabletop micro-rattle texture modulated at motor frequency
        if (rattleBuf && typeof ctx.createBufferSource === "function") {
          const noiseSrc = ctx.createBufferSource();
          noiseSrc.buffer = rattleBuf;
          noiseSrc.loop = true;

          const rattleBp = ctx.createBiquadFilter();
          rattleBp.type = "bandpass";
          rattleBp.frequency.setValueAtTime(960, start);
          rattleBp.Q.setValueAtTime(2.1, start);

          const rattleGate = ctx.createGain();
          rattleGate.gain.setValueAtTime(0.085, start);

          const rattleModDepth = ctx.createGain();
          rattleModDepth.gain.setValueAtTime(0.075, start);
          osc1.connect(rattleModDepth).connect(rattleGate.gain);

          noiseSrc.connect(rattleBp).connect(rattleGate).connect(bodyLp);
          noiseSrc.start(start);
          noiseSrc.stop(end + 0.022);
        }

        bodyLp.connect(flutterGain).connect(env).connect(ctx.destination);

        osc1.start(start);
        osc2.start(start);
        osc3.start(start);
        lfo.start(start);
        osc1.stop(end + 0.022);
        osc2.stop(end + 0.022);
        osc3.stop(end + 0.022);
        lfo.stop(end + 0.022);

        cursorSec = end;
      }
      return scheduled;
    } catch {
      return false;
    }
  }

  /**
   * Plays the realistic synthesized phone-vibrating buzz sound consistently across Android,
   * iOS, and desktop rather than invoking OS `navigator.vibrate`.
   */
  public triggerBuzzFeedback(
    pattern: number | number[],
    ignoreMute = false
  ): "vibrate" | "sound" | "none" {
    if (this.externalMuted || (!ignoreMute && this.mode === "off")) return "none";
    this.onBuzzCallback?.(pattern, "sound");
    return this.playPhoneVibrationSound(pattern, ignoreMute) ? "sound" : "none";
  }

  private vibrate(pattern: number | number[]): void {
    if (this.externalMuted || this.mode === "off") return;
    this.onBuzzCallback?.(pattern, "sound");
    this.playPhoneVibrationSound(pattern, false);
  }

  private speakWithSystemVoice(text: string, interrupt = false): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const cleaned = text.trim();
    if (!cleaned) return;
    try {
      const seq = ++this.speechSeq;
      if (this.speechDelayTimer !== null) {
        window.clearTimeout(this.speechDelayTimer);
        this.speechDelayTimer = null;
      }
      let needCancelDelay = false;
      if (
        interrupt &&
        (window.speechSynthesis.speaking || window.speechSynthesis.pending)
      ) {
        window.speechSynthesis.cancel();
        this.liveUtterances.clear();
        needCancelDelay = true;
      }

      const dispatchUtterance = () => {
        if (seq !== this.speechSeq || this.externalMuted) return;
        try {
          const u = new SpeechSynthesisUtterance(cleaned);
          this.liveUtterances.add(u);
          const match = this.resolveSystemVoice(this.getEffectiveVoiceURI());
          if (match) {
            try {
              u.voice = match;
            } catch {
              // Ignore synthetic mock voice objects in headless tests
            }
            const normLang = (match.lang || "").trim().replace(/_/g, "-");
            u.lang = normLang || LOCALE_SPEECH_LANG[getActiveLocale()] || "en-US";
          } else {
            u.lang = LOCALE_SPEECH_LANG[getActiveLocale()] || "en-US";
          }
          u.rate = 1.08;
          const cleanup = () => {
            this.liveUtterances.delete(u);
          };
          u.onend = cleanup;
          u.onerror = cleanup;
          if (window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          }
          window.speechSynthesis.speak(u);
        } catch {
          // Ignore speech synthesis failures
        }
      };

      if (needCancelDelay) {
        this.speechDelayTimer = window.setTimeout(() => {
          this.speechDelayTimer = null;
          dispatchUtterance();
        }, 75);
      } else {
        dispatchUtterance();
      }
    } catch {
      // Ignore speech synthesis failures
    }
  }

  private speak(text: string, interrupt = false, force = false): Promise<void> {
    if (
      this.externalMuted ||
      (!force && this.mode !== "voice") ||
      !this.gestureUnlocked ||
      !text.trim()
    ) {
      return Promise.resolve();
    }
    const myPhononSeq = ++this.phononSpeakSeq;
    const resolvedVoiceURI = this.getEffectiveVoiceURI();
    const effectiveVoiceURI =
      getActiveLocale() !== "en"
        ? resolvedVoiceURI
        : isPiperVoiceURI(resolvedVoiceURI) || isPhononAnnouncerVoiceURI(resolvedVoiceURI)
          ? resolvedVoiceURI
          : this.getSystemVoices().length === 0
            ? ORUS_PIPER_VOICE_URI
            : resolvedVoiceURI;
    if (isPiperVoiceURI(effectiveVoiceURI)) {
      const ctx = this.warmAudio();
      const piperReady =
        this.piper.isVoiceLoaded(effectiveVoiceURI) ||
        this.piper.isVoiceCached(effectiveVoiceURI);
      const canInvokePiper =
        piperReady ||
        (!this.isUnitTestHost() && (this.voiceExplicit || this.getSystemVoices().length === 0));
      if (ctx && canInvokePiper) {
        if (interrupt) {
          this.cancelSystemSpeech();
          this.phonon.stopPlayback();
          this.piper.stop();
        }
        return this.piper
          .speak(text.trim(), effectiveVoiceURI, 1.0, 1.0, ctx)
          .catch(() => this.speakWithSystemVoice(text, interrupt));
      }
      if (!this.isUnitTestHost() && !piperReady) {
        void this.piper
          .preloadVoice(effectiveVoiceURI)
          .then(() => this.piper.warmNumberBank(effectiveVoiceURI, 1.0, true))
          .catch(() => undefined);
      }
    }
    if (isPhononAnnouncerVoiceURI(effectiveVoiceURI)) {
      const ctx = this.warmAudio();
      if (ctx) {
        if (interrupt) {
          this.cancelSystemSpeech();
        }
        const rawTrimmed = text.trim();
        // When speaking two-part Lua-style cardinal lap times (`"fifteen, fifty"` or `"twelve, forty three"`),
        // synthesize each part as its own isolated Phonon clip (`"fifteen"` -> `"fifty"`) matching EdgeTX
        // `playNumber(sec)` + `playNumber(rem)`. This prevents `phonon-4.5m` cross-attention repetition on
        // shared subword stems (`▁fift... , ▁fift...` / `▁fourt... , ▁fort...`) and caches atomic numbers!
        const commaParts = rawTrimmed
          .split(/\s*,\s*/)
          .map((p) => p.trim())
          .filter(Boolean);
        if (
          commaParts.length === 2 &&
          /^[a-z0-9 ]+$/i.test(commaParts[0]) &&
          /^[a-z0-9 ]+$/i.test(commaParts[1])
        ) {
          return (async () => {
            await this.phonon.speakOnContext(commaParts[0], effectiveVoiceURI, 1.0, 1.0, ctx);
            if (myPhononSeq !== this.phononSpeakSeq || this.externalMuted) return;
            await this.phonon.speakOnContext(commaParts[1], effectiveVoiceURI, 1.0, 1.0, ctx);
          })().catch(() => this.speakWithSystemVoice(text, interrupt));
        }
        return this.phonon
          .speakOnContext(rawTrimmed, effectiveVoiceURI, 1.0, 1.0, ctx)
          .catch(() => this.speakWithSystemVoice(text, interrupt));
      }
    }
    this.piper.stop();
    this.phonon.stopPlayback();
    this.speakWithSystemVoice(text, interrupt);
    return Promise.resolve();
  }

  private recordTutorialLapSpeech(donePromise: Promise<void>): void {
    if (typeof window === "undefined") return;
    try {
      const hostWin = (
        window.top && window.top !== window ? window.top : window
      ) as unknown as Record<string, unknown>;
      const prev =
        hostWin.__slaprfRadioAudioChain instanceof Promise
          ? (hostWin.__slaprfRadioAudioChain as Promise<unknown>)
          : Promise.resolve();
      const chained = prev
        .catch(() => undefined)
        .then(() => donePromise)
        .catch(() => undefined)
        .then(() => {
          hostWin.__slaprfSpokenLapCount = Number(hostWin.__slaprfSpokenLapCount || 0) + 1;
        });
      hostWin.__slaprfRadioAudioChain = chained;
    } catch {
      // Ignore cross-origin frame access errors
    }
  }

  private activeVoiceLang(): string {
    const eff = this.getEffectiveVoiceURI();
    if (isPiperVoiceURI(eff) || isPhononAnnouncerVoiceURI(eff)) {
      return "en-US";
    }
    if (eff && eff !== "system") {
      const match = this.resolveSystemVoice(eff);
      if (match?.lang) {
        return match.lang.replace(/_/g, "-");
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
        const toneDelayMs = isPb ? 240 : 135;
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
          const delayedSpeak = new Promise<void>((resolve) => {
            if (typeof window !== "undefined" && !this.isUnitTestHost()) {
              window.setTimeout(() => {
                void this.speak(spoken).finally(resolve);
              }, toneDelayMs);
            } else {
              void this.speak(spoken).finally(resolve);
            }
          });
          this.recordTutorialLapSpeech(delayedSpeak);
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
        const raceToneDelayMs = isPb ? 240 : 135;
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
          const delayedRaceSpeak = new Promise<void>((resolve) => {
            if (typeof window !== "undefined" && !this.isUnitTestHost()) {
              window.setTimeout(() => {
                void this.speak(phrase).finally(resolve);
              }, raceToneDelayMs);
            } else {
              void this.speak(phrase).finally(resolve);
            }
          });
          this.recordTutorialLapSpeech(delayedRaceSpeak);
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
    // Deliver realistic synthesized phone buzzing vibration sound consistently across Android and iOS
    // (no spoken TTS during notifications).
    this.triggerBuzzFeedback(pattern, true);
  }
}
