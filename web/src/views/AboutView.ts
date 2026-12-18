import { Component } from "../core/component";
import { esc } from "../core/format";
import { icons } from "../core/icons";
import { ApiClient } from "../services/api_client";
import { AppStore } from "../state/store";

interface AboutBuildInfo {
  frontendVersion?: string;
  releaseTag?: string;
  commitHash?: string;
  branchName?: string;
  licenseSummary?: string;
  licenseFairSource?: string;
  licenseGpl?: string;
}

declare const __SLAPRF_ABOUT_INFO__: AboutBuildInfo | undefined;

const BUILD_INFO: AboutBuildInfo =
  typeof __SLAPRF_ABOUT_INFO__ !== "undefined" && __SLAPRF_ABOUT_INFO__
    ? __SLAPRF_ABOUT_INFO__
    : {};

function formatCanonicalVersion(releaseTag?: string, commitHash?: string): string {
  const cleanTag = (releaseTag || "").trim().replace(/(?:\+dirty|-dirty)$/, "");
  if (/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(cleanTag) && !cleanTag.startsWith("v0.0.0-")) {
    return cleanTag.startsWith("v") ? cleanTag : `v${cleanTag}`;
  }
  const base = cleanTag || "(devel)";
  const shortSha = (commitHash || "").trim().substring(0, 7);
  return shortSha && shortSha !== "unknown" ? `${base}-${shortSha}` : base;
}

let cachedBackendVersion = formatCanonicalVersion(BUILD_INFO.releaseTag, BUILD_INFO.commitHash);
let backendVersionRequested = false;

export function preloadAboutVersion(api: ApiClient): void {
  if (backendVersionRequested) return;
  backendVersionRequested = true;
  void api
    .getVersionInfo()
    .then((info) => {
      if (info && (info.release_tag || info.commit_hash)) {
        cachedBackendVersion = formatCanonicalVersion(info.release_tag, info.commit_hash);
      }
    })
    .catch(() => undefined);
}

const DEFAULT_LICENSE_SUMMARY = `This work is dual-licensed under "GNU General Public License, version 3"
and "Fair Source License, version 0.9"  (or any later version).

You can choose between one of them if you use this work.`;

const PAYPAL_DONATE_URL = "https://www.paypal.com/donate/?hosted_button_id=TRHRYKMZ8SM8W";
const YOUTUBE_CHANNEL_URL = "https://www.youtube.com/@oneeyefpv";
const SLAPRF_YOUTUBE_URL = "https://www.youtube.com/@SlapRF";
const GITHUB_REPO_URL = "https://github.com/kaack/SlapRF";

function renderGitHubIconSvg(): string {
  return `
    <svg class="about-yt-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.18-3.09-.12-.29-.51-1.46.11-3.04 0 0 .97-.31 3.17 1.18a11.02 11.02 0 0 1 5.78 0c2.2-1.49 3.16-1.18 3.16-1.18.63 1.58.24 2.75.12 3.04.74.81 1.18 1.83 1.18 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.79-.01 3.17 0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>`;
}

function renderYouTubeIconSvg(gradId = "slaprf_yt_grad"): string {
  return `
    <svg class="about-yt-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 22" width="26" height="18" aria-hidden="true">
      <g transform="matrix(0.4727260172367096, 0, 0, 0.4727260172367096, -226.33656311035156, -159.36195373535156)">
        <g transform="matrix(0.062132, 0, 0, 0.062132, 480.657104, 338.148163)">
          <linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="512.5" y1="719.7" x2="512.5" y2="1.2" gradientTransform="matrix(1 0 0 -1 0 721)">
            <stop offset="0" stop-color="#E52D27" />
            <stop offset="1" stop-color="#BF171D" />
          </linearGradient>
          <path fill="url(#${gradId})" d="M1013,156.3c0,0-10-70.4-40.6-101.4C933.6,14.2,890,14,870.1,11.6C727.1,1.3,512.7,1.3,512.7,1.3 h-0.4c0,0-214.4,0-357.4,10.3C135,14,91.4,14.2,52.6,54.9C22,85.9,12,156.3,12,156.3S1.8,238.9,1.8,321.6v77.5 C1.8,481.8,12,564.4,12,564.4s10,70.4,40.6,101.4c38.9,40.7,89.9,39.4,112.6,43.7c81.7,7.8,347.3,10.3,347.3,10.3 s214.6-0.3,357.6-10.7c20-2.4,63.5-2.6,102.3-43.3c30.6-31,40.6-101.4,40.6-101.4s10.2-82.7,10.2-165.3v-77.5 C1023.2,238.9,1013,156.3,1013,156.3z M407,493V206l276,144L407,493z" />
        </g>
        <path fill="#FFFFFF" d="M 505.945 368.779 L 523.094 359.895 L 505.945 350.947 L 505.945 368.779 Z" />
        <path opacity="0.12" fill="#420000" d="M 505.945 350.947 L 520.981 360.988 L 523.094 359.895 L 505.945 350.947 Z" />
      </g>
    </svg>`;
}

