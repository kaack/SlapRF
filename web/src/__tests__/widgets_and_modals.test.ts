import { icons } from "../core/icons";
import {
  bindBracketDragAndDrop,
  clampZoom,
  createDefaultBracketEditorUiState,
  formatShortSec,
  formatStageLabel,
  formatWirePillLabel,
  getPresentStageIndices,
  heatStateBadge,
  isChaseHeatId,
  isHandoffInRoundId,
  isHandoffOutRoundId,
  isHandoffPortalRound,
  isHeatCompletedOrRunning,
  isHeatUnstarted,
  isPilotsInRoundId,
  isRaceOngoing,
  isRootStage,
  ordinal,
  raceLifecycleBadge,
  renderBracketMarkup,
  roundNeedsDeleteConfirmation,
  STAGE1_HANDOFF_OUT_ID,
  STAGE1_PILOTS_IN_ID,
  STAGE2_HANDOFF_IN_ID,
  stageHandoffInId,
  stageHandoffOutId,
  stagePilotsInId,
} from "../widgets/BracketDiagram";
import {
  CanvasSelectChangeDetail,
  closeCanvasSelectPopover,
  ensureCanvasSelectGlobalBinding,
  renderCanvasSelect,
} from "../widgets/CanvasSelect";
import { openConfirmModal } from "../widgets/ConfirmModal";
import { openConfirmPreemptModal } from "../widgets/ConfirmPreemptModal";
import { DataSourceCard } from "../widgets/DataSourceCard";
import {
  formatStageConnectionLabel,
  renderFormatMarkup,
  suggestNewStageSpawnPosition,
} from "../widgets/FormatDiagram";
import {
  createDefaultDesktopRaceTableState,
  handleDesktopRaceTableClick,
  renderDesktopRaceTableEditorHtml,
} from "../widgets/DesktopRaceTableEditor";
import { openHeatLapEditorModal } from "../widgets/HeatLapEditorModal";
import {
  createDefaultMobileRaceEditorState,
  getRoundAddHeatRestriction,
  handleMobileRaceEditorClick,
  renderMobileRaceEditorHtml,
} from "../widgets/MobileRaceEditor";
import {
  closeActivePracticeLapEditorModal,
  openPracticeLapEditorModal,
} from "../widgets/PracticeLapEditorModal";
import { PilotRssiChart } from "../widgets/PilotRssiChart";
import {
  mountTagPillEditor,
  normalizeTagToken,
  parseTagTokens,
  renderTagPillBoxHtml,
} from "../widgets/TagPillEditor";
import { TimingRulesEditor } from "../widgets/TimingRulesEditor";
import {
  cleanConnectionInvalidReason,
  notifyNewlyInvalidConnections,
  notifyNewlyInvalidStageConnections,
  showToast,
} from "../widgets/Toast";
import {
  dismissWireDropMenu,
  flashSpawnedCanvasNode,
  openWireDropMenu,
} from "../widgets/WireDropMenu";
import {
  describe,
  expect,
  flushMicrotasks,
  fn,
  it,
  makeCrossing,
  makeEventPilot,
  makeFiltered,
  makeFullState,
  makeGate,
  makeHeat,
  makeLap,
  makeMockApiClient,
  makePilot,
  makePracticeSession,
  makeRaceState,
  makeRound,
  makeSeat,
  makeStage,
  makeStore,
  mountHtml,
} from "./harness";

describe("widgets/ConfirmModal & ConfirmPreemptModal", () => {
  it("renders neutral modal chrome (alertTriangle header + check confirm, never trash) and optional warningHtml", async () => {
    let resolveConfirm!: () => void;
    const onConfirm = fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        })
    );

    openConfirmModal({
      title: "Delete Stage 2",
      messageHtml: "Remove <strong>Stage 2</strong> and its heats?",
      warningHtml: "All unconfirmed heats in Stage 2 will be discarded.",
      confirmLabel: "Delete Stage",
      danger: true,
      onConfirm,
    });

    const backdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop");
    expect(backdrop).not.toBeNull();
    expect(backdrop!.getAttribute("aria-label")).toBe("Delete Stage 2");

    // Header icon uses alertTriangle (not trash), and confirm button uses check icon
    const headIconHtml = backdrop!.querySelector(".slaprf-modal-icon")?.innerHTML ?? "";
    expect(headIconHtml).toContain("m21.73 18-8-14");
    expect(headIconHtml).not.toContain("M3 6h18"); // trash top bar path

    const warnPane = backdrop!.querySelector<HTMLElement>(".slaprf-modal-warn");
    expect(warnPane).not.toBeNull();
    expect(warnPane!.textContent).toContain("All unconfirmed heats in Stage 2");

    const confirmBtn = backdrop!.querySelector<HTMLButtonElement>("[data-modal-confirm]");
    expect(confirmBtn).not.toBeNull();
    expect(confirmBtn!.innerHTML).toContain("M20 6 9 17l-5-5"); // check icon path

    // Clicking confirm disables button until async callback resolves, preventing double-submit
    confirmBtn!.click();
    confirmBtn!.click();
    expect(onConfirm.calls).toHaveLength(1);
    expect(confirmBtn!.disabled).toBe(true);
    expect(document.querySelector(".slaprf-modal-backdrop")).not.toBeNull();

    resolveConfirm();
    await flushMicrotasks();
    expect(document.querySelector(".slaprf-modal-backdrop")).toBeNull();
  });

  it("cancels ConfirmModal on Escape key or backdrop click without invoking onConfirm", () => {
    const onConfirm = fn();
    openConfirmModal({
      title: "Scrap Race",
      messageHtml: "Scrap this race?",
      onConfirm,
    });
    expect(document.querySelector(".slaprf-modal-backdrop")).not.toBeNull();

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".slaprf-modal-backdrop")).toBeNull();
    expect(onConfirm.calls).toHaveLength(0);

    // Re-open and click backdrop directly
    openConfirmModal({
      title: "Scrap Race 2",
      messageHtml: "Scrap again?",
      onConfirm,
    });
    const backdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
    backdrop.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(document.querySelector(".slaprf-modal-backdrop")).toBeNull();
    expect(onConfirm.calls).toHaveLength(0);
  });

  it("supports Enter to confirm and Escape / Cancel to dismiss ConfirmPreemptModal", () => {
    const onConfirm = fn();
    openConfirmPreemptModal({
      title: "Pause Ongoing Race?",
      bodyHtml: "Starting this practice session will pause <strong>Friday Night Brawl</strong>.",
      okLabel: "Pause & Start Practice",
      onConfirm,
    });

    const backdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop");
    expect(backdrop).not.toBeNull();
    expect(backdrop!.textContent).toContain("Pause & Start Practice");

    // Escape closes without confirming
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(document.querySelector(".slaprf-modal-backdrop")).toBeNull();
    expect(onConfirm.calls).toHaveLength(0);

    // Re-open and press Enter -> confirms & closes
    openConfirmPreemptModal({
      title: "Pause Ongoing Race?",
      bodyHtml: "Starting this practice session will pause race.",
      onConfirm,
    });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onConfirm.calls).toHaveLength(1);
    expect(document.querySelector(".slaprf-modal-backdrop")).toBeNull();
  });
});

describe("widgets/TagPillEditor", () => {
  it("normalizes leading '#', collapses whitespace, caps length at 32 chars, and deduplicates case-insensitively", () => {
    expect(normalizeTagToken("  ###Season   Finale  ")).toBe("Season Finale");
    expect(normalizeTagToken("a".repeat(50))).toHaveLength(32);
    expect(parseTagTokens(" #Outdoor , outdoor, 5-inch ,  #Whoop , 5-INCH ")).toEqual([
      "Outdoor",
      "5-inch",
      "Whoop",
    ]);
  });

  it("handles comma/Enter creation, two-step Backspace deletion, × removal, and Escape cancel", () => {
    const onChange = fn<[string[]]>();
    const onCommit = fn<[string[]]>();
    const onCancel = fn();

    const root = mountHtml(
      renderTagPillBoxHtml({
        boxId: "race-tags",
        tags: ["Season 4"],
        placeholder: "Add tags…",
      })
    );
    const boxEl = root.querySelector<HTMLElement>("[data-tag-box='race-tags']")!;
    const handle = mountTagPillEditor(boxEl, {
      initialTags: ["Season 4"],
      onChange,
      onCommit,
      onCancel,
    });

    const input = boxEl.querySelector<HTMLInputElement>("[data-tag-box-input]")!;
    expect(handle.getTags()).toEqual(["Season 4"]);

    // Type a tag followed by comma -> creates pill immediately
    input.value = "#Finals,";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(handle.getTags()).toEqual(["Season 4", "Finals"]);
    expect(input.value).toBe("");

    // ArrowLeft selects last pill (.is-selected), then Backspace deletes it
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    expect(handle.getTags()).toEqual(["Season 4", "Finals"]);
    expect(boxEl.querySelector("[data-tag-pill-idx='1']")?.classList.contains("is-selected")).toBe(true);

    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }));
    expect(handle.getTags()).toEqual(["Season 4"]);

    // Direct Backspace on empty input pops last pill immediately
    expect(handle.addTag("Temp")).toBe(true);
    expect(handle.getTags()).toEqual(["Season 4", "Temp"]);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }));
    expect(handle.getTags()).toEqual(["Season 4"]);

    // Add via programmatic handle + remove first pill via × button
    expect(handle.addTag("Night Race")).toBe(true);
    expect(handle.addTag("night race")).toBe(false); // case-insensitive dup rejected
    boxEl.querySelector<HTMLButtonElement>("[data-tag-pill-remove='0']")!.click();
    expect(handle.getTags()).toEqual(["Night Race"]);

    // Pending text flushed & committed on Enter when input is empty or non-empty
    input.value = "Championship";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(handle.getTags()).toEqual(["Night Race", "Championship"]);
    expect(input.value).toBe("");

    // Pressing Enter again on empty input commits the tag list
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(onCommit.calls).toHaveLength(1);
    expect(onCommit.calls[0][0]).toEqual(["Night Race", "Championship"]);
  });
});

describe("widgets/CanvasSelect & WireDropMenu", () => {
  it("opens CanvasSelect popover with search filter (>10 options) and emits canvas-select-change", () => {
    ensureCanvasSelectGlobalBinding();
    const options = Array.from({ length: 12 }, (_, idx) => ({
      value: `opt-${idx + 1}`,
      label: `Channel Option ${idx + 1}`,
      group: idx < 6 ? "RaceBand" : "IMD6",
    }));

    const root = mountHtml(
      renderCanvasSelect({
        value: "opt-2",
        label: "R2",
        options,
        mono: true,
      })
    );

    const trigger = root.querySelector<HTMLButtonElement>("[data-cselect-trigger]")!;
    let selectedVal = "";
    root.addEventListener("canvas-select-change", (e) => {
      selectedVal = (e as CustomEvent<CanvasSelectChangeDetail>).detail.value;
    });

    trigger.click();
    const pop = document.querySelector<HTMLElement>("[data-cselect-popover]");
    expect(pop).not.toBeNull();

    // Search box is rendered when >10 options
    const searchInput = pop!.querySelector<HTMLInputElement>("[data-cselect-search]")!;
    expect(searchInput).not.toBeNull();
    searchInput.value = "Option 11";
    searchInput.dispatchEvent(new Event("input", { bubbles: true }));

    const visibleItems = pop!.querySelectorAll<HTMLButtonElement>("[data-cselect-option]");
    expect(visibleItems).toHaveLength(1);
    expect(visibleItems[0].dataset.cselectOption).toBe("opt-11");

    visibleItems[0].click();
    expect(selectedVal).toBe("opt-11");
    expect(document.querySelector("[data-cselect-popover]")).toBeNull();
    closeCanvasSelectPopover();
  });

  it("attaches contextual SVG tether in WireDropMenu, invokes onSelect, and cleans up on Escape", () => {
    const root = mountHtml(`
      <div data-rc-viewport style="position:relative;width:800px;height:500px">
        <svg class="bkt-wires"></svg>
        <button type="button" id="out-port"></button>
      </div>
    `);
    const viewport = root.querySelector<HTMLElement>("[data-rc-viewport]")!;
    const svg = root.querySelector<SVGSVGElement>("svg.bkt-wires")!;
    const outPort = root.querySelector<HTMLElement>("#out-port")!;
    const onSelect = fn<[string]>();

    openWireDropMenu({
      viewport,
      svg,
      outPort,
      clientX: 300,
      clientY: 220,
      tetherPathD: "M 100 100 C 180 100, 220 220, 300 220",
      options: [
        { id: "winners_round", label: "Upper Round", iconHtml: icons.plus(14) },
        { id: "finals", label: "Grand Finals", iconHtml: icons.trophy(14), disabled: true },
      ],
      onSelect,
    });

    expect(outPort.classList.contains("is-active")).toBe(true);
    expect(svg.querySelector("path.is-context-tether")).not.toBeNull();
    const menu = viewport.querySelector<HTMLElement>("[data-wire-drop-menu]");
    expect(menu).not.toBeNull();

    // Clicking disabled option does nothing
    menu!.querySelector<HTMLButtonElement>("[data-wire-drop-opt='finals']")!.click();
    expect(onSelect.calls).toHaveLength(0);
    expect(viewport.querySelector("[data-wire-drop-menu]")).not.toBeNull();

    // Clicking enabled option selects and removes tether + active class
    menu!.querySelector<HTMLButtonElement>("[data-wire-drop-opt='winners_round']")!.click();
    expect(onSelect.calls).toEqual([["winners_round"]]);
    expect(viewport.querySelector("[data-wire-drop-menu]")).toBeNull();
    expect(svg.querySelector("path.is-context-tether")).toBeNull();
    expect(outPort.classList.contains("is-active")).toBe(false);

    // Flash helper adds .rc-just-added
    flashSpawnedCanvasNode(outPort);
    expect(outPort.classList.contains("rc-just-added")).toBe(true);
    dismissWireDropMenu();
  });
});

