import { CanvasSurface } from "../core/canvas";
import { computeDirectionalPinch, computeWheelZoomFactors, PinchPoint, scrollOuterPageBy } from "../core/chart_pinch";
import { Component } from "../core/component";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import {
  computeDisplayRssiSlice,
  DEFAULT_RSSI_SMOOTHING_PCT,
  displayRssiAtFrame,
  formatRssiSmoothingReadout,
  resolveRssiSmoothingPct,
} from "../core/rssi_smoothing";
import { adaptColorForTheme, font, inkOnColor, theme, withAlpha } from "../core/theme";
import { ApiClient } from "../services/api_client";
import { playPreviewCrossingBeep } from "../services/crossing_beep";
import { suggestThreshold } from "../state/calibration";
import {
  allTimersThresholdBaseline,
  enterThresholdAt,
  exitThresholdAt,
  gateColor,
  gateHasThresholdOverride,
  gateLabel,
  gateOverrideBeepMode,
  gateRulesAt,
  globalGateThresholdAt,
  isAiDetectorActive,
  pilotHasCustomThresholds,
  resolveCrossingBeepMode,
  resolveRfSensitivityPct,
} from "../state/selectors";
import { AppStore, HISTORY_SECONDS } from "../state/store";
import {
  CrossingBeepMode,
  DEFAULT_RF_SENSITIVITY_PCT,
  FilterReason,
  formatRfSensitivityDeltaDb,
  GateRuleKey,
  GateRuleOverrides,
  GateThresholdUpdate,
  isFPVGateMode,
  isLapRFMode,
  isNode255Mode,
  isSlapRFMode,
  NumericGateRuleKey,
  TimerTelemetryFrame,
  TimingHardwareMode,
  TimingRules,
} from "../types/models";
import { FILTER_LABELS, FILTER_SHORT_CODES } from "./markup";

export interface PilotRssiLapWindow {
  /** Hard left viewport bound in microseconds (`Start - pad`). */
  minUs: number;
  /** Hard right viewport bound in microseconds (`Finish + pad`). */
  maxUs: number;
  /** Pass-visibility bounds `[passMinUs, passMaxUs]` so only crossings belonging to this lap appear. */
  passMinUs?: number;
  passMaxUs?: number;
  /** Optional initial focused timer ID (`null` = All timers). */
  initialFocusGateId?: number | null;
  /** Optional callbacks for stepping to the previous/next lap inside the single-lap RSSI editor. */
  canStepLap?: (dir: -1 | 1) => boolean;
  onStepLap?: (dir: -1 | 1) => void;
}

export interface PilotRssiViewportSync {
  endUs: number | null;
  refUs: number;
  /** Frozen playhead timestamp while a companion chart is actively stretching X in live mode. */
  dragEndUs?: number | null;
  windowUs: number;
  autoX: boolean;
  hoverTsUs: number | null;
}

export interface PilotRssiChartOptions {
  /** "practice" (default) shows session lap/filtered counters; "race" shows active heat context. */
  contextMode?: "practice" | "race";
  /** When set, locks the chart strictly to a single lap window `[minUs, maxUs]`. */
  lapWindow?: PilotRssiLapWindow;
  /** Optional callback fired whenever the focused timer changes (`null` when All or 2+ timers selected). */
  onFocusGateChange?: (gateId: number | null) => void;
  /** Hide the Timing Rules drawer below the chart (used on Timer B in Benchmark mode). */
  hideRulesDrawer?: boolean;
  /** Hide the per-gate All timers / timer pill legend below the chart (used in Benchmark mode). */
  hideGateLegend?: boolean;
  /** Optional external container to mount the Timing Rules drawer into (e.g. collapsible card below dual Benchmark charts). */
  tuneDrawerHost?: HTMLElement;
  /** Emitted whenever the X-axis viewport or hover timestamp changes so companion charts stay locked. */
  onViewportSync?: (sync: PilotRssiViewportSync) => void;
}

interface TuneRuleSpec {
  key: GateRuleKey;
  label: string;
  fullLabel: string;
  help: string;
  step: number;
  min: number;
  max: number;
  decimals: number;
  reason: FilterReason;
}

const OVERRIDE_KEYS: ReadonlyArray<keyof GateRuleOverrides> = [
  "minLapSec",
  "maxLapSec",
  "minCrossingSec",
];

const DEFAULT_TUNE_RULES: TimingRules = {
  minLapSec: 5,
  maxLapSec: 120,
  minCrossingSec: 0.12,
  beepOnCross: false,
  beepMode: "off",
  rfSensitivityPct: DEFAULT_RF_SENSITIVITY_PCT,
};

const TUNE_BEEP_MODES: ReadonlyArray<{ mode: CrossingBeepMode; label: string; title: string }> = [
  { mode: "off", label: "Off", title: "No crossing beep" },
  { mode: "enter", label: "Enter", title: "Beep on Enter — as signal crosses enter threshold" },
  { mode: "peak", label: "Peak", title: "Beep on Peak — right at the signal crest over the gate" },
  { mode: "exit", label: "Exit", title: "Beep on Exit — as signal drops below exit threshold" },
];

const AI_TUNE_BEEP_MODES: ReadonlyArray<{ mode: CrossingBeepMode; label: string; title: string }> = [
  { mode: "off", label: "Off", title: "No crossing beep" },
  { mode: "peak", label: "On", title: "Play confirmation beep when the AI detector confirms a crossing" },
];

function renderTuneBeepModeSegHtml(activeMode: CrossingBeepMode, isAiMode = false): string {
  const opts = isAiMode ? AI_TUNE_BEEP_MODES : TUNE_BEEP_MODES;
  return `<div class="scope-tune-seg beep-mode-seg" role="radiogroup" aria-label="Beep on crossing">
    ${opts.map((opt) => {
      const isActive = isAiMode
        ? opt.mode === "off"
          ? activeMode === "off"
          : activeMode !== "off"
        : activeMode === opt.mode;
      return `<button
        type="button"
        role="radio"
        aria-checked="${isActive}"
        class="scope-tune-seg-btn ${isActive ? "is-active" : ""}"
        data-tune-beep-mode="${opt.mode}"
        title="${opt.title}"
      >${opt.label}</button>`;
    }).join("")}
  </div>`;
}

function countGateOverrides(
  ovr: GateRuleOverrides | undefined,
  baseRules: TimingRules,
  includeSensitivity = true
): number {
  if (!ovr) return 0;
  let n = 0;
  for (const k of OVERRIDE_KEYS) {
    if (ovr[k] !== undefined && Math.abs((ovr[k] as number) - baseRules[k as NumericGateRuleKey]) > 1e-6) {
      n++;
    }
  }
  const ovrMode = gateOverrideBeepMode(ovr);
  const baseMode = resolveCrossingBeepMode(baseRules.beepMode, baseRules.beepOnCross);
  if (ovrMode !== undefined && ovrMode !== baseMode) {
    n++;
  }
  if (
    includeSensitivity &&
    ovr.rfSensitivityPct !== undefined &&
    Math.round(ovr.rfSensitivityPct) !== resolveRfSensitivityPct(baseRules.rfSensitivityPct)
  ) {
    n++;
  }
  return n;
}

function countGlobalOverrides(rules: TimingRules, includeSensitivity = true): number {
  let n = 0;
  for (const spec of TUNE_RULES) {
    if (Math.abs(rules[spec.key] - DEFAULT_TUNE_RULES[spec.key]) > 1e-6) {
      n++;
    }
  }
  if (resolveCrossingBeepMode(rules.beepMode, rules.beepOnCross) !== "off") {
    n++;
  }
  if (includeSensitivity && resolveRfSensitivityPct(rules.rfSensitivityPct) !== DEFAULT_RF_SENSITIVITY_PCT) {
    n++;
  }
  return n;
}

const TUNE_RULES: TuneRuleSpec[] = [
  {
    key: "minLapSec",
    label: "Minimum lap time",
    fullLabel: "Minimum lap time (seconds)",
    help: "Shortest valid time before the same timer can count a pilot again.",
    step: 0.5,
    min: 1,
    max: 120,
    decimals: 1,
    reason: "MIN_LAP",
  },
  {
    key: "maxLapSec",
    label: "Maximum lap time",
    fullLabel: "Maximum lap time (seconds)",
    help: "Laps longer than this are discarded (crashes, landings, or pack swaps).",
    step: 5,
    min: 10,
    max: 900,
    decimals: 0,
    reason: "LAP_TOO_LONG",
  },
  {
    key: "minCrossingSec",
    label: "Minimum crossing time",
    fullLabel: "Minimum crossing time (seconds)",
    help: "Minimum signal hold duration required across the gate to reject sharp RF or Wi-Fi spikes.",
    step: 0.02,
    min: 0.04,
    max: 1.5,
    decimals: 2,
    reason: "SPIKE",
  },
];

const DBM_MIN = -100;
const DBM_MAX = -15;
const DEFAULT_Y_MIN = -95;
const DEFAULT_Y_MAX = -20;
const LAPRF_Y_ABS_MIN = 200;
const LAPRF_Y_ABS_MAX = 3550;
const LAPRF_DEFAULT_Y_MIN = 250;
const LAPRF_DEFAULT_Y_MAX = 3400;
const RH_Y_ABS_MIN = 0;
const RH_Y_ABS_MAX = 260;
const RH_DEFAULT_Y_MIN = 0;
const RH_DEFAULT_Y_MAX = 255;
const WINDOWS_SEC = [1, 15, 60, 300, 600] as const;
const DEFAULT_WINDOW_US = 15_000_000;
const MIN_WINDOW_US = 400_000;
const MAX_WINDOW_US = HISTORY_SECONDS * 1_000_000;
const LEGEND_REFRESH_MS = 150;
const MIN_CALIB_SPIN_MS = 480;
/** How close (px) the cursor must be to a pass marker to show its details. */
const MARKER_HIT_PX = 7;
/** Threshold tags: pill height and vertical spacing. */
const TAG_H = 18;
const TAG_GAP = 4;
/** Room on the right for the threshold tags. */
const TAG_GUTTER = 84;
const RSSI_CHART_STORAGE_KEY = "slaprf.ui.rssi_chart.v1";

const PAD = { l: 46, r: 16 + TAG_GUTTER, t: 12, b: 26 };

/** A pass the pilot made through a gate: timed, or set aside by the timing rules. */
interface PassMarker {
  ts: number;
  origTs?: number;
  eventId?: number;
  gateId: number;
  counted: boolean;
  isFiltered?: boolean;
  title: string;
  leftTitle?: string;
  rightTitle?: string;
  detail: string;
  color?: string;
  slotIndex?: number;
}

/** Where a gate's threshold tag was drawn, for hit-testing drags. */
interface TagBox {
  gateId: number;
  kind: "enter" | "exit";
  x: number;
  y: number;
  w: number;
  lineY: number;
}

/** Where a timed crossing handle & vertical line were drawn when paused on a single timer. */
interface CrossingBox {
  eventId: number;
  gateId: number;
  slotIndex: number;
  origTsUs: number;
  tsUs: number;
  title: string;
  counted: boolean;
  isBreak?: boolean;
  isFiltered?: boolean;
  lineX: number;
  pillX: number;
  pillY: number;
  pillW: number;
  delX: number;
  delY: number;
  delW: number;
}

interface LiveCrossingEval {
  effTs: number;
  counted: boolean;
  invalidReason: FilterReason | null;
  invalidDetail: string;
  suffix: string;
  leftSuffix?: string;
  rightSuffix?: string;
  detailPrefix: string;
}

type RssiDragState =
  | {
      mode: "pan";
      startX: number;
      startY: number;
      startEndUs: number;
      startYMin: number;
      startYMax: number;
    }
  | {
      mode: "xstretch";
      startX: number;
      startEndUs: number;
      startWindowUs: number;
      anchorFrac: number;
    }
  | {
      mode: "ystretch";
      startY: number;
      startYMin: number;
      startYMax: number;
      anchorFrac: number;
    }
  | {
      mode: "ybox";
      startY: number;
    };

/**
 * The selected pilot's 5.8 GHz signal as seen by every gate, and the place to calibrate
 * detection. "All gates" overlays every trace without thresholds, to keep it readable;
 * picking one gate (above the chart, or by clicking its chip below) shows just that trace
 * with its threshold lines, which you drag to adjust or set once from recent passes with Calibrate.
 *
 * Supports the same X and Y axis controls and axis-stretching gestures as the Debug charts:
 * - X and Y axis split-pill presets (`Auto X`, `1s..2m`, `Auto Y`, `Noise floor`, `Full scale`)
 * - Drag left Y-axis to stretch/shrink dBm scale; drag bottom X-axis to stretch/shrink time scale
 * - Drag plot to pan X (time) and Y (dBm); Shift+drag to box-zoom Y; double-click to reset axes
 */
