// EdgeTX LCD constants, icons, 5x7 font, and pure protocol/UI helpers.

export const STORAGE_KEY = "slaprf.sim.edgetx.config.v1";
export const THEME_KEY = "slaprf.ui.theme.v1";

export const FLAG_BLINK = 0x0001;
export const FLAG_INVERS = 0x0002;
export const FLAG_RIGHT = 0x0004;
export const FLAG_ERASE = 0x0008;
export const FLAG_MONO_BOLD = 0x0080;
// EdgeTX 2.10 Color LCD font index enum (gui/colorlcd/fonts.h: FONT_IDX << 8).
// Note: On Color LCD, BOLD is index 1 (0x0100), NOT a bitflag — adding BOLD to SMLSIZE (0x0300)
// produces 0x0400 (MIDSIZE)!
export const FLAG_COLOR_BOLD = 0x0100;
export const FLAG_TINSIZE = 0x0200;
export const FLAG_SMLSIZE = 0x0300;
export const FLAG_MIDSIZE = 0x0400;
export const FLAG_DBLSIZE = 0x0500;
export const FLAG_XXLSIZE = 0x0600;
export const FLAG_FONT_MASK = 0x0700;
export const FLAG_CENTER = 0x0800;
export const FLAG_FIXEDWIDTH = 0x1000;
export const FLAG_FORCE = 0x4000;
export const FLAG_CUSTOM_COLOR = 0x8000;
// Separate SOLID sentinel (0x10000) so passing SOLID to fillRect/drawRect never collides with ERASE (0x08) or INVERS (0x02)!
export const PATTERN_SOLID = 0x10000;
export const PATTERN_DOTTED = 0x55;

