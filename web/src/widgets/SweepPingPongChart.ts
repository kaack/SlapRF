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

// Generous spacing across 0.22..6.10 ms so every box (including R8/R1 turnaround pairs) has clear vertical room
const PASS_STARTS_MS = [0.22, 1.44, 2.66, 3.88, 5.1];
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
      const endMs = Number((slotStart + (isTurnaround ? 0.18 : STEP_SLOT_MS)).toFixed(3));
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
      badgeText: "Enter 5.8 GHz (0.00-0.22 ms)",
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
      badgeText: "Return to 2.4 GHz (6.68-7.00 ms)",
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
      badgeText: "Trim Outliers & Pack 4 Bytes (6.22-6.68 ms)",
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

function hash2d(ix: number, iy: number): number {
  let n = (ix * 374761393 + iy * 668265263) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5;
}

/** Smoothly interpolate a pilot's instantaneous VTX peak power at `tMs` from their 5 actual visit measurements. */
function pilotPeakDbmAt(pilotIdx: number, tMs: number): number {
  const pts: Array<{ t: number; dbm: number }> = [];
  for (const v of SWEEP_VISITS) {
    if (v.pilotIndex === pilotIdx) {
      pts.push({ t: (v.sampleStartMs + v.endMs) * 0.5, dbm: v.readingDbm });
    }
  }
  if (tMs <= pts[0].t) return pts[0].dbm;
  if (tMs >= pts[pts.length - 1].t) return pts[pts.length - 1].dbm;
  for (let i = 1; i < pts.length; i++) {
    if (tMs <= pts[i].t) {
      const u = (tMs - pts[i - 1].t) / Math.max(0.001, pts[i].t - pts[i - 1].t);
      const s = u * u * (3 - 2 * u); // smoothstep
      return pts[i - 1].dbm + (pts[i].dbm - pts[i - 1].dbm) * s;
    }
  }
  return pts[pts.length - 1].dbm;
}

/**
 * Synthesize one 5.8 GHz spectrum scan bin using the exact same Gaussian VTX skirt model (`sigma = 6.8 MHz`)
 * as `synthesizeSpectrumScan` in `web/src/services/sim_serial_port.ts` (DebugView Spectrum & Waterfall).
 */
