import {
  STORAGE_KEY, THEME_KEY, EDGETX_EVENTS, PRESET_RADIO_UIDS, ICONS,
  esc, slugify, deriveElrsUidHex, getRadioSwitches,
  defaultDemoPhraseForCallsign, formatElrsUidColon, lookupKnownPhraseForUid,
  normalizeElrsUidHex, rememberPhraseForUid,
  installSimAudioGestureUnlock, playWebBeep,
} from "./constants";
import { VirtualEdgeTXHandsetVM, preloadModuleBitmaps } from "./vm";
import { scanCustomSelects, syncCustomSelect } from "./custom_select";
import { getBoxerConsoleSvg } from "./boxer_svg";
import { getTx16sConsoleSvg, mountTx16sPipOverlay, type PipOverlayDeps } from "./pip";
import {
  MOBILE_VIEWPORT_PRESETS,
  isMobileFormFactor,
  isTabletFormFactor,
  renderMobileStudioRigHtml,
  resolveMobileViewportSize,
  syncAllMobileRigScales,
} from "./mobile_rig";
import {
  getSimConfigStorage,
  getSimConfigStorageKey,
  getSimSdStorage,
  isLinkDemoRoute,
  linkDemoRuntime,
  normalizeSlaprfTargetUrl,
  resolveDefaultSlaprfAppUrl,
  resolveFlyEmbedUrl,
  resolveSimScriptsUrl,
  simFetch,
  type LinkEngineMode,
} from "./demo_bridge";
import type { DeviceOrientation, FormFactor, MobileSimTelemetry, SimState, SlotId, ThemeMode } from "./types";

// ===================== Studio Application Controller =====================

const IS_LINK_DEMO = isLinkDemoRoute();
const LOCALE_STORAGE_KEY = "slaprf.ui.locale.v1";
const LINK_SUPPORTED_LOCALES = [
  { code: "en", nativeName: "English", shortCode: "EN" },
  { code: "es", nativeName: "Español", shortCode: "ES" },
  { code: "fr", nativeName: "Français", shortCode: "FR" },
  { code: "de", nativeName: "Deutsch", shortCode: "DE" },
] as const;
type LinkLocaleCode = "en" | "es" | "fr" | "de";
type LinkLocalePref = "auto" | LinkLocaleCode;

const LINK_EN_FALLBACK: Record<string, string> = {
  "common.change_language": "Change language",
  "link_sim.page_title": "SlapRF Link Sim",
  "link_sim.crumb": "Link Sim",
  "link_sim.demo_engine_active": "Demo engine active",
  "link_sim.synced_slaprf_tab": "Synced · SlapRF tab",
  "link_sim.connected_local_server": "Local SlapRF server",
  "link_sim.starting_demo_engine": "Starting demo engine…",
  "link_sim.open_slaprf": "Open SlapRF",
  "link_sim.beeps": "Beeps",
  "link_sim.muted": "Muted",
  "link_sim.toggle_beeps": "Toggle simulator audio",
  "link_sim.restart": "Restart",
  "link_sim.restart_title": "Restart simulated device app",
  "link_sim.switch_theme": "Switch Dark / Light theme",
  "link_sim.wipe_radio": "Wipe device",
  "link_sim.wipe_radio_title": "Wipe saved session state, synced ExpressLRS UID, and pilot pairing on this device",
  "link_sim.arm": "Arm",
  "link_sim.disarm": "Disarm",
  "link_sim.arm_title": "Simulate Quad Arm Switch",
  "link_sim.transmitter": "Device",
  "link_sim.group_radios": "Radios",
  "link_sim.group_phones": "Phones",
  "link_sim.group_tablets": "Tablets",
  "link_sim.orientation": "Orientation",
  "link_sim.portrait": "Portrait",
  "link_sim.landscape": "Landscape",
  "link_sim.viewport": "Viewport",
  "link_sim.one_device": "1 Device",
  "link_sim.two_devices": "2 Devices",
  "link_sim.pilot": "Pilot",
  "link_sim.elrs_binding_phrase": "ELRS Binding Phrase",
  "link_sim.unpaired_custom": "Unpaired / Custom",
  "link_sim.tag_director": "director",
  "link_sim.tag_unpaired": "unpaired",
  "link_sim.kb_shortcuts": "Keyboard shortcuts",
  "link_sim.kb_jog_wheel": "Jog wheel",
  "link_sim.kb_jog_enter": "Jog enter",
  "link_sim.kb_page_prev_next": "Page prev / next",
  "link_sim.kb_return": "Return",
};

let linkLocalePref: LinkLocalePref = "auto";
let linkActiveLocale: LinkLocaleCode = "en";
const linkLoadedCatalogs = new Map<LinkLocaleCode, Record<string, string>>();

function isLinkLocaleCode(v: string): v is LinkLocaleCode {
  return v === "en" || v === "es" || v === "fr" || v === "de";
}

function detectLinkBrowserLocale(): LinkLocaleCode {
  const list =
    typeof navigator !== "undefined"
      ? navigator.languages && navigator.languages.length > 0
        ? navigator.languages
        : navigator.language
          ? [navigator.language]
          : []
      : [];
  for (const tag of list) {
    const base = String(tag || "").trim().toLowerCase().split(/[-_]/)[0];
    if (isLinkLocaleCode(base)) return base;
  }
  return "en";
}

function resolveLinkLocale(pref: LinkLocalePref): LinkLocaleCode {
  try {
    const ql = new URLSearchParams(window.location.search).get("lang");
    if (ql) {
      const b = ql.trim().toLowerCase().split(/[-_]/)[0];
      if (isLinkLocaleCode(b)) return b;
    }
  } catch (_) {}
  if (isLinkLocaleCode(pref)) return pref;
  return detectLinkBrowserLocale();
}

async function loadLinkLocaleCatalog(locale: LinkLocaleCode): Promise<void> {
  if (locale === "en" || linkLoadedCatalogs.has(locale)) return;
  for (const candidate of [`./i18n/${locale}.json`, `/i18n/${locale}.json`]) {
    try {
      const res = await fetch(candidate, { cache: "no-cache" });
      if (!res.ok) continue;
      const data = await res.json();
      if (data && typeof data.messages === "object") {
        const flat: Record<string, string> = {};
        for (const [k, v] of Object.entries(data.messages)) {
          if (typeof v === "string") flat[k] = v;
        }
        linkLoadedCatalogs.set(locale, flat);
        return;
      }
    } catch (_) {}
  }
}

async function initLinkI18n(): Promise<void> {
  try {
    const ql = new URLSearchParams(window.location.search).get("lang");
    if (ql) {
      const b = ql.trim().toLowerCase().split(/[-_]/)[0];
      if (isLinkLocaleCode(b)) {
        localStorage.setItem(LOCALE_STORAGE_KEY, b);
      }
    }
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === "auto" || (saved && isLinkLocaleCode(saved))) {
      linkLocalePref = saved as LinkLocalePref;
    }
  } catch (_) {}
  linkActiveLocale = resolveLinkLocale(linkLocalePref);
  await loadLinkLocaleCatalog(linkActiveLocale);
  document.documentElement.lang = linkActiveLocale;
  document.title = lt("link_sim.page_title");
}

async function setLinkLocale(pref: LinkLocalePref): Promise<void> {
  linkLocalePref = pref;
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, pref);
  } catch (_) {}
  linkActiveLocale = resolveLinkLocale(pref);
  await loadLinkLocaleCatalog(linkActiveLocale);
  document.documentElement.lang = linkActiveLocale;
  document.title = lt("link_sim.page_title");
}

function lt(key: string): string {
  if (linkActiveLocale !== "en") {
    const hit = linkLoadedCatalogs.get(linkActiveLocale)?.[key];
    if (hit) return hit;
  }
  return LINK_EN_FALLBACK[key] ?? key;
}

function renderLinkLocaleOptionsHtml(): string {
  const det = detectLinkBrowserLocale().toUpperCase();
  const autoLbl = `Auto (${det})`;
  const opts = [`<option value="auto" ${linkLocalePref === "auto" ? "selected" : ""}>${esc(autoLbl)}</option>`];
  for (const l of LINK_SUPPORTED_LOCALES) {
    opts.push(`<option value="${l.code}" ${linkLocalePref === l.code ? "selected" : ""}>${esc(l.nativeName)}</option>`);
  }
  return opts.join("");
}

const state: SimState = {
  theme: document.documentElement.dataset.theme === "light" ? "light" : "dark",
  targetUrl: "",
  defaultTargetUrl: resolveDefaultSlaprfAppUrl(),
  scripts: [],
  pilots: [],
  dualHandsets: !IS_LINK_DEMO,
  stageMode: false,
  hideTopBarInStage: false,
  splitApp: false,
  pipMode: false,
  pipActive: false,
  pipCorner: "bottom-right",
  pipInitialState: "docked",
  appRouteHash: "/races",
  paused: false,
  soundMuted: false,
  activeSlot: "A",
  slots: {
    A: {
      id: "A",
      label: "Device A · Director",
      scriptName: "SlapRF.lua",
      formFactor: "tx16s_color",
      orientation: "portrait",
      viewportPreset: "default",
      backlight: "boxer_lcd",
      bindingPhrase: "oneeyefpv",
      uidHex: "44F381E29B0D",
      ch5Armed: false,
      linkOffline: false,
      mobileStats: null,
      vm: null,
    },
    B: {
      id: "B",
      label: "Device B · Pilot",
      scriptName: "SlapRF.lua",
      formFactor: "boxer_mono",
      orientation: "portrait",
      viewportPreset: "default",
      backlight: "boxer_lcd",
      bindingPhrase: "faerryfpv",
      uidHex: deriveElrsUidHex("faerryfpv"),
      ch5Armed: false,
      linkOffline: false,
      mobileStats: null,
      vm: null,
    },
  },
};

function setTheme(mode) {
  state.theme = mode === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = state.theme;
  const cs = document.querySelector('meta[name="color-scheme"]');
  if (cs) cs.setAttribute("content", state.theme);
  try { localStorage.setItem(THEME_KEY, state.theme); } catch (_) {}
}

let hasSavedTabConfig = false;

function loadInitialConfig() {
  try {
    const raw = getSimConfigStorage().getItem(getSimConfigStorageKey(STORAGE_KEY));
    if (raw) {
      hasSavedTabConfig = true;
      const p = JSON.parse(raw);
      if (typeof p.targetUrl === "string") state.targetUrl = normalizeSlaprfTargetUrl(p.targetUrl);
      if (typeof p.dualHandsets === "boolean") state.dualHandsets = p.dualHandsets;
      if (typeof p.stageMode === "boolean") state.stageMode = p.stageMode;
      if (typeof p.splitApp === "boolean") state.splitApp = p.splitApp;
      if (typeof p.appRouteHash === "string") state.appRouteHash = p.appRouteHash;
      if (p.soundVersion >= 2 && typeof p.soundMuted === "boolean") state.soundMuted = p.soundMuted;
      applySlotPatch(state.slots.A, p.slotA, p.backlightVersion);
      applySlotPatch(state.slots.B, p.slotB, p.backlightVersion);
    }
  } catch (_) {}

  const q = new URLSearchParams(window.location.search);
  if (q.has("theme")) setTheme(q.get("theme"));
  if (q.has("target")) state.targetUrl = normalizeSlaprfTargetUrl(q.get("target") || "");
  if (q.has("stage")) state.stageMode = q.get("stage") === "1" || q.get("stage") === "true";
  if (q.has("clean")) state.hideTopBarInStage = q.get("clean") === "1" || q.get("clean") === "true";
  if (q.has("dual")) state.dualHandsets = q.get("dual") !== "0" && q.get("dual") !== "false";
  if (q.has("split")) state.splitApp = q.get("split") === "1" || q.get("split") === "true";
  if (q.has("pip")) state.pipMode = q.get("pip") === "1" || q.get("pip") === "true";
  if (q.has("pipCorner")) state.pipCorner = q.get("pipCorner") || "bottom-right";
  if (q.has("pipState")) state.pipInitialState = q.get("pipState") || "docked";
  if (q.has("appHash")) state.appRouteHash = q.get("appHash") || "/races";
  if (q.has("sound")) state.soundMuted = !(q.get("sound") === "1" || q.get("sound") === "true");

  applyQuerySlot(q, "a", state.slots.A);
  applyQuerySlot(q, "b", state.slots.B);

  if (IS_LINK_DEMO) {
    // Public `/link` demo is strictly one focused handset per browser tab with zero dev/fault-injection chrome.
    state.dualHandsets = false;
    state.splitApp = false;
    state.stageMode = false;
    state.hideTopBarInStage = false;
    state.slots.A.ch5Armed = false;
    state.slots.A.linkOffline = false;
    state.slots.A.backlight = "boxer_lcd";
    if (state.slots.A.formFactor === "x9d_mono") {
      state.slots.A.formFactor = "boxer_mono";
    }
    if (
      !hasSavedTabConfig &&
      !q.has("aUid") &&
      !q.has("aPhrase") &&
      isMobileFormFactor(state.slots.A.formFactor) &&
      state.slots.A.bindingPhrase === "oneeyefpv"
    ) {
      state.slots.A.bindingPhrase = "faerryfpv";
      state.slots.A.uidHex = deriveElrsUidHex("faerryfpv");
    }
  }
}

async function ensureDistinctLinkTabHandsets() {
  if (!IS_LINK_DEMO) return;
  const q = new URLSearchParams(window.location.search);
  await linkDemoRuntime.allocateFreshTabSlots(state.slots.A, {
    hasSavedTabConfig,
    pinnedA: q.has("aUid") || q.has("aPhrase"),
    pinnedFormA: q.has("aForm"),
  });
  state.dualHandsets = false;
  state.splitApp = false;
  saveConfig();
}

function normalizeFormFactor(raw: unknown): FormFactor {
  const s = String(raw || "").trim();
  if (
    s === "tx16s_color" ||
    s === "boxer_mono" ||
    s === "x9d_mono" ||
    s === "pixel_9" ||
    s === "iphone_16_pro" ||
    s === "ipad_air" ||
    s === "pixel_tablet"
  ) {
    return s;
  }
  return "tx16s_color";
}

// ExpressLRS Backpack 6-byte UID derivation (matches internal/elrsosd & web/src/core/elrs_uid.ts)
function applySlotPatch(slot, patch, blVer) {
  if (!patch) return;
  if (patch.label) slot.label = String(patch.label);
  if (patch.scriptName) slot.scriptName = String(patch.scriptName);
  if (patch.formFactor) slot.formFactor = normalizeFormFactor(patch.formFactor);
  if (patch.orientation === "landscape" || patch.orientation === "portrait") {
    slot.orientation = patch.orientation;
  }
  if (typeof patch.viewportPreset === "string" && patch.viewportPreset) {
    slot.viewportPreset = patch.viewportPreset;
  }
  if (patch.backlight) slot.backlight = String(patch.backlight);
  if ((!blVer || blVer < 2) && slot.formFactor === "boxer_mono") {
    slot.backlight = "boxer_lcd";
  }
  if (typeof patch.bindingPhrase === "string") slot.bindingPhrase = patch.bindingPhrase;
  if (patch.uidHex) slot.uidHex = String(patch.uidHex).replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (typeof patch.ch5Armed === "boolean") {
    slot.ch5Armed = patch.ch5Armed;
    if (patch.ch5Armed) slot.manualArmOverride = true;
  }
  if (typeof patch.freshBoot === "boolean") slot.freshBoot = patch.freshBoot;
  if (typeof patch.elrsUidSynced === "boolean") slot.elrsUidSynced = patch.elrsUidSynced;
}

function applyQuerySlot(q, prefix, slot) {
  if (q.has(prefix)) slot.scriptName = q.get(prefix);
  if (q.has(prefix + "Form")) slot.formFactor = normalizeFormFactor(q.get(prefix + "Form"));
  if (q.has(prefix + "Orient")) {
    const o = String(q.get(prefix + "Orient") || "").toLowerCase();
    if (o === "landscape" || o === "portrait") slot.orientation = o;
  }
  if (q.has(prefix + "Vp")) {
    slot.viewportPreset = String(q.get(prefix + "Vp") || "default");
  }
  if (q.has(prefix + "Bl")) slot.backlight = q.get(prefix + "Bl");
  if (q.has(prefix + "Phrase")) {
    const ph = q.get(prefix + "Phrase") || "";
    slot.bindingPhrase = ph;
    if (ph.trim()) slot.uidHex = deriveElrsUidHex(ph.trim());
  }
  if (q.has(prefix + "Uid")) slot.uidHex = q.get(prefix + "Uid").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (q.has(prefix + "Label")) slot.label = q.get(prefix + "Label");
  if (q.has(prefix + "Offline")) slot.linkOffline = q.get(prefix + "Offline") === "1" || q.get(prefix + "Offline") === "true";
  if (q.has(prefix + "Auth")) slot.authRequired = q.get(prefix + "Auth") === "1" || q.get(prefix + "Auth") === "true";
  if (q.has(prefix + "Fresh")) {
    slot.freshBoot = q.get(prefix + "Fresh") === "1" || q.get(prefix + "Fresh") === "true";
    if (slot.freshBoot) slot.elrsUidSynced = false;
  }
  if (q.has(prefix + "Unsynced")) {
    slot.elrsUidSynced = !(q.get(prefix + "Unsynced") === "1" || q.get(prefix + "Unsynced") === "true");
  }
}

function saveConfig() {
  try {
    getSimConfigStorage().setItem(
      getSimConfigStorageKey(STORAGE_KEY),
      JSON.stringify({
        targetUrl: state.targetUrl,
        dualHandsets: state.dualHandsets,
        stageMode: state.stageMode,
        splitApp: state.splitApp,
        appRouteHash: state.appRouteHash,
        soundMuted: state.soundMuted,
        soundVersion: 2,
        slotA: serializeSlot(state.slots.A),
        slotB: serializeSlot(state.slots.B),
        backlightVersion: 2,
      })
    );
  } catch (_) {}
}

function serializeSlot(s) {
  return {
    label: s.label,
    scriptName: s.scriptName,
    formFactor: s.formFactor,
    orientation: s.orientation === "landscape" ? "landscape" : "portrait",
    viewportPreset: s.viewportPreset || "default",
    backlight: s.backlight,
    bindingPhrase: s.bindingPhrase || "",
    uidHex: s.uidHex,
    ch5Armed: Boolean(s.vm ? s.vm.ch5Armed : s.ch5Armed),
    freshBoot: Boolean(s.freshBoot),
    elrsUidSynced: typeof s.elrsUidSynced === "boolean" ? s.elrsUidSynced : undefined,
  };
}

async function fetchMetaAndScripts() {
  if (!IS_LINK_DEMO) {
    try {
      const metaRes = await fetch("/api/sim-meta");
      if (metaRes.ok) {
        const meta = await metaRes.json();
        if (meta.target) state.defaultTargetUrl = meta.target;
      }
    } catch (_) {}
  }

  let scrRes = await fetch(resolveSimScriptsUrl(), { cache: "no-store" }).catch(() => null);
  if ((!scrRes || !scrRes.ok) && IS_LINK_DEMO) {
    scrRes = await fetch("/api/scripts", { cache: "no-store" }).catch(() => null);
  }
  if (scrRes && scrRes.ok) {
    const data = await scrRes.json();
    state.scripts = data.scripts || [];
    state.modules = data.modules || {};
    await preloadModuleBitmaps(state.modules);
  }

  try {
    const stRes = await simFetch("/v1/state", {
      headers: state.targetUrl ? { "X-EdgeTX-Target": state.targetUrl } : {},
      cache: "no-store",
    });
    if (stRes.ok) {
      const st = await stRes.json();
      hydratePilotsFromFullState(st);
      hydrateKnownSlotPhrases();
    }
  } catch (_) {}
}

