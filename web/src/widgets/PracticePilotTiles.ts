import { Component } from "../core/component";
import {
  esc,
  fmtAgo,
  fmtDelta,
  fmtTime,
  LAP_BREAK_GAP_THRESHOLD_SEC,
  lapBreakGapSec,
} from "../core/format";
import { adaptColorForTheme } from "../core/theme";
import { formatBandChannelShort } from "../core/vtx_channels";
import { currentLap, practiceStats } from "../state/analysis";
import { allLapsFor } from "../state/selectors";
import { AppStore } from "../state/store";
import { LapRecord, Pilot } from "../types/models";
import { renderEmpty } from "./markup";

const LIVE_CLOCK_TICK_MS = 100;

function formatConsecutiveWindowSec(sec: number): string {
  if (!(sec > 0) || !Number.isFinite(sec)) return "—";
  if (sec >= 60) {
    const mins = Math.floor(sec / 60);
    const rem = sec - mins * 60;
    return `${mins}:${rem.toFixed(2).padStart(5, "0")}`;
  }
  return sec.toFixed(2);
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

export interface PracticePilotTilesOptions {
  onSelectPilot: (slotIndex: number) => void;
  onExitFullscreen?: () => void;
  isFullscreen?: () => boolean;
  isSessionActive?: () => boolean;
}

/**
 * High-visibility at-a-glance Practice Tile Dashboard (`Practice -> Run -> Tiles`):
 * displays one card per enabled session pilot in fixed slot order with live in-progress
 * lap clock, hero Last Lap + Personal Best / To-Best callout, 5 previous laps (newest first),
 * Best lap, Best 3 in a row, and total Laps.
 */
export class PracticePilotTiles extends Component {
  private readonly store: AppStore;
  private readonly opts: PracticePilotTilesOptions;
  private lastBodyHtmlBySlot = new Map<number, string>();
  private lastRenderedSlotOrder = "";

  constructor(el: HTMLElement, store: AppStore, opts: PracticePilotTilesOptions) {
    super(el);
    this.store = store;
    this.opts = opts;

    this.listen(el, "click", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest("[data-tiles-exit-fullscreen]")) {
        e.stopPropagation();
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
    const clockTimer = window.setInterval(() => this.tickLiveClocks(), LIVE_CLOCK_TICK_MS);
    this.onDispose(() => window.clearInterval(clockTimer));
    this.render();
  }

  public refresh(): void {
    this.render();
  }

  private resolveLiveClockLabel(pilot: Pilot): { text: string; isLive: boolean } {
    const live = currentLap(this.store, pilot.slotIndex);
    if (live) {
      return {
        text: `Lap ${live.lapNumber} · ${Math.max(0, live.elapsedSec).toFixed(1)}`,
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

  /** Updates only running clock text nodes in place so tile DOM / :hover / clicks never churn at 10 Hz. */
  private tickLiveClocks(): void {
    if (!this.el.isConnected || this.el.offsetParent === null) return;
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
    }
    const fsClockEl = this.el.querySelector<HTMLElement>("[data-tiles-fs-clock]");
    const fsStatusEl = this.el.querySelector<HTMLElement>("[data-tiles-fs-status]");
    if (fsClockEl && fsStatusEl) {
      const info = this.resolveSessionClockInfo();
      if (fsClockEl.textContent !== info.clockText) {
        fsClockEl.textContent = info.clockText;
      }
      if (fsStatusEl.textContent !== info.statusText) {
        fsStatusEl.textContent = info.statusText;
      }
      fsStatusEl.classList.toggle("is-live", info.isRunning);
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

    const slotOrderSig = `${pilots.map((p) => p.slotIndex).join(",")}:${pilots.length}`;
    let gridEl = this.el.querySelector<HTMLElement>(".practice-pilot-tiles-grid");
    if (!gridEl || this.lastRenderedSlotOrder !== slotOrderSig) {
      this.lastRenderedSlotOrder = slotOrderSig;
      this.lastBodyHtmlBySlot.clear();
      const info = this.resolveSessionClockInfo();
      this.el.innerHTML = `
        <div class="practice-tiles-fs-bar" data-tiles-fs-bar>
          <div class="practice-tiles-fs-left">
            <span class="practice-tiles-fs-clock mono" data-tiles-fs-clock>${esc(info.clockText)}</span>
            <span class="practice-tiles-fs-status${info.isRunning ? " is-live" : ""}" data-tiles-fs-status>${esc(info.statusText)}</span>
          </div>
          <button type="button" class="btn btn-sm btn-ghost practice-tiles-fs-close" data-tiles-exit-fullscreen="1" title="Exit fullscreen (F or Esc)">
            <span>Close</span><kbd>F</kbd>
          </button>
        </div>
        <div class="practice-pilot-tiles-grid" data-pilot-count="${pilots.length}">
          ${pilots
            .map(
              (p) =>
                `<article class="practice-pilot-tile" data-pilot-tile="${p.slotIndex}" tabindex="0" role="button" aria-label="${esc(p.callsign)} practice tile"></article>`
            )
            .join("")}
        </div>`;
      gridEl = this.el.querySelector<HTMLElement>(".practice-pilot-tiles-grid")!;
    } else {
      const info = this.resolveSessionClockInfo();
      const fsClockEl = this.el.querySelector<HTMLElement>("[data-tiles-fs-clock]");
      const fsStatusEl = this.el.querySelector<HTMLElement>("[data-tiles-fs-status]");
      if (fsClockEl) fsClockEl.textContent = info.clockText;
      if (fsStatusEl) {
        fsStatusEl.textContent = info.statusText;
        fsStatusEl.classList.toggle("is-live", info.isRunning);
      }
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
  }

  private buildTileInnerHtml(
    pilot: Pilot,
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

    let deltaBoxHtml = "";
    if (lastLap !== null && bestLapSec > 0) {
      if (isLastLapPb) {
        const pbTop = prevBestSec > 0 ? fmtDelta(lastLapSec - prevBestSec, 2) : "NEW PB";
        deltaBoxHtml = `
          <div class="practice-tile-delta-box is-pb">
            <span class="practice-tile-delta-val mono">${pbTop}</span>
            <span class="practice-tile-delta-lbl">PERSONAL BEST</span>
          </div>`;
      } else {
        const diff = Math.max(0, lastLapSec - bestLapSec);
        const diffText = diff < 0.005 ? "±0.00" : fmtDelta(diff, 2);
        deltaBoxHtml = `
          <div class="practice-tile-delta-box is-off-best">
            <span class="practice-tile-delta-val mono">${diffText}</span>
            <span class="practice-tile-delta-lbl">TO BEST</span>
          </div>`;
      }
    }

    const prevFive =
      lapCount > 1
        ? validLaps.slice(Math.max(0, lapCount - 6), lapCount - 1).reverse()
        : [];
    const prevChipsHtml: string[] = [];
    for (let i = 0; i < 5; i++) {
      const pl = prevFive[i];
      if (pl) {
        const isChipPb = bestLapSec > 0 && Math.abs(pl.lapTimeSec - bestLapSec) <= 0.0005;
        prevChipsHtml.push(`
          <div class="practice-tile-prev-chip${isChipPb ? " is-pb" : ""}">
            <span class="practice-tile-prev-lbl">LAP ${pl.lapNumber}</span>
            <span class="practice-tile-prev-val mono">${fmtTime(pl.lapTimeSec, 2)}</span>
          </div>`);
      } else {
        prevChipsHtml.push(`
          <div class="practice-tile-prev-chip is-empty">
            <span class="practice-tile-prev-lbl">—</span>
            <span class="practice-tile-prev-val mono">—</span>
          </div>`);
      }
    }

    const best3Sec = computeBestThreeConsecutiveSec(allPilotLaps, manualBreaksUs);
    const chShort =
      pilot.channel > 0 ? formatBandChannelShort(pilot.band, pilot.channel) : "OFF";

    return `
      <header class="practice-tile-head">
        <span class="practice-tile-callsign">${esc(pilot.callsign)}</span>
        <div class="practice-tile-head-right">
          <span class="practice-tile-live-clock mono${liveClock.isLive ? " is-live" : ""}" data-tile-live-clock="${pilot.slotIndex}">${esc(liveClock.text)}</span>
          <span class="practice-tile-ch-pill mono">${esc(chShort)}</span>
        </div>
      </header>
      <div class="practice-tile-hero">
        <div class="practice-tile-hero-left">
          <span class="practice-tile-section-lbl">LAST LAP</span>
          <span class="practice-tile-last-val mono${lastLap ? "" : " is-empty"}">${lastLap ? fmtTime(lastLapSec, 2) : "—"}</span>
        </div>
        ${deltaBoxHtml}
      </div>
      <div class="practice-tile-prev-wrap">
        <div class="practice-tile-prev-head">
          <span class="practice-tile-section-lbl">PREVIOUS LAPS</span>
          <span class="practice-tile-prev-sub">newest first</span>
        </div>
        <div class="practice-tile-prev-grid">
          ${prevChipsHtml.join("")}
        </div>
      </div>
      <footer class="practice-tile-footer">
        <div class="practice-tile-stat">
          <span class="practice-tile-section-lbl">BEST</span>
          <span class="practice-tile-stat-val mono">${bestLapSec > 0 ? fmtTime(bestLapSec, 2) : "—"}</span>
        </div>
        <div class="practice-tile-stat">
          <span class="practice-tile-section-lbl">BEST 3 IN A ROW</span>
          <span class="practice-tile-stat-val mono">${formatConsecutiveWindowSec(best3Sec)}</span>
        </div>
        <div class="practice-tile-stat">
          <span class="practice-tile-section-lbl">LAPS</span>
          <span class="practice-tile-stat-val mono">${lapCount}</span>
        </div>
      </footer>`;
  }
}
