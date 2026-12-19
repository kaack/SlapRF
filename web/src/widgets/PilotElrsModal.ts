import { scanCustomSelects } from "../core/custom_select";
import { formatElrsUidColon, parseOrDeriveElrsUid } from "../core/elrs_uid";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { formatBandChannelShort } from "../core/vtx_channels";
import { ApiClient } from "../services/api_client";
import { AppStore } from "../state/store";
import {
  DEFAULT_ELRS_BACKPACK_CONFIG,
  ELRSBackpackOverrides,
  ELRSVTXPowerMode,
  isSlapRFMode,
  PilotSlot,
} from "../types/models";
import { showToast } from "./Toast";

let activeElrsModalCleanup: (() => void) | null = null;

export interface OpenPilotElrsModalOptions {
  slotIndex: number;
  store: AppStore;
  api: ApiClient;
  onClosed?: () => void;
}

/**
 * Opens the per-pilot ExpressLRS Backpack configuration modal.
 * Accepts either a binding phrase (hashed immediately to a 6-byte UID) or a 6-byte Bind UID hex
 * for Goggles/OSD, plus an optional separate Radio TX Backpack binding phrase or UID.
 */
export function openPilotElrsModal(opts: OpenPilotElrsModalOptions): void {
  if (activeElrsModalCleanup) {
    activeElrsModalCleanup();
  }

  const pilot = opts.store.pilot(opts.slotIndex);
  if (!pilot) {
    showToast(`Pilot #${opts.slotIndex} not found.`, "error");
    return;
  }

  const globalCfg = opts.store.elrsBackpack ?? DEFAULT_ELRS_BACKPACK_CONFIG;
  let gogglesInput = pilot.elrsGogglesUid ? formatElrsUidColon(pilot.elrsGogglesUid) : "";
  let radioInput = pilot.elrsRadioUid ? formatElrsUidColon(pilot.elrsRadioUid) : "";
  let separateRadio = Boolean(pilot.elrsRadioUid && pilot.elrsRadioUid !== pilot.elrsGogglesUid);
  let overrides: ELRSBackpackOverrides = { ...(pilot.elrsOverrides ?? {}) };
  let saving = false;
  let testing = false;

  const backdrop = document.createElement("div");
  backdrop.className = "slaprf-modal-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", `ELRS Backpack for ${pilot.callsign}`);

  const powerModeLabel = (m: ELRSVTXPowerMode): string => {
    if (m === "25mw") return "Set 25 mW (power index 1)";
    if (m === "pitmode") return "Enable Pitmode";
    return "Keep pilot VTX power (channel only)";
  };

  const hasAnyOverride = (): boolean => Object.keys(overrides).length > 0;

  const resolvePreview = (raw: string): { uid: string; labelHtml: string } => {
    const res = parseOrDeriveElrsUid(raw);
    if (!res.uid) {
      return {
        uid: "",
        labelHtml: `<span class="note">Not configured. Enter a binding phrase or 6-byte Bind UID.</span>`,
      };
    }
    const colon = formatElrsUidColon(res.uid);
    const prefix = res.mode === "phrase" ? "Derived Bind UID" : "Bind UID";
    return {
      uid: res.uid,
      labelHtml: `<span class="elrs-uid-preview-badge mono">${esc(prefix)}: <strong>${esc(colon)}</strong></span>`,
    };
  };

  const renderModal = (): void => {
    const gPrev = resolvePreview(gogglesInput);
    const rPrev = resolvePreview(radioInput);
    const hasExisting = Boolean(pilot.elrsGogglesUid || pilot.elrsRadioUid || hasAnyOverride());

    const effEnabled = overrides.enabled ?? globalCfg.enabled;
    const effShowStart = overrides.showStart ?? globalCfg.showStart;
    const effShowLaps = overrides.showLaps ?? globalCfg.showLaps;
    const effShowResults = overrides.showResults ?? globalCfg.showResults;
    const ovRow = overrides.osdRow;
    const ovPower = overrides.vtxPowerMode;

    const rowOptions: string[] = [
      `<option value="default" ${ovRow === undefined ? "selected" : ""}>Global default (Row ${globalCfg.osdRow})</option>`,
    ];
    for (let r = 0; r < 18; r++) {
      let label = `Row ${r}`;
      if (r === 0) label = "Row 0 · Top edge";
      else if (r === 1) label = "Row 1 · Upper top";
      else if (r === 17) label = "Row 17 · Bottom edge";
      rowOptions.push(
        `<option value="${r}" ${ovRow === r ? "selected" : ""}>${esc(label)}</option>`
      );
    }

    const customPill = (isCustom: boolean): string =>
      isCustom ? `<span class="elrs-override-pill">Custom</span>` : "";

    backdrop.innerHTML = `
      <div class="slaprf-modal card elrs-pilot-modal" role="document">
        <div class="slaprf-modal-head">
          <div class="slaprf-modal-title-row">
            <span class="slaprf-modal-icon">${icons.elrs(17)}</span>
            <span class="dot" style="--c:${esc(pilot.color)}"></span>
            <h3>ELRS Backpack · ${esc(pilot.callsign)}</h3>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-elrs-cancel aria-label="Close">
            ${icons.close(15)}
          </button>
        </div>
        <div class="slaprf-modal-body elrs-modal-body">
          <div class="field">
            <span>Goggles / OSD (Binding phrase or Bind UID)</span>
            <div class="elrs-input-row">
              <input
                type="text"
                class="input mono"
                data-elrs-goggles-input
                placeholder="e.g. my-bind-phrase or 00:2F:6E:73:01:1E"
                value="${esc(gogglesInput)}"
                autocomplete="off"
                autocorrect="off"
                autocapitalize="off"
                spellcheck="false"
              />
              <button
                type="button"
                class="btn btn-sm"
                data-elrs-test-osd
                ${!gPrev.uid || testing ? "disabled" : ""}
                title="Send a test lap time banner to these goggles now"
              >
                ${icons.zap(13)}<span>${testing ? "Sending..." : "Test OSD"}</span>
              </button>
            </div>
            <div class="elrs-preview-row" data-elrs-goggles-preview>${gPrev.labelHtml}</div>
          </div>

          <label class="elrs-separate-toggle">
            <input type="checkbox" data-elrs-separate-radio ${separateRadio ? "checked" : ""} />
            <span>Radio TX Backpack uses a different binding phrase or UID</span>
          </label>

          <div class="field elrs-radio-field" data-elrs-radio-wrap style="${separateRadio ? "" : "display:none"}">
            <span>Radio TX Backpack (Binding phrase or Bind UID)</span>
            <input
              type="text"
              class="input mono"
              data-elrs-radio-input
              placeholder="Leave blank to use Goggles UID"
              value="${esc(radioInput)}"
              autocomplete="off"
              autocorrect="off"
              autocapitalize="off"
              spellcheck="false"
            />
            <div class="elrs-preview-row" data-elrs-radio-preview>${rPrev.labelHtml}</div>
          </div>

          <div class="elrs-pilot-overrides" data-elrs-pilot-overrides>
            <div class="elrs-pilot-overrides-head">
              <div>
                <div class="option-title">Pilot Settings</div>
                <div class="note">Override global ELRS Backpack settings for ${esc(pilot.callsign)}.</div>
              </div>
              ${
                hasAnyOverride()
                  ? `<button type="button" class="btn btn-xs btn-ghost" data-elrs-reset-overrides>Reset to global</button>`
                  : ""
              }
            </div>

            <div class="elrs-override-row">
              <div class="elrs-override-label">
                <span>Enable ELRS Backpack</span>
                ${customPill(overrides.enabled !== undefined)}
              </div>
              <label class="switch">
                <input type="checkbox" data-elrs-ov-bool="enabled" ${effEnabled ? "checked" : ""} />
                <span></span>
              </label>
            </div>

            <div class="elrs-override-sub" style="${effEnabled ? "" : "opacity:0.45;pointer-events:none"}">
              <div class="form-grid">
                <label class="field">
                  <span>OSD vertical position ${customPill(ovRow !== undefined)}</span>
                  <select class="input" data-elrs-ov-row>
                    ${rowOptions.join("")}
                  </select>
                </label>
                <label class="field">
                  <span>VTX channel push power ${customPill(ovPower !== undefined)}</span>
                  <select class="input" data-elrs-ov-power>
                    <option value="default" ${ovPower === undefined ? "selected" : ""}>Global default (${esc(powerModeLabel(globalCfg.vtxPowerMode))})</option>
                    <option value="keep" ${ovPower === "keep" ? "selected" : ""}>Keep pilot VTX power (channel only)</option>
                    <option value="25mw" ${ovPower === "25mw" ? "selected" : ""}>Set 25 mW (power index 1)</option>
                    <option value="pitmode" ${ovPower === "pitmode" ? "selected" : ""}>Enable Pitmode</option>
                  </select>
                </label>
              </div>

              <div class="elrs-override-row">
                <div class="elrs-override-label">
                  <span>Start and countdown cues</span>
                  ${customPill(overrides.showStart !== undefined)}
                </div>
                <label class="switch">
                  <input type="checkbox" data-elrs-ov-bool="showStart" ${effShowStart ? "checked" : ""} />
                  <span></span>
                </label>
              </div>

              <div class="elrs-override-row">
                <div class="elrs-override-label">
                  <span>Lap times and personal bests</span>
                  ${customPill(overrides.showLaps !== undefined)}
                </div>
                <label class="switch">
                  <input type="checkbox" data-elrs-ov-bool="showLaps" ${effShowLaps ? "checked" : ""} />
                  <span></span>
                </label>
              </div>

              <div class="elrs-override-row">
                <div class="elrs-override-label">
                  <span>Last lap and finish results</span>
                  ${customPill(overrides.showResults !== undefined)}
                </div>
                <label class="switch">
                  <input type="checkbox" data-elrs-ov-bool="showResults" ${effShowResults ? "checked" : ""} />
                  <span></span>
                </label>
              </div>
            </div>
          </div>

          <p class="note elrs-privacy-note">
            SlapRF converts binding phrases to a 6-byte Bind UID immediately and stores only the UID.
          </p>
        </div>
        <div class="slaprf-modal-foot elrs-modal-foot">
          ${
            hasExisting
              ? `<button type="button" class="btn btn-ghost" data-elrs-clear ${saving ? "disabled" : ""}>Clear UID</button>`
              : `<span></span>`
          }
          <div class="elrs-modal-foot-right">
            <button type="button" class="btn btn-ghost" data-elrs-cancel ${saving ? "disabled" : ""}>Cancel</button>
            <button type="button" class="btn btn-armed" data-elrs-save ${saving ? "disabled" : ""}>
              ${icons.check(15)}<span>${saving ? "Saving..." : "Save"}</span>
            </button>
          </div>
        </div>
      </div>`;
    scanCustomSelects(backdrop);
  };

  renderModal();

  const cleanup = (): void => {
    window.removeEventListener("keydown", onKeyDown, true);
    if (backdrop.parentNode) {
      backdrop.parentNode.removeChild(backdrop);
    }
    if (activeElrsModalCleanup === cleanup) {
      activeElrsModalCleanup = null;
    }
    opts.onClosed?.();
  };
  activeElrsModalCleanup = cleanup;

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    } else if (e.key === "Enter" && (e.target as HTMLElement)?.tagName === "INPUT") {
      const inp = e.target as HTMLInputElement;
      if (inp.type === "text") {
        e.preventDefault();
        void doSave();
      }
    }
  };
  window.addEventListener("keydown", onKeyDown, true);

  const syncPreviewsOnly = (): void => {
    const gPrevEl = backdrop.querySelector<HTMLElement>("[data-elrs-goggles-preview]");
    const testBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-test-osd]");
    const gPrev = resolvePreview(gogglesInput);
    if (gPrevEl) gPrevEl.innerHTML = gPrev.labelHtml;
    if (testBtn) testBtn.disabled = !gPrev.uid || testing;

    const rPrevEl = backdrop.querySelector<HTMLElement>("[data-elrs-radio-preview]");
    if (rPrevEl) {
      rPrevEl.innerHTML = resolvePreview(radioInput).labelHtml;
    }
  };

  const doSave = async (clearAll = false): Promise<void> => {
    if (saving) return;
    const latest = opts.store.pilot(opts.slotIndex) ?? pilot;
    const nextGoggles = clearAll ? "" : parseOrDeriveElrsUid(gogglesInput).uid;
    let nextRadio = clearAll || !separateRadio ? "" : parseOrDeriveElrsUid(radioInput).uid;
    if (nextRadio && nextRadio === nextGoggles) {
      nextRadio = "";
    }
    const nextOverrides: ELRSBackpackOverrides = clearAll ? {} : { ...overrides };
    saving = true;
    const saveBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-save]");
    if (saveBtn) saveBtn.disabled = true;
    try {
      await opts.api.updatePilotSlot({
        ...latest,
        elrsGogglesUid: nextGoggles,
        elrsRadioUid: nextRadio,
        elrsOverrides: nextOverrides,
      });
      showToast(
        nextGoggles || nextRadio || Object.keys(nextOverrides).length > 0
          ? `Saved ELRS Backpack settings for ${latest.callsign}`
          : `Cleared ELRS Backpack settings for ${latest.callsign}`,
        "info"
      );
      cleanup();
    } catch (err) {
      saving = false;
      if (saveBtn) saveBtn.disabled = false;
      showToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const doTestOsd = async (): Promise<void> => {
    if (testing) return;
    const gPrev = resolvePreview(gogglesInput);
    if (!gPrev.uid) return;
    testing = true;
    syncPreviewsOnly();
    try {
      const res = await opts.api.testELRSBackpackOSD({
        slotIndex: pilot.slotIndex,
        uid: gPrev.uid,
      });
      if (res.sent) {
        showToast(`Sent test OSD banner to ${pilot.callsign} (${formatElrsUidColon(gPrev.uid)})`, "info");
      } else if (res.hub && !res.hub.channelOk && res.hub.blockedReason) {
        showToast(res.hub.blockedReason, "warn");
      } else {
        showToast("Connect a SlapRF Hub timer to transmit live ExpressLRS OSD packets.", "warn");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      testing = false;
      syncPreviewsOnly();
    }
  };

  backdrop.addEventListener("input", (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (t.hasAttribute("data-elrs-goggles-input")) {
      gogglesInput = t.value;
      syncPreviewsOnly();
    } else if (t.hasAttribute("data-elrs-radio-input")) {
      radioInput = t.value;
      syncPreviewsOnly();
    }
  });

  backdrop.addEventListener("change", (e) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.hasAttribute("data-elrs-separate-radio")) {
      separateRadio = t.checked;
      const wrap = backdrop.querySelector<HTMLElement>("[data-elrs-radio-wrap]");
      if (wrap) wrap.style.display = separateRadio ? "" : "none";
      return;
    }
    if (t instanceof HTMLInputElement && t.dataset.elrsOvBool) {
      const key = t.dataset.elrsOvBool as "enabled" | "showStart" | "showLaps" | "showResults";
      if (t.checked === globalCfg[key]) {
        delete overrides[key];
      } else {
        overrides[key] = t.checked;
      }
      renderModal();
      return;
    }
    if (t instanceof HTMLSelectElement && t.hasAttribute("data-elrs-ov-row")) {
      if (t.value === "default") {
        delete overrides.osdRow;
      } else {
        overrides.osdRow = Math.max(0, Math.min(17, Number(t.value) || 0));
      }
      renderModal();
      return;
    }
    if (t instanceof HTMLSelectElement && t.hasAttribute("data-elrs-ov-power")) {
      if (t.value === "default") {
        delete overrides.vtxPowerMode;
      } else {
        overrides.vtxPowerMode = t.value as ELRSVTXPowerMode;
      }
      renderModal();
    }
  });

  backdrop.addEventListener("click", (e) => {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    if (t === backdrop || t.closest("[data-elrs-cancel]")) {
      cleanup();
      return;
    }
    if (t.closest("[data-elrs-reset-overrides]")) {
      overrides = {};
      renderModal();
      return;
    }
    if (t.closest("[data-elrs-save]")) {
      void doSave(false);
      return;
    }
    if (t.closest("[data-elrs-clear]")) {
      void doSave(true);
      return;
    }
    if (t.closest("[data-elrs-test-osd]")) {
      void doTestOsd();
    }
  });

  document.body.appendChild(backdrop);
  const firstInput = backdrop.querySelector<HTMLInputElement>("[data-elrs-goggles-input]");
  firstInput?.focus();
  firstInput?.select();
}

