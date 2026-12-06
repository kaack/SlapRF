import { hasAcceptedVoiceLicense } from "./voice_license";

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
/** Target sentence-break pause duration (ms at 1.0x rate) between multi-sentence announcements. */
export const DEFAULT_SENTENCE_PAUSE_MS = 320;
/** Target dramatic beat pause duration (ms at 1.0x rate) for ellipsis (`...` / `…`) sequences. */
export const DEFAULT_ELLIPSIS_PAUSE_MS = 1400;

export interface PiperClauseSegment {
  text: string;
  pauseAfterMs: number;
  /** True when joining adjacent words inside a decomposed number ("7 point," + "82.") with zero comma gap. */
  tightWordJoin?: boolean;
}

/**
 * Decomposes a terminal numeric lap-time clause (`"7."`, `"14.8."`, `"7.82."`, `"14 point zero 8."`)
 * for `0.00 .. 99.99` into pre-cached `0..99` number-bank tokens so lap callouts stitch 100% from RAM
 * with zero runtime WASM phonemization or ONNX VITS synthesis.
 */
export function decomposeNumericLapClause(clause: PiperClauseSegment): PiperClauseSegment[] {
  const txt = clause.text.trim();
  let m: RegExpExecArray | null;

  if ((m = /^(\d{1,2})\.$/.exec(txt))) {
    const whole = Number(m[1]);
    return [{ ...clause, text: `${whole}.` }];
  }

  if ((m = /^(\d{1,2})\s+point\s+zero\s+([1-9])\.$/.exec(txt))) {
    const whole = Number(m[1]);
    const digit = Number(m[2]);
    return [
      { text: `${whole} point,`, pauseAfterMs: 0, tightWordJoin: true },
      { text: `zero ${digit}.`, pauseAfterMs: clause.pauseAfterMs },
    ];
  }

  if ((m = /^(\d{1,2})\.(\d{1,2})\.$/.exec(txt))) {
    const whole = Number(m[1]);
    const rawFrac = m[2];
    if (rawFrac === "0" || rawFrac === "00") {
      return [{ ...clause, text: `${whole}.` }];
    }
    if (rawFrac.length === 2 && rawFrac.startsWith("0")) {
      const digit = Number(rawFrac);
      return [
        { text: `${whole} point,`, pauseAfterMs: 0, tightWordJoin: true },
        { text: `zero ${digit}.`, pauseAfterMs: clause.pauseAfterMs },
      ];
    }
    const cleanFrac =
      rawFrac.length === 2 && rawFrac.endsWith("0") ? rawFrac[0] : String(Number(rawFrac));
    return [
      { text: `${whole} point,`, pauseAfterMs: 0, tightWordJoin: true },
      { text: `${cleanFrac}.`, pauseAfterMs: clause.pauseAfterMs },
    ];
  }

  return [clause];
}

/**
 * Ordered list of 209 number-bank clauses covering every `0 .. 99.99` lap time:
 * 1. `"1 point," .. "30 point,"` (most common indoor/outdoor whole lap seconds first)
 * 2. `"1." .. "99."` and `"0."` (all integer laps + all `.1 .. .99` post-decimal values)
 * 3. `"zero 1." .. "zero 9."` (all `.01 .. .09` post-decimal values)
 * 4. `"31 point," .. "99 point,"` and `"0 point,"` (remaining whole seconds)
 */
