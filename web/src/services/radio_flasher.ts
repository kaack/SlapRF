/**
 * SlapRF Link Radio Flasher service:
 *   1. TX Backpack (`ESP8285` or `ESP32-C3`): selects the right firmware image based on the chosen
 *      EdgeTX radio model, optionally appends the 512-byte ExpressLRS UnifiedConfiguration JSON tail
 *      (UID derived from binding phrase), and flashes over EdgeTX USB Serial (VCP) passthrough
 *      (`serialpassthrough rfmod 0 115200`) using vendored `esptool-js`.
 *   2. EdgeTX Lua App (`SlapRF.lua` + `SlapRF/*.lua`): fetches `slaprf-edgetx-lua.json`, writes
 *      directly to the radio SD card via the File System Access API (`showDirectoryPicker`) while
 *      removing stale `.luac` and macOS `._*` files, or builds a zero-dependency `.zip` download.
 */
import { md5LowerHex, parseOrDeriveElrsUid } from "../core/elrs_uid";
import { ESPLoader, FlashOptions, Transport } from "../vendor/esptool-js/esptool.js";
import { resolveBackendUrl } from "./capabilities";
import { FlashProgress, ProgressCallback, getFirmwareBaseDir } from "./esp_flasher";
import { WebSerialPort, hasBrowserWebSerial } from "./esptool_flasher";

export const RADIO_BACKPACK_ESP8285_IMAGE_NAME = "slaprf-radio-link-backpack-esp8285.bin";
export const RADIO_BACKPACK_ESP32C3_IMAGE_NAME = "slaprf-radio-link-backpack-c3.bin";
export const ELRS_TX_TARGETS_NAME = "slaprf-elrs-tx-targets.json";
export const ELRS_BRIDGE_MARKER_ASCII = "SLAPRF_CRSF_0XCE_V1";
export const EDGETX_LUA_BUNDLE_NAME = "slaprf-edgetx-lua.json";
export const SAFE_PASSTHROUGH_BAUD = 115200;
export const DEFAULT_ELRS_BACKPACK_BAUD = 460800;

