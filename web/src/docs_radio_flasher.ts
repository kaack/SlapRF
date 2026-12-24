/**
 * Standalone, 100% web-based SlapRF Link Radio Flasher modal for docs-site.
 * Reuses `docs-flasher.css` inside Shadow DOM (matching `docs_flasher.ts` 1:1) while staying
 * completely separate from the ESP32-C5 Gate Timer Flasher.
 */
import { icons } from "./core/icons";
import { setFirmwareBaseDir } from "./services/esp_flasher";
import { RadioFlashTarget, RadioFlasher } from "./widgets/RadioFlasher";

const RADIO_FLASHER_EXTRA_CSS = `
.rf-pictorial-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 76px;
  border-radius: 10px;
  background: var(--bg);
  border: 1px solid var(--border);
  color: var(--accent);
}
.rf-steps-list {
  margin: 0;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--text-2);
  font-size: 13px;
  line-height: 1.5;
}
.rf-steps-list strong { color: var(--text); font-weight: 600; }
.rf-field-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.rf-label {
  font-size: 12px;
  color: var(--text-3);
  font-weight: 500;
}
.rf-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.rf-input-wrap {
  position: relative;
  display: flex;
  align-items: center;
}
.rf-input-wrap .input { width: 100%; }
.rf-input-wrap.has-one .input { padding-right: 34px; }
.rf-input-wrap.has-two .input { padding-right: 62px; }
.rf-input-wrap .input[type="password"]:not(:placeholder-shown) {
  font-family: var(--font-mono);
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.08em;
}
.rf-inline-actions {
  position: absolute;
  right: 5px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.rf-inline-btn {
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
}
.rf-inline-btn[hidden] { display: none; }
.rf-inline-btn:hover { background: var(--surface-3); color: var(--text); }
.rf-hint {
  font-size: 11.5px;
  color: var(--text-3);
}
.rf-seg-btn {
  height: 28px;
  padding: 0 11px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-2);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}
.rf-seg-btn.is-active {
  background: var(--surface-3);
  color: var(--text);
}
.rf-summary {
  border: 1px solid var(--border);
  border-radius: var(--radius-md, 10px);
  background: var(--bg);
  overflow: hidden;
}
.rf-summary-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  font-size: 12.5px;
  border-top: 1px solid var(--border);
}
.rf-summary-row:first-child { border-top: 0; }
.rf-summary-row > span:first-child { color: var(--text-3); }
.rf-summary-row > span:last-child { color: var(--text); text-align: right; }
.rf-notice {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: var(--radius-md, 10px);
  background: var(--surface-2);
  border: 1px solid var(--border);
  font-size: 12.5px;
  color: var(--text-2);
}
.rf-notice-ok {
  border-color: rgba(52, 211, 153, 0.28);
  color: var(--text);
}
.rf-notice-err {
  flex-direction: column;
  gap: 2px;
}
.rf-notice-title {
  font-weight: 600;
  color: var(--bad, #f87171);
  font-size: 12px;
}
@media (max-width: 640px) {
  .rf-grid-2 { grid-template-columns: 1fr; }
}
`;

function syncTheme(shadowWrap: HTMLElement): void {
  const isDark = document.documentElement.classList.contains("dark");
  shadowWrap.dataset.theme = isDark ? "dark" : "light";
}

class DocsRadioFlasherModal {
  private readonly host: HTMLElement;
  private readonly backdrop: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly flasherSlot: HTMLElement;
  private readonly cssReady: Promise<void>;
  private isOpen = false;
  private flasher: RadioFlasher | null = null;

