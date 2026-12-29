import { esc } from "../core/format";
import { tx } from "../i18n";

export type SimVkPlatform = "ios" | "android";
export type SimVkForm = "phone" | "tablet";
export type SimVkOrientation = "portrait" | "landscape";

export interface SimVirtualKeyboardEnv {
  platform: SimVkPlatform;
  form: SimVkForm;
  orientation: SimVkOrientation;
  isAuthEnabled: () => boolean;
  onOpenChange?: (open: boolean) => void;
}

type VkLayer = "alpha" | "sym";
type VkShiftMode = "off" | "oneshot" | "caps";

function isEditableTextField(
  el: Element | null
): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled;
  }
  if (el instanceof HTMLInputElement) {
    if (el.readOnly || el.disabled) return false;
    const t = (el.type || "text").toLowerCase();
    return (
      t === "text" ||
      t === "search" ||
      t === "password" ||
      t === "email" ||
      t === "url" ||
      t === "tel" ||
      t === "number"
    );
  }
  return false;
}

function renderVkIcon(
  kind:
    | "shift"
    | "shift-filled"
    | "caps"
    | "backspace"
    | "hide"
    | "return"
    | "gboard-enter"
    | "search"
    | "check"
    | "chev-up"
    | "chev-down"
    | "gboard-grid"
    | "gboard-clip"
    | "gboard-gear"
    | "gboard-translate"
    | "gboard-mic"
    | "gboard-emoji"
    | "gboard-globe"
): string {
  switch (kind) {
    case "shift":
      return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 4 13h5v6h6v-6h5L12 4Z"/></svg>`;
    case "shift-filled":
      return `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 4 13h5v6h6v-6h5L12 4Z"/></svg>`;
    case "caps":
      return `<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5 4.5 12h4.5v4.5h6V12h4.5L12 3.5Z"/><rect x="8.5" y="18.8" width="7" height="2" rx="0.8"/></svg>`;
    case "backspace":
      return `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 5H9l-7 7 7 7h12a1.5 1.5 0 0 0 1.5-1.5v-11A1.5 1.5 0 0 0 21 5Z"/><path d="m17 9-6 6"/><path d="m11 9 6 6"/></svg>`;
    case "hide":
      return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
    case "chev-up":
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>`;
    case "chev-down":
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
    case "search":
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`;
    case "check":
      return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>`;
    case "gboard-enter":
      return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 7v6a2 2 0 0 1-2 2H6"/><path d="m10 11-4 4 4 4"/></svg>`;
    case "return":
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>`;
    case "gboard-grid":
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/></svg>`;
    case "gboard-clip":
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="3" width="8" height="4" rx="1"/><path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2"/><path d="M9 12h6"/><path d="M9 16h6"/></svg>`;
    case "gboard-gear":
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>`;
    case "gboard-translate":
      return `<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>`;
    case "gboard-mic":
      return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/></svg>`;
    case "gboard-emoji":
      return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8"/><circle cx="9" cy="9.5" r="0.9" fill="currentColor"/><circle cx="15" cy="9.5" r="0.9" fill="currentColor"/></svg>`;
    case "gboard-globe":
      return `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8"/><path d="M3.6 15h16.8"/><path d="M12 3a14.5 14.5 0 0 1 0 18"/><path d="M12 3a14.5 14.5 0 0 0 0 18"/></svg>`;
  }
}

/**
 * Emulates an authentic iOS Safari keyboard (`iphone_16_pro`, `ipad_air`) or
 * Android Material 3 Gboard (`pixel_9`, `pixel_tablet`) inside simulated Mobile Link
 * viewports (`?simSlot=A|B`), shrinking the app layout area via `--sim-kb-height` /
 * `html[data-kb-open="1"]` so real mobile virtual-keyboard interactions can be tested.
 */
export class SimVirtualKeyboard {
  private readonly root: HTMLElement;
  private readonly hostEl: HTMLElement;
  private readonly abort = new AbortController();
  private env: SimVirtualKeyboardEnv;

  private activeInput: HTMLInputElement | HTMLTextAreaElement | null = null;
  private openState = false;
  private layer: VkLayer = "alpha";
  private shiftMode: VkShiftMode = "off";
  private lastShiftTapMs = 0;
  private bsHoldDelayTimer: number | null = null;
  private bsHoldIntervalTimer: number | null = null;
  private bsHoldRepeated = false;
  private echoTimers = new Map<HTMLElement, number>();
  private focusOutTimer: number | null = null;

