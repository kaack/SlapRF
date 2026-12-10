import { DspFilterChart } from "./widgets/DspFilterChart";

function mountDocsDspCharts(): void {
  const hosts = document.querySelectorAll<HTMLElement>("[data-slaprf-dsp-chart]");
  hosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    host.dataset.mounted = "1";
    new DspFilterChart(host, {
      title: host.dataset.chartTitle || "How SlapRF Times a Gate Pass",
    });
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountDocsDspCharts);
} else {
  mountDocsDspCharts();
}
