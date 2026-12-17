import { CanvasSurface } from "../../core/canvas";
import { Component } from "../../core/component";
import { esc } from "../../core/format";
import { icons } from "../../core/icons";
import { pushAppHash } from "../../core/router";
import { adaptColorForTheme, font, theme, withAlpha } from "../../core/theme";
import { ApiClient } from "../../services/api_client";
import { enterThresholdAt, exitThresholdAt } from "../../state/selectors";
import { AppStore } from "../../state/store";
import {
  BENCHMARK_REF_TIMER_ID,
  BenchmarkPassPair,
  BenchmarkStats,
  DEFAULT_BENCHMARK_STATS,
  formatTimingHardwareModeLabel,
  isLapRFMode,
  isNode255Mode,
  PilotSlot,
  TimerTelemetryFrame,
  TimingHardwareMode,
} from "../../types/models";

const PLOT_PAD_LEFT = 54;
const PLOT_PAD_RIGHT = 64;
const PLOT_PAD_TOP = 18;
const PLOT_PAD_BOTTOM = 24;

const MIN_WINDOW_US = 1_500_000; // 1.5 s
const MAX_WINDOW_US = 120_000_000; // 120 s
const DEFAULT_WINDOW_US = 15_000_000; // 15 s

interface ScaleSpec {
  yMin: number;
  yMax: number;
  unit: string;
  ticks: number[];
  dualThreshold: boolean;
  minGap: number;
  step: number;
}

function scaleSpecForMode(mode: TimingHardwareMode): ScaleSpec {
  if (isLapRFMode(mode)) {
    return {
      yMin: 300,
      yMax: 3500,
      unit: "RSSI",
      ticks: [500, 1250, 2000, 2750, 3500],
      dualThreshold: false,
      minGap: 50,
      step: 10,
    };
  }
  if (isNode255Mode(mode)) {
    return {
      yMin: 0,
      yMax: 255,
      unit: "RSSI",
      ticks: [0, 64, 128, 192, 255],
      dualThreshold: true,
      minGap: 4,
      step: 1,
    };
  }
  return {
    yMin: -102,
    yMax: -18,
    unit: "dBm",
    ticks: [-100, -80, -60, -40, -20],
    dualThreshold: true,
    minGap: 2,
    step: 1,
  };
}

function firstAtOrAfter(frames: TimerTelemetryFrame[], tsUs: number): number {
  let lo = 0;
  let hi = frames.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (frames[mid].timestampUs < tsUs) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function fmtSignedMs(ms: number | null | undefined, digits = 1): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
  const sign = ms > 0.0001 ? "+" : "";
  return `${sign}${ms.toFixed(digits)} ms`;
}

function fmtLapSec(sec: number | undefined): string {
  if (!sec || !(sec > 0)) return "—";
  return `${sec.toFixed(3)} s`;
}

function fmtPeakValue(val: number | undefined, mode: TimingHardwareMode): string {
  if (val === undefined || !Number.isFinite(val) || val === 0) return "";
  if (isLapRFMode(mode) || isNode255Mode(mode)) {
    return `${Math.round(val)}`;
  }
  return `${Math.round(val)} dBm`;
}

/**
 * Dedicated desktop Practice `Benchmark` sub-tab:
 * - Stacked independent-Y 60 FPS signal canvases (`Timer A · Primary` above `Timer B · Reference`)
 * - Locked shared X-axis timeline (synchronized pan, wheel-zoom, pause, and hover crosshair)
 * - Draggable Enter/Exit threshold handles per timer
 * - Live Benchmark KPI strip + CSV export + click-to-zoom Lap Comparison Table
 */
export class PracticeBenchmarkTab extends Component {
  private readonly rootStore: AppStore;
  private readonly workspaceStore: AppStore;
  private readonly api: ApiClient;

  private surfaceA: CanvasSurface | null = null;
  private surfaceB: CanvasSurface | null = null;

  private windowUs = DEFAULT_WINDOW_US;
  private paused = false;
  private pausedEndUs = 0;
  private hoverTimestampUs: number | null = null;
  private selectedPairId: number | null = null;

  private dragState:
    | {
        kind: "pan";
        chart: "a" | "b";
        startX: number;
        startEndUs: number;
        plotW: number;
      }
    | {
        kind: "threshold";
        chart: "a" | "b";
        which: "enter" | "exit";
        slotIndex: number;
        liveVal: number;
      }
    | null = null;

  private lastHeaderSig = "";
  private lastTableSig = "";
  private isViewActive = true;

  constructor(
    el: HTMLElement,
    rootStore: AppStore,
    workspaceStore: AppStore,
    api: ApiClient
  ) {
    super(el);
    this.rootStore = rootStore;
    this.workspaceStore = workspaceStore;
    this.api = api;

    this.el.innerHTML = `
      <div class="bm-tab-shell">
        <div data-slot="bm-banner"></div>
        <div class="card card-flush bm-kpi-card" data-slot="bm-kpi-strip"></div>

        <div class="bm-charts-stack">
          <div class="card card-flush bm-chart-card is-primary">
            <div class="bm-chart-head" data-slot="bm-head-a"></div>
            <div class="bm-canvas-host" data-slot="bm-canvas-a" data-signal-canvas="1"></div>
          </div>

          <div class="card card-flush bm-chart-card is-reference">
            <div class="bm-chart-head" data-slot="bm-head-b"></div>
            <div class="bm-canvas-host" data-slot="bm-canvas-b" data-signal-canvas="1"></div>
          </div>
        </div>

        <div class="card card-flush bm-table-card">
          <div class="bm-table-head" data-slot="bm-table-head"></div>
          <div class="bm-table-wrap" data-slot="bm-table-body"></div>
        </div>
      </div>`;

    this.mountCanvases();
    this.bindInteractions();

    this.onDispose(
      rootStore.subscribe(["benchmark", "config", "status", "selection", "practice", "laps", "crossings"], () => {
        if (!this.isViewActive) return;
        this.renderChrome();
      })
    );
    this.onDispose(() => this.destroyCanvases());

    this.renderChrome();
  }

