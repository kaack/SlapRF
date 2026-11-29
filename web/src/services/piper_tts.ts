export interface PiperVoiceDescriptor {
  uri: string;
  voiceId: string;
  name: string;
  lang: string;
  modelPath: string;
  /** Optional local path tried first (e.g. `./voices/...` on devserver & slaprf.app) before falling back to `modelPath`. */
  localModelPath?: string;
}

export const SLAPRF_HF_VOICES_BASE =
  "https://huggingface.co/kaack/slaprf-voices/resolve/main";

export const FOLA_PIPER_VOICE_URI = "piper:en_US-slaprf_fola-medium";
export const ORUS_PIPER_VOICE_URI = "piper:en_US-slaprf_orus-medium";
export const DEFAULT_PIPER_VOICE_URI = ORUS_PIPER_VOICE_URI;

export const PIPER_VOICES: PiperVoiceDescriptor[] = [
  {
    uri: ORUS_PIPER_VOICE_URI,
    voiceId: "en_US-slaprf_orus-medium",
    name: "Piper Neural · Orus Studio (Offline)",
    lang: "en-US",
    localModelPath: "./voices/en_US-slaprf_orus-medium.onnx",
    modelPath: `${SLAPRF_HF_VOICES_BASE}/en_US-slaprf_orus-medium.onnx`,
  },
  {
    uri: FOLA_PIPER_VOICE_URI,
    voiceId: "en_US-slaprf_fola-medium",
    name: "Piper Neural · Fola Studio (Offline)",
    lang: "en-US",
    localModelPath: "./voices/en_US-slaprf_fola-medium.onnx",
    modelPath: `${SLAPRF_HF_VOICES_BASE}/en_US-slaprf_fola-medium.onnx`,
  },
];

const LEGACY_STOCK_PIPER_URIS = new Set([
  "piper:en_US-lessac-medium",
  "piper:en_US-hfc_female-medium",
  "piper:en_US-hfc_male-medium",
  "piper:en_US-amy-medium",
  "piper:en_US-ryan-medium",
]);

export function isLegacyStockPiperURI(uri: string): boolean {
  return LEGACY_STOCK_PIPER_URIS.has(uri);
}

/**
 * Resolves an evaluation preview voice descriptor from a URL query token (e.g. `?voice=guest1`
 * or `?voice=en_US-slaprf_guest1-medium`) without hardcoding unapproved voices in public lists.
 */
export function resolvePreviewVoiceFromParam(
  rawParam: string | null | undefined
): PiperVoiceDescriptor | null {
  const cleaned = (rawParam ?? "").trim();
  if (!/^[a-z0-9][a-z0-9_-]{1,63}$/i.test(cleaned)) {
    return null;
  }
  const lower = cleaned.toLowerCase();
  const bySlug = PIPER_VOICES.find(
    (v) =>
      v.voiceId.toLowerCase() === lower ||
      v.voiceId.toLowerCase() === `en_us-slaprf_${lower}-medium` ||
      v.voiceId.toLowerCase() === `en_us-${lower}-medium`
  );
  if (bySlug) {
    return bySlug;
  }
  const voiceId = /^en_[a-z]{2}-/i.test(cleaned)
    ? cleaned.replace(/^en_([a-z]{2})-/i, (_, cc: string) => `en_${cc.toUpperCase()}-`)
    : `en_US-slaprf_${lower}-medium`;
  return {
    uri: `piper:${voiceId}`,
    voiceId,
    name: "Evaluation Preview Voice (Offline)",
    lang: "en-US",
    localModelPath: `./voices/${voiceId}.onnx`,
    modelPath: `${SLAPRF_HF_VOICES_BASE}/${voiceId}.onnx`,
  };
}

/**
 * Extracts `?voice=<token>` or `?preview=<token>` from either `location.search` or an SPA
 * hash query string (for example `#/voice-demo?voice=<token>`).
 */
export function readPreviewVoiceQuery(
  search: string = typeof window !== "undefined" ? window.location.search : "",
  hash: string = typeof window !== "undefined" ? window.location.hash : ""
): PiperVoiceDescriptor | null {
  if (search) {
    const sp = new URLSearchParams(search);
    const tok = sp.get("voice") ?? sp.get("preview");
    if (tok) {
      return resolvePreviewVoiceFromParam(tok);
    }
  }
  const qIdx = hash.indexOf("?");
  if (qIdx >= 0) {
    const hp = new URLSearchParams(hash.slice(qIdx + 1));
    const tok = hp.get("voice") ?? hp.get("preview");
    if (tok) {
      return resolvePreviewVoiceFromParam(tok);
    }
  }
  return null;
}

export function isPiperVoiceURI(uri: string): boolean {
  return uri.startsWith("piper:");
}

export function getPiperVoice(uri: string): PiperVoiceDescriptor {
  if (isLegacyStockPiperURI(uri)) {
    return PIPER_VOICES[0];
  }
  const known = PIPER_VOICES.find((v) => v.uri === uri);
  if (known) {
    return known;
  }
  if (uri.startsWith("piper:")) {
    const rawId = uri.slice("piper:".length);
    if (/^en_[a-z]{2}-slaprf_[a-z0-9_-]+$/i.test(rawId)) {
      const dynamic = resolvePreviewVoiceFromParam(rawId);
      if (dynamic) {
        return dynamic;
      }
    }
  }
  return PIPER_VOICES[0];
}