function hydrateKnownSlotPhrases(): void {
  for (const sid of ["A", "B"] as SlotId[]) {
    const slot = state.slots[sid];
    if (!slot) continue;
    if (slot.bindingPhrase && slot.uidHex) {
      rememberPhraseForUid(slot.uidHex, slot.bindingPhrase);
    } else if (!slot.bindingPhrase && slot.uidHex && !slot.freshBoot) {
      const known = lookupKnownPhraseForUid(slot.uidHex);
      if (known) slot.bindingPhrase = known;
    }
  }
}

function resolvePilotUid(p: { elrsRadioUid?: string; elrsGogglesUid?: string }): string {
  const r = normalizeElrsUidHex(p.elrsRadioUid);
  if (r.length === 12) return r;
  const g = normalizeElrsUidHex(p.elrsGogglesUid);
  return g.length === 12 ? g : "";
}

function hydratePilotsFromFullState(st: Record<string, any> | null | undefined): void {
  const rawPilots: PilotEntry[] = Array.isArray(st?.pilots) ? st!.pilots : [];
  const dirSlots = new Set<number>();
  const dirUids = new Set<string>();
  const addSlot = (v: unknown) => {
    const n = Number(v);
    if (Number.isInteger(n) && n > 0) dirSlots.add(n);
  };
  const addSlots = (arr: unknown) => {
    if (Array.isArray(arr)) for (const x of arr) addSlot(x);
  };
  const addUid = (u: unknown) => {
    if (typeof u === "string") {
      const norm = normalizeElrsUidHex(u);
      if (norm.length === 12) dirUids.add(norm);
    }
  };

  const rl = st?.radioLink;
  addSlots(rl?.config?.globalDirectorSlots);
  if (rl?.config?.eventDirectors && typeof rl.config.eventDirectors === "object") {
    for (const slots of Object.values(rl.config.eventDirectors)) addSlots(slots);
  }
  if (Array.isArray(rl?.events)) {
    for (const ev of rl.events) addSlots(ev?.directorSlots);
  }
  if (Array.isArray(rl?.sessions)) {
    for (const hs of rl.sessions) {
      if (hs?.isDirector) {
        addSlot(hs.pilotSlotIndex);
        addUid(hs.uid);
      }
    }
  }

  addSlot(st?.raceState?.directorSlotIndex);
  addUid(st?.raceState?.directorRadioUid);
  if (Array.isArray(st?.eventState?.races)) {
    for (const r of st.eventState.races) {
      addSlot(r?.directorSlotIndex);
      addUid(r?.directorRadioUid);
    }
  }
  const pm = st?.practiceState || st?.practice;
  if (Array.isArray(pm?.sessions)) {
    for (const ps of pm.sessions) {
      addSlot(ps?.directorSlotIndex);
      addUid(ps?.directorRadioUid);
    }
  }

  state.pilots = rawPilots.map((p) => {
    const uid = resolvePilotUid(p);
    const isDir = dirSlots.has(p.slotIndex) || (uid.length === 12 && dirUids.has(uid));
    return { ...p, isDirector: isDir };
  });
}

function resolveSlotPilotValue(slot: SimState["slots"]["A"]): string {
  const normSlotUid = normalizeElrsUidHex(slot.uidHex);
  if (!slot.freshBoot && normSlotUid.length === 12) {
    for (const p of state.pilots) {
      if (resolvePilotUid(p) === normSlotUid) {
        return String(p.slotIndex);
      }
    }
    if (typeof slot.selectedPilotSlot === "number" && slot.selectedPilotSlot > 0) {
      const cand = state.pilots.find((p) => p.slotIndex === slot.selectedPilotSlot);
      if (cand && !resolvePilotUid(cand)) {
        const expectedUid = deriveElrsUidHex(defaultDemoPhraseForCallsign(cand.callsign));
        if (expectedUid === normSlotUid) return String(cand.slotIndex);
      }
    }
  }
  return "";
}

function buildPilotOptionEntries(slot: SimState["slots"]["A"]): {
  selectedVal: string;
  options: Array<{ value: string; label: string }>;
} {
  const selectedVal = resolveSlotPilotValue(slot);
  const options: Array<{ value: string; label: string }> = [
    { value: "", label: lt("link_sim.unpaired_custom") },
  ];
  for (const p of state.pilots) {
    const val = String(p.slotIndex);
    const hasUid = resolvePilotUid(p).length === 12;
    const tags: string[] = [];
    if (p.isDirector) tags.push(lt("link_sim.tag_director"));
    if (!hasUid) tags.push(lt("link_sim.tag_unpaired"));
    const lbl = tags.length > 0 ? `${p.callsign} (${tags.join(", ")})` : p.callsign;
    options.push({ value: val, label: lbl });
  }
  return { selectedVal, options };
}

function renderPilotOptionsHtml(slot: SimState["slots"]["A"]): string {
  const { selectedVal, options } = buildPilotOptionEntries(slot);
  return options
    .map(
      (opt) =>
        `<option value="${esc(opt.value)}"${selectedVal === opt.value ? " selected" : ""}>${esc(opt.label)}</option>`
    )
    .join("");
}

function syncPilotDropdownDomInPlace(): void {
  for (const sid of ["A", "B"] as SlotId[]) {
    if (sid === "B" && !state.dualHandsets) continue;
    const slot = state.slots[sid];
    const sel = document.querySelector<HTMLSelectElement>(`select[data-testid="etx-${sid}-pilot"]`);
    if (!sel) continue;
    const wrap = sel.closest(".custom-select-wrap");
    if (wrap?.querySelector(".is-custom-select-open")) continue;

    const { selectedVal, options } = buildPilotOptionEntries(slot);
    let optionsIdentical = sel.options.length === options.length;
    if (optionsIdentical) {
      for (let i = 0; i < options.length; i++) {
        const cur = sel.options[i];
        if (cur.value !== options[i].value || (cur.textContent || "") !== options[i].label) {
          optionsIdentical = false;
          break;
        }
      }
    }
    if (optionsIdentical && sel.value === selectedVal) continue;

    if (!optionsIdentical) {
      sel.innerHTML = renderPilotOptionsHtml(slot);
    }
    if (sel.value !== selectedVal) {
      sel.value = selectedVal;
    }
    syncCustomSelect(sel);
  }
}

async function refreshRosterPilotsInPlace(): Promise<void> {
  try {
    const targetHdr = state.targetUrl.trim();
    const stRes = await simFetch("/v1/state", {
      headers: targetHdr ? { "X-EdgeTX-Target": targetHdr } : {},
      cache: "no-store",
    });
    if (!stRes.ok) return;
    const st = await stRes.json();
    hydratePilotsFromFullState(st);
    hydrateKnownSlotPhrases();
    syncPilotDropdownDomInPlace();
  } catch (_) {}
}

function formatLinkEngineBadge(mode: LinkEngineMode): { text: string; live: boolean } {
  switch (mode) {
    case "synced_app_tab":
      return { text: lt("link_sim.synced_slaprf_tab"), live: true };
    case "self_wasm":
      return { text: lt("link_sim.demo_engine_active"), live: true };
    case "native_server":
      return { text: lt("link_sim.connected_local_server"), live: true };
    case "booting_wasm":
      return { text: lt("link_sim.starting_demo_engine"), live: false };
    default:
      return { text: "Studio connected", live: true };
  }
}

function syncLinkEnginePillDom() {
  const pill = document.querySelector<HTMLElement>('[data-testid="etx-link-engine-pill"]');
  if (!pill) return;
  const info = formatLinkEngineBadge(linkDemoRuntime.getMode());
  const dot = pill.querySelector<HTMLElement>(".dot");
  const txt = pill.querySelector<HTMLElement>("[data-link-engine-text]");
  if (dot) {
    dot.classList.toggle("is-live", info.live);
    dot.setAttribute("style", info.live ? "--c:var(--good)" : "--c:var(--text-3)");
  }
  if (txt) txt.textContent = info.text;
}

function effectiveSlaprfUrl() {
  return (normalizeSlaprfTargetUrl(state.targetUrl) || state.defaultTargetUrl || "http://127.0.0.1:8090").replace(/\/+$/, "");
}

function buildSlotFlyIframeSrc(slot: SimState["slots"]["A"]): string {
  const orient: DeviceOrientation = slot.orientation === "landscape" ? "landscape" : "portrait";
  const dims = resolveMobileViewportSize(
    slot.formFactor,
    orient,
    IS_LINK_DEMO ? "default" : slot.viewportPreset || "default"
  );
  const sp = new URLSearchParams();
  sp.set("simSlot", slot.id);
  sp.set("simPlatform", dims.spec.platform);
  sp.set("simDevice", slot.formFactor);
  sp.set("simOrientation", orient);
  sp.set("theme", state.theme);
  sp.set("lang", linkActiveLocale);
  if (IS_LINK_DEMO) {
    sp.set("simDemo", "1");
  }
  if (state.soundMuted) {
    sp.set("simMuted", "1");
  }
  const normTarget = normalizeSlaprfTargetUrl(state.targetUrl);
  if (normTarget) {
    sp.set("simTarget", normTarget);
  }
  if (slot.freshBoot || !slot.uidHex) {
    sp.set("simUnpaired", "1");
  } else if (slot.bindingPhrase) {
    sp.set("simPhrase", slot.bindingPhrase);
  } else if (slot.uidHex) {
    sp.set("uid", slot.uidHex);
  }
  return resolveFlyEmbedUrl(sp);
}

function postToMobileSlot(slotId: SlotId, cmd: string, extra?: Record<string, unknown>): void {
  const iframe = document.querySelector<HTMLIFrameElement>(`iframe[data-fly-iframe="${slotId}"]`);
  if (!iframe || !iframe.contentWindow) return;
  try {
    const targetOrigin =
      window.location && window.location.origin && window.location.origin !== "null"
        ? window.location.origin
        : "*";
    iframe.contentWindow.postMessage(
      {
        type: "slaprf-fly-sim-cmd",
        slot: slotId,
        cmd,
        ...(extra || {}),
      },
      targetOrigin
    );
  } catch (_) {}
}

function postToAllMobileSlots(cmd: string, extra?: Record<string, unknown>): void {
  for (const sid of ["A", "B"] as SlotId[]) {
    if (sid === "B" && !state.dualHandsets) continue;
    if (isMobileFormFactor(state.slots[sid].formFactor)) {
      postToMobileSlot(sid, cmd, extra);
    }
  }
}

function formatPublicDeviceTitle(ff: FormFactor): string {
  if (isMobileFormFactor(ff)) {
    return resolveMobileViewportSize(ff).spec.title;
  }
  if (ff === "boxer_mono") return "RadioMaster Boxer";
  if (ff === "x9d_mono") return "FrSky Taranis X9D";
  return "RadioMaster TX16S";
}

function formatStudioSlotLabel(slot: SimState["slots"]["A"]): string {
  const raw = String(slot.label || "").trim();
  const isDefaultSlotLabel =
    !raw ||
    raw === "Handset A · Director" ||
    raw === "Handset B · Pilot" ||
    raw === "Device A · Director" ||
    raw === "Device B · Pilot" ||
    raw.startsWith("Radio #");
  if (isDefaultSlotLabel) {
    return `Device ${slot.id} · ${formatPublicDeviceTitle(slot.formFactor)}`;
  }
  return raw;
}

function updateMobileSlotGeometryInPlace(slotId: SlotId): void {
  const slot = state.slots[slotId];
  if (!slot || !isMobileFormFactor(slot.formFactor)) return;
  const orient: DeviceOrientation = slot.orientation === "landscape" ? "landscape" : "portrait";
  const vpPreset = IS_LINK_DEMO ? "default" : slot.viewportPreset || "default";
  const dims = resolveMobileViewportSize(slot.formFactor, orient, vpPreset);

  const stage = document.querySelector<HTMLElement>(`[data-mobile-rig-stage="${slotId}"]`);
  const scaler = document.querySelector<HTMLElement>(`[data-mobile-scaler="${slotId}"]`);
  const chassis = document.querySelector<HTMLElement>(`[data-mobile-chassis="${slotId}"]`);
  const screen = chassis?.querySelector<HTMLElement>(".mobile-rig-screen");
  const iframe = document.querySelector<HTMLIFrameElement>(`iframe[data-fly-iframe="${slotId}"]`);
  const resBadge = document.querySelector<HTMLElement>(`[data-res-badge="${slotId}"]`);

  if (stage) stage.dataset.orientation = orient;
  if (scaler) {
    scaler.dataset.outerW = String(dims.outerWidth);
    scaler.dataset.outerH = String(dims.outerHeight);
  }
  if (chassis) {
    chassis.classList.toggle("is-portrait", orient === "portrait");
    chassis.classList.toggle("is-landscape", orient === "landscape");
    chassis.style.width = `${dims.outerWidth}px`;
    chassis.style.height = `${dims.outerHeight}px`;
    chassis.style.padding = `${dims.spec.bezelPx}px`;
    chassis.style.borderRadius = `${dims.spec.outerRadiusPx}px`;
    chassis.querySelectorAll<HTMLElement>(".mrig-hw-btn").forEach((b) => {
      b.style.display = orient === "landscape" ? "none" : "";
    });
    const island = chassis.querySelector<HTMLElement>(".mrig-dynamic-island");
    if (island) island.classList.toggle("is-landscape", orient === "landscape");
    const punch = chassis.querySelector<HTMLElement>(".mrig-punch-hole");
    if (punch) punch.classList.toggle("is-landscape", orient === "landscape");
    const statusbar = chassis.querySelector<HTMLElement>(".mrig-statusbar");
    if (statusbar && slot.formFactor === "iphone_16_pro") {
      statusbar.classList.toggle("has-island", orient === "portrait");
    }
  }
  if (screen) {
    screen.style.width = `${dims.width}px`;
    screen.style.height = `${dims.height}px`;
    screen.style.borderRadius = `${dims.spec.screenRadiusPx}px`;
  }
  if (iframe) {
    iframe.width = String(dims.width);
    iframe.height = String(dims.height);
    iframe.style.width = `${dims.width}px`;
    iframe.style.height = `${dims.height}px`;
  }
  if (resBadge) {
    resBadge.textContent = `${dims.width}×${dims.height} ${dims.spec.badgeOs}`;
  }
  document
    .querySelectorAll<HTMLButtonElement>(`[data-act="set-orientation"][data-slot="${slotId}"]`)
    .forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.orient === orient);
    });
  const grid = document.querySelector<HTMLElement>('[data-testid="etx-workbench-grid"]');
  if (grid && !state.dualHandsets) {
    grid.classList.toggle(
      "has-wide-device",
      isTabletFormFactor(state.slots.A.formFactor) ||
        (isMobileFormFactor(state.slots.A.formFactor) && state.slots.A.orientation === "landscape")
    );
  }
  postToMobileSlot(slotId, "set-device-meta", {
    platform: dims.spec.platform,
    device: slot.formFactor,
    orientation: orient,
  });
  syncAllMobileRigScales(IS_LINK_DEMO);
}

