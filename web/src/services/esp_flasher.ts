/**
 * Espressif ESP32-C5 / ESP32-P4 / ESP32-S3 firmware image helpers, config readback, and simulation-mode flasher:
 *   - Real hardware flashing and erasing use Espressif's esptool-js (`esptool_flasher.ts`) over native
 *     W3C WebSerial (`navigator.serial`) or the Go/Android USB serial bridge (`BackendRawWebSerialPort`).
 *   - Simulation mode (`isSimulatedUsbMode()`): speaks the SLIP-framed Espressif ROM bootloader
 *     protocol directly to `SimulatedSerialPort` so `#/flasher` works identically in Demo & Sim modes.
 */
import { capabilitiesSnapshot } from "./capabilities";
import { isSimulatedUsbMode } from "./sim_serial_port";

export interface FlashProgress {
  stage: "connecting" | "bootloader" | "reading" | "erasing" | "writing" | "verifying" | "rebooting" | "done";
  percent: number;
  detail: string;
  /** Optional step ID for multi-bar per-step progress UIs (e.g. RadioFlasher). */
  stepId?: string;
  /** Optional 0..100 progress within `stepId`. */
  stepPercent?: number;
  /** Optional 0..100 ceiling within `stepId` for smooth UI micro-creep during blocking hardware operations. */
  stepCreepMax?: number;
  /** Optional compact status label for `stepId` once completed/skipped (e.g. `"Up to date"`). */
  stepBadge?: string;
}

export interface TimerStatusSnapshot {
  fw: string;
  role: number;
  fp: string;
  label: string;
  uptimeMs: number;
  reset: string;
  boots: number;
  emergencyMode?: boolean;
  crashStreak?: number;
  heapFree: number;
  heapMin: number;
  sweepHz: number;
  sweeps: number;
  sweepUs: number;
  sweepUsMax: number;
  sweepBudgetUs: number;
  rf: { ok: boolean; enabled: boolean; gain: number; gainMax: number; floorDb: number };
  chip?: { model: string; rev: string; mac: string; flashMB: number };
  net?: { mode: string; stations: number };
  channel: number;
  slot: number;
  hubGroup?: HubGroup;
  scanLive?: boolean;
  freqsTemporary: boolean;
  chanMask?: number;
  freqs: number[];
  board?: string;
  ant?: AntennaMode;
  antSaved?: boolean;
}

export interface TimerReadout {
  chip: string;
  role: "hub" | "spoke";
  timerLabel: string;
  frequenciesMHz: number[];
  firmwareVersion: string;
  fingerprint: string;
  /** Default antenna stamped in SLAPRF02 byte [131] ("ceramic" = 0, "external" = 1). */
  antennaMode?: AntennaMode;
  /** Parent Hub group stamped in SLAPRF02 byte [132] (1 = H1 on ch 1, 2 = H2 on ch 6, 3 = H3 on ch 11). */
  hubGroup?: HubGroup;
  /** Wi-Fi Hub operating mode stamped in SLAPRF02 byte [13] ("ap" = 0 Create Hotspot, "sta" = 1 Join Wi-Fi Network). */
  wifiMode?: "ap" | "sta";
  /** Optional SoftAP SSID stamped in SLAPRF02 bytes [34..66] (Wi-Fi Hub only; blank uses `SlapRF-H1-<FP>`). */
  wifiSsid?: string;
  /** Optional WPA2-PSK SoftAP password stamped in SLAPRF02 bytes [67..106] (Wi-Fi Hub only). */
  wifiPass?: string;
  /** Set by `flashXiaoC5OverWebSerial`: true if the board's previous fingerprint was kept. */
  fingerprintKept?: boolean;
  /** Live status snapshot when read from a running timer over USB. */
  status?: TimerStatusSnapshot;
}

export type ProgressCallback = (progress: FlashProgress) => void;

interface SerialPortSignals {
  dataTerminalReady?: boolean;
  requestToSend?: boolean;
}

interface SerialPortLike {
  open(options: { baudRate: number; bufferSize?: number }): Promise<void>;
  close(): Promise<void>;
  setSignals(signals: SerialPortSignals): Promise<void>;
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
}

// Espressif ROM bootloader opcodes
const ESP_FLASH_BEGIN = 0x02;
const ESP_FLASH_DATA = 0x03;
const ESP_FLASH_END = 0x04;
const ESP_SYNC = 0x08;
const ESP_WRITE_REG = 0x09;
const ESP_SPI_SET_PARAMS = 0x0b;
const ESP_SPI_ATTACH = 0x0d;

const SLIP_END = 0xc0;
const SLIP_ESC = 0xdb;
const SLIP_ESC_END = 0xdc;
const SLIP_ESC_ESC = 0xdd;

const FLASH_BLOCK_SIZE = 1024; // ESP32C5ROM.FLASH_WRITE_SIZE = 0x400 (1024 bytes)
const ESP_IMAGE_MAGIC = 0xe9;

/** Current firmware build (firmware/slaprf_xiao_c5_usb). */
export const LATEST_FIRMWARE_VERSION = "v0.1.8";

/** Default USB firmware image, built from firmware/slaprf_xiao_c5_usb and served next to the app. */
export const FIRMWARE_IMAGE_URL = "./firmware/slaprf-xiao-c5.bin";

/** USB firmware image file name (mirrors Go `firmware.ImageName`). */
export const FIRMWARE_IMAGE_NAME = "slaprf-xiao-c5.bin";

/** Bluetooth Hub firmware image file name (mirrors Go `firmware.BLEImageName`, built from firmware/slaprf_xiao_c5_ble). */
export const FIRMWARE_BLE_IMAGE_NAME = "slaprf-xiao-c5-ble.bin";

/** Bluetooth Hub firmware image URL. Optional: only present when firmware/slaprf_xiao_c5_ble was built. */
export const FIRMWARE_BLE_IMAGE_URL = `./firmware/${FIRMWARE_BLE_IMAGE_NAME}`;

/** 2.4 GHz Wi-Fi SoftAP Hub & protocol-v4 Spoke firmware image file name (mirrors Go `firmware.WiFiImageName`, built from firmware/slaprf_xiao_c5_wifi). */
export const FIRMWARE_WIFI_IMAGE_NAME = "slaprf-xiao-c5-wifi.bin";

/** 2.4 GHz Wi-Fi SoftAP firmware image URL. Optional: only present when firmware/slaprf_xiao_c5_wifi was built. */
export const FIRMWARE_WIFI_IMAGE_URL = `./firmware/${FIRMWARE_WIFI_IMAGE_NAME}`;

/** Waveshare ESP32-C5-Zero USB Hub/Spoke firmware image file name (mirrors Go `firmware.WaveshareC5ZeroUSBImageName`). */
export const FIRMWARE_WAVESHARE_C5_ZERO_USB_IMAGE_NAME = "slaprf-waveshare-c5-zero-usb.bin";

/** Waveshare ESP32-C5-Zero Bluetooth Hub firmware image file name (mirrors Go `firmware.WaveshareC5ZeroBLEImageName`). */
export const FIRMWARE_WAVESHARE_C5_ZERO_BLE_IMAGE_NAME = "slaprf-waveshare-c5-zero-ble.bin";

/** Waveshare ESP32-C5-Zero 2.4 GHz Wi-Fi SoftAP Hub/Spoke firmware image file name (mirrors Go `firmware.WaveshareC5ZeroWiFiImageName`). */
export const FIRMWARE_WAVESHARE_C5_ZERO_WIFI_IMAGE_NAME = "slaprf-waveshare-c5-zero-wifi.bin";

/** Waveshare ESP32-C5-WIFI6-KIT USB Hub/Spoke firmware image file name (mirrors Go `firmware.WaveshareC5Wifi6KitUSBImageName`). */
export const FIRMWARE_WAVESHARE_C5_WIFI6_KIT_USB_IMAGE_NAME = "slaprf-waveshare-c5-wifi6-kit-usb.bin";

/** Waveshare ESP32-C5-WIFI6-KIT Bluetooth Hub firmware image file name (mirrors Go `firmware.WaveshareC5Wifi6KitBLEImageName`). */
export const FIRMWARE_WAVESHARE_C5_WIFI6_KIT_BLE_IMAGE_NAME = "slaprf-waveshare-c5-wifi6-kit-ble.bin";

/** Waveshare ESP32-C5-WIFI6-KIT 2.4 GHz Wi-Fi SoftAP Hub/Spoke firmware image file name (mirrors Go `firmware.WaveshareC5Wifi6KitWiFiImageName`). */
export const FIRMWARE_WAVESHARE_C5_WIFI6_KIT_WIFI_IMAGE_NAME = "slaprf-waveshare-c5-wifi6-kit-wifi.bin";

/** Waveshare ESP32-C5-MINI-KIT USB Hub/Spoke firmware image file name (mirrors Go `firmware.WaveshareC5MiniKitUSBImageName`). */
export const FIRMWARE_WAVESHARE_C5_MINI_KIT_USB_IMAGE_NAME = "slaprf-waveshare-c5-mini-kit-usb.bin";

/** Waveshare ESP32-C5-MINI-KIT Bluetooth Hub firmware image file name (mirrors Go `firmware.WaveshareC5MiniKitBLEImageName`). */
export const FIRMWARE_WAVESHARE_C5_MINI_KIT_BLE_IMAGE_NAME = "slaprf-waveshare-c5-mini-kit-ble.bin";

/** Waveshare ESP32-C5-MINI-KIT 2.4 GHz Wi-Fi SoftAP Hub/Spoke firmware image file name (mirrors Go `firmware.WaveshareC5MiniKitWiFiImageName`). */
export const FIRMWARE_WAVESHARE_C5_MINI_KIT_WIFI_IMAGE_NAME = "slaprf-waveshare-c5-mini-kit-wifi.bin";

/** Waveshare ESP32-C5-Pico USB Hub/Spoke firmware image file name (mirrors Go `firmware.WaveshareC5PicoUSBImageName`). */
export const FIRMWARE_WAVESHARE_C5_PICO_USB_IMAGE_NAME = "slaprf-waveshare-c5-pico-usb.bin";

/** Waveshare ESP32-C5-Pico Bluetooth Hub firmware image file name (mirrors Go `firmware.WaveshareC5PicoBLEImageName`). */
export const FIRMWARE_WAVESHARE_C5_PICO_BLE_IMAGE_NAME = "slaprf-waveshare-c5-pico-ble.bin";