  public override onActivate(): void {
    this.isViewActive = true;
    this.lastHeaderSig = "";
    this.lastTableSig = "";
    if (!this.surfaceA || !this.surfaceB) {
      this.mountCanvases();
    }
    this.renderChrome();
  }

  public override onDeactivate(): void {
    this.isViewActive = false;
    this.hoverTimestampUs = null;
    this.dragState = null;
    this.destroyCanvases();
  }

  private mountCanvases(): void {
    this.destroyCanvases();
    const hostA = this.slot("bm-canvas-a");
    const hostB = this.slot("bm-canvas-b");
    this.surfaceA = new CanvasSurface(hostA, (ctx, w, h) => this.drawChart(ctx, w, h, "a"));
    this.surfaceB = new CanvasSurface(hostB, (ctx, w, h) => this.drawChart(ctx, w, h, "b"));
  }

  private destroyCanvases(): void {
    this.surfaceA?.destroy();
    this.surfaceA = null;
    this.surfaceB?.destroy();
    this.surfaceB = null;
  }

  private bindInteractions(): void {
    this.listen(this.el, "click", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-bm-action]");
      if (btn) {
        const act = btn.dataset.bmAction;
        if (act === "open-network") {
          pushAppHash("#/network");
        } else if (act === "set-window") {
          const sec = Number(btn.dataset.sec) || 15;
          this.windowUs = Math.max(MIN_WINDOW_US, Math.min(MAX_WINDOW_US, sec * 1_000_000));
          this.lastHeaderSig = "";
          this.renderChrome();
        } else if (act === "toggle-pause") {
          if (this.paused) {
            this.paused = false;
            this.selectedPairId = null;
          } else {
            this.pausedEndUs = this.currentPlayheadUs();
            this.paused = true;
          }
          this.lastHeaderSig = "";
          this.renderChrome();
        } else if (act === "go-live") {
          this.paused = false;
          this.selectedPairId = null;
          this.lastHeaderSig = "";
          this.lastTableSig = "";
          this.renderChrome();
        } else if (act === "reset") {
          this.selectedPairId = null;
          void this.api.resetBenchmark();
        } else if (act === "export-csv") {
          this.exportCsv();
        }
        return;
      }

      const row = (e.target as HTMLElement).closest<HTMLElement>("tr[data-bm-pair-id]");
      if (row) {
        const pid = Number(row.dataset.bmPairId);
        const pair = this.rootStore.benchmark.pairs.find((p) => p.pairId === pid);
        if (pair) {
          this.zoomToPair(pair);
        }
      }
    });

    this.bindCanvasEvents(this.slot("bm-canvas-a"), "a");
    this.bindCanvasEvents(this.slot("bm-canvas-b"), "b");
  }

  private bindCanvasEvents(host: HTMLElement, whichChart: "a" | "b"): void {
    this.listen(host, "pointerdown", (ev: Event) => {
      const e = ev as PointerEvent;
      const rect = host.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const plotW = Math.max(1, rect.width - PLOT_PAD_LEFT - PLOT_PAD_RIGHT);
      const plotH = Math.max(1, rect.height - PLOT_PAD_TOP - PLOT_PAD_BOTTOM);

      // Check if grabbing threshold handle on the right margin (or within 8 px of threshold line when focused on 1 pilot)
      const hitThr = this.hitTestThreshold(whichChart, x, y, rect.width, plotH);
      if (hitThr) {
        e.preventDefault();
        host.setPointerCapture?.(e.pointerId);
        this.dragState = {
          kind: "threshold",
          chart: whichChart,
          which: hitThr.which,
          slotIndex: hitThr.slotIndex,
          liveVal: hitThr.val,
        };
        return;
      }

      if (x >= PLOT_PAD_LEFT && x <= rect.width - PLOT_PAD_RIGHT) {
        e.preventDefault();
        host.setPointerCapture?.(e.pointerId);
        const endUs = this.currentWindowEndUs();
        this.paused = true;
        this.pausedEndUs = endUs;
        this.dragState = {
          kind: "pan",
          chart: whichChart,
          startX: x,
          startEndUs: endUs,
          plotW,
        };
        this.lastHeaderSig = "";
        this.renderChrome();
      }
    });

    this.listen(host, "pointermove", (ev: Event) => {
      const e = ev as PointerEvent;
      const rect = host.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const plotW = Math.max(1, rect.width - PLOT_PAD_LEFT - PLOT_PAD_RIGHT);
      const plotH = Math.max(1, rect.height - PLOT_PAD_TOP - PLOT_PAD_BOTTOM);

      if (this.dragState && this.dragState.chart === whichChart) {
        if (this.dragState.kind === "pan") {
          const dx = x - this.dragState.startX;
          const dtUs = Math.round((dx / this.dragState.plotW) * this.windowUs);
          const maxEnd = Math.max(this.currentPlayheadUs(), this.dragState.startEndUs);
          this.pausedEndUs = Math.min(maxEnd, Math.max(this.windowUs, this.dragState.startEndUs - dtUs));
          return;
        }
        if (this.dragState.kind === "threshold") {
          const mode =
            whichChart === "a" ? this.rootStore.timingHardwareMode : this.rootStore.benchmark.referenceMode;
          const spec = scaleSpecForMode(mode);
          const frac = 1 - Math.max(0, Math.min(1, (y - PLOT_PAD_TOP) / plotH));
          let rawVal = spec.yMin + frac * (spec.yMax - spec.yMin);
          rawVal = Math.round(rawVal / spec.step) * spec.step;
          rawVal = Math.max(spec.yMin, Math.min(spec.yMax, rawVal));
          const cur = this.thresholdsForSlot(whichChart, this.dragState.slotIndex);
          if (spec.dualThreshold) {
            if (this.dragState.which === "enter") {
              rawVal = Math.max(cur.exit + spec.minGap, rawVal);
            } else {
              rawVal = Math.min(cur.enter - spec.minGap, rawVal);
            }
          }
          this.dragState.liveVal = rawVal;
          return;
        }
      }

      const hitThr = this.hitTestThreshold(whichChart, x, y, rect.width, plotH);
      host.style.cursor = hitThr ? "ns-resize" : x >= PLOT_PAD_LEFT && x <= rect.width - PLOT_PAD_RIGHT ? "grab" : "";

      if (x >= PLOT_PAD_LEFT && x <= rect.width - PLOT_PAD_RIGHT) {
        const endUs = this.currentWindowEndUs();
        const startUs = endUs - this.windowUs;
        const frac = (x - PLOT_PAD_LEFT) / plotW;
        this.hoverTimestampUs = Math.round(startUs + frac * this.windowUs);
      } else {
        this.hoverTimestampUs = null;
      }
    });

    const finishDrag = (ev: Event) => {
      const e = ev as PointerEvent;
      if (host.hasPointerCapture?.(e.pointerId)) {
        host.releasePointerCapture(e.pointerId);
      }
      if (this.dragState && this.dragState.chart === whichChart) {
        const finished = this.dragState;
        this.dragState = null;
        if (finished.kind === "threshold") {
          void this.commitThresholdChange(finished.chart, finished.slotIndex, finished.which, finished.liveVal);
        }
      }
    };

    this.listen(host, "pointerup", finishDrag);
    this.listen(host, "pointercancel", finishDrag);
    this.listen(host, "pointerleave", () => {
      if (!this.dragState) {
        this.hoverTimestampUs = null;
      }
    });

    host.addEventListener(
      "wheel",
      (e: WheelEvent) => {
        const rect = host.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const plotW = Math.max(1, rect.width - PLOT_PAD_LEFT - PLOT_PAD_RIGHT);
        if (x < PLOT_PAD_LEFT || x > rect.width - PLOT_PAD_RIGHT) return;
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.18 : 1 / 1.18;
        const prevWindow = this.windowUs;
        const nextWindow = Math.round(Math.max(MIN_WINDOW_US, Math.min(MAX_WINDOW_US, prevWindow * factor)));
        if (nextWindow === prevWindow) return;
        const endUs = this.currentWindowEndUs();
        const startUs = endUs - prevWindow;
        const frac = Math.max(0, Math.min(1, (x - PLOT_PAD_LEFT) / plotW));
        const anchorUs = startUs + frac * prevWindow;
        if (this.paused) {
          this.pausedEndUs = Math.round(anchorUs + (1 - frac) * nextWindow);
        }
        this.windowUs = nextWindow;
        this.lastHeaderSig = "";
        this.renderChrome();
      },
      { passive: false }
    );
  }

  private visiblePilots(): PilotSlot[] {
    const enabled = this.workspaceStore.enabledPilots;
    const focus = this.rootStore.liveFocus;
    if (focus !== null) {
      const found = enabled.find((p) => p.slotIndex === focus);
      if (found) return [found];
    }
    return enabled.length > 0 ? enabled : this.workspaceStore.pilots.filter((p) => p.enabled);
  }

  private singleThresholdSlot(): number | null {
    const vis = this.visiblePilots();
    if (vis.length === 1) return vis[0].slotIndex;
    if (this.rootStore.liveFocus !== null) return this.rootStore.liveFocus;
    return vis[0]?.slotIndex ?? null;
  }

  private thresholdsForSlot(
    whichChart: "a" | "b",
    slotIndex: number
  ): { enter: number; exit: number } {
    if (whichChart === "a") {
      const gateId = this.workspaceStore.nodes[0]?.gateId ?? 1;
      let enter = enterThresholdAt(this.workspaceStore, gateId, slotIndex);
      let exit = exitThresholdAt(this.workspaceStore, gateId, slotIndex);
      if (
        this.dragState &&
        this.dragState.kind === "threshold" &&
        this.dragState.chart === "a" &&
        this.dragState.slotIndex === slotIndex
      ) {
        if (this.dragState.which === "enter") enter = this.dragState.liveVal;
        else exit = this.dragState.liveVal;
      }
      return { enter, exit };
    }

    const mode = this.rootStore.benchmark.referenceMode;
    const refPilot =
      this.rootStore.benchmark.referencePilots.find((p) => p.slotIndex === slotIndex) ??
      this.rootStore.benchmark.referencePilots[0];
    let enter = -62;
    let exit = -72;
    if (isLapRFMode(mode)) {
      enter = refPilot?.laprfThreshold && refPilot.laprfThreshold > 0 ? refPilot.laprfThreshold : 800;
      exit = enter;
    } else if (isNode255Mode(mode)) {
      enter = refPilot?.rhEnterThreshold && refPilot.rhEnterThreshold > 0 ? refPilot.rhEnterThreshold : 105;
      exit = refPilot?.rhExitThreshold && refPilot.rhExitThreshold > 0 ? refPilot.rhExitThreshold : 85;
    } else if (refPilot) {
      enter = refPilot.enterThreshold || -62;
      exit = refPilot.exitThreshold || -72;
    }
    if (
      this.dragState &&
      this.dragState.kind === "threshold" &&
      this.dragState.chart === "b" &&
      this.dragState.slotIndex === slotIndex
    ) {
      if (this.dragState.which === "enter") enter = this.dragState.liveVal;
      else exit = this.dragState.liveVal;
    }
    return { enter, exit };
  }

  private hitTestThreshold(
    whichChart: "a" | "b",
    x: number,
    y: number,
    width: number,
    plotH: number
  ): { which: "enter" | "exit"; slotIndex: number; val: number } | null {
    const slot = this.singleThresholdSlot();
    if (slot === null) return null;
    if (x < width - PLOT_PAD_RIGHT - 18) return null;
    const mode =
      whichChart === "a" ? this.rootStore.timingHardwareMode : this.rootStore.benchmark.referenceMode;
    const spec = scaleSpecForMode(mode);
    const { enter, exit } = this.thresholdsForSlot(whichChart, slot);
    const yOf = (v: number) =>
      PLOT_PAD_TOP + (1 - (v - spec.yMin) / Math.max(1, spec.yMax - spec.yMin)) * plotH;

    const yEnter = yOf(enter);
    if (Math.abs(y - yEnter) <= 10) {
      return { which: "enter", slotIndex: slot, val: enter };
    }
    if (spec.dualThreshold) {
      const yExit = yOf(exit);
      if (Math.abs(y - yExit) <= 10) {
        return { which: "exit", slotIndex: slot, val: exit };
      }
    }
    return null;
  }

  private async commitThresholdChange(
    whichChart: "a" | "b",
    slotIndex: number,
    which: "enter" | "exit",
    val: number
  ): Promise<void> {
    if (whichChart === "a") {
      const mode = this.rootStore.timingHardwareMode;
      const gateId = this.workspaceStore.nodes[0]?.gateId ?? 1;
      const cur = this.thresholdsForSlot("a", slotIndex);
      const nextEnter = which === "enter" ? val : cur.enter;
      const nextExit = which === "exit" ? val : cur.exit;
      const sess = this.rootStore.selectedPracticeSession;
      const scope = sess ? ({ kind: "practice" as const, sessionId: sess.sessionId }) : null;
      if (isLapRFMode(mode)) {
        await this.api.setGateThresholds(
          [{ gateId, slotIndex, enterDbm: cur.enter, laprfThreshold: nextEnter }],
          scope
        );
      } else if (isNode255Mode(mode)) {
        await this.api.setGateThresholds(
          [
            {
              gateId,
              slotIndex,
              enterDbm: cur.enter,
              rhEnterThreshold: nextEnter,
              rhExitThreshold: nextExit,
            },
          ],
          scope
        );
      } else {
        await this.api.setGateThresholds(
          [{ gateId, slotIndex, enterDbm: nextEnter, exitDbm: nextExit }],
          scope
        );
      }
      return;
    }

    const refMode = this.rootStore.benchmark.referenceMode;
    const cur = this.thresholdsForSlot("b", slotIndex);
    const nextEnter = which === "enter" ? val : cur.enter;
    const nextExit = which === "exit" ? val : cur.exit;
    if (isLapRFMode(refMode)) {
      await this.api.updateBenchmarkThresholds({
        slotIndex,
        laprfThreshold: nextEnter,
      });
    } else if (isNode255Mode(refMode)) {
      await this.api.updateBenchmarkThresholds({
        slotIndex,
        rhEnterThreshold: nextEnter,
        rhExitThreshold: nextExit,
      });
    } else {
      await this.api.updateBenchmarkThresholds({
        slotIndex,
        enterThreshold: nextEnter,
        exitThreshold: nextExit,
      });
    }
  }

  private currentPlayheadUs(): number {
    const smooth = this.workspaceStore.smoothLatestTimestampUs || this.rootStore.smoothLatestTimestampUs;
    if (smooth > 0) return smooth;
    const refFrames = this.referenceFrames();
    if (refFrames.length > 0) return refFrames[refFrames.length - 1].timestampUs;
    const primFrames = this.primaryFrames();
    if (primFrames.length > 0) return primFrames[primFrames.length - 1].timestampUs;
    const pairs = this.rootStore.benchmark.pairs;
    if (pairs.length > 0) {
      const last = pairs[pairs.length - 1];
      return Math.max(last.primaryTimeUs || 0, last.referenceTimeUs || 0);
    }
    return 0;
  }

  private currentWindowEndUs(): number {
    if (this.paused && this.pausedEndUs > 0) {
      return this.pausedEndUs;
    }
    return this.currentPlayheadUs();
  }

  private primaryFrames(): TimerTelemetryFrame[] {
    const gateId = this.workspaceStore.nodes[0]?.gateId ?? 1;
    const ws = this.workspaceStore.historyFor(gateId);
    if (ws.length > 0) return ws;
    return this.rootStore.historyFor(gateId);
  }

  private referenceFrames(): TimerTelemetryFrame[] {
    const refId = this.rootStore.benchmark.referenceTelemetryTimerId || BENCHMARK_REF_TIMER_ID;
    return this.rootStore.historyFor(refId);
  }

  private zoomToPair(pair: BenchmarkPassPair): void {
    const anchorUs = pair.primaryTimeUs || pair.referenceTimeUs || 0;
    if (anchorUs <= 0) return;
    this.selectedPairId = pair.pairId;
    this.windowUs = 3_000_000; // 3.0 s centered zoom window
    this.paused = true;
    this.pausedEndUs = anchorUs + Math.round(this.windowUs / 2);
    this.lastHeaderSig = "";
    this.lastTableSig = "";
    this.renderChrome();
    this.slot("bm-canvas-a").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  private activeStats(): BenchmarkStats {
    const snap = this.rootStore.benchmark;
    const focus = this.rootStore.liveFocus;
    if (focus !== null) {
      return snap.byPilot[focus] ?? { ...DEFAULT_BENCHMARK_STATS };
    }
    return snap.stats ?? { ...DEFAULT_BENCHMARK_STATS };
  }

  private filteredPairs(): BenchmarkPassPair[] {
    const pairs = this.rootStore.benchmark.pairs ?? [];
    const focus = this.rootStore.liveFocus;
    if (focus !== null) {
      return pairs.filter((p) => p.slotIndex === focus);
    }
    return pairs;
  }

  private renderChrome(): void {
    const snap = this.rootStore.benchmark;
    const primMode = this.rootStore.timingHardwareMode;
    const refMode = snap.referenceMode;
    const primLabel = snap.primaryLabel || formatTimingHardwareModeLabel(primMode);
    const refLabel = snap.referenceLabel || formatTimingHardwareModeLabel(refMode);
    const stats = this.activeStats();
    const thrSlot = this.singleThresholdSlot();
    const thrPilot = thrSlot !== null ? this.workspaceStore.pilot(thrSlot) : undefined;
    const thrA = thrSlot !== null ? this.thresholdsForSlot("a", thrSlot) : null;
    const thrB = thrSlot !== null ? this.thresholdsForSlot("b", thrSlot) : null;
    const specA = scaleSpecForMode(primMode);
    const specB = scaleSpecForMode(refMode);

    const headerSig = JSON.stringify({
      primOnline: snap.primaryOnline,
      refOnline: snap.referenceOnline,
      primLabel,
      refLabel,
      primMode,
      refMode,
      stats,
      win: this.windowUs,
      paused: this.paused,
      focus: this.rootStore.liveFocus,
      thrSlot,
      thrA,
      thrB,
    });

    if (headerSig !== this.lastHeaderSig) {
      this.lastHeaderSig = headerSig;

      const bannerEl = this.slot("bm-banner");
      if (!snap.primaryOnline || !snap.referenceOnline) {
        const missing =
          !snap.primaryOnline && !snap.referenceOnline
            ? "Timer A (Primary) and Timer B (Reference) are offline."
            : !snap.primaryOnline
              ? `Timer A (${primLabel}) is offline.`
              : `Timer B (${refLabel}) is offline.`;
        bannerEl.innerHTML = `
          <div class="bm-offline-banner">
            <div class="bm-offline-text">
              <strong>Connect both timers on Gate 1 to record paired pass deltas:</strong>
              <span>${esc(missing)}</span>
            </div>
            <button type="button" class="btn btn-sm btn-primary" data-bm-action="open-network">Configure links →</button>
          </div>`;
      } else {
        bannerEl.innerHTML = "";
      }

      const winSec = Math.round(this.windowUs / 1_000_000);
      this.slot("bm-kpi-strip").innerHTML = `
        <div class="bm-kpi-bar">
          <div class="bm-kpi-grid">
            <div class="bm-kpi-cell">
              <div class="bm-kpi-label">Matched passes</div>
              <div class="bm-kpi-val mono">${stats.matchedPasses}</div>
              <div class="bm-kpi-sub ${stats.onlyAPasses > 0 || stats.onlyBPasses > 0 ? "is-warn" : ""}">
                Only A: ${stats.onlyAPasses} · Only B: ${stats.onlyBPasses}
              </div>
            </div>
            <div class="bm-kpi-cell">
              <div class="bm-kpi-label">Mean Lap Δ (A − B)</div>
              <div class="bm-kpi-val mono">${stats.matchedLaps > 0 ? fmtSignedMs(stats.meanLapDeltaMs) : "—"}</div>
              <div class="bm-kpi-sub">${stats.matchedLaps} paired ${stats.matchedLaps === 1 ? "lap" : "laps"}</div>
            </div>
            <div class="bm-kpi-cell">
              <div class="bm-kpi-label">Lap jitter (σ)</div>
              <div class="bm-kpi-val mono">${stats.matchedLaps > 0 ? `±${stats.stdLapDeltaMs.toFixed(1)} ms` : "—"}</div>
              <div class="bm-kpi-sub">1σ across paired laps</div>
            </div>
            <div class="bm-kpi-cell">
              <div class="bm-kpi-label">Max |Lap Δ|</div>
              <div class="bm-kpi-val mono">${stats.matchedLaps > 0 ? `${stats.maxAbsLapDeltaMs.toFixed(1)} ms` : "—"}</div>
              <div class="bm-kpi-sub">Peak lap divergence</div>
            </div>
            <div class="bm-kpi-cell">
              <div class="bm-kpi-label">Mean trigger offset</div>
              <div class="bm-kpi-val mono">${stats.matchedPasses > 0 ? fmtSignedMs(stats.meanTriggerDeltaMs) : "—"}</div>
              <div class="bm-kpi-sub">Gate crest (tA − tB)</div>
            </div>
          </div>

          <div class="bm-toolbar-actions">
            <div class="bm-win-seg" role="group" aria-label="Shared time window">
              ${[5, 15, 30, 60]
                .map(
                  (s) =>
                    `<button type="button" class="bm-win-btn ${winSec === s ? "is-active" : ""}" data-bm-action="set-window" data-sec="${s}">${s}s</button>`
                )
                .join("")}
            </div>
            <button type="button" class="btn btn-sm ${this.paused ? "btn-primary" : ""}" data-bm-action="toggle-pause" title="${
              this.paused ? "Resume live scrolling" : "Pause both timelines"
            }">
              ${this.paused ? "Resume Live" : "Pause"}
            </button>
            <button type="button" class="btn btn-sm" data-bm-action="reset" ${
              snap.pairs.length === 0 ? "disabled" : ""
            }>Reset stats</button>
            <button type="button" class="btn btn-sm" data-bm-action="export-csv" ${
              snap.pairs.length === 0 ? "disabled" : ""
            }>Export CSV</button>
          </div>
        </div>`;

      const thrBadgeA =
        thrA && thrPilot
          ? `<span class="bm-thr-readout mono" title="Drag right-hand handle on Chart A to tune Timer A threshold for ${esc(
              thrPilot.callsign
            )}">${esc(thrPilot.callsign)} · Enter ${Math.round(thrA.enter)}${
              specA.dualThreshold ? ` / Exit ${Math.round(thrA.exit)}` : ""
            } ${specA.unit}</span>`
          : "";

      const thrBadgeB =
        thrB && thrPilot
          ? `<span class="bm-thr-readout mono" title="Drag right-hand handle on Chart B to tune Timer B threshold for ${esc(
              thrPilot.callsign
            )}">${esc(thrPilot.callsign)} · Enter ${Math.round(thrB.enter)}${
              specB.dualThreshold ? ` / Exit ${Math.round(thrB.exit)}` : ""
            } ${specB.unit}</span>`
          : "";

      this.slot("bm-head-a").innerHTML = `
        <div class="bm-chart-title-group">
          <span class="net-benchmark-role-badge is-primary">Timer A · Primary</span>
          <strong class="bm-chart-hw-name">${esc(primLabel)}</strong>
          <span class="net-benchmark-status-pill ${snap.primaryOnline ? "is-online" : "is-offline"}">
            <span class="net-benchmark-status-dot"></span>${snap.primaryOnline ? "Online" : "Offline"}
          </span>
        </div>
        <div class="bm-chart-meta">
          ${thrBadgeA}
          <span class="bm-scale-tag mono">Scale: ${specA.yMin}…${specA.yMax} ${specA.unit}</span>
        </div>`;

      this.slot("bm-head-b").innerHTML = `
        <div class="bm-chart-title-group">
          <span class="net-benchmark-role-badge is-reference">Timer B · Reference</span>
          <strong class="bm-chart-hw-name">${esc(refLabel)}</strong>
          <span class="net-benchmark-status-pill ${snap.referenceOnline ? "is-online" : "is-offline"}">
            <span class="net-benchmark-status-dot"></span>${snap.referenceOnline ? "Online" : "Offline"}
          </span>
        </div>
        <div class="bm-chart-meta">
          ${thrBadgeB}
          <span class="bm-scale-tag mono">Scale: ${specB.yMin}…${specB.yMax} ${specB.unit}</span>
        </div>`;
    }

    const pairs = this.filteredPairs();
    const tableSig = JSON.stringify({
      len: pairs.length,
      lastId: pairs[pairs.length - 1]?.pairId ?? 0,
      lastStatus: pairs[pairs.length - 1]?.status ?? "",
      selId: this.selectedPairId,
      primMode,
      refMode,
      paused: this.paused,
    });

    if (tableSig !== this.lastTableSig) {
      this.lastTableSig = tableSig;
      this.slot("bm-table-head").innerHTML = `
        <div class="bm-table-title-row">
          <div>
            <strong>Paired Pass &amp; Lap Comparison</strong>
            <span class="note" style="margin-left:8px;">Click any pass row to pause and zoom both waveforms onto that crossing.</span>
          </div>
          ${
            this.selectedPairId !== null
              ? `<button type="button" class="btn btn-sm" data-bm-action="go-live">${icons.play(13)}<span>Back to Live</span></button>`
              : ""
          }
        </div>`;

      if (pairs.length === 0) {
        this.slot("bm-table-body").innerHTML = `
          <div class="bm-empty-state">
            No Start/Finish passes recorded yet. Fly through Gate 1 (or launch a simulated pack) with both timers online to compare trigger offsets and lap-time deltas.
          </div>`;
      } else {
        const rowsHtml = [...pairs]
          .reverse()
          .map((p) => {
            const passLabel = p.lapNumber === 0 ? "Holeshot" : `Lap ${p.lapNumber}`;
            const statusBadge =
              p.status === "matched"
                ? `<span class="bm-status-pill is-matched">MATCH</span>`
                : p.status === "only_a"
                  ? `<span class="bm-status-pill is-only-a">ONLY A</span>`
                  : `<span class="bm-status-pill is-only-b">ONLY B</span>`;
            const peakA = fmtPeakValue(p.primaryPeak, primMode);
            const peakB = fmtPeakValue(p.referencePeak, refMode);
            const cellA =
              p.status === "only_b"
                ? `<span class="note">Missed</span>`
                : `<span class="mono">${p.lapNumber > 0 ? fmtLapSec(p.primaryLapSec) : "Start"}</span>${
                    peakA ? `<span class="bm-peak-note mono">${esc(peakA)}</span>` : ""
                  }`;
            const cellB =
              p.status === "only_a"
                ? `<span class="note">Missed</span>`
                : `<span class="mono">${p.lapNumber > 0 ? fmtLapSec(p.referenceLapSec) : "Start"}</span>${
                    peakB ? `<span class="bm-peak-note mono">${esc(peakB)}</span>` : ""
                  }`;
            const lapDeltaVal = p.lapDeltaMs;
            const lapDeltaCls =
              lapDeltaVal === null || lapDeltaVal === undefined
                ? ""
                : Math.abs(lapDeltaVal) <= 5
                  ? "is-good"
                  : Math.abs(lapDeltaVal) <= 15
                    ? "is-mid"
                    : "is-high";
            return `
              <tr data-bm-pair-id="${p.pairId}" class="${this.selectedPairId === p.pairId ? "is-selected" : ""}">
                <td>
                  <span class="bm-pilot-cell">
                    <span class="bm-pilot-dot" style="background:${esc(p.color || "#38bdf8")}"></span>
                    <strong>${esc(p.callsign)}</strong>
                    ${p.channelLabel ? `<span class="bm-pilot-ch mono">${esc(p.channelLabel)}</span>` : ""}
                  </span>
                </td>
                <td class="mono">${esc(passLabel)}</td>
                <td>${statusBadge}</td>
                <td>${cellA}</td>
                <td>${cellB}</td>
                <td class="mono bm-delta-cell ${lapDeltaCls}">${fmtSignedMs(p.lapDeltaMs)}</td>
                <td class="mono">${fmtSignedMs(p.triggerDeltaMs)}</td>
              </tr>`;
          })
          .join("");

        this.slot("bm-table-body").innerHTML = `
          <table class="table bm-compare-table">
            <thead>
              <tr>
                <th>Pilot</th>
                <th>Pass / Lap</th>
                <th>Status</th>
                <th>Timer A (${esc(primLabel)})</th>
                <th>Timer B (${esc(refLabel)})</th>
                <th>Lap Δ (A − B)</th>
                <th>Trigger Δ (tA − tB)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>`;
      }
    }
  }

  private drawChart(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    whichChart: "a" | "b"
  ): void {
    const pal = theme;
    const mode =
      whichChart === "a" ? this.rootStore.timingHardwareMode : this.rootStore.benchmark.referenceMode;
    const spec = scaleSpecForMode(mode);
    const frames = whichChart === "a" ? this.primaryFrames() : this.referenceFrames();

    const plotX = PLOT_PAD_LEFT;
    const plotY = PLOT_PAD_TOP;
    const plotW = Math.max(1, width - PLOT_PAD_LEFT - PLOT_PAD_RIGHT);
    const plotH = Math.max(1, height - PLOT_PAD_TOP - PLOT_PAD_BOTTOM);

    ctx.fillStyle = pal.chartSurface;
    ctx.fillRect(0, 0, width, height);

    const endUs = this.currentWindowEndUs();
    const startUs = endUs - this.windowUs;
    const ySpan = Math.max(1, spec.yMax - spec.yMin);

    const xOf = (tsUs: number): number => plotX + ((tsUs - startUs) / this.windowUs) * plotW;
    const yOf = (val: number): number => {
      const clamped = Math.max(spec.yMin, Math.min(spec.yMax, val));
      return plotY + (1 - (clamped - spec.yMin) / ySpan) * plotH;
    };

    // Horizontal Y grid & labels
    ctx.font = font(11, true);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const tick of spec.ticks) {
      const y = Math.round(yOf(tick)) + 0.5;
      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotX, y);
      ctx.lineTo(plotX + plotW, y);
      ctx.stroke();

      ctx.fillStyle = pal.text3;
      ctx.fillText(String(tick), plotX - 8, y);
    }

    // Shared X time ticks (relative seconds from right edge)
    const tickCount = 5;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let i = 0; i <= tickCount; i++) {
      const frac = i / tickCount;
      const x = Math.round(plotX + frac * plotW) + 0.5;
      ctx.strokeStyle = i === tickCount ? pal.gridStrong : pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, plotY);
      ctx.lineTo(x, plotY + plotH);
      ctx.stroke();

      const relSec = -((1 - frac) * this.windowUs) / 1_000_000;
      const label = Math.abs(relSec) < 0.01 ? (this.paused ? "PAUSED" : "NOW") : `${relSec.toFixed(1)}s`;
      ctx.fillStyle = pal.text3;
      ctx.fillText(label, x, plotY + plotH + 6);
    }

    // Threshold lines + right-hand drag handles when a pilot is available
    const thrSlot = this.singleThresholdSlot();
    if (thrSlot !== null) {
      const { enter, exit } = this.thresholdsForSlot(whichChart, thrSlot);
      const enterColor = whichChart === "a" ? "#38bdf8" : "#a78bfa";
      this.drawThresholdLine(ctx, plotX, plotW, yOf(enter), `ENTER ${Math.round(enter)}`, enterColor);
      if (spec.dualThreshold) {
        this.drawThresholdLine(ctx, plotX, plotW, yOf(exit), `EXIT ${Math.round(exit)}`, pal.text3);
      }
    }

    // Clip to plot area for traces & crossing markers
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotX, plotY, plotW, plotH);
    ctx.clip();

    const pilots = this.visiblePilots();
    if (frames.length > 0 && endUs > 0) {
      const from = Math.max(0, firstAtOrAfter(frames, startUs) - 1);
      const to = Math.min(frames.length - 1, firstAtOrAfter(frames, endUs));
      const approxBuckets = Math.max(240, Math.floor(plotW * 1.25));
      const bucketUs = Math.max(1, Math.floor(this.windowUs / approxBuckets));
      const useBuckets = to - from > approxBuckets;

      for (const pilot of pilots) {
        const slotIdx0 = pilot.slotIndex - 1;
        if (slotIdx0 < 0) continue;
        const stroke = adaptColorForTheme(pilot.color || "#38bdf8");
        ctx.strokeStyle = stroke;
        ctx.lineWidth = pilots.length === 1 ? 2 : 1.65;
        ctx.lineJoin = "round";
        ctx.beginPath();
        let started = false;

        if (!useBuckets) {
          for (let i = from; i <= to; i++) {
            const v = frames[i].rssi[slotIdx0];
            if (v === undefined) continue;
            const x = xOf(frames[i].timestampUs);
            const y = yOf(v);
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
        } else {
          let curBucket = -1;
          let peakV = -Infinity;
          let peakTs = 0;
          for (let i = from; i <= to; i++) {
            const fr = frames[i];
            const v = fr.rssi[slotIdx0];
            if (v === undefined) continue;
            const b = Math.floor(fr.timestampUs / bucketUs);
            if (b !== curBucket) {
              if (curBucket >= 0 && peakV > -Infinity) {
                const x = xOf(peakTs);
                const y = yOf(peakV);
                if (!started) {
                  ctx.moveTo(x, y);
                  started = true;
                } else {
                  ctx.lineTo(x, y);
                }
              }
              curBucket = b;
              peakV = v;
              peakTs = fr.timestampUs;
            } else if (v > peakV) {
              peakV = v;
              peakTs = fr.timestampUs;
            }
          }
          if (curBucket >= 0 && peakV > -Infinity) {
            const x = xOf(peakTs);
            const y = yOf(peakV);
            if (!started) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }
    }

    // Crossing markers for visible paired passes
    const visSlots = new Set(pilots.map((p) => p.slotIndex));
    const pairs = this.rootStore.benchmark.pairs;
    for (let i = 0; i < pairs.length; i++) {
      const p = pairs[i];
      if (!visSlots.has(p.slotIndex)) continue;
      const ts = whichChart === "a" ? p.primaryTimeUs : p.referenceTimeUs;
      if (!ts || ts < startUs || ts > endUs) continue;

      const x = Math.round(xOf(ts)) + 0.5;
      const isSel = this.selectedPairId === p.pairId;
      const color =
        p.status === "matched"
          ? pal.good
          : whichChart === "a"
            ? "#f59e0b"
            : "#f43f5e";

      ctx.save();
      ctx.strokeStyle = isSel ? pal.accent : withAlpha(color, 0.85);
      ctx.lineWidth = isSel ? 2 : 1.25;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x, plotY);
      ctx.lineTo(x, plotY + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      const tag =
        p.lapNumber === 0
          ? "HS"
          : p.status === "matched" && p.lapDeltaMs !== null && p.lapDeltaMs !== undefined && whichChart === "b"
            ? `L${p.lapNumber} (${fmtSignedMs(p.lapDeltaMs)})`
            : p.status !== "matched"
              ? `L${p.lapNumber} · ${p.status === "only_a" ? "ONLY A" : "ONLY B"}`
              : `L${p.lapNumber}`;
      ctx.font = font(10.5, true);
      const tw = ctx.measureText(tag).width + 10;
      const bx = Math.max(plotX + 2, Math.min(plotX + plotW - tw - 2, x - tw / 2));
      const by = plotY + 4;
      ctx.fillStyle = withAlpha(pal.bg, 0.88);
      ctx.strokeStyle = withAlpha(color, 0.75);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 17, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(tag, bx + tw / 2, by + 8.5);
      ctx.restore();
    }

    // Synchronized hover crosshair across BOTH charts
    if (this.hoverTimestampUs !== null && this.hoverTimestampUs >= startUs && this.hoverTimestampUs <= endUs) {
      const hx = Math.round(xOf(this.hoverTimestampUs)) + 0.5;
      ctx.strokeStyle = pal.text2;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(hx, plotY);
      ctx.lineTo(hx, plotY + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      if (frames.length > 0 && pilots.length > 0) {
        const idx = Math.min(frames.length - 1, Math.max(0, firstAtOrAfter(frames, this.hoverTimestampUs)));
        const fr = frames[idx];
        const parts: string[] = [];
        for (const p of pilots.slice(0, 3)) {
          const v = fr?.rssi[p.slotIndex - 1];
          if (v !== undefined) {
            parts.push(`${p.callsign}: ${Math.round(v)} ${spec.unit}`);
          }
        }
        if (parts.length > 0) {
          const tip = parts.join("  ·  ");
          ctx.font = font(11, true);
          const tw = ctx.measureText(tip).width + 14;
          const tx = hx + 10 + tw > plotX + plotW ? hx - 10 - tw : hx + 10;
          const ty = plotY + plotH - 24;
          ctx.fillStyle = withAlpha(pal.bg, 0.92);
          ctx.strokeStyle = pal.gridStrong;
          ctx.beginPath();
          ctx.roundRect(tx, ty, tw, 20, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = pal.text;
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(tip, tx + 7, ty + 10);
        }
      }
    }

    if (frames.length === 0) {
      ctx.font = font(12, false);
      ctx.fillStyle = pal.text3;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        whichChart === "a"
          ? "Waiting for Timer A (Primary) 50 Hz telemetry on Gate 1…"
          : "Waiting for Timer B (Reference) 50 Hz telemetry…",
        plotX + plotW / 2,
        plotY + plotH / 2
      );
    }

    ctx.restore();
  }

  private drawThresholdLine(
    ctx: CanvasRenderingContext2D,
    plotX: number,
    plotW: number,
    yRaw: number,
    label: string,
    color: string
  ): void {
    const y = Math.round(yRaw) + 0.5;
    ctx.save();
    ctx.strokeStyle = withAlpha(color, 0.75);
    ctx.lineWidth = 1.2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(plotX, y);
    ctx.lineTo(plotX + plotW, y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Right-margin draggable handle pill
    const hx = plotX + plotW + 4;
    const hw = PLOT_PAD_RIGHT - 8;
    const hh = 16;
    ctx.fillStyle = withAlpha(color, 0.16);
    ctx.strokeStyle = withAlpha(color, 0.8);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(hx, y - hh / 2, hw, hh, 4);
    ctx.fill();
    ctx.stroke();

    ctx.font = font(9.5, true);
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label.replace(/^(ENTER|EXIT)\s+/, (m) => (m.startsWith("ENTER") ? "▲ " : "▼ ")), hx + hw / 2, y);
    ctx.restore();
  }

  private exportCsv(): void {
    const snap = this.rootStore.benchmark;
    const pairs = this.filteredPairs();
    if (pairs.length === 0) return;

    const lines = [
      [
        "pair_id",
        "slot_index",
        "callsign",
        "channel",
        "pass_number",
        "lap_number",
        "status",
        "primary_mode",
        "reference_mode",
        "primary_time_us",
        "reference_time_us",
        "trigger_delta_ms",
        "primary_lap_sec",
        "reference_lap_sec",
        "lap_delta_ms",
        "primary_peak",
        "reference_peak",
      ].join(","),
    ];

    for (const p of pairs) {
      lines.push(
        [
          p.pairId,
          p.slotIndex,
          `"${(p.callsign || "").replace(/"/g, '""')}"`,
          `"${(p.channelLabel || "").replace(/"/g, '""')}"`,
          p.passNumber,
          p.lapNumber,
          p.status,
          snap.primaryMode,
          snap.referenceMode,
          p.primaryTimeUs ?? "",
          p.referenceTimeUs ?? "",
          p.triggerDeltaMs !== null && p.triggerDeltaMs !== undefined ? p.triggerDeltaMs.toFixed(3) : "",
          p.primaryLapSec ? p.primaryLapSec.toFixed(4) : "",
          p.referenceLapSec ? p.referenceLapSec.toFixed(4) : "",
          p.lapDeltaMs !== null && p.lapDeltaMs !== undefined ? p.lapDeltaMs.toFixed(3) : "",
          p.primaryPeak ?? "",
          p.referencePeak ?? "",
        ].join(",")
      );
    }

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `slaprf-timer-benchmark-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
}
