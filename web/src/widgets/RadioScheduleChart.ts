export type RadioPhaseKind = "sense" | "spokes" | "app" | "guard" | "beacon";
export type RadioLaneFilter = "all" | "usb" | "eth" | "wifi" | "ble";

export interface RadioSegment {
  startMs: number;
  endMs: number;
  kind: RadioPhaseKind;
  shortLabel: string;
  bandLabel: string;
  detail: string;
}

const CYCLE_MS = 20;

export const USB_HUB_SEGMENTS: RadioSegment[] = [
  {
    startMs: 0,
    endMs: 7.0,
    kind: "sense",
    shortLabel: "5.8 GHz Sensing",
    bandLabel: "5.8 GHz Sensing (#1)",
    detail: "Sweeps each channel 5-6 times (1,280-6,144 raw 80 MS/s samples/pilot), trims outliers, and packs 1 byte (0-7 ms).",
  },
  {
    startMs: 7.0,
    endMs: 10.0,
    kind: "spokes",
    shortLabel: "Spokes",
    bandLabel: "2.4 GHz Spokes (3 ms)",
    detail: "Switches to 2.4 GHz to sync clocks and receive split-gate readings from wireless Spokes; app data goes over USB-C (7-10 ms).",
  },
  {
    startMs: 10.0,
    endMs: 17.0,
    kind: "sense",
    shortLabel: "5.8 GHz Sensing",
    bandLabel: "5.8 GHz Sensing (#2)",
    detail: "Second 5-6 pass oversampled sweep (1,280-6,144 raw samples/pilot) in the same 20 ms cycle for 100 Hz (10-17 ms).",
  },
  {
    startMs: 17.0,
    endMs: 20.0,
    kind: "guard",
    shortLabel: "Spoke Join",
    bandLabel: "2.4 GHz Spoke Join & Tune (3 ms)",
    detail: "No 2.4 GHz app radio burst is needed over wired USB-C, leaving 17-20 ms free for new Spoke joins and LED identify.",
  },
];

export const ETH_HUB_SEGMENTS: RadioSegment[] = [
  {
    startMs: 0,
    endMs: 7.0,
    kind: "sense",
    shortLabel: "5.8 GHz Sensing",
    bandLabel: "5.8 GHz Sensing (#1)",
    detail: "Onboard ESP32-C5 sweeps each channel 5-6 times (1,280-6,144 raw 80 MS/s samples/pilot), trims outliers, and packs 1 byte (0-7 ms).",
  },
  {
    startMs: 7.0,
    endMs: 10.0,
    kind: "spokes",
    shortLabel: "Spokes",
    bandLabel: "2.4 GHz Spokes (3 ms)",
    detail: "Switches to 2.4 GHz to sync clocks and receive split-gate readings from wireless Spokes; app data streams over 100 Mbps Ethernet (7-10 ms).",
  },
  {
    startMs: 10.0,
    endMs: 17.0,
    kind: "sense",
    shortLabel: "5.8 GHz Sensing",
    bandLabel: "5.8 GHz Sensing (#2)",
    detail: "Second 5-6 pass oversampled sweep (1,280-6,144 raw samples/pilot) in the same 20 ms cycle for 100 Hz (10-17 ms).",
  },
  {
    startMs: 17.0,
    endMs: 20.0,
    kind: "guard",
    shortLabel: "Spoke Join",
    bandLabel: "2.4 GHz Spoke Join & Tune (3 ms)",
    detail: "The ESP32-P4 handles 100 Mbps Ethernet over internal UART (0 ms airtime), leaving 17-20 ms free for new Spoke joins and LED identify.",
  },
];