function renderHandsetCard(slot) {
  const activeAsset = state.scripts.find((s) => s.name === slot.scriptName) || state.scripts[0];
  if (activeAsset) slot.scriptName = activeAsset.name;
  const isMobile = isMobileFormFactor(slot.formFactor);
  const isMono = !isMobile && slot.formFactor !== "tx16s_color";
  const orientation: DeviceOrientation = slot.orientation === "landscape" ? "landscape" : "portrait";
  const vpPreset = slot.viewportPreset || "default";
  const mobileDims = isMobile
    ? resolveMobileViewportSize(slot.formFactor, orientation, IS_LINK_DEMO ? "default" : vpPreset)
    : null;
  const armed = Boolean(slot.vm ? slot.vm.ch5Armed : slot.ch5Armed);
  const offline = Boolean(slot.vm ? slot.vm.linkOffline : slot.linkOffline);
  const modelTag = mobileDims
    ? `${mobileDims.width}×${mobileDims.height} ${mobileDims.spec.badgeOs}`
    : isMono
      ? slot.formFactor === "boxer_mono"
        ? "128×64 1-BIT"
        : "212×64 1-BIT"
      : "480×272 IPS";
  const chassisName = isMono
    ? slot.formFactor === "boxer_mono"
      ? "RADIOMASTER BOXER · EDGETX 2.10"
      : "TARANIS X9D · EDGETX 2.10"
    : "RADIOMASTER TX16S · EDGETX 2.10";

  const seen = new Set();
  const uidOpts = [];
  for (const p of state.pilots) {
    const raw = String(p.elrsRadioUid || p.elrsGogglesUid || "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
    if (raw.length === 12 && !seen.has(raw)) {
      seen.add(raw);
      uidOpts.push({ uid: raw, label: `${p.callsign} (${raw.slice(0, 6)}…)` });
    }
  }
  for (const pr of PRESET_RADIO_UIDS) {
    if (!seen.has(pr.uid)) {
      seen.add(pr.uid);
      uidOpts.push(pr);
    }
  }
  if (slot.uidHex && !seen.has(slot.uidHex)) {
    const lbl = slot.bindingPhrase ? `Phrase "${slot.bindingPhrase}" (${slot.uidHex})` : `Custom (${slot.uidHex})`;
    uidOpts.unshift({ uid: slot.uidHex, label: lbl });
  }

  const publicDeviceTitle = formatPublicDeviceTitle(slot.formFactor);
  const headerName = IS_LINK_DEMO ? publicDeviceTitle : formatStudioSlotLabel(slot);

  return `
    <section class="handset-card ${!isMobile && state.activeSlot === slot.id ? "is-kb-target" : ""}" data-handset-card="${slot.id}" data-device-kind="${isMobile ? "mobile" : "radio"}" data-testid="sim-edgetx-handset-${slot.id}">
      <header class="handset-head">
        <div class="handset-head-left">
          <span class="status-dot ${offline ? "is-down" : "is-up"}" data-link-dot="${slot.id}"></span>
          <span class="handset-name" data-slot-title="${slot.id}">${esc(headerName)}</span>
          ${!IS_LINK_DEMO && !isMobile && activeAsset ? `<span class="handset-script-tag mono">${esc(activeAsset.name)}</span>` : ""}
          ${!IS_LINK_DEMO && isMobile ? `<span class="handset-script-tag mono">/fly/</span>` : ""}
        </div>
        <div class="handset-head-right">
          ${
            IS_LINK_DEMO
              ? ""
              : `${
                  isMobile
                    ? ""
                    : `<span class="kb-pill mono" title="Click handset to direct keyboard controls (Up/Down: Jog wheel, Enter: Jog enter, Left/Right: Page prev/next, Backspace/Esc: Return)">${state.activeSlot === slot.id ? "KEYS ACTIVE" : "KEYS"}</span>`
                }
                 <span class="badge mono handset-res-badge" data-res-badge="${slot.id}">${esc(modelTag)}</span>`
          }
          <button
            type="button"
            class="btn btn-sm"
            data-testid="etx-${slot.id}-wipe"
            data-act="wipe-radio"
            data-slot="${slot.id}"
            title="${esc(lt("link_sim.wipe_radio_title"))}"
            aria-label="${esc(lt("link_sim.wipe_radio"))}"
          >
            ${ICONS.trash(13)}
            <span>${esc(lt("link_sim.wipe_radio"))}</span>
          </button>
        </div>
      </header>

      <div class="handset-config-bar">
        ${
          IS_LINK_DEMO || isMobile || state.scripts.length <= 1
            ? ""
            : `<label class="cfg-field">
                <span>Lua Tool</span>
                <select class="input" data-testid="etx-${slot.id}-script" data-field="script" data-slot="${slot.id}">
                  ${state.scripts.map((s) => `<option value="${esc(s.name)}" ${s.name === slot.scriptName ? "selected" : ""}>${esc(s.title)}</option>`).join("")}
                </select>
              </label>`
        }
        <label class="cfg-field">
          <span>${esc(lt("link_sim.transmitter"))}</span>
          <select class="input" data-testid="etx-${slot.id}-form" data-field="form" data-slot="${slot.id}">
            <optgroup label="${esc(lt("link_sim.group_radios"))}">
              <option value="tx16s_color" ${slot.formFactor === "tx16s_color" ? "selected" : ""}>RadioMaster TX16S (480×272 Touch)</option>
              <option value="boxer_mono" ${slot.formFactor === "boxer_mono" ? "selected" : ""}>RadioMaster Boxer (128×64)</option>
              ${
                IS_LINK_DEMO
                  ? ""
                  : `<option value="x9d_mono" ${slot.formFactor === "x9d_mono" ? "selected" : ""}>Taranis X9D (212×64)</option>`
              }
            </optgroup>
            <optgroup label="${esc(lt("link_sim.group_phones"))}">
              <option value="pixel_9" ${slot.formFactor === "pixel_9" ? "selected" : ""}>Google Pixel 9 (412×915)</option>
              <option value="iphone_16_pro" ${slot.formFactor === "iphone_16_pro" ? "selected" : ""}>iPhone 16 Pro (393×852)</option>
            </optgroup>
            <optgroup label="${esc(lt("link_sim.group_tablets"))}">
              <option value="ipad_air" ${slot.formFactor === "ipad_air" ? "selected" : ""}>iPad Air (820×1180)</option>
              <option value="pixel_tablet" ${slot.formFactor === "pixel_tablet" ? "selected" : ""}>Pixel Tablet (800×1280)</option>
            </optgroup>
          </select>
        </label>
        <label class="cfg-field">
          <span>${esc(lt("link_sim.pilot"))}</span>
          <select class="input" data-testid="etx-${slot.id}-pilot" data-field="pilot" data-slot="${slot.id}">
            ${renderPilotOptionsHtml(slot)}
          </select>
        </label>
        ${
          isMobile
            ? `<div class="cfg-field">
                <span>${esc(lt("link_sim.orientation"))}</span>
                <div class="segmented cfg-segmented" role="group" data-testid="etx-${slot.id}-orientation" aria-label="${esc(lt("link_sim.orientation"))}">
                  <button type="button" class="${orientation === "portrait" ? "is-active" : ""}" data-testid="etx-${slot.id}-orient-portrait" data-act="set-orientation" data-orient="portrait" data-slot="${slot.id}">${esc(lt("link_sim.portrait"))}</button>
                  <button type="button" class="${orientation === "landscape" ? "is-active" : ""}" data-testid="etx-${slot.id}-orient-landscape" data-act="set-orientation" data-orient="landscape" data-slot="${slot.id}">${esc(lt("link_sim.landscape"))}</button>
                </div>
              </div>
              ${
                IS_LINK_DEMO
                  ? ""
                  : `<label class="cfg-field">
                      <span>${esc(lt("link_sim.viewport"))}</span>
                      <select class="input" data-testid="etx-${slot.id}-viewport" data-field="viewport" data-slot="${slot.id}">
                        ${MOBILE_VIEWPORT_PRESETS.map(
                          (vp) =>
                            `<option value="${esc(vp.id)}" ${vp.id === vpPreset ? "selected" : ""}>${esc(vp.label)}</option>`
                        ).join("")}
                      </select>
                    </label>`
              }`
            : `<label class="cfg-field">
                <span>${esc(lt("link_sim.elrs_binding_phrase"))}</span>
                <div class="etx-phrase-wrap ${slot.phraseEditing ? "is-editing" : "is-locked"}">
                  <input
                    type="text"
                    class="input etx-phrase-input ${slot.phraseEditing ? "" : "is-readonly"}"
                    data-testid="etx-${slot.id}-phrase"
                    data-field="phrase"
                    data-slot="${slot.id}"
                    data-original-value="${esc(slot.bindingPhrase || "")}"
                    value="${esc(slot.bindingPhrase || "")}"
                    placeholder="${slot.uidHex && !slot.bindingPhrase ? `UID ${esc(formatElrsUidColon(slot.uidHex))}` : "Not set"}"
                    ${slot.phraseEditing ? "" : "readonly"}
                    autocomplete="off"
                    spellcheck="false"
                  />
                  <button
                    type="button"
                    class="etx-inline-field-btn"
                    data-testid="etx-${slot.id}-edit-phrase"
                    data-act="${slot.phraseEditing ? "commit-phrase" : "edit-phrase"}"
                    data-slot="${slot.id}"
                    title="${slot.phraseEditing ? "Apply binding phrase" : "Edit binding phrase"}"
                    aria-label="${slot.phraseEditing ? "Apply binding phrase" : "Edit binding phrase"}"
                  >
                    ${slot.phraseEditing ? ICONS.check(15) : ICONS.pencil(14)}
                  </button>
                </div>
              </label>`
        }
        ${
          IS_LINK_DEMO || isMobile
            ? ""
            : `<label class="cfg-field">
                <span>ExpressLRS UID</span>
                <select class="input mono" data-testid="etx-${slot.id}-uid" data-field="uid" data-slot="${slot.id}">
                  ${uidOpts.map((u) => `<option value="${esc(u.uid)}" ${u.uid === slot.uidHex ? "selected" : ""}>${esc(u.label)}</option>`).join("")}
                </select>
              </label>`
        }
        ${
          !IS_LINK_DEMO && isMono
            ? `<label class="cfg-field">
                <span>Display Panel</span>
                <select class="input" data-testid="etx-${slot.id}-backlight" data-field="backlight" data-slot="${slot.id}">
                  <option value="boxer_lcd" ${slot.backlight === "boxer_lcd" ? "selected" : ""}>Boxer FSTN LCD</option>
                  <option value="white_oled" ${slot.backlight === "white_oled" ? "selected" : ""}>White OLED</option>
                  <option value="classic_lcd" ${slot.backlight === "classic_lcd" ? "selected" : ""}>Reflective STN LCD</option>
                  <option value="ice_blue" ${slot.backlight === "ice_blue" ? "selected" : ""}>Ice-Blue Backlight</option>
                  <option value="amber" ${slot.backlight === "amber" ? "selected" : ""}>Amber Backlight</option>
                </select>
              </label>`
            : ""
        }
      </div>

      <div class="handset-stage-well" tabindex="0" data-testid="etx-${slot.id}-bezel" data-bezel="${slot.id}">
        <div class="etx-screen-center">
          ${
            isMobile
              ? renderMobileStudioRigHtml({
                  slotId: slot.id,
                  formFactor: slot.formFactor,
                  orientation,
                  viewportPreset: IS_LINK_DEMO ? "default" : vpPreset,
                  iframeSrc: buildSlotFlyIframeSrc(slot),
                })
              : slot.formFactor === "tx16s_color"
              ? `<div class="tx16s-studio-rig">
                  <div class="tx16s-studio-lcd">
                    <canvas data-testid="etx-${slot.id}-canvas" data-canvas="${slot.id}"></canvas>
                  </div>
                  <div class="tx16s-studio-svg" aria-hidden="true">${getTx16sConsoleSvg(state.theme)}</div>
                  <div class="tx16s-studio-sheen" aria-hidden="true"></div>
                  <div class="tx16s-studio-touch" data-touch-surface="${slot.id}">
                    <div class="etx-hitbox-layer" data-hitlayer="${slot.id}"></div>
                  </div>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-sys" data-hw="sys" data-slot="${slot.id}" title="SYS" aria-label="SYS Key" style="left:3.37%;top:5.44%;width:14.08%;height:10.89%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-exit" data-hw="exit" data-slot="${slot.id}" title="RETURN (Backspace / Esc)" aria-label="Return / Back (Backspace or Escape)" style="left:6.73%;top:22.18%;width:9.18%;height:8.47%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-next-page" data-hw="next_page" data-slot="${slot.id}" title="PAGE > (Right Arrow)" aria-label="Next Page (Right Arrow)" style="left:6.73%;top:35.28%;width:9.18%;height:8.47%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-prev-page" data-hw="prev_page" data-slot="${slot.id}" title="PAGE < (Left Arrow)" aria-label="Previous Page (Left Arrow)" style="left:6.73%;top:48.39%;width:9.18%;height:8.47%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-tele" data-hw="${IS_LINK_DEMO ? "exit" : "link"}" data-slot="${slot.id}" title="${IS_LINK_DEMO ? "TELE" : "TELE (Toggle Link)"}" aria-label="TELE Key" style="left:6.73%;top:61.49%;width:9.18%;height:8.47%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-hw="next_page" data-slot="${slot.id}" title="MDL" aria-label="MDL Key" style="left:82.55%;top:5.65%;width:14.08%;height:10.89%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-prev" data-hw="prev" data-slot="${slot.id}" title="Jog Up / Previous (Up Arrow)" aria-label="Scroll Roller Previous (Up Arrow)" style="left:81.4%;top:27.02%;width:4.5%;height:35.08%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-enter" data-hw="enter" data-slot="${slot.id}" title="Jog Enter (Enter)" aria-label="Roller Press (Enter)" style="left:85.9%;top:27.02%;width:4.7%;height:35.08%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-next" data-hw="next" data-slot="${slot.id}" title="Jog Down / Next (Down Arrow)" aria-label="Scroll Roller Next (Down Arrow)" style="left:90.6%;top:27.02%;width:4.5%;height:35.08%"></button>
                </div>`
              : slot.formFactor === "boxer_mono"
                ? `<div class="boxer-studio-rig">
                    <div class="boxer-studio-lcd">
                      <canvas data-testid="etx-${slot.id}-canvas" data-canvas="${slot.id}"></canvas>
                    </div>
                    <div class="tx16s-studio-svg" aria-hidden="true">${getBoxerConsoleSvg(state.theme)}</div>
                    <div class="boxer-studio-sheen" aria-hidden="true"></div>
                    <div class="boxer-studio-touch" data-touch-surface="${slot.id}">
                      <div class="etx-hitbox-layer" data-hitlayer="${slot.id}"></div>
                    </div>
                    <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-sys" data-hw="sys" data-slot="${slot.id}" title="SYS" aria-label="SYS Key" style="left:2.36%;top:5.71%;width:10.66%;height:14.40%"></button>
                    <button type="button" class="tx16s-studio-hotspot is-pill" data-testid="etx-${slot.id}-exit" data-hw="exit" data-slot="${slot.id}" title="RETURN (Backspace / Esc)" aria-label="Return / Back (Backspace or Escape)" style="left:10.66%;top:21.20%;width:10.25%;height:10.87%"></button>
                    <button type="button" class="tx16s-studio-hotspot is-pill" data-testid="etx-${slot.id}-next-page" data-hw="next_page" data-slot="${slot.id}" title="PAGE > (Right Arrow)" aria-label="Next Page (Right Arrow)" style="left:10.66%;top:36.14%;width:10.25%;height:10.87%"></button>
                    <button type="button" class="tx16s-studio-hotspot is-pill" data-testid="etx-${slot.id}-prev-page" data-hw="prev_page" data-slot="${slot.id}" title="PAGE < (Left Arrow)" aria-label="Previous Page (Left Arrow)" style="left:10.66%;top:51.09%;width:10.25%;height:10.87%"></button>
                    <button type="button" class="tx16s-studio-hotspot is-pill" data-testid="etx-${slot.id}-tele" data-hw="${IS_LINK_DEMO ? "exit" : "link"}" data-slot="${slot.id}" title="${IS_LINK_DEMO ? "TELE" : "TELE (Toggle Link)"}" aria-label="TELE Key" style="left:10.66%;top:66.03%;width:10.25%;height:10.87%"></button>
                    <button type="button" class="tx16s-studio-hotspot" data-hw="next_page" data-slot="${slot.id}" title="MDL" aria-label="MDL Key" style="left:86.99%;top:5.71%;width:10.66%;height:14.40%"></button>
                    <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-prev" data-hw="prev" data-slot="${slot.id}" title="Jog Up / Previous (Up Arrow)" aria-label="Scroll Roller Previous (Up Arrow)" style="left:77.2%;top:28.26%;width:4.6%;height:42.39%"></button>
                    <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-enter" data-hw="enter" data-slot="${slot.id}" title="Jog Enter (Enter)" aria-label="Roller Press (Enter)" style="left:81.8%;top:28.26%;width:4.3%;height:42.39%"></button>
                    <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-next" data-hw="next" data-slot="${slot.id}" title="Jog Down / Next (Down Arrow)" aria-label="Scroll Roller Next (Down Arrow)" style="left:86.1%;top:28.26%;width:4.6%;height:42.39%"></button>
                  </div>`
                : `<div class="etx-radio-faceplate">
                  <div class="etx-side-bank etx-side-left" role="group" aria-label="Navigation Keys">
                    <button type="button" class="etx-key etx-side-btn" data-testid="etx-${slot.id}-sys" data-hw="sys" data-slot="${slot.id}" aria-label="SYS Menu">
                      <span>SYS</span>
                    </button>
                    <button type="button" class="etx-key etx-side-btn" data-testid="etx-${slot.id}-exit" data-hw="exit" data-slot="${slot.id}" aria-label="Return / Back (Escape)">
                      <span>RETURN</span>
                    </button>
                    <button type="button" class="etx-key etx-side-btn" data-testid="etx-${slot.id}-prev-page" data-hw="prev_page" data-slot="${slot.id}" aria-label="Previous Page (ArrowLeft / PageUp)">
                      ${ICONS.chevronLeft(12)}<span>PAGE</span>
                    </button>
                    <button type="button" class="etx-key etx-side-btn" data-testid="etx-${slot.id}-next-page" data-hw="next_page" data-slot="${slot.id}" aria-label="Next Page (ArrowRight / PageDown)">
                      <span>PAGE</span>${ICONS.chevronRight(12)}
                    </button>
                  </div>

                  <div class="etx-screen-housing is-mono-housing">
                    <div class="etx-housing-brand">
                      <span>${chassisName}</span>
                      <span>SLAPRF-LINK 1.2</span>
                    </div>
                    <div class="etx-canvas-frame">
                      <canvas data-testid="etx-${slot.id}-canvas" data-canvas="${slot.id}"></canvas>
                      <div class="etx-hitbox-layer" data-hitlayer="${slot.id}"></div>
                    </div>
                  </div>

                  <div class="etx-side-bank etx-side-right">
                    <div class="etx-roller-group" role="group" aria-label="Scroll Roller">
                      <button type="button" class="etx-roller-btn" data-testid="etx-${slot.id}-prev" data-hw="prev" data-slot="${slot.id}" aria-label="Roll Left / Previous (ArrowLeft)">
                        ${ICONS.chevronLeft(14)}
                      </button>
                      <button type="button" class="etx-roller-btn is-press" data-testid="etx-${slot.id}-enter" data-hw="enter" data-slot="${slot.id}" aria-label="Roller Press (Enter)">
                        ${ICONS.enter(11)}<span>ENTER</span>
                      </button>
                      <button type="button" class="etx-roller-btn" data-testid="etx-${slot.id}-next" data-hw="next" data-slot="${slot.id}" aria-label="Roll Right / Next (ArrowRight)">
                        ${ICONS.chevronRight(14)}
                      </button>
                    </div>
                  </div>
                </div>`
          }
        </div>

        ${
          isMobile
            ? ""
            : `<div class="etx-mobile-deck" role="group" aria-label="Mobile Radio Navigation & Touch Jog Wheel">
                <button type="button" class="etx-mdeck-btn" data-testid="etx-${slot.id}-m-sys" data-hw="sys" data-slot="${slot.id}" title="EdgeTX System Menu (SYS)" aria-label="EdgeTX System Menu (SYS)">
                  <span>SYS</span>
                </button>
                <button type="button" class="etx-mdeck-btn" data-testid="etx-${slot.id}-m-exit" data-hw="exit" data-slot="${slot.id}" title="Return / Back" aria-label="Return / Back">
                  <span>RTN</span>
                </button>
                <button type="button" class="etx-mdeck-btn" data-testid="etx-${slot.id}-m-prev-page" data-hw="prev_page" data-slot="${slot.id}" title="Previous Page" aria-label="Previous Page">
                  ${ICONS.chevronLeft(12)}<span>PG</span>
                </button>
                <div
                  class="etx-mobile-jog"
                  role="slider"
                  tabindex="0"
                  aria-label="Swipe left or right to roll jog wheel, tap to press Enter, hold for Long Enter"
                  data-testid="etx-${slot.id}-mobile-jog"
                  data-mobile-jog="${slot.id}"
                >
                  <span class="etx-mobile-jog-arrow" aria-hidden="true">${ICONS.chevronLeft(13)}</span>
                  <span class="etx-mobile-jog-hint">${isMono ? "SWIPE JOG · TAP ENT" : "SWIPE JOG · ENT"}</span>
                  <span class="etx-mobile-jog-arrow" aria-hidden="true">${ICONS.chevronRight(13)}</span>
                </div>
                <button type="button" class="etx-mdeck-btn" data-testid="etx-${slot.id}-m-next-page" data-hw="next_page" data-slot="${slot.id}" title="Next Page" aria-label="Next Page">
                  <span>PG</span>${ICONS.chevronRight(12)}
                </button>
              </div>`
        }

        ${
          IS_LINK_DEMO
            ? `<div class="etx-state-bar" role="group" aria-label="${esc(lt("link_sim.arm_title"))}">
                <div class="etx-key-cluster">
                  <button type="button" class="etx-key ${armed ? "is-armed" : ""}" data-testid="etx-${slot.id}-arm" data-hw="arm" data-slot="${slot.id}" title="${esc(lt("link_sim.arm_title"))}" aria-label="${esc(lt("link_sim.arm_title"))}">
                    <span class="dot ${armed ? "is-live" : "is-hollow"}" style="${armed ? "--c:var(--warn)" : ""}"></span>
                    <span>${esc(armed ? lt("link_sim.disarm") : lt("link_sim.arm"))}</span>
                  </button>
                  ${
                    isMobile
                      ? ""
                      : `<button type="button" class="etx-key ${slot.screenUnlocked ? "is-armed" : ""}" data-testid="etx-${slot.id}-unlock" data-hw="unlock" data-slot="${slot.id}" title="Override radio screen arm-lock while keeping the simulated drone armed" aria-label="Override Screen Arm Lock">
                          <span class="dot ${slot.screenUnlocked ? "is-live" : "is-hollow"}" style="${slot.screenUnlocked ? "--c:var(--good)" : ""}"></span>
                          <span>${slot.screenUnlocked ? "UNLOCKED" : "UNLOCK"}</span>
                        </button>`
                  }
                </div>
              </div>`
            : isMobile
              ? `<div class="etx-state-bar" role="group" aria-label="Simulator State Controls">
                  <div class="etx-key-cluster">
                    <button type="button" class="etx-key ${armed ? "is-armed" : ""}" data-testid="etx-${slot.id}-arm" data-hw="arm" data-slot="${slot.id}" title="${esc(lt("link_sim.arm_title"))}" aria-label="${esc(lt("link_sim.arm_title"))}">
                      <span class="dot ${armed ? "is-live" : "is-hollow"}" style="${armed ? "--c:var(--warn)" : ""}"></span>
                      <span>${esc(armed ? lt("link_sim.disarm") : lt("link_sim.arm"))}</span>
                    </button>
                    <button type="button" class="etx-key ${offline ? "is-offline" : ""}" data-testid="etx-${slot.id}-link" data-hw="link" data-slot="${slot.id}" aria-label="Simulate Server / Wi-Fi Link Drop">
                      <span class="dot ${offline ? "is-live" : "is-hollow"}" style="${offline ? "--c:var(--bad)" : "--c:var(--good)"}"></span>
                      <span>${offline ? "LINK OFF" : "LINK ON"}</span>
                    </button>
                  </div>
                </div>`
              : `<div class="etx-state-bar" role="group" aria-label="Simulator State Controls">
                <div class="etx-key-cluster">
                  <button type="button" class="etx-key ${armed ? "is-armed" : ""}" data-testid="etx-${slot.id}-arm" data-hw="arm" data-slot="${slot.id}" title="${esc(lt("link_sim.arm_title"))}" aria-label="${esc(lt("link_sim.arm_title"))}">
                    <span class="dot ${armed ? "is-live" : "is-hollow"}" style="${armed ? "--c:var(--warn)" : ""}"></span>
                    <span>${esc(armed ? lt("link_sim.disarm") : lt("link_sim.arm"))}</span>
                  </button>
                  <button type="button" class="etx-key ${slot.screenUnlocked ? "is-armed" : ""}" data-testid="etx-${slot.id}-unlock" data-hw="unlock" data-slot="${slot.id}" title="Override radio screen arm-lock while keeping the simulated drone armed" aria-label="Override Screen Arm Lock">
                    <span class="dot ${slot.screenUnlocked ? "is-live" : "is-hollow"}" style="${slot.screenUnlocked ? "--c:var(--good)" : ""}"></span>
                    <span>${slot.screenUnlocked ? "UNLOCKED" : "UNLOCK"}</span>
                  </button>
                  <button type="button" class="etx-key ${offline ? "is-offline" : ""}" data-testid="etx-${slot.id}-link" data-hw="link" data-slot="${slot.id}" aria-label="Simulate Server / Wi-Fi Link Drop">
                    <span class="dot ${offline ? "is-live" : "is-hollow"}" style="${offline ? "--c:var(--bad)" : "--c:var(--good)" }"></span>
                    <span>${offline ? "LINK OFF" : "LINK ON"}</span>
                  </button>
                </div>
                <span class="etx-state-sep" aria-hidden="true"></span>
                <div class="etx-key-cluster">
                  <button type="button" class="etx-key ${slot.vm?.bpApActive ? "is-armed" : ""}" data-testid="etx-${slot.id}-bp-ap" data-hw="bp_ap" data-slot="${slot.id}" aria-label="Toggle Backpack Hotspot Mode">
                    <span class="dot ${slot.vm?.bpApActive ? "is-live" : "is-hollow"}" style="${slot.vm?.bpApActive ? "--c:var(--warn)" : ""}"></span>
                    <span>${slot.vm?.bpApActive ? "HOTSPOT ON" : "HOTSPOT"}</span>
                  </button>
                  <button type="button" class="etx-key" data-testid="etx-${slot.id}-bp-web" data-hw="bp_web" data-slot="${slot.id}" title="Open simulated Backpack Web Portal (${esc(`${window.location.origin}/backpack/`)})" aria-label="Open Simulated Backpack Config Portal">
                    <span>BP WEB</span>
                  </button>
                </div>
              </div>

              <div class="etx-hotspot-bar" data-testid="etx-${slot.id}-hotspot-bar" ${slot.vm?.bpApActive ? "" : "hidden"}>
                <span class="dot is-live" style="--c:var(--warn)" aria-hidden="true"></span>
                <span>Hotspot <span class="mono" data-testid="etx-${slot.id}-hotspot-ssid">${esc(slot.vm?.bpApSsid || `SlapRF Link ${String(slot.uidHex || "B607").slice(-4).toUpperCase()}`)}</span></span>
                <span class="etx-hotspot-sep" aria-hidden="true">·</span>
                <span>Portal: <a class="etx-hotspot-link mono" data-testid="etx-${slot.id}-hotspot-url" href="/backpack/" target="_blank" rel="noopener noreferrer">${esc(`${window.location.origin}/backpack/`)}</a></span>
              </div>

              <div class="etx-switch-bar" role="group" aria-label="Simulated Physical Radio Switches">
                ${getRadioSwitches(slot.formFactor).map((sw) => {
                  const val = Number(slot.vm?.switches?.[sw.id] ?? -1024);
                  const active = val > 200;
                  const mid = sw.kind === "3pos" && val === 0;
                  const posGlyph = sw.kind === "momentary" ? "●" : (active ? "↓" : (mid ? "–" : "↑"));
                  const title = sw.kind === "momentary"
                    ? `${sw.label} (Momentary — press & hold)`
                    : sw.kind === "2pos"
                      ? `${sw.label} (2-pos toggle)`
                      : `${sw.label} (3-pos toggle)`;
                  return `<button type="button" class="etx-key etx-sw-key ${sw.kind === "momentary" ? "is-mom" : ""} ${active ? "is-sw-active" : (mid ? "is-sw-mid" : "")}" data-testid="etx-${slot.id}-sw-${sw.id}" data-sw="${sw.id}" data-sw-kind="${sw.kind}" data-slot="${slot.id}" title="${title}" aria-label="${title}">
                    <span class="etx-sw-lbl">${sw.label}</span>
                    <span class="etx-sw-pos">${posGlyph}</span>
                  </button>`;
                }).join("")}
              </div>`
        }
      </div>

      <div class="etx-error-banner" data-testid="etx-${slot.id}-error" data-err="${slot.id}" hidden></div>

      ${
        isMobile && IS_LINK_DEMO
          ? ""
          : `<footer class="handset-foot ${IS_LINK_DEMO ? "is-kb-only" : ""}">
              ${
                isMobile
                  ? ""
                  : `<div class="etx-kb-hints" data-testid="etx-${slot.id}-kb-hints" aria-label="${esc(lt("link_sim.kb_shortcuts"))}">
                      <span class="etx-kb-hint"><kbd class="etx-kbd">↑</kbd><kbd class="etx-kbd">↓</kbd><span>${esc(lt("link_sim.kb_jog_wheel"))}</span></span>
                      <span class="etx-kb-hint"><kbd class="etx-kbd">Enter</kbd><span>${esc(lt("link_sim.kb_jog_enter"))}</span></span>
                      <span class="etx-kb-hint"><kbd class="etx-kbd">←</kbd><kbd class="etx-kbd">→</kbd><span>${esc(lt("link_sim.kb_page_prev_next"))}</span></span>
                      <span class="etx-kb-hint"><kbd class="etx-kbd">Backspace</kbd><span>${esc(lt("link_sim.kb_return"))}</span></span>
                    </div>`
              }
              ${
                IS_LINK_DEMO
                  ? ""
                  : `<div class="handset-foot-telemetry">
                      <span class="mono" data-testid="etx-${slot.id}-stats" data-stats="${slot.id}">${
                        isMobile
                          ? "HTTP BFF · Connecting Mobile Link…"
                          : "CRSF 0xCE · Initializing Lua 5.2 VM…"
                      }</span>
                      <span class="mono" data-uid-tag="${slot.id}">UID ${esc(slot.uidHex ? slot.uidHex.slice(0, 6) : "------")}</span>
                    </div>`
              }
            </footer>`
      }
    </section>
  `;
}

function renderStudio() {
  state.slots.A.vm?.dispose();
  state.slots.B.vm?.dispose();
  state.slots.A.vm = null;
  state.slots.B.vm = null;

  document.body.classList.toggle("is-stage", state.stageMode);
  document.body.classList.toggle("is-clean-stage", state.stageMode && state.hideTopBarInStage);

  const appEl = document.getElementById("app");
  const targetDisplay = effectiveSlaprfUrl();
  const iframeSrc = `${targetDisplay}/#${state.appRouteHash.startsWith("/") ? state.appRouteHash : "/" + state.appRouteHash}`;
  const linkInfo = formatLinkEngineBadge(linkDemoRuntime.getMode());

  appEl.innerHTML = `
    <header class="studio-topbar" data-testid="etx-workbench-toolbar">
      <div class="topbar-left">
        <a class="brand-lockup" href="${esc(targetDisplay)}/#/races" style="text-decoration:none" title="Open SlapRF">
          <span class="brand-mark">${ICONS.slaprf(22)}</span>
          <span>SlapRF</span>
        </a>
        <span class="crumb-sep">/</span>
        <span class="crumb-current">${esc(lt("link_sim.crumb"))}</span>
        ${
          state.stageMode
            ? ""
            : IS_LINK_DEMO
              ? `<span class="pill" data-testid="etx-link-engine-pill" title="Simulated EdgeTX handsets share the live SlapRF timing engine across open tabs">
                  <span class="dot ${linkInfo.live ? "is-live" : ""}" style="${linkInfo.live ? "--c:var(--good)" : "--c:var(--text-3)"}"></span>
                  <span data-link-engine-text="1">${esc(linkInfo.text)}</span>
                </span>`
              : `<label class="target-input-wrap" title="Upstream SlapRF Server URL">
                  <span class="status-dot is-up"></span>
                  <input type="text" data-testid="etx-target-input" placeholder="${esc(state.defaultTargetUrl)}" value="${esc(state.targetUrl)}" />
                </label>`
        }
      </div>

      <div class="topbar-right">
        ${
          IS_LINK_DEMO
            ? `<a class="btn btn-sm" href="${esc(targetDisplay)}/#/races" target="_blank" rel="noopener" data-testid="etx-open-main-app" title="${esc(lt("link_sim.open_slaprf"))}">
                ${ICONS.externalLink(13)}
                <span class="topbar-btn-label-desktop">${esc(lt("link_sim.open_slaprf"))}</span>
                <span class="topbar-btn-label-mobile">SlapRF</span>
              </a>`
            : `<div class="segmented" role="group" aria-label="Studio layout">
                <button type="button" class="${!state.stageMode && !state.splitApp ? "is-active" : ""}" data-act="mode-workbench">Workbench</button>
                <button type="button" class="${state.stageMode && !state.splitApp ? "is-active" : ""}" data-testid="etx-toggle-stage" data-act="toggle-stage">Stage</button>
                <button type="button" class="${state.splitApp ? "is-active" : ""}" data-testid="etx-toggle-split" data-act="toggle-split">Split App</button>
              </div>

              <div class="segmented" role="group" aria-label="Device count">
                <button type="button" class="${!state.dualHandsets ? "is-active" : ""}" data-act="set-single">${esc(lt("link_sim.one_device"))}</button>
                <button type="button" class="${state.dualHandsets ? "is-active" : ""}" data-testid="etx-toggle-dual" data-act="set-dual">${esc(lt("link_sim.two_devices"))}</button>
              </div>`
        }

        <button type="button" class="btn btn-sm btn-collapse-icon ${!state.soundMuted ? "btn-armed" : "btn-ghost"}" data-testid="etx-toggle-sound" data-act="toggle-sound" title="${esc(lt("link_sim.toggle_beeps"))}" aria-label="${esc(lt("link_sim.toggle_beeps"))}">
          ${state.soundMuted ? ICONS.volumeOff(14) : ICONS.volumeOn(14)}
          <span>${esc(state.soundMuted ? lt("link_sim.muted") : lt("link_sim.beeps"))}</span>
        </button>

        ${
          IS_LINK_DEMO
            ? ""
            : `<button type="button" class="btn btn-sm btn-collapse-icon ${state.paused ? "btn-armed" : "btn-ghost"}" data-testid="etx-toggle-pause" data-act="toggle-pause" title="Pause or resume Lua VMs">
                ${state.paused ? ICONS.play(13) : ICONS.pause(13)}
                <span>${state.paused ? "Resume" : "Pause"}</span>
              </button>`
        }

        <button type="button" class="btn btn-sm btn-collapse-icon" data-testid="etx-reload-scripts" data-act="reload" title="${esc(IS_LINK_DEMO ? lt("link_sim.restart_title") : "Reload simulated devices & Lua scripts")}" aria-label="${esc(lt("link_sim.restart"))}">
          ${ICONS.reset(13)}
          <span>${esc(lt("link_sim.restart"))}</span>
        </button>

        <div class="etx-lang-pill" title="${esc(lt("common.change_language"))}">
          ${ICONS.globe(13)}
          <select class="etx-lang-select" data-testid="etx-select-locale" aria-label="${esc(lt("common.change_language"))}">
            ${renderLinkLocaleOptionsHtml()}
          </select>
        </div>

        <button type="button" class="btn btn-sm btn-icon btn-ghost" data-act="toggle-theme" title="${esc(lt("link_sim.switch_theme"))}" aria-label="${esc(lt("link_sim.switch_theme"))}">
          ${state.theme === "light" ? ICONS.moon(14) : ICONS.sun(14)}
        </button>
      </div>
    </header>

    ${
      state.stageMode && state.hideTopBarInStage
        ? `<button type="button" class="btn btn-sm clean-stage-restore" data-act="show-chrome">Show Toolbar</button>`
        : ""
    }

    <main class="studio-outlet">
      <div class="workspace-layout ${state.splitApp ? "is-split" : ""}">
        ${
          state.splitApp
            ? `<section class="app-preview-pane" data-testid="etx-split-app-pane">
                <header class="app-preview-head">
                  <span class="mono muted">${esc(iframeSrc)}</span>
                  <div class="segmented">
                    <button type="button" class="${state.appRouteHash === "/races" ? "is-active" : ""}" data-app-route="/races">Races</button>
                    <button type="button" class="${state.appRouteHash === "/practice" ? "is-active" : ""}" data-app-route="/practice">Practice</button>
                    <button type="button" class="${state.appRouteHash === "/pilots" ? "is-active" : ""}" data-app-route="/pilots">Pilots</button>
                  </div>
                </header>
                <iframe src="${esc(iframeSrc)}" title="SlapRF Live Workspace" allow="screen-wake-lock; clipboard-read; clipboard-write"></iframe>
              </section>`
            : ""
        }

        <div class="workbench-grid ${state.dualHandsets ? "is-dual" : "is-single-hero"} ${(isMobileFormFactor(state.slots.A.formFactor) || (state.dualHandsets && isMobileFormFactor(state.slots.B.formFactor))) ? "has-mobile-device" : ""} ${!state.dualHandsets && (isTabletFormFactor(state.slots.A.formFactor) || (isMobileFormFactor(state.slots.A.formFactor) && state.slots.A.orientation === "landscape")) ? "has-wide-device" : ""} ${state.splitApp ? "is-stacked" : ""}" data-testid="etx-workbench-grid">
          ${renderHandsetCard(state.slots.A)}
          ${state.dualHandsets ? renderHandsetCard(state.slots.B) : ""}
        </div>
      </div>
    </main>
  `;

  scanCustomSelects(appEl || document);
  bootSlot("A");
  if (state.dualHandsets) bootSlot("B");
  syncAllMobileRigScales(IS_LINK_DEMO);
  window.requestAnimationFrame(() => syncAllMobileRigScales(IS_LINK_DEMO));
}

function bootSlot(slotId) {
  const slot = state.slots[slotId];
  if (slotId === "B" && !state.dualHandsets) return;
  if (isMobileFormFactor(slot.formFactor)) {
    slot.vm?.dispose();
    slot.vm = null;
    slot.mobileStats = null;
    return;
  }
  const asset = state.scripts.find((s) => s.name === slot.scriptName) || state.scripts[0];
  if (!asset) return;
  const canvas = document.querySelector(`canvas[data-canvas="${slotId}"]`);
  if (!canvas) return;

  slot.vm?.dispose();
  const vm = new VirtualEdgeTXHandsetVM({
    slotId: slot.id,
    uidHex: slot.uidHex,
    formFactor: slot.formFactor,
    monoBacklight: slot.backlight,
    soundMuted: state.soundMuted,
    ch5Armed: slot.ch5Armed,
    freshBoot: Boolean(slot.freshBoot),
    elrsUidSynced:
      typeof slot.elrsUidSynced === "boolean"
        ? slot.elrsUidSynced
        : !slot.freshBoot && IS_LINK_DEMO && !new URLSearchParams(window.location.search).has("aUnsynced"),
    screenUnlocked: Boolean(slot.screenUnlocked),
    linkOffline: slot.linkOffline,
    onBackpackStateChanged: (bp) => {
      let dirty = false;
      if (bp.wifiConnected && slot.freshBoot) {
        slot.freshBoot = false;
        dirty = true;
      }
      if (slot.elrsUidSynced !== bp.elrsUidSynced) {
        slot.elrsUidSynced = bp.elrsUidSynced;
        dirty = true;
      }
      if (bp.phrase) {
        slot.bindingPhrase = bp.phrase;
        if (bp.uidHex && bp.uidHex.length === 12) {
          rememberPhraseForUid(bp.uidHex, bp.phrase);
        }
        const phraseInput = document.querySelector<HTMLInputElement>(`input[data-testid="etx-${slot.id}-phrase"]`);
        if (phraseInput && !slot.phraseEditing) {
          phraseInput.value = bp.phrase;
          phraseInput.dataset.originalValue = bp.phrase;
        }
        dirty = true;
      }
      if (bp.uidHex && bp.uidHex.length === 12 && slot.uidHex !== bp.uidHex) {
        slot.uidHex = bp.uidHex;
        const known = lookupKnownPhraseForUid(bp.uidHex);
        if (known && !bp.phrase) slot.bindingPhrase = known;
        dirty = true;
      }
      if (dirty) {
        saveConfig();
        void refreshRosterPilotsInPlace();
      }
    },
    onRosterMaybeChanged: () => {
      void refreshRosterPilotsInPlace();
    },
    onServerArmedChanged: (armed) => {
      slot.ch5Armed = Boolean(armed);
      saveConfig();
      syncSlotArmButtonDom(slot.id, slot.ch5Armed);
    },
    onApModeChanged: (apOn) => {
      const btn = document.querySelector(`[data-testid="etx-${slot.id}-bp-ap"]`);
      if (btn) {
        btn.classList.toggle("is-armed", Boolean(apOn));
        const dot = btn.querySelector(".dot");
        if (dot) {
          dot.classList.toggle("is-live", Boolean(apOn));
          dot.classList.toggle("is-hollow", !apOn);
          dot.setAttribute("style", apOn ? "--c:var(--warn)" : "");
        }
        const sp = btn.querySelector("span:last-child");
        if (sp) sp.textContent = apOn ? "HOTSPOT ON" : "HOTSPOT";
      }
      const bar = document.querySelector<HTMLElement>(`[data-testid="etx-${slot.id}-hotspot-bar"]`);
      if (bar) {
        bar.hidden = !apOn;
        const ssidEl = bar.querySelector<HTMLElement>(`[data-testid="etx-${slot.id}-hotspot-ssid"]`);
        if (ssidEl) {
          ssidEl.textContent =
            slot.vm?.bpApSsid || `SlapRF Link ${String(slot.uidHex || "B607").slice(-4).toUpperCase()}`;
        }
      }
    },
    authRequired: Boolean(slot.authRequired),
    bootToHome: new URLSearchParams(window.location.search).get("boot") === "home",
    modelName: "DD OZR-5X",
    availableScripts: state.scripts,
    initialScriptName: asset.name,
    onScriptSelected: (picked) => {
      slot.scriptName = picked.name;
    },
    paused: state.paused,
    fluidCssSize: slot.formFactor === "tx16s_color" || slot.formFactor === "boxer_mono",
    minBackingScale: 3,
    getTargetHeader: () => normalizeSlaprfTargetUrl(state.targetUrl),
    getModules: () => state.modules,
    onStatsChanged: (st) => updateStatsDom(slotId, st),
    onHitboxesChanged: (hbs) => updateHitboxesDom(slotId, hbs),
    onLinkStateChanged: (isOff) => {
      slot.linkOffline = Boolean(isOff);
      saveConfig();
      const hdrDot = document.querySelector(`[data-link-dot="${slotId}"]`);
      if (hdrDot) {
        hdrDot.classList.toggle("is-down", slot.linkOffline);
        hdrDot.classList.toggle("is-up", !slot.linkOffline);
      }
      const btn = document.querySelector(`[data-testid="etx-${slotId}-link"]`);
      if (btn) {
        btn.classList.toggle("is-offline", slot.linkOffline);
        const dot = btn.querySelector(".dot");
        if (dot) dot.setAttribute("style", `--c:var(${slot.linkOffline ? "--bad" : "--good"})`);
        const sp = btn.querySelector("span:last-child");
        if (sp) sp.textContent = slot.linkOffline ? "LINK OFF" : "LINK ON";
      }
    },
  });
  slot.vm = vm;
  vm.attachCanvas(canvas);
  const touchSurface = document.querySelector(`[data-touch-surface="${slotId}"]`);
  const frame = touchSurface || canvas.closest(".etx-canvas-frame") || canvas;
  bindCanvasEvents(frame, slotId, canvas);
  vm.loadScript(asset.source);
}

function updateStatsDom(slotId, st) {
  const el = document.querySelector(`[data-stats="${slotId}"]`);
  if (el) {
    const pageHex = `0x${st.lastPageId.toString(16).toUpperCase()}`;
    el.textContent = `CRSF 0xCE · Page ${pageHex} (${st.lastByteLen}/56B) · RX:${st.framesRx} TX:${st.framesTx} · VTX:${st.lastVtxPush}`;
  }
  const bezel = document.querySelector(`[data-bezel="${slotId}"]`);
  if (bezel && st.lastHapticAtMs > 0 && Date.now() - st.lastHapticAtMs < 380) {
    bezel.classList.add("is-buzzing");
    window.setTimeout(() => bezel.classList.remove("is-buzzing"), 400);
  }
  const errEl = document.querySelector(`[data-err="${slotId}"]`);
  if (errEl) {
    const msg = st.luaError || st.crsfError;
    errEl.hidden = !msg;
    errEl.textContent = msg;
  }
}

function updateHitboxesDom(slotId, hitboxes) {
  const layer = document.querySelector(`[data-hitlayer="${slotId}"]`);
  const slot = state.slots[slotId];
  if (!layer || !slot.vm) return;
  const dims = slot.vm.getDimensions();
  if (!dims.isColor || !hitboxes || hitboxes.length === 0) {
    if (layer.dataset.hitSig !== "") {
      layer.innerHTML = "";
      layer.dataset.hitSig = "";
    }
    return;
  }
  const html = hitboxes
    .map((b, idx) => {
      const left = ((b.x / dims.width) * 100).toFixed(3);
      const top = ((b.y / dims.height) * 100).toFixed(3);
      const w = ((b.w / dims.width) * 100).toFixed(3);
      const h = ((b.h / dims.height) * 100).toFixed(3);
      const cx = Math.round(b.x + b.w / 2);
      const cy = Math.round(b.y + b.h / 2);
      const slug = slugify(b.target || b.label || `btn-${b.index}`);
      const z = Math.max(1, 1000 - idx);
      return `<button
        type="button"
        class="etx-touch-hitbox"
        data-testid="etx-${slotId}-touch-${esc(slug)}"
        data-etx-hit="${slotId}"
        data-etx-target="${esc(b.target)}"
        data-etx-label="${esc(b.label)}"
        data-etx-cx="${cx}"
        data-etx-cy="${cy}"
        aria-label="${esc(`Handset ${slotId}: ${b.target}`)}"
        style="left:${left}%;top:${top}%;width:${w}%;height:${h}%;z-index:${z}"
      >${esc(b.label)}</button>`;
    })
    .join("");
  // Only rebuild the hitbox DOM when the button layout/labels actually change, so CSS :hover
  // and :active states persist across Lua redraws instead of flashing on every frame.
  if (layer.dataset.hitSig === html) return;
  layer.dataset.hitSig = html;
  layer.innerHTML = html;
}

let suppressHitClickUntilMs = 0;
let lastMouseUpHitAtMs = 0;
let lastTouchInteractionAtMs = 0;

function bindCanvasEvents(surface, slotId, canvasEl) {
  if (surface.dataset.etxBound === slotId) return;
  surface.dataset.etxBound = slotId;
  const rectEl = canvasEl || surface;
  let downPt = null;
  let downOnHit = false;
  let downHitPt = null;
  let slideStarted = false;
  let wheelAccum = 0;
  let wheelResetAt = 0;
  const toLcd = (ptLike: { clientX: number; clientY: number }) => {
    const dims = state.slots[slotId].vm?.getDimensions() || { width: 480, height: 272 };
    const rect = rectEl.getBoundingClientRect();
    return {
      x: ((ptLike.clientX - rect.left) / Math.max(1, rect.width)) * dims.width,
      y: ((ptLike.clientY - rect.top) / Math.max(1, rect.height)) * dims.height,
    };
  };

  // Native mobile touch handling:
  // - On Color LCD (480x272): dispatches EdgeTX TOUCH_FIRST -> TOUCH_SLIDE -> TOUCH_BREAK/TAP, AND
  //   also maps vertical/horizontal swipes into jog-wheel steps when dragging on non-scrollable screens
  //   only if requested — native TOUCH_SLIDE already drives Color lists & carousels 1:1 with hardware.
  // - On Monochrome LCD (128x64 Boxer / 212x64 X9D): swiping directly on the screen rolls the jog
  //   wheel (VIRTUAL_NEXT / VIRTUAL_PREV every 18px), tapping presses VIRTUAL_ENTER, and holding
  //   480ms fires VIRTUAL_ENTER_LONG!
  let touchStartClient: { x: number; y: number } | null = null;
  let touchLastClient: { x: number; y: number } | null = null;
  let touchMonoAccum = 0;
  let touchLongFired = false;
  let touchLongTimer: number | null = null;

  const clearTouchLongTimer = () => {
    if (touchLongTimer !== null) {
      window.clearTimeout(touchLongTimer);
      touchLongTimer = null;
    }
  };

  surface.addEventListener(
    "touchstart",
    (ev: TouchEvent) => {
      if (ev.touches.length !== 1) return;
      lastTouchInteractionAtMs = Date.now();
      state.activeSlot = slotId;
      const vm = state.slots[slotId].vm;
      if (!vm) return;
      const t0 = ev.touches[0];
      touchStartClient = { x: t0.clientX, y: t0.clientY };
      touchLastClient = { x: t0.clientX, y: t0.clientY };
      touchMonoAccum = 0;
      touchLongFired = false;
      slideStarted = false;
      clearTouchLongTimer();

      if (!vm.getDimensions().isColor) {
        touchLongTimer = window.setTimeout(() => {
          touchLongTimer = null;
          touchLongFired = true;
          try { navigator.vibrate?.(12); } catch (_) {}
          state.slots[slotId].vm?.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER_LONG);
        }, 480);
        return;
      }

      downPt = toLcd(t0);
      const targetEl = document.elementFromPoint(t0.clientX, t0.clientY) || (ev.target instanceof Element ? ev.target : null);
      const hitEl = targetEl ? targetEl.closest("[data-etx-hit]") : null;
      downOnHit = Boolean(hitEl);
      downHitPt =
        hitEl instanceof HTMLElement
          ? { x: Number(hitEl.dataset.etxCx), y: Number(hitEl.dataset.etxCy) }
          : null;
      if (!downOnHit) {
        vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, downPt);
      }
    },
    { passive: true }
  );

  surface.addEventListener(
    "touchmove",
    (ev: TouchEvent) => {
      if (!touchStartClient || !touchLastClient || ev.touches.length !== 1) return;
      lastTouchInteractionAtMs = Date.now();
      const vm = state.slots[slotId].vm;
      if (!vm) return;
      const t0 = ev.touches[0];
      const totalDx = t0.clientX - touchStartClient.x;
      const totalDy = t0.clientY - touchStartClient.y;
      const stepDx = t0.clientX - touchLastClient.x;
      const stepDy = t0.clientY - touchLastClient.y;
      touchLastClient = { x: t0.clientX, y: t0.clientY };

      if (ev.cancelable) ev.preventDefault();

      if (!vm.getDimensions().isColor) {
        if (!slideStarted && Math.abs(totalDx) < 9 && Math.abs(totalDy) < 9) return;
        if (!slideStarted) {
          slideStarted = true;
          clearTouchLongTimer();
          touchMonoAccum = Math.abs(totalDy) >= Math.abs(totalDx) ? totalDy : totalDx;
        } else {
          touchMonoAccum += Math.abs(totalDy) >= Math.abs(totalDx) ? stepDy : stepDx;
        }
        const DETENT_PX = 18;
        while (touchMonoAccum >= DETENT_PX) {
          touchMonoAccum -= DETENT_PX;
          vm.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT);
        }
        while (touchMonoAccum <= -DETENT_PX) {
          touchMonoAccum += DETENT_PX;
          vm.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV);
        }
        return;
      }

      if (!downPt) return;
      const pt = toLcd(t0);
      const dx = pt.x - downPt.x;
      const dy = pt.y - downPt.y;
      if (!slideStarted && Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
      if (!slideStarted) {
        slideStarted = true;
        if (downOnHit) {
          vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, downPt);
        }
      }
      suppressHitClickUntilMs = Date.now() + 450;
      vm.pushEvent(EDGETX_EVENTS.TOUCH_SLIDE, pt);
    },
    { passive: false }
  );

  const finishTouch = (ev: TouchEvent, cancelled: boolean) => {
    if (!touchStartClient) return;
    lastTouchInteractionAtMs = Date.now();
    suppressHitClickUntilMs = Date.now() + 450;
    clearTouchLongTimer();
    const vm = state.slots[slotId].vm;
    const endTouch = (ev.changedTouches && ev.changedTouches[0]) || null;
    const endClient = endTouch ? { clientX: endTouch.clientX, clientY: endTouch.clientY } : { clientX: touchLastClient?.x || touchStartClient.x, clientY: touchLastClient?.y || touchStartClient.y };
    const wasSlide = slideStarted;
    const wasLong = touchLongFired;
    touchStartClient = null;
    touchLastClient = null;
    slideStarted = false;
    touchLongFired = false;

    if (!vm || cancelled) {
      downPt = null;
      downOnHit = false;
      downHitPt = null;
      return;
    }

    if (!vm.getDimensions().isColor) {
      if (!wasSlide && !wasLong) {
        vm.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER);
      }
      return;
    }

    const pt = toLcd(endClient);
    const dx = downPt ? pt.x - downPt.x : 0;
    const dy = downPt ? pt.y - downPt.y : 0;
    const wasHit = downOnHit;
    const hitPt = downHitPt;
    const startPt = downPt || pt;
    downPt = null;
    downOnHit = false;
    downHitPt = null;

    if (wasSlide || Math.abs(dx) > 34 || Math.abs(dy) > 34) {
      if (wasHit && !wasSlide) {
        vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, startPt);
      }
      vm.pushEvent(EDGETX_EVENTS.TOUCH_BREAK, {
        x: pt.x,
        y: pt.y,
        swipeLeft: dx < -34,
        swipeRight: dx > 34,
        swipeUp: dy < -34,
        swipeDown: dy > 34,
      });
    } else if (wasHit) {
      const tapPt = hitPt && Number.isFinite(hitPt.x) && Number.isFinite(hitPt.y) ? hitPt : pt;
      lastMouseUpHitAtMs = Date.now();
      vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, tapPt);
      vm.pushEvent(EDGETX_EVENTS.TOUCH_TAP, tapPt);
    } else {
      vm.pushEvent(EDGETX_EVENTS.TOUCH_TAP, pt);
    }
  };

  surface.addEventListener("touchend", (ev: TouchEvent) => finishTouch(ev, false));
  surface.addEventListener("touchcancel", (ev: TouchEvent) => finishTouch(ev, true));

  surface.addEventListener("mousedown", (ev) => {
    if (Date.now() - lastTouchInteractionAtMs < 500) return;
    state.activeSlot = slotId;
    const vm = state.slots[slotId].vm;
    if (!vm || !vm.getDimensions().isColor) return;
    downPt = toLcd(ev);
    slideStarted = false;
    const hitEl = ev.target instanceof Element ? ev.target.closest("[data-etx-hit]") : null;
    downOnHit = Boolean(hitEl);
    downHitPt = hitEl instanceof HTMLElement
      ? { x: Number(hitEl.dataset.etxCx), y: Number(hitEl.dataset.etxCy) }
      : null;
    // When clicking a [data-etx-hit] DOM button inside touchSurface, mouseup dispatches
    // TOUCH_FIRST + TOUCH_TAP once (even if updateHitboxesDom replaced innerHTML mid-click).
    if (!downOnHit) {
      vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, downPt);
    }
  });

  surface.addEventListener("mousemove", (ev) => {
    if (Date.now() - lastTouchInteractionAtMs < 500) return;
    if (!downPt) return;
    const vm = state.slots[slotId].vm;
    if (!vm || !vm.getDimensions().isColor) return;
    const pt = toLcd(ev);
    const dx = pt.x - downPt.x;
    const dy = pt.y - downPt.y;
    if (!slideStarted && Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
    if (!slideStarted) {
      slideStarted = true;
      if (downOnHit) {
        vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, downPt);
      }
    }
    suppressHitClickUntilMs = Date.now() + 260;
    vm.pushEvent(EDGETX_EVENTS.TOUCH_SLIDE, pt);
  });

  surface.addEventListener("mouseup", (ev) => {
    if (Date.now() - lastTouchInteractionAtMs < 500) return;
    const vm = state.slots[slotId].vm;
    if (!vm) return;
    if (!vm.getDimensions().isColor) {
      vm.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER);
      return;
    }
    const pt = toLcd(ev);
    const dx = downPt ? pt.x - downPt.x : 0;
    const dy = downPt ? pt.y - downPt.y : 0;
    const wasHit = downOnHit || Boolean(ev.target instanceof Element && ev.target.closest("[data-etx-hit]"));
    const hitPt = downHitPt;
    const wasSlide = slideStarted;
    const startPt = downPt || pt;
    downPt = null;
    downOnHit = false;
    downHitPt = null;
    slideStarted = false;
    if (wasSlide || Math.abs(dx) > 36 || Math.abs(dy) > 36) {
      suppressHitClickUntilMs = Date.now() + 260;
      if (wasHit && !wasSlide) {
        vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, startPt);
      }
      vm.pushEvent(EDGETX_EVENTS.TOUCH_BREAK, {
        x: pt.x,
        y: pt.y,
        swipeLeft: dx < -36,
        swipeRight: dx > 36,
        swipeUp: dy < -36,
        swipeDown: dy > 36,
      });
    } else if (wasHit) {
      const tapPt = hitPt && Number.isFinite(hitPt.x) && Number.isFinite(hitPt.y) ? hitPt : pt;
      lastMouseUpHitAtMs = Date.now();
      vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, tapPt);
      vm.pushEvent(EDGETX_EVENTS.TOUCH_TAP, tapPt);
    } else {
      vm.pushEvent(EDGETX_EVENTS.TOUCH_TAP, pt);
    }
  });

  surface.addEventListener(
    "wheel",
    (ev) => {
      const vm = state.slots[slotId].vm;
      if (!vm) return;
      const rawDelta = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
      if (rawDelta === 0) return;
      ev.preventDefault();
      const now = performance.now();
      if (now > wheelResetAt) wheelAccum = 0;
      wheelResetAt = now + 200;
      // Discrete mouse wheel notches (deltaMode !== 0 or |delta| >= 40) step immediately;
      // macOS trackpad smooth vertical or horizontal scroll accumulates fine pixel deltas into crisp roller detents.
      const dy = ev.deltaMode === 1 ? rawDelta * 28 : ev.deltaMode === 2 ? rawDelta * 120 : rawDelta;
      if (ev.deltaMode !== 0 || Math.abs(dy) >= 40) {
        wheelAccum = 0;
        vm.pushEvent(dy > 0 ? EDGETX_EVENTS.VIRTUAL_NEXT : EDGETX_EVENTS.VIRTUAL_PREV);
        return;
      }
      wheelAccum += dy;
      const notchPx = 24;
      while (Math.abs(wheelAccum) >= notchPx) {
        const dir = wheelAccum > 0 ? 1 : -1;
        wheelAccum -= dir * notchPx;
        vm.pushEvent(dir > 0 ? EDGETX_EVENTS.VIRTUAL_NEXT : EDGETX_EVENTS.VIRTUAL_PREV);
      }
    },
    { passive: false }
  );
}

