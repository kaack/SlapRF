/**
 * Collapses `.settings-intro` section descriptions into a single-line snippet
 * with `… (see more)` when sections stack into a single column
 * (`@media (max-width: 1260px)`), expanding to the full description on click.
 */

import { subscribeLocale, translateDomSubtree } from "../i18n";

interface IntroState {
  intro: HTMLElement;
  key: string;
  firstP: HTMLParagraphElement;
  snippetEl: HTMLParagraphElement;
  snippetTextEl: HTMLSpanElement;
  moreBtn: HTMLButtonElement;
  update: () => void;
}

const INTROS_EXPANDED_STORAGE_KEY = "slaprf.ui.intros_expanded.v1";
const managedIntros = new WeakMap<HTMLElement, IntroState>();
const managedOptionSubs = new WeakSet<HTMLElement>();
const expandedKeys = new Set<string>();

try {
  const raw = window.localStorage.getItem(INTROS_EXPANDED_STORAGE_KEY);
  if (raw) {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const k of parsed) {
        if (typeof k === "string" && k) expandedKeys.add(k);
      }
    }
  }
} catch {
  // Ignore storage access errors
}

function saveExpandedKeys(): void {
  try {
    window.localStorage.setItem(INTROS_EXPANDED_STORAGE_KEY, JSON.stringify([...expandedKeys]));
  } catch {
    // Ignore storage access errors
  }
}

function extractParaText(p: HTMLElement): string {
  let raw = "";
  p.childNodes.forEach((node) => {
    if (node instanceof HTMLElement && node.classList.contains("settings-intro-less")) {
      return;
    }
    raw += node.textContent ?? "";
  });
  return raw.replace(/\s+/g, " ").trim();
}

function updateIntro(state: IntroState): void {
  const { snippetTextEl, moreBtn, firstP } = state;
  const firstParaText = extractParaText(firstP);
  if (!firstParaText) {
    moreBtn.hidden = true;
    state.snippetEl.classList.remove("is-clickable");
    return;
  }
  if (snippetTextEl.textContent !== firstParaText) {
    snippetTextEl.textContent = firstParaText;
  }
  moreBtn.hidden = false;
  const overflowsWithBtn = snippetTextEl.scrollWidth > snippetTextEl.clientWidth + 1;
  if (!overflowsWithBtn) {
    snippetTextEl.textContent = `${firstParaText}…`;
  }
  state.snippetEl.classList.add("is-clickable");
}

function enhanceIntro(intro: HTMLElement, ro: ResizeObserver): void {
  translateDomSubtree(intro);
  if (managedIntros.has(intro)) {
    const existing = managedIntros.get(intro)!;
    if (intro.contains(existing.snippetEl)) {
      existing.update();
      return;
    }
    managedIntros.delete(intro);
  }

  const ps = Array.from(intro.querySelectorAll<HTMLParagraphElement>(":scope > p"));
  if (ps.length === 0) return;

  const headingText = (intro.querySelector("h2, h3")?.textContent ?? "").replace(/\s+/g, " ").trim();
  const key = headingText || (ps[0].textContent ?? "").slice(0, 40);

  const fullWrap = document.createElement("div");
  fullWrap.className = "settings-intro-full";
  for (const p of ps) {
    fullWrap.appendChild(p);
  }

  const lastP = ps[ps.length - 1];
  const lessBtn = document.createElement("button");
  lessBtn.type = "button";
  lessBtn.className = "settings-intro-toggle settings-intro-less";
  lessBtn.textContent = "(see less)";
  lessBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    intro.classList.remove("is-expanded");
    if (key) {
      expandedKeys.delete(key);
      saveExpandedKeys();
    }
    state.update();
  });
  lastP.appendChild(document.createTextNode(" "));
  lastP.appendChild(lessBtn);

  const snippetEl = document.createElement("p");
  snippetEl.className = "settings-intro-snippet";

  const snippetTextEl = document.createElement("span");
  snippetTextEl.className = "settings-intro-snippet-text";
  snippetTextEl.textContent = extractParaText(ps[0]);

  const moreBtn = document.createElement("button");
  moreBtn.type = "button";
  moreBtn.className = "settings-intro-toggle settings-intro-more";
  moreBtn.textContent = "(see more)";

  const expand = (e: Event) => {
    if (moreBtn.hidden) return;
    e.stopPropagation();
    intro.classList.add("is-expanded");
    if (key) {
      expandedKeys.add(key);
      saveExpandedKeys();
    }
  };
  moreBtn.addEventListener("click", expand);
  snippetEl.addEventListener("click", expand);

  snippetEl.appendChild(snippetTextEl);
  snippetEl.appendChild(moreBtn);

  intro.appendChild(snippetEl);
  intro.appendChild(fullWrap);
  intro.classList.add("has-intro-collapse");
  if (key && expandedKeys.has(key)) {
    intro.classList.add("is-expanded");
  }

  const state: IntroState = {
    intro,
    key,
    firstP: ps[0],
    snippetEl,
    snippetTextEl,
    moreBtn,
    update: () => updateIntro(state),
  };

  const textMo = new MutationObserver(() => state.update());
  textMo.observe(ps[0], { childList: true, characterData: true, subtree: true });

  managedIntros.set(intro, state);
  ro.observe(intro);
  state.update();
  requestAnimationFrame(() => state.update());
}

