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
const TRIM_START_MS = 6.12;
const LEAVE_START_MS = 6.62;
const PLAYBACK_DURATION_SEC = 18.5; // Unhurried slow-motion so every yellow PLL hop and green sample capture is easy to follow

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
    visitsDbm: [-64.0, -68.5, -63.0, -62.0, -60.0],
    minPass: 1,
    maxPass: 4,
    packedDbm: -63.0,
  },
  {
    index: 2,
    code: "R6",
    freqMhz: 5843,
    visitsDbm: [-74.5, -71.0, -75.0, -74.0, -78.5],
    minPass: 4,
    maxPass: 1,
    packedDbm: -74.5,
  },
  {
    index: 3,
    code: "R8",
    freqMhz: 5917,
    visitsDbm: [-86.5, -83.5, -82.5, -79.5, -83.0],
    minPass: 0,
    maxPass: 3,
    packedDbm: -83.0,
  },
];

// Spread 5 passes cleanly across 0.24..6.04 ms with distinct inter-pass turnaround gaps so R8/R1 bounce pairs never crowd
const PASS_STARTS_MS = [0.24, 1.44, 2.64, 3.84, 5.04];
const STEP_SLOT_MS = 0.255;
const HOP_DURATION_MS = 0.085;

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
      const endMs = Number((slotStart + (isTurnaround ? 0.19 : STEP_SLOT_MS)).toFixed(3));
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

/** Ordered navigation stops for `< Prev` / `Next >`, including EVERY yellow PLL tune step and EVERY green sample step. */
export const SWEEP_STEP_STOPS_MS: number[] = (() => {
  const stops: number[] = [0.12];
  for (const v of SWEEP_VISITS) {
    if (!v.isTurnaround) {
      stops.push(Number(((v.hopStartMs + v.sampleStartMs) * 0.5).toFixed(4)));
    }
    stops.push(Number(((v.sampleStartMs + v.endMs) * 0.5).toFixed(4)));
  }
  stops.push(6.35);
  return stops;
})();

