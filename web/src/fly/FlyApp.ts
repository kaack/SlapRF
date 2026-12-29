import { scanCustomSelects } from "../core/custom_select";
import { formatElrsUidColon, parseOrDeriveElrsUid } from "../core/elrs_uid";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { AppTheme, getAppTheme, setAppTheme, subscribeAppTheme } from "../core/theme";
import { subscribeLocale, tx } from "../i18n";
import {
  handleLocalePillClick,
  handleLocaleSelectChange,
  renderCompactLanguagePillHtml,
  syncLocaleSelectsInRoot,
} from "../i18n/switcher";
import { openConfirmModal } from "../widgets/ConfirmModal";
import { showToast } from "../widgets/Toast";
import { FlyPocketAudio } from "./fly_audio";
import { DEMO_PILOT_PRESETS, FlyBffClient, FlyRuntimeMode } from "./fly_transport";
import {
  BAND_LETTERS,
  BAND_NAMES,
  ClaimPilotRow,
  DecodedRadioFrame,
  PilotProfileFrame,
  PracHistLapRow,
  PracPilotChannelsFrame,
  PracPilotEventInfoFrame,
  PracPilotMyLapsFrame,
  RADIO_ALERT_ESTOP,
  RADIO_ALERT_ON_DECK,
  RADIO_ALERT_UP_NOW,
  RADIO_ALERT_VTX_PUSH,
  RADIO_CMD_ADMIN_ACK_NOTICE,
  RADIO_CMD_PILOT_ARM_STATE,
  RADIO_CMD_PILOT_CLAIM_FILTER,
  RADIO_CMD_PILOT_CLAIM_SLOT,
  RADIO_CMD_PILOT_CREATE_AND_CLAIM,
  RADIO_CMD_PILOT_HIST_SEEK,
  RADIO_CMD_PILOT_PRAC_CLAIM_CH,
  RADIO_CMD_PILOT_PRAC_CLEAR_OWN_LAPS,
  RADIO_CMD_PILOT_PRAC_DELETE_OWN_LAP,
  RADIO_CMD_PILOT_PRAC_SCRATCH_OWN_LAP,
  RADIO_CMD_PILOT_PRAC_TOGGLE_PIT,
  RADIO_CMD_PILOT_SIGN_OUT,
  RADIO_CMD_PILOT_SYNC_MY_VTX,
  RADIO_CMD_PILOT_TOGGLE_READY,
  RADIO_CMD_PILOT_ZIPPYQ_JOIN_CELL,
  RADIO_CMD_PILOT_ZIPPYQ_LEAVE,
  RADIO_CMD_PILOT_ZIPPYQ_QUICK_JOIN,
  RADIO_PAGE_DIR_SESSIONS,
  RADIO_PAGE_PILOT_CLAIM_UID,
  RADIO_PAGE_PRAC_PILOT_HIST,
  RADIO_PAGE_PRAC_PILOT_MAIN,
  RADIO_PAGE_RACE_PILOT_BOARD,
  RADIO_PAGE_RACE_PILOT_MAIN,
  RADIO_PAGE_RACE_PILOT_STATS,
  RADIO_PAGE_STANDINGS_NAMES,
  RadioAdminNoticeFrame,
  RaceHeatDetailSeat,
  RacePilotEventInfoFrame,
  RacePilotMainFrame,
  RaceQueueHeatRow,
  RaceStandingsRow,
  RadioUnifiedStatusFrame,
  bandChFrequencyMhz,
  formatBandCh,
  formatCentiseconds,
  packBandChByte,
} from "./radio_bff_codec";

export const FLY_UID_STORAGE_KEY = "slaprf.fly.uid.v1";
export const FLY_DEMO_PRESET_STORAGE_KEY = "slaprf.fly.demo_preset.v1";

type PracTab = "main" | "history";
type RaceTab = "main" | "queue" | "standings";

function resolveValidPilotUid(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const res = parseOrDeriveElrsUid(trimmed);
  if (!res.uid) return "";
  if (res.mode === "phrase" && trimmed.length < 6) return "";
  return res.uid;
}

