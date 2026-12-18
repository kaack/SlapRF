import { Component } from "../core/component";
import { isCustomSelectOpenWithin, scanCustomSelects } from "../core/custom_select";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { ApiClient } from "../services/api_client";
import { capabilitiesSnapshot, resolveBackendUrl, subscribeCapabilities } from "../services/capabilities";
import {
  DEFAULT_FPVGATE_AP_HOST,
  DEFAULT_FPVGATE_PORT,
  FPVGateDiscoveredDevice,
  sharedFPVGateLink,
} from "../services/fpvgate_hardware_link";
import { LapRFDiscoveredDevice, sharedLapRFLink } from "../services/laprf_hardware_link";
import {
  DEFAULT_RH_ADMIN_PASS,
  DEFAULT_RH_ADMIN_USER,
  DEFAULT_RH_PORT,
  RHDiscoveredDevice,
  sharedRHLink,
} from "../services/rh_hardware_link";
import { bindSimSerialStore, pickDiscoveredNetworkDevice } from "../services/sim_serial_port";
import { SlapRFNetworkDiscoveredDevice } from "../services/timer_console";
import { AppStore } from "../state/store";
import { timerColor } from "../state/selectors";
import {
  BENCHMARK_REF_TIMER_ID,
  formatTimingHardwareModeLabel,
  isFPVGateMode,
  isLapRFMode,
  isRotorHazardMode,
  isSlapRFMode,
  normalizeTimingHardwareMode,
  TimingHardwareMode,
} from "../types/models";
import { DBM_MAX, DBM_MIN, formatHardwareFreq } from "../views/debug/charts";
import { isDesktopBenchmarkSupported } from "./TimerBenchmarkSettingsCard";

export const PRACTICE_OPEN_TAB_SESSION_KEY = "slaprf.practice.openTab";

interface SlapRFBackendPort {
  name: string;
  product?: string;
  description?: string;
  transport?: string;
}

interface SlapRFBackendSlot {
  slotIndex: number;
  connected: boolean;
  connecting?: boolean;
  portName?: string;
  lastStatus?: {
    label?: string;
    fp?: string;
    fw?: string;
    mac?: string;
    ch?: number;
    sweepHz?: number;
    sweeps?: number;
    battMv?: number;
    frames?: number;
    dbm?: number[];
    wifi?: { ssid?: string; ip?: string; staRssi?: number; lossPct?: number; maxBurst?: number };
    ble?: { intervalUs?: number; rssi?: number; paired?: boolean; pairingMode?: boolean };
  };
}

const ALL_MODES: Array<{ value: TimingHardwareMode; label: string; usbDirect?: boolean }> = [
  { value: "slaprf", label: "SlapRF (USB)", usbDirect: true },
  { value: "slaprf_ble", label: "SlapRF (Bluetooth)" },
  { value: "slaprf_wifi", label: "SlapRF (Wi-Fi)" },
  { value: "slaprf_net", label: "SlapRF (Network)" },
  { value: "laprf", label: "LapRF 8-Way (Network)" },
  { value: "laprf_usb", label: "LapRF 8-Way (USB)", usbDirect: true },
  { value: "rotorhazard", label: "RotorHazard (Network)" },
  { value: "rotorhazard_usb", label: "RotorHazard (USB)", usbDirect: true },
  { value: "fpvgate", label: "FPVGate (Network)" },
  { value: "fpvgate_usbnet", label: "FPVGate (USB Net)", usbDirect: true },
  { value: "fpvgate_usb", label: "FPVGate (USB Serial)", usbDirect: true },
];

/**
 * Independent Reference timer section displayed below a horizontal divider on `#/network`
 * when desktop Timer Benchmark mode is enabled:
 * 1. Reference connection row (matching Primary's neutral styling; supports any timing system via `?role=ref`)
 * 2. Reference timer detail card directly below (live status, voltage/clock sync, and 8-slot RSSI bars)
 */
