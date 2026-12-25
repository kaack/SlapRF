import { Router } from "../core/router";
import { Sidebar } from "../layout/Sidebar";
import { Announcer } from "../services/announcer";
import { RadioLinkView } from "../views/RadioLinkView";
import { SetupView } from "../views/SetupView";
import { RadioLinkSnapshot } from "../types/radio_link";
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

describe("Goggles Link & Radio Link settings split, conditional nav, and RadioLinkView", () => {
  it("shows Goggles Link and Radio Link sections in Settings and auto-commits Enable Radio Link", async () => {
    const store = makeStore();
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
      const gogglesSec = root.querySelector<HTMLElement>('[data-section-anchor="goggles-link"]');
      const radioSec = root.querySelector<HTMLElement>('[data-section-anchor="radio-link"]');
      expect(Boolean(gogglesSec)).toBe(true);
      expect(Boolean(radioSec)).toBe(true);
      expect(gogglesSec?.querySelector("h2")?.textContent?.trim()).toBe("Goggles Link");
      expect(radioSec?.querySelector("h2")?.textContent?.trim()).toBe("Radio Link");

      const enableToggle = radioSec!.querySelector<HTMLInputElement>("input[name='radio_link_enabled']")!;
      expect(enableToggle.checked).toBe(false);

      enableToggle.checked = true;
      enableToggle.dispatchEvent(new Event("change", { bubbles: true }));
      await settle();

      expect(patchedBodies.length).toBe(1);
      expect(patchedBodies[0].enabled).toBe(true);
      expect(store.radioLink.config.enabled).toBe(true);
      expect(Boolean(radioSec!.querySelector("[data-radio-link-options]"))).toBe(true);
    } finally {
      view.destroy();
    }
  });

  it("reveals the top-level Radio Link sidebar entry only when Radio Link is enabled", () => {
    const store = makeStore();
    const router = new Router();
    const root = mountHtml(`<aside id="sb"></aside>`);
    const sidebar = new Sidebar(root.querySelector("#sb")!, store, router);
    try {
      const links = Array.from(root.querySelectorAll<HTMLElement>('[data-route="radio-link"]'));
      expect(links.length).toBeGreaterThan(0);
      expect(links.every((el) => el.style.display === "none")).toBe(true);
      expect(Boolean(links[0].querySelector('svg[data-icon="handset"]'))).toBe(true);

      store.setRadioLink({
        ...store.radioLink,
        config: { ...store.radioLink.config, enabled: true },
      });
      expect(links.every((el) => el.style.display === "")).toBe(true);

      store.setRadioLink({
        ...store.radioLink,
        config: { ...store.radioLink.config, enabled: false },
      });
      expect(links.every((el) => el.style.display === "none")).toBe(true);
    } finally {
      sidebar.destroy();
    }
  });

  it("masks handset UIDs by default, dispatches Buzz / Priority Message / Log out, and updates Director roles", async () => {
    const race = makeRaceState({ raceId: "r-sunday" });
    race.config.eventName = "Sunday Club Bracket";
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
        holdAlertsWhenArmed: true,
        allowPilotSelfClaim: true,
        globalDirectorSlots: [1],
        eventDirectors: {},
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
      events: [
        {
          key: "race:r-sunday",
          kind: "race",
          id: "r-sunday",
          name: "Sunday Club Bracket",
          active: true,
          directorSlots: [],
        },
        {
          key: "practice:p-thurs",
          kind: "practice",
          id: "p-thurs",
          name: "Thursday Practice Night",
          active: true,
          directorSlots: [],
        },
      ],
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
        if (method === "PUT" && path === "/v1/radio-link/roles") {
          const b = body as { globalDirectorSlots: number[]; eventDirectors: Record<string, number[]> };
          return {
            ...store.radioLink,
            config: {
              ...store.radioLink.config,
              globalDirectorSlots: b.globalDirectorSlots,
              eventDirectors: b.eventDirectors,
            },
          };
        }
        return { affected: 1, snapshot: store.radioLink };
      },
    };

    const root = mountHtml(`<div id="rl-host"></div>`);
    const view = new RadioLinkView(root.querySelector("#rl-host")!, store, api);
    try {
      await settle();

      // No KPI stat bar, no table title bars, and tab chooser uses Practice/Races topbar format
      expect(root.querySelector(".stat-row")).toBe(null);
      expect(root.querySelector(".rl-panel-head")).toBe(null);
      const modeTabs = Array.from(
        root.querySelectorAll<HTMLButtonElement>(".races-page-topbar.radiolink-page-topbar .rc-topleft-btn.rc-mode-btn")
      );
      expect(modeTabs.length).toBe(2);
      expect(modeTabs[0].textContent?.trim()).toBe("Connected radios");
      expect(modeTabs[1].textContent?.trim()).toBe("Director roles");

      // Add an offline paired pilot (Slot 3) to verify flat vs glowing single pilot-color LED
      store.applyConfig(
        [
          ...pilots,
          { ...makePilot(3, { callsign: "Viper" }), elrsRadioUid: "223344556677" },
        ],
        store.nodes,
        store.detectedTimers
      );
      await settle();

      // Single pilot LED per row (glowing .is-live when online, flat .is-flat when offline — never double LEDs)
      const pilotRows = Array.from(root.querySelectorAll<HTMLElement>("tr[data-rl-row]"));
      expect(pilotRows.length).toBe(3);
      for (const row of pilotRows) {
        expect(row.querySelectorAll(".dot").length).toBe(1);
      }
      expect(pilotRows[0].querySelector(".rl-pilot-led")?.classList.contains("is-live")).toBe(true);
      expect(pilotRows[1].querySelector(".rl-pilot-led")?.classList.contains("is-live")).toBe(true);
      expect(pilotRows[2].querySelector(".rl-pilot-led")?.classList.contains("is-flat")).toBe(true);
      // No buzz-staged button, and simple Broadcast button sits in the bottom-left footer below the table card
      expect(root.querySelector("[data-rl-action='buzz-staged']")).toBe(null);
      const broadcastBtn = root.querySelector<HTMLButtonElement>(
        ".rl-fleet-footer > button[data-rl-action='open-broadcast']"
      );
      expect(Boolean(broadcastBtn)).toBe(true);
      expect(broadcastBtn?.classList.contains("btn-armed")).toBe(false);
      expect(broadcastBtn?.querySelector("svg")).toBe(null);
      // On desktop, Buzz/Message/Log out buttons hide their inner SVGs (text-only), while mobile pills open the pilot drawer
      const deskBuzzSvg = root.querySelector<SVGElement>('table.rl-fleet-table button[data-rl-buzz="112233445566"] svg')!;
      expect(getComputedStyle(deskBuzzSvg).display).toBe("none");

      const mobilePills = Array.from(root.querySelectorAll<HTMLButtonElement>("button[data-rl-mobile-radio]"));
      expect(mobilePills.length).toBe(3);
      mobilePills[0].click();
      expect(Boolean(root.querySelector('[data-rl-radio-drawer="112233445566"]'))).toBe(true);
      expect(
        root.querySelectorAll('[data-rl-radio-drawer="112233445566"] .dir-mobile-drawer-btn').length
      ).toBe(3);
      root.querySelector<HTMLElement>("[data-rl-drawer-close]")!.click();
      this_closeDrawer: {
        const ov = root.querySelector<HTMLElement>("[data-rl-radio-drawer]");
        if (ov) expect(ov.classList.contains("is-closing")).toBe(true);
        break this_closeDrawer;
      }

      // UIDs start masked without revealing hex separators, and revealing does not change UID column width
      const uidTexts = Array.from(root.querySelectorAll("table.rl-fleet-table .rl-uid-text")).map((el) =>
        el.textContent?.trim()
      );
      expect(uidTexts).toEqual(["••••••••••••", "••••••••••••", "••••••••••••"]);
      const uidColBefore = root.querySelector<HTMLElement>("td.rl-col-uid")!.getBoundingClientRect().width;

      // Clicking Show UID on row 0 (armed pilot Red5) reveals formatted hex for that handset only
      const firstEye = root.querySelector<HTMLButtonElement>("table.rl-fleet-table button[data-rl-toggle-uid]")!;
      firstEye.click();
      const uidColAfter = root.querySelector<HTMLElement>("td.rl-col-uid")!.getBoundingClientRect().width;
      expect(Math.round(uidColAfter)).toBe(Math.round(uidColBefore));
      const afterReveal = Array.from(root.querySelectorAll("table.rl-fleet-table .rl-uid-text")).map((el) =>
        el.textContent?.trim()
      );
      expect(afterReveal[0]).toBe("11:22:33:44:55:66");
      expect(afterReveal[1]).toBe("••••••••••••");

      // Buzz action
      root.querySelector<HTMLButtonElement>('button[data-rl-buzz="112233445566"]')!.click();
      await settle();
      expect(apiRequests.some((r) => r.method === "POST" && r.path === "/v1/radio-link/sessions/112233445566:buzz")).toBe(true);

      // Priority Message modal + quick preset
      root.querySelector<HTMLButtonElement>('button[data-rl-msg="112233445566"]')!.click();
      const modal = root.querySelector<HTMLElement>('[role="dialog"]');
      expect(Boolean(modal)).toBe(true);
      root.querySelector<HTMLButtonElement>('button[data-rl-preset="Check VTX channel"]')!.click();
      const form = root.querySelector<HTMLFormElement>("form[data-rl-msg-form]")!;
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await settle();
      const msgReq = apiRequests.find((r) => r.method === "POST" && r.path === "/v1/radio-link/sessions/112233445566:message");
      expect(Boolean(msgReq)).toBe(true);
      expect((msgReq?.body as { message?: string })?.message).toBe("Check VTX channel");

      // Armed pilot (Red5) has Log out disabled while in flight; disarmed pilot (OneEye) can be logged out
      const armedLogoutBtn = root.querySelector<HTMLButtonElement>('button[data-rl-logout="112233445566"]')!;
      expect(armedLogoutBtn.disabled).toBe(true);
      const logoutBtn = root.querySelector<HTMLButtonElement>('button[data-rl-logout="002F6E73011E"]')!;
      expect(logoutBtn.classList.contains("btn-danger")).toBe(false);
      expect(logoutBtn.disabled).toBe(false);
      logoutBtn.click();
      await settle();
      expect(apiRequests.some((r) => r.method === "POST" && r.path === "/v1/radio-link/sessions/002F6E73011E:logout")).toBe(true);

      // Switch to Director roles tab and grant Red5 director access on Sunday Club Bracket
      root.querySelector<HTMLButtonElement>('button[data-rl-tab="roles"]')!.click();
      const red5RaceChip = root.querySelector<HTMLButtonElement>(
        'button[data-rl-event-key="race:r-sunday"][data-rl-pilot-slot="2"]'
      )!;
      expect(red5RaceChip.classList.contains("is-active")).toBe(false);
      red5RaceChip.click();
      await settle();

      const rolesReq = apiRequests.find((r) => r.method === "PUT" && r.path === "/v1/radio-link/roles");
      expect(Boolean(rolesReq)).toBe(true);
      expect(store.radioLink.config.eventDirectors["race:r-sunday"]).toEqual([2]);
    } finally {
      view.destroy();
    }
  });
});