export type RadioBackpackChip = "esp8285" | "esp32c3";
export type ElrsTxSlug = "esp32-2400" | "esp32-lr1121" | "esp32s3-2400";
export type ElrsMajorTrack = "auto" | "3" | "4";
export type RadioScreenType = "color" | "mono";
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
  screen: RadioScreenType;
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
    screen: "color",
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
    screen: "color",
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
    screen: "color",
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
    screen: "mono",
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
    screen: "mono",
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
    screen: "mono",
    chip: "esp8285",
    chipLabel: "ESP8285",
    imageName: RADIO_BACKPACK_ESP8285_IMAGE_NAME,
  },
  {
    id: "pocket",
    vendor: "RadioMaster",
    name: "RadioMaster Pocket",
    screenNote: '1.7" Monochrome LCD · 128×64',
    screen: "mono",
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
    screen: "mono",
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
    screen: "color",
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
    screen: "color",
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
    screen: "color",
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
    screen: "color",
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
    screen: "color",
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
    screen: "mono",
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
    screen: "mono",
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
    screen: "color",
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
    screen: "color",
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
    screen: "mono",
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

export const SLAPRF_GITHUB_NEW_ISSUE_URL = "https://github.com/kaack/SlapRF/issues/new";
export const SLAPRF_DISCORD_INVITE_URL = "https://discord.gg/zNrV3auRss";

export interface RadioFlashDiagnostics {
  target: "backpack" | "lua";
  radioId: SupportedRadioId;
  saveMainTxBackup?: boolean;
  forceFlashMainTx?: boolean;
  fallbackElrsMajor?: ElrsMajorTrack;
  expectedElrsSlug?: string | null;
  expectedElrsPlatform?: string | null;
  expectedElrsProduct?: string | null;
  usbVidPid?: string | null;
  stage1CliResponded?: boolean | null;
  stage1CliSummary?: string | null;
  detectedMainChip?: string | null;
  activeAppAddrHex?: string | null;
  spiffsAddrHex?: string | null;
  firmwareEndHex?: string | null;
  detectedElrsVersion?: string | null;
  detectedElrsMajor?: "3" | "4" | null;
  detectedElrsTarget?: string | null;
  hadBridgeMarkerBefore?: boolean | null;
  detectedBridgeMarker?: string | null;
  detectedBridgeRevision?: number | null;
  installedPassthroughBaud?: number | null;
  targetPassthroughBaud?: number | null;
  preservedOptionsSource?: PreservedElrsOptions["source"] | null;
  hasExplicitUid?: boolean | null;
  mainTxAction?: "not_reached" | "skipped" | "flashing" | "flashed";
  flashedElrsRelease?: string | null;
  stage1SkippedBecauseReady?: boolean;
  stage2CliRespondedAfterBreak?: boolean | null;
  stage2TransitionMethod?:
    | "not_reached"
    | "edgetx_cli_direct"
    | "edgetx_cli_bootpin"
    | "crsf_sblp_115200"
    | "crsf_sblp_400k"
    | "crsf_sblp_115200_fallback";
  stage2RxSample?: string | null;
  detectedBackpackChip?: string | null;
  lastProgressPercent?: number | null;
  lastProgressDetail?: string | null;
  retriedWithoutUsbReplug?: boolean;
  usbDisconnectedSinceFailure?: boolean;
  userAgent?: string | null;
  platform?: string | null;
  pageUrl?: string | null;
}

export function formatUsbPortVidPid(port: WebSerialPort | null | undefined): string | null {
  const info = (port as (WebSerialPort & { getInfo?: () => Record<string, unknown> }) | null)?.getInfo?.();
  if (!info || typeof info !== "object") return null;
  const vid = typeof info.usbVendorId === "number" ? info.usbVendorId : null;
  const pid = typeof info.usbProductId === "number" ? info.usbProductId : null;
  if (vid === null && pid === null) return null;
  const fmt = (n: number | null) => (n === null ? "????" : `0x${(n & 0xffff).toString(16).padStart(4, "0")}`);
  return `${fmt(vid)}:${fmt(pid)}`;
}

export interface BackpackFlashConfig {
  radioId: SupportedRadioId;
  bindingPhrase?: string;
  fallbackElrsMajor?: ElrsMajorTrack;
  forceFlashMainTx?: boolean;
  downloadMainTxBackup?: boolean;
  /**
   * When true (set automatically on retry after Stage 1 succeeded on an earlier attempt and neither
   * `forceFlashMainTx` nor `downloadMainTxBackup` is requested), skips Stage 1 (`115200` ROM bootloader
   * passthrough) completely so EdgeTX 2.8–2.10 radios start Stage 2 from a clean EdgeTX CLI prompt
   * (`set rfmod 0 power off/on -> bootpin 1/0 -> serialpassthrough rfmod 0 460800`) instead of getting
   * re-trapped inside `while (usbPlugged())` passthrough.
   */
  skipMainTxStage?: boolean;
  /** Preserved 6-byte ExpressLRS UID captured during Stage 1 on a prior attempt when `skipMainTxStage` is used. */
  preservedUidBytes?: readonly number[] | null;
  diagnostics?: RadioFlashDiagnostics;
  onBackupReady?: (filename: string, bytes: Uint8Array) => void;
  onPortSelected?: (rawPort: WebSerialPort) => void;
  onMainTxReady?: (action: "skipped" | "flashed", preservedUidBytes?: readonly number[] | null) => void;
}

export interface ElrsTxRadioTarget {
  firmware: string;
  slug: ElrsTxSlug;
  platform: string;
  productName: string;
  luaName: string;
  minVersion: string;
  layout: Record<string, unknown>;
  priorTargetName?: string;
  logoHex?: string;
}

export interface ElrsTxTargetsCatalog {
  schemaVersion: number;
  marker: string;
  releases: Record<"3" | "4", string>;
  radios: Record<SupportedRadioId, ElrsTxRadioTarget>;
}

export interface RadioOneShotFlashResult {
  chipName: string;
  bytesWritten: number;
  mainTxAction: "skipped" | "flashed";
  detectedElrsVersion: string | null;
  flashedElrsVersion: string | null;
  preservedUidHex: string | null;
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
  filesUpdated?: number;
  filesUnchanged?: number;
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
  getFile?(): Promise<{ size: number; arrayBuffer(): Promise<ArrayBuffer> }>;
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
  cfg: { bindingPhrase?: string; uidBytes?: readonly number[] },
  discriminator?: number
): Uint8Array {
  let uidBytes: number[] | null = null;
  const phrase = (cfg.bindingPhrase || "").trim();
  if (phrase) {
    const parsed = parseOrDeriveElrsUid(phrase);
    if (parsed.uid && parsed.uid.length === 12) {
      uidBytes = [];
      for (let i = 0; i < 6; i++) {
        uidBytes.push(parseInt(parsed.uid.slice(i * 2, i * 2 + 2), 16));
      }
    }
  } else if (Array.isArray(cfg.uidBytes) && cfg.uidBytes.length === 6) {
    uidBytes = cfg.uidBytes.map((b, i) => (i === 0 ? (b & 0xfe) : (b & 0xff)));
  }

  if (!uidBytes || uidBytes.length !== 6) {
    return baseBin;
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

export function clearEdgeTXLuaBundleCache(): void {
  // Retained for test compatibility; fetchEdgeTXLuaBundle always fetches fresh (`cache: "no-store"`).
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

export async function fetchElrsTxTargetsCatalog(): Promise<ElrsTxTargetsCatalog> {
  const url = radioAssetUrl(ELRS_TX_TARGETS_NAME);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Could not download ${ELRS_TX_TARGETS_NAME} (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as ElrsTxTargetsCatalog;
  if (!data || !data.radios || typeof data.radios !== "object") {
    throw new Error("ExpressLRS TX target catalog is invalid.");
  }
  return data;
}

export function elrsTxBridgeImageName(release: string, slug: ElrsTxSlug): string {
  return `slaprf-elrs-tx-${release}-${slug}.bin`;
}

export async function fetchElrsTxBridgeBin(release: string, slug: ElrsTxSlug): Promise<Uint8Array> {
  const name = elrsTxBridgeImageName(release, slug);
  const url = radioAssetUrl(name);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Could not download ${name} (HTTP ${res.status}).`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length <= 0x10040 || buf[0x10000] !== 0xe9) {
    throw new Error(`Invalid ExpressLRS Unified TX image ${name} (${buf.length} bytes).`);
  }
  return buf;
}

function readU32LE(buf: Uint8Array, off: number): number {
  return (
    (buf[off] |
      (buf[off + 1] << 8) |
      (buf[off + 2] << 16) |
      (buf[off + 3] << 24)) >>>
    0
  );
}

function readU16LE(buf: Uint8Array, off: number): number {
  return (buf[off] | (buf[off + 1] << 8)) & 0xffff;
}

function findSubarray(haystack: Uint8Array, needle: Uint8Array, fromIndex = 0): number {
  if (needle.length === 0) return fromIndex;
  const end = haystack.length - needle.length;
  outer: for (let i = Math.max(0, fromIndex); i <= end; i++) {
    if (haystack[i] !== needle[0]) continue;
    for (let j = 1; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-fA-F]/g, "");
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function formatUidHex12(uid: readonly number[]): string {
  return uid.map((b) => (b & 0xff).toString(16).padStart(2, "0").toUpperCase()).join("");
}

export interface Esp32PartitionLayout {
  activeAppAddr: number;
  activeAppSize: number;
  spiffsAddr: number | null;
  spiffsSize: number;
}

/**
 * Parses the ESP-IDF 0x8000 partition table and 0xe000 otadata sectors to locate
 * the currently booted OTA slot (`ota_0` vs `ota_1`) and the `spiffs`/LittleFS partition.
 */
export function parseEsp32PartitionTable(
  partBytes: Uint8Array,
  otadataBytes?: Uint8Array | null
): Esp32PartitionLayout {
  const otaSlots: Array<{ subtype: number; offset: number; size: number }> = [];
  let factorySlot: { offset: number; size: number } | null = null;
  let spiffsSlot: { offset: number; size: number } | null = null;

  for (let pos = 0; pos + 32 <= partBytes.length; pos += 32) {
    if (partBytes[pos] !== 0xaa || partBytes[pos + 1] !== 0x50) {
      break;
    }
    const pType = partBytes[pos + 2];
    const pSubtype = partBytes[pos + 3];
    const offset = readU32LE(partBytes, pos + 4);
    const size = readU32LE(partBytes, pos + 8);
    if (offset === 0 || size === 0) continue;

    if (pType === 0x00) {
      if (pSubtype === 0x00) {
        factorySlot = { offset, size };
      } else if (pSubtype >= 0x10 && pSubtype < 0x20) {
        otaSlots.push({ subtype: pSubtype, offset, size });
      }
    } else if (pType === 0x01 && (pSubtype === 0x82 || pSubtype === 0x83)) {
      spiffsSlot = { offset, size };
    }
  }

  otaSlots.sort((a, b) => a.subtype - b.subtype);

  let activeApp = otaSlots[0] ?? factorySlot ?? { offset: 0x10000, size: 0x180000 };
  if (otaSlots.length >= 2 && otadataBytes && otadataBytes.length >= 32) {
    let bestSeq = 0;
    for (const secOff of [0, 0x1000]) {
      if (secOff + 32 > otadataBytes.length) continue;
      const seq = readU32LE(otadataBytes, secOff);
      const state = readU32LE(otadataBytes, secOff + 24);
      // Valid ESP-IDF ota_seq is non-zero, not 0xFFFFFFFF, and state is NOT_ota_invalid/aborted (<= 2 or 0xFFFFFFFF on ESP-IDF v4)
      if (seq > 0 && seq !== 0xffffffff && (state <= 2 || state === 0xffffffff)) {
        if (seq > bestSeq) {
          bestSeq = seq;
        }
      }
    }
    if (bestSeq > 0) {
      const idx = (bestSeq - 1) % otaSlots.length;
      activeApp = otaSlots[idx];
    }
  }

  return {
    activeAppAddr: activeApp.offset,
    activeAppSize: activeApp.size,
    spiffsAddr: spiffsSlot ? spiffsSlot.offset : null,
    spiffsSize: spiffsSlot ? spiffsSlot.size : 0,
  };
}

/**
 * Exact TypeScript equivalent of ExpressLRS `UnifiedConfiguration.py` `findFirmwareEnd()`
 * for ESP32 / ESP32-S3 application images (`pos = ((pos + 16) & ~15) + 32`).
 */
export function findEsp32UnifiedFirmwareEnd(appBytes: Uint8Array): number {
  if (appBytes.length < 32 || appBytes[0] !== 0xe9) {
    throw new Error("Invalid ESP32 application image header (missing 0xE9 magic).");
  }
  const segments = appBytes[1];
  if (segments === 0 || segments > 16) {
    throw new Error(`Invalid ESP32 segment count (${segments}).`);
  }
  let pos = 24;
  for (let i = 0; i < segments; i++) {
    if (pos + 8 > appBytes.length) {
      throw new Error("Truncated ESP32 segment header.");
    }
    const segSize = readU32LE(appBytes, pos + 4);
    pos += 8 + segSize;
    if (pos > appBytes.length) {
      throw new Error("ESP32 segment extends past image buffer.");
    }
  }
  return ((pos + 16) & ~15) + 32;
}

/**
 * Walks the ~4-6 ESP32 segment headers directly on flash via tiny 16-byte `readSlice` calls
 * so we locate the exact `UnifiedConfiguration` tail offset in < 50 ms without reading 1.6 MB.
 */
export async function locateFlashFirmwareEnd(
  readSlice: (relOffset: number, length: number) => Promise<Uint8Array>,
  maxImageSize = 0x300000
): Promise<number | null> {
  const hdr = await readSlice(0, 32);
  if (hdr.length < 32 || hdr[0] !== 0xe9) {
    return null;
  }
  const segments = hdr[1];
  if (segments === 0 || segments > 16) {
    return null;
  }
  let pos = 24;
  for (let i = 0; i < segments; i++) {
    const segHdr = i === 0 ? hdr.subarray(24, 32) : await readSlice(pos, 8);
    if (segHdr.length < 8) return null;
    const segSize = readU32LE(segHdr, 4);
    if (segSize > maxImageSize) return null;
    pos += 8 + segSize;
    if (pos > maxImageSize) return null;
  }
  return ((pos + 16) & ~15) + 32;
}

export interface InstalledElrsSignature {
  major: "3" | "4" | null;
  version: string | null;
  targetName: string | null;
  hasBridgeMarker: boolean;
  bridgeMarker?: string | null;
  bridgeRevision?: number | null;
}

const BRIDGE_MAGIC_PREFIX = new Uint8Array([0xbe, 0xef, 0x53, 0x52]);
const BRIDGE_MARKER_TEXT_PREFIX = "SLAPRF_CRSF_0XCE";
const BEEFCAFE_BYTES = new Uint8Array([0xbe, 0xef, 0xca, 0xfe]);
const LEGACY_OPTS_MAGIC = new Uint8Array([0xbe, 0xef, 0xba, 0xbe, 0xca, 0xfe, 0xf0, 0x0d]);

export function parseBridgeMarkerRevision(marker: string | null | undefined): number | null {
  if (!marker) return null;
  const m = marker.trim().match(/_V(\d+)$/i);
  if (!m) return null;
  const rev = Number.parseInt(m[1], 10);
  return Number.isFinite(rev) && rev >= 1 ? rev : null;
}

function compareElrsSemver(a: string, b: string): number {
  const parse = (v: string): [number, number, number, string] | null => {
    const m = v.trim().match(/^(\d+)\.(\d+)\.(\d+)(?:-([A-Za-z0-9.]+))?$/);
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? ""];
  };
  const pa = parse(a);
  const pb = parse(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  // Pre-release (`4.1.0-rc1`) sorts older than final release (`4.1.0`)
  if (pa[3] && !pb[3]) return -1;
  if (!pa[3] && pb[3]) return 1;
  return pa[3].localeCompare(pb[3]);
}

/**
 * Inspects the `.rodata` header of an installed ExpressLRS ESP32 TX firmware image to detect:
 *   1. Whether our `\xBE\xEF\x53\x52SLAPRF_CRSF_0XCE_V<N>` bridge marker (and sub-version `<N>`) is installed,
 *   2. The installed ExpressLRS version (`3.x` vs `4.x`),
 *   3. The `\xBE\xEF\xCA\xFE<TARGET_NAME>` hardware family identifier.
 */
export function inspectInstalledElrsSignature(appHeadBytes: Uint8Array): InstalledElrsSignature {
  if (appHeadBytes.length < 64 || appHeadBytes[0] !== 0xe9) {
    return {
      major: null,
      version: null,
      targetName: null,
      hasBridgeMarker: false,
      bridgeMarker: null,
      bridgeRevision: null,
    };
  }

  let bridgeMarker: string | null = null;
  let bridgeRevision: number | null = null;
  let bridgeSearchFrom = 0;
  while (bridgeSearchFrom < appHeadBytes.length) {
    const mIdx = findSubarray(appHeadBytes, BRIDGE_MAGIC_PREFIX, bridgeSearchFrom);
    if (mIdx < 0) break;
    const chars: number[] = [];
    for (let k = mIdx + 4; k < Math.min(appHeadBytes.length, mIdx + 52); k++) {
      const b = appHeadBytes[k];
      if (b === 0) break;
      if ((b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || b === 0x5f) {
        chars.push(b);
      } else {
        chars.length = 0;
        break;
      }
    }
    const candidate = chars.length > 0 ? String.fromCharCode(...chars).toUpperCase() : "";
    if (candidate.startsWith(BRIDGE_MARKER_TEXT_PREFIX)) {
      bridgeMarker = candidate;
      bridgeRevision = parseBridgeMarkerRevision(candidate);
      break;
    }
    bridgeSearchFrom = mIdx + 4;
  }
  const hasBridgeMarker = bridgeMarker !== null;

  let targetName: string | null = null;
  let targetPos = -1;
  let searchFrom = 0;
  while (searchFrom < appHeadBytes.length) {
    const idx = findSubarray(appHeadBytes, BEEFCAFE_BYTES, searchFrom);
    if (idx < 0) break;
    const chars: number[] = [];
    for (let k = idx + 4; k < Math.min(appHeadBytes.length, idx + 68); k++) {
      const b = appHeadBytes[k];
      if (b === 0) break;
      if ((b >= 0x30 && b <= 0x39) || (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || b === 0x5f) {
        chars.push(b);
      } else {
        chars.length = 0;
        break;
      }
    }
    if (chars.length >= 4) {
      targetName = String.fromCharCode(...chars).toUpperCase();
      targetPos = idx;
      break;
    }
    searchFrom = idx + 4;
  }

  const dec = new TextDecoder("latin1");
  let version: string | null = null;

  // 1. Look near `\xBE\xEF\xCA\xFE<TARGET_NAME>` in options.cpp `.rodata` where `version[]` lives adjacent
  if (targetPos >= 0) {
    const winStart = Math.max(0, targetPos - 160);
    const winEnd = Math.min(appHeadBytes.length, targetPos + 160);
    const winStr = dec.decode(appHeadBytes.subarray(winStart, winEnd));
    const m = winStr.match(/(?:^|\x00)([34]\.\d+\.\d+(?:-[A-Za-z0-9.]+)?)\x00/);
    if (m) {
      version = m[1];
    }
  }

  // 2. Fallback: scan `.rodata` for null-bounded semver + commit banner (`"3.6.4 (b61c9e)"` or `"4.1.0\0"`)
  if (!version) {
    const fullStr = dec.decode(appHeadBytes);
    const banner = fullStr.match(/([34]\.\d+\.\d+(?:-[A-Za-z0-9.]+)?)\s+\([0-9a-f]{6}\)\x00/);
    if (banner) {
      version = banner[1];
    } else {
      const nulVer = fullStr.match(/\x00([34]\.\d+\.\d+(?:-[A-Za-z0-9.]+)?)\x00[0-9a-f]{6}\x00/);
      if (nulVer) version = nulVer[1];
    }
  }

  let major: "3" | "4" | null = version ? (version.startsWith("4.") ? "4" : "3") : null;

  // 3. Fallback: ESP-IDF `esp_app_desc_t` at +0x20 (magic 0xABCD5432): ELRS 3.x uses ESP-IDF v4.x; ELRS 4.x uses ESP-IDF v5.x
  if (!major && appHeadBytes.length >= 0xb0 && readU32LE(appHeadBytes, 0x20) === 0xabcd5432) {
    const idfVer = dec.decode(appHeadBytes.subarray(0x90, 0xb0)).replace(/\x00.*$/, "");
    if (idfVer.startsWith("v4.")) major = "3";
    else if (idfVer.startsWith("v5.")) major = "4";
  }

  return { major, version, targetName, hasBridgeMarker, bridgeMarker, bridgeRevision };
}

export function shouldSkipMainTxFlash(
  sig: Pick<InstalledElrsSignature, "hasBridgeMarker" | "bridgeMarker" | "bridgeRevision" | "major" | "version">,
  cfg?: Pick<BackpackFlashConfig, "forceFlashMainTx">,
  catalog?: { marker?: string | null; releases?: Partial<Record<"3" | "4", string>> | null },
  layoutOpts?: { installedPassthroughBaud?: number | null; expectedPassthroughBaud?: number | null }
): boolean {
  if (!sig.hasBridgeMarker || cfg?.forceFlashMainTx) {
    return false;
  }
  if (
    layoutOpts &&
    typeof layoutOpts.expectedPassthroughBaud === "number" &&
    layoutOpts.expectedPassthroughBaud > 0 &&
    layoutOpts.installedPassthroughBaud !== layoutOpts.expectedPassthroughBaud
  ) {
    return false;
  }
  const expectedMarker = (catalog?.marker || ELRS_BRIDGE_MARKER_ASCII).trim().toUpperCase();
  const expectedRev = parseBridgeMarkerRevision(expectedMarker);
  if (sig.bridgeMarker) {
    const installedMarker = sig.bridgeMarker.trim().toUpperCase();
    const installedRev = sig.bridgeRevision ?? parseBridgeMarkerRevision(installedMarker);
    if (installedRev !== null && expectedRev !== null) {
      if (installedRev < expectedRev) {
        return false;
      }
    } else if (installedMarker !== expectedMarker) {
      return false;
    }
  } else if (catalog?.marker && expectedMarker !== ELRS_BRIDGE_MARKER_ASCII) {
    // Legacy signature caller omitted `bridgeMarker` while catalog requires a newer revision
    return false;
  }

  if (sig.major && sig.version && catalog?.releases?.[sig.major]) {
    if (compareElrsSemver(sig.version, catalog.releases[sig.major]!) < 0) {
      return false;
    }
  }

  return true;
}

/**
 * Prevents accidentally flashing a 2.4 GHz SX1280 image onto a Dual-Band LR1121 radio (or vice-versa).
 */
export function validateDetectedElrsTargetAgainstRadio(
  detectedTargetName: string | null,
  radioName: string,
  expectedTarget: ElrsTxRadioTarget
): void {
  if (!detectedTargetName) return;
  const upper = detectedTargetName.toUpperCase();
  if (upper.includes("_900_") && !upper.includes("LR1121") && !upper.includes("DUAL")) {
    throw new Error(
      `Detected a 900 MHz-only internal ELRS module (${detectedTargetName}), which does not match ${radioName}.`
    );
  }
  const detectedIsLr1121 = upper.includes("LR1121") || upper.includes("DUAL");
  const expectedIsLr1121 = expectedTarget.slug === "esp32-lr1121";
  if (detectedIsLr1121 && !expectedIsLr1121) {
    throw new Error(
      `Detected a Dual-Band LR1121 internal ELRS module (${detectedTargetName}), but ${radioName} uses 2.4 GHz SX1280. Go back and select your exact Dual-Band radio model.`
    );
  }
  if (!detectedIsLr1121 && (upper.includes("_2400_") || upper.includes("2400_TX")) && expectedIsLr1121) {
    throw new Error(
      `Detected a 2.4 GHz SX1280 internal ELRS module (${detectedTargetName}), but ${radioName} uses Dual-Band LR1121. Go back and select your exact 2.4 GHz radio model.`
    );
  }
}

export interface PreservedElrsOptions {
  definesObj: Record<string, unknown>;
  hasExplicitUid: boolean;
  effectiveUidBytes: number[] | null;
  uidHex: string | null;
  source: "spiffs" | "unified_tail" | "legacy_struct" | "efuse_mac" | "none";
}

function isValidUidArray(val: unknown): val is number[] {
  return (
    Array.isArray(val) &&
    val.length === 6 &&
    val.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 255) &&
    val.some((n) => n !== 0)
  );
}

function parseNullTerminatedJson(slice: Uint8Array): Record<string, unknown> | null {
  if (slice.length < 4) return null;
  if (slice[0] === 0xff && slice[1] === 0xff && slice[2] === 0xff && slice[3] === 0xff) {
    return null;
  }
  const nul = slice.indexOf(0);
  const body = nul >= 0 ? slice.subarray(0, nul) : slice;
  const text = new TextDecoder("utf-8").decode(body).trim();
  if (!text.startsWith("{")) return null;
  try {
    const obj = JSON.parse(text);
    return obj && typeof obj === "object" && !Array.isArray(obj) ? (obj as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Inspects the installed `UnifiedConfiguration` hardware `layout` JSON slot (`fwEnd + 656`, 2048 B)
 * to determine which baud rate `devBackpack.cpp` `startPassthrough()` is currently configured to use:
 * `PASSTHROUGH_BAUD` (`layout.passthrough_baud`) if set, else `BACKPACK_LOGGING_BAUD`
 * (`layout.debug_backpack_baud`, defaulting to `460800`).
 */
export function extractInstalledPassthroughBaud(unifiedTailBytes: Uint8Array | null | undefined): number | null {
  if (!unifiedTailBytes || unifiedTailBytes.length < 656 + 4) {
    return null;
  }
  const layoutDoc = parseNullTerminatedJson(
    unifiedTailBytes.subarray(656, Math.min(unifiedTailBytes.length, 656 + 2048))
  );
  if (!layoutDoc) {
    return null;
  }
  if (typeof layoutDoc.passthrough_baud === "number" && layoutDoc.passthrough_baud > 0) {
    return layoutDoc.passthrough_baud;
  }
  if (typeof layoutDoc.debug_backpack_baud === "number" && layoutDoc.debug_backpack_baud > 0) {
    return layoutDoc.debug_backpack_baud;
  }
  return DEFAULT_ELRS_BACKPACK_BAUD;
}

function scanSpiffsOptionsJson(
  spiffsBytes: Uint8Array | null | undefined,
  expectedDiscriminator?: unknown
): Record<string, unknown> | null {
  if (!spiffsBytes || spiffsBytes.length < 8) return null;
  const text = new TextDecoder("latin1").decode(spiffsBytes);
  // Match flat JSON objects written by ExpressLRS `saveOptions()` in SPIFFS / LittleFS `/options.json`
  const re = /\{[^{}\x00-\x1f]{4,600}\}/g;
  let bestMatch: Record<string, unknown> | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const raw = m[0];
    if (!raw.includes('"flash-discriminator"') && !raw.includes('"customised"') && !raw.includes('"uid"')) {
      continue;
    }
    try {
      const obj = JSON.parse(raw) as Record<string, unknown>;
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) continue;
      if (typeof expectedDiscriminator === "number") {
        if (obj["flash-discriminator"] === expectedDiscriminator) {
          bestMatch = obj;
        }
      } else if (obj.customised === true || isValidUidArray(obj.uid)) {
        bestMatch = obj;
      }
    } catch {
      // Ignore partial/corrupted wear-leveled sector fragments.
    }
  }
  return bestMatch;
}

/**
 * Extracts and preserves all user ExpressLRS options (binding phrase 6-byte UID, regulatory domain,
 * home Wi-Fi, fan runtime, telemetry interval, power unlock, flash-discriminator) across:
 *   1. `UnifiedConfiguration` flash tail (`activeAppAddr + fwEnd + 144`),
 *   2. `SPIFFS` / `LittleFS` `/options.json` Web-UI overrides (`"customised": true`),
 *   3. Legacy ExpressLRS 3.0 `flashedOptions` (`0xBEEFBABECAFEF00D`),
 *   4. Hardware ESP32 eFuse Wi-Fi STA MAC fallback (for traditional bind-button users).
 */
export function extractPreservedElrsOptions(params: {
  unifiedTailBytes?: Uint8Array | null;
  spiffsHeadBytes?: Uint8Array | null;
  appHeadBytes?: Uint8Array | null;
  efuseMacBytes?: readonly number[] | null;
  overrideBindingPhrase?: string;
}): PreservedElrsOptions {
  const flashDoc =
    params.unifiedTailBytes && params.unifiedTailBytes.length >= 144 + 8
      ? parseNullTerminatedJson(params.unifiedTailBytes.subarray(144, Math.min(params.unifiedTailBytes.length, 144 + 512)))
      : null;

  const spiffsDoc = scanSpiffsOptionsJson(
    params.spiffsHeadBytes,
    flashDoc ? flashDoc["flash-discriminator"] : undefined
  );

  let merged: Record<string, unknown> | null = null;
  let source: PreservedElrsOptions["source"] = "none";

  if (flashDoc && spiffsDoc) {
    merged = { ...flashDoc, ...spiffsDoc };
    source = "spiffs";
  } else if (spiffsDoc) {
    merged = { ...spiffsDoc };
    source = "spiffs";
  } else if (flashDoc) {
    merged = { ...flashDoc };
    source = "unified_tail";
  } else if (params.appHeadBytes && params.appHeadBytes.length >= 24) {
    const idx = findSubarray(params.appHeadBytes, LEGACY_OPTS_MAGIC);
    if (idx >= 0 && idx + 20 <= params.appHeadBytes.length) {
      const domain = params.appHeadBytes[idx + 10];
      const hasUid = params.appHeadBytes[idx + 11] !== 0;
      const uid = Array.from(params.appHeadBytes.subarray(idx + 12, idx + 18));
      const discrim = idx + 22 <= params.appHeadBytes.length ? readU32LE(params.appHeadBytes, idx + 18) : 0;
      merged = {
        domain,
        ...(hasUid && isValidUidArray(uid) ? { uid } : {}),
        ...(discrim > 0 ? { "flash-discriminator": discrim } : {}),
      };
      source = "legacy_struct";
    }
  }

  const definesObj: Record<string, unknown> = merged
    ? { ...merged }
    : {
        domain: 0,
        "tlm-interval": 240,
        "fan-runtime": 30,
        "unlock-higher-power": false,
        "is-airport": false,
        "airport-uart-baud": 460800,
      };

  // Optional explicit binding phrase override (only if supplied)
  const phrase = (params.overrideBindingPhrase || "").trim();
  if (phrase) {
    const parsed = parseOrDeriveElrsUid(phrase);
    if (parsed.uid && parsed.uid.length === 12) {
      const overrideUid: number[] = [];
      for (let i = 0; i < 6; i++) {
        overrideUid.push(parseInt(parsed.uid.slice(i * 2, i * 2 + 2), 16));
      }
      definesObj.uid = overrideUid;
    }
  }

  if (typeof definesObj["flash-discriminator"] !== "number" || (definesObj["flash-discriminator"] as number) <= 0) {
    definesObj["flash-discriminator"] = Math.max(1, Math.floor(Date.now() / 1000));
  }
  delete definesObj.customised;

  const hasExplicitUid = isValidUidArray(definesObj.uid);
  let effectiveUidBytes: number[] | null = hasExplicitUid ? [...(definesObj.uid as number[])] : null;
  if (!effectiveUidBytes && params.efuseMacBytes && params.efuseMacBytes.length === 6) {
    effectiveUidBytes = params.efuseMacBytes.map((b) => b & 0xff);
    if (source === "none") source = "efuse_mac";
  }

  return {
    definesObj,
    hasExplicitUid,
    effectiveUidBytes,
    uidHex: effectiveUidBytes ? formatUidHex12(effectiveUidBytes) : null,
    source,
  };
}

/**
 * Pure-TypeScript equivalent of ExpressLRS `UnifiedConfiguration.py` `appendToFirmware()`.
 * Appends `product_name[128]` + `lua_name[16]` + `defines[512]` + `layout[2048]` + optional logo + `0xBEEFCAFE` prior target.
 */
export function buildUnifiedElrsTxAppImage(
  bareAppBytes: Uint8Array,
  target: ElrsTxRadioTarget,
  definesObj: Record<string, unknown>
): Uint8Array {
  const fwEnd = findEsp32UnifiedFirmwareEnd(bareAppBytes);
  const enc = new TextEncoder();

  const prodBytes = enc.encode(target.productName);
  const luaBytes = enc.encode(target.luaName);
  const definesBytes = enc.encode(JSON.stringify(definesObj));
  const layoutBytes = enc.encode(JSON.stringify(target.layout));
  if (definesBytes.length >= 512) {
    throw new Error(`ExpressLRS options JSON (${definesBytes.length} B) exceeds 512-byte UnifiedConfiguration slot.`);
  }
  if (layoutBytes.length >= 2048) {
    throw new Error(`ExpressLRS layout JSON (${layoutBytes.length} B) exceeds 2048-byte UnifiedConfiguration slot.`);
  }

  const logoBytes = target.logoHex ? hexToBytes(target.logoHex) : new Uint8Array(0);
  const priorBytes = target.priorTargetName
    ? new Uint8Array([0xbe, 0xef, 0xca, 0xfe, ...Array.from(enc.encode(target.priorTargetName.toUpperCase())), 0x00])
    : new Uint8Array(0);

  const tailLen = 128 + 16 + 512 + 2048 + logoBytes.length + priorBytes.length;
  const out = new Uint8Array(fwEnd + tailLen);
  out.fill(0xff, 0, fwEnd);
  out.set(bareAppBytes.subarray(0, Math.min(bareAppBytes.length, fwEnd)), 0);

  let cursor = fwEnd;
  out.fill(0x00, cursor, cursor + 128 + 16 + 512 + 2048);
  out.set(prodBytes.subarray(0, 128), cursor);
  cursor += 128;
  out.set(luaBytes.subarray(0, 16), cursor);
  cursor += 16;
  out.set(definesBytes, cursor);
  cursor += 512;
  out.set(layoutBytes, cursor);
  cursor += 2048;
  if (logoBytes.length > 0) {
    out.set(logoBytes, cursor);
    cursor += logoBytes.length;
  }
  if (priorBytes.length > 0) {
    out.set(priorBytes, cursor);
  }
  return out;
}

function trimTrailingFF16(slice: Uint8Array): Uint8Array {
  let end = slice.length;
  while (end > 0 && slice[end - 1] === 0xff) {
    end--;
  }
  const aligned = Math.min(slice.length, (end + 15) & ~15);
  return slice.subarray(0, aligned);
}

/**
 * Slices a packed Unified TX `.bin` (`0x0..0xFFFF` bootloader/partitions/boot_app0 + `0x10000..` bare app)
 * into 4 sparse `esptool-js` flash segments so `0x9000..0xDFFF` (NVS) and `0x290000+` (SPIFFS/LittleFS)
 * are never erased or overwritten.
 */
export function buildUnifiedElrsTxWriteFlashOptions(
  mergedBundleBin: Uint8Array,
  target: ElrsTxRadioTarget,
  definesObj: Record<string, unknown>,
  reportProgress?: (fileIdx: number, written: number, total: number) => void
): FlashOptions {
  if (mergedBundleBin.length <= 0x10040 || mergedBundleBin[0x10000] !== 0xe9) {
    throw new Error("Unified ExpressLRS TX bundle is missing 0x10000 application partition.");
  }
  const bootStart = target.platform.startsWith("esp32-") ? 0x0000 : 0x1000;
  const bootloader = trimTrailingFF16(mergedBundleBin.subarray(bootStart, 0x8000));
  const partitions = trimTrailingFF16(mergedBundleBin.subarray(0x8000, 0x9000));
  // Never trim `0xe000..0x10000` (`otadata` sectors 0 & 1): writing the full 8 KB range guarantees both
  // 4 KB `otadata` sectors (`0xe000` and `0xf000`) are erased so radios previously booted from `ota_1`
  // via Wi-Fi OTA always switch cleanly to the newly flashed `ota_0` (`0x10000`) slot.
  const bootApp0 = mergedBundleBin.subarray(0xe000, 0x10000);
  const hasBootApp0 = bootApp0.some((b) => b !== 0xff);
  const configuredApp = buildUnifiedElrsTxAppImage(mergedBundleBin.subarray(0x10000), target, definesObj);

  if (bootloader.length === 0 || partitions.length === 0 || !hasBootApp0) {
    throw new Error("Unified ExpressLRS TX bundle is missing bootloader, partitions, or boot_app0 segments.");
  }

  return {
    fileArray: [
      { address: bootStart, data: bootloader },
      { address: 0x8000, data: partitions },
      { address: 0xe000, data: bootApp0 },
      { address: 0x10000, data: configuredApp },
    ],
    flashSize: "keep",
    flashMode: "dio",
    flashFreq: "40m",
    eraseAll: false,
    compress: true,
    reportProgress,
  };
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

export interface EdgeTxPassthroughResult {
  cliTranscript: string;
  cliResponded: boolean;
}

/**
 * CRC-valid CRSF `0x2D` frame (`dest=0xCE`, `orig=0xEA`, payload `"SBLP"`, `CRC8_D5=0xAD`).
 * Recognized by SlapRF's patched Main ExpressLRS TX (`3.6.4` & `4.1.0`) while disarmed to invoke
 * `devBackpack.cpp` `startPassthrough(false)` directly inside an existing EdgeTX `2.8–2.10`
 * `serialpassthrough` session (where USB Break does not exit back to EdgeTX CLI).
 */
export const SLAPRF_SBLP_CRSF_FRAME = new Uint8Array([
  0xee, 0x08, 0x2d, 0xce, 0xea, 0x53, 0x42, 0x4c, 0x50, 0xad,
]);

/**
 * Wraps an EdgeTX STM32 USB CDC Virtual COM Port so every `open()` (including `esptool-js`
 * `"no_reset"` connects and `changeBaudrate` reopens) uses a 16 KB buffer and asserts `DTR=true`.
 */
export function wrapEdgeTxSerialPort(port: WebSerialPort): WebSerialPort {
  const raw = port as WebSerialPort & {
    getInfo?: () => Record<string, unknown>;
    setBaudRate?: (baud: number) => Promise<void>;
  };
  const wrapped: WebSerialPort & { getInfo?: () => Record<string, unknown> } = {
    get readable() {
      return raw.readable;
    },
    get writable() {
      return raw.writable;
    },
    getInfo() {
      return typeof raw.getInfo === "function" ? raw.getInfo() : {};
    },
    async open(options: { baudRate: number; bufferSize?: number } & Record<string, unknown>) {
      await raw.open({
        ...options,
        bufferSize: Math.max(options?.bufferSize ?? 0, 16384),
      });
      if (typeof raw.setSignals === "function") {
        await raw.setSignals({ dataTerminalReady: true, requestToSend: false }).catch(() => {});
      }
    },
    async close() {
      await raw.close();
    },
    async setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean; break?: boolean }) {
      if (typeof raw.setSignals === "function") {
        await raw.setSignals(signals);
      }
    },
  };
  return wrapped;
}

function summarizeCliTranscript(raw: string): string {
  const compact = raw
    .split(/\n+/)
    .map((line) => line.replace(/^>\s*/, "").trim())
    .filter(Boolean)
    .slice(-5)
    .join(" | ");
  return compact.length > 180 ? `${compact.slice(0, 177)}…` : compact;
}

/**
 * Returns true only when `raw` contains an authentic EdgeTX USB-VCP CLI prompt or command echo
 * (and NOT ESP32 `115200`-baud ROM boot text like `"ets Jul 29 2019..."` or `0x00`/`0xF8` UART
 * framing noise forwarded through an still-active EdgeTX `2.8–2.10` `serialpassthrough` session).
 */
export function hasEdgeTxCliResponse(raw: string): boolean {
  const clean = raw.replace(/\r/g, "");
  return (
    /(?:^|\n)\s*>\s*$/.test(clean) ||
    /(?:^|\n)\s*>\s+[A-Za-z]/.test(clean) ||
    /\bset:\s+(?:pulses|rfmod|bootcmd|bootpin|invalid)\b/i.test(clean) ||
    /\bserialpassthrough\s+rfmod\b/i.test(clean) ||
    /\b(?:invalid|unknown)\s+command\b/i.test(clean)
  );
}

async function runEdgeTxCliSequence(
  port: WebSerialPort,
  baudRate: number,
  steps: ReadonlyArray<{ cmd: string; waitMs: number }>,
  wait: (ms: number) => Promise<void>,
  stopIfSilentAfterFirstStep = false
): Promise<EdgeTxPassthroughResult> {
  await port.open({ baudRate, bufferSize: 16384 });
  let cliTranscript = "";
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let readDone: Promise<void> = Promise.resolve();
  let stopReading = false;
  try {
    // Assert DTR so STM32 USB CDC VCP enables the EdgeTX CLI TX path, and pulse USB Break BEFORE
    // locking `port.readable` so Chromium WebSerial never aborts the reader with a `BreakError`.
    if (typeof port.setSignals === "function") {
      await port.setSignals({ dataTerminalReady: true, requestToSend: false }).catch(() => {});
      await port.setSignals({ break: true }).catch(() => {});
      await wait(80);
      await port.setSignals({ break: false }).catch(() => {});
      await wait(stopIfSilentAfterFirstStep ? 600 : 250);
    }

    if (port.readable) {
      const dec = new TextDecoder();
      readDone = (async () => {
        while (!stopReading && port.readable) {
          try {
            reader = port.readable.getReader();
          } catch {
            break;
          }
          try {
            while (!stopReading && reader) {
              const { value, done } = await reader.read();
              if (done) {
                stopReading = true;
                break;
              }
              if (value && value.length > 0) {
                cliTranscript += dec.decode(value, { stream: true });
                if (cliTranscript.length > 2048) {
                  cliTranscript = cliTranscript.slice(-2048);
                }
              }
            }
          } catch (err) {
            const name = err instanceof Error ? err.name : "";
            const recoverable =
              name === "BreakError" ||
              name === "FramingError" ||
              name === "ParityError" ||
              name === "BufferOverrunError";
            if (!recoverable) {
              break;
            }
          } finally {
            try {
              reader?.releaseLock();
            } catch {
              // Ignore if already released.
            }
            reader = null;
          }
        }
      })();
    }

    const writer = port.writable?.getWriter();
    if (!writer) {
      throw new Error("Selected USB serial port is not writable.");
    }
    try {
      const enc = new TextEncoder();
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        const prevTranscriptLen = cliTranscript.length;
        await writer.write(enc.encode(step.cmd));
        if (stopIfSilentAfterFirstStep && i === 0) {
          // Give EdgeTX 2.11+ up to 2.5s after the 600ms post-Break settle (>3.1s total budget) to echo `> `,
          // advancing immediately as soon as `> ` arrives; on EdgeTX 2.8–2.10 (locked in passthrough), this
          // 3.1s window also gives the freshly reset Main ExpressLRS TX plenty of time to finish booting.
          const probeBudgetMs = Math.max(step.waitMs, 2500);
          let elapsed = 0;
          while (elapsed < probeBudgetMs && !hasEdgeTxCliResponse(cliTranscript)) {
            const sliceMs = Math.min(50, probeBudgetMs - elapsed);
            await wait(sliceMs);
            elapsed += sliceMs;
          }
          if (!hasEdgeTxCliResponse(cliTranscript)) {
            // EdgeTX 2.8–2.10 stays inside `while (usbPlugged())` passthrough after USB Break
            // (and may forward booting ESP32 ROM banner bytes / framing noise rather than `> `).
            // Stop immediately so we do not blast ASCII CLI text into the booting ESP32 UART.
            break;
          }
          continue;
        }
        // For `set ...` commands when CLI is active, wait up to 1.5s for EdgeTX `cliTask` to echo
        // `set:` / `>` before starting the hardware settle timer (`step.waitMs`).
        if (step.cmd.startsWith("set ") && hasEdgeTxCliResponse(cliTranscript)) {
          let ackWait = 0;
          while (ackWait < 1500 && !hasEdgeTxCliResponse(cliTranscript.slice(prevTranscriptLen))) {
            await wait(40);
            ackWait += 40;
          }
        }
        if (step.waitMs > 0) {
          await wait(step.waitMs);
        }
      }
    } finally {
      writer.releaseLock();
    }
  } finally {
    stopReading = true;
    if (reader) {
      await reader.cancel().catch(() => {});
      try {
        reader.releaseLock();
      } catch {
        // Ignore if already released.
      }
    }
    await readDone.catch(() => {});
    await port.close().catch(() => {});
  }
  await wait(150);

  const normalized = cliTranscript.replace(/\r/g, "").trim();
  const cliResponded = hasEdgeTxCliResponse(cliTranscript);
  if (cliResponded) {
    const lower = normalized.toLowerCase();
    if (lower.includes("has no bootcmd pin") || lower.includes("invalid module")) {
      throw new Error(
        `EdgeTX CLI reported that this radio's internal module does not expose a bootpin (${summarizeCliTranscript(normalized)}). Use 'Download .bin' and flash over the backpack's Wi-Fi portal instead.`
      );
    }
    if (lower.includes("invalid port") || lower.includes("unknown command")) {
      throw new Error(
        `EdgeTX CLI rejected serialpassthrough (${summarizeCliTranscript(normalized)}). Ensure EdgeTX is 2.7+ and try again, or use 'Download .bin' over Wi-Fi.`
      );
    }
  }
  return { cliTranscript: normalized, cliResponded };
}

/**
 * Drives the EdgeTX USB Serial (VCP) CLI to hold `bootpin 1` BEFORE powering on `rfmod 0`,
 * placing the Main ExpressLRS TX MCU (`ESP32` / `ESP32-S3`) directly into its `115200`-baud ROM
 * bootloader and releasing `bootpin 0` before entering `serialpassthrough rfmod 0 115200`.
 */
export async function enterEdgeTxMainTxBootloader(
  port: WebSerialPort,
  baudRate = 115200,
  wait: (ms: number) => Promise<void> = sleep
): Promise<EdgeTxPassthroughResult> {
  return runEdgeTxCliSequence(
    port,
    baudRate,
    [
      { cmd: "\n", waitMs: 250 },
      { cmd: "set pulses 0\n", waitMs: 300 },
      { cmd: "set rfmod 0 power off\n", waitMs: 1000 },
      { cmd: "set rfmod 0 bootpin 1\n", waitMs: 250 },
      { cmd: "set rfmod 0 power on\n", waitMs: 600 },
      { cmd: "set rfmod 0 bootpin 0\n", waitMs: 250 },
      { cmd: `serialpassthrough rfmod 0 ${baudRate}\n`, waitMs: 450 },
    ],
    wait
  );
}

/**
 * Drives the EdgeTX USB Serial (VCP) CLI to power-cycle internal `rfmod 0`, pulse its `bootpin`
 * while ExpressLRS TX firmware is running (triggering `checkBackpackUpdate()` -> ESP8285/ESP32-C3
 * backpack bootloader passthrough), and start `serialpassthrough rfmod 0 <baudRate>`.
 * When `stopIfSilent` is true (Stage 2 transition), aborts after the initial `"\n"` probe if
 * EdgeTX 2.8–2.10 remained in passthrough instead of returning to the `> ` CLI prompt.
 */
export async function enterEdgeTxBackpackPassthrough(
  port: WebSerialPort,
  baudRate = SAFE_PASSTHROUGH_BAUD,
  wait: (ms: number) => Promise<void> = sleep,
  stopIfSilent = false
): Promise<EdgeTxPassthroughResult> {
  return runEdgeTxCliSequence(
    port,
    baudRate,
    [
      { cmd: "\n", waitMs: 300 },
      { cmd: "set pulses 0\n", waitMs: 300 },
      { cmd: "set rfmod 0 power off\n", waitMs: 1000 },
      { cmd: "set rfmod 0 power on\n", waitMs: 4000 },
      { cmd: "set rfmod 0 bootpin 1\n", waitMs: 400 },
      { cmd: "set rfmod 0 bootpin 0\n", waitMs: 300 },
      { cmd: `serialpassthrough rfmod 0 ${baudRate}\n`, waitMs: 650 },
    ],
    wait,
    stopIfSilent
  );
}

/**
 * Triggers a full RTC-domain hardware reset (`RTC_WDT_STG_SEL_RESET_RTC` = stage 4) from the
 * `esptool-js` RAM stub so the ESP32 / ESP32-S3 re-samples its GPIO0 strapping pin (`bootpin` was
 * already released to `0` before passthrough) and boots cleanly into normal `SPI_FAST_FLASH_BOOT`
 * application mode. Note: `RTC_CNTL_SW_SYS_RST` (`0x3ff48000` bit 31) does NOT re-sample GPIO0 on
 * ESP32 and leaves `DOWNLOAD_BOOT` (`boot:0x1`) latched.
 */
export async function rebootEsp32FromStub(
  loader: { readReg?: (addr: number) => Promise<number>; writeReg: (addr: number, val: number) => Promise<unknown> },
  isEsp32S3: boolean,
  wait: (ms: number) => Promise<void> = sleep
): Promise<void> {
  const wdtWprotectAddr = isEsp32S3 ? 0x600080b0 : 0x3ff480a4;
  const wdtConfig1Addr = isEsp32S3 ? 0x6000809c : 0x3ff48090;
  const wdtConfig0Addr = isEsp32S3 ? 0x60008098 : 0x3ff4808c;
  // WDT_EN (1<<31) | STG0=RESET_RTC (4<<28) | CPU/SYS reset lengths + PRO/APP CPU reset (+ CHIP_RESET on S3)
  const wdtConfig0Val = isEsp32S3 ? 0xc007ed14 : 0xc001fb00;
  try {
    await loader.writeReg(wdtWprotectAddr, 0x50d83aa1);
    await loader.writeReg(wdtConfig1Addr, 2000); // ~15 ms RTC slow-clock ticks
    await Promise.race([loader.writeReg(wdtConfig0Addr, wdtConfig0Val).catch(() => {}), wait(250)]);
    await wait(80);
  } catch {
    // Ignore disconnect/timeout caused by immediate RTC WDT reset.
  }
}

const MAX_STAGE2_RX_CAPTURE_BYTES = 256;

export interface Stage2RxCapture {
  totalBytes: number;
  head: Uint8Array;
}

export function createStage2RxCapture(): Stage2RxCapture {
  return { totalBytes: 0, head: new Uint8Array(0) };
}

function appendStage2RxCapture(capture: Stage2RxCapture | undefined, chunk: Uint8Array): void {
  if (!capture || chunk.length === 0) return;
  capture.totalBytes += chunk.length;
  if (capture.head.length >= MAX_STAGE2_RX_CAPTURE_BYTES) return;
  const take = Math.min(chunk.length, MAX_STAGE2_RX_CAPTURE_BYTES - capture.head.length);
  const next = new Uint8Array(capture.head.length + take);
  next.set(capture.head, 0);
  next.set(chunk.subarray(0, take), capture.head.length);
  capture.head = next;
}

/**
 * Formats a compact, non-sensitive hex + printable ASCII preview of bytes received during Stage 2
 * passthrough drain (ESP32/ESP8285 ROM boot banners, `0x00` UART transitions, or silence).
 */
export function formatStage2RxSample(capture: Stage2RxCapture | null | undefined, maxPreviewBytes = 32): string {
  if (!capture || capture.totalBytes <= 0 || capture.head.length === 0) {
    return "0 B";
  }
  const slice = capture.head.subarray(0, Math.min(maxPreviewBytes, capture.head.length));
  const hexParts: string[] = [];
  let ascii = "";
  for (let i = 0; i < slice.length; i++) {
    const b = slice[i];
    hexParts.push(b.toString(16).padStart(2, "0"));
    ascii += b >= 0x20 && b <= 0x7e && b !== 0x22 && b !== 0x5c ? String.fromCharCode(b) : ".";
  }
  const ellipsis = capture.totalBytes > slice.length ? "…" : "";
  return `${capture.totalBytes} B [${hexParts.join(" ")}${ellipsis}] "${ascii}${ellipsis}"`;
}

async function drainPortWhileWaiting(
  port: WebSerialPort,
  durationMs: number,
  wait: (ms: number) => Promise<void>,
  rxCapture?: Stage2RxCapture
): Promise<void> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let pumpDone: Promise<void> = Promise.resolve();
  if (port.readable) {
    reader = port.readable.getReader();
    pumpDone = (async () => {
      try {
        while (reader) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length > 0) {
            appendStage2RxCapture(rxCapture, value);
          }
        }
      } catch {
        // Expected on reader.cancel()
      }
    })();
  }
  try {
    await wait(durationMs);
  } finally {
    if (reader) {
      await reader.cancel().catch(() => {});
      try {
        reader.releaseLock();
      } catch {
        // Ignore if already released
      }
      await pumpDone.catch(() => {});
    }
  }
}

/**
 * On EdgeTX 2.8–2.10 radios where `serialpassthrough` stays active until USB unplug (`while (usbPlugged())`),
 * trains `CRSFHandset::UARTwdt()` autobaud at `115200` baud and sends the CRC-verified CRSF `0x2D` `"SBLP"`
 * trigger to our newly booted CRSF-bridged Main ExpressLRS TX, instructing `devBackpack.cpp` to toggle
 * `GPIO_PIN_BACKPACK_BOOT` + `GPIO_PIN_BACKPACK_EN` and enter `passthroughBaud` (`115200`) TX Backpack
 * passthrough with zero mid-passthrough UART baud-rate transitions, draining any `74880`-baud ESP8285 ROM
 * boot banner bytes before `esptool-js` starts SLIP framing.
 */
export async function triggerInPassthroughBackpackBootloader(
  port: WebSerialPort,
  wait: (ms: number) => Promise<void> = sleep,
  force115200Autobaud = true,
  rxCapture?: Stage2RxCapture,
  passthroughBaud = SAFE_PASSTHROUGH_BAUD
): Promise<void> {
  if (passthroughBaud === 115200) {
    // Keep EdgeTX `USART1`, Main ESP32 `CRSFHandset`/`startPassthrough()`, and ESP8285/ESP32-C3 ROM
    // bootloader at 115200 baud continuously from start to finish (zero mid-passthrough baud changes!).
    // Wait >=1.25s (5 x 250ms `CRSFHandset::UARTwdt()` ticks) so the freshly booted (or retried) Main TX
    // is cleanly in `INIT` state before sending the 64-byte `0x55` hardware autobaud preamble.
    await wait(1250);
    await port.open({ baudRate: 115200, bufferSize: 16384 });
    try {
      if (typeof port.setSignals === "function") {
        await port.setSignals({ dataTerminalReady: true, requestToSend: false }).catch(() => {});
      }
      await wait(120);
      const writer = port.writable?.getWriter();
      if (writer) {
        try {
          // 64 bytes of 0x55 (>300 signal edges) trains ESP32 `UART_AUTOBAUD_REG(0)`.
          // CRITICAL (`CRSFHandset.cpp`): `UARTwdt()` ticks every 250ms — Tick 1 (0..250ms) sets `state = MEASURED`
          // (`115200` uninverted), while Tick 2 (+250ms later = 500ms) flips `UARTinverted = !UARTinverted`!
          // Waiting 310ms lands squarely after Tick 1 and well before Tick 2.
          const preamble = new Uint8Array(64).fill(0x55);
          await writer.write(preamble);
          await wait(310);
          await writer.write(SLAPRF_SBLP_CRSF_FRAME);
        } finally {
          writer.releaseLock();
        }
      }
      // Stay on the exact same open 115200 session while `startPassthrough()` completes its 252ms
      // `BACKPACK_EN` reset + `uplink` flush and drain the 74880-baud ESP8285 ROM boot banner.
      await drainPortWhileWaiting(port, 850, wait, rxCapture);
    } finally {
      await port.close().catch(() => {});
    }
    return;
  }

  // Legacy / custom non-115200 passthroughBaud path:
  await wait(force115200Autobaud ? 1250 : 2200);
  const trySendAtBaud = async (baudRate: number, withAutobaudPreamble: boolean) => {
    await port.open({ baudRate, bufferSize: 16384 });
    try {
      if (typeof port.setSignals === "function") {
        await port.setSignals({ dataTerminalReady: true, requestToSend: false }).catch(() => {});
      }
      await wait(120);
      const writer = port.writable?.getWriter();
      if (writer) {
        try {
          if (withAutobaudPreamble) {
            const preamble = new Uint8Array(64).fill(0x55);
            await writer.write(preamble);
            await wait(310);
          }
          await writer.write(SLAPRF_SBLP_CRSF_FRAME);
        } finally {
          writer.releaseLock();
        }
      }
      await wait(45);
    } finally {
      await port.close().catch(() => {});
    }
  };

  if (force115200Autobaud) {
    await trySendAtBaud(115200, true);
  } else {
    try {
      await trySendAtBaud(400000, false);
    } catch {
      await trySendAtBaud(115200, true);
    }
  }

  await port.open({ baudRate: passthroughBaud, bufferSize: 16384 });
  try {
    await drainPortWhileWaiting(port, 750, wait, rxCapture);
  } finally {
    await port.close().catch(() => {});
  }
}

function parseColonMacToBytes(macStr: string | null | undefined): number[] | null {
  if (!macStr) return null;
  const parts = macStr.trim().split(":");
  if (parts.length !== 6) return null;
  const out: number[] = [];
  for (const p of parts) {
    const n = parseInt(p, 16);
    if (!Number.isFinite(n) || n < 0 || n > 255) return null;
    out.push(n);
  }
  return out;
}

export interface StubFlashReadLoaderLike {
  baudrate: number;
  chip?: {
    UART_DATE_REG_ADDR?: number;
  };
  transport: {
    read: (timeout?: number) => Promise<Uint8Array>;
    write: (data: Uint8Array) => Promise<void>;
    changeBaudrate: (baud: number) => Promise<boolean>;
    drainInput: (idleMs?: number, maxMs?: number) => Promise<void>;
    flushInput: () => void;
  };
  command: (op?: number, data?: Uint8Array, chk?: number, waitResponse?: boolean, timeout?: number) => Promise<unknown>;
  checkCommand: (
    desc?: string,
    op?: number,
    data?: Uint8Array,
    chk?: number,
    respLen?: number,
    timeout?: number
  ) => Promise<unknown>;
  isResponsive?: (attempts?: number) => Promise<boolean>;
  readReg?: (addr: number, timeout?: number) => Promise<number>;
  sync: () => Promise<unknown>;
}

function encodeU32LE(v: number): Uint8Array {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, v >>> 0, true);
  return buf;
}

function encodeU32LEPair(a: number, b: number): Uint8Array {
  const buf = new Uint8Array(8);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, a >>> 0, true);
  dv.setUint32(4, b >>> 0, true);
  return buf;
}

function encodeU32LEQuad(a: number, b: number, c: number, d: number): Uint8Array {
  const buf = new Uint8Array(16);
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, a >>> 0, true);
  dv.setUint32(4, b >>> 0, true);
  dv.setUint32(8, c >>> 0, true);
  dv.setUint32(12, d >>> 0, true);
  return buf;
}

function bytesToLowerHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

/**
 * Probes an already-running ESP32 RAM stub using a single-reply `ESP_READ_REG` (`isResponsive` / `readReg`).
 * IMPORTANT: Never call `ESPLoader.sync()` on a running RAM stub! The ROM bootloader sends 8 SLIP replies
 * to `ESP_SYNC` so `ESPLoader.sync()` loops `readPacket(8, 100)` 8 times, whereas the RAM stub only sends 1
 * SLIP reply and will always time out on packet #2.
 */
async function probeRunningStub(loader: StubFlashReadLoaderLike): Promise<boolean> {
  loader.transport.flushInput();
  if (typeof loader.isResponsive === "function") {
    return await loader.isResponsive(1);
  }
  if (typeof loader.readReg === "function") {
    const regAddr = loader.chip?.UART_DATE_REG_ADDR ?? 0x60000078;
    await loader.readReg(regAddr, 500);
    return true;
  }
  await loader.sync();
  return true;
}

/**
 * EdgeTX-safe stub baud rate switcher (`ESP_CHANGE_BAUDRATE` = `0x0f`).
 * Unlike `esptool-js`'s built-in `changeBaud()`, it probes the running stub via single-reply `readReg`
 * (`isResponsive`) and, if `targetBaud` fails on the host/bridge, cleanly commands the stub back to
 * `currentBaud` without invoking `"default_reset"` or clearing `IS_STUB`.
 */
export async function trySwitchStubBaud(
  loader: StubFlashReadLoaderLike,
  targetBaud: number,
  currentBaud: number,
  wait: (ms: number) => Promise<void> = sleep
): Promise<boolean> {
  if (targetBaud === currentBaud) {
    loader.baudrate = targetBaud;
    return true;
  }
  let stubAcceptedChange = false;
  let hostSwitchedToTarget = false;
  try {
    await loader.command(0x0f, encodeU32LEPair(targetBaud, currentBaud), undefined, true, 1200);
    stubAcceptedChange = true;
    await wait(45);
    await loader.transport.changeBaudrate(targetBaud);
    hostSwitchedToTarget = true;
    // Allow EdgeTX's passthrough loop ~60 ms to mirror `cliGetBaudRate()` onto `rfmod 0` UART
    await wait(60);
    await loader.transport.drainInput(60, 220);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        if (await probeRunningStub(loader)) {
          loader.baudrate = targetBaud;
          return true;
        }
      } catch {
        // Retry below
      }
      await wait(45);
    }
  } catch {
    // Fall through to clean `currentBaud` recovery below.
  }

  // If the ESP32 stub already switched to `targetBaud`, send a best-effort `ESP_CHANGE_BAUDRATE`
  // (`targetBaud -> currentBaud`) while the host is at `targetBaud` so both sides return to `currentBaud`.
  if (stubAcceptedChange && hostSwitchedToTarget) {
    await loader
      .command(0x0f, encodeU32LEPair(currentBaud, targetBaud), undefined, false, 300)
      .catch(() => {});
    await wait(45);
  }

  // Restore host serial port to `currentBaud` and verify stub responsiveness without resetting the MCU.
  await loader.transport.changeBaudrate(currentBaud).catch(() => false);
  await wait(60);
  await loader.transport.drainInput(60, 220).catch(() => {});
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      if (await probeRunningStub(loader)) {
        break;
      }
    } catch {
      // Retry below
    }
    await wait(45);
  }
  loader.baudrate = currentBaud;
  return false;
}

export interface FastFlashReadResult {
  bytes: Uint8Array;
  activeBaud: number;
  fellBack: boolean;
  baudSwitchRejected: boolean;
}

/**
 * Reads `totalLength` bytes starting at `baseAddr` into a single pre-allocated `Uint8Array` (avoiding
 * `esptool-js`'s `O(N^2)` buffer copies and `max_in_flight = 64` UART burst overflow):
 *   1. Upgrades the running ESP32 stub to `fastBaud` (`460800`) and reads in `64 KB` MD5-verified
 *      windows with `512 B` stop-and-wait packets (`max_in_flight = 1`), sized specifically so EdgeTX
 *      2.8–2.10's 128-byte STM32 `INTMODULE_FIFO_SIZE` UART RX ring buffer never overruns (`~25 KB/s`).
 *   2. Retries a transient single-window glitch once at the current baud; if it fails again, steps down
 *      through `midBaud` (`230400`, `4 KB` × `8` in-flight = `~21 KB/s` zero-overrun) and finally
 *      `fallbackBaud` (`115200`), resuming from that exact `64 KB` window without losing prior progress.
 */
export async function readFlashFastWithFallback(
  loader: StubFlashReadLoaderLike,
  baseAddr: number,
  totalLength: number,
  opts?: {
    initialBaud?: number;
    fastBaud?: number;
    midBaud?: number;
    fallbackBaud?: number;
    windowSize?: number;
    fastPacketSize?: number;
    midPacketSize?: number;
    midMaxInFlight?: number;
    fallbackPacketSize?: number;
    fallbackMaxInFlight?: number;
    packetTimeoutMs?: number;
    wait?: (ms: number) => Promise<void>;
    onProgress?: (readSoFar: number, total: number, activeBaud: number) => void;
  }
): Promise<FastFlashReadResult> {
  const initialBaud = opts?.initialBaud ?? 115200;
  const fastBaud = opts?.fastBaud ?? 460800;
  const fallbackBaud = opts?.fallbackBaud ?? 115200;
  const midBaud = opts?.midBaud ?? (fastBaud > 230400 && fallbackBaud < 230400 ? 230400 : fallbackBaud);
  const windowSize = opts?.windowSize ?? 0x10000;
  const fastPacketSize = opts?.fastPacketSize ?? 512;
  const midPacketSize = opts?.midPacketSize ?? 4096;
  const midMaxInFlight = opts?.midMaxInFlight ?? 8;
  const fallbackPacketSize = opts?.fallbackPacketSize ?? 4096;
  const fallbackMaxInFlight = opts?.fallbackMaxInFlight ?? 8;
  const packetTimeoutMs = opts?.packetTimeoutMs ?? 2500;
  const wait = opts?.wait ?? sleep;

  const out = new Uint8Array(totalLength);
  let activeBaud = initialBaud;
  let fellBack = false;
  let baudSwitchRejected = false;

  if (fastBaud > activeBaud) {
    const switched = await trySwitchStubBaud(loader, fastBaud, activeBaud, wait);
    if (switched) {
      activeBaud = fastBaud;
    } else if (midBaud > activeBaud && midBaud < fastBaud) {
      fellBack = true;
      const midSwitched = await trySwitchStubBaud(loader, midBaud, activeBaud, wait);
      if (midSwitched) {
        activeBaud = midBaud;
      } else {
        baudSwitchRejected = true;
      }
    } else {
      fellBack = true;
      baudSwitchRejected = true;
    }
  }

  const abortInFlightStubRead = async (winLen: number) => {
    // Sending the terminal `winLen` byte count unblocks `handle_flash_read()` to stream any remaining
    // bytes of the current `64 KB` window (up to ~1.4s at 460800 or ~2.8s at 230400), emit its trailing
    // 16-byte MD5, and return cleanly to the stub command loop. Drain until serial goes idle for 160 ms!
    for (let i = 0; i < 2; i++) {
      await loader.transport.write(encodeU32LE(winLen)).catch(() => {});
      await wait(25);
    }
    await loader.transport.drainInput(160, 3200).catch(() => {});
    for (let i = 0; i < 3; i++) {
      try {
        if (await probeRunningStub(loader)) {
          break;
        }
      } catch {
        // Retry below
      }
      await wait(45);
    }
  };

  let offset = 0;
  let retriesAtCurrentBaud = 0;
  let lastProgressBytes = 0;

  while (offset < totalLength) {
    const winLen = Math.min(windowSize, totalLength - offset);
    const pktSize =
      activeBaud > midBaud && activeBaud > fallbackBaud
        ? fastPacketSize
        : activeBaud > fallbackBaud
          ? midPacketSize
          : fallbackPacketSize;
    const maxInFlight =
      activeBaud > midBaud && activeBaud > fallbackBaud
        ? 1
        : activeBaud > fallbackBaud
          ? midMaxInFlight
          : fallbackMaxInFlight;

    try {
      loader.transport.flushInput();
      const status = await loader.checkCommand(
        "read flash",
        0xd2,
        encodeU32LEQuad(baseAddr + offset, winLen, pktSize, maxInFlight)
      );
      if (status !== 0) {
        throw new Error(`Stub rejected ESP_READ_FLASH with status ${String(status)}`);
      }

      let winRead = 0;
      while (winRead < winLen) {
        const expectedChunkLen = Math.min(pktSize, winLen - winRead);
        const chunk = await loader.transport.read(packetTimeoutMs);
        if (!(chunk instanceof Uint8Array) || chunk.length !== expectedChunkLen) {
          throw new Error(
            `Unexpected flash read chunk (${chunk instanceof Uint8Array ? chunk.length : typeof chunk} B, expected ${expectedChunkLen} B)`
          );
        }
        out.set(chunk, offset + winRead);
        winRead += chunk.length;
        await loader.transport.write(encodeU32LE(winRead));

        const totalRead = offset + winRead;
        if (totalRead - lastProgressBytes >= 4096 || totalRead === totalLength) {
          lastProgressBytes = totalRead;
          opts?.onProgress?.(totalRead, totalLength, activeBaud);
        }
      }

      const digest = await loader.transport.read(packetTimeoutMs);
      if (!(digest instanceof Uint8Array) || digest.length !== 16) {
        throw new Error(`Invalid flash MD5 digest length (${digest instanceof Uint8Array ? digest.length : typeof digest})`);
      }
      const gotMd5 = bytesToLowerHex(digest);
      const wantMd5 = md5LowerHex(out.subarray(offset, offset + winLen));
      if (gotMd5 !== wantMd5) {
        throw new Error(`Flash read MD5 mismatch at 0x${(baseAddr + offset).toString(16)} (${gotMd5} !== ${wantMd5})`);
      }

      offset += winLen;
      retriesAtCurrentBaud = 0;
    } catch (winErr) {
      await abortInFlightStubRead(winLen);
      if (retriesAtCurrentBaud < 1) {
        retriesAtCurrentBaud++;
        lastProgressBytes = offset;
        continue;
      }
      if (activeBaud > fallbackBaud) {
        const nextBaud = activeBaud > midBaud && midBaud > fallbackBaud ? midBaud : fallbackBaud;
        const switchedDown = await trySwitchStubBaud(loader, nextBaud, activeBaud, wait);
        if (!switchedDown && nextBaud !== fallbackBaud) {
          await trySwitchStubBaud(loader, fallbackBaud, activeBaud, wait);
          activeBaud = fallbackBaud;
        } else {
          activeBaud = nextBaud;
        }
        fellBack = true;
        retriesAtCurrentBaud = 0;
        lastProgressBytes = offset;
        opts?.onProgress?.(offset, totalLength, activeBaud);
        continue;
      }
      throw winErr;
    }
  }

  return { bytes: out, activeBaud, fellBack, baudSwitchRejected };
}

export interface RadioFlashStepDef {
  id: string;
  label: string;
  weight: number;
}

export type RadioFlashStepStatus = "upcoming" | "active" | "done" | "paused";

export interface RadioFlashStepSnapshot {
  id: string;
  label: string;
  weight: number;
  status: RadioFlashStepStatus;
  percent: number;
  badge: string | null;
}

export function getRadioFlashStepDefs(
  target: "backpack" | "lua",
  opts?: { saveMainTxBackup?: boolean }
): RadioFlashStepDef[] {
  if (target === "lua") {
    return [
      { id: "verify_sd", label: "Verify SD card", weight: 15 },
      { id: "clean_luac", label: "Clear cached .luac", weight: 20 },
      { id: "copy_lua", label: "Copy Lua scripts", weight: 65 },
    ];
  }
  if (opts?.saveMainTxBackup) {
    return [
      { id: "inspect", label: "Inspect ExpressLRS", weight: 12 },
      { id: "backup", label: "Back up TX firmware", weight: 36 },
      { id: "main_tx", label: "Main ExpressLRS TX", weight: 26 },
      { id: "backpack", label: "SlapRF Link Backpack", weight: 26 },
    ];
  }
  return [
    { id: "inspect", label: "Inspect ExpressLRS", weight: 16 },
    { id: "main_tx", label: "Main ExpressLRS TX", weight: 44 },
    { id: "backpack", label: "SlapRF Link Backpack", weight: 40 },
  ];
}

export function computeWeightedStepOverallPercent(
  steps: readonly RadioFlashStepDef[],
  activeStepId: string,
  activeStepPercent: number
): number {
  const totalWeight = steps.reduce((acc, s) => acc + s.weight, 0) || 100;
  const clampedStep = Math.max(0, Math.min(100, activeStepPercent));
  let earned = 0;
  for (const s of steps) {
    if (s.id === activeStepId) {
      earned += s.weight * (clampedStep / 100);
      break;
    }
    earned += s.weight;
  }
  return Math.max(0, Math.min(100, (earned / totalWeight) * 100));
}

/**
 * Auto-detects the radio's installed ExpressLRS TX firmware via ESP32 ROM bootloader inspection,
 * preserves the user's existing binding phrase/UID, regulatory domain, and NVS/SPIFFS settings,
 * flashes the CRSF `0xCE`-bridged ExpressLRS `3.6.4` or `4.1.0` Main TX ONLY if missing, and
 * seamlessly transitions via USB Break on the same open USB session to flash the SlapRF Link TX Backpack.
 */
export async function flashRadioOneShotWithEsptool(
  cfg: BackpackFlashConfig,
  onProgress: ProgressCallback
): Promise<RadioOneShotFlashResult> {
  if (!hasBrowserWebSerial()) {
    throw new Error("Flashing over USB requires Chrome, Edge, or Opera on a desktop computer.");
  }

  const radioSpec = getSupportedBackpackRadio(cfg.radioId);
  const stepDefs = getRadioFlashStepDefs("backpack", {
    saveMainTxBackup: Boolean(cfg.downloadMainTxBackup && cfg.onBackupReady),
  });
  const diag = cfg.diagnostics;
  let maxOverallPct = 0;
  const emitProgress: ProgressCallback = (p) => {
    if (p.percent > maxOverallPct) {
      maxOverallPct = p.percent;
    }
    const monotonicPct = p.stage === "done" ? 100 : Math.max(maxOverallPct, p.percent);
    const next: FlashProgress = { ...p, percent: monotonicPct };
    if (diag) {
      diag.lastProgressPercent = Math.round(next.percent);
      diag.lastProgressDetail = next.detail;
    }
    onProgress(next);
  };
  const emitStep = (
    stepId: string,
    stepPercent: number,
    stage: FlashProgress["stage"],
    detail: string,
    extra?: { creepMax?: number; badge?: string }
  ) => {
    const clamped = Math.max(0, Math.min(100, stepPercent));
    const overall =
      stage === "done" ? 100 : computeWeightedStepOverallPercent(stepDefs, stepId, clamped);
    emitProgress({
      stage,
      percent: overall,
      detail,
      stepId,
      stepPercent: clamped,
      stepCreepMax: extra?.creepMax,
      stepBadge: extra?.badge,
    });
  };

  emitStep(
    "inspect",
    6,
    "connecting",
    `Loading firmware catalog & ${radioSpec.chipLabel} backpack image for ${radioSpec.name}…`,
    { creepMax: 14 }
  );
  const [targetsCatalog, baseBackpackBin] = await Promise.all([
    fetchElrsTxTargetsCatalog(),
    fetchRadioBackpackBin(cfg.radioId),
  ]);
  const elrsTarget = targetsCatalog.radios[cfg.radioId];
  if (!elrsTarget) {
    throw new Error(`No ExpressLRS Unified TX layout registered for ${radioSpec.name}.`);
  }
  const passthroughBaud =
    typeof elrsTarget.layout?.passthrough_baud === "number" && (elrsTarget.layout.passthrough_baud as number) > 0
      ? (elrsTarget.layout.passthrough_baud as number)
      : SAFE_PASSTHROUGH_BAUD;
  if (diag) {
    diag.expectedElrsSlug = elrsTarget.slug;
    diag.expectedElrsPlatform = elrsTarget.platform;
    diag.expectedElrsProduct = elrsTarget.productName;
    diag.targetPassthroughBaud = passthroughBaud;
    diag.mainTxAction = diag.mainTxAction ?? "not_reached";
    diag.stage2TransitionMethod = diag.stage2TransitionMethod ?? "not_reached";
  }

  const serial = (navigator as unknown as {
    serial: { requestPort(opts?: Record<string, unknown>): Promise<WebSerialPort> };
  }).serial;

  emitStep("inspect", 15, "connecting", "Select your radio's USB Serial (VCP) port…");
  // Do not filter by Espressif VID: EdgeTX radios enumerate as STM32 Virtual COM Port (0x0483:0x5740).
  const rawPort = await serial.requestPort({});
  if (diag) {
    diag.usbVidPid = formatUsbPortVidPid(rawPort);
  }
  cfg.onPortSelected?.(rawPort);
  const port = wrapEdgeTxSerialPort(rawPort);

  const createSilentLoader = (romBaudrate: number, baudrate: number) => {
    const transport = new Transport(port as unknown as ConstructorParameters<typeof Transport>[0], false);
    const loader = new ESPLoader({
      transport,
      baudrate,
      romBaudrate,
      terminal: {
        clean() {},
        write() {},
        writeLine() {},
      },
    });
    // Match official ExpressLRS web-flasher (`method === 'etx'`): cap RAM-stub upload and flash write
    // SLIP blocks at 2 KB (`0x0800`) instead of `esptool-js` defaults (`6 KB` / `16 KB`) so USB bulk-OUT
    // bursts never overflow EdgeTX's STM32 VCP -> internal module UART passthrough ring buffer.
    const passthroughLoader = loader as unknown as { ESP_RAM_BLOCK: number; FLASH_WRITE_SIZE: number };
    passthroughLoader.ESP_RAM_BLOCK = 0x0800;
    passthroughLoader.FLASH_WRITE_SIZE = 0x0800;
    return { transport, loader };
  };

  const skipStage1 = Boolean(
    cfg.skipMainTxStage && !cfg.forceFlashMainTx && !(cfg.downloadMainTxBackup && cfg.onBackupReady)
  );

  let mainTxAction: "skipped" | "flashed" = "skipped";
  let detectedElrsVersion: string | null = null;
  let flashedElrsVersion: string | null = null;
  let preserved: PreservedElrsOptions;

  if (skipStage1) {
    // Main ExpressLRS TX was already verified/updated on the previous attempt: do NOT enter Stage 1
    // `serialpassthrough rfmod 0 115200` (which traps EdgeTX 2.8–2.10 inside `while (usbPlugged())`),
    // so Stage 2 can drive EdgeTX's native CLI `bootpin` passthrough straight at 460800 baud.
    const cachedUid = isValidUidArray(cfg.preservedUidBytes) ? [...cfg.preservedUidBytes] : null;
    preserved = extractPreservedElrsOptions({
      efuseMacBytes: cachedUid,
      overrideBindingPhrase: cfg.bindingPhrase,
    });
    if (cachedUid && !cfg.bindingPhrase) {
      preserved.effectiveUidBytes = cachedUid;
      preserved.uidHex = formatUidHex12(cachedUid);
    }
    if (diag) {
      diag.stage1SkippedBecauseReady = true;
      diag.mainTxAction = "skipped";
    }
    emitStep("inspect", 100, "connecting", "Main ExpressLRS TX verified on previous attempt.");
    emitStep(
      "main_tx",
      100,
      "connecting",
      "Main ExpressLRS TX already updated, jumping directly to TX Backpack…",
      { badge: "Up to date" }
    );
    cfg.onMainTxReady?.("skipped", preserved.effectiveUidBytes);
  } else {
    // ---- Stage 1: Inspect Main ExpressLRS TX @ 115200 ROM Baud & Preserve Existing Binding Phrase / Settings ----
    emitStep(
      "inspect",
      24,
      "connecting",
      `Entering ${radioSpec.name} Main ExpressLRS TX bootloader (115200 baud)…`,
      { creepMax: 52 }
    );
    const mainPassthrough = await enterEdgeTxMainTxBootloader(port, 115200);
    if (diag) {
      diag.stage1SkippedBecauseReady = false;
      diag.stage1CliResponded = mainPassthrough.cliResponded;
      diag.stage1CliSummary = summarizeCliTranscript(mainPassthrough.cliTranscript) || null;
    }

    // Sync and perform all `readFlash` inspections at 115200 baud so EdgeTX 2.10 USB CDC passthrough
    // never overflows its STM32 UART RX buffer on 4 KB ESP32->Host bursts; upgrade to 460800 for writeFlash.
    const { transport: mainTransport, loader: mainLoader } = createSilentLoader(115200, 115200);
    try {
      emitStep(
        "inspect",
        55,
        "connecting",
        "Syncing with Main ExpressLRS TX bootloader…",
        { creepMax: 72 }
      );
      let mainChipName: string;
      try {
        mainChipName = await mainLoader.main("no_reset");
      } catch (syncErr) {
        const baseMsg = syncErr instanceof Error ? syncErr.message : String(syncErr);
        if (baseMsg.toLowerCase().includes("failed to connect")) {
          if (!mainPassthrough.cliResponded) {
            throw new Error(
              `EdgeTX CLI did not respond on this USB serial port. Make sure the cable is plugged into the radio's top data USB-C port, USB mode is 'USB Serial (VCP)' (not Storage/Joystick), and SYS → Hardware → USB-VCP is set to CLI. Unplug & replug USB before retrying.`
            );
          }
          throw new Error(
            `EdgeTX entered passthrough, but the internal ExpressLRS TX MCU did not sync at 115200 baud. Unplug USB, reboot the radio, and try again. [CLI: ${summarizeCliTranscript(mainPassthrough.cliTranscript)}]`
          );
        }
        throw syncErr;
      }
      if (diag) {
        diag.detectedMainChip = mainChipName;
      }

      const upperMainChip = mainChipName.toUpperCase();
      const expectsS3 = elrsTarget.platform.toLowerCase().includes("s3");
      if (expectsS3 && !upperMainChip.includes("S3")) {
        throw new Error(
          `Detected ${mainChipName} internal TX on this radio, but ${radioSpec.name} uses ESP32-S3. Go back and select your exact radio model.`
        );
      }
      if (!expectsS3 && (upperMainChip.includes("S3") || upperMainChip.includes("C3") || upperMainChip.includes("8266") || upperMainChip.includes("8285"))) {
        throw new Error(
          `Detected ${mainChipName} internal TX on this radio, which does not match ${radioSpec.name} (ESP32). Go back and select your exact radio model.`
        );
      }

      // Read partition table (0x8000), otadata (0xe000), and active OTA slot `.rodata` header
      emitStep("inspect", 74, "reading", "Reading ESP32 partition table & active OTA slot…");
      const partBytes = await mainLoader.readFlash(0x8000, 0x400);
      const otaBytes = await mainLoader.readFlash(0xe000, 0x2000);
      const partLayout = parseEsp32PartitionTable(partBytes, otaBytes);

      emitStep("inspect", 82, "reading", "Inspecting installed ExpressLRS firmware signature…");
      let appHeadBytes = await mainLoader.readFlash(partLayout.activeAppAddr, 0x8000);
      let sig = inspectInstalledElrsSignature(appHeadBytes);
      if (!sig.targetName && !sig.version && partLayout.activeAppSize >= 0x20000) {
        // ESP-IDF 5.x (ELRS 4.x) can place options.cpp `.rodata` deeper in DROM; extend header scan to 128 KB
        const extra = await mainLoader.readFlash(partLayout.activeAppAddr + 0x8000, 0x18000);
        const combined = new Uint8Array(appHeadBytes.length + extra.length);
        combined.set(appHeadBytes, 0);
        combined.set(extra, appHeadBytes.length);
        appHeadBytes = combined;
        sig = inspectInstalledElrsSignature(appHeadBytes);
      }
      detectedElrsVersion = sig.version;
      if (diag) {
        diag.activeAppAddrHex = `0x${partLayout.activeAppAddr.toString(16)}`;
        diag.spiffsAddrHex = partLayout.spiffsAddr !== null ? `0x${partLayout.spiffsAddr.toString(16)}` : null;
        diag.detectedElrsVersion = sig.version;
        diag.detectedElrsMajor = sig.major;
        diag.detectedElrsTarget = sig.targetName;
        diag.hadBridgeMarkerBefore = sig.hasBridgeMarker;
        diag.detectedBridgeMarker = sig.bridgeMarker ?? null;
        diag.detectedBridgeRevision = sig.bridgeRevision ?? null;
      }

      validateDetectedElrsTargetAgainstRadio(sig.targetName, radioSpec.name, elrsTarget);

      // Walk ESP32 segment headers to read UnifiedConfiguration tail in < 80 ms
      emitStep("inspect", 89, "reading", "Reading binding phrase & Unified configuration…");
      const fwEnd = await locateFlashFirmwareEnd(
        async (relOff, len) => {
          if (relOff + len <= appHeadBytes.length) {
            return appHeadBytes.subarray(relOff, relOff + len);
          }
          return mainLoader.readFlash(partLayout.activeAppAddr + relOff, len);
        },
        partLayout.activeAppSize
      );
      if (diag) {
        diag.firmwareEndHex = fwEnd !== null ? `0x${fwEnd.toString(16)}` : null;
      }

      let unifiedTailBytes: Uint8Array | null = null;
      if (fwEnd !== null && fwEnd + 2704 <= partLayout.activeAppSize) {
        unifiedTailBytes = await mainLoader.readFlash(partLayout.activeAppAddr + fwEnd, 2704);
      }
      const installedPassthroughBaud = extractInstalledPassthroughBaud(unifiedTailBytes);
      if (diag) {
        diag.installedPassthroughBaud = installedPassthroughBaud;
      }

      // Read first 64 KB of SPIFFS / LittleFS partition to capture any Web-UI `/options.json` binding phrase override
      emitStep("inspect", 95, "reading", "Checking SPIFFS Web-UI settings & eFuse MAC…", { creepMax: 99 });
      let spiffsHeadBytes: Uint8Array | null = null;
      if (partLayout.spiffsAddr !== null && partLayout.spiffsSize > 0) {
        const scanLen = Math.min(0x10000, partLayout.spiffsSize);
        spiffsHeadBytes = await mainLoader.readFlash(partLayout.spiffsAddr, scanLen);
      }

      let efuseMacBytes: number[] | null = null;
      try {
        const macStr = await (mainLoader.chip as unknown as { readMac?: (l: unknown) => Promise<string> })?.readMac?.(
          mainLoader
        );
        efuseMacBytes = parseColonMacToBytes(macStr);
      } catch {
        efuseMacBytes = null;
      }

      preserved = extractPreservedElrsOptions({
        unifiedTailBytes,
        spiffsHeadBytes,
        appHeadBytes,
        efuseMacBytes,
        overrideBindingPhrase: cfg.bindingPhrase,
      });
      if (diag) {
        diag.preservedOptionsSource = preserved.source;
        diag.hasExplicitUid = preserved.hasExplicitUid;
      }
      emitStep(
        "inspect",
        100,
        "reading",
        `Detected ${sig.version ? `ExpressLRS ${sig.version}` : "ExpressLRS"} on ${mainChipName}.`
      );

      if (cfg.downloadMainTxBackup && cfg.onBackupReady) {
        const backupLen =
          fwEnd !== null ? Math.min(partLayout.activeAppSize, fwEnd + 4096) : Math.min(partLayout.activeAppSize, 0x1a0000);
        const kbBk = Math.max(1, Math.round(backupLen / 1024));
        emitStep(
          "backup",
          2,
          "reading",
          `Backing up current ExpressLRS TX firmware (0 / ${kbBk} KB)…`,
          { creepMax: 5 }
        );
        // Stay at 115200 baud end-to-end so EdgeTX passthrough never executes a mid-session UART baud switch.
        const backupRes = await readFlashFastWithFallback(
          mainLoader as unknown as StubFlashReadLoaderLike,
          partLayout.activeAppAddr,
          backupLen,
          {
            initialBaud: SAFE_PASSTHROUGH_BAUD,
            fastBaud: SAFE_PASSTHROUGH_BAUD,
            fallbackBaud: SAFE_PASSTHROUGH_BAUD,
            onProgress: (readSoFar, total) => {
              const frac = total > 0 ? Math.min(1, readSoFar / total) : 0;
              emitStep(
                "backup",
                2 + frac * 98,
                "reading",
                `Backing up current ExpressLRS TX firmware (${Math.round(readSoFar / 1024)} / ${kbBk} KB)…`
              );
            },
          }
        );
        const verSlug = sig.version ? `-${sig.version}` : "";
        cfg.onBackupReady(`${cfg.radioId}-elrs-tx${verSlug}-backup.bin`, backupRes.bytes);
      }

      if (
        shouldSkipMainTxFlash(sig, cfg, targetsCatalog, {
          installedPassthroughBaud,
          expectedPassthroughBaud: passthroughBaud,
        })
      ) {
        mainTxAction = "skipped";
        if (diag) {
          diag.mainTxAction = "skipped";
        }
        const revLabel = sig.bridgeRevision ? `v${sig.bridgeRevision}` : "installed";
        emitStep(
          "main_tx",
          100,
          "connecting",
          `ExpressLRS ${sig.version ?? "bridge"} (+SlapRF bridge ${revLabel}) already up to date, skipping Main TX…`,
          { badge: "Up to date" }
        );
      } else {
        const chosenMajor: "3" | "4" =
          sig.major ?? (cfg.fallbackElrsMajor === "4" ? "4" : "3");
        const targetRelease = targetsCatalog.releases[chosenMajor] ?? (chosenMajor === "4" ? "4.1.0" : "3.6.4");
        const expectedRev = parseBridgeMarkerRevision(targetsCatalog.marker);
        flashedElrsVersion = targetRelease;
        mainTxAction = "flashed";
        if (diag) {
          diag.mainTxAction = "flashing";
          diag.flashedElrsRelease = targetRelease;
        }

        const detectedLabel = sig.version ? `ExpressLRS ${sig.version}` : `ExpressLRS ${chosenMajor}.x`;
        const isPassthroughBaudUpgrade =
          sig.hasBridgeMarker && !cfg.forceFlashMainTx && installedPassthroughBaud !== passthroughBaud;
        const isSubversionUpgrade =
          sig.hasBridgeMarker &&
          !cfg.forceFlashMainTx &&
          (isPassthroughBaudUpgrade ||
            (sig.bridgeRevision !== null &&
              sig.bridgeRevision !== undefined &&
              expectedRev !== null &&
              sig.bridgeRevision < expectedRev) ||
            (Boolean(sig.version) && sig.version !== targetRelease));
        const bridgeUpgradeNote =
          isSubversionUpgrade && sig.bridgeRevision && expectedRev && sig.bridgeRevision < expectedRev
            ? `bridge v${sig.bridgeRevision} → v${expectedRev}`
            : `bridge${expectedRev ? ` v${expectedRev}` : ""}`;
        const actionVerb = isSubversionUpgrade
          ? "Updating"
          : sig.hasBridgeMarker
            ? "Re-flashing"
            : "Downloading";
        emitStep(
          "main_tx",
          4,
          "connecting",
          `Detected ${detectedLabel}: ${actionVerb.toLowerCase()} ExpressLRS ${targetRelease} (+SlapRF ${bridgeUpgradeNote}) & preserving settings…`,
          { creepMax: 12 }
        );
        const txBundleBin = await fetchElrsTxBridgeBin(targetRelease, elrsTarget.slug);
        const txFlashOpts = buildUnifiedElrsTxWriteFlashOptions(
          txBundleBin,
          elrsTarget,
          preserved.definesObj,
          (fileIdx: number, written: number, total: number) => {
            if (fileIdx < 3) {
              emitStep(
                "main_tx",
                26 + (fileIdx + 1) * 2,
                "writing",
                `Writing Main ExpressLRS TX ${targetRelease} boot headers…`
              );
              return;
            }
            const kbApp = Math.max(1, Math.round(total / 1024));
            const frac = total > 0 ? Math.min(1, written / total) : 0;
            emitStep(
              "main_tx",
              32 + frac * 64,
              "writing",
              `Updating Main ExpressLRS TX to ${targetRelease} (${Math.round(frac * kbApp)} / ${kbApp} KB · binding phrase preserved)…`
            );
          }
        );

        emitStep(
          "main_tx",
          14,
          "erasing",
          `Preparing Main ExpressLRS TX flash sectors for ${targetRelease} (preserving NVS & binding phrase)…`,
          { creepMax: 26 }
        );
        // Keep the RAM stub and EdgeTX passthrough locked at 115200 baud for reliable flow-controlled writes.
        await mainLoader.writeFlash(txFlashOpts);
        if (diag) {
          diag.mainTxAction = "flashed";
        }
        emitStep("main_tx", 100, "rebooting", `Updated Main ExpressLRS TX to ${targetRelease}.`);
      }

      // Hardware-reset Main ESP32 TX out of the RAM stub (`bootpin` was already reset to 0 before passthrough)
      // so our CRSF-bridged Main ExpressLRS TX boots cleanly for Stage 2 TX Backpack passthrough.
      await rebootEsp32FromStub(
        mainLoader as unknown as {
          readReg: (addr: number) => Promise<number>;
          writeReg: (addr: number, val: number) => Promise<unknown>;
        },
        expectsS3
      );
      cfg.onMainTxReady?.(mainTxAction, preserved.effectiveUidBytes);
    } finally {
      await mainTransport.disconnect().catch(() => {});
      await port.close().catch(() => {});
    }

    // Keep the progress bar moving smoothly while USB CDC & the rebooting Main TX settle between stages
    emitStep(
      "backpack",
      2,
      "connecting",
      `Settling ${radioSpec.name} internal RF module for TX Backpack passthrough…`,
      { creepMax: 10 }
    );
    await sleep(1000);
  }

  // ---- Stage 2: Transition to TX Backpack Bootloader (EdgeTX CLI direct/break or EdgeTX 2.8–2.10 SBLP) ----
  emitStep(
    "backpack",
    10,
    "connecting",
    `Booting Main ExpressLRS TX & entering ${radioSpec.chipLabel} TX Backpack bootloader (${passthroughBaud} baud)…`,
    { creepMax: 23 }
  );
  const stage2RxCapture = createStage2RxCapture();
  const bpPassthrough = await enterEdgeTxBackpackPassthrough(port, passthroughBaud, sleep, true);
  if (diag) {
    diag.stage2CliRespondedAfterBreak = bpPassthrough.cliResponded;
    diag.stage2TransitionMethod = bpPassthrough.cliResponded
      ? skipStage1
        ? "edgetx_cli_direct"
        : "edgetx_cli_bootpin"
      : passthroughBaud === 115200
        ? "crsf_sblp_115200"
        : "crsf_sblp_400k";
    if (skipStage1) {
      diag.stage1CliResponded = bpPassthrough.cliResponded;
      diag.stage1CliSummary = summarizeCliTranscript(bpPassthrough.cliTranscript) || diag.stage1CliSummary || null;
    }
  }
  if (!bpPassthrough.cliResponded) {
    // EdgeTX 2.8–2.10 remained inside `serialpassthrough` after USB Break — trigger TX Backpack
    // bootloader directly through our newly booted CRSF-bridged Main ExpressLRS TX via `"SBLP"`.
    emitStep(
      "backpack",
      16,
      "connecting",
      `Triggering ${radioSpec.chipLabel} TX Backpack bootloader via Main ExpressLRS TX (${passthroughBaud} baud)…`,
      { creepMax: 23 }
    );
    await triggerInPassthroughBackpackBootloader(
      port,
      sleep,
      passthroughBaud === 115200,
      stage2RxCapture,
      passthroughBaud
    );
    if (diag) {
      diag.stage2RxSample = formatStage2RxSample(stage2RxCapture);
    }
  }

  const backpackImage = appendBackpackConfigTail(baseBackpackBin, {
    bindingPhrase: cfg.bindingPhrase,
    uidBytes: preserved.effectiveUidBytes ?? undefined,
  });

  let { transport: bpTransport, loader: bpLoader } = createSilentLoader(passthroughBaud, passthroughBaud);
  try {
    emitStep(
      "backpack",
      24,
      "connecting",
      `Syncing with ${radioSpec.chipLabel} TX Backpack bootloader (${passthroughBaud} baud)…`,
      { creepMax: 38 }
    );
    let bpChipName: string;
    try {
      bpChipName = await bpLoader.main("no_reset");
    } catch (firstSyncErr) {
      const firstMsg = firstSyncErr instanceof Error ? firstSyncErr.message : String(firstSyncErr);
      const isTransientNoise =
        firstMsg.toLowerCase().includes("invalid head of packet") ||
        firstMsg.toLowerCase().includes("serial data stream stopped") ||
        firstMsg.toLowerCase().includes("failed to connect") ||
        firstMsg.toLowerCase().includes("invalid slip");
      if (!isTransientNoise) {
        throw firstSyncErr;
      }
      // Drain any late 0x00 UART transition byte at passthroughBaud and retry once with a clean SLIP buffer
      await bpTransport.disconnect().catch(() => {});
      await port.close().catch(() => {});
      await port.open({ baudRate: passthroughBaud, bufferSize: 16384 });
      try {
        await drainPortWhileWaiting(port, 500, sleep, stage2RxCapture);
      } finally {
        await port.close().catch(() => {});
      }
      if (diag && stage2RxCapture.totalBytes > 0) {
        diag.stage2RxSample = formatStage2RxSample(stage2RxCapture);
      }
      ({ transport: bpTransport, loader: bpLoader } = createSilentLoader(passthroughBaud, passthroughBaud));
      try {
        bpChipName = await bpLoader.main("no_reset");
      } catch (secondSyncErr) {
        const secondMsg = secondSyncErr instanceof Error ? secondSyncErr.message : String(secondSyncErr);
        const canRetryVia115200Sblp =
          !bpPassthrough.cliResponded &&
          (secondMsg.toLowerCase().includes("failed to connect") ||
            secondMsg.toLowerCase().includes("invalid head of packet") ||
            secondMsg.toLowerCase().includes("serial data stream stopped"));
        if (!canRetryVia115200Sblp) {
          if (secondMsg.toLowerCase().includes("failed to connect") || secondMsg.toLowerCase().includes("invalid head of packet")) {
            throw new Error(
              `EdgeTX passthrough started, but the ${radioSpec.chipLabel} TX Backpack bootloader did not sync cleanly at ${passthroughBaud} baud (${secondMsg}). Unplug USB, reboot the radio, and click Flash again (Main TX is already updated!), or use 'Download .bin' over Wi-Fi (http://10.0.0.1).`
            );
          }
          throw secondSyncErr;
        }
        // Main TX may still have been finishing first-boot SPIFFS setup when the first SBLP frame arrived:
        // wait >=1.25s for CRSFHandset::UARTwdt() to return cleanly to INIT, re-train 115200 autobaud + SBLP, and sync.
        await bpTransport.disconnect().catch(() => {});
        await port.close().catch(() => {});
        if (diag) {
          diag.stage2TransitionMethod = "crsf_sblp_115200_fallback";
        }
        emitStep(
          "backpack",
          30,
          "connecting",
          `Retrying ${radioSpec.chipLabel} TX Backpack bootloader entry via 115200 CRSF autobaud…`,
          { creepMax: 40 }
        );
        await triggerInPassthroughBackpackBootloader(port, sleep, true, stage2RxCapture, passthroughBaud);
        if (diag) {
          diag.stage2RxSample = formatStage2RxSample(stage2RxCapture);
        }
        ({ transport: bpTransport, loader: bpLoader } = createSilentLoader(passthroughBaud, passthroughBaud));
        try {
          bpChipName = await bpLoader.main("no_reset");
        } catch (syncErr) {
          const baseMsg = syncErr instanceof Error ? syncErr.message : String(syncErr);
          if (
            skipStage1 &&
            !bpPassthrough.cliResponded &&
            diag?.usbDisconnectedSinceFailure === true &&
            stage2RxCapture.totalBytes === 0
          ) {
            throw new Error(
              `EdgeTX CLI did not respond on this USB serial port. Make sure the cable is plugged into the radio's USB-C data port, USB mode is 'USB Serial (VCP)' (not Storage/Joystick), and SYS → Hardware → USB-VCP is set to CLI. Unplug & replug USB before retrying.`
            );
          }
          if (baseMsg.toLowerCase().includes("failed to connect") || baseMsg.toLowerCase().includes("invalid head of packet")) {
            throw new Error(
              `EdgeTX passthrough started, but the ${radioSpec.chipLabel} TX Backpack bootloader did not sync cleanly at ${passthroughBaud} baud (${baseMsg}). Unplug USB, reboot the radio, and click Flash again (Main TX is already updated!), or use 'Download .bin' over Wi-Fi (http://10.0.0.1).`
            );
          }
          throw syncErr;
        }
      }
    }

    if (diag) {
      diag.detectedBackpackChip = bpChipName;
    }
    const upperBpChip = bpChipName.toUpperCase();
    if (radioSpec.chip === "esp8285" && !upperBpChip.includes("8266") && !upperBpChip.includes("8285")) {
      throw new Error(
        `Detected ${bpChipName} backpack on this radio, but ${radioSpec.name} uses ESP8285. Go back and select the matching ${bpChipName} radio.`
      );
    }
    if (radioSpec.chip === "esp32c3" && !upperBpChip.includes("C3")) {
      throw new Error(
        `Detected ${bpChipName} backpack on this radio, but ${radioSpec.name} uses ESP32-C3. Go back and select the matching ESP8285 radio.`
      );
    }

    const kbTotal = Math.max(1, Math.round(backpackImage.length / 1024));
    emitStep(
      "backpack",
      40,
      "erasing",
      `Connected to ${bpChipName}. Erasing & writing SlapRF Link TX Backpack…`,
      { creepMax: 52 }
    );
    await bpLoader.writeFlash(
      buildBackpackWriteFlashOptions(backpackImage, radioSpec.chip, (_fileIdx: number, written: number, total: number) => {
        const frac = total > 0 ? Math.min(1, written / total) : 0;
        emitStep(
          "backpack",
          52 + frac * 44,
          "writing",
          `Flashing ${radioSpec.chipLabel} TX Backpack (${Math.round(frac * kbTotal)} / ${kbTotal} KB)…`
        );
      })
    );

    emitStep("backpack", 98, "verifying", "Finishing SlapRF Link flash…");
    await bpLoader.after(radioSpec.chip === "esp8285" ? "soft_reset" : "hard_reset").catch(() => {});

    const txSummary =
      mainTxAction === "flashed"
        ? `Updated Main ELRS TX (${flashedElrsVersion}) + flashed ${kbTotal} KB to ${bpChipName}`
        : `Main ELRS TX already bridged + flashed ${kbTotal} KB to ${bpChipName}`;
    emitStep(
      "backpack",
      100,
      "done",
      `${txSummary}. Unplug USB and reboot your radio.`
    );
    return {
      chipName: bpChipName,
      bytesWritten: backpackImage.length,
      mainTxAction,
      detectedElrsVersion,
      flashedElrsVersion,
      preservedUidHex: preserved.uidHex,
    };
  } finally {
    await bpTransport.disconnect().catch(() => {});
    await port.close().catch(() => {});
  }
}

