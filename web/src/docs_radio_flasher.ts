/**
 * Standalone, 100% web-based SlapRF Link Radio Flasher modal for docs-site.
 * Reuses `docs-flasher.css` inside Shadow DOM (matching `docs_flasher.ts` 1:1) while staying
 * completely separate from the ESP32-C5 Gate Timer Flasher.
 */
import { icons } from "./core/icons";
import { setFirmwareBaseDir } from "./services/esp_flasher";
import { RadioFlashTarget, RadioFlasher } from "./widgets/RadioFlasher";

const RADIO_FLASHER_EXTRA_CSS = `
.flasher-pass-input.is-masked-key:not(:placeholder-shown),
.flasher-pass-input[type="password"]:not(:placeholder-shown) {
  font-family: var(--font-mono);
  font-size: 17px;
  font-weight: 700;
  letter-spacing: 0.08em;
}
.rf-radio-filter-wrap {
  position: relative;
}
.rf-radio-filter-icon {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  display: inline-flex;
  align-items: center;
  color: var(--text-3);
  pointer-events: none;
}
.df-modal-body .rf-radio-filter-input,
.rf-radio-filter-input {
  width: 100%;
  height: 36px;
  padding-left: 34px;
  border-radius: 9px;
  font-size: 13px;
}
.docs-flasher-theme-root[data-theme="light"] .df-modal-body .rf-radio-filter-input {
  background: #ffffff;
  border-color: #cbd5e1;
}
.rf-radio-carousel-slot {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.rf-radio-carousel {
  padding: 0 26px;
}
.rf-radio-carousel .flasher-carousel-chevron.is-prev {
  left: -10px;
}
.rf-radio-carousel .flasher-carousel-chevron.is-next {
  right: -10px;
}
.rf-radio-carousel-track {
  grid-template-columns: unset;
  grid-auto-flow: column;
  grid-auto-columns: 100%;
}
.rf-radio-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-content: start;
  gap: 10px;
}
.df-modal-body .flasher-pictorial-card.rf-radio-card,
.flasher-pictorial-card.rf-radio-card {
  min-height: 0;
  padding: 12px 15px;
  gap: 4px;
}
.df-modal-body .rf-radio-card .flasher-pictorial-desc,
.rf-radio-card .flasher-pictorial-desc {
  min-height: 0;
}
.rf-radio-pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 26px;
}
.rf-radio-dots {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.rf-radio-dot {
  width: 7px;
  height: 7px;
  padding: 0;
  border-radius: 999px;
  border: none;
  background: var(--border-strong);
  cursor: pointer;
  transition: width 0.16s ease, background-color 0.16s ease;
}
.rf-radio-dot:hover:not(:disabled) {
  background: var(--text-3);
}
.rf-radio-dot.is-active {
  width: 18px;
  background: var(--accent);
}
.rf-radio-page-meta {
  font-size: 12px;
  color: var(--text-3);
}
.rf-radio-empty {
  padding: 36px 18px;
  border-radius: 12px;
  border: 1px dashed var(--border-strong);
}
.df-modal-body .flasher-tips {
  padding: 14px 18px;
  border-radius: 12px;
  background: #141922;
  border: 1px solid #262e3d;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--text-2);
}
.docs-flasher-theme-root[data-theme="light"] .df-modal-body .flasher-tips {
  background: #ffffff;
  border-color: #d5dde8;
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.05);
}
.df-modal-body .flasher-tips-head {
  font-size: 13.5px;
  margin-bottom: 8px;
  color: var(--text);
}
.df-modal-body .flasher-tips-list {
  gap: 6px;
}
.df-modal-body .flasher-tips-list strong {
  color: var(--text);
}
@media (max-width: 640px) {
  .rf-radio-grid { grid-template-columns: 1fr; }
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
    this.flasher = new RadioFlasher(this.flasherSlot, undefined, () => this.close());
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
