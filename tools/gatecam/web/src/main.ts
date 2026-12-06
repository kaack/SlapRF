interface GateLine {
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  dirSign: number;
  bandHalfWidthNorm: number;
  locked: boolean;
}

interface CameraConfig {
  targetFps: number;
  shutterUs: number;
  zoomRatio?: number;
  focusMode?: string;
  focusLocked: boolean;
  motionModel: string;
  sensitivity: number;
  lookbackHalfMs: number;
  rollingShutterComp: boolean;
}

interface LinkConfig {
  slaprfUrl: string;
  basicAuth: string;
  gateFilter: number;
  pilotFilter: number;
  exposeLan: boolean;
}

interface CameraStatus {
  active: boolean;
  simulated?: boolean;
  frameWidth: number;
  frameHeight: number;
  actualFps: number;
  supportedFps: number[];
  shutterUs: number;
  exposureUs?: number;
  iso?: number;
  zoomRatio?: number;
  minZoomRatio?: number;
  focusMode?: string;
  focusDistDiopters?: number;
  focusLocked: boolean;
  ringCapacity: number;
  ringFilled: number;
  ringSpanMs: number;
  opencvVersion: string;
  lastError?: string;
}

interface SyncStatus {
  connected: boolean;
  slaprfUrl: string;
  clockLocked: boolean;
  clockOffsetUs: number;
  minRttUs: number;
  syncErrorBoundMs: number;
  lastError?: string;
  provenance?: {
    noiseFloorDbm?: number;
    enterThresholdDbm?: number;
    exitThresholdDbm?: number;
  };
  pilots?: Array<{ slotIndex: number; callsign: string; frequencyMhz: number; color?: string }>;
  gates?: Array<{ gateId: number; name: string; role: string }>;
  liveRssi?: Array<{ slotIndex: number; callsign: string; rssiDbm: number }>;
  lanUrls?: string[];
}

interface FrameObservation {
  index: number;
  frameWidth: number;
  frameHeight: number;
  hasBlob: boolean;
  onTrack: boolean;
  blobCx: number;
  blobCy: number;
  blobBoxX: number;
  blobBoxY: number;
  blobBoxW: number;
  blobBoxH: number;
  blobAreaPx: number;
  flowVx: number;
  flowVy: number;
  signedDistPx: number;
  frameTimestampUs: number;
  relToRfMs: number;
}

interface PassSummary {
  passId: number;
  createdAt: string;
  gateId: number;
  gateName: string;
  slotIndex: number;
  callsign: string;
  frequencyMhz: number;
  peakRssiDbm: number;
  holdMs: number;
  estimatedSpeedMph: number;
  status: "AUTO" | "MANUAL" | "NEEDS_MANUAL" | "EXCLUDED";
  confidence: number;
  rfTimestampUs: number;
  camTimestampUs?: number;
  crossingFrameIdx: number;
  frameCount: number;
  gateBiasMs?: number;
  gateBiasFrames?: number;
  spatialBiasCm?: number;
  lapNumber?: number;
  lapRfSec?: number;
  lapCamSec?: number;
  lapDeltaMs?: number;
}

interface PassRecord extends PassSummary {
  autoStatus: string;
  motionModel: string;
  gateSnapshot: GateLine;
  autoCrossingFrameIdx: number;
  autoFractionalFrame: number;
  manualFrameIdx?: number;
  rfNearestFrameIdx: number;
  framesPurged?: boolean;
  flowSpeedPxPerFr?: number;
  blobAreaPx?: number;
  rssiTrace?: Array<{ timestampUs: number; relMs: number; rssiDbm: number }>;
  frames: FrameObservation[];
}

interface SessionStats {
  totalPasses: number;
  validPasses: number;
  manualPasses: number;
  needsManualCount: number;
  excludedCount: number;
  meanBiasMs: number;
  stdBiasMs: number;
  p95AbsBiasMs: number;
  maxAbsBiasMs: number;
  meanBiasCm: number;
  lapCount: number;
  meanLapDeltaMs: number;
  stdLapDeltaMs: number;
  p95AbsLapDeltaMs: number;
  maxAbsLapDeltaMs: number;
  histogram: Array<{ label: string; minMs: number; maxMs: number; count: number }>;
  speedBuckets: Array<{ label: string; count: number; meanBiasMs: number; stdBiasMs: number }>;
}

interface AppState {
  version: string;
  gate: GateLine;
  camera: CameraConfig;
  link: LinkConfig;
  camInfo: CameraStatus;
  sync: SyncStatus;
  stats: SessionStats;
  passes: PassSummary[];
}

declare global {
  interface Window {
    GateCamAndroid?: {
      setPreviewVisible(visible: boolean): void;
      setPreviewBounds(leftCssPx: number, topCssPx: number, widthCssPx: number, heightCssPx: number, dpr: number): void;
    };
  }
}

/* Crisp 2px Geometric Stroke Icons (Matching SlapRF web/src/core/icons.ts) */
const svg = (body: string, size = 16): string =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" aria-hidden="true">${body}</svg>`;

const icons = {
  slaprf: (s = 22) =>
    svg(
      `<path d="M3.8 8V5.8A2 2 0 0 1 5.8 3.8H8" stroke="var(--text)"/><path d="M16 3.8h2.2a2 2 0 0 1 2 2V8" stroke="var(--text)"/><path d="M3.8 16v2.2a2 2 0 0 0 2 2H8" stroke="var(--text)"/><path d="M16 20.2h2.2a2 2 0 0 0 2-2V16" stroke="var(--text)"/><path d="M9.3 7.3a5.4 5.4 0 0 0 0 9.4" stroke="var(--text)"/><path d="M14.7 7.3a5.4 5.4 0 0 1 0 9.4" stroke="var(--text)"/><path d="M12 3.2v17.6" stroke="currentColor" stroke-width="2.2"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>`,
      s
    ),
  camera: (s = 18) =>
    svg(
      `<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3.2"/>`,
      s
    ),
  passes: (s = 18) =>
    svg(
      `<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M17 9h5M2 15h5M17 15h5"/>`,
      s
    ),
  chart: (s = 18) => svg(`<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>`, s),
  speeds: (s = 18) => svg(`<path d="M8 20V10M16 20V4M4 20h16"/>`, s),
  settings: (s = 18) =>
    svg(
      `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/>`,
      s
    ),
  lock: (s = 15) => svg(`<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>`, s),
  unlock: (s = 15) => svg(`<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1"/>`, s),
  flip: (s = 15) => svg(`<path d="m17 3 4 4-4 4"/><path d="M3 7h18"/><path d="m7 21-4-4 4-4"/><path d="M21 17H3"/>`, s),
  chevronLeft: (s = 16) => svg(`<path d="M15 6l-6 6 6 6"/>`, s),
  chevronRight: (s = 16) => svg(`<path d="M9 6l6 6-6 6"/>`, s),
  chevronDown: (s = 15) => svg(`<path d="m6 9 6 6 6-6"/>`, s),
  moreHorizontal: (s = 20) =>
    svg(
      `<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/>`,
      s
    ),
  radar: (s = 15) =>
    svg(
      `<path d="M5 12.85a11 11 0 0 1 14 0"/><path d="M8.5 16.4a6 6 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1.3" fill="currentColor" stroke="none"/><path d="M2 9.2a16 16 0 0 1 20 0"/>`,
      s
    ),
  play: (s = 14) => svg(`<path d="M7 4l13 8-13 8z"/>`, s),
  pause: (s = 14) => svg(`<path d="M9 5v14M15 5v14"/>`, s),
  pin: (s = 15) => svg(`<path d="M8 3h8"/><path d="M9 3v5l-3 3v2h12v-2l-3-3V3"/><path d="M12 13v8"/>`, s),
  reset: (s = 15) => svg(`<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>`, s),
  ban: (s = 15) => svg(`<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>`, s),
  check: (s = 15) => svg(`<path d="M20 6 9 17l-5-5"/>`, s),
  download: (s = 15) => svg(`<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>`, s),
  trash: (s = 15) => svg(`<path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>`, s),
  plus: (s = 15) => svg(`<path d="M12 5v14M5 12h14"/>`, s),
  moon: (s = 14) => svg(`<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>`, s),
  sun: (s = 14) =>
    svg(
      `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>`,
      s
    ),
};

const isNativeUnderlay = typeof window.GateCamAndroid !== "undefined";
if (isNativeUnderlay) {
  document.documentElement.classList.add("is-native-underlay");
  document.body.classList.add("is-native-underlay");
}

type RouteId = "live" | "passes" | "inspector" | "stats" | "speeds" | "settings";

let state: AppState | null = null;
let route: RouteId = "live";
let prevRouteBeforeInspect: "live" | "passes" | "stats" | "speeds" = "live";
let inspectPassId = 0;
let inspectPass: PassRecord | null = null;
let inspectFrameIdx = 0;
let showGateOverlay = true;
let showBlobOverlay = true;
let showMaskMode = false;
let timelineFullRange = false;
let slowPlayTimer: number | null = null;
let passFilter: "all" | "valid" | "review" = "all";
let dragHandle: "p1" | "p2" | null = null;
let previewPollTimer: number | null = null;
let tapFocusSpot: { x: number; y: number } | null = null;
let tapFocusTimer: number | null = null;
let settingsDraftLookback = 450;
let settingsDraftModel = "mog2";
let settingsDraftUrl = "";
let settingsDraftAuth = "";
let settingsDraftPilot = 0;
let settingsDraftSens = 16;
let settingsDraftRsComp = true;
let pilotDropdownOpen = false;
let moreDrawerOpen = false;
let discoverBusy = false;
let discoverNote = "";
let linkDebounceTimer: number | null = null;

function passListSignature(s: AppState | null): string {
  if (!s) return "";
  const p0 = s.passes[0];
  return `${s.passes.length}:${s.stats.validPasses}:${p0?.passId ?? 0}:${p0?.status ?? ""}:${p0?.gateBiasMs ?? 0}`;
}

async function applyLinkDraftNow(): Promise<void> {
  if (!state) return;
  const cleanUrl = settingsDraftUrl.trim();
  if (!cleanUrl) return;
  state = await apiJSON<AppState>("PUT", "/v1/gatecam/link", {
    slaprfUrl: cleanUrl,
    basicAuth: settingsDraftAuth,
    gateFilter: 0,
    pilotFilter: settingsDraftPilot,
    exposeLan: false,
  });
  patchTopBarLinkPill();
}

function scheduleApplyLinkDraft(): void {
  if (linkDebounceTimer !== null) {
    clearTimeout(linkDebounceTimer);
  }
  linkDebounceTimer = window.setTimeout(() => {
    linkDebounceTimer = null;
    void applyLinkDraftNow();
  }, 450);
}

function loadSettingsDraftFromState(): void {
  if (!state) return;
  settingsDraftLookback = state.camera.lookbackHalfMs || 450;
  settingsDraftModel = state.camera.motionModel || "mog2";
  settingsDraftUrl = state.link.slaprfUrl || "http://127.0.0.1:18090";
  settingsDraftAuth = state.link.basicAuth || "";
  settingsDraftPilot = state.link.pilotFilter || 0;
  settingsDraftSens = state.camera.sensitivity || 16;
  settingsDraftRsComp = Boolean(state.camera.rollingShutterComp);
}

const appRoot = document.getElementById("app")!;

