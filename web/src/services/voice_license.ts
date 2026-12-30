import { getAndroidBridge } from "../core/android_bridge";

export const VOICE_LICENSES_STORAGE_KEY = "gate-timer.voice-licenses";
export const VOICE_LICENSE_DOCS_STORAGE_KEY = "gate-timer.voice-license-docs";

export interface VoiceCreatorLink {
  label: string;
  url: string;
  kind?: "github" | "website" | "youtube" | "patreon" | "link";
}

export interface VoiceLicenseSection {
  title: string;
  paragraphs: string[];
  bullets?: string[];
  footnote?: string;
}

export interface VoiceLicenseDocument {
  title: string;
  voiceLabel: string;
  version: string;
  creator?: string;
  creatorBadge?: string;
  avatarUrl?: string;
  creatorBio?: string;
  creatorLinks?: VoiceCreatorLink[];
  provenanceLabel?: string;
  provenanceUrl?: string;
  licenseSourceUrl?: string;
  lead: string;
  sections: VoiceLicenseSection[];
}

export interface AcceptedVoiceLicenseRecord {
  voiceId: string;
  version: string;
  acceptedAt: string;
}

export interface LicensedVoiceTarget {
  voiceId: string;
  name: string;
  modelPath: string;
  localModelPath?: string;
  requiresLicense?: boolean;
  licenseUrl?: string;
  fallbackLicenseMarkdown?: string;
}

type StoredLicenseMap = Record<string, AcceptedVoiceLicenseRecord>;
type StoredDocMap = Record<string, VoiceLicenseDocument>;

const memoryDocCache = new Map<string, VoiceLicenseDocument>();

function readRawPref(key: string): string | null {
  try {
    const local = localStorage.getItem(key);
    if (local) return local;
  } catch {
    // ignore storage access errors
  }
  try {
    const native = getAndroidBridge()?.getStringPref?.(key);
    if (native) return native;
  } catch {
    // ignore native bridge errors
  }
  return null;
}

function writeRawPref(key: string, serialized: string): void {
  try {
    localStorage.setItem(key, serialized);
  } catch {
    // ignore storage access errors
  }
  try {
    getAndroidBridge()?.setStringPref?.(key, serialized);
  } catch {
    // ignore native bridge errors
  }
}

