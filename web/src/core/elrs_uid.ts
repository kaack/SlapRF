/**
 * ExpressLRS Backpack 6-byte UID derivation and formatting helpers.
 *
 * Matches ExpressLRS Backpack firmware (`Vrx_main.cpp` / `Tx_main.cpp`) and Go `internal/elrsosd`:
 *   UID = MD5(`-DMY_BINDING_PHRASE="` + phrase + `"`)[:6]
 *   UID[0] &= ~0x01  (IEEE 802.11 unicast MAC requirement for ESP-NOW)
 */

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

const MD5_K = (() => {
  const k = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }
  return k;
})();

function rotl32(x: number, n: number): number {
  return ((x << n) | (x >>> (32 - n))) >>> 0;
}

function md5Bytes(input: Uint8Array): Uint8Array {
  const bitLen = input.length * 8;
  const padLen = ((56 - ((input.length + 1) % 64)) + 64) % 64;
  const totalLen = input.length + 1 + padLen + 8;
  const buf = new Uint8Array(totalLen);
  buf.set(input, 0);
  buf[input.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(totalLen - 8, bitLen >>> 0, true);
  view.setUint32(totalLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const m = new Uint32Array(16);

  for (let off = 0; off < totalLen; off += 64) {
    for (let j = 0; j < 16; j++) {
      m[j] = view.getUint32(off + j * 4, true);
    }
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f = 0;
      let g = 0;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) % 16;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) % 16;
      }
      const sum = (a + (f >>> 0) + MD5_K[i] + m[g]) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + rotl32(sum, MD5_S[i])) >>> 0;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  const out = new Uint8Array(16);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, a0, true);
  outView.setUint32(4, b0, true);
  outView.setUint32(8, c0, true);
  outView.setUint32(12, d0, true);
  return out;
}

function bytesToUpperHex(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i++) {
    s += b[i].toString(16).toUpperCase().padStart(2, "0");
  }
  return s;
}

/** Computes the 32-character lowercase hex MD5 digest of `input` (matches `ESPLoader.flashMd5sum`). */
export function md5LowerHex(input: Uint8Array): string {
  const sum = md5Bytes(input);
  let s = "";
  for (let i = 0; i < sum.length; i++) {
    s += sum[i].toString(16).padStart(2, "0");
  }
  return s;
}

/** Derives the 12-character uppercase hex ExpressLRS UID for a binding phrase. */
export function deriveElrsUidHex(phrase: string): string {
  const raw = new TextEncoder().encode(`-DMY_BINDING_PHRASE="${phrase}"`);
  const sum = md5Bytes(raw).subarray(0, 6);
  sum[0] &= ~0x01;
  return bytesToUpperHex(sum);
}

function splitSixUidTokens(s: string): { tokens: string[]; sep: string } | null {
  const tokens: string[] = [];
  let sep = "";
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "," || c === ":" || c === "-" || c === " " || c === "\t") {
      const normSep = c === "\t" ? " " : c;
      if (!sep || (sep === " " && normSep !== " ")) {
        sep = normSep;
      }
      if (cur.length > 0) {
        tokens.push(cur);
        cur = "";
      }
      continue;
    }
    cur += c;
  }
  if (cur.length > 0) tokens.push(cur);
  if (!sep || tokens.length !== 6) return null;
  return { tokens, sep };
}

function parseSixTokenUid(s: string): string | null {
  const split = splitSixUidTokens(s);
  if (!split) return null;

  let has0x = false;
  let hasHexAlpha = false;
  let hasThreeDigits = false;
  let hasLeadingZero = false;
  let allTwoChars = true;

  const stripped: string[] = [];
  for (const tok of split.tokens) {
    let t = tok;
    if (t.startsWith("0x") || t.startsWith("0X")) {
      has0x = true;
      t = t.slice(2);
    }
    if (t.length === 0 || t.length > 3 || !/^[0-9a-fA-F]+$/.test(t)) {
      return null;
    }
    if (t.length !== 2) allTwoChars = false;
    if (t.length === 3) hasThreeDigits = true;
    if (t.length >= 2 && t[0] === "0") hasLeadingZero = true;
    if (/[a-fA-F]/.test(t)) hasHexAlpha = true;
    stripped.push(t);
  }

  let useHex = false;
  if (has0x || hasHexAlpha) {
    if (hasThreeDigits) return null;
    useHex = true;
  } else if (hasThreeDigits) {
    useHex = false;
  } else if (allTwoChars && (split.sep === ":" || split.sep === "-" || hasLeadingZero)) {
    useHex = true;
  }

  const base = useHex ? 16 : 10;
  const bytes = new Uint8Array(6);
  for (let i = 0; i < 6; i++) {
    const v = parseInt(stripped[i], base);
    if (!Number.isFinite(v) || v < 0 || v > 255) return null;
    bytes[i] = v;
  }
  bytes[0] &= ~0x01;
  return bytesToUpperHex(bytes);
}