function getTheme(): "dark" | "light" {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function setTheme(mode: "dark" | "light"): void {
  document.documentElement.dataset.theme = mode;
  try {
    localStorage.setItem("slaprf.gatecam.theme.v1", mode);
  } catch {
    // ignore storage errors
  }
  document.querySelectorAll<HTMLElement>("[data-theme-set]").forEach((btn) => {
    btn.classList.toggle("is-active", btn.getAttribute("data-theme-set") === mode);
  });
}

function esc(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtSigned(v: number | undefined | null, digits = 1, unit = "ms"): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return "--";
  const sign = v >= 0 ? "+" : "";
  return `${sign}${v.toFixed(digits)} ${unit}`;
}

async function apiJSON<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(txt || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

function syncRouteFromHash(): void {
  const h = window.location.hash || "#/";
  stopSlowPlay();
  pilotDropdownOpen = false;
  moreDrawerOpen = false;
  if (h.startsWith("#/pass/")) {
    const id = parseInt(h.slice("#/pass/".length), 10);
    if (id > 0) {
      if (route === "live" || route === "passes" || route === "stats" || route === "speeds") {
        prevRouteBeforeInspect = route;
      }
      route = "inspector";
      if (inspectPassId !== id) {
        inspectPassId = id;
        inspectPass = null;
        void loadPassDetail(id);
      }
      updateNativeUnderlayVisibility();
      render();
      return;
    }
  }
  if (h === "#/passes") {
    route = "passes";
  } else if (h === "#/stats") {
    route = "stats";
  } else if (h === "#/speeds") {
    route = "speeds";
  } else if (h === "#/settings") {
    route = "settings";
    discoverNote = "";
    loadSettingsDraftFromState();
  } else {
    route = "live";
  }
  updateNativeUnderlayVisibility();
  render();
}

async function loadPassDetail(passId: number): Promise<void> {
  try {
    const p = await apiJSON<PassRecord>("GET", `/v1/gatecam/passes/${passId}`);
    if (inspectPassId === passId) {
      inspectPass = p;
      inspectFrameIdx = p.crossingFrameIdx ?? 0;
      render();
    }
  } catch (err) {
    console.error("Failed to load pass detail:", err);
  }
}

function updateNativeUnderlayVisibility(): void {
  const isLive = route === "live";
  document.documentElement.classList.toggle("route-live", isLive);
  document.body.classList.toggle("route-live", isLive);
  if (window.GateCamAndroid) {
    window.GateCamAndroid.setPreviewVisible(isLive);
    if (isLive) {
      requestAnimationFrame(syncNativePreviewBounds);
    }
  }
  if (!isNativeUnderlay) {
    if (isLive && previewPollTimer === null) {
      previewPollTimer = window.setInterval(() => {
        const img = document.querySelector<HTMLImageElement>("[data-remote-preview]");
        if (img && route === "live") {
          img.src = `/v1/gatecam/preview.jpg?t=${Date.now()}`;
        }
      }, 180);
    } else if (!isLive && previewPollTimer !== null) {
      clearInterval(previewPollTimer);
      previewPollTimer = null;
    }
  }
}

function syncNativePreviewBounds(): void {
  if (!window.GateCamAndroid || route !== "live") return;
  const stage = document.querySelector<HTMLElement>(".viewfinder-stage");
  if (!stage) return;
  const r = stage.getBoundingClientRect();
  window.GateCamAndroid.setPreviewBounds(r.left, r.top, r.width, r.height, window.devicePixelRatio || 1);
}

window.addEventListener("resize", () => requestAnimationFrame(syncNativePreviewBounds));
window.addEventListener("hashchange", syncRouteFromHash);

window.addEventListener("keydown", (e) => {
  if (route !== "inspector" || !inspectPass) return;
  if (e.key === "ArrowLeft") {
    e.preventDefault();
    stepInspectorFrame(-1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    stepInspectorFrame(1);
  }
});

function stopSlowPlay(): void {
  if (slowPlayTimer !== null) {
    clearInterval(slowPlayTimer);
    slowPlayTimer = null;
  }
}

function toggleSlowPlay(): void {
  if (slowPlayTimer !== null) {
    stopSlowPlay();
    render();
    return;
  }
  slowPlayTimer = window.setInterval(() => {
    if (!inspectPass || inspectPass.frames.length === 0) {
      stopSlowPlay();
      return;
    }
    inspectFrameIdx = (inspectFrameIdx + 1) % inspectPass.frames.length;
    renderInspectorDynamicOnly();
  }, 110);
  render();
}

function stepInspectorFrame(delta: number): void {
  stopSlowPlay();
  if (!inspectPass || inspectPass.frames.length === 0) return;
  inspectFrameIdx = Math.max(0, Math.min(inspectPass.frames.length - 1, inspectFrameIdx + delta));
  renderInspectorDynamicOnly();
}

function currentFrameDims(): { w: number; h: number } {
  const w = state?.camInfo?.frameWidth || 640;
  const h = state?.camInfo?.frameHeight || 360;
  return { w, h };
}

function fmtCamHudTop(ci: CameraStatus, sync: SyncStatus): string {
  const parts: string[] = [`${Math.round(ci.actualFps)}fps`];
  if (ci.exposureUs && ci.exposureUs > 0 && ci.exposureUs <= 8000) {
    parts.push(`1/${Math.max(100, Math.round(1_000_000 / ci.exposureUs))}s`);
  }
  const rssi = sync.liveRssi ?? [];
  if (rssi.length > 0) {
    parts.push(`${rssi[0].callsign} ${rssi[0].rssiDbm.toFixed(0)}dBm`);
  } else if (ci.ringSpanMs > 0) {
    parts.push(`${(ci.ringSpanMs / 1000).toFixed(1)}s`);
  }
  return parts.join(" · ");
}

function gateGeometrySVG(g: GateLine, interactive: boolean, W = 640, H = 360): string {
  const x1 = g.p1x * W;
  const y1 = g.p1y * H;
  const x2 = g.p2x * W;
  const y2 = g.p2y * H;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const dir = g.dirSign < 0 ? -1 : 1;
  const nx = dir * (dy / len);
  const ny = -dir * (dx / len);
  const bandPx = (g.bandHalfWidthNorm || 0.18) * W;

  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const ax = mx + nx * 46;
  const ay = my + ny * 46;
  const wx1 = ax - nx * 10 + (dx / len) * 6;
  const wy1 = ay - ny * 10 + (dy / len) * 6;
  const wx2 = ax - nx * 10 - (dx / len) * 6;
  const wy2 = ay - ny * 10 - (dy / len) * 6;

  const volt = "#d4ff3a";
  const voltCorridor = "rgba(212, 255, 58, 0.24)";

  return `
    <!-- Corridor Bounds -->
    <line x1="${(x1 - nx * bandPx).toFixed(1)}" y1="${(y1 - ny * bandPx).toFixed(1)}"
          x2="${(x2 - nx * bandPx).toFixed(1)}" y2="${(y2 - ny * bandPx).toFixed(1)}"
          stroke="${voltCorridor}" stroke-width="1.25" stroke-dasharray="5 5" />
    <line x1="${(x1 + nx * bandPx).toFixed(1)}" y1="${(y1 + ny * bandPx).toFixed(1)}"
          x2="${(x2 + nx * bandPx).toFixed(1)}" y2="${(y2 + ny * bandPx).toFixed(1)}"
          stroke="${voltCorridor}" stroke-width="1.25" stroke-dasharray="5 5" />

    <!-- Start Gate Sightline -->
    <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"
          stroke="${volt}" stroke-width="2.2" />

    <!-- Flight Direction Vector -->
    <g data-flip-dir="1" style="cursor:${interactive ? "pointer" : "default"}">
      <line x1="${mx.toFixed(1)}" y1="${my.toFixed(1)}" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}"
            stroke="${volt}" stroke-width="2.2" />
      <polygon points="${ax.toFixed(1)},${ay.toFixed(1)} ${wx1.toFixed(1)},${wy1.toFixed(1)} ${wx2.toFixed(1)},${wy2.toFixed(1)}"
               fill="${volt}" />
      <circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="18" fill="transparent" />
    </g>

    ${
      interactive
        ? `
      <g data-handle="p1" style="cursor:${g.locked ? "default" : "grab"}">
        <circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="18" fill="rgba(11, 12, 15, 0.38)" stroke="${volt}" stroke-width="1.8" />
        <circle cx="${x1.toFixed(1)}" cy="${y1.toFixed(1)}" r="3.5" fill="${volt}" />
      </g>
      <g data-handle="p2" style="cursor:${g.locked ? "default" : "grab"}">
        <circle cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="18" fill="rgba(11, 12, 15, 0.38)" stroke="${volt}" stroke-width="1.8" />
        <circle cx="${x2.toFixed(1)}" cy="${y2.toFixed(1)}" r="3.5" fill="${volt}" />
      </g>
      ${
        tapFocusSpot
          ? `<rect x="${(tapFocusSpot.x * W - 18).toFixed(1)}" y="${(tapFocusSpot.y * H - 18).toFixed(1)}" width="36" height="36" rx="6"
                   fill="none" stroke="#34d399" stroke-width="2" />`
          : ""
      }`
        : ""
    }
  `;
}

function renderSidebar(): string {
  if (!state) return "";
  const theme = getTheme();
  const total = state.passes.length;
  const activeTab = route === "inspector" ? "passes" : route;

  return `
    <aside class="sidebar" aria-label="Main navigation">
      <div class="brand">
        <div class="brand-mark">${icons.slaprf(22)}</div>
        <div class="brand-copy">
          <span class="brand-name">SlapRF</span>
          <span class="brand-tag">GateCam</span>
        </div>
      </div>
      <div class="sidebar-nav-shell">
        <nav class="nav">
          <button type="button" class="nav-item ${activeTab === "live" ? "is-active" : ""}" data-nav="#/">
            ${icons.camera(20)}
            <span>Camera</span>
          </button>
          <button type="button" class="nav-item ${activeTab === "passes" ? "is-active" : ""}" data-nav="#/passes">
            ${icons.passes(20)}
            <span>Passes</span>
            ${total > 0 ? `<span class="nav-count">${total}</span>` : ""}
          </button>
          <button type="button" class="nav-item ${activeTab === "stats" ? "is-active" : ""}" data-nav="#/stats">
            ${icons.chart(20)}
            <span>Accuracy</span>
          </button>
          <button type="button" class="nav-item ${activeTab === "speeds" ? "is-active" : ""}" data-nav="#/speeds">
            ${icons.speeds(20)}
            <span>Speeds</span>
          </button>
          <button type="button" class="nav-item is-mobile-secondary ${activeTab === "settings" ? "is-active" : ""}" data-nav="#/settings">
            ${icons.settings(20)}
            <span>Settings</span>
          </button>
          <button type="button" class="nav-item mobile-more-tab-btn ${moreDrawerOpen || activeTab === "settings" ? "is-active" : ""}" data-act="toggle-more" aria-expanded="${moreDrawerOpen ? "true" : "false"}" aria-label="More options">
            ${icons.moreHorizontal(20)}
            <span>More</span>
          </button>
        </nav>
      </div>
      <div class="sidebar-footer">
        <span class="sidebar-theme-label">Theme</span>
        <div class="theme-toggler" role="group" aria-label="Color theme">
          <button type="button" class="theme-btn ${theme === "dark" ? "is-active" : ""}" data-theme-set="dark" title="Dark theme">
            ${icons.moon(14)}
          </button>
          <button type="button" class="theme-btn ${theme === "light" ? "is-active" : ""}" data-theme-set="light" title="Light theme">
            ${icons.sun(14)}
          </button>
        </div>
      </div>
    </aside>
  `;
}

function renderMoreDrawer(): string {
  if (!state) return "";
  const theme = getTheme();
  return `
    <div class="more-drawer-overlay" data-more-overlay ${moreDrawerOpen ? "" : "hidden"}>
      <div class="more-drawer-backdrop" data-act="close-more"></div>
      <div class="more-drawer-sheet" role="dialog" aria-label="More options">
        <button type="button" class="more-drawer-handle" data-act="close-more" aria-label="Close">
          <span class="more-drawer-grip"></span>
        </button>
        <div class="more-grid">
          <button type="button" class="more-tile ${route === "settings" ? "is-active" : ""}" data-nav="#/settings">
            ${icons.settings(22)}
            <span>Settings</span>
          </button>
          <a class="more-tile" href="/v1/gatecam/export.zip" download>
            ${icons.download(22)}
            <span>Export ZIP</span>
          </a>
          <button type="button" class="more-tile" data-act="clear-passes">
            ${icons.trash(22)}
            <span>Clear Passes</span>
          </button>
        </div>
        <div class="more-theme-bar">
          <span class="sidebar-theme-label">Appearance</span>
          <div class="theme-toggler" role="group" aria-label="Color theme">
            <button type="button" class="theme-btn ${theme === "dark" ? "is-active" : ""}" data-theme-set="dark">
              ${icons.moon(14)}<span>Dark</span>
            </button>
            <button type="button" class="theme-btn ${theme === "light" ? "is-active" : ""}" data-theme-set="light">
              ${icons.sun(14)}<span>Light</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function patchTopBarLinkPill(): void {
  if (!state) return;
  const sync = state.sync;
  const isUp = sync.connected && sync.clockLocked;
  const dotCls = isUp ? "is-up" : sync.connected ? "is-warn" : "";
  const linkSummary = isUp ? `±${sync.syncErrorBoundMs.toFixed(1)} ms` : sync.connected ? "Syncing" : "Offline";
  const pill = document.querySelector<HTMLElement>("[data-topbar-link-pill]");
  if (pill) {
    pill.classList.toggle("is-up", isUp);
    pill.title = sync.lastError || sync.slaprfUrl;
  }
  const dot = document.querySelector<HTMLElement>("[data-topbar-link-dot]");
  if (dot) {
    dot.className = `status-dot ${dotCls}`;
  }
  const txt = document.querySelector<HTMLElement>("[data-topbar-link-txt]");
  if (txt) {
    txt.textContent = linkSummary;
  }
}

function renderTopBar(): string {
  if (!state) return "";
  const sync = state.sync;
  const isUp = sync.connected && sync.clockLocked;
  const dotCls = isUp ? "is-up" : sync.connected ? "is-warn" : "";
  const linkSummary = isUp ? `±${sync.syncErrorBoundMs.toFixed(1)} ms` : sync.connected ? "Syncing" : "Offline";

  const backHash =
    prevRouteBeforeInspect === "passes"
      ? "#/passes"
      : prevRouteBeforeInspect === "stats"
        ? "#/stats"
        : prevRouteBeforeInspect === "speeds"
          ? "#/speeds"
          : "#/";

  let leftHtml = "";
  if (route === "inspector") {
    const titleTxt = inspectPass ? `#${inspectPass.passId} ${esc(inspectPass.callsign)}` : `Pass #${inspectPassId}`;
    leftHtml = `
      <button type="button" class="btn btn-sm" data-nav="${backHash}">
        ${icons.chevronLeft(15)}
        <span>Back</span>
      </button>
      <span class="topbar-title">${titleTxt}</span>
    `;
  } else {
    const pageTitle =
      route === "passes"
        ? "Passes"
        : route === "stats"
          ? "Accuracy"
          : route === "speeds"
            ? "Speeds"
            : route === "settings"
              ? "Settings"
              : "GateCam";
    leftHtml = `
      <div class="topbar-mobile-brand">
        <div class="brand-mark">${icons.slaprf(19)}</div>
      </div>
      <span class="topbar-title">${pageTitle}</span>
    `;
  }

  return `
    <header class="topbar">
      <div class="topbar-left">${leftHtml}</div>
      <div class="topbar-right">
        ${
          state.camInfo.simulated
            ? `<button type="button" class="btn btn-sm btn-armed" data-act="sim-pass">${icons.plus(14)}<span>Sim Pass</span></button>`
            : ""
        }
        <button type="button" class="pill ${isUp ? "is-up" : ""}" data-topbar-link-pill data-nav="#/settings" title="${esc(sync.lastError || sync.slaprfUrl)}">
          <span class="status-dot ${dotCls}" data-topbar-link-dot></span>
          <span class="mono" data-topbar-link-txt>${esc(linkSummary)}</span>
        </button>
      </div>
    </header>
  `;
}

function renderStatusBadge(status: PassSummary["status"], conf: number): string {
  if (status === "AUTO") return `<span class="badge auto">AUTO ${Math.round(conf * 100)}%</span>`;
  if (status === "MANUAL") return `<span class="badge manual">MANUAL</span>`;
  if (status === "EXCLUDED") return `<span class="badge excl">EXCLUDED</span>`;
  return `<span class="badge warn">REVIEW</span>`;
}

function renderPassCard(p: PassSummary): string {
  const subTxt =
    p.lapNumber && p.lapRfSec !== undefined
      ? `Lap ${p.lapNumber} · ${p.lapRfSec.toFixed(3)}s (${fmtSigned(p.lapDeltaMs, 2)})`
      : `Start Pass (arms Lap 1) · ${p.peakRssiDbm.toFixed(0)} dBm`;
  const rightBias =
    p.status === "NEEDS_MANUAL" ? `<span class="pass-bias" style="color:var(--text-3);">No drone</span>` : `<span class="pass-bias">${fmtSigned(p.gateBiasMs, 2)}</span>`;
  return `
    <div class="pass-card" data-open-pass="${p.passId}">
      <img class="pass-thumb" src="/v1/gatecam/passes/${p.passId}/thumb.jpg" alt="Pass ${p.passId}" loading="lazy" />
      <div class="pass-meta">
        <div class="pass-callsign">
          <span>#${p.passId} ${esc(p.callsign)}</span>
        </div>
        <div class="pass-sub mono">${subTxt}</div>
      </div>
      <div class="pass-right">
        ${rightBias}
        ${renderStatusBadge(p.status, p.confidence)}
      </div>
      <button type="button" class="pass-del-btn" data-delete-pass="${p.passId}" title="Delete pass #${p.passId}" aria-label="Delete pass #${p.passId}">
        ${icons.trash(14)}
      </button>
    </div>
  `;
}

function renderLiveView(): string {
  if (!state) return "";
  const g = state.gate;
  const cam = state.camera;
  const ci = state.camInfo;
  const { w: fw, h: fh } = currentFrameDims();
  const st = state.stats;

  const minZoom = ci.minZoomRatio ?? 1.0;
  const curZoom = ci.zoomRatio ?? cam.zoomRatio ?? 1.0;
  const hasUltraWide = minZoom > 0.3 && minZoom < 0.9;
  const isUltra = hasUltraWide && curZoom < 0.85;
  const curFocusMode = ci.focusMode || cam.focusMode || "gate";
  const supFps = ci.supportedFps && ci.supportedFps.length > 0 ? ci.supportedFps : [60, 120];
  const isHighSpeed = cam.targetFps >= 120 && supFps.includes(120);

  return `
    <div class="live-layout">
      <div class="cam-pane">
        <div class="viewfinder-frame">
          <div class="viewfinder-stage" id="live-stage" style="aspect-ratio:${fw} / ${fh}">
            ${!isNativeUnderlay ? `<img class="preview-img" data-remote-preview src="/v1/gatecam/preview.jpg?t=${Date.now()}" alt="Start gate preview" />` : ""}
            <svg class="gate-svg" id="live-gate-svg" viewBox="0 0 ${fw} ${fh}" preserveAspectRatio="none">
              ${gateGeometrySVG(g, true, fw, fh)}
            </svg>
            <div class="vf-hud-top">
              <span class="vf-chip mono" data-hud-ring>${esc(fmtCamHudTop(ci, state.sync))}</span>
              <div class="vf-actions">
                ${
                  hasUltraWide && !isHighSpeed
                    ? `<button type="button" class="vf-btn mono" data-zoom="${isUltra ? "1.0" : minZoom.toFixed(2)}" title="Toggle Ultra-Wide / 1x">${isUltra ? "0.5x" : "1x"}</button>`
                    : ""
                }
                <button type="button" class="vf-btn" data-act="flip-dir" title="Flip flight direction">
                  ${icons.flip(13)}
                </button>
                <button type="button" class="vf-btn ${g.locked ? "is-locked" : ""}" data-act="toggle-lock" title="Lock gate sightline">
                  ${g.locked ? icons.lock(13) : icons.unlock(13)}
                  <span>Line</span>
                </button>
              </div>
            </div>
            <div class="vf-hud-bottom">
              <div class="vf-seg" role="group" aria-label="Focus distance">
                <button type="button" class="${curFocusMode === "gate" ? "is-active" : ""}" data-focus-val="gate">3m</button>
                <button type="button" class="${curFocusMode === "near" ? "is-active" : ""}" data-focus-val="near">1m</button>
                <button type="button" class="${curFocusMode === "inf" ? "is-active" : ""}" data-focus-val="inf">∞</button>
                ${curFocusMode === "tap" ? `<button type="button" class="is-active" data-act="lock-af">Spot</button>` : ""}
              </div>
              <div class="vf-seg mono" role="group" aria-label="Capture frame rate">
                <button type="button" class="${cam.targetFps === 60 ? "is-active" : ""}" data-fps="60">60</button>
                ${supFps.includes(120) ? `<button type="button" class="${cam.targetFps === 120 ? "is-active" : ""}" data-fps="120">120</button>` : ""}
                ${supFps.includes(240) ? `<button type="button" class="${cam.targetFps === 240 ? "is-active" : ""}" data-fps="240">240</button>` : ""}
              </div>
            </div>
          </div>
        </div>

        ${
          !isHighSpeed
            ? `<div class="cam-toolbar">
                 <div class="cam-toolbar-row">
                   <span class="ctrl-label">Shutter</span>
                   <div class="segmented mono" role="group" aria-label="Shutter speed">
                     <button type="button" class="${cam.shutterUs === 0 ? "is-active" : ""}" data-shutter-val="0">Auto</button>
                     <button type="button" class="${cam.shutterUs === 1000 ? "is-active" : ""}" data-shutter-val="1000">1/1000</button>
                     <button type="button" class="${cam.shutterUs === 500 ? "is-active" : ""}" data-shutter-val="500">1/2000</button>
                     <button type="button" class="${cam.shutterUs === 250 ? "is-active" : ""}" data-shutter-val="250">1/4000</button>
                   </div>
                 </div>
               </div>`
            : ""
        }
      </div>

      <aside class="feed-pane">
        <div class="stat-row">
          <div class="stat">
            <div class="stat-label">Start Bias</div>
            <div class="stat-value">${st.validPasses > 0 ? fmtSigned(st.meanBiasMs, 2) : "--"}</div>
            <div class="stat-sub">${st.validPasses > 0 ? fmtSigned(st.meanBiasCm, 1, "cm") : "RF vs camera"}</div>
          </div>
          <div class="stat">
            <div class="stat-label">Pass Jitter</div>
            <div class="stat-value">${st.validPasses > 1 ? `±${st.stdBiasMs.toFixed(2)} ms` : "--"}</div>
            <div class="stat-sub">P95 ${st.validPasses > 0 ? `${st.p95AbsBiasMs.toFixed(1)} ms` : "--"}</div>
          </div>
          <div class="stat">
            <div class="stat-label">Lap Error</div>
            <div class="stat-value">${st.lapCount > 1 ? `±${st.stdLapDeltaMs.toFixed(2)} ms` : "--"}</div>
            <div class="stat-sub">${st.lapCount} lap${st.lapCount === 1 ? "" : "s"}</div>
          </div>
        </div>

        <div class="feed-card">
          <div class="feed-head">
            <span class="feed-title">Start Gate Passes</span>
            <span class="badge">${st.validPasses} valid / ${st.totalPasses}</span>
          </div>
          <div class="pass-list">
            ${
              state.passes.length === 0
                ? `<div class="empty-state">
                     Align the Volt line with the Start Gate posts. Tap anywhere on the video to spot-lock focus.
                   </div>`
                : state.passes.map(renderPassCard).join("")
            }
          </div>
        </div>
      </aside>
    </div>
  `;
}

function renderPassesView(): string {
  if (!state) return "";
  const filtered = state.passes.filter((p) => {
    if (passFilter === "valid") return p.status === "AUTO" || p.status === "MANUAL";
    if (passFilter === "review") return p.status === "NEEDS_MANUAL";
    return true;
  });

  return `
    <div class="page-fit">
      <div class="page-fit-inner">
        <div class="report-header">
          <div class="segmented" role="group" aria-label="Pass filter">
            <button type="button" class="${passFilter === "all" ? "is-active" : ""}" data-pass-filter="all">All (${state.passes.length})</button>
            <button type="button" class="${passFilter === "valid" ? "is-active" : ""}" data-pass-filter="valid">Valid (${state.stats.validPasses})</button>
            <button type="button" class="${passFilter === "review" ? "is-active" : ""}" data-pass-filter="review">Review (${state.stats.needsManualCount})</button>
          </div>
          ${
            state.passes.length > 0
              ? `<button type="button" class="btn btn-sm btn-danger" data-act="clear-passes">${icons.trash(14)}<span>Clear</span></button>`
              : ""
          }
        </div>

        <div class="feed-card">
          <div class="pass-list">
            ${
              filtered.length === 0
                ? `<div class="empty-state">No Start Gate passes match this filter yet.</div>`
                : filtered.map(renderPassCard).join("")
            }
          </div>
        </div>
      </div>
    </div>
  `;
}

interface TimelineScale {
  W: number;
  H: number;
  padL: number;
  padR: number;
  padT: number;
  padB: number;
  plotW: number;
  plotH: number;
  minRel: number;
  maxRel: number;
  clipMinMs: number;
  clipMaxMs: number;
  minDbm: number;
  maxDbm: number;
  enterDbm: number | null;
  maxAbsDistPx: number;
  xOfMs: (ms: number) => number;
  yOfDbm: (dbm: number) => number;
  yOfDistPx: (distPx: number) => number;
}

function computeTimelineScale(p: PassRecord): TimelineScale {
  const W = 600;
  const H = 148;
  const padL = 40;
  const padR = 14;
  const padT = 16;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const frames = p.frames ?? [];
  const trace = p.rssiTrace ?? [];
  const clipMinMs = frames.length > 0 ? frames[0].relToRfMs : -300;
  const clipMaxMs = frames.length > 0 ? frames[frames.length - 1].relToRfMs : 300;
  const traceMinMs = trace.length > 0 ? trace[0].relMs : clipMinMs;
  const traceMaxMs = trace.length > 0 ? trace[trace.length - 1].relMs : clipMaxMs;

  let minRel = Math.min(clipMinMs, traceMinMs, -200);
  let maxRel = Math.max(clipMaxMs, traceMaxMs, 200);
  if (!timelineFullRange && trace.length > 6) {
    // Auto-bound X to the active RF bell curve + 100% of the video clip so neither is squashed by flat room tail
    const rawMinDbm = Math.min(...trace.map((s) => s.rssiDbm));
    const rawMaxDbm = Math.max(...trace.map((s) => s.rssiDbm));
    const activeFloor = rawMinDbm + Math.max(2.0, (rawMaxDbm - rawMinDbm) * 0.16);
    let activeRfMin = 0;
    let activeRfMax = 0;
    for (const s of trace) {
      if (s.rssiDbm >= activeFloor) {
        if (s.relMs < activeRfMin) activeRfMin = s.relMs;
        if (s.relMs > activeRfMax) activeRfMax = s.relMs;
      }
    }
    const lowerFloor = Math.min(clipMinMs - 40, traceMinMs, -200);
    const upperCeil = Math.max(clipMaxMs + 40, traceMaxMs, 200);
    minRel = Math.max(lowerFloor, Math.min(clipMinMs - 60, activeRfMin - 180, -350));
    maxRel = Math.min(upperCeil, Math.max(clipMaxMs + 60, activeRfMax + 180, 350));
  }
  const spanMs = Math.max(20, maxRel - minRel);

  const rawEnter = state?.sync?.provenance?.enterThresholdDbm;
  const enterDbm = typeof rawEnter === "number" && rawEnter > -115 && rawEnter < 0 ? rawEnter : null;

  const dbmVals: number[] = [];
  for (const s of trace) {
    if (s.rssiDbm > -118 && s.rssiDbm < 0) dbmVals.push(s.rssiDbm);
  }
  if (p.peakRssiDbm > -118 && p.peakRssiDbm < 0) dbmVals.push(p.peakRssiDbm);
  if (enterDbm !== null) dbmVals.push(enterDbm);

  let minDbm = -96;
  let maxDbm = -44;
  if (dbmVals.length > 0) {
    minDbm = Math.floor(Math.min(...dbmVals) - 3);
    maxDbm = Math.ceil(Math.max(...dbmVals) + 3);
    if (maxDbm - minDbm < 14) {
      const mid = 0.5 * (minDbm + maxDbm);
      minDbm = Math.floor(mid - 7);
      maxDbm = Math.ceil(mid + 7);
    }
    minDbm = Math.max(-116, minDbm);
    maxDbm = Math.min(-10, maxDbm);
  }
  const spanDbm = Math.max(1, maxDbm - minDbm);

  let maxAbsDistPx = 45;
  for (const f of frames) {
    if (f.onTrack) {
      const a = Math.abs(f.signedDistPx);
      if (a > maxAbsDistPx) maxAbsDistPx = a;
    }
  }

  const xOfMs = (ms: number) => padL + ((ms - minRel) / spanMs) * plotW;
  const yOfDbm = (dbm: number) => {
    const clamped = Math.max(minDbm, Math.min(maxDbm, dbm));
    return padT + ((maxDbm - clamped) / spanDbm) * plotH;
  };
  const yOfDistPx = (distPx: number) => {
    const norm = Math.max(-1, Math.min(1, distPx / maxAbsDistPx));
    return padT + plotH * 0.5 - norm * (plotH * 0.4);
  };

  return {
    W,
    H,
    padL,
    padR,
    padT,
    padB,
    plotW,
    plotH,
    minRel,
    maxRel,
    clipMinMs,
    clipMaxMs,
    minDbm,
    maxDbm,
    enterDbm,
    maxAbsDistPx,
    xOfMs,
    yOfDbm,
    yOfDistPx,
  };
}

function interpRssiAtMs(trace: PassRecord["rssiTrace"], relMs: number): number | null {
  if (!trace || trace.length === 0) return null;
  if (relMs <= trace[0].relMs) return trace[0].rssiDbm;
  const last = trace[trace.length - 1];
  if (relMs >= last.relMs) return last.rssiDbm;
  for (let i = 0; i < trace.length - 1; i++) {
    const a = trace[i];
    const b = trace[i + 1];
    if (relMs >= a.relMs && relMs <= b.relMs) {
      const dt = b.relMs - a.relMs;
      if (dt <= 0.001) return a.rssiDbm;
      const t = (relMs - a.relMs) / dt;
      return a.rssiDbm + t * (b.rssiDbm - a.rssiDbm);
    }
  }
  return last.rssiDbm;
}

function fmtTimelineTick(ms: number, totalSpanMs: number): string {
  if (Math.abs(ms) < 0.5) return "0 ms (RF)";
  if (totalSpanMs >= 1800) {
    return `${ms > 0 ? "+" : ""}${(ms / 1000).toFixed(1)}s`;
  }
  return `${ms > 0 ? "+" : ""}${Math.round(ms)} ms`;
}

function fmtTimelineReadout(p: PassRecord, f: FrameObservation | undefined): string {
  const curMs = f?.relToRfMs ?? 0;
  const rfDbm = interpRssiAtMs(p.rssiTrace, curMs);
  const rfPart = rfDbm !== null ? ` · RF ${rfDbm.toFixed(1)} dBm` : "";
  return `t ${fmtSigned(curMs, 1)}${rfPart}`;
}

function renderInspectorTimelineSVG(p: PassRecord, curIdx: number): string {
  const frames = p.frames;
  if (!frames || frames.length === 0) return "";
  const sc = computeTimelineScale(p);
  const { W, H, padL, padR, padT, plotW, plotH, minRel, maxRel, clipMinMs, clipMaxMs, minDbm, maxDbm, enterDbm } = sc;
  const botY = padT + plotH;
  const midY = padT + plotH * 0.5;
  const midDbm = Math.round(0.5 * (minDbm + maxDbm));

  const trace = p.rssiTrace ?? [];
  let rssiPath = "";
  let rssiArea = "";
  let peakSample: { relMs: number; rssiDbm: number } | null = null;
  trace.forEach((s, idx) => {
    const x = sc.xOfMs(s.relMs);
    const y = sc.yOfDbm(s.rssiDbm);
    rssiPath += `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)} `;
    if (!peakSample || s.rssiDbm > peakSample.rssiDbm) {
      peakSample = s;
    }
  });
  if (trace.length > 1) {
    const x0 = sc.xOfMs(trace[0].relMs).toFixed(1);
    const xN = sc.xOfMs(trace[trace.length - 1].relMs).toFixed(1);
    rssiArea = `${rssiPath}L${xN},${botY.toFixed(1)} L${x0},${botY.toFixed(1)} Z`;
  }

  let distPath = "";
  let firstTrackPt: { x: number; y: number } | null = null;
  let lastTrackPt: { x: number; y: number } | null = null;
  for (const f of frames) {
    if (!f.onTrack) continue;
    const x = sc.xOfMs(f.relToRfMs);
    const y = sc.yOfDistPx(f.signedDistPx);
    distPath += `${firstTrackPt === null ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)} `;
    if (firstTrackPt === null) firstTrackPt = { x, y };
    lastTrackPt = { x, y };
  }

  const xClip0 = Math.max(padL, Math.min(padL + plotW, sc.xOfMs(clipMinMs)));
  const xClip1 = Math.max(padL, Math.min(padL + plotW, sc.xOfMs(clipMaxMs)));
  const clipW = Math.max(2, xClip1 - xClip0);

  const xRF = sc.xOfMs(0);
  const camRelMs = p.camTimestampUs ? (p.camTimestampUs - p.rfTimestampUs) / 1000.0 : null;
  const xCam = camRelMs !== null ? sc.xOfMs(camRelMs) : null;

  const curFrame = frames[curIdx];
  const curRel = curFrame?.relToRfMs ?? 0;
  const xCur = Math.max(padL, Math.min(padL + plotW, sc.xOfMs(curRel)));
  const curDbm = interpRssiAtMs(trace, curRel);
  const yCurRf = curDbm !== null ? sc.yOfDbm(curDbm) : midY;
  const curHasTrack = Boolean(curFrame && curFrame.onTrack);
  const yCurCam = curHasTrack && curFrame ? sc.yOfDistPx(curFrame.signedDistPx) : midY;

  const spanMs = maxRel - minRel;
  const q1Ms = minRel * 0.5;
  const q3Ms = maxRel * 0.5;

  return `
    <svg class="timeline-svg" id="inspector-timeline" viewBox="0 0 ${W} ${H}">
      <defs>
        <linearGradient id="tl-rf-grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#fbbf24" stop-opacity="0.24" />
          <stop offset="100%" stop-color="#fbbf24" stop-opacity="0.02" />
        </linearGradient>
        <clipPath id="tl-plot-clip">
          <rect x="${padL}" y="${padT - 2}" width="${plotW}" height="${plotH + 4}" />
        </clipPath>
      </defs>

      <!-- Shaded high-speed video clip window inside wider RF pass -->
      <rect x="${xClip0.toFixed(1)}" y="${padT}" width="${clipW.toFixed(1)}" height="${plotH}"
            fill="rgba(52, 211, 153, 0.07)" />
      <line x1="${xClip0.toFixed(1)}" y1="${padT}" x2="${xClip0.toFixed(1)}" y2="${botY}"
            stroke="rgba(52, 211, 153, 0.28)" stroke-dasharray="2 3" />
      <line x1="${xClip1.toFixed(1)}" y1="${padT}" x2="${xClip1.toFixed(1)}" y2="${botY}"
            stroke="rgba(52, 211, 153, 0.28)" stroke-dasharray="2 3" />

      <!-- Y-axis gridlines & dBm labels -->
      <line x1="${padL}" y1="${padT}" x2="${W - padR}" y2="${padT}" stroke="rgba(163, 168, 179, 0.14)" />
      <line x1="${padL}" y1="${midY.toFixed(1)}" x2="${W - padR}" y2="${midY.toFixed(1)}"
            stroke="rgba(163, 168, 179, 0.18)" stroke-dasharray="3 4" />
      <line x1="${padL}" y1="${botY}" x2="${W - padR}" y2="${botY}" stroke="rgba(163, 168, 179, 0.24)" />

      <text x="${padL - 5}" y="${padT + 4}" text-anchor="end" fill="var(--text-3)" font-size="9.5" font-family="monospace">${maxDbm}</text>
      <text x="${padL - 5}" y="${(midY + 3).toFixed(1)}" text-anchor="end" fill="var(--text-3)" font-size="9.5" font-family="monospace">${midDbm}</text>
      <text x="${padL - 5}" y="${botY}" text-anchor="end" fill="var(--text-3)" font-size="9.5" font-family="monospace">${minDbm}</text>

      ${
        enterDbm !== null && enterDbm >= minDbm && enterDbm <= maxDbm
          ? `<line x1="${padL}" y1="${sc.yOfDbm(enterDbm).toFixed(1)}" x2="${W - padR}" y2="${sc.yOfDbm(enterDbm).toFixed(1)}"
                   stroke="rgba(251, 191, 36, 0.45)" stroke-width="1" stroke-dasharray="4 3" />
             <text x="${W - padR - 2}" y="${Math.max(padT + 9, sc.yOfDbm(enterDbm) - 3).toFixed(1)}"
                   text-anchor="end" fill="var(--warn)" font-size="9" font-family="monospace" opacity="0.85">Enter ${enterDbm.toFixed(0)} dBm</text>`
          : ""
      }

      <g clip-path="url(#tl-plot-clip)">
        <!-- Full RF RSSI envelope + crest dot -->
        ${rssiArea ? `<path d="${rssiArea}" fill="url(#tl-rf-grad)" />` : ""}
        ${rssiPath ? `<path d="${rssiPath.trim()}" fill="none" stroke="var(--warn)" stroke-width="2" stroke-linejoin="round" />` : ""}
        ${
          peakSample !== null
            ? `<circle cx="${sc.xOfMs((peakSample as { relMs: number }).relMs).toFixed(1)}" cy="${sc.yOfDbm((peakSample as { rssiDbm: number }).rssiDbm).toFixed(1)}"
                       r="3" fill="var(--warn)" />`
            : ""
        }

        <!-- Continuous entry-to-exit optical drone trajectory across gate plane -->
        ${distPath ? `<path d="${distPath.trim()}" fill="none" stroke="var(--good)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />` : ""}
        ${firstTrackPt ? `<circle cx="${firstTrackPt.x.toFixed(1)}" cy="${firstTrackPt.y.toFixed(1)}" r="2.4" fill="var(--good)" opacity="0.85" />` : ""}
        ${lastTrackPt ? `<circle cx="${lastTrackPt.x.toFixed(1)}" cy="${lastTrackPt.y.toFixed(1)}" r="2.4" fill="var(--good)" opacity="0.85" />` : ""}
      </g>

      <!-- RF & Camera crossing markers -->
      <line x1="${xRF.toFixed(1)}" y1="${padT}" x2="${xRF.toFixed(1)}" y2="${botY}" stroke="var(--warn)" stroke-width="1.6" stroke-dasharray="3 2" />
      <text x="${(xRF + 4).toFixed(1)}" y="${padT - 4}" fill="var(--warn)" font-size="9.5" font-weight="600" font-family="monospace">RF</text>

      ${
        xCam !== null
          ? `<line x1="${xCam.toFixed(1)}" y1="${padT}" x2="${xCam.toFixed(1)}" y2="${botY}" stroke="var(--good)" stroke-width="1.6" />
             <text x="${Math.max(padL + 2, xCam - 24).toFixed(1)}" y="${padT - 4}" fill="var(--good)" font-size="9.5" font-weight="600" font-family="monospace">CAM</text>`
          : ""
      }

      <!-- X-axis duration ticks -->
      <text x="${padL}" y="${H - 5}" text-anchor="start" fill="var(--text-3)" font-size="9.5" font-family="monospace">${fmtTimelineTick(minRel, spanMs)}</text>
      ${
        spanMs >= 1600
          ? `<text x="${sc.xOfMs(q1Ms).toFixed(1)}" y="${H - 5}" text-anchor="middle" fill="var(--text-3)" font-size="9.5" font-family="monospace">${fmtTimelineTick(q1Ms, spanMs)}</text>
             <text x="${sc.xOfMs(q3Ms).toFixed(1)}" y="${H - 5}" text-anchor="middle" fill="var(--text-3)" font-size="9.5" font-family="monospace">${fmtTimelineTick(q3Ms, spanMs)}</text>`
          : ""
      }
      <text x="${xRF.toFixed(1)}" y="${H - 5}" text-anchor="middle" fill="var(--text-2)" font-size="9.5" font-family="monospace">0 ms</text>
      <text x="${W - padR}" y="${H - 5}" text-anchor="end" fill="var(--text-3)" font-size="9.5" font-family="monospace">${fmtTimelineTick(maxRel, spanMs)}</text>

      <!-- Synchronized live playhead & signal followers -->
      <line id="tl-playhead" x1="${xCur.toFixed(1)}" y1="${padT}" x2="${xCur.toFixed(1)}" y2="${botY}" stroke="var(--text)" stroke-width="1.8" />
      <circle id="tl-rf-dot" cx="${xCur.toFixed(1)}" cy="${yCurRf.toFixed(1)}" r="3.6"
              fill="var(--warn)" stroke="var(--surface)" stroke-width="1.4"
              visibility="${curDbm !== null ? "visible" : "hidden"}" />
      <circle id="tl-cam-dot" cx="${xCur.toFixed(1)}" cy="${yCurCam.toFixed(1)}" r="3.6"
              fill="var(--good)" stroke="var(--surface)" stroke-width="1.4"
              visibility="${curHasTrack ? "visible" : "hidden"}" />
    </svg>
  `;
}

function renderInspectorFrameOverlaySVG(p: PassRecord, f: FrameObservation | undefined): string {
  const W = f?.frameWidth || state?.camInfo?.frameWidth || 640;
  const H = f?.frameHeight || state?.camInfo?.frameHeight || 360;
  let out = showGateOverlay ? gateGeometrySVG(p.gateSnapshot, false, W, H) : "";
  const hasAnyTrack = (p.frames ?? []).some((tf) => tf.onTrack);
  if (showBlobOverlay) {
    // Draw smooth full-frame flight trajectory trail across all tracked frames
    let trailPts = "";
    let trailCount = 0;
    for (const tf of p.frames ?? []) {
      if (!tf.onTrack) continue;
      trailPts += `${(tf.blobCx * W).toFixed(1)},${(tf.blobCy * H).toFixed(1)} `;
      trailCount++;
    }
    if (trailCount >= 2) {
      out += `<polyline fill="none" stroke="rgba(52, 211, 153, 0.55)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${trailPts.trim()}" />`;
    }
    // Only draw drone tracking box on verified trajectory frames (or raw foreground candidates in Mask debug view)
    if (f && f.hasBlob && (f.onTrack || showMaskMode)) {
      const cx = f.blobCx * W;
      const cy = f.blobCy * H;
      const bx = f.blobBoxX * W;
      const by = f.blobBoxY * H;
      const bw = Math.max(12, f.blobBoxW * W);
      const bh = Math.max(12, f.blobBoxH * H);
      const color = f.onTrack ? "#34d399" : "#a3a8b3";
      out += `
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}"
              rx="3" fill="none" stroke="${color}" stroke-width="2" />
        <line x1="${(cx - 8).toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(cx + 8).toFixed(1)}" y2="${cy.toFixed(1)}"
              stroke="#d4ff3a" stroke-width="2" />
        <line x1="${cx.toFixed(1)}" y1="${(cy - 8).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(cy + 8).toFixed(1)}"
              stroke="#d4ff3a" stroke-width="2" />
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.2" fill="#d4ff3a" />
      `;
    }
  }
  if (!hasAnyTrack && p.status === "NEEDS_MANUAL") {
    out += `
      <rect x="12" y="12" width="232" height="24" rx="6" fill="rgba(15, 17, 21, 0.78)" stroke="rgba(251, 191, 36, 0.45)" />
      <text x="22" y="28" fill="#fbbf24" font-size="11.5" font-weight="600" font-family="system-ui, sans-serif">No drone crossing detected in frame</text>
    `;
  }
  return out;
}

function renderInspectorView(): string {
  if (!inspectPass) {
    return `<div class="page-scroll"><div class="empty-state">Decoding pass #${inspectPassId} frames...</div></div>`;
  }
  const p = inspectPass;
  const frames = p.frames ?? [];
  const f = frames[inspectFrameIdx];
  const frameSrc =
    frames.length > 0 && !p.framesPurged
      ? `/v1/gatecam/passes/${p.passId}/frames/${inspectFrameIdx}.jpg${showMaskMode ? "?mask=1" : ""}`
      : `/v1/gatecam/passes/${p.passId}/thumb.jpg`;

  const allIds = (state?.passes ?? []).map((x) => x.passId);
  const posInList = allIds.indexOf(p.passId);
  const newerId = posInList > 0 ? allIds[posInList - 1] : 0;
  const olderId = posInList >= 0 && posInList < allIds.length - 1 ? allIds[posInList + 1] : 0;
  const fw = f?.frameWidth || 640;
  const fh = f?.frameHeight || 360;

  return `
    <div class="inspector-layout">
      <div class="inspector-main">
        <div class="inspector-bar">
          <div style="display:flex;align-items:center;gap:8px;">
            ${renderStatusBadge(p.status, p.confidence)}
            <span id="insp-frame-label" class="mono" style="font-size:12px;color:var(--text-2);">
              Fr ${inspectFrameIdx + 1}/${frames.length} · ${f ? fmtSigned(f.relToRfMs, 2) : "--"} vs RF
            </span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <div class="segmented" role="group" aria-label="Overlay layers">
              <button type="button" class="${showGateOverlay ? "is-active" : ""}" data-insp-toggle="gate">Gate</button>
              <button type="button" class="${showBlobOverlay ? "is-active" : ""}" data-insp-toggle="blob">Drone</button>
              <button type="button" class="${showMaskMode ? "is-active" : ""}" data-insp-toggle="mask">Mask</button>
            </div>
            <button type="button" class="btn btn-sm btn-icon" ${olderId ? `data-nav="#/pass/${olderId}"` : "disabled"} title="Older pass">
              ${icons.chevronLeft(15)}
            </button>
            <button type="button" class="btn btn-sm btn-icon" ${newerId ? `data-nav="#/pass/${newerId}"` : "disabled"} title="Newer pass">
              ${icons.chevronRight(15)}
            </button>
          </div>
        </div>

        <div class="inspector-frame-box">
          <div class="inspector-stage" style="aspect-ratio:${fw} / ${fh}">
            ${
              frames.length > 0
                ? `<img id="insp-img" class="preview-img" src="${frameSrc}" alt="Frame ${inspectFrameIdx}" />
                   <svg id="insp-svg" class="gate-svg" viewBox="0 0 ${fw} ${fh}" preserveAspectRatio="none">
                     ${renderInspectorFrameOverlaySVG(p, f)}
                   </svg>`
                : `<div class="empty-state" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:16px;text-align:center;">
                     No camera frames captured for this pass. Keep SlapRF GateCam open on screen while flying.
                   </div>`
            }
          </div>
        </div>

        <div class="timeline-card">
          <div class="timeline-head">
            <div class="timeline-legend">
              <span class="tl-key"><i class="tl-swatch is-rf"></i>RF (dBm)</span>
              <span class="tl-key"><i class="tl-swatch is-cam"></i>Cam Track</span>
              <span class="tl-key"><i class="tl-swatch is-clip"></i>Video Clip</span>
            </div>
            <div style="display:inline-flex;align-items:center;gap:8px;">
              <span id="tl-readout" class="timeline-readout mono">${fmtTimelineReadout(p, f)}</span>
              <button type="button" class="btn btn-sm mono" style="height:22px;padding:0 7px;font-size:10.5px;" data-insp-toggle="range" title="Toggle Pass Zoom / Full 5s Window">${timelineFullRange ? "Fit Pass" : "Full 5s"}</button>
            </div>
          </div>
          ${renderInspectorTimelineSVG(p, inspectFrameIdx)}
          <div class="scrubber-bar">
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-sm mono" data-insp-jump="${p.crossingFrameIdx}">@Cam #${p.crossingFrameIdx + 1}</button>
              <button type="button" class="btn btn-sm" data-insp-step="-1">${icons.chevronLeft(14)}<span>-1</span></button>
              <button type="button" class="btn btn-sm ${slowPlayTimer !== null ? "btn-armed" : ""}" data-act="slow-play">
                ${slowPlayTimer !== null ? icons.pause(13) : icons.play(13)}
                <span>${slowPlayTimer !== null ? "Pause" : "0.1x"}</span>
              </button>
              <button type="button" class="btn btn-sm" data-insp-step="1"><span>+1</span>${icons.chevronRight(14)}</button>
              <button type="button" class="btn btn-sm mono" data-insp-jump="${p.rfNearestFrameIdx}">@RF #${p.rfNearestFrameIdx + 1}</button>
            </div>
          </div>
        </div>
      </div>

      <aside class="inspector-side">
        <div class="card">
          <div class="card-head"><h2>Start Gate Timing</h2></div>
          <div class="kv-list">
            <div class="kv-row">
              <span>Pass Role</span>
              <span class="mono">${p.lapNumber ? `Lap ${p.lapNumber} Finish` : "Start Pass (arms Lap 1)"}</span>
            </div>
            <div class="kv-row">
              <span>Start Bias (RF - Cam)</span>
              <strong class="mono">${fmtSigned(p.gateBiasMs, 2)}</strong>
            </div>
            <div class="kv-row">
              <span>Frame Offset</span>
              <span class="mono">${fmtSigned(p.gateBiasFrames, 2, "fr")}${p.spatialBiasCm !== undefined ? ` (${fmtSigned(p.spatialBiasCm, 1, "cm")})` : ""}</span>
            </div>
            ${
              p.lapNumber && p.lapRfSec !== undefined && p.lapCamSec !== undefined
                ? `<div class="kv-divider"></div>
                   <div class="kv-row">
                     <span>Lap ${p.lapNumber} (SlapRF)</span>
                     <span class="mono">${p.lapRfSec.toFixed(4)} s</span>
                   </div>
                   <div class="kv-row">
                     <span>Lap ${p.lapNumber} (Camera)</span>
                     <span class="mono">${p.lapCamSec.toFixed(4)} s</span>
                   </div>
                   <div class="kv-row">
                     <span>Lap Delta</span>
                     <strong class="mono">${fmtSigned(p.lapDeltaMs, 2)}</strong>
                   </div>`
                : ""
            }
            <div class="kv-divider"></div>
            <div class="kv-row">
              <span>RF Peak / Hold</span>
              <span class="mono">${p.peakRssiDbm.toFixed(1)} dBm / ${p.holdMs.toFixed(0)} ms</span>
            </div>
            <div class="kv-row">
              <span>Motion Model</span>
              <span class="mono">${(p.motionModel || "mog2").toUpperCase()} · ${p.blobAreaPx ?? 0} px</span>
            </div>
          </div>
        </div>

        <div class="card" style="display:flex;flex-direction:column;gap:8px;">
          <div class="card-head" style="margin-bottom:4px;"><h2>Crossing Frame</h2></div>
          <button type="button" class="btn btn-primary" id="btn-pin-frame" data-act="pin-frame">
            ${icons.pin(15)}
            <span>Pin Frame #${inspectFrameIdx + 1}</span>
          </button>
          <button type="button" class="btn" data-act="restore-auto">
            ${icons.reset(15)}
            <span>Restore Auto (#${p.autoCrossingFrameIdx + 1})</span>
          </button>
          <button type="button" class="btn ${p.status === "EXCLUDED" ? "btn-armed" : ""}" data-act="toggle-exclude">
            ${p.status === "EXCLUDED" ? icons.check(15) : icons.ban(15)}
            <span>${p.status === "EXCLUDED" ? "Include in Accuracy" : "Exclude Pass"}</span>
          </button>
          <button type="button" class="btn btn-danger" data-act="delete-pass">
            ${icons.trash(15)}
            <span>Delete Pass #${p.passId}</span>
          </button>
        </div>
      </aside>
    </div>
  `;
}