/**
 * Backwards-compatible alias that executes the full auto-detect + settings-preserving
 * one-shot Main ExpressLRS TX (if needed) + SlapRF Link TX Backpack pipeline.
 */
export async function flashRadioBackpackWithEsptool(
  cfg: BackpackFlashConfig,
  onProgress: ProgressCallback
): Promise<RadioOneShotFlashResult> {
  return flashRadioOneShotWithEsptool(cfg, onProgress);
}

export type RadioFlashFailurePhase =
  | "cli_no_response"
  | "main_tx_sync"
  | "main_tx_io"
  | "wrong_radio"
  | "backpack_sync"
  | "backpack_io"
  | "network_or_other";

export interface RadioFlashAttemptMemory {
  radioId: SupportedRadioId;
  consecutiveFailures: number;
  samePhaseFailures: number;
  lastPhase: RadioFlashFailurePhase | null;
  mainTxReady: boolean;
  /** In-memory-only 6-byte ExpressLRS UID preserved from Stage 1 (never persisted to sessionStorage). */
  preservedUidBytes?: number[] | null;
  lastFailedAtMs: number;
}

export interface RadioFlashRecoveryPlan {
  phase: RadioFlashFailurePhase;
  attemptNumber: number;
  tone: "warn" | "err";
  headline: string;
  steps: string[];
  mainTxReadyBadge: boolean;
  needsUsbReplug: boolean;
  needsRadioReboot: boolean;
  recommendWifiOta: boolean;
  recommendChangeRadio: boolean;
  recommendBugReport: boolean;
  technicalNote: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const RADIO_FLASH_ATTEMPTS_STORAGE_KEY = "slaprf.radioFlasher.attempts.v1";
const RADIO_FLASH_ATTEMPT_TTL_MS = 30 * 60 * 1000;

function defaultSessionStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function readAttemptMap(storage: StorageLike | null): Record<string, RadioFlashAttemptMemory> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(RADIO_FLASH_ATTEMPTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, RadioFlashAttemptMemory>;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeAttemptMap(map: Record<string, RadioFlashAttemptMemory>, storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.setItem(RADIO_FLASH_ATTEMPTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore private-browsing quota errors.
  }
}

export function loadRadioFlashAttemptMemory(
  radioId: SupportedRadioId,
  storage: StorageLike | null = defaultSessionStorage(),
  nowMs = Date.now()
): RadioFlashAttemptMemory {
  const map = readAttemptMap(storage);
  const existing = map[radioId];
  if (
    existing &&
    existing.radioId === radioId &&
    typeof existing.consecutiveFailures === "number" &&
    existing.consecutiveFailures > 0 &&
    nowMs - (existing.lastFailedAtMs || 0) <= RADIO_FLASH_ATTEMPT_TTL_MS
  ) {
    return existing;
  }
  return {
    radioId,
    consecutiveFailures: 0,
    samePhaseFailures: 0,
    lastPhase: null,
    mainTxReady: false,
    lastFailedAtMs: 0,
  };
}

export function recordRadioFlashFailure(
  radioId: SupportedRadioId,
  phase: RadioFlashFailurePhase,
  mainTxReady: boolean,
  storage: StorageLike | null = defaultSessionStorage(),
  nowMs = Date.now()
): RadioFlashAttemptMemory {
  const prev = loadRadioFlashAttemptMemory(radioId, storage, nowMs);
  const next: RadioFlashAttemptMemory = {
    radioId,
    consecutiveFailures: prev.consecutiveFailures + 1,
    samePhaseFailures: prev.lastPhase === phase ? prev.samePhaseFailures + 1 : 1,
    lastPhase: phase,
    mainTxReady: prev.mainTxReady || mainTxReady,
    lastFailedAtMs: nowMs,
  };
  const map = readAttemptMap(storage);
  map[radioId] = next;
  writeAttemptMap(map, storage);
  return next;
}

export function clearRadioFlashAttemptMemory(
  radioId?: SupportedRadioId,
  storage: StorageLike | null = defaultSessionStorage()
): void {
  if (!storage) return;
  if (!radioId) {
    try {
      storage.removeItem?.(RADIO_FLASH_ATTEMPTS_STORAGE_KEY);
    } catch {
      // Ignore
    }
    return;
  }
  const map = readAttemptMap(storage);
  delete map[radioId];
  writeAttemptMap(map, storage);
}

export function isUserCancelRadioFlashError(err: unknown): boolean {
  if (!err) return false;
  const name = err instanceof Error ? err.name : "";
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    name === "NotFoundError" ||
    name === "AbortError" ||
    msg.includes("no port selected") ||
    msg.includes("user cancelled") ||
    msg.includes("the user aborted")
  );
}

export function classifyRadioFlashError(
  err: unknown,
  ctx?: { mainTxReady?: boolean }
): { phase: RadioFlashFailurePhase; rawMessage: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes("go back and select") ||
    lower.includes("does not match") ||
    lower.includes("uses esp32-s3") ||
    lower.includes("uses esp8285") ||
    lower.includes("uses esp32-c3")
  ) {
    return { phase: "wrong_radio", rawMessage };
  }
  if (
    lower.includes("edgetx cli did not respond") ||
    lower.includes("edgetx cli reported") ||
    lower.includes("edgetx cli rejected") ||
    lower.includes("selected usb serial port is not writable")
  ) {
    return { phase: "cli_no_response", rawMessage };
  }
  if (lower.includes("tx backpack bootloader did not sync")) {
    return { phase: "backpack_sync", rawMessage };
  }
  if (ctx?.mainTxReady) {
    if (
      lower.includes("failed to connect") ||
      lower.includes("did not sync") ||
      lower.includes("invalid head of packet")
    ) {
      return { phase: "backpack_sync", rawMessage };
    }
    return { phase: "backpack_io", rawMessage };
  }
  if (lower.includes("internal expresslrs tx mcu did not sync")) {
    return { phase: "main_tx_sync", rawMessage };
  }
  if (
    lower.includes("could not download") ||
    lower.includes("http ") ||
    lower.includes("flashing over usb requires") ||
    lower.includes("target catalog")
  ) {
    return { phase: "network_or_other", rawMessage };
  }
  return { phase: "main_tx_io", rawMessage };
}

