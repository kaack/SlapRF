import { getAndroidBridge } from "./android_bridge";

interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: "release", listener: () => void): void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request(type: "screen"): Promise<WakeLockSentinelLike>;
  };
}

/**
 * Minimal 976-byte `16x16` H.264 Baseline MP4 with ZERO audio track (`avc1`, 2s duration).
 * Used as an inline `muted` + `playsinline` + `loop` `<video>` wake-lock fallback when
 * `navigator.wakeLock` is unavailable (most notably plain-HTTP LAN URLs like
 * `http://192.168.x.x:8090/fly/` on iOS Safari and Android Chrome, where `[SecureContext]`
 * hides `navigator.wakeLock`). Because the MP4 contains no audio track at all, playing it
 * holds the OS screen-awake assertion without interrupting WebAudio, TTS, or Bluetooth audio.
 */
const SILENT_WAKE_VIDEO_MP4_DATA_URI =
  "data:video/mp4;base64," +
  "AAAAHGZ0eXBtcDQyAAAAAWlzb21tcDQxbXA0MgAAAAFtZGF0AAAAAAAAAPEAAAA2BgUtR1ZK3FxMQz+U78URPNFDqAEAAAMAAQMAAAMAAQIAAB9ACwAAAwAAAwAAAwGQDAORPwGAAAAAiSW4IAGPjcYn6LXgqhy15CCgR861eo/TJYG3kqLu591/P2MYjFurRnbSnR+7E913yY2tKOalubmMZlbD8P4R3o5uXyiYqHBGHBbZxoblhiIaFNOn333333333yZe+++++++++++uuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuvAAAAAFiHhBAW4z/QcUX/qov/VRf+qi/9VF/AAAALDbW9vdgAAAGxtdmhkAAAAAOdZNpbnWTaWAAACWAAABLAAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAk90cmFrAAAAXHRraGQAAAAB51k2ludZNpYAAAABAAAAAAAABLAAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAASwAAAAAAABAAAAAAHHbWRpYQAAACBtZGhkAAAAAOdZNpbnWTaWAAACWAAABLBVxAAAAAAAMWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABDb3JlIE1lZGlhIFZpZGVvAAAAAW5taW5mAAAAFHZtaGQAAAABAAAAAAAAAAAAAAAkZGluZgAAABxkcmVmAAAAAAAAAAEAAAAMdXJsIAAAAAEAAAEuc3RibAAAAJxzdHNkAAAAAAAAAAEAAACMYXZjMQAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAQABAASAAAAEgAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABj//wAAACJhdmNDAUIAC//hAAsnQgALq0GG8CzBSgEABCjOPIAAAAAKZmllbAEAAAAACmNocm0AAAAAABhzdHRzAAAAAAAAAAEAAAACAAACWAAAABRzdHNzAAAAAAAAAAEAAAABAAAADnNkdHAAAAAAIBAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAEAAAABAAAAHHN0c3oAAAAAAAAAAAAAAAIAAADHAAAAGgAAABhzdGNvAAAAAAAAAAIAAAAsAAAA8w==";

let wakeLockEnabled = true;
let sentinel: WakeLockSentinelLike | null = null;
let requesting = false;
let listenersInstalled = false;
let fallbackVideo: HTMLVideoElement | null = null;

function ensureFallbackVideo(): HTMLVideoElement | null {
  if (typeof document === "undefined" || !document.body) return null;
  if (fallbackVideo && document.body.contains(fallbackVideo)) {
    return fallbackVideo;
  }
  const v = document.createElement("video");
  v.setAttribute("muted", "");
  v.setAttribute("playsinline", "");
  v.setAttribute("webkit-playsinline", "");
  v.setAttribute("loop", "");
  v.setAttribute("preload", "auto");
  v.setAttribute("aria-hidden", "true");
  v.setAttribute("data-slaprf-wakelock-video", "true");
  v.muted = true;
  v.defaultMuted = true;
  v.playsInline = true;
  v.loop = true;
  v.tabIndex = -1;
  v.src = SILENT_WAKE_VIDEO_MP4_DATA_URI;
  v.style.cssText =
    "position:fixed;left:-12px;top:-12px;width:1px;height:1px;opacity:0.001;pointer-events:none;z-index:-1;";
  document.body.appendChild(v);
  fallbackVideo = v;
  return v;
}