export const EDGETX_EVENTS = {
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

// Authentic physical OLED & transmissive/transflective FSTN LCD palettes
// (boxer_lcd calibrated directly from physical RadioMaster Boxer 128x64 backlit FSTN LCD measurements)
export const MONO_PALETTES = {
  boxer_lcd:   { bg: "#f0efe6", fg: "#354196", pixelOff: "rgba(53,65,150,0.035)", seamOn: "rgba(240,239,230,0.13)" },
  white_oled:  { bg: "#090b0f", fg: "#f1f5f9", pixelOff: "rgba(255,255,255,0.02)", seamOn: "rgba(9,11,15,0.14)" },
  ice_blue:    { bg: "#08131f", fg: "#8be0ff", pixelOff: "rgba(139,224,255,0.025)", seamOn: "rgba(8,19,31,0.14)" },
  amber:       { bg: "#140d04", fg: "#ffb82e", pixelOff: "rgba(255,184,46,0.025)", seamOn: "rgba(20,13,4,0.14)" },
  classic_lcd: { bg: "#96a888", fg: "#141d11", pixelOff: "rgba(20,29,17,0.05)", seamOn: "rgba(150,168,136,0.13)" },
};

export const BAND_LETTERS = { 1: "R", 2: "F", 3: "E", 4: "A", 5: "I", 6: "B" };

export interface RadioSwitchDef {
  id: string;
  label: string;
  kind: "momentary" | "2pos" | "3pos";
}

export const RADIO_SWITCHES: Record<string, RadioSwitchDef[]> = {
  tx16s_color: [
    { id: "sa", label: "SA", kind: "3pos" },
    { id: "sb", label: "SB", kind: "3pos" },
    { id: "sc", label: "SC", kind: "3pos" },
    { id: "sd", label: "SD", kind: "3pos" },
    { id: "se", label: "SE", kind: "3pos" },
    { id: "sf", label: "SF", kind: "2pos" },
    { id: "sg", label: "SG", kind: "3pos" },
    { id: "sh", label: "SH", kind: "momentary" },
  ],
  boxer_mono: [
    { id: "sa", label: "SA", kind: "2pos" },
    { id: "sb", label: "SB", kind: "3pos" },
    { id: "sc", label: "SC", kind: "3pos" },
    { id: "sd", label: "SD", kind: "momentary" },
    { id: "se", label: "SE", kind: "2pos" },
    { id: "sf", label: "SF", kind: "momentary" },
  ],
  x9d_mono: [
    { id: "sa", label: "SA", kind: "3pos" },
    { id: "sb", label: "SB", kind: "3pos" },
    { id: "sc", label: "SC", kind: "3pos" },
    { id: "sd", label: "SD", kind: "3pos" },
    { id: "se", label: "SE", kind: "3pos" },
    { id: "sf", label: "SF", kind: "2pos" },
    { id: "sg", label: "SG", kind: "3pos" },
    { id: "sh", label: "SH", kind: "momentary" },
  ],
};

export function getRadioSwitches(formFactor: string): RadioSwitchDef[] {
  return RADIO_SWITCHES[formFactor] || RADIO_SWITCHES.tx16s_color;
}

export const PRESET_RADIO_UIDS = [
  { uid: "44F381E29B0D", label: "Radio #1 (44:F3:81:E2:9B:0D)" },
  { uid: "9A12C07741E2", label: "Radio #2 (9A:12:C0:77:41:E2)" },
  { uid: "18E455B9021C", label: "Radio #3 (18:E4:55:B9:02:1C)" },
  { uid: "7C00FF31A844", label: "Radio #4 (7C:00:FF:31:A8:44)" },
  { uid: "62A8D1045F10", label: "Radio #5 (62:A8:D1:04:5F:10)" },
  { uid: "2CE94088B732", label: "Radio #6 (2C:E9:40:88:B7:32)" },
];

// Crisp SlapRF SVG icons (2px geometric stroke matching web/src/core/icons.ts)
export const svgIcon = (body: string, size = 15): string =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" aria-hidden="true">${body}</svg>`;

export const ICONS = {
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
  externalLink: (s = 13) => svgIcon(`<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>`, s),
  plus:         (s = 13) => svgIcon(`<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>`, s),
  trash:        (s = 14) => svgIcon(`<path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M10 11v6M14 11v6"/>`, s),
  pencil:       (s = 15) => svgIcon(`<path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/>`, s),
  check:        (s = 15) => svgIcon(`<path d="M20 6 9 17l-5-5"/>`, s),
  globe:        (s = 14) => svgIcon(`<circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>`, s),
};

// Authentic hardware 5x7 SSD1306 / ST7565 / EdgeTX 1-bit pixel font (ASCII 32..126, 5 columns x 7 rows, bit 0 = top row)
export const FONT_5X7 = [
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

export function esc(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function slugify(raw: unknown): string {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function lintEdgeTXLua52Compatibility(source: string): string | null {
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

export function crc8DvbS2(bytes: Uint8Array | number[]): number {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let b = 0; b < 8; b++) {
      crc = (crc & 0x80) !== 0 ? ((crc << 1) ^ 0xd5) & 0xff : (crc << 1) & 0xff;
    }
  }
  return crc;
}

export function decodeFlagsToRgbCss(flags: number): string {
  if ((flags & FLAG_CUSTOM_COLOR) !== 0) {
    const rgb565 = (flags >>> 16) & 0xffff;
    const r = Math.round((((rgb565 >>> 11) & 0x1f) * 255) / 31);
    const g = Math.round((((rgb565 >>> 5) & 0x3f) * 255) / 63);
    const b = Math.round(((rgb565 & 0x1f) * 255) / 31);
    return `rgb(${r},${g},${b})`;
  }
  return "#f1f5f9";
}

let sharedAudioCtx: AudioContext | null = null;
let audioGestureUnlockInstalled = false;
const decodedAudioBufCache = new Map<string, Promise<AudioBuffer | null>>();

export function getSimAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!sharedAudioCtx) sharedAudioCtx = new Ctor();
    if (sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch (_) {
    return null;
  }
}

export function installSimAudioGestureUnlock(isMuted: () => boolean): void {
  if (audioGestureUnlockInstalled || typeof window === "undefined") return;
  audioGestureUnlockInstalled = true;
  const unlock = () => {
    if (isMuted()) return;
    const ctx = getSimAudioContext();
    if (ctx && ctx.state === "running") {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      window.removeEventListener("touchstart", unlock, true);
    }
  };
  window.addEventListener("pointerdown", unlock, true);
  window.addEventListener("keydown", unlock, true);
  window.addEventListener("touchstart", unlock, true);
}

export async function playWebAudioUrl(url: string, muted: boolean): Promise<void> {
  if (muted || !url || typeof window === "undefined") return;
  const ctx = getSimAudioContext();
  if (!ctx || typeof fetch !== "function") {
    if (typeof Audio !== "undefined") {
      await new Promise<void>((resolve) => {
        try {
          const a = new Audio(url);
          a.onended = () => resolve();
          a.onerror = () => resolve();
          a.play().catch(() => resolve());
        } catch (_) {
          resolve();
        }
      });
    }
    return;
  }
  let bufPromise = decodedAudioBufCache.get(url);
  if (!bufPromise) {
    bufPromise = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((raw) => ctx.decodeAudioData(raw))
      .catch(() => null);
    decodedAudioBufCache.set(url, bufPromise);
  }
  const audioBuf = await bufPromise;
  if (!audioBuf) {
    decodedAudioBufCache.delete(url);
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      gain.gain.value = 0.95;
      src.buffer = audioBuf;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.onended = () => resolve();
      src.start();
    } catch (_) {
      resolve();
    }
  });
}