function renderInspectorDynamicOnly(): void {
  if (route !== "inspector" || !inspectPass) return;
  const p = inspectPass;
  const f = p.frames[inspectFrameIdx];
  const img = document.getElementById("insp-img") as HTMLImageElement | null;
  if (img && !p.framesPurged) {
    img.src = `/v1/gatecam/passes/${p.passId}/frames/${inspectFrameIdx}.jpg${showMaskMode ? "?mask=1" : ""}`;
  }
  const svgEl = document.getElementById("insp-svg");
  if (svgEl) {
    svgEl.innerHTML = renderInspectorFrameOverlaySVG(p, f);
  }
  const lbl = document.getElementById("insp-frame-label");
  if (lbl) {
    lbl.textContent = `Fr ${inspectFrameIdx + 1}/${p.frames.length} · ${f ? fmtSigned(f.relToRfMs, 2) : "--"} vs RF`;
  }
  const readout = document.getElementById("tl-readout");
  if (readout) {
    readout.textContent = fmtTimelineReadout(p, f);
  }
  const pinBtn = document.getElementById("btn-pin-frame");
  if (pinBtn) {
    pinBtn.innerHTML = `${icons.pin(15)}<span>Pin Frame #${inspectFrameIdx + 1}</span>`;
  }
  const playhead = document.getElementById("tl-playhead");
  if (playhead && p.frames.length > 0) {
    const sc = computeTimelineScale(p);
    const curRel = f?.relToRfMs ?? 0;
    const xCur = Math.max(sc.padL, Math.min(sc.padL + sc.plotW, sc.xOfMs(curRel)));
    playhead.setAttribute("x1", xCur.toFixed(1));
    playhead.setAttribute("x2", xCur.toFixed(1));

    const rfDot = document.getElementById("tl-rf-dot");
    if (rfDot) {
      const curDbm = interpRssiAtMs(p.rssiTrace, curRel);
      if (curDbm !== null) {
        rfDot.setAttribute("cx", xCur.toFixed(1));
        rfDot.setAttribute("cy", sc.yOfDbm(curDbm).toFixed(1));
        rfDot.setAttribute("visibility", "visible");
      } else {
        rfDot.setAttribute("visibility", "hidden");
      }
    }
    const camDot = document.getElementById("tl-cam-dot");
    if (camDot) {
      const showCam = Boolean(f && f.onTrack);
      if (showCam && f) {
        camDot.setAttribute("cx", xCur.toFixed(1));
        camDot.setAttribute("cy", sc.yOfDistPx(f.signedDistPx).toFixed(1));
        camDot.setAttribute("visibility", "visible");
      } else {
        camDot.setAttribute("visibility", "hidden");
      }
    }
  }
}

