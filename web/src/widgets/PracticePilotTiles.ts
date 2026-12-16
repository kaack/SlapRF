import { Component } from "../core/component";
import {
  esc,
  fmtAgo,
  fmtDelta,
  fmtTime,
  LAP_BREAK_GAP_THRESHOLD_SEC,
  lapBreakGapSec,
} from "../core/format";
import { icons } from "../core/icons";
import { adaptColorForTheme } from "../core/theme";
import { formatBandChannelShort, formatBandChannelWithFreq } from "../core/vtx_channels";
import { currentLap, practiceStats } from "../state/analysis";
import { allLapsFor, currentSectorIndex, gateColor } from "../state/selectors";
import { AppStore } from "../state/store";
import { LapRecord, Pilot } from "../types/models";
import { renderEmpty, renderSparkline } from "./markup";

const LIVE_CLOCK_TICK_MS = 100;
const SPARK_LAPS = 12;

function formatConsecutiveWindowSec(sec: number): string {
  if (!(sec > 0) || !Number.isFinite(sec)) return "—";
  if (sec >= 60) {
    const mins = Math.floor(sec / 60);
    const rem = sec - mins * 60;
    return `${mins}:${rem.toFixed(3).padStart(6, "0")}`;
  }
  return fmtTime(sec);
}

function formatSessionClockSec(sec: number): string {
  const clean = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(clean / 3600);
  const mins = Math.floor((clean % 3600) / 60);
  const secs = clean % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function computeBestThreeConsecutiveSec(
  allPilotLaps: LapRecord[],
  manualBreakTimestampsUs: number[]
): number {
  if (allPilotLaps.length < 3) return 0;
  let bestSum = 0;
  const hasManualBreakBetween = (aEndUs: number, bStartUs: number): boolean => {
    for (let i = 0; i < manualBreakTimestampsUs.length; i++) {
      const ts = manualBreakTimestampsUs[i];
      if (ts >= aEndUs && ts <= bStartUs) return true;
    }
    return false;
  };

  for (let i = 0; i + 2 < allPilotLaps.length; i++) {
    const a = allPilotLaps[i];
    const b = allPilotLaps[i + 1];
    const c = allPilotLaps[i + 2];
    if (a.invalidated || b.invalidated || c.invalidated) continue;
    if (!(a.lapTimeSec > 0) || !(b.lapTimeSec > 0) || !(c.lapTimeSec > 0)) continue;
    if (b.lapNumber !== a.lapNumber + 1 || c.lapNumber !== b.lapNumber + 1) continue;
    const gapAB = lapBreakGapSec(b, a);
    const gapBC = lapBreakGapSec(c, b);
    if (gapAB >= LAP_BREAK_GAP_THRESHOLD_SEC || gapBC >= LAP_BREAK_GAP_THRESHOLD_SEC) continue;
    const bStartUs = Math.max(0, Math.round(b.completedAtUs - b.lapTimeSec * 1_000_000));
    const cStartUs = Math.max(0, Math.round(c.completedAtUs - c.lapTimeSec * 1_000_000));
    if (
      hasManualBreakBetween(a.completedAtUs, bStartUs) ||
      hasManualBreakBetween(b.completedAtUs, cStartUs)
    ) {
      continue;
    }
    const sum = a.lapTimeSec + b.lapTimeSec + c.lapTimeSec;
    if (bestSum === 0 || sum < bestSum) {
      bestSum = sum;
    }
  }
  return bestSum;
}

export type PracticeTileCols = 1 | 2 | 3 | 4;

export function isPhoneTileViewport(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia(
      "(max-width: 640px), (max-height: 540px) and (orientation: landscape) and (max-width: 960px)"
    ).matches
  );
}

