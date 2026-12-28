/**
 * Stateless XIAO ESP32-C5 flasher built on Espressif's official esptool-js (vendored, Apache-2.0),
 * the same library used by the ESP Web Tools / ExpressLRS / Widscan58 web flashers.
 *
 * Every action (read, flash, erase) is one-shot: pick the board's WebSerial port, do the job, read the
 * board back once to verify it, and close the port. The Flasher page never keeps a connection open;
 * live timer connections belong to the SlapRF Server (Network and Debug pages).
 *
 * The browser talks to the board over WebSerial, so this behaves the same on Windows, macOS, Linux,
 * and ChromeOS, with or without a local SlapRF Server.
 */
import { md5LowerHex } from "../core/elrs_uid";
import { esc } from "../core/format";
import { ESPLoader, Transport } from "../vendor/esptool-js/esptool.js";
import { capabilitiesSnapshot, resolveBackendUrl, resolveBackendWsUrl } from "./capabilities";
import {
  FlashProgress,
  PoeBoardId,
  PoeBridgeChip,
  ProgressCallback,
  TimerBoard,
  TimerReadout,
  buildOrPatchFirmwareBin,
  fetchPoeBridgeFirmwareBin,
  generateFingerprint,
  getTimerBoardSpec,
  parseSlaprfConfigBlock,
  parseStatusSnapshot,
  registerFlashCanceler,
  withFingerprint,
} from "./esp_flasher";
import {
  createBackendPortHandle,
  isBackendSerialPort,
  isSimulatedUsbMode,
  isStandaloneWebSerialMode,
  pickUsbPort,
} from "./sim_serial_port";
import { usbPool } from "./timer_console";

const ESPRESSIF_USB_VID = 0x303a;
const ESPRESSIF_USB_JTAG_PID = 0x1001;
const WCH_USB_VID = 0x1a86;
const WCH_CH343_PID = 0x55d3;
const ESP_IMAGE_MAGIC = 0xe9;

function isWchSerialPort(port: WebSerialPort): boolean {
  return port.getInfo().usbVendorId === WCH_USB_VID;
}

function appConsoleBaudForPort(port: WebSerialPort): number {
  return isWchSerialPort(port) ? 921600 : 115200;
}

interface WebSerialPortInfo {
  usbVendorId?: number;
  usbProductId?: number;
}

export interface WebSerialPort {
  getInfo(): WebSerialPortInfo;
  open(options: { baudRate: number; bufferSize?: number }): Promise<void>;
  close(): Promise<void>;
  setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean; break?: boolean }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

interface WebSerialApi {
  getPorts(): Promise<WebSerialPort[]>;
  requestPort(options?: { filters?: Array<{ usbVendorId?: number; usbProductId?: number }> }): Promise<WebSerialPort>;
}

function webSerial(): WebSerialApi | null {
  if (typeof navigator === "undefined") return null;
  const s = (navigator as unknown as { serial?: WebSerialApi }).serial;
  return s ?? null;
}

/** True when this browser exposes native W3C WebSerial (`navigator.serial`). */
export function hasBrowserWebSerial(): boolean {
  return webSerial() !== null;
}

/** True when esptool-js can talk to real USB boards (via browser WebSerial OR native Go/Android USB server). */
export function canFlashWithEsptool(): boolean {
  return webSerial() !== null || capabilitiesSnapshot().portable;
}

/** True when the Flasher page talks to real boards with esptool-js (not Simulator mode). */
export function flasherUsesWebSerial(): boolean {
  return !isSimulatedUsbMode() && canFlashWithEsptool();
}

/** Shown when running standalone in a browser without WebSerial and without a local SlapRF Server. */
export const FLASHER_NEEDS_WEBSERIAL =
  "Flashing needs the SlapRF mobile/desktop app, or Chrome, Edge, or Opera on a desktop computer.";

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** Last ~400 esptool-js log lines, kept for diagnostics (`window.__slaprfEsptool.log()`). */
const esptoolLog: string[] = [];
let activeBackendLogPipe: ((line: string) => void) | null = null;
function debugLog(line: string): void {
  const clean = line.replace(/\s+$/, "");
  if (!clean) return;
  esptoolLog.push(`${new Date().toISOString().slice(11, 23)} ${clean}`);
  if (esptoolLog.length > 400) esptoolLog.splice(0, esptoolLog.length - 400);
  if (activeBackendLogPipe) {
    activeBackendLogPipe(clean);
  }
}

/* ---- Native Go / Android USB Host WebSerial-compatible bridge -------------------------------- */

interface BackendUsbPortDescriptor {
  name: string;
  isUsb?: boolean;
  vid?: string;
  pid?: string;
  serialNumber?: string;
  product?: string;
  isEspressif?: boolean;
}

/**
 * Adapts the local SlapRF Go server's `/v1/ws/slaprf/usb-raw` byte pipe (Android USB Host API or OS serial)
 * to the standard `WebSerialPort` interface expected by Espressif's `esptool-js`.
 */
export class BackendRawWebSerialPort implements WebSerialPort {
  public portName: string;
  public readable: ReadableStream<Uint8Array> | null = null;
  public writable: WritableStream<Uint8Array> | null = null;
  public setBaudRate?: (baudRate: number) => Promise<void>;

  private vid: number;
  private pid: number;
  private dtr = false;
  private rts = false;
  private ws: WebSocket | null = null;
  private nextCtrlId = 1;
  private pendingAcks = new Map<number, { resolve: () => void; reject: (err: Error) => void }>();

  constructor(desc: BackendUsbPortDescriptor) {
    this.portName = desc.name;
    const parsedVid = desc.vid ? Number.parseInt(desc.vid, 16) : 0;
    const parsedPid = desc.pid ? Number.parseInt(desc.pid, 16) : 0;
    this.vid = Number.isFinite(parsedVid) && parsedVid > 0 ? parsedVid : desc.isEspressif !== false ? ESPRESSIF_USB_VID : 0;
    this.pid =
      Number.isFinite(parsedPid) && parsedPid > 0
        ? parsedPid
        : this.vid === ESPRESSIF_USB_VID
          ? ESPRESSIF_USB_JTAG_PID
          : 0;
  }

  public getInfo(): WebSerialPortInfo {
    return {
      usbVendorId: this.vid || undefined,
      usbProductId: this.pid || undefined,
    };
  }

  public async open(options: { baudRate: number; bufferSize?: number }): Promise<void> {
    if (this.ws) {
      throw new Error("Serial port is already open.");
    }
    const baud = options?.baudRate > 0 ? options.baudRate : 115200;
    const wsUrl = resolveBackendWsUrl(
      `/v1/ws/slaprf/usb-raw?port=${encodeURIComponent(this.portName)}&baud=${encodeURIComponent(String(baud))}`
    );

    await new Promise<void>((resolveOpen, rejectOpen) => {
      let opened = false;
      let streamCtrl: ReadableStreamDefaultController<Uint8Array> | null = null;
      let streamClosed = false;

      const closeReadableCleanly = () => {
        if (streamClosed || !streamCtrl) return;
        streamClosed = true;
        try {
          streamCtrl.close();
        } catch {
          // already closed/canceled
        }
      };

      const failAllPending = (reason: string) => {
        const err = new Error(reason);
        for (const [, waiter] of this.pendingAcks) {
          waiter.reject(err);
        }
        this.pendingAcks.clear();
      };

      const sock = new WebSocket(wsUrl);
      sock.binaryType = "arraybuffer";
      this.ws = sock;

      sock.onmessage = (ev: MessageEvent) => {
        if (ev.data instanceof ArrayBuffer) {
          if (!streamClosed && streamCtrl && ev.data.byteLength > 0) {
            try {
              streamCtrl.enqueue(new Uint8Array(ev.data));
            } catch {
              // reader may have been canceled before close()
            }
          }
          return;
        }
        if (typeof ev.data !== "string") return;
        let msg: {
          type?: string;
          ok?: boolean;
          id?: number;
          error?: string;
          portName?: string;
          vid?: number;
          pid?: number;
          canSetBaud?: boolean;
        };
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }

        if (msg.type === "open") {
          if (!msg.ok) {
            this.ws = null;
            try {
              sock.close();
            } catch {
              // ignore
            }
            rejectOpen(new Error(msg.error || "Failed to open USB serial port."));
            return;
          }
          if (msg.portName) this.portName = msg.portName;
          if (typeof msg.vid === "number" && msg.vid > 0) this.vid = msg.vid;
          if (typeof msg.pid === "number" && msg.pid > 0) this.pid = msg.pid;
          this.setBaudRate = msg.canSetBaud
            ? async (nextBaud: number) => {
                if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                  throw new Error("Serial port is not open.");
                }
                await this.sendControl({ type: "baud", baud: nextBaud }, 2500);
              }
            : undefined;

          this.dtr = false;
          this.rts = false;
          this.readable = new ReadableStream<Uint8Array>({
            start(controller) {
              streamCtrl = controller;
            },
            cancel() {
              streamClosed = true;
              streamCtrl = null;
            },
          });
          this.writable = new WritableStream<Uint8Array>({
            write: async (chunk) => {
              if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                throw new Error("Serial data stream stopped: USB port closed.");
              }
              this.ws.send(chunk);
              const deadline = Date.now() + 8000;
              while (
                this.ws &&
                this.ws.readyState === WebSocket.OPEN &&
                this.ws.bufferedAmount > 32768 &&
                Date.now() < deadline
              ) {
                await sleep(4);
              }
            },
          });
          opened = true;
          activeBackendLogPipe = (line: string) => {
            if (this.ws === sock && sock.readyState === WebSocket.OPEN) {
              try {
                sock.send(JSON.stringify({ type: "log", id: 0, line }));
              } catch {
                // ignore diagnostic log pipe failures
              }
            }
          };
          resolveOpen();
          return;
        }

        if (msg.type === "ack" && typeof msg.id === "number") {
          const waiter = this.pendingAcks.get(msg.id);
          if (waiter) {
            this.pendingAcks.delete(msg.id);
            if (msg.ok === false) {
              waiter.reject(new Error(msg.error || "USB control command failed."));
            } else {
              waiter.resolve();
            }
          }
          return;
        }

        if (msg.type === "closed" || msg.type === "error") {
          closeReadableCleanly();
          failAllPending(msg.error || "USB port closed.");
        }
      };

      sock.onerror = () => {
        if (!opened) {
          this.ws = null;
          rejectOpen(new Error("Could not connect to USB bridge on SlapRF Server."));
        }
      };

      sock.onclose = () => {
        closeReadableCleanly();
        failAllPending("USB connection closed.");
        if (this.ws === sock) {
          this.ws = null;
        }
        if (!opened) {
          rejectOpen(new Error("USB connection closed before opening."));
        }
      };
    });
  }

  public async setSignals(signals: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (typeof signals.dataTerminalReady === "boolean") {
      this.dtr = signals.dataTerminalReady;
    }
    if (typeof signals.requestToSend === "boolean") {
      this.rts = signals.requestToSend;
    }
    await this.sendControl({ type: "signals", dtr: this.dtr, rts: this.rts }, 2500);
  }

  public async close(): Promise<void> {
    const sock = this.ws;
    this.ws = null;
    this.readable = null;
    this.writable = null;
    this.setBaudRate = undefined;
    activeBackendLogPipe = null;
    if (!sock) return;
    if (sock.readyState === WebSocket.OPEN) {
      await this.sendControlOnSocket(sock, { type: "close" }, 1500).catch(() => undefined);
    }
    try {
      sock.close();
    } catch {
      // ignore
    }
  }

  private sendControl(payload: Record<string, unknown>, timeoutMs: number): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.resolve();
    }
    return this.sendControlOnSocket(this.ws, payload, timeoutMs);
  }

  private sendControlOnSocket(
    sock: WebSocket,
    payload: Record<string, unknown>,
    timeoutMs: number
  ): Promise<void> {
    const id = this.nextCtrlId++;
    return new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pendingAcks.delete(id);
        resolve();
      }, timeoutMs);
      this.pendingAcks.set(id, {
        resolve: () => {
          window.clearTimeout(timer);
          resolve();
        },
        reject: (err) => {
          window.clearTimeout(timer);
          reject(err);
        },
      });
      try {
        sock.send(JSON.stringify({ ...payload, id }));
      } catch (err) {
        window.clearTimeout(timer);
        this.pendingAcks.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }
}

export function isBackendRawWebSerialPort(port: unknown): port is BackendRawWebSerialPort {
  return port instanceof BackendRawWebSerialPort;
}

async function fetchBackendUsbPorts(showAll: boolean): Promise<BackendUsbPortDescriptor[]> {
  const url = resolveBackendUrl(showAll ? "/v1/slaprf/usb/ports?all=1" : "/v1/slaprf/usb/ports");
  const resp = await fetch(url, { cache: "no-store" });
  if (!resp.ok) {
    throw new Error(`Could not list USB ports (HTTP ${resp.status}).`);
  }
  const data = (await resp.json()) as { ports?: BackendUsbPortDescriptor[] };
  return Array.isArray(data.ports) ? data.ports : [];
}

