import { Router } from "../core/router";
import { Sidebar } from "../layout/Sidebar";
import { Announcer } from "../services/announcer";
import { DEFAULT_ELRS_BACKPACK_CONFIG, PilotSlot } from "../types/models";
import { RadioLinkSnapshot } from "../types/radio_link";
import { RadioLinkView } from "../views/RadioLinkView";
import { SetupView } from "../views/SetupView";
import { openPilotElrsModal } from "../widgets/PilotElrsModal";
import { PilotSlotsEditor } from "../widgets/PilotSlotsEditor";
import {
  describe,
  expect,
  flushMicrotasks,
  it,
  makeMockApiClient,
  makePilot,
  makePracticeSession,
  makeRaceState,
  makeStore,
  mountHtml,
} from "./harness";

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await flushMicrotasks();
}

describe("Unified SlapRF Link settings, VTX push gating, conditional nav, RadioLinkView, and Pilot SlapRF Link modal", () => {
  it("renders a single unified SlapRF Link section in Settings and only exposes VTX channel push when Radio Link is enabled", async () => {
    const store = makeStore();
    store.setElrsBackpack({ ...DEFAULT_ELRS_BACKPACK_CONFIG, enabled: true });
    const { api } = makeMockApiClient(store);
    const patchedBodies: Array<Record<string, unknown>> = [];
    (api as unknown as { transport: unknown }).transport = {
      request: async (method: string, path: string, body?: unknown) => {
        if (method === "PATCH" && path === "/v1/radio-link/config") {
          const b = (body ?? {}) as Record<string, unknown>;
          patchedBodies.push(b);
          return {
            ...store.radioLink,
            config: {
              ...store.radioLink.config,
              ...b,
            },
          } satisfies RadioLinkSnapshot;
        }
        if (method === "GET" && path === "/v1/radio-link") {
          return store.radioLink;
        }
        return {};
      },
    };

    const announcer = new Announcer(store);
    const root = mountHtml(`<div id="setup-host"></div>`);
    const view = new SetupView(root.querySelector("#setup-host")!, store, api, announcer);
    try {
      await settle();
      const linkSec = root.querySelector<HTMLElement>('[data-section-anchor="slaprf-link"]');
      expect(Boolean(linkSec)).toBe(true);
      expect(linkSec?.querySelector("h2")?.textContent?.trim()).toBe("SlapRF Link");
      expect(root.querySelector('[data-section-anchor="goggles-link"]')).toBe(null);
      expect(root.querySelector('[data-section-anchor="radio-link"]')).toBe(null);

      // Goggles Link is ON while Radio Link is OFF: HDZero OSD options render, but VTX channel push is hidden
      expect(Boolean(linkSec!.querySelector("input[name='elrs_enabled']"))).toBe(true);
      expect(Boolean(linkSec!.querySelector("[data-elrs-subsections]"))).toBe(true);
      expect(linkSec!.querySelector("[data-elrs-vtx-subsection]")).toBe(null);

      const enableToggle = linkSec!.querySelector<HTMLInputElement>("input[name='radio_link_enabled']")!;
      const mobileToggle = linkSec!.querySelector<HTMLInputElement>("input[name='mobile_link_enabled']")!;
      expect(enableToggle.checked).toBe(false);
      expect(mobileToggle.checked).toBe(false);

      // Turning on Mobile Link alone reveals the shared Pilot Link options card (without VTX push or Radio Flasher)
      mobileToggle.checked = true;
      mobileToggle.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();

      expect(patchedBodies.length).toBe(1);
      expect(patchedBodies[0].mobileEnabled).toBe(true);
      expect(store.radioLink.config.mobileEnabled).toBe(true);
      expect(Boolean(linkSec!.querySelector("[data-radio-link-options]"))).toBe(true);
      expect(linkSec!.querySelector("[data-elrs-vtx-subsection]")).toBe(null);
      expect(linkSec!.querySelector("a[data-rl-docs-flasher]")).toBe(null);
      expect(
        linkSec!.querySelector<HTMLButtonElement>('button[data-rl-nav="#/radio-link"]')?.textContent?.trim()
      ).toBe("Open Pilot Link");

      const liveEnableToggle = linkSec!.querySelector<HTMLInputElement>("input[name='radio_link_enabled']")!;
      liveEnableToggle.checked = true;
      liveEnableToggle.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();

      expect(patchedBodies.length).toBe(2);
      expect(patchedBodies[1].enabled).toBe(true);
      expect(store.radioLink.config.enabled).toBe(true);
      expect(Boolean(linkSec!.querySelector("[data-radio-link-options]"))).toBe(true);
      expect(linkSec!.querySelectorAll("[data-radio-link-options]").length).toBe(1);
      expect(Boolean(linkSec!.querySelector("[data-elrs-vtx-subsection]"))).toBe(true);
      expect(linkSec!.querySelector('[data-rl-nav="#/flasher"]')).toBe(null);
      const docsFlasherLink = linkSec!.querySelector<HTMLAnchorElement>("a[data-rl-docs-flasher]");
      expect(Boolean(docsFlasherLink)).toBe(true);
      expect(docsFlasherLink?.textContent?.trim()).toBe("Radio Flasher");
      expect(docsFlasherLink?.getAttribute("target")).toBe("_blank");
      expect(docsFlasherLink?.getAttribute("href")?.endsWith("/docs/slaprf-link/flashing-and-installation/")).toBe(
        true
      );
    } finally {
      view.destroy();
    }
  });

  it("auto-enables Android Wi-Fi / Hotspot LAN sharing when Radio Link is turned on and shows the phone IP in Settings", async () => {
    const store = makeStore();
    const { api } = makeMockApiClient(store);
    (api as unknown as { transport: unknown }).transport = {
      request: async (method: string, path: string, body?: unknown) => {
        if (method === "PATCH" && path === "/v1/radio-link/config") {
          const b = (body ?? {}) as Record<string, unknown>;
          return {
            ...store.radioLink,
            config: {
              ...store.radioLink.config,
              ...b,
            },
          } satisfies RadioLinkSnapshot;
        }
        if (method === "GET" && path === "/v1/radio-link") {
          return store.radioLink;
        }
        return {};
      },
    };

    let lanEnabled = false;
    const setLanCalls: boolean[] = [];
    const w = window as unknown as { SlapRFAndroid?: Record<string, unknown> };
    const prevBridge = w.SlapRFAndroid;
    w.SlapRFAndroid = {
      isAndroidApp: () => true,
      getLanStatusJson: () =>
        JSON.stringify({
          enabled: lanEnabled,
          port: lanEnabled ? 8090 : 0,
          ips: ["10.251.0.1"],
          urls: lanEnabled ? ["http://10.251.0.1:8090"] : [],
        }),
      setLanEnabled: (en: boolean) => {
        lanEnabled = Boolean(en);
        setLanCalls.push(lanEnabled);
        return JSON.stringify({
          enabled: lanEnabled,
          port: lanEnabled ? 8090 : 0,
          ips: ["10.251.0.1"],
          urls: lanEnabled ? ["http://10.251.0.1:8090"] : [],
        });
      },
      speak: () => undefined,
      stopSpeech: () => undefined,
      isSpeaking: () => false,
      setKeepScreenOn: () => undefined,
      setThemeMode: () => undefined,
      saveBase64File: () => undefined,
    };

    const announcer = new Announcer(store);
    const root = mountHtml(`<div id="setup-host"></div>`);
    const view = new SetupView(root.querySelector("#setup-host")!, store, api, announcer);
    try {
      await settle();
      expect(lanEnabled).toBe(false);

      const linkSec = root.querySelector<HTMLElement>('[data-section-anchor="slaprf-link"]')!;
      const enableToggle = linkSec.querySelector<HTMLInputElement>("input[name='radio_link_enabled']")!;
      enableToggle.checked = true;
      enableToggle.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();

      expect(lanEnabled).toBe(true);
      expect(setLanCalls.includes(true)).toBe(true);

      const ipEl = linkSec.querySelector<HTMLElement>("[data-rl-server-ip]");
      expect(ipEl?.textContent?.trim()).toBe("10.251.0.1");
      const copyBtn = linkSec.querySelector<HTMLButtonElement>("button[data-rl-copy-ip]");
      expect(copyBtn?.dataset.rlCopyIp).toBe("10.251.0.1");
    } finally {
      view.destroy();
      if (prevBridge === undefined) {
        delete w.SlapRFAndroid;
      } else {
        w.SlapRFAndroid = prevBridge;
      }
    }
  });

  it("reveals the top-level Pilot Link sidebar entry when either Radio Link or Mobile Link is enabled", () => {
    const store = makeStore();
    const router = new Router();
    const root = mountHtml(`<aside id="sb"></aside>`);
    const sidebar = new Sidebar(root.querySelector("#sb")!, store, router);
    try {
      const links = Array.from(root.querySelectorAll<HTMLElement>('[data-route="radio-link"]'));
      expect(links.length).toBeGreaterThan(0);
      expect(links.every((el) => el.style.display === "none")).toBe(true);
      expect(Boolean(links[0].querySelector('svg[data-icon="pilot-link"]'))).toBe(true);
      expect(links[0].textContent?.trim()).toBe("Pilot Link");

      store.setRadioLink({
        ...store.radioLink,
        config: { ...store.radioLink.config, mobileEnabled: true },
      });
      expect(links.every((el) => el.style.display === "")).toBe(true);

      store.setRadioLink({
        ...store.radioLink,
        config: { ...store.radioLink.config, enabled: true, mobileEnabled: false },
      });
      expect(links.every((el) => el.style.display === "")).toBe(true);

      store.setRadioLink({
        ...store.radioLink,
        config: { ...store.radioLink.config, enabled: false, mobileEnabled: false },
      });
      expect(links.every((el) => el.style.display === "none")).toBe(true);
    } finally {
      sidebar.destroy();
    }
  });

  it("renders single Connected radios fleet view (no Roles tab), fixed-width UID reveal, mobile pills drawer, and Buzz/Message/Log out", async () => {
    const race = makeRaceState({ raceId: "r-sunday" });
    race.config.eventName = "Sunday Club Bracket";
    race.directorSlotIndex = 1;
    const prac = makePracticeSession("p-thurs", { name: "Thursday Practice Night", active: true });
    const pilots = [
      { ...makePilot(1, { callsign: "OneEye" }), elrsRadioUid: "002F6E73011E" },
      { ...makePilot(2, { callsign: "Red5" }), elrsRadioUid: "112233445566" },
    ];
    const store = makeStore({
      pilots,
      raceState: race,
      eventState: { initialized: true, activeRaceId: race.raceId!, races: [race] },
      practiceState: {
        initialized: true,
        activeSessionId: prac.sessionId,
        selectedSessionId: prac.sessionId,
        sessions: [prac],
      },
    });
    store.setRadioLink({
      config: {
        enabled: true,
        mobileEnabled: false,
        holdAlertsWhenArmed: true,
        allowPilotSelfClaim: true,
        globalDirectorSlots: [],
        eventDirectors: { "race:r-sunday": [1] },
      },
      sessions: [
        {
          uid: "00:2F:6E:73:01:1E",
          pilotSlotIndex: 1,
          callsign: "OneEye",
          color: "#a3e635",
          channelCode: "R1",
          remoteIp: "192.168.4.21",
          page: 0x11,
          screen: "Director · Run",
          armed: false,
          loggedIn: true,
          pollIntervalMs: 500,
          isDirector: true,
          online: true,
          lastSeenAgoMs: 120,
        },
        {
          uid: "11:22:33:44:55:66",
          pilotSlotIndex: 2,
          callsign: "Red5",
          color: "#38bdf8",
          channelCode: "R3",
          remoteIp: "192.168.4.28",
          page: 0x17,
          screen: "My Race",
          armed: true,
          loggedIn: true,
          pollIntervalMs: 100,
          isDirector: false,
          online: true,
          lastSeenAgoMs: 80,
        },
      ],
      events: [],
      onlineCount: 2,
      armedCount: 1,
      directorCount: 1,
    });

    const { api } = makeMockApiClient(store);
    const apiRequests: Array<{ method: string; path: string; body: unknown }> = [];
    (api as unknown as { transport: unknown }).transport = {
      request: async (method: string, path: string, body?: unknown) => {
        apiRequests.push({ method, path, body });
        if (method === "GET" && path === "/v1/radio-link") {
          return store.radioLink;
        }
        if (method === "POST" && path.endsWith(":unpair")) {
          const filtered = store.radioLink.sessions.filter((s) => !path.includes(s.uid.replace(/:/g, "")));
          return {
            queued: 1,
            radioLink: {
              ...store.radioLink,
              sessions: filtered,
              onlineCount: filtered.filter((s) => s.online).length,
            },
          };
        }
        return { queued: 1, radioLink: store.radioLink };
      },
    };

    const root = mountHtml(`<div id="rl-host"></div>`);
    const view = new RadioLinkView(root.querySelector("#rl-host")!, store, api);
    try {
      await settle();

      // No KPI stat bar, no table title bars, and no Roles tab chooser
      expect(root.querySelector(".stat-row")).toBe(null);
      expect(root.querySelector(".rl-panel-head")).toBe(null);
      expect(root.querySelector("[data-rl-tab]")).toBe(null);

      // Add an offline paired pilot (Slot 3) with no channel assigned (channel: 0)
      store.applyConfig(
        [
          ...pilots,
          { ...makePilot(3, { callsign: "Viper", channel: 0 }), elrsRadioUid: "223344556677" },
        ],
        store.nodes,
        store.detectedTimers
      );
      await settle();

      const pilotRows = Array.from(root.querySelectorAll<HTMLElement>("tr[data-rl-row]"));
      expect(pilotRows.length).toBe(3);
      for (const row of pilotRows) {
        expect(row.querySelectorAll(".dot").length).toBe(1);
      }
      expect(pilotRows[0].querySelector(".rl-pilot-led")?.classList.contains("is-live")).toBe(true);
      expect(pilotRows[1].querySelector(".rl-pilot-led")?.classList.contains("is-live")).toBe(true);
      expect(pilotRows[2].querySelector(".rl-pilot-led")?.classList.contains("is-flat")).toBe(true);

      // Bottom-left simple Broadcast footer button
      const broadcastBtn = root.querySelector<HTMLButtonElement>(
        ".rl-fleet-footer > button[data-rl-action='open-broadcast']"
      );
      expect(Boolean(broadcastBtn)).toBe(true);
      expect(broadcastBtn?.classList.contains("btn-armed")).toBe(false);
      expect(broadcastBtn?.querySelector("svg")).toBe(null);

      // Desktop action buttons hide inner SVGs, and mobile pills open the pilot bottom drawer
      const deskBuzzSvg = root.querySelector<SVGElement>(
        'table.rl-fleet-table button[data-rl-buzz="112233445566"] svg'
      )!;
      expect(getComputedStyle(deskBuzzSvg).display).toBe("none");

      // Channel badge renders right after pilot name when known (omitted when unknown), and Link column shows IP only (no Hz / age)
      expect(
        Array.from(root.querySelectorAll("table.rl-fleet-table th")).map((th) => th.textContent?.trim())
      ).toEqual(["Pilot", "UID", "Link", "Actions"]);
      expect(pilotRows[0].querySelector(".rl-pilot-cell .badge.mono")?.textContent?.trim()).toBe("R3");
      expect(pilotRows[1].querySelector(".rl-pilot-cell .badge.mono")?.textContent?.trim()).toBe("R1");
      expect(pilotRows[2].querySelector(".rl-pilot-cell .badge.mono")).toBe(null);
      const linkCells = pilotRows.map((row) => row.querySelector(".rl-link-cell")?.textContent?.trim());
      expect(linkCells).toEqual(["192.168.4.28", "192.168.4.21", "—"]);

      const mobilePills = Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-rl-mobile-radio]"));
      expect(mobilePills.length).toBe(3);
      expect(mobilePills[0].querySelector(".badge.mono")?.textContent?.trim()).toBe("R3");
      expect(mobilePills[1].querySelector(".badge.mono")?.textContent?.trim()).toBe("R1");
      expect(mobilePills[2].querySelector(".badge.mono")).toBe(null);
      mobilePills[0].click();
      const drawer = root.querySelector<HTMLElement>('[data-rl-radio-drawer="112233445566"]')!;
      expect(Boolean(drawer)).toBe(true);
      expect(drawer.querySelector(".pilot-dir-mobile-editor-title .badge.mono")?.textContent?.trim()).toBe("R3");
      expect(drawer.querySelector(".pilot-dir-mobile-editor-head-actions")?.textContent?.trim()).toBe("192.168.4.28");
      // 2-column unmasked Handset UID row in mobile drawer (no eye button, plain formatted UID)
      expect(Boolean(drawer.querySelector("[data-rl-drawer-uid-row]"))).toBe(true);
      expect(drawer.querySelector("[data-rl-toggle-uid]")).toBe(null);
      expect(drawer.querySelector("[data-rl-drawer-uid]")?.textContent?.trim()).toBe("11:22:33:44:55:66");
      expect(drawer.querySelectorAll(".dir-mobile-drawer-btn").length).toBe(3);

      // Live snapshot updates while the mobile drawer is open MUST patch in place without remounting the backdrop (no blur flash!)
      const backdropBefore = drawer.querySelector<HTMLElement>(".pilot-dir-mobile-drawer-backdrop")!;
      store.setRadioLink({
        ...store.radioLink,
        sessions: store.radioLink.sessions.map((s) =>
          s.uid === "11:22:33:44:55:66" ? { ...s, remoteIp: "192.168.1.99" } : s
        ),
      });
      await settle();
      const backdropAfter = root.querySelector<HTMLElement>(
        '[data-rl-radio-drawer="112233445566"] .pilot-dir-mobile-drawer-backdrop'
      )!;
      expect(backdropAfter === backdropBefore).toBe(true);
      expect(
        root.querySelector('[data-rl-radio-drawer="112233445566"] .pilot-dir-mobile-editor-head-actions')?.textContent?.trim()
      ).toBe("192.168.1.99");

      root.querySelector<HTMLElement>("[data-rl-drawer-close]")!.click();

      // UIDs start masked and revealing does not shift UID column width
      const uidTexts = Array.from(root.querySelectorAll("table.rl-fleet-table .rl-uid-text")).map((el) =>
        el.textContent?.trim()
      );
      expect(uidTexts).toEqual(["••••••••••••", "••••••••••••", "••••••••••••"]);
      const uidColBefore = root.querySelector<HTMLElement>("td.rl-col-uid")!.getBoundingClientRect().width;
      root.querySelector<HTMLButtonElement>("table.rl-fleet-table button[data-rl-toggle-uid]")!.click();
      const uidColAfter = root.querySelector<HTMLElement>("td.rl-col-uid")!.getBoundingClientRect().width;
      expect(Math.round(uidColAfter)).toBe(Math.round(uidColBefore));

      // Buzz, Priority Message, and Log out actions
      root.querySelector<HTMLButtonElement>('table.rl-fleet-table button[data-rl-buzz="112233445566"]')!.click();
      await settle();
      expect(apiRequests.some((r) => r.method === "POST" && r.path === "/v1/radio-link/sessions/112233445566:buzz")).toBe(
        true
      );

      root.querySelector<HTMLButtonElement>('table.rl-fleet-table button[data-rl-msg="112233445566"]')!.click();
      const msgDialog = root.querySelector<HTMLElement>(".rl-modal-dialog")!;
      expect(Boolean(msgDialog)).toBe(true);
      expect(msgDialog.classList.contains("slaprf-modal")).toBe(true);
      expect(msgDialog.querySelector(".rl-modal-title")?.textContent?.trim()).toBe("Red5 · Priority Message");
      expect(Boolean(msgDialog.querySelector(".slaprf-modal-title-row > .dot"))).toBe(true);
      expect(msgDialog.querySelector(".rl-panel-head")).toBe(null);
      expect(Boolean(msgDialog.querySelector("button[aria-label='Close']"))).toBe(true);
      expect(msgDialog.querySelector(".slaprf-modal-foot button[data-rl-modal-close]")).toBe(null);
      expect(msgDialog.querySelector("[data-rl-preset]")).toBe(null);
      expect(msgDialog.querySelector("input[name='rl_modal_title']")).toBe(null);
      expect(msgDialog.querySelector(".rl-modal-hint")).toBe(null);
      const fieldSpans = Array.from(msgDialog.querySelectorAll("label.field > span")).map((el) =>
        el.textContent?.trim()
      );
      expect(fieldSpans).toEqual(["Message"]);
      const bodyInput = msgDialog.querySelector<HTMLInputElement>("input[name='rl_modal_message']")!;
      bodyInput.value = "Report to start line";
      bodyInput.dispatchEvent(new Event("input", { bubbles: true }));
      root
        .querySelector<HTMLFormElement>("form[data-rl-msg-form]")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle();
      expect(
        apiRequests.some(
          (r) =>
            r.method === "POST" &&
            r.path === "/v1/radio-link/sessions/112233445566:message" &&
            (r.body as { title?: string; message?: string })?.title === "Notification" &&
            (r.body as { title?: string; message?: string })?.message === "Report to start line"
        )
      ).toBe(true);

      const armedUnpairBtn = root.querySelector<HTMLButtonElement>(
        'table.rl-fleet-table button[data-rl-unpair="112233445566"]'
      )!;
      expect(armedUnpairBtn.disabled).toBe(true);
      store.applyConfig(
        store.pilots.map((p) =>
          p.slotIndex === 1 ? { ...p, elrsGogglesUid: "002F6E73011E", elrsRadioUid: "002F6E73011E" } : p
        ),
        store.nodes,
        store.detectedTimers
      );
      await settle();
      const unpairBtn = root.querySelector<HTMLButtonElement>(
        'table.rl-fleet-table button[data-rl-unpair="002F6E73011E"]'
      )!;
      expect(unpairBtn.textContent?.trim()).toBe("Unpair");
      unpairBtn.click();
      await settle();
      expect(apiRequests.some((r) => r.method === "POST" && r.path === "/v1/radio-link/sessions/002F6E73011E:unpair")).toBe(
        true
      );
      expect(store.pilot(1)?.elrsRadioUid).toBe("");
      expect(store.pilot(1)?.elrsGogglesUid).toBe("");
      expect(root.querySelector('tr[data-rl-row="002F6E73011E"]')).toBe(null);
    } finally {
      view.destroy();
    }
  });

  it("renders Goggles | Radio | Roles subtabs in PilotElrsModal with atomic Save/Cancel (Test does not prematurely overwrite saved UID) and per-event role toggles", async () => {
    const race = makeRaceState({ raceId: "r-sunday" });
    race.config.eventName = "Sunday Club Bracket";
    race.directorSlotIndex = 1;
    const prac = makePracticeSession("p-thurs", { name: "Thursday Practice Night", active: true });
    const pilots = [
      { ...makePilot(1, { callsign: "OneEye" }), elrsGogglesUid: "002F6E73011E", elrsRadioUid: "002F6E73011E" },
      { ...makePilot(2, { callsign: "Red5" }), elrsGogglesUid: "AA11BB22CC33", elrsRadioUid: "123456789ABC" },
    ];
    const store = makeStore({
      pilots,
      raceState: race,
      eventState: { initialized: true, activeRaceId: "r-sunday", races: [race] },
      practiceState: {
        initialized: true,
        activeSessionId: prac.sessionId,
        selectedSessionId: prac.sessionId,
        sessions: [prac],
      },
    });
    const { api } = makeMockApiClient(store);
    const rolesPayloads: Array<{ globalDirectorSlots: number[]; eventDirectors: Record<string, number[]> }> = [];
    const savedPilots: PilotSlot[] = [];
    api.updatePilotSlot = async (slot) => {
      savedPilots.push(slot);
      store.applyConfig(
        store.pilots.map((p) => (p.slotIndex === slot.slotIndex ? slot : p)),
        store.nodes,
        store.detectedTimers
      );
    };
    (api as unknown as { transport: unknown }).transport = {
      request: async (method: string, path: string, body?: unknown) => {
        if (method === "PUT" && path === "/v1/radio-link/roles") {
          const b = body as { globalDirectorSlots: number[]; eventDirectors: Record<string, number[]> };
          rolesPayloads.push(b);
          return {
            ...store.radioLink,
            config: {
              ...store.radioLink.config,
              globalDirectorSlots: b.globalDirectorSlots,
              eventDirectors: b.eventDirectors,
            },
          };
        }
        return {};
      },
    };

    try {
      // 0. Unified single-phrase mode by default for OneEye (slot 1, identical elrsGogglesUid === elrsRadioUid)
      store.setElrsBackpack({ ...DEFAULT_ELRS_BACKPACK_CONFIG, enabled: true });
      store.setRadioLink({
        ...store.radioLink,
        config: { ...store.radioLink.config, enabled: false, eventDirectors: { "race:r-sunday": [1] } },
      });
      openPilotElrsModal({
        slotIndex: 1,
        store,
        api,
      });
      let modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      expect(modal.querySelector("h3")?.textContent?.trim()).toBe("OneEye · SlapRF Link");
      expect(Boolean(modal.querySelector("[data-elrs-primary-input]"))).toBe(true);
      expect(modal.querySelector("[data-elrs-goggles-input]")).toBe(null);
      const pInput = modal.querySelector<HTMLInputElement>("[data-elrs-primary-input]")!;
      pInput.value = "12:22:33:44:55:66";
      pInput.dispatchEvent(new Event("input", { bubbles: true }));
      modal.querySelector<HTMLButtonElement>("[data-elrs-save]")!.click();
      await settle();
      expect(savedPilots.length).toBe(1);
      expect(savedPilots[0].elrsGogglesUid).toBe("122233445566");
      expect(savedPilots[0].elrsRadioUid).toBe("122233445566");
      savedPilots.length = 0;

      // 1. Red5 (slot 2): single unified ExpressLRS binding phrase or UID field (no Separate Goggles UID toggle or second UID input); Only Goggles Link enabled -> Goggles and Radio tabs visible (Roles hidden)
      openPilotElrsModal({
        slotIndex: 2,
        store,
        api,
        directorContext: { kind: "race", id: "r-sunday", name: "Sunday Club Bracket" },
      });
      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      expect(modal.querySelector("h3")?.textContent?.trim()).toBe("Red5 · SlapRF Link");
      expect(Boolean(modal.querySelector("[data-elrs-save]"))).toBe(true);
      expect(
        Array.from(modal.querySelectorAll("[data-elrs-tab]")).map((b) => b.textContent?.trim())
      ).toEqual(["Goggles", "Radio"]);
      expect(Boolean(modal.querySelector("[data-elrs-primary-input]"))).toBe(true);
      expect(modal.querySelector("[data-elrs-sep-goggles-line]")).toBe(null);
      expect(modal.querySelector("[data-elrs-goggles-input]")).toBe(null);
      expect(Boolean(modal.querySelector("[data-elrs-ov-row]"))).toBe(true);

      // Typing a test UID and clicking Cancel must NOT save/send pilot updates over the air
      const pInputRed5 = modal.querySelector<HTMLInputElement>("[data-elrs-primary-input]")!;
      pInputRed5.value = "11:22:33:44:55:66";
      pInputRed5.dispatchEvent(new Event("input", { bubbles: true }));

      // Switch to Radio tab while Radio Link is OFF: primary UID stays editable above tabs, VTX push power is hidden
      modal.querySelector<HTMLButtonElement>('[data-elrs-tab="radio"]')!.click();
      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      expect(Boolean(modal.querySelector("[data-elrs-primary-input]"))).toBe(true);
      expect(modal.querySelector("[data-elrs-ov-power]")).toBe(null);
      expect(modal.querySelector("[data-elrs-test-vtx]")).toBe(null);
      modal.querySelector<HTMLButtonElement>("[data-elrs-cancel]")!.click();
      await settle();
      expect(savedPilots.length).toBe(0);
      expect(store.pilot(2)?.elrsGogglesUid).toBe("AA11BB22CC33");

      // 2. Both enabled in Race roster -> Goggles | Radio | Roles tabs, VTX push power independent of Goggles Link Off/On, commits atomically on Save!
      store.setElrsBackpack({ ...DEFAULT_ELRS_BACKPACK_CONFIG, enabled: true });
      store.setRadioLink({
        ...store.radioLink,
        config: { ...store.radioLink.config, enabled: true, eventDirectors: { "race:r-sunday": [1] } },
      });
      openPilotElrsModal({
        slotIndex: 2,
        store,
        api,
        directorContext: { kind: "race", id: "r-sunday", name: "Sunday Club Bracket" },
      });
      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      expect(
        Array.from(modal.querySelectorAll("[data-elrs-tab]")).map((b) => b.textContent?.trim())
      ).toEqual(["Goggles", "Radio", "Roles"]);

      // Turn Goggles Link OFF for Red5 on Goggles tab -> buffered until Save!
      modal.querySelector<HTMLButtonElement>('[data-elrs-ov-seg="enabled:false"]')!.click();
      expect(savedPilots.length).toBe(0);

      // Switch to Radio tab -> VTX push power is completely active & unaffected by Goggles Link being Off!
      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      modal.querySelector<HTMLButtonElement>('[data-elrs-tab="radio"]')!.click();
      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      const powerSel = modal.querySelector<HTMLSelectElement>("[data-elrs-ov-power]")!;
      expect(Boolean(powerSel)).toBe(true);
      expect(powerSel.closest("[style*='pointer-events:none']")).toBe(null);
      powerSel.value = "keep";
      powerSel.dispatchEvent(new Event("change", { bubbles: true }));
      expect(savedPilots.length).toBe(0);

      // Switch to Roles tab inside Race roster -> toggle co-director on r-sunday, then commit everything in ONE atomic Save!
      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      modal.querySelector<HTMLButtonElement>('[data-elrs-tab="roles"]')!.click();
      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      modal.querySelector<HTMLButtonElement>('[data-elrs-dir-seg="true"]')!.click();
      expect(rolesPayloads.length).toBe(0);

      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      modal.querySelector<HTMLButtonElement>("[data-elrs-save]")!.click();
      await settle();
      expect(savedPilots.length).toBe(1);
      expect(savedPilots[0].elrsOverrides?.enabled).toBe(false);
      expect(savedPilots[0].elrsOverrides?.vtxPowerMode).toBe("keep");
      expect(rolesPayloads.length).toBe(1);
      expect(rolesPayloads[0].globalDirectorSlots).toEqual([]);
      expect(rolesPayloads[0].eventDirectors["race:r-sunday"]).toEqual([1, 2]);

      // 3. Opened from global Pilots directory (no directorContext) -> Roles tab lists all Races & Practice sessions!
      openPilotElrsModal({
        slotIndex: 2,
        store,
        api,
      });
      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      modal.querySelector<HTMLButtonElement>('[data-elrs-tab="roles"]')!.click();
      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      const roleRows = Array.from(modal.querySelectorAll<HTMLElement>("[data-elrs-role-event]"));
      expect(roleRows.map((r) => r.dataset.elrsRoleEvent)).toEqual(["race:r-sunday", "practice:p-thurs"]);
      modal.querySelector<HTMLButtonElement>('[data-elrs-event-dir="practice:p-thurs:true"]')!.click();
      modal = document.querySelector<HTMLElement>(".elrs-pilot-modal")!;
      modal.querySelector<HTMLButtonElement>("[data-elrs-save]")!.click();
      await settle();
      expect(rolesPayloads.length).toBe(2);
      expect(rolesPayloads[1].eventDirectors["practice:p-thurs"]).toEqual([2]);

      // 4. Mobile pilot roster drawer button always reads "SlapRF Link"
      const rosterRoot = mountHtml(`<div id="roster-host"></div>`);
      const editor = new PilotSlotsEditor(rosterRoot.querySelector("#roster-host")!, store, api);
      try {
        rosterRoot.querySelector<HTMLButtonElement>('[data-mobile-pilot-select="1"]')!.click();
        const drawerLinkBtn = rosterRoot.querySelector<HTMLButtonElement>(
          '[data-mobile-pilot-drawer] [data-open-pilot-elrs="1"]'
        )!;
        expect(drawerLinkBtn.textContent?.trim()).toBe("SlapRF Link");
      } finally {
        editor.destroy();
      }
    } finally {
      document.querySelector<HTMLButtonElement>(".elrs-pilot-modal [data-elrs-close]")?.click();
    }
  });

  it("renders clickable slaprf-link-xxxx.local mDNS and IP portal links for online handsets in desktop table and mobile drawer", async () => {
    const pilots = [{ ...makePilot(1, { callsign: "OneEye" }), elrsRadioUid: "44F381E29B0D" }];
    const store = makeStore({ pilots });
    store.setRadioLink({
      config: {
        enabled: true,
        mobileEnabled: false,
        holdAlertsWhenArmed: true,
        allowPilotSelfClaim: true,
        globalDirectorSlots: [],
        eventDirectors: {},
      },
      sessions: [
        {
          uid: "44:F3:81:E2:9B:0D",
          pilotSlotIndex: 1,
          callsign: "OneEye",
          color: "#a3e635",
          channelCode: "R1",
          remoteIp: "192.168.1.44",
          mdnsHost: "slaprf-link-9b0d.local",
          page: 0x17,
          screen: "My Race",
          armed: false,
          loggedIn: true,
          isDirector: false,
          online: true,
          lastSeenAgoMs: 50,
        },
      ],
      events: [],
      onlineCount: 1,
      armedCount: 0,
      directorCount: 0,
    });

    const { api } = makeMockApiClient(store);
    (api as unknown as { transport: unknown }).transport = {
      request: async () => store.radioLink,
    };

    const root = mountHtml(`<div id="rl-mdns-host"></div>`);
    const view = new RadioLinkView(root.querySelector("#rl-mdns-host")!, store, api);
    try {
      await settle();
      const anchors = Array.from(root.querySelectorAll<HTMLAnchorElement>("table.rl-fleet-table .rl-link-cell a.rl-link-anchor"));
      expect(anchors.map((a) => a.getAttribute("href"))).toEqual([
        "http://slaprf-link-9b0d.local",
        "http://192.168.1.44",
      ]);
      expect(anchors.map((a) => a.textContent?.trim())).toEqual([
        "slaprf-link-9b0d.local",
        "192.168.1.44",
      ]);

      root.querySelector<HTMLButtonElement>("button[data-rl-mobile-radio]")!.click();
      const portalRow = root.querySelector<HTMLElement>("[data-rl-drawer-portal-row]")!;
      expect(portalRow.hidden).toBe(false);
      const drawerAnchor = portalRow.querySelector<HTMLAnchorElement>("a.rl-link-anchor")!;
      expect(drawerAnchor.getAttribute("href")).toBe("http://slaprf-link-9b0d.local");
      expect(drawerAnchor.textContent?.trim()).toBe("slaprf-link-9b0d.local");
    } finally {
      view.destroy();
    }
  });

  it("renders Mobile Link QR modal with /fly/ URL when Mobile Link is enabled and displays smartphone/both device icons on connected rows", async () => {
    const pilots = [{ ...makePilot(1, { callsign: "OneEye" }), elrsRadioUid: "44F381E29B0D" }];
    const store = makeStore({ pilots });
    store.setRadioLink({
      config: {
        enabled: true,
        mobileEnabled: false,
        holdAlertsWhenArmed: true,
        allowPilotSelfClaim: true,
        globalDirectorSlots: [],
        eventDirectors: {},
      },
      sessions: [
        {
          uid: "44:F3:81:E2:9B:0D",
          pilotSlotIndex: 1,
          callsign: "OneEye",
          color: "#a3e635",
          channelCode: "R1",
          remoteIp: "192.168.1.77",
          page: 0x15,
          screen: "My Practice",
          armed: false,
          loggedIn: true,
          isDirector: false,
          online: true,
          lastSeenAgoMs: 40,
          deviceKind: "both",
        },
      ],
      events: [],
      onlineCount: 1,
      armedCount: 0,
      directorCount: 0,
    });

    const { api } = makeMockApiClient(store);
    (api as unknown as { transport: unknown }).transport = {
      request: async () => store.radioLink,
    };

    const root = mountHtml(`<div id="rl-qr-host"></div>`);
    const view = new RadioLinkView(root.querySelector("#rl-qr-host")!, store, api);
    try {
      await settle();
      const devBadge = root.querySelector<HTMLElement>('tr[data-rl-row] [data-rl-device="both"]');
      expect(Boolean(devBadge)).toBe(true);
      expect(devBadge?.querySelectorAll("svg").length).toBe(2);

      const qrBtn = root.querySelector<HTMLButtonElement>("button[data-rl-action='open-pilot-qr']")!;
      expect(Boolean(qrBtn)).toBe(true);
      expect(qrBtn.querySelector("svg")).toBe(null);
      expect(qrBtn.textContent?.trim()).toBe("Mobile Link QR");
      expect(qrBtn.disabled).toBe(true);

      store.setRadioLink({
        ...store.radioLink,
        config: { ...store.radioLink.config, mobileEnabled: true },
      });
      expect(qrBtn.disabled).toBe(false);
      qrBtn.click();

      const modal = root.querySelector<HTMLElement>("[data-rl-qr-modal]")!;
      expect(Boolean(modal)).toBe(true);
      expect(Boolean(modal.querySelector("svg.rl-qr-svg"))).toBe(true);
      const urlAnchor = modal.querySelector<HTMLAnchorElement>("[data-rl-fly-url]")!;
      expect(urlAnchor.textContent?.trim().endsWith("/fly/")).toBe(true);
    } finally {
      view.destroy();
    }
  });
});
