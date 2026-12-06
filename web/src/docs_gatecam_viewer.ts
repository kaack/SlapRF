import { GateCamBenchmarkViewer, GateCamDatasetOption } from "./widgets/GateCamBenchmarkViewer";

function parseDatasetsAttr(raw: string | undefined): GateCamDatasetOption[] | undefined {
  if (!raw) return undefined;
  const out: GateCamDatasetOption[] = [];
  for (const part of raw.split("|")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const label = part.slice(0, eq).trim();
    const src = part.slice(eq + 1).trim();
    if (label && src) out.push({ label, src });
  }
  return out.length > 0 ? out : undefined;
}

function mountDocsGateCamViewers(): void {
  const hosts = document.querySelectorAll<HTMLElement>("[data-slaprf-gatecam-viewer]");
  hosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    const bundleUrl = host.dataset.bundleUrl || "";
    const datasets = parseDatasetsAttr(host.dataset.datasets);
    if (!bundleUrl && (!datasets || datasets.length === 0)) return;
    host.dataset.mounted = "1";
    new GateCamBenchmarkViewer(host, {
      title: host.dataset.viewerTitle || "GateCam 120 FPS Timing Verification",
      bundleUrl: bundleUrl || datasets![0].src,
      datasets,
    });
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountDocsGateCamViewers);
} else {
  mountDocsGateCamViewers();
}
