export type LocaleCode = "en" | "es" | "fr" | "de";
export type LocalePreference = "auto" | LocaleCode;

export interface LocaleMeta {
  code: LocaleCode;
  /** Endonym: always displayed in the language's own script so users can always find their way back. */
  nativeName: string;
  englishName: string;
  shortCode: string;
  /** ISO 3166-1 alpha-2 country/region flag code displayed in the compact globe + flag pill. */
  countryCode: string;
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
    countryCode: "US",
    dir: "ltr",
    docsAvailable: true,
  },
  {
    code: "es",
    nativeName: "Español",
    englishName: "Spanish",
    shortCode: "ES",
    countryCode: "ES",
    dir: "ltr",
    docsAvailable: true,
  },
  {
    code: "fr",
    nativeName: "Français",
    englishName: "French",
    shortCode: "FR",
    countryCode: "FR",
    dir: "ltr",
    docsAvailable: true,
  },
  {
    code: "de",
    nativeName: "Deutsch",
    englishName: "German",
    shortCode: "DE",
    countryCode: "DE",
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

const COUNTRY_FLAG_BODIES: Record<string, string> = {
  US: `<rect width="24" height="17" fill="#ffffff"/>
    <path fill="#b22234" d="M0 0h24v1.31H0zm0 2.62h24v1.31H0zm0 2.61h24v1.31H0zm0 2.62h24v1.31H0zm0 2.61h24v1.31H0zm0 2.62h24v1.31H0zm0 2.61h24V17H0z"/>
    <rect width="10.4" height="9.16" fill="#3c3b6e"/>
    <g fill="#ffffff">
      <circle cx="1.9" cy="1.7" r="0.58"/><circle cx="4.1" cy="1.7" r="0.58"/><circle cx="6.3" cy="1.7" r="0.58"/><circle cx="8.5" cy="1.7" r="0.58"/>
      <circle cx="3.0" cy="3.2" r="0.58"/><circle cx="5.2" cy="3.2" r="0.58"/><circle cx="7.4" cy="3.2" r="0.58"/>
      <circle cx="1.9" cy="4.7" r="0.58"/><circle cx="4.1" cy="4.7" r="0.58"/><circle cx="6.3" cy="4.7" r="0.58"/><circle cx="8.5" cy="4.7" r="0.58"/>
      <circle cx="3.0" cy="6.2" r="0.58"/><circle cx="5.2" cy="6.2" r="0.58"/><circle cx="7.4" cy="6.2" r="0.58"/>
      <circle cx="1.9" cy="7.6" r="0.58"/><circle cx="4.1" cy="7.6" r="0.58"/><circle cx="6.3" cy="7.6" r="0.58"/><circle cx="8.5" cy="7.6" r="0.58"/>
    </g>`,
  GB: `<rect width="24" height="17" fill="#012169"/>
    <path d="M0 0l24 17M24 0L0 17" stroke="#ffffff" stroke-width="3.2"/>
    <path d="M0 0l24 17M24 0L0 17" stroke="#c8102e" stroke-width="1.7"/>
    <path d="M12 0v17M0 8.5h24" stroke="#ffffff" stroke-width="5.2"/>
    <path d="M12 0v17M0 8.5h24" stroke="#c8102e" stroke-width="3.1"/>`,
  ES: `<rect width="24" height="17" fill="#aa151b"/>
    <rect y="4.25" width="24" height="8.5" fill="#f1bf00"/>
    <rect x="5.2" y="6.2" width="2.8" height="4.4" rx="0.9" fill="#aa151b" opacity="0.88"/>
    <rect x="5.8" y="6.8" width="1.6" height="2.4" rx="0.4" fill="#f1bf00"/>`,
  FR: `<rect width="8" height="17" fill="#002395"/><rect x="8" width="8" height="17" fill="#ffffff"/><rect x="16" width="8" height="17" fill="#ed2939"/>`,
  DE: `<rect width="24" height="5.67" fill="#111111"/><rect y="5.67" width="24" height="5.66" fill="#dd0000"/><rect y="11.33" width="24" height="5.67" fill="#ffce00"/>`,
  IT: `<rect width="8" height="17" fill="#009246"/><rect x="8" width="8" height="17" fill="#ffffff"/><rect x="16" width="8" height="17" fill="#ce2b37"/>`,
  PT: `<rect width="9.5" height="17" fill="#006600"/><rect x="9.5" width="14.5" height="17" fill="#ff0000"/><circle cx="9.5" cy="8.5" r="3.1" fill="#ffcc00"/><circle cx="9.5" cy="8.5" r="1.7" fill="#ff0000"/>`,
  BR: `<rect width="24" height="17" fill="#009c3b"/><polygon points="12,2.2 21.6,8.5 12,14.8 2.4,8.5" fill="#ffdf00"/><circle cx="12" cy="8.5" r="3.4" fill="#002776"/>`,
  JP: `<rect width="24" height="17" fill="#ffffff"/><circle cx="12" cy="8.5" r="4.8" fill="#bc002d"/>`,
  KR: `<rect width="24" height="17" fill="#ffffff"/><circle cx="12" cy="8.5" r="4.2" fill="#cd2e3a"/><path d="M7.8 8.5a4.2 4.2 0 0 0 8.4 0 2.1 2.1 0 0 1-4.2 0 2.1 2.1 0 0 0-4.2 0z" fill="#0047a0"/>`,
  CN: `<rect width="24" height="17" fill="#de2910"/><polygon points="4.6,2.3 5.4,4.8 8,4.8 5.9,6.3 6.7,8.8 4.6,7.3 2.5,8.8 3.3,6.3 1.2,4.8 3.8,4.8" fill="#ffde00"/>`,
  NL: `<rect width="24" height="5.67" fill="#ae1c28"/><rect y="5.67" width="24" height="5.66" fill="#ffffff"/><rect y="11.33" width="24" height="5.67" fill="#21468b"/>`,
  PL: `<rect width="24" height="8.5" fill="#ffffff"/><rect y="8.5" width="24" height="8.5" fill="#dc143c"/>`,
  SE: `<rect width="24" height="17" fill="#006aa7"/><rect x="7" width="3.2" height="17" fill="#fecc02"/><rect y="6.9" width="24" height="3.2" fill="#fecc02"/>`,
  UA: `<rect width="24" height="8.5" fill="#0057b7"/><rect y="8.5" width="24" height="8.5" fill="#ffd700"/>`,
};

/** Renders a crisp inline vector country flag SVG (cross-platform including Windows 10/11 where Unicode flag emojis render as letters). */
export function renderCountryFlagSvg(countryCode: string): string {
  const key = (countryCode || "US").trim().toUpperCase();
  const body = COUNTRY_FLAG_BODIES[key] ?? COUNTRY_FLAG_BODIES.US;
  return `<svg class="locale-flag-svg" viewBox="0 0 24 17" width="16" height="12" aria-hidden="true" focusable="false">${body}</svg>`;
}

export function renderLocaleFlagSvg(code: LocaleCode): string {
  return renderCountryFlagSvg(getLocaleMeta(code).countryCode);
}