export function resolvePiperVoiceUrls(
  desc: PiperVoiceDescriptor,
  hostname: string = typeof window !== "undefined" ? window.location.hostname : "",
  pathname: string = typeof window !== "undefined" ? window.location.pathname : ""
): {
  configUrls: string[];
  modelUrls: string[];
} {
  const toFullUrl = (p: string): string =>
    /^(?:https?:\/\/|\.\.?\/|\/)/i.test(p) ? p : `${HF_BASE}/${p}`;
  const isLocalApp =
    (hostname === "127.0.0.1" || hostname === "localhost") &&
    !pathname.startsWith("/docs/") &&
    pathname !== "/docs";
  const modelUrls: string[] = [];
  if (desc.localModelPath && isLocalApp) {
    modelUrls.push(toFullUrl(desc.localModelPath));
  }
  const primary = toFullUrl(desc.modelPath);
  if (!modelUrls.includes(primary)) {
    modelUrls.push(primary);
  }
  return {
    configUrls: modelUrls.map((u) => `${u}.json`),
    modelUrls,
  };
}

/** Target snappy clause/callout pause duration (ms at 1.0x rate) between pilot name and lap time. */
export const DEFAULT_CLAUSE_PAUSE_MS = 120;
/** Target sentence-break pause duration (ms at 1.0x rate) between multi-sentence announcements. */
export const DEFAULT_SENTENCE_PAUSE_MS = 260;

export interface PiperClauseSegment {
  text: string;
  pauseAfterMs: number;
}

/**
 * Splits normalized Piper text into individual clauses at `; ` (commas/bullets) and `. ` / `! ` / `? `
 * (sentence breaks) so every voice receives deterministic 120 ms clause pauses and 260 ms sentence
 * pauses regardless of how fast or slow the speaker's duration predictor runs.
 */
export function splitPiperClauses(
  normalizedText: string,
  rate = 1.0
): PiperClauseSegment[] {
  const safeRate = Math.max(0.7, Math.min(1.8, rate || 1.0));
  const clausePauseMs = DEFAULT_CLAUSE_PAUSE_MS / safeRate;
  const sentencePauseMs = DEFAULT_SENTENCE_PAUSE_MS / safeRate;

  const parts = normalizedText.trim().split(/([.!?]+(?=\s+)|;\s+)/);
  const out: PiperClauseSegment[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const seg = (parts[i] ?? "").trim();
    const delim = parts[i + 1] ?? "";
    if (!seg) continue;
    let pauseAfterMs = 0;
    if (delim && i + 2 < parts.length) {
      pauseAfterMs = /[.!?]/.test(delim) ? sentencePauseMs : clausePauseMs;
    }
    const punctuated = /[.!?]$/.test(seg) ? seg : `${seg}.`;
    out.push({ text: punctuated, pauseAfterMs });
  }
  return out;
}

/**
 * Trims outer room-tone silence around a synthesized clause while preserving 25 ms leading and
 * 20 ms trailing margin with a 5 ms fade so soft fricatives (`V`, `F`, `S`, `H`) stay intact.
 */
export function trimPiperClauseEdges(pcm: Float32Array, sampleRate = 22050): Float32Array {
  if (pcm.length < Math.round(sampleRate * 0.08)) {
    return pcm;
  }
  const win = Math.max(1, Math.round(sampleRate * 0.005));
  const halfWin = win >> 1;
  let runningSum = 0;
  for (let k = 0; k < Math.min(pcm.length, halfWin); k++) {
    runningSum += Math.abs(pcm[k]);
  }
  let first = -1;
  let last = -1;
  for (let i = 0; i < pcm.length; i++) {
    const addIdx = i + halfWin;
    if (addIdx < pcm.length) runningSum += Math.abs(pcm[addIdx]);
    const subIdx = i - halfWin - 1;
    if (subIdx >= 0) runningSum -= Math.abs(pcm[subIdx]);
    const count = Math.min(pcm.length - 1, i + halfWin) - Math.max(0, i - halfWin) + 1;
    if (runningSum / count >= 0.0025) {
      if (first === -1) first = i;
      last = i;
    }
  }
  if (first === -1 || last <= first) {
    return pcm;
  }
  const padL = Math.round(sampleRate * 0.025);
  const padR = Math.round(sampleRate * 0.02);
  const start = Math.max(0, first - padL);
  const end = Math.min(pcm.length, last + padR);
  const clip = pcm.slice(start, end);
  const fade = Math.min(Math.max(2, Math.round(sampleRate * 0.005)), clip.length >> 2);
  for (let f = 0; f < fade; f++) {
    const w = f / fade;
    clip[f] *= w;
    clip[clip.length - 1 - f] *= w;
  }
  return clip;
}

