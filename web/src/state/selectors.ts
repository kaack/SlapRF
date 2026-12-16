import { adaptColorForTheme } from "../core/theme";
import { isSlapRFMode, LapRecord, TimingHardwareMode } from "../types/models";
import { AppStore } from "./store";

export function lapsFor(store: AppStore, slotIndex: number): LapRecord[] {
  return store.laps.filter((l) => l.slotIndex === slotIndex && !l.invalidated);
}

export function allLapsFor(store: AppStore, slotIndex: number): LapRecord[] {
  return store.laps
    .filter((l) => l.slotIndex === slotIndex)
    .sort(
      (a, b) =>
        a.completedAtUs - b.completedAtUs || a.lapNumber - b.lapNumber || a.lapId - b.lapId
    );
}

export function bestLapOf(laps: LapRecord[]): number {
  return laps.reduce((best, l) => (best === 0 || l.lapTimeSec < best ? l.lapTimeSec : best), 0);
}

export function fastestLap(store: AppStore): LapRecord | undefined {
  let fastest: LapRecord | undefined;
  for (const lap of store.laps) {
    if (lap.invalidated) continue;
    if (!fastest || lap.lapTimeSec < fastest.lapTimeSec) fastest = lap;
  }
  return fastest;
}

export function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((s, v) => s + v, 0) / values.length;
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Index (0-based, track order) of the sector the pilot is currently flying, or -1 if unknown. */
export function currentSectorIndex(store: AppStore, slotIndex: number): number {
  const last = store.lastCrossingFor(slotIndex);
  if (!last) return -1;
  return store.nodes.findIndex((p) => p.gateId === last.gateId);
}

/** Seconds since the pilot last crossed any gate (Infinity if never). */
export function secondsSinceSeen(store: AppStore, slotIndex: number): number {
  const last = store.lastCrossingFor(slotIndex);
  if (!last || store.latestTimestampUs === 0) return Infinity;
  return Math.max(0, (store.latestTimestampUs - last.timestampUs) / 1e6);
}

/** Canonical palette of timer colors, originating from the Timers section in System. */
export const TIMER_COLORS = [
  "#d4ff3a",
  "#38bdf8",
  "#f472b6",
  "#fb923c",
  "#a78bfa",
  "#2dd4bf",
  "#facc15",
  "#f87171",
  "#4ade80",
  "#60a5fa",
  "#e879f9",
  "#ffffff",
];
export const GATE_COLORS = TIMER_COLORS;

/**
 * The color assigned to a physical timer in the Timers section in System.
 */
export function timerColor(store: AppStore, hardwareTimerId: number): string {
  if (!hardwareTimerId || hardwareTimerId <= 0) return "#64748b";
  const detected = store.detectedTimers.find((d) => d.timerId === hardwareTimerId);
  if (detected?.color?.trim()) return adaptColorForTheme(detected.color.trim());
  const nodeWithTimer = store.nodes.find((p) => (p.assignedTimerId ?? p.gateId) === hardwareTimerId);
  if (nodeWithTimer?.color?.trim()) return adaptColorForTheme(nodeWithTimer.color.trim());
  return adaptColorForTheme(TIMER_COLORS[(hardwareTimerId - 1) % TIMER_COLORS.length]);
}

/**
 * The color of a node on the track, derived from the physical timer assigned to it
 * (used consistently across the RSSI viewer, Timing Rules tabs, section records, and lap analysis).
 */
export function gateColor(store: AppStore, gateId: number): string {
  const position = store.nodes.findIndex((p) => p.gateId === gateId);
  if (position < 0) return adaptColorForTheme(TIMER_COLORS[0]);
  const p = store.nodes[position];
  const assignedId = p.assignedTimerId ?? 0;
  if (store.isHistoricalTrack) {
    if (p.color?.trim()) return adaptColorForTheme(p.color.trim());
    if (assignedId > 0) return adaptColorForTheme(TIMER_COLORS[(assignedId - 1) % TIMER_COLORS.length]);
    return "#64748b";
  }
  if (assignedId > 0) {
    return timerColor(store, assignedId);
  }
  return p.color?.trim() ? adaptColorForTheme(p.color.trim()) : "#64748b";
}