function setActiveKeyboardSlot(slotId) {
  if (slotId !== "A" && slotId !== "B") return;
  if (slotId === "B" && !state.dualHandsets) return;
  if (state.activeSlot === slotId) return;
  state.activeSlot = slotId;
  document.querySelectorAll("[data-handset-card]").forEach((el) => {
    const isAct = el.getAttribute("data-handset-card") === slotId;
    el.classList.toggle("is-kb-target", isAct);
    const pill = el.querySelector(".kb-pill");
    if (pill) pill.textContent = isAct ? "KEYS ACTIVE" : "KEYS";
  });
}

document.addEventListener("mousedown", (ev) => {
  if (state.pipActive) return;
  const t = ev.target;
  if (!(t instanceof Element)) return;
  const card = t.closest("[data-handset-card]");
  if (card) {
    setActiveKeyboardSlot(card.getAttribute("data-handset-card"));
  }
});

document.addEventListener("click", async (ev) => {
  if (state.pipActive) return;
  const t = ev.target;
  if (!(t instanceof Element)) return;

  const hitBtn = t.closest("[data-etx-hit]");
  if (hitBtn) {
    if (Date.now() < suppressHitClickUntilMs || Date.now() - lastMouseUpHitAtMs < 120) {
      ev.preventDefault();
      return;
    }
    const slotId = hitBtn.dataset.etxHit === "B" ? "B" : "A";
    setActiveKeyboardSlot(slotId);
    const vm = state.slots[slotId].vm;
    if (!vm) return;
    const cx = Number(hitBtn.dataset.etxCx);
    const cy = Number(hitBtn.dataset.etxCy);
    vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, { x: cx, y: cy });
    vm.pushEvent(EDGETX_EVENTS.TOUCH_TAP, { x: cx, y: cy });
    hitBtn.blur();
    return;
  }

  const appRouteBtn = t.closest("[data-app-route]");
  if (appRouteBtn) {
    state.appRouteHash = appRouteBtn.dataset.appRoute;
    saveConfig();
    renderStudio();
    return;
  }

  const actBtn = t.closest("[data-act]");
  if (actBtn) {
    const act = actBtn.dataset.act;
    if (act === "reload") {
      await fetchMetaAndScripts();
      renderStudio();
    } else if (act === "mode-workbench") {
      state.stageMode = false;
      state.splitApp = false;
      state.hideTopBarInStage = false;
      saveConfig();
      renderStudio();
    } else if (act === "toggle-stage") {
      state.stageMode = !state.stageMode;
      if (state.stageMode) state.splitApp = false;
      else state.hideTopBarInStage = false;
      saveConfig();
      renderStudio();
    } else if (act === "show-chrome") {
      state.hideTopBarInStage = false;
      renderStudio();
    } else if (act === "toggle-split") {
      state.splitApp = !state.splitApp;
      if (state.splitApp) state.stageMode = false;
      saveConfig();
      renderStudio();
    } else if (act === "set-single") {
      state.dualHandsets = false;
      saveConfig();
      renderStudio();
    } else if (act === "set-dual") {
      state.dualHandsets = true;
      saveConfig();
      renderStudio();
    } else if (act === "toggle-pause") {
      state.paused = !state.paused;
      state.slots.A.vm?.setPaused(state.paused);
      state.slots.B.vm?.setPaused(state.paused);
      renderStudio();
    } else if (act === "toggle-sound") {
      state.soundMuted = !state.soundMuted;
      state.slots.A.vm?.setSoundMuted(state.soundMuted);
      state.slots.B.vm?.setSoundMuted(state.soundMuted);
      postToAllMobileSlots("set-muted", { muted: state.soundMuted });
      if (!state.soundMuted) {
        playWebBeep(1160, 26, false);
      }
      saveConfig();
      const sndBtn = actBtn as HTMLElement;
      sndBtn.classList.toggle("btn-armed", !state.soundMuted);
      sndBtn.classList.toggle("btn-ghost", state.soundMuted);
      sndBtn.innerHTML = `${state.soundMuted ? ICONS.volumeOff(14) : ICONS.volumeOn(14)}<span>${esc(
        state.soundMuted ? lt("link_sim.muted") : lt("link_sim.beeps")
      )}</span>`;
    } else if (act === "toggle-theme") {
      setTheme(state.theme === "light" ? "dark" : "light");
      actBtn.innerHTML = state.theme === "light" ? ICONS.moon(14) : ICONS.sun(14);
      postToAllMobileSlots("set-theme", { theme: state.theme });
      for (const sid of ["A", "B"] as SlotId[]) {
        if (sid === "B" && !state.dualHandsets) continue;
        const slot = state.slots[sid];
        const card = document.querySelector(`[data-handset-card="${sid}"]`);
        const svgHost = card?.querySelector(".tx16s-studio-svg");
        if (svgHost) {
          svgHost.innerHTML =
            slot.formFactor === "tx16s_color"
              ? getTx16sConsoleSvg(state.theme)
              : slot.formFactor === "boxer_mono"
                ? getBoxerConsoleSvg(state.theme)
                : svgHost.innerHTML;
        }
      }
    } else if (act === "set-orientation") {
      const slotId: SlotId = (actBtn as HTMLElement).dataset.slot === "B" ? "B" : "A";
      const nextOrient: DeviceOrientation =
        (actBtn as HTMLElement).dataset.orient === "landscape" ? "landscape" : "portrait";
      const slot = state.slots[slotId];
      if (slot && slot.orientation !== nextOrient) {
        slot.orientation = nextOrient;
        saveConfig();
        updateMobileSlotGeometryInPlace(slotId);
      }
    } else if (act === "wipe-radio") {
      const slotId: SlotId = actBtn.dataset.slot === "B" ? "B" : "A";
      openWipeRadioModal(slotId);
    } else if (act === "edit-phrase") {
      const slotId: SlotId = actBtn.dataset.slot === "B" ? "B" : "A";
      setPhraseEditingMode(slotId, true);
    } else if (act === "commit-phrase") {
      const slotId: SlotId = actBtn.dataset.slot === "B" ? "B" : "A";
      commitPhraseInput(slotId);
    }
    return;
  }

  const wipeCancelBtn = t.closest("[data-wipe-cancel]");
  if (wipeCancelBtn) {
    closeWipeRadioModal();
    return;
  }
  const wipeConfirmBtn = t.closest("[data-wipe-confirm]") as HTMLElement | null;
  if (wipeConfirmBtn) {
    const slotId: SlotId = wipeConfirmBtn.dataset.wipeConfirm === "B" ? "B" : "A";
    closeWipeRadioModal();
    await wipeHandsetSlot(slotId);
    return;
  }
  const wipeBackdrop = t.closest("[data-wipe-backdrop]");
  if (wipeBackdrop && t === wipeBackdrop) {
    closeWipeRadioModal();
    return;
  }

  const hwBtn = t.closest("[data-hw]") as HTMLElement | null;
  if (hwBtn) {
    const slotId: SlotId = hwBtn.dataset.slot === "B" ? "B" : "A";
    setActiveKeyboardSlot(slotId);
    const slot = state.slots[slotId];
    const vm = slot.vm;
    const hw = hwBtn.dataset.hw;
    hwBtn.blur();
    if (!vm && isMobileFormFactor(slot.formFactor)) {
      if (hw === "arm") {
        const nextArmed = !slot.ch5Armed;
        slot.manualArmOverride = true;
        slot.ch5Armed = nextArmed;
        saveConfig();
        syncSlotArmButtonDom(slotId, nextArmed);
        postToMobileSlot(slotId, "set-armed", { armed: nextArmed });
      } else if (hw === "link") {
        slot.linkOffline = !slot.linkOffline;
        saveConfig();
        postToMobileSlot(slotId, "set-link-offline", { offline: slot.linkOffline });
        const dotEl = document.querySelector(`[data-link-dot="${slotId}"]`);
        if (dotEl) {
          dotEl.classList.toggle("is-down", slot.linkOffline);
          dotEl.classList.toggle("is-up", !slot.linkOffline);
        }
        hwBtn.classList.toggle("is-offline", slot.linkOffline);
        const labelSpan = hwBtn.querySelector("span:last-child");
        const btnDot = hwBtn.querySelector(".dot");
        if (labelSpan) labelSpan.textContent = slot.linkOffline ? "LINK OFF" : "LINK ON";
        if (btnDot) {
          btnDot.classList.toggle("is-live", slot.linkOffline);
          btnDot.classList.toggle("is-hollow", !slot.linkOffline);
          btnDot.setAttribute("style", slot.linkOffline ? "--c:var(--bad)" : "--c:var(--good)");
        }
      }
      return;
    }
    if (!vm) return;
    if (hw === "sys") vm.pressSysKey();
    else if (hw === "prev") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV);
    else if (hw === "next") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT);
    else if (hw === "enter") {
      if (hwEnterLongFired) {
        hwEnterLongFired = false;
        return;
      }
      vm.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER);
    }
    else if (hw === "exit") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_EXIT);
    else if (hw === "next_page") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT_PAGE);
    else if (hw === "prev_page") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV_PAGE);
    else if (hw === "arm") {
      const nextArmed = !vm.ch5Armed;
      slot.manualArmOverride = true;
      slot.ch5Armed = nextArmed;
      vm.setCh5Armed(nextArmed, true);
      saveConfig();
      syncSlotArmButtonDom(slotId, nextArmed);
    } else if (hw === "unlock") {
      vm.screenUnlocked = !Boolean(vm.screenUnlocked);
      slot.screenUnlocked = vm.screenUnlocked;
      hwBtn.classList.toggle("is-armed", vm.screenUnlocked);
      const labelSpan = hwBtn.querySelector("span:last-child");
      const btnDot = hwBtn.querySelector(".dot");
      if (labelSpan) labelSpan.textContent = vm.screenUnlocked ? "UNLOCKED" : "UNLOCK";
      if (btnDot) {
        btnDot.classList.toggle("is-live", vm.screenUnlocked);
        btnDot.classList.toggle("is-hollow", !vm.screenUnlocked);
        btnDot.setAttribute("style", vm.screenUnlocked ? "--c:var(--good)" : "");
      }
      vm.scheduleImmediateStep();
    } else if (hw === "link") {
      slot.linkOffline = !Boolean(vm.linkOffline);
      vm.setLinkOffline(slot.linkOffline);
      const dotEl = document.querySelector(`[data-link-dot="${slotId}"]`);
      if (dotEl) {
        dotEl.classList.toggle("is-down", slot.linkOffline);
        dotEl.classList.toggle("is-up", !slot.linkOffline);
      }
      hwBtn.classList.toggle("is-offline", slot.linkOffline);
      const labelSpan = hwBtn.querySelector("span:last-child");
      const btnDot = hwBtn.querySelector(".dot");
      if (labelSpan) labelSpan.textContent = slot.linkOffline ? "LINK OFF" : "LINK ON";
      if (btnDot) {
        btnDot.classList.toggle("is-live", slot.linkOffline);
        btnDot.classList.toggle("is-hollow", !slot.linkOffline);
        btnDot.setAttribute("style", slot.linkOffline ? "--c:var(--bad)" : "--c:var(--good)");
      }
    } else if (hw === "bp_ap") {
      vm.setBackpackApMode(!Boolean(vm.bpApActive));
    } else if (hw === "bp_web") {
      if (!IS_LINK_DEMO) {
        window.open("/backpack/", "_blank", "noopener");
      }
    }
    return;
  }

  const swBtn = t.closest("[data-sw]");
  if (swBtn instanceof HTMLElement) {
    const slotId = swBtn.dataset.slot === "B" ? "B" : "A";
    const swId = String(swBtn.dataset.sw || "").toLowerCase();
    const kind = String(swBtn.dataset.swKind || "2pos");
    if (kind === "momentary") return; // handled by pointerdown / pointerup
    setActiveKeyboardSlot(slotId);
    const vm = state.slots[slotId]?.vm;
    if (!vm || !vm.switches) return;
    const cur = Number(vm.switches[swId] ?? -1024);
    let nxt = -1024;
    if (kind === "3pos") {
      if (!vm.switchDirs) vm.switchDirs = {};
      let dir = Number(vm.switchDirs[swId] || 1);
      if (cur < 0) {
        nxt = 0;
        dir = 1;
      } else if (cur > 0) {
        nxt = 0;
        dir = -1;
      } else {
        nxt = dir > 0 ? 1024 : -1024;
        dir = nxt > 0 ? -1 : 1;
      }
      vm.switchDirs[swId] = dir;
    } else {
      nxt = cur > 200 ? -1024 : 1024;
    }
    vm.switches[swId] = nxt;
    syncSwitchButtonDom(swBtn, kind, nxt);
    vm.scheduleImmediateStep();
  }
});

