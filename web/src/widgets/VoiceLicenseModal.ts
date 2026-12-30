import { esc } from "../core/format";
import {
  acceptVoiceLicense,
  fetchVoiceLicenseDocument,
  getCachedVoiceLicenseDocument,
  hasAcceptedVoiceLicense,
  LicensedVoiceTarget,
  parseVoiceLicenseMarkdown,
  VoiceCreatorLink,
  VoiceLicenseDocument,
} from "../services/voice_license";

export interface VoiceLicenseModalOptions {
  /** Whether the voice model is already cached in OPFS on this device. */
  isCached?: boolean;
  /** Open in read-only review mode (e.g. from "About & license" link). */
  readOnly?: boolean;
  /** Invoked as soon as the hosted `.license.md` document is parsed (so dropdown labels can adopt `doc.voiceLabel`). */
  onLicenseLoaded?: (doc: VoiceLicenseDocument) => void;
  /** Invoked after the user clicks "I Agree & Download". */
  onAgree?: () => void | Promise<void>;
  /** Invoked if the user dismisses the modal without agreeing. */
  onCancel?: () => void;
}

let activeVoiceModalCleanup: (() => void) | null = null;

export function closeVoiceLicenseModal(): void {
  if (activeVoiceModalCleanup) {
    activeVoiceModalCleanup();
  }
}

function renderLinkIcon(kind: VoiceCreatorLink["kind"]): string {
  switch (kind) {
    case "github":
      return `<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.65 7.65 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>`;
    case "youtube":
      return `<svg viewBox="0 0 16 16" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M15.66 4.18a2.01 2.01 0 0 0-1.42-1.42C13 2.42 8 2.42 8 2.42s-5 0-6.24.34A2.01 2.01 0 0 0 .34 4.18C0 5.43 0 8 0 8s0 2.57.34 3.82a2.01 2.01 0 0 0 1.42 1.42c1.24.34 6.24.34 6.24.34s5 0 6.24-.34a2.01 2.01 0 0 0 1.42-1.42C16 10.57 16 8 16 8s0-2.57-.34-3.82zM6.4 10.4V5.6L10.56 8 6.4 10.4z"/></svg>`;
    case "patreon":
      return `<svg viewBox="0 0 16 16" width="12.5" height="12.5" fill="currentColor" aria-hidden="true"><rect x="1.5" y="1.5" width="2.4" height="13" rx="0.6"/><circle cx="10.2" cy="6.4" r="4.8"/></svg>`;
    default:
      return `<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><path d="M1.8 8h12.4M8 1.5c1.8 1.8 2.7 4 2.7 6.5S9.8 12.7 8 14.5C6.2 12.7 5.3 10.5 5.3 8S6.2 3.3 8 1.5z"/></svg>`;
  }
}

