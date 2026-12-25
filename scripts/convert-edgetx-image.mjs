#!/usr/bin/env node
/**
 * Convert high-resolution wallpapers/images for physical EdgeTX Color RGB565 backlit IPS LCDs.
 *
 * Outputs:
 *   - 1x SD-card PNG (`tools/edgetx/SlapRF/img/<name>.png`, 480x212):
 *       Bit-exact RGB565 neutral matte carbon (R5 == B5, G6 == 2*R5 -> 0% blue/green cast)
 *       with 4x4 ordered Bayer dithering on smooth gradients and #D4FF3A neon Volt preservation.
 *   - @3x Simulator Retina PNG (`cmd/edgetx-sim/assets/hires_img/<name>.png`, 1440x636):
 *       Matched matte-carbon curve for crisp Retina display in `cmd/edgetx-sim`.
 *
 * Usage:
 *   # Re-convert all 3 built-in menu wallpapers from tools/edgetx/assets/menu-themes-hires/
 *   node ./scripts/convert-edgetx-image.mjs --all-wallpapers
 *
 *   # Convert any single image into 1x + @3x EdgeTX radio PNGs
 *   node ./scripts/convert-edgetx-image.mjs <inputPath> <outName> [options]
 *     --width <px>        Logical 1x width (default: 480)
 *     --height <px>       Logical 1x height (default: 212)
 *     --anchor "<x% y%>"  CSS object-position crop anchor (default: "50% 50%")
 *     --mode <mode>       matte_carbon (default) | drone_floor
 *     --gain <num>        Midtone brightness multiplier above carbon floor (default: 0.62)
 *     --gamma <num>       Shadow/midtone gamma curve for backlit IPS LCD (default: 1.15)
 *     --neon-gain <num>   Neon Volt (#D4FF3A) brightness multiplier (default: 0.90)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(__dirname, "..");
const HIRES_DIR = path.join(REPO, "tools/edgetx/assets/menu-themes-hires");
const OUT_1X_DIR = path.join(REPO, "tools/edgetx/SlapRF/img");
const OUT_3X_DIR = path.join(REPO, "cmd/edgetx-sim/assets/hires_img");

const CHROME_CANDIDATES = [
  process.env.CHROME_BIN,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "google-chrome",
  "chromium",
].filter(Boolean);

function findChrome() {
  for (const cand of CHROME_CANDIDATES) {
    if (cand.startsWith("/") ? fs.existsSync(cand) : true) {
      try {
        execFileSync(cand, ["--version"], { stdio: "ignore" });
        return cand;
      } catch {
        // try next
      }
    }
  }
  throw new Error("Could not find Chrome/Chromium binary. Set CHROME_BIN to your Chrome executable.");
}

// CRC32 table for lossless sRGB PNG chunks (no Display-P3 / iCCP / gAMA tags)
const crcTab = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTab[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTab[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const tb = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tb, data])), 0);
  return Buffer.concat([len, tb, data, crc]);
}

function decodePngRGB(filePath) {
  const buf = fs.readFileSync(filePath);
  let pos = 8;
  let w = 0;
  let h = 0;
  let colType = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("ascii", pos + 4, pos + 8);
    const chunk = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      w = chunk.readUInt32BE(0);
      h = chunk.readUInt32BE(4);
      colType = chunk[9];
    } else if (type === "IDAT") {
      idat.push(chunk);
    }
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = colType === 6 ? 4 : 3;
  const stride = 1 + w * bpp;
  const rgb = Buffer.alloc(w * h * 3);
  let prev = Buffer.alloc(w * bpp);
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(w * bpp);
    const f = raw[y * stride];
    for (let i = 0; i < w * bpp; i++) {
      const x = raw[y * stride + 1 + i];
      const a = i >= bpp ? row[i - bpp] : 0;
      const b = prev[i];
      const c = i >= bpp ? prev[i - bpp] : 0;
      let v = x;
      if (f === 1) v = (x + a) & 255;
      else if (f === 2) v = (x + b) & 255;
      else if (f === 3) v = (x + ((a + b) >> 1)) & 255;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v = (x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
      row[i] = v;
    }
    for (let x = 0; x < w; x++) {
      const di = (y * w + x) * 3;
      const si = x * bpp;
      rgb[di] = row[si];
      rgb[di + 1] = row[si + 1];
      rgb[di + 2] = row[si + 2];
    }
    prev = row;
  }
  return { w, h, rgb };
}

function encodePngRGB(filePath, w, h, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // 8-bit Truecolor RGB
  const stride = 1 + w * 3;
  const raw = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    raw[y * stride] = 1; // PNG Sub filter
    const rowOff = y * w * 3;
    for (let i = 0; i < w * 3; i++) {
      const prev = i >= 3 ? rgb[rowOff + i - 3] : 0;
      raw[y * stride + 1 + i] = (rgb[rowOff + i] - prev) & 255;
    }
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  fs.writeFileSync(
    filePath,
    Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))])
  );
}

const BAYER4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function cropWithChrome(chromeBin, srcPath, outPath, w, h, dpr, anchor) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>*{margin:0;padding:0;}html,body{width:${w}px;height:${h}px;background:#080808;overflow:hidden;}img{width:${w}px;height:${h}px;object-fit:cover;object-position:${anchor};display:block;}</style></head><body><img src="file://${path.resolve(srcPath)}"></body></html>`;
  const tmpHtml = path.join(os.tmpdir(), `slaprf_etx_${process.pid}_${Math.random().toString(36).slice(2)}.html`);
  fs.writeFileSync(tmpHtml, html);
  try {
    execFileSync(
      chromeBin,
      [
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        `--force-device-scale-factor=${dpr}`,
        `--window-size=${w},${h}`,
        `--screenshot=${outPath}`,
        `file://${tmpHtml}`,
      ],
      { stdio: "ignore" }
    );
  } finally {
    if (fs.existsSync(tmpHtml)) fs.unlinkSync(tmpHtml);
  }
}

function calibratePng(filePath, opts, use565Bayer) {
  const { w, h, rgb } = decodePngRGB(filePath);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const r = rgb[i];
      const g = rgb[i + 1];
      const b = rgb[i + 2];

      if (opts.mode === "drone_floor") {
        const isNeon = g > b + 20;
        if (!isNeon) {
          if (r <= 11 && g <= 11 && b <= 15) {
            rgb[i] = 10;
            rgb[i + 1] = 10;
            rgb[i + 2] = 10;
          } else if (use565Bayer) {
            const lum = 0.35 * r + 0.50 * g + 0.15 * b;
            const stepF = Math.max(1.0, Math.min(31.0, lum / 8.0));
            let k = Math.floor(stepF);
            const thresh = (BAYER4[y & 3][x & 3] + 0.5) / 16.0;
            if (stepF > 1.15 && k < 31 && stepF - k > thresh) k++;
            const v = Math.min(255, k * 8 + 2);
            rgb[i] = v;
            rgb[i + 1] = v;
            rgb[i + 2] = v;
          }
        }
        continue;
      }

      // Default matte_carbon mode: neutral RGB565 greyscale (R5 == B5, G6 == 2*R5) + neon Volt preservation
      const neonScore = Math.max(0, Math.min(1, (g - b - 20) / 34.0));
      const lumRaw = 0.36 * r + 0.52 * g + 0.12 * b;
      const above = Math.max(0, lumRaw - 11.5) / 243.5;
      const curved = 8.0 + Math.pow(above, opts.gamma) * 243.5 * opts.gain;

      if (neonScore > 0.02) {
        const k = Math.min(31, Math.max(1, Math.round(curved) >> 3));
        const base = Math.min(255, k * 8 + 2);
        rgb[i] = Math.round(base * (1 - neonScore) + r * opts.neonGain * neonScore);
        rgb[i + 1] = Math.round(base * (1 - neonScore) + g * opts.neonGain * neonScore);
        rgb[i + 2] = Math.round(base * (1 - neonScore) + Math.min(b * opts.neonGain, base + 8) * neonScore);
      } else if (use565Bayer) {
        const stepF = Math.max(1.0, Math.min(31.0, curved / 8.0));
        let k = Math.floor(stepF);
        if (stepF > 1.12 && k < 31) {
          const thresh = (BAYER4[y & 3][x & 3] + 0.5) / 16.0;
          if (stepF - k > thresh) k++;
        }
        const v = Math.min(255, k * 8 + 2);
        rgb[i] = v;
        rgb[i + 1] = v;
        rgb[i + 2] = v;
      } else {
        const v = Math.min(255, Math.max(10, Math.round(curved)));
        rgb[i] = v;
        rgb[i + 1] = v;
        rgb[i + 2] = v;
      }
    }
  }
  encodePngRGB(filePath, w, h, rgb);
}

function report1xStats(name, p1, p3) {
  const { w, h, rgb } = decodePngRGB(p1);
  let blueBias = 0;
  let greenBias = 0;
  const total = w * h;
  for (let idx = 0; idx < total; idx++) {
    const r = rgb[idx * 3];
    const g = rgb[idx * 3 + 1];
    const b = rgb[idx * 3 + 2];
    if (g > b + 20) continue;
    const r5 = r >> 3;
    const g6 = g >> 2;
    const b5 = b >> 3;
    if (b5 > r5) blueBias++;
    if (g6 !== 2 * r5) greenBias++;
  }
  const kb1 = Math.round(fs.statSync(p1).size / 1024);
  const kb3 = Math.round(fs.statSync(p3).size / 1024);
  console.log(
    `[convert-edgetx-image] ${name}: 1x=${kb1}KB (${w}x${h}) 3x=${kb3}KB | RGB565 blueBias=${((100 * blueBias) / total).toFixed(2)}% greenBias=${((100 * greenBias) / total).toFixed(2)}%`
  );
}

function convertOne(chromeBin, spec) {
  fs.mkdirSync(OUT_1X_DIR, { recursive: true });
  fs.mkdirSync(OUT_3X_DIR, { recursive: true });
  const p1 = path.join(OUT_1X_DIR, `${spec.outName}.png`);
  const p3 = path.join(OUT_3X_DIR, `${spec.outName}.png`);
  cropWithChrome(chromeBin, spec.srcPath, p1, spec.width, spec.height, 1, spec.anchor);
  cropWithChrome(chromeBin, spec.srcPath, p3, spec.width, spec.height, 3, spec.anchor);
  calibratePng(p1, spec, true);
  calibratePng(p3, spec, false);
  report1xStats(spec.outName, p1, p3);
}

const BUILTIN_WALLPAPERS = [
  { srcPath: path.join(HIRES_DIR, "bg_drone_hires.png"), outName: "bg_drone", width: 480, height: 212, anchor: "100% 75%", mode: "drone_floor", gain: 1.0, gamma: 1.0, neonGain: 1.0 },
  { srcPath: path.join(HIRES_DIR, "bg_chrono_hires.jpg"), outName: "bg_chrono", width: 480, height: 212, anchor: "100% 72%", mode: "matte_carbon", gain: 0.62, gamma: 1.15, neonGain: 0.85 },
  { srcPath: path.join(HIRES_DIR, "bg_waves_hires.jpg"), outName: "bg_waves", width: 480, height: 212, anchor: "50% 50%", mode: "matte_carbon", gain: 0.48, gamma: 1.18, neonGain: 1.0 },
];

function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
    console.log("Usage:\n  node ./scripts/convert-edgetx-image.mjs --all-wallpapers\n  node ./scripts/convert-edgetx-image.mjs <inputPath> <outName> [--anchor '50% 50%'] [--gain 0.62] [--gamma 1.15] [--mode matte_carbon|drone_floor]");
    process.exit(0);
  }
  const chromeBin = findChrome();
  if (args.includes("--all-wallpapers")) {
    for (const spec of BUILTIN_WALLPAPERS) convertOne(chromeBin, spec);
    return;
  }
  const [srcPath, outName, ...rest] = args;
  if (!srcPath || !outName) {
    console.error("Error: provide <inputPath> and <outName> (or --all-wallpapers).");
    process.exit(1);
  }
  const spec = { srcPath, outName, width: 480, height: 212, anchor: "50% 50%", mode: "matte_carbon", gain: 0.62, gamma: 1.15, neonGain: 0.90 };
  for (let i = 0; i < rest.length; i += 2) {
    const k = rest[i];
    const v = rest[i + 1];
    if (k === "--width") spec.width = Number(v);
    else if (k === "--height") spec.height = Number(v);
    else if (k === "--anchor") spec.anchor = v;
    else if (k === "--mode") spec.mode = v;
    else if (k === "--gain") spec.gain = Number(v);
    else if (k === "--gamma") spec.gamma = Number(v);
    else if (k === "--neon-gain") spec.neonGain = Number(v);
  }
  convertOne(chromeBin, spec);
}

main();
