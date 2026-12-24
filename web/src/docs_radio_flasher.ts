/**
 * Standalone, 100% web-based SlapRF Link Radio Flasher entry point for docs-site.
 * Mounts `<div data-slaprf-radio-flasher="1">` inside an isolated Shadow DOM using verbatim
 * SlapRF design tokens (web/styles/tokens.css) so dark and light themes match automatically.
 */
import { setFirmwareBaseDir } from "./services/esp_flasher";
import { RadioFlashTarget, RadioFlasher } from "./widgets/RadioFlasher";

// Tokens copied verbatim from web/styles/tokens.css so Shadow DOM stays 100% self-contained.
const RADIO_FLASHER_CSS = `
:host {
  display: block;
  margin: 18px 0 24px;
}
.rf-theme-root {
  --bg: #0c0d10;
  --surface: #12141a;
  --surface-2: #191c24;
  --surface-3: #222631;
  --border: rgba(255, 255, 255, 0.08);
  --border-strong: rgba(255, 255, 255, 0.14);
  --text: #f3f5f8;
  --text-2: #a4acb9;
  --text-3: #6c7382;
  --accent: #d4ff3a;
  --accent-line: rgba(212, 255, 58, 0.42);
  --good: #34d399;
  --good-bg: rgba(52, 211, 153, 0.12);
  --bad: #f87171;
  --radius-md: 10px;
  --radius-lg: 14px;
  --font-sans: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --font-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  font-family: var(--font-sans);
  font-size: 13px;
  color: var(--text);
  line-height: 1.5;
  box-sizing: border-box;
}
.rf-theme-root[data-theme="light"] {
  --bg: #f6f7f9;
  --surface: #ffffff;
  --surface-2: #f1f3f6;
  --surface-3: #e7ebf0;
  --border: rgba(15, 23, 42, 0.10);
  --border-strong: rgba(15, 23, 42, 0.18);
  --text: #111827;
  --text-2: #4b5563;
  --text-3: #6b7280;
  --accent: #2563eb;
  --accent-line: rgba(37, 99, 235, 0.35);
  --good: #059669;
  --good-bg: rgba(5, 150, 105, 0.10);
  --bad: #dc2626;
}
.rf-theme-root *, .rf-theme-root *::before, .rf-theme-root *::after { box-sizing: border-box; }
.mono { font-family: var(--font-mono); }

.rf-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
}
.rf-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  background: var(--surface-2);
  border-bottom: 1px solid var(--border);
  border-radius: calc(var(--radius-lg) - 1px) calc(var(--radius-lg) - 1px) 0 0;
}
.rf-card-head h2 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text);
}
.rf-card-body {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.rf-desc {
  margin: 0;
  color: var(--text-2);
  font-size: 12.5px;
}

.badge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 5px;
  font-size: 11px;
  font-weight: 500;
  background: var(--surface-3);
  color: var(--text-2);
  border: 1px solid var(--border);
}

.rf-choice-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.rf-choice-card {
  display: flex;
  align-items: center;
  gap: 12px;
  text-align: left;
  padding: 14px;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  border: 1px solid var(--border-strong);
  color: var(--text);
  cursor: pointer;
  font: inherit;
  transition: border-color 120ms ease, background 120ms ease;
}
.rf-choice-card:hover {
  background: var(--surface-3);
  border-color: var(--accent-line);
}
.rf-choice-icon {
  flex: none;
  width: 38px;
  height: 38px;
  border-radius: 9px;
  background: var(--bg);
  border: 1px solid var(--border);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--accent);
}
.rf-choice-body { flex: 1; min-width: 0; }
.rf-choice-title { font-size: 13.5px; font-weight: 600; color: var(--text); margin-bottom: 3px; }
.rf-choice-sub { font-size: 12px; color: var(--text-2); line-height: 1.45; }
.rf-choice-arrow { flex: none; color: var(--text-3); display: inline-flex; }

.rf-steps-list {
  margin: 0;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--text-2);
  font-size: 12.5px;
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
.input {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border-radius: 8px;
  background: var(--bg);
  border: 1px solid var(--border-strong);
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  outline: none;
}
.input:focus { border-color: var(--accent-line); }
.rf-input-wrap.has-one .input { padding-right: 34px; }
.rf-input-wrap.has-two .input { padding-right: 62px; }
.input[type="password"]:not(:placeholder-shown) {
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

.segmented {
  display: inline-flex;
  align-self: flex-start;
  padding: 2px;
  border-radius: 8px;
  background: var(--bg);
  border: 1px solid var(--border);
  gap: 2px;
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
  border-radius: var(--radius-md);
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

.rf-progress {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  border: 1px solid var(--border);
}
.rf-progress-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
  color: var(--text-2);
}
.rf-meter {
  height: 6px;
  border-radius: 999px;
  background: var(--bg);
  overflow: hidden;
}
.rf-meter-fill {
  height: 100%;
  background: var(--accent);
  transition: width 120ms linear;
}

.rf-notice {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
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
  color: var(--bad);
  font-size: 12px;
}
.dot {
  flex: none;
  width: 8px;
  height: 8px;
  margin-top: 5px;
  border-radius: 50%;
  background: var(--text-3);
}
.dot.is-live.tone-good {
  background: var(--good);
  box-shadow: 0 0 8px rgba(52, 211, 153, 0.6);
}

.rf-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 2px;
}
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--border-strong);
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}
.btn:hover:not(:disabled) { background: var(--surface-3); }
.btn:disabled { opacity: 0.45; cursor: not-allowed; }
.btn-armed {
  background: var(--surface-3);
}
.btn-armed svg { color: var(--accent); }

@media (max-width: 640px) {
  .rf-choice-grid, .rf-grid-2 { grid-template-columns: 1fr; }
}
`;

function syncTheme(wrap: HTMLElement): void {
  const isDark = document.documentElement.classList.contains("dark");
  wrap.dataset.theme = isDark ? "dark" : "light";
}

function mountRadioFlashers(): void {
  const hosts = document.querySelectorAll<HTMLElement>('[data-slaprf-radio-flasher="1"]');
  if (!hosts.length) return;

  const wraps: HTMLElement[] = [];
  hosts.forEach((host) => {
    if (host.dataset.rfMounted === "1") return;
    host.dataset.rfMounted = "1";
    const fwBase = host.dataset.firmwareBase;
    if (fwBase) setFirmwareBaseDir(fwBase);
    const initialTarget = (host.dataset.target || "") as RadioFlashTarget | "";

    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = RADIO_FLASHER_CSS;
    shadow.appendChild(style);

    const wrap = document.createElement("div");
    wrap.className = "rf-theme-root";
    syncTheme(wrap);
    shadow.appendChild(wrap);
    wraps.push(wrap);

    const slot = document.createElement("div");
    wrap.appendChild(slot);
    new RadioFlasher(slot, initialTarget === "backpack" || initialTarget === "lua" ? initialTarget : undefined);
  });

  if (wraps.length) {
    const obs = new MutationObserver(() => wraps.forEach(syncTheme));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountRadioFlashers);
} else {
  mountRadioFlashers();
}
