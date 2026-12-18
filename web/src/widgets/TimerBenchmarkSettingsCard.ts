import { Component } from "../core/component";
import { isMobileClientRuntime } from "../services/ai_assistant_service";
import { ApiClient } from "../services/api_client";
import { AppStore } from "../state/store";
import { formatTimingHardwareModeLabel } from "../types/models";

/** True only on desktop runtimes and desktop-width viewports (> 960 px). */
export function isDesktopBenchmarkSupported(): boolean {
  if (isMobileClientRuntime()) {
    return false;
  }
  if (typeof window !== "undefined" && window.innerWidth > 0 && window.innerWidth <= 960) {
    return false;
  }
  return true;
}

/** Desktop-only Timer Benchmark toggle card on the Settings page. */
export class TimerBenchmarkSettingsCard extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
  private busy = false;
  private lastRenderSig = "";

  constructor(el: HTMLElement, store: AppStore, api: ApiClient) {
    super(el);
    this.store = store;
    this.api = api;

    this.listen(el, "change", (e) => {
      const input = (e.target as HTMLElement).closest<HTMLInputElement>(
        "input[data-action='toggle-timer-benchmark']"
      );
      if (!input || this.busy) return;
      const wantEnabled = input.checked;
      this.busy = true;
      this.render();
      void this.api
        .updateBenchmarkConfig({ enabled: wantEnabled })
        .finally(() => {
          this.busy = false;
          this.render();
        });
    });

    this.onDispose(store.subscribe(["benchmark", "config", "status"], () => this.render()));
    this.render();
  }

  private render(): void {
    const snap = this.store.benchmark;
    const primLabel = snap.primaryLabel || formatTimingHardwareModeLabel(this.store.timingHardwareMode);
    const refLabel = snap.referenceLabel || formatTimingHardwareModeLabel(snap.referenceMode);
    const subText = snap.enabled
      ? `Active comparison: Primary (${primLabel}) vs. Reference (${refLabel}) on Start / Finish Gate 1. Primary drives official Practice laps and voice callouts while Reference runs on a clock-locked shadow tracker.`
      : "Unlocks connecting up to two timers in Network plus a dedicated Benchmark tab in Practice.";

    const sig = `${snap.enabled ? 1 : 0}|${this.busy ? 1 : 0}|${subText}`;
    if (sig === this.lastRenderSig && this.el.querySelector("input[data-action='toggle-timer-benchmark']")) {
      return;
    }
    this.lastRenderSig = sig;

    const existingInput = this.el.querySelector<HTMLInputElement>("input[data-action='toggle-timer-benchmark']");
    const existingSub = this.el.querySelector<HTMLElement>(".option-sub");
    if (existingInput && existingSub && !existingSub.classList.contains("has-sub-collapse")) {
      existingInput.checked = snap.enabled;
      existingInput.disabled = this.busy;
      existingSub.textContent = subText;
      return;
    }

    this.el.innerHTML = `
      <div class="option-row">
        <div>
          <div class="option-title">Timer benchmarking</div>
          <div class="option-sub">${escapeHtml(subText)}</div>
        </div>
        <div class="option-actions" style="display:flex;align-items:center;gap:10px;flex-shrink:0;">
          <label class="switch switch-lg">
            <input type="checkbox" data-action="toggle-timer-benchmark" ${snap.enabled ? "checked" : ""} ${
              this.busy ? "disabled" : ""
            } />
            <span></span>
          </label>
        </div>
      </div>`;
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