function renderPayPalIconSvg(): string {
  return `
    <svg class="about-paypal-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 338.667 89.785" width="96" height="24" aria-hidden="true">
      <g transform="translate(936.898 -21.779)">
        <path d="M-828.604 39.734c-.697 0-1.289.506-1.398 1.195l-8.068 51.165a1.31 1.31 0 0 0 1.294 1.513h9.568c.696 0 1.289-.507 1.398-1.195l2.37-15.025c.108-.688.701-1.195 1.398-1.195h8.699c10.164 0 18.792-7.416 20.368-17.465 1.589-10.134-6.328-18.971-17.549-18.993zm9.301 11.422h6.96c5.73 0 7.596 3.381 7.006 7.12-.59 3.747-3.488 6.507-9.031 6.507h-7.084zm45.788 3.478c-2.416.009-5.196.504-8.317 1.804-7.159 2.984-10.597 9.151-12.057 13.647 0 0-4.647 13.717 5.852 21.253 0 0 9.737 7.255 20.698-.447l-.189 1.203a1.31 1.31 0 0 0 1.292 1.513h9.083c.697 0 1.289-.507 1.398-1.195l5.525-35.038a1.31 1.31 0 0 0-1.292-1.515h-9.083c-.697 0-1.29.507-1.398 1.195l-.297 1.886s-3.967-4.333-11.216-4.306zm.297 11.067c1.043 0 1.997.144 2.853.419 3.919 1.258 6.141 5.023 5.498 9.104-.793 5.025-4.914 8.725-10.199 8.725-1.042 0-1.996-.143-2.853-.418-3.918-1.258-6.154-5.023-5.511-9.104.793-5.025 4.927-8.727 10.212-8.727z" fill="#003087" />
        <path d="M-697.804 39.734c-.697 0-1.289.506-1.398 1.195l-8.068 51.165a1.31 1.31 0 0 0 1.294 1.513h9.568c.696 0 1.289-.507 1.398-1.195l2.37-15.025c.108-.688.701-1.195 1.398-1.195h8.699c10.164 0 18.791-7.416 20.366-17.465 1.59-10.134-6.326-18.971-17.547-18.993zm9.301 11.422h6.96c5.73 0 7.596 3.381 7.006 7.12-.59 3.747-3.487 6.507-9.031 6.507h-7.084zm45.787 3.478c-2.416.009-5.196.504-8.317 1.804-7.159 2.984-10.597 9.151-12.057 13.647 0 0-4.645 13.717 5.854 21.253 0 0 9.735 7.255 20.697-.447l-.189 1.203a1.31 1.31 0 0 0 1.294 1.513h9.082c.697 0 1.289-.507 1.398-1.195l5.527-35.038a1.31 1.31 0 0 0-1.294-1.515h-9.083c-.697 0-1.29.507-1.398 1.195l-.297 1.886s-3.967-4.333-11.216-4.306zm.297 11.067c1.043 0 1.997.144 2.853.419 3.919 1.258 6.141 5.023 5.498 9.104-.793 5.025-4.914 8.725-10.199 8.725-1.042 0-1.996-.143-2.853-.418-3.918-1.258-6.154-5.023-5.511-9.104.793-5.025 4.927-8.727 10.212-8.727z" fill="#0070e0" />
        <path d="M-745.92 55.859c-.72 0-1.232.703-1.012 1.388l9.958 30.901-9.004 14.562c-.437.707.071 1.62.902 1.62h10.642a1.77 1.77 0 0 0 1.513-.854l27.811-46.007c.427-.707-.083-1.611-.909-1.611h-10.641a1.77 1.77 0 0 0-1.522.869l-10.947 18.482-5.557-18.345c-.181-.597-.732-1.006-1.355-1.006z" fill="#003087" />
        <path d="M-609.107 39.734c-.696 0-1.289.507-1.398 1.195l-8.07 51.163a1.31 1.31 0 0 0 1.294 1.515h9.568c.696 0 1.289-.507 1.398-1.195l8.068-51.165a1.31 1.31 0 0 0-1.292-1.513z" fill="#0070e0" />
        <path d="M-908.37 39.734a2.59 2.59 0 0 0-2.556 2.185l-4.247 26.936c.198-1.258 1.282-2.185 2.556-2.185h12.445c12.525 0 23.153-9.137 25.095-21.519a20.76 20.76 0 0 0 .245-2.793c-3.183-1.669-6.922-2.624-11.019-2.624z" fill="#001c64" />
        <path d="M-874.832 42.359a20.76 20.76 0 0 1-.245 2.793c-1.942 12.382-12.571 21.519-25.095 21.519h-12.445c-1.273 0-2.358.926-2.556 2.185l-3.905 24.752-2.446 15.528a2.1 2.1 0 0 0 2.075 2.43h13.508a2.59 2.59 0 0 0 2.556-2.185l3.558-22.567a2.59 2.59 0 0 1 2.558-2.185h7.953c12.525 0 23.153-9.137 25.095-21.519 1.379-8.788-3.047-16.784-10.611-20.75z" fill="#0070e0" />
        <path d="M-923.716 21.779c-1.273 0-2.358.926-2.556 2.183l-10.6 67.216c-.201 1.276.785 2.43 2.077 2.43h15.719l3.903-24.752 4.247-26.936a2.59 2.59 0 0 1 2.556-2.185h22.519c4.098 0 7.836.956 11.019 2.624.218-11.273-9.084-20.58-21.873-20.58z" fill="#003087" />
      </g>
    </svg>`;
}

