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
import { LicensedVoiceTarget } from "./voice_license";

export type PhononLocale = "en" | "es" | "fr" | "de";

export interface PhononRemoteModelSpec {
  modelId: string;
  locale: "es" | "fr" | "de";
  languageLabel: string;
  upstreamRepo: string;
  upstreamSha: string;
  weightsUrl: string;
  tokenizerUrl: string;
  configUrl: string;
  licenseUrl: string;
  expectedWeightsBytes: number;
}

export interface PhononVoiceOption {
  /** `"phonon:<id>"` (EN) or `"phonon:<locale>:<id>"` (ES/FR/DE), or `"phonon:Harper"` for the AI Assistant. */
  uri: string;
  id: string;
  name: string;
  lang: string;
  /** Target UI locale (`"en"`, `"es"`, `"fr"`, `"de"`). Defaults to `"en"` for built-in 4.5M voices. */
  locale?: PhononLocale;
  /** Built-in `voice_name` conditioner token in `phonon-4.5m-en-9voices` (English embedded model). */
  condition: string;
  /** Remote 40M language model ID (`"phonon-40m-es"`, `"phonon-40m-fr"`, `"phonon-40m-de"`), if downloaded on demand. */
  remoteModelId?: string;
  /** Speaker embedding `.safetensors` URL (Apache-2.0 `gradium/phonon-voices`) for remote 40M models. */
  safetensorsUrl?: string;
}

export const SLAPRF_PHONON_HF_BASE =
  "https://huggingface.co/kaack/slaprf-voices/resolve/main";
export const GRADIUM_PHONON_VOICES_BASE =
  "https://huggingface.co/gradium/phonon-voices/resolve/6eb682034a8b7ddf8b0cc14664975b93f1bcb403/voices";
export const PHONON_CACHE_NAME = "phonon-tts-v1";