/**
 * What a timer on the track is called everywhere in the UI:
 * its flashed timer label (e.g. "T1", "H1"), custom name override if any,
 * or default hardware ID ("H1" for Hub, "T1".."T6" for Spokes).
 */
export function gateLabel(store: AppStore, gateId: number): string {
  if (gateId <= 0) return "All timers";
  const position = store.nodes.findIndex((p) => p.gateId === gateId);
  if (position < 0) return `T${gateId}`;
  const p = store.nodes[position];
  const assignedId = p.assignedTimerId ?? 0;
  const custom = p.name?.trim();
  if (custom) return custom;
  if (store.isHistoricalTrack) {
    const snapLbl = p.timerLabel?.trim();
    if (snapLbl) return snapLbl;
    if (assignedId > 0) {
      return assignedId === 1 ? "H1" : `T${Math.max(1, assignedId - 1)}`;
    }
    return `T${position + 1}`;
  }
  const detected = assignedId > 0 ? store.detectedTimers.find((d) => d.timerId === assignedId) : undefined;
  const lbl = detected?.timerLabel?.trim() || p.timerLabel?.trim();
  if (lbl) return lbl;
  if (assignedId > 0) {
    return detected?.isHub || assignedId === 1 ? "H1" : `T${Math.max(1, assignedId - 1)}`;
  }
  return `T${position + 1}`;
}

/** The permanent hardware ID / name flashed onto a timer. */
export function timerHardwareId(p: { timerId: number; timerLabel?: string; isHub?: boolean }): string {
  return p.timerLabel?.trim() || (p.isHub ? "H1" : `T${Math.max(1, p.timerId - 1)}`);
}

/** Shown wherever timers are placed on the track (the Hub is a USB dongle that may also time on the track). */
export const HUB_ON_GATE_NOTE = "Placing the Hub on the track makes it time passes too (keep it within USB cable reach).";

/** True when the timer is currently assigned to a gate on the active course. */
export function timerHasGate(store: AppStore, timerId: number): boolean {
  return timerId > 0 && store.nodes.some((n) => (n.assignedTimerId ?? 0) === timerId);
}

/**
 * Role text for a timer: "Hub" or "Spoke".
 */
export function timerRoleText(_store: AppStore, d: { timerId: number; isHub: boolean }): string {
  return d.isHub ? "Hub" : "Spoke";
}

/** "Gate 2 → Split-S" style label for the stretch of track between two gates. */
export function sectionLabel(store: AppStore, fromGateId: number, toGateId: number): string {
  return `${gateLabel(store, fromGateId)} → ${gateLabel(store, toGateId)}`;
}

/** Compact "S1", "S2"… for the section that starts at this gate (for narrow table headers). */
export function sectionShort(store: AppStore, fromGateId: number): string {
  const position = store.nodes.findIndex((p) => p.gateId === fromGateId);
  return position < 0 ? "S?" : `S${position + 1}`;
}

/**
 * The LapRF crossing threshold (300..3500) a gate uses for a pilot: the gate's calibrated
 * override if set, otherwise the pilot's own `laprfThreshold` (default 800).
 */
export function laprfThresholdAt(
  store: AppStore,
  gateId: number,
  slotIndex: number
): { dbm: number; calibrated: boolean } {
  const pos = store.pilots.findIndex((p) => p.slotIndex === slotIndex);
  const pilot = store.pilots[pos];
  const node = store.node(gateId);
  const override = node?.laprfThresholds?.[pos] ?? 0;
  if (override > 0) {
    return { dbm: override, calibrated: true };
  }
  const globalThr = node?.globalLaprfThreshold ?? 0;
  if (globalThr > 0) {
    return { dbm: globalThr, calibrated: true };
  }
  const base = pilot?.laprfThreshold && pilot.laprfThreshold > 0 ? pilot.laprfThreshold : 800;
  return { dbm: base, calibrated: false };
}