function formatCountdownClock(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function heatQueueStateLabel(code: number): { label: string; cls: string } {
  switch (code) {
    case 3:
      return { label: tx("Live"), cls: "badge-good" };
    case 2:
      return { label: tx("Up now"), cls: "badge-good" };
    case 4:
      return { label: tx("In review"), cls: "fly-pill-info" };
    case 5:
      return { label: tx("Completed"), cls: "" };
    case 6:
      return { label: tx("Waiting"), cls: "fly-pill-paused" };
    case 7:
      return { label: tx("Stopped"), cls: "" };
    default:
      return { label: tx("Upcoming"), cls: "" };
  }
}

export class FlyApp {
  private readonly root: HTMLElement;
  private readonly client: FlyBffClient;
  private readonly audio: FlyPocketAudio;

  private uidHex = "";
  private phraseInput = "";
  private phraseRevealed = false;
  private profileUidRevealed = false;
  private demoPresetId = "oneeye";

  private claimSearchQuery = "";
  private claimPageStart = 0;
  private claimTotal = 0;
  private claimRows: ClaimPilotRow[] = [];
  private createCallsign = "";
  private createBand = 1;
  private createCh = 1;
  private showCreateForm = false;

  private opMode: "practice" | "race" = "practice";
  private uidBound = false;
  private pracTab: PracTab = "main";
  private raceTab: RaceTab = "main";

  private unifiedStatus: RadioUnifiedStatusFrame | null = null;
  private pracMyLaps: PracPilotMyLapsFrame | null = null;
  private pracEventInfo: PracPilotEventInfoFrame | null = null;
  private pracChannels: PracPilotChannelsFrame | null = null;
  private pracChOwnerNames: Record<number, string[]> = {};
  private pracPickerOpen = false;
  private pracPickerBand = 1;

  private pracHistTotal = 0;
  private pracHistBase = 0;
  private pracHistRows: PracHistLapRow[] = [];
  private pracLeaders: Array<{ callsign: string; bestLapCs: number }> = [];

  private raceMain: RacePilotMainFrame | null = null;
  private raceEventInfo: RacePilotEventInfoFrame | null = null;
  private raceHeatSeats: RaceHeatDetailSeat[] = [];

  private raceQueueMeta: {
    isOpenQual: boolean;
    canSelfJoin: boolean;
    holdsUpcomingSeat: boolean;
    totalRows: number;
    currentRelRow: number;
    myNextRelRow: number;
  } | null = null;
  private raceQueueRows: RaceQueueHeatRow[] = [];
  private raceQueueStartPair = 0;

  private standingsRows: RaceStandingsRow[] = [];
  private standingsTotal = 0;
  private standingsStart = 0;
  private standingsCutline = 0;
  private standingsQualCutline = false;
  private standingsMyRank = 0;

  private profileFrame: PilotProfileFrame | null = null;
  private profileSheetOpen = false;
  private activeNotice: RadioAdminNoticeFrame | null = null;

  private connectedOk = false;
  private lastPollError = "";
  private pollTimer: number | null = null;
  private pollInFlight = false;
  private pollTickCount = 0;
  private busyAction = false;
  private destroyed = false;
  private unsubTheme: (() => void) | null = null;
  private unsubLocale: (() => void) | null = null;
  private unsubMode: (() => void) | null = null;
  private unsubAudio: (() => void) | null = null;

  private shellBuilt = false;
  private lastBodyKey = "";

  constructor(root: HTMLElement, opts?: { client?: FlyBffClient }) {
    this.root = root;
    this.client = opts?.client ?? new FlyBffClient();
    this.audio = new FlyPocketAudio(true);

    this.uidHex = this.readStoredUid();
    this.demoPresetId = this.readStoredDemoPreset();

    this.bindRootEvents();
    this.unsubTheme = subscribeAppTheme(() => this.render());
    this.unsubLocale = subscribeLocale(() => this.render());
    this.unsubAudio = this.audio.subscribe(() => this.renderTopBar());
    this.unsubMode = this.client.onModeChange((mode) => {
      if (this.client.isDemoMode()) {
        this.audio.applyDefaultIfUnset(false);
        this.applyDemoPresetOnBoot();
      } else if (mode === "native_server") {
        this.audio.applyDefaultIfUnset(true);
      }
      this.render();
    });
  }

  public async start(): Promise<void> {
    this.render();
    const backend = await this.client.detectBackend();
    if (backend === "wasm") {
      this.audio.applyDefaultIfUnset(false);
      this.applyDemoPresetOnBoot();
    } else {
      this.audio.applyDefaultIfUnset(true);
    }
    await this.pollNow(true);
    this.scheduleNextPoll();
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.pollTimer !== null) {
      window.clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    this.unsubTheme?.();
    this.unsubLocale?.();
    this.unsubMode?.();
    this.unsubAudio?.();
    this.client.destroy();
  }

  private readStoredUid(): string {
    try {
      const q = new URLSearchParams(window.location.search).get("uid");
      if (q) {
        const uid = resolveValidPilotUid(q);
        if (uid) return uid;
      }
      if (typeof localStorage !== "undefined") {
        const saved = localStorage.getItem(FLY_UID_STORAGE_KEY);
        if (saved && /^[0-9A-F]{12}$/i.test(saved.trim())) {
          return saved.trim().toUpperCase();
        }
      }
    } catch {
      // ignore
    }
    return "";
  }

  private writeStoredUid(uidHex: string): void {
    this.uidHex = uidHex.trim().toUpperCase();
    this.audio.resetTrackingForUid(this.uidHex);
    try {
      if (typeof localStorage !== "undefined") {
        if (this.uidHex) {
          localStorage.setItem(FLY_UID_STORAGE_KEY, this.uidHex);
        } else {
          localStorage.removeItem(FLY_UID_STORAGE_KEY);
        }
      }
    } catch {
      // ignore
    }
  }

  private readStoredDemoPreset(): string {
    try {
      if (typeof localStorage !== "undefined") {
        const v = localStorage.getItem(FLY_DEMO_PRESET_STORAGE_KEY);
        if (v && DEMO_PILOT_PRESETS.some((p) => p.id === v)) {
          return v;
        }
      }
    } catch {
      // ignore
    }
    return "oneeye";
  }

  private applyDemoPresetOnBoot(): void {
    if (!this.client.isDemoMode()) return;
    if (this.uidHex) return;
    const preset = DEMO_PILOT_PRESETS.find((p) => p.id === this.demoPresetId) ?? DEMO_PILOT_PRESETS[0];
    if (preset && !preset.unpaired) {
      this.uidHex = preset.uid;
      this.phraseInput = preset.phrase;
      this.audio.resetTrackingForUid(this.uidHex);
    } else if (preset?.unpaired) {
      this.uidHex = "";
      this.phraseInput = "";
    }
  }

  private selectDemoPreset(presetId: string): void {
    const preset = DEMO_PILOT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    this.demoPresetId = preset.id;
    try {
      localStorage.setItem(FLY_DEMO_PRESET_STORAGE_KEY, preset.id);
    } catch {
      // ignore
    }
    this.activeNotice = null;
    this.pracPickerOpen = false;
    this.profileSheetOpen = false;
    if (preset.unpaired) {
      this.writeStoredUid("");
      this.phraseInput = "";
      this.uidBound = false;
      this.unifiedStatus = null;
      this.render();
      void this.pollNow(true);
      return;
    }
    this.phraseInput = preset.phrase;
    this.writeStoredUid(preset.uid);
    this.render();
    void this.pollNow(true);
  }

  private currentPollIntervalMs(): number {
    if (this.client.getMode() === "radio_link_disabled") {
      return 3000;
    }
    if (!this.uidHex || !this.uidBound) {
      return 1200;
    }
    if (this.opMode === "practice" && this.pracMyLaps?.sessionLive) {
      return 300;
    }
    if (this.opMode === "race" && (this.raceMain?.heatLive || this.raceMain?.heatCountdown)) {
      return 280;
    }
    return 950;
  }

  private scheduleNextPoll(): void {
    if (this.destroyed) return;
    if (this.pollTimer !== null) {
      window.clearTimeout(this.pollTimer);
    }
    this.pollTimer = window.setTimeout(async () => {
      await this.pollNow(false);
      this.scheduleNextPoll();
    }, this.currentPollIntervalMs());
  }

  private consumeSpecialFrame(frame: DecodedRadioFrame): boolean {
    if (frame.kind === "error") {
      showToast(frame.detail || frame.title, frame.severity === 1 ? "warn" : "error", {
        title: frame.title || tx("Action needed"),
      });
      return true;
    }
    if (frame.kind === "admin_notice") {
      this.audio.onAdminNotice(frame);
      if (frame.noticeKind === 3) {
        this.uidBound = false;
        showToast(frame.message || tx("Signed out by Race Director."), "info", {
          title: frame.title || tx("Signed out"),
        });
        void this.client
          .sendCommand(RADIO_PAGE_DIR_SESSIONS, 0x80, this.uidHex, RADIO_CMD_ADMIN_ACK_NOTICE, frame.noticeSeq)
          .catch(() => undefined);
      } else {
        this.activeNotice = frame;
      }
      this.render();
      return true;
    }
    return false;
  }

  public async pollNow(forceFull = false): Promise<void> {
    if (this.pollInFlight || this.destroyed) return;
    if (this.client.getMode() === "radio_link_disabled") {
      await this.client.detectBackend();
      if (this.client.getMode() === "radio_link_disabled") {
        this.render();
        return;
      }
    }
    this.pollInFlight = true;
    this.pollTickCount++;

    try {
      // 1. Check unified status (`0x1C o=0x80`) on forceFull, unbound state, or every 4th tick
      const needUnified =
        forceFull || !this.unifiedStatus || !this.uidBound || this.pollTickCount % 4 === 0;
      if (needUnified) {
        const uf = await this.client.pollPage(RADIO_PAGE_DIR_SESSIONS, 0x80, this.uidHex);
        if (this.consumeSpecialFrame(uf)) {
          this.connectedOk = true;
          this.lastPollError = "";
          return;
        }
        if (uf.kind === "unified_status") {
          const prevMode = this.opMode;
          const prevBound = this.uidBound;
          this.unifiedStatus = uf;
          this.opMode = uf.opMode;
          this.uidBound = Boolean(this.uidHex) && uf.uidBound;
          this.audio.setKeepAwake(this.uidBound);
          if (prevMode !== this.opMode || prevBound !== this.uidBound) {
            forceFull = true;
          }
        }
      }

      this.connectedOk = true;
      this.lastPollError = "";

      // 2. If signed in with a UID that is not bound yet, load the 20-char Claim Roster (`0x1A`)
      if (this.uidHex && !this.uidBound) {
        await this.pollClaimRoster();
        this.render();
        return;
      }

      if (!this.uidHex) {
        this.render();
        return;
      }

      // 3. Poll the active mode & tab
      if (this.opMode === "practice") {
        if (this.pracTab === "main") {
          const mf = await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_MAIN, 4, this.uidHex);
          if (!this.consumeSpecialFrame(mf) && mf.kind === "prac_my_laps") {
            this.pracMyLaps = mf;
            this.audio.onPracticeFrame(mf);
          }
          if (forceFull || !this.pracEventInfo || this.pollTickCount % 5 === 0) {
            const ef = await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_MAIN, 1, this.uidHex);
            if (!this.consumeSpecialFrame(ef) && ef.kind === "prac_event_info") {
              this.pracEventInfo = ef;
            }
          }
          if (this.pracPickerOpen) {
            await this.pollPracticeChannelBand(this.pracPickerBand);
          }
        } else {
          await this.pollPracticeHistory();
        }
      } else {
        if (this.raceTab === "main") {
          const rf = await this.client.pollPage(RADIO_PAGE_RACE_PILOT_MAIN, 0, this.uidHex);
          if (!this.consumeSpecialFrame(rf) && rf.kind === "race_main") {
            this.raceMain = rf;
            this.audio.onRaceMainFrame(rf);
          }
          if (forceFull || !this.raceEventInfo || this.pollTickCount % 5 === 0) {
            const ef = await this.client.pollPage(RADIO_PAGE_RACE_PILOT_MAIN, 1, this.uidHex);
            if (!this.consumeSpecialFrame(ef) && ef.kind === "race_event_info") {
              this.raceEventInfo = ef;
            }
          }
          if (this.raceMain?.hasNextHeat || this.raceMain?.heatLive) {
            const hf = await this.client.pollPage(RADIO_PAGE_RACE_PILOT_MAIN, 0x80, this.uidHex);
            if (!this.consumeSpecialFrame(hf) && hf.kind === "race_heat_detail") {
              this.raceHeatSeats = hf.seats;
            }
          } else {
            this.raceHeatSeats = [];
          }
        } else if (this.raceTab === "queue") {
          await this.pollRaceQueue();
        } else {
          await this.pollRaceStandings();
        }
      }

      if (this.profileSheetOpen && (forceFull || !this.profileFrame)) {
        const page =
          this.opMode === "race" ? RADIO_PAGE_RACE_PILOT_MAIN : RADIO_PAGE_PRAC_PILOT_MAIN;
        const pf = await this.client.pollPage(page, 2, this.uidHex);
        if (!this.consumeSpecialFrame(pf) && pf.kind === "pilot_profile") {
          this.profileFrame = pf;
        }
      }
    } catch (err) {
      this.connectedOk = false;
      this.lastPollError = err instanceof Error ? err.message : String(err);
    } finally {
      this.pollInFlight = false;
      this.render();
    }
  }

  private async pollClaimRoster(): Promise<void> {
    const rows: ClaimPilotRow[] = [];
    const base = Math.max(0, this.claimPageStart);
    const first = await this.client.pollPage(
      RADIO_PAGE_PILOT_CLAIM_UID,
      0x80 | (base & 0x7f),
      this.uidHex
    );
    if (this.consumeSpecialFrame(first) || first.kind !== "claim_uid") return;
    this.claimTotal = first.total;
    rows.push(...first.rows);
    const pageLimit = Math.min(first.total, base + 8);
    for (let nextOff = base + 2; nextOff < pageLimit; nextOff += 2) {
      const f = await this.client.pollPage(
        RADIO_PAGE_PILOT_CLAIM_UID,
        0x80 | (nextOff & 0x7f),
        this.uidHex
      );
      if (this.consumeSpecialFrame(f) || f.kind !== "claim_uid") break;
      rows.push(...f.rows);
    }
    this.claimRows = rows;
  }

  private async pollPracticeChannelBand(band: number): Promise<void> {
    const b = Math.max(1, Math.min(6, band));
    const cf = await this.client.pollPage(
      RADIO_PAGE_PRAC_PILOT_MAIN,
      0x80 | ((b & 0x07) << 1),
      this.uidHex
    );
    if (!this.consumeSpecialFrame(cf) && cf.kind === "prac_channels") {
      this.pracChannels = cf;
    }
    const names: string[] = new Array(8).fill("");
    for (const half of [0, 1] as const) {
      const nf = await this.client.pollPage(
        RADIO_PAGE_PRAC_PILOT_MAIN,
        0x90 | ((b & 0x07) << 1) | half,
        this.uidHex
      );
      if (!this.consumeSpecialFrame(nf) && nf.kind === "prac_ch_names12") {
        for (let i = 0; i < 4; i++) {
          names[half * 4 + i] = nf.names[i] || "";
        }
      }
    }
    this.pracChOwnerNames[b] = names;
  }

  private async pollPracticeHistory(): Promise<void> {
    const hf = await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_HIST, 0x80, this.uidHex);
    if (!this.consumeSpecialFrame(hf) && hf.kind === "prac_hist_paged") {
      this.pracHistTotal = hf.totalLaps;
      this.pracHistRows = hf.laps;
    }
    const sf = await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_HIST, 0, this.uidHex);
    if (!this.consumeSpecialFrame(sf) && sf.kind === "prac_hist_summary") {
      this.pracLeaders = sf.leaders;
    }
  }

  private async pollRaceQueue(): Promise<void> {
    const startPair = Math.max(0, this.raceQueueStartPair);
    const first = await this.client.pollPage(
      RADIO_PAGE_RACE_PILOT_BOARD,
      0x80 | (startPair & 0x3f),
      this.uidHex
    );
    if (this.consumeSpecialFrame(first) || first.kind !== "race_queue") return;
    this.raceQueueMeta = {
      isOpenQual: first.isOpenQual,
      canSelfJoin: first.canSelfJoin,
      holdsUpcomingSeat: first.holdsUpcomingSeat,
      totalRows: first.totalRows,
      currentRelRow: first.currentRelRow,
      myNextRelRow: first.myNextRelRow,
    };
    const combined: RaceQueueHeatRow[] = [...first.rows];
    const totalPairs = Math.ceil(first.totalRows / 2);
    for (let p = startPair + 1; p < Math.min(totalPairs, startPair + 3); p++) {
      const f = await this.client.pollPage(
        RADIO_PAGE_RACE_PILOT_BOARD,
        0x80 | (p & 0x3f),
        this.uidHex
      );
      if (this.consumeSpecialFrame(f) || f.kind !== "race_queue") break;
      combined.push(...f.rows);
    }
    this.raceQueueRows = combined;
  }

  private async pollRaceStandings(): Promise<void> {
    const start = Math.max(0, this.standingsStart);
    const rows: RaceStandingsRow[] = [];
    const first = await this.client.pollPage(
      RADIO_PAGE_RACE_PILOT_STATS,
      0x80 | (start & 0x7f),
      this.uidHex
    );
    if (this.consumeSpecialFrame(first) || first.kind !== "race_standings") return;
    this.standingsTotal = first.totalStandings;
    this.standingsCutline = first.cutline;
    this.standingsQualCutline = first.isQualCutline;
    this.standingsMyRank = first.myRank;
    rows.push(...first.rows);

    if (start + 4 < first.totalStandings) {
      const second = await this.client.pollPage(
        RADIO_PAGE_RACE_PILOT_STATS,
        0x80 | ((start + 4) & 0x7f),
        this.uidHex
      );
      if (!this.consumeSpecialFrame(second) && second.kind === "race_standings") {
        rows.push(...second.rows);
      }
    }

    // Hydrate 11-char callsigns from Page 0x21
    const nameMap = new Map<number, string>();
    for (const nameOff of [start, start + 4]) {
      if (nameOff >= first.totalStandings) break;
      const nf = await this.client.pollPage(
        RADIO_PAGE_STANDINGS_NAMES,
        nameOff & 0x7f,
        this.uidHex
      );
      if (!this.consumeSpecialFrame(nf) && nf.kind === "standings_names") {
        for (const entry of nf.names) {
          if (entry.callsign) nameMap.set(entry.rank, entry.callsign);
        }
      }
    }
    for (const r of rows) {
      const full = nameMap.get(r.rank);
      if (full) r.callsign = full;
    }
    this.standingsRows = rows;
  }

  private async runCommand(
    page: number,
    offset: number,
    cmd: number,
    arg0 = 0,
    arg1 = 0,
    extraAscii = ""
  ): Promise<boolean> {
    if (this.busyAction) return false;
    this.busyAction = true;
    try {
      const res = await this.client.sendCommand(
        page,
        offset,
        this.uidHex,
        cmd,
        arg0,
        arg1,
        extraAscii
      );
      if (this.consumeSpecialFrame(res)) {
        return res.kind !== "error";
      }
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
      return false;
    } finally {
      this.busyAction = false;
      await this.pollNow(true);
    }
  }

  private bindRootEvents(): void {
    this.root.addEventListener("click", (e) => {
      if (handleLocalePillClick(e.target)) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const themeBtn = target.closest<HTMLButtonElement>("[data-fly-set-theme]");
      if (themeBtn) {
        const next = (themeBtn.dataset.flySetTheme === "light" ? "light" : "dark") as AppTheme;
        setAppTheme(next);
        return;
      }

      if (target.closest("[data-fly-toggle-audio]")) {
        const on = this.audio.toggle();
        showToast(
          on ? tx("Pocket audio callouts turned on.") : tx("Pocket audio callouts muted."),
          "info",
          { title: tx("Pocket audio"), durationMs: 2200 }
        );
        return;
      }

      if (target.closest("[data-fly-open-profile]")) {
        this.profileSheetOpen = true;
        this.profileUidRevealed = false;
        this.render();
        void this.pollNow(true);
        return;
      }

      if (target.closest("[data-fly-close-profile]") || target.classList.contains("fly-sheet-backdrop")) {
        if (target.classList.contains("fly-sheet-backdrop")) {
          if (target.dataset.sheetKind === "picker") {
            this.pracPickerOpen = false;
          } else if (target.dataset.sheetKind === "profile") {
            this.profileSheetOpen = false;
          }
          this.render();
          return;
        }
        this.profileSheetOpen = false;
        this.render();
        return;
      }

      if (target.closest("[data-fly-toggle-profile-uid]")) {
        this.profileUidRevealed = !this.profileUidRevealed;
        this.render();
        return;
      }

      if (target.closest("[data-fly-retry-connect]")) {
        void (async () => {
          this.client.destroy();
          window.location.reload();
        })();
        return;
      }

      if (target.closest("[data-fly-phrase-eye]")) {
        this.phraseRevealed = !this.phraseRevealed;
        this.render();
        return;
      }

      if (target.closest("[data-fly-phrase-clear]")) {
        this.phraseInput = "";
        this.render();
        this.root.querySelector<HTMLInputElement>("#fly-phrase-input")?.focus();
        return;
      }

      if (target.closest("[data-fly-switch-uid]")) {
        this.profileSheetOpen = false;
        this.writeStoredUid("");
        this.phraseInput = "";
        this.uidBound = false;
        this.unifiedStatus = null;
        this.render();
        return;
      }

      if (target.closest("[data-fly-checkout-event]")) {
        const roleArg = this.opMode === "race" ? 3 : 2;
        this.profileSheetOpen = false;
        void this.runCommand(RADIO_PAGE_DIR_SESSIONS, 0x80, RADIO_CMD_PILOT_SIGN_OUT, roleArg, 0x02);
        return;
      }

      if (target.closest("[data-fly-unpair-uid]")) {
        openConfirmModal({
          title: tx("Unpair ELRS UID from pilot"),
          messageHtml: `<p>${esc(tx("Remove your ExpressLRS UID from this pilot profile on the timer? You can claim a pilot slot again at any time."))}</p>`,
          confirmLabel: tx("Unpair UID"),
          cancelLabel: tx("Cancel"),
          onConfirm: async () => {
            const roleArg = this.opMode === "race" ? 3 : 2;
            this.profileSheetOpen = false;
            await this.runCommand(RADIO_PAGE_DIR_SESSIONS, 0x80, RADIO_CMD_PILOT_SIGN_OUT, roleArg, 0);
          },
        });
        return;
      }

      const claimBtn = target.closest<HTMLButtonElement>("[data-fly-claim-slot]");
      if (claimBtn) {
        const slot = Number(claimBtn.dataset.flyClaimSlot) || 0;
        if (slot > 0) {
          const roleArg = this.opMode === "race" ? 3 : 2;
          void this.runCommand(
            RADIO_PAGE_PILOT_CLAIM_UID,
            0x80,
            RADIO_CMD_PILOT_CLAIM_SLOT,
            slot,
            roleArg,
            this.phraseInput.trim()
          );
        }
        return;
      }

      if (target.closest("[data-fly-claim-clear-search]")) {
        this.claimSearchQuery = "";
        this.claimPageStart = 0;
        void this.runCommand(RADIO_PAGE_PILOT_CLAIM_UID, 0x80, RADIO_CMD_PILOT_CLAIM_FILTER, 0, 0, "");
        return;
      }

      const claimPageBtn = target.closest<HTMLButtonElement>("[data-fly-claim-page]");
      if (claimPageBtn) {
        const dir = claimPageBtn.dataset.flyClaimPage;
        if (dir === "prev") {
          this.claimPageStart = Math.max(0, this.claimPageStart - 8);
        } else if (dir === "next" && this.claimPageStart + 8 < this.claimTotal) {
          this.claimPageStart += 8;
        }
        void this.pollNow(false);
        return;
      }

      if (target.closest("[data-fly-toggle-create]")) {
        this.showCreateForm = !this.showCreateForm;
        this.render();
        return;
      }

      const pracTabBtn = target.closest<HTMLButtonElement>("[data-fly-prac-tab]");
      if (pracTabBtn) {
        const next = pracTabBtn.dataset.flyPracTab === "history" ? "history" : "main";
        if (this.pracTab !== next) {
          this.pracTab = next;
          this.render();
          void this.pollNow(true);
        }
        return;
      }

      const raceTabBtn = target.closest<HTMLButtonElement>("[data-fly-race-tab]");
      if (raceTabBtn) {
        const raw = raceTabBtn.dataset.flyRaceTab;
        const next: RaceTab = raw === "queue" ? "queue" : raw === "standings" ? "standings" : "main";
        if (this.raceTab !== next) {
          this.raceTab = next;
          this.render();
          void this.pollNow(true);
        }
        return;
      }

      if (target.closest("[data-fly-open-ch-picker]")) {
        this.pracPickerOpen = true;
        this.pracPickerBand = this.pracMyLaps?.myBand || this.unifiedStatus?.myBand || 1;
        this.render();
        void this.pollNow(false);
        return;
      }

      if (target.closest("[data-fly-close-ch-picker]")) {
        this.pracPickerOpen = false;
        this.render();
        return;
      }

      const bandBtn = target.closest<HTMLButtonElement>("[data-fly-picker-band]");
      if (bandBtn) {
        const b = Number(bandBtn.dataset.flyPickerBand) || 1;
        this.pracPickerBand = b;
        this.render();
        void this.pollPracticeChannelBand(b).then(() => this.render());
        return;
      }

      const pickChBtn = target.closest<HTMLButtonElement>("[data-fly-claim-bandch]");
      if (pickChBtn) {
        const packed = Number(pickChBtn.dataset.flyClaimBandch) || 0;
        if (packed > 0) {
          this.pracPickerOpen = false;
          void this.runCommand(RADIO_PAGE_PRAC_PILOT_MAIN, 4, RADIO_CMD_PILOT_PRAC_CLAIM_CH, packed, 0);
        }
        return;
      }

      if (target.closest("[data-fly-toggle-pit]")) {
        void this.runCommand(RADIO_PAGE_PRAC_PILOT_MAIN, 4, RADIO_CMD_PILOT_PRAC_TOGGLE_PIT, 0, 0);
        return;
      }

      if (target.closest("[data-fly-toggle-airborne]")) {
        const nextArmed = this.pracMyLaps?.isAirborne ? 0 : 1;
        void this.runCommand(RADIO_PAGE_PRAC_PILOT_MAIN, 4, RADIO_CMD_PILOT_ARM_STATE, nextArmed, 0);
        return;
      }

      const scratchBtn = target.closest<HTMLButtonElement>("[data-fly-scratch-lap]");
      if (scratchBtn) {
        const lo16 = Number(scratchBtn.dataset.flyScratchLap) || 0;
        if (lo16 > 0) {
          void this.runCommand(
            RADIO_PAGE_PRAC_PILOT_HIST,
            0x80,
            RADIO_CMD_PILOT_PRAC_SCRATCH_OWN_LAP,
            lo16 & 0xff,
            (lo16 >> 8) & 0xff
          );
        }
        return;
      }

      const delLapBtn = target.closest<HTMLButtonElement>("[data-fly-delete-lap]");
      if (delLapBtn) {
        const lo16 = Number(delLapBtn.dataset.flyDeleteLap) || 0;
        const lapNum = delLapBtn.dataset.lapNum || "";
        if (lo16 > 0) {
          openConfirmModal({
            title: tx("Delete lap"),
            messageHtml: `<p>${esc(tx("Permanently delete lap #{num} from this practice session?", { num: lapNum }))}</p>`,
            confirmLabel: tx("Delete lap"),
            cancelLabel: tx("Cancel"),
            danger: true,
            onConfirm: async () => {
              await this.runCommand(
                RADIO_PAGE_PRAC_PILOT_HIST,
                0x80,
                RADIO_CMD_PILOT_PRAC_DELETE_OWN_LAP,
                lo16 & 0xff,
                (lo16 >> 8) & 0xff
              );
            },
          });
        }
        return;
      }

      if (target.closest("[data-fly-clear-own-laps]")) {
        openConfirmModal({
          title: tx("Clear all your laps"),
          messageHtml: `<p>${esc(tx("Permanently delete all of your recorded laps in this practice session?"))}</p>`,
          confirmLabel: tx("Clear laps"),
          cancelLabel: tx("Cancel"),
          danger: true,
          onConfirm: async () => {
            this.pracHistBase = 0;
            await this.runCommand(
              RADIO_PAGE_PRAC_PILOT_HIST,
              0x80,
              RADIO_CMD_PILOT_PRAC_CLEAR_OWN_LAPS,
              0,
              0
            );
          },
        });
        return;
      }

      const histPageBtn = target.closest<HTMLButtonElement>("[data-fly-hist-page]");
      if (histPageBtn) {
        const dir = histPageBtn.dataset.flyHistPage;
        let nextBase = this.pracHistBase;
        if (dir === "prev") {
          nextBase = Math.max(0, nextBase - 8);
        } else if (dir === "next" && nextBase + 8 < this.pracHistTotal) {
          nextBase = nextBase + 8;
        }
        if (nextBase !== this.pracHistBase) {
          this.pracHistBase = nextBase;
          void this.runCommand(
            RADIO_PAGE_PRAC_PILOT_HIST,
            0x80,
            RADIO_CMD_PILOT_HIST_SEEK,
            nextBase & 0xff,
            (nextBase >> 8) & 0x07
          );
        }
        return;
      }

      if (target.closest("[data-fly-toggle-ready]")) {
        const rm = this.raceMain;
        if (rm?.hasNextHeat) {
          const wantArg0 = rm.isReady ? 2 : 1;
          void this.runCommand(
            RADIO_PAGE_RACE_PILOT_MAIN,
            0,
            RADIO_CMD_PILOT_TOGGLE_READY,
            wantArg0,
            1
          );
        } else if (rm?.isOpenQual) {
          void this.runCommand(
            RADIO_PAGE_RACE_PILOT_MAIN,
            0,
            RADIO_CMD_PILOT_ZIPPYQ_QUICK_JOIN,
            0,
            0
          );
        }
        return;
      }

      if (target.closest("[data-fly-sync-vtx]")) {
        const page =
          this.opMode === "race" ? RADIO_PAGE_RACE_PILOT_MAIN : RADIO_PAGE_PRAC_PILOT_MAIN;
        void this.runCommand(page, 0, RADIO_CMD_PILOT_SYNC_MY_VTX, 0, 0);
        return;
      }

      if (target.closest("[data-fly-quick-join-queue]")) {
        void this.runCommand(
          RADIO_PAGE_RACE_PILOT_BOARD,
          0x80,
          RADIO_CMD_PILOT_ZIPPYQ_QUICK_JOIN,
          0,
          0
        );
        return;
      }

      if (target.closest("[data-fly-leave-queue]")) {
        void this.runCommand(
          RADIO_PAGE_RACE_PILOT_BOARD,
          0x80,
          RADIO_CMD_PILOT_ZIPPYQ_LEAVE,
          0,
          0
        );
        return;
      }

      const queueCellBtn = target.closest<HTMLButtonElement>("[data-fly-queue-cell]");
      if (queueCellBtn) {
        const relRow = Number(queueCellBtn.dataset.relRow) || 0;
        const seatIndex1 = Number(queueCellBtn.dataset.seatIndex1) || 1;
        const heatLabel = queueCellBtn.dataset.heatLabel || "";
        const isLeaving = queueCellBtn.dataset.isMe === "1";
        const flags = isLeaving ? 0x80 : 0x40;
        void this.runCommand(
          RADIO_PAGE_RACE_PILOT_BOARD,
          0x80,
          RADIO_CMD_PILOT_ZIPPYQ_JOIN_CELL,
          relRow,
          (seatIndex1 & 0x0f) | flags,
          heatLabel
        );
        return;
      }

      const queuePageBtn = target.closest<HTMLButtonElement>("[data-fly-queue-page]");
      if (queuePageBtn) {
        const dir = queuePageBtn.dataset.flyQueuePage;
        const totalPairs = Math.ceil((this.raceQueueMeta?.totalRows ?? 0) / 2);
        if (dir === "prev") {
          this.raceQueueStartPair = Math.max(0, this.raceQueueStartPair - 3);
        } else if (dir === "next" && this.raceQueueStartPair + 3 < totalPairs) {
          this.raceQueueStartPair += 3;
        }
        void this.pollNow(false);
        return;
      }

      const standingsPageBtn = target.closest<HTMLButtonElement>("[data-fly-standings-page]");
      if (standingsPageBtn) {
        const dir = standingsPageBtn.dataset.flyStandingsPage;
        if (dir === "prev") {
          this.standingsStart = Math.max(0, this.standingsStart - 8);
        } else if (dir === "next" && this.standingsStart + 8 < this.standingsTotal) {
          this.standingsStart += 8;
        }
        void this.pollNow(false);
        return;
      }

      if (target.closest("[data-fly-ack-notice]")) {
        const notice = this.activeNotice;
        this.activeNotice = null;
        this.render();
        if (notice) {
          void this.runCommand(
            RADIO_PAGE_DIR_SESSIONS,
            0x80,
            RADIO_CMD_ADMIN_ACK_NOTICE,
            notice.noticeSeq,
            0
          );
        }
        return;
      }
    });

    this.root.addEventListener("input", (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target instanceof HTMLInputElement && target.id === "fly-phrase-input") {
        this.phraseInput = target.value;
        this.syncPhraseDerivedPreview();
        return;
      }
      if (target instanceof HTMLInputElement && target.id === "fly-create-callsign") {
        this.createCallsign = target.value;
        return;
      }
      if (target instanceof HTMLInputElement && target.id === "fly-claim-search") {
        this.claimSearchQuery = target.value;
        return;
      }
    });

    this.root.addEventListener("change", (e) => {
      if (handleLocaleSelectChange(e.target)) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (target instanceof HTMLSelectElement && target.id === "fly-demo-pilot-select") {
        this.selectDemoPreset(target.value);
        return;
      }
      if (target instanceof HTMLSelectElement && target.id === "fly-create-band") {
        this.createBand = Number(target.value) || 1;
        this.render();
        return;
      }
      if (target instanceof HTMLSelectElement && target.id === "fly-create-ch") {
        this.createCh = Number(target.value) || 1;
        return;
      }
    });

    this.root.addEventListener("submit", (e) => {
      const form = (e.target as HTMLElement | null)?.closest("form");
      if (!form) return;
      e.preventDefault();

      if (form.id === "fly-signin-form") {
        const resolvedUid = resolveValidPilotUid(this.phraseInput);
        if (!resolvedUid) {
          showToast(
            tx("Enter at least 6 characters for a binding phrase or a 6-byte UID."),
            "warn",
            { title: tx("Check binding phrase") }
          );
          return;
        }
        this.audio.warmAudio();
        this.claimPageStart = 0;
        this.writeStoredUid(resolvedUid);
        void this.pollNow(true);
        return;
      }

      if (form.id === "fly-claim-search-form") {
        this.claimPageStart = 0;
        void this.runCommand(
          RADIO_PAGE_PILOT_CLAIM_UID,
          0x80,
          RADIO_CMD_PILOT_CLAIM_FILTER,
          0,
          0,
          this.claimSearchQuery.trim()
        );
        return;
      }

      if (form.id === "fly-create-pilot-form") {
        const name = this.createCallsign.trim();
        if (!name) {
          showToast(tx("Enter a pilot callsign first."), "warn");
          return;
        }
        const packed = packBandChByte(this.createBand, this.createCh);
        const flags = this.opMode === "practice" ? 0x01 : 0x00;
        this.showCreateForm = false;
        void this.runCommand(
          RADIO_PAGE_PILOT_CLAIM_UID,
          0x80,
          RADIO_CMD_PILOT_CREATE_AND_CLAIM,
          packed,
          flags,
          name
        );
      }
    });
  }

  private syncPhraseDerivedPreview(): void {
    const previewEl = this.root.querySelector<HTMLElement>("[data-fly-uid-preview]");
    const clearBtn = this.root.querySelector<HTMLButtonElement>("[data-fly-phrase-clear]");
    const wrapEl = this.root.querySelector<HTMLElement>("[data-fly-phrase-wrap]");
    if (clearBtn) {
      clearBtn.hidden = this.phraseInput.length === 0;
    }
    if (wrapEl) {
      wrapEl.classList.toggle("has-clear", this.phraseInput.length > 0);
      wrapEl.classList.toggle("has-two-actions", this.phraseInput.length > 0);
    }
    if (!previewEl) return;
    const resolvedUid = resolveValidPilotUid(this.phraseInput);
    if (!resolvedUid) {
      previewEl.textContent = "—";
    } else if (!this.phraseRevealed) {
      previewEl.textContent = "••••••••••••";
    } else {
      previewEl.textContent = formatElrsUidColon(resolvedUid);
    }
  }

  private ensureShell(): void {
    if (this.shellBuilt) return;
    this.shellBuilt = true;
    this.root.innerHTML = `
      <div class="fly-shell" data-testid="fly-shell">
        <header class="fly-topbar" data-fly-topbar></header>
        <div class="fly-demo-slot" data-fly-demo-bar></div>
        <main class="fly-main" data-fly-body></main>
        <div data-fly-overlays></div>
      </div>
    `;
  }

  private renderTopBar(): void {
    const topEl = this.root.querySelector<HTMLElement>("[data-fly-topbar]");
    if (!topEl) return;

    const mode = this.client.getMode();
    const audioOn = this.audio.isEnabled();
    const callsign =
      this.pracMyLaps?.fullCallsign ||
      this.raceMain?.myCallsign ||
      this.unifiedStatus?.myCallsign ||
      "";
    const band =
      (this.opMode === "practice" ? this.pracMyLaps?.myBand : this.raceMain?.myBand) ??
      this.unifiedStatus?.myBand ??
      0;
    const ch =
      (this.opMode === "practice" ? this.pracMyLaps?.myCh : this.raceMain?.myCh) ??
      this.unifiedStatus?.myCh ??
      0;
    const chTag = formatBandCh(band, ch);

    const dotLive = this.connectedOk && mode !== "radio_link_disabled";
    const dotTone = dotLive ? "var(--good)" : "var(--text-3)";

    let statusPillHtml = "";
    if (this.uidBound && callsign) {
      statusPillHtml = `
        <button
          type="button"
          class="pill fly-identity-pill"
          data-fly-open-profile
          data-testid="fly-identity-pill"
          title="${esc(tx("Pilot profile & preferences"))}"
        >
          <span class="dot ${dotLive ? "is-live" : ""}" style="--c:${dotTone}"></span>
          <span class="fly-identity-name" data-callsign>${esc(callsign)}</span>
          ${chTag ? `<span class="fly-identity-ch mono">${esc(chTag)}</span>` : ""}
        </button>
      `;
    } else {
      statusPillHtml = `
        <button
          type="button"
          class="pill fly-identity-pill"
          data-fly-open-profile
          data-testid="fly-status-pill"
          title="${esc(tx("Preferences"))}"
        >
          <span class="dot ${dotLive ? "is-live" : ""}" style="--c:${dotTone}"></span>
          <span>${esc(mode === "probing" || mode === "booting_wasm" ? tx("Connecting") : tx("Sign in"))}</span>
        </button>
      `;
    }

    const audioLabel = audioOn ? tx("Mute pocket audio") : tx("Turn on pocket audio");
    topEl.innerHTML = `
      <div class="fly-brand">
        <span class="brand-mark fly-brand-mark">${icons.slaprf(18)}</span>
        <div class="fly-brand-copy">
          <span class="brand-name" data-no-i18n>SlapRF Fly</span>
        </div>
      </div>
      <div class="fly-topbar-actions">
        ${statusPillHtml}
        <button
          type="button"
          class="btn btn-sm btn-icon btn-ghost ${audioOn ? "fly-audio-on" : ""}"
          data-fly-toggle-audio
          data-testid="fly-audio-toggle"
          title="${esc(audioLabel)}"
          aria-label="${esc(audioLabel)}"
        >${audioOn ? icons.speaker(17) : icons.speakerOff(17)}</button>
        <button
          type="button"
          class="btn btn-sm btn-icon btn-ghost"
          data-fly-open-profile
          data-testid="fly-prefs-btn"
          title="${esc(tx("Pilot profile & preferences"))}"
          aria-label="${esc(tx("Pilot profile & preferences"))}"
        >${icons.sliders(17)}</button>
      </div>
    `;
  }

  private renderDemoBar(): void {
    const slot = this.root.querySelector<HTMLElement>("[data-fly-demo-bar]");
    if (!slot) return;
    if (!this.client.isDemoMode()) {
      if (slot.innerHTML !== "") slot.innerHTML = "";
      return;
    }
    const mode: FlyRuntimeMode = this.client.getMode();
    const synced = mode === "synced_app_tab";
    const badgeCls = synced ? "badge badge-good" : "badge fly-pill-info";
    const badgeText = synced ? tx("Synced with SlapRF") : tx("Interactive demo");

    const optionsHtml = DEMO_PILOT_PRESETS.map((p) => {
      const selected = p.id === this.demoPresetId ? "selected" : "";
      const label = p.unpaired
        ? `${p.callsign} (${tx("Sign-in flow")})`
        : `${p.callsign}`;
      const sub = p.unpaired ? "" : p.phrase;
      return `<option value="${esc(p.id)}" data-sub="${esc(sub)}" ${selected}>${esc(label)}</option>`;
    }).join("");

    const key = `${mode}:${this.demoPresetId}`;
    if (slot.dataset.renderKey === key) return;
    slot.dataset.renderKey = key;

    slot.innerHTML = `
      <div class="fly-demo-bar" data-testid="fly-demo-bar">
        <span class="${badgeCls}">${esc(badgeText)}</span>
        <div class="fly-demo-picker">
          <select
            id="fly-demo-pilot-select"
            class="input input-sm"
            data-testid="fly-demo-pilot-select"
            aria-label="${esc(tx("Demo pilot"))}"
          >${optionsHtml}</select>
        </div>
      </div>
    `;
    scanCustomSelects(slot);
  }

  private render(): void {
    this.ensureShell();
    this.renderTopBar();
    this.renderDemoBar();

    const activeEl = document.activeElement;
    const typingInField =
      activeEl instanceof HTMLInputElement &&
      this.root.contains(activeEl) &&
      (activeEl.id === "fly-phrase-input" ||
        activeEl.id === "fly-claim-search" ||
        activeEl.id === "fly-create-callsign");

    const bodyEl = this.root.querySelector<HTMLElement>("[data-fly-body]");
    if (bodyEl) {
      const mode = this.client.getMode();
      let nextBodyHtml = "";
      let screenKey = "";
      if (mode === "radio_link_disabled") {
        screenKey = "disabled";
        nextBodyHtml = this.renderDisabledScreen();
      } else if (!this.uidHex || !this.uidBound) {
        screenKey = `signin:${Boolean(this.uidHex)}:${this.showCreateForm}:${this.phraseRevealed}`;
        nextBodyHtml = this.renderSignInAndClaimScreen();
      } else if (this.opMode === "practice") {
        screenKey = `prac:${this.pracTab}`;
        nextBodyHtml = this.renderPracticeScreen();
      } else {
        screenKey = `race:${this.raceTab}`;
        nextBodyHtml = this.renderRaceScreen();
      }

      if (!typingInField || this.lastBodyKey !== screenKey) {
        this.lastBodyKey = screenKey;
        bodyEl.innerHTML = nextBodyHtml;
        scanCustomSelects(bodyEl);
      }
    }

    const overlayEl = this.root.querySelector<HTMLElement>("[data-fly-overlays]");
    if (overlayEl) {
      overlayEl.innerHTML =
        this.renderChannelPickerSheet() +
        this.renderProfileSheet() +
        this.renderAdminNoticeModal();
      scanCustomSelects(overlayEl);
      syncLocaleSelectsInRoot(overlayEl);
    }
    syncLocaleSelectsInRoot(this.root);
  }

  private renderDisabledScreen(): string {
    return `
      <section class="card fly-card" data-testid="fly-disabled-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.wifi(14)}
            <strong>${esc(tx("Radio Link is turned off"))}</strong>
          </div>
        </div>
        <div class="fly-card-body">
          <p class="fly-muted-copy">${esc(
            tx("Ask the Race Director to turn on SlapRF Link in Settings, then reconnect.")
          )}</p>
          <div class="fly-actions-end">
            <button type="button" class="btn btn-armed" data-fly-retry-connect>
              ${icons.reset(14)}
              <span>${esc(tx("Retry connection"))}</span>
            </button>
          </div>
        </div>
      </section>
    `;
  }

  private renderSignInAndClaimScreen(): string {
    const resolvedUid = resolveValidPilotUid(this.phraseInput);
    const hasPhrase = this.phraseInput.length > 0;
    const uidPreview = !resolvedUid
      ? "—"
      : this.phraseRevealed
        ? formatElrsUidColon(resolvedUid)
        : "••••••••••••";

    const stepACard = `
      <section class="card fly-card" data-testid="fly-signin-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.elrs(14)}
            <strong>${esc(tx("Pilot sign-in"))}</strong>
          </div>
          ${this.uidHex ? `<span class="badge">${esc(tx("UID ready"))}</span>` : ""}
        </div>
        <form id="fly-signin-form" class="fly-card-body" novalidate>
          <div class="field">
            <label for="fly-phrase-input">${esc(
              tx("ExpressLRS binding phrase or passphrase")
            )}</label>
            <div
              class="flasher-pass-wrap ai-key-pass-wrap ${hasPhrase ? "has-clear has-two-actions" : ""}"
              data-fly-phrase-wrap
            >
              <input
                id="fly-phrase-input"
                type="${this.phraseRevealed ? "text" : "password"}"
                class="input flasher-pass-input mono"
                data-testid="fly-phrase-input"
                autocomplete="off"
                autocapitalize="none"
                spellcheck="false"
                placeholder="${esc(tx("6+ chars or 6-byte UID"))}"
                value="${esc(this.phraseInput)}"
              />
              <div class="ai-key-inline-actions">
                <button
                  type="button"
                  class="ai-key-inline-btn ai-key-clear-btn"
                  data-fly-phrase-clear
                  title="${esc(tx("Clear binding phrase"))}"
                  aria-label="${esc(tx("Clear binding phrase"))}"
                  ${hasPhrase ? "" : "hidden"}
                >${icons.close(16)}</button>
                <button
                  type="button"
                  class="ai-key-inline-btn"
                  data-fly-phrase-eye
                  data-testid="fly-phrase-eye"
                  title="${esc(this.phraseRevealed ? tx("Hide binding phrase") : tx("Show binding phrase"))}"
                  aria-label="${esc(this.phraseRevealed ? tx("Hide binding phrase") : tx("Show binding phrase"))}"
                >${this.phraseRevealed ? icons.eyeOff(17) : icons.eye(17)}</button>
              </div>
            </div>
            <div class="fly-field-hint">
              <span>${esc(tx("Hashed locally in your browser. Non-ELRS pilots can enter any personal passphrase."))}</span>
              <span class="mono fly-uid-preview" data-fly-uid-preview>${esc(uidPreview)}</span>
            </div>
          </div>
          <div class="fly-actions-end">
            ${
              this.uidHex
                ? `<button type="button" class="btn" data-fly-switch-uid>${esc(tx("Reset"))}</button>`
                : ""
            }
            <button type="submit" class="btn btn-armed" data-testid="fly-signin-submit">
              ${icons.check(14)}
              <span>${esc(this.uidHex ? tx("Update phrase") : tx("Continue"))}</span>
            </button>
          </div>
        </form>
      </section>
    `;

    if (!this.uidHex) {
      return stepACard + this.renderSignInFooterBar();
    }

    const rosterRowsHtml =
      this.claimRows.length === 0
        ? `<div class="empty">${esc(
            this.claimSearchQuery
              ? tx("No pilots match that filter.")
              : tx("No pilot slots yet. Create and claim your callsign below.")
          )}</div>`
        : `<div class="fly-list">
            ${this.claimRows
              .map((r) => {
                const chTag = formatBandCh(r.band, r.ch);
                return `
                  <div class="fly-list-row" data-testid="fly-claim-row-${r.slotIndex}">
                    <div class="fly-row-main">
                      <span class="fly-row-title" data-callsign>${esc(r.callsign || `Pilot ${r.slotIndex}`)}</span>
                      <span class="fly-row-meta">
                        ${chTag ? `<span class="badge mono">${esc(chTag)}</span>` : ""}
                        ${
                          r.hasElrsUid
                            ? `<span class="fly-row-ico" title="${esc(tx("Paired to an ExpressLRS UID"))}" aria-label="${esc(tx("Paired to an ExpressLRS UID"))}">${icons.lock(13)}</span>`
                            : ""
                        }
                      </span>
                    </div>
                    <button
                      type="button"
                      class="btn btn-sm"
                      data-fly-claim-slot="${r.slotIndex}"
                      data-testid="fly-claim-btn-${r.slotIndex}"
                    >${esc(tx("Claim"))}</button>
                  </div>
                `;
              })
              .join("")}
          </div>`;

    const hasPages = this.claimTotal > 8;
    const paginationHtml = hasPages
      ? `<div class="fly-pager">
          <button type="button" class="btn btn-sm" data-fly-claim-page="prev" ${this.claimPageStart <= 0 ? "disabled" : ""}>${esc(tx("Previous"))}</button>
          <span class="mono fly-pager-info">${this.claimPageStart + 1}-${Math.min(this.claimTotal, this.claimPageStart + this.claimRows.length)} / ${this.claimTotal}</span>
          <button type="button" class="btn btn-sm" data-fly-claim-page="next" ${this.claimPageStart + 8 >= this.claimTotal ? "disabled" : ""}>${esc(tx("Next"))}</button>
        </div>`
      : "";

    const bandOpts = [1, 2, 3, 4, 5, 6]
      .map(
        (b) =>
          `<option value="${b}" ${this.createBand === b ? "selected" : ""}>${esc(BAND_NAMES[b])} (${esc(BAND_LETTERS[b])})</option>`
      )
      .join("");
    const chOpts = [1, 2, 3, 4, 5, 6, 7, 8]
      .map((c) => {
        const mhz = bandChFrequencyMhz(this.createBand, c);
        return `<option value="${c}" ${this.createCh === c ? "selected" : ""}>${esc(BAND_LETTERS[this.createBand])}${c}${mhz ? ` · ${mhz} MHz` : ""}</option>`;
      })
      .join("");

    const createCardHtml = `
      <section class="card fly-card" data-testid="fly-create-pilot-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.pilot(14)}
            <strong>${esc(tx("New to the roster?"))}</strong>
          </div>
          <button type="button" class="btn btn-sm btn-ghost" data-fly-toggle-create data-testid="fly-toggle-create">
            ${esc(this.showCreateForm ? tx("Hide") : tx("Add pilot"))}
          </button>
        </div>
        ${
          this.showCreateForm
            ? `<form id="fly-create-pilot-form" class="fly-card-body">
                <div class="field">
                  <label for="fly-create-callsign">${esc(tx("Callsign"))}</label>
                  <input
                    id="fly-create-callsign"
                    type="text"
                    class="input"
                    maxlength="16"
                    data-testid="fly-create-callsign"
                    placeholder="${esc(tx("Up to 16 characters"))}"
                    value="${esc(this.createCallsign)}"
                  />
                </div>
                ${
                  this.opMode === "practice"
                    ? `<div class="fly-grid-2">
                        <div class="field">
                          <label for="fly-create-band">${esc(tx("Band"))}</label>
                          <select id="fly-create-band" class="input">${bandOpts}</select>
                        </div>
                        <div class="field">
                          <label for="fly-create-ch">${esc(tx("Channel"))}</label>
                          <select id="fly-create-ch" class="input">${chOpts}</select>
                        </div>
                      </div>`
                    : ""
                }
                <div class="fly-actions-end">
                  <button type="submit" class="btn btn-armed" data-testid="fly-create-submit">
                    ${icons.plus(14)}
                    <span>${esc(tx("Create & claim"))}</span>
                  </button>
                </div>
              </form>`
            : ""
        }
      </section>
    `;

    return `
      ${stepACard}
      <section class="card card-flush fly-card" data-testid="fly-claim-roster-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.pilot(14)}
            <strong>${esc(tx("Claim your callsign"))}</strong>
            <span class="badge mono">${this.claimTotal}</span>
          </div>
        </div>
        <form id="fly-claim-search-form" class="fly-filter-bar">
          <div class="flasher-pass-wrap ai-key-pass-wrap ${this.claimSearchQuery ? "has-clear" : ""}">
            <input
              id="fly-claim-search"
              type="text"
              class="input"
              maxlength="16"
              placeholder="${esc(tx("Filter callsigns"))}"
              value="${esc(this.claimSearchQuery)}"
            />
            <div class="ai-key-inline-actions">
              <button
                type="button"
                class="ai-key-inline-btn ai-key-clear-btn"
                data-fly-claim-clear-search
                title="${esc(tx("Clear filter"))}"
                aria-label="${esc(tx("Clear filter"))}"
                ${this.claimSearchQuery ? "" : "hidden"}
              >${icons.close(16)}</button>
            </div>
          </div>
          <button type="submit" class="btn btn-sm">${esc(tx("Filter"))}</button>
        </form>
        ${rosterRowsHtml}
        ${paginationHtml}
      </section>
      ${createCardHtml}
      ${this.renderSignInFooterBar()}
    `;
  }

  private renderSignInFooterBar(): string {
    const appTheme = getAppTheme();
    return `
      <div class="fly-footer-prefs">
        ${renderCompactLanguagePillHtml("fly-signin-locale")}
        <div class="sidebar-theme-toggler" role="group" aria-label="${esc(tx("Theme"))}">
          <button
            type="button"
            class="sidebar-theme-btn ${appTheme === "dark" ? "is-active" : ""}"
            data-fly-set-theme="dark"
            title="${esc(tx("Dark theme"))}"
            aria-label="${esc(tx("Dark theme"))}"
          >${icons.moon(14)}</button>
          <button
            type="button"
            class="sidebar-theme-btn ${appTheme === "light" ? "is-active" : ""}"
            data-fly-set-theme="light"
            title="${esc(tx("Light theme"))}"
            aria-label="${esc(tx("Light theme"))}"
          >${icons.sun(14)}</button>
        </div>
      </div>
    `;
  }

  private renderPracticeScreen(): string {
    const sessionName = this.pracEventInfo?.sessionName || tx("Practice session");
    const isRunning = this.pracEventInfo ? this.pracEventInfo.running && !this.pracEventInfo.paused : Boolean(this.pracMyLaps?.sessionLive);
    const isPaused = Boolean(this.pracEventInfo?.paused);
    const statePill = isRunning
      ? `<span class="badge badge-good">${esc(tx("Live"))}</span>`
      : isPaused
        ? `<span class="badge fly-pill-paused">${esc(tx("Paused"))}</span>`
        : `<span class="badge">${esc(tx("Waiting"))}</span>`;

    const navHtml = `
      <div class="fly-nav-row">
        <div class="segmented" role="tablist">
          <button
            type="button"
            role="tab"
            class="${this.pracTab === "main" ? "is-active" : ""}"
            data-fly-prac-tab="main"
            data-testid="fly-prac-tab-main"
          >${esc(tx("My practice"))}</button>
          <button
            type="button"
            role="tab"
            class="${this.pracTab === "history" ? "is-active" : ""}"
            data-fly-prac-tab="history"
            data-testid="fly-prac-tab-history"
          >${esc(tx("History"))}</button>
        </div>
        ${statePill}
      </div>
    `;

    if (this.pracTab === "history") {
      return navHtml + this.renderPracticeHistoryTab();
    }

    const pm = this.pracMyLaps;
    const chTag = pm ? formatBandCh(pm.myBand, pm.myCh) : "";
    const mhz = pm ? bandChFrequencyMhz(pm.myBand, pm.myCh) : 0;
    const chButtonLabel = chTag ? `${chTag}${mhz ? ` · ${mhz}` : ""}` : tx("Pick channel");

    let rfPill = `<span class="badge">${esc(tx("In pits"))}</span>`;
    if (pm?.onTrack) {
      rfPill = `<span class="badge badge-good">${esc(tx("On track"))}</span>`;
    } else if (pm?.isAirborne) {
      rfPill = `<span class="badge badge-good">${esc(tx("Flying"))}</span>`;
    } else if (pm?.coPilotArmed) {
      rfPill = `<span class="badge fly-pill-paused">${esc(tx("Shared channel busy"))}</span>`;
    } else if (pm?.myCh) {
      rfPill = `<span class="badge fly-pill-info">${esc(pm.isShared ? tx("Shared channel") : tx("Channel claimed"))}</span>`;
    }

    const recentHtml =
      pm && pm.recentValidLaps.length > 0
        ? `<section class="card card-flush fly-card">
            <div class="rc-panel-header fly-panel-head">
              <div class="fly-panel-title">
                ${icons.timer(14)}
                <strong>${esc(tx("Recent laps"))}</strong>
              </div>
            </div>
            <div class="fly-list">
              ${pm.recentValidLaps
                .map(
                  (l) => `
                  <div class="fly-list-row fly-lap-compact-row">
                    <span class="mono fly-lap-num">#${l.lapNumber}</span>
                    <span class="mono fly-lap-val">${esc(formatCentiseconds(l.lapCs))}</span>
                  </div>
                `
                )
                .join("")}
            </div>
          </section>`
        : "";

    const primaryActionHtml = !chTag
      ? `<button type="button" class="btn btn-armed" data-fly-open-ch-picker data-testid="fly-pick-vtx-btn">
          ${icons.signal(14)}
          <span>${esc(tx("Pick VTX channel"))}</span>
        </button>`
      : `<button type="button" class="btn btn-armed" data-fly-toggle-airborne data-testid="fly-toggle-airborne">
          ${pm?.isAirborne ? icons.pause(14) : icons.play(14)}
          <span>${esc(pm?.isAirborne ? tx("Mark landed") : tx("Mark flying"))}</span>
        </button>
        <button type="button" class="btn" data-fly-toggle-pit data-testid="fly-toggle-pit">
          ${esc(tx("Free channel"))}
        </button>`;

    return `
      ${navHtml}
      <section class="card fly-card" data-testid="fly-prac-main-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.flag(14)}
            <strong>${esc(sessionName)}</strong>
          </div>
          <button
            type="button"
            class="btn btn-sm ${chTag ? "mono" : ""}"
            data-fly-open-ch-picker
            data-testid="fly-ch-pill-btn"
          >
            ${icons.signal(13)}
            <span>${esc(chButtonLabel)}</span>
          </button>
        </div>
        <div class="fly-card-body">
          <div class="fly-hero-readout">
            <div class="fly-hero-top">
              <span class="fly-hero-label">${esc(tx("Last lap"))}</span>
              <div class="fly-hero-badges">
                ${pm?.isNewPb ? `<span class="badge badge-good">${esc(tx("Personal best"))}</span>` : ""}
                ${rfPill}
              </div>
            </div>
            <div class="fly-hero-time mono" data-testid="fly-prac-last-lap">${esc(
              formatCentiseconds(pm?.lastLapCs ?? 0)
            )}</div>
          </div>

          <div class="stat-row fly-stat-grid">
            <div class="stat">
              <div class="stat-label">${esc(tx("Best"))}</div>
              <div class="stat-value mono">${esc(formatCentiseconds(pm?.bestLapCs ?? 0))}</div>
            </div>
            <div class="stat">
              <div class="stat-label">${esc(tx("3-Consec"))}</div>
              <div class="stat-value mono">${esc(formatCentiseconds(pm?.best3ConsecCs ?? 0))}</div>
            </div>
            <div class="stat">
              <div class="stat-label">${esc(tx("Valid laps"))}</div>
              <div class="stat-value mono">${pm?.validLapCount ?? 0}</div>
            </div>
            <div class="stat">
              <div class="stat-label">${esc(tx("Average"))}</div>
              <div class="stat-value mono">${esc(formatCentiseconds(pm?.avgLapCs ?? 0))}</div>
            </div>
          </div>

          <div class="fly-actions-split">
            ${primaryActionHtml}
          </div>
        </div>
      </section>
      ${recentHtml}
    `;
  }

  private renderPracticeHistoryTab(): string {
    const lapsHtml =
      this.pracHistRows.length === 0
        ? `<div class="empty">${esc(tx("No laps recorded for your slot in this session yet."))}</div>`
        : `<div class="fly-list">
            ${this.pracHistRows
              .map(
                (lap) => `
                <div class="fly-list-row ${lap.invalidated ? "is-scratched" : ""}" data-testid="fly-hist-lap-${lap.lapNumber}">
                  <div class="fly-row-main">
                    <span class="mono fly-lap-num">#${lap.lapNumber}</span>
                    <span class="mono fly-lap-val ${lap.invalidated ? "is-struck" : ""}">${esc(
                      formatCentiseconds(lap.lapCs)
                    )}</span>
                    ${lap.isPb && !lap.invalidated ? `<span class="badge badge-good">${esc(tx("PB"))}</span>` : ""}
                    ${lap.invalidated ? `<span class="badge badge-warn">${esc(tx("Scratched"))}</span>` : ""}
                  </div>
                  <div class="fly-row-actions">
                    <button
                      type="button"
                      class="btn btn-sm"
                      data-fly-scratch-lap="${lap.lapIdLo16}"
                    >${esc(lap.invalidated ? tx("Restore") : tx("Scratch"))}</button>
                    <button
                      type="button"
                      class="btn btn-sm btn-icon btn-ghost"
                      data-fly-delete-lap="${lap.lapIdLo16}"
                      data-lap-num="${lap.lapNumber}"
                      title="${esc(tx("Delete lap"))}"
                      aria-label="${esc(tx("Delete lap"))}"
                    >${icons.trash(16)}</button>
                  </div>
                </div>
              `
              )
              .join("")}
          </div>`;

    const pagerHtml =
      this.pracHistTotal > 8
        ? `<div class="fly-pager">
            <button type="button" class="btn btn-sm" data-fly-hist-page="prev" ${this.pracHistBase <= 0 ? "disabled" : ""}>${esc(tx("Newer"))}</button>
            <span class="mono fly-pager-info">${this.pracHistBase + 1}-${Math.min(this.pracHistTotal, this.pracHistBase + this.pracHistRows.length)} / ${this.pracHistTotal}</span>
            <button type="button" class="btn btn-sm" data-fly-hist-page="next" ${this.pracHistBase + 8 >= this.pracHistTotal ? "disabled" : ""}>${esc(tx("Older"))}</button>
          </div>`
        : "";

    const leadersHtml =
      this.pracLeaders.length > 0
        ? `<section class="card card-flush fly-card">
            <div class="rc-panel-header fly-panel-head">
              <div class="fly-panel-title">
                ${icons.trophy(14)}
                <strong>${esc(tx("Session fastest"))}</strong>
              </div>
            </div>
            <div class="fly-list">
              ${this.pracLeaders
                .map(
                  (l, idx) => `
                  <div class="fly-list-row fly-lap-compact-row">
                    <div class="fly-row-main">
                      <span class="mono fly-lap-num">#${idx + 1}</span>
                      <span class="fly-row-title" data-callsign>${esc(l.callsign)}</span>
                    </div>
                    <span class="mono fly-lap-val">${esc(formatCentiseconds(l.bestLapCs))}</span>
                  </div>
                `
                )
                .join("")}
            </div>
          </section>`
        : "";

    return `
      <section class="card card-flush fly-card" data-testid="fly-prac-hist-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.history(14)}
            <strong>${esc(tx("My laps"))}</strong>
            <span class="badge mono">${this.pracHistTotal}</span>
          </div>
          ${
            this.pracHistTotal > 0
              ? `<button type="button" class="btn btn-sm btn-ghost" data-fly-clear-own-laps>${esc(tx("Clear all"))}</button>`
              : ""
          }
        </div>
        ${lapsHtml}
        ${pagerHtml}
      </section>
      ${leadersHtml}
    `;
  }

  private renderRaceScreen(): string {
    const eventTitle = this.raceEventInfo?.eventName || tx("Race event");
    const stageSub = this.raceEventInfo?.stageTitle || "";
    const rm = this.raceMain;

    let phasePill = `<span class="badge">${esc(tx("Standby"))}</span>`;
    if (rm?.heatLive) {
      phasePill = `<span class="badge badge-good">${esc(tx("Heat live"))}</span>`;
    } else if (rm?.heatCountdown) {
      phasePill = `<span class="badge badge-good">${esc(tx("Starting"))}</span>`;
    } else if (rm?.heatInReview) {
      phasePill = `<span class="badge fly-pill-info">${esc(tx("In review"))}</span>`;
    } else if (this.raceEventInfo?.racePaused) {
      phasePill = `<span class="badge fly-pill-paused">${esc(tx("Paused"))}</span>`;
    }

    const navHtml = `
      <div class="fly-nav-row">
        <div class="segmented" role="tablist">
          <button
            type="button"
            role="tab"
            class="${this.raceTab === "main" ? "is-active" : ""}"
            data-fly-race-tab="main"
            data-testid="fly-race-tab-main"
          >${esc(tx("My race"))}</button>
          <button
            type="button"
            role="tab"
            class="${this.raceTab === "queue" ? "is-active" : ""}"
            data-fly-race-tab="queue"
            data-testid="fly-race-tab-queue"
          >${esc(tx("Queue"))}</button>
          <button
            type="button"
            role="tab"
            class="${this.raceTab === "standings" ? "is-active" : ""}"
            data-fly-race-tab="standings"
            data-testid="fly-race-tab-standings"
          >${esc(tx("Standings"))}</button>
        </div>
        ${phasePill}
      </div>
    `;

    if (this.raceTab === "queue") {
      return navHtml + this.renderRaceQueueTab();
    }
    if (this.raceTab === "standings") {
      return navHtml + this.renderRaceStandingsTab();
    }

    let alertBannerHtml = "";
    if (rm?.emergencyStopped || rm?.alertType === RADIO_ALERT_ESTOP) {
      alertBannerHtml = `
        <div class="fly-notice-banner is-hazard" role="alert" data-testid="fly-estop-banner">
          <span class="dot is-live" style="--c:var(--warn)"></span>
          <div>
            <strong>${esc(tx("Emergency stop"))}</strong>
            <span>${esc(tx("Land and disarm immediately."))}</span>
          </div>
        </div>
      `;
    } else if (rm?.alertType === RADIO_ALERT_UP_NOW || (rm?.hasNextHeat && rm.heatsAway === 0 && !rm.heatLive)) {
      alertBannerHtml = `
        <div class="fly-notice-banner is-live" role="status">
          <span class="dot is-live" style="--c:var(--good)"></span>
          <div>
            <strong>${esc(tx("Up now"))}</strong>
            <span>${esc(
              tx("Report to the start line for {heat}.", { heat: rm?.heatLabel || tx("your heat") })
            )}</span>
          </div>
        </div>
      `;
    } else if (rm?.alertType === RADIO_ALERT_ON_DECK || (rm?.hasNextHeat && rm.heatsAway === 1)) {
      alertBannerHtml = `
        <div class="fly-notice-banner" role="status">
          <span class="dot" style="--c:var(--accent)"></span>
          <div>
            <strong>${esc(tx("On deck"))}</strong>
            <span>${esc(
              tx("You fly next in {heat}.", { heat: rm?.heatLabel || tx("the next heat") })
            )}</span>
          </div>
        </div>
      `;
    } else if (rm?.alertType === RADIO_ALERT_VTX_PUSH && rm.myCh > 0) {
      alertBannerHtml = `
        <div class="fly-notice-banner" role="status">
          <span class="dot" style="--c:var(--accent)"></span>
          <div>
            <strong>${esc(tx("VTX channel assigned"))}</strong>
            <span>${esc(
              tx("Set your video transmitter to {channel}.", {
                channel: formatBandCh(rm.myBand, rm.myCh),
              })
            )}</span>
          </div>
        </div>
      `;
    }

    const chTag = rm ? formatBandCh(rm.myBand, rm.myCh) : "";
    const freqMhz = rm?.myFreqMhz || (rm ? bandChFrequencyMhz(rm.myBand, rm.myCh) : 0);
    const showClock = Boolean(rm && (rm.heatLive || rm.heatCountdown || rm.clockRemainingSec > 0));
    const heatTitle = rm?.heatLabel || (rm?.isOpenQual ? tx("Not in queue") : tx("Awaiting heat"));

    const posValue =
      rm && rm.heatPosition > 0 && rm.heatPilotCount > 0
        ? `P${rm.heatPosition} / ${rm.heatPilotCount}`
        : rm && rm.hasNextHeat && rm.heatsAway < 255
          ? rm.heatsAway === 0
            ? tx("Current")
            : `+${rm.heatsAway}`
          : "—";

    const rankValue =
      rm && rm.rank > 0 && rm.standingsCount > 0 ? `#${rm.rank} / ${rm.standingsCount}` : "—";

    let actionsHtml = "";
    if (rm?.hasNextHeat && !rm.heatLive) {
      actionsHtml = `
        <button
          type="button"
          class="btn btn-armed"
          data-fly-toggle-ready
          data-testid="fly-race-ready-btn"
        >
          ${icons.check(14)}
          <span>${esc(rm.isReady ? tx("Ready confirmed") : tx("Mark ready"))}</span>
        </button>
        ${
          chTag
            ? `<button type="button" class="btn" data-fly-sync-vtx>${esc(tx("Sync VTX"))}</button>`
            : ""
        }
      `;
    } else if (rm?.isOpenQual && !rm.holdsUpcomingSeat && !rm.heatLive) {
      actionsHtml = `
        <button
          type="button"
          class="btn btn-armed"
          data-fly-toggle-ready
          data-testid="fly-race-join-btn"
        >
          ${icons.plus(14)}
          <span>${esc(tx("Join next open heat"))}</span>
        </button>
      `;
    }

    const lineupHtml =
      this.raceHeatSeats.length > 0
        ? `<section class="card card-flush fly-card" data-testid="fly-race-lineup-card">
            <div class="rc-panel-header fly-panel-head">
              <div class="fly-panel-title">
                ${icons.pilot(14)}
                <strong>${esc(tx("Heat lineup"))}</strong>
                ${rm?.heatLabel ? `<span class="badge mono">${esc(rm.heatLabel)}</span>` : ""}
              </div>
            </div>
            <div class="fly-list">
              ${this.raceHeatSeats
                .map((seat) => {
                  const sTag = formatBandCh(seat.band, seat.ch);
                  const sMhz = bandChFrequencyMhz(seat.band, seat.ch);
                  const label =
                    seat.state === "occupied"
                      ? seat.label
                      : seat.state === "open"
                        ? tx("Open seat")
                        : seat.state === "tbd"
                          ? seat.label || tx("TBD")
                          : tx("Locked");
                  return `
                    <div class="fly-list-row ${seat.isMe ? "is-me-row" : ""}">
                      <div class="fly-row-main">
                        <span class="badge mono">${esc(sTag)}${sMhz ? ` · ${sMhz}` : ""}</span>
                        <span class="fly-row-title ${seat.state !== "occupied" ? "is-muted" : ""}" ${seat.state === "occupied" ? "data-callsign" : ""}>${esc(label)}</span>
                      </div>
                      ${seat.isMe ? `<span class="badge badge-good">${esc(tx("You"))}</span>` : ""}
                    </div>
                  `;
                })
                .join("")}
            </div>
          </section>`
        : "";

    return `
      ${navHtml}
      ${alertBannerHtml}
      <section class="card fly-card" data-testid="fly-race-main-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.checkered(14)}
            <strong>${esc(eventTitle)}</strong>
            ${stageSub ? `<span class="fly-panel-sub">${esc(stageSub)}</span>` : ""}
          </div>
          ${
            chTag
              ? `<span class="badge mono">${esc(chTag)}${freqMhz ? ` · ${freqMhz}` : ""}</span>`
              : ""
          }
        </div>
        <div class="fly-card-body">
          <div class="fly-hero-readout">
            <div class="fly-hero-top">
              <span class="fly-hero-label">${esc(heatTitle)}</span>
              <div class="fly-hero-badges">
                ${rm?.isReady ? `<span class="badge badge-good">${esc(tx("Ready"))}</span>` : ""}
                ${rm?.wonHoleshot ? `<span class="badge fly-pill-info">${esc(tx("Holeshot"))}</span>` : ""}
              </div>
            </div>
            <div class="fly-hero-split">
              <div class="fly-hero-time mono" data-testid="fly-race-last-lap">${esc(
                formatCentiseconds(rm?.lastLapCs ?? 0)
              )}</div>
              ${
                showClock
                  ? `<div class="fly-clock-box mono">${esc(formatCountdownClock(rm?.clockRemainingSec ?? 0))}</div>`
                  : ""
              }
            </div>
          </div>

          <div class="stat-row fly-stat-grid">
            <div class="stat">
              <div class="stat-label">${esc(rm?.heatLive ? tx("Position") : tx("Queue"))}</div>
              <div class="stat-value mono">${esc(posValue)}</div>
            </div>
            <div class="stat">
              <div class="stat-label">${esc(tx("Primary"))}</div>
              <div class="stat-value mono">${esc(formatCentiseconds(rm?.metricCs ?? 0))}</div>
            </div>
            <div class="stat">
              <div class="stat-label">${esc(tx("Best lap"))}</div>
              <div class="stat-value mono">${esc(formatCentiseconds(rm?.bestLapCs ?? 0))}</div>
            </div>
            <div class="stat">
              <div class="stat-label">${esc(tx("Rank"))}</div>
              <div class="stat-value mono">${esc(rankValue)}</div>
            </div>
          </div>

          ${actionsHtml ? `<div class="fly-actions-split">${actionsHtml}</div>` : ""}
        </div>
      </section>
      ${lineupHtml}
    `;
  }

  private renderRaceQueueTab(): string {
    const meta = this.raceQueueMeta;
    const isOQ = Boolean(meta?.isOpenQual || meta?.canSelfJoin);
    const totalPairs = Math.ceil((meta?.totalRows ?? 0) / 2);

    const topActionsHtml = isOQ
      ? `<div class="fly-card-body fly-queue-toolbar">
          ${
            !meta?.holdsUpcomingSeat
              ? `<button type="button" class="btn btn-armed" data-fly-quick-join-queue data-testid="fly-quick-join-btn">
                  ${icons.plus(14)}
                  <span>${esc(tx("Quick join next open seat"))}</span>
                </button>`
              : `<button type="button" class="btn" data-fly-leave-queue data-testid="fly-leave-queue-btn">
                  ${esc(tx("Leave upcoming seat"))}
                </button>`
          }
        </div>`
      : "";

    const rowsHtml =
      this.raceQueueRows.length === 0
        ? `<div class="empty">${esc(tx("No heats scheduled yet."))}</div>`
        : `<div class="fly-queue-list">
            ${this.raceQueueRows
              .map((row) => {
                const st = heatQueueStateLabel(row.stateCode);
                return `
                  <div class="fly-queue-heat" data-testid="fly-queue-heat-${esc(row.label)}">
                    <div class="fly-queue-heat-head">
                      <strong class="mono">${esc(row.label)}</strong>
                      <span class="badge ${st.cls}">${esc(st.label)}</span>
                    </div>
                    <div class="fly-queue-seats">
                      ${row.seats
                        .map((seat) => {
                          const sTag = formatBandCh(seat.band, seat.ch) || `S${seat.seatIndex1}`;
                          const canTap =
                            row.joinable &&
                            isOQ &&
                            (seat.state === "open" || seat.isMe);
                          const cellText =
                            seat.state === "occupied"
                              ? seat.callsign3 || tx("Taken")
                              : seat.state === "open"
                                ? tx("Open")
                                : seat.state === "tbd"
                                  ? tx("TBD")
                                  : tx("Locked");
                          const cls = [
                            "fly-seat-cell",
                            seat.isMe ? "is-me" : "",
                            seat.state === "open" && row.joinable && isOQ ? "is-open" : "",
                          ]
                            .filter(Boolean)
                            .join(" ");
                          if (canTap) {
                            return `
                              <button
                                type="button"
                                class="${cls}"
                                data-fly-queue-cell="1"
                                data-rel-row="${row.relRow}"
                                data-seat-index1="${seat.seatIndex1}"
                                data-heat-label="${esc(row.label)}"
                                data-is-me="${seat.isMe ? "1" : "0"}"
                                data-testid="fly-seat-${esc(row.label)}-${seat.seatIndex1}"
                              >
                                <span class="mono fly-seat-ch">${esc(sTag)}</span>
                                <span class="fly-seat-who" ${seat.state === "occupied" ? "data-callsign" : ""}>${esc(cellText)}</span>
                              </button>
                            `;
                          }
                          return `
                            <div class="${cls}">
                              <span class="mono fly-seat-ch">${esc(sTag)}</span>
                              <span class="fly-seat-who" ${seat.state === "occupied" ? "data-callsign" : ""}>${esc(cellText)}</span>
                            </div>
                          `;
                        })
                        .join("")}
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>`;

    const pagerHtml =
      totalPairs > 3
        ? `<div class="fly-pager">
            <button type="button" class="btn btn-sm" data-fly-queue-page="prev" ${this.raceQueueStartPair <= 0 ? "disabled" : ""}>${esc(tx("Earlier"))}</button>
            <span class="mono fly-pager-info">${this.raceQueueStartPair * 2 + 1}-${Math.min(meta?.totalRows ?? 0, this.raceQueueStartPair * 2 + this.raceQueueRows.length)} / ${meta?.totalRows ?? 0}</span>
            <button type="button" class="btn btn-sm" data-fly-queue-page="next" ${this.raceQueueStartPair + 3 >= totalPairs ? "disabled" : ""}>${esc(tx("Later"))}</button>
          </div>`
        : "";

    return `
      <section class="card card-flush fly-card" data-testid="fly-race-queue-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.layout(14)}
            <strong>${esc(isOQ ? tx("Flight queue") : tx("Heat schedule"))}</strong>
            ${meta ? `<span class="badge mono">${meta.totalRows}</span>` : ""}
          </div>
        </div>
        ${topActionsHtml}
        ${rowsHtml}
        ${pagerHtml}
      </section>
    `;
  }

  private renderRaceStandingsTab(): string {
    const rowsHtml =
      this.standingsRows.length === 0
        ? `<div class="empty">${esc(tx("Standings will appear once heats record laps."))}</div>`
        : `<div class="fly-list">
            ${this.standingsRows
              .map((row) => {
                const cutAfter =
                  this.standingsCutline > 0 &&
                  row.rank === this.standingsCutline &&
                  row.rank < this.standingsTotal;
                return `
                  <div class="fly-list-row ${row.isMe ? "is-me-row" : ""}" data-testid="fly-standing-rank-${row.rank}">
                    <div class="fly-row-main">
                      <span class="mono fly-lap-num">#${row.rank}</span>
                      <span class="fly-row-title" data-callsign>${esc(row.callsign)}</span>
                    </div>
                    <div class="fly-standings-metrics mono">
                      <span class="fly-metric-primary">${esc(formatCentiseconds(row.metricCs))}</span>
                      <span class="fly-metric-sub">${esc(formatCentiseconds(row.bestLapCs))}</span>
                    </div>
                  </div>
                  ${
                    cutAfter
                      ? `<div class="fly-cutline-row"><span>${esc(
                          tx("Top {count} advance", { count: this.standingsCutline })
                        )}</span></div>`
                      : ""
                  }
                `;
              })
              .join("")}
          </div>`;

    const pagerHtml =
      this.standingsTotal > 8
        ? `<div class="fly-pager">
            <button type="button" class="btn btn-sm" data-fly-standings-page="prev" ${this.standingsStart <= 0 ? "disabled" : ""}>${esc(tx("Previous"))}</button>
            <span class="mono fly-pager-info">${this.standingsStart + 1}-${Math.min(this.standingsTotal, this.standingsStart + this.standingsRows.length)} / ${this.standingsTotal}</span>
            <button type="button" class="btn btn-sm" data-fly-standings-page="next" ${this.standingsStart + 8 >= this.standingsTotal ? "disabled" : ""}>${esc(tx("Next"))}</button>
          </div>`
        : "";

    return `
      <section class="card card-flush fly-card" data-testid="fly-race-standings-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.trophy(14)}
            <strong>${esc(tx("Standings"))}</strong>
            ${this.standingsTotal ? `<span class="badge mono">${this.standingsTotal}</span>` : ""}
          </div>
          ${
            this.standingsMyRank > 0
              ? `<span class="badge badge-good mono">#${this.standingsMyRank}</span>`
              : ""
          }
        </div>
        ${rowsHtml}
        ${pagerHtml}
      </section>
    `;
  }

  private renderChannelPickerSheet(): string {
    if (!this.pracPickerOpen) return "";
    const b = this.pracPickerBand;
    const ownerNames = this.pracChOwnerNames[b] || [];
    const cells =
      this.pracChannels && this.pracChannels.viewBand === b ? this.pracChannels.cells : [];

    const bandTabsHtml = [1, 2, 3, 4, 5, 6]
      .map(
        (bandIdx) => `
        <button
          type="button"
          class="${b === bandIdx ? "is-active" : ""}"
          data-fly-picker-band="${bandIdx}"
        >${esc(BAND_LETTERS[bandIdx])}</button>
      `
      )
      .join("");

    const rowsHtml = [1, 2, 3, 4, 5, 6, 7, 8]
      .map((ch) => {
        const mhz = bandChFrequencyMhz(b, ch);
        if (!mhz) return "";
        const cell = cells[ch - 1];
        const state = cell?.state ?? "open";
        const owner = ownerNames[ch - 1] || cell?.whoShort || "";
        const packed = packBandChByte(b, ch);
        const isMine = state === "mine" || state === "shared_mine";
        const dotTone =
          cell?.otherArmed || cell?.meArmed
            ? "var(--good)"
            : state === "open"
              ? "var(--border-strong)"
              : "var(--text-2)";
        const actionLabel = isMine
          ? tx("Selected")
          : state === "open"
            ? tx("Claim")
            : tx("Share");

        return `
          <div class="fly-list-row ${isMine ? "is-me-row" : ""}">
            <div class="fly-row-main">
              <span class="dot ${cell?.otherArmed || cell?.meArmed ? "is-live" : ""}" style="--c:${dotTone}"></span>
              <span class="mono fly-ch-code">${esc(BAND_LETTERS[b])}${ch}</span>
              <span class="mono fly-row-meta">${mhz} MHz</span>
              ${owner ? `<span class="badge" data-callsign>${esc(owner)}</span>` : ""}
            </div>
            <button
              type="button"
              class="btn btn-sm ${isMine ? "btn-armed" : ""}"
              data-fly-claim-bandch="${packed}"
              data-testid="fly-pick-ch-${esc(BAND_LETTERS[b])}${ch}"
            >${isMine ? icons.check(13) : ""}<span>${esc(actionLabel)}</span></button>
          </div>
        `;
      })
      .join("");

    return `
      <div class="slaprf-modal-backdrop fly-sheet-backdrop is-entered" data-sheet-kind="picker" role="dialog" aria-modal="true" aria-label="${esc(tx("Select VTX channel"))}">
        <div class="slaprf-modal card card-flush fly-sheet-card">
          <div class="rc-panel-header fly-panel-head">
            <div class="fly-panel-title">
              ${icons.signal(14)}
              <strong>${esc(tx("Select VTX channel"))}</strong>
            </div>
            <button type="button" class="btn btn-sm btn-icon btn-ghost" data-fly-close-ch-picker aria-label="${esc(tx("Close"))}">
              ${icons.close(16)}
            </button>
          </div>
          <div class="fly-picker-band-bar">
            <div class="segmented">${bandTabsHtml}</div>
          </div>
          <div class="fly-list fly-sheet-scroll">${rowsHtml}</div>
        </div>
      </div>
    `;
  }

  private renderProfileSheet(): string {
    if (!this.profileSheetOpen) return "";
    const appTheme = getAppTheme();
    const audioOn = this.audio.isEnabled();
    const callsign =
      this.profileFrame?.callsign ||
      this.pracMyLaps?.fullCallsign ||
      this.raceMain?.myCallsign ||
      this.unifiedStatus?.myCallsign ||
      "";
    const uidDisplay = !this.uidHex
      ? "—"
      : this.profileUidRevealed
        ? formatElrsUidColon(this.uidHex)
        : "••••••••••••";

    return `
      <div class="slaprf-modal-backdrop fly-sheet-backdrop is-entered" data-sheet-kind="profile" role="dialog" aria-modal="true" aria-label="${esc(tx("Pilot profile & preferences"))}">
        <div class="slaprf-modal card fly-sheet-card" data-testid="fly-profile-sheet">
          <div class="rc-panel-header fly-panel-head">
            <div class="fly-panel-title">
              ${icons.pilot(14)}
              <strong>${esc(callsign || tx("Preferences"))}</strong>
            </div>
            <button type="button" class="btn btn-sm btn-icon btn-ghost" data-fly-close-profile aria-label="${esc(tx("Close"))}">
              ${icons.close(16)}
            </button>
          </div>
          <div class="fly-card-body">
            ${
              this.uidHex
                ? `<div class="fly-pref-row">
                    <div>
                      <div class="fly-pref-title">${esc(tx("Active UID"))}</div>
                      <div class="mono fly-pref-sub">${esc(uidDisplay)}</div>
                    </div>
                    <button
                      type="button"
                      class="btn btn-sm btn-icon btn-ghost"
                      data-fly-toggle-profile-uid
                      title="${esc(this.profileUidRevealed ? tx("Hide UID") : tx("Show UID"))}"
                      aria-label="${esc(this.profileUidRevealed ? tx("Hide UID") : tx("Show UID"))}"
                    >${this.profileUidRevealed ? icons.eyeOff(16) : icons.eye(16)}</button>
                  </div>`
                : ""
            }

            <div class="fly-pref-row">
              <div>
                <div class="fly-pref-title">${esc(tx("Pocket audio callouts"))}</div>
                <div class="fly-pref-sub">${esc(tx("Lap beeps, spoken lap times, and staging alerts"))}</div>
              </div>
              <button type="button" class="btn btn-sm" data-fly-toggle-audio>
                ${esc(audioOn ? tx("On") : tx("Muted"))}
              </button>
            </div>

            <div class="fly-pref-row">
              <div class="fly-pref-title">${esc(tx("Language"))}</div>
              ${renderCompactLanguagePillHtml("fly-sheet-locale")}
            </div>

            <div class="fly-pref-row">
              <div class="fly-pref-title">${esc(tx("Theme"))}</div>
              <div class="sidebar-theme-toggler" role="group" aria-label="${esc(tx("Theme"))}">
                <button
                  type="button"
                  class="sidebar-theme-btn ${appTheme === "dark" ? "is-active" : ""}"
                  data-fly-set-theme="dark"
                  title="${esc(tx("Dark theme"))}"
                  aria-label="${esc(tx("Dark theme"))}"
                >${icons.moon(14)}</button>
                <button
                  type="button"
                  class="sidebar-theme-btn ${appTheme === "light" ? "is-active" : ""}"
                  data-fly-set-theme="light"
                  title="${esc(tx("Light theme"))}"
                  aria-label="${esc(tx("Light theme"))}"
                >${icons.sun(14)}</button>
              </div>
            </div>

            ${
              this.uidBound
                ? `<div class="fly-sheet-actions">
                    <button type="button" class="btn" data-fly-checkout-event>${esc(tx("Check out of event"))}</button>
                    <button type="button" class="btn" data-fly-switch-uid>${esc(tx("Switch pilot on phone"))}</button>
                    <button type="button" class="btn btn-ghost" data-fly-unpair-uid>${esc(tx("Unpair UID"))}</button>
                  </div>`
                : this.uidHex
                  ? `<div class="fly-sheet-actions">
                      <button type="button" class="btn" data-fly-switch-uid>${esc(tx("Change binding phrase"))}</button>
                    </div>`
                  : ""
            }
          </div>
        </div>
      </div>
    `;
  }

  private renderAdminNoticeModal(): string {
    const notice = this.activeNotice;
    if (!notice) return "";
    return `
      <div class="slaprf-modal-backdrop is-entered" role="dialog" aria-modal="true" aria-label="${esc(notice.title || tx("Race Director notice"))}">
        <div class="slaprf-modal card" data-testid="fly-admin-notice-modal">
          <div class="slaprf-modal-head">
            <div class="slaprf-modal-title-row">
              <span class="slaprf-modal-icon">${icons.marshal(17)}</span>
              <h3>${esc(notice.title || tx("Race Director"))}</h3>
            </div>
          </div>
          <div class="slaprf-modal-body">
            <p class="slaprf-modal-msg">${esc(notice.message || tx("Please check in with Race Control."))}</p>
          </div>
          <div class="slaprf-modal-foot">
            <button type="button" class="btn btn-armed" data-fly-ack-notice data-testid="fly-ack-notice-btn">
              ${icons.check(15)}
              <span>${esc(tx("Acknowledge"))}</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }
}
