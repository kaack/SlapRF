import { TimerTelemetryFrame } from "../types/models";

export const DEFAULT_RSSI_SMOOTHING_PCT = 50;

const DISABLED_CUTOFF_DBM = -125.0;
const MAX_GAP_RESET_US = 250_000;
const ASYMMETRY_BAND_DB = 2.5;
const WARMUP_FRAMES = 48;

export function resolveRssiSmoothingPct(pct?: number | null): number {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) {
    return DEFAULT_RSSI_SMOOTHING_PCT;
  }
  return Math.max(0, Math.min(100, Math.round(pct)));
}

export function formatRssiSmoothingReadout(pct: number): string {
  const p = resolveRssiSmoothingPct(pct);
  if (p <= 0) return "0% · Raw";
  if (p < 35) return `${p}% · Light`;
  if (p < 75) return `${p}% · Medium`;
  if (p < 100) return `${p}% · Smooth`;
  return "100% · Max";
}

function cleanRawSample(fr: TimerTelemetryFrame, slot: number, prevValid: number | null): number | undefined {
  const raw = fr.rawRssi?.[slot];
  const sm = fr.rssi[slot];
  if (raw === undefined) return sm;
  // Strip isolated single-tick Wi-Fi/BLE coexistence mute sentinels (-119..-125 dBm) on active channels.
  if (raw <= -118 && raw > DISABLED_CUTOFF_DBM && sm !== undefined && sm > -110) {
    return prevValid !== null ? prevValid : sm;
  }
  return raw;
}

/**
 * Computes zero-phase display-only RSSI values for `frames[from..to]` at `slot` for `smoothingPct`
 * (0..100) into `out[0 .. to - from]`, leaving crossing detection completely untouched:
 * - `0%`: raw unsmoothed 0.5 dBm hardware samples (`frame.rawRssi`)
 * - `1..100%` (when `rawRssi` is present): centered time-window trimmed mean + forward-backward
 *   (`filtfilt`) zero-phase EMA over `[from - WARMUP_FRAMES .. to + WARMUP_FRAMES]` so increasing
 *   visual smoothing never shifts pass peaks forward in time relative to crossings or reference timers
 * - fallback (frames without `rawRssi`): precomputed `frame.rssi`
 */