export interface PushVtxModalSeatItem {
  slotIndex: number;
  callsign: string;
  color: string;
  band: number;
  channel: number;
}

export interface OpenPushVtxModalOptions {
  scope: "race" | "practice";
  heatId?: string;
  titleLabel: string;
  seats: PushVtxModalSeatItem[];
  store: AppStore;
  api: ApiClient;
}

/**
 * Opens the Race Marshal / Practice VTX Channel Push confirmation modal.
 * Shows each seated pilot, their assigned channel, and target Backpacks (Goggles / Radio TX),
 * with quick links to configure any pilot missing an ExpressLRS UID.
 */
export function openPushVtxModal(opts: OpenPushVtxModalOptions): void {
  if (activeElrsModalCleanup) {
    activeElrsModalCleanup();
  }

  let powerMode: ELRSVTXPowerMode = opts.store.elrsBackpack.vtxPowerMode || "keep";
  let pushing = false;

  const backdrop = document.createElement("div");
  backdrop.className = "slaprf-modal-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", `Push VTX Channels · ${opts.titleLabel}`);

  const renderContent = (): void => {
    const pilotsBySlot = new Map<number, PilotSlot>();
    for (const p of opts.store.pilots) pilotsBySlot.set(p.slotIndex, p);

    let readyCount = 0;
    const rowsHtml = opts.seats
      .map((s) => {
        const gp = pilotsBySlot.get(s.slotIndex);
        const vrx = gp?.elrsGogglesUid ?? "";
        const tx = gp?.elrsRadioUid ?? "";
        const hasUid = Boolean(vrx || tx);
        const chLabel = s.channel > 0 ? formatBandChannelShort(s.band, s.channel) : "No ch";
        const bandValid = s.channel >= 1 && s.channel <= 8 && s.band !== 5; // Band 5 = IMD6
        if (hasUid && bandValid) readyCount++;

        let statusHtml = "";
        if (!hasUid) {
          statusHtml = `<button type="button" class="btn btn-xs btn-ghost elrs-set-uid-inline" data-push-edit-pilot="${s.slotIndex}">+ Set ELRS UID</button>`;
        } else if (!bandValid) {
          statusHtml = `<span class="badge mono">${s.channel === 0 ? "Unassigned" : "IMD6 unsupported"}</span>`;
        } else if (tx && tx !== vrx) {
          statusHtml = `<button type="button" class="elrs-target-pill is-dual" data-push-edit-pilot="${s.slotIndex}" title="Goggles (${formatElrsUidColon(vrx)}) + Separate Radio (${formatElrsUidColon(tx)})">Goggles + Radio (2 UIDs)</button>`;
        } else {
          statusHtml = `<button type="button" class="elrs-target-pill" data-push-edit-pilot="${s.slotIndex}" title="Bind UID ${formatElrsUidColon(vrx || tx)}">Goggles + Radio</button>`;
        }

        return `
          <div class="elrs-push-pilot-row">
            <div class="elrs-push-pilot-main">
              <span class="dot" style="--c:${esc(s.color)}"></span>
              <strong>${esc(s.callsign)}</strong>
              <span class="badge mono">${esc(chLabel)}</span>
            </div>
            <div class="elrs-push-pilot-target">${statusHtml}</div>
          </div>`;
      })
      .join("");

    const hwWarn =
      !opts.store.simulatorRunning && !isSlapRFMode(opts.store.timingHardwareMode)
        ? `<div class="slaprf-modal-warn">Switch Timing Hardware to a SlapRF ESP32-C5 Hub to transmit ExpressLRS Backpack packets.</div>`
        : "";

    backdrop.innerHTML = `
      <div class="slaprf-modal card elrs-push-modal" role="document">
        <div class="slaprf-modal-head">
          <div class="slaprf-modal-title-row">
            <span class="slaprf-modal-icon">${icons.zap(17)}</span>
            <h3>Push VTX Channels · ${esc(opts.titleLabel)}</h3>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-push-cancel aria-label="Close">
            ${icons.close(15)}
          </button>
        </div>
        <div class="slaprf-modal-body elrs-modal-body">
          <p class="note">
            Sends <code>MSP_SET_VTX_CONFIG</code> over 2.4 GHz ESP-NOW to each pilot's Goggles and Radio TX Backpack.
            Quads must be powered on and linked to their radio with TX Backpack enabled to switch VTX channels automatically.
          </p>
          ${hwWarn}
          <div class="elrs-push-pilot-list">${rowsHtml || `<div class="note">No pilots seated.</div>`}</div>
          <label class="field">
            <span>VTX power behavior</span>
            <select class="input" data-push-power-mode>
              <option value="keep" ${powerMode === "keep" ? "selected" : ""}>Keep pilot VTX power (channel only)</option>
              <option value="25mw" ${powerMode === "25mw" ? "selected" : ""}>Set 25 mW (power index 1)</option>
              <option value="pitmode" ${powerMode === "pitmode" ? "selected" : ""}>Enable Pitmode</option>
            </select>
          </label>
        </div>
        <div class="slaprf-modal-foot">
          <button type="button" class="btn btn-ghost" data-push-cancel ${pushing ? "disabled" : ""}>Cancel</button>
          <button
            type="button"
            class="btn btn-armed"
            data-push-confirm
            ${readyCount === 0 || pushing ? "disabled" : ""}
          >
            ${icons.zap(15)}
            <span>${pushing ? "Pushing..." : `Push ${readyCount} ${readyCount === 1 ? "Pilot" : "Pilots"}`}</span>
          </button>
        </div>
      </div>`;
    scanCustomSelects(backdrop);
  };

  renderContent();

  const cleanup = (): void => {
    window.removeEventListener("keydown", onKeyDown, true);
    if (backdrop.parentNode) {
      backdrop.parentNode.removeChild(backdrop);
    }
    if (activeElrsModalCleanup === cleanup) {
      activeElrsModalCleanup = null;
    }
  };
  activeElrsModalCleanup = cleanup;

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    }
  };
  window.addEventListener("keydown", onKeyDown, true);

  backdrop.addEventListener("change", (e) => {
    const t = e.target;
    if (t instanceof HTMLSelectElement && t.hasAttribute("data-push-power-mode")) {
      powerMode = (t.value as ELRSVTXPowerMode) || "keep";
    }
  });

  backdrop.addEventListener("click", (e) => {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    if (t === backdrop || t.closest("[data-push-cancel]")) {
      cleanup();
      return;
    }
    const editBtn = t.closest<HTMLElement>("[data-push-edit-pilot]");
    if (editBtn) {
      const slot = Number(editBtn.dataset.pushEditPilot);
      if (slot > 0) {
        cleanup();
        openPilotElrsModal({
          slotIndex: slot,
          store: opts.store,
          api: opts.api,
          onClosed: () => openPushVtxModal(opts),
        });
      }
      return;
    }
    if (t.closest("[data-push-confirm]")) {
      if (pushing) return;
      pushing = true;
      renderContent();
      void opts.api
        .pushELRSBackpackVTX({
          scope: opts.scope,
          heatId: opts.heatId,
          powerMode,
        })
        .then((res) => {
          if (!res.hubConnected || res.pushedCount === 0) {
            const firstReason = res.pilots.find((p) => p.skipReason)?.skipReason || "No SlapRF Hub connected";
            showToast(`Could not push VTX channels: ${firstReason}`, "warn");
          } else {
            const skippedNote = res.skippedCount > 0 ? ` (${res.skippedCount} skipped)` : "";
            showToast(
              `Pushed VTX channels to ${res.pushedCount} ${res.pushedCount === 1 ? "pilot" : "pilots"}${skippedNote}`,
              "info"
            );
            cleanup();
          }
        })
        .catch((err) => {
          showToast(err instanceof Error ? err.message : String(err), "error");
        })
        .finally(() => {
          pushing = false;
          if (backdrop.parentNode) renderContent();
        });
    }
  });

  document.body.appendChild(backdrop);
}
