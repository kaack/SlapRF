import { EDGETX_EVENTS, esc } from "./constants";
import { VirtualEdgeTXHandsetVM, preloadModuleBitmaps } from "./vm";
import { resolveSimScriptsUrl } from "./demo_bridge";
import {
  TX16S_CONSOLE_SVG,
  TX16S_CONSOLE_LIGHT_SVG,
  TX16S_FULL_SVG,
  TX16S_FULL_LIGHT_SVG,
  getTx16sConsoleSvg,
  getTx16sFullSvg,
} from "./tx16s_svg";
import type { PipOverlayConfig, SimState, SlotId, VirtualHitbox } from "./types";

export {
  TX16S_CONSOLE_SVG,
  TX16S_CONSOLE_LIGHT_SVG,
  TX16S_FULL_SVG,
  TX16S_FULL_LIGHT_SVG,
  getTx16sConsoleSvg,
  getTx16sFullSvg,
};

export interface PipOverlayDeps {
  state: SimState;
  effectiveSlaprfUrl: () => string;
  bindCanvasEvents: (surface: HTMLElement | null, slotId: SlotId, canvasEl: HTMLCanvasElement | null) => void;
  updateHitboxesDom: (slotId: SlotId, hitboxes: VirtualHitbox[]) => void;
  shouldIgnoreHitClick?: () => boolean;
}

// ===================== Sleek SlapRF Vector RadioMaster TX16S PiP Overlay =====================