/**
 * Scales a SlapRF dBm enter threshold (-95..-20, default -58) onto RotorHazard's
 * 0..255 RX5808 RSSI scale (default 95, 2.5 units per dB).
 */
export function dbmToRHEnter(dbm: number): number {
  if (!Number.isFinite(dbm) || dbm === 0) return 95;
  return Math.max(10, Math.min(250, Math.round(95 + (dbm + 58) * 2.5)));
}

/**
 * Scales a SlapRF dBm exit threshold onto RotorHazard's 0..255 RSSI scale.
 */
export function dbmToRHExit(dbm: number, rhEnter: number): number {
  const maxExit = Math.max(6, rhEnter - 4);
  if (!Number.isFinite(dbm) || dbm === 0) return Math.max(6, Math.min(maxExit, rhEnter - 25));
  return Math.max(6, Math.min(maxExit, Math.round(95 + (dbm + 58) * 2.5)));
}

/**
 * The RotorHazard Enter / Exit hysteresis thresholds (10..250, gap >= 4) a gate uses for a pilot:
 * per-pilot override -> gate global ("All") -> pilot default (95 / 70).
 */
export function rhThresholdAt(
  store: AppStore,
  gateId: number,
  slotIndex: number
): { enter: number; exit: number; enterCalibrated: boolean; exitCalibrated: boolean } {
  const pos = store.pilots.findIndex((p) => p.slotIndex === slotIndex);
  const pilot = store.pilots[pos];
  const node = store.node(gateId);
  const rawOverrideEnter = node?.rhEnterThresholds?.[pos] ?? 0;
  const rawOverrideExit = node?.rhExitThresholds?.[pos] ?? 0;
  const globalRhEn = node?.globalRhEnterThreshold ?? 0;
  const globalRhEx = node?.globalRhExitThreshold ?? 0;
  const overrideEnter =
    rawOverrideEnter > 0
      ? rawOverrideEnter
      : node?.enterThresholds?.[pos]
        ? dbmToRHEnter(node.enterThresholds[pos])
        : globalRhEn > 0
          ? globalRhEn
          : node?.globalEnterThreshold
            ? dbmToRHEnter(node.globalEnterThreshold)
            : 0;
  const baseEnter =
    pilot?.rhEnterThreshold && pilot.rhEnterThreshold > 0
      ? pilot.rhEnterThreshold
      : dbmToRHEnter(pilot?.enterThreshold ?? -58);
  const baseExit =
    pilot?.rhExitThreshold && pilot.rhExitThreshold > 0
      ? pilot.rhExitThreshold
      : dbmToRHExit(pilot?.exitThreshold ?? -68, baseEnter);

  const enter = Math.max(
    10,
    Math.min(250, Math.round(overrideEnter > 0 ? overrideEnter : baseEnter))
  );
  const overrideExit =
    rawOverrideExit > 0
      ? rawOverrideExit
      : node?.exitThresholds?.[pos]
        ? dbmToRHExit(node.exitThresholds[pos], enter)
        : globalRhEx > 0
          ? globalRhEx
          : node?.globalExitThreshold
            ? dbmToRHExit(node.globalExitThreshold, enter)
            : 0;
  let exit: number;
  if (overrideExit > 0) {
    exit = Math.max(6, Math.min(enter - 4, Math.round(overrideExit)));
  } else if (overrideEnter > 0) {
    const gap = Math.max(4, Math.round(baseEnter - baseExit));
    exit = Math.max(6, Math.min(enter - 4, enter - gap));
  } else {
    exit = Math.max(6, Math.min(enter - 4, Math.round(baseExit)));
  }
  return {
    enter,
    exit,
    enterCalibrated: overrideEnter > 0,
    exitCalibrated: overrideExit > 0,
  };
}

