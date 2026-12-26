import {
  FLAG_BLINK, FLAG_INVERS, FLAG_RIGHT, FLAG_ERASE, FLAG_MONO_BOLD, FLAG_COLOR_BOLD,
  FLAG_TINSIZE, FLAG_SMLSIZE, FLAG_MIDSIZE, FLAG_DBLSIZE, FLAG_XXLSIZE, FLAG_FONT_MASK,
  FLAG_CENTER, FLAG_CUSTOM_COLOR, PATTERN_SOLID, PATTERN_DOTTED, EDGETX_EVENTS,
  MONO_PALETTES, BAND_LETTERS, FONT_5X7, crc8DvbS2, decodeFlagsToRgbCss,
  deriveElrsUidHex, lintEdgeTXLua52Compatibility, playWebBeep,
} from "./constants";
import type { VMOptions } from "./types";

interface SharedDecodedBitmap {
  rawUri: string;
  dataUri: string;
  density: number;
  w: number;
  h: number;
  img: HTMLImageElement | null;
  ready: boolean;
}

const sharedDecodedImages = new Map<string, SharedDecodedBitmap>();

function parsePngLogicalDims(rawUri: string): { dataUri: string; density: number; w: number; h: number } {
  let density = 1;
  let dataUri = String(rawUri || "");
  const scaleMatch = dataUri.match(/^data:image\/png;scale=(\d+);base64,/);
  if (scaleMatch) {
    density = Math.max(1, Number(scaleMatch[1]) || 1);
    dataUri = "data:image/png;base64," + dataUri.slice(scaleMatch[0].length);
  }
  let w = 16;
  let h = 16;
  try {
    const b64 = dataUri.slice("data:image/png;base64,".length);
    const head = atob(b64.slice(0, 40));
    if (head.length >= 24 && head.charCodeAt(0) === 0x89 && head.charCodeAt(1) === 0x50) {
      const rawW = ((head.charCodeAt(16) << 24) | (head.charCodeAt(17) << 16) | (head.charCodeAt(18) << 8) | head.charCodeAt(19)) >>> 0;
      const rawH = ((head.charCodeAt(20) << 24) | (head.charCodeAt(21) << 16) | (head.charCodeAt(22) << 8) | head.charCodeAt(23)) >>> 0;
      w = Math.max(1, Math.round(rawW / density));
      h = Math.max(1, Math.round(rawH / density));
    }
  } catch (_) {}
  return { dataUri, density, w, h };
}

export async function preloadModuleBitmaps(modules: Record<string, string> | undefined): Promise<void> {
  if (!modules || typeof Image === "undefined") return;
  const tasks: Promise<void>[] = [];
  for (const [k, rawUri] of Object.entries(modules)) {
    if (typeof rawUri !== "string" || !rawUri.startsWith("data:image/png")) continue;
    const key = String(k || "").trim();
    const prev = sharedDecodedImages.get(key);
    if (prev && prev.rawUri === rawUri && prev.ready) continue;
    const { dataUri, density, w, h } = parsePngLogicalDims(rawUri);
    const img = new Image();
    const rec: SharedDecodedBitmap = { rawUri, dataUri, density, w, h, img, ready: false };
    sharedDecodedImages.set(key, rec);
    tasks.push(
      new Promise<void>((resolve) => {
        const done = () => {
          if (img.naturalWidth > 0) {
            rec.w = Math.max(1, Math.round(img.naturalWidth / density));
            rec.h = Math.max(1, Math.round(img.naturalHeight / density));
            rec.ready = true;
          }
          resolve();
        };
        img.onload = done;
        img.onerror = () => resolve();
        img.src = dataUri;
        if (typeof img.decode === "function") {
          img.decode().then(done).catch(() => {});
        } else if (img.complete && img.naturalWidth > 0) {
          done();
        }
      })
    );
  }
  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}

export class VirtualEdgeTXHandsetVM {
    [key: string]: any;
  constructor(opts: VMOptions) {
    this.slotId = opts.slotId || "A";
    this.uidHex = opts.uidHex;
    this.formFactor = opts.formFactor;
    this.monoBacklight = opts.monoBacklight || "white_oled";
    this.soundMuted = Boolean(opts.soundMuted);
    this.getTargetHeader = opts.getTargetHeader;
    this.getModules = opts.getModules || (() => ({}));
    this.onStatsChanged = opts.onStatsChanged;
    this.onHitboxesChanged = opts.onHitboxesChanged;
    this.onLinkStateChanged = opts.onLinkStateChanged;

    this.L = null;
    this.fg = window.fengari;
    this.stepFnKey = this.fg ? this.fg.to_luastring("__ETX_STEP") : null;
    this.canvas = null;
    this.ctx = null;
    this.monoFb = null;
    this.dpr = 1;
    this.minBackingScale = Number(opts.minBackingScale) || 0;
    this.fluidCssSize = Boolean(opts.fluidCssSize);
    this.ch5Armed = Boolean(opts.ch5Armed);
    this.freshBoot = Boolean(opts.freshBoot);
    this.screenUnlocked = Boolean(opts.screenUnlocked);
    this.switches = { sa: -1024, sb: -1024, sc: -1024, sd: -1024, se: -1024, sf: -1024, sg: -1024, sh: -1024 };
    for (let i = 1; i <= 16; i++) {
      this.switches[`ls${i}`] = -1024;
    }
    this.linkOffline = Boolean(opts.linkOffline);
    this.paused = Boolean(opts.paused);

    // Virtual SlapRF-Link 1.1 multi-Wi-Fi & 2.4 GHz scanner state
    this.bpWifiCatalog = [
      { ssid: "WhoopNight-2G", rssi: 46, secured: true },
      { ssid: "SlapRF-Field", rssi: 52, secured: true },
      { ssid: "ClubOpen-2.4G", rssi: 63, secured: false },
      { ssid: "HomeBench-WiFi", rssi: 74, secured: true },
    ];
    this.bpSavedNets = this.freshBoot
      ? []
      : [
          { ssid: "SlapRF-Field", pass: "slaprf123" },
          { ssid: "HomeBench-WiFi", pass: "ancientchair899" },
        ];
    this.bpActiveSsid = this.linkOffline || this.freshBoot ? "" : "SlapRF-Field";
    this.bpTargetSsid = "";
    this.bpStagedManualSsid = "";
    this.bpApActive = false;
    this.bpApSsid = "SlapRF Link " + String(this.uidHex || "B607").slice(-4).toUpperCase();
    this.onApModeChanged = opts.onApModeChanged || null;
    this.bpWifiState = this.linkOffline || this.freshBoot ? 0 : 1; // 0=idle/joining, 1=connected, 2=ap_active, 3=auth_failed
    this.bpElrsUidSynced = false;
    this.bpScanning = false;
    this.bpSavedView = false;
    this.bpConnecting = false;
    this.bpServerAuthRequired = Boolean(opts.authRequired);
    this.bpSimRequireAuth = Boolean(opts.authRequired);
    this.bpAuthB64 = "";
    this.bpManualHost = "";
    this.bpServerIp = [127, 0, 0, 1];
    this.bpServerPort = 8090;
    this.bpAckSeq = 0;
    this.bpScanTimer = null;
    this.bpJoinTimer = null;

    this.clockOffsetMs = 0;
    this.frozenNowMs = null;
    this.startPerfMs = this.nowMs();
    this.eventQueue = [];
    this.crsfRxQueue = [];
    this.requestedPageId = 0x11;
    this.requestedPageOffset = 0;
    this.cachedServerFrame = null;
    this.lastHttpOkMs = 0;
    this.httpInFlight = false;
    this.pendingActionPromise = Promise.resolve();
    this.lastSeenVtxSeq = -1;
    this.scriptLoaded = false;
    this.currentSource = "";
    this.lastHitboxSig = "";
    this.currentHitboxes = [];
    this.textLayer = [];
    this.textSeq = 0;

    this.rafPending = false;
    this.idleTimer = null;
    this.pollTimer = null;
    this.linkTimer = null;

    this.stats = {
      framesRx: 0,
      framesTx: 0,
      renders: 0,
      lvglCalls: 0,
      maxLvglCalls: 0,
      crsfDrops: 0,
      lastPageId: 0x11,
      lastByteLen: 0,
      lastVtxPush: "none",
      vtxPushes: [],
      tones: [],
      lastHapticAtMs: 0,
      lastToneHz: 0,
      crsfError: "",
      luaError: "",
    };
    this.frameLvglCalls = 0;
    this.bitmapByPath = new Map();
    this.bitmapById = [null];

    // EdgeTX OS Home -> SYS -> Tools launcher state
    this.bootScreen = opts.bootToHome ? "home" : "app";
    this.modelName = opts.modelName || "65MM WHOOP";
    this.availableScripts = Array.isArray(opts.availableScripts) ? opts.availableScripts : [];
    this.pendingScriptName = opts.initialScriptName || "";
    this.pendingScriptSource = "";
    this.onScriptSelected = opts.onScriptSelected || null;
    this.osButtons = [];
    this.toolsSelIdx = 0;
    this.prewarmBitmaps();
  }

  nowMs() {
    return this.frozenNowMs !== null ? this.frozenNowMs : performance.now() + this.clockOffsetMs;
  }

  setVirtualClock(enabled) {
    const on = Boolean(enabled);
    if (on && this.frozenNowMs === null) {
      this.frozenNowMs = performance.now() + this.clockOffsetMs;
    } else if (!on && this.frozenNowMs !== null) {
      this.clockOffsetMs = this.frozenNowMs - performance.now();
      this.frozenNowMs = null;
    }
  }

  advanceClockMs(deltaMs) {
    const d = Number(deltaMs) || 0;
    if (this.frozenNowMs !== null) {
      this.frozenNowMs += d;
    } else {
      this.clockOffsetMs += d;
    }
    this.stepFrame();
  }

  evictTextInRect(rx, ry, rw, rh) {
    if (!this.textLayer || this.textLayer.length === 0) return;
    if (rw <= 2 || rh <= 2) return;
    const rx1 = rx + rw;
    const ry1 = ry + rh;
    this.textLayer = this.textLayer.filter((e) => {
      const cx = e.x + e.w * 0.5;
      const cy = e.y + e.h * 0.5;
      if (cx >= rx && cx <= rx1 && cy >= ry && cy <= ry1) return false;
      const ix = Math.max(0, Math.min(e.x + e.w, rx1) - Math.max(e.x, rx));
      const iy = Math.max(0, Math.min(e.y + e.h, ry1) - Math.max(e.y, ry));
      if (ix * iy >= 0.55 * Math.max(1, e.w * e.h)) return false;
      return true;
    });
  }

  invertTextInRect(rx, ry, rw, rh) {
    if (!this.textLayer || this.textLayer.length === 0) return;
    if (rw <= 2 || rh <= 2) return;
    const rx1 = rx + rw;
    const ry1 = ry + rh;
    for (const e of this.textLayer) {
      const cx = e.x + e.w * 0.5;
      const cy = e.y + e.h * 0.5;
      if (cx >= rx && cx <= rx1 && cy >= ry && cy <= ry1) {
        e.inverted = !e.inverted;
      }
    }
  }

  recordTextEntry(bx, by, bw, bh, text, flags, inverted) {
    const str = String(text ?? "");
    const w = Math.max(1, Math.round(bw));
    const h = Math.max(1, Math.round(bh));
    const x = Math.round(bx);
    const y = Math.round(by);
    if (this.textLayer && this.textLayer.length > 0) {
      this.textLayer = this.textLayer.filter((e) => {
        if (Math.abs(e.x - x) <= 1 && Math.abs(e.y - y) <= 1 && Math.abs(e.w - w) <= 2) return false;
        const ix = Math.max(0, Math.min(e.x + e.w, x + w) - Math.max(e.x, x));
        const iy = Math.max(0, Math.min(e.y + e.h, y + h) - Math.max(e.y, y));
        if (ix * iy >= 0.75 * Math.max(1, Math.min(e.w * e.h, w * h))) return false;
        return true;
      });
    }
    if (!str.trim()) return;
    this.textLayer.push({
      x,
      y,
      w,
      h,
      text: str,
      flags: Number(flags) || 0,
      inverted: Boolean(inverted),
      seq: ++this.textSeq,
    });
  }

