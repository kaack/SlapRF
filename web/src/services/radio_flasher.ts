/**
 * SlapRF Link Radio Flasher service:
 *   1. TX Backpack (`ESP8285` or `ESP32-C3`): selects the right firmware image based on the chosen
 *      EdgeTX radio model, optionally appends the 512-byte ExpressLRS UnifiedConfiguration JSON tail
 *      (UID derived from binding phrase), and flashes over EdgeTX USB Serial (VCP) passthrough
 *      (`serialpassthrough rfmod 0 460800`) using vendored `esptool-js`.
 *   2. EdgeTX Lua App (`SlapRF.lua` + `SlapRF/*.lua`): fetches `slaprf-edgetx-lua.json`, writes
 *      directly to the radio SD card via the File System Access API (`showDirectoryPicker`) while
 *      removing stale `.luac` and macOS `._*` files, or builds a zero-dependency `.zip` download.
 */
import { parseOrDeriveElrsUid } from "../core/elrs_uid";
import { ESPLoader, FlashOptions, Transport } from "../vendor/esptool-js/esptool.js";
import { resolveBackendUrl } from "./capabilities";
import { FlashProgress, ProgressCallback, getFirmwareBaseDir } from "./esp_flasher";
import { WebSerialPort, hasBrowserWebSerial } from "./esptool_flasher";

export const RADIO_BACKPACK_ESP8285_IMAGE_NAME = "slaprf-radio-link-backpack.bin";
export const RADIO_BACKPACK_ESP32C3_IMAGE_NAME = "slaprf-radio-link-backpack-c3.bin";
export const EDGETX_LUA_BUNDLE_NAME = "slaprf-edgetx-lua.json";

export type RadioBackpackChip = "esp8285" | "esp32c3";
export type SupportedRadioId =
  | "tx16s_mk2"
  | "tx16s_mk3"
  | "tx15"
  | "boxer"
  | "gx12"
  | "zorro"
  | "pocket"
  | "tx12_mk2"
  | "gx15"
  | "jumper_t15"
  | "jumper_t15_duo"
  | "jumper_t14"
  | "jumper_t12_max"
  | "jumper_t18_duo"
  | "jumper_t22_duo"
  | "helloradio_v16"
  | "helloradio_v15"
  | "helloradio_v14";

export interface SupportedBackpackRadio {
  id: SupportedRadioId;
  vendor: string;
  name: string;
  screenNote: string;
  chip: RadioBackpackChip;
  chipLabel: "ESP8285" | "ESP32-C3";
  imageName: string;
  keywords?: string;
}

