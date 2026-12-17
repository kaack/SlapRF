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
import {
  LapRFDiscoveredDevice,
  sharedLapRFLink,
} from "../services/laprf_hardware_link";
import {
  DEFAULT_RH_ADMIN_PASS,
  DEFAULT_RH_ADMIN_USER,
  DEFAULT_RH_PORT,
  RHDiscoveredDevice,
  sharedRHLink,
} from "../services/rh_hardware_link";
import { AppStore } from "../state/store";
import {
  formatTimingHardwareModeLabel,
  isFPVGateMode,
  isLapRFMode,
  isRotorHazardMode,
  isSlapRFMode,
  normalizeTimingHardwareMode,
  TimingHardwareMode,
} from "../types/models";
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
  lastStatus?: { label?: string; fp?: string; fw?: string };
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
 * Second connection row ("Timer B · Reference") displayed on `#/network` when desktop
 * Timer Benchmark mode is enabled. Operates independently of Timer A's primary link.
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
  private slaprfConnectedSlot: SlapRFBackendSlot | null = null;
  private slaprfPollTimer: number | null = null;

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

    this.listen(el, "input", (e) => this.handleInput(e));
    this.listen(el, "change", (e) => this.handleChange(e));
    this.listen(el, "click", (e) => this.handleClick(e));

    this.onDispose(store.subscribe(["benchmark", "config", "status"], () => this.render()));
    this.onDispose(sharedLapRFLink.subscribe(() => this.render()));
    this.onDispose(sharedRHLink.subscribe(() => this.render()));
    this.onDispose(sharedFPVGateLink.subscribe(() => this.render()));
    this.onDispose(subscribeCapabilities(() => this.render()));
    if (typeof window !== "undefined") {
      this.listen(window, "resize", () => this.render());
      this.slaprfPollTimer = window.setInterval(() => {
        if (this.isActive() && isSlapRFMode(this.store.benchmark.referenceMode) && !this.store.simulatorRunning) {
          void this.refreshSlapRFReferencePool();
        }
      }, 2000);
      this.onDispose(() => {
        if (this.slaprfPollTimer !== null) {
          window.clearInterval(this.slaprfPollTimer);
          this.slaprfPollTimer = null;
        }
      });
    }

    void this.refreshSlapRFReferencePool();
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

  private async refreshSlapRFReferencePool(): Promise<void> {
    if (!capabilitiesSnapshot().portable || this.store.simulatorRunning || !this.isActive()) return;
    const refMode = this.store.benchmark.referenceMode;
    if (!isSlapRFMode(refMode)) return;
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
      this.slaprfConnectedSlot = slots.find((s) => s.connected || s.connecting) ?? null;
      if (!this.slaprfSelectedPort && this.slaprfPorts.length > 0) {
        this.slaprfSelectedPort = this.slaprfPorts[0].name;
      }
      this.render();
    } catch {
      // ignore transient poll failures
    }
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
            this.slaprfConnectedSlot = null;
            void this.refreshSlapRFReferencePool();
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
    if (!btn) return;
    const action = btn.dataset.refAction;
    if (action === "open-benchmark-tab") {
      try {
        window.sessionStorage.setItem(PRACTICE_OPEN_TAB_SESSION_KEY, "benchmark");
      } catch {
        // ignore storage errors
      }
      window.location.hash = "#/practice";
      return;
    }
    if (this.busy) return;

    if (action === "pick-discovered") {
      const host = btn.dataset.host || "";
      const port = Number(btn.dataset.port) || 0;
      const mode = this.store.benchmark.referenceMode;
      if (isLapRFMode(mode) && host) {
        this.laprfHost = host;
        if (port > 0) this.laprfPort = port;
        void this.runConnect();
      } else if (isRotorHazardMode(mode) && host) {
        this.rhHost = host;
        if (port > 0) this.rhPort = port;
        void this.runConnect();
      } else if (isFPVGateMode(mode) && host) {
        this.fpvHost = host;
        if (port > 0) this.fpvPort = port;
        void this.runConnect();
      } else if (isSlapRFMode(mode) && host) {
        this.slaprfNetHost = host;
        if (port > 0) this.slaprfNetPort = port;
        void this.runConnect();
      }
      return;
    }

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
        if (!resp.ok || data.error) {
          throw new Error(data.error || `LapRF connect failed (HTTP ${resp.status})`);
        }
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
        if (!resp.ok || data.error) {
          throw new Error(data.error || `LapRF USB connect failed (HTTP ${resp.status})`);
        }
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
        if (!resp.ok || data.error) {
          throw new Error(data.error || `RotorHazard connect failed (HTTP ${resp.status})`);
        }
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
        if (!resp.ok || data.error) {
          throw new Error(data.error || `RotorHazard USB connect failed (HTTP ${resp.status})`);
        }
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
        if (!resp.ok || data.error) {
          throw new Error(data.error || `FPVGate connect failed (HTTP ${resp.status})`);
        }
        await sharedFPVGateLink.refreshStatus();
      } else if (mode === "fpvgate_usbnet") {
        const resp = await fetch(resolveBackendUrl("/v1/fpvgate/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ transport: "usbnet", host: "192.168.7.1", port: 80 }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) {
          throw new Error(data.error || `FPVGate USB Net connect failed (HTTP ${resp.status})`);
        }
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
        if (!resp.ok || data.error) {
          throw new Error(data.error || `FPVGate USB connect failed (HTTP ${resp.status})`);
        }
        await sharedFPVGateLink.refreshStatus();
      } else if (mode === "slaprf_net" || mode === "slaprf_wifi") {
        const target = `tcp://${this.slaprfNetHost.trim() || "192.168.1.110"}:${this.slaprfNetPort || 5480}`;
        const resp = await fetch(resolveBackendUrl("/v1/slaprf/network/connections?role=ref"), {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ slotIndex: 0, portName: target }),
        });
        const data = (await resp.json().catch(() => ({}))) as { error?: string };
        if (!resp.ok || data.error) {
          throw new Error(data.error || `Connection failed (HTTP ${resp.status})`);
        }
        await this.refreshSlapRFReferencePool();
      } else if (mode === "slaprf" || mode === "slaprf_ble") {
        await this.refreshSlapRFReferencePool();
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
        if (!resp.ok || data.error) {
          throw new Error(data.error || `Connection failed (HTTP ${resp.status})`);
        }
        await this.refreshSlapRFReferencePool();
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
          await fetch(resolveBackendUrl(`/v1/laprf/connections/${s.timerId}?role=ref`), {
            method: "DELETE",
          });
        }
        await sharedLapRFLink.refreshStatus();
      } else if (isRotorHazardMode(mode)) {
        for (const s of sharedRHLink.refSnapshots(mode)) {
          await fetch(resolveBackendUrl(`/v1/rotorhazard/connections/${s.timerId}?role=ref`), {
            method: "DELETE",
          });
        }
        await sharedRHLink.refreshStatus();
      } else if (isFPVGateMode(mode)) {
        for (const s of sharedFPVGateLink.refSnapshots(mode)) {
          await fetch(resolveBackendUrl(`/v1/fpvgate/connections/${s.timerId}?role=ref`), {
            method: "DELETE",
          });
        }
        await sharedFPVGateLink.refreshStatus();
      } else if (isSlapRFMode(mode)) {
        const prefix = this.slaprfPrefix(mode);
        await fetch(resolveBackendUrl(`${prefix}/connections:disconnectAll?role=ref`), { method: "POST" });
        this.slaprfConnectedSlot = null;
        await this.refreshSlapRFReferencePool();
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
    this.scanning = true;
    this.render();
    try {
      if (mode === "laprf") {
        const res = await sharedLapRFLink.discover(this.store, this.api);
        this.laprfDiscovered = res.devices ?? [];
        if (this.laprfDiscovered.length > 0 && this.laprfDiscovered[0].host) {
          this.laprfHost = this.laprfDiscovered[0].host;
          this.laprfPort = this.laprfDiscovered[0].port || 5403;
        }
      } else if (mode === "rotorhazard") {
        const res = await sharedRHLink.scanLan(this.store, this.api);
        this.rhDiscovered = res.devices ?? [];
        if (this.rhDiscovered.length > 0 && this.rhDiscovered[0].host) {
          this.rhHost = this.rhDiscovered[0].host;
          this.rhPort = this.rhDiscovered[0].port || DEFAULT_RH_PORT;
        }
      } else if (mode === "fpvgate") {
        const res = await sharedFPVGateLink.scanLan(this.store, this.api);
        this.fpvDiscovered = res.devices ?? [];
        if (this.fpvDiscovered.length > 0 && this.fpvDiscovered[0].host) {
          this.fpvHost = this.fpvDiscovered[0].host;
          this.fpvPort = this.fpvDiscovered[0].port || DEFAULT_FPVGATE_PORT;
        }
      } else if (mode === "slaprf_net" || mode === "slaprf_wifi") {
        const resp = await fetch(resolveBackendUrl("/v1/slaprf/network/devices"), { cache: "no-store" });
        const data = (await resp.json().catch(() => ({}))) as {
          devices?: Array<{ host?: string; port?: number }>;
        };
        const devs = Array.isArray(data.devices) ? data.devices : [];
        if (devs.length > 0 && devs[0].host) {
          this.slaprfNetHost = devs[0].host;
          this.slaprfNetPort = devs[0].port || 5480;
        }
      } else if (mode === "slaprf" || mode === "slaprf_ble") {
        await this.refreshSlapRFReferencePool();
      }
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : String(err);
    } finally {
      this.scanning = false;
      this.render();
    }
  }

  private getConnectionSummary(mode: TimingHardwareMode): {
    connected: boolean;
    summary: string;
  } {
    const snap = this.store.benchmark;
    if (this.store.simulatorRunning) {
      return {
        connected: snap.referenceOnline,
        summary: snap.referenceOnline
          ? `Simulated ${formatTimingHardwareModeLabel(mode)} · Synced with Primary`
          : "Simulation idle (connect Primary timer to stream Reference)",
      };
    }
    if (isLapRFMode(mode)) {
      const conns = sharedLapRFLink.refSnapshots(mode).filter((s) => s.connected);
      return { connected: conns.length > 0, summary: "" };
    }
    if (isRotorHazardMode(mode)) {
      const conns = sharedRHLink.refSnapshots(mode).filter((s) => s.connected);
      return { connected: conns.length > 0, summary: "" };
    }
    if (isFPVGateMode(mode)) {
      const conns = sharedFPVGateLink.refSnapshots(mode).filter((s) => s.connected);
      return { connected: conns.length > 0, summary: "" };
    }
    if (this.slaprfConnectedSlot?.connected) {
      const lbl = this.slaprfConnectedSlot.lastStatus?.label || "Hub";
      const port = this.slaprfConnectedSlot.portName || "";
      return {
        connected: true,
        summary: `${lbl}${port ? ` · ${port}` : ""}`,
      };
    }
    return {
      connected: snap.referenceOnline,
      summary: snap.referenceOnline ? formatTimingHardwareModeLabel(mode) : "",
    };
  }

  public render(): void {
    if (!this.isActive()) {
      this.el.style.display = "none";
      this.lastStructSig = "";
      return;
    }
    this.el.style.display = "";

    if (isCustomSelectOpenWithin(this.el)) {
      return;
    }
    const activeEl = document.activeElement as HTMLElement | null;
    if (activeEl && this.el.contains(activeEl) && activeEl.tagName === "INPUT") {
      return;
    }

    const caps = capabilitiesSnapshot();
    const omitDirectUsb = caps.portable && caps.nativeUsb === false && !this.store.simulatorRunning;
    const canUseExternal = caps.portable || this.store.simulatorRunning;
    const refMode = this.store.benchmark.referenceMode;
    const conn = this.getConnectionSummary(refMode);
    const isLocked = conn.connected && !this.store.simulatorRunning;

    const sig = JSON.stringify({
      refMode,
      sim: this.store.simulatorRunning,
      conn,
      busy: this.busy,
      scanning: this.scanning,
      err: this.errorMsg,
      laprfHost: this.laprfHost,
      laprfPort: this.laprfPort,
      laprfDisc: this.laprfDiscovered.length,
      rhHost: this.rhHost,
      rhPort: this.rhPort,
      rhDisc: this.rhDiscovered.length,
      fpvHost: this.fpvHost,
      fpvPort: this.fpvPort,
      fpvDisc: this.fpvDiscovered.length,
      slaprfHost: this.slaprfNetHost,
      slaprfPort: this.slaprfNetPort,
      slaprfPorts: this.slaprfPorts.map((p) => p.name),
      slaprfSel: this.slaprfSelectedPort,
      omitDirectUsb,
      canUseExternal,
    });
    if (sig === this.lastStructSig) return;
    this.lastStructSig = sig;

    const optionsHtml = ALL_MODES.filter((opt) => {
      if (omitDirectUsb && opt.usbDirect) return false;
      return true;
    })
      .map(
        (opt) =>
          `<option value="${opt.value}" ${opt.value === refMode ? "selected" : ""} ${
            !canUseExternal && opt.value !== "slaprf" ? "disabled" : ""
          }>${esc(opt.label)}</option>`
      )
      .join("");

    let fieldsHtml = "";
    let actionsHtml = "";
    let discoveredHtml = "";

    if (this.store.simulatorRunning) {
      fieldsHtml = `<span class="note" style="font-size:12.5px;">Simulation mode streams synchronized Reference passes in ${esc(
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
      actionsHtml = conn.connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect"}</span></button>
           <button type="button" class="btn net-conn-btn" data-ref-action="discover" ${this.scanning || this.busy ? "disabled" : ""}>${icons.target(14)}<span>${this.scanning ? "Scanning…" : "Discover"}</span></button>`;
      if (!conn.connected && this.laprfDiscovered.length > 0) {
        discoveredHtml = this.laprfDiscovered
          .map(
            (d) =>
              `<button type="button" class="btn btn-sm" data-ref-action="pick-discovered" data-host="${esc(d.host)}" data-port="${d.port || 5403}">${esc(d.label || "LapRF")} · ${esc(d.host)}:${d.port || 5403}</button>`
          )
          .join(" ");
      }
    } else if (refMode === "rotorhazard") {
      fieldsHtml = `
        <div class="net-conn-field is-ip">
          <input class="input mono net-conn-input" type="text" value="${esc(this.rhHost)}" data-ref-field="rh-host" placeholder="192.168.1.101" aria-label="Reference RotorHazard IP" ${isLocked || this.busy ? "disabled" : ""} />
        </div>
        <div class="net-conn-field is-port-num">
          <input class="input mono net-conn-input" type="number" value="${this.rhPort}" data-ref-field="rh-port" aria-label="Reference RotorHazard port" ${isLocked || this.busy ? "disabled" : ""} />
        </div>`;
      actionsHtml = conn.connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect"}</span></button>
           <button type="button" class="btn net-conn-btn" data-ref-action="discover" ${this.scanning || this.busy ? "disabled" : ""}>${icons.target(14)}<span>${this.scanning ? "Scanning…" : "Discover"}</span></button>`;
    } else if (refMode === "fpvgate") {
      fieldsHtml = `
        <div class="net-conn-field is-ip">
          <input class="input mono net-conn-input" type="text" value="${esc(this.fpvHost)}" data-ref-field="fpv-host" placeholder="192.168.4.1" aria-label="Reference FPVGate IP" ${isLocked || this.busy ? "disabled" : ""} />
        </div>
        <div class="net-conn-field is-port-num">
          <input class="input mono net-conn-input" type="number" value="${this.fpvPort}" data-ref-field="fpv-port" aria-label="Reference FPVGate port" ${isLocked || this.busy ? "disabled" : ""} />
        </div>`;
      actionsHtml = conn.connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect"}</span></button>
           <button type="button" class="btn net-conn-btn" data-ref-action="discover" ${this.scanning || this.busy ? "disabled" : ""}>${icons.target(14)}<span>${this.scanning ? "Scanning…" : "Discover"}</span></button>`;
    } else if (refMode === "slaprf_net" || refMode === "slaprf_wifi") {
      fieldsHtml = `
        <div class="net-conn-field is-ip">
          <input class="input mono net-conn-input" type="text" value="${esc(this.slaprfNetHost)}" data-ref-field="slaprf-net-host" placeholder="192.168.1.110" aria-label="Reference SlapRF Network IP" ${isLocked || this.busy ? "disabled" : ""} />
        </div>
        <div class="net-conn-field is-port-num">
          <input class="input mono net-conn-input" type="number" value="${this.slaprfNetPort}" data-ref-field="slaprf-net-port" aria-label="Reference SlapRF Network port" ${isLocked || this.busy ? "disabled" : ""} />
        </div>`;
      actionsHtml = conn.connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect"}</span></button>
           <button type="button" class="btn net-conn-btn" data-ref-action="discover" ${this.scanning || this.busy ? "disabled" : ""}>${icons.target(14)}<span>${this.scanning ? "Scanning…" : "Discover"}</span></button>`;
    } else if (refMode === "slaprf" || refMode === "slaprf_ble") {
      if (!conn.connected && this.slaprfPorts.length > 0) {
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
      actionsHtml = conn.connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect"}</span></button>
           <button type="button" class="btn net-conn-btn" data-ref-action="discover" ${this.scanning || this.busy ? "disabled" : ""}>${icons.target(14)}<span>${this.scanning ? "Scanning…" : "Refresh"}</span></button>`;
    } else {
      // USB direct external modes: laprf_usb, rotorhazard_usb, fpvgate_usbnet, fpvgate_usb
      actionsHtml = conn.connected
        ? `<button type="button" class="btn net-conn-btn" data-ref-action="disconnect" ${this.busy ? "disabled" : ""}>${icons.plugOff(14)}<span>Disconnect USB</span></button>`
        : `<button type="button" class="btn net-conn-btn" data-ref-action="connect" ${this.busy ? "disabled" : ""}>${icons.plug(14)}<span>${this.busy ? "Connecting…" : "Connect USB"}</span></button>`;
    }

    const subbarParts: string[] = [];
    if (discoveredHtml) {
      subbarParts.push(`<div class="net-benchmark-ref-discovered">Discovered: ${discoveredHtml}</div>`);
    }
    if (this.errorMsg) {
      subbarParts.push(`<div class="sim-error-note">${esc(this.errorMsg)}</div>`);
    }

    this.el.innerHTML = `
      <div class="card card-flush net-conn-card net-benchmark-ref-card">
        <div class="net-benchmark-role-bar is-reference">
          <div class="net-benchmark-role-left">
            <span class="net-benchmark-role-badge is-reference">Timer B · Reference</span>
            <span class="net-benchmark-role-sub">Clock-locked reference tracker · Benchmark comparison only</span>
          </div>
          <div class="net-benchmark-role-right">
            <span class="net-benchmark-status-pill ${conn.connected ? "is-online" : "is-offline"}">
              <span class="net-benchmark-status-dot"></span>
              ${conn.connected ? "Online" : "Offline"}
            </span>
            <button type="button" class="btn btn-sm" data-ref-action="open-benchmark-tab">Open Benchmark</button>
          </div>
        </div>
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
        ${
          subbarParts.length > 0
            ? `<div class="net-conn-subbar" style="display:block;">${subbarParts.join("")}</div>`
            : ""
        }
      </div>`;

    scanCustomSelects(this.el);
  }
}