function compactTechnicalNote(rawMessage: string): string {
  const firstSentence = rawMessage
    .replace(/\s+/g, " ")
    .trim()
    .split(/\.\s+(?:Unplug|Make sure|Go back|Ensure)/)[0]
    .trim();
  return firstSentence.length > 150 ? `${firstSentence.slice(0, 147)}…` : firstSentence;
}

/**
 * Produces context-aware, escalating recovery instructions based on which chip/stage failed,
 * how many consecutive attempts the user has already made on this radio, whether Stage 1 (Main TX)
 * already succeeded, and whether the USB cable was physically unplugged between retries.
 */
export function buildRadioFlashRecoveryPlan(opts: {
  radio: SupportedBackpackRadio;
  memory: RadioFlashAttemptMemory;
  phase: RadioFlashFailurePhase;
  rawMessage: string;
  retriedWithoutUsbReplug?: boolean;
  brownoutDetected?: boolean;
}): RadioFlashRecoveryPlan {
  const { radio, memory, phase, rawMessage, retriedWithoutUsbReplug = false, brownoutDetected = false } = opts;
  const attempt = Math.max(1, memory.consecutiveFailures);
  const mainTxReady = memory.mainTxReady || phase === "backpack_sync" || phase === "backpack_io";
  const dataPortHint =
    radio.vendor === "RadioMaster"
      ? "top USB-C data port (not the bottom charge-only port)"
      : "USB-C data port (not a charge-only port)";
  const technicalNote = compactTechnicalNote(rawMessage);

  if (brownoutDetected && phase !== "wrong_radio") {
    return {
      phase,
      attemptNumber: attempt,
      tone: "warn",
      headline: `Power brownout detected on ${radio.name}: try a different USB-C data cable`,
      steps: [
        "Your radio's internal ExpressLRS chip reported a voltage brownout ('Brownout detector was triggered') when powering up both RF chips.",
        `Make sure ${radio.name} is powered ON from a charged battery (not running on USB power alone), unplug USB, reboot the radio, and retry with a shorter, high-quality USB-C data cable in the ${dataPortHint}.`,
        ...(mainTxReady
          ? [
              "Your Main ExpressLRS TX is already updated, so the next attempt skips straight to the Backpack (or you can click Download Backpack .bin below to finish over Wi-Fi).",
            ]
          : []),
      ],
      mainTxReadyBadge: mainTxReady,
      needsUsbReplug: true,
      needsRadioReboot: true,
      recommendWifiOta: mainTxReady,
      recommendChangeRadio: false,
      recommendBugReport: attempt >= 3,
      technicalNote,
    };
  }

  if (phase === "wrong_radio") {
    return {
      phase,
      attemptNumber: attempt,
      tone: "err",
      headline: `Connected hardware does not match ${radio.name}`,
      steps: [
        "Click Change Radio below and pick your exact radio variant (for example, 2.4 GHz vs Dual-Band LR1121 / MKII vs MK3).",
        "Unplug and replug the USB-C cable in USB Serial (VCP) mode before retrying, or click Report Bug if your radio variant is not listed accurately.",
      ],
      mainTxReadyBadge: false,
      needsUsbReplug: true,
      needsRadioReboot: false,
      recommendWifiOta: false,
      recommendChangeRadio: true,
      recommendBugReport: true,
      technicalNote,
    };
  }

  if (phase === "network_or_other") {
    return {
      phase,
      attemptNumber: attempt,
      tone: "err",
      headline: "Could not prepare firmware download or WebSerial",
      steps: [
        "Check your browser network connection and ensure you are using Chrome, Edge, or Opera on desktop.",
        "Refresh the page and click Retry Flash (or click Report Bug if the error persists).",
      ],
      mainTxReadyBadge: mainTxReady,
      needsUsbReplug: false,
      needsRadioReboot: false,
      recommendWifiOta: false,
      recommendChangeRadio: false,
      recommendBugReport: attempt >= 2,
      technicalNote,
    };
  }

  // Detect immediate re-click on the exact same open WebSerial session without unplugging USB:
  // EdgeTX 2.8–2.10 stays locked in `while (cdcConnected)` passthrough until USB is physically disconnected.
  if (retriedWithoutUsbReplug && attempt >= 2) {
    const steps = [
      "Physically unplug the USB-C cable from the radio. EdgeTX stays locked in its previous passthrough session until USB is disconnected.",
      "Power the radio OFF, wait 2 seconds, and power it back ON.",
      `Reconnect to the ${dataPortHint}, select USB Serial (VCP), and click Retry Flash.`,
    ];
    if (mainTxReady && attempt >= 3) {
      steps.push(
        "Or skip USB completely: click Download Backpack .bin below, enable Backpack WiFi in ExpressLRS Lua on the radio, and upload at http://10.0.0.1."
      );
    }
    return {
      phase,
      attemptNumber: attempt,
      tone: attempt >= 3 ? "err" : "warn",
      headline: "USB cable was still plugged in from the previous attempt",
      steps,
      mainTxReadyBadge: mainTxReady,
      needsUsbReplug: true,
      needsRadioReboot: true,
      recommendWifiOta: mainTxReady && attempt >= 2,
      recommendChangeRadio: false,
      recommendBugReport: attempt >= 2,
      technicalNote,
    };
  }

  if (phase === "backpack_sync" || phase === "backpack_io") {
    if (attempt === 1) {
      return {
        phase,
        attemptNumber: attempt,
        tone: "warn",
        headline: `${radio.chipLabel} TX Backpack did not sync (quick radio reboot needed)`,
        steps: [
          "Unplug the USB-C cable from your radio.",
          "Reboot the radio (power OFF, then back ON). Your Main ExpressLRS TX is already updated & binding phrase preserved.",
          `Plug back into the ${dataPortHint}, choose USB Serial (VCP), and click Retry Flash (Main TX will skip automatically).`,
        ],
        mainTxReadyBadge: true,
        needsUsbReplug: true,
        needsRadioReboot: true,
        recommendWifiOta: false,
        recommendChangeRadio: false,
        recommendBugReport: false,
        technicalNote,
      };
    }
    if (attempt === 2) {
      return {
        phase,
        attemptNumber: attempt,
        tone: "warn",
        headline: `2nd backpack USB attempt failed: check Internal RF or switch to Wi-Fi`,
        steps: [
          "Unplug USB, reboot the radio, and verify MDL → Model Setup → Internal RF is set to CRSF (the backpack is powered off when Internal RF is OFF).",
          "Reconnect USB in USB Serial (VCP) mode and try once more, or click Download Backpack .bin below to finish over Wi-Fi (ExpressLRS Lua → WiFi Connectivity → Enable Backpack WiFi → http://10.0.0.1).",
        ],
        mainTxReadyBadge: true,
        needsUsbReplug: true,
        needsRadioReboot: true,
        recommendWifiOta: true,
        recommendChangeRadio: false,
        recommendBugReport: true,
        technicalNote,
      };
    }
    return {
      phase,
      attemptNumber: attempt,
      tone: "err",
      headline: `Still failing after ${attempt} USB attempts: finish over Wi-Fi or get help`,
      steps: [
        "Stop retrying over USB: your Main ExpressLRS TX already has the SlapRF bridge installed, so USB is no longer required.",
        "Unplug USB, reboot your radio, click Download Backpack .bin below, enable Backpack WiFi in ExpressLRS Lua on the radio, and upload at http://10.0.0.1.",
        "If Wi-Fi OTA also fails, join our Discord for live help or click Report Bug below to share your pre-filled radio diagnostics.",
      ],
      mainTxReadyBadge: true,
      needsUsbReplug: true,
      needsRadioReboot: true,
      recommendWifiOta: true,
      recommendChangeRadio: false,
      recommendBugReport: true,
      technicalNote,
    };
  }

  if (phase === "cli_no_response") {
    if (attempt === 1) {
      return {
        phase,
        attemptNumber: attempt,
        tone: "warn",
        headline: "EdgeTX CLI did not respond on this USB port",
        steps: [
          `Unplug the USB cable and plug it firmly into the radio's ${dataPortHint}.`,
          "Select USB Serial (VCP) on the radio popup (not USB Storage or Joystick), then click Retry Flash.",
        ],
        mainTxReadyBadge: mainTxReady,
        needsUsbReplug: true,
        needsRadioReboot: false,
        recommendWifiOta: false,
        recommendChangeRadio: false,
        recommendBugReport: false,
        technicalNote,
      };
    }
    if (attempt === 2) {
      return {
        phase,
        attemptNumber: attempt,
        tone: "warn",
        headline: "Still no EdgeTX CLI response (Attempt 2)",
        steps: [
          "Unplug USB and reboot the radio completely (power OFF, wait 2 seconds, power ON).",
          "On the radio, check SYS → Hardware → USB-VCP is set to CLI (not Telemetry/MAVLink) and close any running Lua tools.",
          `Plug into the ${dataPortHint}, select USB Serial (VCP), and click Retry Flash.`,
        ],
        mainTxReadyBadge: mainTxReady,
        needsUsbReplug: true,
        needsRadioReboot: true,
        recommendWifiOta: false,
        recommendChangeRadio: false,
        recommendBugReport: true,
        technicalNote,
      };
    }
    return {
      phase,
      attemptNumber: attempt,
      tone: "err",
      headline: `No USB CLI response after ${attempt} attempts: check cable or get help`,
      steps: [
        "Try a different USB data cable (many charging cables have no data wires, and USB-A-to-USB-C cables are most reliable on STM32 radios).",
        "Close Betaflight Configurator, ExpressLRS Configurator, or any terminal tab holding the COM / usbmodem port open, and power-cycle the radio with USB unplugged.",
        "Still stuck? Join Discord for live help or click Report Bug below to open a pre-filled GitHub issue.",
      ],
      mainTxReadyBadge: mainTxReady,
      needsUsbReplug: true,
      needsRadioReboot: true,
      recommendWifiOta: mainTxReady,
      recommendChangeRadio: false,
      recommendBugReport: true,
      technicalNote,
    };
  }

  // phase === "main_tx_sync" || phase === "main_tx_io"
  if (attempt === 1) {
    return {
      phase,
      attemptNumber: attempt,
      tone: "warn",
      headline:
        phase === "main_tx_sync"
          ? "Internal ExpressLRS TX module did not enter bootloader"
          : "USB serial transfer to Main ExpressLRS TX was interrupted",
      steps: [
        "Unplug the USB cable and reboot the radio (power OFF, wait 2 seconds, power ON) to reset the internal RF power rail.",
        "Confirm MDL → Model Setup → Internal RF is set to CRSF (and External RF is OFF).",
        `Reconnect to the ${dataPortHint}, select USB Serial (VCP), and click Retry Flash.`,
      ],
      mainTxReadyBadge: false,
      needsUsbReplug: true,
      needsRadioReboot: true,
      recommendWifiOta: false,
      recommendChangeRadio: false,
      recommendBugReport: false,
      technicalNote,
    };
  }
  return {
    phase,
    attemptNumber: attempt,
    tone: attempt >= 3 ? "err" : "warn",
    headline: `Main ExpressLRS TX failed ${attempt} times: full power discharge recommended`,
    steps: [
      "Unplug USB and power the radio OFF for a full 5 seconds so the internal ExpressLRS capacitors discharge completely.",
      "Power the radio ON, exit any open Lua script to the main model screen, and verify Internal RF = CRSF.",
      "Use a short, direct USB data cable (avoid unpowered USB hubs) and click Retry Flash, or use Join Discord / Report Bug below.",
    ],
    mainTxReadyBadge: false,
    needsUsbReplug: true,
    needsRadioReboot: true,
    recommendWifiOta: false,
    recommendChangeRadio: false,
    recommendBugReport: true,
    technicalNote,
  };
}