  getScreenTextSnapshot() {
    const raw = Array.isArray(this.textLayer) ? this.textLayer.slice() : [];
    raw.sort((a, b) => (Math.abs(a.y - b.y) <= 3 ? a.x - b.x : a.y - b.y));

    const merged = [];
    for (const item of raw) {
      const prev = merged.length > 0 ? merged[merged.length - 1] : null;
      if (
        prev &&
        Math.abs(prev.y - item.y) <= 3 &&
        prev.inverted === item.inverted &&
        (prev.flags & FLAG_FONT_MASK) === (item.flags & FLAG_FONT_MASK) &&
        prev._singleCharRun &&
        item.text.length === 1 &&
        item.x - (prev.x + prev.w) >= -2 &&
        item.x - (prev.x + prev.w) <= 10
      ) {
        const right = Math.max(prev.x + prev.w, item.x + item.w);
        prev.text += item.text;
        prev.w = right - prev.x;
        prev.h = Math.max(prev.h, item.h);
      } else {
        merged.push({
          x: item.x,
          y: item.y,
          w: item.w,
          h: item.h,
          text: item.text,
          flags: item.flags,
          inverted: item.inverted,
          _singleCharRun: item.text.length === 1,
        });
      }
    }

    const entries = merged.map(({ _singleCharRun, ...rest }) => rest);
    const rowTolerance = this.getDimensions().isColor ? 6 : 3;
    const rows = [];
    for (const e of entries) {
      let row = null;
      for (const r of rows) {
        if (Math.abs(r.y - e.y) <= rowTolerance) {
          row = r;
          break;
        }
      }
      if (!row) {
        row = { y: e.y, items: [e] };
        rows.push(row);
      } else {
        row.items.push(e);
      }
    }
    rows.sort((a, b) => a.y - b.y);
    const lines = rows.map((r) => {
      r.items.sort((a, b) => a.x - b.x);
      return r.items.map((it) => it.text).join(" ");
    });
    const invertedRows = [];
    for (const e of entries) {
      if (!e.inverted) continue;
      let row = null;
      for (const r of invertedRows) {
        if (Math.abs(r.y - e.y) <= rowTolerance) {
          row = r;
          break;
        }
      }
      if (!row) {
        row = { y: e.y, items: [e] };
        invertedRows.push(row);
      } else {
        row.items.push(e);
      }
    }
    invertedRows.sort((a, b) => a.y - b.y);
    const invertedTexts = invertedRows.map((r) => {
      r.items.sort((a, b) => a.x - b.x);
      return r.items.map((it) => it.text).join(" ");
    });
    return { entries, lines, invertedTexts };
  }

  prewarmBitmaps() {
    const mods = (this.getModules ? this.getModules() : {}) || {};
    for (const [k, v] of Object.entries(mods)) {
      if (typeof v === "string" && v.startsWith("data:image/png")) {
        this.ensureBitmapEntry(k, v);
      }
    }
  }

  ensureBitmapEntry(path, rawUri) {
    const key = String(path || "").trim();
    const existing = this.bitmapByPath.get(key);
    if (existing) return existing;
    const shared = sharedDecodedImages.get(key);
    if (shared && shared.rawUri === rawUri && shared.img && shared.ready) {
      const id = this.bitmapById.length;
      const entry = {
        id,
        path: key,
        w: shared.w,
        h: shared.h,
        density: shared.density,
        img: shared.img,
        ready: true,
      };
      this.bitmapByPath.set(key, entry);
      this.bitmapById.push(entry);
      return entry;
    }
    const { dataUri, density, w, h } = parsePngLogicalDims(String(rawUri || ""));
    const id = this.bitmapById.length;
    const img = typeof Image !== "undefined" ? new Image() : null;
    const entry = { id, path: key, w, h, density, img, ready: false };
    if (img) {
      img.onload = () => {
        entry.ready = true;
        if (img.naturalWidth > 0) entry.w = Math.max(1, Math.round(img.naturalWidth / density));
        if (img.naturalHeight > 0) entry.h = Math.max(1, Math.round(img.naturalHeight / density));
        sharedDecodedImages.set(key, {
          rawUri: String(rawUri || ""),
          dataUri,
          density,
          w: entry.w,
          h: entry.h,
          img,
          ready: true,
        });
        this.scheduleImmediateStep();
      };
      img.src = dataUri;
      if (img.complete && img.naturalWidth > 0) {
        entry.ready = true;
      }
    }
    this.bitmapByPath.set(key, entry);
    this.bitmapById.push(entry);
    return entry;
  }

  getDimensions() {
    // Proportional physical display sizing:
    // TX16S 4.3" Color IPS = 480x272 CSS px
    // RadioMaster Boxer ~2.1" 128x64 Monochrome LCD = 256x128 CSS px (2x integer pixel scale, razor-sharp 1-bit).
    // Smaller-screen radios (e.g. RadioMaster Pocket) are NOT a SlapRF target and are not simulated.
    // Taranis X9D Wide Monochrome LCD = 424x128 CSS px (2x integer pixel scale)
    if (this.formFactor === "boxer_mono") return { width: 128, height: 64, isColor: false, scale: 2 };
    if (this.formFactor === "x9d_mono") return { width: 212, height: 64, isColor: false, scale: 2 };
    return { width: 480, height: 272, isColor: true, scale: 1 };
  }

  setPaused(p) {
    this.paused = Boolean(p);
    if (!this.paused && !document.hidden && this.scriptLoaded) {
      void this.pollBackendFrame();
      this.scheduleImmediateStep();
    }
  }

  setSoundMuted(m) { this.soundMuted = Boolean(m); }

  setLinkOffline(off) {
    this.linkOffline = Boolean(off);
    if (this.linkOffline) {
      this.cachedServerFrame = null;
      this.lastHttpOkMs = 0;
      this.bpActiveSsid = "";
      this.bpConnecting = false;
      if (!this.bpApActive) this.bpWifiState = 0;
      this.enqueueLocalLinkPacket();
    } else {
      if (!this.bpActiveSsid) this.bpActiveSsid = this.bpSavedNets[0]?.ssid || "SlapRF-Field";
      this.bpConnecting = false;
      if (!this.bpApActive) {
        this.bpWifiState = 1;
        if (!this.paused && this.scriptLoaded) {
          void this.pollBackendFrame();
        }
      }
    }
    this.scheduleImmediateStep();
  }

