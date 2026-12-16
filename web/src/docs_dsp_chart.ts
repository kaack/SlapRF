import { DspFilterChart } from "./widgets/DspFilterChart";
import { RadioScheduleChart } from "./widgets/RadioScheduleChart";

function mountDocsDspCharts(): void {
  const hosts = document.querySelectorAll<HTMLElement>("[data-slaprf-dsp-chart]");
  hosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    host.dataset.mounted = "1";
    new DspFilterChart(host, {
      title: host.dataset.chartTitle || "How SlapRF Times a Gate Pass",
    });
  });

  const radioHosts = document.querySelectorAll<HTMLElement>("[data-slaprf-radio-chart]");
  radioHosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    host.dataset.mounted = "1";
    new RadioScheduleChart(host, {
      title: host.dataset.chartTitle || "One Radio Taking Turns: 20 ms Hub Cycle",
    });
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountDocsDspCharts);
} else {
  mountDocsDspCharts();
}
