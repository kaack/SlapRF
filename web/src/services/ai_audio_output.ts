import { getAndroidBridge, isIosHostApp } from "../core/android_bridge";
import {
  AI_ASSISTANT_PHONON_VOICE_ID,
  encodeMonoPcm16Wav,
  getPhononStreamSynthesizerForTest,
  PhononNeuralTts,
  PhononStatusSnapshot,
  sharedPhononTts,
} from "./phonon_tts";
import { FOLA_PIPER_VOICE_URI, ORUS_PIPER_VOICE_URI, PiperNeuralTts } from "./piper_tts";

export interface AIAudioOutputDevice {
  deviceId: string;
  label: string;
}

export interface AIAudioOutputSnapshot {
  sinkSelectionSupported: boolean;
  devices: AIAudioOutputDevice[];
  selectedSinkId: string;
  labelsUnlocked: boolean;
  speaking: boolean;
  synthesizing: boolean;
  phonon: PhononStatusSnapshot;
}

const AI_SINK_STORAGE_KEY = "slaprf.ai.audio_sink.v1";
const ENVELOPE_HZ = 50;
/** Inaudible -80 dBFS tone keeping the OS / USB / Bluetooth audio sink awake between replies (matches `announcer.ts`). */
const AI_KEEP_AWAKE_GAIN = 0.0001;
/** Hardware DAC wake-up margin when an `AudioContext` is newly created, resumed, or switched to a new sink. */
const COLD_DAC_WAKE_MARGIN_MS = 420;
/** Opening utterance lead-in & streaming jitter cushion on an already-warm `AudioContext`. */
const WARM_UTTERANCE_LEAD_IN_SEC = 0.12;

function nowPerfMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

type SetSinkIdAudioElement = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

type SetSinkIdAudioContext = AudioContext & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

interface ScheduledEnvelopeSegment {
  startCtxTime: number;
  endCtxTime: number;
  bins: Float32Array;
}

function supportsAudioSetSinkId(): boolean {
  if (typeof window !== "undefined") {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx && typeof (AudioCtx.prototype as { setSinkId?: unknown }).setSinkId === "function") {
      return true;
    }
  }
  if (typeof HTMLMediaElement === "undefined") return false;
  return typeof (HTMLMediaElement.prototype as { setSinkId?: unknown }).setSinkId === "function";
}

function isNativeHtmlMediaPlay(): boolean {
  if (typeof HTMLMediaElement === "undefined") return false;
  if (typeof HTMLMediaElement.prototype.play !== "function") return false;
  try {
    return Function.prototype.toString.call(HTMLMediaElement.prototype.play).includes("[native code]");
  } catch {
    return false;
  }
}