export class BenchmarkReferenceConnectionCard extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;

  private busy = false;
  private scanning = false;
  private errorMsg = "";

  private laprfHost = "192.168.1.9";
  private laprfPort = 5403;
  private laprfDiscovered: LapRFDiscoveredDevice[] = [];

  private rhHost = "192.168.1.101";
  private rhPort = DEFAULT_RH_PORT;
  private rhUser = DEFAULT_RH_ADMIN_USER;
  private rhPass = DEFAULT_RH_ADMIN_PASS;
  private rhDiscovered: RHDiscoveredDevice[] = [];

  private fpvHost = DEFAULT_FPVGATE_AP_HOST;
  private fpvPort = DEFAULT_FPVGATE_PORT;
  private fpvDiscovered: FPVGateDiscoveredDevice[] = [];

  private slaprfNetHost = "192.168.1.110";
  private slaprfNetPort = 5480;
  private slaprfPorts: SlapRFBackendPort[] = [];
  private slaprfSelectedPort = "";
  private slaprfRefSlot: SlapRFBackendSlot | null = null;
  private pollTimer: number | null = null;
  private liveRafId = 0;

  private lastConnSig = "";
  private lastDetailSig = "";
  private lastStructSig = "";

  constructor(el: HTMLElement, store: AppStore, api: ApiClient) {
    super(el);
    this.store = store;
    this.api = api;

    const savedLaprf = sharedLapRFLink.loadSavedTargets();
    if (savedLaprf.length > 0 && savedLaprf[0].host) {
      this.laprfHost = savedLaprf[0].host;
      this.laprfPort = savedLaprf[0].port || 5403;
    }

    el.innerHTML = `
      <hr class="bm-network-divider" />
      <section class="settings-section" data-section-anchor="reference-connection">
        <div class="settings-intro">
          <h2>Reference connection</h2>
          <p>Connect an independent Reference timer over any transport to compare live against the Primary timer.</p>
        </div>
        <div class="debug-status-layout">
          <div class="card card-flush net-conn-card" data-slot="ref-conn-card"></div>
        </div>
      </section>
      <section class="settings-section" data-section-anchor="reference-timer">
        <div class="settings-intro" data-slot="ref-timer-intro">
          <h2>Reference timer</h2>
          <p>Live connection status, link telemetry, and 5.8 GHz channel readings for the connected Reference timer.</p>
        </div>
        <div class="debug-status-layout" data-slot="ref-timer-detail"></div>
      </section>`;

    this.listen(el, "input", (e) => this.handleInput(e));
    this.listen(el, "change", (e) => this.handleChange(e));
    this.listen(el, "click", (e) => this.handleClick(e));

    this.onDispose(store.subscribe(["benchmark", "config", "status"], () => this.render()));
    this.onDispose(store.subscribe(["telemetry"], () => this.scheduleLiveRefresh()));
    this.onDispose(sharedLapRFLink.subscribe(() => this.render()));
    this.onDispose(sharedRHLink.subscribe(() => this.render()));
    this.onDispose(sharedFPVGateLink.subscribe(() => this.render()));
    this.onDispose(subscribeCapabilities(() => this.render()));

    if (typeof window !== "undefined") {
      this.listen(window, "resize", () => this.render());
      this.pollTimer = window.setInterval(() => {
        if (!this.isActive() || document.hidden) return;
        if (!this.store.simulatorRunning && isSlapRFMode(this.store.benchmark.referenceMode)) {
          void this.refreshSlapRFRefPool();
        } else {
          this.renderDetail();
        }
      }, 1000);
      this.onDispose(() => {
        if (this.pollTimer !== null) {
          window.clearInterval(this.pollTimer);
          this.pollTimer = null;
        }
        if (this.liveRafId) {
          window.cancelAnimationFrame(this.liveRafId);
          this.liveRafId = 0;
        }
      });
    }

    void this.refreshSlapRFRefPool();
    this.render();
  }

  private isActive(): boolean {
    return Boolean(this.store.benchmark.enabled && isDesktopBenchmarkSupported());
  }

  private slaprfPrefix(mode: TimingHardwareMode): string {
    if (mode === "slaprf_ble") return "/v1/slaprf/bluetooth";
    if (mode === "slaprf_net" || mode === "slaprf_wifi") return "/v1/slaprf/network";
    return "/v1/slaprf/usb";
  }

  private async refreshSlapRFRefPool(): Promise<void> {
    if (!capabilitiesSnapshot().portable || this.store.simulatorRunning || !this.isActive()) return;
    const refMode = this.store.benchmark.referenceMode;
    if (!isSlapRFMode(refMode)) {
      this.slaprfRefSlot = null;
      return;
    }
    const prefix = this.slaprfPrefix(refMode);
    try {
      const resp = await fetch(resolveBackendUrl(`${prefix}/ports?role=ref`), { cache: "no-store" });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        ports?: SlapRFBackendPort[];
        pool?: { slots?: SlapRFBackendSlot[] };
      };
      this.slaprfPorts = Array.isArray(data.ports) ? data.ports : [];
      const slots = Array.isArray(data.pool?.slots) ? data.pool!.slots! : [];
      this.slaprfRefSlot = slots.find((s) => s.connected || s.connecting) ?? null;
      if (!this.slaprfSelectedPort && this.slaprfPorts.length > 0) {
        this.slaprfSelectedPort = this.slaprfPorts[0].name;
      }
      this.render();
    } catch {
      // ignore transient poll failures
    }
  }

  private isReferenceConnected(mode: TimingHardwareMode): boolean {
    if (this.store.simulatorRunning) return this.store.benchmark.referenceOnline;
    if (isLapRFMode(mode)) return sharedLapRFLink.refSnapshots(mode).some((s) => s.connected);
    if (isRotorHazardMode(mode)) return sharedRHLink.refSnapshots(mode).some((s) => s.connected);
    if (isFPVGateMode(mode)) return sharedFPVGateLink.refSnapshots(mode).some((s) => s.connected);
    return Boolean(this.slaprfRefSlot?.connected) || this.store.benchmark.referenceOnline;
  }

  private handleInput(e: Event): void {
    const t = e.target as HTMLInputElement;
    if (!t || !t.dataset.refField) return;
    switch (t.dataset.refField) {
      case "laprf-host":
        this.laprfHost = t.value;
        break;
      case "laprf-port":
        this.laprfPort = Number(t.value) || 5403;
        break;
      case "rh-host":
        this.rhHost = t.value;
        break;
      case "rh-port":
        this.rhPort = Number(t.value) || DEFAULT_RH_PORT;
        break;
      case "fpv-host":
        this.fpvHost = t.value;
        break;
      case "fpv-port":
        this.fpvPort = Number(t.value) || DEFAULT_FPVGATE_PORT;
        break;
      case "slaprf-net-host":
        this.slaprfNetHost = t.value;
        break;
      case "slaprf-net-port":
        this.slaprfNetPort = Number(t.value) || 5480;
        break;
    }
  }

  private handleChange(e: Event): void {
    const sel = (e.target as HTMLElement).closest<HTMLSelectElement>("select[data-ref-field]");
    if (!sel) return;
    if (sel.dataset.refField === "mode") {
      const next = normalizeTimingHardwareMode(sel.value);
      if (next === this.store.benchmark.referenceMode) return;
      this.errorMsg = "";
      this.busy = true;
      this.render();
      void this.api
        .updateBenchmarkConfig({ referenceMode: next })
        .then(() => {
          if (isSlapRFMode(next)) {
            this.slaprfPorts = [];
            this.slaprfSelectedPort = "";
            this.slaprfRefSlot = null;
            void this.refreshSlapRFRefPool();
          }
        })
        .catch((err) => {
          this.errorMsg = err instanceof Error ? err.message : String(err);
        })
        .finally(() => {
          this.busy = false;
          this.render();
        });
      return;
    }
    if (sel.dataset.refField === "slaprf-port") {
      this.slaprfSelectedPort = sel.value;
    }
  }

  private handleClick(e: Event): void {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-ref-action]");
    if (!btn || this.busy) return;
    const action = btn.dataset.refAction;

    if (action === "connect") {
      void this.runConnect();
    } else if (action === "disconnect") {
      void this.runDisconnect();
    } else if (action === "discover") {
      void this.runDiscover();
    }
  }

  private async runConnect(): Promise<void> {
    const mode = this.store.benchmark.referenceMode;
    this.errorMsg = "";
    this.busy = true;
    this.render();
    try {
      if (mode === "laprf") {
        const resp = await fetch(resolveBackendUrl("/v1/laprf/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            transport: "ethernet",
            host: this.laprfHost.trim() || "192.168.1.9",
            port: this.laprfPort > 0 ? this.laprfPort : 5403,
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
            host: this.rhHost.trim() || "192.168.1.101",
            port: this.rhPort > 0 ? this.rhPort : DEFAULT_RH_PORT,
            adminUser: this.rhUser,
            adminPass: this.rhPass,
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
            host: this.fpvHost.trim() || DEFAULT_FPVGATE_AP_HOST,
            port: this.fpvPort > 0 ? this.fpvPort : DEFAULT_FPVGATE_PORT,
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
        const target = `tcp://${this.slaprfNetHost.trim() || "192.168.1.110"}:${this.slaprfNetPort || 5480}`;
        const resp = await fetch(resolveBackendUrl("/v1/slaprf/network/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ slotIndex: 0, portName: target }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `Connection failed (HTTP ${resp.status})`);
        await this.refreshSlapRFRefPool();
      } else {
        await this.refreshSlapRFRefPool();
        const portName = this.slaprfSelectedPort || this.slaprfPorts[0]?.name || "";
        if (!portName) {
          throw new Error(
            mode === "slaprf_ble"
              ? "No Bluetooth SlapRF Hub advertised nearby. Click Refresh to scan."
              : "No SlapRF USB serial port found."
          );
        }
        const prefix = this.slaprfPrefix(mode);
        const resp = await fetch(resolveBackendUrl(`${prefix}/connections?role=ref`), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ slotIndex: 0, portName }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) throw new Error(data.error || `Connection failed (HTTP ${resp.status})`);
        await this.refreshSlapRFRefPool();
      }
      await this.api.getBenchmark().catch(() => undefined);
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.busy = false;
      this.render();
    }
  }

  private async runDisconnect(): Promise<void> {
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
    }
  }

  private async runDiscover(): Promise<void> {
    const mode = this.store.benchmark.referenceMode;
    this.errorMsg = "";

    if (mode === "laprf") {
      bindSimSerialStore(this.store);
      try {
        const chosen = await pickDiscoveredNetworkDevice<LapRFDiscoveredDevice>({
          title: "Select a LapRF 8-Way timer",
          listAriaLabel: "Discovered LapRF 8-Way timers",
          scanningText: `Scanning LAN for LapRF 8-Way timers on TCP :${this.laprfPort || 5403}…`,
          emptyText: `No powered-on LapRF 8-Way timers found on TCP :${this.laprfPort || 5403}`,
          loadChoices: async () => {
            const res = await sharedLapRFLink.discover(this.store, this.api);
            this.laprfDiscovered = res.devices ?? [];
            const refConnected = new Set(
              sharedLapRFLink
                .refSnapshots(mode)
                .filter((s) => s.connected)
                .map((s) => s.endpoint)
            );
            return this.laprfDiscovered
              .filter((d) => !refConnected.has(`${d.host}:${d.port || 5403}`))
              .map((d, idx) => {
                const ep = `${d.host}:${d.port || 5403}`;
                const lbl = d.label?.trim() || `L${idx + 1}`;
                const vStr = d.voltageMv && d.voltageMv > 0 ? ` (${(d.voltageMv / 1000).toFixed(1)} V)` : "";
                return {
                  id: `laprf-${ep}`,
                  label: `${ep} · ImmersionRC LapRF 8-Way · ${lbl}${vStr}`,
                  value: d,
                  simTimerId: d.timerId,
                };
              });
          },
        });
        this.laprfHost = chosen.host;
        this.laprfPort = chosen.port || 5403;
        this.render();
        await this.runConnect();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/No device selected|No port selected|aborted|cancelled|cancel/i.test(msg)) {
          this.errorMsg = msg;
          this.render();
        }
      }
      return;
    }

    if (mode === "rotorhazard") {
      bindSimSerialStore(this.store);
      try {
        const chosen = await pickDiscoveredNetworkDevice<RHDiscoveredDevice>({
          title: "Select a RotorHazard timer",
          listAriaLabel: "Discovered RotorHazard timers",
          scanningText: `Scanning LAN for RotorHazard servers on port ${this.rhPort || DEFAULT_RH_PORT}…`,
          emptyText: `No powered-on RotorHazard servers found on port ${this.rhPort || DEFAULT_RH_PORT}`,
          loadChoices: async () => {
            const res = await sharedRHLink.scanLan(this.store, this.api, this.rhPort);
            this.rhDiscovered = res.devices ?? [];
            const refConnected = new Set(
              sharedRHLink
                .refSnapshots(mode)
                .filter((s) => s.connected)
                .map((s) => s.endpoint)
            );
            return this.rhDiscovered
              .filter((d) => !refConnected.has(`${d.host}:${d.port || DEFAULT_RH_PORT}`))
              .map((d, idx) => {
                const ep = `${d.host}:${d.port || DEFAULT_RH_PORT}`;
                const rawLbl = d.label?.trim() || "";
                const dLabel = rawLbl
                  ? /^rh(\d+)$/i.test(rawLbl)
                    ? `R${rawLbl.slice(2)}`
                    : rawLbl
                  : `R${idx + 1}`;
                const nodesMeta = d.nodeCount ? `${d.nodeCount} nodes` : "8 nodes";
                const verMeta = d.serverVersion ? ` · v${d.serverVersion}` : "";
                return {
                  id: `rh-${ep}`,
                  label: `${ep} · RotorHazard (${nodesMeta}${verMeta}) · ${dLabel}`,
                  value: { ...d, label: dLabel },
                  simTimerId: d.timerId,
                };
              });
          },
        });
        this.rhHost = chosen.host;
        this.rhPort = chosen.port || DEFAULT_RH_PORT;
        this.render();
        await this.runConnect();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/No device selected|No port selected|aborted|cancelled|cancel/i.test(msg)) {
          this.errorMsg = msg;
          this.render();
        }
      }
      return;
    }

    if (mode === "fpvgate") {
      bindSimSerialStore(this.store);
      try {
        const chosen = await pickDiscoveredNetworkDevice<FPVGateDiscoveredDevice>({
          title: "Select an FPVGate timer",
          listAriaLabel: "Discovered FPVGate timers",
          scanningText: `Scanning FPVGate Wi-Fi AP (192.168.4.1) and LAN for timers on port ${this.fpvPort || DEFAULT_FPVGATE_PORT}…`,
          emptyText: `No powered-on FPVGate S3 timers found on port ${this.fpvPort || DEFAULT_FPVGATE_PORT}`,
          loadChoices: async () => {
            const res = await sharedFPVGateLink.scanLan(this.store, this.api, this.fpvPort);
            this.fpvDiscovered = res.devices ?? [];
            const refConnected = new Set(
              sharedFPVGateLink
                .refSnapshots(mode)
                .filter((s) => s.connected)
                .map((s) => s.endpoint)
            );
            return this.fpvDiscovered
              .filter((d) => !refConnected.has(`${d.host}:${d.port || DEFAULT_FPVGATE_PORT}`))
              .map((d, idx) => {
                const ep = `${d.host}:${d.port || DEFAULT_FPVGATE_PORT}`;
                const dLabel = d.label?.trim() || `F${idx + 1}`;
                const boardMeta = d.board || "FPVGate S3";
                const nodesMeta = d.nodeCount ? `${d.nodeCount} nodes` : "8 nodes";
                const verMeta = d.firmwareVersion ? ` · v${d.firmwareVersion}` : "";
                return {
                  id: `fpvgate-${ep}`,
                  label: `${ep} · ${boardMeta} (${nodesMeta}${verMeta}) · ${dLabel}`,
                  value: { ...d, label: dLabel },
                  simTimerId: d.timerId,
                };
              });
          },
        });
        this.fpvHost = chosen.host;
        this.fpvPort = chosen.port || DEFAULT_FPVGATE_PORT;
        this.render();
        await this.runConnect();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/No device selected|No port selected|aborted|cancelled|cancel/i.test(msg)) {
          this.errorMsg = msg;
          this.render();
        }
      }
      return;
    }

    if (mode === "slaprf_net" || mode === "slaprf_wifi") {
      bindSimSerialStore(this.store);
      const wifiOnly = mode === "slaprf_wifi";
      try {
        const chosen = await pickDiscoveredNetworkDevice<SlapRFNetworkDiscoveredDevice>({
          title: wifiOnly ? "Select a SlapRF Wi-Fi Hub" : "Select a SlapRF PoE / Network Hub",
          listAriaLabel: wifiOnly
            ? "Discovered SlapRF Wi-Fi Hubs"
            : "Discovered SlapRF PoE and Network Hubs",
          scanningText: wifiOnly
            ? `Scanning for SlapRF Wi-Fi Hubs on UDP :${this.slaprfNetPort || 5480}…`
            : `Scanning for SlapRF PoE / Network Hubs on UDP :${this.slaprfNetPort || 5480}…`,
          emptyText: wifiOnly
            ? `No SlapRF Wi-Fi Hubs discovered on UDP :${this.slaprfNetPort || 5480}`
            : `No SlapRF PoE / Network Hubs discovered on UDP :${this.slaprfNetPort || 5480}`,
          loadChoices: async () => {
            const res = await this.api.discoverSlapRFNetwork();
            return (res.devices ?? [])
              .filter((d) => !wifiOnly || d.transport === "wifi")
              .map((d, idx) => {
                const ep = `${d.host}:${d.port || 5480}`;
                const fp = d.fp || d.fingerprint || "";
                if (d.transport === "wifi") {
                  const hubLbl = d.label ? ` · ${d.label}${fp ? ` (${fp})` : ""}` : fp ? ` · ${fp}` : "";
                  const ssidLbl = d.ssid ? ` · ${d.ssid}` : "";
                  const busySuffix = d.tcpConnected
                    ? ` · In use${d.tcpPeer ? ` by ${d.tcpPeer}` : ""}`
                    : "";
                  return {
                    id: `slaprf-net-${ep}-${idx}`,
                    label: `${ep} · Wi-Fi Hub${hubLbl}${ssidLbl}${busySuffix}`,
                    value: d,
                    simTimerId: d.timerId,
                  };
                }
                const isP4Nano = d.board === "waveshare_p4_nano_wifi6_db";
                const boardName = isP4Nano ? "ESP32-P4-NANO PoE Hub" : d.board || "ESP32-P4 PoE Bridge";
                const attached = d.label ? ` · ${d.label}${fp ? ` (${fp})` : ""}` : "";
                const busySuffix = d.tcpConnected
                  ? ` · In use${d.tcpPeer ? ` by ${d.tcpPeer}` : ""}`
                  : "";
                return {
                  id: `slaprf-net-${ep}-${idx}`,
                  label: `${ep} · ${boardName}${attached}${busySuffix}`,
                  value: d,
                  simTimerId: d.timerId,
                };
              });
          },
        });
        this.slaprfNetHost = chosen.host;
        this.slaprfNetPort = chosen.port || 5480;
        this.render();
        await this.runConnect();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/No device selected|No port selected|aborted|cancelled|cancel/i.test(msg)) {
          this.errorMsg = msg;
          this.render();
        }
      }
      return;
    }

    this.scanning = true;
    this.render();
    try {
      await this.refreshSlapRFRefPool();
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.scanning = false;
      this.render();
    }
  }

  public render(): void {
    if (!this.isActive()) {
      this.el.style.display = "none";
      this.lastConnSig = "";
      this.lastDetailSig = "";
      return;
    }
    this.el.style.display = "";
    this.renderConnectionRow();
    this.renderDetail();
  }

  private renderConnectionRow(): void {
    const connCard = this.slot("ref-conn-card");
    if (isCustomSelectOpenWithin(connCard)) return;
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && connCard.contains(activeEl) && activeEl.tagName === "INPUT") return;

    const caps = capabilitiesSnapshot();
    const omitDirectUsb = caps.portable && caps.nativeUsb === false && !this.store.simulatorRunning;
    const canUseExternal = caps.portable || this.store.simulatorRunning;
    const refMode = this.store.benchmark.referenceMode;
    const connected = this.isReferenceConnected(refMode);
    const isLocked = connected && !this.store.simulatorRunning;

    const sig = JSON.stringify({
      refMode,
      connected,
      sim: this.store.simulatorRunning,
      busy: this.busy,
      scanning: this.scanning,
      err: this.errorMsg,
      laprfHost: this.laprfHost,
      laprfPort: this.laprfPort,
      laprfDisc: this.laprfDiscovered.length,
      rhHost: this.rhHost,
      rhPort: this.rhPort,
      fpvHost: this.fpvHost,
      fpvPort: this.fpvPort,
      slaprfHost: this.slaprfNetHost,
      slaprfPort: this.slaprfNetPort,
      slaprfPorts: this.slaprfPorts.map((p) => p.name),
      slaprfSel: this.slaprfSelectedPort,
      omitDirectUsb,
      canUseExternal,
    });
    if (sig === this.lastConnSig) return;
    this.lastConnSig = sig;

    const optionsHtml = ALL_MODES.filter((opt) => !(omitDirectUsb && opt.usbDirect))
      .map(
        (opt) =>
          `<option value="${opt.value}" ${opt.value === refMode ? "selected" : ""} ${
            !canUseExternal && opt.value !== "slaprf" ? "disabled" : ""
          }>${esc(opt.label)}</option>`
      )
      .join("");

    let fieldsHtml = "";
    let actionsHtml = "";

    if (this.store.simulatorRunning) {
      fieldsHtml = `<span class="note" style="font-size:12.5px;">Simulation streams synchronized Reference telemetry in ${esc(
        formatTimingHardwareModeLabel(refMode)
      )} scale automatically.</span>`;
    } else if (refMode === "laprf") {
      fieldsHtml = `
        <div class="net-conn-field is-ip">
          <input class="input mono net-conn-input" type="text" value="${esc(this.laprfHost)}" data-ref-field="laprf-host" placeholder="192.168.1.9" aria-label="Reference LapRF IP" ${isLocked || this.busy ? "disabled" : ""} />
        </div>
        <div class="net-conn-field is-port-num">
          <input class="input mono net-conn-input" type="number" value="${this.laprfPort}" data-ref-field="laprf-port" aria-label="Reference LapRF port" ${isLocked || this.busy ? "disabled" : ""} />
        </div>`;
      actionsHtml = connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect"}</span></button>
           <button type="button" class="btn net-conn-btn" data-ref-action="discover" ${this.busy ? "disabled" : ""}>${icons.target(14)}<span>Discover</span></button>`;
    } else if (refMode === "rotorhazard") {
      fieldsHtml = `
        <div class="net-conn-field is-ip">
          <input class="input mono net-conn-input" type="text" value="${esc(this.rhHost)}" data-ref-field="rh-host" placeholder="192.168.1.101" aria-label="Reference RotorHazard IP" ${isLocked || this.busy ? "disabled" : ""} />
        </div>
        <div class="net-conn-field is-port-num">
          <input class="input mono net-conn-input" type="number" value="${this.rhPort}" data-ref-field="rh-port" aria-label="Reference RotorHazard port" ${isLocked || this.busy ? "disabled" : ""} />
        </div>`;
      actionsHtml = connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect"}</span></button>
           <button type="button" class="btn net-conn-btn" data-ref-action="discover" ${this.busy ? "disabled" : ""}>${icons.target(14)}<span>Discover</span></button>`;
    } else if (refMode === "fpvgate") {
      fieldsHtml = `
        <div class="net-conn-field is-ip">
          <input class="input mono net-conn-input" type="text" value="${esc(this.fpvHost)}" data-ref-field="fpv-host" placeholder="192.168.4.1" aria-label="Reference FPVGate IP" ${isLocked || this.busy ? "disabled" : ""} />
        </div>
        <div class="net-conn-field is-port-num">
          <input class="input mono net-conn-input" type="number" value="${this.fpvPort}" data-ref-field="fpv-port" aria-label="Reference FPVGate port" ${isLocked || this.busy ? "disabled" : ""} />
        </div>`;
      actionsHtml = connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect"}</span></button>
           <button type="button" class="btn net-conn-btn" data-ref-action="discover" ${this.busy ? "disabled" : ""}>${icons.target(14)}<span>Discover</span></button>`;
    } else if (refMode === "slaprf_net" || refMode === "slaprf_wifi") {
      fieldsHtml = `
        <div class="net-conn-field is-ip">
          <input class="input mono net-conn-input" type="text" value="${esc(this.slaprfNetHost)}" data-ref-field="slaprf-net-host" placeholder="192.168.1.110" aria-label="Reference SlapRF Network IP" ${isLocked || this.busy ? "disabled" : ""} />
        </div>
        <div class="net-conn-field is-port-num">
          <input class="input mono net-conn-input" type="number" value="${this.slaprfNetPort}" data-ref-field="slaprf-net-port" aria-label="Reference SlapRF Network port" ${isLocked || this.busy ? "disabled" : ""} />
        </div>`;
      actionsHtml = connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect"}</span></button>
           <button type="button" class="btn net-conn-btn" data-ref-action="discover" ${this.busy ? "disabled" : ""}>${icons.target(14)}<span>Discover</span></button>`;
    } else if (refMode === "slaprf" || refMode === "slaprf_ble") {
      if (!connected && this.slaprfPorts.length > 0) {
        const portOpts = this.slaprfPorts
          .map(
            (p) =>
              `<option value="${esc(p.name)}" ${p.name === this.slaprfSelectedPort ? "selected" : ""}>${esc(
                p.product ? `${p.name} · ${p.product}` : p.name
              )}</option>`
          )
          .join("");
        fieldsHtml = `
          <div class="net-conn-field" style="min-width:210px;">
            <select class="input net-conn-input" data-ref-field="slaprf-port" aria-label="Reference port">
              ${portOpts}
            </select>
          </div>`;
      }
      actionsHtml = connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect"}</span></button>
           <button type="button" class="btn net-conn-btn" data-ref-action="discover" ${this.scanning || this.busy ? "disabled" : ""}>${icons.target(14)}<span>${this.scanning ? "Scanning…" : "Refresh"}</span></button>`;
    } else {
      actionsHtml = connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect USB</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect USB"}</span></button>`;
    }

    const subbarParts: string[] = [];
    if (this.errorMsg) {
      subbarParts.push(`<div class="sim-error-note">${esc(this.errorMsg)}</div>`);
    }

    connCard.innerHTML = `
      <div class="net-conn-main">
        <div class="net-conn-fields">
          <div class="net-conn-field is-mode">
            <div class="net-conn-mode-select-host">
              <select
                name="benchmark-reference-hardware-mode"
                data-ref-field="mode"
                class="input net-conn-input net-timing-mode-select"
                aria-label="Reference timing system"
                ${isLocked ? 'disabled title="Disconnect Reference timer to switch timing system"' : ""}
              >
                ${optionsHtml}
              </select>
            </div>
          </div>
          ${fieldsHtml ? `<div class="net-conn-mode-fields">${fieldsHtml}</div>` : ""}
        </div>
        <div class="net-conn-actions">
          <div class="net-conn-action-group" style="display:flex;gap:8px;">
            ${actionsHtml}
          </div>
        </div>
      </div>
      ${subbarParts.length > 0 ? `<div class="net-conn-subbar" style="display:block;">${subbarParts.join("")}</div>` : ""}`;

    scanCustomSelects(connCard);
  }

  private scheduleLiveRefresh(): void {
    if (!this.isActive() || this.liveRafId) return;
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      this.renderDetail();
      return;
    }
    this.liveRafId = window.requestAnimationFrame(() => {
      this.liveRafId = 0;
      if (this.isActive()) this.renderDetail();
    });
  }

  private pickLiveRssi(liveRssi: number[], snapRssi: number[] | undefined, mode: TimingHardwareMode): number[] {
    const hasLive = liveRssi.some((v) =>
      Number.isFinite(v) && (isSlapRFMode(mode) ? v < 0 : v > 0)
    );
    if (hasLive) return liveRssi;
    return snapRssi ?? [];
  }

  private patchLiveBars(
    host: HTMLElement,
    mode: TimingHardwareMode,
    rssi: number[],
    activeMask: boolean[],
    engineRxHtml: string
  ): boolean {
    const firstFill = host.querySelector<HTMLElement>('[data-ref-bar-fill="0"]');
    if (!firstFill) return false;

    const rxEl = host.querySelector<HTMLElement>("[data-ref-engine-rx]");
    if (rxEl && rxEl.innerHTML !== engineRxHtml) rxEl.innerHTML = engineRxHtml;

    const isLap = isLapRFMode(mode);
    const isSlap = isSlapRFMode(mode);
    const pctFor = (v: number): number => {
      if (isLap) return Math.max(0, Math.min(100, ((v - 300) / (3400 - 300)) * 100));
      if (isSlap) return Math.max(0, Math.min(100, ((v - DBM_MIN) / (DBM_MAX - DBM_MIN)) * 100));
      return Math.max(0, Math.min(100, (v / 255) * 100));
    };

    for (let idx = 0; idx < activeMask.length; idx++) {
      const active = activeMask[idx];
      const val = rssi[idx];
      const valid = Boolean(
        active && val !== undefined && Number.isFinite(val) && (isSlap ? val < 0 : val > 0)
      );
      const widthStr = `${(valid ? pctFor(val) : 0).toFixed(1)}%`;
      const valStr = !active
        ? ""
        : valid
          ? isSlap
            ? `${Math.round(val)} dBm`
            : `${Math.round(val)}`
          : "—";

      const fillEl = host.querySelector<HTMLElement>(`[data-ref-bar-fill="${idx}"]`);
      if (fillEl && fillEl.style.width !== widthStr) fillEl.style.width = widthStr;
      const valEl = host.querySelector<HTMLElement>(`[data-ref-bar-val="${idx}"]`);
      if (valEl) {
        if (valEl.textContent !== valStr) valEl.textContent = valStr;
        valEl.classList.toggle("mono", valid);
      }
    }
    return true;
  }

  private renderDetail(): void {
    const host = this.slot("ref-timer-detail");
    const intro = this.slot("ref-timer-intro");
    const bm = this.store.benchmark;
    const mode = bm.referenceMode;

    // Update the Reference timer section intro to match the selected hardware type.
    if (intro.dataset.introMode !== mode) {
      intro.dataset.introMode = mode;
      if (isLapRFMode(mode)) {
        intro.innerHTML = `<h2>Reference LapRF timer</h2><p>Live 8-slot RSSI readings (300–3500 scale), gate arming state, clock sync, and measured supply voltage for the Reference LapRF 8-Way timer.</p>`;
      } else if (mode === "rotorhazard_usb") {
        intro.innerHTML = `<h2>Reference RotorHazard USB</h2><p>Live receiver node RSSI readings (0–255 scale), dual Enter/Exit hysteresis thresholds, gate arming state, and serial RTT for the Reference RotorHazard USB timer.</p>`;
      } else if (isRotorHazardMode(mode)) {
        intro.innerHTML = `<h2>Reference RotorHazard</h2><p>Live receiver node RSSI readings (0–255 scale), dual Enter/Exit hysteresis thresholds, gate arming state, and clock sync for the Reference RotorHazard device.</p>`;
      } else if (mode === "fpvgate_usb") {
        intro.innerHTML = `<h2>Reference FPVGate USB</h2><p>Live C5MK receiver node RSSI readings (0–255 scale), dual Enter/Exit hysteresis thresholds, gate arming state, and serial RTT for the Reference FPVGate USB timer.</p>`;
      } else if (mode === "fpvgate_usbnet") {
        intro.innerHTML = `<h2>Reference FPVGate USB Net</h2><p>Live 10-bit C5 / RX5808 receiver RSSI readings (0–255 scale), dual Enter/Exit hysteresis thresholds, timer arming state, and microsecond clock sync over S3 USB-C.</p>`;
      } else if (isFPVGateMode(mode)) {
        intro.innerHTML = `<h2>Reference FPVGate timer</h2><p>Live 10-bit C5 / RX5808 receiver RSSI readings (0–255 scale), dual Enter/Exit hysteresis thresholds, timer arming state, and microsecond clock sync over Wi-Fi or Ethernet.</p>`;
      } else if (mode === "slaprf_ble") {
        intro.innerHTML = `<h2>Reference timer</h2><p>Identity, Bluetooth LE + 2.4 GHz link stats, and live 5.8 GHz channel readings for the Reference SlapRF timer.</p>`;
      } else {
        intro.innerHTML = `<h2>Reference timer</h2><p>Identity, link telemetry, and live 5.8 GHz channel readings for the Reference SlapRF timer.</p>`;
      }
    }

    const refFrames = this.store.historyFor(bm.referenceTelemetryTimerId || BENCHMARK_REF_TIMER_ID);
    const liveRssi = refFrames.length > 0 ? refFrames[refFrames.length - 1].rssi ?? [] : [];
    const engineSamples = refFrames.length;

    let res: { sig: string; structSig?: string; rssi?: number[]; activeMask?: boolean[]; engineRxHtml?: string; html: string };
    if (isLapRFMode(mode)) {
      res = this.buildLapRFDetail(mode, liveRssi, engineSamples);
    } else if (isRotorHazardMode(mode)) {
      res = this.buildRotorHazardDetail(mode, liveRssi, engineSamples);
    } else if (isFPVGateMode(mode)) {
      res = this.buildFPVGateDetail(mode, liveRssi, engineSamples);
    } else {
      res = this.buildSlapRFDetail(mode, liveRssi, engineSamples);
    }

    if (
      res.structSig &&
      res.structSig === this.lastStructSig &&
      res.rssi &&
      res.activeMask &&
      res.engineRxHtml !== undefined &&
      this.patchLiveBars(host, mode, res.rssi, res.activeMask, res.engineRxHtml)
    ) {
      this.lastDetailSig = res.sig;
      return;
    }

    if (res.sig === this.lastDetailSig) return;
    this.lastDetailSig = res.sig;
    this.lastStructSig = res.structSig ?? "";
    host.innerHTML = res.html;
  }

  private fmtEngineSamples(n: number): string {
    const v = Math.max(0, Math.round(n));
    const compact = v >= 1_000_000 ? `${(v / 1_000_000).toFixed(2)}M` : v >= 10_000 ? `${(v / 1_000).toFixed(1)}k` : String(v);
    return `<span class="net-metric-pair"><span class="net-num-slot is-frames">${compact}</span> <span>samples</span></span>`;
  }

  private fmtLapRFRtcSync(connected: boolean, rtcSynced: boolean, rtcOffsetMs: number): string {
    if (!connected) return "—";
    if (!rtcSynced) return "Syncing…";
    const abs = Math.abs(rtcOffsetMs);
    const sign = rtcOffsetMs >= 0 ? "+" : "-";
    if (abs < 1000) return `Synced (${sign}${Math.round(abs)} ms)`;
    const totalSec = Math.round(abs / 1000);
    if (totalSec < 60) return `Synced (${sign}${(abs / 1000).toFixed(1)}s)`;
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return `Synced (${sign}${h}h ${m}m)`;
    return `Synced (${sign}${m}m ${s}s)`;
  }

  private buildLapRFDetail(
    mode: TimingHardwareMode,
    fallbackRssi: number[],
    engineSamples: number
  ): { sig: string; structSig?: string; rssi?: number[]; activeMask?: boolean[]; engineRxHtml?: string; html: string } {
    const isUSBMode = mode === "laprf_usb";
    const snaps = sharedLapRFLink.refSnapshots(mode).filter((s) => s.connected);
    const simOnline = this.store.simulatorRunning && this.store.benchmark.referenceOnline;
    const snap =
      snaps[0] ??
      (simOnline
        ? {
            timerId: BENCHMARK_REF_TIMER_ID,
            label: "L1",
            transport: "sim" as const,
            endpoint: isUSBMode ? "sim-laprf-usb" : "sim-laprf:5403",
            connected: true,
            voltageMv: 12400,
            gateArmed: true,
            rtcSynced: true,
            rtcOffsetMs: 0.4,
            framesRx: engineSamples,
            passingsRx: 0,
            slotRssi: fallbackRssi,
            slotFreqsMhz: this.store.pilots.slice(0, 8).map((p) => (p.enabled ? p.frequencyMhz : 0)),
            slotThresholds: Array(8).fill(800),
          }
        : null);

    const pctRssi = (val: number) => Math.max(0, Math.min(100, ((val - 300) / (3400 - 300)) * 100));

    if (!snap) {
      const sig = `laprf-empty|${mode}`;
      const emptyBarsHtml = Array.from({ length: 8 }, (_, idx) => `
        <div class="debug-net-inspector-bar-row net-node-bar-row is-muted">
          <span class="net-node-bar-label">
            <span class="debug-ch-inline" style="background:transparent;box-shadow:inset 0 0 0 1.5px #64748b"></span>
            <strong>Slot ${idx + 1}</strong> <span class="muted mono">—</span>
          </span>
          <div class="debug-bar-track" style="position:relative">
            <span class="debug-bar-fill" style="width:0%"></span>
          </div>
          <span class="net-node-bar-val">—</span>
        </div>`).join("");

      return {
        sig,
        html: `
          <div style="display:flex;flex-direction:column;gap:14px">
            <div class="card card-flush" data-ref-detail-kind="laprf" data-empty-shell="1">
              <div class="net-device-card-head">
                <span class="debug-led-status">
                  <span class="timer-color-dot is-off" title="Disconnected"></span>
                  <span class="debug-head-note">
                    <strong>—</strong> · <span class="mono">—</span>
                  </span>
                </span>
                <div class="debug-connect-actions">
                  <span class="badge">—</span>
                </div>
              </div>
              <div class="debug-net-inspector-kpis net-device-card-kpis">
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Supply voltage</span>
                  <strong class="debug-net-inspector-kpi-val mono">—</strong>
                </div>
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Timer state</span>
                  <strong class="debug-net-inspector-kpi-val">—</strong>
                </div>
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Clock sync</span>
                  <strong class="debug-net-inspector-kpi-val mono">—</strong>
                </div>
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Engine received</span>
                  <strong class="debug-net-inspector-kpi-val mono">—</strong>
                </div>
              </div>
              <div class="net-device-card-body">
                <div class="debug-subbox">
                  <div class="debug-net-inspector-bars-wrap">
                    <div class="debug-subbar">
                      <span class="debug-chart-title">8-slot receiver RSSI (300–3500 scale)</span>
                      <span class="note">Tick mark = slot crossing threshold</span>
                    </div>
                    <div class="debug-net-inspector-bars">${emptyBarsHtml}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>`,
      };
    }

    const rssi = this.pickLiveRssi(fallbackRssi, snap.slotRssi, mode);
    const color = timerColor(this.store, snap.timerId || BENCHMARK_REF_TIMER_ID);
    const voltText = snap.voltageMv > 0 ? `${(snap.voltageMv / 1000).toFixed(1)} V` : "—";
    const gateText = snap.gateArmed ? "Armed" : "Standby";
    const rtcText = this.fmtLapRFRtcSync(snap.connected, snap.rtcSynced, snap.rtcOffsetMs);
    const engineRxHtml = this.fmtEngineSamples(Math.max(snap.framesRx || 0, engineSamples));
    const activeMask = Array.from({ length: 8 }, (_, idx) => {
      const freq = snap.slotFreqsMhz?.[idx] ?? (this.store.pilots[idx]?.enabled ? this.store.pilots[idx].frequencyMhz : 0);
      return freq > 0;
    });

    const structSig = JSON.stringify({
      k: "laprf",
      mode,
      id: snap.timerId,
      lbl: snap.label,
      ep: snap.endpoint,
      v: voltText,
      g: gateText,
      rtc: rtcText,
      freqs: snap.slotFreqsMhz ?? [],
      thresholds: snap.slotThresholds ?? [],
    });
    const sig = `${structSig}|${Math.max(snap.framesRx || 0, engineSamples)}|${rssi.slice(0, 8).map((v) => Math.round(v)).join(",")}`;

    const barsHtml = Array.from({ length: 8 }, (_, idx) => {
      const freq = snap.slotFreqsMhz?.[idx] ?? (this.store.pilots[idx]?.enabled ? this.store.pilots[idx].frequencyMhz : 0);
      const active = freq > 0;
      const val = rssi[idx] ?? 0;
      const valid = Boolean(active && val > 0);
      const widthPct = valid ? pctRssi(val) : 0;
      const thresh = snap.slotThresholds?.[idx] || 800;
      const threshPct = pctRssi(thresh);
      const labelHtml = active
        ? `<span class="debug-ch-inline" style="background:#94a3b8"></span><strong>Slot ${idx + 1}</strong> <span class="muted mono">${esc(formatHardwareFreq(freq))}</span>`
        : `<span class="debug-ch-inline" style="background:transparent;box-shadow:inset 0 0 0 1.5px #64748b"></span><strong>Slot ${idx + 1}</strong> <span class="muted">Disabled</span>`;

      return `
        <div class="debug-net-inspector-bar-row net-node-bar-row ${active ? "" : "is-muted"}">
          <span class="net-node-bar-label">${labelHtml}</span>
          <div class="debug-bar-track" style="position:relative">
            <span class="debug-bar-fill" data-ref-bar-fill="${idx}" style="width:${widthPct.toFixed(1)}%"></span>
            ${active ? `<span class="net-bar-thresh-tick is-laprf" title="Threshold ${Math.round(thresh)}" style="left:${threshPct.toFixed(1)}%"></span>` : ""}
          </div>
          <span class="net-node-bar-val ${valid ? "mono" : ""}" data-ref-bar-val="${idx}">${!active ? "" : valid ? `${Math.round(val)}` : "—"}</span>
        </div>`;
    }).join("");

    return {
      sig,
      structSig,
      rssi,
      activeMask,
      engineRxHtml,
      html: `
        <div style="display:flex;flex-direction:column;gap:14px">
          <div class="card card-flush" data-ref-detail-kind="laprf">
            <div class="net-device-card-head is-laprf-card-head">
              <span class="debug-led-status net-device-head-title">
                <span class="timer-color-dot is-live" style="--c:${esc(color)}" title="Connected"></span>
                <span class="debug-head-note">
                  <strong>${esc(snap.label)}</strong> · <span class="mono">${esc(snap.endpoint)}</span>
                </span>
              </span>
              <div class="debug-connect-actions">
                ${
                  !this.store.simulatorRunning
                    ? `<button class="btn net-conn-btn" type="button" data-ref-action="disconnect">
                         ${icons.plugOff(14)}<span>Disconnect</span>
                       </button>`
                    : `<span class="badge badge-good">Simulated</span>`
                }
              </div>
            </div>
            <div class="debug-net-inspector-kpis net-device-card-kpis">
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Supply voltage</span>
                <strong class="debug-net-inspector-kpi-val mono">${voltText}</strong>
              </div>
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Timer state</span>
                <strong class="debug-net-inspector-kpi-val">${gateText}</strong>
              </div>
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Clock sync</span>
                <strong class="debug-net-inspector-kpi-val mono">${rtcText}</strong>
              </div>
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Engine received</span>
                <strong class="debug-net-inspector-kpi-val mono" data-ref-engine-rx>${engineRxHtml}</strong>
              </div>
            </div>
            <div class="net-device-card-body">
              <div class="debug-subbox">
                <div class="debug-net-inspector-bars-wrap">
                  <div class="debug-subbar">
                    <span class="debug-chart-title">8-slot receiver RSSI (300–3500 scale)</span>
                    <span class="note">Tick mark = slot crossing threshold</span>
                  </div>
                  <div class="debug-net-inspector-bars">${barsHtml}</div>
                </div>
              </div>
            </div>
          </div>
        </div>`,
    };
  }

  private buildRotorHazardDetail(
    mode: TimingHardwareMode,
    fallbackRssi: number[],
    engineSamples: number
  ): { sig: string; structSig?: string; rssi?: number[]; activeMask?: boolean[]; engineRxHtml?: string; html: string } {
    const isUSBMode = mode === "rotorhazard_usb";
    const snaps = sharedRHLink.refSnapshots(mode).filter((s) => s.connected);
    const simOnline = this.store.simulatorRunning && this.store.benchmark.referenceOnline;
    const snap =
      snaps[0] ??
      (simOnline
        ? {
            timerId: BENCHMARK_REF_TIMER_ID,
            label: "R1",
            transport: "sim" as const,
            endpoint: isUSBMode ? "sim-rh-usb" : "sim-rh:5000",
            connected: true,
            authOk: true,
            authKnown: true,
            serverVersion: "4.2.0",
            nodeCount: 8,
            gateArmed: true,
            clockSynced: true,
            clockOffsetMs: 0.4,
            heartbeatsRx: engineSamples,
            passesRx: 0,
            slotRssi: fallbackRssi,
            crossingFlag: Array(8).fill(false),
            nodeEnterLevels: Array(8).fill(95),
            nodeExitLevels: Array(8).fill(70),
            nodeFreqsMhz: this.store.pilots.slice(0, 8).map((p) => (p.enabled ? p.frequencyMhz : 0)),
          }
        : null);

    const pctRssi = (val: number) => Math.max(0, Math.min(100, (val / 255) * 100));

    if (!snap) {
      const sig = `rh-empty|${mode}`;
      const emptyBarsHtml = Array.from({ length: 8 }, (_, idx) => `
        <div class="debug-net-inspector-bar-row net-node-bar-row is-muted">
          <span class="net-node-bar-label">
            <span class="debug-ch-inline" style="background:transparent;box-shadow:inset 0 0 0 1.5px #64748b"></span>
            <strong>Node ${idx + 1}</strong> <span class="muted mono">—</span>
          </span>
          <div class="debug-bar-track" style="position:relative">
            <span class="debug-bar-fill" style="width:0%"></span>
          </div>
          <span class="net-node-bar-val">—</span>
        </div>`).join("");

      return {
        sig,
        html: `
          <div style="display:flex;flex-direction:column;gap:14px">
            <div class="card card-flush" data-ref-detail-kind="rotorhazard" data-empty-shell="1">
              <div class="net-device-card-head">
                <span class="debug-led-status">
                  <span class="timer-color-dot is-off" title="Disconnected"></span>
                  <span class="debug-head-note">
                    <strong>—</strong> · <span class="mono">—</span>
                  </span>
                </span>
                <div class="debug-connect-actions">
                  <span class="badge">—</span>
                </div>
              </div>
              <div class="debug-net-inspector-kpis net-device-card-kpis">
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">${isUSBMode ? "Serial link" : "Server &amp; Auth"}</span>
                  <strong class="debug-net-inspector-kpi-val">—</strong>
                </div>
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Timer state</span>
                  <strong class="debug-net-inspector-kpi-val">—</strong>
                </div>
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Clock sync</span>
                  <strong class="debug-net-inspector-kpi-val mono">—</strong>
                </div>
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Engine received</span>
                  <strong class="debug-net-inspector-kpi-val mono">—</strong>
                </div>
              </div>
              <div class="net-device-card-body">
                <div class="debug-subbox">
                  <div class="debug-net-inspector-bars-wrap">
                    <div class="debug-subbar">
                      <span class="debug-chart-title">8-node receiver RSSI (0–255 scale)</span>
                      <span class="note">Yellow tick = Exit · Green tick = Enter</span>
                    </div>
                    <div class="debug-net-inspector-bars">${emptyBarsHtml}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>`,
      };
    }

    const rssi = this.pickLiveRssi(fallbackRssi, snap.slotRssi, mode);
    const color = timerColor(this.store, snap.timerId || BENCHMARK_REF_TIMER_ID);
    const nodeCount = Math.max(1, Math.min(8, snap.nodeCount || 8));
    const serverText = isUSBMode
      ? `${snap.baudRate ? `${snap.baudRate} baud` : "115200 baud"}${snap.apiLevel ? ` · API v${snap.apiLevel}` : ""}`
      : `${snap.serverVersion ? `v${snap.serverVersion}` : "Connected"}${snap.authKnown ? (snap.authOk ? " · Admin" : " · Guest") : ""}`;
    const gateText = snap.gateArmed ? "Armed" : "Standby";
    const clkText = snap.clockSynced
      ? `Synced (${Math.abs(snap.clockOffsetMs) < 0.5 ? "<1" : snap.clockOffsetMs.toFixed(1)} ms RTT)`
      : "Syncing…";
    const engineRxHtml = this.fmtEngineSamples(Math.max(snap.heartbeatsRx || 0, engineSamples));
    const activeMask = Array.from({ length: nodeCount }, (_, idx) => {
      const freq = snap.nodeFreqsMhz?.[idx] ?? (this.store.pilots[idx]?.enabled ? this.store.pilots[idx].frequencyMhz : 0);
      return freq > 0;
    });
    const authBadge = isUSBMode
      ? `<span class="badge badge-good">USB · ${nodeCount} nodes</span>`
      : !snap.authKnown
        ? `<span class="badge">Auth pending</span>`
        : snap.authOk
          ? `<span class="badge badge-good">Auth OK</span>`
          : `<span class="badge badge-warn">Guest (Read-only)</span>`;

    const structSig = JSON.stringify({
      k: "rh",
      mode,
      id: snap.timerId,
      lbl: snap.label,
      ep: snap.endpoint,
      srv: serverText,
      g: gateText,
      clk: clkText,
      freqs: snap.nodeFreqsMhz ?? [],
      cross: snap.crossingFlag ?? [],
    });
    const sig = `${structSig}|${Math.max(snap.heartbeatsRx || 0, engineSamples)}|${rssi.slice(0, nodeCount).map((v) => Math.round(v)).join(",")}`;

    const barsHtml = Array.from({ length: nodeCount }, (_, idx) => {
      const freq = snap.nodeFreqsMhz?.[idx] ?? (this.store.pilots[idx]?.enabled ? this.store.pilots[idx].frequencyMhz : 0);
      const active = freq > 0;
      const val = rssi[idx] ?? 0;
      const crossing = Boolean(snap.crossingFlag?.[idx]);
      const valid = Boolean(active && val > 0);
      const widthPct = valid ? pctRssi(val) : 0;
      const enterLvl = snap.nodeEnterLevels?.[idx] || 95;
      const exitLvl = snap.nodeExitLevels?.[idx] || 70;
      const enterPct = pctRssi(enterLvl);
      const exitPct = pctRssi(exitLvl);
      const labelHtml = active
        ? `<span class="debug-ch-inline" style="background:#94a3b8"></span><strong>Node ${idx + 1}</strong> <span class="muted mono">${esc(formatHardwareFreq(freq))}</span>`
        : `<span class="debug-ch-inline" style="background:transparent;box-shadow:inset 0 0 0 1.5px #64748b"></span><strong>Node ${idx + 1}</strong> <span class="muted">Disabled</span>`;
      const isCross = Boolean(active && crossing);

      return `
        <div class="debug-net-inspector-bar-row net-node-bar-row ${active ? "" : "is-muted"}">
          <span class="net-node-bar-label">${labelHtml}</span>
          <div class="debug-bar-track" style="position:relative">
            <span class="debug-bar-fill" data-ref-bar-fill="${idx}" style="width:${widthPct.toFixed(1)}%"></span>
            ${
              active
                ? `<span class="net-bar-thresh-tick is-rh-exit" title="Exit threshold ${Math.round(exitLvl)}" style="left:${exitPct.toFixed(1)}%"></span>
                   <span class="net-bar-thresh-tick is-rh-enter" title="Enter threshold ${Math.round(enterLvl)}" style="left:${enterPct.toFixed(1)}%"></span>
                   <span class="net-node-crossing-tag mono" ${isCross ? "" : "hidden"}>${isCross ? "CROSSING" : ""}</span>`
                : ""
            }
          </div>
          <span class="net-node-bar-val ${active ? "mono" : ""} ${isCross ? "is-crossing" : ""}" data-ref-bar-val="${idx}">${!active ? "" : `${Math.round(val)}`}</span>
        </div>`;
    }).join("");

    return {
      sig,
      structSig,
      rssi,
      activeMask,
      engineRxHtml,
      html: `
        <div style="display:flex;flex-direction:column;gap:14px">
          <div class="card card-flush" data-ref-detail-kind="rotorhazard">
            <div class="net-device-card-head">
              <span class="debug-led-status net-device-head-title">
                <span class="timer-color-dot is-live" style="--c:${esc(color)}" title="Connected"></span>
                <span class="debug-head-note">
                  <strong>${esc(snap.label)}</strong> · <span class="mono">${esc(snap.endpoint)}</span>
                </span>
              </span>
              <div class="debug-connect-actions">
                ${authBadge}
                ${
                  !this.store.simulatorRunning
                    ? `<button class="btn net-conn-btn" type="button" data-ref-action="disconnect">
                         ${icons.plugOff(14)}<span>Disconnect</span>
                       </button>`
                    : ""
                }
              </div>
            </div>
            <div class="debug-net-inspector-kpis net-device-card-kpis">
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">${isUSBMode ? "Serial link" : "Server &amp; Auth"}</span>
                <strong class="debug-net-inspector-kpi-val">${esc(serverText)}</strong>
              </div>
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Timer state</span>
                <strong class="debug-net-inspector-kpi-val">${gateText}</strong>
              </div>
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Clock sync</span>
                <strong class="debug-net-inspector-kpi-val mono">${clkText}</strong>
              </div>
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Engine received</span>
                <strong class="debug-net-inspector-kpi-val mono" data-ref-engine-rx>${engineRxHtml}</strong>
              </div>
            </div>
            <div class="net-device-card-body">
              <div class="debug-subbox">
                <div class="debug-net-inspector-bars-wrap">
                  <div class="debug-subbar">
                    <span class="debug-chart-title">${nodeCount}-node receiver RSSI (0–255 scale)</span>
                    <span class="note">Yellow tick = Exit · Green tick = Enter</span>
                  </div>
                  <div class="debug-net-inspector-bars">${barsHtml}</div>
                </div>
              </div>
            </div>
          </div>
        </div>`,
    };
  }

  private buildFPVGateDetail(
    mode: TimingHardwareMode,
    fallbackRssi: number[],
    engineSamples: number
  ): { sig: string; structSig?: string; rssi?: number[]; activeMask?: boolean[]; engineRxHtml?: string; html: string } {
    const snaps = sharedFPVGateLink.refSnapshots(mode).filter((s) => s.connected);
    const simOnline = this.store.simulatorRunning && this.store.benchmark.referenceOnline;
    const snap =
      snaps[0] ??
      (simOnline
        ? {
            timerId: BENCHMARK_REF_TIMER_ID,
            label: "F1",
            transport: "sim" as const,
            endpoint: mode === "fpvgate_usb" ? "sim-fpvgate-usb" : "192.168.4.1:80",
            connected: true,
            firmwareVersion: "1.4.0",
            board: "FPVGate S3",
            radio: 2,
            rawMax: 1023,
            wsConnected: true,
            sampleHz: 100,
            nodeCount: 8,
            gateArmed: true,
            mirrorRace: false,
            clockSynced: true,
            clockSyncMs: 0.3,
            heartbeatsRx: engineSamples,
            passesRx: 0,
            slotRssi: fallbackRssi,
            crossingFlag: Array(8).fill(false),
            nodeEnterLevels: Array(8).fill(120),
            nodeExitLevels: Array(8).fill(92),
            nodeFreqsMhz: this.store.pilots.slice(0, 8).map((p) => (p.enabled ? p.frequencyMhz : 0)),
          }
        : null);

    const pctRssi = (val: number) => Math.max(0, Math.min(100, (val / 255) * 100));

    if (!snap) {
      const sig = `fpvgate-empty|${mode}`;
      const emptyBarsHtml = Array.from({ length: 8 }, (_, idx) => `
        <div class="debug-net-inspector-bar-row net-node-bar-row is-muted">
          <span class="net-node-bar-label">
            <span class="debug-ch-inline" style="background:transparent;box-shadow:inset 0 0 0 1.5px #64748b"></span>
            <strong>Node ${idx + 1}</strong> <span class="muted mono">-</span>
          </span>
          <div class="debug-bar-track" style="position:relative">
            <span class="debug-bar-fill" style="width:0%"></span>
          </div>
          <span class="net-node-bar-val">-</span>
        </div>`).join("");

      return {
        sig,
        html: `
          <div style="display:flex;flex-direction:column;gap:14px">
            <div class="card card-flush" data-ref-detail-kind="fpvgate" data-empty-shell="1">
              <div class="net-device-card-head">
                <span class="debug-led-status">
                  <span class="timer-color-dot is-off" title="Disconnected"></span>
                  <span class="debug-head-note">
                    <strong>-</strong> · <span class="mono">-</span>
                  </span>
                </span>
                <div class="debug-connect-actions">
                  <span class="badge">-</span>
                </div>
              </div>
              <div class="debug-net-inspector-kpis net-device-card-kpis">
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Board &amp; Firmware</span>
                  <strong class="debug-net-inspector-kpi-val">-</strong>
                </div>
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Timer state</span>
                  <strong class="debug-net-inspector-kpi-val">-</strong>
                </div>
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Clock sync</span>
                  <strong class="debug-net-inspector-kpi-val mono">-</strong>
                </div>
                <div class="debug-net-inspector-kpi">
                  <span class="debug-net-inspector-kpi-label">Engine received</span>
                  <strong class="debug-net-inspector-kpi-val mono">-</strong>
                </div>
              </div>
              <div class="net-device-card-body">
                <div class="debug-subbox">
                  <div class="debug-net-inspector-bars-wrap">
                    <div class="debug-subbar">
                      <span class="debug-chart-title">8-node receiver RSSI (0-255 scale)</span>
                      <span class="note">Yellow tick = Exit · Green tick = Enter</span>
                    </div>
                    <div class="debug-net-inspector-bars">${emptyBarsHtml}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>`,
      };
    }

    const rssi = this.pickLiveRssi(fallbackRssi, snap.slotRssi, mode);
    const color = timerColor(this.store, snap.timerId || BENCHMARK_REF_TIMER_ID);
    const nodeCount = Math.max(1, Math.min(8, snap.nodeCount || 8));
    const isC5 = (snap.rawMax ?? 0) >= 1023 || snap.radio === 2 || nodeCount > 1;
    const rxBadge = isC5
      ? `<span class="badge badge-good">10-bit C5 · ${nodeCount} nodes</span>`
      : `<span class="badge">RX5808 · 1 node</span>`;
    const wsBadge = snap.wsConnected
      ? `<span class="badge badge-good">WS v1${snap.sampleHz ? ` · ${snap.sampleHz} Hz` : ""}</span>`
      : "";
    const fwClean = (snap.firmwareVersion ?? "").replace(/^v/i, "");
    const boardText = `${snap.board || "FPVGate S3"}${fwClean ? ` · v${fwClean}` : ""}`;
    const gateText = snap.gateArmed ? "Armed" : "Standby";
    const clkText = snap.clockSynced
      ? `Synced (±${snap.clockSyncMs < 0.5 ? "<0.5" : snap.clockSyncMs.toFixed(1)} ms)`
      : "Syncing…";
    const engineRxHtml = this.fmtEngineSamples(Math.max(snap.heartbeatsRx || 0, engineSamples));
    const activeMask = Array.from({ length: nodeCount }, (_, idx) => {
      const freq = snap.nodeFreqsMhz?.[idx] ?? (this.store.pilots[idx]?.enabled ? this.store.pilots[idx].frequencyMhz : 0);
      return freq > 0;
    });

    const structSig = JSON.stringify({
      k: "fpvgate",
      mode,
      id: snap.timerId,
      lbl: snap.label,
      ep: snap.endpoint,
      board: boardText,
      g: gateText,
      clk: clkText,
      freqs: snap.nodeFreqsMhz ?? [],
      cross: snap.crossingFlag ?? [],
    });
    const sig = `${structSig}|${Math.max(snap.heartbeatsRx || 0, engineSamples)}|${rssi.slice(0, nodeCount).map((v) => Math.round(v)).join(",")}`;

    const barsHtml = Array.from({ length: nodeCount }, (_, idx) => {
      const freq = snap.nodeFreqsMhz?.[idx] ?? (this.store.pilots[idx]?.enabled ? this.store.pilots[idx].frequencyMhz : 0);
      const active = freq > 0;
      const val = rssi[idx] ?? 0;
      const crossing = Boolean(snap.crossingFlag?.[idx]);
      const valid = Boolean(active && val > 0);
      const widthPct = valid ? pctRssi(val) : 0;
      const enterLvl = snap.nodeEnterLevels?.[idx] || 120;
      const exitLvl = snap.nodeExitLevels?.[idx] || 92;
      const enterPct = pctRssi(enterLvl);
      const exitPct = pctRssi(exitLvl);
      const labelHtml = active
        ? `<span class="debug-ch-inline" style="background:#94a3b8"></span><strong>Node ${idx + 1}</strong> <span class="muted mono">${esc(formatHardwareFreq(freq))}</span>`
        : `<span class="debug-ch-inline" style="background:transparent;box-shadow:inset 0 0 0 1.5px #64748b"></span><strong>Node ${idx + 1}</strong> <span class="muted">Disabled</span>`;
      const isCross = Boolean(active && crossing);

      return `
        <div class="debug-net-inspector-bar-row net-node-bar-row ${active ? "" : "is-muted"}">
          <span class="net-node-bar-label">${labelHtml}</span>
          <div class="debug-bar-track" style="position:relative">
            <span class="debug-bar-fill" data-ref-bar-fill="${idx}" style="width:${widthPct.toFixed(1)}%"></span>
            ${
              active
                ? `<span class="net-bar-thresh-tick is-rh-exit" title="Exit threshold ${Math.round(exitLvl)}" style="left:${exitPct.toFixed(1)}%"></span>
                   <span class="net-bar-thresh-tick is-rh-enter" title="Enter threshold ${Math.round(enterLvl)}" style="left:${enterPct.toFixed(1)}%"></span>
                   <span class="net-node-crossing-tag mono" ${isCross ? "" : "hidden"}>${isCross ? "CROSSING" : ""}</span>`
                : ""
            }
          </div>
          <span class="net-node-bar-val ${active ? "mono" : ""} ${isCross ? "is-crossing" : ""}" data-ref-bar-val="${idx}">${!active ? "" : `${Math.round(val)}`}</span>
        </div>`;
    }).join("");

    return {
      sig,
      structSig,
      rssi,
      activeMask,
      engineRxHtml,
      html: `
        <div style="display:flex;flex-direction:column;gap:14px">
          <div class="card card-flush" data-ref-detail-kind="fpvgate">
            <div class="net-device-card-head">
              <span class="debug-led-status net-device-head-title">
                <span class="timer-color-dot is-live" style="--c:${esc(color)}" title="Connected"></span>
                <span class="debug-head-note">
                  <strong>${esc(snap.label)}</strong> · <span class="mono">${esc(snap.endpoint)}</span>
                </span>
              </span>
              <div class="debug-connect-actions">
                ${rxBadge}
                ${wsBadge}
                ${
                  !this.store.simulatorRunning
                    ? `<button class="btn net-conn-btn" type="button" data-ref-action="disconnect">
                         ${icons.plugOff(14)}<span>Disconnect</span>
                       </button>`
                    : ""
                }
              </div>
            </div>
            <div class="debug-net-inspector-kpis net-device-card-kpis">
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Board &amp; Firmware</span>
                <strong class="debug-net-inspector-kpi-val">${esc(boardText)}</strong>
              </div>
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Timer state</span>
                <strong class="debug-net-inspector-kpi-val">${gateText}</strong>
              </div>
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Clock sync</span>
                <strong class="debug-net-inspector-kpi-val mono">${clkText}</strong>
              </div>
              <div class="debug-net-inspector-kpi">
                <span class="debug-net-inspector-kpi-label">Engine received</span>
                <strong class="debug-net-inspector-kpi-val mono" data-ref-engine-rx>${engineRxHtml}</strong>
              </div>
            </div>
            <div class="net-device-card-body">
              <div class="debug-subbox">
                <div class="debug-net-inspector-bars-wrap">
                  <div class="debug-subbar">
                    <span class="debug-chart-title">${nodeCount}-node receiver RSSI (0-255 scale)</span>
                    <span class="note">Yellow tick = Exit · Green tick = Enter</span>
                  </div>
                  <div class="debug-net-inspector-bars">${barsHtml}</div>
                </div>
              </div>
            </div>
          </div>
        </div>`,
    };
  }

  private buildSlapRFDetail(
    mode: TimingHardwareMode,
    fallbackRssi: number[],
    engineSamples: number
  ): { sig: string; structSig?: string; rssi?: number[]; activeMask?: boolean[]; engineRxHtml?: string; html: string } {
    const isBle = mode === "slaprf_ble";
    const isWifi = mode === "slaprf_wifi";
    const isNet = mode === "slaprf_net";
    const simOnline = this.store.simulatorRunning && this.store.benchmark.referenceOnline;
    const connected = Boolean(this.slaprfRefSlot?.connected) || simOnline;

    if (!connected) {
      const sig = `slaprf-empty|${mode}`;
      return {
        sig,
        html: `
          <div data-ref-detail-kind="slaprf" data-empty-shell="1">
            <div class="debug-status-topbar">
              <span class="debug-led-status">
                <span class="status-dot"></span>
                <span class="debug-head-note"><strong>${
                  isBle ? "Bluetooth Hub" : isWifi ? "Wi-Fi Hub (2.4 GHz)" : isNet ? "PoE / Network Hub" : "Reference Hub"
                }</strong> · ${
                  isBle
                    ? "No Bluetooth Hub connected"
                    : isWifi
                      ? "No Wi-Fi Hub connected"
                      : isNet
                        ? "No PoE / Network Hub connected"
                        : "No Reference Hub connected"
                }</span>
              </span>
              <div class="debug-connect-actions">
                <span class="badge">${
                  isBle ? "Bluetooth · Idle" : isWifi ? "Wi-Fi · Idle" : isNet ? "Ethernet · Idle" : "USB · Idle"
                }</span>
              </div>
            </div>
            <div class="debug-subbox">
              <p class="note">${
                isBle
                  ? "No Reference SlapRF Bluetooth Hub is currently connected. Click Connect above to link wirelessly."
                  : isWifi
                    ? "No Reference SlapRF Wi-Fi Hub is currently connected. Enter its IP address or click Discover above."
                    : isNet
                      ? "No Reference SlapRF PoE / Network Hub is currently connected. Enter its IP address or click Discover above."
                      : "No Reference SlapRF Hub is currently connected. Select a USB port above and click Connect."
              }</p>
            </div>
          </div>`,
      };
    }

    const st = this.slaprfRefSlot?.lastStatus;
    const label = st?.label || "H1 (Ref)";
    const fp = st?.fp || (simOnline ? "SIM-REF" : "—");
    const fw = st?.fw || (simOnline ? "sim" : "—");
    const mac = st?.mac || this.slaprfRefSlot?.portName || "—";
    const ch = st?.ch ?? 1;
    const frames = Math.max(st?.frames ?? 0, engineSamples);
    const rate = st?.sweepHz ? (isBle ? st.sweepHz : st.sweepHz / 2) : 50;
    const seqText = st?.sweeps ? `#${st.sweeps}` : frames > 0 ? `#${frames}` : "—";
    const dbm = this.pickLiveRssi(fallbackRssi, st?.dbm, mode);
    const transportBadge = isBle
      ? "Bluetooth Connected"
      : isWifi
        ? "Wi-Fi Connected"
        : isNet
          ? "Ethernet Connected"
          : "USB-C Connected";
    const roleTag = isBle
      ? "HUB · BLUETOOTH"
      : isWifi
        ? "HUB · WI-FI AP"
        : isNet
          ? "HUB · POE ETHERNET"
          : "HUB · USB-C";
    const sourceLabel = isBle
      ? "Direct via Bluetooth"
      : isWifi
        ? "Direct via Wi-Fi"
        : isNet
          ? "Direct via PoE Ethernet"
          : "Direct via USB-C";

    const pilots = this.store.pilots.slice(0, 8);
    const activeMask = pilots.map((p) => Boolean(p.enabled));
    const engineRxHtml = this.fmtEngineSamples(engineSamples);

    const structSig = JSON.stringify({
      k: "slaprf",
      mode,
      label,
      fp,
      fw,
      mac,
      rate,
      pilots: pilots.map((p) => `${p.callsign}:${p.frequencyMhz}:${p.enabled ? 1 : 0}`),
    });
    const sig = `${structSig}|${frames}|${dbm.slice(0, 8).map((v) => Math.round(v)).join(",")}`;

    const pctDbm = (v: number) => Math.max(0, Math.min(100, ((v - DBM_MIN) / (DBM_MAX - DBM_MIN)) * 100));
    const barsHtml = pilots
      .map((p, idx) => {
        const v = dbm[idx];
        const valid = v !== undefined && Number.isFinite(v) && v < 0;
        const pct = valid ? pctDbm(v) : 0;
        return `
          <div class="debug-net-inspector-bar-row net-node-bar-row ${p.enabled ? "" : "is-muted"}">
            <span class="net-node-bar-label">
              <span class="debug-ch-inline" style="background:${esc(p.color || "#a78bfa")}"></span>
              <strong>${esc(p.callsign)}</strong> <span class="muted mono">${esc(formatHardwareFreq(p.frequencyMhz))}</span>
            </span>
            <div class="debug-bar-track" style="position:relative">
              <span class="debug-bar-fill" data-ref-bar-fill="${idx}" style="width:${pct.toFixed(1)}%;background:${esc(p.color || "#a78bfa")}"></span>
            </div>
            <span class="net-node-bar-val ${valid ? "mono" : ""}" data-ref-bar-val="${idx}">${valid ? `${Math.round(v)} dBm` : "—"}</span>
          </div>`;
      })
      .join("");

    return {
      sig,
      structSig,
      rssi: dbm,
      activeMask,
      engineRxHtml,
      html: `
        <div data-ref-detail-kind="slaprf">
          <div class="debug-status-topbar is-net-timer-topbar">
            <span class="debug-led-status">
              <span class="status-dot is-up"></span>
              <span class="debug-head-note"><strong>${esc(label)}</strong> · ${esc(formatTimingHardwareModeLabel(mode))} · Online</span>
            </span>
            <div class="debug-connect-actions">
              <span class="badge badge-good mono">${rate.toFixed(1)} pkt/s</span>
              <span class="badge mono">${frames} frames rx</span>
              ${fp && fp !== "—" ? `<span class="badge mono net-top-fp-badge">${esc(fp)}</span>` : ""}
            </div>
          </div>

          <div class="debug-net-inspector-kpis">
            <div class="debug-net-inspector-kpi">
              <span class="debug-net-inspector-kpi-label">Frames received by Hub</span>
              <strong class="debug-net-inspector-kpi-val mono">${frames} <span class="note">(${rate.toFixed(1)} pkt/s)</span></strong>
            </div>
            <div class="debug-net-inspector-kpi">
              <span class="debug-net-inspector-kpi-label">Transport</span>
              <strong class="debug-net-inspector-kpi-val">${esc(sourceLabel)}</strong>
            </div>
            <div class="debug-net-inspector-kpi">
              <span class="debug-net-inspector-kpi-label">Latest sweep seq #</span>
              <strong class="debug-net-inspector-kpi-val mono">${esc(seqText)}</strong>
            </div>
            <div class="debug-net-inspector-kpi">
              <span class="debug-net-inspector-kpi-label">Engine received</span>
              <strong class="debug-net-inspector-kpi-val mono" data-ref-engine-rx>${engineRxHtml}</strong>
            </div>
          </div>

          <div class="debug-timer-detail-grid">
            <div class="debug-subbox">
              <div class="debug-subbox-head">
                <span class="debug-subbox-title is-active">${icons.wifi(14)}<span>Identity &amp; link</span></span>
                <span class="badge badge-good">${transportBadge}</span>
              </div>
              <div class="debug-net-node-banner is-hub">
                <div class="debug-net-node-main">
                  <span class="debug-net-role-tag is-hub">${roleTag}</span>
                  <strong class="debug-net-node-name">${esc(label)}</strong>
                </div>
                <span class="badge mono">${esc(fp)}</span>
              </div>
              <dl class="debug-kv-list">
                <div class="debug-kv-row">
                  <dt>Endpoint</dt>
                  <dd><span class="mono">${esc(this.slaprfRefSlot?.portName || (isNet || isWifi ? `${this.slaprfNetHost}:${this.slaprfNetPort}` : "Reference link"))}</span></dd>
                </div>
                <div class="debug-kv-row">
                  <dt>2.4 GHz link</dt>
                  <dd>ESP-NOW (6 Mbps OFDM) <span class="note">· Ch ${ch}</span></dd>
                </div>
                <div class="debug-kv-row">
                  <dt>Firmware &amp; MAC</dt>
                  <dd><span class="mono">${esc(fw)}</span> <span class="note mono">· ${esc(mac)}</span></dd>
                </div>
              </dl>
            </div>

            <div class="debug-subbox">
              <div class="debug-net-inspector-bars-wrap">
                <div class="debug-subbar">
                  <span class="debug-chart-title">5.8 GHz channels at ${esc(label)}</span>
                  <span class="note">${esc(sourceLabel)}</span>
                </div>
                <div class="debug-net-inspector-bars">${barsHtml}</div>
              </div>
            </div>
          </div>
        </div>`,
    };
  }
}