export interface SweepInstantState {
  tMs: number;
  phase: "enter" | "hop" | "sample" | "hold" | "trim" | "leave";
  activeVisit: SweepVisitSlot | null;
  tunedFreqMhz: number | null;
  badgeText: string;
  badgeTone: "ok" | "slap" | "med" | "";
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
      badgeText: "Enter 5.8 GHz (0.00-0.24 ms)",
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
      badgeText: "Return to 2.4 GHz (6.62-7.00 ms)",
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
      badgeText: "Trim Outliers & Pack 4 Bytes (6.12-6.62 ms)",
      badgeTone: "med",
      detailText:
        "Sorts all 5 visit readings per channel, drops each pilot's highest and lowest outliers, averages the middle 3 visits, and packs 1 byte (0.5 dB steps) per pilot.",
    };
  }

  for (let i = 0; i < SWEEP_VISITS.length; i++) {
    const v = SWEEP_VISITS[i];
    const pilot = SWEEP_PILOTS[v.pilotIndex];
    const dirLabel = (v.passIndex & 1) === 0 ? "Left -> Right" : "Right -> Left";

    if (!v.isTurnaround && tMs >= v.hopStartMs && tMs < v.sampleStartMs) {
      const u = (tMs - v.hopStartMs) / Math.max(0.001, v.sampleStartMs - v.hopStartMs);
      const fromMhz =
        v.fromPilotIndex !== null ? SWEEP_PILOTS[v.fromPilotIndex].freqMhz : 5785;
      const interpMhz = fromMhz + (pilot.freqMhz - fromMhz) * u;
      const fromLabel =
        v.fromPilotIndex !== null
          ? `${SWEEP_PILOTS[v.fromPilotIndex].code} (${fromMhz} MHz)`
          : "5785 MHz midpoint";
      const deltaMhz = Math.abs(pilot.freqMhz - fromMhz);
      return {
        tMs,
        phase: "hop",
        activeVisit: v,
        tunedFreqMhz: interpMhz,
        badgeText: `PLL Tune -> ${pilot.code} ${pilot.freqMhz} MHz (~68 us)`,
        badgeTone: "slap",
        detailText: `Pass ${v.passIndex + 1}/5 (${dirLabel}): retunes the 5.8 GHz analog synthesizer ${deltaMhz} MHz from ${fromLabel} to ${pilot.code} and waits for VCO lock.`,
      };
    }

    if (tMs >= v.sampleStartMs && tMs <= v.endMs) {
      if (v.isTurnaround) {
        return {
          tMs,
          phase: "sample",
          activeVisit: v,
          tunedFreqMhz: pilot.freqMhz,
          badgeText: `${pilot.code} (${pilot.freqMhz} MHz) · 0 us Bounce + 512 Samples`,
          badgeTone: "ok",
          detailText: `Pass ${v.passIndex + 1}/5 bounce on ${pilot.code}: tuner stayed on ${pilot.freqMhz} MHz from Pass ${v.passIndex}, capturing 512 samples (${v.readingDbm.toFixed(1)} dBm) with 0 us PLL hop.`,
        };
      }
      return {
        tMs,
        phase: "sample",
        activeVisit: v,
        tunedFreqMhz: pilot.freqMhz,
        badgeText: `${pilot.code} (${pilot.freqMhz} MHz) · Pass ${v.passIndex + 1}/5 · 512 Samples`,
        badgeTone: "ok",
        detailText: `Captures 512 contiguous 80 MS/s I/Q samples (6.4 us) on ${pilot.code} and runs an on-chip 10 MHz DFT filter -> records visit #${v.passIndex + 1} at ${v.readingDbm.toFixed(1)} dBm.`,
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
    badgeText: "Trim Outliers & Pack 4 Bytes",
    badgeTone: "med",
    detailText:
      "Sorts all 5 visit readings per channel, drops each pilot's highest and lowest outliers, and packs 1 byte (0.5 dB steps) per pilot.",
  };
}

/** Deterministic fast 2D hash in [-0.5, 0.5] for realistic RF thermal noise speckle and OFDM carrier texture. */
function hash2d(ix: number, iy: number): number {
  let n = (ix * 374761393 + iy * 668265263) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5;
}

/**
 * Evaluate the physical 5.8 GHz RF power (dBm) at (mhz, tMs) across the 0..7 ms waterfall:
 * - Granular -91 dBm thermal noise floor with realistic speckle
 * - 4 distinct FPV VTX plumes (digital OFDM packet bursts with inter-packet notches, analog FM video-line wobble,
 *   multipath shimmer, and transient flares aligned with each pilot's actual 5 visit readings!)
 */
function rfFieldDbmAt(mhz: number, tMs: number, ix: number, iy: number): number {
  const n1 = hash2d(ix, iy);
  const n2 = hash2d(ix >> 1, iy);
  const noiseFloorDbm = -91.2 + n1 * 4.4 + n2 * 2.2;
  let linSum = Math.pow(10, noiseFloorDbm / 10);

  for (let pIdx = 0; pIdx < SWEEP_PILOTS.length; pIdx++) {
    const p = SWEEP_PILOTS[pIdx];
    const df = mhz - p.freqMhz;
    if (Math.abs(df) > 28) continue;

    let envDbm = p.packedDbm;
    let bwMhz = 9.2;

    if (pIdx === 0) {
      // R1 (5658 MHz, Digital HDZero/Walksnail OFDM): flat-top ~18 MHz OFDM subcarriers + hot burst around 2.7 ms + packet gap around 5.05 ms
      bwMhz = 9.6;
      const flare = 3.6 * Math.exp(-Math.pow((tMs - 2.74) / 0.2, 2));
      const packetGap = -6.5 * Math.exp(-Math.pow((tMs - 5.12) / 0.14, 2));
      const frameRipple = 1.1 * Math.sin(tMs * 19.0) * Math.cos(tMs * 7.3);
      envDbm = p.packedDbm + flare + packetGap + frameRipple;
    } else if (pIdx === 1) {
      // R3 (5732 MHz, Digital DJI O3 packet duty-cycle bursts): periodic brief inter-packet drops (deep notch around 1.82 ms -> Pass 2 outlier!) + crest at 5.3 ms
      bwMhz = 10.2;
      const deepDropout = -9.5 * Math.exp(-Math.pow((tMs - 1.82) / 0.13, 2));
      const miniDropout = -5.8 * Math.exp(-Math.pow((tMs - 4.55) / 0.09, 2));
      const lateSpike = 3.2 * Math.exp(-Math.pow((tMs - 5.38) / 0.18, 2));
      const subCarrierRipple = 1.3 * Math.cos(df * 1.45 + tMs * 24);
      envDbm = p.packedDbm + deepDropout + miniDropout + lateSpike + subCarrierRipple;
    } else if (pIdx === 2) {
      // R6 (5843 MHz, Analog 5.8 GHz FM VTX): meandering FM video-line carrier + chroma sidebands + sync dip around 5.6 ms
      bwMhz = 7.8;
      const fmWobbleMhz = 2.1 * Math.sin(tMs * 15.7) + 0.9 * Math.cos(tMs * 37.0);
      const adjDf = df - fmWobbleMhz;
      const carrier = Math.exp(-Math.pow(adjDf / 6.2, 2) * 1.4);
      const sidebands = 0.22 * Math.exp(-Math.pow((Math.abs(adjDf) - 8.5) / 3.2, 2));
      const flare = 3.8 * Math.exp(-Math.pow((tMs - 1.72) / 0.16, 2));
      const syncDip = -5.5 * Math.exp(-Math.pow((tMs - 5.66) / 0.15, 2));
      const peakLin = Math.pow(10, (p.packedDbm + flare + syncDip + n1 * 2.4) / 10);
      linSum += peakLin * (carrier + sidebands);
      continue;
    } else {
      // R8 (5917 MHz, distant quad): weaker carrier emerging from thermal noise with Rayleigh fading
      bwMhz = 8.2;
      const earlyFade = -4.5 * Math.exp(-Math.pow((tMs - 0.98) / 0.22, 2));
      const midCrest = 3.8 * Math.exp(-Math.pow((tMs - 3.92) / 0.19, 2));
      const shimmer = 1.6 * Math.sin(tMs * 13.0 + 1.2);
      envDbm = p.packedDbm + earlyFade + midCrest + shimmer;
    }

    // Super-Gaussian OFDM spectral mask (steep skirts + subtle subcarrier texture inside passband)
    const normF = Math.abs(df) / bwMhz;
    const ofdmMask = Math.exp(-Math.pow(normF, 3.2));
    const subTex = 1 + 0.26 * Math.sin(df * 2.1 + iy * 0.7) + n1 * 0.32;
    const skirtSpatter = 0.035 * Math.exp(-Math.pow(normF / 1.85, 2));
    const peakLin = Math.pow(10, envDbm / 10);
    linSum += peakLin * Math.max(0, ofdmMask * subTex + skirtSpatter);
  }

  // Brief stray out-of-channel telemetry blip at ~5792 MHz around 3.2 ms (shows real-world band clutter ignored by tuned DFT!)
  if (Math.abs(mhz - 5792) < 9 && Math.abs(tMs - 3.25) < 0.18) {
    const blip =
      Math.exp(-Math.pow((mhz - 5792) / 3.5, 2)) *
      Math.exp(-Math.pow((tMs - 3.25) / 0.08, 2));
    linSum += Math.pow(10, -68 / 10) * blip;
  }

  return Math.min(-47, Math.max(-95, 10 * Math.log10(linSum)));
}

/** Classic SDR spectrogram colormap: deep midnight navy -> royal blue -> cyan -> emerald -> yellow-amber -> white-hot core. */
function sdrLutRgb(dbm: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, (dbm - -93.5) / 43.5)); // -93.5 dBm -> 0, -50.0 dBm -> 1
  const stops: Array<[number, number, number, number]> = [
    [0.0, 8, 12, 24],      // deep noise floor
    [0.16, 17, 34, 78],    // dark navy speckle
    [0.34, 29, 78, 216],   // royal blue (-80 dBm)
    [0.52, 6, 182, 212],   // vivid cyan (-71 dBm)
    [0.7, 16, 185, 129],   // emerald-lime (-63 dBm)
    [0.86, 250, 204, 21],  // hot yellow-gold (-56 dBm)
    [1.0, 255, 243, 196],  // white-hot crest (-50 dBm)
  ];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, r0, g0, b0] = stops[i - 1];
      const [t1, r1, g1, b1] = stops[i];
      const u = (t - t0) / Math.max(0.0001, t1 - t0);
      return [
        Math.round(r0 + (r1 - r0) * u),
        Math.round(g0 + (g1 - g0) * u),
        Math.round(b0 + (b1 - b0) * u),
      ];
    }
  }
  return [255, 243, 196];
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
  private wfBufW = 0;
  private wfBufH = 0;

  private currentMs: number;
  private playing = false;
  private scrubbing = false;
  private rafId: number | null = null;
  private lastFrameTs: number | null = null;
  private endHoldSec = 0;
  private hitBoxes: HitBox[] = [];
  private wfTop = 104;
  private wfBottom = 520;

  constructor(host: HTMLElement, opts: SweepPingPongChartOptions = {}) {
    this.host = host;
    this.host.classList.add("doc-dsp-chart", "doc-radio-chart", "doc-sweep-chart", "not-prose");
    this.currentMs = opts.initialMs ?? 2.12; // Mid-Pass 2 (Right -> Left) on R3 by default (exact step stop)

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
          <div class="doc-radio-legend" aria-label="Sweep waterfall legend">
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-slap"></span><span>PLL Tune (~68 us)</span></span>
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-zp"></span><span>512-Sample Window</span></span>
            <span class="doc-radio-legend-item"><span class="doc-sweep-heat-bar" aria-hidden="true"></span><span>RF Power (-90 to -50 dBm)</span></span>
          </div>
        </div>
        <div class="doc-sweep-stage">
          <canvas class="doc-sweep-canvas" data-sweep-canvas aria-label="Animated 7 ms 4-pilot horizontal ping-pong 5.8 GHz spectrogram waterfall"></canvas>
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
    this.currentMs = Math.max(0, Math.min(SWEEP_TOTAL_MS, tMs));
    this.syncUi();
  }

  public togglePlay(force?: boolean): void {
    const next = force !== undefined ? force : !this.playing;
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
    if (!this.playing || this.rafId !== null) return;
    this.rafId = requestAnimationFrame((ts) => {
      this.rafId = null;
      if (!this.playing) return;
      if (this.lastFrameTs !== null) {
        const dtSec = Math.min(0.08, Math.max(0, (ts - this.lastFrameTs) / 1000));
        if (this.currentMs >= SWEEP_TOTAL_MS) {
          this.endHoldSec += dtSec;
          if (this.endHoldSec >= 2.0) {
            this.currentMs = 0;
            this.endHoldSec = 0;
          }
        } else {
          const nextMs = this.currentMs + (dtSec / PLAYBACK_DURATION_SEC) * SWEEP_TOTAL_MS;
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
    this.togglePlay(false);
    const stops = SWEEP_STEP_STOPS_MS;
    const eps = 0.012;
    if (delta > 0) {
      const next = stops.find((c) => c > this.currentMs + eps);
      this.currentMs = next !== undefined ? next : stops[0];
    } else {
      let prev: number | undefined;
      for (let i = stops.length - 1; i >= 0; i--) {
        if (stops[i] < this.currentMs - eps) {
          prev = stops[i];
          break;
        }
      }
      this.currentMs = prev !== undefined ? prev : stops[stops.length - 1];
    }
    this.syncUi();
  }

  private ensureWaterfallBuffer(targetW: number, targetH: number): HTMLCanvasElement {
    const bw = Math.max(180, Math.min(420, Math.round(targetW * 0.72)));
    const bh = Math.max(180, Math.min(340, Math.round(targetH * 0.72)));
    if (this.wfBuffer && this.wfBufW === bw && this.wfBufH === bh) {
      return this.wfBuffer;
    }
    const buf = document.createElement("canvas");
    buf.width = bw;
    buf.height = bh;
    const bctx = buf.getContext("2d")!;
    const img = bctx.createImageData(bw, bh);
    const data = img.data;

    for (let iy = 0; iy < bh; iy++) {
      const tMs = (iy / Math.max(1, bh - 1)) * SWEEP_TOTAL_MS;
      for (let ix = 0; ix < bw; ix++) {
        const mhz =
          FREQ_MIN_MHZ + (ix / Math.max(1, bw - 1)) * (FREQ_MAX_MHZ - FREQ_MIN_MHZ);
        const dbm = rfFieldDbmAt(mhz, tMs, ix, iy);
        const [r, g, b] = sdrLutRgb(dbm);
        const off = (iy * bw + ix) * 4;
        data[off] = r;
        data[off + 1] = g;
        data[off + 2] = b;
        data[off + 3] = 255;
      }
    }
    bctx.putImageData(img, 0, 0);
    this.wfBuffer = buf;
    this.wfBufW = bw;
    this.wfBufH = bh;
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
            this.currentMs = (v.sampleStartMs + v.endMs) * 0.5;
            this.syncUi();
            return;
          }
        }
      }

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
          pillsHtml.push(`<span class="doc-sweep-vchip is-sampling">512</span>`);
        } else {
          pillsHtml.push(`<span class="doc-sweep-vchip is-pending">&middot;</span>`);
        }
      }

      if (trimmedDone) {
        countEl.textContent = `${p.packedDbm.toFixed(1)} dBm`;
        countEl.classList.add("is-packed");
      } else {
        const totalSamples = doneVisits * SAMPLES_PER_VISIT;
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
    const cssH = Math.max(460, Math.round(rect.height || 540));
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
    const compact = cssW < 540;
    const padL = compact ? 44 : 52;
    const padR = compact ? 56 : 70;
    const plotW = Math.max(140, cssW - padL - padR);

    const headerTop = 4;
    const specTop = 36;
    const specH = 54;
    const specBottom = specTop + specH;
    const wfTop = specBottom + 14;
    const wfBottom = cssH - 10;
    const wfH = Math.max(280, wfBottom - wfTop);

    this.wfTop = wfTop;
    this.wfBottom = wfBottom;

    const xAtMhz = (mhz: number) =>
      padL + ((mhz - FREQ_MIN_MHZ) / (FREQ_MAX_MHZ - FREQ_MIN_MHZ)) * plotW;
    const yAtMs = (ms: number) => wfTop + (ms / SWEEP_TOTAL_MS) * wfH;

    const textStrong = isDark ? "#f1f5f9" : "#0f172a";
    const textMuted = isDark ? "#94a3b8" : "#64748b";
    const amberSolid = isDark ? "#fbbf24" : "#d97706";
    const emeraldSolid = isDark ? "#34d399" : "#059669";
    const wfBorder = isDark ? "rgba(148, 163, 184, 0.25)" : "rgba(15, 23, 42, 0.24)";

    const activePilotIdx =
      state.activeVisit && (state.phase === "sample" || state.phase === "hold")
        ? state.activeVisit.pilotIndex
        : -1;
    const hopTargetIdx =
      state.activeVisit && state.phase === "hop" ? state.activeVisit.pilotIndex : -1;

    // 1. Top X-Axis Channel Headers (R1 5658 .. R8 5917)
    for (const p of SWEEP_PILOTS) {
      const cx = xAtMhz(p.freqMhz);
      const isSample = p.index === activePilotIdx;
      const isHopTarget = p.index === hopTargetIdx;
      ctx.textAlign = "center";
      ctx.font = `700 ${compact ? 11 : 12.5}px "Plus Jakarta Sans", "Inter", sans-serif`;
      ctx.fillStyle = isSample ? emeraldSolid : isHopTarget ? amberSolid : textStrong;
      ctx.fillText(p.code, cx, headerTop + 11);

      ctx.font = `500 ${compact ? 9.5 : 10}px "JetBrains Mono", monospace`;
      ctx.fillStyle = textMuted;
      ctx.fillText(compact ? `${p.freqMhz}` : `${p.freqMhz} MHz`, cx, headerTop + 24);
    }

    // 2. Top Live 5.8 GHz Instantaneous Spectrum Strip (sampled at state.tMs!) + Sliding Tuner Bracket
    ctx.save();
    this.roundRect(ctx, padL, specTop, plotW, specH, 7);
    ctx.fillStyle = "#080c18";
    ctx.fill();
    ctx.clip();

    ctx.strokeStyle = "rgba(148, 163, 184, 0.13)";
    ctx.lineWidth = 1;
    for (const dbmTick of [-80, -65]) {
      const gy = specBottom - ((dbmTick - -95) / 48) * specH;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    const specGrad = ctx.createLinearGradient(0, specBottom, 0, specTop);
    specGrad.addColorStop(0, "rgba(29, 78, 216, 0.14)");
    specGrad.addColorStop(0.5, "rgba(16, 185, 129, 0.36)");
    specGrad.addColorStop(1, "rgba(250, 204, 21, 0.62)");

    ctx.beginPath();
    const specSteps = 180;
    const iySlice = Math.round((state.tMs / SWEEP_TOTAL_MS) * 240);
    for (let i = 0; i <= specSteps; i++) {
      const mhz = FREQ_MIN_MHZ + ((FREQ_MAX_MHZ - FREQ_MIN_MHZ) * i) / specSteps;
      const dbm = rfFieldDbmAt(mhz, state.tMs, i * 2, iySlice);
      const sx = xAtMhz(mhz);
      const sy = specBottom - 3 - Math.max(0, Math.min(1, (dbm - -94) / 46)) * (specH - 9);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.lineTo(padL + plotW, specBottom);
    ctx.lineTo(padL, specBottom);
    ctx.closePath();
    ctx.fillStyle = specGrad;
    ctx.fill();

    // Sliding ~10 MHz DFT Tuner Bracket moving horizontally left <-> right
    const dftWinW = Math.max(30, (20 / (FREQ_MAX_MHZ - FREQ_MIN_MHZ)) * plotW);
    if (state.tunedFreqMhz !== null) {
      const tx = xAtMhz(state.tunedFreqMhz);
      const isHop = state.phase === "hop";
      const tuneColor = isHop ? "#fbbf24" : "#34d399";
      ctx.fillStyle = isHop ? "rgba(251, 191, 36, 0.22)" : "rgba(52, 211, 153, 0.22)";
      ctx.fillRect(tx - dftWinW * 0.5, specTop + 1, dftWinW, specH - 2);
      ctx.strokeStyle = tuneColor;
      ctx.lineWidth = 1.9;
      ctx.strokeRect(tx - dftWinW * 0.5, specTop + 1, dftWinW, specH - 2);

      if (state.activeVisit) {
        const goingRight = (state.activeVisit.passIndex & 1) === 0;
        ctx.fillStyle = tuneColor;
        ctx.font = `700 11px "Inter", sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(goingRight ? "\u2192" : "\u2190", tx, specTop + 13);
      }
    }
    ctx.restore();

    ctx.save();
    this.roundRect(ctx, padL, specTop, plotW, specH, 7);
    ctx.strokeStyle = wfBorder;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = "right";
    ctx.font = `600 9.5px "JetBrains Mono", monospace`;
    ctx.fillStyle = textMuted;
    ctx.fillText("RF", padL - 7, specTop + specH * 0.5 - 2);
    ctx.fillText("dBm", padL - 7, specTop + specH * 0.5 + 9);

    // 3. Main 0.0 -> 7.0 ms Authentic 2D SDR Spectrogram Waterfall
    const wfBuf = this.ensureWaterfallBuffer(plotW, wfH);
    const revealedY = yAtMs(state.tMs);

    ctx.save();
    this.roundRect(ctx, padL, wfTop, plotW, wfH, 8);
    ctx.fillStyle = "#080c18";
    ctx.fill();
    ctx.clip();

    // Draw the full 2D spectrogram bitmap smoothly
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(wfBuf, padL, wfTop, plotW, wfH);

    // Subtly dim future waterfall rows below the sweeping playhead so you watch the waterfall reveal live
    if (revealedY < wfBottom) {
      ctx.fillStyle = "rgba(6, 10, 20, 0.52)";
      ctx.fillRect(padL, revealedY, plotW, wfBottom - revealedY);
    }

    // Subtle millisecond gridlines
    for (let ms = 1; ms < 7; ms++) {
      const gy = yAtMs(ms);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.13)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    // Trim & Pack summary footer band (6.12 to 7.00 ms)
    const trimY = yAtMs(TRIM_START_MS);
    ctx.fillStyle = "rgba(8, 16, 32, 0.76)";
    ctx.fillRect(padL, trimY, plotW, wfBottom - trimY);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.38)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(padL, trimY);
    ctx.lineTo(padL + plotW, trimY);
    ctx.stroke();

    // 4. Horizontal Ping-Pong Zig-Zag Trajectory connecting all 20 visits
    const pathPts: Array<{ t: number; mhz: number }> = [
      { t: 0, mhz: 5785 },
      { t: PASS_STARTS_MS[0], mhz: 5785 },
    ];
    for (const v of SWEEP_VISITS) {
      const targetMhz = SWEEP_PILOTS[v.pilotIndex].freqMhz;
      if (!v.isTurnaround) {
        const prevMhz =
          v.fromPilotIndex !== null ? SWEEP_PILOTS[v.fromPilotIndex].freqMhz : 5785;
        pathPts.push({ t: v.hopStartMs, mhz: prevMhz });
      }
      pathPts.push({ t: v.sampleStartMs, mhz: targetMhz });
      pathPts.push({ t: v.endMs, mhz: targetMhz });
    }
    pathPts.push({ t: TRIM_START_MS, mhz: SWEEP_PILOTS[3].freqMhz });

    ctx.save();
    ctx.setLineDash([3.5, 3.5]);
    ctx.strokeStyle = "rgba(226, 232, 240, 0.24)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    pathPts.forEach((pt, idx) => {
      const px = xAtMhz(pt.mhz);
      const py = yAtMs(pt.t);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();

    const traceLimitMs = Math.min(state.tMs, TRIM_START_MS);
    if (traceLimitMs > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(251, 191, 36, 0.88)";
      ctx.lineWidth = 2.0;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(xAtMhz(pathPts[0].mhz), yAtMs(pathPts[0].t));
      for (let i = 1; i < pathPts.length; i++) {
        const prev = pathPts[i - 1];
        const cur = pathPts[i];
        if (traceLimitMs >= cur.t) {
          ctx.lineTo(xAtMhz(cur.mhz), yAtMs(cur.t));
        } else {
          if (traceLimitMs > prev.t) {
            const u = (traceLimitMs - prev.t) / Math.max(0.0001, cur.t - prev.t);
            const mhz = prev.mhz + (cur.mhz - prev.mhz) * u;
            ctx.lineTo(xAtMhz(mhz), yAtMs(traceLimitMs));
          }
          break;
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // 5. Draw Transparent Capture Window Reticles over the Waterfall + Crisp Side Readout Badges
    // Keeping the reticle hollow lets the actual swirling RF spectrogram plume shine right through every window!
    const trimmedDone = state.tMs >= TRIM_START_MS;
    const winW = Math.max(28, Math.min(46, dftWinW));
    this.hitBoxes = [];

    for (const v of SWEEP_VISITS) {
      const pilot = SWEEP_PILOTS[v.pilotIndex];
      const cx = xAtMhz(pilot.freqMhz);
      const bx = cx - winW * 0.5;
      const sy = yAtMs(v.sampleStartMs);
      const ey = yAtMs(v.endMs);
      const bh = Math.max(15, ey - sy + 4);
      const by = (sy + ey) * 0.5 - bh * 0.5;

      const isDone = state.tMs >= v.endMs;
      const isSampling = state.tMs >= v.sampleStartMs && state.tMs < v.endMs;
      const isTrimmed = trimmedDone && v.outlierKind !== null;

      // Place the dBm readout pill neatly beside the capture reticle so the raw waterfall signal stays 100% visible
      const labelOnLeft = v.pilotIndex === 3; // R8 puts badge to the left so it stays well inside right edge
      const labelTxt = isSampling ? "512" : `${v.readingDbm.toFixed(1)}`;
      ctx.font = `700 ${compact ? 9 : 10}px "JetBrains Mono", monospace`;
      const pillW = ctx.measureText(labelTxt).width + 9;
      const pillH = 15;
      const pillX = labelOnLeft ? bx - pillW - 4 : bx + winW + 4;
      const pillY = by + bh * 0.5 - pillH * 0.5;

      const hitX = Math.min(bx, pillX);
      const hitRight = Math.max(bx + winW, pillX + pillW);
      this.hitBoxes.push({
        visitIndex: v.visitIndex,
        x: hitX,
        y: by,
        w: hitRight - hitX,
        h: bh,
      });

      ctx.save();
      this.roundRect(ctx, bx, by, winW, bh, 4);

      if (isSampling) {
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 2.2;
        ctx.stroke();

        // Crisp emerald badge next to active reticle
        this.roundRect(ctx, pillX, pillY, pillW, pillH, 4);
        ctx.fillStyle = "rgba(6, 95, 70, 0.92)";
        ctx.fill();
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.textAlign = "center";
        ctx.fillStyle = "#ecfdf5";
        ctx.fillText(labelTxt, pillX + pillW * 0.5, pillY + 10.8);
      } else if (isDone) {
        if (isTrimmed) {
          ctx.fillStyle = "rgba(8, 12, 24, 0.55)";
          ctx.fill();
          ctx.strokeStyle = "rgba(148, 163, 184, 0.42)";
          ctx.lineWidth = 1.1;
          ctx.stroke();

          this.roundRect(ctx, pillX, pillY, pillW, pillH, 4);
          ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
          ctx.fill();
          ctx.strokeStyle = "rgba(148, 163, 184, 0.3)";
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.textAlign = "center";
          ctx.fillStyle = "rgba(148, 163, 184, 0.72)";
          ctx.fillText(labelTxt, pillX + pillW * 0.5, pillY + 10.8);

          ctx.strokeStyle = "rgba(248, 113, 113, 0.85)";
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(pillX + 3, pillY + pillH * 0.5);
          ctx.lineTo(pillX + pillW - 3, pillY + pillH * 0.5);
          ctx.stroke();
        } else {
          ctx.strokeStyle = "rgba(52, 211, 153, 0.88)";
          ctx.lineWidth = 1.5;
          ctx.stroke();

          this.roundRect(ctx, pillX, pillY, pillW, pillH, 4);
          ctx.fillStyle = "rgba(11, 18, 32, 0.88)";
          ctx.fill();
          ctx.strokeStyle = "rgba(52, 211, 153, 0.48)";
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.textAlign = "center";
          ctx.fillStyle = "#d1fae5";
          ctx.fillText(labelTxt, pillX + pillW * 0.5, pillY + 10.8);
        }
      } else {
        ctx.setLineDash([2.5, 2.5]);
        ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. Packed 1-byte output badges in the bottom Trim & Pack band when tMs >= TRIM_START_MS
    if (trimmedDone) {
      const packCy = (trimY + wfBottom) * 0.5;
      for (const p of SWEEP_PILOTS) {
        const cx = xAtMhz(p.freqMhz);
        const pw = Math.max(48, winW + 14);
        const ph = 22;
        ctx.save();
        this.roundRect(ctx, cx - pw * 0.5, packCy - ph * 0.5, pw, ph, 5);
        ctx.fillStyle = "rgba(14, 165, 233, 0.26)";
        ctx.fill();
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.font = `700 ${compact ? 9.5 : 10.5}px "JetBrains Mono", monospace`;
        ctx.textAlign = "center";
        ctx.fillStyle = "#e0f2fe";
        ctx.fillText(p.packedDbm.toFixed(1), cx, packCy + 3.6);
        ctx.restore();
      }
    }

    // 7. Horizontal Playhead Scanline + Active Yellow PLL Tune Dot while hopping
    ctx.save();
    ctx.strokeStyle = "rgba(248, 250, 252, 0.82)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(padL, revealedY);
    ctx.lineTo(padL + plotW, revealedY);
    ctx.stroke();

    if (state.tunedFreqMhz !== null && state.tMs < TRIM_START_MS && state.phase !== "sample") {
      const dotX = xAtMhz(state.tunedFreqMhz);
      const isHop = state.phase === "hop";
      const dotColor = isHop ? "#fbbf24" : "#34d399";
      ctx.beginPath();
      ctx.arc(dotX, revealedY, 8, 0, Math.PI * 2);
      ctx.fillStyle = isHop ? "rgba(251, 191, 36, 0.34)" : "rgba(52, 211, 153, 0.3)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(dotX, revealedY, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = "#080c18";
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore(); // End waterfall clip

    // Waterfall outer border
    ctx.save();
    this.roundRect(ctx, padL, wfTop, plotW, wfH, 8);
    ctx.strokeStyle = wfBorder;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // 8. Left Y-Axis Time Ticks (0 ms -> 7 ms) & Right Pass Direction Labels
    ctx.font = `500 10.5px "JetBrains Mono", monospace`;
    ctx.fillStyle = textMuted;
    ctx.textAlign = "right";
    for (let ms = 0; ms <= 7; ms++) {
      const ty = yAtMs(ms);
      const clampedY = Math.max(wfTop + 8, Math.min(wfBottom - 3, ty + 3.5));
      ctx.fillText(`${ms} ms`, padL - 7, clampedY);
    }

    ctx.textAlign = "left";
    ctx.font = `600 ${compact ? 10 : 11}px "Inter", sans-serif`;
    for (let p = 0; p < PASS_COUNT; p++) {
      const pStart = PASS_STARTS_MS[p];
      const pEnd = p + 1 < PASS_COUNT ? PASS_STARTS_MS[p + 1] : TRIM_START_MS;
      const my = (yAtMs(pStart) + yAtMs(pEnd)) * 0.5;
      const isCurrentPass = state.activeVisit?.passIndex === p && state.tMs < TRIM_START_MS;
      ctx.fillStyle = isCurrentPass ? amberSolid : textMuted;
      const arrow = p % 2 === 0 ? "\u2192" : "\u2190";
      ctx.fillText(`Pass ${p + 1} ${arrow}`, padL + plotW + 8, my + 3.5);
    }

    const trimMidY = (yAtMs(TRIM_START_MS) + wfBottom) * 0.5;
    ctx.fillStyle = state.tMs >= TRIM_START_MS ? (isDark ? "#38bdf8" : "#0284c7") : textMuted;
    ctx.fillText(compact ? "Pack" : "Trim/Pack", padL + plotW + 8, trimMidY + 3.5);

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
