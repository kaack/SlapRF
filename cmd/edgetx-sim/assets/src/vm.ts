import {
  FLAG_BLINK, FLAG_INVERS, FLAG_RIGHT, FLAG_ERASE, FLAG_MONO_BOLD, FLAG_COLOR_BOLD,
  FLAG_TINSIZE, FLAG_SMLSIZE, FLAG_MIDSIZE, FLAG_DBLSIZE, FLAG_XXLSIZE, FLAG_FONT_MASK,
  FLAG_CENTER, FLAG_FIXEDWIDTH, FLAG_FORCE, FLAG_CUSTOM_COLOR, PATTERN_SOLID, PATTERN_DOTTED, EDGETX_EVENTS,
  MONO_PALETTES, BAND_LETTERS, crc8DvbS2, decodeFlagsToRgbCss,
  deriveElrsUidHex, lintEdgeTXLua52Compatibility, playWebAudioUrl, playWebBeep,
} from "./constants";
import {
  ETX_FONT_4X6, ETX_FONT_5X7, ETX_FONT_5X7_B, ETX_FONT_8X10, ETX_FONT_10X14_C,
} from "./etx_std_fonts";
import {
  getSimSdStorage, isLinkDemoRoute, resolveSimSoundUrl, simFetch,
} from "./demo_bridge";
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

