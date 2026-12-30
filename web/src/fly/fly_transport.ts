/**
 * Dual-mode Binary BFF Transport for SlapRF Fly:
 *
 * 1. Track Wi-Fi Native Mode (`http://<timer-ip>:8090/fly/`):
 *    Talks same-origin HTTP directly to `GET /v1/radio/frame` & `POST /v1/radio:frame` with `cid=fly-<tabId>`.
 *    If Radio Link is disabled on the Go server (`403`), reports `"radio_link_disabled"` cleanly instead
 *    of falling back to simulated demo state.
 *
 * 2. Public Online Demo Mode (`https://slaprf.fly` / `https://slaprf.app/fly/` / `-browser`):
 *    Joins `BroadcastChannel("slaprf.link.wasm_rpc.v1")` to sync live with open `slaprf.app` and
 *    `slaprf.link` tabs, or boots `../wasm/slaprf.wasm` locally when opened standalone.
 */

import { deriveElrsUidHex } from "../core/elrs_uid";
import {
  decodeRadioFrame,
  DecodedRadioFrame,
  encodeRadioCommandFrame,
  RADIO_FRAME_LEN,
} from "./radio_bff_codec";

export const SLAPRF_LINK_RPC_CHANNEL = "slaprf.link.wasm_rpc.v1";

export type FlyRuntimeMode =
  | "probing"
  | "native_server"
  | "radio_link_disabled"
  | "booting_wasm"
  | "synced_app_tab"
  | "self_wasm";

export interface DemoPilotPreset {
  id: string;
  callsign: string;
  phrase: string;
  uid: string;
  unpaired?: boolean;
}

export const DEMO_PILOT_PRESETS: readonly DemoPilotPreset[] = [
  { id: "oneeye", callsign: "OneEye", phrase: "oneeyefpv", uid: deriveElrsUidHex("oneeyefpv") },
  { id: "faerry", callsign: "FAERRY", phrase: "faerryfpv", uid: deriveElrsUidHex("faerryfpv") },
  { id: "mewo", callsign: "MeWo", phrase: "mewofpv", uid: deriveElrsUidHex("mewofpv") },
  { id: "din", callsign: "Din", phrase: "dinfpv", uid: deriveElrsUidHex("dinfpv") },
  { id: "unpaired", callsign: "Guest", phrase: "newpilotfpv", uid: deriveElrsUidHex("newpilotfpv"), unpaired: true },
];

interface WasmBridgeLike {
  request(
    method: string,
    url: string,
    body?: string,
    headers?: Record<string, string>
  ): { status: number; headers?: Record<string, string>; body: string };
  requestBytes?(
    method: string,
    url: string,
    body?: Uint8Array | null,
    headers?: Record<string, string>
  ): { status: number; headers?: Record<string, string>; bodyBytes: Uint8Array };
  setRunning(running: boolean): void;
  exportSimState?(): string;
}

declare global {
  interface Window {
    Go?: new () => {
      importObject: WebAssembly.Imports;
      run(instance: WebAssembly.Instance): Promise<void>;
    };
    slaprfWasm?: WasmBridgeLike;
    __slaprfWasmOnReady?: (wasm: WasmBridgeLike) => void;
    __slaprfBootState?: { sim?: string };
  }
}

