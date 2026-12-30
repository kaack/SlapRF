import { getAndroidBridge } from "../core/android_bridge";
import { hasAcceptedVoiceLicense } from "./voice_license";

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

export interface PiperVoiceDescriptor {
  uri: string;
  voiceId: string;
  name: string;
  lang: string;
  modelPath: string;
  /** Optional local path tried first (e.g. `./voices/...` on devserver & slaprf.app) before falling back to `modelPath`. */
  localModelPath?: string;
  /** True when downloading or using this voice requires accepting its hosted `.license.md` file. */
  requiresLicense?: boolean;
  /** Optional custom URL to the hosted `.license.md` file (defaults to `<modelPath without .onnx>.license.md`). */
  licenseUrl?: string;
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
    name: "Orus Studio (Offline)",
    lang: "en-US",
    modelPath: `${SLAPRF_HF_VOICES_BASE}/en_US-slaprf_orus-medium.onnx`,
  },
  {
    uri: FOLA_PIPER_VOICE_URI,
    voiceId: "en_US-slaprf_fola-medium",
    name: "Fola Studio (Offline)",
    lang: "en-US",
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
 * Classifies a Web Speech API `SpeechSynthesisVoice` as local/offline (`true`) vs cloud/online
 * (`false`, e.g. Chrome `Google ...` or Edge `Microsoft ... Online (Natural)`).
 */
export function isOfflineSystemVoice(
  v: Pick<SpeechSynthesisVoice, "localService" | "name" | "voiceURI">
): boolean {
  if (v.localService === false) return false;
  const hay = `${v.name ?? ""} ${v.voiceURI ?? ""}`;
  if (/\bonline\b/i.test(hay)) return false;
  return true;
}

const extraRegisteredVoices = new Map<string, PiperVoiceDescriptor>();

export function registerPiperVoiceDescriptor(desc: PiperVoiceDescriptor): void {
  extraRegisteredVoices.set(desc.uri, desc);
}

export interface CreatorVoiceFolderConfig {
  /** Voice ID matching `<voiceId>.onnx`, `<voiceId>.onnx.json`, and `<voiceId>.license.md` inside `folderUrl` (for example `"en_US-creator-medium"`). */
  voiceId: string;
  /** Display name shown in the voice dropdown (for example `"Creator Studio (Offline)"`). */
  name: string;
  /**
   * URL to the creator's repository or folder (GitHub repo/subfolder URL, Hugging Face repo/subfolder URL,
   * or any HTTPS directory URL). Automatically mapped to its direct raw file base URL.
   */
  folderUrl: string;
  lang?: string;
  localFolder?: string;
}

/**
 * Converts a human-facing GitHub repo/folder URL, Hugging Face repo/folder URL, or HTTPS directory
 * URL into the direct raw base URL serving `<voiceId>.onnx`, `<voiceId>.onnx.json`, and `<voiceId>.license.md`.
 */
export function normalizeVoiceFolderUrl(rawFolderUrl: string): string | null {
  const cleaned = (rawFolderUrl ?? "").trim().replace(/\/+$/, "");
  if (!cleaned) return null;
  let u: URL;
  try {
    u = new URL(cleaned);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.hostname !== "127.0.0.1" && u.hostname !== "localhost") {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const segs = u.pathname
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter(Boolean)
    .map((s) => decodeURIComponent(s));

  if (host === "github.com" || host === "www.github.com") {
    if (segs.length < 2) return null;
    const [owner, repo, mode, branchSeg, ...rest] = segs;
    let branch = "main";
    let subpath = "";
    if ((mode === "tree" || mode === "blob") && branchSeg) {
      branch = branchSeg;
      subpath = rest.join("/");
    } else if (segs.length > 2) {
      subpath = segs.slice(2).join("/");
    }
    return subpath
      ? `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${subpath}`
      : `https://raw.githubusercontent.com/${owner}/${repo}/${branch}`;
  }

  if (host === "huggingface.co" || host === "www.huggingface.co") {
    if (segs.length < 2) return null;
    const [owner, repo, mode, branchSeg, ...rest] = segs;
    let branch = "main";
    let subpath = "";
    if ((mode === "tree" || mode === "resolve" || mode === "blob") && branchSeg) {
      branch = branchSeg;
      subpath = rest.join("/");
    } else if (segs.length > 2) {
      subpath = segs.slice(2).join("/");
    }
    return subpath
      ? `https://huggingface.co/${owner}/${repo}/resolve/${branch}/${subpath}`
      : `https://huggingface.co/${owner}/${repo}/resolve/${branch}`;
  }

  return cleaned;
}

export function buildCreatorVoiceDescriptor(
  cfg: CreatorVoiceFolderConfig
): PiperVoiceDescriptor {
  const voiceId = cfg.voiceId.trim();
  const rawBase = normalizeVoiceFolderUrl(cfg.folderUrl) ?? cfg.folderUrl.trim().replace(/\/+$/, "");
  const desc: PiperVoiceDescriptor = {
    uri: `piper:${voiceId}`,
    voiceId,
    name: cfg.name.trim() || `${voiceId} (Offline)`,
    lang: (cfg.lang ?? "en-US").trim(),
    localModelPath: cfg.localFolder
      ? `${cfg.localFolder.replace(/\/+$/, "")}/${voiceId}.onnx`
      : undefined,
    modelPath: `${rawBase}/${voiceId}.onnx`,
    requiresLicense: true,
  };
  registerPiperVoiceDescriptor(desc);
  return desc;
}

/**
 * Resolves a creator/external voice descriptor directly from a hosted `.onnx` URL
 * (for example `?voice_url=https://raw.githubusercontent.com/<creator>/<repo>/main/en_US-voice-medium.onnx`).
 */
export function resolveVoiceFromModelUrl(
  rawUrl: string | null | undefined
): PiperVoiceDescriptor | null {
  const cleaned = (rawUrl ?? "").trim();
  if (!cleaned) return null;
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") {
    return null;
  }
  const lastSeg = decodeURIComponent(parsed.pathname.split("/").pop() ?? "");
  if (!/\.onnx$/i.test(lastSeg)) {
    return null;
  }
  const baseId = lastSeg.replace(/\.onnx$/i, "");
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(baseId)) {
    return null;
  }
  const desc: PiperVoiceDescriptor = {
    uri: `piper:${baseId}`,
    voiceId: baseId,
    name: `${baseId} (Offline)`,
    lang: "en-US",
    modelPath: parsed.toString(),
    requiresLicense: true,
  };
  registerPiperVoiceDescriptor(desc);
  return desc;
}

