/**
 * Typed accessors for the native mobile host bridge injected inside:
 * - Android WebView (`SlapRFHost.java` -> `@JavascriptInterface window.SlapRFAndroid`)
 * - iOS / iPadOS WKWebView (`SlapRFViewController.swift` -> `WKUserScript window.SlapRFNative`
 *   and/or `window.webkit.messageHandlers.slaprf` + `__slaprf_sync__:` prompt bridge).
 *
 * Returns `null` / `false` in standard desktop and mobile web browsers.
 */

export type NativeHostPlatform = "android" | "ios";

export interface AndroidLanStatus {
  enabled: boolean;
  port: number;
  urls: string[];
  ips: string[];
  error?: string;
}

export const ANDROID_LAN_CHANGED_EVENT = "slaprf:android-lan-changed";

function parseLanIpsFromStatus(parsed: Partial<AndroidLanStatus>, urls: string[]): string[] {
  const out: string[] = [];
  if (Array.isArray(parsed.ips)) {
    for (const raw of parsed.ips) {
      if (typeof raw === "string") {
        const ip = raw.trim();
        if (ip && !out.includes(ip)) out.push(ip);
      }
    }
  }
  for (const u of urls) {
    try {
      const host = new URL(u).hostname.trim();
      if (host && !out.includes(host)) out.push(host);
    } catch {
      // Ignore malformed URL
    }
  }
  return out;
}

export interface SlapRFAndroidBridge {
  platform?: string;
  isAndroidApp(): boolean;
  isIosApp?(): boolean;
  speak(
    text: string,
    rate: number,
    volume: number,
    flush: boolean,
    voiceURI?: string,
    lang?: string
  ): void;
  speakWithLang?(text: string, rate: number, volume: number, flush: boolean, lang: string): void;
  stopSpeech(): void;
  isSpeaking(): boolean;
  playBeep?(freqHz: number, durationMs: number, volume: number): void;
  playPcm16Base64?(base64Pcm16: string, sampleRate: number, volume: number): void;
  beginPcm16Stream?(base64Pcm16: string, sampleRate: number, volume: number, isFinal: boolean): void;
  appendPcm16Stream?(base64Pcm16: string, isFinal: boolean): void;
  stopPcm16?(): void;
  isGateCamSupported?(): boolean;
  setGateCamEnabled?(enabled: boolean): boolean;
  setGateCamPreviewVisible?(visible: boolean): void;
  setGateCamPreviewBounds?(
    leftCss: number,
    topCss: number,
    widthCss: number,
    heightCss: number,
    dpr: number
  ): void;
  setKeepScreenOn(enabled: boolean): void;
  setThemeMode(mode: string): void;
  getLanStatusJson(): string;
  setLanEnabled(enabled: boolean): string;
  saveBase64File(filename: string, mimeType: string, base64Data: string): void;
  getStringPref?(key: string): string;
  setStringPref?(key: string, value: string): void;
  startSpeechRecognition?(sid: number, lang: string, continuous: boolean): void;
  stopSpeechRecognition?(sid: number): void;
  abortSpeechRecognition?(sid: number): void;
}

interface WebKitMessageHandler {
  postMessage(message: unknown): void;
}

interface WindowWithNativeBridges {
  SlapRFNative?: SlapRFAndroidBridge;
  SlapRFAndroid?: SlapRFAndroidBridge;
  __slaprfIosSpeakSeq?: number;
  __slaprfIosSpeaking?: boolean;
  webkit?: {
    messageHandlers?: {
      slaprf?: WebKitMessageHandler;
    };
  };
}

const IOS_SYNC_PROMPT_PREFIX = "__slaprf_sync__:";

let cachedWebKitFallbackBridge: SlapRFAndroidBridge | null = null;
let cachedWebKitHandlerRef: WebKitMessageHandler | null = null;

function createWebKitBridge(handler: WebKitMessageHandler): SlapRFAndroidBridge {
  const post = (msg: Record<string, unknown>): void => {
    try {
      handler.postMessage(msg);
    } catch {
      // Ignore WebKit IPC failures
    }
  };
  const syncCall = (msg: Record<string, unknown>): string => {
    if (typeof window === "undefined" || typeof window.prompt !== "function") return "";
    try {
      const res = window.prompt(IOS_SYNC_PROMPT_PREFIX + JSON.stringify(msg), "");
      return typeof res === "string" ? res : "";
    } catch {
      return "";
    }
  };
  return {
    platform: "ios",
    isAndroidApp: () => true,
    isIosApp: () => true,
    speak: (
      text: string,
      rate: number,
      volume: number,
      flush: boolean,
      voiceURI?: string,
      lang?: string
    ) => {
      const w = window as unknown as WindowWithNativeBridges;
      const seq = (w.__slaprfIosSpeakSeq = (w.__slaprfIosSpeakSeq || 0) + 1);
      const clean = String(text || "");
      w.__slaprfIosSpeaking = clean.trim().length > 0;
      post({
        op: "speak",
        text: clean,
        rate,
        volume,
        flush,
        seq,
        voiceURI: voiceURI ?? "",
        lang: lang ?? "",
      });
    },
    stopSpeech: () => {
      const w = window as unknown as WindowWithNativeBridges;
      w.__slaprfIosSpeakSeq = (w.__slaprfIosSpeakSeq || 0) + 1;
      w.__slaprfIosSpeaking = false;
      post({ op: "stopSpeech" });
    },
    isSpeaking: () => {
      const w = window as unknown as WindowWithNativeBridges;
      return Boolean(w.__slaprfIosSpeaking);
    },
    playBeep: (freqHz: number, durationMs: number, volume: number) => {
      post({ op: "playBeep", freqHz, durationMs, volume });
    },
    setKeepScreenOn: (enabled: boolean) => post({ op: "setKeepScreenOn", enabled }),
    setThemeMode: (mode: string) => post({ op: "setThemeMode", mode }),
    getLanStatusJson: () => syncCall({ op: "getLanStatusJson" }),
    setLanEnabled: (enabled: boolean) => syncCall({ op: "setLanEnabled", enabled }),
    getStringPref: (key: string) => syncCall({ op: "getStringPref", key }),
    setStringPref: (key: string, value: string) => post({ op: "setStringPref", key, value }),
    saveBase64File: (filename: string, mimeType: string, base64Data: string) => {
      post({ op: "saveBase64File", filename, mimeType, base64Data });
    },
  };
}