function syncSwitchButtonDom(btn: HTMLElement, kind: string, val: number) {
  const active = val > 200;
  const mid = kind === "3pos" && val === 0;
  btn.classList.toggle("is-sw-active", active);
  btn.classList.toggle("is-sw-mid", mid);
  const posEl = btn.querySelector(".etx-sw-pos");
  if (posEl) {
    posEl.textContent = kind === "momentary" ? "●" : (active ? "↓" : (mid ? "–" : "↑"));
  }
}

document.addEventListener("pointerdown", (ev) => {
  if (state.pipActive) return;
  const t = ev.target;
  if (!(t instanceof HTMLElement)) return;
  const swBtn = t.closest("[data-sw][data-sw-kind='momentary']");
  if (!(swBtn instanceof HTMLElement)) return;
  const slotId = swBtn.dataset.slot === "B" ? "B" : "A";
  const swId = String(swBtn.dataset.sw || "").toLowerCase();
  setActiveKeyboardSlot(slotId);
  const vm = state.slots[slotId]?.vm;
  if (!vm || !vm.switches) return;
  vm.switches[swId] = 1024;
  syncSwitchButtonDom(swBtn, "momentary", 1024);
  vm.scheduleImmediateStep();
  const release = () => {
    window.removeEventListener("pointerup", release);
    window.removeEventListener("pointercancel", release);
    if (vm.switches) vm.switches[swId] = -1024;
    syncSwitchButtonDom(swBtn, "momentary", -1024);
    vm.scheduleImmediateStep();
  };
  window.addEventListener("pointerup", release, { once: true });
  window.addEventListener("pointercancel", release, { once: true });
});

