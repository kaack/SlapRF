/**
 * Local embedded Text-to-Speech powered by Gradium Phonon (`phonon-tts@0.9.0`, MIT / Apache-2.0,
 * vendored under `/vendor/phonon-tts/`) running the embedded `gradium/phonon-4.5m-en-9voices`
 * `q8` checkpoint (`11.5 MB`, `/models/phonon-4.5m/`) inside a dedicated off-main-thread Web Worker
 * via WebGPU or WebAssembly SIMD128.
 *
 * Voice allocation:
 *  - `Harper` is permanently reserved for the AI Assistant (`sharedPhononTts`) so the AI Assistant
 *    and the PA Race Announcer never share the same voice.
 *  - The remaining 8 built-in voices (`ANNOUNCER_PHONON_VOICES`, `phonon:<id>`) are available to
 *    the Race Announcer on a separate `PhononNeuralTts` worker instance.
 */

import { getAndroidBridge } from "../core/android_bridge";

export interface PhononVoiceOption {
  /** `"phonon:<id>"` URI for Race Announcer voices, or `"phonon:Harper"` for the AI Assistant. */
  uri: string;
  id: string;
  name: string;
  lang: string;
  /** Built-in `voice_name` conditioner token in `phonon-4.5m-en-9voices`. */
  condition: string;
}

export const AI_ASSISTANT_PHONON_VOICE: PhononVoiceOption = {
  uri: "phonon:Harper",
  id: "Harper",
  name: "Harper (US · Female)",
  lang: "en-US",
  condition: "4SZHfMpw-p46Ywgs.ba7a5a45@300",
};

export const AI_ASSISTANT_PHONON_VOICE_ID = AI_ASSISTANT_PHONON_VOICE.id;

/**
 * The 8 built-in Phonon voices exposed in the Race Announcer (`Harper` is excluded and dedicated
 * exclusively to the AI Assistant).
 */
export const ANNOUNCER_PHONON_VOICES: readonly PhononVoiceOption[] = [
  {
    uri: "phonon:Sterling",
    id: "Sterling",
    name: "Sterling (US · Male)",
    lang: "en-US",
    condition: "6MFfc37kq0sBjBjy.ba7a5a45@300",
  },
  {
    uri: "phonon:Russell",
    id: "Russell",
    name: "Russell (US · Male)",
    lang: "en-US",
    condition: "_6Aslh2DxfmnRLmP.ba7a5a45@300",
  },
  {
    uri: "phonon:Marlowe",
    id: "Marlowe",
    name: "Marlowe (US · Female)",
    lang: "en-US",
    condition: "Bla6SbVMczYnOhfK.ba7a5a45@300",
  },
  {
    uri: "phonon:Brooklyn",
    id: "Brooklyn",
    name: "Brooklyn (US · Female)",
    lang: "en-US",
    condition: "D6COLz20Hw7uh3UK.ba7a5a45@300",
  },
  {
    uri: "phonon:Toby",
    id: "Toby",
    name: "Toby (UK · Male)",
    lang: "en-GB",
    condition: "dME3IWyZBvmh1n1q.ba7a5a45@300",
  },
  {
    uri: "phonon:Reuben",
    id: "Reuben",
    name: "Reuben (UK · Male)",
    lang: "en-GB",
    condition: "CF0NgaMwHMMrHZn0.ba7a5a45@300",
  },
  {
    uri: "phonon:Tilly",
    id: "Tilly",
    name: "Tilly (UK · Female)",
    lang: "en-GB",
    condition: "4rdlkbxRv4m3UQTW.ba7a5a45@300",
  },
  {
    uri: "phonon:Freya",
    id: "Freya",
    name: "Freya (UK · Female)",
    lang: "en-GB",
    condition: "GgfEkEJtxZR7gnpy.ba7a5a45@300",
  },
] as const;

const ALL_PHONON_VOICES: readonly PhononVoiceOption[] = [
  AI_ASSISTANT_PHONON_VOICE,
  ...ANNOUNCER_PHONON_VOICES,
];

export function isPhononAnnouncerVoiceURI(uri: string): boolean {
  if (!uri || !uri.startsWith("phonon:")) return false;
  return ANNOUNCER_PHONON_VOICES.some((v) => v.uri === uri);
}