/**
 * Parses a strict 6-byte UID (6 decimal/hex bytes separated by commas, colons, spaces, or hyphens —
 * such as HDZero Goggles `0,47,110,115,1,30` or `00:2F:6E:73:01:1E` — or 12 contiguous hex digits)
 * and clears multicast bit 0.
 */
export function parseElrsUidHex(raw: string): string | null {
  let s = raw.trim();
  if (!s) return "";
  const upper = s.toUpperCase();
  if (upper === "OFF" || upper === "CLEAR" || upper === "NONE") return "";
  if (upper.startsWith("UID:")) s = s.slice(4).trim();
  const six = parseSixTokenUid(s);
  if (six !== null) return six;
  if (s.startsWith("0x") || s.startsWith("0X")) s = s.slice(2);
  if (!/^[0-9a-fA-F]{12}$/.test(s)) return null;
  const bytes = new Uint8Array(6);
  for (let i = 0; i < 6; i++) {
    bytes[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  }
  bytes[0] &= ~0x01;
  return bytesToUpperHex(bytes);
}

function looksLikeContiguousUidHex(s: string): boolean {
  if (s.startsWith("0x") || s.startsWith("0X")) {
    return parseElrsUidHex(s) !== null;
  }
  if (s.length === 12 && /^[0-9a-fA-F]{12}$/.test(s)) {
    const hasDigit = /[0-9]/.test(s);
    const hasLower = /[a-f]/.test(s);
    return !hasLower || hasDigit;
  }
  return false;
}

/**
 * Parses either a 6-byte Bind UID in hex or decimal (`00:2F:6E:73:01:1E`, `0,47,110,115,1,30`,
 * `00 2F 6E 73 01 1E`, or `002F6E73011E`) or an ExpressLRS binding phrase, returning `{ uid, mode }`
 * where `uid` is 12-char uppercase hex (or `""` if blank).
 */
export function parseOrDeriveElrsUid(input: string): { uid: string; mode: "empty" | "uid" | "phrase" } {
  const s = input.trim();
  if (!s) return { uid: "", mode: "empty" };
  const upper = s.toUpperCase();
  if (upper === "OFF" || upper === "CLEAR" || upper === "NONE") {
    return { uid: "", mode: "empty" };
  }
  if (s.toLowerCase().startsWith("phrase:")) {
    const p = s.slice(7);
    return p ? { uid: deriveElrsUidHex(p), mode: "phrase" } : { uid: "", mode: "empty" };
  }
  if (s.toLowerCase().startsWith("uid:")) {
    const parsed = parseElrsUidHex(s);
    return parsed ? { uid: parsed, mode: "uid" } : { uid: "", mode: "empty" };
  }
  const six = parseSixTokenUid(s);
  if (six !== null) {
    return { uid: six, mode: "uid" };
  }
  if (looksLikeContiguousUidHex(s)) {
    const parsed = parseElrsUidHex(s);
    if (parsed) return { uid: parsed, mode: "uid" };
  }
  return { uid: deriveElrsUidHex(s), mode: "phrase" };
}

/** Formats a 12-char hex UID as `00:2F:6E:73:01:1E` for display. */
export function formatElrsUidColon(uid12: string | undefined | null): string {
  if (!uid12) return "";
  const norm = parseElrsUidHex(uid12);
  if (!norm || norm.length !== 12) return "";
  return `${norm.slice(0, 2)}:${norm.slice(2, 4)}:${norm.slice(4, 6)}:${norm.slice(6, 8)}:${norm.slice(8, 10)}:${norm.slice(10, 12)}`;
}

/** Formats a 12-char hex UID as comma-separated decimal bytes (`68,243,129,226,155,13`) for display. */
export function formatElrsUidDecimalCsv(uid12: string | undefined | null): string {
  if (!uid12) return "";
  const norm = parseElrsUidHex(uid12);
  if (!norm || norm.length !== 12) return "";
  const parts: number[] = [];
  for (let i = 0; i < 6; i++) {
    parts.push(parseInt(norm.slice(i * 2, i * 2 + 2), 16));
  }
  return parts.join(",");
}
