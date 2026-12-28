import { Router } from "../core/router";
import { Sidebar } from "../layout/Sidebar";
import {
  encodeBasicAuth,
  isHttpsMixedContentTarget,
  splitEngineIOPayload,
} from "../services/rh_hardware_link";
import { enterThresholdAt, exitThresholdAt, rhThresholdAt } from "../state/selectors";
import { DebugView } from "../views/DebugView";
import { NetworkView } from "../views/NetworkView";
import { SimView } from "../views/SimView";
import { closeActiveLapEditorModal, openHeatLapEditorModal } from "../widgets/HeatLapEditorModal";
import { PilotSlotsEditor } from "../widgets/PilotSlotsEditor";
import { TrackEditor } from "../widgets/TrackEditor";
import {
  describe,
  expect,
  flushMicrotasks,
  it,
  makeDetectedTimer,
  makeFullState,
  makeGate,
  makeHeat,
  makeMockApiClient,
  makePilot,
  makeRaceState,
  makeSeat,
  makeStore,
  mountHtml,
} from "./harness";

describe("services/rh_hardware_link — Engine.IO v4 Payload Framing & Auth Helpers", () => {
  it("splits single and RS-delimited Engine.IO v4 HTTP-polling batches accurately", () => {
    expect(splitEngineIOPayload("")).toEqual([]);
    expect(splitEngineIOPayload("0{\"sid\":\"abc\"}")).toEqual(["0{\"sid\":\"abc\"}"]);
    expect(
      splitEngineIOPayload("40{\"sid\":\"sio1\"}\x1e42[\"version\",{\"major\":4}]\x1e2")
    ).toEqual(["40{\"sid\":\"sio1\"}", "42[\"version\",{\"major\":4}]", "2"]);
  });

  it("encodes RFC 7617 Basic Auth credentials and detects HTTPS mixed-content LAN targets", () => {
    expect(encodeBasicAuth("admin", "rotorhazard")).toBe(btoa("admin:rotorhazard"));
    expect(isHttpsMixedContentTarget("https:", "192.168.1.101")).toBe(true);
    expect(isHttpsMixedContentTarget("https:", "127.0.0.1")).toBe(false);
    expect(isHttpsMixedContentTarget("https:", "localhost")).toBe(false);
    expect(isHttpsMixedContentTarget("http:", "192.168.1.101")).toBe(false);
  });
});

describe("state/selectors — RotorHazard 0..255 Dual Threshold Resolution", () => {
  it("resolves pilot defaults (95/70), gate overrides, and enforces >= 4 hysteresis gap", () => {
    const store = makeStore({
      timingHardwareMode: "rotorhazard",
      pilots: [
        makePilot(1, { rhEnterThreshold: 110, rhExitThreshold: 80 }),
        makePilot(2, {}),
      ],
      gates: [
        makeGate(1, {
          assignedTimerId: 1,
          role: "START_FINISH",
          rhEnterThresholds: [140, 0],
          rhExitThresholds: [105, 0],
        }),
        makeGate(2, {
          assignedTimerId: 2,
          role: "SECTOR_GATE",
        }),
      ],
    });

    // Gate 1 overrides Pilot 1 to 140 / 105 (calibrated)
    const g1p1 = rhThresholdAt(store, 1, 1);
    expect(g1p1).toEqual({ enter: 140, exit: 105, enterCalibrated: true, exitCalibrated: true });
    expect(enterThresholdAt(store, 1, 1)).toEqual({ dbm: 140, calibrated: true });
    expect(exitThresholdAt(store, 1, 1)).toEqual({ dbm: 105, calibrated: true });

    // Gate 2 uses Pilot 1's own defaults (110 / 80, uncalibrated)
    expect(rhThresholdAt(store, 2, 1)).toEqual({
      enter: 110,
      exit: 80,
      enterCalibrated: false,
      exitCalibrated: false,
    });

    // Pilot 2 with unset fields falls back to RotorHazard defaults (95 / 70)
    expect(rhThresholdAt(store, 2, 2)).toEqual({
      enter: 95,
      exit: 70,
      enterCalibrated: false,
      exitCalibrated: false,
    });
  });
});

