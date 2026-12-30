// Browser Demo & Multi-Tab BroadcastChannel RPC Bridge for `slaprf.app/link`.
//
// Enables simulated EdgeTX handsets at `/link/` to run 100% client-side on GitHub Pages
// (or `cmd/devserver -browser`), sharing a single live `slaprf.wasm` timing engine across
// unlimited browser tabs (`slaprf.app` + multiple `slaprf.app/link` handset tabs), while
// keeping standalone Go Studio (`cmd/edgetx-sim` on `:8095`) and Portable server mode
// (`http://localhost:8090/link`) 100% native when a Go `/v1/*` backend is present.

import { deriveElrsUidHex } from "./constants";

export const SLAPRF_LINK_RPC_CHANNEL = "slaprf.link.wasm_rpc.v1";
const TAB_SESSION_CONFIG_KEY = "slaprf.link.tab_config.v1";

export type LinkEngineMode = "studio" | "native_server" | "booting_wasm" | "synced_app_tab" | "self_wasm";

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
  restoreSimState?(jsonStr: string): boolean;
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

export function isLinkDemoRoute(): boolean {
  if (typeof window === "undefined") return false;
  const p = window.location.pathname || "";
  if (p === "/link" || p.startsWith("/link/") || p.endsWith("/link") || p.includes("/link/")) {
    return true;
  }
  try {
    const q = new URLSearchParams(window.location.search);
    return q.get("demo") === "1";
  } catch {
    return false;
  }
}

export function resolveSimScriptsUrl(): string {
  return isLinkDemoRoute() ? "./scripts.json" : "/api/scripts";
}

export function resolveSimSoundUrl(filename: string): string {
  const enc = encodeURIComponent(filename);
  if (typeof window !== "undefined" && (window as unknown as { __SLAPRF_EDGETX_PIP_CONFIG?: unknown }).__SLAPRF_EDGETX_PIP_CONFIG) {
    return `/__edgetx_sim/snd/${enc}`;
  }
  return isLinkDemoRoute() ? `./snd/${enc}` : `/api/snd/${enc}`;
}

export function resolveDefaultSlaprfAppUrl(): string {
  if (!isLinkDemoRoute() || typeof window === "undefined") {
    return "http://127.0.0.1:8090";
  }
  // Strip trailing `/link` or `/link/...` so `/preview/link/` resolves to `/preview` and `/link/` resolves to origin.
  const origin = window.location.origin;
  const p = window.location.pathname || "/";
  const linkIdx = p.indexOf("/link");
  const prefix = linkIdx > 0 ? p.slice(0, linkIdx) : "";
  return `${origin}${prefix}`;
}

export function resolveFlyEmbedUrl(params: URLSearchParams): string {
  if (typeof window === "undefined") {
    return `/fly/?${params.toString()}`;
  }
  const p = window.location.pathname || "/";
  const linkIdx = p.indexOf("/link");
  const prefix = linkIdx > 0 ? p.slice(0, linkIdx) : "";
  const qs = params.toString();
  return qs ? `${prefix}/fly/?${qs}` : `${prefix}/fly/`;
}

