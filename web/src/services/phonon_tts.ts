/**
 * Local on-device conversational Text-to-Speech powered by Gradium Phonon (`phonon-tts@0.9.0`,
 * MIT / Apache-2.0) running `gradium/phonon-31m-en` (`q8` GGUF, Apache-2.0) and `gradium/phonon-voices`
 * (Apache-2.0) inside an off-main-thread Web Worker via WebGPU or WebAssembly SIMD.
 *
 * Model weights, tokenizer, config, voice embeddings, and WASM binaries are cached persistently in
 * the browser's Cache API (`phonon-tts-v1`) so subsequent sessions run 100% offline with zero
 * cloud TTS dependencies.
 */

export const PHONON_CACHE_NAME = "phonon-tts-v1";
const PHONON_CDN_BASE = "https://cdn.jsdelivr.net/npm/phonon-tts@0.9.0";
const PHONON_MODEL_BASE =
  "https://huggingface.co/gradium/phonon-31m-en/resolve/92741c5b07d085ff840e26fea8ce43110b87852f";
const PHONON_VOICES_BASE =
  "https://huggingface.co/gradium/phonon-voices/resolve/48cc4f312168a83651a71485b58640f09ad4bc36";

const PHONON_VOICE_STORAGE_KEY = "slaprf.ai.phonon_voice.v1";

export interface PhononVoiceOption {
  id: string;
  label: string;
  accent: string;
  url: string;
}

export const PHONON_VOICES: readonly PhononVoiceOption[] = [
  {
    id: "Harper",
    label: "Harper (US · Female)",
    accent: "en-US",
    url: `${PHONON_VOICES_BASE}/voices/4SZHfMpw-p46Ywgs.safetensors`,
  },
  {
    id: "Preston",
    label: "Preston (US · Male)",
    accent: "en-US",
    url: `${PHONON_VOICES_BASE}/voices/qIxlZ7Ei8KvWlyQH.safetensors`,
  },
  {
    id: "Juniper",
    label: "Juniper (US · Female)",
    accent: "en-US",
    url: `${PHONON_VOICES_BASE}/voices/NIWIOv5vTi5eRMj8.safetensors`,
  },
  {
    id: "Miles",
    label: "Miles (US · Male)",
    accent: "en-US",
    url: `${PHONON_VOICES_BASE}/voices/d9XCyhjo4JhkHF1d.safetensors`,
  },
  {
    id: "Zoey",
    label: "Zoey (US · Female)",
    accent: "en-US",
    url: `${PHONON_VOICES_BASE}/voices/NbpkqMVS3CJeq2j8.safetensors`,
  },
  {
    id: "Maeve",
    label: "Maeve (UK · Female)",
    accent: "en-GB",
    url: `${PHONON_VOICES_BASE}/voices/6PWnV0Nq4wu7RVBT.safetensors`,
  },
  {
    id: "Toby",
    label: "Toby (UK · Male)",
    accent: "en-GB",
    url: `${PHONON_VOICES_BASE}/voices/dME3IWyZBvmh1n1q.safetensors`,
  },
] as const;

export const DEFAULT_PHONON_VOICE_ID = "Harper";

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
  readonly voices: string[];
  addVoice(name: string, source: string | URL | ArrayBuffer | Uint8Array | Blob): Promise<void>;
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
      voices?: string[];
      workerUrl?: string | URL;
      wasmUrl?: string | URL;
      simdWasmUrl?: string | URL;
      onProgress?: (p: RawPhononLoadProgress) => void;
      model: {
        weights: { q8: string };
        tokenizer: string;
        config: string;
        voices: Record<string, string>;
        defaultVoice: string;
      };
    }): Promise<RawPhononInstance>;
  };
}

// Runtime dynamic `import(url)` preserved past esbuild bundling (matches `piper_tts.ts`).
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

export function readStoredPhononVoiceId(): string {
  if (typeof window === "undefined") return DEFAULT_PHONON_VOICE_ID;
  try {
    const raw = (window.localStorage.getItem(PHONON_VOICE_STORAGE_KEY) ?? "").trim();
    if (PHONON_VOICES.some((v) => v.id === raw)) {
      return raw;
    }
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_PHONON_VOICE_ID;
}

export function writeStoredPhononVoiceId(voiceId: string): string {
  const valid = PHONON_VOICES.find((v) => v.id === voiceId)?.id ?? DEFAULT_PHONON_VOICE_ID;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(PHONON_VOICE_STORAGE_KEY, valid);
    } catch {
      // Ignore storage write errors
    }
  }
  return valid;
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