export function getAllowedPracticeTileColumns(): PracticeTileCols[] {
  if (typeof window === "undefined") return [1, 2, 3, 4];
  const vw = window.innerWidth || document.documentElement?.clientWidth || 1280;
  const vh = window.innerHeight || document.documentElement?.clientHeight || 800;
  const isCoarseTouch =
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(hover: none) and (pointer: coarse)").matches) ||
    ((typeof navigator !== "undefined" ? navigator.maxTouchPoints ?? 0 : 0) > 1 &&
      Math.max(vw, vh) <= 1400);
  // Tablet portrait (641..900px, or coarse-touch tablet with width < height): 1 or 2 columns (default 2)
  if ((vw >= 641 && vw <= 900 && vh >= 541) || (isCoarseTouch && vw >= 641 && vh >= 541 && vw < vh)) {
    return [1, 2];
  }
  // Tablet landscape (coarse-touch tablet with width >= height): 1, 2, or 3 columns (default 2; 4 is too cramped)
  if (isCoarseTouch && vw >= 641 && vh >= 541 && vw >= vh) {
    return [1, 2, 3];
  }
  return [1, 2, 3, 4];
}

export interface PracticePilotTilesOptions {
  onSelectPilot: (slotIndex: number) => void;
  onExitFullscreen?: () => void;
  isFullscreen?: () => boolean;
  isSessionActive?: () => boolean;
  getColumns?: () => PracticeTileCols;
  getAllowedColumns?: () => PracticeTileCols[];
  onChangeColumns?: (cols: PracticeTileCols) => void;
}

/**
 * Practice -> Run -> Tiles:
 * Native SlapRF pilot tile board displaying each enabled session pilot in fixed slot order
 * using SlapRF's matte card surfaces, 3px live pilot swatch, cubic pace sparkline,
 * 1px hairline recent-laps & stat-row grids, and .split-best / .tone-accent highlights.
 */
export class PracticePilotTiles extends Component {
  private readonly store: AppStore;
  private readonly opts: PracticePilotTilesOptions;
  private lastBodyHtmlBySlot = new Map<number, string>();
  private lastRenderedSlotOrder = "";
  private fsColsMenuOpen = false;