export const PHONON_REMOTE_MODELS: Record<"es" | "fr" | "de", PhononRemoteModelSpec> = {
  es: {
    modelId: "phonon-40m-es",
    locale: "es",
    languageLabel: "Spanish",
    upstreamRepo: "gradium/phonon-40m-es",
    upstreamSha: "3ffa68d07e8203f1058afb55cd376baf829b2e44",
    weightsUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-es/model.q8.gguf`,
    tokenizerUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-es/tokenizer.json`,
    configUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-es/config.json`,
    licenseUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-es/phonon-40m-es.license.md`,
    expectedWeightsBytes: 74_555_520,
  },
  fr: {
    modelId: "phonon-40m-fr",
    locale: "fr",
    languageLabel: "French",
    upstreamRepo: "gradium/phonon-40m-fr",
    upstreamSha: "dfb11c3a9bf695b4276d3fa6a79c99030e96813e",
    weightsUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-fr/model.q8.gguf`,
    tokenizerUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-fr/tokenizer.json`,
    configUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-fr/config.json`,
    licenseUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-fr/phonon-40m-fr.license.md`,
    expectedWeightsBytes: 74_555_520,
  },
  de: {
    modelId: "phonon-40m-de",
    locale: "de",
    languageLabel: "German",
    upstreamRepo: "gradium/phonon-40m-de",
    upstreamSha: "4af226d8b0db2edc9d192378e044afa60a0477fb",
    weightsUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-de/model.q8.gguf`,
    tokenizerUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-de/tokenizer.json`,
    configUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-de/config.json`,
    licenseUrl: `${SLAPRF_PHONON_HF_BASE}/phonon-40m-de/phonon-40m-de.license.md`,
    expectedWeightsBytes: 74_555_520,
  },
};

export function buildPhononCcByNcLicenseMarkdown(spec: PhononRemoteModelSpec): string {
  return `---
title: "Phonon 40M (${spec.languageLabel}) · CC BY-NC 4.0"
version: "1.1"
provenance_label: "gradium/${spec.modelId}"
provenance_url: "https://huggingface.co/${spec.upstreamRepo}"
lead: "none"
---

## 1. Attribution (Gradium · CC BY-NC 4.0)
Unmodified ${spec.modelId} weights (~71 MB) by Gradium (https://huggingface.co/${spec.upstreamRepo}, commit ${spec.upstreamSha.slice(0, 12)}), licensed under CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/). Speaker embeddings from gradium/phonon-voices (Apache 2.0).

## 2. Non-Commercial Use Only
Free to download, cache, share, and run for personal practice, hobbyists, and non-commercial club events. Commercial use requires separate authorization from Gradium (https://gradium.ai).

## 3. Responsible Use & Disclaimer
Do not use to impersonate real people or deceive listeners. Provided "as-is" without warranty of any kind.
`;
}

export const AI_ASSISTANT_PHONON_VOICE: PhononVoiceOption = {
  uri: "phonon:Harper",
  id: "Harper",
  name: "Harper (US · Female)",
  lang: "en-US",
  locale: "en",
  condition: "4SZHfMpw-p46Ywgs.ba7a5a45@300",
};

export const AI_ASSISTANT_PHONON_VOICE_ID = AI_ASSISTANT_PHONON_VOICE.id;

/**
 * The 8 built-in English Phonon voices exposed in the Race Announcer (`Harper` is excluded and
 * dedicated exclusively to the AI Assistant).
 */
export const ANNOUNCER_PHONON_VOICES: readonly PhononVoiceOption[] = [
  {
    uri: "phonon:Sterling",
    id: "Sterling",
    name: "Sterling (US · Male)",
    lang: "en-US",
    locale: "en",
    condition: "6MFfc37kq0sBjBjy.ba7a5a45@300",
  },
  {
    uri: "phonon:Russell",
    id: "Russell",
    name: "Russell (US · Male)",
    lang: "en-US",
    locale: "en",
    condition: "_6Aslh2DxfmnRLmP.ba7a5a45@300",
  },
  {
    uri: "phonon:Marlowe",
    id: "Marlowe",
    name: "Marlowe (US · Female)",
    lang: "en-US",
    locale: "en",
    condition: "Bla6SbVMczYnOhfK.ba7a5a45@300",
  },
  {
    uri: "phonon:Brooklyn",
    id: "Brooklyn",
    name: "Brooklyn (US · Female)",
    lang: "en-US",
    locale: "en",
    condition: "D6COLz20Hw7uh3UK.ba7a5a45@300",
  },
  {
    uri: "phonon:Toby",
    id: "Toby",
    name: "Toby (UK · Male)",
    lang: "en-GB",
    locale: "en",
    condition: "dME3IWyZBvmh1n1q.ba7a5a45@300",
  },
  {
    uri: "phonon:Reuben",
    id: "Reuben",
    name: "Reuben (UK · Male)",
    lang: "en-GB",
    locale: "en",
    condition: "CF0NgaMwHMMrHZn0.ba7a5a45@300",
  },
  {
    uri: "phonon:Tilly",
    id: "Tilly",
    name: "Tilly (UK · Female)",
    lang: "en-GB",
    locale: "en",
    condition: "4rdlkbxRv4m3UQTW.ba7a5a45@300",
  },
  {
    uri: "phonon:Freya",
    id: "Freya",
    name: "Freya (UK · Female)",
    lang: "en-GB",
    locale: "en",
    condition: "GgfEkEJtxZR7gnpy.ba7a5a45@300",
  },
] as const;

function makeRemoteVoice(
  locale: "es" | "fr" | "de",
  id: string,
  name: string,
  lang: string,
  voiceHash: string
): PhononVoiceOption {
  const spec = PHONON_REMOTE_MODELS[locale];
  return {
    uri: `phonon:${locale}:${id}`,
    id,
    name,
    lang,
    locale,
    condition: "",
    remoteModelId: spec.modelId,
    safetensorsUrl: `${GRADIUM_PHONON_VOICES_BASE}/${voiceHash}.safetensors`,
  };
}

export const ANNOUNCER_REMOTE_PHONON_VOICES_BY_LOCALE: Record<
  "es" | "fr" | "de",
  readonly PhononVoiceOption[]
> = {
  es: [
    makeRemoteVoice("es", "Lalo", "Lalo (MX · Male)", "es-MX", "F05gqkzX7WhKVpSL"),
    makeRemoteVoice("es", "Aldo", "Aldo (MX · Male)", "es-MX", "ax7dW1XB0eiMfHgO"),
    makeRemoteVoice("es", "Rebeca", "Rebeca (MX · Female)", "es-MX", "Sx8m6WdXBG06zwZT"),
    makeRemoteVoice("es", "Regina", "Regina (MX · Female)", "es-MX", "s58clrg2fe0MO7Y-"),
    makeRemoteVoice("es", "Marcos", "Marcos (ES · Male)", "es-ES", "jvPx8j8zLGQ3utZz"),
    makeRemoteVoice("es", "Borja", "Borja (ES · Male)", "es-ES", "tIjCgP8v3RY8UpgM"),
    makeRemoteVoice("es", "Noa", "Noa (ES · Female)", "es-ES", "b6FvJAiokjdqIti4"),
    makeRemoteVoice("es", "Candela", "Candela (ES · Female)", "es-ES", "c9wqBDmQiBie5q6Y"),
  ],
  fr: [
    makeRemoteVoice("fr", "Augustin", "Augustin (FR · Male)", "fr-FR", "Tek4tJXiX6_yvXq7"),
    makeRemoteVoice("fr", "Arnaud", "Arnaud (FR · Male)", "fr-FR", "aXMVwiUhITMrwPzd"),
    makeRemoteVoice("fr", "Jules", "Jules (FR · Male)", "fr-FR", "YKeBw3OV1RgpdhLh"),
    makeRemoteVoice("fr", "Baptiste", "Baptiste (FR · Male)", "fr-FR", "rqqeErpASHVQXHDd"),
    makeRemoteVoice("fr", "Noemie", "Noémie (FR · Female)", "fr-FR", "FXxJ9mANRq6BCTX5"),
    makeRemoteVoice("fr", "Coralie", "Coralie (FR · Female)", "fr-FR", "ZeSg853xFACESHHI"),
    makeRemoteVoice("fr", "Tiphaine", "Tiphaine (FR · Female)", "fr-FR", "0fvH6XAKvA748v2v"),
    makeRemoteVoice("fr", "Maelys", "Maëlys (FR · Female)", "fr-FR", "s048cR1l2Jmu4k3B"),
  ],
  de: [
    makeRemoteVoice("de", "Anton", "Anton (DE · Male)", "de-DE", "3ZKKapPOvuWFcw9f"),
    makeRemoteVoice("de", "Mirko", "Mirko (DE · Male)", "de-DE", "Xn9xDzqSSr4xGTNg"),
    makeRemoteVoice("de", "Mats", "Mats (DE · Male)", "de-DE", "Kf5m22mROozoMWj3"),
    makeRemoteVoice("de", "Leon", "Leon (DE · Male)", "de-DE", "20zdyYrQPzKlCwkk"),
    makeRemoteVoice("de", "Nele", "Nele (DE · Female)", "de-DE", "2A2fFf8SkDEJ8nzx"),
    makeRemoteVoice("de", "Jette", "Jette (DE · Female)", "de-DE", "4Mn9VfG2wsLLEzi5"),
    makeRemoteVoice("de", "Annika", "Annika (DE · Female)", "de-DE", "p6Uutkyi3j2iNAUu"),
    makeRemoteVoice("de", "Jule", "Jule (DE · Female)", "de-DE", "MxhgvuHuUER7qjmL"),
  ],
};

export const ALL_ANNOUNCER_PHONON_VOICES: readonly PhononVoiceOption[] = [
  ...ANNOUNCER_PHONON_VOICES,
  ...ANNOUNCER_REMOTE_PHONON_VOICES_BY_LOCALE.es,
  ...ANNOUNCER_REMOTE_PHONON_VOICES_BY_LOCALE.fr,
  ...ANNOUNCER_REMOTE_PHONON_VOICES_BY_LOCALE.de,
];

const ALL_PHONON_VOICES: readonly PhononVoiceOption[] = [
  AI_ASSISTANT_PHONON_VOICE,
  ...ALL_ANNOUNCER_PHONON_VOICES,
];

export function getPhononVoicesForLocale(locale: string): readonly PhononVoiceOption[] {
  if (locale === "es" || locale === "fr" || locale === "de") {
    return ANNOUNCER_REMOTE_PHONON_VOICES_BY_LOCALE[locale];
  }
  return ANNOUNCER_PHONON_VOICES;
}

export function isPhononAnnouncerVoiceURI(uri: string): boolean {
  if (!uri || !uri.startsWith("phonon:")) return false;
  return ALL_ANNOUNCER_PHONON_VOICES.some((v) => v.uri === uri);
}

export function isRemotePhononVoiceURI(uri: string): boolean {
  if (!uri || !uri.startsWith("phonon:")) return false;
  const hit = ALL_ANNOUNCER_PHONON_VOICES.find((v) => v.uri === uri);
  return Boolean(hit?.remoteModelId);
}

export function isPhononVoiceForLocale(uri: string, locale: string): boolean {
  if (!uri || !uri.startsWith("phonon:")) return false;
  const hit = ALL_ANNOUNCER_PHONON_VOICES.find((v) => v.uri === uri);
  if (!hit) return false;
  return (hit.locale ?? "en") === locale;
}

export function getPhononAnnouncerVoice(uri: string): PhononVoiceOption {
  return ALL_ANNOUNCER_PHONON_VOICES.find((v) => v.uri === uri) ?? ANNOUNCER_PHONON_VOICES[0];
}

export function getPhononRemoteModelSpec(voiceOrUri: string): PhononRemoteModelSpec | null {
  const hit =
    ALL_ANNOUNCER_PHONON_VOICES.find((v) => v.uri === voiceOrUri) ??
    ALL_ANNOUNCER_PHONON_VOICES.find((v) => v.id === voiceOrUri);
  if (!hit?.remoteModelId || !hit.locale || hit.locale === "en") return null;
  return PHONON_REMOTE_MODELS[hit.locale] ?? null;
}

export function getPhononLicenseTarget(voiceOrUri: string): LicensedVoiceTarget | null {
  const spec = getPhononRemoteModelSpec(voiceOrUri);
  if (!spec) return null;
  return {
    voiceId: spec.modelId,
    name: `Gradium Phonon 40M (${spec.languageLabel})`,
    modelPath: spec.weightsUrl,
    requiresLicense: true,
    licenseUrl: spec.licenseUrl,
    fallbackLicenseMarkdown: buildPhononCcByNcLicenseMarkdown(spec),
  };
}

const EN_HYPHENATED_TENS_RE =
  /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)\b/gi;

export function prepareTextForPhonon(raw: string, locale: PhononLocale = "en"): string {
  let out = (raw || "")
    .trim()
    .replace(/\s*·\s*/g, ", ")
    .replace(/\bSlapRF\b/gi, "Slap R F")
    .replace(/\bIMD6\b/gi, "I M D 6");
  if (locale === "en") {
    out = out
      .replace(EN_HYPHENATED_TENS_RE, "$1 $2")
      .replace(/\b(\d+)\.00\b/g, "$1")
      .replace(/\b(\d+)\.([1-9])0\b/g, "$1.$2");
  }
  return out;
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
      voices?: string[];
      workerUrl?: string | URL;
      wasmUrl?: string | URL;
      simdWasmUrl?: string | URL;
      onProgress?: (p: RawPhononLoadProgress) => void;
      model: {
        weights: { q8: string };
        tokenizer: string;
        config: string;
        voices?: Record<string, string>;
        defaultVoice?: string;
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
  private readonly cachedRemoteModelIds = new Set<string>();

  private readonly listeners = new Set<(snap: PhononStatusSnapshot) => void>();

  constructor(defaultVoiceId: string = AI_ASSISTANT_PHONON_VOICE_ID) {
    this.voiceId = ALL_PHONON_VOICES.some((v) => v.uri === defaultVoiceId || v.id === defaultVoiceId)
      ? defaultVoiceId
      : AI_ASSISTANT_PHONON_VOICE_ID;
    void this.refreshCachedModels();
  }

  private resolveVoiceOption(voiceOrUri?: string): PhononVoiceOption {
    const target = (voiceOrUri ?? this.voiceId).trim();
    const byUri = ALL_PHONON_VOICES.find((v) => v.uri === target);
    if (byUri) return byUri;
    const byId = ALL_PHONON_VOICES.find((v) => v.id === target);
    if (byId) return byId;
    return (
      ALL_PHONON_VOICES.find((v) => v.uri === this.voiceId || v.id === this.voiceId) ??
      AI_ASSISTANT_PHONON_VOICE
    );
  }

  private modelLoadKey(opt: PhononVoiceOption): string {
    return opt.remoteModelId ? `remote:${opt.remoteModelId}` : opt.condition;
  }

  public async refreshCachedModels(): Promise<void> {
    if (typeof caches === "undefined") return;
    try {
      const store = await caches.open(PHONON_CACHE_NAME);
      let changed = false;
      for (const spec of Object.values(PHONON_REMOTE_MODELS)) {
        const hit = await store.match(spec.weightsUrl).catch(() => undefined);
        if (hit && !this.cachedRemoteModelIds.has(spec.modelId)) {
          this.cachedRemoteModelIds.add(spec.modelId);
          changed = true;
        }
      }
      if (changed) {
        this.emit();
      }
    } catch {
      // Cache API unavailable (e.g. non-secure context or restricted storage)
    }
  }

  public isVoiceCached(voiceOrUri?: string): boolean {
    const opt = this.resolveVoiceOption(voiceOrUri);
    if (!opt.remoteModelId) return true;
    const wantKey = this.modelLoadKey(opt);
    return (
      this.cachedRemoteModelIds.has(opt.remoteModelId) ||
      (this.instance !== null && this.loadedKey === wantKey)
    );
  }

  public isVoiceLoaded(voiceOrUri?: string): boolean {
    const opt = this.resolveVoiceOption(voiceOrUri);
    if (testStreamOverride !== undefined) {
      if (testStreamOverride === null) return false;
      return opt.remoteModelId ? this.cachedRemoteModelIds.has(opt.remoteModelId) : true;
    }
    return this.instance !== null && this.loadedKey === this.modelLoadKey(opt);
  }

  public getDownloadProgress(voiceOrUri?: string): number | null {
    const opt = this.resolveVoiceOption(voiceOrUri);
    if (!opt.remoteModelId) return null;
    const wantKey = this.modelLoadKey(opt);
    if (this.state === "loading" && this.loadingKey === wantKey) {
      return this.progressPct;
    }
    return null;
  }

  public get snapshot(): PhononStatusSnapshot {
    return {
      state: this.state,
      progressPct: this.progressPct,
      device: this.device,
      cachedOffline: this.isVoiceCached(),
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
    const wantKey = this.modelLoadKey(opt);
    const keyChanged =
      (this.loadedKey !== "" && this.loadedKey !== wantKey) ||
      (this.loadingKey !== "" && this.loadingKey !== wantKey);
    const nextRef = opt.remoteModelId ? opt.uri : opt.id;
    if (this.voiceId === nextRef && !keyChanged) return;
    this.voiceId = nextRef;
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

  public async hasCachedModelOffline(voiceOrUri?: string): Promise<boolean> {
    const opt = this.resolveVoiceOption(voiceOrUri);
    if (!opt.remoteModelId) return true;
    await this.refreshCachedModels();
    return this.isVoiceCached(opt.uri);
  }

  /**
   * Preloads the Phonon Worker & weights (embedded 4.5M EN or on-demand 40M ES/FR/DE) for `voiceOrUri`.
   */
  public async preload(onlyIfCached = false, voiceOrUri?: string): Promise<boolean> {
    if (voiceOrUri) {
      this.setVoice(voiceOrUri);
    }
    if (testStreamOverride !== undefined) {
      const opt = this.resolveVoiceOption(voiceOrUri);
      if (opt.remoteModelId) {
        this.cachedRemoteModelIds.add(opt.remoteModelId);
        this.emit();
      }
      return testStreamOverride !== null;
    }
    const chosen = this.resolveVoiceOption(voiceOrUri);
    if (onlyIfCached && chosen.remoteModelId && !(await this.hasCachedModelOffline(chosen.uri))) {
      return false;
    }
    const wantKey = this.modelLoadKey(chosen);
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
    this.voiceId = chosenVoice.remoteModelId ? chosenVoice.uri : chosenVoice.id;
    const wantKey = this.modelLoadKey(chosenVoice);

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
    this.progressPct = chosenVoice.remoteModelId ? 1 : 10;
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
      if (chosenVoice.remoteModelId) {
        this.cachedRemoteModelIds.add(chosenVoice.remoteModelId);
      }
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

    const mod = await runtimeImport<RawPhononModule>(indexUrl);
    if (!mod?.PhononTTS?.load) {
      throw new Error("Invalid embedded phonon-tts module export");
    }

    const remoteSpec =
      chosenVoice.remoteModelId && chosenVoice.locale && chosenVoice.locale !== "en"
        ? PHONON_REMOTE_MODELS[chosenVoice.locale]
        : null;

    if (remoteSpec) {
      const localeVoices = ANNOUNCER_REMOTE_PHONON_VOICES_BY_LOCALE[remoteSpec.locale];
      const voicesMap: Record<string, string> = {};
      for (const v of localeVoices) {
        if (v.safetensorsUrl) {
          voicesMap[v.id] = v.safetensorsUrl;
        }
      }
      const expectedWeightsBytes = remoteSpec.expectedWeightsBytes;
      const fileLoaded = new Map<string, { loaded: number; total: number }>();

      return await mod.PhononTTS.load({
        lang: remoteSpec.locale,
        quant: "q8",
        device: "auto",
        threads: 1,
        // Always persist on-demand 40M models in Cache API (`phonon-tts-v1`), including on
        // SlapRF Portable (`127.0.0.1:8090`), so field laptops/tablets work 100% offline.
        cache: true,
        voices: [chosenVoice.id],
        workerUrl,
        wasmUrl: simdWasmUrl,
        simdWasmUrl,
        model: {
          weights: { q8: remoteSpec.weightsUrl },
          tokenizer: remoteSpec.tokenizerUrl,
          config: remoteSpec.configUrl,
          voices: voicesMap,
          defaultVoice: chosenVoice.id,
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
          const pct =
            sumTotal > 0 ? Math.max(1, Math.min(99, Math.round((sumLoaded / sumTotal) * 100))) : 1;
          if (pct !== this.progressPct) {
            this.progressPct = pct;
            this.emit();
          }
        },
      });
    }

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
    const chosen = this.resolveVoiceOption(options?.voice);
    const clean = prepareTextForPhonon(text, chosen.locale ?? "en");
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
      if (chosen.remoteModelId) {
        this.cachedRemoteModelIds.add(chosen.remoteModelId);
      }
      return await testStreamOverride(clean, {
        voice: chosen.remoteModelId ? chosen.uri : chosen.id,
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
      ...(chosen.remoteModelId ? { voice: chosen.id } : {}),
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
    const chosen = this.resolveVoiceOption(voiceUri);
    const clean = prepareTextForPhonon(text, chosen.locale ?? "en");
    if (!clean) return;
    if (queuedAt !== undefined && Date.now() - queuedAt > maxAgeMs) {
      return;
    }

    this.stopPlayback();
    const abortCtrl = new AbortController();
    this.playbackAbort = abortCtrl;
    const signal = abortCtrl.signal;

    const clampedRate = Math.max(0.75, Math.min(1.75, Number.isFinite(rate) && rate > 0 ? rate : 1.0));
    const clampedVol = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 1.0));
    const cacheKey = `${chosen.uri}|${clean}`;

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