// Interactive Knurled Mobile Touch Jog Wheel (`[data-mobile-jog]`)
// Drag left/right to roll jog wheel (`VIRTUAL_PREV` / `VIRTUAL_NEXT`), tap center for `VIRTUAL_ENTER`
// (or left/right edge arrows for -1/+1 step), and hold 480ms for `VIRTUAL_ENTER_LONG`.
document.addEventListener("pointerdown", (ev: PointerEvent) => {
  if (state.pipActive) return;
  const t = ev.target;
  if (!(t instanceof Element)) return;
  const jogEl = t.closest<HTMLElement>("[data-mobile-jog]");
  if (!jogEl) return;
  if (ev.button !== 0 && ev.pointerType === "mouse") return;

  const slotId = jogEl.dataset.mobileJog === "B" ? "B" : "A";
  setActiveKeyboardSlot(slotId);
  const vm = state.slots[slotId]?.vm;
  if (!vm) return;

  ev.preventDefault();
  try { jogEl.setPointerCapture(ev.pointerId); } catch (_) {}
  jogEl.classList.add("is-pressing");

  const startX = ev.clientX;
  let lastX = ev.clientX;
  let accum = 0;
  let visualOffset = Number(jogEl.dataset.jogOffset || "0") || 0;
  let dragged = false;
  let longFired = false;

  let longTimer: number | null = window.setTimeout(() => {
    longTimer = null;
    if (!dragged) {
      longFired = true;
      try { navigator.vibrate?.(12); } catch (_) {}
      state.slots[slotId]?.vm?.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER_LONG);
    }
  }, 480);

  const clearLong = () => {
    if (longTimer !== null) {
      window.clearTimeout(longTimer);
      longTimer = null;
    }
  };

  const onMove = (mev: PointerEvent) => {
    if (mev.pointerId !== ev.pointerId) return;
    const totalDx = mev.clientX - startX;
    const stepDx = mev.clientX - lastX;
    lastX = mev.clientX;
    if (!dragged && Math.abs(totalDx) < 7) return;
    if (!dragged) {
      dragged = true;
      clearLong();
      accum = totalDx;
    } else {
      accum += stepDx;
    }
    visualOffset = (visualOffset + stepDx) % 60;
    jogEl.dataset.jogOffset = String(visualOffset);
    jogEl.style.setProperty("--jog-x", `${visualOffset.toFixed(1)}px`);

    const DETENT_PX = 18;
    while (accum >= DETENT_PX) {
      accum -= DETENT_PX;
      try { navigator.vibrate?.(5); } catch (_) {}
      state.slots[slotId]?.vm?.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT);
    }
    while (accum <= -DETENT_PX) {
      accum += DETENT_PX;
      try { navigator.vibrate?.(5); } catch (_) {}
      state.slots[slotId]?.vm?.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV);
    }
  };

  const onEnd = (eev: PointerEvent, cancelled: boolean) => {
    if (eev.pointerId !== ev.pointerId) return;
    clearLong();
    jogEl.classList.remove("is-pressing");
    jogEl.removeEventListener("pointermove", onMove);
    jogEl.removeEventListener("pointerup", onUp);
    jogEl.removeEventListener("pointercancel", onCancel);
    try { jogEl.releasePointerCapture(ev.pointerId); } catch (_) {}

    if (cancelled || dragged || longFired) return;
    const rect = jogEl.getBoundingClientRect();
    const relRatio = (eev.clientX - rect.left) / Math.max(1, rect.width);
    if (relRatio < 0.16) {
      state.slots[slotId]?.vm?.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV);
    } else if (relRatio > 0.84) {
      state.slots[slotId]?.vm?.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT);
    } else {
      state.slots[slotId]?.vm?.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER);
    }
  };
  const onUp = (eev: PointerEvent) => onEnd(eev, false);
  const onCancel = (eev: PointerEvent) => onEnd(eev, true);

  jogEl.addEventListener("pointermove", onMove);
  jogEl.addEventListener("pointerup", onUp);
  jogEl.addEventListener("pointercancel", onCancel);
});

document.addEventListener("change", (ev) => {
  if (state.pipActive) return;
  const t = ev.target;
  if (!(t instanceof HTMLElement)) return;
  if (t.matches("[data-testid='etx-select-locale']") && t instanceof HTMLSelectElement) {
    const val: LinkLocalePref = isLinkLocaleCode(t.value) ? t.value : "auto";
    void setLinkLocale(val).then(() => renderStudio());
    return;
  }
  if (t.matches("[data-testid='etx-target-input']") && t instanceof HTMLInputElement) {
    state.targetUrl = normalizeSlaprfTargetUrl(t.value);
    t.value = state.targetUrl;
    saveConfig();
    postToAllMobileSlots("set-target", { targetUrl: state.targetUrl });
    renderStudio();
    return;
  }
  if (t instanceof HTMLInputElement && t.dataset.field === "phrase") {
    const slotId: SlotId = t.dataset.slot === "B" ? "B" : "A";
    commitPhraseInput(slotId);
    return;
  }
  if (t instanceof HTMLSelectElement && t.dataset.field) {
    const slotId = t.dataset.slot === "B" ? "B" : "A";
    setActiveKeyboardSlot(slotId);
    const slot = state.slots[slotId];
    const f = t.dataset.field;
    t.blur();
    if (f === "script") {
      slot.scriptName = t.value;
      saveConfig();
      renderStudio();
    } else if (f === "form") {
      const prevMobile = isMobileFormFactor(slot.formFactor);
      const nextForm = normalizeFormFactor(t.value);
      const nextMobile = isMobileFormFactor(nextForm);
      slot.formFactor = nextForm;
      slot.phraseEditing = false;
      if (!prevMobile && nextMobile) {
        maybeSwitchDirectorSlotToFlyingPilot(slot);
      }
      saveConfig();
      renderStudio();
    } else if (f === "viewport") {
      slot.viewportPreset = t.value || "default";
      saveConfig();
      updateMobileSlotGeometryInPlace(slotId);
    } else if (f === "pilot") {
      applySelectedPilotToSlot(slotId, t.value);
    } else if (f === "uid") {
      slot.uidHex = t.value;
      slot.bindingPhrase = lookupKnownPhraseForUid(slot.uidHex);
      slot.selectedPilotSlot = undefined;
      slot.phraseEditing = false;
      slot.manualArmOverride = false;
      slot.vm?.setUidHex(slot.uidHex);
      saveConfig();
      renderStudio();
    } else if (f === "backlight") {
      slot.backlight = t.value as any;
      slot.vm?.setMonoBacklight(slot.backlight);
      saveConfig();
    }
  }
});

