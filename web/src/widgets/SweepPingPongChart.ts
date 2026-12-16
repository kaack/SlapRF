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
  fromPilotIndex: number | null; // null on very first hop from band midpoint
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
const TRIM_START_MS = 6.0;
const LEAVE_START_MS = 6.58;
const PLAYBACK_DURATION_SEC = 6.6; // ~940x slow-motion so each hop & 512-sample burst is clear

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
  tunedPilotIndex: number | null; // fractional during hop for smooth tuner Y position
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
      tunedPilotIndex: 1.5,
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
      tunedPilotIndex: null,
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
      tunedPilotIndex: 3,
      badgeText: "Trim Outliers & Pack 4 Bytes (6.00-6.58 ms)",
      badgeTone: "med",
      detailText:
        "Sorts all 5 visit readings per channel, drops each pilot's highest and lowest outliers, averages the middle 3 visits, and packs 1 byte (0.5 dB steps) per pilot.",
    };
  }

  for (let i = 0; i < SWEEP_VISITS.length; i++) {
    const v = SWEEP_VISITS[i];
    const pilot = SWEEP_PILOTS[v.pilotIndex];
    const dirLabel = (v.passIndex & 1) === 0 ? "Forward" : "Reverse";

    if (!v.isTurnaround && tMs >= v.hopStartMs && tMs < v.sampleStartMs) {
      const u = (tMs - v.hopStartMs) / Math.max(0.001, v.sampleStartMs - v.hopStartMs);
      const fromRow = v.fromPilotIndex !== null ? v.fromPilotIndex : 1.5;
      const interpRow = fromRow + (v.pilotIndex - fromRow) * u;
      const fromLabel =
        v.fromPilotIndex !== null
          ? `${SWEEP_PILOTS[v.fromPilotIndex].code} (${SWEEP_PILOTS[v.fromPilotIndex].freqMhz} MHz)`
          : "5785 MHz midpoint";
      const deltaMhz =
        v.fromPilotIndex !== null
          ? Math.abs(pilot.freqMhz - SWEEP_PILOTS[v.fromPilotIndex].freqMhz)
          : Math.abs(pilot.freqMhz - 5785);
      return {
        tMs,
        phase: "hop",
        activeVisit: v,
        tunedPilotIndex: interpRow,
        badgeText: `PLL Tune -> ${pilot.code} ${pilot.freqMhz} MHz (~68 us)`,
        badgeTone: "slap",
        detailText: `Pass ${v.passIndex + 1}/5 (${dirLabel}): retunes the 5.8 GHz analog synthesizer ${deltaMhz} MHz from ${fromLabel} to ${pilot.code} and waits for VCO lock.`,
      };
    }

    if (tMs >= v.sampleStartMs && tMs <= v.endMs) {
      if (v.isTurnaround && tMs - v.sampleStartMs < 0.06) {
        return {
          tMs,
          phase: "sample",
          activeVisit: v,
          tunedPilotIndex: v.pilotIndex,
          badgeText: `${pilot.code} (${pilot.freqMhz} MHz) · 0 us Turnaround`,
          badgeTone: "ok",
          detailText: `Pass ${v.passIndex + 1}/5 bounce on ${pilot.code}: radio stayed on ${pilot.freqMhz} MHz from Pass ${v.passIndex}, capturing 512 samples immediately (${v.readingDbm.toFixed(1)} dBm) with 0 us hop.`,
        };
      }
      return {
        tMs,
        phase: "sample",
        activeVisit: v,
        tunedPilotIndex: v.pilotIndex,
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
        tunedPilotIndex: v.pilotIndex,
        badgeText: `Hold on ${pilot.code} (${pilot.freqMhz} MHz) · Pass Pacing`,
        badgeTone: "",
        detailText: `Holds on ${pilot.code} before reversing direction for Pass ${v.passIndex + 2}/5 so visits stay spread >= 0.8 ms apart across the 7 ms window to catch digital VTX packet bursts.`,
      };
    }
  }

  return {
    tMs,
    phase: "trim",
    activeVisit: null,
    tunedPilotIndex: 3,
    badgeText: "Trim Outliers & Pack 4 Bytes",
    badgeTone: "med",
    detailText:
      "Sorts all 5 visit readings per channel, drops each pilot's highest and lowest outliers, and packs 1 byte (0.5 dB steps) per pilot.",
  };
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
  private plotLeft = 104;
  private plotRight = 600;

  constructor(host: HTMLElement, opts: SweepPingPongChartOptions = {}) {
    this.host = host;
    this.host.classList.add("doc-dsp-chart", "doc-radio-chart", "doc-sweep-chart", "not-prose");
    this.currentMs = opts.initialMs ?? 2.08; // Paused mid-Pass 2 (Reverse) on R6 by default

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
          <div class="doc-radio-legend" aria-label="Sweep activity legend">
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-slap"></span><span>PLL Tune (~68 us)</span></span>
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-zp"></span><span>512-Sample Burst</span></span>
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-raw"></span><span>Trimmed Outlier</span></span>
          </div>
        </div>
        <div class="doc-sweep-stage">
          <canvas class="doc-sweep-canvas" data-sweep-canvas aria-label="Animated 7 ms 4-pilot ping-pong 5.8 GHz frequency sweep"></canvas>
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
          if (this.endHoldSec >= 1.15) {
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
      if (rect.width <= 0) return;
      const lx = clientX - rect.left;
      const ly = clientY - rect.top;

      if (snapVisit) {
        for (const hb of this.hitBoxes) {
          if (lx >= hb.x - 3 && lx <= hb.x + hb.w + 3 && ly >= hb.y - 3 && ly <= hb.y + hb.h + 3) {
            const v = SWEEP_VISITS[hb.visitIndex];
            this.currentMs = (v.sampleStartMs + v.endMs) * 0.5;
            this.syncUi();
            return;
          }
        }
      }

      const spanW = Math.max(1, this.plotRight - this.plotLeft);
      const rel = Math.max(0, Math.min(1, (lx - this.plotLeft) / spanW));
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
    const cssH = Math.max(220, Math.round(rect.height || 248));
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
    const compact = cssW < 520;
    const padL = compact ? 64 : 76;
    const padR = 16;
    const padT = 42;
    const padB = 14;
    const plotW = Math.max(100, cssW - padL - padR);
    const plotH = Math.max(120, cssH - padT - padB);

    this.plotLeft = padL;
    this.plotRight = padL + plotW;

    const xAt = (ms: number) => padL + (ms / SWEEP_TOTAL_MS) * plotW;
    const rowH = plotH / SWEEP_PILOTS.length;
    const yAt = (pilotRow: number) => padT + (pilotRow + 0.5) * rowH;

    const textStrong = isDark ? "#f1f5f9" : "#0f172a";
    const textMuted = isDark ? "#94a3b8" : "#64748b";
    const gridLine = isDark ? "rgba(148, 163, 184, 0.14)" : "rgba(15, 23, 42, 0.08)";
    const bandAlt = isDark ? "rgba(30, 41, 59, 0.35)" : "rgba(241, 245, 249, 0.72)";
    const emeraldSolid = isDark ? "#34d399" : "#059669";
    const emeraldFill = isDark ? "rgba(52, 211, 153, 0.22)" : "rgba(16, 185, 129, 0.16)";
    const emeraldActiveFill = isDark ? "rgba(52, 211, 153, 0.34)" : "rgba(16, 185, 129, 0.26)";
    const amberSolid = isDark ? "#fbbf24" : "#d97706";
    const blueFill = isDark ? "rgba(56, 189, 248, 0.13)" : "rgba(2, 132, 199, 0.08)";
    const blueText = isDark ? "#7dd3fc" : "#0369a1";

    // 1. Pass background bands + Pass direction headers
    for (let p = 0; p < PASS_COUNT; p++) {
      const pStart = PASS_STARTS_MS[p];
      const pEnd = p + 1 < PASS_COUNT ? PASS_STARTS_MS[p + 1] : TRIM_START_MS;
      const bx = xAt(pStart);
      const bw = xAt(pEnd) - bx;
      if (p % 2 === 1) {
        ctx.fillStyle = bandAlt;
        ctx.fillRect(bx, padT, bw, plotH);
      }
      ctx.fillStyle = textMuted;
      ctx.font = `600 ${compact ? 10 : 11}px "Inter", sans-serif`;
      ctx.textAlign = "center";
      const arrow = p % 2 === 0 ? "\u2193" : "\u2191";
      ctx.fillText(`Pass ${p + 1} ${arrow}`, bx + bw * 0.5, 14);
    }

    // Trim & Pack band on the right (6.00 to 6.58 ms)
    const trimX = xAt(TRIM_START_MS);
    const trimW = xAt(SWEEP_TOTAL_MS) - trimX;
    ctx.fillStyle = blueFill;
    ctx.fillRect(trimX, padT, trimW, plotH);
    ctx.fillStyle = blueText;
    ctx.font = `600 ${compact ? 10 : 11}px "Inter", sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(compact ? "Pack" : "Trim & Pack", trimX + trimW * 0.5, 14);

    // 2. Time axis ticks (0 ms .. 7 ms)
    ctx.font = `500 10.5px "JetBrains Mono", monospace`;
    ctx.fillStyle = textMuted;
    for (let ms = 0; ms <= 7; ms++) {
      const tx = xAt(ms);
      ctx.strokeStyle = gridLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(tx, padT - 4);
      ctx.lineTo(tx, padT + plotH);
      ctx.stroke();

      ctx.textAlign = ms === 0 ? "left" : ms === 7 ? "right" : "center";
      ctx.fillText(`${ms} ms`, tx, 31);
    }

    // 3. 4 Horizontal pilot channel lanes
    const activeRowHighlight =
      state.activeVisit && (state.phase === "sample" || state.phase === "hold")
        ? state.activeVisit.pilotIndex
        : -1;

    for (const p of SWEEP_PILOTS) {
      const cy = yAt(p.index);
      if (p.index === activeRowHighlight) {
        ctx.fillStyle = isDark ? "rgba(52, 211, 153, 0.08)" : "rgba(16, 185, 129, 0.07)";
        ctx.fillRect(padL, cy - rowH * 0.46, plotW, rowH * 0.92);
      }

      ctx.strokeStyle = gridLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, cy);
      ctx.lineTo(padL + plotW, cy);
      ctx.stroke();

      ctx.textAlign = "right";
      ctx.font = `700 ${compact ? 11 : 12}px "Plus Jakarta Sans", "Inter", sans-serif`;
      ctx.fillStyle = p.index === activeRowHighlight ? emeraldSolid : textStrong;
      ctx.fillText(p.code, padL - 10, cy - 2);

      ctx.font = `500 ${compact ? 9.5 : 10}px "JetBrains Mono", monospace`;
      ctx.fillStyle = textMuted;
      ctx.fillText(compact ? `${p.freqMhz}` : `${p.freqMhz} MHz`, padL - 10, cy + 11);
    }

    // 4. Build continuous tuner ping-pong polyline keypoints (tMs, rowFloat)
    const pathPts: Array<{ t: number; r: number }> = [
      { t: 0, r: 1.5 },
      { t: PASS_STARTS_MS[0], r: 1.5 },
    ];
    for (const v of SWEEP_VISITS) {
      if (!v.isTurnaround) {
        const prevR = v.fromPilotIndex !== null ? v.fromPilotIndex : 1.5;
        pathPts.push({ t: v.hopStartMs, r: prevR });
      }
      pathPts.push({ t: v.sampleStartMs, r: v.pilotIndex });
      pathPts.push({ t: v.endMs, r: v.pilotIndex });
    }
    pathPts.push({ t: TRIM_START_MS, r: 3 });

    // Future guide path (dashed)
    ctx.save();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = isDark ? "rgba(148, 163, 184, 0.28)" : "rgba(100, 116, 139, 0.28)";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    pathPts.forEach((pt, idx) => {
      const px = xAt(pt.t);
      const py = yAt(pt.r);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.restore();

    // Traversed active ping-pong trace up to state.tMs
    const traceLimitMs = Math.min(state.tMs, TRIM_START_MS);
    if (traceLimitMs > 0) {
      ctx.save();
      ctx.strokeStyle = amberSolid;
      ctx.lineWidth = 2.1;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(xAt(pathPts[0].t), yAt(pathPts[0].r));
      for (let i = 1; i < pathPts.length; i++) {
        const prev = pathPts[i - 1];
        const cur = pathPts[i];
        if (traceLimitMs >= cur.t) {
          ctx.lineTo(xAt(cur.t), yAt(cur.r));
        } else {
          if (traceLimitMs > prev.t) {
            const u = (traceLimitMs - prev.t) / Math.max(0.0001, cur.t - prev.t);
            const r = prev.r + (cur.r - prev.r) * u;
            ctx.lineTo(xAt(traceLimitMs), yAt(r));
          }
          break;
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // 5. Draw all 20 sample capture pills
    const trimmedDone = state.tMs >= TRIM_START_MS;
    const pillH = Math.min(28, rowH * 0.66);
    this.hitBoxes = [];

    for (const v of SWEEP_VISITS) {
      const sx = xAt(v.sampleStartMs);
      const ex = xAt(v.endMs);
      const pw = Math.max(14, ex - sx);
      const py = yAt(v.pilotIndex) - pillH * 0.5;
      this.hitBoxes.push({ visitIndex: v.visitIndex, x: sx, y: py, w: pw, h: pillH });

      const isDone = state.tMs >= v.endMs;
      const isSampling = state.tMs >= v.sampleStartMs && state.tMs < v.endMs;
      const isTrimmed = trimmedDone && v.outlierKind !== null;

      ctx.save();
      this.roundRect(ctx, sx, py, pw, pillH, 5);
      if (isSampling) {
        ctx.fillStyle = emeraldActiveFill;
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = emeraldSolid;
        ctx.stroke();

        // Animated mini 512-sample I/Q RF waveform inside the active pill
        const progress = (state.tMs - v.sampleStartMs) / Math.max(0.01, v.endMs - v.sampleStartMs);
        ctx.beginPath();
        const waveW = Math.max(4, (pw - 4) * Math.min(1, 0.25 + progress * 0.75));
        const midY = py + pillH * 0.5;
        for (let wx = 0; wx <= waveW; wx += 1.5) {
          const phase = wx * 0.95 + state.tMs * 42;
          const amp = Math.sin(phase) * Math.cos(wx * 0.35) * (pillH * 0.27);
          if (wx === 0) ctx.moveTo(sx + 2 + wx, midY + amp);
          else ctx.lineTo(sx + 2 + wx, midY + amp);
        }
        ctx.strokeStyle = emeraldSolid;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else if (isDone) {
        if (isTrimmed) {
          ctx.fillStyle = isDark ? "rgba(148, 163, 184, 0.1)" : "rgba(148, 163, 184, 0.14)";
          ctx.fill();
          ctx.lineWidth = 1;
          ctx.strokeStyle = isDark ? "rgba(148, 163, 184, 0.26)" : "rgba(100, 116, 139, 0.28)";
          ctx.stroke();
        } else {
          ctx.fillStyle = emeraldFill;
          ctx.fill();
          ctx.lineWidth = 1.3;
          ctx.strokeStyle = isDark ? "rgba(52, 211, 153, 0.48)" : "rgba(5, 150, 105, 0.42)";
          ctx.stroke();
        }

        if (isTrimmed) {
          ctx.strokeStyle = isDark ? "rgba(248, 113, 113, 0.72)" : "rgba(220, 38, 38, 0.62)";
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(sx + 3, py + pillH - 4);
          ctx.lineTo(sx + pw - 3, py + 4);
          ctx.stroke();
        } else if (pw >= 26) {
          ctx.font = `600 9px "JetBrains Mono", monospace`;
          ctx.textAlign = "center";
          ctx.fillStyle = isDark ? "#a7f3d0" : "#065f46";
          ctx.fillText(`${Math.round(v.readingDbm)}`, sx + pw * 0.5, py + pillH * 0.5 + 3);
        }
      } else {
        ctx.fillStyle = isDark ? "rgba(15, 23, 42, 0.35)" : "rgba(255, 255, 255, 0.7)";
        ctx.fill();
        ctx.setLineDash([2.5, 2.5]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = isDark ? "rgba(148, 163, 184, 0.28)" : "rgba(100, 116, 139, 0.3)";
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. Packed 1-byte output badges in the Trim & Pack zone when tMs >= 6.0 ms
    if (trimmedDone && trimW >= 34) {
      for (const p of SWEEP_PILOTS) {
        const cy = yAt(p.index);
        ctx.font = `700 ${compact ? 9 : 10}px "JetBrains Mono", monospace`;
        ctx.textAlign = "center";
        ctx.fillStyle = blueText;
        ctx.fillText(`${p.packedDbm.toFixed(1)}`, trimX + trimW * 0.5, cy + 3.5);
      }
    }

    // 7. Playhead cursor line & live tuner dot
    const curX = xAt(state.tMs);
    ctx.save();
    ctx.strokeStyle = textStrong;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(curX, padT - 4);
    ctx.lineTo(curX, padT + plotH + 2);
    ctx.stroke();

    if (state.tunedPilotIndex !== null && state.tMs < TRIM_START_MS) {
      const dotY = yAt(state.tunedPilotIndex);
      const dotColor = state.phase === "hop" ? amberSolid : emeraldSolid;
      ctx.beginPath();
      ctx.arc(curX, dotY, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = state.phase === "hop" ? "rgba(245, 158, 11, 0.26)" : "rgba(16, 185, 129, 0.28)";
      ctx.fill();

      ctx.beginPath();
      ctx.arc(curX, dotY, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = isDark ? "#0f172a" : "#ffffff";
      ctx.stroke();
    }
    ctx.restore();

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
