import { esc } from "./constants";

let activePopover: HTMLElement | null = null;
let activeTrigger: HTMLButtonElement | null = null;
let cleanupDocListeners: (() => void) | null = null;

// Guards against a single pointer gesture closing on `pointerdown` (e.g. clicking an open trigger
// or its wrapping `<label>`) and immediately reopening on the subsequent `click`.
let closedOnPointerDownTrigger: HTMLButtonElement | null = null;
let closedOnPointerDownAt = 0;

const upgradedSelects = new WeakMap<
  HTMLSelectElement,
  {
    wrap: HTMLElement;
    trigger: HTMLButtonElement;
    sync: () => void;
  }
>();

export function closeCustomSelect(): void {
  if (cleanupDocListeners) {
    cleanupDocListeners();
    cleanupDocListeners = null;
  }
  if (activePopover) {
    activePopover.remove();
    activePopover = null;
  }
  if (activeTrigger) {
    activeTrigger.classList.remove("is-custom-select-open");
    activeTrigger.setAttribute("aria-expanded", "false");
    activeTrigger = null;
  }
}

export function syncCustomSelect(selectEl: HTMLSelectElement): void {
  upgradedSelects.get(selectEl)?.sync();
}

function positionPopover(anchor: HTMLElement, popover: HTMLElement): void {
  const rect = anchor.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 10;

  const minW = Math.min(vw - margin * 2, Math.max(rect.width, 190));
  const maxW = vw - margin * 2;
  popover.style.minWidth = `${Math.round(minW)}px`;
  popover.style.maxWidth = `${Math.round(maxW)}px`;

  const popRect = popover.getBoundingClientRect();
  const popW = Math.min(maxW, Math.max(minW, popRect.width || minW));

  let left = rect.left;
  if (left + popW > vw - margin) left = Math.max(margin, vw - margin - popW);
  left = Math.max(margin, left);

  const spaceBelow = vh - rect.bottom - margin;
  const spaceAbove = rect.top - margin;
  const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow;
  const availH = Math.max(120, Math.min(300, openAbove ? spaceAbove - 6 : spaceBelow - 6));
  popover.style.maxHeight = `${Math.round(availH)}px`;
  popover.style.left = `${Math.round(left)}px`;

  if (openAbove) {
    popover.style.top = "auto";
    popover.style.bottom = `${Math.round(vh - rect.top + 6)}px`;
  } else {
    popover.style.bottom = "auto";
    popover.style.top = `${Math.round(rect.bottom + 6)}px`;
  }
}

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function openCustomSelect(selectEl: HTMLSelectElement, trigger: HTMLButtonElement, sync: () => void): void {
  if (selectEl.disabled) return;
  if (activeTrigger === trigger) {
    closeCustomSelect();
    return;
  }

  const now = nowMs();
  if (
    closedOnPointerDownAt > 0 &&
    now - closedOnPointerDownAt < 350 &&
    closedOnPointerDownTrigger === trigger
  ) {
    closedOnPointerDownTrigger = null;
    closedOnPointerDownAt = 0;
    return;
  }
  closedOnPointerDownTrigger = null;
  closedOnPointerDownAt = 0;

  closeCustomSelect();

  const popover = document.createElement("div");
  popover.className = "custom-select-popover";
  popover.setAttribute("role", "listbox");

  const appendOption = (opt: HTMLOptionElement) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "custom-select-option" + (opt.value === selectEl.value ? " is-selected" : "");
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", String(opt.value === selectEl.value));
    btn.dataset.optValue = opt.value;
    if (opt.disabled) btn.disabled = true;
    btn.innerHTML = `<span class="custom-select-opt-main">${esc(opt.textContent || "")}</span>`;
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const changed = selectEl.value !== opt.value;
      selectEl.value = opt.value;
      sync();
      closeCustomSelect();
      if (changed) {
        selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      }
      trigger.focus();
    });
    popover.appendChild(btn);
  };

  for (const child of Array.from(selectEl.children)) {
    if (child instanceof HTMLOptGroupElement) {
      const groupOpts = Array.from(child.querySelectorAll("option"));
      if (groupOpts.length === 0) continue;
      if (child.label) {
        const hdr = document.createElement("div");
        hdr.className = "custom-select-group-label";
        hdr.setAttribute("role", "presentation");
        hdr.textContent = child.label;
        popover.appendChild(hdr);
      }
      for (const opt of groupOpts) {
        appendOption(opt);
      }
    } else if (child instanceof HTMLOptionElement) {
      appendOption(child);
    }
  }

  document.body.appendChild(popover);
  activePopover = popover;
  activeTrigger = trigger;
  trigger.classList.add("is-custom-select-open");
  trigger.setAttribute("aria-expanded", "true");
  positionPopover(trigger, popover);

  const onPointerDown = (ev: PointerEvent) => {
    const t = ev.target;
    if (!(t instanceof Node)) return;
    if (popover.contains(t)) return;
    const lbl = trigger.closest("label");
    if (trigger.contains(t) || (lbl && lbl.contains(t))) {
      closedOnPointerDownTrigger = trigger;
      closedOnPointerDownAt = nowMs();
      closeCustomSelect();
      return;
    }
    closeCustomSelect();
  };
  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      closeCustomSelect();
      trigger.focus();
    }
  };
  const onRelayout = () => {
    if (activePopover && activeTrigger) {
      if (!activeTrigger.isConnected) {
        closeCustomSelect();
        return;
      }
      positionPopover(activeTrigger, activePopover);
    }
  };

  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("resize", onRelayout);
  window.addEventListener("scroll", onRelayout, true);
  cleanupDocListeners = () => {
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("resize", onRelayout);
    window.removeEventListener("scroll", onRelayout, true);
  };
}