function renderExportActions(): string {
  return `
    <div class="report-actions">
      <a class="btn btn-sm btn-primary" href="/v1/gatecam/export.zip" download>
        ${icons.download(14)}
        <span>ZIP</span>
      </a>
      <a class="btn btn-sm" href="/v1/gatecam/report.csv" download>
        ${icons.download(14)}
        <span>CSV</span>
      </a>
    </div>
  `;
}

function renderStatsView(): string {
  if (!state) return "";
  const st = state.stats;
  const maxBin = Math.max(1, ...st.histogram.map((b) => b.count));

  return `
    <div class="page-fit stats-scroll">
      <div class="page-fit-inner">
        <div class="report-header">
          <h2>Verification Report</h2>
          ${renderExportActions()}
        </div>

        <div class="stat-row cols-4">
          <div class="stat">
            <div class="stat-label">Valid Passes</div>
            <div class="stat-value">${st.validPasses} / ${st.totalPasses}</div>
            <div class="stat-sub">${st.manualPasses} manual · ${st.excludedCount} excluded</div>
          </div>
          <div class="stat">
            <div class="stat-label">Mean Start Bias</div>
            <div class="stat-value">${st.validPasses > 0 ? fmtSigned(st.meanBiasMs, 2) : "--"}</div>
            <div class="stat-sub">${st.validPasses > 0 ? `${fmtSigned(st.meanBiasCm, 1, "cm")} spatial` : "RF - camera"}</div>
          </div>
          <div class="stat">
            <div class="stat-label">Pass Jitter</div>
            <div class="stat-value">${st.validPasses > 1 ? `±${st.stdBiasMs.toFixed(2)} ms` : "--"}</div>
            <div class="stat-sub">P95 ${st.p95AbsBiasMs.toFixed(2)} ms · Max ${st.maxAbsBiasMs.toFixed(2)} ms</div>
          </div>
          <div class="stat">
            <div class="stat-label">Lap Error</div>
            <div class="stat-value">${st.lapCount > 1 ? `±${st.stdLapDeltaMs.toFixed(2)} ms` : "--"}</div>
            <div class="stat-sub">P95 ${st.p95AbsLapDeltaMs.toFixed(2)} ms (${st.lapCount} laps)</div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>Start Bias Distribution</h2></div>
          ${st.histogram
            .map(
              (b) => `
            <div class="hist-row mono">
              <span>${esc(b.label)}</span>
              <div class="hist-track"><div class="hist-fill" style="width:${((b.count / maxBin) * 100).toFixed(1)}%"></div></div>
              <span class="num">${b.count}</span>
            </div>`
            )
            .join("")}
        </div>
      </div>
    </div>
  `;
}

