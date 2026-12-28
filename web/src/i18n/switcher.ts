import { openCustomSelect } from "../core/custom_select";
import { icons } from "../core/icons";
import {
  detectBrowserLocale,
  escapeHtml,
  getActiveLocale,
  getLocaleMeta,
  getLocalePreference,
  LocalePreference,
  setLocale,
  SUPPORTED_LOCALES,
  th,
} from "./index";
import { renderLocaleFlagSvg } from "./locales";

export function renderLocaleSelectOptionsHtml(mode: "compact" | "full" = "compact"): string {
  const pref = getLocalePreference();
  const detectedMeta = getLocaleMeta(detectBrowserLocale());
  const autoLabel =
    mode === "full"
      ? th("setup.language.auto_option", { lang: detectedMeta.nativeName })
      : th("common.auto_with_detected", { lang: detectedMeta.shortCode });

  const opts: string[] = [
    `<option value="auto" data-flag="${escapeHtml(detectedMeta.countryCode)}" ${pref === "auto" ? "selected" : ""}>${autoLabel}</option>`,
  ];
  for (const loc of SUPPORTED_LOCALES) {
    const sel = pref === loc.code ? "selected" : "";
    const label =
      mode === "full" && loc.nativeName !== loc.englishName
        ? `${escapeHtml(loc.nativeName)} (${escapeHtml(loc.englishName)})`
        : escapeHtml(loc.nativeName);
    opts.push(
      `<option value="${escapeHtml(loc.code)}" data-flag="${escapeHtml(loc.countryCode)}" ${sel}>${label}</option>`
    );
  }
  return opts.join("");
}

/**
 * Renders a compact 2-slot `[ 🌐 | Flag ]` capsule matching the exact width (64px) and height (30px)
 * of `.sidebar-theme-toggler` so the Language and Theme rows align seamlessly.
 */
export function renderCompactLanguagePillHtml(testId: string): string {
  const activeCode = getActiveLocale();
  const activeMeta = getLocaleMeta(activeCode);
  const titleText = `${th("common.change_language")} (${escapeHtml(activeMeta.nativeName)})`;
  return `<div class="sidebar-lang-pill-wrap">
    <button
      type="button"
      class="sidebar-lang-pill"
      data-open-locale-pill="1"
      data-testid="${escapeHtml(testId)}-btn"
      title="${titleText}"
      aria-label="${titleText}"
      aria-haspopup="listbox"
      aria-expanded="false"
    >
      <span class="sidebar-lang-slot sidebar-lang-pill-icon" aria-hidden="true">${icons.globe(15)}</span>
      <span class="sidebar-lang-slot sidebar-lang-pill-flag is-active" data-locale-flag aria-hidden="true">${renderLocaleFlagSvg(activeCode)}</span>
    </button>
    <select
      class="sidebar-lang-select is-custom-upgraded"
      data-locale-select="compact"
      data-testid="${escapeHtml(testId)}"
      tabindex="-1"
      aria-hidden="true"
      aria-label="${th("common.change_language")}"
    >
      ${renderLocaleSelectOptionsHtml("compact")}
    </select>
  </div>`;
}

export function syncLocaleSelectsInRoot(root: ParentNode): void {
  const pref = getLocalePreference();
  const activeCode = getActiveLocale();
  const activeMeta = getLocaleMeta(activeCode);
  const flagSvg = renderLocaleFlagSvg(activeCode);
  const titleText = `${th("common.change_language")} (${activeMeta.nativeName})`;

  root.querySelectorAll<HTMLSelectElement>("select[data-locale-select]").forEach((sel) => {
    const mode = sel.dataset.localeSelect === "full" ? "full" : "compact";
    const nextHtml = renderLocaleSelectOptionsHtml(mode);
    if (sel.innerHTML !== nextHtml) {
      sel.innerHTML = nextHtml;
    }
    if (sel.value !== pref) {
      sel.value = pref;
    }
  });

  root.querySelectorAll<HTMLElement>("[data-open-locale-pill]").forEach((btn) => {
    btn.setAttribute("title", titleText);
    btn.setAttribute("aria-label", titleText);
    const flagSlot = btn.querySelector<HTMLElement>("[data-locale-flag]");
    if (flagSlot) {
      flagSlot.innerHTML = flagSvg;
    }
  });
}

export function handleLocalePillClick(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const btn = target.closest<HTMLButtonElement>("[data-open-locale-pill]");
  if (!btn) return false;
  const wrap = btn.closest<HTMLElement>(".sidebar-lang-pill-wrap");
  const sel = wrap?.querySelector<HTMLSelectElement>("select[data-locale-select]");
  if (!sel) return false;
  openCustomSelect(sel, btn);
  return true;
}

export function handleLocaleSelectChange(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLSelectElement) || !target.hasAttribute("data-locale-select")) {
    return false;
  }
  const val = (target.value || "auto") as LocalePreference;
  void setLocale(val);
  return true;
}
