/**
 * SlapRF Link Radio Flasher service:
 *   1. TX Backpack (ESP8285): fetches `slaprf-radio-link-backpack.bin`, optionally appends the
 *      512-byte ExpressLRS UnifiedConfiguration JSON tail (UID + Wi-Fi credentials), and flashes
 *      either over EdgeTX USB Serial (VCP) passthrough (`serialpassthrough rfmod 0 460800`) or
 *      direct USB-UART using vendored `esptool-js`.
 *   2. EdgeTX Lua App (`SlapRF.lua` + `SlapRF/*.lua`): fetches `slaprf-edgetx-lua.json`, writes
 *      directly to the radio SD card via the File System Access API (`showDirectoryPicker`) while
 *      removing stale `.luac` and macOS `._*` files, or builds a zero-dependency `.zip` download.
 */
import { parseOrDeriveElrsUid } from "../core/elrs_uid";
import { ESPLoader, Transport } from "../vendor/esptool-js/esptool.js";
import { resolveBackendUrl } from "./capabilities";
import { FlashProgress, ProgressCallback, getFirmwareBaseDir } from "./esp_flasher";
import { WebSerialPort, hasBrowserWebSerial } from "./esptool_flasher";

export const RADIO_BACKPACK_IMAGE_NAME = "slaprf-radio-link-backpack.bin";
export const EDGETX_LUA_BUNDLE_NAME = "slaprf-edgetx-lua.json";

export type BackpackConnectionMode = "edgetx_vcp" | "direct_uart";

export interface BackpackFlashConfig {
  connectionMode: BackpackConnectionMode;
  bindingPhrase?: string;
  wifiSsid?: string;
  wifiPass?: string;
}

export interface EdgeTXLuaFile {
  path: string;
  content: string;
}

export interface EdgeTXLuaBundle {
  version: string;
  files: EdgeTXLuaFile[];
}

export interface LuaInstallResult {
  filesWritten: number;
  staleRemoved: number;
  targetPath: string;
}

export interface DirectoryHandleLike {
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>;
  entries(): AsyncIterableIterator<[string, { kind: "file" | "directory"; name: string }]>;
}

export interface FileHandleLike {
  createWritable(): Promise<{ write(data: string | Uint8Array): Promise<void>; close(): Promise<void> }>;
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

function radioAssetUrl(filename: string): string {
  const base = getFirmwareBaseDir();
  if (base.startsWith("http://") || base.startsWith("https://") || base.startsWith("/")) {
    return `${base}/${filename}`;
  }
  return resolveBackendUrl(`/firmware/${filename}`);
}

export function supportsDirectoryPicker(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function"
  );
}

/**
 * Appends a 512-byte zero-padded ExpressLRS UnifiedConfiguration JSON tail right after the
 * 4-byte-aligned ESP8285 firmware image so `loadConfiguration()` in `slaprf_radio_link_backpack`
 * imports the binding UID and/or Wi-Fi credentials automatically on first boot.
 */
export function appendBackpackConfigTail(
  baseBin: Uint8Array,
  cfg: Pick<BackpackFlashConfig, "bindingPhrase" | "wifiSsid" | "wifiPass">,
  discriminator?: number
): Uint8Array {
  const phrase = (cfg.bindingPhrase || "").trim();
  const ssid = (cfg.wifiSsid || "").trim();
  const pass = cfg.wifiPass || "";

  const payload: Record<string, unknown> = {};
  if (phrase) {
    const parsed = parseOrDeriveElrsUid(phrase);
    if (parsed.uid && parsed.uid.length === 12) {
      const uidBytes: number[] = [];
      for (let i = 0; i < 6; i++) {
        uidBytes.push(parseInt(parsed.uid.slice(i * 2, i * 2 + 2), 16));
      }
      payload.uid = uidBytes;
    }
  }
  if (ssid) {
    payload["wifi-ssid"] = ssid;
    if (pass) payload["wifi-password"] = pass;
  }

  if (Object.keys(payload).length === 0) {
    return baseBin;
  }

  payload["flash-discriminator"] =
    discriminator && discriminator > 0 ? Math.floor(discriminator) : Math.max(1, Math.floor(Date.now() / 1000));

  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  if (jsonBytes.length > 511) {
    throw new Error("Backpack configuration exceeds 512-byte flash tail limit.");
  }

  const alignedLen = (baseBin.length + 3) & ~3;
  const out = new Uint8Array(alignedLen + 512);
  out.fill(0xff, 0, alignedLen);
  out.set(baseBin, 0);
  out.fill(0x00, alignedLen);
  out.set(jsonBytes, alignedLen);
  return out;
}

