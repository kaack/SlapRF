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
const TRIM_START_MS = 6.0;
const LEAVE_START_MS = 6.58;
const PLAYBACK_DURATION_SEC = 6.8;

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
    visitsDbm: [-64.0, -67.5, -63.0, -62.0, -60.5],
    minPass: 1,
    maxPass: 4,
    packedDbm: -63.0,
  },
  {
    index: 2,
    code: "R6",
    freqMhz: 5843,
    visitsDbm: [-74.5, -71.5, -75.0, -74.0, -78.0],
    minPass: 4,
    maxPass: 1,
    packedDbm: -74.5,
  },
  {
    index: 3,
    code: "R8",
    freqMhz: 5917,
    visitsDbm: [-86.0, -83.5, -82.5, -80.0, -83.0],
    minPass: 0,
    maxPass: 3,
    packedDbm: -83.0,
  },
];

const PASS_STARTS_MS = [0.32, 1.48, 2.64, 3.8, 4.96];
const STEP_SLOT_MS = 0.26;
const HOP_DURATION_MS = 0.07;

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
      const endMs = Number((slotStart + (isTurnaround ? 0.21 : STEP_SLOT_MS)).toFixed(3));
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
      badgeText: "Enter 5.8 GHz (0.00-0.32 ms)",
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
      badgeText: "Return to 2.4 GHz (6.58-7.00 ms)",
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
      badgeText: "Trim Outliers & Pack 4 Bytes (6.00-6.58 ms)",
      badgeTone: "med",
      detailText:
        "Sorts all 5 waterfall bursts per channel, drops each pilot's highest and lowest outliers, averages the middle 3 visits, and packs 1 byte (0.5 dB steps) per pilot.",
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
        detailText: `Pass ${v.passIndex + 1}/5 (${dirLabel}): moves the tuner ${deltaMhz} MHz from ${fromLabel} to ${pilot.code} and waits for VCO lock.`,
      };
    }

    if (tMs >= v.sampleStartMs && tMs <= v.endMs) {
      if (v.isTurnaround && tMs - v.sampleStartMs < 0.06) {
        return {
          tMs,
          phase: "sample",
          activeVisit: v,
          tunedFreqMhz: pilot.freqMhz,
          badgeText: `${pilot.code} (${pilot.freqMhz} MHz) · 0 us Turnaround`,
          badgeTone: "ok",
          detailText: `Pass ${v.passIndex + 1}/5 bounce on ${pilot.code}: tuner stayed on ${pilot.freqMhz} MHz from Pass ${v.passIndex}, capturing 512 samples immediately (${v.readingDbm.toFixed(1)} dBm) with 0 us hop.`,
        };
      }
      return {
        tMs,
        phase: "sample",
        activeVisit: v,
        tunedFreqMhz: pilot.freqMhz,
        badgeText: `${pilot.code} (${pilot.freqMhz} MHz) · Pass ${v.passIndex + 1}/5 · 512 Samples`,
        badgeTone: "ok",
        detailText: `Captures 512 contiguous 80 MS/s I/Q samples (6.4 us) on ${pilot.code} and runs an on-chip 10 MHz DFT filter -> records waterfall burst #${v.passIndex + 1} at ${v.readingDbm.toFixed(1)} dBm.`,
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
        detailText: `Holds on ${pilot.code} before reversing sweep direction for Pass ${v.passIndex + 2}/5 so visits stay spread >= 0.8 ms apart across the 7 ms waterfall.`,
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
      "Sorts all 5 waterfall bursts per channel, drops each pilot's highest and lowest outliers, and packs 1 byte (0.5 dB steps) per pilot.",
  };
}

