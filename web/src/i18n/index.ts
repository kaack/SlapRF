import { EN_MESSAGES, PluralTranslation, TranslationKey } from "./generated_en";
import {
  detectBrowserLocale,
  getLocaleMeta,
  isSupportedLocale,
  LOCALE_STORAGE_KEY,
  LocaleCode,
  LocaleMeta,
  LocalePreference,
  matchSupportedLocaleTag,
  SUPPORTED_LOCALES,
} from "./locales";

export {
  detectBrowserLocale,
  getLocaleMeta,
  isSupportedLocale,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
};
export type { LocaleCode, LocaleMeta, LocalePreference, PluralTranslation, TranslationKey };

export type TranslationParams = Record<string, string | number>;
export type RichSlotRenderer = (innerHtmlEscaped: string) => string;

interface RuntimeLocalePayload {
  locale: string;
  messages: Record<string, string | PluralTranslation>;
  phrases?: Record<string, string>;
}

interface CompiledPhrasePattern {
  re: RegExp;
  varNames: string[];
  targetTemplate: string;
  staticAnchorLen: number;
}

let currentPreference: LocalePreference = "auto";
let activeLocale: LocaleCode = "en";
let bundleBaseUrl = "./i18n";
const loadedPayloads = new Map<LocaleCode, RuntimeLocalePayload>();
const inflightLoads = new Map<LocaleCode, Promise<RuntimeLocalePayload | null>>();
const listeners = new Set<(locale: LocaleCode, pref: LocalePreference) => void>();

let activePhraseMap = new Map<string, string>();
let activePhrasePatterns: CompiledPhrasePattern[] = [];

// Reversible DOM tracking so switching es -> en (or dynamic store text updates) is 100% lossless.
const textNodeState = new WeakMap<Text, { original: string; translated: string }>();
const attrNodeState = new WeakMap<Element, Map<string, { original: string; translated: string }>>();
let domObserver: MutationObserver | null = null;
let pendingRoots = new Set<Node>();
let microtaskScheduled = false;

const SKIP_ELEMENT_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "CODE",
  "PRE",
  "KBD",
  "SAMP",
  "TEXTAREA",
  "NOSCRIPT",
  "SVG",
]);

const TRANSLATABLE_ATTRS = ["title", "placeholder", "aria-label"] as const;

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function readStoredPreference(): LocalePreference {
  try {
    if (typeof localStorage === "undefined") return "auto";
    const v = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (!v || v === "auto") return "auto";
    const matched = matchSupportedLocaleTag(v);
    return matched ?? "auto";
  } catch {
    return "auto";
  }
}

function readUrlLocaleOverride(): LocaleCode | null {
  try {
    if (typeof window === "undefined") return null;
    const q = new URLSearchParams(window.location.search);
    const ql = q.get("lang");
    if (ql) return matchSupportedLocaleTag(ql);
    return null;
  } catch {
    return null;
  }
}

export function resolveEffectiveLocale(opts?: {
  preference?: LocalePreference;
  urlLang?: string | null;
  navLanguages?: readonly string[];
  docLangAttr?: string | null;
}): LocaleCode {
  if (opts?.urlLang) {
    const m = matchSupportedLocaleTag(opts.urlLang);
    if (m) return m;
  } else if (!opts) {
    const u = readUrlLocaleOverride();
    if (u) return u;
  }

  const pref = opts?.preference ?? readStoredPreference();
  if (pref !== "auto") {
    return pref;
  }

  if (opts?.docLangAttr) {
    const dm = matchSupportedLocaleTag(opts.docLangAttr);
    if (dm) return dm;
  }

  return detectBrowserLocale(opts?.navLanguages);
}

export function getLocalePreference(): LocalePreference {
  return currentPreference;
}

export function getActiveLocale(): LocaleCode {
  return activeLocale;
}

export function subscribeLocale(
  listener: (locale: LocaleCode, pref: LocalePreference) => void
): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function applyDocumentLangAttributes(locale: LocaleCode): void {
  if (typeof document === "undefined" || !document.documentElement) return;
  const meta = getLocaleMeta(locale);
  document.documentElement.lang = meta.code;
  document.documentElement.dir = meta.dir;
}

