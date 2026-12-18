import { Component } from "../../core/component";
import { esc } from "../../core/format";
import { icons } from "../../core/icons";
import { ApiClient } from "../../services/api_client";
import { AppStore } from "../../state/store";
import {
  BenchmarkPassPair,
  BenchmarkStats,
  DEFAULT_BENCHMARK_STATS,
  formatTimingHardwareModeLabel,
  GateThresholdUpdate,
  isLapRFMode,
  isNode255Mode,
  TimingHardwareMode,
} from "../../types/models";
import { renderStatTiles } from "../../widgets/markup";
import { PilotRssiChart } from "../../widgets/PilotRssiChart";
import { TimingRulesEditor } from "../../widgets/TimingRulesEditor";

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
 * Lightweight ApiClient proxy for Timer B (Reference) so dragging Enter/Exit handles or
 * clicking Calibrate on Chart B updates Reference thresholds independently via `/v1/benchmark/thresholds`.
 */
function createBenchmarkReferenceApiProxy(api: ApiClient, store: AppStore): ApiClient {
  return new Proxy(api, {
    get(target, prop, receiver) {
      if (prop === "setGateThresholds") {
        return async (updates: GateThresholdUpdate[]): Promise<void> => {
          const refMode = store.benchmark.referenceMode;
          for (const u of updates) {
            if (isLapRFMode(refMode)) {
              const raw = u.laprfThreshold && u.laprfThreshold > 0 ? u.laprfThreshold : u.enterDbm;
              const val = raw && raw > 0 ? raw : 800;
              await target.updateBenchmarkThresholds({
                slotIndex: u.slotIndex,
                laprfThreshold: val,
              });
            } else if (isNode255Mode(refMode)) {
              const rawEn = u.rhEnterThreshold && u.rhEnterThreshold > 0 ? u.rhEnterThreshold : u.enterDbm;
              const rawEx = u.rhExitThreshold && u.rhExitThreshold > 0 ? u.rhExitThreshold : u.exitDbm;
              const en = rawEn && rawEn > 0 ? rawEn : 95;
              const ex = rawEx && rawEx > 0 ? Math.min(en - 4, rawEx) : Math.max(6, en - 25);
              await target.updateBenchmarkThresholds({
                slotIndex: u.slotIndex,
                rhEnterThreshold: en,
                rhExitThreshold: ex,
              });
            } else {
              const en = u.enterDbm !== 0 ? u.enterDbm : -58;
              const ex = u.exitDbm && u.exitDbm !== 0 ? Math.min(en - 2, u.exitDbm) : en - 10;
              await target.updateBenchmarkThresholds({
                slotIndex: u.slotIndex,
                enterThreshold: en,
                exitThreshold: ex,
              });
            }
          }
        };
      }
      const val = Reflect.get(target, prop, receiver);
      return typeof val === "function" ? val.bind(target) : val;
    },
  });
}

/**
 * Dedicated desktop Practice `Benchmark` sub-tab ("Signals tab on steroids"):
 * - Full-featured `PilotRssiChart` for Timer A (Primary) stacked above a full-featured `PilotRssiChart` for Timer B (Reference)
 * - Native Prev Pass / Live / Next Pass, Auto X / Auto Y, Calibrate, threshold dragging, and shared Timing Rules drawer
 * - Locked two-way X-axis timeline and synchronized hover crosshair across both charts
 * - Neutral Benchmark KPI summary strip, CSV export, and click-to-zoom Paired Pass & Lap Comparison Table
 */
export class PracticeBenchmarkTab extends Component {
  private readonly rootStore: AppStore;
  private readonly workspaceStore: AppStore;
  private readonly refStore: AppStore;
  private readonly api: ApiClient;
  private readonly refApi: ApiClient;

  private chartA: PilotRssiChart | null = null;
  private chartB: PilotRssiChart | null = null;
  private rulesEditor: TimingRulesEditor | null = null;

  private selectedPairId: number | null = null;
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
    this.refStore = rootStore.forBenchmarkReference();
    this.api = api;
    this.refApi = createBenchmarkReferenceApiProxy(api, rootStore);

    this.el.innerHTML = `
      <div class="bm-tab-shell">
        <div class="stat-row is-bm-stat-row" data-slot="bm-kpi-strip"></div>
        <div class="practice-action-strip bm-action-strip" data-slot="bm-action-strip" role="region" aria-label="Benchmark actions"></div>

        <div class="bm-charts-stack">
          <div class="card card-flush bm-chart-card is-primary">
            <div class="bm-chart-head" data-slot="bm-head-a"></div>
            <div class="bm-scope-host" data-slot="bm-scope-a"></div>
          </div>

          <div class="card card-flush bm-chart-card is-reference">
            <div class="bm-chart-head" data-slot="bm-head-b"></div>
            <div class="bm-scope-host" data-slot="bm-scope-b"></div>
          </div>
        </div>

        <div class="card card-flush bm-rules-collapse" data-slot="bm-rules-collapse">
          <div class="bm-rules-summary" data-slot="bm-rules-summary" role="button" tabindex="0" aria-expanded="false">
            <span class="bm-rules-summary-left">
              ${icons.sliders(15)}
              <strong>Timer settings</strong>
            </span>
            <span class="bm-rules-summary-right">
              <span class="bm-rules-summary-scopes" data-slot="bm-rules-scopes"></span>
              <span class="bm-rules-chevron">${icons.chevronDown(15)}</span>
            </span>
          </div>
          <div class="bm-rules-body" data-slot="bm-rules-host" hidden></div>
        </div>

        <div class="card card-flush bm-table-card">
          <div class="bm-table-head" data-slot="bm-table-head"></div>
          <div class="bm-table-wrap" data-slot="bm-table-body"></div>
        </div>
      </div>`;