/** Waveshare ESP32-C5-Pico 2.4 GHz Wi-Fi SoftAP Hub/Spoke firmware image file name (mirrors Go `firmware.WaveshareC5PicoWiFiImageName`). */
export const FIRMWARE_WAVESHARE_C5_PICO_WIFI_IMAGE_NAME = "slaprf-waveshare-c5-pico-wifi.bin";

/** Waveshare ESP32-P4-NANO-WIFI6-DB Network/PoE + USB Hub/Spoke firmware image file name (mirrors Go `firmware.WaveshareP4NanoWifi6DBUSBImageName`). */
export const FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_USB_IMAGE_NAME = "slaprf-waveshare-p4-nano-wifi6-db-usb.bin";

/** Waveshare ESP32-P4-NANO-WIFI6-DB Bluetooth Hub firmware image file name (mirrors Go `firmware.WaveshareP4NanoWifi6DBBLEImageName`). */
export const FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_BLE_IMAGE_NAME = "slaprf-waveshare-p4-nano-wifi6-db-ble.bin";

/** Waveshare ESP32-P4-NANO-WIFI6-DB 2.4 GHz Wi-Fi Hub/Spoke firmware image file name (mirrors Go `firmware.WaveshareP4NanoWifi6DBWiFiImageName`). */
export const FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_WIFI_IMAGE_NAME = "slaprf-waveshare-p4-nano-wifi6-db-wifi.bin";

/** Waveshare ESP32-P4 PoE Ethernet Bridge firmware image file name (mirrors Go `firmware.PoEBridgeImageName`). */
export const FIRMWARE_POE_BRIDGE_IMAGE_NAME = "slaprf-p4-poe-bridge.bin";

/** Waveshare ESP32-P4 PoE Ethernet Bridge firmware image URL. */
export const FIRMWARE_POE_BRIDGE_IMAGE_URL = `./firmware/${FIRMWARE_POE_BRIDGE_IMAGE_NAME}`;

/** Waveshare ESP32-S3-ETH UART PoE Bridge firmware image file name (mirrors Go `firmware.S3PoEBridgeImageName`). */
export const FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME = "slaprf-s3-eth-poe-bridge.bin";

/** Waveshare ESP32-S3-ETH UART PoE Bridge firmware image URL. */
export const FIRMWARE_S3_POE_BRIDGE_IMAGE_URL = `./firmware/${FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME}`;

/** Supported PoE Bridge target chips auto-detected over USB ROM bootloader. */
export type PoeBridgeChip = "esp32p4" | "esp32s3";

/** Supported PoE hardware boards in the Flasher's PoE Timer workflow. */
export type PoeBoardId = "waveshare_p4_nano_wifi6_db" | "p4_poe_bridge" | "s3_eth_poe_bridge";

/** User-facing PoE Board dropdown value: `"auto"` probes the connected PoE board over USB. */
export type PoeBoardSelection = "auto" | PoeBoardId;

export function parsePoeBoardSelection(raw: string | null | undefined): PoeBoardSelection {
  if (raw === "waveshare_p4_nano_wifi6_db") return "waveshare_p4_nano_wifi6_db";
  if (raw === "p4_poe_bridge") return "p4_poe_bridge";
  if (raw === "s3_eth_poe_bridge") return "s3_eth_poe_bridge";
  return "auto";
}

/** How a Hub talks to the host: USB cable, wired Ethernet / PoE (`waveshare_p4_nano_wifi6_db`), Bluetooth LE, or 2.4 GHz Wi-Fi. */
export type HubLink = "usb" | "ble" | "wifi" | "network";

/** Supported gate timer board variants (mirrors Go `firmware.TimerBoard`). */
export type TimerBoard =
  | "xiao_c5"
  | "waveshare_c5_zero"
  | "waveshare_c5_wifi6_kit"
  | "waveshare_c5_mini_kit"
  | "waveshare_c5_pico"
  | "waveshare_p4_nano_wifi6_db";

/** User-facing Flasher board dropdown value: `"auto"` probes the connected board over USB. */
export type BoardSelection = "auto" | TimerBoard;

export function parseTimerBoard(raw: string | null | undefined): TimerBoard {
  if (raw === "waveshare_c5_zero") return "waveshare_c5_zero";
  if (raw === "waveshare_c5_wifi6_kit") return "waveshare_c5_wifi6_kit";
  if (raw === "waveshare_c5_mini_kit") return "waveshare_c5_mini_kit";
  if (raw === "waveshare_c5_pico") return "waveshare_c5_pico";
  if (raw === "waveshare_p4_nano_wifi6_db") return "waveshare_p4_nano_wifi6_db";
  return "xiao_c5";
}

export function parseBoardSelection(raw: string | null | undefined): BoardSelection {
  if (raw === "xiao_c5") return "xiao_c5";
  if (raw === "waveshare_c5_zero") return "waveshare_c5_zero";
  if (raw === "waveshare_c5_wifi6_kit") return "waveshare_c5_wifi6_kit";
  if (raw === "waveshare_c5_mini_kit") return "waveshare_c5_mini_kit";
  if (raw === "waveshare_c5_pico") return "waveshare_c5_pico";
  if (raw === "waveshare_p4_nano_wifi6_db") return "waveshare_p4_nano_wifi6_db";
  return "auto";
}

/** RF antenna path stamped into SLAPRF02 byte [131] for boards with an SPDT antenna switch. */
export type AntennaMode = "ceramic" | "external";

/** Hub course group (1 = H1 on ch 1, 2 = H2 on ch 6, 3 = H3 on ch 11) stamped into SLAPRF02 byte [132]. */
export type HubGroup = 1 | 2 | 3;

export function normalizeHubGroup(group: number | undefined, role: "hub" | "spoke", label: string): HubGroup {
  if (group === 1 || group === 2 || group === 3) return group;
  if (role === "hub") {
    const upper = label.trim().toUpperCase();
    if (upper === "H2") return 2;
    if (upper === "H3") return 3;
  }
  return 1;
}

export interface TimerBoardSpec {
  id: TimerBoard;
  name: string;
  shortName: string;
  usbImageName: string;
  bleImageName: string;
  wifiImageName: string;
  downloadPrefix: string;
  /** True when the board has a GPIO-switched RF switch between onboard ceramic and external U.FL / IPEX-1. */
  hasAntennaSwitch: boolean;
  /** True when the board has built-in 100 Mbps Ethernet / PoE HAT support (`waveshare_p4_nano_wifi6_db`). */
  supportsNetwork?: boolean;
}

export const TIMER_BOARDS: readonly TimerBoardSpec[] = [
  {
    id: "xiao_c5",
    name: "Seeed Studio XIAO ESP32-C5",
    shortName: "XIAO ESP32-C5",
    usbImageName: FIRMWARE_IMAGE_NAME,
    bleImageName: FIRMWARE_BLE_IMAGE_NAME,
    wifiImageName: FIRMWARE_WIFI_IMAGE_NAME,
    downloadPrefix: "slaprf-xiao-c5",
    hasAntennaSwitch: false,
  },
  {
    id: "waveshare_p4_nano_wifi6_db",
    name: "Waveshare ESP32-P4-NANO-WIFI6-DB",
    shortName: "ESP32-P4-NANO-WIFI6-DB",
    usbImageName: FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_USB_IMAGE_NAME,
    bleImageName: FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_BLE_IMAGE_NAME,
    wifiImageName: FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_WIFI_IMAGE_NAME,
    downloadPrefix: "slaprf-waveshare-p4-nano-wifi6-db",
    hasAntennaSwitch: false,
    supportsNetwork: true,
  },
  {
    id: "waveshare_c5_zero",
    name: "Waveshare ESP32-C5-Zero",
    shortName: "ESP32-C5-Zero",
    usbImageName: FIRMWARE_WAVESHARE_C5_ZERO_USB_IMAGE_NAME,
    bleImageName: FIRMWARE_WAVESHARE_C5_ZERO_BLE_IMAGE_NAME,
    wifiImageName: FIRMWARE_WAVESHARE_C5_ZERO_WIFI_IMAGE_NAME,
    downloadPrefix: "slaprf-waveshare-c5-zero",
    hasAntennaSwitch: true,
  },
  {
    id: "waveshare_c5_wifi6_kit",
    name: "Waveshare ESP32-C5-WIFI6-KIT",
    shortName: "ESP32-C5-WIFI6-KIT",
    usbImageName: FIRMWARE_WAVESHARE_C5_WIFI6_KIT_USB_IMAGE_NAME,
    bleImageName: FIRMWARE_WAVESHARE_C5_WIFI6_KIT_BLE_IMAGE_NAME,
    wifiImageName: FIRMWARE_WAVESHARE_C5_WIFI6_KIT_WIFI_IMAGE_NAME,
    downloadPrefix: "slaprf-waveshare-c5-wifi6-kit",
    hasAntennaSwitch: false,
  },
  {
    id: "waveshare_c5_mini_kit",
    name: "Waveshare ESP32-C5-MINI-KIT",
    shortName: "ESP32-C5-MINI-KIT",
    usbImageName: FIRMWARE_WAVESHARE_C5_MINI_KIT_USB_IMAGE_NAME,
    bleImageName: FIRMWARE_WAVESHARE_C5_MINI_KIT_BLE_IMAGE_NAME,
    wifiImageName: FIRMWARE_WAVESHARE_C5_MINI_KIT_WIFI_IMAGE_NAME,
    downloadPrefix: "slaprf-waveshare-c5-mini-kit",
    hasAntennaSwitch: false,
  },
  {
    id: "waveshare_c5_pico",
    name: "Waveshare ESP32-C5-Pico",
    shortName: "ESP32-C5-Pico",
    usbImageName: FIRMWARE_WAVESHARE_C5_PICO_USB_IMAGE_NAME,
    bleImageName: FIRMWARE_WAVESHARE_C5_PICO_BLE_IMAGE_NAME,
    wifiImageName: FIRMWARE_WAVESHARE_C5_PICO_WIFI_IMAGE_NAME,
    downloadPrefix: "slaprf-waveshare-c5-pico",
    hasAntennaSwitch: false,
  },
];

export function boardSupportsNetwork(board: TimerBoard): boolean {
  return Boolean(getTimerBoardSpec(board).supportsNetwork);
}