function setPhraseEditingMode(slotId: SlotId, editing: boolean): void {
  const slot = state.slots[slotId];
  if (!slot) return;
  slot.phraseEditing = editing;
  const input = document.querySelector<HTMLInputElement>(`input[data-testid="etx-${slotId}-phrase"]`);
  const wrap = input?.closest(".etx-phrase-wrap");
  const btn = document.querySelector<HTMLButtonElement>(`button[data-testid="etx-${slotId}-edit-phrase"]`);
  if (input) {
    input.readOnly = !editing;
    input.classList.toggle("is-readonly", !editing);
    if (editing) {
      input.dataset.originalValue = slot.bindingPhrase || "";
      input.focus();
      input.select();
    }
  }
  if (wrap) {
    wrap.classList.toggle("is-editing", editing);
    wrap.classList.toggle("is-locked", !editing);
  }
  if (btn) {
    btn.dataset.act = editing ? "commit-phrase" : "edit-phrase";
    btn.title = editing ? "Apply binding phrase" : "Edit binding phrase";
    btn.setAttribute("aria-label", editing ? "Apply binding phrase" : "Edit binding phrase");
    btn.innerHTML = editing ? ICONS.check(15) : ICONS.pencil(14);
  }
}

function commitPhraseInput(slotId: SlotId): void {
  const slot = state.slots[slotId];
  if (!slot) return;
  const input = document.querySelector<HTMLInputElement>(`input[data-testid="etx-${slotId}-phrase"]`);
  const prevPhrase = slot.bindingPhrase || "";
  const nextPhrase = input ? input.value.trim() : prevPhrase;
  setPhraseEditingMode(slotId, false);
  if (input) input.blur();

  if (nextPhrase === prevPhrase) {
    if (input) input.value = prevPhrase;
    return;
  }

  slot.bindingPhrase = nextPhrase;
  slot.selectedPilotSlot = undefined;
  if (nextPhrase) {
    slot.uidHex = deriveElrsUidHex(nextPhrase);
    rememberPhraseForUid(slot.uidHex, nextPhrase);
    if (IS_LINK_DEMO && !slot.freshBoot) {
      slot.elrsUidSynced = true;
    }
  }
  clearHandsetSdFiles(slotId);
  saveConfig();
  renderStudio();
}

function maybeSwitchDirectorSlotToFlyingPilot(slot: SimState["slots"]["A"]): void {
  // Mobile Link is a pilot-only companion — when switching from a Director radio (e.g. OneEye,
  // who directs rather than flies in the demo practice) to a phone/tablet, default to an active
  // flying pilot so the user immediately sees live practice laps and telemetry.
  const normSlotUid = normalizeElrsUidHex(slot.uidHex);
  const currentPilot =
    (!slot.freshBoot &&
      normSlotUid.length === 12 &&
      state.pilots.find((p) => resolvePilotUid(p) === normSlotUid)) ||
    (typeof slot.selectedPilotSlot === "number" && slot.selectedPilotSlot > 0
      ? state.pilots.find((p) => p.slotIndex === slot.selectedPilotSlot)
      : undefined);

  const isDefaultDemoDirector =
    IS_LINK_DEMO &&
    state.pilots.length === 0 &&
    !slot.freshBoot &&
    normSlotUid === deriveElrsUidHex("oneeyefpv");

  if (!currentPilot?.isDirector && !isDefaultDemoDirector) {
    return;
  }

  const flyingPilot =
    state.pilots.find((p) => !p.isDirector && resolvePilotUid(p).length === 12) ||
    state.pilots.find((p) => !p.isDirector);

  slot.manualArmOverride = false;
  slot.ch5Armed = false;
  slot.freshBoot = false;

  if (flyingPilot) {
    slot.selectedPilotSlot = flyingPilot.slotIndex;
    const pairedUid = resolvePilotUid(flyingPilot);
    if (pairedUid.length === 12) {
      slot.uidHex = pairedUid;
      slot.bindingPhrase =
        lookupKnownPhraseForUid(pairedUid) || defaultDemoPhraseForCallsign(flyingPilot.callsign);
    } else {
      const defPhrase = defaultDemoPhraseForCallsign(flyingPilot.callsign);
      slot.bindingPhrase = defPhrase;
      slot.uidHex = deriveElrsUidHex(defPhrase);
      rememberPhraseForUid(slot.uidHex, defPhrase);
    }
    if (IS_LINK_DEMO || pairedUid.length === 12) {
      slot.elrsUidSynced = true;
    }
    return;
  }

  if (isDefaultDemoDirector) {
    slot.selectedPilotSlot = undefined;
    slot.bindingPhrase = "faerryfpv";
    slot.uidHex = deriveElrsUidHex("faerryfpv");
    slot.elrsUidSynced = true;
  }
}

function applySelectedPilotToSlot(slotId: SlotId, rawVal: string): void {
  const slot = state.slots[slotId];
  if (!slot) return;
  slot.phraseEditing = false;
  slot.manualArmOverride = false;
  slot.ch5Armed = false;
  const isMobile = isMobileFormFactor(slot.formFactor);

  if (!rawVal) {
    if (isMobile) {
      slot.selectedPilotSlot = undefined;
      slot.bindingPhrase = "";
      slot.uidHex = "";
      slot.freshBoot = true;
      saveConfig();
      postToMobileSlot(slotId, "select-pilot", { unpaired: true });
      return;
    }
    // Switch to a clean unpaired/custom phrase so user can pair or edit freely
    const guestPhrase = `pilot${slotId === "B" ? "2" : "1"}custom`;
    slot.selectedPilotSlot = undefined;
    slot.bindingPhrase = guestPhrase;
    slot.uidHex = deriveElrsUidHex(guestPhrase);
    rememberPhraseForUid(slot.uidHex, guestPhrase);
    if (IS_LINK_DEMO) {
      slot.freshBoot = false;
      slot.elrsUidSynced = true;
    }
    clearHandsetSdFiles(slotId);
    saveConfig();
    renderStudio();
    return;
  }

  const slotIdx = Number(rawVal) || 0;
  const pilot = state.pilots.find((p) => p.slotIndex === slotIdx);
  if (!pilot) return;

  slot.selectedPilotSlot = pilot.slotIndex;
  const pairedUid = resolvePilotUid(pilot);
  if (pairedUid.length === 12) {
    slot.uidHex = pairedUid;
    slot.bindingPhrase = lookupKnownPhraseForUid(pairedUid) || defaultDemoPhraseForCallsign(pilot.callsign);
  } else {
    const defPhrase = defaultDemoPhraseForCallsign(pilot.callsign);
    slot.bindingPhrase = defPhrase;
    slot.uidHex = deriveElrsUidHex(defPhrase);
    rememberPhraseForUid(slot.uidHex, defPhrase);
  }
  slot.freshBoot = false;
  if (IS_LINK_DEMO || pairedUid.length === 12) {
    slot.elrsUidSynced = true;
  }
  if (isMobile) {
    saveConfig();
    postToMobileSlot(slotId, "select-pilot", {
      phrase: slot.bindingPhrase,
      uidHex: slot.uidHex,
    });
    return;
  }
  clearHandsetSdFiles(slotId);
  saveConfig();
  renderStudio();
}

document.addEventListener("pointerdown", (ev) => {
  const t = ev.target;
  if (!(t instanceof Element)) return;
  const commitBtn = t.closest("[data-act='commit-phrase']");
  if (commitBtn) {
    // Prevent input focusout from firing before the click handler commits cleanly
    ev.preventDefault();
  }
});

document.addEventListener("focusout", (ev) => {
  if (state.pipActive) return;
  const t = ev.target;
  if (t instanceof HTMLInputElement && t.dataset.field === "phrase" && !t.readOnly) {
    const slotId: SlotId = t.dataset.slot === "B" ? "B" : "A";
    commitPhraseInput(slotId);
  }
});

document.addEventListener("keydown", (ev) => {
  if (state.pipActive) return;
  const t = ev.target;
  if (t instanceof HTMLInputElement && t.dataset.field === "phrase" && !t.readOnly) {
    const slotId: SlotId = t.dataset.slot === "B" ? "B" : "A";
    if (ev.key === "Enter") {
      ev.preventDefault();
      ev.stopPropagation();
      commitPhraseInput(slotId);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      t.value = state.slots[slotId]?.bindingPhrase || "";
      setPhraseEditingMode(slotId, false);
      t.blur();
    }
  }
});

// Capture-phase keyboard handler so focused buttons/selects never swallow Enter, Backspace, Escape, or Left/Right jog keys
document.addEventListener(
  "keydown",
  (ev) => {
    if (state.pipActive) return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const activeEl = document.activeElement;
    const tag = (activeEl && activeEl.tagName ? activeEl.tagName : "").toLowerCase();
    if ((tag === "input" && !(activeEl as HTMLInputElement).readOnly) || tag === "textarea") return;

    const card = activeEl && activeEl.closest ? activeEl.closest("[data-handset-card]") : null;
    const slotId =
      card && card.getAttribute("data-handset-card") === "B" && state.dualHandsets
        ? "B"
        : state.activeSlot === "B" && state.dualHandsets
          ? "B"
          : "A";
    const vm = state.slots[slotId].vm;
    if (!vm) return;

    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      ev.stopPropagation();
      if (tag === "select" && activeEl.blur) activeEl.blur();
      vm.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT);
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      ev.stopPropagation();
      if (tag === "select" && activeEl.blur) activeEl.blur();
      vm.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV);
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      ev.stopPropagation();
      if (activeEl && activeEl.blur && tag !== "body") activeEl.blur();
      if (ev.repeat) return;
      enterKeyLongFired = false;
      enterKeySlot = slotId;
      if (enterKeyTimer !== null) window.clearTimeout(enterKeyTimer);
      enterKeyTimer = window.setTimeout(() => {
        enterKeyTimer = null;
        enterKeyLongFired = true;
        state.slots[slotId].vm?.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER_LONG);
      }, 500);
    } else if (ev.key === "Backspace" || ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      if (activeEl && activeEl.blur && tag !== "body") activeEl.blur();
      vm.pushEvent(EDGETX_EVENTS.VIRTUAL_EXIT);
    } else if (ev.key === "ArrowRight" || ev.key === "PageDown" || ev.key === "]") {
      ev.preventDefault();
      ev.stopPropagation();
      if (tag === "select" && activeEl.blur) activeEl.blur();
      vm.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT_PAGE);
    } else if (ev.key === "ArrowLeft" || ev.key === "PageUp" || ev.key === "[") {
      ev.preventDefault();
      ev.stopPropagation();
      if (tag === "select" && activeEl.blur) activeEl.blur();
      vm.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV_PAGE);
    }
  },
  true
);

document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !state.paused) {
    state.slots.A.vm?.scheduleImmediateStep();
    state.slots.B.vm?.scheduleImmediateStep();
  }
});

let enterKeyTimer: number | null = null;
let enterKeyLongFired = false;
let enterKeySlot: "A" | "B" | null = null;
let hwEnterTimer: number | null = null;
let hwEnterLongFired = false;

document.addEventListener(
  "keyup",
  (ev) => {
    if (ev.key !== "Enter" || enterKeySlot === null) return;
    if (enterKeyTimer !== null) {
      window.clearTimeout(enterKeyTimer);
      enterKeyTimer = null;
    }
    const slotId = enterKeySlot;
    enterKeySlot = null;
    if (!enterKeyLongFired) {
      state.slots[slotId].vm?.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER);
    }
    enterKeyLongFired = false;
  },
  true
);

document.addEventListener("mousedown", (ev) => {
  const t = ev.target;
  if (!(t instanceof Element)) return;
  const hwBtn = t.closest("[data-hw='enter']") as HTMLElement | null;
  if (!hwBtn) return;
  const slotId = hwBtn.dataset.slot === "B" ? "B" : "A";
  hwEnterLongFired = false;
  if (hwEnterTimer !== null) window.clearTimeout(hwEnterTimer);
  hwEnterTimer = window.setTimeout(() => {
    hwEnterTimer = null;
    hwEnterLongFired = true;
    state.slots[slotId].vm?.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER_LONG);
  }, 500);
});

const cancelHwEnterTimer = (): void => {
  if (hwEnterTimer !== null) {
    window.clearTimeout(hwEnterTimer);
    hwEnterTimer = null;
  }
};
document.addEventListener("mouseup", cancelHwEnterTimer);
window.addEventListener("blur", () => {
  cancelHwEnterTimer();
  if (enterKeyTimer !== null) {
    window.clearTimeout(enterKeyTimer);
    enterKeyTimer = null;
  }
  enterKeySlot = null;
  enterKeyLongFired = false;
});


function pipDeps(): PipOverlayDeps {
  return {
    state,
    effectiveSlaprfUrl,
    bindCanvasEvents,
    updateHitboxesDom,
    shouldIgnoreHitClick: () => Date.now() < suppressHitClickUntilMs || Date.now() - lastMouseUpHitAtMs < 120,
  };
}

function renderStandalonePipStudio(): void {
  const appEl = document.getElementById("app");
  const targetDisplay = effectiveSlaprfUrl();
  const iframeSrc = `${targetDisplay}/#${state.appRouteHash.startsWith("/") ? state.appRouteHash : "/" + state.appRouteHash}`;
  document.body.style.margin = "0";
  document.body.style.overflow = "hidden";
  appEl.innerHTML = `<iframe src="${esc(iframeSrc)}" title="SlapRF Live Workspace" allow="screen-wake-lock; clipboard-read; clipboard-write" style="position:fixed;inset:0;width:100vw;height:100vh;border:0;background:#0b0c0f;"></iframe>`;
  void mountTx16sPipOverlay(pipDeps(), {
    script: state.slots.A.scriptName,
    uidHex: state.slots.A.uidHex,
    label: state.slots.A.label,
    corner: state.pipCorner,
    initialState: state.pipInitialState,
    linkOffline: state.slots.A.linkOffline,
    authRequired: Boolean(state.slots.A.authRequired),
    ch5Armed: state.slots.A.ch5Armed,
    soundMuted: state.soundMuted,
    targetUrl: state.targetUrl,
  });
}

const lastSimAirborne: Record<string, boolean | null> = { A: null, B: null };
let lastPilotsRefreshMs = 0;

function syncSlotArmButtonDom(slotId: string, armed: boolean) {
  const hwBtn = document.querySelector<HTMLElement>(`[data-hw="arm"][data-slot="${slotId}"]`);
  if (!hwBtn) return;
  hwBtn.classList.toggle("is-armed", armed);
  const labelSpan = hwBtn.querySelector("span:last-child");
  const btnDot = hwBtn.querySelector(".dot");
  if (labelSpan) labelSpan.textContent = armed ? lt("link_sim.disarm") : lt("link_sim.arm");
  if (btnDot) {
    btnDot.classList.toggle("is-live", armed);
    btnDot.classList.toggle("is-hollow", !armed);
    btnDot.setAttribute("style", armed ? "--c:var(--warn)" : "");
  }
}