function renderSpeedsView(): string {
  if (!state) return "";
  const st = state.stats;

  return `
    <div class="page-fit speeds-view">
      <div class="page-fit-inner">
        <div class="report-header">
          <h2>Speed & Lap Consistency</h2>
          ${renderExportActions()}
        </div>

        <div class="card">
          <div class="card-head"><h2>Bias by Drone Speed</h2></div>
          <div class="table-wrap">
            <table class="table">
              <thead>
                <tr><th>Speed Band</th><th class="num">Passes</th><th class="num">Mean Bias</th><th class="num">Jitter</th></tr>
              </thead>
              <tbody class="mono">
                ${st.speedBuckets
                  .map(
                    (sb) => `
                  <tr>
                    <td style="font-family:var(--font-sans)">${esc(sb.label)}</td>
                    <td class="num">${sb.count}</td>
                    <td class="num">${sb.count > 0 ? fmtSigned(sb.meanBiasMs, 2) : "--"}</td>
                    <td class="num">${sb.count > 1 ? `±${sb.stdBiasMs.toFixed(2)} ms` : "--"}</td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>Start-to-Start Lap Summary</h2></div>
          <div class="kv-list">
            <div class="kv-row">
              <span>Paired Start Gate Laps</span>
              <strong class="mono">${st.lapCount}</strong>
            </div>
            <div class="kv-row">
              <span>Mean Lap Delta (RF - Camera)</span>
              <span class="mono">${st.lapCount > 0 ? fmtSigned(st.meanLapDeltaMs, 2) : "--"}</span>
            </div>
            <div class="kv-row">
              <span>Lap Duration Error</span>
              <strong class="mono">${st.lapCount > 1 ? `±${st.stdLapDeltaMs.toFixed(2)} ms` : "--"}</strong>
            </div>
            <div class="kv-row">
              <span>95th Percentile |Lap Delta|</span>
              <span class="mono">${st.lapCount > 0 ? `${st.p95AbsLapDeltaMs.toFixed(2)} ms` : "--"}</span>
            </div>
            <div class="kv-row">
              <span>Max |Lap Delta|</span>
              <span class="mono">${st.lapCount > 0 ? `${st.maxAbsLapDeltaMs.toFixed(2)} ms` : "--"}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderSettingsView(): string {
  if (!state) return "";
  const pilots = state.sync.pilots ?? [];
  const startGate = (state.sync.gates ?? []).find((g) => g.role === "START_FINISH");
  const startGateLabel = startGate
    ? `Locked to Start / Finish Gate (#${startGate.gateId}${startGate.name ? ` ${startGate.name}` : ""})`
    : "Automatically locks onto SlapRF's Start / Finish Gate";

  const activePilot = pilots.find((p) => p.slotIndex === settingsDraftPilot);
  const pilotTriggerHtml = activePilot
    ? `<span class="pilot-dot" style="--c:${esc(activePilot.color || "#34d399")}"></span>
       <span>Slot ${activePilot.slotIndex} · ${esc(activePilot.callsign)}</span>
       ${activePilot.frequencyMhz > 0 ? `<span class="badge mono">${activePilot.frequencyMhz} MHz</span>` : ""}`
    : `<span class="pilot-dot is-hollow"></span>
       <span>All Active Pilots</span>`;

  return `
    <div class="page-scroll">
      <div class="page-inner settings-grid">
        <div class="card">
          <div class="card-head"><h2>SlapRF Engine Link</h2></div>
          <div style="display:flex;flex-direction:column;gap:12px;">
            <div class="field">
              <label for="cfg-url">SlapRF Server URL</label>
              <div style="display:flex;gap:8px;">
                <input class="input mono" type="text" id="cfg-url" style="flex:1" value="${esc(settingsDraftUrl)}" placeholder="http://127.0.0.1:18090" />
                <button type="button" class="btn ${discoverBusy ? "btn-armed" : ""}" data-act="discover-link" ${discoverBusy ? "disabled" : ""}>
                  ${icons.radar(15)}
                  <span>${discoverBusy ? "Probing..." : "Discover"}</span>
                </button>
              </div>
              <span class="field-hint">${esc(discoverNote || startGateLabel)}</span>
            </div>

            <div class="field">
              <label>Pilot Filter</label>
              <div class="custom-select" data-pilot-dropdown>
                <button type="button" class="custom-select-btn ${pilotDropdownOpen ? "is-open" : ""}" data-act="toggle-pilot-select" aria-haspopup="listbox" aria-expanded="${pilotDropdownOpen ? "true" : "false"}">
                  <span class="custom-select-val">${pilotTriggerHtml}</span>
                  ${icons.chevronDown(15)}
                </button>
                ${
                  pilotDropdownOpen
                    ? `<div class="custom-select-menu" role="listbox">
                         <button type="button" class="custom-select-opt ${settingsDraftPilot === 0 ? "is-selected" : ""}" data-pilot-opt="0">
                           <span class="custom-select-val">
                             <span class="pilot-dot is-hollow"></span>
                             <span>All Active Pilots</span>
                           </span>
                           ${settingsDraftPilot === 0 ? `<span class="opt-check">${icons.check(14)}</span>` : ""}
                         </button>
                         ${pilots
                           .map(
                             (p) => `
                           <button type="button" class="custom-select-opt ${settingsDraftPilot === p.slotIndex ? "is-selected" : ""}" data-pilot-opt="${p.slotIndex}">
                             <span class="custom-select-val">
                               <span class="pilot-dot" style="--c:${esc(p.color || "#34d399")}"></span>
                               <span>Slot ${p.slotIndex} · ${esc(p.callsign)}</span>
                               ${p.frequencyMhz > 0 ? `<span class="badge mono">${p.frequencyMhz} MHz</span>` : ""}
                             </span>
                             ${settingsDraftPilot === p.slotIndex ? `<span class="opt-check">${icons.check(14)}</span>` : ""}
                           </button>`
                           )
                           .join("")}
                       </div>`
                    : ""
                }
              </div>
            </div>

            <div class="field">
              <label for="cfg-auth">HTTP Basic Auth (optional)</label>
              <input class="input" type="password" id="cfg-auth" value="${esc(settingsDraftAuth)}" placeholder="user:password" />
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><h2>Optical Crossing Solver</h2></div>
          <div style="display:flex;flex-direction:column;gap:14px;">
            <div class="field">
              <label>Lookback Window Around Crossing</label>
              <div class="segmented" role="group" aria-label="Lookback window" style="align-self:flex-start;">
                <button type="button" class="${settingsDraftLookback === 300 ? "is-active" : ""}" data-cfg-lb="300">±300 ms</button>
                <button type="button" class="${settingsDraftLookback === 450 ? "is-active" : ""}" data-cfg-lb="450">±450 ms</button>
                <button type="button" class="${settingsDraftLookback === 600 ? "is-active" : ""}" data-cfg-lb="600">±600 ms</button>
              </div>
            </div>

            <div class="field">
              <label>Motion Subtractor</label>
              <div class="segmented" role="group" aria-label="Motion subtractor" style="align-self:flex-start;">
                <button type="button" class="${settingsDraftModel === "mog2" ? "is-active" : ""}" data-cfg-model="mog2">MOG2</button>
                <button type="button" class="${settingsDraftModel === "knn" ? "is-active" : ""}" data-cfg-model="knn">KNN</button>
              </div>
            </div>

            <div class="field">
              <label for="cfg-sens">Motion Threshold (<span id="sens-lbl" class="mono">${settingsDraftSens.toFixed(0)}</span>)</label>
              <input type="range" id="cfg-sens" min="6" max="40" step="2" value="${settingsDraftSens}" />
              <span class="field-hint">Lower values detect smaller distant drones; higher values reject wind shake.</span>
            </div>

            <div class="check-row">
              <span>Rolling-shutter readout skew compensation</span>
              <label class="switch">
                <input type="checkbox" id="cfg-rsshutter" ${settingsDraftRsComp ? "checked" : ""} />
                <span></span>
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function render(): void {
  if (!state) {
    appRoot.innerHTML = `<div style="padding:32px;color:var(--text-3);">Starting SlapRF GateCam...</div>`;
    return;
  }
  const outletHtml =
    route === "inspector"
      ? renderInspectorView()
      : route === "passes"
        ? renderPassesView()
        : route === "stats"
          ? renderStatsView()
          : route === "speeds"
            ? renderSpeedsView()
            : route === "settings"
              ? renderSettingsView()
              : renderLiveView();

  appRoot.innerHTML = `
    <div class="app-shell ${route === "inspector" ? "is-subpage" : ""}">
      ${renderSidebar()}
      <div class="main-col">
        ${renderTopBar()}
        <main class="outlet">${outletHtml}</main>
      </div>
      ${renderMoreDrawer()}
    </div>
  `;
  bindLivePointerHandlers();
  bindTimelineScrubHandlers();
  if (route === "live") {
    requestAnimationFrame(syncNativePreviewBounds);
  }
}

function bindLivePointerHandlers(): void {
  const svgEl = document.getElementById("live-gate-svg");
  if (!svgEl || !state) return;

  svgEl.onpointerdown = (e: PointerEvent) => {
    if (!state) return;
    const target = e.target as Element | null;
    if (target?.closest("[data-flip-dir]")) {
      void updateGate({ ...state.gate, dirSign: state.gate.dirSign < 0 ? 1 : -1 });
      return;
    }
    const hEl = target?.closest("[data-handle]");
    const handle = hEl?.getAttribute("data-handle") as "p1" | "p2" | null;
    if (handle) {
      if (state.gate.locked) return;
      dragHandle = handle;
      svgEl.setPointerCapture(e.pointerId);
      return;
    }

    const r = svgEl.getBoundingClientRect();
    const nx = Math.max(0.02, Math.min(0.98, (e.clientX - r.left) / Math.max(1, r.width)));
    const ny = Math.max(0.02, Math.min(0.98, (e.clientY - r.top) / Math.max(1, r.height)));
    tapFocusSpot = { x: nx, y: ny };
    if (tapFocusTimer !== null) clearTimeout(tapFocusTimer);
    render();
    tapFocusTimer = window.setTimeout(() => {
      tapFocusSpot = null;
      tapFocusTimer = null;
      if (route === "live" && !dragHandle) render();
    }, 850);
    void apiJSON<AppState>("POST", "/v1/gatecam/camera:focus", { x: nx, y: ny }).then((next) => {
      state = next;
      if (!dragHandle) render();
    });
  };

  svgEl.onpointermove = (e: PointerEvent) => {
    if (!dragHandle || !state) return;
    const r = svgEl.getBoundingClientRect();
    const nx = Math.max(0.03, Math.min(0.97, (e.clientX - r.left) / Math.max(1, r.width)));
    const ny = Math.max(0.04, Math.min(0.96, (e.clientY - r.top) / Math.max(1, r.height)));
    if (dragHandle === "p1") {
      state.gate.p1x = nx;
      state.gate.p1y = ny;
    } else {
      state.gate.p2x = nx;
      state.gate.p2y = ny;
    }
    const { w: fw, h: fh } = currentFrameDims();
    svgEl.innerHTML = gateGeometrySVG(state.gate, true, fw, fh);
  };

  const finishDrag = () => {
    if (!dragHandle || !state) return;
    dragHandle = null;
    void updateGate(state.gate);
  };
  svgEl.onpointerup = finishDrag;
  svgEl.onpointercancel = finishDrag;
}

function bindTimelineScrubHandlers(): void {
  const tl = document.getElementById("inspector-timeline");
  if (!tl || !inspectPass || inspectPass.frames.length === 0) return;

  let scrubbing = false;
  const scrubAt = (clientX: number) => {
    if (!inspectPass || inspectPass.frames.length === 0) return;
    const sc = computeTimelineScale(inspectPass);
    const r = tl.getBoundingClientRect();
    if (r.width <= 0) return;
    const svgX = ((clientX - r.left) / r.width) * sc.W;
    const frac = Math.max(0, Math.min(1, (svgX - sc.padL) / Math.max(1, sc.plotW)));
    const wantMs = sc.minRel + frac * (sc.maxRel - sc.minRel);
    let bestIdx = 0;
    let bestDiff = Infinity;
    inspectPass.frames.forEach((f, idx) => {
      const d = Math.abs(f.relToRfMs - wantMs);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = idx;
      }
    });
    inspectFrameIdx = bestIdx;
    renderInspectorDynamicOnly();
  };

  tl.onpointerdown = (e: PointerEvent) => {
    stopSlowPlay();
    scrubbing = true;
    tl.setPointerCapture(e.pointerId);
    scrubAt(e.clientX);
  };
  tl.onpointermove = (e: PointerEvent) => {
    if (scrubbing) scrubAt(e.clientX);
  };
  tl.onpointerup = () => {
    scrubbing = false;
  };
  tl.onpointercancel = () => {
    scrubbing = false;
  };
}

async function deletePass(passId: number): Promise<void> {
  if (!state || passId <= 0) return;
  stopSlowPlay();
  const prevIds = state.passes.map((p) => p.passId);
  const pos = prevIds.indexOf(passId);
  state = await apiJSON<AppState>("DELETE", `/v1/gatecam/passes/${passId}`);
  if (route === "inspector" && inspectPassId === passId) {
    const remaining = state.passes.map((p) => p.passId);
    if (remaining.length > 0) {
      const nextId = remaining[Math.min(Math.max(0, pos), remaining.length - 1)];
      window.location.hash = `#/pass/${nextId}`;
    } else {
      inspectPass = null;
      inspectPassId = 0;
      window.location.hash = prevRouteBeforeInspect === "live" ? "#/" : `#/${prevRouteBeforeInspect}`;
    }
    return;
  }
  render();
}