/** Map -90..-50 dBm to a crisp RF spectrogram waterfall RGB color (indigo -> cyan -> emerald -> hot lime-yellow). */
function waterfallColorForDbm(dbm: number, alpha = 1): string {
  const t = Math.max(0, Math.min(1, (dbm - -90) / 38)); // -90 -> 0.0, -52 -> 1.0
  // 4 stops: 0.0 indigo (#4f46e5), 0.35 sky-cyan (#0ea5e9), 0.72 emerald (#10b981), 1.0 warm lime-gold (#eab308 / #a3e635)
  let r = 79, g = 70, b = 229;
  if (t < 0.35) {
    const u = t / 0.35;
    r = Math.round(79 + (14 - 79) * u);
    g = Math.round(70 + (165 - 70) * u);
    b = Math.round(229 + (233 - 229) * u);
  } else if (t < 0.72) {
    const u = (t - 0.35) / 0.37;
    r = Math.round(14 + (16 - 14) * u);
    g = Math.round(165 + (185 - 165) * u);
    b = Math.round(233 + (129 - 233) * u);
  } else {
    const u = (t - 0.72) / 0.28;
    r = Math.round(16 + (212 - 16) * u);
    g = Math.round(185 + (242 - 185) * u);
    b = Math.round(129 + (56 - 129) * u);
  }
  return alpha >= 0.999 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function spectrumDbmAt(mhz: number, jitterPhase: number): number {
  let linPwr = Math.pow(10, -90.5 / 10);
  for (const p of SWEEP_PILOTS) {
    const df = (mhz - p.freqMhz) / 10.5; // ~21 MHz FPV VTX occupied bandwidth
    const shape = Math.exp(-Math.pow(df, 2) * 1.45);
    if (shape > 0.002) {
      const peakLin = Math.pow(10, p.packedDbm / 10);
      const ripple = 1 + 0.14 * Math.sin(mhz * 1.3 + jitterPhase);
      linPwr += peakLin * shape * ripple;
    }
  }
  const noiseJitter = 0.9 * Math.sin(mhz * 0.85 + jitterPhase * 1.7) * Math.cos(mhz * 0.37);
  return Math.min(-46, Math.max(-93, 10 * Math.log10(linPwr) + noiseJitter));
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

  private currentMs: number;
  private playing = false;
  private scrubbing = false;
  private rafId: number | null = null;
  private lastFrameTs: number | null = null;
  private endHoldSec = 0;
  private hitBoxes: HitBox[] = [];
  private wfTop = 102;
  private wfBottom = 340;

  constructor(host: HTMLElement, opts: SweepPingPongChartOptions = {}) {
    this.host = host;
    this.host.classList.add("doc-dsp-chart", "doc-radio-chart", "doc-sweep-chart", "not-prose");
    this.currentMs = opts.initialMs ?? 2.15; // Mid-Pass 2 (Right -> Left) on R3 by default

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
            <button type="button" class="doc-sweep-step-btn" data-sweep-prev title="Previous channel visit" aria-label="Previous channel visit">&lsaquo; Prev</button>
            <button type="button" class="doc-sweep-step-btn" data-sweep-next title="Next channel visit" aria-label="Next channel visit">Next &rsaquo;</button>
          </div>
          <div class="doc-radio-legend" aria-label="Sweep waterfall legend">
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-slap"></span><span>PLL Tune (~68 us)</span></span>
            <span class="doc-radio-legend-item"><span class="doc-sweep-heat-bar" aria-hidden="true"></span><span>Power (-86 to -52 dBm)</span></span>
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-raw"></span><span>Trimmed Outlier</span></span>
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
          if (this.endHoldSec >= 1.2) {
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
    const centers = [
      0.16,
      ...SWEEP_VISITS.map((v) => Number(((v.sampleStartMs + v.endMs) * 0.5).toFixed(3))),
      6.28,
    ];
    if (delta > 0) {
      const next = centers.find((c) => c > this.currentMs + 0.04);
      this.currentMs = next !== undefined ? next : centers[0];
    } else {
      let prev: number | undefined;
      for (let i = centers.length - 1; i >= 0; i--) {
        if (centers[i] < this.currentMs - 0.04) {
          prev = centers[i];
          break;
        }
      }
      this.currentMs = prev !== undefined ? prev : centers[centers.length - 1];
    }
    this.syncUi();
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
    const cssH = Math.max(320, Math.round(rect.height || 368));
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
    const padR = compact ? 54 : 68;
    const plotW = Math.max(140, cssW - padL - padR);

    const headerTop = 4;
    const specTop = 36;
    const specH = 48;
    const specBottom = specTop + specH;
    const wfTop = specBottom + 14;
    const wfBottom = cssH - 10;
    const wfH = Math.max(150, wfBottom - wfTop);

    this.wfTop = wfTop;
    this.wfBottom = wfBottom;

    const xAtMhz = (mhz: number) =>
      padL + ((mhz - FREQ_MIN_MHZ) / (FREQ_MAX_MHZ - FREQ_MIN_MHZ)) * plotW;
    const yAtMs = (ms: number) => wfTop + (ms / SWEEP_TOTAL_MS) * wfH;

    const textStrong = isDark ? "#f1f5f9" : "#0f172a";
    const textMuted = isDark ? "#94a3b8" : "#64748b";
    const amberSolid = isDark ? "#fbbf24" : "#d97706";
    const emeraldSolid = isDark ? "#34d399" : "#059669";
    const wfBg = isDark ? "#0b1019" : "#0f172a"; // Authentic dark-slate SDR spectrogram backdrop in both themes
    const wfBorder = isDark ? "rgba(148, 163, 184, 0.22)" : "rgba(15, 23, 42, 0.22)";

    const activePilotIdx =
      state.activeVisit && (state.phase === "sample" || state.phase === "hold")
        ? state.activeVisit.pilotIndex
        : -1;

    // 1. Top X-Axis Channel Headers (R1 5658 .. R8 5917)
    for (const p of SWEEP_PILOTS) {
      const cx = xAtMhz(p.freqMhz);
      const isAct = p.index === activePilotIdx;
      ctx.textAlign = "center";
      ctx.font = `700 ${compact ? 11 : 12}px "Plus Jakarta Sans", "Inter", sans-serif`;
      ctx.fillStyle = isAct ? emeraldSolid : textStrong;
      ctx.fillText(p.code, cx, headerTop + 11);

      ctx.font = `500 ${compact ? 9.5 : 10}px "JetBrains Mono", monospace`;
      ctx.fillStyle = textMuted;
      ctx.fillText(compact ? `${p.freqMhz}` : `${p.freqMhz} MHz`, cx, headerTop + 24);
    }

    // 2. Top Live 5.8 GHz Spectrum Strip + Sliding Horizontal Ping-Pong Tuner Window
    ctx.save();
    this.roundRect(ctx, padL, specTop, plotW, specH, 7);
    ctx.fillStyle = wfBg;
    ctx.fill();
    ctx.clip();

    // Subtle dBm horizontal gridlines inside spectrum strip
    ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
    ctx.lineWidth = 1;
    for (const dbmTick of [-80, -65]) {
      const gy = specBottom - ((dbmTick - -95) / 50) * specH;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    // Draw continuous 5.8 GHz RF spectrum curve (4 VTX humps over -90.5 dBm noise floor)
    const jitter = state.tMs * 18;
    const specGrad = ctx.createLinearGradient(0, specBottom, 0, specTop);
    specGrad.addColorStop(0, "rgba(79, 70, 229, 0.12)");
    specGrad.addColorStop(0.55, "rgba(14, 165, 233, 0.32)");
    specGrad.addColorStop(1, "rgba(52, 211, 153, 0.52)");

    ctx.beginPath();
    const steps = 150;
    for (let i = 0; i <= steps; i++) {
      const mhz = FREQ_MIN_MHZ + ((FREQ_MAX_MHZ - FREQ_MIN_MHZ) * i) / steps;
      const dbm = spectrumDbmAt(mhz, jitter);
      const sx = xAtMhz(mhz);
      const sy = specBottom - 3 - Math.max(0, Math.min(1, (dbm - -94) / 46)) * (specH - 8);
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.lineTo(padL + plotW, specBottom);
    ctx.lineTo(padL, specBottom);
    ctx.closePath();
    ctx.fillStyle = specGrad;
    ctx.fill();

    // Sliding ~10 MHz DFT Tuner Bracket moving horizontally left <-> right!
    if (state.tunedFreqMhz !== null) {
      const tx = xAtMhz(state.tunedFreqMhz);
      const colW = Math.max(26, (18 / (FREQ_MAX_MHZ - FREQ_MIN_MHZ)) * plotW);
      const isHop = state.phase === "hop";
      const tuneColor = isHop ? "#fbbf24" : "#34d399";
      ctx.fillStyle = isHop ? "rgba(251, 191, 36, 0.2)" : "rgba(52, 211, 153, 0.24)";
      ctx.fillRect(tx - colW * 0.5, specTop + 1, colW, specH - 2);
      ctx.strokeStyle = tuneColor;
      ctx.lineWidth = 1.8;
      ctx.strokeRect(tx - colW * 0.5, specTop + 1, colW, specH - 2);

      // Direction arrow badge inside tuner head
      if (state.activeVisit) {
        const goingRight = (state.activeVisit.passIndex & 1) === 0;
        ctx.fillStyle = tuneColor;
        ctx.font = `700 11px "Inter", sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(goingRight ? "\u2192" : "\u2190", tx, specTop + 12);
      }
    }
    ctx.restore();

    ctx.save();
    this.roundRect(ctx, padL, specTop, plotW, specH, 7);
    ctx.strokeStyle = wfBorder;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Left label for Spectrum strip
    ctx.textAlign = "right";
    ctx.font = `600 9.5px "JetBrains Mono", monospace`;
    ctx.fillStyle = textMuted;
    ctx.fillText("RF", padL - 7, specTop + specH * 0.5 - 2);
    ctx.fillText("dBm", padL - 7, specTop + specH * 0.5 + 9);

    // 3. Main 0.0 -> 7.0 ms Waterfall Stage
    ctx.save();
    this.roundRect(ctx, padL, wfTop, plotW, wfH, 8);
    ctx.fillStyle = wfBg;
    ctx.fill();
    ctx.clip();

    const colW = Math.max(34, Math.min(62, (26 / (FREQ_MAX_MHZ - FREQ_MIN_MHZ)) * plotW));

    // Ambient continuous VTX carrier columns down the waterfall (faint unmeasured RF energy in the air)
    const revealedY = yAtMs(state.tMs);
    for (const p of SWEEP_PILOTS) {
      const cx = xAtMhz(p.freqMhz);
      const bgGrad = ctx.createLinearGradient(cx - colW * 0.55, 0, cx + colW * 0.55, 0);
      bgGrad.addColorStop(0, "rgba(15, 23, 42, 0)");
      bgGrad.addColorStop(0.25, waterfallColorForDbm(p.packedDbm, 0.08));
      bgGrad.addColorStop(0.5, waterfallColorForDbm(p.packedDbm, 0.16));
      bgGrad.addColorStop(0.75, waterfallColorForDbm(p.packedDbm, 0.08));
      bgGrad.addColorStop(1, "rgba(15, 23, 42, 0)");
      ctx.fillStyle = bgGrad;
      ctx.fillRect(cx - colW * 0.55, wfTop, colW * 1.1, wfH);

      // Center frequency guide
      ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx, wfTop);
      ctx.lineTo(cx, wfBottom);
      ctx.stroke();
    }

    // Horizontal millisecond gridlines (0..7 ms)
    for (let ms = 1; ms < 7; ms++) {
      const gy = yAtMs(ms);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.11)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    // Trim & Pack zone at bottom of waterfall (6.00 to 7.00 ms)
    const trimY = yAtMs(TRIM_START_MS);
    ctx.fillStyle = "rgba(14, 165, 233, 0.11)";
    ctx.fillRect(padL, trimY, plotW, wfBottom - trimY);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, trimY);
    ctx.lineTo(padL + plotW, trimY);
    ctx.stroke();

    // 4. Horizontal Ping-Pong Zig-Zag Trajectory down the waterfall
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

    // Future ping-pong guide path (dashed)
    ctx.save();
    ctx.setLineDash([3.5, 3.5]);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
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

    // Traversed active ping-pong trace up to state.tMs
    const traceLimitMs = Math.min(state.tMs, TRIM_START_MS);
    if (traceLimitMs > 0) {
      ctx.save();
      ctx.strokeStyle = "#fbbf24";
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

    // 5. Draw all 20 Waterfall Signal Burst Tiles along the 4 channel columns
    const trimmedDone = state.tMs >= TRIM_START_MS;
    this.hitBoxes = [];

    for (const v of SWEEP_VISITS) {
      const pilot = SWEEP_PILOTS[v.pilotIndex];
      const cx = xAtMhz(pilot.freqMhz);
      const bx = cx - colW * 0.5;
      const sy = yAtMs(v.sampleStartMs);
      const ey = yAtMs(v.endMs);
      const bh = Math.max(13, ey - sy + 6); // Slight visual height boost so waterfall scanlines & dBm readouts are super clear
      const by = (sy + ey) * 0.5 - bh * 0.5;

      this.hitBoxes.push({ visitIndex: v.visitIndex, x: bx, y: by, w: colW, h: bh });

      const isDone = state.tMs >= v.endMs;
      const isSampling = state.tMs >= v.sampleStartMs && state.tMs < v.endMs;
      const isTrimmed = trimmedDone && v.outlierKind !== null;

      ctx.save();
      this.roundRect(ctx, bx, by, colW, bh, 4.5);

      if (isDone || isSampling) {
        if (isTrimmed) {
          ctx.fillStyle = "rgba(30, 41, 59, 0.72)";
          ctx.fill();
          ctx.strokeStyle = "rgba(148, 163, 184, 0.32)";
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.font = `600 ${compact ? 8.5 : 9.5}px "JetBrains Mono", monospace`;
          ctx.textAlign = "center";
          ctx.fillStyle = "rgba(148, 163, 184, 0.75)";
          ctx.fillText(v.readingDbm.toFixed(1), cx, by + bh * 0.5 + 3.2);

          ctx.strokeStyle = "rgba(248, 113, 113, 0.78)";
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(bx + 5, by + bh * 0.5);
          ctx.lineTo(bx + colW - 5, by + bh * 0.5);
          ctx.stroke();
        } else {
          // Authentic horizontal spectrogram heat gradient (brighter carrier core in center, tapering to DFT bin edges)
          ctx.save();
          ctx.clip();
          const tileGrad = ctx.createLinearGradient(bx, 0, bx + colW, 0);
          tileGrad.addColorStop(0, waterfallColorForDbm(v.readingDbm - 9, 0.65));
          tileGrad.addColorStop(0.22, waterfallColorForDbm(v.readingDbm, 0.92));
          tileGrad.addColorStop(0.5, waterfallColorForDbm(v.readingDbm + 3, 0.98));
          tileGrad.addColorStop(0.78, waterfallColorForDbm(v.readingDbm, 0.92));
          tileGrad.addColorStop(1, waterfallColorForDbm(v.readingDbm - 9, 0.65));
          ctx.fillStyle = tileGrad;

          const fillRatio = isSampling
            ? Math.min(1, 0.25 + ((state.tMs - v.sampleStartMs) / Math.max(0.01, v.endMs - v.sampleStartMs)) * 0.75)
            : 1;
          ctx.fillRect(bx, by, colW, bh * fillRatio);

          // Fine waterfall OFDM scanlines inside the burst
          ctx.fillStyle = "rgba(15, 23, 42, 0.22)";
          for (let ly = by + 2; ly < by + bh * fillRatio; ly += 3) {
            ctx.fillRect(bx, ly, colW, 1);
          }
          ctx.restore();

          this.roundRect(ctx, bx, by, colW, bh, 4.5);
          ctx.strokeStyle = isSampling ? "#ffffff" : waterfallColorForDbm(v.readingDbm + 4, 0.95);
          ctx.lineWidth = isSampling ? 1.8 : 1.2;
          ctx.stroke();

          // Dark pill backdrop behind dBm number so it stays legible over both bright yellow and deep blue waterfall tiles
          const labelTxt = isSampling ? "512" : v.readingDbm.toFixed(1);
          ctx.font = `700 ${compact ? 8.5 : 9.5}px "JetBrains Mono", monospace`;
          const tw = ctx.measureText(labelTxt).width + 7;
          this.roundRect(ctx, cx - tw * 0.5, by + bh * 0.5 - 6, tw, 12, 3);
          ctx.fillStyle = "rgba(11, 16, 25, 0.72)";
          ctx.fill();

          ctx.textAlign = "center";
          ctx.fillStyle = "#f8fafc";
          ctx.fillText(labelTxt, cx, by + bh * 0.5 + 3.2);
        }
      } else {
        ctx.fillStyle = "rgba(15, 23, 42, 0.45)";
        ctx.fill();
        ctx.setLineDash([2.5, 2.5]);
        ctx.strokeStyle = "rgba(148, 163, 184, 0.24)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. Packed 1-byte output pills at the bottom of each channel column when tMs >= 6.0 ms
    if (trimmedDone) {
      const packCy = (trimY + wfBottom) * 0.5;
      for (const p of SWEEP_PILOTS) {
        const cx = xAtMhz(p.freqMhz);
        const pw = colW + 4;
        const ph = Math.min(22, (wfBottom - trimY) * 0.72);
        ctx.save();
        this.roundRect(ctx, cx - pw * 0.5, packCy - ph * 0.5, pw, ph, 5);
        ctx.fillStyle = "rgba(14, 165, 233, 0.24)";
        ctx.fill();
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 1.4;
        ctx.stroke();

        ctx.font = `700 ${compact ? 8.5 : 9.5}px "JetBrains Mono", monospace`;
        ctx.textAlign = "center";
        ctx.fillStyle = "#e0f2fe";
        ctx.fillText(p.packedDbm.toFixed(1), cx, packCy + 3.3);
        ctx.restore();
      }
    }

    // 7. Horizontal Playhead Scanline sweeping down the waterfall + glowing Tuner intersection dot
    ctx.save();
    ctx.strokeStyle = "rgba(248, 250, 252, 0.85)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padL, revealedY);
    ctx.lineTo(padL + plotW, revealedY);
    ctx.stroke();

    if (state.tunedFreqMhz !== null && state.tMs < TRIM_START_MS && state.phase !== "sample") {
      const dotX = xAtMhz(state.tunedFreqMhz);
      const isHop = state.phase === "hop";
      const dotColor = isHop ? "#fbbf24" : "#34d399";
      ctx.beginPath();
      ctx.arc(dotX, revealedY, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = isHop ? "rgba(251, 191, 36, 0.3)" : "rgba(52, 211, 153, 0.34)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(dotX, revealedY, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = "#0b1019";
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
    ctx.font = `500 10px "JetBrains Mono", monospace`;
    ctx.fillStyle = textMuted;
    ctx.textAlign = "right";
    for (let ms = 0; ms <= 7; ms++) {
      const ty = yAtMs(ms);
      const clampedY = Math.max(wfTop + 7, Math.min(wfBottom - 2, ty + 3));
      ctx.fillText(`${ms} ms`, padL - 7, clampedY);
    }

    ctx.textAlign = "left";
    ctx.font = `600 ${compact ? 9.5 : 10.5}px "Inter", sans-serif`;
    for (let p = 0; p < PASS_COUNT; p++) {
      const pStart = PASS_STARTS_MS[p];
      const pEnd = p + 1 < PASS_COUNT ? PASS_STARTS_MS[p + 1] : TRIM_START_MS;
      const my = (yAtMs(pStart) + yAtMs(pEnd)) * 0.5;
      const isCurrentPass = state.activeVisit?.passIndex === p && state.tMs < TRIM_START_MS;
      ctx.fillStyle = isCurrentPass ? amberSolid : textMuted;
      const arrow = p % 2 === 0 ? "\u2192" : "\u2190";
      ctx.fillText(`Pass ${p + 1} ${arrow}`, padL + plotW + 7, my + 3.5);
    }

    const trimMidY = (yAtMs(TRIM_START_MS) + wfBottom) * 0.5;
    ctx.fillStyle = state.tMs >= TRIM_START_MS ? (isDark ? "#38bdf8" : "#0284c7") : textMuted;
    ctx.fillText(compact ? "Pack" : "Trim/Pack", padL + plotW + 7, trimMidY + 3.5);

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
