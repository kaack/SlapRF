import { initI18n, installDomI18nObserver, translateDomSubtree } from "./i18n";
import { DspFilterChart } from "./widgets/DspFilterChart";
import { RadioScheduleChart, TdmaSlotChart } from "./widgets/RadioScheduleChart";
import { SweepPingPongChart } from "./widgets/SweepPingPongChart";

async function mountDocsDspCharts(): Promise<void> {
  await initI18n({ baseUrl: "/docs/i18n", respectDocLang: true });
  installDomI18nObserver(document.body);
  const hosts = document.querySelectorAll<HTMLElement>("[data-slaprf-dsp-chart]");
  hosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    host.dataset.mounted = "1";
    new DspFilterChart(host, {
      title: host.dataset.chartTitle || "How SlapRF Times a Gate Pass",
    });
    translateDomSubtree(host);
  });

  const radioHosts = document.querySelectorAll<HTMLElement>("[data-slaprf-radio-chart]");
  radioHosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    host.dataset.mounted = "1";
    const rawMode = (host.dataset.chartMode || "").trim();
    const fixedMode =
      rawMode === "usb" || rawMode === "eth" || rawMode === "wifi" || rawMode === "ble"
        ? rawMode
        : undefined;
    new RadioScheduleChart(host, {
      title: host.dataset.chartTitle || "One Radio Taking Turns: 20 ms Cycle",
      fixedMode,
    });
    translateDomSubtree(host);
  });

  const tdmaHosts = document.querySelectorAll<HTMLElement>("[data-slaprf-tdma-chart]");
  tdmaHosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    host.dataset.mounted = "1";
    new TdmaSlotChart(host, {
      title: host.dataset.chartTitle || "Zoomed In: 3.0 ms Spoke TDMA Window (7.0 to 10.0 ms)",
    });
    translateDomSubtree(host);
  });

  const sweepHosts = document.querySelectorAll<HTMLElement>("[data-slaprf-sweep-chart]");
  sweepHosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    host.dataset.mounted = "1";
    new SweepPingPongChart(host, {
      title: host.dataset.chartTitle || "4-Pilot Heat: Inside One 7.0 ms 5.8 GHz Sweep",
    });
    translateDomSubtree(host);
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => void mountDocsDspCharts());
} else {
  void mountDocsDspCharts();
}