function compilePhraseLookup(phrases?: Record<string, string>): {
  exact: Map<string, string>;
  patterns: CompiledPhrasePattern[];
} {
  const exact = new Map<string, string>();
  const patterns: CompiledPhrasePattern[] = [];
  if (!phrases) return { exact, patterns };

  for (const [enRaw, trRaw] of Object.entries(phrases)) {
    const en = enRaw.trim();
    const tr = trRaw.trim();
    if (!en || !tr || en === tr) continue;
    if (!/\{[a-zA-Z0-9_]+\}/.test(en)) {
      exact.set(en, tr);
      continue;
    }
    // Compile parameterized phrase template (e.g. "Heat {n}" -> /^Heat (.+?)$/) only when it has
    // distinctive static anchor text so generic glue like "{p0} for {p1}" never hijacks unrelated sentences.
    const staticText = en.replace(/\{[a-zA-Z0-9_]+\}/g, "").replace(/\s+/g, " ").trim();
    const startsWithVar = /^\{[a-zA-Z0-9_]+\}/.test(en);
    const endsWithVar = /\{[a-zA-Z0-9_]+\}$/.test(en);
    if (staticText.length < 4) continue;
    if (startsWithVar && endsWithVar && staticText.length < 10) continue;
    const varNames: string[] = [];
    let regexStr = "^";
    let cursor = 0;
    const tokenRe = /\{([a-zA-Z0-9_]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(en)) !== null) {
      const lit = en.slice(cursor, m.index);
      regexStr += lit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      varNames.push(m[1]);
      regexStr += "([^·]+?)";
      cursor = m.index + m[0].length;
    }
    regexStr += en.slice(cursor).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$";
    try {
      patterns.push({
        re: new RegExp(regexStr),
        varNames,
        targetTemplate: tr,
        staticAnchorLen: staticText.length,
      });
    } catch {
      // Ignore malformed pattern
    }
  }
  // Prefer templates with longer static anchor text first.
  patterns.sort((a, b) => b.staticAnchorLen - a.staticAnchorLen);
  return { exact, patterns };
}

function activateLoadedLocale(locale: LocaleCode): void {
  const payload = loadedPayloads.get(locale);
  if (locale !== "en" && !payload) {
    activeLocale = "en";
    activePhraseMap = new Map();
    activePhrasePatterns = [];
    applyDocumentLangAttributes("en");
    return;
  }
  activeLocale = locale;
  const compiled = locale === "en" ? { exact: new Map(), patterns: [] } : compilePhraseLookup(payload?.phrases);
  activePhraseMap = compiled.exact;
  activePhrasePatterns = compiled.patterns;
  applyDocumentLangAttributes(locale);
}

async function fetchLocalePayload(locale: LocaleCode): Promise<RuntimeLocalePayload | null> {
  if (locale === "en") {
    return null;
  }
  const cached = loadedPayloads.get(locale);
  if (cached) return cached;
  const existing = inflightLoads.get(locale);
  if (existing) return existing;

  const url = `${bundleBaseUrl.replace(/\/+$/, "")}/${encodeURIComponent(locale)}.json`;
  const promise = (async () => {
    try {
      if (typeof fetch !== "function") return null;
      const res = await fetch(url, { cache: "no-cache" });
      if (!res.ok) {
        console.warn(`[i18n] Failed to load locale bundle ${url} (HTTP ${res.status})`);
        return null;
      }
      const data = (await res.json()) as RuntimeLocalePayload;
      if (data && typeof data === "object" && data.messages) {
        loadedPayloads.set(locale, data);
        return data;
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightLoads.delete(locale);
    }
  })();
  inflightLoads.set(locale, promise);
  return promise;
}

/**
 * Initializes the i18n runtime at application or docs-widget boot.
 * Pass `respectDocLang: true` inside Hugo docs widgets so `<html lang="es">` drives widget language.
 */
export async function initI18n(opts?: {
  baseUrl?: string;
  respectDocLang?: boolean;
}): Promise<LocaleCode> {
  if (opts?.baseUrl) {
    bundleBaseUrl = opts.baseUrl;
  }
  const urlOverride = !opts?.respectDocLang ? readUrlLocaleOverride() : null;
  if (urlOverride) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(LOCALE_STORAGE_KEY, urlOverride);
      }
    } catch {
      // Ignore storage failures
    }
  }
  currentPreference = urlOverride ?? readStoredPreference();
  const docLang =
    opts?.respectDocLang && typeof document !== "undefined"
      ? document.documentElement.getAttribute("lang")
      : null;

  const target = docLang
    ? matchSupportedLocaleTag(docLang) ?? resolveEffectiveLocale()
    : resolveEffectiveLocale({ preference: currentPreference });

  if (target !== "en") {
    await fetchLocalePayload(target);
  }
  activateLoadedLocale(target);
  if (typeof document !== "undefined" && document.body) {
    translateDomSubtree(document.body);
  }
  return activeLocale;
}

