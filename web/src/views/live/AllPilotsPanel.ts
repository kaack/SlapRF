import { Component } from "../../core/component";
import { esc, fmtTime } from "../../core/format";
import { icons } from "../../core/icons";
import { ApiClient } from "../../services/api_client";
import { fastestLap } from "../../state/selectors";
import { AppStore } from "../../state/store";
import { LapTimesCard } from "../../widgets/LapTimesCard";
import { LiveStandings } from "../../widgets/LiveStandings";
import { openConfirmModal } from "../../widgets/ConfirmModal";
import { renderStatTiles } from "../../widgets/markup";
import { PilotLaps } from "../../widgets/PilotLaps";
import {
  PracticePilotTiles,
  PracticeTileCols,
} from "../../widgets/PracticePilotTiles";
import { SectionRecords } from "../../widgets/SectionRecords";

export interface AllPilotsPanelOptions {
  onExitTilesFullscreen?: () => void;
  isTilesFullscreen?: () => boolean;
  getTileColumns?: () => PracticeTileCols;
  getAllowedTileColumns?: () => PracticeTileCols[];
  onChangeTileColumns?: (cols: PracticeTileCols) => void;
}

/**
 * Live view, "All" selected: who is flying right now, how everyone's laps are trending
 * (whole lap or per section), and who is quickest on each stretch of track.
 */
