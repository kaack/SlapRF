import { Component } from "../core/component";
import { esc } from "../core/format";
import { ApiClient } from "../services/api_client";
import { capabilitiesSnapshot, resolveBackendUrl, subscribeCapabilities } from "../services/capabilities";
import {
  DEFAULT_FPVGATE_AP_HOST,
  DEFAULT_FPVGATE_PORT,
  sharedFPVGateLink,
} from "../services/fpvgate_hardware_link";
import { sharedLapRFLink } from "../services/laprf_hardware_link";
import {
  DEFAULT_RH_ADMIN_PASS,
  DEFAULT_RH_ADMIN_USER,
  DEFAULT_RH_PORT,
  sharedRHLink,
} from "../services/rh_hardware_link";
import { usbPool } from "../services/timer_console";
import { AppStore } from "../state/store";
import {
  formatTimingHardwareModeLabel,
  isFPVGateMode,
  isLapRFMode,
  isRotorHazardMode,
  isSlapRFMode,
  TimingHardwareMode,
} from "../types/models";
import { isDesktopBenchmarkSupported } from "./TimerBenchmarkSettingsCard";

export const PRACTICE_OPEN_TAB_SESSION_KEY = "slaprf.practice.openTab";

interface SlapRFBackendSlot {
  slotIndex: number;
  connected: boolean;
  connecting?: boolean;
  portName?: string;
  lastStatus?: { label?: string; fp?: string; fw?: string };
}

export interface BenchmarkConnectOpts {
  host?: string;
  port?: number;
  adminUser?: string;
  adminPass?: string;
}

/**
 * Compact 2-timer role selector rendered directly below the single `#/network` connection row
 * when desktop Timer Benchmark mode is enabled. Displays up to 2 connected timers and lets the
 * user choose which one is Primary and which is Reference (or disconnect either timer).
 */