/**
 * Updates the user's language preference (`"auto"` or explicit locale code), loads the
 * target locale catalog if needed, updates `<html lang>`, refreshes DOM nodes, and notifies subscribers.
 */
export async function setLocale(pref: LocalePreference): Promise<LocaleCode> {
  const normalizedPref: LocalePreference =
    pref === "auto" ? "auto" : matchSupportedLocaleTag(pref) ?? "en";
  currentPreference = normalizedPref;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LOCALE_STORAGE_KEY, normalizedPref);
    }
  } catch {
    // Ignore storage failures
  }

  const nextLocale = resolveEffectiveLocale({ preference: normalizedPref, urlLang: null });
  if (nextLocale !== "en") {
    await fetchLocalePayload(nextLocale);
  }
  const prevLocale = activeLocale;
  activateLoadedLocale(nextLocale);

  if (typeof document !== "undefined" && document.body) {
    translateDomSubtree(document.body);
  }
  if (prevLocale !== nextLocale || true) {
    for (const fn of Array.from(listeners)) {
      try {
        fn(nextLocale, normalizedPref);
      } catch {
        // Ignore subscriber errors
      }
    }
  }
  return nextLocale;
}

/** Synchronous helper for unit tests to reset or inject a locale payload without network I/O. */
export function setLocaleSyncForTest(
  locale: LocaleCode,
  payload?: { messages?: Record<string, string | PluralTranslation>; phrases?: Record<string, string> },
  pref: LocalePreference = locale
): void {
  currentPreference = pref;
  if (payload && locale !== "en") {
    loadedPayloads.set(locale, {
      locale,
      messages: payload.messages ?? {},
      phrases: payload.phrases,
    });
  }
  activateLoadedLocale(locale);
}

function interpolateTemplate(tmpl: string, params?: TranslationParams): string {
  if (!params) return tmpl;
  return tmpl.replace(/\{([a-zA-Z0-9_]+)\}/g, (full, name: string) => {
    const v = params[name];
    return v === undefined || v === null ? full : String(v);
  });
}

function resolvePluralForm(entry: PluralTranslation, params?: TranslationParams): string {
  const rawCount = params?.count ?? params?.n ?? 0;
  const num = typeof rawCount === "number" ? rawCount : Number(rawCount) || 0;
  if (num === 0 && typeof entry.zero === "string") {
    return entry.zero;
  }
  try {
    if (typeof Intl !== "undefined" && typeof Intl.PluralRules === "function") {
      const cat = new Intl.PluralRules(activeLocale).select(num) as keyof PluralTranslation;
      const chosen = entry[cat];
      if (typeof chosen === "string") return chosen;
    }
  } catch {
    // Fallback below
  }
  if (num === 1 && typeof entry.one === "string") return entry.one;
  return entry.other;
}

function lookupRawEntry(key: string): string | PluralTranslation | undefined {
  if (activeLocale !== "en") {
    const payload = loadedPayloads.get(activeLocale);
    const hit = payload?.messages?.[key];
    if (hit !== undefined) return hit;
  }
  return (EN_MESSAGES as Record<string, string | PluralTranslation>)[key];
}

/** Look up a typed translation key and interpolate optional `{param}` values (returns plain text). */
export function t(key: TranslationKey, params?: TranslationParams): string {
  const entry = lookupRawEntry(key);
  if (entry === undefined) return key;
  const tmpl = typeof entry === "string" ? entry : resolvePluralForm(entry, params);
  return interpolateTemplate(tmpl, params);
}

/** HTML-escaped `t()` for safe interpolation directly inside `innerHTML` template literals. */
export function th(key: TranslationKey, params?: TranslationParams): string {
  return escapeHtml(t(key, params));
}

/**
 * Renders a message containing named `<slot>label</slot>` tags into safe HTML while
 * HTML-escaping all surrounding prose and slot inner labels.
 */
export function tRich(
  key: TranslationKey,
  slots: Record<string, RichSlotRenderer>,
  params?: TranslationParams
): string {
  const raw = t(key, params);
  const tagRe = /<([a-zA-Z0-9_]+)>([\s\S]*?)<\/\1>/g;
  let out = "";
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(raw)) !== null) {
    out += escapeHtml(raw.slice(cursor, m.index));
    const slotName = m[1];
    const innerEsc = escapeHtml(m[2]);
    const render = slots[slotName];
    out += render ? render(innerEsc) : innerEsc;
    cursor = m.index + m[0].length;
  }
  out += escapeHtml(raw.slice(cursor));
  return out;
}