  constructor(fwBase: string, cssUrl: string) {
    setFirmwareBaseDir(fwBase);

    this.host = document.createElement("div");
    this.host.id = "slaprf-docs-radio-flasher-modal-host";
    document.body.appendChild(this.host);

    const shadow = this.host.attachShadow({ mode: "open" });

    const guardStyle = document.createElement("style");
    guardStyle.textContent =
      ":host{position:fixed;inset:0;width:0;height:0;overflow:visible;z-index:9999;pointer-events:none}" +
      ".df-modal-backdrop:not([data-open='true']){display:none!important;opacity:0!important;visibility:hidden!important;pointer-events:none!important}";
    shadow.appendChild(guardStyle);

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = cssUrl;
    this.cssReady = new Promise<void>((resolve) => {
      link.onload = () => resolve();
      link.onerror = () => resolve();
    });
    shadow.appendChild(link);

    const extraStyle = document.createElement("style");
    extraStyle.textContent = RADIO_FLASHER_EXTRA_CSS;
    shadow.appendChild(extraStyle);

    const wrap = document.createElement("div");
    wrap.className = "docs-flasher-theme-root";
    syncTheme(wrap);

    const tpl = document.getElementById("slaprf-docs-radio-flasher-template") as HTMLTemplateElement | null;
    if (tpl) {
      wrap.appendChild(tpl.content.cloneNode(true));
    }

    const iconSlot = wrap.querySelector<HTMLElement>('[data-df-icon="1"]');
    if (iconSlot) iconSlot.innerHTML = icons.wifi(18);

    const closeBtn = wrap.querySelector<HTMLElement>('[data-df-close="1"]');
    if (closeBtn) closeBtn.innerHTML = icons.close(16);

    shadow.appendChild(wrap);

    this.backdrop = wrap.querySelector<HTMLElement>(".df-modal-backdrop")!;
    this.bodyEl = wrap.querySelector<HTMLElement>(".df-modal-body")!;
    this.flasherSlot = wrap.querySelector<HTMLElement>('[data-slot="radio-flasher"]')!;

    this.backdrop.addEventListener("click", (e) => {
      const target = e.target as HTMLElement;
      if (target.closest("[data-df-close]")) {
        if (!this.isFlashingBusy()) this.close();
        return;
      }
      if (target === this.backdrop && !this.isFlashingBusy()) {
        this.close();
      }
    });

    this.backdrop.addEventListener(
      "wheel",
      (e) => {
        if (!this.isOpen) return;
        const path = e.composedPath();
        if (!path.includes(this.bodyEl)) {
          e.preventDefault();
          return;
        }
        const { scrollTop, scrollHeight, clientHeight } = this.bodyEl;
        const atTop = scrollTop <= 0 && e.deltaY < 0;
        const atBottom = scrollTop + clientHeight >= scrollHeight - 1 && e.deltaY > 0;
        if (scrollHeight <= clientHeight || atTop || atBottom) {
          e.preventDefault();
        }
      },
      { passive: false }
    );

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.isOpen && !this.isFlashingBusy()) {
        e.preventDefault();
        this.close();
      }
    });

    new MutationObserver(() => syncTheme(wrap)).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
  }

  private isFlashingBusy(): boolean {
    return this.flasher?.isBusy() || !!this.flasherSlot.querySelector(".flasher-progress.is-flashing");
  }

  private ensureMounted(): void {
    if (this.flasher) return;
    this.flasher = new RadioFlasher(this.flasherSlot);
  }

  public async open(initialTarget?: RadioFlashTarget): Promise<void> {
    await this.cssReady;
    this.ensureMounted();
    this.flasher?.setTarget(initialTarget);
    this.isOpen = true;
    this.backdrop.dataset.open = "true";
  }

  public close(): void {
    this.isOpen = false;
    this.backdrop.dataset.open = "false";
    if (
      window.location.hash === "#open-radio-flasher" ||
      window.location.hash === "#open-radio-flasher-backpack" ||
      window.location.hash === "#open-radio-flasher-lua"
    ) {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }
}

function parseTargetAttr(raw: string | undefined | null): RadioFlashTarget | undefined {
  if (raw === "backpack" || raw === "lua") return raw;
  return undefined;
}

function initDocsRadioFlasher(): void {
  const cfgEl = document.querySelector<HTMLElement>("[data-slaprf-radio-flasher-config]");
  const fwBase = cfgEl?.dataset.firmwareBase || "/docs/firmware";
  const cssUrl = cfgEl?.dataset.cssUrl || "/docs/js/docs-flasher.css";

  let modal: DocsRadioFlasherModal | null = null;
  const getModal = () => {
    if (!modal) modal = new DocsRadioFlasherModal(fwBase, cssUrl);
    return modal;
  };

  if (
    document.querySelector(
      '[data-open-docs-radio-flasher], a[href$="#open-radio-flasher"], a[href$="#open-radio-flasher-backpack"], a[href$="#open-radio-flasher-lua"]'
    )
  ) {
    getModal();
  }

  document.addEventListener("click", (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const trigger = target.closest<HTMLElement>(
      '[data-open-docs-radio-flasher], a[href$="#open-radio-flasher"], a[href$="#open-radio-flasher-backpack"], a[href$="#open-radio-flasher-lua"]'
    );
    if (trigger) {
      e.preventDefault();
      const href = trigger.getAttribute("href") || "";
      const chosen =
        parseTargetAttr(trigger.dataset.radioTarget) ||
        (href.endsWith("#open-radio-flasher-backpack")
          ? "backpack"
          : href.endsWith("#open-radio-flasher-lua")
            ? "lua"
            : undefined);
      void getModal().open(chosen);
    }
  });

  if (window.location.hash === "#open-radio-flasher-backpack") {
    void getModal().open("backpack");
  } else if (window.location.hash === "#open-radio-flasher-lua") {
    void getModal().open("lua");
  } else if (window.location.hash === "#open-radio-flasher") {
    void getModal().open();
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initDocsRadioFlasher);
} else {
  initDocsRadioFlasher();
}