  constructor(root: HTMLElement, hostEl: HTMLElement, env: SimVirtualKeyboardEnv) {
    this.root = root;
    this.hostEl = hostEl;
    this.env = env;
    this.bindEvents();
  }

  public isOpen(): boolean {
    return this.openState;
  }

  public updateEnv(partial: Partial<SimVirtualKeyboardEnv>): void {
    this.env = { ...this.env, ...partial };
    if (this.openState) {
      this.renderKeyboardDom();
      this.syncViewportMetrics();
    }
  }

  public notifyDomUpdated(): void {
    if (!this.openState) return;
    if (this.activeInput && this.activeInput.isConnected) {
      return;
    }
    const cur = typeof document !== "undefined" ? document.activeElement : null;
    if (isEditableTextField(cur) && this.root.contains(cur)) {
      this.activeInput = cur;
      this.renderKeyboardDom();
      this.syncViewportMetrics();
      return;
    }
    this.close();
  }

  public destroy(): void {
    this.clearBackspaceTimers();
    if (this.focusOutTimer !== null) {
      window.clearTimeout(this.focusOutTimer);
      this.focusOutTimer = null;
    }
    this.echoTimers.forEach((tid) => window.clearTimeout(tid));
    this.echoTimers.clear();
    this.close();
    this.abort.abort();
  }

  private bindEvents(): void {
    const { signal } = this.abort;

    this.root.addEventListener(
      "focusin",
      (e) => {
        const target = e.target instanceof Element ? e.target : null;
        if (!isEditableTextField(target)) return;
        if (this.focusOutTimer !== null) {
          window.clearTimeout(this.focusOutTimer);
          this.focusOutTimer = null;
        }
        const switchedField = this.activeInput !== target;
        this.activeInput = target;
        if (switchedField) {
          this.layer = "alpha";
          this.shiftMode =
            target.id === "fly-create-callsign" && target.value.length === 0
              ? "oneshot"
              : "off";
        }
        this.open();
      },
      { signal }
    );

    this.root.addEventListener(
      "focusout",
      () => {
        if (!this.openState) return;
        if (this.focusOutTimer !== null) {
          window.clearTimeout(this.focusOutTimer);
        }
        this.focusOutTimer = window.setTimeout(() => {
          this.focusOutTimer = null;
          const active = typeof document !== "undefined" ? document.activeElement : null;
          if (isEditableTextField(active) && this.root.contains(active)) {
            if (this.activeInput !== active) {
              this.activeInput = active;
              this.renderKeyboardDom();
              this.syncViewportMetrics();
            }
            return;
          }
          this.close();
        }, 16);
      },
      { signal }
    );

    // Keep input focused when tapping inline field action buttons (eye reveal / clear X)
    const preventInlineBlur = (e: Event) => {
      if (!this.openState) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t && t.closest(".ai-key-inline-btn")) {
        e.preventDefault();
      }
    };
    this.root.addEventListener("pointerdown", preventInlineBlur, { signal });
    this.root.addEventListener("mousedown", preventInlineBlur, { signal });

    // Virtual keyboard surface: never let taps/clicks steal focus from activeInput!
    this.hostEl.addEventListener(
      "mousedown",
      (e) => {
        e.preventDefault();
      },
      { signal }
    );

    this.hostEl.addEventListener(
      "pointerdown",
      (e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        const keyBtn = (e.target instanceof Element ? e.target : null)?.closest<HTMLElement>(
          "[data-vk-btn]"
        );
        if (!keyBtn) return;
        keyBtn.classList.add("is-pressed");
        this.bsHoldRepeated = false;

        if (keyBtn.dataset.vkAct === "backspace") {
          this.clearBackspaceTimers();
          this.bsHoldDelayTimer = window.setTimeout(() => {
            this.bsHoldDelayTimer = null;
            this.bsHoldRepeated = true;
            this.deleteBackward();
            this.bsHoldIntervalTimer = window.setInterval(() => {
              if (!this.openState || !this.activeInput) {
                this.clearBackspaceTimers();
                return;
              }
              this.deleteBackward();
            }, 55);
          }, 380);
        }

        const releaseVisual = () => {
          keyBtn.classList.remove("is-pressed");
          this.clearBackspaceTimers();
          window.removeEventListener("pointerup", releaseVisual);
          window.removeEventListener("pointercancel", releaseVisual);
        };
        window.addEventListener("pointerup", releaseVisual, { once: true });
        window.addEventListener("pointercancel", releaseVisual, { once: true });
      },
      { signal }
    );

