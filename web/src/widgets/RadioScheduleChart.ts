export type RadioPhaseKind = "sense" | "spokes" | "app" | "guard";

export interface RadioSegment {
  startMs: number;
  endMs: number;
  kind: RadioPhaseKind;
  shortLabel: string;
  bandLabel: string;
  detail: string;
}

const CYCLE_MS = 20;

export const WIFI_HUB_SEGMENTS: RadioSegment[] = [
  {
    startMs: 0,
    endMs: 7.0,
    kind: "sense",
    shortLabel: "Sense 5.8 GHz Drones",
    bandLabel: "5.8 GHz Sensing (#1)",
    detail: "Measures active pilot video channels on 5.8 GHz to catch gate crossings (0.0 to 7.0 ms).",
  },
  {
    startMs: 7.0,
    endMs: 9.7,
    kind: "spokes",
    shortLabel: "Spokes",
    bandLabel: "2.4 GHz Spokes (T1-T6)",
    detail: "Switches to 2.4 GHz to sync clocks and receive split-gate readings from Spokes T1-T6 (7.0 to 9.7 ms).",
  },
  {
    startMs: 9.7,
    endMs: 10.0,
    kind: "guard",
    shortLabel: "",
    bandLabel: "Radio Switch",
    detail: "Brief 0.3 ms radio tune back to 5.8 GHz.",
  },
  {
    startMs: 10.0,
    endMs: 17.0,
    kind: "sense",
    shortLabel: "Sense 5.8 GHz Drones",
    bandLabel: "5.8 GHz Sensing (#2)",
    detail: "Second 5.8 GHz measurement pass in the same 20 ms cycle, giving Wi-Fi Hubs 100 Hz gate sensing (10.0 to 17.0 ms).",
  },
  {
    startMs: 17.0,
    endMs: 19.0,
    kind: "app",
    shortLabel: "Wi-Fi",
    bandLabel: "2.4 GHz Wi-Fi to App",
    detail: "Sends a quick 2.0 ms Wi-Fi burst to the SlapRF app on your phone, tablet, or computer (17.0 to 19.0 ms).",
  },
  {
    startMs: 19.0,
    endMs: 20.0,
    kind: "guard",
    shortLabel: "",
    bandLabel: "Radio Switch",
    detail: "1.0 ms guard gap before the next 20 ms cycle begins.",
  },
];