export function getAndroidBridge(): SlapRFAndroidBridge | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as WindowWithNativeBridges;
  const direct = w.SlapRFNative ?? w.SlapRFAndroid;
  if (direct && typeof direct.isAndroidApp === "function") {
    try {
      if (direct.isAndroidApp()) return direct;
    } catch {
      // Fall through to WebKit handler check
    }
  }
  const wkHandler = w.webkit?.messageHandlers?.slaprf;
  if (wkHandler && typeof wkHandler.postMessage === "function") {
    if (cachedWebKitHandlerRef !== wkHandler || !cachedWebKitFallbackBridge) {
      cachedWebKitHandlerRef = wkHandler;
      cachedWebKitFallbackBridge = createWebKitBridge(wkHandler);
    }
    return cachedWebKitFallbackBridge;
  }
  return null;
}

export function getNativeHostPlatform(): NativeHostPlatform | null {
  const b = getAndroidBridge();
  if (!b) return null;
  try {
    if (b.platform === "ios" || (typeof b.isIosApp === "function" && b.isIosApp())) {
      return "ios";
    }
  } catch {
    // Default to android
  }
  return "android";
}

export function isIosHostApp(): boolean {
  return getNativeHostPlatform() === "ios";
}

export function isNativeHostApp(): boolean {
  return getAndroidBridge() !== null;
}

export function isAndroidHostApp(): boolean {
  return getAndroidBridge() !== null;
}

export function getAndroidLanStatus(): AndroidLanStatus | null {
  const b = getAndroidBridge();
  if (!b) return null;
  try {
    const raw = b.getLanStatusJson();
    if (!raw) return { enabled: false, port: 0, urls: [], ips: [] };
    const parsed = JSON.parse(raw) as Partial<AndroidLanStatus>;
    const urls = Array.isArray(parsed.urls) ? parsed.urls.filter((u): u is string => typeof u === "string") : [];
    return {
      enabled: Boolean(parsed.enabled),
      port: typeof parsed.port === "number" ? parsed.port : 0,
      urls,
      ips: parseLanIpsFromStatus(parsed, urls),
      error: typeof parsed.error === "string" ? parsed.error : undefined,
    };
  } catch {
    return { enabled: false, port: 0, urls: [], ips: [] };
  }
}

export function setAndroidLanEnabled(enabled: boolean): AndroidLanStatus | null {
  const b = getAndroidBridge();
  if (!b) return null;
  let result: AndroidLanStatus | null = null;
  try {
    const raw = b.setLanEnabled(enabled);
    if (!raw) {
      result = getAndroidLanStatus();
    } else {
      const parsed = JSON.parse(raw) as Partial<AndroidLanStatus>;
      const urls = Array.isArray(parsed.urls) ? parsed.urls.filter((u): u is string => typeof u === "string") : [];
      result = {
        enabled: Boolean(parsed.enabled),
        port: typeof parsed.port === "number" ? parsed.port : 0,
        urls,
        ips: parseLanIpsFromStatus(parsed, urls),
        error: typeof parsed.error === "string" ? parsed.error : undefined,
      };
    }
  } catch {
    result = getAndroidLanStatus();
  }
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new CustomEvent(ANDROID_LAN_CHANGED_EVENT, { detail: result }));
    } catch {
      // Ignore event dispatch errors
    }
  }
  return result;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function utf8ToBase64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

/**
 * Triggers a binary file save using the native mobile host export dialog when inside
 * the Android or iOS app, or falls back to a standard `<a download>` Blob link in web browsers.
 */
export function downloadBinaryFile(filename: string, mimeType: string, bytes: Uint8Array): void {
  const b = getAndroidBridge();
  if (b) {
    try {
      b.saveBase64File(filename, mimeType, bytesToBase64(bytes));
      return;
    } catch {
      // Fall through to standard anchor download if bridge call fails
    }
  }
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Triggers a file save using the native mobile host export dialog when inside
 * the Android or iOS app, or falls back to a standard `<a download>` Blob link in web browsers.
 */
export function downloadTextFile(filename: string, mimeType: string, content: string): void {
  const b = getAndroidBridge();
  if (b) {
    try {
      b.saveBase64File(filename, mimeType, utf8ToBase64(content));
      return;
    } catch {
      // Fall through to standard anchor download if bridge call fails
    }
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Copies plain text to the system clipboard using the async Clipboard API when available,
 * falling back to a temporary hidden textarea + `document.execCommand("copy")` for
 * non-HTTPS origins and mobile WebViews.
 */
export function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return Promise.resolve(false);
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => fallbackExecCopyText(text));
  }
  return Promise.resolve(fallbackExecCopyText(text));
}

function fallbackExecCopyText(text: string): boolean {
  if (typeof document === "undefined") return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  ta.style.pointerEvents = "none";
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}