    // Execute key action on `click` (after pointerup) so re-rendering or closing the keyboard
    // never detaches the target button mid-gesture while `pointerdown`/`mousedown` preventDefault
    // preserves focus and caret inside `activeInput`.
    this.hostEl.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        const keyBtn = (e.target instanceof Element ? e.target : null)?.closest<HTMLElement>(
          "[data-vk-btn]"
        );
        if (!keyBtn) return;
        if (keyBtn.dataset.vkAct === "backspace" && this.bsHoldRepeated) {
          this.bsHoldRepeated = false;
          return;
        }
        this.triggerKeyButton(keyBtn);
      },
      { signal }
    );

    // Echo physical laptop/desktop keystrokes onto the virtual keycaps!
    this.root.addEventListener(
      "keydown",
      (e) => {
        if (!this.openState) return;
        this.flashHardwareKeyEcho(e.key);
      },
      { signal }
    );
  }

  private open(): void {
    const wasOpen = this.openState;
    this.openState = true;
    this.hostEl.hidden = false;
    this.renderKeyboardDom();
    this.syncViewportMetrics();
    if (!wasOpen) {
      this.env.onOpenChange?.(true);
    }
  }

  public close(): void {
    this.clearBackspaceTimers();
    if (!this.openState && this.hostEl.hidden) return;
    const wasOpen = this.openState;
    this.openState = false;
    this.activeInput = null;
    this.hostEl.hidden = true;
    this.hostEl.innerHTML = "";
    if (typeof document !== "undefined") {
      delete document.documentElement.dataset.kbOpen;
      delete document.documentElement.dataset.simKbOpen;
      document.documentElement.style.removeProperty("--sim-kb-height");
    }
    if (wasOpen) {
      this.env.onOpenChange?.(false);
    }
  }

  private syncViewportMetrics(): void {
    if (!this.openState || typeof document === "undefined") return;
    const apply = () => {
      if (!this.openState) return;
      const h = Math.round(this.hostEl.offsetHeight || this.estimateFallbackHeight());
      document.documentElement.dataset.kbOpen = "1";
      document.documentElement.dataset.simKbOpen = "1";
      document.documentElement.style.setProperty("--sim-kb-height", `${h}px`);
      this.scrollActiveInputIntoView();
    };
    apply();
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(apply);
    }
  }

  private estimateFallbackHeight(): number {
    if (this.env.form === "phone" && this.env.orientation === "landscape") {
      return this.env.platform === "android" ? 226 : 214;
    }
    if (this.env.form === "tablet") {
      return this.env.orientation === "landscape" ? 268 : 292;
    }
    return this.env.platform === "android" ? 286 : 264;
  }

  private scrollActiveInputIntoView(): void {
    const inp = this.activeInput;
    if (!inp || !inp.isConnected) return;
    try {
      const mainEl = this.root.querySelector<HTMLElement>(".fly-main");
      const target = inp.closest<HTMLElement>(".field, .fly-filter-bar") ?? inp;
      if (mainEl) {
        const mainRect = mainEl.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        if (mainRect.height > 0) {
          if (targetRect.bottom > mainRect.bottom - 4) {
            mainEl.scrollTop += targetRect.bottom - (mainRect.bottom - 4);
          } else if (targetRect.top < mainRect.top + 4) {
            mainEl.scrollTop = Math.max(0, mainEl.scrollTop - (mainRect.top + 4 - targetRect.top));
          }
          return;
        }
      }
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    } catch {
      // ignore
    }
  }

  private clearBackspaceTimers(): void {
    if (this.bsHoldDelayTimer !== null) {
      window.clearTimeout(this.bsHoldDelayTimer);
      this.bsHoldDelayTimer = null;
    }
    if (this.bsHoldIntervalTimer !== null) {
      window.clearInterval(this.bsHoldIntervalTimer);
      this.bsHoldIntervalTimer = null;
    }
  }

  private triggerKeyButton(btn: HTMLElement): void {
    const act = btn.dataset.vkAct || "";
    const ch = btn.dataset.vkChar;

    if (act === "dismiss") {
      const inp = this.activeInput;
      this.close();
      inp?.blur();
      return;
    }

    if (act === "shift") {
      const now = Date.now();
      if (this.shiftMode === "oneshot" && now - this.lastShiftTapMs < 340) {
        this.shiftMode = "caps";
      } else if (this.shiftMode === "off") {
        this.shiftMode = "oneshot";
      } else {
        this.shiftMode = "off";
      }
      this.lastShiftTapMs = now;
      this.renderKeyboardDom();
      return;
    }

    if (act === "layer") {
      this.layer = this.layer === "alpha" ? "sym" : "alpha";
      this.renderKeyboardDom();
      this.syncViewportMetrics();
      return;
    }

    if (act === "backspace") {
      this.deleteBackward();
      return;
    }

    if (act === "enter") {
      this.submitEnter();
      return;
    }

    if (typeof ch === "string" && ch.length > 0) {
      this.insertText(ch);
    }
  }

  private insertText(rawChunk: string): void {
    const inp = this.activeInput;
    if (!inp || !inp.isConnected) return;

    const val = inp.value;
    const start = inp.selectionStart ?? val.length;
    const end = inp.selectionEnd ?? start;
    let chunk = rawChunk;

    if (inp.maxLength > 0) {
      const remaining = inp.maxLength - (val.length - (end - start));
      if (remaining <= 0) return;
      if (chunk.length > remaining) {
        chunk = chunk.slice(0, remaining);
      }
    }

    const nextVal = val.slice(0, start) + chunk + val.slice(end);
    const nextPos = start + chunk.length;
    inp.value = nextVal;
    try {
      inp.setSelectionRange(nextPos, nextPos);
    } catch {
      // ignore input types without selection range
    }

    const ev =
      typeof InputEvent === "function"
        ? new InputEvent("input", {
            bubbles: true,
            data: chunk,
            inputType: "insertText",
          })
        : new Event("input", { bubbles: true });
    inp.dispatchEvent(ev);

    if (this.shiftMode === "oneshot" && /^[a-zA-Z]$/.test(chunk)) {
      this.shiftMode = "off";
      this.renderKeyboardDom();
    }
    this.scrollActiveInputIntoView();
  }

  private deleteBackward(): void {
    const inp = this.activeInput;
    if (!inp || !inp.isConnected) return;
    const val = inp.value;
    const start = inp.selectionStart ?? val.length;
    const end = inp.selectionEnd ?? start;
    if (start === 0 && end === 0) return;

    const delFrom = start !== end ? start : Math.max(0, start - 1);
    const nextVal = val.slice(0, delFrom) + val.slice(end);
    inp.value = nextVal;
    try {
      inp.setSelectionRange(delFrom, delFrom);
    } catch {
      // ignore
    }

    const ev =
      typeof InputEvent === "function"
        ? new InputEvent("input", {
            bubbles: true,
            inputType: "deleteContentBackward",
          })
        : new Event("input", { bubbles: true });
    inp.dispatchEvent(ev);
  }

  private submitEnter(): void {
    const inp = this.activeInput;
    if (!inp || !inp.isConnected) return;
    const isSearch = inp.id === "fly-claim-search";
    const kd = new KeyboardEvent("keydown", {
      key: "Enter",
      code: "Enter",
      bubbles: true,
      cancelable: true,
    });
    inp.dispatchEvent(kd);
    if (isSearch && inp.isConnected) {
      this.close();
      inp.blur();
    }
  }

  private flashHardwareKeyEcho(rawKey: string): void {
    let selector = "";
    if (rawKey === "Backspace") {
      selector = "[data-vk-act='backspace']";
    } else if (rawKey === "Enter") {
      selector = "[data-vk-act='enter']";
    } else if (rawKey === "Shift") {
      selector = "[data-vk-act='shift']";
    } else if (rawKey.length === 1) {
      const target = rawKey === " " ? " " : rawKey;
      const lower = target.toLowerCase();
      const upper = target.toUpperCase();
      const candidates = this.hostEl.querySelectorAll<HTMLElement>("[data-vk-char]");
      for (const el of Array.from(candidates)) {
        const c = el.dataset.vkChar || "";
        if (c === target || c === lower || c === upper) {
          this.pulseKeyElement(el);
          return;
        }
      }
      return;
    }
    if (!selector) return;
    const btn = this.hostEl.querySelector<HTMLElement>(selector);
    if (btn) this.pulseKeyElement(btn);
  }

  private pulseKeyElement(el: HTMLElement): void {
    el.classList.add("is-pressed");
    const prev = this.echoTimers.get(el);
    if (prev !== undefined) window.clearTimeout(prev);
    const tid = window.setTimeout(() => {
      this.echoTimers.delete(el);
      el.classList.remove("is-pressed");
    }, 95);
    this.echoTimers.set(el, tid);
  }

  private resolveActionMeta(): {
    label: string;
    icon: "gboard-enter" | "search" | "check";
  } {
    const id = this.activeInput?.id || "";
    if (id === "fly-claim-search") {
      return { label: tx("Search"), icon: "search" };
    }
    if (id === "fly-create-callsign") {
      return { label: tx("Done"), icon: "check" };
    }
    if (id === "fly-phrase-input") {
      return {
        label: this.env.isAuthEnabled() ? tx("Sign in") : tx("Continue"),
        icon: "gboard-enter",
      };
    }
    return { label: tx("Done"), icon: "gboard-enter" };
  }

  private renderCharKey(ch: string, testSuffix?: string, hintSup?: string): string {
    const attrId = testSuffix ? ` data-testid="fly-vk-key-${esc(testSuffix)}"` : "";
    const supHtml = hintSup ? `<sup class="fly-vk-key-sup">${esc(hintSup)}</sup>` : "";
    return `<button type="button" class="fly-vk-key" data-vk-btn="1" data-vk-char="${esc(ch)}"${attrId}><span>${esc(ch)}</span>${supHtml}</button>`;
  }

  private renderKeyboardDom(): void {
    const { platform, form, orientation } = this.env;
    const isUpper = this.shiftMode !== "off";
    const isLandscape = orientation === "landscape";
    const action = this.resolveActionMeta();
    const topDigits = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
    const mapAlpha = (chars: string[], withDigitHints = false) =>
      chars.map((c, idx) => {
        const out = isUpper ? c.toUpperCase() : c;
        const sup = withDigitHints && idx < topDigits.length ? topDigits[idx] : undefined;
        return this.renderCharKey(out, c, sup);
      });

    const shiftIcon =
      this.shiftMode === "caps"
        ? renderVkIcon("caps")
        : this.shiftMode === "oneshot"
          ? renderVkIcon("shift-filled")
          : renderVkIcon("shift");

    if (platform === "ios") {
      const rowsHtml =
        this.layer === "alpha"
          ? `
            <div class="fly-vk-row">
              ${mapAlpha(["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"]).join("")}
            </div>
            <div class="fly-vk-row is-indented">
              ${mapAlpha(["a", "s", "d", "f", "g", "h", "j", "k", "l"]).join("")}
            </div>
            <div class="fly-vk-row">
              <button
                type="button"
                class="fly-vk-key is-mod is-wide ${this.shiftMode !== "off" ? "is-latched" : ""}"
                data-vk-btn="1"
                data-vk-act="shift"
                data-testid="fly-vk-shift"
                aria-label="${esc(tx("Shift"))}"
              >${shiftIcon}</button>
              <div class="fly-vk-mid-cluster">
                ${mapAlpha(["z", "x", "c", "v", "b", "n", "m"]).join("")}
              </div>
              <button
                type="button"
                class="fly-vk-key is-mod is-wide"
                data-vk-btn="1"
                data-vk-act="backspace"
                data-testid="fly-vk-backspace"
                aria-label="${esc(tx("Backspace"))}"
              >${renderVkIcon("backspace")}</button>
            </div>
          `
          : `
            <div class="fly-vk-row">
              ${topDigits.map((c) => this.renderCharKey(c, c)).join("")}
            </div>
            <div class="fly-vk-row">
              ${["-", "/", ":", ";", "(", ")", "_", "&", "@", '"']
                .map((c) => this.renderCharKey(c))
                .join("")}
            </div>
            <div class="fly-vk-row">
              <button
                type="button"
                class="fly-vk-key is-mod is-wide"
                data-vk-btn="1"
                data-vk-act="layer"
              ><span>ABC</span></button>
              <div class="fly-vk-mid-cluster is-sym-mid">
                ${[".", ",", "?", "!", "'"].map((c) => this.renderCharKey(c)).join("")}
              </div>
              <button
                type="button"
                class="fly-vk-key is-mod is-wide"
                data-vk-btn="1"
                data-vk-act="backspace"
                data-testid="fly-vk-backspace"
                aria-label="${esc(tx("Backspace"))}"
              >${renderVkIcon("backspace")}</button>
            </div>
          `;

      this.hostEl.innerHTML = `
        <div
          class="fly-vk-chassis is-ios is-${form} is-${orientation}"
          data-vk-platform="ios"
          data-testid="fly-vk-chassis"
        >
          <div class="fly-vk-accessory">
            <div class="fly-vk-safari-nav" aria-hidden="true">
              <span class="fly-vk-safari-chev">${renderVkIcon("chev-up")}</span>
              <span class="fly-vk-safari-chev">${renderVkIcon("chev-down")}</span>
            </div>
            <button
              type="button"
              class="fly-vk-done-btn"
              data-vk-btn="1"
              data-vk-act="dismiss"
              data-testid="fly-vk-dismiss"
            >${esc(tx("Done"))}</button>
          </div>
          <div class="fly-vk-deck">
            ${rowsHtml}
            <div class="fly-vk-row is-bottom">
              <button
                type="button"
                class="fly-vk-key is-mod is-layer"
                data-vk-btn="1"
                data-vk-act="layer"
                data-testid="fly-vk-layer"
              ><span>${this.layer === "alpha" ? "123" : "ABC"}</span></button>
              <button
                type="button"
                class="fly-vk-key is-space"
                data-vk-btn="1"
                data-vk-char=" "
                data-testid="fly-vk-space"
              ><span>${esc(tx("Space").toLowerCase())}</span></button>
              <button
                type="button"
                class="fly-vk-key is-action"
                data-vk-btn="1"
                data-vk-act="enter"
                data-testid="fly-vk-enter"
              ><span>${esc(action.label)}</span></button>
              ${
                form === "tablet"
                  ? `<button
                      type="button"
                      class="fly-vk-key is-mod"
                      data-vk-btn="1"
                      data-vk-act="dismiss"
                      aria-label="${esc(tx("Hide keyboard"))}"
                    >${renderVkIcon("hide")}</button>`
                  : ""
              }
            </div>
          </div>
          <div class="fly-vk-chin" aria-hidden="true"></div>
        </div>
      `;
      return;
    }

    // Android Material You Pixel Gboard (`pixel_9`, `pixel_tablet`):
    // - Portrait includes the optional top number row; Landscape omits the separate number row
    //   and shows `1..0` superscript hints on `q..p`, borderless letter cells, and compact rounded
    //   pills only on `?123`, `spacebar`, and the bottom-right blue action pill (matching real Gboard).
    const showNumRow = this.layer === "alpha" && !isLandscape;
    const numRowHtml = showNumRow
      ? `<div class="fly-vk-row is-num-row">
          ${topDigits.map((c) => this.renderCharKey(c, c)).join("")}
        </div>`
      : "";

    const gboardRowsHtml =
      this.layer === "alpha"
        ? `
          ${numRowHtml}
          <div class="fly-vk-row">
            ${mapAlpha(["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"], !showNumRow).join("")}
          </div>
          <div class="fly-vk-row is-indented">
            ${mapAlpha(["a", "s", "d", "f", "g", "h", "j", "k", "l"]).join("")}
          </div>
          <div class="fly-vk-row">
            <button
              type="button"
              class="fly-vk-key is-mod is-wide ${this.shiftMode !== "off" ? "is-latched" : ""}"
              data-vk-btn="1"
              data-vk-act="shift"
              data-testid="fly-vk-shift"
              aria-label="${esc(tx("Shift"))}"
            >${shiftIcon}</button>
            <div class="fly-vk-mid-cluster">
              ${mapAlpha(["z", "x", "c", "v", "b", "n", "m"]).join("")}
            </div>
            <button
              type="button"
              class="fly-vk-key is-mod is-wide"
              data-vk-btn="1"
              data-vk-act="backspace"
              data-testid="fly-vk-backspace"
              aria-label="${esc(tx("Backspace"))}"
            >${renderVkIcon("backspace")}</button>
          </div>
        `
        : `
          <div class="fly-vk-row">
            ${topDigits.map((c) => this.renderCharKey(c, c)).join("")}
          </div>
          <div class="fly-vk-row">
            ${["@", "#", "_", "&", "-", "+", "(", ")", "/", ":"]
              .map((c) => this.renderCharKey(c))
              .join("")}
          </div>
          <div class="fly-vk-row">
            <button
              type="button"
              class="fly-vk-key is-mod is-wide"
              data-vk-btn="1"
              data-vk-act="layer"
            ><span>ABC</span></button>
            <div class="fly-vk-mid-cluster">
              ${["*", '"', "'", ";", "!", ",", "?"].map((c) => this.renderCharKey(c)).join("")}
            </div>
            <button
              type="button"
              class="fly-vk-key is-mod is-wide"
              data-vk-btn="1"
              data-vk-act="backspace"
              data-testid="fly-vk-backspace"
              aria-label="${esc(tx("Backspace"))}"
            >${renderVkIcon("backspace")}</button>
          </div>
        `;

    this.hostEl.innerHTML = `
      <div
        class="fly-vk-chassis is-android is-${form} is-${orientation}"
        data-vk-platform="android"
        data-testid="fly-vk-chassis"
      >
        <div class="fly-vk-gboard-toolbar" aria-hidden="true">
          <span class="fly-vk-gboard-tool">${renderVkIcon("gboard-grid")}</span>
          <span class="fly-vk-gboard-tool">${renderVkIcon("gboard-clip")}</span>
          <span class="fly-vk-gboard-tool">${renderVkIcon("gboard-gear")}</span>
          <span class="fly-vk-gboard-tool">${renderVkIcon("gboard-translate")}</span>
          <span class="fly-vk-gboard-tool is-mic-pill">${renderVkIcon("gboard-mic")}</span>
        </div>
        <div class="fly-vk-deck">
          ${gboardRowsHtml}
          <div class="fly-vk-row is-bottom is-gboard-bottom">
            <button
              type="button"
              class="fly-vk-key is-mod is-pill is-layer"
              data-vk-btn="1"
              data-vk-act="layer"
              data-testid="fly-vk-layer"
            ><span>${this.layer === "alpha" ? "?123" : "ABC"}</span></button>
            <button
              type="button"
              class="fly-vk-key is-punct"
              data-vk-btn="1"
              data-vk-char=","
            ><span>,</span></button>
            <button
              type="button"
              class="fly-vk-key is-punct is-emoji-slot"
              data-vk-btn="1"
              data-vk-act="layer"
              aria-label="${esc(tx("Symbols"))}"
            >${renderVkIcon("gboard-emoji")}</button>
            <button
              type="button"
              class="fly-vk-key is-space is-pill"
              data-vk-btn="1"
              data-vk-char=" "
              data-testid="fly-vk-space"
            ><span class="fly-vk-space-lang">EN</span></button>
            <button
              type="button"
              class="fly-vk-key is-punct"
              data-vk-btn="1"
              data-vk-char="."
            ><span>.</span></button>
            <button
              type="button"
              class="fly-vk-key is-action is-pill"
              data-vk-btn="1"
              data-vk-act="enter"
              data-testid="fly-vk-enter"
              aria-label="${esc(action.label)}"
            >${renderVkIcon(action.icon)}</button>
          </div>
        </div>
        <div class="fly-vk-gboard-nav">
          <button
            type="button"
            class="fly-vk-hide-btn"
            data-vk-btn="1"
            data-vk-act="dismiss"
            data-testid="fly-vk-dismiss"
            title="${esc(tx("Hide keyboard"))}"
            aria-label="${esc(tx("Hide keyboard"))}"
          >${renderVkIcon("hide")}</button>
          <span class="fly-vk-gboard-nav-spacer" aria-hidden="true"></span>
          <span class="fly-vk-gboard-globe" aria-hidden="true">${renderVkIcon("gboard-globe")}</span>
        </div>
      </div>
    `;
  }
}
