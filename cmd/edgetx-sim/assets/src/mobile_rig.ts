import { esc } from "./constants";
import type { DeviceOrientation, FormFactor, MobileFormFactor, SlotId } from "./types";

export interface MobileDeviceSpec {
  id: MobileFormFactor;
  title: string;
  category: "phone" | "tablet";
  platform: "android" | "ios";
  badgeOs: string;
  portraitWidth: number;
  portraitHeight: number;
  bezelPx: number;
  outerRadiusPx: number;
  screenRadiusPx: number;
}

export const MOBILE_DEVICE_SPECS: Record<MobileFormFactor, MobileDeviceSpec> = {
  pixel_9: {
    id: "pixel_9",
    title: "Google Pixel 9",
    category: "phone",
    platform: "android",
    badgeOs: "ANDROID",
    portraitWidth: 412,
    portraitHeight: 915,
    bezelPx: 12,
    outerRadiusPx: 46,
    screenRadiusPx: 34,
  },
  iphone_16_pro: {
    id: "iphone_16_pro",
    title: "iPhone 16 Pro",
    category: "phone",
    platform: "ios",
    badgeOs: "IOS",
    portraitWidth: 393,
    portraitHeight: 852,
    bezelPx: 11,
    outerRadiusPx: 54,
    screenRadiusPx: 43,
  },
  ipad_air: {
    id: "ipad_air",
    title: "iPad Air",
    category: "tablet",
    platform: "ios",
    badgeOs: "IPADOS",
    portraitWidth: 820,
    portraitHeight: 1180,
    bezelPx: 22,
    outerRadiusPx: 40,
    screenRadiusPx: 22,
  },
  pixel_tablet: {
    id: "pixel_tablet",
    title: "Pixel Tablet",
    category: "tablet",
    platform: "android",
    badgeOs: "ANDROID",
    portraitWidth: 800,
    portraitHeight: 1280,
    bezelPx: 22,
    outerRadiusPx: 38,
    screenRadiusPx: 20,
  },
};

export interface MobileViewportPreset {
  id: string;
  label: string;
  width: number;
  height: number;
}

export const MOBILE_VIEWPORT_PRESETS: readonly MobileViewportPreset[] = [
  { id: "default", label: "Device default", width: 0, height: 0 },
  { id: "360x800", label: "360×800 (Compact Android)", width: 360, height: 800 },
  { id: "375x667", label: "375×667 (iPhone SE)", width: 375, height: 667 },
  { id: "390x844", label: "390×844 (iPhone Standard)", width: 390, height: 844 },
  { id: "412x915", label: "412×915 (Pixel)", width: 412, height: 915 },
  { id: "430x932", label: "430×932 (Pro Max)", width: 430, height: 932 },
  { id: "768x1024", label: "768×1024 (Compact Tablet)", width: 768, height: 1024 },
  { id: "820x1180", label: "820×1180 (iPad Air)", width: 820, height: 1180 },
];

export function isMobileFormFactor(ff: string | undefined): ff is MobileFormFactor {
  return (
    ff === "pixel_9" ||
    ff === "iphone_16_pro" ||
    ff === "ipad_air" ||
    ff === "pixel_tablet"
  );
}

export function isTabletFormFactor(ff: string | undefined): boolean {
  return ff === "ipad_air" || ff === "pixel_tablet";
}

export function resolveMobileDeviceSpec(ff: FormFactor): MobileDeviceSpec {
  if (isMobileFormFactor(ff)) {
    return MOBILE_DEVICE_SPECS[ff];
  }
  return MOBILE_DEVICE_SPECS.pixel_9;
}

export function resolveMobileViewportSize(
  ff: FormFactor,
  orientation: DeviceOrientation = "portrait",
  presetId = "default"
): { width: number; height: number; outerWidth: number; outerHeight: number; spec: MobileDeviceSpec } {
  const spec = resolveMobileDeviceSpec(ff);
  let baseW = spec.portraitWidth;
  let baseH = spec.portraitHeight;

  if (presetId && presetId !== "default") {
    const preset = MOBILE_VIEWPORT_PRESETS.find((p) => p.id === presetId);
    if (preset && preset.width > 0 && preset.height > 0) {
      baseW = preset.width;
      baseH = preset.height;
    }
  }

  const width = orientation === "landscape" ? baseH : baseW;
  const height = orientation === "landscape" ? baseW : baseH;
  const outerWidth = width + spec.bezelPx * 2;
  const outerHeight = height + spec.bezelPx * 2;
  return { width, height, outerWidth, outerHeight, spec };
}