    this.mountCharts();
    this.bindInteractions();

    this.onDispose(
      rootStore.subscribe(["benchmark", "config", "status", "selection", "practice", "laps", "crossings"], () => {
        if (!this.isViewActive) return;
        this.syncPilotSelection();
        this.renderChrome();
      })
    );
    this.onDispose(() => this.destroyCharts());

    this.syncPilotSelection();
    this.renderChrome();
  }

  public override onActivate(): void {
    this.isViewActive = true;
    this.lastHeaderSig = "";
    this.lastTableSig = "";
    if (!this.chartA || !this.chartB) {
      this.mountCharts();
    }
    this.syncPilotSelection();
    this.renderChrome();
  }

  public override onDeactivate(): void {
    this.isViewActive = false;
    this.destroyCharts();
  }

  private mountCharts(): void {
    this.destroyCharts();
    const hostA = this.slot("bm-scope-a");
    const hostB = this.slot("bm-scope-b");
    const rulesHost = this.slot("bm-rules-host");
    hostA.innerHTML = "";
    hostB.innerHTML = "";
    rulesHost.innerHTML = "";

    const wrapA = document.createElement("div");
    hostA.appendChild(wrapA);
    this.chartA = new PilotRssiChart(wrapA, this.workspaceStore, this.api, {
      contextMode: "practice",
      hideRulesDrawer: true,
      hideGateLegend: true,
      onViewportSync: (sync) => {
        this.chartB?.applySyncedViewport(sync);
      },
    });

    const wrapB = document.createElement("div");
    hostB.appendChild(wrapB);
    this.chartB = new PilotRssiChart(wrapB, this.refStore, this.refApi, {
      contextMode: "practice",
      hideRulesDrawer: true,
      hideGateLegend: true,
      onViewportSync: (sync) => {
        this.chartA?.applySyncedViewport(sync);
      },
    });

    this.rulesEditor = new TimingRulesEditor(rulesHost, this.workspaceStore, this.api, {
      benchmarkMode: true,
      scopeHost: this.slot("bm-rules-scopes"),
      hideFooter: true,
    });
  }

  private destroyCharts(): void {
    this.chartA?.destroy();
    this.chartA = null;
    this.chartB?.destroy();
    this.chartB = null;
    this.rulesEditor?.destroy();
    this.rulesEditor = null;
  }

  private syncPilotSelection(): void {
    const focus = this.rootStore.liveFocus;
    const enabledSlots = this.workspaceStore.enabledPilots.map((p) => p.slotIndex);
    if (focus !== null) {
      this.chartA?.setPilotSlotOverride(focus);
      this.chartB?.setPilotSlotOverride(focus);
    } else if (enabledSlots.length > 1) {
      this.chartA?.setMultiPilotSlots(enabledSlots, true);
      this.chartB?.setMultiPilotSlots(enabledSlots, true);
    } else {
      const only = enabledSlots[0] ?? null;
      this.chartA?.setPilotSlotOverride(only);
      this.chartB?.setPilotSlotOverride(only);
    }
  }

  private setRulesExpanded(open: boolean): void {
    const collapse = this.slot("bm-rules-collapse");
    const summary = this.slot("bm-rules-summary");
    const body = this.slot("bm-rules-host");
    collapse.classList.toggle("is-open", open);
    summary.setAttribute("aria-expanded", String(open));
    body.hidden = !open;
  }

  private bindInteractions(): void {
    this.listen(this.slot("bm-rules-summary"), "keydown", (e) => {
      if ((e.target as HTMLElement).closest("[data-bm-scope]")) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        const isOpen = this.slot("bm-rules-collapse").classList.contains("is-open");
        this.setRulesExpanded(!isOpen);
      }
    });

    this.listen(this.el, "click", (e) => {
      const summary = (e.target as HTMLElement).closest<HTMLElement>('[data-slot="bm-rules-summary"]');
      if (summary) {
        if ((e.target as HTMLElement).closest("[data-bm-scope]")) return;
        const isOpen = this.slot("bm-rules-collapse").classList.contains("is-open");
        this.setRulesExpanded(!isOpen);
        return;
      }

      const btn = (e.target as HTMLElement).closest<HTMLElement>("[data-bm-action]");
      if (btn) {
        const act = btn.dataset.bmAction;
        if (act === "open-network") {
          window.location.hash = "#/network";
        } else if (act === "reset") {
          this.selectedPairId = null;
          void this.api.resetBenchmark();
        } else if (act === "export-csv") {
          this.exportCsv();
        }
        return;
      }

      const tuneBtn = (e.target as HTMLElement).closest<HTMLElement>("[data-tune-gate]");
      if (tuneBtn) {
        this.setRulesExpanded(true);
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
  }

  private zoomToPair(pair: BenchmarkPassPair): void {
    const anchorUs = pair.primaryTimeUs || pair.referenceTimeUs || 0;
    if (anchorUs <= 0) return;
    this.selectedPairId = pair.pairId;
    this.chartA?.zoomToTimestamp(anchorUs, 3_000_000);
    this.chartB?.zoomToTimestamp(anchorUs, 3_000_000);
    this.lastTableSig = "";
    this.renderChrome();
    this.slot("bm-scope-a").scrollIntoView({ behavior: "smooth", block: "nearest" });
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

    const headerSig = JSON.stringify({
      primOnline: snap.primaryOnline,
      refOnline: snap.referenceOnline,
      primLabel,
      refLabel,
      primMode,
      refMode,
      stats,
      focus: this.rootStore.liveFocus,
      pairsLen: snap.pairs.length,
    });

    if (headerSig !== this.lastHeaderSig) {
      this.lastHeaderSig = headerSig;

      this.slot("bm-kpi-strip").innerHTML = renderStatTiles([
        {
          label: "Matched passes",
          value: String(stats.matchedPasses),
          sub: `Only A: ${stats.onlyAPasses} · Only B: ${stats.onlyBPasses}`,
          subTone: stats.onlyAPasses > 0 || stats.onlyBPasses > 0 ? "bad" : undefined,
        },
        {
          label: "Mean |Lap Δ|",
          value: stats.matchedLaps > 0 ? `${Math.abs(stats.meanLapDeltaMs).toFixed(1)} ms` : "—",
          sub: `Mean |A − B| · ${stats.matchedLaps} ${stats.matchedLaps === 1 ? "lap" : "laps"}`,
        },
        {
          label: "Lap jitter (σ)",
          value: stats.matchedLaps > 0 ? `±${stats.stdLapDeltaMs.toFixed(1)} ms` : "—",
          sub: "1σ across paired laps",
        },
        {
          label: "Max |Lap Δ|",
          value: stats.matchedLaps > 0 ? `${stats.maxAbsLapDeltaMs.toFixed(1)} ms` : "—",
          sub: "Peak lap divergence",
        },
        {
          label: "Mean trigger offset",
          value: stats.matchedPasses > 0 ? fmtSignedMs(stats.meanTriggerDeltaMs) : "—",
          sub: "Gate crest (tA − tB)",
        },
      ]);

      const focusSlot = this.rootStore.liveFocus;
      const focusPilot = focusSlot !== null ? this.workspaceStore.pilot(focusSlot) : undefined;
      const scopeSummary = focusPilot ? focusPilot.callsign : "All pilots";
      const statusSummary =
        snap.primaryOnline && snap.referenceOnline
          ? `${primLabel} vs. ${refLabel} · Both online`
          : !snap.primaryOnline && !snap.referenceOnline
            ? `${primLabel} & ${refLabel} offline`
            : !snap.primaryOnline
              ? `${primLabel} offline · ${refLabel} online`
              : `${primLabel} online · ${refLabel} offline`;

      this.slot("bm-action-strip").innerHTML = `
        <div class="practice-strip-info">
          <span class="practice-strip-meta"><strong>${esc(scopeSummary)}</strong> · ${esc(statusSummary)}</span>
        </div>
        <div class="bm-action-strip-btns">
          <button type="button" class="btn btn-sm" data-bm-action="reset" ${
            snap.pairs.length === 0 ? "disabled" : ""
          }>${icons.reset(14)}<span>Reset stats</span></button>
          <button type="button" class="btn btn-sm" data-bm-action="export-csv" ${
            snap.pairs.length === 0 ? "disabled" : ""
          }>${icons.download(14)}<span>Export CSV</span></button>
        </div>`;

      this.slot("bm-head-a").innerHTML = `
        <div class="bm-chart-title-group">
          <span class="net-benchmark-role-badge is-primary">Timer A · Primary</span>
          <strong class="bm-chart-hw-name">${esc(primLabel)}</strong>
          <span class="net-benchmark-status-pill ${snap.primaryOnline ? "is-online" : "is-offline"}">
            <span class="net-benchmark-status-dot"></span>${snap.primaryOnline ? "Online" : "Offline"}
          </span>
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
          <span class="note" style="font-size:12px;">Independent Y scale &amp; threshold · Locked X timeline</span>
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
    });

    if (tableSig !== this.lastTableSig) {
      this.lastTableSig = tableSig;
      this.slot("bm-table-head").innerHTML = `
        <div class="bm-table-title-row">
          <div>
            <strong>Paired Pass &amp; Lap Comparison</strong>
            <span class="note" style="margin-left:8px;">Click any pass row to pause and zoom both waveforms onto that crossing.</span>
          </div>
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
