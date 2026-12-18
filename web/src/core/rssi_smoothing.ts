import { TimerTelemetryFrame } from "../types/models";

export const DEFAULT_RSSI_SMOOTHING_PCT = 100;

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
 * Computes display-only RSSI values for `frames[from..to]` at `slot` for `smoothingPct` (0..100)
 * into `out[0 .. to - from]`, leaving crossing detection completely untouched:
 * - `0%`: raw unsmoothed 0.5 dBm hardware samples (`frame.rawRssi`)
 * - `1..99%`: scaled 2-pole asymmetric envelope + median window over `rawRssi`
 * - `100%`: full `ChannelDetector` smoothed envelope (`frame.rssi`)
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

  // Fast path 1: 100% (default) or non-SlapRF frames without rawRssi -> use precomputed `frame.rssi`.
  let anyRaw = false;
  if (pct < 100) {
    for (let i = to; i >= from; i--) {
      if (frames[i]?.rawRssi !== undefined) {
        anyRaw = true;
        break;
      }
    }
  }
  if (pct >= 100 || !anyRaw) {
    for (let i = from; i <= to; i++) {
      const v = frames[i]?.rssi[slot];
      out[i - from] = v !== undefined ? v : -127;
    }
    return { values: out, offset: from };
  }

  const warmStart = Math.max(0, from - WARMUP_FRAMES);

  // Fast path 2: 0% -> raw unsmoothed hardware RSSI samples.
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

  // Scaled causal median + 2-pole envelope filter matching `ChannelDetector.FilterSample` at 100%
  // and converging smoothly to `rawRssi` as `pct -> 0`.
  const scale = Math.pow(pct / 100, 1.6);
  const medWindowUs = 70_000 * scale;
  const useMedian = medWindowUs >= 15_000;
  const attackTauUs = Math.max(600, 14_000 * scale);
  const steadyTau1Us = Math.max(600, 45_000 * scale);
  const steadyTau2Us = Math.max(600, 35_000 * scale);
  const releaseTau1Us = Math.max(600, 85_000 * scale);
  const releaseTau2Us = Math.max(600, 40_000 * scale);

  const medTs = new Float64Array(9);
  const medValBuf = new Float32Array(9);
  const sortBuf = new Float32Array(9);
  let medCount = 0;

  let initialized = false;
  let stage1 = -92;
  let smoothed = -92;
  let prevTs = 0;
  let prevValid: number | null = null;

  for (let i = warmStart; i <= to; i++) {
    const fr = frames[i];
    if (!fr) {
      if (i >= from) out[i - from] = -127;
      continue;
    }
    const raw = cleanRawSample(fr, slot, prevValid);
    if (raw === undefined) {
      if (i >= from) out[i - from] = -127;
      continue;
    }
    const ts = fr.timestampUs;
    if (raw <= DISABLED_CUTOFF_DBM) {
      initialized = true;
      stage1 = raw;
      smoothed = raw;
      prevTs = ts;
      medCount = 0;
      if (i >= from) out[i - from] = raw;
      continue;
    }
    prevValid = raw;

    if (!initialized || smoothed <= DISABLED_CUTOFF_DBM || ts < prevTs || ts - prevTs > MAX_GAP_RESET_US) {
      initialized = true;
      stage1 = raw;
      smoothed = raw;
      prevTs = ts;
      medCount = 1;
      medTs[0] = ts;
      medValBuf[0] = raw;
      if (i >= from) out[i - from] = smoothed;
      continue;
    }

    let dtUs = ts - prevTs;
    prevTs = ts;
    if (dtUs < 1_000) dtUs = 1_000;

    let medVal = raw;
    if (useMedian) {
      let keepFrom = 0;
      while (keepFrom < medCount && ts > medTs[keepFrom] && ts - medTs[keepFrom] > medWindowUs) {
        keepFrom++;
      }
      if (keepFrom > 0) {
        for (let k = keepFrom; k < medCount; k++) {
          medTs[k - keepFrom] = medTs[k];
          medValBuf[k - keepFrom] = medValBuf[k];
        }
        medCount -= keepFrom;
      }
      if (medCount === 9) {
        for (let k = 1; k < 9; k++) {
          medTs[k - 1] = medTs[k];
          medValBuf[k - 1] = medValBuf[k];
        }
        medCount = 8;
      }
      medTs[medCount] = ts;
      medValBuf[medCount] = raw;
      medCount++;

      for (let k = 0; k < medCount; k++) {
        const v = medValBuf[k];
        let j = k;
        while (j > 0 && sortBuf[j - 1] > v) {
          sortBuf[j] = sortBuf[j - 1];
          j--;
        }
        sortBuf[j] = v;
      }
      if (medCount >= 5) {
        const trim = Math.floor(medCount / 4);
        const hi = medCount - trim;
        let sum = 0;
        for (let k = trim; k < hi; k++) sum += sortBuf[k];
        medVal = sum / (hi - trim);
      } else {
        const mid = Math.floor(medCount / 2);
        medVal = medCount % 2 === 1 ? sortBuf[mid] : 0.5 * (sortBuf[mid - 1] + sortBuf[mid]);
      }
    }

    const diff1 = medVal - stage1;
    let tau1 = steadyTau1Us;
    let tau2 = steadyTau2Us;
    if (diff1 > ASYMMETRY_BAND_DB) {
      tau1 = attackTauUs;
      tau2 = attackTauUs;
    } else if (diff1 < -ASYMMETRY_BAND_DB) {
      tau1 = releaseTau1Us;
      tau2 = releaseTau2Us;
    }
    const alpha1 = 1.0 - Math.exp(-dtUs / tau1);
    stage1 += alpha1 * (medVal - stage1);

    if (stage1 > smoothed + ASYMMETRY_BAND_DB) {
      tau2 = attackTauUs;
    }
    const alpha2 = 1.0 - Math.exp(-dtUs / tau2);
    smoothed += alpha2 * (stage1 - smoothed);

    if (i >= from) {
      out[i - from] = smoothed;
    }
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
  const pct = resolveRssiSmoothingPct(smoothingPct);
  if (pct >= 100 || frames[index].rawRssi === undefined) {
    return frames[index].rssi[slot];
  }
  const { values } = computeDisplayRssiSlice(frames, index, index, slot, pct);
  const v = values[0];
  return v <= -126.5 ? frames[index].rssi[slot] : v;
}
