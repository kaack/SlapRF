export interface SweepPilotChannel {
  index: number;
  code: string;
  freqMhz: number;
  visitsDbm: [number, number, number, number, number];
  minPass: number;
  maxPass: number;
  packedDbm: number;
}

export interface SweepVisitSlot {
  visitIndex: number; // 0..19
  passIndex: number; // 0..4
  stepInPass: number; // 0..3
  pilotIndex: number; // 0..3
  fromPilotIndex: number | null;
  isTurnaround: boolean;
  hopStartMs: number;
  sampleStartMs: number;
  endMs: number;
  readingDbm: number;
  outlierKind: "min" | "max" | null;
}

export const SWEEP_TOTAL_MS = 7.0;
export const SAMPLES_PER_VISIT = 512;
export const PASS_COUNT = 5;
const FREQ_MIN_MHZ = 5618;
const FREQ_MAX_MHZ = 5957;
const FREQ_STEP_MHZ = 3;
const COLOR_MIN_DBM = -95;
const COLOR_MAX_DBM = -48;
const RACEBAND_MHZ = [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917];
const TRIM_START_MS = 6.18;
const LEAVE_START_MS = 6.66;
const PLAYBACK_DURATION_SEC = 19.0;

export const SWEEP_PILOTS: SweepPilotChannel[] = [
  {
    index: 0,
    code: "R1",
    freqMhz: 5658,
    visitsDbm: [-55.0, -54.0, -51.5, -54.5, -58.5],
    minPass: 4,
    maxPass: 2,
    packedDbm: -54.5,
  },
  {
    index: 1,
    code: "R3",
    freqMhz: 5732,
    visitsDbm: [-64.0, -86.5, -63.0, -62.0, -60.0],
    minPass: 1,
    maxPass: 4,
    packedDbm: -63.0,
  },
  {
    index: 2,
    code: "R6",
    freqMhz: 5843,
    visitsDbm: [-74.5, -70.5, -75.0, -74.0, -81.5],
    minPass: 4,
    maxPass: 1,
    packedDbm: -74.5,
  },
  {
    index: 3,
    code: "R8",
    freqMhz: 5917,
    visitsDbm: [-89.5, -83.5, -82.5, -79.5, -83.0],
    minPass: 0,
    maxPass: 3,
    packedDbm: -83.0,
  },
];

const PASS_STARTS_MS = [0.25, 1.46, 2.67, 3.88, 5.09];
const STEP_SLOT_MS = 0.235;
const HOP_DURATION_MS = 0.08;

function buildSweepVisits(): SweepVisitSlot[] {
  const out: SweepVisitSlot[] = [];
  let prevPilot: number | null = null;
  let visitIndex = 0;

  for (let p = 0; p < PASS_COUNT; p++) {
    const passStart = PASS_STARTS_MS[p];
    const reverse = (p & 1) === 1;
    for (let s = 0; s < SWEEP_PILOTS.length; s++) {
      const pilotIndex = reverse ? SWEEP_PILOTS.length - 1 - s : s;
      const pilot = SWEEP_PILOTS[pilotIndex];
      const slotStart = Number((passStart + s * STEP_SLOT_MS).toFixed(3));
      const isTurnaround = prevPilot === pilotIndex;
      const hopStartMs = slotStart;
      const sampleStartMs = isTurnaround
        ? slotStart
        : Number((slotStart + HOP_DURATION_MS).toFixed(3));
      const endMs = Number((slotStart + (isTurnaround ? 0.155 : STEP_SLOT_MS)).toFixed(3));
      const outlierKind =
        pilot.minPass === p ? "min" : pilot.maxPass === p ? "max" : null;

      out.push({
        visitIndex,
        passIndex: p,
        stepInPass: s,
        pilotIndex,
        fromPilotIndex: prevPilot,
        isTurnaround,
        hopStartMs,
        sampleStartMs,
        endMs,
        readingDbm: pilot.visitsDbm[p],
        outlierKind,
      });

      prevPilot = pilotIndex;
      visitIndex++;
    }
  }
  return out;
}

export const SWEEP_VISITS: SweepVisitSlot[] = buildSweepVisits();

/**
 * Pass 1..5 visual band boundaries (`PASS_COUNT + 1` timestamps):
 * - Top of Pass 1 sits cleanly above R1's first box (`0.14 ms`).
 * - Each inter-pass divider (`1..4`) sits at the exact midpoint between Pass `p`'s last box center
 *   and Pass `p + 1`'s first (turnaround) box center on R8 or R1.
 * - Bottom of Pass 5 meets `TRIM_START_MS`.
 */
const PASS_OVERLAY_BOUNDS_MS: number[] = (() => {
  const bounds: number[] = [0.14];
  for (let p = 1; p < PASS_COUNT; p++) {
    const prevLast = SWEEP_VISITS[p * SWEEP_PILOTS.length - 1];
    const curFirst = SWEEP_VISITS[p * SWEEP_PILOTS.length];
    const prevCenter = (prevLast.sampleStartMs + prevLast.endMs) * 0.5;
    const curCenter = (curFirst.sampleStartMs + curFirst.endMs) * 0.5;
    bounds.push(Number(((prevCenter + curCenter) * 0.5).toFixed(4)));
  }
  bounds.push(TRIM_START_MS);
  return bounds;
})();

/** Ordered navigation stops for `< Prev` / `Next >`, hitting every yellow PLL tune hop and every green sample capture. */
export const SWEEP_STEP_STOPS_MS: number[] = (() => {
  const stops: number[] = [0.11];
  for (const v of SWEEP_VISITS) {
    if (!v.isTurnaround) {
      stops.push(Number(((v.hopStartMs + v.sampleStartMs) * 0.5).toFixed(4)));
    }
    stops.push(Number(((v.sampleStartMs + v.endMs) * 0.5).toFixed(4)));
  }
  stops.push(6.42);
  return stops;
})();

export interface SweepInstantState {
  tMs: number;
  phase: "enter" | "hop" | "sample" | "hold" | "trim" | "leave";
  activeVisit: SweepVisitSlot | null;
  tunedFreqMhz: number | null;
  sampleProgress: number; // 0..1 inside active 512-sample window
  capturedSamples: number; // 0..512 inside active window
  liveRunningDbm: number | null; // running averaged dBm converging to v.readingDbm as N -> 512
  badgeText: string;
  badgeTone: "ok" | "slap" | "tune" | "med" | "";
  detailText: string;
}

