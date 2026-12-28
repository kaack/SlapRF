/**
 * Standalone, 100% web-based SlapRF Link Radio Flasher modal for docs-site.
 * Reuses `docs-flasher.css` inside Shadow DOM (matching `docs_flasher.ts` 1:1) while staying
 * completely separate from the ESP32-C5 Gate Timer Flasher.
 */
import { icons } from "./core/icons";
import { initI18n, installDomI18nObserver, translateDomSubtree } from "./i18n";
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
.df-modal-body .flasher-device-more-row.rf-flash-options,
.flasher-device-more-row.rf-flash-options {
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-start;
  gap: 8px;
}
.rf-recovery-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 13px 15px;
  border-radius: 11px;
  border: 1px solid rgba(245, 158, 11, 0.38);
  background: rgba(245, 158, 11, 0.08);
  color: var(--text);
}
.rf-recovery-card.is-err {
  border-color: rgba(251, 113, 133, 0.42);
  background: rgba(251, 113, 133, 0.09);
}
.docs-flasher-theme-root[data-theme="light"] .rf-recovery-card {
  background: #fffbeb;
  border-color: #f59e0b;
}
.docs-flasher-theme-root[data-theme="light"] .rf-recovery-card.is-err {
  background: #fff1f2;
  border-color: #fb7185;
}
.rf-recovery-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}
.rf-recovery-title-wrap {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.rf-recovery-icon {
  display: inline-flex;
  color: var(--warn, #f59e0b);
  flex-shrink: 0;
}
.rf-recovery-card.is-err .rf-recovery-icon {
  color: var(--bad, #fb7185);
}
.rf-recovery-title {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
}
.rf-recovery-badges {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.rf-recovery-badges .badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.rf-recovery-steps {
  margin: 0;
  padding-left: 19px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--text-2);
}
.rf-recovery-term {
  position: relative;
  border-radius: 8px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(13, 17, 23, 0.72);
  color: #dbe4f0;
  overflow: hidden;
}
.docs-flasher-theme-root[data-theme="light"] .rf-recovery-term {
  border-color: rgba(15, 23, 42, 0.14);
  background: rgba(255, 255, 255, 0.88);
  color: #1e293b;
}
.rf-recovery-term-pre {
  margin: 0;
  padding: 9px 78px 9px 12px;
  font-family: var(--font-mono);
  font-size: 11.25px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 112px;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.rf-recovery-term-copy {
  position: absolute;
  top: 6px;
  right: 6px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(30, 41, 59, 0.88);
  color: #cbd5e1;
  font-family: inherit;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition: border-color 0.14s ease, color 0.14s ease, background-color 0.14s ease;
}
.rf-recovery-term-copy:hover {
  border-color: rgba(226, 232, 240, 0.55);
  background: rgba(51, 65, 85, 0.95);
  color: #ffffff;
}
.rf-recovery-term-copy.is-copied {
  border-color: rgba(52, 211, 153, 0.55);
  color: #34d399;
}
.docs-flasher-theme-root[data-theme="light"] .rf-recovery-term-copy {
  border-color: #cbd5e1;
  background: #f8fafc;
  color: #334155;
}
.docs-flasher-theme-root[data-theme="light"] .rf-recovery-term-copy:hover {
  border-color: #94a3b8;
  background: #f1f5f9;
  color: #0f172a;
}
.docs-flasher-theme-root[data-theme="light"] .rf-recovery-term-copy.is-copied {
  border-color: #10b981;
  background: #ecfdf5;
  color: #059669;
}
.rf-recovery-actions {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 2px;
}
.rf-recovery-actions a.btn {
  text-decoration: none;
}
.docs-flasher-theme-root[data-theme="light"] .rf-step-meter {
  background: rgba(15, 23, 42, 0.09);
}
.docs-flasher-theme-root[data-theme="light"] .flasher-progress .rf-step-fill {
  background: rgba(16, 185, 129, 0.78);
}
.docs-flasher-theme-root[data-theme="light"] .flasher-progress.is-flashing .rf-step-row.is-active .rf-step-fill {
  background-color: rgba(16, 185, 129, 0.84);
  background-image: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0) 0%,
    rgba(255, 255, 255, 0.45) 50%,
    rgba(255, 255, 255, 0) 100%
  );
  background-size: 180% 100%;
}
.docs-flasher-theme-root[data-theme="light"] .flasher-progress .rf-step-row.is-paused .rf-step-fill {
  background: rgba(245, 158, 11, 0.78);
}
.docs-flasher-theme-root[data-theme="light"] .rf-step-row.is-done .rf-step-val,
.docs-flasher-theme-root[data-theme="light"] .rf-step-check {
  color: #059669;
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
    installDomI18nObserver(wrap);
    translateDomSubtree(wrap);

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
        // Allow nested scrollable panels (such as `.rf-recovery-term-pre`) to scroll smoothly
        for (const node of path) {
          if (node === this.bodyEl) break;
          if (node instanceof HTMLElement && node.scrollHeight > node.clientHeight + 1) {
            const style = window.getComputedStyle(node);
            if (style.overflowY === "auto" || style.overflowY === "scroll") {
              const innerTop = node.scrollTop <= 0 && e.deltaY < 0;
              const innerBottom = node.scrollTop + node.clientHeight >= node.scrollHeight - 1 && e.deltaY > 0;
              if (!innerTop && !innerBottom) {
                return;
              }
              e.preventDefault();
              return;
            }
          }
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
    await initI18n({ baseUrl: "/docs/i18n", respectDocLang: true });
    await this.cssReady;
    this.ensureMounted();
    translateDomSubtree(this.backdrop);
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
