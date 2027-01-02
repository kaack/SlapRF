/**
 * Protocol-accurate EdgeTX USB Serial (VCP) + Dual-MCU (Main ExpressLRS TX + SlapRF Link TX Backpack)
 * hardware emulator for end-to-end WebSerial flasher regression testing without physical radios.
 *
 * Faithfully models:
 *  - EdgeTX 2.11+ (`usbSerialBreakCount()` exits `serialpassthrough` back to `> ` CLI) vs
 *    EdgeTX 2.8–2.10 (`while (usbPlugged())` ignores USB Break and stays locked in passthrough until USB unplug),
 *    plus Windows/STM32 CDC quirks (ignoring non-standard `400000` baud or ignoring dynamic mid-passthrough
 *    `SET_LINE_CODING` baud changes as seen on Jumper T15 issue #10).
 *  - EdgeTX STM32 VCP -> UART1 passthrough burst buffer limits (catching regressions if `ESP_RAM_BLOCK` or
 *    `FLASH_WRITE_SIZE` exceeds safe passthrough chunk limits).
 *  - Main ExpressLRS TX MCU (`ESP32-D0WD-V3`, `ESP32-PICO-D4`, `ESP32-S3`) power & GPIO0 (`bootpin`) strapping,
 *    ROM bootloader + RAM stub SLIP protocol, 4 MB SPI flash with partition table / `otadata` / NVS / SPIFFS /
 *    UnifiedConfiguration tail, zlib decompression (`ESP_FLASH_DEFL_*`), MD5-verified `ESP_READ_FLASH` (`0xd2`),
 *    `ESP_CHANGE_BAUDRATE` (`0x0f`), and authentic `RTC_WDT` full-RTC reset vs `SW_SYS_RST` strapping latch.
 *  - Running Main ExpressLRS TX firmware (`checkBackpackUpdate()` on `bootpin` pulse, `CRSFHandset` at `400000`
 *    baud, `UARTwdt()` `115200` `0x55` autobaud + `>= 1000 ms` post-460k noise settle requirement, and CRC-valid
 *    `SLAPRF_SBLP_CRSF_FRAME` triggering `460800` TX Backpack bootloader passthrough ONLY when the installed
 *    Main TX flash actually contains the `SLAPRF_CRSF_0XCE_V1` bridge marker).
 *  - TX Backpack MCU (`ESP8285` vs `ESP32-C3`) ROM + Stub SLIP protocol, compressed flash writes, 512-byte
 *    UID configuration tail inspection, and `soft_reset` (`0xd3`) vs `hard_reset` completion.
 */
import { md5LowerHex } from "../core/elrs_uid";
import { WebSerialPort } from "../services/esptool_flasher";
import {
  DEFAULT_ELRS_BACKPACK_BAUD,
  ELRS_BRIDGE_MARKER_ASCII,
  ElrsTxRadioTarget,
  ElrsTxSlug,
  SLAPRF_SBLP_CRSF_FRAME,
  SupportedRadioId,
  extractInstalledPassthroughBaud,
  findEsp32UnifiedFirmwareEnd,
} from "../services/radio_flasher";

export type EmulatedEdgeTxGeneration = "2.11" | "2.10" | "no_bootpin";
export type EmulatedMainMcuKind = "esp32_d0wd_v3" | "esp32_pico_d4" | "esp32s3";
export type EmulatedBackpackMcuKind = "esp8285" | "esp32c3";

export interface EmulatedRadioHardwareConfig {
  radioId: SupportedRadioId;
  edgeTxVersion: EmulatedEdgeTxGeneration;
  mainMcu: EmulatedMainMcuKind;
  backpackMcu: EmulatedBackpackMcuKind;
  /** Installed Main TX ExpressLRS firmware version (e.g. "3.3.2", "3.6.4", "4.0.0"). */
  initialElrsVersion: string;
  /** Installed Main TX target marker (e.g. "UNIFIED_ESP32_2400_TX", "UNIFIED_ESP32_LR1121_TX"). */
  initialElrsTargetMarker: string;
  /** Whether Main TX already has SlapRF's `SLAPRF_CRSF_0XCE_V1` patch pre-installed. */
  initialHasSlaprfBridge?: boolean;
  /** Initial `passthrough_baud` inside Main TX UnifiedConfiguration `layout` JSON (omitted = legacy 460800 default). */
  initialPassthroughBaud?: number | null;
  /** Active OTA partition slot (`"ota_0"` @ `0x10000` or `"ota_1"` @ `0x150000`). Defaults to `"ota_0"`. */
  activeOtaSlot?: "ota_0" | "ota_1";
  /** SPIFFS partition base address (e.g. `0x290000` or `0x3d0000`). Defaults to `0x290000`. */
  spiffsAddr?: number;
  /** UnifiedConfiguration tail `defines` JSON object (e.g. `{ uid: [...], domain: 0 }`). */
  unifiedDefines?: Record<string, unknown> | null;
  /** Optional SPIFFS `/options.json` Web-UI override JSON object. */
  spiffsOptions?: Record<string, unknown> | null;
  /** 6-byte hardware eFuse Wi-Fi STA MAC address on Main TX. */
  efuseMac?: readonly [number, number, number, number, number, number];
  /** Maximum raw SLIP burst size EdgeTX passthrough can forward without dropping bytes (default 4096). */
  maxPassthroughBurstBytes?: number;
  /** Quirk: Windows/CDC driver silently ignores non-standard `400000` baud mid-passthrough. */
  ignore400kPassthroughBaud?: boolean;
  /**
   * Quirk (Jumper T15 #10 EdgeTX 2.10 scenario): Stage 2 in-passthrough CRSF `SBLP` does not reach
   * `CRSFHandset` after Stage 1 passthrough, requiring Stage 2 native EdgeTX CLI `bootpin` passthrough.
   */
  disableInPassthroughSblp?: boolean;
}

const SLIP_END = 0xc0;
const SLIP_ESC = 0xdb;
const SLIP_ESC_END = 0xdc;
const SLIP_ESC_ESC = 0xdd;

function writeU16LE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
}

function writeU32LE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = val & 0xff;
  buf[off + 1] = (val >>> 8) & 0xff;
  buf[off + 2] = (val >>> 16) & 0xff;
  buf[off + 3] = (val >>> 24) & 0xff;
}

function readU32LE(buf: Uint8Array, off: number): number {
  return ((buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24)) >>> 0);
}