export function evaluateSweepState(rawMs: number): SweepInstantState {
  const tMs = Math.max(0, Math.min(SWEEP_TOTAL_MS, rawMs));

  if (tMs < PASS_STARTS_MS[0]) {
    return {
      tMs,
      phase: "enter",
      activeVisit: null,
      tunedFreqMhz: 5785,
      sampleProgress: 0,
      capturedSamples: 0,
      liveRunningDbm: null,
      badgeText: "Enter 5.8 GHz (0.00-0.25 ms)",
      badgeTone: "",
      detailText:
        "Shuts off the 2.4 GHz transmitter, enables the 80 MS/s ADC decimation filter, and locks fixed receiver gain near the Raceband midpoint (5785 MHz).",
    };
  }

  if (tMs >= LEAVE_START_MS) {
    return {
      tMs,
      phase: "leave",
      activeVisit: null,
      tunedFreqMhz: null,
      sampleProgress: 0,
      capturedSamples: 0,
      liveRunningDbm: null,
      badgeText: "Return to 2.4 GHz (6.66-7.00 ms)",
      badgeTone: "",
      detailText:
        "Hands gain control back to automatic Wi-Fi/BLE AGC and retunes the radio to 2.4 GHz ahead of the 7.00 ms Spoke TDMA sync beacon.",
    };
  }

  if (tMs >= TRIM_START_MS) {
    return {
      tMs,
      phase: "trim",
      activeVisit: null,
      tunedFreqMhz: SWEEP_PILOTS[3].freqMhz,
      sampleProgress: 0,
      capturedSamples: 0,
      liveRunningDbm: null,
      badgeText: "Trim Outliers & Pack 4 Bytes (6.18-6.66 ms)",
      badgeTone: "med",
      detailText:
        "Drops each pilot's highest and lowest outlier visits (such as R3's -86.5 dBm digital packet gap), averages the middle 3 visits, and packs 1 byte (0.5 dB) per pilot.",
    };
  }

  for (let i = 0; i < SWEEP_VISITS.length; i++) {
    const v = SWEEP_VISITS[i];
    const pilot = SWEEP_PILOTS[v.pilotIndex];
    const dirLabel = (v.passIndex & 1) === 0 ? "Left -> Right" : "Right -> Left";

    if (!v.isTurnaround && tMs >= v.hopStartMs && tMs < v.sampleStartMs) {
      const u = Math.max(
        0,
        Math.min(1, (tMs - v.hopStartMs) / Math.max(0.001, v.sampleStartMs - v.hopStartMs))
      );
      const ease = u * u * (3 - 2 * u);
      const fromMhz =
        v.fromPilotIndex !== null ? SWEEP_PILOTS[v.fromPilotIndex].freqMhz : 5785;
      const interpMhz = fromMhz + (pilot.freqMhz - fromMhz) * ease;
      const fromLabel =
        v.fromPilotIndex !== null
          ? `${SWEEP_PILOTS[v.fromPilotIndex].code} (${fromMhz} MHz)`
          : "5785 MHz midpoint";
      const deltaMhz = Math.abs(pilot.freqMhz - fromMhz);
      const hopDetail =
        v.fromPilotIndex === null
          ? `Initial PLL tune: retunes the 5.8 GHz analog synthesizer ${deltaMhz} MHz from the ${fromLabel} to ${pilot.code} and waits for VCO lock before Pass 1 begins.`
          : `Pass ${v.passIndex + 1}/5 (${dirLabel}): retunes the 5.8 GHz analog synthesizer ${deltaMhz} MHz from ${fromLabel} to ${pilot.code} and waits for VCO lock.`;
      return {
        tMs,
        phase: "hop",
        activeVisit: v,
        tunedFreqMhz: interpMhz,
        sampleProgress: 0,
        capturedSamples: 0,
        liveRunningDbm: null,
        badgeText: `PLL Tune -> ${pilot.code} ${pilot.freqMhz} MHz (~68 us)`,
        badgeTone: "tune",
        detailText: hopDetail,
      };
    }

    if (tMs >= v.sampleStartMs && tMs <= v.endMs) {
      const rawProg = (tMs - v.sampleStartMs) / Math.max(0.001, v.endMs - v.sampleStartMs);
      const sampleProgress = Math.max(0, Math.min(1, rawProg));
      const capturedSamples =
        sampleProgress >= 0.96
          ? SAMPLES_PER_VISIT
          : Math.min(
              SAMPLES_PER_VISIT,
              Math.max(32, Math.round((sampleProgress * SAMPLES_PER_VISIT) / 32) * 32)
            );
      // Running DFT block average converges onto v.readingDbm as N climbs from 32 -> 512 samples
      const damping = sampleProgress >= 0.94 ? 0 : Math.pow(1 - sampleProgress, 1.15);
      const osc = Math.sin(sampleProgress * 28 + v.visitIndex * 2.1) * 2.9;
      const liveRunningDbm = Number((v.readingDbm + damping * osc).toFixed(1));

      if (v.isTurnaround) {
        return {
          tMs,
          phase: "sample",
          activeVisit: v,
          tunedFreqMhz: pilot.freqMhz,
          sampleProgress,
          capturedSamples,
          liveRunningDbm,
          badgeText: `${pilot.code} (${pilot.freqMhz} MHz) · 0 us Bounce · ${capturedSamples}/${SAMPLES_PER_VISIT} Samples`,
          badgeTone: "ok",
          detailText: `Pass ${v.passIndex + 1}/5 bounce on ${pilot.code}: 0 us PLL hop; streaming & averaging ${capturedSamples} of 512 raw 80 MS/s I/Q samples into ${liveRunningDbm.toFixed(1)} dBm.`,
        };
      }
      if (v.pilotIndex === 1 && v.passIndex === 1) {
        return {
          tMs,
          phase: "sample",
          activeVisit: v,
          tunedFreqMhz: pilot.freqMhz,
          sampleProgress,
          capturedSamples,
          liveRunningDbm,
          badgeText: `${pilot.code} (${pilot.freqMhz} MHz) · ${capturedSamples}/${SAMPLES_PER_VISIT} Samples · Packet Gap`,
          badgeTone: "ok",
          detailText: `Digital VTX inter-packet silence gap on R3: averaging ${capturedSamples}/512 samples near the noise floor (${liveRunningDbm.toFixed(1)} dBm), which outlier trimming will discard.`,
        };
      }
      return {
        tMs,
        phase: "sample",
        activeVisit: v,
        tunedFreqMhz: pilot.freqMhz,
        sampleProgress,
        capturedSamples,
        liveRunningDbm,
        badgeText: `${pilot.code} (${pilot.freqMhz} MHz) · Pass ${v.passIndex + 1}/5 · ${capturedSamples}/${SAMPLES_PER_VISIT} Samples`,
        badgeTone: "ok",
        detailText: `Streaming ${capturedSamples} of 512 contiguous 80 MS/s I/Q samples (64 DFT blocks) on ${pilot.code} and averaging in-band power -> ${liveRunningDbm.toFixed(1)} dBm.`,
      };
    }

    const next = SWEEP_VISITS[i + 1];
    const gapEnd = next ? next.hopStartMs : TRIM_START_MS;
    if (tMs > v.endMs && tMs < gapEnd) {
      return {
        tMs,
        phase: "hold",
        activeVisit: v,
        tunedFreqMhz: pilot.freqMhz,
        sampleProgress: 1,
        capturedSamples: SAMPLES_PER_VISIT,
        liveRunningDbm: v.readingDbm,
        badgeText: `Hold on ${pilot.code} (${pilot.freqMhz} MHz) · Turnaround`,
        badgeTone: "",
        detailText: `Paces ~180 us on ${pilot.code} before reversing sweep direction for Pass ${v.passIndex + 2}/5 so visits stay spread >= 0.8 ms apart across the 7 ms window.`,
      };
    }
  }

  return {
    tMs,
    phase: "trim",
    activeVisit: null,
    tunedFreqMhz: SWEEP_PILOTS[3].freqMhz,
    sampleProgress: 0,
    capturedSamples: 0,
    liveRunningDbm: null,
    badgeText: "Trim Outliers & Pack 4 Bytes",
    badgeTone: "med",
    detailText:
      "Drops each pilot's highest and lowest outlier visits, averages the middle 3 visits, and packs 1 byte (0.5 dB steps) per pilot.",
  };
}

function hash2d(ix: number, iy: number): number {
  let n = (ix * 374761393 + iy * 668265263) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5;
}

/** Smooth 0..1 gate for sharp digital VTX packet burst ON/OFF edges (~35 us rise/fall). */
function burstWindow(tMs: number, startMs: number, endMs: number, edgeMs = 0.04): number {
  if (tMs <= startMs - edgeMs || tMs >= endMs + edgeMs) return 0;
  const rise = Math.min(1, Math.max(0, (tMs - (startMs - edgeMs)) / (2 * edgeMs)));
  const fall = Math.min(1, Math.max(0, (endMs + edgeMs - tMs) / (2 * edgeMs)));
  return Math.min(rise, fall);
}

/**
 * Realistic sub-millisecond VTX channel power inside a 7 ms window:
 * - Digital packet VTXs (R3, R8): intermittent high-power OFDM packet bursts separated by complete
 *   inter-packet TX-off gaps (~0.4-0.7 ms down to -92 dBm noise floor).
 * - Continuous VTXs (R1, R6): ~0.8 ms carbon-prop blade multipath modulation (25k RPM 3-blade = 1,250 Hz),
 *   63.5 us video scanline bursts, and brief constructive/destructive multipath spikes/notches.
 */