function renderStatusIconsSvg(platform: "android" | "ios"): string {
  if (platform === "ios") {
    return `
      <span class="mrig-status-icons" aria-hidden="true">
        <svg viewBox="0 0 18 12" width="15" height="10" fill="currentColor">
          <rect x="0.5" y="7.5" width="2.6" height="4" rx="0.7"/>
          <rect x="4.5" y="5.5" width="2.6" height="6" rx="0.7"/>
          <rect x="8.5" y="3.2" width="2.6" height="8.3" rx="0.7"/>
          <rect x="12.5" y="0.8" width="2.6" height="10.7" rx="0.7"/>
        </svg>
        <svg viewBox="0 0 16 12" width="14" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <path d="M1.5 4.2a10.2 10.2 0 0 1 13 0"/>
          <path d="M4.2 7a6.3 6.3 0 0 1 7.6 0"/>
          <circle cx="8" cy="10" r="1.2" fill="currentColor" stroke="none"/>
        </svg>
        <svg viewBox="0 0 25 12" width="22" height="11" fill="none">
          <rect x="0.75" y="1" width="20.5" height="10" rx="2.6" stroke="currentColor" stroke-opacity="0.45" stroke-width="1.2"/>
          <rect x="2.4" y="2.6" width="15.5" height="6.8" rx="1.3" fill="currentColor"/>
          <path d="M22.6 4.2v3.6a1.6 1.6 0 0 0 0-3.6Z" fill="currentColor" fill-opacity="0.5"/>
        </svg>
      </span>
    `;
  }
  return `
    <span class="mrig-status-icons" aria-hidden="true">
      <svg viewBox="0 0 16 12" width="13" height="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
        <path d="M1.5 4.2a10.2 10.2 0 0 1 13 0"/>
        <path d="M4.2 7a6.3 6.3 0 0 1 7.6 0"/>
        <circle cx="8" cy="10" r="1.2" fill="currentColor" stroke="none"/>
      </svg>
      <svg viewBox="0 0 14 12" width="12" height="10" fill="currentColor">
        <path d="M1 11h11.5V1L1 11Z"/>
      </svg>
      <svg viewBox="0 0 10 14" width="8" height="11" fill="currentColor">
        <rect x="3" y="0.5" width="4" height="1.5" rx="0.5" opacity="0.6"/>
        <rect x="1.5" y="2" width="7" height="11" rx="1.3" fill="none" stroke="currentColor" stroke-width="1.2" opacity="0.6"/>
        <rect x="2.6" y="4.2" width="4.8" height="7.6" rx="0.7"/>
      </svg>
    </span>
  `;
}