async function updateGate(next: GateLine): Promise<void> {
  state = await apiJSON<AppState>("PUT", "/v1/gatecam/gate", next);
  render();
}

async function updateCamera(next: CameraConfig): Promise<void> {
  state = await apiJSON<AppState>("PUT", "/v1/gatecam/camera", next);
  render();
}

document.addEventListener("pointerdown", (e) => {
  if (!pilotDropdownOpen) return;
  const t = e.target as HTMLElement | null;
  if (!t?.closest("[data-pilot-dropdown]")) {
    pilotDropdownOpen = false;
    render();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && (pilotDropdownOpen || moreDrawerOpen)) {
    pilotDropdownOpen = false;
    moreDrawerOpen = false;
    render();
  }
});

appRoot.addEventListener("click", async (e) => {
  const el = (e.target as HTMLElement | null)?.closest<HTMLElement>(
    "[data-delete-pass],[data-nav],[data-open-pass],[data-fps],[data-zoom],[data-focus-val],[data-shutter-val],[data-pass-filter],[data-cfg-lb],[data-cfg-model],[data-pilot-opt],[data-theme-set],[data-act],[data-insp-step],[data-insp-jump],[data-insp-toggle]"
  );
  if (!el || !state) return;

  const delPassAttr = el.getAttribute("data-delete-pass");
  if (delPassAttr) {
    e.stopPropagation();
    await deletePass(parseInt(delPassAttr, 10) || 0);
    return;
  }

  const themeAttr = el.getAttribute("data-theme-set");
  if (themeAttr === "dark" || themeAttr === "light") {
    setTheme(themeAttr);
    return;
  }

  const pilotOpt = el.getAttribute("data-pilot-opt");
  if (pilotOpt !== null) {
    settingsDraftPilot = parseInt(pilotOpt, 10) || 0;
    pilotDropdownOpen = false;
    render();
    await applyLinkDraftNow();
    return;
  }

  const nav = el.getAttribute("data-nav");
  if (nav) {
    moreDrawerOpen = false;
    window.location.hash = nav;
    return;
  }
  const openPass = el.getAttribute("data-open-pass");
  if (openPass) {
    window.location.hash = `#/pass/${openPass}`;
    return;
  }
  const fpsAttr = el.getAttribute("data-fps");
  if (fpsAttr) {
    await updateCamera({ ...state.camera, targetFps: parseInt(fpsAttr, 10) });
    return;
  }
  const zoomAttr = el.getAttribute("data-zoom");
  if (zoomAttr) {
    const nextZoom = parseFloat(zoomAttr) || 1.0;
    const nextFps = nextZoom < 0.9 && state.camera.targetFps > 60 ? 60 : state.camera.targetFps;
    await updateCamera({ ...state.camera, zoomRatio: nextZoom, targetFps: nextFps });
    return;
  }
  const focusVal = el.getAttribute("data-focus-val");
  if (focusVal) {
    await updateCamera({ ...state.camera, focusMode: focusVal, focusLocked: true });
    return;
  }
  const shutterVal = el.getAttribute("data-shutter-val");
  if (shutterVal) {
    await updateCamera({ ...state.camera, shutterUs: parseInt(shutterVal, 10) || 0 });
    return;
  }
  const pf = el.getAttribute("data-pass-filter");
  if (pf === "all" || pf === "valid" || pf === "review") {
    passFilter = pf;
    render();
    return;
  }
  const cfgLb = el.getAttribute("data-cfg-lb");
  if (cfgLb) {
    settingsDraftLookback = parseInt(cfgLb, 10) || 450;
    await updateCamera({ ...state.camera, lookbackHalfMs: settingsDraftLookback });
    return;
  }
  const cfgModel = el.getAttribute("data-cfg-model");
  if (cfgModel) {
    settingsDraftModel = cfgModel;
    await updateCamera({ ...state.camera, motionModel: settingsDraftModel });
    return;
  }
  const stepAttr = el.getAttribute("data-insp-step");
  if (stepAttr) {
    stepInspectorFrame(parseInt(stepAttr, 10));
    return;
  }
  const jumpAttr = el.getAttribute("data-insp-jump");
  if (jumpAttr) {
    stopSlowPlay();
    inspectFrameIdx = Math.max(0, parseInt(jumpAttr, 10) || 0);
    renderInspectorDynamicOnly();
    return;
  }
  const toggleAttr = el.getAttribute("data-insp-toggle");
  if (toggleAttr) {
    if (toggleAttr === "gate") showGateOverlay = !showGateOverlay;
    if (toggleAttr === "blob") showBlobOverlay = !showBlobOverlay;
    if (toggleAttr === "mask") showMaskMode = !showMaskMode;
    if (toggleAttr === "range") timelineFullRange = !timelineFullRange;
    render();
    return;
  }

  const act = el.getAttribute("data-act");
  switch (act) {
    case "toggle-more":
      moreDrawerOpen = !moreDrawerOpen;
      render();
      break;
    case "close-more":
      moreDrawerOpen = false;
      render();
      break;
    case "toggle-pilot-select":
      pilotDropdownOpen = !pilotDropdownOpen;
      render();
      break;
    case "discover-link": {
      discoverBusy = true;
      discoverNote = "Probing SlapRF ports (:18090, :8090)...";
      render();
      try {
        const res = await apiJSON<{ found: boolean; slaprfUrl: string; state: AppState }>(
          "POST",
          "/v1/gatecam/link:discover",
          { hintUrl: settingsDraftUrl, basicAuth: settingsDraftAuth }
        );
        state = res.state;
        if (res.found && res.slaprfUrl) {
          settingsDraftUrl = res.slaprfUrl;
          discoverNote = `Connected to ${res.slaprfUrl}`;
        } else {
          discoverNote = "No SlapRF server responded on :18090 or :8090";
        }
      } catch {
        discoverNote = "Discovery probe failed";
      } finally {
        discoverBusy = false;
        render();
      }
      break;
    }
    case "flip-dir":
      await updateGate({ ...state.gate, dirSign: state.gate.dirSign < 0 ? 1 : -1 });
      break;
    case "toggle-lock":
      await updateGate({ ...state.gate, locked: !state.gate.locked });
      break;
    case "lock-af":
      state = await apiJSON<AppState>("POST", "/v1/gatecam/camera:focus", {});
      render();
      break;
    case "sim-pass":
      state = await apiJSON<AppState>("POST", "/v1/gatecam/dev:simulatePass", {});
      render();
      break;
    case "slow-play":
      toggleSlowPlay();
      break;
    case "pin-frame":
      if (inspectPass) {
        const res = await apiJSON<{ pass: PassRecord; stats: SessionStats }>(
          "POST",
          `/v1/gatecam/passes/${inspectPass.passId}:pin`,
          { frameIdx: inspectFrameIdx }
        );
        inspectPass = res.pass;
        state.stats = res.stats;
        await refreshStateSilently();
        render();
      }
      break;
    case "restore-auto":
      if (inspectPass) {
        const res = await apiJSON<{ pass: PassRecord; stats: SessionStats }>(
          "POST",
          `/v1/gatecam/passes/${inspectPass.passId}:restoreAuto`,
          {}
        );
        inspectPass = res.pass;
        inspectFrameIdx = res.pass.crossingFrameIdx;
        await refreshStateSilently();
        render();
      }
      break;
    case "toggle-exclude":
      if (inspectPass) {
        const wantExcluded = inspectPass.status !== "EXCLUDED";
        const res = await apiJSON<{ pass: PassRecord; stats: SessionStats }>(
          "POST",
          `/v1/gatecam/passes/${inspectPass.passId}:exclude`,
          { excluded: wantExcluded }
        );
        inspectPass = res.pass;
        await refreshStateSilently();
        render();
      }
      break;
    case "delete-pass":
      if (inspectPass) {
        await deletePass(inspectPass.passId);
      }
      break;
    case "clear-passes":
      moreDrawerOpen = false;
      state = await apiJSON<AppState>("POST", "/v1/gatecam/passes:clear", {});
      render();
      break;
  }
});

