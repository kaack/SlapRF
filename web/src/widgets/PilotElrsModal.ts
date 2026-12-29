import { scanCustomSelects } from "../core/custom_select";
import { formatElrsUidColon, parseOrDeriveElrsUid } from "../core/elrs_uid";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { formatBandChannelShort } from "../core/vtx_channels";
import { ApiClient } from "../services/api_client";
import { updateRadioLinkRoles } from "../services/radio_link_api";
import { AppStore } from "../state/store";
import {
  DEFAULT_ELRS_BACKPACK_CONFIG,
  ELRSBackpackOverrides,
  ELRSVTXPowerMode,
  isSlapRFMode,
  PilotSlot,
} from "../types/models";
import {
  isPilotEventDirector,
  resolvePilotLinkScope,
} from "../types/radio_link";
import { showToast } from "./Toast";

let activeElrsModalCleanup: (() => void) | null = null;

function hasConnectedElrsHub(store: AppStore): boolean {
  if (store.simulatorRunning) return true;
  if (!isSlapRFMode(store.timingHardwareMode)) return false;
  return store.detectedTimers.some((t) => t.online) || store.nodes.some((n) => n.online);
}

export interface OpenPilotElrsModalOptions {
  slotIndex: number;
  store: AppStore;
  api: ApiClient;
  directorContext?: {
    kind: "practice" | "race";
    id: string;
    name: string;
  };
  onClosed?: () => void;
}

type BoolOverrideKey = "enabled" | "showStart" | "showLaps" | "showResults";
type PilotLinkModalTab = "goggles" | "radio" | "roles";

interface RoleEventRow {
  key: string;
  kind: "race" | "practice";
  id: string;
  name: string;
  legacySlotIndex: number;
  legacyRadioUid: string;
}

