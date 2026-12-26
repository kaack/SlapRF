import {
  STORAGE_KEY, THEME_KEY, EDGETX_EVENTS, PRESET_RADIO_UIDS, ICONS,
  esc, slugify, deriveElrsUidHex, getRadioSwitches,
} from "./constants";
import { VirtualEdgeTXHandsetVM, preloadModuleBitmaps } from "./vm";
import { scanCustomSelects } from "./custom_select";
import { BOXER_CONSOLE_SVG } from "./boxer_svg";
import { TX16S_CONSOLE_SVG, mountTx16sPipOverlay, type PipOverlayDeps } from "./pip";
import type { SimState, SlotId, ThemeMode } from "./types";

// ===================== Studio Application Controller =====================

const state: SimState = {
  theme: document.documentElement.dataset.theme === "light" ? "light" : "dark",
  targetUrl: "",
  defaultTargetUrl: "http://127.0.0.1:8090",
  scripts: [],
  pilots: [],
  dualHandsets: true,
  stageMode: false,
  hideTopBarInStage: false,
  splitApp: false,
  pipMode: false,
  pipActive: false,
  pipCorner: "bottom-right",
  pipInitialState: "docked",
  appRouteHash: "/races",
  paused: false,
  soundMuted: true,
  activeSlot: "A",
  slots: {
    A: {
      id: "A",
      label: "Handset A · Director",
      scriptName: "SlapRF.lua",
      formFactor: "tx16s_color",
      backlight: "white_oled",
      bindingPhrase: "oneeyefpv",
      uidHex: "44F381E29B0D",
      ch5Armed: false,
      linkOffline: false,
      vm: null,
    },
    B: {
      id: "B",
      label: "Handset B · Pilot",
      scriptName: "SlapRF.lua",
      formFactor: "boxer_mono",
      backlight: "white_oled",
      uidHex: "9A12C07741E2",
      ch5Armed: false,
      linkOffline: false,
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

function loadInitialConfig() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (typeof p.targetUrl === "string") state.targetUrl = p.targetUrl;
      if (typeof p.dualHandsets === "boolean") state.dualHandsets = p.dualHandsets;
      if (typeof p.stageMode === "boolean") state.stageMode = p.stageMode;
      if (typeof p.splitApp === "boolean") state.splitApp = p.splitApp;
      if (typeof p.appRouteHash === "string") state.appRouteHash = p.appRouteHash;
      if (typeof p.soundMuted === "boolean") state.soundMuted = p.soundMuted;
      applySlotPatch(state.slots.A, p.slotA);
      applySlotPatch(state.slots.B, p.slotB);
    }
  } catch (_) {}

  const q = new URLSearchParams(window.location.search);
  if (q.has("theme")) setTheme(q.get("theme"));
  if (q.has("target")) state.targetUrl = q.get("target") || "";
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
}

// ExpressLRS Backpack 6-byte UID derivation (matches internal/elrsosd & web/src/core/elrs_uid.ts)
function applySlotPatch(slot, patch) {
  if (!patch) return;
  if (patch.label) slot.label = String(patch.label);
  if (patch.scriptName) slot.scriptName = String(patch.scriptName);
  if (patch.formFactor) slot.formFactor = String(patch.formFactor);
  if (patch.backlight) slot.backlight = String(patch.backlight);
  if (typeof patch.bindingPhrase === "string") slot.bindingPhrase = patch.bindingPhrase;
  if (patch.uidHex) slot.uidHex = String(patch.uidHex).replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (typeof patch.ch5Armed === "boolean") slot.ch5Armed = patch.ch5Armed;
}

function applyQuerySlot(q, prefix, slot) {
  if (q.has(prefix)) slot.scriptName = q.get(prefix);
  if (q.has(prefix + "Form")) slot.formFactor = q.get(prefix + "Form");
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
  if (q.has(prefix + "Fresh")) slot.freshBoot = q.get(prefix + "Fresh") === "1" || q.get(prefix + "Fresh") === "true";
}

function saveConfig() {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        targetUrl: state.targetUrl,
        dualHandsets: state.dualHandsets,
        stageMode: state.stageMode,
        splitApp: state.splitApp,
        appRouteHash: state.appRouteHash,
        soundMuted: state.soundMuted,
        slotA: serializeSlot(state.slots.A),
        slotB: serializeSlot(state.slots.B),
      })
    );
  } catch (_) {}
}