export class AllPilotsPanel extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
  private resetFlashTimer: number | null = null;
  public readonly tiles: PracticePilotTiles;

  constructor(
    el: HTMLElement,
    store: AppStore,
    api: ApiClient,
    follow: (slotIndex: number) => void,
    opts?: AllPilotsPanelOptions
  ) {
    super(el);
    this.store = store;
    this.api = api;

    el.innerHTML = `
      <div class="stat-row" data-slot="stats" data-practice-mobile-pane="overview"></div>
      <section class="card card-flush practice-standings-card" data-practice-mobile-pane="overview">
        <header class="card-head">
          <div class="settings-intro"><h2>Pilots</h2><p>Ranked by best lap. Click a pilot to follow their live lap.</p></div>
          <button type="button" class="btn btn-sm btn-icon btn-ghost" data-action="reset-laps" title="Clear session laps" aria-label="Clear session laps">
            ${icons.trash(17)}
          </button>
        </header>
        <div data-slot="standings"></div>
      </section>
      <div class="practice-tiles-host" data-slot="tiles" data-practice-mobile-pane="overview"></div>
      <section class="card card-flush practice-trends-card" data-slot="laptimes" data-practice-mobile-pane="trends"></section>
      <section class="card card-flush practice-sections-card practice-desktop-sections-card" data-practice-mobile-pane="trends">
        <header class="card-head"><div class="settings-intro"><h2>Section records</h2><p>Fastest time for each pilot in every section.</p></div></header>
        <div data-slot="records"></div>
      </section>
      <section class="card card-flush practice-laps-card practice-desktop-laps-card">
        <header class="card-head">
          <div class="settings-intro"><h2>Laps</h2><p>Completed laps across all pilots, newest first. Click a lap to scratch or delete it.</p></div>
          <button type="button" class="btn btn-sm btn-icon btn-ghost" data-action="reset-laps" title="Clear session laps" aria-label="Clear session laps">
            ${icons.trash(17)}
          </button>
        </header>
        <div data-slot="laps"></div>
      </section>`;

    this.listen(el, "click", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-action="reset-laps"]');
      if (!btn) return;
      const sess = this.store.selectedPracticeSession;
      const sessLabel = sess ? `<strong>${esc(sess.name)}</strong>` : "this practice session";
      openConfirmModal({
        title: "Clear Session Laps?",
        messageHtml: `<p>Clear all recorded laps for ${sessLabel}?</p>`,
        confirmLabel: "Clear Laps",
        danger: true,
        onConfirm: async () => {
          btn.classList.remove("btn-ghost");
          btn.classList.add("btn-armed");
          if (this.resetFlashTimer !== null) {
            window.clearTimeout(this.resetFlashTimer);
          }
          this.resetFlashTimer = window.setTimeout(() => {
            this.resetFlashTimer = null;
            btn.classList.remove("btn-armed");
            btn.classList.add("btn-ghost");
          }, 350);
          const curSess = this.store.selectedPracticeSession;
          if (curSess) {
            await this.api.practiceAction({ action: "clear_session_laps", sessionId: curSess.sessionId });
          } else {
            await this.api.resetSession();
          }
        },
      });
    });

    this.adopt(new LiveStandings(this.slot("standings"), store, follow));
    this.tiles = this.adopt(
      new PracticePilotTiles(this.slot("tiles"), store, {
        onSelectPilot: follow,
        onExitFullscreen: opts?.onExitTilesFullscreen,
        isFullscreen: opts?.isTilesFullscreen,
        getColumns: opts?.getTileColumns,
        getAllowedColumns: opts?.getAllowedTileColumns,
        onChangeColumns: opts?.onChangeTileColumns,
      })
    );
    this.adopt(new LapTimesCard(this.slot("laptimes"), store));
    this.adopt(new SectionRecords(this.slot("records"), store));
    this.adopt(
      new PilotLaps(this.slot("laps"), store, {
        allPilots: true,
        onToggleLap: (lapId) => {
          const sid = store.selectedPracticeSession?.sessionId;
          void api.practiceAction({ action: "toggle_session_lap", sessionId: sid, lapId }).catch(() => {
            // Ignore if no backend connected in standalone test
          });
        },
        onDeleteLap: (lapId) => {
          const sid = store.selectedPracticeSession?.sessionId;
          void api.practiceAction({ action: "delete_session_lap", sessionId: sid, lapId }).catch(() => {
            // Ignore if no backend connected in standalone test
          });
        },
      })
    );

    this.onDispose(() => {
      if (this.resetFlashTimer !== null) {
        window.clearTimeout(this.resetFlashTimer);
      }
    });

    this.onDispose(store.subscribe(["laps", "crossings", "config", "status", "practice"], () => this.renderStats()));
    this.renderStats();
  }

  private renderStats(): void {
    const s = this.store;
    const noLaps = s.laps.length === 0 && s.crossings.length === 0;
    this.el.querySelectorAll<HTMLButtonElement>('[data-action="reset-laps"]').forEach((resetBtn) => {
      resetBtn.disabled = noLaps;
    });

    const validSessionLaps = s.laps.filter((l) => !l.invalidated && l.lapTimeSec > 0);
    const lapsBySlot = new Map<number, { callsign: string; times: number[] }>();
    for (const lap of validSessionLaps) {
      let entry = lapsBySlot.get(lap.slotIndex);
      if (!entry) {
        const pObj = s.pilot(lap.slotIndex);
        entry = {
          callsign: pObj?.callsign || lap.callsign || `Pilot ${lap.slotIndex}`,
          times: [],
        };
        lapsBySlot.set(lap.slotIndex, entry);
      }
      entry.times.push(lap.lapTimeSec);
    }
    const fastest = fastestLap(s);

    // 1. Most consistent: pilot with >= 2 valid laps who has the lowest lap-time standard deviation.
    let mostConsistent: { callsign: string; stdDevSec: number; lapCount: number } | null = null;
    for (const { callsign, times } of lapsBySlot.values()) {
      if (times.length < 2) continue;
      const meanSec = times.reduce((acc, t) => acc + t, 0) / times.length;
      const variance = times.reduce((acc, t) => acc + (t - meanSec) ** 2, 0) / times.length;
      const stdDevSec = Math.sqrt(variance);
      if (
        !mostConsistent ||
        stdDevSec < mostConsistent.stdDevSec - 1e-6 ||
        (Math.abs(stdDevSec - mostConsistent.stdDevSec) <= 1e-6 &&
          times.length > mostConsistent.lapCount)
      ) {
        mostConsistent = {
          callsign,
          stdDevSec,
          lapCount: times.length,
        };
      }
    }

    // 2. Most laps: pilot with the highest completed valid lap count in this session.
    let mostLaps: { callsign: string; lapCount: number } | null = null;
    for (const { callsign, times } of lapsBySlot.values()) {
      const count = times.length;
      if (count <= 0) continue;
      if (!mostLaps || count > mostLaps.lapCount) {
        mostLaps = {
          callsign,
          lapCount: count,
        };
      }
    }

    // 3. Overall fastest: best ratio of total laps to total track time (lowest mean track time per lap).
    let overallFastest: {
      callsign: string;
      lapCount: number;
      totalSec: number;
      avgSec: number;
    } | null = null;
    const hasMultiLapPilot = Array.from(lapsBySlot.values()).some((e) => e.times.length >= 2);
    const minLapsForOverall = hasMultiLapPilot ? 2 : 1;
    for (const { callsign, times } of lapsBySlot.values()) {
      if (times.length < minLapsForOverall) continue;
      const totalSec = times.reduce((acc, t) => acc + t, 0);
      if (totalSec <= 0) continue;
      const avgSec = totalSec / times.length;
      if (
        !overallFastest ||
        avgSec < overallFastest.avgSec - 1e-6 ||
        (Math.abs(avgSec - overallFastest.avgSec) <= 1e-6 &&
          times.length > overallFastest.lapCount)
      ) {
        overallFastest = {
          callsign,
          lapCount: times.length,
          totalSec,
          avgSec,
        };
      }
    }

    this.slot("stats").innerHTML = renderStatTiles([
      {
        label: "Most consistent",
        value: mostConsistent ? mostConsistent.callsign : "—",
        sub: mostConsistent
          ? `±${mostConsistent.stdDevSec.toFixed(2)}s spread · ${mostConsistent.lapCount} laps`
          : "Need 2+ laps",
      },
      {
        label: "Most laps",
        value: mostLaps ? mostLaps.callsign : "—",
        sub: mostLaps
          ? `${mostLaps.lapCount} lap${mostLaps.lapCount === 1 ? "" : "s"} · ${validSessionLaps.length} total`
          : "No laps yet",
      },
      {
        label: "Session fastest",
        value: fastest ? fastest.callsign : "—",
        sub: fastest ? `Lap ${fastest.lapNumber} · ${fmtTime(fastest.lapTimeSec)}s` : "No laps yet",
        tone: fastest ? "accent" : undefined,
      },
      {
        label: "Overall fastest",
        value: overallFastest ? overallFastest.callsign : "—",
        sub: overallFastest
          ? `${overallFastest.lapCount} laps / ${overallFastest.totalSec.toFixed(1)}s (${overallFastest.avgSec.toFixed(2)}s/lap)`
          : "Total laps over least track time",
      },
    ]);
  }
}