/**
 * Translates an English UI phrase or `{param}` phrase using the compiled YAML phrase table,
 * returning the original English phrase when `activeLocale === "en"` or if untranslated.
 */
export function tx(englishPhrase: string, params?: TranslationParams): string {
  if (!englishPhrase) return englishPhrase;
  if (activeLocale === "en") {
    return interpolateTemplate(englishPhrase, params);
  }
  const trimmed = englishPhrase.trim();
  const direct = activePhraseMap.get(trimmed);
  if (direct) {
    const lead = englishPhrase.slice(0, englishPhrase.indexOf(trimmed));
    const trail = englishPhrase.slice(englishPhrase.indexOf(trimmed) + trimmed.length);
    return lead + interpolateTemplate(direct, params) + trail;
  }
  const interpolated = interpolateTemplate(englishPhrase, params);
  return translateKnownPhraseString(interpolated) ?? interpolated;
}

/** Builds a locale-aware documentation URL (`/docs/<slug>` for `en`, `/docs/<lang>/<slug>` for translated languages). */
export function docsUrl(slugPath = ""): string {
  const clean = slugPath.replace(/^\/+/, "").replace(/^docs\/+/, "");
  const meta = getLocaleMeta(activeLocale);
  if (activeLocale === "en" || !meta.docsAvailable) {
    return `/docs/${clean}`;
  }
  return `/docs/${meta.code}/${clean}`;
}

function matchSinglePhrase(norm: string, depth = 0): string | null {
  if (!norm || norm.length < 2) return null;
  const exact = activePhraseMap.get(norm);
  if (exact) return exact;
  for (const pat of activePhrasePatterns) {
    const m = pat.re.exec(norm);
    if (m) {
      let rendered = pat.targetTemplate;
      for (let i = 0; i < pat.varNames.length; i++) {
        let argVal = (m[i + 1] ?? "").trim();
        const subTr = depth < 1 ? matchSinglePhrase(argVal, depth + 1) : activePhraseMap.get(argVal);
        if (subTr) argVal = subTr;
        rendered = rendered.split(`{${pat.varNames[i]}}`).join(argVal);
      }
      return rendered;
    }
  }
  return null;
}

function translateKnownPhraseString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 2) return null;
  const norm = trimmed.replace(/\s+/g, " ");
  const direct = matchSinglePhrase(norm);
  if (direct) {
    const startIdx = raw.indexOf(trimmed);
    const endIdx = startIdx + trimmed.length;
    return raw.slice(0, startIdx) + direct + raw.slice(endIdx);
  }
  if (norm.includes(" · ")) {
    const parts = norm.split(" · ");
    let anyChanged = false;
    const mapped = parts.map((seg) => {
      const s = seg.trim();
      const tr = matchSinglePhrase(s);
      if (tr && tr !== s) {
        anyChanged = true;
        return tr;
      }
      return s;
    });
    if (anyChanged) {
      const startIdx = raw.indexOf(trimmed);
      const endIdx = startIdx + trimmed.length;
      return raw.slice(0, startIdx) + mapped.join(" · ") + raw.slice(endIdx);
    }
  }
  return null;
}

function shouldSkipElementSubtree(el: Element): boolean {
  if (SKIP_ELEMENT_TAGS.has(el.tagName)) return true;
  if (el.hasAttribute("data-no-i18n") || el.hasAttribute("data-callsign")) return true;
  if (el instanceof HTMLElement && el.isContentEditable) return true;
  const cls = el.classList;
  if (cls && (cls.contains("mono") || cls.contains("pilot-callsign") || cls.contains("callsign"))) {
    return true;
  }
  return false;
}