function serializeSlot(s) {
  return {
    label: s.label,
    scriptName: s.scriptName,
    formFactor: s.formFactor,
    backlight: s.backlight,
    bindingPhrase: s.bindingPhrase || "",
    uidHex: s.uidHex,
    ch5Armed: Boolean(s.vm ? s.vm.ch5Armed : s.ch5Armed),
  };
}

async function fetchMetaAndScripts() {
  try {
    const metaRes = await fetch("/api/sim-meta");
    if (metaRes.ok) {
      const meta = await metaRes.json();
      if (meta.target) state.defaultTargetUrl = meta.target;
    }
  } catch (_) {}

  const scrRes = await fetch("/api/scripts", { cache: "no-store" });
  if (scrRes.ok) {
    const data = await scrRes.json();
    state.scripts = data.scripts || [];
    state.modules = data.modules || {};
    await preloadModuleBitmaps(state.modules);
  }

  try {
    const stRes = await fetch("/v1/state", {
      headers: state.targetUrl ? { "X-EdgeTX-Target": state.targetUrl } : {},
      cache: "no-store",
    });
    if (stRes.ok) {
      const st = await stRes.json();
      state.pilots = st.pilots || [];
    }
  } catch (_) {}
}

function effectiveSlaprfUrl() {
  return (state.targetUrl || state.defaultTargetUrl || "http://127.0.0.1:8090").replace(/\/+$/, "");
}