const TX16S_PIP_CSS = `
  #slaprf-tx16s-pip-root,
  #slaprf-tx16s-pip-root * {
    box-sizing: border-box;
    user-select: none;
    -webkit-user-select: none;
  }
  #slaprf-tx16s-pip-root {
    position: fixed;
    inset: 0;
    z-index: 2147483620;
    pointer-events: none;
    font-family: "Plus Jakarta Sans", "Inter", ui-sans-serif, system-ui, -apple-system, sans-serif;
  }
  #slaprf-tx16s-pip-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(7, 9, 13, 0.78);
    opacity: 0;
    will-change: opacity;
    pointer-events: none;
    transition: opacity 380ms cubic-bezier(0.32, 0.72, 0, 1);
  }
  #slaprf-tx16s-pip-root.is-expanded #slaprf-tx16s-pip-backdrop {
    opacity: 1;
    pointer-events: auto;
    cursor: pointer;
  }

  /* Intrinsic stage matches Companion-style TX16S lower console (980 x 496) */
  #slaprf-tx16s-pip-stage {
    position: fixed;
    left: 50%;
    top: 50%;
    width: 980px;
    height: 496px;
    margin-left: -490px;
    margin-top: -248px;
    transform-origin: 50% 50%;
    pointer-events: auto;
    will-change: transform;
    backface-visibility: hidden;
    transition: transform 380ms cubic-bezier(0.32, 0.72, 0, 1), opacity 240ms ease;
  }
  /* Expanded Hero Mode: Companion-style screen + side buttons centered cleanly in viewport */
  #slaprf-tx16s-pip-root.is-expanded #slaprf-tx16s-pip-stage {
    transform: translate3d(0px, -8px, 0px) scale(1.04);
    opacity: 1;
  }
  /* Docked Corner PiP Mode: full TX16S silhouette + antenna (228 x 277 CSS px) anchored in corner */
  #slaprf-tx16s-pip-root.is-docked[data-corner="bottom-right"] #slaprf-tx16s-pip-stage {
    transform: translate3d(calc(50vw - 136px), calc(50vh - 101px), 0px) scale(0.22);
    opacity: 1;
  }
  #slaprf-tx16s-pip-root.is-docked[data-corner="bottom-left"] #slaprf-tx16s-pip-stage {
    transform: translate3d(calc(-50vw + 136px), calc(50vh - 101px), 0px) scale(0.22);
    opacity: 1;
  }
  #slaprf-tx16s-pip-root.is-docked[data-corner="top-right"] #slaprf-tx16s-pip-stage {
    transform: translate3d(calc(50vw - 136px), calc(-50vh + 308px), 0px) scale(0.22);
    opacity: 1;
  }
  #slaprf-tx16s-pip-root.is-hidden #slaprf-tx16s-pip-stage {
    transform: translate3d(calc(50vw - 136px), calc(50vh - 60px), 0px) scale(0.16);
    opacity: 0;
    pointer-events: none;
  }

  .tx16s-photo-rig {
    position: relative;
    width: 100%;
    height: 100%;
  }
  .tx16s-photo-rig::before {
    content: "";
    position: absolute;
    inset: -38px -52px -54px -52px;
    z-index: 0;
    pointer-events: none;
    background: radial-gradient(ellipse at 50% 53%, rgba(0, 0, 0, 0.82) 36%, rgba(0, 0, 0, 0.40) 56%, rgba(0, 0, 0, 0) 74%);
  }
  .tx16s-photo-rig.is-buzzing {
    animation: tx16sHapticBuzz 105ms linear 3;
  }
  @keyframes tx16sHapticBuzz {
    0%, 100% { transform: translateX(0); }
    25% { transform: translateX(-2.5px); }
    75% { transform: translateX(2.5px); }
  }

  /* Layer 1: Live 3x Retina 480x272 IPS Canvas seated behind the transparent SVG bezel cutout */
  .tx16s-lcd-backing {
    position: absolute;
    left: 22.24%;
    top: 12.70%;
    width: 55.72%;
    height: 61.29%;
    z-index: 1;
    background: #050608;
    overflow: hidden;
    border-radius: 2px;
  }
  .tx16s-lcd-backing canvas {
    display: block;
    width: 100%;
    height: 100%;
  }

  /* Layer 2a: Expanded Companion-style TX16S lower console pre-rasterized texture */
  .tx16s-svg-console {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: 2;
    pointer-events: none;
    opacity: 1;
    transition: opacity 280ms cubic-bezier(0.32, 0.72, 0, 1);
  }
  #slaprf-tx16s-pip-root.is-docked .tx16s-svg-console {
    opacity: 0;
  }

  /* Layer 2b: Docked Full TX16S pre-rasterized texture aligned so its 440x246 LCD cutout matches 1:1 */
  .tx16s-svg-full {
    position: absolute;
    left: -3.011%;
    top: -165.303%;
    width: 105.974%;
    height: 269.289%;
    z-index: 2;
    pointer-events: none;
    opacity: 0;
    transition: opacity 280ms cubic-bezier(0.32, 0.72, 0, 1);
  }
  #slaprf-tx16s-pip-root.is-docked .tx16s-svg-full {
    opacity: 1;
  }
  .tx16s-svg-console canvas,
  .tx16s-svg-full canvas {
    display: block;
    width: 100%;
    height: 100%;
  }

  /* Subtle LCD inner glass depth & reflection */
  .tx16s-lcd-glass-sheen {
    position: absolute;
    left: 22.347%;
    top: 12.903%;
    width: 55.510%;
    height: 60.887%;
    z-index: 3;
    pointer-events: none;
    box-shadow: inset 0 1.5px 4px rgba(0, 0, 0, 0.65), inset 0 0 0 1px rgba(255, 255, 255, 0.04);
    background: linear-gradient(165deg, rgba(255, 255, 255, 0.024) 0%, rgba(255, 255, 255, 0) 36%);
    transition: background 240ms ease;
  }
  /* Docked mini radio: screen appears powered off / standby until expanded */
  #slaprf-tx16s-pip-root.is-docked .tx16s-lcd-glass {
    background: linear-gradient(150deg, #10141c 0%, #07090d 55%, #050609 100%);
    box-shadow: inset 0 2px 6px rgba(0, 0, 0, 0.85), inset 0 0 0 1px rgba(255, 255, 255, 0.06);
  }

  /* Layer 4: Exact 480x272 Touch Hitbox Projection Layer */
  .tx16s-lcd-touch-surface {
    position: absolute;
    left: 22.347%;
    top: 12.903%;
    width: 55.510%;
    height: 60.887%;
    z-index: 4;
    cursor: pointer;
  }
  .tx16s-lcd-touch-surface .etx-hitbox-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .tx16s-lcd-touch-surface .etx-touch-hitbox {
    position: absolute;
    pointer-events: auto;
    background: transparent;
    border: 1.5px solid transparent;
    border-radius: 4px;
    padding: 0;
    margin: 0;
    cursor: pointer;
    color: transparent;
    font-size: 0;
    outline: none;
    transition: border-color 90ms ease, background-color 90ms ease;
  }
  .tx16s-lcd-touch-surface .etx-touch-hitbox:hover,
  .tx16s-lcd-touch-surface .etx-touch-hitbox:focus-visible {
    border-color: transparent;
    background: transparent;
  }
  .tx16s-lcd-touch-surface .etx-touch-hitbox:active {
    background: rgba(255, 255, 255, 0.08);
  }

  /* Layer 5: Transparent Hotspots Mapped Over TX16S Console Buttons & Scroll Roller */
  .tx16s-real-hotspot {
    position: absolute;
    z-index: 5;
    background: transparent;
    border: 1.5px solid transparent;
    border-radius: 8px;
    padding: 0;
    margin: 0;
    cursor: pointer;
    color: transparent;
    font-size: 0;
    outline: none;
    transition: background-color 100ms ease;
  }
  #slaprf-tx16s-pip-root.is-docked .tx16s-real-hotspot {
    pointer-events: none;
  }
  .tx16s-real-hotspot:hover,
  .tx16s-real-hotspot:focus-visible {
    border-color: transparent;
    background: transparent;
    box-shadow: none;
  }
  .tx16s-real-hotspot:active {
    background: rgba(255, 255, 255, 0.10);
  }

  /* Docked Click-to-Enlarge Shield Wrapping Full Docked TX16S Silhouette & Counter-Scaled Label Pill */
  .tx16s-pip-dock-shield {
    position: absolute;
    left: -42px;
    top: -832px;
    width: 1064px;
    height: 1362px;
    border-radius: 56px;
    border: 4px solid transparent;
    background: transparent;
    cursor: pointer;
    z-index: 40;
    padding: 0;
    margin: 0;
    outline: none;
    transition: border-color 180ms ease, box-shadow 180ms ease, opacity 220ms ease;
  }
  #slaprf-tx16s-pip-root.is-expanded .tx16s-pip-dock-shield,
  #slaprf-tx16s-pip-root.is-hidden .tx16s-pip-dock-shield {
    opacity: 0;
    pointer-events: none;
  }
  .tx16s-pip-dock-shield:hover,
  .tx16s-pip-dock-shield:focus-visible {
    border-color: rgba(212, 255, 58, 0.75);
    box-shadow: 0 0 0 8px rgba(212, 255, 58, 0.14);
  }
  .tx16s-pip-dock-badge {
    position: absolute;
    left: 50%;
    bottom: -46px;
    transform: translateX(-50%) scale(4.545);
    transform-origin: 50% 100%;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 25px;
    padding: 0 11px;
    border-radius: 999px;
    background: rgba(15, 17, 22, 0.95);
    border: 1px solid rgba(255, 255, 255, 0.16);
    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.65);
    color: #ecedef;
    font-size: 11px;
    font-weight: 650;
    letter-spacing: -0.01em;
    white-space: nowrap;
    pointer-events: none;
    transition: border-color 160ms ease;
  }
  .tx16s-pip-dock-shield:hover .tx16s-pip-dock-badge {
    border-color: rgba(212, 255, 58, 0.68);
  }
  .tx16s-pip-live-dot {
    width: 6.5px;
    height: 6.5px;
    border-radius: 999px;
    background: #34d399;
    box-shadow: 0 0 0 3px rgba(52, 211, 153, 0.18);
    flex-shrink: 0;
  }
  .tx16s-pip-live-dot.is-down {
    background: #fbbf24;
    box-shadow: 0 0 0 3px rgba(251, 191, 36, 0.18);
  }
  .tx16s-pip-expand-glyph {
    color: #d4ff3a;
    font-size: 11.5px;
    margin-left: 2px;
  }

  /* Expanded Top-Right Floating HUD Controls (CH5 Arm Switch Pill + Dock Radio Pill) */
  #slaprf-tx16s-pip-hud {
    position: fixed;
    top: 18px;
    right: 22px;
    z-index: 2147483625;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    opacity: 0;
    pointer-events: none;
    transform: translateY(-6px);
    transition: opacity 260ms ease, transform 260ms ease;
  }
  #slaprf-tx16s-pip-root.is-expanded #slaprf-tx16s-pip-hud {
    opacity: 1;
    pointer-events: auto;
    transform: translateY(0);
  }
  .tx16s-hud-pill {
    height: 34px;
    padding: 0 14px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.16);
    background: rgba(16, 19, 25, 0.94);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    color: #ecedef;
    font-family: inherit;
    font-size: 12px;
    font-weight: 650;
    letter-spacing: -0.01em;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
    transition: border-color 140ms ease, background 140ms ease, color 140ms ease;
  }
  .tx16s-hud-pill:hover {
    background: rgba(24, 28, 36, 0.98);
    border-color: rgba(255, 255, 255, 0.34);
  }
  .tx16s-hud-pill.is-arm-pill.is-armed {
    border-color: rgba(251, 191, 36, 0.72);
    background: rgba(42, 31, 14, 0.94);
    color: #fbbf24;
  }
  .tx16s-hud-pill.is-dock-pill {
    border-color: rgba(212, 255, 58, 0.45);
  }
  .tx16s-hud-pill.is-dock-pill:hover {
    border-color: #d4ff3a;
  }
  .tx16s-hud-pill.is-dock-pill svg {
    color: #d4ff3a;
  }
`;