export function openPilotElrsModal(opts: OpenPilotElrsModalOptions): void {
  if (activeElrsModalCleanup) {
    activeElrsModalCleanup();
  }

  const pilot = opts.store.pilot(opts.slotIndex);
  if (!pilot) {
    showToast(`Pilot #${opts.slotIndex} not found.`, "error");
    return;
  }

  const getGlobalCfg = () => opts.store.elrsBackpack ?? DEFAULT_ELRS_BACKPACK_CONFIG;
  const getLinkScope = () =>
    resolvePilotLinkScope(
      Boolean(getGlobalCfg().enabled),
      Boolean(opts.store.radioLink?.config?.enabled),
      Boolean(opts.store.radioLink?.config?.mobileEnabled)
    );
  const initScope = getLinkScope();

  let activeTab: PilotLinkModalTab =
    !initScope.showGoggles && initScope.showRadio ? "radio" : "goggles";
  const hasDistinctSavedUids = Boolean(
    pilot.elrsGogglesUid &&
      pilot.elrsRadioUid &&
      pilot.elrsGogglesUid.toUpperCase() !== pilot.elrsRadioUid.toUpperCase()
  );
  let separateGoggles = hasDistinctSavedUids;
  const initialPrimaryUid = pilot.elrsRadioUid || pilot.elrsGogglesUid || "";
  let primaryInput = initialPrimaryUid ? formatElrsUidColon(initialPrimaryUid) : "";
  let gogglesInput = pilot.elrsGogglesUid ? formatElrsUidColon(pilot.elrsGogglesUid) : "";
  let overrides: ELRSBackpackOverrides = { ...(pilot.elrsOverrides ?? {}) };
  let saving = false;
  let testingOsd = false;
  let testingVtx = false;
  let revealPrimary = false;
  let revealGoggles = false;
  const roleDrafts = new Map<string, boolean>();

  const buildOverridesSnapshot = (base: ELRSBackpackOverrides | undefined): ELRSBackpackOverrides => {
    const nextOverrides: ELRSBackpackOverrides = {
      ...(base ?? {}),
      enabled: overrides.enabled,
      osdRow: overrides.osdRow,
      showStart: overrides.showStart,
      showLaps: overrides.showLaps,
      showResults: overrides.showResults,
      vtxPowerMode: overrides.vtxPowerMode,
    };
    for (const k of Object.keys(nextOverrides) as Array<keyof ELRSBackpackOverrides>) {
      if (nextOverrides[k] === undefined) {
        delete nextOverrides[k];
      }
    }
    return nextOverrides;
  };

  const collectRoleEvents = (): RoleEventRow[] => {
    if (opts.directorContext) {
      const ctx = opts.directorContext;
      if (ctx.kind === "practice") {
        const s =
          opts.store.practiceState?.sessions?.find((x) => x.sessionId === ctx.id) ??
          opts.store.selectedPracticeSession;
        return [
          {
            key: `practice:${ctx.id}`,
            kind: "practice",
            id: ctx.id,
            name: ctx.name || s?.name || "Practice session",
            legacySlotIndex: s?.directorSlotIndex ?? 0,
            legacyRadioUid: s?.directorRadioUid ?? "",
          },
        ];
      }
      const r =
        opts.store.eventState?.races?.find((x) => x.raceId === ctx.id) ??
        (opts.store.raceState?.raceId === ctx.id ? opts.store.raceState : undefined);
      return [
        {
          key: `race:${ctx.id}`,
          kind: "race",
          id: ctx.id,
          name: ctx.name || r?.config?.eventName || "Race event",
          legacySlotIndex: r?.directorSlotIndex ?? 0,
          legacyRadioUid: r?.directorRadioUid ?? "",
        },
      ];
    }

    const out: RoleEventRow[] = [];
    const seenRaceIds = new Set<string>();
    for (const r of opts.store.races) {
      if (!r.raceId || seenRaceIds.has(r.raceId)) continue;
      seenRaceIds.add(r.raceId);
      out.push({
        key: `race:${r.raceId}`,
        kind: "race",
        id: r.raceId,
        name: r.config?.eventName || "Race event",
        legacySlotIndex: r.directorSlotIndex ?? 0,
        legacyRadioUid: r.directorRadioUid ?? "",
      });
    }
    const activeRace = opts.store.raceState;
    if (activeRace?.raceId && !seenRaceIds.has(activeRace.raceId)) {
      seenRaceIds.add(activeRace.raceId);
      out.push({
        key: `race:${activeRace.raceId}`,
        kind: "race",
        id: activeRace.raceId,
        name: activeRace.config?.eventName || "Race event",
        legacySlotIndex: activeRace.directorSlotIndex ?? 0,
        legacyRadioUid: activeRace.directorRadioUid ?? "",
      });
    }
    for (const p of opts.store.practiceSessions) {
      if (!p.sessionId) continue;
      out.push({
        key: `practice:${p.sessionId}`,
        kind: "practice",
        id: p.sessionId,
        name: p.name || "Practice session",
        legacySlotIndex: p.directorSlotIndex ?? 0,
        legacyRadioUid: p.directorRadioUid ?? "",
      });
    }
    return out;
  };

  const isStoredDirectorOnEvent = (ev: RoleEventRow): boolean => {
    const latest = opts.store.pilot(opts.slotIndex) ?? pilot;
    return isPilotEventDirector(
      opts.store.radioLink?.config?.eventDirectors,
      ev.kind,
      ev.id,
      pilot.slotIndex,
      ev.legacySlotIndex,
      ev.legacyRadioUid,
      latest.elrsRadioUid || latest.elrsGogglesUid
    );
  };

  const isDirectorOnEvent = (ev: RoleEventRow): boolean => {
    if (roleDrafts.has(ev.key)) {
      return Boolean(roleDrafts.get(ev.key));
    }
    return isStoredDirectorOnEvent(ev);
  };

  const backdrop = document.createElement("div");
  backdrop.className = "slaprf-modal-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", `${initScope.title} for ${pilot.callsign}`);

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
    const globalCfg = getGlobalCfg();
    const scope = getLinkScope();
    if (activeTab === "roles" && !scope.showRadio) {
      activeTab = "goggles";
    }
    backdrop.setAttribute("aria-label", `${scope.title} for ${pilot.callsign}`);
    const pRes = parseOrDeriveElrsUid(primaryInput);
    const gRes = separateGoggles ? parseOrDeriveElrsUid(gogglesInput) : pRes;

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

    const defaultPowerLabel = globalCfg.vtxPowerMode === "keep" ? "Keep power" : "25 mW";
    const showPrimaryClear = primaryInput.length > 0;
    const showGogglesClear = gogglesInput.length > 0;
    const primaryLabel = separateGoggles ? "Radio & Mobile UID" : "ExpressLRS binding phrase or UID";
    const primaryClearLabel = separateGoggles
      ? "Clear Radio & Mobile phrase or UID"
      : "Clear ExpressLRS binding phrase or UID";
    const primaryRevealLabel = revealPrimary
      ? separateGoggles
        ? "Hide Radio & Mobile phrase or UID"
        : "Hide ExpressLRS binding phrase or UID"
      : separateGoggles
        ? "Show Radio & Mobile phrase or UID"
        : "Show ExpressLRS binding phrase or UID";

    const hubConnected = hasConnectedElrsHub(opts.store);
    const osdTestTitle = !scope.showGoggles
      ? "Enable Goggles Link in Settings to test OSD"
      : !hubConnected
        ? "Connect a SlapRF timer before testing"
        : "Send a test lap banner to these goggles";
    const vtxTestTitle = !scope.showRadio
      ? "Enable Radio Link in Settings to test VTX push"
      : !hubConnected
        ? "Connect a SlapRF timer before testing"
        : "Push a test VTX channel command to this Radio TX Backpack";

    const primaryFieldHtml = `
      <div class="field" data-elrs-primary-field>
        <div class="elrs-field-head">
          <span>${esc(primaryLabel)}</span>
          <span class="elrs-uid-inline mono" data-elrs-primary-preview>${esc(formatPreviewLabel(primaryInput, pRes.uid))}</span>
        </div>
        <div class="elrs-input-row">
          <div class="elrs-input-wrap ai-key-pass-wrap ${showPrimaryClear ? "has-clear" : ""}" data-elrs-primary-wrap>
            <input
              type="text"
              class="input flasher-pass-input mono ${revealPrimary ? "" : "is-masked-key"}"
              data-elrs-primary-input
              placeholder="Binding phrase or UID"
              value="${esc(primaryInput)}"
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
                data-elrs-clear-primary
                title="${esc(primaryClearLabel)}"
                aria-label="${esc(primaryClearLabel)}"
                ${showPrimaryClear ? "" : "hidden"}
              >${icons.close(14)}</button>
              <button
                type="button"
                class="ai-key-inline-btn"
                data-elrs-toggle-reveal-primary
                title="${esc(primaryRevealLabel)}"
                aria-label="${esc(primaryRevealLabel)}"
              >${revealPrimary ? icons.eyeOff(15) : icons.eye(15)}</button>
            </div>
          </div>
        </div>
      </div>
      <div class="elrs-setting-line" data-elrs-sep-goggles-line>
        <span>Separate Goggles UID</span>
        <div class="scope-tune-seg elrs-seg" role="radiogroup" aria-label="Separate Goggles UID">
          <button
            type="button"
            role="radio"
            aria-checked="${!separateGoggles}"
            class="scope-tune-seg-btn ${!separateGoggles ? "is-active" : ""}"
            data-elrs-sep-goggles="false"
          >Off</button>
          <button
            type="button"
            role="radio"
            aria-checked="${separateGoggles}"
            class="scope-tune-seg-btn ${separateGoggles ? "is-active" : ""}"
            data-elrs-sep-goggles="true"
          >On</button>
        </div>
      </div>`;

    const tabsHtml = `
      <div class="segmented elrs-modal-tabs" role="tablist" aria-label="SlapRF Link sections">
        <button
          type="button"
          role="tab"
          aria-selected="${activeTab === "goggles" ? "true" : "false"}"
          class="${activeTab === "goggles" ? "is-active" : ""}"
          data-elrs-tab="goggles"
        >Goggles</button>
        <button
          type="button"
          role="tab"
          aria-selected="${activeTab === "radio" ? "true" : "false"}"
          class="${activeTab === "radio" ? "is-active" : ""}"
          data-elrs-tab="radio"
        >Radio</button>
        ${
          scope.showRadio
            ? `<button
                type="button"
                role="tab"
                aria-selected="${activeTab === "roles" ? "true" : "false"}"
                class="${activeTab === "roles" ? "is-active" : ""}"
                data-elrs-tab="roles"
              >Roles</button>`
            : ""
        }
      </div>`;

    let tabBodyHtml = "";
    if (activeTab === "goggles") {
      const separateGogglesFieldHtml = separateGoggles
        ? `
        <div class="field">
          <div class="elrs-field-head">
            <span>Goggles UID</span>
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
              ${!scope.showGoggles || !gRes.uid || testingOsd || !hubConnected ? "disabled" : ""}
              title="${esc(osdTestTitle)}"
            >
              <span>${testingOsd ? "Sending…" : "Test"}</span>
            </button>
          </div>
        </div>`
        : "";

      const unifiedOsdTestLineHtml = !separateGoggles
        ? `
              <div class="elrs-setting-line">
                <span>Test OSD banner</span>
                <button
                  type="button"
                  class="btn btn-sm"
                  data-elrs-test-osd
                  ${!scope.showGoggles || !gRes.uid || testingOsd || !hubConnected ? "disabled" : ""}
                  title="${esc(osdTestTitle)}"
                >
                  <span>${testingOsd ? "Sending…" : "Test"}</span>
                </button>
              </div>`
        : "";

      const gogglesOverridesHtml = scope.showGoggles
        ? `
          <div class="elrs-overrides-grid" data-elrs-pilot-overrides>
            <div class="elrs-setting-line">
              <span>Goggles Link</span>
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
              ${unifiedOsdTestLineHtml}
            </div>
          </div>`
        : `<p class="elrs-tab-disabled-note">Enable Goggles Link in Settings to configure HDZero OSD callouts.</p>`;

      tabBodyHtml = `${separateGogglesFieldHtml}${gogglesOverridesHtml}`;
    } else if (activeTab === "radio") {
      tabBodyHtml = scope.showRadio
        ? `
          <div class="elrs-overrides-grid" data-elrs-pilot-overrides>
            <div class="elrs-setting-line" data-elrs-vtx-power-line>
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
              <span>Test VTX push</span>
              <button
                type="button"
                class="btn btn-sm"
                data-elrs-test-vtx
                ${!scope.showRadio || !pRes.uid || testingVtx || !hubConnected ? "disabled" : ""}
                title="${esc(vtxTestTitle)}"
              >
                <span>${testingVtx ? "Sending…" : "Test"}</span>
              </button>
            </div>
          </div>`
        : `<p class="elrs-tab-disabled-note">Enable Radio Link in Settings to configure VTX channel pushes and handset options.</p>`;
    } else {
      const roleEvents = collectRoleEvents();
      if (roleEvents.length === 0) {
        tabBodyHtml = `<div class="empty" data-elrs-roles-panel>No races or practice sessions created yet.</div>`;
      } else if (opts.directorContext) {
        const ev = roleEvents[0];
        const isDir = isDirectorOnEvent(ev);
        tabBodyHtml = `
          <div class="elrs-overrides-grid" data-elrs-roles-panel>
            <div class="elrs-setting-line elrs-role-event-row" data-elrs-director-line data-elrs-role-event="${esc(ev.key)}">
              <div class="elrs-role-event-meta">
                <span class="elrs-role-event-name">Director</span>
                <span class="elrs-role-event-sub">${esc(ev.name)}</span>
              </div>
              <div class="scope-tune-seg elrs-seg" role="radiogroup" aria-label="Director role">
                <button type="button" role="radio" aria-checked="${!isDir}" class="scope-tune-seg-btn ${!isDir ? "is-active" : ""}" data-elrs-dir-seg="false" data-elrs-event-dir="${esc(ev.key)}:false">Off</button>
                <button type="button" role="radio" aria-checked="${isDir}" class="scope-tune-seg-btn ${isDir ? "is-active" : ""}" data-elrs-dir-seg="true" data-elrs-event-dir="${esc(ev.key)}:true">On</button>
              </div>
            </div>
          </div>`;
      } else {
        tabBodyHtml = `
          <div class="elrs-overrides-grid" data-elrs-roles-panel>
            ${roleEvents
              .map((ev) => {
                const isDir = isDirectorOnEvent(ev);
                return `
                  <div class="elrs-setting-line elrs-role-event-row" data-elrs-role-event="${esc(ev.key)}">
                    <div class="elrs-role-event-title">
                      <span class="elrs-role-event-name">${esc(ev.name)}</span>
                      <span class="badge">${ev.kind === "race" ? "Race" : "Practice"}</span>
                    </div>
                    <div class="scope-tune-seg elrs-seg" role="radiogroup" aria-label="Director for ${esc(ev.name)}">
                      <button type="button" role="radio" aria-checked="${!isDir}" class="scope-tune-seg-btn ${!isDir ? "is-active" : ""}" data-elrs-event-dir="${esc(ev.key)}:false">Off</button>
                      <button type="button" role="radio" aria-checked="${isDir}" class="scope-tune-seg-btn ${isDir ? "is-active" : ""}" data-elrs-event-dir="${esc(ev.key)}:true">On</button>
                    </div>
                  </div>`;
              })
              .join("")}
          </div>`;
      }
    }

    backdrop.innerHTML = `
      <div class="slaprf-modal card elrs-pilot-modal" role="document">
        <div class="slaprf-modal-head elrs-clean-head">
          <div class="slaprf-modal-title-row">
            <span class="dot" style="--c:${esc(pilot.color)}"></span>
            <h3>${esc(pilot.callsign)} · ${esc(scope.title)}</h3>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-elrs-close data-elrs-cancel aria-label="Close" ${saving ? "disabled" : ""}>
            ${icons.close(15)}
          </button>
        </div>
        <div class="slaprf-modal-body elrs-modal-body">
          ${primaryFieldHtml}
          ${tabsHtml}
          ${tabBodyHtml}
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

  const unsubStore = opts.store.subscribe(["status", "config", "sim", "race", "practice"], () => {
    syncDomInputsAndPreviews();
  });

  const cleanup = (): void => {
    unsubStore();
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

  const doSave = async (): Promise<void> => {
    if (saving) return;
    const scope = getLinkScope();
    const latest = opts.store.pilot(opts.slotIndex) ?? pilot;
    const nextPrimary = parseOrDeriveElrsUid(primaryInput).uid;
    const nextGoggles = separateGoggles ? parseOrDeriveElrsUid(gogglesInput).uid : nextPrimary;
    const nextRadio = nextPrimary;
    const nextOverrides = buildOverridesSnapshot(latest.elrsOverrides);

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

      if (scope.showRadio && roleDrafts.size > 0) {
        const allEvents = collectRoleEvents();
        const curMap: Record<string, number[]> = {};
        for (const [k, arr] of Object.entries(opts.store.radioLink?.config?.eventDirectors ?? {})) {
          curMap[k] = [...arr];
        }
        const changedEvents: Array<{ ev: RoleEventRow; firstSlot: number }> = [];
        for (const [evKey, nextEnabled] of roleDrafts.entries()) {
          const ev = allEvents.find((x) => x.key === evKey);
          if (!ev || isStoredDirectorOnEvent(ev) === nextEnabled) continue;
          const slotsSet = new Set<number>(curMap[evKey] ?? []);
          if (ev.legacySlotIndex > 0 && !(evKey in (opts.store.radioLink?.config?.eventDirectors ?? {}))) {
            slotsSet.add(ev.legacySlotIndex);
          }
          if (nextEnabled) {
            slotsSet.add(pilot.slotIndex);
          } else {
            slotsSet.delete(pilot.slotIndex);
          }
          const nextSlots = Array.from(slotsSet).sort((a, b) => a - b);
          if (nextSlots.length > 0) {
            curMap[evKey] = nextSlots;
          } else {
            delete curMap[evKey];
          }
          changedEvents.push({ ev, firstSlot: nextSlots[0] ?? 0 });
        }
        if (changedEvents.length > 0) {
          await updateRadioLinkRoles(opts.api, opts.store, {
            globalDirectorSlots: [],
            eventDirectors: curMap,
          });
          for (const item of changedEvents) {
            await opts.api.setSessionDirector(item.ev.kind, item.ev.id, item.firstSlot);
          }
        }
      }
      cleanup();
    } catch (err) {
      saving = false;
      if (saveBtn) saveBtn.disabled = false;
      showToast(err instanceof Error ? err.message : String(err), "error");
    }
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      if (saving) return;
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
    const pWrapEl = backdrop.querySelector<HTMLElement>("[data-elrs-primary-wrap]");
    const pInpEl = backdrop.querySelector<HTMLInputElement>("[data-elrs-primary-input]");
    const pPrevEl = backdrop.querySelector<HTMLElement>("[data-elrs-primary-preview]");
    const pClearBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-clear-primary]");
    const pRevealBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-toggle-reveal-primary]");

    const gWrapEl = backdrop.querySelector<HTMLElement>("[data-elrs-goggles-wrap]");
    const gInpEl = backdrop.querySelector<HTMLInputElement>("[data-elrs-goggles-input]");
    const gPrevEl = backdrop.querySelector<HTMLElement>("[data-elrs-goggles-preview]");
    const gClearBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-clear-goggles]");
    const gRevealBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-toggle-reveal-goggles]");
    const testOsdBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-test-osd]");
    const testVtxBtn = backdrop.querySelector<HTMLButtonElement>("[data-elrs-test-vtx]");

    const pRes = parseOrDeriveElrsUid(primaryInput);
    if (pPrevEl) pPrevEl.textContent = formatPreviewLabel(primaryInput, pRes.uid);
    if (pWrapEl) pWrapEl.classList.toggle("has-clear", primaryInput.length > 0);
    if (pInpEl) pInpEl.classList.toggle("is-masked-key", !revealPrimary);
    if (pClearBtn) pClearBtn.hidden = primaryInput.length === 0;
    if (pRevealBtn) {
      pRevealBtn.innerHTML = revealPrimary ? icons.eyeOff(15) : icons.eye(15);
      const label = revealPrimary
        ? separateGoggles
          ? "Hide Radio & Mobile phrase or UID"
          : "Hide ExpressLRS binding phrase or UID"
        : separateGoggles
          ? "Show Radio & Mobile phrase or UID"
          : "Show ExpressLRS binding phrase or UID";
      pRevealBtn.title = label;
      pRevealBtn.setAttribute("aria-label", label);
    }

    const gRes = separateGoggles ? parseOrDeriveElrsUid(gogglesInput) : pRes;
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
    const scope = getLinkScope();
    const hubConnected = hasConnectedElrsHub(opts.store);
    if (testOsdBtn) {
      testOsdBtn.disabled = !scope.showGoggles || !gRes.uid || testingOsd || !hubConnected;
      testOsdBtn.title = !scope.showGoggles
        ? "Enable Goggles Link in Settings to test OSD"
        : !hubConnected
          ? "Connect a SlapRF timer before testing"
          : "Send a test lap banner to these goggles";
      const lbl = testOsdBtn.querySelector("span");
      if (lbl) lbl.textContent = testingOsd ? "Sending…" : "Test";
    }
    if (testVtxBtn) {
      testVtxBtn.disabled = !scope.showRadio || !pRes.uid || testingVtx || !hubConnected;
      testVtxBtn.title = !scope.showRadio
        ? "Enable Radio Link in Settings to test VTX push"
        : !hubConnected
          ? "Connect a SlapRF timer before testing"
          : "Push a test VTX channel command to this Radio TX Backpack";
      const lbl = testVtxBtn.querySelector("span");
      if (lbl) lbl.textContent = testingVtx ? "Sending…" : "Test";
    }
  };

  const doTestOsd = async (): Promise<void> => {
    if (testingOsd) return;
    const gRes = separateGoggles
      ? parseOrDeriveElrsUid(gogglesInput)
      : parseOrDeriveElrsUid(primaryInput);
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
    const rRes = parseOrDeriveElrsUid(primaryInput);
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
    if (t.hasAttribute("data-elrs-primary-input")) {
      primaryInput = t.value;
      syncDomInputsAndPreviews();
    } else if (t.hasAttribute("data-elrs-goggles-input")) {
      gogglesInput = t.value;
      syncDomInputsAndPreviews();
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
    if ((t === backdrop || t.closest("[data-elrs-cancel]")) && !saving) {
      cleanup();
      return;
    }
    const tabBtn = t.closest<HTMLButtonElement>("[data-elrs-tab]");
    if (tabBtn && tabBtn.dataset.elrsTab) {
      const nextTab = tabBtn.dataset.elrsTab as PilotLinkModalTab;
      if (nextTab !== activeTab) {
        activeTab = nextTab;
        renderModal();
      }
      return;
    }
    const sepBtn = t.closest<HTMLButtonElement>("[data-elrs-sep-goggles]");
    if (sepBtn && sepBtn.dataset.elrsSepGoggles) {
      const nextSep = sepBtn.dataset.elrsSepGoggles === "true";
      if (nextSep !== separateGoggles) {
        separateGoggles = nextSep;
        if (separateGoggles && activeTab !== "goggles") {
          activeTab = "goggles";
        }
        renderModal();
      }
      return;
    }
    if (t.closest("[data-elrs-toggle-reveal-primary]")) {
      revealPrimary = !revealPrimary;
      syncDomInputsAndPreviews();
      return;
    }
    if (t.closest("[data-elrs-toggle-reveal-goggles]")) {
      revealGoggles = !revealGoggles;
      syncDomInputsAndPreviews();
      return;
    }
    if (t.closest("[data-elrs-clear-primary]")) {
      primaryInput = "";
      const pInp = backdrop.querySelector<HTMLInputElement>("[data-elrs-primary-input]");
      if (pInp) {
        pInp.value = "";
        pInp.focus();
      }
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
    const segBtn = t.closest<HTMLButtonElement>("[data-elrs-ov-seg]");
    if (segBtn && segBtn.dataset.elrsOvSeg) {
      const globalCfg = getGlobalCfg();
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
    const evDirBtn = t.closest<HTMLButtonElement>("[data-elrs-event-dir]");
    if (evDirBtn && evDirBtn.dataset.elrsEventDir) {
      const raw = evDirBtn.dataset.elrsEventDir;
      const sep = raw.lastIndexOf(":");
      if (sep > 0) {
        const evKey = raw.slice(0, sep);
        const nextVal = raw.slice(sep + 1) === "true";
        roleDrafts.set(evKey, nextVal);
        renderModal();
      }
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
  const firstInput =
    backdrop.querySelector<HTMLInputElement>("[data-elrs-primary-input]") ??
    backdrop.querySelector<HTMLInputElement>("[data-elrs-goggles-input]");
  firstInput?.focus();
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

  let pushing = false;
  const draftBySlot = new Map<number, string>();
  const dirtySlots = new Set<number>();
  const revealedSlots = new Set<number>();

  for (const s of opts.seats) {
    const gp = opts.store.pilot(s.slotIndex);
    const saved = gp?.elrsRadioUid || gp?.elrsGogglesUid || "";
    draftBySlot.set(s.slotIndex, saved ? formatElrsUidColon(saved) : "");
  }

  const backdrop = document.createElement("div");
  backdrop.className = "slaprf-modal-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", `Push VTX Channels · ${opts.titleLabel}`);

  const effectiveSlotUid = (slotIndex: number): string => {
    const draft = draftBySlot.get(slotIndex) ?? "";
    return parseOrDeriveElrsUid(draft).uid;
  };

  const computeReadyCount = (): number => {
    let count = 0;
    for (const s of opts.seats) {
      const bandValid = s.channel >= 1 && s.channel <= 8 && s.band !== 5;
      if (!bandValid) continue;
      if (effectiveSlotUid(s.slotIndex)) count++;
    }
    return count;
  };

  const syncPushButtonState = (): void => {
    const btn = backdrop.querySelector<HTMLButtonElement>("[data-push-confirm]");
    if (!btn) return;
    const readyCount = computeReadyCount();
    const hubConnected = hasConnectedElrsHub(opts.store);
    btn.disabled = readyCount === 0 || pushing || !hubConnected;
    btn.title = !hubConnected ? "Connect a SlapRF timer before pushing VTX channels" : "";
    const lbl = btn.querySelector("span");
    if (lbl) lbl.textContent = pushing ? "Pushing…" : "Push All";
  };

  const renderContent = (): void => {
    const rowsHtml = opts.seats
      .map((s) => {
        const chLabel = s.channel > 0 ? formatBandChannelShort(s.band, s.channel) : "No ch";
        const bandValid = s.channel >= 1 && s.channel <= 8 && s.band !== 5;

        let statusHtml = "";
        if (!bandValid) {
          statusHtml = `<span class="note mono">${s.channel === 0 ? "Unassigned" : "IMD6 unsupported"}</span>`;
        } else {
          const draftVal = draftBySlot.get(s.slotIndex) ?? "";
          const isRevealed = revealedSlots.has(s.slotIndex);
          const hasClear = draftVal.length > 0;
          statusHtml = `
            <div class="elrs-push-inline-editor" data-push-editor-slot="${s.slotIndex}">
              <div class="elrs-input-wrap ai-key-pass-wrap ${hasClear ? "has-clear" : ""}" data-push-pass-wrap="${s.slotIndex}">
                <input
                  type="text"
                  class="input flasher-pass-input mono ${isRevealed ? "" : "is-masked-key"}"
                  data-push-uid-input="${s.slotIndex}"
                  placeholder="Radio phrase or UID"
                  value="${esc(draftVal)}"
                  autocomplete="off"
                  autocorrect="off"
                  autocapitalize="off"
                  spellcheck="false"
                  data-lpignore="true"
                  data-1p-ignore="true"
                  data-bwignore="true"
                  data-form-type="other"
                  ${pushing ? "disabled" : ""}
                />
                <div class="ai-key-inline-actions">
                  <button
                    type="button"
                    class="ai-key-inline-btn ai-key-clear-btn"
                    data-push-clear-uid="${s.slotIndex}"
                    title="Clear Radio TX phrase or UID"
                    aria-label="Clear Radio TX phrase or UID"
                    ${hasClear ? "" : "hidden"}
                    ${pushing ? "disabled" : ""}
                  >${icons.close(14)}</button>
                  <button
                    type="button"
                    class="ai-key-inline-btn"
                    data-push-reveal-uid="${s.slotIndex}"
                    title="${isRevealed ? "Hide Radio TX phrase or UID" : "Show Radio TX phrase or UID"}"
                    aria-label="${isRevealed ? "Hide Radio TX phrase or UID" : "Show Radio TX phrase or UID"}"
                    ${pushing ? "disabled" : ""}
                  >${isRevealed ? icons.eyeOff(15) : icons.eye(15)}</button>
                </div>
              </div>
            </div>`;
        }

        return `
          <div class="elrs-push-pilot-row ${bandValid ? "has-inline-input" : ""}">
            <div class="elrs-push-pilot-main">
              <span class="dot" style="--c:${esc(s.color)}"></span>
              <strong>${esc(s.callsign)}</strong>
              <span class="badge mono">${esc(chLabel)}</span>
            </div>
            <div class="elrs-push-pilot-target">${statusHtml}</div>
          </div>`;
      })
      .join("");

    const readyCount = computeReadyCount();
    const hwWarn =
      !opts.store.simulatorRunning && !isSlapRFMode(opts.store.timingHardwareMode)
        ? `<div class="slaprf-modal-warn">Switch Timing Hardware to a SlapRF Hub to push VTX channels.</div>`
        : "";

    backdrop.innerHTML = `
      <div class="slaprf-modal card elrs-push-modal" role="document">
        <div class="slaprf-modal-head elrs-clean-head">
          <div class="slaprf-modal-title-row">
            <span class="slaprf-modal-icon">${icons.elrs(16)}</span>
            <h3>Push VTX Channels</h3>
          </div>
          <button type="button" class="btn btn-ghost btn-xs" data-push-cancel aria-label="Close">
            ${icons.close(15)}
          </button>
        </div>
        <div class="slaprf-modal-body elrs-modal-body">
          ${hwWarn}
          <div class="elrs-push-pilot-list">${rowsHtml || `<div class="note">No pilots seated.</div>`}</div>
        </div>
        <div class="slaprf-modal-foot elrs-clean-foot">
          <div class="elrs-modal-foot-right">
            <button type="button" class="btn btn-ghost" data-push-cancel ${pushing ? "disabled" : ""}>Cancel</button>
            <button
              type="button"
              class="btn elrs-neutral-save"
              data-push-confirm
              ${readyCount === 0 || pushing || !hasConnectedElrsHub(opts.store) ? "disabled" : ""}
              ${!hasConnectedElrsHub(opts.store) ? 'title="Connect a SlapRF timer before pushing VTX channels"' : ""}
            >
              <span>${pushing ? "Pushing…" : "Push All"}</span>
            </button>
          </div>
        </div>
      </div>`;
  };

  renderContent();

  const unsubStore = opts.store.subscribe(["status", "config", "sim"], () => {
    syncPushButtonState();
  });

  const cleanup = (): void => {
    unsubStore();
    window.removeEventListener("keydown", onKeyDown, true);
    if (backdrop.parentNode) {
      backdrop.parentNode.removeChild(backdrop);
    }
    if (activeElrsModalCleanup === cleanup) {
      activeElrsModalCleanup = null;
    }
  };
  activeElrsModalCleanup = cleanup;

  const persistSingleSlotDraft = async (slotIndex: number): Promise<void> => {
    const latest = opts.store.pilot(slotIndex);
    if (!latest) return;
    const raw = draftBySlot.get(slotIndex) ?? "";
    const nextUid = parseOrDeriveElrsUid(raw).uid;
    const hadDistinctGoggles = Boolean(
      latest.elrsGogglesUid &&
        latest.elrsRadioUid &&
        latest.elrsGogglesUid.toUpperCase() !== latest.elrsRadioUid.toUpperCase()
    );
    const nextGoggles = hadDistinctGoggles ? (latest.elrsGogglesUid ?? "") : nextUid;
    const nextRadio = nextUid;
    await opts.api.updatePilotSlot({
      ...latest,
      elrsGogglesUid: nextGoggles,
      elrsRadioUid: nextRadio,
    });
    dirtySlots.delete(slotIndex);
    const saved = nextRadio || nextGoggles;
    draftBySlot.set(slotIndex, saved ? formatElrsUidColon(saved) : "");
  };

  const persistAllDirtyDrafts = async (): Promise<void> => {
    const slots = Array.from(dirtySlots);
    for (const slot of slots) {
      await persistSingleSlotDraft(slot);
    }
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      cleanup();
    } else if (e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.hasAttribute("data-push-uid-input")) {
      e.preventDefault();
      const slot = Number(e.target.dataset.pushUidInput);
      if (slot > 0 && dirtySlots.has(slot)) {
        void persistSingleSlotDraft(slot)
          .then(() => {
            if (backdrop.parentNode) {
              const inp = backdrop.querySelector<HTMLInputElement>(`[data-push-uid-input="${slot}"]`);
              const nextVal = draftBySlot.get(slot) ?? "";
              if (inp) inp.value = nextVal;
            }
          })
          .catch((err) => {
            showToast(err instanceof Error ? err.message : String(err), "error");
          });
      }
    }
  };
  window.addEventListener("keydown", onKeyDown, true);

  backdrop.addEventListener("input", (e) => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || !t.hasAttribute("data-push-uid-input")) return;
    const slot = Number(t.dataset.pushUidInput);
    if (slot <= 0) return;
    draftBySlot.set(slot, t.value);
    dirtySlots.add(slot);
    const wrap = backdrop.querySelector<HTMLElement>(`[data-push-pass-wrap="${slot}"]`);
    const clrBtn = backdrop.querySelector<HTMLButtonElement>(`[data-push-clear-uid="${slot}"]`);
    if (wrap) wrap.classList.toggle("has-clear", t.value.length > 0);
    if (clrBtn) clrBtn.hidden = t.value.length === 0;
    syncPushButtonState();
  });

  backdrop.addEventListener("click", (e) => {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    if (t === backdrop || t.closest("[data-push-cancel]")) {
      cleanup();
      return;
    }
    const clrBtn = t.closest<HTMLButtonElement>("[data-push-clear-uid]");
    if (clrBtn) {
      const slot = Number(clrBtn.dataset.pushClearUid);
      if (slot > 0) {
        draftBySlot.set(slot, "");
        dirtySlots.add(slot);
        const inp = backdrop.querySelector<HTMLInputElement>(`[data-push-uid-input="${slot}"]`);
        const wrap = backdrop.querySelector<HTMLElement>(`[data-push-pass-wrap="${slot}"]`);
        if (inp) {
          inp.value = "";
          inp.focus();
        }
        if (wrap) wrap.classList.remove("has-clear");
        clrBtn.hidden = true;
        syncPushButtonState();
      }
      return;
    }
    const revBtn = t.closest<HTMLButtonElement>("[data-push-reveal-uid]");
    if (revBtn) {
      const slot = Number(revBtn.dataset.pushRevealUid);
      if (slot > 0) {
        const nextRev = !revealedSlots.has(slot);
        if (nextRev) revealedSlots.add(slot);
        else revealedSlots.delete(slot);
        const inp = backdrop.querySelector<HTMLInputElement>(`[data-push-uid-input="${slot}"]`);
        if (inp) inp.classList.toggle("is-masked-key", !nextRev);
        revBtn.innerHTML = nextRev ? icons.eyeOff(15) : icons.eye(15);
        const label = nextRev ? "Hide Radio TX phrase or UID" : "Show Radio TX phrase or UID";
        revBtn.title = label;
        revBtn.setAttribute("aria-label", label);
      }
      return;
    }
    if (t.closest("[data-push-confirm]")) {
      if (pushing) return;
      pushing = true;
      syncPushButtonState();
      void (async () => {
        try {
          if (dirtySlots.size > 0) {
            await persistAllDirtyDrafts();
          }
          const res = await opts.api.pushELRSBackpackVTX({
            scope: opts.scope,
            heatId: opts.heatId,
          });
          if (!res.hubConnected || res.pushedCount === 0) {
            const firstReason =
              res.pilots.find((p) => p.skipReason)?.skipReason || "No SlapRF Hub connected";
            showToast(`Could not push VTX channels: ${firstReason}`, "warn");
          } else {
            cleanup();
          }
        } catch (err) {
          showToast(err instanceof Error ? err.message : String(err), "error");
        } finally {
          pushing = false;
          if (backdrop.parentNode) renderContent();
        }
      })();
    }
  });

  document.body.appendChild(backdrop);
}