function slipEncode(payload: Uint8Array): Uint8Array {
  const out: number[] = [SLIP_END];
  for (let i = 0; i < payload.length; i++) {
    const b = payload[i];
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

function buildSlipResponse(op: number, val: number, payload: Uint8Array = new Uint8Array([0, 0])): Uint8Array {
  const raw = new Uint8Array(8 + payload.length);
  raw[0] = 0x01; // direction = response
  raw[1] = op & 0xff;
  writeU16LE(raw, 2, payload.length);
  writeU32LE(raw, 4, val >>> 0);
  raw.set(payload, 8);
  return slipEncode(raw);
}

function espXorChecksum(data: Uint8Array): number {
  let chk = 0xef;
  for (let i = 0; i < data.length; i++) {
    chk ^= data[i];
  }
  return chk >>> 0;
}

function hexToBytes16(hex: string): Uint8Array {
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

async function inflateZlibBytes(compressed: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  void writer.write(copy).then(() => writer.close());

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value && value.length > 0) {
      chunks.push(value);
      total += value.length;
    }
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

class SlipFrameDecoder {
  private inFrame = false;
  private escaping = false;
  private buf: number[] = [];

  reset(): void {
    this.inFrame = false;
    this.escaping = false;
    this.buf.length = 0;
  }

  push(chunk: Uint8Array): Uint8Array[] {
    const frames: Uint8Array[] = [];
    for (let i = 0; i < chunk.length; i++) {
      const b = chunk[i];
      if (b === SLIP_END) {
        if (this.inFrame && this.buf.length > 0) {
          frames.push(new Uint8Array(this.buf));
        }
        this.buf.length = 0;
        this.inFrame = true;
        this.escaping = false;
        continue;
      }
      if (!this.inFrame) continue;
      if (this.escaping) {
        this.escaping = false;
        if (b === SLIP_ESC_END) this.buf.push(SLIP_END);
        else if (b === SLIP_ESC_ESC) this.buf.push(SLIP_ESC);
        else this.buf.push(b);
      } else if (b === SLIP_ESC) {
        this.escaping = true;
      } else {
        this.buf.push(b);
      }
    }
    return frames;
  }
}

export interface FlashWriteRecord {
  address: number;
  length: number;
  compressed: boolean;
}

/**
 * Emulates an Espressif ROM bootloader + uploaded `esptool-js` RAM stub on `ESP32`, `ESP32-S3`,
 * `ESP8285`, or `ESP32-C3` with real SPI flash storage, zlib decompression, and MD5 readback.
 */
class EmulatedEspBootloaderMcu {
  readonly kind: EmulatedMainMcuKind | EmulatedBackpackMcuKind;
  readonly flash: Uint8Array;
  readonly efuseMac: readonly [number, number, number, number, number, number];
  uartBaud = 115200;
  isStub = false;
  softResetCount = 0;
  maxObservedRamBlock = 0;
  maxObservedFlashBlock = 0;
  readonly writeHistory: FlashWriteRecord[] = [];

  private readonly regs = new Map<number, number>();
  private readonly slip = new SlipFrameDecoder();
  private readonly onTxBytes: (bytes: Uint8Array) => void;
  private readonly onRtcHardwareReset?: () => void;

  private activeFlashWrite: {
    address: number;
    uncompressedSize: number;
    expectedBlocks: number;
    receivedBlocks: number;
    compressed: boolean;
    chunks: Uint8Array[];
  } | null = null;

  private pendingFlashRead: {
    data: Uint8Array;
    packetSize: number;
    maxInFlight: number;
    sentOffset: number;
    ackedBytes: number;
    digestSent: boolean;
    md5Raw16: Uint8Array;
  } | null = null;

  constructor(opts: {
    kind: EmulatedMainMcuKind | EmulatedBackpackMcuKind;
    flashSize: number;
    efuseMac?: readonly [number, number, number, number, number, number];
    onTxBytes: (bytes: Uint8Array) => void;
    onRtcHardwareReset?: () => void;
  }) {
    this.kind = opts.kind;
    this.flash = new Uint8Array(opts.flashSize).fill(0xff);
    this.efuseMac = opts.efuseMac ?? [0x24, 0x6f, 0x28, 0x11, 0x22, 0x33];
    this.onTxBytes = opts.onTxBytes;
    this.onRtcHardwareReset = opts.onRtcHardwareReset;
  }

  enterRomBootloader(initialBaud: number): void {
    this.uartBaud = initialBaud;
    this.isStub = false;
    this.activeFlashWrite = null;
    this.pendingFlashRead = null;
    this.slip.reset();
    this.regs.clear();
  }

  async receiveUartBytes(chunk: Uint8Array, senderBaud: number): Promise<void> {
    // ROM bootloader can autobaud onESP_SYNC (0x08 with 32x 0x55), whereas a running RAM stub has
    // fixed UART clock divider and CANNOT decode frames sent at the wrong baud rate!
    const frames = this.slip.push(chunk);
    for (const frame of frames) {
      if (this.pendingFlashRead && frame.length === 4) {
        if (this.isStub && senderBaud !== this.uartBaud) continue;
        const acked = readU32LE(frame, 0);
        this.pendingFlashRead.ackedBytes = acked;
        this.pumpPendingFlashRead();
        continue;
      }

      if (frame.length < 8 || frame[0] !== 0x00) continue;
      const op = frame[1];
      const size = frame[2] | (frame[3] << 8);
      const chk = readU32LE(frame, 4);
      const data = frame.subarray(8, Math.min(frame.length, 8 + size));

      if (op === 0x08 && !this.isStub) {
        // ROM hardware autobaud locks onto host baud during ESP_SYNC's 32 x 0x55 training payload
        this.uartBaud = senderBaud;
      } else if (senderBaud !== this.uartBaud) {
        // Baud mismatch -> UART framing garbage; chip does not respond
        continue;
      }

      await this.handleCommand(op, chk, data);
    }
  }

  private pumpPendingFlashRead(): void {
    const st = this.pendingFlashRead;
    if (!st) return;
    const maxAllowedBytes = st.ackedBytes + st.maxInFlight * st.packetSize;
    while (st.sentOffset < st.data.length && st.sentOffset < maxAllowedBytes) {
      const end = Math.min(st.data.length, st.sentOffset + st.packetSize);
      const slice = st.data.subarray(st.sentOffset, end);
      st.sentOffset = end;
      this.onTxBytes(slipEncode(slice));
    }
    if (st.sentOffset >= st.data.length && !st.digestSent && st.ackedBytes >= st.data.length) {
      st.digestSent = true;
      this.pendingFlashRead = null;
      this.onTxBytes(slipEncode(st.md5Raw16));
    }
  }

  private readRegister(addr: number): number {
    if (this.regs.has(addr)) {
      return this.regs.get(addr)! >>> 0;
    }
    const [m0, m1, m2, m3, m4, m5] = this.efuseMac;

    if (addr === 0x40001000) {
      switch (this.kind) {
        case "esp32_d0wd_v3":
        case "esp32_pico_d4":
          return 0x00f01d83;
        case "esp32s3":
          return 0x00000009;
        case "esp8285":
          return 0xfff0c101;
        case "esp32c3":
          return 0x6921506f;
      }
    }

    if (this.kind === "esp32_d0wd_v3" || this.kind === "esp32_pico_d4") {
      // ESP32 EFUSE_RD_REG_BASE = 0x3ff5a000, DR_REG_SYSCON_BASE+124 = 0x3ff6607c, UART_CLKDIV = 0x3ff40014
      if (addr === 0x3ff5a004) return (((m2 << 24) | (m3 << 16) | (m4 << 8) | m5) >>> 0);
      if (addr === 0x3ff5a008) return (((m0 << 8) | m1) >>> 0);
      if (addr === 0x3ff5a00c) {
        // pkgVersion=5 (PICO-D4 rev 1) vs pkgVersion=1 (D0WD-V3 rev 3)
        return this.kind === "esp32_pico_d4" ? ((5 << 9) | (1 << 15)) >>> 0 : ((1 << 9) | (1 << 15)) >>> 0;
      }
      if (addr === 0x3ff5a014) return this.kind === "esp32_d0wd_v3" ? (1 << 20) >>> 0 : 0;
      if (addr === 0x3ff6607c) return this.kind === "esp32_d0wd_v3" ? 0x80000000 : 0;
      if (addr === 0x3ff40014) return Math.round((40 * 1e6) / Math.max(9600, this.uartBaud)) >>> 0;
      if (addr === 0x60000078) return 0x15122500;
      return 0;
    }

    if (this.kind === "esp32s3") {
      // ESP32-S3 EFUSE_BLOCK1 = 0x60007044, UARTDEV_BUF_NO = 0x3fcef14c (0 = UART0, 3 = USB OTG)
      if (addr === 0x3fcef14c) return 0;
      if (addr === 0x60007044) return (((m2 << 24) | (m3 << 16) | (m4 << 8) | m5) >>> 0);
      if (addr === 0x60007048) return (((m0 << 8) | m1) >>> 0);
      if (addr === 0x60007050) return ((0 << 21) | (2 << 18) | (1 << 27)) >>> 0;
      if (addr === 0x60007054) return 1;
      if (addr === 0x3ff40014) return Math.round((40 * 1e6) / Math.max(9600, this.uartBaud)) >>> 0;
      if (addr === 0x60000080) return 0x20030500;
      return 0;
    }

    if (this.kind === "esp8285") {
      // ESP8266/8285 EFUSE_RD_REG_BASE = 0x3ff00050 (bit 4 of word 0 -> ESP8285), UART_CLKDIV = 0x60000014
      if (addr === 0x3ff00050) return 0x00000010;
      if (addr === 0x3ff00058) return 0x00010000;
      if (addr === 0x60000014) return Math.round((26 * 2 * 1e6) / Math.max(9600, this.uartBaud)) >>> 0;
      return 0;
    }

    // esp32c3: EFUSE_BASE = 0x60008800, MAC = 0x60008844
    if (addr === 0x60008844) return (((m2 << 24) | (m3 << 16) | (m4 << 8) | m5) >>> 0);
    if (addr === 0x60008848) return (((m0 << 8) | m1) >>> 0);
    if (addr === 0x60008850) return ((0 << 21) | (4 << 18) | (1 << 27)) >>> 0;
    if (addr === 0x60008854) return 1;
    if (addr === 0x6000007c) return 0x20072000;
    return 0;
  }

  private async handleCommand(op: number, chk: number, data: Uint8Array): Promise<void> {
    switch (op) {
      case 0x08: {
        // ESP_SYNC: ROM returns non-zero val (so syncStubDetected=false) across 8 packets
        const val = this.isStub ? 0 : 0x20120707;
        for (let i = 0; i < 8; i++) {
          this.onTxBytes(buildSlipResponse(0x08, val));
        }
        return;
      }

      case 0x14: {
        // ESP_GET_SECURITY_INFO: unsupported on ESP32 & ESP8285 (returns op=0x00 + status [1, 5] = ROM_INVALID_RECV_MSG)
        if (this.kind === "esp32_d0wd_v3" || this.kind === "esp32_pico_d4" || this.kind === "esp8285") {
          this.onTxBytes(buildSlipResponse(0x00, 0, new Uint8Array([0x01, 0x05, 0x00, 0x00])));
          return;
        }
        const info = new Uint8Array(22);
        const chipId = this.kind === "esp32s3" ? 9 : 5; // 9 = ESP32-S3, 5 = ESP32-C3
        writeU32LE(info, 12, chipId);
        // trailing [0, 0] status bytes at 20..21
        this.onTxBytes(buildSlipResponse(0x14, 0, info));
        return;
      }

      case 0x0a: {
        // ESP_READ_REG
        const addr = readU32LE(data, 0);
        const val = this.readRegister(addr);
        this.onTxBytes(buildSlipResponse(0x0a, val));
        return;
      }

      case 0x09: {
        // ESP_WRITE_REG
        const addr = readU32LE(data, 0);
        let val = readU32LE(data, 4);

        // Emulate hardware SPI controller `SPI_CMD_USR` (bit 18 = 0x40000): immediately clears bit 18
        // and populates `SPI_W0` with Winbond JEDEC Flash ID (0x001640ef = 4MB, 0x001540ef = 2MB).
        const spiBase =
          this.kind === "esp8285"
            ? 0x60000200
            : this.kind === "esp32s3" || this.kind === "esp32c3"
              ? 0x60002000
              : 0x3ff42000;
        const spiW0Offs =
          this.kind === "esp8285" ? 64 : this.kind === "esp32s3" || this.kind === "esp32c3" ? 88 : 128;
        if (addr === spiBase && (val & (1 << 18)) !== 0) {
          val = (val & ~(1 << 18)) >>> 0;
          this.regs.set(spiBase + spiW0Offs, this.kind === "esp8285" ? 0x001540ef : 0x001640ef);
        }

        this.regs.set(addr, val);
        const isEsp32RtcWdt =
          (this.kind === "esp32_d0wd_v3" || this.kind === "esp32_pico_d4") &&
          addr === 0x3ff4808c &&
          this.regs.get(0x3ff480a4) === 0x50d83aa1 &&
          ((val & 0xf0000000) >>> 0) === 0xc0000000;
        const isS3RtcWdt =
          this.kind === "esp32s3" &&
          addr === 0x60008098 &&
          this.regs.get(0x600080b0) === 0x50d83aa1 &&
          ((val & 0xf0000000) >>> 0) === 0xc0000000;
        this.onTxBytes(buildSlipResponse(0x09, 0));
        if (isEsp32RtcWdt || isS3RtcWdt) {
          this.onRtcHardwareReset?.();
        }
        return;
      }

      case 0x05: {
        // ESP_MEM_BEGIN
        this.onTxBytes(buildSlipResponse(0x05, 0));
        return;
      }

      case 0x07: {
        // ESP_MEM_DATA
        const blockLen = readU32LE(data, 0);
        const block = data.subarray(16, 16 + blockLen);
        if (block.length > this.maxObservedRamBlock) {
          this.maxObservedRamBlock = block.length;
        }
        if ((espXorChecksum(block) & 0xff) !== (chk & 0xff)) {
          this.onTxBytes(buildSlipResponse(0x07, 0, new Uint8Array([0x01, 0x07])));
          return;
        }
        this.onTxBytes(buildSlipResponse(0x07, 0));
        return;
      }

      case 0x06: {
        // ESP_MEM_END -> transitions into uploaded RAM stub and emits SLIP-framed "OHAI"
        this.onTxBytes(buildSlipResponse(0x06, 0));
        this.isStub = true;
        this.onTxBytes(slipEncode(new Uint8Array([0x4f, 0x48, 0x41, 0x49])));
        return;
      }

      case 0x0d: {
        // ESP_SPI_ATTACH
        this.onTxBytes(buildSlipResponse(0x0d, 0));
        return;
      }

      case 0x0f: {
        // ESP_CHANGE_BAUDRATE
        const nextBaud = readU32LE(data, 0);
        const oldBaud = readU32LE(data, 4);
        if (this.isStub && oldBaud !== 0 && oldBaud !== this.uartBaud) {
          this.onTxBytes(buildSlipResponse(0x0f, 0, new Uint8Array([0x01, 0x05])));
          return;
        }
        this.onTxBytes(buildSlipResponse(0x0f, 0));
        if (nextBaud > 0) {
          this.uartBaud = nextBaud;
        }
        return;
      }

      case 0xd2: {
        // ESP_READ_FLASH (Stub-only streaming flash read + MD5 digest)
        const addr = readU32LE(data, 0);
        const len = readU32LE(data, 4);
        const packetSize = Math.max(64, readU32LE(data, 8));
        const maxInFlight = Math.max(1, readU32LE(data, 12));
        const slice = new Uint8Array(this.flash.subarray(addr, Math.min(this.flash.length, addr + len)));
        this.pendingFlashRead = {
          data: slice,
          packetSize,
          maxInFlight,
          sentOffset: 0,
          ackedBytes: 0,
          digestSent: false,
          md5Raw16: hexToBytes16(md5LowerHex(slice)),
        };
        this.onTxBytes(buildSlipResponse(0xd2, 0));
        this.pumpPendingFlashRead();
        return;
      }

      case 0x02:
      case 0x10: {
        // ESP_FLASH_BEGIN (0x02) / ESP_FLASH_DEFL_BEGIN (0x10)
        const uncompressedSize = readU32LE(data, 0);
        const numBlocks = readU32LE(data, 4);
        const address = readU32LE(data, 12);
        this.activeFlashWrite = {
          address,
          uncompressedSize,
          expectedBlocks: numBlocks,
          receivedBlocks: 0,
          compressed: op === 0x10,
          chunks: [],
        };
        this.onTxBytes(buildSlipResponse(op, 0));
        return;
      }

      case 0x03:
      case 0x11: {
        // ESP_FLASH_DATA (0x03) / ESP_FLASH_DEFL_DATA (0x11)
        const blockLen = readU32LE(data, 0);
        const block = new Uint8Array(data.subarray(16, 16 + blockLen));
        if (block.length > this.maxObservedFlashBlock) {
          this.maxObservedFlashBlock = block.length;
        }
        if ((espXorChecksum(block) & 0xff) !== (chk & 0xff) || !this.activeFlashWrite) {
          this.onTxBytes(buildSlipResponse(op, 0, new Uint8Array([0x01, 0x07])));
          return;
        }
        this.activeFlashWrite.chunks.push(block);
        this.activeFlashWrite.receivedBlocks++;
        if (this.activeFlashWrite.receivedBlocks >= this.activeFlashWrite.expectedBlocks) {
          await this.commitActiveFlashWrite();
        }
        this.onTxBytes(buildSlipResponse(op, 0));
        return;
      }

      case 0x04:
      case 0x12: {
        // ESP_FLASH_END (0x04) / ESP_FLASH_DEFL_END (0x12)
        if (this.activeFlashWrite) {
          await this.commitActiveFlashWrite();
        }
        this.onTxBytes(buildSlipResponse(op, 0));
        return;
      }

      case 0x13: {
        // ESP_SPI_FLASH_MD5
        const addr = readU32LE(data, 0);
        const len = readU32LE(data, 4);
        const hex = md5LowerHex(this.flash.subarray(addr, Math.min(this.flash.length, addr + len)));
        if (this.isStub) {
          const raw16 = hexToBytes16(hex);
          const payload = new Uint8Array(18);
          payload.set(raw16, 0);
          this.onTxBytes(buildSlipResponse(0x13, 0, payload));
        } else {
          const asc = new TextEncoder().encode(hex);
          const payload = new Uint8Array(34);
          payload.set(asc, 0);
          this.onTxBytes(buildSlipResponse(0x13, 0, payload));
        }
        return;
      }

      case 0xd3: {
        // ESP_RUN_USER_CODE (ESP8266 stub soft_reset, wait_response=false)
        this.softResetCount++;
        this.isStub = false;
        return;
      }

      default: {
        this.onTxBytes(buildSlipResponse(op, 0));
      }
    }
  }

  private async commitActiveFlashWrite(): Promise<void> {
    const wr = this.activeFlashWrite;
    this.activeFlashWrite = null;
    if (!wr || wr.chunks.length === 0) return;

    const totalIn = wr.chunks.reduce((acc, c) => acc + c.length, 0);
    const joined = new Uint8Array(totalIn);
    let off = 0;
    for (const c of wr.chunks) {
      joined.set(c, off);
      off += c.length;
    }

    const bytes = wr.compressed ? await inflateZlibBytes(joined) : joined;
    const writeLen = Math.min(bytes.length, this.flash.length - wr.address);
    if (writeLen > 0) {
      // Real Espressif SPI NOR flash erases every touched 4 KB (0x1000) sector to 0xFF before programming
      const eraseStart = wr.address & ~0xfff;
      const spanLen = Math.max(wr.uncompressedSize, writeLen);
      const eraseEnd = Math.min(this.flash.length, (wr.address + spanLen + 0xfff) & ~0xfff);
      if (eraseEnd > eraseStart) {
        this.flash.fill(0xff, eraseStart, eraseEnd);
      }
      this.flash.set(bytes.subarray(0, writeLen), wr.address);
    }
    this.writeHistory.push({
      address: wr.address,
      length: writeLen,
      compressed: wr.compressed,
    });
  }
}

function bytesContainAscii(haystack: Uint8Array, needle: string): boolean {
  const nb = new TextEncoder().encode(needle);
  outer: for (let i = 0; i <= haystack.length - nb.length; i++) {
    if (haystack[i] !== nb[0]) continue;
    for (let j = 1; j < nb.length; j++) {
      if (haystack[i + j] !== nb[j]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Builds a realistic synthetic Main ExpressLRS TX flash image (`4 MB`) with ESP32 partition table,
 * `otadata`, sentinel-filled NVS (`0x9000..0xDFFF`), single-segment ESP32 app image + UnifiedConfiguration
 * tail, and optional SPIFFS `/options.json` Web-UI override.
 */
export function populateSyntheticMainTxFlash(flash: Uint8Array, cfg: EmulatedRadioHardwareConfig): {
  activeAppAddr: number;
  nvsSnapshot: Uint8Array;
} {
  flash.fill(0xff);
  const enc = new TextEncoder();

  // 1. Partition table @ 0x8000: nvs (0x9000, 0x5000), otadata (0xe000, 0x2000), ota_0 (0x10000, 0x140000), ota_1 (0x150000, 0x140000), spiffs
  const spiffsAddr = cfg.spiffsAddr ?? 0x290000;
  const writePart = (idx: number, type: number, sub: number, off: number, sz: number) => {
    const p = 0x8000 + idx * 32;
    flash[p] = 0xaa;
    flash[p + 1] = 0x50;
    flash[p + 2] = type;
    flash[p + 3] = sub;
    writeU32LE(flash, p + 4, off);
    writeU32LE(flash, p + 8, sz);
  };
  writePart(0, 0x01, 0x02, 0x9000, 0x5000); // nvs
  writePart(1, 0x01, 0x00, 0xe000, 0x2000); // otadata
  writePart(2, 0x00, 0x10, 0x10000, 0x140000); // ota_0
  writePart(3, 0x00, 0x11, 0x150000, 0x140000); // ota_1
  writePart(4, 0x01, 0x82, spiffsAddr, 0x40000); // spiffs

  // 2. Sentinel NVS bytes @ 0x9000..0xDFFF so tests verify zero NVS bytes are touched
  for (let i = 0x9000; i < 0xe000; i++) {
    flash[i] = ((i * 29 + 0x5a) & 0xff);
  }
  const nvsSnapshot = new Uint8Array(flash.subarray(0x9000, 0xe000));

  // 3. otadata @ 0xe000 selecting ota_0 (seq=1) or ota_1 (seq=2)
  const activeSlot = cfg.activeOtaSlot ?? "ota_0";
  const activeAppAddr = activeSlot === "ota_1" ? 0x150000 : 0x10000;
  if (activeSlot === "ota_1") {
    writeU32LE(flash, 0xe000, 1);
    writeU32LE(flash, 0xe000 + 24, 2); // valid state
    writeU32LE(flash, 0xf000, 2);
    writeU32LE(flash, 0xf000 + 24, 2); // higher seq -> selects ota_1
  } else {
    writeU32LE(flash, 0xe000, 1);
    writeU32LE(flash, 0xe000 + 24, 2);
  }

  // 4. Synthetic 1-segment ESP32 app image @ activeAppAddr (segment Len = 512 -> pos = 544 -> fwEnd = 592)
  flash[activeAppAddr] = 0xe9;
  flash[activeAppAddr + 1] = 1; // 1 segment
  flash[activeAppAddr + 2] = 0x02; // DIO
  flash[activeAppAddr + 3] = 0x20; // 4MB 40MHz
  flash[activeAppAddr + 23] = 0; // no appended SHA256
  writeU32LE(flash, activeAppAddr + 28, 512);

  let c = activeAppAddr + 64;
  const verBytes = enc.encode(`\0${cfg.initialElrsVersion}\0abc123\0`);
  flash.set(verBytes, c);
  c += verBytes.length;
  flash.set([0xbe, 0xef, 0xca, 0xfe], c);
  c += 4;
  const targetBytes = enc.encode(`${cfg.initialElrsTargetMarker}\0`);
  flash.set(targetBytes, c);
  c += targetBytes.length;
  if (cfg.initialHasSlaprfBridge) {
    flash.set([0xbe, 0xef, 0x53, 0x52], c);
    flash.set(enc.encode(`${ELRS_BRIDGE_MARKER_ASCII}\0`), c + 4);
  }

  const fwEnd = 592;
  const tailStart = activeAppAddr + fwEnd;
  flash.fill(0x00, tailStart, tailStart + 128 + 16 + 512 + 2048);
  flash.set(enc.encode("Emulated ExpressLRS TX"), tailStart);
  flash.set(enc.encode("ELRS TX"), tailStart + 128);
  if (cfg.unifiedDefines) {
    flash.set(enc.encode(JSON.stringify(cfg.unifiedDefines)), tailStart + 144);
  }
  const initialLayout: Record<string, unknown> = { serial_rx: 3, serial_tx: 1, use_backpack: true };
  if (typeof cfg.initialPassthroughBaud === "number" && cfg.initialPassthroughBaud > 0) {
    initialLayout.passthrough_baud = cfg.initialPassthroughBaud;
  }
  flash.set(enc.encode(JSON.stringify(initialLayout)), tailStart + 144 + 512);

  // 5. Optional SPIFFS `/options.json` Web-UI override
  if (cfg.spiffsOptions) {
    const jsonBytes = enc.encode(JSON.stringify(cfg.spiffsOptions));
    flash.set(jsonBytes, spiffsAddr + 256);
    flash[spiffsAddr + 256 + jsonBytes.length] = 0;
  }

  return { activeAppAddr, nvsSnapshot };
}

/**
 * Builds a minimal valid packed Unified ExpressLRS TX `.bin` (`0x0..0xFFFF` headers + `0x10000..` bare app)
 * containing the SlapRF `SLAPRF_CRSF_0XCE_V1` bridge marker, ready to serve from mocked `fetch()`.
 */
export function buildMockElrsTxBridgeBundle(release: string, slug: ElrsTxSlug): Uint8Array {
  const isS3 = slug === "esp32s3-2400";
  const targetMarker =
    slug === "esp32-lr1121"
      ? "UNIFIED_ESP32_LR1121_TX"
      : isS3
        ? "UNIFIED_ESP32S3_2400_TX"
        : "UNIFIED_ESP32_2400_TX";
  const bootStart = isS3 ? 0x0000 : 0x1000;
  const out = new Uint8Array(0x10000 + 640).fill(0xff);
  const enc = new TextEncoder();

  // Bootloader, partition table (< 0x9000), and boot_app0 (0xe000..0xffff)
  out.fill(0xb0, bootStart, bootStart + 256);
  out[0x8000] = 0xaa;
  out[0x8001] = 0x50;
  out[0x8002] = 0x01;
  out[0x8003] = 0x02;
  writeU32LE(out, 0x8004, 0x9000);
  writeU32LE(out, 0x8008, 0x5000);
  out[0x8020] = 0xaa;
  out[0x8021] = 0x50;
  out[0x8022] = 0x01;
  out[0x8023] = 0x00;
  writeU32LE(out, 0x8024, 0xe000);
  writeU32LE(out, 0x8028, 0x2000);
  out[0x8040] = 0xaa;
  out[0x8041] = 0x50;
  out[0x8042] = 0x00;
  out[0x8043] = 0x10;
  writeU32LE(out, 0x8044, 0x10000);
  writeU32LE(out, 0x8048, 0x140000);
  out[0x8060] = 0xaa;
  out[0x8061] = 0x50;
  out[0x8062] = 0x01;
  out[0x8063] = 0x82;
  writeU32LE(out, 0x8064, 0x290000);
  writeU32LE(out, 0x8068, 0x40000);

  writeU32LE(out, 0xe000, 1);
  writeU32LE(out, 0xe000 + 24, 2);
  writeU32LE(out, 0xf000, 0);

  // Bare 1-segment app @ 0x10000 (segment len 512 -> fwEnd = 592)
  const app = out.subarray(0x10000);
  app.fill(0x00, 0, 592);
  app[0] = 0xe9;
  app[1] = 1;
  app[2] = 0x02;
  app[3] = 0x20;
  app[23] = 0; // disable image SHA256 rewrite
  writeU32LE(app, 28, 512);

  let c = 64;
  const verBytes = enc.encode(`\0${release}\0cafe12\0`);
  app.set(verBytes, c);
  c += verBytes.length;
  app.set([0xbe, 0xef, 0xca, 0xfe], c);
  c += 4;
  const tBytes = enc.encode(`${targetMarker}\0`);
  app.set(tBytes, c);
  c += tBytes.length;
  app.set([0xbe, 0xef, 0x53, 0x52], c);
  app.set(enc.encode(`${ELRS_BRIDGE_MARKER_ASCII}\0`), c + 4);

  return out;
}

/** Builds a valid 8 KB synthetic SlapRF Link TX Backpack `.bin` (`ESP8285` or `ESP32-C3`). */
export function buildMockBackpackFirmwareBin(kind: EmulatedBackpackMcuKind): Uint8Array {
  const len = kind === "esp32c3" ? 0x10200 : 4608;
  const bin = new Uint8Array(len).fill(0xa5);
  bin[0] = 0xe9;
  bin[1] = 1;
  bin[2] = kind === "esp8285" ? 0x03 : 0x02;
  bin[3] = 0x20;
  bin[23] = 0;
  if (kind === "esp32c3") {
    bin[0x10000] = 0xe9;
  }
  return bin;
}

/** Extracts the 512-byte JSON configuration tail written after the backpack firmware image in flash. */
export function readFlashedBackpackTailJson(
  backpackFlash: Uint8Array,
  baseBackpackLen: number
): Record<string, unknown> | null {
  const aligned = (baseBackpackLen + 3) & ~3;
  if (aligned + 16 > backpackFlash.length) return null;
  const slice = backpackFlash.subarray(aligned, Math.min(backpackFlash.length, aligned + 512));
  if (slice[0] === 0xff) return null;
  const nul = slice.indexOf(0);
  const text = new TextDecoder().decode(nul >= 0 ? slice.subarray(0, nul) : slice).trim();
  if (!text.startsWith("{")) return null;
  return JSON.parse(text) as Record<string, unknown>;
}

type MainTxPowerState = "powered_off" | "rom_bootloader" | "elrs_app" | "backpack_passthrough";

/**
 * Complete EdgeTX Radio USB VCP + Internal ExpressLRS TX + TX Backpack hardware emulator.
 */
export class EmulatedEdgeTxRadio {
  readonly cfg: EmulatedRadioHardwareConfig;
  readonly mainBootMcu: EmulatedEspBootloaderMcu;
  readonly backpackBootMcu: EmulatedEspBootloaderMcu;
  readonly initialNvsSnapshot: Uint8Array;

  virtualClockMs = 0;
  edgeTxMode: "cli" | "passthrough" = "cli";
  passthroughUartBaud = 115200;
  passthroughLockedBaud: number | null = null;
  hostBaud = 115200;
  dtrAsserted = false;
  breakAsserted = false;

  rfmodPowered = true;
  bootPinHigh = false; // `bootpin 1` = pulls ESP32 GPIO0 LOW
  mainTxState: MainTxPowerState = "elrs_app";
  crsfHandsetBaud = 400000;
  crsfUartInverted = false;
  activeBackpackPassthroughBaud = DEFAULT_ELRS_BACKPACK_BAUD;
  backpackRomAutobaudPoisoned = false;
  private backpackResetFlushDoneAtMs = -1;
  private pendingBackpackBannerSent = false;
  private autobaud55BytesAt115200 = 0;
  private autobaud55CompletedAtMs = -1;
  private last460kNoiseOnCrsfAtMs = -10000;

  readonly cliCommandHistory: string[] = [];
  readonly openedBaudHistory: number[] = [];
  sblpTriggerCount = 0;
  bootpinBackpackTriggerCount = 0;
  droppedOversizedPassthroughBursts = 0;

  private cliLineBuf = "";
  private pendingBreakCliExitAtMs: number | null = null;
  private pendingCliRxDuringDeinit = "";
  private crsfRxTail = new Uint8Array(0);
  private portOpen = false;
  private rxController: ReadableStreamDefaultController<Uint8Array> | null = null;
  private currentReadable: ReadableStream<Uint8Array> | null = null;
  private currentWritable: WritableStream<Uint8Array> | null = null;
  readonly port: WebSerialPort;

  constructor(cfg: EmulatedRadioHardwareConfig) {
    this.cfg = cfg;
    this.mainBootMcu = new EmulatedEspBootloaderMcu({
      kind: cfg.mainMcu,
      flashSize: 4 * 1024 * 1024,
      efuseMac: cfg.efuseMac,
      onTxBytes: (bytes) => {
        if (this.edgeTxMode === "passthrough" && this.mainTxState === "rom_bootloader") {
          if (this.passthroughUartBaud === this.mainBootMcu.uartBaud) {
            this.enqueueUsbRx(bytes);
          }
        }
      },
      onRtcHardwareReset: () => {
        // Full RTC_WDT reset re-samples GPIO0 (`bootPinHigh`)
        this.bootMainTxFromReset(true);
      },
    });

    const { nvsSnapshot } = populateSyntheticMainTxFlash(this.mainBootMcu.flash, cfg);
    this.initialNvsSnapshot = nvsSnapshot;

    this.backpackBootMcu = new EmulatedEspBootloaderMcu({
      kind: cfg.backpackMcu,
      flashSize: 2 * 1024 * 1024,
      onTxBytes: (bytes) => {
        if (this.edgeTxMode === "passthrough" && this.mainTxState === "backpack_passthrough") {
          if (this.backpackRomAutobaudPoisoned) {
            // Reproduces live Boxer / Jumper T15 #10 bit-7-shifted SLIP response (`c0 81 80 82 ... 81 85 c0`)
            // when an STM32 UART baud-switch glitch happened AFTER `t = 252 ms` and poisoned ESP8285 ROM autobaud!
            this.enqueueUsbRx(
              new Uint8Array([0xc0, 0x81, 0x80, 0x82, 0x80, 0x80, 0x80, 0x80, 0x80, 0x81, 0x85, 0xc0])
            );
            return;
          }
          if (
            this.passthroughUartBaud === this.activeBackpackPassthroughBaud &&
            this.backpackBootMcu.uartBaud === this.activeBackpackPassthroughBaud
          ) {
            this.enqueueUsbRx(bytes);
          }
        }
      },
    });

    const self = this;
    this.port = {
      getInfo() {
        return { usbVendorId: 0x0483, usbProductId: 0x5740 };
      },
      async open(opts: { baudRate: number; bufferSize?: number }) {
        if (self.portOpen) {
          throw new Error("InvalidStateError: SerialPort is already open.");
        }
        self.portOpen = true;
        self.hostBaud = opts.baudRate;
        self.openedBaudHistory.push(opts.baudRate);

        // EdgeTX `while (usbPlugged())` updates `drv->setBaudrate(ctx, cliGetBaudRate())` unless quirked
        if (self.edgeTxMode === "passthrough") {
          self.applyDynamicPassthroughBaud(opts.baudRate);
        }

        self.currentReadable = new ReadableStream<Uint8Array>({
          start(controller) {
            self.rxController = controller;
          },
          cancel() {
            self.rxController = null;
          },
        });
        self.currentWritable = new WritableStream<Uint8Array>({
          async write(chunk) {
            await self.handleHostUsbTx(new Uint8Array(chunk));
          },
        });
      },
      async close() {
        self.portOpen = false;
        if (self.rxController) {
          try {
            self.rxController.close();
          } catch {
            // Ignore already-closed stream
          }
          self.rxController = null;
        }
        self.currentReadable = null;
        self.currentWritable = null;
      },
      async setSignals(sig: { dataTerminalReady?: boolean; requestToSend?: boolean; break?: boolean }) {
        if (typeof sig.dataTerminalReady === "boolean") {
          self.dtrAsserted = sig.dataTerminalReady;
        }
        if (sig.break === true) {
          self.breakAsserted = true;
          // EdgeTX 2.11+ detects `usbSerialBreakCount() != breaks` on `break: true`, exits its loop, and
          // blocks inside `spModuleDeInit()` (`delay_ms(200)`) + `pulsesStart()` + `xTaskResumeAll()` (~380 ms
          // total while `cliTask` is suspended!). EdgeTX 2.8–2.10 ignores USB Break completely.
          if (
            self.edgeTxMode === "passthrough" &&
            self.cfg.edgeTxVersion === "2.11" &&
            self.pendingBreakCliExitAtMs === null
          ) {
            self.pendingBreakCliExitAtMs = self.virtualClockMs + 380;
            self.pendingCliRxDuringDeinit = "";
          }
        } else if (sig.break === false && self.breakAsserted) {
          self.breakAsserted = false;
        }
      },
      get readable() {
        return self.currentReadable;
      },
      get writable() {
        return self.currentWritable;
      },
    };
  }

  /** Advances virtual clock whenever the flasher awaits `setTimeout` / `sleep(ms)`. */
  advanceClock(ms: number): void {
    if (ms <= 0) return;
    this.virtualClockMs += ms;

    // Complete EdgeTX 2.11+ `spModuleDeInit() + pulsesStart() + xTaskResumeAll()` after ~380 ms
    if (this.pendingBreakCliExitAtMs !== null && this.virtualClockMs >= this.pendingBreakCliExitAtMs) {
      this.pendingBreakCliExitAtMs = null;
      this.edgeTxMode = "cli";
      this.passthroughLockedBaud = null;
      this.cliLineBuf = "";
      // `spModuleDeInit()` powered module off for 200ms, then `pulsesStart()` powered it back on in CRSF mode
      this.rfmodPowered = true;
      this.bootPinHigh = false;
      this.bootMainTxFromReset(false);
      this.enqueueUsbRx(new TextEncoder().encode("\r\n> "));
      const queued = this.pendingCliRxDuringDeinit;
      this.pendingCliRxDuringDeinit = "";
      if (queued.length > 0) {
        void this.handleHostUsbTx(new TextEncoder().encode(queued));
      }
    }

    // Simulate ExpressLRS `CRSFHandset::UARTwdt()` (250 ms period):
    // Tick 1 (250..499 ms after 64x 0x55) sets `115200` uninverted (`state = MEASURED`),
    // Tick 2 (500..999 ms with no CRSF packet!) flips `UARTinverted = !UARTinverted` (`state = INVERTED`),
    // Tick 4 (>= 1000 ms of silence) returns cleanly to `400000` uninverted (`state = INIT`)!
    if (this.mainTxState === "elrs_app" && this.autobaud55CompletedAtMs >= 0) {
      const elapsedSince55 = this.virtualClockMs - this.autobaud55CompletedAtMs;
      if (elapsedSince55 >= 1000) {
        this.crsfHandsetBaud = 400000;
        this.crsfUartInverted = false;
        this.autobaud55BytesAt115200 = 0;
        this.autobaud55CompletedAtMs = -1;
      } else {
        if (elapsedSince55 >= 250 && this.autobaud55BytesAt115200 >= 64) {
          this.crsfHandsetBaud = 115200;
          this.crsfUartInverted = false;
          this.autobaud55BytesAt115200 = 0;
        }
        if (elapsedSince55 >= 500) {
          this.crsfUartInverted = true;
        }
      }
    }

    // Complete `startPassthrough()` 250 ms `BACKPACK_EN` reset + `uplink` flush and emit 74880 boot banner
    if (
      this.mainTxState === "backpack_passthrough" &&
      !this.pendingBackpackBannerSent &&
      this.backpackResetFlushDoneAtMs >= 0 &&
      this.virtualClockMs >= this.backpackResetFlushDoneAtMs
    ) {
      this.pendingBackpackBannerSent = true;
      if (this.edgeTxMode === "passthrough") {
        this.enqueueUsbRx(new Uint8Array([0x00, 0x72, 0x6c, 0x00, 0xfc]));
      }
    }
  }

  /** Simulates physically unplugging the USB-C cable and power-cycling the radio. */
  unplugAndRebootRadio(): void {
    this.portOpen = false;
    this.rxController = null;
    this.currentReadable = null;
    this.currentWritable = null;
    this.pendingBreakCliExitAtMs = null;
    this.pendingCliRxDuringDeinit = "";
    this.edgeTxMode = "cli";
    this.passthroughLockedBaud = null;
    this.cliLineBuf = "";
    this.bootPinHigh = false;
    this.rfmodPowered = true;
    this.bootMainTxFromReset(false);
  }

  /** Checks whether the currently installed Main TX flash contains SlapRF's `SLAPRF_CRSF_0XCE_V1` bridge. */
  mainTxFlashHasSlaprfBridge(): boolean {
    // Check active OTA slot (note: `buildUnifiedElrsTxWriteFlashOptions` writes boot_app0 -> ota_0 @ 0x10000)
    const seq0 = readU32LE(this.mainBootMcu.flash, 0xe000);
    const seq1 = readU32LE(this.mainBootMcu.flash, 0xf000);
    const state1 = readU32LE(this.mainBootMcu.flash, 0xf000 + 24);
    const activeAddr = seq1 !== 0xffffffff && state1 === 2 && seq1 > seq0 ? 0x150000 : 0x10000;
    const appSlice = this.mainBootMcu.flash.subarray(activeAddr, activeAddr + 0x10000);
    return bytesContainAscii(appSlice, ELRS_BRIDGE_MARKER_ASCII);
  }

  private applyDynamicPassthroughBaud(requestedBaud: number): void {
    if (this.cfg.ignore400kPassthroughBaud && requestedBaud === 400000) {
      return;
    }
    const prevBaud = this.passthroughUartBaud;
    this.passthroughUartBaud = requestedBaud;

    // STM32 `stm32_usart_set_baudrate` changes `OVER8`/`BRR` while `USART1` is enabled: if `startPassthrough()`
    // has ALREADY passed its `t = 252 ms` `uplink->readBytes()` flush (`virtualClockMs >= backpackResetFlushDoneAtMs`)
    // and the ESP8285 ROM bootloader has not synced yet, changing baud mid-passthrough glitches TX and poisons
    // the virgin ESP8285 ROM autobaud detector!
    if (
      prevBaud !== requestedBaud &&
      this.mainTxState === "backpack_passthrough" &&
      this.cfg.backpackMcu === "esp8285" &&
      !this.backpackBootMcu.isStub &&
      this.backpackResetFlushDoneAtMs >= 0 &&
      this.virtualClockMs >= this.backpackResetFlushDoneAtMs
    ) {
      this.backpackRomAutobaudPoisoned = true;
    }
  }

  private enqueueUsbRx(bytes: Uint8Array): void {
    if (!this.portOpen || !this.rxController || bytes.length === 0) return;
    // EdgeTX STM32 VCP requires DTR asserted by the host
    if (!this.dtrAsserted) return;
    try {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      this.rxController.enqueue(copy);
    } catch {
      // Stream closed
    }
  }

  private bootMainTxFromReset(emitRomBanner: boolean): void {
    this.crsfRxTail = new Uint8Array(0);
    this.autobaud55BytesAt115200 = 0;
    this.autobaud55CompletedAtMs = -1;
    if (!this.rfmodPowered) {
      this.mainTxState = "powered_off";
      return;
    }
    if (this.bootPinHigh) {
      this.mainTxState = "rom_bootloader";
      this.mainBootMcu.enterRomBootloader(115200);
      if (emitRomBanner && this.edgeTxMode === "passthrough") {
        this.enqueueUsbRx(
          new TextEncoder().encode(
            "\r\nets Jul 29 2019 12:21:46\r\nrst:0x1 (POWERON_RESET),boot:0x1 (DOWNLOAD_BOOT(UART0/UART1/SDIO_REI_REO_V2))\r\nwaiting for download\r\n"
          )
        );
      }
    } else {
      this.mainTxState = "elrs_app";
      this.crsfHandsetBaud = 400000;
      this.crsfUartInverted = false;
      this.backpackRomAutobaudPoisoned = false;
      this.backpackResetFlushDoneAtMs = -1;
      this.pendingBackpackBannerSent = false;
      if (emitRomBanner && this.edgeTxMode === "passthrough") {
        // Real ESP32 outputs its 115200 ROM SPI_FAST_FLASH_BOOT banner right after RTC_WDT reset!
        this.enqueueUsbRx(
          new TextEncoder().encode(
            "\xf8\x00ets Jul 29 2019 12:21:46\r\nrst:0x10 (RTCWDT_RTC_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\r\n"
          )
        );
      }
    }
  }

  /** Reads `PASSTHROUGH_BAUD` from the Main TX's currently installed flash `UnifiedConfiguration` `layout` tail. */
  readInstalledMainTxPassthroughBaud(): number {
    const seq0 = readU32LE(this.mainBootMcu.flash, 0xe000);
    const seq1 = readU32LE(this.mainBootMcu.flash, 0xf000);
    const state1 = readU32LE(this.mainBootMcu.flash, 0xf000 + 24);
    const activeAddr = seq1 !== 0xffffffff && state1 === 2 && seq1 > seq0 ? 0x150000 : 0x10000;
    try {
      const appSlice = this.mainBootMcu.flash.subarray(activeAddr, Math.min(this.mainBootMcu.flash.length, activeAddr + 0x140000));
      const fwEnd = findEsp32UnifiedFirmwareEnd(appSlice);
      const tailSlice = appSlice.subarray(fwEnd, Math.min(appSlice.length, fwEnd + 2704));
      return extractInstalledPassthroughBaud(tailSlice) ?? DEFAULT_ELRS_BACKPACK_BAUD;
    } catch {
      return DEFAULT_ELRS_BACKPACK_BAUD;
    }
  }

  private enterBackpackBootloaderPassthrough(): void {
    this.mainTxState = "backpack_passthrough";
    this.backpackRomAutobaudPoisoned = false;
    this.activeBackpackPassthroughBaud = this.readInstalledMainTxPassthroughBaud();
    this.backpackBootMcu.enterRomBootloader(this.activeBackpackPassthroughBaud);
    if (this.edgeTxMode === "passthrough") {
      // `startPassthrough()` holds `BACKPACK_BOOT` + pulses `BACKPACK_EN` for `100+100+50 = 252 ms`, then flushes `uplink`!
      this.backpackResetFlushDoneAtMs = this.virtualClockMs + 252;
      this.pendingBackpackBannerSent = false;
    } else {
      // Triggered via EdgeTX CLI `bootpin` (`waitMs: 400 + 300 + 650 >> 252 ms`) before `serialpassthrough rfmod 0 <baud>`
      this.backpackResetFlushDoneAtMs = this.virtualClockMs;
      this.pendingBackpackBannerSent = true;
    }
  }

  private async handleHostUsbTx(chunk: Uint8Array): Promise<void> {
    if (this.pendingBreakCliExitAtMs !== null) {
      // EdgeTX 2.11+ restored `cliReceiveCallBack = backupCB` before `spModuleDeInit()`, so bytes sent
      // during `delay_ms(200) + pulsesStart()` queue in `cliRxBuffer` until `xTaskResumeAll()` runs!
      this.pendingCliRxDuringDeinit += new TextDecoder().decode(chunk);
      return;
    }
    if (this.edgeTxMode === "cli") {
      const text = new TextDecoder().decode(chunk);
      for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (ch === "\r") continue;
        if (ch === "\n") {
          const line = this.cliLineBuf.trim();
          this.cliLineBuf = "";
          this.executeEdgeTxCliLine(line);
          // If the command entered `serialpassthrough`, any remaining bytes in `chunk` go to UART!
          if ((this.edgeTxMode as "cli" | "passthrough") === "passthrough" && i + 1 < text.length) {
            const rem = new TextEncoder().encode(text.slice(i + 1));
            await this.forwardPassthroughBytes(rem);
            return;
          }
        } else {
          this.cliLineBuf += ch;
        }
      }
      return;
    }

    await this.forwardPassthroughBytes(chunk);
  }

  private executeEdgeTxCliLine(line: string): void {
    const enc = new TextEncoder();
    if (line.length === 0) {
      this.enqueueUsbRx(enc.encode("\r\n> "));
      return;
    }
    this.cliCommandHistory.push(line);
    const lower = line.toLowerCase();

    if (lower === "set pulses 0") {
      this.enqueueUsbRx(enc.encode("set: pulses 0\r\n> "));
      return;
    }
    if (lower === "set rfmod 0 power off") {
      this.rfmodPowered = false;
      this.mainTxState = "powered_off";
      this.enqueueUsbRx(enc.encode("set: rfmod 0 power off\r\n> "));
      return;
    }
    if (lower === "set rfmod 0 power on") {
      this.rfmodPowered = true;
      this.bootMainTxFromReset(false);
      this.enqueueUsbRx(enc.encode("set: rfmod 0 power on\r\n> "));
      return;
    }
    if (lower === "set rfmod 0 bootpin 1") {
      if (this.cfg.edgeTxVersion === "no_bootpin") {
        this.enqueueUsbRx(enc.encode("set: invalid module or has no bootcmd pin\r\n> "));
        return;
      }
      this.bootPinHigh = true;
      // ExpressLRS `checkBackpackUpdate()`: pulling GPIO0 low while ELRS TX firmware is running triggers `startPassthrough()`!
      if (this.rfmodPowered && this.mainTxState === "elrs_app") {
        this.bootpinBackpackTriggerCount++;
        this.enterBackpackBootloaderPassthrough();
      }
      this.enqueueUsbRx(enc.encode("set: bootcmd set\r\n> "));
      return;
    }
    if (lower === "set rfmod 0 bootpin 0") {
      this.bootPinHigh = false;
      this.enqueueUsbRx(enc.encode("set: bootcmd reset\r\n> "));
      return;
    }
    const spMatch = /^serialpassthrough\s+rfmod\s+0(?:\s+(\d+))?$/i.exec(line);
    if (spMatch) {
      const explicitBaud = spMatch[1] ? parseInt(spMatch[1], 10) : this.hostBaud;
      this.passthroughUartBaud = explicitBaud || this.hostBaud || 115200;
      this.passthroughLockedBaud = null;
      this.enqueueUsbRx(enc.encode(`serialpassthrough rfmod 0 ${this.passthroughUartBaud}\r\n`));
      this.edgeTxMode = "passthrough";
      return;
    }

    this.enqueueUsbRx(enc.encode(`Invalid command "${line}"\r\n> `));
  }

  private async forwardPassthroughBytes(chunk: Uint8Array): Promise<void> {
    const maxBurst = this.cfg.maxPassthroughBurstBytes ?? 4096;
    if (chunk.length > maxBurst) {
      // Simulate STM32 VCP / UART ring buffer overflow dropping tail bytes on oversized (> 4 KB) bursts!
      this.droppedOversizedPassthroughBursts++;
      chunk = chunk.subarray(0, maxBurst);
    }

    if (!this.rfmodPowered || this.mainTxState === "powered_off") {
      return;
    }

    if (this.mainTxState === "rom_bootloader") {
      await this.mainBootMcu.receiveUartBytes(chunk, this.passthroughUartBaud);
      return;
    }

    if (this.mainTxState === "backpack_passthrough") {
      await this.backpackBootMcu.receiveUartBytes(chunk, this.passthroughUartBaud);
      return;
    }

    // `mainTxState === "elrs_app"`: running Main ExpressLRS TX `CRSFHandset`
    if (this.passthroughUartBaud === 460800 && chunk.some((b) => b === 0xc0)) {
      this.last460kNoiseOnCrsfAtMs = this.virtualClockMs;
      this.autobaud55BytesAt115200 = 0;
      return;
    }

    // ESP32 `UART_AUTOBAUD_REG(0)` training at 115200 (`0x55` edge run) after >= 1000 ms settle from 460k noise
    if (
      this.passthroughUartBaud === 115200 &&
      this.crsfHandsetBaud !== 115200 &&
      this.virtualClockMs - this.last460kNoiseOnCrsfAtMs >= 1000
    ) {
      let count55 = 0;
      for (let i = 0; i < chunk.length; i++) {
        if (chunk[i] === 0x55) count55++;
      }
      if (count55 > 0) {
        this.autobaud55BytesAt115200 += count55;
        if (this.autobaud55BytesAt115200 >= 64) {
          this.autobaud55CompletedAtMs = this.virtualClockMs;
        }
      }
    }

    if (this.passthroughUartBaud !== this.crsfHandsetBaud || this.crsfUartInverted) {
      return;
    }

    // Match CRC-verified 10-byte `SLAPRF_SBLP_CRSF_FRAME` (`0xEE 0x08 0x2D 0xCE 0xEA "SBLP" 0xAD`)
    const combined = new Uint8Array(this.crsfRxTail.length + chunk.length);
    combined.set(this.crsfRxTail, 0);
    combined.set(chunk, this.crsfRxTail.length);

    for (let i = 0; i <= combined.length - SLAPRF_SBLP_CRSF_FRAME.length; i++) {
      let match = true;
      for (let j = 0; j < SLAPRF_SBLP_CRSF_FRAME.length; j++) {
        if (combined[i + j] !== SLAPRF_SBLP_CRSF_FRAME[j]) {
          match = false;
          break;
        }
      }
      if (match) {
        // Only patched SlapRF-bridged Main TX firmware recognizes `0xCE` `"SBLP"`!
        if (!this.cfg.disableInPassthroughSblp && this.mainTxFlashHasSlaprfBridge()) {
          this.sblpTriggerCount++;
          this.enterBackpackBootloaderPassthrough();
        }
        this.crsfRxTail = new Uint8Array(0);
        return;
      }
    }

    this.crsfRxTail = combined.slice(-16);
  }
}

/**
 * Installs temporary `navigator.serial`, `window.fetch`, and fast-forwarded `window.setTimeout`
 * wired to an `EmulatedEdgeTxRadio` for deterministic end-to-end flasher execution in < 50 ms.
 */
export async function withEmulatedRadioEnvironment<T>(
  radio: EmulatedEdgeTxRadio,
  catalogRadios: Record<string, ElrsTxRadioTarget>,
  run: (ctx: {
    baseBackpackBins: Record<EmulatedBackpackMcuKind, Uint8Array>;
    bridgeBundles: Map<string, Uint8Array>;
  }) => Promise<T>
): Promise<T> {
  const hadOwnSerial = Object.prototype.hasOwnProperty.call(navigator, "serial");
  const ownSerialDesc = Object.getOwnPropertyDescriptor(navigator, "serial");
  const origFetch = window.fetch;
  const origSetTimeout = window.setTimeout;

  const baseBackpackBins: Record<EmulatedBackpackMcuKind, Uint8Array> = {
    esp8285: buildMockBackpackFirmwareBin("esp8285"),
    esp32c3: buildMockBackpackFirmwareBin("esp32c3"),
  };
  const bridgeBundles = new Map<string, Uint8Array>();

  const disconnectListeners = new Set<(ev: Event) => void>();
  Object.defineProperty(navigator, "serial", {
    configurable: true,
    value: {
      async getPorts() {
        return [radio.port];
      },
      async requestPort() {
        return radio.port;
      },
      addEventListener(type: string, cb: (ev: Event) => void) {
        if (type === "disconnect") disconnectListeners.add(cb);
      },
      removeEventListener(type: string, cb: (ev: Event) => void) {
        if (type === "disconnect") disconnectListeners.delete(cb);
      },
      dispatchDisconnect() {
        const ev = { target: radio.port } as unknown as Event;
        for (const cb of disconnectListeners) cb(ev);
      },
    },
  });

  window.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input.toString();
    if (url.includes("slaprf-elrs-tx-targets.json")) {
      return new Response(
        JSON.stringify({
          schemaVersion: 1,
          marker: ELRS_BRIDGE_MARKER_ASCII,
          releases: { "3": "3.6.4", "4": "4.1.0" },
          radios: catalogRadios,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    const bridgeMatch = /slaprf-elrs-tx-(\d+\.\d+\.\d+)-(esp32-2400|esp32-lr1121|esp32s3-2400)\.bin/.exec(url);
    if (bridgeMatch) {
      const rel = bridgeMatch[1];
      const slug = bridgeMatch[2] as ElrsTxSlug;
      const key = `${rel}-${slug}`;
      let bin = bridgeBundles.get(key);
      if (!bin) {
        bin = buildMockElrsTxBridgeBundle(rel, slug);
        bridgeBundles.set(key, bin);
      }
      const copy = new Uint8Array(bin.byteLength);
      copy.set(bin);
      return new Response(copy, { status: 200 });
    }
    if (url.includes("slaprf-radio-link-backpack-c3.bin")) {
      const copy = new Uint8Array(baseBackpackBins.esp32c3.byteLength);
      copy.set(baseBackpackBins.esp32c3);
      return new Response(copy, { status: 200 });
    }
    if (url.includes("slaprf-radio-link-backpack-esp8285.bin")) {
      const copy = new Uint8Array(baseBackpackBins.esp8285.byteLength);
      copy.set(baseBackpackBins.esp8285);
      return new Response(copy, { status: 200 });
    }
    return origFetch(input);
  }) as typeof window.fetch;

  // Fast-forward sleep/delays >= 25 ms while advancing the radio's virtual clock deterministically,
  // and step Date.now() on esptool-js's 1 ms `read()` timeout polls after giving stream microtasks
  // several macrotask turns so simulated timeouts finish in milliseconds instead of 20+ seconds.
  const origDateNow = Date.now.bind(Date);
  let dateOffsetMs = 0;
  let shortPollStreak = 0;
  Date.now = () => origDateNow() + dateOffsetMs;
  window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
    const ms = typeof timeout === "number" ? timeout : 0;
    if (typeof handler === "function" && ms >= 25) {
      shortPollStreak = 0;
      dateOffsetMs += ms;
      radio.advanceClock(ms);
      return origSetTimeout(() => (handler as (...a: unknown[]) => void)(...args), 0);
    }
    if (typeof handler === "function" && ms > 0 && ms <= 5) {
      shortPollStreak++;
      if (shortPollStreak > 3) {
        dateOffsetMs += 25;
      }
      return origSetTimeout(() => (handler as (...a: unknown[]) => void)(...args), 0);
    }
    shortPollStreak = 0;
    return origSetTimeout(handler, ms, ...args);
  }) as typeof window.setTimeout;

  try {
    return await run({ baseBackpackBins, bridgeBundles });
  } finally {
    Date.now = origDateNow;
    window.setTimeout = origSetTimeout;
    window.fetch = origFetch;
    if (hadOwnSerial && ownSerialDesc) {
      Object.defineProperty(navigator, "serial", ownSerialDesc);
    } else {
      delete (navigator as unknown as { serial?: unknown }).serial;
    }
  }
}