function renderHandsetCard(slot) {
  const activeAsset = state.scripts.find((s) => s.name === slot.scriptName) || state.scripts[0];
  if (activeAsset) slot.scriptName = activeAsset.name;
  const isMono = slot.formFactor !== "tx16s_color";
  const armed = Boolean(slot.vm ? slot.vm.ch5Armed : slot.ch5Armed);
  const offline = Boolean(slot.vm ? slot.vm.linkOffline : slot.linkOffline);
  const modelTag = isMono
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

  return `
    <section class="handset-card ${state.activeSlot === slot.id ? "is-kb-target" : ""}" data-handset-card="${slot.id}" data-testid="sim-edgetx-handset-${slot.id}">
      <header class="handset-head">
        <div class="handset-head-left">
          <span class="status-dot ${offline ? "is-down" : "is-up"}" data-link-dot="${slot.id}"></span>
          <span class="handset-name">${esc(slot.label)}</span>
          ${activeAsset ? `<span class="handset-script-tag mono">${esc(activeAsset.name)}</span>` : ""}
        </div>
        <div class="handset-head-right">
          <span class="kb-pill mono" title="Click handset to direct keyboard controls (Left/Right: Jog, Enter: Select, Backspace/Esc: Return)">${state.activeSlot === slot.id ? "KEYS ACTIVE" : "KEYS"}</span>
          <span class="badge mono">${modelTag}</span>
        </div>
      </header>

      <div class="handset-config-bar">
        <label class="cfg-field">
          <span>Lua Tool</span>
          <select class="input" data-testid="etx-${slot.id}-script" data-field="script" data-slot="${slot.id}">
            ${state.scripts.map((s) => `<option value="${esc(s.name)}" ${s.name === slot.scriptName ? "selected" : ""}>${esc(s.title)}</option>`).join("")}
          </select>
        </label>
        <label class="cfg-field">
          <span>Transmitter</span>
          <select class="input" data-testid="etx-${slot.id}-form" data-field="form" data-slot="${slot.id}">
            <option value="tx16s_color" ${slot.formFactor === "tx16s_color" ? "selected" : ""}>TX16S (480×272 Touch)</option>
            <option value="boxer_mono" ${slot.formFactor === "boxer_mono" ? "selected" : ""}>RadioMaster Boxer (128×64)</option>
            <option value="x9d_mono" ${slot.formFactor === "x9d_mono" ? "selected" : ""}>Taranis X9D (212×64)</option>
          </select>
        </label>
        <label class="cfg-field">
          <span>ELRS Binding Phrase</span>
          <input type="text" class="input" data-testid="etx-${slot.id}-phrase" data-field="phrase" data-slot="${slot.id}" value="${esc(slot.bindingPhrase || "")}" placeholder="Binding phrase" autocomplete="off" spellcheck="false" />
        </label>
        <label class="cfg-field">
          <span>ExpressLRS UID</span>
          <select class="input mono" data-testid="etx-${slot.id}-uid" data-field="uid" data-slot="${slot.id}">
            ${uidOpts.map((u) => `<option value="${esc(u.uid)}" ${u.uid === slot.uidHex ? "selected" : ""}>${esc(u.label)}</option>`).join("")}
          </select>
        </label>
        ${
          isMono
            ? `<label class="cfg-field">
                <span>Display Panel</span>
                <select class="input" data-testid="etx-${slot.id}-backlight" data-field="backlight" data-slot="${slot.id}">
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
            slot.formFactor === "tx16s_color"
              ? `<div class="tx16s-studio-rig">
                  <div class="tx16s-studio-lcd">
                    <canvas data-testid="etx-${slot.id}-canvas" data-canvas="${slot.id}"></canvas>
                  </div>
                  <div class="tx16s-studio-svg" aria-hidden="true">${TX16S_CONSOLE_SVG}</div>
                  <div class="tx16s-studio-sheen" aria-hidden="true"></div>
                  <div class="tx16s-studio-touch" data-touch-surface="${slot.id}">
                    <div class="etx-hitbox-layer" data-hitlayer="${slot.id}"></div>
                  </div>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-sys" data-hw="sys" data-slot="${slot.id}" title="SYS" aria-label="SYS Key" style="left:3.37%;top:5.44%;width:14.08%;height:10.89%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-exit" data-hw="exit" data-slot="${slot.id}" title="RETURN (Escape)" aria-label="Return / Back (Escape)" style="left:6.73%;top:22.18%;width:9.18%;height:8.47%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-next-page" data-hw="next_page" data-slot="${slot.id}" title="PAGE > (Next Page)" aria-label="Next Page (ArrowRight / PageDown)" style="left:6.73%;top:35.28%;width:9.18%;height:8.47%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-prev-page" data-hw="prev_page" data-slot="${slot.id}" title="PAGE < (Previous Page)" aria-label="Previous Page (ArrowLeft / PageUp)" style="left:6.73%;top:48.39%;width:9.18%;height:8.47%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-tele" data-hw="link" data-slot="${slot.id}" title="TELE (Toggle Link)" aria-label="TELE (Toggle Simulated Wi-Fi Link)" style="left:6.73%;top:61.49%;width:9.18%;height:8.47%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-hw="next_page" data-slot="${slot.id}" title="MDL" aria-label="MDL Key" style="left:82.55%;top:5.65%;width:14.08%;height:10.89%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-prev" data-hw="prev" data-slot="${slot.id}" title="Roll Left (Previous)" aria-label="Scroll Roller Left / Previous" style="left:81.4%;top:27.02%;width:4.5%;height:35.08%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-enter" data-hw="enter" data-slot="${slot.id}" title="Press Roller (ENTER)" aria-label="Roller Press (Enter)" style="left:85.9%;top:27.02%;width:4.7%;height:35.08%"></button>
                  <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-next" data-hw="next" data-slot="${slot.id}" title="Roll Right (Next)" aria-label="Scroll Roller Right / Next" style="left:90.6%;top:27.02%;width:4.5%;height:35.08%"></button>
                </div>`
              : slot.formFactor === "boxer_mono"
                ? `<div class="boxer-studio-rig">
                    <div class="boxer-studio-lcd">
                      <canvas data-testid="etx-${slot.id}-canvas" data-canvas="${slot.id}"></canvas>
                    </div>
                    <div class="tx16s-studio-svg" aria-hidden="true">${BOXER_CONSOLE_SVG}</div>
                    <div class="boxer-studio-sheen" aria-hidden="true"></div>
                    <div class="boxer-studio-touch" data-touch-surface="${slot.id}">
                      <div class="etx-hitbox-layer" data-hitlayer="${slot.id}"></div>
                    </div>
                    <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-sys" data-hw="sys" data-slot="${slot.id}" title="SYS" aria-label="SYS Key" style="left:2.36%;top:5.71%;width:10.66%;height:14.40%"></button>
                    <button type="button" class="tx16s-studio-hotspot is-pill" data-testid="etx-${slot.id}-exit" data-hw="exit" data-slot="${slot.id}" title="RETURN (Escape)" aria-label="Return / Back (Escape)" style="left:10.66%;top:21.20%;width:10.25%;height:10.87%"></button>
                    <button type="button" class="tx16s-studio-hotspot is-pill" data-testid="etx-${slot.id}-next-page" data-hw="next_page" data-slot="${slot.id}" title="PAGE > (Next Page)" aria-label="Next Page (ArrowRight / PageDown)" style="left:10.66%;top:36.14%;width:10.25%;height:10.87%"></button>
                    <button type="button" class="tx16s-studio-hotspot is-pill" data-testid="etx-${slot.id}-prev-page" data-hw="prev_page" data-slot="${slot.id}" title="PAGE < (Previous Page)" aria-label="Previous Page (ArrowLeft / PageUp)" style="left:10.66%;top:51.09%;width:10.25%;height:10.87%"></button>
                    <button type="button" class="tx16s-studio-hotspot is-pill" data-testid="etx-${slot.id}-tele" data-hw="link" data-slot="${slot.id}" title="TELE (Toggle Link)" aria-label="TELE (Toggle Simulated Wi-Fi Link)" style="left:10.66%;top:66.03%;width:10.25%;height:10.87%"></button>
                    <button type="button" class="tx16s-studio-hotspot" data-hw="next_page" data-slot="${slot.id}" title="MDL" aria-label="MDL Key" style="left:86.99%;top:5.71%;width:10.66%;height:14.40%"></button>
                    <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-prev" data-hw="prev" data-slot="${slot.id}" title="Roll Left (Previous)" aria-label="Scroll Roller Left / Previous" style="left:77.2%;top:28.26%;width:4.6%;height:42.39%"></button>
                    <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-enter" data-hw="enter" data-slot="${slot.id}" title="Press Roller (ENTER)" aria-label="Roller Press (Enter)" style="left:81.8%;top:28.26%;width:4.3%;height:42.39%"></button>
                    <button type="button" class="tx16s-studio-hotspot" data-testid="etx-${slot.id}-next" data-hw="next" data-slot="${slot.id}" title="Roll Right (Next)" aria-label="Scroll Roller Right / Next" style="left:86.1%;top:28.26%;width:4.6%;height:42.39%"></button>
                  </div>`
                : `<div class="etx-radio-faceplate">
                  <div class="etx-side-bank etx-side-left" role="group" aria-label="Navigation Keys">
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

        <div class="etx-state-bar" role="group" aria-label="Simulator State Controls">
          <div class="etx-key-cluster">
            <button type="button" class="etx-key ${armed ? "is-armed" : ""}" data-testid="etx-${slot.id}-arm" data-hw="arm" data-slot="${slot.id}" aria-label="Simulate Quad Arm Switch">
              <span class="dot ${armed ? "is-live" : "is-hollow"}" style="${armed ? "--c:var(--warn)" : ""}"></span>
              <span>${armed ? "ARMED" : "SAFE"}</span>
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
            <button type="button" class="etx-key" data-testid="etx-${slot.id}-bp-web" data-hw="bp_web" data-slot="${slot.id}" aria-label="Open Simulated Backpack Config Portal">
              <span>BP WEB</span>
            </button>
          </div>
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
        </div>
      </div>

      <div class="etx-error-banner" data-testid="etx-${slot.id}-error" data-err="${slot.id}" hidden></div>

      <footer class="handset-foot">
        <span class="mono" data-testid="etx-${slot.id}-stats" data-stats="${slot.id}">CRSF 0xCE · Initializing Lua 5.2 VM…</span>
        <span class="mono">UID ${esc(slot.uidHex.slice(0, 6))}</span>
      </footer>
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

  appEl.innerHTML = `
    <header class="studio-topbar" data-testid="etx-workbench-toolbar">
      <div class="topbar-left">
        <div class="brand-lockup">
          <span class="brand-mark">${ICONS.slaprf(22)}</span>
          <span>SlapRF</span>
        </div>
        <span class="crumb-sep">/</span>
        <span class="crumb-current">EdgeTX Radio Studio</span>
        ${
          state.stageMode
            ? ""
            : `<label class="target-input-wrap" title="Upstream SlapRF Server URL">
                <span class="status-dot is-up"></span>
                <input type="text" data-testid="etx-target-input" placeholder="${esc(state.defaultTargetUrl)}" value="${esc(state.targetUrl)}" />
              </label>`
        }
      </div>

      <div class="topbar-right">
        <div class="segmented" role="group" aria-label="Studio layout">
          <button type="button" class="${!state.stageMode && !state.splitApp ? "is-active" : ""}" data-act="mode-workbench">Workbench</button>
          <button type="button" class="${state.stageMode && !state.splitApp ? "is-active" : ""}" data-testid="etx-toggle-stage" data-act="toggle-stage">Stage</button>
          <button type="button" class="${state.splitApp ? "is-active" : ""}" data-testid="etx-toggle-split" data-act="toggle-split">Split App</button>
        </div>

        <div class="segmented" role="group" aria-label="Handset count">
          <button type="button" class="${!state.dualHandsets ? "is-active" : ""}" data-act="set-single">1 Radio</button>
          <button type="button" class="${state.dualHandsets ? "is-active" : ""}" data-testid="etx-toggle-dual" data-act="set-dual">2 Radios</button>
        </div>

        <button type="button" class="btn btn-sm ${!state.soundMuted ? "btn-armed" : "btn-ghost"}" data-testid="etx-toggle-sound" data-act="toggle-sound" title="Toggle WebAudio radio beeps">
          ${state.soundMuted ? ICONS.volumeOff(14) : ICONS.volumeOn(14)}
          <span>${state.soundMuted ? "Muted" : "Beeps"}</span>
        </button>

        <button type="button" class="btn btn-sm ${state.paused ? "btn-armed" : "btn-ghost"}" data-testid="etx-toggle-pause" data-act="toggle-pause" title="Pause or resume Lua VMs">
          ${state.paused ? ICONS.play(13) : ICONS.pause(13)}
          <span>${state.paused ? "Resume" : "Pause"}</span>
        </button>

        <button type="button" class="btn btn-sm" data-testid="etx-reload-scripts" data-act="reload" title="Reload tools/edgetx/*.lua from disk">
          ${ICONS.reset(13)}
          <span>Reload .lua</span>
        </button>

        <button type="button" class="btn btn-sm btn-icon btn-ghost" data-act="toggle-theme" title="Switch Dark / Light theme" aria-label="Switch theme">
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

        <div class="workbench-grid ${state.dualHandsets ? "is-dual" : ""} ${state.splitApp ? "is-stacked" : ""}" data-testid="etx-workbench-grid">
          ${renderHandsetCard(state.slots.A)}
          ${state.dualHandsets ? renderHandsetCard(state.slots.B) : ""}
        </div>
      </div>
    </main>
  `;

  scanCustomSelects(app);
  bootSlot("A");
  if (state.dualHandsets) bootSlot("B");
}

function bootSlot(slotId) {
  const slot = state.slots[slotId];
  if (slotId === "B" && !state.dualHandsets) return;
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
    screenUnlocked: Boolean(slot.screenUnlocked),
    linkOffline: slot.linkOffline,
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
    },
    authRequired: Boolean(slot.authRequired),
    paused: state.paused,
    fluidCssSize: slot.formFactor === "tx16s_color" || slot.formFactor === "boxer_mono",
    minBackingScale: slot.formFactor === "tx16s_color" ? 3 : slot.formFactor === "boxer_mono" ? 2 : 0,
    getTargetHeader: () => state.targetUrl.trim(),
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
    .map((b) => {
      const left = ((b.x / dims.width) * 100).toFixed(3);
      const top = ((b.y / dims.height) * 100).toFixed(3);
      const w = ((b.w / dims.width) * 100).toFixed(3);
      const h = ((b.h / dims.height) * 100).toFixed(3);
      const cx = Math.round(b.x + b.w / 2);
      const cy = Math.round(b.y + b.h / 2);
      const slug = slugify(b.target || b.label || `btn-${b.index}`);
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
        style="left:${left}%;top:${top}%;width:${w}%;height:${h}%"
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
  const toLcd = (ev) => {
    const dims = state.slots[slotId].vm?.getDimensions() || { width: 480, height: 272 };
    const rect = rectEl.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * dims.width,
      y: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * dims.height,
    };
  };

  surface.addEventListener("mousedown", (ev) => {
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
      saveConfig();
      renderStudio();
    } else if (act === "toggle-theme") {
      setTheme(state.theme === "light" ? "dark" : "light");
      renderStudio();
    }
    return;
  }

  const hwBtn = t.closest("[data-hw]");
  if (hwBtn) {
    const slotId = hwBtn.dataset.slot === "B" ? "B" : "A";
    setActiveKeyboardSlot(slotId);
    const slot = state.slots[slotId];
    const vm = slot.vm;
    hwBtn.blur();
    if (!vm) return;
    const hw = hwBtn.dataset.hw;
    if (hw === "prev") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV);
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
      vm.ch5Armed = !vm.ch5Armed;
      slot.ch5Armed = vm.ch5Armed;
      saveConfig();
      hwBtn.classList.toggle("is-armed", vm.ch5Armed);
      const labelSpan = hwBtn.querySelector("span:last-child");
      const btnDot = hwBtn.querySelector(".dot");
      if (labelSpan) labelSpan.textContent = vm.ch5Armed ? "ARMED" : "SAFE";
      if (btnDot) {
        btnDot.classList.toggle("is-live", vm.ch5Armed);
        btnDot.classList.toggle("is-hollow", !vm.ch5Armed);
        btnDot.setAttribute("style", vm.ch5Armed ? "--c:var(--warn)" : "");
      }
      vm.scheduleImmediateStep();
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
      window.open("/backpack/", "_blank", "noopener");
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

document.addEventListener("change", (ev) => {
  if (state.pipActive) return;
  const t = ev.target;
  if (!(t instanceof HTMLElement)) return;
  if (t.matches("[data-testid='etx-target-input']")) {
    state.targetUrl = t.value.trim();
    saveConfig();
    renderStudio();
    return;
  }
  if (t instanceof HTMLInputElement && t.dataset.field === "phrase") {
    const slotId = t.dataset.slot === "B" ? "B" : "A";
    setActiveKeyboardSlot(slotId);
    const slot = state.slots[slotId];
    const phrase = t.value.trim();
    slot.bindingPhrase = phrase;
    if (phrase) {
      slot.uidHex = deriveElrsUidHex(phrase);
      slot.vm?.setUidHex(slot.uidHex);
    }
    t.blur();
    saveConfig();
    renderStudio();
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
      slot.formFactor = t.value;
      saveConfig();
      renderStudio();
    } else if (f === "uid") {
      slot.uidHex = t.value;
      slot.bindingPhrase = "";
      slot.vm?.setUidHex(slot.uidHex);
      saveConfig();
      renderStudio();
    } else if (f === "backlight") {
      slot.backlight = t.value;
      slot.vm?.setMonoBacklight(slot.backlight);
      saveConfig();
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
    if (tag === "input" || tag === "textarea") return;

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
  return { state, effectiveSlaprfUrl, bindCanvasEvents, updateHitboxesDom };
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
  if (labelSpan) labelSpan.textContent = armed ? "ARMED" : "SAFE";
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
        fetch("/v1/sim", { headers: hdrs, cache: "no-store" }),
        fetch("/v1/state", { headers: hdrs, cache: "no-store" }),
      ]);
      if (!simRes.ok || !stRes.ok) return;
      const data = await simRes.json();
      const st = await stRes.json();
      if (Array.isArray(st?.pilots)) state.pilots = st.pilots;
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
      for (const slotId of slotIds) {
        const slot = state.slots[slotId];
        const vm = slot?.vm;
        if (!slot || !vm || slot.manualArmOverride) continue;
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
      const vm = resolveSlot(slotId)?.vm as any;
      return Boolean(vm && vm.scriptLoaded);
    },
    screenText: (slotId?: string) => {
      const vm = resolveSlot(slotId)?.vm as any;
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
      vm.ch5Armed = next;
      slot.screenUnlocked = !next;
      vm.screenUnlocked = !next;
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
        return window.localStorage.getItem(pfx + String(path || "")) ?? "";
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
        window.localStorage.setItem(pfx + String(path || ""), String(content ?? ""));
        return true;
      } catch (_) {
        return false;
      }
    },
    clearSdFiles: (slotId?: string) => {
      try {
        const keys: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (!k) continue;
          if (slotId === "A" && k.startsWith("slaprf_etx_sd:")) keys.push(k);
          else if (slotId === "B" && k.startsWith("slaprf_etx_sd_B:")) keys.push(k);
          else if (!slotId && (k.startsWith("slaprf_etx_sd:") || k.startsWith("slaprf_etx_sd_B:"))) keys.push(k);
        }
        for (const k of keys) window.localStorage.removeItem(k);
        return keys.length;
      } catch (_) {
        return 0;
      }
    },
  };
}

(async () => {
  installE2EBridge();
  if (window.__SLAPRF_EDGETX_PIP_CONFIG) {
    await mountTx16sPipOverlay(pipDeps(), window.__SLAPRF_EDGETX_PIP_CONFIG);
    startSimArmSync();
    return;
  }
  loadInitialConfig();
  await fetchMetaAndScripts();
  if (state.pipMode) {
    renderStandalonePipStudio();
    startSimArmSync();
    return;
  }
  renderStudio();
  startSimArmSync();
})();
