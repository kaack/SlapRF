export type DspScenarioId = "bursts" | "multipath" | "fast90";

export interface DspSamplePoint {
  t: number;
  rssi: number;
}

export interface SlapRFDspResult {
  pts: DspSamplePoint[];
  med: number[];
  slap: number[];
  zpFull: Array<number | null>;
  envPeakVal: number;
  envPeakT: number;
  zpPeakVal: number;
  refinedT: number;
  confirmT: number;
  enterT: number;
  exitT: number;
}

const T_MIN = -340;
const T_MAX = 600;
const DT = 10; // 100 Hz sweep (10 ms per sample)
const ENTER_DBM = -58;
const EXIT_DBM = -66;
const DBM_MIN = -96;
const DBM_MAX = -18;

const EXPAND_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 4 20 4 20 9"/><line x1="20" y1="4" x2="14" y2="10"/><polyline points="9 20 4 20 4 15"/><line x1="4" y1="20" x2="10" y2="14"/></svg>`;
const COLLAPSE_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="19 9 15 9 15 5"/><line x1="15" y1="9" x2="20" y2="4"/><polyline points="5 15 9 15 9 19"/><line x1="9" y1="15" x2="4" y2="20"/></svg>`;

function detNoise(i: number): number {
  const x = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x) - 0.5;
}

export function generateDspScenarioSamples(kind: DspScenarioId): DspSamplePoint[] {
  const pts: DspSamplePoint[] = [];
  let idx = 0;
  for (let t = T_MIN; t <= T_MAX; t += DT, idx++) {
    const floor = -90 + detNoise(idx) * 2.2;
    let rssi = floor;

    if (kind === "bursts") {
      // Digital VTX packet duty-cycle bursts: 30 ms active bursts separated by 20 ms deep inter-packet drops
      const u = t / 120;
      const bell = -90 + 58 / (1 + u * u);
      const slot = ((idx % 5) + 5) % 5;
      if (slot <= 2) {
        rssi = bell + detNoise(idx + 31) * 1.3;
      } else {
        rssi = Math.max(floor, Math.min(-77, bell - 42) + detNoise(idx + 7) * 1.8);
      }
      // Single-sweep RF coexistence spike well before gate entry (-250 ms) to show Stage 1 spike rejection
      if (t === -250) {
        rssi = -51.5;
      }
    } else if (kind === "multipath") {
      // Continuous carrier with a deep Rayleigh destructive-interference notch near the gate plane
      const u = t / 135;
      const bell = -90 + 55 / (1 + u * u);
      const notch = 38 * Math.exp(-Math.pow((t - 10) / 26, 2));
      rssi = Math.max(floor, bell - notch + detNoise(idx + 11) * 1.3);
      if (t === -260) {
        rssi = -52.0;
      }
    } else {
      // 90 mph race pass: narrow ~46 ms half-width proximity crest
      const u = t / 46;
      const bell = -90 + 56 / (1 + u * u);
      rssi = Math.max(floor, bell + detNoise(idx + 53) * 1.5);
      if (t === -240) {
        rssi = -53.0;
      }
    }
    pts.push({ t, rssi: Math.min(-24, Math.max(-94, rssi)) });
  }
  return pts;
}

export function runSlapRFDspPipeline(kind: DspScenarioId): SlapRFDspResult {
  const pts = generateDspScenarioSamples(kind);
  const n = pts.length;

  // Stage 1: 70 ms interquartile trimmed-mean pre-filter (strips single-sweep RF impulses)
  const med = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const win: number[] = [];
    for (let j = i; j >= 0 && pts[i].t - pts[j].t <= 70; j--) {
      win.push(pts[j].rssi);
    }
    win.sort((a, b) => a - b);
    if (win.length >= 5) {
      const trim = Math.floor(win.length / 4);
      const mid = win.slice(trim, win.length - trim);
      med[i] = mid.reduce((acc, v) => acc + v, 0) / mid.length;
    } else {
      med[i] = win[Math.floor(win.length / 2)];
    }
  }

  // Stage 2: Asymmetric 2-pole envelope (14 ms fast attack / 45+35 ms steady / 85+40 ms slow release)
  // Notice single-sample spikes (duration 10 ms) are suppressed via med pre-check before triggering fast attack
  const st1 = new Array<number>(n);
  const slap = new Array<number>(n);
  st1[0] = med[0];
  slap[0] = med[0];
  let inGate = false;
  let enterIdx = -1;
  let exitIdx = -1;
  let envPeakVal = -120;
  let envPeakIdx = 0;
  let confirmIdx = -1;

  for (let i = 1; i < n; i++) {
    // Reject isolated 1-sample upward RF impulse while preserving multi-sample packet bursts
    const isSingleSampleImpulse =
      i + 1 < n &&
      pts[i].rssi - pts[i - 1].rssi > 18 &&
      pts[i].rssi - pts[i + 1].rssi > 18;
    const cleanIn = isSingleSampleImpulse ? med[i] : pts[i].rssi;

    const diff1 = cleanIn - st1[i - 1];
    const tau1 = diff1 > 2.5 ? 14 : diff1 < -2.5 ? 85 : 45;
    st1[i] = st1[i - 1] + (1 - Math.exp(-DT / tau1)) * diff1;

    const diff2 = st1[i] - slap[i - 1];
    const tau2 = diff2 > 2.5 ? 14 : diff2 < -2.5 ? 40 : 35;
    slap[i] = slap[i - 1] + (1 - Math.exp(-DT / tau2)) * diff2;

    if (!inGate && exitIdx < 0 && slap[i] >= ENTER_DBM) {
      inGate = true;
      enterIdx = i;
      envPeakVal = slap[i];
      envPeakIdx = i;
    } else if (inGate) {
      if (slap[i] > envPeakVal) {
        envPeakVal = slap[i];
        envPeakIdx = i;
      }
      const sinceEnter = pts[i].t - pts[enterIdx].t;
      const sincePeak = pts[i].t - pts[envPeakIdx].t;
      if (
        confirmIdx < 0 &&
        ((sinceEnter >= 140 && sincePeak >= 110 && envPeakVal - slap[i] >= 2.2) ||
          slap[i] <= EXIT_DBM)
      ) {
        confirmIdx = i;
      }
      if (slap[i] <= EXIT_DBM) {
        exitIdx = i;
        inGate = false;
      }
    }
  }
  if (confirmIdx < 0) {
    confirmIdx = Math.min(n - 1, envPeakIdx + 14);
  }
  if (exitIdx < 0) {
    exitIdx = Math.min(n - 1, confirmIdx + 18);
  }

  // Stage 3: Retroactive zero-phase forward-backward (filtfilt, 45 ms) + squared-excess centroid (top 2.0 dB)
  const wStart = Math.max(0, enterIdx - 6);
  const wEnd = confirmIdx;
  const wLen = wEnd - wStart + 1;
  const centered = new Array<number>(wLen);
  for (let k = 0; k < wLen; k++) {
    const vals: number[] = [];
    for (let d = -2; d <= 2; d++) {
      const idx = Math.min(wEnd, Math.max(wStart, wStart + k + d));
      vals.push(pts[idx].rssi);
    }
    vals.sort((a, b) => a - b);
    centered[k] = kind === "bursts" ? vals[vals.length - 2] : vals[2];
  }

  const fwd = new Array<number>(wLen);
  fwd[0] = centered[0];
  const az = 1 - Math.exp(-DT / 45);
  for (let k = 1; k < wLen; k++) {
    fwd[k] = fwd[k - 1] + az * (centered[k] - fwd[k - 1]);
  }
  const zp = new Array<number>(wLen);
  zp[wLen - 1] = fwd[wLen - 1];
  let zpMax = zp[wLen - 1];
  for (let k = wLen - 2; k >= 0; k--) {
    zp[k] = zp[k + 1] + az * (fwd[k] - zp[k + 1]);
    if (zp[k] > zpMax) zpMax = zp[k];
  }

  let num = 0;
  let den = 0;
  for (let k = 0; k < wLen; k++) {
    const ex = zp[k] - (zpMax - 2.2);
    if (ex > 0) {
      const w = ex * ex;
      num += w * pts[wStart + k].t;
      den += w;
    }
  }
  const refinedT = den > 0 ? num / den : pts[envPeakIdx].t;
  const confirmT = pts[confirmIdx].t;
  const enterT = enterIdx >= 0 ? pts[enterIdx].t : -90;
  const exitT = pts[exitIdx].t;
  const envPeakT = pts[envPeakIdx].t;

  const zpFull = new Array<number | null>(n).fill(null);
  for (let k = 0; k < wLen; k++) {
    zpFull[wStart + k] = zp[k];
  }

  return {
    pts,
    med,
    slap,
    zpFull,
    envPeakVal,
    envPeakT,
    zpPeakVal: zpMax,
    refinedT,
    confirmT,
    enterT,
    exitT,
  };
}

export interface DspFilterChartOptions {
  title?: string;
}

export class DspFilterChart {
  private readonly host: HTMLElement;
  private readonly cardEl: HTMLElement;
  private readonly stageEl: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly readoutEl: HTMLElement;
  private readonly expandBtn: HTMLButtonElement;
  private readonly statEnvBadge: HTMLElement;
  private readonly statEnvDesc: HTMLElement;
  private readonly statTurnBadge: HTMLElement;
  private readonly statTurnDesc: HTMLElement;
  private readonly statZpBadge: HTMLElement;
  private readonly statZpDesc: HTMLElement;
  private backdropEl: HTMLElement | null = null;
  private expanded = false;
  private scenario: DspScenarioId = "bursts";
  private showRaw = true;
  private showMed = true;
  private showSlap = true;
  private showZp = true;
  private hoverIdx: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private themeObserver: MutationObserver | null = null;
  private cachedResult: SlapRFDspResult;
  private readonly boundKeydown: (e: KeyboardEvent) => void;

  constructor(host: HTMLElement, opts: DspFilterChartOptions = {}) {
    this.host = host;
    this.host.classList.add("doc-dsp-chart", "not-prose");
    const title = opts.title || "How SlapRF Times a Gate Pass";

    this.cachedResult = runSlapRFDspPipeline(this.scenario);
    this.boundKeydown = (e: KeyboardEvent) => {
      if (this.expanded && e.key === "Escape") {
        e.preventDefault();
        this.setExpanded(false);
      }
    };

    this.host.innerHTML = `
      <div class="doc-dsp-card">
        <div class="doc-dsp-header">
          <div class="doc-dsp-title-wrap">
            <span class="doc-dsp-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                <path d="M2 18h3l3-11 4 14 3-9 2 6h5"></path>
              </svg>
            </span>
            <span class="doc-dsp-title"></span>
          </div>
          <div class="doc-dsp-header-controls">
            <div class="doc-case-viewer-seg" role="group" aria-label="Signal scenario">
              <button type="button" class="doc-case-viewer-seg-btn is-active" data-dsp-scenario="bursts">Packet Bursts</button>
              <button type="button" class="doc-case-viewer-seg-btn" data-dsp-scenario="multipath">Multipath Notch</button>
              <button type="button" class="doc-case-viewer-seg-btn" data-dsp-scenario="fast90">90 mph Pass</button>
            </div>
            <button type="button" class="doc-dsp-expand-btn" data-dsp-expand="1" aria-expanded="false" title="Expand chart">
              <span class="doc-dsp-expand-icon">${EXPAND_SVG}</span>
              <span class="doc-dsp-expand-label">Expand</span>
            </button>
          </div>
        </div>
        <div class="doc-dsp-toolbar">
          <div class="doc-dsp-series-list" role="group" aria-label="Toggle SlapRF pipeline stages">
            <button type="button" class="doc-dsp-chip is-active" data-dsp-series="raw" aria-pressed="true">
              <span class="doc-dsp-swatch is-raw"></span><span>Raw Signal</span>
            </button>
            <button type="button" class="doc-dsp-chip is-active" data-dsp-series="med" aria-pressed="true">
              <span class="doc-dsp-swatch is-med"></span><span>1. Spike Filter</span>
            </button>
            <button type="button" class="doc-dsp-chip is-active" data-dsp-series="slap" aria-pressed="true">
              <span class="doc-dsp-swatch is-slap"></span><span>2. Gate Envelope</span>
            </button>
            <button type="button" class="doc-dsp-chip is-active" data-dsp-series="zp" aria-pressed="true">
              <span class="doc-dsp-swatch is-zp"></span><span>3. Zero-Lag Peak</span>
            </button>
          </div>
          <div class="doc-dsp-readout" data-dsp-readout>Hover or drag across the chart to inspect signal levels</div>
        </div>
        <div class="doc-dsp-stage">
          <canvas class="doc-dsp-canvas" aria-label="Interactive SlapRF gate pass signal and voice callout chart"></canvas>
        </div>
        <div class="doc-dsp-stats">
          <div class="doc-dsp-stat-box">
            <div class="doc-dsp-stat-head">
              <span class="doc-dsp-stat-label is-med">1. Gate Envelope</span>
              <span class="doc-dsp-stat-badge" data-dsp-env-badge></span>
            </div>
            <div class="doc-dsp-stat-desc" data-dsp-env-desc></div>
          </div>
          <div class="doc-dsp-stat-box">
            <div class="doc-dsp-stat-head">
              <span class="doc-dsp-stat-label is-slap">2. Early Confirmation</span>
              <span class="doc-dsp-stat-badge" data-dsp-turn-badge></span>
            </div>
            <div class="doc-dsp-stat-desc" data-dsp-turn-desc></div>
          </div>
          <div class="doc-dsp-stat-box">
            <div class="doc-dsp-stat-head">
              <span class="doc-dsp-stat-label is-zp">3. Zero-Lag Peak &amp; Voice</span>
              <span class="doc-dsp-stat-badge" data-dsp-zp-badge></span>
            </div>
            <div class="doc-dsp-stat-desc" data-dsp-zp-desc></div>
          </div>
        </div>
      </div>
    `;

    this.cardEl = this.host.querySelector<HTMLElement>(".doc-dsp-card")!;
    this.stageEl = this.host.querySelector<HTMLElement>(".doc-dsp-stage")!;
    this.host.querySelector<HTMLElement>(".doc-dsp-title")!.textContent = title;
    this.canvas = this.host.querySelector<HTMLCanvasElement>(".doc-dsp-canvas")!;
    this.ctx = this.canvas.getContext("2d")!;
    this.readoutEl = this.host.querySelector<HTMLElement>("[data-dsp-readout]")!;
    this.expandBtn = this.host.querySelector<HTMLButtonElement>("[data-dsp-expand]")!;
    this.statEnvBadge = this.host.querySelector<HTMLElement>("[data-dsp-env-badge]")!;
    this.statEnvDesc = this.host.querySelector<HTMLElement>("[data-dsp-env-desc]")!;
    this.statTurnBadge = this.host.querySelector<HTMLElement>("[data-dsp-turn-badge]")!;
    this.statTurnDesc = this.host.querySelector<HTMLElement>("[data-dsp-turn-desc]")!;
    this.statZpBadge = this.host.querySelector<HTMLElement>("[data-dsp-zp-badge]")!;
    this.statZpDesc = this.host.querySelector<HTMLElement>("[data-dsp-zp-desc]")!;

    this.bindEvents();
    this.updateStats();
    this.draw();
  }

  public isExpanded(): boolean {
    return this.expanded;
  }

  public setExpanded(next: boolean): void {
    if (this.expanded === next) return;
    this.expanded = next;

    if (next) {
      const inlineH = this.host.offsetHeight;
      if (inlineH > 0) {
        this.host.style.minHeight = `${inlineH}px`;
      }
      this.host.classList.add("is-placeholder");

      const backdrop = document.createElement("div");
      backdrop.className = "doc-case-viewer-backdrop doc-dsp-backdrop not-prose";
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) {
          this.setExpanded(false);
        }
      });
      this.cardEl.classList.add("is-expanded");
      backdrop.appendChild(this.cardEl);
      document.body.appendChild(backdrop);
      this.backdropEl = backdrop;
      document.documentElement.classList.add("doc-case-viewer-modal-open");
      document.addEventListener("keydown", this.boundKeydown);
    } else {
      document.removeEventListener("keydown", this.boundKeydown);
      document.documentElement.classList.remove("doc-case-viewer-modal-open");
      this.cardEl.classList.remove("is-expanded");
      this.host.replaceChildren(this.cardEl);
      this.host.classList.remove("is-placeholder");
      this.host.style.minHeight = "";
      if (this.backdropEl) {
        this.backdropEl.remove();
        this.backdropEl = null;
      }
    }

    this.expandBtn.setAttribute("aria-expanded", this.expanded ? "true" : "false");
    this.expandBtn.title = this.expanded ? "Collapse chart (Esc)" : "Expand chart";
    this.expandBtn.classList.toggle("is-expanded", this.expanded);
    this.expandBtn.querySelector<HTMLElement>(".doc-dsp-expand-icon")!.innerHTML = this.expanded
      ? COLLAPSE_SVG
      : EXPAND_SVG;
    this.expandBtn.querySelector<HTMLElement>(".doc-dsp-expand-label")!.textContent = this.expanded
      ? "Close"
      : "Expand";
    this.draw();
  }

  private bindEvents(): void {
    this.expandBtn.addEventListener("click", () => {
      this.setExpanded(!this.expanded);
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>("[data-dsp-scenario]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.dspScenario as DspScenarioId | undefined;
        if (!next || next === this.scenario) return;
        this.scenario = next;
        this.cachedResult = runSlapRFDspPipeline(this.scenario);
        this.cardEl.querySelectorAll<HTMLButtonElement>("[data-dsp-scenario]").forEach((b) => {
          b.classList.toggle("is-active", b.dataset.dspScenario === this.scenario);
        });
        this.updateStats();
        this.updateHoverReadout();
        this.draw();
      });
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>("[data-dsp-series]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const s = chip.dataset.dspSeries;
        if (s === "raw") this.showRaw = !this.showRaw;
        else if (s === "med") this.showMed = !this.showMed;
        else if (s === "slap") this.showSlap = !this.showSlap;
        else if (s === "zp") this.showZp = !this.showZp;
        const on =
          s === "raw"
            ? this.showRaw
            : s === "med"
              ? this.showMed
              : s === "slap"
                ? this.showSlap
                : this.showZp;
        chip.classList.toggle("is-active", on);
        chip.setAttribute("aria-pressed", on ? "true" : "false");
        this.draw();
      });
    });

    const onPointer = (clientX: number) => {
      const rect = this.canvas.getBoundingClientRect();
      const padL = this.expanded ? 56 : 48;
      const padR = this.expanded ? 22 : 16;
      const plotW = Math.max(1, rect.width - padL - padR);
      const rel = (clientX - rect.left - padL) / plotW;
      if (rel < 0 || rel > 1) {
        this.hoverIdx = null;
      } else {
        const t = T_MIN + rel * (T_MAX - T_MIN);
        const idx = Math.round((t - T_MIN) / DT);
        this.hoverIdx = Math.max(0, Math.min(this.cachedResult.pts.length - 1, idx));
      }
      this.updateHoverReadout();
      this.draw();
    };

    this.canvas.addEventListener("pointermove", (e) => onPointer(e.clientX));
    this.canvas.addEventListener("pointerdown", (e) => onPointer(e.clientX));
    this.canvas.addEventListener("pointerleave", () => {
      this.hoverIdx = null;
      this.updateHoverReadout();
      this.draw();
    });

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.draw());
      this.resizeObserver.observe(this.stageEl);
    } else {
      window.addEventListener("resize", () => this.draw());
    }

    if (typeof MutationObserver !== "undefined") {
      this.themeObserver = new MutationObserver(() => this.draw());
      this.themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "style", "data-theme"],
      });
    }
  }

  private updateHoverReadout(): void {
    if (this.hoverIdx === null) {
      this.readoutEl.textContent = "Hover or drag across the chart to inspect signal levels";
      return;
    }
    const r = this.cachedResult;
    const i = this.hoverIdx;
    const t = r.pts[i].t;
    const tStr = `${t >= 0 ? "+" : ""}${t} ms`;
    const zpVal = r.zpFull[i];
    const zpPart = zpVal !== null && zpVal !== undefined ? ` · Zero-Lag ${zpVal.toFixed(1)}` : "";
    this.readoutEl.textContent = `${tStr} · Raw ${r.pts[i].rssi.toFixed(1)} · Spike Filter ${r.med[i].toFixed(1)} · Envelope ${r.slap[i].toFixed(1)}${zpPart} dBm`;
  }

  private updateStats(): void {
    const r = this.cachedResult;
    this.statEnvBadge.textContent = `Peak ${r.envPeakVal.toFixed(1)} dBm`;
    this.statEnvBadge.dataset.tone = "med";
    this.statEnvDesc.textContent =
      this.scenario === "bursts"
        ? "Rises fast (14 ms) to catch short VTX bursts, then glides slowly (85 ms) over the gaps between bursts."
        : this.scenario === "multipath"
          ? "Ignores stray pre-gate blips and glides across the reflection dip inside the gate without double-counting."
          : "Rises fast (14 ms) so brief 90 mph passes reach full signal height.";

    const savedWaitMs = Math.max(0, Math.round(r.exitT - r.confirmT));
    this.statTurnBadge.textContent = `+${Math.round(r.confirmT)} ms`;
    this.statTurnBadge.dataset.tone = "slap";
    this.statTurnDesc.textContent = `Locks in the pass ${savedWaitMs} ms before the signal fully drops below Exit, while blocking double-triggers.`;

    const errStr = `${r.refinedT >= 0 ? "+" : ""}${r.refinedT.toFixed(1)} ms`;
    this.statZpBadge.textContent = `Center ${errStr}`;
    this.statZpBadge.dataset.tone = "ok";
    this.statZpDesc.textContent =
      "Smooths the saved pass forward and backward so filter delay cancels out, then plays pre-loaded voice clips.";
  }

  public destroy(): void {
    if (this.expanded) {
      this.setExpanded(false);
    }
    this.resizeObserver?.disconnect();
    this.themeObserver?.disconnect();
  }

  public draw(): void {
    const stageRect = this.stageEl.getBoundingClientRect();
    const W = Math.max(320, (stageRect.width || 740) - 16);
    const defaultH = 385;
    const H = this.expanded ? Math.max(440, Math.floor((stageRect.height || 580) - 14)) : defaultH;

    this.canvas.style.height = `${H}px`;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const pxW = Math.round(W * dpr);
    const pxH = Math.round(H * dpr);
    if (this.canvas.width !== pxW || this.canvas.height !== pxH) {
      this.canvas.width = pxW;
      this.canvas.height = pxH;
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const dark = document.documentElement.classList.contains("dark");
    const big = this.expanded;
    const gridCol = dark ? "rgba(255, 255, 255, 0.07)" : "rgba(15, 23, 42, 0.08)";
    const axisText = dark ? "#94a3b8" : "#64748b";
    const strongText = dark ? "#f1f5f9" : "#0f172a";
    const rawDotCol = dark ? "rgba(226, 232, 240, 0.42)" : "rgba(15, 23, 42, 0.36)";
    const rawStemCol = dark ? "rgba(226, 232, 240, 0.11)" : "rgba(15, 23, 42, 0.10)";
    const panelBg = dark ? "rgba(15, 23, 42, 0.55)" : "rgba(241, 245, 249, 0.72)";
    const medCol = dark ? "#38bdf8" : "#0284c7";
    const slapMain = dark ? "#f59e0b" : "#d97706";
    const zpCol = dark ? "#34d399" : "#059669";
    const gateCol = dark ? "#34d399" : "#059669";

    const padL = big ? 56 : 48;
    const padR = big ? 22 : 16;
    const chartTop = 14;
    const timelineH = big ? 76 : 64;
    const axisGap = big ? 26 : 22;
    const timeBot = H - 10;
    const timeTop = timeBot - timelineH;
    const chartBot = timeTop - axisGap;
    const plotW = W - padL - padR;
    const plotH = Math.max(120, chartBot - chartTop);

    const xOf = (t: number) => padL + ((t - T_MIN) / (T_MAX - T_MIN)) * plotW;
    const yOf = (dbm: number) => chartBot - ((dbm - DBM_MIN) / (DBM_MAX - DBM_MIN)) * plotH;

    const r = this.cachedResult;
    const pts = r.pts;

    // Plot & timeline backgrounds
    ctx.fillStyle = panelBg;
    ctx.beginPath();
    ctx.roundRect(padL, chartTop, plotW, plotH, 6);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(padL, timeTop, plotW, timelineH, 6);
    ctx.fill();

    // Shaded active Gate Window (Enter -> Turnover Confirmation)
    const xEnter = xOf(r.enterT);
    const xConfirm = xOf(r.confirmT);
    if (xConfirm > xEnter) {
      ctx.fillStyle = dark ? "rgba(245, 158, 11, 0.06)" : "rgba(245, 158, 11, 0.07)";
      ctx.fillRect(xEnter, chartTop, xConfirm - xEnter, plotH);
    }

    // Horizontal dBm grid
    const fontMono = `${big ? 12 : 11}px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace`;
    ctx.font = fontMono;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const db of [-90, -75, -60, -45, -30]) {
      const y = yOf(db);
      ctx.strokeStyle = gridCol;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + plotW, y);
      ctx.stroke();
      ctx.fillStyle = axisText;
      ctx.fillText(`${db}`, padL - 7, y);
    }

    // Vertical time grid (-300 .. +500 ms)
    const compact = W < 540;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let t = -300; t <= 500; t += 100) {
      if (compact && t % 200 !== 0 && t !== 0) continue;
      const x = xOf(t);
      ctx.strokeStyle =
        t === 0 ? (dark ? "rgba(52, 211, 153, 0.42)" : "rgba(5, 150, 105, 0.38)") : gridCol;
      ctx.lineWidth = t === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(x, chartTop);
      ctx.lineTo(x, timeBot);
      ctx.stroke();
      ctx.fillStyle = t === 0 ? gateCol : axisText;
      ctx.fillText(t === 0 ? "0 ms (Gate)" : `${t > 0 ? "+" : ""}${t} ms`, x, chartBot + 5);
    }

    // Enter & Exit thresholds
    const yEnter = yOf(ENTER_DBM);
    const yExit = yOf(EXIT_DBM);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = dark ? "rgba(251, 191, 36, 0.45)" : "rgba(217, 119, 6, 0.48)";
    ctx.beginPath();
    ctx.moveTo(padL, yEnter);
    ctx.lineTo(padL + plotW, yEnter);
    ctx.stroke();

    ctx.strokeStyle = dark ? "rgba(148, 163, 184, 0.34)" : "rgba(100, 116, 139, 0.44)";
    ctx.beginPath();
    ctx.moveTo(padL, yExit);
    ctx.lineTo(padL + plotW, yExit);
    ctx.stroke();
    ctx.restore();

    ctx.font = `${big ? 11 : 10}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = "left";
    ctx.fillStyle = slapMain;
    ctx.fillText("Enter -58 dBm", padL + 8, yEnter - 8);
    ctx.fillStyle = axisText;
    ctx.fillText("Exit -66 dBm", padL + 8, yExit + 9);

    // Raw 100 Hz RSSI stems & dots
    if (this.showRaw) {
      ctx.strokeStyle = rawStemCol;
      ctx.lineWidth = 1;
      for (let i = 0; i < pts.length; i++) {
        const x = xOf(pts[i].t);
        const y = yOf(pts[i].rssi);
        ctx.beginPath();
        ctx.moveTo(x, chartBot);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      ctx.fillStyle = rawDotCol;
      const dotR = big ? 2.4 : 2.0;
      for (let i = 0; i < pts.length; i++) {
        const x = xOf(pts[i].t);
        const y = yOf(pts[i].rssi);
        ctx.beginPath();
        ctx.arc(x, y, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const drawCurve = (
      arr: Array<number | null>,
      color: string,
      width: number,
      dash: number[] = []
    ) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.lineJoin = "round";
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < pts.length; i++) {
        const val = arr[i];
        if (val === null || val === undefined) continue;
        const x = xOf(pts[i].t);
        const y = yOf(val);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    const drawLabelBadge = (text: string, x: number, y: number, fg: string) => {
      ctx.font = `600 ${big ? 11.5 : 10.5}px "Inter", system-ui, sans-serif`;
      const tw = ctx.measureText(text).width;
      const bw = tw + 12;
      const bh = big ? 19 : 16;
      const clampedX = Math.min(padL + plotW - bw - 4, Math.max(padL + 4, x));
      ctx.fillStyle = dark ? "rgba(15, 23, 42, 0.86)" : "rgba(255, 255, 255, 0.90)";
      ctx.beginPath();
      ctx.roundRect(clampedX, y - bh / 2, bw, bh, 4);
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(text, clampedX + 6, y + 0.5);
    };

    // Stage 1: 70 ms Trimmed Pre-Filter
    if (this.showMed) {
      drawCurve(r.med, medCol, big ? 1.8 : 1.5);
    }

    // Stage 2: Asymmetric Envelope (14 ms attack / 85 ms release)
    if (this.showSlap) {
      drawCurve(r.slap, slapMain, big ? 2.8 : 2.4);

      const cIdx = Math.max(0, Math.min(pts.length - 1, Math.round((r.confirmT - T_MIN) / DT)));
      const cx = xOf(r.confirmT);
      const cy = yOf(r.slap[cIdx]);
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = slapMain;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, timeTop + 6);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = slapMain;
      ctx.beginPath();
      ctx.arc(cx, cy, big ? 4.5 : 3.8, 0, Math.PI * 2);
      ctx.fill();

      if (!compact) {
        drawLabelBadge(
          `Pass confirmed (+${Math.round(r.confirmT)} ms)`,
          cx + 8,
          Math.min(chartBot - 16, cy - 12),
          slapMain
        );
      }
    }

    // Stage 3: Zero-Lag Forward-Backward Curve & Retroactive Peak Stamp
    if (this.showZp) {
      drawCurve(r.zpFull, zpCol, big ? 2.2 : 1.85, [5, 3]);

      const cx = xOf(r.confirmT);
      const rx = xOf(r.refinedT);
      const ry = chartTop + (big ? 16 : 13);

      // Vertical stamped peak line
      ctx.save();
      ctx.setLineDash([2, 2]);
      ctx.strokeStyle = zpCol;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx, yOf(r.zpPeakVal));
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = zpCol;
      ctx.beginPath();
      ctx.arc(rx, yOf(r.zpPeakVal), big ? 4.5 : 3.8, 0, Math.PI * 2);
      ctx.fill();

      // Retroactive arrow from Pass Confirmation (+140 ms) back to Zero-Lag Peak (~0 ms)
      ctx.strokeStyle = zpCol;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, ry);
      ctx.lineTo(rx + 4, ry);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + 6, ry - 3.5);
      ctx.lineTo(rx + 6, ry + 3.5);
      ctx.closePath();
      ctx.fill();

      const lbl = compact
        ? `Lap time (${r.refinedT >= 0 ? "+" : ""}${r.refinedT.toFixed(1)} ms)`
        : `Zero-lag peak time (${r.refinedT >= 0 ? "+" : ""}${r.refinedT.toFixed(1)} ms)`;
      drawLabelBadge(lbl, cx + 6, ry, strongText);
    }

    // --- Bottom SlapRF Gate Window & Announcer Timeline (2 rows) ---
    const rightEdge = padL + plotW - 4;
    const pillFont = `600 ${big ? 11.5 : 10.5}px "Inter", system-ui, sans-serif`;
    const pillH = big ? 18 : 16;

    const drawSpanPill = (
      xStart: number,
      xEndTarget: number,
      yMid: number,
      text: string,
      fillCol: string,
      strokeCol: string,
      textCol: string
    ): number => {
      ctx.font = pillFont;
      const tw = ctx.measureText(text).width;
      const rawW = Math.max(xEndTarget - xStart, tw + 14);
      const x = Math.min(rightEdge - Math.min(rawW, plotW - 8), Math.max(padL + 2, xStart));
      const w = Math.max(24, Math.min(rawW, rightEdge - x));
      ctx.fillStyle = fillCol;
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(x, yMid - pillH / 2, w, pillH, 4);
      ctx.fill();
      ctx.stroke();
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x + 2, yMid - pillH / 2, Math.max(0, w - 4), pillH, 3);
      ctx.clip();
      ctx.fillStyle = textCol;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x + 7, yMid + 0.5);
      ctx.restore();
      return x + w;
    };

    // Row 1: Gate State (Gate Active -> Cooldown)
    const r1Y = timeTop + Math.round(timelineH * 0.30);
    ctx.font = pillFont;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillStyle = axisText;
    ctx.fillText("Gate", padL - 7, r1Y);

    const openEnd = drawSpanPill(
      xOf(r.enterT),
      xOf(r.confirmT),
      r1Y,
      compact ? "Gate Active" : "Gate Active (Enter -> Confirmed)",
      dark ? "rgba(245, 158, 11, 0.20)" : "rgba(245, 158, 11, 0.15)",
      slapMain,
      slapMain
    );
    if (!compact && xOf(r.exitT) > openEnd + 24) {
      drawSpanPill(
        openEnd + 4,
        xOf(r.exitT),
        r1Y,
        "Cooldown (to Exit)",
        dark ? "rgba(148, 163, 184, 0.14)" : "rgba(100, 116, 139, 0.12)",
        axisText,
        axisText
      );
    }

    // Row 2: SlapRF Audio (Live Gate Beep + Pre-Loaded Voice Callout)
    const r2Y = timeTop + Math.round(timelineH * 0.72);
    ctx.font = pillFont;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillStyle = strongText;
    ctx.fillText("Audio", padL - 7, r2Y);

    drawSpanPill(
      xOf(r.enterT),
      xOf(r.enterT + 65),
      r2Y,
      "Beep",
      dark ? "rgba(52, 211, 153, 0.22)" : "rgba(5, 150, 105, 0.15)",
      gateCol,
      gateCol
    );

    const nameEnd = drawSpanPill(
      xOf(r.confirmT),
      xOf(r.confirmT + 150),
      r2Y,
      '"Vanover"',
      dark ? "rgba(245, 158, 11, 0.24)" : "rgba(245, 158, 11, 0.18)",
      slapMain,
      strongText
    );
    if (rightEdge - (nameEnd + 4) > 48) {
      drawSpanPill(
        nameEnd + 4,
        xOf(r.confirmT + 335),
        r2Y,
        compact ? '"14.08"' : '"14.08" (pre-loaded voice)',
        dark ? "rgba(52, 211, 153, 0.18)" : "rgba(5, 150, 105, 0.12)",
        zpCol,
        strongText
      );
    }

    // Hover crosshair & sample dots
    if (this.hoverIdx !== null && this.hoverIdx >= 0 && this.hoverIdx < pts.length) {
      const i = this.hoverIdx;
      const hx = xOf(pts[i].t);
      ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.28)" : "rgba(15, 23, 42, 0.24)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, chartTop);
      ctx.lineTo(hx, timeBot);
      ctx.stroke();

      const drawDot = (val: number | null | undefined, col: string) => {
        if (val === null || val === undefined) return;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(hx, yOf(val), big ? 4.0 : 3.4, 0, Math.PI * 2);
        ctx.fill();
      };
      if (this.showMed) drawDot(r.med[i], medCol);
      if (this.showSlap) drawDot(r.slap[i], slapMain);
      if (this.showZp) drawDot(r.zpFull[i], zpCol);
    }
  }
}