export class PilotRssiChart extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
  private readonly contextMode: "practice" | "race";
  private readonly onFocusGateChange?: (gateId: number | null) => void;
  private lapWindow: {
    minUs: number;
    maxUs: number;
    passMinUs: number;
    passMaxUs: number;
    canStepLap?: (dir: -1 | 1) => boolean;
    onStepLap?: (dir: -1 | 1) => void;
  } | null = null;
  private readonly lapWindowAllowedEventIds = new Set<number>();
  private windowUs = DEFAULT_WINDOW_US;
  private autoX = true;
  private autoY = true;
  private yMin = DEFAULT_Y_MIN;
  private yMax = DEFAULT_Y_MAX;
  private smoothYMin: number | null = null;
  private smoothYMax: number | null = null;
  private openAxisMenu: "rssi-x" | "rssi-y" | null = null;
  /** End of the visible window; null follows live. */
  private endUs: number | null = null;
  /** Latest timestamp at the moment of pausing — the zero point of the axis while paused. */
  private refUs = 0;
  private hoverX: number | null = null;
  private hoverY: number | null = null;
  private externalHoverTsUs: number | null = null;
  private externalDragEndUs: number | null = null;
  private readonly hideRulesDrawer: boolean;
  private readonly hideGateLegend: boolean;
  private readonly onViewportSync?: (sync: PilotRssiViewportSync) => void;
  private applyingExternalSync = false;
  private lastEmittedSyncSig = "";
  private drag: RssiDragState | null = null;
  private yZoomBox: { y0: number; y1: number } | null = null;
  /** Threshold being dragged, with its live sub-pixel value and pointer grab offset. */
  private tagDrag: { gateId: number; kind: "enter" | "exit"; dbm: number; grabOffsetPy: number } | null = null;
  /** Crossing line being dragged left/right while paused on a focused timer. */
  private crossingDrag: {
    eventId: number;
    gateId: number;
    slotIndex: number;
    title: string;
    origTsUs: number;
    tsUs: number;
    minTsUs: number;
    maxTsUs: number;
    grabOffsetPx: number;
    isBreak?: boolean;
  } | null = null;
  /** Optimistic crossing timestamps while a PATCH is in flight, so the line never snaps back. */
  private readonly pendingCrossings = new Map<number, number>();
  private readonly pendingDeletedCrossings = new Set<number>();
  private readonly pendingBreaks = new Map<number, number>();
  private readonly pendingDeletedBreaks = new Set<number>();
  private readonly pendingDeletedFiltered = new Set<string>();
  private pendingDeleteCrossing: { box: CrossingBox; startX: number; startY: number } | null = null;
  private addCrossingArmed = false;
  private pendingPlaceCrossing: { startX: number; startY: number } | null = null;
  private crossingBoxes: CrossingBox[] = [];
  /** Values shown while a save is in flight, so the line doesn't jump back. */
  private readonly pending = new Map<number, { enter: number; exit: number }>();
  private readonly calibratingGates = new Set<number>();
  private readonly calibSpinTimers = new Set<number>();
  private readonly calibReadyCache = new Map<
    string,
    { ok: boolean; checkedAtMs: number; frameCount: number }
  >();
  private tags: TagBox[] = [];
  private calibMessage = "";
  private calibMessageShort = "";
  /** Selected timer IDs; empty = "All timers", 1 = single focused timer, 2+ = multi-timer comparison. */
  private readonly selectedGates = new Set<number>();
  /** When true (default), threshold lines and crossing lines cannot be dragged accidentally while scrolling. */
  private chartLinesLocked = true;
  private lastOverlayActionsSig = "";
  private liveEvalSig = "";
  private readonly liveEvalByEventId = new Map<number, LiveCrossingEval>();
  /** Optional explicit pilot slot override (e.g. when embedded in Race Control). */
  private pilotSlotOverride: number | null = null;
  /** Optional multi-pilot overlay mode ("All" or checked subset of pilots). */
  private multiPilotSlots: number[] | null = null;
  /** True when `multiPilotSlots` represents "All" pilots (`slotIndex: 0`), false when a checked subset (`[slotA, slotB, ...]`). */
  private multiPilotIsAll = true;
  /** Plot geometry from the last frame, for mapping pointer positions to time and dBm. */
  private plot = { x: PAD.l, w: 1, h: 1 };
  private lastHardwareMode: TimingHardwareMode = "slaprf";
  private autoYHoldUntilMs = 0;
  private lastLegendStructSig = "";
  private lastFastLegendKey = "";
  private legendScrollingUntilMs = 0;
  private readonly legendRowDomByGate = new Map<
    number,
    { chipEl: HTMLElement; dbmEl: HTMLElement; lastHot: boolean; lastText: string }
  >();
  private mobileLayoutCached = false;
  private gateMetaRev = -1;
  private readonly gateMetaById = new Map<number, { label: string; color: string }>();
  private lastAxisControlsHtml = "";
  private lastCalibHtml = "";
  private lastTuneDrawerHtml = "";
  private lastDragReadoutText: string | null = null;
  private readonly tuneDrawerEl: HTMLElement;
  private tuningGateId: number | "all" | null = null;
  private tuneDrawerOpen = false;
  private tuneDrawerClosing = false;
  private tuneDrawerCloseTimer: number | null = null;
  private readonly labelWidthCache = new Map<string, number>();
  private cachedLabelSig = "";
  private cachedLabelRows = new Map<string, number>();
  private stickyPassLayoutSig = "";
  private readonly stickyPassRowByKey = new Map<string, number>();
  private crossingLapCacheRev = -1;
  private readonly crossingLapMeta = new Map<
    string,
    { suffix: string; leftSuffix?: string; rightSuffix?: string; detailPrefix: string }
  >();

  private get hwMode(): TimingHardwareMode {
    return this.store.timingHardwareMode;
  }
  private get isLapRF(): boolean {
    return isLapRFMode(this.hwMode);
  }
  private get isRH(): boolean {
    return isNode255Mode(this.hwMode);
  }
  private get unitSuffix(): string {
    return this.isLapRF || this.isRH ? "" : " dBm";
  }
  private get absYMin(): number {
    return this.isLapRF ? LAPRF_Y_ABS_MIN : this.isRH ? RH_Y_ABS_MIN : DBM_MIN;
  }
  private get absYMax(): number {
    return this.isLapRF ? LAPRF_Y_ABS_MAX : this.isRH ? RH_Y_ABS_MAX : DBM_MAX;
  }
  private get defYMin(): number {
    return this.isLapRF ? LAPRF_DEFAULT_Y_MIN : this.isRH ? RH_DEFAULT_Y_MIN : DEFAULT_Y_MIN;
  }
  private get defYMax(): number {
    return this.isLapRF ? LAPRF_DEFAULT_Y_MAX : this.isRH ? RH_DEFAULT_Y_MAX : DEFAULT_Y_MAX;
  }
  private syncHardwareModeScale(): void {
    if (this.lastHardwareMode === this.hwMode) return;
    this.lastHardwareMode = this.hwMode;
    this.autoY = true;
    this.yMin = this.defYMin;
    this.yMax = this.defYMax;
    this.smoothYMin = null;
    this.smoothYMax = null;
  }

  private get isMultiPilotMode(): boolean {
    return Boolean(this.multiPilotSlots && this.multiPilotSlots.length > 0);
  }

  private get isAllPilotsMode(): boolean {
    return this.isMultiPilotMode && this.multiPilotIsAll;
  }

  private get isSubsetMultiPilotMode(): boolean {
    return this.isMultiPilotMode && !this.multiPilotIsAll;
  }

  /** Currently focused single timer ID (`null` when All or 2+ timers are selected). */
  public get focusedGateId(): number | null {
    return this.focus;
  }

  /** Single selected timer ID when exactly 1 timer is checked, otherwise null ("All" or 2+ compared timers). */
  private get focus(): number | null {
    return this.selectedGates.size === 1 ? this.selectedGates.values().next().value ?? null : null;
  }

  private set focus(gateId: number | null) {
    this.selectedGates.clear();
    if (gateId !== null && gateId > 0) {
      this.selectedGates.add(gateId);
    }
  }

  private get selectedGatesKey(): string {
    return this.selectedGates.size === 0
      ? "all"
      : Array.from(this.selectedGates)
          .sort((a, b) => a - b)
          .join(",");
  }

  /** True when "All timers" is active on a multi-timer track (`selectedGates` empty and `focus === null`). */
  private get isAllTimersMode(): boolean {
    return this.focus === null && this.selectedGates.size === 0 && this.store.nodes.length > 0;
  }

  /** True when a single timer or "All timers" is selected so right-edge Enter/Exit threshold pills can be dragged (works live without pausing or unlocking!). */
  private get canEditLines(): boolean {
    return (this.focus !== null || this.isAllTimersMode) && !this.store.isHistoricalTrack;
  }

  /** Returns true when `gateId` overrides the track-wide ("All timers") threshold for the active pilot selection. */
  private isGateThresholdOverridden(gateId: number): boolean {
    const slots = this.isMultiPilotMode
      ? this.multiPilotIsAll
        ? []
        : [...(this.multiPilotSlots ?? [])]
      : [this.activePilotSlot];
    return gateHasThresholdOverride(this.store, gateId, slots, this.isAllPilotsMode);
  }

  /** Pilot slots targeted by threshold edits: `[0]` when on "All", `[...multiPilotSlots]` for checked pilot subsets, or `[activePilotSlot]`. */
  private get targetThresholdSlots(): number[] {
    if (this.isMultiPilotMode) {
      return this.multiPilotIsAll ? [0] : [...(this.multiPilotSlots ?? [])];
    }
    return [this.activePilotSlot];
  }

  /** True when unlocked and paused (or viewing a stopped Practice pack), enabling crossing-line dragging & deletion across single or all timers. */
  private get canEditCrossings(): boolean {
    const canModifyCrossings =
      !this.chartLinesLocked &&
      this.shownGates.length > 0 &&
      !this.isMultiPilotMode &&
      (this.contextMode === "practice" || !this.store.isHistoricalTrack);
    return canModifyCrossings && (this.endUs !== null || !this.store.isScopeLive);
  }

  /** Cancels click-to-place `+` mode if armed; returns true when disarmed. */
  public cancelAddCrossingMode(): boolean {
    if (!this.addCrossingArmed) return false;
    this.addCrossingArmed = false;
    this.pendingPlaceCrossing = null;
    this.renderControls();
    return true;
  }

  private get isAiDetectorMode(): boolean {
    return isAiDetectorActive(this.store, this.hwMode);
  }

  private get hasRfSensitivityControl(): boolean {
    return isSlapRFMode(this.hwMode);
  }

  private isDraggingTuneSensitivity = false;
  private isDraggingTuneSmoothing = false;
  private tuneSensPushTimer: number | null = null;
  private pendingTuneSensitivityPct: number | null = null;
  private displayRssiScratch = new Float32Array(256);

  private get effectiveSmoothingPct(): number {
    return isSlapRFMode(this.hwMode)
      ? resolveRssiSmoothingPct(this.store.rssiSmoothingPct)
      : DEFAULT_RSSI_SMOOTHING_PCT;
  }

  private get activePilotSlot(): number {
    if (this.multiPilotSlots && this.multiPilotSlots.length > 0) {
      return this.multiPilotSlots[0];
    }
    return this.pilotSlotOverride !== null ? this.pilotSlotOverride : this.store.selectedPilot;
  }

  public setPilotSlotOverride(slotIndex: number | null): void {
    if (this.pilotSlotOverride === slotIndex && !this.isMultiPilotMode) {
      this.renderTuningDrawer();
      return;
    }
    this.pilotSlotOverride = slotIndex;
    this.multiPilotSlots = null;
    this.multiPilotIsAll = false;
    this.tags = [];
    this.stickyPassRowByKey.clear();
    this.cachedLabelRows = new Map();
    this.lastLabelLayoutSig = "";
    this.calibMessage = "";
    this.calibMessageShort = "";
    this.smoothYMin = null;
    this.smoothYMax = null;
    this.renderControls();
    this.renderCalib();
    this.renderLegend();
    this.renderTuningDrawer();
  }

  public setMultiPilotSlots(slotIndices: number[] | null, isAllPilots = true): void {
    const next =
      slotIndices && slotIndices.length > 0
        ? Array.from(new Set(slotIndices.filter((n) => n > 0)))
        : null;
    const nextIsAll = Boolean(next && isAllPilots);
    const prev = this.multiPilotSlots;
    const same =
      this.multiPilotIsAll === nextIsAll &&
      ((prev === null && next === null) ||
        (prev !== null &&
          next !== null &&
          prev.length === next.length &&
          prev.every((v, idx) => v === next[idx])));
    if (same) {
      this.renderTuningDrawer();
      return;
    }
    this.multiPilotSlots = next;
    this.multiPilotIsAll = nextIsAll;
    if (next !== null) {
      this.pilotSlotOverride = null;
    }
    this.tags = [];
    this.stickyPassRowByKey.clear();
    this.cachedLabelRows = new Map();
    this.lastLabelLayoutSig = "";
    this.calibMessage = "";
    this.calibMessageShort = "";
    this.smoothYMin = null;
    this.smoothYMax = null;
    this.renderControls();
    this.renderCalib();
    this.renderLegend();
    this.renderTuningDrawer();
  }

  private computeIsMobileLayout(): boolean {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 860px)").matches
    );
  }

  private get isMobileLayout(): boolean {
    return this.mobileLayoutCached;
  }

  private get padL(): number {
    return this.isMobileLayout ? 26 : PAD.l;
  }

  private get padT(): number {
    return this.isMobileLayout ? 6 : PAD.t;
  }

  /** Right padding: threshold tags now sit inside the right edge of the plot. */
  private get padR(): number {
    return this.isMobileLayout ? 4 : 16;
  }

  /** The gates drawn on the chart: all of them, or the checked timer subset. */
  private get shownGates() {
    return this.selectedGates.size === 0
      ? this.store.nodes
      : this.store.nodes.filter((p) => this.selectedGates.has(p.gateId));
  }

  constructor(el: HTMLElement, store: AppStore, api: ApiClient, options?: PilotRssiChartOptions) {
    super(el);
    this.store = store;
    this.api = api;
    this.contextMode = options?.contextMode ?? "practice";
    this.onFocusGateChange = options?.onFocusGateChange;
    this.hideRulesDrawer = Boolean(options?.hideRulesDrawer);
    this.hideGateLegend = Boolean(options?.hideGateLegend);
    this.onViewportSync = options?.onViewportSync;
    this.mobileLayoutCached = this.computeIsMobileLayout();
    if (options?.lapWindow) {
      const minUs = Math.max(0, Math.round(options.lapWindow.minUs));
      const maxUs = Math.max(minUs + MIN_WINDOW_US, Math.round(options.lapWindow.maxUs));
      this.lapWindow = {
        minUs,
        maxUs,
        passMinUs: Math.max(minUs, Math.round(options.lapWindow.passMinUs ?? minUs)),
        passMaxUs: Math.min(maxUs, Math.round(options.lapWindow.passMaxUs ?? maxUs)),
        canStepLap: options.lapWindow.canStepLap,
        onStepLap: options.lapWindow.onStepLap,
      };
      this.autoX = true;
      this.windowUs = this.defaultWindowUs;
      this.refUs = maxUs;
      this.endUs = maxUs;
      if (options.lapWindow.initialFocusGateId !== undefined) {
        this.focus = options.lapWindow.initialFocusGateId;
      }
    } else if (!this.hideGateLegend) {
      this.loadChartPrefs();
    }
    el.classList.add("scope-root");
    if (this.lapWindow) {
      el.classList.add("is-lap-locked");
    }
    el.innerHTML = `
      <div class="scope-graph-box">
        <div class="scope-toolbar">
          <div class="scope-chart-left-actions" data-slot="chart-left-actions"${this.lapWindow ? "" : " hidden"}>
            <button class="scope-chart-action-btn" type="button" data-act="prev-lap" title="Previous lap (←)" aria-label="Previous lap">${icons.chevronLeft(15)}</button>
          </div>
          <div class="scope-chart-center-actions" data-slot="chart-center-actions"${this.lapWindow ? "" : " hidden"}>
            <button class="scope-chart-action-btn" type="button" data-act="reset-view" title="Center and reset view" aria-label="Center and reset view">${icons.maximize(14)}</button>
          </div>
          <div class="scope-transport" role="group" aria-label="Signal playback and pass navigation"${this.lapWindow ? " hidden" : ""}>
            <button class="btn btn-sm btn-ghost scope-step-btn" type="button" data-act="prev" title="Previous pass (←)">
              ${icons.chevronLeft(16)}<span class="scope-step-text-full">Prev pass</span><span class="scope-step-text-short">Prev</span>
            </button>
            <button class="btn btn-sm scope-live-btn" type="button" data-act="live"${this.lapWindow ? " hidden" : ""}></button>
            <button class="btn btn-sm btn-ghost scope-step-btn" type="button" data-act="next" title="Next pass (→)">
              <span class="scope-step-text-full">Next pass</span><span class="scope-step-text-short">Next</span>${icons.chevronRight(16)}
            </button>
          </div>
          <div class="scope-chart-right-actions" data-slot="chart-right-actions">
            <div class="scope-chart-overlay-actions" data-slot="chart-actions" hidden>
              <button class="scope-chart-action-btn" type="button" data-act="add-crossing" title="Unlock chart lines to add crossings" aria-label="Add crossing" disabled>${icons.plus(15)}</button>
              <button class="scope-chart-action-btn is-locked" type="button" data-act="toggle-chart-lock" aria-pressed="false" title="Unlock chart lines to adjust thresholds or crossings" aria-label="Unlock chart lines">${icons.lock(14)}</button>
            </div>
            <button class="scope-chart-action-btn" type="button" data-act="next-lap" title="Next lap (→)" aria-label="Next lap"${this.lapWindow ? "" : " hidden"}>${icons.chevronRight(15)}</button>
          </div>
        </div>
        <div class="canvas-host canvas-host-md scope-canvas" data-slot="chart" tabindex="0"
             aria-label="Signal chart. Space pauses, arrow keys jump between passes."></div>
        <div class="scope-bottom-bar">
          <div class="scope-axis-controls" data-slot="axis-controls" role="group" aria-label="X and Y axis scale controls"></div>
          <span class="scope-hint" data-slot="hint"></span>
          <span class="scope-drag-readout mono" data-slot="drag-readout" hidden></span>
        </div>
      </div>
      <div class="channel-legend" data-slot="legend"></div>
      <div class="scope-calib" data-slot="calib"></div>
      <div class="scope-tune-drawer is-mobile-closed" data-slot="tune-drawer"></div>`;

    this.tuneDrawerEl = this.slot("tune-drawer");
    if (this.hideGateLegend) {
      this.slot("legend").style.display = "none";
    }
    if (this.hideRulesDrawer) {
      this.tuneDrawerEl.style.display = "none";
    } else if (options?.tuneDrawerHost) {
      options.tuneDrawerHost.appendChild(this.tuneDrawerEl);
    }
    this.onDispose(() => {
      if (this.tuneDrawerCloseTimer !== null) {
        window.clearTimeout(this.tuneDrawerCloseTimer);
        this.tuneDrawerCloseTimer = null;
      }
      if (this.tuneSensPushTimer !== null) {
        window.clearTimeout(this.tuneSensPushTimer);
        this.tuneSensPushTimer = null;
      }
      for (const tid of this.calibSpinTimers) {
        window.clearTimeout(tid);
      }
      this.calibSpinTimers.clear();
      this.calibratingGates.clear();
      if (this.tuneDrawerEl.parentElement && this.tuneDrawerEl.parentElement !== this.el) {
        this.tuneDrawerEl.remove();
      }
    });

    const host = this.slot("chart");
    const surface = new CanvasSurface(host, (ctx, w, h) => this.draw(ctx, w, h));
    this.onDispose(() => surface.destroy());

    // Close open axis dropdown menu when clicking outside
    this.listen(window as unknown as HTMLElement, "pointerdown", (e: PointerEvent) => {
      if (!this.openAxisMenu) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest("[data-axis-pill]")) return;
      this.openAxisMenu = null;
      this.renderControls();
    });

    const handleTuneClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>(
        "[data-tune-act], [data-tune-beep-mode], [data-tune-step], [data-tune-reset-key], [data-tune-override-toggle]"
      );
      if (!btn) return;
      if (btn.dataset.tuneAct === "close") {
        this.dismissMobileTuneDrawer();
        return;
      }
      if (btn.dataset.tuneAct === "restore-defaults") {
        void this.restoreScopeTuneDefaults();
        return;
      }
      if (btn.dataset.tuneBeepMode) {
        void this.setTuneBeepMode(btn.dataset.tuneBeepMode as CrossingBeepMode);
        return;
      }
      if (btn.dataset.tuneAct === "reset-beep") {
        void this.resetTuneBeep();
        return;
      }
      if (btn.dataset.tuneAct === "reset-sensitivity") {
        void this.resetTuneSensitivity();
        return;
      }
      if (btn.dataset.tuneAct === "reset-smoothing") {
        this.store.setRssiSmoothingPct(DEFAULT_RSSI_SMOOTHING_PCT);
        this.renderTuningDrawer();
        return;
      }
      if (btn.dataset.tuneOverrideToggle) {
        const key = btn.dataset.tuneOverrideToggle as GateRuleKey;
        const row = btn.closest<HTMLElement>(".rule-row");
        const input = row?.querySelector<HTMLInputElement>(`input[data-tune-input="${key}"]`);
        if (row && input) {
          if (input.disabled) {
            input.disabled = false;
            row.classList.add("is-overridden");
            btn.classList.add("is-active");
            btn.setAttribute("aria-pressed", "true");
            btn.innerHTML = icons.reset(17);
            input.focus();
            const raw = Number(input.value);
            if (Number.isFinite(raw)) {
              void this.applyTuneRuleValue(key, raw);
            }
          } else {
            input.blur();
            void this.resetSingleTuneRule(key);
          }
        }
        return;
      }
      if (btn.dataset.tuneResetKey) {
        void this.resetSingleTuneRule(btn.dataset.tuneResetKey as GateRuleKey);
        return;
      }
      if (btn.dataset.tuneStep && btn.dataset.tuneKey) {
        const deltaDir = Number(btn.dataset.tuneStep);
        const key = btn.dataset.tuneKey as GateRuleKey;
        void this.stepTuneRule(key, deltaDir);
      }
    };
    this.listen(this.tuneDrawerEl, "click", handleTuneClick);

    let drawerSwipeStartY: number | null = null;
    this.listen(this.tuneDrawerEl, "pointerdown", (e: PointerEvent) => {
      if (!this.isMobileLayout || !this.tuneDrawerOpen || this.tuneDrawerClosing) return;
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest(".scope-tune-mobile-handle-bar, .scope-tune-head")) return;
      if (target.closest("button:not(.pilot-dir-mobile-drawer-handle)")) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      drawerSwipeStartY = e.clientY;
    });
    this.listen(window as unknown as HTMLElement, "pointermove", (e: PointerEvent) => {
      if (drawerSwipeStartY === null) return;
      const dy = e.clientY - drawerSwipeStartY;
      if (dy >= 22) {
        drawerSwipeStartY = null;
        this.dismissMobileTuneDrawer();
      }
    });
    const endDrawerSwipe = () => {
      drawerSwipeStartY = null;
      if (this.isDraggingTuneSmoothing) {
        this.isDraggingTuneSmoothing = false;
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && active.hasAttribute("data-tune-smoothing")) {
          active.blur();
        }
        this.renderTuningDrawer();
      }
      if (this.isDraggingTuneSensitivity) {
        this.isDraggingTuneSensitivity = false;
        this.flushPendingTuneSensitivity();
        const active = document.activeElement;
        if (active instanceof HTMLInputElement && active.hasAttribute("data-tune-sensitivity")) {
          active.blur();
        }
        this.renderLegend();
        this.renderTuningDrawer();
      }
    };
    this.listen(window as unknown as HTMLElement, "pointerup", endDrawerSwipe);
    this.listen(window as unknown as HTMLElement, "pointercancel", endDrawerSwipe);

    this.listen(this.tuneDrawerEl, "pointerdown", (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement && target.hasAttribute("data-tune-sensitivity")) {
        this.isDraggingTuneSensitivity = true;
      } else if (target instanceof HTMLInputElement && target.hasAttribute("data-tune-smoothing")) {
        this.isDraggingTuneSmoothing = true;
      }
    });

    this.listen(this.tuneDrawerEl, "input", (e) => {
      const target = e.target;
      if (target instanceof HTMLInputElement && target.hasAttribute("data-tune-smoothing")) {
        const rawPct = Math.max(0, Math.min(100, Number(target.value)));
        if (!Number.isFinite(rawPct)) return;
        const pct = Math.round(rawPct);
        target.style.setProperty("--range-pct", `${rawPct}%`);
        const cardEl = target.closest<HTMLElement>('[data-tune-card="rssiSmoothingPct"]');
        const readoutEl = cardEl?.querySelector<HTMLElement>("[data-tune-smooth-readout]");
        if (readoutEl) {
          readoutEl.textContent = formatRssiSmoothingReadout(pct);
        }
        cardEl?.classList.toggle("is-overridden", pct !== DEFAULT_RSSI_SMOOTHING_PCT);
        this.store.setRssiSmoothingPct(pct);
        return;
      }
      if (!(target instanceof HTMLInputElement) || !target.hasAttribute("data-tune-sensitivity")) return;
      const rawPct = Math.max(0, Math.min(100, Number(target.value)));
      if (!Number.isFinite(rawPct)) return;
      const pct = Math.round(rawPct);
      target.style.setProperty("--range-pct", `${rawPct}%`);
      const cardEl = target.closest<HTMLElement>('[data-tune-card="rfSensitivityPct"]');
      const readoutEl = cardEl?.querySelector<HTMLElement>("[data-tune-sens-readout]");
      if (readoutEl) {
        readoutEl.textContent = `${pct}% · ${formatRfSensitivityDeltaDb(pct)}`;
      }
      const targetGateId = this.activeTuneGateId;
      const inherited =
        targetGateId === null
          ? DEFAULT_RF_SENSITIVITY_PCT
          : resolveRfSensitivityPct(this.store.rules.rfSensitivityPct);
      cardEl?.classList.toggle("is-overridden", pct !== inherited);
      this.scheduleTuneSensitivityPush(pct);
    });

    this.listen(this.tuneDrawerEl, "focusin", (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement) || !target.dataset.tuneInput) return;
      target.dataset.originalValue = target.value;
    });

    this.listen(this.tuneDrawerEl, "beforeinput", (e: InputEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement) || !target.dataset.tuneInput) return;
      if (e.inputType === "insertLineBreak" || e.inputType === "insertParagraph") {
        e.preventDefault();
        target.blur();
      }
    });

    this.listen(this.tuneDrawerEl, "focusout", (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement) || !target.dataset.tuneInput) return;
      const trimmed = target.value.trim();
      if (trimmed === "" && target.dataset.originalValue !== undefined) {
        target.value = target.dataset.originalValue;
        return;
      }
      const key = target.dataset.tuneInput as GateRuleKey | undefined;
      if (key && trimmed !== "" && trimmed !== target.dataset.originalValue) {
        const raw = Number(trimmed);
        if (Number.isFinite(raw)) {
          target.dataset.originalValue = trimmed;
          void this.applyTuneRuleValue(key, raw);
        }
      }
    });

    this.listen(this.tuneDrawerEl, "change", (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (target.hasAttribute("data-tune-smoothing")) {
        const pct = Math.max(0, Math.min(100, Math.round(Number(target.value))));
        if (Number.isFinite(pct)) {
          this.isDraggingTuneSmoothing = false;
          this.store.setRssiSmoothingPct(pct);
          target.blur();
          this.renderTuningDrawer();
        }
        return;
      }
      if (target.hasAttribute("data-tune-sensitivity")) {
        const pct = Math.max(0, Math.min(100, Math.round(Number(target.value))));
        if (Number.isFinite(pct)) {
          this.pendingTuneSensitivityPct = pct;
          this.isDraggingTuneSensitivity = false;
          this.flushPendingTuneSensitivity();
          target.blur();
        }
        return;
      }
      const key = target.dataset.tuneInput as GateRuleKey | undefined;
      if (!key) return;
      if (target.value.trim() === "") return;
      const raw = Number(target.value);
      if (!Number.isFinite(raw)) return;
      target.dataset.originalValue = target.value.trim();
      void this.applyTuneRuleValue(key, raw);
    });

    this.listen(this.tuneDrawerEl, "keydown", (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement) || !target.dataset.tuneInput) return;
      if (e.key === "Enter" || e.keyCode === 13) {
        e.preventDefault();
        target.blur();
      } else if (e.key === "Escape") {
        target.value = target.dataset.originalValue ?? target.defaultValue;
        target.blur();
      }
    });

    this.listen(el, "click", (e) => {
      if (this.tuneDrawerEl.contains(e.target as Node)) return;
      const btn = (e.target as HTMLElement).closest<HTMLElement>(
        "[data-gate-check], [data-act], [data-window], [data-axis-act], [data-calib], [data-calib-gate], [data-tune-gate], [data-focus]"
      );
      if (!btn) return;
      if (btn.dataset.gateCheck) {
        e.stopPropagation();
        const gId = Number(btn.dataset.gateCheck);
        if (Number.isFinite(gId) && gId > 0) {
          const prevFocus = this.focus;
          const allGateIds = this.store.nodes.map((n) => n.gateId);
          if (this.selectedGates.size === 0) {
            if (allGateIds.length <= 1) return;
            for (const id of allGateIds) {
              if (id !== gId) this.selectedGates.add(id);
            }
          } else if (this.selectedGates.has(gId)) {
            if (this.selectedGates.size <= 1) return;
            this.selectedGates.delete(gId);
          } else {
            this.selectedGates.add(gId);
            if (allGateIds.length > 0 && allGateIds.every((id) => this.selectedGates.has(id))) {
              this.selectedGates.clear();
            }
          }
          if (this.focus === null) {
            this.tuneDrawerOpen = false;
            this.tuningGateId = null;
          } else {
            this.addCrossingArmed = false;
            this.pendingPlaceCrossing = null;
            if (this.tuneDrawerOpen) {
              this.tuningGateId = this.focus;
            } else {
              this.tuningGateId = null;
            }
          }
          this.calibMessage = "";
          this.calibMessageShort = "";
          this.saveChartPrefs();
          this.renderControls();
          this.renderCalib();
          this.renderLegend();
          this.renderTuningDrawer();
          if (this.focus !== prevFocus) {
            this.onFocusGateChange?.(this.focus);
          }
        }
        return;
      }
      if (btn.dataset.calibGate) {
        e.stopPropagation();
        if (btn.dataset.calibBusy === "1" || btn.getAttribute("aria-disabled") === "true") {
          return;
        }
        const rawGate = btn.dataset.calibGate;
        const gId = rawGate === "all" ? null : Number(rawGate);
        if (gId !== null && this.calibratingGates.has(gId)) {
          return;
        }
        const mode = btn.dataset.calibMode === "reset" ? "reset" : "auto";
        const prevFocus = this.focus;
        if (gId !== null && this.focus !== gId) {
          this.focus = gId;
          if (this.tuneDrawerOpen) {
            this.tuningGateId = gId;
          }
          this.saveChartPrefs();
        }
        if (mode === "reset") {
          void this.resetToDefault(gId);
        } else {
          void this.autoCalibrate(gId);
        }
        this.renderControls();
        this.renderCalib();
        this.renderLegend();
        this.renderTuningDrawer();
        if (this.focus !== prevFocus) {
          this.onFocusGateChange?.(this.focus);
        }
        return;
      }
      if (btn.dataset.tuneGate) {
        e.stopPropagation();
        const rawGate = btn.dataset.tuneGate;
        const nextTuneId: number | "all" = rawGate === "all" ? "all" : Number(rawGate);
        if (this.tuneDrawerOpen && this.tuningGateId === nextTuneId && !this.tuneDrawerClosing) {
          this.dismissMobileTuneDrawer();
          return;
        }
        if (this.tuneDrawerCloseTimer !== null) {
          window.clearTimeout(this.tuneDrawerCloseTimer);
          this.tuneDrawerCloseTimer = null;
        }
        this.tuneDrawerClosing = false;
        this.tuneDrawerEl.classList.remove("is-closing");
        this.tuneDrawerOpen = true;
        this.tuningGateId = nextTuneId;
        const prevFocus = this.focus;
        if (nextTuneId === "all") {
          if (this.selectedGates.size === 1) {
            this.focus = null;
            this.calibMessage = "";
            this.calibMessageShort = "";
            this.saveChartPrefs();
          }
        } else if (this.focus !== nextTuneId) {
          this.focus = nextTuneId;
          this.calibMessage = "";
          this.calibMessageShort = "";
          this.saveChartPrefs();
        }
        if (
          document.activeElement instanceof HTMLElement &&
          this.tuneDrawerEl.contains(document.activeElement)
        ) {
          document.activeElement.blur();
        }
        this.renderControls();
        this.renderCalib();
        this.renderLegend();
        this.renderTuningDrawer();
        if (this.focus !== prevFocus) {
          this.onFocusGateChange?.(this.focus);
        }
        return;
      }
      if (btn.dataset.focus) {
        if (
          document.activeElement instanceof HTMLElement &&
          this.tuneDrawerEl.contains(document.activeElement)
        ) {
          document.activeElement.blur();
        }
        const prevFocus = this.focus;
        this.focus = btn.dataset.focus === "all" ? null : Number(btn.dataset.focus);
        if (this.focus === null) {
          this.tuneDrawerOpen = false;
          this.tuningGateId = null;
        } else {
          this.addCrossingArmed = false;
          this.pendingPlaceCrossing = null;
          if (this.tuneDrawerOpen) {
            this.tuningGateId = this.focus;
          } else {
            this.tuningGateId = null;
          }
        }
        this.calibMessage = "";
        this.calibMessageShort = "";
        this.saveChartPrefs();
        this.renderControls();
        this.renderCalib();
        this.renderLegend();
        this.renderTuningDrawer();
        if (this.focus !== prevFocus) {
          this.onFocusGateChange?.(this.focus);
        }
      } else if (btn.dataset.axisAct === "toggle-menu") {
        const menu = btn.dataset.menu as "rssi-x" | "rssi-y";
        this.openAxisMenu = this.openAxisMenu === menu ? null : menu;
        this.renderControls();
      } else if (btn.dataset.axisAct === "auto-x") {
        this.autoX = true;
        this.windowUs = this.defaultWindowUs;
        if (this.lapWindow) {
          this.refUs = this.lapWindow.maxUs;
          this.endUs = this.lapWindow.maxUs;
        }
        this.openAxisMenu = null;
        this.saveChartPrefs();
        this.renderControls();
      } else if (btn.dataset.axisAct === "auto-y") {
        this.autoY = true;
        this.smoothYMin = null;
        this.smoothYMax = null;
        this.openAxisMenu = null;
        this.saveChartPrefs();
        this.renderControls();
      } else if (btn.dataset.axisAct === "floor-y") {
        this.autoY = false;
        this.yMin = this.isLapRF ? 250 : this.isRH ? 0 : -98;
        this.yMax = this.isLapRF ? 1400 : this.isRH ? 110 : -64;
        this.smoothYMin = this.yMin;
        this.smoothYMax = this.yMax;
        this.openAxisMenu = null;
        this.saveChartPrefs();
        this.renderControls();
      } else if (btn.dataset.axisAct === "full-y") {
        this.autoY = false;
        this.yMin = this.defYMin;
        this.yMax = this.defYMax;
        this.smoothYMin = this.yMin;
        this.smoothYMax = this.yMax;
        this.openAxisMenu = null;
        this.saveChartPrefs();
        this.renderControls();
      } else if (btn.dataset.window) {
        this.openAxisMenu = null;
        this.setWindow(Number(btn.dataset.window) * 1e6, false);
      } else if (btn.dataset.calib === "auto") void this.autoCalibrate();
      else if (btn.dataset.calib === "reset") void this.resetToDefault();
      else if (btn.dataset.act === "reset-view") this.resetAxesToAuto();
      else if (btn.dataset.act === "prev-lap") this.lapWindow?.onStepLap?.(-1);
      else if (btn.dataset.act === "next-lap") this.lapWindow?.onStepLap?.(1);
      else if (btn.dataset.act === "toggle-chart-lock") this.toggleChartLock();
      else if (btn.dataset.act === "add-crossing") void this.addManualCrossing();
      else if (btn.dataset.act === "live") this.toggleLive();
      else if (btn.dataset.act) this.jump(btn.dataset.act === "prev" ? -1 : 1);
    });

    this.listen(el, "keydown", (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        target.hasAttribute("data-calib-gate") ||
        target.hasAttribute("data-tune-gate") ||
        target.hasAttribute("data-gate-check")
      ) {
        e.preventDefault();
        e.stopPropagation();
        target.click();
      }
    });

    this.listen(host, "keydown", (e) => {
      if (e.key === "Escape" && this.cancelAddCrossingMode()) {
        e.preventDefault();
        return;
      }
      if (e.key === " ") this.toggleLive();
      else if (e.key === "ArrowLeft") {
        if (this.lapWindow?.onStepLap) this.lapWindow.onStepLap(-1);
        else this.jump(-1);
      } else if (e.key === "ArrowRight") {
        if (this.lapWindow?.onStepLap) this.lapWindow.onStepLap(1);
        else this.jump(1);
      } else return;
      e.preventDefault();
    });

    let lastTapTime = 0;
    let lastTapX = 0;
    let lastTapY = 0;
    let tapCandidate: {
      pointerId: number;
      startX: number;
      startY: number;
      startMs: number;
      moved: boolean;
    } | null = null;
    const touchPts = new Map<number, PinchPoint & { clientX: number; clientY: number }>();
    let pinchState: {
      id1: number;
      id2: number;
      p1Start: PinchPoint;
      p2Start: PinchPoint;
      p1ClientStart: PinchPoint;
      p2ClientStart: PinchPoint;
      lastMidClientY: number;
      pageScrollLocked: boolean;
      pinchLocked: boolean;
      wasLive: boolean;
      startEndUs: number;
      startWindowUs: number;
      startYMin: number;
      startYMax: number;
      anchorXFrac: number;
      anchorYFrac: number;
    } | null = null;

    this.listen(host, "dblclick", (e) => {
      if ((e.target as HTMLElement | null)?.closest("[data-slot='chart-actions']")) return;
      this.resetAxesToAuto();
    });

    const onWheel = (e: WheelEvent) => {
      const wf = computeWheelZoomFactors(e);
      if (!wf) return;
      e.preventDefault();
      const r = host.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const xFrac = Math.max(0, Math.min(1, (x - this.padL) / Math.max(10, this.plot.w)));
      const yFrac = Math.max(0, Math.min(1, 1 - (y - this.padT) / Math.max(10, this.plot.h)));

      if (wf.mode === "x" || wf.mode === "xy") {
        const prevWin = this.windowUs;
        const prevEnd = this.viewEnd();
        const nextWin = Math.max(MIN_WINDOW_US, Math.min(this.maxAllowedWindowUs, prevWin * wf.xSpanFactor));
        this.autoX = Boolean(this.lapWindow && Math.abs(nextWin - this.maxAllowedWindowUs) < 5_000);
        this.windowUs = nextWin;
        if (this.endUs !== null) {
          const anchorUs = prevEnd - (1 - xFrac) * prevWin;
          this.endUs = this.clampEnd(anchorUs + (1 - xFrac) * nextWin);
        }
      }
      if (wf.mode === "y" || wf.mode === "xy") {
        this.applyDbmStretch(this.yMin, this.yMax, yFrac, wf.ySpanFactor);
      }
      this.saveChartPrefs();
      this.renderControls();
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    this.onDispose(() => host.removeEventListener("wheel", onWheel));

    this.listen(host, "pointerdown", (e) => {
      if ((e.target as HTMLElement | null)?.closest("[data-slot='chart-actions']")) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;

      try {
        host.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic / already-released pointers can't be captured; dragging still works.
      }
      const r = host.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;

      if (e.pointerType === "touch") {
        touchPts.set(e.pointerId, { x, y, clientX: e.clientX, clientY: e.clientY });
        if (touchPts.size === 1) {
          tapCandidate = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            startMs: performance.now(),
            moved: false,
          };
        } else {
          tapCandidate = null;
          lastTapTime = 0;
        }
        if (touchPts.size >= 2) {
          this.tagDrag = null;
          this.crossingDrag = null;
          this.drag = null;
          this.yZoomBox = null;
          this.hoverX = null;
          this.hoverY = null;
          host.classList.remove("is-over-crossing");
          const [[id1, pt1], [id2, pt2]] = Array.from(touchPts.entries());
          const midX = (pt1.x + pt2.x) * 0.5;
          const midY = (pt1.y + pt2.y) * 0.5;
          pinchState = {
            id1,
            id2,
            p1Start: { x: pt1.x, y: pt1.y },
            p2Start: { x: pt2.x, y: pt2.y },
            p1ClientStart: { x: pt1.clientX, y: pt1.clientY },
            p2ClientStart: { x: pt2.clientX, y: pt2.clientY },
            lastMidClientY: (pt1.clientY + pt2.clientY) * 0.5,
            pageScrollLocked: false,
            pinchLocked: false,
            wasLive: this.endUs === null,
            startEndUs: this.viewEnd(),
            startWindowUs: this.windowUs,
            startYMin: this.yMin,
            startYMax: this.yMax,
            anchorXFrac: Math.max(0, Math.min(1, (midX - this.padL) / Math.max(10, this.plot.w))),
            anchorYFrac: Math.max(0, Math.min(1, 1 - (midY - this.padT) / Math.max(10, this.plot.h))),
          };
          host.classList.add("is-dragging");
          return;
        }
      }

      this.hoverX = x;
      this.hoverY = y;
      const isTouch = e.pointerType === "touch";

      const grabbedBox = this.tagBoxAt(x, y, isTouch);
      if (grabbedBox !== null) {
        const curDbm =
          grabbedBox.kind === "enter"
            ? this.thresholdOf(grabbedBox.gateId).dbm
            : this.exitThresholdOf(grabbedBox.gateId).dbm;
        this.tagDrag = {
          gateId: grabbedBox.gateId,
          kind: grabbedBox.kind,
          dbm: curDbm,
          grabOffsetPy: y - grabbedBox.lineY,
        };
        host.classList.add("is-dragging", "is-over-tag");
        return;
      }

      const grabbedCrossing = this.crossingAt(x, y, isTouch);
      if (grabbedCrossing !== null) {
        if (grabbedCrossing.inDelete || grabbedCrossing.box.isFiltered) {
          this.pendingDeleteCrossing = { box: grabbedCrossing.box, startX: x, startY: y };
          host.classList.add("is-over-crossing-delete");
          return;
        }
        const bounds = this.crossingBoundsFor(
          grabbedCrossing.box.eventId,
          grabbedCrossing.box.slotIndex,
          grabbedCrossing.box.gateId,
          grabbedCrossing.box.origTsUs
        );
        this.crossingDrag = {
          eventId: grabbedCrossing.box.eventId,
          gateId: grabbedCrossing.box.gateId,
          slotIndex: grabbedCrossing.box.slotIndex,
          title: grabbedCrossing.box.title,
          origTsUs: grabbedCrossing.box.origTsUs,
          tsUs: grabbedCrossing.box.tsUs,
          minTsUs: bounds.minTsUs,
          maxTsUs: bounds.maxTsUs,
          grabOffsetPx: grabbedCrossing.inPill ? x - grabbedCrossing.box.lineX : 0,
          isBreak: grabbedCrossing.box.isBreak,
        };
        host.classList.add("is-dragging", "is-over-crossing");
        return;
      }

      if (
        this.addCrossingArmed &&
        this.canEditCrossings &&
        x >= this.padL &&
        x <= this.padL + this.plot.w &&
        y >= this.padT &&
        y <= this.padT + this.plot.h
      ) {
        this.pendingPlaceCrossing = { startX: x, startY: y };
      } else {
        this.pendingPlaceCrossing = null;
      }

      const yAxisW = isTouch ? (this.isMobileLayout ? 36 : 54) : this.padL;
      const xAxisH = isTouch ? 34 : PAD.b;

      if (x < yAxisW) {
        // Dragging on left Y-axis stretches/shrinks the dBm scale smoothly
        const yFrac = Math.max(0, Math.min(1, 1 - (y - this.padT) / Math.max(10, this.plot.h)));
        this.drag = {
          mode: "ystretch",
          startY: y,
          startYMin: this.yMin,
          startYMax: this.yMax,
          anchorFrac: yFrac,
        };
        host.classList.add("is-dragging", "is-over-yaxis");
        return;
      }

      if (y >= r.height - xAxisH && x >= this.padL && x <= this.padL + this.plot.w) {
        // Dragging on bottom X-axis stretches/shrinks the time window smoothly
        const xFrac = Math.max(0, Math.min(1, (x - this.padL) / Math.max(10, this.plot.w)));
        this.drag = {
          mode: "xstretch",
          startX: x,
          startEndUs: this.viewEnd(),
          startWindowUs: this.windowUs,
          anchorFrac: xFrac,
        };
        host.classList.add("is-dragging", "is-over-axis");
        return;
      }

      if (e.shiftKey) {
        this.drag = {
          mode: "ybox",
          startY: y,
        };
        this.yZoomBox = { y0: y, y1: y };
        host.classList.add("is-dragging");
        return;
      }

      this.drag = {
        mode: "pan",
        startX: x,
        startY: y,
        startEndUs: this.viewEnd(),
        startYMin: this.yMin,
        startYMax: this.yMax,
      };
      host.classList.add("is-dragging");
    });

    this.listen(host, "pointermove", (e) => {
      if (!this.crossingDrag && !this.tagDrag && !this.drag && (e.target as HTMLElement | null)?.closest("[data-slot='chart-actions']")) {
        this.hoverX = null;
        this.hoverY = null;
        host.classList.remove("is-over-tag", "is-over-axis", "is-over-yaxis", "is-over-crossing", "is-over-crossing-delete");
        return;
      }
      const r = host.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;

      if (e.pointerType === "touch" && touchPts.has(e.pointerId)) {
        touchPts.set(e.pointerId, { x, y, clientX: e.clientX, clientY: e.clientY });
        if (
          tapCandidate &&
          tapCandidate.pointerId === e.pointerId &&
          Math.hypot(e.clientX - tapCandidate.startX, e.clientY - tapCandidate.startY) > 12
        ) {
          tapCandidate.moved = true;
        }
        if (pinchState) {
          const p1Now = touchPts.get(pinchState.id1);
          const p2Now = touchPts.get(pinchState.id2);
          if (p1Now && p2Now) {
            const clientPinch = computeDirectionalPinch(
              pinchState.p1ClientStart,
              pinchState.p2ClientStart,
              { x: p1Now.clientX, y: p1Now.clientY },
              { x: p2Now.clientX, y: p2Now.clientY }
            );
            const curMidClientY = (p1Now.clientY + p2Now.clientY) * 0.5;
            const dyClient = curMidClientY - pinchState.lastMidClientY;
            pinchState.lastMidClientY = curMidClientY;
            const d1y = p1Now.clientY - pinchState.p1ClientStart.y;
            const d2y = p2Now.clientY - pinchState.p2ClientStart.y;
            const bothMovedSameVert = (d1y > 4 && d2y > 4) || (d1y < -4 && d2y < -4);

            if (
              !pinchState.pinchLocked &&
              (pinchState.pageScrollLocked || (clientPinch.mode === "page-scroll" && bothMovedSameVert))
            ) {
              pinchState.pageScrollLocked = true;
              scrollOuterPageBy(-dyClient, host);
              return;
            }
            const d0 = Math.hypot(
              pinchState.p2ClientStart.x - pinchState.p1ClientStart.x,
              pinchState.p2ClientStart.y - pinchState.p1ClientStart.y
            );
            const dNow = Math.hypot(p2Now.clientX - p1Now.clientX, p2Now.clientY - p1Now.clientY);
            if (Math.abs(dNow - d0) >= 14) {
              pinchState.pinchLocked = true;
            }

            const pinch = computeDirectionalPinch(pinchState.p1Start, pinchState.p2Start, p1Now, p2Now);
            if (pinch.mode === "page-scroll") {
              return;
            }
            if (pinch.mode === "x" || pinch.mode === "xy") {
              const nextWin = Math.max(
                MIN_WINDOW_US,
                Math.min(this.maxAllowedWindowUs, pinchState.startWindowUs * pinch.xSpanFactor)
              );
              this.autoX = Boolean(this.lapWindow && Math.abs(nextWin - this.maxAllowedWindowUs) < 5_000);
              this.windowUs = nextWin;
              if (!pinchState.wasLive) {
                const liveXFrac = Math.max(0, Math.min(1, (pinch.midX - this.padL) / Math.max(10, this.plot.w)));
                const anchorUs = pinchState.startEndUs - (1 - pinchState.anchorXFrac) * pinchState.startWindowUs;
                this.endUs = this.clampEnd(anchorUs + (1 - liveXFrac) * nextWin);
              } else if (Math.abs(pinch.midX - pinch.startMidX) > 18) {
                const dxMid = pinch.midX - pinch.startMidX;
                this.pauseAt(pinchState.startEndUs - (dxMid / Math.max(10, this.plot.w)) * nextWin);
              }
            }
            if (pinch.mode === "y" || pinch.mode === "xy") {
              this.applyDbmStretch(
                pinchState.startYMin,
                pinchState.startYMax,
                pinchState.anchorYFrac,
                pinch.ySpanFactor
              );
              const dyMid = pinch.midY - pinch.startMidY;
              if (Math.abs(dyMid) > 2) {
                const curSpan = this.yMax - this.yMin;
                const deltaDbm = (dyMid / Math.max(10, this.plot.h)) * curSpan;
                this.applyDbmPan(this.yMin, this.yMax, deltaDbm);
              }
            }
            this.renderControls();
          }
          return;
        }
      }

      this.hoverX = x;
      this.hoverY = y;

      if (this.crossingDrag) {
        const rawTs = Math.round(this.timeAt(x - this.crossingDrag.grabOffsetPx));
        this.crossingDrag.tsUs = Math.max(
          this.crossingDrag.minTsUs,
          Math.min(this.crossingDrag.maxTsUs, rawTs)
        );
        return;
      }

      if (this.tagDrag) {
        const rawDbm = this.dbmAt(y - this.tagDrag.grabOffsetPy);
        if (this.isLapRF) {
          this.tagDrag.dbm = Math.max(300, Math.min(3500, rawDbm));
        } else if (this.isRH) {
          if (this.tagDrag.kind === "enter") {
            const ex = this.exitThresholdOf(this.tagDrag.gateId).dbm;
            this.tagDrag.dbm = Math.max(Math.max(10, ex + 4), Math.min(250, rawDbm));
          } else {
            const en = this.thresholdOf(this.tagDrag.gateId).dbm;
            this.tagDrag.dbm = Math.max(6, Math.min(en - 4, rawDbm));
          }
        } else if (this.tagDrag.kind === "enter") {
          const ex = this.exitThresholdOf(this.tagDrag.gateId).dbm;
          this.tagDrag.dbm = Math.max(ex + 2, Math.min(-20, rawDbm));
        } else {
          const en = this.thresholdOf(this.tagDrag.gateId).dbm;
          this.tagDrag.dbm = Math.max(-100, Math.min(en - 2, rawDbm));
        }
        return;
      }

      if (!this.drag) {
        const isTouchMove = e.pointerType === "touch";
        const overTagBox = this.tagBoxAt(x, y, isTouchMove) !== null;
        const crossingHit = !overTagBox ? this.crossingAt(x, y, isTouchMove) : null;
        const overCrossingDelete = Boolean(crossingHit?.inDelete);
        const overCrossing = crossingHit !== null && !overCrossingDelete;
        const overTag = overTagBox;
        const overYAxis =
          !overTag &&
          !overCrossing &&
          !overCrossingDelete &&
          x < this.padL &&
          y >= this.padT &&
          y <= r.height - PAD.b;
        const overXAxis =
          !overTag &&
          !overCrossing &&
          !overCrossingDelete &&
          !overYAxis &&
          y >= r.height - PAD.b &&
          x >= this.padL &&
          x <= this.padL + this.plot.w;
        host.classList.toggle("is-over-tag", overTag);
        host.classList.toggle("is-over-crossing", overCrossing);
        host.classList.toggle("is-over-crossing-delete", overCrossingDelete);
        host.classList.toggle("is-over-yaxis", overYAxis);
        host.classList.toggle("is-over-axis", overXAxis);
        return;
      }

      if (this.drag.mode === "ystretch") {
        const dy = y - this.drag.startY;
        const factor = Math.exp(dy / 140);
        this.applyDbmStretch(this.drag.startYMin, this.drag.startYMax, this.drag.anchorFrac, factor);
        this.renderControls();
        return;
      }

      if (this.drag.mode === "xstretch") {
        const dx = x - this.drag.startX;
        const factor = Math.exp(-dx / 150);
        const nextUs = Math.max(MIN_WINDOW_US, Math.min(this.maxAllowedWindowUs, this.drag.startWindowUs * factor));
        this.autoX = Boolean(this.lapWindow && Math.abs(nextUs - this.maxAllowedWindowUs) < 5_000);
        const anchorUs = this.drag.startEndUs - (1 - this.drag.anchorFrac) * this.drag.startWindowUs;
        this.windowUs = nextUs;
        if (this.endUs !== null) {
          this.endUs = this.clampEnd(anchorUs + (1 - this.drag.anchorFrac) * nextUs);
        }
        this.renderControls();
        return;
      }

      if (this.drag.mode === "ybox") {
        this.yZoomBox = { y0: this.drag.startY, y1: y };
        return;
      }

      // mode === "pan"
      const dx = x - this.drag.startX;
      const dy = y - this.drag.startY;
      if (Math.abs(dx) >= 2 || this.endUs !== null) {
        this.pauseAt(this.drag.startEndUs - (dx / Math.max(10, this.plot.w)) * this.windowUs);
      }
      if (Math.abs(dy) > 3 || !this.autoY) {
        const ySpan = this.drag.startYMax - this.drag.startYMin;
        const deltaDbm = (dy / Math.max(10, this.plot.h)) * ySpan;
        this.applyDbmPan(this.drag.startYMin, this.drag.startYMax, deltaDbm);
      }
      this.renderControls();
    });

    const endDrag = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        const wasSingleCleanTap =
          e.type === "pointerup" &&
          pinchState === null &&
          touchPts.size === 1 &&
          tapCandidate !== null &&
          tapCandidate.pointerId === e.pointerId &&
          !tapCandidate.moved &&
          performance.now() - tapCandidate.startMs < 300;
        tapCandidate = null;
        touchPts.delete(e.pointerId);

        if (wasSingleCleanTap) {
          const now = performance.now();
          if (now - lastTapTime < 340 && Math.hypot(e.clientX - lastTapX, e.clientY - lastTapY) < 32) {
            lastTapTime = 0;
            this.drag = null;
            this.tagDrag = null;
            this.crossingDrag = null;
            this.yZoomBox = null;
            host.classList.remove("is-dragging", "is-over-axis", "is-over-yaxis", "is-over-crossing");
            this.resetAxesToAuto();
            return;
          }
          lastTapTime = now;
          lastTapX = e.clientX;
          lastTapY = e.clientY;
        }

        if (pinchState !== null) {
          const wasPageScroll = pinchState.pageScrollLocked;
          if (touchPts.size < 2) {
            pinchState = null;
            this.saveChartPrefs();
            this.renderControls();
            if (touchPts.size === 1 && !wasPageScroll) {
              const remPt = Array.from(touchPts.values())[0];
              this.drag = {
                mode: "pan",
                startX: remPt.x,
                startY: remPt.y,
                startEndUs: this.viewEnd(),
                startYMin: this.yMin,
                startYMax: this.yMax,
              };
            } else {
              host.classList.remove("is-dragging", "is-over-axis", "is-over-yaxis");
            }
          }
          return;
        }
      }

      if (this.pendingDeleteCrossing) {
        const pendingDel = this.pendingDeleteCrossing;
        this.pendingDeleteCrossing = null;
        const r = host.getBoundingClientRect();
        const ux = e.clientX - r.left;
        const uy = e.clientY - r.top;
        if (
          e.type !== "pointercancel" &&
          Math.hypot(ux - pendingDel.startX, uy - pendingDel.startY) <= 14
        ) {
          if (pendingDel.box.isBreak) {
            void this.deleteManualBreak(pendingDel.box.eventId);
          } else if (pendingDel.box.isFiltered) {
            void this.deleteManualFiltered(
              pendingDel.box.gateId,
              pendingDel.box.slotIndex,
              pendingDel.box.origTsUs,
              pendingDel.box.title
            );
          } else {
            void this.deleteManualCrossing(pendingDel.box.eventId, pendingDel.box.title);
          }
        }
      }
      if (this.pendingPlaceCrossing) {
        const pendingPlace = this.pendingPlaceCrossing;
        this.pendingPlaceCrossing = null;
        const r = host.getBoundingClientRect();
        const ux = e.clientX - r.left;
        const uy = e.clientY - r.top;
        if (
          e.type !== "pointercancel" &&
          this.addCrossingArmed &&
          Math.hypot(ux - pendingPlace.startX, uy - pendingPlace.startY) <= 8
        ) {
          const hit = this.nearestGateAtPoint(ux, uy);
          if (hit) {
            this.addCrossingArmed = false;
            this.drag = null;
            this.renderControls();
            void this.addManualCrossingForGate(hit.gateId, hit.tsUs);
          }
        }
      }
      if (this.crossingDrag) {
        const { eventId, gateId, title, tsUs, origTsUs, isBreak } = this.crossingDrag;
        this.crossingDrag = null;
        this.syncDragReadout(null);
        if (e.type !== "pointercancel" && Math.abs(tsUs - origTsUs) >= 5_000) {
          if (isBreak) {
            void this.saveManualBreak(eventId, tsUs);
          } else {
            void this.saveManualCrossing(eventId, gateId, title, tsUs, origTsUs);
          }
        }
      }
      if (this.tagDrag) {
        const { gateId, kind, dbm } = this.tagDrag;
        this.tagDrag = null;
        this.syncDragReadout(null);
        host.classList.remove("is-dragging", "is-over-tag");
        if (e.type !== "pointercancel") {
          const savedDbm =
            this.isLapRF || this.isRH ? Math.round(dbm) : Math.round(dbm * 10) / 10;
          const prev = kind === "enter" ? this.thresholdOf(gateId).dbm : this.exitThresholdOf(gateId).dbm;
          const forceSyncMixed =
            gateId === 0
              ? this.allTimersThresholdSummary().mixed
              : this.isMultiPilotMode && this.multiPilotThresholdSummary(gateId).mixed;
          if (Math.abs(savedDbm - prev) >= 0.05 || forceSyncMixed) {
            void this.saveManual(gateId, kind, savedDbm);
          }
        }
      }
      if (e.pointerType === "touch") {
        this.hoverX = null;
        this.hoverY = null;
      }
      if (this.drag) {
        if (this.drag.mode === "ybox" && this.yZoomBox) {
          const ya = Math.max(this.padT, Math.min(this.padT + this.plot.h, Math.min(this.yZoomBox.y0, this.yZoomBox.y1)));
          const yb = Math.max(this.padT, Math.min(this.padT + this.plot.h, Math.max(this.yZoomBox.y0, this.yZoomBox.y1)));
          if (yb - ya >= 10) {
            const dHigh = this.dbmAt(ya);
            const dLow = this.dbmAt(yb);
            if (dHigh - dLow >= (this.isLapRF ? 150 : this.isRH ? 16 : 4)) {
              this.autoY = false;
              this.yMin = Math.max(this.absYMin, dLow);
              this.yMax = Math.min(this.absYMax, dHigh);
              this.smoothYMin = this.yMin;
              this.smoothYMax = this.yMax;
            }
          }
        }
        this.drag = null;
        this.yZoomBox = null;
        this.saveChartPrefs();
        this.renderControls();
      }
      host.classList.remove(
        "is-dragging",
        "is-over-axis",
        "is-over-yaxis",
        "is-over-crossing",
        "is-over-crossing-delete"
      );
    };
    this.listen(host, "pointerup", endDrag);
    this.listen(host, "pointercancel", endDrag);
    this.listen(host, "pointerleave", () => {
      this.hoverX = null;
      this.hoverY = null;
      if (!this.drag && !this.crossingDrag) {
        host.classList.remove(
          "is-over-tag",
          "is-over-axis",
          "is-over-yaxis",
          "is-over-crossing",
          "is-over-crossing-delete"
        );
      }
    });

    const legendEl = this.slot("legend");
    const markLegendScroll = () => {
      this.legendScrollingUntilMs =
        (typeof performance !== "undefined" ? performance.now() : Date.now()) + 180;
    };
    legendEl.addEventListener("scroll", markLegendScroll, { passive: true });
    this.onDispose(() => legendEl.removeEventListener("scroll", markLegendScroll));

    const timer = window.setInterval(() => {
      if (document.hidden || !this.el.isConnected || this.plot.w <= 1) return;
      const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (nowMs < this.legendScrollingUntilMs) return;
      // Don't rebuild the chips under the pointer — that can swallow a click.
      if (!legendEl.matches(":hover")) this.renderLegend();
    }, LEGEND_REFRESH_MS);
    this.onDispose(() => window.clearInterval(timer));
    this.onDispose(
      store.subscribe(["selection"], () => {
        this.calibMessage = "";
        this.calibMessageShort = "";
        this.smoothYMin = null;
        this.smoothYMax = null;
        this.renderControls();
        this.renderCalib();
        this.renderLegend();
        this.renderTuningDrawer();
      })
    );
    this.onDispose(
      store.subscribe(["config", "status", "rules", "ml"], () => {
        this.syncHardwareModeScale();
        const prevSelCount = this.selectedGates.size;
        for (const gId of Array.from(this.selectedGates)) {
          if (!store.node(gId)) this.selectedGates.delete(gId);
        }
        if (this.selectedGates.size !== prevSelCount) {
          this.smoothYMin = null;
          this.smoothYMax = null;
        }
        if (this.tuningGateId !== null && !store.node(this.tuningGateId)) this.tuningGateId = null;
        this.renderControls();
        this.renderCalib();
        this.renderLegend();
        this.renderTuningDrawer();
      })
    );
    this.onDispose(
      store.subscribe(["laps", "crossings", "practice"], () => {
        this.renderCalib();
        this.renderLegend();
        if (this.tuningGateId !== null) {
          this.renderTuningDrawer();
        }
      })
    );
    this.listen(window as unknown as HTMLElement, "resize", () => {
      const nowMobile = this.computeIsMobileLayout();
      if (nowMobile !== this.mobileLayoutCached) {
        this.mobileLayoutCached = nowMobile;
        this.renderTuningDrawer();
      } else if (nowMobile && this.tuneDrawerOpen) {
        this.syncMobileDrawerTop(this.tuneDrawerEl);
      }
    });
    this.syncHardwareModeScale();
    this.renderControls();
    this.renderCalib();
    this.renderLegend();
    this.renderTuningDrawer();
  }

  // ---- view window & Y scale -------------------------------------------------

  private get latest(): number {
    return this.store.latestTimestampUs;
  }

  private get livePlayhead(): number {
    return this.store.smoothLatestTimestampUs;
  }

  private get earliest(): number {
    let e = Infinity;
    const nodes = this.store.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const first = this.store.historyFor(nodes[i].gateId)[0];
      if (first && first.timestampUs < e) e = first.timestampUs;
    }
    const crossings = this.store.crossings;
    for (let i = 0; i < crossings.length; i++) {
      const ts = crossings[i].timestampUs;
      if (ts > 0 && ts < e) e = ts;
    }
    const laps = this.store.laps;
    for (let i = 0; i < laps.length; i++) {
      const lap = laps[i];
      if (lap.completedAtUs > 0) {
        const startUs = Math.max(1, Math.round(lap.completedAtUs - lap.lapTimeSec * 1_000_000));
        if (startUs < e) e = startUs;
      }
    }
    const breaks = this.store.breaks;
    for (let i = 0; i < breaks.length; i++) {
      const ts = breaks[i].timestampUs;
      if (ts > 0 && ts < e) e = ts;
    }
    return Number.isFinite(e) ? e : this.latest;
  }

  /** Applies a synchronized X-axis viewport & hover timestamp from a paired Benchmark chart. */
  public applySyncedViewport(sync: PilotRssiViewportSync): void {
    this.applyingExternalSync = true;
    try {
      // Never clobber an active drag on this chart from a stale companion frame.
      if (!this.drag) {
        const pauseChanged = (this.endUs === null) !== (sync.endUs === null);
        const winChanged = this.windowUs !== sync.windowUs || this.autoX !== sync.autoX;
        this.endUs = sync.endUs;
        if (sync.endUs !== null) {
          this.refUs = sync.refUs > 0 ? sync.refUs : Math.max(this.latest, sync.endUs);
        }
        this.windowUs = sync.windowUs;
        this.autoX = sync.autoX;
        if (pauseChanged || winChanged) {
          this.renderControls();
        }
      }
      this.externalHoverTsUs = sync.hoverTsUs;
      this.externalDragEndUs = sync.dragEndUs ?? null;
      // Record lastEmittedSyncSig with hover="none" (matching this chart's own idle hoverX === null)
      // so the companion chart does not bounce its viewport back on the next animation frame.
      this.lastEmittedSyncSig = `${this.endUs ?? "live"}|${this.refUs}|${this.externalDragEndUs ?? "nodrag"}|${this.windowUs}|${this.autoX ? 1 : 0}|none`;
    } finally {
      this.applyingExternalSync = false;
    }
  }

  /** Pauses and centers the timeline around `tsUs` (used by Benchmark table click-to-zoom). */
  public zoomToTimestamp(tsUs: number, spanUs = 3_000_000): void {
    if (!(tsUs > 0)) return;
    const clampedSpan = Math.min(this.maxAllowedWindowUs, Math.max(MIN_WINDOW_US, Math.round(spanUs)));
    const targetEnd = Math.round(tsUs + clampedSpan / 2);
    this.autoX = false;
    this.windowUs = clampedSpan;
    this.refUs = Math.max(this.latest, targetEnd);
    this.endUs = targetEnd;
    this.renderControls();
  }

  private viewEnd(): number {
    if (this.endUs !== null) return this.endUs;
    if (this.drag && "startEndUs" in this.drag) return this.drag.startEndUs;
    if (this.externalDragEndUs !== null) return this.externalDragEndUs;
    return this.livePlayhead;
  }

  private get maxAllowedWindowUs(): number {
    return this.lapWindow
      ? Math.max(MIN_WINDOW_US, this.lapWindow.maxUs - this.lapWindow.minUs)
      : MAX_WINDOW_US;
  }

  private get defaultWindowUs(): number {
    return this.lapWindow ? this.maxAllowedWindowUs : DEFAULT_WINDOW_US;
  }

  /** Updates the locked single-lap bounds in place (or resets zoom when stepping to a different lap). */
  public setLapWindow(next: PilotRssiLapWindow, resetZoom = false): void {
    const minUs = Math.max(0, Math.round(next.minUs));
    const maxUs = Math.max(minUs + MIN_WINDOW_US, Math.round(next.maxUs));
    const prevCanStep = this.lapWindow?.canStepLap;
    const prevOnStep = this.lapWindow?.onStepLap;
    this.lapWindow = {
      minUs,
      maxUs,
      passMinUs: Math.max(minUs, Math.round(next.passMinUs ?? minUs)),
      passMaxUs: Math.min(maxUs, Math.round(next.passMaxUs ?? maxUs)),
      canStepLap: next.canStepLap ?? prevCanStep,
      onStepLap: next.onStepLap ?? prevOnStep,
    };
    this.refUs = maxUs;
    if (resetZoom) {
      this.lapWindowAllowedEventIds.clear();
      this.crossingDrag = null;
      this.tagDrag = null;
      this.pendingDeleteCrossing = null;
      this.addCrossingArmed = false;
      this.pendingPlaceCrossing = null;
      this.syncDragReadout(null);
      this.autoX = true;
      this.autoY = true;
      this.smoothYMin = null;
      this.smoothYMax = null;
      this.windowUs = this.defaultWindowUs;
      this.endUs = maxUs;
      this.renderControls();
      this.renderCalib();
      this.renderLegend();
      return;
    }
    if (this.autoX || this.windowUs > this.maxAllowedWindowUs) {
      this.autoX = true;
      this.windowUs = this.defaultWindowUs;
      this.endUs = maxUs;
    } else if (this.endUs !== null) {
      this.endUs = this.clampEnd(this.endUs);
    } else {
      this.endUs = maxUs;
    }
    this.renderControls();
  }

  private clampEnd(end: number): number {
    if (this.lapWindow) {
      const minEnd = Math.min(this.lapWindow.maxUs, this.lapWindow.minUs + this.windowUs);
      return Math.min(this.lapWindow.maxUs, Math.max(minEnd, end));
    }
    const latest =
      this.endUs !== null && this.refUs > 0
        ? this.refUs
        : this.drag && "startEndUs" in this.drag
          ? this.drag.startEndUs
          : this.latest;
    // When paired with a synchronized Benchmark chart, never clamp `end` upward to this chart's
    // own `earliest` sample (e.g. if Timer B was connected after an earlier Timer A pass), otherwise
    // the two charts desynchronize and ping-pong conflicting `endUs` timestamps.
    if (this.onViewportSync) {
      const maxEnd = Math.max(latest, this.latest, this.windowUs);
      return Math.min(maxEnd, Math.max(this.windowUs, end));
    }
    const earliest = this.earliest;
    const minEnd = earliest;
    const maxEnd = Math.max(latest, earliest + this.windowUs);
    return Math.min(maxEnd, Math.max(minEnd, end));
  }

  private timeAt(x: number): number {
    return this.viewEnd() - this.windowUs * (1 - (x - this.plot.x) / this.plot.w);
  }

  private yOf(dbm: number): number {
    const span = Math.max(4, this.yMax - this.yMin);
    return this.padT + this.plot.h * (1 - (dbm - this.yMin) / span);
  }

  private dbmAt(y: number): number {
    const span = Math.max(4, this.yMax - this.yMin);
    const v = this.yMin + (1 - (y - this.padT) / this.plot.h) * span;
    return Math.max(this.absYMin, Math.min(this.absYMax, v));
  }

  private applyDbmStretch(startMin: number, startMax: number, anchorFrac: number, factor: number): void {
    const minSpan = this.isLapRF ? 200 : this.isRH ? 24 : 6;
    const absLo = this.absYMin;
    const absHi = this.absYMax;
    const curSpan = Math.max(minSpan, startMax - startMin);
    const nextSpan = Math.max(minSpan, Math.min(absHi - absLo, curSpan * factor));
    const anchorDbm = startMin + anchorFrac * curSpan;
    let nextMin = anchorDbm - anchorFrac * nextSpan;
    let nextMax = nextMin + nextSpan;
    if (nextMin < absLo) {
      nextMin = absLo;
      nextMax = Math.min(absHi, absLo + nextSpan);
    }
    if (nextMax > absHi) {
      nextMax = absHi;
      nextMin = Math.max(absLo, absHi - nextSpan);
    }
    this.autoY = false;
    this.yMin = nextMin;
    this.yMax = nextMax;
    this.smoothYMin = nextMin;
    this.smoothYMax = nextMax;
  }

  private applyDbmPan(startMin: number, startMax: number, deltaDbm: number): void {
    const minSpan = this.isLapRF ? 200 : this.isRH ? 24 : 6;
    const absLo = this.absYMin;
    const absHi = this.absYMax;
    const span = Math.max(minSpan, startMax - startMin);
    let nextMin = startMin + deltaDbm;
    let nextMax = nextMin + span;
    if (nextMin < absLo) {
      nextMin = absLo;
      nextMax = Math.min(absHi, absLo + span);
    }
    if (nextMax > absHi) {
      nextMax = absHi;
      nextMin = Math.max(absLo, absHi - span);
    }
    this.autoY = false;
    this.yMin = nextMin;
    this.yMax = nextMax;
    this.smoothYMin = nextMin;
    this.smoothYMax = nextMax;
  }

  private updateAutoY(start: number, end: number, slots: number[]): void {
    this.syncHardwareModeScale();
    if (!this.autoY || this.tagDrag !== null) return;
    const isLapRF = this.isLapRF;
    const isRH = this.isRH;
    let minD = Infinity;
    let maxD = -Infinity;
    for (const gate of this.shownGates) {
      const frames = this.store.historyFor(gate.gateId);
      if (!frames.length) continue;
      const from = Math.max(0, PilotRssiChart.firstAtOrAfter(frames, start) - 1);
      const to = Math.min(frames.length - 1, PilotRssiChart.firstAtOrAfter(frames, end));
      if (to >= from) {
        const smPct = this.effectiveSmoothingPct;
        for (const slot of slots) {
          const { values, offset } = computeDisplayRssiSlice(
            frames,
            from,
            to,
            slot,
            smPct,
            this.displayRssiScratch
          );
          this.displayRssiScratch = values;
          for (let i = from; i <= to; i++) {
            const v = values[i - offset];
            const valid = isLapRF
              ? v !== undefined && v > 50 && v <= 4000
              : isRH
                ? v !== undefined && v > 0 && v <= 260
                : v !== undefined && v > -126.5 && v < 0;
            if (valid) {
              if (v < minD) minD = v;
              if (v > maxD) maxD = v;
            }
          }
        }
      }
      {
        const thrGateId = this.isAllTimersMode ? 0 : gate.gateId;
        const showThrAlways = this.focus !== null || this.isAllTimersMode;
        const thr = this.thresholdOf(thrGateId).dbm;
        if (isLapRF) {
          if (showThrAlways || maxD >= thr - 250) {
            if (thr > maxD) maxD = thr;
            if (thr < minD) minD = thr;
          }
        } else {
          const exThr = this.exitThresholdOf(thrGateId).dbm;
          const nearGap = isRH ? 35 : 14;
          if (showThrAlways || maxD >= thr - nearGap) {
            if (thr > maxD) maxD = thr;
            if (thr < minD) minD = thr;
            if (showThrAlways) {
              if (exThr > maxD) maxD = exThr;
              if (exThr < minD) minD = exThr;
            }
          }
        }
      }
    }
    if (minD > maxD) {
      this.yMin = this.defYMin;
      this.yMax = this.defYMax;
      return;
    }
    const absLo = this.absYMin;
    const absHi = this.absYMax;
    let targetMin = isLapRF
      ? Math.max(absLo, Math.floor((minD - 120) / 50) * 50)
      : isRH
        ? Math.max(absLo, Math.floor((minD - 12) / 5) * 5)
        : Math.max(absLo, Math.floor((minD - 7) / 5) * 5);
    let targetMax = isLapRF
      ? Math.min(absHi, Math.ceil((maxD + 160) / 50) * 50)
      : isRH
        ? Math.min(absHi, Math.ceil((maxD + 16) / 5) * 5)
        : Math.min(absHi, Math.ceil((maxD + 7) / 5) * 5);
    const minSpan = isLapRF ? 700 : isRH ? 60 : 25;
    if (targetMax - targetMin < minSpan) {
      const extra = minSpan - (targetMax - targetMin);
      targetMin = Math.max(absLo, targetMin - Math.floor(extra * 0.35));
      targetMax = Math.min(absHi, targetMin + minSpan);
    }
    const holdWindowMs = 12_000;
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (this.smoothYMin === null || this.smoothYMax === null) {
      this.smoothYMin = targetMin;
      this.smoothYMax = targetMax;
      this.autoYHoldUntilMs = nowMs + holdWindowMs;
    } else {
      const curMin = this.smoothYMin;
      const curMax = this.smoothYMax;
      const marginLo = isLapRF ? 40 : isRH ? 5 : 2;
      const marginHi = isLapRF ? 260 : isRH ? 32 : 18;
      const expandMin = minD < curMin + marginLo;
      const expandMax = maxD > curMax - marginLo;
      if (expandMin || expandMax) {
        this.autoYHoldUntilMs = nowMs + holdWindowMs;
      }
      const canShrink = nowMs >= this.autoYHoldUntilMs;
      const shrinkMin = canShrink && minD > curMin + marginHi;
      const shrinkMax = canShrink && maxD < curMax - marginHi;
      const effTargetMin = expandMin || shrinkMin ? targetMin : curMin;
      const effTargetMax = expandMax || shrinkMax ? targetMax : curMax;
      const diffMin = effTargetMin - curMin;
      const diffMax = effTargetMax - curMax;
      if (Math.abs(diffMin) > 0.05) {
        const alphaMin = diffMin < 0 ? 0.35 : 0.06;
        this.smoothYMin = Math.abs(diffMin) < 0.25 ? effTargetMin : curMin + diffMin * alphaMin;
      }
      if (Math.abs(diffMax) > 0.05) {
        const alphaMax = diffMax > 0 ? 0.4 : 0.06;
        this.smoothYMax = Math.abs(diffMax) < 0.25 ? effTargetMax : curMax + diffMax * alphaMax;
      }
    }
    this.yMin = this.smoothYMin;
    this.yMax = Math.max(this.yMin + (isLapRF ? 300 : isRH ? 30 : 12), this.smoothYMax);
  }

  private resetAxesToAuto(): void {
    this.autoX = true;
    this.windowUs = this.defaultWindowUs;
    if (this.lapWindow) {
      this.refUs = this.lapWindow.maxUs;
      this.endUs = this.lapWindow.maxUs;
    } else {
      this.endUs = null;
    }
    this.autoY = true;
    this.smoothYMin = null;
    this.smoothYMax = null;
    this.saveChartPrefs();
    this.renderControls();
  }

  private loadChartPrefs(): void {
    try {
      const raw = window.localStorage.getItem(RSSI_CHART_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        windowUs?: number;
        autoX?: boolean;
        autoY?: boolean;
        yMin?: number;
        yMax?: number;
        focus?: number | null;
        selectedGates?: number[];
      };
      if (typeof parsed.autoX === "boolean") {
        this.autoX = parsed.autoX;
      }
      if (this.autoX) {
        this.windowUs = DEFAULT_WINDOW_US;
      } else if (typeof parsed.windowUs === "number" && parsed.windowUs >= MIN_WINDOW_US && parsed.windowUs <= MAX_WINDOW_US) {
        this.windowUs = parsed.windowUs;
      }
      if (typeof parsed.autoY === "boolean") {
        this.autoY = parsed.autoY;
      }
      if (typeof parsed.yMin === "number" && typeof parsed.yMax === "number" && parsed.yMax - parsed.yMin >= 6) {
        this.yMin = Math.max(DBM_MIN, parsed.yMin);
        this.yMax = Math.min(DBM_MAX, parsed.yMax);
      }
      if (Array.isArray(parsed.selectedGates)) {
        this.selectedGates.clear();
        for (const id of parsed.selectedGates) {
          if (typeof id === "number" && Number.isFinite(id) && id >= 1) {
            this.selectedGates.add(Math.round(id));
          }
        }
      } else if (parsed.focus === null || (typeof parsed.focus === "number" && parsed.focus >= 1)) {
        this.focus = parsed.focus;
      }
    } catch {
      // Ignore storage access errors
    }
  }

  private saveChartPrefs(): void {
    if (this.lapWindow || this.hideGateLegend) return;
    try {
      window.localStorage.setItem(
        RSSI_CHART_STORAGE_KEY,
        JSON.stringify({
          windowUs: this.windowUs,
          autoX: this.autoX,
          autoY: this.autoY,
          yMin: this.yMin,
          yMax: this.yMax,
          focus: this.focus,
          selectedGates: Array.from(this.selectedGates),
        })
      );
    } catch {
      // Ignore storage access errors
    }
  }

  /** Focuses a specific timer (or all timers if null) and centers the X-axis window around `centerTsUs`. */
  public focusGateAndWindow(
    gateId: number | null,
    centerTsUs: number,
    spanUs = 6_000_000,
    unlockForEdit = false
  ): void {
    this.focus = gateId;
    if (unlockForEdit && gateId !== null) {
      this.chartLinesLocked = false;
    }
    this.autoX = false;
    this.windowUs = Math.min(this.maxAllowedWindowUs, Math.max(MIN_WINDOW_US, spanUs));
    if (this.lapWindow) {
      this.refUs = this.lapWindow.maxUs;
      this.endUs = this.clampEnd(Math.round(centerTsUs + this.windowUs / 2));
    } else {
      const latest = this.latest;
      this.refUs = latest > 0 ? latest : centerTsUs;
      this.endUs = Math.round(centerTsUs + this.windowUs / 2);
    }
    this.renderControls();
    this.renderCalib();
    this.renderLegend();
    this.renderTuningDrawer();
  }

  public restoreDefaults(): void {
    this.windowUs = this.defaultWindowUs;
    this.autoX = true;
    this.autoY = true;
    this.yMin = this.defYMin;
    this.yMax = this.defYMax;
    this.smoothYMin = null;
    this.smoothYMax = null;
    this.selectedGates.clear();
    this.chartLinesLocked = true;
    if (this.lapWindow) {
      this.refUs = this.lapWindow.maxUs;
      this.endUs = this.lapWindow.maxUs;
    } else {
      this.endUs = null;
    }
    this.calibMessage = "";
    this.saveChartPrefs();
    this.renderControls();
    this.renderCalib();
    this.renderLegend();
    this.renderTuningDrawer();
  }

  private setWindow(us: number, isAuto = false): void {
    const center = this.viewEnd() - this.windowUs / 2;
    const clampedUs = Math.min(this.maxAllowedWindowUs, Math.max(MIN_WINDOW_US, us));
    this.windowUs = clampedUs;
    this.autoX = isAuto;
    if (this.endUs !== null) this.endUs = this.clampEnd(center + clampedUs / 2);
    this.saveChartPrefs();
    this.renderControls();
  }

  private zoom(factor: number, x: number): void {
    const anchor = this.timeAt(x);
    const frac = Math.min(1, Math.max(0, (x - this.plot.x) / this.plot.w));
    const next = Math.min(this.maxAllowedWindowUs, Math.max(MIN_WINDOW_US, this.windowUs * factor));
    this.windowUs = next;
    this.autoX = Boolean(this.lapWindow && Math.abs(next - this.maxAllowedWindowUs) < 5_000);
    // Following live keeps the right edge at "now"; otherwise zoom around the cursor.
    if (this.endUs !== null) this.endUs = this.clampEnd(anchor + (1 - frac) * next);
    this.saveChartPrefs();
    this.renderControls();
  }

  private toggleLive(): void {
    if (this.lapWindow) return;
    if (this.endUs === null) {
      this.pauseAt(this.latest);
    } else {
      this.endUs = null;
      this.crossingDrag = null;
    }
    this.renderControls();
  }

  /**
   * Freeze the view ending at `end`. The time axis is labelled relative to the moment of
   * pausing, so the labels stay put while new data keeps arriving in the background.
   */
  private pauseAt(end: number): void {
    if (this.endUs === null) {
      this.refUs = this.drag && "startEndUs" in this.drag ? this.drag.startEndUs : this.latest;
      this.endUs = this.refUs;
    }
    this.endUs = this.clampEnd(end);
  }

  /** "Now" for axis labels: the live edge, or the moment the view was paused. */
  private get ref(): number {
    if (this.endUs !== null) return this.refUs;
    if (this.drag && "startEndUs" in this.drag) return this.drag.startEndUs;
    if (this.externalDragEndUs !== null) return this.externalDragEndUs;
    return this.livePlayhead;
  }

  /** Centre the window on the previous / next pass (timed or not) for the focused gate (or all gates). */
  private jump(dir: -1 | 1): void {
    const center = this.viewEnd() - this.windowUs / 2;
    const passes = this.focusedPasses(this.earliest, this.latest);
    const target =
      dir < 0 ? [...passes].reverse().find((p) => p.ts < center - 50_000) : passes.find((p) => p.ts > center + 50_000);
    if (!target) return;
    this.pauseAt(target.ts + this.windowUs / 2);
    this.renderControls();
  }

  // ---- thresholds & calibration ----------------------------------------------

  private multiPilotThresholdSummary(gateId: number): {
    enter: number;
    exit: number;
    calibrated: boolean;
    mixed: boolean;
    customCount: number;
  } {
    const slots =
      this.multiPilotSlots && this.multiPilotSlots.length > 0
        ? this.multiPilotSlots
        : this.store.pilots.map((p) => p.slotIndex);
    let customCount = 0;
    const entries = slots.map((s) => {
      if (pilotHasCustomThresholds(this.store, s, gateId)) {
        customCount++;
      }
      return {
        en: enterThresholdAt(this.store, gateId, s),
        ex: exitThresholdAt(this.store, gateId, s),
      };
    });

    if (this.multiPilotIsAll) {
      const gl = globalGateThresholdAt(this.store, gateId);
      if (gl.calibrated) {
        return {
          enter: gl.enter,
          exit: gl.exit,
          calibrated: true,
          mixed: customCount > 0,
          customCount,
        };
      }
    }

    const roundThr = (v: number): number =>
      this.isLapRF || this.isRH ? Math.round(v) : Math.round(v * 10) / 10;
    const thrTol = this.isLapRF || this.isRH ? 0.5 : 0.05;

    const calEntries = entries.filter((e) => e.en.calibrated || e.ex.calibrated);
    if (calEntries.length > 0) {
      const sumEn = calEntries.reduce((acc, e) => acc + e.en.dbm, 0);
      const sumEx = calEntries.reduce((acc, e) => acc + e.ex.dbm, 0);
      const enter = roundThr(sumEn / calEntries.length);
      let exit = roundThr(sumEx / calEntries.length);
      if (this.isLapRF) {
        exit = enter;
      } else if (this.isRH) {
        exit = Math.max(6, Math.min(enter - 4, exit));
      } else {
        exit = Math.max(-105, Math.min(roundThr(enter - 2), exit));
      }
      const mixed = entries.some(
        (e) =>
          Math.abs(e.en.dbm - enter) > thrTol ||
          (!this.isLapRF && Math.abs(e.ex.dbm - exit) > thrTol)
      );
      return {
        enter,
        exit,
        calibrated: true,
        mixed,
        customCount,
      };
    }

    if (this.multiPilotIsAll || entries.length === 0) {
      const gl = globalGateThresholdAt(this.store, gateId);
      return {
        enter: gl.enter,
        exit: gl.exit,
        calibrated: gl.calibrated,
        mixed: customCount > 0,
        customCount,
      };
    }

    const firstEn = entries[0].en;
    const firstEx = entries[0].ex;
    const mixed = entries.some(
      (e) =>
        Math.abs(e.en.dbm - firstEn.dbm) > thrTol ||
        (!this.isLapRF && Math.abs(e.ex.dbm - firstEx.dbm) > thrTol)
    );
    return {
      enter: firstEn.dbm,
      exit: firstEx.dbm,
      calibrated: customCount > 0,
      mixed,
      customCount,
    };
  }

  private allTimersThresholdSummary(): {
    enter: number;
    exit: number;
    calibrated: boolean;
    mixed: boolean;
    overrideGateCount: number;
    customPilotCount: number;
  } {
    const nodes = this.store.nodes;
    const roundThr = (v: number): number =>
      this.isLapRF || this.isRH ? Math.round(v) : Math.round(v * 10) / 10;
    const thrTol = this.isLapRF || this.isRH ? 0.5 : 0.05;
    let overrideGateCount = 0;
    for (const n of nodes) {
      if (this.isGateThresholdOverridden(n.gateId)) {
        overrideGateCount++;
      }
    }
    const targetSlots =
      this.isMultiPilotMode
        ? this.multiPilotSlots && this.multiPilotSlots.length > 0
          ? this.multiPilotSlots
          : this.store.pilots.map((p) => p.slotIndex)
        : [this.activePilotSlot];
    let customPilotCount = 0;
    for (const s of targetSlots) {
      if (s > 0 && pilotHasCustomThresholds(this.store, s)) {
        customPilotCount++;
      }
    }

    if (this.isAllPilotsMode) {
      const base = allTimersThresholdBaseline(this.store);
      if (base.calibrated) {
        return {
          enter: base.enter,
          exit: base.exit,
          calibrated: true,
          mixed: overrideGateCount > 0 || customPilotCount > 0,
          overrideGateCount,
          customPilotCount,
        };
      }
      const nonOverridden = nodes.filter((n) => !this.isGateThresholdOverridden(n.gateId));
      const calGates = nonOverridden
        .map((n) => globalGateThresholdAt(this.store, n.gateId))
        .filter((g) => g.calibrated);
      if (calGates.length > 0) {
        const enter = roundThr(calGates.reduce((a, g) => a + g.enter, 0) / calGates.length);
        let exit = roundThr(calGates.reduce((a, g) => a + g.exit, 0) / calGates.length);
        if (this.isLapRF) exit = enter;
        else if (this.isRH) exit = Math.max(6, Math.min(enter - 4, exit));
        else exit = Math.max(-105, Math.min(roundThr(enter - 2), exit));
        const mixed =
          overrideGateCount > 0 ||
          customPilotCount > 0 ||
          nodes.some((n) => {
            const g = globalGateThresholdAt(this.store, n.gateId);
            return Math.abs(g.enter - enter) > thrTol || (!this.isLapRF && Math.abs(g.exit - exit) > thrTol);
          });
        return {
          enter,
          exit,
          calibrated: true,
          mixed,
          overrideGateCount,
          customPilotCount,
        };
      }
      return {
        enter: base.enter,
        exit: base.exit,
        calibrated: false,
        mixed: overrideGateCount > 0 || customPilotCount > 0,
        overrideGateCount,
        customPilotCount,
      };
    }

    if (nodes.length === 0) {
      const en = this.pilotDefault();
      const ex = this.isLapRF ? en : this.pilotExitDefault();
      return {
        enter: en,
        exit: ex,
        calibrated: false,
        mixed: false,
        overrideGateCount: 0,
        customPilotCount,
      };
    }

    const baseNodes = nodes.filter((n) => !this.isGateThresholdOverridden(n.gateId));
    const sampleNodes = baseNodes.length > 0 ? baseNodes : nodes;
    if (this.isMultiPilotMode) {
      const perGate = sampleNodes.map((n) => this.multiPilotThresholdSummary(n.gateId));
      const enter = roundThr(perGate.reduce((a, g) => a + g.enter, 0) / perGate.length);
      let exit = roundThr(perGate.reduce((a, g) => a + g.exit, 0) / perGate.length);
      if (this.isLapRF) exit = enter;
      else if (this.isRH) exit = Math.max(6, Math.min(enter - 4, exit));
      else exit = Math.max(-105, Math.min(roundThr(enter - 2), exit));
      const allPerGate = nodes.map((n) => this.multiPilotThresholdSummary(n.gateId));
      const mixed =
        overrideGateCount > 0 ||
        allPerGate.some(
          (g) =>
            g.mixed ||
            Math.abs(g.enter - enter) > thrTol ||
            (!this.isLapRF && Math.abs(g.exit - exit) > thrTol)
        );
      return {
        enter,
        exit,
        calibrated: perGate.some((g) => g.calibrated),
        mixed,
        overrideGateCount,
        customPilotCount,
      };
    }

    const slot = this.activePilotSlot;
    const firstNode = sampleNodes[0];
    const firstEn = enterThresholdAt(this.store, firstNode.gateId, slot);
    const firstEx = exitThresholdAt(this.store, firstNode.gateId, slot);
    const mixed =
      overrideGateCount > 0 ||
      nodes.some((n) => {
        const en = enterThresholdAt(this.store, n.gateId, slot).dbm;
        const ex = exitThresholdAt(this.store, n.gateId, slot).dbm;
        return Math.abs(en - firstEn.dbm) > thrTol || (!this.isLapRF && Math.abs(ex - firstEx.dbm) > thrTol);
      });
    return {
      enter: firstEn.dbm,
      exit: firstEx.dbm,
      calibrated: firstEn.calibrated || (!this.isLapRF && firstEx.calibrated),
      mixed,
      overrideGateCount,
      customPilotCount,
    };
  }

  /** The enter threshold to show for a gate (or `gateId === 0` for All timers): while dragging, the dragged value; then pending; then stored. */
  private thresholdOf(gateId: number): { dbm: number; calibrated: boolean } {
    if (this.tagDrag && (this.tagDrag.gateId === gateId || (gateId > 0 && this.tagDrag.gateId === 0)) && this.tagDrag.kind === "enter") {
      return { dbm: this.tagDrag.dbm, calibrated: true };
    }
    const pending = this.pending.get(gateId) ?? (gateId > 0 ? this.pending.get(0) : undefined);
    if (pending !== undefined) return { dbm: pending.enter, calibrated: true };
    if (gateId <= 0) {
      const sum = this.allTimersThresholdSummary();
      return { dbm: sum.enter, calibrated: sum.calibrated };
    }
    if (this.isMultiPilotMode) {
      const sum = this.multiPilotThresholdSummary(gateId);
      return { dbm: sum.enter, calibrated: sum.calibrated };
    }
    return enterThresholdAt(this.store, gateId, this.activePilotSlot);
  }

  /** The exit threshold to show for a gate (or `gateId === 0` for All timers): while dragging, the dragged value; then pending; then stored. */
  private exitThresholdOf(gateId: number): { dbm: number; calibrated: boolean } {
    if (this.tagDrag && (this.tagDrag.gateId === gateId || (gateId > 0 && this.tagDrag.gateId === 0)) && this.tagDrag.kind === "exit") {
      return { dbm: this.tagDrag.dbm, calibrated: true };
    }
    const pending = this.pending.get(gateId) ?? (gateId > 0 ? this.pending.get(0) : undefined);
    if (pending !== undefined) return { dbm: pending.exit, calibrated: true };
    if (gateId <= 0) {
      const sum = this.allTimersThresholdSummary();
      return { dbm: sum.exit, calibrated: sum.calibrated };
    }
    if (this.isMultiPilotMode) {
      const sum = this.multiPilotThresholdSummary(gateId);
      return { dbm: sum.exit, calibrated: sum.calibrated };
    }
    return exitThresholdAt(this.store, gateId, this.activePilotSlot);
  }

  private toggleChartLock(): void {
    this.chartLinesLocked = !this.chartLinesLocked;
    if (!this.chartLinesLocked) {
      if (this.endUs === null) {
        const anchor =
          this.latest > 0
            ? this.latest
            : this.store.crossings.length > 0
              ? this.store.crossings[this.store.crossings.length - 1].timestampUs
              : 0;
        if (anchor > 0) {
          this.pauseAt(anchor);
        }
      }
    } else {
      this.tagDrag = null;
      this.crossingDrag = null;
      this.pendingDeleteCrossing = null;
      this.addCrossingArmed = false;
      this.pendingPlaceCrossing = null;
    }
    this.renderControls();
    this.renderCalib();
  }

  /** Threshold pill handle or horizontal threshold line directly under `(x, y)`, if any. */
  private tagBoxAt(x: number, y: number, isTouch = false): TagBox | null {
    if (!this.canEditLines) return null;
    const pad = isTouch ? 6 : 2;
    for (const t of this.tags) {
      if (x >= t.x - pad && x <= t.x + t.w + pad && y >= t.y - pad && y <= t.y + TAG_H + pad) {
        return t;
      }
    }
    // On desktop mouse, also allow grabbing anywhere along the horizontal dashed Enter/Exit threshold line
    // unless click-to-place `+` mode is armed or a draggable vertical crossing marker is under the cursor.
    if (
      !isTouch &&
      !this.addCrossingArmed &&
      x >= this.padL &&
      x <= this.padL + this.plot.w &&
      !this.crossingAt(x, y, false)
    ) {
      const linePad = 6;
      let best: TagBox | null = null;
      let bestDist = linePad + 0.001;
      for (const t of this.tags) {
        const d = Math.abs(y - t.lineY);
        if (d <= bestDist) {
          bestDist = d;
          best = t;
        }
      }
      if (best) return best;
    }
    return null;
  }

  /** Gate & kind whose threshold pill handle is under the pointer, if any. */
  private tagAt(x: number, y: number): { gateId: number; kind: "enter" | "exit" } | null {
    const hit = this.tagBoxAt(x, y);
    return hit ? { gateId: hit.gateId, kind: hit.kind } : null;
  }

  /** Returns the microsecond timestamp at the horizontal center of the currently visible X window. */
  public visibleCenterTimestampUs(): number {
    return Math.max(1, Math.round(this.viewEnd() - this.windowUs * 0.5));
  }

  /** Timed crossing or manual break pill, delete `×` button, or vertical line under `(x, y)`. */
  private crossingAt(
    x: number,
    y: number,
    isTouch = false
  ): { box: CrossingBox; inPill: boolean; inDelete: boolean } | null {
    if (this.crossingBoxes.length === 0) return null;
    const padPad = isTouch ? 4 : 0;
    for (let i = this.crossingBoxes.length - 1; i >= 0; i--) {
      const b = this.crossingBoxes[i];
      if (
        x >= b.pillX - padPad &&
        x <= b.pillX + b.pillW + padPad &&
        y >= b.pillY - padPad &&
        y <= b.pillY + TAG_H + padPad
      ) {
        const inDelete = b.isFiltered ? true : x >= b.delX - (isTouch ? 3 : 0);
        return { box: b, inPill: true, inDelete };
      }
    }
    if (y < this.padT || y > this.padT + this.plot.h) return null;
    if (x < this.padL - 4 || x > this.padL + this.plot.w + 4) return null;
    const hitPx = isTouch ? 16 : MARKER_HIT_PX;
    let best: CrossingBox | null = null;
    for (const b of this.crossingBoxes) {
      if (b.isFiltered) continue;
      const dx = Math.abs(x - b.lineX);
      if (dx <= hitPx && (!best || dx < Math.abs(x - best.lineX))) {
        best = b;
      }
    }
    return best ? { box: best, inPill: false, inDelete: false } : null;
  }

  /** Computes the allowed microsecond range `[minTsUs, maxTsUs]` for freely dragging a crossing line. */
  private crossingBoundsFor(
    eventId: number,
    _slotIndex: number,
    _gateId: number,
    origTsUs: number
  ): { minTsUs: number; maxTsUs: number } {
    if (this.lapWindow) {
      if (eventId > 0) this.lapWindowAllowedEventIds.add(eventId);
      const minTsUs = Math.max(1, Math.round(this.lapWindow.minUs));
      const maxTsUs = Math.max(minTsUs, Math.round(this.lapWindow.maxUs));
      return { minTsUs, maxTsUs };
    }
    const end = this.viewEnd();
    const start = end - this.windowUs;
    let minTsUs = Math.min(this.earliest, start);
    if (this.store.crossings.length > 0) {
      minTsUs = Math.min(minTsUs, this.store.crossings[0].timestampUs - this.windowUs);
    }
    minTsUs = Math.max(1, Math.round(minTsUs));
    const maxTsUs = Math.max(
      origTsUs + 60_000_000,
      this.latest > 0 ? this.latest + this.windowUs : 0,
      Math.round(end + this.windowUs)
    );
    return { minTsUs, maxTsUs: Math.max(minTsUs, maxTsUs) };
  }

  /** Interpolated RSSI value on `gateId` for pilot index `slotPos` at `ts`, for snapping clicks to the closest visible trace. */
  private rssiInterpolatedAt(gateId: number, slotPos: number, ts: number): number | undefined {
    if (slotPos < 0) return undefined;
    const frames = this.store.historyFor(gateId);
    if (frames.length === 0) return undefined;
    const smPct = this.effectiveSmoothingPct;
    const i = PilotRssiChart.firstAtOrAfter(frames, ts);
    if (i <= 0) return displayRssiAtFrame(frames, 0, slotPos, smPct);
    if (i >= frames.length) return displayRssiAtFrame(frames, frames.length - 1, slotPos, smPct);
    const prev = frames[i - 1];
    const next = frames[i];
    const v0 = displayRssiAtFrame(frames, i - 1, slotPos, smPct);
    const v1 = displayRssiAtFrame(frames, i, slotPos, smPct);
    if (v0 === undefined) return v1;
    if (v1 === undefined) return v0;
    const dt = next.timestampUs - prev.timestampUs;
    if (dt <= 0) return v1;
    const t = Math.max(0, Math.min(1, (ts - prev.timestampUs) / dt));
    return v0 + (v1 - v0) * t;
  }

  /** Resolves which visible timer trace (`gateId`) passes closest in 2D pixel space to plot point `(x, y)`. */
  private nearestGateAtPoint(
    x: number,
    y: number
  ): { gateId: number; tsUs: number; dbm: number | undefined; traceY: number } | null {
    if (
      x < this.padL ||
      x > this.padL + this.plot.w ||
      y < this.padT ||
      y > this.padT + this.plot.h
    ) {
      return null;
    }
    const gates = this.shownGates;
    if (gates.length === 0) return null;
    let tsUs = Math.max(1, Math.round(this.timeAt(x)));
    if (this.lapWindow) {
      tsUs = Math.max(this.lapWindow.minUs, Math.min(this.lapWindow.maxUs, tsUs));
    }
    const pilot = this.store.pilot(this.activePilotSlot);
    const slotPos = pilot ? this.store.pilots.indexOf(pilot) : -1;
    let bestGateId = gates[0].gateId;
    let bestDbm: number | undefined;
    let bestTraceY = Math.max(this.padT, Math.min(this.padT + this.plot.h, y));
    let bestDist = Infinity;
    const dxOffsets = [0, -4, 4, -8, 8, -12, 12];

    for (const gate of gates) {
      const centerDbm = this.rssiInterpolatedAt(gate.gateId, slotPos, tsUs);
      if (centerDbm === undefined) continue;
      const centerTraceY = Math.max(this.padT, Math.min(this.padT + this.plot.h, this.yOf(centerDbm)));
      let gateMinDist = Math.abs(centerTraceY - y);
      for (let oi = 1; oi < dxOffsets.length; oi++) {
        const dx = dxOffsets[oi];
        const sx = x + dx;
        if (sx < this.padL || sx > this.padL + this.plot.w) continue;
        const sampleTs = Math.max(1, Math.round(this.timeAt(sx)));
        const sampleDbm = this.rssiInterpolatedAt(gate.gateId, slotPos, sampleTs);
        if (sampleDbm === undefined) continue;
        const sy = Math.max(this.padT, Math.min(this.padT + this.plot.h, this.yOf(sampleDbm)));
        const d2 = Math.hypot(dx, sy - y);
        if (d2 < gateMinDist) {
          gateMinDist = d2;
        }
      }
      if (gateMinDist < bestDist) {
        bestDist = gateMinDist;
        bestGateId = gate.gateId;
        bestDbm = centerDbm;
        bestTraceY = centerTraceY;
      }
    }
    return { gateId: bestGateId, tsUs, dbm: bestDbm, traceY: bestTraceY };
  }

  private async addManualCrossing(): Promise<void> {
    if (
      this.chartLinesLocked ||
      this.shownGates.length === 0 ||
      this.isMultiPilotMode ||
      (this.contextMode !== "practice" && this.store.isHistoricalTrack)
    ) {
      return;
    }
    if (this.endUs === null) {
      const viewRight = this.viewEnd();
      const anchor =
        viewRight > 0
          ? viewRight
          : this.latest > 0
            ? this.latest
            : this.store.crossings.length > 0
              ? this.store.crossings[this.store.crossings.length - 1].timestampUs
              : 15_000_000;
      this.pauseAt(anchor);
    }
    this.addCrossingArmed = !this.addCrossingArmed;
    this.pendingPlaceCrossing = null;
    this.renderControls();
  }

  private async addManualCrossingForGate(gateId: number, initialTsUs: number): Promise<void> {
    let tsUs = Math.max(1, Math.round(initialTsUs));
    if (this.lapWindow) {
      tsUs = Math.max(this.lapWindow.minUs, Math.min(this.lapWindow.maxUs, tsUs));
    }
    const slot = this.activePilotSlot;
    while (
      this.store.crossings.some(
        (c) =>
          c.slotIndex === slot &&
          c.gateId === gateId &&
          !this.pendingDeletedCrossings.has(c.eventId) &&
          Math.abs(c.timestampUs - tsUs) < 35_000
      )
    ) {
      tsUs += 150_000;
    }
    if (this.lapWindow) {
      tsUs = Math.max(this.lapWindow.minUs, Math.min(this.lapWindow.maxUs, tsUs));
    }
    const prevIds = this.lapWindow
      ? new Set<number>(this.store.crossings.map((c) => c.eventId))
      : null;
    const pilot = this.store.pilot(slot);
    const pos = pilot ? this.store.pilots.indexOf(pilot) : -1;
    const peakDbm = pos >= 0 ? this.rssiAt(gateId, pos, tsUs) : undefined;
    const gateLbl = this.labelOfGate(gateId);
    try {
      await this.api.addCrossing(gateId, slot, tsUs, peakDbm);
      if (prevIds) {
        for (const c of this.store.crossings) {
          if (c.eventId > 0 && !prevIds.has(c.eventId)) {
            this.lapWindowAllowedEventIds.add(c.eventId);
          }
        }
      }
      this.calibMessage = `Added ${gateLbl} crossing — drag handle to position.`;
      this.calibMessageShort = `Added ${gateLbl} crossing`;
    } catch {
      this.calibMessage = `Could not add ${gateLbl} crossing.`;
      this.calibMessageShort = `Could not add ${gateLbl} crossing.`;
    } finally {
      this.renderCalib();
    }
  }

  private async deleteManualFiltered(
    gateId: number,
    slotIndex: number,
    timestampUs: number,
    title: string
  ): Promise<void> {
    const key = `${gateId}:${slotIndex}:${timestampUs}`;
    if (!gateId || !timestampUs || this.pendingDeletedFiltered.has(key)) return;
    this.pendingDeletedFiltered.add(key);
    try {
      await this.api.deleteFiltered(gateId, slotIndex, timestampUs);
      this.calibMessage = `Removed ${title}.`;
      this.calibMessageShort = `Removed ${title}`;
    } catch {
      this.calibMessage = `Could not remove ${title}.`;
      this.calibMessageShort = `Could not remove ${title}.`;
    } finally {
      this.pendingDeletedFiltered.delete(key);
      this.renderCalib();
    }
  }

  private async deleteManualCrossing(eventId: number, title: string): Promise<void> {
    if (!eventId || this.pendingDeletedCrossings.has(eventId)) return;
    this.pendingDeletedCrossings.add(eventId);
    try {
      await this.api.deleteCrossing(eventId);
      this.calibMessage = `Removed ${title}.`;
      this.calibMessageShort = `Removed ${title}`;
    } catch {
      this.calibMessage = `Could not remove ${title}.`;
      this.calibMessageShort = `Could not remove ${title}.`;
    } finally {
      this.pendingDeletedCrossings.delete(eventId);
      this.renderCalib();
    }
  }

  private async saveManualCrossing(
    eventId: number,
    gateId: number,
    title: string,
    tsUs: number,
    origTsUs: number
  ): Promise<void> {
    this.pendingCrossings.set(eventId, tsUs);
    const pilot = this.store.pilot(this.activePilotSlot);
    const pos = pilot ? this.store.pilots.indexOf(pilot) : -1;
    const peakDbm = pos >= 0 ? this.rssiAt(gateId, pos, tsUs) : undefined;
    const deltaSec = (tsUs - origTsUs) / 1e6;
    const signed = `${deltaSec >= 0 ? "+" : "−"}${Math.abs(deltaSec).toFixed(2)}s`;
    try {
      await this.api.adjustCrossing(eventId, tsUs, peakDbm);
      this.calibMessage = `Adjusted ${title} (${signed}).`;
      this.calibMessageShort = `${title} adjusted (${signed})`;
    } catch {
      this.calibMessage = `Could not adjust ${title}.`;
      this.calibMessageShort = `Could not adjust ${title}.`;
    } finally {
      this.pendingCrossings.delete(eventId);
      this.renderCalib();
    }
  }

  private async deleteManualBreak(breakId: number): Promise<void> {
    if (!breakId || this.pendingDeletedBreaks.has(breakId)) return;
    this.pendingDeletedBreaks.add(breakId);
    try {
      await this.api.deleteBreak(breakId);
    } finally {
      this.pendingDeletedBreaks.delete(breakId);
      this.renderCalib();
    }
  }

  private async saveManualBreak(breakId: number, tsUs: number): Promise<void> {
    this.pendingBreaks.set(breakId, tsUs);
    try {
      await this.api.adjustBreak(breakId, tsUs);
    } finally {
      this.pendingBreaks.delete(breakId);
      this.renderCalib();
    }
  }

  private async apply(updates: GateThresholdUpdate[], message: string, shortMessage?: string): Promise<void> {
    const allBase = allTimersThresholdBaseline(this.store);
    const setPendingForGate = (gateId: number, val: { enter: number; exit: number }): void => {
      this.pending.set(gateId, val);
      if (gateId === 0) {
        for (const n of this.store.nodes) {
          this.pending.set(n.gateId, val);
        }
      }
    };
    updates.forEach((u) => {
      const useAllBaseOnReset = u.gateId > 0 && this.isAllPilotsMode && allBase.calibrated;
      if (this.isLapRF) {
        const rawT = u.laprfThreshold ?? u.enterDbm;
        const en = !rawT || rawT <= 0 ? (useAllBaseOnReset ? allBase.enter : this.pilotDefault()) : rawT;
        setPendingForGate(u.gateId, { enter: en, exit: en });
        return;
      }
      if (this.isRH) {
        const rawEn = u.rhEnterThreshold ?? 0;
        const rawEx = u.rhExitThreshold ?? 0;
        const en = rawEn <= 0 ? (useAllBaseOnReset ? allBase.enter : this.pilotDefault()) : rawEn;
        const ex =
          rawEx > 0
            ? Math.max(6, Math.min(en - 4, rawEx))
            : Math.max(6, Math.min(en - 4, useAllBaseOnReset ? allBase.exit : this.pilotExitDefault()));
        setPendingForGate(u.gateId, { enter: en, exit: ex });
        return;
      }
      const en = u.enterDbm === 0 ? (useAllBaseOnReset ? allBase.enter : this.pilotDefault()) : u.enterDbm;
      const ex =
        u.exitDbm && u.exitDbm !== 0
          ? Math.min(en - 2, u.exitDbm)
          : Math.min(en - 2, useAllBaseOnReset ? allBase.exit : this.pilotExitDefault());
      setPendingForGate(u.gateId, { enter: en, exit: ex });
    });
    try {
      await this.api.setGateThresholds(updates);
      this.calibMessage = message;
      this.calibMessageShort = shortMessage ?? message;
    } catch {
      this.calibMessage = "Could not save thresholds.";
      this.calibMessageShort = "Could not save thresholds.";
    } finally {
      updates.forEach((u) => {
        this.pending.delete(u.gateId);
        if (u.gateId === 0) {
          for (const n of this.store.nodes) {
            this.pending.delete(n.gateId);
          }
        }
      });
      this.renderCalib();
      this.renderLegend();
    }
  }

  private pilotDefault(): number {
    const p = this.store.pilot(this.activePilotSlot);
    if (this.isLapRF) {
      return p?.laprfThreshold && p.laprfThreshold > 0 ? p.laprfThreshold : 800;
    }
    if (this.isRH) {
      return p?.rhEnterThreshold && p.rhEnterThreshold > 0 ? p.rhEnterThreshold : 95;
    }
    return p?.enterThreshold ?? -58;
  }

  private pilotExitDefault(): number {
    const p = this.store.pilot(this.activePilotSlot);
    if (this.isRH) {
      const en = this.pilotDefault();
      return p?.rhExitThreshold && p.rhExitThreshold > 0 && p.rhExitThreshold < en
        ? p.rhExitThreshold
        : Math.max(6, en - 25);
    }
    const en = p?.enterThreshold ?? -58;
    return p?.exitThreshold && p.exitThreshold < en ? p.exitThreshold : en - 10;
  }

  private saveManual(gateId: number, kind: "enter" | "exit", dbm: number): Promise<void> {
    const slots = this.targetThresholdSlots;
    const forAll = this.isAllPilotsMode;
    const forSubset = this.isSubsetMultiPilotMode;
    const gName = gateLabel(this.store, gateId);
    const scopeSuffix = forAll
      ? " for all pilots"
      : forSubset
        ? ` for ${slots.length} selected pilots`
        : "";
    const shortScope = forAll
      ? "all pilots"
      : forSubset
        ? `${slots.length} pilots`
        : "";
    if (this.isLapRF) {
      const laprfThreshold = Math.max(300, Math.min(3500, Math.round(dbm)));
      return this.apply(
        slots.map((slotIndex) => ({ gateId, slotIndex, enterDbm: 0, laprfThreshold })),
        `${gName} set to Threshold ${laprfThreshold}${scopeSuffix}.`,
        shortScope ? `${gName}: ${laprfThreshold} (${shortScope})` : undefined
      );
    }
    if (this.isRH) {
      const curEnter = this.thresholdOf(gateId).dbm;
      const curExit = this.exitThresholdOf(gateId).dbm;
      const rhEnterThreshold =
        kind === "enter" ? Math.max(10, Math.min(250, Math.round(dbm))) : Math.round(curEnter);
      const rhExitThreshold =
        kind === "exit"
          ? Math.max(6, Math.min(rhEnterThreshold - 4, Math.round(dbm)))
          : Math.max(6, Math.min(rhEnterThreshold - 4, Math.round(curExit)));
      return this.apply(
        slots.map((slotIndex) => ({
          gateId,
          slotIndex,
          enterDbm: 0,
          rhEnterThreshold,
          rhExitThreshold,
        })),
        `${gName} set to Enter ${rhEnterThreshold} / Exit ${rhExitThreshold}${scopeSuffix}.`,
        shortScope ? `${gName}: ${rhEnterThreshold}/${rhExitThreshold} (${shortScope})` : undefined
      );
    }
    const curEnter = this.thresholdOf(gateId).dbm;
    const curExit = this.exitThresholdOf(gateId).dbm;
    const roundDbm = (v: number): number => Math.round(v * 10) / 10;
    const enterDbm = roundDbm(kind === "enter" ? Math.max(-95, Math.min(-20, dbm)) : curEnter);
    const exitDbm = roundDbm(
      kind === "exit"
        ? Math.max(-105, Math.min(enterDbm - 2, dbm))
        : Math.max(-105, Math.min(enterDbm - 2, curExit))
    );
    const enterLbl = Math.round(enterDbm);
    const exitLbl = Math.round(exitDbm);
    return this.apply(
      slots.map((slotIndex) => ({ gateId, slotIndex, enterDbm, exitDbm })),
      `${gName} set to Enter ${enterLbl} / Exit ${exitLbl} dBm${scopeSuffix}.`,
      shortScope ? `${gName}: ${enterLbl}/${exitLbl} dBm (${shortScope})` : undefined
    );
  }

  private canGateCalibrateNow(gateId: number, slotPos: number): boolean {
    if (slotPos < 0) return false;
    const frames = this.store.historyFor(gateId);
    if (frames.length < 100) return false;
    const key = `${gateId}:${slotPos}`;
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const cached = this.calibReadyCache.get(key);
    if (cached) {
      if (cached.ok && nowMs - cached.checkedAtMs < 10_000) {
        return true;
      }
      if (
        !cached.ok &&
        frames.length - cached.frameCount < 100 &&
        nowMs - cached.checkedAtMs < 2_500
      ) {
        return false;
      }
    }
    const tail = frames.length > 6_500 ? frames.slice(frames.length - 6_500) : frames;
    const ok = suggestThreshold(tail, slotPos).ok;
    this.calibReadyCache.set(key, {
      ok,
      checkedAtMs: nowMs,
      frameCount: frames.length,
    });
    return ok;
  }

  private waitMinCalibSpin(startedAtMs: number): Promise<void> {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const remMs = Math.max(0, MIN_CALIB_SPIN_MS - (nowMs - startedAtMs));
    if (remMs <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const tid = window.setTimeout(() => {
        this.calibSpinTimers.delete(tid);
        resolve();
      }, remMs);
      this.calibSpinTimers.add(tid);
    });
  }

  /**
   * Works out each gate's threshold from the recent signal (see suggestThreshold): noise
   * floor between passes vs. the peaks of the passes themselves.
   */
  private async autoCalibrate(targetGateId?: number | null): Promise<void> {
    const pilot = this.store.pilot(this.activePilotSlot);
    if (!pilot && !this.isMultiPilotMode) return;
    const targetGates =
      targetGateId === undefined
        ? this.shownGates
        : targetGateId === null
          ? this.store.nodes
          : this.store.nodes.filter((p) => p.gateId === targetGateId);
    const gateIds = targetGates.map((g) => g.gateId).filter((id) => !this.calibratingGates.has(id));
    if (gateIds.length === 0) return;

    const startedAtMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    for (const id of gateIds) {
      this.calibratingGates.add(id);
    }
    this.renderCalib();
    this.renderLegend();

    try {
      const updates: GateThresholdUpdate[] = [];
      const done: string[] = [];
      const skipped: string[] = [];
      const isRH = isNode255Mode(this.store.timingHardwareMode);
      if (this.isMultiPilotMode) {
        const allSlots = this.targetThresholdSlots;
        const candidatePilots = (this.multiPilotSlots ?? [])
          .map((si) => this.store.pilot(si))
          .filter((p): p is NonNullable<typeof p> => Boolean(p));
        for (const gate of targetGates) {
          const frames = this.store.historyFor(gate.gateId);
          const name = gateLabel(this.store, gate.gateId);
          const okEnters: number[] = [];
          const okExits: number[] = [];
          let lastReason = "no signal";
          for (const cp of candidatePilots) {
            const pos = this.store.pilots.indexOf(cp);
            if (pos < 0) continue;
            const res = suggestThreshold(frames, pos);
            if (res.ok) {
              okEnters.push(res.enterDbm);
              okExits.push(res.exitDbm);
            } else {
              lastReason = res.reason;
            }
          }
          if (okEnters.length > 0) {
            okEnters.sort((a, b) => a - b);
            okExits.sort((a, b) => a - b);
            const mid = Math.floor(okEnters.length / 2);
            const medEn = Math.round(
              okEnters.length % 2 === 1 ? okEnters[mid] : (okEnters[mid - 1] + okEnters[mid]) * 0.5
            );
            const medEx = Math.round(
              okExits.length % 2 === 1 ? okExits[mid] : (okExits[mid - 1] + okExits[mid]) * 0.5
            );
            if (isRH) {
              const rhEnterThreshold = Math.max(10, Math.min(250, medEn));
              const rhExitThreshold = Math.max(6, Math.min(rhEnterThreshold - 4, medEx));
              for (const slotIndex of allSlots) {
                updates.push({ gateId: gate.gateId, slotIndex, enterDbm: 0, rhEnterThreshold, rhExitThreshold });
              }
              done.push(`${name} ${rhEnterThreshold}/${rhExitThreshold}`);
            } else {
              const enterDbm = Math.max(-95, Math.min(-20, medEn));
              const exitDbm = Math.max(-105, Math.min(enterDbm - 2, medEx));
              for (const slotIndex of allSlots) {
                updates.push({ gateId: gate.gateId, slotIndex, enterDbm, exitDbm, auto: true });
              }
              done.push(`${name} ${enterDbm}/${exitDbm}`);
            }
          } else {
            skipped.push(`${name}: ${lastReason}`);
          }
        }
      } else if (pilot) {
        const pos = this.store.pilots.indexOf(pilot);
        for (const gate of targetGates) {
          const result = suggestThreshold(this.store.historyFor(gate.gateId), pos);
          const name = gateLabel(this.store, gate.gateId);
          if (result.ok) {
            if (isRH) {
              const rhEnterThreshold = Math.max(10, Math.min(250, Math.round(result.enterDbm)));
              const rhExitThreshold = Math.max(6, Math.min(rhEnterThreshold - 4, Math.round(result.exitDbm)));
              updates.push({
                gateId: gate.gateId,
                slotIndex: pilot.slotIndex,
                enterDbm: 0,
                rhEnterThreshold,
                rhExitThreshold,
              });
              done.push(`${name} ${rhEnterThreshold}/${rhExitThreshold}`);
            } else {
              updates.push({
                gateId: gate.gateId,
                slotIndex: pilot.slotIndex,
                enterDbm: result.enterDbm,
                exitDbm: result.exitDbm,
                auto: true,
              });
              done.push(`${name} ${result.enterDbm}/${result.exitDbm}`);
            }
          } else {
            skipped.push(`${name}: ${result.reason}`);
          }
        }
      }
      if (updates.length === 0) {
        await this.waitMinCalibSpin(startedAtMs);
        if (this.disposed) return;
        const who = this.isMultiPilotMode ? "a pilot" : (pilot?.callsign ?? "the pilot");
        this.calibMessage = `Cannot calibrate yet (${skipped[0] ?? "no signal"}). Let ${who} fly a few laps with this page open, then try again.`;
        this.calibMessageShort = "Cannot calibrate yet · fly a few passes first";
        return;
      }
      const minutes = Math.round(HISTORY_SECONDS / 60);
      const unit = isRH ? "RSSI" : "dBm";
      const allSuffix = this.isAllPilotsMode
        ? " for all pilots"
        : this.isSubsetMultiPilotMode
          ? ` for ${(this.multiPilotSlots ?? []).length} selected pilots`
          : "";
      await Promise.all([
        this.apply(
          updates,
          `Calibrated${allSuffix} from the last ${minutes} min: ${done.join(" · ")} ${unit}.${skipped.length ? ` Skipped ${skipped.join(", ")}.` : ""}`,
          `Calibrated${allSuffix}: ${done.join(" · ")} ${unit}`
        ),
        this.waitMinCalibSpin(startedAtMs),
      ]);
    } finally {
      for (const id of gateIds) {
        this.calibratingGates.delete(id);
      }
      if (!this.disposed) {
        this.renderCalib();
        this.renderLegend();
      }
    }
  }

  private resetToDefault(targetGateId?: number | null): Promise<void> {
    const slots = this.targetThresholdSlots;
    const forAll = this.isAllPilotsMode;
    const forSubset = this.isSubsetMultiPilotMode;
    const pilotObj = this.store.pilot(this.activePilotSlot);
    const pilotName = forSubset ? `${slots.length} selected pilots` : (pilotObj?.callsign ?? "the pilot");
    const who = forAll ? "all pilots" : forSubset ? "selected pilots'" : `${pilotName}'s own`;
    const effFocus = targetGateId === undefined ? this.focus : targetGateId;
    const targetGateIds = effFocus === null ? [0] : [effFocus];
    const allBase = allTimersThresholdBaseline(this.store);
    const glAtFocus = effFocus !== null ? globalGateThresholdAt(this.store, effFocus) : null;
    if (this.isLapRF) {
      const message = forAll
        ? effFocus === null
          ? `Cleared calibrated thresholds on every timer for all pilots.`
          : allBase.calibrated
            ? `${gateLabel(this.store, effFocus)} reset back to All timers threshold (${allBase.enter}) for all pilots.`
            : `Cleared calibrated threshold at ${gateLabel(this.store, effFocus)} for all pilots.`
        : effFocus !== null && glAtFocus?.calibrated
          ? `${pilotName} reset back to All pilots threshold (${glAtFocus.enter}) at ${gateLabel(this.store, effFocus)}.`
          : effFocus === null && allBase.calibrated
            ? `${pilotName} reset back to All pilots threshold (${allBase.enter}) across all timers.`
            : effFocus === null
              ? `Every timer is back on ${who} threshold (${this.pilotDefault()}).`
              : `${gateLabel(this.store, effFocus)} is back on ${who} threshold (${this.pilotDefault()}).`;
      const shortMsg =
        forAll && effFocus !== null && allBase.calibrated
          ? `${gateLabel(this.store, effFocus)}: reset to All timers (${allBase.enter})`
          : !forAll && effFocus !== null && glAtFocus?.calibrated
            ? `${gateLabel(this.store, effFocus)}: reset to All (${glAtFocus.enter})`
            : !forAll && effFocus === null && allBase.calibrated
              ? `Reset to All (${allBase.enter})`
              : effFocus === null
                ? `Calibration cleared (${this.pilotDefault()})`
                : `${gateLabel(this.store, effFocus)}: calibration cleared (${this.pilotDefault()})`;
      return this.apply(
        targetGateIds.flatMap((gateId) =>
          slots.map((slotIndex) => ({ gateId, slotIndex, enterDbm: 0, laprfThreshold: -1 }))
        ),
        message,
        shortMsg
      );
    }
    if (this.isRH) {
      const message = forAll
        ? effFocus === null
          ? `Cleared calibrated thresholds on every timer for all pilots.`
          : allBase.calibrated
            ? `${gateLabel(this.store, effFocus)} reset back to All timers thresholds (${allBase.enter}/${allBase.exit}) for all pilots.`
            : `Cleared calibrated thresholds at ${gateLabel(this.store, effFocus)} for all pilots.`
        : effFocus !== null && glAtFocus?.calibrated
          ? `${pilotName} reset back to All pilots thresholds (${glAtFocus.enter}/${glAtFocus.exit}) at ${gateLabel(this.store, effFocus)}.`
          : effFocus === null && allBase.calibrated
            ? `${pilotName} reset back to All pilots thresholds (${allBase.enter}/${allBase.exit}) across all timers.`
            : effFocus === null
              ? `Every timer is back on ${who} thresholds (${this.pilotDefault()}/${this.pilotExitDefault()}).`
              : `${gateLabel(this.store, effFocus)} is back on ${who} thresholds (${this.pilotDefault()}/${this.pilotExitDefault()}).`;
      const shortMsg =
        forAll && effFocus !== null && allBase.calibrated
          ? `${gateLabel(this.store, effFocus)}: reset to All timers (${allBase.enter}/${allBase.exit})`
          : !forAll && effFocus !== null && glAtFocus?.calibrated
            ? `${gateLabel(this.store, effFocus)}: reset to All (${glAtFocus.enter}/${glAtFocus.exit})`
            : !forAll && effFocus === null && allBase.calibrated
              ? `Reset to All (${allBase.enter}/${allBase.exit})`
              : effFocus === null
                ? `Calibration cleared (${this.pilotDefault()}/${this.pilotExitDefault()})`
                : `${gateLabel(this.store, effFocus)}: calibration cleared (${this.pilotDefault()}/${this.pilotExitDefault()})`;
      return this.apply(
        targetGateIds.flatMap((gateId) =>
          slots.map((slotIndex) => ({
            gateId,
            slotIndex,
            enterDbm: 0,
            rhEnterThreshold: -1,
            rhExitThreshold: -1,
          }))
        ),
        message,
        shortMsg
      );
    }
    const message = forAll
      ? effFocus === null
        ? `Cleared calibrated thresholds on every timer for all pilots.`
        : allBase.calibrated
          ? `${gateLabel(this.store, effFocus)} reset back to All timers thresholds (${allBase.enter}/${allBase.exit} dBm) for all pilots.`
          : `Cleared calibrated thresholds at ${gateLabel(this.store, effFocus)} for all pilots.`
      : effFocus !== null && glAtFocus?.calibrated
        ? `${pilotName} reset back to All pilots thresholds (${glAtFocus.enter}/${glAtFocus.exit} dBm) at ${gateLabel(this.store, effFocus)}.`
        : effFocus === null && allBase.calibrated
          ? `${pilotName} reset back to All pilots thresholds (${allBase.enter}/${allBase.exit} dBm) across all timers.`
          : effFocus === null
            ? `Every timer is back on ${who} thresholds (${this.pilotDefault()}/${this.pilotExitDefault()} dBm).`
            : `${gateLabel(this.store, effFocus)} is back on ${who} thresholds (${this.pilotDefault()}/${this.pilotExitDefault()} dBm).`;
    const shortMsg =
      forAll && effFocus !== null && allBase.calibrated
        ? `${gateLabel(this.store, effFocus)}: reset to All timers (${allBase.enter}/${allBase.exit} dBm)`
        : !forAll && effFocus !== null && glAtFocus?.calibrated
          ? `${gateLabel(this.store, effFocus)}: reset to All (${glAtFocus.enter}/${glAtFocus.exit} dBm)`
          : !forAll && effFocus === null && allBase.calibrated
            ? `Reset to All (${allBase.enter}/${allBase.exit} dBm)`
            : effFocus === null
              ? `Calibration cleared (${this.pilotDefault()}/${this.pilotExitDefault()} dBm)`
              : `${gateLabel(this.store, effFocus)}: calibration cleared (${this.pilotDefault()}/${this.pilotExitDefault()} dBm)`;
    return this.apply(
      targetGateIds.flatMap((gateId) =>
        slots.map((slotIndex) => ({ gateId, slotIndex, enterDbm: 0, exitDbm: 0 }))
      ),
      message,
      shortMsg
    );
  }

  // ---- data ------------------------------------------------------------------

  private syncGateMetaCache(): void {
    const rev = this.store.stateRev ?? 0;
    if (this.gateMetaRev === rev) return;
    this.gateMetaRev = rev;
    this.gateMetaById.clear();
    for (const node of this.store.nodes) {
      this.gateMetaById.set(node.gateId, {
        label: gateLabel(this.store, node.gateId),
        color: gateColor(this.store, node.gateId),
      });
    }
  }

  private colorOf(gateId: number): string {
    if (gateId <= 0) return theme.accent;
    this.syncGateMetaCache();
    return this.gateMetaById.get(gateId)?.color ?? gateColor(this.store, gateId);
  }

  /** Uses timer color only when 2+ timers are overlaid on the chart; otherwise uses pilot color. */
  private traceColorOf(gateId: number, pilotColor?: string): string {
    if (this.shownGates.length > 1) {
      return adaptColorForTheme(this.colorOf(gateId));
    }
    return adaptColorForTheme(pilotColor || this.colorOf(gateId));
  }

  private labelOfGate(gateId: number): string {
    if (gateId <= 0) return "All timers";
    this.syncGateMetaCache();
    return this.gateMetaById.get(gateId)?.label ?? gateLabel(this.store, gateId);
  }

  /** Binary-search first index in a chronological `{ timestampUs }` array with `timestampUs >= ts`. */
  private static firstEventAtOrAfter<T extends { timestampUs: number }>(items: T[], ts: number): number {
    let lo = 0;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (items[mid].timestampUs < ts) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private static crossingMetaKey(c: GateCrossingEvent): string {
    return `${c.slotIndex}:${c.gateId}:${c.timestampUs}:${c.eventId ?? 0}`;
  }

  private syncCrossingLapMeta(): void {
    const rev = this.store.stateRev ?? 0;
    if (this.crossingLapCacheRev === rev) return;
    this.crossingLapCacheRev = rev;
    this.crossingLapMeta.clear();

    const crossings = this.store.crossings;
    if (crossings.length === 0) return;

    const sfGateIds = new Set<number>();
    for (const node of this.store.nodes) {
      if (node.role === "START_FINISH") {
        sfGateIds.add(node.gateId);
      }
    }

    const lapsBySlot = new Map<
      number,
      Array<{
        lapNumber: number;
        completedAtUs: number;
        startAtUs: number;
        lapTimeSec: number;
        invalidated: boolean;
      }>
    >();
    for (const lap of this.store.laps) {
      let list = lapsBySlot.get(lap.slotIndex);
      if (!list) {
        list = [];
        lapsBySlot.set(lap.slotIndex, list);
      }
      list.push({
        lapNumber: lap.lapNumber,
        completedAtUs: lap.completedAtUs,
        startAtUs: 0,
        lapTimeSec: lap.lapTimeSec,
        invalidated: Boolean(lap.invalidated),
      });
    }
    lapsBySlot.forEach((list) => {
      list.sort((a, b) => a.completedAtUs - b.completedAtUs);
      for (let i = 0; i < list.length; i++) {
        const cur = list[i];
        cur.startAtUs =
          cur.lapTimeSec > 0
            ? Math.max(0, Math.round(cur.completedAtUs - cur.lapTimeSec * 1_000_000))
            : i > 0
              ? list[i - 1].completedAtUs
              : 0;
      }
    });

    const crossingsBySlot = new Map<number, GateCrossingEvent[]>();
    for (let i = 0; i < crossings.length; i++) {
      const c = crossings[i];
      let list = crossingsBySlot.get(c.slotIndex);
      if (!list) {
        list = [];
        crossingsBySlot.set(c.slotIndex, list);
      }
      list.push(c);
    }

    const maxLapUs = Math.max(15, this.store.rules.maxLapSec || 120) * 1_000_000;

    crossingsBySlot.forEach((slotCrossings, slotIndex) => {
      const slotLaps = lapsBySlot.get(slotIndex) ?? [];
      const slotBreaks = this.store.breaks
        .filter((b) => b.slotIndex === slotIndex && !this.pendingDeletedBreaks.has(b.breakId))
        .sort((a, b) => a.timestampUs - b.timestampUs);
      const sfTimestamps: number[] = [];
      for (let i = 0; i < slotCrossings.length; i++) {
        const c = slotCrossings[i];
        if (!c.invalidReason && (c.isStartFinish || sfGateIds.has(c.gateId))) {
          sfTimestamps.push(c.timestampUs);
        }
      }

      let lapCursor = 0;
      let startLapCursor = 0;
      let sfCursor = 0;
      for (let i = 0; i < slotCrossings.length; i++) {
        const c = slotCrossings[i];
        const ts = c.timestampUs;
        const isSF = Boolean(c.isStartFinish || sfGateIds.has(c.gateId));
        let suffix = "";
        let leftSuffix = "";
        let rightSuffix = "";
        let detailPrefix = "Timed";

        while (lapCursor < slotLaps.length && slotLaps[lapCursor].completedAtUs + 15_000 < ts) {
          lapCursor++;
        }
        while (startLapCursor < slotLaps.length && slotLaps[startLapCursor].startAtUs + 50_000 < ts) {
          startLapCursor++;
        }
        while (sfCursor + 1 < sfTimestamps.length && sfTimestamps[sfCursor + 1] <= ts) {
          sfCursor++;
        }

        if (isSF) {
          const matchedFinishLap =
            lapCursor < slotLaps.length &&
            Math.abs(slotLaps[lapCursor].completedAtUs - ts) <= 15_000
              ? slotLaps[lapCursor]
              : undefined;
          if (matchedFinishLap) {
            leftSuffix = `L${matchedFinishLap.lapNumber}`;
            detailPrefix = matchedFinishLap.invalidated
              ? `L${matchedFinishLap.lapNumber} (scratched)`
              : `L${matchedFinishLap.lapNumber} (${matchedFinishLap.lapTimeSec.toFixed(2)}s)`;
          }

          let matchedStartLap: (typeof slotLaps)[number] | undefined;
          for (let li = startLapCursor; li < slotLaps.length; li++) {
            const diff = slotLaps[li].startAtUs - ts;
            if (diff > 50_000) break;
            if (Math.abs(diff) <= 50_000) {
              matchedStartLap = slotLaps[li];
              break;
            }
          }
          if (matchedStartLap) {
            rightSuffix = `L${matchedStartLap.lapNumber}`;
            if (!matchedFinishLap) {
              detailPrefix = `L${matchedStartLap.lapNumber} start`;
            }
          } else {
            let nextValidCrossTs: number | undefined;
            for (let j = i + 1; j < slotCrossings.length; j++) {
              if (!slotCrossings[j].invalidReason) {
                nextValidCrossTs = slotCrossings[j].timestampUs;
                break;
              }
            }
            const hasBreakAfter = slotBreaks.some(
              (b) =>
                b.timestampUs > ts &&
                (nextValidCrossTs === undefined || b.timestampUs <= nextValidCrossTs)
            );
            if (!hasBreakAfter) {
              let prevLapNum = matchedFinishLap?.lapNumber ?? 0;
              if (prevLapNum === 0) {
                for (let li = slotLaps.length - 1; li >= 0; li--) {
                  if (slotLaps[li].completedAtUs <= ts + 15_000) {
                    prevLapNum = slotLaps[li].lapNumber;
                    break;
                  }
                }
              }
              const continuesAfter =
                !matchedFinishLap ||
                (nextValidCrossTs !== undefined && nextValidCrossTs - ts <= maxLapUs) ||
                this.store.isScopeLive;
              if (continuesAfter) {
                rightSuffix = `L${prevLapNum + 1}`;
                if (!matchedFinishLap) {
                  detailPrefix = `L${prevLapNum + 1} start`;
                }
              }
            }
          }
          suffix = rightSuffix || leftSuffix;
        } else {
          const candidateLap = lapCursor < slotLaps.length ? slotLaps[lapCursor] : undefined;
          if (
            candidateLap &&
            ts >= candidateLap.startAtUs - 50_000 &&
            ts <= candidateLap.completedAtUs + 15_000
          ) {
            suffix = `L${candidateLap.lapNumber}`;
            rightSuffix = suffix;
            detailPrefix = candidateLap.invalidated
              ? `L${candidateLap.lapNumber} (scratched)`
              : `L${candidateLap.lapNumber}`;
          } else {
            const lastSfTs =
              sfTimestamps.length > 0 && sfTimestamps[sfCursor] <= ts
                ? sfTimestamps[sfCursor]
                : undefined;
            const hasLaterSf =
              sfTimestamps.length > 0 && sfTimestamps[sfTimestamps.length - 1] > ts;
            const prevCrossTs = i > 0 ? slotCrossings[i - 1].timestampUs : lastSfTs ?? ts;
            if (lastSfTs !== undefined && !hasLaterSf && ts - prevCrossTs <= maxLapUs) {
              let prevLapNum = 0;
              for (let li = slotLaps.length - 1; li >= 0; li--) {
                if (slotLaps[li].completedAtUs <= lastSfTs + 15_000) {
                  prevLapNum = slotLaps[li].lapNumber;
                  break;
                }
              }
              const nextLapNum = prevLapNum + 1;
              suffix = `L${nextLapNum}`;
              rightSuffix = suffix;
              detailPrefix = `L${nextLapNum} (in progress)`;
            }
          }
        }

        this.crossingLapMeta.set(PilotRssiChart.crossingMetaKey(c), {
          suffix,
          leftSuffix: leftSuffix || undefined,
          rightSuffix: rightSuffix || undefined,
          detailPrefix,
        });
      }
    });
  }

  private evaluateLivePilotCrossings(slotIndex: number): Map<number, LiveCrossingEval> {
    const dragSig = this.crossingDrag ? `${this.crossingDrag.eventId}:${this.crossingDrag.tsUs}` : "";
    const pendSig =
      this.pendingCrossings.size > 0
        ? Array.from(this.pendingCrossings.entries())
            .map(([k, v]) => `${k}=${v}`)
            .join(",")
        : "";
    const delSig =
      this.pendingDeletedCrossings.size > 0 ? Array.from(this.pendingDeletedCrossings).join(",") : "";
    const nodes = this.store.nodes;
    const rules = this.store.rules;
    const rulesSig = `${rules.minLapSec}:${rules.maxLapSec}:${nodes
      .map((n) => {
        const eff = gateRulesAt(this.store, n.gateId);
        return `${n.gateId}:${n.trackOrder}:${n.role}:${eff.minLapSec}:${eff.maxLapSec}`;
      })
      .join("|")}`;
    const sig = `${this.store.stateRev ?? 0}:${this.store.crossings.length}:${slotIndex}:${dragSig}:${pendSig}:${delSig}:${rulesSig}`;
    if (sig === this.liveEvalSig) {
      return this.liveEvalByEventId;
    }
    this.liveEvalSig = sig;
    this.liveEvalByEventId.clear();

    const ordered = [...nodes].sort((a, b) => a.trackOrder - b.trackOrder);
    const orderedIdx = new Map<number, number>();
    ordered.forEach((n, idx) => orderedIdx.set(n.gateId, idx));
    const sfGate = ordered.find((n) => n.role === "START_FINISH") ?? ordered[0];
    const sfGateId = sfGate?.gateId ?? 1;
    const hasSfGate = Boolean(ordered[0] && ordered[0].role === "START_FINISH");

    const list: Array<{ ev: GateCrossingEvent; effTs: number }> = [];
    for (const c of this.store.crossings) {
      if (c.slotIndex !== slotIndex || !c.eventId || this.pendingDeletedCrossings.has(c.eventId)) {
        continue;
      }
      const effTs =
        this.crossingDrag && this.crossingDrag.eventId === c.eventId
          ? this.crossingDrag.tsUs
          : this.pendingCrossings.has(c.eventId)
            ? this.pendingCrossings.get(c.eventId)!
            : c.timestampUs;
      list.push({ ev: c, effTs });
    }
    list.sort((a, b) => (a.effTs !== b.effTs ? a.effTs - b.effTs : a.ev.eventId - b.ev.eventId));

    const lastAcceptedGateUs = new Map<number, number>();
    let lapStartUs = 0;
    let lastGateId = 0;
    let lastGateTimeUs = 0;
    let completedLaps = 0;

    // Pre-scan valid SF timestamps so in-progress vs completed lap numbering is exact
    const validSfIndices = new Set<number>();
    {
      const tmpLastGateUs = new Map<number, number>();
      let tmpLapStart = 0;
      let tmpLastGate = 0;
      let tmpLastTime = 0;
      for (let i = 0; i < list.length; i++) {
        const { ev, effTs } = list[i];
        const effRules = gateRulesAt(this.store, ev.gateId);
        const isSF = Boolean(ev.isStartFinish || ev.gateId === sfGateId);
        if (tmpLastGate !== 0 && (effTs - tmpLastTime) / 1e6 > effRules.maxLapSec) {
          tmpLapStart = 0;
          tmpLastGate = 0;
          tmpLastTime = 0;
        }
        if (!isSF && tmpLapStart === 0 && hasSfGate) continue;
        if (isSF && tmpLapStart > 0 && (effTs - tmpLapStart) / 1e6 < effRules.minLapSec) continue;
        const prevSame = tmpLastGateUs.get(ev.gateId);
        if (prevSame !== undefined && (effTs - prevSame) / 1e6 < effRules.minLapSec) continue;
        if (!isSF && tmpLapStart > 0 && tmpLastGate !== 0 && ordered.length >= 2) {
          const li = orderedIdx.get(tmpLastGate);
          const ci = orderedIdx.get(ev.gateId);
          if (li !== undefined && ci !== undefined && ci <= li) continue;
        }
        tmpLastGateUs.set(ev.gateId, effTs);
        if (isSF) {
          validSfIndices.add(i);
          tmpLapStart = effTs;
        }
        tmpLastGate = ev.gateId;
        tmpLastTime = effTs;
      }
    }

    for (let i = 0; i < list.length; i++) {
      const { ev, effTs } = list[i];
      const effRules = gateRulesAt(this.store, ev.gateId);
      const isSF = Boolean(ev.isStartFinish || ev.gateId === sfGateId);
      const gateLbl = this.labelOfGate(ev.gateId);

      if (lastGateId !== 0 && (effTs - lastGateTimeUs) / 1e6 > effRules.maxLapSec) {
        lapStartUs = 0;
        lastGateId = 0;
        lastGateTimeUs = 0;
      }

      if (!isSF && lapStartUs === 0 && hasSfGate) {
        const sfLbl = this.labelOfGate(ordered[0].gateId);
        const detail = `${gateLbl} before ${sfLbl} (Start/Finish) - waiting for lap start`;
        this.liveEvalByEventId.set(ev.eventId, {
          effTs,
          counted: false,
          invalidReason: "OUT_OF_ORDER",
          invalidDetail: detail,
          suffix: FILTER_LABELS.OUT_OF_ORDER,
          detailPrefix: detail,
        });
        continue;
      }

      if (isSF && lapStartUs > 0) {
        const lapSec = Math.max(0, (effTs - lapStartUs) / 1e6);
        if (lapSec < effRules.minLapSec) {
          const detail = `Lap would be ${lapSec.toFixed(2)}s (min lap ${effRules.minLapSec.toFixed(1)}s)`;
          this.liveEvalByEventId.set(ev.eventId, {
            effTs,
            counted: false,
            invalidReason: "MIN_LAP",
            invalidDetail: detail,
            suffix: FILTER_LABELS.MIN_LAP,
            detailPrefix: detail,
          });
          continue;
        }
      }

      const prevSameUs = lastAcceptedGateUs.get(ev.gateId);
      if (prevSameUs !== undefined) {
        const sinceSame = Math.max(0, (effTs - prevSameUs) / 1e6);
        if (sinceSame < effRules.minLapSec) {
          const detail = isSF
            ? `Lap would be ${sinceSame.toFixed(2)}s (min lap ${effRules.minLapSec.toFixed(1)}s)`
            : `${gateLbl} again after ${sinceSame.toFixed(2)}s - quicker than min lap (${effRules.minLapSec.toFixed(1)}s)`;
          this.liveEvalByEventId.set(ev.eventId, {
            effTs,
            counted: false,
            invalidReason: "MIN_LAP",
            invalidDetail: detail,
            suffix: FILTER_LABELS.MIN_LAP,
            detailPrefix: detail,
          });
          continue;
        }
      }

      if (!isSF && lapStartUs > 0 && lastGateId !== 0 && ordered.length >= 2) {
        const lastIdx = orderedIdx.get(lastGateId);
        const candIdx = orderedIdx.get(ev.gateId);
        if (lastIdx !== undefined && candIdx !== undefined && candIdx <= lastIdx) {
          const nextIdx = (lastIdx + 1) % ordered.length;
          const lastLbl = this.labelOfGate(lastGateId);
          const nextLbl = this.labelOfGate(ordered[nextIdx].gateId);
          const detail = `${gateLbl} out of track order after ${lastLbl} (expecting ${nextLbl})`;
          this.liveEvalByEventId.set(ev.eventId, {
            effTs,
            counted: false,
            invalidReason: "OUT_OF_ORDER",
            invalidDetail: detail,
            suffix: FILTER_LABELS.OUT_OF_ORDER,
            detailPrefix: detail,
          });
          continue;
        }
      }

      // Valid crossing
      lastAcceptedGateUs.set(ev.gateId, effTs);
      let suffix = "";
      let leftSuffix = "";
      let rightSuffix = "";
      let detailPrefix = "Timed";
      if (isSF) {
        if (lapStartUs > 0) {
          const lapSec = (effTs - lapStartUs) / 1e6;
          if (lapSec <= effRules.maxLapSec) {
            completedLaps++;
            leftSuffix = `L${completedLaps}`;
            detailPrefix = `L${completedLaps} (${lapSec.toFixed(2)}s)`;
          }
        }
        const nextItem = i + 1 < list.length ? list[i + 1] : undefined;
        const continuesAfter =
          leftSuffix === "" ||
          (nextItem !== undefined && (nextItem.effTs - effTs) / 1e6 <= effRules.maxLapSec) ||
          this.store.isScopeLive;
        if (continuesAfter) {
          rightSuffix = `L${completedLaps + 1}`;
          if (!leftSuffix) {
            detailPrefix = `L${completedLaps + 1} start`;
          }
        }
        suffix = rightSuffix || leftSuffix;
        lapStartUs = effTs;
      } else {
        const curLapNum = completedLaps + 1;
        let hasClosingSf = false;
        for (let j = i + 1; j < list.length; j++) {
          if (validSfIndices.has(j)) {
            hasClosingSf = true;
            break;
          }
        }
        const splitSec = lastGateTimeUs > 0 ? Math.max(0, (effTs - lastGateTimeUs) / 1e6) : 0;
        suffix = `L${curLapNum}`;
        rightSuffix = suffix;
        detailPrefix = hasClosingSf
          ? `L${curLapNum}${splitSec > 0 ? ` · +${splitSec.toFixed(2)}s` : ""}`
          : `L${curLapNum} (in progress)`;
      }
      lastGateId = ev.gateId;
      lastGateTimeUs = effTs;

      this.liveEvalByEventId.set(ev.eventId, {
        effTs,
        counted: true,
        invalidReason: null,
        invalidDetail: "",
        suffix,
        leftSuffix: leftSuffix || undefined,
        rightSuffix: rightSuffix || undefined,
        detailPrefix,
      });
    }

    return this.liveEvalByEventId;
  }

  /** Selected pilot's (or all seated pilots') passes in [from, to], oldest first. */
  private passes(from: number, to: number, gateFilter: ReadonlySet<number> | null = null): PassMarker[] {
    if (this.lapWindow) {
      from = Math.max(from, this.lapWindow.minUs);
      to = Math.min(to, this.lapWindow.maxUs);
      if (from > to) return [];
    }
    const crossings = this.store.crossings;
    const out: PassMarker[] = [];
    if (crossings.length > 0 && this.isMultiPilotMode) {
      this.syncCrossingLapMeta();
    }
    const cStart = PilotRssiChart.firstEventAtOrAfter(crossings, from);
    const inLockedLapPassBounds = (tsUs: number, eventId?: number): boolean => {
      if (!this.lapWindow) return true;
      if (
        eventId !== undefined &&
        eventId > 0 &&
        (this.lapWindowAllowedEventIds.has(eventId) ||
          this.crossingDrag?.eventId === eventId ||
          this.pendingCrossings.has(eventId))
      ) {
        return tsUs >= this.lapWindow.minUs && tsUs <= this.lapWindow.maxUs;
      }
      return tsUs >= this.lapWindow.passMinUs && tsUs <= this.lapWindow.passMaxUs;
    };

    if (this.isMultiPilotMode && this.multiPilotSlots) {
      const slotSet = new Set(this.multiPilotSlots);
      for (let i = cStart; i < crossings.length; i++) {
        const c = crossings[i];
        if (c.timestampUs > to) break;
        if (gateFilter !== null && !gateFilter.has(c.gateId)) continue;
        if (!slotSet.has(c.slotIndex)) continue;
        if (c.invalidReason) continue;
        const p = this.store.pilot(c.slotIndex);
        const who = p?.callsign ?? c.callsign ?? `P${c.slotIndex}`;
        const gateLbl = this.labelOfGate(c.gateId);
        const meta = this.crossingLapMeta.get(PilotRssiChart.crossingMetaKey(c));
        const leftTitle =
          meta?.leftSuffix ? `${who} · ${gateLbl} · ${meta.leftSuffix}` : undefined;
        const rightTitle = meta?.rightSuffix
          ? leftTitle
            ? meta.rightSuffix
            : `${who} · ${gateLbl} · ${meta.rightSuffix}`
          : undefined;
        const primaryLapSuffix = meta?.rightSuffix || meta?.leftSuffix || meta?.suffix;
        out.push({
          ts: c.timestampUs,
          gateId: c.gateId,
          counted: true,
          leftTitle,
          rightTitle,
          title: primaryLapSuffix ? `${who} · ${gateLbl} · ${primaryLapSuffix}` : `${who} · ${gateLbl}`,
          detail: `${meta?.detailPrefix ?? "Timed"} · peak ${c.peakRssiDbm.toFixed(0)}${this.unitSuffix}`,
          color: p?.color,
          slotIndex: c.slotIndex,
        });
      }
      if (out.length > 1) out.sort((a, b) => a.ts - b.ts);
      return out;
    }

    const slot = this.activePilotSlot;
    const singlePilotColor = this.shownGates.length > 1 ? undefined : this.store.pilot(slot)?.color;
    const hasLiveOverrides =
      this.crossingDrag !== null || this.pendingCrossings.size > 0 || this.pendingDeletedCrossings.size > 0;
    if (crossings.length > 0 && !hasLiveOverrides) {
      this.syncCrossingLapMeta();
    }
    const evalMap = hasLiveOverrides && crossings.length > 0 ? this.evaluateLivePilotCrossings(slot) : null;
    const scanStart = hasLiveOverrides ? 0 : cStart;

    for (let i = scanStart; i < crossings.length; i++) {
      const c = crossings[i];
      if (!hasLiveOverrides && c.timestampUs > to) break;
      if (gateFilter !== null && !gateFilter.has(c.gateId)) continue;
      if (c.slotIndex !== slot) continue;
      if (c.eventId && this.pendingDeletedCrossings.has(c.eventId)) continue;

      const evRes = c.eventId && evalMap ? evalMap.get(c.eventId) : undefined;
      const effTs = evRes ? evRes.effTs : c.timestampUs;
      if (effTs < from || effTs > to) continue;
      if (!inLockedLapPassBounds(c.timestampUs, c.eventId) && !inLockedLapPassBounds(effTs, c.eventId)) {
        continue;
      }

      const counted = evRes ? evRes.counted : !c.invalidReason;
      // Only mark valid detected crossings on the Signals chart (keep live warning feedback only while
      // actively dragging a crossing line inside minLapSec in unlocked edit mode).
      if (!counted && this.crossingDrag?.eventId !== c.eventId) {
        continue;
      }
      const gateLbl = this.labelOfGate(c.gateId);
      const invReason = evRes ? evRes.invalidReason : (c.invalidReason ?? null);
      const invDetail = evRes ? evRes.invalidDetail : (c.invalidDetail ?? "");
      const meta = !evRes ? this.crossingLapMeta.get(PilotRssiChart.crossingMetaKey(c)) : undefined;
      const suffix = evRes ? evRes.suffix : (meta?.suffix ?? "");
      const leftSuffix = evRes ? evRes.leftSuffix : meta?.leftSuffix;
      const rightSuffix = evRes ? evRes.rightSuffix : meta?.rightSuffix;
      const detailPrefix = evRes ? evRes.detailPrefix : (meta?.detailPrefix ?? "Timed");
      const leftTitle = counted && leftSuffix ? `${gateLbl} · ${leftSuffix}` : undefined;
      const rightTitle =
        counted && rightSuffix
          ? leftTitle
            ? rightSuffix
            : `${gateLbl} · ${rightSuffix}`
          : undefined;
      const primaryLapSuffix = rightSuffix || leftSuffix || suffix;

      out.push({
        ts: effTs,
        origTs: c.timestampUs,
        eventId: c.eventId,
        gateId: c.gateId,
        counted,
        leftTitle,
        rightTitle,
        title: !counted && invReason
          ? `${gateLbl}-${FILTER_SHORT_CODES[invReason] ?? invReason}`
          : primaryLapSuffix
            ? `${gateLbl} · ${primaryLapSuffix}`
            : gateLbl,
        detail: !counted && invDetail
          ? invDetail
          : `${detailPrefix} · peak ${c.peakRssiDbm.toFixed(0)}${this.unitSuffix}`,
        color: singlePilotColor,
        slotIndex: c.slotIndex,
      });
    }
    if (out.length > 1) out.sort((a, b) => a.ts - b.ts);
    return out;
  }

  /** Passes filtered to the currently checked timer subset (or all timers when none checked). */
  private focusedPasses(from: number, to: number): PassMarker[] {
    return this.passes(from, to, this.selectedGates.size > 0 ? this.selectedGates : null);
  }

  /** Index of the first frame at or after ts (binary search; frames are in time order). */
  private static firstAtOrAfter(frames: TimerTelemetryFrame[], ts: number): number {
    let lo = 0;
    let hi = frames.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].timestampUs < ts) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private rssiAt(gateId: number, slot: number, ts: number): number | undefined {
    const frames = this.store.historyFor(gateId);
    if (frames.length === 0) return undefined;
    const i = Math.min(frames.length - 1, PilotRssiChart.firstAtOrAfter(frames, ts));
    return displayRssiAtFrame(frames, i, slot, this.effectiveSmoothingPct);
  }

  // ---- drawing ---------------------------------------------------------------

  private draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const activePilots = this.isMultiPilotMode
      ? (this.multiPilotSlots ?? [])
          .map((si) => this.store.pilot(si))
          .filter((p): p is NonNullable<typeof p> => Boolean(p))
      : (() => {
          const single = this.store.pilot(this.activePilotSlot);
          return single ? [single] : [];
        })();
    if (activePilots.length === 0) return;
    const pilotEntries = activePilots
      .map((pilot) => ({ pilot, slot: this.store.pilots.indexOf(pilot) }))
      .filter((entry) => entry.slot >= 0);
    if (pilotEntries.length === 0) return;

    const padL = this.padL;
    const padT = this.padT;
    const plotW = w - padL - this.padR;
    const plotH = h - padT - PAD.b;
    this.plot = { x: padL, w: plotW, h: plotH };

    if (this.endUs !== null) this.endUs = this.clampEnd(this.endUs);
    const end = this.viewEnd();
    const ref = this.endUs === null ? end : this.refUs;
    const start = end - this.windowUs;

    this.updateAutoY(
      start,
      end,
      pilotEntries.map((e) => e.slot)
    );

    const xScale = plotW / this.windowUs;
    const ySpanLocal = Math.max(4, this.yMax - this.yMin);
    const yScale = plotH / ySpanLocal;
    const yMaxLocal = this.yMax;
    const xOf = (ts: number) => padL + (ts - start) * xScale;
    const yOf = (dbm: number) => padT + (yMaxLocal - dbm) * yScale;

    this.drawGrid(ctx, w, h, start, end, ref, xOf, yOf);

    if (this.latest > 0) {
      // Traces, decimated to roughly one point per pixel when zoomed out.
      ctx.save();
      ctx.beginPath();
      ctx.rect(padL, padT - 4, plotW, plotH + 8);
      ctx.clip();
      ctx.lineJoin = "round";
      ctx.lineWidth = 1.6;
      const gates = this.shownGates;
      gates.forEach((gate, gateIdx) => {
        const frames = this.store.historyFor(gate.gateId);
        const isPausedView = this.endUs !== null || (this.drag !== null && "startEndUs" in this.drag);
        const capEnd = isPausedView && ref > 0 ? Math.min(end, ref) : end;
        const from = Math.max(0, PilotRssiChart.firstAtOrAfter(frames, start) - 1);
        const to = Math.min(frames.length - 1, PilotRssiChart.firstAtOrAfter(frames, capEnd));
        if (to - from < 1) return;
        const samplePeriodUs =
          this.hwMode === "rotorhazard"
            ? 100_000
            : this.hwMode === "fpvgate" || this.hwMode === "fpvgate_usbnet" || this.hwMode === "laprf_usb"
              ? 50_000
              : 20_000;
        const estSamples = this.windowUs / samplePeriodUs;
        const step = Math.max(1, Math.floor(estSamples / Math.max(1, plotW)));
        const smPct = this.effectiveSmoothingPct;
        for (const entry of pilotEntries) {
          const { values, offset } = computeDisplayRssiSlice(
            frames,
            from,
            to,
            entry.slot,
            smPct,
            this.displayRssiScratch
          );
          this.displayRssiScratch = values;
          ctx.strokeStyle = this.traceColorOf(gate.gateId, entry.pilot.color);
          ctx.setLineDash([]);
          ctx.beginPath();
          let lastY = padT;
          let lastTs = 0;
          if (step === 1) {
            for (let i = from; i <= to; i++) {
              const x = xOf(frames[i].timestampUs);
              const rawV = values[i - offset];
              const y = yOf(rawV !== undefined && rawV > -126.5 ? rawV : this.yMin);
              if (i === from) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
              lastY = y;
              lastTs = frames[i].timestampUs;
            }
          } else {
            // Anchor decimation buckets to immutable `timestampUs` (rather than 8-bit wrapping `seqNum`
            // or mutable array index `i`, which shifts on `trimHistory`) and preserve each bucket's
            // peak RSSI so gate crossings never shimmer or alias while scrolling zoomed-out windows.
            const bucketUs = step * samplePeriodUs;
            let started = false;
            let curBucket = -1;
            let peakVal = -Infinity;
            let peakTs = 0;
            for (let i = from; i <= to; i++) {
              const fr = frames[i];
              const b = Math.floor(fr.timestampUs / bucketUs);
              const rawV = values[i - offset];
              const val = rawV !== undefined && rawV > -126.5 ? rawV : this.yMin;
              if (b !== curBucket) {
                if (curBucket >= 0) {
                  const bx = xOf(peakTs);
                  const by = yOf(peakVal);
                  if (!started) {
                    ctx.moveTo(bx, by);
                    started = true;
                  } else {
                    ctx.lineTo(bx, by);
                  }
                  lastY = by;
                  lastTs = peakTs;
                }
                curBucket = b;
                peakVal = val;
                peakTs = fr.timestampUs;
              } else if (val >= peakVal) {
                peakVal = val;
                peakTs = fr.timestampUs;
              }
            }
            if (curBucket >= 0) {
              const bx = xOf(peakTs);
              const by = yOf(peakVal);
              if (!started) ctx.moveTo(bx, by);
              else ctx.lineTo(bx, by);
              lastY = by;
              lastTs = peakTs;
            }
          }
          if (
            this.endUs === null &&
            to === frames.length - 1 &&
            end > lastTs &&
            end - lastTs > 25_000 &&
            end - lastTs <= 120_000
          ) {
            ctx.lineTo(Math.min(padL + plotW, xOf(end)), lastY);
          }
          ctx.stroke();
        }
      });
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Shift+drag Y box-zoom overlay
    if (this.yZoomBox) {
      const ya = Math.max(padT, Math.min(padT + plotH, Math.min(this.yZoomBox.y0, this.yZoomBox.y1)));
      const yb = Math.max(padT, Math.min(padT + plotH, Math.max(this.yZoomBox.y0, this.yZoomBox.y1)));
      ctx.save();
      ctx.fillStyle = withAlpha(theme.accent, 0.12);
      ctx.fillRect(padL, ya, plotW, Math.max(1, yb - ya));
      ctx.strokeStyle = theme.accent;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(padL, ya + 0.5);
      ctx.lineTo(w - this.padR, ya + 0.5);
      ctx.moveTo(padL, yb + 0.5);
      ctx.lineTo(w - this.padR, yb + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      const dHigh = Math.round(this.dbmAt(ya));
      const dLow = Math.round(this.dbmAt(yb));
      ctx.fillStyle = theme.accent;
      ctx.font = font(600, 10.5, true);
      ctx.textAlign = "left";
      ctx.fillText(`Zoom Y: ${dLow} to ${dHigh}${this.unitSuffix}`, padL + 8, (ya + yb) / 2 + 3.5);
      ctx.restore();
    }

    if (this.focus !== null || this.isAllTimersMode) {
      this.drawThresholds(ctx, w, plotW, plotH);
    } else {
      this.tags = [];
    }
    if (this.latest === 0 && this.store.crossings.length === 0 && this.store.breaks.length === 0) {
      this.crossingBoxes = [];
      return;
    }

    // Pass markers: dashed in the gate's (or pilot's) colour when timed, red when set aside.
    // When paused & unlocked on a focused timer, crossings render interactive pill handles with `×` delete.
    ctx.font = font(600, 10.5);
    const passes = this.focusedPasses(start, end);
    const rows = passes.length > 0 ? this.labelRows(ctx, start, end) : this.cachedLabelRows;
    const canEdit = this.canEditCrossings;
    const canEditBreaks =
      !this.isMultiPilotMode &&
      this.contextMode === "practice" &&
      (this.lapWindow !== null || (!this.chartLinesLocked && this.endUs !== null));
    const prevCrossingHit =
      (canEdit || canEditBreaks) && !this.tagDrag && this.hoverX !== null && this.hoverY !== null
        ? this.crossingAt(this.hoverX, this.hoverY)
        : null;
    const nextCrossingBoxes: CrossingBox[] = [];
    let hovered: PassMarker | null = null;

    if (this.crossingDrag && this.crossingDrag.origTsUs >= start && this.crossingDrag.origTsUs <= end) {
      const origX = xOf(this.crossingDrag.origTsUs);
      const origColor = this.traceColorOf(
        this.crossingDrag.gateId,
        !this.isMultiPilotMode ? activePilots[0]?.color : undefined
      );
      ctx.save();
      ctx.strokeStyle = withAlpha(origColor, 0.28);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(origX, padT);
      ctx.lineTo(origX, padT + plotH);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(padL, padT, plotW, plotH);
    ctx.clip();

    passes.forEach((p) => {
      const x = xOf(p.ts);
      const color = p.counted ? adaptColorForTheme(p.color || this.colorOf(p.gateId)) : theme.bad;
      const editable = canEdit && ((p.eventId ?? 0) > 0 || Boolean(p.isFiltered));
      const isDraggingThis = editable && !p.isFiltered && this.crossingDrag?.eventId === p.eventId;
      const isSameHitBox = Boolean(
        prevCrossingHit &&
          !prevCrossingHit.box.isBreak &&
          (p.isFiltered
            ? prevCrossingHit.box.isFiltered &&
              prevCrossingHit.box.gateId === p.gateId &&
              prevCrossingHit.box.origTsUs === (p.origTs ?? p.ts)
            : !prevCrossingHit.box.isFiltered && prevCrossingHit.box.eventId === p.eventId)
      );
      const isActiveCrossing = editable && (isDraggingThis || isSameHitBox);
      const isHoverDelete =
        editable && !isDraggingThis && Boolean(prevCrossingHit?.inDelete && isSameHitBox);

      ctx.save();
      ctx.strokeStyle = withAlpha(color, isActiveCrossing ? 0.96 : p.counted ? 0.75 : 0.92);
      ctx.lineWidth = isActiveCrossing ? 2 : editable ? 1.4 : p.counted ? 1 : 1.5;
      ctx.setLineDash(isDraggingThis ? [] : editable ? (p.counted ? [4, 3] : [5, 3]) : p.counted ? [2, 3] : [5, 3]);
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, padT + plotH);
      ctx.stroke();
      ctx.restore();

      const lbl = this.labelOf(p);
      const hasLeft = Boolean(p.counted && p.leftTitle);
      const hasRight = Boolean(p.counted && p.rightTitle);
      const rawRow = rows.get(PilotRssiChart.keyOf(p)) ?? 0;
      if (editable) {
        const row = Math.max(0, rawRow);
        ctx.font = font(700, 10.5);
        const delW = 16;
        const leftCandW = p.leftTitle ? ctx.measureText(p.leftTitle).width + 12 + delW : 0;
        const pillSide: "left" | "right" =
          hasLeft && (!hasRight || x - leftCandW - 4 >= padL + 2) ? "left" : "right";
        const pillText =
          pillSide === "left" && p.leftTitle
            ? p.leftTitle
            : pillSide === "right" && p.rightTitle && !hasLeft
              ? p.rightTitle
              : lbl;
        const textW = ctx.measureText(pillText).width;
        const pillW = textW + 12 + delW;
        const pillY = p.counted
          ? padT + 2 + row * (TAG_H + 3)
          : Math.max(padT + 2, padT + plotH - TAG_H - 3 - row * (TAG_H + 3));
        const pillX =
          pillSide === "left"
            ? Math.max(padL + 2, Math.min(Math.max(padL + 2, padL + plotW - pillW - 2), x - pillW - 4))
            : Math.max(padL + 2, Math.min(Math.max(padL + 2, padL + plotW - pillW - 2), x + 4));
        const delX = pillX + pillW - delW;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, TAG_H, 5);
        if (isDraggingThis) {
          ctx.fillStyle = color;
          ctx.fill();
        } else {
          ctx.fillStyle = p.counted ? theme.surface : withAlpha(theme.bad, 0.14);
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.lineWidth = p.counted ? 1 : 1.4;
          ctx.stroke();
        }
        if (isActiveCrossing) {
          ctx.strokeStyle = p.counted ? theme.text : theme.bad;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        const fg = isDraggingThis ? inkOnColor(color) : color;
        ctx.fillStyle = fg;
        ctx.textAlign = "left";
        ctx.fillText(pillText, pillX + 7, pillY + 12.5);

        // Companion side label across the Start/Finish line (`H1 · L3 | [ H1 · L4 | × ]` or `[ H1 · L4 | × ] | H1 · L5`)
        if (hasLeft && hasRight) {
          const compText = pillSide === "right" ? p.leftTitle! : p.rightTitle!;
          ctx.save();
          ctx.font = font(600, 10.5);
          ctx.fillStyle = withAlpha(color, 0.88);
          ctx.textAlign = "left";
          const cw = ctx.measureText(compText).width;
          if (pillSide === "right") {
            const cxText = x - cw - 5;
            if (cxText >= padL + 2 && cxText + cw + 3 <= pillX) {
              ctx.fillText(compText, cxText, pillY + 12.5);
            }
          } else {
            const cxText = x + 5;
            if (cxText + cw <= padL + plotW - 2 && cxText >= pillX + pillW + 3) {
              ctx.fillText(compText, cxText, pillY + 12.5);
            }
          }
          ctx.restore();
        }

        // Separator and `×` delete icon inside right end of handle
        ctx.save();
        if (isHoverDelete) {
          ctx.fillStyle = theme.bad;
          ctx.beginPath();
          ctx.roundRect(delX + 1, pillY + 2, delW - 3, TAG_H - 4, 3.5);
          ctx.fill();
        } else {
          ctx.strokeStyle = withAlpha(fg, 0.26);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(delX + 0.5, pillY + 3.5);
          ctx.lineTo(delX + 0.5, pillY + TAG_H - 3.5);
          ctx.stroke();
        }
        const cx = delX + delW * 0.5 - 0.5;
        const cy = pillY + TAG_H * 0.5;
        const rHalf = 2.8;
        ctx.strokeStyle = isHoverDelete ? "#ffffff" : fg;
        ctx.lineWidth = 1.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(cx - rHalf, cy - rHalf);
        ctx.lineTo(cx + rHalf, cy + rHalf);
        ctx.moveTo(cx + rHalf, cy - rHalf);
        ctx.lineTo(cx - rHalf, cy + rHalf);
        ctx.stroke();
        ctx.restore();

        nextCrossingBoxes.push({
          eventId: p.eventId ?? 0,
          gateId: p.gateId,
          slotIndex: p.slotIndex ?? this.activePilotSlot,
          origTsUs: p.origTs ?? p.ts,
          tsUs: p.ts,
          title: lbl,
          counted: p.counted,
          isFiltered: p.isFiltered,
          lineX: x,
          pillX,
          pillY,
          pillW,
          delX,
          delY: pillY,
          delW,
        });
      } else if (rawRow >= 0) {
        const isLiveScroll = this.endUs === null;
        ctx.fillStyle = color;
        ctx.font = font(600, 10.5);
        ctx.textAlign = "left";
        const ty = p.counted
          ? padT + 11 + rawRow * 12
          : Math.max(padT + 11, padT + plotH - 5 - rawRow * 12);
        if (hasLeft && hasRight) {
          const lw = ctx.measureText(p.leftTitle!).width;
          const lx = x - lw - 5;
          if (isLiveScroll || lx >= padL + 1) {
            ctx.fillText(p.leftTitle!, lx, ty);
          }
          const rw = ctx.measureText(p.rightTitle!).width;
          const rx = x + 5;
          if (isLiveScroll || rx + rw <= padL + plotW - 1) {
            ctx.fillText(p.rightTitle!, rx, ty);
          }
        } else if (hasLeft && !hasRight) {
          const lw = ctx.measureText(p.leftTitle!).width;
          const lx = isLiveScroll
            ? x - lw - 5
            : Math.max(padL + 2, Math.min(Math.max(padL + 2, padL + plotW - lw - 2), x - lw - 5));
          ctx.fillText(p.leftTitle!, lx, ty);
        } else {
          const tw = ctx.measureText(lbl).width;
          const tx = isLiveScroll
            ? x + 4
            : Math.max(padL + 2, Math.min(Math.max(padL + 2, padL + plotW - tw - 2), x + 4));
          ctx.fillText(lbl, tx, ty);
        }
      }

      if (isActiveCrossing) {
        hovered = p;
      } else if (this.hoverX !== null && Math.abs(this.hoverX - x) <= MARKER_HIT_PX) {
        hovered = p;
      }
    });

    ctx.restore();

    // Manual pilot Break markers (`BREAK`) — splits before/after stints so dead air never forms a phantom lap.
    if (!this.isMultiPilotMode && this.store.breaks.length > 0) {
      const slot = this.activePilotSlot;
      const breakColor = "#f59e0b";
      for (const br of this.store.breaks) {
        if (br.slotIndex !== slot || this.pendingDeletedBreaks.has(br.breakId)) continue;
        const isDraggingBr = Boolean(
          this.crossingDrag?.isBreak && this.crossingDrag.eventId === br.breakId
        );
        const effTs = isDraggingBr
          ? this.crossingDrag!.tsUs
          : (this.pendingBreaks.get(br.breakId) ?? br.timestampUs);
        if (effTs < start || effTs > end) continue;
        const bx = xOf(effTs);
        const isActiveBr =
          canEditBreaks &&
          (isDraggingBr ||
            Boolean(prevCrossingHit?.box.isBreak && prevCrossingHit.box.eventId === br.breakId));
        const isHoverDelBr =
          canEditBreaks &&
          !isDraggingBr &&
          Boolean(
            prevCrossingHit?.inDelete &&
              prevCrossingHit.box.isBreak &&
              prevCrossingHit.box.eventId === br.breakId
          );

        ctx.save();
        ctx.strokeStyle = withAlpha(breakColor, isActiveBr ? 0.98 : 0.88);
        ctx.lineWidth = isActiveBr ? 2.2 : 1.7;
        ctx.setLineDash(isDraggingBr ? [] : [6, 4]);
        ctx.beginPath();
        ctx.moveTo(bx, padT);
        ctx.lineTo(bx, padT + plotH);
        ctx.stroke();
        ctx.restore();

        const bLbl = "BREAK";
        if (canEditBreaks) {
          ctx.font = font(700, 10.5);
          const delW = 16;
          const textW = ctx.measureText(bLbl).width;
          const pillW = textW + 12 + delW;
          const pillY = padT + 2;
          const pillX = Math.max(
            padL + 2,
            Math.min(Math.max(padL + 2, padL + plotW - pillW - 2), bx - pillW * 0.5)
          );
          const delX = pillX + pillW - delW;
          ctx.beginPath();
          ctx.roundRect(pillX, pillY, pillW, TAG_H, 5);
          if (isDraggingBr) {
            ctx.fillStyle = breakColor;
            ctx.fill();
          } else {
            ctx.fillStyle = theme.surface;
            ctx.fill();
            ctx.strokeStyle = breakColor;
            ctx.lineWidth = isActiveBr ? 1.6 : 1.2;
            ctx.stroke();
          }
          const fg = isDraggingBr ? inkOnColor(breakColor) : breakColor;
          ctx.fillStyle = fg;
          ctx.textAlign = "left";
          ctx.fillText(bLbl, pillX + 7, pillY + 12.5);

          ctx.save();
          if (isHoverDelBr) {
            ctx.fillStyle = theme.bad;
            ctx.beginPath();
            ctx.roundRect(delX + 1, pillY + 2, delW - 3, TAG_H - 4, 3.5);
            ctx.fill();
          } else {
            ctx.strokeStyle = withAlpha(fg, 0.28);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(delX + 0.5, pillY + 3.5);
            ctx.lineTo(delX + 0.5, pillY + TAG_H - 3.5);
            ctx.stroke();
          }
          const cx = delX + delW * 0.5 - 0.5;
          const cy = pillY + TAG_H * 0.5;
          const rHalf = 2.8;
          ctx.strokeStyle = isHoverDelBr ? "#ffffff" : fg;
          ctx.lineWidth = 1.5;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(cx - rHalf, cy - rHalf);
          ctx.lineTo(cx + rHalf, cy + rHalf);
          ctx.moveTo(cx + rHalf, cy - rHalf);
          ctx.lineTo(cx - rHalf, cy + rHalf);
          ctx.stroke();
          ctx.restore();

          nextCrossingBoxes.push({
            eventId: br.breakId,
            gateId: 0,
            slotIndex: slot,
            origTsUs: br.timestampUs,
            tsUs: effTs,
            title: "Break",
            counted: true,
            isBreak: true,
            lineX: bx,
            pillX,
            pillY,
            pillW,
            delX,
            delY: pillY,
            delW,
          });
        } else {
          ctx.fillStyle = breakColor;
          ctx.font = font(700, 10.5);
          const tw = ctx.measureText(bLbl).width;
          const tx = Math.max(padL + 2, Math.min(padL + plotW - tw - 2, bx + 4));
          ctx.fillText(bLbl, tx, padT + 11);
        }
      }
    }

    this.crossingBoxes = nextCrossingBoxes;
    const nextCrossingXs = nextCrossingBoxes
      .filter((b) => !b.isFiltered && !b.isBreak)
      .map((b) => Math.round(b.lineX))
      .join(",");
    const canvasEl = ctx.canvas;
    if (canvasEl && canvasEl.dataset.crossingXs !== nextCrossingXs) {
      canvasEl.dataset.crossingXs = nextCrossingXs;
    }

    // Live click-to-place `+` preview when adding a crossing across multiple / All timers
    const placePreview =
      this.addCrossingArmed &&
      canEdit &&
      !this.crossingDrag &&
      !this.tagDrag &&
      !this.drag &&
      !prevCrossingHit &&
      this.hoverX !== null &&
      this.hoverY !== null
        ? this.nearestGateAtPoint(this.hoverX, this.hoverY)
        : null;
    if (placePreview) {
      const px = Math.max(padL, Math.min(padL + plotW, this.hoverX!));
      const py = placePreview.traceY;
      const pColor = this.traceColorOf(
        placePreview.gateId,
        !this.isMultiPilotMode ? activePilots[0]?.color : undefined
      );
      const gLbl = this.labelOfGate(placePreview.gateId);
      const pLbl =
        placePreview.dbm !== undefined
          ? `+ ${gLbl} · ${placePreview.dbm.toFixed(0)}${this.unitSuffix}`
          : `+ ${gLbl}`;
      ctx.save();
      ctx.strokeStyle = withAlpha(pColor, 0.85);
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(px, padT);
      ctx.lineTo(px, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = pColor;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = theme.surface;
      ctx.stroke();

      ctx.font = font(700, 10.5);
      const pw = ctx.measureText(pLbl).width + 14;
      const pillX = Math.max(padL + 2, Math.min(padL + plotW - pw - 2, px + 8));
      const pillY = Math.max(padT + 2, Math.min(padT + plotH - TAG_H - 2, py - TAG_H - 6));
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pw, TAG_H, 5);
      ctx.fillStyle = pColor;
      ctx.fill();
      ctx.fillStyle = inkOnColor(pColor);
      ctx.textAlign = "left";
      ctx.fillText(pLbl, pillX + 7, pillY + 12.5);
      ctx.restore();
    }

    if (this.crossingDrag) {
      if (this.crossingDrag.isBreak) {
        this.syncDragReadout("BREAK");
      } else {
        const pilotEntry = pilotEntries[0];
        const liveDbm = pilotEntry
          ? this.rssiAt(this.crossingDrag.gateId, pilotEntry.slot, this.crossingDrag.tsUs)
          : undefined;
        const gLbl = this.labelOfGate(this.crossingDrag.gateId);
        const readout =
          liveDbm !== undefined
            ? `${gLbl} · ${liveDbm.toFixed(1)}${this.unitSuffix}`
            : gLbl;
        this.syncDragReadout(readout);
      }
    } else if (this.tagDrag) {
      const gLbl = this.labelOfGate(this.tagDrag.gateId);
      const kindLbl = this.isLapRF
        ? "Thresh"
        : this.tagDrag.kind === "enter"
          ? "Enter"
          : "Exit";
      const valLbl =
        this.isLapRF || this.isRH
          ? `${Math.round(this.tagDrag.dbm)}`
          : this.tagDrag.dbm.toFixed(1);
      const suffix = this.isMultiPilotMode ? " (all pilots)" : "";
      this.syncDragReadout(`${gLbl} · ${kindLbl} ${valLbl}${this.unitSuffix}${suffix}`);
    } else {
      if (this.lastDragReadoutText !== null) {
        this.syncDragReadout(null);
      }
      if (
        !this.tagDrag &&
        !this.yZoomBox &&
        !canEdit &&
        this.hoverX !== null &&
        this.hoverX >= padL &&
        this.hoverX <= padL + plotW
      ) {
        this.drawCursor(ctx, h, plotH, this.hoverX, hovered);
      } else if (
        !this.tagDrag &&
        !this.yZoomBox &&
        this.hoverX === null &&
        this.externalHoverTsUs !== null &&
        this.externalHoverTsUs >= start &&
        this.externalHoverTsUs <= end
      ) {
        this.drawCursor(ctx, h, plotH, xOf(this.externalHoverTsUs), null);
      }
    }

    if (this.onViewportSync && !this.applyingExternalSync) {
      const hoverTsUs =
        this.hoverX !== null && this.hoverX >= padL && this.hoverX <= padL + plotW
          ? Math.round(this.timeAt(this.hoverX))
          : null;
      const ownDragEndUs =
        this.endUs === null && this.drag && "startEndUs" in this.drag ? this.drag.startEndUs : null;
      const effectiveDragEndUs = ownDragEndUs ?? this.externalDragEndUs;
      const syncSig = `${this.endUs ?? "live"}|${this.refUs}|${effectiveDragEndUs ?? "nodrag"}|${this.windowUs}|${this.autoX ? 1 : 0}|${
        hoverTsUs !== null ? Math.round(hoverTsUs / 5000) : "none"
      }`;
      if (syncSig !== this.lastEmittedSyncSig) {
        this.lastEmittedSyncSig = syncSig;
        this.onViewportSync({
          endUs: this.endUs,
          refUs: this.refUs,
          dragEndUs: ownDragEndUs,
          windowUs: this.windowUs,
          autoX: this.autoX,
          hoverTsUs,
        });
      }
    }
  }

  private syncDragReadout(text: string | null): void {
    if (text === this.lastDragReadoutText) return;
    this.lastDragReadoutText = text;
    const readoutEl = this.el.querySelector<HTMLElement>('[data-slot="drag-readout"]');
    const hintEl = this.el.querySelector<HTMLElement>('[data-slot="hint"]');
    if (!readoutEl) return;
    if (text === null) {
      readoutEl.hidden = true;
      readoutEl.textContent = "";
      if (hintEl) hintEl.hidden = false;
    } else {
      readoutEl.textContent = text;
      readoutEl.hidden = false;
      if (hintEl) hintEl.hidden = true;
    }
  }

  /**
   * Dual Enter and Exit threshold lines per focused gate, with draggable tags at the right
   * edge. Tags that would overlap are moved into extra columns to the left. Outlined tags
   * use the pilot's own threshold; filled tags are calibrated for that gate.
   */
  private drawThresholds(ctx: CanvasRenderingContext2D, w: number, plotW: number, plotH: number): void {
    const padT = this.padT;
    ctx.font = font(700, 10.5);
    const items: Array<{
      gateId: number;
      kind: "enter" | "exit";
      dbm: number;
      calibrated: boolean;
      text: string;
      lineY: number;
      width: number;
    }> = [];
    const measureStablePillWidth = (label: string): number =>
      Math.max(ctx.measureText(label).width, ctx.measureText(label.replace(/\d/g, "8")).width) + 14;
    const thresholdGateIds = this.focus === null ? [0] : this.shownGates.map((p) => p.gateId);
    for (const gId of thresholdGateIds) {
      const en = this.thresholdOf(gId);
      const enDisp = Math.round(en.dbm);
      const enText = this.isLapRF ? `Thresh ${enDisp}` : `Enter ${enDisp}`;
      const enY = Math.max(padT, Math.min(padT + plotH, this.yOf(en.dbm)));
      items.push({
        gateId: gId,
        kind: "enter",
        dbm: en.dbm,
        calibrated: en.calibrated,
        text: enText,
        lineY: enY,
        width: measureStablePillWidth(enText),
      });
      if (!this.isLapRF) {
        const ex = this.exitThresholdOf(gId);
        const exText = `Exit ${Math.round(ex.dbm)}`;
        const exY = Math.max(padT, Math.min(padT + plotH, this.yOf(ex.dbm)));
        items.push({
          gateId: gId,
          kind: "exit",
          dbm: ex.dbm,
          calibrated: ex.calibrated,
          text: exText,
          lineY: exY,
          width: measureStablePillWidth(exText),
        });
      }
    }
    const colW = Math.max(...items.map((i) => i.width), 40) + TAG_GAP;

    const padL = this.padL;
    const rightEdge = padL + plotW - 6;
    // Column layout: each tag takes the right-most column where it doesn't overlap another.
    const columns: Array<Array<{ top: number }>> = [];
    const placed: TagBox[] = [];
    for (const item of [...items].sort((a, b) => a.lineY - b.lineY)) {
      const top = item.lineY - TAG_H / 2;
      let col = 0;
      while (columns[col]?.some((o) => Math.abs(o.top - top) < TAG_H + 2)) col++;
      (columns[col] ??= []).push({ top });
      placed.push({
        gateId: item.gateId,
        kind: item.kind,
        x: rightEdge - item.width - col * colW,
        y: top,
        w: item.width,
        lineY: item.lineY,
      });
    }
    this.tags = placed;

    const hoveredTag =
      this.tagDrag
        ? { gateId: this.tagDrag.gateId, kind: this.tagDrag.kind }
        : this.hoverX !== null && this.hoverY !== null
          ? this.tagAt(this.hoverX, this.hoverY)
          : null;
    for (const item of items) {
      const color = item.kind === "enter" ? this.colorOf(item.gateId) : "#94a3b8";
      const box = placed.find((b) => b.gateId === item.gateId && b.kind === item.kind)!;
      const isActive =
        hoveredTag !== null && hoveredTag.gateId === item.gateId && hoveredTag.kind === item.kind;
      // Line across the plot, joined to its tag.
      ctx.save();
      ctx.strokeStyle = withAlpha(color, isActive ? 0.95 : item.kind === "enter" ? 0.55 : 0.42);
      ctx.lineWidth = isActive ? 1.6 : 1.1;
      ctx.setLineDash(item.kind === "enter" ? [6, 4] : [3, 4]);
      ctx.beginPath();
      ctx.moveTo(padL, item.lineY);
      ctx.lineTo(padL + plotW, item.lineY);
      ctx.stroke();
      ctx.restore();
      // Tag
      ctx.beginPath();
      ctx.roundRect(box.x, box.y, box.w, TAG_H, 5);
      if (item.calibrated) {
        ctx.fillStyle = color;
        ctx.fill();
      } else {
        ctx.fillStyle = theme.surface;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      if (isActive) {
        ctx.strokeStyle = theme.text;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.fillStyle = item.calibrated ? inkOnColor(color) : color;
      ctx.font = font(700, 10.5);
      ctx.textAlign = "center";
      ctx.fillText(item.text, box.x + box.w * 0.5, box.y + 12.5);
    }
  }

  private labelOf(p: PassMarker): string {
    return p.title;
  }

  /**
   * Puts counted labels along the top of the plot and rejected (`OO`/`TS`/`TL`/`SP`) labels
   * along the bottom of the plot so rejected tags never collide with counted lap markers.
   * Memoizes each pass's assigned row by immutable pass key so dense bursts of rejected ("red")
   * crossings never flip between rows (`0 <-> 1`) as older passes scroll off the left edge.
   */
  private labelRows(ctx: CanvasRenderingContext2D, start: number, end: number): Map<string, number> {
    const lookbackStart = Math.max(0, start - this.windowUs * 2);
    const windowPasses = this.focusedPasses(lookbackStart, end);
    const firstTs = windowPasses.length > 0 ? windowPasses[0].ts : 0;
    const lastTs = windowPasses.length > 0 ? windowPasses[windowPasses.length - 1].ts : 0;
    const multiSig = this.isMultiPilotMode ? (this.multiPilotSlots ?? []).join(",") : "";
    const editMode = this.canEditCrossings ? 1 : 0;
    const dragSig = this.crossingDrag ? `${this.crossingDrag.eventId}:${this.crossingDrag.tsUs}` : "";
    const layoutSig = `${editMode}:${dragSig}:${this.pendingCrossings.size}:${Math.round(this.windowUs)}:${Math.round(this.plot.w)}:${this.selectedGatesKey}:${this.activePilotSlot}:${multiSig}`;
    if (layoutSig !== this.stickyPassLayoutSig) {
      this.stickyPassLayoutSig = layoutSig;
      this.stickyPassRowByKey.clear();
    }
    const sig = `${windowPasses.length}:${firstTs}:${lastTs}:${this.store.laps.length}:${layoutSig}`;
    if (sig === this.cachedLabelSig) {
      return this.cachedLabelRows;
    }

    const rowCount = editMode ? 2 : 3;
    const rows = new Map<string, number>();
    const topRowEnd = new Array<number>(rowCount).fill(-Infinity);
    const botRowEnd = new Array<number>(rowCount).fill(-Infinity);
    const pxPerUs = Math.max(1e-9, this.plot.w / this.windowUs);
    const measureCached = (txt: string): number => {
      let w = this.labelWidthCache.get(txt);
      if (w === undefined) {
        w = ctx.measureText(txt).width;
        if (this.labelWidthCache.size > 512) this.labelWidthCache.clear();
        this.labelWidthCache.set(txt, w);
      }
      return w;
    };
    for (let i = 0; i < windowPasses.length; i++) {
      const p = windowPasses[i];
      const key = PilotRssiChart.keyOf(p);
      const lbl = this.labelOf(p);
      const rightW = p.rightTitle ? measureCached(p.rightTitle) : !p.leftTitle ? measureCached(lbl) : 0;
      const leftW = p.leftTitle ? measureCached(p.leftTitle) : 0;
      const x = p.ts * pxPerUs;
      const targetRowEnd = p.counted ? topRowEnd : botRowEnd;
      const padExtra = editMode && ((p.eventId ?? 0) > 0 || p.isFiltered) ? 32 : 4;
      const leftEdge = leftW > 0 ? x - leftW - (editMode ? padExtra : 6) : x;
      const rightEdge = rightW > 0 ? x + rightW + padExtra : x + 4;

      let row = this.stickyPassRowByKey.get(key);
      if (row === undefined) {
        row = -1;
        for (let r = 0; r < rowCount; r++) {
          if (leftEdge > targetRowEnd[r] + 6) {
            row = r;
            break;
          }
        }
        if (row < 0 && editMode) {
          // When paused & unlocked for editing, keep pills clickable on the least-recently-used row.
          let bestRow = 0;
          for (let r = 1; r < rowCount; r++) {
            if (targetRowEnd[r] < targetRowEnd[bestRow]) bestRow = r;
          }
          row = bestRow;
        }
        this.stickyPassRowByKey.set(key, row);
      }
      if (row >= 0 && row < rowCount && rightEdge > targetRowEnd[row]) {
        targetRowEnd[row] = rightEdge;
      }
      rows.set(key, row);
    }
    if (this.stickyPassRowByKey.size > 4_000) {
      this.stickyPassRowByKey.clear();
      rows.forEach((v, k) => this.stickyPassRowByKey.set(k, v));
    }
    this.cachedLabelSig = sig;
    this.cachedLabelRows = rows;
    return rows;
  }

  private static keyOf(p: PassMarker): string {
    return `${p.ts}:${p.gateId}:${p.slotIndex ?? 0}:${p.counted ? 1 : 0}`;
  }

  private drawGrid(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    start: number,
    end: number,
    ref: number,
    xOf: (ts: number) => number,
    yOf: (dbm: number) => number
  ): void {
    ctx.font = font(500, 10.5, true);
    ctx.lineWidth = 1;
    const ySpan = Math.max(4, this.yMax - this.yMin);
    const dStep = this.isLapRF
      ? ySpan <= 500
        ? 100
        : ySpan <= 1400
          ? 250
          : 500
      : this.isRH
        ? ySpan <= 40
          ? 5
          : ySpan <= 90
            ? 15
            : ySpan <= 160
              ? 25
              : 50
        : ySpan <= 14
          ? 2
          : ySpan <= 32
            ? 5
            : ySpan <= 90
              ? 10
              : 15;
    const padL = this.padL;
    const padT = this.padT;
    for (let level = Math.ceil(this.yMin / dStep) * dStep; level <= this.yMax; level += dStep) {
      const y = Math.round(yOf(level)) + 0.5;
      if (y < padT - 1 || y > h - PAD.b + 1) continue;
      ctx.strokeStyle = theme.grid;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - this.padR, y);
      ctx.stroke();
      ctx.fillStyle = theme.text3;
      ctx.textAlign = "right";
      ctx.fillText(`${level}`, padL - (this.isMobileLayout ? 4 : 10), y + 3.5);
    }

    // Time ticks, labelled relative to now (or to when the view was paused).
    const winSec = this.windowUs / 1e6;
    const stepSec =
      winSec <= 0.8
        ? 0.1
        : winSec <= 1.8
          ? 0.25
          : winSec <= 4
            ? 0.5
            : winSec <= 8
              ? 1
              : winSec <= 12
                ? 2
                : winSec <= 20
                  ? 3
                  : winSec <= 38
                    ? 5
                    : winSec <= 75
                      ? 10
                      : winSec <= 160
                        ? 20
                        : winSec <= 400
                          ? 60
                          : 120;
    const stepUs = stepSec * 1e6;
    ctx.textAlign = "center";
    ctx.fillStyle = theme.text3;
    for (let t = ref - Math.floor((ref - start) / stepUs) * stepUs; t <= end + 1; t += stepUs) {
      const x = xOf(t);
      if (x < padL - 4 || x > w - this.padR + 4) continue;
      const agoSec = Math.max(0, (ref - t) / 1e6);
      const roundedAgo = Math.round(agoSec);
      const lbl =
        agoSec < 0.02
          ? this.endUs === null
            ? "now"
            : "paused"
          : stepSec < 0.5
            ? `−${agoSec.toFixed(2)}s`
            : stepSec < 1
              ? `−${agoSec.toFixed(1)}s`
              : stepSec >= 60 && roundedAgo % 60 === 0
                ? `−${roundedAgo / 60}m`
                : roundedAgo >= 120
                  ? `−${Math.floor(roundedAgo / 60)}m${roundedAgo % 60}s`
                  : `−${roundedAgo}s`;
      ctx.fillText(lbl, x, h - 8);
    }
    ctx.textAlign = "left";
  }

  /** Crosshair with the time under the cursor, plus details of a pass marker being hovered. */
  private drawCursor(ctx: CanvasRenderingContext2D, h: number, plotH: number, x: number, hovered: PassMarker | null): void {
    const padT = this.padT;
    ctx.save();
    ctx.strokeStyle = withAlpha(theme.text, 0.25);
    ctx.beginPath();
    ctx.moveTo(x + 0.5, padT);
    ctx.lineTo(x + 0.5, padT + plotH);
    ctx.stroke();
    ctx.restore();

    const ago = (this.ref - this.timeAt(x)) / 1e6;
    const label = ago < 0.05 ? "now" : `−${ago.toFixed(2)}s`;
    ctx.font = font(600, 10.5, true);
    const lw = ctx.measureText(label).width + 10;
    ctx.fillStyle = theme.chartSurface;
    ctx.fillRect(x - lw / 2, h - 20, lw, 16);
    ctx.fillStyle = theme.text;
    ctx.textAlign = "center";
    ctx.fillText(label, x, h - 8);
    ctx.textAlign = "left";

    if (!hovered) return;
    const lines = [hovered.title, hovered.detail];
    ctx.font = font(500, 11.5);
    const boxW = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 20;
    const boxH = 42;
    const bx = Math.min(x + 10, this.padL + this.plot.w - boxW);
    const by = padT + 8;
    ctx.fillStyle = withAlpha(theme.surface, 0.95);
    ctx.strokeStyle = hovered.counted ? theme.gridStrong : withAlpha(theme.bad, 0.6);
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = hovered.counted ? theme.text : theme.bad;
    ctx.font = font(600, 11.5);
    ctx.fillText(lines[0], bx + 10, by + 17);
    ctx.fillStyle = theme.text2;
    ctx.font = font(500, 11.5);
    ctx.fillText(lines[1], bx + 10, by + 33);
  }

  // ---- controls & legend -----------------------------------------------------

  private renderControls(): void {
    const live = this.endUs === null;
    const btn = this.el.querySelector<HTMLButtonElement>('[data-act="live"]')!;
    const wantLiveClass = `btn btn-sm scope-live-btn ${live ? "btn-armed" : "btn-ghost"}`;
    const wantLiveTitle = live
      ? "Following live signal stream · click to pause (Space)"
      : "Stream paused · click to resume live stream (Space)";
    const wantLiveHtml = `<span class="status-dot ${live ? "is-up" : ""}"></span><span>Live</span>`;
    if (btn.className !== wantLiveClass) btn.className = wantLiveClass;
    if (btn.title !== wantLiveTitle) {
      btn.title = wantLiveTitle;
      btn.setAttribute("aria-label", wantLiveTitle);
    }
    if (btn.getAttribute("aria-pressed") !== String(live)) btn.setAttribute("aria-pressed", String(live));
    if (btn.innerHTML !== wantLiveHtml) btn.innerHTML = wantLiveHtml;

    const gateScope =
      this.focus !== null
        ? gateLabel(this.store, this.focus)
        : this.selectedGates.size >= 2
          ? `${this.selectedGates.size} selected timers`
          : "all timers";
    const prevBtn = this.el.querySelector<HTMLButtonElement>('[data-act="prev"]');
    const nextBtn = this.el.querySelector<HTMLButtonElement>('[data-act="next"]');
    if (prevBtn) prevBtn.title = `Previous pass at ${gateScope} (←)`;
    if (nextBtn) nextBtn.title = `Next pass at ${gateScope} (→)`;

    if (this.lapWindow) {
      const resetViewBtn = this.el.querySelector<HTMLButtonElement>('[data-act="reset-view"]');
      if (resetViewBtn) {
        const isZoomed = !this.autoX || !this.autoY;
        const wantClass = `scope-chart-action-btn ${isZoomed ? "is-unlocked" : ""}`;
        if (resetViewBtn.className !== wantClass) resetViewBtn.className = wantClass;
      }
      const prevLapBtn = this.el.querySelector<HTMLButtonElement>('[data-act="prev-lap"]');
      const nextLapBtn = this.el.querySelector<HTMLButtonElement>('[data-act="next-lap"]');
      if (prevLapBtn) {
        prevLapBtn.disabled = !(this.lapWindow.canStepLap?.(-1) ?? false);
      }
      if (nextLapBtn) {
        nextLapBtn.disabled = !(this.lapWindow.canStepLap?.(1) ?? false);
      }
    }

    const overlayEl = this.el.querySelector<HTMLElement>('[data-slot="chart-actions"]');
    if (overlayEl) {
      const showOverlay =
        this.shownGates.length > 0 &&
        !this.isMultiPilotMode &&
        (this.contextMode === "practice" || !this.store.isHistoricalTrack);
      const overlaySig = `${showOverlay ? 1 : 0}:${this.isMultiPilotMode ? 1 : 0}:${this.selectedGatesKey}:${this.chartLinesLocked ? 1 : 0}:${this.addCrossingArmed ? 1 : 0}:${this.isAiDetectorMode ? 1 : 0}`;
      if (overlaySig !== this.lastOverlayActionsSig) {
        this.lastOverlayActionsSig = overlaySig;
        overlayEl.hidden = !showOverlay;
        if (showOverlay) {
          const addBtn = overlayEl.querySelector<HTMLButtonElement>('[data-act="add-crossing"]');
          const lockBtn = overlayEl.querySelector<HTMLButtonElement>('[data-act="toggle-chart-lock"]');
          const armed = !this.chartLinesLocked && this.addCrossingArmed;
          if (this.focus !== null) {
            const gName = gateLabel(this.store, this.focus);
            if (addBtn) {
              addBtn.hidden = false;
              addBtn.disabled = this.chartLinesLocked;
              addBtn.className = `scope-chart-action-btn${armed ? " is-unlocked" : ""}`;
              addBtn.setAttribute("aria-pressed", String(armed));
              const addTitle = this.chartLinesLocked
                ? `Unlock crossing lines to add ${gName} crossings`
                : armed
                  ? `Click on the ${gName} curve to add crossing (click + or Esc to cancel)`
                  : `Click + then click on the ${gName} curve to add crossing`;
              addBtn.title = addTitle;
              addBtn.setAttribute("aria-label", addTitle);
            }
            if (lockBtn) {
              lockBtn.className = `scope-chart-action-btn ${this.chartLinesLocked ? "is-locked" : "is-unlocked"}`;
              lockBtn.setAttribute("aria-pressed", String(!this.chartLinesLocked));
              const lockTitle = this.chartLinesLocked
                ? `Unlock ${gName} crossing lines`
                : `Lock ${gName} crossing lines`;
              lockBtn.title = lockTitle;
              lockBtn.setAttribute("aria-label", lockTitle);
              lockBtn.innerHTML = this.chartLinesLocked ? icons.lock(14) : icons.unlock(14);
            }
          } else {
            if (addBtn) {
              addBtn.hidden = false;
              addBtn.disabled = this.chartLinesLocked;
              addBtn.className = `scope-chart-action-btn${armed ? " is-unlocked" : ""}`;
              addBtn.setAttribute("aria-pressed", String(armed));
              const addTitle = this.chartLinesLocked
                ? "Unlock crossing lines to add crossings"
                : armed
                  ? "Click on any timer curve to add crossing (click + or Esc to cancel)"
                  : "Click + then click on a timer curve to add crossing";
              addBtn.title = addTitle;
              addBtn.setAttribute("aria-label", addTitle);
            }
            if (lockBtn) {
              lockBtn.className = `scope-chart-action-btn ${this.chartLinesLocked ? "is-locked" : "is-unlocked"}`;
              lockBtn.setAttribute("aria-pressed", String(!this.chartLinesLocked));
              const lockTitle = this.chartLinesLocked
                ? "Unlock crossing lines"
                : "Lock crossing lines";
              lockBtn.title = lockTitle;
              lockBtn.setAttribute("aria-label", lockTitle);
              lockBtn.innerHTML = this.chartLinesLocked ? icons.lock(14) : icons.unlock(14);
            }
          }
        }
      }
    }

    const chartHostEl = this.el.querySelector<HTMLElement>('[data-slot="chart"]');
    if (chartHostEl) {
      chartHostEl.classList.toggle(
        "is-placing-crossing",
        Boolean(this.addCrossingArmed && this.canEditCrossings)
      );
    }

    const winSec = this.windowUs / 1e6;
    const roundedWin = Math.round(winSec);
    const xWinLabel =
      roundedWin >= 120 && roundedWin % 60 === 0
        ? `${roundedWin / 60} min`
        : winSec < 10 && Math.abs(winSec - roundedWin) >= 0.05
          ? `${winSec.toFixed(1)} s`
          : `${roundedWin} s`;
    const xWinShort =
      roundedWin >= 120 && roundedWin % 60 === 0
        ? `${roundedWin / 60}m`
        : winSec < 10 && Math.abs(winSec - roundedWin) >= 0.05
          ? `${winSec.toFixed(1)}s`
          : `${roundedWin}s`;

    const isLapRF = this.isLapRF;
    const isRH = this.isRH;
    const unitSuffix = this.unitSuffix;
    const floorLo = isLapRF ? 250 : isRH ? 0 : -98;
    const floorHi = isLapRF ? 1400 : isRH ? 110 : -64;
    const isFloorY =
      !this.autoY && Math.round(this.yMin) === floorLo && Math.round(this.yMax) === floorHi;
    const isFullY =
      !this.autoY && Math.round(this.yMin) === this.defYMin && Math.round(this.yMax) === this.defYMax;
    const yShort = isFloorY
      ? "Floor"
      : isFullY
        ? "Full"
        : `${Math.round(this.yMax - this.yMin)}${isLapRF || isRH ? "" : "dB"}`;

    const autoWinSec = this.defaultWindowUs / 1e6;
    const autoWinLabel =
      Math.round(autoWinSec) >= 120 && Math.round(autoWinSec) % 60 === 0
        ? `${Math.round(autoWinSec) / 60} min`
        : autoWinSec < 10 && Math.abs(autoWinSec - Math.round(autoWinSec)) >= 0.05
          ? `${autoWinSec.toFixed(1)} s`
          : `${Math.round(autoWinSec)} s`;
    const visiblePresets = this.lapWindow
      ? WINDOWS_SEC.filter((w) => w < autoWinSec - 0.25)
      : WINDOWS_SEC;

    const nextAxisHtml = `
      <div class="debug-axis-pill ${this.autoX ? "is-armed" : "is-unarmed"}" data-axis-pill>
        <button type="button" class="debug-axis-pill-main" data-axis-act="${this.autoX ? "toggle-menu" : "auto-x"}" data-menu="rssi-x" title="${this.autoX ? `Auto X-axis time window (${xWinLabel}) · click to choose a time window preset, or drag X-axis to stretch` : `Click to reset X-axis time window to Auto X (${autoWinLabel})`}">
          ${icons.target(13)}<span>${this.autoX ? "Auto X" : `<span class="debug-hint-desktop">X: ${xWinLabel}</span><span class="debug-hint-mobile">X: ${xWinShort}</span>`}</span>
        </button>
        <button type="button" class="debug-axis-pill-arrow" data-axis-act="toggle-menu" data-menu="rssi-x" aria-expanded="${this.openAxisMenu === "rssi-x"}" title="Choose X-axis time window">
          ${icons.chevronDown(12)}
        </button>
        ${
          this.openAxisMenu === "rssi-x"
            ? `<div class="debug-axis-menu" role="menu" aria-label="X-axis time window">
                <button type="button" class="debug-axis-menu-item ${this.autoX ? "is-active" : ""}" data-axis-act="auto-x" role="menuitem">
                  <span>Auto X</span><span class="note">${this.lapWindow ? `Full lap (${autoWinLabel})` : autoWinLabel}</span>
                </button>
                ${
                  visiblePresets.length > 0
                    ? `<div class="debug-axis-menu-sep"></div>
                       ${visiblePresets.map((w) => {
                         const active = !this.autoX && Math.abs(winSec - w) < 0.05;
                         const label = w >= 120 ? `${w / 60} min` : `${w} s`;
                         return `<button type="button" class="debug-axis-menu-item ${active ? "is-active" : ""}" data-window="${w}" role="menuitem"><span>${label}</span></button>`;
                       }).join("")}`
                    : ""
                }
              </div>`
            : ""
        }
      </div>
      <div class="debug-axis-pill ${this.autoY ? "is-armed" : "is-unarmed"}" data-axis-pill>
        <button type="button" class="debug-axis-pill-main" data-axis-act="${this.autoY ? "toggle-menu" : "auto-y"}" data-menu="rssi-y" title="${this.autoY ? "Auto Y-axis scaling is ON (fits visible timer traces automatically). Click to choose a scale preset, or drag the Y-axis to stretch." : "Click to reset Y-axis range to Auto Y"}">
          ${icons.target(13)}<span>${this.autoY ? "Auto Y" : `<span class="debug-hint-desktop">Y: ${Math.round(this.yMin)}…${Math.round(this.yMax)}${unitSuffix}</span><span class="debug-hint-mobile">Y: ${yShort}</span>`}</span>
        </button>
        <button type="button" class="debug-axis-pill-arrow" data-axis-act="toggle-menu" data-menu="rssi-y" aria-expanded="${this.openAxisMenu === "rssi-y"}" title="Choose Y-axis scale">
          ${icons.chevronDown(12)}
        </button>
        ${
          this.openAxisMenu === "rssi-y"
            ? `<div class="debug-axis-menu" role="menu" aria-label="Y-axis scale">
                <button type="button" class="debug-axis-menu-item ${this.autoY ? "is-active" : ""}" data-axis-act="auto-y" role="menuitem">
                  <span>Auto Y</span><span class="note">Fit traces</span>
                </button>
                <div class="debug-axis-menu-sep"></div>
                <button type="button" class="debug-axis-menu-item ${isFloorY ? "is-active" : ""}" data-axis-act="floor-y" role="menuitem">
                  <span>Noise floor</span><span class="note">${isLapRF ? "250…1400" : isRH ? "0…110" : "−98…−64 dBm"}</span>
                </button>
                <button type="button" class="debug-axis-menu-item ${isFullY ? "is-active" : ""}" data-axis-act="full-y" role="menuitem">
                  <span>Full scale</span><span class="note">${this.defYMin}…${this.defYMax}${unitSuffix}</span>
                </button>
              </div>`
            : ""
        }
      </div>`;
    if (nextAxisHtml !== this.lastAxisControlsHtml) {
      this.lastAxisControlsHtml = nextAxisHtml;
      this.slot("axis-controls").innerHTML = nextAxisHtml;
    }

    const nextHint = live
      ? "Live · drag chart to pan · Shift+drag box to zoom · drag axes to stretch"
      : this.canEditCrossings
        ? this.addCrossingArmed
          ? this.focus !== null
            ? `Click on the ${gateLabel(this.store, this.focus)} curve to place a crossing · Esc or + to cancel`
            : "Click on any timer curve to place a crossing · Esc or + to cancel"
          : this.focus === null
            ? "Paused · drag crossing lines or click × to remove · click + then a curve to add"
            : "Paused · drag crossing lines or thresholds to adjust · click + then curve to add"
        : this.canEditLines && this.isMultiPilotMode
          ? "Paused · drag Enter / Exit threshold lines to apply to all pilots · drag chart to pan"
          : "Paused · drag chart to pan · Shift+drag box to zoom · drag axes to stretch";
    const hintEl = this.slot("hint");
    if (hintEl.textContent !== nextHint) hintEl.textContent = nextHint;
  }

  /** The calibration row: what the tags mean, one-click Calibrate, Reset, and Fine-tune. */
  private renderCalib(): void {
    const calibEl = this.slot("calib");
    if (this.lapWindow !== null) {
      calibEl.hidden = true;
      return;
    }
    calibEl.hidden = false;
    const isAiMode = this.isAiDetectorMode;
    const isMulti = this.isMultiPilotMode;
    const multiCount = (this.multiPilotSlots ?? []).length;
    const pilot = this.store.pilot(this.activePilotSlot);
    if (!pilot && !isMulti) return;
    if (this.store.isHistoricalTrack) {
      const histHtml = `<span class="scope-calib-text">Historical track snapshot (read-only) - thresholds reflect recorded session gates.</span>`;
      if (histHtml !== this.lastCalibHtml) {
        this.lastCalibHtml = histHtml;
        this.slot("calib").innerHTML = histHtml;
      }
      return;
    }
    const minutes = Math.round(HISTORY_SECONDS / 60);
    const isLapRF = this.isLapRF;
    const isRH = this.isRH;
    const canAutoCalib = !isLapRF && !isRH;

    const canTune = !this.store.isHistoricalTrack;
    const isAllPilots = this.isAllPilotsMode;
    const isSubsetPilots = this.isSubsetMultiPilotMode;
    let textHtml: string;
    let actions: string;
    if (this.focus === null) {
      const isAllTuneOpen = this.tuneDrawerOpen && this.tuningGateId === "all";
      if (this.selectedGates.size >= 2 || !this.isAllTimersMode) {
        if (this.calibMessage) {
          const shortMsg = this.calibMessageShort || this.calibMessage;
          textHtml = `<span class="scope-calib-text-full">${esc(this.calibMessage)}</span><span class="scope-calib-text-short">${esc(shortMsg)}</span>`;
        } else if (this.selectedGates.size >= 2) {
          const names = this.shownGates.map((g) => this.labelOfGate(g.gateId)).join(", ");
          const fullText = isAllPilots
            ? `Comparing ${this.selectedGates.size} timers (${names}) across all ${multiCount} pilots · select All timers or a single timer to adjust thresholds.`
            : isSubsetPilots
              ? `Comparing ${this.selectedGates.size} timers (${names}) across ${multiCount} selected pilots · select All timers or a single timer to adjust thresholds.`
              : `Comparing ${this.selectedGates.size} timers (${names}) · select All timers or a single timer to adjust thresholds.`;
          const shortText = `Comparing ${names} · select All or 1 timer to edit.`;
          textHtml = `<span class="scope-calib-text-full">${esc(fullText)}</span><span class="scope-calib-text-short">${esc(shortText)}</span>`;
        } else {
          const fullText = "Add a timer on Track to inspect or drag Enter & Exit thresholds.";
          textHtml = `<span class="scope-calib-text-full">${esc(fullText)}</span><span class="scope-calib-text-short">${esc(fullText)}</span>`;
        }
        actions =
          canTune && this.lapWindow === null
            ? `<div class="scope-calib-actions"><button class="btn btn-sm btn-ghost scope-calib-tune-btn ${isAllTuneOpen ? "is-active" : ""}" type="button" data-tune-gate="all" aria-expanded="${isAllTuneOpen}" title="Fine-tune detection rules for all timers">${icons.sliders(17)}<span>Fine-tune</span></button></div>`
            : "";
      } else {
        const allBase = allTimersThresholdBaseline(this.store);
        const allSum = this.allTimersThresholdSummary();
        const t = this.thresholdOf(0);
        const ex = this.exitThresholdOf(0);
        const isCal = isLapRF ? t.calibrated : t.calibrated || ex.calibrated;
        const hasSelectedPilotOverride =
          !isAllPilots &&
          (allSum.customPilotCount > 0 ||
            this.targetThresholdSlots.some((si) => {
              const pObj = this.store.pilot(si);
              const pos = pObj ? this.store.pilots.indexOf(pObj) : -1;
              if (pos < 0) return false;
              return this.store.nodes.some((node) =>
                isLapRF
                  ? (node.laprfThresholds?.[pos] ?? 0) > 0
                  : isRH
                    ? (node.rhEnterThresholds?.[pos] ?? 0) > 0 || (node.rhExitThresholds?.[pos] ?? 0) > 0
                    : (node.enterThresholds?.[pos] ?? 0) !== 0 || (node.exitThresholds?.[pos] ?? 0) !== 0
              );
            }));
        const canResetAllTimers = isAllPilots
          ? isCal || allSum.overrideGateCount > 0 || allSum.customPilotCount > 0
          : hasSelectedPilotOverride || (!allBase.calibrated && isCal);
        const isCalibratingAll = this.store.nodes.some((n) => this.calibratingGates.has(n.gateId));
        const anyGateReady = this.store.nodes.some((n) =>
          isMulti
            ? (this.multiPilotSlots ?? []).some((si) => {
                const p = this.store.pilot(si);
                const idx = p ? this.store.pilots.indexOf(p) : -1;
                return idx >= 0 && this.canGateCalibrateNow(n.gateId, idx);
              })
            : pilot
              ? this.canGateCalibrateNow(n.gateId, this.store.pilots.indexOf(pilot))
              : false
        );
        const canCalibAll = canAutoCalib && (canResetAllTimers || isCalibratingAll || anyGateReady);
        if (this.calibMessage) {
          const shortMsg = this.calibMessageShort || this.calibMessage;
          textHtml = `<span class="scope-calib-text-full">${esc(this.calibMessage)}</span><span class="scope-calib-text-short">${esc(shortMsg)}</span>`;
        } else {
          const ovrParts: string[] = [];
          if (allSum.overrideGateCount > 0) {
            ovrParts.push(`${allSum.overrideGateCount} timer${allSum.overrideGateCount === 1 ? "" : "s"} custom`);
          }
          if (isAllPilots && allSum.customPilotCount > 0) {
            ovrParts.push(`${allSum.customPilotCount} pilot${allSum.customPilotCount === 1 ? "" : "s"} custom`);
          }
          const statusTag =
            ovrParts.length > 0
              ? isCal
                ? `(custom · ${ovrParts.join(", ")})`
                : `(${ovrParts.join(", ")})`
              : allSum.mixed
                ? "(mixed)"
                : !isAllPilots && allSum.customPilotCount > 0
                  ? "(custom)"
                  : !isAllPilots && !hasSelectedPilotOverride && allBase.calibrated
                    ? "(All pilots)"
                    : isCal
                      ? "(calibrated)"
                      : "(default)";
          const whoLabel = isAllPilots
            ? `All timers (All ${multiCount} pilots)`
            : isSubsetPilots
              ? `All timers (${multiCount} selected pilots)`
              : `All timers (${pilot?.callsign ?? "pilot"})`;
          const baseText = isLapRF
            ? `${whoLabel}: Threshold ${t.dbm.toFixed(0)} ${statusTag}`
            : `${whoLabel}: Enter ${t.dbm.toFixed(0)} / Exit ${ex.dbm.toFixed(0)}${this.unitSuffix} ${statusTag}`;
          const dragHint = isAllPilots
            ? isLapRF
              ? " · drag pill on chart to apply to all timers & pilots"
              : " · drag Enter / Exit pills on chart to apply to all timers & pilots"
            : isSubsetPilots
              ? isLapRF
                ? " · drag pill on chart to apply across all timers for selected pilots"
                : " · drag Enter / Exit pills on chart to apply across all timers for selected pilots"
              : isLapRF
                ? " · drag pill on chart to apply across all timers"
                : " · drag Enter / Exit pills on chart to apply across all timers";
          textHtml = `${esc(baseText)}<span class="scope-calib-drag-hint">${esc(dragHint)}</span>`;
        }
        const clearAllTitle = isAllPilots
          ? "Clear calibrated thresholds across all timers for all pilots"
          : isSubsetPilots
            ? `Clear custom thresholds across all timers for ${multiCount} selected pilots`
            : `Clear custom thresholds across all timers for ${esc(pilot?.callsign ?? "pilot")}`;
        const autoAllTitle = isAllPilots
          ? `Calibrate all timers for all pilots from the last ${minutes} minutes of signal`
          : isSubsetPilots
            ? `Calibrate all timers for ${multiCount} selected pilots from the last ${minutes} minutes of signal`
            : `Calibrate all timers from the last ${minutes} minutes of signal`;
        const calibAllBtn = isCalibratingAll
          ? `<button class="btn btn-sm btn-ghost is-calibrating" type="button" data-calib="busy" disabled aria-disabled="true" title="Calibrating all timers…">${icons.spinner(16)}<span>Calibrating…</span></button>`
          : canResetAllTimers
            ? `<button class="btn btn-sm btn-ghost" type="button" data-calib="reset" title="${clearAllTitle}">${icons.targetOff(16)}<span>Clear calibration</span></button>`
            : canCalibAll
              ? `<button class="btn btn-sm btn-ghost" type="button" data-calib="auto" title="${autoAllTitle}">${icons.target(17)}<span>Calibrate</span></button>`
              : "";
        const allButtons = [
          calibAllBtn,
          canTune && this.lapWindow === null
            ? `<button class="btn btn-sm btn-ghost scope-calib-tune-btn ${isAllTuneOpen ? "is-active" : ""}" type="button" data-tune-gate="all" aria-expanded="${isAllTuneOpen}" title="Fine-tune detection rules for all timers">${icons.sliders(17)}<span>Fine-tune</span></button>`
            : "",
        ]
          .filter(Boolean)
          .join("");
        actions = allButtons ? `<div class="scope-calib-actions">${allButtons}</div>` : "";
      }
    } else {
      const name = gateLabel(this.store, this.focus);
      const allBase = allTimersThresholdBaseline(this.store);
      const isTimerOverride = this.isGateThresholdOverridden(this.focus);
      const multiSum = isMulti ? this.multiPilotThresholdSummary(this.focus) : null;
      const glThr = !isAllPilots ? globalGateThresholdAt(this.store, this.focus) : null;
      const isPilotCustom = isSubsetPilots
        ? Boolean(multiSum && multiSum.customCount > 0)
        : !isMulti && pilot
          ? pilotHasCustomThresholds(this.store, pilot.slotIndex, this.focus)
          : false;
      const hasPilotOverride =
        !isMulti &&
        pilot !== undefined &&
        (() => {
          const pos = this.store.pilots.indexOf(pilot);
          const node = this.store.node(this.focus!);
          if (!node || pos < 0) return false;
          if (isLapRF) return (node.laprfThresholds?.[pos] ?? 0) > 0;
          if (isRH) return (node.rhEnterThresholds?.[pos] ?? 0) > 0 || (node.rhExitThresholds?.[pos] ?? 0) > 0;
          return (node.enterThresholds?.[pos] ?? 0) !== 0 || (node.exitThresholds?.[pos] ?? 0) !== 0;
        })();
      const t = multiSum
        ? { dbm: multiSum.enter, calibrated: multiSum.calibrated }
        : enterThresholdAt(this.store, this.focus, pilot!.slotIndex);
      const ex = multiSum
        ? { dbm: multiSum.exit, calibrated: multiSum.calibrated }
        : exitThresholdAt(this.store, this.focus, pilot!.slotIndex);
      const isCal = isLapRF ? t.calibrated : t.calibrated || ex.calibrated;
      const canResetThisGate = isAllPilots
        ? allBase.calibrated
          ? isTimerOverride || Boolean(multiSum && multiSum.customCount > 0)
          : isCal || Boolean(multiSum && multiSum.customCount > 0)
        : isTimerOverride || isPilotCustom || hasPilotOverride || (!glThr?.calibrated && isCal);
      const isCalibrating = this.calibratingGates.has(this.focus);
      const anyPilotReady = isMulti
        ? (this.multiPilotSlots ?? []).some((si) => {
            const p = this.store.pilot(si);
            const idx = p ? this.store.pilots.indexOf(p) : -1;
            return idx >= 0 && this.canGateCalibrateNow(this.focus!, idx);
          })
        : pilot
          ? this.canGateCalibrateNow(this.focus, this.store.pilots.indexOf(pilot))
          : false;
      const canCalibThisGate = canAutoCalib && (canResetThisGate || isCalibrating || anyPilotReady);
      const isTuneOpen = this.tuneDrawerOpen && this.tuningGateId === this.focus;
      if (this.calibMessage) {
        const shortMsg = this.calibMessageShort || this.calibMessage;
        textHtml = `<span class="scope-calib-text-full">${esc(this.calibMessage)}</span><span class="scope-calib-text-short">${esc(shortMsg)}</span>`;
      } else {
        const statusTag = isAllPilots
          ? multiSum && multiSum.customCount > 0
            ? isCal
              ? `(calibrated · ${multiSum.customCount} custom)`
              : `(${multiSum.customCount} custom)`
            : isTimerOverride
              ? "(custom)"
              : allBase.calibrated
                ? "(All timers)"
                : isCal
                  ? "(calibrated)"
                  : "(default)"
          : isSubsetPilots
            ? multiSum && multiSum.mixed
              ? "(mixed)"
              : isTimerOverride || isPilotCustom
                ? "(custom)"
                : glThr?.calibrated
                  ? "(All pilots)"
                  : isCal
                    ? "(calibrated)"
                    : "(default)"
            : isTimerOverride || isPilotCustom
              ? "(custom)"
              : hasPilotOverride
                ? "(calibrated)"
                : glThr?.calibrated
                  ? "(All pilots)"
                  : isCal
                    ? "(calibrated)"
                    : "(default)";
        const whoLabel = isAllPilots
          ? `${name} (All ${multiCount} pilots)`
          : isSubsetPilots
            ? `${name} (${multiCount} selected pilots)`
            : name;
        const baseText = isLapRF
          ? `${whoLabel}: Threshold ${t.dbm.toFixed(0)} ${statusTag}`
          : `${whoLabel}: Enter ${t.dbm.toFixed(0)} / Exit ${ex.dbm.toFixed(0)}${this.unitSuffix} ${statusTag}`;
        const dragHint = isAllPilots
          ? isTimerOverride
            ? " · custom override for this timer"
            : isLapRF
              ? " · drag pill on chart to customize this timer for all pilots"
              : " · drag Enter / Exit pills on chart to customize this timer for all pilots"
          : isSubsetPilots
            ? isLapRF
              ? " · drag pill on chart to apply to selected pilots"
              : " · drag Enter / Exit pills on chart to apply to selected pilots"
            : isPilotCustom || isTimerOverride
              ? " · custom override for this pilot"
              : isLapRF
                ? " · drag pill on chart to customize this pilot"
                : " · drag Enter / Exit pills on chart to customize this pilot";
        textHtml = `${esc(baseText)}<span class="scope-calib-drag-hint">${esc(dragHint)}</span>`;
      }
      const resetToAllTimers = isAllPilots && isTimerOverride && allBase.calibrated;
      const resetBtnLabel = resetToAllTimers
        ? "Reset to All timers"
        : !isAllPilots && (isPilotCustom || (hasPilotOverride && glThr?.calibrated))
          ? glThr?.calibrated
            ? "Reset to All"
            : "Reset threshold"
          : "Clear calibration";
      const resetBtnIcon =
        resetToAllTimers || (!isAllPilots && isPilotCustom) ? icons.reset(15) : icons.targetOff(16);
      const clearTitle = resetToAllTimers
        ? `Reset ${esc(name)} back to All timers thresholds (${allBase.enter}/${allBase.exit}${this.unitSuffix}) for all pilots`
        : isAllPilots
          ? `Clear calibrated thresholds at ${esc(name)} for all pilots`
          : isSubsetPilots
            ? glThr?.calibrated
              ? `Reset ${multiCount} selected pilots back to All pilots thresholds (${glThr.enter}/${glThr.exit}${this.unitSuffix}) at ${esc(name)}`
              : `Clear custom thresholds at ${esc(name)} for ${multiCount} selected pilots`
            : isPilotCustom && glThr?.calibrated
              ? `Reset ${esc(pilot?.callsign ?? "pilot")} back to All pilots thresholds (${glThr.enter}/${glThr.exit}${this.unitSuffix}) at ${esc(name)}`
              : `Clear custom thresholds at ${esc(name)} and restore ${esc(pilot?.callsign ?? "pilot")}'s default thresholds`;
      const autoTitle = isAllPilots
        ? `Calibrate ${esc(name)}'s thresholds for all pilots from the last ${minutes} minutes of signal`
        : isSubsetPilots
          ? `Calibrate ${esc(name)}'s thresholds for ${multiCount} selected pilots from the last ${minutes} minutes of signal`
          : `Calibrate ${esc(name)}'s thresholds from the last ${minutes} minutes of signal`;
      const calibButton = isCalibrating
        ? `<button class="btn btn-sm btn-ghost is-calibrating" type="button" data-calib="busy" disabled aria-disabled="true" title="Calibrating ${esc(name)}…">${icons.spinner(16)}<span>Calibrating…</span></button>`
        : canResetThisGate
          ? `<button class="btn btn-sm btn-ghost" type="button" data-calib="reset" title="${clearTitle}">${resetBtnIcon}<span>${resetBtnLabel}</span></button>`
          : canCalibThisGate
            ? `<button class="btn btn-sm btn-ghost" type="button" data-calib="auto" title="${autoTitle}">${icons.target(17)}<span>Calibrate</span></button>`
            : "";
      const actionButtons = [
        calibButton,
        canTune && this.lapWindow === null ? `<button class="btn btn-sm btn-ghost scope-calib-tune-btn ${isTuneOpen ? "is-active" : ""}" type="button" data-tune-gate="${this.focus}" aria-expanded="${isTuneOpen}" title="Fine-tune detection rules for ${esc(name)}">${icons.sliders(17)}<span>Fine-tune</span></button>` : "",
      ].filter(Boolean).join("");
      actions = actionButtons ? `<div class="scope-calib-actions">${actionButtons}</div>` : "";
    }
    const nextCalibHtml = `
      <span class="scope-calib-text">${textHtml}</span>
      ${actions}`;
    if (nextCalibHtml !== this.lastCalibHtml) {
      this.lastCalibHtml = nextCalibHtml;
      this.slot("calib").innerHTML = nextCalibHtml;
    }
  }

  /** Each timer's reading at the cursor (or at the right edge of the view), plus the "All timers" option. */
  private renderLegend(): void {
    const unitSuffix = this.unitSuffix;
    const at = this.hoverX !== null && this.hoverX >= this.plot.x && this.hoverX <= this.plot.x + this.plot.w ? this.timeAt(this.hoverX) : this.viewEnd();
    let slots: number[] = [];
    if (this.isMultiPilotMode) {
      slots = (this.multiPilotSlots ?? [])
        .map((si) => {
          const p = this.store.pilot(si);
          return p ? this.store.pilots.indexOf(p) : -1;
        })
        .filter((idx) => idx >= 0);
    } else {
      const pilot = this.store.pilot(this.activePilotSlot);
      if (!pilot) return;
      const idx = this.store.pilots.indexOf(pilot);
      if (idx >= 0) slots = [idx];
    }
    if (slots.length === 0) return;

    const legendEl = this.slot("legend");
    const activeSlot = this.activePilotSlot;
    const canTune = !this.store.isHistoricalTrack && this.lapWindow === null;
    const isLapRF = this.isLapRF;
    const isRH = this.isRH;
    const isAiMode = this.isAiDetectorMode;
    const canAutoCalib = !isLapRF && !isRH;
    const isGateReadyToCalib = (gateId: number): boolean =>
      slots.some((idx) => idx >= 0 && this.canGateCalibrateNow(gateId, idx));
    let readyMask = 0;
    if (canTune && canAutoCalib) {
      const nodes = this.store.nodes;
      for (let i = 0; i < nodes.length; i++) {
        if (isGateReadyToCalib(nodes[i].gateId)) {
          readyMask |= 1 << (i & 30);
        }
      }
    }
    const selKey = this.selectedGatesKey;
    const calibBusyKey = this.calibratingGates.size > 0 ? Array.from(this.calibratingGates).sort((a, b) => a - b).join(",") : "";
    const multiKey = this.isMultiPilotMode
      ? `${this.multiPilotIsAll ? "all" : "sub"}:${(this.multiPilotSlots ?? []).join(",")}`
      : "single";
    const fastKey = `${this.store.stateRev ?? 0}|${selKey}|${this.tuningGateId ?? "closed"}|${this.tuneDrawerOpen ? 1 : 0}|${activeSlot}|${multiKey}|${unitSuffix}|${this.pending.size}|${calibBusyKey}|${readyMask}|${isAiMode ? 1 : 0}`;
    if (fastKey !== this.lastFastLegendKey || legendEl.childElementCount === 0) {
      this.lastFastLegendKey = fastKey;
      const hasSens = this.hasRfSensitivityControl;
      const globalOvrCount = canTune ? countGlobalOverrides(this.store.rules, hasSens) : 0;
      const allBase = allTimersThresholdBaseline(this.store);
      const isGateCalibrated = (gateId: number): boolean => {
        if (!canTune) return false;
        if (this.isMultiPilotMode) {
          const sum = this.multiPilotThresholdSummary(gateId);
          if (this.isAllPilotsMode && allBase.calibrated) {
            return this.isGateThresholdOverridden(gateId) || sum.customCount > 0;
          }
          return sum.calibrated || sum.customCount > 0;
        }
        if (this.isGateThresholdOverridden(gateId)) {
          return true;
        }
        if (pilotHasCustomThresholds(this.store, activeSlot, gateId)) {
          const allSum = this.allTimersThresholdSummary();
          return !allSum.calibrated;
        }
        if (globalGateThresholdAt(this.store, gateId).calibrated) {
          return false;
        }
        const t = enterThresholdAt(this.store, gateId, activeSlot);
        if (isLapRF) return t.calibrated;
        return t.calibrated || exitThresholdAt(this.store, gateId, activeSlot).calibrated;
      };
      const allSumForLegend = canTune ? this.allTimersThresholdSummary() : null;
      const isAllTimersCalibrated = Boolean(
        allSumForLegend &&
          (allSumForLegend.calibrated ||
            allSumForLegend.overrideGateCount > 0 ||
            allSumForLegend.customPilotCount > 0)
      );
      const anyCalibrated =
        canTune && (isAllTimersCalibrated || this.store.nodes.some((p) => isGateCalibrated(p.gateId)));
      const structSig = [
        selKey,
        this.tuningGateId ?? "closed",
        this.tuneDrawerOpen ? "open" : "closed",
        multiKey,
        canTune ? "tunable" : "readonly",
        canAutoCalib ? "autocalib" : "manualcalib",
        isAiMode ? "ai" : "dsp",
        anyCalibrated ? "anycal" : "nocal",
        isAllTimersCalibrated ? "allcal" : "noallcal",
        unitSuffix,
        `global:${globalOvrCount}`,
        `busy:${calibBusyKey}`,
        `ready:${readyMask}`,
        this.store.nodes
          .map((p) => {
            const gOvr = countGateOverrides(p.ruleOverrides, this.store.rules, hasSens);
            const thrOvr = canTune && this.isGateThresholdOverridden(p.gateId) ? 1 : 0;
            const cal = isGateCalibrated(p.gateId) ? 1 : 0;
            const busy = this.calibratingGates.has(p.gateId) ? 1 : 0;
            const rdy = canAutoCalib && isGateReadyToCalib(p.gateId) ? 1 : 0;
            return `${p.gateId}:${this.labelOfGate(p.gateId)}:${this.colorOf(p.gateId)}:${gOvr}:${thrOvr}:${cal}:${busy}:${rdy}`;
          })
          .join(","),
      ].join("|");

      if (structSig !== this.lastLegendStructSig || legendEl.childElementCount === 0) {
        this.lastLegendStructSig = structSig;
        const isAllSelected = this.selectedGates.size === 0;
        const isAllTuneOpen = this.tuneDrawerOpen && this.tuningGateId === "all";
        const isAllCalibrating = this.store.nodes.some((n) => this.calibratingGates.has(n.gateId));
        const canCalibAllChip = canAutoCalib && readyMask !== 0;
        const allCalibColHtml = canTune
          ? isAllCalibrating
            ? `<span role="button" aria-disabled="true" class="channel-mobile-action-btn is-calib is-calibrating" data-calib-gate="all" data-calib-busy="1" title="Calibrating all timers…" aria-label="Calibrating all timers…">${icons.spinner(18)}</span>`
            : isAllTimersCalibrated
              ? `<span role="button" tabindex="0" class="channel-mobile-action-btn is-calib is-calibrated" data-calib-gate="all" data-calib-mode="reset" title="Clear calibrated thresholds for all timers" aria-label="Clear calibrated thresholds for all timers">${icons.targetOff(18)}</span>`
              : canCalibAllChip
                ? `<span role="button" tabindex="0" class="channel-mobile-action-btn is-calib" data-calib-gate="all" data-calib-mode="auto" title="Calibrate all timers" aria-label="Calibrate all timers">${icons.target(18)}</span>`
                : `<span class="channel-mobile-action-spacer" aria-hidden="true"></span>`
          : "";
        const allTuneColHtml = canTune
          ? `<span role="button" tabindex="0" class="channel-mobile-action-btn is-tune ${isAllTuneOpen ? "is-active" : ""}" data-tune-gate="all" title="Fine-tune all timers" aria-label="Fine-tune all timers">${icons.sliders(18)}</span>`
          : "";
        const allChip = `
          <button type="button" class="channel channel-all ${isAllSelected ? "is-focus" : "is-dim"}"
                  data-focus="all" title="Show all timers (${this.store.nodes.length})">
            <span class="dot channel-all-dot"></span>
            <span class="channel-name">All timers</span>
            <span class="channel-right-cols">
              <span class="channel-dbm mono">${this.store.nodes.length} timers</span>
              ${allCalibColHtml}
              ${allTuneColHtml}
            </span>
          </button>`;
        const gateChips = this.store.nodes
          .map((p) => {
            let dbm = this.defYMin;
            let hasReading = false;
            for (const s of slots) {
              const v = this.rssiAt(p.gateId, s, at);
              if (v !== undefined && (!hasReading || v > dbm)) {
                dbm = v;
                hasReading = true;
              }
            }
            const isExplicitlySelected = this.selectedGates.has(p.gateId);
            const isChecked = isAllSelected || isExplicitlySelected;
            const hot = dbm >= this.thresholdOf(p.gateId).dbm;
            const dim = !isAllSelected && !isExplicitlySelected;
            const label = this.labelOfGate(p.gateId);
            const gOvrCount = canTune ? countGateOverrides(p.ruleOverrides, this.store.rules, hasSens) : 0;
            const thrOvr = canTune && this.isGateThresholdOverridden(p.gateId);
            const hasOvr = gOvrCount > 0 || thrOvr;
            const ovrTitle =
              thrOvr && gOvrCount > 0
                ? "Customized rules & thresholds"
                : thrOvr
                  ? "Threshold overridden for this timer"
                  : "Customized";
            const isCal = isGateCalibrated(p.gateId);
            const isCalibrating = this.calibratingGates.has(p.gateId);
            const canCalibGate = canAutoCalib && isGateReadyToCalib(p.gateId);
            const isGateTuneOpen = this.tuneDrawerOpen && this.tuningGateId === p.gateId;
            const resetIconHtml =
              this.isAllPilotsMode && thrOvr && allBase.calibrated ? icons.reset(17) : icons.targetOff(18);
            const resetGateTitle =
              this.isAllPilotsMode && thrOvr && allBase.calibrated
                ? `Reset ${esc(label)} back to All timers thresholds`
                : `Clear calibrated thresholds for ${esc(label)}`;
            const calibColHtml = canTune
              ? isCalibrating
                ? `<span role="button" aria-disabled="true" class="channel-mobile-action-btn is-calib is-calibrating" data-calib-gate="${p.gateId}" data-calib-busy="1" title="Calibrating ${esc(label)}…" aria-label="Calibrating ${esc(label)}…">${icons.spinner(18)}</span>`
                : isCal
                  ? `<span role="button" tabindex="0" class="channel-mobile-action-btn is-calib is-calibrated" data-calib-gate="${p.gateId}" data-calib-mode="reset" title="${resetGateTitle}" aria-label="${resetGateTitle}">${resetIconHtml}</span>`
                  : canCalibGate
                    ? `<span role="button" tabindex="0" class="channel-mobile-action-btn is-calib" data-calib-gate="${p.gateId}" data-calib-mode="auto" title="Calibrate ${esc(label)}" aria-label="Calibrate ${esc(label)}">${icons.target(18)}</span>`
                    : `<span class="channel-mobile-action-spacer" aria-hidden="true"></span>`
              : "";
            const tuneColHtml = canTune
              ? `<span role="button" tabindex="0" class="channel-mobile-action-btn is-tune ${isGateTuneOpen ? "is-active" : ""}" data-tune-gate="${p.gateId}" title="Fine-tune ${esc(label)}" aria-label="Fine-tune ${esc(label)}">${icons.sliders(18)}</span>`
              : "";
            const initText = `${this.isMultiPilotMode ? "peak " : ""}${dbm.toFixed(0)}${unitSuffix}`;
            return `
              <button type="button" class="channel ${hot ? "is-hot" : ""} ${dim ? "is-dim" : ""} ${!isAllSelected && isExplicitlySelected ? "is-focus" : ""}"
                      data-gate-chip="${p.gateId}"
                      data-focus="${p.gateId}" title="Show only ${esc(label)}">
                <span class="practice-sector-checkbox channel-gate-check ${isChecked ? "is-checked" : ""}"
                      data-gate-check="${p.gateId}"
                      role="checkbox"
                      aria-checked="${isChecked}"
                      tabindex="0"
                      title="${isChecked ? `Hide ${esc(label)} trace` : `Compare ${esc(label)} trace`}"
                      aria-label="Toggle ${esc(label)} trace"></span>
                <span class="dot" style="--c:${this.colorOf(p.gateId)}"></span>
                <span class="channel-name">${esc(label)}</span>
                ${hasOvr ? `<span class="channel-custom-icon" title="${ovrTitle}" aria-label="${ovrTitle}">${icons.pencil(12)}</span>` : ""}
                <span class="channel-right-cols">
                  <span class="channel-dbm mono" data-gate-dbm="${p.gateId}">${initText}</span>
                  ${calibColHtml}
                  ${tuneColHtml}
                </span>
              </button>`;
          })
          .join("");
        legendEl.innerHTML = allChip + gateChips;
        this.legendRowDomByGate.clear();
        for (const p of this.store.nodes) {
          const chipEl = legendEl.querySelector<HTMLElement>(`[data-gate-chip="${p.gateId}"]`);
          const dbmEl = legendEl.querySelector<HTMLElement>(`[data-gate-dbm="${p.gateId}"]`);
          if (chipEl && dbmEl) {
            this.legendRowDomByGate.set(p.gateId, {
              chipEl,
              dbmEl,
              lastHot: chipEl.classList.contains("is-hot"),
              lastText: dbmEl.textContent ?? "",
            });
          }
        }
        return;
      }
    }

    // Fast in-place update of live RSSI numbers using cached DOM element references
    const prefix = this.isMultiPilotMode ? "peak " : "";
    for (const p of this.store.nodes) {
      const rowRef = this.legendRowDomByGate.get(p.gateId);
      if (!rowRef) continue;
      let dbm = this.defYMin;
      let hasReading = false;
      for (const s of slots) {
        const v = this.rssiAt(p.gateId, s, at);
        if (v !== undefined && (!hasReading || v > dbm)) {
          dbm = v;
          hasReading = true;
        }
      }
      const hot = dbm >= this.thresholdOf(p.gateId).dbm;
      if (hot !== rowRef.lastHot) {
        rowRef.lastHot = hot;
        rowRef.chipEl.classList.toggle("is-hot", hot);
      }
      const nextText = `${prefix}${Math.round(dbm)}${unitSuffix}`;
      if (nextText !== rowRef.lastText) {
        rowRef.lastText = nextText;
        rowRef.dbmEl.textContent = nextText;
      }
    }
  }

  private formatTuneVal(val: number, decimals: number): string {
    if (decimals <= 0) return String(Math.round(val));
    const fixed = val.toFixed(decimals);
    return fixed.replace(/\.0+$/, "").replace(/(\.\d*?[1-9])0+$/, "$1");
  }

  private get activeTuneGateId(): number | null {
    if (this.tuningGateId === "all") return null;
    if (typeof this.tuningGateId === "number") return this.tuningGateId;
    return this.focus;
  }

  private currentScopeOverrides(gateId: number): GateRuleOverrides {
    const node = this.store.node(gateId);
    if (!node) return {};
    return { ...(node.ruleOverrides ?? {}) };
  }

  private effectiveRulesForScope(gateId: number | null): TimingRules {
    if (gateId === null) {
      return this.store.rules;
    }
    return gateRulesAt(this.store, gateId);
  }

  private async applyTuneRuleValue(key: GateRuleKey, rawVal: number): Promise<void> {
    if (this.store.isHistoricalTrack) return;
    const spec = TUNE_RULES.find((s) => s.key === key);
    if (!spec) return;
    const clamped = Math.max(spec.min, Math.min(spec.max, Number(rawVal.toFixed(spec.decimals + 1))));
    const targetGateId = this.activeTuneGateId;
    if (targetGateId === null) {
      await this.api.updateRules({ ...this.store.rules, [key]: clamped }).catch(() => undefined);
      return;
    }
    const nextOverrides: GateRuleOverrides = {
      ...this.currentScopeOverrides(targetGateId),
      [key]: clamped,
    };
    await this.api.setGateRules(targetGateId, nextOverrides).catch(() => undefined);
  }

  private async stepTuneRule(key: GateRuleKey, dir: number): Promise<void> {
    if (this.store.isHistoricalTrack) return;
    const spec = TUNE_RULES.find((s) => s.key === key);
    if (!spec) return;
    const targetGateId = this.activeTuneGateId;
    const eff = this.effectiveRulesForScope(targetGateId);
    const next = eff[key] + dir * spec.step;
    await this.applyTuneRuleValue(key, next);
  }

  private async resetSingleTuneRule(key: GateRuleKey): Promise<void> {
    if (this.store.isHistoricalTrack) return;
    const targetGateId = this.activeTuneGateId;
    if (targetGateId === null) {
      await this.api.updateRules({ ...this.store.rules, [key]: DEFAULT_TUNE_RULES[key] }).catch(() => undefined);
      return;
    }
    const nextOverrides: GateRuleOverrides = {
      ...this.currentScopeOverrides(targetGateId),
    };
    delete nextOverrides[key];
    await this.api.setGateRules(targetGateId, nextOverrides).catch(() => undefined);
  }

  private async setTuneBeepMode(nextMode: CrossingBeepMode): Promise<void> {
    if (this.store.isHistoricalTrack) return;
    if (
      nextMode !== "off" &&
      nextMode !== "enter" &&
      nextMode !== "peak" &&
      nextMode !== "exit"
    ) {
      return;
    }
    const isAiMode = this.isAiDetectorMode;
    const targetGateId = this.activeTuneGateId;
    if (targetGateId === null) {
      const curMode = resolveCrossingBeepMode(this.store.rules.beepMode, this.store.rules.beepOnCross);
      this.optimisticallySelectTuneBeepMode(nextMode);
      const previewGateId = this.store.nodes[0]?.gateId ?? 1;
      playPreviewCrossingBeep(this.store, previewGateId, nextMode);
      const unchanged = isAiMode
        ? (nextMode !== "off") === (curMode !== "off")
        : nextMode === curMode;
      if (unchanged) return;
      await this.api
        .updateRules({
          ...this.store.rules,
          beepMode: nextMode,
          beepOnCross: nextMode !== "off",
        })
        .catch(() => undefined);
      return;
    }
    const gate = this.store.node(targetGateId);
    const globalMode = resolveCrossingBeepMode(this.store.rules.beepMode, this.store.rules.beepOnCross);
    const gateOvr = { ...(gate?.ruleOverrides ?? {}) };
    this.optimisticallySelectTuneBeepMode(nextMode);
    playPreviewCrossingBeep(this.store, targetGateId, nextMode);
    const sameAsGlobal = isAiMode
      ? (nextMode !== "off") === (globalMode !== "off")
      : nextMode === globalMode;
    if (sameAsGlobal) {
      delete gateOvr.beepMode;
      delete gateOvr.beepOnCross;
    } else {
      gateOvr.beepMode = nextMode;
      gateOvr.beepOnCross = nextMode !== "off";
    }
    await this.api.setGateRules(targetGateId, gateOvr).catch(() => undefined);
  }

  private optimisticallySelectTuneBeepMode(nextMode: CrossingBeepMode): void {
    const isAiMode = this.isAiDetectorMode;
    this.tuneDrawerEl.querySelectorAll<HTMLButtonElement>("[data-tune-beep-mode]").forEach((btn) => {
      const active = isAiMode
        ? btn.dataset.tuneBeepMode === "off"
          ? nextMode === "off"
          : nextMode !== "off"
        : btn.dataset.tuneBeepMode === nextMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-checked", String(active));
    });
  }

  private async restoreScopeTuneDefaults(): Promise<void> {
    if (this.store.isHistoricalTrack) return;
    const targetGateId = this.activeTuneGateId;
    if (targetGateId === null) {
      await this.api.updateRules(DEFAULT_TUNE_RULES).catch(() => undefined);
      return;
    }
    await this.api.setGateRules(targetGateId, {}).catch(() => undefined);
  }

  private async resetTuneBeep(): Promise<void> {
    if (this.store.isHistoricalTrack) return;
    const targetGateId = this.activeTuneGateId;
    if (targetGateId === null) {
      this.optimisticallySelectTuneBeepMode("off");
      playPreviewCrossingBeep(this.store, 1, "off");
      await this.api
        .updateRules({ ...this.store.rules, beepMode: "off", beepOnCross: false })
        .catch(() => undefined);
      return;
    }
    const gate = this.store.node(targetGateId);
    const nextOverrides: GateRuleOverrides = {
      ...(gate?.ruleOverrides ?? {}),
    };
    delete nextOverrides.beepMode;
    delete nextOverrides.beepOnCross;
    const globalMode = resolveCrossingBeepMode(this.store.rules.beepMode, this.store.rules.beepOnCross);
    this.optimisticallySelectTuneBeepMode(globalMode);
    if (globalMode === "off") {
      playPreviewCrossingBeep(this.store, targetGateId, "off");
    }
    await this.api.setGateRules(targetGateId, nextOverrides).catch(() => undefined);
  }

  private scheduleTuneSensitivityPush(pct: number): void {
    this.pendingTuneSensitivityPct = pct;
    if (this.tuneSensPushTimer !== null) return;
    this.tuneSensPushTimer = window.setTimeout(() => {
      this.tuneSensPushTimer = null;
      this.flushPendingTuneSensitivity();
    }, 75);
  }

  private flushPendingTuneSensitivity(): void {
    if (this.tuneSensPushTimer !== null) {
      window.clearTimeout(this.tuneSensPushTimer);
      this.tuneSensPushTimer = null;
    }
    if (this.pendingTuneSensitivityPct === null) return;
    const pct = this.pendingTuneSensitivityPct;
    this.pendingTuneSensitivityPct = null;
    void this.applyTuneSensitivity(pct);
  }

  private async applyTuneSensitivity(pct: number): Promise<void> {
    if (this.store.isHistoricalTrack) return;
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const targetGateId = this.activeTuneGateId;
    if (targetGateId === null) {
      await this.api.updateRules({ ...this.store.rules, rfSensitivityPct: clamped }).catch(() => undefined);
      return;
    }
    const baseSens = resolveRfSensitivityPct(this.store.rules.rfSensitivityPct);
    const nextOverrides: GateRuleOverrides = {
      ...this.currentScopeOverrides(targetGateId),
    };
    if (clamped === baseSens) {
      delete nextOverrides.rfSensitivityPct;
    } else {
      nextOverrides.rfSensitivityPct = clamped;
    }
    await this.api.setGateRules(targetGateId, nextOverrides).catch(() => undefined);
  }

  private async resetTuneSensitivity(): Promise<void> {
    if (this.store.isHistoricalTrack) return;
    const targetGateId = this.activeTuneGateId;
    if (targetGateId === null) {
      await this.api
        .updateRules({ ...this.store.rules, rfSensitivityPct: DEFAULT_RF_SENSITIVITY_PCT })
        .catch(() => undefined);
      return;
    }
    const nextOverrides: GateRuleOverrides = {
      ...this.currentScopeOverrides(targetGateId),
    };
    delete nextOverrides.rfSensitivityPct;
    await this.api.setGateRules(targetGateId, nextOverrides).catch(() => undefined);
  }

  /** Ensures the fine-tune card is mounted as a sibling box right below `.rc-signals-card-box` when inside a Signals panel. */
  private syncTuneDrawerPlacement(): void {
    const cardBox = this.el.closest<HTMLElement>(".rc-signals-card-box");
    if (cardBox && cardBox.parentElement && this.tuneDrawerEl.parentElement !== cardBox.parentElement) {
      cardBox.insertAdjacentElement("afterend", this.tuneDrawerEl);
    }
  }

  private dismissMobileTuneDrawer(): void {
    if (!this.tuneDrawerOpen || this.tuneDrawerClosing) return;
    if (!this.isMobileLayout) {
      this.tuneDrawerOpen = false;
      this.tuningGateId = null;
      this.renderCalib();
      this.renderLegend();
      this.renderTuningDrawer();
      return;
    }
    this.tuneDrawerClosing = true;
    this.tuneDrawerEl.classList.add("is-closing");
    if (this.tuneDrawerCloseTimer !== null) {
      window.clearTimeout(this.tuneDrawerCloseTimer);
    }
    this.tuneDrawerCloseTimer = window.setTimeout(() => {
      this.tuneDrawerCloseTimer = null;
      if (!this.tuneDrawerClosing) return;
      this.tuneDrawerClosing = false;
      this.tuneDrawerEl.classList.remove("is-closing");
      this.tuneDrawerOpen = false;
      this.tuningGateId = null;
      this.renderCalib();
      this.renderLegend();
      this.renderTuningDrawer();
    }, 200);
  }

  /** Renders the fine-tuning box (always visible below Signal at each timer on desktop; bottom drawer on mobile). */
  private renderTuningDrawer(): void {
    this.syncTuneDrawerPlacement();
    const drawerEl = this.tuneDrawerEl;
    if (this.tuneDrawerClosing) {
      return;
    }
    if (this.store.isHistoricalTrack || this.lapWindow !== null) {
      drawerEl.hidden = true;
      drawerEl.classList.add("is-mobile-closed");
      if (this.lastTuneDrawerHtml !== "") {
        this.lastTuneDrawerHtml = "";
        drawerEl.innerHTML = "";
      }
      return;
    }

    const hasSens = this.hasRfSensitivityControl;
    const activeEl = document.activeElement;
    if (
      this.isDraggingTuneSensitivity ||
      this.isDraggingTuneSmoothing ||
      (activeEl instanceof HTMLInputElement && drawerEl.contains(activeEl))
    ) {
      const targetGateId = this.activeTuneGateId;
      const gate = targetGateId !== null ? this.store.node(targetGateId) : undefined;
      const isGlobal = !gate;
      const ovrCount = isGlobal
        ? countGlobalOverrides(this.store.rules, hasSens)
        : countGateOverrides(gate.ruleOverrides, this.store.rules, hasSens);
      const restoreBtn = drawerEl.querySelector<HTMLButtonElement>('[data-tune-act="restore-defaults"]');
      if (restoreBtn) {
        restoreBtn.disabled = ovrCount === 0;
      }
      if (!isGlobal && !this.isMobileLayout) {
        const headNote = drawerEl.querySelector<HTMLElement>(".scope-tune-head-actions > .note");
        if (headNote) {
          headNote.textContent =
            ovrCount > 0
              ? `${ovrCount} timer ${ovrCount === 1 ? "override" : "overrides"} · applies to all pilots`
              : "Inherits from All timers · applies to all pilots";
        }
      }
      this.lastTuneDrawerHtml = "";
      return;
    }

    const pilot = this.store.pilot(this.activePilotSlot);
    const targetGateId = this.activeTuneGateId;
    const gate = targetGateId !== null ? this.store.node(targetGateId) : undefined;
    if ((!pilot && !this.isMultiPilotMode) || this.store.nodes.length === 0) {
      drawerEl.hidden = true;
      drawerEl.classList.add("is-mobile-closed");
      return;
    }

    drawerEl.hidden = false;
    drawerEl.classList.toggle("is-mobile-closed", !this.tuneDrawerOpen);
    if (this.tuneDrawerOpen) {
      this.syncMobileDrawerTop(drawerEl);
    }

    const isGlobalScope = !gate;
    const gateName = gate ? gateLabel(this.store, gate.gateId) : "All timers";
    const color = gate ? this.colorOf(gate.gateId) : "";
    const gateOverrides = gate?.ruleOverrides ?? {};
    const gateEffRules = gate ? gateRulesAt(this.store, gate.gateId) : this.store.rules;
    const gateOvrCount = countGateOverrides(gateOverrides, this.store.rules, hasSens);
    const activeOverrides = gateOverrides;
    const effRules = gateEffRules;

    const baseSensPct = resolveRfSensitivityPct(this.store.rules.rfSensitivityPct);
    const effSensPct = resolveRfSensitivityPct(effRules.rfSensitivityPct);
    const sensOverridden = isGlobalScope
      ? effSensPct !== DEFAULT_RF_SENSITIVITY_PCT
      : activeOverrides.rfSensitivityPct !== undefined &&
        Math.round(activeOverrides.rfSensitivityPct) !== baseSensPct;
    const sensResetLabel = isGlobalScope
      ? `Restore default (${DEFAULT_RF_SENSITIVITY_PCT}%)`
      : `Reset to All timers (${baseSensPct}%)`;
    const sensHelpText = isGlobalScope
      ? "Adjusts 5.8 GHz VTX gain (±20 dB). Turn down for indoor reflections (Indoor Whoop) or up outdoors (Open Field); 2.4 GHz link unaffected."
      : `Adjusts 5.8 GHz VTX gain (±20 dB) at ${esc(gateName)} (inherits ${baseSensPct}%). Lower indoors for reflections, raise outdoors; 2.4 GHz unaffected.`;

    const sensitivityCardHtml = hasSens
      ? `
      <div class="scope-tune-card is-sens-card ${sensOverridden ? "is-overridden" : ""}" data-tune-card="rfSensitivityPct">
        <div class="scope-tune-card-info">
          <div class="scope-tune-card-title-row">
            <span class="scope-tune-card-label">RF sensitivity</span>
            ${
              sensOverridden
                ? `<span class="scope-tune-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>`
                : ""
            }
          </div>
          <div class="scope-tune-card-help">${sensHelpText}</div>
        </div>
        <div class="scope-tune-card-controls is-sens-controls">
          <div class="scope-tune-sens-stack">
            <span class="mono scope-tune-sens-val" data-tune-sens-readout>${effSensPct}% · ${formatRfSensitivityDeltaDb(effSensPct)}</span>
            <input
              type="range"
              class="scope-tune-sens-slider"
              min="0"
              max="100"
              step="any"
              value="${effSensPct}"
              style="--range-pct:${effSensPct}%"
              data-tune-sensitivity
              aria-label="5.8 GHz RF sensitivity percentage"
            />
            <div class="scope-tune-sens-ends" aria-hidden="true">
              <span>Indoor Whoop</span>
              <span>Open Field</span>
            </div>
          </div>
          ${
            sensOverridden
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-sensitivity" title="${sensResetLabel}" aria-label="${sensResetLabel}">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`
      : "";

    const desktopSensitivityRowHtml = hasSens
      ? `
      <div class="rule-row is-sensitivity-row ${sensOverridden ? "is-overridden" : ""}" data-tune-card="rfSensitivityPct">
        <div class="rule-text">
          <div class="rule-label">5.8 GHz RF sensitivity</div>
          <div class="rule-help">${sensHelpText}</div>
        </div>
        <div class="rule-input rule-sens-wrap">
          <div class="scope-tune-sens-stack">
            <span class="mono scope-tune-sens-val" data-tune-sens-readout>${effSensPct}% · ${formatRfSensitivityDeltaDb(effSensPct)}</span>
            <input
              type="range"
              class="scope-tune-sens-slider"
              min="0"
              max="100"
              step="any"
              value="${effSensPct}"
              style="--range-pct:${effSensPct}%"
              data-tune-sensitivity
              aria-label="5.8 GHz RF sensitivity percentage"
            />
            <div class="scope-tune-sens-ends" aria-hidden="true">
              <span>Indoor Whoop</span>
              <span>Open Field</span>
            </div>
          </div>
          ${
            sensOverridden
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-sensitivity" title="${sensResetLabel}" aria-label="${sensResetLabel}">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`
      : "";

    const effSmoothPct = resolveRssiSmoothingPct(this.store.rssiSmoothingPct);
    const smoothOverridden = effSmoothPct !== DEFAULT_RSSI_SMOOTHING_PCT;
    const smoothResetLabel = `Restore default (${DEFAULT_RSSI_SMOOTHING_PCT}%)`;
    const smoothHelpText =
      "Adjusts visual RSSI waveform smoothing (0% raw samples to 100% envelope). Crossing detection is unaffected.";

    const smoothingCardHtml = hasSens
      ? `
      <div class="scope-tune-card is-sens-card ${smoothOverridden ? "is-overridden" : ""}" data-tune-card="rssiSmoothingPct">
        <div class="scope-tune-card-info">
          <div class="scope-tune-card-title-row">
            <span class="scope-tune-card-label">Graph smoothing</span>
            ${
              smoothOverridden
                ? `<span class="scope-tune-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>`
                : ""
            }
          </div>
          <div class="scope-tune-card-help">${smoothHelpText}</div>
        </div>
        <div class="scope-tune-card-controls is-sens-controls">
          <div class="scope-tune-sens-stack">
            <span class="mono scope-tune-sens-val" data-tune-smooth-readout>${formatRssiSmoothingReadout(effSmoothPct)}</span>
            <input
              type="range"
              class="scope-tune-sens-slider"
              min="0"
              max="100"
              step="any"
              value="${effSmoothPct}"
              style="--range-pct:${effSmoothPct}%"
              data-tune-smoothing
              aria-label="RSSI graph smoothing percentage"
            />
          </div>
          ${
            smoothOverridden
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-smoothing" title="${smoothResetLabel}" aria-label="${smoothResetLabel}">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`
      : "";

    const desktopSmoothingRowHtml = hasSens
      ? `
      <div class="rule-row is-sensitivity-row ${smoothOverridden ? "is-overridden" : ""}" data-tune-card="rssiSmoothingPct">
        <div class="rule-text">
          <div class="rule-label">RSSI graph smoothing</div>
          <div class="rule-help">${smoothHelpText}</div>
        </div>
        <div class="rule-input rule-sens-wrap">
          <div class="scope-tune-sens-stack">
            <span class="mono scope-tune-sens-val" data-tune-smooth-readout>${formatRssiSmoothingReadout(effSmoothPct)}</span>
            <input
              type="range"
              class="scope-tune-sens-slider"
              min="0"
              max="100"
              step="any"
              value="${effSmoothPct}"
              style="--range-pct:${effSmoothPct}%"
              data-tune-smoothing
              aria-label="RSSI graph smoothing percentage"
            />
          </div>
          ${
            smoothOverridden
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-smoothing" title="${smoothResetLabel}" aria-label="${smoothResetLabel}">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`
      : "";

    const isAiMode = this.isAiDetectorMode;
    const globalBeepMode = resolveCrossingBeepMode(
      this.store.rules.beepMode,
      this.store.rules.beepOnCross
    );
    const gateOvrBeepMode = gateOverrideBeepMode(gateOverrides);
    const beepOverridden = isGlobalScope
      ? globalBeepMode !== "off"
      : gateOvrBeepMode !== undefined &&
        (isAiMode
          ? (gateOvrBeepMode !== "off") !== (globalBeepMode !== "off")
          : gateOvrBeepMode !== globalBeepMode);
    const beepEffMode: CrossingBeepMode = resolveCrossingBeepMode(
      gateEffRules.beepMode,
      gateEffRules.beepOnCross
    );
    const beepHelpText = isAiMode
      ? `Plays a confirmation beep when the AI detector confirms a crossing ${isGlobalScope ? "for all timers" : "at this timer"}.`
      : `Plays a single beep on gate enter, at the signal peak, or on gate exit ${isGlobalScope ? "for all timers" : "at this timer"}.`;

    const beepCardHtml = `
      <div class="scope-tune-card is-beep-card ${beepOverridden ? "is-overridden" : ""}" data-tune-card="beepOnCross">
        <div class="scope-tune-card-info">
          <div class="scope-tune-card-title-row">
            <span class="scope-tune-card-label">Beep on crossing</span>
            ${
              beepOverridden
                ? `<span class="scope-tune-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>`
                : ""
            }
          </div>
          <div class="scope-tune-card-help">${beepHelpText}</div>
        </div>
        <div class="scope-tune-card-controls">
          ${renderTuneBeepModeSegHtml(beepEffMode, isAiMode)}
          ${
            beepOverridden
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-beep" title="Restore default Beep on crossing" aria-label="Restore default Beep on crossing">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`;

    const cardsHtml = TUNE_RULES.map((spec) => {
      const isOverridden = isGlobalScope
        ? Math.abs(effRules[spec.key] - DEFAULT_TUNE_RULES[spec.key]) > 1e-6
        : activeOverrides[spec.key] !== undefined;
      const curVal = effRules[spec.key];
      const valStr = this.formatTuneVal(curVal, spec.decimals);
      return `
        <div class="scope-tune-card ${isOverridden ? "is-overridden" : ""}" data-tune-card="${spec.key}">
          <div class="scope-tune-card-info">
            <div class="scope-tune-card-title-row">
              <span class="scope-tune-card-label">${esc(spec.label)}</span>
              ${
                isOverridden
                  ? `<span class="scope-tune-custom-icon" title="Customized" aria-label="Customized">${icons.pencil(12)}</span>`
                  : ""
              }
            </div>
            <div class="scope-tune-card-help">${esc(spec.help)}</div>
          </div>
          <div class="scope-tune-card-controls">
            <div class="scope-tune-stepper">
              <button type="button" class="scope-tune-step-btn" data-tune-step="-1" data-tune-key="${spec.key}" title="Decrease ${esc(spec.label)}" aria-label="Decrease ${esc(spec.label)}">${icons.minus(12)}</button>
              <div class="scope-tune-input-wrap">
                <input
                  class="input mono scope-tune-input"
                  type="text"
                  inputmode="decimal"
                  enterkeyhint="done"
                  data-tune-input="${spec.key}"
                  value="${valStr}"
                  step="${spec.step}"
                  min="${spec.min}"
                  max="${spec.max}"
                  aria-label="${esc(spec.label)} in seconds"
                />
                <span class="scope-tune-unit">s</span>
              </div>
              <button type="button" class="scope-tune-step-btn" data-tune-step="1" data-tune-key="${spec.key}" title="Increase ${esc(spec.label)}" aria-label="Increase ${esc(spec.label)}">${icons.plus(12)}</button>
            </div>
            ${
              isOverridden
                ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-reset-key="${spec.key}" title="Restore default ${esc(spec.label)}" aria-label="Restore default ${esc(spec.label)}">${icons.reset(17)}</button>`
                : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
            }
          </div>
        </div>`;
    }).join("");

    const inheritedRules = gate ? this.store.rules : DEFAULT_TUNE_RULES;

    const desktopRowsHtml = TUNE_RULES.map((spec) => {
      const isOverridden = isGlobalScope
        ? Math.abs(effRules[spec.key] - DEFAULT_TUNE_RULES[spec.key]) > 1e-6
        : activeOverrides[spec.key] !== undefined;
      const curVal = effRules[spec.key];
      const valStr = this.formatTuneVal(curVal, spec.decimals);
      const inhStr = this.formatTuneVal(inheritedRules[spec.key], spec.decimals);
      if (isGlobalScope) {
        return `
          <div class="rule-row ${isOverridden ? "is-overridden" : ""}" data-tune-card="${spec.key}">
            <div class="rule-text">
              <div class="rule-label">${esc(spec.fullLabel)}</div>
              <div class="rule-help">${esc(spec.help)}</div>
            </div>
            <div class="flasher-pass-wrap rule-input ${isOverridden ? "has-inline-action" : ""}">
              <input
                class="input mono ${isOverridden ? "flasher-pass-input" : ""}"
                type="number"
                data-tune-input="${spec.key}"
                value="${valStr}"
                step="${spec.step}"
                min="${spec.min}"
                max="${spec.max}"
                aria-label="${esc(spec.fullLabel)}"
              />
              ${
                isOverridden
                  ? `<button class="flasher-pass-toggle rule-inline-btn is-active" type="button" data-tune-reset-key="${spec.key}" title="Restore default (${inhStr} s)" aria-label="Restore default (${inhStr} s)">${icons.reset(17)}</button>`
                  : ""
              }
            </div>
          </div>`;
      }
      const toggleTitle = isOverridden
        ? `Revert to inherited default (${inhStr} s)`
        : `Edit to override (inherits ${inhStr} s)`;
      return `
        <div class="rule-row ${isOverridden ? "is-overridden" : ""}" data-tune-card="${spec.key}">
          <div class="rule-text">
            <div class="rule-label">${esc(spec.fullLabel)}</div>
            <div class="rule-help">${esc(spec.help)}</div>
          </div>
          <div class="flasher-pass-wrap rule-input has-inline-action">
            <input
              class="input mono flasher-pass-input"
              type="number"
              data-tune-input="${spec.key}"
              value="${valStr}"
              step="${spec.step}"
              min="${spec.min}"
              max="${spec.max}"
              aria-label="${esc(spec.fullLabel)}"
              ${isOverridden ? "" : "disabled"}
            />
            <button
              class="flasher-pass-toggle rule-inline-btn ${isOverridden ? "is-active" : ""}"
              type="button"
              data-tune-override-toggle="${spec.key}"
              title="${toggleTitle}"
              aria-label="${toggleTitle}"
              aria-pressed="${isOverridden}"
            >
              ${isOverridden ? icons.reset(17) : icons.pencil(16)}
            </button>
          </div>
        </div>`;
    }).join("");

    const desktopBeepRowHtml = `
      <div class="rule-row ${beepOverridden ? "is-overridden" : ""}" data-tune-card="beepOnCross">
        <div class="rule-text">
          <div class="rule-label">Beep on crossing</div>
          <div class="rule-help">${beepHelpText}</div>
        </div>
        <div class="rule-input rule-switch-wrap">
          ${renderTuneBeepModeSegHtml(beepEffMode, isAiMode)}
          ${
            beepOverridden
              ? `<button type="button" class="btn btn-sm btn-ghost scope-tune-reset-btn" data-tune-act="reset-beep" title="Restore default Beep on crossing" aria-label="Restore default Beep on crossing">${icons.reset(17)}</button>`
              : `<span class="scope-tune-reset-spacer" aria-hidden="true"></span>`
          }
        </div>
      </div>`;

    const desktopFootNote = isGlobalScope
      ? "Applies to all timers and pilots on this track unless overridden on a specific timer."
      : `Applies to all pilots at ${esc(gateName)} (inherits unedited values from All timers).`;

    const headDotHtml = isGlobalScope
      ? `<span class="dot channel-all-dot"></span>`
      : `<span class="dot" style="--c:${color}"></span>`;

    const globalOvrCount = isGlobalScope ? countGlobalOverrides(this.store.rules, hasSens) : 0;
    const headActionsHtml = isGlobalScope
      ? this.isMobileLayout
        ? globalOvrCount > 0
          ? `<button class="btn btn-ghost btn-sm" type="button" data-tune-act="restore-defaults">Restore defaults</button>`
          : `<span class="note">All pilots</span>`
        : `<span class="note rc-hide-mobile">Global defaults for all timers · select a timer above to override</span>`
      : this.isMobileLayout
        ? gateOvrCount > 0
          ? `<button class="btn btn-ghost btn-sm" type="button" data-tune-act="restore-defaults">Reset to All timers</button>`
          : `<span class="note">Inherits All timers</span>`
        : `<span class="note rc-hide-mobile">${
            gateOvrCount > 0
              ? `${gateOvrCount} timer ${gateOvrCount === 1 ? "override" : "overrides"} · applies to all pilots`
              : "Inherits from All timers · applies to all pilots"
          }</span>`;

    const restoreBtnLabel = isGlobalScope ? "Restore defaults" : "Reset to All timers";
    const canRestore = isGlobalScope ? globalOvrCount > 0 : gateOvrCount > 0;
    const bodyContentHtml = this.isMobileLayout
      ? `<div class="scope-tune-grid">
          ${sensitivityCardHtml}
          ${smoothingCardHtml}
          ${cardsHtml}
          ${beepCardHtml}
        </div>`
      : `<div class="rules scope-tune-desktop-rules">
          ${desktopSensitivityRowHtml}
          ${desktopSmoothingRowHtml}
          ${desktopRowsHtml}
          ${desktopBeepRowHtml}
          <div class="rules-foot">
            <p class="note">${desktopFootNote}</p>
            <button class="btn btn-ghost btn-sm" type="button" data-tune-act="restore-defaults" ${canRestore ? "" : "disabled"}>${restoreBtnLabel}</button>
          </div>
        </div>`;

    const nextHtml = `
      <div class="dir-mobile-drawer-top-bar scope-tune-mobile-handle-bar">
        <button
          type="button"
          class="pilot-dir-mobile-drawer-handle"
          data-tune-act="close"
          title="Close fine-tuning drawer"
          aria-label="Close fine-tuning drawer"
        >
          <span class="pilot-dir-mobile-drawer-grip" aria-hidden="true"></span>
        </button>
      </div>
      <div class="scope-tune-head">
        <div class="scope-tune-title-group">
          ${headDotHtml}
          <strong>${esc(gateName)} · Fine-tune</strong>
        </div>
        <div class="scope-tune-head-actions">
          ${headActionsHtml}
        </div>
      </div>
      ${bodyContentHtml}`;

    if (nextHtml !== this.lastTuneDrawerHtml) {
      this.lastTuneDrawerHtml = nextHtml;
      drawerEl.innerHTML = nextHtml;
    }
  }

  /** Anchors the mobile bottom drawer right below the graph box so the graph stays visible. */
  private syncMobileDrawerTop(drawerEl: HTMLElement): void {
    const graphBox =
      this.el.querySelector<HTMLElement>(".scope-graph-box") ??
      this.el.querySelector<HTMLElement>(".scope-bottom-bar") ??
      this.slot("chart");
    const rect = graphBox.getBoundingClientRect();
    if (rect.bottom > 80) {
      drawerEl.style.setProperty("--scope-graph-bottom", `${Math.ceil(rect.bottom + 8)}px`);
    } else {
      drawerEl.style.removeProperty("--scope-graph-bottom");
    }
  }
}