async function peekSavedIndexedDbSimState(): Promise<string | undefined> {
  if (typeof indexedDB === "undefined") return undefined;
  const isPreview = typeof window !== "undefined" && window.location.pathname.startsWith("/preview/");
  const dbName = isPreview ? "slaprf-preview" : "slaprf";
  return new Promise<string | undefined>((resolve) => {
    let abortedUpgrade = false;
    let settled = false;
    const finish = (val?: string) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(undefined), 500);
    try {
      const req = indexedDB.open(dbName);
      req.onupgradeneeded = () => {
        abortedUpgrade = true;
        try {
          req.transaction?.abort();
        } catch {
          // ignore
        }
      };
      req.onerror = () => {
        window.clearTimeout(timer);
        finish(undefined);
      };
      req.onsuccess = () => {
        const db = req.result;
        if (abortedUpgrade || !db.objectStoreNames.contains("kv")) {
          db.close();
          window.clearTimeout(timer);
          finish(undefined);
          return;
        }
        try {
          const tx = db.transaction("kv", "readonly");
          const getReq = tx.objectStore("kv").get("sim.state");
          getReq.onsuccess = () => {
            window.clearTimeout(timer);
            const doc = getReq.result as { json?: unknown } | undefined;
            db.close();
            finish(typeof doc?.json === "string" && doc.json.length > 0 ? doc.json : undefined);
          };
          getReq.onerror = () => {
            window.clearTimeout(timer);
            db.close();
            finish(undefined);
          };
        } catch {
          window.clearTimeout(timer);
          db.close();
          finish(undefined);
        }
      };
    } catch {
      window.clearTimeout(timer);
      finish(undefined);
    }
  });
}

export class FlyBffClient {
  public readonly clientId: string;
  private mode: FlyRuntimeMode = "probing";
  private readonly modeListeners = new Set<(mode: FlyRuntimeMode) => void>();
  private detectPromise: Promise<"native" | "wasm"> | null = null;
  private channel: BroadcastChannel | null = null;
  private remoteHostId: string | null = null;
  private remoteHostRole: "app" | "link" | null = null;
  private localWasm: WasmBridgeLike | null = null;
  private localWasmPromise: Promise<WasmBridgeLike> | null = null;
  private isLocalHostActive = false;
  private demoSeeded = false;
  private simLinkOffline = false;
  private targetUrl = "";
  private rxCount = 0;
  private txCount = 0;
  private lastByteLen = 0;
  private simMode = false;
  private serverArmed: boolean | null = null;
  private authEnabled = false;
  private selfClaimAllowed = true;
  private readonly simStateListeners = new Set<() => void>();
  private seq = 1;
  private rpcSeq = 0;
  private readonly pendingRpc = new Map<
    string,
    {
      resolve: (res: { status: number; headers: Record<string, string>; body: Uint8Array }) => void;
      reject: (err: Error) => void;
      timer: number;
    }
  >();