/**
 * Builds a pre-populated GitHub `issues/new` URL containing every non-sensitive hardware, firmware,
 * USB VID:PID, EdgeTX CLI, partition, and flasher option diagnostic available (while strictly
 * omitting binding phrases, UIDs, MAC addresses, and Wi-Fi credentials).
 */
export function buildRadioFlashBugReportUrl(opts: {
  radio: SupportedBackpackRadio;
  diagnostics?: Partial<RadioFlashDiagnostics> | null;
  memory?: Partial<RadioFlashAttemptMemory> | null;
  phase?: RadioFlashFailurePhase | "lua_sd_install";
  rawError: string;
}): string {
  const { radio, diagnostics, memory, phase = "network_or_other", rawError } = opts;
  const d = diagnostics ?? {};
  const targetKind = d.target === "lua" || phase === "lua_sd_install" ? "EdgeTX Lua App (SD)" : "Radio Firmware (USB VCP)";
  const attempts = Math.max(1, memory?.consecutiveFailures ?? 1);
  const rawShort = compactTechnicalNote(rawError);
  const shortErr =
    rawShort.length <= 68
      ? rawShort
      : `${rawShort.slice(0, 67).replace(/\s+\S*$/, "")}…`;
  const title = `[Radio Flasher] ${radio.name}: ${phase} (${shortErr || "flash failure"})`;

  const val = (v: unknown, fallback = "n/a"): string => {
    if (v === undefined || v === null || v === "") return fallback;
    if (typeof v === "boolean") return v ? "yes" : "no";
    return String(v).replace(/[\r\n]+/g, " ").trim();
  };

  const ua =
    d.userAgent ??
    (typeof navigator !== "undefined" && navigator.userAgent ? navigator.userAgent : "n/a");
  const platform =
    d.platform ??
    (typeof navigator !== "undefined" && "platform" in navigator ? String((navigator as { platform?: string }).platform || "") : "");
  const pageUrl =
    d.pageUrl ??
    (typeof window !== "undefined" && window.location ? `${window.location.origin}${window.location.pathname}` : "n/a");

  const safeError = rawError.replace(/\s+/g, " ").trim().slice(0, 500);
  const safeCli = val(d.stage1CliSummary, "none").slice(0, 220);

  const lines: string[] = [
    "### Radio & EdgeTX Details",
    "- **Exact radio model / RF variant** (e.g. 2.4 GHz SX1280 vs Dual-Band LR1121 / Gemini): ",
    "- **EdgeTX version** (`SYS → Version` on radio): ",
    "- **What steps you already tried** (unplug USB, reboot radio, different cable, Wi-Fi OTA, etc.): ",
    "",
    "### Auto-Captured Flasher Diagnostics",
    "_No binding phrase, UID, MAC address, or Wi-Fi password is included below._",
    "",
    "```yaml",
    `flasher_target: ${targetKind}`,
    `selected_radio: ${radio.name} (${radio.id})`,
    `expected_backpack_chip: ${radio.chipLabel} (${radio.imageName})`,
    `expected_screen: ${radio.screen} (${radio.screenNote})`,
    `expected_elrs_target: ${val(d.expectedElrsProduct)} [slug=${val(d.expectedElrsSlug)}, platform=${val(d.expectedElrsPlatform)}]`,
    `options:`,
    `  save_main_tx_backup: ${val(d.saveMainTxBackup, "no")}`,
    `  always_flash_both_chips: ${val(d.forceFlashMainTx, "no")}`,
    `  fallback_elrs_major: ${val(d.fallbackElrsMajor, "auto")}`,
    `attempt_history:`,
    `  consecutive_failures: ${attempts}`,
    `  same_phase_failures: ${val(memory?.samePhaseFailures, String(attempts))}`,
    `  failure_phase: ${phase}`,
    `  main_tx_already_ready: ${val(memory?.mainTxReady, "no")}`,
    `  retried_without_usb_replug: ${val(d.retriedWithoutUsbReplug, "no")}`,
    `  usb_unplugged_after_failure: ${val(d.usbDisconnectedSinceFailure, "no")}`,
    `usb_and_edgetx_cli:`,
    `  usb_vid_pid: ${val(d.usbVidPid, "unknown")}`,
    `  stage1_cli_responded: ${val(d.stage1CliResponded)}`,
    `  stage1_cli_transcript: ${JSON.stringify(safeCli)}`,
    `detected_main_elrs_tx:`,
    `  chip: ${val(d.detectedMainChip)}`,
    `  elrs_version: ${val(d.detectedElrsVersion)} (major=${val(d.detectedElrsMajor)})`,
    `  elrs_target_marker: ${val(d.detectedElrsTarget)}`,
    `  had_slaprf_bridge_marker: ${val(d.hadBridgeMarkerBefore)}`,
    `  passthrough_baud: installed=${val(d.installedPassthroughBaud)} -> target=${val(d.targetPassthroughBaud)}`,
    `  partitions: active_app=${val(d.activeAppAddrHex)}, spiffs=${val(d.spiffsAddrHex)}, fw_end=${val(d.firmwareEndHex)}`,
    `  preserved_options_source: ${val(d.preservedOptionsSource)} (has_custom_uid=${val(d.hasExplicitUid)})`,
    `  main_tx_action: ${val(d.mainTxAction)} (flashed_release=${val(d.flashedElrsRelease)})`,
    `stage2_backpack:`,
    `  stage1_skipped_main_ready: ${val(d.stage1SkippedBecauseReady, "no")}`,
    `  cli_responded_after_usb_break: ${val(d.stage2CliRespondedAfterBreak)}`,
    `  transition_method: ${val(d.stage2TransitionMethod)}`,
    `  rx_sample: ${JSON.stringify(val(d.stage2RxSample))}`,
    `  detected_backpack_chip: ${val(d.detectedBackpackChip)}`,
    `last_progress: ${val(d.lastProgressPercent, "0")}% (${JSON.stringify(val(d.lastProgressDetail))})`,
    `host:`,
    `  platform: ${val(platform)}`,
    `  user_agent: ${JSON.stringify(ua.slice(0, 180))}`,
    `  page: ${pageUrl}`,
    `error: ${JSON.stringify(safeError)}`,
    "```",
  ];

  let body = lines.join("\n");
  if (body.length > 4500) {
    body = `${body.slice(0, 4480)}\n\`\`\`\n`;
  }
  const params = new URLSearchParams({
    title,
    body,
  });
  return `${SLAPRF_GITHUB_NEW_ISSUE_URL}?${params.toString()}`;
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
): Promise<{
  toolsDir: DirectoryHandleLike;
  targetPath: string;
  isSdRoot: boolean;
  hasMetadataNeverIndex?: boolean;
}> {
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
  let cachedScriptsHandle: DirectoryHandleLike | null = null;
  let cachedScriptsEntries: { files: Set<string>; dirs: Map<string, string> } | null = null;
  if (existingScriptsName) {
    try {
      cachedScriptsHandle = await pickedDir.getDirectoryHandle(existingScriptsName, { create: false });
      cachedScriptsEntries = await listDirEntriesUpper(cachedScriptsHandle);
      hasValidScriptsTree = Array.from(cachedScriptsEntries.dirs.keys()).some((d) =>
        EDGETX_SCRIPTS_SUBDIRS.has(d)
      );
    } catch {
      cachedScriptsHandle = null;
      cachedScriptsEntries = null;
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
  const scriptsDir =
    cachedScriptsHandle || (await pickedDir.getDirectoryHandle(scriptsDirName, { create: true }));
  const scriptsEntries = cachedScriptsEntries || (await listDirEntriesUpper(scriptsDir));
  const toolsDirName = scriptsEntries.dirs.get("TOOLS") || "TOOLS";
  const toolsDir = await scriptsDir.getDirectoryHandle(toolsDirName, { create: true });
  return {
    toolsDir,
    targetPath: `${dirLabel}/${scriptsDirName}/${toolsDirName}`,
    isSdRoot: true,
    hasMetadataNeverIndex: top.files.has(".METADATA_NEVER_INDEX"),
  };
}

const MONO_LUA_RE = /^(?:qr|mb_.+|mp_.+|mr_.+|mpd_.+|mrd_.+|m_.+)\.lua$/i;
const COLOR_LUA_RE = /^(?:qr|ldr_color|ui_prim|ui_net|ui_laps|ui_sig|.+_color)\.lua$/i;

/**
 * Filters a full EdgeTX Lua bundle to include only the modules and assets required for the
 * target radio screen type (`"mono"` omits all 260 Color PNG sprites and Color Lua modules;
 * `"color"` omits all Monochrome micro-modules).
 */
export function filterEdgeTXLuaBundleForScreen(
  bundle: EdgeTXLuaBundle,
  screen?: RadioScreenType | "all"
): EdgeTXLuaBundle {
  if (!screen || screen === "all") return bundle;
  const files = bundle.files.filter((f) => {
    const rel = f.path.replace(/^SCRIPTS\/TOOLS\//i, "");
    if (/^SlapRF\.lua$/i.test(rel)) return true;
    if (/^SlapRF\/snd\//i.test(rel)) return true;
    if (/^SlapRF\/img\//i.test(rel)) return screen === "color";
    const m = /^SlapRF\/([^/]+\.lua)$/i.exec(rel);
    if (!m) return true;
    const mod = m[1];
    if (screen === "mono") return MONO_LUA_RE.test(mod);
    return COLOR_LUA_RE.test(mod);
  });
  return { version: bundle.version, files };
}

const SD_IO_CONCURRENCY = 8;

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let nextIdx = 0;
  const n = Math.max(1, Math.min(limit, items.length));
  const runners: Promise<void>[] = [];
  for (let w = 0; w < n; w++) {
    runners.push(
      (async () => {
        while (nextIdx < items.length) {
          const i = nextIdx++;
          await worker(items[i], i);
        }
      })()
    );
  }
  await Promise.all(runners);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Installs `SlapRF.lua` and screen-appropriate `SlapRF/*` files onto a user-selected EdgeTX SD
 * card directory handle, validating the EdgeTX SD card layout first, removing stale `.luac` / `._*`
 * / unused screen files, skipping byte-identical files (avoiding Chromium `.crswap` + SafeBrowsing
 * round-trips on unchanged sprites/WAVs/Lua modules), and writing new/updated files in parallel.
 */
export async function installEdgeTXLuaToDirectory(
  pickedDir: DirectoryHandleLike,
  bundle: EdgeTXLuaBundle,
  onProgress?: (progress: FlashProgress) => void,
  screen?: RadioScreenType | "all"
): Promise<LuaInstallResult> {
  const luaStepDefs = getRadioFlashStepDefs("lua");
  const emitLuaStep = (stepId: string, stepPercent: number, stage: FlashProgress["stage"], detail: string) => {
    const clamped = Math.max(0, Math.min(100, stepPercent));
    const overall =
      stage === "done" ? 100 : computeWeightedStepOverallPercent(luaStepDefs, stepId, clamped);
    onProgress?.({
      stage,
      percent: Math.round(overall),
      detail,
      stepId,
      stepPercent: clamped,
    });
  };

  const effectiveBundle = filterEdgeTXLuaBundleForScreen(bundle, screen);
  const enc = new TextEncoder();
  const expectedByDir = new Map<string, Set<string>>();
  const uniqueDirKeys = new Set<string>(["", "SlapRF"]);

  const prepared = effectiveBundle.files.map((f) => {
    const rel = f.path.replace(/^SCRIPTS\/TOOLS\//i, "");
    const parts = rel.split("/").filter(Boolean);
    const fileName = parts[parts.length - 1];
    const lowerName = fileName.toLowerCase();
    const dirKey = parts.slice(0, -1).join("/");
    let cur = "";
    for (let d = 0; d < parts.length - 1; d++) {
      cur = cur ? `${cur}/${parts[d]}` : parts[d];
      uniqueDirKeys.add(cur);
    }
    let set = expectedByDir.get(dirKey);
    if (!set) {
      set = new Set<string>();
      expectedByDir.set(dirKey, set);
    }
    set.add(lowerName);
    const bytes = f.encoding === "base64" ? decodeBase64Bytes(f.content) : enc.encode(f.content);
    return { rel, dirKey, fileName, lowerName, bytes };
  });

  emitLuaStep("verify_sd", 45, "connecting", `Checking ${pickedDir.name}…`);

  const { toolsDir, targetPath, isSdRoot, hasMetadataNeverIndex } =
    await resolveValidatedEdgeTXToolsDirectory(pickedDir);

  const metadataTask =
    isSdRoot && !hasMetadataNeverIndex
      ? pickedDir
          .getFileHandle(".metadata_never_index", { create: true })
          .then(async (fh) => {
            const w = await fh.createWritable();
            await w.close();
          })
          .catch(() => {})
      : Promise.resolve();

  const dirMap = new Map<string, DirectoryHandleLike>([["", toolsDir]]);
  const sortedDirKeys = Array.from(uniqueDirKeys)
    .filter((k) => k.length > 0)
    .sort((a, b) => a.split("/").length - b.split("/").length);
  for (const dk of sortedDirKeys) {
    const segs = dk.split("/");
    const parentKey = segs.slice(0, -1).join("/");
    const parent = dirMap.get(parentKey)!;
    const child = await parent.getDirectoryHandle(segs[segs.length - 1], { create: true });
    dirMap.set(dk, child);
  }
  await metadataTask;
  emitLuaStep("verify_sd", 100, "connecting", `Verified ${targetPath}.`);

  emitLuaStep("clean_luac", 25, "erasing", "Clearing cached .luac bytecode files…");
  const existingFilesByDir = new Map<string, Map<string, unknown>>();
  const removals: Array<{ dir: DirectoryHandleLike; name: string }> = [];

  await Promise.all(
    Array.from(dirMap.entries()).map(async ([dirKey, dir]) => {
      const fileMap = new Map<string, unknown>();
      existingFilesByDir.set(dirKey, fileMap);
      const expectedSet = expectedByDir.get(dirKey);
      for await (const [name, entry] of dir.entries()) {
        const lower = name.toLowerCase();
        if (entry.kind === "directory") {
          if (dirKey === "SlapRF" && screen === "mono" && lower === "img") {
            removals.push({ dir, name });
          }
          continue;
        }
        const isRootDir = dirKey === "";
        const isStaleLuac = lower.endsWith(".luac") && (!isRootDir || lower.startsWith("slaprf"));
        const isLegacySplitLua = isRootDir && lower.startsWith("slaprf_") && lower.endsWith(".lua");
        const isStaleAssetOrLua =
          !isRootDir &&
          (lower.endsWith(".lua") || lower.endsWith(".png") || lower.endsWith(".wav")) &&
          !(expectedSet && expectedSet.has(lower));
        const isAppleDouble = name.startsWith("._") && (!isRootDir || lower.includes("slaprf"));
        if (isStaleLuac || isLegacySplitLua || isStaleAssetOrLua || isAppleDouble) {
          removals.push({ dir, name });
        } else {
          fileMap.set(lower, entry);
        }
      }
    })
  );

  let staleRemoved = 0;
  const failedLuacSources = new Set<string>();
  await runWithConcurrency(removals, SD_IO_CONCURRENCY, async ({ dir, name }) => {
    try {
      await dir.removeEntry(name, { recursive: true });
      staleRemoved++;
    } catch {
      const lower = name.toLowerCase();
      if (lower.endsWith(".luac")) {
        for (const [dk, dh] of dirMap.entries()) {
          if (dh === dir) {
            const luaLower = `${lower.slice(0, -5)}.lua`;
            failedLuacSources.add(`${dk}:${luaLower}`);
            break;
          }
        }
      }
    }
  });
  emitLuaStep("clean_luac", 100, "erasing", "Cleared cached .luac bytecode files.");

  let filesWritten = 0;
  let filesUpdated = 0;
  let filesUnchanged = 0;
  let completed = 0;
  let lastEmitMs = 0;
  const total = Math.max(1, prepared.length);

  await runWithConcurrency(prepared, SD_IO_CONCURRENCY, async (item) => {
    const dir = dirMap.get(item.dirKey)!;
    const existingEntry = existingFilesByDir.get(item.dirKey)?.get(item.lowerName) as
      | Partial<FileHandleLike>
      | undefined;

    let fh: FileHandleLike;
    if (existingEntry && typeof existingEntry.createWritable === "function") {
      fh = existingEntry as FileHandleLike;
    } else {
      fh = await dir.getFileHandle(item.fileName, { create: true });
    }

    const forceTouchForStaleLuac = failedLuacSources.has(`${item.dirKey}:${item.lowerName}`);
    let unchanged = false;
    if (!forceTouchForStaleLuac && existingEntry !== undefined && typeof fh.getFile === "function") {
      try {
        const curFile = await fh.getFile();
        if (curFile.size === item.bytes.byteLength) {
          const curBytes = new Uint8Array(await curFile.arrayBuffer());
          unchanged = bytesEqual(curBytes, item.bytes);
        }
      } catch {
        unchanged = false;
      }
    }

    if (unchanged) {
      filesUnchanged++;
    } else {
      const writable = await fh.createWritable();
      await writable.write(item.bytes);
      await writable.close();
      filesUpdated++;
    }
    filesWritten++;
    completed++;

    const nowMs = Date.now();
    if (completed === prepared.length || nowMs - lastEmitMs >= 40) {
      lastEmitMs = nowMs;
      const stepPct = Math.round((completed / total) * 100);
      emitLuaStep(
        "copy_lua",
        stepPct,
        "writing",
        `${unchanged ? "Verified" : "Writing"} ${item.rel} (${completed}/${prepared.length})…`
      );
    }
  });

  emitLuaStep("copy_lua", 100, "done", `Installed ${filesWritten} SlapRF Link files to ${targetPath}.`);
  return { filesWritten, filesUpdated, filesUnchanged, staleRemoved, targetPath };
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

export function buildEdgeTXLuaZip(bundle: EdgeTXLuaBundle, now: Date = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const yr = Math.max(1980, Math.min(2107, now.getFullYear()));
  const dosDate = (((yr - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);
  const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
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
    view.setUint16(pos + 10, dosTime, true);
    view.setUint16(pos + 12, dosDate, true);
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
    view.setUint16(pos + 12, dosTime, true);
    view.setUint16(pos + 14, dosDate, true);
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