export function getTimerBoardSpec(board: TimerBoard = "xiao_c5"): TimerBoardSpec {
  return TIMER_BOARDS.find((b) => b.id === board) ?? TIMER_BOARDS[0];
}

/** Firmware image file name for a role, Hub link, and board (mirrors Go `firmware.ImageNameForBoard`). */
export function firmwareImageNameFor(
  role: "hub" | "spoke" | "poe_bridge",
  hubLink: HubLink = "usb",
  board: TimerBoard = "xiao_c5"
): string {
  if (role === "poe_bridge") return FIRMWARE_POE_BRIDGE_IMAGE_NAME;
  const spec = getTimerBoardSpec(board);
  if (role === "hub" && hubLink === "wifi") {
    return spec.wifiImageName ?? `${spec.downloadPrefix}-wifi.bin`;
  }
  return role === "hub" && hubLink === "ble" ? spec.bleImageName : spec.usbImageName;
}

let firmwareBaseDir = "./firmware";

/** Returns the active base directory where firmware assets are fetched (for example, `./firmware` or `/docs/firmware`). */
export function getFirmwareBaseDir(): string {
  return firmwareBaseDir;
}

/** Overrides the base directory where `.bin` firmware images are fetched (for example, `/docs/firmware`). */
export function setFirmwareBaseDir(dir: string): void {
  firmwareBaseDir = dir.replace(/\/+$/, "") || "./firmware";
  bleImageProbe = null;
  wifiImageProbe = null;
  poeBridgeImageProbe = null;
  p4PoeBridgeImageProbe = null;
  s3PoeBridgeImageProbe = null;
  boardImageProbes.clear();
}

export function poeBridgeImageNameForChip(chip: PoeBridgeChip = "esp32p4"): string {
  return chip === "esp32s3" ? FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME : FIRMWARE_POE_BRIDGE_IMAGE_NAME;
}

export function poeBridgeImageUrlForChip(chip: PoeBridgeChip = "esp32p4"): string {
  return `${firmwareBaseDir}/${poeBridgeImageNameForChip(chip)}`;
}

/** Firmware image URL for a role, Hub link, and board. */
export function firmwareImageUrlFor(
  role: "hub" | "spoke" | "poe_bridge",
  hubLink: HubLink = "usb",
  board: TimerBoard = "xiao_c5"
): string {
  return `${firmwareBaseDir}/${firmwareImageNameFor(role, hubLink, board)}`;
}

/** Error shown when the Bluetooth Hub image is requested but has not been built. */
export const BLE_IMAGE_MISSING_MESSAGE =
  "The Bluetooth hub firmware image (slaprf-xiao-c5-ble.bin) is not available in this build.";

/** Error shown when the Wi-Fi Hub firmware image is requested but has not been built. */
export const WIFI_IMAGE_MISSING_MESSAGE =
  "The Wi-Fi hub firmware image (slaprf-xiao-c5-wifi.bin) is not available in this build.";

/** Error shown when the ESP32-P4 PoE Bridge image is requested but has not been built. */
export const POE_BRIDGE_IMAGE_MISSING_MESSAGE =
  "The PoE Bridge firmware image (slaprf-p4-poe-bridge.bin) is not available in this build.";

/** Error shown when the ESP32-S3-ETH PoE Bridge image is requested but has not been built. */
export const S3_POE_BRIDGE_IMAGE_MISSING_MESSAGE =
  "The ESP32-S3-ETH PoE Bridge firmware image (slaprf-s3-eth-poe-bridge.bin) is not available in this build.";

let bleImageProbe: Promise<boolean> | null = null;
let wifiImageProbe: Promise<boolean> | null = null;
let poeBridgeImageProbe: Promise<boolean> | null = null;
let p4PoeBridgeImageProbe: Promise<boolean> | null = null;
let s3PoeBridgeImageProbe: Promise<boolean> | null = null;
const boardImageProbes = new Map<string, Promise<boolean>>();

/**
 * Resolves true when a board's USB/Spoke, Bluetooth Hub, or Wi-Fi Hub image is served next to the app.
 * Uses a HEAD request (no 1 MB download) and treats a 404, an HTML fallback page, or a network error as missing.
 */
export function probeBoardFirmwareImage(
  board: TimerBoard,
  hubLink: HubLink = "usb",
  refresh = false
): Promise<boolean> {
  if (hubLink === "network" && !boardSupportsNetwork(board)) {
    return Promise.resolve(false);
  }
  const effectiveLink: HubLink = hubLink === "network" ? "usb" : hubLink;
  if (board === "xiao_c5" && effectiveLink === "ble") {
    return probeBleFirmwareImage(refresh);
  }
  if (board === "xiao_c5" && effectiveLink === "wifi") {
    return probeWifiFirmwareImage(refresh);
  }
  if (effectiveLink === "wifi" && !getTimerBoardSpec(board).wifiImageName) {
    return Promise.resolve(false);
  }
  const key = `${board}:${effectiveLink}`;
  const cached = boardImageProbes.get(key);
  if (cached && !refresh) return cached;
  const url = firmwareImageUrlFor(
    effectiveLink === "ble" || effectiveLink === "wifi" ? "hub" : "spoke",
    effectiveLink,
    board
  );
  const probe = (async () => {
    try {
      if (typeof fetch !== "function") return false;
      const res = await fetch(url, { method: "HEAD", cache: "no-cache" });
      if (!res.ok) return false;
      const type = (res.headers.get("content-type") || "").toLowerCase();
      return !type.includes("text/html");
    } catch {
      return false;
    }
  })();
  boardImageProbes.set(key, probe);
  return probe;
}

/**
 * Resolves true when the Bluetooth Hub image is served next to the app. Uses a HEAD request
 * (no 1 MB download) and treats a 404, an HTML fallback page, or a network error as missing.
 * The result is cached for the page lifetime; pass `refresh` to probe again.
 */
export function probeBleFirmwareImage(refresh = false): Promise<boolean> {
  if (bleImageProbe && !refresh) return bleImageProbe;
  bleImageProbe = (async () => {
    try {
      if (typeof fetch !== "function") return false;
      const res = await fetch(firmwareImageUrlFor("hub", "ble", "xiao_c5"), { method: "HEAD", cache: "no-cache" });
      if (!res.ok) return false;
      const type = (res.headers.get("content-type") || "").toLowerCase();
      return !type.includes("text/html");
    } catch {
      return false;
    }
  })();
  return bleImageProbe;
}

/**
 * Resolves true when the 2.4 GHz Wi-Fi SoftAP Hub & Spoke image (`slaprf-xiao-c5-wifi.bin`) is served next to the app.
 */
export function probeWifiFirmwareImage(refresh = false): Promise<boolean> {
  if (wifiImageProbe && !refresh) return wifiImageProbe;
  wifiImageProbe = (async () => {
    try {
      if (typeof fetch !== "function") return false;
      const res = await fetch(firmwareImageUrlFor("hub", "wifi", "xiao_c5"), { method: "HEAD", cache: "no-cache" });
      if (!res.ok) return false;
      const type = (res.headers.get("content-type") || "").toLowerCase();
      return !type.includes("text/html");
    } catch {
      return false;
    }
  })();
  return wifiImageProbe;
}

/** Resolves true when at least one PoE Bridge image (`slaprf-p4-poe-bridge.bin` or `slaprf-s3-eth-poe-bridge.bin`) is served next to the app. */
export function probePoeBridgeFirmwareImage(refresh = false): Promise<boolean> {
  if (poeBridgeImageProbe && !refresh) return poeBridgeImageProbe;
  poeBridgeImageProbe = (async () => {
    const checkUrl = async (url: string): Promise<boolean> => {
      try {
        if (typeof fetch !== "function") return false;
        const res = await fetch(url, { method: "HEAD", cache: "no-cache" });
        if (!res.ok) return false;
        const type = (res.headers.get("content-type") || "").toLowerCase();
        return !type.includes("text/html");
      } catch {
        return false;
      }
    };
    if (await checkUrl(poeBridgeImageUrlForChip("esp32p4"))) return true;
    return checkUrl(poeBridgeImageUrlForChip("esp32s3"));
  })();
  return poeBridgeImageProbe;
}

/** Resolves true when the ESP32-P4 PoE Bridge image (`slaprf-p4-poe-bridge.bin`) is served next to the app. */
export function probeP4PoeBridgeFirmwareImage(refresh = false): Promise<boolean> {
  if (p4PoeBridgeImageProbe && !refresh) return p4PoeBridgeImageProbe;
  p4PoeBridgeImageProbe = (async () => {
    try {
      if (typeof fetch !== "function") return false;
      const res = await fetch(poeBridgeImageUrlForChip("esp32p4"), { method: "HEAD", cache: "no-cache" });
      if (!res.ok) return false;
      const type = (res.headers.get("content-type") || "").toLowerCase();
      return !type.includes("text/html");
    } catch {
      return false;
    }
  })();
  return p4PoeBridgeImageProbe;
}

/** Resolves true when the ESP32-S3-ETH PoE Bridge image (`slaprf-s3-eth-poe-bridge.bin`) is served next to the app. */
export function probeS3PoeBridgeFirmwareImage(refresh = false): Promise<boolean> {
  if (s3PoeBridgeImageProbe && !refresh) return s3PoeBridgeImageProbe;
  s3PoeBridgeImageProbe = (async () => {
    try {
      if (typeof fetch !== "function") return false;
      const res = await fetch(poeBridgeImageUrlForChip("esp32s3"), { method: "HEAD", cache: "no-cache" });
      if (!res.ok) return false;
      const type = (res.headers.get("content-type") || "").toLowerCase();
      return !type.includes("text/html");
    } catch {
      return false;
    }
  })();
  return s3PoeBridgeImageProbe;
}

