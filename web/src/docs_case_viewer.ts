import { CaseVariantOption, CaseViewer3D } from "./widgets/CaseViewer3D";

function parseVariantsAttr(raw: string | undefined): CaseVariantOption[] | undefined {
  if (!raw) return undefined;
  // Format: "Label A=urlA|Label B=urlB"
  const out: CaseVariantOption[] = [];
  for (const part of raw.split("|")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const label = part.slice(0, eq).trim();
    const src = part.slice(eq + 1).trim();
    if (label && src) out.push({ label, src });
  }
  return out.length > 0 ? out : undefined;
}

function mountDocsCaseViewers(): void {
  const hosts = document.querySelectorAll<HTMLElement>("[data-slaprf-case-viewer]");
  hosts.forEach((host) => {
    if (host.dataset.mounted === "1") return;
    const modelUrl = host.dataset.modelUrl || "";
    if (!modelUrl) return;
    host.dataset.mounted = "1";
    new CaseViewer3D(host, {
      title: host.dataset.caseTitle || "SlapRF 3D Case",
      modelUrl: modelUrl,
      gerberUrl: host.dataset.gerberUrl || undefined,
      makerworldUrl: host.dataset.makerworldUrl || undefined,
      variants: parseVariantsAttr(host.dataset.variants),
    });
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountDocsCaseViewers);
} else {
  mountDocsCaseViewers();
}