export function computeDisplayRssiSlice(
  frames: readonly TimerTelemetryFrame[],
  from: number,
  to: number,
  slot: number,
  smoothingPct: number,
  scratch?: Float32Array
): { values: Float32Array; offset: number } {
  const count = Math.max(0, to - from + 1);
  const out = scratch && scratch.length >= count ? scratch : new Float32Array(Math.max(64, count));
  if (count === 0) return { values: out, offset: from };

  const pct = resolveRssiSmoothingPct(smoothingPct);

  let anyRaw = false;
  for (let i = to; i >= from; i--) {
    if (frames[i]?.rawRssi !== undefined) {
      anyRaw = true;
      break;
    }
  }
  if (!anyRaw) {
    for (let i = from; i <= to; i++) {
      const v = frames[i]?.rssi[slot];
      out[i - from] = v !== undefined ? v : -127;
    }
    return { values: out, offset: from };
  }

  const warmStart = Math.max(0, from - WARMUP_FRAMES);
  const warmEnd = Math.min(frames.length - 1, to + WARMUP_FRAMES);

  // Fast path: 0% -> raw unsmoothed hardware RSSI samples.
  if (pct <= 0) {
    let prevValid: number | null = null;
    for (let i = warmStart; i <= to; i++) {
      const fr = frames[i];
      const v = fr ? cleanRawSample(fr, slot, prevValid) : undefined;
      if (v !== undefined && v > DISABLED_CUTOFF_DBM) {
        prevValid = v;
      }
      if (i >= from) {
        out[i - from] = v !== undefined ? v : -127;
      }
    }
    return { values: out, offset: from };
  }

  // Zero-phase centered trimmed-mean + forward-backward (filtfilt) smoother over `[warmStart..warmEnd]`
  // so peaks stay time-aligned with 0 ms phase lag at every smoothing level (1..100%).
  const scale = Math.pow(pct / 100, 1.5);
  const halfMedWindowUs = 35_000 * scale;
  const useMedian = halfMedWindowUs >= 8_000;
  const zpTauUs = Math.max(600, 42_000 * scale);

  const span = warmEnd - warmStart + 1;
  const rawBuf = new Float32Array(span);
  const tsBuf = new Float64Array(span);
  const validBuf = new Uint8Array(span);

  let prevValid: number | null = null;
  for (let i = warmStart; i <= warmEnd; i++) {
    const idx = i - warmStart;
    const fr = frames[i];
    if (!fr) {
      rawBuf[idx] = -127;
      continue;
    }
    tsBuf[idx] = fr.timestampUs;
    const raw = cleanRawSample(fr, slot, prevValid);
    if (raw === undefined || raw <= DISABLED_CUTOFF_DBM) {
      rawBuf[idx] = raw !== undefined ? raw : -127;
      continue;
    }
    prevValid = raw;
    rawBuf[idx] = raw;
    validBuf[idx] = 1;
  }

  const medOut = new Float32Array(span);
  const sortBuf = new Float32Array(13);
  for (let idx = 0; idx < span; idx++) {
    if (!validBuf[idx]) {
      medOut[idx] = rawBuf[idx];
      continue;
    }
    if (!useMedian) {
      medOut[idx] = rawBuf[idx];
      continue;
    }
    const centerTs = tsBuf[idx];
    let n = 0;
    // Collect centered symmetric neighbors within ±halfMedWindowUs without crossing telemetry gaps.
    let l = idx;
    while (l > 0 && validBuf[l - 1] && centerTs - tsBuf[l - 1] <= halfMedWindowUs && tsBuf[l] - tsBuf[l - 1] <= MAX_GAP_RESET_US && n < 6) {
      l--;
      n++;
    }
    let mCount = 0;
    for (let k = l; k <= idx && mCount < 13; k++) {
      sortBuf[mCount++] = rawBuf[k];
    }
    let r = idx;
    let rAdded = 0;
    while (r + 1 < span && validBuf[r + 1] && tsBuf[r + 1] - centerTs <= halfMedWindowUs && tsBuf[r + 1] - tsBuf[r] <= MAX_GAP_RESET_US && rAdded < 6 && mCount < 13) {
      r++;
      rAdded++;
      sortBuf[mCount++] = rawBuf[r];
    }
    // Insertion sort `mCount` samples (`<= 13`).
    for (let a = 1; a < mCount; a++) {
      const v = sortBuf[a];
      let b = a;
      while (b > 0 && sortBuf[b - 1] > v) {
        sortBuf[b] = sortBuf[b - 1];
        b--;
      }
      sortBuf[b] = v;
    }
    if (mCount >= 5) {
      const trim = Math.floor(mCount / 4);
      const hi = mCount - trim;
      let sum = 0;
      for (let k = trim; k < hi; k++) sum += sortBuf[k];
      medOut[idx] = sum / (hi - trim);
    } else {
      const mid = Math.floor(mCount / 2);
      medOut[idx] = mCount % 2 === 1 ? sortBuf[mid] : 0.5 * (sortBuf[mid - 1] + sortBuf[mid]);
    }
  }

  // Forward pass over contiguous valid segments.
  const fwd = new Float32Array(span);
  let segActive = false;
  let prevTs = 0;
  for (let idx = 0; idx < span; idx++) {
    if (!validBuf[idx]) {
      fwd[idx] = medOut[idx];
      segActive = false;
      continue;
    }
    const ts = tsBuf[idx];
    if (!segActive || ts < prevTs || ts - prevTs > MAX_GAP_RESET_US) {
      fwd[idx] = medOut[idx];
      segActive = true;
      prevTs = ts;
      continue;
    }
    const dtUs = Math.max(1_000, ts - prevTs);
    prevTs = ts;
    const alpha = 1.0 - Math.exp(-dtUs / zpTauUs);
    fwd[idx] = fwd[idx - 1] + alpha * (medOut[idx] - fwd[idx - 1]);
  }

  // Backward pass over contiguous valid segments cancels the forward filter's phase lag.
  const zp = new Float32Array(span);
  segActive = false;
  let nextTs = 0;
  for (let idx = span - 1; idx >= 0; idx--) {
    if (!validBuf[idx]) {
      zp[idx] = fwd[idx];
      segActive = false;
      continue;
    }
    const ts = tsBuf[idx];
    if (!segActive || nextTs < ts || nextTs - ts > MAX_GAP_RESET_US) {
      zp[idx] = fwd[idx];
      segActive = true;
      nextTs = ts;
      continue;
    }
    const dtUs = Math.max(1_000, nextTs - ts);
    nextTs = ts;
    const alpha = 1.0 - Math.exp(-dtUs / zpTauUs);
    zp[idx] = zp[idx + 1] + alpha * (fwd[idx] - zp[idx + 1]);
  }

  for (let i = from; i <= to; i++) {
    out[i - from] = zp[i - warmStart];
  }
  return { values: out, offset: from };
}

/** Evaluates display RSSI at a single frame index (used for hover tooltips & auto-Y bounds). */
export function displayRssiAtFrame(
  frames: readonly TimerTelemetryFrame[],
  index: number,
  slot: number,
  smoothingPct: number
): number | undefined {
  if (index < 0 || index >= frames.length) return undefined;
  if (frames[index].rawRssi === undefined) {
    return frames[index].rssi[slot];
  }
  const { values } = computeDisplayRssiSlice(frames, index, index, slot, smoothingPct);
  const v = values[0];
  return v <= -126.5 ? frames[index].rssi[slot] : v;
}