function realisticPilotDbmAt(pilotIdx: number, tMs: number, iy: number): number {
  const rowJitter = hash2d(pilotIdx * 97 + 13, iy) * 1.6;

  if (pilotIdx === 0) {
    // R1 (5658 MHz, -54.5 dBm): strong carrier with ~0.82 ms 3-blade prop modulation + hot multipath crest at 2.75 ms (-51.5) + blade shadow fade at 5.18 ms (-58.5)
    const propRipple =
      1.9 * Math.sin(((2 * Math.PI) / 0.84) * (tMs - 0.25)) +
      0.8 * Math.cos(((2 * Math.PI) / 0.31) * tMs);
    const flare = 3.8 * Math.exp(-Math.pow((tMs - 2.76) / 0.16, 2));
    const shadowDip = -4.8 * Math.exp(-Math.pow((tMs - 5.22) / 0.14, 2));
    // Brief 110 us HDZero frame blanking gaps at 1.92 ms and 4.42 ms (between R1's visits!)
    const blanking =
      (1 - 0.85 * burstWindow(tMs, 1.88, 1.99, 0.02)) *
      (1 - 0.85 * burstWindow(tMs, 4.38, 4.49, 0.02));
    const activeDbm = -54.6 + propRipple + flare + shadowDip + rowJitter;
    return -91.5 + (activeDbm - -91.5) * blanking;
  }

  if (pilotIdx === 1) {
    // R3 (5732 MHz, -63.0 dBm, Digital DJI O3/O4 packet TDD):
    // Distinct OFDM packet bursts separated by complete TX-off uplink/guard gaps!
    // Notice 1.68..2.30 ms is a dead gap -> Pass 2 at ~2.12 ms hits it (-86.5 dBm)!
    const onMask = Math.max(
      burstWindow(tMs, 0.0, 1.56, 0.035),
      burstWindow(tMs, 2.34, 3.55, 0.035),
      burstWindow(tMs, 3.92, 4.78, 0.035),
      burstWindow(tMs, 5.18, 6.85, 0.035)
    );
    if (onMask <= 0.02) {
      return -91.8 + rowJitter;
    }
    const preambleBoost = 3.2 * Math.exp(-Math.pow((tMs - 5.42) / 0.15, 2));
    const symbolRipple = 1.4 * Math.sin(tMs * 29.0) + rowJitter;
    const burstDbm = -63.0 + preambleBoost + symbolRipple;
    return -91.5 + (burstDbm - -91.5) * onMask;
  }

  if (pilotIdx === 2) {
    // R6 (5843 MHz, -74.5 dBm, Analog FM VTX): 63.5 us NTSC horizontal sync striations + ~0.76 ms prop-wash + deep Rayleigh multipath null around 5.68 ms (-81.5)
    const propWash = 2.4 * Math.sin(((2 * Math.PI) / 0.76) * (tMs + 0.12));
    const syncStriation = (iy % 3 === 0 ? -2.2 : 0.7) + rowJitter;
    const crest = 4.2 * Math.exp(-Math.pow((tMs - 1.72) / 0.15, 2));
    const deepNull = -7.8 * Math.exp(-Math.pow((tMs - 5.68) / 0.16, 2));
    return -74.5 + propWash + syncStriation + crest + deepNull;
  }

  // R8 (5917 MHz, -83.0 dBm, Distant Walksnail packet VTX): intermittent packets fading in & out of -92 dBm noise floor
  // Gap at 0.78..1.24 ms -> Pass 1 at ~1.05 ms lands in the gap (-89.5 dBm)!
  const onMask = Math.max(
    burstWindow(tMs, 0.05, 0.7, 0.04),
    burstWindow(tMs, 1.28, 2.45, 0.04),
    burstWindow(tMs, 2.95, 4.35, 0.04),
    burstWindow(tMs, 4.95, 6.6, 0.04)
  );
  if (onMask <= 0.02) {
    return -92.0 + rowJitter;
  }
  const crest = 3.6 * Math.exp(-Math.pow((tMs - 3.96) / 0.18, 2));
  const burstDbm = -83.0 + crest + 1.5 * Math.cos(tMs * 21.0) + rowJitter;
  return -91.8 + (burstDbm - -91.8) * onMask;
}

/**
 * Synthesize one 5.8 GHz spectrum scan bin using `DebugView`'s Gaussian VTX skirt (`sigma = 6.8 MHz`)
 * combined with realistic sub-millisecond packet bursts and prop-blade multipath modulation.
 */
function debugStyleScanDbmAt(mhz: number, tMs: number, ix: number, iy: number): number {
  const baseFloor = -92;
  let powerDbm = baseFloor + hash2d(ix, iy) * 3.2;

  for (let i = 0; i < SWEEP_PILOTS.length; i++) {
    const p = SWEEP_PILOTS[i];
    const df = Math.abs(mhz - p.freqMhz);
    if (df <= 28) {
      const peakDbm = realisticPilotDbmAt(i, tMs, iy);
      if (peakDbm <= baseFloor + 1.2) continue;
      const sigma = 6.8;
      const skirt = Math.exp(-(df * df) / (2 * sigma * sigma));
      const subCarrierTex = hash2d(ix * 3 + i * 31, iy) * 2.1;
      const lobeDbm = baseFloor + (peakDbm - baseFloor) * skirt + subCarrierTex;
      if (lobeDbm > powerDbm) {
        powerDbm = lobeDbm;
      }
    }
  }

  // Intermittent short 20 MHz 5 GHz Wi-Fi UNII-3 OFDM packet burst around 5795 MHz (t = 3.15..3.55 ms)
  const wifiBurst = burstWindow(tMs, 3.12, 3.56, 0.03);
  if (wifiBurst > 0.05 && Math.abs(mhz - 5795) <= 11) {
    const wEdge = Math.exp(-Math.pow(Math.abs(mhz - 5795) / 9.5, 4));
    const wDbm = -92 + (-75 - -92) * wifiBurst * wEdge + hash2d(ix + 71, iy) * 3.0;
    if (wDbm > powerDbm) powerDbm = wDbm;
  }

  return Math.max(-100, Math.min(-35, powerDbm));
}

/**
 * Exact 5-stop Light & Dark perceptual waterfall LUT from `dbmToRgb` in `web/src/views/debug/charts.ts`:
 * - Dark:  #0b0c0f -> #172554 -> #0891b2 -> #d4ff3a -> #ffffff
 * - Light: #eef2f7 -> #93c5fd -> #2563eb -> #7c3aed -> #c2410c
 */
function debugWaterfallDbmToRgb(
  dbm: number,
  isLight: boolean,
  minDbm = COLOR_MIN_DBM,
  maxDbm = COLOR_MAX_DBM
): [number, number, number] {
  const span = Math.max(4, maxDbm - minDbm);
  const t = Math.max(0, Math.min(1, (dbm - minDbm) / span));
  const stops: Array<[number, number, number, number]> = isLight
    ? [
        [0.0, 238, 242, 247],
        [0.28, 147, 197, 253],
        [0.55, 37, 99, 235],
        [0.82, 124, 58, 237],
        [1.0, 194, 65, 12],
      ]
    : [
        [0.0, 11, 12, 15],
        [0.28, 23, 37, 84],
        [0.55, 8, 145, 178],
        [0.82, 212, 255, 58],
        [1.0, 255, 255, 255],
      ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, r0, g0, b0] = stops[i];
    const [t1, r1, g1, b1] = stops[i + 1];
    if (t <= t1) {
      const u = (t - t0) / Math.max(1e-6, t1 - t0);
      return [
        Math.round(r0 + (r1 - r0) * u),
        Math.round(g0 + (g1 - g0) * u),
        Math.round(b0 + (b1 - b0) * u),
      ];
    }
  }
  return isLight ? [194, 65, 12] : [255, 255, 255];
}

