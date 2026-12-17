import { Component } from "../core/component";
import { pushAppHash } from "../core/router";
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

  constructor(el: HTMLElement, store: AppStore, api: ApiClient) {
    super(el);
    this.store = store;
    this.api = api;

    this.listen(el, "change", (e) => {
      const input = (e.target as HTMLElement).closest<HTMLInputElement>(
        "input[data-action='toggle-timer-benchmark']"
      );
      if (!input || this.busy) return;
      this.busy = true;
      void this.api
        .updateBenchmarkConfig({ enabled: input.checked })
        .finally(() => {
          this.busy = false;
          this.render();
        });
    });

    this.listen(el, "click", (e) => {
      const linksBtn = (e.target as HTMLElement).closest<HTMLButtonElement>(
        "button[data-action='open-benchmark-network']"
      );
      if (linksBtn) {
        pushAppHash("#/network");
      }
    });

    this.onDispose(store.subscribe(["benchmark", "config", "status"], () => this.render()));
    this.render();
  }

  private render(): void {
    const snap = this.store.benchmark;
    const primLabel = snap.primaryLabel || formatTimingHardwareModeLabel(this.store.timingHardwareMode);
    const refLabel = snap.referenceLabel || formatTimingHardwareModeLabel(snap.referenceMode);
    const subText = snap.enabled
      ? `Active comparison: Timer A (${primLabel}) vs. Timer B (${refLabel}) on Start / Finish Gate 1. Timer A drives official Practice laps and voice callouts while Timer B runs on a clock-locked reference tracker.`
      : "Unlocks dual Timer A (Primary) and Timer B (Reference) hardware connections in Network plus a dedicated Benchmark tab in Practice.";

    this.el.innerHTML = `
      <div class="option-row">
        <div>
          <div class="option-title">Timer benchmarking</div>
          <div class="option-sub">${escapeHtml(subText)}</div>
        </div>
        <div class="option-actions" style="display:flex;align-items:center;gap:10px;flex-shrink:0;">
          ${
            snap.enabled
              ? `<button type="button" class="btn btn-sm" data-action="open-benchmark-network">Configure links</button>`
              : ""
          }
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