  constructor(el: HTMLElement, store: AppStore, opts: PracticePilotTilesOptions) {
    super(el);
    this.store = store;
    this.opts = opts;

    this.listen(el, "click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-tiles-fs-dd-toggle]")) {
        e.stopPropagation();
        this.fsColsMenuOpen = !this.fsColsMenuOpen;
        this.lastRenderedSlotOrder = "";
        this.render();
        return;
      }
      const fsColBtn = target.closest<HTMLButtonElement>("[data-tiles-fs-cols]");
      if (fsColBtn && !fsColBtn.disabled) {
        e.stopPropagation();
        this.fsColsMenuOpen = false;
        const c = Number(fsColBtn.dataset.tilesFsCols);
        if (c === 1 || c === 2 || c === 3 || c === 4) {
          this.opts.onChangeColumns?.(c);
        }
        this.lastRenderedSlotOrder = "";
        this.render();
        return;
      }
      if (this.fsColsMenuOpen && !target.closest("[data-tiles-fs-dd-wrap]")) {
        this.fsColsMenuOpen = false;
        this.lastRenderedSlotOrder = "";
        this.render();
      }
      if (target.closest("[data-tiles-exit-fullscreen]")) {
        e.stopPropagation();
        this.fsColsMenuOpen = false;
        this.opts.onExitFullscreen?.();
        return;
      }
      if (this.opts.isFullscreen?.()) {
        return;
      }
      const card = target.closest<HTMLElement>("[data-pilot-tile]");
      if (!card) return;
      const slot = Number(card.dataset.pilotTile);
      if (slot > 0) {
        this.opts.onSelectPilot(slot);
      }
    });

    this.onDispose(
      store.subscribe(["laps", "crossings", "config", "practice", "status"], () => this.render())
    );
    const onResize = (): void => {
      this.syncFullscreenScale();
    };
    window.addEventListener("resize", onResize);
    this.onDispose(() => window.removeEventListener("resize", onResize));
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => this.syncFullscreenScale());
      ro.observe(this.el);
      this.onDispose(() => ro.disconnect());
    }
    const clockTimer = window.setInterval(() => this.tickLiveClocks(), LIVE_CLOCK_TICK_MS);
    this.onDispose(() => window.clearInterval(clockTimer));
    this.render();
  }

  public refresh(): void {
    this.render();
  }

  /**
   * Preserves exact canonical 472px tile proportions across 1, 2, 3, and 4 columns:
   * - In Fullscreen: scales the stage up or down to fill ~95% of the viewport without stretching.
   * - In normal desktop & tablet views: keeps tiles at 1:1 (472px width) when space permits, and
   *   scales down proportionally via layout zoom when 2/3/4 columns exceed the content pane width.
   */
  public syncFullscreenScale(): void {
    const stageEl = this.el.querySelector<HTMLElement>("[data-tiles-stage]");
    if (!stageEl) return;
    if (!this.opts.isFullscreen?.()) {
      if (isPhoneTileViewport()) {
        stageEl.style.removeProperty("zoom");
        return;
      }
      stageEl.style.removeProperty("zoom");
      const hostW = this.el.clientWidth;
      const gridEl = stageEl.querySelector<HTMLElement>(".practice-pilot-tiles-grid");
      const natW = gridEl ? gridEl.offsetWidth : stageEl.offsetWidth;
      if (hostW > 0 && natW > 0 && hostW < natW - 0.5) {
        const scale = Math.max(0.5, hostW / natW);
        stageEl.style.zoom = scale.toFixed(4);
      }
      return;
    }
    stageEl.style.zoom = "1";
    const natW = stageEl.offsetWidth;
    const natH = stageEl.offsetHeight;
    if (!(natW > 0 && natH > 0)) return;
    const vw = Math.max(320, window.innerWidth || document.documentElement.clientWidth || natW);
    const vh = Math.max(240, window.innerHeight || document.documentElement.clientHeight || natH);
    const padX = Math.round(Math.min(56, Math.max(18, vw * 0.025)));
    const padY = Math.round(Math.min(44, Math.max(16, vh * 0.025)));
    const availW = Math.max(280, vw - padX * 2);
    const availH = Math.max(200, vh - padY * 2);
    const fitW = availW / natW;
    // Allow 1..3 rows (e.g. up to 6 pilots in 2-col, 9 in 3-col, 12 in 4-col) to fit 100% on one screen;
    // for 4+ rows (such as 1-col stack or 13+ pilots), floor height shrink so cards stay readable and scroll vertically.
    const pilotCount = Number(stageEl.dataset.pilotCount) || 0;
    const gridCols = Math.max(1, Number(stageEl.dataset.gridCols) || 2);
    const rowCount = Math.ceil(pilotCount / gridCols);
    const fitH =
      rowCount > 3
        ? Math.max(gridCols === 1 ? Math.min(1.0, fitW) : fitW * 0.82, availH / natH)
        : availH / natH;
    const scale = Math.max(0.65, Math.min(3.5, Math.min(fitW, fitH)));
    stageEl.style.zoom = scale.toFixed(4);
  }

  private resolveLiveClockLabel(pilot: Pilot): { text: string; isLive: boolean } {
    const live = currentLap(this.store, pilot.slotIndex);
    if (live) {
      return {
        text: `Lap ${live.lapNumber} · ${Math.max(0, live.elapsedSec).toFixed(1)}s`,
        isLive: true,
      };
    }
    const stats = practiceStats(this.store, pilot);
    if (stats.laps.length > 0 && Number.isFinite(stats.secondsSinceSeen)) {
      return {
        text: `Idle · ${fmtAgo(stats.secondsSinceSeen)}`,
        isLive: false,
      };
    }
    return {
      text: stats.laps.length > 0 ? "Idle" : "Ready",
      isLive: false,
    };
  }

  private resolveSessionClockInfo(): { clockText: string; statusText: string; isRunning: boolean } {
    const sess = this.store.selectedPracticeSession;
    const isRunning = Boolean(
      this.opts.isSessionActive
        ? this.opts.isSessionActive()
        : sess?.active && !sess?.paused && this.store.raceArmed
    );
    const statusText = isRunning
      ? "Practice running"
      : sess?.paused
        ? "Practice paused"
        : "Practice idle";

    let elapsedSec = 0;
    const allCrossings = this.store.crossings;
    const allLaps = this.store.laps;
    let firstUs = 0;
    for (let i = 0; i < allCrossings.length; i++) {
      const ts = allCrossings[i].timestampUs;
      if (ts > 0 && (firstUs === 0 || ts < firstUs)) firstUs = ts;
    }
    for (let i = 0; i < allLaps.length; i++) {
      const startUs = Math.max(
        1,
        Math.round(allLaps[i].completedAtUs - allLaps[i].lapTimeSec * 1_000_000)
      );
      if (allLaps[i].completedAtUs > 0 && (firstUs === 0 || startUs < firstUs)) {
        firstUs = startUs;
      }
    }
    const latestUs = Math.max(
      this.store.smoothLatestTimestampUs,
      this.store.latestTimestampUs,
      isRunning ? this.store.liveServerTimestampUs || 0 : 0,
      allLaps.reduce((m, l) => (l.completedAtUs > m ? l.completedAtUs : m), 0)
    );
    if (firstUs > 0 && latestUs >= firstUs) {
      elapsedSec = (latestUs - firstUs) / 1_000_000;
    }
    return {
      clockText: formatSessionClockSec(elapsedSec),
      statusText,
      isRunning,
    };
  }

  /** Updates running clock text nodes in place so tile DOM / :hover / clicks never churn at 10 Hz. */
  private tickLiveClocks(): void {
    const isFullscreen = Boolean(this.opts.isFullscreen?.());
    if (!this.el.isConnected || (!isFullscreen && this.el.offsetParent === null)) return;
    const pilots = this.store.enabledPilots;
    for (let i = 0; i < pilots.length; i++) {
      const p = pilots[i];
      const clockEl = this.el.querySelector<HTMLElement>(
        `[data-tile-live-clock="${p.slotIndex}"]`
      );
      if (!clockEl) continue;
      const { text, isLive } = this.resolveLiveClockLabel(p);
      if (clockEl.textContent !== text) {
        clockEl.textContent = text;
      }
      clockEl.classList.toggle("is-live", isLive);
      const dotEl = this.el.querySelector<HTMLElement>(
        `[data-tile-live-dot="${p.slotIndex}"]`
      );
      if (dotEl) {
        dotEl.classList.toggle("is-live", isLive);
      }
      const swatchEl = this.el.querySelector<HTMLElement>(
        `[data-tile-swatch="${p.slotIndex}"]`
      );
      if (swatchEl) {
        swatchEl.classList.toggle("is-live", isLive);
      }
    }
    const fsClockEl = this.el.querySelector<HTMLElement>("[data-tiles-fs-clock]");
    const fsStatusEl = this.el.querySelector<HTMLElement>("[data-tiles-fs-status]");
    const fsDotEl = this.el.querySelector<HTMLElement>("[data-tiles-fs-dot]");
    if (fsClockEl && fsStatusEl) {
      const info = this.resolveSessionClockInfo();
      if (fsClockEl.textContent !== info.clockText) {
        fsClockEl.textContent = info.clockText;
      }
      if (fsStatusEl.textContent !== info.statusText) {
        fsStatusEl.textContent = info.statusText;
      }
      fsStatusEl.classList.toggle("is-live", info.isRunning);
      if (fsDotEl) {
        fsDotEl.classList.toggle("is-up", info.isRunning);
      }
    }
  }

  private render(): void {
    const pilots = [...this.store.enabledPilots].sort((a, b) => a.slotIndex - b.slotIndex);
    if (pilots.length === 0) {
      this.lastBodyHtmlBySlot.clear();
      this.lastRenderedSlotOrder = "";
      this.el.innerHTML = `<div class="card">${renderEmpty(
        "No pilots in this session",
        "Open the Pilots tab above to add pilots to this practice session."
      )}</div>`;
      return;
    }

    const allowedCols: PracticeTileCols[] =
      this.opts.getAllowedColumns?.() ?? getAllowedPracticeTileColumns();
    const rawCols: PracticeTileCols = this.opts.getColumns?.() ?? 2;
    const maxAllowed = allowedCols[allowedCols.length - 1] ?? 2;
    const chosenCols = Math.min(rawCols, maxAllowed) as PracticeTileCols;
    const gridCols = pilots.length <= 1 ? 1 : chosenCols;
    const slotOrderSig = `${pilots.map((p) => p.slotIndex).join(",")}:${pilots.length}:${gridCols}:${allowedCols.join(",")}:${this.fsColsMenuOpen ? 1 : 0}`;
    let gridEl = this.el.querySelector<HTMLElement>(".practice-pilot-tiles-grid");
    const rebuiltGrid = !gridEl || this.lastRenderedSlotOrder !== slotOrderSig;
    if (rebuiltGrid) {
      this.lastRenderedSlotOrder = slotOrderSig;
      this.lastBodyHtmlBySlot.clear();
      const info = this.resolveSessionClockInfo();
      const fsColsDdHtml =
        pilots.length > 1
          ? `<div class="dir-row-more-wrap practice-tiles-dd-wrap" data-tiles-fs-dd-wrap>
              <button
                type="button"
                class="btn btn-sm practice-tiles-fs-cols-btn${this.fsColsMenuOpen ? " is-menu-open" : ""}"
                data-tiles-fs-dd-toggle="1"
                aria-haspopup="menu"
                aria-expanded="${this.fsColsMenuOpen ? "true" : "false"}"
                title="Choose tile columns"
              ><span>Tiles <span class="practice-tiles-dd-count">${chosenCols}</span></span><span class="practice-tiles-dd-caret" aria-hidden="true">${icons.chevronDown(12)}</span></button>
              ${
                this.fsColsMenuOpen
                  ? `<div class="dir-row-more-menu practice-tiles-cols-menu" role="menu" aria-label="Tile columns">
                      ${allowedCols
                        .map(
                          (c) => `<button
                            type="button"
                            class="dir-row-more-item practice-tiles-cols-item${chosenCols === c ? " is-selected" : ""}"
                            role="menuitemradio"
                            aria-checked="${chosenCols === c ? "true" : "false"}"
                            data-tiles-fs-cols="${c}"
                          ><span>${c === 1 ? "1 column" : `${c} columns`}</span><span class="practice-tiles-cols-check" aria-hidden="true">${chosenCols === c ? icons.check(14) : ""}</span></button>`
                        )
                        .join("")}
                    </div>`
                  : ""
              }
            </div>`
          : "";
      this.el.innerHTML = `
        <div class="practice-tiles-stage" data-tiles-stage data-pilot-count="${pilots.length}" data-grid-cols="${gridCols}">
          <div class="practice-tiles-fs-bar" data-tiles-fs-bar>
            <div class="practice-tiles-fs-left">
              <span class="status-dot${info.isRunning ? " is-up" : ""}" data-tiles-fs-dot></span>
              <span class="practice-tiles-fs-clock mono" data-tiles-fs-clock>${esc(info.clockText)}</span>
              <span class="practice-tiles-fs-status${info.isRunning ? " is-live" : ""}" data-tiles-fs-status>${esc(info.statusText)}</span>
            </div>
            <div class="practice-tiles-fs-right">
              ${fsColsDdHtml}
              <button
                type="button"
                class="btn btn-sm btn-icon practice-tiles-fs-close"
                data-tiles-exit-fullscreen="1"
                title="Exit fullscreen (F or Esc)"
                aria-label="Exit fullscreen"
              >${icons.close(15)}</button>
            </div>
          </div>
          <div class="practice-pilot-tiles-grid" data-pilot-count="${pilots.length}" data-grid-cols="${gridCols}">
            ${pilots
              .map(
                (p) =>
                  `<article class="card card-flush practice-pilot-tile" data-pilot-tile="${p.slotIndex}" tabindex="0" role="button" aria-label="${esc(p.callsign)} practice tile"></article>`
              )
              .join("")}
          </div>
        </div>`;
      gridEl = this.el.querySelector<HTMLElement>(".practice-pilot-tiles-grid")!;
    } else {
      const info = this.resolveSessionClockInfo();
      const fsClockEl = this.el.querySelector<HTMLElement>("[data-tiles-fs-clock]");
      const fsStatusEl = this.el.querySelector<HTMLElement>("[data-tiles-fs-status]");
      const fsDotEl = this.el.querySelector<HTMLElement>("[data-tiles-fs-dot]");
      if (fsClockEl) fsClockEl.textContent = info.clockText;
      if (fsStatusEl) {
        fsStatusEl.textContent = info.statusText;
        fsStatusEl.classList.toggle("is-live", info.isRunning);
      }
      if (fsDotEl) {
        fsDotEl.classList.toggle("is-up", info.isRunning);
      }
    }

    // Compute best-lap rank across pilots while keeping DOM cards in fixed slot order
    const bestBySlot = new Map<number, number>();
    let sessionBestSec = 0;
    for (const p of pilots) {
      const valid = allLapsFor(this.store, p.slotIndex).filter(
        (l) => !l.invalidated && l.lapTimeSec > 0
      );
      let b = 0;
      for (let i = 0; i < valid.length; i++) {
        if (b === 0 || valid[i].lapTimeSec < b) b = valid[i].lapTimeSec;
      }
      bestBySlot.set(p.slotIndex, b);
      if (b > 0 && (sessionBestSec === 0 || b < sessionBestSec)) {
        sessionBestSec = b;
      }
    }
    const rankedSlots = [...pilots]
      .sort((a, b) => {
        const ba = bestBySlot.get(a.slotIndex) ?? 0;
        const bb = bestBySlot.get(b.slotIndex) ?? 0;
        if (ba > 0 && bb > 0) return ba - bb;
        if (ba > 0 !== bb > 0) return ba > 0 ? -1 : 1;
        return a.slotIndex - b.slotIndex;
      })
      .map((p) => p.slotIndex);
    const rankBySlot = new Map<number, number>();
    for (let i = 0; i < rankedSlots.length; i++) {
      rankBySlot.set(rankedSlots[i], i + 1);
    }

    const breaksBySlot = new Map<number, number[]>();
    for (const b of this.store.breaks) {
      let arr = breaksBySlot.get(b.slotIndex);
      if (!arr) {
        arr = [];
        breaksBySlot.set(b.slotIndex, arr);
      }
      arr.push(b.timestampUs);
    }

    for (let i = 0; i < pilots.length; i++) {
      const pilot = pilots[i];
      const tileEl = gridEl.querySelector<HTMLElement>(
        `[data-pilot-tile="${pilot.slotIndex}"]`
      );
      if (!tileEl) continue;

      const pColor = adaptColorForTheme(pilot.color || "#38bdf8");
      tileEl.style.setProperty("--c", pColor);

      const liveClock = this.resolveLiveClockLabel(pilot);
      const innerHtml = this.buildTileInnerHtml(
        pilot,
        pColor,
        rankBySlot.get(pilot.slotIndex) ?? i + 1,
        sessionBestSec,
        breaksBySlot.get(pilot.slotIndex) ?? [],
        liveClock
      );
      if (this.lastBodyHtmlBySlot.get(pilot.slotIndex) !== innerHtml) {
        this.lastBodyHtmlBySlot.set(pilot.slotIndex, innerHtml);
        tileEl.innerHTML = innerHtml;
      } else {
        const clockEl = tileEl.querySelector<HTMLElement>(
          `[data-tile-live-clock="${pilot.slotIndex}"]`
        );
        if (clockEl) {
          if (clockEl.textContent !== liveClock.text) {
            clockEl.textContent = liveClock.text;
          }
          clockEl.classList.toggle("is-live", liveClock.isLive);
        }
      }
    }
    if (rebuiltGrid) {
      this.syncFullscreenScale();
    }
  }

  private buildTileInnerHtml(
    pilot: Pilot,
    pColor: string,
    rank: number,
    sessionBestSec: number,
    manualBreaksUs: number[],
    liveClock: { text: string; isLive: boolean }
  ): string {
    const allPilotLaps = allLapsFor(this.store, pilot.slotIndex);
    const validLaps = allPilotLaps.filter((l) => !l.invalidated && l.lapTimeSec > 0);
    const lapCount = validLaps.length;
    const lastLap = lapCount > 0 ? validLaps[lapCount - 1] : null;
    const lastLapSec = lastLap ? lastLap.lapTimeSec : 0;

    let bestLapSec = 0;
    for (let i = 0; i < validLaps.length; i++) {
      const t = validLaps[i].lapTimeSec;
      if (bestLapSec === 0 || t < bestLapSec) {
        bestLapSec = t;
      }
    }

    let prevBestSec = 0;
    for (let i = 0; i + 1 < validLaps.length; i++) {
      const t = validLaps[i].lapTimeSec;
      if (prevBestSec === 0 || t < prevBestSec) {
        prevBestSec = t;
      }
    }

    const isLastLapPb =
      lastLap !== null &&
      bestLapSec > 0 &&
      Math.abs(lastLapSec - bestLapSec) <= 0.0005 &&
      (prevBestSec === 0 || lastLapSec < prevBestSec - 0.0005);
    const isSessionFastest =
      bestLapSec > 0 && sessionBestSec > 0 && Math.abs(bestLapSec - sessionBestSec) <= 0.0005;

    let deltaHtml = `<span class="practice-tile-delta is-muted">—</span>`;
    if (lastLap !== null && bestLapSec > 0) {
      if (isLastLapPb) {
        const gainText = prevBestSec > 0 ? `${fmtDelta(lastLapSec - prevBestSec)}s · ` : "";
        deltaHtml = `<span class="split split-best practice-tile-delta is-pb" data-tile-delta="pb">${esc(gainText)}Personal best</span>`;
      } else {
        const diff = Math.max(0, lastLapSec - bestLapSec);
        const diffText = diff < 0.0005 ? "±0.000s" : `${fmtDelta(diff)}s`;
        const offPace = bestLapSec > 0 && lastLapSec > bestLapSec * 1.08;
        deltaHtml = `<span class="practice-tile-delta mono${offPace ? " tone-bad" : ""}" data-tile-delta="off">${esc(diffText)} vs best</span>`;
      }
    }

    const prevFive =
      lapCount > 1
        ? validLaps.slice(Math.max(0, lapCount - 6), lapCount - 1).reverse()
        : [];
    const prevCellsHtml: string[] = [];
    for (let i = 0; i < 5; i++) {
      const pl = prevFive[i];
      if (pl) {
        const isCellPb = bestLapSec > 0 && Math.abs(pl.lapTimeSec - bestLapSec) <= 0.0005;
        prevCellsHtml.push(`
          <div class="practice-tile-prev-cell${isCellPb ? " is-pb" : ""}">
            <span class="practice-tile-prev-lbl">Lap ${pl.lapNumber}</span>
            <span class="practice-tile-prev-val mono${isCellPb ? " tone-accent" : ""}">${fmtTime(pl.lapTimeSec)}</span>
          </div>`);
      } else {
        prevCellsHtml.push(`
          <div class="practice-tile-prev-cell is-empty">
            <span class="practice-tile-prev-lbl">—</span>
            <span class="practice-tile-prev-val mono">—</span>
          </div>`);
      }
    }

    const best3Sec = computeBestThreeConsecutiveSec(allPilotLaps, manualBreaksUs);
    const fullCh =
      pilot.channel > 0
        ? esc(formatBandChannelWithFreq(pilot.band, pilot.channel, pilot.frequencyMhz))
        : `<span class="tone-warn">No channel</span>`;
    const shortCh =
      pilot.channel > 0
        ? esc(formatBandChannelShort(pilot.band, pilot.channel))
        : `<span class="tone-warn">OFF</span>`;

    const gates = this.store.nodes;
    const sector = liveClock.isLive ? currentSectorIndex(this.store, pilot.slotIndex) : -1;
    const segmentsHtml =
      gates.length > 1
        ? `<div class="segments practice-tile-segments">${gates
            .map((g, gi) => {
              const nextGate = gates[(gi + 1) % gates.length];
              const c1 = gateColor(this.store, g.gateId);
              const c2 = nextGate ? gateColor(this.store, nextGate.gateId) : c1;
              return `<span class="seg ${gi < sector ? "is-done" : gi === sector ? "is-live" : ""}" style="--c1:${c1};--c2:${c2}"></span>`;
            })
            .join("")}</div>`
        : "";

    const sparkHtml =
      validLaps.length >= 2
        ? `<div class="practice-tile-spark" style="color:${pColor}" title="Recent lap pace">${renderSparkline(
            validLaps.slice(-SPARK_LAPS).map((l) => l.lapTimeSec),
            116,
            34
          )}</div>`
        : "";

    return `
      <header class="practice-tile-head">
        <div class="pilot-cell practice-tile-identity">
          <span class="pilot-swatch${liveClock.isLive ? " is-live" : ""}" data-tile-swatch="${pilot.slotIndex}" style="--c:${pColor}"></span>
          <div class="practice-tile-id-text">
            <div class="practice-tile-name-row">
              <span class="pilot-name practice-tile-callsign">${esc(pilot.callsign)}</span>
              <span class="pos${rank === 1 && bestLapSec > 0 ? " is-leader" : ""}" title="Session rank #${rank}">${rank}</span>
            </div>
            <div class="pilot-meta">
              <span class="pilot-meta-full">${fullCh}</span>
              <span class="pilot-meta-short">${shortCh}</span>
            </div>
          </div>
        </div>
        <div class="practice-tile-status-col">
          <div class="practice-tile-live-row">
            <span class="pilot-live-dot${liveClock.isLive ? " is-live" : ""}" data-tile-live-dot="${pilot.slotIndex}"></span>
            <span class="practice-tile-live-clock mono${liveClock.isLive ? " is-live" : ""}" data-tile-live-clock="${pilot.slotIndex}">${esc(liveClock.text)}</span>
          </div>
          ${segmentsHtml}
        </div>
      </header>
      <div class="practice-tile-hero">
        <div class="practice-tile-hero-main">
          <div class="stat-label">Last lap</div>
          <div class="practice-tile-last-row">
            <span class="practice-tile-last-val mono${lastLap ? "" : " is-empty"}">${lastLap ? fmtTime(lastLapSec) : "—"}</span>
            ${deltaHtml}
          </div>
        </div>
        ${sparkHtml}
      </div>
      <div class="practice-tile-recent-section">
        <div class="practice-tile-recent-head">
          <span class="stat-label">Recent laps</span>
          <span class="practice-tile-recent-sub">newest first</span>
        </div>
        <div class="practice-tile-prev-strip">
          ${prevCellsHtml.join("")}
        </div>
      </div>
      <footer class="practice-tile-footer">
        <div class="practice-tile-stat">
          <span class="stat-label">Best lap</span>
          <span class="practice-tile-stat-val mono${isSessionFastest ? " tone-accent" : ""}">${bestLapSec > 0 ? fmtTime(bestLapSec) : "—"}</span>
        </div>
        <div class="practice-tile-stat">
          <span class="stat-label"><span class="practice-tile-lbl-full">Best 3 consecutive</span><span class="practice-tile-lbl-short">Best 3C</span></span>
          <span class="practice-tile-stat-val mono">${formatConsecutiveWindowSec(best3Sec)}</span>
        </div>
        <div class="practice-tile-stat">
          <span class="stat-label">Laps</span>
          <span class="practice-tile-stat-val mono">${lapCount}</span>
        </div>
      </footer>`;
  }
}