export function normalizeSlaprfTargetUrl(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed || trimmed.toLowerCase() === "auto") return "";
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const u = new URL(withScheme);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    if (!u.hostname) return "";
    if (u.protocol === "http:" && !u.port) {
      u.port = "8090";
    }
    return `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
}

function isNonLoopbackHttpTarget(baseUrl: string): { match: boolean; port: string } {
  try {
    const u = new URL(baseUrl);
    if (u.protocol !== "http:") return { match: false, port: "8090" };
    const h = u.hostname.toLowerCase();
    if (h === "127.0.0.1" || h === "localhost" || h === "[::1]" || h === "::1") {
      return { match: false, port: u.port || "8090" };
    }
    return { match: true, port: u.port || "8090" };
  } catch {
    return { match: false, port: "8090" };
  }
}

export function getSimConfigStorage(): Storage {
  if (isLinkDemoRoute() && typeof window !== "undefined" && window.sessionStorage) {
    return window.sessionStorage;
  }
  return window.localStorage;
}

export function getSimConfigStorageKey(defaultKey: string): string {
  return isLinkDemoRoute() ? TAB_SESSION_CONFIG_KEY : defaultKey;
}

export function getSimSdStorage(): Storage {
  if (isLinkDemoRoute() && typeof window !== "undefined" && window.sessionStorage) {
    return window.sessionStorage;
  }
  return window.localStorage;
}

const MULTI_TAB_UID_POOL: Array<{ uid: string; phrase: string; formFactor: string; labelA: string }> = [
  { uid: deriveElrsUidHex("oneeyefpv"), phrase: "oneeyefpv", formFactor: "tx16s_color", labelA: "Radio #1 · OneEye" },
  { uid: deriveElrsUidHex("faerryfpv"), phrase: "faerryfpv", formFactor: "boxer_mono", labelA: "Radio #2 · FAERRY" },
  { uid: deriveElrsUidHex("mewofpv"), phrase: "mewofpv", formFactor: "tx16s_color", labelA: "Radio #3 · MeWo" },
  { uid: deriveElrsUidHex("dinfpv"), phrase: "dinfpv", formFactor: "boxer_mono", labelA: "Radio #4 · Din" },
  { uid: deriveElrsUidHex("bigramonfpv"), phrase: "bigramonfpv", formFactor: "tx16s_color", labelA: "Radio #5 · BigRamon" },
  { uid: deriveElrsUidHex("red5fpv"), phrase: "red5fpv", formFactor: "boxer_mono", labelA: "Radio #6 · Red5" },
  { uid: deriveElrsUidHex("swampdogfpv"), phrase: "swampdogfpv", formFactor: "tx16s_color", labelA: "Radio #7 · SwampDog" },
  { uid: deriveElrsUidHex("morbidfpv"), phrase: "morbidfpv", formFactor: "boxer_mono", labelA: "Radio #8 · Morbid" },
];

function generateRandomUnicastUidHex(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[0] &= ~0x01; // ExpressLRS UID byte 0 is always even (unicast)
  let hex = "";
  for (let i = 0; i < 6; i++) hex += bytes[i].toString(16).padStart(2, "0").toUpperCase();
  return hex;
}

/**
 * Reads saved simulator state from `slaprf` IndexedDB WITHOUT triggering schema creation
 * if `slaprf.app` has never opened yet (aborts `onupgradeneeded` so `storage_idb.ts` remains
 * the sole owner of IndexedDB store creation).
 */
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
    const timer = window.setTimeout(() => finish(undefined), 600);
    try {
      const req = indexedDB.open(dbName);
      req.onupgradeneeded = () => {
        abortedUpgrade = true;
        try {
          req.transaction?.abort();
        } catch {
          // Ignore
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

class LinkDemoRuntime {
  public readonly tabId = `link-${Math.random().toString(36).slice(2, 10)}`;
  private channel: BroadcastChannel | null = null;
  private mode: LinkEngineMode = isLinkDemoRoute() ? "booting_wasm" : "studio";
  private modeListeners: Array<(mode: LinkEngineMode) => void> = [];
  private backendDetectPromise: Promise<"native" | "wasm"> | null = null;

  private remoteHostId: string | null = null;
  private remoteHostRole: "app" | "link" | null = null;
  private localWasm: WasmBridgeLike | null = null;
  private localWasmPromise: Promise<WasmBridgeLike> | null = null;
  private isLocalHostActive = false;

  private pendingRpc = new Map<
    string,
    {
      resolve: (res: Response) => void;
      reject: (err: Error) => void;
      timer: number;
    }
  >();
  private peerUidCollectors = new Map<string, Set<string>>();
  private activeSlotUidsProvider: (() => string[]) | null = null;
  private reqSeq = 0;

  constructor() {
    if (typeof BroadcastChannel !== "undefined" && isLinkDemoRoute()) {
      this.channel = new BroadcastChannel(SLAPRF_LINK_RPC_CHANNEL);
      this.channel.onmessage = (ev: MessageEvent) => this.handleChannelMessage(ev.data);
      if (typeof window !== "undefined") {
        window.addEventListener("pagehide", () => {
          if (this.isLocalHostActive) {
            try {
              this.channel?.postMessage({ type: "host_bye", hostId: this.tabId });
            } catch {
              // Ignore
            }
          }
        });
      }
      this.postChannel({ type: "discover", clientId: this.tabId });
    }
  }

  public getMode(): LinkEngineMode {
    return this.mode;
  }

  public onModeChange(cb: (mode: LinkEngineMode) => void): () => void {
    this.modeListeners.push(cb);
    return () => {
      this.modeListeners = this.modeListeners.filter((fn) => fn !== cb);
    };
  }

  private setMode(next: LinkEngineMode): void {
    if (this.mode === next) return;
    this.mode = next;
    for (const cb of this.modeListeners) {
      try {
        cb(next);
      } catch {
        // Ignore listener errors
      }
    }
  }

  public setSlotUidsProvider(fn: () => string[]): void {
    this.activeSlotUidsProvider = fn;
  }

  public async queryPeerTabUids(timeoutMs = 65): Promise<Set<string>> {
    const collected = new Set<string>();
    if (!this.channel) return collected;
    const queryId = `${this.tabId}-q-${++this.reqSeq}`;
    this.peerUidCollectors.set(queryId, collected);
    this.postChannel({ type: "peer_uids_query", queryId, senderId: this.tabId });
    await new Promise((r) => window.setTimeout(r, timeoutMs));
    this.peerUidCollectors.delete(queryId);
    return collected;
  }

  public async allocateFreshTabSlots(
    slotA: { uidHex: string; label: string; formFactor: string; bindingPhrase?: string },
    opts: { hasSavedTabConfig: boolean; pinnedA: boolean; pinnedFormA: boolean }
  ): Promise<void> {
    if (!isLinkDemoRoute() || opts.hasSavedTabConfig) {
      return;
    }
    const usedUids = await this.queryPeerTabUids(65);

    const pickNext = (): { uid: string; phrase: string; formFactor: string; labelA: string } => {
      for (const cand of MULTI_TAB_UID_POOL) {
        if (!usedUids.has(cand.uid)) {
          usedUids.add(cand.uid);
          return cand;
        }
      }
      const phrase = `guest${Math.floor(100 + Math.random() * 900)}fpv`;
      const uid = deriveElrsUidHex(phrase);
      usedUids.add(uid);
      return {
        uid,
        phrase,
        formFactor: "tx16s_color",
        labelA: `Radio · ${uid.slice(0, 4)}`,
      };
    };

    if (!opts.pinnedA) {
      const choiceA = pickNext();
      slotA.uidHex = choiceA.uid;
      slotA.bindingPhrase = choiceA.phrase;
      if (!opts.pinnedFormA) {
        slotA.formFactor = choiceA.formFactor;
      }
      slotA.label = choiceA.labelA;
    }
  }

  private postChannel(payload: Record<string, unknown>): void {
    try {
      this.channel?.postMessage(payload);
    } catch {
      // Ignore closed channel
    }
  }

  private handleChannelMessage(raw: unknown): void {
    if (!raw || typeof raw !== "object") return;
    const msg = raw as Record<string, unknown>;

    if (msg.type === "peer_uids_query" && msg.senderId !== this.tabId) {
      const queryId = typeof msg.queryId === "string" ? msg.queryId : "";
      const uids = this.activeSlotUidsProvider ? this.activeSlotUidsProvider() : [];
      if (queryId && uids.length > 0) {
        this.postChannel({ type: "peer_uids_reply", queryId, senderId: this.tabId, uids });
      }
      return;
    }

    if (msg.type === "peer_uids_reply" && typeof msg.queryId === "string") {
      const set = this.peerUidCollectors.get(msg.queryId);
      if (set && Array.isArray(msg.uids)) {
        for (const u of msg.uids) {
          if (typeof u === "string" && u.length === 12) set.add(u.toUpperCase());
        }
      }
      return;
    }

    if (msg.type === "discover" && msg.clientId !== this.tabId) {
      if (this.isLocalHostActive && this.localWasm) {
        this.postChannel({ type: "host_ready", hostId: this.tabId, hostRole: "link" });
      }
      return;
    }

    if (msg.type === "host_ready" && typeof msg.hostId === "string" && msg.hostId !== this.tabId) {
      const role = msg.hostRole === "app" ? "app" : "link";
      // Main `slaprf.app` tab ("app") always supersedes a self-hosted `/link` tab!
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
            // Ignore
          }
        }
        this.remoteHostId = msg.hostId;
        this.remoteHostRole = "app";
        this.setMode("synced_app_tab");
      } else if (!this.isLocalHostActive && this.remoteHostRole !== "app") {
        this.remoteHostId = msg.hostId;
        this.remoteHostRole = "link";
        this.setMode("synced_app_tab");
      }
      return;
    }

    if (msg.type === "host_bye" && typeof msg.hostId === "string") {
      if (this.remoteHostId === msg.hostId) {
        this.remoteHostId = null;
        this.remoteHostRole = null;
        this.postChannel({ type: "discover", clientId: this.tabId });
      }
      return;
    }

    if (msg.type === "rpc_req" && this.isLocalHostActive && this.localWasm) {
      if (msg.targetHostId && msg.targetHostId !== this.tabId) return;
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
        hostId: this.tabId,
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
      const hdrs =
        msg.headers && typeof msg.headers === "object" ? (msg.headers as Record<string, string>) : {};
      const bytes =
        msg.body instanceof Uint8Array
          ? msg.body
          : ArrayBuffer.isView(msg.body)
            ? new Uint8Array(msg.body.buffer, msg.body.byteOffset, msg.body.byteLength)
            : new Uint8Array(0);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      pending.resolve(new Response(copy.buffer, { status, headers: hdrs }));
    }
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

  private async detectBackendMode(): Promise<"native" | "wasm"> {
    if (this.backendDetectPromise) return this.backendDetectPromise;
    this.backendDetectPromise = (async () => {
      try {
        const ctrl = new AbortController();
        const t = window.setTimeout(() => ctrl.abort(), 1600);
        const res = await window.fetch("/v1/state", {
          method: "GET",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: ctrl.signal,
        });
        window.clearTimeout(t);
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if (res.ok && ct.includes("application/json")) {
          this.setMode("native_server");
          return "native";
        }
        if (res.status === 401 || res.status === 403) {
          const rCtrl = new AbortController();
          const rt = window.setTimeout(() => rCtrl.abort(), 1600);
          const rRes = await window.fetch("/v1/radio/frame?p=0x1c&o=128", {
            method: "GET",
            headers: { Accept: "application/octet-stream" },
            cache: "no-store",
            signal: rCtrl.signal,
          });
          window.clearTimeout(rt);
          if (rRes.status === 401) {
            this.setMode("native_server");
            return "native";
          }
          if (rRes.ok) {
            const buf = new Uint8Array(await rRes.arrayBuffer());
            if (buf.length >= 4 && buf[0] === 0x53) {
              this.setMode("native_server");
              return "native";
            }
          }
        }
      } catch {
        // Static host (GitHub Pages / -browser mode)
      }
      return "wasm";
    })();
    return this.backendDetectPromise;
  }

  private async ensureLocalWasm(): Promise<WasmBridgeLike> {
    if (this.localWasm) {
      this.localWasm.setRunning(true);
      this.isLocalHostActive = true;
      this.setMode("self_wasm");
      this.postChannel({ type: "host_ready", hostId: this.tabId, hostRole: "link" });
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
      // If a main `slaprf.app` tab announced itself while we were downloading WASM, yield to it!
      if (this.remoteHostId && this.remoteHostRole === "app") {
        this.isLocalHostActive = false;
        this.localWasm.setRunning(false);
        this.setMode("synced_app_tab");
      } else {
        this.isLocalHostActive = true;
        this.seedDemoBackend(this.localWasm);
        this.setMode("self_wasm");
        this.postChannel({ type: "host_ready", hostId: this.tabId, hostRole: "link" });
      }
      return this.localWasm;
    })().catch((err) => {
      this.localWasmPromise = null;
      throw err;
    });

    return this.localWasmPromise;
  }

  private seedDemoBackend(wasm: WasmBridgeLike): void {
    try {
      wasm.request(
        "PATCH",
        "/v1/radio-link/config",
        JSON.stringify({ enabled: true, mobileEnabled: true, allowPilotSelfClaim: true }),
        { "Content-Type": "application/json" }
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
        for (let i = 0; i < Math.min(pilots.length, MULTI_TAB_UID_POOL.length); i++) {
          const p = pilots[i];
          if (!p.elrsRadioUid) {
            p.elrsRadioUid = MULTI_TAB_UID_POOL[i].uid;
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

  private async waitForRemoteHost(waitMs: number): Promise<string | null> {
    if (this.remoteHostId) return this.remoteHostId;
    if (!this.channel) return null;
    this.postChannel({ type: "discover", clientId: this.tabId });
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
  ): Promise<Response> {
    return new Promise<Response>((resolve, reject) => {
      const reqId = `${this.tabId}-r-${++this.reqSeq}`;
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

  public async fetchV1(url: string, init?: RequestInit): Promise<Response> {
    if (!isLinkDemoRoute()) {
      return window.fetch(url, init);
    }

    const headers: Record<string, string> = {};
    if (init?.headers) {
      if (init.headers instanceof Headers) {
        init.headers.forEach((v, k) => {
          headers[k] = v;
        });
      } else if (Array.isArray(init.headers)) {
        for (const [k, v] of init.headers) headers[k] = v;
      } else {
        Object.assign(headers, init.headers as Record<string, string>);
      }
    }

    // Explicit cross-origin target override (e.g. pointing `/link` at a LAN SlapRF server)
    const rawTarget = (headers["X-EdgeTX-Target"] || headers["x-edgetx-target"] || "").trim();
    const explicitTarget = normalizeSlaprfTargetUrl(rawTarget);
    if (isLinkDemoRoute() && explicitTarget && explicitTarget !== window.location.origin) {
      const forwardHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() !== "x-edgetx-target") {
          forwardHeaders[k] = v;
        }
      }
      const forwardInit: RequestInit = { ...init, headers: forwardHeaders };
      try {
        const resp = await window.fetch(`${explicitTarget}${url}`, forwardInit);
        if (resp.ok && url.startsWith("/v1/radio")) {
          this.setMode("native_server");
        }
        return resp;
      } catch (err) {
        // When `/link` runs on HTTPS (e.g. https://slaprf.link) on the same computer as SlapRF Portable
        // and the user enters their machine's LAN IP (http://192.168.x.x:8090), browsers block Mixed Content
        // on LAN HTTP IPs while allowing W3C Potentially Trustworthy loopback (`http://127.0.0.1:<port>`).
        const lanCheck = isNonLoopbackHttpTarget(explicitTarget);
        if (
          typeof window !== "undefined" &&
          window.location.protocol === "https:" &&
          lanCheck.match &&
          url.startsWith("/v1/radio")
        ) {
          const loResp = await window.fetch(`http://127.0.0.1:${lanCheck.port}${url}`, forwardInit);
          if (loResp.ok) {
            this.setMode("native_server");
          }
          return loResp;
        }
        throw err;
      }
    }

    const backend = await this.detectBackendMode();
    if (backend === "native") {
      return window.fetch(url, init);
    }

    const method = (init?.method || "GET").toUpperCase();
    let bodyBytes: Uint8Array | null = null;
    if (init?.body !== undefined && init?.body !== null) {
      if (init.body instanceof Uint8Array) {
        bodyBytes = init.body;
      } else if (ArrayBuffer.isView(init.body)) {
        bodyBytes = new Uint8Array(init.body.buffer, init.body.byteOffset, init.body.byteLength);
      } else if (init.body instanceof ArrayBuffer) {
        bodyBytes = new Uint8Array(init.body);
      } else if (typeof init.body === "string") {
        bodyBytes = new TextEncoder().encode(init.body);
      }
    }

    // 1. Prefer an already-open `slaprf.app` tab (or peer `/link` host tab) over BroadcastChannel
    if (!this.isLocalHostActive) {
      const hostId = this.remoteHostId || (await this.waitForRemoteHost(150));
      if (hostId) {
        try {
          return await this.sendRemoteRpc(hostId, method, url, headers, bodyBytes);
        } catch {
          // Host tab closed or froze — rediscover briefly, then fall through to local WASM boot!
          const backupHost = await this.waitForRemoteHost(90);
          if (backupHost) {
            try {
              return await this.sendRemoteRpc(backupHost, method, url, headers, bodyBytes);
            } catch {
              // Fall through to self-hosting
            }
          }
        }
      }
    }

    // 2. Cold-open / failover: boot `slaprf.wasm` locally in this tab and act as host for peer `/link` tabs
    const wasm = await this.ensureLocalWasm();
    // Double-check if a main `slaprf.app` tab appeared during WASM download
    if (!this.isLocalHostActive && this.remoteHostId) {
      return this.sendRemoteRpc(this.remoteHostId, method, url, headers, bodyBytes);
    }
    const res = this.execLocalWasm(wasm, method, url, bodyBytes, headers);
    const outCopy = new Uint8Array(res.bodyBytes.byteLength);
    outCopy.set(res.bodyBytes);
    return new Response(outCopy.buffer, { status: res.status, headers: res.headers });
  }
}

export const linkDemoRuntime = new LinkDemoRuntime();

export function simFetch(url: string, init?: RequestInit): Promise<Response> {
  if (url.startsWith("/v1/")) {
    return linkDemoRuntime.fetchV1(url, init);
  }
  return window.fetch(url, init);
}
