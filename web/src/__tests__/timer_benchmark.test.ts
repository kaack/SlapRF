import { computeDisplayRssiSlice } from "../core/rssi_smoothing";
import { adaptColorForTheme } from "../core/theme";
import { enterThresholdAt, gateColor } from "../state/selectors";
import { BENCHMARK_REF_TIMER_ID, DEFAULT_BENCHMARK_SNAPSHOT, DEFAULT_BENCHMARK_STATS, TimerTelemetryFrame } from "../types/models";
import { NetworkView } from "../views/NetworkView";
import { PracticeView } from "../views/PracticeView";
import { PracticeBenchmarkTab } from "../views/live/PracticeBenchmarkTab";
import { PilotRssiChart } from "../widgets/PilotRssiChart";
import { ScopedTrackWorkspace } from "../widgets/ScopedTrackWorkspace";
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

      toggle!.checked = true;
      toggle!.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();

      expect(calls.some((c) => c.method === "updateBenchmarkConfig")).toBe(true);
      expect(store.benchmark.enabled).toBe(true);
      expect(root.querySelector("[data-action='open-benchmark-network']")).toBe(null);

      // Background status/benchmark polls must not clobber the live checkbox DOM node or prevent toggling off.
      const toggleWhileEnabled = root.querySelector<HTMLInputElement>("input[data-action='toggle-timer-benchmark']")!;
      expect(toggleWhileEnabled.checked).toBe(true);
      store.ingestBenchmark({ ...store.benchmark });
      expect(root.querySelector("input[data-action='toggle-timer-benchmark']")).toBe(toggleWhileEnabled);

      toggleWhileEnabled.checked = false;
      toggleWhileEnabled.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
      expect(store.benchmark.enabled).toBe(false);
      expect(
        root.querySelector<HTMLInputElement>("input[data-action='toggle-timer-benchmark']")!.checked
      ).toBe(false);
    } finally {
      card.destroy();
    }
  });

  it("splits NetworkView vertically into independent Primary and Reference sections with hardware-specific detail cards and hides Topology", async () => {
    const store = makeStore({ timingHardwareMode: "slaprf_net" });
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="net"></div>`);
    const view = new NetworkView(root.querySelector("#net")!, store, api);
    try {
      const refHost = root.querySelector<HTMLElement>('[data-slot="benchmark-ref-card-host"]')!;
      const slaprfSec = root.querySelector<HTMLElement>('[data-slot="slaprf-sections"]')!;
      const laprfSec = root.querySelector<HTMLElement>('[data-slot="laprf-sections"]')!;
      const topoSec = slaprfSec.querySelector<HTMLElement>('[data-section-anchor="topology"]')!;
      expect(refHost.style.display).toBe("none");
      expect(laprfSec.style.display).toBe("none");
      expect(topoSec.hidden).toBe(false);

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
        // Top half: Primary connection + Primary SlapRF timer (Topology hidden, Primary LapRF stays hidden).
        const connIntro = root.querySelector<HTMLElement>('[data-slot="connection-intro"]')!;
        expect(connIntro.textContent || "").toContain("Primary connection");
        expect(topoSec.hidden).toBe(true);
        expect(slaprfSec.style.display).toBe("contents");
        expect(laprfSec.style.display).toBe("none");

        // Horizontal divider + Bottom half: Reference connection + Reference LapRF native detail card.
        expect(refHost.style.display).toBe("");
        expect(Boolean(refHost.querySelector("hr.bm-network-divider"))).toBe(true);
        expect(refHost.textContent || "").toContain("Reference connection");
        expect(refHost.textContent || "").toContain("Reference LapRF timer");
        expect(refHost.querySelector(".btn-primary")).toBe(null);
        expect(Boolean(refHost.querySelector('[data-ref-detail-kind="laprf"]'))).toBe(true);
        expect(refHost.textContent || "").toContain("300–3500 scale");

        // Clicking Discover on Reference opens the unified network discovery modal dialog (matching Primary).
        const prevSim = store.simulatorRunning;
        store.applyStatus({
          serverTimestampUs: 1000,
          timingHardwareMode: "slaprf_net",
          gates: store.nodes,
          timers: store.detectedTimers,
          simulatorRunning: false,
          raceArmed: false,
          laprfEmulatorStatus: store.laprfEmulator,
        });
        await settle();
        const refDiscoverBtn = refHost.querySelector<HTMLButtonElement>('button[data-ref-action="discover"]');
        expect(Boolean(refDiscoverBtn)).toBe(true);
        refDiscoverBtn!.click();
        await flushMicrotasks();
        const modalDialog = document.querySelector<HTMLElement>(".confirm-modal-backdrop .sim-usb-dialog");
        expect(Boolean(modalDialog)).toBe(true);
        expect(modalDialog?.textContent || "").toContain("Select a LapRF 8-Way timer");
        expect(refHost.querySelector(".net-benchmark-ref-discovered")).toBe(null);
        modalDialog?.querySelector<HTMLButtonElement>("[data-usb-cancel]")?.click();
        await settle();
        store.applyStatus({
          serverTimestampUs: 1000,
          timingHardwareMode: "slaprf_net",
          gates: store.nodes,
          timers: store.detectedTimers,
          simulatorRunning: prevSim,
          raceArmed: false,
          laprfEmulatorStatus: store.laprfEmulator,
        });
        await settle();

        // Switching Reference mode renders each hardware type's native detail card independently.
        store.ingestBenchmark({
          ...store.benchmark,
          referenceMode: "slaprf_net",
        });
        await settle();
        expect(Boolean(refHost.querySelector('[data-ref-detail-kind="slaprf"]'))).toBe(true);

        store.ingestBenchmark({
          ...store.benchmark,
          referenceMode: "fpvgate",
        });
        await settle();
        expect(Boolean(refHost.querySelector('[data-ref-detail-kind="fpvgate"]'))).toBe(true);
        expect(refHost.textContent || "").toContain("0-255 scale");

        // Practice -> Track hides TrackEditor and CrossingDetectorCard (fixed single-timer DSP)
        // and uses TimingRulesEditor's All timers / Primary / Reference selector showing only common settings under All timers.
        store.ingestBenchmark({
          ...store.benchmark,
          primaryMode: "slaprf_net",
          referenceMode: "laprf",
        });
        await settle();
        const trackRoot = mountHtml(`<div id="bmtrack"></div>`);
        const trackWs = new ScopedTrackWorkspace(trackRoot.querySelector("#bmtrack")!, store, api, {
          contextLabel: "practice",
        });
        try {
          expect(trackRoot.querySelector<HTMLElement>('[data-slot="track"]')!.style.display).toBe("none");
          expect(trackRoot.querySelector<HTMLElement>('[data-slot="detector"]')!.style.display).toBe("none");
          // All timers (SlapRF + LapRF): RF sensitivity is not common, so hidden.
          expect(trackRoot.querySelector('[data-tune-card="rfSensitivityPct"]')).toBe(null);

          // Primary (SlapRF): RF sensitivity is shown.
          const primBtn = trackRoot.querySelector<HTMLButtonElement>('[data-bm-scope="primary"]')!;
          expect(Boolean(primBtn)).toBe(true);
          primBtn.click();
          await settle();
          expect(Boolean(trackRoot.querySelector('[data-tune-card="rfSensitivityPct"]'))).toBe(true);

          // Reference (LapRF): RF sensitivity is hidden.
          const refBtn = trackRoot.querySelector<HTMLButtonElement>('[data-bm-scope="reference"]')!;
          expect(Boolean(refBtn)).toBe(true);
          refBtn.click();
          await settle();
          expect(trackRoot.querySelector('[data-tune-card="rfSensitivityPct"]')).toBe(null);
        } finally {
          trackWs.destroy();
        }
      }
    } finally {
      view.destroy();
    }
  });

  it("exposes Benchmark sub-tab in PracticeView and mounts dual synchronized PilotRssiCharts", async () => {
    const store = makeStore({ timingHardwareMode: "slaprf_net" });
    const { api, calls } = makeMockApiClient(store);

    const pvRoot = mountHtml(`<div id="pv"></div>`);
    const pv = new PracticeView(pvRoot.querySelector("#pv")!, store, api);
    try {
      const bmBtn = pvRoot.querySelector<HTMLElement>('[data-practice-mobile-tab="benchmark"]');
      const sigBtn = pvRoot.querySelector<HTMLElement>('[data-practice-mobile-tab="signals"]');
      expect(Boolean(bmBtn)).toBe(true);
      expect(Boolean(sigBtn)).toBe(true);
      expect(bmBtn!.style.display).toBe("none");
      expect(sigBtn!.style.display).toBe("");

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
          meanLapDeltaMs: 1.0,
          stdLapDeltaMs: 0,
          maxAbsLapDeltaMs: 1.0,
          meanTriggerDeltaMs: 1.5,
        },
        byPilot: {},
      });
      await settle();

      if (window.innerWidth > 960) {
        expect(bmBtn!.style.display).toBe("");
        expect(sigBtn!.style.display).toBe("none");
      }

      window.localStorage.setItem("slaprf.rules.scope", "1");
      const tabRoot = mountHtml(`<div id="bmtab" style="width:1100px;"></div>`);
      const bmTab = new PracticeBenchmarkTab(
        tabRoot.querySelector("#bmtab")!,
        store,
        store.forPracticeWorkspace(),
        api
      );
      try {
        expect(tabRoot.querySelectorAll(".scope-root").length).toBe(2);
        expect(tabRoot.querySelectorAll('[data-act="prev"]').length).toBe(2);
        expect(tabRoot.querySelectorAll('[data-act="next"]').length).toBe(2);
        expect(tabRoot.querySelector(".btn-primary")).toBe(null);
        expect(tabRoot.textContent || "").toContain("Timer A · Primary");
        expect(tabRoot.textContent || "").toContain("Timer B · Reference");
        expect(tabRoot.textContent || "").toContain("14.284 s");
        expect(tabRoot.textContent || "").toContain("-1.0 ms");

        // Rules editor is mounted in the collapsible card below BOTH graphs with All timers / Primary / Reference selector
        // (and per-graph All timers / L1 legend pills are hidden).
        const rulesCollapse = tabRoot.querySelector<HTMLElement>('[data-slot="bm-rules-collapse"]');
        const rulesHost = tabRoot.querySelector<HTMLElement>('[data-slot="bm-rules-host"]');
        expect(Boolean(rulesCollapse)).toBe(true);
        expect(rulesCollapse!.classList.contains("is-open")).toBe(false);
        expect(rulesHost!.hidden).toBe(true);
        expect(Boolean(rulesCollapse!.querySelector('[data-bm-scope="all"]'))).toBe(true);
        expect(Boolean(rulesCollapse!.querySelector('[data-bm-scope="primary"]'))).toBe(true);
        expect(Boolean(rulesCollapse!.querySelector('[data-bm-scope="reference"]'))).toBe(true);
        const scopeA = tabRoot.querySelector<HTMLElement>('[data-slot="bm-scope-a"]')!;
        expect(scopeA.querySelector<HTMLElement>('[data-slot="legend"]')!.style.display).toBe("none");
        expect(scopeA.querySelector<HTMLElement>('[data-slot="tune-drawer"]')!.style.display).toBe("none");

        // Regression: selecting Primary, lowering 5.8 GHz RF sensitivity, and receiving background store updates
        // must expand Timer settings, persist the sensitivity, and still allow switching cleanly to Reference and All timers.
        rulesCollapse!.querySelector<HTMLButtonElement>('[data-bm-scope="primary"]')!.click();
        await settle();
        expect(rulesCollapse!.classList.contains("is-open")).toBe(true);
        expect(rulesHost!.hidden).toBe(false);
        expect(rulesCollapse!.querySelector('[data-bm-scope="primary"]')!.classList.contains("is-focus")).toBe(true);
        const sensSlider = rulesHost!.querySelector<HTMLInputElement>("[data-tune-sensitivity]");
        expect(Boolean(sensSlider)).toBe(true);
        sensSlider!.value = "21";
        sensSlider!.dispatchEvent(new Event("input", { bubbles: true }));
        sensSlider!.dispatchEvent(new Event("change", { bubbles: true }));
        await settle();
        const updCall = calls.find((c) => c.method === "updateRules");
        expect(Boolean(updCall)).toBe(true);
        expect((updCall!.args[0] as { rfSensitivityPct?: number }).rfSensitivityPct).toBe(21);
        store.applyRules({ ...store.rules, rfSensitivityPct: 21 });
        await settle();

        // Trigger background benchmark/status notifications and verify switching to Reference & All timers works without sticking.
        store.ingestBenchmark({ ...store.benchmark });
        await settle();
        rulesCollapse!.querySelector<HTMLButtonElement>('[data-bm-scope="reference"]')!.click();
        await settle();
        expect(rulesCollapse!.querySelector('[data-bm-scope="reference"]')!.classList.contains("is-focus")).toBe(true);
        expect(rulesCollapse!.querySelector('[data-bm-scope="primary"]')!.classList.contains("is-focus")).toBe(false);
        expect(rulesHost!.querySelector("[data-tune-sensitivity]")).toBe(null);

        rulesCollapse!.querySelector<HTMLButtonElement>('[data-bm-scope="all"]')!.click();
        await settle();
        expect(rulesCollapse!.querySelector('[data-bm-scope="all"]')!.classList.contains("is-focus")).toBe(true);
        expect(rulesHost!.querySelector("[data-tune-sensitivity]")).toBe(null);

        rulesCollapse!.querySelector<HTMLButtonElement>('[data-bm-scope="primary"]')!.click();
        await settle();
        expect(rulesCollapse!.querySelector('[data-bm-scope="primary"]')!.classList.contains("is-focus")).toBe(true);
        expect(rulesHost!.querySelector<HTMLInputElement>("[data-tune-sensitivity]")!.value).toBe("21");

        // Dynamic SlapRF RSSI graph smoothing slider defaults to 50% Medium and updates live without mutating server rules.
        const smoothSlider = rulesHost!.querySelector<HTMLInputElement>("[data-tune-smoothing]");
        expect(Boolean(smoothSlider)).toBe(true);
        expect(smoothSlider!.value).toBe("50");
        expect(rulesHost!.querySelector("[data-tune-smooth-readout]")?.textContent).toBe("50% · Medium");
        smoothSlider!.value = "0";
        smoothSlider!.dispatchEvent(new Event("input", { bubbles: true }));
        smoothSlider!.dispatchEvent(new Event("change", { bubbles: true }));
        await settle();
        expect(store.rssiSmoothingPct).toBe(0);
        expect(rulesHost!.querySelector("[data-tune-smooth-readout]")?.textContent).toBe("0% · Raw");

        // Zero-phase display smoothing preserves exact peak timestamp alignment (0 ms phase lag) across 0%, 50%, and 100%.
        const passFrames: TimerTelemetryFrame[] = [];
        for (let i = 0; i <= 40; i++) {
          const dtSec = (i - 20) * 0.01; // 100 Hz pass centered at index 20
          const rawDbm = -82 + 34 * Math.exp(-0.5 * (dtSec / 0.09) * (dtSec / 0.09));
          passFrames.push({
            timerId: 1,
            seqNum: i + 1,
            timestampUs: 1_000_000 + i * 10_000,
            rssi: [rawDbm - 4],
            rawRssi: [rawDbm],
            batteryMv: 4100,
            noiseFloorDbm: -91,
          });
        }
        const argmaxIdx = (arr: Float32Array, n: number): number => {
          let best = 0;
          for (let i = 1; i < n; i++) {
            if (arr[i] > arr[best]) best = i;
          }
          return best;
        };
        const rawSlice = computeDisplayRssiSlice(passFrames, 0, 40, 0, 0);
        const medSlice = computeDisplayRssiSlice(passFrames, 0, 40, 0, 50);
        const maxSlice = computeDisplayRssiSlice(passFrames, 0, 40, 0, 100);
        expect(rawSlice.values[20]).toBeCloseTo(-48, 2);
        expect(argmaxIdx(rawSlice.values, 41)).toBe(20);
        expect(argmaxIdx(medSlice.values, 41)).toBe(20);
        expect(argmaxIdx(maxSlice.values, 41)).toBe(20);

        rulesHost!.querySelector<HTMLButtonElement>('[data-tune-act="reset-smoothing"]')!.click();
        await settle();
        expect(store.rssiSmoothingPct).toBe(50);
        expect(rulesHost!.querySelector("[data-tune-smooth-readout]")?.textContent).toBe("50% · Medium");

        // Regression: per-pilot Reference threshold updates (e.g. Pilot 2 = 1249 while Pilot 1 = 1052) must not snap back to Pilot 1.
        const updatedRefPilots = store.pilots.map((p) =>
          p.slotIndex === 2
            ? { ...p, laprfThreshold: 1249 }
            : p.slotIndex === 1
              ? { ...p, laprfThreshold: 1052 }
              : p
        );
        store.selectPilot(2);
        store.ingestBenchmark({
          ...store.benchmark,
          referencePilots: updatedRefPilots,
        });
        await settle();
        const refView = store.forBenchmarkReference();
        expect(enterThresholdAt(refView, 1, 1).dbm).toBe(1052);
        expect(enterThresholdAt(refView, 1, 2).dbm).toBe(1249);
        expect(refView.laps.length).toBe(1);
        expect(refView.laps[0].lapNumber).toBe(1);

        const lapRow = tabRoot.querySelector<HTMLElement>('tr[data-bm-pair-id="2"]')!;
        expect(Boolean(lapRow)).toBe(true);
        store.selectPilot(null);
        await settle();
        tabRoot.querySelector<HTMLElement>('tr[data-bm-pair-id="2"]')!.click();
        await settle();
        expect(tabRoot.querySelector<HTMLElement>('tr[data-bm-pair-id="2"]')!.classList.contains("is-selected")).toBe(
          true
        );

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

  it("colors RSSI traces by pilot color whenever 1 timer is shown and by timer color only when 2+ timers are overlaid", async () => {
    const store = makeStore({ timingHardwareMode: "slaprf" });
    // Default makeStore has 2+ gates (H1 + T1..); test multi-timer overlay vs 1-timer focus & 1-timer track.
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div class="card" id="color-chart"></div>`);
    const chart = new PilotRssiChart(root.querySelector("#color-chart")!, store, api) as unknown as {
      traceColorOf: (gateId: number, pilotColor?: string) => string;
      setMultiPilotSlots: (slots: number[] | null, isAll?: boolean) => void;
      destroy: () => void;
    };
    try {
      const p2Color = store.pilot(2)!.color;
      const g1Color = gateColor(store, 1);
      const g2Color = gateColor(store, 2);

      // Multi-gate "All timers" (2+ timers overlaid): uses timer color for both All pilots and Single pilot.
      chart.setMultiPilotSlots([1, 2], true);
      expect(chart.traceColorOf(1, p2Color)).toBe(adaptColorForTheme(g1Color));
      expect(chart.traceColorOf(2, p2Color)).toBe(adaptColorForTheme(g2Color));
      chart.setMultiPilotSlots(null, false);
      store.selectPilot(2);
      expect(chart.traceColorOf(1, p2Color)).toBe(adaptColorForTheme(g1Color));
      expect(chart.traceColorOf(2, p2Color)).toBe(adaptColorForTheme(g2Color));

      // Focused single timer on a multi-gate track: uses pilot color for both Single pilot and All pilots.
      root.querySelector<HTMLButtonElement>('button.channel[data-focus="1"]')!.click();
      await settle();
      expect(chart.traceColorOf(1, p2Color)).toBe(adaptColorForTheme(p2Color));
      chart.setMultiPilotSlots([1, 2], true);
      expect(chart.traceColorOf(1, p2Color)).toBe(adaptColorForTheme(p2Color));
    } finally {
      chart.destroy();
    }
  });
});