export async function mountTx16sPipOverlay(deps: PipOverlayDeps, rawCfg?: PipOverlayConfig): Promise<Record<string, any>> {
  const { state, effectiveSlaprfUrl, bindCanvasEvents, updateHitboxesDom } = deps;
  state.pipActive = true;
  const cfg = rawCfg || {};
  if (Array.isArray(cfg.scripts) && cfg.scripts.length > 0) {
    state.scripts = cfg.scripts;
  } else if (!state.scripts || state.scripts.length === 0) {
    const scriptsUrl = cfg.scriptsUrl || resolveSimScriptsUrl();
    const scrRes = await fetch(scriptsUrl, { cache: "no-store" });
    if (scrRes.ok) {
      const data = await scrRes.json();
      state.scripts = data.scripts || [];
      state.modules = data.modules || {};
    }
  }
  await preloadModuleBitmaps(state.modules);

  const slot = state.slots.A;
  if (cfg.script) slot.scriptName = String(cfg.script);
  slot.formFactor = cfg.formFactor || "tx16s_color";
  if (cfg.uidHex) slot.uidHex = String(cfg.uidHex).replace(/[^0-9a-fA-F]/g, "").toUpperCase();
  if (cfg.label) slot.label = String(cfg.label);
  else if (!cfg.label && (!slot.label || slot.label.startsWith("Handset A"))) {
    const found = state.scripts.find((s) => s.name === slot.scriptName);
    slot.label = found ? `TX16S · ${found.title.replace(/^SlapRF:\s*/i, "")}` : "TX16S · EdgeTX";
  }
  if (typeof cfg.linkOffline === "boolean") slot.linkOffline = cfg.linkOffline;
  if (typeof cfg.authRequired === "boolean") slot.authRequired = cfg.authRequired;
  if (typeof cfg.ch5Armed === "boolean") slot.ch5Armed = cfg.ch5Armed;
  if (typeof cfg.soundMuted === "boolean") state.soundMuted = cfg.soundMuted;
  else state.soundMuted = false;
  if (typeof cfg.targetUrl === "string") state.targetUrl = cfg.targetUrl;

  let corner = String(cfg.corner || state.pipCorner || "bottom-right").toLowerCase();
  if (corner !== "bottom-left" && corner !== "top-right" && corner !== "bottom-right") {
    corner = "bottom-right";
  }
  let mode = String(cfg.initialState || state.pipInitialState || "docked").toLowerCase();
  if (mode !== "expanded" && mode !== "hidden" && mode !== "docked") {
    mode = "docked";
  }

  let styleEl = document.getElementById("slaprf-tx16s-pip-style");
  if (!styleEl) {
    styleEl = document.createElement("style");
    styleEl.id = "slaprf-tx16s-pip-style";
    styleEl.textContent = TX16S_PIP_CSS;
    document.head.appendChild(styleEl);
  }

  const existing = document.getElementById("slaprf-tx16s-pip-root");
  if (existing) {
    slot.vm?.dispose();
    slot.vm = null;
    existing.remove();
  }

  const root = document.createElement("div");
  root.id = "slaprf-tx16s-pip-root";
  root.dataset.corner = corner;
  root.className = mode === "expanded" ? "is-expanded" : mode === "hidden" ? "is-hidden" : "is-docked";

  const armed = Boolean(slot.ch5Armed);
  const offline = Boolean(slot.linkOffline);
  const hideSimHud = Boolean(cfg.hideSimHud);
  const qBootHome = new URLSearchParams(window.location.search).get("boot") === "home";
  const bootToHome = typeof cfg.bootToHome === "boolean" ? cfg.bootToHome : qBootHome;

  root.innerHTML = `
    <div id="slaprf-tx16s-pip-backdrop" data-testid="etx-pip-backdrop"></div>

    <div id="slaprf-tx16s-pip-hud" ${hideSimHud ? 'style="display:none"' : ""}>
      <button type="button" class="tx16s-hud-pill is-arm-pill ${armed ? "is-armed" : ""}" data-testid="etx-A-arm" data-pip-hw="arm" aria-label="Toggle Quad Arm Switch">
        <span class="tx16s-pip-live-dot" style="background:${armed ? "#fbbf24" : "#64748b"};box-shadow:${armed ? "0 0 0 3px rgba(251,191,36,0.22)" : "none"}"></span>
        <span data-pip-arm-text>Quad Arm · ${armed ? "ARMED" : "DISARMED"}</span>
      </button>
      <button type="button" class="tx16s-hud-pill is-dock-pill" data-testid="etx-pip-minimize" aria-label="Minimize TX16S radio to corner">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
        <span>Dock Radio</span>
      </button>
    </div>

    <div id="slaprf-tx16s-pip-stage" data-testid="etx-pip-stage">
      <button type="button" class="tx16s-pip-dock-shield" data-testid="etx-pip-expand" aria-label="Click to enlarge TX16S radio">
        <span class="tx16s-pip-dock-badge">
          <span class="tx16s-pip-live-dot ${offline ? "is-down" : ""}" data-pip-dock-dot></span>
          <span data-pip-dock-label>${esc(slot.label)}</span>
          <span class="tx16s-pip-expand-glyph">&#x2922;</span>
        </span>
      </button>

      <div class="tx16s-photo-rig" data-bezel="A" data-testid="etx-A-bezel">
        <div class="tx16s-lcd-backing">
          <canvas data-testid="etx-A-canvas" data-canvas="A"></canvas>
        </div>

        <div class="tx16s-svg-console" aria-hidden="true"><canvas data-pip-tex="console" width="1960" height="992"></canvas></div>
        <div class="tx16s-svg-full" aria-hidden="true"><canvas data-pip-tex="full" width="1040" height="1336"></canvas></div>

        <div class="tx16s-lcd-glass-sheen"></div>

        <div class="tx16s-lcd-touch-surface" data-pip-touch-surface="A">
          <div class="etx-hitbox-layer" data-hitlayer="A"></div>
        </div>

        <!-- TX16S Console Hardware Button & Scroll Roller Hotspots -->
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-sys" data-pip-hw="sys" aria-label="SYS Key" style="left:3.37%;top:5.44%;width:14.08%;height:10.89%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-exit" data-pip-hw="exit" aria-label="RTN (Return / Back)" style="left:6.73%;top:22.18%;width:9.18%;height:8.47%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-next-page" data-pip-hw="next_page" aria-label="PAGE > (Next Page)" style="left:6.73%;top:35.28%;width:9.18%;height:8.47%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-prev-page" data-pip-hw="prev_page" aria-label="PAGE < (Previous Page)" style="left:6.73%;top:48.39%;width:9.18%;height:8.47%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-link" data-pip-hw="link" aria-label="TELE (Toggle Simulated Wi-Fi Link)" style="left:6.73%;top:61.49%;width:9.18%;height:8.47%"></button>

        <button type="button" class="tx16s-real-hotspot" data-pip-hw="next_page" aria-label="MDL Key" style="left:82.55%;top:5.65%;width:14.08%;height:10.89%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-prev" data-pip-hw="prev" aria-label="Scroll Roller Left" style="left:81.4%;top:27.02%;width:4.5%;height:35.08%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-enter" data-pip-hw="enter" aria-label="Scroll Roller Press (ENTER)" style="left:85.9%;top:27.02%;width:4.7%;height:35.08%"></button>
        <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-next" data-pip-hw="next" aria-label="Scroll Roller Right" style="left:90.6%;top:27.02%;width:4.5%;height:35.08%"></button>
      </div>
    </div>
  `;

  document.body.appendChild(root);

  const rasterizeSvgOntoCanvas = (svgMarkup: string, cv: HTMLCanvasElement | null, fallbackHost: Element | null): Promise<void> => {
    if (!cv || typeof Image === "undefined") {
      if (fallbackHost) fallbackHost.innerHTML = svgMarkup;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const img = new Image();
      const finish = () => {
        const ctx = cv.getContext("2d");
        if (ctx && img.naturalWidth > 0) {
          ctx.clearRect(0, 0, cv.width, cv.height);
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
        } else if (fallbackHost) {
          fallbackHost.innerHTML = svgMarkup;
        }
        resolve();
      };
      img.onload = finish;
      img.onerror = () => {
        if (fallbackHost) fallbackHost.innerHTML = svgMarkup;
        resolve();
      };
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgMarkup);
    });
  };
  await Promise.all([
    rasterizeSvgOntoCanvas(
      getTx16sConsoleSvg(deps.state.theme),
      root.querySelector<HTMLCanvasElement>("canvas[data-pip-tex='console']"),
      root.querySelector(".tx16s-svg-console"),
    ),
    rasterizeSvgOntoCanvas(
      getTx16sFullSvg(deps.state.theme),
      root.querySelector<HTMLCanvasElement>("canvas[data-pip-tex='full']"),
      root.querySelector(".tx16s-svg-full"),
    ),
  ]);

  const syncArmVisuals = (isArmed) => {
    slot.ch5Armed = Boolean(isArmed);
    const pill = root.querySelector(".is-arm-pill");
    if (pill) {
      pill.classList.toggle("is-armed", slot.ch5Armed);
      const dot = pill.querySelector(".tx16s-pip-live-dot");
      if (dot) {
        dot.style.background = slot.ch5Armed ? "#fbbf24" : "#64748b";
        dot.style.boxShadow = slot.ch5Armed ? "0 0 0 3px rgba(251,191,36,0.22)" : "none";
      }
    }
    const sfTxt = root.querySelector("[data-pip-arm-text]");
    if (sfTxt) sfTxt.textContent = `Quad Arm · ${slot.ch5Armed ? "ARMED" : "DISARMED"}`;
  };

  const syncLinkVisuals = (isOff) => {
    slot.linkOffline = Boolean(isOff);
    root.querySelectorAll("[data-pip-dock-dot]").forEach((d) => d.classList.toggle("is-down", slot.linkOffline));
  };

  const setExpandedState = (nextState) => {
    if (mode !== nextState && slot.vm && typeof slot.vm.suspendRenderFor === "function") {
      slot.vm.suspendRenderFor(390);
    }
    mode = nextState;
    root.classList.toggle("is-expanded", mode === "expanded");
    root.classList.toggle("is-docked", mode === "docked");
    root.classList.toggle("is-hidden", mode === "hidden");
  };

  const asset = state.scripts.find((s) => s.name === slot.scriptName) || state.scripts[0];
  const canvas = root.querySelector("canvas[data-canvas='A']");
  const touchSurface = root.querySelector("[data-pip-touch-surface='A']");
  if (asset && canvas) {
    const vm = new VirtualEdgeTXHandsetVM({
      uidHex: slot.uidHex,
      formFactor: "tx16s_color",
      soundMuted: state.soundMuted,
      ch5Armed: slot.ch5Armed,
      screenUnlocked: !Boolean(slot.ch5Armed),
      freshBoot: Boolean(cfg.freshBoot),
      elrsUidSynced: typeof cfg.elrsUidSynced === "boolean" ? cfg.elrsUidSynced : !cfg.freshBoot,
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
      bootToHome,
      modelName: cfg.modelName || "DD OZR-5X",
      availableScripts: state.scripts,
      initialScriptName: asset.name,
      onScriptSelected: (picked) => {
        slot.scriptName = picked.name;
      },
      paused: false,
      minBackingScale: 3,
      fluidCssSize: true,
      getTargetHeader: () => state.targetUrl.trim(),
      getModules: () => state.modules,
      onStatsChanged: () => {},
      onHitboxesChanged: (hbs) => updateHitboxesDom("A", hbs),
      onLinkStateChanged: (isOff) => syncLinkVisuals(isOff),
      onServerArmedChanged: (isArmed) => syncArmVisuals(isArmed),
    });
    slot.vm = vm;
    vm.attachCanvas(canvas);
    bindCanvasEvents(touchSurface || canvas, "A", canvas);
    vm.loadScript(asset.source);
    root.dataset.vmReady = "1";
  }

  root.addEventListener("click", (ev) => {
    const t = ev.target;
    if (!(t instanceof Element)) return;

    if (t.id === "slaprf-tx16s-pip-backdrop" || t.closest("[data-testid='etx-pip-minimize']")) {
      setExpandedState("docked");
      return;
    }
    if (t.closest("[data-testid='etx-pip-expand']")) {
      setExpandedState("expanded");
      return;
    }

    const hitBtn = t.closest("[data-etx-hit]");
    if (hitBtn) {
      if (deps.shouldIgnoreHitClick && deps.shouldIgnoreHitClick()) {
        ev.preventDefault();
        return;
      }
      const vm = slot.vm;
      if (!vm) return;
      const cx = Number(hitBtn.dataset.etxCx);
      const cy = Number(hitBtn.dataset.etxCy);
      vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, { x: cx, y: cy });
      vm.pushEvent(EDGETX_EVENTS.TOUCH_TAP, { x: cx, y: cy });
      hitBtn.blur();
      return;
    }

    const hwBtn = t.closest("[data-pip-hw]");
    if (hwBtn) {
      const vm = slot.vm;
      hwBtn.blur();
      if (!vm) return;
      const hw = hwBtn.getAttribute("data-pip-hw");
      if (hw === "sys") vm.pressSysKey();
      else if (hw === "prev") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV);
      else if (hw === "next") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT);
      else if (hw === "enter") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER);
      else if (hw === "exit") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_EXIT);
      else if (hw === "next_page") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_NEXT_PAGE);
      else if (hw === "prev_page") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV_PAGE);
      else if (hw === "arm") {
        const nextArmed = !vm.ch5Armed;
        vm.screenUnlocked = !nextArmed;
        vm.setCh5Armed(nextArmed, true);
        syncArmVisuals(nextArmed);
      } else if (hw === "link") {
        vm.setLinkOffline(!Boolean(vm.linkOffline));
        syncLinkVisuals(vm.linkOffline);
      }
    }
  });

  const controller = {
    expand: () => setExpandedState("expanded"),
    dock: () => setExpandedState("docked"),
    hide: () => setExpandedState("hidden"),
    isExpanded: () => mode === "expanded",
    setCorner: (nextCorner) => {
      if (nextCorner === "bottom-left" || nextCorner === "top-right" || nextCorner === "bottom-right") {
        corner = nextCorner;
        root.dataset.corner = corner;
      }
    },
    setArmed: (armBool) => {
      if (!slot.vm) return;
      const nextArmed = Boolean(armBool);
      slot.vm.screenUnlocked = !nextArmed;
      slot.vm.setCh5Armed(nextArmed, true);
      syncArmVisuals(nextArmed);
    },
    setOffline: (offBool) => {
      if (!slot.vm) return;
      slot.vm.setLinkOffline(Boolean(offBool));
      syncLinkVisuals(slot.vm.linkOffline);
    },
    configure: async (nextCfg) => {
      await mountTx16sPipOverlay(deps, {
        ...cfg,
        corner,
        initialState: mode,
        ...nextCfg,
      });
    },
  };
  window.__slaprfRadioOverlay = controller;
  return controller;
}

