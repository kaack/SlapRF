import { scanCustomSelects } from "../core/custom_select";
import {
  formatElrsUidColon,
  formatElrsUidDecimalCsv,
  parseOrDeriveElrsUid,
} from "../core/elrs_uid";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { scanSettingsIntroCollapse } from "../core/settings_intro";
import { renderSparkline } from "../core/sparkline";
import {
  adaptColorForTheme,
  AppTheme,
  getAppTheme,
  setAppTheme,
  subscribeAppTheme,
} from "../core/theme";
import { installWakeLock, setWakeLockEnabled } from "../core/wake_lock";
import { getActiveLocale, LocalePreference, setLocale, subscribeLocale, tx } from "../i18n";
import {
  handleLocalePillClick,
  handleLocaleSelectChange,
  renderCompactLanguagePillHtml,
  syncLocaleSelectsInRoot,
} from "../i18n/switcher";
import { openConfirmModal } from "../widgets/ConfirmModal";
import { showToast } from "../widgets/Toast";
import { isOfflineSystemVoice } from "../services/piper_tts";
import { FlyLapAudioMode, FlyPocketAudio } from "./fly_audio";
import { DEMO_PILOT_PRESETS, FlyBffClient, FlyRuntimeMode } from "./fly_transport";
import { SimVirtualKeyboard, SimVkForm, SimVkOrientation, SimVkPlatform } from "./sim_keyboard";
import {
  BAND_LETTERS,
  BAND_NAMES,
  ClaimPilotRow,
  DecodedRadioFrame,
  PilotProfileFrame,
  PracHistLapRow,
  PracHistRowSplits,
  PracPilotChannelsFrame,
  PracPilotEventInfoFrame,
  PracPilotMyLapsFrame,
  RADIO_ALERT_ESTOP,
  RADIO_CMD_ADMIN_ACK_NOTICE,
  RADIO_CMD_PILOT_ARM_STATE,
  RADIO_CMD_PILOT_CLAIM_FILTER,
  RADIO_CMD_PILOT_CLAIM_SLOT,
  RADIO_CMD_PILOT_CREATE_AND_CLAIM,
  RADIO_CMD_PILOT_HIST_SEEK,
  RADIO_CMD_PILOT_JOIN_EVENT,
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
  RADIO_HIST_TIMES_OFFSET,
  RadioAdminNoticeFrame,
  RaceHeatDetailSeat,
  RacePilotEventInfoFrame,
  RacePilotMainFrame,
  RaceQueueHeatRow,
  RaceStandingsRow,
  RadioUnifiedStatusFrame,
  bandChFrequencyMhz,
  formatBandCh,
  legalBandChannels,
  packBandChByte,
  previewPracticeBandCells,
} from "./radio_bff_codec";

export const FLY_UID_STORAGE_KEY = "slaprf.fly.uid.v1";
export const FLY_PHRASE_STORAGE_KEY = "slaprf.fly.phrase.v1";
export const FLY_LAST_TARGET_STORAGE_KEY = "slaprf.fly.last_target.v1";
export const FLY_DEMO_PRESET_STORAGE_KEY = "slaprf.fly.demo_preset.v1";

type PracNavTab = "practice" | "channels" | "laps" | "profile" | "settings" | "about";
type RaceNavTab = "race" | "queue" | "schedule" | "standings" | "profile" | "settings" | "about";
type FlySavedTarget = "" | "pp" | "rp";

interface FlyAboutBuildInfo {
  frontendVersion?: string;
  releaseTag?: string;
  commitHash?: string;
  branchName?: string;
  licenseSummary?: string;
  licenseFairSource?: string;
  licenseGpl?: string;
}

declare const __SLAPRF_ABOUT_INFO__: FlyAboutBuildInfo | undefined;

const FLY_BUILD_INFO: FlyAboutBuildInfo =
  typeof __SLAPRF_ABOUT_INFO__ !== "undefined" && __SLAPRF_ABOUT_INFO__
    ? __SLAPRF_ABOUT_INFO__
    : {};

function formatCanonicalVersion(releaseTag?: string, commitHash?: string): string {
  const cleanTag = (releaseTag || "").trim().replace(/(?:\+dirty|-dirty)$/, "");
  if (/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(cleanTag) && !cleanTag.startsWith("v0.0.0-")) {
    return cleanTag.startsWith("v") ? cleanTag : `v${cleanTag}`;
  }
  const base = cleanTag || "(devel)";
  const shortSha = (commitHash || "").trim().substring(0, 7);
  return shortSha && shortSha !== "unknown" ? `${base}-${shortSha}` : base;
}

const FLY_DEFAULT_LICENSE_SUMMARY = `This work is dual-licensed under "GNU General Public License, version 3"
and "Fair Source License, version 0.9"  (or any later version).

You can choose between one of them if you use this work.`;

const FLY_PAYPAL_DONATE_URL = "https://www.paypal.com/donate/?hosted_button_id=TRHRYKMZ8SM8W";
const FLY_YOUTUBE_CHANNEL_URL = "https://www.youtube.com/@oneeyefpv";
const FLY_SLAPRF_YOUTUBE_URL = "https://www.youtube.com/@SlapRF";
const FLY_GITHUB_REPO_URL = "https://github.com/kaack/SlapRF";

function renderFlyGitHubIconSvg(): string {
  return `
    <svg class="about-yt-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11.02 11.02 0 0 1 5.78 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.58.24 2.75.12 3.04.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.79-.01 3.17 0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>`;
}

function renderFlyYouTubeIconSvg(gradId: string): string {
  return `
    <svg class="about-yt-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 22" width="26" height="18" aria-hidden="true">
      <g transform="matrix(0.4727260172367096, 0, 0, 0.4727260172367096, -226.33656311035156, -159.36195373535156)">
        <g transform="matrix(0.062132, 0, 0, 0.062132, 480.657104, 338.148163)">
          <linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="512.5" y1="719.7" x2="512.5" y2="1.2" gradientTransform="matrix(1 0 0 -1 0 721)">
            <stop offset="0" stop-color="#E52D27" />
            <stop offset="1" stop-color="#BF171D" />
          </linearGradient>
          <path fill="url(#${gradId})" d="M1013,156.3c0,0-10-70.4-40.6-101.4C933.6,14.2,890,14,870.1,11.6C727.1,1.3,512.7,1.3,512.7,1.3 h-0.4c0,0-214.4,0-357.4,10.3C135,14,91.4,14.2,52.6,54.9C22,85.9,12,156.3,12,156.3S1.8,238.9,1.8,321.6v77.5 C1.8,481.8,12,564.4,12,564.4s10,70.4,40.6,101.4c38.9,40.7,89.9,39.4,112.6,43.7c81.7,7.8,347.3,10.3,347.3,10.3 s214.6-0.3,357.6-10.7c20-2.4,63.5-2.6,102.3-43.3c30.6-31,40.6-101.4,40.6-101.4s10.2-82.7,10.2-165.3v-77.5 C1023.2,238.9,1013,156.3,1013,156.3z M407,493V206l276,144L407,493z" />
        </g>
        <path fill="#FFFFFF" d="M 505.945 368.779 L 523.094 359.895 L 505.945 350.947 L 505.945 368.779 Z" />
        <path opacity="0.12" fill="#420000" d="M 505.945 350.947 L 520.981 360.988 L 523.094 359.895 L 505.945 350.947 Z" />
      </g>
    </svg>`;
}

function renderFlyPayPalIconSvg(): string {
  return `
    <svg class="about-paypal-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 338.667 89.785" width="96" height="24" aria-hidden="true">
      <g transform="translate(936.898 -21.779)">
        <path d="M-828.604 39.734c-.697 0-1.289.506-1.398 1.195l-8.068 51.165a1.31 1.31 0 0 0 1.294 1.513h9.568c.696 0 1.289-.507 1.398-1.195l2.37-15.025c.108-.688.701-1.195 1.398-1.195h8.699c10.164 0 18.792-7.416 20.368-17.465 1.589-10.134-6.328-18.971-17.549-18.993zm9.301 11.422h6.96c5.73 0 7.596 3.381 7.006 7.12-.59 3.747-3.488 6.507-9.031 6.507h-7.084zm45.788 3.478c-2.416.009-5.196.504-8.317 1.804-7.159 2.984-10.597 9.151-12.057 13.647 0 0-4.647 13.717 5.852 21.253 0 0 9.737 7.255 20.698-.447l-.189 1.203a1.31 1.31 0 0 0 1.292 1.513h9.083c.697 0 1.289-.507 1.398-1.195l5.525-35.038a1.31 1.31 0 0 0-1.292-1.515h-9.083c-.697 0-1.29.507-1.398 1.195l-.297 1.886s-3.967-4.333-11.216-4.306zm.297 11.067c1.043 0 1.997.144 2.853.419 3.919 1.258 6.141 5.023 5.498 9.104-.793 5.025-4.914 8.725-10.199 8.725-1.042 0-1.996-.143-2.853-.418-3.918-1.258-6.154-5.023-5.511-9.104.793-5.025 4.927-8.727 10.212-8.727z" fill="#003087" />
        <path d="M-697.804 39.734c-.697 0-1.289.506-1.398 1.195l-8.068 51.165a1.31 1.31 0 0 0 1.294 1.513h9.568c.696 0 1.289-.507 1.398-1.195l2.37-15.025c.108-.688.701-1.195 1.398-1.195h8.699c10.164 0 18.791-7.416 20.366-17.465 1.59-10.134-6.326-18.971-17.547-18.993zm9.301 11.422h6.96c5.73 0 7.596 3.381 7.006 7.12-.59 3.747-3.487 6.507-9.031 6.507h-7.084zm45.787 3.478c-2.416.009-5.196.504-8.317 1.804-7.159 2.984-10.597 9.151-12.057 13.647 0 0-4.645 13.717 5.854 21.253 0 0 9.735 7.255 20.697-.447l-.189 1.203a1.31 1.31 0 0 0 1.294 1.513h9.082c.697 0 1.289-.507 1.398-1.195l5.527-35.038a1.31 1.31 0 0 0-1.294-1.515h-9.083c-.697 0-1.29.507-1.398 1.195l-.297 1.886s-3.967-4.333-11.216-4.306zm.297 11.067c1.043 0 1.997.144 2.853.419 3.919 1.258 6.141 5.023 5.498 9.104-.793 5.025-4.914 8.725-10.199 8.725-1.042 0-1.996-.143-2.853-.418-3.918-1.258-6.154-5.023-5.511-9.104.793-5.025 4.927-8.727 10.212-8.727z" fill="#0070e0" />
        <path d="M-745.92 55.859c-.72 0-1.232.703-1.012 1.388l9.958 30.901-9.004 14.562c-.437.707.071 1.62.902 1.62h10.642a1.77 1.77 0 0 0 1.513-.854l27.811-46.007c.427-.707-.083-1.611-.909-1.611h-10.641a1.77 1.77 0 0 0-1.522.869l-10.947 18.482-5.557-18.345c-.181-.597-.732-1.006-1.355-1.006z" fill="#003087" />
        <path d="M-609.107 39.734c-.696 0-1.289.507-1.398 1.195l-8.07 51.163a1.31 1.31 0 0 0 1.294 1.515h9.568c.696 0 1.289-.507 1.398-1.195l8.068-51.165a1.31 1.31 0 0 0-1.292-1.513z" fill="#0070e0" />
        <path d="M-908.37 39.734a2.59 2.59 0 0 0-2.556 2.185l-4.247 26.936c.198-1.258 1.282-2.185 2.556-2.185h12.445c12.525 0 23.153-9.137 25.095-21.519a20.76 20.76 0 0 0 .245-2.793c-3.183-1.669-6.922-2.624-11.019-2.624z" fill="#001c64" />
        <path d="M-874.832 42.359a20.76 20.76 0 0 1-.245 2.793c-1.942 12.382-12.571 21.519-25.095 21.519h-12.445c-1.273 0-2.358.926-2.556 2.185l-3.905 24.752-2.446 15.528a2.1 2.1 0 0 0 2.075 2.43h13.508a2.59 2.59 0 0 0 2.556-2.185l3.558-22.567a2.59 2.59 0 0 1 2.558-2.185h7.953c12.525 0 23.153-9.137 25.095-21.519 1.379-8.788-3.047-16.784-10.611-20.75z" fill="#0070e0" />
        <path d="M-923.716 21.779c-1.273 0-2.358.926-2.556 2.183l-10.6 67.216c-.201 1.276.785 2.43 2.077 2.43h15.719l3.903-24.752 4.247-26.936a2.59 2.59 0 0 1 2.556-2.185h22.519c4.098 0 7.836.956 11.019 2.624.218-11.273-9.084-20.58-21.873-20.58z" fill="#003087" />
      </g>
    </svg>`;
}

/**
 * 1-to-1 EdgeTX Lua screen state machine (`boot_color.lua`, `ldr_color.lua`, `pp_color.lua`, `rp_color.lua`):
 * - `resume`: Fast Re-Entry ("Resuming session") when reopening with stored UID + lastTarget
 * - `uid_entry`: Step 1/2a-sync ("Set ExpressLRS UID")
 * - `profile_confirm`: Step 2 ("Choose pilot profile": Continue as X | Not me, or "No pilot profile linked yet")
 * - `pick_pilot`: Step 2 subpage ("Find existing pilot") -> returns to `profile_confirm` on Pair
 * - `create_pilot`: Step 2 subpage ("Create pilot profile") -> returns to `profile_confirm` on Create
 * - `event_confirm`: Step 3 ("Join practice" / "Join race" / "No active event", zero "Not me" button)
 * - `app`: Main Pilot App (only state where the bottom navigation ribbon is shown!)
 */
export type FlyScreen =
  | "resume"
  | "uid_entry"
  | "profile_confirm"
  | "pick_pilot"
  | "create_pilot"
  | "event_confirm"
  | "app";

interface FlyRouteEntry {
  screen: FlyScreen;
  tab: string;
  stepId: number;
  showBack?: boolean;
}

interface QueueViewState {
  seen: boolean;
  isOpenQual: boolean;
  canSelfJoin: boolean;
  autoRequeue: boolean;
  isAway: boolean;
  holdsUpcomingSeat: boolean;
  totalRows: number;
  currentRelRow: number;
  myNextRelRow: number;
  rows: RaceQueueHeatRow[];
  detailByRel: Record<number, RaceHeatDetailSeat[]>;
}

// Canonical 32-color SlapRF pilot palette (1-to-1 match with `internal/domain/pilot.go:basePilotPalette` & `ui_prim.lua:PILOT_PALETTE_RGB`)
const PILOT_DOT_PALETTE = [
  "#ef4444",
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#a855f7",
  "#06b6d4",
  "#ec4899",
  "#84cc16",
  "#f97316",
  "#14b8a6",
  "#6366f1",
  "#eab308",
  "#fb7185",
  "#38bdf8",
  "#c084fc",
  "#4ade80",
  "#f43f5e",
  "#2563eb",
  "#059669",
  "#d97706",
  "#9333ea",
  "#0891b2",
  "#db2777",
  "#65a30d",
  "#ea580c",
  "#0d9488",
  "#4f46e5",
  "#ca8a04",
  "#e11d48",
  "#0284c7",
  "#7c3aed",
  "#16a34a",
];

function pilotSlotColor(slotOrRank: number): string {
  const idx = Math.max(0, (slotOrRank || 1) - 1) % PILOT_DOT_PALETTE.length;
  return PILOT_DOT_PALETTE[idx];
}

function formatLuaCs(cs: number): string {
  if (!cs || cs <= 0 || cs >= 65530) return "--";
  return `${(cs / 100).toFixed(2)}s`;
}

function formatSplitNoUnit(cs: number): string {
  if (!cs || cs <= 0 || cs >= 16380) return "--";
  return (cs / 100).toFixed(2);
}

function formatLapWallClockSec(epochSec: number | undefined): string {
  if (!epochSec || epochSec <= 0 || !Number.isFinite(epochSec)) return "--";
  const d = new Date(epochSec * 1000);
  if (Number.isNaN(d.getTime())) return "--";
  return d.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatBreakDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s >= 60) {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return r > 0 ? `${m}m ${String(r).padStart(2, "0")}s` : `${m}m`;
  }
  return `${s}s`;
}