function startFallbackVideo(): void {
  if (!wakeLockEnabled || typeof document === "undefined" || document.visibilityState !== "visible") {
    return;
  }
  if (sentinel && !sentinel.released) {
    return;
  }
  const v = ensureFallbackVideo();
  if (!v) return;
  if (v.paused) {
    try {
      const p = v.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => undefined);
      }
    } catch {
      // Ignore until first trusted user activation (`click` / `touchend`)
    }
  }
}

function stopFallbackVideo(): void {
  if (!fallbackVideo) return;
  try {
    if (!fallbackVideo.paused) {
      fallbackVideo.pause();
    }
  } catch {
    // ignore
  }
}

async function acquireWakeLock(fromGesture = false): Promise<void> {
  if (!wakeLockEnabled || typeof document === "undefined" || document.visibilityState !== "visible") {
    return;
  }
  if (sentinel && !sentinel.released) return;
  const nav = typeof navigator !== "undefined" ? (navigator as unknown as NavigatorWithWakeLock) : undefined;
  if (!nav?.wakeLock || typeof nav.wakeLock.request !== "function") {
    // Non-HTTPS LAN origin (e.g. `http://192.168.x.x:8090/fly/`) or older browser without W3C Wake Lock:
    if (fromGesture || (fallbackVideo && !fallbackVideo.paused)) {
      startFallbackVideo();
    }
    return;
  }
  if (requesting) return;

  requesting = true;
  try {
    sentinel = await nav.wakeLock.request("screen");
    stopFallbackVideo();
    sentinel.addEventListener("release", () => {
      if (wakeLockEnabled && document.visibilityState === "visible") {
        void acquireWakeLock(false);
      }
    });
  } catch {
    // Browser rejected W3C Wake Lock (e.g. requires gesture, battery-saver, or restricted WebView);
    // engage silent inline video fallback on user gesture so the screen still stays awake.
    if (fromGesture) {
      startFallbackVideo();
    }
  } finally {
    requesting = false;
  }
}

async function releaseWakeLock(): Promise<void> {
  stopFallbackVideo();
  const current = sentinel;
  sentinel = null;
  if (current && !current.released) {
    try {
      await current.release();
    } catch {
      // Ignore release errors
    }
  }
}

/** Enables or disables the Screen Wake Lock at runtime. */
export function setWakeLockEnabled(enabled: boolean): void {
  wakeLockEnabled = enabled;
  getAndroidBridge()?.setKeepScreenOn(enabled);
  if (enabled) {
    void acquireWakeLock(false);
  } else {
    void releaseWakeLock();
  }
}

export function isWakeLockEnabled(): boolean {
  return wakeLockEnabled;
}

/**
 * Keeps the device screen awake while SlapRF is open on a phone, tablet, or laptop:
 * - Uses the W3C Screen Wake Lock API (`navigator.wakeLock.request("screen")`) on HTTPS / localhost.
 * - Automatically falls back to a zero-audio `16x16` looping `<video muted playsinline>` on plain-HTTP
 *   LAN URLs (`http://192.168.x.x:8090/fly/`) where browsers omit `navigator.wakeLock`.
 */
export function installWakeLock(): void {
  if (listenersInstalled) return;
  listenersInstalled = true;

  getAndroidBridge()?.setKeepScreenOn(wakeLockEnabled);
  void acquireWakeLock(false);

  if (typeof document === "undefined" || typeof window === "undefined") return;

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") {
      stopFallbackVideo();
      return;
    }
    if (wakeLockEnabled) {
      void acquireWakeLock(false);
      if (!sentinel || sentinel.released) {
        startFallbackVideo();
      }
    }
  });

  const onUserGesture = (): void => {
    if (!wakeLockEnabled) return;
    if (!sentinel || sentinel.released) {
      void acquireWakeLock(true);
    }
  };

  // Include `click` and `touchend` alongside `pointerdown`/`touchstart`/`keydown` so iOS Safari
  // grants trusted user-activation media playback to the LAN HTTP wake-lock video fallback.
  window.addEventListener("click", onUserGesture, { capture: true, passive: true });
  window.addEventListener("touchend", onUserGesture, { capture: true, passive: true });
  window.addEventListener("pointerdown", onUserGesture, { passive: true });
  window.addEventListener("touchstart", onUserGesture, { passive: true });
  window.addEventListener("keydown", onUserGesture, { passive: true });
}