function applyElementAttributesI18n(el: Element): void {
  // 1. Explicit `data-i18n*` bindings (used in index.html boot loader / auth template and static widgets).
  const textKey = el.getAttribute("data-i18n") as TranslationKey | null;
  if (textKey) {
    const next = t(textKey);
    if (el.textContent !== next) el.textContent = next;
  }
  for (const attr of TRANSLATABLE_ATTRS) {
    const explicitKey = el.getAttribute(`data-i18n-${attr}`) as TranslationKey | null;
    if (explicitKey) {
      const next = t(explicitKey);
      if (el.getAttribute(attr) !== next) el.setAttribute(attr, next);
      continue;
    }
    const curVal = el.getAttribute(attr);
    if (!curVal) continue;
    let map = attrNodeState.get(el);
    const rec = map?.get(attr);
    if (activeLocale === "en") {
      if (rec && curVal === rec.translated && curVal !== rec.original) {
        el.setAttribute(attr, rec.original);
      }
      continue;
    }
    const sourceEn = rec && curVal === rec.translated ? rec.original : curVal;
    const translated = translateKnownPhraseString(sourceEn);
    if (translated && translated !== curVal) {
      if (!map) {
        map = new Map();
        attrNodeState.set(el, map);
      }
      map.set(attr, { original: sourceEn, translated });
      el.setAttribute(attr, translated);
    }
  }
}

function applyTextNodeI18n(node: Text): void {
  const cur = node.nodeValue;
  if (!cur || !cur.trim()) return;
  const parent = node.parentElement;
  if (parent && parent.hasAttribute("data-i18n")) return;

  const rec = textNodeState.get(node);
  if (activeLocale === "en") {
    if (rec && cur === rec.translated && cur !== rec.original) {
      node.nodeValue = rec.original;
    }
    return;
  }

  const sourceEn = rec && cur === rec.translated ? rec.original : cur;
  const translated = translateKnownPhraseString(sourceEn);
  if (translated && translated !== cur) {
    textNodeState.set(node, { original: sourceEn, translated });
    node.nodeValue = translated;
  }
}

/** Synchronously localizes (or restores to English when `activeLocale === "en"`) a DOM subtree. */
export function translateDomSubtree(root: Node): void {
  if (root.nodeType === Node.TEXT_NODE) {
    const p = (root as Text).parentElement;
    if (p && !p.closest("[data-no-i18n], .mono, code, pre, script, style, textarea")) {
      applyTextNodeI18n(root as Text);
    }
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) {
    return;
  }
  if (root.nodeType === Node.ELEMENT_NODE) {
    const el = root as Element;
    if (shouldSkipElementSubtree(el)) return;
    applyElementAttributesI18n(el);
  }

  const stack: Node[] = [];
  for (let c = root.lastChild; c; c = c.previousSibling) {
    stack.push(c);
  }
  while (stack.length > 0) {
    const n = stack.pop()!;
    if (n.nodeType === Node.TEXT_NODE) {
      applyTextNodeI18n(n as Text);
    } else if (n.nodeType === Node.ELEMENT_NODE) {
      const el = n as Element;
      if (shouldSkipElementSubtree(el)) continue;
      applyElementAttributesI18n(el);
      for (let c = el.lastChild; c; c = c.previousSibling) {
        stack.push(c);
      }
    }
  }
}

function flushPendingDomTranslations(): void {
  microtaskScheduled = false;
  if (pendingRoots.size === 0) return;
  const roots = Array.from(pendingRoots);
  pendingRoots.clear();
  if (activeLocale === "en") return;
  for (const r of roots) {
    if (r.isConnected) {
      translateDomSubtree(r);
    }
  }
}

/**
 * Installs a microtask-batched `MutationObserver` on `document.body` so dynamically
 * opened modals, custom-select popovers, toasts, and re-rendered view panels automatically
 * localize against the active YAML phrase catalog with zero layout thrash.
 */
export function installDomI18nObserver(root?: HTMLElement): () => void {
  if (typeof MutationObserver === "undefined" || typeof document === "undefined") {
    return () => {};
  }
  const target = root ?? document.body;
  if (!target) return () => {};
  if (domObserver) {
    domObserver.disconnect();
  }
  domObserver = new MutationObserver((records) => {
    if (activeLocale === "en") return;
    for (const rec of records) {
      if (rec.type === "childList") {
        rec.addedNodes.forEach((n) => {
          if (n.nodeType === Node.ELEMENT_NODE || n.nodeType === Node.TEXT_NODE) {
            pendingRoots.add(n);
          }
        });
      } else if (rec.type === "characterData" && rec.target) {
        pendingRoots.add(rec.target);
      } else if (rec.type === "attributes" && rec.target) {
        pendingRoots.add(rec.target);
      }
    }
    if (pendingRoots.size > 0 && !microtaskScheduled) {
      microtaskScheduled = true;
      queueMicrotask(flushPendingDomTranslations);
    }
  });
  domObserver.observe(target, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["title", "placeholder", "aria-label"],
  });
  return () => {
    domObserver?.disconnect();
    domObserver = null;
  };
}