/**
 * Resolves an evaluation or creator voice descriptor from a URL query token (`?voice=<slug-or-id>`,
 * optionally paired with `?folder=https://github.com/<creator>/<repo>/tree/main/<folder>`).
 */
export function resolvePreviewVoiceFromParam(
  rawParam: string | null | undefined,
  rawFolderUrl?: string | null
): PiperVoiceDescriptor | null {
  const cleaned = (rawParam ?? "").trim();
  if (!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(cleaned)) {
    return null;
  }
  const toCanonicalVoiceId = (token: string): string => {
    if (/^[a-z]{2}_[a-z]{2}-/i.test(token)) {
      return token.replace(
        /^([a-z]{2})_([a-z]{2})-/i,
        (_, lang: string, cc: string) => `${lang.toLowerCase()}_${cc.toUpperCase()}-`
      );
    }
    if (token.includes("-") || token.includes(".")) {
      return token;
    }
    return `en_US-${token.toLowerCase()}-medium`;
  };

  if (rawFolderUrl && rawFolderUrl.trim()) {
    const normalizedFolder = normalizeVoiceFolderUrl(rawFolderUrl);
    if (!normalizedFolder) return null;
    const voiceId = toCanonicalVoiceId(cleaned);
    return buildCreatorVoiceDescriptor({
      voiceId,
      name: "Creator Voice (Offline)",
      folderUrl: normalizedFolder,
    });
  }
  const lower = cleaned.toLowerCase();
  const allKnown = [...PIPER_VOICES, ...extraRegisteredVoices.values()];
  const bySlug = allKnown.find(
    (v) =>
      v.voiceId.toLowerCase() === lower ||
      v.voiceId.toLowerCase() === `en_us-${lower}-medium` ||
      v.voiceId.toLowerCase() === `en_us-slaprf_${lower}-medium`
  );
  if (bySlug) {
    return bySlug;
  }
  const voiceId = toCanonicalVoiceId(cleaned);
  const desc: PiperVoiceDescriptor = {
    uri: `piper:${voiceId}`,
    voiceId,
    name: "Creator Voice (Offline)",
    lang: "en-US",
    modelPath: `${SLAPRF_HF_VOICES_BASE}/${voiceId}.onnx`,
    requiresLicense: true,
  };
  registerPiperVoiceDescriptor(desc);
  return desc;
}

/**
 * Extracts `?folder=<folder-url>&voice=<slug>`, `?voice_url=<onnx-url>`, or `?voice=<slug>`
 * from either `location.search` or an SPA hash query string.
 */