export function scanCustomSelects(root: ParentNode = document): void {
  // Only close an open popover if its trigger was removed from the live DOM (e.g. full studio re-render).
  // Scanning a sibling container or refreshing another dropdown in place must never dismiss an active menu.
  if (activeTrigger && !activeTrigger.isConnected) {
    closeCustomSelect();
  }

  const selects = Array.from(root.querySelectorAll<HTMLSelectElement>("select.input"));
  for (const selectEl of selects) {
    const existing = upgradedSelects.get(selectEl);
    if (existing) {
      existing.sync();
      continue;
    }
    if (selectEl.classList.contains("is-custom-upgraded")) continue;
    const parent = selectEl.parentElement;
    if (!parent) continue;

    const wrap = document.createElement("div");
    wrap.className = "custom-select-wrap";

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "input custom-select-trigger" + (selectEl.classList.contains("mono") ? " mono" : "");
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    trigger.disabled = selectEl.disabled;

    const labelSpan = document.createElement("span");
    labelSpan.className = "custom-select-trigger-label";
    const caretSpan = document.createElement("span");
    caretSpan.className = "custom-select-trigger-caret";
    caretSpan.setAttribute("aria-hidden", "true");
    trigger.append(labelSpan, caretSpan);

    // Place `trigger` BEFORE `selectEl` so any enclosing `<label>` associates with `trigger`
    // rather than targeting the hidden `<select>`.
    parent.insertBefore(wrap, selectEl);
    wrap.append(trigger, selectEl);
    selectEl.classList.add("is-custom-upgraded");
    selectEl.setAttribute("aria-hidden", "true");
    selectEl.tabIndex = -1;

    const sync = () => {
      const selOpt = selectEl.selectedOptions[0] || selectEl.options[selectEl.selectedIndex];
      const text = selOpt ? (selOpt.textContent || "").trim() : "";
      if (labelSpan.textContent !== text) {
        labelSpan.textContent = text;
      }
      trigger.title = text;
      trigger.disabled = selectEl.disabled;
    };
    sync();

    trigger.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      openCustomSelect(selectEl, trigger, sync);
    });
    selectEl.addEventListener("change", sync);

    const mo = new MutationObserver(sync);
    mo.observe(selectEl, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "class", "title", "value"],
    });

    upgradedSelects.set(selectEl, { wrap, trigger, sync });
  }
}
