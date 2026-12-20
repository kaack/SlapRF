import { sharedMultiGPService } from "../services/multigp_service";
import { ensureCanvasSelectGlobalBinding } from "../widgets/CanvasSelect";
import {
  closeActiveLapEditorModal,
  openHeatLapEditorModal,
} from "../widgets/HeatLapEditorModal";
import { computeBestConsecutiveCrossingIds } from "../widgets/HeatPilotLapsModal";
import {
  closeActiveMultiGPModal,
  openMultiGPImportModal,
  openMultiGPSyncModal,
} from "../widgets/MultiGPRaceModals";
import {
  closeActiveRoundModal,
  openRaceSettingsModal,
  openStageSettingsModal,
  openTemplatesModal,
} from "../widgets/RoundModals";
import {
  describe,
  expect,
  flushMicrotasks,
  fn,
  it,
  makeGate,
  makeHeat,
  makeHeatLap,
  makeMockApiClient,
  makePilot,
  makeRaceSetupConfig,
  makeRaceState,
  makeSeat,
  makeStage,
  makeStore,
  spyOn,
} from "./harness";

describe("widgets/RoundModals — Templates, Race Settings & Stage Settings", () => {
  it("switches preview pane in openTemplatesModal, applies preset templates, and triggers Custom callback", () => {
    const race = makeRaceState({ generated: false, heats: [] });
    const onApply = fn<[string, { pilotsPerHeat: number; targetLaps: number; timeLimitSec: number; qualifyingRounds: number }]>();
    const onSelectCustom = fn();

    openTemplatesModal({
      race,
      templates: [
        {
          id: "double_elimination",
          title: "Double Elimination",
          tag: "Classic Bracket",
          desc: "Upper and lower brackets leading to finals.",
        },
        {
          id: "qual_double_elim",
          title: "Qualifying + Double Elim",
          tag: "2-Stage Event",
          desc: "Consecutive-lap seeding into double elimination.",
        },
      ],
      initialParams: {
        pilotsPerHeat: 4,
        targetLaps: 3,
        timeLimitSec: 120,
        qualifyingRounds: 2,
      },
      onApply,
      onSelectCustom,
    });

    const backdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
    expect(backdrop).not.toBeNull();
    expect(backdrop.textContent).toContain("Choose Race Format");

    // Select second preset card -> preview pane updates immediately
    backdrop.querySelector<HTMLButtonElement>("[data-modal-pick-tpl='qual_double_elim']")!.click();
    expect(backdrop.querySelector("[data-tpl-detail-pane]")?.textContent).toContain(
      "2 Stages · Qualifying → Double Elimination"
    );

    // Click Continue -> applies selected preset with sanitized params and closes modal
    backdrop.querySelector<HTMLButtonElement>("[data-tpl-confirm]")!.click();
    expect(onApply.calls).toHaveLength(1);
    expect(onApply.calls[0][0]).toBe("qual_double_elim");
    expect(onApply.calls[0][1].pilotsPerHeat).toBe(4);
    expect(document.querySelector(".slaprf-modal-backdrop")).toBeNull();

    // Re-open and pick "custom" -> calls onSelectCustom instead of onApply
    openTemplatesModal({
      race,
      templates: [
        { id: "double_elimination", title: "Double Elimination", tag: "Bracket", desc: "DE" },
      ],
      initialParams: { pilotsPerHeat: 4, targetLaps: 3, timeLimitSec: 120, qualifyingRounds: 2 },
      onApply,
      onSelectCustom,
    });
    const backdrop2 = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
    backdrop2.querySelector<HTMLButtonElement>("[data-modal-pick-tpl='custom']")!.click();
    backdrop2.querySelector<HTMLButtonElement>("[data-tpl-confirm]")!.click();
    expect(onSelectCustom.calls).toHaveLength(1);
    expect(onApply.calls).toHaveLength(1);
    closeActiveRoundModal();
  });

  it("edits race name, tags, and seat channels (auto-swapping duplicate channels) in openRaceSettingsModal", async () => {
    ensureCanvasSelectGlobalBinding();
    const race = makeRaceState({
      raceId: "race-99",
      tags: ["Outdoor"],
      config: makeRaceSetupConfig({
        eventName: "Spring Opener",
        pilotsPerHeat: 4,
        seatChannels: [1, 3, 5, 8],
        targetLaps: 3,
        timeLimitSec: 120,
      }),
      heats: [
        makeHeat("W1-H1", { state: "confirmed" }),
        makeHeat("W1-H2", { state: "staged" }),
      ],
    });
    const store = makeStore({ raceState: race });
    const { api, calls } = makeMockApiClient(store);
    const onError = fn<[string]>();

    openRaceSettingsModal({
      getRace: () => race,
      getAllTags: () => ["Outdoor", "Finals", "5-inch"],
      api,
      onError,
    });

    const backdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
    expect(backdrop).not.toBeNull();
    // Informational note shows unstarted vs started heat breakdown with neutral (i) icon
    const heatsNote = backdrop.querySelector<HTMLElement>("[data-modal-heats-info]")!;
    expect(heatsNote).not.toBeNull();
    expect(heatsNote.querySelector("svg")).not.toBeNull();
    expect(heatsNote.textContent).toContain("1 unstarted");

    // Type custom tags "Finals, Night" in the tag input (no tag suggestions shown)
    expect(backdrop.querySelector("[data-modal-suggest-tag]")).toBeNull();
    const tagInput = backdrop.querySelector<HTMLInputElement>("[data-tag-box-input]")!;
    tagInput.value = "Finals, Night";

    // Swap Seat 1 channel from R1 -> R3 (already occupied by Seat 2) -> Seat 2 automatically swaps to R1!
    const seat0Trigger = backdrop.querySelector<HTMLButtonElement>("[data-modal-seat-idx='0']")!;
    seat0Trigger.dispatchEvent(
      new CustomEvent("canvas-select-change", {
        bubbles: true,
        detail: { value: "3", label: "R3" },
      })
    );

    // Rename race & adjust default laps
    const nameInput = backdrop.querySelector<HTMLInputElement>("[data-modal-race-name]")!;
    nameInput.value = "Summer Showdown";
    const lapsInput = backdrop.querySelector<HTMLInputElement>("[data-modal-default-laps]")!;
    lapsInput.value = "4";

    backdrop.querySelector<HTMLButtonElement>("[data-modal-save-settings]")!.click();
    await flushMicrotasks();
    await flushMicrotasks();

    expect(onError.calls).toHaveLength(0);
    const renameCall = calls.find(
      (c) => c.method === "eventAction" && (c.args[0] as { action: string }).action === "rename_race"
    );
    expect(renameCall).toBeDefined();
    expect((renameCall!.args[0] as { name: string }).name).toBe("Summer Showdown");

    const tagsCall = calls.find(
      (c) => c.method === "eventAction" && (c.args[0] as { action: string }).action === "set_race_tags"
    );
    expect(tagsCall).toBeDefined();
    expect((tagsCall!.args[0] as { tags: string[] }).tags).toEqual(["Outdoor", "Finals", "Night"]);

    const cfgCall = calls.find((c) => c.method === "configureRace");
    expect(cfgCall).toBeDefined();
    const savedCfg = cfgCall!.args[0] as { seatChannels: number[]; targetLaps: number };
    expect(savedCfg.seatChannels).toEqual([3, 1, 5, 8]); // Seat 1 & Seat 2 cleanly swapped!
    expect(savedCfg.targetLaps).toBe(4);
    expect(document.querySelector(".slaprf-modal-backdrop")).toBeNull();
  });

  it("opens openStageSettingsModal for Qualifying stage and saves stage-level overrides", async () => {
    const race = makeRaceState({
      raceId: "race-stg",
      stages: [
        makeStage(1, {
          id: "stage-1",
          index: 1,
          title: "Qualifying",
          format: "qualifying",
        }),
      ],
    });
    const store = makeStore({ raceState: race });
    const { api, calls } = makeMockApiClient(store);
    const onError = fn<[string]>();

    openStageSettingsModal({
      stageIndex: 1,
      getRace: () => race,
      api,
      onError,
    });

    const backdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
    expect(backdrop).not.toBeNull();
    expect(backdrop.textContent).toContain("Qualifying");

    const saveBtn = backdrop.querySelector<HTMLButtonElement>("button.btn-armed")!;
    expect(saveBtn).not.toBeNull();
    saveBtn.click();
    await flushMicrotasks();

    expect(onError.calls).toHaveLength(0);
    expect(calls.length).toBeGreaterThan(0);
    closeActiveRoundModal();
  });
});