export const SUPPORTED_BACKPACK_RADIOS: readonly SupportedBackpackRadio[] = [
  {
    id: "tx16s_mk2",
    vendor: "RadioMaster",
    name: "RadioMaster TX16S MKII",
    screenNote: '4.3" IPS Touch · 480×272',
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
    keywords: "mk2 mark ii color",
  },
  {
    id: "tx16s_mk3",
    vendor: "RadioMaster",
    name: "RadioMaster TX16S MK3",
    screenNote: '5.0" IPS Touch · 800×480',
    chip: "esp32c3",
    chipLabel: "ESP32-C3",
    imageName: RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
    keywords: "mkiii mark iii lr1121 gemini dual-band color",
  },
  {
    id: "tx15",
    vendor: "RadioMaster",
    name: "RadioMaster TX15",
    screenNote: '3.5" IPS Touch · 480×320',
    chip: "esp32c3",
    chipLabel: "ESP32-C3",
    imageName: RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
    keywords: "dual-band color",
  },
  {
    id: "boxer",
    vendor: "RadioMaster",
    name: "RadioMaster Boxer",
    screenNote: '2.0" Monochrome LCD · 128×64',
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
    keywords: "crush max",
  },
  {
    id: "gx12",
    vendor: "RadioMaster",
    name: "RadioMaster GX12",
    screenNote: '2.4" Monochrome OLED · 128×64',
    chip: "esp32c3",
    chipLabel: "ESP32-C3",
    imageName: RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
    keywords: "gemini x-band dual-band",
  },
  {
    id: "zorro",
    vendor: "RadioMaster",
    name: "RadioMaster Zorro",
    screenNote: '1.8" Monochrome LCD · 128×64',
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
  },
  {
    id: "pocket",
    vendor: "RadioMaster",
    name: "RadioMaster Pocket",
    screenNote: '1.7" Monochrome LCD · 128×64',
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
    keywords: "crush",
  },
  {
    id: "tx12_mk2",
    vendor: "RadioMaster",
    name: "RadioMaster TX12 MKII",
    screenNote: '1.7" Monochrome LCD · 128×64',
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
    keywords: "mk2",
  },
  {
    id: "gx15",
    vendor: "RadioMaster",
    name: "RadioMaster GX15",
    screenNote: '3.5" IPS Touch · 480×320',
    chip: "esp32c3",
    chipLabel: "ESP32-C3",
    imageName: RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
    keywords: "gemini color",
  },
  {
    id: "jumper_t15",
    vendor: "Jumper",
    name: "Jumper T15",
    screenNote: '3.5" IPS Touch · 480×320',
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
    keywords: "t-15 aion color",
  },
  {
    id: "jumper_t15_duo",
    vendor: "Jumper",
    name: "Jumper T15 DUO",
    screenNote: '3.5" IPS Touch · 480×320',
    chip: "esp32c3",
    chipLabel: "ESP32-C3",
    imageName: RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
    keywords: "t-15 duo aion lr1121 dual-band color",
  },
  {
    id: "jumper_t18_duo",
    vendor: "Jumper",
    name: "Jumper T18 DUO",
    screenNote: '4.3" IPS Touch · 480×272',
    chip: "esp32c3",
    chipLabel: "ESP32-C3",
    imageName: RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
    keywords: "t-18 duo aion dual-band color",
  },
  {
    id: "jumper_t22_duo",
    vendor: "Jumper",
    name: "Jumper T22 DUO",
    screenNote: '3.5" IPS Touch · 480×320',
    chip: "esp32c3",
    chipLabel: "ESP32-C3",
    imageName: RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
    keywords: "t-22 duo aion dual-band color",
  },
  {
    id: "jumper_t14",
    vendor: "Jumper",
    name: "Jumper T14",
    screenNote: '2.4" Monochrome OLED · 128×64',
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
    keywords: "t-14 aion",
  },
  {
    id: "jumper_t12_max",
    vendor: "Jumper",
    name: "Jumper T12 MAX",
    screenNote: '1.7" Monochrome OLED · 128×64',
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
    keywords: "t-12 aion",
  },
  {
    id: "helloradio_v16",
    vendor: "HelloRadio",
    name: "HelloRadio V16 / V16R",
    screenNote: '4.3" IPS Touch · 480×272',
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
    keywords: "radiosky color",
  },
  {
    id: "helloradio_v15",
    vendor: "HelloRadio",
    name: "HelloRadio V15",
    screenNote: '4.3" IPS Touch · 480×272',
    chip: "esp32c3",
    chipLabel: "ESP32-C3",
    imageName: RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
    keywords: "intv15 radiosky dual-band color",
  },
  {
    id: "helloradio_v14",
    vendor: "HelloRadio",
    name: "HelloRadio V14",
    screenNote: '2.4" Monochrome OLED · 128×64',
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
    keywords: "radiosky",
  },
];

export function filterSupportedBackpackRadios(query: string): SupportedBackpackRadio[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) {
    return [...SUPPORTED_BACKPACK_RADIOS];
  }
  return SUPPORTED_BACKPACK_RADIOS.filter((r) => {
    const haystack = `${r.name} ${r.vendor} ${r.chipLabel} ${r.chip} ${r.screenNote} ${r.keywords ?? ""}`.toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
}

export function getSupportedBackpackRadio(id: SupportedRadioId): SupportedBackpackRadio {
  return SUPPORTED_BACKPACK_RADIOS.find((r) => r.id === id) ?? SUPPORTED_BACKPACK_RADIOS[0];
}

export interface BackpackFlashConfig {
  radioId: SupportedRadioId;
  bindingPhrase?: string;
}

export interface EdgeTXLuaFile {
  path: string;
  content: string;
  encoding?: "utf8" | "base64";
}

function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i) & 0xff;
  }
  return out;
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
 * 4-byte-aligned firmware image so `loadConfiguration()` in `slaprf_radio_link_backpack`
 * imports the binding UID automatically on first boot.
 */