function renderDocumentBodyHtml(
  desc: LicensedVoiceTarget,
  doc: VoiceLicenseDocument,
  readOnly: boolean
): string {
  const hasCreatorCard = Boolean(
    doc.creator || doc.avatarUrl || doc.creatorBio || (doc.creatorLinks?.length ?? 0) > 0
  );

  const initials = (doc.creator || doc.voiceLabel)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  const creatorLinksHtml =
    doc.creatorLinks && doc.creatorLinks.length > 0
      ? `<div class="voice-license-creator-links">
          ${doc.creatorLinks
            .map(
              (lnk) =>
                `<a class="voice-license-chip-link" href="${esc(lnk.url)}" target="_blank" rel="noopener noreferrer">${renderLinkIcon(
                  lnk.kind
                )}<span>${esc(lnk.label)}</span></a>`
            )
            .join("")}
        </div>`
      : "";

  const creatorCardHtml = hasCreatorCard
    ? `<div class="voice-license-creator" data-vl-creator-card>
        <div class="voice-license-avatar-wrap">
          ${
            doc.avatarUrl
              ? `<img class="voice-license-avatar" src="${esc(doc.avatarUrl)}" alt="${esc(
                  doc.creator || doc.voiceLabel
                )}" loading="lazy" />`
              : `<span class="voice-license-avatar-fallback">${esc(initials)}</span>`
          }
        </div>
        <div class="voice-license-creator-info">
          <div class="voice-license-creator-top">
            <strong class="voice-license-creator-name">${esc(
              doc.creator || doc.voiceLabel
            )}</strong>
            <span class="voice-license-creator-badge">${esc(
              doc.creatorBadge || "Creator Voice"
            )}</span>
          </div>
          ${
            doc.creatorBio
              ? `<p class="voice-license-creator-bio">${esc(doc.creatorBio)}</p>`
              : ""
          }
          ${creatorLinksHtml}
        </div>
      </div>`
    : "";

  const sourceHref = doc.provenanceUrl?.trim() || desc.modelPath;
  const sourceText =
    doc.provenanceLabel?.trim() ||
    sourceHref.replace(/^https?:\/\//i, "").replace(/\/resolve\/main\/.*$/, "");

  const licUrl =
    doc.licenseSourceUrl ||
    desc.licenseUrl ||
    desc.modelPath.replace(/\.(?:onnx|gguf)$/i, ".license.md");
  const modelExtLabel = /\.gguf$/i.test(desc.modelPath) ? "Model (.gguf) ↗" : "Model (.onnx) ↗";

  const provenanceHtml = `
    <div class="voice-license-provenance" data-vl-provenance>
      <div class="voice-license-prov-main">
        <span class="voice-license-prov-kicker">Provenance:</span>
        <a
          class="voice-license-prov-source"
          href="${esc(sourceHref)}"
          target="_blank"
          rel="noopener noreferrer"
        >${esc(sourceText)}</a>
      </div>
      <div style="display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap;">
        <a
          class="voice-license-prov-dl"
          href="${esc(licUrl)}"
          target="_blank"
          rel="noopener noreferrer"
          data-vl-license-file
        >License (.md) ↗</a>
        <a
          class="voice-license-prov-dl"
          href="${esc(desc.modelPath)}"
          target="_blank"
          rel="noopener noreferrer"
          data-vl-direct-download
        >${esc(modelExtLabel)}</a>
      </div>
    </div>`;

  const sectionsHtml = doc.sections
    .map((sec) => {
      const paras = sec.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("");
      const bullets =
        sec.bullets && sec.bullets.length > 0
          ? `<ul>${sec.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`
          : "";
      const foot = sec.footnote
        ? `<p class="voice-license-footnote">${esc(sec.footnote)}</p>`
        : "";
      return `
        <section class="voice-license-section">
          <h4>${esc(sec.title)}</h4>
          ${paras}
          ${bullets}
          ${foot}
        </section>`;
    })
    .join("");

  const acceptedAlready = hasAcceptedVoiceLicense(desc);

  const leadHtml = doc.lead ? `<p class="voice-license-lead">${esc(doc.lead)}</p>` : "";

  return `
    ${creatorCardHtml}
    ${provenanceHtml}
    ${leadHtml}
    <div class="voice-license-scroll" tabindex="0" role="region" aria-label="Voice License Agreement Terms">
      ${sectionsHtml}
    </div>
    ${
      readOnly && acceptedAlready
        ? `<div class="voice-license-gate-note">
            <span>License v${esc(doc.version)} accepted on this device ✓</span>
          </div>`
        : ""
    }
  `;
}

export function openVoiceLicenseModal(
  desc: LicensedVoiceTarget,
  opts: VoiceLicenseModalOptions = {}
): void {
  if (activeVoiceModalCleanup) {
    activeVoiceModalCleanup();
  }

  const primaryLabel = opts.readOnly
    ? "Close"
    : opts.isCached
      ? "I Agree"
      : "I Agree & Download";

  let loadedDoc: VoiceLicenseDocument | null = getCachedVoiceLicenseDocument(desc.voiceId);
  if (!loadedDoc && desc.fallbackLicenseMarkdown && desc.fallbackLicenseMarkdown.trim().length > 20) {
    try {
      loadedDoc = parseVoiceLicenseMarkdown(
        desc.fallbackLicenseMarkdown,
        desc.name,
        desc.licenseUrl
      );
    } catch {
      loadedDoc = null;
    }
  }

  const backdrop = document.createElement("div");
  backdrop.className = "voice-license-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", loadedDoc?.title || "Voice License Agreement");
  backdrop.dataset.voiceLicenseModal = desc.voiceId;

  backdrop.innerHTML = `
    <div class="voice-license-modal" role="document">
      <div class="voice-license-head">
        <div class="voice-license-title-wrap">
          <h3 data-vl-title>${esc(loadedDoc?.title || "Voice License Agreement")}</h3>
          <span class="voice-license-version" data-vl-version>${
            loadedDoc ? `v${esc(loadedDoc.version)}` : ""
          }</span>
        </div>
        <button type="button" class="voice-license-close" data-vl-cancel aria-label="Close">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>
        </button>
      </div>

      <div class="voice-license-body" data-vl-body data-no-i18n>
        ${
          loadedDoc
            ? renderDocumentBodyHtml(desc, loadedDoc, Boolean(opts.readOnly))
            : `<p class="voice-license-lead">Loading hosted voice license…</p>`
        }
      </div>

      <div class="voice-license-foot">
        <button
          type="button"
          class="voice-license-btn voice-license-btn-ghost"
          data-vl-retry
          style="display: none;"
        >Retry</button>
        <div class="voice-license-foot-right">
          ${
            opts.readOnly
              ? ""
              : `<button type="button" class="voice-license-btn voice-license-btn-ghost" data-vl-cancel>Cancel</button>`
          }
          <button
            type="button"
            class="voice-license-btn voice-license-btn-primary"
            data-vl-agree
            ${loadedDoc || opts.readOnly ? "" : "disabled"}
          >${esc(primaryLabel)}</button>
        </div>
      </div>
    </div>
  `;

  let completed = false;
  let disposed = false;

  const detach = (triggerCancel: boolean): void => {
    disposed = true;
    window.removeEventListener("keydown", onKeyDown, true);
    if (backdrop.parentNode) {
      backdrop.parentNode.removeChild(backdrop);
    }
    if (activeVoiceModalCleanup === cleanupWithoutCancel) {
      activeVoiceModalCleanup = null;
    }
    if (triggerCancel && !completed && !opts.readOnly) {
      opts.onCancel?.();
    }
  };

  const cleanupWithoutCancel = (): void => detach(false);
  activeVoiceModalCleanup = cleanupWithoutCancel;

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      detach(true);
    }
  };
  window.addEventListener("keydown", onKeyDown, true);

  const titleEl = backdrop.querySelector<HTMLElement>("[data-vl-title]");
  const versionEl = backdrop.querySelector<HTMLElement>("[data-vl-version]");
  const bodyEl = backdrop.querySelector<HTMLElement>("[data-vl-body]");
  const retryBtn = backdrop.querySelector<HTMLButtonElement>("[data-vl-retry]");
  const agreeBtn = backdrop.querySelector<HTMLButtonElement>("[data-vl-agree]");

  const loadRemoteLicense = async (): Promise<void> => {
    if (retryBtn) retryBtn.style.display = "none";
    if (!loadedDoc && bodyEl) {
      bodyEl.innerHTML = `<p class="voice-license-lead">Loading hosted voice license…</p>`;
    }
    try {
      const doc = await fetchVoiceLicenseDocument(desc);
      if (disposed) return;
      loadedDoc = doc;
      if (doc.voiceLabel && desc.name === "Creator Voice (Offline)") {
        desc.name = doc.voiceLabel;
      }
      opts.onLicenseLoaded?.(doc);
      if (titleEl) titleEl.textContent = doc.title;
      if (versionEl) versionEl.textContent = `v${doc.version}`;
      if (bodyEl) {
        bodyEl.innerHTML = renderDocumentBodyHtml(desc, doc, Boolean(opts.readOnly));
      }
      if (agreeBtn) {
        agreeBtn.disabled = false;
        agreeBtn.focus();
      }
    } catch (err) {
      if (disposed) return;
      if (!loadedDoc) {
        const msg = err instanceof Error ? err.message : String(err);
        if (bodyEl) {
          bodyEl.innerHTML = `<div class="voice-license-error" data-vl-error>${esc(msg)}</div>`;
        }
        if (retryBtn) retryBtn.style.display = "inline-flex";
        if (agreeBtn && !opts.readOnly) agreeBtn.disabled = true;
      }
    }
  };

  void loadRemoteLicense();

  backdrop.addEventListener("click", (e) => {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    if (t === backdrop || t.closest("[data-vl-cancel]")) {
      detach(true);
      return;
    }
    if (t.closest("[data-vl-retry]")) {
      void loadRemoteLicense();
      return;
    }
    if (t.closest("[data-vl-agree]") && agreeBtn && !agreeBtn.disabled) {
      if (opts.readOnly) {
        completed = true;
        detach(false);
        return;
      }
      if (!loadedDoc) return;

      completed = true;
      agreeBtn.disabled = true;
      acceptVoiceLicense(desc, loadedDoc.version);
      Promise.resolve(opts.onAgree?.())
        .catch(() => undefined)
        .finally(() => detach(false));
    }
  });

  document.body.appendChild(backdrop);
  if (agreeBtn && !agreeBtn.disabled) {
    agreeBtn.focus();
  }
}