describe("widgets/HeatLapEditorModal — RSSI Trace, Crossing Pins & Marshal Actions", () => {
  it("renders RSSI SVG trace & crossing rows, switches pilots/gates, dispatches marshal actions, and exits addMode on first Escape", async () => {
    const heat = makeHeat("Q1-H1", {
      state: "finished",
      seats: [
        makeSeat(0, 1, {
          callsign: "Maverick",
          enterRssiDbm: -56,
          exitRssiDbm: -66,
          holeshotSec: 1.4,
          lapsCompleted: 2,
          laps: [
            makeHeatLap(101, 1, 12.4, { raceElapsedSec: 13.8 }),
            makeHeatLap(102, 2, 11.9, { raceElapsedSec: 25.7 }),
          ],
          rssiTrace: [
            { t: 0, r: -88 },
            { t: 1400, r: -44 },
            { t: 7000, r: -89 },
            { t: 13800, r: -42 },
            { t: 25700, r: -45 },
          ],
        }),
        makeSeat(1, 2, {
          callsign: "Iceman",
          enterRssiDbm: 950, // LapRF puck peak height (>100 -> LapRF Y-axis mode!)
          lapsCompleted: 1,
          laps: [makeHeatLap(201, 1, 13.1, { raceElapsedSec: 14.5 })],
          rssiTrace: [
            { t: 0, r: 420 },
            { t: 14500, r: 1650 },
          ],
        }),
      ],
    });
    const race = makeRaceState({
      raceId: "race-lap-ed",
      lifecycle: "active",
      activeHeatId: "Q1-H1",
      heats: [heat],
    });
    const store = makeStore({
      pilots: [makePilot(1, { callsign: "Maverick" }), makePilot(2, { callsign: "Iceman" })],
      gates: [makeGate(1, { name: "Start/Finish" }), makeGate(2, { name: "Split 1" })],
      raceState: race,
      eventState: { initialized: true, activeRaceId: "race-lap-ed", races: [race] },
    });
    const { api, calls } = makeMockApiClient(store);

    openHeatLapEditorModal(store, api, "Q1-H1", 1, "race-lap-ed");

    const backdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
    expect(backdrop).not.toBeNull();
    expect(backdrop.querySelector("[data-lap-ed-svg]")).not.toBeNull();
    expect(backdrop.textContent).toContain("Maverick");

    // Append Lap button is removed in favor of unified Add Crossing
    expect(backdrop.querySelector("[data-lap-ed-add-end]")).toBeNull();
    // Classic DSP mode renders Enter/Exit threshold handle and metric readout
    expect(backdrop.querySelector("[data-thresh-handle]")).not.toBeNull();
    expect(backdrop.querySelector(".is-thresh-metric")).not.toBeNull();

    // Toggle lap validity on crossing 102 and add a Start/Finish crossing via Add Crossing -> appends a lap
    const toggleBtn = backdrop.querySelector<HTMLButtonElement>("[data-lap-ed-toggle='102']")!;
    expect(toggleBtn).not.toBeNull();
    toggleBtn.click();
    backdrop.querySelector<HTMLButtonElement>("[data-lap-ed-add-mode]")!.click();
    const sfSvg = backdrop.querySelector<SVGSVGElement>("[data-lap-ed-svg]")!;
    const sfRect = sfSvg.getBoundingClientRect();
    sfSvg.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        pointerType: "mouse",
        clientX: sfRect.left + sfRect.width * 0.85,
        clientY: sfRect.top + sfRect.height * 0.5,
      })
    );

    // Switch to Split 1 (Gate 2) -> Add Crossing adds a split crossing (P1) WITHOUT changing Start/Finish lap count!
    const lapsBeforeSplit = backdrop.querySelector(".lap-ed-metrics-strip")?.textContent ?? "";
    backdrop.querySelector<HTMLButtonElement>("[data-lap-ed-gate='2']")!.click();
    backdrop.querySelector<HTMLButtonElement>("[data-lap-ed-add-mode]")!.click();
    const splitSvg = backdrop.querySelector<SVGSVGElement>("[data-lap-ed-svg]")!;
    const splitRect = splitSvg.getBoundingClientRect();
    splitSvg.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        pointerType: "mouse",
        clientX: splitRect.left + splitRect.width * 0.5,
        clientY: splitRect.top + splitRect.height * 0.5,
      })
    );
    expect(backdrop.textContent).toContain("P1");
    expect(backdrop.querySelector(".lap-ed-metrics-strip")?.textContent ?? "").toBe(lapsBeforeSplit);

    backdrop.querySelector<HTMLButtonElement>("[data-lap-ed-save]")!.click();
    await flushMicrotasks();
    await flushMicrotasks();
    expect(
      calls.some(
        (c) =>
          c.method === "raceMarshal" &&
          (c.args[0] as { action: string; crossingId: number }).action === "toggle_crossing" &&
          (c.args[0] as { crossingId: number }).crossingId === 102
      )
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.method === "raceMarshal" &&
          (c.args[0] as { action: string; gateId?: number }).action === "add_crossing" &&
          !(c.args[0] as { gateId?: number }).gateId
      )
    ).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.method === "raceMarshal" &&
          (c.args[0] as { action: string; gateId?: number }).action === "add_crossing" &&
          (c.args[0] as { gateId?: number }).gateId === 2
      )
    ).toBe(true);

    // Switching Crossing Detector to AI keeps Enter/Exit threshold draggables & metric cell active in HeatLapEditorModal!
    store.ingestMLStatus({
      ...store.mlStatus,
      config: { ...store.mlStatus.config, detectorMode: "ai", activeModelId: "ai-base-v0" },
    });
    expect(backdrop.querySelector("[data-thresh-handle]")).not.toBeNull();
    expect(backdrop.querySelector(".is-thresh-metric")).not.toBeNull();

    // Open Pilot 2 (Iceman, LapRF >100 trace) -> renders cleanly without errors
    openHeatLapEditorModal(store, api, "Q1-H1", 2, "race-lap-ed");
    const backdrop2 = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
    expect(backdrop2.querySelector("[data-lap-ed-svg]")).not.toBeNull();

    // Enter Add Crossing mode -> first Escape exits addMode without closing modal; second Escape closes modal!
    backdrop2.querySelector<HTMLButtonElement>("[data-lap-ed-add-mode]")!.click();
    expect(backdrop2.textContent).toContain("Click Graph to Drop");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".slaprf-modal-backdrop")).not.toBeNull();
    expect(backdrop2.textContent).toContain("Add Crossing");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".slaprf-modal-backdrop")).toBeNull();
    closeActiveLapEditorModal();
  });
});