const PLAY_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>`;
const PAUSE_SVG = `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="4" width="5" height="16" rx="1"></rect><rect x="14" y="4" width="5" height="16" rx="1"></rect></svg>`;

export interface SweepPingPongChartOptions {
  title?: string;
  initialMs?: number;
}

interface HitBox {
  visitIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export class SweepPingPongChart {
  private readonly host: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly playBtn: HTMLButtonElement;
  private readonly readoutEl: HTMLElement;
  private readonly badgeEl: HTMLElement;
  private readonly descEl: HTMLElement;
  private readonly pilotCardEls: HTMLElement[];

  private wfBuffer: HTMLCanvasElement | null = null;
  private wfBufferIsLight: boolean | null = null;

  private currentMs: number;
  private playing = false;
  private scrubbing = false;
  private stepBurstTargetMs: number | null = null;
  private rafId: number | null = null;
  private lastFrameTs: number | null = null;
  private endHoldSec = 0;
  private hitBoxes: HitBox[] = [];
  private wfTop = 124;
  private wfBottom = 706;

  constructor(host: HTMLElement, opts: SweepPingPongChartOptions = {}) {
    this.host = host;
    this.host.classList.add("doc-dsp-chart", "doc-radio-chart", "doc-sweep-chart", "not-prose");
    this.currentMs = opts.initialMs ?? 2.12;

    const title = opts.title || "4-Pilot Heat: Inside One 7.0 ms 5.8 GHz Sweep";

    const pilotCardsHtml = SWEEP_PILOTS.map(
      (p) => `
      <div class="doc-sweep-pilot-card" data-sweep-pilot="${p.index}">
        <div class="doc-sweep-pilot-head">
          <span class="doc-sweep-pilot-code">${p.code}</span>
          <span class="doc-sweep-pilot-count" data-sweep-pilot-count="${p.index}"></span>
        </div>
        <div class="doc-sweep-pilot-visits" data-sweep-pilot-visits="${p.index}"></div>
      </div>`
    ).join("");

    this.host.innerHTML = `
      <div class="doc-dsp-card">
        <div class="doc-dsp-header">
          <div class="doc-dsp-title-wrap">
            <span class="doc-dsp-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
              </svg>
            </span>
            <span class="doc-dsp-title"></span>
          </div>
          <div class="doc-dsp-readout doc-radio-readout" data-sweep-readout></div>
        </div>
        <div class="doc-dsp-toolbar doc-radio-toolbar doc-sweep-toolbar">
          <div class="doc-sweep-controls" role="group" aria-label="Sweep playback controls">
            <button type="button" class="doc-sweep-play-btn" data-sweep-play aria-pressed="false">
              <span class="doc-sweep-play-icon" data-sweep-play-icon>${PLAY_SVG}</span>
              <span data-sweep-play-label>Play</span>
            </button>
            <button type="button" class="doc-sweep-step-btn" data-sweep-prev title="Previous tune or sample step" aria-label="Previous tune or sample step">&lsaquo; Prev</button>
            <button type="button" class="doc-sweep-step-btn" data-sweep-next title="Next tune or sample step" aria-label="Next tune or sample step">Next &rsaquo;</button>
          </div>
          <div class="doc-radio-legend" aria-label="Sweep activity legend">
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-tune"></span><span>PLL Tune (~68 us)</span></span>
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-zp"></span><span>512-Sample Measurement</span></span>
          </div>
        </div>
        <div class="doc-sweep-stage">
          <canvas class="doc-sweep-canvas" data-sweep-canvas aria-label="Animated 7 ms 4-pilot horizontal ping-pong 5.8 GHz waterfall"></canvas>
        </div>
        <div class="doc-dsp-stats doc-radio-stats doc-sweep-stats">
          <div class="doc-dsp-stat-box is-headless">
            <div class="doc-dsp-stat-head">
              <span class="doc-dsp-stat-badge" data-sweep-badge></span>
            </div>
            <div class="doc-dsp-stat-desc" data-sweep-desc></div>
          </div>
          <div class="doc-sweep-pilot-grid" data-sweep-pilots>
            ${pilotCardsHtml}
          </div>
        </div>
      </div>
    `;

    this.host.querySelector<HTMLElement>(".doc-dsp-title")!.textContent = title;
    this.canvas = this.host.querySelector<HTMLCanvasElement>("[data-sweep-canvas]")!;
    this.ctx = this.canvas.getContext("2d")!;
    this.playBtn = this.host.querySelector<HTMLButtonElement>("[data-sweep-play]")!;
    this.readoutEl = this.host.querySelector<HTMLElement>("[data-sweep-readout]")!;
    this.badgeEl = this.host.querySelector<HTMLElement>("[data-sweep-badge]")!;
    this.descEl = this.host.querySelector<HTMLElement>("[data-sweep-desc]")!;
    this.pilotCardEls = SWEEP_PILOTS.map(
      (p) => this.host.querySelector<HTMLElement>(`[data-sweep-pilot="${p.index}"]`)!
    );

    this.bindEvents();
    this.syncUi();
  }

  public setTimeMs(tMs: number): void {
    this.cancelStepBurst();
    this.currentMs = Math.max(0, Math.min(SWEEP_TOTAL_MS, tMs));
    this.syncUi();
  }

  private cancelStepBurst(): void {
    this.stepBurstTargetMs = null;
    if (!this.playing && this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private startStepBurst(v: SweepVisitSlot): void {
    this.currentMs = Number((v.sampleStartMs + 0.008).toFixed(4));
    this.stepBurstTargetMs = Number((v.endMs - 0.002).toFixed(4));
    this.lastFrameTs = null;
    this.scheduleTick();
  }

  public togglePlay(force?: boolean): void {
    const next = force !== undefined ? force : !this.playing;
    this.stepBurstTargetMs = null;
    if (next === this.playing) return;
    if (next && this.currentMs >= SWEEP_TOTAL_MS - 0.02) {
      this.currentMs = 0;
    }
    this.playing = next;
    this.lastFrameTs = null;
    this.endHoldSec = 0;
    this.syncPlayButton();
    if (this.playing) {
      this.scheduleTick();
    } else if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.syncUi();
  }

  private syncPlayButton(): void {
    const iconEl = this.host.querySelector<HTMLElement>("[data-sweep-play-icon]")!;
    const labelEl = this.host.querySelector<HTMLElement>("[data-sweep-play-label]")!;
    iconEl.innerHTML = this.playing ? PAUSE_SVG : PLAY_SVG;
    labelEl.textContent = this.playing ? "Pause" : "Play";
    this.playBtn.classList.toggle("is-playing", this.playing);
    this.playBtn.setAttribute("aria-pressed", this.playing ? "true" : "false");
  }

  private scheduleTick(): void {
    const activeBurst = !this.playing && this.stepBurstTargetMs !== null;
    if ((!this.playing && !activeBurst) || this.rafId !== null) return;
    this.rafId = requestAnimationFrame((ts) => {
      this.rafId = null;
      const inStepBurst = !this.playing && this.stepBurstTargetMs !== null;
      if (!this.playing && !inStepBurst) return;

      if (this.lastFrameTs !== null) {
        const dtSec = Math.min(0.08, Math.max(0, (ts - this.lastFrameTs) / 1000));
        if (inStepBurst && this.stepBurstTargetMs !== null) {
          // Single-box Next/Prev burst (~1.05s to stream & average 32 -> 512 samples)
          const nextMs = this.currentMs + dtSec * 0.165;
          if (nextMs >= this.stepBurstTargetMs) {
            this.currentMs = this.stepBurstTargetMs;
            this.stepBurstTargetMs = null;
            this.lastFrameTs = null;
            this.syncUi();
            return;
          }
          this.currentMs = nextMs;
        } else if (this.currentMs >= SWEEP_TOTAL_MS) {
          this.endHoldSec += dtSec;
          if (this.endHoldSec >= 2.4) {
            this.currentMs = 0;
            this.endHoldSec = 0;
          }
        } else {
          // Event-paced slow-motion: glide ~0.88s across each 68 us PLL retune, dwell ~1.48s
          // inside each 512-sample box so the flashing sample blocks & live averaging are crystal-clear,
          // and move briskly across inter-pass turnaround holds.
          const curPhase = evaluateSweepState(this.currentMs).phase;
          const msPerSec =
            curPhase === "hop"
              ? 0.096
              : curPhase === "sample"
                ? 0.115
                : 0.52;
          const nextMs = this.currentMs + dtSec * msPerSec;
          if (nextMs >= SWEEP_TOTAL_MS) {
            this.currentMs = SWEEP_TOTAL_MS;
            this.endHoldSec = 0;
          } else {
            this.currentMs = nextMs;
          }
        }
      }
      this.lastFrameTs = ts;
      this.syncUi();
      this.scheduleTick();
    });
  }

  private stepVisit(delta: -1 | 1): void {
    // If a single-box burst was mid-stream, treat current position as that stop's center so a rapid click advances cleanly
    if (this.stepBurstTargetMs !== null) {
      const activeV = SWEEP_VISITS.find(
        (v) => this.currentMs >= v.sampleStartMs && this.currentMs <= v.endMs
      );
      if (activeV) {
        this.currentMs = Number(((activeV.sampleStartMs + activeV.endMs) * 0.5).toFixed(4));
      }
    }
    this.cancelStepBurst();
    this.togglePlay(false);

    const stops = SWEEP_STEP_STOPS_MS;
    const eps = 0.012;
    let targetStop: number;
    if (delta > 0) {
      const next = stops.find((c) => c > this.currentMs + eps);
      targetStop = next !== undefined ? next : stops[0];
    } else {
      let prev: number | undefined;
      for (let i = stops.length - 1; i >= 0; i--) {
        if (stops[i] < this.currentMs - eps) {
          prev = stops[i];
          break;
        }
      }
      targetStop = prev !== undefined ? prev : stops[stops.length - 1];
    }

    const landedVisit = SWEEP_VISITS.find(
      (v) => targetStop >= v.sampleStartMs && targetStop <= v.endMs
    );
    if (landedVisit) {
      this.startStepBurst(landedVisit);
    } else {
      this.currentMs = targetStop;
    }
    this.syncUi();
  }

  private ensureWaterfallBuffer(isLight: boolean): HTMLCanvasElement {
    if (this.wfBuffer && this.wfBufferIsLight === isLight) {
      return this.wfBuffer;
    }
    const bins = Math.floor((FREQ_MAX_MHZ - FREQ_MIN_MHZ) / FREQ_STEP_MHZ) + 1;
    const rows = 210;
    const buf = document.createElement("canvas");
    buf.width = bins;
    buf.height = rows;
    const bctx = buf.getContext("2d")!;
    const img = bctx.createImageData(bins, rows);
    const data = img.data;

    for (let r = 0; r < rows; r++) {
      const tMs = (r / Math.max(1, rows - 1)) * SWEEP_TOTAL_MS;
      for (let b = 0; b < bins; b++) {
        const mhz = FREQ_MIN_MHZ + b * FREQ_STEP_MHZ;
        const dbm = debugStyleScanDbmAt(mhz, tMs, b, r);
        const [cr, cg, cb] = debugWaterfallDbmToRgb(dbm, isLight);
        const off = (r * bins + b) * 4;
        data[off] = cr;
        data[off + 1] = cg;
        data[off + 2] = cb;
        data[off + 3] = 255;
      }
    }
    bctx.putImageData(img, 0, 0);
    this.wfBuffer = buf;
    this.wfBufferIsLight = isLight;
    return buf;
  }

  private bindEvents(): void {
    this.playBtn.addEventListener("click", () => this.togglePlay());
    this.host
      .querySelector<HTMLButtonElement>("[data-sweep-prev]")!
      .addEventListener("click", () => this.stepVisit(-1));
    this.host
      .querySelector<HTMLButtonElement>("[data-sweep-next]")!
      .addEventListener("click", () => this.stepVisit(1));

    const clientToTime = (clientX: number, clientY: number, snapVisit: boolean) => {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.height <= 0) return;
      const lx = clientX - rect.left;
      const ly = clientY - rect.top;

      if (snapVisit) {
        for (const hb of this.hitBoxes) {
          if (lx >= hb.x - 4 && lx <= hb.x + hb.w + 4 && ly >= hb.y - 4 && ly <= hb.y + hb.h + 4) {
            const v = SWEEP_VISITS[hb.visitIndex];
            this.startStepBurst(v);
            this.syncUi();
            return;
          }
        }
      }

      this.cancelStepBurst();

      if (ly > this.wfBottom + 6) return; // Ignore clicks on the bottom dBm scale bar
      const spanH = Math.max(1, this.wfBottom - this.wfTop);
      const rel = Math.max(0, Math.min(1, (ly - this.wfTop) / spanH));
      this.currentMs = rel * SWEEP_TOTAL_MS;
      this.syncUi();
    };

    this.canvas.addEventListener("pointerdown", (e) => {
      this.togglePlay(false);
      this.scrubbing = true;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch (_) {
        // Synthetic pointer events in tests may omit active pointerId
      }
      clientToTime(e.clientX, e.clientY, true);
    });

    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.scrubbing) return;
      clientToTime(e.clientX, e.clientY, false);
    });

    const endScrub = () => {
      this.scrubbing = false;
    };
    this.canvas.addEventListener("pointerup", endScrub);
    this.canvas.addEventListener("pointercancel", endScrub);

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => this.drawCanvas(evaluateSweepState(this.currentMs)));
      ro.observe(this.canvas);
    }

    if (typeof MutationObserver !== "undefined") {
      const mo = new MutationObserver(() => this.drawCanvas(evaluateSweepState(this.currentMs)));
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    }

    if (typeof IntersectionObserver !== "undefined") {
      const io = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting && this.playing) {
            this.togglePlay(false);
          }
        }
      });
      io.observe(this.host);
    }
  }

  private syncUi(): void {
    const state = evaluateSweepState(this.currentMs);
    this.readoutEl.textContent = `${state.tMs.toFixed(2)} ms / 7.00 ms`;
    this.badgeEl.textContent = state.badgeText;
    this.badgeEl.dataset.tone = state.badgeTone;
    this.descEl.textContent = state.detailText;

    const trimmedDone = state.tMs >= TRIM_START_MS;
    const activePilotIdx =
      state.activeVisit && (state.phase === "sample" || state.phase === "hop")
        ? state.activeVisit.pilotIndex
        : -1;

    for (const p of SWEEP_PILOTS) {
      const cardEl = this.pilotCardEls[p.index];
      cardEl.classList.toggle("is-active", p.index === activePilotIdx);
      const countEl = this.host.querySelector<HTMLElement>(`[data-sweep-pilot-count="${p.index}"]`)!;
      const visitsEl = this.host.querySelector<HTMLElement>(`[data-sweep-pilot-visits="${p.index}"]`)!;

      let doneVisits = 0;
      let partialSamples = 0;
      const pillsHtml: string[] = [];
      for (let pass = 0; pass < PASS_COUNT; pass++) {
        const v = SWEEP_VISITS.find((item) => item.pilotIndex === p.index && item.passIndex === pass)!;
        const isDone = state.tMs >= v.endMs;
        const isSampling = state.tMs >= v.sampleStartMs && state.tMs < v.endMs;
        if (isDone) doneVisits++;

        if (isDone) {
          const isTrimmed = trimmedDone && v.outlierKind !== null;
          pillsHtml.push(
            `<span class="doc-sweep-vchip is-done${isTrimmed ? " is-trimmed" : ""}" title="${v.readingDbm.toFixed(1)} dBm">${Math.round(v.readingDbm)}</span>`
          );
        } else if (isSampling) {
          partialSamples = state.capturedSamples;
          const liveDisp = Math.round(state.liveRunningDbm ?? v.readingDbm);
          pillsHtml.push(`<span class="doc-sweep-vchip is-sampling">${liveDisp}</span>`);
        } else {
          pillsHtml.push(`<span class="doc-sweep-vchip is-pending">&middot;</span>`);
        }
      }

      if (trimmedDone) {
        countEl.textContent = `${p.packedDbm.toFixed(1)} dBm`;
        countEl.classList.add("is-packed");
      } else {
        const totalSamples = doneVisits * SAMPLES_PER_VISIT + partialSamples;
        countEl.textContent = `${totalSamples.toLocaleString()} / 2,560`;
        countEl.classList.remove("is-packed");
      }
      visitsEl.innerHTML = pillsHtml.join("");
    }

    this.drawCanvas(state);
  }

  private drawCanvas(state: SweepInstantState): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || 640));
    const cssH = Math.max(680, Math.round(rect.height || 764));
    const dpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
    const pxW = Math.round(cssW * dpr);
    const pxH = Math.round(cssH * dpr);
    if (this.canvas.width !== pxW || this.canvas.height !== pxH) {
      this.canvas.width = pxW;
      this.canvas.height = pxH;
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const isDark = document.documentElement.classList.contains("dark");
    const isLight = !isDark;
    const compact = cssW < 540;
    const padL = compact ? 44 : 52;
    const padR = compact ? 64 : 80;
    const plotW = Math.max(140, cssW - padL - padR);

    const headerTop = 4;
    const specTop = 38;
    const specH = 72;
    const specBottom = specTop + specH;
    const wfTop = specBottom + 14;
    const scaleReserveH = 52; // Dedicated bottom axis space for full-width Waterfall dBm Colorbar Scale
    const wfBottom = cssH - scaleReserveH;
    const wfH = Math.max(460, wfBottom - wfTop);

    this.wfTop = wfTop;
    this.wfBottom = wfBottom;

    const xAtMhz = (mhz: number) =>
      padL + ((mhz - FREQ_MIN_MHZ) / (FREQ_MAX_MHZ - FREQ_MIN_MHZ)) * plotW;
    const yAtMs = (ms: number) => wfTop + (ms / SWEEP_TOTAL_MS) * wfH;

    const textStrong = isDark ? "#f1f5f9" : "#0f172a";
    const textMuted = isDark ? "#94a3b8" : "#64748b";
    const tuneAmber = isDark ? "#fbbf24" : "#d97706";
    const emeraldSolid = isDark ? "#34d399" : "#059669";
    const isRetuning = state.phase === "hop" || state.phase === "enter";
    const dialNeedleColor = isRetuning
      ? isLight
        ? "rgba(217, 119, 6, 0.9)"
        : "rgba(251, 191, 36, 0.92)"
      : isLight
        ? "rgba(5, 150, 105, 0.85)"
        : "rgba(52, 211, 153, 0.88)";
    const chartBg = isLight ? "#eef2f7" : "#0b0c0f";
    const chartBorder = isLight ? "rgba(148, 163, 184, 0.35)" : "rgba(148, 163, 184, 0.24)";

    const activePilotIdx =
      state.activeVisit && (state.phase === "sample" || state.phase === "hold")
        ? state.activeVisit.pilotIndex
        : -1;
    const hopTargetIdx =
      state.activeVisit && state.phase === "hop" ? state.activeVisit.pilotIndex : -1;

    // 1. Top X-Axis Active Pilot Channel Headers (R1 5658 .. R8 5917)
    for (const p of SWEEP_PILOTS) {
      const cx = xAtMhz(p.freqMhz);
      const isSample = p.index === activePilotIdx;
      const isHopTarget = p.index === hopTargetIdx;
      ctx.textAlign = "center";
      ctx.font = `700 ${compact ? 11.5 : 13}px "Plus Jakarta Sans", "Inter", sans-serif`;
      ctx.fillStyle = isSample ? emeraldSolid : isHopTarget ? tuneAmber : textStrong;
      ctx.fillText(p.code, cx, headerTop + 12);

      ctx.font = `500 ${compact ? 9.5 : 10.5}px "JetBrains Mono", monospace`;
      ctx.fillStyle = textMuted;
      ctx.fillText(compact ? `${p.freqMhz}` : `${p.freqMhz} MHz`, cx, headerTop + 26);
    }

    // 2. Top Spectrum Scan Strip (instantaneous slice at state.tMs — watch packet bursts pop ON/OFF!)
    ctx.save();
    this.roundRect(ctx, padL, specTop, plotW, specH, 7);
    ctx.fillStyle = chartBg;
    ctx.fill();
    ctx.clip();

    ctx.strokeStyle = isLight ? "rgba(148, 163, 184, 0.28)" : "rgba(148, 163, 184, 0.14)";
    ctx.lineWidth = 1;
    for (const dbmTick of [-85, -70, -55]) {
      const gy = specBottom - ((dbmTick - -96) / 50) * specH;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = isLight ? "rgba(37, 99, 235, 0.22)" : "rgba(212, 255, 58, 0.22)";
    for (const rf of RACEBAND_MHZ) {
      const rx = Math.round(xAtMhz(rf)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(rx, specTop);
      ctx.lineTo(rx, specBottom);
      ctx.stroke();
    }
    ctx.restore();

    const bins = Math.floor((FREQ_MAX_MHZ - FREQ_MIN_MHZ) / FREQ_STEP_MHZ) + 1;
    const rowSlice = Math.round((state.tMs / SWEEP_TOTAL_MS) * 209);
    ctx.beginPath();
    for (let b = 0; b < bins; b++) {
      const mhz = FREQ_MIN_MHZ + b * FREQ_STEP_MHZ;
      const dbm = debugStyleScanDbmAt(mhz, state.tMs, b, rowSlice);
      const sx = xAtMhz(mhz);
      const sy = specBottom - 4 - Math.max(0, Math.min(1, (dbm - -96) / 48)) * (specH - 10);
      if (b === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = isLight ? "#2563eb" : "#d4ff3a";
    ctx.lineWidth = 1.75;
    ctx.lineJoin = "round";
    ctx.stroke();

    const boxW = compact ? 48 : 58;
    const dialNeedleStartY = specBottom - 1;
    const hasReachedFirstR1 =
      SWEEP_VISITS.length > 0 && state.tMs >= SWEEP_VISITS[0].sampleStartMs;
    if (state.tunedFreqMhz !== null) {
      const tx = xAtMhz(state.tunedFreqMhz);
      const tuneStroke = isRetuning ? tuneAmber : emeraldSolid;
      const tuneFill = isRetuning
        ? isLight
          ? "rgba(245, 158, 11, 0.14)"
          : "rgba(251, 191, 36, 0.18)"
        : isLight
          ? "rgba(16, 185, 129, 0.16)"
          : "rgba(52, 211, 153, 0.2)";
      ctx.fillStyle = tuneFill;
      ctx.fillRect(tx - boxW * 0.5, specTop + 1, boxW, specH - 2);
      ctx.strokeStyle = tuneStroke;
      ctx.lineWidth = 1.8;
      ctx.strokeRect(tx - boxW * 0.5, specTop + 1, boxW, specH - 2);

      if (hasReachedFirstR1 && state.activeVisit) {
        const goingRight = (state.activeVisit.passIndex & 1) === 0;
        this.drawDirectionArrow(
          ctx,
          tx,
          specTop + 11,
          compact ? 16 : 20,
          goingRight ? "right" : "left",
          tuneStroke,
          2.1
        );
      }
    }
    ctx.restore();

    if (!isLight) {
      ctx.save();
      this.roundRect(ctx, padL, specTop, plotW, specH, 7);
      ctx.strokeStyle = chartBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // Start the vertical dashed tuner needle at the bottom edge of the top-bar rectangle and extend down into the waterfall
    if (state.tunedFreqMhz !== null) {
      const tx = xAtMhz(state.tunedFreqMhz);
      if (tx >= padL && tx <= padL + plotW) {
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = dialNeedleColor;
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.moveTo(tx, dialNeedleStartY);
        ctx.lineTo(tx, wfTop);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.textAlign = "right";
    ctx.font = `500 10px "JetBrains Mono", monospace`;
    ctx.fillStyle = textMuted;
    ctx.fillText("-55", padL - 6, specTop + 14);
    ctx.fillText("-92", padL - 6, specBottom - 4);

    // 3. Main 0.0 -> 7.0 ms Waterfall Stage
    const wfBuf = this.ensureWaterfallBuffer(isLight);
    const revealedY = yAtMs(state.tMs);

    ctx.save();
    this.roundRect(ctx, padL, wfTop, plotW, wfH, 8);
    ctx.fillStyle = chartBg;
    ctx.fill();
    ctx.clip();

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(wfBuf, padL, wfTop, plotW, wfH);
    ctx.imageSmoothingEnabled = true;

    if (revealedY < wfBottom) {
      ctx.fillStyle = isLight ? "rgba(238, 242, 247, 0.48)" : "rgba(11, 12, 15, 0.5)";
      ctx.fillRect(padL, revealedY, plotW, wfBottom - revealedY);
    }

    // Horizontal Pass 1..5 Band Overlays & Boundary Dividers centered cleanly between turnaround boxes
    let activePassIdx = -1;
    if (
      state.tMs >= PASS_OVERLAY_BOUNDS_MS[0] &&
      state.tMs < PASS_OVERLAY_BOUNDS_MS[PASS_COUNT]
    ) {
      for (let p = 0; p < PASS_COUNT; p++) {
        if (state.tMs >= PASS_OVERLAY_BOUNDS_MS[p] && state.tMs < PASS_OVERLAY_BOUNDS_MS[p + 1]) {
          activePassIdx = p;
          break;
        }
      }
    }

    for (let p = 0; p < PASS_COUNT; p++) {
      const py0 = yAtMs(PASS_OVERLAY_BOUNDS_MS[p]);
      const py1 = yAtMs(PASS_OVERLAY_BOUNDS_MS[p + 1]);
      const ph = py1 - py0;

      if (p === activePassIdx) {
        ctx.fillStyle = isLight
          ? "rgba(15, 23, 42, 0.065)"
          : "rgba(255, 255, 255, 0.055)";
        ctx.fillRect(padL, py0, plotW, ph);

        // Neutral gray active-pass indicator bar along the right inner edge
        ctx.fillStyle = isLight ? "#64748b" : "#94a3b8";
        ctx.fillRect(padL + plotW - 3.5, py0 + 1, 3.5, Math.max(2, ph - 2));
      }

      // Pass boundary divider line across the full waterfall
      ctx.save();
      ctx.strokeStyle =
        p === activePassIdx || p - 1 === activePassIdx
          ? isLight
            ? "rgba(15, 23, 42, 0.32)"
            : "rgba(226, 232, 240, 0.34)"
          : isLight
            ? "rgba(15, 23, 42, 0.16)"
            : "rgba(226, 232, 240, 0.16)";
      ctx.lineWidth = p === activePassIdx || p - 1 === activePassIdx ? 1.4 : 1.0;
      ctx.beginPath();
      ctx.moveTo(padL, Math.round(py0) + 0.5);
      ctx.lineTo(padL + plotW, Math.round(py0) + 0.5);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = isLight ? "rgba(37, 99, 235, 0.2)" : "rgba(212, 255, 58, 0.22)";
    ctx.lineWidth = 1;
    for (const rf of RACEBAND_MHZ) {
      const rx = Math.round(xAtMhz(rf)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(rx, wfTop);
      ctx.lineTo(rx, wfBottom);
      ctx.stroke();
    }
    ctx.restore();

    const trimY = yAtMs(TRIM_START_MS);
    ctx.fillStyle = isLight ? "rgba(224, 242, 254, 0.8)" : "rgba(8, 16, 30, 0.8)";
    ctx.fillRect(padL, trimY, plotW, wfBottom - trimY);
    ctx.strokeStyle = isLight ? "rgba(2, 132, 199, 0.35)" : "rgba(56, 189, 248, 0.38)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(padL, trimY);
    ctx.lineTo(padL + plotW, trimY);
    ctx.stroke();

    // 4. Subtle Smooth Cubic S-Spline Trajectory Connecting All 20 Measurement Hubs (with rounded ping-pong U-turns)
    const boxHalfW = (compact ? 48 : 58) * 0.5;
    const uTurnBow = compact ? 13 : 18;
    const entryX = xAtMhz(5785);
    const entryY = yAtMs(PASS_STARTS_MS[0]);

    interface SplineSegment {
      draw: () => void;
      drawTraversed: (tMs: number, curTx: number | null) => void;
    }
    const splineSegments: SplineSegment[] = [];

    if (SWEEP_VISITS.length > 0) {
      const firstV = SWEEP_VISITS[0];
      const firstCx = xAtMhz(SWEEP_PILOTS[firstV.pilotIndex].freqMhz);
      const firstCy = yAtMs((firstV.sampleStartMs + firstV.endMs) * 0.5);
      const firstTopY = firstCy - 12;
      const drawEntryStem = (yEnd: number) => {
        ctx.moveTo(entryX, yAtMs(0));
        ctx.lineTo(entryX, yEnd);
      };
      const drawEntryCurve = () => {
        ctx.moveTo(entryX, entryY);
        ctx.bezierCurveTo(
          entryX,
          entryY + Math.max(8, (firstTopY - entryY) * 0.8),
          firstCx,
          firstTopY - Math.max(8, (firstTopY - entryY) * 0.6),
          firstCx,
          firstTopY
        );
      };
      splineSegments.push({
        draw: () => {
          drawEntryStem(entryY);
          drawEntryCurve();
        },
        drawTraversed: (tMs, curTx) => {
          if (tMs <= 0) return;
          ctx.beginPath();
          drawEntryStem(Math.min(revealedY, entryY));
          ctx.stroke();

          if (tMs <= firstV.hopStartMs) return;
          if (tMs >= firstV.sampleStartMs || curTx === null) {
            ctx.beginPath();
            drawEntryCurve();
            ctx.stroke();
          } else {
            ctx.save();
            ctx.beginPath();
            ctx.rect(curTx, wfTop, Math.max(0, padL + plotW - curTx), wfH);
            ctx.clip();
            ctx.beginPath();
            drawEntryCurve();
            ctx.stroke();
            ctx.restore();
          }
        },
      });

      for (let i = 0; i < SWEEP_VISITS.length - 1; i++) {
        const va = SWEEP_VISITS[i];
        const vb = SWEEP_VISITS[i + 1];
        const ax = xAtMhz(SWEEP_PILOTS[va.pilotIndex].freqMhz);
        const ay = yAtMs((va.sampleStartMs + va.endMs) * 0.5);
        const bx = xAtMhz(SWEEP_PILOTS[vb.pilotIndex].freqMhz);
        const by = yAtMs((vb.sampleStartMs + vb.endMs) * 0.5);

        if (vb.isTurnaround) {
          // Smooth rounded ping-pong U-turn around the outer side of R8 (right) or R1 (left)
          const turnRight = va.pilotIndex === SWEEP_PILOTS.length - 1;
          const sideX = turnRight ? ax + boxHalfW : ax - boxHalfW;
          const ctrlX = turnRight ? sideX + uTurnBow : sideX - uTurnBow;
          const drawUTurn = () => {
            ctx.moveTo(sideX, ay);
            ctx.bezierCurveTo(ctrlX, ay, ctrlX, by, sideX, by);
          };
          splineSegments.push({
            draw: drawUTurn,
            drawTraversed: (tMs) => {
              if (tMs <= va.endMs) return;
              if (tMs >= vb.sampleStartMs) {
                ctx.beginPath();
                drawUTurn();
                ctx.stroke();
              } else {
                const prog = (tMs - va.endMs) / Math.max(0.001, vb.sampleStartMs - va.endMs);
                const clipBottom = ay + prog * (by - ay);
                ctx.save();
                ctx.beginPath();
                ctx.rect(padL, ay - 2, plotW, Math.max(0, clipBottom - (ay - 2)));
                ctx.clip();
                ctx.beginPath();
                drawUTurn();
                ctx.stroke();
                ctx.restore();
              }
            },
          });
        } else {
          // Smooth horizontal-tangent cubic S-spline whose yellow tip tracks curTx (the vertical dashed tuning line)
          const goingRight = bx > ax;
          const x0 = goingRight ? ax + boxHalfW : ax - boxHalfW;
          const x1 = goingRight ? bx - boxHalfW : bx + boxHalfW;
          const spanX = (x1 - x0) * 0.55;
          const drawHopSpline = (extendToTargetCenter: boolean) => {
            ctx.moveTo(x0, ay);
            ctx.bezierCurveTo(x0 + spanX, ay, x1 - spanX, by, x1, by);
            if (extendToTargetCenter) {
              ctx.lineTo(bx, by);
            }
          };
          splineSegments.push({
            draw: () => drawHopSpline(false),
            drawTraversed: (tMs, curTx) => {
              if (tMs <= vb.hopStartMs) return;
              if (tMs >= vb.sampleStartMs || curTx === null) {
                ctx.beginPath();
                drawHopSpline(false);
                ctx.stroke();
              } else {
                ctx.save();
                ctx.beginPath();
                if (goingRight) {
                  ctx.rect(padL, wfTop, Math.max(0, curTx - padL), wfH);
                } else {
                  ctx.rect(curTx, wfTop, Math.max(0, padL + plotW - curTx), wfH);
                }
                ctx.clip();
                ctx.beginPath();
                drawHopSpline(true);
                ctx.stroke();
                ctx.restore();
              }
            },
          });
        }
      }
    }

    const traceAllSpline = () => {
      ctx.beginPath();
      for (const seg of splineSegments) {
        seg.draw();
      }
    };

    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = isLight ? "rgba(100, 116, 139, 0.25)" : "rgba(148, 163, 184, 0.23)";
    ctx.lineWidth = 1.3;
    traceAllSpline();
    ctx.stroke();
    ctx.restore();

    if (state.tMs > 0) {
      const curTx = state.tunedFreqMhz !== null ? xAtMhz(state.tunedFreqMhz) : null;
      ctx.save();
      ctx.strokeStyle = isLight ? "rgba(217, 119, 6, 0.78)" : "rgba(251, 191, 36, 0.72)";
      ctx.lineWidth = 1.75;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      for (const seg of splineSegments) {
        seg.drawTraversed(state.tMs, curTx);
      }
      ctx.restore();
    }

    // Vertical Dashed Radio-Dial Tuning Needle (amber while tuning, green once locked on channel)
    if (state.tunedFreqMhz !== null) {
      const tx = xAtMhz(state.tunedFreqMhz);
      ctx.save();
      ctx.setLineDash([6, 4]);
      ctx.lineDashOffset = -((wfTop - dialNeedleStartY) % 10);
      ctx.strokeStyle = dialNeedleColor;
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(tx, wfTop);
      ctx.lineTo(tx, wfBottom);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Uniform Single Measurement Boxes
    const trimmedDone = state.tMs >= TRIM_START_MS;
    const cellW = compact ? 48 : 58;
    const cellH = 24;
    this.hitBoxes = [];

    for (const v of SWEEP_VISITS) {
      const pilot = SWEEP_PILOTS[v.pilotIndex];
      const cx = xAtMhz(pilot.freqMhz);
      const cy = yAtMs((v.sampleStartMs + v.endMs) * 0.5);
      const bx = cx - cellW * 0.5;
      const by = cy - cellH * 0.5;

      this.hitBoxes.push({ visitIndex: v.visitIndex, x: bx, y: by, w: cellW, h: cellH });

      const isDone = state.tMs >= v.endMs;
      const isSampling = state.tMs >= v.sampleStartMs && state.tMs < v.endMs;
      const isTrimmed = trimmedDone && v.outlierKind !== null;

      ctx.save();
      this.roundRect(ctx, bx, by, cellW, cellH, 5.5);

      if (isSampling) {
        const prog = Math.max(0.06, Math.min(1, state.sampleProgress));

        // Unfilled base + smooth left-to-right 0..512 sample accumulation fill
        ctx.save();
        this.roundRect(ctx, bx, by, cellW, cellH, 5.5);
        ctx.fillStyle = isLight ? "rgba(248, 250, 252, 0.92)" : "rgba(11, 22, 20, 0.88)";
        ctx.fill();
        ctx.clip();

        const fillW = cellW * prog;
        ctx.fillStyle = isLight ? "rgba(167, 243, 208, 0.9)" : "rgba(6, 95, 70, 0.86)";
        ctx.fillRect(bx, by, fillW, cellH);

        if (prog < 0.99) {
          ctx.strokeStyle = isLight ? "rgba(5, 150, 105, 0.55)" : "rgba(52, 211, 153, 0.65)";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(bx + fillW, by);
          ctx.lineTo(bx + fillW, by + cellH);
          ctx.stroke();
        }
        ctx.restore();

        this.roundRect(ctx, bx, by, cellW, cellH, 5.5);
        ctx.strokeStyle = isLight ? "#059669" : "#34d399";
        ctx.lineWidth = 1.9;
        ctx.stroke();

        const dispDbm = (state.liveRunningDbm ?? v.readingDbm).toFixed(1);
        ctx.font = `700 ${compact ? 10.5 : 11.5}px "JetBrains Mono", monospace`;
        ctx.textAlign = "center";
        ctx.fillStyle = isLight ? "#065f46" : "#ecfdf5";
        ctx.fillText(dispDbm, cx, cy + 4);
      } else if (isDone) {
        if (isTrimmed) {
          ctx.fillStyle = isLight ? "rgba(241, 245, 249, 0.88)" : "rgba(15, 23, 42, 0.78)";
          ctx.fill();
          ctx.strokeStyle = isLight ? "rgba(100, 116, 139, 0.45)" : "rgba(148, 163, 184, 0.36)";
          ctx.lineWidth = 1.2;
          ctx.stroke();

          ctx.font = `600 ${compact ? 10.5 : 11.5}px "JetBrains Mono", monospace`;
          ctx.textAlign = "center";
          ctx.fillStyle = isLight ? "#64748b" : "#94a3b8";
          ctx.fillText(v.readingDbm.toFixed(1), cx, cy + 4);

          ctx.strokeStyle = isLight ? "rgba(220, 38, 38, 0.78)" : "rgba(248, 113, 113, 0.85)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(bx + 7, cy);
          ctx.lineTo(bx + cellW - 7, cy);
          ctx.stroke();
        } else {
          ctx.fillStyle = isLight ? "rgba(236, 253, 245, 0.9)" : "rgba(6, 78, 59, 0.74)";
          ctx.fill();
          ctx.strokeStyle = isLight ? "#059669" : "#34d399";
          ctx.lineWidth = 1.5;
          ctx.stroke();

          ctx.font = `700 ${compact ? 10.5 : 11.5}px "JetBrains Mono", monospace`;
          ctx.textAlign = "center";
          ctx.fillStyle = isLight ? "#065f46" : "#ecfdf5";
          ctx.fillText(v.readingDbm.toFixed(1), cx, cy + 4);
        }
      } else {
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.24)" : "rgba(226, 232, 240, 0.25)";
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. Packed 1-byte output boxes in the bottom Trim & Pack band
    if (trimmedDone) {
      const packCy = (trimY + wfBottom) * 0.5;
      for (const p of SWEEP_PILOTS) {
        const cx = xAtMhz(p.freqMhz);
        ctx.save();
        this.roundRect(ctx, cx - cellW * 0.5, packCy - cellH * 0.5, cellW, cellH, 5.5);
        ctx.fillStyle = isLight ? "rgba(224, 242, 254, 0.95)" : "rgba(14, 165, 233, 0.26)";
        ctx.fill();
        ctx.strokeStyle = isLight ? "#0284c7" : "#38bdf8";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.font = `700 ${compact ? 10.5 : 11.5}px "JetBrains Mono", monospace`;
        ctx.textAlign = "center";
        ctx.fillStyle = isLight ? "#075985" : "#e0f2fe";
        ctx.fillText(p.packedDbm.toFixed(1), cx, packCy + 4);
        ctx.restore();
      }
    }

    // 7. Horizontal Playhead Scanline
    ctx.save();
    ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.55)" : "rgba(248, 250, 252, 0.72)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(padL, revealedY);
    ctx.lineTo(padL + plotW, revealedY);
    ctx.stroke();
    ctx.restore();

    ctx.restore(); // End waterfall clip

    if (!isLight) {
      ctx.save();
      this.roundRect(ctx, padL, wfTop, plotW, wfH, 8);
      ctx.strokeStyle = chartBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    // 8. Left Y-Axis Time Ticks (0 ms -> 7 ms) & Right Pass Direction Labels
    ctx.font = `500 10.5px "JetBrains Mono", monospace`;
    ctx.fillStyle = textMuted;
    ctx.textAlign = "right";
    for (let ms = 0; ms <= 7; ms++) {
      const ty = yAtMs(ms);
      const clampedY = Math.max(wfTop + 8, Math.min(wfBottom - 3, ty + 3.5));
      ctx.fillText(`${ms} ms`, padL - 7, clampedY);
    }

    const labelCenterX = padL + plotW + (padR * 0.5) + 2;
    ctx.textAlign = "center";
    for (let p = 0; p < PASS_COUNT; p++) {
      const pStart = PASS_OVERLAY_BOUNDS_MS[p];
      const pEnd = PASS_OVERLAY_BOUNDS_MS[p + 1];
      const my = (yAtMs(pStart) + yAtMs(pEnd)) * 0.5;
      const isCurrentPass = p === activePassIdx;

      ctx.font = `${isCurrentPass ? 700 : 600} ${compact ? 10.5 : 11.5}px "Inter", sans-serif`;
      ctx.fillStyle = isCurrentPass ? textStrong : textMuted;
      ctx.fillText(`Pass ${p + 1}`, labelCenterX, my + 4);
    }

    const trimMidY = (yAtMs(TRIM_START_MS) + wfBottom) * 0.5;
    ctx.font = `700 ${compact ? 10 : 11}px "Inter", sans-serif`;
    ctx.fillStyle = state.tMs >= TRIM_START_MS ? (isDark ? "#38bdf8" : "#0284c7") : textMuted;
    ctx.fillText(compact ? "Pack" : "Trim/Pack", labelCenterX, trimMidY + 3.5);

    // 9. Full-Width Bottom Waterfall dBm Colorbar Scale (-95 to -48 dBm)
    const barTop = wfBottom + 14;
    const barH = 11;
    const barGrad = ctx.createLinearGradient(padL, 0, padL + plotW, 0);
    if (isLight) {
      barGrad.addColorStop(0.0, "#eef2f7");
      barGrad.addColorStop(0.28, "#93c5fd");
      barGrad.addColorStop(0.55, "#2563eb");
      barGrad.addColorStop(0.82, "#7c3aed");
      barGrad.addColorStop(1.0, "#c2410c");
    } else {
      barGrad.addColorStop(0.0, "#0b0c0f");
      barGrad.addColorStop(0.28, "#172554");
      barGrad.addColorStop(0.55, "#0891b2");
      barGrad.addColorStop(0.82, "#d4ff3a");
      barGrad.addColorStop(1.0, "#ffffff");
    }

    ctx.save();
    this.roundRect(ctx, padL, barTop, plotW, barH, 5.5);
    ctx.fillStyle = barGrad;
    ctx.fill();
    ctx.strokeStyle = isLight ? "rgba(148, 163, 184, 0.45)" : "rgba(148, 163, 184, 0.32)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    const scaleTicks = compact ? [-95, -80, -65, -48] : [-95, -85, -75, -65, -55, -48];
    ctx.font = `500 ${compact ? 9.5 : 10}px "JetBrains Mono", monospace`;
    ctx.fillStyle = textMuted;
    for (let i = 0; i < scaleTicks.length; i++) {
      const dbmTick = scaleTicks[i];
      const u = (dbmTick - COLOR_MIN_DBM) / (COLOR_MAX_DBM - COLOR_MIN_DBM);
      const tx = padL + u * plotW;

      ctx.strokeStyle = isLight ? "rgba(100, 116, 139, 0.35)" : "rgba(148, 163, 184, 0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tx, barTop + barH);
      ctx.lineTo(tx, barTop + barH + 3.5);
      ctx.stroke();

      ctx.textAlign =
        i === 0 ? "left" : i === scaleTicks.length - 1 ? "right" : "center";
      const label =
        i === 0 || i === scaleTicks.length - 1 ? `${dbmTick} dBm` : `${dbmTick}`;
      ctx.fillText(label, tx, barTop + barH + 15);
    }

    ctx.restore();
  }

  private drawDirectionArrow(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    length: number,
    dir: "left" | "right",
    color: string,
    lineWidth: number
  ): void {
    const half = length * 0.5;
    const x0 = dir === "right" ? cx - half : cx + half;
    const xTip = dir === "right" ? cx + half : cx - half;
    const headLen = Math.min(7.5, length * 0.3);
    const headSign = dir === "right" ? -1 : 1;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.beginPath();
    ctx.moveTo(x0, cy);
    ctx.lineTo(xTip, cy);
    ctx.moveTo(xTip + headSign * headLen, cy - headLen * 0.72);
    ctx.lineTo(xTip, cy);
    ctx.lineTo(xTip + headSign * headLen, cy + headLen * 0.72);
    ctx.stroke();
    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
}