appRoot.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement | null;
  if (!t) return;
  if (t.id === "cfg-url") {
    settingsDraftUrl = t.value;
    scheduleApplyLinkDraft();
  } else if (t.id === "cfg-auth") {
    settingsDraftAuth = t.value;
    scheduleApplyLinkDraft();
  } else if (t.id === "cfg-sens") {
    settingsDraftSens = parseFloat(t.value) || 16;
    const lbl = document.getElementById("sens-lbl");
    if (lbl) lbl.textContent = t.value;
  }
});

appRoot.addEventListener("change", async (e) => {
  const t = e.target as HTMLInputElement | null;
  if (!t || !state) return;
  if (t.id === "cfg-rsshutter") {
    settingsDraftRsComp = t.checked;
    await updateCamera({ ...state.camera, rollingShutterComp: settingsDraftRsComp });
  } else if (t.id === "cfg-sens") {
    settingsDraftSens = parseFloat(t.value) || 16;
    await updateCamera({ ...state.camera, sensitivity: settingsDraftSens });
  } else if (t.id === "cfg-url" || t.id === "cfg-auth") {
    if (linkDebounceTimer !== null) {
      clearTimeout(linkDebounceTimer);
      linkDebounceTimer = null;
    }
    await applyLinkDraftNow();
  }
});