async function openPhononCache(): Promise<Cache | null> {
  if (typeof caches === "undefined") return null;
  try {
    return await caches.open(PHONON_CACHE_NAME);
  } catch {
    return null;
  }
}

async function fetchCachedBlobUrl(url: string, mimeType: string): Promise<string> {
  const cache = await openPhononCache();
  if (cache) {
    const hit = await cache.match(url).catch(() => undefined);
    if (hit) {
      const bytes = await hit.arrayBuffer();
      return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    }
  }
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch Phonon asset ${url}: HTTP ${res.status}`);
  }
  if (cache) {
    await cache.put(url, res.clone()).catch(() => undefined);
  }
  const bytes = await res.arrayBuffer();
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

export class PhononNeuralTts {
  private instance: RawPhononInstance | null = null;
  private loadPromise: Promise<RawPhononInstance> | null = null;
  private workerBlobUrl = "";
  private wasmBlobUrls: string[] = [];

  private state: PhononLoadState = "idle";
  private progressPct = 0;
  private device: "webgpu" | "cpu" | null = null;
  private cachedOffline = false;
  private voiceId = readStoredPhononVoiceId();
  private errorMsg = "";

  private readonly listeners = new Set<(snap: PhononStatusSnapshot) => void>();

  constructor() {
    void this.probeOfflineCacheStatus();
  }

  public get snapshot(): PhononStatusSnapshot {
    return {
      state: this.state,
      progressPct: this.progressPct,
      device: this.device,
      cachedOffline: this.cachedOffline,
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

  public setVoiceId(nextVoiceId: string): void {
    const resolved = writeStoredPhononVoiceId(nextVoiceId);
    if (this.voiceId === resolved) return;
    this.voiceId = resolved;
    this.emit();
  }

  public async hasCachedModelOffline(): Promise<boolean> {
    const cache = await openPhononCache();
    if (!cache) return false;
    try {
      const [weightsHit, tokHit, cfgHit] = await Promise.all([
        cache.match(`${PHONON_MODEL_BASE}/model.q8.gguf`),
        cache.match(`${PHONON_MODEL_BASE}/tokenizer.json`),
        cache.match(`${PHONON_MODEL_BASE}/config.json`),
      ]);
      const ok = Boolean(weightsHit && tokHit && cfgHit);
      if (ok !== this.cachedOffline) {
        this.cachedOffline = ok;
        this.emit();
      }
      return ok;
    } catch {
      return false;
    }
  }

  private async probeOfflineCacheStatus(): Promise<void> {
    await this.hasCachedModelOffline();
  }

  /**
   * Preloads the Phonon runtime & weights in the background. When `onlyIfCached` is true, avoids
   * starting a ~64.5 MB initial model download until speech output is actively needed or requested.
   */
  public async preload(onlyIfCached = false): Promise<boolean> {
    if (testStreamOverride !== undefined) {
      return testStreamOverride !== null;
    }
    if (this.instance) return true;
    if (onlyIfCached) {
      const cached = await this.hasCachedModelOffline();
      if (!cached) return false;
    }
    try {
      await this.ensureLoaded();
      return true;
    } catch {
      return false;
    }
  }

  private async ensureLoaded(): Promise<RawPhononInstance> {
    if (this.instance) return this.instance;
    if (this.loadPromise) return this.loadPromise;

    if (typeof window === "undefined" || typeof Worker === "undefined" || typeof WebAssembly === "undefined") {
      throw new Error("Web Workers and WebAssembly are required for local Phonon TTS");
    }

    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (isOffline) {
      const cached = await this.hasCachedModelOffline();
      if (!cached) {
        throw new Error("Phonon voice model is not cached for offline use yet");
      }
    }

    this.state = "loading";
    this.errorMsg = "";
    this.progressPct = this.cachedOffline ? 100 : 1;
    this.emit();

    const p = this.loadInternal();
    this.loadPromise = p;
    try {
      const inst = await p;
      this.instance = inst;
      this.device = inst.device;
      this.state = "ready";
      this.progressPct = 100;
      this.cachedOffline = true;
      this.emit();
      return inst;
    } catch (err) {
      this.loadPromise = null;
      this.cleanupBlobUrls();
      this.state = "error";
      this.errorMsg = err instanceof Error ? err.message : String(err);
      this.emit();
      throw err;
    }
  }

  private cleanupBlobUrls(): void {
    if (this.workerBlobUrl) {
      try {
        URL.revokeObjectURL(this.workerBlobUrl);
      } catch {
        // Ignore
      }
      this.workerBlobUrl = "";
    }
    for (const u of this.wasmBlobUrls) {
      try {
        URL.revokeObjectURL(u);
      } catch {
        // Ignore
      }
    }
    this.wasmBlobUrls = [];
  }

  private async loadInternal(): Promise<RawPhononInstance> {
    const mod = await runtimeImport<RawPhononModule>(`${PHONON_CDN_BASE}/index.js`);
    if (!mod?.PhononTTS?.load) {
      throw new Error("Invalid phonon-tts module export");
    }

    // Cross-origin ES module workers cannot be instantiated directly from a CDN URL (`SecurityError`),
    // so launch a tiny same-origin module Blob trampoline that imports the CDN worker while keeping
    // `import.meta.url` inside `worker.js` anchored to `PHONON_CDN_BASE`.
    const workerBlob = new Blob([`import "${PHONON_CDN_BASE}/worker.js";\n`], {
      type: "text/javascript",
    });
    this.workerBlobUrl = URL.createObjectURL(workerBlob);

    // Cache both Relaxed-SIMD and standard SIMD128 WASM binaries in `phonon-tts-v1` so CPU/WebGPU
    // preparer startup continues working offline across Chrome, Edge, Safari, Android, and iOS.
    let wasmUrl: string = `${PHONON_CDN_BASE}/wasm/phonon_tts_bg.wasm`;
    let simdWasmUrl: string = `${PHONON_CDN_BASE}/wasm/phonon_tts_simd_bg.wasm`;
    try {
      const [relaxedBlobUrl, simdBlobUrl] = await Promise.all([
        fetchCachedBlobUrl(wasmUrl, "application/wasm"),
        fetchCachedBlobUrl(simdWasmUrl, "application/wasm"),
      ]);
      this.wasmBlobUrls.push(relaxedBlobUrl, simdBlobUrl);
      wasmUrl = relaxedBlobUrl;
      simdWasmUrl = simdBlobUrl;
    } catch {
      // Fall back to direct CDN URLs if Cache/Blob allocation fails
    }

    const voicesMap: Record<string, string> = {};
    for (const v of PHONON_VOICES) {
      voicesMap[v.id] = v.url;
    }
    const activeVoice = PHONON_VOICES.some((v) => v.id === this.voiceId)
      ? this.voiceId
      : DEFAULT_PHONON_VOICE_ID;

    const fileLoaded = new Map<string, { loaded: number; total: number }>();
    const expectedWeightsBytes = 64_500_000;

    return await mod.PhononTTS.load({
      lang: "en",
      quant: "q8",
      device: "auto",
      threads: "auto",
      cache: true,
      voices: [activeVoice],
      workerUrl: this.workerBlobUrl,
      wasmUrl,
      simdWasmUrl,
      model: {
        weights: { q8: `${PHONON_MODEL_BASE}/model.q8.gguf` },
        tokenizer: `${PHONON_MODEL_BASE}/tokenizer.json`,
        config: `${PHONON_MODEL_BASE}/config.json`,
        voices: voicesMap,
        defaultVoice: activeVoice,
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
    const clean = (text || "").trim();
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
      return await testStreamOverride(clean, {
        voice: options?.voice ?? this.voiceId,
        signal: options?.signal,
      });
    }

    const inst = await this.ensureLoaded();
    if (options?.signal?.aborted) {
      return {
        sampleRate: inst.sampleRate || 24000,
        cancel: () => undefined,
        async *[Symbol.asyncIterator]() {
          // Already aborted
        },
      };
    }

    const requestedVoice = options?.voice ?? this.voiceId;
    const voice = PHONON_VOICES.some((v) => v.id === requestedVoice)
      ? requestedVoice
      : DEFAULT_PHONON_VOICE_ID;

    return inst.stream(clean, {
      voice,
      temperature: 0.3,
      signal: options?.signal,
    });
  }

  public dispose(): void {
    if (this.instance) {
      try {
        this.instance.dispose();
      } catch {
        // Ignore worker dispose errors
      }
      this.instance = null;
    }
    this.loadPromise = null;
    this.cleanupBlobUrls();
    this.state = "idle";
    this.emit();
  }
}

export const sharedPhononTts = new PhononNeuralTts();
