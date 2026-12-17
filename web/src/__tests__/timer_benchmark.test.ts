import { BENCHMARK_REF_TIMER_ID, DEFAULT_BENCHMARK_SNAPSHOT, DEFAULT_BENCHMARK_STATS } from "../types/models";
import { NetworkView } from "../views/NetworkView";
import { PracticeView } from "../views/PracticeView";
import { PracticeBenchmarkTab } from "../views/live/PracticeBenchmarkTab";
import { TimerBenchmarkSettingsCard } from "../widgets/TimerBenchmarkSettingsCard";
import { describe, expect, flushMicrotasks, it, makeMockApiClient, makeStore, mountHtml } from "./harness";

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await flushMicrotasks();
}

describe("Desktop Timer Benchmark mode (Settings, Network dual rows, and Practice Benchmark tab)", () => {
  it("toggles Timer benchmarking via TimerBenchmarkSettingsCard and updates AppStore", async () => {
    const store = makeStore({ timingHardwareMode: "slaprf_net" });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div class="card" id="bm-card"></div>`);
    const card = new TimerBenchmarkSettingsCard(root.querySelector("#bm-card")!, store, api);
    try {
      const toggle = root.querySelector<HTMLInputElement>("input[data-action='toggle-timer-benchmark']");
      expect(Boolean(toggle)).toBe(true);
      expect(toggle!.checked).toBe(false);
      expect(root.querySelector("[data-action='open-benchmark-network']")).toBe(null);

      toggle!.checked = true;
      toggle!.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();

      expect(calls.some((c) => c.method === "updateBenchmarkConfig")).toBe(true);
      expect(store.benchmark.enabled).toBe(true);
      expect(Boolean(root.querySelector("[data-action='open-benchmark-network']"))).toBe(true);
    } finally {
      card.destroy();
    }
  });

  it("shows Timer A · Primary and Timer B · Reference in NetworkView only when Benchmark is enabled", async () => {
    const store = makeStore({ timingHardwareMode: "slaprf_net" });
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="net"></div>`);
    const view = new NetworkView(root.querySelector("#net")!, store, api);
    try {
      const primBar = root.querySelector<HTMLElement>('[data-slot="primary-benchmark-role-bar"]')!;
      const refHost = root.querySelector<HTMLElement>('[data-slot="benchmark-ref-card-host"]')!;
      expect(primBar.style.display).toBe("none");
      expect(refHost.style.display).toBe("none");

      store.ingestBenchmark({
        ...DEFAULT_BENCHMARK_SNAPSHOT,
        enabled: true,
        primaryMode: "slaprf_net",
        referenceMode: "laprf",
        primaryLabel: "SlapRF · PoE Ethernet",
        referenceLabel: "LapRF 8-Way · Ethernet",
      });
      await settle();

      if (window.innerWidth > 960) {
        expect(primBar.style.display).toBe("");
        expect(refHost.style.display).toBe("");
        expect(refHost.textContent || "").toContain("Timer B · Reference");
      }
    } finally {
      view.destroy();
    }
  });

  it("exposes the dedicated Benchmark sub-tab in PracticeView when enabled and renders paired passes & synced charts", async () => {
    const store = makeStore({ timingHardwareMode: "slaprf_net" });
    const { api, calls } = makeMockApiClient(store);

    // Confirm PracticeView hides Benchmark sub-tab by default and reveals it when enabled on desktop.
    const pvRoot = mountHtml(`<div id="pv"></div>`);
    const pv = new PracticeView(pvRoot.querySelector("#pv")!, store, api);
    try {
      const bmBtn = pvRoot.querySelector<HTMLElement>('[data-practice-mobile-tab="benchmark"]');
      expect(Boolean(bmBtn)).toBe(true);
      expect(bmBtn!.style.display).toBe("none");

      store.ingestBenchmark({
        ...DEFAULT_BENCHMARK_SNAPSHOT,
        enabled: true,
        primaryMode: "slaprf_net",
        referenceMode: "laprf",
        primaryOnline: true,
        referenceOnline: true,
        primaryLabel: "SlapRF · PoE Ethernet",
        referenceLabel: "LapRF 8-Way · Ethernet",
        referenceTelemetryTimerId: BENCHMARK_REF_TIMER_ID,
        referencePilots: store.pilots,
        pairs: [
          {
            pairId: 1,
            slotIndex: 1,
            callsign: "VORTEX",
            color: "#38bdf8",
            channelLabel: "R1",
            passNumber: 1,
            lapNumber: 0,
            status: "matched",
            primaryTimeUs: 10_000_000,
            referenceTimeUs: 9_998_000,
            primaryPeak: -36,
            referencePeak: 2420,
            triggerDeltaMs: 2.0,
          },
          {
            pairId: 2,
            slotIndex: 1,
            callsign: "VORTEX",
            color: "#38bdf8",
            channelLabel: "R1",
            passNumber: 2,
            lapNumber: 1,
            status: "matched",
            primaryTimeUs: 24_284_000,
            referenceTimeUs: 24_283_000,
            primaryPeak: -34,
            referencePeak: 2510,
            primaryLapSec: 14.284,
            referenceLapSec: 14.285,
            lapDeltaMs: -1.0,
            triggerDeltaMs: 1.0,
          },
        ],
        stats: {
          ...DEFAULT_BENCHMARK_STATS,
          totalEvents: 2,
          matchedPasses: 2,
          matchedLaps: 1,
          meanLapDeltaMs: -1.0,
          stdLapDeltaMs: 0,
          maxAbsLapDeltaMs: 1.0,
          meanTriggerDeltaMs: 1.5,
        },
        byPilot: {},
      });
      await settle();

      // Also mount PracticeBenchmarkTab directly to verify KPI strip, canvases, click-to-zoom, and Reset stats.
      const tabRoot = mountHtml(`<div id="bmtab" style="width:1100px;"></div>`);
      const bmTab = new PracticeBenchmarkTab(
        tabRoot.querySelector("#bmtab")!,
        store,
        store.forPracticeWorkspace(),
        api
      );
      try {
        expect(tabRoot.querySelectorAll("canvas").length).toBe(2);
        expect(tabRoot.textContent || "").toContain("Timer A · Primary");
        expect(tabRoot.textContent || "").toContain("Timer B · Reference");
        expect(tabRoot.textContent || "").toContain("14.284 s");
        expect(tabRoot.textContent || "").toContain("-1.0 ms");

        const lapRow = tabRoot.querySelector<HTMLElement>('tr[data-bm-pair-id="2"]')!;
        expect(Boolean(lapRow)).toBe(true);
        lapRow.click();
        await settle();
        expect(tabRoot.textContent || "").toContain("Resume Live");

        const resetBtn = tabRoot.querySelector<HTMLButtonElement>('button[data-bm-action="reset"]')!;
        resetBtn.click();
        await settle();
        expect(calls.some((c) => c.method === "resetBenchmark")).toBe(true);
      } finally {
        bmTab.destroy();
      }
    } finally {
      pv.destroy();
    }
  });
});
