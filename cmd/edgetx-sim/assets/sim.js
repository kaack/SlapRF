(() => {
  "use strict";

  const STORAGE_KEY = "slaprf.sim.edgetx.config.v1";
  const THEME_KEY = "slaprf.ui.theme.v1";

  const FLAG_BLINK = 0x0001;
  const FLAG_INVERS = 0x0002;
  const FLAG_RIGHT = 0x0004;
  const FLAG_ERASE = 0x0008;
  const FLAG_MONO_BOLD = 0x0080;
  // EdgeTX 2.10 Color LCD font index enum (gui/colorlcd/fonts.h: FONT_IDX << 8).
  // Note: On Color LCD, BOLD is index 1 (0x0100), NOT a bitflag — adding BOLD to SMLSIZE (0x0300)
  // produces 0x0400 (MIDSIZE)!
  const FLAG_COLOR_BOLD = 0x0100;
  const FLAG_TINSIZE = 0x0200;
  const FLAG_SMLSIZE = 0x0300;
  const FLAG_MIDSIZE = 0x0400;
  const FLAG_DBLSIZE = 0x0500;
  const FLAG_XXLSIZE = 0x0600;
  const FLAG_FONT_MASK = 0x0700;
  const FLAG_CENTER = 0x0800;
  const FLAG_CUSTOM_COLOR = 0x8000;
  // Separate SOLID sentinel (0x10000) so passing SOLID to fillRect/drawRect never collides with ERASE (0x08) or INVERS (0x02)!
  const PATTERN_SOLID = 0x10000;
  const PATTERN_DOTTED = 0x55;

  const EDGETX_EVENTS = {
    NONE: 0,
    VIRTUAL_NEXT: 0x0101,
    VIRTUAL_PREV: 0x0102,
    VIRTUAL_ENTER: 0x0103,
    VIRTUAL_ENTER_LONG: 0x0104,
    VIRTUAL_EXIT: 0x0105,
    VIRTUAL_NEXT_PAGE: 0x0106,
    VIRTUAL_PREV_PAGE: 0x0107,
    TOUCH_FIRST: 0x0201,
    TOUCH_BREAK: 0x0202,
    TOUCH_TAP: 0x0203,
    TOUCH_SLIDE: 0x0204,
  };

  // Authentic physical OLED & reflective STN LCD palettes (pixelOff provides realistic inactive LCD matrix texture)
  const MONO_PALETTES = {
    white_oled:  { bg: "#090b0f", fg: "#f1f5f9", pixelOff: "rgba(255,255,255,0.02)" },
    ice_blue:    { bg: "#08131f", fg: "#8be0ff", pixelOff: "rgba(139,224,255,0.025)" },
    amber:       { bg: "#140d04", fg: "#ffb82e", pixelOff: "rgba(255,184,46,0.025)" },
    classic_lcd: { bg: "#96a888", fg: "#141d11", pixelOff: "rgba(20,29,17,0.06)" },
  };

  const BAND_LETTERS = { 1: "R", 2: "F", 3: "E", 4: "A", 5: "I", 6: "B" };

  const PRESET_RADIO_UIDS = [
    { uid: "44F381E29B0D", label: "Radio #1 (44:F3:81:E2:9B:0D)" },
    { uid: "9A12C07741E2", label: "Radio #2 (9A:12:C0:77:41:E2)" },
    { uid: "18E455B9021C", label: "Radio #3 (18:E4:55:B9:02:1C)" },
    { uid: "7C00FF31A844", label: "Unpaired Radio (7C:00:FF:31:A8:44)" },
  ];

  // Crisp SlapRF SVG icons (2px geometric stroke matching web/src/core/icons.ts)
  const svgIcon = (body, size = 15) =>
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" aria-hidden="true">${body}</svg>`;

  const ICONS = {
    slaprf: (s = 22) =>
      svgIcon(
        `<g transform="translate(0.6 -1.1)"><path d="M18.21 16.30A8.2 8.2 0 1 1 13.30 5.79" stroke-width="2.15"/><circle cx="10.5" cy="13.5" r="1.8" fill="currentColor" stroke="none"/><path d="M10.5 13.5L15.2 9.8" stroke-width="2.15"/><path d="M15.77 7.22A8.2 8.2 0 0 1 18.70 13.50" stroke-width="2.15"/><path d="M17.64 4.36A11.6 11.6 0 0 1 22.09 13.90" stroke-width="2.15" opacity="0.65"/></g>`,
        s
      ),
    chevronLeft:  (s = 13) => svgIcon(`<path d="M15 6l-6 6 6 6"/>`, s),
    chevronRight: (s = 13) => svgIcon(`<path d="M9 6l6 6-6 6"/>`, s),
    chevronUp:    (s = 13) => svgIcon(`<path d="m18 15-6-6-6 6"/>`, s),
    chevronDown:  (s = 13) => svgIcon(`<path d="m6 9 6 6 6-6"/>`, s),
    enter:        (s = 12) => svgIcon(`<polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>`, s),
    reset:        (s = 14) => svgIcon(`<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/>`, s),
    pause:        (s = 14) => svgIcon(`<path d="M9 5v14M15 5v14"/>`, s),
    play:         (s = 14) => svgIcon(`<polygon points="7 4 20 12 7 20 7 4"/>`, s),
    volumeOn:     (s = 14) => svgIcon(`<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>`, s),
    volumeOff:    (s = 14) => svgIcon(`<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>`, s),
    moon:         (s = 14) => svgIcon(`<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>`, s),
    sun:          (s = 14) => svgIcon(`<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2m-7.07-14.93 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>`, s),
  };

  // Authentic hardware 5x7 SSD1306 / ST7565 / EdgeTX 1-bit pixel font (ASCII 32..126, 5 columns x 7 rows, bit 0 = top row)
  const FONT_5X7 = [
    0x00,0x00,0x00,0x00,0x00, // 32 ' '
    0x00,0x00,0x5F,0x00,0x00, // 33 '!'
    0x00,0x07,0x00,0x07,0x00, // 34 '"'
    0x14,0x7F,0x14,0x7F,0x14, // 35 '#'
    0x24,0x2A,0x7F,0x2A,0x12, // 36 '$'
    0x23,0x13,0x08,0x64,0x62, // 37 '%'
    0x36,0x49,0x55,0x22,0x50, // 38 '&'
    0x00,0x05,0x03,0x00,0x00, // 39 '''
    0x00,0x1C,0x22,0x41,0x00, // 40 '('
    0x00,0x41,0x22,0x1C,0x00, // 41 ')'
    0x14,0x08,0x3E,0x08,0x14, // 42 '*'
    0x08,0x08,0x3E,0x08,0x08, // 43 '+'
    0x00,0x50,0x30,0x00,0x00, // 44 ','
    0x08,0x08,0x08,0x08,0x08, // 45 '-'
    0x00,0x60,0x60,0x00,0x00, // 46 '.'
    0x20,0x10,0x08,0x04,0x02, // 47 '/'
    0x3E,0x51,0x49,0x45,0x3E, // 48 '0'
    0x00,0x42,0x7F,0x40,0x00, // 49 '1'
    0x42,0x61,0x51,0x49,0x46, // 50 '2'
    0x21,0x41,0x45,0x4B,0x31, // 51 '3'
    0x18,0x14,0x12,0x7F,0x10, // 52 '4'
    0x27,0x45,0x45,0x45,0x39, // 53 '5'
    0x3C,0x4A,0x49,0x49,0x30, // 54 '6'
    0x01,0x71,0x09,0x05,0x03, // 55 '7'
    0x36,0x49,0x49,0x49,0x36, // 56 '8'
    0x06,0x49,0x49,0x29,0x1E, // 57 '9'
    0x00,0x36,0x36,0x00,0x00, // 58 ':'
    0x00,0x56,0x36,0x00,0x00, // 59 ';'
    0x08,0x14,0x22,0x41,0x00, // 60 '<'
    0x14,0x14,0x14,0x14,0x14, // 61 '='
    0x00,0x41,0x22,0x14,0x08, // 62 '>'
    0x02,0x01,0x51,0x09,0x06, // 63 '?'
    0x32,0x49,0x79,0x41,0x3E, // 64 '@'
    0x7E,0x11,0x11,0x11,0x7E, // 65 'A'
    0x7F,0x49,0x49,0x49,0x36, // 66 'B'
    0x3E,0x41,0x41,0x41,0x22, // 67 'C'
    0x7F,0x41,0x41,0x22,0x1C, // 68 'D'
    0x7F,0x49,0x49,0x49,0x41, // 69 'E'
    0x7F,0x09,0x09,0x09,0x01, // 70 'F'
    0x3E,0x41,0x49,0x49,0x7A, // 71 'G'
    0x7F,0x08,0x08,0x08,0x7F, // 72 'H'
    0x00,0x41,0x7F,0x41,0x00, // 73 'I'
    0x20,0x40,0x41,0x3F,0x01, // 74 'J'
    0x7F,0x08,0x14,0x22,0x41, // 75 'K'
    0x7F,0x40,0x40,0x40,0x40, // 76 'L'
    0x7F,0x02,0x0C,0x02,0x7F, // 77 'M'
    0x7F,0x04,0x08,0x10,0x7F, // 78 'N'
    0x3E,0x41,0x41,0x41,0x3E, // 79 'O'
    0x7F,0x09,0x09,0x09,0x06, // 80 'P'
    0x3E,0x41,0x51,0x21,0x5E, // 81 'Q'
    0x7F,0x09,0x19,0x29,0x46, // 82 'R'
    0x46,0x49,0x49,0x49,0x31, // 83 'S'
    0x01,0x01,0x7F,0x01,0x01, // 84 'T'
    0x3F,0x40,0x40,0x40,0x3F, // 85 'U'
    0x1F,0x20,0x40,0x20,0x1F, // 86 'V'
    0x3F,0x40,0x38,0x40,0x3F, // 87 'W'
    0x63,0x14,0x08,0x14,0x63, // 88 'X'
    0x07,0x08,0x70,0x08,0x07, // 89 'Y'
    0x61,0x51,0x49,0x45,0x43, // 90 'Z'
    0x00,0x7F,0x41,0x41,0x00, // 91 '['
    0x02,0x04,0x08,0x10,0x20, // 92 '\'
    0x00,0x41,0x41,0x7F,0x00, // 93 ']'
    0x04,0x02,0x01,0x02,0x04, // 94 '^'
    0x40,0x40,0x40,0x40,0x40, // 95 '_'
    0x00,0x01,0x02,0x04,0x00, // 96 '`'
    0x20,0x54,0x54,0x54,0x78, // 97 'a'
    0x7F,0x48,0x44,0x44,0x38, // 98 'b'
    0x38,0x44,0x44,0x44,0x20, // 99 'c'
    0x38,0x44,0x44,0x48,0x7F, // 100 'd'
    0x38,0x54,0x54,0x54,0x18, // 101 'e'
    0x08,0x7E,0x09,0x01,0x02, // 102 'f'
    0x0C,0x52,0x52,0x52,0x3E, // 103 'g'
    0x7F,0x08,0x04,0x04,0x78, // 104 'h'
    0x00,0x44,0x7D,0x40,0x00, // 105 'i'
    0x20,0x40,0x44,0x3D,0x00, // 106 'j'
    0x7F,0x10,0x28,0x44,0x00, // 107 'k'
    0x00,0x41,0x7F,0x40,0x00, // 108 'l'
    0x7C,0x04,0x18,0x04,0x78, // 109 'm'
    0x7C,0x08,0x04,0x04,0x78, // 110 'n'
    0x38,0x44,0x44,0x44,0x38, // 111 'o'
    0x7C,0x14,0x14,0x14,0x08, // 112 'p'
    0x08,0x14,0x14,0x18,0x7C, // 113 'q'
    0x7C,0x08,0x04,0x04,0x08, // 114 'r'
    0x48,0x54,0x54,0x54,0x20, // 115 's'
    0x04,0x3F,0x44,0x40,0x20, // 116 't'
    0x3C,0x40,0x40,0x20,0x7C, // 117 'u'
    0x1C,0x20,0x40,0x20,0x1C, // 118 'v'
    0x3C,0x40,0x30,0x40,0x3C, // 119 'w'
    0x44,0x28,0x10,0x28,0x44, // 120 'x'
    0x0C,0x50,0x50,0x50,0x3C, // 121 'y'
    0x44,0x64,0x54,0x4C,0x44, // 122 'z'
    0x00,0x08,0x36,0x41,0x00, // 123 '{'
    0x00,0x00,0x7F,0x00,0x00, // 124 '|'
    0x00,0x41,0x36,0x08,0x00, // 125 '}'
    0x08,0x04,0x08,0x10,0x08, // 126 '~'
  ];

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function slugify(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function lintEdgeTXLua52Compatibility(source) {
    const lines = source.split("\n");
    let topLocals = 0;
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i].replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
      const cIdx = line.indexOf("--");
      if (cIdx >= 0) line = line.slice(0, cIdx);
      if (/^local\s+function\b/.test(line)) {
        topLocals++;
      } else {
        const lm = line.match(/^local\s+([^=]+)/);
        if (lm) topLocals += lm[1].split(",").filter((s) => s.trim()).length;
      }
      if (line.includes("//")) {
        return `Line ${i + 1}: Lua 5.3 '//' is unsupported on EdgeTX (Lua 5.2); use math.floor(a / b).`;
      }
      if (line.includes("<<") || line.includes(">>")) {
        return `Line ${i + 1}: Lua 5.3 '<<' / '>>' are unsupported on EdgeTX (Lua 5.2); use bit32.lshift / bit32.rshift.`;
      }
      if (
        /\b(TINSIZE|SMLSIZE|MIDSIZE|DBLSIZE|XXLSIZE)\b[^;\n]*(\+|,)\s*[^;\n]*\bBOLD\b/.test(line) ||
        /\bBOLD\b[^;\n]*(\+|,)\s*[^;\n]*\b(TINSIZE|SMLSIZE|MIDSIZE|DBLSIZE|XXLSIZE)\b/.test(line)
      ) {
        return `Line ${i + 1}: Never combine BOLD with TINSIZE/SMLSIZE/MIDSIZE/DBLSIZE on EdgeTX Color LCD (BOLD=0x0100 shifts the font enum, e.g. SMLSIZE+BOLD becomes MIDSIZE).`;
      }
    }
    if (topLocals > 195) {
      return `Lua 5.2 chunk has ${topLocals} top-level locals (hard limit is 200 on STM32 EdgeTX). Group constants/colors into a table.`;
    }
    return null;
  }

  function crc8DvbS2(bytes) {
    let crc = 0;
    for (let i = 0; i < bytes.length; i++) {
      crc ^= bytes[i];
      for (let b = 0; b < 8; b++) {
        crc = (crc & 0x80) !== 0 ? ((crc << 1) ^ 0xd5) & 0xff : (crc << 1) & 0xff;
      }
    }
    return crc;
  }

  function decodeFlagsToRgbCss(flags) {
    if ((flags & FLAG_CUSTOM_COLOR) !== 0) {
      const rgb565 = (flags >>> 16) & 0xffff;
      const r = Math.round((((rgb565 >>> 11) & 0x1f) * 255) / 31);
      const g = Math.round((((rgb565 >>> 5) & 0x3f) * 255) / 63);
      const b = Math.round(((rgb565 & 0x1f) * 255) / 31);
      return `rgb(${r},${g},${b})`;
    }
    return "#f1f5f9";
  }

  let sharedAudioCtx = null;
  function playWebBeep(freqHz, durationMs, muted) {
    if (muted || typeof window === "undefined") return;
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      if (!sharedAudioCtx) sharedAudioCtx = new Ctor();
      if (sharedAudioCtx.state === "suspended") sharedAudioCtx.resume();
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.value = Math.max(120, Math.min(4000, freqHz || 1000));
      gain.gain.value = 0.05;
      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      const now = sharedAudioCtx.currentTime;
      const dur = Math.max(0.02, Math.min(0.4, (durationMs || 50) / 1000));
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.start(now);
      osc.stop(now + dur);
    } catch (_) {}
  }

  /**
   * EdgeTX Lua 5.2 Virtual Handset VM:
   * - Color Touch (480x272): 2x HiDPI Canvas 2D renderer.
   * - Monochrome (128x64 Boxer / 212x64 X9D): True 1-bit Uint8Array framebuffer + hardware 5x7
   *   pixel font blitted onto a HiDPI matrix at proportional 2x physical size (zero font blur!).
   */
  class VirtualEdgeTXHandsetVM {
    constructor(opts) {
      this.uidHex = opts.uidHex;
      this.formFactor = opts.formFactor;
      this.monoBacklight = opts.monoBacklight || "white_oled";
      this.soundMuted = Boolean(opts.soundMuted);
      this.getTargetHeader = opts.getTargetHeader;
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
      this.linkOffline = Boolean(opts.linkOffline);
      this.paused = Boolean(opts.paused);

      // Virtual SlapRF-Link 1.1 multi-Wi-Fi & 2.4 GHz scanner state
      this.bpWifiCatalog = [
        { ssid: "WhoopNight-2G", rssi: 46, secured: true },
        { ssid: "SlapRF-Field", rssi: 52, secured: true },
        { ssid: "ClubOpen-2.4G", rssi: 63, secured: false },
        { ssid: "HomeBench-WiFi", rssi: 74, secured: true },
      ];
      this.bpSavedNets = [
        { ssid: "SlapRF-Field", pass: "slaprf123" },
        { ssid: "HomeBench-WiFi", pass: "ancientchair899" },
      ];
      this.bpActiveSsid = this.linkOffline ? "" : "SlapRF-Field";
      this.bpTargetSsid = "";
      this.bpStagedManualSsid = "";
      this.bpApActive = false;
      this.bpApSsid = "SlapRF Link " + String(this.uidHex || "B607").slice(-4).toUpperCase();
      this.onApModeChanged = opts.onApModeChanged || null;
      this.bpWifiState = this.linkOffline ? 0 : 1; // 0=idle/joining, 1=connected, 2=ap_active, 3=auth_failed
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

      this.startPerfMs = performance.now();
      this.eventQueue = [];
      this.crsfRxQueue = [];
      this.requestedPageId = 0x11;
      this.requestedPageOffset = 0;
      this.cachedServerFrame = null;
      this.lastHttpOkMs = 0;
      this.httpInFlight = false;
      this.lastSeenVtxSeq = -1;
      this.scriptLoaded = false;
      this.currentSource = "";
      this.lastHitboxSig = "";

      this.rafPending = false;
      this.idleTimer = null;
      this.pollTimer = null;
      this.linkTimer = null;

      this.stats = {
        framesRx: 0,
        framesTx: 0,
        renders: 0,
        lvglCalls: 0,
        lastPageId: 0x11,
        lastByteLen: 0,
        lastVtxPush: "none",
        lastHapticAtMs: 0,
        lastToneHz: 0,
        crsfError: "",
        luaError: "",
      };
      this.frameLvglCalls = 0;

      // EdgeTX OS Home -> SYS -> Tools launcher state
      this.bootScreen = opts.bootToHome ? "home" : "app";
      this.modelName = opts.modelName || "65MM WHOOP";
      this.availableScripts = Array.isArray(opts.availableScripts) ? opts.availableScripts : [];
      this.pendingScriptName = opts.initialScriptName || "";
      this.pendingScriptSource = "";
      this.onScriptSelected = opts.onScriptSelected || null;
      this.osButtons = [];
      this.toolsSelIdx = 0;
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

    monoFillRect(x, y, w, h, flags) {
      if (!this.monoFb) return;
      const mode = this.monoModeFromFlags(flags);
      const x0 = Math.round(x);
      const y0 = Math.round(y);
      const x1 = x0 + Math.round(w);
      const y1 = y0 + Math.round(h);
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
          this.monoFillRect(bx - 1, by - 1, totalW + 2, glyphH + 2, 0);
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
      this.startPerfMs = performance.now();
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
          this.startPerfMs = performance.now();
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
        this.renderOsScreen();
        return;
      }
      this.currentSource = luaSource;
      this.scriptLoaded = false;
      this.stats.luaError = "";
      this.stats.crsfError = "";
      this.eventQueue.length = 0;
      this.crsfRxQueue.length = 0;
      this.lastHitboxSig = "";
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
          const errStr = rawErr ? to_jsstring(rawErr) : "Unknown Lua runtime error";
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
          if (this.onHitboxesChanged) {
            this.onHitboxesChanged(this.parseHitboxes(hbStr));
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
      if (this.crsfRxQueue.length >= 24) this.crsfRxQueue.shift();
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
      const serverKnown = connected && !this.bpServerAuthRequired && this.lastHttpOkMs > 0 && performance.now() - this.lastHttpOkMs < 5000;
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
      this.lastHttpOkMs = performance.now();
      this.stats.framesRx++;
      this.stats.lastPageId = payload[1] || 0;
      this.stats.lastByteLen = payload.length;

      if (payload[0] === 0x53 && (payload[1] === 0x15 || payload[1] === 0x17)) {
        const vtxSeq = payload[1] === 0x15 ? payload[5] : payload[32];
        const bc = payload[4] || 0;
        const band = (bc >>> 4) & 0x07;
        const ch = bc & 0x0f;
        if (this.lastSeenVtxSeq >= 0 && vtxSeq !== this.lastSeenVtxSeq && ch > 0 && BAND_LETTERS[band]) {
          this.stats.lastVtxPush = `${BAND_LETTERS[band]}${ch} (MSP 0x59)`;
        }
        this.lastSeenVtxSeq = vtxSeq;
      }

      const luaData = [0xea, 0xce];
      for (let i = 0; i < payload.length; i++) luaData.push(payload[i]);
      if (this.crsfRxQueue.length >= 24) this.crsfRxQueue.shift();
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
        } else if (this.cachedServerFrame && performance.now() - this.lastHttpOkMs < 1800) {
          this.enqueueCrsfDownlinkFromBFF(this.cachedServerFrame);
        } else {
          this.enqueueLocalLinkPacket();
        }
        return true;
      }

      if (!this.linkOffline) {
        void this.postActionFrame(payload);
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
        getTime: () => Math.floor((performance.now() - this.startPerfMs) / 10),
        getValue: (src) => {
          const k = String(src || "").toLowerCase();
          if (k === "ch5" || k === "sa" || k === "sf") return this.ch5Armed ? 1024 : -1024;
          return 0;
        },
        readScript: (path) => {
          const p = String(path || "").trim();
          const mods = state.modules || {};
          if (mods[p]) return mods[p];
          const norm = p.replace(/^\/+/, "");
          for (const [k, v] of Object.entries(mods)) {
            if (k.replace(/^\/+/, "") === norm || k.endsWith("/" + norm)) return v;
          }
          return "";
        },
        playTone: (freq, durMs) => {
          this.stats.lastToneHz = Math.round(Number(freq) || 0);
          playWebBeep(Number(freq) || 1000, Number(durMs) || 50, this.soundMuted);
          if (this.onStatsChanged) this.onStatsChanged(this.stats);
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
          if (!this.ctx) return;
          const op = Math.max(0, Math.min(15, Math.round(Number(opacity) || 0)));
          if (op > 0) {
            this.ctx.save();
            this.ctx.globalAlpha = (15 - op) / 15;
          }
          this.ctx.fillStyle = decodeFlagsToRgbCss(Number(flags) || 0);
          this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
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
          if (!this.ctx) return;
          const fl = Number(flags) || 0;
          const str = String(text ?? "");
          const spec = this.resolveColorFontSpec(fl);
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
            const v = window.localStorage.getItem("slaprf_etx_sd:" + String(path || ""));
            return v === null ? "" : v;
          } catch (_) { return ""; }
        },
        hasSdFile: (path) => {
          try {
            return window.localStorage.getItem("slaprf_etx_sd:" + String(path || "")) !== null;
          } catch (_) { return false; }
        },
        writeSdFile: (path, data, append) => {
          try {
            const key = "slaprf_etx_sd:" + String(path || "");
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
        ${isColor ? "lcd.RGB = function(r, g, b) return H:rgb(r or 0, g or 0, b or 0) end\n        lcd.drawFilledCircle = function(x, y, r, flags) H:fillCircle(x or 0, y or 0, r or 0, flags or 0) end\n        lcd.drawCircle = function(x, y, r, flags) H:drawCircle(x or 0, y or 0, r or 0, flags or 0) end" : ""}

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

  // ===================== Studio Application Controller =====================

  const state = {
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
  const ELRS_MD5_S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const ELRS_MD5_K = (() => {
    const k = new Uint32Array(64);
    for (let i = 0; i < 64; i++) k[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
    return k;
  })();
  function deriveElrsUidHex(phrase) {
    const raw = new TextEncoder().encode(`-DMY_BINDING_PHRASE="${phrase}"`);
    const bitLen = raw.length * 8;
    const padLen = ((56 - ((raw.length + 1) % 64)) + 64) % 64;
    const totalLen = raw.length + 1 + padLen + 8;
    const buf = new Uint8Array(totalLen);
    buf.set(raw, 0);
    buf[raw.length] = 0x80;
    const view = new DataView(buf.buffer);
    view.setUint32(totalLen - 8, bitLen >>> 0, true);
    view.setUint32(totalLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);
    let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    const m = new Uint32Array(16);
    for (let off = 0; off < totalLen; off += 64) {
      for (let j = 0; j < 16; j++) m[j] = view.getUint32(off + j * 4, true);
      let a = a0, b = b0, c = c0, d = d0;
      for (let i = 0; i < 64; i++) {
        let f = 0, g = 0;
        if (i < 16) { f = (b & c) | (~b & d); g = i; }
        else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
        else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
        else { f = c ^ (b | ~d); g = (7 * i) % 16; }
        const sum = (a + (f >>> 0) + ELRS_MD5_K[i] + m[g]) >>> 0;
        a = d; d = c; c = b;
        const rot = ELRS_MD5_S[i];
        b = (b + (((sum << rot) | (sum >>> (32 - rot))) >>> 0)) >>> 0;
      }
      a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
    }
    const out = new Uint8Array(16);
    const outView = new DataView(out.buffer);
    outView.setUint32(0, a0, true);
    outView.setUint32(4, b0, true);
    outView.setUint32(8, c0, true);
    outView.setUint32(12, d0, true);
    out[0] &= ~0x01;
    let hex = "";
    for (let i = 0; i < 6; i++) hex += out[i].toString(16).toUpperCase().padStart(2, "0");
    return hex;
  }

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
            <input type="text" class="input" data-testid="etx-${slot.id}-phrase" data-field="phrase" data-slot="${slot.id}" value="${esc(slot.bindingPhrase || "")}" placeholder="Set radio binding phrase..." autocomplete="off" spellcheck="false" />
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
            <div class="etx-screen-housing ${isMono ? "is-mono-housing" : ""}">
              <div class="etx-housing-brand">
                <span>${chassisName}</span>
                <span>SLAPRF-LINK 1.2</span>
              </div>
              <div class="etx-canvas-frame">
                <canvas data-testid="etx-${slot.id}-canvas" data-canvas="${slot.id}"></canvas>
                <div class="etx-hitbox-layer" data-hitlayer="${slot.id}"></div>
              </div>
            </div>
          </div>

          <div class="etx-control-deck">
            <div class="etx-key-cluster">
              <button type="button" class="etx-key" data-testid="etx-${slot.id}-prev-page" data-hw="prev_page" data-slot="${slot.id}" aria-label="Previous Page (ArrowLeft / PageUp)">
                ${ICONS.chevronLeft(12)}<span>PAGE</span>
              </button>
              <button type="button" class="etx-key" data-testid="etx-${slot.id}-next-page" data-hw="next_page" data-slot="${slot.id}" aria-label="Next Page (ArrowRight / PageDown)">
                <span>PAGE</span>${ICONS.chevronRight(12)}
              </button>
              <button type="button" class="etx-key" data-testid="etx-${slot.id}-exit" data-hw="exit" data-slot="${slot.id}" aria-label="Return / Back (Escape)">
                <span>RTN</span>
              </button>
            </div>

            <div class="etx-key-cluster">
              <button type="button" class="etx-key ${armed ? "is-armed" : ""}" data-testid="etx-${slot.id}-arm" data-hw="arm" data-slot="${slot.id}" aria-label="Simulate CH5 Quad Arm Switch">
                <span class="dot ${armed ? "is-live" : "is-hollow"}" style="${armed ? "--c:var(--warn)" : ""}"></span>
                <span>CH5 ${armed ? "ARMED" : "SAFE"}</span>
              </button>
              <button type="button" class="etx-key ${offline ? "is-offline" : ""}" data-testid="etx-${slot.id}-link" data-hw="link" data-slot="${slot.id}" aria-label="Simulate Server / Wi-Fi Link Drop">
                <span class="dot ${offline ? "is-live" : "is-hollow"}" style="${offline ? "--c:var(--bad)" : "--c:var(--good)" }"></span>
                <span>${offline ? "LINK OFF" : "LINK ON"}</span>
              </button>
              <button type="button" class="etx-key ${slot.vm?.bpApActive ? "is-armed" : ""}" data-testid="etx-${slot.id}-bp-ap" data-hw="bp_ap" data-slot="${slot.id}" aria-label="Toggle Backpack SoftAP Mode">
                <span class="dot ${slot.vm?.bpApActive ? "is-live" : "is-hollow"}" style="${slot.vm?.bpApActive ? "--c:var(--warn)" : ""}"></span>
                <span>${slot.vm?.bpApActive ? "AP ON" : "BP AP"}</span>
              </button>
              <button type="button" class="etx-key" data-testid="etx-${slot.id}-bp-web" data-hw="bp_web" data-slot="${slot.id}" aria-label="Open Simulated Backpack Config Portal">
                <span>BP WEB</span>
              </button>
            </div>

            <div class="etx-roller-group" role="group" aria-label="Scroll Roller">
              <button type="button" class="etx-roller-btn" data-testid="etx-${slot.id}-prev" data-hw="prev" data-slot="${slot.id}" aria-label="Scroll Up (ArrowUp)">
                ${ICONS.chevronUp(13)}
              </button>
              <button type="button" class="etx-roller-btn is-press" data-testid="etx-${slot.id}-enter" data-hw="enter" data-slot="${slot.id}" aria-label="Roller Press (Enter)">
                ${ICONS.enter(11)}<span>ENTER</span>
              </button>
              <button type="button" class="etx-roller-btn" data-testid="etx-${slot.id}-next" data-hw="next" data-slot="${slot.id}" aria-label="Scroll Down (ArrowDown)">
                ${ICONS.chevronDown(13)}
              </button>
            </div>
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
                  <iframe src="${esc(iframeSrc)}" title="SlapRF Live Workspace"></iframe>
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
      uidHex: slot.uidHex,
      formFactor: slot.formFactor,
      monoBacklight: slot.backlight,
      soundMuted: state.soundMuted,
      ch5Armed: slot.ch5Armed,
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
          if (sp) sp.textContent = apOn ? "AP ON" : "BP AP";
        }
      },
      authRequired: Boolean(slot.authRequired),
      paused: state.paused,
      getTargetHeader: () => state.targetUrl.trim(),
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
    const frame = canvas.closest(".etx-canvas-frame") || canvas;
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

  function bindCanvasEvents(surface, slotId, canvasEl) {
    if (surface.dataset.etxBound === slotId) return;
    surface.dataset.etxBound = slotId;
    const rectEl = canvasEl || surface;
    let downPt = null;
    let downOnHit = false;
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
      downOnHit = Boolean(ev.target instanceof Element && ev.target.closest("[data-etx-hit]"));
      // When clicking a [data-etx-hit] DOM button inside touchSurface, let its click handler
      // dispatch TOUCH_FIRST + TOUCH_TAP once so OS mouse clicks never double-fire taps.
      if (!downOnHit) {
        vm.pushEvent(EDGETX_EVENTS.TOUCH_FIRST, downPt);
      }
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
      const startPt = downPt || pt;
      downPt = null;
      downOnHit = false;
      if (Math.abs(dx) > 36 || Math.abs(dy) > 36) {
        if (wasHit) {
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
      } else if (!wasHit) {
        vm.pushEvent(EDGETX_EVENTS.TOUCH_TAP, pt);
      }
    });

    surface.addEventListener(
      "wheel",
      (ev) => {
        const vm = state.slots[slotId].vm;
        if (!vm) return;
        if (ev.deltaY === 0) return;
        ev.preventDefault();
        const now = performance.now();
        if (now > wheelResetAt) wheelAccum = 0;
        wheelResetAt = now + 200;
        // Discrete mouse wheel notches (deltaMode !== 0 or |deltaY| >= 40) step immediately;
        // macOS trackpad smooth scroll accumulates fine pixel deltas into crisp roller detents.
        const dy = ev.deltaMode === 1 ? ev.deltaY * 28 : ev.deltaMode === 2 ? ev.deltaY * 120 : ev.deltaY;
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
      else if (hw === "enter") vm.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER);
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
        if (labelSpan) labelSpan.textContent = `CH5 ${vm.ch5Armed ? "ARMED" : "SAFE"}`;
        if (btnDot) {
          btnDot.classList.toggle("is-live", vm.ch5Armed);
          btnDot.classList.toggle("is-hollow", !vm.ch5Armed);
          btnDot.setAttribute("style", vm.ch5Armed ? "--c:var(--warn)" : "");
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
    }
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
        vm.pushEvent(EDGETX_EVENTS.VIRTUAL_ENTER);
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

  // ===================== Sleek SlapRF Vector RadioMaster TX16S PiP Overlay =====================

  const TX16S_CONSOLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" preserveAspectRatio="none" viewBox="22 250 980 496">
  <defs>
    <linearGradient id="slapCase" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1c1e22"/>
      <stop offset="0.45" stop-color="#14161a"/>
      <stop offset="1" stop-color="#0e1013"/>
    </linearGradient>
    <linearGradient id="slapOuterRim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2b2e35"/>
      <stop offset="0.5" stop-color="#181a1f"/>
      <stop offset="1" stop-color="#0b0c0f"/>
    </linearGradient>
    <linearGradient id="slapChin" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#121418"/>
      <stop offset="1" stop-color="#090a0c"/>
    </linearGradient>
    <linearGradient id="slapBezelOuter" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0c0e11"/>
      <stop offset="0.7" stop-color="#131519"/>
      <stop offset="1" stop-color="#1d2026"/>
    </linearGradient>
    <linearGradient id="slapShoulderBtn" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#24272e"/>
      <stop offset="1" stop-color="#16181d"/>
    </linearGradient>
    <linearGradient id="slapKeyCap" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#202329"/>
      <stop offset="1" stop-color="#14161a"/>
    </linearGradient>
    <linearGradient id="slapRollerWell" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0a0b0e"/>
      <stop offset="0.5" stop-color="#111317"/>
      <stop offset="1" stop-color="#0a0b0e"/>
    </linearGradient>
    <linearGradient id="slapRollerBarrel" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#14161a"/>
      <stop offset="0.28" stop-color="#282b32"/>
      <stop offset="0.52" stop-color="#333740"/>
      <stop offset="0.78" stop-color="#21242a"/>
      <stop offset="1" stop-color="#121418"/>
    </linearGradient>
    <pattern id="slapKnurl" width="6" height="6" patternUnits="userSpaceOnUse">
      <rect width="6" height="6" fill="none"/>
      <line x1="0" y1="2" x2="6" y2="2" stroke="#0b0c0f" stroke-width="1.6"/>
      <line x1="0" y1="3.4" x2="6" y2="3.4" stroke="#4c515c" stroke-opacity="0.42" stroke-width="0.9"/>
    </pattern>
    <g id="txKey">
      <path d="M1 251H77Q84 251 84 259V263L72 285Q69 290 62 290H16Q9 290 6 285L-5 263V259Q-5 251 1 251Z" fill="#0b0c0f" stroke="#262930" stroke-width="1.2"/>
      <rect x="0" y="253" width="78" height="10" rx="4.5" fill="url(#slapShoulderBtn)" stroke="#353942" stroke-width="1"/>
      <line x1="4" y1="254.5" x2="74" y2="254.5" stroke="#ffffff" stroke-opacity="0.13" stroke-width="1"/>
      <path d="M4 266H74L68 282Q66 286 60 286H18Q12 286 10 282Z" fill="url(#slapKeyCap)" stroke="#2b2f37" stroke-width="1"/>
    </g>
  </defs>

  <path d="M128 679Q512 699 898 679L882 717Q880 721 874 722 512 742 148 721 142 720 140 715Z" fill="url(#slapChin)" stroke="#262930" stroke-width="1.5"/>
  <path d="M144 686Q512 703 880 686" fill="none" stroke="#07080a" stroke-width="3"/>

  <path fill-rule="evenodd" d="M65 255H957C979 255 995 271 995 290L985 570C983 631 955 685 895 691L131 691C75 689 43 641 39 585L28 293C27 273 43 257 65 255Z M241 314H785V616H241Z" fill="url(#slapOuterRim)" stroke="#31353e" stroke-width="1.6"/>
  <path fill-rule="evenodd" d="M67 259H955C974 259 989 274 989 291L979 569C977 627 950 679 893 685L133 685C79 683 49 637 45 583L34 294C33 276 47 261 67 259Z M241 314H785V616H241Z" fill="url(#slapCase)"/>
  <path d="M67 260H955C973 260 987 273 988 289" fill="none" stroke="#ffffff" stroke-opacity="0.11" stroke-width="1.2"/>

  <path d="M55 276H303Q315 276 331 284 339 288 351 288H675Q687 288 701 284 714 278 727 278H969" fill="none" stroke="#090a0d" stroke-width="2.5"/>
  <path d="M55 277.5H303Q315 277.5 331 285.5 339 289.5 351 289.5H675Q687 289.5 701 285.5 714 279.5 727 279.5H969" fill="none" stroke="#ffffff" stroke-opacity="0.065" stroke-width="1"/>
  <path d="M56 332V574Q58 638 102 666 118 676 134 678H890Q908 676 924 665 964 637 966 572V332" fill="none" stroke="#ffffff" stroke-opacity="0.04" stroke-width="1.2"/>

  <path fill-rule="evenodd" d="M237 305H787Q813 305 813 330L808 621Q807 650 777 658 512 678 247 658 217 650 216 621L211 330Q211 305 237 305Z M241 314H785V616H241Z" fill="url(#slapBezelOuter)" stroke="#2b2f37" stroke-width="1.4"/>
  <rect x="240" y="313" width="546" height="304" rx="2" fill="none" stroke="#060709" stroke-width="2.2"/>
  <path d="M240 618H786" stroke="#ffffff" stroke-opacity="0.09" stroke-width="1"/>
  <path d="M222 626Q224 648 249 654 512 673 775 654 800 648 802 626" fill="none" stroke="#ffffff" stroke-opacity="0.065" stroke-width="1.2"/>

  <g id="shoulder-buttons">
    <path d="M55 277H193L182 323Q179 331 168 331H55Z" fill="url(#slapShoulderBtn)" stroke="#343841" stroke-width="1.4"/>
    <path d="M57 278.5H190" stroke="#ffffff" stroke-opacity="0.13" stroke-width="1"/>
    <path d="M831 278H969V331H856Q845 331 842 323Z" fill="url(#slapShoulderBtn)" stroke="#343841" stroke-width="1.4"/>
    <path d="M834 279.5H967" stroke="#ffffff" stroke-opacity="0.13" stroke-width="1"/>
    <g fill="#e2e5ea" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="21" font-weight="700" letter-spacing="1.4" text-anchor="middle">
      <text x="120" y="312">SYS</text>
      <text x="903" y="312">MDL</text>
    </g>
  </g>

  <g id="left-function-keys">
    <use href="#txKey" transform="translate(93 109)"/>
    <use href="#txKey" transform="translate(93 174)"/>
    <use href="#txKey" transform="translate(93 239)"/>
    <use href="#txKey" transform="translate(93 304)"/>
    <g fill="#a0a5b1" font-family="Plus Jakarta Sans, Inter, system-ui, sans-serif" font-size="11.5" font-weight="700" letter-spacing="0.7" text-anchor="middle">
      <text x="132" y="389">RTN</text>
      <text x="132" y="454">PAGE&gt;</text>
      <text x="132" y="519">PAGE&lt;</text>
      <text x="132" y="584">TELE</text>
    </g>
  </g>

  <g id="scroll-roller">
    <path d="M869 384L887 366L905 384Z" fill="#0d0f12" stroke="#24272e" stroke-width="1"/>
    <path d="M869 558L887 576L905 558Z" fill="#0d0f12" stroke="#24272e" stroke-width="1"/>
    <rect x="854" y="384" width="66" height="174" rx="7" fill="url(#slapRollerWell)" stroke="#2b2f37" stroke-width="1.4"/>
    <rect x="860" y="390" width="54" height="162" rx="4" fill="url(#slapRollerBarrel)" stroke="#08090b" stroke-width="1.4"/>
    <rect x="861" y="392" width="52" height="158" rx="3" fill="url(#slapKnurl)"/>
    <rect x="860" y="390" width="54" height="162" rx="4" fill="none" stroke="#ffffff" stroke-opacity="0.08" stroke-width="1"/>
  </g>
</svg>`;

  const TX16S_FULL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" preserveAspectRatio="none" viewBox="92 0 840 1024">
  <defs>
    <linearGradient id="fCase" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#1e2025"/>
      <stop offset="0.45" stop-color="#15171b"/>
      <stop offset="1" stop-color="#0d0f12"/>
    </linearGradient>
    <linearGradient id="fRim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#333740"/>
      <stop offset="0.5" stop-color="#1b1d22"/>
      <stop offset="1" stop-color="#0b0c0f"/>
    </linearGradient>
    <linearGradient id="fAnt" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2d3038"/>
      <stop offset="0.5" stop-color="#181a1f"/>
      <stop offset="1" stop-color="#0d0f12"/>
    </linearGradient>
    <linearGradient id="fBtn" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#17191e"/>
      <stop offset="0.4" stop-color="#2b2e36"/>
      <stop offset="1" stop-color="#131519"/>
    </linearGradient>
    <linearGradient id="fShoulderKey" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#252830"/>
      <stop offset="1" stop-color="#15171c"/>
    </linearGradient>
    <linearGradient id="fGimbalWell" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0a0b0e"/>
      <stop offset="1" stop-color="#16181d"/>
    </linearGradient>
    <linearGradient id="fMetal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#60656f"/>
      <stop offset="0.45" stop-color="#33363e"/>
      <stop offset="1" stop-color="#1d1f24"/>
    </linearGradient>
    <linearGradient id="fCollar" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8b909a"/>
      <stop offset="0.5" stop-color="#484c56"/>
      <stop offset="1" stop-color="#1e2026"/>
    </linearGradient>
    <linearGradient id="fVolt" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#d4ff3a"/>
      <stop offset="1" stop-color="#34d399"/>
    </linearGradient>
    <g id="fGimbal">
      <circle cx="0" cy="0" r="118" fill="url(#fGimbalWell)" stroke="#2c2f37" stroke-width="3"/>
      <circle cx="0" cy="0" r="102" fill="#0d0f12" stroke="#202329" stroke-width="2"/>
      <circle cx="0" cy="0" r="86" fill="none" stroke="#363a43" stroke-dasharray="3 7" stroke-width="4"/>
      <rect x="-54" y="-36" width="108" height="72" rx="11" fill="url(#fMetal)" stroke="#686d78" stroke-opacity="0.45" stroke-width="1.5"/>
      <rect x="-32" y="-22" width="64" height="44" rx="6" fill="#101216" stroke="#2b2f37" stroke-width="1.5"/>
      <circle cx="0" cy="0" r="26" fill="url(#fVolt)" fill-opacity="0.14" stroke="#34d399" stroke-opacity="0.7" stroke-width="2"/>
      <circle cx="0" cy="0" r="10" fill="#23272f" stroke="#d4ff3a" stroke-opacity="0.85" stroke-width="1.8"/>
    </g>
    <g id="fLeftKey">
      <rect x="0" y="0" width="60" height="24" rx="5" fill="url(#fShoulderKey)" stroke="#31353e" stroke-width="1.4"/>
    </g>
    <g id="fSwitchBase">
      <circle cx="0" cy="0" r="22" fill="#0b0c0f" stroke="#262930" stroke-width="1.8"/>
      <circle cx="0" cy="0" r="13" fill="#131519" stroke="url(#fCollar)" stroke-width="2.4"/>
      <circle cx="0" cy="0" r="7" fill="#090a0d" stroke="#686d78" stroke-width="1.2"/>
    </g>
  </defs>

  <g id="antenna">
    <rect x="492" y="150" width="32" height="42" rx="4" fill="#15171b" stroke="#2d3038" stroke-width="1.5"/>
    <path d="M203 10 528 140Q536 143 531 155 528 163 520 160L198 47Q186 42 189 25 191 9 203 10Z" fill="url(#fAnt)" stroke="#383c45" stroke-width="1.6"/>
  </g>

  <g id="rear-shoulder-switches">
    <g transform="translate(168 258) rotate(-29)">
      <rect x="-11" y="-10" width="22" height="18" rx="4" fill="url(#fCollar)" stroke="#1e2026" stroke-width="1.2"/>
      <path d="M-9 -6 L-11 -68 Q-11 -75 0 -75 Q11 -75 11 -68 L9 -6 Z" fill="url(#fBtn)" stroke="#393d46" stroke-width="1.5"/>
    </g>
    <g transform="translate(203 246) rotate(-22)">
      <path d="M-9 8 L-10 -46 Q-10 -53 0 -53 Q10 -53 10 -46 L9 8 Z" fill="url(#fBtn)" stroke="#333740" stroke-width="1.4"/>
    </g>
    <g transform="translate(812 248) rotate(20)">
      <path d="M-9 8 L-10 -46 Q-10 -53 0 -53 Q10 -53 10 -46 L9 8 Z" fill="url(#fBtn)" stroke="#333740" stroke-width="1.4"/>
    </g>
    <g transform="translate(852 258) rotate(28)">
      <rect x="-11" y="-10" width="22" height="18" rx="4" fill="url(#fCollar)" stroke="#1e2026" stroke-width="1.2"/>
      <path d="M-9 -6 L-11 -70 Q-11 -77 0 -77 Q11 -77 11 -70 L9 -6 Z" fill="url(#fBtn)" stroke="#393d46" stroke-width="1.5"/>
    </g>
  </g>

  <path d="M205 954Q512 973 819 954L808 984Q512 1004 216 983Z" fill="#0b0c0f" stroke="#282b32" stroke-width="1.6"/>

  <path fill-rule="evenodd" d="M123 389Q123 302 160 270 191 245 350 222L353 201Q353 196 360 195L440 185Q441 179 448 179L660 192Q668 192 668 201L670 220Q819 238 860 263 898 290 899 384L888 870Q886 940 850 955 830 965 808 965L210 965Q150 963 137 900 130 875 130 839Z M293 656H733V902H293Z" fill="url(#fCase)" stroke="url(#fRim)" stroke-width="4"/>
  <path d="M150 628H330Q350 628 365 634 375 637 390 637H640Q655 637 670 631 680 628 696 628H877" fill="none" stroke="#282b32" stroke-width="2"/>

  <g id="top-rotary-pots">
    <ellipse cx="418" cy="218" rx="26" ry="22" fill="#0a0b0e" stroke="#262930" stroke-width="1.6"/>
    <path d="M394 196 V216 A24 20 0 0 0 442 216 V196 Z" fill="#121418" stroke="#2d3139" stroke-width="1.4"/>
    <ellipse cx="416" cy="195" rx="23" ry="18" fill="#1a1d22" stroke="#454a54" stroke-width="1.8"/>
    <line x1="416" y1="195" x2="404" y2="205" stroke="#cfd3dc" stroke-width="2" stroke-linecap="round"/>

    <ellipse cx="606" cy="216" rx="26" ry="22" fill="#0a0b0e" stroke="#262930" stroke-width="1.6"/>
    <path d="M582 193 V214 A24 20 0 0 0 630 214 V193 Z" fill="#121418" stroke="#2d3139" stroke-width="1.4"/>
    <ellipse cx="608" cy="192" rx="23" ry="18" fill="#1a1d22" stroke="#454a54" stroke-width="1.8"/>
    <line x1="608" y1="192" x2="616" y2="177" stroke="#cfd3dc" stroke-width="2" stroke-linecap="round"/>
  </g>

  <g id="front-face-switches">
    <g transform="translate(219 282)">
      <use href="#fSwitchBase"/>
      <g transform="rotate(-22)">
        <rect x="-5" y="-14" width="10" height="16" rx="3" fill="url(#fCollar)"/>
        <path d="M-11 -10 L-13 -64 Q-13 -74 0 -74 Q13 -74 13 -64 L11 -10 Q11 -4 0 -4 Q-11 -4 -11 -10 Z" fill="url(#fBtn)" stroke="#4e535e" stroke-width="1.4"/>
      </g>
    </g>
    <g transform="translate(284 265)">
      <use href="#fSwitchBase"/>
      <g transform="rotate(-21)">
        <rect x="-5" y="-14" width="10" height="16" rx="3" fill="url(#fCollar)"/>
        <path d="M-10 -10 L-13 -92 Q-13 -100 0 -100 Q13 -100 13 -92 L10 -10 Q10 -4 0 -4 Q-10 -4 -10 -10 Z" fill="url(#fBtn)" stroke="#484c56" stroke-width="1.5"/>
      </g>
    </g>
    <g transform="translate(736 263)">
      <use href="#fSwitchBase"/>
      <g transform="rotate(21)">
        <rect x="-5" y="-14" width="10" height="16" rx="3" fill="url(#fCollar)"/>
        <path d="M-10 -10 L-13 -94 Q-13 -102 0 -102 Q13 -102 13 -94 L10 -10 Q10 -4 0 -4 Q-10 -4 -10 -10 Z" fill="url(#fBtn)" stroke="#484c56" stroke-width="1.5"/>
      </g>
    </g>
    <g transform="translate(805 280)">
      <use href="#fSwitchBase"/>
      <g transform="rotate(22)">
        <rect x="-5" y="-14" width="10" height="16" rx="3" fill="url(#fCollar)"/>
        <path d="M-11 -10 L-13 -64 Q-13 -73 0 -73 Q13 -73 13 -64 L11 -10 Q11 -4 0 -4 Q-11 -4 -11 -10 Z" fill="url(#fBtn)" stroke="#484c56" stroke-width="1.5"/>
      </g>
    </g>
  </g>

  <g fill="#7c818c" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="13" font-weight="700" text-anchor="middle">
    <text x="174" y="294">SA</text>
    <text x="331" y="264">SB</text>
    <text x="373" y="216">S1</text>
    <text x="652" y="214">S2</text>
    <text x="692" y="260">SC</text>
    <text x="848" y="294">SD</text>
  </g>

  <text x="512" y="274" text-anchor="middle" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="25" font-style="italic" font-weight="800" letter-spacing="1.5" fill="#9ca1ab">RADIOMASTER</text>
  <rect x="374" y="291" width="38" height="8" rx="4" fill="#d4ff3a" fill-opacity="0.85"/>
  <rect x="422" y="291" width="34" height="8" rx="4" fill="#272a31"/>
  <rect x="468" y="291" width="34" height="8" rx="4" fill="#272a31"/>
  <rect x="514" y="291" width="34" height="8" rx="4" fill="#272a31"/>
  <rect x="560" y="291" width="34" height="8" rx="4" fill="#272a31"/>
  <rect x="606" y="291" width="34" height="8" rx="4" fill="#272a31"/>

  <rect x="444" y="334" width="134" height="70" rx="14" fill="#101216" stroke="#2d3139" stroke-width="2"/>
  <text x="511" y="381" text-anchor="middle" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="33" font-weight="800" fill="#e5e7eb">TX16S</text>

  <path d="M444 425H577Q583 425 583 432V473L565 487V597Q565 605 557 605H468Q460 605 460 597V487L441 473V432Q441 425 444 425Z" fill="#121418" stroke="#2c2f37" stroke-width="2"/>
  <rect x="466" y="461" width="90" height="10" rx="5" fill="#34d399" fill-opacity="0.85"/>
  <rect x="500" y="520" width="24" height="78" rx="5" fill="#1d2026" stroke="#454a54" stroke-width="1.6"/>

  <use href="#fGimbal" transform="translate(283 444)"/>
  <use href="#fGimbal" transform="translate(743 444)"/>

  <rect x="280" y="582" width="68" height="18" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>
  <rect x="675" y="582" width="68" height="18" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>
  <rect x="415" y="340" width="18" height="58" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>
  <rect x="590" y="340" width="18" height="58" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>
  <rect x="415" y="505" width="18" height="62" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>
  <rect x="590" y="505" width="18" height="62" rx="4" fill="#0e1013" stroke="#2b2f37" stroke-width="1.5"/>

  <path d="M150 630H255L247 662Q244 670 235 670H150Z" fill="url(#fShoulderKey)" stroke="#343841" stroke-width="1.6"/>
  <path d="M771 630H877V670H790Q780 670 777 662Z" fill="url(#fShoulderKey)" stroke="#343841" stroke-width="1.6"/>
  <text x="200" y="656" text-anchor="middle" fill="#d4d7de" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="18" font-weight="700">SYS</text>
  <text x="826" y="656" text-anchor="middle" fill="#d4d7de" font-family="Plus Jakarta Sans, Inter, sans-serif" font-size="18" font-weight="700">MDL</text>

  <use href="#fLeftKey" transform="translate(168 698)"/>
  <use href="#fLeftKey" transform="translate(168 750)"/>
  <use href="#fLeftKey" transform="translate(168 802)"/>
  <use href="#fLeftKey" transform="translate(168 854)"/>
  <rect x="786" y="714" width="50" height="142" rx="7" fill="#101216" stroke="#32363f" stroke-width="1.8"/>

  <path fill-rule="evenodd" d="M293 648H731Q752 648 752 670V904Q752 932 725 936 512 948 300 936 273 932 273 904V670Q273 648 293 648Z M293 656H733V902H293Z" fill="#0c0e11" stroke="#30343d" stroke-width="2"/>
</svg>`;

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
      background: radial-gradient(circle at 50% 52%, rgba(11, 12, 15, 0.50) 0%, rgba(7, 8, 10, 0.80) 100%);
      backdrop-filter: blur(3px);
      -webkit-backdrop-filter: blur(3px);
      opacity: 0;
      pointer-events: none;
      transition: opacity 420ms cubic-bezier(0.22, 1, 0.36, 1);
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
      will-change: transform, opacity;
      transition: transform 520ms cubic-bezier(0.22, 1, 0.36, 1), opacity 280ms ease;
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
      transform: translate3d(calc(50vw - 136px), calc(-50vh + 292px), 0px) scale(0.22);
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
      filter: drop-shadow(0 26px 64px rgba(0, 0, 0, 0.85)) drop-shadow(0 6px 18px rgba(0, 0, 0, 0.6));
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

    /* Layer 2a: Expanded Companion-style TX16S lower console SVG */
    .tx16s-svg-console {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      z-index: 2;
      pointer-events: none;
      opacity: 1;
      transition: opacity 320ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #slaprf-tx16s-pip-root.is-docked .tx16s-svg-console {
      opacity: 0;
    }

    /* Layer 2b: Docked Full TX16S SVG aligned so its 440x246 LCD cutout matches the console LCD 1:1 */
    .tx16s-svg-full {
      position: absolute;
      left: -3.011%;
      top: -149.462%;
      width: 105.974%;
      height: 253.449%;
      z-index: 2;
      pointer-events: none;
      opacity: 0;
      transition: opacity 320ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #slaprf-tx16s-pip-root.is-docked .tx16s-svg-full {
      opacity: 1;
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
      top: -756px;
      width: 1064px;
      height: 1286px;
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

  async function mountTx16sPipOverlay(rawCfg) {
    state.pipActive = true;
    const cfg = rawCfg || {};
    if (Array.isArray(cfg.scripts) && cfg.scripts.length > 0) {
      state.scripts = cfg.scripts;
    } else if (!state.scripts || state.scripts.length === 0) {
      const scriptsUrl = cfg.scriptsUrl || "/api/scripts";
      const scrRes = await fetch(scriptsUrl, { cache: "no-store" });
      if (scrRes.ok) {
        const data = await scrRes.json();
        state.scripts = data.scripts || [];
        state.modules = data.modules || {};
      }
    }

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
        <button type="button" class="tx16s-hud-pill is-arm-pill ${armed ? "is-armed" : ""}" data-testid="etx-A-arm" data-pip-hw="arm" aria-label="Toggle TX16S Arm Switch (CH5 Quad Arm)">
          <span class="tx16s-pip-live-dot" style="background:${armed ? "#fbbf24" : "#64748b"};box-shadow:${armed ? "0 0 0 3px rgba(251,191,36,0.22)" : "none"}"></span>
          <span data-pip-arm-text>SF Switch · CH5 ${armed ? "ARMED" : "SAFE"}</span>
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

          <div class="tx16s-svg-console" aria-hidden="true">${TX16S_CONSOLE_SVG}</div>
          <div class="tx16s-svg-full" aria-hidden="true">${TX16S_FULL_SVG}</div>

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
          <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-prev" data-pip-hw="prev" aria-label="Scroll Roller Up" style="left:84.90%;top:23.79%;width:6.73%;height:12.50%"></button>
          <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-enter" data-pip-hw="enter" aria-label="Scroll Roller Press (ENTER)" style="left:84.90%;top:36.29%;width:6.73%;height:16.13%"></button>
          <button type="button" class="tx16s-real-hotspot" data-testid="etx-A-next" data-pip-hw="next" aria-label="Scroll Roller Down" style="left:84.90%;top:52.42%;width:6.73%;height:12.50%"></button>
        </div>
      </div>
    `;

    document.body.appendChild(root);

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
      if (sfTxt) sfTxt.textContent = `SF Switch · CH5 ${slot.ch5Armed ? "ARMED" : "SAFE"}`;
    };

    const syncLinkVisuals = (isOff) => {
      slot.linkOffline = Boolean(isOff);
      root.querySelectorAll("[data-pip-dock-dot]").forEach((d) => d.classList.toggle("is-down", slot.linkOffline));
    };

    const setExpandedState = (nextState) => {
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
          if (sp) sp.textContent = apOn ? "AP ON" : "BP AP";
        }
      },
        authRequired: Boolean(slot.authRequired),
        bootToHome,
        modelName: cfg.modelName || "65MM WHOOP",
        availableScripts: state.scripts,
        initialScriptName: asset.name,
        onScriptSelected: (picked) => {
          slot.scriptName = picked.name;
        },
        paused: false,
        minBackingScale: 3,
        fluidCssSize: true,
        getTargetHeader: () => state.targetUrl.trim(),
        onStatsChanged: () => {},
        onHitboxesChanged: (hbs) => updateHitboxesDom("A", hbs),
        onLinkStateChanged: (isOff) => syncLinkVisuals(isOff),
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
          vm.ch5Armed = !vm.ch5Armed;
          syncArmVisuals(vm.ch5Armed);
          vm.scheduleImmediateStep();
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
        slot.vm.ch5Armed = Boolean(armBool);
        syncArmVisuals(slot.vm.ch5Armed);
        slot.vm.scheduleImmediateStep();
      },
      setOffline: (offBool) => {
        if (!slot.vm) return;
        slot.vm.setLinkOffline(Boolean(offBool));
        syncLinkVisuals(slot.vm.linkOffline);
      },
      configure: async (nextCfg) => {
        await mountTx16sPipOverlay({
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

  function renderStandalonePipStudio() {
    const appEl = document.getElementById("app");
    const targetDisplay = effectiveSlaprfUrl();
    const iframeSrc = `${targetDisplay}/#${state.appRouteHash.startsWith("/") ? state.appRouteHash : "/" + state.appRouteHash}`;
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";
    appEl.innerHTML = `<iframe src="${esc(iframeSrc)}" title="SlapRF Live Workspace" style="position:fixed;inset:0;width:100vw;height:100vh;border:0;background:#0b0c0f;"></iframe>`;
    void mountTx16sPipOverlay({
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

  (async () => {
    if (window.__SLAPRF_EDGETX_PIP_CONFIG) {
      await mountTx16sPipOverlay(window.__SLAPRF_EDGETX_PIP_CONFIG);
      return;
    }
    loadInitialConfig();
    await fetchMetaAndScripts();
    if (state.pipMode) {
      renderStandalonePipStudio();
      return;
    }
    renderStudio();
  })();
})();