/**
 * The enter threshold a gate uses for a pilot: per-pilot override -> gate global ("All") -> pilot default
 * (mirrors thresholdsFor in internal/tracker/thresholds.go).
 */
export function enterThresholdAt(store: AppStore, gateId: number, slotIndex: number): { dbm: number; calibrated: boolean } {
  if (store.timingHardwareMode === "laprf" || store.timingHardwareMode === "laprf_usb") {
    return laprfThresholdAt(store, gateId, slotIndex);
  }
  if (
    store.timingHardwareMode === "rotorhazard" ||
    store.timingHardwareMode === "rotorhazard_usb" ||
    store.timingHardwareMode === "fpvgate" ||
    store.timingHardwareMode === "fpvgate_usbnet" ||
    store.timingHardwareMode === "fpvgate_usb"
  ) {
    const rh = rhThresholdAt(store, gateId, slotIndex);
    return { dbm: rh.enter, calibrated: rh.enterCalibrated };
  }
  const pos = store.pilots.findIndex((p) => p.slotIndex === slotIndex);
  const pilot = store.pilots[pos];
  const node = store.node(gateId);
  const override = node?.enterThresholds?.[pos] ?? 0;
  if (override !== 0) {
    return { dbm: override, calibrated: true };
  }
  const globalEn = node?.globalEnterThreshold ?? 0;
  if (globalEn !== 0) {
    return { dbm: globalEn, calibrated: true };
  }
  return { dbm: pilot?.enterThreshold ?? -58, calibrated: false };
}

/**
 * The exit threshold a gate uses for a pilot: per-pilot override -> gate global ("All") -> pilot default
 * clamped <= enter - 2 dB (mirrors thresholdsFor in internal/tracker/thresholds.go).
 */
export function exitThresholdAt(store: AppStore, gateId: number, slotIndex: number): { dbm: number; calibrated: boolean } {
  if (
    store.timingHardwareMode === "rotorhazard" ||
    store.timingHardwareMode === "rotorhazard_usb" ||
    store.timingHardwareMode === "fpvgate" ||
    store.timingHardwareMode === "fpvgate_usbnet" ||
    store.timingHardwareMode === "fpvgate_usb"
  ) {
    const rh = rhThresholdAt(store, gateId, slotIndex);
    return { dbm: rh.exit, calibrated: rh.exitCalibrated };
  }
  const pos = store.pilots.findIndex((p) => p.slotIndex === slotIndex);
  const pilot = store.pilots[pos];
  const enter = enterThresholdAt(store, gateId, slotIndex).dbm;
  const node = store.node(gateId);
  const overrideExit = node?.exitThresholds?.[pos] ?? 0;
  if (overrideExit !== 0) {
    return { dbm: Math.max(-105, Math.min(enter - 2, overrideExit)), calibrated: true };
  }
  const globalEx = node?.globalExitThreshold ?? 0;
  if (globalEx !== 0) {
    return { dbm: Math.max(-105, Math.min(enter - 2, globalEx)), calibrated: true };
  }
  const pilotEnter = pilot?.enterThreshold ?? -58;
  const pilotExit = pilot?.exitThreshold ?? (pilotEnter - 10);
  const overrideEnter = (node?.enterThresholds?.[pos] ?? 0) || (node?.globalEnterThreshold ?? 0);
  if (overrideEnter !== 0) {
    const gap = Math.max(2, pilotEnter - pilotExit);
    return { dbm: Math.max(-105, enter - gap), calibrated: false };
  }
  return { dbm: Math.max(-105, Math.min(enter - 2, pilotExit)), calibrated: false };
}

/**
 * Gate-wide ("All pilots") Enter & Exit thresholds configured at `gateId`.
 */