async function refreshStateSilently(): Promise<void> {
  try {
    state = await apiJSON<AppState>("GET", "/v1/gatecam/state");
  } catch {
    // ignore transient reload errors
  }
}

function connectLiveWS(): void {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${window.location.host}/v1/gatecam/ws`);
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(String(ev.data));
      if (msg.type === "status" && msg.payload) {
        const prevSig = passListSignature(state);
        state = msg.payload as AppState;
        patchTopBarLinkPill();
        const nextSig = passListSignature(state);
        if (prevSig !== nextSig && !dragHandle && route !== "inspector" && route !== "settings") {
          render();
        }
      } else if (msg.type === "hud" && msg.payload && state) {
        state.camInfo = msg.payload.camera;
        state.sync = msg.payload.sync;
        patchTopBarLinkPill();
        const ringEl = document.querySelector("[data-hud-ring]");
        if (ringEl) {
          ringEl.textContent = fmtCamHudTop(state.camInfo, state.sync);
        }
      } else if ((msg.type === "pass_added" || msg.type === "pass_updated") && state) {
        void refreshStateSilently().then(() => {
          if (!dragHandle && route !== "inspector" && route !== "settings") render();
        });
      }
    } catch {
      // ignore malformed frames
    }
  };
  ws.onclose = () => {
    setTimeout(connectLiveWS, 1500);
  };
}

async function boot(): Promise<void> {
  state = await apiJSON<AppState>("GET", "/v1/gatecam/state");
  loadSettingsDraftFromState();
  syncRouteFromHash();
  connectLiveWS();
}

void boot();