export const BLE_HUB_SEGMENTS: RadioSegment[] = [
  {
    startMs: 0,
    endMs: 7.0,
    kind: "sense",
    shortLabel: "Sense 5.8 GHz Drones",
    bandLabel: "5.8 GHz Sensing",
    detail: "Measures active pilot video channels on 5.8 GHz to catch gate crossings (0.0 to 7.0 ms).",
  },
  {
    startMs: 7.0,
    endMs: 10.0,
    kind: "spokes",
    shortLabel: "Spokes",
    bandLabel: "2.4 GHz Spokes (T1-T5)",
    detail: "Switches to 2.4 GHz to sync clocks and receive split-gate readings from wireless Spokes (7.0 to 10.0 ms).",
  },
  {
    startMs: 10.0,
    endMs: 18.5,
    kind: "app",
    shortLabel: "Listen & Send over Bluetooth",
    bandLabel: "2.4 GHz Bluetooth Window",
    detail: "Stays on 2.4 GHz waiting for your phone or computer to poll over Bluetooth, leaving room for one 5.8 GHz check per 20 ms (50 Hz).",
  },
  {
    startMs: 18.5,
    endMs: 20.0,
    kind: "guard",
    shortLabel: "",
    bandLabel: "Radio Switch",
    detail: "1.5 ms guard gap before tuning back to 5.8 GHz for the next cycle.",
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

export interface RadioScheduleChartOptions {
  title?: string;
}

export class RadioScheduleChart {
  private readonly host: HTMLElement;
  private readonly readoutEl: HTMLElement;
  private readonly stageInnerEl: HTMLElement;
  private readonly cursorEl: HTMLElement;
  private readonly wifiBadgeEl: HTMLElement;
  private readonly wifiDescEl: HTMLElement;
  private readonly bleBadgeEl: HTMLElement;
  private readonly bleDescEl: HTMLElement;
  private activeFilter: RadioPhaseKind | null = null;
  private hoverMs: number | null = null;

  constructor(host: HTMLElement, opts: RadioScheduleChartOptions = {}) {
    this.host = host;
    this.host.classList.add("doc-dsp-chart", "doc-radio-chart", "not-prose");
    const title = opts.title || "One Radio Taking Turns: 20 ms Hub Cycle";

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
          <div class="doc-dsp-readout" data-radio-readout>Hover over any block to see when the radio senses drones vs. sends data</div>
        </div>
        <div class="doc-dsp-toolbar">
          <div class="doc-dsp-series-list" role="group" aria-label="Highlight radio activity">
            <button type="button" class="doc-dsp-chip is-active" data-radio-filter="sense" aria-pressed="false">
              <span class="doc-dsp-swatch is-zp"></span><span>5.8 GHz Drone Sensing</span>
            </button>
            <button type="button" class="doc-dsp-chip is-active" data-radio-filter="spokes" aria-pressed="false">
              <span class="doc-dsp-swatch is-med"></span><span>2.4 GHz Spoke Splits</span>
            </button>
            <button type="button" class="doc-dsp-chip is-active" data-radio-filter="app" aria-pressed="false">
              <span class="doc-dsp-swatch is-slap"></span><span>2.4 GHz Send to App</span>
            </button>
          </div>
        </div>
        <div class="doc-radio-stage">
          <div class="doc-radio-grid">
            <div class="doc-radio-row-head is-Axis"></div>
            <div class="doc-radio-axis">
              <span>0 ms</span>
              <span>5 ms</span>
              <span>10 ms</span>
              <span>15 ms</span>
              <span>20 ms</span>
            </div>

            <div class="doc-radio-row-head">
              <div class="doc-radio-mode-name">Wi-Fi Hub</div>
              <div class="doc-radio-mode-rate is-fast">100 Hz · 2 checks</div>
            </div>
            <div class="doc-radio-track-host" data-radio-tracks>
              <div class="doc-radio-track" data-radio-lane="wifi">
                ${this.renderSegments("wifi", WIFI_HUB_SEGMENTS)}
              </div>
              <div class="doc-radio-track" data-radio-lane="ble">
                ${this.renderSegments("ble", BLE_HUB_SEGMENTS)}
              </div>
              <div class="doc-radio-cursor" data-radio-cursor hidden></div>
            </div>
            <div class="doc-radio-row-head is-second">
              <div class="doc-radio-mode-name">Bluetooth Hub</div>
              <div class="doc-radio-mode-rate">50 Hz · 1 check</div>
            </div>
          </div>
        </div>
        <div class="doc-dsp-stats doc-radio-stats">
          <div class="doc-dsp-stat-box">
            <div class="doc-dsp-stat-head">
              <span class="doc-dsp-stat-label is-zp">Wi-Fi Hub (100 Hz)</span>
              <span class="doc-dsp-stat-badge" data-radio-wifi-badge></span>
            </div>
            <div class="doc-dsp-stat-desc" data-radio-wifi-desc></div>
          </div>
          <div class="doc-dsp-stat-box">
            <div class="doc-dsp-stat-head">
              <span class="doc-dsp-stat-label is-slap">Bluetooth Hub (50 Hz)</span>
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
    this.wifiBadgeEl = this.host.querySelector<HTMLElement>("[data-radio-wifi-badge]")!;
    this.wifiDescEl = this.host.querySelector<HTMLElement>("[data-radio-wifi-desc]")!;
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
          class="doc-radio-seg is-${s.kind}"
          style="width:${widthPct.toFixed(3)}%"
          data-radio-seg="${lane}:${idx}"
          data-radio-kind="${s.kind}"
        >${labelHtml}</div>`;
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

    this.host.querySelectorAll<HTMLButtonElement>("[data-radio-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const kind = btn.dataset.radioFilter as RadioPhaseKind;
        this.activeFilter = this.activeFilter === kind ? null : kind;
        this.syncView();
      });
    });
  }

  private syncView(): void {
    this.host.querySelectorAll<HTMLButtonElement>("[data-radio-filter]").forEach((btn) => {
      const kind = btn.dataset.radioFilter as RadioPhaseKind;
      const active = this.activeFilter === null || this.activeFilter === kind;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", this.activeFilter === kind ? "true" : "false");
    });

    const wifiSeg = this.hoverMs !== null ? segmentAt(WIFI_HUB_SEGMENTS, this.hoverMs) : null;
    const bleSeg = this.hoverMs !== null ? segmentAt(BLE_HUB_SEGMENTS, this.hoverMs) : null;

    this.host.querySelectorAll<HTMLElement>("[data-radio-seg]").forEach((el) => {
      const [lane, rawIdx] = (el.dataset.radioSeg || "").split(":");
      const idx = Number(rawIdx);
      const seg = lane === "wifi" ? WIFI_HUB_SEGMENTS[idx] : BLE_HUB_SEGMENTS[idx];
      const isHovered = (lane === "wifi" && seg === wifiSeg) || (lane === "ble" && seg === bleSeg);
      const isDimmed = this.activeFilter !== null && seg.kind !== this.activeFilter;
      el.classList.toggle("is-hovered", Boolean(isHovered));
      el.classList.toggle("is-dimmed", isDimmed);
    });

    if (this.hoverMs === null || !wifiSeg || !bleSeg) {
      this.cursorEl.hidden = true;
      this.readoutEl.textContent =
        "Hover over any block to see when the radio senses drones vs. sends data";
      this.wifiBadgeEl.textContent = "14.0 ms / 20 ms sensing";
      this.wifiBadgeEl.dataset.tone = "ok";
      this.wifiDescEl.textContent =
        "Checks 5.8 GHz drones twice every 20 ms (100 Hz) and sends a quick 2 ms Wi-Fi burst to the app.";
      this.bleBadgeEl.textContent = "7.0 ms / 20 ms sensing";
      this.bleBadgeEl.dataset.tone = "";
      this.bleDescEl.textContent =
        "Checks 5.8 GHz drones once every 20 ms (50 Hz), then listens on 2.4 GHz for 8.5 ms to catch phone Bluetooth polls.";
      return;
    }

    const pct = Math.max(0, Math.min(100, (this.hoverMs / CYCLE_MS) * 100));
    this.cursorEl.hidden = false;
    this.cursorEl.style.left = `${pct.toFixed(2)}%`;

    const tLabel = `${this.hoverMs.toFixed(1)} ms`;
    this.readoutEl.textContent = `At ${tLabel} · Wi-Fi: ${wifiSeg.bandLabel} · Bluetooth: ${bleSeg.bandLabel}`;

    this.wifiBadgeEl.textContent = wifiSeg.bandLabel;
    this.wifiBadgeEl.dataset.tone = wifiSeg.kind === "sense" ? "ok" : "";
    this.wifiDescEl.textContent = wifiSeg.detail;

    this.bleBadgeEl.textContent = bleSeg.bandLabel;
    this.bleBadgeEl.dataset.tone = bleSeg.kind === "sense" ? "ok" : "";
    this.bleDescEl.textContent = bleSeg.detail;
  }
}