export function getPhononAnnouncerVoice(uri: string): PhononVoiceOption {
  return ANNOUNCER_PHONON_VOICES.find((v) => v.uri === uri) ?? ANNOUNCER_PHONON_VOICES[0];
}

const EN_HYPHENATED_TENS_RE =
  /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)\b/gi;

export function prepareTextForPhonon(raw: string): string {
  return (raw || "")
    .trim()
    .replace(/\s*·\s*/g, ", ")
    .replace(/\bSlapRF\b/gi, "Slap R F")
    .replace(/\bIMD6\b/gi, "I M D 6")
    .replace(EN_HYPHENATED_TENS_RE, "$1 $2")
    .replace(/\b(\d+)\.00\b/g, "$1")
    .replace(/\b(\d+)\.([1-9])0\b/g, "$1.$2");
}

export type PhononLoadState = "idle" | "loading" | "ready" | "error";

export interface PhononStatusSnapshot {
  state: PhononLoadState;
  progressPct: number;
  device: "webgpu" | "cpu" | null;
  cachedOffline: boolean;
  voiceId: string;
  error: string;
}

export interface PhononSpeechStream {
  readonly sampleRate: number;
  cancel(): void;
  [Symbol.asyncIterator](): AsyncIterator<Float32Array>;
}

export type PhononStreamSynthesizer = (
  text: string,
  options: { voice?: string; signal?: AbortSignal }
) => Promise<PhononSpeechStream>;

interface RawPhononLoadProgress {
  file: string;
  loaded: number;
  total: number | null;
  cached: boolean;
}

interface RawPhononInstance {
  readonly sampleRate: number;
  readonly device: "webgpu" | "cpu";
  stream(
    text: string,
    options?: {
      voice?: string;
      temperature?: number;
      seed?: number | bigint;
      signal?: AbortSignal;
    }
  ): PhononSpeechStream & { done: Promise<unknown> };
  dispose(): void;
}

interface RawPhononModule {
  PhononTTS: {
    load(options: {
      lang: string;
      quant?: "q8" | "f32";
      device?: "auto" | "webgpu" | "cpu";
      threads?: "auto" | number;
      cache?: boolean;
      conditions?: Record<string, string | number>;
      workerUrl?: string | URL;
      wasmUrl?: string | URL;
      simdWasmUrl?: string | URL;
      onProgress?: (p: RawPhononLoadProgress) => void;
      model: {
        weights: { q8: string };
        tokenizer: string;
        config: string;
      };
    }): Promise<RawPhononInstance>;
  };
}

// Runtime dynamic `import(url)` preserved past esbuild bundling.
const runtimeImport = new Function("u", "return import(u)") as <T>(url: string) => Promise<T>;

let testStreamOverride: PhononStreamSynthesizer | null | undefined = undefined;

/**
 * Installs a deterministic in-memory stream synthesizer for unit tests, or `null` to simulate
 * Phonon unavailability and exercise offline fallback paths, or `undefined` to restore real Phonon.
 */
export function setPhononStreamSynthesizerForTest(
  fn: PhononStreamSynthesizer | null | undefined
): void {
  testStreamOverride = fn;
}

export function getPhononStreamSynthesizerForTest(): PhononStreamSynthesizer | null | undefined {
  return testStreamOverride;
}

/**
 * Encodes mono `Float32Array` PCM frames (`-1..1`) into a standard 16-bit RIFF WAV `ArrayBuffer`.
 * Used only on browsers where `AudioContext.setSinkId` is unavailable and non-default headset
 * output must route through `HTMLAudioElement.setSinkId`.
 */
export function encodeMonoPcm16Wav(chunks: readonly Float32Array[], sampleRate: number): ArrayBuffer {
  let totalSamples = 0;
  for (const c of chunks) {
    totalSamples += c.length;
  }
  const sr = Math.max(8000, Math.floor(sampleRate || 24000));
  const dataBytes = totalSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const dv = new DataView(buf);
  const writeAscii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      dv.setUint8(offset + i, s.charCodeAt(i));
    }
  };
  writeAscii(0, "RIFF");
  dv.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVEfmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true); // Mono
  dv.setUint32(24, sr, true);
  dv.setUint32(28, sr * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  writeAscii(36, "data");
  dv.setUint32(40, dataBytes, true);

  let byteOffset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const clamped = Math.max(-1, Math.min(1, chunk[i]));
      const s16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
      dv.setInt16(byteOffset, s16, true);
      byteOffset += 2;
    }
  }
  return buf;
}