  constructor(opts?: { forceMode?: "native" | "wasm"; simSlot?: string; targetUrl?: string }) {
    let qSlot = "";
    let qTarget = "";
    if (typeof window !== "undefined" && window.location) {
      try {
        const sp = new URLSearchParams(window.location.search);
        qSlot = (sp.get("simSlot") || "").trim().toUpperCase();
        qTarget = (sp.get("simTarget") || "").trim();
      } catch {
        // ignore
      }
    }
    const resolvedSlot = (opts?.simSlot ?? qSlot).trim().toUpperCase();
    this.clientId = resolvedSlot
      ? `fly-sim-${resolvedSlot}`
      : `fly-${Math.random().toString(36).slice(2, 10)}`;
    this.targetUrl = (opts?.targetUrl ?? qTarget).trim();

    if (opts?.forceMode === "native") {
      this.mode = "native_server";
      this.detectPromise = Promise.resolve("native");
    } else if (opts?.forceMode === "wasm") {
      this.mode = "booting_wasm";
      this.detectPromise = Promise.resolve("wasm");
    }
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(SLAPRF_LINK_RPC_CHANNEL);
      this.channel.onmessage = (ev: MessageEvent) => this.handleChannelMessage(ev.data);
      if (typeof window !== "undefined") {
        window.addEventListener("pagehide", () => {
          if (this.isLocalHostActive) {
            try {
              this.channel?.postMessage({ type: "host_bye", hostId: this.clientId });
            } catch {
              // ignore
            }
          }
        });
      }
      this.postChannel({ type: "discover", clientId: this.clientId });
    }
  }

  public destroy(): void {
    for (const p of this.pendingRpc.values()) {
      window.clearTimeout(p.timer);
    }
    this.pendingRpc.clear();
    try {
      this.channel?.close();
    } catch {
      // ignore
    }
    this.channel = null;
  }

  public getMode(): FlyRuntimeMode {
    return this.mode;
  }

  public isDemoMode(): boolean {
    return this.mode === "booting_wasm" || this.mode === "synced_app_tab" || this.mode === "self_wasm";
  }

  public isSimMode(): boolean {
    return this.simMode;
  }

  public getServerArmed(): boolean | null {
    return this.serverArmed;
  }

  public isAuthEnabled(): boolean {
    return this.authEnabled;
  }

  public isSelfClaimAllowed(): boolean {
    return !this.authEnabled && this.selfClaimAllowed;
  }

  public setSimLinkOffline(offline: boolean): void {
    this.simLinkOffline = offline;
  }

  public isSimLinkOffline(): boolean {
    return this.simLinkOffline;
  }

  public setTargetUrl(url: string): void {
    const next = url.trim();
    if (this.targetUrl === next) return;
    this.targetUrl = next;
  }

  public getStats(): { rxCount: number; txCount: number; lastByteLen: number } {
    return {
      rxCount: this.rxCount,
      txCount: this.txCount,
      lastByteLen: this.lastByteLen,
    };
  }

  public onSimStateChange(fn: () => void): () => void {
    this.simStateListeners.add(fn);
    return () => this.simStateListeners.delete(fn);
  }

  private applyMetaHeaders(
    getHeader: (lowerName: string) => string | null | undefined
  ): void {
    let changed = false;
    const simRaw = getHeader("x-slaprf-sim");
    if (simRaw === "1" || simRaw === "0") {
      const nextSim = simRaw === "1";
      if (this.simMode !== nextSim) {
        this.simMode = nextSim;
        changed = true;
      }
    }
    const armRaw = getHeader("x-slaprf-armed");
    if (armRaw === "1" || armRaw === "0") {
      const nextArm = armRaw === "1";
      if (this.serverArmed !== nextArm) {
        this.serverArmed = nextArm;
        changed = true;
      }
    }
    const authRaw = getHeader("x-slaprf-auth");
    if (authRaw === "1" || authRaw === "0") {
      const nextAuth = authRaw === "1";
      if (this.authEnabled !== nextAuth) {
        this.authEnabled = nextAuth;
        changed = true;
      }
    }
    const selfRaw = getHeader("x-slaprf-self-claim");
    if (selfRaw === "1" || selfRaw === "0") {
      const nextSelf = selfRaw === "1";
      if (this.selfClaimAllowed !== nextSelf) {
        this.selfClaimAllowed = nextSelf;
        changed = true;
      }
    }
    if (changed) {
      for (const fn of this.simStateListeners) {
        try {
          fn();
        } catch {
          // ignore
        }
      }
    }
  }

  public onModeChange(fn: (mode: FlyRuntimeMode) => void): () => void {
    this.modeListeners.add(fn);
    return () => this.modeListeners.delete(fn);
  }

  private setMode(next: FlyRuntimeMode): void {
    if (this.mode === next) return;
    this.mode = next;
    for (const fn of this.modeListeners) {
      try {
        fn(next);
      } catch {
        // ignore
      }
    }
  }

  private nextSeq(): number {
    this.seq = (this.seq % 250) + 1;
    return this.seq;
  }

  private postChannel(payload: Record<string, unknown>): void {
    try {
      this.channel?.postMessage(payload);
    } catch {
      // ignore
    }
  }

  private handleChannelMessage(raw: unknown): void {
    if (!raw || typeof raw !== "object") return;
    const msg = raw as Record<string, unknown>;

    if (msg.type === "discover" && msg.clientId !== this.clientId) {
      if (this.isLocalHostActive && this.localWasm) {
        this.postChannel({ type: "host_ready", hostId: this.clientId, hostRole: "link" });
      }
      return;
    }

    if (msg.type === "host_ready" && typeof msg.hostId === "string" && msg.hostId !== this.clientId) {
      const role = msg.hostRole === "app" ? "app" : "link";
      if (role === "app") {
        if (this.isLocalHostActive && this.localWasm) {
          const simJson = this.localWasm.exportSimState?.() ?? "";
          if (simJson) {
            this.postChannel({
              type: "handoff_sim_state",
              targetHostId: msg.hostId,
              simStateJson: simJson,
            });
          }
          this.isLocalHostActive = false;
          try {
            this.localWasm.setRunning(false);
          } catch {
            // ignore
          }
        }
        this.remoteHostId = msg.hostId;
        this.remoteHostRole = "app";
        if (this.mode !== "native_server" && this.mode !== "radio_link_disabled") {
          this.setMode("synced_app_tab");
        }
      } else if (!this.isLocalHostActive && this.remoteHostRole !== "app") {
        this.remoteHostId = msg.hostId;
        this.remoteHostRole = "link";
        if (this.mode !== "native_server" && this.mode !== "radio_link_disabled") {
          this.setMode("synced_app_tab");
        }
      }
      return;
    }

    if (msg.type === "host_bye" && typeof msg.hostId === "string") {
      if (this.remoteHostId === msg.hostId) {
        this.remoteHostId = null;
        this.remoteHostRole = null;
        this.postChannel({ type: "discover", clientId: this.clientId });
      }
      return;
    }

    if (msg.type === "rpc_req" && this.isLocalHostActive && this.localWasm) {
      if (msg.targetHostId && msg.targetHostId !== this.clientId) return;
      const reqId = typeof msg.reqId === "string" ? msg.reqId : "";
      if (!reqId) return;
      const method = typeof msg.method === "string" ? msg.method.toUpperCase() : "GET";
      const url = typeof msg.url === "string" ? msg.url : "/v1/state";
      const headers =
        msg.headers && typeof msg.headers === "object" ? (msg.headers as Record<string, string>) : undefined;
      const body =
        msg.body instanceof Uint8Array
          ? msg.body
          : ArrayBuffer.isView(msg.body)
            ? new Uint8Array(msg.body.buffer, msg.body.byteOffset, msg.body.byteLength)
            : null;
      const res = this.execLocalWasm(this.localWasm, method, url, body, headers);
      this.postChannel({
        type: "rpc_res",
        reqId,
        hostId: this.clientId,
        status: res.status,
        headers: res.headers,
        body: res.bodyBytes,
      });
      return;
    }

    if (msg.type === "rpc_res" && typeof msg.reqId === "string") {
      const pending = this.pendingRpc.get(msg.reqId);
      if (!pending) return;
      this.pendingRpc.delete(msg.reqId);
      window.clearTimeout(pending.timer);
      const status = typeof msg.status === "number" ? msg.status : 200;
      const bytes =
        msg.body instanceof Uint8Array
          ? msg.body
          : ArrayBuffer.isView(msg.body)
            ? new Uint8Array(msg.body.buffer, msg.body.byteOffset, msg.body.byteLength)
            : new Uint8Array(0);
      const hdrs: Record<string, string> = {};
      if (msg.headers && typeof msg.headers === "object") {
        for (const [k, v] of Object.entries(msg.headers as Record<string, unknown>)) {
          if (typeof v === "string") hdrs[k.toLowerCase()] = v;
        }
      }
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      pending.resolve({ status, headers: hdrs, body: copy });
    }
  }

  public async detectBackend(force = false): Promise<"native" | "wasm"> {
    if (force || this.mode === "radio_link_disabled") {
      this.detectPromise = null;
    }
    if (this.detectPromise) return this.detectPromise;
    this.detectPromise = (async () => {
      try {
        const ctrl = new AbortController();
        const t = window.setTimeout(() => ctrl.abort(), 4500);
        const probeHeaders: Record<string, string> = {
          Accept: "application/octet-stream, application/json",
          "X-SlapRF-Client": this.clientId,
        };
        if (this.targetUrl) {
          probeHeaders["X-EdgeTX-Target"] = this.targetUrl;
        }
        const res = await window.fetch(
          `/v1/radio/frame?p=0x23&o=128&cid=${encodeURIComponent(this.clientId)}`,
          {
            method: "GET",
            headers: probeHeaders,
            cache: "no-store",
            signal: ctrl.signal,
          }
        );
        window.clearTimeout(t);
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if (
          res.status === 200 &&
          (ct.includes("application/octet-stream") || ct.includes("application/json"))
        ) {
          this.setMode("native_server");
          return "native";
        }
        if (res.status === 403 && ct.includes("application/json")) {
          this.detectPromise = null;
          this.setMode("radio_link_disabled");
          return "native";
        }
      } catch {
        // Static host (slaprf.fly / GitHub Pages / -browser)
      }
      this.setMode("booting_wasm");
      return "wasm";
    })();
    return this.detectPromise;
  }

  private execLocalWasm(
    wasm: WasmBridgeLike,
    method: string,
    url: string,
    body: Uint8Array | null,
    headers?: Record<string, string>
  ): { status: number; headers: Record<string, string>; bodyBytes: Uint8Array } {
    if (typeof wasm.requestBytes === "function") {
      const r = wasm.requestBytes(method, url, body, headers);
      return {
        status: r.status,
        headers: r.headers ?? {},
        bodyBytes: r.bodyBytes instanceof Uint8Array ? r.bodyBytes : new Uint8Array(0),
      };
    }
    const strBody = body ? new TextDecoder().decode(body) : "";
    const r = wasm.request(method, url, strBody, headers);
    return {
      status: r.status,
      headers: r.headers ?? {},
      bodyBytes: new TextEncoder().encode(r.body ?? ""),
    };
  }

  private seedDemoPilots(wasm: WasmBridgeLike): void {
    if (this.demoSeeded) return;
    this.demoSeeded = true;
    try {
      wasm.request(
        "PATCH",
        "/v1/radio-link/config",
        JSON.stringify({ enabled: true, mobileEnabled: true, allowPilotSelfClaim: true }),
        {
          "Content-Type": "application/json",
        }
      );
      const st = wasm.request("GET", "/v1/state");
      if (st.status === 200 && st.body) {
        const parsed = JSON.parse(st.body) as {
          pilots?: Array<Record<string, unknown>>;
          practiceState?: { sessions?: Array<{ active?: boolean; paused?: boolean }> };
          practice?: { sessions?: Array<{ active?: boolean; paused?: boolean }> };
          raceState?: { lifecycle?: string };
        };
        const pilots = Array.isArray(parsed.pilots) ? parsed.pilots : [];
        let changed = false;
        for (let i = 0; i < Math.min(4, pilots.length) && i < DEMO_PILOT_PRESETS.length - 1; i++) {
          const preset = DEMO_PILOT_PRESETS[i];
          const p = pilots[i];
          if (!p.elrsRadioUid) {
            p.elrsRadioUid = preset.uid;
            changed = true;
          }
        }
        if (changed) {
          wasm.request("PUT", "/v1/pilots", JSON.stringify({ pilots }), {
            "Content-Type": "application/json",
          });
        }
        const pracSessions = parsed.practiceState?.sessions ?? parsed.practice?.sessions ?? [];
        const hasLivePrac = Boolean(pracSessions.some((s) => s.active && !s.paused));
        const hasLiveRace = parsed.raceState?.lifecycle === "active";
        if (!hasLivePrac && !hasLiveRace) {
          if (!pracSessions.length) {
            wasm.request(
              "POST",
              "/v1/practice/sessions",
              JSON.stringify({ name: "Open Practice" }),
              { "Content-Type": "application/json" }
            );
          }
          wasm.request(
            "POST",
            "/v1/practice/sessions/current:start",
            JSON.stringify({ preemptOngoing: true }),
            { "Content-Type": "application/json" }
          );
        }
      }
      wasm.setRunning(true);
    } catch {
      // Best-effort demo seeding
    }
  }

  private async ensureLocalWasm(): Promise<WasmBridgeLike> {
    if (this.localWasm) {
      this.localWasm.setRunning(true);
      this.isLocalHostActive = true;
      this.setMode("self_wasm");
      this.postChannel({ type: "host_ready", hostId: this.clientId, hostRole: "link" });
      return this.localWasm;
    }
    if (this.localWasmPromise) return this.localWasmPromise;

    this.setMode("booting_wasm");
    this.localWasmPromise = (async () => {
      const savedSimPromise = peekSavedIndexedDbSimState();
      const isPreview = window.location.pathname.startsWith("/preview/");
      const wasmExecUrl = isPreview ? "../wasm/wasm_exec.preview.js" : "../wasm/wasm_exec.js";
      const wasmBinUrl = isPreview ? "../wasm/slaprf.preview.wasm" : "../wasm/slaprf.wasm";

      if (!window.Go) {
        await new Promise<void>((resolve, reject) => {
          const script = document.createElement("script");
          script.src = wasmExecUrl;
          script.onload = () => resolve();
          script.onerror = () => reject(new Error(`Failed to load ${wasmExecUrl}`));
          document.head.appendChild(script);
        });
      }

      const go = new window.Go!();
      const resp = await window.fetch(wasmBinUrl);
      if (!resp.ok) {
        throw new Error(`Failed to fetch ${wasmBinUrl} (${resp.status})`);
      }
      const buf = await resp.arrayBuffer();
      const inst = await WebAssembly.instantiate(buf, go.importObject);

      const readyWait = new Promise<WasmBridgeLike>((resolve) => {
        window.__slaprfWasmOnReady = (bridge) => resolve(bridge);
      });
      const savedSim = await savedSimPromise;
      if (savedSim) {
        window.__slaprfBootState = { sim: savedSim };
      }
      void go.run(inst.instance);

      if (!window.slaprfWasm) {
        await Promise.race([
          readyWait,
          (async () => {
            for (let i = 0; i < 400 && !window.slaprfWasm; i++) {
              await new Promise((r) => window.setTimeout(r, 25));
            }
          })(),
        ]);
      }
      delete window.__slaprfBootState;
      if (!window.slaprfWasm) {
        throw new Error("SlapRF Demo WASM engine failed to initialize");
      }

      this.localWasm = window.slaprfWasm;
      if (this.remoteHostId && this.remoteHostRole === "app") {
        this.isLocalHostActive = false;
        this.localWasm.setRunning(false);
        this.setMode("synced_app_tab");
      } else {
        this.isLocalHostActive = true;
        this.seedDemoPilots(this.localWasm);
        this.setMode("self_wasm");
        this.postChannel({ type: "host_ready", hostId: this.clientId, hostRole: "link" });
      }
      return this.localWasm;
    })().catch((err) => {
      this.localWasmPromise = null;
      this.detectPromise = null;
      throw err;
    });

    return this.localWasmPromise;
  }

  private async waitForRemoteHost(waitMs: number): Promise<string | null> {
    if (this.remoteHostId) return this.remoteHostId;
    if (!this.channel) return null;
    this.postChannel({ type: "discover", clientId: this.clientId });
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      if (this.remoteHostId) return this.remoteHostId;
      await new Promise((r) => window.setTimeout(r, 20));
    }
    return this.remoteHostId;
  }

  private sendRemoteRpc(
    hostId: string,
    method: string,
    url: string,
    headers: Record<string, string>,
    body: Uint8Array | null,
    timeoutMs = 1100
  ): Promise<{ status: number; headers: Record<string, string>; body: Uint8Array }> {
    return new Promise((resolve, reject) => {
      const reqId = `${this.clientId}-r-${++this.rpcSeq}`;
      const timer = window.setTimeout(() => {
        this.pendingRpc.delete(reqId);
        if (this.remoteHostId === hostId) {
          this.remoteHostId = null;
          this.remoteHostRole = null;
        }
        reject(new Error("Remote WASM RPC timeout"));
      }, timeoutMs);
      this.pendingRpc.set(reqId, { resolve, reject, timer });
      this.postChannel({
        type: "rpc_req",
        reqId,
        targetHostId: hostId,
        method,
        url,
        headers,
        body,
      });
    });
  }

  private async requestBinary(
    method: "GET" | "POST",
    url: string,
    uidHex: string,
    body?: Uint8Array
  ): Promise<Uint8Array> {
    if (this.simLinkOffline) {
      throw new Error("Simulated link offline");
    }
    const backend = await this.detectBackend();
    this.txCount++;
    const recordRx = (bytes: Uint8Array): Uint8Array => {
      this.rxCount++;
      this.lastByteLen = bytes.byteLength;
      return bytes;
    };
    const headers: Record<string, string> = {
      "X-SlapRF-Client": this.clientId,
    };
    if (method === "POST") {
      headers["Content-Type"] = "application/octet-stream";
    }
    if (uidHex) {
      headers["X-SlapRF-UID"] = uidHex;
    }
    if (this.targetUrl) {
      headers["X-EdgeTX-Target"] = this.targetUrl;
    }

    if (backend === "native") {
      const res = await window.fetch(url, {
        method,
        headers,
        body: body ? (body as unknown as BodyInit) : undefined,
        cache: "no-store",
      });
      if (res.status === 403) {
        this.setMode("radio_link_disabled");
        throw new Error("Mobile Link is disabled on the SlapRF server.");
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      if (this.mode === "radio_link_disabled") {
        this.setMode("native_server");
      }
      this.applyMetaHeaders((k) => res.headers.get(k));
      const buf = await res.arrayBuffer();
      return recordRx(new Uint8Array(buf));
    }

    // Demo WASM mode (`https://slaprf.fly` or `-browser`)
    if (!this.isLocalHostActive) {
      const hostId = this.remoteHostId || (await this.waitForRemoteHost(140));
      if (hostId) {
        try {
          const r = await this.sendRemoteRpc(hostId, method, url, headers, body ?? null);
          if (r.status >= 400) throw new Error(`WASM RPC ${r.status}`);
          this.setMode("synced_app_tab");
          this.applyMetaHeaders((k) => r.headers[k]);
          return recordRx(r.body);
        } catch {
          // Fall through to self-hosted WASM
        }
      }
    }

    const wasm = await this.ensureLocalWasm();
    if (!this.isLocalHostActive && this.remoteHostId) {
      const r = await this.sendRemoteRpc(this.remoteHostId, method, url, headers, body ?? null);
      this.applyMetaHeaders((k) => r.headers[k]);
      return recordRx(r.body);
    }
    const r = this.execLocalWasm(wasm, method, url, body ?? null, headers);
    if (r.status >= 400) {
      throw new Error(`WASM ${r.status}`);
    }
    this.applyMetaHeaders((k) => r.headers?.[k]);
    return recordRx(r.bodyBytes);
  }

  public async pollPage(page: number, offset: number, uidHex: string): Promise<DecodedRadioFrame> {
    const q = new URLSearchParams({
      p: `0x${(page & 0xff).toString(16)}`,
      o: String(offset & 0xff),
      cid: this.clientId,
    });
    if (uidHex) q.set("uid", uidHex);
    const bytes = await this.requestBinary("GET", `/v1/radio/frame?${q.toString()}`, uidHex);
    if (bytes.length < RADIO_FRAME_LEN) {
      throw new Error(`Short radio frame (${bytes.length} B)`);
    }
    return decodeRadioFrame(bytes);
  }

  public async sendCommand(
    page: number,
    offset: number,
    uidHex: string,
    cmd: number,
    arg0 = 0,
    arg1 = 0,
    extraAscii = ""
  ): Promise<DecodedRadioFrame> {
    const seq = this.nextSeq();
    const frame = encodeRadioCommandFrame(seq, cmd, arg0, arg1, extraAscii);
    const q = new URLSearchParams({
      p: `0x${(page & 0xff).toString(16)}`,
      o: String(offset & 0xff),
      cid: this.clientId,
    });
    if (uidHex) q.set("uid", uidHex);
    const bytes = await this.requestBinary("POST", `/v1/radio:frame?${q.toString()}`, uidHex, frame);
    if (bytes.length < RADIO_FRAME_LEN) {
      throw new Error(`Short radio response (${bytes.length} B)`);
    }
    return decodeRadioFrame(bytes);
  }
}
