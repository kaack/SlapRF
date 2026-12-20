/**
 * MultiGP WebService (`v1.0.4`) client for SlapRF.
 *
 * - When `store.simulatorRunning === true` (both Hosted Browser & SlapRF Portable):
 *   routes all MultiGP WebService calls to the in-memory `SimBackend` (`/v1/sim/multigp/*`),
 *   keeping simulated credentials isolated from real chapter credentials.
 * - When `store.simulatorRunning === false` in SlapRF Portable:
 *   routes calls through the local Go reverse proxy (`/v1/race/multigp/proxy/*`) to
 *   `https://www.multigp.com/mgp/multigpwebservice/*`.
 */

import {
  MultiGPHeatEntry,
  MultiGPRaceEntry,
  MultiGPRaceSchedule,
  MultiGPRaceSummary,
  MultiGPRaceViewData,
  MultiGPScheduleHeat,
  MultiGPScheduleRound,
  MultiGPSyncPlan,
  PilotCSVImportSummary,
} from "../types/models";
import { AppStore } from "../state/store";
import { ApiClient } from "./api_client";
import { capabilitiesSnapshot, openBackendConnectModal, resolveBackendUrl } from "./capabilities";

const SIM_PREFS_KEY = "slaprf.mgp.sim.v1";
const REAL_PREFS_KEY = "slaprf.mgp.real.v1";
export const DEFAULT_SIM_MGP_API_KEY = "MGP-SIM-BAYAREA-2026";

export interface MultiGPStoredPrefs {
  apiKey: string;
  chapterId: number;
  chapterName: string;
  verified: boolean;
  autoPushOnConfirm: boolean;
  userEdited?: boolean;
}

const DEFAULT_SIM_PREFS: MultiGPStoredPrefs = {
  apiKey: DEFAULT_SIM_MGP_API_KEY,
  chapterId: 1042,
  chapterName: "Bay Area FPV",
  verified: true,
  autoPushOnConfirm: false,
  userEdited: false,
};

const DEFAULT_REAL_PREFS: MultiGPStoredPrefs = {
  apiKey: "",
  chapterId: 0,
  chapterName: "",
  verified: false,
  autoPushOnConfirm: false,
};

function toMGPInt(val: unknown, fallback = 0): number {
  if (typeof val === "number") {
    return Number.isFinite(val) ? Math.round(val) : fallback;
  }
  if (typeof val === "boolean") {
    return val ? 1 : 0;
  }
  if (typeof val === "string") {
    const clean = val.trim();
    if (!clean || clean.toLowerCase() === "null" || clean.toLowerCase() === "none") {
      return fallback;
    }
    if (clean.toLowerCase() === "true") return 1;
    if (clean.toLowerCase() === "false") return 0;
    const parsed = Number(clean);
    return Number.isFinite(parsed) ? Math.round(parsed) : fallback;
  }
  return fallback;
}

