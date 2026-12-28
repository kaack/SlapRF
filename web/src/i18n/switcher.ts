import { icons } from "../core/icons";
import {
  detectBrowserLocale,
  escapeHtml,
  getLocaleMeta,
  getLocalePreference,
  LocalePreference,
  setLocale,
  SUPPORTED_LOCALES,
  th,
} from "./index";

export function renderLocaleSelectOptionsHtml(mode: "compact" | "full" = "compact"): string {
  const pref = getLocalePreference();
  const detectedMeta = getLocaleMeta(detectBrowserLocale());
  const autoLabel =
    mode === "full"
      ? th("setup.language.auto_option", { lang: detectedMeta.nativeName })
      : th("common.auto_with_detected", { lang: detectedMeta.shortCode });

  const opts: string[] = [
    `<option value="auto" ${pref === "auto" ? "selected" : ""}>${autoLabel}</option>`,
  ];
  for (const loc of SUPPORTED_LOCALES) {
    const sel = pref === loc.code ? "selected" : "";
    const label =
      mode === "full" && loc.nativeName !== loc.englishName
        ? `${escapeHtml(loc.nativeName)} (${escapeHtml(loc.englishName)})`
        : escapeHtml(loc.nativeName);
    opts.push(`<option value="${escapeHtml(loc.code)}" ${sel}>${label}</option>`);
  }
  return opts.join("");
}

export function renderCompactLanguagePillHtml(testId: string): string {
  return `<div class="sidebar-lang-pill" title="${th("common.change_language")}">
    <span class="sidebar-lang-pill-icon" aria-hidden="true">${icons.globe(14)}</span>
    <select class="sidebar-lang-select" data-locale-select="compact" data-testid="${escapeHtml(testId)}" aria-label="${th("common.change_language")}">
      ${renderLocaleSelectOptionsHtml("compact")}
    </select>
  </div>`;
}

export function syncLocaleSelectsInRoot(root: ParentNode): void {
  const pref = getLocalePreference();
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
}

export function handleLocaleSelectChange(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLSelectElement) || !target.hasAttribute("data-locale-select")) {
    return false;
  }
  const val = (target.value || "auto") as LocalePreference;
  void setLocale(val);
  return true;
}
