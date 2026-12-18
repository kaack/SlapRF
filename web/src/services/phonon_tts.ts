/**
 * Local embedded Text-to-Speech powered by Gradium Phonon (`phonon-tts@0.9.0`, MIT / Apache-2.0,
 * vendored under `/vendor/phonon-tts/`) running the embedded `gradium/phonon-4.5m-en-9voices`
 * `q8` checkpoint (`11.5 MB`, `/models/phonon-4.5m/`) inside a dedicated off-main-thread Web Worker
 * via WebGPU or WebAssembly SIMD128.
 *
 * All runtime JS, WASM, tokenizer, config, and `q8` weights are embedded directly into SlapRF
 * (`//go:embed all:site`), so Portable, Android, iOS, and web builds work 100% offline out of the
 * box with zero CDN or Hugging Face network requests.
 */

const PHONON_VOICE_STORAGE_KEY = "slaprf.ai.phonon_voice.v1";

export interface PhononVoiceOption {
  id: string;
  label: string;
  accent: string;
  /** Built-in `voice_name` conditioner token in `phonon-4.5m-en-9voices`. */
  condition: string;
}

export const PHONON_VOICES: readonly PhononVoiceOption[] = [
  {
    id: "Harper",
    label: "Harper (US · Female)",
    accent: "en-US",
    condition: "4SZHfMpw-p46Ywgs.ba7a5a45@300",
  },
  {
    id: "Sterling",
    label: "Sterling (US · Male)",
    accent: "en-US",
    condition: "6MFfc37kq0sBjBjy.ba7a5a45@300",
  },
  {
    id: "Russell",
    label: "Russell (US · Male)",
    accent: "en-US",
    condition: "_6Aslh2DxfmnRLmP.ba7a5a45@300",
  },
  {
    id: "Marlowe",
    label: "Marlowe (US · Female)",
    accent: "en-US",
    condition: "Bla6SbVMczYnOhfK.ba7a5a45@300",
  },
  {
    id: "Brooklyn",
    label: "Brooklyn (US · Female)",
    accent: "en-US",
    condition: "D6COLz20Hw7uh3UK.ba7a5a45@300",
  },
  {
    id: "Toby",
    label: "Toby (UK · Male)",
    accent: "en-GB",
    condition: "dME3IWyZBvmh1n1q.ba7a5a45@300",
  },
  {
    id: "Reuben",
    label: "Reuben (UK · Male)",
    accent: "en-GB",
    condition: "CF0NgaMwHMMrHZn0.ba7a5a45@300",
  },
  {
    id: "Tilly",
    label: "Tilly (UK · Female)",
    accent: "en-GB",
    condition: "4rdlkbxRv4m3UQTW.ba7a5a45@300",
  },
  {
    id: "Freya",
    label: "Freya (UK · Female)",
    accent: "en-GB",
    condition: "GgfEkEJtxZR7gnpy.ba7a5a45@300",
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

function resolveEmbeddedUrl(relPath: string): string {
  if (typeof window !== "undefined" && window.location) {
    return new URL(relPath, window.location.href).href;
  }
  return relPath;
}

function isLoopbackHost(): boolean {
  if (typeof window === "undefined" || !window.location) return false;
  const h = window.location.hostname;
  return h === "127.0.0.1" || h === "localhost" || h === "[::1]" || h === "::1";
}

export class PhononNeuralTts {
  private instance: RawPhononInstance | null = null;
  private loadedKey = "";
  private loadPromise: Promise<RawPhononInstance> | null = null;
  private loadingKey = "";

  private state: PhononLoadState = "idle";
  private progressPct = 100;
  private device: "webgpu" | "cpu" | null = null;
  private voiceId = readStoredPhononVoiceId();
  private errorMsg = "";

  private readonly listeners = new Set<(snap: PhononStatusSnapshot) => void>();

  private resolveVoiceOption(voiceOverride?: string): PhononVoiceOption {
    const target = voiceOverride ?? this.voiceId;
    return PHONON_VOICES.find((v) => v.id === target) ?? PHONON_VOICES[0];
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

  public setVoiceId(nextVoiceId: string): void {
    const resolved = writeStoredPhononVoiceId(nextVoiceId);
    if (this.voiceId === resolved) return;
    this.voiceId = resolved;
    const nextKey = this.resolveVoiceOption(resolved).condition;
    if (this.loadedKey && this.loadedKey !== nextKey) {
      this.resetWorkerInstance();
    }
    this.emit();
  }

  private resetWorkerInstance(): void {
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
   * Preloads the embedded Phonon Worker & 4.5M weights in the background.
   */
  public async preload(_onlyIfCached = false): Promise<boolean> {
    if (testStreamOverride !== undefined) {
      return testStreamOverride !== null;
    }
    const wantKey = this.resolveVoiceOption().condition;
    if (this.instance && this.loadedKey === wantKey) return true;
    try {
      await this.ensureLoaded();
      return true;
    } catch {
      return false;
    }
  }

  private async ensureLoaded(voiceOverride?: string): Promise<RawPhononInstance> {
    const chosenVoice = this.resolveVoiceOption(voiceOverride);
    const wantKey = chosenVoice.condition;

    if (this.instance && this.loadedKey === wantKey) return this.instance;
    if (this.instance && this.loadedKey !== wantKey) {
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

    const p = this.loadInternal(chosenVoice);
    this.loadPromise = p;
    this.loadingKey = wantKey;
    try {
      const inst = await p;
      if (this.loadingKey !== wantKey) {
        inst.dispose();
        return await this.ensureLoaded(voiceOverride);
      }
      this.instance = inst;
      this.loadedKey = wantKey;
      this.device = inst.device;
      this.state = "ready";
      this.progressPct = 100;
      this.emit();
      return inst;
    } catch (err) {
      if (this.loadingKey === wantKey) {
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
    const modelWeightsUrl = resolveEmbeddedUrl("./models/phonon-4.5m/model.q8.gguf");
    const modelTokenizerUrl = resolveEmbeddedUrl("./models/phonon-4.5m/tokenizer.json");
    const modelConfigUrl = resolveEmbeddedUrl("./models/phonon-4.5m/config.json");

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
      // Skip duplicating 11.5 MB into disk CacheStorage when already served from embedded 127.0.0.1 memory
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

  public dispose(): void {
    this.resetWorkerInstance();
    this.emit();
  }
}

export const sharedPhononTts = new PhononNeuralTts();