function chooseBackendUsbPortModal(ports: BackendUsbPortDescriptor[]): Promise<BackendUsbPortDescriptor> {
  return new Promise<BackendUsbPortDescriptor>((resolve, reject) => {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop is-open";
    backdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Choose USB timer port" style="max-width:440px;">
        <div class="modal-head">
          <h3>Select USB Timer</h3>
          <button type="button" class="btn btn-sm btn-ghost" data-usb-pick-close="1" aria-label="Close">✕</button>
        </div>
        <div class="modal-body" style="display:flex;flex-direction:column;gap:8px;">
          <p class="note" style="margin:0 0 4px;">Choose which connected USB device to use:</p>
          ${ports
            .map((p, idx) => {
              const title = p.product || (p.isEspressif ? "Seeed XIAO ESP32-C5" : p.name);
              const meta = [p.name, p.serialNumber ? `SN ${p.serialNumber}` : ""]
                .filter(Boolean)
                .join(" · ");
              return `
                <button
                  type="button"
                  class="btn"
                  data-usb-pick-idx="${idx}"
                  style="display:flex;flex-direction:column;align-items:flex-start;gap:2px;height:auto;padding:10px 12px;text-align:left;"
                >
                  <strong>${esc(title)}</strong>
                  <span class="note mono" style="font-size:11.5px;">${esc(meta)}</span>
                </button>`;
            })
            .join("")}
        </div>
        <div class="modal-foot">
          <button type="button" class="btn btn-sm btn-ghost" data-usb-pick-close="1">Cancel</button>
        </div>
      </div>`;

    const cleanup = () => {
      window.removeEventListener("keydown", onKeyDown, true);
      backdrop.remove();
    };
    const cancel = () => {
      cleanup();
      reject(new Error("No port selected"));
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        cancel();
      }
    };
    backdrop.addEventListener("click", (ev) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;
      if (target === backdrop || target.closest("[data-usb-pick-close]")) {
        cancel();
        return;
      }
      const btn = target.closest<HTMLElement>("[data-usb-pick-idx]");
      if (btn) {
        const idx = Number(btn.dataset.usbPickIdx);
        const chosen = ports[idx];
        if (chosen) {
          cleanup();
          resolve(chosen);
        }
      }
    });
    window.addEventListener("keydown", onKeyDown, true);
    document.body.appendChild(backdrop);
  });
}

/* ---- Port selection ------------------------------------------------------------------------- */

/**
 * Returns the XIAO ESP32-C5 serial port by always opening the device picker:
 * - On SlapRF Portable (Desktop) and the Android App (`capabilitiesSnapshot().portable`), opens the
 *   unified in-app `Select a serial port` modal (`/v1/slaprf/usb/ports` + `/v1/ws/slaprf/usb-raw`).
 * - In standalone WebSerial mode (e.g. docs flasher without a local Go server), opens the browser's
 *   WebSerial chooser (`navigator.serial.requestPort`).
 */
export async function acquireEspSerialPort(): Promise<WebSerialPort> {
  if (capabilitiesSnapshot().portable && !isStandaloneWebSerialMode()) {
    const picked = await pickUsbPort({ showAllPorts: false, transport: "usb" });
    if (isBackendSerialPort(picked)) {
      return new BackendRawWebSerialPort({
        name: picked.portName,
        product: picked.description,
        vid: picked.vid,
        pid: picked.pid,
        isEspressif: true,
      });
    }
    return picked as unknown as WebSerialPort;
  }
  const api = webSerial();
  if (!api) {
    throw new Error(FLASHER_NEEDS_WEBSERIAL);
  }
  const t0 = performance.now();
  try {
    return await api.requestPort({
      filters: [{ usbVendorId: ESPRESSIF_USB_VID }, { usbVendorId: WCH_USB_VID, usbProductId: WCH_CH343_PID }],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/user gesture/i.test(msg)) {
      throw new Error("Chrome only shows the USB port prompt right after a click. Click the button again.");
    }
    if (/No port selected|cancel/i.test(msg)) {
      // A person takes far longer than this to dismiss the prompt: Chrome refused without showing it.
      if (performance.now() - t0 < 400) {
        throw new Error(
          "Chrome blocked the USB port prompt. Open chrome://settings/content/serialPorts, allow sites to ask, make sure this site is not blocked, then try again."
        );
      }
      throw new Error("No port selected");
    }
    throw err;
  }
}

/**
 * Resolves a USB serial port non-interactively (zero modal picker) for AI/MCP-driven Flasher UI actions:
 * - In SlapRF Server mode (`capabilitiesSnapshot().portable`), queries `/v1/slaprf/usb/ports?all=1`
 *   and opens `BackendRawWebSerialPort` over `/v1/ws/slaprf/usb-raw` (zero browser user-gesture prompt).
 * - In standalone WebSerial mode, inspects already-granted `navigator.serial.getPorts()`.
 */
export async function resolveFlasherSerialPort(
  rawPortName?: string,
  allowNonEspressif = false
): Promise<{ port: WebSerialPort; portName: string }> {
  const want = (rawPortName || "").trim();
  const isAuto = !want || /^auto(:espressif)?$/i.test(want);

  if (capabilitiesSnapshot().portable && !isStandaloneWebSerialMode()) {
    const ports = await fetchBackendUsbPorts(true);
    if (!isAuto) {
      const exact = ports.find((p) => p.name.toLowerCase() === want.toLowerCase());
      const desc: BackendUsbPortDescriptor = exact ?? {
        name: want,
        isEspressif: !allowNonEspressif,
      };
      return { port: new BackendRawWebSerialPort(desc), portName: desc.name };
    }
    const espPorts = ports.filter((p) => p.isEspressif);
    if (!allowNonEspressif) {
      if (espPorts.length === 1) {
        return { port: new BackendRawWebSerialPort(espPorts[0]), portName: espPorts[0].name };
      }
      if (espPorts.length > 1) {
        throw new Error(
          `${espPorts.length} Espressif USB ports detected (${espPorts.map((p) => p.name).join(", ")}); specify portName explicitly.`
        );
      }
    }
    if (ports.length === 1) {
      return { port: new BackendRawWebSerialPort(ports[0]), portName: ports[0].name };
    }
    if (espPorts.length === 1) {
      return { port: new BackendRawWebSerialPort(espPorts[0]), portName: espPorts[0].name };
    }
    if (ports.length === 0) {
      throw new Error("No USB serial ports detected. Plug in your ESP32 board over USB-C and try again.");
    }
    throw new Error(
      `${ports.length} USB serial ports detected (${ports.map((p) => p.name).join(", ")}); specify portName explicitly.`
    );
  }

  const port = await grantedEspPort();
  return { port, portName: "webserial" };
}

/**
 * Reads running SlapRF timer identity (`SLAPRF02` + `STATUS?`) or PoE Bridge status (`STATUS?`)
 * on an already-resolved `WebSerialPort`, pausing and resuming any active Server Hub USB slot cleanly.
 */
export async function readDeviceOnSerialPort(
  port: WebSerialPort
): Promise<
  | { kind: "timer"; timer: TimerReadout }
  | { kind: "poe_bridge"; bridge: PoeBridgeReadout }
  | { kind: "unrecognized"; detail: string }
> {
  const hold = await pauseServerConnection();
  try {
    const timer = await readIdentityWithRetry(port, 2, true).catch(() => null);
    if (timer) {
      return { kind: "timer", timer };
    }
    const bridge = await readPoeBridgeStatusOverWebSerial(port, 1200).catch(() => null);
    if (bridge) {
      return { kind: "poe_bridge", bridge };
    }
    return {
      kind: "unrecognized",
      detail: "No running SlapRF timer or PoE Bridge answered on this USB port (board may be blank or running other firmware).",
    };
  } finally {
    void resumeServerConnection(hold);
  }
}

/**
 * Opens the serial port picker for an ESP32-P4 PoE Ethernet Bridge (typically CH343P `0x1A86:0x55D3`
 * or native Espressif USB `0x303A`).
 */
export async function acquirePoeBridgeSerialPort(): Promise<WebSerialPort> {
  if (capabilitiesSnapshot().portable && !isStandaloneWebSerialMode()) {
    const picked = await pickUsbPort({ showAllPorts: true, transport: "usb" });
    if (isBackendSerialPort(picked)) {
      return new BackendRawWebSerialPort({
        name: picked.portName,
        product: picked.description || "ESP32-P4 PoE Timer",
        vid: picked.vid,
        pid: picked.pid,
        isEspressif: false,
      });
    }
    return picked as unknown as WebSerialPort;
  }
  const api = webSerial();
  if (!api) {
    throw new Error(FLASHER_NEEDS_WEBSERIAL);
  }
  const t0 = performance.now();
  try {
    return await api.requestPort({
      filters: [{ usbVendorId: WCH_USB_VID }, { usbVendorId: ESPRESSIF_USB_VID }],
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/user gesture/i.test(msg)) {
      throw new Error("Chrome only shows the USB port prompt right after a click. Click the button again.");
    }
    if (/No port selected|cancel/i.test(msg)) {
      if (performance.now() - t0 < 400) {
        throw new Error(
          "Chrome blocked the USB port prompt. Open chrome://settings/content/serialPorts, allow sites to ask, make sure this site is not blocked, then try again."
        );
      }
      throw new Error("No port selected");
    }
    throw err;
  }
}

/* ---- Sharing the board with the SlapRF Server ---------------------------------------------- */

interface ServerHold {
  /** Server USB slots that were connected before the flasher action, with their port names. */
  slots: Array<{ slotIndex: number; portName: string }>;
}

/**
 * WebSerial cannot tell which COM port it opened, so the flasher releases every board the
 * SlapRF Server holds (the OS allows only one owner per port) and hands them back afterwards.
 */
async function pauseServerConnection(): Promise<ServerHold> {
  const hold: ServerHold = { slots: [] };
  let released = false;
  for (const slot of usbPool.slots) {
    const raw = slot.rawPort;
    if (!isBackendSerialPort(raw)) continue;
    if (slot.connected) hold.slots.push({ slotIndex: slot.slotIndex, portName: raw.portName });
    if (slot.connected || slot.reconnecting) {
      await slot.disconnectCleanly().catch(() => undefined);
      released = true;
    }
  }
  // Give the OS a moment to release the handles before the browser opens a port.
  if (released) await sleep(250);
  return hold;
}

/** Hands the boards back to the SlapRF Server if it held them before the flasher action. */
async function resumeServerConnection(hold: ServerHold): Promise<void> {
  if (hold.slots.length === 0 || !capabilitiesSnapshot().portable) return;
  // Let the OS finish releasing the WebSerial interface handle before the Go server re-opens it.
  await sleep(300);
  await Promise.all(
    hold.slots.map(async ({ slotIndex, portName }) => {
      const slot = usbPool.slots[slotIndex];
      if (!slot) return;
      const deadline = Date.now() + 8000;
      while (Date.now() < deadline) {
        try {
          await slot.connectWithPort(createBackendPortHandle(portName), false, 1800);
          if (slot.connected) return;
        } catch {
          // board still re-enumerating
        }
        await sleep(500);
      }
    })
  );
}

/* ---- Identity readback (running firmware) --------------------------------------------------- */

function concat(chunks: Uint8Array[], total: number): Uint8Array {
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.length;
  }
  return all;
}

function readoutFrom(bytes: Uint8Array): { readout: TimerReadout | null; complete: boolean } {
  const cfg = parseSlaprfConfigBlock(bytes);
  const status = parseStatusSnapshot(bytes);
  if (cfg && status) {
    return {
      complete: true,
      readout: {
        ...cfg,
        chip: status.chip ? `${status.chip.model} (${status.chip.rev})` : cfg.chip,
        timerLabel: status.label || cfg.timerLabel,
        firmwareVersion: status.fw || cfg.firmwareVersion,
        fingerprint: status.fp || cfg.fingerprint,
        frequenciesMHz: status.freqs?.length ? status.freqs : cfg.frequenciesMHz,
        status,
      },
    };
  }
  if (cfg) return { complete: false, readout: { ...cfg } };
  if (status) {
    return {
      complete: false,
      readout: {
        chip: status.chip ? `${status.chip.model} (${status.chip.rev})` : "Seeed XIAO ESP32-C5 (RISC-V 240 MHz)",
        role: status.role === 1 ? "hub" : "spoke",
        timerLabel: status.label || "",
        frequenciesMHz: status.freqs,
        firmwareVersion: status.fw,
        fingerprint: status.fp,
        status,
      },
    };
  }
  return { complete: false, readout: null };
}

/**
 * Asks the running SlapRF firmware for `STATUS?` and its `SLAPRF02` block over WebSerial, then closes
 * the port. Returns null when nothing usable answers (blank chip, other firmware, or bootloader).
 */
export async function readIdentityOverWebSerial(port: WebSerialPort, waitMs = 1200): Promise<TimerReadout | null> {
  const isWch = isWchSerialPort(port);
  const effectiveWaitMs = isWch ? Math.max(waitMs, 2600) : waitMs;
  const baudRate = appConsoleBaudForPort(port);
  let openErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await port.open({ baudRate, bufferSize: 16384 });
      openErr = null;
      break;
    } catch (err) {
      openErr = err;
      await port.close().catch(() => undefined);
      if (attempt < 2) await sleep(350);
    }
  }
  if (openErr) {
    const msg = openErr instanceof Error ? openErr.message : String(openErr);
    throw new Error(
      /already open|Failed to open/i.test(msg)
        ? "The USB port is in use by another app. Close other serial tools and try again."
        : msg
    );
  }
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const chunks: Uint8Array[] = [];
  let total = 0;
  const query = new TextEncoder().encode("\nSTATUS?\nSLAPRF?\nDETACH\n");
  const send = async () => {
    const w = port.writable?.getWriter();
    if (!w) return;
    await w.write(query).catch(() => undefined);
    w.releaseLock();
  };
  try {
    if (isWch) {
      await setLines(port, false, false);
    } else {
      // Step (1,1) -> (1,0) -> (0,0) with RTS cached first so opening/closing never resets the C5 USB-JTAG board.
      await setLines(port, true, false);
      await setLines(port, false, false);
    }
    reader = port.readable?.getReader() ?? null;
    if (!reader) return null;
    await send();
    const deadline = Date.now() + effectiveWaitMs;
    const resendIntervalMs = isWch ? 700 : Math.max(250, Math.floor(effectiveWaitMs / 2));
    let nextResendAt = Date.now() + resendIntervalMs;
    let pendingRead: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
    while (Date.now() < deadline) {
      if (!pendingRead) {
        pendingRead = reader.read();
      }
      const res = await Promise.race([
        pendingRead.then((r) => ({ kind: "read" as const, r })),
        sleep(Math.max(1, Math.min(150, deadline - Date.now()))).then(() => ({ kind: "timeout" as const })),
      ]);
      if (res.kind === "read") {
        pendingRead = null;
        if (res.r.done || !res.r.value) break;
        chunks.push(res.r.value);
        total += res.r.value.length;
        const parsed = readoutFrom(concat(chunks, total));
        if (parsed.complete) return parsed.readout;
      }
      if (Date.now() >= nextResendAt && Date.now() < deadline - 100) {
        // A board that reset on CH343 port open (e.g. ESP32-P4-NANO) takes ~1.8s before forwarding console queries.
        nextResendAt = Date.now() + resendIntervalMs;
        await send();
      }
    }
    return total > 0 ? readoutFrom(concat(chunks, total)).readout : null;
  } finally {
    if (reader) {
      await reader.cancel().catch(() => undefined);
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    }
    await port.close().catch(() => undefined);
  }
}

/**
 * Keeps the USB serial port open continuously (without toggling DTR/RTS or reopening `CH343`,
 * which would reset the `ESP32-P4` mid-update) while the freshly flashed `ESP32-P4` host
 * provisions or updates its onboard `ESP32-C5` coprocessor and verifies `STATUS?` + `SLAPRF02`.
 */
async function waitForP4NanoCoprocessorSync(
  port: WebSerialPort,
  written: TimerReadout | null,
  label: string,
  boardDisplayName: string,
  emit: (stage: FlashProgress["stage"], percent: number, detail: string) => void,
  signal: AbortSignal
): Promise<TimerReadout | null> {
  emit("rebooting", 96, `Syncing onboard ESP32-C5 coprocessor on ${boardDisplayName}…`);
  const isWch = isWchSerialPort(port);
  const pInfo = port.getInfo();
  // On Waveshare ESP32-P4-NANO-WIFI6-DB, p4_host routes its console exclusively to UART0 (CH343, 1A86:55D3);
  // native USB-Serial-JTAG (303A:1001) has SECONDARY_NONE so waiting on it only adds an 8s dead timeout.
  if (!isWch && pInfo.usbVendorId === ESPRESSIF_USB_VID && pInfo.usbProductId === ESPRESSIF_USB_JTAG_PID) {
    return null;
  }
  const baudRate = appConsoleBaudForPort(port);
  if (isWch) {
    await sleep(300);
  }
  let opened = false;
  for (let attempt = 0; attempt < 3 && !signal.aborted; attempt++) {
    try {
      await port.open({ baudRate, bufferSize: 16384 });
      opened = true;
      break;
    } catch {
      await port.close().catch(() => undefined);
      if (attempt < 2) await sleep(400);
    }
  }
  if (!opened || signal.aborted) return null;

  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let chunks: Uint8Array[] = [];
  let total = 0;
  let lastCandidate: TimerReadout | null = null;
  const dec = new TextDecoder();
  const bridgeQuery = new TextEncoder().encode("\nBRIDGE?\n");
  const fullQuery = new TextEncoder().encode("\nBRIDGE?\nSTATUS?\nSLAPRF?\nDETACH\n");

  const writeBytes = async (payload: Uint8Array) => {
    const w = port.writable?.getWriter();
    if (!w) return;
    await w.write(payload).catch(() => undefined);
    w.releaseLock();
  };

  const matchesWritten = (cand: TimerReadout): boolean => {
    const fpMatches = !written?.fingerprint || cand.fingerprint.toUpperCase() === written.fingerprint.toUpperCase();
    const roleMatches = !written?.role || cand.role === written.role;
    const labelMatches = !written?.timerLabel || cand.timerLabel === written.timerLabel;
    return fpMatches && roleMatches && labelMatches;
  };

  try {
    if (isWch) {
      await setLines(port, false, false);
    } else {
      await setLines(port, true, false);
      await setLines(port, false, false);
    }
    reader = port.readable?.getReader() ?? null;
    if (!reader) return null;

    const startedAt = Date.now();
    const deadline = startedAt + (isWch ? 38000 : 8000);
    let nextQueryAt = startedAt + (isWch ? 2100 : 0);
    let c5State: string = isWch ? "booting" : "online";
    let lineBuf = "";
    let resetSentAt = 0;
    let pollCount = 0;
    let pendingRead: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
    const resetC5Query = new TextEncoder().encode("\nRESET_C5\n");

    while (Date.now() < deadline && !signal.aborted) {
      const now = Date.now();
      if (now >= nextQueryAt) {
        pollCount++;
        nextQueryAt = now + 1000;
        if (isWch && c5State !== "online" && now - startedAt < 28000) {
          await writeBytes(bridgeQuery);
        } else {
          await writeBytes(fullQuery);
        }
        const pct = Math.min(99, 96 + Math.floor(pollCount / 5));
        const detail =
          c5State === "updating"
            ? `Updating onboard ESP32-C5 coprocessor (${label})…`
            : `Syncing onboard ESP32-C5 coprocessor (${label})…`;
        emit("rebooting", pct, detail);
      }

      if (!pendingRead) {
        pendingRead = reader.read();
      }
      const waitSlice = Math.max(1, Math.min(200, nextQueryAt - Date.now(), deadline - Date.now()));
      const res = await Promise.race([
        pendingRead.then((r) => ({ kind: "read" as const, r })),
        sleep(waitSlice).then(() => ({ kind: "timeout" as const })),
      ]);
      if (res.kind !== "read") continue;
      pendingRead = null;
      if (res.r.done || !res.r.value) break;

      lineBuf += dec.decode(res.r.value, { stream: true });
      const lines = lineBuf.split(/\r?\n/);
      lineBuf = lines.pop() ?? "";
      if (lineBuf.length > 4096) {
        lineBuf = lineBuf.slice(-2048);
      }

      let switchedToOnline = false;
      for (const rawLine of lines) {
        if (rawLine.includes("Updating C5:")) {
          c5State = "updating";
          chunks = [];
          total = 0;
        }
        const atIdx = rawLine.lastIndexOf("@{");
        if (atIdx < 0) continue;
        try {
          const obj = JSON.parse(rawLine.slice(atIdx + 1)) as Record<string, unknown>;
          if (obj.t === "c5prov") {
            c5State = "updating";
            chunks = [];
            total = 0;
            const detailStr = typeof obj.detail === "string" && /^\d+%$/.test(obj.detail) ? obj.detail : "";
            emit(
              "rebooting",
              98,
              detailStr
                ? `Provisioning onboard ESP32-C5 coprocessor (${detailStr})…`
                : `Provisioning onboard ESP32-C5 coprocessor…`
            );
          } else if (obj.t === "bridge" && typeof obj.c5 === "string") {
            if (obj.c5 === "updating" || obj.c5 === "booting") {
              c5State = obj.c5;
              chunks = [];
              total = 0;
            } else if (obj.c5 === "absent" && Date.now() - resetSentAt > 4000) {
              resetSentAt = Date.now();
              c5State = "booting";
              chunks = [];
              total = 0;
              await writeBytes(resetC5Query);
              nextQueryAt = Date.now() + 1200;
            } else if (obj.c5 === "online") {
              if (c5State !== "online") {
                switchedToOnline = true;
              }
              c5State = "online";
            }
          }
        } catch {
          // ignore non-JSON or binary-prefixed partial lines
        }
      }

      if (switchedToOnline) {
        chunks = [];
        total = 0;
        await writeBytes(fullQuery);
        nextQueryAt = Date.now() + 900;
        continue;
      }

      if (!isWch || c5State === "online" || Date.now() - startedAt >= 28000) {
        chunks.push(res.r.value);
        total += res.r.value.length;
        const parsed = readoutFrom(concat(chunks, total));
        if (parsed.readout) {
          lastCandidate = parsed.readout;
          if (matchesWritten(parsed.readout) && (parsed.complete || !isWch)) {
            return parsed.readout;
          }
          if (parsed.complete && !matchesWritten(parsed.readout)) {
            chunks = [];
            total = 0;
            c5State = "booting";
          }
        }
      }
    }
    return lastCandidate;
  } finally {
    if (reader) {
      await reader.cancel().catch(() => undefined);
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    }
    await port.close().catch(() => undefined);
  }
}

/** Reads the board's identity once, retrying while it boots (and optionally pulsing a clean app reboot if silent). */
async function readIdentityWithRetry(
  port: WebSerialPort,
  attempts: number,
  allowAppReboot = false
): Promise<TimerReadout | null> {
  let last: unknown = null;
  let rebooted = false;
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await readIdentityOverWebSerial(port, i === 0 ? 1200 : 1500);
      if (r) return r;
    } catch (err) {
      last = err;
    }
    if (allowAppReboot && !rebooted) {
      rebooted = true;
      await rebootIntoApp(port);
      await sleep(1100);
      continue;
    }
    if (i < attempts - 1) await sleep(800);
  }
  if (last) throw last;
  return null;
}

/**
 * One-shot read: picks the board's port (Chrome's chooser the first time), reads its identity, and
 * closes the port. Call from a click handler.
 */
export async function readXiaoC5WithWebSerial(): Promise<TimerReadout | null> {
  const port = await acquireEspSerialPort();
  const hold = await pauseServerConnection();
  try {
    return await readIdentityWithRetry(port, 2, true);
  } finally {
    void resumeServerConnection(hold);
  }
}

/* ---- esptool-js session --------------------------------------------------------------------- */

interface Session {
  transport: Transport;
  loader: ESPLoader;
}

/**
 * esptool-js does not yet disable the ESP32-C5 LP (RTC) watchdog after a USB-Serial-JTAG reset into
 * the ROM bootloader. If it fires mid-session, the chip resets and Windows reports "A device attached
 * to the system is not functioning". Right after chip detection, disable LP_WDT and enable the super
 * watchdog auto-feed (the same registers esptool uses for ESP32-C6).
 */
function installC5WatchdogGuard(loader: ESPLoader): void {
  const l = loader as unknown as {
    detectChip: (mode: string) => Promise<void>;
    writeReg: (addr: number, value: number, mask?: number) => Promise<void>;
    chip?: { CHIP_NAME?: string };
  };
  const original = l.detectChip.bind(loader);
  l.detectChip = async (mode: string) => {
    await original(mode);
    if (!/C5/i.test(l.chip?.CHIP_NAME ?? "")) return;
    const writes: Array<[number, number, number]> = [
      [0x600b1034, 0x00000000, 0x3 << 29], // LP_AON_SYS_CFG: clear FORCE_DOWNLOAD_BOOT
      [0x600b1c18, 0x50d83aa1, 0xffffffff], // LP_WDT_WPROTECT = unlock
      [0x600b1c00, 0x00000000, 0xffffffff], // LP_WDT_CONFIG0 = 0 (disable RTC WDT)
      [0x600b1c18, 0x00000000, 0xffffffff], // LP_WDT_WPROTECT = lock
      [0x600b1c20, 0x50d83aa1, 0xffffffff], // LP_WDT_SWD_WPROTECT = unlock
      [0x600b1c1c, 1 << 18, 1 << 18], // LP_WDT_SWD_CONFIG |= SWD_AUTO_FEED_EN
      [0x600b1c20, 0x00000000, 0xffffffff], // LP_WDT_SWD_WPROTECT = lock
    ];
    for (const [addr, value, mask] of writes) {
      await l.writeReg(addr, value >>> 0, mask >>> 0).catch(() => undefined);
    }
  };
}

/** Opens esptool-js on `port`, resets the board into the ROM bootloader, and starts the flasher stub. */
async function openSession(
  port: WebSerialPort,
  onLine: (line: string) => void,
  signal: AbortSignal
): Promise<Session> {
  const terminal = {
    clean() {},
    writeLine(data: string) {
      debugLog(data);
      onLine(data);
    },
    write(data: string) {
      debugLog(data);
      onLine(data);
    },
  };
  let lastErr: unknown = null;
  const deadline = Date.now() + 10000;
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (signal.aborted) throw new Error("Cancelled.");
    const transport = new Transport(port, false);
    // Native USB-Serial-JTAG ignores the baud rate (keep 115200 so the port is never reopened);
    // real WCH CH343 UART ports (`ESP32-P4-NANO-WIFI6-DB`) switch the flasher stub to 921600 baud.
    const targetBaud = isWchSerialPort(port) ? 921600 : 115200;
    const loader = new ESPLoader({ transport, baudrate: targetBaud, romBaudrate: 115200, terminal });
    installC5WatchdogGuard(loader);
    // On attempt 2 over native USB-Serial-JTAG (303A:1001), try `no_reset` first in case attempt 1's
    // UsbJtagSerialReset already latched the ESP32-P4/C5 into ROM download mode after a slower macOS
    // AppleUSBCDC settle; attempt 3 falls back to a fresh `default_reset`.
    const info = port.getInfo();
    const isNativeUsbJtag = info.usbVendorId === ESPRESSIF_USB_VID && info.usbProductId === ESPRESSIF_USB_JTAG_PID;
    const resetMode = attempt === 2 && isNativeUsbJtag ? "no_reset" : "default_reset";
    try {
      await loader.main(resetMode);
      return { transport, loader };
    } catch (err) {
      lastErr = err;
      debugLog(`connect attempt ${attempt} failed: ${err instanceof Error ? err.message : String(err)}`);
      await transport.disconnect().catch(() => undefined);
      if (signal.aborted || attempt === 3 || Date.now() > deadline) break;
      onLine(`__retry__${attempt + 1}`);
      await sleep(1200);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr ?? "Could not connect to the ESP32-C5."));
}

function friendlyError(err: unknown): Error {
  if (isUnknownEspBoardError(err)) return err;
  const msg = err instanceof Error ? err.message : String(err);
  if (/USB permission denied/i.test(msg)) {
    return new Error("USB access was declined. Tap again and choose OK on the USB permission prompt.");
  }
  if (/Failed to open serial port|already open|NetworkError|Access denied|in use by another app/i.test(msg)) {
    return new Error("The USB port is in use by another app. Close other serial tools and try again.");
  }
  if (/Failed to connect|Wrong boot mode|timed out|Serial data stream stopped/i.test(msg)) {
    return new Error(
      `Lost contact with the board (${msg}). Unplug the board (and its battery), hold BOOT while plugging it back in, then try again.`
    );
  }
  return err instanceof Error ? err : new Error(msg);
}

/**
 * Uses the stub flasher's fast on-chip `ESP_SPI_FLASH_MD5` (~15 ms/MB) to skip unchanged partitions
 * (such as `p4_host` 628 KB and `p4_prov` 544 KB on ESP32-P4-NANO-WIFI6-DB) and unchanged 64 KB
 * sub-blocks when only `SLAPRF02` config / Wi-Fi credentials changed.
 */
async function filterUnchangedFlashRegions(
  loader: ESPLoader,
  regions: Array<{ data: Uint8Array; address: number }>
): Promise<Array<{ data: Uint8Array; address: number }>> {
  if (typeof (loader as unknown as { flashMd5sum?: unknown }).flashMd5sum !== "function") {
    return regions;
  }
  const SUB_BLOCK = 0x10000; // 64 KB (16 x 4 KB SPI flash erase sectors)
  const dirty: Array<{ data: Uint8Array; address: number }> = [];

  for (const reg of regions) {
    if (reg.data.length === 0) continue;
    try {
      const wantMd5 = md5LowerHex(reg.data);
      const onChipMd5 = String(await loader.flashMd5sum(reg.address, reg.data.length)).trim().toLowerCase();
      if (onChipMd5 === wantMd5) {
        debugLog(`skip unchanged flash region 0x${reg.address.toString(16)} (${reg.data.length} B)`);
        continue;
      }
      // If >128 KB and the leading 64 KB code block matches, only config/hash blocks changed (e.g. SSID/role tweak):
      // probe 64 KB sector-aligned blocks and write only the changed slices!
      if (reg.data.length > SUB_BLOCK * 2 && (reg.address & 0xfff) === 0) {
        const headSlice = reg.data.subarray(0, SUB_BLOCK);
        const headOnChip = String(await loader.flashMd5sum(reg.address, SUB_BLOCK)).trim().toLowerCase();
        if (headOnChip === md5LowerHex(headSlice)) {
          let runStart = -1;
          for (let off = SUB_BLOCK; off < reg.data.length; off += SUB_BLOCK) {
            const end = Math.min(reg.data.length, off + SUB_BLOCK);
            const slice = reg.data.subarray(off, end);
            const blkMd5 = String(await loader.flashMd5sum(reg.address + off, slice.length)).trim().toLowerCase();
            if (blkMd5 !== md5LowerHex(slice)) {
              if (runStart < 0) runStart = off;
            } else if (runStart >= 0) {
              dirty.push({ address: reg.address + runStart, data: reg.data.subarray(runStart, off) });
              runStart = -1;
            }
          }
          if (runStart >= 0) {
            dirty.push({ address: reg.address + runStart, data: reg.data.subarray(runStart) });
          }
          continue;
        }
      }
    } catch {
      // If flashMd5sum is unsupported (e.g. test mock or ROM fallback), write the full region safely.
    }
    dirty.push(reg);
  }
  return dirty;
}

/** Splits a merged image (`esptool merge_bin`, offset 0) into the bytes to write and their flash address. */
function flashRegion(image: Uint8Array): { data: Uint8Array; address: number } {
  if (image.length > 0x10000 && image[0] === 0xff && image[0x2000] === ESP_IMAGE_MAGIC) {
    return { data: image.subarray(0x2000), address: 0x2000 };
  }
  return { data: image, address: 0 };
}

/**
 * Splits a `merge_bin` firmware image into `4 KB`-sector-aligned non-empty flash regions, skipping
 * runs of `>= 128 KB` of `0xFF` padding between partitions (such as the `1.5 MB` unused partition
 * tails in the `5.1 MB` `Waveshare ESP32-P4-NANO-WIFI6-DB` merged `P4 + C5` image).
 *
 * Skipping multi-megabyte `0xFF` partition tails both cuts flash erase/write volume by ~60% and
 * prevents `esptool-js` from compressing `> 1 MB` of `0xFF` into a single `16 KB` `flashDeflBlock`
 * packet whose synchronous NOR flash erase exceeds `esptool-js`'s `3000 ms` block timeout.
 * Smaller `< 128 KB` `0xFF` spans (such as `0x9000..0x20000` containing `otadata`) are kept intact
 * so `otadata` is always reset cleanly.
 */
export function flashRegions(image: Uint8Array): Array<{ data: Uint8Array; address: number }> {
  const base = flashRegion(image);
  const SECTOR_BYTES = 4096;
  const MIN_SKIP_SECTORS = 32; // 128 KB
  const data = base.data;
  const baseAddr = base.address;
  if (data.length < MIN_SKIP_SECTORS * SECTOR_BYTES) {
    return [base];
  }

  const sectorCount = Math.ceil(data.length / SECTOR_BYTES);
  const isErasedSector = (sectorIdx: number): boolean => {
    const start = sectorIdx * SECTOR_BYTES;
    const end = Math.min(data.length, start + SECTOR_BYTES);
    for (let i = start; i < end; i++) {
      if (data[i] !== 0xff) return false;
    }
    return true;
  };

  const regions: Array<{ data: Uint8Array; address: number }> = [];
  let s = 0;
  // Skip any leading 4 KB erased sectors.
  while (s < sectorCount && isErasedSector(s)) {
    s++;
  }
  if (s >= sectorCount) {
    return [base];
  }

  let regStartSector = s;
  while (s < sectorCount) {
    if (!isErasedSector(s)) {
      s++;
      continue;
    }
    let gapEnd = s + 1;
    while (gapEnd < sectorCount && isErasedSector(gapEnd)) {
      gapEnd++;
    }
    if (gapEnd >= sectorCount) {
      // Trailing 0xFF padding at the end of the image: trim cleanly.
      const startOff = regStartSector * SECTOR_BYTES;
      const endOff = Math.min(data.length, s * SECTOR_BYTES);
      regions.push({ data: data.subarray(startOff, endOff), address: baseAddr + startOff });
      regStartSector = sectorCount;
      break;
    }
    if (gapEnd - s >= MIN_SKIP_SECTORS) {
      const startOff = regStartSector * SECTOR_BYTES;
      const endOff = s * SECTOR_BYTES;
      regions.push({ data: data.subarray(startOff, endOff), address: baseAddr + startOff });
      regStartSector = gapEnd;
    }
    s = gapEnd;
  }

  if (regStartSector < sectorCount) {
    const startOff = regStartSector * SECTOR_BYTES;
    regions.push({ data: data.subarray(startOff), address: baseAddr + startOff });
  }
  return regions.length > 0 ? regions : [base];
}

function summarizeFlashRegions(regions: Array<{ data: Uint8Array; address: number }>): {
  totalBytes: number;
  kbTotal: number;
  prefixBytes: number[];
} {
  const prefixBytes: number[] = [];
  let totalBytes = 0;
  for (const r of regions) {
    prefixBytes.push(totalBytes);
    totalBytes += r.data.length;
  }
  return {
    totalBytes,
    kbTotal: Math.max(1, Math.round(totalBytes / 1024)),
    prefixBytes,
  };
}

/** Sets DTR/RTS as one USB SET_CONTROL_LINE_STATE (RTS first on browser WebSerial so Windows usbser.sys sends both together). */
async function setLines(port: WebSerialPort, dtr: boolean, rts: boolean): Promise<void> {
  if (isBackendRawWebSerialPort(port)) {
    await port.setSignals({ dataTerminalReady: dtr, requestToSend: rts }).catch(() => undefined);
    return;
  }
  await port.setSignals({ requestToSend: rts }).catch(() => undefined);
  await port.setSignals({ dataTerminalReady: dtr, requestToSend: rts }).catch(() => undefined);
}

/**
 * Reboots an ESP32-C5 into its flashed app over USB-Serial-JTAG. esptool's plain RTS toggle does not
 * reset this chip; the USB-Serial-JTAG peripheral asserts CHIP_RST on the (1,1) -> (0,1) DTR/RTS edge,
 * with IO0 released so the chip boots from SPI flash. Opens and closes the port itself.
 */
export async function rebootIntoApp(port: WebSerialPort): Promise<void> {
  try {
    await port.open({ baudRate: appConsoleBaudForPort(port), bufferSize: 16384 });
  } catch {
    return;
  }
  try {
    if (isWchSerialPort(port)) {
      await setLines(port, false, true);
      await sleep(90);
      await setLines(port, false, false);
      await sleep(150);
    } else {
      await setLines(port, false, false);
      await sleep(50);
      await setLines(port, true, true);
      await sleep(60);
      await setLines(port, false, true);
      await sleep(120);
      await setLines(port, false, false);
      await sleep(150);
    }
  } finally {
    await port.close().catch(() => undefined);
  }
}

/* ---- Hardware Board Auto-Detection (`getSecurityInfo` + JEDEC Flash + eFuse + GPIO6) ------- */

export interface EspBoardHardwareProbe {
  /** Running SlapRF firmware `STATUS?` `"board"` string if already flashed with SlapRF. */
  statusBoard?: string;
  /** `ESP_GET_SECURITY_INFO` (`0x14`) `IMAGE_CHIP_ID` (`23` = ESP32-C5, `18` = ESP32-P4, `9` = ESP32-S3, `13` = ESP32-C6). */
  securityChipId?: number | null;
  /** `esptool-js` detected `CHIP_NAME` fallback (for example `"ESP32-C5"` or `"ESP32-P4"`). */
  chipName?: string;
  /** Raw 24-bit JEDEC `flash_id` (`0x9F`: `[7:0]` manufacturer, `[15:8]` memory type, `[23:16]` capacity exp). */
  flashJedecId?: number;
  /** JEDEC SPI flash manufacturer byte (`0x20` = XMC, `0xC8` = GigaDevice, `0xEF` = Winbond, `0x85` = Puya, `0x68` = Boya). */
  flashManufacturerId?: number;
  /** SPI Flash size in MB from JEDEC `0x9F` RDID (`4`, `8`, `16`, `32`). */
  flashMB?: number;
  /** `EFUSE_BLK1` Word 2 (`0x600b484c`) `WAFER_VERSION_MAJOR` bits `[5:4]`. */
  waferMajor?: number;
  /** `EFUSE_BLK1` Word 2 (`0x600b484c`) `WAFER_VERSION_MINOR` bits `[3:0]`. */
  waferMinor?: number;
  /** `EFUSE_BLK1` Word 2 (`0x600b484c`) `PKG_VERSION` bits `[28:26]`. */
  pkgVersion?: number;
  /** `EFUSE_BLK1` Word 2 (`0x600b484c`) `FLASH_CAP` bits `[15:13]` (`0` = external module flash, `1` = 4 MB embedded SiP flash). */
  efuseFlashCap?: number;
  /** `EFUSE_BLK1` Word 2 (`0x600b484c`) `FLASH_VENDOR` bits `[18:16]` (`1` = XMC embedded SiP flash). */
  efuseFlashVendor?: number;
  /** `EFUSE_BLK1` Word 2 (`0x600b484c`) `PSRAM_CAP` bits `[21:19]` (`1` = 4 MB, `2` = 8 MB embedded PSRAM). */
  efusePsramCap?: number;
  /** `EFUSE_BLK1` Word 2 (`0x600b484c`) `TEMP` bits `[25:24]` (`0` = N 85°C, `1` = H 105°C on ESP32-C5HF4). */
  efuseTemp?: number;
  /**
   * True when `GPIO6` rises immediately (`< 1 ms`) to CMOS HIGH under the ESP32-C5 internal weak pull-up (`~45 kΩ`);
   * false on `Waveshare ESP32-C5-MINI-KIT`, whose `BAT_ADC` circuit (`100 kΩ + 200 nF` to GND) holds `GPIO6` LOW for `~2.5 ms`.
   */
  gpio6PullupHigh?: boolean | null;
  /**
   * True when `GPIO26` stays CMOS HIGH right after switching from internal pull-up to floating high-Z (`< 2 ms`);
   * false on `Waveshare ESP32-C5-Zero`, whose `ANT_Ctrl` RF switch `200 kΩ` pull-down (`R17`) discharges `GPIO26` in `~2 µs`.
   */
  gpio26FloatHigh?: boolean | null;
  /**
   * True when BOTH `GPIO23` (`I2C_SDA`) and `GPIO24` (`I2C_SCL`) stay CMOS HIGH even with internal weak pull-downs (`~45 kΩ`)
   * enabled — uniquely identifies `Waveshare ESP32-C5-Pico`, whose `TCA9554PWR` (`0x20`) expander wires external `10 kΩ` pull-ups (`R8`/`R9`).
   */
  i2cPullupsHigh?: boolean | null;
  /**
   * Optional raw ASCII/Latin-1 text peeked from app flash header `0x10000..0x12000` via the RAM flasher stub
   * (`esp_app_desc_t.project_name` and factory demo banner strings).
   */
  flashAppHeaderText?: string;
}

export interface DetectedHardwareBoard {
  board: TimerBoard;
  boardName: string;
  flashMB: number;
  source: "status" | "rom_probe";
  reason: string;
}

export class UnknownEspBoardError extends Error {
  public readonly isUnknownEspBoard = true;
  constructor(message = "Could not automatically identify this ESP32-C5 board model.") {
    super(message);
    this.name = "UnknownEspBoardError";
  }
}

export function isUnknownEspBoardError(err: unknown): err is UnknownEspBoardError {
  return (
    err instanceof UnknownEspBoardError ||
    Boolean(err && typeof err === "object" && (err as { isUnknownEspBoard?: boolean }).isUnknownEspBoard === true)
  );
}

const KNOWN_STATUS_BOARDS = new Set<string>([
  "xiao_c5",
  "waveshare_c5_zero",
  "waveshare_c5_wifi6_kit",
  "waveshare_c5_mini_kit",
  "waveshare_c5_pico",
  "waveshare_p4_nano_wifi6_db",
]);

/**
 * Pure classifier that maps ROM `ESP_GET_SECURITY_INFO` (`0x14`), JEDEC SPI Flash capacity,
 * `EFUSE_BLK1` package bits, and the `GPIO6` `BAT_ADC` pull-down check to a concrete `TimerBoard`.
 * Throws a user-facing error if the connected USB board is a legacy PoE Bridge or unsupported chip family.
 */
export function classifyEspBoardFromHardwareProbe(probe: EspBoardHardwareProbe): DetectedHardwareBoard {
  const secId = probe.securityChipId ?? null;
  const chipUpper = (probe.chipName || "").toUpperCase();
  const isP4 = secId === 18 || chipUpper.includes("ESP32-P4");

  if (probe.statusBoard && KNOWN_STATUS_BOARDS.has(probe.statusBoard)) {
    const board = probe.statusBoard as TimerBoard;
    const spec = getTimerBoardSpec(board);
    return {
      board,
      boardName: spec.name,
      flashMB:
        probe.flashMB ||
        (board === "waveshare_p4_nano_wifi6_db" || board === "waveshare_c5_wifi6_kit"
          ? 16
          : board === "xiao_c5"
            ? 8
            : 4),
      source: "status",
      reason: "Existing SlapRF firmware status",
    };
  }

  if (isP4) {
    const hdr = (probe.flashAppHeaderText || "").toLowerCase();
    if (hdr.includes("slaprf_p4_poe_bridge") || hdr.includes("p4-poe-bridge") || hdr.includes("usb_eth_bridge")) {
      throw new Error(
        "Detected an ESP32-P4 PoE Bridge on this USB port. Go back to Step 2 and click Auto-detect."
      );
    }
    const spec = getTimerBoardSpec("waveshare_p4_nano_wifi6_db");
    return {
      board: "waveshare_p4_nano_wifi6_db",
      boardName: spec.name,
      flashMB: probe.flashMB || 16,
      source: "rom_probe",
      reason: hdr.includes("slaprf_p4nano") ? "Flash app header signature" : "ESP32-P4 + onboard ESP32-C5",
    };
  }

  if ((secId !== null && secId !== 23) || (chipUpper && !chipUpper.includes("C5"))) {
    if (secId === 9 || chipUpper.includes("ESP32-S3")) {
      throw new Error(
        "Connected board is an ESP32-S3, not an ESP32-C5 board. To flash a Waveshare ESP32-S3-ETH PoE Bridge, go back to Step 2 and click Auto-detect."
      );
    }
    const label =
      secId === 13
        ? "ESP32-C6"
        : secId === 5
          ? "ESP32-C3"
          : chipUpper || `chip ID ${secId}`;
    throw new Error(`Connected board is an ${label}, not a supported SlapRF gate timer.`);
  }

  // Inspect esp_app_desc_t / factory demo strings read from 0x10000 via the RAM flasher stub (`load_ram`).
  if (probe.flashAppHeaderText) {
    const hdr = probe.flashAppHeaderText.toLowerCase();
    let matchedFromFlash: TimerBoard | null = null;
    if (hdr.includes("c5_pico") || hdr.includes("c5-pico")) {
      matchedFromFlash = "waveshare_c5_pico";
    } else if (hdr.includes("c5_mini_kit") || hdr.includes("c5-mini-kit") || hdr.includes("mini-kit")) {
      matchedFromFlash = "waveshare_c5_mini_kit";
    } else if (hdr.includes("c5_wifi6_kit") || hdr.includes("c5-wifi6-kit") || hdr.includes("wifi6-kit")) {
      matchedFromFlash = "waveshare_c5_wifi6_kit";
    } else if (hdr.includes("c5_zero") || hdr.includes("c5-zero")) {
      matchedFromFlash = "waveshare_c5_zero";
    } else if (
      hdr.includes("xiao") ||
      hdr.includes("seeed") ||
      hdr.includes("slaprf\0") ||
      hdr.includes("slaprf_ble\0") ||
      hdr.includes("slaprf_wifi\0")
    ) {
      matchedFromFlash = "xiao_c5";
    }
    if (matchedFromFlash) {
      const spec = getTimerBoardSpec(matchedFromFlash);
      return {
        board: matchedFromFlash,
        boardName: spec.name,
        flashMB:
          probe.flashMB || (matchedFromFlash === "waveshare_c5_wifi6_kit" ? 16 : matchedFromFlash === "xiao_c5" ? 8 : 4),
        source: "rom_probe",
        reason: "Flash app header signature",
      };
    }
  }

  const flashMB = probe.flashMB || 0;
  if (flashMB >= 16) {
    const spec = getTimerBoardSpec("waveshare_c5_wifi6_kit");
    return {
      board: "waveshare_c5_wifi6_kit",
      boardName: spec.name,
      flashMB,
      source: "rom_probe",
      reason: `${flashMB} MB SPI flash`,
    };
  }

  if (flashMB === 8 || probe.efusePsramCap === 2) {
    const spec = getTimerBoardSpec("xiao_c5");
    return {
      board: "xiao_c5",
      boardName: spec.name,
      flashMB: flashMB || 8,
      source: "rom_probe",
      reason: "8 MB flash + PSRAM",
    };
  }

  // Remaining 4 MB boards (C5-Zero, C5-MINI-KIT-U, and C5-Pico-U all ship with 4 MB flash):
  //   - Waveshare ESP32-C5-Pico wires external `10 kΩ` I2C pull-ups (`R8`/`R9`) on `GPIO23` (`SDA`) & `GPIO24` (`SCL`)
  //     for its onboard `TCA9554PWR` (`0x20`) expander, holding both pins HIGH (`2.7 V`) against `~45 kΩ` internal pull-downs.
  //   - Waveshare ESP32-C5-MINI-KIT leaves `GPIO23`/`GPIO24` unconnected (`i2cPullupsHigh === false`), has a `200K/100K + 200nF`
  //     `BAT_ADC` network on `GPIO6` (`gpio6PullupHigh === false`), and routes `GPIO26` to an unconnected header (`gpio26FloatHigh === true`).
  //   - Waveshare ESP32-C5-Zero leaves `GPIO6` floating on its header (`gpio6PullupHigh === true`)
  //     and wires `GPIO26` (`ANT_Ctrl`) to a `200 kΩ` RF-switch pull-down resistor (`gpio26FloatHigh === false`).
  if ((flashMB === 4 || (flashMB === 0 && probe.efuseFlashCap !== undefined)) && probe.i2cPullupsHigh === true) {
    const spec = getTimerBoardSpec("waveshare_c5_pico");
    return {
      board: "waveshare_c5_pico",
      boardName: spec.name,
      flashMB: 4,
      source: "rom_probe",
      reason: "4 MB flash · C5-Pico TCA9554 I2C pull-ups",
    };
  }

  if (
    flashMB === 4 &&
    (probe.efuseFlashCap === 0 ||
      probe.gpio6PullupHigh === false ||
      probe.gpio26FloatHigh === true ||
      (probe.gpio6PullupHigh == null &&
        probe.gpio26FloatHigh == null &&
        probe.efuseTemp === 0 &&
        probe.efuseFlashCap !== undefined))
  ) {
    const spec = getTimerBoardSpec("waveshare_c5_mini_kit");
    return {
      board: "waveshare_c5_mini_kit",
      boardName: spec.name,
      flashMB: 4,
      source: "rom_probe",
      reason:
        probe.efuseFlashCap === 0
          ? "4 MB module flash (ESP32-C5-MINI-1)"
          : "4 MB flash · MINI-KIT BAT_ADC / GPIO26 signature",
    };
  }

  if (
    (flashMB === 4 || (flashMB === 0 && probe.efuseFlashCap === 1)) &&
    probe.efuseFlashCap === 1 &&
    probe.gpio26FloatHigh !== true &&
    (probe.gpio6PullupHigh === true || (probe.gpio6PullupHigh == null && probe.efuseTemp === 1))
  ) {
    const spec = getTimerBoardSpec("waveshare_c5_zero");
    return {
      board: "waveshare_c5_zero",
      boardName: spec.name,
      flashMB: 4,
      source: "rom_probe",
      reason: "4 MB embedded flash (ESP32-C5HF4 · C5-Zero)",
    };
  }

  throw new UnknownEspBoardError(
    `Could not automatically identify this ESP32-C5 board${flashMB ? ` (${flashMB} MB flash)` : ""}.`
  );
}

async function probeHardwareBoardInSession(
  session: Session,
  existingStatusBoard?: string
): Promise<DetectedHardwareBoard> {
  const rawLoader = session.loader as unknown as {
    IS_STUB?: boolean;
    chip?: { CHIP_NAME?: string };
    getSecurityInfo?: (cache?: boolean) => Promise<{ chipId: number | null; apiVersion?: number | null } | null>;
    readFlashId?: () => Promise<number>;
    detectFlashSize?: () => Promise<string | undefined>;
    readFlash?: (addr: number, size: number) => Promise<Uint8Array>;
    readReg: (addr: number) => Promise<number>;
    writeReg: (addr: number, value: number, mask?: number) => Promise<void>;
  };

  const sec = await rawLoader.getSecurityInfo?.().catch(() => null);
  const chipName = rawLoader.chip?.CHIP_NAME ?? "";

  let flashJedecId: number | undefined;
  let flashManufacturerId: number | undefined;
  let flashMB = 0;
  const rawFlashId = await rawLoader.readFlashId?.().catch(() => 0);
  if (typeof rawFlashId === "number" && rawFlashId > 0 && rawFlashId !== 0xffffff) {
    flashJedecId = rawFlashId >>> 0;
    flashManufacturerId = rawFlashId & 0xff;
    const capExp = (rawFlashId >>> 16) & 0xff;
    if (capExp >= 0x14 && capExp <= 0x1a) {
      flashMB = (1 << capExp) / (1024 * 1024);
    }
  }
  if (!flashMB) {
    const sizeStr = (await rawLoader.detectFlashSize?.().catch(() => undefined)) || "";
    const sizeMatch = sizeStr.match(/^(\d+)\s*MB$/i);
    if (sizeMatch) flashMB = Number.parseInt(sizeMatch[1], 10);
  }

  let waferMajor: number | undefined;
  let waferMinor: number | undefined;
  let pkgVersion: number | undefined;
  let efuseFlashCap: number | undefined;
  let efuseFlashVendor: number | undefined;
  let efusePsramCap: number | undefined;
  let efuseTemp: number | undefined;
  let gpio6PullupHigh: boolean | null = null;
  let gpio26FloatHigh: boolean | null = null;
  let i2cPullupsHigh: boolean | null = null;
  let flashAppHeaderText: string | undefined;

  const isP4 = sec?.chipId === 18 || /P4/i.test(chipName);
  const isC5 = (sec?.chipId === 23 || /C5/i.test(chipName)) && !isP4;
  if (isP4 && !existingStatusBoard && rawLoader.IS_STUB && typeof rawLoader.readFlash === "function") {
    // Peek 0x10000 (legacy `slaprf_p4_poe_bridge`) and 0x20000 (`slaprf_p4nano_p4_host`).
    const chunks: string[] = [];
    const head10 = await rawLoader.readFlash(0x10000, 512).catch(() => null);
    if (head10 && head10.length > 32 && head10[0] === ESP_IMAGE_MAGIC) {
      chunks.push(new TextDecoder("latin1").decode(head10));
    }
    const head20 = await rawLoader.readFlash(0x20000, 512).catch(() => null);
    if (head20 && head20.length > 32 && head20[0] === ESP_IMAGE_MAGIC) {
      chunks.push(new TextDecoder("latin1").decode(head20));
    }
    if (chunks.length > 0) {
      flashAppHeaderText = chunks.join("\n");
    }
  }
  if (isC5) {
    // When the RAM flasher stub is active, peek 8 KB at app partition 0x10000 (`esp_app_desc_t` + factory strings).
    if (!existingStatusBoard && rawLoader.IS_STUB && typeof rawLoader.readFlash === "function") {
      const appHead = await rawLoader.readFlash(0x10000, 8192).catch(() => null);
      if (appHead && appHead.length > 32 && appHead[0] === ESP_IMAGE_MAGIC) {
        flashAppHeaderText = new TextDecoder("latin1").decode(appHead);
      }
    }
    const w2 = await rawLoader.readReg(0x600b484c).catch(() => null);
    if (w2 !== null) {
      waferMinor = w2 & 0x0f;
      waferMajor = (w2 >>> 4) & 0x03;
      efuseFlashCap = (w2 >>> 13) & 0x07;
      efuseFlashVendor = (w2 >>> 16) & 0x07;
      efusePsramCap = (w2 >>> 19) & 0x07;
      efuseTemp = (w2 >>> 24) & 0x03;
      pkgVersion = (w2 >>> 26) & 0x07;
    }

    // Run non-invasive passive RC checks on `GPIO6` (`BAT_ADC` 200nF+100k on MINI-KIT) and `GPIO26`
    // (`ANT_Ctrl` 200k pull-down on C5-Zero) on 4 MB boards when no `STATUS?` tag was read.
    // Note: Do NOT call `sleep(1)` before `readReg` — HTML5 `setTimeout(..., 1)` clamps to 4+ ms,
    // which would exceed MINI-KIT's ~2.1 ms `200 nF` RC rise time!
    if (!existingStatusBoard && (flashMB === 4 || (flashMB === 0 && efuseFlashCap === 1))) {
      const IO_MUX_GPIO6_REG = 0x60090018;
      const IO_MUX_GPIO23_REG = 0x6009005c;
      const IO_MUX_GPIO24_REG = 0x60090060;
      const IO_MUX_GPIO26_REG = 0x60090068;
      const GPIO_ENABLE_W1TC_REG = 0x6009103c;
      const GPIO_IN_REG = 0x60091064;
      const origMux6 = await rawLoader.readReg(IO_MUX_GPIO6_REG).catch(() => null);
      const origMux23 = await rawLoader.readReg(IO_MUX_GPIO23_REG).catch(() => null);
      const origMux24 = await rawLoader.readReg(IO_MUX_GPIO24_REG).catch(() => null);
      const origMux26 = await rawLoader.readReg(IO_MUX_GPIO26_REG).catch(() => null);
      if (origMux6 !== null && origMux23 !== null && origMux24 !== null && origMux26 !== null) {
        try {
          await rawLoader.writeReg(GPIO_ENABLE_W1TC_REG, (1 << 6) | (1 << 23) | (1 << 24) | (1 << 26)); // ensure input-only
          // Fully discharge GPIO6's 200 nF cap & pull down GPIO23/24 (10k external I2C pull-ups on C5-Pico stay HIGH at ~2.7V)
          await rawLoader.writeReg(IO_MUX_GPIO6_REG, 0x31280, 0x37380);
          await rawLoader.writeReg(IO_MUX_GPIO23_REG, 0x31280, 0x37380);
          await rawLoader.writeReg(IO_MUX_GPIO24_REG, 0x31280, 0x37380);
          await rawLoader.writeReg(IO_MUX_GPIO26_REG, 0x31300, 0x37380);
          await sleep(30);
          const gpioInPd = await rawLoader.readReg(GPIO_IN_REG);
          i2cPullupsHigh = ((gpioInPd >>> 23) & 1) === 1 && ((gpioInPd >>> 24) & 1) === 1;
          // Sample GPIO6 immediately after switching from pull-down to pull-up (0 on MINI-KIT/Pico cap, 1 on Zero)
          await rawLoader.writeReg(IO_MUX_GPIO6_REG, 0x31300, 0x37380);
          const gpioIn6 = await rawLoader.readReg(GPIO_IN_REG);
          gpio6PullupHigh = ((gpioIn6 >>> 6) & 1) === 1;
          // Sample GPIO26 immediately after switching from pull-up to floating high-Z (1 on MINI-KIT/Pico, 0 on Zero 200k R17)
          await rawLoader.writeReg(IO_MUX_GPIO26_REG, 0x31200, 0x37380);
          const gpioIn26 = await rawLoader.readReg(GPIO_IN_REG);
          gpio26FloatHigh = ((gpioIn26 >>> 26) & 1) === 1;
        } catch {
          gpio6PullupHigh = null;
          gpio26FloatHigh = null;
          i2cPullupsHigh = null;
        } finally {
          await rawLoader.writeReg(IO_MUX_GPIO6_REG, origMux6 >>> 0, 0xffffffff).catch(() => undefined);
          await rawLoader.writeReg(IO_MUX_GPIO23_REG, origMux23 >>> 0, 0xffffffff).catch(() => undefined);
          await rawLoader.writeReg(IO_MUX_GPIO24_REG, origMux24 >>> 0, 0xffffffff).catch(() => undefined);
          await rawLoader.writeReg(IO_MUX_GPIO26_REG, origMux26 >>> 0, 0xffffffff).catch(() => undefined);
        }
      }
    }
  }

  debugLog(
    `[board-probe] secChipId=${sec?.chipId ?? "null"} chip=${chipName || "?"} flashId=${
      flashJedecId ? "0x" + flashJedecId.toString(16) : "none"
    } mfg=${flashManufacturerId !== undefined ? "0x" + flashManufacturerId.toString(16) : "?"} flashMB=${flashMB} ` +
      `wafer=v${waferMajor ?? "?"}.${waferMinor ?? "?"} pkg=${pkgVersion ?? "?"} ` +
      `efuseFlashCap=${efuseFlashCap ?? "?"} efuseFlashVendor=${efuseFlashVendor ?? "?"} ` +
      `efusePsramCap=${efusePsramCap ?? "?"} efuseTemp=${efuseTemp ?? "?"} ` +
      `gpio6High=${String(gpio6PullupHigh)} gpio26FloatHigh=${String(gpio26FloatHigh)} i2cPullupsHigh=${String(i2cPullupsHigh)}`
  );

  return classifyEspBoardFromHardwareProbe({
    statusBoard: existingStatusBoard,
    securityChipId: sec?.chipId ?? null,
    chipName,
    flashJedecId,
    flashManufacturerId,
    flashMB,
    waferMajor,
    waferMinor,
    pkgVersion,
    efuseFlashCap,
    efuseFlashVendor,
    efusePsramCap,
    efuseTemp,
    gpio6PullupHigh,
    gpio26FloatHigh,
    i2cPullupsHigh,
    flashAppHeaderText,
  });
}

/**
 * One-shot board auto-detection from a user click in Step 3 (`Detect`):
 * checks running SlapRF `STATUS?` first (zero reset if already running SlapRF), and otherwise enters
 * the ROM bootloader briefly to read `getSecurityInfo()` + JEDEC flash size + eFuse + `GPIO6`.
 */
export async function detectTimerBoardWithWebSerial(preAcquiredPort?: Promise<WebSerialPort>): Promise<DetectedHardwareBoard> {
  const port = await (preAcquiredPort ?? acquireEspSerialPort());
  const hold = await pauseServerConnection();
  const abort = new AbortController();
  let session: Session | null = null;
  try {
    const existing = await readIdentityOverWebSerial(port, 850).catch(() => null);
    const existingBoard =
      existing?.status?.board && KNOWN_STATUS_BOARDS.has(existing.status.board)
        ? existing.status.board
        : existing?.status && !existing.status.board
          ? "xiao_c5"
          : undefined;
    if (existingBoard) {
      const isP4Nano = existingBoard === "waveshare_p4_nano_wifi6_db";
      return classifyEspBoardFromHardwareProbe({
        statusBoard: existingBoard,
        securityChipId: isP4Nano ? 18 : 23,
        chipName: isP4Nano ? "ESP32-P4" : "ESP32-C5",
        flashMB: existing?.status?.chip?.flashMB || (isP4Nano ? 16 : undefined),
      });
    }
    session = await openSession(port, () => undefined, abort.signal);
    const detected = await probeHardwareBoardInSession(session);
    await session.transport.disconnect().catch(() => undefined);
    session = null;
    await sleep(120);
    await rebootIntoApp(port);
    return detected;
  } catch (err) {
    throw friendlyError(err);
  } finally {
    if (session) {
      await session.transport.disconnect().catch(() => undefined);
    }
    void resumeServerConnection(hold);
  }
}

/* ---- Flash ---------------------------------------------------------------------------------- */

export interface FlashResult extends TimerReadout {
  /** Identity read back from the board after it rebooted into the new firmware (null if it did not answer). */
  verified: TimerReadout | null;
  /** Hardware board resolved during flashing (populated when auto-detecting or probing). */
  detectedBoard?: DetectedHardwareBoard;
}

export type FlashImageSource =
  | Uint8Array
  | ((
      detected: DetectedHardwareBoard,
      existing: TimerReadout | null
    ) => Promise<{ bytes: Uint8Array; boardName?: string }>);

/**
 * One-shot flash: writes `imageSource` to the board on `port` with esptool-js, reboots it, reads its
 * identity back once to verify, and closes the port. When `imageSource` is a callback (`Auto-detect`),
 * probes the connected chip/flash/eFuse inside the open bootloader session before building the image.
 */
export async function flashXiaoC5WithEsptool(
  port: WebSerialPort,
  imageSource: FlashImageSource,
  label: string,
  onProgress: ProgressCallback,
  keepFingerprint: boolean,
  requireKnownBoard = false
): Promise<FlashResult | null> {
  const emit = (stage: FlashProgress["stage"], percent: number, detail: string) =>
    onProgress({ stage, percent, detail } as FlashProgress);

  emit("connecting", 2, "Preparing USB port…");
  const hold = await pauseServerConnection();

  const abort = new AbortController();
  let session: Session | null = null;
  const unregister = registerFlashCanceler(() => {
    abort.abort();
    if (session) void session.transport.disconnect().catch(() => undefined);
  });

  const isDynamicSource = typeof imageSource === "function";
  let existing: TimerReadout | null = null;
  let fingerprintKept = false;
  let detectedBoard: DetectedHardwareBoard | undefined;
  let boardDisplayName = "ESP32-C5";

  try {
    if (keepFingerprint || isDynamicSource) {
      emit("reading", 4, isDynamicSource ? "Checking connected USB board…" : "Checking board for an existing fingerprint…");
      // Always ask this board: with several boards plugged in, the server's Hub is not this one.
      existing = await readIdentityOverWebSerial(port, 900).catch(() => null);
    }
    if (abort.signal.aborted) throw new Error("Cancelled.");

    emit("bootloader", 6, "Connecting to ESP32-C5 ROM bootloader…");
    session = await openSession(
      port,
      (line) => {
        if (line.startsWith("__retry__")) {
          emit("connecting", 6, `Board not responding. Retrying (attempt ${line.slice(9)} of 3)…`);
        } else if (/Chip is/i.test(line)) {
          emit("bootloader", 8, line.trim());
        } else if (/Uploading stub/i.test(line)) {
          emit("bootloader", 10, "Uploading flasher stub…");
        } else if (/Stub running/i.test(line)) {
          emit("bootloader", 12, "Flasher stub running…");
        }
      },
      abort.signal
    );
    if (abort.signal.aborted) throw new Error("Cancelled.");

    const existingStatusBoard =
      existing?.status?.board && KNOWN_STATUS_BOARDS.has(existing.status.board)
        ? existing.status.board
        : existing?.status && !existing.status.board
          ? "xiao_c5"
          : undefined;
    try {
      detectedBoard = await probeHardwareBoardInSession(session, existingStatusBoard);
      boardDisplayName = detectedBoard.boardName;
    } catch (probeErr) {
      if (!requireKnownBoard && isUnknownEspBoardError(probeErr)) {
        detectedBoard = {
          board: "xiao_c5",
          boardName: "ESP32-C5",
          flashMB: 0,
          source: "rom_probe",
          reason: "Manual firmware selection",
        };
      } else {
        throw probeErr;
      }
    }

    let image: Uint8Array;
    if (typeof imageSource === "function") {
      emit("bootloader", 13, `Auto-detected ${detectedBoard.boardName} (${detectedBoard.reason}) · preparing image…`);
      const built = await imageSource(detectedBoard, existing);
      image = built.bytes;
      if (built.boardName) boardDisplayName = built.boardName;
    } else {
      image = imageSource;
    }

    if (keepFingerprint) {
      const fp = (existing?.fingerprint || "").toUpperCase();
      if (fp && fp !== "00000000" && fp !== "00000001") {
        image = await withFingerprint(image, fp);
        fingerprintKept = true;
      }
    }

    emit("erasing", 13, `Checking unchanged flash blocks…`);
    const regions = await filterUnchangedFlashRegions(session.loader, flashRegions(image));
    const { totalBytes, kbTotal, prefixBytes } = summarizeFlashRegions(regions);
    if (regions.length > 0) {
      emit("erasing", 14, `Erasing ${kbTotal} KB of SPI flash…`);
      let sawProgress = false;
      let erasePct = 14;
      const eraseTicker = window.setInterval(() => {
        if (!sawProgress && erasePct < 17) {
          erasePct++;
          emit("erasing", erasePct, `Erasing ${kbTotal} KB of SPI flash…`);
        }
      }, 400);
      try {
        await session.loader.writeFlash({
          fileArray: regions,
          flashMode: "keep",
          flashFreq: "keep",
          flashSize: "keep",
          eraseAll: false,
          compress: true,
          reportProgress: (idx, written, total) => {
            sawProgress = true;
            const fileFrac = total > 0 ? Math.min(1, written / total) : 0;
            const curBytes = (prefixBytes[idx] ?? 0) + fileFrac * (regions[idx]?.data.length ?? 0);
            const frac = totalBytes > 0 ? Math.min(1, curBytes / totalBytes) : 0;
            const pct = Math.min(94, Math.round(18 + frac * 76));
            emit("writing", pct, `Writing ${label} (${Math.round(frac * kbTotal)} / ${kbTotal} KB)…`);
          },
        });
      } finally {
        window.clearInterval(eraseTicker);
      }
    }

    emit("rebooting", 95, `Rebooting ${boardDisplayName}…`);
    await session.transport.disconnect().catch(() => undefined);
    session = null;
    await sleep(200);
    await rebootIntoApp(port);

    const written = parseSlaprfConfigBlock(image);
    let verified: TimerReadout | null = null;
    if (detectedBoard?.board === "waveshare_p4_nano_wifi6_db") {
      verified = await waitForP4NanoCoprocessorSync(
        port,
        written,
        label,
        boardDisplayName,
        emit,
        abort.signal
      ).catch(() => null);
    } else {
      emit("rebooting", 97, `Verifying ${label}…`);
      await sleep(1500);
      verified = await readIdentityWithRetry(port, 4, true).catch(() => null);
    }
    if (verified && written && verified.fingerprint && written.fingerprint) {
      if (verified.fingerprint.toUpperCase() !== written.fingerprint.toUpperCase()) {
        throw new Error(
          `Flash finished, but the board reports fingerprint ${verified.fingerprint} instead of ${written.fingerprint}. Try flashing again.`
        );
      }
    }
    emit(
      "done",
      100,
      verified ? `${label} flashed and verified.` : `${label} flashed. The board did not answer the readback yet.`
    );
    const base: TimerReadout = written ?? {
      chip: `${boardDisplayName} (RISC-V 240 MHz)`,
      role: "spoke",
      timerLabel: label,
      frequenciesMHz: [],
      firmwareVersion: "",
      fingerprint: "",
    };
    return { ...base, ...(verified ?? {}), fingerprintKept, verified, detectedBoard };
  } catch (err) {
    debugLog(`flashXiaoC5WithEsptool error: ${err instanceof Error ? `${err.message} | ${err.stack ?? ""}` : String(err)}`);
    if (session) {
      await session.transport.disconnect().catch(() => undefined);
      session = null;
      await sleep(120);
      await rebootIntoApp(port).catch(() => undefined);
    }
    if (abort.signal.aborted || (err instanceof Error && /^Cancelled\.?$/i.test(err.message))) {
      throw new Error("Cancelled.");
    }
    throw friendlyError(err);
  } finally {
    unregister();
    if (session) {
      await session.transport.disconnect().catch(() => undefined);
    }
    void resumeServerConnection(hold);
  }
}

export interface PoeBridgeReadout {
  fw: string;
  board: string;
  ethLink?: boolean;
  ip?: string;
  mac?: string;
  tcpPort?: number;
  usbConnected?: boolean;
  usbVid?: string;
  usbPid?: string;
}

/** Queries a freshly booted ESP32-P4 PoE Bridge on UART0 (`STATUS?`) and parses `@{"t":"bridge",...}`. */
export async function readPoeBridgeStatusOverWebSerial(
  port: WebSerialPort,
  waitMs = 1600
): Promise<PoeBridgeReadout | null> {
  try {
    await port.open({ baudRate: 115200, bufferSize: 16384 });
  } catch {
    return null;
  }
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const dec = new TextDecoder();
  let textBuf = "";
  const query = new TextEncoder().encode("\nSTATUS?\n");
  const send = async () => {
    const w = port.writable?.getWriter();
    if (!w) return;
    await w.write(query).catch(() => undefined);
    w.releaseLock();
  };
  try {
    await setLines(port, false, false);
    reader = port.readable?.getReader() ?? null;
    if (!reader) return null;
    await send();
    const deadline = Date.now() + waitMs;
    let resent = false;
    let pendingRead: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
    while (Date.now() < deadline) {
      if (!pendingRead) pendingRead = reader.read();
      const res = await Promise.race([
        pendingRead.then((r) => ({ kind: "read" as const, r })),
        sleep(Math.max(1, Math.min(150, deadline - Date.now()))).then(() => ({ kind: "timeout" as const })),
      ]);
      if (res.kind === "read") {
        pendingRead = null;
        if (res.r.done || !res.r.value) break;
        textBuf += dec.decode(res.r.value, { stream: true });
        for (const rawLine of textBuf.split(/\r?\n/)) {
          const idx = rawLine.lastIndexOf("@{");
          if (idx < 0) continue;
          try {
            const parsed = JSON.parse(rawLine.slice(idx + 1)) as Record<string, unknown>;
            if (parsed.t === "bridge") {
              const rawBridgeFw =
                typeof parsed.fw === "string" && parsed.fw
                  ? parsed.fw
                  : typeof parsed.bridgeFw === "string" && parsed.bridgeFw
                    ? parsed.bridgeFw.startsWith("v")
                      ? parsed.bridgeFw
                      : `v${parsed.bridgeFw}`
                    : "v0.2.3";
              return {
                fw: rawBridgeFw,
                board: typeof parsed.board === "string" ? parsed.board : "ESP32-P4-POE-ETH",
                ethLink:
                  typeof parsed.ethLink === "boolean"
                    ? parsed.ethLink
                    : typeof parsed.linkUp === "boolean"
                      ? parsed.linkUp
                      : undefined,
                ip: typeof parsed.ip === "string" ? parsed.ip : undefined,
                mac: typeof parsed.mac === "string" ? parsed.mac : undefined,
                tcpPort: typeof parsed.tcpPort === "number" ? parsed.tcpPort : typeof parsed.port === "number" ? parsed.port : 5480,
                usbConnected: typeof parsed.usbConnected === "boolean" ? parsed.usbConnected : undefined,
                usbVid: typeof parsed.usbVid === "string" ? parsed.usbVid : undefined,
                usbPid: typeof parsed.usbPid === "string" ? parsed.usbPid : undefined,
              };
            }
          } catch {
            // partial JSON line; wait for next chunk
          }
        }
      } else if (!resent && Date.now() > deadline - waitMs / 2) {
        resent = true;
        await send();
      }
    }
    return null;
  } finally {
    if (reader) {
      await reader.cancel().catch(() => undefined);
      try {
        reader.releaseLock();
      } catch {
        // ignore
      }
    }
    await port.close().catch(() => undefined);
  }
}

export interface PoeHardwareProbe {
  statusBoard?: string;
  bridgeBoard?: string;
  securityChipId: number | null;
  chipName?: string;
  flashMB?: number;
  flashAppHeaderText?: string;
}

export interface DetectedPoeBoard {
  poeBoard: PoeBoardId;
  boardName: string;
  flashMB: number;
  source: "status" | "rom_probe";
  reason: string;
}

/**
 * Pure classifier for the Flasher's PoE Timer workflow: distinguishes
 * `Waveshare ESP32-P4-NANO-WIFI6-DB` (all-in-one PoE Timer),
 * `Waveshare ESP32-P4-WIFI6-POE-ETH` (`p4_poe_bridge`), and
 * `Waveshare ESP32-S3-ETH` (`s3_eth_poe_bridge`), while rejecting standalone `ESP32-C5` gate timers.
 */
export function classifyPoeBoardFromHardwareProbe(probe: PoeHardwareProbe): DetectedPoeBoard {
  if (probe.statusBoard === "waveshare_p4_nano_wifi6_db") {
    return {
      poeBoard: "waveshare_p4_nano_wifi6_db",
      boardName: "Waveshare ESP32-P4-NANO-WIFI6-DB",
      flashMB: probe.flashMB || 16,
      source: "status",
      reason: "Existing SlapRF firmware status",
    };
  }
  if (probe.statusBoard && KNOWN_STATUS_BOARDS.has(probe.statusBoard)) {
    const spec = getTimerBoardSpec(probe.statusBoard as TimerBoard);
    throw new Error(
      `Connected board is ${spec.name} (ESP32-C5). Go back to Step 2 and select C5 Board.`
    );
  }
  if (probe.bridgeBoard) {
    if (/waveshare_p4_nano_wifi6_db|p4_nano/i.test(probe.bridgeBoard)) {
      return {
        poeBoard: "waveshare_p4_nano_wifi6_db",
        boardName: "Waveshare ESP32-P4-NANO-WIFI6-DB",
        flashMB: probe.flashMB || 16,
        source: "status",
        reason: "Existing SlapRF firmware status",
      };
    }
    if (/S3/i.test(probe.bridgeBoard)) {
      return {
        poeBoard: "s3_eth_poe_bridge",
        boardName: "Waveshare ESP32-S3-ETH",
        flashMB: probe.flashMB || 4,
        source: "status",
        reason: "Existing PoE Bridge status",
      };
    }
    return {
      poeBoard: "p4_poe_bridge",
      boardName: "Waveshare ESP32-P4-WIFI6-POE-ETH",
      flashMB: probe.flashMB || 16,
      source: "status",
      reason: "Existing PoE Bridge status",
    };
  }

  const secId = probe.securityChipId ?? null;
  const chipUpper = (probe.chipName || "").toUpperCase();
  const isP4 = secId === 18 || chipUpper.includes("ESP32-P4");
  const isS3 = secId === 9 || chipUpper.includes("ESP32-S3");
  const isC5 = (secId === 23 || chipUpper.includes("C5")) && !isP4;

  if (isC5) {
    throw new Error(
      "Connected board is an ESP32-C5 board. Go back to Step 2 and select C5 Board."
    );
  }
  if (isS3) {
    return {
      poeBoard: "s3_eth_poe_bridge",
      boardName: "Waveshare ESP32-S3-ETH",
      flashMB: probe.flashMB || 4,
      source: "rom_probe",
      reason: "ESP32-S3 ROM signature",
    };
  }
  if (isP4) {
    const hdr = (probe.flashAppHeaderText || "").toLowerCase();
    if (
      hdr.includes("slaprf_p4_poe_bridge") ||
      hdr.includes("p4-poe-bridge") ||
      hdr.includes("usb_eth_bridge") ||
      hdr.includes("poe-eth") ||
      hdr.includes("poe_eth")
    ) {
      return {
        poeBoard: "p4_poe_bridge",
        boardName: "Waveshare ESP32-P4-WIFI6-POE-ETH",
        flashMB: probe.flashMB || 16,
        source: "rom_probe",
        reason: "Flash app header signature",
      };
    }
    return {
      poeBoard: "waveshare_p4_nano_wifi6_db",
      boardName: "Waveshare ESP32-P4-NANO-WIFI6-DB",
      flashMB: probe.flashMB || 16,
      source: "rom_probe",
      reason: hdr.includes("slaprf_p4nano") ? "Flash app header signature" : "ESP32-P4 + onboard ESP32-C5",
    };
  }

  const label =
    secId === 13
      ? "ESP32-C6"
      : secId === 5
        ? "ESP32-C3"
        : chipUpper || `chip ID ${secId}`;
  throw new Error(`Connected board is ${label}, not a supported PoE Timer or PoE Bridge.`);
}

async function probePoeBoardInSession(
  session: Session,
  preBoot?: { statusBoard?: string; bridgeBoard?: string }
): Promise<DetectedPoeBoard> {
  const rawLoader = session.loader as unknown as {
    IS_STUB?: boolean;
    chip?: { CHIP_NAME?: string };
    getSecurityInfo?: (cache?: boolean) => Promise<{ chipId: number | null } | null>;
    readFlashId?: () => Promise<number>;
    detectFlashSize?: () => Promise<string | undefined>;
    readFlash?: (addr: number, size: number) => Promise<Uint8Array>;
  };

  const sec = await rawLoader.getSecurityInfo?.().catch(() => null);
  const chipName = rawLoader.chip?.CHIP_NAME ?? "";

  let flashMB = 0;
  const rawFlashId = await rawLoader.readFlashId?.().catch(() => 0);
  if (typeof rawFlashId === "number" && rawFlashId > 0 && rawFlashId !== 0xffffff) {
    const capExp = (rawFlashId >>> 16) & 0xff;
    if (capExp >= 0x14 && capExp <= 0x1a) {
      flashMB = (1 << capExp) / (1024 * 1024);
    }
  }
  if (!flashMB) {
    const sizeStr = (await rawLoader.detectFlashSize?.().catch(() => undefined)) || "";
    const sizeMatch = sizeStr.match(/^(\d+)\s*MB$/i);
    if (sizeMatch) flashMB = Number.parseInt(sizeMatch[1], 10);
  }

  let flashAppHeaderText: string | undefined;
  const isP4 = sec?.chipId === 18 || /P4/i.test(chipName);
  if (isP4 && !preBoot?.statusBoard && !preBoot?.bridgeBoard && rawLoader.IS_STUB && typeof rawLoader.readFlash === "function") {
    const chunks: string[] = [];
    for (const offset of [0x10000, 0x20000, 0x110000]) {
      const head = await rawLoader.readFlash(offset, 512).catch(() => null);
      if (head && head.length > 32 && head[0] === ESP_IMAGE_MAGIC) {
        chunks.push(new TextDecoder("latin1").decode(head));
      }
    }
    if (chunks.length > 0) {
      flashAppHeaderText = chunks.join("\n");
    }
  }

  return classifyPoeBoardFromHardwareProbe({
    statusBoard: preBoot?.statusBoard,
    bridgeBoard: preBoot?.bridgeBoard,
    securityChipId: sec?.chipId ?? null,
    chipName,
    flashMB,
    flashAppHeaderText,
  });
}

/**
 * One-shot PoE board auto-detection from Step 3 (`Detect`) in `PoE Timer` mode:
 * checks running `P4-NANO` (`921600` baud) or `PoE Bridge` (`115200` baud) status first without resetting,
 * and otherwise probes the ROM bootloader (`ESP32-P4` vs `ESP32-S3` + flash app signatures).
 */
export async function detectPoeBoardWithWebSerial(preAcquiredPort?: Promise<WebSerialPort>): Promise<DetectedPoeBoard> {
  const port = await (preAcquiredPort ?? acquirePoeBridgeSerialPort());
  const hold = await pauseServerConnection();
  const abort = new AbortController();
  let session: Session | null = null;
  try {
    const existingTimer = await readIdentityOverWebSerial(port, 750).catch(() => null);
    const existingStatusBoard =
      existingTimer?.status?.board && KNOWN_STATUS_BOARDS.has(existingTimer.status.board)
        ? existingTimer.status.board
        : existingTimer?.status && !existingTimer.status.board
          ? "xiao_c5"
          : undefined;
    if (existingStatusBoard) {
      return classifyPoeBoardFromHardwareProbe({
        statusBoard: existingStatusBoard,
        securityChipId: existingStatusBoard === "waveshare_p4_nano_wifi6_db" ? 18 : 23,
        chipName: existingStatusBoard === "waveshare_p4_nano_wifi6_db" ? "ESP32-P4" : "ESP32-C5",
        flashMB: existingTimer?.status?.chip?.flashMB,
      });
    }

    const existingBridge = await readPoeBridgeStatusOverWebSerial(port, 750).catch(() => null);
    if (existingBridge) {
      const isS3 = /S3/i.test(existingBridge.board);
      return classifyPoeBoardFromHardwareProbe({
        bridgeBoard: existingBridge.board,
        securityChipId: isS3 ? 9 : 18,
        chipName: isS3 ? "ESP32-S3" : "ESP32-P4",
      });
    }

    session = await openSession(port, () => undefined, abort.signal);
    const detected = await probePoeBoardInSession(session);
    await session.transport.disconnect().catch(() => undefined);
    session = null;
    await sleep(120);
    await rebootIntoApp(port);
    return detected;
  } catch (err) {
    throw friendlyError(err);
  } finally {
    if (session) {
      await session.transport.disconnect().catch(() => undefined);
    }
    void resumeServerConnection(hold);
  }
}

export type DetectedAnyFlasherBoard =
  | { family: "c5"; board: TimerBoard; boardName: string; flashMB: number; reason: string }
  | { family: "p4"; poeBoard: PoeBoardId; boardName: string; flashMB: number; reason: string };

/**
 * Universal USB board auto-detection for Step 2 (`Select device -> Auto-detect`):
 * identifies any connected `ESP32-C5` gate timer (`XIAO`, `Waveshare C5-*`),
 * `Waveshare ESP32-P4-NANO-WIFI6-DB` (`P4 + C5`), `Waveshare ESP32-P4-WIFI6-POE-ETH` (`PoE Bridge`),
 * or `Waveshare ESP32-S3-ETH` (`PoE Bridge`) in one pass so the wizard can pick the right family
 * and pre-select the exact board in Step 3 automatically.
 */
export async function detectAnyFlasherBoardWithWebSerial(
  preAcquiredPort?: Promise<WebSerialPort>
): Promise<DetectedAnyFlasherBoard> {
  const port = await (preAcquiredPort ?? acquirePoeBridgeSerialPort());
  const hold = await pauseServerConnection();
  const abort = new AbortController();
  let session: Session | null = null;
  try {
    const existingTimer = await readIdentityOverWebSerial(port, 750).catch(() => null);
    const existingStatusBoard =
      existingTimer?.status?.board && KNOWN_STATUS_BOARDS.has(existingTimer.status.board)
        ? (existingTimer.status.board as TimerBoard)
        : existingTimer?.status && !existingTimer.status.board
          ? "xiao_c5"
          : undefined;
    if (existingStatusBoard) {
      if (existingStatusBoard === "waveshare_p4_nano_wifi6_db") {
        return {
          family: "p4",
          poeBoard: "waveshare_p4_nano_wifi6_db",
          boardName: "Waveshare ESP32-P4-NANO-WIFI6-DB",
          flashMB: existingTimer?.status?.chip?.flashMB || 16,
          reason: "Existing SlapRF firmware status",
        };
      }
      const spec = getTimerBoardSpec(existingStatusBoard);
      return {
        family: "c5",
        board: existingStatusBoard,
        boardName: spec.name,
        flashMB:
          existingTimer?.status?.chip?.flashMB ||
          (existingStatusBoard === "waveshare_c5_wifi6_kit" ? 16 : existingStatusBoard === "xiao_c5" ? 8 : 4),
        reason: "Existing SlapRF firmware status",
      };
    }

    const existingBridge = await readPoeBridgeStatusOverWebSerial(port, 600).catch(() => null);
    if (existingBridge) {
      const isS3 = /S3/i.test(existingBridge.board);
      const classified = classifyPoeBoardFromHardwareProbe({
        bridgeBoard: existingBridge.board,
        securityChipId: isS3 ? 9 : 18,
        chipName: isS3 ? "ESP32-S3" : "ESP32-P4",
      });
      return {
        family: "p4",
        poeBoard: classified.poeBoard,
        boardName: classified.boardName,
        flashMB: classified.flashMB,
        reason: classified.reason,
      };
    }

    session = await openSession(port, () => undefined, abort.signal);
    const rawLoader = session.loader as unknown as {
      chip?: { CHIP_NAME?: string };
      getSecurityInfo?: (cache?: boolean) => Promise<{ chipId: number | null } | null>;
    };
    const sec = await rawLoader.getSecurityInfo?.().catch(() => null);
    const chipName = rawLoader.chip?.CHIP_NAME ?? "";
    const isP4OrS3 =
      sec?.chipId === 18 || /P4/i.test(chipName) || sec?.chipId === 9 || /S3/i.test(chipName);
    if (isP4OrS3) {
      const detectedPoe = await probePoeBoardInSession(session);
      await session.transport.disconnect().catch(() => undefined);
      session = null;
      await sleep(120);
      await rebootIntoApp(port);
      return {
        family: "p4",
        poeBoard: detectedPoe.poeBoard,
        boardName: detectedPoe.boardName,
        flashMB: detectedPoe.flashMB,
        reason: detectedPoe.reason,
      };
    }

    const detectedC5 = await probeHardwareBoardInSession(session);
    await session.transport.disconnect().catch(() => undefined);
    session = null;
    await sleep(120);
    await rebootIntoApp(port);
    return {
      family: "c5",
      board: detectedC5.board,
      boardName: detectedC5.boardName,
      flashMB: detectedC5.flashMB,
      reason: detectedC5.reason,
    };
  } catch (err) {
    throw friendlyError(err);
  } finally {
    if (session) {
      await session.transport.disconnect().catch(() => undefined);
    }
    void resumeServerConnection(hold);
  }
}

/**
 * Flashes the merged PoE Bridge image at offset 0x0 and verifies boot, automatically selecting
 * `slaprf-p4-poe-bridge.bin` for `ESP32-P4` or `slaprf-s3-eth-poe-bridge.bin` for `ESP32-S3`.
 */
export async function flashPoeBridgeWithEsptool(
  port: WebSerialPort,
  imageBytes: Uint8Array | null | undefined,
  onProgress: ProgressCallback,
  expectedChip?: PoeBridgeChip
): Promise<PoeBridgeReadout | null> {
  const emit = (stage: FlashProgress["stage"], percent: number, detail: string) =>
    onProgress({ stage, percent, detail } as FlashProgress);

  emit("connecting", 2, "Preparing USB serial port…");
  const hold = await pauseServerConnection();

  const abort = new AbortController();
  let session: Session | null = null;
  const unregister = registerFlashCanceler(() => {
    abort.abort();
    if (session) void session.transport.disconnect().catch(() => undefined);
  });

  try {
    emit("bootloader", 6, "Connecting to PoE Bridge ROM bootloader…");
    session = await openSession(
      port,
      (line) => {
        if (line.startsWith("__retry__")) {
          emit("connecting", 6, `Board not responding. Retrying (attempt ${line.slice(9)} of 3)…`);
        } else if (/Chip is/i.test(line)) {
          emit("bootloader", 8, line.trim());
        } else if (/Uploading stub/i.test(line)) {
          emit("bootloader", 10, "Uploading flasher stub…");
        } else if (/Stub running/i.test(line)) {
          emit("bootloader", 12, "Flasher stub running…");
        }
      },
      abort.signal
    );
    if (abort.signal.aborted) throw new Error("Cancelled.");

    const rawLoader = session.loader as unknown as {
      IS_STUB?: boolean;
      chip?: { CHIP_NAME?: string };
      getSecurityInfo?: () => Promise<{ chipId: number | null } | null>;
      readFlash?: (addr: number, size: number) => Promise<Uint8Array>;
    };
    const sec = await rawLoader.getSecurityInfo?.().catch(() => null);
    const chipName = rawLoader.chip?.CHIP_NAME ?? "";
    if (sec?.chipId === 23 || /C5/i.test(chipName)) {
      await session.transport.disconnect().catch(() => undefined);
      session = null;
      await sleep(120);
      await rebootIntoApp(port).catch(() => undefined);
      throw new Error(
        "Detected an ESP32-C5 board on this USB port. Go back to Step 2 and select C5 Board."
      );
    }
    const isS3 = sec?.chipId === 9 || /S3/i.test(chipName);
    const isP4 = sec?.chipId === 18 || /P4/i.test(chipName);
    if (!isS3 && !isP4 && (sec?.chipId != null || chipName)) {
      throw new Error(`Connected board is ${chipName || `chip ID ${sec?.chipId}`}, not a supported PoE Bridge.`);
    }
    if (expectedChip === "esp32p4" && isS3) {
      await session.transport.disconnect().catch(() => undefined);
      session = null;
      await sleep(120);
      await rebootIntoApp(port).catch(() => undefined);
      throw new Error(
        "Connected board is an ESP32-S3 (Waveshare ESP32-S3-ETH), not Waveshare ESP32-P4-WIFI6-POE-ETH. Go back to Step 2 and select S3-ETH Board."
      );
    }
    if (expectedChip === "esp32s3" && isP4) {
      await session.transport.disconnect().catch(() => undefined);
      session = null;
      await sleep(120);
      await rebootIntoApp(port).catch(() => undefined);
      throw new Error(
        "Connected board is an ESP32-P4, not Waveshare ESP32-S3-ETH. Go back to Step 2 and select P4 + C5 Board (or P4-POE-ETH Board)."
      );
    }
    if (isP4 && rawLoader.IS_STUB && typeof rawLoader.readFlash === "function") {
      const head20 = await rawLoader.readFlash(0x20000, 512).catch(() => null);
      if (head20 && head20.length > 32 && head20[0] === ESP_IMAGE_MAGIC) {
        const hdr = new TextDecoder("latin1").decode(head20).toLowerCase();
        if (hdr.includes("slaprf_p4nano")) {
          await session.transport.disconnect().catch(() => undefined);
          session = null;
          await sleep(120);
          await rebootIntoApp(port).catch(() => undefined);
          throw new Error(
            "Detected a Waveshare ESP32-P4-NANO-WIFI6-DB (ESP32-P4 + C5) board on this USB port. Go back to Step 2 and select P4 + C5 Board."
          );
        }
      }
    }

    const targetLabel = isS3 ? "ESP32-S3-ETH PoE Bridge" : "ESP32-P4 PoE Bridge";
    let resolvedBytes = imageBytes ?? null;
    if ((isS3 && expectedChip !== "esp32s3") || !resolvedBytes) {
      emit("reading", 13, `Loading ${targetLabel} firmware…`);
      const fetched = await fetchPoeBridgeFirmwareBin(isS3 ? "esp32s3" : "esp32p4");
      resolvedBytes = fetched.bytes;
    }

    const regions = flashRegions(resolvedBytes);
    const { totalBytes, kbTotal, prefixBytes } = summarizeFlashRegions(regions);
    emit("erasing", 14, `Erasing ${kbTotal} KB of SPI flash…`);
    let sawProgress = false;
    let erasePct = 14;
    const eraseTicker = window.setInterval(() => {
      if (!sawProgress && erasePct < 17) {
        erasePct++;
        emit("erasing", erasePct, `Erasing ${kbTotal} KB of SPI flash…`);
      }
    }, 400);
    try {
      await session.loader.writeFlash({
        fileArray: regions,
        flashMode: "keep",
        flashFreq: "keep",
        flashSize: "keep",
        eraseAll: false,
        compress: true,
        reportProgress: (idx, written, total) => {
          sawProgress = true;
          const fileFrac = total > 0 ? Math.min(1, written / total) : 0;
          const curBytes = (prefixBytes[idx] ?? 0) + fileFrac * (regions[idx]?.data.length ?? 0);
          const frac = totalBytes > 0 ? Math.min(1, curBytes / totalBytes) : 0;
          const pct = Math.min(94, Math.round(18 + frac * 76));
          emit("writing", pct, `Writing ${targetLabel} (${Math.round(frac * kbTotal)} / ${kbTotal} KB)…`);
        },
      });
    } finally {
      window.clearInterval(eraseTicker);
    }

    emit("rebooting", 95, `Rebooting ${targetLabel}…`);
    const isNativeUsbJtag = port.getInfo().usbVendorId === ESPRESSIF_USB_VID;
    if (isS3 && isNativeUsbJtag) {
      await session.transport.disconnect().catch(() => undefined);
      session = null;
      await sleep(200);
      await rebootIntoApp(port).catch(() => undefined);
    } else {
      await session.loader.after("hard_reset").catch(() => undefined);
      await session.transport.disconnect().catch(() => undefined);
      session = null;
      await sleep(250);
      // Ensure CH343P RTS/DTR lines are released cleanly to SPI flash boot (DTR=0, RTS=0)
      try {
        await port.open({ baudRate: 115200, bufferSize: 16384 });
        await setLines(port, false, true);
        await sleep(90);
        await setLines(port, false, false);
        await sleep(120);
        await port.close().catch(() => undefined);
      } catch {
        // ignore if port already closed
      }
    }

    emit("rebooting", 97, `Verifying ${targetLabel} over USB…`);
    await sleep(1400);
    const verified = await readPoeBridgeStatusOverWebSerial(port, 2000).catch(() => null);
    emit(
      "done",
      100,
      verified
        ? `PoE Bridge (${verified.board} · ${verified.fw}) flashed and verified.`
        : `${targetLabel} firmware flashed.`
    );
    return verified;
  } catch (err) {
    debugLog(`flashXiaoC5WithEsptool error: ${err instanceof Error ? `${err.message} | ${err.stack ?? ""}` : String(err)}`);
    if (session) {
      await session.transport.disconnect().catch(() => undefined);
      session = null;
      await sleep(120);
      await rebootIntoApp(port).catch(() => undefined);
    }
    if (abort.signal.aborted || (err instanceof Error && /^Cancelled\.?$/i.test(err.message))) {
      throw new Error("Cancelled.");
    }
    throw friendlyError(err);
  } finally {
    unregister();
    if (session) {
      await session.transport.disconnect().catch(() => undefined);
    }
    void resumeServerConnection(hold);
  }
}

export type AutoPoeFlashOutcome =
  | { kind: "timer"; detectedPoe: DetectedPoeBoard; result: FlashResult }
  | { kind: "poe_bridge"; detectedPoe: DetectedPoeBoard; verified: PoeBridgeReadout | null };

/**
 * Single-session auto-detect & flash for `PoE Timer` (`PoE Board = Auto-detect`):
 * - If `Waveshare ESP32-P4-NANO-WIFI6-DB` is connected, flashes the stamped `P4 + C5` timer image
 *   and waits for onboard `ESP32-C5` coprocessor sync.
 * - If `Waveshare ESP32-P4-WIFI6-POE-ETH` or `Waveshare ESP32-S3-ETH` is connected, automatically
 *   flashes the matching PoE Bridge firmware (`slaprf-p4-poe-bridge.bin` or `slaprf-s3-eth-poe-bridge.bin`).
 */
export async function flashAutoPoeDeviceWithEsptool(
  port: WebSerialPort,
  buildTimerImage: (existing: TimerReadout | null) => Promise<{ bytes: Uint8Array; label: string }>,
  onProgress: ProgressCallback,
  keepFingerprint: boolean,
  allowBridge = true
): Promise<AutoPoeFlashOutcome> {
  const emit = (stage: FlashProgress["stage"], percent: number, detail: string) =>
    onProgress({ stage, percent, detail } as FlashProgress);

  emit("connecting", 2, "Preparing USB serial port…");
  const hold = await pauseServerConnection();

  const abort = new AbortController();
  let session: Session | null = null;
  const unregister = registerFlashCanceler(() => {
    abort.abort();
    if (session) void session.transport.disconnect().catch(() => undefined);
  });

  try {
    emit("reading", 4, "Checking connected PoE board…");
    const existingTimer = await readIdentityOverWebSerial(port, 750).catch(() => null);
    const existingStatusBoard =
      existingTimer?.status?.board && KNOWN_STATUS_BOARDS.has(existingTimer.status.board)
        ? existingTimer.status.board
        : existingTimer?.status && !existingTimer.status.board
          ? "xiao_c5"
          : undefined;
    const existingBridge = !existingStatusBoard
      ? await readPoeBridgeStatusOverWebSerial(port, 600).catch(() => null)
      : null;
    if (abort.signal.aborted) throw new Error("Cancelled.");

    emit("bootloader", 6, "Connecting to ROM bootloader…");
    session = await openSession(
      port,
      (line) => {
        if (line.startsWith("__retry__")) {
          emit("connecting", 6, `Board not responding. Retrying (attempt ${line.slice(9)} of 3)…`);
        } else if (/Chip is/i.test(line)) {
          emit("bootloader", 8, line.trim());
        } else if (/Uploading stub/i.test(line)) {
          emit("bootloader", 10, "Uploading flasher stub…");
        } else if (/Stub running/i.test(line)) {
          emit("bootloader", 12, "Flasher stub running…");
        }
      },
      abort.signal
    );
    if (abort.signal.aborted) throw new Error("Cancelled.");

    const detectedPoe = await probePoeBoardInSession(session, {
      statusBoard: existingStatusBoard,
      bridgeBoard: existingBridge?.board,
    });

    if (detectedPoe.poeBoard === "p4_poe_bridge" || detectedPoe.poeBoard === "s3_eth_poe_bridge") {
      if (!allowBridge) {
        await session.transport.disconnect().catch(() => undefined);
        session = null;
        await sleep(120);
        await rebootIntoApp(port).catch(() => undefined);
        throw new Error(
          `Detected ${detectedPoe.boardName} (PoE Bridge), which bridges a Hub to Ethernet and cannot run as a wireless Spoke.`
        );
      }
      const isS3 = detectedPoe.poeBoard === "s3_eth_poe_bridge";
      const targetLabel = isS3 ? "ESP32-S3-ETH PoE Bridge" : "ESP32-P4 PoE Bridge";
      emit("reading", 13, `Auto-detected ${detectedPoe.boardName} · loading ${targetLabel} firmware…`);
      const fetched = await fetchPoeBridgeFirmwareBin(isS3 ? "esp32s3" : "esp32p4");
      const bridgeRegions = flashRegions(fetched.bytes);
      const bridgeSum = summarizeFlashRegions(bridgeRegions);
      const kbTotal = bridgeSum.kbTotal;
      emit("erasing", 14, `Erasing ${kbTotal} KB of SPI flash…`);
      let sawProgress = false;
      let erasePct = 14;
      const eraseTicker = window.setInterval(() => {
        if (!sawProgress && erasePct < 17) {
          erasePct++;
          emit("erasing", erasePct, `Erasing ${kbTotal} KB of SPI flash…`);
        }
      }, 400);
      try {
        await session.loader.writeFlash({
          fileArray: bridgeRegions,
          flashMode: "keep",
          flashFreq: "keep",
          flashSize: "keep",
          eraseAll: false,
          compress: true,
          reportProgress: (idx, written, total) => {
            sawProgress = true;
            const fileFrac = total > 0 ? Math.min(1, written / total) : 0;
            const curBytes = (bridgeSum.prefixBytes[idx] ?? 0) + fileFrac * (bridgeRegions[idx]?.data.length ?? 0);
            const frac = bridgeSum.totalBytes > 0 ? Math.min(1, curBytes / bridgeSum.totalBytes) : 0;
            const pct = Math.min(94, Math.round(18 + frac * 76));
            emit("writing", pct, `Writing ${targetLabel} (${Math.round(frac * kbTotal)} / ${kbTotal} KB)…`);
          },
        });
      } finally {
        window.clearInterval(eraseTicker);
      }

      emit("rebooting", 95, `Rebooting ${targetLabel}…`);
      const isNativeUsbJtag = port.getInfo().usbVendorId === ESPRESSIF_USB_VID;
      if (isS3 && isNativeUsbJtag) {
        await session.transport.disconnect().catch(() => undefined);
        session = null;
        await sleep(200);
        await rebootIntoApp(port).catch(() => undefined);
      } else {
        await session.loader.after("hard_reset").catch(() => undefined);
        await session.transport.disconnect().catch(() => undefined);
        session = null;
        await sleep(250);
        try {
          await port.open({ baudRate: 115200, bufferSize: 16384 });
          await setLines(port, false, true);
          await sleep(90);
          await setLines(port, false, false);
          await sleep(120);
          await port.close().catch(() => undefined);
        } catch {
          // ignore if port already closed
        }
      }

      emit("rebooting", 97, `Verifying ${targetLabel} over USB…`);
      await sleep(1400);
      const verified = await readPoeBridgeStatusOverWebSerial(port, 2000).catch(() => null);
      emit(
        "done",
        100,
        verified
          ? `PoE Bridge (${verified.board} · ${verified.fw}) flashed and verified.`
          : `${targetLabel} firmware flashed.`
      );
      return { kind: "poe_bridge", detectedPoe, verified };
    }

    // `waveshare_p4_nano_wifi6_db` all-in-one PoE Timer
    emit("bootloader", 13, `Auto-detected ${detectedPoe.boardName} (${detectedPoe.reason}) · preparing image…`);
    const built = await buildTimerImage(existingTimer);
    let image = built.bytes;
    let fingerprintKept = false;
    if (keepFingerprint) {
      const fp = (existingTimer?.fingerprint || "").toUpperCase();
      if (fp && fp !== "00000000" && fp !== "00000001") {
        image = await withFingerprint(image, fp);
        fingerprintKept = true;
      }
    }

    const regions = flashRegions(image);
    const { totalBytes, kbTotal, prefixBytes } = summarizeFlashRegions(regions);
    emit("erasing", 14, `Erasing ${kbTotal} KB of SPI flash…`);
    let sawProgress = false;
    let erasePct = 14;
    const eraseTicker = window.setInterval(() => {
      if (!sawProgress && erasePct < 17) {
        erasePct++;
        emit("erasing", erasePct, `Erasing ${kbTotal} KB of SPI flash…`);
      }
    }, 400);
    try {
      await session.loader.writeFlash({
        fileArray: regions,
        flashMode: "keep",
        flashFreq: "keep",
        flashSize: "keep",
        eraseAll: false,
        compress: true,
        reportProgress: (idx, written, total) => {
          sawProgress = true;
          const fileFrac = total > 0 ? Math.min(1, written / total) : 0;
          const curBytes = (prefixBytes[idx] ?? 0) + fileFrac * (regions[idx]?.data.length ?? 0);
          const frac = totalBytes > 0 ? Math.min(1, curBytes / totalBytes) : 0;
          const pct = Math.min(94, Math.round(18 + frac * 76));
          emit("writing", pct, `Writing ${built.label} (${Math.round(frac * kbTotal)} / ${kbTotal} KB)…`);
        },
      });
    } finally {
      window.clearInterval(eraseTicker);
    }

    emit("rebooting", 95, `Rebooting ${detectedPoe.boardName}…`);
    await session.transport.disconnect().catch(() => undefined);
    session = null;
    await sleep(200);
    await rebootIntoApp(port);

    const written = parseSlaprfConfigBlock(image);
    const verified = await waitForP4NanoCoprocessorSync(
      port,
      written,
      built.label,
      detectedPoe.boardName,
      emit,
      abort.signal
    ).catch(() => null);
    if (verified && written && verified.fingerprint && written.fingerprint) {
      if (verified.fingerprint.toUpperCase() !== written.fingerprint.toUpperCase()) {
        throw new Error(
          `Flash finished, but the board reports fingerprint ${verified.fingerprint} instead of ${written.fingerprint}. Try flashing again.`
        );
      }
    }
    emit(
      "done",
      100,
      verified ? `${built.label} flashed and verified.` : `${built.label} flashed. The board did not answer the readback yet.`
    );
    const detectedBoard: DetectedHardwareBoard = {
      board: "waveshare_p4_nano_wifi6_db",
      boardName: detectedPoe.boardName,
      flashMB: detectedPoe.flashMB,
      source: detectedPoe.source,
      reason: detectedPoe.reason,
    };
    const base: TimerReadout = written ?? {
      chip: `${detectedPoe.boardName} (RISC-V 240 MHz)`,
      role: "spoke",
      timerLabel: built.label,
      frequenciesMHz: [],
      firmwareVersion: "",
      fingerprint: "",
    };
    return {
      kind: "timer",
      detectedPoe,
      result: { ...base, ...(verified ?? {}), fingerprintKept, verified, detectedBoard },
    };
  } catch (err) {
    debugLog(`flashXiaoC5WithEsptool error: ${err instanceof Error ? `${err.message} | ${err.stack ?? ""}` : String(err)}`);
    if (session) {
      await session.transport.disconnect().catch(() => undefined);
      session = null;
      await sleep(120);
      await rebootIntoApp(port).catch(() => undefined);
    }
    if (abort.signal.aborted || (err instanceof Error && /^Cancelled\.?$/i.test(err.message))) {
      throw new Error("Cancelled.");
    }
    throw friendlyError(err);
  } finally {
    unregister();
    if (session) {
      await session.transport.disconnect().catch(() => undefined);
    }
    void resumeServerConnection(hold);
  }
}

/* ---- Erase ---------------------------------------------------------------------------------- */

/** One-shot erase of the entire SPI flash of the board on `port`, then closes the port. */
export async function eraseXiaoC5WithEsptool(port: WebSerialPort, onProgress: ProgressCallback): Promise<void> {
  const emit = (stage: FlashProgress["stage"], percent: number, detail: string) =>
    onProgress({ stage, percent, detail } as FlashProgress);

  emit("connecting", 4, "Preparing USB port…");
  const hold = await pauseServerConnection();

  const abort = new AbortController();
  let session: Session | null = null;
  const unregister = registerFlashCanceler(() => {
    abort.abort();
    if (session) void session.transport.disconnect().catch(() => undefined);
  });
  try {
    emit("bootloader", 10, "Connecting to ESP32-C5 ROM bootloader…");
    session = await openSession(
      port,
      (line) => {
        if (line.startsWith("__retry__")) {
          emit("connecting", 10, `Board not responding. Retrying (attempt ${line.slice(9)} of 3)…`);
        } else if (/Stub running/i.test(line)) {
          emit("bootloader", 20, "Flasher stub running…");
        }
      },
      abort.signal
    );
    let pct = 25;
    emit("erasing", pct, "Erasing entire SPI flash (takes up to 30 seconds)…");
    const ticker = window.setInterval(() => {
      if (pct < 90) {
        pct += 2;
        emit("erasing", pct, "Erasing entire SPI flash (takes up to 30 seconds)…");
      }
    }, 700);
    try {
      await session.loader.eraseFlash();
    } finally {
      window.clearInterval(ticker);
    }
    emit("rebooting", 96, "Rebooting XIAO ESP32-C5…");
    await session.transport.disconnect().catch(() => undefined);
    session = null;
    await sleep(200);
    await rebootIntoApp(port);
    emit("done", 100, "Board flash erased.");
  } catch (err) {
    if (abort.signal.aborted) throw new Error("Erase cancelled.");
    throw friendlyError(err);
  } finally {
    unregister();
    if (session) {
      await session.transport.disconnect().catch(() => undefined);
    }
    void resumeServerConnection(hold);
  }
}

/* ---- Automation hook ---------------------------------------------------------------------------
 * `window.__slaprfEsptool` lets scripts (Chrome DevTools Protocol, tests) drive the real WebSerial
 * flasher without clicking through the UI. It only uses ports this site was already granted
 * (`navigator.serial.getPorts()`), so it never opens the browser's port chooser on its own.
 */
interface EsptoolAutomationResult {
  ok: boolean;
  error?: string;
  ms: number;
  result?: unknown;
  progress: string[];
  log: string[];
}

async function grantedEspPort(index?: number): Promise<WebSerialPort> {
  const api = webSerial();
  if (!api) {
    if (!capabilitiesSnapshot().portable) {
      throw new Error("WebSerial is not available in this browser.");
    }
    const ports = await fetchBackendUsbPorts(false);
    if (ports.length === 0) {
      throw new Error("No ESP32-C5 detected on USB.");
    }
    if (typeof index === "number") {
      if (!ports[index]) throw new Error(`No ESP32-C5 port at index ${index} (have ${ports.length}).`);
      return new BackendRawWebSerialPort(ports[index]);
    }
    if (ports.length > 1) {
      throw new Error(`${ports.length} ESP32-C5 ports detected; pass { index } to choose one.`);
    }
    return new BackendRawWebSerialPort(ports[0]);
  }
  const ports = (await api.getPorts()).filter((p) => {
    const vid = p.getInfo().usbVendorId;
    return vid === ESPRESSIF_USB_VID || vid === WCH_USB_VID;
  });
  if (ports.length === 0) {
    throw new Error("No granted SlapRF USB port. Click a Flasher button once and pick the board in Chrome's chooser.");
  }
  if (typeof index === "number") {
    if (!ports[index]) throw new Error(`No granted SlapRF USB port at index ${index} (have ${ports.length}).`);
    return ports[index];
  }
  if (ports.length > 1) {
    throw new Error(`${ports.length} granted SlapRF USB ports; pass { index } to choose one.`);
  }
  return ports[0];
}

async function runAutomation(
  index: number | undefined,
  task: (port: WebSerialPort, onProgress: ProgressCallback) => Promise<unknown>
): Promise<string> {
  const t0 = performance.now();
  const progress: string[] = [];
  const logStart = esptoolLog.length;
  const onProgress: ProgressCallback = (p) => {
    const line = `[${String(Math.round(p.percent)).padStart(3)}%] ${p.stage}: ${p.detail}`;
    if (progress[progress.length - 1] !== line) progress.push(line);
  };
  const out: EsptoolAutomationResult = { ok: false, ms: 0, progress, log: [] };
  try {
    const port = await grantedEspPort(index);
    out.result = (await task(port, onProgress)) ?? null;
    out.ok = true;
  } catch (err) {
    out.error = err instanceof Error ? err.message : String(err);
  }
  out.ms = Math.round(performance.now() - t0);
  out.log = esptoolLog.slice(logStart);
  return JSON.stringify(out);
}

if (typeof window !== "undefined") {
  (window as unknown as { __slaprfEsptool: unknown }).__slaprfEsptool = {
    /** Lists WebSerial ports this site was granted. */
    ports: async () => {
      const api = webSerial();
      if (!api) return "[]";
      const ports = await api.getPorts();
      return JSON.stringify(ports.map((p) => p.getInfo()));
    },
    /** Reads the identity of the single granted ESP32-C5. Returns a JSON report. */
    read: (opts: { index?: number } = {}) =>
      runAutomation(opts.index, async (port) => {
        const hold = await pauseServerConnection();
        try {
          return await readIdentityWithRetry(port, 2, true);
        } finally {
          void resumeServerConnection(hold);
        }
      }),
    /** Flashes `role`/`label` (default Spoke T1) to the single granted ESP32-C5. Returns a JSON report. */
    flash: (
      opts: {
        index?: number;
        role?: "hub" | "spoke";
        label?: string;
        keepFingerprint?: boolean;
        /** Stamp this exact fingerprint (8 hex digits), e.g. to restore a half-flashed board. */
        fingerprint?: string;
        frequenciesMHz?: number[];
        /** Hub only: "usb", "network" (ESP32-P4-NANO-WIFI6-DB), "ble", or "wifi". */
        hubLink?: "usb" | "ble" | "wifi" | "network";
        board?: TimerBoard;
      } = {}
    ) =>
      runAutomation(opts.index, async (port, onProgress) => {
        const role = opts.role === "hub" ? "hub" : "spoke";
        const label = (opts.label || (role === "hub" ? "H1" : "T1")).trim();
        const hubLink =
          role === "hub" && (opts.hubLink === "ble" || opts.hubLink === "wifi" || opts.hubLink === "network")
            ? opts.hubLink
            : "usb";
        const built = await buildOrPatchFirmwareBin({
          role,
          timerLabel: label,
          board: opts.board,
          hubLink,
          fingerprint: /^[0-9a-f]{8}$/i.test(opts.fingerprint || "") ? opts.fingerprint!.toUpperCase() : generateFingerprint(),
          frequenciesMHz: opts.frequenciesMHz?.length
            ? opts.frequenciesMHz.slice(0, 8)
            : [5658, 5695, 5732, 5769, 5806, 5843, 5880, 5917],
        });
        const keep = opts.fingerprint ? false : opts.keepFingerprint !== false;
        return flashXiaoC5WithEsptool(port, built.bytes, label, onProgress, keep);
      }),
    /** Flashes the matching PoE Bridge firmware (`ESP32-P4` or `ESP32-S3`) onto `portName` via Go USB-raw bridge. */
    flashPoeBridgePort: async (portName: string) => {
      const t0 = performance.now();
      const progress: string[] = [];
      const logStart = esptoolLog.length;
      const onProgress: ProgressCallback = (p) => {
        const line = `[${String(Math.round(p.percent)).padStart(3)}%] ${p.stage}: ${p.detail}`;
        if (progress[progress.length - 1] !== line) progress.push(line);
      };
      const out: EsptoolAutomationResult = { ok: false, ms: 0, progress, log: [] };
      try {
        const port = new BackendRawWebSerialPort({
          name: portName,
          product: "PoE Bridge",
          isEspressif: false,
        });
        out.result = await flashPoeBridgeWithEsptool(port, null, onProgress);
        out.ok = true;
      } catch (err) {
        out.error = err instanceof Error ? err.message : String(err);
      }
      out.ms = Math.round(performance.now() - t0);
      out.log = esptoolLog.slice(logStart);
      return JSON.stringify(out);
    },
    /** Erases the whole SPI flash of the single granted ESP32-C5. Returns a JSON report. */
    erase: (opts: { index?: number } = {}) =>
      runAutomation(opts.index, (port, onProgress) => eraseXiaoC5WithEsptool(port, onProgress)),
    /** Reboots the single granted ESP32-C5 into its flashed app. */
    reboot: (opts: { index?: number } = {}) => runAutomation(opts.index, (port) => rebootIntoApp(port)),
    /** Recent raw esptool-js log lines. */
    log: () => esptoolLog.join("\n"),
  };
}
