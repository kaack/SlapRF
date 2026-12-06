import { Component } from "../core/component";
import { getAndroidBridge } from "../core/android_bridge";
import { pushAppHash } from "../core/router";
import { GateCamService, sharedGateCamService } from "../services/gatecam_service";

/** High-speed start-gate optical verification toggle card on the Settings page. */
export class GateCamSettingsCard extends Component {
  private readonly svc: GateCamService;

  constructor(el: HTMLElement, svc: GateCamService = sharedGateCamService) {
    super(el);
    this.svc = svc;
    this.listen(el, "change", (e) => {
      const input = (e.target as HTMLElement).closest<HTMLInputElement>(
        "input[data-action='toggle-gatecam']"
      );
      if (input) {
        void this.svc.setEnabled(input.checked);
      }
    });
    this.listen(el, "click", (e) => {
      const openBtn = (e.target as HTMLElement).closest<HTMLButtonElement>(
        "button[data-action='open-gatecam']"
      );
      if (openBtn) {
        pushAppHash("#/gatecam");
      }
    });
    this.onDispose(svc.subscribe(() => this.render()));
    this.render();
  }

  private render(): void {
    const snap = this.svc.snapshot;
    const isAndroid = Boolean(getAndroidBridge()?.isGateCamSupported?.());
    const hwNote = isAndroid
      ? "Uses high-speed Camera2 (up to 240 FPS) and in-process clock sync in the same foreground app — zero background CPU throttling and zero camera battery drain when turned off."
      : "Captures synchronized start-gate video bursts alongside 50 Hz RF telemetry to inspect crossing trajectories, measure RF-vs-camera bias, and export verification bundles.";

    this.el.innerHTML = `
      <div class="option-row">
        <div>
          <div class="option-title">GateCam optical verification</div>
          <div class="option-sub">${hwNote}</div>
        </div>
        <div class="option-actions" style="display:flex;align-items:center;gap:10px;">
          ${
            snap.enabled
              ? `<button type="button" class="btn btn-sm" data-action="open-gatecam">Open GateCam</button>`
              : ""
          }
          <label class="switch switch-lg">
            <input type="checkbox" data-action="toggle-gatecam" ${snap.enabled ? "checked" : ""} />
            <span></span>
          </label>
        </div>
      </div>`;
  }
}