/** Fetches the unpatched merged PoE Bridge firmware image for the given chip (`esp32p4` or `esp32s3`). */
export async function fetchPoeBridgeFirmwareBin(
  chip: PoeBridgeChip = "esp32p4"
): Promise<{ bytes: Uint8Array; filename: string }> {
  const filename = poeBridgeImageNameForChip(chip);
  let upstreamErr: string | null = null;
  try {
    const res = await fetch(poeBridgeImageUrlForChip(chip), { cache: "no-cache" });
    if (res.ok) {
      const type = (res.headers.get("content-type") || "").toLowerCase();
      if (!type.includes("text/html")) {
        const fetched = new Uint8Array(await res.arrayBuffer());
        if (fetched.length >= 4096) {
          return { bytes: fetched, filename };
        }
      }
    } else if (res.status === 502 || res.status === 503) {
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (payload?.error) upstreamErr = payload.error;
    }
  } catch {
    // handled below
  }
  if (upstreamErr) {
    throw new Error(upstreamErr);
  }
  throw new Error(chip === "esp32s3" ? S3_POE_BRIDGE_IMAGE_MISSING_MESSAGE : POE_BRIDGE_IMAGE_MISSING_MESSAGE);
}

/** Test hook: forget the cached Bluetooth / Wi-Fi / per-board image probes. */
export function resetBleFirmwareImageProbe(): void {
  bleImageProbe = null;
  wifiImageProbe = null;
  boardImageProbes.clear();
}

/** Test hook: forget the cached Wi-Fi image probe. */
export function resetWifiFirmwareImageProbe(): void {
  wifiImageProbe = null;
  boardImageProbes.clear();
}

/** Test hook: forget the cached PoE Bridge image probe. */
export function resetPoeBridgeFirmwareImageProbe(): void {
  poeBridgeImageProbe = null;
  p4PoeBridgeImageProbe = null;
  s3PoeBridgeImageProbe = null;
}

/** 5.8 GHz sweep rate compiled into the firmware (SWEEP_HZ in firmware/slaprf_xiao_c5_usb/main/main.c). */
export const FIRMWARE_SWEEP_HZ = 100;

/** Random, non-zero 32-bit board fingerprint rendered as 8 upper-case hex digits. */
export function generateFingerprint(): string {
  const buf = new Uint32Array(1);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] === 0);
  return buf[0].toString(16).toUpperCase().padStart(8, "0");
}

// SLAPRF02 config block layout — mirrored from internal/firmware/image.go.
const CONFIG_MAGIC = "SLAPRF02";
const CONFIG_OFF = 0x0100;
const CONFIG_LEN = 160;
const OFF_VERSION = 8;
const OFF_ROLE = 11;
const OFF_RESERVED = 12; // Reserved (always 0, ignored on read)
const OFF_WIFI_MODE = 13; // Reserved (always 0). SoftAP checks wifi_ssid[0] != 0 for custom SSID, else `SlapRF-H1-<FP>`.
const OFF_FINGERPRINT = 14;
const OFF_FREQS = 18;
const OFF_WIFI_SSID = 34; // Optional SoftAP SSID (33 bytes, NUL-terminated; 1..32 UTF-8 bytes or empty for auto)
const MAX_WIFI_SSID_BYTES = 32;
const OFF_WIFI_PASS = 67; // Optional WPA2-PSK password (40 bytes, NUL-terminated; 8..39 UTF-8 bytes or empty for Open AP)
const MAX_WIFI_PASS_BYTES = 39;
const OFF_LABEL = 107;
const OFF_ANTENNA = 131; // 0 = onboard ceramic (default), 1 = external U.FL / IPEX-1
const OFF_HUB_GROUP = 132; // 0 or 1 = H1 (ch 1), 2 = H2 (ch 6), 3 = H3 (ch 11)

const OFF_CRC = CONFIG_LEN - 1;
const IMAGE_SIZE = 64 * 1024;

function xor8(bytes: Uint8Array): number {
  let c = 0;
  for (let i = 0; i < bytes.length; i++) c ^= bytes[i];
  return c;
}