function decodeBmp24ToCanvas(bytes: Uint8Array): { w: number; h: number; canvas: HTMLCanvasElement } | null {
  if (typeof document === "undefined" || bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dataOffset = dv.getUint32(10, true);
  const w = dv.getInt32(18, true);
  const rawH = dv.getInt32(22, true);
  const bpp = dv.getUint16(28, true);
  const comp = dv.getUint32(30, true);
  const topDown = rawH < 0;
  const h = Math.abs(rawH);
  if (w <= 0 || h <= 0 || w > 512 || h > 512 || bpp !== 24 || comp !== 0) return null;
  const stride = (w * 3 + 3) & ~3;
  if (dataOffset + stride * h > bytes.length) return null;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const ctx = cv.getContext("2d");
  if (!ctx) return null;
  const imgData = ctx.createImageData(w, h);
  const dst = imgData.data;
  for (let y = 0; y < h; y++) {
    const srcRow = dataOffset + (topDown ? y : h - 1 - y) * stride;
    const dstRow = y * w * 4;
    for (let x = 0; x < w; x++) {
      const si = srcRow + x * 3;
      const di = dstRow + x * 4;
      dst[di] = bytes[si + 2];
      dst[di + 1] = bytes[si + 1];
      dst[di + 2] = bytes[si];
      dst[di + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return { w, h, canvas: cv };
}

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
    this.monoBacklight = opts.monoBacklight || "boxer_lcd";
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

    // Virtual SlapRF-Link 1.1 multi-Wi-Fi & 2.4 GHz scanner state.
    // All simulated Wi-Fi options stay pre-saved (even on freshBoot / after Wipe device)
    // so simulator users can join any network in one click without guessing a password.
    this.bpWifiCatalog = [
      { ssid: "SlapRF-Field", rssi: 46, secured: true },
      { ssid: "WhoopNight-2G", rssi: 52, secured: true },
      { ssid: "ClubOpen-2.4G", rssi: 63, secured: false },
      { ssid: "HomeBench-WiFi", rssi: 74, secured: true },
    ];
    this.bpSavedNets = [
      { ssid: "SlapRF-Field", pass: "slaprf123" },
      { ssid: "WhoopNight-2G", pass: "whoop123" },
      { ssid: "ClubOpen-2.4G", pass: "" },
      { ssid: "HomeBench-WiFi", pass: "ancientchair899" },
    ];
    this.bpActiveSsid = this.linkOffline || this.freshBoot ? "" : "SlapRF-Field";
    this.bpTargetSsid = "";
    this.bpStagedManualSsid = "";
    this.bpApActive = false;
    this.bpApSsid = "SlapRF Link " + this.getBpMacSuffixHex();
    this.onApModeChanged = opts.onApModeChanged || null;
    this.onBackpackStateChanged = opts.onBackpackStateChanged || null;
    this.onRosterMaybeChanged = opts.onRosterMaybeChanged || null;
    this.onServerArmedChanged = opts.onServerArmedChanged || null;
    this.pendingArmTarget = null;
    this.hasServerArmedSync = false;
    this.bpWifiState = this.linkOffline || this.freshBoot ? 0 : 1; // 0=idle/joining, 1=connected, 2=ap_active, 3=auth_failed
    this.bpElrsUidSynced = Boolean(opts.elrsUidSynced);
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
    this.requestedPageId = 0x1c;
    this.requestedPageOffset = 0;
    this.cachedServerFrame = null;
    this.lastHttpOkMs = 0;
    this.httpInFlight = false;
    this.pollEpoch = 0;
    this.pendingActionPromise = Promise.resolve();
    this.lastSeenVtxSeq = -1;
    this.scriptLoaded = false;
    this.currentSource = "";
    this.lastHitboxSig = "";
    this.currentHitboxes = [];
    this.textLayer = [];
    this.textSeq = 0;

    this.rafPending = false;
    this.transitionUntilMs = 0;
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
      lastPageId: 0x10,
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
    this.binarySdFiles = new Map();

    // EdgeTX OS Home -> SYS -> Tools launcher state
    this.bootScreen = opts.bootToHome ? "home" : "app";
    this.modelName = opts.modelName || "DD OZR-5X";
    this.availableScripts = Array.isArray(opts.availableScripts) ? opts.availableScripts : [];
    this.pendingScriptName = opts.initialScriptName || "";
    this.pendingScriptSource = "";
    this.onScriptSelected = opts.onScriptSelected || null;
    this.osButtons = [];
    this.toolsSelIdx = 0;
    this.toolsMonoScroll = 0;
    this.toolsColorScrollRow = 0;
    this.toolsNotice = "";
    this.toolsNoticeTimer = null;
    this.exitedToOs = false;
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

  getBpMacSuffixHex() {
    const uHex = String(this.uidHex || "").replace(/[^0-9a-fA-F]/g, "");
    const suf = (uHex.length >= 4 ? uHex.slice(-4) : "B607").toUpperCase();
    return suf.padStart(4, "0");
  }

  getBpMdnsHost() {
    return `slaprf-link-${this.getBpMacSuffixHex().toLowerCase()}.local`;
  }

  setBackpackApMode(on) {
    this.bpApActive = Boolean(on);
    this.bpApSsid = "SlapRF Link " + this.getBpMacSuffixHex();
    if (this.bpApActive) {
      this.bpConnecting = false;
      this.bpWifiState = 2;
      this.cachedServerFrame = null;
      this.lastHttpOkMs = 0;
    } else {
      if (!this.linkOffline && !this.freshBoot && !this.bpActiveSsid) {
        this.bpActiveSsid = this.bpSavedNets[0]?.ssid || "SlapRF-Field";
      }
      this.bpWifiState = (this.linkOffline || !this.bpActiveSsid) ? 0 : 1;
    }
    if (typeof fetch === "function" && !isLinkDemoRoute()) {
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
    this.pendingArmTarget = null;
    this.hasServerArmedSync = false;
    this.bpApSsid = "SlapRF Link " + this.getBpMacSuffixHex();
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
    const dpr = isColor ? Math.max(rawDpr, Math.min(3, Math.round(this.minBackingScale || 0))) : 4;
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
    if ((fl & (FLAG_FORCE | PATTERN_SOLID)) !== 0) return 1;
    return 2;
  }

  monoFillRect(x, y, w, h, flags, skipTextTrack = false) {
    if (!this.monoFb) return;
    const fl = Number(flags) || 0;
    const mode = this.monoModeFromFlags(fl);
    // On EdgeTX 128x64 stdlcd, SOLID = 0xFF includes ROUND, shaving 1px off the 4 corners of drawFilledRectangle(..., SOLID);
    // FORCE sets only bit 0x02 (sharp corners).
    const round = (fl & PATTERN_SOLID) !== 0 && !skipTextTrack;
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
      const inset = round && (py === y0 || py === y1 - 1) ? 1 : 0;
      for (let px = x0 + inset; px < x1 - inset; px++) {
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
      this.monoFillRect(x0, y0, cw, 1, flags, true);
      if (ch > 1) this.monoFillRect(x0, y0 + ch - 1, cw, 1, flags, true);
      if (ch > 2) {
        this.monoFillRect(x0, y0 + 1, 1, ch - 2, flags, true);
        if (cw > 1) this.monoFillRect(x0 + cw - 1, y0 + 1, 1, ch - 2, flags, true);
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

  monoGetCharPattern(code: number, flags: number): { data: Uint8Array; off: number; width: number; height: number; lines: number; effFlags: number } {
    let fl = flags | 0;
    const sz = fl & FLAG_FONT_MASK;
    let c = code >= 32 && code <= 127 ? code : 63;
    let remapped = 0;
    if (sz === FLAG_DBLSIZE || (fl & FLAG_MONO_BOLD) !== 0) {
      if (c >= 44 && c <= 58) remapped = c - 44 + 1;       // ','..':'
      else if (c >= 65 && c <= 90) remapped = c - 65 + 16; // 'A'..'Z'
      else if (c >= 97 && c <= 122) remapped = c - 97 + 42;// 'a'..'z'
      else if (c === 95) remapped = 4;                     // '_'
      else if (c !== 32) fl &= ~FLAG_MONO_BOLD;            // fallback to standard 5x7 for non-bold glyphs
    }
    if (sz === FLAG_SMLSIZE) {
      return { data: ETX_FONT_4X6, off: (c - 32) * 5, width: 5, height: 6, lines: 1, effFlags: fl };
    }
    if (sz === FLAG_MIDSIZE) {
      return { data: ETX_FONT_8X10, off: (c - 32) * 16, width: 8, height: 12, lines: 2, effFlags: fl };
    }
    if (sz === FLAG_DBLSIZE || sz === FLAG_XXLSIZE) {
      return { data: ETX_FONT_10X14_C, off: remapped * 20, width: 10, height: 16, lines: 2, effFlags: fl };
    }
    if ((fl & FLAG_MONO_BOLD) !== 0) {
      return { data: ETX_FONT_5X7_B, off: remapped * 5, width: 5, height: 7, lines: 1, effFlags: fl };
    }
    return { data: ETX_FONT_5X7, off: (c - 32) * 5, width: 5, height: 7, lines: 1, effFlags: fl };
  }

  monoGetCharWidth(code: number, flags: number): number {
    const pat = this.monoGetCharPattern(code, flags);
    if ((pat.effFlags & FLAG_FIXEDWIDTH) !== 0) return pat.width;
    let result = 0;
    let p = pat.off;
    for (let i = 0; i < pat.width; i++) {
      for (let j = 0; j < pat.lines; j++) {
        if (pat.data[p + j] !== 0xff) {
          result += 1;
          break;
        }
      }
      p += pat.lines;
    }
    return result;
  }

  monoGetTextWidth(str: string, flags: number): number {
    let width = 0;
    for (let i = 0; i < str.length; i++) {
      width += this.monoGetCharWidth(str.charCodeAt(i), flags) + 1;
    }
    return width;
  }

  monoDrawText(x, y, text, flags) {
    if (!this.monoFb) return;
    const fl = Number(flags) || 0;
    const str = String(text ?? "");
    const origX = Math.round(x);
    let curX = origX;
    let textW = 0;
    if (str.length > 0) {
      textW = this.monoGetTextWidth(str, fl);
      if ((fl & FLAG_RIGHT) !== 0) curX -= textW;
      else if ((fl & FLAG_CENTER) !== 0) curX -= Math.floor(textW / 2);
    }
    const by = Math.round(y);
    const sz = fl & FLAG_FONT_MASK;
    const glyphH = sz === FLAG_SMLSIZE ? 6 : sz === FLAG_MIDSIZE ? 12 : (sz === FLAG_DBLSIZE || sz === FLAG_XXLSIZE) ? 16 : 7;
    const isInvers = (fl & FLAG_INVERS) !== 0;
    const isEraseOnly = !isInvers && (fl & FLAG_ERASE) !== 0;

    if (str.length > 0) {
      this.recordTextEntry(curX, by, Math.max(1, textW), glyphH, str, fl, isInvers);
    }

    const { width: lcdW } = this.getDimensions();
    let drawX = curX;
    for (let chIdx = 0; chIdx < str.length; chIdx++) {
      const code = str.charCodeAt(chIdx);
      if (code < 32) continue;
      const pat = this.monoGetCharPattern(code, fl);
      const inv = (pat.effFlags & FLAG_INVERS) !== 0;
      const fixedW = (pat.effFlags & FLAG_FIXEDWIDTH) !== 0;
      const isSml = (pat.effFlags & FLAG_FONT_MASK) === FLAG_SMLSIZE;
      let px = drawX;
      let nextPos = drawX - 1;
      let pOff = pat.off;

      // Exact port of EdgeTX radio/src/gui/common/stdlcd/lcd_common.cpp lcdPutPattern()
      for (let i = 0; i < pat.width + 2; i++) {
        if (px >= 0 && px < lcdW) {
          let b0 = 0, b1 = 0;
          if (i === 0) {
            if (px === 0 || !inv) {
              nextPos++;
              continue;
            } else {
              px--;
            }
          } else if (i <= pat.width) {
            b0 = pat.data[pOff++];
            if (pat.lines > 1) b1 = pat.data[pOff++];
            const skip = pat.lines > 1 ? (b0 === 0xff && b1 === 0xff) : (b0 === 0xff);
            if (skip) {
              if (fixedW) {
                b0 = 0;
                b1 = 0;
              } else {
                continue;
              }
            }
          } else {
            // Trailing 1px inter-character spacing column (i === pat.width + 1)
          }

          for (let j = -1; j <= pat.height; j++) {
            let plot = false;
            if (j < 0 || (j === pat.height && !isSml)) {
              plot = false;
              if (pat.height >= 12) continue;
              if (j < 0 && !inv) continue;
              if (by + j < 0) continue;
            } else {
              const byteVal = (j >> 3) === 0 ? b0 : b1;
              plot = (byteVal & (1 << (j & 7))) !== 0;
            }
            if (inv) plot = !plot;
            if (isEraseOnly) {
              if (plot) this.monoSetPixel(px, by + j, 0);
            } else if (inv) {
              this.monoSetPixel(px, by + j, plot ? 1 : 0);
            } else {
              if (plot) this.monoSetPixel(px, by + j, 1);
            }
          }
        } else if (i >= 1 && i <= pat.width) {
          const skip = pat.lines > 1
            ? (pat.data[pOff] === 0xff && pat.data[pOff + 1] === 0xff)
            : (pat.data[pOff] === 0xff);
          pOff += pat.lines;
          if (skip && !fixedW) continue;
        }
        px++;
        nextPos++;
      }
      drawX = nextPos;
    }

    let lastR = drawX;
    if (sz === FLAG_MIDSIZE) lastR += 1;
    if ((fl & FLAG_RIGHT) !== 0) {
      this.monoLastLeftPos = lastR - textW;
      this.monoLastRightPos = origX;
    } else {
      this.monoLastLeftPos = origX;
      this.monoLastRightPos = lastR;
    }
  }

  flushMonoFramebuffer() {
    if (!this.ctx || !this.monoFb) return;
    const { width, height, scale } = this.getDimensions();
    const pal = MONO_PALETTES[this.monoBacklight] || MONO_PALETTES.boxer_lcd;
    const cell = Math.max(1, Math.round(scale * this.dpr)); // 8x supersampled backing grid (1024x512 for 128x64) -> zero moire at any CSS width
    const inner = cell >= 4 ? cell - 1 : cell;
    const fullW = width * cell;
    const fullH = height * cell;

    this.ctx.fillStyle = pal.bg;
    this.ctx.fillRect(0, 0, fullW, fullH);

    // Subtle unlit FSTN matrix texture on background pixels
    if (cell >= 4 && pal.pixelOff) {
      this.ctx.fillStyle = pal.pixelOff;
      for (let py = 0; py < height; py++) {
        const yPx = py * cell;
        const rowOff = py * width;
        for (let px = 0; px < width; px++) {
          if (this.monoFb[rowOff + px] === 0) {
            this.ctx.fillRect(px * cell, yPx, inner, inner);
          }
        }
      }
    }

    // Fill active pixels edge-to-edge first so solid bars & glyph stems never alias into uneven plaid stripes,
    // then overlay a subtle low-alpha inter-pixel LCD seam.
    this.ctx.fillStyle = pal.fg;
    for (let py = 0; py < height; py++) {
      const yPx = py * cell;
      const rowOff = py * width;
      for (let px = 0; px < width; px++) {
        if (this.monoFb[rowOff + px] === 1) {
          this.ctx.fillRect(px * cell, yPx, cell, cell);
        }
      }
    }
    if (cell >= 6 && pal.seamOn) {
      this.ctx.fillStyle = pal.seamOn;
      for (let py = 0; py < height; py++) {
        const yPx = py * cell;
        const rowOff = py * width;
        for (let px = 0; px < width; px++) {
          if (this.monoFb[rowOff + px] === 1) {
            this.ctx.fillRect(px * cell + inner, yPx, 1, cell);
            this.ctx.fillRect(px * cell, yPx + inner, inner, 1);
          }
        }
      }
    }
  }

  // ---------------- Lifecycle & Execution ----------------

  getToolsCatalog() {
    const byName = new Map<string, { name: string; title: string; source: string }>();
    const defaults = [
      { name: "bf.lua", title: "Betaflight CMS", source: "" },
      { name: "crossfire.lua", title: "Crossfire Configure", source: "" },
      { name: "elrsV3.lua", title: "ExpressLRS", source: "" },
      { name: "Model Locator.lua", title: "Model Locator", source: "" },
      { name: "Spectrum.int", title: "Spectrum (int)", source: "" },
      { name: "Wizard Loader.lua", title: "Wizard Loader", source: "" },
    ];
    for (const d of defaults) {
      byName.set(d.name.toLowerCase(), { ...d });
    }
    if (Array.isArray(this.availableScripts) && this.availableScripts.length > 0) {
      for (const s of this.availableScripts) {
        if (!s || !s.name) continue;
        const rawTitle = String(s.title || s.label || s.name).trim();
        const title = s.name === "SlapRF.lua" && (!rawTitle || rawTitle === "SlapRF.lua") ? "SlapRF Link" : rawTitle;
        byName.set(String(s.name).toLowerCase(), {
          name: String(s.name),
          title,
          source: String(s.source || ""),
        });
      }
    } else if (this.pendingScriptSource || this.currentSource) {
      const fallbackName = this.pendingScriptName || "SlapRF.lua";
      byName.set(fallbackName.toLowerCase(), {
        name: fallbackName,
        title: fallbackName === "SlapRF.lua" ? "SlapRF Link" : fallbackName.replace(/\.lua$/i, ""),
        source: this.pendingScriptSource || this.currentSource,
      });
    }
    return Array.from(byName.values()).sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: "base" })
    );
  }

  pressSysKey() {
    // Real EdgeTX hardware behavior: pressing SYS while inside a running StandaloneLuaWindow / Tool app is a no-op.
    if (this.bootScreen === "app") {
      return;
    }
    if (this.bootScreen === "home") {
      playWebBeep(1240, 34, this.soundMuted);
      this.bootScreen = "tools";
      this.toolsSelIdx = 0;
      this.toolsMonoScroll = 0;
      this.toolsColorScrollRow = 0;
      this.toolsNotice = "";
      this.renderOsScreen();
      return;
    }
    // Already in SYS -> Tools: no-op
  }

  exitAppToTools() {
    playWebBeep(960, 28, this.soundMuted);
    this.stopTimers();
    if (this.L && this.fg) {
      try {
        this.fg.lua.lua_close(this.L);
      } catch (_) {}
    }
    this.L = null;
    this.scriptLoaded = false;
    this.eventQueue.length = 0;
    if (this.currentSource) {
      this.pendingScriptSource = this.currentSource;
    }
    this.bootScreen = "tools";
    const items = this.getToolsCatalog();
    let matchIdx = items.findIndex((it) => it.name === this.pendingScriptName);
    if (matchIdx < 0) {
      matchIdx = items.findIndex((it) => Boolean(it.source));
    }
    this.toolsSelIdx = matchIdx >= 0 ? matchIdx : 0;
    this.toolsNotice = "";
    this.renderOsScreen();
  }

  showToolsNotice(msg: string) {
    this.toolsNotice = msg;
    if (this.toolsNoticeTimer !== null) {
      clearTimeout(this.toolsNoticeTimer);
    }
    this.toolsNoticeTimer = window.setTimeout(() => {
      this.toolsNoticeTimer = null;
      this.toolsNotice = "";
      if (this.bootScreen === "tools") {
        this.renderOsScreen();
      }
    }, 1600);
    this.renderOsScreen();
  }

  launchToolFromMenu(item) {
    if (!item || !item.source) {
      playWebBeep(480, 70, this.soundMuted);
      if (item && item.title) {
        this.showToolsNotice(`${item.title}: not installed in sim`);
      }
      return;
    }
    if (this.toolsNoticeTimer !== null) {
      clearTimeout(this.toolsNoticeTimer);
      this.toolsNoticeTimer = null;
    }
    this.toolsNotice = "";
    playWebBeep(1380, 42, this.soundMuted);
    this.bootScreen = "app";
    this.pendingScriptName = item.name;
    this.pendingScriptSource = item.source;
    this.startPerfMs = this.nowMs();
    if (this.onScriptSelected) this.onScriptSelected(item);
    this.loadScript(item.source);
  }

  drawRoundedOsBox(ctx, x, y, w, h, r, fill, stroke, lineWidth = 1) {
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
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  drawEdgeTxTopCorner(ctx, h, showBackChevron) {
    // Authentic EdgeTX 2.10 angled top-left header button (#0C3F66 PRIMARY3 wedge)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(52, 0);
    ctx.lineTo(40, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = "#0C3F66";
    ctx.fill();

    ctx.strokeStyle = "#1974BA";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(52, 0);
    ctx.lineTo(40, h);
    ctx.stroke();

    const cy = h * 0.5;
    if (showBackChevron) {
      // Back chevron + subtle radio menu glyph
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(14, cy - 6);
      ctx.lineTo(8, cy);
      ctx.lineTo(14, cy + 6);
      ctx.stroke();

      this.drawRoundedOsBox(ctx, 19, cy - 7, 16, 14, 2.5, null, "#FFFFFF", 1.6);
      ctx.beginPath();
      ctx.moveTo(27, cy - 7);
      ctx.lineTo(27, cy - 11);
      ctx.stroke();
      ctx.fillStyle = "#FFDE00";
      ctx.beginPath();
      ctx.arc(23.5, cy + 1, 1.8, 0, Math.PI * 2);
      ctx.arc(30.5, cy + 1, 1.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // EdgeTX stylized wing / delta emblem
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.moveTo(11, cy + 7);
      ctx.lineTo(23, cy - 9);
      ctx.lineTo(27, cy - 9);
      ctx.lineTo(18, cy + 7);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#FFDE00";
      ctx.beginPath();
      ctx.moveTo(21, cy + 7);
      ctx.lineTo(29, cy - 5);
      ctx.lineTo(35, cy + 7);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawEdgeTxClockRight(ctx, barH) {
    ctx.save();
    ctx.fillStyle = "#CFE8F7";
    ctx.font = "600 10px Inter, system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.fillText("Dec 27", 471, Math.round(barH * 0.41));
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 13.5px Inter, system-ui, sans-serif";
    ctx.fillText("19:15", 471, Math.round(barH * 0.81));
    ctx.restore();
  }

  drawEdgeTxRadioTabIcon(ctx, idx, cx, cy, active) {
    ctx.save();
    ctx.strokeStyle = active ? "#FFFFFF" : "rgba(255, 255, 255, 0.78)";
    ctx.fillStyle = active ? "#FFFFFF" : "rgba(255, 255, 255, 0.78)";
    ctx.lineWidth = 1.75;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (idx === 0) {
      // 1. Tools (crossed wrench / screwdriver)
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy + 6);
      ctx.lineTo(cx + 3, cy - 3);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 5, cy - 5, 3.6, 0.4, Math.PI * 1.65);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy - 6);
      ctx.lineTo(cx + 6, cy + 6);
      ctx.stroke();
    } else if (idx === 1) {
      // 2. SD Card
      ctx.beginPath();
      ctx.moveTo(cx - 6, cy - 8);
      ctx.lineTo(cx + 2, cy - 8);
      ctx.lineTo(cx + 6, cy - 4);
      ctx.lineTo(cx + 6, cy + 8);
      ctx.lineTo(cx - 6, cy + 8);
      ctx.closePath();
      ctx.stroke();
      for (let p = -3; p <= 1; p += 2) {
        ctx.fillRect(cx + p - 0.6, cy - 6, 1.2, 3.5);
      }
    } else if (idx === 2) {
      // 3. Radio Setup (transmitter silhouette)
      this.drawRoundedOsBox(ctx, cx - 7, cy - 5, 14, 12, 2.2, null, ctx.strokeStyle, 1.6);
      ctx.beginPath();
      ctx.moveTo(cx, cy - 5);
      ctx.lineTo(cx, cy - 9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - 3.2, cy + 1, 1.7, 0, Math.PI * 2);
      ctx.arc(cx + 3.2, cy + 1, 1.7, 0, Math.PI * 2);
      ctx.fill();
    } else if (idx === 3) {
      // 4. Themes (2x2 color palette tiles)
      this.drawRoundedOsBox(ctx, cx - 7, cy - 7, 6, 6, 1.2, null, ctx.strokeStyle, 1.5);
      this.drawRoundedOsBox(ctx, cx + 1, cy - 7, 6, 6, 1.2, ctx.fillStyle, null);
      this.drawRoundedOsBox(ctx, cx - 7, cy + 1, 6, 6, 1.2, null, ctx.strokeStyle, 1.5);
      this.drawRoundedOsBox(ctx, cx + 1, cy + 1, 6, 6, 1.2, null, ctx.strokeStyle, 1.5);
    } else if (idx === 4) {
      // 5. Global Functions (sliders)
      for (const [ry, kx] of [[-5, -2], [0, 3], [5, -3]]) {
        ctx.beginPath();
        ctx.moveTo(cx - 7, cy + ry);
        ctx.lineTo(cx + 7, cy + ry);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(cx + kx, cy + ry, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (idx === 5) {
      // 6. Trainer (bidirectional link arrows)
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy - 3);
      ctx.lineTo(cx + 6, cy - 3);
      ctx.lineTo(cx + 3, cy - 6);
      ctx.moveTo(cx + 7, cy + 3);
      ctx.lineTo(cx - 6, cy + 3);
      ctx.lineTo(cx - 3, cy + 6);
      ctx.stroke();
    } else if (idx === 6) {
      // 7. Hardware (CPU / gear chip)
      this.drawRoundedOsBox(ctx, cx - 5, cy - 5, 10, 10, 1.8, null, ctx.strokeStyle, 1.6);
      for (const d of [-2.5, 2.5]) {
        ctx.beginPath();
        ctx.moveTo(cx + d, cy - 8); ctx.lineTo(cx + d, cy - 5);
        ctx.moveTo(cx + d, cy + 5); ctx.lineTo(cx + d, cy + 8);
        ctx.moveTo(cx - 8, cy + d); ctx.lineTo(cx - 5, cy + d);
        ctx.moveTo(cx + 5, cy + d); ctx.lineTo(cx + 8, cy + d);
        ctx.stroke();
      }
    } else {
      // 8. Version ('i' info circle)
      ctx.beginPath();
      ctx.arc(cx, cy, 7.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillRect(cx - 1, cy - 1, 2, 5.5);
      ctx.beginPath();
      ctx.arc(cx, cy - 4, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  renderColorOsScreen(hbs) {
    const ctx = this.ctx;
    if (!ctx) return;

    // Official EdgeTX 2.10 Default Theme backdrop (COLOR_THEME_SECONDARY3)
    ctx.fillStyle = "#E4EEF2";
    ctx.fillRect(0, 0, 480, 272);

    if (this.bootScreen === "home") {
      // ---- Top Bar (#125E99 COLOR_THEME_SECONDARY1, 40px tall) ----
      const barH = 40;
      ctx.fillStyle = "#125E99";
      ctx.fillRect(0, 0, 480, barH);
      this.drawEdgeTxTopCorner(ctx, barH, false);
      hbs.push({ index: 1, x: 0, y: 0, w: 52, h: barH, label: "SYS", target: "ETX_OPEN_TOOLS" });

      // Speaker volume widget
      ctx.strokeStyle = "#FFFFFF";
      ctx.fillStyle = "#FFFFFF";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(64, 17);
      ctx.lineTo(68, 17);
      ctx.lineTo(73, 13);
      ctx.lineTo(73, 27);
      ctx.lineTo(68, 23);
      ctx.lineTo(64, 23);
      ctx.closePath();
      ctx.fill();
      for (let a = 1; a <= 2; a++) {
        ctx.beginPath();
        ctx.arc(73, 20, a * 3.8, -0.65, 0.65);
        ctx.stroke();
      }

      // TX Battery widget + voltage
      this.drawRoundedOsBox(ctx, 98, 13, 28, 14, 2, "rgba(12, 63, 102, 0.45)", "#FFFFFF", 1.5);
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(126, 17, 2.2, 6);
      ctx.fillStyle = "#41C353";
      for (let c = 0; c < 4; c++) {
        ctx.fillRect(101 + c * 5.8, 15.5, 4.4, 9);
      }
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "700 12.5px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText("8.1V", 134, 20.5);
      this.recordTextEntry(134, 13, 34, 14, "8.1V", 0, false);

      // Internal RF / RSSI stepped bars widget
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(190, 27);
      ctx.lineTo(190, 14);
      ctx.moveTo(186, 15);
      ctx.lineTo(190, 19);
      ctx.lineTo(194, 15);
      ctx.stroke();
      for (let b = 0; b < 5; b++) {
        const bh = 4 + b * 2.6;
        ctx.fillStyle = !this.linkOffline || b < 3 ? "#FFFFFF" : "rgba(255, 255, 255, 0.32)";
        ctx.fillRect(198 + b * 4.5, 27 - bh, 3, bh);
      }

      this.drawEdgeTxClockRight(ctx, barH);

      // ---- EdgeTX Main View Sliders & Gimbal Trim Bars ----
      // Outer vertical LS & RS sliders
      for (const sx of [5, 472]) {
        ctx.fillStyle = "#B8CCD9";
        ctx.fillRect(sx, 54, 3, 162);
        ctx.fillStyle = "#125E99";
        ctx.fillRect(sx - 1, 134, 5, 2);
        this.drawRoundedOsBox(ctx, sx - 2, 130, 7, 10, 2, "#125E99", "#0C3F66", 1);
      }
      // Vertical Ele (left) & Thr (right) trims
      for (const tx of [16, 456]) {
        this.drawRoundedOsBox(ctx, tx, 52, 8, 166, 3, "#C6D8E4", "#A4BDCE", 1);
        ctx.fillStyle = "#7D9CB2";
        ctx.fillRect(tx + 1, 134.5, 6, 1);
        this.drawRoundedOsBox(ctx, tx - 2, 126, 12, 18, 3, "#125E99", "#0C3F66", 1);
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(tx + 1, 134.5, 6, 1.5);
      }
      // Horizontal Rud (bottom-left) & Ail (bottom-right) trims
      for (const hx of [34, 304]) {
        this.drawRoundedOsBox(ctx, hx, 254, 142, 8, 3, "#C6D8E4", "#A4BDCE", 1);
        const midX = hx + 71;
        ctx.fillStyle = "#7D9CB2";
        ctx.fillRect(midX - 0.5, 255, 1, 6);
        this.drawRoundedOsBox(ctx, midX - 9, 252, 18, 12, 3, "#125E99", "#0C3F66", 1);
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(midX - 0.75, 255, 1.5, 6);
      }
      // Center S1 / S2 pot tracks + main view page indicator dot
      for (const px of [192, 248]) {
        ctx.fillStyle = "#B8CCD9";
        ctx.fillRect(px, 256.5, 40, 3);
        this.drawRoundedOsBox(ctx, px + 16, 254, 8, 8, 2, "#125E99", null);
      }
      ctx.fillStyle = "#125E99";
      ctx.beginPath();
      ctx.arc(235, 245, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#A7C0D0";
      ctx.beginPath();
      ctx.arc(245, 245, 2.5, 0, Math.PI * 2);
      ctx.fill();

      // ---- Left Column: Model Header, Quad Graphic & 8-Switch Grid ----
      ctx.fillStyle = "#000000";
      ctx.font = "700 19px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(this.modelName, 38, 66);
      this.recordTextEntry(38, 49, 175, 20, this.modelName, 0, false);

      ctx.fillStyle = "#125E99";
      ctx.font = "700 11.5px Inter, system-ui, sans-serif";
      ctx.fillText("FM0: ACRO", 38, 82);
      this.recordTextEntry(38, 71, 90, 13, "FM0: ACRO", 0, false);

      // Model preview card (/IMAGES/whoop.png style)
      this.drawRoundedOsBox(ctx, 38, 90, 190, 84, 5, "rgba(255, 255, 255, 0.72)", "#BBD0DE", 1);
      const qx = 133;
      const qy = 132;
      ctx.save();
      ctx.strokeStyle = "#48657A";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(qx - 23, qy - 19); ctx.lineTo(qx + 23, qy + 19);
      ctx.moveTo(qx + 23, qy - 19); ctx.lineTo(qx - 23, qy + 19);
      ctx.stroke();
      for (const [dx, dy] of [[-24, -19], [24, -19], [-24, 19], [24, 19]]) {
        ctx.beginPath();
        ctx.arc(qx + dx, qy + dy, 15, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(18, 94, 153, 0.08)";
        ctx.fill();
        ctx.strokeStyle = "#125E99";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(qx + dx, qy + dy, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = "#0C3F66";
        ctx.fill();
      }
      this.drawRoundedOsBox(ctx, qx - 9, qy - 13, 18, 26, 6, "#125E99", "#0C3F66", 1.4);
      ctx.fillStyle = "#FFDE00";
      ctx.beginPath();
      ctx.moveTo(qx, qy - 9);
      ctx.lineTo(qx - 4, qy - 2);
      ctx.lineTo(qx + 4, qy - 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 8-Switch state matrix (SA..SH) reflecting live SF CH5 Arm state
      this.drawRoundedOsBox(ctx, 38, 180, 190, 56, 5, "rgba(255, 255, 255, 0.72)", "#BBD0DE", 1);
      const swStates = [
        { k: "SA", dir: "\u2191", hi: false },
        { k: "SB", dir: "-", hi: false },
        { k: "SC", dir: "\u2193", hi: false },
        { k: "SD", dir: "\u2191", hi: false },
        { k: "SE", dir: "\u2191", hi: false },
        { k: "SF", dir: this.ch5Armed ? "\u2193" : "\u2191", hi: Boolean(this.ch5Armed) },
        { k: "SG", dir: "-", hi: false },
        { k: "SH", dir: "\u2191", hi: false },
      ];
      swStates.forEach((sw, i) => {
        const col = i % 4;
        const row = Math.floor(i / 4);
        const sx = 45 + col * 45;
        const sy = 186 + row * 24;
        if (sw.hi) {
          this.drawRoundedOsBox(ctx, sx - 2, sy - 1, 40, 20, 3, "#125E99", null);
        }
        ctx.fillStyle = sw.hi ? "#FFDE00" : "#1D3647";
        ctx.font = "700 11.5px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(`${sw.k}${sw.dir}`, sx + 18, sy + 9);
      });

      // ---- Right Column: Authentic EdgeTX Timer 1, Timer 2 & Telemetry Widgets ----
      const drawTimerCard = (y, h, title, valStr, valFont) => {
        this.drawRoundedOsBox(ctx, 240, y, 202, h, 5, "#FFFFFF", "#BBD0DE", 1);
        ctx.save();
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(240, y, 202, 20, [5, 5, 0, 0]);
        } else {
          ctx.rect(240, y, 202, 20);
        }
        ctx.fillStyle = "#125E99";
        ctx.fill();
        ctx.restore();

        // Stopwatch glyph
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(252, y + 10.5, 5, 0, Math.PI * 2);
        ctx.moveTo(252, y + 10.5);
        ctx.lineTo(252, y + 7.5);
        ctx.moveTo(252, y + 10.5);
        ctx.lineTo(254.5, y + 10.5);
        ctx.stroke();

        ctx.fillStyle = "#FFFFFF";
        ctx.font = "700 11px Inter, system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(title, 262, y + 10.5);

        ctx.fillStyle = "#000000";
        ctx.font = valFont;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(valStr, 432, y + 20 + (h - 20) * 0.52);
      };

      drawTimerCard(50, 72, "TMR1  Flight", "00:00", "700 31px ui-monospace, SFMono-Regular, Menlo, monospace");
      drawTimerCard(130, 66, "TMR2  Session", "00:00", "700 26px ui-monospace, SFMono-Regular, Menlo, monospace");

      // Bottom-right ELRS Telemetry Widget
      this.drawRoundedOsBox(ctx, 240, 204, 202, 32, 5, "rgba(255, 255, 255, 0.78)", "#BBD0DE", 1);
      ctx.fillStyle = "#125E99";
      ctx.font = "700 10.5px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText("ELRS 250Hz", 250, 220);
      ctx.fillStyle = "#000000";
      ctx.font = "700 11.5px Inter, system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(this.ch5Armed ? "ARMED · 100%" : "RQly 100%", 432, 220);
      return;
    }

    // ---- EdgeTX 2.10 SYS -> Tools Screen (TabsGroupHeader + 3-Column ToolButton Grid) ----
    const hdrH = 44;
    ctx.fillStyle = "#125E99";
    ctx.fillRect(0, 0, 480, hdrH);
    this.drawEdgeTxTopCorner(ctx, hdrH, true);
    hbs.push({ index: 1, x: 0, y: 0, w: 52, h: hdrH, label: "BACK", target: "ETX_TOOLS_BACK" });

    // 8 Radio Menu Icon Tabs (Tools active at tab 0 with #FFDE00 underline)
    const tabStart = 54;
    const tabW = 42;
    for (let t = 0; t < 8; t++) {
      const tx = tabStart + t * tabW;
      const isAct = t === 0;
      if (isAct) {
        ctx.fillStyle = "#1A70B5";
        ctx.fillRect(tx, 0, tabW, hdrH);
        ctx.fillStyle = "#FFDE00";
        ctx.fillRect(tx, hdrH - 3, tabW, 3);
      }
      this.drawEdgeTxRadioTabIcon(ctx, t, tx + tabW * 0.5, hdrH * 0.5 - 1, isAct);
    }

    this.drawEdgeTxClockRight(ctx, hdrH);

    // Sub-header title strip ("Tools")
    ctx.fillStyle = "#D5E3EC";
    ctx.fillRect(0, hdrH, 480, 24);
    ctx.fillStyle = "#BCCFDB";
    ctx.fillRect(0, hdrH + 23, 480, 1);
    ctx.fillStyle = "#000000";
    ctx.font = "700 13px Inter, system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText("Tools", 12, hdrH + 12);
    this.recordTextEntry(12, hdrH + 4, 48, 16, "Tools", 0, false);

    if (this.toolsNotice) {
      ctx.fillStyle = "#0C3F66";
      ctx.font = "600 11.5px Inter, system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(this.toolsNotice, 468, hdrH + 12);
    }

    // 3-Column ToolButton Grid (radio/src/gui/colorlcd/radio_tools.cpp)
    const items = this.getToolsCatalog();
    if (this.toolsSelIdx >= items.length) this.toolsSelIdx = 0;
    if (this.toolsSelIdx < 0) this.toolsSelIdx = 0;

    const cols = 3;
    const visRows = 3;
    const selRow = Math.floor(this.toolsSelIdx / cols);
    const totalRows = Math.max(1, Math.ceil(items.length / cols));
    if (selRow < this.toolsColorScrollRow) this.toolsColorScrollRow = selRow;
    if (selRow >= this.toolsColorScrollRow + visRows) this.toolsColorScrollRow = selRow - visRows + 1;
    this.toolsColorScrollRow = Math.max(0, Math.min(this.toolsColorScrollRow, Math.max(0, totalRows - visRows)));

    const padX = 10;
    const gapX = 11;
    const colW = 146; // 10 + 146 + 11 + 146 + 11 + 146 = 470
    const startY = 77;
    const rowH = 54;
    const gapY = 10;

    for (let r = 0; r < visRows; r++) {
      const absRow = this.toolsColorScrollRow + r;
      for (let c = 0; c < cols; c++) {
        const idx = absRow * cols + c;
        if (idx >= items.length) break;
        const item = items[idx];
        const bx = padX + c * (colW + gapX);
        const by = startY + r * (rowH + gapY);
        const sel = idx === this.toolsSelIdx;

        // Subtle button drop shadow
        this.drawRoundedOsBox(ctx, bx, by + 1.5, colW, rowH, 6, "rgba(12, 63, 102, 0.10)", null);
        // ToolButton card (#FFFFFF unfocused vs #14A1E5 COLOR_THEME_FOCUS focused)
        this.drawRoundedOsBox(
          ctx,
          bx,
          by,
          colW,
          rowH,
          6,
          sel ? "#14A1E5" : "#FFFFFF",
          sel ? "#0C3F66" : "#BDCDDA",
          sel ? 2 : 1.25
        );

        ctx.fillStyle = sel ? "#FFFFFF" : "#000000";
        ctx.font = `${sel ? "700" : "500"} 13.5px Inter, system-ui, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        // Wrap onto 2 centered lines if wider than button interior
        const maxTextW = colW - 16;
        const fullW = ctx.measureText(item.title).width;
        if (fullW <= maxTextW || !item.title.includes(" ")) {
          ctx.fillText(item.title, bx + colW * 0.5, by + rowH * 0.5);
        } else {
          const words = item.title.split(/\s+/);
          let line1 = words[0];
          let splitAt = 1;
          for (let wIdx = 1; wIdx < words.length; wIdx++) {
            const cand = `${line1} ${words[wIdx]}`;
            if (ctx.measureText(cand).width <= maxTextW) {
              line1 = cand;
              splitAt = wIdx + 1;
            } else {
              break;
            }
          }
          const line2 = words.slice(splitAt).join(" ");
          if (line2) {
            ctx.fillText(line1, bx + colW * 0.5, by + rowH * 0.5 - 8.5);
            ctx.fillText(line2, bx + colW * 0.5, by + rowH * 0.5 + 8.5);
          } else {
            ctx.fillText(line1, bx + colW * 0.5, by + rowH * 0.5);
          }
        }

        this.recordTextEntry(bx + 6, by + 18, colW - 12, 18, item.title, 0, sel);
        hbs.push({
          index: idx + 2,
          x: bx,
          y: by,
          w: colW,
          h: rowH,
          label: item.title,
          target: `TOOL_${item.name}`,
          toolIdx: idx,
          item,
        });
      }
    }

    // Right scrollbar if > 9 tools
    if (totalRows > visRows) {
      const trackY = startY;
      const trackH = visRows * rowH + (visRows - 1) * gapY;
      this.drawRoundedOsBox(ctx, 474, trackY, 3, trackH, 1.5, "#C5D6E2", null);
      const th = Math.max(18, Math.round((trackH * visRows) / totalRows));
      const ty = trackY + Math.round(((trackH - th) * this.toolsColorScrollRow) / (totalRows - visRows));
      this.drawRoundedOsBox(ctx, 474, ty, 3, th, 1.5, "#125E99", null);
    }
  }

  renderMonoOsScreen() {
    const { width } = this.getDimensions();
    if (!this.monoFb) {
      this.monoFb = new Uint8Array(width * 64);
    }
    this.monoFb.fill(0);

    if (this.bootScreen === "home") {
      // ---- EdgeTX 128x64 / 212x64 Main View (radio/src/gui/128x64/view_main.cpp) ----
      this.monoDrawText(10, 1, this.modelName, FLAG_MONO_BOLD);

      // TX Battery outline + fill + voltage + stepped RSSI antenna bars
      const bx = width - 42;
      this.monoDrawRect(bx, 1, 14, 7, FLAG_FORCE, 1);
      this.monoFillRect(bx + 14, 3, 1, 3, FLAG_FORCE, true);
      this.monoFillRect(bx + 2, 3, 9, 3, FLAG_FORCE, true);
      this.monoDrawText(bx + 17, 2, "8.1V", FLAG_SMLSIZE);
      for (let b = 0; b < 4; b++) {
        const bh = 2 + b * 2;
        if (!this.linkOffline || b < 2) {
          this.monoFillRect(width - 9 + b * 2, 8 - bh, 1, bh, FLAG_FORCE, true);
        }
      }
      this.monoDrawLine(10, 9, width - 11, 9, PATTERN_DOTTED, FLAG_FORCE);

      // Vertical Ele (left) & Thr (right) gimbal trim bars
      for (const vx of [3, width - 4]) {
        this.monoDrawLine(vx, 12, vx, 53, PATTERN_SOLID, FLAG_FORCE);
        this.monoDrawLine(vx - 2, 32, vx + 2, 32, PATTERN_SOLID, FLAG_FORCE);
        this.monoFillRect(vx - 2, 31, 5, 3, FLAG_FORCE, true);
        this.monoSetPixel(vx, 32, 0);
      }

      // Horizontal Rud (bottom-left) & Ail (bottom-right) gimbal trim bars + bottom clock
      const hSpan = Math.min(44, Math.floor((width - 48) / 2));
      for (const hx of [10, width - 10 - hSpan]) {
        const midX = hx + Math.floor(hSpan / 2);
        this.monoDrawLine(hx, 60, hx + hSpan, 60, PATTERN_SOLID, FLAG_FORCE);
        this.monoDrawLine(midX, 58, midX, 62, PATTERN_SOLID, FLAG_FORCE);
        this.monoFillRect(midX - 1, 58, 3, 5, FLAG_FORCE, true);
        this.monoSetPixel(midX, 60, 0);
      }
      this.monoDrawText(Math.floor(width / 2), 57, "19:15", FLAG_SMLSIZE | FLAG_CENTER);

      // Switch state rows (SA..SF) + Flight Mode
      this.monoDrawText(11, 13, "SA^", FLAG_SMLSIZE);
      this.monoDrawText(30, 13, "SB-", FLAG_SMLSIZE);
      this.monoDrawText(49, 13, "SCv", FLAG_SMLSIZE);
      this.monoDrawText(11, 22, "SD^", FLAG_SMLSIZE);
      this.monoDrawText(30, 22, "SE^", FLAG_SMLSIZE);
      this.monoDrawText(49, 22, this.ch5Armed ? "SFv" : "SF^", FLAG_SMLSIZE | (this.ch5Armed ? FLAG_INVERS : 0));

      this.monoDrawText(11, 33, "FM0 ACRO", FLAG_SMLSIZE);
      this.monoDrawText(11, 43, "ELRS 250Hz", FLAG_SMLSIZE);

      // Right Timer 1 (authentic 10x14 DBLSIZE digits) + Timer 2
      this.monoDrawText(width - 11, 12, "TMR1", FLAG_SMLSIZE | FLAG_RIGHT);
      this.monoDrawText(width - 10, 20, "00:00", FLAG_DBLSIZE | FLAG_RIGHT);
      this.monoDrawText(width - 11, 43, "TMR2 00:00", FLAG_SMLSIZE | FLAG_RIGHT);

      this.flushMonoFramebuffer();
      return;
    }

    // ---- EdgeTX 128x64 / 212x64 SYS -> TOOLS Menu (radio/src/gui/128x64/menu_radio_tools.cpp) ----
    const items = this.getToolsCatalog();
    if (this.toolsSelIdx >= items.length) this.toolsSelIdx = 0;
    if (this.toolsSelIdx < 0) this.toolsSelIdx = 0;

    // 9px inverted top header bar: TOOLS on left, 1/7 on right
    this.monoFillRect(0, 0, width, 9, FLAG_FORCE, true);
    if (this.toolsNotice) {
      this.monoDrawText(2, 2, this.toolsNotice.slice(0, Math.floor((width - 4) / 5)), FLAG_SMLSIZE | FLAG_INVERS);
    } else {
      this.monoDrawText(1, 1, "TOOLS", FLAG_INVERS);
      this.monoDrawText(width - 2, 2, "1/7", FLAG_SMLSIZE | FLAG_INVERS | FLAG_RIGHT);
    }

    const visRows = 6;
    if (this.toolsSelIdx < this.toolsMonoScroll) {
      this.toolsMonoScroll = this.toolsSelIdx;
    } else if (this.toolsSelIdx >= this.toolsMonoScroll + visRows) {
      this.toolsMonoScroll = this.toolsSelIdx - visRows + 1;
    }
    const maxScroll = Math.max(0, items.length - visRows);
    this.toolsMonoScroll = Math.max(0, Math.min(this.toolsMonoScroll, maxScroll));

    const rowRightPad = items.length > visRows ? 5 : 1;
    for (let r = 0; r < Math.min(visRows, items.length); r++) {
      const idx = this.toolsMonoScroll + r;
      const item = items[idx];
      if (!item) break;
      const ry = 10 + r * 9;
      const sel = idx === this.toolsSelIdx;
      if (sel) {
        this.monoFillRect(0, ry, width - rowRightPad, 9, FLAG_FORCE, true);
      }
      this.monoDrawText(2, ry + 1, item.title, sel ? FLAG_INVERS : 0);
    }

    // Right-edge dotted EdgeTX scrollbar
    if (items.length > visRows) {
      const sbX = width - 2;
      this.monoDrawLine(sbX, 10, sbX, 62, PATTERN_DOTTED, FLAG_FORCE);
      const trackH = 53;
      const th = Math.max(7, Math.floor((trackH * visRows) / items.length));
      const ty = 10 + Math.floor(((trackH - th) * this.toolsMonoScroll) / maxScroll);
      this.monoFillRect(sbX - 1, ty, 2, th, FLAG_FORCE, true);
    }

    this.flushMonoFramebuffer();
  }

  renderOsScreen() {
    if (!this.ctx || !this.canvas) return;
    this.textLayer = [];
    this.textSeq = 0;
    const { isColor } = this.getDimensions();
    const hbs = [];
    if (isColor) {
      this.ctx.save();
      this.renderColorOsScreen(hbs);
      this.ctx.restore();
    } else {
      this.renderMonoOsScreen();
    }
    this.osButtons = hbs;
    this.currentHitboxes = hbs;
    const sig = hbs.map((b) => `${b.target}:${b.x},${b.y}`).join("|") + `@${this.bootScreen}:${this.toolsSelIdx}:${isColor ? "c" : "m"}`;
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
            } else if (b.target === "ETX_TOOLS_BACK") {
              playWebBeep(960, 28, this.soundMuted);
              this.bootScreen = "home";
              this.renderOsScreen();
            } else if (b.item) {
              this.toolsSelIdx = typeof b.toolIdx === "number" ? b.toolIdx : 0;
              this.renderOsScreen();
              this.launchToolFromMenu(b.item);
            }
            return;
          }
        }
      } else if (this.bootScreen === "tools") {
        const items = this.getToolsCatalog();
        const n = items.length;
        if (event === EDGETX_EVENTS.VIRTUAL_NEXT && n > 0) {
          this.toolsSelIdx = (this.toolsSelIdx + 1) % n;
          playWebBeep(1100, 18, this.soundMuted);
          this.renderOsScreen();
        } else if (event === EDGETX_EVENTS.VIRTUAL_PREV && n > 0) {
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
    if (this.toolsNoticeTimer !== null) { clearTimeout(this.toolsNoticeTimer); this.toolsNoticeTimer = null; }
  }

  dispose() {
    this.stopTimers();
    if (this.L && this.fg) {
      try { this.fg.lua.lua_close(this.L); } catch (_) {}
    }
    this.L = null;
  }

  suspendRenderFor(ms: number) {
    const dur = Math.max(0, Number(ms) || 0);
    if (dur <= 0) return;
    this.transitionUntilMs = this.nowMs() + dur;
    window.setTimeout(() => {
      if (this.nowMs() >= this.transitionUntilMs) {
        this.transitionUntilMs = 0;
        this.scheduleImmediateStep();
      }
    }, dur + 16);
  }

  stepFrame() {
    if (!this.scriptLoaded || !this.L || !this.fg || this.paused) return;
    if (this.transitionUntilMs > 0 && this.nowMs() < this.transitionUntilMs && this.eventQueue.length === 0) return;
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
      if (this.exitedToOs) {
        this.exitedToOs = false;
        this.exitAppToTools();
        return;
      }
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
    this.cachedServerFrame = null;
    this.lastHttpOkMs = 0;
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
      if (this.onBackpackStateChanged) {
        this.onBackpackStateChanged({
          wifiConnected: true,
          elrsUidSynced: Boolean(this.bpElrsUidSynced),
          uidHex: String(this.uidHex || ""),
        });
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
    const pkt = new Uint8Array(47);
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
    const suf = this.getBpMacSuffixHex();
    pkt[44] = parseInt(suf.slice(0, 2), 16) & 0xff;
    pkt[45] = parseInt(suf.slice(2, 4), 16) & 0xff;
    pkt[46] = 0xa5;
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
      } else if (arg0 === 2) {
        this.bpSavedView = false;
        if (!this.bpApActive && this.bpWifiState !== 1 && !this.bpConnecting && !this.linkOffline) {
          this.bpScanning = true;
          this.enqueueLocalLinkPacket();
          if (this.bpScanTimer) clearTimeout(this.bpScanTimer);
          this.bpScanTimer = setTimeout(() => {
            this.bpScanning = false;
            const match = this.bpWifiCatalog.find((c) => this.bpSavedNets.some((s) => s.ssid === c.ssid));
            if (match && !this.bpApActive && this.bpWifiState !== 1 && !this.linkOffline) {
              const sv = this.bpSavedNets.find((s) => s.ssid === match.ssid);
              this.simulateBackpackWifiConnect(match.ssid, sv ? sv.pass || "" : "", Boolean(match.secured), false);
            } else {
              this.enqueueLocalLinkPacket();
            }
          }, 450);
        } else {
          this.enqueueLocalLinkPacket();
        }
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
      if (!this.bpSimRequireAuth) {
        this.bpServerAuthRequired = false;
      }
      this.pollEpoch = (this.pollEpoch || 0) + 1;
      this.cachedServerFrame = null;
      this.lastHttpOkMs = 0;
      this.enqueueLocalLinkPacket();
      if (!this.linkOffline) {
        void this.pollBackendFrame(true);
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
      // CMD_BP_SET_PHRASE: arg0=1 sets raw 12-char hex UID (from ELRS 4.1 MSP 0x7A/0x7B), arg0=0 hashes binding phrase via MD5
      this.bpAckSeq = seq;
      const phrase = this.extractAsciiFromPayload(payload, 6).trim();
      if (arg0 === 1 && /^[0-9a-fA-F]{12}$/.test(phrase)) {
        const b0 = (parseInt(phrase.slice(0, 2), 16) & 0xfe).toString(16).padStart(2, "0").toUpperCase();
        this.uidHex = b0 + phrase.slice(2, 12).toUpperCase();
        this.bpElrsUidSynced = true;
        this.cachedServerFrame = null;
      } else if (arg0 !== 1 && phrase) {
        this.uidHex = deriveElrsUidHex(phrase);
        this.bpElrsUidSynced = true;
        this.cachedServerFrame = null;
      }
      this.enqueueLocalLinkPacket();
      if (this.onBackpackStateChanged) {
        this.onBackpackStateChanged({
          wifiConnected: this.bpWifiState === 1,
          elrsUidSynced: Boolean(this.bpElrsUidSynced),
          uidHex: String(this.uidHex || ""),
          phrase: arg0 !== 1 && phrase ? phrase : undefined,
        });
      }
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
    if (cmd === 0x0e) {
      // CMD_BP_START_AP: start SoftAP hotspot mode directly from SlapRF Link Lua
      this.bpAckSeq = seq;
      this.setBackpackApMode(true);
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
    // Emulate ExpressLRS 4.1+ official passive UID query (CRSF_FRAMETYPE_MSP_REQ 0x7A -> MSP_ELRS_RXTX_CONFIG 0x2D subcmd 0x00)
    if (cmdType === 0x7a && bytes.length >= 6 && bytes[0] === 0xee && bytes[4] === 0x2d && bytes[5] === 0x00) {
      if (this.simElrs4UidHex && /^[0-9a-fA-F]{12}$/.test(this.simElrs4UidHex)) {
        const u = [];
        for (let i = 0; i < 6; i++) u.push(parseInt(this.simElrs4UidHex.slice(i * 2, i * 2 + 2), 16));
        u[0] &= 0xfe;
        let mspCrc = 7 ^ 0x2d ^ 0x00;
        for (let i = 0; i < 6; i++) mspCrc ^= u[i];
        this.crsfRxQueue.push({ cmd: 0x7b, data: [0xea, 0xee, 0x30, 7, 0x2d, 0x00, ...u, mspCrc] });
        this.scheduleImmediateStep();
      }
      return true;
    }
    // Emulate Main ELRS TX (0xEE) CRSF parameter discovery + Bind trigger for SYNC FROM RADIO
    if (cmdType === 0x2c && bytes.length >= 4 && bytes[0] === 0xee) {
      const fieldId = bytes[2];
      if (fieldId === 14) {
        this.crsfRxQueue.push({ cmd: 0x2b, data: [0xea, 0xee, 14, 0, 0, 13, 66, 105, 110, 100, 0] });
        this.scheduleImmediateStep();
      }
      return true;
    }
    if (cmdType === 0x2d && bytes.length >= 4 && bytes[0] === 0xee) {
      if (bytes[2] === 14 && bytes[3] === 0x01) {
        // Simulated Main ELRS TX pushes MSP_ELRS_BIND (0x0009) to backpack -> marks ELRS UID synced!
        this.bpElrsUidSynced = true;
        this.cachedServerFrame = null;
        this.enqueueLocalLinkPacket();
        if (this.onBackpackStateChanged) {
          this.onBackpackStateChanged({
            wifiConnected: this.bpWifiState === 1,
            elrsUidSynced: true,
            uidHex: String(this.uidHex || ""),
          });
        }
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
      if (this.linkOffline || this.bpApActive || this.bpWifiState !== 1 || this.bpServerAuthRequired) {
        this.enqueueLocalLinkPacket();
      } else if (pageChanged) {
        void this.pollBackendFrame();
      } else if (this.cachedServerFrame && this.nowMs() - this.lastHttpOkMs < 1800) {
        this.enqueueCrsfDownlinkFromBFF(this.cachedServerFrame);
      } else {
        this.enqueueLocalLinkPacket();
        void this.pollBackendFrame();
      }
      return true;
    }

    if (!this.linkOffline && !this.bpApActive && this.bpWifiState === 1) {
      const prev = this.pendingActionPromise || Promise.resolve();
      const next = prev.catch(() => {}).then(() => this.postActionFrame(payload));
      this.pendingActionPromise = next;
    }
    return true;
  }

  buildHeaders(extra) {
    const h = Object.assign({}, extra || {});
    h["X-SlapRF-Client"] = "edgetx-sim-" + String(this.slotId || "A");
    if (this.uidHex) h["X-SlapRF-UID"] = this.uidHex;
    h["X-SlapRF-Host"] = this.getBpMdnsHost();
    if (this.bpAuthB64) h["Authorization"] = `Basic ${this.bpAuthB64}`;
    if (this.bpManualHost) {
      h["X-EdgeTX-Target"] = `http://${this.bpManualHost}:${this.bpServerPort}`;
    } else {
      const tgt = this.getTargetHeader ? this.getTargetHeader() : "";
      if (tgt) h["X-EdgeTX-Target"] = tgt;
    }
    return h;
  }

  applyServerArmedHeader(resp) {
    if (!resp || !resp.headers || typeof resp.headers.get !== "function") return;
    const armHdr = resp.headers.get("X-SlapRF-Armed");
    if (armHdr !== "0" && armHdr !== "1") return;
    this.hasServerArmedSync = true;
    const srvArmed = armHdr === "1";
    if (this.pendingArmTarget !== null) {
      if (srvArmed === this.pendingArmTarget) {
        this.pendingArmTarget = null;
      } else {
        return;
      }
    }
    if (this.ch5Armed !== srvArmed) {
      this.ch5Armed = srvArmed;
      if (this.onServerArmedChanged) {
        this.onServerArmedChanged(srvArmed);
      }
      this.scheduleImmediateStep();
    }
  }

  setCh5Armed(armed, sendBackend = true) {
    const next = Boolean(armed);
    this.ch5Armed = next;
    if (sendBackend && !this.linkOffline && !this.bpApActive && this.bpWifiState === 1) {
      this.pendingArmTarget = next;
      const seq = ((this.stats.framesTx || 0) % 250) + 1;
      const pkt = new Uint8Array([0x53, 0x12, seq, 0x4c, next ? 1 : 0, 0]);
      const prev = this.pendingActionPromise || Promise.resolve();
      this.pendingActionPromise = prev
        .catch(() => {})
        .then(() => this.postActionFrame(pkt))
        .finally(() => {
          if (this.pendingArmTarget === next) {
            this.pendingArmTarget = null;
          }
        });
    }
    this.scheduleImmediateStep();
  }

  async pollBackendFrame(force = false) {
    if ((!force && this.httpInFlight) || this.linkOffline || this.bpApActive || this.bpWifiState !== 1) return;
    if (this.bpSimRequireAuth && !this.bpAuthB64) {
      this.bpServerAuthRequired = true;
      this.enqueueLocalLinkPacket();
      return;
    }
    const epoch = (this.pollEpoch = (this.pollEpoch || 0) + 1);
    this.httpInFlight = true;
    try {
      const q = `p=0x${this.requestedPageId.toString(16)}&o=${this.requestedPageOffset}`;
      const resp = await simFetch(`/v1/radio/frame?${q}`, {
        method: "GET",
        headers: this.buildHeaders({ Accept: "application/octet-stream" }),
        cache: "no-store",
      });
      if (epoch !== this.pollEpoch) return;
      if (resp.status === 401) {
        this.bpServerAuthRequired = true;
        this.bpAuthB64 = "";
        this.cachedServerFrame = null;
        this.lastHttpOkMs = 0;
        this.enqueueLocalLinkPacket();
      } else if (resp.ok) {
        this.bpServerAuthRequired = false;
        this.applyServerArmedHeader(resp);
        const buf = new Uint8Array(await resp.arrayBuffer());
        if (epoch !== this.pollEpoch) return;
        this.enqueueCrsfDownlinkFromBFF(buf);
      } else {
        this.bpServerAuthRequired = false;
        this.cachedServerFrame = null;
        this.lastHttpOkMs = 0;
        this.enqueueLocalLinkPacket();
      }
    } catch (_) {
    } finally {
      if (epoch === this.pollEpoch) {
        this.httpInFlight = false;
      }
    }
  }

  async postActionFrame(payload) {
    if (this.linkOffline || this.bpApActive || this.bpWifiState !== 1) return;
    if (this.bpSimRequireAuth && !this.bpAuthB64) {
      this.bpServerAuthRequired = true;
      this.enqueueLocalLinkPacket();
      return;
    }
    try {
      const q = `p=0x${this.requestedPageId.toString(16)}&o=${this.requestedPageOffset}`;
      const resp = await simFetch(`/v1/radio:frame?${q}`, {
        method: "POST",
        headers: this.buildHeaders({
          "Content-Type": "application/octet-stream",
          Accept: "application/octet-stream",
        }),
        body: payload,
        cache: "no-store",
      });
      if (resp.status === 401) {
        this.bpServerAuthRequired = true;
        this.bpAuthB64 = "";
        this.cachedServerFrame = null;
        this.lastHttpOkMs = 0;
        this.enqueueLocalLinkPacket();
      } else if (resp.ok) {
        this.bpServerAuthRequired = false;
        this.applyServerArmedHeader(resp);
        const buf = new Uint8Array(await resp.arrayBuffer());
        if (buf.length >= 2 && buf[0] === 0x53 && buf[1] >= 0x11 && buf[1] <= 0x1c && this.requestedPageId !== buf[1]) {
          this.requestedPageId = buf[1];
          this.requestedPageOffset = 0;
        }
        this.enqueueCrsfDownlinkFromBFF(buf);
        const sentCmd = payload && payload.length >= 4 ? payload[3] : 0;
        if ((sentCmd === 0x40 || sentCmd === 0x41 || sentCmd === 0x4a) && this.onRosterMaybeChanged) {
          this.onRosterMaybeChanged();
        }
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
        if (!entry && this.binarySdFiles && this.binarySdFiles.has(p)) {
          const decoded = decodeBmp24ToCanvas(this.binarySdFiles.get(p));
          if (decoded) {
            const id = this.bitmapById.length;
            entry = { id, path: p, w: decoded.w, h: decoded.h, density: 1, img: decoded.canvas, ready: true };
            this.bitmapByPath.set(p, entry);
            this.bitmapById.push(entry);
          }
        }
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
        const prevSmooth = this.ctx.imageSmoothingEnabled;
        if (sc > 1 && Math.abs(sc - Math.round(sc)) < 0.01) {
          this.ctx.imageSmoothingEnabled = false;
        }
        this.ctx.drawImage(entry.img, bx, by, bw, bh);
        this.ctx.imageSmoothingEnabled = prevSmooth;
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
        if (this.soundMuted || typeof window === "undefined") return;
        const n = Math.round(Number(val) || 0);
        const w = window as unknown as {
          __slaprfNumQ?: number[];
          __slaprfNumT?: number;
          __slaprfAfterNum?: string[];
          __slaprfRadioAudioChain?: Promise<void>;
          __slaprfSpokenLapCount?: number;
          __SLAPRF_EDGETX_PIP_CONFIG?: unknown;
        };
        if (!w.__slaprfNumQ) w.__slaprfNumQ = [];
        w.__slaprfNumQ.push(n);
        if (w.__slaprfNumT) window.clearTimeout(w.__slaprfNumT);
        w.__slaprfNumT = window.setTimeout(() => {
          const nums = (w.__slaprfNumQ || []).slice();
          const followFiles = (w.__slaprfAfterNum || []).slice();
          w.__slaprfNumQ = [];
          w.__slaprfAfterNum = [];
          w.__slaprfNumT = 0;
          if (nums.length === 0) return;
          const ones = [
            "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
            "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
          ];
          const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
          const toWords = (v: number): string => {
            if (v >= 0 && v < 20) return ones[v];
            if (v >= 20 && v < 100) {
              const t = Math.floor(v / 10);
              const r = v % 10;
              return r > 0 ? `${tens[t]}-${ones[r]}` : tens[t];
            }
            return String(v);
          };
          const spokenWords = nums.map(toWords).join(" ");
          const pipCfg = w.__SLAPRF_EDGETX_PIP_CONFIG as { speakLapCallouts?: boolean } | undefined;
          if (pipCfg) {
            if (!pipCfg.speakLapCallouts) return;
            const ttsUrl = `/__edgetx_sim/tts.wav?text=${encodeURIComponent(spokenWords + ".")}`;
            w.__slaprfRadioAudioChain = (w.__slaprfRadioAudioChain || Promise.resolve())
              .catch(() => {})
              .then(async () => {
                await playWebAudioUrl(ttsUrl, this.soundMuted);
                w.__slaprfSpokenLapCount = (w.__slaprfSpokenLapCount || 0) + 1;
                for (const fn of followFiles) {
                  await playWebAudioUrl(resolveSimSoundUrl(fn), this.soundMuted);
                }
              });
            return;
          }
          if (!("speechSynthesis" in window)) return;
          try {
            window.speechSynthesis.cancel();
            const utt = new SpeechSynthesisUtterance(spokenWords);
            utt.rate = 1.18;
            if (followFiles.length > 0) {
              utt.onend = () => {
                w.__slaprfRadioAudioChain = (w.__slaprfRadioAudioChain || Promise.resolve())
                  .catch(() => {})
                  .then(async () => {
                    for (const fn of followFiles) {
                      await playWebAudioUrl(resolveSimSoundUrl(fn), this.soundMuted);
                    }
                  });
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
        if (m) {
          const w = window as unknown as {
            __slaprfNumT?: number;
            __slaprfAfterNum?: string[];
            __slaprfRadioAudioChain?: Promise<void>;
          };
          if (w.__slaprfNumT) {
            if (!w.__slaprfAfterNum) w.__slaprfAfterNum = [];
            w.__slaprfAfterNum.push(m[1]);
            return;
          }
          const wavUrl = resolveSimSoundUrl(m[1]);
          w.__slaprfRadioAudioChain = (w.__slaprfRadioAudioChain || Promise.resolve())
            .catch(() => {})
            .then(() => playWebAudioUrl(wavUrl, this.soundMuted));
          return;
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
          return this.monoGetTextWidth(str, Number(flags) || 0);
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
      getLastRightPos: () => this.monoLastRightPos || 0,
      getLastLeftPos: () => this.monoLastLeftPos || 0,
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
          const v = getSimSdStorage().getItem(pfx + String(path || ""));
          return v === null ? "" : v;
        } catch (_) { return ""; }
      },
      hasSdFile: (path) => {
        try {
          const pfx = this.slotId === "B" ? "slaprf_etx_sd_B:" : "slaprf_etx_sd:";
          return getSimSdStorage().getItem(pfx + String(path || "")) !== null;
        } catch (_) { return false; }
      },
      writeSdFile: (path, data, append) => {
        try {
          const p = String(path || "").trim();
          if (!append && this.bitmapByPath) this.bitmapByPath.delete(p);
          const pfx = this.slotId === "B" ? "slaprf_etx_sd_B:" : "slaprf_etx_sd:";
          const key = pfx + p;
          const store = getSimSdStorage();
          const prev = append ? (store.getItem(key) || "") : "";
          store.setItem(key, prev + String(data || ""));
          return true;
        } catch (_) { return false; }
      },
      writeSdBinaryHex: (path, hexData) => {
        try {
          const p = String(path || "").trim();
          const hex = String(hexData || "");
          const len = hex.length >> 1;
          const bytes = new Uint8Array(len);
          for (let i = 0; i < len; i++) {
            bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16) & 0xff;
          }
          if (!this.binarySdFiles) this.binarySdFiles = new Map();
          this.binarySdFiles.set(p, bytes);
          if (this.bitmapByPath) this.bitmapByPath.delete(p);
          return true;
        } catch (_) { return false; }
      },
      onScriptExit: () => {
        this.exitedToOs = true;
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
      FORCE   = ${FLAG_FORCE}
      BOLD    = ${isColor ? FLAG_COLOR_BOLD : FLAG_MONO_BOLD}
      TINSIZE = ${FLAG_TINSIZE}
      SMLSIZE = ${FLAG_SMLSIZE}
      MIDSIZE = ${FLAG_MIDSIZE}
      DBLSIZE = ${FLAG_DBLSIZE}
      XXLSIZE = ${FLAG_XXLSIZE}
      CENTER  = ${FLAG_CENTER}
      FIXEDWIDTH = ${FLAG_FIXEDWIDTH}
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
      do
        local _strDump = string.dump
        function loadScript(path, mode)
          local src = H:readScript(tostring(path or ""))
          if not src or src == "" then return nil, "loadScript: not found: " .. tostring(path) end
          ${!isColor ? `if #src > 16500 then return nil, "not enough memory" end` : ""}
          local fn, err = load(src, "@" .. tostring(path))
          ${!isColor ? `if fn and _strDump then
            local pStr = tostring(path or "")
            local isLauncher = (string.find(pStr, "SlapRF%.lua$") ~= nil or string.find(pStr, "m_core%.lua$") ~= nil)
            local fullSz, stripSz = #_strDump(fn, false), #_strDump(fn, true)
            if fullSz > (isLauncher and 26000 or 21200) or stripSz > (isLauncher and 14500 or 12500) then return nil, "not enough memory" end
          end` : ""}
          return fn, err
        end
      end
      function playTone(freq, dur, pause, flags) H:playTone(freq or 1000, dur or 50) end
      function playNumber(val, unit, attr) H:playNumber(val or 0) end
      function playFile(path) H:playFile(tostring(path or "")) end
      function playHaptic(dur, pause, flags) H:playHaptic(dur or 80) end

      do
        local _ioHandles = {}
        local _ioMt = {
          __index = function() error("attempt to index a userdata value", 2) end,
          __newindex = function() error("attempt to index a userdata value", 2) end,
        }
        io = {
          open = function(path, mode)
            local p = tostring(path or "")
            local m = tostring(mode or "r")
            if m == "r" or m == "rb" then
              if not H:hasSdFile(p) then return nil end
              local h = setmetatable({}, _ioMt)
              _ioHandles[h] = { path = p, mode = "r", data = H:readSdFile(p) or "", pos = 1 }
              return h
            elseif m == "wb" then
              local h = setmetatable({}, _ioMt)
              _ioHandles[h] = { path = p, mode = "wb", chunks = {} }
              return h
            elseif m == "w" then
              H:writeSdFile(p, "", false)
              local h = setmetatable({}, _ioMt)
              _ioHandles[h] = { path = p, mode = "w" }
              return h
            elseif m == "a" or m == "ab" then
              local h = setmetatable({}, _ioMt)
              _ioHandles[h] = { path = p, mode = "a" }
              return h
            end
            return nil
          end,
          read = function(h, n)
            local st = _ioHandles[h]
            if not st or st.mode ~= "r" then return "" end
            local len = tonumber(n) or 256
            if st.pos > #st.data then return "" end
            local chunk = string.sub(st.data, st.pos, st.pos + len - 1)
            st.pos = st.pos + #chunk
            return chunk
          end,
          write = function(h, s)
            local st = _ioHandles[h]
            if not st or st.mode == "r" then return end
            if st.mode == "wb" then
              st.chunks[#st.chunks + 1] = s or ""
              return
            end
            H:writeSdFile(st.path, tostring(s or ""), true)
          end,
          close = function(h)
            local st = _ioHandles[h]
            if st and st.mode == "wb" then
              local raw = table.concat(st.chunks)
              local hex = {}
              for i = 1, #raw do
                hex[i] = string.format("%02x", string.byte(raw, i))
              end
              H:writeSdBinaryHex(st.path, table.concat(hex))
            end
            _ioHandles[h] = nil
          end,
        }
      end

      lcd = {
        clear = function(col) H:clear(col or 0) end,
        drawPoint = function(x, y, flags) H:drawPoint(x or 0, y or 0, flags or 0) end,
        drawFilledRectangle = function(x, y, w, h, flags, opacity) H:fillRect(x or 0, y or 0, w or 0, h or 0, flags or 0, opacity or 0) end,
        drawRectangle = function(x, y, w, h, flags, t) H:drawRect(x or 0, y or 0, w or 0, h or 0, flags or 0, t or 1) end,
        drawLine = function(x1, y1, x2, y2, pat, flags) H:drawLine(x1 or 0, y1 or 0, x2 or 0, y2 or 0, pat or ${PATTERN_SOLID}, flags or 0) end,
        drawText = function(x, y, txt, flags) H:drawText(x or 0, y or 0, tostring(txt or ""), flags or 0) end,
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
      lcd.sizeText = function(txt, flags) return H:sizeText(tostring(txt or ""), flags or 0), 16 end
      lcd.RGB = function(r, g, b) return H:rgb(r or 0, g or 0, b or 0) end
      lcd.drawBitmap = function(bmp, x, y, scale) if bmp then H:drawBitmap(bmp, x or 0, y or 0, scale or 100) end end
      lcd.drawFilledCircle = function(x, y, r, flags) H:fillCircle(x or 0, y or 0, r or 0, flags or 0) end
      lcd.drawCircle = function(x, y, r, flags) H:drawCircle(x or 0, y or 0, r or 0, flags or 0) end` : `lcd.getLastPos = function() return H:getLastRightPos() end
      lcd.getLastRightPos = function() return H:getLastRightPos() end
      lcd.getLastLeftPos = function() return H:getLastLeftPos() end`}

      local _tblConcat = table.concat
      function crossfireTelemetryPush(cmd, payload)
        if cmd == nil then return true end
        if type(payload) ~= "table" then return false end
        local parts = {}
        for i = 1, #payload do parts[i] = tostring(math.floor(payload[i] or 0) & 0xFF) end
        return H:pushCrsf(cmd, _tblConcat(parts, ","))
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
          if type(b) == "table" and not b.wheelOnly and b.x and b.y and b.w and b.h then
            local lbl = string.gsub(tostring(b.label or ("BTN_" .. tostring(i))), "[\\t\\r\\n]", " ")
            local tgt = string.gsub(tostring(b.target or lbl), "[\\t\\r\\n]", " ")
            out[#out + 1] = string.format("%d\\t%d\\t%d\\t%d\\t%d\\t%s\\t%s",
              i, math.floor(b.x), math.floor(b.y), math.floor(b.w), math.floor(b.h), lbl, tgt)
          end
        end
        return _tblConcat(out, "\\n")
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
        local rc = __ETX_TOOL.run(ev, touch)
        if type(rc) == "number" and rc ~= 0 then
          H:onScriptExit()
          return ""
        end
        return serializeHitboxes()
      end
      ${!isColor ? `table, package, os, coroutine, utf8 = nil, nil, nil, nil, nil` : ""}
    `;
  }
}

