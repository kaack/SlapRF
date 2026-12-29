import { installCustomSelects } from "./core/custom_select";
import { installSettingsIntroCollapse } from "./core/settings_intro";
import { initAppTheme } from "./core/theme";
import { FlyApp } from "./fly/FlyApp";
import { initI18n, installDomI18nObserver, t, translateDomSubtree } from "./i18n";

const MIN_FLY_BOOT_LOADER_MS = 950;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function setFlyBootStatus(detail: string, pct?: number): void {
  const statusEl = document.getElementById("slaprf-boot-status");
  if (statusEl) statusEl.textContent = detail;
  if (pct !== undefined) {
    const fillEl = document.getElementById("slaprf-boot-fill");
    if (fillEl) fillEl.style.width = `${Math.max(5, Math.min(100, pct))}%`;
  }
}

function dismissFlyBootLoader(): void {
  const loader = document.getElementById("slaprf-boot-loader");
  if (!loader) return;
  loader.classList.add("is-ready");
}

async function bootFly(): Promise<void> {
  const bootStartMs = performance.now();
  const isEmbeddedSim =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has("simSlot");
  const loaderEl = document.getElementById("slaprf-boot-loader");
  if (isEmbeddedSim && loaderEl) {
    loaderEl.classList.add("is-ready");
    loaderEl.style.display = "none";
  }
  initAppTheme();
  await initI18n({ baseUrl: "../i18n" });
  if (loaderEl && !isEmbeddedSim) translateDomSubtree(loaderEl);

  setFlyBootStatus(t("boot.initializing_ui"), 28);
  installDomI18nObserver(document.body);
  installCustomSelects();
  installSettingsIntroCollapse();

  const root = document.getElementById("fly-app");
  if (!root) {
    dismissFlyBootLoader();
    return;
  }

  setFlyBootStatus(t("fly.boot_connecting_link"), 58);
  const app = new FlyApp(root);
  await app.start();

  const fastBoot = Boolean(
    (window as { __SLAPRF_E2E_FAST_BOOT__?: boolean }).__SLAPRF_E2E_FAST_BOOT__ ||
      new URLSearchParams(window.location.search).has("simSlot") ||
      new URLSearchParams(window.location.search).get("simFastBoot") === "1"
  );
  const elapsedMs = performance.now() - bootStartMs;
  const remainingMs = fastBoot ? 0 : Math.max(0, MIN_FLY_BOOT_LOADER_MS - elapsedMs);
  if (remainingMs > 0) {
    const half = remainingMs / 2;
    setFlyBootStatus(t("fly.boot_syncing_pilot"), 86);
    await sleep(half);
    setFlyBootStatus(t("fly.boot_ready"), 100);
    await sleep(half);
  } else {
    setFlyBootStatus(t("fly.boot_ready"), 100);
  }

  dismissFlyBootLoader();
}

bootFly().catch((err) => {
  console.error("Mobile Link failed to start:", err);
  setFlyBootStatus(`Startup error: ${err instanceof Error ? err.message : String(err)}`, 100);
  window.setTimeout(() => dismissFlyBootLoader(), 1200);
});