  setBackpackApMode(on) {
    this.bpApActive = Boolean(on);
    this.bpApSsid = "SlapRF Link " + String(this.uidHex || "B607").slice(-4).toUpperCase();
    if (this.bpApActive) {
      this.bpConnecting = false;
      this.bpWifiState = 2;
    } else {
      this.bpWifiState = this.linkOffline ? 0 : 1;
      if (!this.linkOffline && !this.bpActiveSsid) {
        this.bpActiveSsid = this.bpSavedNets[0]?.ssid || "SlapRF-Field";
      }
    }
    if (typeof fetch === "function") {
      void fetch("/backpack/sim/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apActive: this.bpApActive, apSsid: this.bpApSsid, uidHex: this.uidHex }),
      }).catch(() => {});
    }
    if (this.onApModeChanged) this.onApModeChanged(this.bpApActive);
    this.enqueueLocalLinkPacket();
    if (!this.bpApActive && !this.linkOffline && !this.paused && this.scriptLoaded) {
      void this.pollBackendFrame();
    }
    this.scheduleImmediateStep();
  }

  setMonoBacklight(bl) {
    this.monoBacklight = bl;
    this.scheduleImmediateStep();
  }

  setUidHex(uid) {
    if (this.uidHex === uid) return;
    this.uidHex = uid;
    this.cachedServerFrame = null;
    this.lastSeenVtxSeq = -1;
    void this.pollBackendFrame();
  }

  attachCanvas(canvas) {
    this.canvas = canvas;
    this.configureCanvasResolution();
  }

  configureCanvasResolution() {
    if (!this.canvas) return;
    const { width, height, isColor, scale } = this.getDimensions();
    const rawDpr = Math.max(1, Math.min(3, Math.round(window.devicePixelRatio || 1)));
    const dpr = Math.max(rawDpr, Math.min(3, Math.round(this.minBackingScale || 0)));
    this.dpr = dpr;
    const cssW = width * scale;
    const cssH = height * scale;
    this.canvas.width = cssW * dpr;
    this.canvas.height = cssH * dpr;
    if (this.fluidCssSize) {
      this.canvas.style.width = "100%";
      this.canvas.style.height = "100%";
    } else {
      this.canvas.style.width = `${cssW}px`;
      this.canvas.style.height = `${cssH}px`;
    }
    const ctx = this.canvas.getContext("2d", { alpha: false });
    if (ctx) {
      if (isColor) {
        ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        this.monoFb = null;
      } else {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        this.monoFb = new Uint8Array(width * height);
      }
      this.ctx = ctx;
    }
  }

  // ---------------- 1-Bit Monochrome Framebuffer Primitives ----------------

  monoSetPixel(x, y, mode) {
    if (!this.monoFb) return;
    const { width, height } = this.getDimensions();
    const xi = x | 0;
    const yi = y | 0;
    if (xi < 0 || xi >= width || yi < 0 || yi >= height) return;
    const idx = yi * width + xi;
    if (mode === 0) this.monoFb[idx] = 0;       // ERASE -> bg
    else if (mode === 2) this.monoFb[idx] ^= 1; // INVERS -> XOR
    else this.monoFb[idx] = 1;                  // SOLID -> fg
  }

  monoModeFromFlags(flags) {
    const fl = Number(flags) || 0;
    if ((fl & FLAG_ERASE) !== 0) return 0;
    if ((fl & FLAG_INVERS) !== 0) return 2;
    return 1;
  }

  monoFillRect(x, y, w, h, flags, skipTextTrack = false) {
    if (!this.monoFb) return;
    const mode = this.monoModeFromFlags(flags);
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const rw = Math.round(w);
    const rh = Math.round(h);
    const x1 = x0 + rw;
    const y1 = y0 + rh;
    if (!skipTextTrack) {
      if (mode === 2) {
        this.invertTextInRect(x0, y0, rw, rh);
      } else {
        this.evictTextInRect(x0, y0, rw, rh);
      }
    }
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        this.monoSetPixel(px, py, mode);
      }
    }
  }

  monoDrawRect(x, y, w, h, flags, thickness) {
    const rw = Math.round(w);
    const rh = Math.round(h);
    if (rw <= 0 || rh <= 0) return;
    const t = Math.max(1, Math.round(thickness || 1));
    for (let k = 0; k < t; k++) {
      const x0 = Math.round(x) + k;
      const y0 = Math.round(y) + k;
      const cw = rw - k * 2;
      const ch = rh - k * 2;
      if (cw <= 0 || ch <= 0) break;
      this.monoFillRect(x0, y0, cw, 1, flags);
      if (ch > 1) this.monoFillRect(x0, y0 + ch - 1, cw, 1, flags);
      if (ch > 2) {
        this.monoFillRect(x0, y0 + 1, 1, ch - 2, flags);
        if (cw > 1) this.monoFillRect(x0 + cw - 1, y0 + 1, 1, ch - 2, flags);
      }
    }
  }

  monoDrawLine(x1, y1, x2, y2, pattern, flags) {
    const mode = this.monoModeFromFlags(flags);
    const isDotted = Number(pattern) === PATTERN_DOTTED;
    let x0 = Math.round(x1);
    let y0 = Math.round(y1);
    const xe = Math.round(x2);
    const ye = Math.round(y2);
    const dx = Math.abs(xe - x0);
    const sx = x0 < xe ? 1 : -1;
    const dy = -Math.abs(ye - y0);
    const sy = y0 < ye ? 1 : -1;
    let err = dx + dy;
    let step = 0;
    while (true) {
      if (!isDotted || (step & 1) === 0) {
        this.monoSetPixel(x0, y0, mode);
      }
      if (x0 === xe && y0 === ye) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
      step++;
    }
  }

  monoDrawText(x, y, text, flags) {
    if (!this.monoFb) return;
    const fl = Number(flags) || 0;
    const str = String(text ?? "");
    if (!str) return;
    const sz = fl & FLAG_FONT_MASK;
    const mul = sz === FLAG_DBLSIZE ? 2 : 1;
    const glyphW = 5 * mul;
    const glyphH = 7 * mul;
    const gap = 1 * mul;
    const adv = glyphW + gap;
    const totalW = str.length * adv - gap;

    let bx = Math.round(x);
    if ((fl & FLAG_CENTER) !== 0) bx -= Math.floor(totalW / 2);
    else if ((fl & FLAG_RIGHT) !== 0) bx -= totalW;
    const by = Math.round(y);

    const isInvers = (fl & FLAG_INVERS) !== 0;
    let pixelMode = 1;
    if (isInvers) {
      // Check if text is already sitting inside a SOLID filled bar (majority of sample pixels under box are 1)
      const { width, height } = this.getDimensions();
      let litUnder = 0;
      let checked = 0;
      for (let py = by; py < by + glyphH; py += 2) {
        if (py < 0 || py >= height) continue;
        for (let px = bx; px < bx + totalW; px += 2) {
          if (px < 0 || px >= width) continue;
          checked++;
          if (this.monoFb[py * width + px] === 1) litUnder++;
        }
      }
      if (checked > 0 && litUnder * 2 >= checked) {
        // Drawn over an existing SOLID header/selection bar -> punch out 0 (background) pixels!
        pixelMode = 0;
      } else {
        // Standalone INVERS badge -> fill tight 1px padded backing box with 1, then punch out 0!
        this.monoFillRect(bx - 1, by - 1, totalW + 2, glyphH + 2, 0, true);
        for (let py = by - 1; py < by + glyphH + 1; py++) {
          for (let px = bx - 1; px < bx + totalW + 1; px++) {
            this.monoSetPixel(px, py, 1);
          }
        }
        pixelMode = 0;
      }
    } else if ((fl & FLAG_ERASE) !== 0) {
      pixelMode = 0;
    }

    this.recordTextEntry(bx, by, Math.max(1, totalW), glyphH, str, fl, isInvers);

    for (let i = 0; i < str.length; i++) {
      let code = str.charCodeAt(i);
      if (code < 32 || code > 126) code = 63; // '?'
      const base = (code - 32) * 5;
      const gx = bx + i * adv;
      for (let col = 0; col < 5; col++) {
        const bits = FONT_5X7[base + col];
        if (bits === 0) continue;
        for (let row = 0; row < 7; row++) {
          if ((bits & (1 << row)) !== 0) {
            if (mul === 1) {
              this.monoSetPixel(gx + col, by + row, pixelMode);
            } else {
              for (let dy = 0; dy < mul; dy++) {
                for (let dx = 0; dx < mul; dx++) {
                  this.monoSetPixel(gx + col * mul + dx, by + row * mul + dy, pixelMode);
                }
              }
            }
          }
        }
      }
    }
  }

  flushMonoFramebuffer() {
    if (!this.ctx || !this.monoFb) return;
    const { width, height, scale } = this.getDimensions();
    const pal = MONO_PALETTES[this.monoBacklight] || MONO_PALETTES.white_oled;
    const cell = scale * this.dpr; // e.g. 2 * 2 = 4 physical Retina pixels per LCD dot
    const dot = cell >= 4 ? cell - 0.45 : cell; // Crisp sub-pixel matrix pitch on HiDPI without losing brightness
    const fullW = width * cell;
    const fullH = height * cell;

    this.ctx.fillStyle = pal.bg;
    this.ctx.fillRect(0, 0, fullW, fullH);

    // Faint unlit LCD dot matrix on reflective STN LCD / OLED
    if (cell >= 3 && pal.pixelOff) {
      this.ctx.fillStyle = pal.pixelOff;
      for (let py = 0; py < height; py++) {
        const yPx = py * cell;
        for (let px = 0; px < width; px++) {
          if (this.monoFb[py * width + px] === 0) {
            this.ctx.fillRect(px * cell, yPx, dot, dot);
          }
        }
      }
    }

    this.ctx.fillStyle = pal.fg;
    for (let py = 0; py < height; py++) {
      const yPx = py * cell;
      const rowOff = py * width;
      for (let px = 0; px < width; px++) {
        if (this.monoFb[rowOff + px] === 1) {
          this.ctx.fillRect(px * cell, yPx, dot, dot);
        }
      }
    }
  }

  // ---------------- Lifecycle & Execution ----------------

  getToolsCatalog() {
    const items = [
      { name: "ExpressLRS.lua", title: "ExpressLRS", source: "" },
    ];
    for (const s of this.availableScripts) {
      items.push({ name: s.name, title: s.title || s.name, source: s.source || "" });
    }
    return items;
  }

  pressSysKey() {
    if (this.bootScreen === "home") {
      playWebBeep(1240, 34, this.soundMuted);
      this.bootScreen = "tools";
      const items = this.getToolsCatalog();
      const matchIdx = items.findIndex((it) => it.name === this.pendingScriptName);
      this.toolsSelIdx = matchIdx >= 0 ? matchIdx : 0;
      this.renderOsScreen();
      return;
    }
    if (this.bootScreen === "tools") {
      playWebBeep(1120, 28, this.soundMuted);
      this.renderOsScreen();
      return;
    }
    this.pushEvent(EDGETX_EVENTS.VIRTUAL_PREV_PAGE);
  }

  launchToolFromMenu(item) {
    if (!item || !item.source) {
      playWebBeep(480, 70, this.soundMuted);
      return;
    }
    playWebBeep(1380, 42, this.soundMuted);
    this.bootScreen = "app";
    this.pendingScriptName = item.name;
    this.startPerfMs = this.nowMs();
    if (this.onScriptSelected) this.onScriptSelected(item);
    this.loadScript(item.source);
  }

  drawRoundedOsBox(ctx, x, y, w, h, r, fill, stroke) {
    ctx.beginPath();
    if (ctx.roundRect) {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  renderOsScreen() {
    if (!this.ctx || !this.canvas) return;
    const { isColor } = this.getDimensions();
    if (!isColor) {
      // Monochrome fallback: boot straight into app if mono
      if (this.pendingScriptSource) {
        this.bootScreen = "app";
        this.startPerfMs = this.nowMs();
        this.loadScript(this.pendingScriptSource);
      }
      return;
    }
    const ctx = this.ctx;
    const hbs = [];
    ctx.save();
    ctx.fillStyle = "#0e1116";
    ctx.fillRect(0, 0, 480, 272);

    if (this.bootScreen === "home") {
      // EdgeTX 2.11 Top Status Bar
      ctx.fillStyle = "#171b22";
      ctx.fillRect(0, 0, 480, 34);
      ctx.fillStyle = "#262c37";
      ctx.fillRect(0, 33, 480, 1);

      // EdgeTX Menu / SYS badge
      this.drawRoundedOsBox(ctx, 8, 5, 68, 24, 5, "#212733", "#384152");
      ctx.fillStyle = "#d4ff3a";
      ctx.font = "700 12px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("EdgeTX", 42, 17);
      hbs.push({ index: 1, x: 8, y: 5, w: 68, h: 24, label: "SYS", target: "ETX_OPEN_TOOLS" });

      // TX Battery + Voltage
      this.drawRoundedOsBox(ctx, 88, 7, 86, 20, 4, "#13171d", "#2a313e");
      this.drawRoundedOsBox(ctx, 93, 11, 24, 12, 2, "#0f241c", "#34d399");
      ctx.fillStyle = "#34d399";
      ctx.fillRect(95, 13, 18, 8);
      ctx.fillRect(117, 14, 2, 6);
      ctx.fillStyle = "#e5e7eb";
      ctx.font = "600 11px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("8.1V", 125, 17);

      // Internal ELRS RF Pill
      this.drawRoundedOsBox(ctx, 184, 7, 102, 20, 4, "#13221c", "#265c47");
      ctx.fillStyle = "#34d399";
      ctx.font = "700 11px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("ELRS 250Hz", 235, 17);

      // Signal bars + Clock
      for (let b = 0; b < 4; b++) {
        const bh = 5 + b * 3;
        ctx.fillStyle = b < 3 ? "#34d399" : "#3b4352";
        ctx.fillRect(392 + b * 5, 23 - bh, 3, bh);
      }
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "600 12px ui-monospace, SFMono-Regular, monospace";
      ctx.textAlign = "right";
      ctx.fillText("19:15", 470, 17);

      // Left Model Hero Card
      this.drawRoundedOsBox(ctx, 14, 46, 258, 174, 8, "#151920", "#262c38");
      ctx.fillStyle = "#d4ff3a";
      ctx.fillRect(22, 56, 3, 28);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 10px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("ACTIVE MODEL", 32, 62);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 20px Inter, system-ui, sans-serif";
      ctx.fillText(this.modelName, 32, 80);

      // Minimalist FPV Quad Silhouette Icon
      const qx = 216, qy = 84;
      ctx.strokeStyle = "#384252";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(qx - 18, qy - 16); ctx.lineTo(qx + 18, qy + 16);
      ctx.moveTo(qx + 18, qy - 16); ctx.lineTo(qx - 18, qy + 16);
      ctx.stroke();
      for (const [dx, dy] of [[-18, -16], [18, -16], [-18, 16], [18, 16]]) {
        ctx.beginPath();
        ctx.arc(qx + dx, qy + dy, 9, 0, Math.PI * 2);
        ctx.strokeStyle = "#4b5568";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      this.drawRoundedOsBox(ctx, qx - 6, qy - 9, 12, 18, 3, "#262e3b", "#64748b");

      // Flight Mode & Switch States
      this.drawRoundedOsBox(ctx, 26, 108, 126, 24, 5, "#1b212b", "#323b4b");
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 11px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("ACRO  |  AIRMODE", 89, 120);

      const swList = [
        { k: "SA", v: "UP", ok: true },
        { k: "SB", v: "MID", ok: false },
        { k: "SC", v: "DN", ok: false },
        { k: "SF", v: this.ch5Armed ? "ARM" : "SAFE", ok: !this.ch5Armed },
      ];
      swList.forEach((sw, i) => {
        const sx = 26 + i * 59;
        this.drawRoundedOsBox(ctx, sx, 146, 53, 36, 5, "#12151b", "#262c37");
        ctx.fillStyle = "#64748b";
        ctx.font = "700 10px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(sw.k, sx + 26, 157);
        ctx.fillStyle = sw.k === "SF" && this.ch5Armed ? "#fbbf24" : (sw.ok ? "#34d399" : "#cbd5e1");
        ctx.font = "700 11px Inter, system-ui, sans-serif";
        ctx.fillText(sw.v, sx + 26, 173);
      });

      ctx.fillStyle = "#64748b";
      ctx.font = "500 11px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("Press SYS button to open EdgeTX Tools", 26, 204);

      // Right Timers Card
      this.drawRoundedOsBox(ctx, 282, 46, 184, 174, 8, "#151920", "#262c38");
      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 10px Inter, system-ui, sans-serif";
      ctx.fillText("FLIGHT TIMER 1", 296, 64);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 34px ui-monospace, SFMono-Regular, monospace";
      ctx.fillText("00:00", 296, 95);

      ctx.fillStyle = "#242a35";
      ctx.fillRect(296, 122, 156, 1);

      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 10px Inter, system-ui, sans-serif";
      ctx.fillText("SESSION TIMER 2", 296, 140);
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "700 22px ui-monospace, SFMono-Regular, monospace";
      ctx.fillText("00:00", 296, 165);

      this.drawRoundedOsBox(ctx, 296, 186, 156, 22, 5, "#11181f", "#273242");
      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 10px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(this.linkOffline ? "BP WI-FI: STANDBY" : "BP WI-FI: LINKED", 374, 197);

      // Bottom Gimbal Trim Bars
      const trims = ["RUD", "ELE", "THR", "AIL"];
      trims.forEach((tr, i) => {
        const tx = 14 + i * 116;
        this.drawRoundedOsBox(ctx, tx, 232, 106, 26, 5, "#14181f", "#232934");
        ctx.fillStyle = "#64748b";
        ctx.font = "700 9px Inter, system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText(tr, tx + 8, 245);
        ctx.fillStyle = "#262d3a";
        ctx.fillRect(tx + 34, 244, 62, 3);
        ctx.fillStyle = "#d4ff3a";
        ctx.fillRect(tx + 63, 240, 4, 11);
      });
    } else if (this.bootScreen === "tools") {
      // EdgeTX 2.11 SYS -> TOOLS Menu
      ctx.fillStyle = "#171b22";
      ctx.fillRect(0, 0, 480, 36);
      ctx.fillStyle = "#262c37";
      ctx.fillRect(0, 35, 480, 1);

      this.drawRoundedOsBox(ctx, 10, 6, 32, 24, 5, "#242b38", "#4b5568");
      ctx.fillStyle = "#d4ff3a";
      ctx.font = "700 12px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("SYS", 26, 18);

      ctx.fillStyle = "#f8fafc";
      ctx.font = "700 16px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("TOOLS", 52, 19);

      this.drawRoundedOsBox(ctx, 412, 7, 56, 22, 5, "#1e2430", "#333c4d");
      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 11px ui-monospace, SFMono-Regular, monospace";
      ctx.textAlign = "center";
      ctx.fillText("1 / 7", 440, 18);

      const items = this.getToolsCatalog();
      if (this.toolsSelIdx >= items.length) this.toolsSelIdx = 0;
      items.slice(0, 5).forEach((item, idx) => {
        const ry = 44 + idx * 41;
        const sel = idx === this.toolsSelIdx;
        const isSlap = item.name.startsWith("SlapRF_");
        this.drawRoundedOsBox(
          ctx,
          12,
          ry,
          456,
          36,
          6,
          sel ? "#202733" : "#151920",
          sel ? "#d4ff3a" : "#262c38"
        );
        if (sel) {
          ctx.fillStyle = "#d4ff3a";
          ctx.fillRect(18, ry + 7, 3, 22);
        }
        // Lua script badge
        this.drawRoundedOsBox(
          ctx,
          28,
          ry + 8,
          38,
          20,
          4,
          isSlap ? "#182112" : "#1c222d",
          isSlap ? "#6e8529" : "#323b4b"
        );
        ctx.fillStyle = isSlap ? "#d4ff3a" : "#94a3b8";
        ctx.font = "700 10px ui-monospace, SFMono-Regular, monospace";
        ctx.textAlign = "center";
        ctx.fillText("LUA", 47, ry + 18);

        ctx.fillStyle = sel ? "#ffffff" : "#e2e8f0";
        ctx.font = `${sel ? "700" : "600"} 14px Inter, system-ui, sans-serif`;
        ctx.textAlign = "left";
        ctx.fillText(item.title, 78, ry + 18);

        hbs.push({
          index: idx + 1,
          x: 12,
          y: ry,
          w: 456,
          h: 36,
          label: item.title,
          target: `TOOL_${item.name}`,
          item,
        });
      });

      ctx.fillStyle = "#161a21";
      ctx.fillRect(0, 250, 480, 22);
      ctx.fillStyle = "#252b36";
      ctx.fillRect(0, 250, 480, 1);
      ctx.fillStyle = "#7c8698";
      ctx.font = "500 11px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("Select a radio tool to launch  |  RTN returns to Model screen", 12, 261);
    }

    ctx.restore();
    this.osButtons = hbs;
    this.currentHitboxes = hbs;
    const sig = hbs.map((b) => `${b.target}:${b.x},${b.y}`).join("|") + `@${this.bootScreen}:${this.toolsSelIdx}`;
    if (sig !== this.lastHitboxSig) {
      this.lastHitboxSig = sig;
      if (this.onHitboxesChanged) this.onHitboxesChanged(hbs);
    }
  }

  pushEvent(event, touch) {
    if (this.bootScreen !== "app") {
      if (event === EDGETX_EVENTS.TOUCH_TAP && touch && typeof touch.x === "number") {
        for (let i = 0; i < this.osButtons.length; i++) {
          const b = this.osButtons[i];
          if (touch.x >= b.x && touch.x <= b.x + b.w && touch.y >= b.y && touch.y <= b.y + b.h) {
            if (b.target === "ETX_OPEN_TOOLS") {
              this.pressSysKey();
            } else if (b.item) {
              this.toolsSelIdx = i;
              this.renderOsScreen();
              this.launchToolFromMenu(b.item);
            }
            return;
          }
        }
      } else if (this.bootScreen === "tools") {
        const items = this.getToolsCatalog();
        if (event === EDGETX_EVENTS.VIRTUAL_NEXT && items.length > 0) {
          this.toolsSelIdx = (this.toolsSelIdx + 1) % Math.min(5, items.length);
          playWebBeep(1100, 18, this.soundMuted);
          this.renderOsScreen();
        } else if (event === EDGETX_EVENTS.VIRTUAL_PREV && items.length > 0) {
          const n = Math.min(5, items.length);
          this.toolsSelIdx = (this.toolsSelIdx - 1 + n) % n;
          playWebBeep(1100, 18, this.soundMuted);
          this.renderOsScreen();
        } else if (event === EDGETX_EVENTS.VIRTUAL_ENTER) {
          this.launchToolFromMenu(items[this.toolsSelIdx]);
        } else if (event === EDGETX_EVENTS.VIRTUAL_EXIT) {
          playWebBeep(960, 28, this.soundMuted);
          this.bootScreen = "home";
          this.renderOsScreen();
        }
      } else if (this.bootScreen === "home" && event === EDGETX_EVENTS.VIRTUAL_ENTER) {
        this.pressSysKey();
      }
      return;
    }
    if (this.eventQueue.length < 16) {
      this.eventQueue.push({ event, touch });
    }
    this.scheduleImmediateStep();
  }

  scheduleImmediateStep() {
    if (this.bootScreen !== "app") {
      this.renderOsScreen();
      return;
    }
    if (this.rafPending || !this.scriptLoaded || this.paused || document.hidden) return;
    this.rafPending = true;
    window.requestAnimationFrame(() => {
      this.rafPending = false;
      this.stepFrame();
    });
  }

  loadScript(luaSource) {
    if (this.bootScreen !== "app") {
      this.pendingScriptSource = luaSource;
      this.stopTimers();
      this.scriptLoaded = false;
      this.lastHitboxSig = "";
      this.prewarmBitmaps();
      this.renderOsScreen();
      return;
    }
    this.currentSource = luaSource;
    this.bitmapByPath = new Map();
    this.bitmapById = [null];
    this.prewarmBitmaps();
    this.scriptLoaded = false;
    this.stats.luaError = "";
    this.stats.crsfError = "";
    this.stats.maxLvglCalls = 0;
    this.stats.crsfDrops = 0;
    this.stats.vtxPushes = [];
    this.stats.tones = [];
    this.eventQueue.length = 0;
    this.crsfRxQueue.length = 0;
    this.lastHitboxSig = "";
    this.currentHitboxes = [];
    this.textLayer = [];
    this.textSeq = 0;
    if (this.onHitboxesChanged) this.onHitboxesChanged([]);

    const lintErr = lintEdgeTXLua52Compatibility(luaSource);
    if (lintErr) {
      this.stats.luaError = lintErr;
      this.drawFatalErrorOverlay(lintErr);
      if (this.onStatsChanged) this.onStatsChanged(this.stats);
      return;
    }

    if (!this.fg) {
      this.stats.luaError = "fengari-web.js not loaded";
      this.drawFatalErrorOverlay(this.stats.luaError);
      return;
    }

    const { lua, lauxlib, lualib, interop, to_luastring, to_jsstring } = this.fg;
    if (this.L) {
      try { lua.lua_close(this.L); } catch (_) {}
      this.L = null;
    }

    const L = lauxlib.luaL_newstate();
    this.L = L;
    lualib.luaL_openlibs(L);
    lauxlib.luaL_requiref(L, to_luastring("js"), interop.luaopen_js, 1);
    lua.lua_pop(L, 1);

    const { width, height, isColor } = this.getDimensions();
    interop.push(L, this.createHostBridge());
    lua.lua_setglobal(L, to_luastring("__ETX_HOST"));

    const prelude = this.buildPrelude(width, height, isColor);
    if (lauxlib.luaL_dostring(L, to_luastring(prelude)) !== 0) {
      const errStr = to_jsstring(lua.lua_tostring(L, -1));
      this.stats.luaError = `Prelude error: ${errStr}`;
      this.drawFatalErrorOverlay(this.stats.luaError);
      if (this.onStatsChanged) this.onStatsChanged(this.stats);
      return;
    }

    if (lauxlib.luaL_loadbuffer(L, to_luastring(luaSource), luaSource.length, to_luastring("=SlapRF_Tool.lua")) !== 0) {
      const errStr = to_jsstring(lua.lua_tostring(L, -1));
      this.stats.luaError = errStr;
      this.drawFatalErrorOverlay(errStr);
      if (this.onStatsChanged) this.onStatsChanged(this.stats);
      return;
    }

    if (lua.lua_pcall(L, 0, 1, 0) !== 0) {
      const errStr = to_jsstring(lua.lua_tostring(L, -1));
      this.stats.luaError = errStr;
      this.drawFatalErrorOverlay(errStr);
      if (this.onStatsChanged) this.onStatsChanged(this.stats);
      return;
    }
    lua.lua_setglobal(L, to_luastring("__ETX_TOOL"));

    const initCode = `if type(__ETX_TOOL) == "table" and type(__ETX_TOOL.init) == "function" then __ETX_TOOL.init() end`;
    if (lauxlib.luaL_dostring(L, to_luastring(initCode)) !== 0) {
      const errStr = to_jsstring(lua.lua_tostring(L, -1));
      this.stats.luaError = `init() failed: ${errStr}`;
      this.drawFatalErrorOverlay(this.stats.luaError);
      if (this.onStatsChanged) this.onStatsChanged(this.stats);
      return;
    }

    this.scriptLoaded = true;
    this.enqueueLocalLinkPacket();
    this.startTimers();
    void this.pollBackendFrame();
    this.stepFrame();
    if (this.onStatsChanged) this.onStatsChanged(this.stats);
  }

  startTimers() {
    this.stopTimers();
    this.idleTimer = window.setInterval(() => {
      if (!this.paused && !document.hidden) this.stepFrame();
    }, 33);
    this.pollTimer = window.setInterval(() => {
      if (!this.paused && !document.hidden) void this.pollBackendFrame();
    }, 450);
    this.linkTimer = window.setInterval(() => {
      if (!this.paused && !document.hidden) this.enqueueLocalLinkPacket();
    }, 2000);
  }

  stopTimers() {
    if (this.idleTimer !== null) { window.clearInterval(this.idleTimer); this.idleTimer = null; }
    if (this.pollTimer !== null) { window.clearInterval(this.pollTimer); this.pollTimer = null; }
    if (this.linkTimer !== null) { window.clearInterval(this.linkTimer); this.linkTimer = null; }
    if (this.bpScanTimer !== null) { clearTimeout(this.bpScanTimer); this.bpScanTimer = null; }
    if (this.bpJoinTimer !== null) { clearTimeout(this.bpJoinTimer); this.bpJoinTimer = null; }
  }

  dispose() {
    this.stopTimers();
    if (this.L && this.fg) {
      try { this.fg.lua.lua_close(this.L); } catch (_) {}
    }
    this.L = null;
  }

  stepFrame() {
    if (!this.scriptLoaded || !this.L || !this.fg || this.paused) return;
    const { lua, to_jsstring } = this.fg;
    const { isColor } = this.getDimensions();

    do {
      const nextEv = this.eventQueue.shift() || { event: 0 };
      const tx = nextEv.touch ? Math.round(nextEv.touch.x) : -1;
      const ty = nextEv.touch ? Math.round(nextEv.touch.y) : -1;
      let swMask = 0;
      if (nextEv.touch) {
        if (nextEv.touch.swipeLeft) swMask |= 1;
        if (nextEv.touch.swipeRight) swMask |= 2;
        if (nextEv.touch.swipeUp) swMask |= 4;
        if (nextEv.touch.swipeDown) swMask |= 8;
      }

      lua.lua_getglobal(this.L, this.stepFnKey);
      lua.lua_pushinteger(this.L, nextEv.event);
      lua.lua_pushinteger(this.L, tx);
      lua.lua_pushinteger(this.L, ty);
      lua.lua_pushinteger(this.L, swMask);

      this.frameLvglCalls = 0;
      const status = lua.lua_pcall(this.L, 4, 1, 0);
      this.stats.lvglCalls = this.frameLvglCalls;
      if (this.frameLvglCalls > (this.stats.maxLvglCalls || 0)) {
        this.stats.maxLvglCalls = this.frameLvglCalls;
      }
      if (isColor && this.frameLvglCalls > 135) {
        const wdgErr = `STM32 IWDG watchdog overflow: ${this.frameLvglCalls} LVGL canvas ops in one frame (max 135; >170 exceeds 500ms WDG_DURATION and triggers EdgeTX Emergency Mode). Use lcd.drawPoint for corner pixels instead of many 1px drawFilledRectangle calls.`;
        lua.lua_pop(this.L, 1);
        this.stats.luaError = wdgErr;
        this.scriptLoaded = false;
        this.drawFatalErrorOverlay(wdgErr);
        if (this.onStatsChanged) this.onStatsChanged(this.stats);
        return;
      }
      if (status !== 0) {
        const rawErr = lua.lua_tostring(this.L, -1);
        let errStr = rawErr ? to_jsstring(rawErr) : "";
        if (!errStr) {
          const typ = lua.lua_type(this.L, -1);
          const typeName = to_jsstring(lua.lua_typename(this.L, typ));
          const ud = lua.lua_touserdata(this.L, -1);
          const interop = (this.fg as any).interop;
          let jsVal: any = ud;
          if (!jsVal && interop && typeof interop.tojs === "function") {
            try { jsVal = interop.tojs(this.L, -1); } catch (_) {}
          }
          if (jsVal && typeof jsVal === "object") {
            const inner = jsVal.data && typeof jsVal.data === "object" ? jsVal.data : jsVal;
            errStr = inner.stack || inner.message || jsVal.stack || jsVal.message || (() => {
              try { return JSON.stringify(jsVal); } catch (_) { return Object.prototype.toString.call(jsVal); }
            })();
          } else if (jsVal !== null && jsVal !== undefined) {
            errStr = `${typeName}: ${jsVal}`;
          } else {
            errStr = `Lua error (status=${status}, type=${typeName})`;
          }
        }
        if (!errStr) errStr = "Unknown Lua runtime error";
        console.error("[edgetx-sim] Lua runtime error:", errStr);
        lua.lua_pop(this.L, 1);
        this.stats.luaError = errStr;
        this.scriptLoaded = false;
        this.drawFatalErrorOverlay(errStr);
        if (this.onStatsChanged) this.onStatsChanged(this.stats);
        return;
      }

      const rawHb = lua.lua_tostring(this.L, -1);
      const hbStr = isColor && rawHb ? to_jsstring(rawHb) : "";
      lua.lua_pop(this.L, 1);
      this.stats.renders++;

      if (!isColor) {
        this.flushMonoFramebuffer();
      }

      if (hbStr !== this.lastHitboxSig) {
        this.lastHitboxSig = hbStr;
        this.currentHitboxes = this.parseHitboxes(hbStr);
        if (this.onHitboxesChanged) {
          this.onHitboxesChanged(this.currentHitboxes);
        }
      }
    } while (this.eventQueue.length > 0);
  }

  parseHitboxes(raw) {
    if (!raw) return [];
    const out = [];
    const lines = raw.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const p = line.split("\t");
      if (p.length < 7) continue;
      out.push({
        index: Number(p[0]) || 0,
        x: Number(p[1]) || 0,
        y: Number(p[2]) || 0,
        w: Number(p[3]) || 0,
        h: Number(p[4]) || 0,
        label: p[5] || "",
        target: p[6] || p[5] || "",
      });
    }
    return out;
  }

  drawFatalErrorOverlay(msg) {
    if (!this.ctx || !this.canvas) return;
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    this.ctx.fillStyle = "#1c0a0d";
    this.ctx.fillRect(0, 0, cw, ch);
    this.ctx.strokeStyle = "#f87171";
    this.ctx.lineWidth = 2;
    this.ctx.strokeRect(1, 1, cw - 2, ch - 2);
    this.ctx.fillStyle = "#fca5a5";
    const fs = Math.max(11, Math.round(11 * this.dpr));
    this.ctx.font = `700 ${fs}px ui-monospace, monospace`;
    this.ctx.textBaseline = "top";
    const lines = (`LUA ERROR: ${msg}`).match(/.{1,36}/g) || [msg];
    lines.slice(0, 8).forEach((ln, idx) => {
      this.ctx.fillText(ln, 8 * this.dpr, (8 + idx * 14) * this.dpr);
    });
    this.ctx.restore();
  }

  writeAsciiToBytes(buf, offset, maxLen, str) {
    const s = String(str || "");
    const n = Math.min(maxLen, s.length);
    for (let i = 0; i < n; i++) {
      const c = s.charCodeAt(i);
      buf[offset + i] = c >= 32 && c <= 126 ? c : 63;
    }
  }

  extractAsciiFromPayload(payload, startIdx) {
    let out = "";
    for (let i = startIdx; i < payload.length; i++) {
      const b = payload[i];
      if (b === 0) break;
      if (b >= 32 && b <= 126) out += String.fromCharCode(b);
    }
    return out;
  }

  upsertSimSavedWifi(ssid, pass, useSavedIfEmpty) {
    if (!ssid) return "";
    const existingIdx = this.bpSavedNets.findIndex((n) => n.ssid === ssid);
    let resolvedPass = pass || "";
    if (!resolvedPass && useSavedIfEmpty && existingIdx >= 0) {
      resolvedPass = this.bpSavedNets[existingIdx].pass || "";
    }
    if (existingIdx >= 0) this.bpSavedNets.splice(existingIdx, 1);
    this.bpSavedNets.unshift({ ssid, pass: resolvedPass });
    if (this.bpSavedNets.length > 5) this.bpSavedNets.length = 5;
    if (!this.bpWifiCatalog.some((c) => c.ssid === ssid)) {
      this.bpWifiCatalog.unshift({ ssid, rssi: 49, secured: resolvedPass.length > 0 });
    }
    return resolvedPass;
  }

  simulateBackpackWifiConnect(ssid, pass, secured, shouldSaveOnSuccess) {
    if (this.bpJoinTimer) clearTimeout(this.bpJoinTimer);
    this.bpTargetSsid = ssid;
    this.bpConnecting = true;
    this.bpWifiState = 0;
    this.enqueueWifiScanPacket(0);
    this.bpJoinTimer = setTimeout(() => {
      this.bpConnecting = false;
      // Simulate WPA2 auth error if password is empty on a secured network or literally "wrong"
      if (secured && (!pass || pass.toLowerCase() === "wrong")) {
        this.bpWifiState = 3;
        this.bpActiveSsid = "";
        this.enqueueWifiScanPacket(0);
        return;
      }
      if (shouldSaveOnSuccess) {
        this.upsertSimSavedWifi(ssid, pass, false);
      }
      this.bpWifiState = 1;
      this.bpActiveSsid = ssid;
      if (this.linkOffline) {
        this.linkOffline = false;
        if (this.onLinkStateChanged) this.onLinkStateChanged(false);
      }
      void this.pollBackendFrame().then(() => {
        this.enqueueWifiScanPacket(0);
        this.enqueueLocalLinkPacket();
      });
    }, 1050);
  }

  enqueueLocalCrsfPayload(payload) {
    const luaData = [0xea, 0xce];
    for (let i = 0; i < payload.length; i++) luaData.push(payload[i]);
    if (this.crsfRxQueue.length >= 24) {
      this.crsfRxQueue.shift();
      this.stats.crsfDrops = (this.stats.crsfDrops || 0) + 1;
    }
    this.crsfRxQueue.push({ cmd: 0x2d, data: luaData });
    this.stats.framesRx++;
    this.stats.lastPageId = payload[1] || 0;
    this.stats.lastByteLen = payload.length;
    if (this.onStatsChanged) this.onStatsChanged(this.stats);
    this.scheduleImmediateStep();
  }

  enqueueLocalLinkPacket() {
    const pkt = new Uint8Array(43);
    pkt[0] = 0x53; // 'S'
    pkt[1] = 0x10; // PAGE_BP_LINK
    pkt[2] = this.bpApActive ? 2 : this.bpWifiState;
    const connected = !this.bpApActive && this.bpWifiState === 1 && !this.linkOffline;
    pkt[3] = connected ? 48 : 0;
    if (this.bpApActive || this.bpWifiState === 2) {
      pkt[4] = 10; pkt[5] = 0; pkt[6] = 0; pkt[7] = 1;
    } else if (connected) {
      pkt[4] = 192; pkt[5] = 168; pkt[6] = 1; pkt[7] = 28;
    }
    const serverKnown = connected && !this.bpServerAuthRequired && this.lastHttpOkMs > 0 && this.nowMs() - this.lastHttpOkMs < 5000;
    let flags = 0x04; // SlapRF-Link 1.1+ capable
    if (serverKnown) flags |= 0x01;
    if (this.bpScanning) flags |= 0x02;
    if (this.bpConnecting) flags |= 0x08;
    if (this.bpServerAuthRequired) flags |= 0x10;
    if (this.bpManualHost) flags |= 0x20;
    if (this.bpElrsUidSynced) flags |= 0x80;
    pkt[8] = flags;
    pkt[9] = this.bpAckSeq & 0xff;
    pkt[10] = this.bpSavedNets.length;
    pkt[11] = this.bpWifiCatalog.length;
    this.writeAsciiToBytes(pkt, 12, 18, this.bpApActive ? this.bpApSsid : (this.bpActiveSsid || this.bpTargetSsid || ""));
    pkt[30] = this.bpServerIp[0] & 0xff;
    pkt[31] = this.bpServerIp[1] & 0xff;
    pkt[32] = this.bpServerIp[2] & 0xff;
    pkt[33] = this.bpServerIp[3] & 0xff;
    pkt[34] = this.bpServerPort & 0xff;
    pkt[35] = (this.bpServerPort >>> 8) & 0xff;
    const uHex = String(this.uidHex || "").replace(/[^0-9a-fA-F]/g, "");
    if (uHex.length === 12) {
      for (let i = 0; i < 6; i++) {
        pkt[36 + i] = parseInt(uHex.slice(i * 2, i * 2 + 2), 16) & 0xff;
      }
      pkt[42] = 0x55;
    }
    this.enqueueLocalCrsfPayload(pkt);
  }

  getOrderedWifiList(savedView = this.bpSavedView) {
    const raw = savedView ? this.bpSavedNets : this.bpWifiCatalog;
    const connected = this.bpWifiState === 1 && !this.linkOffline && this.bpActiveSsid;
    if (!connected) return raw;
    return [...raw].sort((a, b) => (b.ssid === this.bpActiveSsid ? 1 : 0) - (a.ssid === this.bpActiveSsid ? 1 : 0));
  }

  enqueueWifiScanPacket(rawOffset = 0) {
    const pkt = new Uint8Array(54);
    pkt[0] = 0x53; // 'S'
    pkt[1] = 0x0f; // PAGE_BP_WIFI_SCAN
    pkt[2] = this.bpWifiState;
    const connected = this.bpWifiState === 1 && !this.linkOffline;
    const serverKnown = connected && (this.lastHttpOkMs > 0 || !this.linkOffline);
    let flags = 0;
    if (serverKnown) flags |= 0x01;
    if (this.bpScanning) flags |= 0x02;
    if (this.bpSavedView) flags |= 0x04;
    if (this.bpConnecting) flags |= 0x08;
    pkt[3] = flags;
    pkt[4] = this.bpAckSeq & 0xff;

    const list = this.getOrderedWifiList();
    const total = list.length;
    let off = rawOffset & 0x1f;
    if (off >= total && total > 0) off = Math.floor((total - 1) / 2) * 2;
    else if (total === 0) off = 0;
    pkt[5] = off;
    pkt[6] = total;
    pkt[7] = this.bpSavedNets.length;

    if (connected) {
      pkt[52] = 1;
      pkt[53] = 28;
    }

    for (let slot = 0; slot < 2; slot++) {
      const idx = off + slot;
      if (idx >= total) break;
      const base = 8 + slot * 22;
      const item = list[idx];
      const ssid = item.ssid;
      const isSaved = this.bpSavedNets.some((n) => n.ssid === ssid);
      const catMatch = this.bpWifiCatalog.find((c) => c.ssid === ssid);
      const secured = this.bpSavedView ? Boolean(item.pass) : Boolean(item.secured);
      const rssiAbs = catMatch ? catMatch.rssi : 0;
      let nf = 0x01; // present
      if (secured) nf |= 0x02;
      if (isSaved) nf |= 0x04;
      if (connected && this.bpActiveSsid === ssid) nf |= 0x08;
      else if (this.bpConnecting && this.bpTargetSsid === ssid) nf |= 0x10;
      pkt[base] = nf;
      pkt[base + 1] = rssiAbs;
      this.writeAsciiToBytes(pkt, base + 2, 20, ssid);
    }
    this.enqueueLocalCrsfPayload(pkt);
  }

  handleLocalBackpackCommand(seq, cmd, arg0, arg1, payload) {
    if (cmd === 0x02) {
      // CMD_BP_WIFI_SCAN
      this.bpAckSeq = seq;
      if (arg0 === 1) {
        this.bpSavedView = !this.bpSavedView;
        this.enqueueWifiScanPacket(0);
      } else {
        this.bpSavedView = false;
        this.bpScanning = true;
        this.enqueueWifiScanPacket(0);
        if (this.bpScanTimer) clearTimeout(this.bpScanTimer);
        this.bpScanTimer = setTimeout(() => {
          this.bpScanning = false;
          this.enqueueWifiScanPacket(0);
        }, 750);
      }
      return true;
    }
    if (cmd === 0x03) {
      // CMD_BP_WIFI_JOIN_IDX
      this.bpAckSeq = seq;
      const list = this.getOrderedWifiList();
      const target = list[arg0];
      if (target && target.ssid) {
        const passArg = this.extractAsciiFromPayload(payload, 6);
        const useSaved = (arg1 & 0x01) !== 0;
        const catEntry = this.bpWifiCatalog.find((c) => c.ssid === target.ssid);
        const secured = catEntry ? Boolean(catEntry.secured) : Boolean(target.pass || passArg);
        const savedMatch = this.bpSavedNets.find((n) => n.ssid === target.ssid);
        const finalPass = !passArg && useSaved && savedMatch ? savedMatch.pass || "" : passArg;
        this.simulateBackpackWifiConnect(target.ssid, finalPass, secured, true);
      } else {
        this.enqueueWifiScanPacket(0);
      }
      return true;
    }
    if (cmd === 0x04) {
      // CMD_BP_WIFI_SET_MANUAL_SSID
      this.bpAckSeq = seq;
      this.bpStagedManualSsid = this.extractAsciiFromPayload(payload, 6).trim();
      this.enqueueWifiScanPacket(0);
      return true;
    }
    if (cmd === 0x05) {
      // CMD_BP_WIFI_JOIN_MANUAL
      this.bpAckSeq = seq;
      if (this.bpStagedManualSsid) {
        const passArg = this.extractAsciiFromPayload(payload, 6);
        this.bpSavedView = false;
        this.simulateBackpackWifiConnect(this.bpStagedManualSsid, passArg, passArg.length > 0, true);
      } else {
        this.enqueueWifiScanPacket(0);
      }
      return true;
    }
    if (cmd === 0x06) {
      // CMD_BP_WIFI_FORGET
      this.bpAckSeq = seq;
      const list = this.getOrderedWifiList();
      const target = list[arg0];
      if (target && target.ssid) {
        this.bpSavedNets = this.bpSavedNets.filter((n) => n.ssid !== target.ssid);
      }
      this.enqueueWifiScanPacket(0);
      return true;
    }
    if (cmd === 0x07) {
      // CMD_BP_SET_AUTH
      this.bpAckSeq = seq;
      if (arg0 === 1) {
        this.bpAuthB64 = "";
        if (this.bpSimRequireAuth) this.bpServerAuthRequired = true;
      } else {
        const rawCred = this.extractAsciiFromPayload(payload, 6).trim();
        if (!rawCred || rawCred.toLowerCase() === "wrong" || rawCred.toLowerCase().endsWith(":wrong")) {
          this.bpAuthB64 = "";
          this.bpServerAuthRequired = true;
        } else {
          const full = rawCred.includes(":") ? rawCred : `admin:${rawCred}`;
          this.bpAuthB64 = window.btoa(full);
          this.bpServerAuthRequired = false;
        }
      }
      this.enqueueLocalLinkPacket();
      if (!this.bpServerAuthRequired && !this.linkOffline) {
        void this.pollBackendFrame();
      }
      return true;
    }
    if (cmd === 0x08) {
      // CMD_BP_SET_SERVER_IP
      this.bpAckSeq = seq;
      const rawHost = this.extractAsciiFromPayload(payload, 6).trim();
      if (arg0 === 1 || !rawHost || rawHost.toLowerCase() === "auto") {
        this.bpManualHost = "";
        this.bpServerIp = [127, 0, 0, 1];
        this.bpServerPort = 8090;
      } else {
        let h = rawHost.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
        let p = 8090;
        const cIdx = h.indexOf(":");
        if (cIdx > 0) {
          const pv = parseInt(h.slice(cIdx + 1), 10);
          if (pv > 0 && pv <= 65535) p = pv;
          h = h.slice(0, cIdx);
        }
        this.bpManualHost = h;
        this.bpServerPort = p;
        const parts = h.split(".").map((x) => parseInt(x, 10));
        if (parts.length === 4 && parts.every((n) => n >= 0 && n <= 255)) {
          this.bpServerIp = parts;
        }
      }
      this.cachedServerFrame = null;
      this.lastHttpOkMs = 0;
      this.enqueueLocalLinkPacket();
      if (!this.linkOffline) {
        void this.pollBackendFrame();
      }
      return true;
    }
    if (cmd === 0x09) {
      // CMD_BP_WIFI_GET_PASS -> reply with Page 0x0E: ['S', 0x0E, ackSeq, passLen, ...pass]
      this.bpAckSeq = seq;
      const reqSsid = this.extractAsciiFromPayload(payload, 6);
      let saved = null;
      if (reqSsid) {
        saved = this.bpSavedNets.find((n) => n.ssid === reqSsid) || null;
      }
      if (!saved) {
        const list = this.getOrderedWifiList(arg1 === 1);
        const item = list[arg0];
        if (item && item.ssid) {
          saved = this.bpSavedNets.find((n) => n.ssid === item.ssid) || null;
        }
      }
      const pass = saved && saved.pass ? String(saved.pass) : "";
      const pkt = new Uint8Array(54);
      pkt[0] = 0x53;
      pkt[1] = 0x0e;
      pkt[2] = this.bpAckSeq;
      const lim = Math.min(48, pass.length);
      pkt[3] = lim;
      for (let i = 0; i < lim; i++) {
        pkt[4 + i] = pass.charCodeAt(i) & 0x7f;
      }
      this.enqueueLocalCrsfPayload(pkt);
      return true;
    }
    if (cmd === 0x0b) {
      // CMD_BP_WIFI_JOIN_DIRECT (arg0=ssidLen, arg1=useSaved, payload[6..]=ssid+pass)
      this.bpAckSeq = seq;
      const raw = this.extractAsciiFromPayload(payload, 6);
      const sLen = Math.min(arg0, raw.length);
      const ssid = raw.slice(0, sLen);
      let pass = raw.slice(sLen);
      if (arg1 === 1 && !pass) {
        const saved = this.bpSavedNets.find((n) => n.ssid === ssid);
        if (saved && saved.pass) pass = saved.pass;
      }
      if (ssid) {
        this.bpSavedView = false;
        this.simulateBackpackWifiConnect(ssid, pass, pass.length > 0, true);
      } else {
        this.enqueueWifiScanPacket(0);
      }
      return true;
    }
    if (cmd === 0x0c) {
      // CMD_BP_SET_PHRASE: hash ELRS binding phrase locally via MD5 and mark UID synced
      this.bpAckSeq = seq;
      const phrase = this.extractAsciiFromPayload(payload, 6).trim();
      if (phrase) {
        this.uidHex = deriveElrsUidHex(phrase);
        this.bpElrsUidSynced = true;
        this.cachedServerFrame = null;
      }
      this.enqueueLocalLinkPacket();
      if (!this.linkOffline) {
        void this.pollBackendFrame();
      }
      return true;
    }
    if (cmd === 0x0d) {
      // CMD_BP_STOP_AP: turn off SoftAP mode and resume normal STA connection
      this.bpAckSeq = seq;
      this.setBackpackApMode(false);
      return true;
    }
    return false;
  }

  enqueueCrsfDownlinkFromBFF(payload) {
    if (!payload || payload.length === 0) return;
    if (payload.length > 56) {
      this.stats.crsfError = `CRSF payload overflow: ${payload.length}B > 56B EdgeTX limit`;
      if (this.onStatsChanged) this.onStatsChanged(this.stats);
      return;
    }
    const frame = new Uint8Array(payload.length + 6);
    frame[0] = 0xea;
    frame[1] = payload.length + 4;
    frame[2] = 0x2d;
    frame[3] = 0xea;
    frame[4] = 0xce;
    frame.set(payload, 5);
    frame[5 + payload.length] = crc8DvbS2(frame.subarray(2, 5 + payload.length));
    if (frame.length > 64) {
      this.stats.crsfError = `CRSF frame ${frame.length}B > 64B max`;
      return;
    }

    this.cachedServerFrame = payload;
    this.lastHttpOkMs = this.nowMs();
    this.stats.framesRx++;
    this.stats.lastPageId = payload[1] || 0;
    this.stats.lastByteLen = payload.length;

    if (payload[0] === 0x53 && (payload[1] === 0x15 || payload[1] === 0x17)) {
      const vtxSeq = payload[1] === 0x15 ? payload[5] : payload[32];
      const bc = payload[4] || 0;
      const band = (bc >>> 4) & 0x07;
      const ch = bc & 0x0f;
      if (this.lastSeenVtxSeq >= 0 && vtxSeq !== this.lastSeenVtxSeq && ch > 0 && BAND_LETTERS[band]) {
        const pushLabel = `${BAND_LETTERS[band]}${ch} (MSP 0x59)`;
        this.stats.lastVtxPush = pushLabel;
        if (Array.isArray(this.stats.vtxPushes) && this.stats.vtxPushes.length < 64) {
          this.stats.vtxPushes.push(pushLabel);
        }
      }
      this.lastSeenVtxSeq = vtxSeq;
    }

    const luaData = [0xea, 0xce];
    for (let i = 0; i < payload.length; i++) luaData.push(payload[i]);
    if (this.crsfRxQueue.length >= 24) {
      this.crsfRxQueue.shift();
      this.stats.crsfDrops = (this.stats.crsfDrops || 0) + 1;
    }
    this.crsfRxQueue.push({ cmd: 0x2d, data: luaData });

    if (this.onStatsChanged) this.onStatsChanged(this.stats);
    this.scheduleImmediateStep();
  }

  handleLuaCrsfPush(cmdType, bytes) {
    // Emulate Main ELRS TX (0xEE) CRSF parameter discovery + Bind trigger for SYNC FROM RADIO
    if (cmdType === 0x2c && bytes.length >= 4 && bytes[0] === 0xee) {
      const fieldId = bytes[2];
      if (fieldId === 14) {
        this.crsfRxQueue.push({ cmd: 0x2b, data: [0xea, 0xee, 14, 0, 0, 13, 66, 105, 110, 100, 0] });
      }
      return true;
    }
    if (cmdType === 0x2d && bytes.length >= 4 && bytes[0] === 0xee) {
      if (bytes[2] === 14 && bytes[3] === 0x01) {
        // Simulated Main ELRS TX pushes MSP_ELRS_BIND (0x0009) to backpack -> marks ELRS UID synced!
        this.bpElrsUidSynced = true;
        this.cachedServerFrame = null;
        this.enqueueLocalLinkPacket();
        if (!this.linkOffline) {
          void this.pollBackendFrame();
        }
      }
      return true;
    }
    if (cmdType !== 0x2d || bytes.length < 6) return false;
    if (bytes.length > 58) {
      this.stats.crsfError = `Outbound CRSF payload ${bytes.length}B > 58B max`;
      if (this.onStatsChanged) this.onStatsChanged(this.stats);
      return false;
    }
    if (bytes[0] !== 0xce) return true;
    const payload = new Uint8Array(bytes.slice(2));
    if (payload.length < 4 || payload[0] !== 0x53 || payload[1] !== 0x12) return true;

    this.stats.framesTx++;
    const seq = payload[2];
    const cmd = payload[3];
    const arg0 = payload.length >= 5 ? payload[4] : 0;
    const arg1 = payload.length >= 6 ? payload[5] : 0;

    if (this.handleLocalBackpackCommand(seq, cmd, arg0, arg1, payload)) {
      return true;
    }

    if (cmd === 0x01) {
      if (arg0 === 0x0f) {
        this.enqueueWifiScanPacket(arg1 & 0x1f);
        return true;
      }
      if (arg0 === 0x10) {
        this.enqueueLocalLinkPacket();
        return true;
      }
      let pageChanged = false;
      if (arg0 >= 0x11 && arg0 <= 0x3f) {
        if (this.requestedPageId !== arg0 || this.requestedPageOffset !== arg1) {
          this.requestedPageId = arg0;
          this.requestedPageOffset = arg1;
          pageChanged = true;
        }
      }
      if (this.linkOffline || this.bpServerAuthRequired) {
        this.enqueueLocalLinkPacket();
      } else if (pageChanged) {
        void this.pollBackendFrame();
      } else if (this.cachedServerFrame && this.nowMs() - this.lastHttpOkMs < 1800) {
        this.enqueueCrsfDownlinkFromBFF(this.cachedServerFrame);
      } else {
        this.enqueueLocalLinkPacket();
      }
      return true;
    }

    if (!this.linkOffline) {
      const prev = this.pendingActionPromise || Promise.resolve();
      const next = prev.catch(() => {}).then(() => this.postActionFrame(payload));
      this.pendingActionPromise = next;
    }
    return true;
  }

  buildHeaders(extra) {
    const h = Object.assign({}, extra || {});
    if (this.uidHex) h["X-SlapRF-UID"] = this.uidHex;
    if (this.bpAuthB64) h["Authorization"] = `Basic ${this.bpAuthB64}`;
    if (this.bpManualHost) {
      h["X-EdgeTX-Target"] = `http://${this.bpManualHost}:${this.bpServerPort}`;
    } else {
      const tgt = this.getTargetHeader ? this.getTargetHeader() : "";
      if (tgt) h["X-EdgeTX-Target"] = tgt;
    }
    return h;
  }

  async pollBackendFrame() {
    if (this.httpInFlight || this.linkOffline) return;
    if (this.bpSimRequireAuth && !this.bpAuthB64) {
      this.bpServerAuthRequired = true;
      this.enqueueLocalLinkPacket();
      return;
    }
    this.httpInFlight = true;
    try {
      const q = `p=0x${this.requestedPageId.toString(16)}&o=${this.requestedPageOffset}`;
      const resp = await fetch(`/v1/radio/frame?${q}`, {
        method: "GET",
        headers: this.buildHeaders({ Accept: "application/octet-stream" }),
        cache: "no-store",
      });
      if (resp.status === 401 || resp.status === 403) {
        this.bpServerAuthRequired = true;
        this.bpAuthB64 = "";
        this.cachedServerFrame = null;
        this.lastHttpOkMs = 0;
        this.enqueueLocalLinkPacket();
      } else if (resp.ok) {
        this.bpServerAuthRequired = false;
        const buf = new Uint8Array(await resp.arrayBuffer());
        this.enqueueCrsfDownlinkFromBFF(buf);
      }
    } catch (_) {
    } finally {
      this.httpInFlight = false;
    }
  }

  async postActionFrame(payload) {
    if (this.linkOffline) return;
    if (this.bpSimRequireAuth && !this.bpAuthB64) {
      this.bpServerAuthRequired = true;
      this.enqueueLocalLinkPacket();
      return;
    }
    try {
      const q = `p=0x${this.requestedPageId.toString(16)}&o=${this.requestedPageOffset}`;
      const resp = await fetch(`/v1/radio:frame?${q}`, {
        method: "POST",
        headers: this.buildHeaders({
          "Content-Type": "application/octet-stream",
          Accept: "application/octet-stream",
        }),
        body: payload,
        cache: "no-store",
      });
      if (resp.status === 401 || resp.status === 403) {
        this.bpServerAuthRequired = true;
        this.bpAuthB64 = "";
        this.cachedServerFrame = null;
        this.lastHttpOkMs = 0;
        this.enqueueLocalLinkPacket();
      } else if (resp.ok) {
        this.bpServerAuthRequired = false;
        const buf = new Uint8Array(await resp.arrayBuffer());
        if (buf.length >= 2 && buf[0] === 0x53 && buf[1] >= 0x11 && buf[1] <= 0x1c && this.requestedPageId !== buf[1]) {
          this.requestedPageId = buf[1];
          this.requestedPageOffset = 0;
        }
        this.enqueueCrsfDownlinkFromBFF(buf);
      }
    } catch (_) {}
  }

  measureCapHeight(cssFont) {
    if (!this.capHeightCache) this.capHeightCache = new Map();
    const cached = this.capHeightCache.get(cssFont);
    if (cached !== undefined) return cached;
    if (!this.ctx) return 8;
    // Reset CTM to identity (1,0,0,1,0,0) while measuring so actualBoundingBoxAscent is
    // always returned in 1x logical CSS pixels rather than multiplied by devicePixelRatio!
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.font = cssFont;
    const m = this.ctx.measureText("H");
    const cap = m && m.actualBoundingBoxAscent > 0 ? m.actualBoundingBoxAscent : 8;
    this.ctx.restore();
    this.capHeightCache.set(cssFont, cap);
    return cap;
  }

  resolveColorFontSpec(flags) {
    const sz = flags & FLAG_FONT_MASK;
    // Optical cap-box heights calibrated from physical TX16S EdgeTX Color LCD macro pixel measurements:
    // TINSIZE=9, SMLSIZE=17, STD/BOLD=20, MIDSIZE=29, DBLSIZE=36, XXLSIZE=52.
    if (sz === FLAG_XXLSIZE) return { cssFont: `700 44px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`, lineHeight: 52 };
    if (sz === FLAG_DBLSIZE) return { cssFont: `700 28px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`, lineHeight: 36 };
    if (sz === FLAG_MIDSIZE) return { cssFont: `700 20px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`, lineHeight: 29 };
    if (sz === FLAG_SMLSIZE) return { cssFont: `600 11.5px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`, lineHeight: 17 };
    if (sz === FLAG_TINSIZE) return { cssFont: `600 9px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`, lineHeight: 9 };
    if (sz === FLAG_COLOR_BOLD) return { cssFont: `700 14px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`, lineHeight: 20 };
    return { cssFont: `500 14px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`, lineHeight: 20 };
  }

  createHostBridge() {
    return {
      getTime: () => Math.floor((this.nowMs() - this.startPerfMs) / 10),
      getValue: (src) => {
        const k = String(src || "").toLowerCase();
        if (k === "sim_unlock") return this.screenUnlocked ? 1024 : -1024;
        if (k === "ch5") return (this.ch5Armed && !this.screenUnlocked) ? 1024 : -1024;
        if (this.switches && Object.prototype.hasOwnProperty.call(this.switches, k)) {
          return this.switches[k];
        }
        return 0;
      },
      readScript: (path) => {
        const p = String(path || "").trim();
        const mods = (this.getModules ? this.getModules() : {}) || {};
        if (mods[p]) return mods[p];
        const norm = p.replace(/^\/+/, "");
        for (const [k, v] of Object.entries(mods)) {
          if (k.replace(/^\/+/, "") === norm || k.endsWith("/" + norm)) return v;
        }
        return "";
      },
      bitmapOpen: (path) => {
        const p = String(path || "").trim();
        let entry = this.bitmapByPath.get(p);
        if (!entry) {
          const mods = (this.getModules ? this.getModules() : {}) || {};
          let uri = mods[p] || "";
          let hitKey = p;
          if (!uri) {
            const norm = p.replace(/^\/+/, "");
            for (const [k, v] of Object.entries(mods)) {
              if (k.replace(/^\/+/, "") === norm || k.endsWith("/" + norm)) {
                uri = v;
                hitKey = k;
                break;
              }
            }
          }
          if (!uri || typeof uri !== "string" || !uri.startsWith("data:image/")) return 0;
          entry = this.ensureBitmapEntry(hitKey, uri);
          if (entry && hitKey !== p) this.bitmapByPath.set(p, entry);
        }
        return entry && entry.ready ? entry.id : 0;
      },
      bitmapWidth: (id) => {
        const entry = this.bitmapById[Number(id) || 0];
        return entry ? entry.w : 0;
      },
      bitmapHeight: (id) => {
        const entry = this.bitmapById[Number(id) || 0];
        return entry ? entry.h : 0;
      },
      drawBitmap: (id, x, y, scalePct = 100) => {
        const { isColor } = this.getDimensions();
        if (!isColor || !this.ctx) return;
        const entry = this.bitmapById[Number(id) || 0];
        if (!entry || !entry.img || !entry.ready) return;
        this.frameLvglCalls++;
        const sc = (Number(scalePct) > 0 ? Number(scalePct) : 100) / 100;
        const bx = Math.round(Number(x) || 0);
        const by = Math.round(Number(y) || 0);
        const bw = Math.round(entry.w * sc);
        const bh = Math.round(entry.h * sc);
        this.evictTextInRect(bx, by, bw, bh);
        this.ctx.drawImage(entry.img, bx, by, bw, bh);
      },
      playTone: (freq, durMs) => {
        const hz = Math.round(Number(freq) || 0);
        this.stats.lastToneHz = hz;
        if (Array.isArray(this.stats.tones) && this.stats.tones.length < 128) {
          this.stats.tones.push(hz);
        }
        playWebBeep(Number(freq) || 1000, Number(durMs) || 50, this.soundMuted);
        if (this.onStatsChanged) this.onStatsChanged(this.stats);
      },
      playNumber: (val) => {
        if (this.soundMuted || typeof window === "undefined" || !("speechSynthesis" in window)) return;
        const n = Math.round(Number(val) || 0);
        const w = window as unknown as { __slaprfNumQ?: string[]; __slaprfNumT?: number; __slaprfAfterNum?: string[] };
        if (!w.__slaprfNumQ) w.__slaprfNumQ = [];
        w.__slaprfNumQ.push(String(n));
        if (w.__slaprfNumT) window.clearTimeout(w.__slaprfNumT);
        w.__slaprfNumT = window.setTimeout(() => {
          const phrase = (w.__slaprfNumQ || []).join(" ");
          const followFiles = (w.__slaprfAfterNum || []).slice();
          w.__slaprfNumQ = [];
          w.__slaprfAfterNum = [];
          w.__slaprfNumT = 0;
          if (!phrase) return;
          try {
            window.speechSynthesis.cancel();
            const utt = new SpeechSynthesisUtterance(phrase);
            utt.rate = 1.18;
            if (followFiles.length > 0 && typeof Audio !== "undefined") {
              utt.onend = () => {
                const fn = followFiles.shift();
                if (fn) {
                  try { new Audio("/api/snd/" + encodeURIComponent(fn)).play().catch(() => {}); } catch (_) {}
                }
              };
            }
            window.speechSynthesis.speak(utt);
          } catch (_) { /* ignore autoplay restrictions */ }
        }, 40);
      },
      playFile: (path) => {
        if (this.soundMuted || typeof window === "undefined") return;
        const p = String(path || "");
        const m = /([^/\\]+\.wav)$/i.exec(p);
        if (m && typeof Audio !== "undefined") {
          const w = window as unknown as { __slaprfNumT?: number; __slaprfAfterNum?: string[] };
          if (w.__slaprfNumT) {
            if (!w.__slaprfAfterNum) w.__slaprfAfterNum = [];
            w.__slaprfAfterNum.push(m[1]);
            return;
          }
          try {
            const a = new Audio("/api/snd/" + encodeURIComponent(m[1]));
            a.play().catch(() => {});
            return;
          } catch (_) { /* fall back below */ }
        }
        if (!("speechSynthesis" in window)) return;
        const phrase = p.indexOf("ann_on") >= 0 ? "Announcer on"
          : (p.indexOf("ann_off") >= 0 ? "Announcer off" : "");
        if (!phrase) return;
        try {
          const utt = new SpeechSynthesisUtterance(phrase);
          utt.rate = 1.15;
          window.speechSynthesis.speak(utt);
        } catch (_) { /* ignore autoplay restrictions */ }
      },
      playHaptic: (durMs) => {
        this.stats.lastHapticAtMs = Date.now();
        playWebBeep(240, Math.min(180, Number(durMs) || 90), this.soundMuted);
        if (this.onStatsChanged) this.onStatsChanged(this.stats);
      },
      rgb: (r, g, b) => {
        const rc = Math.max(0, Math.min(255, Math.round(Number(r) || 0)));
        const gc = Math.max(0, Math.min(255, Math.round(Number(g) || 0)));
        const bc = Math.max(0, Math.min(255, Math.round(Number(b) || 0)));
        const rgb565 = ((rc >>> 3) << 11) | ((gc >>> 2) << 5) | (bc >>> 3);
        return rgb565 * 65536 + FLAG_CUSTOM_COLOR;
      },
      clear: (flags) => {
        this.textLayer = [];
        const { width, height, isColor } = this.getDimensions();
        if (!isColor) {
          if (this.monoFb) this.monoFb.fill(0);
          return;
        }
        this.frameLvglCalls++;
        if (!this.ctx) return;
        if (typeof flags === "number" && (flags & FLAG_CUSTOM_COLOR) !== 0) {
          this.ctx.fillStyle = decodeFlagsToRgbCss(flags);
        } else {
          this.ctx.fillStyle = "#0b0c0f";
        }
        this.ctx.fillRect(0, 0, width, height);
      },
      drawPoint: (x, y, flags = 0) => {
        const { isColor } = this.getDimensions();
        if (!isColor) {
          this.monoSetPixel(Math.round(x), Math.round(y), this.monoModeFromFlags(flags));
          return;
        }
        // Direct RAM write (*p = value) in EdgeTX BitmapBuffer::drawPixel — zero lv_canvas_draw_* overhead!
        if (!this.ctx) return;
        this.ctx.fillStyle = decodeFlagsToRgbCss(Number(flags) || 0);
        this.ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
      },
      fillRect: (x, y, w, h, flags = 0, opacity = 0) => {
        const { isColor } = this.getDimensions();
        if (!isColor) {
          this.monoFillRect(x, y, w, h, flags);
          return;
        }
        this.frameLvglCalls++;
        const op = Math.max(0, Math.min(15, Math.round(Number(opacity) || 0)));
        const rx = Math.round(x);
        const ry = Math.round(y);
        const rw = Math.round(w);
        const rh = Math.round(h);
        if (op <= 10) {
          this.evictTextInRect(rx, ry, rw, rh);
        }
        if (!this.ctx) return;
        if (op > 0) {
          this.ctx.save();
          this.ctx.globalAlpha = (15 - op) / 15;
        }
        this.ctx.fillStyle = decodeFlagsToRgbCss(Number(flags) || 0);
        this.ctx.fillRect(rx, ry, rw, rh);
        if (op > 0) this.ctx.restore();
      },
      drawRect: (x, y, w, h, flags = 0, thickness = 1) => {
        const { isColor } = this.getDimensions();
        if (!isColor) {
          this.monoDrawRect(x, y, w, h, flags, thickness);
          return;
        }
        this.frameLvglCalls += 4;
        if (!this.ctx) return;
        const t = Math.max(1, Math.round(Number(thickness) || 1));
        this.ctx.strokeStyle = decodeFlagsToRgbCss(Number(flags) || 0);
        this.ctx.lineWidth = t;
        this.ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.max(0, Math.round(w) - 1), Math.max(0, Math.round(h) - 1));
      },
      fillCircle: (x, y, r, flags = 0) => {
        const { isColor } = this.getDimensions();
        const rad = Math.max(0, Number(r) || 0);
        if (rad <= 0 || !isColor || !this.ctx) return;
        this.frameLvglCalls++;
        this.ctx.save();
        this.ctx.fillStyle = decodeFlagsToRgbCss(Number(flags) || 0);
        this.ctx.beginPath();
        this.ctx.arc(Number(x), Number(y), rad, 0, Math.PI * 2);
        this.ctx.fill();
        this.ctx.restore();
      },
      drawCircle: (x, y, r, flags = 0) => {
        const { isColor } = this.getDimensions();
        const rad = Math.max(0, Number(r) || 0);
        if (rad <= 0 || !isColor || !this.ctx) return;
        this.frameLvglCalls++;
        this.ctx.save();
        this.ctx.strokeStyle = decodeFlagsToRgbCss(Number(flags) || 0);
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        this.ctx.arc(Number(x), Number(y), rad, 0, Math.PI * 2);
        this.ctx.stroke();
        this.ctx.restore();
      },
      drawLine: (x1, y1, x2, y2, pattern = PATTERN_SOLID, flags = 0) => {
        const { isColor } = this.getDimensions();
        if (!isColor) {
          this.monoDrawLine(x1, y1, x2, y2, pattern, flags);
          return;
        }
        this.frameLvglCalls++;
        if (!this.ctx) return;
        this.ctx.save();
        this.ctx.strokeStyle = decodeFlagsToRgbCss(Number(flags) || 0);
        this.ctx.lineWidth = 1.25;
        this.ctx.lineCap = "round";
        if (Number(pattern) === PATTERN_DOTTED) this.ctx.setLineDash([2, 2]);
        this.ctx.beginPath();
        this.ctx.moveTo(Number(x1) + 0.5, Number(y1) + 0.5);
        this.ctx.lineTo(Number(x2) + 0.5, Number(y2) + 0.5);
        this.ctx.stroke();
        this.ctx.restore();
      },
      sizeText: (text, flags = 0) => {
        const str = String(text ?? "");
        const { isColor } = this.getDimensions();
        if (!isColor) {
          const mul = (Number(flags) & FLAG_FONT_MASK) === FLAG_DBLSIZE ? 2 : 1;
          return str.length > 0 ? str.length * 6 * mul - mul : 0;
        }
        if (!this.ctx) return str.length * 7;
        const spec = this.resolveColorFontSpec(Number(flags) || 0);
        this.ctx.save();
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.font = spec.cssFont;
        const w = Math.ceil(this.ctx.measureText(str).width);
        this.ctx.restore();
        return w;
      },
      drawText: (x, y, text, flags = 0) => {
        const { isColor } = this.getDimensions();
        if (!isColor) {
          this.monoDrawText(x, y, text, flags);
          return;
        }
        this.frameLvglCalls++;
        const fl = Number(flags) || 0;
        const str = String(text ?? "");
        const spec = this.resolveColorFontSpec(fl);
        let measuredW = Math.max(4, str.length * 7);
        if (this.ctx && str.length > 0) {
          this.ctx.save();
          this.ctx.setTransform(1, 0, 0, 1, 0, 0);
          this.ctx.font = spec.cssFont;
          measuredW = Math.max(1, Math.ceil(this.ctx.measureText(str).width));
          this.ctx.restore();
        }
        let bx = Math.round(x);
        if ((fl & FLAG_CENTER) !== 0) bx -= Math.floor(measuredW / 2);
        else if ((fl & FLAG_RIGHT) !== 0) bx -= measuredW;
        this.recordTextEntry(bx, Math.round(y), measuredW, spec.lineHeight, str, fl, false);
        if (!this.ctx) return;
        const capH = this.measureCapHeight(spec.cssFont);
        this.ctx.save();
        this.ctx.font = spec.cssFont;
        this.ctx.textBaseline = "alphabetic";
        let align = "left";
        if ((fl & FLAG_CENTER) !== 0) align = "center";
        else if ((fl & FLAG_RIGHT) !== 0) align = "right";
        this.ctx.textAlign = align;
        this.ctx.fillStyle = decodeFlagsToRgbCss(fl);
        // Exact cap-height optical centering inside the [y .. y + lineHeight] box
        const baselineY = Number(y) + spec.lineHeight * 0.5 + capH * 0.5;
        this.ctx.fillText(str, Math.round(x), baselineY);
        this.ctx.restore();
      },
      pushCrsf: (cmd, csvBytes) => {
        const arr = csvBytes.split(",").filter((s) => s.length > 0).map((s) => Number(s) & 0xff);
        return this.handleLuaCrsfPush(Number(cmd) & 0xff, arr);
      },
      popCrsf: () => {
        const item = this.crsfRxQueue.shift();
        if (!item) return "";
        return `${item.cmd}|${item.data.join(",")}`;
      },
      readSdFile: (path) => {
        try {
          const pfx = this.slotId === "B" ? "slaprf_etx_sd_B:" : "slaprf_etx_sd:";
          const v = window.localStorage.getItem(pfx + String(path || ""));
          return v === null ? "" : v;
        } catch (_) { return ""; }
      },
      hasSdFile: (path) => {
        try {
          const pfx = this.slotId === "B" ? "slaprf_etx_sd_B:" : "slaprf_etx_sd:";
          return window.localStorage.getItem(pfx + String(path || "")) !== null;
        } catch (_) { return false; }
      },
      writeSdFile: (path, data, append) => {
        try {
          const pfx = this.slotId === "B" ? "slaprf_etx_sd_B:" : "slaprf_etx_sd:";
          const key = pfx + String(path || "");
          const prev = append ? (window.localStorage.getItem(key) || "") : "";
          window.localStorage.setItem(key, prev + String(data || ""));
          return true;
        } catch (_) { return false; }
      },
    };
  }

  buildPrelude(width, height, isColor) {
    return `
      local H = __ETX_HOST
      LCD_W = ${width}
      LCD_H = ${height}

      BLINK   = ${FLAG_BLINK}
      INVERS  = ${FLAG_INVERS}
      RIGHT   = ${FLAG_RIGHT}
      ERASE   = ${FLAG_ERASE}
      FORCE   = 0
      BOLD    = ${isColor ? FLAG_COLOR_BOLD : FLAG_MONO_BOLD}
      TINSIZE = ${FLAG_TINSIZE}
      SMLSIZE = ${FLAG_SMLSIZE}
      MIDSIZE = ${FLAG_MIDSIZE}
      DBLSIZE = ${FLAG_DBLSIZE}
      XXLSIZE = ${FLAG_XXLSIZE}
      CENTER  = ${FLAG_CENTER}
      CUSTOM_COLOR = ${FLAG_CUSTOM_COLOR}
      SOLID   = ${PATTERN_SOLID}
      DOTTED  = ${PATTERN_DOTTED}

      EVT_VIRTUAL_NEXT       = ${EDGETX_EVENTS.VIRTUAL_NEXT}
      EVT_VIRTUAL_PREV       = ${EDGETX_EVENTS.VIRTUAL_PREV}
      EVT_VIRTUAL_ENTER      = ${EDGETX_EVENTS.VIRTUAL_ENTER}
      EVT_VIRTUAL_ENTER_LONG = ${EDGETX_EVENTS.VIRTUAL_ENTER_LONG}
      EVT_VIRTUAL_EXIT       = ${EDGETX_EVENTS.VIRTUAL_EXIT}
      EVT_VIRTUAL_NEXT_PAGE  = ${EDGETX_EVENTS.VIRTUAL_NEXT_PAGE}
      EVT_VIRTUAL_PREV_PAGE  = ${EDGETX_EVENTS.VIRTUAL_PREV_PAGE}
      EVT_TOUCH_FIRST        = ${EDGETX_EVENTS.TOUCH_FIRST}
      EVT_TOUCH_BREAK        = ${EDGETX_EVENTS.TOUCH_BREAK}
      EVT_TOUCH_TAP          = ${EDGETX_EVENTS.TOUCH_TAP}
      EVT_TOUCH_SLIDE        = ${EDGETX_EVENTS.TOUCH_SLIDE}

      bit32 = {
        band = function(...)
          local r = 0xFFFFFFFF
          local args = {...}
          for i = 1, #args do r = r & ((math.floor(args[i] or 0)) & 0xFFFFFFFF) end
          return r
        end,
        bor = function(...)
          local r = 0
          local args = {...}
          for i = 1, #args do r = (r | ((math.floor(args[i] or 0)) & 0xFFFFFFFF)) & 0xFFFFFFFF end
          return r
        end,
        bxor = function(...)
          local r = 0
          local args = {...}
          for i = 1, #args do r = (r ~ ((math.floor(args[i] or 0)) & 0xFFFFFFFF)) & 0xFFFFFFFF end
          return r
        end,
        bnot = function(x) return (~(math.floor(x or 0))) & 0xFFFFFFFF end,
        btest = function(...) return bit32.band(...) ~= 0 end,
        lshift = function(x, disp)
          local d = math.floor(disp or 0)
          if d < 0 then return bit32.rshift(x, -d) end
          if d >= 32 then return 0 end
          return ((math.floor(x or 0) & 0xFFFFFFFF) << d) & 0xFFFFFFFF
        end,
        rshift = function(x, disp)
          local d = math.floor(disp or 0)
          if d < 0 then return bit32.lshift(x, -d) end
          if d >= 32 then return 0 end
          return ((math.floor(x or 0) & 0xFFFFFFFF) >> d) & 0xFFFFFFFF
        end,
      }

      function getTime() return H:getTime() end
      function getValue(src) return H:getValue(tostring(src or "")) end
      function collectgarbage() return 0 end
      function loadScript(path, mode)
        local src = H:readScript(tostring(path or ""))
        if not src or src == "" then return nil, "loadScript: not found: " .. tostring(path) end
        return load(src, "@" .. tostring(path))
      end
      function playTone(freq, dur, pause, flags) H:playTone(freq or 1000, dur or 50) end
      function playNumber(val, unit, attr) H:playNumber(val or 0) end
      function playFile(path) H:playFile(tostring(path or "")) end
      function playHaptic(dur, pause, flags) H:playHaptic(dur or 80) end

      io = {
        open = function(path, mode)
          local p = tostring(path or "")
          local m = tostring(mode or "r")
          if m == "r" then
            if not H:hasSdFile(p) then return nil end
            return { path = p, mode = "r", data = H:readSdFile(p) or "", pos = 1 }
          elseif m == "w" then
            H:writeSdFile(p, "", false)
            return { path = p, mode = "w" }
          elseif m == "a" then
            return { path = p, mode = "a" }
          end
          return nil
        end,
        read = function(f, n)
          if type(f) ~= "table" or f.mode ~= "r" then return "" end
          local len = tonumber(n) or 256
          if f.pos > #f.data then return "" end
          local chunk = string.sub(f.data, f.pos, f.pos + len - 1)
          f.pos = f.pos + #chunk
          return chunk
        end,
        write = function(f, s)
          if type(f) ~= "table" then return end
          H:writeSdFile(f.path, tostring(s or ""), true)
        end,
        close = function(f) end,
      }

      lcd = {
        clear = function(col) H:clear(col or 0) end,
        drawPoint = function(x, y, flags) H:drawPoint(x or 0, y or 0, flags or 0) end,
        drawFilledRectangle = function(x, y, w, h, flags, opacity) H:fillRect(x or 0, y or 0, w or 0, h or 0, flags or 0, opacity or 0) end,
        drawRectangle = function(x, y, w, h, flags, t) H:drawRect(x or 0, y or 0, w or 0, h or 0, flags or 0, t or 1) end,
        drawLine = function(x1, y1, x2, y2, pat, flags) H:drawLine(x1 or 0, y1 or 0, x2 or 0, y2 or 0, pat or ${PATTERN_SOLID}, flags or 0) end,
        drawText = function(x, y, txt, flags) H:drawText(x or 0, y or 0, tostring(txt or ""), flags or 0) end,
        sizeText = function(txt, flags) return H:sizeText(tostring(txt or ""), flags or 0), 16 end,
        drawNumber = function(x, y, val, flags) H:drawText(x or 0, y or 0, tostring(val or 0), flags or 0) end,
      }
      ${isColor ? `Bitmap = {
        open = function(path)
          local id = H:bitmapOpen(tostring(path or ""))
          if not id or id == 0 then return nil end
          return id
        end,
        getSize = function(id)
          return H:bitmapWidth(id or 0), H:bitmapHeight(id or 0)
        end,
      }
      lcd.RGB = function(r, g, b) return H:rgb(r or 0, g or 0, b or 0) end
      lcd.drawBitmap = function(bmp, x, y, scale) if bmp then H:drawBitmap(bmp, x or 0, y or 0, scale or 100) end end
      lcd.drawFilledCircle = function(x, y, r, flags) H:fillCircle(x or 0, y or 0, r or 0, flags or 0) end
      lcd.drawCircle = function(x, y, r, flags) H:drawCircle(x or 0, y or 0, r or 0, flags or 0) end` : ""}

      function crossfireTelemetryPush(cmd, payload)
        if cmd == nil then return true end
        if type(payload) ~= "table" then return false end
        local parts = {}
        for i = 1, #payload do parts[i] = tostring(math.floor(payload[i] or 0) & 0xFF) end
        return H:pushCrsf(cmd, table.concat(parts, ","))
      end

      function crossfireTelemetryPop()
        local raw = H:popCrsf()
        if not raw or raw == "" then return nil, nil end
        local sep = string.find(raw, "|", 1, true)
        if not sep then return nil, nil end
        local cmd = tonumber(string.sub(raw, 1, sep - 1))
        local rest = string.sub(raw, sep + 1)
        local data = {}
        for num in string.gmatch(rest, "([^,]+)") do data[#data + 1] = tonumber(num) or 0 end
        return cmd, data
      end

      local function serializeHitboxes()
        if type(__ETX_TOOL) ~= "table" or type(__ETX_TOOL.hitboxes) ~= "function" then return "" end
        local ok, list = pcall(__ETX_TOOL.hitboxes)
        if not ok or type(list) ~= "table" then return "" end
        local out = {}
        for i = 1, #list do
          local b = list[i]
          if type(b) == "table" and b.x and b.y and b.w and b.h then
            local lbl = string.gsub(tostring(b.label or ("BTN_" .. tostring(i))), "[\\t\\r\\n]", " ")
            local tgt = string.gsub(tostring(b.target or lbl), "[\\t\\r\\n]", " ")
            out[#out + 1] = string.format("%d\\t%d\\t%d\\t%d\\t%d\\t%s\\t%s",
              i, math.floor(b.x), math.floor(b.y), math.floor(b.w), math.floor(b.h), lbl, tgt)
          end
        end
        return table.concat(out, "\\n")
      end

      function __ETX_STEP(ev, tx, ty, swMask)
        if type(__ETX_TOOL) ~= "table" or type(__ETX_TOOL.run) ~= "function" then return "" end
        local touch = nil
        if tx >= 0 then
          touch = {
            x = tx,
            y = ty,
            tapCount = 1,
            swipeLeft  = (swMask & 1) ~= 0,
            swipeRight = (swMask & 2) ~= 0,
            swipeUp    = (swMask & 4) ~= 0,
            swipeDown  = (swMask & 8) ~= 0,
          }
        end
        __ETX_TOOL.run(ev, touch)
        return serializeHitboxes()
      end
    `;
  }
}