function toMGPFloat(val: unknown, fallback = 0): number {
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : fallback;
  }
  if (typeof val === "string") {
    const clean = val.trim();
    if (!clean || clean.toLowerCase() === "null" || clean.toLowerCase() === "none") {
      return fallback;
    }
    const parsed = Number(clean);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function toMGPString(val: unknown): string {
  if (val === null || val === undefined) return "";
  return String(val).trim();
}

export function formatMultiGPScoring(fmt: number | string | null | undefined): string {
  if (fmt === null || fmt === undefined || fmt === "") {
    return "—";
  }
  const num = toMGPInt(fmt, -1);
  switch (num) {
    case 0:
      return "Aggregate Laps";
    case 1:
      return "Fastest Lap";
    case 2:
      return "Fastest 3 Consecutive";
    case 6:
      return "Fastest 2 Consecutive";
    default:
      return num >= 0 ? `Format #${num}` : "—";
  }
}

export function normalizeMultiGPRaceSummary(raw: Record<string, unknown>): MultiGPRaceSummary {
  const pilotCount =
    toMGPInt(raw.pilotCount, -1) >= 0
      ? toMGPInt(raw.pilotCount, 0)
      : toMGPInt(
          raw.entryCount ?? raw.raceEntryCount ?? raw.participantCount ?? 0,
          0
        );
  const cycleCount = toMGPInt(raw.cycleCount ?? raw.roundCount ?? 0, 0);
  return {
    id: toMGPString(raw.id),
    name: toMGPString(raw.name) || `Race #${toMGPString(raw.id)}`,
    startDate: toMGPString(raw.startDate) || undefined,
    status: toMGPString(raw.status) || undefined,
    raceClassString: toMGPString(raw.raceClassString) || undefined,
    chapterId: toMGPString(raw.chapterId) || undefined,
    chapterName: toMGPString(raw.chapterName) || undefined,
    scoringFormat: toMGPInt(raw.scoringFormat, 0),
    disableSlotAutoPopulation: toMGPInt(raw.disableSlotAutoPopulation, 0),
    pilotCount,
    cycleCount,
  };
}

export function normalizeMultiGPRaceEntry(raw: Record<string, unknown>): MultiGPRaceEntry {
  const userName = toMGPString(raw.userName) || toMGPString(raw.pilotUserName);
  const displayName = toMGPString(raw.displayName) || toMGPString(raw.pilotName);
  const freq = toMGPInt(raw.frequency, 0);
  const band = toMGPString(raw.band);
  const ch = toMGPString(raw.channel);
  return {
    pilotId: toMGPInt(raw.pilotId ?? raw.id, 0),
    userName: userName || displayName,
    firstName: toMGPString(raw.firstName) || undefined,
    lastName: toMGPString(raw.lastName) || undefined,
    displayName: displayName || undefined,
    phonetic: toMGPString(raw.phonetic) || undefined,
    band: band && band.toLowerCase() !== "none" ? band : undefined,
    channel: ch && ch.toLowerCase() !== "none" ? ch : undefined,
    frequency: freq > 0 ? freq : undefined,
  };
}

function normalizeMultiGPHeatEntry(raw: Record<string, unknown>, idx: number): MultiGPHeatEntry {
  const band = toMGPString(raw.band);
  const ch = toMGPString(raw.channel);
  const freq = toMGPInt(raw.frequency, 0);
  const fastest1 = toMGPFloat(raw.fastestLapTime ?? raw.fastestLap, 0);
  const fastest2 = toMGPFloat(raw.fastest2ConsecutiveLapsTime ?? raw.fastest2Laps, 0);
  const fastest3 = toMGPFloat(raw.fastest3ConsecutiveLapsTime ?? raw.fastest3Laps, 0);
  return {
    slot: toMGPInt(raw.slot ?? raw.groupSlot, idx + 1) || idx + 1,
    pilotId: toMGPInt(raw.pilotId, 0),
    userName: toMGPString(raw.userName) || undefined,
    band: band && band.toLowerCase() !== "none" ? band : undefined,
    channel: ch && ch.toLowerCase() !== "none" ? ch : undefined,
    frequency: freq > 0 ? freq : undefined,
    score: toMGPFloat(raw.score, 0),
    totalLaps: toMGPInt(raw.totalLaps, 0),
    totalTime: toMGPFloat(raw.totalTime, 0),
    fastestLapTime: fastest1 > 0 ? fastest1 : undefined,
    fastest2ConsecutiveLapsTime: fastest2 > 0 ? fastest2 : undefined,
    fastest3ConsecutiveLapsTime: fastest3 > 0 ? fastest3 : undefined,
    syncedAt: toMGPString(raw.syncedAt) || undefined,
  };
}

function isDummyEmptyRound0(rnd: MultiGPScheduleRound): boolean {
  const isR0Name = rnd.name.trim().toLowerCase() === "round 0";
  const isR0Heat =
    rnd.roundNumber === 0 &&
    rnd.heats.length === 1 &&
    rnd.heats[0].name.trim().toLowerCase() === "race 0";
  if (!isR0Name && !isR0Heat) return false;
  return !rnd.heats.some((ht) =>
    ht.entries.some((ent) => ent.pilotId > 0 || Boolean(ent.userName && ent.userName.trim()))
  );
}

export function normalizeMultiGPScheduleRounds(
  rawRounds: unknown,
  stripDummyRound0 = false
): MultiGPScheduleRound[] {
  if (!Array.isArray(rawRounds)) return [];
  const parsed: MultiGPScheduleRound[] = rawRounds.map((item, rIdx) => {
    const rObj = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    const rawHeats = Array.isArray(rObj.heats) ? rObj.heats : [];
    const heats: MultiGPScheduleHeat[] = rawHeats.map((hItem, hIdx) => {
      const hObj = (hItem && typeof hItem === "object" ? hItem : {}) as Record<string, unknown>;
      const rawEntries = Array.isArray(hObj.entries) ? hObj.entries : [];
      return {
        heatNumber: toMGPInt(hObj.heatNumber, hIdx + 1) || hIdx + 1,
        name: toMGPString(hObj.name) || `Heat ${hIdx + 1}`,
        entries: rawEntries.map((eItem, eIdx) =>
          normalizeMultiGPHeatEntry(
            (eItem && typeof eItem === "object" ? eItem : {}) as Record<string, unknown>,
            eIdx
          )
        ),
      };
    });
    const rName = toMGPString(rObj.name) || `Round ${rIdx + 1}`;
    const explicitNum = toMGPInt(rObj.roundNumber ?? rObj.currentRound, -1);
    const roundNumber =
      explicitNum >= 0
        ? explicitNum === 0 && rName.toLowerCase() !== "round 0"
          ? rIdx + 1
          : explicitNum
        : rIdx + 1;
    return {
      roundNumber,
      name: rName,
      isZippyQ: Boolean(rObj.isZippyQ) || rName.toLowerCase().includes("zippyq"),
      heats,
    };
  });
  return stripDummyRound0 ? parsed.filter((r) => !isDummyEmptyRound0(r)) : parsed;
}

export function normalizeMultiGPRaceView(raw: Record<string, unknown>): MultiGPRaceViewData {
  const rawEntries = Array.isArray(raw.entries) ? raw.entries : [];
  const entries = rawEntries.map((ent) =>
    normalizeMultiGPRaceEntry((ent && typeof ent === "object" ? ent : {}) as Record<string, unknown>)
  );
  const rawSched = raw.schedule;
  let rawRounds: unknown = [];
  if (Array.isArray(rawSched)) {
    rawRounds = rawSched;
  } else if (rawSched && typeof rawSched === "object") {
    rawRounds = (rawSched as Record<string, unknown>).rounds;
  } else if (Array.isArray(raw.rounds)) {
    rawRounds = raw.rounds;
  }
  // Preserve raw Round 0 VTX profile slots so Go's ImportMultiGPRace can adopt the race's seat VTX channels
  // while stripping dummy 0-pilot Round 0 heats during import.
  const cleanRounds = normalizeMultiGPScheduleRounds(rawRounds, false);
  return {
    id: toMGPInt(raw.id, 0),
    name: toMGPString(raw.name) || `Race #${toMGPString(raw.id)}`,
    startDate: toMGPString(raw.startDate) || undefined,
    chapterId: toMGPInt(raw.chapterId, 0),
    chapterName: toMGPString(raw.chapterName),
    raceType: toMGPInt(raw.raceType, 0),
    scoringFormat: toMGPInt(raw.scoringFormat, 0),
    scoringDisabled: toMGPInt(raw.scoringDisabled, 0),
    disableSlotAutoPopulation: toMGPInt(raw.disableSlotAutoPopulation, 0),
    autoQueueZippyQ: Boolean(raw.autoQueueZippyQ),
    cycleCount: toMGPInt(raw.cycleCount, cleanRounds.length),
    maxLaps: toMGPInt(raw.maxLaps, 0),
    raceTimeSec: toMGPInt(raw.raceTimeSec ?? raw.targetTime, 0),
    entries,
    schedule: { rounds: cleanRounds },
  };
}

type Listener = () => void;

export class MultiGPService {
  private simPrefs: MultiGPStoredPrefs = { ...DEFAULT_SIM_PREFS };
  private realPrefs: MultiGPStoredPrefs = { ...DEFAULT_REAL_PREFS };
  private readonly listeners = new Set<Listener>();

  constructor() {
    this.loadPrefs();
  }

  public subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch (err) {
        console.error("[MultiGPService] listener error:", err);
      }
    });
  }

  private loadPrefs(): void {
    try {
      const sRaw = window.localStorage.getItem(SIM_PREFS_KEY);
      if (sRaw) {
        const p = JSON.parse(sRaw) as Partial<MultiGPStoredPrefs>;
        this.simPrefs = { ...DEFAULT_SIM_PREFS, ...p };
      }
    } catch {
      // Ignore storage errors
    }
    try {
      const rRaw = window.localStorage.getItem(REAL_PREFS_KEY);
      if (rRaw) {
        const p = JSON.parse(rRaw) as Partial<MultiGPStoredPrefs>;
        this.realPrefs = { ...DEFAULT_REAL_PREFS, ...p };
      }
    } catch {
      // Ignore storage errors
    }
  }

  private savePrefs(isSim: boolean): void {
    try {
      if (isSim) {
        window.localStorage.setItem(SIM_PREFS_KEY, JSON.stringify(this.simPrefs));
      } else {
        window.localStorage.setItem(REAL_PREFS_KEY, JSON.stringify(this.realPrefs));
      }
    } catch {
      // Ignore storage errors
    }
  }

  public reloadPrefs(): void {
    this.simPrefs = { ...DEFAULT_SIM_PREFS };
    this.realPrefs = { ...DEFAULT_REAL_PREFS };
    this.loadPrefs();
    this.notify();
  }

  public resetDefaults(isSim: boolean, store?: AppStore): void {
    if (isSim) {
      this.simPrefs = {
        ...DEFAULT_SIM_PREFS,
        apiKey: store?.simMultiGP?.apiKey || DEFAULT_SIM_MGP_API_KEY,
        chapterId: store?.simMultiGP?.chapterId || DEFAULT_SIM_PREFS.chapterId,
        chapterName: store?.simMultiGP?.chapterName || DEFAULT_SIM_PREFS.chapterName,
        verified: true,
        autoPushOnConfirm: false,
        userEdited: false,
      };
      this.savePrefs(true);
    } else {
      this.realPrefs = { ...DEFAULT_REAL_PREFS };
      this.savePrefs(false);
    }
    this.notify();
  }

  public prefsFor(isSim: boolean, store?: AppStore): MultiGPStoredPrefs {
    if (isSim) {
      if (store?.simMultiGP && !this.simPrefs.userEdited) {
        if (store.simMultiGP.apiKey) {
          this.simPrefs.apiKey = store.simMultiGP.apiKey;
        }
        if (store.simMultiGP.chapterName) {
          this.simPrefs.chapterName = store.simMultiGP.chapterName;
        }
        if (store.simMultiGP.chapterId) {
          this.simPrefs.chapterId = store.simMultiGP.chapterId;
        }
        this.simPrefs.verified = true;
      } else if (
        store?.simMultiGP &&
        this.simPrefs.verified &&
        this.simPrefs.apiKey === store.simMultiGP.apiKey &&
        this.simPrefs.chapterName !== store.simMultiGP.chapterName
      ) {
        this.simPrefs.chapterName = store.simMultiGP.chapterName;
      }
      return { ...this.simPrefs };
    }
    return { ...this.realPrefs };
  }

  public getPrefs(store: AppStore): MultiGPStoredPrefs {
    return this.prefsFor(store.simulatorRunning, store);
  }

  public setApiKey(isSim: boolean, apiKey: string): void {
    const clean = apiKey.trim();
    if (isSim) {
      if (this.simPrefs.apiKey !== clean || !this.simPrefs.userEdited) {
        this.simPrefs.apiKey = clean;
        this.simPrefs.verified = false;
        this.simPrefs.userEdited = true;
        this.savePrefs(true);
        this.notify();
      }
    } else {
      if (this.realPrefs.apiKey !== clean) {
        this.realPrefs.apiKey = clean;
        this.realPrefs.verified = false;
        this.savePrefs(false);
        this.notify();
      }
    }
  }

  public setAutoPushOnConfirm(isSim: boolean, enabled: boolean): void {
    if (isSim) {
      this.simPrefs.autoPushOnConfirm = enabled;
      this.savePrefs(true);
    } else {
      this.realPrefs.autoPushOnConfirm = enabled;
      this.savePrefs(false);
    }
    this.notify();
  }

  public isAvailable(store: AppStore): boolean {
    return store.simulatorRunning || capabilitiesSnapshot().portable;
  }

  private async postWebService<T>(
    store: AppStore,
    api: ApiClient,
    subPath: string,
    body: unknown,
    method: "POST" | "PUT" = "POST"
  ): Promise<T> {
    if (store.simulatorRunning) {
      try {
        return await api.simMultiGPWebService<T>(subPath, body, method);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const braceIdx = msg.indexOf("{");
        if (braceIdx >= 0) {
          try {
            const parsed = JSON.parse(msg.slice(braceIdx)) as Record<string, unknown>;
            if (typeof parsed.status === "boolean") {
              return parsed as T;
            }
          } catch {
            // Fall through to rethrow original error
          }
        }
        throw err;
      }
    }
    if (!capabilitiesSnapshot().portable) {
      openBackendConnectModal("real-hardware");
      throw new Error("Connect to a SlapRF Server to sync with live MultiGP chapters (or enable Simulation active).");
    }
    const resp = await fetch(resolveBackendUrl(`/v1/race/multigp/proxy/${subPath}`), {
      method,
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      let detail = txt.slice(0, 140);
      try {
        const parsed = JSON.parse(txt) as { statusDescription?: string };
        if (parsed && typeof parsed.statusDescription === "string" && parsed.statusDescription.trim()) {
          detail = parsed.statusDescription.trim();
        }
      } catch {
        // Use raw text snippet
      }
      throw new Error(`MultiGP HTTP ${resp.status}${detail ? `: ${detail}` : ""}`);
    }
    return (await resp.json()) as T;
  }

  private resolveKey(store: AppStore, explicitKey?: string): string {
    if (explicitKey !== undefined) return explicitKey.trim();
    const prefs = this.prefsFor(store.simulatorRunning, store);
    return prefs.apiKey.trim();
  }

  public async verifyChapterKey(
    store: AppStore,
    api: ApiClient,
    explicitKey?: string
  ): Promise<{ chapterId: number; chapterName: string }> {
    const isSim = store.simulatorRunning;
    const key = this.resolveKey(store, explicitKey);
    if (!key) {
      throw new Error("Enter a MultiGP Chapter API Key first.");
    }
    const res = await this.postWebService<{
      status: boolean;
      statusDescription?: string;
      chapterId?: number | string;
      chapterName?: string;
    }>(store, api, "chapter/findChapterFromApiKey", { apiKey: key });

    if (!res.status) {
      if (isSim) {
        this.simPrefs.verified = false;
        this.savePrefs(true);
      } else {
        this.realPrefs.verified = false;
        this.savePrefs(false);
      }
      this.notify();
      throw new Error(res.statusDescription || "Invalid MultiGP Chapter API Key.");
    }

    const chapterId = toMGPInt(res.chapterId, 0);
    const chapterName = (res.chapterName || "MultiGP Chapter").trim();
    if (isSim) {
      this.simPrefs = {
        ...this.simPrefs,
        apiKey: key,
        chapterId,
        chapterName,
        verified: true,
      };
      this.savePrefs(true);
    } else {
      this.realPrefs = {
        ...this.realPrefs,
        apiKey: key,
        chapterId,
        chapterName,
        verified: true,
      };
      this.savePrefs(false);
    }
    this.notify();
    return { chapterId, chapterName };
  }

  public async listRaces(store: AppStore, api: ApiClient): Promise<MultiGPRaceSummary[]> {
    const key = this.resolveKey(store);
    if (!key) {
      throw new Error("Configure your MultiGP Chapter API Key in Settings first.");
    }
    let prefs = this.getPrefs(store);
    if (!prefs.chapterId || prefs.chapterId <= 0) {
      const verified = await this.verifyChapterKey(store, api, key);
      prefs = { ...prefs, chapterId: verified.chapterId, chapterName: verified.chapterName };
    }
    const chapterId = prefs.chapterId;

    // Prefer `race/list` filtered by `data.chapterId` (returns full metadata + both Open and Closed races);
    // fall back to `race/listForChapter?chapterId=...` if needed.
    let rawList: unknown[] | null = null;
    let lastError = "";
    try {
      const listRes = await this.postWebService<{
        status: boolean;
        statusDescription?: string;
        data?: unknown[];
      }>(store, api, "race/list?currentPage=0&pageSize=50", {
        apiKey: key,
        data: chapterId > 0 ? { chapterId } : {},
      });
      if (listRes.status && Array.isArray(listRes.data)) {
        rawList = listRes.data;
      } else if (listRes.statusDescription) {
        lastError = listRes.statusDescription;
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }

    if (rawList === null) {
      const subPath =
        chapterId > 0
          ? `race/listForChapter?chapterId=${encodeURIComponent(String(chapterId))}`
          : "race/listForChapter";
      const fallbackRes = await this.postWebService<{
        status: boolean;
        statusDescription?: string;
        data?: unknown[];
      }>(store, api, subPath, { apiKey: key });
      if (!fallbackRes.status) {
        throw new Error(
          fallbackRes.statusDescription || lastError || "Failed to list chapter races from MultiGP."
        );
      }
      rawList = Array.isArray(fallbackRes.data) ? fallbackRes.data : [];
    }

    return rawList
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => normalizeMultiGPRaceSummary(item))
      .filter((item) => Boolean(item.id));
  }

  public async importChapterPilots(
    store: AppStore,
    api: ApiClient
  ): Promise<PilotCSVImportSummary & { chapterName: string }> {
    const key = this.resolveKey(store);
    if (!key) {
      throw new Error("Configure your MultiGP Chapter API Key in Settings first.");
    }
    const prefs = this.getPrefs(store);
    let chapterName = prefs.chapterName || "MultiGP Chapter";
    const entries: MultiGPRaceEntry[] = [];
    const seenIds = new Set<number>();
    const seenNames = new Set<string>();
    const pushEntry = (ent: MultiGPRaceEntry) => {
      const pid = toMGPInt(ent.pilotId, 0);
      const uname = (ent.userName || ent.displayName || "").trim();
      if (!pid && !uname) return;
      if (pid > 0 && seenIds.has(pid)) return;
      const nKey = uname.toLowerCase();
      if (nKey && seenNames.has(nKey)) return;
      if (pid > 0) seenIds.add(pid);
      if (nKey) seenNames.add(nKey);
      entries.push({ ...ent, pilotId: pid, userName: uname });
    };

    if (store.simulatorRunning) {
      try {
        const res = await this.postWebService<{
          status: boolean;
          statusDescription?: string;
          chapterName?: string;
          data?: unknown[];
        }>(store, api, "pilot/listForChapter", { apiKey: key });
        if (res.status && Array.isArray(res.data)) {
          if (res.chapterName) chapterName = res.chapterName;
          for (const rawEnt of res.data) {
            if (rawEnt && typeof rawEnt === "object") {
              pushEntry(normalizeMultiGPRaceEntry(rawEnt as Record<string, unknown>));
            }
          }
        }
      } catch {
        // Fallback to gathering chapter pilots across chapter races below
      }
    }

    if (entries.length === 0) {
      const races = await this.listRaces(store, api);
      const populated = races.filter((r) => r.pilotCount > 0);
      const candidates = (populated.length > 0 ? populated : races).slice(0, 8);
      for (const r of candidates) {
        try {
          const v = await this.viewRace(store, api, r.id);
          if (v.chapterName) chapterName = v.chapterName;
          for (const ent of v.entries ?? []) pushEntry(ent);
        } catch {
          // continue
        }
      }
    }

    const summary = await api.multiGPImportPilots(entries);
    return { ...summary, chapterName };
  }

  public async viewRace(
    store: AppStore,
    api: ApiClient,
    mgpRaceId: number | string
  ): Promise<MultiGPRaceViewData> {
    const key = this.resolveKey(store);
    if (!key) {
      throw new Error("Configure your MultiGP Chapter API Key in Settings first.");
    }
    const res = await this.postWebService<{
      status: boolean;
      statusDescription?: string;
      data?: Record<string, unknown>;
    }>(store, api, `race/view?id=${encodeURIComponent(String(mgpRaceId))}`, { apiKey: key });
    if (!res.status || !res.data || typeof res.data !== "object") {
      throw new Error(res.statusDescription || `Failed to load MultiGP race #${mgpRaceId}.`);
    }
    return normalizeMultiGPRaceView(res.data);
  }

  public async pullZippyQRounds(
    store: AppStore,
    api: ApiClient,
    slaprfRaceId: string,
    mgpRaceId: number,
    fromCycle = 1,
    _fromHeat = 1
  ): Promise<{ addedHeats: number; cycleCount: number }> {
    const key = this.resolveKey(store);
    if (!key) {
      throw new Error("Configure your MultiGP Chapter API Key in Settings first.");
    }

    // Note from MultiGP's official ZippyQ Manual:
    // Calling `race/getAdditionalRounds?id=<id>&startFromRound=<y>` marks round `<y>` as the
    // "Currently Running" round in RaceSync for pilots at the field!
    // - On live MultiGP (`!store.simulatorRunning`), pull ONE round at a time (either hydrating an
    //   empty Round 1 placeholder, or pulling `maxLocalRound + 1` and falling back to refreshing
    //   an unstarted `maxLocalRound` if no newer round exists yet) so RaceSync never jumps ahead.
    // - In Simulation mode, step through any newly queued simulated ZippyQ rounds automatically.
    const localRace =
      store.raceState?.raceId === slaprfRaceId
        ? store.raceState
        : (store.eventState?.races ?? []).find((r) => r.raceId === slaprfRaceId);

    const fetchOneRound = async (
      roundNum: number
    ): Promise<{ batch: MultiGPScheduleRound[]; cycleCount: number }> => {
      const res = await this.postWebService<{
        status: boolean;
        statusDescription?: string;
        cycleCount?: number | string;
        data?: MultiGPRaceSchedule | Record<string, unknown>;
      }>(
        store,
        api,
        `race/getAdditionalRounds?id=${encodeURIComponent(String(mgpRaceId))}&startFromRound=${roundNum}`,
        { apiKey: key }
      );
      if (!res.status) {
        throw new Error(res.statusDescription || "Failed to pull ZippyQ rounds from MultiGP.");
      }
      const rawRounds =
        res.data && typeof res.data === "object"
          ? (res.data as Record<string, unknown>).rounds
          : undefined;
      return {
        batch: normalizeMultiGPScheduleRounds(rawRounds, true),
        cycleCount: res.cycleCount !== undefined ? toMGPInt(res.cycleCount, 0) : 0,
      };
    };

    const collected: MultiGPScheduleRound[] = [];
    let maxCycleSeen = 0;

    if (!store.simulatorRunning) {
      let maxLocalRound = 0;
      let latestHeatUnstarted = false;
      let latestHeatHasPilots = false;
      if (localRace && Array.isArray(localRace.heats)) {
        for (const h of localRace.heats) {
          const rNum = toMGPInt(h.round, 0);
          if (rNum >= maxLocalRound && rNum > 0) {
            maxLocalRound = rNum;
            latestHeatUnstarted = h.state === "ready" || h.state === "staged";
            latestHeatHasPilots = Boolean(h.seats?.some((s) => Number(s.pilotSlotIndex) > 0));
          }
        }
      }
      const syncedCycles = toMGPInt(localRace?.mgpLink?.syncedCycleCount, 0);
      let targetRound = Math.max(1, fromCycle);
      if (maxLocalRound > 0) {
        if (syncedCycles === 0 && latestHeatUnstarted && !latestHeatHasPilots) {
          targetRound = 1;
        } else {
          targetRound = Math.max(targetRound, maxLocalRound + 1);
        }
      }

      let { batch, cycleCount } = await fetchOneRound(targetRound);
      maxCycleSeen = Math.max(maxCycleSeen, cycleCount);
      if (
        batch.length > 0 &&
        batch[0].roundNumber > 0 &&
        batch[0].roundNumber !== targetRound
      ) {
        const redirected = await fetchOneRound(batch[0].roundNumber);
        if (redirected.batch.length > 0) {
          batch = redirected.batch;
          maxCycleSeen = Math.max(maxCycleSeen, redirected.cycleCount);
        }
      } else if (batch.length === 0 && maxLocalRound > 0 && latestHeatUnstarted && targetRound > maxLocalRound) {
        // No new round queued yet: refresh the current unstarted round in case walk-up pilots joined open seats
        const refreshed = await fetchOneRound(maxLocalRound);
        batch = refreshed.batch;
        maxCycleSeen = Math.max(maxCycleSeen, refreshed.cycleCount);
      }
      for (const rnd of batch) {
        const rNum = rnd.roundNumber > 0 ? rnd.roundNumber : targetRound;
        collected.push({ ...rnd, roundNumber: rNum });
        if (rNum > maxCycleSeen) maxCycleSeen = rNum;
      }
    } else {
      let minActiveRound = Math.max(1, fromCycle);
      if (localRace && Array.isArray(localRace.heats) && localRace.heats.length > 0) {
        let maxDoneRound = 0;
        let earliestOpenRound = Number.POSITIVE_INFINITY;
        for (const h of localRace.heats) {
          const rNum = toMGPInt(h.round, 0);
          if (rNum <= 0) continue;
          if (h.state === "finished" || h.state === "confirmed") {
            if (rNum > maxDoneRound) maxDoneRound = rNum;
          } else if (rNum < earliestOpenRound) {
            earliestOpenRound = rNum;
          }
        }
        if (Number.isFinite(earliestOpenRound)) {
          minActiveRound = Math.max(minActiveRound, earliestOpenRound);
        } else if (maxDoneRound > 0) {
          minActiveRound = Math.max(minActiveRound, maxDoneRound + 1);
        }
      }

      const seenRounds = new Set<number>();
      let nextRound = minActiveRound;
      maxCycleSeen = minActiveRound - 1;
      for (let guard = 0; guard < 32; guard++) {
        const { batch, cycleCount } = await fetchOneRound(nextRound);
        maxCycleSeen = Math.max(maxCycleSeen, cycleCount);
        if (batch.length === 0) break;
        let highestInBatch = nextRound;
        let addedInBatch = 0;
        for (const rnd of batch) {
          const rNum = rnd.roundNumber > 0 ? rnd.roundNumber : nextRound;
          const normRnd = { ...rnd, roundNumber: rNum };
          if (!seenRounds.has(rNum)) {
            seenRounds.add(rNum);
            collected.push(normRnd);
            addedInBatch++;
          }
          if (rNum > highestInBatch) highestInBatch = rNum;
          if (rNum > maxCycleSeen) maxCycleSeen = rNum;
        }
        if (addedInBatch === 0) break;
        nextRound = highestInBatch + 1;
      }
    }

    const appended = await api.multiGPAppendZippyQ(slaprfRaceId, collected);
    return {
      addedHeats: appended.addedHeats,
      cycleCount: Math.max(maxCycleSeen, collected.length),
    };
  }

  public async pushSyncPlan(
    store: AppStore,
    api: ApiClient,
    plan: MultiGPSyncPlan,
    onProgress?: (done: number, total: number, label: string) => void
  ): Promise<{ slotsPushed: number; overallPushed: boolean; mgpRaceId: number }> {
    const key = this.resolveKey(store);
    if (!key) {
      throw new Error("Configure and verify your MultiGP Chapter API Key in Settings first.");
    }
    const prefs = this.prefsFor(store.simulatorRunning, store);
    if (!prefs.verified) {
      throw new Error("Your MultiGP Chapter connection has not been verified yet.");
    }

    let targetRaceId = plan.mgpRaceId;
    const ops = plan.operations ?? [];
    const hasOverall = Array.isArray(plan.overallResults) && plan.overallResults.length > 0;
    const needsCreate = !targetRaceId || targetRaceId <= 0;
    if (needsCreate && !store.simulatorRunning) {
      throw new Error(
        "This race is not linked to a MultiGP race ID. Create the race on MultiGP RaceSync and download it into SlapRF before uploading results."
      );
    }
    const totalSteps = (needsCreate ? 1 : 0) + ops.length + (hasOverall ? 1 : 0);
    let step = 0;

    if (needsCreate) {
      step++;
      const raceTitle = (plan.mgpRaceName || "SlapRF Race").trim();
      onProgress?.(step, Math.max(1, totalSteps), `Creating race "${raceTitle}" on Simulated MultiGP…`);
      const created = await this.postWebService<{
        status: boolean;
        statusDescription?: string;
        raceId?: number;
        data?: { id?: number; name?: string };
      }>(store, api, "race/create", {
        apiKey: key,
        data: {
          name: raceTitle,
        },
      });
      const resolvedId = Number(created.raceId ?? created.data?.id ?? 0);
      if (!created.status || !Number.isFinite(resolvedId) || resolvedId <= 0) {
        throw new Error(
          created.statusDescription ||
            "Unable to create a new race on MultiGP. Ensure the race exists on MultiGP or check your Chapter API permissions."
        );
      }
      targetRaceId = resolvedId;
      plan.mgpRaceId = targetRaceId;
    }

    const syncedHeatSet = new Set<string>();
    for (const op of ops) {
      step++;
      onProgress?.(step, Math.max(1, totalSteps), `${op.heatTitle} · Slot ${op.slot} (${op.callsign})`);
      const slotData: Record<string, unknown> = {
        pilotId: op.data.pilotId,
        score: op.data.score,
        totalLaps: op.data.totalLaps,
        totalTime: op.data.totalTime,
      };
      if (op.data.fastestLapTime > 0) {
        slotData.fastestLapTime = op.data.fastestLapTime;
      }
      if (op.data.fastest2ConsecutiveLapsTime > 0) {
        slotData.fastest2ConsecutiveLapsTime = op.data.fastest2ConsecutiveLapsTime;
      }
      if (op.data.fastest3ConsecutiveLapsTime > 0) {
        slotData.fastest3ConsecutiveLapsTime = op.data.fastest3ConsecutiveLapsTime;
      }
      if (store.simulatorRunning && op.callsign) {
        slotData.pilotCallsign = op.callsign;
      }
      const res = await this.postWebService<{ status: boolean; statusDescription?: string }>(
        store,
        api,
        `race/assignslot/id/${targetRaceId}/cycle/${op.cycle}/heat/${op.heat}/slot/${op.slot}`,
        {
          apiKey: key,
          data: slotData,
        },
        "PUT"
      );
      if (!res.status) {
        throw new Error(
          res.statusDescription ||
            `MultiGP assignslot failed on Round ${op.cycle} Heat ${op.heat} Slot ${op.slot}`
        );
      }
      if (op.heatId) syncedHeatSet.add(op.heatId);
    }

    let overallPushed = false;
    if (hasOverall && plan.overallResults) {
      step++;
      onProgress?.(step, Math.max(1, totalSteps), "Overall podium standings");
      const bracketResults = plan.overallResults.map((entry) =>
        store.simulatorRunning
          ? entry
          : {
              orderNumber: entry.orderNumber,
              pilotId: entry.pilotId,
            }
      );
      const res = await this.postWebService<{ status: boolean; statusDescription?: string }>(
        store,
        api,
        `race/captureOverallRaceResult?id=${targetRaceId}`,
        {
          apiKey: key,
          data: {
            raceId: targetRaceId,
            bracketResults,
          },
        },
        "PUT"
      );
      if (!res.status) {
        throw new Error(res.statusDescription || "MultiGP captureOverallRaceResult failed.");
      }
      overallPushed = true;
    }

    await api.multiGPMarkSynced(plan.raceId, Array.from(syncedHeatSet), overallPushed, {
      mgpRaceId: targetRaceId,
      mgpRaceName: plan.mgpRaceName || "SlapRF Race",
      chapterId: prefs.chapterId,
      chapterName: prefs.chapterName,
    });
    if (store.simulatorRunning) {
      await api.pollStatusNow().catch(() => undefined);
    }
    return { slotsPushed: ops.length, overallPushed, mgpRaceId: targetRaceId };
  }
}

export const sharedMultiGPService = new MultiGPService();