describe("widgets/Toast & TimingRulesEditor", () => {
  it("strips WASM/HTTP transport error prefixes, deduplicates identical toasts, and notifies newly invalid wires", () => {
    expect(
      cleanConnectionInvalidReason(
        "Error: WASM POST /v1/race/sessions/current/bracket:edit failed (400): Started round: cycle detected in stage graph"
      )
    ).toBe("Cycle detected in stage graph");
    expect(cleanConnectionInvalidReason("HTTP 422: duplicate connection")).toBe(
      "Duplicate connection"
    );

    showToast("WASM POST /v1/test failed (400): seats full", "error", { title: "Invalid Link" });
    showToast("WASM POST /v1/test failed (400): seats full", "error", { title: "Invalid Link" });

    const toasts = document.querySelectorAll<HTMLElement>(".slaprf-toast");
    expect(toasts).toHaveLength(1);
    expect(toasts[0].classList.contains("is-pulsing")).toBe(true);
    expect(toasts[0].querySelector(".slaprf-toast-msg")?.textContent).toBe("Seats full");

    // Newly invalid round & stage connections surface toasts only when newly broken or reason changes
    const prevRoundConns = [
      { id: "c1", stageIndex: 1, fromRoundId: "r1", toRoundId: "r2", mode: "top" as const, count: 2, invalid: true, invalidReason: "old reason" },
    ];
    const nextRace = makeRaceState({
      connections: [
        { id: "c1", stageIndex: 1, fromRoundId: "r1", toRoundId: "r2", mode: "top", count: 2, invalid: true, invalidReason: "old reason" },
        { id: "c2", stageIndex: 1, fromRoundId: "r2", toRoundId: "r3", mode: "top", count: 2, invalid: true, invalidReason: "target seats exceeded" },
      ],
      stageConnections: [
        { id: "sc1", fromStageId: "stage-1", toStageId: "stage-2", fromStageIndex: 1, toStageIndex: 2, mode: "top", count: 4, invalid: true, invalidReason: "stage capacity exceeded" },
      ],
    });

    notifyNewlyInvalidConnections(prevRoundConns, nextRace);
    notifyNewlyInvalidStageConnections([], nextRace);
    const messages = Array.from(document.querySelectorAll(".slaprf-toast-msg")).map(
      (el) => el.textContent
    );
    expect(messages).toContain("Target seats exceeded");
    expect(messages).toContain("Stage capacity exceeded");
  });

  it("renders a top-right dismiss button on mobile and desktop table connection warnings and re-shows when a new warning occurs", () => {
    const store = makeStore();
    const { api } = makeMockApiClient(store);
    const warningMsg =
      "Finals is a single-group championship matchup (4 seats max), so adding 6 pilots from Semifinals would exceed 4 finalists.";
    let curRace = makeRaceState({
      raceId: "race-warn-1",
      rounds: [
        {
          id: "semi",
          stageIndex: 1,
          title: "Semifinals",
          bracketLane: "winners",
          stageFormat: "single_elimination",
          round: 1,
          column: 1,
          targetHeats: 3,
          targetLaps: 3,
          timeLimitSec: 120,
        },
        {
          id: "fin",
          stageIndex: 1,
          title: "Finals",
          bracketLane: "finals",
          stageFormat: "single_elimination",
          round: 2,
          column: 2,
          targetHeats: 1,
          targetLaps: 3,
          timeLimitSec: 120,
        },
      ],
      connections: [
        {
          id: "c-semi-fin",
          stageIndex: 1,
          fromRoundId: "semi",
          toRoundId: "fin",
          mode: "top_per_heat",
          count: 2,
          invalid: true,
          invalidReason: warningMsg,
        },
      ],
    });

    // 1. Mobile Setup editor
    const mreUi = createDefaultMobileRaceEditorState();
    const mreRoot = mountHtml(renderMobileRaceEditorHtml(curRace, mreUi));
    expect(mreRoot.querySelectorAll(".mre-io-invalid-note.is-dismissible")).toHaveLength(2);
    const mreDismissBtn = mreRoot.querySelector<HTMLButtonElement>("[data-mre-dismiss-warning]");
    expect(mreDismissBtn).not.toBeNull();
    mreDismissBtn!.click();
    handleMobileRaceEditorClick(
      { target: mreDismissBtn } as unknown as Event,
      mreRoot,
      {
        getRace: () => curRace,
        getAllTags: () => [],
        api,
        ui: mreUi,
        onOpenTemplates: () => {},
        onOpenPilotsTab: () => {},
        onOpenQueueTab: () => {},
        onOpenReviewHeat: () => {},
        onError: () => {},
        onUiMutated: () => {},
      }
    );
    expect(mreRoot.querySelectorAll(".mre-io-invalid-note")).toHaveLength(0);

    // Re-rendering with the exact same stale warning keeps it dismissed
    mreRoot.innerHTML = renderMobileRaceEditorHtml(curRace, mreUi);
    expect(mreRoot.querySelectorAll(".mre-io-invalid-note")).toHaveLength(0);

    // Once resolved (invalid: false) and later triggered again, the warning reappears
    const resolvedRace = {
      ...curRace,
      connections: curRace.connections!.map((c) => ({ ...c, invalid: false, invalidReason: "" })),
    };
    mreRoot.innerHTML = renderMobileRaceEditorHtml(resolvedRace, mreUi);
    mreRoot.innerHTML = renderMobileRaceEditorHtml(curRace, mreUi);
    expect(mreRoot.querySelectorAll(".mre-io-invalid-note.is-dismissible")).toHaveLength(2);

    // 2. Desktop Setup Table editor
    const dteUi = createDefaultDesktopRaceTableState();
    const dteRoot = mountHtml(renderDesktopRaceTableEditorHtml(curRace, dteUi, "", ""));
    expect(dteRoot.querySelectorAll(".dte-io-invalid-note.is-dismissible")).toHaveLength(2);
    const dteDismissBtn = dteRoot.querySelector<HTMLButtonElement>("[data-dte-dismiss-warning]");
    expect(dteDismissBtn).not.toBeNull();
    handleDesktopRaceTableClick(
      { target: dteDismissBtn } as unknown as Event,
      dteRoot,
      {
        getRace: () => curRace,
        getAllTags: () => [],
        api,
        ui: dteUi,
        onOpenPilotsTab: () => {},
        onOpenTemplates: () => {},
        onOpenControlQueue: () => {},
        onOpenReviewHeat: () => {},
        onError: () => {},
        onUiMutated: () => {},
      }
    );
    expect(dteRoot.querySelectorAll(".dte-io-invalid-note")).toHaveLength(0);
    dteRoot.innerHTML = renderDesktopRaceTableEditorHtml(curRace, dteUi, "", "");
    expect(dteRoot.querySelectorAll(".dte-io-invalid-note")).toHaveLength(0);

    // 3. Check C: + Add Heat is blocked up front when 2 Semifinal heats at Top 2 / heat already fill 4-seat Finals (even with 0 checked-in pilots)
    const twoHeatSemiRace = makeRaceState({
      raceId: "race-cap-check",
      rounds: [
        { ...curRace.rounds![0], targetHeats: 2 },
        curRace.rounds![1],
      ],
      connections: [
        {
          id: "c-semi-fin",
          stageIndex: 1,
          fromRoundId: "semi",
          toRoundId: "fin",
          mode: "top_per_heat",
          count: 2,
        },
      ],
      heats: [
        {
          id: "W1-1",
          stageIndex: 1,
          stageName: "Semifinals",
          stageFormat: "single_elimination",
          round: 1,
          column: 1,
          roundId: "semi",
          order: 1,
          bracketLane: "winners",
          title: "Semifinals · Heat 1",
          shortLabel: "W1-H1",
          startMode: "heads_up",
          targetLaps: 3,
          timeLimitSec: 120,
          expectedWinners: 2,
          state: "waiting",
          seats: [],
        },
        {
          id: "W1-2",
          stageIndex: 1,
          stageName: "Semifinals",
          stageFormat: "single_elimination",
          round: 1,
          column: 1,
          roundId: "semi",
          order: 2,
          bracketLane: "winners",
          title: "Semifinals · Heat 2",
          shortLabel: "W1-H2",
          startMode: "heads_up",
          targetLaps: 3,
          timeLimitSec: 120,
          expectedWinners: 2,
          state: "waiting",
          seats: [],
        },
      ],
    });
    const capRestriction = getRoundAddHeatRestriction(
      twoHeatSemiRace,
      twoHeatSemiRace.rounds![0],
      twoHeatSemiRace.heats!,
      twoHeatSemiRace.connections!,
      undefined,
      []
    );
    expect(capRestriction.canAdd).toBe(false);
    expect(capRestriction.reason).toContain("Finals holds at most 4 pilots");

    // 4. Check A + icon-only Templates & Gears Settings header buttons:
    //    1-heat Semifinal with 4 seated pilots feeding single_final Finals surfaces dismissible advisory
    const oneHeatFourPilotRace = makeRaceState({
      ...twoHeatSemiRace,
      raceId: "race-one-heat-advisory",
      heats: [
        {
          ...twoHeatSemiRace.heats![0],
          seats: [1, 2, 3, 4].map((idx) => ({
            seatIndex: idx,
            pilotSlotIndex: idx,
            callsign: `P${idx}`,
            band: 1,
            channel: idx,
            frequencyMhz: 5658,
            status: "staged" as const,
            position: 0,
            lapsCompleted: 0,
            laps: [],
          })),
        },
      ],
    });
    const advUi = createDefaultMobileRaceEditorState();
    const advRoot = mountHtml(renderMobileRaceEditorHtml(oneHeatFourPilotRace, advUi));
    expect(advRoot.textContent).toContain("All 4 pilots already fit in one heat");
    const mreTplBtn = advRoot.querySelector<HTMLButtonElement>("[data-mre-open-templates]")!;
    const mreSetBtn = advRoot.querySelector<HTMLButtonElement>("[data-mre-open-defaults]")!;
    expect(mreTplBtn.textContent?.trim()).toBe("");
    expect(mreTplBtn.querySelector("svg")?.getAttribute("width")).toBe(
      mreSetBtn.querySelector("svg")?.getAttribute("width")
    );
    expect(mreSetBtn.innerHTML).toContain("<circle");

    const dteAdvRoot = mountHtml(
      renderDesktopRaceTableEditorHtml(oneHeatFourPilotRace, createDefaultDesktopRaceTableState(), "", "")
    );
    const dteTplBtn = dteAdvRoot.querySelector<HTMLButtonElement>("[data-dte-open-templates]")!;
    const dteSetBtn = dteAdvRoot.querySelector<HTMLButtonElement>("[data-dte-open-defaults]")!;
    expect(dteTplBtn.textContent?.trim()).toBe("");
    expect(dteTplBtn.querySelector("svg")?.getAttribute("width")).toBe(
      dteSetBtn.querySelector("svg")?.getAttribute("width")
    );
    expect(dteSetBtn.innerHTML).toContain("<circle");

    // 5. IN section allows disconnecting Checked-In Pilots and connecting from another round on both Mobile and Desktop Table view
    const { api: wireApi, calls: wireCalls } = makeMockApiClient(store);
    const disconnectedFinRace = makeRaceState({
      raceId: "race-rewire-in",
      rounds: [
        {
          ...twoHeatSemiRace.rounds![0],
          seedSource: "all_active_pilots",
        },
        {
          ...twoHeatSemiRace.rounds![1],
          seedSource: "all_active_pilots",
        },
      ],
      connections: [],
      heats: twoHeatSemiRace.heats,
    });
    const rewireUi = createDefaultMobileRaceEditorState();
    const rewireRoot = mountHtml(renderMobileRaceEditorHtml(disconnectedFinRace, rewireUi));
    const finPage = rewireRoot.querySelector<HTMLElement>('[data-mre-round-page="fin"]')!;
    const mreDiscPilotsBtn = finPage.querySelector<HTMLButtonElement>(
      '[data-mre-disconnect-pilots="fin"]'
    );
    expect(mreDiscPilotsBtn).not.toBeNull();
    handleMobileRaceEditorClick(
      { target: mreDiscPilotsBtn } as unknown as Event,
      rewireRoot,
      {
        getRace: () => disconnectedFinRace,
        getAllTags: () => [],
        api: wireApi,
        ui: rewireUi,
        onOpenTemplates: () => {},
        onOpenPilotsTab: () => {},
        onOpenQueueTab: () => {},
        onOpenReviewHeat: () => {},
        onError: () => {},
        onUiMutated: () => {},
      }
    );
    expect(
      wireCalls.some(
        (c) =>
          c.method === "bracketEdit" &&
          (c.args[0] as { action?: string; fromRoundId?: string; toRoundId?: string }).action ===
            "disconnect_rounds" &&
          (c.args[0] as { fromRoundId?: string }).fromRoundId === "stage1-pilots-in" &&
          (c.args[0] as { toRoundId?: string }).toRoundId === "fin"
      )
    ).toBe(true);

    // Once Fin has seedSource="empty", the outer IN box stays in place with the empty connect prompt inside it
    const emptyFinRace = makeRaceState({
      ...disconnectedFinRace,
      rounds: [
        disconnectedFinRace.rounds![0],
        { ...disconnectedFinRace.rounds![1], seedSource: "empty" },
      ],
    });
    rewireRoot.innerHTML = renderMobileRaceEditorHtml(emptyFinRace, rewireUi);
    const emptyFinPage = rewireRoot.querySelector<HTMLElement>('[data-mre-round-page="fin"]')!;
    const emptyInBox = emptyFinPage.querySelector<HTMLElement>(".mre-io-item.is-empty-input");
    expect(emptyInBox).not.toBeNull();
    const connectInBtn = emptyInBox!.querySelector<HTMLButtonElement>(
      '[data-mre-connect-in="fin"]'
    );
    expect(connectInBtn).not.toBeNull();
    expect(connectInBtn!.textContent).toContain("Tap to connect a new input");

    // Desktop Table view IN/OUT labels vertically align with the first IN/OUT connection box
    const dteAlignRoot = mountHtml(
      renderDesktopRaceTableEditorHtml(emptyFinRace, createDefaultDesktopRaceTableState(), "", "")
    );
    const dteGroups = Array.from(dteAlignRoot.querySelectorAll<HTMLElement>(".dte-io-group"));
    expect(dteGroups.length).toBeGreaterThan(0);
    for (const grp of dteGroups) {
      const lbl = grp.querySelector<HTMLElement>(".dte-io-lbl")!;
      const box = grp.querySelector<HTMLElement>(".dte-io-row")!;
      const lblR = lbl.getBoundingClientRect();
      const boxR = box.getBoundingClientRect();
      expect(Math.abs(lblR.top + lblR.height / 2 - (boxR.top + boxR.height / 2))).toBeLessThanOrEqual(
        1
      );
    }

    // Empty OUT on a non-finals round also renders the same outer placeholder box with "Tap to connect next round" / "Click to connect next round"
    const mreSemiOutRoot = mountHtml(renderMobileRaceEditorHtml(emptyFinRace, rewireUi));
    expect(
      mreSemiOutRoot.querySelector<HTMLButtonElement>('[data-mre-connect-out="semi"]')?.textContent
    ).toContain("Tap to connect next round");
    const dteSemiOutRoot = mountHtml(
      renderDesktopRaceTableEditorHtml(emptyFinRace, createDefaultDesktopRaceTableState(), "", "")
    );
    expect(
      dteSemiOutRoot.querySelector<HTMLButtonElement>('[data-dte-connect-out="semi"]')?.textContent
    ).toContain("Click to connect next round");

    // When connected to a round (Semi -> Fin), Fin shows a slim dashed "+ Add Input" slot, Semi shows a slim dashed "+ Add Output" slot, and Semi's Pilots IN shows NO dashed "+ Add Input" slot
    const connectedSemiFin = makeRaceState({
      ...twoHeatSemiRace,
      rounds: [
        { ...twoHeatSemiRace.rounds![0], seedSource: "all_active_pilots" },
        twoHeatSemiRace.rounds![1],
      ],
    });
    const mreConnectedRoot = mountHtml(
      renderMobileRaceEditorHtml(connectedSemiFin, createDefaultMobileRaceEditorState())
    );
    const mreSemiConn = mreConnectedRoot.querySelector<HTMLElement>('[data-mre-round-page="semi"]')!;
    const mreFinConn = mreConnectedRoot.querySelector<HTMLElement>('[data-mre-round-page="fin"]')!;
    expect(mreSemiConn.querySelector('[data-mre-connect-in="semi"]')).toBeNull();
    const mreAddOutSlot = mreSemiConn.querySelector<HTMLElement>(
      ".mre-io-item.is-dashed-slot.is-add-more [data-mre-connect-out='semi']"
    );
    expect(mreAddOutSlot?.textContent?.trim()).toBe("Add Output");
    const mreAddInSlot = mreFinConn.querySelector<HTMLElement>(
      ".mre-io-item.is-dashed-slot.is-add-more [data-mre-connect-in='fin']"
    );
    expect(mreAddInSlot?.textContent?.trim()).toBe("Add Input");

    const dteConnectedRoot = mountHtml(
      renderDesktopRaceTableEditorHtml(
        connectedSemiFin,
        createDefaultDesktopRaceTableState(),
        "",
        ""
      )
    );
    const dteAddInSlot = dteConnectedRoot.querySelector<HTMLElement>(
      ".dte-io-row.is-dashed-slot.is-add-more [data-dte-connect-in='fin']"
    );
    expect(dteAddInSlot).not.toBeNull();
    expect(getComputedStyle(dteAddInSlot!.closest(".dte-io-row")!).borderTopStyle).toBe("dashed");
    expect(dteAddInSlot?.textContent?.trim()).toBe("Add Input");

    // 6. Dashed ghost heat placeholder card renders next heat shortLabel (W1-H3) + 4 skeleton seat rows when adding heats is allowed,
    //    and collapses to a disabled ghost strip when at max heats
    const mreDisRoot = mountHtml(
      renderMobileRaceEditorHtml(connectedSemiFin, createDefaultMobileRaceEditorState())
    );
    const mreGhostDis = mreDisRoot.querySelector<HTMLButtonElement>(
      "button.mre-heat-ghost-card[data-mre-add-heat='semi']"
    );
    expect(mreGhostDis).not.toBeNull();
    expect(mreGhostDis!.disabled).toBe(true);
    expect(mreGhostDis!.classList.contains("is-disabled-ghost")).toBe(true);

    // Unconnected Semi (emptyFinRace) allows adding a 3rd heat -> renders full W1-H3 dashed skeleton card with 4 ghost seats on both mobile and desktop
    const mreGhostRoot = mountHtml(renderMobileRaceEditorHtml(emptyFinRace, rewireUi));
    const mreGhostActive = mreGhostRoot.querySelector<HTMLButtonElement>(
      "button.mre-heat-ghost-card[data-mre-add-heat='semi']"
    )!;
    expect(mreGhostActive).not.toBeNull();
    expect(mreGhostActive.disabled).toBe(false);
    expect(mreGhostActive.querySelector(".ghost-heat-code")?.textContent).toBe("W1-H3");
    expect(mreGhostActive.querySelectorAll(".is-ghost-seat")).toHaveLength(4);
    handleMobileRaceEditorClick(
      { target: mreGhostActive.querySelector(".ghost-seat-bar") } as unknown as Event,
      mreGhostRoot,
      {
        getRace: () => emptyFinRace,
        getAllTags: () => [],
        api: wireApi,
        ui: rewireUi,
        onOpenTemplates: () => {},
        onOpenPilotsTab: () => {},
        onOpenQueueTab: () => {},
        onOpenReviewHeat: () => {},
        onError: () => {},
        onUiMutated: () => {},
      }
    );
    expect(
      wireCalls.some(
        (c) =>
          c.method === "bracketEdit" &&
          (c.args[0] as { action?: string; roundId?: string }).action === "add_heat" &&
          (c.args[0] as { roundId?: string }).roundId === "semi"
      )
    ).toBe(true);

    const dteGhostRoot = mountHtml(
      renderDesktopRaceTableEditorHtml(emptyFinRace, createDefaultDesktopRaceTableState(), "", "")
    );
    const dteGhostActive = dteGhostRoot.querySelector<HTMLButtonElement>(
      "button.dte-heat-ghost-card[data-dte-add-heat='semi']"
    )!;
    expect(dteGhostActive).not.toBeNull();
    expect(dteGhostActive.disabled).toBe(false);
    expect(getComputedStyle(dteGhostActive).borderTopStyle).toBe("dashed");
    expect(dteGhostActive.querySelector(".ghost-heat-code")?.textContent).toBe("W1-H3");
    expect(dteGhostActive.querySelectorAll(".is-ghost-seat")).toHaveLength(4);
    handleMobileRaceEditorClick(
      { target: connectInBtn } as unknown as Event,
      rewireRoot,
      {
        getRace: () => emptyFinRace,
        getAllTags: () => [],
        api: wireApi,
        ui: rewireUi,
        onOpenTemplates: () => {},
        onOpenPilotsTab: () => {},
        onOpenQueueTab: () => {},
        onOpenReviewHeat: () => {},
        onError: () => {},
        onUiMutated: () => {},
      }
    );
    const sheetSaveBtn = document.querySelector<HTMLButtonElement>("[data-sheet-connect-in-save]");
    expect(sheetSaveBtn).not.toBeNull();
    sheetSaveBtn!.click();
    expect(
      wireCalls.some(
        (c) =>
          c.method === "bracketEdit" &&
          (c.args[0] as { action?: string; fromRoundId?: string; toRoundId?: string }).action ===
            "connect_rounds" &&
          (c.args[0] as { fromRoundId?: string }).fromRoundId === "semi" &&
          (c.args[0] as { toRoundId?: string }).toRoundId === "fin"
      )
    ).toBe(true);
    document.querySelector(".mre-sheet-overlay")?.remove();
  });

  it("renders TimingRulesEditor without session filter counters or override sub-notes and saves global + per-gate overrides", async () => {
    const store = makeStore({
      gates: [
        makeGate(1, { name: "Start/Finish", ruleOverrides: { minLapSec: 4.5 } }),
        makeGate(2, { name: "Split Tunnel" }),
      ],
      filtered: [
        makeFiltered(1_000_000, 1, 1, "MIN_LAP"),
        makeFiltered(2_000_000, 1, 2, "MIN_LAP"),
        makeFiltered(3_000_000, 2, 1, "SPIKE"),
      ],
    });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div id="rules-host"></div>`);
    const editor = new TimingRulesEditor(root.querySelector("#rules-host")!, store, api);

    try {
      expect(root.querySelector(".rules-scope-label")).toBeNull();
      expect(root.querySelector(".rules-scope")?.textContent ?? "").not.toContain("Applies to");
      expect(root.querySelector("[data-scope='all'] .channel-custom-icon")).toBeNull();

      // Session detection counters and override sub-notes are omitted so row height never jumps
      expect(root.querySelector("[data-count='MIN_LAP']")).toBeNull();
      expect(root.querySelector(".rule-override-note")).toBeNull();
      expect(root.textContent).not.toContain("this session");
      expect(root.textContent).not.toContain("Overridden at");

      // Concise 1-line Beep on crossing description + Off/Enter/Peak/Exit switcher for All timers
      expect(root.textContent).toContain(
        "Plays a single beep on gate enter, at the signal peak, or on gate exit for all timers."
      );
      expect(root.querySelector("[data-beep-mode='off']")).not.toBeNull();
      expect(root.querySelector("[data-beep-mode='enter']")).not.toBeNull();
      expect(root.querySelector("[data-beep-mode='peak']")).not.toBeNull();
      expect(root.querySelector("[data-beep-mode='exit']")).not.toBeNull();

      // Editing global minLapSec triggers api.updateRules
      const minLapInput = root.querySelector<HTMLInputElement>("input[name='minLapSec']")!;
      minLapInput.value = "6.5";
      minLapInput.dispatchEvent(new Event("change", { bubbles: true }));
      await flushMicrotasks();

      const updateCall = calls.find((c) => c.method === "updateRules");
      expect(updateCall).toBeDefined();
      expect((updateCall!.args[0] as { minLapSec: number }).minLapSec).toBe(6.5);
      store.applyRules({ ...store.rules, minLapSec: 6.5 });
      expect(root.querySelector("[data-scope='all'] .channel-custom-icon")).not.toBeNull();

      // Switch scope to Gate 1 ("Start/Finish") -> allows Off/Enter/Peak/Exit beep switcher
      root.querySelector<HTMLButtonElement>("[data-scope='1']")!.click();
      expect(root.querySelector("[data-beep-mode='peak']")).not.toBeNull();

      // Switch scope to Gate 2 ("Split Tunnel") -> concise 1-line Beep on crossing description + Off/Enter/Peak/Exit switcher
      root.querySelector<HTMLButtonElement>("[data-scope='2']")!.click();
      expect(root.querySelector("[data-count='SPIKE']")).toBeNull();
      expect(root.textContent).toContain(
        "Plays a single beep on gate enter, at the signal peak, or on gate exit at this timer."
      );

      // Toggle override on minCrossingSec for Gate 2 -> calls setGateRules(2, { minCrossingSec: 0.12 })
      root.querySelector<HTMLButtonElement>("[data-override-toggle='minCrossingSec']")!.click();
      await flushMicrotasks();
      const gateRuleCall = calls.find((c) => c.method === "setGateRules");
      expect(gateRuleCall).toBeDefined();
      expect(gateRuleCall!.args).toEqual([2, { minCrossingSec: 0.12 }]);

      // Background status polls preserve identical DOM button references (no innerHTML thrash or dropped clicks)
      const allScopeBtnBefore = root.querySelector<HTMLButtonElement>("[data-scope='all']")!;
      store.applyStatus({
        serverTimestampUs: 25_000_000,
        gates: store.nodes,
        timers: store.timers,
      });
      expect(root.querySelector<HTMLButtonElement>("[data-scope='all']")).toBe(allScopeBtnBefore);
    } finally {
      editor.destroy();
    }
  });

  it("shows right-aligned X dismiss button only on disconnected timers in TimingRulesEditor and calls deleteTimer", async () => {
    const store = makeStore({
      timingHardwareMode: "rotorhazard",
      gates: [
        makeGate(1, { name: "R1", assignedTimerId: 1, online: true, firmwareVersion: "RotorHazard" }),
        makeGate(2, { name: "R2", assignedTimerId: 2, online: false, firmwareVersion: "RotorHazard" }),
      ],
      timers: [
        {
          timerId: 1,
          timerLabel: "R1",
          color: "#38bdf8",
          isHub: false,
          batteryMv: 0,
          batteryPct: 0,
          firmwareVersion: "RotorHazard",
          online: true,
        },
        {
          timerId: 2,
          timerLabel: "R2",
          color: "#f472b6",
          isHub: false,
          batteryMv: 0,
          batteryPct: 0,
          firmwareVersion: "RotorHazard",
          online: false,
        },
      ],
    });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div id="rules-dismiss-host"></div>`);
    const editor = new TimingRulesEditor(root.querySelector("#rules-dismiss-host")!, store, api);

    try {
      // Connected timer #1 must NOT show a dismiss X button
      expect(root.querySelector("[data-dismiss-gate='1']")).toBeNull();
      // Disconnected timer #2 MUST show a right-aligned dismiss X button
      const dismissBtn = root.querySelector<HTMLElement>("[data-dismiss-gate='2']")!;
      expect(dismissBtn).not.toBeNull();
      dismissBtn.click();
      await flushMicrotasks();
      const delCall = calls.find((c) => c.method === "deleteTimer");
      expect(delCall).toBeDefined();
      expect(delCall!.args[0]).toBe(2);
    } finally {
      editor.destroy();
    }
  });

  it("shows Signals Fine-tune box for All timers (global) and per-timer overrides for all pilots with pencil badge", async () => {
    const store = makeStore({
      gates: [
        makeGate(1, { name: "H1", role: "START_FINISH", ruleOverrides: { minLapSec: 8 } }),
        makeGate(2, { name: "T3", role: "SECTOR_GATE" }),
      ],
    });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div style="width: 640px; height: 420px;"></div>`);
    const chart = new PilotRssiChart(root.firstElementChild as HTMLElement, store, api, {
      contextMode: "practice",
    });

    try {
      const drawerEl = root.querySelector<HTMLElement>('[data-slot="tune-drawer"]')!;
      // On All timers, Signals shows All timers · Fine-tune (global defaults for all timers)
      expect(drawerEl.hidden).toBe(false);
      expect(drawerEl.classList.contains("is-mobile-closed")).toBe(true);
      expect(drawerEl.textContent).toContain("All timers · Fine-tune");
      expect(drawerEl.querySelector("[data-tune-scope]")).toBeNull();
      expect(root.querySelector('[data-calib-gate="all"]')).toBeNull();
      const allTuneBtn = root.querySelector<HTMLElement>('[data-focus="all"] [data-tune-gate="all"]');
      expect(allTuneBtn).not.toBeNull();
      // H1 has minLapSec: 8 override -> shows pencil badge; T3 has no overrides -> no pencil badge
      expect(root.querySelector('[data-gate-chip="1"] .channel-custom-icon')).not.toBeNull();
      expect(root.querySelector('[data-gate-chip="2"] .channel-custom-icon')).toBeNull();

      // Edit All timers · Fine-tune global minCrossingSec -> calls updateRules
      const globalCrossInput = drawerEl.querySelector<HTMLInputElement>('[data-tune-input="minCrossingSec"]')!;
      globalCrossInput.value = "0.14";
      globalCrossInput.dispatchEvent(new Event("change", { bubbles: true }));
      await flushMicrotasks();
      const globalRuleCall = calls.filter((c) => c.method === "updateRules").pop();
      expect(globalRuleCall).toBeDefined();
      expect((globalRuleCall!.args[0] as { minCrossingSec: number }).minCrossingSec).toBe(0.14);

      // Select timer 1 ("H1") -> Fine-tune box immediately switches to H1 · Fine-tune; clicking inline row Fine-tune button opens it on mobile too
      root.querySelector<HTMLButtonElement>('[data-gate-chip="1"]')!.click();
      expect(drawerEl.hidden).toBe(false);
      expect(drawerEl.textContent).toContain("H1 · Fine-tune");
      // Before enough pass data is recorded, the Calibrate button is hidden (spacer preserves column alignment)
      expect(
        root.querySelector('[data-gate-chip="1"] .channel-right-cols [data-calib-gate="1"]')
      ).toBeNull();
      expect(
        root.querySelector('[data-gate-chip="1"] .channel-right-cols .channel-mobile-action-spacer')
      ).not.toBeNull();

      // Ingest 2 clear passes (>= 100 samples) at H1 -> Calibrate button appears, and spins + disables when clicked
      for (let i = 0; i < 140; i++) {
        const tsUs = (i + 1) * 50_000;
        const isPass = (i >= 30 && i <= 34) || (i >= 95 && i <= 99);
        const rssiVal = isPass ? -42 : -88;
        store.ingestTelemetry({
          timerId: 1,
          seqNum: i & 0xff,
          timestampUs: tsUs,
          rssi: [rssiVal],
        });
      }
      store.ingestCrossing({
        eventId: 1,
        timestampUs: 1_750_000,
        slotIndex: 1,
        callsign: "Alpha",
        gateId: 1,
        peakRssiDbm: -42,
        estimatedSpeedMph: 45,
        startedLap: true,
      });
      const inlineCalib1 = root.querySelector<HTMLElement>(
        '[data-gate-chip="1"] .channel-right-cols [data-calib-gate="1"]'
      )!;
      expect(inlineCalib1).not.toBeNull();
      expect(inlineCalib1.getAttribute("data-calib-mode")).toBe("auto");
      inlineCalib1.click();
      const spinningCalib1 = root.querySelector<HTMLElement>(
        '[data-gate-chip="1"] .channel-right-cols [data-calib-gate="1"]'
      )!;
      expect(spinningCalib1.classList.contains("is-calibrating")).toBe(true);
      expect(spinningCalib1.getAttribute("aria-disabled")).toBe("true");
      expect(spinningCalib1.getAttribute("data-calib-busy")).toBe("1");
      await flushMicrotasks();

      const inlineTune1 = root.querySelector<HTMLElement>(
        '[data-gate-chip="1"] .channel-right-cols .channel-mobile-action-btn.is-tune[data-tune-gate="1"]'
      )!;
      expect(inlineTune1).not.toBeNull();
      inlineTune1.click();
      expect(drawerEl.classList.contains("is-mobile-closed")).toBe(false);
      expect(drawerEl.textContent).toContain("H1 · Fine-tune");

      // Only the 3 clean numeric rules + Beep on crossing exist (no retroactive toggle or legacy rules)
      expect(drawerEl.querySelector('[data-tune-act="toggle-retro"]')).toBeNull();
      expect(drawerEl.querySelector('[data-tune-input="gateCooldownSec"]')).toBeNull();
      expect(drawerEl.querySelector('[data-tune-input="minSectionSec"]')).toBeNull();
      expect(drawerEl.querySelector('[data-tune-input="echoWindowSec"]')).toBeNull();
      expect(drawerEl.querySelector(".scope-tune-card-source")).toBeNull();
      expect(drawerEl.querySelector('[data-tune-act="test-beep"]')).toBeNull();
      expect(drawerEl.querySelector('[data-tune-act="reset-beep"]')).toBeNull();

      // Timer rules apply directly to H1 for all pilots (no per-pilot scope toggle)
      expect(drawerEl.querySelector("[data-tune-scope]")).toBeNull();
      const minLapInput = drawerEl.querySelector<HTMLInputElement>('[data-tune-input="minLapSec"]')!;
      expect(minLapInput.value).toBe("8");
      const maxLapInput = drawerEl.querySelector<HTMLInputElement>('[data-tune-input="maxLapSec"]')!;
      expect(maxLapInput.value).toBe("120");
      const minCrossingInput = drawerEl.querySelector<HTMLInputElement>('[data-tune-input="minCrossingSec"]')!;
      expect(minCrossingInput.value).toBe("0.12");

      // Focusing a numeric input preserves the existing text at normal caret placement without auto-clearing
      minLapInput.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      expect(drawerEl.classList.contains("is-keyboard-open")).toBe(false);
      expect(minLapInput.dataset.originalValue).toBe("8");
      minLapInput.dispatchEvent(
        new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: "9" })
      );
      expect(minLapInput.value).toBe("8");
      minLapInput.value = "";
      minLapInput.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      expect(minLapInput.value).toBe("8");

      // Adjusting minLapSec at H1 updates timer-wide rules via setGateRules (never setPilotGateRules)
      const minLapCard = drawerEl.querySelector<HTMLElement>('[data-tune-card="minLapSec"]')!;
      expect(minLapCard.classList.contains("is-overridden")).toBe(true);
      const minLapOverrideToggle = drawerEl.querySelector<HTMLButtonElement>('[data-tune-override-toggle="minLapSec"]');
      if (minLapOverrideToggle) {
        minLapInput.value = "8.5";
        minLapInput.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        drawerEl.querySelector<HTMLButtonElement>('[data-tune-step="1"][data-tune-key="minLapSec"]')!.click();
      }
      await flushMicrotasks();
      expect(calls.filter((c) => c.method === "setPilotGateRules").length).toBe(0);
      const gateStepCall = calls.filter((c) => c.method === "setGateRules").pop();
      expect(gateStepCall).toBeDefined();
      expect(gateStepCall!.args).toEqual([1, { minLapSec: 8.5 }]);

      const crossOverrideToggle = drawerEl.querySelector<HTMLButtonElement>('[data-tune-override-toggle="minCrossingSec"]');
      if (crossOverrideToggle) {
        crossOverrideToggle.click();
        await flushMicrotasks();
      }
      const crossInputGate = drawerEl.querySelector<HTMLInputElement>('[data-tune-input="minCrossingSec"]')!;
      crossInputGate.value = "0.18";
      crossInputGate.dispatchEvent(new Event("change", { bubbles: true }));
      await flushMicrotasks();
      const gateCall = calls.filter((c) => c.method === "setGateRules").pop();
      expect(gateCall).toBeDefined();
      expect(gateCall!.args).toEqual([1, { minLapSec: 8, minCrossingSec: 0.18 }]);

      // Start / Finish timer H1 ALSO allows Off / Enter / Peak / Exit crossing beep switcher synced with Track
      const h1PeakBtn = drawerEl.querySelector<HTMLButtonElement>('[data-tune-beep-mode="peak"]')!;
      expect(h1PeakBtn).not.toBeNull();
      h1PeakBtn.click();
      await flushMicrotasks();
      const h1BeepCall = calls.filter((c) => c.method === "setGateRules").pop();
      expect(h1BeepCall).toBeDefined();
      expect(h1BeepCall!.args).toEqual([1, { minLapSec: 8, beepMode: "peak", beepOnCross: true }]);

      // Select sector timer 2 ("T3") -> shows Off / Enter / Peak / Exit crossing beep switcher and lights up pencil badge on T3 once overridden
      root.querySelector<HTMLButtonElement>('[data-gate-chip="2"]')!.click();
      expect(root.querySelector('[data-gate-chip="2"] .channel-custom-icon')).toBeNull();
      const exitBeepBtn = drawerEl.querySelector<HTMLButtonElement>('[data-tune-beep-mode="exit"]')!;
      expect(exitBeepBtn).not.toBeNull();
      exitBeepBtn.click();
      await flushMicrotasks();
      const beepGateCall = calls.filter((c) => c.method === "setGateRules").pop();
      expect(beepGateCall).toBeDefined();
      expect(beepGateCall!.args).toEqual([2, { beepMode: "exit", beepOnCross: true }]);
      store.hydrate(
        makeFullState({
          gates: [
            makeGate(1, { name: "H1", role: "START_FINISH", ruleOverrides: { minLapSec: 8 } }),
            makeGate(2, { name: "T3", role: "SECTOR_GATE", ruleOverrides: { beepMode: "exit", beepOnCross: true } }),
          ],
        })
      );
      await flushMicrotasks();
      expect(root.querySelector('[data-gate-chip="2"] .channel-custom-icon')).not.toBeNull();
    } finally {
      chart.destroy();
    }

    // Verify Race mode renders the same clean drawer with Off / Enter / Peak / Exit beepMode on sector timers
    const raceRoot = mountHtml(`<div style="width: 640px; height: 420px;"></div>`);
    const raceChart = new PilotRssiChart(raceRoot.firstElementChild as HTMLElement, store, api, {
      contextMode: "race",
    });
    try {
      raceRoot.querySelector<HTMLButtonElement>('[data-gate-chip="2"][data-focus="2"]')?.click();
      raceRoot.querySelector<HTMLButtonElement>('.scope-calib-tune-btn[data-tune-gate="2"]')!.click();
      const raceDrawer = raceRoot.querySelector<HTMLElement>('[data-slot="tune-drawer"]')!;
      expect(raceDrawer.hidden).toBe(false);
      expect(raceDrawer.querySelector('[data-tune-input="minCrossingSec"]')).not.toBeNull();
      expect(raceDrawer.querySelector('[data-tune-beep-mode="off"]')).not.toBeNull();
      expect(raceDrawer.querySelector('[data-tune-beep-mode="enter"]')).not.toBeNull();
      expect(raceDrawer.querySelector('[data-tune-beep-mode="peak"]')).not.toBeNull();
      expect(raceDrawer.querySelector('[data-tune-beep-mode="exit"]')).not.toBeNull();
      expect(raceDrawer.querySelector('[data-tune-sensitivity]')).not.toBeNull();
    } finally {
      raceChart.destroy();
    }

    // Verify 5.8 GHz RF Sensitivity slider in All timers vs single-timer override (and hidden for RotorHazard)
    calls.length = 0;
    const sensStore = makeStore({
      pilots: [makePilot(1, { callsign: "OneEye" })],
      gates: [
        makeGate(1, { name: "H1", role: "START_FINISH", assignedTimerId: 1 }),
        makeGate(2, { name: "T2", role: "SECTOR_GATE", assignedTimerId: 2 }),
      ],
    });
    const sensRoot = mountHtml(`<div style="width: 980px; height: 420px;"></div>`);
    const sensChart = new PilotRssiChart(sensRoot.firstElementChild as HTMLElement, sensStore, api);
    try {
      // Open All timers · Fine-tune -> default 50% · 0 dB
      sensRoot.querySelector<HTMLElement>('[data-tune-gate="all"]')!.click();
      const sensDrawer = sensRoot.querySelector<HTMLElement>('[data-slot="tune-drawer"]')!;
      const globalSlider = sensDrawer.querySelector<HTMLInputElement>("[data-tune-sensitivity]")!;
      expect(globalSlider).not.toBeNull();
      expect(globalSlider.value).toBe("50");
      expect(sensDrawer.querySelector("[data-tune-sens-readout]")!.textContent).toBe("50% · 0 dB");

      // Slide All timers sensitivity to 25% -> readout updates to 25% · -10 dB and calls updateRules
      globalSlider.value = "25";
      globalSlider.dispatchEvent(new Event("input", { bubbles: true }));
      expect(sensDrawer.querySelector("[data-tune-sens-readout]")!.textContent).toBe("25% · -10 dB");
      globalSlider.dispatchEvent(new Event("change", { bubbles: true }));
      await flushMicrotasks();
      const globalSensCall = calls.filter((c) => c.method === "updateRules").pop();
      expect(globalSensCall).toBeDefined();
      expect((globalSensCall!.args[0] as { rfSensitivityPct: number }).rfSensitivityPct).toBe(25);

      sensStore.hydrate(
        makeFullState({
          pilots: [makePilot(1, { callsign: "OneEye" })],
          gates: [
            makeGate(1, { name: "H1", role: "START_FINISH", assignedTimerId: 1 }),
            makeGate(2, { name: "T2", role: "SECTOR_GATE", assignedTimerId: 2 }),
          ],
          rules: { minLapSec: 5, maxLapSec: 120, minCrossingSec: 0.12, beepOnCross: false, beepMode: "off", rfSensitivityPct: 25 },
        })
      );
      await flushMicrotasks();

      // Focus Gate 2 ("T2") -> inherits 25% · -10 dB, override to 0% -> calls setGateRules(2, { rfSensitivityPct: 0 })
      sensRoot.querySelector<HTMLButtonElement>('[data-gate-chip="2"]')!.click();
      const gateSlider = sensDrawer.querySelector<HTMLInputElement>("[data-tune-sensitivity]")!;
      expect(gateSlider.value).toBe("25");
      gateSlider.value = "0";
      gateSlider.dispatchEvent(new Event("input", { bubbles: true }));
      expect(sensDrawer.querySelector("[data-tune-sens-readout]")!.textContent).toBe("0% · -20 dB");
      gateSlider.dispatchEvent(new Event("change", { bubbles: true }));
      await flushMicrotasks();
      const gateSensCall = calls.filter((c) => c.method === "setGateRules").pop();
      expect(gateSensCall).toBeDefined();
      expect(gateSensCall!.args).toEqual([2, { rfSensitivityPct: 0 }]);

      sensStore.hydrate(
        makeFullState({
          pilots: [makePilot(1, { callsign: "OneEye" })],
          gates: [
            makeGate(1, { name: "H1", role: "START_FINISH", assignedTimerId: 1 }),
            makeGate(2, { name: "T2", role: "SECTOR_GATE", assignedTimerId: 2, ruleOverrides: { rfSensitivityPct: 0 } }),
          ],
          rules: { minLapSec: 5, maxLapSec: 120, minCrossingSec: 0.12, beepOnCross: false, beepMode: "off", rfSensitivityPct: 25 },
        })
      );
      await flushMicrotasks();
      expect(sensRoot.querySelector('[data-gate-chip="2"] .channel-custom-icon')).not.toBeNull();

      // Clicking reset-sensitivity clears T2's override back to All timers
      sensDrawer.querySelector<HTMLButtonElement>('[data-tune-act="reset-sensitivity"]')!.click();
      await flushMicrotasks();
      const resetSensCall = calls.filter((c) => c.method === "setGateRules").pop();
      expect(resetSensCall!.args).toEqual([2, {}]);

      // Non-SlapRF hardware mode hides the 5.8 GHz sensitivity slider
      sensStore.hydrate(
        makeFullState({
          timingHardwareMode: "rotorhazard",
          pilots: [makePilot(1, { callsign: "OneEye" })],
          gates: [makeGate(1, { name: "H1", role: "START_FINISH", assignedTimerId: 1 })],
        })
      );
      await flushMicrotasks();
      expect(sensDrawer.querySelector("[data-tune-sensitivity]")).toBeNull();
    } finally {
      sensChart.destroy();
    }
  });

  it("shows calibrated Enter/Exit thresholds in All pilots and subset multi-pilot views when globalEnterThreshold is 0", () => {
    const store = makeStore({
      pilots: [
        makePilot(1, { callsign: "Pilot 1", enabled: true, channel: 1 }),
        makePilot(2, { callsign: "Pilot 2", enabled: true, channel: 3 }),
        makePilot(3, { callsign: "Pilot 3", enabled: true, channel: 5 }),
        makePilot(4, { callsign: "Pilot 4", enabled: true, channel: 8 }),
      ],
      gates: [
        makeGate(1, {
          name: "H1",
          role: "START_FINISH",
          assignedTimerId: 1,
          enterThresholds: [0, 0, -77, 0],
          exitThresholds: [0, 0, -84, 0],
        }),
      ],
    });
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div style="width: 840px; height: 420px;"></div>`);
    const chart = new PilotRssiChart(root.firstElementChild as HTMLElement, store, api, {
      contextMode: "practice",
    });

    try {
      // Unfocused default hint ("All timers") shows live All timers thresholds & drag hint, never continuous background auto-calibration
      const calibEl = root.querySelector<HTMLElement>('[data-slot="calib"]')!;
      expect(calibEl.textContent).toContain("All timers");
      expect(calibEl.textContent).toContain("drag Enter / Exit pills on chart");
      expect(calibEl.textContent).not.toContain("auto-calibrate continuously");

      // Focus single timer H1 and enable All 4 pilots mode -> must show Enter -77 / Exit -84 (not -58 / -68 default)
      chart.setMultiPilotSlots([1, 2, 3, 4], true);
      root.querySelector<HTMLButtonElement>('[data-gate-chip="1"][data-focus="1"]')!.click();
      expect(calibEl.textContent).toContain("Enter -77 / Exit -84 dBm (calibrated)");

      // Subset [Pilot 1, Pilot 3] -> also shows calibrated Pilot 3 (-77 / -84) instead of uncalibrated Pilot 1 (-58 / -68)
      chart.setMultiPilotSlots([1, 3], false);
      expect(calibEl.textContent).toContain("Enter -77 / Exit -84 dBm (mixed)");

      // Single pilot (Pilot 3) with a one-click calibrated override over an All-pilots global calibration still offers Reset to All
      store.nodes[0].globalEnterThreshold = -50;
      store.nodes[0].globalExitThreshold = -60;
      chart.setPilotSlotOverride(3);
      chart.setMultiPilotSlots(null, false);
      expect(calibEl.textContent).toContain("Enter -77 / Exit -84 dBm (calibrated)");
      const resetBtn = calibEl.querySelector<HTMLButtonElement>('[data-calib="reset"]');
      expect(resetBtn).not.toBeNull();
      expect(resetBtn!.textContent).toContain("Reset to All");
    } finally {
      chart.destroy();
    }
  });

  it("drags Enter and Exit threshold pills smoothly pixel-by-pixel without integer dBm stepping or grab jump", async () => {
    const store = makeStore({
      pilots: [makePilot(1, { callsign: "Pilot 1", enabled: true, channel: 1 })],
      gates: [makeGate(1, { name: "H1", role: "START_FINISH", assignedTimerId: 1 })],
    });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div style="width: 840px; height: 420px;"></div>`);
    const chart = new PilotRssiChart(root.firstElementChild as HTMLElement, store, api, {
      contextMode: "practice",
    });

    try {
      root.querySelector<HTMLButtonElement>('[data-gate-chip="1"][data-focus="1"]')!.click();
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));

      const hostEl = root.querySelector<HTMLElement>('[data-slot="chart"]')!;
      const rect = hostEl.getBoundingClientRect();
      const getEnterTag = () =>
        (
          chart as unknown as {
            tags: Array<{ gateId: number; kind: "enter" | "exit"; x: number; y: number; w: number; lineY: number }>;
          }
        ).tags.find((t) => t.gateId === 1 && t.kind === "enter")!;

      const startTag = getEnterTag();
      expect(startTag).toBeDefined();
      const startLineY = startTag.lineY;
      // Grab 5px above the center line inside the pill handle to verify zero initial grab jump
      const grabX = startTag.x + startTag.w * 0.5;
      const grabY = startTag.lineY - 5;

      hostEl.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: rect.left + grabX,
          clientY: rect.top + grabY,
          pointerId: 31,
          pointerType: "mouse",
        })
      );

      // Move 1px and 2px downward (each ~0.33 dB): lineY must glide by exact 1px and 2px instead of staying frozen at -58!
      for (const dy of [1, 2]) {
        hostEl.dispatchEvent(
          new PointerEvent("pointermove", {
            bubbles: true,
            clientX: rect.left + grabX,
            clientY: rect.top + grabY + dy,
            pointerId: 31,
            pointerType: "mouse",
          })
        );
        await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
        expect(Math.abs(getEnterTag().lineY - (startLineY + dy))).toBeLessThan(0.25);
      }

      hostEl.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          clientX: rect.left + grabX,
          clientY: rect.top + grabY + 2,
          pointerId: 31,
          pointerType: "mouse",
        })
      );
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      const thrCalls = calls.filter((c) => c.method === "setGateThresholds");
      expect(thrCalls.length).toBe(1);
      const sentUpdates = thrCalls[0]!.args[0] as Array<{ enterDbm: number; exitDbm?: number }>;
      expect(sentUpdates.length).toBe(1);
      // Sub-dB 0.1 dB precision is preserved instead of snapping back to -58 or -59
      expect(sentUpdates[0]!.enterDbm).toBeLessThan(-58);
      expect(sentUpdates[0]!.enterDbm).toBeGreaterThan(-59);
      store.nodes[0].enterThresholds[0] = sentUpdates[0]!.enterDbm;
      if (sentUpdates[0]!.exitDbm) {
        store.nodes[0].exitThresholds[0] = sentUpdates[0]!.exitDbm;
      }
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      // After server hydrate, line stays within < 0.6px (0.1 dB precision) of where the pointer dropped it
      expect(Math.abs(getEnterTag().lineY - (startLineY + 2))).toBeLessThan(0.6);
    } finally {
      chart.destroy();
    }
  });

  it("drags Enter/Exit thresholds on All timers + All pilots, shows pencil icon on overridden timer, and clears override when All timers is adjusted", async () => {
    const store = makeStore({
      pilots: [
        makePilot(1, { callsign: "Pilot 1", enabled: true, channel: 1 }),
        makePilot(2, { callsign: "Pilot 2", enabled: true, channel: 3 }),
      ],
      gates: [
        makeGate(1, { name: "H1", role: "START_FINISH", assignedTimerId: 1 }),
        makeGate(2, { name: "T1", role: "SECTOR_GATE", assignedTimerId: 2 }),
      ],
    });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div style="width: 840px; height: 420px;"></div>`);
    const chart = new PilotRssiChart(root.firstElementChild as HTMLElement, store, api, {
      contextMode: "practice",
    });

    try {
      // Enable All pilots + All timers (`[data-focus="all"]`)
      chart.setMultiPilotSlots([1, 2], true);
      root.querySelector<HTMLButtonElement>('[data-focus="all"]')!.click();
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));

      const getTags = () =>
        (
          chart as unknown as {
            tags: Array<{ gateId: number; kind: "enter" | "exit"; x: number; y: number; w: number; lineY: number }>;
          }
        ).tags;

      // 1) All timers + All pilots renders unified draggable Enter & Exit pills with gateId === 0
      expect(getTags().length).toBe(2);
      const allEnterTag = getTags().find((t) => t.gateId === 0 && t.kind === "enter")!;
      expect(allEnterTag).toBeDefined();

      const hostEl = root.querySelector<HTMLElement>('[data-slot="chart"]')!;
      const rect = hostEl.getBoundingClientRect();
      const grabX = allEnterTag.x + allEnterTag.w * 0.5;
      const grabY = allEnterTag.lineY;

      hostEl.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: rect.left + grabX,
          clientY: rect.top + grabY,
          pointerId: 41,
          pointerType: "mouse",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: rect.left + grabX,
          clientY: rect.top + grabY - 18,
          pointerId: 41,
          pointerType: "mouse",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          clientX: rect.left + grabX,
          clientY: rect.top + grabY - 18,
          pointerId: 41,
          pointerType: "mouse",
        })
      );
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));

      const thrCalls = calls.filter((c) => c.method === "setGateThresholds");
      expect(thrCalls.length).toBe(1);
      const allUpdates = thrCalls[0]!.args[0] as Array<{ gateId: number; slotIndex: number; enterDbm: number; exitDbm?: number }>;
      expect(allUpdates.length).toBe(1);
      expect(allUpdates[0]!.gateId).toBe(0);
      expect(allUpdates[0]!.slotIndex).toBe(0);

      // Simulate server response after All timers (-52 / -68) applied: neither timer has a pencil icon
      const g1Base = makeGate(1, {
        name: "H1",
        role: "START_FINISH",
        assignedTimerId: 1,
        globalEnterThreshold: -52,
        globalExitThreshold: -68,
        thresholdsOverridden: false,
      });
      const g2Base = makeGate(2, {
        name: "T1",
        role: "SECTOR_GATE",
        assignedTimerId: 2,
        globalEnterThreshold: -52,
        globalExitThreshold: -68,
        thresholdsOverridden: false,
      });
      store.hydrate(
        makeFullState({
          pilots: store.pilots,
          rules: { ...store.rules, globalEnterThreshold: -52, globalExitThreshold: -68 },
          gates: [g1Base, g2Base],
        })
      );
      await flushMicrotasks();

      expect(root.querySelector('[data-gate-chip="1"] .channel-custom-icon')).toBeNull();
      expect(root.querySelector('[data-gate-chip="2"] .channel-custom-icon')).toBeNull();

      // 2) Override T1 individually (-46 / -60) -> T1 shows pencil icon (`.channel-custom-icon`) & offers "Reset to All timers"
      const g2Overridden = makeGate(2, {
        name: "T1",
        role: "SECTOR_GATE",
        assignedTimerId: 2,
        globalEnterThreshold: -46,
        globalExitThreshold: -60,
        thresholdsOverridden: true,
      });
      store.hydrate(
        makeFullState({
          pilots: store.pilots,
          rules: { ...store.rules, globalEnterThreshold: -52, globalExitThreshold: -68 },
          gates: [g1Base, g2Overridden],
        })
      );
      await flushMicrotasks();

      expect(root.querySelector('[data-gate-chip="1"] .channel-custom-icon')).toBeNull();
      expect(root.querySelector('[data-gate-chip="2"] .channel-custom-icon')).not.toBeNull();

      root.querySelector<HTMLButtonElement>('[data-gate-chip="2"][data-focus="2"]')!.click();
      const calibEl = root.querySelector<HTMLElement>('[data-slot="calib"]')!;
      expect(calibEl.textContent).toContain("Enter -46 / Exit -60 dBm (custom)");
      const resetBtn = calibEl.querySelector<HTMLButtonElement>('[data-calib="reset"]')!;
      expect(resetBtn).not.toBeNull();
      expect(resetBtn.textContent).toContain("Reset to All timers");

      // 3) Adjust All timers again -> clears T1 override and removes T1 pencil icon
      root.querySelector<HTMLButtonElement>('[data-focus="all"]')!.click();
      expect(calibEl.textContent).toContain("1 timer custom");
      store.hydrate(
        makeFullState({
          pilots: store.pilots,
          rules: { ...store.rules, globalEnterThreshold: -50, globalExitThreshold: -64 },
          gates: [
            { ...g1Base, globalEnterThreshold: -50, globalExitThreshold: -64, thresholdsOverridden: false },
            { ...g2Base, globalEnterThreshold: -50, globalExitThreshold: -64, thresholdsOverridden: false },
          ],
        })
      );
      await flushMicrotasks();
      expect(root.querySelector('[data-gate-chip="2"] .channel-custom-icon')).toBeNull();
    } finally {
      chart.destroy();
    }
  });

  it("labels Signals gate crossings with Start and their counted Lap number instead of speed when selecting timers", async () => {
    const store = makeStore({
      pilots: [makePilot(1, { callsign: "OneEye", enabled: true, channel: 7 })],
      gates: [
        makeGate(1, { role: "START_FINISH", trackOrder: 1, assignedTimerId: 1 }),
        makeGate(2, { role: "SECTOR_GATE", trackOrder: 2, assignedTimerId: 2 }),
      ],
      timers: [
        {
          timerId: 1,
          timerLabel: "H1",
          isHub: true,
          online: true,
          lastSeenAt: "2026-04-20T00:00:00Z",
          batteryMv: 4100,
          batteryPct: 90,
          noiseFloorDbm: -92,
        },
        {
          timerId: 2,
          timerLabel: "T1",
          isHub: false,
          online: true,
          lastSeenAt: "2026-04-20T00:00:00Z",
          batteryMv: 4100,
          batteryPct: 90,
          noiseFloorDbm: -92,
        },
      ],
    });
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div style="width: 800px; height: 420px;"></div>`);
    const drawnTexts: string[] = [];
    const origFillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (
      text: string,
      x: number,
      y: number,
      maxWidth?: number
    ) {
      drawnTexts.push(String(text));
      return maxWidth !== undefined
        ? origFillText.call(this, text, x, y, maxWidth)
        : origFillText.call(this, text, x, y);
    };

    const chart = new PilotRssiChart(root.firstElementChild as HTMLElement, store, api, {
      contextMode: "practice",
    });

    try {
      for (let t = 500_000; t <= 14_000_000; t += 100_000) {
        store.ingestTelemetry({ timerId: 1, seqNum: 1, timestampUs: t, rssi: [-80] });
        store.ingestTelemetry({ timerId: 2, seqNum: 1, timestampUs: t, rssi: [-80] });
      }
      // Holeshot at H1 (1.0s), T1 on Lap 1 (3.5s), Finish Lap 1 at H1 (6.5s)
      store.ingestCrossing(
        makeCrossing(1, 1, 1, 1_000_000, {
          isStartFinish: true,
          startedLap: true,
          estimatedSpeedMph: 42,
        })
      );
      store.ingestCrossing(
        makeCrossing(2, 2, 1, 3_500_000, { isStartFinish: false, estimatedSpeedMph: 39 })
      );
      store.ingestCrossing(
        makeCrossing(3, 1, 1, 6_500_000, { isStartFinish: true, estimatedSpeedMph: 45 })
      );
      store.ingestLap(
        {
          lapId: 1,
          slotIndex: 1,
          callsign: "OneEye",
          lapNumber: 1,
          lapTimeSec: 5.5,
          deltaToBest: 0,
          sectors: [],
          completedAtUs: 6_500_000,
          isBestLap: true,
        },
        []
      );
      // T1 on Lap 2 (8.8s), Finish Lap 2 at H1 (11.5s), then T1 on in-progress Lap 3 (13.2s)
      store.ingestCrossing(
        makeCrossing(4, 2, 1, 8_800_000, { isStartFinish: false, estimatedSpeedMph: 41 })
      );
      store.ingestCrossing(
        makeCrossing(5, 1, 1, 11_500_000, { isStartFinish: true, estimatedSpeedMph: 46 })
      );
      store.ingestLap(
        {
          lapId: 2,
          slotIndex: 1,
          callsign: "OneEye",
          lapNumber: 2,
          lapTimeSec: 5.0,
          deltaToBest: -0.5,
          sectors: [],
          completedAtUs: 11_500_000,
          isBestLap: true,
        },
        []
      );
      store.ingestCrossing(
        makeCrossing(6, 2, 1, 13_200_000, { isStartFinish: false, estimatedSpeedMph: 44 })
      );

      // Select timer H1: shows dual-sided Start/Finish labels with previous lap on left (H1 · L1, H1 · L2)
      // and concise next-lap L-number on right (L2, L3) without repeating the timer name!
      drawnTexts.length = 0;
      root.querySelector<HTMLButtonElement>('[data-gate-chip="1"]')!.click();
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      expect(drawnTexts).toContain("H1 · L1"); // right of 1.0s start + left of 6.5s finish
      expect(drawnTexts).toContain("L2"); // right of 6.5s finish (next lap without repeating H1)
      expect(drawnTexts).toContain("H1 · L2"); // left of 11.5s finish
      expect(drawnTexts).toContain("L3"); // right of 11.5s finish (next lap without repeating H1)
      expect(drawnTexts).not.toContain("H1 · L3");
      expect(drawnTexts.filter((s) => s === "H1 · L1").length).toBe(
        drawnTexts.filter((s) => s === "L3").length * 2
      );
      expect(drawnTexts.some((s) => s.includes("mph"))).toBe(false);

      // Multi-pilot mode: shows "OneEye · H1 · L1" on the left and just "L2" on the right (never repeating "OneEye · H1" on the right!)
      drawnTexts.length = 0;
      chart.setMultiPilotSlots([1], true);
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      expect(drawnTexts).toContain("OneEye · H1 · L1");
      expect(drawnTexts).toContain("OneEye · H1 · L2");
      expect(drawnTexts).toContain("L2");
      expect(drawnTexts).toContain("L3");
      expect(drawnTexts).not.toContain("OneEye · H1 · L3");
      chart.setMultiPilotSlots(null, false);

      // Select timer T1: shows T1 · L1, T1 · L2, and in-progress T1 · L3 (never mph)
      drawnTexts.length = 0;
      root.querySelector<HTMLButtonElement>('[data-gate-chip="2"]')!.click();
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      expect(drawnTexts).toContain("T1 · L1");
      expect(drawnTexts).toContain("T1 · L2");
      expect(drawnTexts).toContain("T1 · L3");
      expect(drawnTexts.some((s) => s.includes("mph"))).toBe(false);
    } finally {
      CanvasRenderingContext2D.prototype.fillText = origFillText;
      chart.destroy();
    }
  });

  it("allows dragging a crossing line left or right when paused on a selected timer to adjust its timestamp", async () => {
    const store = makeStore({
      pilots: [makePilot(1, { callsign: "OneEye", enabled: true, channel: 7 })],
      gates: [
        makeGate(1, { role: "START_FINISH", trackOrder: 1, assignedTimerId: 1 }),
        makeGate(2, { role: "SECTOR_GATE", trackOrder: 2, assignedTimerId: 2 }),
      ],
      timers: [
        {
          timerId: 1,
          timerLabel: "H1",
          isHub: true,
          online: true,
          lastSeenAt: "2026-04-20T00:00:00Z",
          batteryMv: 4100,
          batteryPct: 90,
          noiseFloorDbm: -92,
        },
        {
          timerId: 2,
          timerLabel: "T1",
          isHub: false,
          online: true,
          lastSeenAt: "2026-04-20T00:00:00Z",
          batteryMv: 4100,
          batteryPct: 90,
          noiseFloorDbm: -92,
        },
      ],
    });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div style="width: 800px; height: 420px;"></div>`);
    const chart = new PilotRssiChart(root.firstElementChild as HTMLElement, store, api, {
      contextMode: "practice",
    });

    try {
      for (let t = 1_000_000; t <= 15_000_000; t += 100_000) {
        const dbm = Math.abs(t - 8_500_000) <= 300_000 ? -52 : -82;
        store.ingestTelemetry({ timerId: 1, seqNum: 1, timestampUs: t, rssi: [-82] });
        store.ingestTelemetry({ timerId: 2, seqNum: 1, timestampUs: t, rssi: [dbm] });
      }
      store.ingestCrossing(makeCrossing(10, 1, 1, 3_000_000, { isStartFinish: true, startedLap: true }));
      // Premature T1 crossing at 6.5s (real peak is at 8.5s), lap finishes at 12.0s
      store.ingestCrossing(makeCrossing(11, 2, 1, 6_500_000, { isStartFinish: false, peakRssiDbm: -71 }));
      store.ingestCrossing(makeCrossing(12, 1, 1, 12_000_000, { isStartFinish: true }));
      store.ingestLap(
        {
          lapId: 1,
          slotIndex: 1,
          callsign: "OneEye",
          lapNumber: 1,
          lapTimeSec: 9.0,
          deltaToBest: 0,
          sectors: [],
          completedAtUs: 12_000_000,
          isBestLap: true,
        },
        []
      );

      // Select timer T1 and pause the chart: locked by default so scrolling never snags lines!
      root.querySelector<HTMLButtonElement>('[data-gate-chip="2"]')!.click();
      root.querySelector<HTMLButtonElement>('[data-act="live"]')!.click();
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));

      const hostEl = root.querySelector<HTMLElement>('[data-slot="chart"]')!;
      const lockBtn = root.querySelector<HTMLButtonElement>('[data-act="toggle-chart-lock"]')!;
      const addBtn = root.querySelector<HTMLButtonElement>('[data-act="add-crossing"]')!;
      expect(lockBtn).not.toBeNull();
      expect(lockBtn.classList.contains("is-locked")).toBe(true);
      expect(addBtn.disabled).toBe(true);

      const rect = hostEl.getBoundingClientRect();
      // Compute pixel X of 6.5s inside the 15s window ending at 15.0s:
      // padL = 46, padR = 16 => plotW = rect.width - 62
      const plotW = rect.width - 46 - 16;
      const lineX = 46 + ((6_500_000 - 0) / 15_000_000) * plotW;
      const targetX = 46 + ((8_500_000 - 0) / 15_000_000) * plotW;
      const midY = rect.height * 0.5;

      // While locked by default, hovering over the crossing line does NOT activate `is-over-crossing`
      hostEl.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: rect.left + lineX,
          clientY: rect.top + midY,
          pointerId: 1,
          pointerType: "mouse",
        })
      );
      expect(hostEl.classList.contains("is-over-crossing")).toBe(false);

      // Unlock chart lines via the top-right lock toggle button
      lockBtn.click();
      expect(lockBtn.classList.contains("is-unlocked")).toBe(true);
      expect(addBtn.disabled).toBe(false);
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));

      // Hover over the crossing line -> cursor class `is-over-crossing` activates
      hostEl.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: rect.left + lineX,
          clientY: rect.top + midY,
          pointerId: 1,
          pointerType: "mouse",
        })
      );
      expect(hostEl.classList.contains("is-over-crossing")).toBe(true);

      // Drag crossing 11 from 6.5s rightward onto the 8.5s peak
      hostEl.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: rect.left + lineX,
          clientY: rect.top + midY,
          pointerId: 1,
          pointerType: "mouse",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: rect.left + targetX,
          clientY: rect.top + midY,
          pointerId: 1,
          pointerType: "mouse",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          button: 0,
          clientX: rect.left + targetX,
          clientY: rect.top + midY,
          pointerId: 1,
          pointerType: "mouse",
        })
      );
      await flushMicrotasks();

      const adjCall = calls.find((c) => c.method === "adjustCrossing");
      expect(adjCall).toBeDefined();
      expect(adjCall!.args[0]).toBe(11);
      const savedTs = adjCall!.args[1] as number;
      expect(Math.abs(savedTs - 8_500_000) < 100_000).toBe(true);
      expect(adjCall!.args[2]).toBe(-52);
      expect(root.querySelector('[data-slot="calib"]')!.textContent).toContain("Adjusted T1 · L1");

      // Click `+` add-crossing button while T1 is focused -> arms click-to-place pointer mode for T1 (gateId=2)
      addBtn.click();
      expect(hostEl.classList.contains("is-placing-crossing")).toBe(true);
      const focusedClickX = rect.left + 46 + plotW * 0.5;
      hostEl.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: focusedClickX,
          clientY: rect.top + midY,
          pointerId: 9,
          pointerType: "mouse",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          button: 0,
          clientX: focusedClickX,
          clientY: rect.top + midY,
          pointerId: 9,
          pointerType: "mouse",
        })
      );
      await flushMicrotasks();
      const addCall = calls.find((c) => c.method === "addCrossing");
      expect(addCall).toBeDefined();
      expect(addCall!.args[0]).toBe(2);
      expect(addCall!.args[1]).toBe(1);
      expect(hostEl.classList.contains("is-placing-crossing")).toBe(false);

      // Delete crossing 11 via the `×` button on the right end of its top pill handle
      const boxes = (chart as unknown as { crossingBoxes: Array<{ eventId: number; delX: number; delW: number; pillY: number }> }).crossingBoxes;
      const box11 = boxes.find((b) => b.eventId === 11);
      expect(box11).toBeDefined();
      const delClickX = rect.left + box11!.delX + box11!.delW * 0.5;
      const delClickY = rect.top + box11!.pillY + 9;
      hostEl.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: delClickX,
          clientY: delClickY,
          pointerId: 2,
          pointerType: "mouse",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          button: 0,
          clientX: delClickX,
          clientY: delClickY,
          pointerId: 2,
          pointerType: "mouse",
        })
      );
      await flushMicrotasks();
      const delCall = calls.find((c) => c.method === "deleteCrossing");
      expect(delCall).toBeDefined();
      expect(delCall!.args[0]).toBe(11);

      // Multi-timer checkbox toggle: checking H1 (gateId=1) while T1 (gateId=2) is already checked
      // checks all 2 of 2 timers on the track -> normalizes to All timers with both checkboxes checked!
      const checkH1 = root.querySelector<HTMLElement>('[data-gate-check="1"]')!;
      checkH1.click();
      expect(root.querySelector('[data-gate-check="1"]')!.getAttribute("aria-checked")).toBe("true");
      expect(root.querySelector('[data-gate-check="2"]')!.getAttribute("aria-checked")).toBe("true");
      expect(root.querySelector('[data-focus="all"]')!.classList.contains("is-focus")).toBe(true);

      // Clicking checkH1 again while on All timers unselects H1 from the list, leaving only T1 checked!
      root.querySelector<HTMLElement>('[data-gate-check="1"]')!.click();
      expect(root.querySelector('[data-gate-check="1"]')!.getAttribute("aria-checked")).toBe("false");
      expect(root.querySelector('[data-gate-check="2"]')!.getAttribute("aria-checked")).toBe("true");

      // Solo T1 and verify live on-the-fly red invalidation when dragging a 2nd T1 crossing inside minLapSec
      root.querySelector<HTMLButtonElement>('[data-gate-chip="2"]')!.click();
      store.ingestCrossing(makeCrossing(15, 2, 1, 13_000_000, { isStartFinish: false, peakRssiDbm: -55 }));
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));

      const line15X = 46 + ((13_000_000 - 0) / 15_000_000) * plotW;
      const tooCloseX = 46 + ((9_200_000 - 0) / 15_000_000) * plotW;
      hostEl.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: rect.left + line15X,
          clientY: rect.top + midY,
          pointerId: 3,
          pointerType: "mouse",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: rect.left + tooCloseX,
          clientY: rect.top + midY,
          pointerId: 3,
          pointerType: "mouse",
        })
      );
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      const liveBoxes = (chart as unknown as { crossingBoxes: Array<{ eventId: number; counted: boolean; title: string; pillY: number }> }).crossingBoxes;
      const box15DuringDrag = liveBoxes.find((b) => b.eventId === 15);
      expect(box15DuringDrag).toBeDefined();
      expect(box15DuringDrag!.counted).toBe(false);
      expect(box15DuringDrag!.title).toBe("T1-SHORT");
      expect(box15DuringDrag!.pillY > midY).toBe(true);
      expect(root.querySelector(".scope-toolbar [data-slot='chart-actions']")).not.toBeNull();
      hostEl.dispatchEvent(
        new PointerEvent("pointercancel", {
          bubbles: true,
          pointerId: 3,
          pointerType: "mouse",
        })
      );

      // Swiping directly on the Enter threshold horizontal line inside the plot must NOT grab Enter/Exit;
      // only dragging the right-side threshold handle pill moves thresholds!
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      const tags = (chart as unknown as { tags: Array<{ gateId: number; kind: "enter" | "exit"; x: number; y: number; w: number; lineY: number }> }).tags;
      const enterTag = tags.find((t) => t.gateId === 2 && t.kind === "enter");
      expect(enterTag).toBeDefined();
      const setThrCallsBefore = calls.filter((c) => c.method === "setGateThresholds").length;
      const plotSafeX = 110; // Well inside the plot, away from crossing lines and right-side pill handles
      hostEl.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: rect.left + plotSafeX,
          clientY: rect.top + enterTag!.lineY,
          pointerId: 4,
          pointerType: "touch",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: rect.left + plotSafeX - 40,
          clientY: rect.top + enterTag!.lineY + 25,
          pointerId: 4,
          pointerType: "touch",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          clientX: rect.left + plotSafeX - 40,
          clientY: rect.top + enterTag!.lineY + 25,
          pointerId: 4,
          pointerType: "touch",
        })
      );
      await flushMicrotasks();
      expect(calls.filter((c) => c.method === "setGateThresholds").length).toBe(setThrCallsBefore);

      // Dragging the Enter handle pill box itself DOES adjust the threshold!
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      const updatedTags = (chart as unknown as { tags: Array<{ gateId: number; kind: "enter" | "exit"; x: number; y: number; w: number; lineY: number }> }).tags;
      const enterTagNow = updatedTags.find((t) => t.gateId === 2 && t.kind === "enter");
      expect(enterTagNow).toBeDefined();
      const handleCenterX = enterTagNow!.x + enterTagNow!.w * 0.5;
      const handleCenterY = enterTagNow!.y + 9;
      hostEl.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: rect.left + handleCenterX,
          clientY: rect.top + handleCenterY,
          pointerId: 5,
          pointerType: "touch",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          clientX: rect.left + handleCenterX,
          clientY: rect.top + handleCenterY + 24,
          pointerId: 5,
          pointerType: "touch",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          clientX: rect.left + handleCenterX,
          clientY: rect.top + handleCenterY + 24,
          pointerId: 5,
          pointerType: "touch",
        })
      );
      await flushMicrotasks();
      expect(calls.filter((c) => c.method === "setGateThresholds").length).toBe(setThrCallsBefore + 1);

      // Switch to "All timers" (`[data-focus="all"]`) while unlocked:
      // 1) Unified "All timers" Enter/Exit threshold tags ARE shown (`tags.length === 2` with `gateId === 0`),
      // 2) Filtered `Noise` / `Short lap` detections are omitted from the Signals chart (`shortBox === undefined`),
      // 3) Clicking `+` arms click-to-place mode and clicking on top of T1's trace adds a T1 crossing!
      root.querySelector<HTMLElement>('[data-focus="all"]')!.click();
      store.ingestFiltered({
        gateId: 2,
        slotIndex: 1,
        timestampUs: 4_200_000,
        peakRssiDbm: -61,
        reason: "MIN_LAP",
        detail: "Lap would be 2.1s",
      });
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));

      const allTimersTags = (chart as unknown as { tags: Array<{ gateId: number }> }).tags;
      expect(allTimersTags.length).toBe(2);
      expect(allTimersTags.every((t) => t.gateId === 0)).toBe(true);
      const overlayInAll = root.querySelector<HTMLElement>('[data-slot="chart-actions"]')!;
      expect(overlayInAll.hidden).toBe(false);

      const filtBoxes = (
        chart as unknown as {
          crossingBoxes: Array<{
            isFiltered?: boolean;
            gateId: number;
            origTsUs: number;
          }>;
        }
      ).crossingBoxes;
      const shortBox = filtBoxes.find((b) => b.isFiltered && b.gateId === 2 && b.origTsUs === 4_200_000);
      expect(shortBox).toBeUndefined();

      // Arm `+` in "All timers", reset pan to [0..15s] via dblclick, and click near the top of T1's 8.5s peak
      hostEl.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      // Pause at 15s again after reset if needed and arm `+`
      if (!root.querySelector<HTMLButtonElement>('[data-act="live"]')!.classList.contains("btn-ghost")) {
        root.querySelector<HTMLButtonElement>('[data-act="live"]')!.click();
      }
      await new Promise((r) => window.requestAnimationFrame(() => r(undefined)));
      const addCallsBefore = calls.filter((c) => c.method === "addCrossing").length;
      addBtn.click();
      expect(hostEl.classList.contains("is-placing-crossing")).toBe(true);
      const curEndUs = (chart as unknown as { viewEnd: () => number }).viewEnd();
      const curWinUs = (chart as unknown as { windowUs: number }).windowUs;
      const peakClickX = rect.left + 46 + ((8_500_000 - (curEndUs - curWinUs)) / curWinUs) * plotW;
      const peakClickY = rect.top + 28; // High in plot -> closest to T1's -52 dBm peak!
      hostEl.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: peakClickX,
          clientY: peakClickY,
          pointerId: 7,
          pointerType: "mouse",
        })
      );
      hostEl.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          button: 0,
          clientX: peakClickX,
          clientY: peakClickY,
          pointerId: 7,
          pointerType: "mouse",
        })
      );
      await flushMicrotasks();
      const addCallsAfter = calls.filter((c) => c.method === "addCrossing");
      expect(addCallsAfter.length).toBe(addCallsBefore + 1);
      const placedCall = addCallsAfter[addCallsAfter.length - 1];
      expect(placedCall.args[0]).toBe(2); // T1!
      expect(placedCall.args[1]).toBe(1);
      expect(hostEl.classList.contains("is-placing-crossing")).toBe(false);
    } finally {
      chart.destroy();
    }
  });
});