export class BenchmarkReferenceConnectionCard extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
  private readonly onDisconnectPrimary: () => Promise<void>;
  private readonly onStateChanged?: () => void;

  private busy = false;
  private errorMsg = "";
  private slaprfRefSlot: SlapRFBackendSlot | null = null;
  private slaprfPollTimer: number | null = null;
  private lastStructSig = "";

  constructor(
    el: HTMLElement,
    store: AppStore,
    api: ApiClient,
    onDisconnectPrimary: () => Promise<void>,
    onStateChanged?: () => void
  ) {
    super(el);
    this.store = store;
    this.api = api;
    this.onDisconnectPrimary = onDisconnectPrimary;
    this.onStateChanged = onStateChanged;

    this.listen(el, "click", (e) => this.handleClick(e));
    this.listen(el, "change", (e) => this.handleChange(e));

    this.onDispose(store.subscribe(["benchmark", "config", "status"], () => this.render()));
    this.onDispose(sharedLapRFLink.subscribe(() => this.render()));
    this.onDispose(sharedRHLink.subscribe(() => this.render()));
    this.onDispose(sharedFPVGateLink.subscribe(() => this.render()));
    this.onDispose(subscribeCapabilities(() => this.render()));

    if (typeof window !== "undefined") {
      this.listen(window, "resize", () => this.render());
      this.slaprfPollTimer = window.setInterval(() => {
        if (this.isActive() && isSlapRFMode(this.store.benchmark.referenceMode) && !this.store.simulatorRunning) {
          void this.refreshSlapRFRefPool();
        }
      }, 2000);
      this.onDispose(() => {
        if (this.slaprfPollTimer !== null) {
          window.clearInterval(this.slaprfPollTimer);
          this.slaprfPollTimer = null;
        }
      });
    }

    void this.refreshSlapRFRefPool();
    this.render();
  }

  public isBusy(): boolean {
    return this.busy;
  }

  private isActive(): boolean {
    return Boolean(this.store.benchmark.enabled && isDesktopBenchmarkSupported());
  }

  private slaprfPrefix(mode: TimingHardwareMode): string {
    if (mode === "slaprf_ble") return "/v1/slaprf/bluetooth";
    if (mode === "slaprf_net" || mode === "slaprf_wifi") return "/v1/slaprf/network";
    return "/v1/slaprf/usb";
  }

  public async refreshSlapRFRefPool(): Promise<void> {
    if (!capabilitiesSnapshot().portable || this.store.simulatorRunning || !this.isActive()) return;
    const refMode = this.store.benchmark.referenceMode;
    if (!isSlapRFMode(refMode)) {
      this.slaprfRefSlot = null;
      return;
    }
    const prefix = this.slaprfPrefix(refMode);
    try {
      const resp = await fetch(resolveBackendUrl(`${prefix}/connections?role=ref`), { cache: "no-store" });
      if (!resp.ok) return;
      const data = (await resp.json()) as { slots?: SlapRFBackendSlot[]; pool?: { slots?: SlapRFBackendSlot[] } };
      const slots = Array.isArray(data.slots)
        ? data.slots
        : Array.isArray(data.pool?.slots)
          ? data.pool!.slots!
          : [];
      const nextSlot = slots.find((s) => s.connected || s.connecting) ?? null;
      const changed = Boolean(nextSlot?.connected) !== Boolean(this.slaprfRefSlot?.connected);
      this.slaprfRefSlot = nextSlot;
      this.render();
      if (changed) this.onStateChanged?.();
    } catch {
      // ignore transient poll errors
    }
  }

  public isPrimaryConnected(): boolean {
    if (this.store.simulatorRunning) return this.store.benchmark.primaryOnline;
    const mode = this.store.timingHardwareMode;
    if (isLapRFMode(mode)) {
      return sharedLapRFLink.snapshots(this.store, mode, false).some((s) => s.connected);
    }
    if (isRotorHazardMode(mode)) {
      return sharedRHLink.snapshots(this.store, mode, false).some((s) => s.connected);
    }
    if (isFPVGateMode(mode)) {
      return sharedFPVGateLink.snapshots(this.store, mode, false).some((s) => s.connected);
    }
    return usbPool.slots.some((c) => c.connected) || this.store.benchmark.primaryOnline;
  }

  public isReferenceConnected(): boolean {
    if (this.store.simulatorRunning) return this.store.benchmark.referenceOnline;
    const mode = this.store.benchmark.referenceMode;
    if (isLapRFMode(mode)) {
      return sharedLapRFLink.refSnapshots(mode).some((s) => s.connected);
    }
    if (isRotorHazardMode(mode)) {
      return sharedRHLink.refSnapshots(mode).some((s) => s.connected);
    }
    if (isFPVGateMode(mode)) {
      return sharedFPVGateLink.refSnapshots(mode).some((s) => s.connected);
    }
    return Boolean(this.slaprfRefSlot?.connected) || this.store.benchmark.referenceOnline;
  }

  private primaryDetail(): string {
    const mode = this.store.timingHardwareMode;
    if (isLapRFMode(mode)) {
      const c = sharedLapRFLink.snapshots(this.store, mode, false).find((s) => s.connected);
      if (c) return `${c.label} · ${c.endpoint}`;
    } else if (isRotorHazardMode(mode)) {
      const c = sharedRHLink.snapshots(this.store, mode, false).find((s) => s.connected);
      if (c) return `${c.label} · ${c.endpoint}`;
    } else if (isFPVGateMode(mode)) {
      const c = sharedFPVGateLink.snapshots(this.store, mode, false).find((s) => s.connected);
      if (c) return `${c.label} · ${c.endpoint}`;
    } else {
      const c = usbPool.slots.find((s) => s.connected);
      if (c) {
        const lbl = c.lastStatus?.label || "Hub";
        return c.portName ? `${lbl} · ${c.portName}` : lbl;
      }
    }
    return "";
  }

  private referenceDetail(): string {
    const mode = this.store.benchmark.referenceMode;
    if (isLapRFMode(mode)) {
      const c = sharedLapRFLink.refSnapshots(mode).find((s) => s.connected);
      if (c) return `${c.label} · ${c.endpoint}`;
    } else if (isRotorHazardMode(mode)) {
      const c = sharedRHLink.refSnapshots(mode).find((s) => s.connected);
      if (c) return `${c.label} · ${c.endpoint}`;
    } else if (isFPVGateMode(mode)) {
      const c = sharedFPVGateLink.refSnapshots(mode).find((s) => s.connected);
      if (c) return `${c.label} · ${c.endpoint}`;
    } else if (this.slaprfRefSlot?.connected) {
      const lbl = this.slaprfRefSlot.lastStatus?.label || "Hub";
      return this.slaprfRefSlot.portName ? `${lbl} · ${this.slaprfRefSlot.portName}` : lbl;
    }
    return "";
  }

  /** Connects the 2nd benchmark timer (Reference) via `?role=ref` from the unified single connection row. */
  public async connectReference(mode: TimingHardwareMode, opts: BenchmarkConnectOpts = {}): Promise<void> {
    this.errorMsg = "";
    this.busy = true;
    this.render();
    this.onStateChanged?.();
    try {
      if (mode === "laprf") {
        const resp = await fetch(resolveBackendUrl("/v1/laprf/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            transport: "ethernet",
            host: (opts.host || "192.168.1.9").trim(),
            port: opts.port && opts.port > 0 ? opts.port : 5403,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `LapRF connect failed (HTTP ${resp.status})`);
        await sharedLapRFLink.refreshStatus();
      } else if (mode === "laprf_usb") {
        const portsResp = await fetch(resolveBackendUrl("/v1/laprf/usb/ports?all=0"), { cache: "no-store" });
        const portsData = (await portsResp.json().catch(() => ({}))) as { ports?: Array<{ name?: string }> };
        const portName = portsData.ports?.[0]?.name || "";
        if (!portName) throw new Error("No LapRF USB serial port detected.");
        const resp = await fetch(resolveBackendUrl("/v1/laprf/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ transport: "usb", portName }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `LapRF USB connect failed (HTTP ${resp.status})`);
        await sharedLapRFLink.refreshStatus();
      } else if (mode === "rotorhazard") {
        const resp = await fetch(resolveBackendUrl("/v1/rotorhazard/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            transport: "websocket",
            host: (opts.host || "192.168.1.101").trim(),
            port: opts.port && opts.port > 0 ? opts.port : DEFAULT_RH_PORT,
            adminUser: opts.adminUser ?? DEFAULT_RH_ADMIN_USER,
            adminPass: opts.adminPass ?? DEFAULT_RH_ADMIN_PASS,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `RotorHazard connect failed (HTTP ${resp.status})`);
        await sharedRHLink.refreshStatus();
      } else if (mode === "rotorhazard_usb") {
        const ports = await sharedRHLink.listUSBPorts(this.store, false);
        const portName = ports[0]?.name || "";
        if (!portName) throw new Error("No RotorHazard USB serial port detected.");
        const resp = await fetch(resolveBackendUrl("/v1/rotorhazard/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ transport: "usb", portName }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `RotorHazard USB connect failed (HTTP ${resp.status})`);
        await sharedRHLink.refreshStatus();
      } else if (mode === "fpvgate") {
        const resp = await fetch(resolveBackendUrl("/v1/fpvgate/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            transport: "http",
            host: (opts.host || DEFAULT_FPVGATE_AP_HOST).trim(),
            port: opts.port && opts.port > 0 ? opts.port : DEFAULT_FPVGATE_PORT,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `FPVGate connect failed (HTTP ${resp.status})`);
        await sharedFPVGateLink.refreshStatus();
      } else if (mode === "fpvgate_usbnet") {
        const resp = await fetch(resolveBackendUrl("/v1/fpvgate/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ transport: "usbnet", host: "192.168.7.1", port: 80 }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `FPVGate USB Net connect failed (HTTP ${resp.status})`);
        await sharedFPVGateLink.refreshStatus();
      } else if (mode === "fpvgate_usb") {
        const ports = await sharedFPVGateLink.listUSBPorts(this.store, false);
        const portName = ports[0]?.name || "";
        if (!portName) throw new Error("No FPVGate USB serial port detected.");
        const resp = await fetch(resolveBackendUrl("/v1/fpvgate/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ transport: "usb", portName }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `FPVGate USB connect failed (HTTP ${resp.status})`);
        await sharedFPVGateLink.refreshStatus();
      } else if (mode === "slaprf_net" || mode === "slaprf_wifi") {
        const target = `tcp://${(opts.host || "192.168.1.110").trim()}:${opts.port && opts.port > 0 ? opts.port : 5480}`;
        const resp = await fetch(resolveBackendUrl("/v1/slaprf/network/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ slotIndex: 0, portName: target }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `SlapRF Network connect failed (HTTP ${resp.status})`);
        await this.refreshSlapRFRefPool();
      } else {
        const prefix = this.slaprfPrefix(mode);
        const portsResp = await fetch(resolveBackendUrl(`${prefix}/ports?role=ref`), { cache: "no-store" });
        const portsData = (await portsResp.json().catch(() => ({}))) as { ports?: Array<{ name?: string }> };
        const usedPorts = new Set(
          usbPool.slots.filter((s) => s.connected && s.portName).map((s) => s.portName!.toUpperCase())
        );
        const ports = Array.isArray(portsData.ports) ? portsData.ports : [];
        const pick =
          ports.find((p) => p.name && !usedPorts.has(p.name.toUpperCase())) ?? ports[0];
        if (!pick?.name) {
          throw new Error(
            mode === "slaprf_ble"
              ? "No Bluetooth SlapRF Hub found nearby."
              : "No available SlapRF USB serial port found."
          );
        }
        const resp = await fetch(resolveBackendUrl(`${prefix}/connections?role=ref`), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ slotIndex: 0, portName: pick.name }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `SlapRF connect failed (HTTP ${resp.status})`);
        await this.refreshSlapRFRefPool();
      }
      await this.api.getBenchmark().catch(() => undefined);
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
      throw err;
    } finally {
      this.busy = false;
      this.render();
      this.onStateChanged?.();
    }
  }

  private async disconnectReference(): Promise<void> {
    const mode = this.store.benchmark.referenceMode;
    this.errorMsg = "";
    this.busy = true;
    this.render();
    try {
      if (isLapRFMode(mode)) {
        for (const s of sharedLapRFLink.refSnapshots(mode)) {
          await fetch(resolveBackendUrl(`/v1/laprf/connections/${s.timerId}?role=ref`), { method: "DELETE" });
        }
        await sharedLapRFLink.refreshStatus();
      } else if (isRotorHazardMode(mode)) {
        for (const s of sharedRHLink.refSnapshots(mode)) {
          await fetch(resolveBackendUrl(`/v1/rotorhazard/connections/${s.timerId}?role=ref`), { method: "DELETE" });
        }
        await sharedRHLink.refreshStatus();
      } else if (isFPVGateMode(mode)) {
        for (const s of sharedFPVGateLink.refSnapshots(mode)) {
          await fetch(resolveBackendUrl(`/v1/fpvgate/connections/${s.timerId}?role=ref`), { method: "DELETE" });
        }
        await sharedFPVGateLink.refreshStatus();
      } else if (isSlapRFMode(mode)) {
        const prefix = this.slaprfPrefix(mode);
        await fetch(resolveBackendUrl(`${prefix}/connections:disconnectAll?role=ref`), { method: "POST" });
        this.slaprfRefSlot = null;
        await this.refreshSlapRFRefPool();
      }
      await this.api.getBenchmark().catch(() => undefined);
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.busy = false;
      this.render();
      this.onStateChanged?.();
    }
  }

  private handleChange(e: Event): void {
    const input = (e.target as HTMLElement).closest<HTMLInputElement>("input[data-bm-role-radio]");
    if (!input || this.busy) return;
    if (input.dataset.bmRoleRadio === "make-primary") {
      this.busy = true;
      this.render();
      void this.api
        .swapBenchmarkRoles()
        .then(async () => {
          await Promise.all([
            sharedLapRFLink.refreshStatus(),
            sharedRHLink.refreshStatus(),
            sharedFPVGateLink.refreshStatus(),
            this.refreshSlapRFRefPool(),
          ]);
        })
        .catch((err) => {
          this.errorMsg = err instanceof Error ? err.message : String(err);
        })
        .finally(() => {
          this.busy = false;
          this.render();
          this.onStateChanged?.();
        });
    }
  }

  private handleClick(e: Event): void {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-ref-action]");
    if (!btn) return;
    const act = btn.dataset.refAction;
    if (act === "open-benchmark-tab") {
      try {
        window.sessionStorage.setItem(PRACTICE_OPEN_TAB_SESSION_KEY, "benchmark");
      } catch {
        // ignore
      }
      window.location.hash = "#/practice";
      return;
    }
    if (this.busy) return;
    if (act === "disconnect-primary") {
      this.busy = true;
      this.render();
      void this.onDisconnectPrimary().finally(() => {
        this.busy = false;
        this.render();
        this.onStateChanged?.();
      });
    } else if (act === "disconnect-ref") {
      void this.disconnectReference();
    }
  }

  public render(): void {
    if (!this.isActive()) {
      this.el.style.display = "none";
      this.lastStructSig = "";
      return;
    }
    this.el.style.display = "";

    const primConn = this.isPrimaryConnected();
    const refConn = this.isReferenceConnected();
    const count = (primConn ? 1 : 0) + (refConn ? 1 : 0);
    const primMode = this.store.timingHardwareMode;
    const refMode = this.store.benchmark.referenceMode;
    const primSys = formatTimingHardwareModeLabel(primMode);
    const refSys = formatTimingHardwareModeLabel(refMode);
    const primDet = this.primaryDetail();
    const refDet = this.referenceDetail();

    const sig = JSON.stringify({
      primConn,
      refConn,
      primSys,
      refSys,
      primDet,
      refDet,
      busy: this.busy,
      err: this.errorMsg,
      sim: this.store.simulatorRunning,
    });
    if (sig === this.lastStructSig) return;
    this.lastStructSig = sig;

    const hint =
      count === 0
        ? "Connect up to 2 timers using the connection bar above."
        : count === 1
          ? "1 of 2 timers connected. Use the connection bar above to connect a second timer for benchmarking."
          : "2 of 2 benchmark timers connected. Choose which timer acts as Primary and which acts as Reference.";

    this.el.innerHTML = `
      <div class="card card-flush bm-connected-card">
        <div class="bm-connected-head">
          <div class="bm-connected-head-left">
            <strong>Benchmark timers (${count}/2)</strong>
            <span class="note">${esc(hint)}</span>
          </div>
          <button type="button" class="btn btn-sm" data-ref-action="open-benchmark-tab">Open Benchmark</button>
        </div>
        <div class="bm-connected-list">
          <div class="bm-connected-row ${primConn ? "is-online" : ""}">
            <label class="bm-role-radio-label" title="Primary timer drives official Practice laps and voice callouts">
              <input type="radio" name="bm-primary-role" value="a" checked ${this.busy ? "disabled" : ""} />
              <span class="net-benchmark-role-badge is-primary">Primary</span>
            </label>
            <div class="bm-connected-info">
              <strong>${esc(primSys)}</strong>
              ${primDet ? `<span class="note mono">${esc(primDet)}</span>` : ""}
            </div>
            <div class="bm-connected-actions">
              <span class="net-benchmark-status-pill ${primConn ? "is-online" : "is-offline"}">
                <span class="net-benchmark-status-dot"></span>${primConn ? "Online" : "Offline"}
              </span>
              ${
                primConn && !this.store.simulatorRunning
                  ? `<button type="button" class="btn btn-sm" data-ref-action="disconnect-primary" ${this.busy ? "disabled" : ""}>Disconnect</button>`
                  : ""
              }
            </div>
          </div>
          <div class="bm-connected-row ${refConn ? "is-online" : ""}">
            <label class="bm-role-radio-label" title="Select to make this timer the Primary timer">
              <input type="radio" name="bm-primary-role" value="b" data-bm-role-radio="make-primary" ${
                this.busy || (!primConn && !refConn) ? "disabled" : ""
              } />
              <span class="net-benchmark-role-badge is-reference">Reference</span>
            </label>
            <div class="bm-connected-info">
              <strong>${esc(refSys)}</strong>
              ${refDet ? `<span class="note mono">${esc(refDet)}</span>` : ""}
            </div>
            <div class="bm-connected-actions">
              <span class="net-benchmark-status-pill ${refConn ? "is-online" : "is-offline"}">
                <span class="net-benchmark-status-dot"></span>${refConn ? "Online" : "Offline"}
              </span>
              ${
                refConn && !this.store.simulatorRunning
                  ? `<button type="button" class="btn btn-sm" data-ref-action="disconnect-ref" ${this.busy ? "disabled" : ""}>Disconnect</button>`
                  : ""
              }
            </div>
          </div>
        </div>
        ${this.errorMsg ? `<div class="net-conn-subbar" style="display:block;"><div class="sim-error-note">${esc(this.errorMsg)}</div></div>` : ""}
      </div>`;
  }
}