export function playWebBeep(freqHz: number, durationMs: number, muted: boolean): void {
  if (muted || typeof window === "undefined") return;
  try {
    const ctx = getSimAudioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = Math.max(120, Math.min(4000, freqHz || 1000));
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    const dur = Math.max(0.02, Math.min(0.4, (durationMs || 50) / 1000));
    const peakGain = (durationMs || 50) >= 60 ? 0.22 : 0.07;
    gain.gain.setValueAtTime(peakGain, now);
    gain.gain.setValueAtTime(peakGain, now + dur * 0.65);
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
export function deriveElrsUidHex(phrase: string): string {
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

export const DEMO_PILOT_PHRASES: Record<string, string> = {
  FAERRY: "faerryfpv",
  MeWo: "mewofpv",
  Din: "dinfpv",
  BigRamon: "bigramonfpv",
  Red5: "red5fpv",
  SwampDog: "swampdogfpv",
  Morbid: "morbidfpv",
  OneEye: "oneeyefpv",
};

const KNOWN_PHRASES_STORAGE_KEY = "slaprf_etx_known_phrases_v1";
const BUILTIN_UID_TO_PHRASE: Record<string, string> = (() => {
  const m: Record<string, string> = {};
  for (const ph of [
    ...Object.values(DEMO_PILOT_PHRASES),
    "kyosanymfpv",
    "freelovefpv",
    "slaprf-test",
  ]) {
    m[deriveElrsUidHex(ph)] = ph;
  }
  return m;
})();

export function normalizeElrsUidHex(raw?: string): string {
  return String(raw || "").replace(/[^0-9a-fA-F]/g, "").toUpperCase();
}

export function formatElrsUidColon(raw?: string): string {
  const clean = normalizeElrsUidHex(raw);
  if (clean.length !== 12) return clean;
  return clean.match(/.{2}/g)!.join(":");
}

export function defaultDemoPhraseForCallsign(callsign: string): string {
  if (DEMO_PILOT_PHRASES[callsign]) return DEMO_PILOT_PHRASES[callsign];
  const base = String(callsign || "pilot").toLowerCase().replace(/[^a-z0-9]/g, "") || "pilot";
  return `${base}fpv`;
}

export function rememberPhraseForUid(uidHex: string, phrase: string): void {
  const uid = normalizeElrsUidHex(uidHex);
  const ph = String(phrase || "").trim();
  if (uid.length !== 12 || !ph) return;
  BUILTIN_UID_TO_PHRASE[uid] = ph;
  try {
    const raw = localStorage.getItem(KNOWN_PHRASES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    parsed[uid] = ph;
    localStorage.setItem(KNOWN_PHRASES_STORAGE_KEY, JSON.stringify(parsed));
  } catch (_) {}
}

export function lookupKnownPhraseForUid(uidHex: string): string {
  const uid = normalizeElrsUidHex(uidHex);
  if (uid.length !== 12) return "";
  if (BUILTIN_UID_TO_PHRASE[uid]) return BUILTIN_UID_TO_PHRASE[uid];
  try {
    const raw = localStorage.getItem(KNOWN_PHRASES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed?.[uid] === "string") return parsed[uid];
    }
  } catch (_) {}
  return "";
}