function findConfigBlock(bytes: Uint8Array): number {
  const magic = new TextEncoder().encode(CONFIG_MAGIC);
  outer: for (let i = 0; i <= bytes.length - CONFIG_LEN; i++) {
    for (let j = 0; j < magic.length; j++) {
      if (bytes[i + j] !== magic[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/** App image start offsets: staged C5 app inside a P4-NANO merged image (0x420000), factory app inside a merged flash image (0x10000), or a bare app (0x0). */
const APP_IMAGE_OFFSETS = [0x420000, 0x10000, 0x0];

/**
 * Recompute the ESP-IDF app image checksum (and appended SHA-256, if enabled) for the app image
 * containing `patchedAt`, so the bootloader accepts an image whose config block was patched.
 * Mirrors `RepairAppImage` in internal/firmware/image.go.
 */
async function repairAppImage(img: Uint8Array, patchedAt: number): Promise<void> {
  const start = APP_IMAGE_OFFSETS.find((o) => o <= patchedAt && o + 24 <= img.length && img[o] === 0xe9);
  if (start === undefined) throw new Error("No ESP app image header found before the config block.");
  const view = new DataView(img.buffer, img.byteOffset, img.byteLength);
  const segCount = img[start + 1];
  const hashAppended = img[start + 23] === 1;
  let pos = start + 24;
  let chk = 0xef;
  for (let s = 0; s < segCount; s++) {
    const segLen = view.getUint32(pos + 4, true);
    pos += 8;
    if (pos + segLen > img.length) throw new Error("Truncated ESP app image segment.");
    for (let i = pos; i < pos + segLen; i++) chk ^= img[i];
    pos += segLen;
  }
  pos += 15 - ((pos - start) % 16);
  if (pos >= img.length) throw new Error("Truncated ESP app image checksum.");
  img[pos] = chk;
  if (hashAppended) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", img.slice(start, pos + 1)));
    img.set(digest, pos + 1);
  }
}

/** 64 KB placeholder app image (valid header, NOP sled, empty config block) — mirrors Go `SyntheticBase`. */
function syntheticBase(): Uint8Array {
  const img = new Uint8Array(IMAGE_SIZE);
  const dv = new DataView(img.buffer);
  img[0] = 0xe9;
  img[1] = 1;
  img[2] = 0x02;
  img[3] = 0x10;
  dv.setUint32(4, 0x40800000, true);
  dv.setUint16(12, 0x0017, true); // ESP32-C5 chip ID
  dv.setUint32(24, 0x40800000, true);
  dv.setUint32(28, IMAGE_SIZE - 32 - 16, true);
  for (let off = 32; off < IMAGE_SIZE - 16; off += 4) dv.setUint32(off, 0x00000013, true);
  const enc = new TextEncoder();
  img.set(enc.encode("SlapRF XIAO-ESP32-C5 placeholder image (no compiled firmware)"), 0x40);
  img.set(enc.encode(CONFIG_MAGIC), CONFIG_OFF);
  return img;
}

/** Returns a copy of `img` with its board fingerprint replaced (config CRC + image integrity repaired). */
export async function withFingerprint(img: Uint8Array, fingerprintHex: string): Promise<Uint8Array> {
  const out = new Uint8Array(img);
  const off = findConfigBlock(out);
  const fp = parseInt(fingerprintHex, 16) >>> 0;
  if (off < 0 || !fp) return out;
  new DataView(out.buffer, out.byteOffset + off, CONFIG_LEN).setUint32(OFF_FINGERPRINT, fp, true);
  out[off + OFF_CRC] = xor8(out.subarray(off, off + OFF_CRC));
  await repairAppImage(out, off);
  return out;
}

/**
 * Fetches the compiled firmware image for the chosen `board` and `hubLink` (or falls back to the
 * placeholder image for XIAO USB / Simulation mode) and stamps the `SLAPRF02` block so USB flashing
 * and `.bin` downloads work with zero Go backend.
 */
export async function buildOrPatchFirmwareBin(opts: {
  role: "hub" | "spoke";
  timerLabel: string;
  fingerprint?: string;
  frequenciesMHz?: number[];
  hubLink?: HubLink;
  board?: TimerBoard;
  antennaMode?: AntennaMode;
  hubGroup?: HubGroup;
  wifiMode?: "ap" | "sta";
  wifiSsid?: string;
  wifiPass?: string;
}): Promise<{ bytes: Uint8Array; filename: string }> {
  const board: TimerBoard = opts.board ?? "xiao_c5";
  const spec = getTimerBoardSpec(board);
  const ble = opts.role === "hub" && opts.hubLink === "ble";
  const wifi = opts.role === "hub" && opts.hubLink === "wifi";
  const network = opts.role === "hub" && opts.hubLink === "network" && Boolean(spec.supportsNetwork);
  const roleCode = opts.role === "hub" || ble || wifi || network ? 1 : 2;
  const fingerprint = opts.fingerprint || generateFingerprint();
  const cleanLabel = opts.timerLabel.trim().slice(0, 24);
  const defaultFreqs = [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917];
  const freqs = defaultFreqs.map((def, i) => {
    const f = opts.frequenciesMHz?.[i] ?? def;
    return f >= 5600 && f <= 5950 ? f : def;
  });

  let img: Uint8Array | null = null;
  let upstreamErr: string | null = null;
  try {
    const res = await fetch(firmwareImageUrlFor(opts.role, opts.hubLink, board), { cache: "no-cache" });
    if (res.ok) {
      const fetched = new Uint8Array(await res.arrayBuffer());
      if (findConfigBlock(fetched) >= 0) img = fetched;
    } else if ((res.status === 502 || res.status === 503) && !isSimulatedUsbMode()) {
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (payload?.error) upstreamErr = payload.error;
    }
  } catch {
    // Offline or not built; fall back below when allowed.
  }
  if (!img) {
    if (upstreamErr) throw new Error(upstreamErr);
    if (ble && board === "xiao_c5") throw new Error(BLE_IMAGE_MISSING_MESSAGE);
    if (wifi && board === "xiao_c5") throw new Error(WIFI_IMAGE_MISSING_MESSAGE);
    if (wifi) {
      const wantName = firmwareImageNameFor("hub", "wifi", board);
      throw new Error(`The ${spec.name} Wi-Fi hub firmware image (${wantName}) is not available in this build.`);
    }
    if (board !== "xiao_c5" && !isSimulatedUsbMode()) {
      const wantName = firmwareImageNameFor(opts.role, opts.hubLink, board);
      throw new Error(`The ${spec.name} firmware image (${wantName}) is not available in this build.`);
    }
    if (ble) {
      const wantName = firmwareImageNameFor("hub", "ble", board);
      throw new Error(`The ${spec.name} Bluetooth hub firmware image (${wantName}) is not available in this build.`);
    }
    if (capabilitiesSnapshot().portable && !isSimulatedUsbMode()) {
      const wantName = firmwareImageNameFor(opts.role, opts.hubLink, board);
      throw new Error(
        `Could not download firmware image ${wantName}. Connect to the internet once to download and cache it locally, then try again.`
      );
    }
    img = syntheticBase();
  }

  const off = findConfigBlock(img);
  const enc = new TextEncoder();
  const block = new Uint8Array(CONFIG_LEN);
  const bv = new DataView(block.buffer);
  block.set(enc.encode(CONFIG_MAGIC), 0);
  const [maj, min, pat] = LATEST_FIRMWARE_VERSION.replace(/^v/, "").split(".").map((n) => Number(n) || 0);
  block[OFF_VERSION] = maj;
  block[OFF_VERSION + 1] = min;
  block[OFF_VERSION + 2] = pat;
  block[OFF_ROLE] = roleCode;
  block[OFF_RESERVED] = 0;
  const wifiSta = wifi && opts.wifiMode === "sta";
  block[OFF_WIFI_MODE] = wifiSta ? 1 : 0; // 0 = SoftAP hotspot, 1 = Join existing 2.4 GHz Wi-Fi network (STA)
  bv.setUint32(OFF_FINGERPRINT, parseInt(fingerprint, 16) >>> 0, true);
  for (let i = 0; i < 8; i++) bv.setUint16(OFF_FREQS + i * 2, freqs[i], true);
  if (wifi) {
    const cleanSsid = (opts.wifiSsid ?? "").trim();
    if (wifiSta && !cleanSsid) {
      throw new Error("Enter the 2.4 GHz Wi-Fi Network ID to join.");
    }
    if (cleanSsid) {
      const ssidBytes = enc.encode(cleanSsid);
      if (ssidBytes.length > MAX_WIFI_SSID_BYTES) {
        throw new Error("Wi-Fi Network ID must be 32 characters or fewer.");
      }
      block.set(ssidBytes, OFF_WIFI_SSID);
    }
  }
  if (wifi && opts.wifiPass) {
    const passBytes = enc.encode(opts.wifiPass);
    if (passBytes.length < 8 || passBytes.length > MAX_WIFI_PASS_BYTES) {
      throw new Error("Wi-Fi Network Password must be 8–39 characters, or leave blank for an open network.");
    }
    block.set(passBytes, OFF_WIFI_PASS);
  }
  block.set(enc.encode(cleanLabel).subarray(0, 24), OFF_LABEL);
  block[OFF_ANTENNA] = spec.hasAntennaSwitch && opts.antennaMode === "external" ? 1 : 0;
  const hubGroup = normalizeHubGroup(opts.hubGroup, opts.role, cleanLabel);
  block[OFF_HUB_GROUP] = hubGroup >= 2 ? hubGroup : 0;
  block[OFF_CRC] = xor8(block.subarray(0, OFF_CRC));
  img.set(block, off);
  await repairAppImage(img, off);

  const slug = cleanLabel ? cleanLabel.replace(/[^a-zA-Z0-9_-]+/g, "-") : opts.role;
  const variantPrefix = wifi ? "wifi-" : ble ? "ble-" : network ? "network-" : "";
  return {
    bytes: img,
    filename: `${spec.downloadPrefix}-${variantPrefix}${slug}-${LATEST_FIRMWARE_VERSION}.bin`,
  };
}
/** True when the Flasher page can work: Simulation/Demo mode, a native Go/Android USB server, or WebSerial. */
export function isWebSerialSupported(): boolean {
  return (
    isSimulatedUsbMode() ||
    capabilitiesSnapshot().portable ||
    (typeof navigator !== "undefined" && "serial" in navigator)
  );
}

/** Decode the 160-byte `SLAPRF02` configuration block from a firmware binary or flash dump. */
export function parseSlaprfConfigBlock(bytes: Uint8Array): TimerReadout | null {
  const off = findConfigBlock(bytes);
  if (off < 0) return null;
  const block = bytes.subarray(off, off + CONFIG_LEN);
  if (xor8(block.subarray(0, OFF_CRC)) !== block[OFF_CRC]) return null;
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);

  const frequenciesMHz: number[] = [];
  for (let i = 0; i < 8; i++) frequenciesMHz.push(view.getUint16(OFF_FREQS + i * 2, true));

  const dec = new TextDecoder();
  const cstr = (start: number, len: number): string => {
    const sub = block.subarray(start, start + len);
    const end = sub.indexOf(0);
    return dec.decode(end < 0 ? sub : sub.subarray(0, end));
  };
  const timerLabel = cstr(OFF_LABEL, 24);
  const wifiSsid = cstr(OFF_WIFI_SSID, 33);
  const wifiPass = cstr(OFF_WIFI_PASS, 40);

  const role = block[OFF_ROLE] === 1 ? "hub" : "spoke";
  return {
    chip: "Seeed XIAO ESP32-C5 (RISC-V 240 MHz)",
    role,
    timerLabel,
    frequenciesMHz,
    firmwareVersion: `v${block[OFF_VERSION]}.${block[OFF_VERSION + 1]}.${block[OFF_VERSION + 2]}`,
    fingerprint: view.getUint32(OFF_FINGERPRINT, true).toString(16).toUpperCase().padStart(8, "0"),
    antennaMode: block[OFF_ANTENNA] === 1 ? "external" : "ceramic",
    hubGroup: normalizeHubGroup(block[OFF_HUB_GROUP], role, timerLabel),
    wifiMode: block[OFF_WIFI_MODE] === 1 ? "sta" : "ap",
    ...(wifiSsid ? { wifiSsid } : {}),
    ...(wifiPass ? { wifiPass } : {}),
  };
}

/** Encode a raw bootloader command packet with SLIP framing (`0xC0 ... 0xC0`). */
function slipEncode(packet: Uint8Array): Uint8Array {
  const out: number[] = [SLIP_END];
  for (let i = 0; i < packet.length; i++) {
    const b = packet[i];
    if (b === SLIP_END) {
      out.push(SLIP_ESC, SLIP_ESC_END);
    } else if (b === SLIP_ESC) {
      out.push(SLIP_ESC, SLIP_ESC_ESC);
    } else {
      out.push(b);
    }
  }
  out.push(SLIP_END);
  return new Uint8Array(out);
}

/** Build an Espressif ROM bootloader request packet (8-byte header + payload). */
function buildRomCommand(op: number, data: Uint8Array, checksum = 0): Uint8Array {
  const pkt = new Uint8Array(8 + data.length);
  const view = new DataView(pkt.buffer);
  pkt[0] = 0x00; // direction = request
  pkt[1] = op;
  view.setUint16(2, data.length, true);
  view.setUint32(4, checksum >>> 0, true);
  pkt.set(data, 8);
  return slipEncode(pkt);
}

/** Compute the Espressif ROM XOR checksum (seed `0xEF`) over a flash data block. */
function romChecksum(data: Uint8Array): number {
  let chk = 0xef;
  for (let i = 0; i < data.length; i++) {
    chk ^= data[i];
  }
  return chk >>> 0;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

/**
 * Sets DTR and RTS reliably on Windows (`usbser.sys`), macOS, and Linux.
 *
 * Chromium on Windows calls `EscapeCommFunction(SETDTR/CLRDTR)` BEFORE `EscapeCommFunction(SETRTS/CLRRTS)`,
 * while Windows `usbser.sys` only transmits USB `SET_CONTROL_LINE_STATE` packets on DTR calls (caching RTS
 * changes until the next DTR call — see `esptool` `reset.py` `_setRTS`).
 * Calling `{ requestToSend: rts }` first caches the new RTS bit in `usbser.sys`, and calling
 * `{ dataTerminalReady: dtr, requestToSend: rts }` immediately after flushes the exact `(dtr, rts)` pair
 * onto the USB wire in a single transfer.
 */
export async function setUsbSerialDtrRts(port: SerialPortLike, dtr: boolean, rts: boolean): Promise<void> {
  await port.setSignals({ requestToSend: rts }).catch(() => undefined);
  await port.setSignals({ dataTerminalReady: dtr, requestToSend: rts }).catch(() => undefined);
}

async function disarmUsbJtagPortLatch(port: SerialPortLike): Promise<void> {
  await setUsbSerialDtrRts(port, true, false);
  await setUsbSerialDtrRts(port, false, false);
}

async function enterUsbJtagBootloader(port: SerialPortLike): Promise<void> {
  // Matches esptool USBJTAGSerialReset for ESP32-C5 USB-Serial-JTAG (including the (1,1) transition)
  await setUsbSerialDtrRts(port, false, false); // Idle (0,0)
  await sleep(100);
  await setUsbSerialDtrRts(port, true, false); // Set IO0 download latch (1,0)
  await sleep(100);
  await setUsbSerialDtrRts(port, true, true); // Step through (1,1) before (0,1)
  await setUsbSerialDtrRts(port, false, true); // Assert CHIP_RST while IO0=0 latched (0,1)
  await sleep(100);
  await setUsbSerialDtrRts(port, false, false); // Release CHIP_RST -> ROM download mode (0,0)
  await sleep(120);
}

async function hardResetBoard(port: SerialPortLike): Promise<void> {
  // ESP32-C5 USB-Serial-JTAG triggers CHIP_RST (USB_UART_HPSYS) on the (1,1) -> (0,1) edge (DTR 1 -> 0
  // while RTS=1). Using setUsbSerialDtrRts pre-caches RTS=1 in Windows usbser.sys BEFORE raising DTR=1,
  // stepping (0,0) -> (1,1) directly without ever emitting (1,0) (which would latch IO0=0 download mode),
  // then pulses (0,1) to assert CHIP_RST with IO0=1 (SPI_FAST_FLASH_BOOT) and releases to (0,0).
  await setUsbSerialDtrRts(port, false, false);
  await sleep(50);
  await setUsbSerialDtrRts(port, true, true);
  await sleep(60);
  await setUsbSerialDtrRts(port, false, true);
  await sleep(120);
  await setUsbSerialDtrRts(port, false, false);
  await sleep(150);
}

/**
 * Enters the ESP32-C5 ROM bootloader over USB-Serial-JTAG and disables LP_WDT (RTC WDT) + enables
 * SWD auto-feed so a factory-blank / erased ESP32-C5 stops resetting its USB port every ~3 seconds
 * on `invalid header: 0xffffffff`.
 */
export async function haltBlankEsp32C5BootLoop(
  port: SerialPortLike,
  writer: WritableStreamDefaultWriter<Uint8Array>
): Promise<void> {
  await enterUsbJtagBootloader(port);
  const syncPayload = new Uint8Array(36);
  syncPayload.set([0x07, 0x07, 0x12, 0x20], 0);
  syncPayload.fill(0x55, 4);
  const syncFrame = buildRomCommand(ESP_SYNC, syncPayload);
  for (let i = 0; i < 3; i++) {
    await writer.write(syncFrame);
    await sleep(25);
  }
  const sendReg = async (addr: number, value: number, mask = 0xffffffff) => {
    const regPayload = new Uint8Array(16);
    const regView = new DataView(regPayload.buffer);
    regView.setUint32(0, addr >>> 0, true);
    regView.setUint32(4, value >>> 0, true);
    regView.setUint32(8, mask >>> 0, true);
    regView.setUint32(12, 0, true);
    await writer.write(buildRomCommand(ESP_WRITE_REG, regPayload));
    await sleep(12);
  };
  await sendReg(0x600b1c18, 0x50d83aa1); // LP_WDT_WPROTECT_REG = WKEY (unlock)
  await sendReg(0x600b1c00, 0x00000000); // LP_WDT_CONFIG0_REG = 0 (disable RWDT)
  await sendReg(0x600b1c18, 0x00000000); // LP_WDT_WPROTECT_REG = 0 (lock)
  await sendReg(0x600b1c20, 0x50d83aa1); // LP_WDT_SWD_WPROTECT_REG = WKEY (unlock)
  await sendReg(0x600b1c1c, 1 << 18, 1 << 18); // LP_WDT_SWD_CONFIG_REG |= SWD_AUTO_FEED_EN
  await sendReg(0x600b1c20, 0x00000000); // LP_WDT_SWD_WPROTECT_REG = 0 (lock)
  await disarmUsbJtagPortLatch(port);
}

async function readChunkWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number
): Promise<Uint8Array | null> {
  let timer = 0;
  try {
    const res = await Promise.race([
      reader.read(),
      new Promise<{ value: undefined; done: boolean }>((resolve) => {
        timer = window.setTimeout(() => resolve({ value: undefined, done: false }), timeoutMs);
      }),
    ]);
    window.clearTimeout(timer);
    return res.value && res.value.length > 0 ? res.value : null;
  } catch {
    window.clearTimeout(timer);
    return null;
  }
}

export function parseStatusSnapshot(bytes: Uint8Array): TimerStatusSnapshot | undefined {
  const text = new TextDecoder().decode(bytes);
  let latest: TimerStatusSnapshot | undefined;
  for (const rawLine of text.split(/\r?\n/)) {
    let searchFrom = 0;
    while (searchFrom < rawLine.length) {
      const idx = rawLine.indexOf("@{", searchFrom);
      if (idx === -1) break;
      searchFrom = idx + 2;
      try {
        const parsed = JSON.parse(rawLine.slice(idx + 1)) as TimerStatusSnapshot & { t?: string; type?: string };
        if (parsed && (parsed.t === "status" || parsed.type === "status")) {
          latest = parsed;
        }
      } catch {
        // ignore malformed lines
      }
    }
  }
  return latest;
}

export interface ConnectedPortOwner {
  ownsPort(candidate: unknown): boolean;
  readSnapshot(): Promise<TimerReadout>;
  disconnectCleanly(): Promise<void>;
  takeActivePort?(): Promise<{ port: SerialPortLike; reopen: (opts?: { expectApp?: boolean }) => Promise<void> } | null>;
}

async function openWebSerialPortWithRetry(
  port: SerialPortLike,
  actionLabel: string,
  onProgress: ProgressCallback
): Promise<void> {
  const maxAttempts = 3;
  const deadline = Date.now() + 10000;
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await port.open({ baudRate: 115200, bufferSize: 16384 });
      return;
    } catch (err) {
      lastErr = err;
      await port.close().catch(() => undefined);
      if (attempt < maxAttempts) {
        const nextAttempt = attempt + 1;
        onProgress({
          stage: "connecting",
          percent: 2 + attempt,
          detail: `USB device is busy. Retrying (attempt ${nextAttempt} of ${maxAttempts})…`,
        });
        const rem = Math.max(0, deadline - Date.now());
        await sleep(Math.min(1500, rem));
        onProgress({
          stage: "connecting",
          percent: 2 + attempt,
          detail: `${actionLabel} (attempt ${nextAttempt} of ${maxAttempts})…`,
        });
      } else {
        while (Date.now() < deadline) {
          const rem = Math.max(0, deadline - Date.now());
          if (rem <= 0) break;
          await sleep(Math.min(500, rem));
          try {
            await port.open({ baudRate: 115200, bufferSize: 16384 });
            return;
          } catch (retryErr) {
            lastErr = retryErr;
            await port.close().catch(() => undefined);
          }
        }
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? "Failed to open USB port."));
}

/**
 * Simulation-mode flasher: speaks the Espressif ROM bootloader protocol to a `SimulatedSerialPort`
 * so the Flasher page works the same in Demo and Simulation modes. Real boards are flashed with
 * esptool-js over WebSerial (see `esptool_flasher.ts`).
 *
 * With `keepFingerprint`, the running firmware is asked for its config (`SLAPRF?`) before the
 * board is erased; if it answers, its fingerprint is stamped into `imageBytes` so the app keeps
 * treating it as the same timer. Otherwise the image's own (new) fingerprint is used.
 */
const extraFlashCancelers = new Set<() => void>();

/** Registers a cancel hook (used by the esptool-js WebSerial flasher). Returns an unregister function. */
export function registerFlashCanceler(fn: () => void): () => void {
  extraFlashCancelers.add(fn);
  return () => {
    extraFlashCancelers.delete(fn);
  };
}

export function cancelActiveFlash(): void {
  for (const fn of [...extraFlashCancelers]) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export async function flashXiaoC5OverWebSerial(
  imageBytes: Uint8Array,
  label: string,
  onProgress: ProgressCallback,
  showAllPorts = false,
  keepFingerprint = false,
  existingOwner?: ConnectedPortOwner
): Promise<TimerReadout | null> {
  onProgress({
    stage: "connecting",
    percent: 2,
    detail: `Opening USB port to flash as ${label}…`,
  });

  const taken = existingOwner?.takeActivePort ? await existingOwner.takeActivePort() : null;
  if (!taken) {
    throw new Error("Connect a timer over USB first.");
  }
  const port = taken.port;

  await openWebSerialPortWithRetry(port, `Opening USB port to flash as ${label}`, onProgress);
  // Step (1,1) -> (1,0) -> (0,0) so closing the port after reading never triggers USB-Serial-JTAG reset
  await disarmUsbJtagPortLatch(port);
  let writer = port.writable?.getWriter();
  let reader = port.readable?.getReader();

  if (!writer || !reader) {
    await port.close().catch(() => undefined);
    throw new Error("Could not open USB serial streams on the selected port.");
  }

  let pumpActive = false;
  let collectRaw = true;
  const rawChunks: Uint8Array[] = [];
  const slipQueue: Uint8Array[] = [];
  const slipWaiters: Array<() => void> = [];

  const startSlipPump = (r: ReadableStreamDefaultReader<Uint8Array>) => {
    pumpActive = true;
    let inFrame = false;
    let escaped = false;
    let frame: number[] = [];
    void (async () => {
      try {
        while (pumpActive) {
          const { value, done } = await r.read();
          if (done || !value) break;
          if (collectRaw) {
            rawChunks.push(value);
          }
          for (let i = 0; i < value.length; i++) {
            const b = value[i];
            if (b === SLIP_END) {
              if (inFrame && frame.length >= 8) {
                slipQueue.push(new Uint8Array(frame));
                while (slipWaiters.length > 0) slipWaiters.shift()?.();
              }
              inFrame = true;
              escaped = false;
              frame = [];
            } else if (inFrame) {
              if (escaped) {
                escaped = false;
                if (b === SLIP_ESC_END) frame.push(SLIP_END);
                else if (b === SLIP_ESC_ESC) frame.push(SLIP_ESC);
                else frame.push(b);
              } else if (b === SLIP_ESC) {
                escaped = true;
              } else {
                frame.push(b);
              }
            }
          }
        }
      } catch {
        // stream closed or cancelled
      } finally {
        while (slipWaiters.length > 0) slipWaiters.shift()?.();
      }
    })();
  };

  const waitForRomAck = async (op: number, timeoutMs: number): Promise<boolean> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (let i = 0; i < slipQueue.length; i++) {
        const pkt = slipQueue[i];
        if (pkt[0] === 0x01 && pkt[1] === op) {
          slipQueue.splice(i, 1);
          const len = pkt[2] | (pkt[3] << 8);
          if (len >= 2 && pkt.length >= 8 + 2) {
            const status = pkt[8];
            const errCode = pkt[9];
            if (status !== 0) {
              throw new Error(`ROM bootloader command 0x${op.toString(16)} failed (err 0x${errCode.toString(16)})`);
            }
          }
          return true;
        }
      }
      const rem = deadline - Date.now();
      if (rem <= 0) break;
      await new Promise<void>((resolve) => {
        const t = window.setTimeout(resolve, Math.min(120, rem));
        slipWaiters.push(() => {
          window.clearTimeout(t);
          resolve();
        });
      });
    }
    return false;
  };

  try {
    startSlipPump(reader);

    let fingerprintKept = false;
    await writer.write(new TextEncoder().encode("\nRF 0\n"));
    await sleep(60);
    if (keepFingerprint) {
      onProgress({
        stage: "reading",
        percent: 4,
        detail: "Checking board for an existing fingerprint…",
      });
      await writer.write(new TextEncoder().encode("\nLIVE 0\nSCAN STOP\nLOG 0\nSLAPRF?\n"));
      await sleep(260);
      collectRaw = false;
      let total = 0;
      for (const c of rawChunks) total += c.length;
      const rx = new Uint8Array(total);
      let off = 0;
      for (const c of rawChunks) {
        rx.set(c, off);
        off += c.length;
      }
      const existing = rx.length > 0 ? parseSlaprfConfigBlock(rx) : null;
      if (existing?.fingerprint && existing.fingerprint !== "00000000" && existing.fingerprint !== "00000001") {
        imageBytes = await withFingerprint(imageBytes, existing.fingerprint);
        fingerprintKept = true;
      }
    }
    collectRaw = false;

    onProgress({
      stage: "bootloader",
      percent: 6,
      detail: "Entering ESP32-C5 ROM bootloader…",
    });

    const syncPayload = new Uint8Array(36);
    syncPayload.set([0x07, 0x07, 0x12, 0x20], 0);
    syncPayload.fill(0x55, 4);
    const syncFrame = buildRomCommand(ESP_SYNC, syncPayload);

    const reopenPortStreams = async (): Promise<void> => {
      pumpActive = false;
      try {
        await reader?.cancel();
      } catch {
        // ignore
      }
      try {
        reader?.releaseLock();
      } catch {
        // ignore
      }
      try {
        writer?.releaseLock();
      } catch {
        // ignore
      }
      await port.close().catch(() => undefined);
      await sleep(420);
      await port.open({ baudRate: 115200, bufferSize: 16384 });
      await disarmUsbJtagPortLatch(port);
      writer = port.writable?.getWriter();
      reader = port.readable?.getReader();
      if (reader) {
        startSlipPump(reader);
      }
    };

    const trySync = async (attempts: number, timeoutMs: number): Promise<boolean> => {
      slipQueue.length = 0;
      for (let attempt = 0; attempt < attempts; attempt++) {
        try {
          if (!writer) await reopenPortStreams();
          await writer!.write(syncFrame);
        } catch {
          await reopenPortStreams().catch(() => undefined);
          await writer?.write(syncFrame).catch(() => undefined);
        }
        if (await waitForRomAck(ESP_SYNC, timeoutMs)) {
          await sleep(30);
          slipQueue.length = 0;
          return true;
        }
      }
      return false;
    };

    // 1. Check if the chip is already in ROM download mode (e.g. blank chip or plugged in holding BOOT)
    let synced = await trySync(2, 80);

    // 2. Enter ROM download mode via hardware USB-Serial-JTAG DTR/RTS sequence (matches `esptool --no-stub`)
    if (!synced) {
      await enterUsbJtagBootloader(port);
      await reopenPortStreams().catch(() => undefined);
      synced = await trySync(8, 150);
    }
    if (!synced) {
      await sleep(500);
      await enterUsbJtagBootloader(port);
      await reopenPortStreams().catch(() => undefined);
      synced = await trySync(6, 150);
    }

    if (!synced) {
      throw new Error("Could not sync with ESP32-C5 ROM bootloader. Hold BOOT while plugging in USB and try again.");
    }

    // Disable LP_WDT (RTC WDT) and enable SWD auto-feed on ESP32-C5 USB-Serial-JTAG.
    // When entering ROM bootloader over USB-Serial-JTAG, LP_WDT remains active (~10s timeout)
    // and would otherwise reset the chip mid-flash (~block 700 / 995).
    const writeReg = async (addr: number, value: number, mask = 0xffffffff) => {
      const regPayload = new Uint8Array(16);
      const regView = new DataView(regPayload.buffer);
      regView.setUint32(0, addr >>> 0, true);
      regView.setUint32(4, value >>> 0, true);
      regView.setUint32(8, mask >>> 0, true);
      regView.setUint32(12, 0, true);
      await writer.write(buildRomCommand(ESP_WRITE_REG, regPayload));
      await waitForRomAck(ESP_WRITE_REG, 1000);
    };
    await writeReg(0x600b1034, 0x00000000, 0x3 << 29); // LP_AON_SYS_CFG_REG: clear LP_AON_FORCE_DOWNLOAD_BOOT
    await writeReg(0x600b1c18, 0x50d83aa1); // LP_WDT_WPROTECT_REG = WKEY (unlock)
    await writeReg(0x600b1c00, 0x00000000); // LP_WDT_CONFIG0_REG = 0 (disable RWDT)
    await writeReg(0x600b1c18, 0x00000000); // LP_WDT_WPROTECT_REG = 0 (lock)
    await writeReg(0x600b1c20, 0x50d83aa1); // LP_WDT_SWD_WPROTECT_REG = WKEY (unlock)
    await writeReg(0x600b1c1c, 1 << 18, 1 << 18); // LP_WDT_SWD_CONFIG_REG |= SWD_AUTO_FEED_EN
    await writeReg(0x600b1c20, 0x00000000); // LP_WDT_SWD_WPROTECT_REG = 0 (lock)

    onProgress({
      stage: "erasing",
      percent: 10,
      detail: "Attaching 4 MB SPI flash…",
    });
    await writer.write(buildRomCommand(ESP_SPI_ATTACH, new Uint8Array(8)));
    await waitForRomAck(ESP_SPI_ATTACH, 1500);

    // Configure 4 MB SPI flash geometry (fl_id=0, total=4MB, block=64KB, sector=4KB, page=256B, mask=0xFFFF)
    const spiParams = new Uint8Array(24);
    const spiView = new DataView(spiParams.buffer);
    spiView.setUint32(0, 0, true);
    spiView.setUint32(4, 4 * 1024 * 1024, true);
    spiView.setUint32(8, 64 * 1024, true);
    spiView.setUint32(12, 4096, true);
    spiView.setUint32(16, 256, true);
    spiView.setUint32(20, 0xffff, true);
    await writer.write(buildRomCommand(ESP_SPI_SET_PARAMS, spiParams));
    await waitForRomAck(ESP_SPI_SET_PARAMS, 1500);

    // Merged images from `esptool merge_bin` have 0xFF padding before 0x2000; skip leading 0xFF sectors.
    let flashOffset = 0;
    if (imageBytes.length > 0x10000 && imageBytes[0] === 0xff && imageBytes[0x2000] === ESP_IMAGE_MAGIC) {
      flashOffset = 0x2000;
    }
    const payloadBytes = imageBytes.subarray(flashOffset);
    const numBlocks = Math.ceil(payloadBytes.length / FLASH_BLOCK_SIZE);

    onProgress({
      stage: "erasing",
      percent: 13,
      detail: `Erasing ${Math.round(payloadBytes.length / 1024)} KB of SPI flash (takes a few seconds)…`,
    });
    const beginPayload = new Uint8Array(20);
    const beginView = new DataView(beginPayload.buffer);
    beginView.setUint32(0, payloadBytes.length, true);
    beginView.setUint32(4, numBlocks, true);
    beginView.setUint32(8, FLASH_BLOCK_SIZE, true);
    beginView.setUint32(12, flashOffset, true);
    beginView.setUint32(16, 0, true);
    await writer.write(buildRomCommand(ESP_FLASH_BEGIN, beginPayload));
    if (!(await waitForRomAck(ESP_FLASH_BEGIN, 20000))) {
      throw new Error("Timed out waiting for ESP32-C5 SPI flash erase.");
    }

    const kbTotal = Math.round(payloadBytes.length / 1024);
    for (let seq = 0; seq < numBlocks; seq++) {
      const start = seq * FLASH_BLOCK_SIZE;
      const slice = payloadBytes.subarray(start, Math.min(start + FLASH_BLOCK_SIZE, payloadBytes.length));
      const paddedBlock = new Uint8Array(FLASH_BLOCK_SIZE);
      paddedBlock.fill(0xff);
      paddedBlock.set(slice, 0);

      const dataPayload = new Uint8Array(16 + FLASH_BLOCK_SIZE);
      const dataView = new DataView(dataPayload.buffer);
      dataView.setUint32(0, FLASH_BLOCK_SIZE, true);
      dataView.setUint32(4, seq, true);
      dataView.setUint32(8, 0, true);
      dataView.setUint32(12, 0, true);
      dataPayload.set(paddedBlock, 16);

      const pkt = buildRomCommand(ESP_FLASH_DATA, dataPayload, romChecksum(paddedBlock));
      let blockAcked = false;
      for (let attempt = 0; attempt < 3; attempt++) {
        await writer.write(pkt);
        if (await waitForRomAck(ESP_FLASH_DATA, 3000)) {
          blockAcked = true;
          break;
        }
      }
      if (!blockAcked) {
        throw new Error(`Timed out writing flash block ${seq + 1} / ${numBlocks}.`);
      }

      if (seq % 4 === 0 || seq === numBlocks - 1) {
        const pct = Math.min(96, Math.round(15 + ((seq + 1) / numBlocks) * 81));
        const kbDone = Math.min(kbTotal, Math.round(((seq + 1) * FLASH_BLOCK_SIZE) / 1024));
        onProgress({
          stage: "writing",
          percent: pct,
          detail: `Writing ${label} (${kbDone} / ${kbTotal} KB)…`,
        });
      }
    }

    onProgress({
      stage: "rebooting",
      percent: 98,
      detail: "Verifying checksum & rebooting XIAO ESP32-C5…",
    });
    // Keep LP_WDT disabled across the post-flash reset: triggering an LP_WDT (RTC watchdog) reset
    // hits the Espressif USB-Serial/JTAG controller erratum that wedges the USB bulk endpoints
    // ("Write timeout" / silent port) until the board is physically power-cycled.
    await writeReg(0x600b1c18, 0x50d83aa1); // LP_WDT_WPROTECT_REG = WKEY (unlock)
    await writeReg(0x600b1c00, 0x00000000); // LP_WDT_CONFIG0_REG = 0 (keep RWDT disabled)
    await writeReg(0x600b1c18, 0x00000000); // LP_WDT_WPROTECT_REG = 0 (lock)

    // Do NOT send ESP_FLASH_END (0x04) when flashing via the ROM bootloader (matches `esptool --no-stub`
    // in `esptool/cmds.py`, which only calls `flash_finish` when `esp.IS_STUB` is true): each
    // `ESP_FLASH_DATA` block is already synchronously committed before its ROM ACK, whereas ROM
    // `ESP_FLASH_END` tears down SPI/USB state and wedges ESP32-C5 USB-Serial-JTAG on exit.
    await sleep(60);
    await hardResetBoard(port);

    onProgress({
      stage: "done",
      percent: 100,
      detail: `${label} flashed & ready!`,
    });

    const written = parseSlaprfConfigBlock(imageBytes);
    return written ? { ...written, fingerprintKept } : null;
  } finally {
    pumpActive = false;
    try {
      await reader?.cancel();
    } catch {
      // ignore
    }
    try {
      reader?.releaseLock();
    } catch {
      // ignore
    }
    try {
      writer.releaseLock();
    } catch {
      // ignore
    }
    try {
      await port.close();
    } catch {
      // ignore
    }
    if (taken) {
      await taken.reopen({ expectApp: true }).catch(() => undefined);
    }
  }
}


/**
 * Factory-resets / erases a Seeed XIAO ESP32-C5 over USB by opening the browser's USB port picker,
 * entering the ROM bootloader directly (without needing to read the chip first), attaching the
 * 4 MB SPI flash, and wiping the bootloader, partition table, NVS, and application partitions
 * (`0x0000`..`0x190000`).
 */
export async function eraseXiaoC5OverWebSerial(
  onProgress: ProgressCallback,
  showAllPorts = false,
  existingOwner?: ConnectedPortOwner
): Promise<void> {
  onProgress({
    stage: "connecting",
    percent: 4,
    detail: "Opening USB port to wipe…",
  });

  const taken = existingOwner?.takeActivePort ? await existingOwner.takeActivePort() : null;
  if (!taken) {
    throw new Error("Connect a timer over USB first.");
  }
  const port = taken.port;

  await openWebSerialPortWithRetry(port, "Opening USB port to wipe", onProgress);
  // Step (1,1) -> (1,0) -> (0,0) so closing the port after reading never triggers USB-Serial-JTAG reset
  await disarmUsbJtagPortLatch(port);
  let writer = port.writable?.getWriter();
  let reader = port.readable?.getReader();

  if (!writer || !reader) {
    await port.close().catch(() => undefined);
    throw new Error("Could not open USB serial streams on the selected port.");
  }

  let pumpActive = false;
  const slipQueue: Uint8Array[] = [];
  const slipWaiters: Array<() => void> = [];

  const startSlipPump = (r: ReadableStreamDefaultReader<Uint8Array>) => {
    pumpActive = true;
    let inFrame = false;
    let escaped = false;
    let frame: number[] = [];
    void (async () => {
      try {
        while (pumpActive) {
          const { value, done } = await r.read();
          if (done || !value) break;
          for (let i = 0; i < value.length; i++) {
            const b = value[i];
            if (b === SLIP_END) {
              if (inFrame && frame.length >= 8) {
                slipQueue.push(new Uint8Array(frame));
                while (slipWaiters.length > 0) slipWaiters.shift()?.();
              }
              inFrame = true;
              escaped = false;
              frame = [];
            } else if (inFrame) {
              if (escaped) {
                escaped = false;
                if (b === SLIP_ESC_END) frame.push(SLIP_END);
                else if (b === SLIP_ESC_ESC) frame.push(SLIP_ESC);
                else frame.push(b);
              } else if (b === SLIP_ESC) {
                escaped = true;
              } else {
                frame.push(b);
              }
            }
          }
        }
      } catch {
        // stream closed or cancelled
      } finally {
        while (slipWaiters.length > 0) slipWaiters.shift()?.();
      }
    })();
  };

  const waitForRomAck = async (op: number, timeoutMs: number): Promise<boolean> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (let i = 0; i < slipQueue.length; i++) {
        const pkt = slipQueue[i];
        if (pkt[0] === 0x01 && pkt[1] === op) {
          slipQueue.splice(i, 1);
          const len = pkt[2] | (pkt[3] << 8);
          if (len >= 2 && pkt.length >= 8 + 2) {
            const status = pkt[8];
            const errCode = pkt[9];
            if (status !== 0) {
              throw new Error(`ROM bootloader command 0x${op.toString(16)} failed (err 0x${errCode.toString(16)})`);
            }
          }
          return true;
        }
      }
      const rem = deadline - Date.now();
      if (rem <= 0) break;
      await new Promise<void>((resolve) => {
        const t = window.setTimeout(resolve, Math.min(120, rem));
        slipWaiters.push(() => {
          window.clearTimeout(t);
          resolve();
        });
      });
    }
    return false;
  };

  try {
    startSlipPump(reader);

    onProgress({
      stage: "bootloader",
      percent: 10,
      detail: "Entering ESP32-C5 ROM bootloader…",
    });

    const syncPayload = new Uint8Array(36);
    syncPayload.set([0x07, 0x07, 0x12, 0x20], 0);
    syncPayload.fill(0x55, 4);
    const syncFrame = buildRomCommand(ESP_SYNC, syncPayload);

    const reopenPortStreams = async (): Promise<void> => {
      pumpActive = false;
      try {
        await reader?.cancel();
      } catch {
        // ignore
      }
      try {
        reader?.releaseLock();
      } catch {
        // ignore
      }
      try {
        writer?.releaseLock();
      } catch {
        // ignore
      }
      await port.close().catch(() => undefined);
      await sleep(420);
      await port.open({ baudRate: 115200, bufferSize: 16384 });
      await disarmUsbJtagPortLatch(port);
      writer = port.writable?.getWriter();
      reader = port.readable?.getReader();
      if (reader) {
        startSlipPump(reader);
      }
    };

    const trySync = async (attempts: number, timeoutMs: number): Promise<boolean> => {
      slipQueue.length = 0;
      for (let attempt = 0; attempt < attempts; attempt++) {
        try {
          if (!writer) await reopenPortStreams();
          await writer!.write(syncFrame);
        } catch {
          await reopenPortStreams().catch(() => undefined);
          await writer?.write(syncFrame).catch(() => undefined);
        }
        if (await waitForRomAck(ESP_SYNC, timeoutMs)) {
          await sleep(30);
          slipQueue.length = 0;
          return true;
        }
      }
      return false;
    };

    let synced = await trySync(2, 80);
    if (!synced) {
      await enterUsbJtagBootloader(port);
      await reopenPortStreams().catch(() => undefined);
      synced = await trySync(8, 150);
    }
    if (!synced) {
      await sleep(500);
      await enterUsbJtagBootloader(port);
      await reopenPortStreams().catch(() => undefined);
      synced = await trySync(6, 150);
    }
    if (!synced) {
      throw new Error("Could not sync with ESP32-C5 ROM bootloader. Hold BOOT while plugging in USB and try again.");
    }

    // Disable LP_WDT (RTC WDT) and enable SWD auto-feed on ESP32-C5 USB-Serial-JTAG.
    const writeReg = async (addr: number, value: number, mask = 0xffffffff) => {
      const regPayload = new Uint8Array(16);
      const regView = new DataView(regPayload.buffer);
      regView.setUint32(0, addr >>> 0, true);
      regView.setUint32(4, value >>> 0, true);
      regView.setUint32(8, mask >>> 0, true);
      regView.setUint32(12, 0, true);
      await writer.write(buildRomCommand(ESP_WRITE_REG, regPayload));
      await waitForRomAck(ESP_WRITE_REG, 1000);
    };
    await writeReg(0x600b1034, 0x00000000, 0x3 << 29); // LP_AON_SYS_CFG_REG: clear LP_AON_FORCE_DOWNLOAD_BOOT
    await writeReg(0x600b1c18, 0x50d83aa1);
    await writeReg(0x600b1c00, 0x00000000);
    await writeReg(0x600b1c18, 0x00000000);
    await writeReg(0x600b1c20, 0x50d83aa1);
    await writeReg(0x600b1c1c, 1 << 18, 1 << 18);
    await writeReg(0x600b1c20, 0x00000000);

    onProgress({
      stage: "erasing",
      percent: 18,
      detail: "Attaching 4 MB SPI flash…",
    });
    await writer.write(buildRomCommand(ESP_SPI_ATTACH, new Uint8Array(8)));
    await waitForRomAck(ESP_SPI_ATTACH, 1500);

    const spiParams = new Uint8Array(24);
    const spiView = new DataView(spiParams.buffer);
    spiView.setUint32(0, 0, true);
    spiView.setUint32(4, 4 * 1024 * 1024, true);
    spiView.setUint32(8, 64 * 1024, true);
    spiView.setUint32(12, 4096, true);
    spiView.setUint32(16, 256, true);
    spiView.setUint32(20, 0xffff, true);
    await writer.write(buildRomCommand(ESP_SPI_SET_PARAMS, spiParams));
    await waitForRomAck(ESP_SPI_SET_PARAMS, 1500);

    const regions: Array<{ offset: number; size: number; pct: number; detail: string }> = [
      {
        offset: 0x0000,
        size: 0x10000,
        pct: 35,
        detail: "Wiping bootloader, partition table & NVS (64 KB)…",
      },
      {
        offset: 0x10000,
        size: 0x80000,
        pct: 58,
        detail: "Wiping application flash (512 / 1536 KB)…",
      },
      {
        offset: 0x90000,
        size: 0x80000,
        pct: 78,
        detail: "Wiping application flash (1024 / 1536 KB)…",
      },
      {
        offset: 0x110000,
        size: 0x80000,
        pct: 95,
        detail: "Wiping application flash & config block (1536 / 1536 KB)…",
      },
    ];

    for (const reg of regions) {
      onProgress({
        stage: "erasing",
        percent: reg.pct,
        detail: reg.detail,
      });
      const beginPayload = new Uint8Array(20);
      const beginView = new DataView(beginPayload.buffer);
      beginView.setUint32(0, reg.size, true);
      beginView.setUint32(4, 0, true);
      beginView.setUint32(8, FLASH_BLOCK_SIZE, true);
      beginView.setUint32(12, reg.offset, true);
      beginView.setUint32(16, 0, true);
      await writer.write(buildRomCommand(ESP_FLASH_BEGIN, beginPayload));
      if (!(await waitForRomAck(ESP_FLASH_BEGIN, 15000))) {
        throw new Error(`Timed out erasing SPI flash region at 0x${reg.offset.toString(16)}.`);
      }
    }

    // Leave the wiped chip in quiet ROM bootloader mode with LP_WDT disabled (rather than resetting
    // into empty SPI flash, which would cause the ROM to loop on `invalid header: 0xffffffff` and
    // reset USB every ~3 seconds).
    await port.setSignals({ dataTerminalReady: true, requestToSend: false }).catch(() => undefined);
    await port.setSignals({ dataTerminalReady: false, requestToSend: false }).catch(() => undefined);

    onProgress({
      stage: "done",
      percent: 100,
      detail: "Timer wiped: chip flash erased to factory blank.",
    });
  } finally {
    pumpActive = false;
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
    try {
      writer.releaseLock();
    } catch {
      // ignore
    }
    try {
      await port.close();
    } catch {
      // ignore
    }
    if (taken) {
      await taken.reopen({ expectApp: false }).catch(() => undefined);
    }
  }
}