export const WIFI_HUB_SEGMENTS: RadioSegment[] = [
  {
    startMs: 0,
    endMs: 7.0,
    kind: "sense",
    shortLabel: "5.8 GHz Sensing",
    bandLabel: "5.8 GHz Sensing (#1)",
    detail: "Sweeps each channel 5-6 times (1,280-6,144 raw 80 MS/s samples/pilot), trims outliers, and packs 1 byte (0-7 ms).",
  },
  {
    startMs: 7.0,
    endMs: 10.0,
    kind: "spokes",
    shortLabel: "Spokes",
    bandLabel: "2.4 GHz Spokes (3 ms)",
    detail: "Switches to 2.4 GHz to sync clocks and receive split-gate readings from wireless Spokes (7.0 to 10.0 ms).",
  },
  {
    startMs: 10.0,
    endMs: 17.0,
    kind: "sense",
    shortLabel: "5.8 GHz Sensing",
    bandLabel: "5.8 GHz Sensing (#2)",
    detail: "Second 5-6 pass oversampled sweep (1,280-6,144 raw samples/pilot) in the same 20 ms cycle for 100 Hz (10-17 ms).",
  },
  {
    startMs: 17.0,
    endMs: 19.0,
    kind: "app",
    shortLabel: "Wi-Fi",
    bandLabel: "2.4 GHz Wi-Fi (2 ms)",
    detail: "Tucks a quick 2.0 ms Wi-Fi burst to the SlapRF app into the second gap without touching either 5.8 GHz sweep (17-19 ms).",
  },
  {
    startMs: 19.0,
    endMs: 20.0,
    kind: "guard",
    shortLabel: "",
    bandLabel: "Spoke Join & Tune (1 ms)",
    detail: "1.0 ms Spoke join and radio tune margin before the next 20 ms cycle begins (19.0 to 20.0 ms).",
  },
];

export const BLE_HUB_SEGMENTS: RadioSegment[] = [
  {
    startMs: 0,
    endMs: 7.0,
    kind: "sense",
    shortLabel: "5.8 GHz Sensing",
    bandLabel: "5.8 GHz Sensing",
    detail: "Sweeps each channel 5-6 times (1,280-6,144 raw 80 MS/s samples/pilot), trims outliers, and packs 1 byte (0-7 ms).",
  },
  {
    startMs: 7.0,
    endMs: 10.0,
    kind: "spokes",
    shortLabel: "Spokes",
    bandLabel: "2.4 GHz Spokes (3 ms)",
    detail: "Switches to 2.4 GHz to sync clocks and receive split-gate readings from wireless Spokes (7.0 to 10.0 ms).",
  },
  {
    startMs: 10.0,
    endMs: 18.5,
    kind: "app",
    shortLabel: "Bluetooth",
    bandLabel: "2.4 GHz Bluetooth (8.5 ms)",
    detail: "Listens on 2.4 GHz for your phone or computer to poll over Bluetooth, leaving one 5.8 GHz sweep per 20 ms (50 Hz).",
  },
  {
    startMs: 18.5,
    endMs: 20.0,
    kind: "guard",
    shortLabel: "",
    bandLabel: "Spoke Join & Tune (1.5 ms)",
    detail: "1.5 ms Spoke join and radio tune margin before returning to 5.8 GHz for the next cycle (18.5 to 20.0 ms).",
  },
];

function segmentAt(segments: RadioSegment[], tMs: number): RadioSegment {
  const clamped = Math.max(0, Math.min(CYCLE_MS - 0.001, tMs));
  for (const s of segments) {
    if (clamped >= s.startMs && clamped < s.endMs) {
      return s;
    }
  }
  return segments[segments.length - 1];
}

function badgeToneForKind(kind: RadioPhaseKind): string {
  if (kind === "sense") return "ok";
  if (kind === "spokes") return "med";
  if (kind === "app" || kind === "beacon") return "slap";
  return "";
}

export type RadioSingleMode = "usb" | "eth" | "wifi" | "ble";

export interface RadioScheduleChartOptions {
  title?: string;
  fixedMode?: RadioSingleMode;
}

export class RadioScheduleChart {
  private readonly host: HTMLElement;
  private readonly readoutEl: HTMLElement;
  private readonly stageInnerEl: HTMLElement;
  private readonly cursorEl: HTMLElement;
  private readonly usbStatEl: HTMLElement;
  private readonly usbBadgeEl: HTMLElement;
  private readonly usbDescEl: HTMLElement;
  private readonly ethStatEl: HTMLElement;
  private readonly ethBadgeEl: HTMLElement;
  private readonly ethDescEl: HTMLElement;
  private readonly wifiStatEl: HTMLElement;
  private readonly wifiBadgeEl: HTMLElement;
  private readonly wifiDescEl: HTMLElement;
  private readonly bleStatEl: HTMLElement;
  private readonly bleBadgeEl: HTMLElement;
  private readonly bleDescEl: HTMLElement;
  private readonly fixedMode: RadioSingleMode | null;
  private laneFilter: RadioLaneFilter = "all";
  private hoverMs: number | null = null;

