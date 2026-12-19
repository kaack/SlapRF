import { StreamEnvelope, TimerTelemetryFrame } from "../types/models";
import { BootState, enginePersistence } from "./engine_persistence";
import { ApiTransport, HttpMethod } from "./transport";

export function unwrapApiErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown };
      if (typeof parsed.error === "string" && parsed.error.trim().length > 0) {
        return parsed.error.trim();
      }
    } catch {
      // Keep raw body text
    }
  }
  return trimmed;
}

export interface SlaprfWasmBridge {
  request(
    method: string,
    url: string,
    body?: string,
    headers?: Record<string, string>
  ): { status: number; headers?: Record<string, string>; body: string };
  onStream(cb: ((envelopeJson: string) => void) | null): void;
  /** Binary telemetry batches (see `decodeTelemetryBatch`); when set, telemetry skips `onStream`. */
  onTelemetry?(cb: ((batch: Uint8Array) => void) | null): void;
  setRunning(running: boolean): void;
  ingestHubPacket?(bytes: Uint8Array): number;
  /** Many Hub frames in one call, packed as `[len u8][frame bytes]` records. */
  ingestHubPackets?(packed: Uint8Array): number;
  onHubCommand?(cb: ((pkt: Uint8Array) => void) | null): void;
  onHubTextCommand?(cb: ((cmd: string) => void) | null): void;
  pushHubChannels?(): void;
  setSimHubUsbConnected?(connected: boolean): void;
  onSimHubUsbBytes?(cb: ((raw: Uint8Array) => void) | null): void;
  flushSimHubHellos?(): Uint8Array;
  setSimTimerDiagState?(
    timerId: number,
    rfEnabled: boolean,
    emergencyMode: boolean,
    scanLive: boolean,
    chanMask: number
  ): void;
  getSimTimerRssi?(timerId: number): number[] | null;
  exportSimState?(): string;
  restoreSimState?(jsonStr: string): boolean;
  exportRealState?(): string;
  restoreRealState?(jsonStr: string): boolean;
  laprfClientOpen?(timerId: number, label: string): number;
  laprfClientData?(timerId: number, chunk: Uint8Array): void;
  laprfClientClose?(timerId: number): void;
  laprfClientSyncAll?(): void;
  onLaprfClientOut?(cb: ((timerId: number, chunk: Uint8Array) => void) | null): void;
  laprfClientSnapshots?(): string;
  rhClientOpen?(timerId: number, label: string): number;
  rhClientConnected?(timerId: number): void;
  rhClientFeed?(timerId: number, sioFrame: string): void;
  rhClientClose?(timerId: number): void;
  rhClientSyncAll?(): void;
  onRhClientOut?(cb: ((timerId: number, sioFrame: string) => void) | null): void;
  rhClientSnapshots?(): string;
}

declare global {
  interface Window {
    Go?: new () => {
      importObject: WebAssembly.Imports;
      run(instance: WebAssembly.Instance): Promise<void>;
    };
    slaprfWasm?: SlaprfWasmBridge;
    __slaprfWasmOnReady?: (wasm: SlaprfWasmBridge) => void;
    __slaprfBootStatus?: (detail: string, pct?: number) => void;
    /** Persisted engine state handed to the Go runtime at startup (read once by cmd/slaprf-wasm). */
    __slaprfBootState?: BootState;
  }
}

/**
 * Decodes a binary telemetry batch from `cmd/slaprf-wasm` (little-endian):
 * header `[version=1 u8][rssiCount u8][count u16]`, then `count` records of
 * `[timerId u8][pad u8][batteryMv u16][seqNum u32][timestampUs f64][noiseFloorDbm f32][rssi f32 × rssiCount]`.
 * Replaces one JSON envelope per sample (Go json.Marshal + JSON.parse at up to ~700 samples/s).
 */
