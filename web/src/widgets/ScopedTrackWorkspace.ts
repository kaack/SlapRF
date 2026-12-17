import { Component } from "../core/component";
import { ApiClient } from "../services/api_client";
import { AppStore } from "../state/store";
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
 * and hides the Crossing Detector row (Benchmark always uses DSP), while `TimingRulesEditor`
 * uses its existing All timers / individual timer selector for All timers, Primary, and Reference.
 */
export class ScopedTrackWorkspace extends Component {
  private readonly scopedStore: AppStore;
  private readonly scopedApi: ApiClient;
  private readonly opts: ScopedTrackWorkspaceOptions;

  private activeMode: "normal" | "benchmark" | null = null;
  private detectorCard: CrossingDetectorCard | null = null;
  private rulesEditor: TimingRulesEditor | null = null;

  constructor(
    el: HTMLElement,
    scopedStore: AppStore,
    scopedApi: ApiClient,
    opts: ScopedTrackWorkspaceOptions = {}
  ) {
    super(el);
    this.scopedStore = scopedStore;
    this.scopedApi = scopedApi;
    this.opts = opts;

    el.innerHTML = `
      <div class="scoped-track-workspace">
        <div class="card card-flush" data-slot="track" data-section-anchor="track"></div>
        <div class="card card-flush" data-slot="detector" data-section-anchor="crossing-detector"></div>
        <div class="card card-flush" data-slot="rules" data-section-anchor="timing-rules"></div>
      </div>`;

    this.adopt(new TrackEditor(this.slot("track"), scopedStore, scopedApi, { readOnly: opts.readOnly }));

    this.onDispose(() => {
      this.detectorCard?.destroy();
      this.detectorCard = null;
      this.rulesEditor?.destroy();
      this.rulesEditor = null;
    });
    this.onDispose(
      scopedStore.subscribe(["benchmark", "config", "status"], () => {
        this.syncMode();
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
    this.rulesEditor = new TimingRulesEditor(host, this.scopedStore, this.scopedApi, {
      readOnly: this.opts.readOnly,
      benchmarkMode: this.activeMode === "benchmark",
    });
  }

  private syncMode(): void {
    const nextMode: "normal" | "benchmark" = this.wantsBenchmarkMode() ? "benchmark" : "normal";
    if (nextMode === this.activeMode) return;
    this.activeMode = nextMode;

    this.detectorCard?.destroy();
    this.detectorCard = null;
    const trackHost = this.slot("track");
    const detHost = this.slot("detector");
    const rulesHost = this.slot("rules");
    detHost.innerHTML = "";

    if (nextMode === "benchmark") {
      trackHost.style.display = "none";
      detHost.style.display = "none";
      rulesHost.classList.remove("card", "card-flush");
    } else {
      trackHost.style.display = "";
      detHost.style.display = "";
      rulesHost.classList.add("card", "card-flush");
      this.detectorCard = new CrossingDetectorCard(detHost, this.scopedStore, this.scopedApi, {
        readOnly: this.opts.readOnly,
      });
    }
    this.mountRulesEditor();
  }
}