  constructor(host: HTMLElement, opts: RadioScheduleChartOptions = {}) {
    this.host = host;
    this.host.classList.add("doc-dsp-chart", "doc-radio-chart", "not-prose");
    this.fixedMode = opts.fixedMode || null;
    if (this.fixedMode) {
      this.laneFilter = this.fixedMode;
      this.host.classList.add("is-fixed-mode");
    }
    const title = opts.title || "One Radio Taking Turns: 20 ms Cycle";
    const modeTabsHtml = this.fixedMode
      ? ""
      : `<div class="doc-radio-mode-tabs" role="group" aria-label="Connection mode view">
            <button type="button" class="doc-radio-mode-tab is-active" data-radio-mode="all" aria-pressed="true">All</button>
            <button type="button" class="doc-radio-mode-tab" data-radio-mode="usb" aria-pressed="false">USB</button>
            <button type="button" class="doc-radio-mode-tab" data-radio-mode="eth" aria-pressed="false">Ethernet</button>
            <button type="button" class="doc-radio-mode-tab" data-radio-mode="wifi" aria-pressed="false">Wi-Fi</button>
            <button type="button" class="doc-radio-mode-tab" data-radio-mode="ble" aria-pressed="false">Bluetooth</button>
          </div>`;
    const appLegendHtml =
      this.fixedMode === "usb" || this.fixedMode === "eth"
        ? ""
        : `<span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-slap"></span><span>2.4 GHz App</span></span>`;

    const statLabelHtml = (label: string) =>
      this.fixedMode ? "" : `<span class="doc-dsp-stat-label">${label}</span>`;

    this.host.innerHTML = `
      <div class="doc-dsp-card">
        <div class="doc-dsp-header">
          <div class="doc-dsp-title-wrap">
            <span class="doc-dsp-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="2"></circle>
                <path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"></path>
              </svg>
            </span>
            <span class="doc-dsp-title"></span>
          </div>
          <div class="doc-dsp-readout doc-radio-readout" data-radio-readout>Hover timeline to inspect</div>
        </div>
        <div class="doc-dsp-toolbar doc-radio-toolbar">
          ${modeTabsHtml}
          <div class="doc-radio-legend" aria-label="Radio activity legend">
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-zp"></span><span>5.8 GHz Sensing</span></span>
            <span class="doc-radio-legend-item"><span class="doc-dsp-swatch is-med"></span><span>2.4 GHz Spokes</span></span>
            ${appLegendHtml}
          </div>
        </div>
        <div class="doc-radio-stage">
          <div class="doc-radio-grid${this.fixedMode ? " is-full-width" : ""}">
            ${this.fixedMode ? "" : '<div class="doc-radio-axis-spacer"></div>'}
            <div class="doc-radio-axis">
              <span>0 ms</span>
              <span>5 ms</span>
              <span>10 ms</span>
              <span>15 ms</span>
              <span>20 ms</span>
            </div>

            ${
              this.fixedMode
                ? ""
                : `<div class="doc-radio-heads">
              <div class="doc-radio-row-head" data-radio-head="usb">
                <div class="doc-radio-mode-name">USB</div>
                <div class="doc-radio-mode-rate">100 Hz · 2 sweeps</div>
              </div>
              <div class="doc-radio-row-head" data-radio-head="eth">
                <div class="doc-radio-mode-name">Ethernet</div>
                <div class="doc-radio-mode-rate">100 Hz · 2 sweeps</div>
              </div>
              <div class="doc-radio-row-head" data-radio-head="wifi">
                <div class="doc-radio-mode-name">Wi-Fi</div>
                <div class="doc-radio-mode-rate">100 Hz · 2 sweeps</div>
              </div>
              <div class="doc-radio-row-head" data-radio-head="ble">
                <div class="doc-radio-mode-name">Bluetooth</div>
                <div class="doc-radio-mode-rate">50 Hz · 1 sweep</div>
              </div>
            </div>`
            }

            <div class="doc-radio-track-host" data-radio-tracks>
              <div class="doc-radio-track" data-radio-lane="usb">
                ${this.renderSegments("usb", USB_HUB_SEGMENTS)}
              </div>
              <div class="doc-radio-track" data-radio-lane="eth">
                ${this.renderSegments("eth", ETH_HUB_SEGMENTS)}
              </div>
              <div class="doc-radio-track" data-radio-lane="wifi">
                ${this.renderSegments("wifi", WIFI_HUB_SEGMENTS)}
              </div>
              <div class="doc-radio-track" data-radio-lane="ble">
                ${this.renderSegments("ble", BLE_HUB_SEGMENTS)}
              </div>
              <div class="doc-radio-cursor" data-radio-cursor hidden></div>
            </div>
          </div>
        </div>
        <div class="doc-dsp-stats doc-radio-stats" data-radio-stats>
          <div class="doc-dsp-stat-box${this.fixedMode ? " is-headless" : ""}" data-radio-stat="usb">
            <div class="doc-dsp-stat-head">
              ${statLabelHtml("USB (100 Hz)")}
              <span class="doc-dsp-stat-badge" data-radio-usb-badge></span>
            </div>
            <div class="doc-dsp-stat-desc" data-radio-usb-desc></div>
          </div>
          <div class="doc-dsp-stat-box${this.fixedMode ? " is-headless" : ""}" data-radio-stat="eth">
            <div class="doc-dsp-stat-head">
              ${statLabelHtml("Ethernet (100 Hz)")}
              <span class="doc-dsp-stat-badge" data-radio-eth-badge></span>
            </div>
            <div class="doc-dsp-stat-desc" data-radio-eth-desc></div>
          </div>
          <div class="doc-dsp-stat-box${this.fixedMode ? " is-headless" : ""}" data-radio-stat="wifi">
            <div class="doc-dsp-stat-head">
              ${statLabelHtml("Wi-Fi (100 Hz)")}
              <span class="doc-dsp-stat-badge" data-radio-wifi-badge></span>
            </div>
            <div class="doc-dsp-stat-desc" data-radio-wifi-desc></div>
          </div>
          <div class="doc-dsp-stat-box${this.fixedMode ? " is-headless" : ""}" data-radio-stat="ble">
            <div class="doc-dsp-stat-head">
              ${statLabelHtml("Bluetooth (50 Hz)")}
              <span class="doc-dsp-stat-badge" data-radio-ble-badge></span>
            </div>
            <div class="doc-dsp-stat-desc" data-radio-ble-desc></div>
          </div>
        </div>
      </div>
    `;

    this.host.querySelector<HTMLElement>(".doc-dsp-title")!.textContent = title;
    this.readoutEl = this.host.querySelector<HTMLElement>("[data-radio-readout]")!;
    this.stageInnerEl = this.host.querySelector<HTMLElement>("[data-radio-tracks]")!;
    this.cursorEl = this.host.querySelector<HTMLElement>("[data-radio-cursor]")!;
    this.usbStatEl = this.host.querySelector<HTMLElement>('[data-radio-stat="usb"]')!;
    this.usbBadgeEl = this.host.querySelector<HTMLElement>("[data-radio-usb-badge]")!;
    this.usbDescEl = this.host.querySelector<HTMLElement>("[data-radio-usb-desc]")!;
    this.ethStatEl = this.host.querySelector<HTMLElement>('[data-radio-stat="eth"]')!;
    this.ethBadgeEl = this.host.querySelector<HTMLElement>("[data-radio-eth-badge]")!;
    this.ethDescEl = this.host.querySelector<HTMLElement>("[data-radio-eth-desc]")!;
    this.wifiStatEl = this.host.querySelector<HTMLElement>('[data-radio-stat="wifi"]')!;
    this.wifiBadgeEl = this.host.querySelector<HTMLElement>("[data-radio-wifi-badge]")!;
    this.wifiDescEl = this.host.querySelector<HTMLElement>("[data-radio-wifi-desc]")!;
    this.bleStatEl = this.host.querySelector<HTMLElement>('[data-radio-stat="ble"]')!;
    this.bleBadgeEl = this.host.querySelector<HTMLElement>("[data-radio-ble-badge]")!;
    this.bleDescEl = this.host.querySelector<HTMLElement>("[data-radio-ble-desc]")!;

    this.bindEvents();
    this.syncView();
  }