export class AboutView extends Component {
  private readonly store: AppStore;
  private readonly api: ApiClient;
  private backendVersion: string;
  private activeLicense: "gpl" | "fair-source" = "gpl";

  constructor(el: HTMLElement, store: AppStore, api: ApiClient) {
    super(el);
    this.store = store;
    this.api = api;

    this.backendVersion = cachedBackendVersion;

    this.listen(el, "click", (e) => {
      const target = e.target as HTMLElement;
      const selectBtn = target.closest<HTMLElement>("[data-select-license]");
      if (selectBtn) {
        const kind = selectBtn.dataset.selectLicense as "gpl" | "fair-source";
        if (kind && kind !== this.activeLicense) {
          this.activeLicense = kind;
          this.render();
        }
        return;
      }
      const donateBtn = target.closest<HTMLElement>("[data-donate-paypal]");
      if (donateBtn) {
        window.open(PAYPAL_DONATE_URL, "_blank", "noreferrer");
      }
    });

    this.render();
    void this.loadBackendVersion();
  }

  private async loadBackendVersion(): Promise<void> {
    try {
      const info = await this.api.getVersionInfo();
      if (info && (info.release_tag || info.commit_hash)) {
        const nextVer = formatCanonicalVersion(info.release_tag, info.commit_hash);
        cachedBackendVersion = nextVer;
        if (nextVer !== this.backendVersion) {
          this.backendVersion = nextVer;
          this.render();
        }
      }
    } catch {
      // Keep build-time fallback version
    }
  }