describe("widgets/MultiGPRaceModals — Download & Results Sync Flows", () => {
  it("loads MultiGP races, hides Simulated MultiGP badge, offers Schedule & Pilots / Custom Brackets, and downloads via api.multiGPImportRace", async () => {
    const store = makeStore({
      simulatorRunning: true,
      simMultiGP: {
        chapterName: "Bay Area FPV",
        apiKey: "SIM-KEY-77",
        races: [],
      },
    });
    const { api, calls } = makeMockApiClient(store);
    const createdRace = makeRaceState({
      raceId: "race-imported",
      config: makeRaceSetupConfig({ eventName: "ZippyQ Qualifier" }),
    });

    spyOn(sharedMultiGPService, "verifyChapterKey").mockImplementation(async () => "Bay Area FPV");
    spyOn(sharedMultiGPService, "listRaces").mockImplementation(async () => [
      {
        id: "501",
        name: "ZippyQ Qualifier",
        chapterName: "Bay Area FPV",
        startDate: "2026-11-14",
        status: "Active",
        pilotCount: 8,
        roundCount: 1,
      },
    ]);
    spyOn(sharedMultiGPService, "viewRace").mockImplementation(async () => ({
      id: "501",
      name: "ZippyQ Qualifier",
      chapterName: "Bay Area FPV",
      disableSlotAutoPopulation: 1, // ZippyQ!
      scoringFormat: 0,
      raceType: 0,
      entries: [{ pilotId: "11", userName: "Maverick", firstName: "Pete", lastName: "M" }],
      rounds: [],
    }));
    spyOn(api, "multiGPImportRace").mockImplementation(async (...args: unknown[]) => {
      calls.push({ method: "multiGPImportRace", args });
      return createdRace;
    });

    const onImported = fn<[typeof createdRace]>();
    openMultiGPImportModal(store, api, onImported);

    await flushMicrotasks();
    await flushMicrotasks();
    await flushMicrotasks();

    const backdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
    expect(backdrop).not.toBeNull();
    expect(backdrop.querySelector("h3")?.textContent).toBe("Download from MultiGP");
    expect(backdrop.textContent).not.toContain("Simulated MultiGP");
    expect(backdrop.textContent).not.toContain("SlapRF Bracket");
    expect(backdrop.textContent).toContain("Custom Brackets");

    const importBtn = backdrop.querySelector<HTMLButtonElement>("[data-mgp-do-import]")!;
    expect(importBtn.disabled).toBe(false);
    importBtn.click();
    await flushMicrotasks();

    const importCall = calls.find((c) => c.method === "multiGPImportRace");
    expect(importCall).toBeDefined();
    expect(importCall!.args[1]).toBe("schedule");
    expect(onImported.calls).toHaveLength(1);
    expect(document.querySelector(".slaprf-modal-backdrop")).toBeNull();
  });

  it("opens openMultiGPSyncModal for a linked race, builds sync plan via api.multiGPBuildSyncPlan, and closes on Escape", async () => {
    const linkedRace = makeRaceState({
      raceId: "race-mgp-sync",
      mgpLink: {
        raceId: 501,
        raceName: "Bay Area Championship",
        chapterName: "Bay Area FPV",
        scoringFormat: 0,
        importMode: "schedule",
      },
    });
    const store = makeStore({ simulatorRunning: true, raceState: linkedRace });
    const { api, calls } = makeMockApiClient(store);

    openMultiGPSyncModal(store, api, linkedRace);
    await flushMicrotasks();

    const backdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
    expect(backdrop).not.toBeNull();
    expect(backdrop.querySelector("h3")?.textContent).toBe("Completed Heats");
    expect(backdrop.querySelector(".mgp-modal-meta-left")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Bay Area Championship - MultiGP #501"
    );
    expect(backdrop.textContent).not.toContain("Simulated MultiGP");
    expect(backdrop.textContent).not.toContain("race/assignSlot");
    expect(calls.some((c) => c.method === "multiGPBuildSyncPlan")).toBe(true);

    // Toggle to JSON view and verify read-only prettified JSON textarea
    const jsonBtn = backdrop.querySelector<HTMLButtonElement>('[data-mgp-view-mode="json"]')!;
    expect(jsonBtn).not.toBeNull();
    jsonBtn.click();
    const jsonViewer = backdrop.querySelector<HTMLTextAreaElement>("[data-mgp-json-viewer]")!;
    expect(jsonViewer).not.toBeNull();
    expect(jsonViewer.readOnly).toBe(true);
    expect(jsonViewer.value).toContain('"endpoint": "race/assignslot"');
    expect(jsonViewer.value).toContain('"method": "PUT"');

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".slaprf-modal-backdrop")).toBeNull();
    closeActiveMultiGPModal();
  });

  it("normalizes live PHP MultiGP string/boolean fields, calls race/list with chapterId, paginates getAdditionalRounds via startFromRound, and uses PUT assignslot", async () => {
    const store = makeStore({ simulatorRunning: true });
    const { api } = makeMockApiClient(store);
    const reqs: Array<{ subPath: string; body: unknown; method?: string }> = [];

    spyOn(api, "simMultiGPWebService").mockImplementation(
      async (subPath: string, body: unknown, method = "POST") => {
        reqs.push({ subPath, body, method });
        if (subPath === "chapter/findChapterFromApiKey") {
          return { status: true, chapterId: "543", chapterName: "Bay Area Racing" };
        }
        if (subPath.startsWith("race/list?")) {
          return {
            status: true,
            data: [
              {
                id: "32953",
                name: "Sept Whoop Whoop",
                scoringFormat: "2",
                disableSlotAutoPopulation: "1",
                scoringDisabled: false,
                raceEntryCount: 12,
                cycleCount: "42",
              },
            ],
          };
        }
        if (subPath === "race/view?id=32953") {
          return {
            status: true,
            data: {
              id: "32953",
              name: "Sept Whoop Whoop",
              chapterId: "543",
              chapterName: "Bay Area Racing",
              scoringFormat: "2",
              scoringDisabled: "1",
              disableSlotAutoPopulation: "1",
              entries: null,
              schedule: {
                rounds: [
                  {
                    name: "Round 0",
                    roundType: 1,
                    heats: [{ name: "Race 0", entries: [{ slot: 1, frequency: 5658, band: "R", channel: "1" }] }],
                  },
                ],
              },
            },
          };
        }
        if (subPath === "race/getAdditionalRounds?id=32953&startFromRound=1") {
          return {
            status: true,
            data: {
              rounds: [
                {
                  name: "Round 1",
                  currentRound: 1,
                  heats: [{ name: "Race 1", entries: [{ slot: 1, pilotId: "18749", userName: "Din" }] }],
                },
              ],
            },
          };
        }
        if (subPath === "race/getAdditionalRounds?id=32953&startFromRound=2") {
          return { status: true, data: { rounds: [] } };
        }
        return { status: true };
      }
    );
    spyOn(api, "multiGPAppendZippyQ").mockImplementation(async (_rid, rounds) => ({
      addedHeats: rounds.length,
    }));
    spyOn(api, "multiGPMarkSynced").mockImplementation(async () => undefined);

    const chap = await sharedMultiGPService.verifyChapterKey(store, api, "TEST-KEY");
    expect(chap.chapterId).toBe(543);

    const races = await sharedMultiGPService.listRaces(store, api);
    expect(races).toHaveLength(1);
    expect(races[0].scoringFormat).toBe(2);
    expect(races[0].disableSlotAutoPopulation).toBe(1);
    expect(races[0].pilotCount).toBe(12);
    expect(races[0].cycleCount).toBe(42);
    expect(reqs.some((r) => r.subPath === "race/list?currentPage=0&pageSize=50")).toBe(true);

    const vw = await sharedMultiGPService.viewRace(store, api, "32953");
    expect(vw.id).toBe(32953);
    expect(vw.scoringDisabled).toBe(1);
    expect(vw.disableSlotAutoPopulation).toBe(1);

    const pulled = await sharedMultiGPService.pullZippyQRounds(store, api, "race-local", 32953, 1);
    expect(pulled.addedHeats).toBe(1);
    expect(reqs.some((r) => r.subPath === "race/getAdditionalRounds?id=32953&startFromRound=1")).toBe(true);
    expect(reqs.some((r) => r.subPath === "race/getAdditionalRounds?id=32953&startFromRound=2")).toBe(true);

    await sharedMultiGPService.pushSyncPlan(store, api, {
      raceId: "race-local",
      mgpRaceId: 32953,
      mgpRaceName: "Sept Whoop Whoop",
      importMode: "zippyq",
      operations: [
        {
          heatId: "ZQ-1",
          heatTitle: "ZippyQ Round 1",
          cycle: 1,
          heat: 1,
          slot: 1,
          callsign: "Din",
          data: {
            pilotId: 18749,
            score: 0,
            totalLaps: 3,
            totalTime: 49.638,
            fastestLapTime: 13.864,
            fastest2ConsecutiveLapsTime: 30.08,
            fastest3ConsecutiveLapsTime: 49.638,
          },
        },
      ],
    });
    expect(
      reqs.some(
        (r) =>
          r.method === "PUT" &&
          r.subPath === "race/assignslot/id/32953/cycle/1/heat/1/slot/1"
      )
    ).toBe(true);
  });

  it("computeBestConsecutiveCrossingIds breaks streaks on scratched laps while skipping ignored false-trigger crossings", () => {
    const withScratchedLap = [
      makeHeatLap(1, 0, 1.0),
      makeHeatLap(2, 1, 12.0),
      makeHeatLap(3, 2, 11.0, { invalidated: true }),
      makeHeatLap(4, 3, 12.0),
      makeHeatLap(5, 4, 12.0),
    ];
    expect(computeBestConsecutiveCrossingIds(withScratchedLap, 3).sumSec).toBeNull();
    const c2 = computeBestConsecutiveCrossingIds(withScratchedLap, 2);
    expect(c2.sumSec).toBe(24.0);
    expect(c2.crossingIds.has(4)).toBe(true);
    expect(c2.crossingIds.has(5)).toBe(true);

    const withIgnoredSpike = [
      makeHeatLap(1, 0, 1.0),
      makeHeatLap(2, 1, 12.0),
      makeHeatLap(3, -1, 4.0, { invalidated: true }),
      makeHeatLap(4, 2, 14.0),
      makeHeatLap(5, 3, 12.0),
    ];
    const c3 = computeBestConsecutiveCrossingIds(withIgnoredSpike, 3);
    expect(c3.sumSec).toBe(38.0);
  });
});