export function buildPiperNumberBankClauses(): string[] {
  const out: string[] = [];
  for (let n = 1; n <= 30; n++) {
    out.push(`${n} point,`);
  }
  for (let n = 1; n <= 99; n++) {
    out.push(`${n}.`);
  }
  out.push("0.");
  for (let d = 1; d <= 9; d++) {
    out.push(`zero ${d}.`);
  }
  for (let n = 31; n <= 99; n++) {
    out.push(`${n} point,`);
  }
  out.push("0 point,");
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

  if (msg.type === "synthesize") {
    const loaded = sessions.get(msg.voiceId);
    if (!loaded) {
      throw new Error("Voice session not loaded: " + msg.voiceId);
    }
    const phKey = loaded.config.espeak.voice + ":" + msg.normalizedText;
    let phonemeIds = phonemeCache.get(phKey);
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
    const clauses = splitPiperClauses(normalized, clampedRate).flatMap(decomposeNumericLapClause);
    if (clauses.length === 0) {
      return this.clauseCache.has(`${desc.voiceId}:${clampedRate.toFixed(2)}:${normalized}`);
    }
    return clauses.every((c) =>
      this.clauseCache.has(`${desc.voiceId}:${clampedRate.toFixed(2)}:${c.text}`)
    );
  }

  /**
   * Pre-synthesizes (or restores from OPFS in ~10 ms) the complete `0 .. 99` number bank
   * (`"0." .. "99."`, `"0 point," .. "99 point,"`, and `"zero 1." .. "zero 9."`) so every
   * `<PilotName>, <LapTime>` callout plays 100% from cached PCM with zero runtime synthesis.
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
    const tokens = buildPiperNumberBankClauses();
    const rateStr = clampedRate.toFixed(2);
    const allInRam = tokens.every((t) => this.clauseCache.has(`${desc.voiceId}:${rateStr}:${t}`));
    if (allInRam) return;

    if (await this.loadNumberPackFromOpfs(desc.voiceId, rateStr, tokens.length)) {
      const nowAllInRam = tokens.every((t) =>
        this.clauseCache.has(`${desc.voiceId}:${rateStr}:${t}`)
      );
      if (nowAllInRam) return;
    }

    const loaded = await this.ensureVoiceSession(desc);
    const missing = tokens.filter((t) => !this.clauseCache.has(`${desc.voiceId}:${rateStr}:${t}`));
    if (missing.length === 0) return;

    if (this.worker && !this.workerBroken && missing.length > 1) {
      await this.waitForLiveSpeakIdle();
      await this.callWorker({
        type: "phonemize-batch",
        voiceId: desc.voiceId,
        texts: missing,
      }).catch(() => undefined);
    }

    let sampleRate = loaded.config.audio.sample_rate || 22050;
    for (const tok of missing) {
      await this.waitForLiveSpeakIdle();
      const res = await this.synthesizeSingleClausePcm(tok, desc, loaded, clampedRate);
      sampleRate = res.sampleRate;
    }

    await this.saveNumberPackToOpfs(desc.voiceId, rateStr, tokens, sampleRate);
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

  private numberPackFilename(voiceId: string, rateStr: string): string {
    return `numpack-v1-${voiceId}-${rateStr}.bin`;
  }

  private async loadNumberPackFromOpfs(
    voiceId: string,
    rateStr: string,
    expectedCount: number
  ): Promise<boolean> {
    const dir = await this.getOpfsDir();
    if (!dir) return false;
    try {
      const handle = await dir.getFileHandle(this.numberPackFilename(voiceId, rateStr));
      const file = await handle.getFile();
      if (file.size < 16) return false;
      const buf = await file.arrayBuffer();
      const view = new DataView(buf);
      const magic = new TextDecoder().decode(new Uint8Array(buf, 0, 8));
      if (magic !== "SLAPNUM1") return false;
      const sampleRate = view.getUint32(8, true);
      const count = view.getUint32(12, true);
      if (count !== expectedCount || sampleRate < 8000 || sampleRate > 96000) return false;

      const dec = new TextDecoder();
      let offset = 16;
      for (let i = 0; i < count; i++) {
        if (offset + 6 > buf.byteLength) return false;
        const keyLen = view.getUint16(offset, true);
        offset += 2;
        if (offset + keyLen + 4 > buf.byteLength) return false;
        const clauseText = dec.decode(new Uint8Array(buf, offset, keyLen));
        offset += keyLen;
        const sampleCount = view.getUint32(offset, true);
        offset += 4;
        const pcmByteLen = sampleCount * 2;
        if (offset + pcmByteLen > buf.byteLength) return false;
        const pcm = new Float32Array(sampleCount);
        for (let s = 0; s < sampleCount; s++) {
          pcm[s] = view.getInt16(offset + s * 2, true) / 32767;
        }
        offset += pcmByteLen;
        this.setClauseCache(`${voiceId}:${rateStr}:${clauseText}`, { pcm, sampleRate });
      }
      return true;
    } catch {
      return false;
    }
  }

  private async saveNumberPackToOpfs(
    voiceId: string,
    rateStr: string,
    tokens: string[],
    sampleRate: number
  ): Promise<void> {
    const dir = await this.getOpfsDir();
    if (!dir) return;
    try {
      const enc = new TextEncoder();
      const encodedKeys: Uint8Array[] = [];
      const entries: Float32Array[] = [];
      let totalBytes = 16;
      for (const tok of tokens) {
        const hit = this.clauseCache.get(`${voiceId}:${rateStr}:${tok}`);
        if (!hit) return;
        const kBytes = enc.encode(tok);
        encodedKeys.push(kBytes);
        entries.push(hit.pcm);
        totalBytes += 2 + kBytes.byteLength + 4 + hit.pcm.length * 2;
      }

      const buf = new ArrayBuffer(totalBytes);
      const u8 = new Uint8Array(buf);
      const view = new DataView(buf);
      u8.set(enc.encode("SLAPNUM1"), 0);
      view.setUint32(8, sampleRate, true);
      view.setUint32(12, tokens.length, true);

      let offset = 16;
      for (let i = 0; i < tokens.length; i++) {
        const kBytes = encodedKeys[i];
        const pcm = entries[i];
        view.setUint16(offset, kBytes.byteLength, true);
        offset += 2;
        u8.set(kBytes, offset);
        offset += kBytes.byteLength;
        view.setUint32(offset, pcm.length, true);
        offset += 4;
        for (let s = 0; s < pcm.length; s++) {
          const q = Math.max(-32768, Math.min(32767, Math.round(pcm[s] * 32767)));
          view.setInt16(offset + s * 2, q, true);
        }
        offset += pcm.length * 2;
      }

      const handle = await dir.getFileHandle(this.numberPackFilename(voiceId, rateStr), {
        create: true,
      });
      const writable = await handle.createWritable();
      await writable.write(buf);
      await writable.close();
    } catch {
      // Ignore OPFS quota or write errors; RAM clauseCache remains populated
    }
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
    const normalizedText = prepareTextForPiper(text);
    const cacheKey = `${desc.voiceId}:${clampedRate.toFixed(2)}:${normalizedText}`;

    let audioBuffer = this.audioCache.get(cacheKey);
    if (!audioBuffer) {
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
      const finish = () => {
        if (settled) return;
        settled = true;
        if (this.stopCurrentWait === finish) {
          this.stopCurrentWait = null;
        }
        resolve();
      };
      this.stopCurrentWait = finish;
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = audioBuffer;
      gain.gain.value = Math.max(0, Math.min(1, volume));
      source.connect(gain).connect(ctx.destination);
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
    const clauses = splitPiperClauses(normalizedText, rate).flatMap(decomposeNumericLapClause);
    const rateStr = rate.toFixed(2);
    const allCached =
      clauses.length > 0 &&
      clauses.every((c) => this.clauseCache.has(`${desc.voiceId}:${rateStr}:${c.text}`));

    // Fast path: if every clause token (pilot name + whole number + decimal number) is already in
    // RAM clauseCache, stitch immediately in <0.5 ms without awaiting ensureVoiceSession or Worker!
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

    const segClips: Array<{ pcm: Float32Array; tightAfter: boolean; pauseAfterMs: number }> = [];
    let sampleRate = loaded?.config.audio.sample_rate || 22050;
    for (let i = 0; i < clauses.length; i++) {
      const c = clauses[i];
      const prevTight = i > 0 && Boolean(clauses[i - 1].tightWordJoin);
      const nextTight = i < clauses.length - 1 && Boolean(c.tightWordJoin);
      const isFirst = i === 0;
      const isFinal = i === clauses.length - 1;
      const res = allCached
        ? this.clauseCache.get(`${desc.voiceId}:${rateStr}:${c.text}`)!
        : await this.synthesizeSingleClausePcm(c.text, desc, loaded!, rate);
      sampleRate = res.sampleRate;
      const padL = isFirst ? 0.008 : prevTight ? 0.014 : 0.02;
      const padR = nextTight ? 0.016 : 0.028;
      segClips.push({
        pcm: trimPiperClauseEdges(res.pcm, sampleRate, true, !isFinal, padL, padR),
        tightAfter: nextTight,
        pauseAfterMs: isFinal ? 0 : c.pauseAfterMs,
      });
    }

    const tailPad = Math.round(sampleRate * 0.025);
    const xfadeSamples = Math.max(2, Math.round(sampleRate * 0.006));
    let totalLen = tailPad;
    for (let i = 0; i < segClips.length; i++) {
      const seg = segClips[i];
      totalLen += seg.pcm.length;
      if (seg.tightAfter && i + 1 < segClips.length) {
        const overlap = Math.min(xfadeSamples, seg.pcm.length >> 2, segClips[i + 1].pcm.length >> 2);
        totalLen -= overlap;
      } else if (seg.pauseAfterMs > 0) {
        const netMs = Math.max(0, seg.pauseAfterMs - 48);
        totalLen += Math.round(sampleRate * (netMs / 1000));
      }
    }

    const out = new Float32Array(Math.max(1, totalLen));
    let offset = 0;
    for (let i = 0; i < segClips.length; i++) {
      const seg = segClips[i];
      const prevTight = i > 0 && segClips[i - 1].tightAfter;
      if (prevTight) {
        const overlap = Math.min(xfadeSamples, segClips[i - 1].pcm.length >> 2, seg.pcm.length >> 2);
        offset -= overlap;
        for (let f = 0; f < overlap; f++) {
          const w = f / overlap;
          out[offset + f] = out[offset + f] * (1 - w) + seg.pcm[f] * w;
        }
        out.set(seg.pcm.subarray(overlap), offset + overlap);
        offset += seg.pcm.length;
      } else {
        out.set(seg.pcm, offset);
        offset += seg.pcm.length;
      }
      if (!seg.tightAfter && seg.pauseAfterMs > 0) {
        const netMs = Math.max(0, seg.pauseAfterMs - 48);
        offset += Math.round(sampleRate * (netMs / 1000));
      }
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