function readStoredSinkId(): string {
  if (typeof window === "undefined") return "";
  try {
    return (window.localStorage.getItem(AI_SINK_STORAGE_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

function writeStoredSinkId(sinkId: string): void {
  if (typeof window === "undefined") return;
  try {
    if (!sinkId) {
      window.localStorage.removeItem(AI_SINK_STORAGE_KEY);
    } else {
      window.localStorage.setItem(AI_SINK_STORAGE_KEY, sinkId);
    }
  } catch {
    // Ignore storage errors
  }
}

function cleanSpeechChunk(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#+\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

function computePcmEnvelopeBins(samples: Float32Array, sampleRate: number): Float32Array | null {
  if (!samples || samples.length === 0) return null;
  const sr = Math.max(8000, sampleRate || 24000);
  const samplesPerBin = Math.max(1, Math.floor(sr / ENVELOPE_HZ));
  const bins = Math.ceil(samples.length / samplesPerBin);
  const env = new Float32Array(bins);
  let peak = 0.08;
  for (let b = 0; b < bins; b++) {
    const start = b * samplesPerBin;
    const end = Math.min(samples.length, start + samplesPerBin);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      sumSq += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sumSq / Math.max(1, end - start));
    env[b] = rms;
    if (rms > peak) peak = rms;
  }
  const normDenom = Math.max(0.08, Math.min(0.45, peak));
  for (let b = 0; b < bins; b++) {
    env[b] = Math.min(1, Math.pow(env[b] / normDenom, 0.72));
  }
  return env;
}

function concatPcmChunks(chunks: readonly Float32Array[]): Float32Array {
  if (chunks.length === 0) return new Float32Array(0);
  if (chunks.length === 1) return chunks[0];
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Float32Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/**
 * Splits streaming assistant text into complete speakable sentences while preserving
 * decimal numbers (like `12.43s` or `v1.0`) so Sentence 1 begins synthesizing immediately
 * while the LLM is still streaming Sentence 2.
 */
export function extractCompletedSpeechSentences(
  rawText: string,
  alreadyConsumedChars: number,
  flushRemainder: boolean
): { sentences: string[]; nextConsumedChars: number } {
  const sentences: string[] = [];
  let cursor = Math.max(0, Math.min(alreadyConsumedChars, rawText.length));

  while (cursor < rawText.length) {
    // Skip leading whitespace
    while (cursor < rawText.length && /\s/.test(rawText[cursor])) {
      cursor++;
    }
    if (cursor >= rawText.length) break;

    let splitAt = -1;
    for (let i = cursor; i < rawText.length; i++) {
      const ch = rawText[i];
      const next = i + 1 < rawText.length ? rawText[i + 1] : "";
      const prev = i > 0 ? rawText[i - 1] : "";

      if (ch === "\n" && i - cursor >= 14) {
        splitAt = i + 1;
        break;
      }

      if (ch === "." || ch === "!" || ch === "?") {
        // Don't split inside decimals (`12.48`) or abbreviations without trailing whitespace
        if (ch === "." && /\d/.test(prev) && /\d/.test(next)) {
          continue;
        }
        if (/\s/.test(next) && i - cursor >= 12) {
          splitAt = i + 1;
          break;
        }
      }

      // Split long clauses at em-dash / colon / semicolon once >= 48 chars accumulated
      if ((ch === ";" || ch === ":" || ch === "—") && /\s/.test(next) && i - cursor >= 48) {
        splitAt = i + 1;
        break;
      }
    }

    if (splitAt < 0) {
      if (flushRemainder) {
        const tail = cleanSpeechChunk(rawText.slice(cursor));
        if (tail) {
          sentences.push(tail);
        }
        cursor = rawText.length;
      }
      break;
    }

    const piece = cleanSpeechChunk(rawText.slice(cursor, splitAt));
    cursor = splitAt;
    if (piece) {
      sentences.push(piece);
    }
  }

  return { sentences, nextConsumedChars: cursor };
}

/**
 * Dedicated audio output controller for the built-in AI Assistant.
 *
 * Synthesizes replies 100% locally on-device via Gradium Phonon (`gradium/phonon-31m-en`,
 * WebGPU / WASM SIMD) onto an isolated `AudioContext` (`playbackCtx`), completely separate
 * from the PA `Announcer` (`announcer.ts`) so conversations with the AI Assistant route
 * directly to the Race Director's chosen headset (`setSinkId`) and never interrupt lap callouts.
 */
export class AiAudioOutputService {
  private devices: AIAudioOutputDevice[] = [];
  private selectedSinkId = readStoredSinkId();
  private labelsUnlocked = false;
  private speaking = false;
  private synthesizing = false;

  private readonly phonon: PhononNeuralTts;
  private playbackCtx: SetSinkIdAudioContext | null = null;
  private sinkReadyAtPerfMs = 0;
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  private readonly activeSourceTimers = new Set<number>();
  private readonly sourceDrainWaiters = new Set<() => void>();
  private nextScheduledCtxTime = 0;
  private readonly envelopeSegments: ScheduledEnvelopeSegment[] = [];
  private lastAppliedCtxSink: string | null = null;
  private audioEl: SetSinkIdAudioElement | null = null;
  private lastAppliedMediaSink: string | null = null;
  private activeBlobUrl = "";
  private activeAbort: AbortController | null = null;
  private activeMediaEnvelope: Float32Array | null = null;
  private offlinePiper: PiperNeuralTts | null = null;
  private systemSpeechActive = false;
  private deviceListenerAttached = false;

  // Streaming sentence-pipeline state
  private streamAbort: AbortController | null = null;
  private streamConsumedChars = 0;
  private streamSpokenCharsTotal = 0;
  private streamSentenceQueue: string[] = [];
  private streamActive = false;
  private streamDraining = false;
  private streamFallbackToOffline = false;

  private readonly listeners = new Set<(snap: AIAudioOutputSnapshot) => void>();

  constructor(phononEngine: PhononNeuralTts = sharedPhononTts) {
    this.phonon = phononEngine;
    this.phonon.subscribe(() => {
      this.emit();
    });
  }

  public get snapshot(): AIAudioOutputSnapshot {
    return {
      sinkSelectionSupported: supportsAudioSetSinkId(),
      devices: this.devices.map((d) => ({ ...d })),
      selectedSinkId: this.selectedSinkId,
      labelsUnlocked: this.labelsUnlocked,
      speaking: this.speaking,
      synthesizing: this.synthesizing,
      phonon: this.phonon.snapshot,
    };
  }

  public subscribe(fn: (snap: AIAudioOutputSnapshot) => void): () => void {
    this.listeners.add(fn);
    this.ensureDeviceChangeListener();
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snap = this.snapshot;
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  public async previewVoice(): Promise<void> {
    this.prewarm();
    await this.speak("Din holds the fastest lap at 11.84 seconds. Heat 2 is ready on the track.");
  }

  /**
   * Returns instantaneous normalized speech amplitude (`0..1`) at 60 FPS so the
   * AI Assistant orb pulses organically in sync with the spoken reply.
   */
  public getOutputLevel(): number {
    if (!this.speaking) return 0;
    if (this.playbackCtx && this.envelopeSegments.length > 0 && this.activeSources.size > 0) {
      const now = this.playbackCtx.currentTime;
      for (let i = 0; i < this.envelopeSegments.length; i++) {
        const seg = this.envelopeSegments[i];
        if (now >= seg.startCtxTime && now < seg.endCtxTime) {
          const idx = Math.floor((now - seg.startCtxTime) * ENVELOPE_HZ);
          if (idx >= 0 && idx < seg.bins.length) {
            return seg.bins[idx];
          }
        }
      }
    }
    if (this.activeMediaEnvelope && this.audioEl && !this.audioEl.paused) {
      const idx = Math.floor((this.audioEl.currentTime || 0) * ENVELOPE_HZ);
      if (idx >= 0 && idx < this.activeMediaEnvelope.length) {
        return this.activeMediaEnvelope[idx];
      }
    }
    const t = (typeof performance !== "undefined" ? performance.now() : Date.now()) * 0.001;
    return 0.36 + 0.28 * Math.abs(Math.sin(t * 7.8)) + 0.16 * Math.abs(Math.sin(t * 13.3 + 1.1));
  }

  private ensurePlaybackContext(): SetSinkIdAudioContext | null {
    if (this.playbackCtx) return this.playbackCtx;
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      let ctx: SetSinkIdAudioContext;
      try {
        ctx = new AudioCtx({ latencyHint: "interactive" }) as SetSinkIdAudioContext;
      } catch {
        ctx = new AudioCtx() as SetSinkIdAudioContext;
      }
      // Keep the OS PipeWire / CoreAudio / WASAPI / USB / Bluetooth audio stream continuously
      // open so the hardware DAC never sleeps and swallows the opening syllable of a reply.
      if (typeof ctx.createOscillator === "function" && typeof ctx.createGain === "function") {
        try {
          const tone = ctx.createOscillator();
          const gain = ctx.createGain();
          tone.frequency.value = 440;
          gain.gain.value = AI_KEEP_AWAKE_GAIN;
          tone.connect(gain);
          gain.connect(ctx.destination);
          tone.start();
        } catch {
          // Ignore keep-awake setup failures on restricted/mocked contexts
        }
      }
      this.playbackCtx = ctx;
      this.lastAppliedCtxSink = null;
      this.sinkReadyAtPerfMs = nowPerfMs() + COLD_DAC_WAKE_MARGIN_MS;
      return this.playbackCtx;
    } catch {
      return null;
    }
  }

  /**
   * Pre-warms both the dedicated AI Assistant `AudioContext` (unlocking it inside the user's
   * microphone or click gesture so multi-sentence replies never hit autoplay blocks) and the
   * local on-device Phonon TTS Web Worker.
   */
  public prewarm(): void {
    const ctx = this.ensurePlaybackContext();
    if (ctx) {
      if (ctx.state === "suspended") {
        this.sinkReadyAtPerfMs = Math.max(this.sinkReadyAtPerfMs, nowPerfMs() + COLD_DAC_WAKE_MARGIN_MS);
        void ctx.resume().catch(() => undefined);
      }
      void this.applySinkToActiveOutputs();
    }
    void this.phonon.preload(false);
  }

  private ensureDeviceChangeListener(): void {
    if (this.deviceListenerAttached) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.addEventListener) return;
    this.deviceListenerAttached = true;
    navigator.mediaDevices.addEventListener("devicechange", () => {
      void this.refreshDevices(false);
    });
  }

  public async refreshDevices(unlockWithMicPrompt = false): Promise<AIAudioOutputSnapshot> {
    this.ensureDeviceChangeListener();
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return this.snapshot;
    }

    if (unlockWithMicPrompt && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        for (const track of stream.getTracks()) {
          track.stop();
        }
      } catch {
        // User declined mic permission; continue with whatever outputs browser exposes
      }
    }

    try {
      const raw = await navigator.mediaDevices.enumerateDevices();
      const outs = raw.filter((d) => d.kind === "audiooutput");
      const seen = new Set<string>();
      const list: AIAudioOutputDevice[] = [];
      let anyLabel = false;
      let idx = 1;

      for (const d of outs) {
        const id = (d.deviceId || "").trim();
        if (id === "communications") continue;
        const normId = id === "default" ? "" : id;
        if (seen.has(normId)) continue;
        seen.add(normId);
        const cleanLabel = (d.label || "").trim();
        if (cleanLabel) {
          anyLabel = true;
        }
        const label =
          normId === ""
            ? cleanLabel
              ? cleanLabel.replace(/^Default\s*[-–:]\s*/i, "Default · ")
              : "System Default Output"
            : cleanLabel || `Audio Output ${idx}`;
        if (normId !== "") idx++;
        list.push({ deviceId: normId, label });
      }

      if (!seen.has("")) {
        list.unshift({ deviceId: "", label: "System Default Output" });
      }

      this.devices = list;
      this.labelsUnlocked = anyLabel;
      this.emit();
    } catch {
      // Ignore enumerateDevices failure on restricted environments
    }

    return this.snapshot;
  }

  public async setSelectedSinkId(sinkId: string): Promise<void> {
    const clean = (sinkId || "").trim();
    this.selectedSinkId = clean === "default" ? "" : clean;
    writeStoredSinkId(this.selectedSinkId);
    await this.applySinkToActiveOutputs();
    this.emit();
  }

  private resolveEffectiveSinkId(): string {
    if (!this.selectedSinkId) return "";
    if (this.devices.length > 0 && !this.devices.some((d) => d.deviceId === this.selectedSinkId)) {
      return "";
    }
    return this.selectedSinkId;
  }

  private async applySinkToActiveOutputs(): Promise<void> {
    if (!supportsAudioSetSinkId()) return;
    const sink = this.resolveEffectiveSinkId();
    if (
      this.playbackCtx &&
      typeof this.playbackCtx.setSinkId === "function" &&
      this.lastAppliedCtxSink !== sink
    ) {
      try {
        await this.playbackCtx.setSinkId(sink);
        this.lastAppliedCtxSink = sink;
        this.sinkReadyAtPerfMs = Math.max(this.sinkReadyAtPerfMs, nowPerfMs() + COLD_DAC_WAKE_MARGIN_MS);
      } catch {
        // Fallback to default output if selected headset disconnected mid-session
      }
    }
    if (
      this.audioEl &&
      typeof this.audioEl.setSinkId === "function" &&
      this.lastAppliedMediaSink !== sink
    ) {
      try {
        await this.audioEl.setSinkId(sink);
        this.lastAppliedMediaSink = sink;
      } catch {
        // Fallback to default output if selected headset disconnected mid-session
      }
    }
  }

  private clearScheduledSources(): void {
    for (const timer of this.activeSourceTimers) {
      clearTimeout(timer);
    }
    this.activeSourceTimers.clear();
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
      } catch {
        // Ignore already-stopped source
      }
      try {
        src.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    this.activeSources.clear();
    this.nextScheduledCtxTime = 0;
    this.envelopeSegments.length = 0;
    this.notifySourceDrainWaiters();
  }

  private notifySourceDrainWaiters(): void {
    if (this.activeSources.size > 0) return;
    for (const wake of [...this.sourceDrainWaiters]) {
      this.sourceDrainWaiters.delete(wake);
      wake();
    }
  }

  private waitForActiveSourcesToFinish(signal: AbortSignal): Promise<void> {
    if (this.activeSources.size === 0 || signal.aborted) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        this.sourceDrainWaiters.delete(done);
        signal.removeEventListener("abort", done);
        resolve();
      };
      this.sourceDrainWaiters.add(done);
      signal.addEventListener("abort", done, { once: true });
    });
  }

  public stopSpeaking(): void {
    this.streamActive = false;
    this.streamFallbackToOffline = false;
    this.streamSentenceQueue = [];
    this.streamConsumedChars = 0;
    this.streamSpokenCharsTotal = 0;
    if (this.streamAbort) {
      this.streamAbort.abort();
      this.streamAbort = null;
    }
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    this.activeMediaEnvelope = null;
    this.clearScheduledSources();
    if (this.offlinePiper) {
      try {
        this.offlinePiper.stop();
      } catch {
        // Ignore offline Piper stop errors
      }
    }
    if (this.systemSpeechActive) {
      this.systemSpeechActive = false;
      try {
        getAndroidBridge()?.stopSpeech?.();
      } catch {
        // Ignore native stop errors
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore browser speechSynthesis cancel errors
        }
      }
    }
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.removeAttribute("src");
        this.audioEl.load?.();
      } catch {
        // Ignore media element reset errors
      }
    }
    if (this.activeBlobUrl) {
      try {
        URL.revokeObjectURL(this.activeBlobUrl);
      } catch {
        // Ignore
      }
      this.activeBlobUrl = "";
    }
    const wasActive = this.speaking || this.synthesizing;
    this.speaking = false;
    this.synthesizing = false;
    if (wasActive) {
      this.emit();
    }
  }

  private markSpeechPlaybackStarted(): void {
    if (!this.speaking || this.synthesizing) {
      this.synthesizing = false;
      this.speaking = true;
      this.emit();
    }
  }

  /**
   * Starts a pipelined multi-sentence TTS stream so each sentence begins synthesizing
   * locally via Phonon the instant its punctuation arrives rather than waiting for the
   * full LLM turn to finish.
   */
  public beginSpeechStream(): void {
    this.stopSpeaking();
    this.streamActive = true;
    this.streamAbort = new AbortController();
    this.streamConsumedChars = 0;
    this.streamSpokenCharsTotal = 0;
    this.streamSentenceQueue = [];
  }

  public pushSpeechStreamText(accumulatedRawText: string): void {
    if (!this.streamActive || !this.streamAbort) return;
    if (this.streamSpokenCharsTotal >= 340) return;

    const { sentences, nextConsumedChars } = extractCompletedSpeechSentences(
      accumulatedRawText,
      this.streamConsumedChars,
      false
    );
    this.streamConsumedChars = nextConsumedChars;
    this.enqueueSpeechSentences(sentences, this.streamAbort.signal);
  }

  public finishSpeechStream(finalRawText: string): void {
    if (!this.streamActive || !this.streamAbort) return;
    const signal = this.streamAbort.signal;
    if (this.streamSpokenCharsTotal < 340) {
      const { sentences, nextConsumedChars } = extractCompletedSpeechSentences(
        finalRawText,
        this.streamConsumedChars,
        true
      );
      this.streamConsumedChars = nextConsumedChars;
      this.enqueueSpeechSentences(sentences, signal);
    }
    this.streamActive = false;
    if (!this.streamDraining && this.activeSources.size === 0 && !signal.aborted) {
      if (this.speaking || this.synthesizing) {
        this.synthesizing = false;
        this.speaking = false;
        this.emit();
      }
    }
  }

  private enqueueSpeechSentences(sentences: string[], signal: AbortSignal): void {
    if (sentences.length === 0 || signal.aborted) return;
    let pushed = 0;
    for (const s of sentences) {
      if (!s || this.streamSpokenCharsTotal >= 340) break;
      const budget = 360 - this.streamSpokenCharsTotal;
      const clipped = s.length > budget ? `${s.slice(0, budget)}...` : s;
      this.streamSpokenCharsTotal += clipped.length;
      this.streamSentenceQueue.push(clipped);
      pushed++;
    }
    if (pushed > 0 && !this.speaking && !this.synthesizing) {
      this.synthesizing = true;
      this.emit();
    }
    if (!this.streamDraining && this.streamSentenceQueue.length > 0) {
      void this.drainSpeechStreamQueue(signal);
    }
  }

  private async drainSpeechStreamQueue(signal: AbortSignal): Promise<void> {
    this.streamDraining = true;
    try {
      while (this.streamSentenceQueue.length > 0 && !signal.aborted) {
        if (!this.speaking && !this.synthesizing) {
          this.synthesizing = true;
          this.emit();
        }
        const sentence = this.streamSentenceQueue.shift()!;
        if (signal.aborted) break;

        if (!this.streamFallbackToOffline) {
          const ok = await this.streamPhononSentence(sentence, signal);
          if (signal.aborted) break;
          if (!ok) {
            this.streamFallbackToOffline = true;
            await this.waitForActiveSourcesToFinish(signal);
            if (!signal.aborted) {
              await this.playOfflineFallback(sentence, signal).catch(() => undefined);
            }
          }
        } else {
          await this.playOfflineFallback(sentence, signal).catch(() => undefined);
        }
      }

      // Wait for scheduled WebAudio PCM frames to finish playing out once no more LLM sentences remain
      if (!signal.aborted && !this.streamActive && this.streamSentenceQueue.length === 0) {
        await this.waitForActiveSourcesToFinish(signal);
      }
    } finally {
      this.streamDraining = false;
      // Check if new sentences arrived while awaiting audio drain
      if (!signal.aborted && this.streamSentenceQueue.length > 0) {
        void this.drainSpeechStreamQueue(signal);
        return;
      }
      if (
        !signal.aborted &&
        this.streamSentenceQueue.length === 0 &&
        !this.streamActive &&
        this.activeSources.size === 0
      ) {
        this.activeMediaEnvelope = null;
        if (this.speaking || this.synthesizing) {
          this.synthesizing = false;
          this.speaking = false;
          this.emit();
        }
      }
    }
  }

  public async speak(text: string, opts?: { offlineOnly?: boolean }): Promise<void> {
    const clean = (text || "").trim();
    if (!clean) return;

    this.stopSpeaking();
    const abortCtrl = new AbortController();
    this.activeAbort = abortCtrl;
    this.synthesizing = true;
    this.speaking = false;
    this.emit();

    try {
      const canRunPhonon =
        !opts?.offlineOnly ||
        this.phonon.snapshot.state === "ready" ||
        (await this.phonon.hasCachedModelOffline());

      if (canRunPhonon) {
        const ok = await this.streamPhononSentence(clean, abortCtrl.signal);
        if (abortCtrl.signal.aborted) return;
        if (ok) {
          await this.waitForActiveSourcesToFinish(abortCtrl.signal);
          return;
        }
      }

      await this.playOfflineFallback(clean, abortCtrl.signal);
    } catch {
      if (!abortCtrl.signal.aborted) {
        await this.playOfflineFallback(clean, abortCtrl.signal).catch(() => undefined);
      }
    } finally {
      if (this.activeAbort === abortCtrl) {
        this.activeAbort = null;
        this.activeMediaEnvelope = null;
        this.synthesizing = false;
        this.speaking = false;
        this.emit();
      }
    }
  }

  /**
   * Generates `80 ms` mono `Float32Array` frames locally via Phonon and schedules them gaplessly
   * onto `playbackCtx` as they stream from the Web Worker (or falls back to WAV playback on
   * `HTMLAudioElement` when a non-default headset sink is selected on a browser without
   * `AudioContext.setSinkId`).
   */
  private async streamPhononSentence(text: string, signal: AbortSignal): Promise<boolean> {
    if (signal.aborted) return true;

    const rawCtx = isNativeHtmlMediaPlay() ? this.ensurePlaybackContext() : null;
    const candidateCtx =
      rawCtx && (!this.resolveEffectiveSinkId() || typeof rawCtx.setSinkId === "function")
        ? rawCtx
        : null;

    let webAudioCtx: SetSinkIdAudioContext | null = null;
    if (candidateCtx) {
      await this.applySinkToActiveOutputs();
      if (signal.aborted) return true;
      if (candidateCtx.state !== "running") {
        this.sinkReadyAtPerfMs = Math.max(this.sinkReadyAtPerfMs, nowPerfMs() + COLD_DAC_WAKE_MARGIN_MS);
        await Promise.race([
          candidateCtx.resume().catch(() => undefined),
          new Promise<void>((r) => setTimeout(r, 60)),
        ]);
      }
      if (signal.aborted) return true;
      if (candidateCtx.state === "running") {
        webAudioCtx = candidateCtx;
      }
    }

    try {
      const stream = await this.phonon.stream(text, {
        voice: AI_ASSISTANT_PHONON_VOICE_ID,
        signal,
      });
      if (signal.aborted) {
        stream.cancel();
        return true;
      }

      const sampleRate = Math.max(8000, stream.sampleRate || 24000);

      if (webAudioCtx) {
        let scheduledAny = false;
        for await (const pcm of stream) {
          if (signal.aborted) {
            stream.cancel();
            return true;
          }
          if (!pcm || pcm.length === 0) continue;

          const audioBuf = await this.createPcmAudioBuffer(webAudioCtx, pcm, sampleRate);
          if (signal.aborted) {
            stream.cancel();
            return true;
          }
          if (!audioBuf || audioBuf.length === 0) continue;

          this.scheduleStreamingBuffer(webAudioCtx, audioBuf, pcm, sampleRate, signal);
          scheduledAny = true;
        }

        if (scheduledAny) {
          // Natural 55 ms breath pause before the next queued sentence schedules behind this one
          this.nextScheduledCtxTime = Math.max(this.nextScheduledCtxTime, webAudioCtx.currentTime) + 0.055;
          return true;
        }
        return false;
      }

      // Fallback path when `HTMLAudioElement.setSinkId` is required (e.g. non-Chromium sink routing)
      const collected: Float32Array[] = [];
      for await (const pcm of stream) {
        if (signal.aborted) {
          stream.cancel();
          return true;
        }
        if (pcm && pcm.length > 0) {
          collected.push(pcm);
        }
      }
      if (collected.length === 0) return false;

      const isTestMock = getPhononStreamSynthesizerForTest() !== undefined;
      const leadInSamples = isTestMock ? 0 : Math.round(sampleRate * 0.22);
      const wavChunks =
        leadInSamples > 0 ? [new Float32Array(leadInSamples), ...collected] : collected;
      const fullPcm = concatPcmChunks(wavChunks);
      this.activeMediaEnvelope = computePcmEnvelopeBins(fullPcm, sampleRate);
      const wavBuf = encodeMonoPcm16Wav(wavChunks, sampleRate);
      await this.playAudioBytesViaMediaElementFallback(wavBuf, "audio/wav", signal);
      return true;
    } catch {
      return false;
    }
  }

  private async createPcmAudioBuffer(
    ctx: SetSinkIdAudioContext,
    pcm: Float32Array,
    sampleRate: number
  ): Promise<AudioBuffer | null> {
    if (typeof ctx.createBuffer === "function") {
      const buf = ctx.createBuffer(1, pcm.length, sampleRate);
      buf.getChannelData(0).set(pcm);
      return buf;
    }
    if (typeof ctx.decodeAudioData === "function") {
      try {
        return await ctx.decodeAudioData(encodeMonoPcm16Wav([pcm], sampleRate));
      } catch {
        return null;
      }
    }
    return null;
  }

  private scheduleStreamingBuffer(
    ctx: SetSinkIdAudioContext,
    audioBuf: AudioBuffer,
    rawPcm: Float32Array,
    sampleRate: number,
    signal: AbortSignal
  ): void {
    const now = ctx.currentTime || 0;
    while (this.envelopeSegments.length > 0 && this.envelopeSegments[0].endCtxTime < now - 0.25) {
      this.envelopeSegments.shift();
    }

    const isTestMock = getPhononStreamSynthesizerForTest() !== undefined;
    const isUtteranceHead = this.activeSources.size === 0 && this.nextScheduledCtxTime <= now;
    let minLeadSec = 0.012;
    if (!isTestMock && isUtteranceHead) {
      const remainingWakeSec = Math.max(0, (this.sinkReadyAtPerfMs - nowPerfMs()) / 1000);
      minLeadSec = Math.max(WARM_UTTERANCE_LEAD_IN_SEC, Math.min(0.45, remainingWakeSec));
    }

    const startAt = Math.max(now + minLeadSec, this.nextScheduledCtxTime);
    const dur = audioBuf.duration > 0 ? audioBuf.duration : rawPcm.length / sampleRate;
    const endAt = startAt + dur;
    this.nextScheduledCtxTime = endAt;

    const bins = computePcmEnvelopeBins(rawPcm, sampleRate);
    if (bins) {
      this.envelopeSegments.push({ startCtxTime: startAt, endCtxTime: endAt, bins });
    }

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(ctx.destination);
    this.activeSources.add(src);
    this.markSpeechPlaybackStarted();

    const safetyMs = Math.max(220, Math.ceil((endAt - now) * 1000) + 250);
    let settled = false;
    let safetyTimer = 0;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      if (safetyTimer) {
        clearTimeout(safetyTimer);
        this.activeSourceTimers.delete(safetyTimer);
        safetyTimer = 0;
      }
      signal.removeEventListener("abort", cleanup);
      src.onended = null;
      this.activeSources.delete(src);
      try {
        src.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.notifySourceDrainWaiters();
      if (
        this.activeSources.size === 0 &&
        !this.streamDraining &&
        this.streamSentenceQueue.length === 0 &&
        !this.streamActive &&
        !this.activeAbort &&
        this.speaking
      ) {
        this.speaking = false;
        this.synthesizing = false;
        this.emit();
      }
    };

    src.onended = cleanup;
    signal.addEventListener("abort", cleanup, { once: true });
    safetyTimer = window.setTimeout(cleanup, safetyMs);
    this.activeSourceTimers.add(safetyTimer);

    try {
      src.start(startAt);
    } catch {
      cleanup();
    }
  }

  private async playAudioBytesViaMediaElementFallback(
    buf: ArrayBuffer,
    mimeType: string,
    signal: AbortSignal
  ): Promise<void> {
    if (typeof Audio === "undefined") {
      this.markSpeechPlaybackStarted();
      return;
    }
    if (!this.audioEl) {
      this.audioEl = new Audio() as SetSinkIdAudioElement;
      this.audioEl.preload = "auto";
      this.lastAppliedMediaSink = null;
    }
    await this.applySinkToActiveOutputs();
    if (signal.aborted) return;

    const blob = new Blob([buf], { type: mimeType });
    const url = URL.createObjectURL(blob);
    this.activeBlobUrl = url;
    const el = this.audioEl;
    el.src = url;

    const approxDurationSec = Math.max(0.1, (buf.byteLength - 44) / (24000 * 2));
    const safetyMs = Math.max(250, Math.ceil(approxDurationSec * 1000) + 350);

    await new Promise<void>((resolve) => {
      let settled = false;
      let started = false;
      let safetyTimer = 0;
      const onStarted = () => {
        if (settled || started) return;
        started = true;
        el.removeEventListener("playing", onStarted);
        if (!signal.aborted) {
          this.markSpeechPlaybackStarted();
        }
      };
      const finish = () => {
        if (settled) return;
        settled = true;
        if (safetyTimer) {
          clearTimeout(safetyTimer);
          safetyTimer = 0;
        }
        el.removeEventListener("playing", onStarted);
        el.removeEventListener("ended", finish);
        el.removeEventListener("error", finish);
        signal.removeEventListener("abort", finish);
        resolve();
      };
      el.addEventListener("playing", onStarted, { once: true });
      el.addEventListener("ended", finish, { once: true });
      el.addEventListener("error", finish, { once: true });
      signal.addEventListener("abort", finish, { once: true });
      safetyTimer = window.setTimeout(finish, safetyMs);
      const playPromise = el.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise.then(onStarted, finish);
      } else {
        onStarted();
      }
    });

    if (this.activeBlobUrl === url) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore
      }
      this.activeBlobUrl = "";
    }
  }

  private resolveDistinctOfflineVoiceUri(): string {
    // Always use a different voice from the active Race Announcer (`gate-timer.announcer`, default Orus)
    // so even if Phonon is not yet cached when offline, AI Assistant and Race Announcer never sound identical!
    let announcerVoice = ORUS_PIPER_VOICE_URI;
    try {
      const raw = typeof window !== "undefined" ? window.localStorage.getItem("gate-timer.announcer") : null;
      if (raw) {
        const parsed = JSON.parse(raw) as { voiceURI?: string };
        if (typeof parsed?.voiceURI === "string" && parsed.voiceURI.trim()) {
          announcerVoice = parsed.voiceURI.trim();
        }
      }
    } catch {
      // Ignore storage errors
    }
    return announcerVoice === FOLA_PIPER_VOICE_URI ? ORUS_PIPER_VOICE_URI : FOLA_PIPER_VOICE_URI;
  }

  private async playOfflineFallback(text: string, signal: AbortSignal): Promise<void> {
    if (signal.aborted || typeof window === "undefined") return;

    // 1. Prefer an already-cached local Piper neural voice (never trigger a Hugging Face download while offline).
    const ctx = this.ensurePlaybackContext();
    if (ctx) {
      await this.applySinkToActiveOutputs();
      if (ctx.state !== "running") {
        await Promise.race([
          ctx.resume().catch(() => undefined),
          new Promise<void>((r) => setTimeout(r, 80)),
        ]);
      }
      if (!signal.aborted && ctx.state === "running") {
        if (!this.offlinePiper) {
          this.offlinePiper = new PiperNeuralTts(() => undefined);
        }
        const preferredUri = this.resolveDistinctOfflineVoiceUri();
        const alternateUri = preferredUri === FOLA_PIPER_VOICE_URI ? ORUS_PIPER_VOICE_URI : FOLA_PIPER_VOICE_URI;
        let cachedUri = "";
        if (await this.offlinePiper.hasCachedVoiceOffline(preferredUri).catch(() => false)) {
          cachedUri = preferredUri;
        } else if (await this.offlinePiper.hasCachedVoiceOffline(alternateUri).catch(() => false)) {
          cachedUri = alternateUri;
        }
        if (cachedUri && !signal.aborted) {
          try {
            this.markSpeechPlaybackStarted();
            await this.offlinePiper.speak(text, cachedUri, 1.04, 0.95, ctx);
            return;
          } catch {
            // Fall through to OS native/system speech synthesis below
          }
        }
      }
    }

    if (signal.aborted) return;

    // 2. Guaranteed 100% offline OS fallback: native iOS AVSpeechSynthesizer / Android TTS bridge, or browser speechSynthesis.
    await this.playSystemSpeechFallback(text, signal);
  }

  private async playSystemSpeechFallback(text: string, signal: AbortSignal): Promise<void> {
    if (signal.aborted || typeof window === "undefined") return;

    const bridge = getAndroidBridge();
    if (bridge && typeof bridge.speak === "function") {
      this.systemSpeechActive = true;
      this.markSpeechPlaybackStarted();
      try {
        if (isIosHostApp()) {
          bridge.speak(text, 1.0, 0.95, true, "system");
        } else {
          bridge.speak(text, 1.0, 0.95, true);
        }
        const startedAt = Date.now();
        const maxMs = Math.max(8_000, text.length * 160);
        await new Promise<void>((resolve) => {
          let settled = false;
          let timer = 0;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (timer) window.clearTimeout(timer);
            signal.removeEventListener("abort", onAbort);
            resolve();
          };
          const onAbort = () => {
            try {
              bridge.stopSpeech?.();
            } catch {
              // Ignore
            }
            finish();
          };
          const poll = () => {
            if (settled || signal.aborted) {
              finish();
              return;
            }
            const elapsed = Date.now() - startedAt;
            if (elapsed >= 220 && (!bridge.isSpeaking?.() || elapsed >= maxMs)) {
              finish();
              return;
            }
            timer = window.setTimeout(poll, 100);
          };
          signal.addEventListener("abort", onAbort, { once: true });
          timer = window.setTimeout(poll, 220);
        });
      } finally {
        this.systemSpeechActive = false;
      }
      return;
    }

    if ("speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
      this.systemSpeechActive = true;
      this.markSpeechPlaybackStarted();
      try {
        const synth = window.speechSynthesis;
        if (synth.paused) {
          synth.resume();
        }
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.02;
        utterance.volume = 0.95;
        const maxMs = Math.max(8_000, text.length * 160);
        await new Promise<void>((resolve) => {
          let settled = false;
          let timer = 0;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (timer) window.clearTimeout(timer);
            signal.removeEventListener("abort", onAbort);
            utterance.onend = null;
            utterance.onerror = null;
            resolve();
          };
          const onAbort = () => {
            try {
              synth.cancel();
            } catch {
              // Ignore
            }
            finish();
          };
          utterance.onend = finish;
          utterance.onerror = finish;
          signal.addEventListener("abort", onAbort, { once: true });
          timer = window.setTimeout(finish, maxMs);
          try {
            synth.speak(utterance);
          } catch {
            finish();
          }
        });
      } finally {
        this.systemSpeechActive = false;
      }
    }
  }
  /**
   * Attaches a one-time passive user-gesture listener so the dedicated `AudioContext` and its
   * `-80 dBFS` keep-awake oscillator wake the OS audio sink on the user's first click/tap,
   * well before the first spoken reply begins.
   */
  public bindFirstGestureKeepAwake(): void {
    if (typeof window === "undefined") return;
    const onFirstGesture = () => {
      if (getPhononStreamSynthesizerForTest() !== undefined) return;
      window.removeEventListener("pointerdown", onFirstGesture, true);
      window.removeEventListener("keydown", onFirstGesture, true);
      const ctx = this.ensurePlaybackContext();
      if (ctx) {
        if (ctx.state === "suspended") {
          this.sinkReadyAtPerfMs = Math.max(this.sinkReadyAtPerfMs, nowPerfMs() + COLD_DAC_WAKE_MARGIN_MS);
          void ctx.resume().catch(() => undefined);
        }
        void this.applySinkToActiveOutputs();
      }
    };
    window.addEventListener("pointerdown", onFirstGesture, { capture: true, passive: true });
    window.addEventListener("keydown", onFirstGesture, { capture: true, passive: true });
  }
}

export const sharedAiAudioOutput = new AiAudioOutputService();
sharedAiAudioOutput.bindFirstGestureKeepAwake();
