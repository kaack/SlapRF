export type RadioFormFactor = "tx16s_color" | "boxer_mono" | "x9d_mono";
export type MobileFormFactor = "pixel_9" | "iphone_16_pro" | "ipad_air" | "pixel_tablet";
export type FormFactor = RadioFormFactor | MobileFormFactor;
export type DeviceOrientation = "portrait" | "landscape";
export type MonoBacklight = "boxer_lcd" | "white_oled" | "classic_lcd" | "ice_blue" | "amber";
export type SlotId = "A" | "B";
export type ThemeMode = "dark" | "light";

export interface MobileSimTelemetry {
  uidHex: string;
  uidBound: boolean;
  callsign: string;
  connected: boolean;
  linkOffline: boolean;
  armed: boolean;
  screen: string;
  tab: string;
  opMode: string;
  canBack: boolean;
  rxCount: number;
  txCount: number;
  lastByteLen: number;
}

export interface WifiCatalogEntry {
  ssid: string;
  rssi: number;
  secured: boolean;
  pass?: string;
}

export interface SavedWifiEntry {
  ssid: string;
  pass: string;
}

export interface VirtualHitbox {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  focusable?: boolean;
  focused?: boolean;
}

export interface VMStats {
  frames: number;
  txCount: number;
  rxCount: number;
  lastByteLen: number;
  lastPollMs: number;
  lastHttpStatus: number;
  lastError: string;
  crsfError: string;
  lvglOpsLastFrame: number;
  lvglOpsMaxFrame: number;
}

export interface VMOptions {
  slotId: SlotId;
  canvas: HTMLCanvasElement;
  formFactor: FormFactor;
  backlight: MonoBacklight;
  uidHex: string;
  bindingPhrase?: string;
  targetUrl?: string;
  ch5Armed?: boolean;
  freshBoot?: boolean;
  elrsUidSynced?: boolean;
  screenUnlocked?: boolean;
  linkOffline?: boolean;
  authRequired?: boolean;
  soundMuted?: boolean;
  onStatsChanged?: (stats: VMStats) => void;
  onHitboxesChanged?: (hitboxes: VirtualHitbox[]) => void;
  onLinkOfflineChanged?: (offline: boolean) => void;
  onApModeChanged?: (apActive: boolean) => void;
  onBackpackStateChanged?: (bp: { wifiConnected: boolean; elrsUidSynced: boolean; uidHex: string; phrase?: string }) => void;
  onRosterMaybeChanged?: () => void;
  onServerArmedChanged?: (armed: boolean) => void;
  getModules?: () => Record<string, string>;
  onError?: (msg: string) => void;
}

export interface HandsetSlot {
  id: SlotId;
  label: string;
  scriptName: string;
  formFactor: FormFactor;
  orientation?: DeviceOrientation;
  viewportPreset?: string;
  backlight: MonoBacklight;
  uidHex: string;
  bindingPhrase: string;
  selectedPilotSlot?: number;
  phraseEditing?: boolean;
  ch5Armed: boolean;
  manualArmOverride?: boolean;
  freshBoot?: boolean;
  elrsUidSynced?: boolean;
  screenUnlocked?: boolean;
  linkOffline: boolean;
  authRequired?: boolean;
  mobileStats?: MobileSimTelemetry | null;
  vm: VirtualEdgeTXHandsetVMInterface | null;
}

export interface ScriptEntry {
  name: string;
  label: string;
  source: string;
}

export interface PilotEntry {
  slotIndex: number;
  callsign: string;
  elrsRadioUid?: string;
  elrsGogglesUid?: string;
  isDirector?: boolean;
}

export interface SimState {
  theme: ThemeMode;
  targetUrl: string;
  defaultTargetUrl: string;
  scripts: ScriptEntry[];
  modules: Record<string, string>;
  pilots: PilotEntry[];
  dualHandsets: boolean;
  stageMode: boolean;
  hideTopBarInStage: boolean;
  splitApp: boolean;
  pipMode: boolean;
  pipActive: boolean;
  pipCorner: string;
  pipInitialState: string;
  appRouteHash: string;
  paused: boolean;
  soundMuted: boolean;
  activeSlot: SlotId;
  slots: Record<SlotId, HandsetSlot>;
}

export interface VirtualEdgeTXHandsetVMInterface {
  slotId: SlotId;
  formFactor: FormFactor;
  backlight: MonoBacklight;
  uidHex: string;
  bindingPhrase: string;
  ch5Armed: boolean;
  screenUnlocked: boolean;
  linkOffline: boolean;
  bpApActive: boolean;
  bpApSsid: string;
  paused: boolean;
  soundMuted: boolean;
  scriptLoaded: boolean;
  stats: VMStats;
  loadScriptSource(scriptName: string, source: string, modules?: Record<string, string>): Promise<void>;
  dispatchEvent(evCode: number, touch?: Record<string, unknown> | null): void;
  setLinkOffline(off: boolean): void;
  setCh5Armed(armed: boolean, sendBackend?: boolean): void;
  setBackpackApMode(on: boolean): void;
  setPaused(p: boolean): void;
  setSoundMuted(m: boolean): void;
  setMonoBacklight(bl: MonoBacklight): void;
  scheduleImmediateStep(): void;
  dispose(): void;
}

export interface PipOverlayConfig {
  script?: string;
  uidHex?: string;
  label?: string;
  modelName?: string;
  formFactor?: FormFactor;
  orientation?: DeviceOrientation;
  zoom?: "full" | "top";
  bindingPhrase?: string;
  corner?: string;
  initialState?: string;
  bootToHome?: boolean;
  hideSimHud?: boolean;
  freshBoot?: boolean;
  elrsUidSynced?: boolean;
  linkOffline?: boolean;
  authRequired?: boolean;
  ch5Armed?: boolean;
  soundMuted?: boolean;
  targetUrl?: string;
  scriptsUrl?: string;
  scripts?: ScriptEntry[];
}

declare global {
  const fengari: {
    lua: Record<string, any>;
    lauxlib: Record<string, any>;
    lualib: Record<string, any>;
    to_luastring: (s: string) => Uint8Array;
    to_jsstring: (s: Uint8Array) => string;
  };

  interface Window {
    __SLAPRF_EDGETX_PIP_CONFIG?: PipOverlayConfig;
    __slaprfRadioOverlay?: Record<string, any>;
    __edgetxSim?: Record<string, any>;
    __etxE2E?: Record<string, any>;
    webkitAudioContext?: typeof AudioContext;
  }
}