describe("widgets/BracketDiagram & FormatDiagram", () => {
  it("computes status badges, emergency-stop ongoing guard, portal IDs, and connection pill labels accurately", () => {
    expect(heatStateBadge("finished")).toEqual({ label: "Review", cls: "is-review" });
    expect(heatStateBadge("paused")).toEqual({ label: "Paused", cls: "is-paused" });
    expect(heatStateBadge("aborted")).toEqual({ label: "Stopped", cls: "is-stopped" });
    expect(heatStateBadge("running", false)).toEqual({ label: "Racing", cls: "is-live" });
    expect(heatStateBadge("running", true)).toEqual({ label: "Overtime", cls: "is-warn" });

    expect(raceLifecycleBadge("draft")).toEqual({ label: "Setup", cls: "is-ready" });
    expect(raceLifecycleBadge("active")).toEqual({ label: "Active", cls: "is-live" });
    expect(raceLifecycleBadge("paused")).toEqual({ label: "Paused", cls: "is-paused" });

    // Emergency-stopped race is NOT considered ongoing for preemption prompts
    const activeRace = makeRaceState({ lifecycle: "active", emergencyStopped: false });
    expect(isRaceOngoing(activeRace)).toBe(true);
    expect(isRaceOngoing({ ...activeRace, emergencyStopped: true })).toBe(false);

    expect(ordinal(1)).toBe("1st");
    expect(ordinal(2)).toBe("2nd");
    expect(ordinal(3)).toBe("3rd");
    expect(ordinal(11)).toBe("11th");
    expect(ordinal(22)).toBe("22nd");
    expect(clampZoom(0.05)).toBe(0.22);
    expect(clampZoom(4.5)).toBe(2);
    expect(formatShortSec(0)).toBe("—");
    expect(formatShortSec(12.345)).toBe("12.35s");
    expect(formatStageLabel("points_mains")).toBe("Points / A-B-C Mains");
    expect(isChaseHeatId("S2-CTA-3")).toBe(true);
    expect(isHeatUnstarted("staged")).toBe(true);
    expect(isHeatCompletedOrRunning({ state: "confirmed", note: "Auto-advance (bye)" })).toBe(false);
    expect(isHeatCompletedOrRunning({ state: "confirmed" })).toBe(true);

    expect(isHandoffOutRoundId(STAGE1_HANDOFF_OUT_ID)).toBe(true);
    expect(isHandoffOutRoundId(stageHandoffOutId(3))).toBe(true);
    expect(isHandoffInRoundId(STAGE2_HANDOFF_IN_ID)).toBe(true);
    expect(isHandoffInRoundId(stageHandoffInId(3))).toBe(true);
    expect(isPilotsInRoundId(STAGE1_PILOTS_IN_ID)).toBe(true);
    expect(isPilotsInRoundId(stagePilotsInId(2))).toBe(true);
    expect(isHandoffPortalRound("stage2-seeds-in")).toBe(true);

    expect(
      formatWirePillLabel({
        id: "w1",
        stageIndex: 1,
        fromRoundId: STAGE1_PILOTS_IN_ID,
        toRoundId: "r-1",
        mode: "pilots_in",
        count: 0,
        distribution: "snake",
      })
    ).toBe("Pilots Roster · Snake");

    expect(
      formatStageConnectionLabel(
        {
          id: "sc-1",
          fromStageId: "stage-1",
          toStageId: "stage-2",
          fromStageIndex: 1,
          toStageIndex: 2,
          mode: "seed_range",
          count: 4,
          seedStart: 5,
          seedEnd: 8,
        },
        16
      )
    ).toContain("5");
  });

  it("places channel-change indicator (.bkt-ch-delta) AFTER .bkt-name so pilot colored dots stay aligned", () => {
    const race = makeRaceState({
      lifecycle: "active",
      rounds: [makeRound("r-1", { stageIndex: 1, title: "Round 1" })],
      heats: [
        makeHeat("W1-H1", {
          roundId: "r-1",
          stageIndex: 1,
          seats: [
            makeSeat(0, 1, { callsign: "Maverick", channelChanged: true }),
            makeSeat(1, 2, { callsign: "Iceman", channelChanged: false }),
          ],
        }),
      ],
    });
    const ui = createDefaultBracketEditorUiState(() => {});
    const root = mountHtml(
      `<div data-rc-viewport>${renderBracketMarkup(race, {
        activeHeatId: "W1-H1",
        stageFilter: 1,
        editable: true,
        canvas: true,
        editorUi: ui,
      })}</div>`
    );

    const seats = root.querySelectorAll<HTMLElement>(".bkt-card .bkt-seat");
    expect(seats.length).toBeGreaterThanOrEqual(2);

    const changedSeat = seats[0];
    const seatChildren = Array.from(changedSeat.children);
    const dotIdx = seatChildren.findIndex((el) => el.classList.contains("dot"));
    const nameWrapIdx = seatChildren.findIndex((el) => el.classList.contains("bkt-name-wrap"));
    expect(dotIdx).toBeGreaterThanOrEqual(0);
    expect(nameWrapIdx).toBe(dotIdx + 1);
    // Ensure no channel-change badge appears before .dot
    expect(
      seatChildren
        .slice(0, dotIdx + 1)
        .some((el) => el.classList.contains("bkt-ch-delta") || el.classList.contains("bkt-ch-warn"))
    ).toBe(false);

    const nameWrap = changedSeat.querySelector<HTMLElement>(".bkt-name-wrap")!;
    expect(nameWrap).not.toBeNull();
    const children = Array.from(nameWrap.children);
    expect(children[0]?.classList.contains("bkt-name")).toBe(true);
    expect(children[1]?.classList.contains("bkt-ch-delta")).toBe(true);
    expect(children[1]?.querySelector("svg")).not.toBeNull();
  });

  it("exposes Simulation speed (1x / 5x / 20x) inside DataSourceCard when simulation is active", () => {
    const store = makeStore({ simulatorRunning: true });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div id="ds-host"></div>`);
    const card = new DataSourceCard(root.querySelector("#ds-host")!, store, api);

    try {
      const speedBtns = root.querySelectorAll<HTMLButtonElement>("[data-sim-speed]");
      expect(speedBtns).toHaveLength(3);
      root.querySelector<HTMLButtonElement>("[data-sim-speed='20']")!.click();
      expect(calls.some((c) => c.method === "setSimSpeed" && c.args[0] === 20)).toBe(true);
    } finally {
      card.destroy();
    }
  });

  it("locks panels and nodes in place while still allowing canvas panning and wheel zoom when locked", () => {
    const race = makeRaceState({
      lifecycle: "draft",
      rounds: [makeRound("r-1", { stageIndex: 1 })],
      heats: [makeHeat("W1-H1", { roundId: "r-1", stageIndex: 1 })],
    });
    const store = makeStore({ raceState: race });
    const { api } = makeMockApiClient(store);
    const ui = createDefaultBracketEditorUiState(() => {});
    const onContextAdd = fn<[number, number, number, number, boolean]>();
    const onPanelMoved = fn<[string, number, number]>();
    ui.onBoardContextAddMenu = onContextAdd;
    ui.onPanelMoved = onPanelMoved;
    ui.nodesLocked = true;
    ui.panX = 0;
    ui.panY = 0;
    ui.zoom = 1;

    const root = mountHtml(
      `<div class="races-canvas tool-pan is-nodes-locked" data-rc-viewport style="width:900px;height:600px">
        <div data-rc-world>
          <section class="rc-canvas-panel" data-canvas-panel="cockpit" data-pos-x="40" data-pos-y="50">
            <header class="rc-panel-header" data-panel-drag-handle>Race Control</header>
          </section>
          ${renderBracketMarkup(race, {
            activeHeatId: "W1-H1",
            stageFilter: 1,
            editable: true,
            canvas: true,
            editorUi: ui,
          })}
        </div>
      </div>`
    );
    const unbind = bindBracketDragAndDrop(root, api, () => race, ui);

    try {
      const viewport = root.querySelector<HTMLElement>("[data-rc-viewport]")!;
      const panelHandle = root.querySelector<HTMLElement>("[data-panel-drag-handle]")!;

      // 1. While locked: dragging a panel header does NOT move the panel
      panelHandle.dispatchEvent(
        new PointerEvent("pointerdown", { button: 0, pointerId: 1, clientX: 80, clientY: 60, bubbles: true, cancelable: true })
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 1, clientX: 160, clientY: 120, bubbles: true })
      );
      window.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 1, clientX: 160, clientY: 120, bubbles: true })
      );
      expect(onPanelMoved.calls).toHaveLength(0);

      // 2. While locked: dragging empty canvas background DOES pan the canvas!
      viewport.dispatchEvent(
        new PointerEvent("pointerdown", { button: 0, pointerId: 2, clientX: 400, clientY: 350, bubbles: true, cancelable: true })
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 2, clientX: 465, clientY: 395, bubbles: true })
      );
      window.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 2, clientX: 465, clientY: 395, bubbles: true })
      );
      expect(ui.panX).toBe(65);
      expect(ui.panY).toBe(45);

      // 3. While locked: wheel zoom works, while right-click context add menu stays suppressed
      viewport.dispatchEvent(
        new WheelEvent("wheel", { deltaY: -120, clientX: 250, clientY: 200, bubbles: true, cancelable: true })
      );
      expect(ui.zoom).toBeGreaterThan(1);

      viewport.dispatchEvent(
        new MouseEvent("contextmenu", { clientX: 300, clientY: 220, bubbles: true, cancelable: true })
      );
      expect(onContextAdd.calls).toHaveLength(0);

      // 4. Unlock panels/nodes -> panel dragging and right-click context add menu now work
      ui.nodesLocked = false;
      panelHandle.dispatchEvent(
        new PointerEvent("pointerdown", { button: 0, pointerId: 3, clientX: 80, clientY: 60, bubbles: true, cancelable: true })
      );
      window.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 3, clientX: 140, clientY: 110, bubbles: true })
      );
      window.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 3, clientX: 140, clientY: 110, bubbles: true })
      );
      expect(onPanelMoved.calls).toHaveLength(1);
      expect(onPanelMoved.calls[0]?.[0]).toBe("cockpit");

      viewport.dispatchEvent(
        new MouseEvent("contextmenu", { clientX: 300, clientY: 220, bubbles: true, cancelable: true })
      );
      expect(onContextAdd.calls).toHaveLength(1);
    } finally {
      unbind();
    }
  });

  it("renders multi-stage FormatDiagram cards, root-stage detection, and spawn coordinate suggestions", () => {
    const race = makeRaceState({
      lifecycle: "draft",
      roster: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => makeEventPilot(i)),
      stages: [
        makeStage(1, { id: "stage-1", title: "Qualifier", format: "qualifying", status: "active" }),
        makeStage(2, { id: "stage-2", title: "Championship Finals", format: "double_elimination", status: "pending" }),
      ],
      stageConnections: [
        {
          id: "sc-1",
          fromStageId: "stage-1",
          toStageId: "stage-2",
          fromStageIndex: 1,
          toStageIndex: 2,
          mode: "top",
          count: 8,
        },
      ],
    });
    expect(isRootStage(race, 1)).toBe(true);
    expect(isRootStage(race, 2)).toBe(false);
    expect(getPresentStageIndices(race)).toEqual([1, 2]);

    const ui = createDefaultBracketEditorUiState(() => {});
    const spawn = suggestNewStageSpawnPosition(race, ui);
    expect(spawn.x).toBeGreaterThan(500);

    const html = renderFormatMarkup(race, { editable: true, editorUi: ui });
    const root = mountHtml(html);
    const stageCards = root.querySelectorAll("[data-stage-node]");
    expect(stageCards).toHaveLength(2);
    expect(root.textContent).toContain("Qualifier");
    expect(root.textContent).toContain("Championship Finals");
  });

  it("preserves .lap-ed-table-wrap scrollTop across crossing edits and avoids rebuilding table DOM on live RSSI ticks", () => {
    const startToneUs = 1_000_000;
    const baseCrossings = Array.from({ length: 12 }, (_, idx) => ({
      crossingId: 100 + idx,
      timestampUs: startToneUs + (idx + 1) * 8_000_000,
      peakRssiDbm: -46 - idx,
      invalidated: false,
      manual: idx === 11,
    }));
    const buildRace = (opts: { invThird?: boolean; traceSamples?: number }) => {
      const crossings = baseCrossings.map((c, idx) =>
        idx === 2 && opts.invThird ? { ...c, invalidated: true } : c
      );
      const rssiTrace = Array.from({ length: opts.traceSamples ?? 4 }, (_, i) => ({
        t: i * 1000,
        r: -65 + (i % 5),
      }));
      const heat = makeHeat("Q1-H1", {
        id: "Q1-H1",
        title: "Qualifying Heat 1",
        state: "running",
        targetLaps: 6,
        startMode: "heads_up",
        startToneUs,
        elapsedSec: (opts.traceSamples ?? 4) * 1.0,
        seats: [
          makeSeat(0, 1, {
            callsign: "ALPHA",
            lapsCompleted: opts.invThird ? 6 : 7,
            totalTimeSec: 56.0,
            bestLapSec: 8.0,
            holeshotSec: 8.0,
            crossings,
            rssiTrace,
          }),
          makeSeat(1, 2, {
            callsign: "BRAVO",
            lapsCompleted: 2,
            totalTimeSec: 18.5,
            bestLapSec: 8.5,
            holeshotSec: 1.5,
            crossings: baseCrossings.slice(0, 3),
          }),
        ],
      });
      return makeRaceState({
        raceId: "race-scroll",
        lifecycle: "active",
        generated: true,
        activeHeatId: "Q1-H1",
        heats: [heat],
      });
    };

    const r0 = buildRace({ invThird: false, traceSamples: 4 });
    const store = makeStore({
      nodes: [makeGate(1, { role: "START_FINISH" })],
      raceState: r0,
      eventState: { initialized: true, activeRaceId: "race-scroll", races: [r0] },
    });
    const { api } = makeMockApiClient(store);

    openHeatLapEditorModal(store, api, "Q1-H1", 1, "race-scroll");
    try {
      const backdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
      expect(backdrop).not.toBeNull();
      const firstTableWrap = backdrop.querySelector<HTMLElement>(".lap-ed-table-wrap")!;
      expect(firstTableWrap).not.toBeNull();
      firstTableWrap.scrollTop = 94;
      const targetScroll = firstTableWrap.scrollTop;
      expect(targetScroll).toBeGreaterThan(40);

      // 1. Live RSSI sample arrives (without crossing/table changes):
      // table DOM node is NOT replaced at all and scrollTop stays at targetScroll!
      const rTrace = buildRace({ invThird: false, traceSamples: 9 });
      store.hydrate({
        serverTimestampUs: store.serverTimestampUs + 200_000,
        timingHardwareMode: store.timingHardwareMode,
        pilots: store.pilots,
        gates: store.nodes,
        timers: store.timers,
        laps: store.laps,
        crossings: store.crossings,
        filtered: store.filtered,
        summaries: store.summaries,
        rules: store.rules,
        simulatorRunning: store.simulatorRunning,
        raceArmed: store.raceArmed,
        laprfEmulatorStatus: store.laprfEmulator,
        raceState: rTrace,
        eventState: { initialized: true, activeRaceId: "race-scroll", races: [rTrace] },
        practiceState: store.practiceState,
      });
      const afterTraceWrap = backdrop.querySelector<HTMLElement>(".lap-ed-table-wrap")!;
      expect(afterTraceWrap).toBe(firstTableWrap);
      expect(afterTraceWrap.scrollTop).toBe(targetScroll);

      // 2. Crossing edit arrives (tableSig changes -> full modal re-render):
      // scrollTop is preserved at targetScroll!
      const rEdited = buildRace({ invThird: true, traceSamples: 9 });
      store.hydrate({
        serverTimestampUs: store.serverTimestampUs + 400_000,
        timingHardwareMode: store.timingHardwareMode,
        pilots: store.pilots,
        gates: store.nodes,
        timers: store.timers,
        laps: store.laps,
        crossings: store.crossings,
        filtered: store.filtered,
        summaries: store.summaries,
        rules: store.rules,
        simulatorRunning: store.simulatorRunning,
        raceArmed: store.raceArmed,
        laprfEmulatorStatus: store.laprfEmulator,
        raceState: rEdited,
        eventState: { initialized: true, activeRaceId: "race-scroll", races: [rEdited] },
        practiceState: store.practiceState,
      });
      const afterEditWrap = backdrop.querySelector<HTMLElement>(".lap-ed-table-wrap")!;
      expect(afterEditWrap.scrollTop).toBe(targetScroll);
      expect(afterEditWrap.querySelectorAll("tr.is-invalid-row")).toHaveLength(1);

      // 3. Re-opening for another pilot resets scrollTop to 0 cleanly
      openHeatLapEditorModal(store, api, "Q1-H1", 2, "race-scroll");
      const switchedBackdrop = document.querySelector<HTMLElement>(".slaprf-modal-backdrop")!;
      const switchedWrap = switchedBackdrop.querySelector<HTMLElement>(".lap-ed-table-wrap")!;
      expect(switchedWrap.scrollTop).toBe(0);
    } finally {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
  });

  it("renders delete button on ZippyQ and Open Qualifier round nodes and skips confirmation when unconnected and empty", () => {
    const race = makeRaceState({
      lifecycle: "draft",
      generated: true,
      activeStageIndex: 1,
      roster: [1, 2, 3, 4].map((i) => makeEventPilot(i)),
      stages: [
        makeStage(1, { id: "stage-1", title: "ZippyQ Qualifier", format: "open_qualifier", status: "active" }),
      ],
      rounds: [
        {
          id: "stage1-open-qual",
          stageIndex: 1,
          round: 1,
          column: 1,
          bracketLane: "open_qual",
          title: "ZippyQ Round 1",
          stageFormat: "open_qualifier",
          startMode: "staggered",
          targetLaps: 0,
          timeLimitSec: 120,
          seedSource: "all_active_pilots",
        },
        {
          id: "rnd-zippy-2",
          stageIndex: 1,
          round: 2,
          column: 2,
          bracketLane: "qualifying",
          title: "ZippyQ Round 2",
          stageFormat: "open_qualifier",
          startMode: "staggered",
          targetLaps: 0,
          timeLimitSec: 120,
          seedSource: "empty",
        },
      ],
      heats: [],
      connections: [],
    });

    const ui = createDefaultBracketEditorUiState(() => {});
    const html = renderBracketMarkup(race, {
      editable: true,
      canvas: true,
      stageFilter: 1,
      editorUi: ui,
    });
    const root = mountHtml(html);

    const zq1Btn = root.querySelector<HTMLButtonElement>(
      "[data-round-node='stage1-open-qual'] .bkt-node-delete-btn[data-bkt-action='delete_round']"
    );
    const zq2Btn = root.querySelector<HTMLButtonElement>(
      "[data-round-node='rnd-zippy-2'] .bkt-node-delete-btn[data-bkt-action='delete_round']"
    );
    expect(zq1Btn).not.toBeNull();
    expect(zq2Btn).not.toBeNull();
    expect(zq1Btn!.disabled).toBe(false);
    expect(zq2Btn!.disabled).toBe(false);

    // Quick-glance max heats pills render on a single row: ∞, 2, 3, More
    const pills = Array.from(
      root.querySelectorAll<HTMLButtonElement>("[data-round-node='stage1-open-qual'] .races-preset-pills button")
    ).map((b) => b.textContent?.trim());
    expect(pills).toEqual(["∞", "2", "3", "More"]);

    // Unconnected empty ZippyQ rounds delete immediately; adding a connection prompts confirmation
    expect(roundNeedsDeleteConfirmation(race, "rnd-zippy-2")).toBe(false);
    expect(roundNeedsDeleteConfirmation(race, "stage1-open-qual")).toBe(false);
    race.connections = [
      {
        id: "conn-zq1-zq2",
        stageIndex: 1,
        fromRoundId: "stage1-open-qual",
        toRoundId: "rnd-zippy-2",
        mode: "all_pilots",
        count: 0,
      },
    ];
    expect(roundNeedsDeleteConfirmation(race, "stage1-open-qual")).toBe(true);

    // Deleting all rounds leaves a clean empty custom stage canvas without .rc-empty-floater
    const emptyCustomRace = makeRaceState({
      lifecycle: "draft",
      generated: true,
      activeStageIndex: 1,
      roster: [1, 2, 3, 4].map((i) => makeEventPilot(i)),
      stages: [
        makeStage(1, { id: "stage-1", title: "Custom Stage 1", format: "custom", customized: true, status: "active" }),
      ],
      rounds: [],
      heats: [],
      connections: [],
    });
    const emptyCanvasRoot = mountHtml(
      renderBracketMarkup(emptyCustomRace, {
        editable: true,
        canvas: true,
        stageFilter: 1,
        editorUi: ui,
      })
    );
    expect(emptyCanvasRoot.querySelector(".rc-empty-floater")).toBeNull();
    expect(emptyCanvasRoot.querySelector("[data-round-node='stage1-pilots-in']")).not.toBeNull();

    const emptyFormatRoot = mountHtml(renderFormatMarkup(emptyCustomRace, { editable: true, editorUi: ui }));
    expect(emptyFormatRoot.textContent).toContain("Custom Stage 1");
    expect(emptyFormatRoot.textContent).toContain("Empty custom stage");
  });

  it("renders Practice RSSI Review waveforms for non-contiguous pilot slots and after global pilot roster replacement", async () => {
    const store = makeStore();
    const gate1 = makeGate(1, { name: "H1", timerLabel: "H1", role: "START_FINISH", trackOrder: 0 });
    const lapStartUs = 10_000_000;
    const lapEndUs = 25_000_000;

    // Build 80 frames across [9s .. 26s] where OneEye (slotIndex=9) sits at rssi[3]
    // while current global store.pilots only has 3 unrelated pilots [slot 10, 11, 12] at indices 0..2!
    const frames = [];
    for (let i = 0; i <= 85; i++) {
      const tsUs = 9_000_000 + i * 200_000;
      const distStart = Math.abs(tsUs - lapStartUs);
      const distEnd = Math.abs(tsUs - lapEndUs);
      const peak =
        distStart <= 400_000 || distEnd <= 400_000 ? -42 : -91;
      frames.push({
        timerId: 1,
        seqNum: i + 1,
        timestampUs: tsUs,
        rssi: [-127, -127, -127, peak, -127, -127, -127, -127],
        batteryMv: 4100,
        noiseFloorDbm: -91,
      });
    }

    const histSession = {
      sessionId: "session-hist-9",
      name: "Field Session 1",
      tags: [],
      active: false,
      paused: false,
      createdAt: "2026-12-06T22:00:00Z",
      updatedAt: "2026-12-06T22:05:00Z",
      pilots: [
        {
          slotIndex: 9,
          callsign: "OneEye",
          color: "#ef4444",
          band: 1,
          channel: 7,
          frequencyMhz: 5880,
        },
      ],
      trackInitialized: true,
      trackSnapshot: [gate1],
      laps: [
        {
          lapId: 31,
          slotIndex: 9,
          callsign: "OneEye",
          lapNumber: 1,
          lapTimeSec: 15.0,
          deltaToBest: 0,
          sectors: [],
          completedAtUs: lapEndUs,
          isBestLap: true,
        },
      ],
      crossings: [
        makeCrossing(1, 9, 1, lapStartUs, { callsign: "OneEye", isStartFinish: true, startedLap: true, peakRssiDbm: -42 }),
        makeCrossing(2, 9, 1, lapEndUs, { callsign: "OneEye", isStartFinish: true, peakRssiDbm: -42 }),
      ],
      filtered: [],
      summaries: [],
      traceSampleCount: frames.length,
      traceDurationSec: 17,
    };

    store.hydrate(
      makeFullState({
        pilots: [
          makePilot(10, { callsign: "Alpha" }),
          makePilot(11, { callsign: "Bravo" }),
          makePilot(12, { callsign: "Charlie" }),
        ],
        gates: [gate1],
        practiceState: {
          initialized: true,
          activeSessionId: "",
          selectedSessionId: histSession.sessionId,
          sessions: [histSession],
        },
      })
    );

    const ensureCalls: Array<{ id: string; force: boolean }> = [];
    const mockApi = {
      ensurePracticeSessionTrace: async (sid: string, force = false) => {
        ensureCalls.push({ id: sid, force });
        store.setSessionTrace(sid, frames);
      },
      forScope: () => mockApi,
    } as unknown as import("../services/api_client").ApiClient;

    let strokeSegments = 0;
    const origLineTo = CanvasRenderingContext2D.prototype.lineTo;
    CanvasRenderingContext2D.prototype.lineTo = function (...args: [number, number]) {
      strokeSegments++;
      return origLineTo.apply(this, args);
    };

    try {
      openPracticeLapEditorModal(store, mockApi, histSession.sessionId, 9, {
        initialLapId: 31,
        focusStartUs: lapStartUs,
        focusEndUs: lapEndUs,
      });
      await flushMicrotasks();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      expect(ensureCalls.length).toBe(1);
      const backdrop = document.querySelector<HTMLElement>(".is-practice-signals-backdrop");
      expect(backdrop).not.toBeNull();
      expect(backdrop!.textContent).toContain("OneEye");
      expect(backdrop!.textContent).toContain("R7");
      const canvas = backdrop!.querySelector<HTMLCanvasElement>("canvas.surface-canvas");
      expect(canvas).not.toBeNull();
      expect(canvas!.height).toBeGreaterThan(150);
      expect(strokeSegments).toBeGreaterThan(20);
    } finally {
      CanvasRenderingContext2D.prototype.lineTo = origLineTo;
      closeActivePracticeLapEditorModal();
    }
  });

  it("arms click-to-place pointer mode on a 1-timer PracticeLapEditorModal and inserts a crossing between earlier laps instead of at current live time", async () => {
    const store = makeStore();
    const liveNowUs = 320_000_000; // Live session is 5+ minutes in, far past the 3-min live ring buffer
    const frames: import("../models/domain").TimerTelemetryFrame[] = [];
    for (let ts = 18_000_000; ts <= 52_000_000; ts += 100_000) {
      const dist = Math.abs(ts - 33_000_000) / 1_000_000;
      const rssi = dist < 1.2 ? -48 + dist * -25 : -88;
      frames.push({
        gateId: 1,
        timestampUs: ts,
        seqNum: (frames.length + 1) & 0xff,
        rssi: [Math.round(rssi)],
      });
    }

    const g1 = makeGate(1, { role: "START_FINISH", name: "H1", timerLabel: "H1", trackOrder: 0 });
    const activeSess = makePracticeSession("ps_single_timer_insert", {
      name: "Saturday Pack",
      createdAt: "2026-12-12T10:00:00Z",
      updatedAt: "2026-12-12T10:06:00Z",
      active: true,
      trackInitialized: true,
      trackSnapshot: [g1],
      pilots: [
        {
          slotIndex: 1,
          callsign: "MaxDax",
          band: 1,
          channel: 1,
          frequencyMhz: 5658,
          color: "#22d3ee",
        },
      ],
      laps: [
        makeLap(1, 1, 1, 10.0, { completedAtUs: 20_000_000, callsign: "MaxDax" }),
        // Merged 26s lap (missed pass at 33s) between L1 (20s) and L3 (59s)
        makeLap(2, 1, 2, 26.0, { completedAtUs: 46_000_000, callsign: "MaxDax" }),
        makeLap(3, 1, 3, 13.0, { completedAtUs: 59_000_000, callsign: "MaxDax" }),
      ],
      crossings: [
        makeCrossing(1, 1, 1, 10_000_000),
        makeCrossing(2, 1, 1, 20_000_000),
        makeCrossing(3, 1, 1, 46_000_000),
        makeCrossing(4, 1, 1, 59_000_000),
      ],
      summaries: [],
    });

    store.hydrate(
      makeFullState({
        serverTimestampUs: liveNowUs,
        pilots: [makePilot(1, { callsign: "MaxDax", channel: 1 })],
        gates: [g1],
        practiceState: {
          initialized: true,
          activeSessionId: activeSess.sessionId,
          selectedSessionId: activeSess.sessionId,
          sessions: [activeSess],
        },
      })
    );
    // Ingest a live frame at 320s so store.latestTimestampUs === 320_000_000
    store.ingestTelemetry([
      { gateId: 1, timestampUs: liveNowUs, seqNum: 1, rssi: [-90] },
    ]);

    const addCalls: Array<{ gateId: number; slotIndex: number; timestampUs: number }> = [];
    const mockApi = {
      ensurePracticeSessionTrace: async (sid: string) => {
        store.setSessionTrace(sid, frames);
      },
      addCrossing: async (gateId: number, slotIndex: number, timestampUs: number) => {
        addCalls.push({ gateId, slotIndex, timestampUs });
      },
      forScope: () => mockApi,
    } as unknown as import("../services/api_client").ApiClient;

    try {
      // Open on L3 (46s..59s), then step back with the `<` arrow to L2 (20s..46s)
      openPracticeLapEditorModal(store, mockApi, activeSess.sessionId, 1, {
        initialLapId: 3,
        focusStartUs: 46_000_000,
        focusEndUs: 59_000_000,
      });
      await flushMicrotasks();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

      const backdrop = document.querySelector<HTMLElement>(".is-practice-signals-backdrop")!;
      expect(backdrop).not.toBeNull();
      const prevBtn = backdrop.querySelector<HTMLButtonElement>('[data-act="prev-lap"]')!;
      prevBtn.click();
      await new Promise((r) => requestAnimationFrame(() => r(undefined)));
      expect(backdrop.textContent).toContain("L2");

      // Unlock crossing lines via lock icon at the top, then click `+`
      const lockBtn = backdrop.querySelector<HTMLButtonElement>('[data-act="toggle-chart-lock"]')!;
      const addBtn = backdrop.querySelector<HTMLButtonElement>('[data-act="add-crossing"]')!;
      lockBtn.click();
      expect(addBtn.disabled).toBe(false);

      addBtn.click();
      // Clicking `+` on a 1-timer track MUST arm pointer placement instead of auto-inserting
      expect(addCalls.length).toBe(0);
      const chartHost = backdrop.querySelector<HTMLElement>('[data-slot="chart"]')!;
      expect(chartHost.classList.contains("is-placing-crossing")).toBe(true);

      // Click with the pointer at the ~33s RSSI spike inside L2 (20s..46s, padded [18s..48s])
      const rect = chartHost.getBoundingClientRect();
      const clickX = rect.left + rect.width * 0.5;
      const clickY = rect.top + rect.height * 0.4;
      chartHost.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          button: 0,
          clientX: clickX,
          clientY: clickY,
          pointerId: 11,
          pointerType: "mouse",
        })
      );
      chartHost.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          button: 0,
          clientX: clickX,
          clientY: clickY,
          pointerId: 11,
          pointerType: "mouse",
        })
      );
      await flushMicrotasks();

      expect(addCalls.length).toBe(1);
      expect(addCalls[0].gateId).toBe(1);
      expect(addCalls[0].slotIndex).toBe(1);
      // Must insert around ~33s inside L2 (20s..46s), NEVER at live current time (320s)!
      expect(addCalls[0].timestampUs).toBeGreaterThan(20_000_000);
      expect(addCalls[0].timestampUs).toBeLessThan(46_000_000);
      expect(chartHost.classList.contains("is-placing-crossing")).toBe(false);
    } finally {
      closeActivePracticeLapEditorModal();
    }
  });
});