  private renderSegments(lane: string, segments: RadioSegment[]): string {
    return segments
      .map((s, idx) => {
        const widthPct = ((s.endMs - s.startMs) / CYCLE_MS) * 100;
        const dur = (s.endMs - s.startMs).toFixed(1).replace(/\.0$/, "");
        const labelHtml = s.shortLabel
          ? `<span class="doc-radio-seg-title">${s.shortLabel}</span><span class="doc-radio-seg-dur">${dur} ms</span>`
          : "";
        return `<div
          class="doc-radio-seg"
          style="width:${widthPct.toFixed(3)}%"
          data-radio-seg="${lane}:${idx}"
          data-radio-kind="${s.kind}"
        ><div class="doc-radio-seg-pill is-${s.kind}">${labelHtml}</div></div>`;
      })
      .join("");
  }

  private bindEvents(): void {
    const onPointer = (clientX: number) => {
      const rect = this.stageInnerEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rel = (clientX - rect.left) / rect.width;
      if (rel < 0 || rel > 1) {
        this.hoverMs = null;
      } else {
        this.hoverMs = Math.max(0, Math.min(CYCLE_MS, rel * CYCLE_MS));
      }
      this.syncView();
    };

    this.stageInnerEl.addEventListener("pointermove", (e) => onPointer(e.clientX));
    this.stageInnerEl.addEventListener("pointerdown", (e) => onPointer(e.clientX));
    this.stageInnerEl.addEventListener("pointerleave", () => {
      this.hoverMs = null;
      this.syncView();
    });

    this.host.querySelectorAll<HTMLButtonElement>("[data-radio-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = (btn.dataset.radioMode as RadioLaneFilter) || "all";
        if (this.laneFilter === mode) return;
        this.laneFilter = mode;
        this.syncView();
      });
    });
  }

  private syncView(): void {
    const showUsb = this.laneFilter === "all" || this.laneFilter === "usb";
    const showEth = this.laneFilter === "all" || this.laneFilter === "eth";
    const showWifi = this.laneFilter === "all" || this.laneFilter === "wifi";
    const showBle = this.laneFilter === "all" || this.laneFilter === "ble";

    this.host.querySelectorAll<HTMLButtonElement>("[data-radio-mode]").forEach((btn) => {
      const active = btn.dataset.radioMode === this.laneFilter;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    this.host.querySelectorAll<HTMLElement>('[data-radio-head="usb"], [data-radio-lane="usb"]').forEach((el) => {
      el.hidden = !showUsb;
    });
    this.host.querySelectorAll<HTMLElement>('[data-radio-head="eth"], [data-radio-lane="eth"]').forEach((el) => {
      el.hidden = !showEth;
    });
    this.host.querySelectorAll<HTMLElement>('[data-radio-head="wifi"], [data-radio-lane="wifi"]').forEach((el) => {
      el.hidden = !showWifi;
    });
    this.host.querySelectorAll<HTMLElement>('[data-radio-head="ble"], [data-radio-lane="ble"]').forEach((el) => {
      el.hidden = !showBle;
    });
    this.usbStatEl.hidden = !showUsb;
    this.ethStatEl.hidden = !showEth;
    this.wifiStatEl.hidden = !showWifi;
    this.bleStatEl.hidden = !showBle;

    const usbSeg = this.hoverMs !== null ? segmentAt(USB_HUB_SEGMENTS, this.hoverMs) : null;
    const ethSeg = this.hoverMs !== null ? segmentAt(ETH_HUB_SEGMENTS, this.hoverMs) : null;
    const wifiSeg = this.hoverMs !== null ? segmentAt(WIFI_HUB_SEGMENTS, this.hoverMs) : null;
    const bleSeg = this.hoverMs !== null ? segmentAt(BLE_HUB_SEGMENTS, this.hoverMs) : null;

    this.host.querySelectorAll<HTMLElement>("[data-radio-seg]").forEach((el) => {
      const [lane, rawIdx] = (el.dataset.radioSeg || "").split(":");
      const idx = Number(rawIdx);
      const seg =
        lane === "usb"
          ? USB_HUB_SEGMENTS[idx]
          : lane === "eth"
            ? ETH_HUB_SEGMENTS[idx]
            : lane === "wifi"
              ? WIFI_HUB_SEGMENTS[idx]
              : BLE_HUB_SEGMENTS[idx];
      const isHovered =
        (lane === "usb" && showUsb && seg === usbSeg) ||
        (lane === "eth" && showEth && seg === ethSeg) ||
        (lane === "wifi" && showWifi && seg === wifiSeg) ||
        (lane === "ble" && showBle && seg === bleSeg);
      el.classList.toggle("is-hovered", Boolean(isHovered));
    });

    if (this.hoverMs === null || !usbSeg || !ethSeg || !wifiSeg || !bleSeg) {
      this.cursorEl.hidden = true;
      this.readoutEl.textContent = "Hover timeline to inspect";
      this.usbBadgeEl.textContent = "14.0 ms / 20 ms (18.0 ms w/ 0 Spokes)";
      this.usbBadgeEl.dataset.tone = "ok";
      this.usbDescEl.textContent =
        "App data travels over USB-C; the radio only visits 2.4 GHz for Spokes (expanding to 90% 5.8 GHz duty when 0 Spokes are paired).";
      this.ethBadgeEl.textContent = "14.0 ms / 20 ms (18.0 ms w/ 0 Spokes)";
      this.ethBadgeEl.dataset.tone = "ok";
      this.ethDescEl.textContent =
        "The ESP32-C5 streams over internal UART to the ESP32-P4 100 Mbps Ethernet port (expanding to 90% 5.8 GHz duty when 0 Spokes are paired).";
      this.wifiBadgeEl.textContent = "14.0 ms / 20 ms (16.6 ms w/ 0 Spokes)";
      this.wifiBadgeEl.dataset.tone = "ok";
      this.wifiDescEl.textContent =
        "Runs two sweeps per 20 ms (100 Hz) and tucks a 2 ms Wi-Fi burst into Gap 2 (expanding to 83% 5.8 GHz duty when 0 Spokes are paired).";
      this.bleBadgeEl.textContent = "7.0 ms / 20 ms (9.6 ms w/ 0 Spokes)";
      this.bleBadgeEl.dataset.tone = "";
      this.bleDescEl.textContent =
        "Runs one sweep per 20 ms (50 Hz) and listens on 2.4 GHz for phone BLE polls (expanding to 48% 5.8 GHz duty when 0 Spokes are paired).";
      return;
    }

    const pct = Math.max(0, Math.min(100, (this.hoverMs / CYCLE_MS) * 100));
    this.cursorEl.hidden = false;
    this.cursorEl.style.left = `${pct.toFixed(2)}%`;

    this.readoutEl.textContent = `${this.hoverMs.toFixed(1)} ms / 20.0 ms`;

    this.usbBadgeEl.textContent = usbSeg.bandLabel;
    this.usbBadgeEl.dataset.tone = badgeToneForKind(usbSeg.kind);
    this.usbDescEl.textContent = usbSeg.detail;

    this.ethBadgeEl.textContent = ethSeg.bandLabel;
    this.ethBadgeEl.dataset.tone = badgeToneForKind(ethSeg.kind);
    this.ethDescEl.textContent = ethSeg.detail;

    this.wifiBadgeEl.textContent = wifiSeg.bandLabel;
    this.wifiBadgeEl.dataset.tone = badgeToneForKind(wifiSeg.kind);
    this.wifiDescEl.textContent = wifiSeg.detail;

    this.bleBadgeEl.textContent = bleSeg.bandLabel;
    this.bleBadgeEl.dataset.tone = badgeToneForKind(bleSeg.kind);
    this.bleDescEl.textContent = bleSeg.detail;
  }
}

const TDMA_START_MS = 7.0;
const TDMA_END_MS = 10.0;
const TDMA_SPAN_MS = TDMA_END_MS - TDMA_START_MS;

export const TDMA_SPOKE_SEGMENTS: RadioSegment[] = [
  {
    startMs: 7.0,
    endMs: 7.3,
    kind: "beacon",
    shortLabel: "H1",
    bandLabel: "H1 Sync Beacon (7.0-7.3 ms · 300 us)",
    detail: "Hub H1 broadcasts a 27-byte beacon with the 8-pilot 5.8 GHz channel list; all Spokes phase-lock their clocks to this arrival instant.",
  },
  {
    startMs: 7.3,
    endMs: 7.7,
    kind: "spokes",
    shortLabel: "T1",
    bandLabel: "Spoke T1 Slot (7.3-7.7 ms · 400 us)",
    detail: "Spoke T1 sends its 62-byte sliding-window frame (~160 us on air at 6 Mbps OFDM), leaving ~240 us of silent guard buffer before T2.",
  },
  {
    startMs: 7.7,
    endMs: 8.1,
    kind: "spokes",
    shortLabel: "T2",
    bandLabel: "Spoke T2 Slot (7.7-8.1 ms · 400 us)",
    detail: "Spoke T2 transmits its last 6 sweeps (~160 us airtime + ~240 us guard silence) with zero overlap against T1 or T3.",
  },
  {
    startMs: 8.1,
    endMs: 8.5,
    kind: "spokes",
    shortLabel: "T3",
    bandLabel: "Spoke T3 Slot (8.1-8.5 ms · 400 us)",
    detail: "Spoke T3 transmits its 62-byte frame in its dedicated 400 us turn (~160 us airtime + ~240 us guard silence).",
  },
  {
    startMs: 8.5,
    endMs: 8.9,
    kind: "spokes",
    shortLabel: "T4",
    bandLabel: "Spoke T4 Slot (8.5-8.9 ms · 400 us)",
    detail: "Spoke T4 transmits its 62-byte frame in its dedicated 400 us turn (~160 us airtime + ~240 us guard silence).",
  },
  {
    startMs: 8.9,
    endMs: 9.3,
    kind: "spokes",
    shortLabel: "T5",
    bandLabel: "Spoke T5 Slot (8.9-9.3 ms · 400 us)",
    detail: "Spoke T5 transmits its 62-byte frame in its dedicated 400 us turn (~160 us airtime + ~240 us guard silence).",
  },
  {
    startMs: 9.3,
    endMs: 9.7,
    kind: "spokes",
    shortLabel: "T6",
    bandLabel: "Spoke T6 Slot (9.3-9.7 ms · 400 us)",
    detail: "Spoke T6 finishes transmitting around 9.46 ms, well ahead of the 10.0 ms return to 5.8 GHz.",
  },
  {
    startMs: 9.7,
    endMs: 10.0,
    kind: "guard",
    shortLabel: "Guard",
    bandLabel: "Retune Guard (9.7-10.0 ms · 300 us)",
    detail: "300 us quiet margin before H1 and Spokes T1-T6 switch their radios back to 5.8 GHz together at 10.0 ms.",
  },
];

function tdmaSegmentAt(tMs: number): RadioSegment {
  const clamped = Math.max(TDMA_START_MS, Math.min(TDMA_END_MS - 0.001, tMs));
  for (const s of TDMA_SPOKE_SEGMENTS) {
    if (clamped >= s.startMs && clamped < s.endMs) {
      return s;
    }
  }
  return TDMA_SPOKE_SEGMENTS[TDMA_SPOKE_SEGMENTS.length - 1];
}

export class TdmaSlotChart {
  private readonly host: HTMLElement;
  private readonly readoutEl: HTMLElement;
  private readonly stageInnerEl: HTMLElement;
  private readonly cursorEl: HTMLElement;
  private readonly badgeEl: HTMLElement;
  private readonly descEl: HTMLElement;
  private hoverMs: number | null = null;

  constructor(host: HTMLElement, opts: RadioScheduleChartOptions = {}) {
    this.host = host;
    this.host.classList.add("doc-dsp-chart", "doc-radio-chart", "doc-tdma-chart", "not-prose");
    const title = opts.title || "Zoomed In: 3.0 ms Spoke TDMA Window (7.0 to 10.0 ms)";

    const segsHtml = TDMA_SPOKE_SEGMENTS.map((s, idx) => {
      const widthPct = ((s.endMs - s.startMs) / TDMA_SPAN_MS) * 100;
      const durUs = Math.round((s.endMs - s.startMs) * 1000);
      return `<div
        class="doc-radio-seg"
        style="width:${widthPct.toFixed(3)}%"
        data-tdma-seg="${idx}"
      ><div class="doc-radio-seg-pill is-${s.kind}">
        <span class="doc-radio-seg-title">${s.shortLabel}</span>
        <span class="doc-radio-seg-dur">${durUs} us</span>
      </div></div>`;
    }).join("");

    this.host.innerHTML = `
      <div class="doc-dsp-card">
        <div class="doc-dsp-header">
          <div class="doc-dsp-title-wrap">
            <span class="doc-dsp-icon" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <polyline points="12 6 12 12 16 14"></polyline>
              </svg>
            </span>
            <span class="doc-dsp-title"></span>
          </div>
          <div class="doc-dsp-readout doc-radio-readout" data-tdma-readout>Hover slot to inspect</div>
        </div>
        <div class="doc-radio-stage">
          <div class="doc-radio-grid is-full-width">
            <div class="doc-radio-axis">
              <span>7.0 ms</span>
              <span>7.75 ms</span>
              <span>8.5 ms</span>
              <span>9.25 ms</span>
              <span>10.0 ms</span>
            </div>
            <div class="doc-radio-track-host" data-tdma-tracks>
              <div class="doc-radio-track">${segsHtml}</div>
              <div class="doc-radio-cursor" data-tdma-cursor hidden></div>
            </div>
            <div class="doc-radio-axis-bottom">2.4 GHz</div>
          </div>
        </div>
        <div class="doc-dsp-stats doc-radio-stats">
          <div class="doc-dsp-stat-box is-headless">
            <div class="doc-dsp-stat-head">
              <span class="doc-dsp-stat-badge" data-tdma-badge></span>
            </div>
            <div class="doc-dsp-stat-desc" data-tdma-desc></div>
          </div>
        </div>
      </div>
    `;

    this.host.querySelector<HTMLElement>(".doc-dsp-title")!.textContent = title;
    this.readoutEl = this.host.querySelector<HTMLElement>("[data-tdma-readout]")!;
    this.stageInnerEl = this.host.querySelector<HTMLElement>("[data-tdma-tracks]")!;
    this.cursorEl = this.host.querySelector<HTMLElement>("[data-tdma-cursor]")!;
    this.badgeEl = this.host.querySelector<HTMLElement>("[data-tdma-badge]")!;
    this.descEl = this.host.querySelector<HTMLElement>("[data-tdma-desc]")!;

    this.bindEvents();
    this.syncView();
  }

  private bindEvents(): void {
    const onPointer = (clientX: number) => {
      const rect = this.stageInnerEl.getBoundingClientRect();
      if (rect.width <= 0) return;
      const rel = (clientX - rect.left) / rect.width;
      if (rel < 0 || rel > 1) {
        this.hoverMs = null;
      } else {
        this.hoverMs = TDMA_START_MS + Math.max(0, Math.min(1, rel)) * TDMA_SPAN_MS;
      }
      this.syncView();
    };
    this.stageInnerEl.addEventListener("pointermove", (e) => onPointer(e.clientX));
    this.stageInnerEl.addEventListener("pointerdown", (e) => onPointer(e.clientX));
    this.stageInnerEl.addEventListener("pointerleave", () => {
      this.hoverMs = null;
      this.syncView();
    });
  }

  private syncView(): void {
    const seg = this.hoverMs !== null ? tdmaSegmentAt(this.hoverMs) : null;
    this.host.querySelectorAll<HTMLElement>("[data-tdma-seg]").forEach((el) => {
      const idx = Number(el.dataset.tdmaSeg);
      el.classList.toggle("is-hovered", Boolean(seg && TDMA_SPOKE_SEGMENTS[idx] === seg));
    });

    if (this.hoverMs === null || !seg) {
      this.cursorEl.hidden = true;
      this.readoutEl.textContent = "Hover slot to inspect";
      this.badgeEl.textContent = "1 beacon + 6 x 400 us slots";
      this.badgeEl.dataset.tone = "med";
      this.descEl.textContent =
        "H1 anchors all clocks at 7.0 ms, then Spokes T1-T6 transmit one by one in fixed 400 us slots so two timers never talk at once.";
      return;
    }

    const pct = Math.max(0, Math.min(100, ((this.hoverMs - TDMA_START_MS) / TDMA_SPAN_MS) * 100));
    this.cursorEl.hidden = false;
    this.cursorEl.style.left = `${pct.toFixed(2)}%`;
    this.readoutEl.textContent = `${this.hoverMs.toFixed(2)} ms / 10.00 ms`;
    this.badgeEl.textContent = seg.bandLabel;
    this.badgeEl.dataset.tone = badgeToneForKind(seg.kind);
    this.descEl.textContent = seg.detail;
  }
}