function encodeFloat32ToPcm16Base64(samples: Float32Array): string {
  const pcm16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    pcm16[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  const bytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
  const chunkSize = 8192;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function resampleLinear(samples: Float32Array, rate: number): Float32Array {
  if (samples.length === 0 || Math.abs(rate - 1.0) < 0.01) return samples;
  const outLen = Math.max(1, Math.round(samples.length / rate));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcPos = i * rate;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = samples[Math.min(samples.length - 1, idx)];
    const s1 = samples[Math.min(samples.length - 1, idx + 1)];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function concatPcm(chunks: readonly Float32Array[]): Float32Array {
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

function resolveEmbeddedUrl(relPath: string): string {
  if (typeof window !== "undefined" && window.location) {
    const p = window.location.pathname || "/";
    let baseHref = window.location.href;
    const flyIdx = p.indexOf("/fly/");
    if (flyIdx >= 0) {
      baseHref = `${window.location.origin}${p.slice(0, flyIdx + 1)}`;
    } else if (p.endsWith("/fly")) {
      baseHref = `${window.location.origin}${p.slice(0, -3)}`;
    }
    return new URL(relPath, baseHref).href;
  }
  return relPath;
}

function isLoopbackHost(): boolean {
  if (typeof window === "undefined" || !window.location) return false;
  const h = window.location.hostname;
  return h === "127.0.0.1" || h === "localhost" || h === "[::1]" || h === "::1";
}

const MAX_PHONON_PCM_CACHE = 128;
const inMemoryModelBlobUrls = new Map<string, Promise<string>>();

async function resolveCachedModelBlobUrl(url: string): Promise<string> {
  if (
    typeof window === "undefined" ||
    typeof fetch !== "function" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return url;
  }
  const hit = inMemoryModelBlobUrls.get(url);
  if (hit) return hit;
  const p = (async () => {
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`failed to fetch ${url}: HTTP ${resp.status}`);
    }
    const blob = await resp.blob();
    return URL.createObjectURL(blob);
  })().catch((err) => {
    inMemoryModelBlobUrls.delete(url);
    throw err;
  });
  inMemoryModelBlobUrls.set(url, p);
  return p;
}

export class PhononNeuralTts {
  private instance: RawPhononInstance | null = null;
  private loadedKey = "";
  private loadPromise: Promise<RawPhononInstance> | null = null;
  private loadingKey = "";
  private loadGeneration = 0;

  private state: PhononLoadState = "idle";
  private progressPct = 100;
  private device: "webgpu" | "cpu" | null = null;
  private voiceId: string;
  private errorMsg = "";

  // Playback state when driving an external `AudioContext` (such as `Announcer.keepAwake`)
  private playbackAbort: AbortController | null = null;
  private readonly playbackSources = new Set<AudioBufferSourceNode>();
  private readonly playbackTimers = new Set<number>();
  private readonly pcmCache = new Map<string, { pcm: Float32Array; sampleRate: number }>();

  private readonly listeners = new Set<(snap: PhononStatusSnapshot) => void>();

  constructor(defaultVoiceId: string = AI_ASSISTANT_PHONON_VOICE_ID) {
    this.voiceId = ALL_PHONON_VOICES.some((v) => v.id === defaultVoiceId)
      ? defaultVoiceId
      : AI_ASSISTANT_PHONON_VOICE_ID;
  }

  private resolveVoiceOption(voiceOrUri?: string): PhononVoiceOption {
    const target = (voiceOrUri ?? this.voiceId).trim();
    const byUri = ALL_PHONON_VOICES.find((v) => v.uri === target);
    if (byUri) return byUri;
    const byId = ALL_PHONON_VOICES.find((v) => v.id === target);
    if (byId) return byId;
    return ALL_PHONON_VOICES.find((v) => v.id === this.voiceId) ?? AI_ASSISTANT_PHONON_VOICE;
  }

  public get snapshot(): PhononStatusSnapshot {
    return {
      state: this.state,
      progressPct: this.progressPct,
      device: this.device,
      cachedOffline: true,
      voiceId: this.voiceId,
      error: this.errorMsg,
    };
  }

  public subscribe(fn: (snap: PhononStatusSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snap = this.snapshot;
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  public setVoice(voiceOrUri: string): void {
    const opt = this.resolveVoiceOption(voiceOrUri);
    const keyChanged =
      (this.loadedKey !== "" && this.loadedKey !== opt.condition) ||
      (this.loadingKey !== "" && this.loadingKey !== opt.condition);
    if (this.voiceId === opt.id && !keyChanged) return;
    this.voiceId = opt.id;
    if (keyChanged) {
      this.resetWorkerInstance();
    }
    this.emit();
  }

  private resetWorkerInstance(): void {
    this.loadGeneration++;
    if (this.instance) {
      try {
        this.instance.dispose();
      } catch {
        // Ignore dispose errors
      }
      this.instance = null;
    }
    this.loadedKey = "";
    this.loadPromise = null;
    this.loadingKey = "";
    this.state = "idle";
    this.device = null;
    this.errorMsg = "";
  }

  public async hasCachedModelOffline(): Promise<boolean> {
    return true;
  }

  /**
   * Preloads the embedded Phonon Worker & 4.5M weights for `voiceOrUri` (or the current voice).
   */
  public async preload(_onlyIfCached = false, voiceOrUri?: string): Promise<boolean> {
    if (voiceOrUri) {
      this.setVoice(voiceOrUri);
    }
    if (testStreamOverride !== undefined) {
      return testStreamOverride !== null;
    }
    const wantKey = this.resolveVoiceOption(voiceOrUri).condition;
    if (this.instance && this.loadedKey === wantKey) return true;
    try {
      await this.ensureLoaded(voiceOrUri);
      return true;
    } catch {
      return false;
    }
  }

  private async ensureLoaded(voiceOrUri?: string): Promise<RawPhononInstance> {
    const chosenVoice = this.resolveVoiceOption(voiceOrUri);
    this.voiceId = chosenVoice.id;
    const wantKey = chosenVoice.condition;

    if (this.instance && this.loadedKey === wantKey) return this.instance;
    if (
      (this.instance && this.loadedKey !== wantKey) ||
      (this.loadPromise && this.loadingKey !== wantKey)
    ) {
      this.resetWorkerInstance();
    }
    if (this.loadPromise && this.loadingKey === wantKey) return this.loadPromise;

    if (typeof window === "undefined" || typeof Worker === "undefined" || typeof WebAssembly === "undefined") {
      throw new Error("Web Workers and WebAssembly are required for local Phonon TTS");
    }

    this.state = "loading";
    this.errorMsg = "";
    this.progressPct = 10;
    this.emit();

    const gen = ++this.loadGeneration;
    const p = this.loadInternal(chosenVoice);
    this.loadPromise = p;
    this.loadingKey = wantKey;
    try {
      const inst = await p;
      if (gen !== this.loadGeneration || this.loadingKey !== wantKey) {
        inst.dispose();
        return await this.ensureLoaded(this.voiceId);
      }
      this.instance = inst;
      this.loadedKey = wantKey;
      this.device = inst.device;
      this.state = "ready";
      this.progressPct = 100;
      this.emit();
      return inst;
    } catch (err) {
      if (gen === this.loadGeneration && this.loadingKey === wantKey) {
        this.loadPromise = null;
        this.loadingKey = "";
        this.state = "error";
        this.errorMsg = err instanceof Error ? err.message : String(err);
        this.emit();
      }
      throw err;
    }
  }

  private async loadInternal(chosenVoice: PhononVoiceOption): Promise<RawPhononInstance> {
    const indexUrl = resolveEmbeddedUrl("./vendor/phonon-tts/index.js");
    const workerUrl = resolveEmbeddedUrl("./vendor/phonon-tts/worker.js");
    const simdWasmUrl = resolveEmbeddedUrl("./vendor/phonon-tts/wasm/phonon_tts_simd_bg.wasm");
    const rawWeightsUrl = resolveEmbeddedUrl("./models/phonon-4.5m/model.q8.gguf");
    const rawTokenizerUrl = resolveEmbeddedUrl("./models/phonon-4.5m/tokenizer.json");
    const rawConfigUrl = resolveEmbeddedUrl("./models/phonon-4.5m/config.json");

    const useRamBlobCache = typeof caches === "undefined" || isLoopbackHost();
    const [modelWeightsUrl, modelTokenizerUrl, modelConfigUrl] = useRamBlobCache
      ? await Promise.all([
          resolveCachedModelBlobUrl(rawWeightsUrl),
          resolveCachedModelBlobUrl(rawTokenizerUrl),
          resolveCachedModelBlobUrl(rawConfigUrl),
        ])
      : [rawWeightsUrl, rawTokenizerUrl, rawConfigUrl];

    const mod = await runtimeImport<RawPhononModule>(indexUrl);
    if (!mod?.PhononTTS?.load) {
      throw new Error("Invalid embedded phonon-tts module export");
    }

    const expectedWeightsBytes = 11_505_152;
    const fileLoaded = new Map<string, { loaded: number; total: number }>();

    return await mod.PhononTTS.load({
      lang: "en",
      quant: "q8",
      device: "auto",
      threads: 1,
      cache: !isLoopbackHost(),
      conditions: { voice_name: chosenVoice.condition },
      workerUrl,
      wasmUrl: simdWasmUrl,
      simdWasmUrl,
      model: {
        weights: { q8: modelWeightsUrl },
        tokenizer: modelTokenizerUrl,
        config: modelConfigUrl,
      },
      onProgress: (prog) => {
        const estTotal =
          prog.total && prog.total > 0
            ? prog.total
            : prog.file === "weights"
              ? expectedWeightsBytes
              : Math.max(prog.loaded, 1);
        fileLoaded.set(prog.file, { loaded: prog.loaded, total: estTotal });
        let sumLoaded = 0;
        let sumTotal = 0;
        for (const item of fileLoaded.values()) {
          sumLoaded += item.loaded;
          sumTotal += item.total;
        }
        if (!fileLoaded.has("weights")) {
          sumTotal += expectedWeightsBytes;
        }
        const pct = sumTotal > 0 ? Math.max(1, Math.min(99, Math.round((sumLoaded / sumTotal) * 100))) : 1;
        if (pct !== this.progressPct) {
          this.progressPct = pct;
          this.emit();
        }
      },
    });
  }

  /**
   * Streams `80 ms` mono `Float32Array` frames (`24,000 Hz`) generated locally on-device.
   */
  public async stream(
    text: string,
    options?: { voice?: string; signal?: AbortSignal }
  ): Promise<PhononSpeechStream> {
    const clean = prepareTextForPhonon(text);
    if (!clean) {
      return {
        sampleRate: 24000,
        cancel: () => undefined,
        async *[Symbol.asyncIterator]() {
          // Empty text yields zero audio frames
        },
      };
    }

    if (testStreamOverride !== undefined) {
      if (testStreamOverride === null) {
        throw new Error("Phonon TTS disabled in test override");
      }
      const chosen = this.resolveVoiceOption(options?.voice);
      return await testStreamOverride(clean, {
        voice: chosen.id,
        signal: options?.signal,
      });
    }

    const inst = await this.ensureLoaded(options?.voice);
    if (options?.signal?.aborted) {
      return {
        sampleRate: inst.sampleRate || 24000,
        cancel: () => undefined,
        async *[Symbol.asyncIterator]() {
          // Already aborted
        },
      };
    }

    return inst.stream(clean, {
      temperature: 0.3,
      signal: options?.signal,
    });
  }

  /**
   * Stops any active `speakOnContext` playback immediately without tearing down the loaded Worker.
   */
  public stopPlayback(): void {
    if (this.playbackAbort) {
      this.playbackAbort.abort();
      this.playbackAbort = null;
    }
    for (const t of this.playbackTimers) {
      clearTimeout(t);
    }
    this.playbackTimers.clear();
    for (const src of this.playbackSources) {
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
    this.playbackSources.clear();
  }

  private rememberCachedPcm(key: string, pcm: Float32Array, sampleRate: number): void {
    if (pcm.length === 0 || pcm.length > sampleRate * 18) return;
    if (this.pcmCache.has(key)) {
      this.pcmCache.delete(key);
    } else if (this.pcmCache.size >= MAX_PHONON_PCM_CACHE) {
      const oldest = this.pcmCache.keys().next().value;
      if (oldest !== undefined) {
        this.pcmCache.delete(oldest);
      }
    }
    this.pcmCache.set(key, { pcm, sampleRate });
  }

  /**
   * Synthesizes and plays a Race Announcer callout on `ctx` (`Announcer.keepAwake`, or native
   * Android `playPcm16Base64` AudioTrack when present) with speed (`rate`), volume (`volume`),
   * stale-callout expiry (`queuedAt` / `maxAgeMs`), and LRU RAM caching for repeat callouts.
   */
  public async speakOnContext(
    text: string,
    voiceUri: string,
    rate: number,
    volume: number,
    ctx: AudioContext,
    queuedAt?: number,
    maxAgeMs = 8000
  ): Promise<void> {
    const clean = prepareTextForPhonon(text);
    if (!clean) return;
    if (queuedAt !== undefined && Date.now() - queuedAt > maxAgeMs) {
      return;
    }

    this.stopPlayback();
    const abortCtrl = new AbortController();
    this.playbackAbort = abortCtrl;
    const signal = abortCtrl.signal;

    const chosen = this.resolveVoiceOption(voiceUri);
    const clampedRate = Math.max(0.75, Math.min(1.75, Number.isFinite(rate) && rate > 0 ? rate : 1.0));
    const clampedVol = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1.0));
    const cacheKey = `${chosen.id}|${clean}`;

    try {
      const bridge = getAndroidBridge();
      const hasNativePcm = typeof bridge?.playPcm16Base64 === "function";

      const cached = this.pcmCache.get(cacheKey);
      if (cached && !signal.aborted) {
        await this.playFullPcmOnContext(
          cached.pcm,
          cached.sampleRate,
          clampedRate,
          clampedVol,
          ctx,
          hasNativePcm,
          signal
        );
        return;
      }

      const stream = await this.stream(clean, { voice: chosen.uri, signal });
      if (signal.aborted) {
        stream.cancel();
        return;
      }
      if (queuedAt !== undefined && Date.now() - queuedAt > maxAgeMs) {
        stream.cancel();
        return;
      }

      const sr = Math.max(8000, stream.sampleRate || 24000);

      if (hasNativePcm || typeof ctx.createBuffer !== "function") {
        const chunks: Float32Array[] = [];
        for await (const pcm of stream) {
          if (signal.aborted) {
            stream.cancel();
            return;
          }
          if (pcm && pcm.length > 0) chunks.push(pcm);
        }
        if (chunks.length === 0 || signal.aborted) return;
        const full = concatPcm(chunks);
        this.rememberCachedPcm(cacheKey, full, sr);
        await this.playFullPcmOnContext(full, sr, clampedRate, clampedVol, ctx, hasNativePcm, signal);
        return;
      }

      // Low-latency frame-by-frame WebAudio streaming onto `Announcer.keepAwake`
      const isTestMock = testStreamOverride !== undefined;
      let nextTime = (ctx.currentTime || 0) + (isTestMock ? 0.01 : 0.045);
      const gainNode = ctx.createGain();
      gainNode.gain.value = clampedVol;
      gainNode.connect(ctx.destination);

      const collected: Float32Array[] = [];
      let drainWake: (() => void) | null = null;

      for await (const pcm of stream) {
        if (signal.aborted) {
          stream.cancel();
          return;
        }
        if (!pcm || pcm.length === 0) continue;
        collected.push(pcm.slice());

        const audioBuf = ctx.createBuffer(1, pcm.length, sr);
        audioBuf.getChannelData(0).set(pcm);

        const src = ctx.createBufferSource();
        src.buffer = audioBuf;
        if (src.playbackRate) {
          src.playbackRate.value = clampedRate;
        }
        src.connect(gainNode);
        this.playbackSources.add(src);

        const now = ctx.currentTime || 0;
        const startAt = Math.max(now + 0.008, nextTime);
        const dur = (audioBuf.duration > 0 ? audioBuf.duration : pcm.length / sr) / clampedRate;
        const endAt = startAt + dur;
        nextTime = endAt;

        const safetyMs = isTestMock
          ? 15
          : Math.max(180, Math.ceil((endAt - now) * 1000) + 220);
        let settled = false;
        let timer = 0;
        const doneSrc = () => {
          if (settled) return;
          settled = true;
          if (timer) {
            clearTimeout(timer);
            this.playbackTimers.delete(timer);
          }
          src.onended = null;
          this.playbackSources.delete(src);
          try {
            src.disconnect();
          } catch {
            // Ignore
          }
          if (this.playbackSources.size === 0 && drainWake) {
            const w = drainWake;
            drainWake = null;
            w();
          }
        };
        src.onended = doneSrc;
        timer = window.setTimeout(doneSrc, safetyMs);
        this.playbackTimers.add(timer);
        src.start(startAt);
      }

      if (collected.length > 0 && !signal.aborted) {
        this.rememberCachedPcm(cacheKey, concatPcm(collected), sr);
      }

      if (this.playbackSources.size > 0 && !signal.aborted) {
        await new Promise<void>((resolve) => {
          let finished = false;
          const finish = () => {
            if (finished) return;
            finished = true;
            signal.removeEventListener("abort", finish);
            drainWake = null;
            resolve();
          };
          drainWake = finish;
          signal.addEventListener("abort", finish, { once: true });
          if (this.playbackSources.size === 0) finish();
        });
      }
      try {
        gainNode.disconnect();
      } catch {
        // Ignore
      }
    } finally {
      if (this.playbackAbort === abortCtrl) {
        this.playbackAbort = null;
      }
    }
  }

  private async playFullPcmOnContext(
    pcm: Float32Array,
    sampleRate: number,
    clampedRate: number,
    clampedVol: number,
    ctx: AudioContext,
    hasNativePcm: boolean,
    signal: AbortSignal
  ): Promise<void> {
    if (signal.aborted || pcm.length === 0) return;

    const bridge = getAndroidBridge();
    if (hasNativePcm && typeof bridge?.playPcm16Base64 === "function") {
      const scaled = resampleLinear(pcm, clampedRate);
      const b64 = encodeFloat32ToPcm16Base64(scaled);
      bridge.playPcm16Base64(b64, sampleRate, clampedVol);
      const durMs = Math.max(40, Math.round((scaled.length / sampleRate) * 1000));
      await new Promise<void>((resolve) => {
        let settled = false;
        let timer = 0;
        const finish = () => {
          if (settled) return;
          settled = true;
          if (timer) {
            clearTimeout(timer);
            this.playbackTimers.delete(timer);
          }
          signal.removeEventListener("abort", finish);
          resolve();
        };
        signal.addEventListener("abort", finish, { once: true });
        timer = window.setTimeout(finish, durMs);
        this.playbackTimers.add(timer);
      });
      return;
    }

    let audioBuf: AudioBuffer | null = null;
    if (typeof ctx.createBuffer === "function") {
      audioBuf = ctx.createBuffer(1, pcm.length, sampleRate);
      audioBuf.getChannelData(0).set(pcm);
    } else if (typeof ctx.decodeAudioData === "function") {
      audioBuf = await ctx.decodeAudioData(encodeMonoPcm16Wav([pcm], sampleRate));
    }
    if (!audioBuf || signal.aborted) return;

    const gainNode = ctx.createGain();
    gainNode.gain.value = clampedVol;
    gainNode.connect(ctx.destination);

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    if (src.playbackRate) {
      src.playbackRate.value = clampedRate;
    }
    src.connect(gainNode);
    this.playbackSources.add(src);

    const durSec = (audioBuf.duration > 0 ? audioBuf.duration : pcm.length / sampleRate) / clampedRate;
    const safetyMs = Math.max(180, Math.ceil(durSec * 1000) + 220);

    await new Promise<void>((resolve) => {
      let settled = false;
      let timer = 0;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer) {
          clearTimeout(timer);
          this.playbackTimers.delete(timer);
        }
        signal.removeEventListener("abort", finish);
        src.onended = null;
        this.playbackSources.delete(src);
        try {
          src.disconnect();
          gainNode.disconnect();
        } catch {
          // Ignore
        }
        resolve();
      };
      src.onended = finish;
      signal.addEventListener("abort", finish, { once: true });
      timer = window.setTimeout(finish, safetyMs);
      this.playbackTimers.add(timer);
      src.start();
    });
  }

  public dispose(): void {
    this.stopPlayback();
    this.resetWorkerInstance();
    this.emit();
  }
}

/** Dedicated AI Assistant Phonon worker instance permanently pinned to `Harper`. */
export const sharedPhononTts = new PhononNeuralTts(AI_ASSISTANT_PHONON_VOICE_ID);