/**
 * Normalizes lap-time decimals and clause pauses before passing to espeak-ng so trailing zeros
 * are dropped (`14.00` -> `"14"`, `14.80` -> `"14.8"`), `.0X` fractional times (`14.08`, `19.02`)
 * are spoken smoothly as `"14 point zero 8"`, and callout commas map to `; ` so VITS articulates
 * crisp word-final boundaries before `tightenPiperClausePauses()` caps the silent valley to 120 ms.
 */
export function prepareTextForPiper(raw: string): string {
  return raw
    .trim()
    .replace(/\s*·\s*/g, "; ")
    .replace(/,\s+/g, "; ")
    .replace(/\bSlapRF\b/gi, "Slap R F")
    .replace(/\bIMD6\b/gi, "I M D 6")
    .replace(/\b(\d+)\.00\b/g, "$1")
    .replace(/\b(\d+)\.([1-9])0\b/g, "$1.$2")
    .replace(/\b(\d+)\.0([1-9])\b/g, "$1 point zero $2")
    .replace(
      /\bpoint\s+(?:o+h*|zero)\s*,?\s*(one|two|three|four|five|six|seven|eight|nine|\d)\b/gi,
      "point zero $1"
    );
}

/**
 * Tightens internal silent clause valleys between active speech segments to `maxClausePauseMs`
 * (default 120 ms at 1.0x speed, preserving longer ~260 ms sentence-break pauses when the text
 * contains multiple sentences) with a 4 ms linear crossfade so room tone stays click-free.
 */