export function appendBackpackConfigTail(
  baseBin: Uint8Array,
  cfg: { bindingPhrase?: string },
  discriminator?: number
): Uint8Array {
  const phrase = (cfg.bindingPhrase || "").trim();
  if (!phrase) {
    return baseBin;
  }

  const parsed = parseOrDeriveElrsUid(phrase);
  if (!parsed.uid || parsed.uid.length !== 12) {
    return baseBin;
  }

  const uidBytes: number[] = [];
  for (let i = 0; i < 6; i++) {
    uidBytes.push(parseInt(parsed.uid.slice(i * 2, i * 2 + 2), 16));
  }

  const payload: Record<string, unknown> = {
    uid: uidBytes,
    "flash-discriminator":
      discriminator && discriminator > 0 ? Math.floor(discriminator) : Math.max(1, Math.floor(Date.now() / 1000)),
  };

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

export async function fetchRadioBackpackBin(radioId: SupportedRadioId = "tx16s_mk2"): Promise<Uint8Array> {
  const spec = getSupportedBackpackRadio(radioId);
  const url = radioAssetUrl(spec.imageName);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Could not download ${spec.imageName} (HTTP ${res.status}).`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const hasMagic =
    buf.length >= 4096 &&
    (buf[0] === 0xe9 || (buf.length > 0x1000 && buf[0x1000] === 0xe9) || (buf.length > 0x10000 && buf[0x10000] === 0xe9));
  if (!hasMagic) {
    throw new Error(`Invalid ${spec.chipLabel} backpack firmware image (${buf.length} bytes).`);
  }
  return buf;
}

/**
 * Extracts the OTA-updatable application slice when downloading a `.bin` for wireless portal upload.
 * ESP8285 images start at 0x0; merged ESP32-C3 images carry bootloader/partitions in 0x0..0xFFFF
 * and the app partition at 0x10000.
 */
export function extractBackpackOtaAppImage(fullBin: Uint8Array, chip: RadioBackpackChip): Uint8Array {
  if (chip === "esp32c3" && fullBin.length > 0x10000 && fullBin[0x10000] === 0xe9) {
    return fullBin.subarray(0x10000);
  }
  return fullBin;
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

export function buildBackpackWriteFlashOptions(
  image: Uint8Array,
  chip: RadioBackpackChip,
  reportProgress?: (fileIdx: number, written: number, total: number) => void
): FlashOptions {
  if (!(image instanceof Uint8Array)) {
    throw new Error("Backpack firmware image must be a Uint8Array.");
  }
  return {
    fileArray: [{ data: image, address: 0x0 }],
    flashSize: "keep",
    flashMode: chip === "esp8285" ? "dout" : "dio",
    flashFreq: "keep",
    eraseAll: false,
    compress: true,
    reportProgress,
  };
}

/**
 * Flashes the SlapRF Link TX Backpack (`ESP8285` or `ESP32-C3`) over EdgeTX USB Serial (VCP)
 * passthrough (`serialpassthrough rfmod 0 460800`) using `esptool-js`.
 */
export async function flashRadioBackpackWithEsptool(
  cfg: BackpackFlashConfig,
  onProgress: ProgressCallback
): Promise<{ chipName: string; bytesWritten: number }> {
  if (!hasBrowserWebSerial()) {
    throw new Error("Flashing over USB requires Chrome, Edge, or Opera on a desktop computer.");
  }

  const radioSpec = getSupportedBackpackRadio(cfg.radioId);
  onProgress({
    stage: "connecting",
    percent: 4,
    detail: `Downloading ${radioSpec.chipLabel} backpack firmware for ${radioSpec.name}…`,
  });
  const baseBin = await fetchRadioBackpackBin(cfg.radioId);
  const image = appendBackpackConfigTail(baseBin, cfg);

  const serial = (navigator as unknown as {
    serial: { requestPort(opts?: Record<string, unknown>): Promise<WebSerialPort> };
  }).serial;

  onProgress({
    stage: "connecting",
    percent: 8,
    detail: "Select your radio's USB Serial (VCP) port…",
  });
  // Do not filter by Espressif VID: EdgeTX radios enumerate as STM32 Virtual COM Port (0x0483:0x5740).
  const port = await serial.requestPort({});

  onProgress({
    stage: "connecting",
    percent: 14,
    detail: "Entering EdgeTX built-in ELRS backpack passthrough (460800 baud)…",
  });
  await port.open({ baudRate: 460800, bufferSize: 16384 });
  try {
    const writer = port.writable?.getWriter();
    if (writer) {
      const enc = new TextEncoder();
      await writer.write(enc.encode("\nset rfmod 0 power off\n"));
      await sleep(120);
      await writer.write(enc.encode("set pulses 0\n"));
      await sleep(500);
      await writer.write(enc.encode("set rfmod 0 power on\n"));
      await sleep(2500);
      await writer.write(enc.encode("set rfmod 0 bootpin 1\n"));
      await sleep(120);
      await writer.write(enc.encode("set rfmod 0 bootpin 0\n"));
      await sleep(120);
      await writer.write(enc.encode("serialpassthrough rfmod 0 460800\n"));
      writer.releaseLock();
    }
    await sleep(300);
  } finally {
    await port.close().catch(() => {});
  }
  await sleep(150);

  const transport = new Transport(port as unknown as ConstructorParameters<typeof Transport>[0], false);
  const loader = new ESPLoader({
    transport,
    baudrate: 460800,
    romBaudrate: 460800,
    terminal: {
      clean() {},
      write() {},
      writeLine() {},
    },
  });

  try {
    onProgress({
      stage: "connecting",
      percent: 20,
      detail: `Syncing with ${radioSpec.chipLabel} backpack bootloader…`,
    });
    const chipName = await loader.main("no_reset");
    const upperChip = chipName.toUpperCase();
    if (radioSpec.chip === "esp8285" && !upperChip.includes("8266") && !upperChip.includes("8285")) {
      throw new Error(
        `Detected ${chipName} backpack on this radio, but ${radioSpec.name} uses ESP8285. Go back to Step 2 and select the matching ${chipName} radio.`
      );
    }
    if (radioSpec.chip === "esp32c3" && !upperChip.includes("C3")) {
      throw new Error(
        `Detected ${chipName} backpack on this radio, but ${radioSpec.name} uses ESP32-C3. Go back to Step 2 and select the matching ESP8285 radio.`
      );
    }

    onProgress({ stage: "erasing", percent: 28, detail: `Connected to ${chipName}. Writing firmware…` });

    const kbTotal = Math.max(1, Math.round(image.length / 1024));
    await loader.writeFlash(
      buildBackpackWriteFlashOptions(image, radioSpec.chip, (_fileIdx: number, written: number, total: number) => {
        const frac = total > 0 ? Math.min(1, written / total) : 0;
        const pct = Math.round(28 + frac * 68);
        onProgress({
          stage: "writing",
          percent: pct,
          detail: `Flashing ${radioSpec.chipLabel} backpack (${Math.round(frac * kbTotal)} / ${kbTotal} KB)…`,
        });
      })
    );

    onProgress({ stage: "verifying", percent: 97, detail: "Finishing backpack flash…" });
    await loader.after(radioSpec.chip === "esp8285" ? "soft_reset" : "hard_reset").catch(() => {});
    onProgress({
      stage: "done",
      percent: 100,
      detail: `Flashed ${kbTotal} KB to ${chipName}. Unplug USB and reboot your radio.`,
    });
    return { chipName, bytesWritten: image.length };
  } finally {
    await transport.disconnect().catch(() => {});
    await port.close().catch(() => {});
  }
}

const EDGETX_ROOT_DIRS = new Set([
  "RADIO",
  "MODELS",
  "SCRIPTS",
  "SOUNDS",
  "THEMES",
  "WIDGETS",
  "FIRMWARE",
  "LOGS",
  "EEPROM",
  "IMAGES",
  "SCREENSHOTS",
]);

const EDGETX_CORE_ROOT_DIRS = new Set(["RADIO", "MODELS", "SCRIPTS"]);

const EDGETX_SCRIPTS_SUBDIRS = new Set([
  "TOOLS",
  "TELEMETRY",
  "MIXES",
  "FUNCTIONS",
  "WIZARD",
  "SPECIAL",
  "RGBLED",
]);

const INTERNAL_FLASH_DRIVE_FILES = new Set([
  "FIRMWARE.BIN",
  "EEPROM.BIN",
  "CURRENT.UF2",
  "INFO_UF2.TXT",
]);

async function listDirEntriesUpper(
  dir: DirectoryHandleLike
): Promise<{ files: Set<string>; dirs: Map<string, string> }> {
  const files = new Set<string>();
  const dirs = new Map<string, string>();
  for await (const [name, entry] of dir.entries()) {
    const up = name.toUpperCase();
    if (entry.kind === "directory") {
      dirs.set(up, name);
    } else {
      files.add(up);
    }
  }
  return { files, dirs };
}

/**
 * Verifies that `pickedDir` looks like a genuine EdgeTX SD card root (or its `SCRIPTS` / `SCRIPTS/TOOLS`
 * subfolder) before creating or removing any files, preventing accidental writes to `Downloads`,
 * `Desktop`, or EdgeTX's read-only internal MCU firmware drive (`RM TX16S` with `FIRMWARE.BIN`).
 */
export async function resolveValidatedEdgeTXToolsDirectory(
  pickedDir: DirectoryHandleLike
): Promise<{ toolsDir: DirectoryHandleLike; targetPath: string; isSdRoot: boolean }> {
  const dirLabel = pickedDir.name || "Selected folder";
  const upperName = (pickedDir.name || "").toUpperCase();
  const top = await listDirEntriesUpper(pickedDir);

  if (upperName === "TOOLS") {
    const hasLuaScripts =
      top.dirs.has("SLAPRF") ||
      Array.from(top.files).some((f) => f.endsWith(".LUA") || f.endsWith(".LUAC"));
    if (!hasLuaScripts) {
      throw new Error(
        `"${dirLabel}" does not look like an EdgeTX SCRIPTS/TOOLS folder. Select the root of your radio's SD card drive (usually named NO NAME or EDGETX).`
      );
    }
    return { toolsDir: pickedDir, targetPath: dirLabel, isSdRoot: false };
  }

  if (upperName === "SCRIPTS") {
    const hasEdgeTxSubdir = Array.from(top.dirs.keys()).some((d) => EDGETX_SCRIPTS_SUBDIRS.has(d));
    if (!hasEdgeTxSubdir) {
      throw new Error(
        `"${dirLabel}" does not look like an EdgeTX SCRIPTS folder. Select the root of your radio's SD card drive (usually named NO NAME or EDGETX).`
      );
    }
    const existingToolsName = top.dirs.get("TOOLS") || "TOOLS";
    const toolsDir = await pickedDir.getDirectoryHandle(existingToolsName, { create: true });
    return { toolsDir, targetPath: `${dirLabel}/${existingToolsName}`, isSdRoot: false };
  }

  const hasVersionMarker =
    top.files.has("EDGETX.SDCARD.VERSION") || top.files.has("OPENTX.SDCARD.VERSION");
  let matchingRootDirs = 0;
  let hasCoreRootDir = false;
  for (const d of top.dirs.keys()) {
    if (EDGETX_ROOT_DIRS.has(d)) matchingRootDirs++;
    if (EDGETX_CORE_ROOT_DIRS.has(d)) hasCoreRootDir = true;
  }

  let hasValidScriptsTree = false;
  const existingScriptsName = top.dirs.get("SCRIPTS");
  if (existingScriptsName) {
    try {
      const scriptsHandle = await pickedDir.getDirectoryHandle(existingScriptsName, { create: false });
      const scriptsEntries = await listDirEntriesUpper(scriptsHandle);
      hasValidScriptsTree = Array.from(scriptsEntries.dirs.keys()).some((d) =>
        EDGETX_SCRIPTS_SUBDIRS.has(d)
      );
    } catch {
      hasValidScriptsTree = false;
    }
  }

  const looksLikeEdgeTxRoot =
    hasVersionMarker || hasValidScriptsTree || (hasCoreRootDir && matchingRootDirs >= 2);

  if (!looksLikeEdgeTxRoot) {
    const looksLikeInternalFlash = Array.from(top.files).some((f) => INTERNAL_FLASH_DRIVE_FILES.has(f));
    if (looksLikeInternalFlash) {
      throw new Error(
        `"${dirLabel}" is your radio's internal firmware drive, not the SD card. Click Install Lua App again and select the SD card drive (usually named NO NAME or EDGETX).`
      );
    }
    throw new Error(
      `"${dirLabel}" does not look like an EdgeTX radio SD card (missing RADIO, MODELS, and SCRIPTS folders). Select the root of your radio's SD card drive (usually named NO NAME or EDGETX).`
    );
  }

  const scriptsDirName = existingScriptsName || "SCRIPTS";
  const scriptsDir = await pickedDir.getDirectoryHandle(scriptsDirName, { create: true });
  const scriptsEntries = await listDirEntriesUpper(scriptsDir);
  const toolsDirName = scriptsEntries.dirs.get("TOOLS") || "TOOLS";
  const toolsDir = await scriptsDir.getDirectoryHandle(toolsDirName, { create: true });
  return {
    toolsDir,
    targetPath: `${dirLabel}/${scriptsDirName}/${toolsDirName}`,
    isSdRoot: true,
  };
}