function formatCountdownClock(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatHeatDisplayLabel(rawLabel: string, isOpenQual: boolean): string {
  if (!rawLabel || rawLabel === "---") return "--";
  if (isOpenQual) {
    const m = /^OQ-H(\d+)$/i.exec(rawLabel.trim());
    if (m) {
      return tx("Heat {num}", { num: m[1] });
    }
  }
  return rawLabel;
}

function bandRangeMhz(band: number): string {
  let min = 9999;
  let max = 0;
  for (const ch of legalBandChannels(band)) {
    const f = bandChFrequencyMhz(band, ch);
    if (f > 0) {
      if (f < min) min = f;
      if (f > max) max = f;
    }
  }
  return max > 0 ? `${min}-${max} MHz` : "";
}

function resolveValidPilotUid(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const res = parseOrDeriveElrsUid(trimmed);
  if (!res.uid) return "";
  if (res.mode === "phrase" && trimmed.length < 6) return "";
  return res.uid;
}

function createEmptyQueueState(): QueueViewState {
  return {
    seen: false,
    isOpenQual: false,
    canSelfJoin: false,
    autoRequeue: false,
    isAway: false,
    holdsUpcomingSeat: false,
    totalRows: 0,
    currentRelRow: 255,
    myNextRelRow: 255,
    rows: [],
    detailByRel: {},
  };
}

function renderZigzagDividerHtml(label: string): string {
  const zigSvg = `<svg class="fly-zigzag-line" viewBox="0 0 120 8" preserveAspectRatio="none" aria-hidden="true"><path d="M0 4 L4 1 L10 7 L16 1 L22 7 L28 1 L34 7 L40 1 L46 7 L52 1 L58 7 L64 1 L70 7 L76 1 L82 7 L88 1 L94 7 L100 1 L106 7 L112 1 L118 7 L120 4" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return `
    <div class="fly-zigzag-row" role="separator">
      ${zigSvg}
      <span class="fly-zigzag-label">${esc(label)}</span>
      ${zigSvg}
    </div>
  `;
}

export class FlyApp {
  private readonly root: HTMLElement;
  private readonly client: FlyBffClient;
  private readonly audio: FlyPocketAudio;
  private readonly simSlot: string;
  private simPlatform: "android" | "ios" | "" = "";
  private simDevice = "";
  private readonly simDemo: boolean;
  private simKeyboard: SimVirtualKeyboard | null = null;
  private lastPostedSimStateJson = "";

  private uidHex = "";
  private phraseInput = "";
  private phraseRevealed = false;
  private demoPresetId = "oneeye";
  private savedTarget: FlySavedTarget = "";
  private backendVersion = formatCanonicalVersion(
    FLY_BUILD_INFO.releaseTag,
    FLY_BUILD_INFO.commitHash
  );
  private versionRequested = false;
  private activeLicense: "gpl" | "fair-source" = "gpl";
  private moreDrawerOpen = false;
  private moreDrawerClosing = false;
  private moreDrawerCloseTimer: number | null = null;
  private moreDrawerDragStartY: number | null = null;

  private screen: FlyScreen = "uid_entry";
  private navStack: FlyRouteEntry[] = [];
  private nextRouteStepId = 0;
  private browserHistoryEnabled = false;
  private pendingHistoryGoOps = 0;
  private pendingHistoryFlush: Array<() => void> = [];

  private claimSearchQuery = "";
  private claimTotal = 0;
  private claimRows: ClaimPilotRow[] = [];
  private createCallsign = "";
  private createBand = 1;
  private createCh = 1;

  private opMode: "practice" | "race" = "practice";
  private uidBound = false;
  private pracTab: PracNavTab = "practice";
  private raceTab: RaceNavTab = "race";

  private unifiedStatus: RadioUnifiedStatusFrame | null = null;
  private pracMyLaps: PracPilotMyLapsFrame | null = null;
  private pracEventInfo: PracPilotEventInfoFrame | null = null;
  private pracChannels: PracPilotChannelsFrame | null = null;
  private pracChOwnerNames: Record<number, string[]> = {};
  private pracOwnerByBandCh: Record<string, string> = {};
  private pracViewBand = 1;
  private pracViewBandInitialized = false;

  private pracHistTotal = 0;
  private pracHistServerBase = 0;
  private pracHistSyncedKey = "";
  private pracHistScrolledDown = false;
  private pracHistHydratingMore = false;
  private pracHistRows: PracHistLapRow[] = [];
  private pracHistSectorCount = 0;
  private pracHistPbCs = 0;
  private pracHistPbLapIdx = 4095;
  private pracHistSplits: Record<number, PracHistRowSplits> = {};
  private pracHistTimes: Record<number, number> = {};
  private pracRecentRows: PracHistLapRow[] = [];
  private pracRecentSplits: Record<number, PracHistRowSplits> = {};
  private pracRecentTimes: Record<number, number> = {};
  private pracRecentSectorCount = 0;
  private pracRecentTotal = 0;
  private pracRecentSyncedKey = "";

  private raceMain: RacePilotMainFrame | null = null;
  private raceEventInfo: RacePilotEventInfoFrame | null = null;
  private raceHeatSeats: RaceHeatDetailSeat[] = [];

  private raceQueue: QueueViewState = createEmptyQueueState();
  private raceSchedule: QueueViewState = createEmptyQueueState();

  private standingsRows: RaceStandingsRow[] = [];
  private standingsTotal = 0;
  private standingsCutline = 0;
  private standingsQualCutline = false;
  private standingsMyRank = 0;

  private profileFrame: PilotProfileFrame | null = null;
  private stagedClaimPilot: { slotIndex: number; callsign: string } | null = null;
  private activeNotice: RadioAdminNoticeFrame | null = null;
  private lastHandledNoticeSeq = 0;

  private connectedOk = false;
  private simArmed = false;
  private pendingSimArmTarget: boolean | null = null;
  private pollTimer: number | null = null;
  private pollInFlight = false;
  private pollTickCount = 0;
  private busyAction = false;
  private destroyed = false;
  private readonly rootAbort = new AbortController();
  private unsubTheme: (() => void) | null = null;
  private unsubLocale: (() => void) | null = null;
  private unsubMode: (() => void) | null = null;
  private unsubSim: (() => void) | null = null;
  private unsubAudio: (() => void) | null = null;

  private shellBuilt = false;
  private lastTopBarHtml = "";
  private lastBodyKey = "";
  private lastBodyHtml = "";
  private lastOverlayHtml = "";
  private lastRibbonKey = "";
  private lastRibbonAutoScrollKey = "";
  private ribbonDrag: {
    active: boolean;
    moved: boolean;
    pointerId: number;
    startX: number;
    scrollLeft0: number;
  } = { active: false, moved: false, pointerId: -1, startX: 0, scrollLeft0: 0 };

  constructor(root: HTMLElement, opts?: { client?: FlyBffClient }) {
    this.root = root;
    let qSlot = "";
    let qPlatform: "android" | "ios" | "" = "";
    let qDevice = "";
    let qDemo = false;
    let qMuted = false;
    let qSimPhrase = "";
    let qSimUid = "";
    let qSimUnpaired = false;
    if (typeof window !== "undefined" && window.location) {
      try {
        const sp = new URLSearchParams(window.location.search);
        qSlot = (sp.get("simSlot") || "").trim().toUpperCase();
        const rawPlat = (sp.get("simPlatform") || "").trim().toLowerCase();
        if (rawPlat === "ios" || rawPlat === "iphone" || rawPlat === "ipad") {
          qPlatform = "ios";
        } else if (rawPlat === "android" || rawPlat === "pixel") {
          qPlatform = "android";
        }
        qDevice = (sp.get("simDevice") || "").trim();
        const qOrient = (sp.get("simOrientation") || "").trim().toLowerCase();
        if (qOrient === "landscape" || qOrient === "portrait") {
          document.documentElement.dataset.simOrientation = qOrient;
        }
        qDemo = sp.get("simDemo") === "1";
        qMuted = sp.get("simMuted") === "1";
        qSimPhrase = (sp.get("simPhrase") || "").trim();
        qSimUid = (sp.get("uid") || "").trim();
        qSimUnpaired = sp.get("simUnpaired") === "1";
      } catch {
        // ignore
      }
    }
    this.simSlot = qSlot;
    this.simPlatform = qPlatform;
    this.simDevice = qDevice;
    this.simDemo = qDemo;

    if (this.simSlot && typeof document !== "undefined") {
      const htmlEl = document.documentElement;
      htmlEl.dataset.simSlot = this.simSlot;
      if (this.simPlatform) htmlEl.dataset.simPlatform = this.simPlatform;
      if (this.simDevice) htmlEl.dataset.simDevice = this.simDevice;
      htmlEl.dataset.simForm =
        this.simDevice === "ipad_air" || this.simDevice === "pixel_tablet" ? "tablet" : "phone";
    }

    this.client = opts?.client ?? new FlyBffClient();
    installWakeLock();
    setWakeLockEnabled(!this.simSlot);
    this.audio = new FlyPocketAudio(true);
    if (this.simSlot) {
      this.audio.setExternalMuted(qMuted);
      this.audio.setOnBuzz((_pattern, mode) => {
        this.postSimMessage({
          type: "slaprf-fly-sim-buzz",
          slot: this.simSlot,
          platform: this.simPlatform || "android",
          mode,
        });
      });
    }

    this.uidHex = this.readStoredUid();
    this.phraseInput = this.readStoredPhrase();
    this.savedTarget = this.readStoredLastTarget();
    this.demoPresetId = this.readStoredDemoPreset();

    if (this.simSlot) {
      if (qSimUnpaired) {
        this.demoPresetId = "unpaired";
        this.writeStoredPhrase("");
        this.writeStoredUid("");
        this.writeStoredLastTarget("");
      } else if (qSimPhrase) {
        const seededUid = resolveValidPilotUid(qSimPhrase);
        if (seededUid && seededUid !== this.uidHex) {
          this.writeStoredPhrase(qSimPhrase);
          this.writeStoredUid(seededUid);
          this.writeStoredLastTarget("");
        }
      } else if (qSimUid) {
        const seededUid = resolveValidPilotUid(qSimUid);
        if (seededUid && seededUid !== this.uidHex) {
          this.writeStoredUid(seededUid);
          this.writeStoredLastTarget("");
        }
      }
    }

    this.browserHistoryEnabled =
      !this.simSlot &&
      typeof window !== "undefined" &&
      typeof window.history !== "undefined" &&
      typeof document !== "undefined" &&
      document.getElementById("test-root") === null;

    this.initNavigationStack(false);
    this.bindRootEvents();
    this.bindPopStateHandler();
    this.bindViewportResizeSync();
    if (this.simSlot) {
      this.bindSimHostBridge();
    } else {
      this.bindRealVisualViewportKeyboardSync();
    }
    this.unsubTheme = subscribeAppTheme(() => {
      this.lastTopBarHtml = "";
      this.lastBodyHtml = "";
      this.lastOverlayHtml = "";
      this.syncMoreDrawerState();
      this.render();
    });
    this.unsubLocale = subscribeLocale(() => {
      this.lastTopBarHtml = "";
      this.lastBodyHtml = "";
      this.lastOverlayHtml = "";
      this.lastRibbonKey = "";
      this.lastRibbonAutoScrollKey = "";
      this.render();
    });
    this.unsubAudio = this.audio.subscribe(() => {
      this.renderTopBar();
      if (this.screen === "app" && this.activeTabId() === "settings") {
        this.render();
      }
    });
    this.unsubMode = this.client.onModeChange((mode) => {
      if (this.client.isDemoMode()) {
        this.audio.applyDefaultIfUnset(false);
        this.applyDemoPresetOnBoot();
      } else if (mode === "native_server") {
        this.audio.applyDefaultIfUnset(true);
      }
      this.render();
    });
    this.unsubSim = this.client.onSimStateChange(() => {
      if (!this.client.isSimMode()) {
        this.simArmed = false;
        this.pendingSimArmTarget = null;
      } else if (this.pendingSimArmTarget === null) {
        const srvArm = this.client.getServerArmed();
        if (srvArm !== null) {
          this.simArmed = srvArm;
        }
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
      this.initNavigationStack(!this.simSlot);
    } else {
      this.audio.applyDefaultIfUnset(true);
    }
    await this.pollNow(true);
    this.scheduleNextPoll();
  }

  public destroy(): void {
    this.destroyed = true;
    this.simKeyboard?.destroy();
    this.simKeyboard = null;
    this.rootAbort.abort();
    if (typeof document !== "undefined") {
      document.documentElement.classList.remove("fly-lock-viewport");
      delete document.documentElement.dataset.kbOpen;
      delete document.documentElement.dataset.simKbOpen;
      document.documentElement.style.removeProperty("--sim-kb-height");
    }
    if (this.pollTimer !== null) {
      window.clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.moreDrawerCloseTimer !== null) {
      window.clearTimeout(this.moreDrawerCloseTimer);
      this.moreDrawerCloseTimer = null;
    }
    this.unsubTheme?.();
    this.unsubLocale?.();
    this.unsubMode?.();
    this.unsubSim?.();
    this.unsubAudio?.();
    this.client.destroy();
  }

  private isOpenQualRace(): boolean {
    if (this.raceMain) return this.raceMain.isOpenQual;
    if (this.raceEventInfo) return this.raceEventInfo.isOpenQual;
    return this.raceQueue.isOpenQual;
  }

  private isInMainApp(): boolean {
    return this.screen === "app" && Boolean(this.uidHex) && this.uidBound;
  }

  private isOnboardingActive(): boolean {
    return this.screen !== "app";
  }

  private activeTabId(): string {
    if (this.opMode === "practice") return this.pracTab;
    if (this.raceTab === "queue" && !this.isOpenQualRace()) {
      return "schedule";
    }
    return this.raceTab;
  }

  private defaultMainTabForMode(): string {
    return this.opMode === "race" ? "race" : "practice";
  }

  private runOrQueueHistoryOp(fn: () => void): void {
    if (!this.browserHistoryEnabled) return;
    if (this.pendingHistoryGoOps > 0) {
      this.pendingHistoryFlush.push(fn);
      return;
    }
    try {
      fn();
    } catch {
      // Ignore SecurityError / pushState rate-limit fallback
    }
  }

  private makeBrowserState(entry: FlyRouteEntry): Record<string, unknown> {
    return {
      __slaprfFly: true,
      stepId: entry.stepId,
      screen: entry.screen,
      tab: entry.tab,
      showBack: Boolean(entry.showBack),
    };
  }

  private initNavigationStack(demoBoot: boolean): void {
    this.navStack = [];
    this.nextRouteStepId = 0;

    const mk = (screen: FlyScreen, tab = ""): FlyRouteEntry => ({
      screen,
      tab,
      stepId: this.nextRouteStepId++,
    });

    if (demoBoot && this.uidHex) {
      const mainTab = this.defaultMainTabForMode();
      this.navStack = [
        mk("uid_entry"),
        mk("profile_confirm"),
        mk("event_confirm"),
        mk("app", mainTab),
      ];
    } else if (!this.uidHex) {
      this.navStack = [mk("uid_entry")];
    } else if (this.savedTarget === "pp" || this.savedTarget === "rp") {
      this.opMode = this.savedTarget === "rp" ? "race" : "practice";
      this.navStack = [mk("uid_entry"), mk("profile_confirm"), mk("resume")];
    } else {
      this.navStack = [mk("uid_entry"), mk("profile_confirm")];
    }

    const top = this.navStack[this.navStack.length - 1];
    this.applyRouteEntry(top, false);

    if (this.browserHistoryEnabled) {
      try {
        window.history.replaceState(this.makeBrowserState(this.navStack[0]), "");
        for (let i = 1; i < this.navStack.length; i++) {
          window.history.pushState(this.makeBrowserState(this.navStack[i]), "");
        }
      } catch {
        // Ignore rate-limited history
      }
    }
  }

  private applyRouteEntry(entry: FlyRouteEntry, triggerPoll = true): void {
    this.closeMoreDrawer(true);
    if (entry.screen === "uid_entry" || entry.screen === "pick_pilot") {
      this.stagedClaimPilot = null;
    }
    this.screen = entry.screen;
    if (entry.screen === "app" && entry.tab) {
      if (this.opMode === "practice") {
        const allowed: PracNavTab[] = [
          "practice",
          "channels",
          "laps",
          "profile",
          "settings",
          "about",
        ];
        if (allowed.includes(entry.tab as PracNavTab)) {
          this.pracTab = entry.tab as PracNavTab;
        }
      } else {
        const allowedRace: RaceNavTab[] = [
          "race",
          "queue",
          "schedule",
          "standings",
          "profile",
          "settings",
          "about",
        ];
        if (allowedRace.includes(entry.tab as RaceNavTab)) {
          this.raceTab = entry.tab as RaceNavTab;
        }
      }
      if (entry.tab === "about") {
        void this.loadBackendVersionIfNeeded();
      }
    }
    this.audio.setKeepAwake(this.screen === "app" && this.uidBound);
    this.render();
    if (triggerPoll) {
      void this.pollNow(true);
    }
  }

  private async loadBackendVersionIfNeeded(): Promise<void> {
    if (this.versionRequested || typeof window === "undefined" || typeof window.fetch !== "function") {
      return;
    }
    this.versionRequested = true;
    try {
      const res = await window.fetch("/v1/version", {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!res.ok) return;
      const info = (await res.json()) as { release_tag?: string; commit_hash?: string };
      if (info && (info.release_tag || info.commit_hash)) {
        const nextVer = formatCanonicalVersion(info.release_tag, info.commit_hash);
        if (nextVer !== this.backendVersion) {
          this.backendVersion = nextVer;
          this.lastBodyHtml = "";
          this.render();
        }
      }
    } catch {
      // Keep build-time fallback version
    }
  }

  private openMoreDrawer(): void {
    if (this.moreDrawerCloseTimer !== null) {
      window.clearTimeout(this.moreDrawerCloseTimer);
      this.moreDrawerCloseTimer = null;
    }
    this.moreDrawerClosing = false;
    this.moreDrawerOpen = true;
    this.syncMoreDrawerState();
  }

  private closeMoreDrawer(immediate = false): void {
    if (!this.moreDrawerOpen && !this.moreDrawerClosing) return;
    if (this.moreDrawerCloseTimer !== null) {
      window.clearTimeout(this.moreDrawerCloseTimer);
      this.moreDrawerCloseTimer = null;
    }
    if (immediate) {
      this.moreDrawerOpen = false;
      this.moreDrawerClosing = false;
      this.syncMoreDrawerState();
      return;
    }
    this.moreDrawerOpen = false;
    this.moreDrawerClosing = true;
    this.syncMoreDrawerState();
    this.moreDrawerCloseTimer = window.setTimeout(() => {
      this.moreDrawerCloseTimer = null;
      this.moreDrawerClosing = false;
      this.syncMoreDrawerState();
    }, 180);
  }

  private syncMoreDrawerState(): void {
    const dockSlot = this.root.querySelector<HTMLElement>("[data-fly-dock]");
    if (!dockSlot) return;
    const overlay = dockSlot.querySelector<HTMLElement>("[data-fly-more-overlay]");
    if (overlay) {
      const visible = this.moreDrawerOpen || this.moreDrawerClosing;
      overlay.hidden = !visible;
      overlay.classList.toggle("is-closing", this.moreDrawerClosing);
    }
    const activeTab = this.activeTabId();
    const moreBtn = dockSlot.querySelector<HTMLButtonElement>("[data-fly-toggle-more]");
    if (moreBtn) {
      moreBtn.setAttribute("aria-expanded", this.moreDrawerOpen ? "true" : "false");
      moreBtn.classList.toggle("is-active", this.moreDrawerOpen);
    }
    dockSlot.querySelectorAll<HTMLElement>("[data-fly-more-route]").forEach((tile) => {
      tile.classList.toggle("is-active", tile.dataset.flyMoreRoute === activeTab);
    });
    const appTheme = getAppTheme();
    dockSlot.querySelectorAll<HTMLButtonElement>("[data-fly-set-theme]").forEach((btn) => {
      const isAct = btn.dataset.flySetTheme === appTheme;
      btn.classList.toggle("is-active", isAct);
      btn.setAttribute("aria-pressed", isAct ? "true" : "false");
    });
  }

  public canNavigateBack(): boolean {
    return this.navStack.length > 1;
  }

  private canShowInAppBack(): boolean {
    if (this.screen !== "app" || this.navStack.length <= 1) return false;
    const cur = this.navStack[this.navStack.length - 1];
    return Boolean(cur?.showBack);
  }

  public pushRoute(
    screen: FlyScreen,
    tab = "",
    triggerPoll = true,
    showBack = false
  ): void {
    const cur = this.navStack[this.navStack.length - 1];
    const resolvedTab = screen === "app" ? tab || this.activeTabId() : "";
    if (cur && cur.screen === screen && cur.tab === resolvedTab) {
      if (showBack && !cur.showBack) {
        cur.showBack = true;
      }
      this.applyRouteEntry(cur, triggerPoll);
      return;
    }
    const entry: FlyRouteEntry = {
      screen,
      tab: resolvedTab,
      stepId: this.nextRouteStepId++,
      showBack,
    };
    this.navStack.push(entry);
    if (this.navStack.length > 32) {
      this.navStack.splice(2, this.navStack.length - 32);
    }
    this.runOrQueueHistoryOp(() => {
      window.history.pushState(this.makeBrowserState(entry), "");
    });
    this.applyRouteEntry(entry, triggerPoll);
  }

  public goBackToScreen(targetScreen: FlyScreen, triggerPoll = true): void {
    let foundIdx = -1;
    for (let i = this.navStack.length - 1; i >= 0; i--) {
      if (this.navStack[i].screen === targetScreen) {
        foundIdx = i;
        break;
      }
    }
    if (foundIdx >= 0) {
      const delta = this.navStack.length - 1 - foundIdx;
      this.navStack = this.navStack.slice(0, foundIdx + 1);
      const target = this.navStack[foundIdx];
      if (delta > 0 && this.browserHistoryEnabled) {
        this.pendingHistoryGoOps++;
        try {
          window.history.go(-delta);
        } catch {
          this.pendingHistoryGoOps = Math.max(0, this.pendingHistoryGoOps - 1);
        }
      }
      this.applyRouteEntry(target, triggerPoll);
      return;
    }
    // Fallback if targetScreen was never pushed yet
    const entry: FlyRouteEntry = {
      screen: targetScreen,
      tab: "",
      stepId: this.nextRouteStepId++,
    };
    this.navStack =
      targetScreen === "uid_entry"
        ? [entry]
        : [
            { screen: "uid_entry", tab: "", stepId: this.nextRouteStepId++ },
            entry,
          ];
    this.runOrQueueHistoryOp(() => {
      window.history.replaceState(this.makeBrowserState(entry), "");
    });
    this.applyRouteEntry(entry, triggerPoll);
  }

  public navigateBack(): void {
    if (this.navStack.length <= 1) return;
    if (this.browserHistoryEnabled) {
      window.history.back();
      return;
    }
    this.navStack.pop();
    const prev = this.navStack[this.navStack.length - 1];
    if (prev) {
      this.applyRouteEntry(prev, true);
    }
  }

  private bindPopStateHandler(): void {
    if (typeof window === "undefined") return;
    window.addEventListener(
      "popstate",
      (e) => {
        if (this.destroyed) return;
        if (this.pendingHistoryGoOps > 0) {
          this.pendingHistoryGoOps--;
          if (this.pendingHistoryGoOps === 0 && this.pendingHistoryFlush.length > 0) {
            const queued = this.pendingHistoryFlush.splice(0);
            for (const fn of queued) {
              try {
                fn();
              } catch {
                // ignore
              }
            }
          }
          return;
        }
        const st = e.state as Record<string, unknown> | null;
        if (st && st.__slaprfFly === true && typeof st.stepId === "number") {
          const idx = this.navStack.findIndex((it) => it.stepId === st.stepId);
          if (idx >= 0) {
            this.navStack = this.navStack.slice(0, idx + 1);
            this.applyRouteEntry(this.navStack[idx], true);
            return;
          }
          const screen = st.screen as FlyScreen;
          const tab = typeof st.tab === "string" ? st.tab : "";
          const restored: FlyRouteEntry = {
            screen,
            tab,
            stepId: st.stepId,
            showBack: st.showBack === true,
          };
          this.navStack.push(restored);
          this.applyRouteEntry(restored, true);
          return;
        }
        if (this.navStack.length > 1) {
          this.navStack.pop();
          const prev = this.navStack[this.navStack.length - 1];
          if (prev) {
            this.applyRouteEntry(prev, true);
          }
        }
      },
      { signal: this.rootAbort.signal }
    );
  }

  private storageBucket(): Storage | null {
    try {
      if (this.simSlot && this.simDemo && typeof sessionStorage !== "undefined") {
        return sessionStorage;
      }
      if (typeof localStorage !== "undefined") {
        return localStorage;
      }
    } catch {
      // ignore
    }
    return null;
  }

  private storageKey(baseKey: string): string {
    return this.simSlot ? `${baseKey}.sim_${this.simSlot}` : baseKey;
  }

  private postSimMessage(payload: Record<string, unknown>): void {
    if (!this.simSlot || typeof window === "undefined" || !window.parent || window.parent === window) {
      return;
    }
    try {
      const targetOrigin =
        window.location && window.location.origin && window.location.origin !== "null"
          ? window.location.origin
          : "*";
      window.parent.postMessage(payload, targetOrigin);
    } catch {
      // ignore
    }
  }

  private postSimStateIfChanged(): void {
    if (!this.simSlot) return;
    const callsign =
      this.pracMyLaps?.fullCallsign ||
      this.raceMain?.myCallsign ||
      this.unifiedStatus?.myCallsign ||
      "";
    const stats = this.client.getStats();
    const payload = {
      type: "slaprf-fly-sim-state",
      slot: this.simSlot,
      uidHex: this.uidHex,
      uidBound: this.uidBound,
      callsign,
      connected:
        this.connectedOk &&
        !this.client.isSimLinkOffline() &&
        this.client.getMode() !== "radio_link_disabled",
      linkOffline: this.client.isSimLinkOffline(),
      armed: this.simArmed,
      screen: this.screen,
      tab: this.activeTabId(),
      opMode: this.opMode,
      canBack: this.canNavigateBack(),
      rxCount: stats.rxCount,
      txCount: stats.txCount,
      lastByteLen: stats.lastByteLen,
    };
    const serialized = JSON.stringify(payload);
    if (serialized === this.lastPostedSimStateJson) return;
    this.lastPostedSimStateJson = serialized;
    this.postSimMessage(payload);
  }

  private setSimArmedState(nextArmed: boolean): void {
    if (!this.client.isSimMode() || !this.uidHex || !this.uidBound) return;
    this.simArmed = nextArmed;
    this.pendingSimArmTarget = nextArmed;
    this.renderTopBar();
    this.postSimStateIfChanged();
    const page =
      this.opMode === "race" ? RADIO_PAGE_RACE_PILOT_MAIN : RADIO_PAGE_PRAC_PILOT_MAIN;
    void this.runCommand(page, 4, RADIO_CMD_PILOT_ARM_STATE, nextArmed ? 1 : 0, 0).finally(() => {
      if (this.pendingSimArmTarget === nextArmed) {
        this.pendingSimArmTarget = null;
        const srvArm = this.client.getServerArmed();
        if (srvArm !== null) {
          this.simArmed = srvArm;
        }
        this.renderTopBar();
        this.postSimStateIfChanged();
      }
    });
  }

  private wipeSimDeviceStorage(): void {
    this.activeNotice = null;
    this.lastHandledNoticeSeq = 0;
    this.pracTab = "practice";
    this.raceTab = "race";
    this.pracViewBandInitialized = false;
    this.simArmed = false;
    this.pendingSimArmTarget = null;
    this.demoPresetId = "unpaired";
    const store = this.storageBucket();
    try {
      store?.setItem(this.storageKey(FLY_DEMO_PRESET_STORAGE_KEY), "unpaired");
    } catch {
      // ignore
    }
    this.writeStoredUid("");
    this.writeStoredPhrase("");
    this.writeStoredLastTarget("");
    this.uidBound = false;
    this.unifiedStatus = null;
    this.pracMyLaps = null;
    this.raceMain = null;
    this.profileFrame = null;
    this.initNavigationStack(false);
    void this.pollNow(true);
  }

  private bindSimHostBridge(): void {
    if (typeof window === "undefined") return;
    window.addEventListener(
      "message",
      (e: MessageEvent) => {
        if (this.destroyed) return;
        if (
          e.origin &&
          window.location.origin &&
          window.location.origin !== "null" &&
          e.origin !== window.location.origin
        ) {
          return;
        }
        const raw = e.data;
        if (!raw || typeof raw !== "object") return;
        const msg = raw as Record<string, unknown>;
        if (msg.type !== "slaprf-fly-sim-cmd") return;
        if (typeof msg.slot === "string" && msg.slot.toUpperCase() !== this.simSlot) return;

        const cmd = String(msg.cmd || "");
        if (cmd === "set-theme") {
          setAppTheme(msg.theme === "light" ? "light" : "dark");
        } else if (cmd === "set-locale" && typeof msg.locale === "string") {
          void setLocale(msg.locale as LocalePreference);
        } else if (cmd === "set-muted") {
          this.audio.setExternalMuted(Boolean(msg.muted));
        } else if (cmd === "set-target") {
          this.client.setTargetUrl(typeof msg.targetUrl === "string" ? msg.targetUrl : "");
          void this.pollNow(true);
        } else if (cmd === "set-link-offline") {
          const off = Boolean(msg.offline);
          this.client.setSimLinkOffline(off);
          if (off) {
            this.connectedOk = false;
            this.render();
          } else {
            void this.pollNow(true);
          }
        } else if (cmd === "set-armed") {
          const nextArmed =
            typeof msg.armed === "boolean" ? msg.armed : !this.simArmed;
          this.setSimArmedState(nextArmed);
        } else if (cmd === "force-poll") {
          void this.pollNow(true);
        } else if (cmd === "wipe-device") {
          this.wipeSimDeviceStorage();
        } else if (cmd === "nav-back") {
          this.navigateBack();
        } else if (cmd === "select-pilot") {
          const presetId = typeof msg.presetId === "string" ? msg.presetId : "";
          const phrase = typeof msg.phrase === "string" ? msg.phrase.trim() : "";
          const rawUid = typeof msg.uidHex === "string" ? msg.uidHex.trim() : "";
          const unpaired = Boolean(msg.unpaired);
          if (unpaired || presetId === "unpaired") {
            this.wipeSimDeviceStorage();
          } else {
            const preset = presetId
              ? DEMO_PILOT_PRESETS.find((p) => p.id === presetId)
              : undefined;
            const targetPhrase = preset ? preset.phrase : phrase;
            const uid =
              (preset ? preset.uid : "") ||
              (rawUid ? resolveValidPilotUid(rawUid) : "") ||
              (targetPhrase ? resolveValidPilotUid(targetPhrase) : "");
            if (uid) {
              this.activeNotice = null;
              this.lastHandledNoticeSeq = 0;
              this.pracTab = "practice";
              this.raceTab = "race";
              this.pracViewBandInitialized = false;
              this.uidBound = false;
              this.unifiedStatus = null;
              this.pracMyLaps = null;
              this.raceMain = null;
              this.pracEventInfo = null;
              this.raceEventInfo = null;
              this.pracHistRows = [];
              this.pracHistTotal = 0;
              this.stagedClaimPilot = null;
              this.writeStoredPhrase(targetPhrase);
              this.writeStoredUid(uid);
              this.writeStoredLastTarget("");
              this.audio.resetTrackingForUid(uid);
              this.initNavigationStack(false);
              void this.pollNow(true);
            }
          }
        } else if (cmd === "set-device-meta") {
          if (typeof msg.platform === "string" && (msg.platform === "ios" || msg.platform === "android")) {
            this.simPlatform = msg.platform;
            document.documentElement.dataset.simPlatform = msg.platform;
          }
          if (typeof msg.device === "string") {
            this.simDevice = msg.device;
            document.documentElement.dataset.simDevice = msg.device;
            document.documentElement.dataset.simForm =
              msg.device === "ipad_air" || msg.device === "pixel_tablet" ? "tablet" : "phone";
          }
          if (
            typeof msg.orientation === "string" &&
            (msg.orientation === "portrait" || msg.orientation === "landscape")
          ) {
            document.documentElement.dataset.simOrientation = msg.orientation;
          }
          this.simKeyboard?.updateEnv({
            platform: this.resolveSimVkPlatform(),
            form: this.resolveSimVkForm(),
            orientation: this.resolveSimVkOrientation(),
          });
          this.render();
          if (typeof window.requestAnimationFrame === "function") {
            window.requestAnimationFrame(() => {
              if (!this.destroyed) this.render();
            });
          }
        }
      },
      { signal: this.rootAbort.signal }
    );
  }

  private bindViewportResizeSync(): void {
    if (typeof window === "undefined") return;
    window.addEventListener(
      "resize",
      () => {
        if (this.destroyed) return;
        this.render();
      },
      { signal: this.rootAbort.signal }
    );
  }

  private renderHistTopOrClearActionHtml(): string {
    if (this.pracHistTotal <= 0) return "";
    if (this.pracHistScrolledDown) {
      return `<button type="button" class="btn btn-sm" data-fly-hist-top>${icons.chevronUp(
        13
      )}<span>${esc(tx("Top"))}</span></button>`;
    }
    return `<button type="button" class="btn btn-sm btn-ghost" data-fly-clear-own-laps>${icons.close(
      13
    )}<span>${esc(tx("Clear all"))}</span></button>`;
  }

  private syncHistTopClearSlotInPlace(): void {
    const slot = this.root.querySelector<HTMLElement>("[data-fly-hist-top-slot]");
    if (!slot) return;
    slot.innerHTML = this.renderHistTopOrClearActionHtml();
    if (this.lastBodyKey === "prac:laps") {
      // Keep `lastBodyHtml` equal to the raw template output (not browser-serialized `bodyEl.innerHTML`)
      // so the next 500 ms telemetry poll does not destroy and recreate the scroll container.
      this.lastBodyHtml = this.renderPracticeHistoryTab();
    }
  }

  private scrollToContainerTop(scrollSelector: string): void {
    const scrollEl = this.root.querySelector<HTMLElement>(scrollSelector);
    if (!scrollEl) return;
    if (typeof scrollEl.scrollTo === "function") {
      scrollEl.scrollTo({ top: 0, behavior: "auto" });
    }
    scrollEl.scrollTop = 0;
    const mainEl = this.root.querySelector<HTMLElement>(".fly-main");
    if (mainEl && mainEl.scrollTop > 0) {
      mainEl.scrollTop = 0;
    }
  }

  private flashAndScrollRow(scrollSelector: string, rowSelector: string): void {
    const scrollEl = this.root.querySelector<HTMLElement>(scrollSelector);
    const rowEl = scrollEl?.querySelector<HTMLElement>(rowSelector);
    if (!scrollEl || !rowEl) return;
    const scrollRect = scrollEl.getBoundingClientRect();
    const rowRect = rowEl.getBoundingClientRect();
    const relTop =
      scrollRect.height > 0
        ? rowRect.top - scrollRect.top + scrollEl.scrollTop
        : rowEl.offsetTop;
    const viewH = scrollEl.clientHeight || 170;
    const rowH = rowRect.height || rowEl.offsetHeight || 36;
    const targetTop = Math.max(0, relTop - Math.max(0, (viewH - rowH) / 2));
    if (typeof scrollEl.scrollTo === "function") {
      scrollEl.scrollTo({ top: targetTop, behavior: "auto" });
    }
    scrollEl.scrollTop = targetTop;
    if (scrollEl.dataset.flyScroll === "fly-hist-lap") {
      const down = scrollEl.scrollTop > 12;
      if (down !== this.pracHistScrolledDown) {
        this.pracHistScrolledDown = down;
        this.syncHistTopClearSlotInPlace();
      }
    }
    rowEl.classList.remove("is-jump-flash");
    void rowEl.offsetWidth;
    rowEl.classList.add("is-jump-flash");
    window.setTimeout(() => {
      rowEl.classList.remove("is-jump-flash");
    }, 1100);
  }

  private resolveSimVkPlatform(): SimVkPlatform {
    return this.simPlatform === "ios" ? "ios" : "android";
  }

  private resolveSimVkForm(): SimVkForm {
    return this.simDevice === "ipad_air" || this.simDevice === "pixel_tablet" ? "tablet" : "phone";
  }

  private resolveSimVkOrientation(): SimVkOrientation {
    if (typeof document !== "undefined" && document.documentElement.dataset.simOrientation === "landscape") {
      return "landscape";
    }
    if (typeof window !== "undefined" && window.innerWidth > window.innerHeight && window.innerWidth >= 560) {
      return "landscape";
    }
    return "portrait";
  }

  private bindRealVisualViewportKeyboardSync(): void {
    if (typeof window === "undefined" || !window.visualViewport) return;
    if (typeof document !== "undefined" && document.getElementById("test-root") !== null) return;
    const vv = window.visualViewport;
    const sync = () => {
      const fullH = window.innerHeight || vv.height;
      const kbOpen = fullH > 0 && vv.height < fullH * 0.78 && fullH - vv.height >= 110;
      if (kbOpen) {
        document.documentElement.dataset.kbOpen = "1";
      } else {
        delete document.documentElement.dataset.kbOpen;
      }
    };
    vv.addEventListener("resize", sync, { signal: this.rootAbort.signal });
  }

  private readStoredUid(): string {
    try {
      const q = new URLSearchParams(window.location.search).get("uid");
      if (q) {
        const uid = resolveValidPilotUid(q);
        if (uid) return uid;
      }
      const store = this.storageBucket();
      if (store) {
        const saved = store.getItem(this.storageKey(FLY_UID_STORAGE_KEY));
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
      const store = this.storageBucket();
      if (store) {
        if (this.uidHex) {
          store.setItem(this.storageKey(FLY_UID_STORAGE_KEY), this.uidHex);
        } else {
          store.removeItem(this.storageKey(FLY_UID_STORAGE_KEY));
        }
      }
    } catch {
      // ignore
    }
  }

  private readStoredPhrase(): string {
    try {
      const q = new URLSearchParams(window.location.search).get("uid");
      if (q && resolveValidPilotUid(q)) {
        return q.trim();
      }
      const store = this.storageBucket();
      if (store) {
        return store.getItem(this.storageKey(FLY_PHRASE_STORAGE_KEY)) || "";
      }
    } catch {
      // ignore
    }
    return "";
  }

  private writeStoredPhrase(phrase: string): void {
    const trimmed = phrase.trim();
    this.phraseInput = trimmed;
    try {
      const store = this.storageBucket();
      if (store) {
        if (trimmed) {
          store.setItem(this.storageKey(FLY_PHRASE_STORAGE_KEY), trimmed);
        } else {
          store.removeItem(this.storageKey(FLY_PHRASE_STORAGE_KEY));
        }
      }
    } catch {
      // ignore
    }
  }

  private readStoredLastTarget(): FlySavedTarget {
    try {
      const store = this.storageBucket();
      if (store) {
        const raw = (store.getItem(this.storageKey(FLY_LAST_TARGET_STORAGE_KEY)) || "").trim();
        if (raw === "pp" || raw === "rp") return raw;
      }
    } catch {
      // ignore
    }
    return "";
  }

  private writeStoredLastTarget(target: FlySavedTarget): void {
    this.savedTarget = target;
    try {
      const store = this.storageBucket();
      if (store) {
        if (target) {
          store.setItem(this.storageKey(FLY_LAST_TARGET_STORAGE_KEY), target);
        } else {
          store.removeItem(this.storageKey(FLY_LAST_TARGET_STORAGE_KEY));
        }
      }
    } catch {
      // ignore
    }
  }

  private readStoredDemoPreset(): string {
    try {
      const store = this.storageBucket();
      if (store) {
        const v = store.getItem(this.storageKey(FLY_DEMO_PRESET_STORAGE_KEY));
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
    const preset =
      DEMO_PILOT_PRESETS.find((p) => p.id === this.demoPresetId) ?? DEMO_PILOT_PRESETS[0];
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
    const store = this.storageBucket();
    try {
      store?.setItem(this.storageKey(FLY_DEMO_PRESET_STORAGE_KEY), preset.id);
    } catch {
      // ignore
    }
    this.activeNotice = null;
    this.lastHandledNoticeSeq = 0;
    this.pracTab = "practice";
    this.raceTab = "race";
    this.pracViewBandInitialized = false;
    if (preset.unpaired) {
      this.writeStoredUid("");
      this.writeStoredPhrase("");
      this.writeStoredLastTarget("");
      this.uidBound = false;
      this.unifiedStatus = null;
      this.initNavigationStack(false);
      void this.pollNow(true);
      return;
    }
    this.writeStoredPhrase(preset.phrase);
    this.writeStoredUid(preset.uid);
    this.initNavigationStack(true);
    void this.pollNow(true);
  }

  private currentPollIntervalMs(): number {
    if (this.client.getMode() === "radio_link_disabled") {
      return 3000;
    }
    if (this.isOnboardingActive()) {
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
      // Immediately acknowledge receipt (`0x52`) just like EdgeTX Lua `ui_prim.lua:1809`
      // so subsequent polls immediately resume live telemetry instead of re-popping 0x20.
      if (frame.noticeSeq !== 0) {
        void this.client
          .sendCommand(
            RADIO_PAGE_DIR_SESSIONS,
            0x80,
            this.uidHex,
            RADIO_CMD_ADMIN_ACK_NOTICE,
            frame.noticeSeq
          )
          .catch(() => undefined);
      }
      if (frame.noticeSeq !== 0 && frame.noticeSeq === this.lastHandledNoticeSeq) {
        return true;
      }
      this.lastHandledNoticeSeq = frame.noticeSeq;
      this.audio.onAdminNotice(frame);

      if (frame.noticeKind === 3) {
        this.uidBound = false;
        this.stagedClaimPilot = null;
        if (this.unifiedStatus) {
          this.unifiedStatus = { ...this.unifiedStatus, uidBound: false, mySlot: 0, myName: "" };
        }
        this.writeStoredLastTarget("");
        this.goBackToScreen("profile_confirm", false);
        showToast(frame.message || tx("Signed out by Race Director."), "info", {
          title: frame.title || tx("Signed out"),
        });
      } else if (frame.noticeKind === 1) {
        const rawMsg = (frame.message || "").trim();
        const buzzMsg =
          !rawMsg || rawMsg === "Race Director buzzed your radio"
            ? tx("Race Director buzzed you.")
            : rawMsg;
        const rawTitle = (frame.title || "").trim();
        const buzzTitle =
          !rawTitle || rawTitle.toUpperCase() === "BUZZ" ? tx("Buzz") : rawTitle;
        showToast(buzzMsg, "info", { title: buzzTitle });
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
      const needUnified =
        forceFull ||
        !this.unifiedStatus ||
        !this.uidBound ||
        this.screen !== "app" ||
        this.pollTickCount % 4 === 0;
      if (needUnified && (this.uidHex || !this.unifiedStatus)) {
        const uf = await this.client.pollPage(RADIO_PAGE_DIR_SESSIONS, 0x80, this.uidHex);
        if (this.consumeSpecialFrame(uf)) {
          this.connectedOk = true;
          return;
        }
        if (uf.kind === "unified_status") {
          const prevMode = this.opMode;
          const prevBound = this.uidBound;
          this.unifiedStatus = uf;
          this.opMode = uf.opMode;
          this.uidBound = Boolean(this.uidHex) && uf.uidBound;
          this.audio.setKeepAwake(this.screen === "app" && this.uidBound);
          if (!this.pracViewBandInitialized && uf.myBand >= 1 && uf.myBand <= 6) {
            this.pracViewBand = uf.myBand;
          }
          if (prevMode !== this.opMode || prevBound !== this.uidBound) {
            forceFull = true;
          }
          // If server unpaired this UID while in the main app, return to Step 2 profile screen (`pp_color.lua:3603`)
          if (this.screen === "app" && !this.uidBound) {
            this.writeStoredLastTarget("");
            this.goBackToScreen("profile_confirm", false);
          }
        }
      }

      this.connectedOk = true;

      if (!this.uidHex || this.screen === "uid_entry") {
        this.render();
        return;
      }

      if (this.screen === "pick_pilot" || this.isShowingUnifiedProfileChooser()) {
        await this.pollClaimRoster();
        this.render();
        return;
      }

      if (this.screen === "create_pilot" || this.screen === "profile_confirm") {
        this.render();
        return;
      }

      if (this.screen === "resume" || this.screen === "event_confirm") {
        const liveDirRow = this.unifiedStatus?.isDirector
          ? this.unifiedStatus.events?.find((e) => e.active && !e.paused && !e.completed)
          : undefined;
        const hasLiveEvent = Boolean(this.unifiedStatus?.hasActiveEvent || liveDirRow);
        if (this.uidBound && hasLiveEvent) {
          const liveIsRace = liveDirRow ? !liveDirRow.isPractice : this.opMode === "race";
          if (!liveIsRace) {
            this.raceEventInfo = null;
            const ef = await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_MAIN, 3, this.uidHex);
            if (!this.consumeSpecialFrame(ef) && ef.kind === "prac_event_info") {
              this.pracEventInfo = ef;
            }
          } else {
            this.pracEventInfo = null;
            const ef = await this.client.pollPage(RADIO_PAGE_RACE_PILOT_MAIN, 1, this.uidHex);
            if (!this.consumeSpecialFrame(ef) && ef.kind === "race_event_info") {
              this.raceEventInfo = ef;
            }
          }
        } else if (this.unifiedStatus && !hasLiveEvent) {
          this.pracEventInfo = null;
          this.raceEventInfo = null;
        }
        this.render();
        return;
      }

      // Keep main telemetry warm even on secondary tabs so pocket audio callouts never miss a crossing
      if (this.opMode === "practice") {
        const activeTab = this.pracTab;
        if (activeTab === "practice" || forceFull || this.pollTickCount % 3 === 0) {
          const mf = await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_MAIN, 4, this.uidHex);
          if (!this.consumeSpecialFrame(mf) && mf.kind === "prac_my_laps") {
            this.pracMyLaps = mf;
            if (!this.pracViewBandInitialized && mf.myBand >= 1 && mf.myBand <= 6) {
              this.pracViewBand = mf.myBand;
              this.pracViewBandInitialized = true;
            }
            this.audio.onPracticeFrame(mf);
          }
        }
        if (forceFull || !this.pracEventInfo || this.pollTickCount % 6 === 0) {
          const ef = await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_MAIN, 3, this.uidHex);
          if (!this.consumeSpecialFrame(ef) && ef.kind === "prac_event_info") {
            this.pracEventInfo = ef;
          }
        }
        if (activeTab === "practice") {
          await this.pollPracticeRecentLapsIfNeeded(forceFull);
        } else if (activeTab === "channels") {
          await this.pollPracticeChannelBand(this.pracViewBand);
        } else if (activeTab === "laps") {
          await this.pollPracticeHistory();
        } else if (activeTab === "profile") {
          const pf = await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_MAIN, 2, this.uidHex);
          if (!this.consumeSpecialFrame(pf) && pf.kind === "pilot_profile") {
            this.profileFrame = pf;
          }
        }
      } else {
        const activeTab =
          this.raceTab === "queue" && !this.isOpenQualRace() ? "schedule" : this.raceTab;
        if (activeTab === "race" || forceFull || this.pollTickCount % 3 === 0) {
          const rf = await this.client.pollPage(RADIO_PAGE_RACE_PILOT_MAIN, 0, this.uidHex);
          if (!this.consumeSpecialFrame(rf) && rf.kind === "race_main") {
            this.raceMain = rf;
            this.audio.onRaceMainFrame(rf);
          }
        }
        if (forceFull || !this.raceEventInfo || this.pollTickCount % 6 === 0) {
          const ef = await this.client.pollPage(RADIO_PAGE_RACE_PILOT_MAIN, 1, this.uidHex);
          if (!this.consumeSpecialFrame(ef) && ef.kind === "race_event_info") {
            this.raceEventInfo = ef;
          }
        }
        if (activeTab === "race") {
          if (this.raceMain?.hasNextHeat || this.raceMain?.heatLive) {
            const hf = await this.client.pollPage(RADIO_PAGE_RACE_PILOT_MAIN, 0x80, this.uidHex);
            if (!this.consumeSpecialFrame(hf) && hf.kind === "race_heat_detail") {
              this.raceHeatSeats = hf.seats;
            }
          } else {
            this.raceHeatSeats = [];
          }
        } else if (activeTab === "queue") {
          await this.pollRaceBoard(false);
        } else if (activeTab === "schedule") {
          await this.pollRaceBoard(true);
        } else if (activeTab === "standings") {
          await this.pollRaceStandings();
        } else if (activeTab === "profile") {
          const pf = await this.client.pollPage(RADIO_PAGE_RACE_PILOT_MAIN, 2, this.uidHex);
          if (!this.consumeSpecialFrame(pf) && pf.kind === "pilot_profile") {
            this.profileFrame = pf;
          }
        }
      }
    } catch {
      this.connectedOk = false;
    } finally {
      this.pollInFlight = false;
      this.render();
    }
  }

  private async pollClaimRoster(): Promise<void> {
    const rows: ClaimPilotRow[] = [];
    const seenSlots = new Set<number>();
    const first = await this.client.pollPage(RADIO_PAGE_PILOT_CLAIM_UID, 0x80, this.uidHex);
    if (this.consumeSpecialFrame(first) || first.kind !== "claim_uid") return;
    this.claimTotal = first.total;
    for (const r of first.rows) {
      if (!seenSlots.has(r.slotIndex)) {
        seenSlots.add(r.slotIndex);
        rows.push(r);
      }
    }
    const limit = Math.min(first.total, 64);
    for (let nextOff = 2; nextOff < limit; nextOff += 2) {
      const f = await this.client.pollPage(
        RADIO_PAGE_PILOT_CLAIM_UID,
        0x80 | (nextOff & 0x3f),
        this.uidHex
      );
      if (this.consumeSpecialFrame(f) || f.kind !== "claim_uid" || f.rows.length === 0) break;
      if (f.start !== nextOff && seenSlots.has(f.rows[0].slotIndex)) break;
      for (const r of f.rows) {
        if (!seenSlots.has(r.slotIndex)) {
          seenSlots.add(r.slotIndex);
          rows.push(r);
        }
      }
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
    let bandCells = this.pracChannels?.viewBand === b ? this.pracChannels.cells : null;
    if (!this.consumeSpecialFrame(cf) && cf.kind === "prac_channels") {
      bandCells = cf.cells;
      if (cf.viewBand === this.pracViewBand) {
        this.pracChannels = cf;
      }
    }
    const prevNames = this.pracChOwnerNames[b] || [];
    const names: string[] = Array.from({ length: 8 }, (_, idx) => prevNames[idx] || "");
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
    if (bandCells) {
      for (let i = 0; i < 8; i++) {
        const c = bandCells[i];
        if (!c || c.ch <= 0 || c.state === "open") {
          names[i] = "";
          continue;
        }
        const cb = c.band >= 1 && c.band <= 6 ? c.band : b;
        if (names[i]) {
          this.pracOwnerByBandCh[`${cb}:${c.ch}`] = names[i];
        }
      }
    }
    this.pracChOwnerNames[b] = names;
  }

  private async seekServerHistBase(base: number): Promise<DecodedRadioFrame | null> {
    const b = Math.max(0, Math.min(2047, Math.floor(base)));
    if (this.pracHistServerBase === b) return null;
    const res = await this.client.sendCommand(
      RADIO_PAGE_PRAC_PILOT_HIST,
      0x80,
      this.uidHex,
      RADIO_CMD_PILOT_HIST_SEEK,
      b & 0xff,
      (b >> 8) & 0x07
    );
    this.pracHistServerBase = b;
    if (this.consumeSpecialFrame(res)) return null;
    return res;
  }

  private async fetchPracticeHistChunkAt(
    chunkBase: number,
    seekFrame: DecodedRadioFrame | null
  ): Promise<number> {
    const hf =
      seekFrame && seekFrame.kind === "prac_hist_paged"
        ? seekFrame
        : await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_HIST, 0x80, this.uidHex);
    if (this.consumeSpecialFrame(hf) || hf.kind !== "prac_hist_paged") {
      return 0;
    }
    this.pracHistTotal = hf.totalLaps;
    for (let i = 0; i < hf.laps.length; i++) {
      if (chunkBase + i < hf.totalLaps) {
        this.pracHistRows[chunkBase + i] = hf.laps[i];
      }
    }
    if (this.pracHistRows.length > hf.totalLaps) {
      this.pracHistRows.length = hf.totalLaps;
    }
    for (const relOff of [0, 5]) {
      if (relOff > 0 && relOff >= hf.laps.length) break;
      const spf = await this.client.pollPage(
        RADIO_PAGE_PRAC_PILOT_HIST,
        1 + relOff,
        this.uidHex
      );
      if (!this.consumeSpecialFrame(spf) && spf.kind === "prac_hist_splits") {
        this.pracHistSectorCount = spf.sectorCount;
        if (spf.pbCs > 0) this.pracHistPbCs = spf.pbCs;
        this.pracHistPbLapIdx = spf.pbLapIdx;
        for (let i = 0; i < spf.rows.length; i++) {
          this.pracHistSplits[chunkBase + spf.relStart + i] = spf.rows[i];
        }
      }
    }
    if (hf.laps.length > 0) {
      const tf = await this.client.pollPage(
        RADIO_PAGE_PRAC_PILOT_HIST,
        RADIO_HIST_TIMES_OFFSET,
        this.uidHex
      );
      if (!this.consumeSpecialFrame(tf) && tf.kind === "prac_hist_times") {
        for (let i = 0; i < tf.completedEpochSec.length; i++) {
          this.pracHistTimes[chunkBase + tf.relStart + i] = tf.completedEpochSec[i];
        }
      }
    }
    return hf.laps.length;
  }

  private async pollPracticeRecentLapsIfNeeded(force: boolean): Promise<void> {
    const pm = this.pracMyLaps;
    const nextKey = `${this.uidHex}:${pm?.lapsCompleted ?? -1}:${pm?.validLapCount ?? -1}:${pm?.bestLapCs ?? -1}`;
    if (!force && nextKey === this.pracRecentSyncedKey) {
      return;
    }
    const seek0 = await this.seekServerHistBase(0);
    const hf =
      seek0 && seek0.kind === "prac_hist_paged"
        ? seek0
        : await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_HIST, 0x80, this.uidHex);
    if (!this.consumeSpecialFrame(hf) && hf.kind === "prac_hist_paged") {
      this.pracRecentTotal = hf.totalLaps;
      this.pracRecentRows = hf.laps;
      if (this.pracHistRows.length === 0 && hf.totalLaps <= hf.laps.length) {
        this.pracHistTotal = hf.totalLaps;
        this.pracHistRows = hf.laps.map((l) => ({ ...l }));
      }
    }
    if (this.pracRecentRows.length > 0) {
      const splits: Record<number, PracHistRowSplits> = {};
      for (const relOff of [0, 5]) {
        if (relOff > 0 && relOff >= this.pracRecentRows.length) break;
        const spf = await this.client.pollPage(
          RADIO_PAGE_PRAC_PILOT_HIST,
          1 + relOff,
          this.uidHex
        );
        if (!this.consumeSpecialFrame(spf) && spf.kind === "prac_hist_splits") {
          this.pracRecentSectorCount = spf.sectorCount;
          for (let i = 0; i < spf.rows.length; i++) {
            splits[spf.relStart + i] = spf.rows[i];
          }
          if (this.pracHistSyncedKey === "") {
            this.pracHistSectorCount = spf.sectorCount;
            if (spf.pbCs > 0) this.pracHistPbCs = spf.pbCs;
            this.pracHistPbLapIdx = spf.pbLapIdx;
            for (let i = 0; i < spf.rows.length; i++) {
              this.pracHistSplits[spf.relStart + i] = spf.rows[i];
            }
          }
        }
      }
      this.pracRecentSplits = splits;
      const tf = await this.client.pollPage(
        RADIO_PAGE_PRAC_PILOT_HIST,
        RADIO_HIST_TIMES_OFFSET,
        this.uidHex
      );
      if (!this.consumeSpecialFrame(tf) && tf.kind === "prac_hist_times") {
        const times: Record<number, number> = {};
        for (let i = 0; i < tf.completedEpochSec.length; i++) {
          times[tf.relStart + i] = tf.completedEpochSec[i];
        }
        this.pracRecentTimes = times;
        if (this.pracHistSyncedKey === "") {
          for (let i = 0; i < tf.completedEpochSec.length; i++) {
            this.pracHistTimes[tf.relStart + i] = tf.completedEpochSec[i];
          }
        }
      }
    } else {
      this.pracRecentSplits = {};
      this.pracRecentTimes = {};
    }
    this.pracRecentSyncedKey = nextKey;
  }

  private async pollPracticeHistory(maxExtraChunks = 8): Promise<void> {
    const pm = this.pracMyLaps;
    const seek0 = await this.seekServerHistBase(0);
    const hf =
      seek0 && seek0.kind === "prac_hist_paged"
        ? seek0
        : await this.client.pollPage(RADIO_PAGE_PRAC_PILOT_HIST, 0x80, this.uidHex);
    if (this.consumeSpecialFrame(hf) || hf.kind !== "prac_hist_paged") {
      return;
    }

    const topSignature = hf.laps
      .map((l) => `${l.lapIdLo16}:${l.invalidated ? 1 : 0}:${l.isPb ? 1 : 0}:${l.lapCs}`)
      .join(",");
    const nextKey = `${this.uidHex}:${hf.totalLaps}:${pm?.validLapCount ?? -1}:${pm?.bestLapCs ?? -1}:${topSignature}`;

    if (nextKey !== this.pracHistSyncedKey) {
      const prevTotal = this.pracHistTotal;
      const delta = hf.totalLaps - prevTotal;
      if (delta > 0 && delta <= 5 && prevTotal > 0 && this.pracHistRows.length === prevTotal) {
        // Shift existing cached rows, sector splits, and wall-clock timestamps down by +delta just like `ui_laps.lua:238-246`
        const shiftedRows: PracHistLapRow[] = new Array(hf.totalLaps);
        for (let i = 0; i < this.pracHistRows.length; i++) {
          shiftedRows[i + delta] = this.pracHistRows[i];
        }
        const shiftedSplits: Record<number, PracHistRowSplits> = {};
        for (const [k, v] of Object.entries(this.pracHistSplits)) {
          shiftedSplits[Number(k) + delta] = v;
        }
        const shiftedTimes: Record<number, number> = {};
        for (const [k, v] of Object.entries(this.pracHistTimes)) {
          shiftedTimes[Number(k) + delta] = v;
        }
        this.pracHistRows = shiftedRows;
        this.pracHistSplits = shiftedSplits;
        this.pracHistTimes = shiftedTimes;
      } else {
        this.pracHistRows = [];
        this.pracHistSplits = {};
        this.pracHistTimes = {};
      }
      this.pracHistTotal = hf.totalLaps;
      if (hf.totalLaps === 0) {
        this.pracHistScrolledDown = false;
        this.pracHistSyncedKey = nextKey;
        return;
      }
      await this.fetchPracticeHistChunkAt(0, hf);
      this.pracHistSyncedKey = nextKey;
    }

    let extraChunks = 0;
    while (this.pracHistRows.length < this.pracHistTotal && extraChunks < maxExtraChunks) {
      const nextChunkBase = this.pracHistRows.length;
      const sf = await this.seekServerHistBase(nextChunkBase);
      const got = await this.fetchPracticeHistChunkAt(nextChunkBase, sf);
      if (got <= 0) break;
      extraChunks++;
    }
    if (this.pracHistServerBase !== 0) {
      await this.seekServerHistBase(0);
    }
  }

  private async ensurePracticeHistoryHydratedThrough(targetAbsIdx: number): Promise<void> {
    if (targetAbsIdx < this.pracHistRows.length || this.pracHistHydratingMore) return;
    this.pracHistHydratingMore = true;
    try {
      let guard = 0;
      while (this.pracHistRows.length <= targetAbsIdx && this.pracHistRows.length < this.pracHistTotal && guard < 64) {
        const nextChunkBase = this.pracHistRows.length;
        const sf = await this.seekServerHistBase(nextChunkBase);
        const got = await this.fetchPracticeHistChunkAt(nextChunkBase, sf);
        if (got <= 0) break;
        guard++;
      }
      if (this.pracHistServerBase !== 0) {
        await this.seekServerHistBase(0);
      }
    } finally {
      this.pracHistHydratingMore = false;
    }
  }

  private async pollRaceBoard(isSchedule: boolean): Promise<void> {
    const state = isSchedule ? this.raceSchedule : this.raceQueue;
    const pairBase = isSchedule ? 0x00 : 0x80;
    const first = await this.client.pollPage(
      RADIO_PAGE_RACE_PILOT_BOARD,
      pairBase,
      this.uidHex
    );
    if (this.consumeSpecialFrame(first) || first.kind !== "race_queue") return;
    state.seen = true;
    state.isOpenQual = first.isOpenQual;
    state.canSelfJoin = first.canSelfJoin;
    state.autoRequeue = first.autoRequeue;
    state.isAway = first.isAway;
    state.holdsUpcomingSeat = first.holdsUpcomingSeat;
    state.totalRows = first.totalRows;
    state.currentRelRow = first.currentRelRow;
    state.myNextRelRow = first.myNextRelRow;

    const combined: RaceQueueHeatRow[] = [];
    const seenRel = new Set<number>();
    for (const r of first.rows) {
      if (!seenRel.has(r.relRow)) {
        seenRel.add(r.relRow);
        combined.push(r);
      }
    }
    const totalPairs = Math.min(32, Math.ceil(first.totalRows / 2));
    for (let p = 1; p < totalPairs; p++) {
      const f = await this.client.pollPage(
        RADIO_PAGE_RACE_PILOT_BOARD,
        pairBase | (p & 0x1f),
        this.uidHex
      );
      if (this.consumeSpecialFrame(f) || f.kind !== "race_queue" || f.rows.length === 0) break;
      let added = 0;
      for (const r of f.rows) {
        if (!seenRel.has(r.relRow)) {
          seenRel.add(r.relRow);
          combined.push(r);
          added++;
        }
      }
      if (added === 0) break;
    }
    state.rows = combined;

    // Hydrate full 11-char pilot callsigns & feeder labels just like Lua `nextQueueTarget` step 2!
    const detailPage = isSchedule ? RADIO_PAGE_RACE_PILOT_STATS : RADIO_PAGE_RACE_PILOT_MAIN;
    const maxRel = isSchedule ? 30 : 31;
    let hydratedThisTick = 0;
    for (const row of combined) {
      if (row.relRow > maxRel || state.detailByRel[row.relRow]) continue;
      const detOff = isSchedule ? 1 + row.relRow : 0x80 + row.relRow;
      const df = await this.client.pollPage(detailPage, detOff, this.uidHex);
      if (!this.consumeSpecialFrame(df) && df.kind === "race_heat_detail") {
        state.detailByRel[row.relRow] = df.seats;
      }
      hydratedThisTick++;
      if (hydratedThisTick >= 6) break;
    }
  }

  private async pollRaceStandings(): Promise<void> {
    const rows: RaceStandingsRow[] = [];
    const seenRanks = new Set<number>();
    const first = await this.client.pollPage(
      RADIO_PAGE_RACE_PILOT_STATS,
      0x80,
      this.uidHex
    );
    if (this.consumeSpecialFrame(first) || first.kind !== "race_standings") return;
    this.standingsTotal = first.totalStandings;
    this.standingsCutline = first.cutline;
    this.standingsQualCutline = first.isQualCutline;
    this.standingsMyRank = first.myRank;
    for (const r of first.rows) {
      if (!seenRanks.has(r.rank)) {
        seenRanks.add(r.rank);
        rows.push(r);
      }
    }

    const maxTotal = Math.min(35, first.totalStandings);
    for (let off = 4; off < maxTotal; off += 4) {
      const reqOff = Math.min(31, off);
      const next = await this.client.pollPage(
        RADIO_PAGE_RACE_PILOT_STATS,
        0x80 | reqOff,
        this.uidHex
      );
      if (this.consumeSpecialFrame(next) || next.kind !== "race_standings") break;
      let added = 0;
      for (const r of next.rows) {
        if (!seenRanks.has(r.rank)) {
          seenRanks.add(r.rank);
          rows.push(r);
          added++;
        }
      }
      if (added === 0) break;
    }

    const nameMap = new Map<number, string>();
    for (let nameOff = 0; nameOff < maxTotal; nameOff += 4) {
      const reqNameOff = Math.min(31, nameOff);
      const nf = await this.client.pollPage(
        RADIO_PAGE_STANDINGS_NAMES,
        reqNameOff & 0x7f,
        this.uidHex
      );
      if (!this.consumeSpecialFrame(nf) && nf.kind === "standings_names") {
        for (const entry of nf.names) {
          if (entry.callsign) nameMap.set(entry.rank, entry.callsign);
        }
      }
      if (reqNameOff === 31) break;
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

  private toggleOwnLapScratch(lo16: number): void {
    let changed = false;
    const targetState = (() => {
      const first =
        this.pracRecentRows.find((r) => r.lapIdLo16 === lo16) ??
        this.pracHistRows.find((r) => r.lapIdLo16 === lo16);
      return first ? !first.invalidated : null;
    })();
    if (targetState !== null) {
      for (const list of [this.pracHistRows, this.pracRecentRows]) {
        for (const row of list) {
          if (row && row.lapIdLo16 === lo16 && row.invalidated !== targetState) {
            row.invalidated = targetState;
            changed = true;
          }
        }
      }
    }
    this.pracHistSyncedKey = "";
    this.pracRecentSyncedKey = "";
    if (changed) {
      this.render();
    }
    void this.runCommand(
      RADIO_PAGE_PRAC_PILOT_HIST,
      0x80,
      RADIO_CMD_PILOT_PRAC_SCRATCH_OWN_LAP,
      lo16 & 0xff,
      (lo16 >> 8) & 0xff
    );
  }

  private submitUidPhrase(): void {
    const resolvedUid = resolveValidPilotUid(this.phraseInput);
    if (!resolvedUid) {
      showToast(
        tx("Enter at least 6 characters for an ELRS binding phrase or UID."),
        "warn",
        { title: tx("Check binding phrase") }
      );
      return;
    }
    this.audio.warmAudio();
    this.claimSearchQuery = "";
    this.unifiedStatus = null;
    this.uidBound = false;
    this.writeStoredPhrase(this.phraseInput);
    this.writeStoredUid(resolvedUid);
    this.writeStoredLastTarget("");
    this.pushRoute("profile_confirm", "", true);
  }

  private isShowingUnifiedProfileChooser(): boolean {
    if (this.screen === "pick_pilot") return true;
    if (this.screen !== "profile_confirm" || !this.unifiedStatus) return false;
    if (this.isSelfClaimLocked()) return false;
    const serverCallsign =
      this.unifiedStatus.myCallsign ||
      this.pracMyLaps?.fullCallsign ||
      this.raceMain?.myCallsign ||
      "";
    return !this.stagedClaimPilot && !(this.uidBound && Boolean(serverCallsign));
  }

  private getFilteredClaimRows(): ClaimPilotRow[] {
    const q = this.claimSearchQuery.trim().toLowerCase();
    if (!q) return this.claimRows;
    return this.claimRows.filter((r) =>
      (r.callsign || `Pilot ${r.slotIndex}`).toLowerCase().includes(q)
    );
  }

  private findExactClaimPilot(rawName: string): ClaimPilotRow | null {
    const q = rawName.trim().toLowerCase();
    if (!q) return null;
    return (
      this.claimRows.find(
        (r) => (r.callsign || `Pilot ${r.slotIndex}`).trim().toLowerCase() === q
      ) ?? null
    );
  }

  private stageExistingClaimPilot(slot: number, callsign: string): void {
    if (slot <= 0) return;
    this.stagedClaimPilot = { slotIndex: slot, callsign };
    if (this.screen === "profile_confirm") {
      const cur = this.navStack[this.navStack.length - 1];
      if (cur && cur.screen === "profile_confirm") {
        cur.screen = "pick_pilot";
        this.runOrQueueHistoryOp(() => {
          window.history.replaceState(this.makeBrowserState(cur), "");
        });
      }
      this.pushRoute("profile_confirm", "", false);
      return;
    }
    this.goBackToScreen("profile_confirm", false);
  }

  private submitCreatePilot(overrideName?: string): void {
    const name = (
      overrideName !== undefined
        ? overrideName
        : this.claimSearchQuery.trim() || this.createCallsign
    ).trim();
    if (!name) {
      showToast(tx("Enter a pilot callsign first."), "warn");
      return;
    }
    const exactExisting = this.findExactClaimPilot(name);
    if (exactExisting) {
      // Safety rule: picking/matching an existing directory profile always confirms on "Sign in as <Callsign>" first!
      const cs = (exactExisting.callsign || "").trim() || `Pilot ${exactExisting.slotIndex}`;
      this.stageExistingClaimPilot(exactExisting.slotIndex, cs);
      return;
    }
    void (async () => {
      const ok = await this.runCommand(
        RADIO_PAGE_PILOT_CLAIM_UID,
        0x80,
        RADIO_CMD_PILOT_CREATE_AND_CLAIM,
        0,
        0x10,
        name
      );
      if (ok) {
        this.createCallsign = "";
        this.claimSearchQuery = "";
        this.stagedClaimPilot = null;
        this.uidBound = true;
        if (this.unifiedStatus) {
          this.unifiedStatus = {
            ...this.unifiedStatus,
            uidBound: true,
            myCallsign: name,
          };
        }
        // User just typed their own new callsign — jump straight to Step 3 ("Join practice / race")!
        this.pushRoute("event_confirm", "", true);
      }
    })();
  }

  private switchToTab(tabId: string, viaAction = false): void {
    if (this.screen !== "app") return;
    this.closeMoreDrawer(true);
    const curEntry = this.navStack[this.navStack.length - 1];
    const prevEntry =
      this.navStack.length >= 2 ? this.navStack[this.navStack.length - 2] : undefined;

    if (this.opMode === "practice") {
      const allowed: PracNavTab[] = [
        "practice",
        "channels",
        "laps",
        "profile",
        "settings",
        "about",
      ];
      const next = (allowed.includes(tabId as PracNavTab) ? tabId : "practice") as PracNavTab;
      if (this.pracTab !== next) {
        if (next === "channels") {
          const curBand = this.pracMyLaps?.myBand || this.unifiedStatus?.myBand || 1;
          if (!this.pracViewBandInitialized && curBand >= 1 && curBand <= 6) {
            this.pracViewBand = curBand;
            this.pracViewBandInitialized = true;
          }
        }
        if (!viaAction && curEntry?.showBack && prevEntry?.screen === "app" && prevEntry.tab === next) {
          this.navigateBack();
          return;
        }
        this.pushRoute("app", next, true, viaAction);
      }
      return;
    }
    const allowedRace: RaceNavTab[] = [
      "race",
      "queue",
      "schedule",
      "standings",
      "profile",
      "settings",
      "about",
    ];
    const next = (allowedRace.includes(tabId as RaceNavTab) ? tabId : "race") as RaceNavTab;
    if (this.raceTab !== next) {
      if (next === "queue") this.raceQueue.detailByRel = {};
      if (next === "schedule") this.raceSchedule.detailByRel = {};
      if (!viaAction && curEntry?.showBack && prevEntry?.screen === "app" && prevEntry.tab === next) {
        this.navigateBack();
        return;
      }
      this.pushRoute("app", next, true, viaAction);
    }
  }

  private bindRootEvents(): void {
    const { signal } = this.rootAbort;
    this.root.addEventListener(
      "click",
      (e) => {
      if (this.ribbonDrag.moved) {
        this.ribbonDrag.moved = false;
        return;
      }
      if (handleLocalePillClick(e.target)) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (target.closest("[data-fly-nav-back]")) {
        this.navigateBack();
        return;
      }

      if (target.closest("[data-fly-toggle-more]")) {
        if (this.moreDrawerOpen && !this.moreDrawerClosing) {
          this.closeMoreDrawer();
        } else {
          this.openMoreDrawer();
        }
        return;
      }

      if (target.closest("[data-fly-more-close]")) {
        this.closeMoreDrawer();
        return;
      }

      const moreRouteBtn = target.closest<HTMLElement>("[data-fly-more-route]");
      if (moreRouteBtn && moreRouteBtn.dataset.flyMoreRoute) {
        const dest = moreRouteBtn.dataset.flyMoreRoute;
        this.closeMoreDrawer(true);
        this.switchToTab(dest);
        return;
      }

      if (target.closest("[data-fly-donate-paypal]")) {
        window.open(FLY_PAYPAL_DONATE_URL, "_blank", "noreferrer");
        return;
      }

      const navTabBtn = target.closest<HTMLButtonElement>("[data-fly-nav-tab]");
      if (navTabBtn && navTabBtn.dataset.flyNavTab) {
        if (navTabBtn.dataset.flyNavTab === "about" && this.activeTabId() === "about") {
          if (this.moreDrawerOpen && !this.moreDrawerClosing) {
            this.closeMoreDrawer();
          } else {
            this.openMoreDrawer();
          }
          return;
        }
        this.switchToTab(navTabBtn.dataset.flyNavTab);
        return;
      }

      const themeBtn = target.closest<HTMLButtonElement>("[data-fly-set-theme]");
      if (themeBtn) {
        const next = (themeBtn.dataset.flySetTheme === "light" ? "light" : "dark") as AppTheme;
        setAppTheme(next);
        return;
      }

      if (target.closest("[data-fly-sim-arm]")) {
        this.setSimArmedState(!this.simArmed);
        return;
      }

      if (target.closest("[data-fly-toggle-audio]")) {
        this.audio.toggleFromGesture();
        this.renderTopBar();
        return;
      }

      if (target.closest("[data-fly-open-channels]") || target.closest("[data-testid='fly-ch-pill-btn']")) {
        this.switchToTab("channels", true);
        return;
      }

      if (target.closest("[data-fly-open-laps]")) {
        this.switchToTab("laps", true);
        return;
      }

      if (target.closest("[data-fly-open-settings]")) {
        this.switchToTab("settings", true);
        return;
      }

      if (target.closest("[data-fly-open-profile]")) {
        this.switchToTab("profile", true);
        return;
      }

      if (target.closest("[data-fly-retry-connect]")) {
        this.client.destroy();
        window.location.reload();
        return;
      }

      if (target.closest("[data-fly-phrase-eye]")) {
        const hadFocus =
          typeof document !== "undefined" && document.activeElement?.id === "fly-phrase-input";
        this.phraseRevealed = !this.phraseRevealed;
        const inp = this.root.querySelector<HTMLInputElement>("#fly-phrase-input");
        if (inp) {
          inp.classList.toggle("is-masked-key", !this.phraseRevealed);
        }
        this.render();
        if (hadFocus || this.simKeyboard?.isOpen()) {
          const nextInp = this.root.querySelector<HTMLInputElement>("#fly-phrase-input");
          if (nextInp) {
            nextInp.focus();
            const end = nextInp.value.length;
            try {
              nextInp.setSelectionRange(end, end);
            } catch {
              // ignore
            }
          }
        }
        return;
      }

      if (target.closest("[data-fly-phrase-clear]")) {
        this.phraseInput = "";
        this.render();
        this.root.querySelector<HTMLInputElement>("#fly-phrase-input")?.focus();
        return;
      }

      if (target.closest("[data-testid='fly-signin-submit']")) {
        this.submitUidPhrase();
        return;
      }

      if (target.closest("[data-fly-retry-signin]")) {
        void (async () => {
          await this.pollNow(true);
          if (!this.uidBound) {
            showToast(tx("Your pilot profile is not in SlapRF yet."), "info");
          }
        })();
        return;
      }

      if (target.closest("[data-fly-switch-uid]") || target.closest("[data-fly-resume-uid]")) {
        this.goBackToScreen("uid_entry", false);
        return;
      }

      if (
        target.closest("[data-fly-resume-wizard]") ||
        target.closest("[data-fly-resume-profile]")
      ) {
        this.writeStoredLastTarget("");
        this.goBackToScreen("profile_confirm", true);
        return;
      }

      if (target.closest("[data-fly-resume-event]")) {
        this.pushRoute("event_confirm", "", true);
        return;
      }

      if (target.closest("[data-fly-resume-go]")) {
        this.audio.warmAudio();
        const isRace = this.opMode === "race";
        this.pracTab = "practice";
        this.raceTab = "race";
        this.writeStoredLastTarget(isRace ? "rp" : "pp");
        void (async () => {
          await this.runCommand(
            RADIO_PAGE_DIR_SESSIONS,
            0x80,
            RADIO_CMD_PILOT_JOIN_EVENT,
            isRace ? 1 : 0,
            0
          );
          this.pushRoute("app", isRace ? "race" : "practice", true);
        })();
        return;
      }

      if (target.closest("[data-fly-confirm-profile]")) {
        const staged = this.stagedClaimPilot;
        const curSlot = this.uidBound ? this.unifiedStatus?.mySlot || 0 : 0;
        if (staged && staged.slotIndex > 0 && staged.slotIndex !== curSlot) {
          const roleArg = (this.opMode === "race" ? 3 : 2) | 0x10;
          void (async () => {
            const ok = await this.runCommand(
              RADIO_PAGE_PILOT_CLAIM_UID,
              0x80,
              RADIO_CMD_PILOT_CLAIM_SLOT,
              staged.slotIndex,
              roleArg,
              this.phraseInput.trim()
            );
            if (ok) {
              this.stagedClaimPilot = null;
              this.pushRoute("event_confirm", "", true);
            }
          })();
          return;
        }
        this.stagedClaimPilot = null;
        this.pushRoute("event_confirm", "", true);
        return;
      }

      if (target.closest("[data-fly-not-me]")) {
        this.stagedClaimPilot = null;
        if (this.isSelfClaimLocked()) {
          this.writeStoredUid("");
          this.writeStoredPhrase("");
          this.writeStoredLastTarget("");
          this.uidBound = false;
          this.unifiedStatus = null;
          this.profileFrame = null;
          this.goBackToScreen("uid_entry", true);
          return;
        }
        this.claimSearchQuery = "";
        if (this.navStack.some((it) => it.screen === "pick_pilot")) {
          this.goBackToScreen("pick_pilot", true);
        } else {
          this.pushRoute("pick_pilot", "", true);
        }
        return;
      }

      if (target.closest("[data-fly-open-pick-pilot]")) {
        this.claimSearchQuery = "";
        this.pushRoute("pick_pilot", "", true);
        return;
      }

      if (
        target.closest("[data-fly-open-create-pilot]") ||
        target.closest("[data-fly-toggle-create]")
      ) {
        if (!this.createCallsign && this.claimSearchQuery.trim()) {
          this.createCallsign = this.claimSearchQuery.trim();
        }
        this.pushRoute("create_pilot", "", false);
        return;
      }

      if (
        target.closest("[data-testid='fly-create-submit']") ||
        target.closest("[data-fly-inline-create]")
      ) {
        this.submitCreatePilot();
        return;
      }

      if (target.closest("[data-fly-refresh-event]")) {
        void this.pollNow(true);
        return;
      }

      if (target.closest("[data-fly-join-event]")) {
        this.audio.warmAudio();
        const isRace = this.opMode === "race";
        const arg0 = isRace ? 1 : 0;
        this.pracTab = "practice";
        this.raceTab = "race";
        this.writeStoredLastTarget(isRace ? "rp" : "pp");
        void (async () => {
          await this.runCommand(
            RADIO_PAGE_DIR_SESSIONS,
            0x80,
            RADIO_CMD_PILOT_JOIN_EVENT,
            arg0,
            0
          );
          this.pushRoute("app", isRace ? "race" : "practice", true);
        })();
        return;
      }

      if (target.closest("[data-fly-checkout-event]")) {
        const authOn = this.isAuthEnabled();
        const performCheckout = async () => {
          const roleArg = this.opMode === "race" ? 3 : 2;
          this.writeStoredLastTarget("");
          this.stagedClaimPilot = null;
          await this.runCommand(
            RADIO_PAGE_DIR_SESSIONS,
            0x80,
            RADIO_CMD_PILOT_SIGN_OUT,
            roleArg,
            0x02
          );
          if (authOn) {
            this.writeStoredUid("");
            this.writeStoredPhrase("");
            this.uidBound = false;
            this.unifiedStatus = null;
            this.profileFrame = null;
            this.goBackToScreen("uid_entry", true);
            return;
          }
          // Matches EdgeTX Lua `pp_color.lua` / `ldr_color.lua` (`BACK_TO_PROFILE`):
          // returns directly to Step 2 (`Sign in as OneEye | Not me`) with bottom ribbon hidden!
          this.goBackToScreen("profile_confirm", true);
        };
        if (this.opMode === "race" && this.profileFrame?.checkoutMarksDnc) {
          openConfirmModal({
            title: tx("Forfeit & sign out?"),
            messageHtml: `<p>${esc(
              tx(
                "You have heats in this ongoing race. Signing out forfeits remaining heats and marks you Did Not Complete (DNC)."
              )
            )}</p>`,
            confirmLabel: tx("Forfeit (DNC)"),
            cancelLabel: tx("Cancel"),
            onConfirm: performCheckout,
          });
        } else {
          void performCheckout();
        }
        return;
      }

      const stageBtn = target.closest<HTMLElement>("[data-fly-stage-slot]");
      if (stageBtn) {
        const slot = Number(stageBtn.dataset.flyStageSlot) || 0;
        const callsign = (stageBtn.dataset.flyStageCallsign || "").trim() || `Pilot ${slot}`;
        if (slot > 0) {
          this.stageExistingClaimPilot(slot, callsign);
        }
        return;
      }

      if (target.closest("[data-fly-claim-clear-search]")) {
        this.claimSearchQuery = "";
        const searchInp = this.root.querySelector<HTMLInputElement>("#fly-claim-search");
        if (searchInp) {
          searchInp.value = "";
        }
        const clearBtn = this.root.querySelector<HTMLButtonElement>(
          "[data-fly-claim-clear-search]"
        );
        if (clearBtn) clearBtn.hidden = true;
        this.syncClaimRosterSlotsInPlace();
        searchInp?.focus();
        if (this.claimTotal > this.claimRows.length) {
          void this.runCommand(
            RADIO_PAGE_PILOT_CLAIM_UID,
            0x80,
            RADIO_CMD_PILOT_CLAIM_FILTER,
            0,
            0,
            ""
          );
        }
        return;
      }

      if (target.closest("[data-fly-toggle-create]")) {
        this.showCreateForm = !this.showCreateForm;
        if (this.showCreateForm && !this.createCallsign && this.claimSearchQuery.trim()) {
          this.createCallsign = this.claimSearchQuery.trim();
        }
        this.render();
        return;
      }

      const bandBtn = target.closest<HTMLButtonElement>("[data-fly-picker-band]");
      if (bandBtn) {
        const b = Number(bandBtn.dataset.flyPickerBand) || 1;
        this.pracViewBand = b;
        this.pracViewBandInitialized = true;
        this.render();
        void this.pollPracticeChannelBand(b).then(() => this.render());
        return;
      }

      const pickChBtn = target.closest<HTMLButtonElement>("[data-fly-claim-bandch]");
      if (pickChBtn) {
        const packed = Number(pickChBtn.dataset.flyClaimBandch) || 0;
        const chAction = pickChBtn.dataset.chAction || "claim";
        const chLabel = pickChBtn.dataset.chLabel || "";
        const chOwner = pickChBtn.dataset.chOwner || "";
        if (chAction === "release") {
          void this.runCommand(
            RADIO_PAGE_PRAC_PILOT_MAIN,
            4,
            RADIO_CMD_PILOT_PRAC_TOGGLE_PIT,
            1,
            0
          );
        } else if (chAction === "share" && packed > 0) {
          openConfirmModal({
            title: tx("Share channel {channel}?", { channel: chLabel }),
            messageHtml: `<p>${esc(
              tx(
                "You will share {channel} with {pilot}. Do not power on at the same time while they fly.",
                { channel: chLabel, pilot: chOwner || tx("another pilot") }
              )
            )}</p>`,
            confirmLabel: tx("Confirm share"),
            cancelLabel: tx("Cancel"),
            onConfirm: async () => {
              await this.runCommand(
                RADIO_PAGE_PRAC_PILOT_MAIN,
                4,
                RADIO_CMD_PILOT_PRAC_CLAIM_CH,
                packed,
                0
              );
            },
          });
        } else if (packed > 0) {
          void this.runCommand(
            RADIO_PAGE_PRAC_PILOT_MAIN,
            4,
            RADIO_CMD_PILOT_PRAC_CLAIM_CH,
            packed,
            0
          );
        }
        return;
      }

      if (target.closest("[data-fly-toggle-pit]")) {
        void this.runCommand(RADIO_PAGE_PRAC_PILOT_MAIN, 4, RADIO_CMD_PILOT_PRAC_TOGGLE_PIT, 1, 0);
        return;
      }

      if (target.closest("[data-fly-toggle-airborne]")) {
        const nextArmed = this.pracMyLaps?.isAirborne ? 0 : 1;
        void this.runCommand(
          RADIO_PAGE_PRAC_PILOT_MAIN,
          4,
          RADIO_CMD_PILOT_ARM_STATE,
          nextArmed,
          0
        );
        return;
      }

      const delLapBtn = target.closest<HTMLButtonElement>("[data-fly-delete-lap]");
      if (delLapBtn) {
        const lo16 = Number(delLapBtn.dataset.flyDeleteLap) || 0;
        const lapNum = delLapBtn.dataset.lapNum || "";
        if (lo16 > 0) {
          openConfirmModal({
            title: tx("Delete lap?"),
            messageHtml: `<p>${esc(
              tx("Permanently delete lap #{num}? This action cannot be undone.", { num: lapNum })
            )}</p>`,
            confirmLabel: tx("Delete lap"),
            cancelLabel: tx("Cancel"),
            danger: true,
            onConfirm: async () => {
              this.pracHistSyncedKey = "";
              this.pracRecentSyncedKey = "";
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

      const scratchRow = target.closest<HTMLElement>("[data-fly-scratch-lap]");
      if (scratchRow) {
        const lo16 = Number(scratchRow.dataset.flyScratchLap) || 0;
        if (lo16 > 0) {
          this.toggleOwnLapScratch(lo16);
        }
        return;
      }

      if (target.closest("[data-fly-clear-own-laps]")) {
        openConfirmModal({
          title: tx("Clear your laps?"),
          messageHtml: `<p>${esc(
            tx("Permanently delete all of your laps in this practice session?")
          )}</p>`,
          confirmLabel: tx("Clear laps"),
          cancelLabel: tx("Cancel"),
          danger: true,
          onConfirm: async () => {
            this.pracHistServerBase = 0;
            this.pracHistSyncedKey = "";
            this.pracHistScrolledDown = false;
            this.pracHistRows = [];
            this.pracHistSplits = {};
            this.pracHistTimes = {};
            this.pracRecentSplits = {};
            this.pracRecentTimes = {};
            this.pracRecentSyncedKey = "";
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

      if (target.closest("[data-fly-hist-top]")) {
        this.pracHistScrolledDown = false;
        this.scrollToContainerTop('[data-fly-scroll="fly-hist-lap"]');
        this.syncHistTopClearSlotInPlace();
        return;
      }

      if (target.closest("[data-fly-hist-best]")) {
        if (this.pracHistPbLapIdx < 4095) {
          void (async () => {
            if (this.pracHistPbLapIdx >= this.pracHistRows.length) {
              await this.ensurePracticeHistoryHydratedThrough(this.pracHistPbLapIdx);
              this.render();
            }
            this.flashAndScrollRow(
              '[data-fly-scroll="fly-hist-lap"]',
              `[data-hist-abs-idx="${this.pracHistPbLapIdx}"], .fly-laps-row.is-pb-row`
            );
          })();
        }
        return;
      }

      if (target.closest("[data-fly-toggle-ready]")) {
        const rm = this.raceMain;
        const isUpNow =
          Boolean(rm?.hasNextHeat) &&
          rm!.heatsAway === 0 &&
          !rm!.heatInReview &&
          !rm!.heatConfirmed &&
          !rm!.pilotFinished;
        if (isUpNow) {
          const wantArg0 = rm!.isReady ? 2 : 1;
          void this.runCommand(
            RADIO_PAGE_RACE_PILOT_MAIN,
            0,
            RADIO_CMD_PILOT_TOGGLE_READY,
            wantArg0,
            1
          );
        } else if (rm?.isOpenQual) {
          const wantArg0 = rm.holdsUpcomingSeat ? 2 : 1;
          void this.runCommand(
            RADIO_PAGE_RACE_PILOT_MAIN,
            0,
            RADIO_CMD_PILOT_TOGGLE_READY,
            wantArg0,
            0
          );
        }
        return;
      }

      const syncBtn = target.closest<HTMLButtonElement>("[data-fly-sync-vtx]");
      if (syncBtn) {
        syncBtn.blur();
        if (this.opMode === "practice" && this.pracMyLaps?.coPilotArmed) {
          const chCode = formatBandCh(this.pracMyLaps.myBand, this.pracMyLaps.myCh);
          showToast(tx("{channel} is active in air. Wait to sync.", { channel: chCode }), "warn");
          return;
        }
        const page =
          this.opMode === "race" ? RADIO_PAGE_RACE_PILOT_MAIN : RADIO_PAGE_PRAC_PILOT_MAIN;
        void this.runCommand(page, 0, RADIO_CMD_PILOT_SYNC_MY_VTX, 0, 0);
        return;
      }

      if (target.closest("[data-fly-quick-join-queue]")) {
        if (this.raceQueue.autoRequeue && this.raceQueue.isAway) {
          void this.runCommand(
            RADIO_PAGE_RACE_PILOT_BOARD,
            0x80,
            RADIO_CMD_PILOT_TOGGLE_READY,
            1,
            0
          );
        } else {
          void this.runCommand(
            RADIO_PAGE_RACE_PILOT_BOARD,
            0x80,
            RADIO_CMD_PILOT_ZIPPYQ_QUICK_JOIN,
            0,
            0
          );
        }
        return;
      }

      if (target.closest("[data-fly-leave-queue]")) {
        if (this.raceQueue.autoRequeue) {
          void this.runCommand(
            RADIO_PAGE_RACE_PILOT_BOARD,
            0x80,
            RADIO_CMD_PILOT_TOGGLE_READY,
            2,
            0
          );
        } else {
          void this.runCommand(RADIO_PAGE_RACE_PILOT_BOARD, 0x80, RADIO_CMD_PILOT_ZIPPYQ_LEAVE, 0, 0);
        }
        return;
      }

      const queueCellBtn = target.closest<HTMLButtonElement>("[data-fly-queue-cell]");
      if (queueCellBtn) {
        const seatIndex1 = Number(queueCellBtn.dataset.seatIndex1) || 1;
        const heatLabel = queueCellBtn.dataset.heatLabel || "";
        const isLeaving = queueCellBtn.dataset.isMe === "1";
        const flags = isLeaving ? 0x80 : 0x40;
        // Pass arg0=255 + heatLabel just like Lua `rp_color.lua:2631` so the server matches by heat label safely
        void this.runCommand(
          RADIO_PAGE_RACE_PILOT_BOARD,
          0x80,
          RADIO_CMD_PILOT_ZIPPYQ_JOIN_CELL,
          255,
          (seatIndex1 & 0x0f) | flags,
          heatLabel
        );
        return;
      }

      const jumpBtn = target.closest<HTMLButtonElement>("[data-fly-sched-jump]");
      if (jumpBtn) {
        const which = jumpBtn.dataset.flySchedJump;
        const targetRel =
          which === "mine" ? this.raceSchedule.myNextRelRow : this.raceSchedule.currentRelRow;
        if (targetRel !== 255 && targetRel < this.raceSchedule.totalRows) {
          this.flashAndScrollRow(
            '[data-fly-scroll="race-schedule"]',
            `.fly-matrix-row[data-rel-row="${targetRel}"]`
          );
        }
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
      }
    },
      { signal }
    );

    this.root.addEventListener(
      "input",
      (e) => {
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
          const clearBtn = this.root.querySelector<HTMLButtonElement>(
            "[data-fly-claim-clear-search]"
          );
          if (clearBtn) clearBtn.hidden = !this.claimSearchQuery;
          this.syncClaimRosterSlotsInPlace();
        }
      },
      { signal }
    );

    this.root.addEventListener(
      "keydown",
      (e) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (
          (e.key === "Enter" || e.key === " ") &&
          target.matches("[data-fly-scratch-lap]")
        ) {
          e.preventDefault();
          const lo16 = Number(target.dataset.flyScratchLap) || 0;
          if (lo16 > 0) {
            this.toggleOwnLapScratch(lo16);
          }
          return;
        }
        if (e.key !== "Enter") return;
        if (target instanceof HTMLInputElement && target.id === "fly-phrase-input") {
          e.preventDefault();
          this.submitUidPhrase();
          return;
        }
        if (target instanceof HTMLInputElement && target.id === "fly-claim-search") {
          e.preventDefault();
          if (this.claimSearchQuery.trim()) {
            this.submitCreatePilot(this.claimSearchQuery);
          }
          return;
        }
        if (target instanceof HTMLInputElement && target.id === "fly-create-callsign") {
          e.preventDefault();
          this.submitCreatePilot(this.createCallsign);
        }
      },
      { signal }
    );

    this.root.addEventListener(
      "scroll",
      (e) => {
        const target = e.target;
        if (!(target instanceof HTMLElement)) return;
        if (target.dataset.flyScroll === "fly-hist-lap") {
          const down = target.scrollTop > 12;
          if (down !== this.pracHistScrolledDown) {
            this.pracHistScrolledDown = down;
            this.syncHistTopClearSlotInPlace();
          }
          if (
            this.pracHistRows.length < this.pracHistTotal &&
            !this.pracHistHydratingMore &&
            target.scrollTop + target.clientHeight >= target.scrollHeight - 140
          ) {
            void this.ensurePracticeHistoryHydratedThrough(
              Math.min(this.pracHistTotal - 1, this.pracHistRows.length + 31)
            ).then(() => {
              if (!this.destroyed) this.render();
            });
          }
        }
      },
      { capture: true, passive: true, signal }
    );

    this.root.addEventListener(
      "change",
      (e) => {
        if (handleLocaleSelectChange(e.target)) return;
        const target = e.target as HTMLElement | null;
        if (!target) return;

        if (target instanceof HTMLSelectElement && target.id === "fly-demo-pilot-select") {
          this.selectDemoPreset(target.value);
          return;
        }
        if (target instanceof HTMLSelectElement && target.id === "fly-audio-mode-select") {
          const raw = target.value;
          const mode: FlyLapAudioMode =
            raw === "off" ? "off" : raw === "beep" ? "beep" : "voice";
          this.audio.setModeFromGesture(mode);
          return;
        }
        if (target instanceof HTMLSelectElement && target.id === "fly-voice-select") {
          this.audio.setVoiceURI(target.value);
          const callsign =
            this.pracMyLaps?.fullCallsign ||
            this.raceMain?.myCallsign ||
            this.unifiedStatus?.myCallsign ||
            "OneEye";
          this.audio.previewVoice(callsign);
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
        if (target instanceof HTMLSelectElement && target.dataset.flySelectLicense !== undefined) {
          const kind = target.value === "fair-source" ? "fair-source" : "gpl";
          if (kind !== this.activeLicense) {
            this.activeLicense = kind;
            this.lastBodyHtml = "";
            this.render();
          }
        }
      },
      { signal }
    );

    this.root.addEventListener(
      "pointerdown",
      (e) => {
        const t = e.target as HTMLElement | null;
        if (!t || !t.closest("[data-fly-more-handle]")) return;
        if (e.button !== 0 && e.pointerType === "mouse") return;
        this.moreDrawerDragStartY = e.clientY;
      },
      { signal }
    );
    this.root.addEventListener(
      "pointermove",
      (e) => {
        if (this.moreDrawerDragStartY === null) return;
        if (e.clientY - this.moreDrawerDragStartY >= 22) {
          this.moreDrawerDragStartY = null;
          this.closeMoreDrawer();
        }
      },
      { signal }
    );
    const clearDrawerDrag = () => {
      this.moreDrawerDragStartY = null;
    };
    this.root.addEventListener("pointerup", clearDrawerDrag, { signal });
    this.root.addEventListener("pointercancel", clearDrawerDrag, { signal });

    if (typeof window !== "undefined") {
      window.addEventListener(
        "keydown",
        (e) => {
          if (e.key === "Escape" && (this.moreDrawerOpen || this.moreDrawerClosing)) {
            e.preventDefault();
            this.closeMoreDrawer();
          }
        },
        { signal }
      );
    }

    this.root.addEventListener(
      "submit",
      (e) => {
        const form = (e.target as HTMLElement | null)?.closest("form");
        if (!form) return;
        e.preventDefault();
      },
      { signal }
    );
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
      previewEl.textContent = "--";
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
        <div class="fly-dock-slot" data-fly-dock></div>
      </div>
      <div data-fly-overlays></div>
      <div class="fly-sim-vk" data-fly-sim-vk data-testid="fly-sim-vk" hidden></div>
    `;
    if (this.simSlot) {
      const vkEl = this.root.querySelector<HTMLElement>("[data-fly-sim-vk]");
      if (vkEl) {
        this.simKeyboard = new SimVirtualKeyboard(this.root, vkEl, {
          platform: this.resolveSimVkPlatform(),
          form: this.resolveSimVkForm(),
          orientation: this.resolveSimVkOrientation(),
          isAuthEnabled: () => this.isAuthEnabled(),
          onOpenChange: (open) => {
            this.postSimMessage({
              type: "slaprf-fly-sim-kb",
              slot: this.simSlot,
              open,
            });
          },
        });
      }
    }
  }

  private practiceStatusPill(): { text: string; cls: string; dotLive: boolean; dotColor: string } {
    const pm = this.pracMyLaps;
    const chTag = pm?.onTrack ? formatBandCh(pm.myBand, pm.myCh) : "";
    if (pm?.isAirborne && pm.coPilotArmed) {
      return {
        text: tx("Disarm {channel}", { channel: chTag || "VTX" }),
        cls: "fly-status-warn",
        dotLive: true,
        dotColor: "var(--warn)",
      };
    }
    if ((pm?.isAirborne || pm?.onTrack) && chTag && !pm?.isShared && !pm?.coPilotArmed) {
      return {
        text: pm.isAirborne ? tx("Flying {channel}", { channel: chTag }) : chTag,
        cls: "fly-status-good",
        dotLive: true,
        dotColor: "var(--good)",
      };
    }
    if (pm?.isAirborne && chTag) {
      return {
        text: tx("Flying {channel}", { channel: chTag }),
        cls: "fly-status-good",
        dotLive: true,
        dotColor: "var(--good)",
      };
    }
    if (pm?.coPilotArmed && chTag) {
      return {
        text: tx("{channel} in air", { channel: chTag }),
        cls: "fly-status-paused",
        dotLive: true,
        dotColor: "#a5b4fc",
      };
    }
    if (chTag && pm?.isShared) {
      return {
        text: tx("Sharing {channel}", { channel: chTag }),
        cls: "",
        dotLive: false,
        dotColor: "var(--text-3)",
      };
    }
    if (chTag) {
      return {
        text: chTag,
        cls: "fly-status-good",
        dotLive: true,
        dotColor: "var(--good)",
      };
    }
    return {
      text: tx("Idle"),
      cls: "",
      dotLive: false,
      dotColor: "var(--text-3)",
    };
  }

  private raceStatusPill(): { text: string; cls: string; dotLive: boolean; dotColor: string } {
    const rm = this.raceMain;
    const chTag = rm ? formatBandCh(rm.myBand, rm.myCh) : "--";
    if (!rm) {
      return { text: "--", cls: "", dotLive: false, dotColor: "var(--text-3)" };
    }
    const isReview = rm.hasNextHeat && rm.heatsAway === 0 && rm.heatInReview;
    const isDone = rm.hasNextHeat && rm.heatsAway === 0 && rm.heatConfirmed;
    const isCount =
      rm.hasNextHeat &&
      rm.heatsAway === 0 &&
      rm.heatCountdown &&
      !isReview &&
      !isDone &&
      !rm.pilotFinished;
    const inFlight =
      rm.heatLive &&
      rm.hasNextHeat &&
      rm.heatsAway === 0 &&
      !rm.pilotFinished &&
      !isReview &&
      !isDone;
    const isUpNow =
      rm.hasNextHeat && rm.heatsAway === 0 && !isReview && !isDone && !rm.pilotFinished;
    const isUpNext = rm.hasNextHeat && rm.heatsAway === 1;

    if (rm.emergencyStopped) {
      return { text: tx("E-stop"), cls: "fly-status-warn", dotLive: true, dotColor: "var(--warn)" };
    }
    if (isCount) {
      return {
        text: tx("Count {channel}", { channel: chTag }),
        cls: "fly-status-good",
        dotLive: true,
        dotColor: "var(--good)",
      };
    }
    if (inFlight) {
      return {
        text: tx("Live {channel}", { channel: chTag }),
        cls: "fly-status-good",
        dotLive: true,
        dotColor: "var(--good)",
      };
    }
    if (isReview) {
      return {
        text: tx("Review {channel}", { channel: chTag }),
        cls: "fly-status-info",
        dotLive: false,
        dotColor: "#38bdf8",
      };
    }
    if (isUpNow) {
      return {
        text: tx("Up now {channel}", { channel: chTag }),
        cls: "fly-status-good",
        dotLive: true,
        dotColor: "var(--good)",
      };
    }
    if (isUpNext) {
      return {
        text: tx("Up next {channel}", { channel: chTag }),
        cls: "fly-status-info",
        dotLive: false,
        dotColor: "#38bdf8",
      };
    }
    return {
      text: chTag || "--",
      cls: chTag && chTag !== "--" ? "fly-status-info" : "",
      dotLive: false,
      dotColor: "var(--text-3)",
    };
  }

  private renderTopBar(): void {
    const topEl = this.root.querySelector<HTMLElement>("[data-fly-topbar]");
    if (!topEl) return;

    const mode = this.client.getMode();
    const audioMode = this.audio.getMode();
    const audioOn = audioMode !== "off";
    const tab = this.activeTabId();

    const callsign =
      this.pracMyLaps?.fullCallsign ||
      this.raceMain?.myCallsign ||
      this.unifiedStatus?.myCallsign ||
      "";
    const mySlot =
      this.pracMyLaps?.mySlot || this.raceMain?.mySlot || this.unifiedStatus?.mySlot || 1;
    const myDotColor = this.resolveMyPilotColor();

    if (this.pendingSimArmTarget !== null) {
      this.simArmed = this.pendingSimArmTarget;
    } else {
      const srvArmed = this.client.getServerArmed();
      if (srvArmed !== null) {
        this.simArmed = srvArmed;
      }
    }
    const showSimArmBtn =
      this.client.isSimMode() &&
      mode !== "radio_link_disabled" &&
      this.screen === "app" &&
      this.uidBound;

    const armLabel = this.simArmed ? tx("Disarm simulated quad") : tx("Arm simulated quad");
    const renderBackBtnHtml = (): string => `
      <button
        type="button"
        class="btn btn-sm btn-icon fly-back-btn"
        data-fly-nav-back
        data-testid="fly-back-btn"
        aria-label="${esc(tx("Go back"))}"
      >${icons.chevronLeft(18)}</button>
    `;
    let leftMarkHtml = this.canShowInAppBack()
      ? renderBackBtnHtml()
      : showSimArmBtn
        ? `<button
            type="button"
            class="brand-mark fly-brand-mark fly-sim-arm-btn ${this.simArmed ? "is-sim-armed" : ""}"
            data-fly-sim-arm
            data-testid="fly-sim-arm-btn"
            aria-pressed="${this.simArmed}"
            aria-label="${esc(armLabel)}"
          >${icons.slaprf(18)}</button>`
        : `<span class="brand-mark fly-brand-mark">${icons.slaprf(18)}</span>`;
    let titleHtml = `<span class="brand-name">Mobile Link</span>`;
    let rightHtml = "";

    const renderAudioToggleHtml = (): string => {
      const audioLbl = audioOn ? tx("Mute lap-time callouts") : tx("Enable lap-time callouts");
      return `
        <button
          type="button"
          class="btn btn-sm btn-icon ${audioOn ? "btn-armed" : "btn-ghost"}"
          data-fly-toggle-audio
          data-testid="fly-audio-toggle"
          aria-label="${esc(audioLbl)}"
        >${audioOn ? icons.speaker(18) : icons.speakerOff(18)}</button>
      `;
    };

    const linkLive = this.connectedOk && mode !== "radio_link_disabled";

    if (mode === "radio_link_disabled") {
      titleHtml = `<span class="fly-topbar-title">Mobile Link</span>`;
      rightHtml = `
        <span class="pill" data-testid="fly-status-pill">
          <span class="dot" style="--c:var(--text-3)"></span>
          <span>${esc(tx("Sign in"))}</span>
        </span>
      `;
    } else if (this.screen !== "app") {
      if (this.canNavigateBack() && this.screen !== "resume") {
        leftMarkHtml = renderBackBtnHtml();
      }

      if (this.screen === "resume") {
        const tgtPill =
          (this.unifiedStatus?.opMode || (this.savedTarget === "rp" ? "race" : "practice")) ===
          "race"
            ? tx("Race pilot")
            : tx("Practice pilot");
        titleHtml = `<span class="fly-topbar-title">${esc(tx("Resuming session"))}</span>`;
        rightHtml = `
          <span class="pill ${this.uidBound ? "fly-status-good" : ""}" data-testid="fly-status-pill">
            <span class="dot ${linkLive ? "is-live" : ""}" style="--c:${linkLive ? "var(--good)" : "var(--text-3)"}"></span>
            <span>${esc(tgtPill)}</span>
          </span>
        `;
      } else if (this.screen === "uid_entry") {
        titleHtml = `<span class="fly-topbar-title">${esc(tx("Pilot sign in"))}</span>`;
        rightHtml = `
          <span class="pill" data-testid="fly-status-pill">
            <span class="dot ${linkLive ? "is-live" : ""}" style="--c:${linkLive ? "var(--good)" : "var(--text-3)"}"></span>
            <span>${esc(tx("Sign in"))}</span>
          </span>
        `;
      } else if (this.isShowingUnifiedProfileChooser()) {
        titleHtml = `<span class="fly-topbar-title">${esc(tx("Choose pilot profile"))}</span>`;
        rightHtml = `<span class="pill mono" data-testid="fly-status-pill">${
          this.getFilteredClaimRows().length
        }</span>`;
      } else if (this.screen === "profile_confirm") {
        const authOn = this.isAuthEnabled();
        const hasMatch = Boolean(this.stagedClaimPilot) || this.uidBound;
        const hdr = !this.unifiedStatus
          ? tx("Connecting")
          : hasMatch
            ? authOn
              ? tx("Confirm pilot profile")
              : tx("Choose pilot profile")
            : tx("Sign in to SlapRF");
        const pillTxt = !this.unifiedStatus
          ? tx("Connecting")
          : hasMatch
            ? tx("ELRS match")
            : tx("Sign in");
        titleHtml = `<span class="fly-topbar-title">${esc(hdr)}</span>`;
        rightHtml = `
          <span class="pill ${hasMatch ? "fly-status-good" : ""}" data-testid="fly-status-pill">
            <span class="dot ${linkLive ? "is-live" : ""}" style="--c:${linkLive ? "var(--good)" : "var(--text-3)"}"></span>
            <span>${esc(pillTxt)}</span>
          </span>
        `;
      } else if (this.screen === "create_pilot") {
        titleHtml = `<span class="fly-topbar-title">${esc(tx("Create pilot profile"))}</span>`;
        rightHtml = `<span class="pill" data-testid="fly-status-pill">${esc(tx("New pilot"))}</span>`;
      } else {
        const ev = this.resolveActiveEventSummary();
        const hdr = !ev.hasEvent
          ? tx("Join event")
          : ev.isRace
            ? tx("Join race")
            : tx("Join practice");
        const pillTxt = !ev.hasEvent
          ? tx("No event")
          : ev.isLive
            ? tx("Live")
            : ev.isPaused
              ? tx("Paused")
              : tx("Ready");
        const pillCls = !ev.hasEvent
          ? ""
          : ev.isLive
            ? "fly-status-good"
            : ev.isPaused
              ? "fly-status-paused"
              : "";
        titleHtml = `<span class="fly-topbar-title">${esc(hdr)}</span>`;
        rightHtml = `
          <span class="pill ${pillCls}" data-testid="fly-status-pill">
            <span class="dot ${ev.hasEvent && ev.isLive && linkLive ? "is-live" : ""}" style="--c:${ev.hasEvent && ev.isLive ? "var(--good)" : "var(--text-3)"}"></span>
            <span>${esc(pillTxt)}</span>
          </span>
        `;
      }
    } else if (tab === "practice") {
      const st = this.practiceStatusPill();
      titleHtml = callsign
        ? `<span class="fly-pilot-color-dot" style="background:${esc(myDotColor)}"></span><span class="fly-topbar-title" data-callsign>${esc(callsign)}</span>`
        : `<span class="fly-topbar-title">${esc(tx("My Practice"))}</span>`;
      rightHtml = `
        ${renderAudioToggleHtml()}
        <button
          type="button"
          class="pill fly-identity-pill ${st.cls}"
          data-fly-open-channels
          data-testid="fly-ch-pill-btn"
          aria-label="${esc(tx("Channels"))}"
        >
          <span class="dot ${st.dotLive && linkLive ? "is-live" : ""}" style="--c:${st.dotColor}"></span>
          <span>${esc(st.text)}</span>
        </button>
      `;
    } else if (tab === "channels") {
      const st = this.practiceStatusPill();
      titleHtml = `<span class="fly-topbar-title">${esc(tx("Channels"))}</span>`;
      rightHtml = `
        <span class="pill ${st.cls}">
          <span class="dot ${st.dotLive && linkLive ? "is-live" : ""}" style="--c:${st.dotColor}"></span>
          <span>${esc(st.text)}</span>
        </span>
      `;
    } else if (tab === "laps") {
      titleHtml = `<span class="fly-topbar-title">${esc(tx("Laps"))}</span>`;
      const lapsTxt =
        this.pracHistTotal > 0 ? tx("{count} laps", { count: this.pracHistTotal }) : "--";
      rightHtml = `<span class="pill">${esc(lapsTxt)}</span>`;
    } else if (tab === "race") {
      const st = this.raceStatusPill();
      titleHtml = `<span class="fly-topbar-title">${esc(tx("My Race"))}</span>`;
      rightHtml = `
        ${renderAudioToggleHtml()}
        <span class="pill ${st.cls}" data-testid="fly-identity-pill">
          <span class="dot ${st.dotLive && linkLive ? "is-live" : ""}" style="--c:${st.dotColor}"></span>
          <span>${esc(st.text)}</span>
        </span>
      `;
    } else if (tab === "queue") {
      titleHtml = `<span class="fly-topbar-title">${esc(tx("Queue"))}</span>`;
      const qTxt = this.raceQueue.autoRequeue ? tx("Auto queue") : tx("Open qual");
      rightHtml = `<span class="pill">${esc(qTxt)}</span>`;
    } else if (tab === "schedule") {
      const q = this.raceSchedule;
      const away =
        q.myNextRelRow !== 255 && q.currentRelRow !== 255 && q.myNextRelRow >= q.currentRelRow
          ? q.myNextRelRow - q.currentRelRow
          : this.raceMain?.hasNextHeat
            ? this.raceMain.heatsAway
            : 255;
      let schedTitle = tx("Schedule");
      if (away === 0) schedTitle = tx("Schedule (up now)");
      else if (away === 1) schedTitle = tx("Schedule (up next)");
      else if (away > 1 && away < 255) {
        schedTitle = tx("Schedule (up in {count})", { count: away });
      }
      titleHtml = `<span class="fly-topbar-title">${esc(schedTitle)}</span>`;
      const cntTxt = q.totalRows > 0 ? tx("{count} heats", { count: q.totalRows }) : tx("Fixed");
      rightHtml = `<span class="pill">${esc(cntTxt)}</span>`;
    } else if (tab === "standings") {
      titleHtml = `<span class="fly-topbar-title">${esc(tx("Standings"))}</span>`;
      const rank = this.standingsMyRank || this.raceMain?.rank || 0;
      const tot = this.standingsTotal || this.raceMain?.standingsCount || 0;
      const rankTxt = rank > 0 && tot > 0 ? `#${rank}/${tot}` : "--";
      rightHtml = `<span class="pill mono">${esc(rankTxt)}</span>`;
    } else if (tab === "profile") {
      titleHtml = `<span class="fly-topbar-title">${esc(tx("Pilot profile"))}</span>`;
      rightHtml = `
        <span class="pill ${this.uidBound ? "fly-status-good" : ""}">
          <span class="dot ${this.uidBound && linkLive ? "is-live" : ""}" style="--c:${this.uidBound ? "var(--good)" : "var(--text-3)"}"></span>
          <span>${esc(this.uidBound ? tx("Paired") : tx("Unpaired"))}</span>
        </span>
      `;
    } else if (tab === "about") {
      titleHtml = `<span class="fly-topbar-title">${esc(tx("About"))}</span>`;
      rightHtml = "";
    } else {
      titleHtml = `<span class="fly-topbar-title">${esc(tx("Settings"))}</span>`;
      rightHtml = "";
    }

    const nextTopHtml = `
      <div class="fly-brand">
        ${leftMarkHtml}
        <div class="fly-brand-copy">${titleHtml}</div>
      </div>
      <div class="fly-topbar-actions">${rightHtml}</div>
    `;
    if (this.lastTopBarHtml !== nextTopHtml) {
      this.lastTopBarHtml = nextTopHtml;
      topEl.innerHTML = nextTopHtml;
    }
  }

  private renderDemoBar(): void {
    const slot = this.root.querySelector<HTMLElement>("[data-fly-demo-bar]");
    if (!slot) return;
    if (this.simSlot || !this.client.isDemoMode()) {
      if (slot.innerHTML !== "") slot.innerHTML = "";
      return;
    }
    const mode: FlyRuntimeMode = this.client.getMode();
    const synced = mode === "synced_app_tab";
    const badgeCls = synced ? "badge badge-good" : "badge fly-pill-info";
    const badgeText = synced ? tx("Synced with SlapRF") : tx("Interactive demo");

    const optionsHtml = DEMO_PILOT_PRESETS.map((p) => {
      const selected = p.id === this.demoPresetId ? "selected" : "";
      const label = p.unpaired ? `${p.callsign} (${tx("Sign-in flow")})` : `${p.callsign}`;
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

  private getRibbonItems(): Array<{
    id: string;
    label: string;
    iconHtml: string;
    testId: string;
    isSecondary?: boolean;
  }> {
    // EdgeTX Lua rule: the bottom navigation ribbon never appears until the pilot loads into the main app!
    if (this.client.getMode() === "radio_link_disabled" || this.screen !== "app") {
      return [];
    }
    const isAbout = this.activeTabId() === "about";
    const lastSlot = isAbout
      ? {
          id: "about",
          label: tx("About"),
          iconHtml: icons.info(22),
          testId: "fly-tab-about",
          isSecondary: true,
        }
      : {
          id: "settings",
          label: tx("Settings"),
          iconHtml: icons.slidersVertical(22),
          testId: "fly-tab-settings",
        };
    if (this.opMode === "practice") {
      // Exact Lua Practice Pilot (`pp_color.lua:2539`) menu order & icons, with last-slot morphing for More routes!
      return [
        {
          id: "practice",
          label: tx("My Practice"),
          iconHtml: icons.wavingFlag(22),
          testId: "fly-tab-practice",
        },
        {
          id: "channels",
          label: tx("Channels"),
          iconHtml: icons.radioWaves(22),
          testId: "fly-tab-channels",
        },
        {
          id: "laps",
          label: tx("Laps"),
          iconHtml: icons.listOrdered(22),
          testId: "fly-tab-laps",
        },
        {
          id: "profile",
          label: tx("Profile"),
          iconHtml: icons.user(22),
          testId: "fly-tab-profile",
        },
        lastSlot,
      ];
    }
    // Exact Lua Race Pilot (`rp_color.lua:2212`) menu order & icons, with last-slot morphing for More routes!
    if (this.isOpenQualRace()) {
      return [
        {
          id: "race",
          label: tx("My Race"),
          iconHtml: icons.wavingFlag(22),
          testId: "fly-tab-race",
        },
        {
          id: "queue",
          label: tx("Queue"),
          iconHtml: icons.listPlus(22),
          testId: "fly-race-tab-queue",
        },
        {
          id: "schedule",
          label: tx("Schedule"),
          iconHtml: icons.grid2x2(22),
          testId: "fly-tab-schedule",
        },
        {
          id: "standings",
          label: tx("Standings"),
          iconHtml: icons.trophy(22),
          testId: "fly-race-tab-standings",
        },
        {
          id: "profile",
          label: tx("Profile"),
          iconHtml: icons.user(22),
          testId: "fly-tab-profile",
        },
        lastSlot,
      ];
    }
    return [
      {
        id: "race",
        label: tx("My Race"),
        iconHtml: icons.wavingFlag(22),
        testId: "fly-tab-race",
      },
      {
        id: "schedule",
        label: tx("Schedule"),
        iconHtml: icons.grid2x2(22),
        testId: "fly-tab-schedule",
      },
      {
        id: "standings",
        label: tx("Standings"),
        iconHtml: icons.trophy(22),
        testId: "fly-race-tab-standings",
      },
      {
        id: "profile",
        label: tx("Profile"),
        iconHtml: icons.user(22),
        testId: "fly-tab-profile",
      },
      lastSlot,
    ];
  }

  private renderBottomRibbon(): void {
    const dockSlot = this.root.querySelector<HTMLElement>("[data-fly-dock]");
    if (!dockSlot) return;

    const items = this.getRibbonItems();
    if (items.length === 0) {
      dockSlot.innerHTML = "";
      this.lastRibbonKey = "";
      this.lastRibbonAutoScrollKey = "";
      return;
    }

    const activeId = this.activeTabId();
    const appTheme = getAppTheme();
    const structureKey = `${items.map((i) => `${i.id}:${i.label}`).join("|")}::${tx("More")}::${tx("Settings")}::${tx("About")}::${tx("Dark")}::${tx("Light")}`;

    if (this.lastRibbonKey !== structureKey) {
      this.lastRibbonKey = structureKey;
      dockSlot.innerHTML = `
        <nav
          class="fly-bottom-dock"
          data-testid="fly-bottom-ribbon"
          aria-label="${esc(tx("Pilot navigation"))}"
        >
          <span class="fly-dock-edge is-left" aria-hidden="true">${icons.chevronLeft(13)}</span>
          <div class="fly-dock-track" data-fly-dock-scroll-track>
            ${items
              .map(
                (item) => `
                <button
                  type="button"
                  class="fly-dock-item ${item.id === activeId ? "is-active" : ""} ${
                    item.isSecondary ? "has-secondary-route" : ""
                  }"
                  data-fly-nav-tab="${esc(item.id)}"
                  data-testid="${esc(item.testId)}"
                >
                  <span class="fly-dock-icon">${item.iconHtml}</span>
                  <span class="fly-dock-label">${esc(item.label)}</span>
                </button>
              `
              )
              .join("")}
          </div>
          <span class="fly-dock-edge is-right" aria-hidden="true">${icons.chevronRight(13)}</span>
          <button
            type="button"
            class="fly-more-edge-btn"
            data-fly-toggle-more
            data-testid="fly-tab-more"
            aria-expanded="false"
            aria-label="${esc(tx("More"))}"
          >${icons.moreVertical(20)}</button>
        </nav>
        <div
          class="fly-more-drawer-overlay"
          data-fly-more-overlay
          data-testid="fly-more-drawer"
          hidden
        >
          <div class="pilot-dir-mobile-drawer-backdrop" data-fly-more-close="1"></div>
          <div
            class="pilot-dir-mobile-editor fly-more-drawer-sheet"
            role="dialog"
            aria-label="${esc(tx("More"))}"
          >
            <div class="dir-mobile-drawer-top-bar">
              <button
                type="button"
                class="pilot-dir-mobile-drawer-handle"
                data-fly-more-handle="1"
                data-fly-more-close="1"
                aria-label="${esc(tx("Close"))}"
              >
                <span class="pilot-dir-mobile-drawer-grip"></span>
              </button>
            </div>
            <div class="fly-more-grid">
              <button
                type="button"
                class="fly-more-tile"
                data-fly-more-route="settings"
                data-testid="fly-more-settings"
              >
                <span class="fly-more-tile-icon">${icons.slidersVertical(24)}</span>
                <span class="fly-more-tile-label">${esc(tx("Settings"))}</span>
              </button>
              <button
                type="button"
                class="fly-more-tile"
                data-fly-more-route="about"
                data-testid="fly-more-about"
              >
                <span class="fly-more-tile-icon">${icons.info(24)}</span>
                <span class="fly-more-tile-label">${esc(tx("About"))}</span>
              </button>
            </div>
            <div class="fly-more-theme-bar">
              <div class="sidebar-theme-toggler" role="group" aria-label="${esc(tx("Theme"))}">
                <button
                  type="button"
                  class="sidebar-theme-btn ${appTheme === "dark" ? "is-active" : ""}"
                  data-fly-set-theme="dark"
                  data-testid="fly-more-theme-dark"
                  aria-label="${esc(tx("Dark theme"))}"
                  aria-pressed="${appTheme === "dark"}"
                >${icons.moon(15)}<span>${esc(tx("Dark"))}</span></button>
                <button
                  type="button"
                  class="sidebar-theme-btn ${appTheme === "light" ? "is-active" : ""}"
                  data-fly-set-theme="light"
                  data-testid="fly-more-theme-light"
                  aria-label="${esc(tx("Light theme"))}"
                  aria-pressed="${appTheme === "light"}"
                >${icons.sun(15)}<span>${esc(tx("Light"))}</span></button>
              </div>
              ${renderCompactLanguagePillHtml("fly-more-locale")}
            </div>
          </div>
        </div>
      `;
      this.bindRibbonScrollPhysics(dockSlot);
      syncLocaleSelectsInRoot(dockSlot);
    } else {
      const buttons = dockSlot.querySelectorAll<HTMLButtonElement>("[data-fly-nav-tab]");
      buttons.forEach((btn) => {
        const isActive = btn.dataset.flyNavTab === activeId;
        btn.classList.toggle("is-active", isActive);
      });
    }
    this.syncMoreDrawerState();

    // Only auto-reveal the active tab when the active tab or menu list actually changes,
    // never on 160 ms background BFF poll ticks while the pilot is swiping the ribbon.
    const autoScrollKey = `${structureKey}::${activeId}`;
    if (this.lastRibbonAutoScrollKey !== autoScrollKey && !this.ribbonDrag.active) {
      this.lastRibbonAutoScrollKey = autoScrollKey;
      const activeIdx = items.findIndex((it) => it.id === activeId);
      const activeBtn = dockSlot.querySelector<HTMLElement>(
        `[data-fly-nav-tab="${CSS.escape(activeId)}"]`
      );
      const track = dockSlot.querySelector<HTMLElement>("[data-fly-dock-scroll-track]");
      if (activeBtn && track) {
        const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
        if (maxScroll > 2) {
          if (activeIdx <= 0) {
            track.scrollLeft = 0;
          } else if (activeIdx >= items.length - 1) {
            track.scrollLeft = maxScroll;
          } else {
            const btnLeft = activeBtn.offsetLeft;
            const btnRight = btnLeft + activeBtn.offsetWidth;
            const viewLeft = track.scrollLeft;
            const viewRight = viewLeft + track.clientWidth;
            if (btnLeft < viewLeft + 20) {
              track.scrollLeft = Math.max(0, btnLeft - 22);
            } else if (btnRight > viewRight - 20) {
              track.scrollLeft = Math.min(maxScroll, btnRight - track.clientWidth + 22);
            }
          }
        }
      }
    }
    this.updateRibbonEdges();
  }

  private bindRibbonScrollPhysics(dockSlot: HTMLElement): void {
    const track = dockSlot.querySelector<HTMLElement>("[data-fly-dock-scroll-track]");
    if (!track) return;

    track.addEventListener("scroll", () => this.updateRibbonEdges(), { passive: true });
    track.addEventListener(
      "wheel",
      (e) => {
        if (track.scrollWidth <= track.clientWidth + 2) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
          e.preventDefault();
          track.scrollLeft += e.deltaY;
        }
      },
      { passive: false }
    );

    // Mouse-only click-and-drag for desktop browsers; mobile touch devices use 100%
    // native compositor touch-action: pan-x momentum scrolling with zero JS interference.
    track.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      this.ribbonDrag.active = true;
      this.ribbonDrag.moved = false;
      this.ribbonDrag.pointerId = e.pointerId;
      this.ribbonDrag.startX = e.clientX;
      this.ribbonDrag.scrollLeft0 = track.scrollLeft;
    });
    track.addEventListener("pointermove", (e) => {
      if (!this.ribbonDrag.active || e.pointerId !== this.ribbonDrag.pointerId) return;
      const dx = e.clientX - this.ribbonDrag.startX;
      if (!this.ribbonDrag.moved && Math.abs(dx) > 5) {
        this.ribbonDrag.moved = true;
        try {
          track.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      if (this.ribbonDrag.moved) {
        track.scrollLeft = this.ribbonDrag.scrollLeft0 - dx;
      }
    });
    const endMouseDrag = (e: PointerEvent) => {
      if (!this.ribbonDrag.active || e.pointerId !== this.ribbonDrag.pointerId) return;
      this.ribbonDrag.active = false;
      this.ribbonDrag.pointerId = -1;
      if (this.ribbonDrag.moved) {
        try {
          track.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        window.setTimeout(() => {
          this.ribbonDrag.moved = false;
        }, 0);
      }
    };
    track.addEventListener("pointerup", endMouseDrag);
    track.addEventListener("pointercancel", endMouseDrag);
  }

  private updateRibbonEdges(): void {
    const dock = this.root.querySelector<HTMLElement>(".fly-bottom-dock");
    const track = this.root.querySelector<HTMLElement>("[data-fly-dock-scroll-track]");
    if (!dock || !track) return;
    const maxScroll = track.scrollWidth - track.clientWidth;
    const scrollable = maxScroll > 3;
    dock.classList.toggle("is-scrollable", scrollable);
    dock.classList.toggle("can-scroll-left", scrollable && track.scrollLeft > 4);
    dock.classList.toggle(
      "can-scroll-right",
      scrollable && track.scrollLeft < maxScroll - 4
    );
  }

  private render(): void {
    if (this.destroyed) return;
    this.ensureShell();
    const mode = this.client.getMode();
    const tab = this.activeTabId();
    const isPageScroll =
      mode !== "radio_link_disabled" &&
      this.screen === "app" &&
      (tab === "settings" || tab === "about");
    const shellEl = this.root.querySelector<HTMLElement>(".fly-shell");
    if (shellEl) {
      shellEl.classList.toggle(
        "has-dock",
        mode !== "radio_link_disabled" && this.screen === "app"
      );
      shellEl.classList.toggle("is-page-scroll", isPageScroll);
    }
    if (typeof document !== "undefined" && document.getElementById("test-root") === null) {
      document.documentElement.classList.toggle("fly-lock-viewport", !isPageScroll);
    }
    this.renderTopBar();
    this.renderDemoBar();
    this.renderBottomRibbon();

    const activeEl = document.activeElement;
    const typingInField =
      activeEl instanceof HTMLInputElement &&
      this.root.contains(activeEl) &&
      (activeEl.id === "fly-phrase-input" ||
        activeEl.id === "fly-claim-search" ||
        activeEl.id === "fly-create-callsign");

    const bodyEl = this.root.querySelector<HTMLElement>("[data-fly-body]");
    if (bodyEl) {
      let nextBodyHtml = "";
      let screenKey = "";

      if (mode === "radio_link_disabled") {
        screenKey = "disabled";
        nextBodyHtml = this.renderDisabledScreen();
      } else if (this.screen !== "app") {
        screenKey = `wizard:${this.screen}:${Boolean(this.unifiedStatus)}:${this.uidBound}:${this.stagedClaimPilot ? `${this.stagedClaimPilot.slotIndex}:${this.stagedClaimPilot.callsign}` : ""}:${this.phraseRevealed}:${this.isAuthEnabled()}:${this.isSelfClaimLocked()}`;
        nextBodyHtml = this.renderOnboardingScreen();
      } else if (tab === "about") {
        screenKey = `about:${this.activeLicense}:${this.backendVersion}`;
        nextBodyHtml = this.renderAboutTab();
      } else if (tab === "settings") {
        screenKey = "settings";
        nextBodyHtml = this.renderSettingsTab();
      } else if (tab === "profile") {
        screenKey = `profile:${this.isAuthEnabled()}`;
        nextBodyHtml = this.renderProfileTab();
      } else if (this.opMode === "practice") {
        screenKey = `prac:${tab}`;
        if (tab === "laps" && this.lastBodyKey !== "prac:laps") {
          this.pracHistScrolledDown = false;
        }
        if (tab === "channels") nextBodyHtml = this.renderPracticeChannelsTab();
        else if (tab === "laps") nextBodyHtml = this.renderPracticeHistoryTab();
        else nextBodyHtml = this.renderPracticeMainTab();
      } else {
        screenKey = `race:${tab}`;
        if (tab === "queue") nextBodyHtml = this.renderRaceBoardTab(false);
        else if (tab === "schedule") nextBodyHtml = this.renderRaceBoardTab(true);
        else if (tab === "standings") nextBodyHtml = this.renderRaceStandingsTab();
        else nextBodyHtml = this.renderRaceMainTab();
      }

      if (this.lastBodyKey !== screenKey || (!typingInField && this.lastBodyHtml !== nextBodyHtml)) {
        const sameScreen = this.lastBodyKey === screenKey;
        const savedScrolls = new Map<string, number>();
        if (sameScreen) {
          bodyEl.querySelectorAll<HTMLElement>("[data-fly-scroll]").forEach((el) => {
            const k = el.dataset.flyScroll;
            if (k && el.scrollTop > 0) {
              savedScrolls.set(k, el.scrollTop);
            }
          });
        }
        const savedFocus =
          typingInField && activeEl instanceof HTMLInputElement
            ? {
                id: activeEl.id,
                start: activeEl.selectionStart,
                end: activeEl.selectionEnd,
              }
            : null;
        this.lastBodyKey = screenKey;
        this.lastBodyHtml = nextBodyHtml;
        bodyEl.innerHTML = nextBodyHtml;
        if (savedScrolls.size > 0) {
          bodyEl.querySelectorAll<HTMLElement>("[data-fly-scroll]").forEach((el) => {
            const k = el.dataset.flyScroll;
            if (k && savedScrolls.has(k)) {
              el.scrollTop = savedScrolls.get(k)!;
            }
          });
        }
        if (screenKey === "prac:laps") {
          const histScrollEl = bodyEl.querySelector<HTMLElement>(
            '[data-fly-scroll="fly-hist-lap"]'
          );
          if (histScrollEl) {
            const actualDown = histScrollEl.scrollTop > 12;
            if (actualDown !== this.pracHistScrolledDown) {
              this.pracHistScrolledDown = actualDown;
              this.syncHistTopClearSlotInPlace();
            }
          }
        }
        if (savedFocus && savedFocus.id) {
          const restoredInput = bodyEl.querySelector<HTMLInputElement>(
            `#${CSS.escape(savedFocus.id)}`
          );
          if (restoredInput) {
            restoredInput.focus();
            if (savedFocus.start !== null && savedFocus.end !== null) {
              try {
                restoredInput.setSelectionRange(savedFocus.start, savedFocus.end);
              } catch {
                // ignore
              }
            }
          }
        }
        scanCustomSelects(bodyEl);
        scanSettingsIntroCollapse(bodyEl);
        syncLocaleSelectsInRoot(bodyEl);
      }
    }

    const overlayEl = this.root.querySelector<HTMLElement>("[data-fly-overlays]");
    if (overlayEl) {
      const nextOverlayHtml = this.renderAdminNoticeModal();
      if (nextOverlayHtml !== this.lastOverlayHtml) {
        this.lastOverlayHtml = nextOverlayHtml;
        overlayEl.innerHTML = nextOverlayHtml;
        if (nextOverlayHtml) {
          scanCustomSelects(overlayEl);
        }
      }
    }
    this.simKeyboard?.notifyDomUpdated();
    this.postSimStateIfChanged();
  }

  private renderDisabledScreen(): string {
    return `
      <section class="card fly-card" data-testid="fly-disabled-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.wifi(14)}
            <strong>${esc(tx("Mobile Link is turned off"))}</strong>
          </div>
        </div>
        <div class="fly-card-body">
          <p class="fly-muted-copy">${esc(
            tx("Ask the Race Director to turn on Mobile Link in Settings, then reconnect.")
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

  private resolveActiveEventSummary(): {
    isRace: boolean;
    hasEvent: boolean;
    isLive: boolean;
    isPaused: boolean;
    eventName: string;
    callsign: string;
    metaLine: string;
  } {
    const liveDirRow = this.unifiedStatus?.isDirector
      ? this.unifiedStatus.events?.find((e) => e.active && !e.paused && !e.completed)
      : undefined;
    const uEv = liveDirRow ?? this.unifiedStatus?.events?.[0];
    const isRace = liveDirRow ? !liveDirRow.isPractice : this.opMode === "race";
    const callsign =
      (isRace ? this.raceEventInfo?.myCallsign : this.pracEventInfo?.myCallsign) ||
      this.unifiedStatus?.myCallsign ||
      tx("Pilot");

    const unifiedHasLive = Boolean(
      liveDirRow ||
        (this.unifiedStatus?.hasActiveEvent && (!uEv || (uEv.active && !uEv.paused && !uEv.completed)))
    );
    const isLive = isRace
      ? Boolean(this.raceEventInfo ? this.raceEventInfo.raceLive : uEv?.active ?? unifiedHasLive)
      : Boolean(this.pracEventInfo ? this.pracEventInfo.running : uEv?.active ?? unifiedHasLive);
    const isPaused = isRace
      ? Boolean(this.raceEventInfo ? this.raceEventInfo.racePaused : uEv?.paused)
      : Boolean(this.pracEventInfo ? this.pracEventInfo.paused : uEv?.paused);

    // Pilots can only join an event that is actively running right now — if all events are paused,
    // stopped, unstarted, or completed, show "No active event" and wait for the Director to start one.
    const rawHas = isRace
      ? Boolean(this.raceEventInfo?.hasRace ?? unifiedHasLive)
      : Boolean(this.pracEventInfo?.hasSession ?? unifiedHasLive);
    const hasEvent =
      (this.unifiedStatus ? unifiedHasLive : true) && rawHas && isLive && !isPaused;

    const eventName = !hasEvent
      ? tx("No active event")
      : isRace
        ? this.raceEventInfo?.eventName || uEv?.name || tx("Race")
        : this.pracEventInfo?.sessionName || uEv?.name || tx("Practice");

    const metaLine = !hasEvent
      ? tx("Wait for the Director to start a race or practice.")
      : isRace
        ? tx("{stage} · {pilots} pilots · {heats} heats", {
            stage:
              this.raceEventInfo?.stageTitle ||
              (this.raceEventInfo?.isOpenQual ? tx("Open Qualifier") : tx("Race")),
            pilots: this.raceEventInfo?.pilotCount ?? uEv?.pilotCount ?? 0,
            heats: this.raceEventInfo?.totalHeats ?? uEv?.metricCount ?? 0,
          })
        : tx("{pilots} pilots · {laps} laps", {
            pilots: this.pracEventInfo?.pilotCount ?? uEv?.pilotCount ?? 0,
            laps: this.pracEventInfo?.totalLaps ?? uEv?.metricCount ?? 0,
          });

    return {
      isRace,
      hasEvent,
      isLive,
      isPaused,
      eventName,
      callsign,
      metaLine,
    };
  }

  private renderOnboardingScreen(): string {
    if (this.screen === "resume") {
      return this.renderResumeScreen();
    }
    if (this.screen === "uid_entry") {
      return this.renderUidEntryScreen();
    }
    if (this.screen === "profile_confirm") {
      return this.renderProfileConfirmScreen();
    }
    if (this.screen === "pick_pilot") {
      return this.renderPickPilotScreen();
    }
    if (this.screen === "create_pilot") {
      return this.renderCreatePilotScreen();
    }
    return this.renderEventJoinConfirmScreen();
  }

  private renderResumeScreen(): string {
    // Mirrors EdgeTX Lua `boot_color.lua:1158-1290` ("Resuming Session"):
    // Status check rows (`SlapRF server`, `Pilot profile`, `Active event`) + `Resume` | `Full setup` buttons!
    const serverReady = this.connectedOk && this.unifiedStatus !== null;
    const ev = this.resolveActiveEventSummary();
    const profileOk = serverReady && this.uidBound && Boolean(this.unifiedStatus?.myCallsign);
    const profileFailed = serverReady && !this.uidBound;
    const eventOk = profileOk && ev.hasEvent;
    const eventFailed = profileOk && !ev.hasEvent;
    const allReady = serverReady && profileOk && eventOk;

    const hostLabel =
      (typeof window !== "undefined" && window.location.host) || tx("Connected");

    const renderRow = (
      title: string,
      valueText: string,
      state: "ok" | "wait" | "fail",
      isCallsign = false
    ): string => {
      const dotCls =
        state === "ok" ? "dot is-live" : state === "fail" ? "dot" : "dot is-hollow";
      const dotCol =
        state === "ok"
          ? "var(--good)"
          : state === "fail"
            ? "var(--warn)"
            : "var(--text-3)";
      return `
        <div class="fly-resume-row">
          <div class="fly-resume-left">
            <span class="${dotCls}" style="--c:${dotCol}"></span>
            <span class="fly-resume-title">${esc(title)}</span>
          </div>
          <span class="fly-resume-val ${state === "ok" ? "is-ok" : ""}" ${
            isCallsign ? "data-callsign" : ""
          }>${esc(valueText)}</span>
        </div>
      `;
    };

    let actionsHtml = "";
    if (allReady) {
      actionsHtml = `
        <div class="fly-lua-action-bar">
          <button
            type="button"
            class="btn btn-armed fly-lua-btn"
            data-fly-resume-go
            data-testid="fly-resume-btn"
          >
            ${icons.arrowRight(15)}
            <span>${esc(tx("Resume"))}</span>
          </button>
          <button
            type="button"
            class="btn fly-lua-btn-sec"
            data-fly-resume-wizard
            data-testid="fly-resume-wizard-btn"
          >
            ${icons.steps(15)}
            <span>${esc(tx("Full setup"))}</span>
          </button>
        </div>
      `;
    } else if (profileFailed) {
      actionsHtml = this.isSelfClaimLocked()
        ? `
        <div class="fly-lua-action-bar">
          <button
            type="button"
            class="btn btn-armed fly-lua-btn"
            data-fly-resume-uid
            data-testid="fly-resume-profile-btn"
          >
            ${icons.swap(15)}
            <span>${esc(this.isAuthEnabled() ? tx("Sign in") : tx("Change binding phrase"))}</span>
          </button>
        </div>
      `
        : `
        <div class="fly-lua-action-bar">
          <button
            type="button"
            class="btn btn-armed fly-lua-btn"
            data-fly-resume-profile
            data-testid="fly-resume-profile-btn"
          >
            ${icons.swap(15)}
            <span>${esc(tx("Choose profile"))}</span>
          </button>
          <button
            type="button"
            class="btn fly-lua-btn-sec"
            data-fly-resume-uid
          >
            ${icons.steps(15)}
            <span>${esc(tx("Change UID"))}</span>
          </button>
        </div>
      `;
    } else if (eventFailed) {
      actionsHtml = `
        <div class="fly-lua-action-bar">
          <button
            type="button"
            class="btn btn-armed fly-lua-btn"
            data-fly-resume-event
            data-testid="fly-resume-event-btn"
          >
            ${icons.wavingFlag(15)}
            <span>${esc(tx("Event status"))}</span>
          </button>
          <button
            type="button"
            class="btn fly-lua-btn-sec"
            data-fly-resume-wizard
          >
            ${icons.steps(15)}
            <span>${esc(tx("Full setup"))}</span>
          </button>
        </div>
      `;
    } else {
      actionsHtml = `
        <div class="fly-lua-action-bar">
          <button type="button" class="btn fly-lua-btn" disabled>
            ${icons.arrowRight(15)}
            <span>${esc(tx("Resume"))}</span>
          </button>
          <button
            type="button"
            class="btn fly-lua-btn-sec"
            data-fly-resume-wizard
            data-testid="fly-resume-wizard-btn"
          >
            ${icons.steps(15)}
            <span>${esc(tx("Full setup"))}</span>
          </button>
        </div>
      `;
    }

    return `
      <div class="fly-panel-pair" data-testid="fly-resume-layout">
        <section class="card card-flush fly-card" data-testid="fly-resume-card">
          <div class="fly-resume-list">
            ${renderRow(
              tx("SlapRF server"),
              serverReady ? hostLabel : tx("Connecting..."),
              serverReady ? "ok" : "wait"
            )}
            ${renderRow(
              tx("Pilot profile"),
              profileOk
                ? ev.callsign
                : profileFailed
                  ? tx("Not signed in")
                  : tx("Verifying..."),
              profileOk ? "ok" : profileFailed ? "fail" : "wait",
              profileOk
            )}
            ${renderRow(
              tx("Active event"),
              eventOk
                ? ev.eventName
                : eventFailed
                  ? tx("No active event")
                  : tx("Checking..."),
              eventOk ? "ok" : eventFailed ? "fail" : "wait"
            )}
          </div>
        </section>
        ${actionsHtml}
      </div>
    `;
  }

  private isAuthEnabled(): boolean {
    return Boolean(
      this.client.isAuthEnabled() ||
        this.unifiedStatus?.authEnabled ||
        this.profileFrame?.authEnabled
    );
  }

  private isSelfClaimLocked(): boolean {
    return Boolean(
      this.isAuthEnabled() ||
        !this.client.isSelfClaimAllowed() ||
        this.unifiedStatus?.selfClaimLocked ||
        this.profileFrame?.selfClaimLocked
    );
  }

  private renderUidEntryScreen(): string {
    // Mirrors EdgeTX Lua `boot_color.lua:1429` (`Set your ExpressLRS UID`):
    // Uses `type="text"` + `.is-masked-key` inside a `<div>` (never `<form>` or `type="password"`)
    // so mobile browsers never show a "Save password?" prompt, while storing the phrase in `localStorage`.
    const authOn = this.isAuthEnabled();
    const resolvedUid = resolveValidPilotUid(this.phraseInput);
    const hasPhrase = this.phraseInput.length > 0;
    const uidPreview = !resolvedUid
      ? "--"
      : this.phraseRevealed
        ? formatElrsUidColon(resolvedUid)
        : "••••••••••••";

    return `
      <section class="card fly-card fly-hero-stripe-card" style="--stripe:var(--accent)" data-testid="fly-signin-card">
        <div class="fly-card-body fly-uid-entry-body">
          <div class="fly-uid-copy-col">
            <div class="fly-hero-kicker-row">
              <span class="fly-hero-kicker">${esc(
                authOn ? tx("Pilot sign in") : tx("First-time setup")
              )}</span>
            </div>
            <div class="fly-onboard-heading">${esc(
              authOn ? tx("Sign in with ExpressLRS") : tx("Sign in to SlapRF")
            )}</div>
            <p class="fly-muted-copy">${esc(
              authOn
                ? tx("Enter your ExpressLRS binding phrase.")
                : tx(
                    "Enter your ExpressLRS binding phrase so SlapRF can find your pilot profile. Non-ELRS pilots can use any 6+ character personal passphrase."
                  )
            )}</p>
          </div>
          <div class="fly-stack-sm fly-uid-form-col" role="group" aria-label="${esc(
            tx("Pilot sign in")
          )}">
            <div class="field">
              <label for="fly-phrase-input">${esc(
                tx("ELRS binding phrase or UID")
              )}</label>
              <div
                class="flasher-pass-wrap ai-key-pass-wrap ${
                  hasPhrase ? "has-clear has-two-actions" : ""
                }"
                data-fly-phrase-wrap
              >
                <input
                  id="fly-phrase-input"
                  type="text"
                  inputmode="text"
                  class="input flasher-pass-input mono ${
                    this.phraseRevealed ? "" : "is-masked-key"
                  }"
                  data-testid="fly-phrase-input"
                  autocomplete="off"
                  autocorrect="off"
                  autocapitalize="none"
                  spellcheck="false"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                  placeholder="${esc(tx("6+ chars or UID"))}"
                  value="${esc(this.phraseInput)}"
                />
                <div class="ai-key-inline-actions">
                  <button
                    type="button"
                    class="ai-key-inline-btn ai-key-clear-btn"
                    data-fly-phrase-clear
                    aria-label="${esc(tx("Clear binding phrase"))}"
                    ${hasPhrase ? "" : "hidden"}
                  >${icons.close(16)}</button>
                  <button
                    type="button"
                    class="ai-key-inline-btn"
                    data-fly-phrase-eye
                    data-testid="fly-phrase-eye"
                    aria-label="${esc(
                      this.phraseRevealed ? tx("Hide binding phrase") : tx("Show binding phrase")
                    )}"
                  >${this.phraseRevealed ? icons.eyeOff(17) : icons.eye(17)}</button>
                </div>
              </div>
              <div class="fly-field-hint">
                <span class="mono fly-uid-preview" data-fly-uid-preview>${esc(uidPreview)}</span>
              </div>
            </div>
            <div class="fly-lua-action-bar">
              <button
                type="button"
                class="btn btn-armed fly-lua-btn"
                data-testid="fly-signin-submit"
              >
                ${icons.check(15)}
                <span>${esc(authOn ? tx("Sign in") : tx("Continue"))}</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  private renderProfileConfirmScreen(): string {
    // Mirrors EdgeTX Lua `boot_color.lua:1475-1536` (Step 2):
    // - Step 2a (`uidBound`): `Continue as <Callsign>` | `Not me` (or only `Continue as <Callsign>` when Authentication is ON)
    // - Step 2b (`!uidBound`): `No pilot profile linked yet` -> `Create profile` | `Find existing`
    //   (or `No matching pilot profile` -> `Change binding phrase` when Authentication is ON / self-claim is OFF)
    if (!this.unifiedStatus) {
      return `
        <section class="card fly-card">
          <div class="empty">${esc(tx("Looking up pilot profile..."))}</div>
        </section>
      `;
    }

    const authOn = this.isAuthEnabled();
    const selfClaimLocked = this.isSelfClaimLocked();
    const staged = !selfClaimLocked ? this.stagedClaimPilot : null;
    const serverCallsign =
      this.unifiedStatus.myCallsign ||
      this.pracMyLaps?.fullCallsign ||
      this.raceMain?.myCallsign ||
      "";
    const callsign = staged ? staged.callsign : serverCallsign;
    const mySlot = staged ? staged.slotIndex : this.unifiedStatus.mySlot || 1;
    const stripeColor = staged
      ? pilotSlotColor(mySlot)
      : this.unifiedStatus.myColorHex || pilotSlotColor(mySlot);

    if (staged || (this.uidBound && callsign)) {
      const isStagedNew =
        Boolean(staged) && (!this.uidBound || staged!.slotIndex !== this.unifiedStatus.mySlot);
      return `
        <div class="fly-panel-pair">
          <section
            class="card fly-card fly-hero-stripe-card"
            style="--stripe:${esc(stripeColor)}"
            data-testid="fly-profile-confirm-card"
          >
            <div class="fly-card-body">
              <div class="fly-hero-kicker-row">
                <span class="fly-hero-kicker">${esc(
                  isStagedNew
                    ? tx("Selected profile")
                    : authOn
                      ? tx("Signed in · Welcome back")
                      : tx("Profile paired · Welcome back")
                )}</span>
              </div>
              <div class="fly-onboard-heading" data-callsign>${esc(callsign)}</div>
              <p class="fly-muted-copy">${esc(
                tx("Confirm your pilot profile to continue to the event.")
              )}</p>
            </div>
          </section>
          <div class="fly-lua-action-bar">
            <button
              type="button"
              class="btn btn-armed fly-lua-btn"
              data-fly-confirm-profile
              data-testid="fly-continue-as-btn"
            >
              ${icons.check(15)}
              <span>${esc(tx("Sign in as {callsign}", { callsign }))}</span>
            </button>
            <button
              type="button"
              class="btn fly-lua-btn-sec"
              data-fly-not-me
              data-testid="fly-not-me-btn"
            >
              ${icons.swap(15)}
              <span>${esc(tx("Not me"))}</span>
            </button>
          </div>
        </div>
      `;
    }

    if (selfClaimLocked) {
      return `
        <div class="fly-panel-pair">
          <section
            class="card fly-card fly-hero-stripe-card"
            style="--stripe:var(--border-strong)"
            data-testid="fly-auth-locked-card"
          >
            <div class="fly-card-body">
              <div class="fly-hero-kicker-row">
                <span class="fly-hero-kicker">${esc(tx("Profile not found"))}</span>
              </div>
              <div class="fly-onboard-heading">${esc(tx("Pilot profile not in SlapRF yet"))}</div>
              <p class="fly-muted-copy">${esc(
                tx(
                  "Your pilot profile does not exist in SlapRF yet. Ask the admin to add your profile with your ExpressLRS binding phrase."
                )
              )}</p>
            </div>
          </section>
          <div class="fly-lua-action-bar">
            <button
              type="button"
              class="btn btn-armed fly-lua-btn"
              data-fly-retry-signin
              data-testid="fly-retry-signin-btn"
            >
              ${icons.check(15)}
              <span>${esc(tx("Sign in"))}</span>
            </button>
            <button
              type="button"
              class="btn fly-lua-btn-sec"
              data-fly-switch-uid
              data-testid="fly-change-phrase-btn"
            >
              ${icons.swap(15)}
              <span>${esc(tx("Change binding phrase"))}</span>
            </button>
          </div>
        </div>
      `;
    }

    return this.renderPickPilotScreen();
  }

  private renderClaimCreateSlotHtml(): string {
    const trimmed = this.claimSearchQuery.trim();
    if (!trimmed || this.findExactClaimPilot(trimmed)) {
      return "";
    }
    return `
      <div class="fly-claim-create-bar">
        <button
          type="button"
          class="btn btn-armed fly-lua-btn fly-claim-create-btn"
          data-fly-inline-create
          data-testid="fly-create-submit"
        >
          ${icons.plus(15)}
          <span>${esc(tx('Create new profile "{callsign}"', { callsign: trimmed }))}</span>
        </button>
      </div>
    `;
  }

  private renderClaimSubheadHtml(rows: ClaimPilotRow[]): string {
    const label =
      rows.length > 0
        ? tx("Existing profiles on server (tap to claim)")
        : tx("No matching existing profile");
    return `
      <span>${esc(label)}</span>
      <span class="mono">${rows.length}</span>
    `;
  }

  private renderClaimRosterRowsHtml(rows: ClaimPilotRow[]): string {
    const renderClaimRow = (r: ClaimPilotRow): string => {
      const chTag = formatBandCh(r.band, r.ch);
      const cs = r.callsign || `Pilot ${r.slotIndex}`;
      return `
        <button
          type="button"
          class="fly-list-row fly-list-row-btn"
          data-fly-stage-slot="${r.slotIndex}"
          data-fly-stage-callsign="${esc(cs)}"
          data-testid="fly-claim-row-${r.slotIndex}"
        >
          <div class="fly-row-main">
            <span class="fly-pilot-color-dot" style="background:${esc(
              pilotSlotColor(r.slotIndex)
            )}"></span>
            <span class="fly-row-title" data-callsign>${esc(cs)}</span>
            <span class="fly-row-meta">
              ${chTag ? `<span class="badge mono">${esc(chTag)}</span>` : ""}
              ${
                r.hasElrsUid
                  ? `<span class="fly-row-ico" aria-label="${esc(
                      tx("Paired to an ExpressLRS UID")
                    )}">${icons.lock(13)}</span>`
                  : ""
              }
            </span>
          </div>
          <span class="fly-row-chevron" aria-hidden="true">${icons.chevronRight(15)}</span>
        </button>
      `;
    };

    const trimmed = this.claimSearchQuery.trim();
    if (rows.length === 0) {
      return `<div class="empty">${esc(
        trimmed
          ? tx('Tap Create new profile "{callsign}" above to continue.', { callsign: trimmed })
          : tx("Type your callsign above to create your pilot profile.")
      )}</div>`;
    }
    return `<div class="fly-list">${rows.map(renderClaimRow).join("")}</div>`;
  }

  private syncClaimRosterSlotsInPlace(): void {
    const card = this.root.querySelector<HTMLElement>("[data-testid='fly-claim-roster-card']");
    if (!card) return;
    const filteredRows = this.getFilteredClaimRows();
    const wrap = card.querySelector<HTMLElement>(".flasher-pass-wrap");
    if (wrap) {
      wrap.classList.toggle("has-clear", Boolean(this.claimSearchQuery));
    }
    const createSlot = card.querySelector<HTMLElement>("[data-fly-claim-create-slot]");
    if (createSlot) {
      createSlot.innerHTML = this.renderClaimCreateSlotHtml();
    }
    const subhead = card.querySelector<HTMLElement>("[data-fly-claim-subhead]");
    if (subhead) {
      subhead.innerHTML = this.renderClaimSubheadHtml(filteredRows);
    }
    const scrollBody = card.querySelector<HTMLElement>('[data-fly-scroll="claim-roster"]');
    if (scrollBody) {
      scrollBody.innerHTML = this.renderClaimRosterRowsHtml(filteredRows);
    }
    const pill = this.root.querySelector<HTMLElement>("[data-testid='fly-status-pill']");
    if (pill && this.isShowingUnifiedProfileChooser()) {
      pill.textContent = String(filteredRows.length);
    }
  }

  private renderPickPilotScreen(): string {
    // Unified Option A Search-or-Create screen:
    // - Typing filters existing profiles live and surfaces `+ Create new profile "<callsign>"` when no exact match exists
    // - Creating a new callsign advances straight to `Join practice / race`
    // - Tapping an existing row stages that pilot and confirms on `Sign in as <Callsign>` | `Not me`
    const filteredRows = this.getFilteredClaimRows();

    return `
      <section class="card card-flush fly-card fly-bounded-card" data-testid="fly-claim-roster-card">
        <div class="fly-filter-bar fly-claim-unified-head">
          <label class="fly-claim-input-label" for="fly-claim-search">${esc(
            tx("Enter new callsign or pick existing")
          )}</label>
          <div class="flasher-pass-wrap ai-key-pass-wrap ${
            this.claimSearchQuery ? "has-clear" : ""
          }">
            <input
              id="fly-claim-search"
              type="text"
              class="input"
              maxlength="16"
              autocomplete="off"
              autocorrect="off"
              spellcheck="false"
              data-testid="fly-claim-search"
              placeholder="${esc(tx("Search or type your callsign..."))}"
              value="${esc(this.claimSearchQuery)}"
            />
            <div class="ai-key-inline-actions">
              <button
                type="button"
                class="ai-key-inline-btn ai-key-clear-btn"
                data-fly-claim-clear-search
                aria-label="${esc(tx("Clear search"))}"
                ${this.claimSearchQuery ? "" : "hidden"}
              >${icons.close(15)}</button>
            </div>
          </div>
        </div>
        <div class="fly-claim-create-slot" data-fly-claim-create-slot>${this.renderClaimCreateSlotHtml()}</div>
        <div class="fly-claim-subhead" data-fly-claim-subhead>${this.renderClaimSubheadHtml(
          filteredRows
        )}</div>
        <div class="fly-scroll-body" data-fly-scroll="claim-roster">
          ${this.renderClaimRosterRowsHtml(filteredRows)}
        </div>
      </section>
    `;
  }

  private renderCreatePilotScreen(): string {
    return `
      <section class="card fly-card" data-testid="fly-create-pilot-card">
        <div class="fly-card-body">
          <div class="fly-create-fields">
            <div class="field">
              <label for="fly-create-callsign">${esc(tx("Callsign"))}</label>
              <input
                id="fly-create-callsign"
                type="text"
                class="input"
                maxlength="16"
                autocomplete="off"
                autocorrect="off"
                spellcheck="false"
                data-testid="fly-create-callsign"
                placeholder="${esc(tx("Type your callsign"))}"
                value="${esc(this.createCallsign)}"
              />
            </div>
          </div>
          <div class="fly-lua-action-bar">
            <button
              type="button"
              class="btn btn-armed fly-lua-btn"
              data-testid="fly-create-submit"
            >
              ${icons.plus(15)}
              <span>${esc(tx("Create profile"))}</span>
            </button>
          </div>
        </div>
      </section>
    `;
  }

  private renderEventJoinConfirmScreen(): string {
    // Mirrors EdgeTX Lua `boot_color.lua:1584-1620` (Step 3):
    // Pure event confirmation (`Join practice` / `Join race`) or waiting state (`No active event` + `Refresh`),
    // with ZERO "Not me" button!
    const ev = this.resolveActiveEventSummary();

    const stripeColor = !ev.hasEvent
      ? "var(--text-3)"
      : ev.isLive
        ? "var(--good)"
        : ev.isPaused
          ? "#a5b4fc"
          : "var(--accent)";
    const kicker = !ev.hasEvent
      ? tx("Waiting for event")
      : ev.isRace
        ? tx("Active race on server")
        : tx("Active practice on server");

    const actionBtnHtml = ev.hasEvent
      ? `
        <button
          type="button"
          class="btn btn-armed fly-lua-btn"
          data-fly-join-event
          data-testid="fly-join-event-btn"
        >
          ${icons.check(15)}
          <span>${esc(ev.isRace ? tx("Join race") : tx("Join practice"))}</span>
        </button>
      `
      : `
        <button
          type="button"
          class="btn btn-armed fly-lua-btn"
          data-fly-refresh-event
          data-testid="fly-refresh-event-btn"
        >
          ${icons.reset(15)}
          <span>${esc(tx("Refresh"))}</span>
        </button>
      `;

    return `
      <div class="fly-panel-pair">
        <section class="card fly-card fly-hero-stripe-card" style="--stripe:${stripeColor}" data-testid="fly-join-event-card">
          <div class="fly-card-body">
            <div class="fly-hero-kicker-row">
              <span class="fly-hero-kicker">${esc(kicker)}</span>
            </div>
            <div class="fly-onboard-heading">${esc(ev.eventName)}</div>
            <div class="fly-muted-copy">${esc(ev.metaLine)}</div>
            <div class="fly-signed-as-line">
              ${esc(tx("Signed in as {callsign}", { callsign: ev.callsign }))}
            </div>
          </div>
        </section>
        <div class="fly-lua-action-bar">
          ${actionBtnHtml}
        </div>
      </div>
    `;
  }

  private renderPracticeMainTab(): string {
    // Mirrors EdgeTX Lua `pp_color.lua` `tab == 1` (`My Practice`):
    // 1. Hero box (left status bar, Last Lap + inline recent 3 laps on left, Channel + MHz + track state on right)
    // 2. 3-column stat row (`Personal best`, `Best 3-consec`, `Avg lap`)
    // 3. 2 side-by-side primary buttons (`Sync VTX (R4)` + `Release R4`, or `Sync VTX` disabled + `Pick channel`)
    const pm = this.pracMyLaps;
    const chTag = pm?.onTrack ? formatBandCh(pm.myBand, pm.myCh) : "";
    const mhz = pm?.onTrack ? bandChFrequencyMhz(pm.myBand, pm.myCh) : 0;
    const collisionNow = Boolean(pm?.isAirborne && pm?.coPilotArmed);

    let stripeColor = "var(--border-strong)";
    let trackLine = tx("In pits (muted)");
    let trackToneCls = "is-muted";
    if (collisionNow) {
      stripeColor = "var(--warn)";
      trackLine = tx("Co-pilot in air");
      trackToneCls = "is-warn";
    } else if (pm?.isAirborne && chTag) {
      stripeColor = "var(--good)";
      trackLine = tx("Armed · tracking you");
      trackToneCls = "is-good";
    } else if (pm?.coPilotArmed) {
      stripeColor = "#a5b4fc";
      trackLine = tx("Shared · co-pilot flying");
      trackToneCls = "is-paused";
    } else if (chTag && pm?.isShared) {
      stripeColor = "var(--text-2)";
      trackLine = tx("Shared · ready to fly");
      trackToneCls = "";
    } else if (chTag) {
      stripeColor = "var(--good)";
      trackLine = tx("On track");
      trackToneCls = "is-good";
    }

    const lapsCount = pm?.validLapCount ?? pm?.lapsCompleted ?? 0;
    const lastLapHeader =
      lapsCount > 0
        ? `${tx("Last lap")} · ${tx("{count} laps", { count: lapsCount })}`
        : `${tx("Last lap")} · --`;

    const actionButtonsHtml = chTag
      ? `
        <button
          type="button"
          class="btn btn-armed fly-lua-btn"
          data-fly-sync-vtx
          data-testid="fly-prac-sync-vtx"
        >
          ${icons.radioWaves(15)}
          <span>${esc(tx("Sync VTX ({channel})", { channel: chTag }))}</span>
        </button>
        <button
          type="button"
          class="btn fly-lua-btn"
          data-fly-toggle-pit
          data-testid="fly-toggle-pit"
        >
          ${icons.pause(15)}
          <span>${esc(tx("Release {channel}", { channel: chTag }))}</span>
        </button>
      `
      : `
        <button type="button" class="btn fly-lua-btn" disabled>
          ${icons.radioWaves(15)}
          <span>${esc(tx("Sync VTX"))}</span>
        </button>
        <button
          type="button"
          class="btn btn-armed fly-lua-btn"
          data-fly-open-channels
          data-testid="fly-pick-vtx-btn"
        >
          ${icons.plus(15)}
          <span>${esc(tx("Pick channel"))}</span>
        </button>
      `;

    const sharedPhoneArmHtml =
      chTag && pm?.isShared
        ? `
        <section class="card fly-card">
          <div class="fly-card-body fly-shared-arm-bar">
            <div>
              <div class="fly-pref-title">${esc(tx("Shared channel lap tracking"))}</div>
              <div class="fly-pref-sub">${esc(
                tx("Flying without an ELRS radio link? Claim active flight while airborne.")
              )}</div>
            </div>
            <button
              type="button"
              class="btn btn-sm ${pm.isAirborne ? "btn-armed" : ""}"
              data-fly-toggle-airborne
              data-testid="fly-toggle-airborne"
            >
              ${pm.isAirborne ? icons.pause(13) : icons.play(13)}
              <span>${esc(pm.isAirborne ? tx("Mark landed") : tx("Mark flying"))}</span>
            </button>
          </div>
        </section>
      `
        : "";

    const sparkHtml = this.buildPracticeSparklineHtml();

    return `
      <div class="fly-split-view fly-prac-split" data-testid="fly-prac-split">
        <div class="fly-split-primary">
          <section
            class="card fly-card fly-hero-stripe-card ${collisionNow ? "is-hazard" : ""}"
            style="--stripe:${stripeColor}"
            data-testid="fly-prac-main-card"
          >
            <div class="fly-card-body fly-prac-hero-grid">
              <div class="fly-prac-hero-left">
                <div class="fly-hero-label">${esc(lastLapHeader)}</div>
                <div class="fly-hero-time-row">
                  <div class="fly-hero-time mono" data-testid="fly-prac-last-lap">${esc(
                    formatLuaCs(pm?.lastLapCs ?? 0)
                  )}</div>
                  ${sparkHtml}
                </div>
              </div>
              <div class="fly-prac-hero-right">
                <div class="fly-vtx-readout mono">
                  <span>${esc(chTag || "--")}</span>
                  ${mhz ? `<span class="fly-vtx-mhz">${mhz}</span>` : ""}
                </div>
                <div class="fly-track-state ${trackToneCls}">${esc(trackLine)}</div>
              </div>
            </div>
          </section>

          <div class="stat-row fly-stat-grid-3">
            <div class="stat">
              <div class="stat-label">${esc(tx("Personal best"))}</div>
              <div class="stat-value mono">${esc(formatLuaCs(pm?.bestLapCs ?? 0))}</div>
            </div>
            <div class="stat">
              <div class="stat-label">${esc(tx("Best 3-consec"))}</div>
              <div class="stat-value mono">${esc(formatLuaCs(pm?.best3ConsecCs ?? 0))}</div>
            </div>
            <div class="stat">
              <div class="stat-label">${esc(tx("Avg lap"))}</div>
              <div class="stat-value mono">${esc(formatLuaCs(pm?.avgLapCs ?? 0))}</div>
            </div>
          </div>

          <div class="fly-lua-action-bar">
            ${actionButtonsHtml}
          </div>

          ${sharedPhoneArmHtml}
        </div>
        <div class="fly-split-secondary">
          ${this.renderPracticeRecentLapsCard(chTag)}
        </div>
      </div>
    `;
  }

  private buildPracticeSparklineHtml(): string {
    const pm = this.pracMyLaps;
    const sourceRows: Array<{ lapCs: number; invalidated: boolean }> =
      this.pracHistRows.length > this.pracRecentRows.length
        ? this.pracHistRows
        : this.pracRecentRows.length > 0
          ? this.pracRecentRows
          : (pm?.recentValidLaps ?? []).map((l) => ({
              lapCs: l.lapCs,
              invalidated: false,
            }));
    // `sourceRows` is ordered newest-first (`index 0` = last lap); collect up to 10 valid laps
    // and reverse into chronological left-to-right order so the rightmost dot marks the last lap.
    const validNewestFirstSec: number[] = [];
    for (const row of sourceRows) {
      if (!row || row.invalidated || !(row.lapCs > 0) || row.lapCs >= 65530) continue;
      validNewestFirstSec.push(row.lapCs / 100);
      if (validNewestFirstSec.length >= 10) break;
    }
    if (validNewestFirstSec.length < 2) return "";
    const chronologicalSec = validNewestFirstSec.reverse();
    const sparkColor = adaptColorForTheme(this.resolveMyPilotColor());
    return `<div
      class="fly-prac-spark"
      style="color:${esc(sparkColor)}"
      aria-label="${esc(tx("Recent lap pace"))}"
      data-testid="fly-prac-sparkline"
    >${renderSparkline(chronologicalSec, 88, 28)}</div>`;
  }

  private renderPracticeRecentLapsCard(chTag: string): string {
    const pm = this.pracMyLaps;
    const bestCs = pm?.bestLapCs || this.pracHistPbCs || 0;
    const fallbackRows: PracHistLapRow[] =
      this.pracRecentRows.length === 0 && pm && pm.recentValidLaps.length > 0
        ? pm.recentValidLaps.map((l) => ({
            lapIdLo16: 0,
            lapNumber: l.lapNumber,
            invalidated: false,
            isPb: bestCs > 0 && l.lapCs === bestCs,
            lapCs: l.lapCs,
          }))
        : [];
    const rows = this.pracRecentRows.length > 0 ? this.pracRecentRows : fallbackRows;
    const totalCount =
      this.pracRecentTotal > 0 ? this.pracRecentTotal : rows.length;

    const emptyMsg = chTag
      ? tx("Cross the start gate on {channel} to record your first lap.", { channel: chTag })
      : tx("Pick a VTX channel to start tracking laps.");

    const bodyHtml =
      rows.length > 0
        ? this.renderPracticeLapRowsTableHtml(
            rows,
            0,
            totalCount,
            this.pracRecentSplits,
            this.pracRecentTimes,
            this.pracRecentSectorCount,
            bestCs,
            "fly-recent-lap",
            "fly-recent-delete-lap"
          )
        : `<div class="empty">${esc(emptyMsg)}</div>`;

    return `
      <section class="card card-flush fly-card fly-bounded-card" data-testid="fly-prac-recent-card">
        ${bodyHtml}
      </section>
    `;
  }

  private renderPracticeLapRowsTableHtml(
    rows: PracHistLapRow[],
    baseIdx: number,
    totalCount: number,
    splitsMap: Record<number, PracHistRowSplits>,
    timesMap: Record<number, number>,
    sectorCount: number,
    bestCs: number,
    rowTestIdPrefix: string,
    delTestIdPrefix: string
  ): string {
    const nSec = Math.min(4, sectorCount);
    const hasAnyClock = rows.some((_, idx) => (timesMap[baseIdx + idx] ?? 0) > 0);
    const clockHeaderHtml = hasAnyClock
      ? `<span class="fly-laps-col-clock">${esc(tx("Clock"))}</span>`
      : "";
    const secHeaders =
      nSec > 0
        ? Array.from(
            { length: nSec },
            (_, idx) => `<span class="fly-laps-col-sec mono">S${idx + 1}</span>`
          ).join("")
        : `<span class="fly-laps-col-delta">${esc(tx("Delta"))}</span>`;

    const theadCellsHtml = `
      <span class="fly-laps-col-num">${esc(tx("Lap"))}</span>
      ${clockHeaderHtml}
      ${secHeaders}
      <span class="fly-laps-col-time">${esc(tx("Time"))}</span>
      <span class="fly-laps-col-actions"></span>
    `;

    const renderLapRowHtml = (lap: PracHistLapRow, idx: number): string => {
      const absIdx = baseIdx + idx;
      const sp = splitsMap[absIdx];
      const epochSec = timesMap[absIdx];
      const isPbRow = lap.isPb && !lap.invalidated;
      const clockCellHtml = hasAnyClock
        ? `<span class="fly-laps-col-clock mono">${esc(formatLapWallClockSec(epochSec))}</span>`
        : "";

      let midCellsHtml = "";
      if (nSec > 0) {
        for (let si = 0; si < nSec; si++) {
          const sObj = sp?.sectors[si];
          const badgeCls =
            lap.invalidated || !sObj || sObj.cs <= 0
              ? "is-muted"
              : sObj.badge === 2
                ? "is-overall-best"
                : sObj.badge === 1
                  ? "is-pb"
                  : "";
          midCellsHtml += `<span class="fly-laps-col-sec mono ${badgeCls}">${esc(
            sObj && sObj.cs > 0 ? formatSplitNoUnit(sObj.cs) : "--"
          )}</span>`;
        }
      } else {
        let deltaTxt = "--";
        let deltaCls = "is-muted";
        if (isPbRow) {
          deltaTxt = "PB";
          deltaCls = "is-pb";
        } else if (!lap.invalidated && bestCs > 0 && lap.lapCs > 0) {
          const diff = (lap.lapCs - bestCs) / 100;
          deltaTxt = diff <= 0.005 ? "PB" : `+${diff.toFixed(2)}s`;
          deltaCls = diff <= 0.005 ? "is-pb" : "";
        }
        midCellsHtml = `<span class="fly-laps-col-delta mono ${deltaCls}">${esc(
          deltaTxt
        )}</span>`;
      }

      const breakSec = sp?.breakSec ?? 0;
      const hasBreakBelow =
        breakSec > 0 && absIdx + 1 < totalCount && idx < rows.length - 1;
      const breakHtml = hasBreakBelow
        ? renderZigzagDividerHtml(
            tx("Break {duration}", { duration: formatBreakDuration(breakSec) })
          )
        : "";

      const interactiveAttrs =
        lap.lapIdLo16 > 0
          ? `role="button"
            tabindex="0"
            aria-pressed="${lap.invalidated ? "true" : "false"}"
            aria-label="${esc(lap.invalidated ? tx("Restore lap") : tx("Scratch lap"))}"
            data-fly-scratch-lap="${lap.lapIdLo16}"`
          : "";

      return `
        <div
          class="fly-laps-row ${isPbRow ? "is-pb-row" : ""} ${
            lap.invalidated ? "is-scratched" : ""
          }"
          ${interactiveAttrs}
          data-hist-abs-idx="${absIdx}"
          data-testid="${esc(rowTestIdPrefix)}-${lap.lapNumber}"
        >
          <div class="fly-laps-col-num">
            <span class="mono">${lap.lapNumber}</span>
            ${isPbRow ? `<span class="badge badge-good fly-pb-tag">PB</span>` : ""}
          </div>
          ${clockCellHtml}
          ${midCellsHtml}
          <div class="fly-laps-col-time mono ${lap.invalidated ? "is-struck" : ""}">${esc(
            formatLuaCs(lap.lapCs)
          )}</div>
          <div class="fly-laps-col-actions">
            ${
              lap.invalidated && lap.lapIdLo16 > 0
                ? `<button
                    type="button"
                    class="btn btn-sm btn-icon btn-ghost"
                    data-fly-delete-lap="${lap.lapIdLo16}"
                    data-lap-num="${lap.lapNumber}"
                    data-testid="${esc(delTestIdPrefix)}-${lap.lapNumber}"
                    aria-label="${esc(tx("Delete lap"))}"
                  >${icons.trash(17)}</button>`
                : ""
            }
          </div>
        </div>
        ${breakHtml}
      `;
    };

    const rowsHtml = rows.map((lap, idx) => renderLapRowHtml(lap, idx)).join("");

    return `
      <div class="fly-laps-table" data-sec-cols="${nSec}">
        <div class="fly-laps-thead">
          ${theadCellsHtml}
        </div>
        <div class="fly-laps-tbody fly-scroll-body" data-fly-scroll="${esc(rowTestIdPrefix)}">
          ${rowsHtml}
        </div>
      </div>
    `;
  }

  private renderPracticeChannelsTab(): string {
    // Mirrors EdgeTX Lua `pp_color.lua` `tab == 2` (`Channels`) & Go `buildPracticeBandCells`:
    // Keeps every active pilot pinned to their actual band/channel across ALL bands without moving them,
    // and fills remaining open slots only with non-overlapping (>= 19 MHz separation) channels in `viewBand`.
    const b = this.pracViewBand;
    const isExactBand = Boolean(this.pracChannels && this.pracChannels.viewBand === b);
    const cells = isExactBand
      ? this.pracChannels!.cells
      : previewPracticeBandCells(this.pracChannels?.cells ?? [], b);
    const ownerNames = isExactBand ? this.pracChOwnerNames[b] || [] : [];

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

    const cardsHtml = Array.from({ length: 8 }, (_, idx) => {
      const cell = cells[idx];
      if (!cell || cell.ch <= 0) {
        return `<div class="fly-ch-slot-empty" aria-hidden="true" data-testid="fly-ch-slot-empty-${idx + 1}"></div>`;
      }
      const cBand = cell.band >= 1 && cell.band <= 6 ? cell.band : b;
      const cCh = cell.ch;
      const mhz = bandChFrequencyMhz(cBand, cCh);
      const code = `${BAND_LETTERS[cBand] || "R"}${cCh}`;
      if (!mhz) {
        return `<div class="fly-ch-slot-empty" aria-hidden="true" data-testid="fly-ch-slot-empty-${idx + 1}"></div>`;
      }
      const state = cell.state ?? "open";
      const owner =
        ownerNames[idx] ||
        (state !== "open" ? this.pracOwnerByBandCh[`${cBand}:${cCh}`] || "" : "") ||
        cell.whoShort ||
        "";
      const packed = packBandChByte(cBand, cCh);

      let cardCls = "is-open";
      let subText = "--";
      let actionKind = "claim";
      let liveDotHtml = "";

      if (cell.otherArmed) {
        cardCls = "is-in-air";
        subText = owner || tx("In air");
        actionKind = state === "mine" || state === "shared_mine" ? "release" : "share";
        liveDotHtml = `<span class="dot is-live" style="--c:var(--warn)"></span>`;
      } else if (state === "mine") {
        cardCls = "is-mine";
        subText = cell.meArmed ? tx("Flying") : tx("Release");
        actionKind = "release";
        liveDotHtml = `<span class="dot is-live" style="--c:var(--good)"></span>`;
      } else if (state === "shared_mine") {
        cardCls = "is-mine";
        subText = cell.meArmed
          ? tx("Flying")
          : owner
            ? `+ ${owner}`
            : tx("Shared");
        actionKind = "release";
        liveDotHtml = `<span class="dot is-live" style="--c:var(--good)"></span>`;
      } else if (state === "taken" || state === "crowded") {
        cardCls = "is-occupied";
        subText = owner || tx("In use");
        actionKind = "share";
      }

      return `
        <button
          type="button"
          class="fly-ch-card ${cardCls}"
          data-fly-claim-bandch="${packed}"
          data-ch-action="${actionKind}"
          data-ch-label="${esc(code)}"
          data-ch-owner="${esc(owner)}"
          data-testid="fly-pick-ch-${esc(code)}"
        >
          <div class="fly-ch-card-top">
            <span class="fly-ch-card-led">${liveDotHtml}</span>
            <span class="fly-ch-card-mhz mono">${mhz}</span>
          </div>
          <div class="fly-ch-card-code mono">${esc(code)}</div>
          <div class="fly-ch-card-sub" ${
            owner && subText.includes(owner) ? "data-callsign" : ""
          }>${esc(subText)}</div>
        </button>
      `;
    }).join("");

    return `
      <section class="card fly-card fly-bounded-card" data-testid="fly-prac-channels-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.radioWaves(14)}
            <strong>${esc(BAND_NAMES[b])}</strong>
            <span class="fly-panel-sub mono">${esc(bandRangeMhz(b))}</span>
          </div>
        </div>
        <div class="fly-picker-band-bar">
          <div class="segmented" role="tablist" aria-label="${esc(tx("VTX band"))}">${bandTabsHtml}</div>
        </div>
        <div class="fly-card-body fly-channels-body">
          <p class="fly-channels-hint">${esc(
            tx("Pick an open channel, share occupied, or tap yours to release.")
          )}</p>
          <div class="fly-ch-grid">
            ${cardsHtml}
          </div>
        </div>
      </section>
    `;
  }

  private renderPracticeHistoryTab(): string {
    // Mirrors EdgeTX Lua `ui_laps.lua` (`Laps`):
    // Pure continuous single-column scroll table with auto-swapping `Top` / `Clear all` + `Best 13.45s` header pills,
    // `Lap | Clock | S1..S4 or Delta | Time`, PB highlight, and zigzag `Break` dividers (no bottom pagination bar).
    const bestCs = this.pracHistPbCs || this.pracMyLaps?.bestLapCs || 0;
    const hasBest = this.pracHistPbLapIdx < 4095 && this.pracHistTotal > 0 && bestCs > 0;
    const visibleRows = this.pracHistRows.filter((r): r is PracHistLapRow => Boolean(r));

    const tableHtml =
      visibleRows.length === 0
        ? `<div class="empty">${esc(tx("No laps recorded yet."))}</div>`
        : this.renderPracticeLapRowsTableHtml(
            visibleRows,
            0,
            this.pracHistTotal,
            this.pracHistSplits,
            this.pracHistTimes,
            this.pracHistSectorCount,
            bestCs,
            "fly-hist-lap",
            "fly-delete-lap"
          );

    return `
      <section class="card card-flush fly-card fly-bounded-card" data-testid="fly-prac-hist-card">
        <div class="rc-panel-header fly-panel-head">
          <div class="fly-panel-title">
            ${icons.listOrdered(14)}
            <strong>${esc(tx("Laps"))}</strong>
          </div>
          <div class="fly-head-pills">
            ${
              hasBest
                ? `<button type="button" class="btn btn-sm fly-best-pill mono" data-fly-hist-best>${esc(
                    tx("Best {time}", { time: formatLuaCs(bestCs) })
                  )}</button>`
                : ""
            }
            <span class="fly-head-pill-slot" data-fly-hist-top-slot>${this.renderHistTopOrClearActionHtml()}</span>
          </div>
        </div>
        ${tableHtml}
      </section>
    `;
  }

  private resolveMyPilotColor(): string {
    const mySlot =
      this.raceMain?.mySlot ||
      this.pracMyLaps?.mySlot ||
      this.unifiedStatus?.mySlot ||
      this.profileFrame?.mySlot ||
      1;
    return this.unifiedStatus?.myColorHex || pilotSlotColor(mySlot);
  }

  private resolveRaceSeatColor(
    isMe: boolean,
    colorIndex: number | undefined,
    callsign: string,
    seatIdx0: number
  ): string {
    if (isMe) {
      return this.resolveMyPilotColor();
    }
    if (colorIndex && colorIndex > 0) {
      return pilotSlotColor(colorIndex);
    }
    const clean = callsign.trim().toLowerCase();
    if (clean && clean !== "--") {
      const fromStandings = this.standingsRows.find(
        (r) =>
          r.callsign.trim().toLowerCase() === clean ||
          (clean.length === 3 && r.callsign.trim().toLowerCase().startsWith(clean))
      );
      if (fromStandings && fromStandings.colorIndex > 0) {
        return pilotSlotColor(fromStandings.colorIndex);
      }
    }
    return pilotSlotColor(seatIdx0 + 1);
  }

  private renderRaceMainTab(): string {
    // Mirrors EdgeTX Lua `rp_color.lua` `tab == 1` (`My Race`) two-mode HUD:
    // Mode A (`inFlight || isCount`): Live Race / Countdown HUD + `Lap | Fastest lap | Best 3-consec` + status banner
    // Mode B (Staging / Review / Waiting): Hero Assignment Card with VTX tile + `Overall rank | Best 3-consec / Heat pos | Fastest lap` + 2 Lua action buttons
    const rm = this.raceMain;
    const eventTitle = this.raceEventInfo?.eventName || "";
    const chTag = (rm && formatBandCh(rm.myBand, rm.myCh)) || "--";
    const isOpenQual = this.isOpenQualRace();

    const isReview = Boolean(rm?.hasNextHeat && rm.heatsAway === 0 && rm.heatInReview);
    const isDone = Boolean(rm?.hasNextHeat && rm.heatsAway === 0 && rm.heatConfirmed);
    const isCount = Boolean(
      rm?.hasNextHeat &&
        rm.heatsAway === 0 &&
        rm.heatCountdown &&
        !isReview &&
        !isDone &&
        !rm.pilotFinished
    );
    const inFlight = Boolean(
      rm?.heatLive &&
        rm.hasNextHeat &&
        rm.heatsAway === 0 &&
        !rm.pilotFinished &&
        !isReview &&
        !isDone
    );
    const isUpNow = Boolean(
      rm?.hasNextHeat && rm.heatsAway === 0 && !isReview && !isDone && !rm.pilotFinished
    );
    const isUpNext = Boolean(rm?.hasNextHeat && rm.heatsAway === 1);

    const dispHeat = formatHeatDisplayLabel(rm?.heatLabel || "", isOpenQual);

    const lineupHtml =
      this.raceHeatSeats.length > 0
        ? `<section class="card card-flush fly-card fly-bounded-card" data-testid="fly-race-lineup-card">
            <div class="rc-panel-header fly-panel-head">
              <div class="fly-panel-title">
                ${icons.pilot(14)}
                <strong>${esc(tx("Heat lineup"))}</strong>
                ${dispHeat !== "--" ? `<span class="badge mono">${esc(dispHeat)}</span>` : ""}
              </div>
              ${eventTitle ? `<span class="fly-panel-sub">${esc(eventTitle)}</span>` : ""}
            </div>
            <div class="fly-list fly-scroll-body" data-fly-scroll="race-lineup">
              ${this.raceHeatSeats
                .map((seat, idx) => {
                  const myColor = this.resolveMyPilotColor();
                  const sTag = formatBandCh(seat.band, seat.ch) || `S${idx + 1}`;
                  const sMhz = bandChFrequencyMhz(seat.band, seat.ch);
                  const label =
                    seat.state === "occupied"
                      ? seat.label
                      : seat.state === "open"
                        ? tx("Open seat")
                        : seat.state === "tbd"
                          ? seat.label || tx("TBD")
                          : tx("Locked");
                  const hasBar = seat.isMe || seat.state === "occupied";
                  const barColor = this.resolveRaceSeatColor(
                    seat.isMe,
                    seat.colorIndex,
                    seat.label,
                    idx
                  );
                  return `
                    <div
                      class="fly-list-row ${seat.isMe ? "is-me-row" : ""}"
                      ${seat.isMe ? `style="--my-c:${esc(myColor)}"` : ""}
                    >
                      <div class="fly-row-main">
                        ${
                          hasBar
                            ? `<span class="fly-inline-pilot-bar" style="--bar-c:${esc(
                                barColor
                              )}" aria-hidden="true"></span>`
                            : `<span class="fly-inline-pilot-bar is-empty" aria-hidden="true"></span>`
                        }
                        <span class="badge mono">${esc(sTag)}${sMhz ? ` · ${sMhz}` : ""}</span>
                        <span class="fly-row-title ${
                          seat.state !== "occupied" && !seat.isMe ? "is-muted" : ""
                        }" ${seat.state === "occupied" ? "data-callsign" : ""}>${esc(label)}</span>
                      </div>
                      ${
                        seat.isMe
                          ? `<span class="badge fly-you-pilot-badge">${esc(tx("You"))}</span>`
                          : ""
                      }
                    </div>
                  `;
                })
                .join("")}
            </div>
          </section>`
        : "";

    if (inFlight || isCount) {
      const stripe = isCount ? "var(--accent)" : "var(--good)";
      const topLbl = `${isCount ? tx("Starting soon") : tx("Heat live")} · ${dispHeat}`;
      const bigReadout =
        rm && rm.lapsCompleted > 0 && rm.lastLapCs > 0
          ? formatLuaCs(rm.lastLapCs)
          : isCount
            ? rm && rm.clockRemainingSec > 0
              ? tx("In {sec}s", { sec: rm.clockRemainingSec })
              : tx("Get ready")
            : tx("Go");
      const posStr =
        rm && rm.heatPosition > 0
          ? `P${rm.heatPosition}/${Math.max(rm.heatPosition, rm.heatPilotCount || 0)}`
          : rm && rm.rank > 0
            ? `#${rm.rank}/${rm.standingsCount}`
            : chTag;
      const ovrPart =
        rm && rm.rank > 0 ? `#${rm.rank}/${rm.standingsCount}` : `VTX ${chTag}`;
      const clkPart =
        rm && rm.clockRemainingSec > 0
          ? isCount
            ? `${ovrPart} · T-${rm.clockRemainingSec}s`
            : `${ovrPart} · ${formatCountdownClock(rm.clockRemainingSec)}`
          : ovrPart;
      const lapProgress =
        rm && rm.targetLaps > 0
          ? `${rm.lapsCompleted} / ${rm.targetLaps}`
          : String(rm?.lapsCompleted ?? 0);

      return `
        <div class="fly-split-view fly-race-split ${lineupHtml ? "has-secondary" : "is-solo"}" data-testid="fly-race-split">
          <div class="fly-split-primary">
            <section
              class="card fly-card fly-hero-stripe-card"
              style="--stripe:${stripe}"
              data-testid="fly-race-main-card"
            >
              <div class="fly-card-body fly-prac-hero-grid">
                <div class="fly-prac-hero-left">
                  <div class="fly-hero-label">${esc(topLbl)}</div>
                  <div class="fly-hero-time mono" data-testid="fly-race-last-lap">${esc(
                    bigReadout
                  )}</div>
                </div>
                <div class="fly-prac-hero-right">
                  <div class="fly-vtx-readout mono">${esc(posStr)}</div>
                  <div class="fly-track-state is-good mono">${esc(clkPart)}</div>
                </div>
              </div>
            </section>

            <div class="fly-race-stats-actions">
              <div class="stat-row fly-stat-grid-3">
                <div class="stat">
                  <div class="stat-label">${esc(tx("Lap"))}</div>
                  <div class="stat-value mono">${esc(lapProgress)}</div>
                </div>
                <div class="stat">
                  <div class="stat-label">${esc(tx("Fastest lap"))}</div>
                  <div class="stat-value mono">${esc(formatLuaCs(rm?.bestLapCs ?? 0))}</div>
                </div>
                <div class="stat">
                  <div class="stat-label">${esc(tx("Best 3-consec"))}</div>
                  <div class="stat-value mono">${esc(formatLuaCs(rm?.metricCs ?? 0))}</div>
                </div>
              </div>

              <div class="fly-notice-banner" role="status">
                <span class="dot is-live" style="--c:${stripe}"></span>
                <div>
                  <strong>${esc(
                    isCount ? tx("Starting soon · Arm on pad") : tx("Heat in progress")
                  )}</strong>
                  <span>${esc(
                    isCount
                      ? tx("Wait for the start tone to launch.")
                      : tx("Live lap timing active on {channel}.", { channel: chTag })
                  )}</span>
                </div>
              </div>
            </div>
          </div>
          ${lineupHtml ? `<div class="fly-split-secondary">${lineupHtml}</div>` : ""}
        </div>
      `;
    }

    // Staging / Between-heats Hero Assignment Card (matches `rp_color.lua:2356-2456`)
    const isEstop = Boolean(rm?.emergencyStopped || rm?.alertType === RADIO_ALERT_ESTOP);
    const stripe = isEstop
      ? "var(--warn)"
      : isReview
        ? "#38bdf8"
        : isUpNow
          ? "var(--good)"
          : isUpNext
            ? "var(--accent)"
            : "var(--border-strong)";

    let heroSub = tx("Next heat assignment");
    if (isEstop) heroSub = tx("Emergency stop · Hold on pads");
    else if (isReview) heroSub = tx("Heat complete · In review");
    else if (isDone) heroSub = tx("Heat confirmed · Results final");
    else if (rm?.pilotFinished && rm.hasNextHeat && rm.heatsAway === 0) {
      heroSub = tx("Heat complete · Waiting for finishers");
    } else if (isUpNow) {
      heroSub = rm?.isReady
        ? tx("Up now · Staged on flight line")
        : tx("Up now · Plug in & ready up");
    } else if (isUpNext) {
      heroSub = tx("Up next · Head to flight line");
    } else if (!rm?.hasNextHeat && !isOpenQual && rm?.isEliminated) {
      heroSub = rm.isQualifierHeat ? tx("Qualifying complete") : tx("Race status");
    }

    let heroHead = isOpenQual
      ? rm?.isAway
        ? tx("Stepped away · tap Queue up to rejoin")
        : tx("Not queued · tap Queue up for the next heat")
      : rm?.isEliminated
        ? rm.isQualifierHeat
          ? tx("Below cutoff")
          : tx("Eliminated")
        : tx("Waiting for the Race Director to seat you");

    if (rm?.hasNextHeat) {
      const posSuffix = rm.heatPosition > 0 ? ` (P${rm.heatPosition})` : "";
      if (isReview) heroHead = `${tx("In review")}: ${dispHeat}${posSuffix}`;
      else if (isDone) heroHead = `${tx("Confirmed")}: ${dispHeat}${posSuffix}`;
      else if (rm.pilotFinished && rm.heatsAway === 0) {
        heroHead =
          rm.heatPosition > 0
            ? `${tx("Finished")} P${rm.heatPosition}: ${dispHeat}`
            : `${tx("Finished")}: ${dispHeat}`;
      } else if (isUpNow) heroHead = `${tx("Up now")}: ${dispHeat}`;
      else if (isUpNext) heroHead = `${tx("Up next")}: ${dispHeat}`;
      else if (rm.heatsAway < 255) {
        heroHead = tx("Up in {count} heats ({heat})", { count: rm.heatsAway, heat: dispHeat });
      }
    }

    const rankStr =
      rm && rm.rank > 0 && rm.standingsCount > 0 ? `#${rm.rank}/${rm.standingsCount}` : "--";
    const heatPosStr =
      rm && rm.heatPosition > 0
        ? `P${rm.heatPosition}/${Math.max(rm.heatPosition, rm.heatPilotCount || 0)}`
        : "--";
    const isQual = Boolean(rm?.isQualifierHeat || isOpenQual);

    let leftActionBtnHtml = "";
    if (isUpNow) {
      leftActionBtnHtml = `
        <button
          type="button"
          class="btn btn-armed fly-lua-btn ${rm?.isReady ? "is-ready-staged" : ""}"
          data-fly-toggle-ready
          data-testid="fly-race-ready-btn"
        >
          ${icons.check(15)}
          <span>${esc(rm?.isReady ? tx("Ready (staged)") : tx("Ready up"))}</span>
        </button>
      `;
    } else if (isOpenQual) {
      leftActionBtnHtml = rm?.holdsUpcomingSeat
        ? `
          <button
            type="button"
            class="btn btn-armed fly-lua-btn is-ready-staged"
            data-fly-toggle-ready
            data-testid="fly-race-join-btn"
          >
            ${icons.check(15)}
            <span>${esc(tx("Queued: {heat}", { heat: dispHeat }))}</span>
          </button>
        `
        : `
          <button
            type="button"
            class="btn btn-armed fly-lua-btn"
            data-fly-toggle-ready
            data-testid="fly-race-join-btn"
          >
            ${icons.check(15)}
            <span>${esc(tx("Queue up"))}</span>
          </button>
        `;
    } else {
      leftActionBtnHtml = `
        <button type="button" class="btn fly-lua-btn" disabled data-testid="fly-race-ready-btn">
          ${icons.check(15)}
          <span>${esc(tx("Ready up"))}</span>
        </button>
      `;
    }

    const canSyncVtx = Boolean(rm?.hasNextHeat && rm.heatsAway === 0 && chTag !== "--");
    const rightActionBtnHtml = `
      <button
        type="button"
        class="btn ${canSyncVtx ? "btn-armed" : ""} fly-lua-btn"
        data-fly-sync-vtx
        ${canSyncVtx ? "" : "disabled"}
      >
        ${icons.radioWaves(15)}
        <span>${esc(
          chTag !== "--" ? tx("Sync VTX ({channel})", { channel: chTag }) : tx("Sync VTX")
        )}</span>
      </button>
    `;

    return `
      <div class="fly-split-view fly-race-split ${lineupHtml ? "has-secondary" : "is-solo"}" data-testid="fly-race-split">
        <div class="fly-split-primary">
          ${
            isEstop
              ? `<div class="fly-notice-banner is-hazard" role="alert" data-testid="fly-estop-banner">
                  <span class="dot is-live" style="--c:var(--warn)"></span>
                  <div>
                    <strong>${esc(tx("Emergency stop"))}</strong>
                    <span>${esc(tx("Land and disarm immediately."))}</span>
                  </div>
                </div>`
              : ""
          }
          <section
            class="card fly-card fly-hero-stripe-card ${isEstop ? "is-hazard" : ""}"
            style="--stripe:${stripe}"
            data-testid="fly-race-main-card"
          >
            <div class="fly-card-body fly-race-hero-row">
              <div class="fly-race-hero-copy">
                <div class="fly-hero-kicker">${esc(heroSub)}</div>
                <div class="fly-race-hero-head">${esc(heroHead)}</div>
                ${
                  eventTitle
                    ? `<div class="fly-race-event-sub">${esc(eventTitle)}${
                        this.raceEventInfo?.stageTitle
                          ? ` · ${esc(this.raceEventInfo.stageTitle)}`
                          : ""
                      }</div>`
                    : ""
                }
              </div>
              <div class="fly-vtx-tile">
                <span class="fly-vtx-tile-lbl">VTX</span>
                <span class="fly-vtx-tile-val mono">${esc(chTag)}</span>
              </div>
            </div>
          </section>

          <div class="fly-race-stats-actions">
            <div class="stat-row fly-stat-grid-3">
              <div class="stat">
                <div class="stat-label">${esc(tx("Overall rank"))}</div>
                <div class="stat-value mono">${esc(rankStr)}</div>
              </div>
              <div class="stat">
                <div class="stat-label">${esc(
                  isQual ? tx("Best 3-consec") : tx("Heat pos")
                )}</div>
                <div class="stat-value mono">${esc(
                  isQual ? formatLuaCs(rm?.metricCs ?? 0) : heatPosStr
                )}</div>
              </div>
              <div class="stat">
                <div class="stat-label">${esc(tx("Fastest lap"))}</div>
                <div class="stat-value mono">${esc(formatLuaCs(rm?.bestLapCs ?? 0))}</div>
              </div>
            </div>

            <div class="fly-lua-action-bar">
              ${leftActionBtnHtml}
              ${rightActionBtnHtml}
            </div>
          </div>
        </div>
        ${lineupHtml ? `<div class="fly-split-secondary">${lineupHtml}</div>` : ""}
      </div>
    `;
  }

  private renderRaceBoardTab(isSchedule: boolean): string {
    // Mirrors EdgeTX Lua `rp_color.lua` `tab == 2` (`Queue`) and `tab == 5` (`Schedule`):
    // 5-column matrix (`Heat | R1 | R3 | R6 | R8`) + bottom Lua action bar!
    const state = isSchedule ? this.raceSchedule : this.raceQueue;
    const isOQ = !isSchedule && (state.isOpenQual || state.canSelfJoin);
    const myColor = this.resolveMyPilotColor();

    const firstRow = state.rows[0];
    const colHeaders = [0, 1, 2, 3].map((idx) => {
      const seat = firstRow?.seats[idx];
      const ch = seat ? formatBandCh(seat.band, seat.ch) : "";
      return ch || `S${idx + 1}`;
    });

    let matrixHtml = "";
    if (!state.seen && state.rows.length === 0) {
      matrixHtml = `<div class="empty">${esc(tx("Loading heats..."))}</div>`;
    } else if (state.rows.length === 0) {
      matrixHtml = `<div class="empty">${esc(
        isOQ
          ? tx("No upcoming heats yet. Tap Quick join to start the next heat.")
          : tx("No heats scheduled yet.")
      )}</div>`;
    } else {
      matrixHtml = `
        <div class="fly-matrix" style="--my-c:${esc(myColor)}">
          <div class="fly-matrix-head">
            <span class="fly-matrix-heat-col">${esc(tx("Heat"))}</span>
            ${colHeaders.map((h) => `<span class="fly-matrix-seat-col mono">${esc(h)}</span>`).join("")}
          </div>
          <div class="fly-matrix-body fly-scroll-body" data-fly-scroll="${isSchedule ? "race-schedule" : "race-queue"}">
          ${state.rows
            .map((row) => {
              const detSeats = state.detailByRel[row.relRow];
              const isLive = row.stateCode === 3;
              const isCur = row.relRow === state.currentRelRow;
              const isDone =
                row.stateCode === 4 || row.stateCode === 5 || row.stateCode === 7;
              const isStagedOrLive = (isCur || isLive) && !isDone;
              const isMineRow = row.relRow === state.myNextRelRow;
              const dispLbl = formatHeatDisplayLabel(row.label, isOQ || state.isOpenQual);

              const cellsHtml = [0, 1, 2, 3]
                .map((sIdx) => {
                  const seat = row.seats[sIdx];
                  const det = detSeats?.[sIdx];
                  if (!seat) {
                    return `<div class="fly-matrix-cell is-empty">--</div>`;
                  }
                  const canTap =
                    isOQ && row.joinable && !isDone && (seat.state === "open" || seat.isMe);
                  let txt = "--";
                  let cellCls = "";
                  let isCallsign = false;
                  let hasPilotBar = false;

                  if (seat.isMe) {
                    txt = !isOQ && det?.label ? det.label : tx("You");
                    isCallsign = Boolean(!isOQ && det?.label);
                    cellCls = "is-me has-pilot-bar";
                    hasPilotBar = true;
                  } else if (seat.state === "occupied") {
                    txt = det?.label || seat.callsign3 || "--";
                    isCallsign = txt !== "--";
                    hasPilotBar = txt !== "--";
                    cellCls = hasPilotBar ? "is-occupied has-pilot-bar" : "is-occupied";
                  } else if (seat.state === "open") {
                    txt = canTap ? `+ ${tx("Join")}` : "--";
                    cellCls = canTap ? "is-open" : "is-empty";
                  } else if (seat.state === "tbd") {
                    txt = det?.label || "--";
                    cellCls = "is-feeder";
                  }

                  const barHtml = hasPilotBar
                    ? `<span class="fly-pilot-bar" style="--bar-c:${esc(
                        this.resolveRaceSeatColor(seat.isMe, det?.colorIndex, txt, sIdx)
                      )}" aria-hidden="true"></span>`
                    : "";

                  if (canTap) {
                    return `
                      <button
                        type="button"
                        class="fly-matrix-cell ${cellCls}"
                        data-fly-queue-cell="1"
                        data-rel-row="${row.relRow}"
                        data-seat-index1="${seat.seatIndex1}"
                        data-heat-label="${esc(row.label)}"
                        data-is-me="${seat.isMe ? "1" : "0"}"
                        data-testid="fly-seat-${esc(row.label)}-${seat.seatIndex1}"
                      >
                        ${barHtml}
                        <span ${isCallsign ? "data-callsign" : ""}>${esc(txt)}</span>
                      </button>
                    `;
                  }
                  return `
                    <div
                      class="fly-matrix-cell ${cellCls}"
                      data-testid="fly-seat-${esc(row.label)}-${seat.seatIndex1}"
                    >
                      ${barHtml}
                      <span ${isCallsign ? "data-callsign" : ""}>${esc(txt)}</span>
                    </div>
                  `;
                })
                .join("");

              return `
                <div
                  class="fly-matrix-row ${isStagedOrLive ? "is-live-row" : ""} ${
                    isDone && !isStagedOrLive ? "is-done-row" : ""
                  } ${isMineRow ? "is-mine-row" : ""}"
                  data-rel-row="${row.relRow}"
                  data-testid="fly-queue-heat-${esc(row.label)}"
                >
                  <div class="fly-matrix-heat-cell">
                    ${isDone && !isStagedOrLive ? icons.check(12) : ""}
                    <span class="mono">${esc(dispLbl)}</span>
                  </div>
                  ${cellsHtml}
                </div>
              `;
            })
            .join("")}
          </div>
        </div>
      `;
    }

    let bottomActionBarHtml = "";
    if (!isOQ) {
      const hasMyUpcoming = state.myNextRelRow !== 255;
      const hasCur = state.currentRelRow !== 255;
      bottomActionBarHtml = `
        <div class="fly-lua-action-bar">
          <button
            type="button"
            class="btn ${hasMyUpcoming ? "btn-armed" : ""} fly-lua-btn"
            data-fly-sched-jump="mine"
            ${hasMyUpcoming ? "" : "disabled"}
          >
            ${icons.play(15)}
            <span>${esc(
              hasMyUpcoming ? tx("Jump to my heat") : tx("Not in an upcoming heat")
            )}</span>
          </button>
          <button
            type="button"
            class="btn fly-lua-btn-sec"
            data-fly-sched-jump="current"
            ${hasCur ? "" : "disabled"}
          >
            ${icons.zap(15)}
            <span>${esc(tx("Current heat"))}</span>
          </button>
        </div>
      `;
    } else if (state.holdsUpcomingSeat) {
      const myRow = state.rows.find((r) => r.relRow === state.myNextRelRow);
      const mySeat = myRow?.seats.find((s) => s.isMe);
      const myCh = mySeat
        ? formatBandCh(mySeat.band, mySeat.ch)
        : formatBandCh(this.raceMain?.myBand ?? 0, this.raceMain?.myCh ?? 0) || "--";
      const myHeatLbl = formatHeatDisplayLabel(
        myRow?.label || this.raceMain?.heatLabel || "",
        true
      );
      bottomActionBarHtml = `
        <div class="fly-lua-action-bar">
          <div class="fly-queued-pill-box">
            <span>${esc(tx("You: {heat} on {channel}", { heat: myHeatLbl, channel: myCh }))}</span>
          </div>
          <button
            type="button"
            class="btn fly-lua-btn-sec"
            data-fly-leave-queue
            data-testid="fly-leave-queue-btn"
          >
            ${icons.pause(15)}
            <span>${esc(state.autoRequeue ? tx("Step away") : tx("Leave queue"))}</span>
          </button>
        </div>
      `;
    } else {
      const joinLbl =
        state.autoRequeue && state.isAway
          ? tx("Rejoin queue")
          : tx("Quick join next open heat");
      bottomActionBarHtml = `
        <div class="fly-lua-action-bar">
          <button
            type="button"
            class="btn btn-armed fly-lua-btn"
            data-fly-quick-join-queue
            data-testid="fly-quick-join-btn"
          >
            ${icons.plus(15)}
            <span>${esc(joinLbl)}</span>
          </button>
        </div>
      `;
    }

    return `
      <div class="fly-board-layout" data-testid="fly-board-layout">
        <section class="card card-flush fly-card fly-bounded-card" data-testid="fly-race-queue-card">
          ${matrixHtml}
        </section>
        <div class="fly-board-actions">
          ${bottomActionBarHtml}
        </div>
      </div>
    `;
  }

  private renderRaceStandingsTab(): string {
    // Mirrors EdgeTX Lua `ui_prim.lua:drawStandingsTable`:
    // Continuous single-column `# | Pilot | Best | 3-Con` scrollable leaderboard with pilot dot, leader highlight, and zigzag cutoff divider.
    const theadCellsHtml = `
      <span class="fly-st-rank">#</span>
      <span class="fly-st-pilot">${esc(tx("Pilot"))}</span>
      <span class="fly-st-best">${esc(tx("Best"))}</span>
      <span class="fly-st-metric">${esc(tx("3-Con"))}</span>
    `;

    const renderStandingRowHtml = (row: RaceStandingsRow): string => {
      const isElim = this.standingsCutline > 0 && row.rank > this.standingsCutline;
      const isLeader = row.rank === 1 && !isElim;
      const cutAfter =
        this.standingsCutline > 0 &&
        row.rank === this.standingsCutline &&
        row.rank < this.standingsTotal;
      const myColor = this.resolveMyPilotColor();
      const ownOrRowColor = row.isMe
        ? myColor
        : pilotSlotColor(row.colorIndex > 0 ? row.colorIndex : row.rank);
      const dotColor = isElim ? "var(--text-3)" : ownOrRowColor;

      return `
        <div
          class="fly-standings-row ${row.isMe ? "is-me-row" : ""} ${
            isLeader ? "is-leader-row" : ""
          } ${isElim ? "is-elim-row" : ""}"
          ${row.isMe ? `style="--my-c:${esc(myColor)}"` : ""}
          data-testid="fly-standing-rank-${row.rank}"
        >
          <span class="fly-st-rank mono">${row.rank}</span>
          <div class="fly-st-pilot">
            <span class="fly-pilot-color-dot" style="background:${esc(dotColor)}"></span>
            <span class="fly-row-title" data-callsign>${esc(row.callsign)}</span>
          </div>
          <span class="fly-st-best mono">${esc(formatSplitNoUnit(row.bestLapCs))}</span>
          <span class="fly-st-metric mono">${esc(formatSplitNoUnit(row.metricCs))}</span>
        </div>
        ${
          cutAfter
            ? renderZigzagDividerHtml(
                this.standingsQualCutline ? tx("Below cutoff") : tx("Eliminated")
              )
            : ""
        }
      `;
    };

    const bodyHtml =
      this.standingsRows.length === 0
        ? `<div class="empty">${esc(tx("No laps recorded in this stage yet."))}</div>`
        : `<div class="fly-standings-table">
            <div class="fly-standings-thead">
              ${theadCellsHtml}
            </div>
            <div class="fly-standings-tbody fly-scroll-body" data-fly-scroll="race-standings">
              ${this.standingsRows.map(renderStandingRowHtml).join("")}
            </div>
          </div>`;

    return `
      <section class="card card-flush fly-card fly-bounded-card" data-testid="fly-race-standings-card">
        ${bodyHtml}
      </section>
    `;
  }

  private renderProfileTab(): string {
    // Mirrors EdgeTX Lua `ui_prim.lua:drawProfile`:
    // 1. Profile card (Callsign + VTX channel pill on top, 6-byte ExpressLRS UID below)
    // 2. 2 side-by-side action buttons (`Sign out` + `Unpair`)
    const callsign =
      this.profileFrame?.callsign ||
      this.pracMyLaps?.fullCallsign ||
      this.raceMain?.myCallsign ||
      this.unifiedStatus?.myCallsign ||
      tx("Pilot");
    const pracOffTrack = this.opMode === "practice" && this.pracMyLaps?.onTrack === false;
    const band = pracOffTrack
      ? 0
      : (this.profileFrame?.myBand ??
        (this.opMode === "practice" ? this.pracMyLaps?.myBand : this.raceMain?.myBand) ??
        this.unifiedStatus?.myBand ??
        0);
    const ch = pracOffTrack
      ? 0
      : (this.profileFrame?.myCh ??
        (this.opMode === "practice" ? this.pracMyLaps?.myCh : this.raceMain?.myCh) ??
        this.unifiedStatus?.myCh ??
        0);
    const chTag = formatBandCh(band, ch) || "--";

    const authOn = this.isAuthEnabled();
    const serverUid =
      this.profileFrame?.gogglesUidHex ||
      this.profileFrame?.radioUidHex ||
      this.uidHex;
    const uidDisplay = serverUid ? formatElrsUidColon(serverUid) : tx("Not paired");
    const uidDecDisplay = serverUid ? formatElrsUidDecimalCsv(serverUid) : "";

    return `
      <div class="fly-panel-pair" data-testid="fly-profile-layout">
        <section class="card fly-card" data-testid="fly-profile-card">
          <div class="fly-card-body">
            <div class="fly-profile-head-row">
              <div class="fly-profile-callsign" data-callsign>${esc(callsign)}</div>
              <span class="pill mono ${chTag !== "--" ? "fly-status-info" : ""}">${esc(
                chTag
              )}</span>
            </div>
            <div class="fly-profile-uid-block">
              <div class="fly-hero-kicker">${esc(tx("ExpressLRS UID (6-byte)"))}</div>
              <div class="fly-profile-uid-row">
                <span class="mono fly-profile-uid-val" data-testid="fly-profile-uid">${esc(
                  uidDisplay
                )}</span>
                ${
                  serverUid
                    ? `<span class="fly-profile-uid-fmt" data-testid="fly-profile-uid-hex-tag">${esc(
                        tx("(Hex)")
                      )}</span>`
                    : ""
                }
              </div>
              ${
                uidDecDisplay
                  ? `<div class="fly-profile-uid-row">
                      <span class="mono fly-profile-uid-dec" data-testid="fly-profile-uid-dec">${esc(
                        uidDecDisplay
                      )}</span>
                      <span class="fly-profile-uid-fmt" data-testid="fly-profile-uid-dec-tag">${esc(
                        tx("(Dec.)")
                      )}</span>
                    </div>`
                  : ""
              }
            </div>
          </div>
        </section>

        <div class="fly-lua-action-bar">
          <button
            type="button"
            class="btn btn-armed fly-lua-btn"
            data-fly-checkout-event
            data-testid="fly-checkout-btn"
          >
            ${icons.signOut(15)}
            <span>${esc(tx("Sign out"))}</span>
          </button>
        </div>
      </div>
    `;
  }

  private renderSettingsTab(): string {
    const audioMode = this.audio.getMode();
    const isEn = getActiveLocale() === "en";
    const activeVoiceURI = this.audio.getEffectiveVoiceURI();
    const piperVoices = this.audio.getPiperVoices();
    const systemVoiceOpts = this.audio.getSystemVoiceOptions();

    const studioOptsHtml = isEn
      ? piperVoices
          .map((v) => {
            const cached = this.audio.piper.isVoiceCached(v.uri);
            const suffix = cached ? " · ✓ Cached" : "";
            return `<option value="${esc(v.uri)}" ${v.uri === activeVoiceURI ? "selected" : ""}>${esc(
              v.name
            )}${suffix}</option>`;
          })
          .join("")
      : "";
    const renderSysOpt = (opt: (typeof systemVoiceOpts)[number]) => {
      const isSel =
        opt.key === activeVoiceURI ||
        (opt.voice.voiceURI && opt.voice.voiceURI === activeVoiceURI);
      return `<option value="${esc(opt.key)}" data-sub="${esc(opt.lang)}" ${
        isSel ? "selected" : ""
      }>${esc(opt.name)}</option>`;
    };
    const offlineSysVoices = systemVoiceOpts.filter((opt) => isOfflineSystemVoice(opt.voice));
    const onlineSysVoices = systemVoiceOpts.filter((opt) => !isOfflineSystemVoice(opt.voice));
    const offlineSysOptsHtml = [
      `<option value="system" ${activeVoiceURI === "system" ? "selected" : ""}>${esc(
        tx("System default")
      )}</option>`,
    ]
      .concat(offlineSysVoices.map(renderSysOpt))
      .join("");
    const onlineSysGroupHtml =
      onlineSysVoices.length > 0
        ? `<optgroup label="${esc(tx("Online Voices"))}">${onlineSysVoices
            .map(renderSysOpt)
            .join("")}</optgroup>`
        : "";

    return `
      <section class="card card-flush fly-card fly-centered-panel" data-testid="fly-settings-card">
        <div class="fly-settings-list">
          <div class="fly-settings-row">
            <div class="fly-settings-copy">
              <label class="fly-settings-label" for="fly-audio-mode-select">${esc(
                tx("Lap audio")
              )}</label>
              <div class="fly-settings-sub">${esc(
                tx("Gate-crossing beeps, spoken lap times, and heat alerts")
              )}</div>
            </div>
            <div class="fly-settings-control">
              <select
                id="fly-audio-mode-select"
                class="input input-sm fly-settings-select"
                data-testid="fly-audio-mode-select"
                aria-label="${esc(tx("Lap audio"))}"
              >
                <option value="voice" ${audioMode === "voice" ? "selected" : ""}>${esc(
                  tx("Voice")
                )}</option>
                <option value="beep" ${audioMode === "beep" ? "selected" : ""}>${esc(
                  tx("Beep")
                )}</option>
                <option value="off" ${audioMode === "off" ? "selected" : ""}>${esc(
                  tx("Off")
                )}</option>
              </select>
            </div>
          </div>

          <div class="fly-settings-row">
            <div class="fly-settings-copy">
              <label class="fly-settings-label" for="fly-voice-select">${esc(
                tx("Announcer voice")
              )}</label>
              <div class="fly-settings-sub">${esc(
                tx("Studio neural or device voice")
              )}</div>
            </div>
            <div class="fly-settings-control">
              <select
                id="fly-voice-select"
                class="input input-sm fly-settings-select"
                data-testid="fly-voice-select"
                aria-label="${esc(tx("Announcer voice"))}"
              >
                ${isEn ? `<optgroup label="${esc(tx("Studio Voices (Offline)"))}">${studioOptsHtml}</optgroup>` : ""}
                <optgroup label="${esc(tx("Device Voices (Offline)"))}">${offlineSysOptsHtml}</optgroup>
                ${onlineSysGroupHtml}
              </select>
            </div>
          </div>
        </div>
      </section>
    `;
  }

  private renderAboutTab(): string {
    const frontendVersion = formatCanonicalVersion(
      FLY_BUILD_INFO.releaseTag || FLY_BUILD_INFO.frontendVersion,
      FLY_BUILD_INFO.commitHash
    );
    const licenseSummary = FLY_BUILD_INFO.licenseSummary || FLY_DEFAULT_LICENSE_SUMMARY;
    const modalTitle =
      this.activeLicense === "gpl"
        ? "GNU General Public License, version 3"
        : "Fair Source License, version 0.9";
    const modalText =
      this.activeLicense === "gpl"
        ? FLY_BUILD_INFO.licenseGpl || "GNU General Public License v3.0"
        : FLY_BUILD_INFO.licenseFairSource || "Fair Source License, version 0.9";

    return `
      <div class="settings fly-about" data-testid="fly-about-page">
        <section class="settings-section" data-section-anchor="version">
          <div class="settings-intro">
            <h2>${esc(tx("Version"))}</h2>
            <p>${esc(
              tx(
                "App and timing-engine build identifiers for this SlapRF instance, plus warranty disclaimer."
              )
            )}</p>
          </div>
          <div class="settings-cards">
            <div class="card">
              <div class="option-row">
                <div>
                  <div class="option-title">${esc(tx("Frontend version"))}</div>
                </div>
                <div class="option-actions">
                  <span class="badge mono" data-testid="fly-about-frontend-version">${esc(
                    frontendVersion
                  )}</span>
                </div>
              </div>
            </div>
            <div class="card">
              <div class="option-row">
                <div>
                  <div class="option-title">${esc(tx("Engine version"))}</div>
                </div>
                <div class="option-actions">
                  <span class="badge mono" data-testid="fly-about-engine-version">${esc(
                    this.backendVersion
                  )}</span>
                </div>
              </div>
            </div>
            <div class="card">
              <div class="option-row">
                <div>
                  <div class="option-title">${esc(tx("Disclaimer"))}</div>
                  <div class="option-sub">${esc(
                    tx(
                      'This software is developed using Agentic AI coding workflows and is provided "as is", without any express or implied guarantees or warranties of any kind.'
                    )
                  )}</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="author">
          <div class="settings-intro">
            <h2>${esc(tx("Author"))}</h2>
            <p>${esc(tx("Designed and developed for the 5.8 GHz FPV racing community."))}</p>
          </div>
          <div class="card">
            <div class="option-row">
              <div>
                <div class="option-title">${esc(tx("Designed and developed by"))}</div>
                <div class="option-sub">${esc(
                  tx("Follow on YouTube for FPV flying, hardware builds, and project updates.")
                )}</div>
              </div>
              <div class="option-actions">
                <a class="btn btn-ghost btn-sm about-yt-btn" href="${FLY_YOUTUBE_CHANNEL_URL}" target="_blank" rel="noopener noreferrer">
                  ${renderFlyYouTubeIconSvg("slaprf_fly_yt_author")}
                  <span data-no-i18n>@OneEyeFPV</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="youtube">
          <div class="settings-intro">
            <h2>YouTube</h2>
            <p>${esc(
              tx("Official SlapRF video tutorials, setup walkthroughs, and feature guides.")
            )}</p>
          </div>
          <div class="card">
            <div class="option-row">
              <div>
                <div class="option-title">${esc(tx("SlapRF on YouTube"))}</div>
                <div class="option-sub">${esc(
                  tx(
                    "Watch step-by-step video walkthroughs for timer flashing, AI crossing detection, qualifiers, and tournament brackets on the official SlapRF YouTube channel."
                  )
                )}</div>
              </div>
              <div class="option-actions">
                <a class="btn btn-ghost btn-sm about-yt-btn" href="${FLY_SLAPRF_YOUTUBE_URL}" target="_blank" rel="noopener noreferrer">
                  ${renderFlyYouTubeIconSvg("slaprf_fly_yt_channel")}
                  <span data-no-i18n>@SlapRF</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="github">
          <div class="settings-intro">
            <h2>GitHub</h2>
            <p>${esc(
              tx(
                "Open-source repository, DIY hardware build guide, releases, and issue tracker."
              )
            )}</p>
          </div>
          <div class="card">
            <div class="option-row">
              <div>
                <div class="option-title">${esc(tx("SlapRF on GitHub"))}</div>
                <div class="option-sub">${esc(
                  tx(
                    "Browse the source code, hardware assembly guide, desktop and firmware releases, or open an issue on GitHub."
                  )
                )}</div>
              </div>
              <div class="option-actions">
                <a class="btn btn-ghost btn-sm about-yt-btn" href="${FLY_GITHUB_REPO_URL}" target="_blank" rel="noopener noreferrer">
                  ${renderFlyGitHubIconSvg()}
                  <span data-no-i18n>kaack/SlapRF</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="donations">
          <div class="settings-intro">
            <h2>${esc(tx("Donations"))}</h2>
            <p>${esc(
              tx(
                "Support ongoing open hardware, firmware, and software development for SlapRF."
              )
            )}</p>
          </div>
          <div class="card">
            <div class="option-row">
              <div>
                <div class="option-title">${esc(tx("Daily drinks 🧋 fund"))}</div>
                <div class="option-sub">${esc(
                  tx("Show your support by donating to my daily drinks 🧋 fund through PayPal.")
                )}</div>
              </div>
              <div class="option-actions">
                <button
                  type="button"
                  class="about-paypal-btn"
                  data-fly-donate-paypal="1"
                  aria-label="${esc(tx("Donate via PayPal"))}"
                >${renderFlyPayPalIconSvg()}</button>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="licenses">
          <div class="settings-intro">
            <h2>${esc(tx("Licenses"))}</h2>
            <p>${esc(
              tx(
                "SlapRF is dual-licensed under the GNU General Public License v3.0 and the Fair Source License v0.9."
              )
            )}</p>
          </div>
          <div class="card">
            <div class="about-licenses">
              <div class="option-row">
                <div>
                  <div class="option-title">${esc(tx("Dual license"))}</div>
                  <div class="option-sub">${esc(licenseSummary).replace(/\n/g, "<br/>")}</div>
                </div>
                <div class="option-actions">
                  <select
                    class="input input-sm"
                    data-fly-select-license=""
                    data-testid="fly-about-license-select"
                    aria-label="${esc(tx("License selector"))}"
                  >
                    <option value="gpl" ${this.activeLicense === "gpl" ? "selected" : ""}>${esc(
                      tx("GNU GPL v3.0")
                    )}</option>
                    <option value="fair-source" ${
                      this.activeLicense === "fair-source" ? "selected" : ""
                    }>${esc(tx("Fair Source v0.9"))}</option>
                  </select>
                </div>
              </div>
              <div class="about-license-box">
                <div class="about-license-box-head">
                  <span class="mono strong" data-testid="fly-about-license-title">${esc(
                    modalTitle
                  )}</span>
                </div>
                <pre class="about-license-pre" data-testid="fly-about-license-text">${esc(
                  modalText
                )}</pre>
              </div>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  private renderAdminNoticeModal(): string {
    const notice = this.activeNotice;
    if (!notice) return "";
    const heading = notice.title || tx("Race Director notice");
    return `
      <div
        class="slaprf-modal-backdrop fly-notice-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="${esc(heading)}"
        data-testid="fly-admin-notice-modal"
      >
        <div class="slaprf-modal card fly-notice-modal" role="document">
          <div class="slaprf-modal-head fly-notice-modal-head">
            <div class="slaprf-modal-title-row">
              <h3>${esc(heading)}</h3>
            </div>
          </div>
          <div class="slaprf-modal-body fly-notice-modal-body">
            <p class="fly-notice-modal-msg">${esc(
              notice.message || tx("Report to the Race Director.")
            )}</p>
          </div>
          <div class="slaprf-modal-foot fly-notice-modal-foot">
            <button
              type="button"
              class="btn btn-armed"
              data-fly-ack-notice
              data-testid="fly-ack-notice-btn"
            >
              ${icons.check(14)}
              <span>${esc(tx("Acknowledge"))}</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }
}