export function readPreviewVoiceQuery(
  search: string = typeof window !== "undefined" ? window.location.search : "",
  hash: string = typeof window !== "undefined" ? window.location.hash : ""
): PiperVoiceDescriptor | null {
  const readFromParams = (sp: URLSearchParams): PiperVoiceDescriptor | null => {
    const directUrl = sp.get("voice_url") ?? sp.get("model_url");
    if (directUrl) {
      return resolveVoiceFromModelUrl(directUrl);
    }
    const tok = sp.get("voice") ?? sp.get("preview");
    const folder = sp.get("folder") ?? sp.get("repo");
    if (tok) {
      return resolvePreviewVoiceFromParam(tok, folder);
    }
    return null;
  };
  if (search) {
    const found = readFromParams(new URLSearchParams(search));
    if (found) return found;
  }
  const qIdx = hash.indexOf("?");
  if (qIdx >= 0) {
    const found = readFromParams(new URLSearchParams(hash.slice(qIdx + 1)));
    if (found) return found;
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
  const known = PIPER_VOICES.find((v) => v.uri === uri) ?? extraRegisteredVoices.get(uri);
  if (known) {
    return known;
  }
  if (uri.startsWith("piper:")) {
    const rawId = uri.slice("piper:".length);
    if (/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(rawId)) {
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

/** Target natural comma pause duration (ms at 1.0x rate, matching OS espeak-ng 145 ms comma beat). */
export const DEFAULT_CLAUSE_PAUSE_MS = 145;
/** Crisp announcer beat (ms at 1.0x rate) between pilot callsign and numeric lap time ("OneEye, 8.36"). */
export const LAP_CALLOUT_PAUSE_MS = 48;
/** Target sentence-break pause duration (ms at 1.0x rate) between multi-sentence announcements. */
export const DEFAULT_SENTENCE_PAUSE_MS = 320;
/** Target dramatic beat pause duration (ms at 1.0x rate) for ellipsis (`...` / `…`) sequences. */
export const DEFAULT_ELLIPSIS_PAUSE_MS = 1400;

export interface PiperClauseSegment {
  text: string;
  pauseAfterMs: number;
}

/**
 * Splits a terminal numeric lap-time clause (`"14."`, `"1.5."`, `"1.67."`, `"14 point zero 8."`)
 * for `0.00 .. 99.99` into atomic word keys (`"0." .. "99."`, `"point."`, `"zero."`) so its full
 * sentence `phoneme_ids` can be assembled in <0.01 ms without invoking `piper_phonemize.wasm` while
 * VITS still synthesizes the entire number in one natural, unbroken breath.
 */
export function splitLapNumberIntoVocabWords(clauseText: string): string[] | null {
  const txt = clauseText.trim();
  let m: RegExpExecArray | null;

  if ((m = /^(\d{1,2})\.$/.exec(txt))) {
    return [`${Number(m[1])}.`];
  }

  if ((m = /^(\d{1,2})\s+point\s+zero\s+([1-9])\.$/.exec(txt))) {
    return [`${Number(m[1])}.`, "point.", "zero.", `${m[2]}.`];
  }

  if ((m = /^(\d{1,2})\.(\d{1,2})\.$/.exec(txt))) {
    const whole = Number(m[1]);
    const rawFrac = m[2];
    if (rawFrac === "0" || rawFrac === "00") {
      return [`${whole}.`];
    }
    if (rawFrac.length === 1) {
      return [`${whole}.`, "point.", `${rawFrac}.`];
    }
    if (rawFrac.endsWith("0")) {
      return [`${whole}.`, "point.", `${rawFrac[0]}.`];
    }
    if (rawFrac.startsWith("0")) {
      return [`${whole}.`, "point.", "zero.", `${rawFrac[1]}.`];
    }
    return [`${whole}.`, "point.", `${rawFrac[0]}.`, `${rawFrac[1]}.`];
  }

  return null;
}

/**
 * Concatenates pre-phonemized word `phoneme_ids` (`[BOS, pad, ...body..., period, pad, EOS]`) with
 * `[spaceId, padId]` word boundaries so VITS synthesizes e.g. `"1.67."` ("one point six seven.") as
 * one seamless neural sentence with zero WASM phonemizer startup cost.
 */
export function assembleNumericPhonemeIds(
  clauseText: string,
  lookupWordIds: (wordKey: string) => number[] | undefined,
  phonemeIdMap?: Record<string, number[]>
): number[] | null {
  const words = splitLapNumberIntoVocabWords(clauseText);
  if (!words || words.length === 0) return null;
  if (words.length === 1) {
    const single = lookupWordIds(words[0]);
    return single ? [...single] : null;
  }

  const padId = phonemeIdMap?.["_"]?.[0] ?? 0;
  const bosId = phonemeIdMap?.["^"]?.[0] ?? 1;
  const eosId = phonemeIdMap?.["$"]?.[0] ?? 2;
  const spaceId = phonemeIdMap?.[" "]?.[0] ?? 3;
  const periodId = phonemeIdMap?.["."]?.[0] ?? 10;

  const out: number[] = [bosId, padId];
  for (let i = 0; i < words.length; i++) {
    const wIds = lookupWordIds(words[i]);
    if (!wIds || wIds.length < 6) return null;
    const n = wIds.length;
    if (
      wIds[0] !== bosId ||
      wIds[1] !== padId ||
      wIds[n - 3] !== periodId ||
      wIds[n - 2] !== padId ||
      wIds[n - 1] !== eosId
    ) {
      return null;
    }
    if (i > 0) {
      out.push(spaceId, padId);
    }
    for (let k = 2; k < n - 3; k++) {
      out.push(wIds[k]);
    }
  }
  out.push(periodId, padId, eosId);
  return out;
}

/**
 * Ordered 102-word phoneme vocabulary (`"0." .. "99."`, `"point."`, `"zero."`) covering every
 * `0.00 .. 99.99` lap time in a single ~180 ms batch phonemization pass.
 */
export function buildPiperNumberVocabWords(): string[] {
  const out: string[] = ["point.", "zero."];
  for (let n = 0; n <= 99; n++) {
    out.push(`${n}.`);
  }
  return out;
}

/**
 * Splits normalized Piper text into individual clauses at `; ` (commas/bullets), `. ` / `! ` / `? `
 * (sentence breaks), and `…` (multi-beat sequences). Comma clauses retain a trailing `,` so VITS
 * uses crisp continuation intonation (rather than sentence-ending period drawl) followed by an
 * exact `145 ms` pause matching OS `espeak-ng` System Default TTS.
 */
export function splitPiperClauses(
  normalizedText: string,
  rate = 1.0
): PiperClauseSegment[] {
  const safeRate = Math.max(0.7, Math.min(1.8, rate || 1.0));
  const clausePauseMs = DEFAULT_CLAUSE_PAUSE_MS / safeRate;
  const sentencePauseMs = DEFAULT_SENTENCE_PAUSE_MS / safeRate;
  const ellipsisPauseMs = DEFAULT_ELLIPSIS_PAUSE_MS / safeRate;

  const parts = normalizedText.trim().split(/(\s*…\s*|[.!?]+(?=\s+)|;\s+)/);
  const out: PiperClauseSegment[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const seg = (parts[i] ?? "").trim();
    const delim = parts[i + 1] ?? "";
    if (!seg) continue;
    let pauseAfterMs = 0;
    let isClauseBreak = false;
    if (delim && i + 2 < parts.length) {
      if (delim.includes("…")) {
        pauseAfterMs = ellipsisPauseMs;
      } else if (/[.!?]/.test(delim)) {
        pauseAfterMs = sentencePauseMs;
      } else {
        pauseAfterMs = clausePauseMs;
        isClauseBreak = true;
      }
    }
    const punctuated = /[.!?,]$/.test(seg) ? seg : isClauseBreak ? `${seg},` : `${seg}.`;
    out.push({ text: punctuated, pauseAfterMs });
  }
  return out;
}

/**
 * Trims outer room-tone silence between interior clauses while leaving utterance attack (`!trimStart`)
 * and natural utterance-final breath/prosody wind-down (`!trimEnd`) completely untouched.
 * Uses pre-emphasized high-frequency energy (`max(|x[i]|, 2.5 * |x[i] - x[i-1]|)`) so quiet unvoiced
 * sibilants and fricatives (`"Pilots,"`, `"Six,"`, `"FPV,"`) are never clipped at clause boundaries.
 */
export function trimPiperClauseEdges(
  pcm: Float32Array,
  sampleRate = 22050,
  trimStart = true,
  trimEnd = true,
  padLeftSec = 0.02,
  padRightSec = 0.028
): Float32Array {
  if ((!trimStart && !trimEnd) || pcm.length < Math.round(sampleRate * 0.08)) {
    return pcm;
  }
  const win = Math.max(1, Math.round(sampleRate * 0.005));
  const halfWin = win >> 1;
  const energy = new Float32Array(pcm.length);
  energy[0] = Math.abs(pcm[0]);
  for (let i = 1; i < pcm.length; i++) {
    const amp = Math.abs(pcm[i]);
    const hf = Math.abs(pcm[i] - pcm[i - 1]) * 2.5;
    energy[i] = amp >= hf ? amp : hf;
  }
  const env = new Float32Array(pcm.length);
  let runningSum = 0;
  let peakEnv = 0;
  for (let k = 0; k < Math.min(pcm.length, halfWin); k++) {
    runningSum += energy[k];
  }
  for (let i = 0; i < pcm.length; i++) {
    const addIdx = i + halfWin;
    if (addIdx < pcm.length) runningSum += energy[addIdx];
    const subIdx = i - halfWin - 1;
    if (subIdx >= 0) runningSum -= energy[subIdx];
    const count = Math.min(pcm.length - 1, i + halfWin) - Math.max(0, i - halfWin) + 1;
    const v = runningSum / count;
    env[i] = v;
    if (v > peakEnv) peakEnv = v;
  }
  const edgeThresh = Math.max(0.004, peakEnv * 0.035);
  let first = -1;
  let last = -1;
  for (let i = 0; i < env.length; i++) {
    if (env[i] >= edgeThresh) {
      if (first === -1) first = i;
      last = i;
    }
  }
  if (first === -1 || last <= first) {
    return pcm;
  }
  const padL = Math.round(sampleRate * padLeftSec);
  const padR = Math.round(sampleRate * padRightSec);
  const start = trimStart ? Math.max(0, first - padL) : 0;
  const end = trimEnd ? Math.min(pcm.length, last + padR) : pcm.length;
  const clip = pcm.slice(start, end);
  const fade = Math.min(Math.max(2, Math.round(sampleRate * 0.01)), clip.length >> 2);
  if (trimStart) {
    for (let f = 0; f < fade; f++) {
      clip[f] *= f / fade;
    }
  }
  if (trimEnd) {
    for (let f = 0; f < fade; f++) {
      clip[clip.length - 1 - f] *= f / fade;
    }
  }
  return clip;
}

/**
 * Normalizes lap-time decimals and clause pauses before passing to espeak-ng so trailing zeros
 * are dropped (`14.00` -> `"14"`, `14.80` -> `"14.8"`), `.0X` fractional times (`14.08`, `19.02`)
 * are spoken smoothly as `"14 point zero 8"`, and callout commas map to `; ` so `splitPiperClauses`
 * enforces a crisp `145 ms` continuation pause matching System Default TTS.
 */
export function prepareTextForPiper(raw: string): string {
  return raw
    .trim()
    .replace(/[.!?]*\s*(?:\.\.\.+|…)\s*/g, " … ")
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
 * Tightens internal silent/room-tone clause valleys between active speech segments to `maxClausePauseMs`
 * (default 50 ms at 1.0x speed, preserving short <75 ms intra-word stop closures) with a 4 ms linear
 * crossfade so studio room tone stays click-free across both synthetic and microphone-distilled voices.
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
  let peakEnv = 0;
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
    const v = runningSum / count;
    env[i] = v;
    if (v > peakEnv) peakEnv = v;
  }

  const activeThresh = Math.max(0.006, peakEnv * 0.11);
  const silenceThresh = Math.max(0.004, peakEnv * 0.09);

  let first = -1;
  let last = -1;
  for (let i = 0; i < env.length; i++) {
    if (env[i] >= activeThresh) {
      if (first === -1) first = i;
      last = i;
    }
  }
  if (first === -1 || last <= first) {
    return pcm;
  }

  const clauseCapSamples = Math.max(1, Math.round(sampleRate * (maxClausePauseMs / 1000)));
  const minValleyToTrimSamples = Math.max(clauseCapSamples, Math.round(sampleRate * 0.075));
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
    if (env[i] < silenceThresh) {
      let j = i;
      while (j <= last && env[j] < silenceThresh) j++;
      const gapLen = j - i;
      const targetCap =
        hasSentenceBreak && gapLen >= sentenceThreshSamples
          ? sentenceCapSamples
          : clauseCapSamples;
      const minTrigger =
        hasSentenceBreak && gapLen >= sentenceThreshSamples
          ? targetCap
          : minValleyToTrimSamples;
      if (gapLen > minTrigger && targetCap > fade * 2) {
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
      while (j <= last && env[j] >= silenceThresh) j++;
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
const phonemeCache = new Map();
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

  if (msg.type === "phonemize-batch") {
    const loaded = sessions.get(msg.voiceId);
    if (!loaded) {
      throw new Error("Voice session not loaded: " + msg.voiceId);
    }
    const texts = Array.isArray(msg.texts) ? msg.texts : [];
    const uncached = texts.filter((t) => !phonemeCache.has(loaded.config.espeak.voice + ":" + t));
    if (uncached.length > 0) {
      const inputJson = JSON.stringify(uncached.map((t) => ({ text: t })));
      const collected = [];
      await new Promise((resolve, reject) => {
        createPiperPhonemize({
          print: (out) => {
            const lines = String(out).split(/\\r?\\n/).filter(Boolean);
            for (const ln of lines) {
              try {
                const parsed = JSON.parse(ln);
                if (parsed && Array.isArray(parsed.phoneme_ids)) {
                  collected.push(parsed.phoneme_ids);
                }
              } catch {}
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
            resolve();
          })
          .catch(reject);
      });
      if (collected.length === uncached.length) {
        for (let i = 0; i < uncached.length; i++) {
          if (phonemeCache.size >= 1024) {
            const oldest = phonemeCache.keys().next().value;
            if (oldest !== undefined) phonemeCache.delete(oldest);
          }
          phonemeCache.set(loaded.config.espeak.voice + ":" + uncached[i], collected[i]);
        }
      }
    }
    self.postMessage({ type: "ok", reqId: msg.reqId });
    return;
  }

function splitWorkerLapNumberWords(clauseText) {
  const txt = String(clauseText || "").trim();
  let m;
  if ((m = /^(\\d{1,2})\\.$/.exec(txt))) {
    return [Number(m[1]) + "."];
  }
  if ((m = /^(\\d{1,2})\\s+point\\s+zero\\s+([1-9])\\.$/.exec(txt))) {
    return [Number(m[1]) + ".", "point.", "zero.", m[2] + "."];
  }
  if ((m = /^(\\d{1,2})\\.(\\d{1,2})\\.$/.exec(txt))) {
    const whole = Number(m[1]);
    const rawFrac = m[2];
    if (rawFrac === "0" || rawFrac === "00") return [whole + "."];
    if (rawFrac.length === 1) return [whole + ".", "point.", rawFrac + "."];
    if (rawFrac.endsWith("0")) return [whole + ".", "point.", rawFrac[0] + "."];
    if (rawFrac.startsWith("0")) return [whole + ".", "point.", "zero.", rawFrac[1] + "."];
    return [whole + ".", "point.", rawFrac[0] + ".", rawFrac[1] + "."];
  }
  return null;
}

function tryAssembleNumericPhonemes(espeakVoice, config, clauseText) {
  const words = splitWorkerLapNumberWords(clauseText);
  if (!words || words.length === 0) return null;
  if (words.length === 1) {
    return phonemeCache.get(espeakVoice + ":" + words[0]) || null;
  }
  const idMap = (config && config.phoneme_id_map) || {};
  const padId = (idMap["_"] && idMap["_"][0]) !== undefined ? idMap["_"][0] : 0;
  const bosId = (idMap["^"] && idMap["^"][0]) !== undefined ? idMap["^"][0] : 1;
  const eosId = (idMap["$"] && idMap["$"][0]) !== undefined ? idMap["$"][0] : 2;
  const spaceId = (idMap[" "] && idMap[" "][0]) !== undefined ? idMap[" "][0] : 3;
  const periodId = (idMap["."] && idMap["."][0]) !== undefined ? idMap["."][0] : 10;

  const out = [bosId, padId];
  for (let i = 0; i < words.length; i++) {
    const wIds = phonemeCache.get(espeakVoice + ":" + words[i]);
    if (!wIds || wIds.length < 6) return null;
    const n = wIds.length;
    if (
      wIds[0] !== bosId ||
      wIds[1] !== padId ||
      wIds[n - 3] !== periodId ||
      wIds[n - 2] !== padId ||
      wIds[n - 1] !== eosId
    ) {
      return null;
    }
    if (i > 0) out.push(spaceId, padId);
    for (let k = 2; k < n - 3; k++) out.push(wIds[k]);
  }
  out.push(periodId, padId, eosId);
  return out;
}

  if (msg.type === "synthesize") {
    const loaded = sessions.get(msg.voiceId);
    if (!loaded) {
      throw new Error("Voice session not loaded: " + msg.voiceId);
    }
    const phKey = loaded.config.espeak.voice + ":" + msg.normalizedText;
    let phonemeIds =
      phonemeCache.get(phKey) ||
      tryAssembleNumericPhonemes(loaded.config.espeak.voice, loaded.config, msg.normalizedText);
    if (!phonemeIds) {
      const inputJson = JSON.stringify([{ text: msg.normalizedText }]);
      phonemeIds = await new Promise((resolve, reject) => {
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
      if (phonemeCache.size >= 1024) {
        const oldest = phonemeCache.keys().next().value;
        if (oldest !== undefined) phonemeCache.delete(oldest);
      }
      phonemeCache.set(phKey, phonemeIds);
    }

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
  private readonly clauseCache = new Map<string, { pcm: Float32Array; sampleRate: number }>();
  private readonly numberBankPromises = new Map<string, Promise<void>>();
  private liveSpeakDepth = 0;
  private readonly liveSpeakIdleWaiters: Array<() => void> = [];
  private readonly memoryBlobs = new Map<string, Blob>();
  private activeSources: AudioBufferSourceNode[] = [];
  private speakSeq = 0;
  private stopCurrentWait: (() => void) | null = null;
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

  public async refreshCachedVoices(extraVoiceIds: string[] = []): Promise<void> {
    try {
      const dir = await this.getOpfsDir();
      if (!dir) return;
      let changed = false;
      const preview = readPreviewVoiceQuery();
      const candidateIds = new Set<string>(PIPER_VOICES.map((v) => v.voiceId));
      for (const reg of extraRegisteredVoices.values()) {
        candidateIds.add(reg.voiceId);
      }
      if (preview) {
        candidateIds.add(preview.voiceId);
      }
      for (const extra of extraVoiceIds) {
        if (extra) candidateIds.add(extra);
      }
      for (const voiceId of candidateIds) {
        const filename = `${voiceId}.onnx`;
        try {
          const handle = await dir.getFileHandle(filename);
          const file = await handle.getFile();
          if (file.size > 1_000_000 && !this.cachedVoices.has(voiceId)) {
            this.cachedVoices.add(voiceId);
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

  /**
   * Pre-synthesizes static pilot callsigns / phrases once into `clauseCache` so lap callouts
   * ("<PilotName>, <LapTime>") start playing the cached pilot name in ~0 ms while synthesizing
   * only the numeric lap time in parallel.
   */
  public async warmPhrases(
    phrases: string[],
    uri: string,
    rate = 1.0,
    onlyIfSessionLoaded = false
  ): Promise<void> {
    if (!phrases || phrases.length === 0) return;
    const desc = getPiperVoice(uri);
    if (onlyIfSessionLoaded && !this.voiceSessions.has(desc.voiceId)) {
      return;
    }
    const clampedRate = Math.max(0.7, Math.min(1.8, rate || 1.0));
    const loaded = await this.ensureVoiceSession(desc);
    for (const raw of phrases) {
      const clean = (raw ?? "").trim();
      if (!clean) continue;
      const normalized = prepareTextForPiper(clean);
      const clauses = splitPiperClauses(normalized, clampedRate);
      if (clauses.length === 0) {
        await this.synthesizeSingleClausePcm(normalized, desc, loaded, clampedRate);
      } else if (clauses.length === 1) {
        // Warm both continuation prosody ("OneEye," before lap times) and terminal prosody ("OneEye." on start pass)
        const base = clauses[0].text.replace(/[.!?,]+$/, "");
        await this.synthesizeSingleClausePcm(`${base},`, desc, loaded, clampedRate);
        await this.synthesizeSingleClausePcm(`${base}.`, desc, loaded, clampedRate);
      } else {
        for (const c of clauses) {
          await this.synthesizeSingleClausePcm(c.text, desc, loaded, clampedRate);
        }
      }
    }
  }

  /** Reports whether every spoken clause of `phrase` is already cached in RAM for `(uri, rate)`. */
  public isPhraseCached(phrase: string, uri: string, rate = 1.0): boolean {
    const clean = (phrase ?? "").trim();
    if (!clean) return false;
    const desc = getPiperVoice(uri);
    const clampedRate = Math.max(0.7, Math.min(1.8, rate || 1.0));
    const normalized = prepareTextForPiper(clean);
    const clauses = splitPiperClauses(normalized, clampedRate);
    if (clauses.length === 0) {
      return this.clauseCache.has(`${desc.voiceId}:${clampedRate.toFixed(2)}:${normalized}`);
    }
    return clauses.every((c) =>
      this.clauseCache.has(`${desc.voiceId}:${clampedRate.toFixed(2)}:${c.text}`)
    );
  }

  /**
   * Pre-phonemizes the 102-word number vocabulary (`"0." .. "99."`, `"point."`, `"zero."`) in one
   * ~180 ms batch pass so VITS synthesizes any `0.00 .. 99.99` decimal lap time in one unbroken
   * natural breath (~65 ms ONNX SIMD) with zero `piper_phonemize.wasm` startup overhead.
   */
  public warmNumberBank(uri: string, rate = 1.0, onlyIfSessionLoaded = false): Promise<void> {
    const desc = getPiperVoice(uri);
    if (onlyIfSessionLoaded && !this.voiceSessions.has(desc.voiceId)) {
      return Promise.resolve();
    }
    const clampedRate = Math.max(0.7, Math.min(1.8, rate || 1.0));
    const bankKey = `${desc.voiceId}:${clampedRate.toFixed(2)}`;
    const existing = this.numberBankPromises.get(bankKey);
    if (existing) return existing;

    const run = this.doWarmNumberBank(desc, clampedRate).catch((err) => {
      this.numberBankPromises.delete(bankKey);
      throw err;
    });
    this.numberBankPromises.set(bankKey, run);
    return run;
  }

  private async doWarmNumberBank(desc: PiperVoiceDescriptor, clampedRate: number): Promise<void> {
    const loaded = await this.ensureVoiceSession(desc);
    const vocab = buildPiperNumberVocabWords();
    if (this.worker && !this.workerBroken) {
      await this.waitForLiveSpeakIdle();
      await this.callWorker({
        type: "phonemize-batch",
        voiceId: desc.voiceId,
        texts: vocab,
      }).catch(() => undefined);
    }
    // Pre-cache integer seconds 1..25 ("8.", "14.") directly in RAM PCM for 0 ms whole-second laps
    for (let n = 1; n <= 25; n++) {
      await this.waitForLiveSpeakIdle();
      await this.synthesizeSingleClausePcm(`${n}.`, desc, loaded, clampedRate);
    }
  }

  private waitForLiveSpeakIdle(): Promise<void> {
    if (this.liveSpeakDepth <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      this.liveSpeakIdleWaiters.push(resolve);
    });
  }

  private notifyLiveSpeakIdle(): void {
    if (this.liveSpeakDepth > 0) return;
    const waiters = this.liveSpeakIdleWaiters.splice(0, this.liveSpeakIdleWaiters.length);
    for (const w of waiters) w();
  }

  /** Stops any currently playing neural utterance immediately. */
  public stop(): void {
    this.speakSeq++;
    const sources = this.activeSources.splice(0, this.activeSources.length);
    for (const src of sources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore if already stopped
      }
    }
    const bridge = getAndroidBridge();
    if (typeof bridge?.stopPcm16 === "function") {
      try {
        bridge.stopPcm16();
      } catch {
        // Ignore native bridge stop errors
      }
    }
    if (this.stopCurrentWait) {
      const fn = this.stopCurrentWait;
      this.stopCurrentWait = null;
      fn();
    }
  }

  /**
   * Synthesizes `text` using the specified Piper voice and plays it through `ctx` as a single
   * seamless AudioBuffer. Pre-cached pilot name clauses in `clauseCache` are reused in ~0 ms so
   * only the numeric lap time is synthesized, then stitched with tight natural prosody before
   * playback starts (eliminating any mid-callout render pause between pilot name and lap time).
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
    const clampedVol = Math.max(0, Math.min(1, volume));
    const normalizedText = prepareTextForPiper(text);
    const rateStr = clampedRate.toFixed(2);
    const cacheKey = `${desc.voiceId}:${rateStr}:${normalizedText}`;

    let audioBuffer = this.audioCache.get(cacheKey);
    if (!audioBuffer) {
      // Zero-wait streaming path: if Clause 0 (e.g. "Tony,") is already pre-cached in RAM,
      // begin speaking Clause 0 in ~0 ms immediately (either on Android's streaming AudioTrack or
      // Desktop/iOS WebAudio!) while Clause 1 (the lap time) synthesizes in parallel in the worker!
      const bridge = getAndroidBridge();
      const hasAndroidStream =
        typeof bridge?.beginPcm16Stream === "function" &&
        typeof bridge?.appendPcm16Stream === "function";
      const hasNativeSingleShotOnly =
        !hasAndroidStream && typeof bridge?.playPcm16Base64 === "function";
      const clauses = splitPiperClauses(normalizedText, clampedRate);
      const clause0Key = clauses.length >= 2 ? `${desc.voiceId}:${rateStr}:${clauses[0].text}` : "";
      if (
        clauses.length >= 2 &&
        this.clauseCache.has(clause0Key) &&
        (hasAndroidStream || !hasNativeSingleShotOnly)
      ) {
        if (queuedAt !== undefined && Date.now() - queuedAt > maxAgeMs) {
          return;
        }
        if (!hasAndroidStream) {
          await ctx.resume().catch(() => undefined);
          if (queuedAt !== undefined && Date.now() - queuedAt > maxAgeMs) {
            return;
          }
        }
        const isLapCallout =
          clauses.length === 2 && splitLapNumberIntoVocabWords(clauses[1].text) !== null;
        const c0 = this.clauseCache.get(clause0Key)!;
        const headPadR = isLapCallout ? 0.016 : 0.024;
        const tailPadL = isLapCallout ? 0.014 : 0.018;
        const headTrim = trimPiperClauseEdges(c0.pcm, c0.sampleRate, true, true, 0.008, headPadR);
        const headDurSec = headTrim.length / c0.sampleRate;
        const headDurMs = headDurSec * 1000;
        const nominalGapMs = isLapCallout
          ? Math.round(LAP_CALLOUT_PAUSE_MS / clampedRate)
          : Math.max(0, clauses[0].pauseAfterMs - 42);
        const nominalGapSec = nominalGapMs / 1000;

        this.stop();
        const mySeq = ++this.speakSeq;
        const streamStartMs = Date.now();
        let webGain: GainNode | null = null;
        let headStartTimeSec = 0;

        if (hasAndroidStream) {
          // Stream ONLY headTrim first (zero baked trailing silence) so any synthesis time past
          // headDurMs counts directly toward the natural breath instead of stacking on top of it.
          bridge!.beginPcm16Stream!(
            encodeFloat32ToPcm16Base64(headTrim),
            c0.sampleRate,
            clampedVol,
            false
          );
        } else {
          const headBuf = ctx.createBuffer(1, Math.max(1, headTrim.length), c0.sampleRate);
          headBuf.getChannelData(0).set(headTrim);
          const headSource = ctx.createBufferSource();
          headSource.buffer = headBuf;
          webGain = ctx.createGain();
          webGain.gain.value = clampedVol * 2.5;
          if (typeof ctx.createDynamicsCompressor === "function") {
            const limiter = ctx.createDynamicsCompressor();
            limiter.threshold.value = -3;
            limiter.knee.value = 6;
            limiter.ratio.value = 12;
            limiter.attack.value = 0.002;
            limiter.release.value = 0.08;
            headSource.connect(webGain).connect(limiter).connect(ctx.destination);
          } else {
            headSource.connect(webGain).connect(ctx.destination);
          }
          this.activeSources.push(headSource);
          headSource.onended = () => {
            const idx = this.activeSources.indexOf(headSource);
            if (idx >= 0) this.activeSources.splice(idx, 1);
          };
          headStartTimeSec = typeof ctx.currentTime === "number" ? ctx.currentTime : 0;
          headSource.start();
        }

        this.liveSpeakDepth++;
        const tailChunks: Float32Array[] = [];
        try {
          const loaded = await this.ensureVoiceSession(desc);
          for (let i = 1; i < clauses.length; i++) {
            const c = clauses[i];
            const isFinal = i === clauses.length - 1;
            const res = await this.synthesizeSingleClausePcm(c.text, desc, loaded, clampedRate);
            tailChunks.push(
              trimPiperClauseEdges(res.pcm, c0.sampleRate, true, !isFinal, tailPadL, 0.024)
            );
            if (c.pauseAfterMs > 0 && !isFinal) {
              const tailPauseMs = Math.max(0, c.pauseAfterMs - 42);
              if (tailPauseMs > 0) {
                tailChunks.push(new Float32Array(Math.round(c0.sampleRate * (tailPauseMs / 1000))));
              }
            }
          }
        } finally {
          this.liveSpeakDepth = Math.max(0, this.liveSpeakDepth - 1);
          this.notifyLiveSpeakIdle();
        }

        let tailSpeechLen = 0;
        for (const ch of tailChunks) tailSpeechLen += ch.length;

        // Populate audioCache with the canonical nominalGapMs beat so exact repeats hit RAM in 0 ms
        const nominalGapSamples =
          nominalGapMs > 0 ? Math.round(c0.sampleRate * (nominalGapMs / 1000)) : 0;
        const fullSamples = new Float32Array(headTrim.length + nominalGapSamples + tailSpeechLen);
        fullSamples.set(headTrim, 0);
        let cacheOff = headTrim.length + nominalGapSamples;
        for (const ch of tailChunks) {
          fullSamples.set(ch, cacheOff);
          cacheOff += ch.length;
        }
        const fullBuf = ctx.createBuffer(1, Math.max(1, fullSamples.length), c0.sampleRate);
        fullBuf.getChannelData(0).set(fullSamples);
        this.setCache(cacheKey, fullBuf);

        if (this.speakSeq !== mySeq) {
          return;
        }

        if (hasAndroidStream) {
          const synthElapsedMs = Date.now() - streamStartMs;
          const alreadySilentMs = Math.max(0, synthElapsedMs - headDurMs);
          const liveGapMs = Math.max(0, nominalGapMs - alreadySilentMs);
          const liveGapSamples = liveGapMs > 0 ? Math.round(c0.sampleRate * (liveGapMs / 1000)) : 0;
          const restChunk = new Float32Array(liveGapSamples + tailSpeechLen);
          let off = liveGapSamples;
          for (const ch of tailChunks) {
            restChunk.set(ch, off);
            off += ch.length;
          }

          bridge!.appendPcm16Stream!(encodeFloat32ToPcm16Base64(restChunk), true);
          const spokenBaseMs = Math.max(headDurMs, synthElapsedMs);
          const restDurMs = (restChunk.length / c0.sampleRate) * 1000;
          const remainMs = Math.max(20, Math.round(spokenBaseMs + restDurMs - (Date.now() - streamStartMs)));
          await new Promise<void>((resolve) => {
            let settled = false;
            let timer = 0;
            const finish = () => {
              if (settled) return;
              settled = true;
              if (timer) window.clearTimeout(timer);
              if (this.stopCurrentWait === finish) {
                this.stopCurrentWait = null;
              }
              resolve();
            };
            this.stopCurrentWait = finish;
            timer = window.setTimeout(finish, remainMs);
          });
          return;
        }

        if (tailSpeechLen <= 0 || !webGain) {
          return;
        }
        const tailSamples = new Float32Array(tailSpeechLen);
        let tOff = 0;
        for (const ch of tailChunks) {
          tailSamples.set(ch, tOff);
          tOff += ch.length;
        }
        const tailBuf = ctx.createBuffer(1, tailSamples.length, c0.sampleRate);
        tailBuf.getChannelData(0).set(tailSamples);
        const tailSource = ctx.createBufferSource();
        tailSource.buffer = tailBuf;
        tailSource.connect(webGain);
        this.activeSources.push(tailSource);
        const nowCtxSec = typeof ctx.currentTime === "number" ? ctx.currentTime : headStartTimeSec;
        const targetStartSec = Math.max(nowCtxSec, headStartTimeSec + headDurSec + nominalGapSec);
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            if (this.stopCurrentWait === finish) {
              this.stopCurrentWait = null;
            }
            resolve();
          };
          this.stopCurrentWait = finish;
          tailSource.onended = () => {
            const idx = this.activeSources.indexOf(tailSource);
            if (idx >= 0) this.activeSources.splice(idx, 1);
            if (this.speakSeq === mySeq) {
              finish();
            }
          };
          tailSource.start(targetStartSec);
        });
        return;
      }

      this.liveSpeakDepth++;
      let synthResult: { pcm: Float32Array; sampleRate: number };
      try {
        synthResult = await this.synthesizePcm(normalizedText, desc, clampedRate);
      } finally {
        this.liveSpeakDepth = Math.max(0, this.liveSpeakDepth - 1);
        this.notifyLiveSpeakIdle();
      }
      const { pcm, sampleRate } = synthResult;
      audioBuffer = ctx.createBuffer(1, pcm.length, sampleRate);
      audioBuffer.getChannelData(0).set(pcm);
      this.setCache(cacheKey, audioBuffer);
    }

    if (queuedAt !== undefined && Date.now() - queuedAt > maxAgeMs) {
      return;
    }

    await ctx.resume().catch(() => undefined);
    return this.playSingleBuffer(audioBuffer, volume, ctx);
  }

  private playSingleBuffer(
    audioBuffer: AudioBuffer,
    volume: number,
    ctx: AudioContext
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      this.stop();
      const mySeq = ++this.speakSeq;
      let settled = false;
      let nativeTimer = 0;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (nativeTimer) {
          window.clearTimeout(nativeTimer);
          nativeTimer = 0;
        }
        if (this.stopCurrentWait === finish) {
          this.stopCurrentWait = null;
        }
        resolve();
      };
      this.stopCurrentWait = finish;

      const clampedVol = Math.max(0, Math.min(1, volume));
      const bridge = getAndroidBridge();
      if (typeof bridge?.playPcm16Base64 === "function") {
        try {
          const samples = audioBuffer.getChannelData(0);
          const b64 = encodeFloat32ToPcm16Base64(samples);
          bridge.playPcm16Base64(b64, audioBuffer.sampleRate, clampedVol);
          const durMs = Math.max(40, Math.round((samples.length / audioBuffer.sampleRate) * 1000));
          nativeTimer = window.setTimeout(() => {
            if (this.speakSeq === mySeq) {
              finish();
            }
          }, durMs);
          return;
        } catch {
          // Fall back to WebAudio BufferSource below
        }
      }

      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = audioBuffer;
      // Boost neural TTS RMS by 2.5x for outdoor/field PA clarity, guarded by a soft limiter so
      // peaks never harshly clip while preserving the Settings volume slider (0..100%).
      gain.gain.value = clampedVol * 2.5;
      if (typeof ctx.createDynamicsCompressor === "function") {
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -3;
        limiter.knee.value = 6;
        limiter.ratio.value = 12;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.08;
        source.connect(gain).connect(limiter).connect(ctx.destination);
      } else {
        source.connect(gain).connect(ctx.destination);
      }
      this.activeSources.push(source);
      source.onended = () => {
        const idx = this.activeSources.indexOf(source);
        if (idx >= 0) this.activeSources.splice(idx, 1);
        if (this.speakSeq === mySeq) {
          finish();
        }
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

  private setClauseCache(key: string, entry: { pcm: Float32Array; sampleRate: number }): void {
    const MAX_CLAUSE_CACHE_ENTRIES = 640;
    if (this.clauseCache.has(key)) {
      this.clauseCache.delete(key);
    } else if (this.clauseCache.size >= MAX_CLAUSE_CACHE_ENTRIES) {
      const oldest = this.clauseCache.keys().next().value;
      if (oldest !== undefined) {
        this.clauseCache.delete(oldest);
      }
    }
    this.clauseCache.set(key, entry);
  }

  private async synthesizeSingleClausePcm(
    clauseText: string,
    desc: PiperVoiceDescriptor,
    loaded: LoadedVoiceSession,
    rate: number
  ): Promise<{ pcm: Float32Array; sampleRate: number }> {
    const clauseKey = `${desc.voiceId}:${rate.toFixed(2)}:${clauseText}`;
    const cached = this.clauseCache.get(clauseKey);
    if (cached) {
      this.setClauseCache(clauseKey, cached);
      return cached;
    }

    if (this.worker && !this.workerBroken) {
      const res = await this.callWorker({
        type: "synthesize",
        voiceId: desc.voiceId,
        normalizedText: clauseText,
        rate,
      });
      const sampleRate = Number(res.sampleRate) || 22050;
      const rawPcm = new Float32Array(res.pcmBuffer as ArrayBuffer);
      const entry = { pcm: rawPcm, sampleRate };
      this.setClauseCache(clauseKey, entry);
      return entry;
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
    const entry = { pcm: new Float32Array(rawData), sampleRate };
    this.setClauseCache(clauseKey, entry);
    return entry;
  }

  private async synthesizePcm(
    normalizedText: string,
    desc: PiperVoiceDescriptor,
    rate: number
  ): Promise<{ pcm: Float32Array; sampleRate: number }> {
    const clauses = splitPiperClauses(normalizedText, rate);
    const rateStr = rate.toFixed(2);
    const allCached =
      clauses.length > 0 &&
      clauses.every((c) => this.clauseCache.has(`${desc.voiceId}:${rateStr}:${c.text}`));

    const loaded = allCached ? null : await this.ensureVoiceSession(desc);

    if (clauses.length <= 1) {
      const textToRun = clauses[0]?.text ?? normalizedText;
      const single = allCached
        ? this.clauseCache.get(`${desc.voiceId}:${rateStr}:${textToRun}`)!
        : await this.synthesizeSingleClausePcm(textToRun, desc, loaded!, rate);
      return {
        pcm: trimPiperClauseEdges(single.pcm, single.sampleRate, true, false, 0.008, 0.025),
        sampleRate: single.sampleRate,
      };
    }

    const isLapCallout =
      clauses.length === 2 && splitLapNumberIntoVocabWords(clauses[1].text) !== null;
    const chunks: Float32Array[] = [];
    let sampleRate = loaded?.config.audio.sample_rate || 22050;
    for (let i = 0; i < clauses.length; i++) {
      const c = clauses[i];
      const isFirst = i === 0;
      const isFinal = i === clauses.length - 1;
      const res = allCached
        ? this.clauseCache.get(`${desc.voiceId}:${rateStr}:${c.text}`)!
        : await this.synthesizeSingleClausePcm(c.text, desc, loaded!, rate);
      sampleRate = res.sampleRate;
      const padL = isFirst ? 0.008 : isLapCallout ? 0.014 : 0.018;
      const padR = isLapCallout && isFirst ? 0.016 : 0.024;
      chunks.push(trimPiperClauseEdges(res.pcm, sampleRate, true, !isFinal, padL, padR));
      if (c.pauseAfterMs > 0 && !isFinal) {
        // Subtract edge pads already preserved; use crisp announcer beat for "<Callsign>, <LapTime>"
        const netMs =
          isLapCallout && isFirst
            ? Math.round(LAP_CALLOUT_PAUSE_MS / Math.max(0.7, Math.min(1.8, rate || 1.0)))
            : Math.max(0, c.pauseAfterMs - 42);
        if (netMs > 0) {
          chunks.push(new Float32Array(Math.round(sampleRate * (netMs / 1000))));
        }
      }
    }
    chunks.push(new Float32Array(Math.round(sampleRate * 0.025)));

    let totalLen = 0;
    for (const ch of chunks) totalLen += ch.length;
    const out = new Float32Array(Math.max(1, totalLen));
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

  /**
   * Returns true if the Piper ONNX voice model is already loaded in memory or cached in OPFS,
   * so offline callers can use it immediately without attempting a network download.
   */
  public async hasCachedVoiceOffline(uri: string): Promise<boolean> {
    const desc = getPiperVoice(uri);
    if (this.loadedVoices.has(desc.voiceId) || this.cachedVoices.has(desc.voiceId)) {
      return true;
    }
    return (
      (await this.hasCachedBlob(`${desc.voiceId}.onnx.json`)) &&
      (await this.hasCachedBlob(`${desc.voiceId}.onnx`))
    );
  }

  private async hasCachedBlob(filename: string): Promise<boolean> {
    const mem = this.memoryBlobs.get(filename);
    if (mem && mem.size > 0) {
      return true;
    }
    const dir = await this.getOpfsDir();
    if (!dir) return false;
    try {
      const handle = await dir.getFileHandle(filename);
      const file = await handle.getFile();
      return file.size > 0;
    } catch {
      return false;
    }
  }

  private ensureVoiceSession(desc: PiperVoiceDescriptor): Promise<LoadedVoiceSession> {
    if (!hasAcceptedVoiceLicense(desc)) {
      return Promise.reject(
        new Error("Accept the Voice License Agreement before downloading or using this voice.")
      );
    }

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
    if (!hasAcceptedVoiceLicense(desc)) {
      throw new Error("Accept the Voice License Agreement before downloading or using this voice.");
    }

    const cachedOnDisk =
      this.cachedVoices.has(desc.voiceId) ||
      ((await this.hasCachedBlob(`${desc.voiceId}.onnx.json`)) &&
        (await this.hasCachedBlob(`${desc.voiceId}.onnx`)));

    if (!cachedOnDisk) {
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
