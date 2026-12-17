import { Component } from "../core/component";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { ApiClient } from "../services/api_client";
import { AppStore } from "../state/store";
import { formatTimingHardwareModeLabel } from "../types/models";
import { CrossingDetectorCard } from "./CrossingDetectorCard";
import { isDesktopBenchmarkSupported } from "./TimerBenchmarkSettingsCard";
import { TimingRulesEditor } from "./TimingRulesEditor";
import { TrackEditor } from "./TrackEditor";

export interface ScopedTrackWorkspaceOptions {
  contextLabel?: "practice" | "race";
  readOnly?: () => boolean;
}

/**
 * Per-Practice / per-Race Track, Crossing Detector & Timing Rules workspace embedded inside
 * `PracticeView` (`Track` tab) and `RacesView` (`Track` tab).
 *
 * When desktop Timer Benchmark mode is enabled in Practice, keeps the standard `TrackEditor`
 * and swaps the Crossing Detector row to a DSP-only `Primary | Reference` selector so each
 * timer's hardware-specific timing settings can be edited independently below.
 */
export class ScopedTrackWorkspace extends Component {
  private readonly scopedStore: AppStore;
  private readonly refStore: AppStore;
  private readonly scopedApi: ApiClient;
  private readonly opts: ScopedTrackWorkspaceOptions;

  private activeMode: "normal" | "benchmark" | null = null;
  private selectedRole: "primary" | "reference" = "primary";
  private detectorCard: CrossingDetectorCard | null = null;
  private rulesEditor: TimingRulesEditor | null = null;
  private lastBenchmarkSelSig = "";

  constructor(
    el: HTMLElement,
    scopedStore: AppStore,
    scopedApi: ApiClient,
    opts: ScopedTrackWorkspaceOptions = {}
  ) {
    super(el);
    this.scopedStore = scopedStore;
    this.refStore = scopedStore.forBenchmarkReference();
    this.scopedApi = scopedApi;
    this.opts = opts;

    el.innerHTML = `
      <div class="scoped-track-workspace">
        <div class="card card-flush" data-slot="track" data-section-anchor="track"></div>
        <div class="card card-flush" data-slot="detector" data-section-anchor="crossing-detector"></div>
        <div class="card card-flush" data-slot="rules" data-section-anchor="timing-rules"></div>
      </div>`;

    this.adopt(new TrackEditor(this.slot("track"), scopedStore, scopedApi, { readOnly: opts.readOnly }));

    this.listen(this.slot("detector"), "click", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-bm-select-role]");
      if (!btn || this.activeMode !== "benchmark") return;
      const next = btn.dataset.bmSelectRole === "reference" ? "reference" : "primary";
      if (next === this.selectedRole) return;
      this.selectedRole = next;
      this.mountRulesEditor();
      this.renderBenchmarkSelector();
    });

    this.onDispose(() => {
      this.detectorCard?.destroy();
      this.detectorCard = null;
      this.rulesEditor?.destroy();
      this.rulesEditor = null;
    });
    this.onDispose(
      scopedStore.subscribe(["benchmark", "config", "status"], () => {
        this.syncMode();
        if (this.activeMode === "benchmark") {
          this.renderBenchmarkSelector();
        }
      })
    );
    if (typeof window !== "undefined") {
      this.listen(window, "resize", () => this.syncMode());
    }
    this.syncMode();
  }

  private wantsBenchmarkMode(): boolean {
    return Boolean(
      this.opts.contextLabel === "practice" &&
        this.scopedStore.benchmark.enabled &&
        isDesktopBenchmarkSupported()
    );
  }

  private mountRulesEditor(): void {
    this.rulesEditor?.destroy();
    this.rulesEditor = null;
    const host = this.slot("rules");
    host.innerHTML = "";
    const targetStore =
      this.activeMode === "benchmark" && this.selectedRole === "reference"
        ? this.refStore
        : this.scopedStore;
    this.rulesEditor = new TimingRulesEditor(host, targetStore, this.scopedApi, {
      readOnly: this.opts.readOnly,
    });
  }

  private renderBenchmarkSelector(): void {
    const bm = this.scopedStore.benchmark;
    const primLabel = bm.primaryLabel || formatTimingHardwareModeLabel(this.scopedStore.timingHardwareMode);
    const refLabel = bm.referenceLabel || formatTimingHardwareModeLabel(bm.referenceMode);
    const sig = `${this.selectedRole}|${primLabel}|${refLabel}`;
    if (sig === this.lastBenchmarkSelSig) return;
    this.lastBenchmarkSelSig = sig;

    this.slot("detector").innerHTML = `
      <div class="bm-detector-bar">
        <div class="bm-detector-info">
          <div class="bm-detector-title">
            ${icons.sliders(15)}
            <strong>Timer settings</strong>
            <span class="bm-dsp-pill">DSP</span>
          </div>
          <div class="note">Crossing detection uses DSP in Benchmark mode. Select Primary or Reference to edit each timer's settings below.</div>
        </div>
        <div class="bm-role-seg" role="tablist" aria-label="Select timer to configure">
          <button
            type="button"
            role="tab"
            aria-selected="${this.selectedRole === "primary"}"
            class="bm-role-seg-btn ${this.selectedRole === "primary" ? "is-active" : ""}"
            data-bm-select-role="primary"
          >Primary · ${esc(primLabel)}</button>
          <button
            type="button"
            role="tab"
            aria-selected="${this.selectedRole === "reference"}"
            class="bm-role-seg-btn ${this.selectedRole === "reference" ? "is-active" : ""}"
            data-bm-select-role="reference"
          >Reference · ${esc(refLabel)}</button>
        </div>
      </div>`;
  }

  private syncMode(): void {
    const nextMode: "normal" | "benchmark" = this.wantsBenchmarkMode() ? "benchmark" : "normal";
    if (nextMode === this.activeMode) return;
    this.activeMode = nextMode;
    this.lastBenchmarkSelSig = "";

    this.detectorCard?.destroy();
    this.detectorCard = null;
    const detHost = this.slot("detector");
    detHost.innerHTML = "";

    if (nextMode === "benchmark") {
      this.renderBenchmarkSelector();
    } else {
      this.selectedRole = "primary";
      this.detectorCard = new CrossingDetectorCard(detHost, this.scopedStore, this.scopedApi, {
        readOnly: this.opts.readOnly,
      });
    }
    this.mountRulesEditor();
  }
}