function startSimArmSync() {
  window.setInterval(async () => {
    if (document.hidden || state.paused) return;
    try {
      const hdrs = state.targetUrl ? { "X-EdgeTX-Target": state.targetUrl } : {};
      const [simRes, stRes] = await Promise.all([
        simFetch("/v1/sim", { headers: hdrs, cache: "no-store" }),
        simFetch("/v1/state", { headers: hdrs, cache: "no-store" }),
      ]);
      if (!simRes.ok || !stRes.ok) return;
      const data = await simRes.json();
      const st = await stRes.json();
      if (Array.isArray(st?.pilots)) {
        hydratePilotsFromFullState(st);
        syncPilotDropdownDomInPlace();
      }
      if (!data || !data.running || !data.simState || !Array.isArray(data.simState.pilots)) {
        lastSimAirborne.A = null;
        lastSimAirborne.B = null;
        return;
      }
      const rs = st?.raceState || null;
      const pm = st?.practice || st?.practiceState || null;
      const pracActive = Boolean(pm && pm.activeSessionId);
      const activeHeat =
        rs && rs.activeHeatId && Array.isArray(rs.heats)
          ? rs.heats.find((h: { id?: string }) => h.id === rs.activeHeatId) || null
          : null;
      const raceLive = Boolean(rs && rs.lifecycle === "active" && !pracActive);

      const slotIds: Array<"A" | "B"> = state.dualHandsets ? ["A", "B"] : ["A"];
      if (IS_LINK_DEMO) return;
      for (const slotId of slotIds) {
        const slot = state.slots[slotId];
        const vm = slot?.vm;
        if (!slot || !vm || slot.manualArmOverride || (vm as any).hasServerArmedSync) continue;
        const normUid = String(slot.uidHex || "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
        if (normUid.length !== 12) continue;
        const pInfo = state.pilots.find((p) => {
          const r = String(p.elrsRadioUid || "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
          const g = String(p.elrsGogglesUid || "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
          return r === normUid || g === normUid;
        });
        if (!pInfo) continue;

        let airborne = false;
        if (raceLive) {
          // In a Race, a pilot only arms when the announcer starts the countdown or the heat is running
          // (and disarms once finished/DNF/DQ/DNS or while staged/ready/paused).
          if (activeHeat && (activeHeat.state === "countdown" || activeHeat.state === "running")) {
            const seat = (activeHeat.seats || []).find(
              (s: { pilotSlotIndex?: number }) => s.pilotSlotIndex === pInfo.slotIndex
            );
            if (seat && seat.status !== "finished" && seat.status !== "dnf" && seat.status !== "dq" && seat.status !== "dns") {
              airborne = true;
            }
          }
        } else if (pracActive) {
          const sp = data.simState.pilots.find((x: { slotIndex?: number }) => x.slotIndex === pInfo.slotIndex);
          if (sp) {
            airborne =
              (sp.status === "FLYING" || sp.status === "AVOIDING" || sp.status === "LANDING") &&
              (Number(sp.speedMph) || 0) > 0.5;
          }
        }

        if (lastSimAirborne[slotId] !== airborne) {
          lastSimAirborne[slotId] = airborne;
          if (vm.ch5Armed !== airborne) {
            vm.ch5Armed = airborne;
            slot.ch5Armed = airborne;
            syncSlotArmButtonDom(slotId, airborne);
            vm.scheduleImmediateStep();
          }
        }
      }
    } catch (_) {}
  }, 600);
}

function installE2EBridge(): void {
  const resolveSlot = (slotId?: string) => (slotId === "B" ? state.slots.B : state.slots.A);
  const EVENT_MAP: Record<string, number> = {
    NEXT: EDGETX_EVENTS.VIRTUAL_NEXT,
    PREV: EDGETX_EVENTS.VIRTUAL_PREV,
    ENTER: EDGETX_EVENTS.VIRTUAL_ENTER,
    ENTER_LONG: EDGETX_EVENTS.VIRTUAL_ENTER_LONG,
    EXIT: EDGETX_EVENTS.VIRTUAL_EXIT,
    NEXT_PAGE: EDGETX_EVENTS.VIRTUAL_NEXT_PAGE,
    PREV_PAGE: EDGETX_EVENTS.VIRTUAL_PREV_PAGE,
    TOUCH_FIRST: EDGETX_EVENTS.TOUCH_FIRST,
    TOUCH_SLIDE: EDGETX_EVENTS.TOUCH_SLIDE,
    TOUCH_BREAK: EDGETX_EVENTS.TOUCH_BREAK,
    TOUCH_TAP: EDGETX_EVENTS.TOUCH_TAP,
  };

  window.__etxE2E = {
    isReady: (slotId?: string) => {
      const slot = resolveSlot(slotId);
      if (slot && isMobileFormFactor(slot.formFactor)) {
        return Boolean(slot.mobileStats && slot.mobileStats.rxCount > 0);
      }
      const vm = slot?.vm as any;
      return Boolean(vm && vm.scriptLoaded);
    },
    screenText: (slotId?: string) => {
      const slot = resolveSlot(slotId);
      if (slot && isMobileFormFactor(slot.formFactor)) {
        const iframe = document.querySelector<HTMLIFrameElement>(`iframe[data-fly-iframe="${slot.id}"]`);
        const txt = (iframe?.contentDocument?.body?.innerText || "").trim();
        const lines = txt ? txt.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : [];
        return { entries: [], lines, invertedTexts: [] };
      }
      const vm = slot?.vm as any;
      if (!vm || typeof vm.getScreenTextSnapshot !== "function") {
        return { entries: [], lines: [], invertedTexts: [] };
      }
      return vm.getScreenTextSnapshot();
    },
    hitboxes: (slotId?: string) => {
      const vm = resolveSlot(slotId)?.vm as any;
      return Array.isArray(vm?.currentHitboxes) ? vm.currentHitboxes : [];
    },
    metrics: (slotId?: string) => {
      const slot = resolveSlot(slotId);
      if (slot && isMobileFormFactor(slot.formFactor)) {
        const ms = slot.mobileStats;
        return {
          scriptLoaded: Boolean(ms && ms.rxCount > 0),
          scriptName: "/fly/",
          formFactor: slot.formFactor,
          orientation: slot.orientation || "portrait",
          uidHex: ms?.uidHex || slot.uidHex || "",
          ch5Armed: Boolean(ms ? ms.armed : slot.ch5Armed),
          linkOffline: Boolean(ms ? ms.linkOffline : slot.linkOffline),
          renders: Number(ms?.rxCount || 0),
          framesRx: Number(ms?.rxCount || 0),
          framesTx: Number(ms?.txCount || 0),
          lastLvglOps: 0,
          maxLvglOps: 0,
          crsfDrops: 0,
          luaError: "",
          crsfError: "",
          lastVtxPush: "none",
          vtxPushes: [],
          tones: [],
          mobileScreen: ms?.screen || "",
          mobileTab: ms?.tab || "",
        };
      }
      const vm = slot?.vm as any;
      const st = vm?.stats || {};
      return {
        scriptLoaded: Boolean(vm?.scriptLoaded),
        scriptName: slot?.scriptName || "",
        formFactor: slot?.formFactor || "",
        uidHex: vm?.uidHex || slot?.uidHex || "",
        ch5Armed: Boolean(vm ? vm.ch5Armed : slot?.ch5Armed),
        linkOffline: Boolean(vm ? vm.linkOffline : slot?.linkOffline),
        renders: Number(st.renders || 0),
        framesRx: Number(st.framesRx || 0),
        framesTx: Number(st.framesTx || 0),
        lastLvglOps: Number(st.lvglCalls || 0),
        maxLvglOps: Number(st.maxLvglCalls || 0),
        crsfDrops: Number(st.crsfDrops || 0),
        luaError: String(st.luaError || ""),
        crsfError: String(st.crsfError || ""),
        lastVtxPush: String(st.lastVtxPush || "none"),
        vtxPushes: Array.isArray(st.vtxPushes) ? st.vtxPushes.slice() : [],
        tones: Array.isArray(st.tones) ? st.tones.slice() : [],
      };
    },
    pushEvent: (slotId: string, evNameOrCode: string | number, touch?: Record<string, any> | null) => {
      const vm = resolveSlot(slotId)?.vm as any;
      if (!vm) return false;
      const code = typeof evNameOrCode === "number" ? evNameOrCode : (EVENT_MAP[String(evNameOrCode).toUpperCase()] || 0);
      vm.pushEvent(code, touch || undefined);
      vm.stepFrame();
      return true;
    },
    setSwitch: (slotId: string, swId: string, value: number | boolean) => {
      const slot = resolveSlot(slotId);
      const vm = slot?.vm as any;
      if (!vm || !vm.switches) return false;
      const key = String(swId || "").toLowerCase();
      const numVal = typeof value === "boolean" ? (value ? 1024 : -1024) : Number(value);
      vm.switches[key] = numVal;
      const btn = document.querySelector<HTMLElement>(`[data-testid="etx-${slot.id}-sw-${key}"]`);
      if (btn) {
        btn.classList.toggle("is-sw-active", numVal > 300);
        btn.classList.toggle("is-sw-mid", numVal >= -300 && numVal <= 300);
      }
      vm.stepFrame();
      return true;
    },
    setLogicalSwitch: (slotId: string, lsNum: number, on: boolean) => {
      const n = Math.max(1, Math.min(16, Math.round(Number(lsNum) || 1)));
      return window.__etxE2E!.setSwitch(slotId, `ls${n}`, Boolean(on));
    },
    setArmed: (slotId: string, armed: boolean | null) => {
      const slot = resolveSlot(slotId);
      const vm = slot?.vm as any;
      if (!slot || !vm) return false;
      if (armed === null) {
        slot.manualArmOverride = false;
        slot.screenUnlocked = false;
        vm.screenUnlocked = false;
        return true;
      }
      slot.manualArmOverride = true;
      const next = Boolean(armed);
      slot.ch5Armed = next;
      slot.screenUnlocked = !next;
      vm.screenUnlocked = !next;
      vm.setCh5Armed(next, true);
      syncSlotArmButtonDom(slot.id, next);
      vm.stepFrame();
      return true;
    },
    setLinkOffline: (slotId: string, offline: boolean) => {
      const slot = resolveSlot(slotId);
      const vm = slot?.vm as any;
      if (!slot || !vm) return false;
      vm.setLinkOffline(Boolean(offline));
      vm.stepFrame();
      return true;
    },
    reopenApp: (slotId?: string) => {
      const sid = slotId === "B" ? "B" : "A";
      const slot = state.slots[sid];
      slot.freshBoot = false;
      bootSlot(sid);
      const vm = slot.vm as any;
      const firstFrameSnap = vm && typeof vm.getScreenTextSnapshot === "function" ? vm.getScreenTextSnapshot() : { lines: [] };
      return {
        reopened: Boolean(vm?.scriptLoaded),
        firstFrameLines: firstFrameSnap.lines || [],
      };
    },
    setVirtualClock: (slotId: string, enabled: boolean) => {
      const vm = resolveSlot(slotId)?.vm as any;
      if (!vm) return false;
      vm.setVirtualClock(Boolean(enabled));
      return true;
    },
    advanceClockMs: (slotId: string, deltaMs: number) => {
      const vm = resolveSlot(slotId)?.vm as any;
      if (!vm) return false;
      vm.advanceClockMs(Number(deltaMs) || 0);
      return true;
    },
    pollNow: async (slotId?: string) => {
      const vm = resolveSlot(slotId)?.vm as any;
      if (!vm) return false;
      if (vm.pendingActionPromise) {
        try { await vm.pendingActionPromise; } catch (_) {}
      }
      vm.stepFrame();
      if (vm.pendingActionPromise) {
        try { await vm.pendingActionPromise; } catch (_) {}
      }
      vm.lastHttpOkMs = 0;
      await vm.pollBackendFrame();
      vm.stepFrame();
      return true;
    },
    readSdFile: (slotOrPath: string, maybePath?: string) => {
      try {
        const isSlot = (slotOrPath === "A" || slotOrPath === "B") && typeof maybePath === "string";
        const pfx = isSlot && slotOrPath === "B" ? "slaprf_etx_sd_B:" : "slaprf_etx_sd:";
        const path = isSlot ? maybePath! : slotOrPath;
        return getSimSdStorage().getItem(pfx + String(path || "")) ?? "";
      } catch (_) {
        return "";
      }
    },
    writeSdFile: (slotOrPath: string, pathOrContent: string, maybeContent?: string) => {
      try {
        const isSlot = (slotOrPath === "A" || slotOrPath === "B") && typeof maybeContent === "string";
        const pfx = isSlot && slotOrPath === "B" ? "slaprf_etx_sd_B:" : "slaprf_etx_sd:";
        const path = isSlot ? pathOrContent : slotOrPath;
        const content = isSlot ? maybeContent! : pathOrContent;
        getSimSdStorage().setItem(pfx + String(path || ""), String(content ?? ""));
        return true;
      } catch (_) {
        return false;
      }
    },
    clearSdFiles: (slotId?: string) => {
      return clearHandsetSdFiles(slotId === "A" || slotId === "B" ? slotId : undefined);
    },
    wipeRadio: async (slotId?: string) => {
      const sid: SlotId = slotId === "B" ? "B" : "A";
      await wipeHandsetSlot(sid);
      return true;
    },
  };
}

function clearHandsetSdFiles(slotId?: SlotId): number {
  try {
    const store = getSimSdStorage();
    const keys: string[] = [];
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k) continue;
      if (slotId === "A" && k.startsWith("slaprf_etx_sd:")) keys.push(k);
      else if (slotId === "B" && k.startsWith("slaprf_etx_sd_B:")) keys.push(k);
      else if (!slotId && (k.startsWith("slaprf_etx_sd:") || k.startsWith("slaprf_etx_sd_B:"))) keys.push(k);
    }
    for (const k of keys) store.removeItem(k);
    return keys.length;
  } catch (_) {
    return 0;
  }
}

function closeWipeRadioModal(): void {
  const el = document.querySelector("[data-wipe-backdrop]");
  if (el) el.remove();
}

function openWipeRadioModal(slotId: SlotId): void {
  closeWipeRadioModal();
  const slot = state.slots[slotId];
  const isMobile = isMobileFormFactor(slot.formFactor);
  const deviceName = IS_LINK_DEMO ? formatPublicDeviceTitle(slot.formFactor) : formatStudioSlotLabel(slot);
  const bodyCopy = isMobile
    ? "Clears saved session state and ExpressLRS sign-in on this device, and unpairs it from its pilot profile so you can set it up from scratch."
    : "Disconnects Wi-Fi, clears synced ExpressLRS UID and SD card files, and unpairs this radio from its pilot profile so you can set it up from scratch.";

  const backdrop = document.createElement("div");
  backdrop.className = "etx-modal-backdrop";
  backdrop.setAttribute("data-wipe-backdrop", "1");
  backdrop.setAttribute("data-testid", "etx-wipe-modal");
  backdrop.innerHTML = `
    <div class="etx-modal-card" role="dialog" aria-modal="true" aria-labelledby="etx-wipe-title">
      <div class="etx-modal-title" id="etx-wipe-title">Wipe ${esc(deviceName)}?</div>
      <p class="etx-modal-body">${esc(bodyCopy)}</p>
      <div class="etx-modal-actions">
        <button type="button" class="btn" data-testid="etx-wipe-cancel" data-wipe-cancel="1">Cancel</button>
        <button type="button" class="btn btn-armed" data-testid="etx-wipe-confirm" data-wipe-confirm="${slot.id}">
          ${ICONS.trash(14)}
          <span>${esc(lt("link_sim.wipe_radio"))}</span>
        </button>
      </div>
    </div>
  `;
  document.body.appendChild(backdrop);

  const onKeyDown = (ev: KeyboardEvent) => {
    if (!document.body.contains(backdrop)) {
      window.removeEventListener("keydown", onKeyDown, true);
      return;
    }
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      window.removeEventListener("keydown", onKeyDown, true);
      closeWipeRadioModal();
    }
  };
  window.addEventListener("keydown", onKeyDown, true);
}

async function wipeHandsetSlot(slotId: SlotId): Promise<void> {
  const slot = state.slots[slotId];
  if (!slot) return;
  const isMobile = isMobileFormFactor(slot.formFactor);

  const uidsToUnbind = new Set<string>();
  if (slot.uidHex) uidsToUnbind.add(slot.uidHex.toUpperCase());
  if (slot.vm?.uidHex) uidsToUnbind.add(String(slot.vm.uidHex).toUpperCase());
  if (slot.mobileStats?.uidHex) uidsToUnbind.add(String(slot.mobileStats.uidHex).toUpperCase());

  slot.vm?.dispose();
  slot.vm = null;

  clearHandsetSdFiles(slotId);
  if (isMobile) {
    try {
      for (const store of [window.localStorage, window.sessionStorage]) {
        if (!store) continue;
        for (const baseKey of [
          "slaprf.fly.uid.v1",
          "slaprf.fly.phrase.v1",
          "slaprf.fly.last_target.v1",
          "slaprf.fly.demo_preset.v1",
        ]) {
          store.removeItem(`${baseKey}.sim_${slotId}`);
        }
      }
    } catch (_) {}
  }

  // Factory-wipe frame: seq=0, cmd=0x41 (PILOT_UNBIND_UID), arg0=0, arg1=0x04 (full device factory wipe).
  const wipeFrame = new Uint8Array([0x53, 0x12, 0x00, 0x41, 0x00, 0x04]);
  const targetHdr = state.targetUrl.trim();
  const clientHeader = isMobile ? `fly-sim-${slotId}` : `edgetx-sim-${slotId}`;
  for (const uid of uidsToUnbind) {
    if (!uid) continue;
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/octet-stream",
        Accept: "application/octet-stream",
        "X-SlapRF-UID": uid,
        "X-SlapRF-Client": clientHeader,
      };
      if (targetHdr) headers["X-EdgeTX-Target"] = targetHdr;
      await simFetch("/v1/radio:frame", {
        method: "POST",
        headers,
        body: wipeFrame,
        cache: "no-store",
      });
    } catch (_) {}
  }

  slot.freshBoot = true;
  slot.elrsUidSynced = false;
  slot.selectedPilotSlot = undefined;
  slot.phraseEditing = false;
  slot.ch5Armed = false;
  slot.manualArmOverride = false;
  slot.screenUnlocked = false;
  slot.linkOffline = false;
  slot.mobileStats = null;
  if (isMobile) {
    slot.uidHex = "";
    slot.bindingPhrase = "";
  }
  saveConfig();

  try {
    const stRes = await simFetch("/v1/state", {
      headers: targetHdr ? { "X-EdgeTX-Target": targetHdr } : {},
      cache: "no-store",
    });
    if (stRes.ok) {
      const st = await stRes.json();
      hydratePilotsFromFullState(st);
    }
  } catch (_) {}

  renderStudio();
}

function installMobileBridgeAndScaling(): void {
  window.addEventListener("resize", () => syncAllMobileRigScales(IS_LINK_DEMO));
  window.addEventListener("message", (ev: MessageEvent) => {
    if (
      ev.origin &&
      window.location.origin &&
      window.location.origin !== "null" &&
      ev.origin !== window.location.origin
    ) {
      return;
    }
    const raw = ev.data;
    if (!raw || typeof raw !== "object") return;
    const msg = raw as Record<string, unknown>;
    const rawSlot = typeof msg.slot === "string" ? msg.slot.toUpperCase() : "";
    if (rawSlot !== "A" && rawSlot !== "B") return;
    const slotId: SlotId = rawSlot;
    const slot = state.slots[slotId];
    if (!slot || !isMobileFormFactor(slot.formFactor)) return;

    if (msg.type === "slaprf-fly-sim-buzz") {
      const bezel = document.querySelector(`[data-bezel="${slotId}"]`);
      if (bezel) {
        bezel.classList.add("is-buzzing");
        window.setTimeout(() => bezel.classList.remove("is-buzzing"), 420);
      }
      return;
    }

    if (msg.type === "slaprf-fly-sim-kb") {
      if (msg.open) {
        const rig = document.querySelector<HTMLElement>(`[data-mobile-rig-stage="${slotId}"]`);
        if (rig) {
          const rect = rig.getBoundingClientRect();
          const vh = window.innerHeight || document.documentElement.clientHeight || 0;
          if (vh > 0 && rect.bottom > vh - 12) {
            window.scrollBy({ top: Math.ceil(rect.bottom - (vh - 12)), behavior: "auto" });
          }
        }
      }
      return;
    }

    if (msg.type === "slaprf-fly-sim-state") {
      const prevBound = Boolean(slot.mobileStats?.uidBound);
      const prevUid = slot.uidHex;
      const stats: MobileSimTelemetry = {
        uidHex: typeof msg.uidHex === "string" ? normalizeElrsUidHex(msg.uidHex) : "",
        uidBound: Boolean(msg.uidBound),
        callsign: typeof msg.callsign === "string" ? msg.callsign : "",
        connected: Boolean(msg.connected),
        linkOffline: Boolean(msg.linkOffline),
        armed: Boolean(msg.armed),
        screen: typeof msg.screen === "string" ? msg.screen : "uid_entry",
        tab: typeof msg.tab === "string" ? msg.tab : "",
        opMode: typeof msg.opMode === "string" ? msg.opMode : "practice",
        canBack: Boolean(msg.canBack),
        rxCount: Number(msg.rxCount) || 0,
        txCount: Number(msg.txCount) || 0,
        lastByteLen: Number(msg.lastByteLen) || 0,
      };
      slot.mobileStats = stats;

      if (slot.ch5Armed !== stats.armed) {
        slot.ch5Armed = stats.armed;
        syncSlotArmButtonDom(slotId, stats.armed);
      }
      const hdrDot = document.querySelector(`[data-link-dot="${slotId}"]`);
      if (hdrDot) {
        const down = stats.linkOffline || !stats.connected;
        hdrDot.classList.toggle("is-down", down);
        hdrDot.classList.toggle("is-up", !down);
      }
      if (stats.uidHex.length === 12) {
        if (slot.uidHex !== stats.uidHex || slot.freshBoot) {
          slot.uidHex = stats.uidHex;
          slot.freshBoot = false;
          const known = lookupKnownPhraseForUid(stats.uidHex);
          if (known) slot.bindingPhrase = known;
          saveConfig();
          syncPilotDropdownDomInPlace();
        }
      } else if (stats.uidHex === "" && slot.uidHex !== "") {
        slot.uidHex = "";
        slot.bindingPhrase = "";
        slot.freshBoot = true;
        saveConfig();
        syncPilotDropdownDomInPlace();
      }
      if (prevBound !== stats.uidBound || prevUid !== slot.uidHex) {
        void refreshRosterPilotsInPlace();
      }

      const statsEl = document.querySelector(`[data-stats="${slotId}"]`);
      if (statsEl) {
        const routeTag =
          stats.screen === "app" && stats.tab
            ? `APP:${stats.tab.toUpperCase()}`
            : stats.screen.toUpperCase();
        statsEl.textContent = `HTTP BFF · ${routeTag} (${stats.lastByteLen || 56}/56B) · RX:${stats.rxCount} TX:${stats.txCount}`;
      }
      const uidTag = document.querySelector(`[data-uid-tag="${slotId}"]`);
      if (uidTag) {
        uidTag.textContent = `UID ${slot.uidHex ? slot.uidHex.slice(0, 6) : "------"}`;
      }
    }
  });
}

(async () => {
  document.title = "SlapRF Link Sim";
  installMobileBridgeAndScaling();
  linkDemoRuntime.setSlotUidsProvider(() => {
    const out: string[] = [];
    if (state.slots.A.uidHex) out.push(state.slots.A.uidHex);
    if (state.dualHandsets && state.slots.B.uidHex) out.push(state.slots.B.uidHex);
    return out;
  });
  linkDemoRuntime.onModeChange(() => syncLinkEnginePillDom());

  installE2EBridge();
  if (window.__SLAPRF_EDGETX_PIP_CONFIG) {
    await mountTx16sPipOverlay(pipDeps(), window.__SLAPRF_EDGETX_PIP_CONFIG);
    return;
  }
  await initLinkI18n();
  loadInitialConfig();
  installSimAudioGestureUnlock(() => state.soundMuted);
  await ensureDistinctLinkTabHandsets();
  await fetchMetaAndScripts();
  if (state.pipMode) {
    renderStandalonePipStudio();
    startSimArmSync();
    return;
  }
  renderStudio();
  startSimArmSync();
})();