describe("widgets & views — RotorHazard UI & LapRF 8-Way Rename", () => {
  it("lists all 6 Timing Systems on NetworkView in exact order: SlapRF (USB), SlapRF (Bluetooth), LapRF 8-Way (Network), LapRF 8-Way (USB), RotorHazard (Network), RotorHazard (USB)", () => {
    const simStore = makeStore({
      simulatorRunning: true,
      timingHardwareMode: "slaprf",
    });
    const { api } = makeMockApiClient(simStore);
    const root = mountHtml(`<div id="td-host"></div>`);
    const netView = new NetworkView(root.querySelector("#td-host")!, simStore, api);

    try {
      let sel = root.querySelector<HTMLSelectElement>("select[data-field='network-hardware-mode']")!;
      expect(sel).not.toBeNull();
      const opts = Array.from(sel.querySelectorAll<HTMLOptionElement>("option"));
      expect(opts.map((o) => o.value)).toEqual([
        "slaprf",
        "slaprf_ble",
        "slaprf_wifi",
        "slaprf_net",
        "laprf",
        "laprf_usb",
        "rotorhazard",
        "rotorhazard_usb",
        "fpvgate",
        "fpvgate_usbnet",
        "fpvgate_usb",
      ]);
      expect(opts.map((o) => o.textContent?.trim())).toEqual([
        "SlapRF (USB)",
        "SlapRF (Bluetooth)",
        "SlapRF (Wi-Fi)",
        "SlapRF (Network)",
        "LapRF 8-Way (Network)",
        "LapRF 8-Way (USB)",
        "RotorHazard (Network)",
        "RotorHazard (USB)",
        "FPVGate (Network)",
        "FPVGate (USB Net)",
        "FPVGate (USB Serial)",
      ]);
      expect(opts[1].disabled).toBe(false);
      expect(opts[2].disabled).toBe(false);
      expect(opts[3].disabled).toBe(false);
      expect(opts[4].disabled).toBe(false);
      expect(opts[5].disabled).toBe(false);
      expect(opts[6].disabled).toBe(false);
      expect(opts[7].disabled).toBe(false);
      expect(opts[8].disabled).toBe(false);
      expect(opts[9].disabled).toBe(false);

      // When Simulation is OFF without a Go backend connected, external systems are gated cleanly
      const realStore = makeStore({
        simulatorRunning: false,
        timingHardwareMode: "slaprf",
      });
      const root2 = mountHtml(`<div id="td-host-real"></div>`);
      const netView2 = new NetworkView(root2.querySelector("#td-host-real")!, realStore, api);
      try {
        sel = root2.querySelector<HTMLSelectElement>("select[data-field='network-hardware-mode']")!;
        const bleOpt = sel.querySelector<HTMLOptionElement>("option[value='slaprf_ble']")!;
        const netOpt = sel.querySelector<HTMLOptionElement>("option[value='slaprf_net']")!;
        const laprfOpt = sel.querySelector<HTMLOptionElement>("option[value='laprf']")!;
        const laprfUsbOpt = sel.querySelector<HTMLOptionElement>("option[value='laprf_usb']")!;
        const rhOpt = sel.querySelector<HTMLOptionElement>("option[value='rotorhazard']")!;
        const rhUsbOpt = sel.querySelector<HTMLOptionElement>("option[value='rotorhazard_usb']")!;
        const fpvOpt = sel.querySelector<HTMLOptionElement>("option[value='fpvgate']")!;
        const fpvUsbNetOpt = sel.querySelector<HTMLOptionElement>("option[value='fpvgate_usbnet']")!;
        const fpvUsbOpt = sel.querySelector<HTMLOptionElement>("option[value='fpvgate_usb']")!;
        expect(bleOpt.disabled).toBe(true);
        expect(netOpt.disabled).toBe(true);
        expect(laprfOpt.disabled).toBe(true);
        expect(laprfUsbOpt.disabled).toBe(true);
        expect(rhOpt.disabled).toBe(true);
        expect(rhUsbOpt.disabled).toBe(true);
        expect(fpvOpt.disabled).toBe(true);
        expect(fpvUsbNetOpt.disabled).toBe(true);
        expect(fpvUsbOpt.disabled).toBe(true);
      } finally {
        netView2.destroy();
      }
    } finally {
      netView.destroy();
    }
  });

  it("renders multi-device RotorHazard Simulator, NetworkView, TrackEditor, and PilotSlotsEditor", async () => {
    const store = makeStore({
      simulatorRunning: true,
      timingHardwareMode: "rotorhazard",
      pilots: [
        makePilot(1, { callsign: "Vanover", channel: 1, rhEnterThreshold: 95, rhExitThreshold: 70 }),
        makePilot(2, { callsign: "MinChan", channel: 3, rhEnterThreshold: 105, rhExitThreshold: 78 }),
      ],
      gates: [makeGate(1, { assignedTimerId: 1, role: "START_FINISH", trackOrder: 0 })],
      timers: [
        makeDetectedTimer(1, {
          timerLabel: "R1",
          firmwareVersion: "RotorHazard",
          endpointAddr: "192.168.1.101:5000",
          online: true,
        }),
      ],
      simState: {
        running: true,
        speedMultiplier: 5,
        pilots: [],
        rotorhazardUnits: [
          {
            timerId: 1,
            label: "R1",
            hostIp: "192.168.1.101",
            port: 5000,
            nodeCount: 8,
            adminUser: "admin",
            adminPass: "rotorhazard",
            poweredOn: true,
            connected: true,
            assignedGateId: 1,
            trackPosition: "#1 Start / Finish",
          },
          {
            timerId: 2,
            label: "R2",
            hostIp: "192.168.1.102",
            port: 5000,
            nodeCount: 8,
            adminUser: "admin",
            adminPass: "rotorhazard",
            poweredOn: true,
            connected: false,
            assignedGateId: 0,
            trackPosition: "Unassigned",
          },
        ],
      },
    });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`
      <div id="sim-host"></div>
      <div id="net-host"></div>
      <div id="track-host"></div>
      <div id="pilots-host"></div>
    `);

    const simView = new SimView(root.querySelector("#sim-host")!, store, api);
    const netView = new NetworkView(root.querySelector("#net-host")!, store, api);
    const trackEd = new TrackEditor(root.querySelector("#track-host")!, store, api);
    const pilotsEd = new PilotSlotsEditor(root.querySelector("#pilots-host")!, store, api);

    try {
      expect(root.querySelector("#sim-host")!.textContent).toContain("Simulated RotorHazard devices");
      expect(root.querySelector("#sim-host")!.textContent).toContain("R1");
      expect(root.querySelector("#sim-host")!.textContent).toContain("R2");

      // Clicking Plug in on R2 in SimView dispatches simRotorHazardAction
      const rhConnectBtns = root.querySelectorAll<HTMLButtonElement>(
        "#sim-host button[data-action='rh-connect']"
      );
      expect(rhConnectBtns.length).toBe(2);
      expect(rhConnectBtns[0].textContent?.trim()).toBe("Unplug");
      expect(rhConnectBtns[1].textContent?.trim()).toBe("Plug in");
      rhConnectBtns[1].click();
      await flushMicrotasks();
      expect(calls.some((c) => c.method === "simRotorHazardAction")).toBe(true);

      // NetworkView renders RotorHazard connection controls & host 192.168.1.101
      expect(root.querySelector("#net-host")!.textContent).toContain("RotorHazard");
      expect(root.querySelector<HTMLInputElement>("#net-host [data-field='rh-host']")?.value).toBe(
        "192.168.1.101"
      );

      // TrackEditor renders clean 2-char R1 puck without role sub-label or LED
      expect(root.querySelector("#track-host .gate-node-circle")?.textContent?.trim()).toBe("R1");

      // PilotSlotsEditor renders Pilot, Phonetic name, and Default channel columns (thresholds hidden)
      expect(root.querySelector("#pilots-host")!.textContent).toContain("Default channel");
      expect(root.querySelector("#pilots-host")!.textContent).not.toContain("Enter (10–250)");
    } finally {
      simView.destroy();
      netView.destroy();
      trackEd.destroy();
      pilotsEd.destroy();
    }
  });

  it("renders HeatLapEditorModal in RotorHazard mode with 0..255 Y-axis and dual Enter/Exit handles without dBm suffix", () => {
    const heat = makeHeat("W1-H1", {
      state: "review",
      hardwareMode: "rotorhazard",
      seats: [
        makeSeat(0, 1, {
          callsign: "Vanover",
          enterRssiDbm: 95,
          exitRssiDbm: 70,
          rssiTrace: [
            { t: 0, r: 24 },
            { t: 1000, r: 192 },
            { t: 2000, r: 28 },
          ],
          gateCrossings: [
            { crossingId: 1, offsetMs: 1000, peakDbm: 192, manual: false, invalidated: false },
          ],
        }),
      ],
    });
    const store = makeStore({
      timingHardwareMode: "rotorhazard",
      pilots: [makePilot(1, { callsign: "Vanover", rhEnterThreshold: 95, rhExitThreshold: 70 })],
      gates: [makeGate(1, { assignedTimerId: 1, role: "START_FINISH" })],
      raceState: makeRaceState({
        mode: "race",
        lifecycle: "active",
        activeHeatId: "W1-H1",
        heats: [heat],
      }),
    });
    const { api } = makeMockApiClient(store);

    try {
      openHeatLapEditorModal(store, api, "W1-H1", 1);
      const modal = document.querySelector(".lap-editor-modal")!;
      expect(modal).not.toBeNull();
      expect(modal.textContent).toContain("Enter 95");
      expect(modal.textContent).toContain("Exit 70");
      expect(modal.textContent).toContain("95 / 70");
      expect(modal.textContent).not.toContain("95 dBm");
      expect(modal.querySelector("[data-thresh-handle='enter']")).not.toBeNull();
      expect(modal.querySelector("[data-thresh-handle='exit']")).not.toBeNull();
    } finally {
      closeActiveLapEditorModal();
    }
  });

  it("renders pilot-agnostic hardware nodes and inline per-device credentials in NetworkView", async () => {
    const store = makeStore({
      simulatorRunning: true,
      timingHardwareMode: "rotorhazard",
      pilots: [
        makePilot(1, { callsign: "Vanover", channel: 1, rhEnterThreshold: 95, rhExitThreshold: 70 }),
        makePilot(2, { callsign: "MinChan", channel: 2, rhEnterThreshold: 105, rhExitThreshold: 78 }),
      ],
      gates: [makeGate(1, { assignedTimerId: 1, role: "START_FINISH", trackOrder: 0 })],
      timers: [
        makeDetectedTimer(1, {
          timerLabel: "R1",
          firmwareVersion: "RotorHazard",
          endpointAddr: "192.168.1.101:5000",
          online: true,
        }),
      ],
      simState: {
        running: true,
        speedMultiplier: 5,
        pilots: [],
        rotorhazardUnits: [
          {
            timerId: 1,
            label: "R1",
            host: "192.168.1.101",
            port: 5000,
            nodeCount: 8,
            adminUser: "admin",
            adminPass: "rotorhazard",
            poweredOn: true,
            connected: true,
            authOk: true,
            gateArmed: true,
            serverVersion: "4.1.2-sim",
            nodeFreqsMhz: [5658, 5695, 5732, 5769, 5806, 5843, 5880, 0],
            nodeEnterLevels: [95, 105, 90, 90, 90, 90, 90, 90],
            nodeExitLevels: [70, 78, 70, 70, 70, 70, 70, 70],
            slotRssi: [22, 148, 19, 18, 21, 20, 18, 0],
            crossingFlag: [false, true, false, false, false, false, false, false],
            assignedGateId: 1,
            trackPosition: "#1 Start / Finish",
          },
          {
            timerId: 2,
            label: "R2",
            host: "192.168.1.102",
            port: 5000,
            nodeCount: 8,
            adminUser: "admin",
            adminPass: "rotorhazard",
            poweredOn: true,
            connected: false,
            authOk: false,
            gateArmed: false,
            slotRssi: [0, 0, 0, 0, 0, 0, 0, 0],
            crossingFlag: [false, false, false, false, false, false, false, false],
            assignedGateId: 0,
            trackPosition: "Unassigned",
          },
        ],
      },
    });
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="net-rh-host"></div>`);
    const netView = new NetworkView(root.querySelector("#net-rh-host")!, store, api);
    try {
      const txt = root.textContent ?? "";
      // Pilot callsigns must NOT appear on hardware node rows
      expect(txt).not.toContain("Vanover");
      expect(txt).not.toContain("MinChan");
      // Hardware frequencies, Enter/Exit, RSSI, and CROSSING appear cleanly
      expect(txt).toContain("Connection");
      expect(txt).toContain("RotorHazard devices");
      expect(txt).not.toContain("Connected RotorHazard devices");
      expect(txt).toContain("Node 1");
      expect(txt).toContain("5658 MHz");
      expect(txt).toContain("Disabled");
      expect(txt).toContain("CROSSING");
      expect(txt).toContain("XING");
      // Disabled Node 8 must NOT repeat "Disabled" in the right-hand value column
      const disabledValEl = root.querySelector<HTMLElement>("[data-rh-bar-val='7']")!;
      expect(disabledValEl).not.toBeNull();
      expect(disabledValEl.textContent).toBe("");
      // No global Admin User / Admin Password fields in the top bar before opening a prompt
      expect(root.querySelector("[data-rh-creds-prompt='1']")).toBeNull();
      // While R1 is connected in RotorHazard (Network), IP/Port fields stay editable and Connect + Discover remain so additional network devices can be connected; Disconnect sits on the connected R1 card
      expect(root.querySelector<HTMLInputElement>("[data-field='rh-host']")?.disabled).toBe(false);
      expect(root.querySelector<HTMLInputElement>("[data-field='rh-port']")?.disabled).toBe(false);
      expect(root.querySelector("[data-action='rh-open-manual-creds']")).not.toBeNull();
      expect(root.querySelector("[data-action='rh-scan-lan']")).not.toBeNull();
      expect(root.querySelector("[data-action='network-disconnect-active']")).toBeNull();
      expect(root.querySelector("[data-rh-card='1'] [data-action='rh-disconnect']")).not.toBeNull();

      // Once disconnected, an empty timer shell with dashes (—) is rendered and clicking Connect opens the RotorHazard Authentication modal
      store.simState!.rotorhazardUnits![0].connected = false;
      store.hydrate(
        makeFullState({
          simulatorRunning: true,
          timingHardwareMode: "rotorhazard",
          simState: store.simState!,
        })
      );
      await flushMicrotasks();
      await new Promise<void>((r) => window.requestAnimationFrame(() => r()));
      expect(root.querySelector("[data-rh-card='0'][data-empty-shell='1']")).not.toBeNull();
      expect(root.querySelector("[data-action='rh-disconnect']")).toBeNull();
      expect(root.querySelector<HTMLInputElement>("[data-field='rh-host']")?.disabled).toBe(false);
      expect(root.querySelector("[data-action='rh-scan-lan']")).not.toBeNull();
      const openPromptBtn = root.querySelector<HTMLButtonElement>("[data-action='rh-open-manual-creds']")!;
      expect(openPromptBtn).not.toBeNull();
      expect((openPromptBtn.textContent || "").trim()).toBe("Connect");
      openPromptBtn.click();
      await flushMicrotasks();
      // Because R1 is password-protected, clicking Connect opens the RotorHazard Authentication modal
      const promptEl = root.querySelector("[data-rh-creds-prompt='1']")!;
      expect(promptEl).not.toBeNull();
      expect(promptEl.querySelector(".slaprf-modal")).not.toBeNull();
      expect(promptEl.textContent || "").toContain("RotorHazard Authentication");
      expect(promptEl.querySelector("[data-field='rh-cred-user']")).not.toBeNull();
      expect(promptEl.querySelector("[data-field='rh-cred-pass']")).not.toBeNull();
      const submitBtn = promptEl.querySelector<HTMLButtonElement>("[data-action='rh-cred-submit']")!;
      expect(submitBtn.classList.contains("btn-armed")).toBe(true);
      expect((submitBtn.textContent || "").trim()).toBe("Authenticate");
      expect(submitBtn.classList.contains("btn-primary")).toBe(false);
    } finally {
      netView.destroy();
    }
  });

  it("renders DebugView in RotorHazard mode with 5 working sections, 3 hidden SlapRF-only sections, and zero USB wording", async () => {
    const store = makeStore({
      simulatorRunning: true,
      timingHardwareMode: "rotorhazard",
      simState: {
        running: true,
        speedMultiplier: 5,
        pilots: [],
        rotorhazardUnits: [
          {
            timerId: 1,
            label: "R1",
            host: "192.168.1.101",
            port: 5000,
            nodeCount: 8,
            adminUser: "admin",
            adminPass: "rotorhazard",
            poweredOn: true,
            connected: true,
            authOk: true,
            gateArmed: true,
            clockDeltaMs: 0.4,
            serverVersion: "4.1.2-sim",
            heartbeatsRx: 42,
            passesRx: 3,
            cpuTempC: 48.2,
            envSummary: "Pi CPU 48.2 °C · INA219 5.11 V",
            nodeFreqsMhz: [5658, 5695, 5732, 5769, 0, 0, 0, 0],
            nodeEnterLevels: [95, 95, 95, 95, 95, 95, 95, 95],
            nodeExitLevels: [70, 70, 70, 70, 70, 70, 70, 70],
            slotRssi: [22, 140, 19, 18, 0, 0, 0, 0],
            crossingFlag: [false, true, false, false, false, false, false, false],
            assignedGateId: 1,
            trackPosition: "#1 Start / Finish",
          },
        ],
      },
    });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div id="dbg-rh-host"></div>`);
    const dbg = new DebugView(root.querySelector("#dbg-rh-host")!, api, store);
    try {
      const spectrumSec = root.querySelector<HTMLElement>("[data-section-anchor='spectrum-scan']")!;
      const consoleSec = root.querySelector<HTMLElement>("[data-section-anchor='serial-console']")!;
      const logSec = root.querySelector<HTMLElement>("[data-section-anchor='live-log']")!;
      expect(spectrumSec.hidden).toBe(true);
      expect(consoleSec.hidden).toBe(true);
      expect(logSec.hidden).toBe(true);

      const connSlot = root.querySelector<HTMLElement>("[data-slot='connection']")!;
      expect(connSlot.textContent).not.toContain("Connect USB");
      expect(connSlot.textContent).not.toContain("Debug another USB");
      expect(connSlot.textContent).toContain("R1");
      expect(connSlot.textContent).toContain("192.168.1.101:5000");
      expect(connSlot.textContent).toContain("Manage timers");

      const statusSlot = root.querySelector<HTMLElement>("[data-slot='status']")!;
      expect(statusSlot.textContent).toContain("4.1.2-sim");
      expect(statusSlot.textContent).toContain("Pi CPU 48.2 °C");

      const liveSlot = root.querySelector<HTMLElement>("[data-slot='live']")!;
      expect(liveSlot.textContent).toContain("Node RSSI meter");
      expect(liveSlot.textContent).toContain("255 RSSI");
      expect(liveSlot.textContent).not.toContain("Disabled");

      // Disabled node N5 (index 4, 0 MHz) has unlit ring LED, empty freq, and "— / 255" value
      const disabledRow = liveSlot.querySelector<HTMLElement>("[data-bar][data-ch='4']")!;
      expect(disabledRow.querySelector("[data-bar-freq]")?.textContent).toBe("");
      expect(disabledRow.querySelector(".debug-bar-value")?.textContent).toBe("— / 255");
      expect(disabledRow.querySelector<HTMLElement>("[data-bar-dot]")?.style.background).toContain("transparent");

      // Clicking Stream activates setRHDebugStream(1, true) and renders neutral (non-neon) CROSSING text
      const streamBtn = root.querySelector<HTMLButtonElement>("[data-action='live']")!;
      expect(streamBtn.textContent).toContain("Stream");
      streamBtn.click();
      await flushMicrotasks();
      expect(calls.some((c) => c.method === "setRHDebugStream" && c.args[0] === 1 && c.args[1] === true)).toBe(true);
      expect(liveSlot.textContent).toContain("CROSSING");
      const crossingHitsEl = liveSlot.querySelector<HTMLElement>("[data-bar][data-ch='1'] .debug-bar-hits")!;
      expect(crossingHitsEl.classList.contains("is-active")).toBe(false);

      const noiseSlot = root.querySelector<HTMLElement>("[data-slot='noise-table']")!;
      expect(noiseSlot.textContent).not.toContain("Disabled");

      // Run RotorHazard self-test
      const selfTestBtn = root.querySelector<HTMLButtonElement>("[data-action='selftest']")!;
      expect(selfTestBtn.disabled).toBe(false);
      selfTestBtn.click();
      await flushMicrotasks();
      const selfTestSlot = root.querySelector<HTMLElement>("[data-slot='selftest']")!;
      expect(selfTestSlot.textContent).toContain("Socket.IO link");
      expect(selfTestSlot.textContent).toContain("HTTP Basic Auth");
      expect(selfTestSlot.textContent).toContain("Node RF tuning");
    } finally {
      dbg.destroy();
    }
  });

  it("renders DebugView in LapRF 8-Way mode with L1 label, 300-3500 RSSI monitored slots, signal noise stats, and 8-receiver spectrum scan", async () => {
    const store = makeStore({
      simulatorRunning: true,
      timingHardwareMode: "laprf",
      simState: {
        running: true,
        speedMultiplier: 5,
        pilots: [],
        laprfUnits: [
          {
            timerId: 2,
            label: "LapRF (192.168.1.9)",
            host: "192.168.1.9",
            port: 5403,
            voltageMv: 12010,
            poweredOn: true,
            connected: true,
            gateArmed: true,
            rtcDeltaMs: -120,
            slotRssi: [768, 1250, 880, 975, 0, 0, 0, 0],
            slotFreqsMhz: [5658, 5732, 5806, 5917, 0, 0, 0, 0],
            slotThresholds: [800, 800, 800, 800, 0, 0, 0, 0],
          },
        ],
      },
    });
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="dbg-laprf-host"></div>`);
    const dbg = new DebugView(root.querySelector("#dbg-laprf-host")!, api, store);
    try {
      expect(root.querySelector<HTMLElement>("[data-section-anchor='self-test']")!.hidden).toBe(true);
      expect(root.querySelector<HTMLElement>("[data-section-anchor='status-health']")!.hidden).toBe(true);
      expect(root.querySelector<HTMLElement>("[data-section-anchor='monitored-channels']")!.hidden).toBe(false);
      expect(root.querySelector<HTMLElement>("[data-section-anchor='signal-noise']")!.hidden).toBe(false);
      expect(root.querySelector<HTMLElement>("[data-section-anchor='spectrum-scan']")!.hidden).toBe(false);

      const connSlot = root.querySelector<HTMLElement>("[data-slot='connection']")!;
      expect(connSlot.textContent).toContain("L1");
      expect(connSlot.textContent).not.toContain("LapRF (192.168.1.9)");
      expect(connSlot.textContent).toContain("192.168.1.9:5403");

      const liveSlot = root.querySelector<HTMLElement>("[data-slot='live']")!;
      expect(liveSlot.textContent).toContain("Slot RSSI meter (8 RTC6715 receivers)");
      expect(liveSlot.textContent).toContain("300 RSSI");
      expect(liveSlot.textContent).toContain("3500 RSSI");
      expect(liveSlot.textContent).toContain("CROSSING");

      const scanSlot = root.querySelector<HTMLElement>("[data-slot='scan']")!;
      expect(scanSlot.textContent).toContain("Spectrum scan (300-3500 RSSI × frequency)");
      expect(scanSlot.textContent).toContain("5.8G · 4 Hz");
    } finally {
      dbg.destroy();
    }
  });

  it("renders clean SlapRF logo without Demo subtext while keeping sidebar footer disclaimer in pure browser Demo mode", () => {
    const store = makeStore({});
    const router = new Router();
    const root = mountHtml(`<nav id="sb-host"></nav>`);
    const sb = new Sidebar(root.querySelector("#sb-host")!, store, router);
    try {
      const demoSub = root.querySelector<HTMLElement>("[data-brand-demo-sub]");
      const brandRoot = root.querySelector<HTMLElement>("[data-brand-root]")!;
      const brandMark = root.querySelector<HTMLElement>(".brand-mark")!;
      const brandName = root.querySelector<HTMLElement>(".brand-name")!;
      const disclaimer = root.querySelector<HTMLElement>("[data-demo-disclaimer='1']")!;
      expect(demoSub).toBeNull();
      expect(brandRoot.classList.contains("is-demo")).toBe(false);
      expect(brandMark).not.toBeNull();
      expect(brandName.textContent).toBe("SlapRF");
      expect(disclaimer).not.toBeNull();
      expect(disclaimer.textContent).toContain("Browser Demo");
    } finally {
      sb.destroy();
    }
  });

  it("renders RotorHazard (USB) across Sidebar, SimView, NetworkView, PilotSlotsEditor, and DebugView without LAN IP or Admin login fields", async () => {
    const store = makeStore({
      simulatorRunning: true,
      timingHardwareMode: "rotorhazard_usb",
      pilots: [
        makePilot(1, { callsign: "Vanover", channel: 1, rhEnterThreshold: 98, rhExitThreshold: 72 }),
      ],
      gates: [makeGate(1, { assignedTimerId: 2, role: "START_FINISH", trackOrder: 0 })],
      timers: [
        makeDetectedTimer(2, {
          timerLabel: "R1",
          firmwareVersion: "RotorHazard",
          endpointAddr: "SIM-RH-USB1",
          online: true,
        }),
      ],
      simState: {
        running: true,
        speedMultiplier: 5,
        pilots: [],
        rotorhazardUnits: [
          {
            timerId: 2,
            label: "R1",
            transport: "usb",
            portName: "SIM-RH-USB1",
            baudRate: 115200,
            apiLevel: 36,
            host: "",
            port: 0,
            nodeCount: 8,
            poweredOn: true,
            connected: true,
            online: true,
            authOk: true,
            gateArmed: true,
            clockDeltaMs: 0.3,
            serverVersion: "FPVGateC5 1.2 (API 36)",
            heartbeatsRx: 55,
            passesRx: 4,
            nodeFreqsMhz: [5658, 5695, 5732, 5769, 0, 0, 0, 0],
            nodeEnterLevels: [98, 95, 95, 95, 95, 95, 95, 95],
            nodeExitLevels: [72, 70, 70, 70, 70, 70, 70, 70],
            slotRssi: [24, 152, 21, 19, 0, 0, 0, 0],
            crossingFlag: [false, true, false, false, false, false, false, false],
            assignedGateId: 1,
            assignedGateName: "Start / Finish",
          },
          {
            timerId: 3,
            label: "R2",
            transport: "usb",
            portName: "SIM-RH-USB2",
            baudRate: 115200,
            apiLevel: 36,
            host: "",
            port: 0,
            nodeCount: 8,
            poweredOn: true,
            connected: false,
            online: false,
            authOk: true,
            gateArmed: false,
            slotRssi: [0, 0, 0, 0, 0, 0, 0, 0],
            crossingFlag: [false, false, false, false, false, false, false, false],
            assignedGateId: 0,
          },
        ],
      },
    });
    const { api, calls } = makeMockApiClient(store);
    const router = new Router();
    const root = mountHtml(`
      <nav id="sb-usb"></nav>
      <div id="sim-usb"></div>
      <div id="net-usb"></div>
      <div id="pilots-usb"></div>
      <div id="dbg-usb"></div>
    `);

    const sb = new Sidebar(root.querySelector("#sb-usb")!, store, router);
    const simView = new SimView(root.querySelector("#sim-usb")!, store, api);
    const netView = new NetworkView(root.querySelector("#net-usb")!, store, api);
    const pilotsEd = new PilotSlotsEditor(root.querySelector("#pilots-usb")!, store, api);
    const dbg = new DebugView(root.querySelector("#dbg-usb")!, api, store);

    try {
      // 0..255 threshold selectors work identically for rotorhazard_usb
      expect(enterThresholdAt(store, 1, 1)).toEqual({ dbm: 98, calibrated: false });
      expect(exitThresholdAt(store, 1, 1)).toEqual({ dbm: 72, calibrated: false });

      // Sidebar keeps #/flasher visible even in RotorHazard (USB) mode
      expect(root.querySelector<HTMLElement>("#sb-usb [data-route='flasher']")?.style.display).not.toBe(
        "none"
      );

      // SimView renders Simulated RotorHazard USB devices without IP :5000 or Admin password
      const simTxt = root.querySelector("#sim-usb")!.textContent ?? "";
      expect(simTxt).toContain("Simulated RotorHazard USB devices");
      expect(simTxt).toContain("SIM-RH-USB1");
      expect(simTxt).toContain("SIM-RH-USB2");
      expect(simTxt).toContain("API 36 · 115200");
      expect(root.querySelector("#sim-usb [data-field='rh-host']")).toBeNull();
      expect(root.querySelector("#sim-usb [data-field='rh-pass']")).toBeNull();

      // NetworkView renders RotorHazard USB without inline serial port / baud dropdowns and displays live 0..255 Node bars
      const netEl = root.querySelector("#net-usb")!;
      expect(netEl.querySelector("[data-field='rh-usb-port']")).toBeNull();
      expect(netEl.querySelector("[data-field='rh-usb-baud']")).toBeNull();
      const usbVisTxt = netEl.querySelector("[data-slot='rh-usb-sections']")!.textContent ?? "";
      expect(usbVisTxt).toContain("RotorHazard USB devices");
      expect(usbVisTxt).toContain("SIM-RH-USB1");
      expect(usbVisTxt).toContain("Node 1");
      expect(usbVisTxt).toContain("8 nodes");
      expect(usbVisTxt).toContain("8-node receiver RSSI (0-255 scale)");
      expect(usbVisTxt).not.toContain("Seat 1");
      expect(usbVisTxt).toContain("CROSSING");
      expect(usbVisTxt).toContain("XING");
      expect(usbVisTxt).not.toContain("Scan LAN");
      expect(usbVisTxt).not.toContain("Admin Password");

      // While SIM-RH-USB1 is connected, the unified Connection card renders a single Disconnect USB button
      const connHostEl = netEl.querySelector<HTMLElement>("[data-slot='net-conn-card']")!;
      const disconnectUsbBtn = connHostEl.querySelector<HTMLButtonElement>("[data-action='network-disconnect-active']")!;
      expect(disconnectUsbBtn).not.toBeNull();
      expect(disconnectUsbBtn.disabled).toBe(false);
      expect((disconnectUsbBtn.textContent ?? "").trim()).toBe("Disconnect USB");
      expect(connHostEl.querySelector("[data-action='rh-usb-connect']")).toBeNull();

      const usbDeviceCard = netEl.querySelector<HTMLElement>("[data-rh-usb-card]")!;
      expect(usbDeviceCard).not.toBeNull();
      expect(usbDeviceCard.querySelector("[data-action='rh-disconnect']")).toBeNull();

      // When disconnected, clicking Connect USB opens the unified .sim-usb-dialog modal to pick a RotorHazard USB port
      store.simState!.rotorhazardUnits![0].connected = false;
      store.hydrate(
        makeFullState({
          timingHardwareMode: "rotorhazard_usb",
          simState: store.simState!,
        })
      );
      await flushMicrotasks();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

      const connectUsbBtn = connHostEl.querySelector<HTMLButtonElement>("[data-action='rh-usb-connect']")!;
      expect(connectUsbBtn).not.toBeNull();
      expect(connectUsbBtn.disabled).toBe(false);
      connectUsbBtn.click();
      await flushMicrotasks();

      const rhUsbDialog = document.querySelector<HTMLElement>(".sim-usb-dialog")!;
      expect(rhUsbDialog).not.toBeNull();
      expect(rhUsbDialog.textContent ?? "").toContain("SIM-RH-USB1");
      expect(rhUsbDialog.textContent ?? "").toContain("SIM-RH-USB2");
      const rh2Row = rhUsbDialog.querySelector<HTMLElement>('[data-pick-port-id="sim-rh-3"]')!;
      expect(rh2Row).not.toBeNull();
      rh2Row.click();
      rhUsbDialog.querySelector<HTMLButtonElement>('[data-modal="connect"]')!.click();
      await flushMicrotasks();
      expect(
        calls.some(
          (c) =>
            c.method === "simRotorHazardAction" &&
            (c.args[0] as { action?: string; portName?: string })?.action === "connect-port" &&
            (c.args[0] as { action?: string; portName?: string })?.portName === "SIM-RH-USB2"
        )
      ).toBe(true);

      // Restore R1 connected state for the DebugView spectrum scan test below
      store.simState!.rotorhazardUnits![0].connected = true;
      store.hydrate(
        makeFullState({
          timingHardwareMode: "rotorhazard_usb",
          simState: store.simState!,
        })
      );
      await flushMicrotasks();

      // PilotSlotsEditor renders Pilot, Phonetic name, and Default channel columns (thresholds hidden)
      const pilotsTxt = root.querySelector("#pilots-usb")!.textContent ?? "";
      expect(pilotsTxt).toContain("Default channel");
      expect(pilotsTxt).not.toContain("Enter (10–250)");

      // DebugView enables Spectrum scan & waterfall on 0-255 RSSI scale for RotorHazard (USB)
      const specSection = root.querySelector<HTMLElement>(
        "#dbg-usb [data-section-anchor='spectrum-scan']"
      )!;
      expect(specSection.hidden).toBe(false);
      expect(specSection.textContent).toContain("Spectrum scan (0-255 RSSI × frequency)");
      expect(specSection.textContent).toContain("Waterfall spectrogram (frequency × time)");
      expect(specSection.textContent).toContain("12 RSSI");
      expect(specSection.textContent).toContain("185 RSSI");

      const scanOnceBtn = root.querySelector<HTMLButtonElement>("#dbg-usb [data-action='scan']")!;
      expect(scanOnceBtn.disabled).toBe(false);
      scanOnceBtn.click();
      await flushMicrotasks();
      expect(
        calls.some(
          (c) =>
            c.method === "runRHUSBScan" &&
            (c.args[0] as { mode?: string; stop?: number })?.mode === "once" &&
            (c.args[0] as { mode?: string; stop?: number })?.stop === 5945
        )
      ).toBe(true);
      expect(specSection.textContent).toContain("196 RSSI");

      // DebugView runs USB serial self-test cleanly without Socket.IO / HTTP Basic Auth and uses Node wording
      const selfTestBtn = root.querySelector<HTMLButtonElement>("#dbg-usb [data-action='selftest']")!;
      expect(selfTestBtn.disabled).toBe(false);
      selfTestBtn.click();
      await flushMicrotasks();
      const selfTestTxt = root.querySelector("#dbg-usb [data-slot='selftest']")!.textContent ?? "";
      expect(selfTestTxt).toContain("USB serial link");
      expect(selfTestTxt).toContain("Protocol & nodes");
      expect(selfTestTxt).not.toContain("HTTP Basic Auth");
    } finally {
      sb.destroy();
      simView.destroy();
      netView.destroy();
      pilotsEd.destroy();
      dbg.destroy();
    }
  });

  it("wakes all 8 FPVGate nodes and syncs chanMask when clicking Monitored channels on DebugView", async () => {
    window.localStorage.removeItem("slaprf.ui.debug_prefs.v1");
    const store = makeStore({
      simulatorRunning: true,
      timingHardwareMode: "fpvgate",
      pilots: [
        makePilot(1, { callsign: "P1", channel: 1 }),
        makePilot(2, { callsign: "P2", channel: 2 }),
        makePilot(3, { callsign: "P3", channel: 3 }),
        makePilot(4, { callsign: "P4", channel: 4 }),
      ],
      gates: [makeGate(1, { assignedTimerId: 2, role: "START_FINISH", trackOrder: 0 })],
      timers: [
        makeDetectedTimer(2, {
          timerLabel: "FPVGate 1",
          firmwareVersion: "FPVGate",
          endpointAddr: "192.168.8.1:80",
          online: true,
        }),
      ],
      simState: {
        running: true,
        speedMultiplier: 5,
        pilots: [],
        fpvgateUnits: [
          {
            timerId: 2,
            label: "FPVGate 1",
            transport: "http",
            host: "192.168.8.1",
            port: 80,
            nodeCount: 8,
            radio: 2,
            rawMax: 1023,
            firmwareVersion: "FPVGate v1.9.0",
            board: "WaveshareS3ETH",
            poweredOn: true,
            connected: true,
            mirrorRace: false,
            gateArmed: true,
            clockDeltaMs: 0.4,
            heartbeatsRx: 42,
            passesRx: 0,
            nodeFreqsMhz: [5658, 5695, 5732, 5769, 0, 0, 0, 0],
            nodeEnterLevels: [96, 96, 96, 96, 96, 96, 96, 96],
            nodeExitLevels: [80, 80, 80, 80, 80, 80, 80, 80],
            slotRssi: [31, 29, 30, 28, 0, 0, 0, 0],
            crossingFlag: [false, false, false, false, false, false, false, false],
            assignedGateId: 1,
            assignedGateName: "Start / Finish",
          },
        ],
      },
    });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div id="dbg-fpvgate"></div>`);
    const dbg = new DebugView(root.querySelector("#dbg-fpvgate")!, api, store);
    try {
      const liveSlot = root.querySelector<HTMLElement>("[data-slot='live']")!;
      expect(liveSlot.textContent).toContain("8 ESP32-C5 receiver nodes");

      // Clicking un-tuned Node N5 (index 4, 0 MHz) auto-starts debug streaming with all 8 bits enabled (chanMask = 255)
      liveSlot.querySelector<HTMLElement>("[data-bar][data-ch='4']")!.click();
      await flushMicrotasks();
      expect(
        calls.some(
          (c) => c.method === "setFPVGateDebugStream" && c.args[0] === 2 && c.args[1] === true && c.args[2] === 255
        )
      ).toBe(true);

      // Clicking Node N5 again while streaming toggles bit 4 off (chanMask = 239)
      liveSlot.querySelector<HTMLElement>("[data-bar][data-ch='4']")!.click();
      await flushMicrotasks();
      expect(
        calls.some(
          (c) => c.method === "setFPVGateDebugStream" && c.args[0] === 2 && c.args[1] === true && c.args[2] === 239
        )
      ).toBe(true);
    } finally {
      dbg.destroy();
      window.localStorage.removeItem("slaprf.ui.debug_prefs.v1");
    }
  });

  it("automatically enables all-Raceband R1..R8 node streaming while NetworkView is open and releases on deactivate", async () => {
    const store = makeStore({
      simulatorRunning: true,
      timingHardwareMode: "rotorhazard",
    });
    const { api, calls } = makeMockApiClient(store);
    const root = mountHtml(`<div id="net-stream-host"></div>`);
    const netView = new NetworkView(root.querySelector("#net-stream-host")!, store, api);
    try {
      await flushMicrotasks();
      expect(
        calls.some((c) => c.method === "setRHDebugStream" && c.args[0] === 0 && c.args[1] === true)
      ).toBe(true);

      netView.onDeactivate();
      await flushMicrotasks();
      expect(
        calls.some((c) => c.method === "setRHDebugStream" && c.args[0] === 0 && c.args[1] === false)
      ).toBe(true);

      calls.length = 0;
      store.hydrate(
        makeFullState({
          timingHardwareMode: "fpvgate",
        })
      );
      netView.onActivate();
      await flushMicrotasks();
      expect(
        calls.some((c) => c.method === "setFPVGateDebugStream" && c.args[0] === 0 && c.args[1] === true)
      ).toBe(true);
    } finally {
      netView.destroy();
    }
    expect(
      calls.some((c) => c.method === "setFPVGateDebugStream" && c.args[0] === 0 && c.args[1] === false)
    ).toBe(true);
  });

  it("remembers recently connected RotorHazard IPs across restarts and provides a saved-IP combobox dropdown", async () => {
    const store = makeStore({
      simulatorRunning: true,
      timingHardwareMode: "rotorhazard",
      simState: {
        running: true,
        speedMultiplier: 1,
        trackWalker: false,
        pilots: [],
        rotorhazardUnits: [
          {
            timerId: 2,
            label: "R1",
            host: "192.168.1.101",
            port: 5000,
            nodeCount: 8,
            serverVersion: "4.6.0-beta.1",
            poweredOn: true,
            connected: false,
          },
          {
            timerId: 3,
            label: "R2",
            host: "10.251.0.217",
            port: 5000,
            nodeCount: 8,
            serverVersion: "4.6.0-beta.1",
            poweredOn: true,
            connected: false,
          },
        ],
      },
    });
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="net-recent-rh"></div>`);
    let netView = new NetworkView(root.querySelector("#net-recent-rh")!, store, api);
    try {
      await flushMicrotasks();
      // Initially no saved history -> no combobox chevron
      expect(root.querySelector('[data-action="toggle-net-ip-menu"]')).toBeNull();

      // Connect to 192.168.1.101 first
      root.querySelector<HTMLButtonElement>('button[data-action="rh-open-manual-creds"]')!.click();
      await flushMicrotasks();

      // Now type 10.251.0.217 and connect
      const hostInput = root.querySelector<HTMLInputElement>('[data-field="rh-host"]')!;
      hostInput.value = "10.251.0.217";
      hostInput.dispatchEvent(new Event("input", { bubbles: true }));
      root.querySelector<HTMLButtonElement>('button[data-action="rh-open-manual-creds"]')!.click();
      await flushMicrotasks();

      // Simulate restarting / remounting NetworkView
      netView.destroy();
      root.innerHTML = `<div id="net-recent-rh-2"></div>`;
      netView = new NetworkView(root.querySelector("#net-recent-rh-2")!, store, api);
      await flushMicrotasks();

      // Last connected IP (10.251.0.217) is restored automatically
      expect(root.querySelector<HTMLInputElement>('[data-field="rh-host"]')?.value).toBe("10.251.0.217");

      // Combobox dropdown lists both recent IPs (most recent first) and allows picking 192.168.1.101
      const toggleBtn = root.querySelector<HTMLButtonElement>('button[data-action="toggle-net-ip-menu"][data-ip-kind="rh"]')!;
      expect(Boolean(toggleBtn)).toBe(true);
      toggleBtn.click();
      const options = Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-action="pick-net-ip"]'));
      expect(options.map((b) => b.dataset.host)).toEqual(["10.251.0.217", "192.168.1.101"]);

      options[1].click();
      expect(root.querySelector<HTMLInputElement>('[data-field="rh-host"]')?.value).toBe("192.168.1.101");
      expect(root.querySelector('[data-net-ip-menu="rh"]')).toBeNull();
    } finally {
      netView.destroy();
    }
  });
});
