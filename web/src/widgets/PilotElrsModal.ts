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

type BoolOverrideKey = "enabled" | "showStart" | "showLaps" | "showResults";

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
  let separateRadio = Boolean(pilot.elrsRadioUid && pilot.elrsRadioUid !== pilot.elrsGogglesUid);
  let radioInput = separateRadio && pilot.elrsRadioUid ? formatElrsUidColon(pilot.elrsRadioUid) : "";
  let overrides: ELRSBackpackOverrides = { ...(pilot.elrsOverrides ?? {}) };
  let saving = false;
  let testingOsd = false;
  let testingVtx = false;
  let revealGoggles = false;
  let revealRadio = false;

  const backdrop = document.createElement("div");
  backdrop.className = "slaprf-modal-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", `ELRS Backpack for ${pilot.callsign}`);

  const effectiveRadioText = (): string => (separateRadio ? radioInput : gogglesInput);

  const formatPreviewLabel = (rawInput: string, resolvedUid: string): string => {
    if (!resolvedUid) return "";
    const colon = formatElrsUidColon(resolvedUid);
    if (rawInput.trim().toUpperCase() === colon) return "";
    return `(${colon})`;
  };

  const renderSegToggle = (key: BoolOverrideKey, activeVal: boolean): string => `
    <div class="scope-tune-seg elrs-seg" role="radiogroup">
      <button
        type="button"
        role="radio"
        aria-checked="${!activeVal}"
        class="scope-tune-seg-btn ${!activeVal ? "is-active" : ""}"
        data-elrs-ov-seg="${key}:false"
      >Off</button>
      <button
        type="button"
        role="radio"
        aria-checked="${activeVal}"
        class="scope-tune-seg-btn ${activeVal ? "is-active" : ""}"
        data-elrs-ov-seg="${key}:true"
      >On</button>
    </div>`;

  const renderModal = (): void => {
    const gRes = parseOrDeriveElrsUid(gogglesInput);
    const rText = effectiveRadioText();
    const rRes = parseOrDeriveElrsUid(rText);

    const effEnabled = overrides.enabled ?? globalCfg.enabled;
    const effShowStart = overrides.showStart ?? globalCfg.showStart;
    const effShowLaps = overrides.showLaps ?? globalCfg.showLaps;
    const effShowResults = overrides.showResults ?? globalCfg.showResults;
    const ovRow = overrides.osdRow;
    const ovPower = overrides.vtxPowerMode;

    const rowOptions: string[] = [
      `<option value="default" ${ovRow === undefined ? "selected" : ""}>Default (Row ${globalCfg.osdRow})</option>`,
    ];
    for (let r = 0; r < 18; r++) {
      rowOptions.push(
        `<option value="${r}" ${ovRow === r ? "selected" : ""}>Row ${r}${r === 0 ? " · Top" : ""}</option>`
      );
    }

    const defaultPowerLabel = globalCfg.vtxPowerMode === "25mw" ? "25 mW" : "Keep power";
    const showGogglesClear = gogglesInput.length > 0;
    const showRadioClear = rText.length > 0;

    backdrop.innerHTML = `
      <div class="slaprf-modal card elrs-pilot-modal" role="document">
        <div class="slaprf-modal-head elrs-clean-head">
          <div class="slaprf-modal-title-row">
            <span class="dot" style="--c:${esc(pilot.color)}"></span>
            <h3>${esc(pilot.callsign)} · ELRS Backpack</h3>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-elrs-cancel aria-label="Close">
            ${icons.close(15)}
          </button>
        </div>
        <div class="slaprf-modal-body elrs-modal-body">
          <div class="field">
            <div class="elrs-field-head">
              <span>Goggles</span>
              <span class="elrs-uid-inline mono" data-elrs-goggles-preview>${esc(formatPreviewLabel(gogglesInput, gRes.uid))}</span>
            </div>
            <div class="elrs-input-row">
              <div class="elrs-input-wrap ai-key-pass-wrap ${showGogglesClear ? "has-clear" : ""}" data-elrs-goggles-wrap>
                <input
                  type="text"
                  class="input flasher-pass-input mono ${revealGoggles ? "" : "is-masked-key"}"
                  data-elrs-goggles-input
                  placeholder="Binding phrase or UID"
                  value="${esc(gogglesInput)}"
                  autocomplete="off"
                  autocorrect="off"
                  autocapitalize="off"
                  spellcheck="false"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                />
                <div class="ai-key-inline-actions">
                  <button
                    type="button"
                    class="ai-key-inline-btn ai-key-clear-btn"
                    data-elrs-clear-goggles
                    title="Clear Goggles phrase or UID"
                    aria-label="Clear Goggles phrase or UID"
                    ${showGogglesClear ? "" : "hidden"}
                  >${icons.close(14)}</button>
                  <button
                    type="button"
                    class="ai-key-inline-btn"
                    data-elrs-toggle-reveal-goggles
                    title="${revealGoggles ? "Hide Goggles phrase or UID" : "Show Goggles phrase or UID"}"
                    aria-label="${revealGoggles ? "Hide Goggles phrase or UID" : "Show Goggles phrase or UID"}"
                  >${revealGoggles ? icons.eyeOff(15) : icons.eye(15)}</button>
                </div>
              </div>
              <button
                type="button"
                class="btn"
                data-elrs-test-osd
                ${!gRes.uid || testingOsd ? "disabled" : ""}
                title="Send a test lap banner to these goggles"
              >
                <span>${testingOsd ? "Sending…" : "Test"}</span>
              </button>
            </div>
          </div>

          <div class="field" data-elrs-radio-wrap>
            <div class="elrs-field-head">
              <span>Radio TX</span>
              <span class="elrs-uid-inline mono" data-elrs-radio-preview>${esc(formatPreviewLabel(rText, rRes.uid))}</span>
            </div>
            <div class="elrs-input-row">
              <div class="elrs-input-wrap ai-key-pass-wrap ${showRadioClear ? "has-clear" : ""}" data-elrs-radio-pass-wrap>
                <input
                  type="text"
                  class="input flasher-pass-input mono ${!separateRadio ? "is-synced-radio" : ""} ${revealRadio ? "" : "is-masked-key"}"
                  data-elrs-radio-input
                  ${!separateRadio ? "readonly" : ""}
                  placeholder="Binding phrase or UID"
                  value="${esc(rText)}"
                  autocomplete="off"
                  autocorrect="off"
                  autocapitalize="off"
                  spellcheck="false"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                />
                <div class="ai-key-inline-actions">
                  <button
                    type="button"
                    class="ai-key-inline-btn ai-key-clear-btn"
                    data-elrs-clear-radio
                    title="${separateRadio ? "Clear Radio TX phrase or UID" : "Clear to enter a separate Radio TX phrase or UID"}"
                    aria-label="Clear Radio TX phrase or UID"
                    ${showRadioClear ? "" : "hidden"}
                  >${icons.close(14)}</button>
                  <button
                    type="button"
                    class="ai-key-inline-btn"
                    data-elrs-toggle-reveal-radio
                    title="${revealRadio ? "Hide Radio TX phrase or UID" : "Show Radio TX phrase or UID"}"
                    aria-label="${revealRadio ? "Hide Radio TX phrase or UID" : "Show Radio TX phrase or UID"}"
                  >${revealRadio ? icons.eyeOff(15) : icons.eye(15)}</button>
                </div>
              </div>
              <button
                type="button"
                class="btn"
                data-elrs-test-vtx
                ${!rRes.uid || testingVtx ? "disabled" : ""}
                title="Push a test VTX channel command to this Radio TX Backpack"
              >
                <span>${testingVtx ? "Sending…" : "Test"}</span>
              </button>
            </div>
          </div>

          <div class="elrs-overrides-grid" data-elrs-pilot-overrides>
            <div class="elrs-setting-line">
              <span>ELRS Backpack</span>
              ${renderSegToggle("enabled", effEnabled)}
            </div>

            <div class="elrs-overrides-inner" style="${effEnabled ? "" : "opacity:0.42;pointer-events:none"}">
              <div class="elrs-setting-line">
                <span>OSD row</span>
                <div class="elrs-setting-select">
                  <select class="input" data-elrs-ov-row>
                    ${rowOptions.join("")}
                  </select>
                </div>
              </div>

              <div class="elrs-setting-line">
                <span>VTX push power</span>
                <div class="elrs-setting-select">
                  <select class="input" data-elrs-ov-power>
                    <option value="default" ${ovPower === undefined ? "selected" : ""}>Default (${esc(defaultPowerLabel)})</option>
                    <option value="keep" ${ovPower === "keep" ? "selected" : ""}>Keep power</option>
                    <option value="25mw" ${ovPower === "25mw" ? "selected" : ""}>Set 25 mW</option>
                  </select>
                </div>
              </div>

              <div class="elrs-setting-line">
                <span>Start cues</span>
                ${renderSegToggle("showStart", effShowStart)}
              </div>

              <div class="elrs-setting-line">
                <span>Lap times</span>
                ${renderSegToggle("showLaps", effShowLaps)}
              </div>

              <div class="elrs-setting-line">
                <span>Finish results</span>
                ${renderSegToggle("showResults", effShowResults)}
              </div>
            </div>
          </div>
        </div>
        <div class="slaprf-modal-foot elrs-clean-foot">
          <div class="elrs-modal-foot-right">
            <button type="button" class="btn btn-ghost" data-elrs-cancel ${saving ? "disabled" : ""}>Cancel</button>
            <button type="button" class="btn elrs-neutral-save" data-elrs-save ${saving ? "disabled" : ""}>
              <span>${saving ? "Saving…" : "Save"}</span>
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

  const syncDomInputsAndPreviews = (): void => {
    const gWrapEl = backdrop.querySelector<HTMLElement>("[data-elrs-goggles-wrap]");
    const gInpEl = backdrop.querySelector<HTMLInputElement>("[data-elrs-goggles-input]");
    const gPrevEl = backdrop.querySelector<HTMLElement>("[data-elrs-goggles-preview]");
    const gClearBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-clear-goggles]");
    const gRevealBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-toggle-reveal-goggles]");
    const testOsdBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-test-osd]");

    const rWrapEl = backdrop.querySelector<HTMLElement>("[data-elrs-radio-pass-wrap]");
    const rInpEl = backdrop.querySelector<HTMLInputElement>("[data-elrs-radio-input]");
    const rPrevEl = backdrop.querySelector<HTMLElement>("[data-elrs-radio-preview]");
    const rClearBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-clear-radio]");
    const rRevealBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-toggle-reveal-radio]");
    const testVtxBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-test-vtx]");

    const gRes = parseOrDeriveElrsUid(gogglesInput);
    if (gPrevEl) gPrevEl.textContent = formatPreviewLabel(gogglesInput, gRes.uid);
    if (gWrapEl) gWrapEl.classList.toggle("has-clear", gogglesInput.length > 0);
    if (gInpEl) gInpEl.classList.toggle("is-masked-key", !revealGoggles);
    if (gClearBtn) gClearBtn.hidden = gogglesInput.length === 0;
    if (gRevealBtn) {
      gRevealBtn.innerHTML = revealGoggles ? icons.eyeOff(15) : icons.eye(15);
      const label = revealGoggles ? "Hide Goggles phrase or UID" : "Show Goggles phrase or UID";
      gRevealBtn.title = label;
      gRevealBtn.setAttribute("aria-label", label);
    }
    if (testOsdBtn) {
      testOsdBtn.disabled = !gRes.uid || testingOsd;
      const lbl = testOsdBtn.querySelector("span");
      if (lbl) lbl.textContent = testingOsd ? "Sending…" : "Test";
    }

    const rText = effectiveRadioText();
    const rRes = parseOrDeriveElrsUid(rText);
    if (rWrapEl) rWrapEl.classList.toggle("has-clear", rText.length > 0);
    if (rInpEl) {
      if (!separateRadio && rInpEl.value !== rText) {
        rInpEl.value = rText;
      }
      rInpEl.readOnly = !separateRadio;
      rInpEl.classList.toggle("is-synced-radio", !separateRadio);
      rInpEl.classList.toggle("is-masked-key", !revealRadio);
    }
    if (rPrevEl) rPrevEl.textContent = formatPreviewLabel(rText, rRes.uid);
    if (rClearBtn) rClearBtn.hidden = rText.length === 0;
    if (rRevealBtn) {
      rRevealBtn.innerHTML = revealRadio ? icons.eyeOff(15) : icons.eye(15);
      const label = revealRadio ? "Hide Radio TX phrase or UID" : "Show Radio TX phrase or UID";
      rRevealBtn.title = label;
      rRevealBtn.setAttribute("aria-label", label);
    }
    if (testVtxBtn) {
      testVtxBtn.disabled = !rRes.uid || testingVtx;
      const lbl = testVtxBtn.querySelector("span");
      if (lbl) lbl.textContent = testingVtx ? "Sending…" : "Test";
    }
  };

  const unlockRadioInput = (clearValue: boolean): void => {
    const rInpEl = backdrop.querySelector<HTMLInputElement>("[data-elrs-radio-input]");
    separateRadio = true;
    radioInput = clearValue ? "" : gogglesInput;
    if (rInpEl) {
      rInpEl.readOnly = false;
      rInpEl.value = radioInput;
      syncDomInputsAndPreviews();
      rInpEl.focus();
      if (!clearValue && radioInput.length > 0) {
        rInpEl.select();
      }
    } else {
      syncDomInputsAndPreviews();
    }
  };

  const doSave = async (): Promise<void> => {
    if (saving) return;
    const latest = opts.store.pilot(opts.slotIndex) ?? pilot;
    const nextGoggles = parseOrDeriveElrsUid(gogglesInput).uid;
    let nextRadio = !separateRadio ? "" : parseOrDeriveElrsUid(radioInput).uid;
    if (nextRadio && nextRadio === nextGoggles) {
      nextRadio = "";
    }
    const nextOverrides: ELRSBackpackOverrides = { ...overrides };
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
      cleanup();
    } catch (err) {
      saving = false;
      if (saveBtn) saveBtn.disabled = false;
      showToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const doTestOsd = async (): Promise<void> => {
    if (testingOsd) return;
    const gRes = parseOrDeriveElrsUid(gogglesInput);
    if (!gRes.uid) return;
    testingOsd = true;
    syncDomInputsAndPreviews();
    try {
      await opts.api.testELRSBackpackOSD({
        slotIndex: pilot.slotIndex,
        uid: gRes.uid,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      testingOsd = false;
      syncDomInputsAndPreviews();
    }
  };

  const doTestVtx = async (): Promise<void> => {
    if (testingVtx) return;
    const rRes = parseOrDeriveElrsUid(effectiveRadioText());
    if (!rRes.uid) return;
    testingVtx = true;
    syncDomInputsAndPreviews();
    try {
      await opts.api.testELRSBackpackVTX({
        slotIndex: pilot.slotIndex,
        uid: rRes.uid,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      testingVtx = false;
      syncDomInputsAndPreviews();
    }
  };

  backdrop.addEventListener("input", (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement)) return;
    if (t.hasAttribute("data-elrs-goggles-input")) {
      gogglesInput = t.value;
      syncDomInputsAndPreviews();
    } else if (t.hasAttribute("data-elrs-radio-input")) {
      separateRadio = true;
      radioInput = t.value;
      syncDomInputsAndPreviews();
    }
  });

  backdrop.addEventListener("focusout", (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || !t.hasAttribute("data-elrs-radio-input")) return;
    const related = (e as FocusEvent).relatedTarget as HTMLElement | null;
    if (related && (related.closest("[data-elrs-clear-radio]") || related.closest("[data-elrs-toggle-reveal-radio]"))) return;
    if (separateRadio) {
      const trimmedRadio = radioInput.trim();
      const trimmedGoggles = gogglesInput.trim();
      if ((trimmedRadio === "" && trimmedGoggles !== "") || (trimmedRadio !== "" && trimmedRadio === trimmedGoggles)) {
        separateRadio = false;
        radioInput = "";
        syncDomInputsAndPreviews();
      }
    }
  });

  backdrop.addEventListener("change", (e) => {
    const t = e.target;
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
    if (t.closest("[data-elrs-toggle-reveal-goggles]")) {
      revealGoggles = !revealGoggles;
      syncDomInputsAndPreviews();
      return;
    }
    if (t.closest("[data-elrs-toggle-reveal-radio]")) {
      revealRadio = !revealRadio;
      syncDomInputsAndPreviews();
      return;
    }
    if (t.closest("[data-elrs-clear-goggles]")) {
      gogglesInput = "";
      const gInp = backdrop.querySelector<HTMLInputElement>("[data-elrs-goggles-input]");
      if (gInp) {
        gInp.value = "";
        gInp.focus();
      }
      syncDomInputsAndPreviews();
      return;
    }
    if (t.closest("[data-elrs-clear-radio]")) {
      unlockRadioInput(true);
      return;
    }
    if (t.hasAttribute("data-elrs-radio-input") && !separateRadio) {
      unlockRadioInput(false);
      return;
    }
    const segBtn = t.closest<HTMLButtonElement>("[data-elrs-ov-seg]");
    if (segBtn && segBtn.dataset.elrsOvSeg) {
      const [rawKey, rawVal] = segBtn.dataset.elrsOvSeg.split(":");
      const key = rawKey as BoolOverrideKey;
      const nextVal = rawVal === "true";
      if (nextVal === globalCfg[key]) {
        delete overrides[key];
      } else {
        overrides[key] = nextVal;
      }
      renderModal();
      return;
    }
    if (t.closest("[data-elrs-save]")) {
      void doSave();
      return;
    }
    if (t.closest("[data-elrs-test-osd]")) {
      void doTestOsd();
      return;
    }
    if (t.closest("[data-elrs-test-vtx]")) {
      void doTestVtx();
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

export function openPushVtxModal(opts: OpenPushVtxModalOptions): void {
  if (activeElrsModalCleanup) {
    activeElrsModalCleanup();
  }

  let powerMode: ELRSVTXPowerMode =
    opts.store.elrsBackpack.vtxPowerMode === "25mw" ? "25mw" : "keep";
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
        const bandValid = s.channel >= 1 && s.channel <= 8 && s.band !== 5;
        if (hasUid && bandValid) readyCount++;

        let statusHtml = "";
        if (!hasUid) {
          statusHtml = `<button type="button" class="elrs-link-btn" data-push-edit-pilot="${s.slotIndex}">+ Set UID</button>`;
        } else if (!bandValid) {
          statusHtml = `<span class="note mono">${s.channel === 0 ? "Unassigned" : "IMD6 unsupported"}</span>`;
        } else if (tx && tx !== vrx) {
          statusHtml = `<button type="button" class="elrs-target-pill" data-push-edit-pilot="${s.slotIndex}" title="Goggles (${formatElrsUidColon(vrx)}) + Radio (${formatElrsUidColon(tx)})">Goggles + Radio</button>`;
        } else {
          statusHtml = `<button type="button" class="elrs-target-pill" data-push-edit-pilot="${s.slotIndex}" title="Bind UID ${formatElrsUidColon(vrx || tx)}">${esc(formatElrsUidColon(vrx || tx))}</button>`;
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
        ? `<div class="slaprf-modal-warn">Switch Timing Hardware to a SlapRF Hub to push VTX channels.</div>`
        : "";

    backdrop.innerHTML = `
      <div class="slaprf-modal card elrs-push-modal" role="document">
        <div class="slaprf-modal-head elrs-clean-head">
          <div class="slaprf-modal-title-row">
            <span class="slaprf-modal-icon">${icons.elrs(16)}</span>
            <h3>Push VTX Channels · ${esc(opts.titleLabel)}</h3>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-push-cancel aria-label="Close">
            ${icons.close(15)}
          </button>
        </div>
        <div class="slaprf-modal-body elrs-modal-body">
          ${hwWarn}
          <div class="elrs-push-pilot-list">${rowsHtml || `<div class="note">No pilots seated.</div>`}</div>
          <div class="elrs-setting-line">
            <span>VTX power</span>
            <div class="elrs-setting-select">
              <select class="input" data-push-power-mode>
                <option value="keep" ${powerMode !== "25mw" ? "selected" : ""}>Keep pilot power</option>
                <option value="25mw" ${powerMode === "25mw" ? "selected" : ""}>Set 25 mW</option>
              </select>
            </div>
          </div>
        </div>
        <div class="slaprf-modal-foot elrs-clean-foot">
          <div class="elrs-modal-foot-right">
            <button type="button" class="btn btn-ghost" data-push-cancel ${pushing ? "disabled" : ""}>Cancel</button>
            <button
              type="button"
              class="btn elrs-neutral-save"
              data-push-confirm
              ${readyCount === 0 || pushing ? "disabled" : ""}
            >
              <span>${pushing ? "Pushing…" : `Push ${readyCount} ${readyCount === 1 ? "Pilot" : "Pilots"}`}</span>
            </button>
          </div>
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
      powerMode = t.value === "25mw" ? "25mw" : "keep";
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
            const firstReason =
              res.pilots.find((p) => p.skipReason)?.skipReason || "No SlapRF Hub connected";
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