export function decodeTelemetryBatch(bytes: Uint8Array): TimerTelemetryFrame[] {
  if (bytes.length < 4 || bytes[0] !== 1) return [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rssiCount = bytes[1];
  const count = view.getUint16(2, true);
  const out: TimerTelemetryFrame[] = [];
  let o = 4;
  for (let i = 0; i < count; i++) {
    if (o + 20 > bytes.length) break;
    const hasRaw = (bytes[o + 1] & 1) !== 0;
    const recLen = 20 + (hasRaw ? 8 : 4) * rssiCount;
    if (o + recLen > bytes.length) break;
    const rssi: number[] = new Array(rssiCount);
    for (let k = 0; k < rssiCount; k++) {
      // float32 -> shortest-ish decimal, like the JSON encoding of the Go float32 did
      rssi[k] = Math.round(view.getFloat32(o + 20 + 4 * k, true) * 1e4) / 1e4;
    }
    let rawRssi: number[] | undefined;
    if (hasRaw) {
      rawRssi = new Array(rssiCount);
      const rawOff = o + 20 + 4 * rssiCount;
      for (let k = 0; k < rssiCount; k++) {
        rawRssi[k] = Math.round(view.getFloat32(rawOff + 4 * k, true) * 1e4) / 1e4;
      }
    }
    out.push({
      timerId: bytes[o],
      seqNum: view.getUint32(o + 4, true),
      timestampUs: view.getFloat64(o + 8, true),
      rssi,
      hasRawRssi: hasRaw || undefined,
      rawRssi,
      batteryMv: view.getUint16(o + 2, true),
      noiseFloorDbm: Math.round(view.getFloat32(o + 16, true) * 1e4) / 1e4,
    });
    o += recLen;
  }
  return out;
}

/**
 * In-browser WebAssembly transport backed by `cmd/slaprf-wasm` (`slaprf.wasm`).
 * Shares the exact same Go `internal/domain`, `internal/dsp`, `internal/tracker`,
 * `internal/ingest`, and `internal/api` packages as the Go tests and tools.
 */
export class WasmSimTransport implements ApiTransport {
  private readyPromise: Promise<SlaprfWasmBridge> | null = null;
  private streamCallback: ((msg: StreamEnvelope) => void) | null = null;
  private hubCommandCallback: ((pkt: Uint8Array) => void) | null = null;
  private hubTextCommandCallback: ((cmd: string) => void) | null = null;
  private simRunning = true;

  public setSimRunning(running: boolean): void {
    this.simRunning = running;
    if (window.slaprfWasm) {
      window.slaprfWasm.setRunning(running);
    }
  }

  private ensureReady(): Promise<SlaprfWasmBridge> {
    if (window.slaprfWasm) {
      return Promise.resolve(window.slaprfWasm);
    }
    if (this.readyPromise) {
      return this.readyPromise;
    }
    this.readyPromise = this.bootWasm().catch((err) => {
      this.readyPromise = null;
      throw err;
    });
    return this.readyPromise;
  }

  private async bootWasm(): Promise<SlaprfWasmBridge> {
    // Read the persisted engine state from IndexedDB in parallel with the wasm download.
    const bootStatePromise = enginePersistence.loadBootState();
    const previewRev = (window as { __SLAPRF_PREVIEW_REV__?: string }).__SLAPRF_PREVIEW_REV__;
    const wasmExecUrl = previewRev ? `./wasm/wasm_exec.preview.js?v=${previewRev}` : "./wasm/wasm_exec.js?v=301";
    window.__slaprfBootStatus?.("Loading WebAssembly runtime…", 18);
    if (!window.Go) {
      await new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = wasmExecUrl;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error(`Failed to load ${wasmExecUrl}`));
        document.head.appendChild(script);
      });
    }

    window.__slaprfBootStatus?.("Downloading SlapRF 5.8 GHz timing engine…", 28);
    const go = new window.Go!();
    const wasmUrl = previewRev ? `./wasm/slaprf.preview.wasm?v=${previewRev}` : "./wasm/slaprf.wasm?v=301";

    const response = await fetch(wasmUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${wasmUrl} (${response.status})`);
    }

    const contentLength = Number(response.headers.get("Content-Length") ?? 0);
    const expectedTotal = contentLength > 0 ? contentLength : 8_224_489;
    let wasmBuffer: ArrayBuffer;

    if (response.body && typeof response.body.getReader === "function") {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          const dlRatio = Math.min(1, loaded / expectedTotal);
          const pct = Math.round(28 + dlRatio * 48);
          const mb = (loaded / (1024 * 1024)).toFixed(1);
          window.__slaprfBootStatus?.(`Downloading 5.8 GHz timing engine (${mb} MB)…`, pct);
        }
      }
      const combined = new Uint8Array(loaded);
      let offset = 0;
      for (const c of chunks) {
        combined.set(c, offset);
        offset += c.byteLength;
      }
      wasmBuffer = combined.buffer;
    } else {
      wasmBuffer = await response.arrayBuffer();
    }

    window.__slaprfBootStatus?.("Compiling WebAssembly & pre-warming track simulator…", 82);
    // Yield one frame so the browser paints the updated status before WebAssembly.instantiate,
    // with an unthrottled MessageChannel fallback so backgrounded tabs (where rAF and setTimeout
    // are throttled) never stall boot.
    await Promise.race([
      new Promise((r) => requestAnimationFrame(r)),
      new Promise<void>((r) => {
        const mc = new MessageChannel();
        mc.port1.onmessage = () => r();
        mc.port2.postMessage(0);
      }),
    ]);

    const instantiated = await WebAssembly.instantiate(wasmBuffer, go.importObject);
    const instance = instantiated.instance;

    const readyWait = new Promise<SlaprfWasmBridge>((resolve) => {
      window.__slaprfWasmOnReady = (bridge) => resolve(bridge);
    });

    // The Go runtime restores both engines from this before starting the simulator, so the very
    // first /v1/state already contains the saved data (no empty-state flash, no prewarm waste).
    window.__slaprfBootStatus?.("Hydrating track state…", 90);
    window.__slaprfBootState = await bootStatePromise;

    // Start the Go WASM runtime (registers window.slaprfWasm and invokes __slaprfWasmOnReady).
    void go.run(instance);

    if (!window.slaprfWasm) {
      await Promise.race([
        readyWait,
        (async () => {
          for (let i = 0; i < 600 && !window.slaprfWasm; i++) {
            await new Promise((r) => setTimeout(r, 25));
          }
        })(),
      ]);
    }

    if (!window.slaprfWasm) {
      throw new Error("slaprfWasm failed to initialize");
    }

    // Boot state has been consumed by Go; drop the (potentially large) strings.
    delete window.__slaprfBootState;
    // Writes start only now: the engines hold the restored state, never the empty defaults.
    enginePersistence.attach(window.slaprfWasm);
    if (this.hubCommandCallback) {
      window.slaprfWasm.onHubCommand?.(this.hubCommandCallback);
    }
    if (this.hubTextCommandCallback) {
      window.slaprfWasm.onHubTextCommand?.(this.hubTextCommandCallback);
    }
    if (this.streamCallback) {
      this.bindStream(window.slaprfWasm, this.streamCallback);
    }
    return window.slaprfWasm;
  }

  private bindStream(wasm: SlaprfWasmBridge, onEnvelope: (msg: StreamEnvelope) => void): void {
    wasm.setRunning(this.simRunning);
    // Telemetry (not persisted) arrives as binary batches — one per WASM ingest call — and is
    // handed to the store synchronously, so a sample reaches the live views' next animation frame.
    wasm.onTelemetry?.((batch: Uint8Array) => {
      try {
        const frames = decodeTelemetryBatch(batch);
        for (let i = 0; i < frames.length; i++) {
          onEnvelope({ type: "telemetry", payload: frames[i] });
        }
      } catch (err) {
        console.error("[WasmSimTransport] telemetry decode error:", err);
      }
    });
    wasm.onStream((raw: string) => {
      try {
        const env = JSON.parse(raw) as StreamEnvelope;
        if (env.type !== "telemetry") {
          enginePersistence.onStreamEvent(env.type, env.payload, this.simRunning);
        }
        onEnvelope(env);
      } catch (err) {
        console.error("[WasmSimTransport] stream parse error:", err);
      }
    });
  }

  public async request<T = unknown>(method: HttpMethod, url: string, body?: unknown): Promise<T> {
    const wasm = await this.ensureReady();
    wasm.setRunning(this.simRunning);
    const res = wasm.request(method, url, body !== undefined && method !== "GET" ? JSON.stringify(body) : "");
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`WASM ${method} ${url} failed (${res.status}): ${unwrapApiErrorMessage(res.body)}`);
    }
    if (method !== "GET") {
      enginePersistence.notePost();
    }
    return (res.body ? JSON.parse(res.body) : {}) as T;
  }

  public async requestText(method: HttpMethod, url: string, body?: unknown): Promise<string> {
    const wasm = await this.ensureReady();
    wasm.setRunning(this.simRunning);
    const res = wasm.request(method, url, body !== undefined && method !== "GET" ? JSON.stringify(body) : "");
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`WASM ${method} ${url} failed (${res.status}): ${unwrapApiErrorMessage(res.body)}`);
    }
    if (method !== "GET") {
      enginePersistence.notePost();
    }
    return res.body;
  }

  public ingestHubPacket(bytes: Uint8Array): number {
    if (!window.slaprfWasm || typeof window.slaprfWasm.ingestHubPacket !== "function") {
      return 0;
    }
    enginePersistence.noteRealActivity();
    return window.slaprfWasm.ingestHubPacket(bytes);
  }

  /**
   * Ingests every Hub frame of one USB read (`[len u8][frame]` records) with a single WASM call;
   * falls back to one `ingestHubPacket` call per frame on an older engine build.
   */
  public ingestHubPackets(packed: Uint8Array, _count?: number): number {
    const wasm = window.slaprfWasm;
    if (!wasm) return 0;
    enginePersistence.noteRealActivity();
    if (typeof wasm.ingestHubPackets === "function") {
      return wasm.ingestHubPackets(packed);
    }
    if (typeof wasm.ingestHubPacket !== "function") return 0;
    let n = 0;
    for (let o = 0; o < packed.length; o += 1 + packed[o]) {
      n += wasm.ingestHubPacket(packed.subarray(o + 1, o + 1 + packed[o]));
    }
    return n;
  }

  public onHubCommand(cb: ((pkt: Uint8Array) => void) | null): void {
    this.hubCommandCallback = cb;
    if (window.slaprfWasm && typeof window.slaprfWasm.onHubCommand === "function") {
      window.slaprfWasm.onHubCommand(cb);
    }
  }

  public onHubTextCommand(cb: ((cmd: string) => void) | null): void {
    this.hubTextCommandCallback = cb;
    if (window.slaprfWasm && typeof window.slaprfWasm.onHubTextCommand === "function") {
      window.slaprfWasm.onHubTextCommand(cb);
    }
  }

  public pushHubChannels(): void {
    window.slaprfWasm?.pushHubChannels?.();
  }

  public isStreamConnected(): boolean {
    return Boolean(this.streamCallback && window.slaprfWasm);
  }

  public connectStream(onEnvelope: (msg: StreamEnvelope) => void): void {
    this.streamCallback = onEnvelope;
    void this.ensureReady()
      .then((wasm) => {
        if (this.streamCallback === onEnvelope) {
          this.bindStream(wasm, onEnvelope);
        }
      })
      .catch((err) => {
        console.error("[WasmSimTransport] stream boot error:", err);
      });
  }

  public disconnectStream(): void {
    this.streamCallback = null;
    if (window.slaprfWasm) {
      // Mode switch / pagehide: persist whatever the active engine changed since the last save.
      enginePersistence.flushNow();
      window.slaprfWasm.onTelemetry?.(null);
      window.slaprfWasm.onStream(null);
      window.slaprfWasm.setRunning(false);
    }
  }

  /** Live simulator state JSON (engine + options) straight from the WASM engine. */
  public async exportSimStateJson(): Promise<string> {
    const wasm = await this.ensureReady();
    return wasm.exportSimState?.() ?? "";
  }

  /** Restores the simulator engine; the caller persists via `enginePersistence.reconcileNow()`. */
  public async importSimStateJson(jsonStr: string): Promise<boolean> {
    const wasm = await this.ensureReady();
    const ok = wasm.restoreSimState?.(jsonStr) ?? false;
    if (ok) enginePersistence.notePost();
    return ok;
  }

  /** Live real-engine `PersistedEngineState` JSON straight from the WASM engine. */
  public async exportRealStateJson(): Promise<string> {
    const wasm = await this.ensureReady();
    return wasm.exportRealState?.() ?? "";
  }

  /** Restores the real engine; the caller persists via `enginePersistence.reconcileNow()`. */
  public async importRealStateJson(jsonStr: string): Promise<boolean> {
    const wasm = await this.ensureReady();
    const ok = wasm.restoreRealState?.(jsonStr) ?? false;
    if (ok) enginePersistence.notePost();
    return ok;
  }
}