let sharedIntroRo: ResizeObserver | null = null;

function ensureIntroResizeObserver(): ResizeObserver {
  if (!sharedIntroRo) {
    sharedIntroRo = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const state = managedIntros.get(el);
        if (state) state.update();
      }
    });
  }
  return sharedIntroRo;
}

const OPTION_SUB_COLLAPSE_MIN_CHARS = 72;

function extractOptionSubText(wrap: HTMLElement): string {
  let raw = "";
  wrap.childNodes.forEach((node) => {
    if (node instanceof HTMLElement && node.classList.contains("option-sub-less")) {
      return;
    }
    raw += node.textContent ?? "";
  });
  return raw.replace(/\s+/g, " ").trim();
}

function enhanceOptionSub(sub: HTMLElement): void {
  if (managedOptionSubs.has(sub) || sub.classList.contains("has-sub-collapse")) return;
  if (!sub.closest(".settings")) return;
  if (sub.hasAttribute("data-no-sub-collapse")) return;
  if (sub.querySelector("button, input, select, textarea, code.ai-key-url, [data-rl-server-ip]")) return;
  translateDomSubtree(sub);
  const fullText = (sub.textContent ?? "").replace(/\s+/g, " ").trim();
  if (fullText.length < OPTION_SUB_COLLAPSE_MIN_CHARS) return;

  managedOptionSubs.add(sub);

  const fullWrap = document.createElement("span");
  fullWrap.className = "option-sub-full";
  while (sub.firstChild) {
    fullWrap.appendChild(sub.firstChild);
  }

  const lessBtn = document.createElement("button");
  lessBtn.type = "button";
  lessBtn.className = "settings-intro-toggle option-sub-less";
  lessBtn.textContent = "(see less)";
  lessBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    sub.classList.remove("is-expanded");
  });
  fullWrap.appendChild(document.createTextNode(" "));
  fullWrap.appendChild(lessBtn);

  const snippetEl = document.createElement("span");
  snippetEl.className = "option-sub-snippet";

  const snippetTextEl = document.createElement("span");
  snippetTextEl.className = "option-sub-snippet-text";
  snippetTextEl.textContent = extractOptionSubText(fullWrap);

  const moreBtn = document.createElement("button");
  moreBtn.type = "button";
  moreBtn.className = "settings-intro-toggle option-sub-more";
  moreBtn.textContent = "(see more)";

  const expand = (e: Event) => {
    e.stopPropagation();
    sub.classList.add("is-expanded");
  };
  moreBtn.addEventListener("click", expand);
  snippetEl.addEventListener("click", expand);

  snippetEl.appendChild(snippetTextEl);
  snippetEl.appendChild(moreBtn);

  sub.appendChild(snippetEl);
  sub.appendChild(fullWrap);
  sub.classList.add("has-sub-collapse");
  translateDomSubtree(sub);

  const syncSubSnippet = () => {
    const next = extractOptionSubText(fullWrap);
    if (next && snippetTextEl.textContent !== next) {
      snippetTextEl.textContent = next;
    }
  };
  const subMo = new MutationObserver(syncSubSnippet);
  subMo.observe(fullWrap, { childList: true, characterData: true, subtree: true });
}

export function scanSettingsIntroCollapse(root: ParentNode = document): void {
  const ro = ensureIntroResizeObserver();
  if (root instanceof HTMLElement && root.matches(".settings-intro")) {
    enhanceIntro(root, ro);
  }
  root.querySelectorAll<HTMLElement>(".settings-intro").forEach((el) => {
    enhanceIntro(el, ro);
  });
  if (root instanceof HTMLElement && root.matches(".option-sub")) {
    enhanceOptionSub(root);
  }
  root.querySelectorAll<HTMLElement>(".settings .option-sub").forEach((el) => {
    enhanceOptionSub(el);
  });
}

export function installSettingsIntroCollapse(): void {
  scanSettingsIntroCollapse(document);

  subscribeLocale(() => {
    document.querySelectorAll<HTMLElement>(".settings-intro").forEach((el) => {
      translateDomSubtree(el);
      managedIntros.get(el)?.update();
    });
    document.querySelectorAll<HTMLElement>(".settings .option-sub.has-sub-collapse").forEach((el) => {
      translateDomSubtree(el);
      const fullWrap = el.querySelector<HTMLElement>(".option-sub-full");
      const snippetTextEl = el.querySelector<HTMLElement>(".option-sub-snippet-text");
      if (fullWrap && snippetTextEl) {
        const next = extractOptionSubText(fullWrap);
        if (next) snippetTextEl.textContent = next;
      }
    });
  });

  const mo = new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (node instanceof HTMLElement) {
          scanSettingsIntroCollapse(node);
        }
      });
    }
  });

  mo.observe(document.body, { childList: true, subtree: true });
}