  private render(): void {
    const frontendVersion = formatCanonicalVersion(
      BUILD_INFO.releaseTag || BUILD_INFO.frontendVersion,
      BUILD_INFO.commitHash
    );
    const licenseSummary = BUILD_INFO.licenseSummary || DEFAULT_LICENSE_SUMMARY;

    const modalTitle =
      this.activeLicense === "gpl"
        ? "GNU General Public License, version 3"
        : "Fair Source License, version 0.9";
    const modalText =
      this.activeLicense === "gpl"
        ? BUILD_INFO.licenseGpl || "GNU General Public License v3.0"
        : BUILD_INFO.licenseFairSource || "Fair Source License, version 0.9";

    this.el.innerHTML = `
      <div class="settings">
        <section class="settings-section" data-section-anchor="version">
          <div class="settings-intro">
            <h2>Version</h2>
            <p>App and timing-engine build identifiers for this SlapRF instance, plus warranty disclaimer.</p>
          </div>
          <div class="settings-cards">
            <div class="card">
              <div class="option-row">
                <div>
                  <div class="option-title">Frontend version</div>
                </div>
                <div class="option-actions">
                  <span class="badge mono">${esc(frontendVersion)}</span>
                </div>
              </div>
            </div>
            <div class="card">
              <div class="option-row">
                <div>
                  <div class="option-title">Engine version</div>
                </div>
                <div class="option-actions">
                  <span class="badge mono">${esc(this.backendVersion)}</span>
                </div>
              </div>
            </div>
            <div class="card">
              <div class="option-row">
                <div>
                  <div class="option-title">Disclaimer</div>
                  <div class="option-sub">This software is developed using Agentic AI coding workflows and is provided "as is", without any express or implied guarantees or warranties of any kind.</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="author">
          <div class="settings-intro">
            <h2>Author</h2>
            <p>Designed and developed for the 5.8 GHz FPV racing community.</p>
          </div>
          <div class="card">
            <div class="option-row">
              <div>
                <div class="option-title">Designed and developed by @OneEyeFPV</div>
                <div class="option-sub">Follow @OneEyeFPV on YouTube for FPV flying, hardware builds, and project updates.</div>
              </div>
              <div class="option-actions">
                <a class="btn btn-ghost btn-sm about-yt-btn" href="${YOUTUBE_CHANNEL_URL}" target="_blank" rel="noopener noreferrer">
                  ${renderYouTubeIconSvg("slaprf_yt_author")}
                  <span>@OneEyeFPV</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="youtube">
          <div class="settings-intro">
            <h2>YouTube</h2>
            <p>Official SlapRF video tutorials, setup walkthroughs, and feature guides.</p>
          </div>
          <div class="card">
            <div class="option-row">
              <div>
                <div class="option-title">SlapRF on YouTube</div>
                <div class="option-sub">Watch step-by-step video walkthroughs for timer flashing, AI crossing detection, qualifiers, and tournament brackets on the official SlapRF YouTube channel.</div>
              </div>
              <div class="option-actions">
                <a class="btn btn-ghost btn-sm about-yt-btn" href="${SLAPRF_YOUTUBE_URL}" target="_blank" rel="noopener noreferrer">
                  ${renderYouTubeIconSvg("slaprf_yt_channel")}
                  <span>@SlapRF</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="github">
          <div class="settings-intro">
            <h2>GitHub</h2>
            <p>Open-source repository, DIY hardware build guide, releases, and issue tracker.</p>
          </div>
          <div class="card">
            <div class="option-row">
              <div>
                <div class="option-title">SlapRF on GitHub</div>
                <div class="option-sub">Browse the source code, hardware assembly guide, desktop and firmware releases, or open an issue on GitHub.</div>
              </div>
              <div class="option-actions">
                <a class="btn btn-ghost btn-sm about-yt-btn" href="${GITHUB_REPO_URL}" target="_blank" rel="noopener noreferrer">
                  ${renderGitHubIconSvg()}
                  <span>kaack/SlapRF</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="donations">
          <div class="settings-intro">
            <h2>Donations</h2>
            <p>Support ongoing open hardware, firmware, and software development for SlapRF.</p>
          </div>
          <div class="card">
            <div class="option-row">
              <div>
                <div class="option-title">Daily drinks 🧋 fund</div>
                <div class="option-sub">Show your support by donating to my daily drinks 🧋 fund through PayPal.</div>
              </div>
              <div class="option-actions">
                <button type="button" class="about-paypal-btn" data-donate-paypal="1" title="Donate via PayPal" aria-label="Donate via PayPal">
                  ${renderPayPalIconSvg()}
                </button>
              </div>
            </div>
          </div>
        </section>

        <section class="settings-section" data-section-anchor="licenses">
          <div class="settings-intro">
            <h2>Licenses</h2>
            <p>SlapRF is dual-licensed under the GNU General Public License v3.0 and the Fair Source License v0.9.</p>
          </div>
          <div class="card">
            <div class="about-licenses">
              <div class="option-row">
                <div>
                  <div class="option-title">Dual license</div>
                  <div class="option-sub">${esc(licenseSummary).replace(/\n/g, "<br/>")}</div>
                </div>
                <div class="option-actions">
                  <div class="segmented" role="tablist" aria-label="License selector">
                    <button
                      type="button"
                      role="tab"
                      aria-selected="${this.activeLicense === "gpl" ? "true" : "false"}"
                      class="${this.activeLicense === "gpl" ? "is-active" : ""}"
                      data-select-license="gpl"
                    >
                      GNU GPL v3.0
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected="${this.activeLicense === "fair-source" ? "true" : "false"}"
                      class="${this.activeLicense === "fair-source" ? "is-active" : ""}"
                      data-select-license="fair-source"
                    >
                      Fair Source v0.9
                    </button>
                  </div>
                </div>
              </div>
              <div class="about-license-box">
                <div class="about-license-box-head">
                  <span class="mono strong">${esc(modalTitle)}</span>
                </div>
                <pre class="about-license-pre">${esc(modalText)}</pre>
              </div>
            </div>
          </div>
        </section>
      </div>`;
  }
}