export function loadAcceptedVoiceLicenses(): StoredLicenseMap {
  const raw = readRawPref(VOICE_LICENSES_STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: StoredLicenseMap = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        val &&
        typeof val === "object" &&
        typeof (val as AcceptedVoiceLicenseRecord).version === "string" &&
        typeof (val as AcceptedVoiceLicenseRecord).acceptedAt === "string"
      ) {
        out[key] = {
          voiceId: key,
          version: (val as AcceptedVoiceLicenseRecord).version,
          acceptedAt: (val as AcceptedVoiceLicenseRecord).acceptedAt,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function loadCachedLicenseDocs(): StoredDocMap {
  const raw = readRawPref(VOICE_LICENSE_DOCS_STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as StoredDocMap;
  } catch {
    return {};
  }
}

function saveCachedLicenseDoc(voiceId: string, doc: VoiceLicenseDocument): void {
  memoryDocCache.set(voiceId, doc);
  const map = loadCachedLicenseDocs();
  map[voiceId] = doc;
  writeRawPref(VOICE_LICENSE_DOCS_STORAGE_KEY, JSON.stringify(map));
}

export function getCachedVoiceLicenseDocument(voiceId: string): VoiceLicenseDocument | null {
  const mem = memoryDocCache.get(voiceId);
  if (mem) return mem;
  const disk = loadCachedLicenseDocs()[voiceId];
  if (disk) {
    memoryDocCache.set(voiceId, disk);
    return disk;
  }
  return null;
}

export function requiresVoiceLicense(
  desc: { requiresLicense?: boolean; licenseUrl?: string } | null | undefined
): boolean {
  return Boolean(desc?.requiresLicense || desc?.licenseUrl);
}

export function hasAcceptedVoiceLicense(
  desc:
    | {
        voiceId: string;
        requiresLicense?: boolean;
        licenseUrl?: string;
      }
    | null
    | undefined
): boolean {
  if (!desc || !requiresVoiceLicense(desc)) {
    return true;
  }
  const rec = loadAcceptedVoiceLicenses()[desc.voiceId];
  if (!rec) return false;
  const cachedDoc = getCachedVoiceLicenseDocument(desc.voiceId);
  if (cachedDoc && cachedDoc.version && rec.version !== cachedDoc.version) {
    return false;
  }
  return true;
}

export function acceptVoiceLicense(
  desc: { voiceId: string },
  version: string
): AcceptedVoiceLicenseRecord {
  const map = loadAcceptedVoiceLicenses();
  const record: AcceptedVoiceLicenseRecord = {
    voiceId: desc.voiceId,
    version: version.trim() || "1.0",
    acceptedAt: new Date().toISOString(),
  };
  map[desc.voiceId] = record;
  writeRawPref(VOICE_LICENSES_STORAGE_KEY, JSON.stringify(map));
  return record;
}

export function clearAcceptedVoiceLicenses(): void {
  memoryDocCache.clear();
  try {
    localStorage.removeItem(VOICE_LICENSES_STORAGE_KEY);
    localStorage.removeItem(VOICE_LICENSE_DOCS_STORAGE_KEY);
  } catch {
    // ignore storage access errors
  }
  try {
    getAndroidBridge()?.setStringPref?.(VOICE_LICENSES_STORAGE_KEY, "{}");
    getAndroidBridge()?.setStringPref?.(VOICE_LICENSE_DOCS_STORAGE_KEY, "{}");
  } catch {
    // ignore native bridge errors
  }
}

function toLicenseUrlFromModelPath(path: string): string {
  if (/\.onnx$/i.test(path)) {
    return path.replace(/\.onnx$/i, ".license.md");
  }
  if (/\.gguf$/i.test(path)) {
    return path.replace(/\.gguf$/i, ".license.md");
  }
  return `${path}.license.md`;
}

export function resolveVoiceLicenseUrls(
  desc: LicensedVoiceTarget,
  hostname: string = typeof window !== "undefined" ? window.location.hostname : "",
  pathname: string = typeof window !== "undefined" ? window.location.pathname : ""
): string[] {
  const urls: string[] = [];
  if (desc.licenseUrl) {
    urls.push(desc.licenseUrl);
  }
  const isLocalApp =
    (hostname === "127.0.0.1" || hostname === "localhost") &&
    !pathname.startsWith("/docs/") &&
    pathname !== "/docs";
  if (desc.localModelPath && isLocalApp) {
    const localLic = toLicenseUrlFromModelPath(desc.localModelPath);
    if (!urls.includes(localLic)) {
      urls.push(localLic);
    }
  }
  const remoteLic = toLicenseUrlFromModelPath(desc.modelPath);
  if (!urls.includes(remoteLic)) {
    urls.push(remoteLic);
  }
  return urls;
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
  }
  return trimmed;
}

/**
 * Parses a hosted `<voiceId>.license.md` file containing optional YAML frontmatter (`version`,
 * `creator`, `avatar`, `bio`, `provenance_label`, `provenance_url`, `lead`, `links`) and `##`
 * Markdown sections into a `VoiceLicenseDocument`.
 */
export function parseVoiceLicenseMarkdown(
  rawMd: string,
  fallbackVoiceName: string,
  licenseSourceUrl?: string
): VoiceLicenseDocument {
  const cleanLabel = fallbackVoiceName.trim();
  const normalized = rawMd.replace(/\r\n/g, "\n").trim();

  const scalars: Record<string, string> = {};
  const links: VoiceCreatorLink[] = [];
  let bodyMd = normalized;

  if (normalized.startsWith("---\n")) {
    const endIdx = normalized.indexOf("\n---", 4);
    if (endIdx > 0) {
      const fmBlock = normalized.slice(4, endIdx);
      bodyMd = normalized.slice(endIdx + 4).trim();

      let inLinks = false;
      let currentLink: Partial<VoiceCreatorLink> | null = null;
      const flushLink = (): void => {
        if (currentLink && currentLink.label && currentLink.url) {
          links.push({
            label: currentLink.label,
            url: currentLink.url,
            kind: currentLink.kind,
          });
        }
        currentLink = null;
      };

      for (const line of fmBlock.split("\n")) {
        if (!line.trim() || line.trim().startsWith("#")) continue;
        if (/^[a-zA-Z0-9_-]+\s*:/.test(line)) {
          flushLink();
          const colon = line.indexOf(":");
          const key = line.slice(0, colon).trim();
          const rest = line.slice(colon + 1).trim();
          if (key === "links" && !rest) {
            inLinks = true;
          } else {
            inLinks = false;
            scalars[key] = unquoteYamlScalar(rest);
          }
          continue;
        }
        if (inLinks) {
          const trimmed = line.trim();
          if (trimmed.startsWith("- ")) {
            flushLink();
            currentLink = {};
            const afterDash = trimmed.slice(2).trim();
            const cIdx = afterDash.indexOf(":");
            if (cIdx > 0) {
              const k = afterDash.slice(0, cIdx).trim();
              const v = unquoteYamlScalar(afterDash.slice(cIdx + 1));
              if (k === "label") currentLink.label = v;
              else if (k === "url") currentLink.url = v;
              else if (k === "kind") currentLink.kind = v as VoiceCreatorLink["kind"];
            }
          } else if (currentLink) {
            const cIdx = trimmed.indexOf(":");
            if (cIdx > 0) {
              const k = trimmed.slice(0, cIdx).trim();
              const v = unquoteYamlScalar(trimmed.slice(cIdx + 1));
              if (k === "label") currentLink.label = v;
              else if (k === "url") currentLink.url = v;
              else if (k === "kind") currentLink.kind = v as VoiceCreatorLink["kind"];
            }
          }
        }
      }
      flushLink();
    }
  }

  const sections: VoiceLicenseSection[] = [];
  let currentSec: VoiceLicenseSection | null = null;
  let paraLines: string[] = [];

  const flushParagraph = (): void => {
    if (currentSec && paraLines.length > 0) {
      currentSec.paragraphs.push(paraLines.join(" ").trim());
      paraLines = [];
    }
  };

  for (const rawLine of bodyMd.split("\n")) {
    const line = rawLine.trim();
    if (/^#{1,3}\s+/.test(line)) {
      flushParagraph();
      const heading = line.replace(/^#{1,3}\s+/, "").trim();
      currentSec = { title: heading, paragraphs: [] };
      sections.push(currentSec);
      continue;
    }
    if (!currentSec) {
      if (!line) continue;
      currentSec = { title: "License Terms", paragraphs: [] };
      sections.push(currentSec);
    }
    if (!line) {
      flushParagraph();
      continue;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      flushParagraph();
      if (!currentSec.bullets) currentSec.bullets = [];
      currentSec.bullets.push(line.slice(2).trim());
      continue;
    }
    if (line.startsWith(">")) {
      flushParagraph();
      const noteText = line.replace(/^>\s*/, "").trim();
      currentSec.footnote = currentSec.footnote ? `${currentSec.footnote} ${noteText}` : noteText;
      continue;
    }
    paraLines.push(line);
  }
  flushParagraph();

  if (sections.length === 0) {
    throw new Error("Hosted voice license document contained no readable terms.");
  }

  const resolvedVoiceLabel = scalars.creator
    ? /\(offline\)/i.test(scalars.creator)
      ? scalars.creator.trim()
      : `${scalars.creator.trim()} (Offline)`
    : cleanLabel;

  return {
    title: scalars.title || "Voice License Agreement",
    voiceLabel: resolvedVoiceLabel,
    version: scalars.version || "1.0",
    creator: scalars.creator || undefined,
    creatorBadge: scalars.badge || undefined,
    avatarUrl: scalars.avatar || undefined,
    creatorBio: scalars.bio || undefined,
    creatorLinks: links.length > 0 ? links : undefined,
    provenanceLabel: scalars.provenance_label || undefined,
    provenanceUrl: scalars.provenance_url || undefined,
    licenseSourceUrl,
    lead:
      scalars.lead === "none"
        ? ""
        : scalars.lead ||
          `Review and accept the creator voice license below before downloading "${resolvedVoiceLabel}" to your device.`,
    sections,
  };
}

export async function fetchVoiceLicenseDocument(
  desc: LicensedVoiceTarget
): Promise<VoiceLicenseDocument> {
  const candidates = resolveVoiceLicenseUrls(desc);
  let lastErr: unknown = null;
  let lastStatus = 0;

  for (const candidateUrl of candidates) {
    try {
      const res = await fetch(candidateUrl, { cache: "no-cache" });
      lastStatus = res.status;
      const ct = (res.headers.get("Content-Type") ?? "").toLowerCase();
      if (res.ok && !ct.includes("text/html")) {
        const rawText = await res.text();
        if (rawText.trim().length > 20) {
          const doc = parseVoiceLicenseMarkdown(rawText, desc.name, candidateUrl);
          saveCachedLicenseDoc(desc.voiceId, doc);
          return doc;
        }
      }
    } catch (err) {
      lastErr = err;
    }
  }

  const cached = getCachedVoiceLicenseDocument(desc.voiceId);
  if (cached) {
    return cached;
  }

  if (desc.fallbackLicenseMarkdown && desc.fallbackLicenseMarkdown.trim().length > 20) {
    const fallbackUrl = desc.licenseUrl || candidates[0];
    const doc = parseVoiceLicenseMarkdown(desc.fallbackLicenseMarkdown, desc.name, fallbackUrl);
    saveCachedLicenseDoc(desc.voiceId, doc);
    return doc;
  }

  if (lastErr instanceof Error && lastStatus === 0) {
    throw lastErr;
  }
  throw new Error(
    `Could not load hosted voice license (${lastStatus || "network error"}). Downloading is disabled until the license can be verified.`
  );
}