export async function fetchRadioBackpackBin(): Promise<Uint8Array> {
  const url = radioAssetUrl(RADIO_BACKPACK_IMAGE_NAME);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Could not download ${RADIO_BACKPACK_IMAGE_NAME} (HTTP ${res.status}).`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length < 4096 || buf[0] !== 0xe9) {
    throw new Error(`Invalid ESP8285 firmware image (${buf.length} bytes).`);
  }
  return buf;
}

export async function fetchEdgeTXLuaBundle(): Promise<EdgeTXLuaBundle> {
  const url = radioAssetUrl(EDGETX_LUA_BUNDLE_NAME);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Could not download ${EDGETX_LUA_BUNDLE_NAME} (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as EdgeTXLuaBundle;
  if (!data || !Array.isArray(data.files) || data.files.length === 0) {
    throw new Error("EdgeTX Lua bundle is empty.");
  }
  return data;
}

function uint8ToBinaryString(bytes: Uint8Array): string {
  let out = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return out;
}

/**
 * Flashes the SlapRF Link ESP8285 TX Backpack over WebSerial using `esptool-js`.
 * In `edgetx_vcp` mode, opens the radio's EdgeTX CLI port at 115200 baud, sends
 * `serialpassthrough rfmod 0 460800`, and then connects `esptool-js` to the ESP8285 bootloader.
 */
export async function flashRadioBackpackWithEsptool(
  cfg: BackpackFlashConfig,
  onProgress: ProgressCallback
): Promise<{ chipName: string; bytesWritten: number }> {
  if (!hasBrowserWebSerial()) {
    throw new Error("Flashing over USB requires Chrome, Edge, or Opera on a desktop computer.");
  }

  onProgress({ stage: "connecting", percent: 4, detail: "Downloading SlapRF Link backpack firmware…" });
  const baseBin = await fetchRadioBackpackBin();
  const image = appendBackpackConfigTail(baseBin, cfg);

  const serial = (navigator as unknown as {
    serial: { requestPort(opts?: Record<string, unknown>): Promise<WebSerialPort> };
  }).serial;

  onProgress({
    stage: "connecting",
    percent: 8,
    detail:
      cfg.connectionMode === "edgetx_vcp"
        ? "Select your EdgeTX radio (USB Serial VCP) port…"
        : "Select the USB-UART adapter port…",
  });
  // Do not filter by Espressif VID: EdgeTX radios enumerate as STM32 Virtual COM Port (0x0483:0x5740).
  const port = await serial.requestPort({});

  if (cfg.connectionMode === "edgetx_vcp") {
    onProgress({
      stage: "connecting",
      percent: 14,
      detail: "Entering EdgeTX internal RF passthrough (460800 baud)…",
    });
    await port.open({ baudRate: 115200, bufferSize: 16384 });
    try {
      const writer = port.writable?.getWriter();
      if (writer) {
        const enc = new TextEncoder();
        await writer.write(enc.encode("\r\n"));
        await sleep(120);
        await writer.write(enc.encode("serialpassthrough rfmod 0 460800\r\n"));
        writer.releaseLock();
      }
      await sleep(350);
    } finally {
      await port.close().catch(() => {});
    }
    await sleep(150);
  }

  const transport = new Transport(port as unknown as ConstructorParameters<typeof Transport>[0], false);
  const romBaud = cfg.connectionMode === "edgetx_vcp" ? 460800 : 115200;
  const flashBaud = 460800;
  const loader = new ESPLoader({
    transport,
    baudrate: flashBaud,
    romBaudrate: romBaud,
    terminal: {
      clean() {},
      write() {},
      writeLine() {},
    },
  });

  try {
    onProgress({ stage: "connecting", percent: 20, detail: "Syncing with ESP8285 backpack bootloader…" });
    const mode = cfg.connectionMode === "edgetx_vcp" ? "no_reset" : "default_reset";
    const chipName = await loader.main(mode);
    onProgress({ stage: "erasing", percent: 28, detail: `Connected to ${chipName}. Writing firmware…` });

    const dataStr = uint8ToBinaryString(image);
    await loader.writeFlash({
      fileArray: [{ data: dataStr, address: 0x0 }],
      flashSize: "keep",
      flashMode: "dout",
      flashFreq: "40m",
      eraseAll: false,
      compress: true,
      reportProgress: (_fileIdx: number, written: number, total: number) => {
        const frac = total > 0 ? Math.min(1, written / total) : 0;
        const pct = Math.round(28 + frac * 68);
        onProgress({
          stage: "writing",
          percent: pct,
          detail: `Flashing ESP8285 backpack (${Math.round(frac * 100)}%)…`,
        });
      },
    });

    onProgress({ stage: "verifying", percent: 97, detail: "Resetting backpack…" });
    await loader.after("hard_reset").catch(() => {});
    onProgress({
      stage: "done",
      percent: 100,
      detail: `Flashed ${Math.round(image.length / 1024)} KB to ${chipName}. Power-cycle the radio.`,
    });
    return { chipName, bytesWritten: image.length };
  } finally {
    await transport.disconnect().catch(() => {});
    await port.close().catch(() => {});
  }
}

/**
 * Installs `SlapRF.lua` and `SlapRF/*.lua` onto a user-selected EdgeTX SD card directory handle,
 * automatically cleaning stale `SlapRF*.luac` bytecode files and macOS `._*` AppleDouble files.
 */
export async function installEdgeTXLuaToDirectory(
  pickedDir: DirectoryHandleLike,
  bundle: EdgeTXLuaBundle,
  onProgress?: (progress: FlashProgress) => void
): Promise<LuaInstallResult> {
  onProgress?.({ stage: "connecting", percent: 5, detail: `Inspecting ${pickedDir.name}…` });

  // Support picking SD card root (`NO NAME` / `EDGETX`), `SCRIPTS`, or `SCRIPTS/TOOLS` directly.
  const upperName = (pickedDir.name || "").toUpperCase();
  let toolsDir: DirectoryHandleLike;
  let targetPath: string;
  if (upperName === "TOOLS") {
    toolsDir = pickedDir;
    targetPath = pickedDir.name;
  } else if (upperName === "SCRIPTS") {
    toolsDir = await pickedDir.getDirectoryHandle("TOOLS", { create: true });
    targetPath = `${pickedDir.name}/TOOLS`;
  } else {
    const scriptsDir = await pickedDir.getDirectoryHandle("SCRIPTS", { create: true });
    toolsDir = await scriptsDir.getDirectoryHandle("TOOLS", { create: true });
    targetPath = `${pickedDir.name}/SCRIPTS/TOOLS`;
  }

  const slaprfSubdir = await toolsDir.getDirectoryHandle("SlapRF", { create: true });

  // Clean stale .luac bytecode caches and macOS ._ AppleDouble files in TOOLS and TOOLS/SlapRF.
  let staleRemoved = 0;
  onProgress?.({ stage: "erasing", percent: 15, detail: "Clearing cached .luac bytecode files…" });
  for (const dir of [toolsDir, slaprfSubdir]) {
    const toRemove: string[] = [];
    for await (const [name, entry] of dir.entries()) {
      if (entry.kind !== "file") continue;
      const lower = name.toLowerCase();
      const isStaleLuac = lower.endsWith(".luac") && (dir === slaprfSubdir || lower.startsWith("slaprf"));
      const isAppleDouble = name.startsWith("._") && (dir === slaprfSubdir || lower.includes("slaprf"));
      if (isStaleLuac || isAppleDouble) {
        toRemove.push(name);
      }
    }
    for (const name of toRemove) {
      await dir.removeEntry(name).catch(() => {});
      staleRemoved++;
    }
  }

  let filesWritten = 0;
  const total = bundle.files.length;
  for (let i = 0; i < total; i++) {
    const f = bundle.files[i];
    const rel = f.path.replace(/^SCRIPTS\/TOOLS\//i, "");
    const parts = rel.split("/").filter(Boolean);
    const fileName = parts[parts.length - 1];
    let dir = toolsDir;
    for (let d = 0; d < parts.length - 1; d++) {
      dir = await dir.getDirectoryHandle(parts[d], { create: true });
    }
    const pct = Math.round(20 + ((i + 1) / total) * 78);
    onProgress?.({
      stage: "writing",
      percent: pct,
      detail: `Writing ${rel} (${i + 1}/${total})…`,
    });
    const fh = await dir.getFileHandle(fileName, { create: true });
    const writable = await fh.createWritable();
    await writable.write(f.content);
    await writable.close();
    filesWritten++;
  }

  onProgress?.({
    stage: "done",
    percent: 100,
    detail: `Installed ${filesWritten} Lua files to ${targetPath}.`,
  });
  return { filesWritten, staleRemoved, targetPath };
}

/* ---- Zero-dependency uncompressed ZIP builder for browser fallback downloads ---- */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds an uncompressed (`STORE`) ZIP archive containing `SCRIPTS/TOOLS/SlapRF.lua` and all
 * `SCRIPTS/TOOLS/SlapRF/*.lua` modules for browsers without the File System Access API.
 */
export function buildEdgeTXLuaZip(bundle: EdgeTXLuaBundle): Uint8Array {
  const enc = new TextEncoder();
  const entries = bundle.files.map((f) => {
    const nameBytes = enc.encode(f.path);
    const dataBytes = enc.encode(f.content);
    return { nameBytes, dataBytes, crc: crc32(dataBytes), offset: 0 };
  });

  let localTotal = 0;
  let centralTotal = 0;
  for (const e of entries) {
    e.offset = localTotal;
    localTotal += 30 + e.nameBytes.length + e.dataBytes.length;
    centralTotal += 46 + e.nameBytes.length;
  }

  const out = new Uint8Array(localTotal + centralTotal + 22);
  const view = new DataView(out.buffer);
  let pos = 0;

  for (const e of entries) {
    view.setUint32(pos, 0x04034b50, true); // Local file header signature
    view.setUint16(pos + 4, 20, true); // Version needed
    view.setUint16(pos + 6, 0, true); // Flags
    view.setUint16(pos + 8, 0, true); // Compression: STORE
    view.setUint16(pos + 10, 0, true); // Mod time
    view.setUint16(pos + 12, 0, true); // Mod date
    view.setUint32(pos + 14, e.crc, true);
    view.setUint32(pos + 18, e.dataBytes.length, true);
    view.setUint32(pos + 22, e.dataBytes.length, true);
    view.setUint16(pos + 26, e.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true);
    out.set(e.nameBytes, pos + 30);
    out.set(e.dataBytes, pos + 30 + e.nameBytes.length);
    pos += 30 + e.nameBytes.length + e.dataBytes.length;
  }

  const centralStart = pos;
  for (const e of entries) {
    view.setUint32(pos, 0x02014b50, true); // Central directory signature
    view.setUint16(pos + 4, 20, true); // Version made by
    view.setUint16(pos + 6, 20, true); // Version needed
    view.setUint16(pos + 8, 0, true);
    view.setUint16(pos + 10, 0, true); // STORE
    view.setUint16(pos + 12, 0, true);
    view.setUint16(pos + 14, 0, true);
    view.setUint32(pos + 16, e.crc, true);
    view.setUint32(pos + 20, e.dataBytes.length, true);
    view.setUint32(pos + 24, e.dataBytes.length, true);
    view.setUint16(pos + 28, e.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true);
    view.setUint16(pos + 32, 0, true);
    view.setUint16(pos + 34, 0, true);
    view.setUint16(pos + 36, 0, true);
    view.setUint32(pos + 38, 0, true);
    view.setUint32(pos + 42, e.offset, true);
    out.set(e.nameBytes, pos + 46);
    pos += 46 + e.nameBytes.length;
  }

  view.setUint32(pos, 0x06054b50, true); // End of central directory
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, entries.length, true);
  view.setUint16(pos + 10, entries.length, true);
  view.setUint32(pos + 12, centralTotal, true);
  view.setUint32(pos + 16, centralStart, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}
