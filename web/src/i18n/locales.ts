export type LocaleCode = "en" | "es";
export type LocalePreference = "auto" | LocaleCode;

export interface LocaleMeta {
  code: LocaleCode;
  /** Endonym: always displayed in the language's own script so users can always find their way back. */
  nativeName: string;
  englishName: string;
  shortCode: string;
  dir: "ltr" | "rtl";
  /** Whether docs-site has full Markdown translation coverage for `/docs/<code/>`. */
  docsAvailable: boolean;
}

export const LOCALE_STORAGE_KEY = "slaprf.ui.locale.v1";

export const SUPPORTED_LOCALES: readonly LocaleMeta[] = [
  {
    code: "en",
    nativeName: "English",
    englishName: "English",
    shortCode: "EN",
    dir: "ltr",
    docsAvailable: true,
  },
  {
    code: "es",
    nativeName: "Español",
    englishName: "Spanish",
    shortCode: "ES",
    dir: "ltr",
    docsAvailable: true,
  },
] as const;

const LOCALE_MAP = new Map<string, LocaleMeta>(
  SUPPORTED_LOCALES.map((m) => [m.code.toLowerCase(), m])
);

export function isSupportedLocale(raw: string | null | undefined): raw is LocaleCode {
  if (!raw) return false;
  return LOCALE_MAP.has(raw.trim().toLowerCase());
}

export function matchSupportedLocaleTag(tag: string | null | undefined): LocaleCode | null {
  if (!tag) return null;
  const clean = tag.trim().replace(/_/g, "-").toLowerCase();
  if (!clean) return null;
  const exact = LOCALE_MAP.get(clean);
  if (exact) return exact.code;
  const primary = clean.split("-")[0];
  const base = LOCALE_MAP.get(primary);
  return base ? base.code : null;
}

export function getLocaleMeta(code: LocaleCode): LocaleMeta {
  return LOCALE_MAP.get(code.toLowerCase()) ?? SUPPORTED_LOCALES[0];
}

export function detectBrowserLocale(navLanguages?: readonly string[]): LocaleCode {
  const list =
    navLanguages ??
    (typeof navigator !== "undefined"
      ? navigator.languages && navigator.languages.length > 0
        ? navigator.languages
        : navigator.language
          ? [navigator.language]
          : []
      : []);
  for (const cand of list) {
    const matched = matchSupportedLocaleTag(cand);
    if (matched) return matched;
  }
  return "en";
}