export function renderMobileStudioRigHtml(opts: {
  slotId: SlotId;
  formFactor: MobileFormFactor;
  orientation: DeviceOrientation;
  viewportPreset: string;
  iframeSrc: string;
}): string {
  const { slotId, formFactor, orientation, viewportPreset, iframeSrc } = opts;
  const dims = resolveMobileViewportSize(formFactor, orientation, viewportPreset);
  const { spec, width, height, outerWidth, outerHeight } = dims;
  const isIphone = formFactor === "iphone_16_pro";
  const isPixelPhone = formFactor === "pixel_9";
  const isTablet = spec.category === "tablet";

  const sideButtonsHtml =
    orientation === "landscape"
      ? ""
      : isIphone
        ? `
          <span class="mrig-hw-btn is-left" style="top:138px;height:26px" aria-hidden="true"></span>
          <span class="mrig-hw-btn is-left" style="top:184px;height:52px" aria-hidden="true"></span>
          <span class="mrig-hw-btn is-left" style="top:248px;height:52px" aria-hidden="true"></span>
          <span class="mrig-hw-btn is-right" style="top:204px;height:78px" aria-hidden="true"></span>
        `
        : isPixelPhone
          ? `
          <span class="mrig-hw-btn is-right" style="top:178px;height:44px" aria-hidden="true"></span>
          <span class="mrig-hw-btn is-right" style="top:242px;height:82px" aria-hidden="true"></span>
        `
          : `
          <span class="mrig-hw-btn is-top" style="right:64px;width:44px" aria-hidden="true"></span>
          <span class="mrig-hw-btn is-right" style="top:76px;height:42px" aria-hidden="true"></span>
          <span class="mrig-hw-btn is-right" style="top:128px;height:42px" aria-hidden="true"></span>
        `;

  const cameraCutoutHtml = isIphone
    ? `<div class="mrig-dynamic-island ${orientation === "landscape" ? "is-landscape" : ""}" aria-hidden="true">
         <span class="mrig-camera-lens"></span>
       </div>`
    : isPixelPhone
      ? `<div class="mrig-punch-hole ${orientation === "landscape" ? "is-landscape" : ""}" aria-hidden="true">
           <span class="mrig-camera-lens"></span>
         </div>`
      : `<div class="mrig-bezel-cam" aria-hidden="true"><span class="mrig-camera-lens"></span></div>`;

  const timeLabel = isTablet && spec.platform === "ios" ? "9:41  Tue Dec 29" : "9:41";

  return `
    <div
      class="mobile-rig-stage"
      data-mobile-rig-stage="${slotId}"
      data-testid="etx-${slotId}-mobile-rig"
      data-device="${esc(formFactor)}"
      data-platform="${esc(spec.platform)}"
      data-orientation="${esc(orientation)}"
    >
      <div
        class="mobile-rig-scaler"
        data-mobile-scaler="${slotId}"
        data-outer-w="${outerWidth}"
        data-outer-h="${outerHeight}"
        style="width:${outerWidth}px;height:${outerHeight}px"
      >
        <div
          class="mobile-rig-chassis is-${esc(formFactor)} is-${esc(spec.platform)} is-${esc(spec.category)} is-${esc(orientation)}"
          data-mobile-chassis="${slotId}"
          style="width:${outerWidth}px;height:${outerHeight}px;padding:${spec.bezelPx}px;border-radius:${spec.outerRadiusPx}px"
        >
          ${sideButtonsHtml}
          ${isTablet ? cameraCutoutHtml : ""}
          <div
            class="mobile-rig-screen"
            style="width:${width}px;height:${height}px;border-radius:${spec.screenRadiusPx}px"
          >
            <iframe
              class="mobile-rig-iframe"
              data-testid="etx-${slotId}-fly-iframe"
              data-fly-iframe="${slotId}"
              src="${esc(iframeSrc)}"
              width="${width}"
              height="${height}"
              style="width:${width}px;height:${height}px"
              aria-label="${esc(`${spec.title} · Mobile Link (${slotId})`)}"
              allow="autoplay; clipboard-read; clipboard-write"
            ></iframe>
            ${!isTablet ? cameraCutoutHtml : ""}
            <div class="mrig-statusbar is-${esc(spec.platform)} ${isIphone && orientation === "portrait" ? "has-island" : ""}" aria-hidden="true">
              <span class="mrig-status-time">${esc(timeLabel)}</span>
              ${renderStatusIconsSvg(spec.platform)}
            </div>
            <div class="mrig-home-bar is-${esc(spec.platform)}" aria-hidden="true">
              <span class="mrig-home-pill"></span>
            </div>
            <div class="mrig-glass-sheen" aria-hidden="true"></div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function syncAllMobileRigScales(_isLinkDemo?: boolean): void {
  if (typeof document === "undefined" || typeof window === "undefined") return;
  const isStage = document.body.classList.contains("is-stage");
  const isCleanStage = document.body.classList.contains("is-clean-stage");
  const scalers = document.querySelectorAll<HTMLElement>("[data-mobile-scaler]");
  scalers.forEach((scaler) => {
    const slotId = scaler.dataset.mobileScaler || "A";
    const chassis = scaler.querySelector<HTMLElement>(`[data-mobile-chassis="${slotId}"]`);
    const well = scaler.closest<HTMLElement>(".handset-stage-well");
    const outerW = Number(scaler.dataset.outerW) || 436;
    const outerH = Number(scaler.dataset.outerH) || 939;

    let availW = outerW;
    if (well) {
      const cs = window.getComputedStyle(well);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const measuredW = well.clientWidth - padX - 4;
      if (measuredW > 120) {
        availW = measuredW;
      }
    } else if (window.innerWidth > 0) {
      availW = Math.max(240, window.innerWidth - 32);
    }

    // Render mobile & tablet screens at 1:1 native CSS pixel resolution (real size)
    // whenever horizontal card width allows, only scaling down on narrower columns/screens
    // or in single-screen presentation Stage mode.
    let scale = Math.min(1, availW / outerW);
    if (isStage && window.innerHeight > 0) {
      const stageReserve = isCleanStage ? 36 : 112;
      const stageAvailH = Math.max(540, window.innerHeight - stageReserve);
      scale = Math.min(scale, stageAvailH / outerH);
    }
    scale = Math.max(0.38, scale);

    const isFullScale = scale >= 0.999;
    const scaledW = isFullScale ? outerW : Math.round(outerW * scale);
    const scaledH = isFullScale ? outerH : Math.round(outerH * scale);

    scaler.style.width = `${scaledW}px`;
    scaler.style.height = `${scaledH}px`;
    scaler.dataset.scale = isFullScale ? "1" : scale.toFixed(4);
    if (chassis) {
      chassis.style.transform = isFullScale ? "none" : `scale(${scale.toFixed(4)})`;
    }
  });
}