/**
 * Installs `SlapRF.lua` and `SlapRF/*.lua` onto a user-selected EdgeTX SD card directory handle,
 * validating the EdgeTX SD card layout first and cleaning stale `SlapRF*.luac` bytecode files
 * and macOS `._*` AppleDouble files.
 */
export async function installEdgeTXLuaToDirectory(
  pickedDir: DirectoryHandleLike,
  bundle: EdgeTXLuaBundle,
  onProgress?: (progress: FlashProgress) => void
): Promise<LuaInstallResult> {
  onProgress?.({ stage: "connecting", percent: 5, detail: `Checking ${pickedDir.name}…` });

  const { toolsDir, targetPath, isSdRoot } = await resolveValidatedEdgeTXToolsDirectory(pickedDir);

  if (isSdRoot) {
    // Prevent macOS Spotlight from indexing the FAT32 SD card and blocking clean eject.
    await pickedDir
      .getFileHandle(".metadata_never_index", { create: true })
      .then(async (fh) => {
        const w = await fh.createWritable();
        await w.close();
      })
      .catch(() => {});
  }

  const slaprfSubdir = await toolsDir.getDirectoryHandle("SlapRF", { create: true });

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
    await writable.write(f.encoding === "base64" ? decodeBase64Bytes(f.content) : f.content);
    await writable.close();
    filesWritten++;
  }

  onProgress?.({
    stage: "done",
    percent: 100,
    detail: `Installed ${filesWritten} SlapRF Link files to ${targetPath}.`,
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

export function buildEdgeTXLuaZip(bundle: EdgeTXLuaBundle): Uint8Array {
  const enc = new TextEncoder();
  const entries = bundle.files.map((f) => {
    const nameBytes = enc.encode(f.path);
    const dataBytes = f.encoding === "base64" ? decodeBase64Bytes(f.content) : enc.encode(f.content);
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
    view.setUint32(pos, 0x04034b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 0, true);
    view.setUint16(pos + 8, 0, true);
    view.setUint16(pos + 10, 0, true);
    view.setUint16(pos + 12, 0, true);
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
    view.setUint32(pos, 0x02014b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 20, true);
    view.setUint16(pos + 8, 0, true);
    view.setUint16(pos + 10, 0, true);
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
    view.setUint32(pos + 38, true);
    view.setUint32(pos + 42, e.offset, true);
    out.set(e.nameBytes, pos + 46);
    pos += 46 + e.nameBytes.length;
  }

  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, entries.length, true);
  view.setUint16(pos + 10, entries.length, true);
  view.setUint32(pos + 12, centralTotal, true);
  view.setUint32(pos + 16, centralStart, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}