export function globalGateThresholdAt(
  store: AppStore,
  gateId: number
): { enter: number; exit: number; calibrated: boolean } {
  const node = store.node(gateId);
  if (store.timingHardwareMode === "laprf" || store.timingHardwareMode === "laprf_usb") {
    const gl = node?.globalLaprfThreshold ?? 0;
    return gl > 0 ? { enter: gl, exit: gl, calibrated: true } : { enter: 800, exit: 800, calibrated: false };
  }
  if (
    store.timingHardwareMode === "rotorhazard" ||
    store.timingHardwareMode === "rotorhazard_usb" ||
    store.timingHardwareMode === "fpvgate" ||
    store.timingHardwareMode === "fpvgate_usbnet" ||
    store.timingHardwareMode === "fpvgate_usb"
  ) {
    const rawEn =
      (node?.globalRhEnterThreshold ?? 0) > 0
        ? node!.globalRhEnterThreshold!
        : node?.globalEnterThreshold
          ? dbmToRHEnter(node.globalEnterThreshold)
          : 0;
    const en = rawEn > 0 ? Math.max(10, Math.min(250, Math.round(rawEn))) : 95;
    const rawEx =
      (node?.globalRhExitThreshold ?? 0) > 0
        ? node!.globalRhExitThreshold!
        : node?.globalExitThreshold
          ? dbmToRHExit(node.globalExitThreshold, en)
          : 0;
    const ex = rawEx > 0 ? Math.max(6, Math.min(en - 4, Math.round(rawEx))) : Math.max(6, en - 25);
    return { enter: en, exit: ex, calibrated: rawEn > 0 || rawEx > 0 };
  }
  const en = node?.globalEnterThreshold && node.globalEnterThreshold !== 0 ? node.globalEnterThreshold : -58;
  const exRaw = node?.globalExitThreshold && node.globalExitThreshold !== 0 ? node.globalExitThreshold : en - 10;
  const ex = Math.max(-105, Math.min(en - 2, exRaw));
  const cal = Boolean((node?.globalEnterThreshold ?? 0) !== 0 || (node?.globalExitThreshold ?? 0) !== 0);
  return { enter: en, exit: ex, calibrated: cal };
}

/**
 * Track-wide ("All timers + All pilots") Enter & Exit threshold baseline stored on `store.rules`.
 */
export function allTimersThresholdBaseline(
  store: AppStore
): { enter: number; exit: number; calibrated: boolean } {
  const r = store.rules;
  if (store.timingHardwareMode === "laprf" || store.timingHardwareMode === "laprf_usb") {
    const gl = r?.globalLaprfThreshold ?? 0;
    return gl > 0 ? { enter: gl, exit: gl, calibrated: true } : { enter: 800, exit: 800, calibrated: false };
  }
  if (
    store.timingHardwareMode === "rotorhazard" ||
    store.timingHardwareMode === "rotorhazard_usb" ||
    store.timingHardwareMode === "fpvgate" ||
    store.timingHardwareMode === "fpvgate_usbnet" ||
    store.timingHardwareMode === "fpvgate_usb"
  ) {
    const rawEn =
      (r?.globalRhEnterThreshold ?? 0) > 0
        ? r.globalRhEnterThreshold!
        : r?.globalEnterThreshold
          ? dbmToRHEnter(r.globalEnterThreshold)
          : 0;
    const en = rawEn > 0 ? Math.max(10, Math.min(250, Math.round(rawEn))) : 95;
    const rawEx =
      (r?.globalRhExitThreshold ?? 0) > 0
        ? r.globalRhExitThreshold!
        : r?.globalExitThreshold
          ? dbmToRHExit(r.globalExitThreshold, en)
          : 0;
    const ex = rawEx > 0 ? Math.max(6, Math.min(en - 4, Math.round(rawEx))) : Math.max(6, en - 25);
    return { enter: en, exit: ex, calibrated: rawEn > 0 || rawEx > 0 };
  }
  const en = r?.globalEnterThreshold && r.globalEnterThreshold !== 0 ? r.globalEnterThreshold : -58;
  const exRaw = r?.globalExitThreshold && r.globalExitThreshold !== 0 ? r.globalExitThreshold : en - 10;
  const ex = Math.max(-105, Math.min(en - 2, exRaw));
  const cal = Boolean((r?.globalEnterThreshold ?? 0) !== 0 || (r?.globalExitThreshold ?? 0) !== 0);
  return { enter: en, exit: ex, calibrated: cal };
}