function debugStyleScanDbmAt(mhz: number, tMs: number, ix: number, iy: number): number {
  const baseFloor = -92;
  let powerDbm = baseFloor + hash2d(ix, iy) * 2.8;

  for (let i = 0; i < SWEEP_PILOTS.length; i++) {
    const p = SWEEP_PILOTS[i];
    const df = Math.abs(mhz - p.freqMhz);
    if (df <= 28) {
      const peakDbm = pilotPeakDbmAt(i, tMs);
      const sigma = 6.8;
      const skirt = Math.exp(-(df * df) / (2 * sigma * sigma));
      const lobeDbm =
        baseFloor + (peakDbm - baseFloor) * skirt + hash2d(ix + i * 31, iy) * 1.4;
      if (lobeDbm > powerDbm) {
        powerDbm = lobeDbm;
      }
    }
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
  minDbm = -95,
  maxDbm = -48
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
  private rafId: number | null = null;
  private lastFrameTs: number | null = null;
  private endHoldSec = 0;
  private hitBoxes: HitBox[] = [];
  private wfTop = 122;
  private wfBottom = 708;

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
          <div class="doc-radio-legend" aria-label="Sweep waterfall legend">
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-slap"></span><span>PLL Tune (~68 us)</span></span>
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-zp"></span><span>512-Sample Measurement</span></span>
            <span class="doc-radio-legend-item"><span class="doc-sweep-heat-bar" aria-hidden="true"></span><span>Waterfall (-95 to -48 dBm)</span></span>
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
          if (this.endHoldSec >= 2.2) {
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

  /**
   * Build offscreen discrete-bin waterfall canvas identical to `SpectrumAccumulator` in `DebugView`
   * (`FREQ_STEP_MHZ = 3 MHz` bins x `175` scan rows, rendered with `imageSmoothingEnabled = false`).
   */
  private ensureWaterfallBuffer(isLight: boolean): HTMLCanvasElement {
    if (this.wfBuffer && this.wfBufferIsLight === isLight) {
      return this.wfBuffer;
    }
    const bins = Math.floor((FREQ_MAX_MHZ - FREQ_MIN_MHZ) / FREQ_STEP_MHZ) + 1;
    const rows = 175;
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
    const cssH = Math.max(640, Math.round(rect.height || 720));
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
    const padR = compact ? 58 : 72;
    const plotW = Math.max(140, cssW - padL - padR);

    const headerTop = 4;
    const specTop = 38;
    const specH = 72;
    const specBottom = specTop + specH;
    const wfTop = specBottom + 14;
    const wfBottom = cssH - 12;
    const wfH = Math.max(460, wfBottom - wfTop);

    this.wfTop = wfTop;
    this.wfBottom = wfBottom;

    const xAtMhz = (mhz: number) =>
      padL + ((mhz - FREQ_MIN_MHZ) / (FREQ_MAX_MHZ - FREQ_MIN_MHZ)) * plotW;
    const yAtMs = (ms: number) => wfTop + (ms / SWEEP_TOTAL_MS) * wfH;

    const textStrong = isDark ? "#f1f5f9" : "#0f172a";
    const textMuted = isDark ? "#94a3b8" : "#64748b";
    const amberSolid = isDark ? "#fbbf24" : "#d97706";
    const emeraldSolid = isDark ? "#34d399" : "#059669";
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
      ctx.fillStyle = isSample ? emeraldSolid : isHopTarget ? amberSolid : textStrong;
      ctx.fillText(p.code, cx, headerTop + 12);

      ctx.font = `500 ${compact ? 9.5 : 10.5}px "JetBrains Mono", monospace`;
      ctx.fillStyle = textMuted;
      ctx.fillText(compact ? `${p.freqMhz}` : `${p.freqMhz} MHz`, cx, headerTop + 26);
    }

    // 2. Top Spectrum Scan Strip (matching DebugView `drawSpectrumCanvas` in Light & Dark)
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

    // Raceband R1..R8 vertical dashed markers (matching `drawBandOverlay` in DebugView)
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

    // Live spectrum trace matching `drawSpectrumCanvas` (#2563eb in Light, #d4ff3a in Dark)
    const bins = Math.floor((FREQ_MAX_MHZ - FREQ_MIN_MHZ) / FREQ_STEP_MHZ) + 1;
    const rowSlice = Math.round((state.tMs / SWEEP_TOTAL_MS) * 174);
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

    // Sliding ~10 MHz DFT Tuner Bracket moving horizontally left <-> right
    const boxW = compact ? 48 : 58;
    if (state.tunedFreqMhz !== null) {
      const tx = xAtMhz(state.tunedFreqMhz);
      const isHop = state.phase === "hop";
      const tuneStroke = isHop
        ? isLight
          ? "#d97706"
          : "#fbbf24"
        : isLight
          ? "#059669"
          : "#34d399";
      const tuneFill = isHop
        ? isLight
          ? "rgba(245, 158, 11, 0.16)"
          : "rgba(251, 191, 36, 0.2)"
        : isLight
          ? "rgba(16, 185, 129, 0.16)"
          : "rgba(52, 211, 153, 0.2)";
      ctx.fillStyle = tuneFill;
      ctx.fillRect(tx - boxW * 0.5, specTop + 1, boxW, specH - 2);
      ctx.strokeStyle = tuneStroke;
      ctx.lineWidth = 1.8;
      ctx.strokeRect(tx - boxW * 0.5, specTop + 1, boxW, specH - 2);

      if (state.activeVisit) {
        const goingRight = (state.activeVisit.passIndex & 1) === 0;
        ctx.fillStyle = tuneStroke;
        ctx.font = `700 11px "Inter", sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(goingRight ? "\u2192" : "\u2190", tx, specTop + 13);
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

    ctx.textAlign = "right";
    ctx.font = `500 10px "JetBrains Mono", monospace`;
    ctx.fillStyle = textMuted;
    ctx.fillText("-55", padL - 6, specTop + 14);
    ctx.fillText("-92", padL - 6, specBottom - 4);

    // 3. Main 0.0 -> 7.0 ms Waterfall Stage (exact DebugView `drawWaterfallCanvas` palette & pixel-bin look)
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

    // Subtly veil unreached rows below playhead in a theme-matched tint
    if (revealedY < wfBottom) {
      ctx.fillStyle = isLight ? "rgba(238, 242, 247, 0.48)" : "rgba(11, 12, 15, 0.5)";
      ctx.fillRect(padL, revealedY, plotW, wfBottom - revealedY);
    }

    // Raceband R1..R8 vertical dashed markers matching `drawBandOverlay` in DebugView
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

    // Horizontal millisecond gridlines
    for (let ms = 1; ms < 7; ms++) {
      const gy = yAtMs(ms);
      ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.08)" : "rgba(255, 255, 255, 0.09)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    // Trim & Pack footer zone (6.22 to 7.00 ms)
    const trimY = yAtMs(TRIM_START_MS);
    ctx.fillStyle = isLight ? "rgba(224, 242, 254, 0.78)" : "rgba(8, 16, 30, 0.78)";
    ctx.fillRect(padL, trimY, plotW, wfBottom - trimY);
    ctx.strokeStyle = isLight ? "rgba(2, 132, 199, 0.35)" : "rgba(56, 189, 248, 0.38)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(padL, trimY);
    ctx.lineTo(padL + plotW, trimY);
    ctx.stroke();

    // 4. Horizontal Ping-Pong Zig-Zag Trajectory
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
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.25)" : "rgba(226, 232, 240, 0.24)";
    ctx.lineWidth = 1.4;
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
      ctx.strokeStyle = isLight ? "#d97706" : "#fbbf24";
      ctx.lineWidth = 2.2;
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

    // 5. Single Clean Measurement Boxes with Larger Readable Numbers Inside (matching the Trim/Pack box style!)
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
        ctx.fillStyle = isLight ? "rgba(236, 253, 245, 0.94)" : "rgba(6, 78, 59, 0.88)";
        ctx.fill();
        ctx.strokeStyle = isLight ? "#059669" : "#34d399";
        ctx.lineWidth = 2.0;
        ctx.stroke();

        ctx.font = `700 ${compact ? 10.5 : 11.5}px "JetBrains Mono", monospace`;
        ctx.textAlign = "center";
        ctx.fillStyle = isLight ? "#065f46" : "#ecfdf5";
        ctx.fillText(v.readingDbm.toFixed(1), cx, cy + 4);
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
          ctx.fillStyle = isLight ? "rgba(236, 253, 245, 0.9)" : "rgba(6, 78, 59, 0.72)";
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

    // 6. Packed 1-byte output boxes in the bottom Trim & Pack band (matching exact size & typography!)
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

    // 7. Horizontal Playhead Scanline + Active Yellow PLL Tune Box while hopping between channels
    ctx.save();
    ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.6)" : "rgba(248, 250, 252, 0.78)";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(padL, revealedY);
    ctx.lineTo(padL + plotW, revealedY);
    ctx.stroke();

    if (state.tunedFreqMhz !== null && state.tMs < TRIM_START_MS && state.phase === "hop") {
      const hx = xAtMhz(state.tunedFreqMhz);
      this.roundRect(ctx, hx - cellW * 0.5, revealedY - cellH * 0.5, cellW, cellH, 5.5);
      ctx.fillStyle = isLight ? "rgba(254, 243, 199, 0.92)" : "rgba(120, 53, 15, 0.82)";
      ctx.fill();
      ctx.strokeStyle = isLight ? "#d97706" : "#fbbf24";
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.font = `700 ${compact ? 9.5 : 10.5}px "Inter", sans-serif`;
      ctx.textAlign = "center";
      ctx.fillStyle = isLight ? "#92400e" : "#fef3c7";
      ctx.fillText("Tune", hx, revealedY + 3.8);
    }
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