export function tightenPiperClausePauses(
  pcm: Float32Array,
  sampleRate = 22050,
  maxClausePauseMs = DEFAULT_CLAUSE_PAUSE_MS,
  hasSentenceBreak = false
): Float32Array {
  if (pcm.length < Math.round(sampleRate * 0.15) || maxClausePauseMs <= 0) {
    return pcm;
  }
  const win = Math.max(1, Math.round(sampleRate * 0.005));
  const env = new Float32Array(pcm.length);
  let runningSum = 0;
  const halfWin = win >> 1;
  for (let k = 0; k < Math.min(pcm.length, halfWin); k++) {
    runningSum += Math.abs(pcm[k]);
  }
  for (let i = 0; i < pcm.length; i++) {
    const addIdx = i + halfWin;
    if (addIdx < pcm.length) runningSum += Math.abs(pcm[addIdx]);
    const subIdx = i - halfWin - 1;
    if (subIdx >= 0) runningSum -= Math.abs(pcm[subIdx]);
    const count = Math.min(pcm.length - 1, i + halfWin) - Math.max(0, i - halfWin) + 1;
    env[i] = runningSum / count;
  }

  let first = -1;
  let last = -1;
  for (let i = 0; i < env.length; i++) {
    if (env[i] >= 0.006) {
      if (first === -1) first = i;
      last = i;
    }
  }
  if (first === -1 || last <= first) {
    return pcm;
  }

  const clauseCapSamples = Math.max(1, Math.round(sampleRate * (maxClausePauseMs / 1000)));
  const sentenceThreshSamples = Math.round(sampleRate * 0.275);
  const sentenceCapSamples = Math.max(
    clauseCapSamples,
    Math.round(sampleRate * (Math.max(maxClausePauseMs * 2.1, 250) / 1000))
  );
  const fade = Math.min(Math.max(2, Math.round(sampleRate * 0.004)), clauseCapSamples >> 2);

  const chunks: Float32Array[] = [pcm.subarray(0, first)];
  let trimmedAny = false;
  let i = first;
  while (i <= last) {
    if (env[i] < 0.004) {
      let j = i;
      while (j <= last && env[j] < 0.004) j++;
      const gapLen = j - i;
      const targetCap =
        hasSentenceBreak && gapLen >= sentenceThreshSamples
          ? sentenceCapSamples
          : clauseCapSamples;
      if (gapLen > targetCap && targetCap > fade * 2) {
        trimmedAny = true;
        const leftLen = targetCap >> 1;
        const rightLen = targetCap - leftLen;
        const merged = new Float32Array(targetCap - fade);
        merged.set(pcm.subarray(i, i + leftLen - fade), 0);
        for (let f = 0; f < fade; f++) {
          const w = f / fade;
          const a = pcm[i + leftLen - fade + f];
          const b = pcm[j - rightLen + f];
          merged[leftLen - fade + f] = a * (1 - w) + b * w;
        }
        merged.set(pcm.subarray(j - rightLen + fade, j), leftLen);
        chunks.push(merged);
      } else {
        chunks.push(pcm.subarray(i, j));
      }
      i = j;
    } else {
      let j = i;
      while (j <= last && env[j] >= 0.004) j++;
      chunks.push(pcm.subarray(i, j));
      i = j;
    }
  }
  chunks.push(pcm.subarray(last + 1));

  if (!trimmedAny) {
    return pcm;
  }
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  const out = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

const HF_BASE = "https://huggingface.co/diffusionstudio/piper-voices/resolve/main";
const PIPER_JS_URL = "https://cdn.jsdelivr.net/npm/@mintplex-labs/piper-tts-web@1.0.5/dist/piper-o91UDS6e.js";
const PIPER_WASM_URL = "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.wasm";
const PIPER_DATA_URL = "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize.data";
const ORT_JS_URL = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/esm/ort.wasm.min.js";
const ORT_WASM_SIMD_URL = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.18.0/dist/ort-wasm-simd.wasm";

interface PiperModelConfig {
  audio: { sample_rate: number };
  espeak: { voice: string };
  inference: {
    noise_scale: number;
    length_scale: number;
    noise_w: number;
  };
  speaker_id_map?: Record<string, number>;
}

interface LoadedVoiceSession {
  voiceId: string;
  config: PiperModelConfig;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  session?: any;
}

const MAX_AUDIO_CACHE_ENTRIES = 120;

// Native browser dynamic import helper so esbuild's IIFE bundler leaves runtime ESM imports intact.
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const runtimeImport = new Function("u", "return import(u)") as <T = unknown>(url: string) => Promise<T>;

/**
 * Self-contained Web Worker script that executes `espeak-ng` phonemization and ONNX Runtime Web
 * VITS neural synthesis completely off the main UI thread so 60 fps animations (such as the
 * Flight Corridor in `#/sim`) never stutter or drop frames on mobile or desktop.
 */
const PIPER_WORKER_SOURCE = `
let createPiperPhonemize = null;
let ort = null;
let piperWasmBlobUrl = "";
let piperDataBlobUrl = "";
const sessions = new Map();
const runtimeImport = new Function("u", "return import(u)");

let queue = Promise.resolve();

self.onmessage = (e) => {
  const msg = e.data;
  queue = queue.then(() => handleMessage(msg)).catch((err) => {
    if (msg && msg.reqId) {
      self.postMessage({
        type: "error",
        reqId: msg.reqId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
};

async function handleMessage(msg) {
  if (msg.type === "init-runtime") {
    if (!ort || !createPiperPhonemize) {
      piperWasmBlobUrl = URL.createObjectURL(msg.piperWasmBlob);
      piperDataBlobUrl = URL.createObjectURL(msg.piperDataBlob);
      const ortWasmBlobUrl = URL.createObjectURL(msg.ortWasmBlob);

      const piperJsUrl = URL.createObjectURL(
        new Blob([await msg.piperJsBlob.arrayBuffer()], { type: "text/javascript" })
      );
      const ortJsUrl = URL.createObjectURL(
        new Blob([await msg.ortJsBlob.arrayBuffer()], { type: "text/javascript" })
      );

      try {
        const piperMod = await runtimeImport(piperJsUrl);
        createPiperPhonemize = piperMod.createPiperPhonemize;

        const ortMod = await runtimeImport(ortJsUrl);
        const ortInstance = ortMod.default || ortMod;
        if (ortInstance.env) {
          ortInstance.env.allowLocalModels = false;
          if (ortInstance.env.wasm) {
            ortInstance.env.wasm.numThreads = 1;
            ortInstance.env.wasm.simd = true;
            ortInstance.env.wasm.wasmPaths = {
              "ort-wasm-simd.wasm": ortWasmBlobUrl,
              "ort-wasm.wasm": ortWasmBlobUrl,
            };
          }
        }
        ort = ortInstance;
      } finally {
        URL.revokeObjectURL(piperJsUrl);
        URL.revokeObjectURL(ortJsUrl);
      }
    }
    self.postMessage({ type: "ok", reqId: msg.reqId });
    return;
  }

  if (msg.type === "load-voice") {
    if (!sessions.has(msg.voiceId)) {
      const modelBytes = await msg.modelBlob.arrayBuffer();
      const session = await ort.InferenceSession.create(modelBytes, {
        executionProviders: ["wasm"],
      });
      sessions.set(msg.voiceId, { config: msg.config, session });
    }
    self.postMessage({ type: "ok", reqId: msg.reqId });
    return;
  }

  if (msg.type === "synthesize") {
    const loaded = sessions.get(msg.voiceId);
    if (!loaded) {
      throw new Error("Voice session not loaded: " + msg.voiceId);
    }
    const inputJson = JSON.stringify([{ text: msg.normalizedText }]);
    const phonemeIds = await new Promise((resolve, reject) => {
      createPiperPhonemize({
        print: (out) => {
          try {
            resolve(JSON.parse(out).phoneme_ids);
          } catch (err) {
            reject(err);
          }
        },
        printErr: (errText) => {
          reject(new Error(errText));
        },
        locateFile: (url) => {
          if (url.endsWith(".wasm")) return piperWasmBlobUrl;
          if (url.endsWith(".data")) return piperDataBlobUrl;
          return url;
        },
      })
        .then((mod) => {
          mod.callMain([
            "-l",
            loaded.config.espeak.voice,
            "--input",
            inputJson,
            "--espeak_data",
            "/espeak-ng-data",
          ]);
        })
        .catch(reject);
    });

    const noiseScale = loaded.config.inference.noise_scale;
    const lengthScale = loaded.config.inference.length_scale / msg.rate;
    const noiseW = Math.min(loaded.config.inference.noise_w, 0.35);

    const feeds = {
      input: new ort.Tensor("int64", phonemeIds, [1, phonemeIds.length]),
      input_lengths: new ort.Tensor("int64", [phonemeIds.length]),
      scales: new ort.Tensor("float32", [noiseScale, lengthScale, noiseW]),
    };
    if (loaded.config.speaker_id_map && Object.keys(loaded.config.speaker_id_map).length > 0) {
      feeds.sid = new ort.Tensor("int64", [0]);
    }

    const results = await loaded.session.run(feeds);
    const rawData = results.output.data;
    const pcm = new Float32Array(rawData.length);
    pcm.set(rawData);
    const sampleRate = (loaded.config.audio && loaded.config.audio.sample_rate) || 22050;

    self.postMessage(
      {
        type: "ok",
        reqId: msg.reqId,
        pcmBuffer: pcm.buffer,
        sampleRate,
      },
      [pcm.buffer]
    );
  }
}
`;

interface WorkerPendingRequest {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resolve: (val: any) => void;
  reject: (err: Error) => void;
}

/**
 * In-browser neural Text-to-Speech engine powered by Piper VITS + ONNX Runtime Web (WASM).
 * Caches both the WASM runtime and `.onnx` voice models in the browser's Origin Private
 * File System (OPFS) and runs WASM phonemization + ONNX inference in a dedicated background
 * Web Worker so the main UI thread never blocks or drops animation frames.
 */
export class PiperNeuralTts {
  private worker: Worker | null = null;
  private workerBroken = false;
  private nextReqId = 1;
  private readonly pendingWorkerReqs = new Map<number, WorkerPendingRequest>();

  // Fallback main-thread state only used if Blob Worker creation is blocked by environment
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private createPiperPhonemize: ((opts: Record<string, unknown>) => Promise<any>) | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private ort: any = null;
  private piperWasmBlobUrl = "";
  private piperDataBlobUrl = "";
  private runtimePromise: Promise<void> | null = null;

  private readonly voiceSessions = new Map<string, Promise<LoadedVoiceSession>>();
  private readonly loadedVoices = new Set<string>();
  private readonly cachedVoices = new Set<string>();
  private readonly downloadProgress = new Map<string, number>();
  private readonly audioCache = new Map<string, AudioBuffer>();
  private readonly memoryBlobs = new Map<string, Blob>();
  private activeSource: AudioBufferSourceNode | null = null;
  private readonly onStatusChange: () => void;

  constructor(onStatusChange: () => void) {
    this.onStatusChange = onStatusChange;
    void this.refreshCachedVoices();
  }

  public isVoiceCached(uri: string): boolean {
    const desc = getPiperVoice(uri);
    return this.cachedVoices.has(desc.voiceId);
  }

  public isVoiceLoaded(uri: string): boolean {
    const desc = getPiperVoice(uri);
    return this.loadedVoices.has(desc.voiceId);
  }

  public getDownloadProgress(uri: string): number | null {
    const desc = getPiperVoice(uri);
    const pct = this.downloadProgress.get(desc.voiceId);
    return pct !== undefined ? pct : null;
  }

  public async refreshCachedVoices(): Promise<void> {
    try {
      const dir = await this.getOpfsDir();
      if (!dir) return;
      let changed = false;
      const preview = readPreviewVoiceQuery();
      const candidates =
        preview && !PIPER_VOICES.some((v) => v.uri === preview.uri)
          ? [preview, ...PIPER_VOICES]
          : PIPER_VOICES;
      for (const v of candidates) {
        const filename = `${v.voiceId}.onnx`;
        try {
          const handle = await dir.getFileHandle(filename);
          const file = await handle.getFile();
          if (file.size > 1_000_000 && !this.cachedVoices.has(v.voiceId)) {
            this.cachedVoices.add(v.voiceId);
            changed = true;
          }
        } catch {
          // Not cached yet
        }
      }
      if (changed) {
        this.onStatusChange();
      }
    } catch {
      // Ignore OPFS inspection errors
    }
  }

  /** Pre-warms and caches the runtime + selected voice model in the background. */
  public async preloadVoice(uri: string): Promise<void> {
    const desc = getPiperVoice(uri);
    await this.ensureVoiceSession(desc);
  }

  /** Stops any currently playing neural utterance immediately. */
  public stop(): void {
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // Ignore if already stopped
      }
      this.activeSource = null;
    }
  }

  /**
   * Synthesizes `text` using the specified Piper voice and plays it through `ctx`.
   * Resolves when playback finishes (or is stopped).
   */
  public async speak(
    text: string,
    uri: string,
    rate: number,
    volume: number,
    ctx: AudioContext,
    queuedAt?: number,
    maxAgeMs = 8000
  ): Promise<void> {
    const desc = getPiperVoice(uri);
    const clampedRate = Math.max(0.7, Math.min(1.8, rate || 1.0));
    const normalizedText = prepareTextForPiper(text);
    const cacheKey = `${desc.voiceId}:${clampedRate.toFixed(2)}:${normalizedText}`;

    let audioBuffer = this.audioCache.get(cacheKey);
    if (!audioBuffer) {
      const { pcm, sampleRate } = await this.synthesizePcm(normalizedText, desc, clampedRate);
      audioBuffer = ctx.createBuffer(1, pcm.length, sampleRate);
      audioBuffer.getChannelData(0).set(pcm);
      this.setCache(cacheKey, audioBuffer);
    }

    if (queuedAt !== undefined && Date.now() - queuedAt > maxAgeMs) {
      return;
    }

    await ctx.resume().catch(() => undefined);
    return new Promise<void>((resolve) => {
      this.stop();
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = audioBuffer!;
      gain.gain.value = Math.max(0, Math.min(1, volume));
      source.connect(gain).connect(ctx.destination);
      this.activeSource = source;
      source.onended = () => {
        if (this.activeSource === source) {
          this.activeSource = null;
        }
        resolve();
      };
      source.start();
    });
  }

  private setCache(key: string, buf: AudioBuffer): void {
    if (this.audioCache.has(key)) {
      this.audioCache.delete(key);
    } else if (this.audioCache.size >= MAX_AUDIO_CACHE_ENTRIES) {
      const oldest = this.audioCache.keys().next().value;
      if (oldest !== undefined) {
        this.audioCache.delete(oldest);
      }
    }
    this.audioCache.set(key, buf);
  }

  private getOrCreateWorker(): Worker | null {
    if (this.workerBroken || typeof Worker === "undefined") {
      return null;
    }
    if (this.worker) {
      return this.worker;
    }
    try {
      const blob = new Blob([PIPER_WORKER_SOURCE], { type: "text/javascript" });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      URL.revokeObjectURL(url);

      worker.onmessage = (e: MessageEvent) => {
        const data = e.data;
        if (!data || typeof data.reqId !== "number") return;
        const pending = this.pendingWorkerReqs.get(data.reqId);
        if (!pending) return;
        this.pendingWorkerReqs.delete(data.reqId);
        if (data.type === "error") {
          pending.reject(new Error(data.error || "Piper worker error"));
        } else {
          pending.resolve(data);
        }
      };

      worker.onerror = (err) => {
        this.workerBroken = true;
        this.worker = null;
        for (const [, p] of this.pendingWorkerReqs) {
          p.reject(new Error(err.message || "Piper worker crashed"));
        }
        this.pendingWorkerReqs.clear();
      };

      this.worker = worker;
      return worker;
    } catch {
      this.workerBroken = true;
      return null;
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private callWorker(payload: Record<string, unknown>): Promise<any> {
    const worker = this.getOrCreateWorker();
    if (!worker) {
      return Promise.reject(new Error("Worker unavailable"));
    }
    const reqId = this.nextReqId++;
    return new Promise((resolve, reject) => {
      this.pendingWorkerReqs.set(reqId, { resolve, reject });
      worker.postMessage({ ...payload, reqId });
    });
  }

  private async synthesizeSingleClausePcm(
    clauseText: string,
    desc: PiperVoiceDescriptor,
    loaded: LoadedVoiceSession,
    rate: number
  ): Promise<{ pcm: Float32Array; sampleRate: number }> {
    if (this.worker && !this.workerBroken) {
      const res = await this.callWorker({
        type: "synthesize",
        voiceId: desc.voiceId,
        normalizedText: clauseText,
        rate,
      });
      const sampleRate = Number(res.sampleRate) || 22050;
      const rawPcm = new Float32Array(res.pcmBuffer as ArrayBuffer);
      return { pcm: rawPcm, sampleRate };
    }

    // Fallback main-thread path if Worker is unavailable
    const createPhonemize = this.createPiperPhonemize!;
    const ort = this.ort!;

    const inputJson = JSON.stringify([{ text: clauseText }]);
    const phonemeIds: number[] = await new Promise((resolve, reject) => {
      createPhonemize({
        print: (out: string) => {
          try {
            resolve(JSON.parse(out).phoneme_ids);
          } catch (err) {
            reject(err);
          }
        },
        printErr: (errText: string) => {
          reject(new Error(errText));
        },
        locateFile: (url: string) => {
          if (url.endsWith(".wasm")) return this.piperWasmBlobUrl;
          if (url.endsWith(".data")) return this.piperDataBlobUrl;
          return url;
        },
      })
        .then((mod) => {
          mod.callMain([
            "-l",
            loaded.config.espeak.voice,
            "--input",
            inputJson,
            "--espeak_data",
            "/espeak-ng-data",
          ]);
        })
        .catch(reject);
    });

    const noiseScale = loaded.config.inference.noise_scale;
    const lengthScale = loaded.config.inference.length_scale / rate;
    const noiseW = Math.min(loaded.config.inference.noise_w, 0.35);

    const feeds: Record<string, unknown> = {
      input: new ort.Tensor("int64", phonemeIds, [1, phonemeIds.length]),
      input_lengths: new ort.Tensor("int64", [phonemeIds.length]),
      scales: new ort.Tensor("float32", [noiseScale, lengthScale, noiseW]),
    };
    if (loaded.config.speaker_id_map && Object.keys(loaded.config.speaker_id_map).length > 0) {
      feeds.sid = new ort.Tensor("int64", [0]);
    }

    const results = await loaded.session.run(feeds);
    const rawData = results.output.data as Float32Array;
    const sampleRate = loaded.config.audio.sample_rate || 22050;
    return { pcm: new Float32Array(rawData), sampleRate };
  }

  private async synthesizePcm(
    normalizedText: string,
    desc: PiperVoiceDescriptor,
    rate: number
  ): Promise<{ pcm: Float32Array; sampleRate: number }> {
    const loaded = await this.ensureVoiceSession(desc);
    const clauses = splitPiperClauses(normalizedText, rate);
    if (clauses.length <= 1) {
      const textToRun = clauses[0]?.text ?? normalizedText;
      const single = await this.synthesizeSingleClausePcm(textToRun, desc, loaded, rate);
      return {
        pcm: tightenPiperClausePauses(
          single.pcm,
          single.sampleRate,
          DEFAULT_CLAUSE_PAUSE_MS / Math.max(0.7, Math.min(1.8, rate || 1.0)),
          false
        ),
        sampleRate: single.sampleRate,
      };
    }

    const chunks: Float32Array[] = [];
    let sampleRate = loaded.config.audio.sample_rate || 22050;
    for (let i = 0; i < clauses.length; i++) {
      const c = clauses[i];
      const res = await this.synthesizeSingleClausePcm(c.text, desc, loaded, rate);
      sampleRate = res.sampleRate;
      chunks.push(trimPiperClauseEdges(res.pcm, sampleRate));
      if (c.pauseAfterMs > 0 && i < clauses.length - 1) {
        // Subtract ~30 ms already preserved in the trailing/leading edge pads so audible pause is exact
        const netMs = Math.max(20, c.pauseAfterMs - 30);
        chunks.push(new Float32Array(Math.round(sampleRate * (netMs / 1000))));
      }
    }
    chunks.push(new Float32Array(Math.round(sampleRate * 0.025)));

    let totalLen = 0;
    for (const ch of chunks) totalLen += ch.length;
    const out = new Float32Array(totalLen);
    let offset = 0;
    for (const ch of chunks) {
      out.set(ch, offset);
      offset += ch.length;
    }
    return { pcm: out, sampleRate };
  }

  private ensureRuntime(): Promise<void> {
    if (!this.runtimePromise) {
      this.runtimePromise = this.initRuntime().catch((err) => {
        this.runtimePromise = null;
        throw err;
      });
    }
    return this.runtimePromise;
  }

  private async initRuntime(): Promise<void> {
    const [piperJsBlob, piperWasmBlob, piperDataBlob, ortJsBlob, ortWasmBlob] = await Promise.all([
      this.getOrFetchBlob("piper-o91UDS6e.mjs", PIPER_JS_URL, "text/javascript"),
      this.getOrFetchBlob("piper_phonemize.wasm", PIPER_WASM_URL, "application/wasm"),
      this.getOrFetchBlob("piper_phonemize.data", PIPER_DATA_URL, "application/octet-stream"),
      this.getOrFetchBlob("ort.wasm.min.mjs", ORT_JS_URL, "text/javascript"),
      this.getOrFetchBlob("ort-wasm-simd.wasm", ORT_WASM_SIMD_URL, "application/wasm"),
    ]);

    const worker = this.getOrCreateWorker();
    if (worker) {
      try {
        await this.callWorker({
          type: "init-runtime",
          piperJsBlob,
          piperWasmBlob,
          piperDataBlob,
          ortJsBlob,
          ortWasmBlob,
        });
        return;
      } catch {
        this.workerBroken = true;
        this.worker = null;
      }
    }

    this.piperWasmBlobUrl = URL.createObjectURL(piperWasmBlob);
    this.piperDataBlobUrl = URL.createObjectURL(piperDataBlob);
    const ortWasmBlobUrl = URL.createObjectURL(ortWasmBlob);

    const piperJsUrl = URL.createObjectURL(
      new Blob([await piperJsBlob.arrayBuffer()], { type: "text/javascript" })
    );
    const ortJsUrl = URL.createObjectURL(
      new Blob([await ortJsBlob.arrayBuffer()], { type: "text/javascript" })
    );

    try {
      const piperMod = await runtimeImport<{
        createPiperPhonemize: (opts: Record<string, unknown>) => Promise<unknown>;
      }>(piperJsUrl);
      this.createPiperPhonemize = piperMod.createPiperPhonemize;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ortMod = await runtimeImport<any>(ortJsUrl);
      const ort = ortMod.default ?? ortMod;
      if (ort.env) {
        ort.env.allowLocalModels = false;
        if (ort.env.wasm) {
          ort.env.wasm.numThreads = 1;
          ort.env.wasm.simd = true;
          ort.env.wasm.wasmPaths = {
            "ort-wasm-simd.wasm": ortWasmBlobUrl,
            "ort-wasm.wasm": ortWasmBlobUrl,
          };
        }
      }
      this.ort = ort;
    } finally {
      URL.revokeObjectURL(piperJsUrl);
      URL.revokeObjectURL(ortJsUrl);
    }
  }

  private ensureVoiceSession(desc: PiperVoiceDescriptor): Promise<LoadedVoiceSession> {
    const existing = this.voiceSessions.get(desc.voiceId);
    if (existing) return existing;

    const promise = this.loadVoiceSession(desc).catch((err) => {
      this.voiceSessions.delete(desc.voiceId);
      this.downloadProgress.delete(desc.voiceId);
      this.onStatusChange();
      throw err;
    });
    this.voiceSessions.set(desc.voiceId, promise);
    return promise;
  }

  private async loadVoiceSession(desc: PiperVoiceDescriptor): Promise<LoadedVoiceSession> {
    if (!this.cachedVoices.has(desc.voiceId)) {
      this.downloadProgress.set(desc.voiceId, 0);
      this.onStatusChange();
    }

    await this.ensureRuntime();

    const { configUrls, modelUrls } = resolvePiperVoiceUrls(desc);

    const configBlob = await this.getOrFetchBlob(
      `${desc.voiceId}.onnx.json`,
      configUrls,
      "application/json"
    );
    const config = JSON.parse(await configBlob.text()) as PiperModelConfig;

    const modelBlob = await this.getOrFetchBlob(
      `${desc.voiceId}.onnx`,
      modelUrls,
      "application/octet-stream",
      (loaded, total) => {
        if (total > 0) {
          const prev = this.downloadProgress.get(desc.voiceId) ?? 0;
          const pct = Math.max(prev, Math.min(99, Math.round((loaded / total) * 100)));
          if (pct !== prev) {
            this.downloadProgress.set(desc.voiceId, pct);
            this.onStatusChange();
          }
        }
      }
    );

    if (this.worker && !this.workerBroken) {
      await this.callWorker({
        type: "load-voice",
        voiceId: desc.voiceId,
        config,
        modelBlob,
      });

      this.downloadProgress.delete(desc.voiceId);
      this.cachedVoices.add(desc.voiceId);
      this.loadedVoices.add(desc.voiceId);
      this.onStatusChange();

      return {
        voiceId: desc.voiceId,
        config,
      };
    }

    const modelBytes = await modelBlob.arrayBuffer();
    const session = await this.ort.InferenceSession.create(modelBytes, {
      executionProviders: ["wasm"],
    });

    this.downloadProgress.delete(desc.voiceId);
    this.cachedVoices.add(desc.voiceId);
    this.loadedVoices.add(desc.voiceId);
    this.onStatusChange();

    return {
      voiceId: desc.voiceId,
      config,
      session,
    };
  }

  private async getOpfsDir(): Promise<FileSystemDirectoryHandle | null> {
    try {
      if (!navigator.storage || typeof navigator.storage.getDirectory !== "function") {
        return null;
      }
      const root = await navigator.storage.getDirectory();
      return await root.getDirectoryHandle("piper", { create: true });
    } catch {
      return null;
    }
  }

  private async getOrFetchBlob(
    filename: string,
    urls: string | string[],
    mimeType: string,
    onProgress?: (loaded: number, total: number) => void
  ): Promise<Blob> {
    const mem = this.memoryBlobs.get(filename);
    if (mem && mem.size > 0) {
      return mem;
    }

    const dir = await this.getOpfsDir();
    if (dir) {
      try {
        const handle = await dir.getFileHandle(filename);
        const file = await handle.getFile();
        if (file.size > 0) {
          return new Blob([file], { type: mimeType });
        }
      } catch {
        // Not in OPFS yet; fetch below
      }
    }

    const candidates = Array.isArray(urls) ? urls : [urls];
    let res: Response | null = null;
    let lastStatus = 0;
    let lastErr: unknown = null;
    for (const candidateUrl of candidates) {
      try {
        const candidateRes = await fetch(candidateUrl);
        lastStatus = candidateRes.status;
        const ct = (candidateRes.headers.get("Content-Type") ?? "").toLowerCase();
        if (candidateRes.ok && !ct.includes("text/html")) {
          res = candidateRes;
          break;
        }
      } catch (err) {
        lastErr = err;
      }
    }
    if (!res) {
      if (lastErr instanceof Error && lastStatus === 0) {
        throw lastErr;
      }
      throw new Error(`Failed to fetch ${filename} (${lastStatus || "network error"})`);
    }
    const total = Number(res.headers.get("Content-Length") ?? 0);
    const reader = res.body?.getReader();
    let blob: Blob;
    if (reader) {
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          onProgress?.(loaded, total);
        }
      }
      blob = new Blob(chunks as BlobPart[], { type: mimeType });
    } else {
      blob = new Blob([await res.arrayBuffer()], { type: mimeType });
    }

    if (dir) {
      try {
        const handle = await dir.getFileHandle(filename, { create: true });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
      } catch {
        this.memoryBlobs.set(filename, blob);
      }
    } else {
      this.memoryBlobs.set(filename, blob);
    }

    return blob;
  }
}