/**
 * Returns true when `gateId` overrides the track-wide ("All timers") Enter/Exit threshold
 * for the active pilot selection (`isAllPilots = true` or specific `slotIndices`).
 */
export function gateHasThresholdOverride(
  store: AppStore,
  gateId: number,
  slotIndices?: number[],
  isAllPilots = true
): boolean {
  const node = store.node(gateId);
  if (!node) return false;
  if (node.thresholdsOverridden) return true;
  if (!isAllPilots && slotIndices && slotIndices.length > 0) {
    for (const si of slotIndices) {
      const pos = store.pilots.findIndex((p) => p.slotIndex === si);
      if (pos >= 0 && node.pilotThresholdsOverridden?.[pos]) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Returns true if `slotIndex` has a manual per-pilot custom threshold override on `gateId`
 * (or on any gate on the track when `gateId` is omitted/null).
 */
export function pilotHasCustomThresholds(
  store: AppStore,
  slotIndex: number,
  gateId?: number | null
): boolean {
  if (slotIndex <= 0) return false;
  const pos = store.pilots.findIndex((p) => p.slotIndex === slotIndex);
  if (pos < 0) return false;
  if (gateId !== undefined && gateId !== null) {
    return Boolean(store.node(gateId)?.pilotCustomThresholds?.[pos]);
  }
  return store.nodes.some((n) => Boolean(n.pilotCustomThresholds?.[pos]));
}

/** A pilot counts as flying if they've crossed a gate recently. */
export const ON_TRACK_WINDOW_SEC = 20;

/** Returns the per-pilot timing-rule overrides stored on `node` for `slotIndex` (if any). */
export function pilotGateOverridesAt(node: TrackNode | undefined, slotIndex: number): GateRuleOverrides {
  if (!node?.pilotRuleOverrides || slotIndex <= 0) return {};
  return (
    node.pilotRuleOverrides[slotIndex] ??
    (node.pilotRuleOverrides as unknown as Record<string, GateRuleOverrides>)[String(slotIndex)] ??
    {}
  );
}

/** Canonicalizes a crossing beep mode from `beepMode` + legacy `"short"`/`"long"`/`beepOnCross`. */
export function resolveCrossingBeepMode(
  beepMode?: string | null,
  legacyBeepOnCross?: boolean
): "off" | "enter" | "peak" | "exit" {
  if (legacyBeepOnCross === false && !beepMode) return "off";
  if (beepMode === "off" || beepMode === "enter" || beepMode === "peak" || beepMode === "exit") {
    if (legacyBeepOnCross === false && beepMode !== "off") return "off";
    return beepMode;
  }
  if (beepMode === "short") return legacyBeepOnCross === false ? "off" : "enter";
  if (beepMode === "long") return legacyBeepOnCross === false ? "off" : "peak";
  return legacyBeepOnCross ? "enter" : "off";
}

/** Resolves any explicit gate-level beep mode override (`undefined` if inheriting from `All timers`). */
export function gateOverrideBeepMode(
  ovr: GateRuleOverrides | undefined
): "off" | "enter" | "peak" | "exit" | undefined {
  if (!ovr) return undefined;
  const raw = ovr.beepMode as string | undefined;
  if (raw === "off" || raw === "enter" || raw === "peak" || raw === "exit") {
    return raw;
  }
  if (raw === "short") return "enter";
  if (raw === "long") return "peak";
  if (ovr.beepOnCross !== undefined) {
    return ovr.beepOnCross ? "enter" : "off";
  }
  return undefined;
}

/** Normalizes a 5.8 GHz sensitivity percentage (0..100, default 50, preserving explicit 0). */
export function resolveRfSensitivityPct(pct?: number | null): number {
  if (typeof pct === "number" && Number.isFinite(pct)) {
    return Math.max(0, Math.min(100, Math.round(pct)));
  }
  return 50;
}

/** Resolves Tier 2 rules at `gateId`: Global rules + Gate-wide overrides (all pilots at this timer). */
export function gateRulesAt(store: AppStore, gateId: number): TimingRules {
  const base = store.rules;
  const node = store.node(gateId);
  const o = node?.ruleOverrides ?? {};
  const minLapSec = o.minLapSec ?? base.minLapSec;
  const rawMax = o.maxLapSec ?? base.maxLapSec;
  const baseMode = resolveCrossingBeepMode(base.beepMode, base.beepOnCross);
  const ovrMode = gateOverrideBeepMode(o);
  const effMode = ovrMode !== undefined ? ovrMode : baseMode;
  const baseSens = resolveRfSensitivityPct(base.rfSensitivityPct);
  const effSens =
    typeof o.rfSensitivityPct === "number" && Number.isFinite(o.rfSensitivityPct)
      ? Math.max(0, Math.min(100, Math.round(o.rfSensitivityPct)))
      : baseSens;
  return {
    minLapSec,
    maxLapSec: Math.max(rawMax, minLapSec + 5),
    minCrossingSec: o.minCrossingSec ?? base.minCrossingSec,
    beepOnCross: effMode !== "off",
    beepMode: effMode,
    rfSensitivityPct: effSens,
  };
}

/** Resolves Tier 3 rules for `(gateId, slotIndex)`: Global -> Gate-wide -> Pilot-at-Gate overrides (beepMode and rfSensitivityPct inherit strictly from Track: All timers -> Gate-wide). */
export function pilotGateRulesAt(store: AppStore, gateId: number, slotIndex: number): TimingRules {
  const gateEff = gateRulesAt(store, gateId);
  const po = pilotGateOverridesAt(store.node(gateId), slotIndex);
  const minLapSec = po.minLapSec ?? gateEff.minLapSec;
  const rawMax = po.maxLapSec ?? gateEff.maxLapSec;
  const effMode = resolveCrossingBeepMode(gateEff.beepMode, gateEff.beepOnCross);
  return {
    minLapSec,
    maxLapSec: Math.max(rawMax, minLapSec + 5),
    minCrossingSec: po.minCrossingSec ?? gateEff.minCrossingSec,
    beepOnCross: effMode !== "off",
    beepMode: effMode,
    rfSensitivityPct: resolveRfSensitivityPct(gateEff.rfSensitivityPct),
  };
}

/** Reports whether any timer currently has a non-`off` crossing beep mode configured. */
export function hasAnyBeepOnCrossConfigured(store: AppStore): boolean {
  const globalMode = resolveCrossingBeepMode(store.rules.beepMode, store.rules.beepOnCross);
  if (store.nodes.length === 0) return globalMode !== "off";
  for (const n of store.nodes) {
    const ovrMode = gateOverrideBeepMode(n.ruleOverrides);
    const eff = ovrMode !== undefined ? ovrMode : globalMode;
    if (eff !== "off") return true;
  }
  return false;
}

/** True when SlapRF hardware/simulator is using the AI crossing detector (1D-TCN confirmed within Enter/Exit thresholds). */
export function isAiDetectorActive(store: AppStore, hwModeOverride?: TimingHardwareMode): boolean {
  const hw = hwModeOverride ?? store.timingHardwareMode;
  if (!isSlapRFMode(hw)) return false;
  return store.mlStatus?.config?.detectorMode === "ai";
}
