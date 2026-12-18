import { closeCustomSelect, installCustomSelectsInRoot } from "../core/custom_select";
import {
  BLE_IMAGE_MISSING_MESSAGE,
  buildOrPatchFirmwareBin,
  fetchPoeBridgeFirmwareBin,
  FIRMWARE_BLE_IMAGE_NAME,
  FIRMWARE_IMAGE_NAME,
  FIRMWARE_POE_BRIDGE_IMAGE_NAME,
  FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_MINI_KIT_BLE_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_MINI_KIT_USB_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_MINI_KIT_WIFI_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_PICO_BLE_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_PICO_USB_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_PICO_WIFI_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_WIFI6_KIT_BLE_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_WIFI6_KIT_USB_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_WIFI6_KIT_WIFI_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_ZERO_BLE_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_ZERO_USB_IMAGE_NAME,
  FIRMWARE_WAVESHARE_C5_ZERO_WIFI_IMAGE_NAME,
  FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_BLE_IMAGE_NAME,
  FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_USB_IMAGE_NAME,
  FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_WIFI_IMAGE_NAME,
  FIRMWARE_WIFI_IMAGE_NAME,
  firmwareImageNameFor,
  firmwareImageUrlFor,
  LATEST_FIRMWARE_VERSION,
  parseSlaprfConfigBlock,
  parseStatusSnapshot,
  poeBridgeImageNameForChip,
  poeBridgeImageUrlForChip,
  probeBleFirmwareImage,
  probeWifiFirmwareImage,
  resetBleFirmwareImageProbe,
  resetPoeBridgeFirmwareImageProbe,
  WIFI_IMAGE_MISSING_MESSAGE,
} from "../services/esp_flasher";
import {
  classifyEspBoardFromHardwareProbe,
  classifyPoeBoardFromHardwareProbe,
  flashRegions,
  isUnknownEspBoardError,
} from "../services/esptool_flasher";
import { ESPLoader } from "../vendor/esptool-js/esptool.js";
import { bindSimSerialStore } from "../services/sim_serial_port";
import { AppStore } from "../state/store";
import {
  ANTENNA_STORAGE_KEY,
  BOARD_STORAGE_KEY,
  HUB_LINK_STORAGE_KEY,
  TimerFlasher,
} from "../widgets/TimerFlasher";
import { describe, expect, flushMicrotasks, it, makeMockApiClient, makeStore, mountHtml } from "./harness";

type FetchFn = typeof window.fetch;

interface FetchLog {
  url: string;
  method: string;
}

/** Replaces window.fetch for firmware URLs only; everything else goes to the real fetch. */
function stubFirmwareFetch(opts: {
  usb?: Uint8Array | null;
  ble?: Uint8Array | null;
  bleContentType?: string;
  wifi?: Uint8Array | null;
  wifiContentType?: string;
  waveshareUsb?: Uint8Array | null;
  waveshareBle?: Uint8Array | null;
  waveshareWifi?: Uint8Array | null;
  waveshareKitUsb?: Uint8Array | null;
  waveshareKitBle?: Uint8Array | null;
  waveshareKitWifi?: Uint8Array | null;
  waveshareMiniUsb?: Uint8Array | null;
  waveshareMiniBle?: Uint8Array | null;
  waveshareMiniWifi?: Uint8Array | null;
  wavesharePicoUsb?: Uint8Array | null;
  wavesharePicoBle?: Uint8Array | null;
  wavesharePicoWifi?: Uint8Array | null;
  p4NanoUsb?: Uint8Array | null;
  p4NanoBle?: Uint8Array | null;
  p4NanoWifi?: Uint8Array | null;
  poeBridge?: Uint8Array | null;
  s3PoeBridge?: Uint8Array | null;
}): {
  log: FetchLog[];
  restore: () => void;
} {
  const original: FetchFn = window.fetch;
  const log: FetchLog[] = [];
  const stub = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method || "GET").toUpperCase();
    if (url.includes(FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME)) {
      if (opts.s3PoeBridge !== undefined) log.push({ url, method });
      if (!opts.s3PoeBridge) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.s3PoeBridge, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_POE_BRIDGE_IMAGE_NAME)) {
      if (opts.poeBridge !== undefined) log.push({ url, method });
      if (!opts.poeBridge) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.poeBridge, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_WIFI_IMAGE_NAME)) {
      if (opts.p4NanoWifi !== undefined) log.push({ url, method });
      if (!opts.p4NanoWifi) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.p4NanoWifi, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_BLE_IMAGE_NAME)) {
      if (opts.p4NanoBle !== undefined) log.push({ url, method });
      if (!opts.p4NanoBle) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.p4NanoBle, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_P4_NANO_WIFI6_DB_USB_IMAGE_NAME)) {
      if (opts.p4NanoUsb !== undefined) log.push({ url, method });
      if (!opts.p4NanoUsb) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.p4NanoUsb, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_MINI_KIT_WIFI_IMAGE_NAME)) {
      if (opts.waveshareMiniWifi !== undefined) log.push({ url, method });
      if (!opts.waveshareMiniWifi) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.waveshareMiniWifi, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_MINI_KIT_BLE_IMAGE_NAME)) {
      if (opts.waveshareMiniBle !== undefined) log.push({ url, method });
      if (!opts.waveshareMiniBle) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.waveshareMiniBle, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_MINI_KIT_USB_IMAGE_NAME)) {
      if (opts.waveshareMiniUsb !== undefined) log.push({ url, method });
      if (!opts.waveshareMiniUsb) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.waveshareMiniUsb, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_PICO_WIFI_IMAGE_NAME)) {
      if (opts.wavesharePicoWifi !== undefined) log.push({ url, method });
      if (!opts.wavesharePicoWifi) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.wavesharePicoWifi, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_PICO_BLE_IMAGE_NAME)) {
      if (opts.wavesharePicoBle !== undefined) log.push({ url, method });
      if (!opts.wavesharePicoBle) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.wavesharePicoBle, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_PICO_USB_IMAGE_NAME)) {
      if (opts.wavesharePicoUsb !== undefined) log.push({ url, method });
      if (!opts.wavesharePicoUsb) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.wavesharePicoUsb, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_ZERO_WIFI_IMAGE_NAME)) {
      if (opts.waveshareWifi !== undefined) log.push({ url, method });
      if (!opts.waveshareWifi) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.waveshareWifi, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_ZERO_BLE_IMAGE_NAME)) {
      if (opts.waveshareBle !== undefined) log.push({ url, method });
      if (!opts.waveshareBle) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.waveshareBle, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_ZERO_USB_IMAGE_NAME)) {
      if (opts.waveshareUsb !== undefined) log.push({ url, method });
      if (!opts.waveshareUsb) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.waveshareUsb, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_WIFI6_KIT_WIFI_IMAGE_NAME)) {
      if (opts.waveshareKitWifi !== undefined) log.push({ url, method });
      if (!opts.waveshareKitWifi) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.waveshareKitWifi, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_WIFI6_KIT_BLE_IMAGE_NAME)) {
      if (opts.waveshareKitBle !== undefined) log.push({ url, method });
      if (!opts.waveshareKitBle) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.waveshareKitBle, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WAVESHARE_C5_WIFI6_KIT_USB_IMAGE_NAME)) {
      if (opts.waveshareKitUsb !== undefined) log.push({ url, method });
      if (!opts.waveshareKitUsb) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.waveshareKitUsb, {
        status: 200,
        headers: { "Content-Type": "application/octet-stream" },
      });
    }
    if (url.includes(FIRMWARE_WIFI_IMAGE_NAME)) {
      if (opts.wifi !== undefined) log.push({ url, method });
      if (!opts.wifi) return new Response("not found", { status: 404 });
      return new Response(method === "HEAD" ? null : opts.wifi, {
        status: 200,
        headers: { "Content-Type": opts.wifiContentType || "application/octet-stream" },
      });
    }
    const isBle = url.includes(FIRMWARE_BLE_IMAGE_NAME);
    const isUsb = !isBle && url.includes(FIRMWARE_IMAGE_NAME);
    if (!isBle && !isUsb) return original(input, init);
    log.push({ url, method });
    const body = isBle ? opts.ble : opts.usb;
    if (!body) return new Response("not found", { status: 404 });
    const headers = { "Content-Type": isBle && opts.bleContentType ? opts.bleContentType : "application/octet-stream" };
    return new Response(method === "HEAD" ? null : body, { status: 200, headers });
  }) as FetchFn;
  window.fetch = stub;
  return {
    log,
    restore: () => {
      window.fetch = original;
    },
  };
}

/** A patchable base image: the placeholder image the flasher builds when no compiled image is served. */
async function placeholderBase(): Promise<Uint8Array> {
  const stub = stubFirmwareFetch({});
  try {
    const built = await buildOrPatchFirmwareBin({ role: "spoke", timerLabel: "T1", fingerprint: "11111111" });
    return built.bytes;
  } finally {
    stub.restore();
  }
}

function boundSimStore(): AppStore | null {
  return (window as unknown as { __slaprfSimSerialStore?: AppStore }).__slaprfSimSerialStore ?? null;
}

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) await flushMicrotasks();
}

describe("Flasher Hub connection: USB cable vs Bluetooth hub image", () => {
  it("resolves image names and URLs: only a Hub on Bluetooth gets slaprf-xiao-c5-ble.bin", () => {
    expect(FIRMWARE_IMAGE_NAME).toBe("slaprf-xiao-c5.bin");
    expect(FIRMWARE_BLE_IMAGE_NAME).toBe("slaprf-xiao-c5-ble.bin");
    expect(FIRMWARE_WIFI_IMAGE_NAME).toBe("slaprf-xiao-c5-wifi.bin");
    expect(FIRMWARE_POE_BRIDGE_IMAGE_NAME).toBe("slaprf-p4-poe-bridge.bin");
    expect(FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME).toBe("slaprf-s3-eth-poe-bridge.bin");
    expect(poeBridgeImageNameForChip("esp32p4")).toBe(FIRMWARE_POE_BRIDGE_IMAGE_NAME);
    expect(poeBridgeImageNameForChip("esp32s3")).toBe(FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME);
    expect(poeBridgeImageUrlForChip("esp32s3")).toBe("./firmware/slaprf-s3-eth-poe-bridge.bin");
    expect(firmwareImageNameFor("hub")).toBe(FIRMWARE_IMAGE_NAME);
    expect(firmwareImageNameFor("hub", "usb")).toBe(FIRMWARE_IMAGE_NAME);
    expect(firmwareImageNameFor("hub", "ble")).toBe(FIRMWARE_BLE_IMAGE_NAME);
    expect(firmwareImageNameFor("spoke", "ble")).toBe(FIRMWARE_IMAGE_NAME);
    expect(firmwareImageNameFor("hub", "wifi")).toBe(FIRMWARE_WIFI_IMAGE_NAME);
    expect(firmwareImageNameFor("spoke", "wifi")).toBe(FIRMWARE_IMAGE_NAME);
    expect(firmwareImageUrlFor("hub", "wifi")).toBe("./firmware/slaprf-xiao-c5-wifi.bin");
    expect(firmwareImageUrlFor("spoke", "wifi")).toBe("./firmware/slaprf-xiao-c5.bin");
    expect(firmwareImageNameFor("hub", "usb", "waveshare_c5_zero")).toBe(FIRMWARE_WAVESHARE_C5_ZERO_USB_IMAGE_NAME);
    expect(firmwareImageNameFor("hub", "ble", "waveshare_c5_zero")).toBe(FIRMWARE_WAVESHARE_C5_ZERO_BLE_IMAGE_NAME);
    expect(firmwareImageNameFor("spoke", "ble", "waveshare_c5_zero")).toBe(FIRMWARE_WAVESHARE_C5_ZERO_USB_IMAGE_NAME);
    expect(firmwareImageNameFor("hub", "usb", "waveshare_c5_wifi6_kit")).toBe(FIRMWARE_WAVESHARE_C5_WIFI6_KIT_USB_IMAGE_NAME);
    expect(firmwareImageNameFor("hub", "ble", "waveshare_c5_wifi6_kit")).toBe(FIRMWARE_WAVESHARE_C5_WIFI6_KIT_BLE_IMAGE_NAME);
    expect(firmwareImageNameFor("spoke", "ble", "waveshare_c5_wifi6_kit")).toBe(FIRMWARE_WAVESHARE_C5_WIFI6_KIT_USB_IMAGE_NAME);
    expect(firmwareImageNameFor("hub", "usb", "waveshare_c5_mini_kit")).toBe(FIRMWARE_WAVESHARE_C5_MINI_KIT_USB_IMAGE_NAME);
    expect(firmwareImageNameFor("hub", "ble", "waveshare_c5_mini_kit")).toBe(FIRMWARE_WAVESHARE_C5_MINI_KIT_BLE_IMAGE_NAME);
    expect(firmwareImageNameFor("spoke", "ble", "waveshare_c5_mini_kit")).toBe(FIRMWARE_WAVESHARE_C5_MINI_KIT_USB_IMAGE_NAME);
    expect(firmwareImageNameFor("poe_bridge")).toBe(FIRMWARE_POE_BRIDGE_IMAGE_NAME);
    expect(firmwareImageUrlFor("hub", "ble")).toBe("./firmware/slaprf-xiao-c5-ble.bin");
    expect(firmwareImageUrlFor("hub", "ble", "waveshare_c5_zero")).toBe("./firmware/slaprf-waveshare-c5-zero-ble.bin");
    expect(firmwareImageUrlFor("hub", "ble", "waveshare_c5_wifi6_kit")).toBe("./firmware/slaprf-waveshare-c5-wifi6-kit-ble.bin");
    expect(firmwareImageUrlFor("hub", "ble", "waveshare_c5_mini_kit")).toBe("./firmware/slaprf-waveshare-c5-mini-kit-ble.bin");
    expect(firmwareImageUrlFor("spoke", "ble")).toBe("./firmware/slaprf-xiao-c5.bin");
    expect(firmwareImageUrlFor("poe_bridge")).toBe("./firmware/slaprf-p4-poe-bridge.bin");
    resetPoeBridgeFirmwareImageProbe();
  });

  it("stamps Waveshare ESP32-C5-Zero images and SLAPRF02 GPIO26 antenna byte [131]", async () => {
    const base = await placeholderBase();
    const prevBound = boundSimStore();
    const store = makeStore({ simulatorRunning: false, timers: [] });
    bindSimSerialStore(store);

    const stub = stubFirmwareFetch({
      waveshareUsb: base,
      waveshareBle: base,
      waveshareKitUsb: base,
      waveshareKitBle: base,
      waveshareMiniUsb: base,
      waveshareMiniBle: base,
    });
    try {
      const miniSpoke = await buildOrPatchFirmwareBin({
        role: "spoke",
        timerLabel: "T4",
        fingerprint: "99AABBCC",
        board: "waveshare_c5_mini_kit",
        antennaMode: "external",
      });
      expect(miniSpoke.filename).toBe(`slaprf-waveshare-c5-mini-kit-T4-${LATEST_FIRMWARE_VERSION}.bin`);
      const parsedMini = parseSlaprfConfigBlock(miniSpoke.bytes)!;
      expect(parsedMini.role).toBe("spoke");
      expect(parsedMini.antennaMode).toBe("ceramic"); // MINI-KIT has fixed RF path (hasAntennaSwitch = false)

      const kitSpoke = await buildOrPatchFirmwareBin({
        role: "spoke",
        timerLabel: "T2",
        fingerprint: "55667788",
        board: "waveshare_c5_wifi6_kit",
        antennaMode: "external",
      });
      expect(kitSpoke.filename).toBe(`slaprf-waveshare-c5-wifi6-kit-T2-${LATEST_FIRMWARE_VERSION}.bin`);
      const parsedKit = parseSlaprfConfigBlock(kitSpoke.bytes)!;
      expect(parsedKit.role).toBe("spoke");
      expect(parsedKit.antennaMode).toBe("ceramic"); // WIFI6-KIT has fixed RF path (hasAntennaSwitch = false)

      const extSpoke = await buildOrPatchFirmwareBin({
        role: "spoke",
        timerLabel: "T3",
        fingerprint: "AABBCCDD",
        board: "waveshare_c5_zero",
        antennaMode: "external",
      });
      expect(extSpoke.filename).toBe(`slaprf-waveshare-c5-zero-T3-${LATEST_FIRMWARE_VERSION}.bin`);
      const parsedExt = parseSlaprfConfigBlock(extSpoke.bytes)!;
      expect(parsedExt.role).toBe("spoke");
      expect(parsedExt.timerLabel).toBe("T3");
      expect(parsedExt.antennaMode).toBe("external");

      const cerBle = await buildOrPatchFirmwareBin({
        role: "hub",
        timerLabel: "H1",
        fingerprint: "11223344",
        hubLink: "ble",
        board: "waveshare_c5_zero",
        antennaMode: "ceramic",
      });
      expect(cerBle.filename).toBe(`slaprf-waveshare-c5-zero-ble-H1-${LATEST_FIRMWARE_VERSION}.bin`);
      const parsedCer = parseSlaprfConfigBlock(cerBle.bytes)!;
      expect(parsedCer.role).toBe("hub");
      expect(parsedCer.antennaMode).toBe("ceramic");
    } finally {
      stub.restore();
    }

    const missing = stubFirmwareFetch({ waveshareUsb: null });
    try {
      await expect(
        buildOrPatchFirmwareBin({ role: "spoke", timerLabel: "T1", board: "waveshare_c5_zero" })
      ).rejects.toThrow("slaprf-waveshare-c5-zero-usb.bin");
    } finally {
      missing.restore();
      if (prevBound) bindSimSerialStore(prevBound);
    }
  });

  it("patches the BLE image with the same SLAPRF02 logic, forces Hub, and refuses to fall back when it is missing", async () => {
    const base = await placeholderBase();

    const stub = stubFirmwareFetch({ usb: base, ble: base });
    try {
      const built = await buildOrPatchFirmwareBin({ role: "hub", timerLabel: "H1", fingerprint: "CAFEF00D", hubLink: "ble" });
      expect(stub.log.map((l) => l.url)).toEqual(["./firmware/slaprf-xiao-c5-ble.bin"]);
      expect(built.filename).toBe(`slaprf-xiao-c5-ble-H1-${LATEST_FIRMWARE_VERSION}.bin`);
      const parsed = parseSlaprfConfigBlock(built.bytes)!;
      expect(parsed.role).toBe("hub");
      expect(parsed.fingerprint).toBe("CAFEF00D");
      expect(parsed.timerLabel).toBe("H1");
      expect(parsed.hubGroup).toBe(1);

      // Hub H2 auto-infers hubGroup=2, and Spokes preserve explicit parent hubGroup=3.
      const h2 = await buildOrPatchFirmwareBin({ role: "hub", timerLabel: "H2", hubLink: "usb" });
      expect(parseSlaprfConfigBlock(h2.bytes)!.hubGroup).toBe(2);
      const sH3 = await buildOrPatchFirmwareBin({ role: "spoke", timerLabel: "T1", hubGroup: 3 });
      expect(parseSlaprfConfigBlock(sH3.bytes)!.hubGroup).toBe(3);

      // Spokes ignore the Bluetooth choice and always fetch the USB image.
      stub.log.length = 0;
      const spoke = await buildOrPatchFirmwareBin({ role: "spoke", timerLabel: "T2", hubLink: "ble" });
      expect(stub.log.map((l) => l.url)).toEqual(["./firmware/slaprf-xiao-c5.bin"]);
      expect(parseSlaprfConfigBlock(spoke.bytes)!.role).toBe("spoke");
      expect(spoke.filename).toBe(`slaprf-xiao-c5-T2-${LATEST_FIRMWARE_VERSION}.bin`);
    } finally {
      stub.restore();
    }

    const missing = stubFirmwareFetch({ usb: base, ble: null });
    try {
      await expect(
        buildOrPatchFirmwareBin({ role: "hub", timerLabel: "H1", hubLink: "ble" })
      ).rejects.toThrow(BLE_IMAGE_MISSING_MESSAGE);
    } finally {
      missing.restore();
    }
  });

  it("probes the BLE image with HEAD and treats 404 or an HTML fallback page as missing", async () => {
    const base = await placeholderBase();
    const cases: Array<{ ble: Uint8Array | null; type?: string; want: boolean }> = [
      { ble: base, want: true },
      { ble: null, want: false },
      { ble: base, type: "text/html; charset=utf-8", want: false },
    ];
    for (const c of cases) {
      const stub = stubFirmwareFetch({ ble: c.ble, bleContentType: c.type });
      try {
        resetBleFirmwareImageProbe();
        expect(await probeBleFirmwareImage()).toBe(c.want);
        expect(stub.log).toEqual([{ url: "./firmware/slaprf-xiao-c5-ble.bin", method: "HEAD" }]);
      } finally {
        stub.restore();
      }
    }
    resetBleFirmwareImageProbe();
  });

  it("asks role in Step 1 (Hub vs Spoke) and device in Step 2 (C5 Gate Timer vs P4 Gate Timer + subtle Auto-detect), while preserving hidden selectRole('poe_bridge')", async () => {
    const base = await placeholderBase();
    const stub = stubFirmwareFetch({ usb: base, ble: base, p4NanoUsb: base, poeBridge: base });
    resetBleFirmwareImageProbe();
    resetPoeBridgeFirmwareImageProbe();
    const prevBound = boundSimStore();
    const store = makeStore({ simulatorRunning: false, timers: [] });
    bindSimSerialStore(store);
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="tf"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf")!, store, api);
    try {
      await settle();
      expect(root.textContent || "").toContain("What role will this timer play?");
      expect(root.querySelector('[data-pick-role="hub"]')!.classList.contains("is-active")).toBe(true);
      expect(root.querySelector('[data-pick-role="spoke"]')).not.toBeNull();
      expect(root.querySelectorAll(".flasher-step-pill").length).toBe(4);

      // Step 2: Select device (C5 Gate Timer vs P4 Gate Timer + subtle Auto-detect in nav bar).
      root.querySelector<HTMLElement>("[data-wizard-next]")!.click();
      expect(root.textContent || "").toContain("What board are you flashing?");
      expect(root.querySelector('[data-pick-device="timer"]')!.classList.contains("is-active")).toBe(true);
      expect(root.querySelector('[data-pick-device="poe_timer"]')).not.toBeNull();
      expect(root.querySelector('[data-pick-device="poe_bridge"]')).toBeNull();
      expect(root.querySelector('[data-autodetect-advance="1"]')).not.toBeNull();

      // Selecting P4 Gate Timer targets Waveshare ESP32-P4-NANO-WIFI6-DB and defaults Hub link to Ethernet / PoE.
      root.querySelector<HTMLElement>('[data-pick-device="poe_timer"]')!.click();
      expect(root.querySelectorAll(".flasher-step-pill").length).toBe(4);
      expect(flasher.selectedImageName).toBe("slaprf-waveshare-p4-nano-wifi6-db-usb.bin");
      expect(root.textContent || "").not.toContain("\u2014");

      // Hidden legacy docs button via selectRole("poe_bridge") still jumps straight to Flash bridge.
      flasher.selectRole("poe_bridge");
      expect(root.querySelectorAll(".flasher-step-pill").length).toBe(2);
      expect(root.textContent || "").toContain("Ready to flash PoE Bridge");
    } finally {
      flasher.destroy();
      if (prevBound) bindSimSerialStore(prevBound);
      stub.restore();
      resetBleFirmwareImageProbe();
      resetPoeBridgeFirmwareImageProbe();
    }
  });

  it("shows the Hub connection choice in Step 3 (Configure timer) only for the Hub, disables Bluetooth when the image is missing", async () => {
    const prev = window.localStorage.getItem(HUB_LINK_STORAGE_KEY);
    window.localStorage.setItem(HUB_LINK_STORAGE_KEY, "ble");
    const stub = stubFirmwareFetch({ ble: null });
    resetBleFirmwareImageProbe();
    const prevBound = boundSimStore();
    const store = makeStore({ simulatorRunning: false, timers: [] });
    bindSimSerialStore(store);
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="tf"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf")!, store, api);
    try {
      await settle();
      expect(root.textContent || "").toContain("Configure timer");
      // Step 1 (Select device) and Step 2 (Select role) do not show the Hub connection toggle.
      expect(root.querySelector("[data-hub-link-choice]")).toBeNull();
      root.querySelector<HTMLElement>("[data-wizard-next]")!.click();
      expect(root.querySelector("[data-hub-link-choice]")).toBeNull();

      // Advance to Step 3 (Configure timer): Hub shows fixed SlapRF version + Hub connection toggle.
      root.querySelector<HTMLElement>("[data-wizard-next]")!.click();
      const choice = root.querySelector("[data-hub-link-choice]");
      expect(choice).not.toBeNull();
      expect(choice!.textContent).toContain("Hub connection");
      const bleBtn = root.querySelector<HTMLButtonElement>('[data-hub-link="ble"]')!;
      const usbBtn = root.querySelector<HTMLButtonElement>('[data-hub-link="usb"]')!;
      expect(bleBtn.disabled).toBe(true);
      // Stored "ble" preference falls back to USB while the image is missing.
      expect(usbBtn.classList.contains("is-active")).toBe(true);
      expect(root.querySelector("[data-hub-link-help]")!.textContent).toContain("not included in this build");
      expect(flasher.selectedImageName).toBe("slaprf-xiao-c5.bin");
      expect(root.textContent || "").not.toContain("\u2014");

      // Spokes never see the choice in Step 3 either.
      root.querySelector<HTMLElement>('[data-goto-step="network"]')!.click();
      root.querySelector<HTMLElement>('[data-pick-role="spoke"]')!.click();
      root.querySelector<HTMLElement>('[data-goto-step="identity"]')!.click();
      expect(root.querySelector("[data-hub-link-choice]")).toBeNull();
      expect(flasher.selectedImageName).toBe("slaprf-xiao-c5.bin");
      root.querySelector<HTMLElement>('[data-goto-step="network"]')!.click();
      root.querySelector<HTMLElement>('[data-pick-role="hub"]')!.click();
      root.querySelector<HTMLElement>('[data-goto-step="identity"]')!.click();
      expect(root.querySelector("[data-hub-link-choice]")).not.toBeNull();
    } finally {
      flasher.destroy();
      if (prevBound) bindSimSerialStore(prevBound);
      stub.restore();
      resetBleFirmwareImageProbe();
      if (prev === null) window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
      else window.localStorage.setItem(HUB_LINK_STORAGE_KEY, prev);
    }
  });

  it("persists the Bluetooth choice in Step 3 and flashes / downloads the BLE image for the Hub", async () => {
    const prev = window.localStorage.getItem(HUB_LINK_STORAGE_KEY);
    window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
    const base = await placeholderBase();
    const stub = stubFirmwareFetch({ usb: base, ble: base });
    resetBleFirmwareImageProbe();
    const prevBound = boundSimStore();
    const store = makeStore({ simulatorRunning: false, timers: [] });
    bindSimSerialStore(store);
    const { api } = makeMockApiClient(store);
    const fetchArgs: unknown[][] = [];
    (api as unknown as { fetchFirmwareImage: (...a: unknown[]) => Promise<never> }).fetchFirmwareImage = (...a: unknown[]) => {
      fetchArgs.push(a);
      return Promise.reject(new Error("stop before download"));
    };
    const root = mountHtml(`<div id="tf"></div><div id="tf2"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf")!, store, api);
    let second: TimerFlasher | null = null;
    try {
      await settle();
      // Advance through Step 1 (Device) -> Step 2 (Role) -> Step 3 (Configure timer).
      root.querySelector<HTMLElement>("#tf [data-wizard-next]")!.click();
      root.querySelector<HTMLElement>("#tf [data-wizard-next]")!.click();
      // Default is USB cable.
      expect(root.querySelector('#tf [data-hub-link="usb"]')!.classList.contains("is-active")).toBe(true);
      const bleBtn = root.querySelector<HTMLButtonElement>('#tf [data-hub-link="ble"]')!;
      expect(bleBtn.disabled).toBe(false);
      bleBtn.click();
      expect(window.localStorage.getItem(HUB_LINK_STORAGE_KEY)).toBe("ble");
      expect(root.querySelector('#tf [data-hub-link="ble"]')!.classList.contains("is-active")).toBe(true);
      expect(root.querySelector("#tf [data-hub-link-help]")!.textContent).toContain(
        "Connect wirelessly from the app over Bluetooth LE."
      );
      expect(flasher.selectedImageName).toBe("slaprf-xiao-c5-ble.bin");

      // Step through to Flash (Step 4) and hit Download .bin: the API is asked for the BLE image.
      root.querySelector<HTMLElement>("#tf [data-wizard-next]")!.click();
      root.querySelector<HTMLElement>("#tf [data-download-bin]")!.click();
      await settle();
      expect(fetchArgs.length).toBe(1);
      expect(fetchArgs[0][0]).toBe("hub");
      expect(fetchArgs[0][3]).toBe("ble");
      expect(root.querySelector("#tf")!.textContent).toContain("Bluetooth");

      // A fresh flasher remembers the choice when entering Step 3.
      second = new TimerFlasher(root.querySelector("#tf2")!, store, api);
      await settle();
      root.querySelector<HTMLElement>("#tf2 [data-wizard-next]")!.click();
      root.querySelector<HTMLElement>("#tf2 [data-wizard-next]")!.click();
      expect(root.querySelector('#tf2 [data-hub-link="ble"]')!.classList.contains("is-active")).toBe(true);
      expect(second.selectedImageName).toBe("slaprf-xiao-c5-ble.bin");

      // Switching back to USB is persisted too.
      root.querySelector<HTMLElement>('#tf2 [data-hub-link="usb"]')!.click();
      expect(window.localStorage.getItem(HUB_LINK_STORAGE_KEY)).toBe("usb");
      expect(second.selectedImageName).toBe("slaprf-xiao-c5.bin");
    } finally {
      flasher.destroy();
      if (prevBound) bindSimSerialStore(prevBound);
      second?.destroy();
      stub.restore();
      resetBleFirmwareImageProbe();
      if (prev === null) window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
      else window.localStorage.setItem(HUB_LINK_STORAGE_KEY, prev);
    }
  });

  it("keeps wizard viewport height constant across steps and pins the USB/Bluetooth switcher on the right", async () => {
    const prev = window.localStorage.getItem(HUB_LINK_STORAGE_KEY);
    window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
    const base = await placeholderBase();
    const stub = stubFirmwareFetch({ usb: base, ble: base, wifi: base });
    resetBleFirmwareImageProbe();
    const prevBound = boundSimStore();
    const store = makeStore({ simulatorRunning: true, timingSource: "slaprf_sim", timers: [] });
    bindSimSerialStore(store);
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="tf-layout" style="width:1120px"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf-layout")!, store, api);
    try {
      await settle();
      const vpHeight = (): number =>
        Math.round(root.querySelector<HTMLElement>("#tf-layout .flasher-wizard-viewport")!.getBoundingClientRect().height);
      const navBottomY = (): number =>
        Math.round(root.querySelector<HTMLElement>("#tf-layout .flasher-wizard-nav")!.getBoundingClientRect().bottom);

      const cardBoxes = () => {
        const bodyRect = root
          .querySelector<HTMLElement>("#tf-layout .flasher-wizard-body")!
          .getBoundingClientRect();
        return Array.from(
          root.querySelectorAll<HTMLElement>("#tf-layout .flasher-pictorial-card")
        ).map((c) => {
          const r = c.getBoundingClientRect();
          return {
            relLeft: Math.round(r.left - bodyRect.left),
            relTop: Math.round(r.top - bodyRect.top),
            width: Math.round(r.width),
            height: Math.round(r.height),
          };
        });
      };

      const hStep1 = vpHeight();
      const yStep1 = navBottomY();
      const step1Cards = cardBoxes();
      expect(hStep1).toBeGreaterThanOrEqual(484);
      expect(step1Cards.length).toBe(2);

      // Step 2: Choose Role — Hub & Spoke cards appear in the exact same position & size as Gate Timer & PoE Bridge
      root.querySelector<HTMLElement>("#tf-layout [data-wizard-next]")!.click();
      const step2Cards = cardBoxes();
      expect(step2Cards).toEqual(step1Cards);
      expect(Math.abs(vpHeight() - hStep1)).toBeLessThanOrEqual(1);
      expect(Math.abs(navBottomY() - yStep1)).toBeLessThanOrEqual(1);

      // Step 3: Configure Hub (USB cable -> Bluetooth)
      root.querySelector<HTMLElement>("#tf-layout [data-wizard-next]")!.click();
      expect(Math.abs(vpHeight() - hStep1)).toBeLessThanOrEqual(1);
      expect(Math.abs(navBottomY() - yStep1)).toBeLessThanOrEqual(1);

      const box = root.querySelector<HTMLElement>("#tf-layout [data-hub-link-choice]")!;
      const seg = box.querySelector<HTMLElement>(".segmented")!;
      const text = box.querySelector<HTMLElement>(".flasher-hub-link-text")!;
      const boxUsb = box.getBoundingClientRect();
      const segUsb = seg.getBoundingClientRect();
      expect(segUsb.left).toBeGreaterThanOrEqual(text.getBoundingClientRect().right - 2);

      root.querySelector<HTMLElement>('#tf-layout [data-hub-link="ble"]')!.click();
      const boxAfter = root.querySelector<HTMLElement>("#tf-layout [data-hub-link-choice]")!;
      const segAfter = boxAfter.querySelector<HTMLElement>(".segmented")!;
      const textAfter = boxAfter.querySelector<HTMLElement>(".flasher-hub-link-text")!;
      const boxBle = boxAfter.getBoundingClientRect();
      const segBle = segAfter.getBoundingClientRect();
      expect(Math.abs(boxBle.height - boxUsb.height)).toBeLessThanOrEqual(1);
      expect(Math.abs((boxBle.right - segBle.right) - (boxUsb.right - segUsb.right))).toBeLessThanOrEqual(1);
      expect(segBle.left).toBeGreaterThanOrEqual(textAfter.getBoundingClientRect().right - 2);
      expect(Math.abs(vpHeight() - hStep1)).toBeLessThanOrEqual(1);
      expect(Math.abs(navBottomY() - yStep1)).toBeLessThanOrEqual(1);

      root.querySelector<HTMLElement>('#tf-layout [data-hub-link="wifi"]')!.click();
      const boxWifiEl = root.querySelector<HTMLElement>("#tf-layout [data-hub-link-choice]")!;
      const segWifiEl = boxWifiEl.querySelector<HTMLElement>(".segmented")!;
      const textWifiEl = boxWifiEl.querySelector<HTMLElement>(".flasher-hub-link-text")!;
      const boxWifi = boxWifiEl.getBoundingClientRect();
      const segWifi = segWifiEl.getBoundingClientRect();
      expect(Math.abs(boxWifi.height - boxUsb.height)).toBeLessThanOrEqual(1);
      expect(Math.abs((boxWifi.right - segWifi.right) - (boxUsb.right - segUsb.right))).toBeLessThanOrEqual(1);
      expect(segWifi.left).toBeGreaterThanOrEqual(textWifiEl.getBoundingClientRect().right - 2);
      expect(Math.abs(vpHeight() - hStep1)).toBeLessThanOrEqual(1);
      expect(Math.abs(navBottomY() - yStep1)).toBeLessThanOrEqual(1);

      // Step 4: Flash
      root.querySelector<HTMLElement>("#tf-layout [data-wizard-next]")!.click();
      expect(Math.abs(vpHeight() - hStep1)).toBeLessThanOrEqual(1);
      expect(Math.abs(navBottomY() - yStep1)).toBeLessThanOrEqual(1);
    } finally {
      flasher.destroy();
      if (prevBound) bindSimSerialStore(prevBound);
      stub.restore();
      resetBleFirmwareImageProbe();
      if (prev === null) window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
      else window.localStorage.setItem(HUB_LINK_STORAGE_KEY, prev);
    }
  });

  it("shows the Firmware board dropdown in Step 3 and conditionally reveals the GPIO26 antenna toggle for Waveshare ESP32-C5-Zero", async () => {
    const prevBoard = window.localStorage.getItem(BOARD_STORAGE_KEY);
    const prevAnt = window.localStorage.getItem(ANTENNA_STORAGE_KEY);
    const prevLink = window.localStorage.getItem(HUB_LINK_STORAGE_KEY);
    window.localStorage.removeItem(BOARD_STORAGE_KEY);
    window.localStorage.removeItem(ANTENNA_STORAGE_KEY);
    window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);

    const base = await placeholderBase();
    const stub = stubFirmwareFetch({
      usb: base,
      ble: base,
      waveshareUsb: base,
      waveshareBle: base,
    });
    resetBleFirmwareImageProbe();
    const prevBound = boundSimStore();
    const store = makeStore({ simulatorRunning: false, timers: [] });
    bindSimSerialStore(store);
    const { api } = makeMockApiClient(store);
    const fetchArgs: unknown[][] = [];
    (api as unknown as { fetchFirmwareImage: (...a: unknown[]) => Promise<never> }).fetchFirmwareImage = (...a: unknown[]) => {
      fetchArgs.push(a);
      return Promise.reject(new Error("stop before download"));
    };
    const root = mountHtml(`<div id="tf-board" style="width:1120px"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf-board")!, store, api);
    try {
      await settle();
      const vpHeight = (): number =>
        Math.round(root.querySelector<HTMLElement>("#tf-board .flasher-wizard-viewport")!.getBoundingClientRect().height);
      const hStep1 = vpHeight();

      // Advance to Step 3 (Configure Hub).
      root.querySelector<HTMLElement>("#tf-board [data-wizard-next]")!.click();
      root.querySelector<HTMLElement>("#tf-board [data-wizard-next]")!.click();

      // Even if localStorage previously stored a specific board, C5 Board always defaults to Auto-detect!
      window.localStorage.setItem(BOARD_STORAGE_KEY, "waveshare_c5_wifi6_kit");
      flasher.syncStoredPrefs();

      const boardSel = root.querySelector<HTMLSelectElement>("#tf-board [data-firmware-board]")!;
      expect(boardSel).not.toBeNull();
      expect(boardSel.value).toBe("auto");
      expect(boardSel.options[0]?.textContent).toBe("Auto-detect");
      const boardField = boardSel.closest(".flasher-field")!;
      expect(boardField.querySelector(".flasher-field-label")?.textContent).toBe("C5 Board");
      const detectBtn = root.querySelector<HTMLButtonElement>("#tf-board .flasher-detect-btn[data-detect-board]")!;
      expect(detectBtn).not.toBeNull();
      expect(detectBtn.textContent?.trim()).toBe("Detect");
      // Default Auto-detect hides per-board antenna toggle until a board with an RF switch is selected.
      expect(root.querySelector("#tf-board [data-antenna-choice]")).toBeNull();
      expect(flasher.selectedImageName).toBe("slaprf-xiao-c5.bin");

      // Switch board dropdown to Waveshare ESP32-C5-MINI-KIT -> fixed antenna path, MINI-KIT image selected.
      boardSel.value = "waveshare_c5_mini_kit";
      boardSel.dispatchEvent(new Event("change", { bubbles: true }));
      expect(window.localStorage.getItem(BOARD_STORAGE_KEY)).toBe("waveshare_c5_mini_kit");
      expect(flasher.selectedImageName).toBe("slaprf-waveshare-c5-mini-kit-usb.bin");
      expect(root.querySelector("#tf-board [data-antenna-choice]")).toBeNull();

      // Switch board dropdown to Waveshare ESP32-C5-Pico -> fixed antenna path, Pico image selected.
      const boardSelAfterMini = root.querySelector<HTMLSelectElement>("#tf-board [data-firmware-board]")!;
      boardSelAfterMini.value = "waveshare_c5_pico";
      boardSelAfterMini.dispatchEvent(new Event("change", { bubbles: true }));
      expect(window.localStorage.getItem(BOARD_STORAGE_KEY)).toBe("waveshare_c5_pico");
      expect(flasher.selectedImageName).toBe("slaprf-waveshare-c5-pico-usb.bin");
      expect(root.querySelector("#tf-board [data-antenna-choice]")).toBeNull();

      // Switch board dropdown to Waveshare ESP32-C5-Zero -> conditional antenna toggle appears!
      const boardSelAfterPico = root.querySelector<HTMLSelectElement>("#tf-board [data-firmware-board]")!;
      boardSelAfterPico.value = "waveshare_c5_zero";
      boardSelAfterPico.dispatchEvent(new Event("change", { bubbles: true }));
      expect(window.localStorage.getItem(BOARD_STORAGE_KEY)).toBe("waveshare_c5_zero");
      expect(flasher.selectedImageName).toBe("slaprf-waveshare-c5-zero-usb.bin");
      const antChoice = root.querySelector<HTMLElement>("#tf-board [data-antenna-choice]")!;
      expect(antChoice).not.toBeNull();
      expect(root.querySelector('#tf-board [data-antenna-mode="ceramic"]')!.classList.contains("is-active")).toBe(true);
      expect(Math.abs(vpHeight() - hStep1)).toBeLessThanOrEqual(1);

      // Select External U.FL / IPEX + Bluetooth Hub, then advance to Step 4 and verify summary + fetch args.
      root.querySelector<HTMLElement>('#tf-board [data-antenna-mode="external"]')!.click();
      expect(window.localStorage.getItem(ANTENNA_STORAGE_KEY)).toBe("external");
      root.querySelector<HTMLElement>('#tf-board [data-hub-link="ble"]')!.click();
      expect(flasher.selectedImageName).toBe("slaprf-waveshare-c5-zero-ble.bin");

      root.querySelector<HTMLElement>("#tf-board [data-wizard-next]")!.click();
      expect(Math.abs(vpHeight() - hStep1)).toBeLessThanOrEqual(1);
      expect(root.textContent || "").toContain("Waveshare ESP32-C5-Zero");
      expect(root.textContent || "").toContain("U.FL");
      expect(root.textContent || "").not.toContain("\u2014");

      root.querySelector<HTMLElement>("#tf-board [data-download-bin]")!.click();
      await settle();
      expect(fetchArgs.length).toBe(1);
      expect(fetchArgs[0][0]).toBe("hub");
      expect(fetchArgs[0][3]).toBe("ble");
      expect(fetchArgs[0][4]).toBe("waveshare_c5_zero");
      expect(fetchArgs[0][5]).toBe("external");
    } finally {
      flasher.destroy();
      if (prevBound) bindSimSerialStore(prevBound);
      stub.restore();
      resetBleFirmwareImageProbe();
      if (prevBoard === null) window.localStorage.removeItem(BOARD_STORAGE_KEY);
      else window.localStorage.setItem(BOARD_STORAGE_KEY, prevBoard);
      if (prevAnt === null) window.localStorage.removeItem(ANTENNA_STORAGE_KEY);
      else window.localStorage.setItem(ANTENNA_STORAGE_KEY, prevAnt);
      if (prevLink === null) window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
      else window.localStorage.setItem(HUB_LINK_STORAGE_KEY, prevLink);
    }
  });

  it("upgrades board select inside Shadow DOM to SlapRF custom dropdown popover", async () => {
    const prevBoard = window.localStorage.getItem(BOARD_STORAGE_KEY);
    window.localStorage.removeItem(BOARD_STORAGE_KEY);
    const base = await placeholderBase();
    const stub = stubFirmwareFetch({ usb: base, ble: base, waveshareUsb: base, waveshareBle: base });
    resetBleFirmwareImageProbe();
    const host = document.createElement("div");
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });
    const wrap = document.createElement("div");
    wrap.className = "docs-flasher-theme-root";
    const slot = document.createElement("div");
    wrap.appendChild(slot);
    shadow.appendChild(wrap);
    installCustomSelectsInRoot(shadow, wrap);

    const store = makeStore({ simulatorRunning: false, timers: [] });
    const { api } = makeMockApiClient(store);
    const flasher = new TimerFlasher(slot, store, api, undefined, { hideTips: true });
    try {
      await settle();
      slot.querySelector<HTMLElement>("[data-wizard-next]")!.click();
      slot.querySelector<HTMLElement>("[data-wizard-next]")!.click();
      await settle();

      const trigger = slot.querySelector<HTMLButtonElement>(".custom-select-trigger")!;
      expect(trigger).not.toBeNull();
      expect(trigger.textContent || "").toBe("Auto-detect");

      trigger.click();
      const popover = wrap.querySelector<HTMLElement>(".custom-select-popover")!;
      expect(popover).not.toBeNull();
      const wsOpt = popover.querySelector<HTMLButtonElement>('[data-opt-value="waveshare_c5_zero"]')!;
      expect(wsOpt).not.toBeNull();
      wsOpt.click();
      await settle();

      expect(window.localStorage.getItem(BOARD_STORAGE_KEY)).toBe("waveshare_c5_zero");
      expect(flasher.selectedImageName).toBe("slaprf-waveshare-c5-zero-usb.bin");
      expect(slot.querySelector("[data-antenna-choice]")).not.toBeNull();
    } finally {
      closeCustomSelect();
      flasher.destroy();
      host.remove();
      stub.restore();
      resetBleFirmwareImageProbe();
      if (prevBoard === null) window.localStorage.removeItem(BOARD_STORAGE_KEY);
      else window.localStorage.setItem(BOARD_STORAGE_KEY, prevBoard);
    }
  });

  it("classifies ESP32-C5 and ESP32-P4-NANO board variants from security info, JEDEC flash_id, EFUSE_BLK1, and GPIO6 BAT_ADC", () => {
    // 1. Classifies factory/P4-NANO ESP32-P4 as waveshare_p4_nano_wifi6_db, while redirecting legacy slaprf_p4_poe_bridge & non-C5 chips
    expect(
      classifyEspBoardFromHardwareProbe({ securityChipId: 18, chipName: "ESP32-P4", flashMB: 16 }).board
    ).toBe("waveshare_p4_nano_wifi6_db");
    expect(
      classifyEspBoardFromHardwareProbe({
        statusBoard: "waveshare_p4_nano_wifi6_db",
        securityChipId: 18,
        chipName: "ESP32-P4",
      }).board
    ).toBe("waveshare_p4_nano_wifi6_db");
    expect(() =>
      classifyEspBoardFromHardwareProbe({
        securityChipId: 18,
        chipName: "ESP32-P4",
        flashAppHeaderText: "\xe9\x04\x02\x20...slaprf_p4_poe_bridge...",
      })
    ).toThrow(/ESP32-P4 PoE Bridge/);
    expect(() => classifyEspBoardFromHardwareProbe({ securityChipId: 9, chipName: "ESP32-S3" })).toThrow(/ESP32-S3/);

    // 2. Existing SlapRF STATUS? board tag or 0x10000 RAM-stub flash header strings win directly
    expect(
      classifyEspBoardFromHardwareProbe({ statusBoard: "waveshare_c5_mini_kit", securityChipId: 23 }).board
    ).toBe("waveshare_c5_mini_kit");
    expect(
      classifyEspBoardFromHardwareProbe({ statusBoard: "waveshare_c5_pico", securityChipId: 23 }).board
    ).toBe("waveshare_c5_pico");
    expect(
      classifyEspBoardFromHardwareProbe({
        securityChipId: 23,
        flashMB: 4,
        flashAppHeaderText: "\xe9\x04\x02\x20...slaprf_waveshare_c5_pico_usb...",
      }).board
    ).toBe("waveshare_c5_pico");
    expect(
      classifyEspBoardFromHardwareProbe({
        securityChipId: 23,
        flashMB: 4,
        flashAppHeaderText: "\xe9\x04\x02\x20...Seeed Studio XIAO_ESP32C5 factory demo...",
      }).board
    ).toBe("xiao_c5");
    expect(
      classifyEspBoardFromHardwareProbe({
        securityChipId: 23,
        flashMB: 4,
        flashAppHeaderText: "\xe9\x04\x02\x20...slaprf_waveshare_c5_mini_kit_us...",
      }).board
    ).toBe("waveshare_c5_mini_kit");

    // 3. 16 MB / 32 MB SPI flash -> Waveshare ESP32-C5-WIFI6-KIT
    expect(
      classifyEspBoardFromHardwareProbe({ securityChipId: 23, chipName: "ESP32-C5", flashMB: 16, efuseFlashCap: 0 })
        .board
    ).toBe("waveshare_c5_wifi6_kit");
    expect(
      classifyEspBoardFromHardwareProbe({ securityChipId: 23, chipName: "ESP32-C5", flashMB: 32, efuseFlashCap: 0 })
        .board
    ).toBe("waveshare_c5_wifi6_kit");

    // 4. 8 MB SPI flash / 8 MB embedded PSRAM -> Seeed Studio XIAO ESP32-C5
    expect(
      classifyEspBoardFromHardwareProbe({
        securityChipId: 23,
        chipName: "ESP32-C5",
        flashMB: 8,
        efusePsramCap: 2,
      }).board
    ).toBe("xiao_c5");

    // 5. 4 MB embedded SiP flash (ESP32-C5HF4: efuseFlashCap=1, efuseTemp=1, floating GPIO6) -> Waveshare ESP32-C5-Zero
    expect(
      classifyEspBoardFromHardwareProbe({
        securityChipId: 23,
        chipName: "ESP32-C5",
        flashMB: 4,
        flashManufacturerId: 0x20,
        efuseFlashCap: 1,
        efuseFlashVendor: 1,
        efuseTemp: 1,
        gpio6PullupHigh: true,
        gpio26FloatHigh: false,
      }).board
    ).toBe("waveshare_c5_zero");

    // 6. 4 MB MINI-KIT (including ESP32-C5HF4 SiP modules with efuseFlashCap=1, efuseTemp=1 where GPIO6 is held low by 200nF BAT_ADC or GPIO26 floats high) -> Waveshare ESP32-C5-MINI-KIT
    expect(
      classifyEspBoardFromHardwareProbe({
        securityChipId: 23,
        chipName: "ESP32-C5",
        flashMB: 4,
        efuseFlashCap: 0,
        efuseTemp: 0,
        gpio6PullupHigh: false,
      }).board
    ).toBe("waveshare_c5_mini_kit");
    expect(
      classifyEspBoardFromHardwareProbe({
        securityChipId: 23,
        chipName: "ESP32-C5",
        flashMB: 4,
        efuseFlashCap: 1,
        efuseFlashVendor: 1,
        efuseTemp: 1,
        gpio6PullupHigh: false,
        gpio26FloatHigh: true,
      }).board
    ).toBe("waveshare_c5_mini_kit");
    // Even if slow USB hub allowed GPIO6 to finish charging, floating GPIO26=true still distinguishes MINI-KIT from C5-Zero (R17 200k pull-down)
    expect(
      classifyEspBoardFromHardwareProbe({
        securityChipId: 23,
        chipName: "ESP32-C5",
        flashMB: 4,
        efuseFlashCap: 1,
        efuseFlashVendor: 1,
        efuseTemp: 1,
        gpio6PullupHigh: true,
        gpio26FloatHigh: true,
      }).board
    ).toBe("waveshare_c5_mini_kit");

    // 7. 4 MB C5-Pico with external 10k TCA9554 I2C pull-ups on GPIO23/GPIO24 -> Waveshare ESP32-C5-Pico
    expect(
      classifyEspBoardFromHardwareProbe({
        securityChipId: 23,
        chipName: "ESP32-C5",
        flashMB: 4,
        efuseFlashCap: 1,
        efuseFlashVendor: 2,
        efuseTemp: 1,
        gpio6PullupHigh: false,
        gpio26FloatHigh: true,
        i2cPullupsHigh: true,
      }).board
    ).toBe("waveshare_c5_pico");
  });

  it("shows Flash to USB (not Finish) on Step 4 after clicking Detect in Step 3", async () => {
    const base = await placeholderBase();
    const stub = stubFirmwareFetch({ usb: base, wavesharePicoUsb: base });
    const prevBound = boundSimStore();
    const store = makeStore({
      simulatorRunning: true,
      timingHardwareMode: "slaprf",
      simState: {
        running: true,
        timers: [
          {
            timerId: 1,
            isHub: true,
            timerLabel: "H1",
            poweredOn: true,
            firmwareVersion: LATEST_FIRMWARE_VERSION,
            fingerprint: "53494D01",
            color: "#d4ff3a",
            noiseFloorDbm: -92,
          },
        ],
      },
      timers: [],
    } as Parameters<typeof makeStore>[0]);
    bindSimSerialStore(store);
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="tf-detect-next" style="width:1120px"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf-detect-next")!, store, api);
    try {
      await settle();
      // Step 1 (Gate Timer) -> Step 2 (Hub) -> Step 3 (Configure timer)
      root.querySelector<HTMLElement>("#tf-detect-next [data-wizard-next]")!.click();
      root.querySelector<HTMLElement>("#tf-detect-next [data-wizard-next]")!.click();

      const detectBtn = root.querySelector<HTMLButtonElement>("#tf-detect-next [data-detect-board]")!;
      expect(detectBtn).not.toBeNull();
      detectBtn.click();
      for (let i = 0; i < 20 && !document.querySelector('[data-modal="connect"]:not([disabled])'); i++) {
        await new Promise((r) => window.setTimeout(r, 20));
        await settle();
      }
      const simConnect = document.querySelector<HTMLButtonElement>('[data-modal="connect"]:not([disabled])');
      expect(simConnect).not.toBeNull();
      simConnect!.click();
      for (let i = 0; i < 25 && !root.querySelector("#tf-detect-next .flasher-banner.is-ok"); i++) {
        await new Promise((r) => window.setTimeout(r, 25));
        await settle();
      }
      expect(root.querySelector("#tf-detect-next .flasher-banner.is-ok")?.textContent || "").toContain("Detected");

      // Advance to Step 4: must present Flash H1 to USB at 0%, NOT Finish!
      root.querySelector<HTMLElement>("#tf-detect-next [data-wizard-next]")!.click();
      await settle();
      const flashBtn = root.querySelector<HTMLButtonElement>("#tf-detect-next [data-flash-usb]");
      const finishBtn = root.querySelector<HTMLButtonElement>("#tf-detect-next [data-finish-wizard]");
      expect(flashBtn).not.toBeNull();
      expect(flashBtn!.disabled).toBe(false);
      expect(flashBtn!.textContent || "").toContain("Flash H1 to USB");
      expect(finishBtn).toBeNull();
      expect(root.querySelector("#tf-detect-next .flasher-progress-pct")?.textContent?.trim()).toBe("0%");
    } finally {
      flasher.destroy();
      if (prevBound) bindSimSerialStore(prevBound);
      stub.restore();
    }
  });

  it("prompts for Onboard ceramic vs External U.FL (defaulting to ceramic) when Auto-detect encounters a dual-antenna board", async () => {
    const store = makeStore({ simulatorRunning: false, timers: [] });
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="tf-ant-modal"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf-ant-modal")!, store, api);
    try {
      const promptFn = (
        flasher as unknown as { promptDualAntennaChoice: (name: string) => Promise<string> }
      ).promptDualAntennaChoice.bind(flasher);

      // 1. Default confirm chooses "ceramic" with standard SlapRF modal classes and zero badge clutter
      const p1 = promptFn("Waveshare ESP32-C5-Zero");
      const modal1 = document.querySelector<HTMLElement>("[data-antenna-prompt-modal]")!;
      expect(modal1).not.toBeNull();
      expect(modal1.classList.contains("slaprf-modal-backdrop")).toBe(true);
      expect(modal1.querySelector(".slaprf-modal.card")).not.toBeNull();
      expect(modal1.textContent || "").toContain("contains two antennas");
      expect(modal1.textContent || "").not.toContain("Default");
      expect(modal1.textContent || "").not.toContain("Track recommended");
      expect(
        modal1.querySelector('[data-antenna-prompt-pick="ceramic"]')!.getAttribute("aria-checked")
      ).toBe("true");
      modal1.querySelector<HTMLElement>("[data-antenna-prompt-confirm]")!.click();
      expect(await p1).toBe("ceramic");
      expect(document.querySelector("[data-antenna-prompt-modal]")).toBeNull();

      // 2. Picking External U.FL / IPEX updates selection in place and resolves "external"
      const p2 = promptFn("Waveshare ESP32-C5-Zero");
      const modal2 = document.querySelector<HTMLElement>("[data-antenna-prompt-modal]")!;
      const extBtn = modal2.querySelector<HTMLElement>('[data-antenna-prompt-pick="external"]')!;
      extBtn.click();
      expect(extBtn.isConnected).toBe(true); // updated in place, never detached mid-gesture!
      expect(extBtn.getAttribute("aria-checked")).toBe("true");
      modal2.querySelector<HTMLElement>("[data-antenna-prompt-confirm]")!.click();
      expect(await p2).toBe("external");

      // 3. Unknown ESP32-C5 probe throws UnknownEspBoardError and modal navigates back to Step 3
      let caughtUnknown: unknown = null;
      try {
        classifyEspBoardFromHardwareProbe({ securityChipId: 23, chipName: "ESP32-C5", flashMB: 0 });
      } catch (e) {
        caughtUnknown = e;
      }
      expect(isUnknownEspBoardError(caughtUnknown)).toBe(true);

      // Advance wizard to Step 4 (Flash) and open the undetected-board modal
      root.querySelector<HTMLElement>("#tf-ant-modal [data-wizard-next]")!.click();
      root.querySelector<HTMLElement>("#tf-ant-modal [data-wizard-next]")!.click();
      root.querySelector<HTMLElement>("#tf-ant-modal [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain("Step 4 of 4");

      (flasher as unknown as { showUndetectedBoardModal: () => void }).showUndetectedBoardModal();
      const undetModal = document.querySelector<HTMLElement>("[data-undetected-board-modal]")!;
      expect(undetModal).not.toBeNull();
      expect(undetModal.textContent || "").toContain("Could Not Auto-Detect Board");
      undetModal.querySelector<HTMLElement>("[data-undetected-goto-step3]")!.click();
      expect(document.querySelector("[data-undetected-board-modal]")).toBeNull();
      expect(root.textContent || "").toContain("Step 3 of 4");
      closeCustomSelect();
    } finally {
      closeCustomSelect();
      flasher.destroy();
    }
  });

  it("supports Wi-Fi for Hub, uses universal Spoke firmware with no paired-hub selector, and probes HEAD per board", async () => {
    const prevLink = window.localStorage.getItem(HUB_LINK_STORAGE_KEY);
    const prevBoard = window.localStorage.getItem(BOARD_STORAGE_KEY);
    window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
    window.localStorage.removeItem(BOARD_STORAGE_KEY);
    const base = await placeholderBase();

    // 1. HEAD probe checks 200 vs 404 vs HTML fallback
    for (const c of [
      { wifi: base, want: true },
      { wifi: null, want: false },
      { wifi: base, type: "text/html; charset=utf-8", want: false },
    ]) {
      const probeStub = stubFirmwareFetch({ wifi: c.wifi, wifiContentType: c.type });
      try {
        resetBleFirmwareImageProbe();
        expect(await probeWifiFirmwareImage()).toBe(c.want);
      } finally {
        probeStub.restore();
      }
    }

    // 2. Patching Wi-Fi image uses Wi-Fi Hub image for H1, while Spokes always use universal USB/Spoke image regardless of hubLink
    const patchStub = stubFirmwareFetch({ usb: base, ble: base, wifi: base, waveshareUsb: base, waveshareWifi: base });
    try {
      const wifiHub = await buildOrPatchFirmwareBin({
        role: "hub",
        timerLabel: "H1",
        fingerprint: "B0153F45",
        hubLink: "wifi",
      });
      expect(wifiHub.filename).toBe(`slaprf-xiao-c5-wifi-H1-${LATEST_FIRMWARE_VERSION}.bin`);
      const parsedHub = parseSlaprfConfigBlock(wifiHub.bytes)!;
      expect(parsedHub.role).toBe("hub");
      expect(parsedHub.timerLabel).toBe("H1");
      expect(parsedHub.fingerprint).toBe("B0153F45");

      const universalSpoke = await buildOrPatchFirmwareBin({
        role: "spoke",
        timerLabel: "T3",
        fingerprint: "EE112233",
        hubLink: "wifi",
      });
      expect(universalSpoke.filename).toBe(`slaprf-xiao-c5-T3-${LATEST_FIRMWARE_VERSION}.bin`);
      const parsedSpoke = parseSlaprfConfigBlock(universalSpoke.bytes)!;
      expect(parsedSpoke.role).toBe("spoke");
      expect(parsedSpoke.timerLabel).toBe("T3");
      expect(parsedSpoke.fingerprint).toBe("EE112233");

      const wsZeroSpoke = await buildOrPatchFirmwareBin({
        role: "spoke",
        timerLabel: "T4",
        fingerprint: "CC778899",
        hubLink: "wifi",
        board: "waveshare_c5_zero",
        antennaMode: "external",
      });
      expect(wsZeroSpoke.filename).toBe(`slaprf-waveshare-c5-zero-T4-${LATEST_FIRMWARE_VERSION}.bin`);
      const parsedWsZero = parseSlaprfConfigBlock(wsZeroSpoke.bytes)!;
      expect(parsedWsZero.role).toBe("spoke");
      expect(parsedWsZero.antennaMode).toBe("external");
    } finally {
      patchStub.restore();
    }

    const missingWifiStub = stubFirmwareFetch({ usb: base, wifi: null });
    try {
      await expect(
        buildOrPatchFirmwareBin({ role: "hub", timerLabel: "H1", hubLink: "wifi" })
      ).rejects.toThrow(WIFI_IMAGE_MISSING_MESSAGE);
      // Spoke succeeds even when Wi-Fi Hub image is missing because Spokes always use the universal USB/Spoke image!
      const okSpoke = await buildOrPatchFirmwareBin({ role: "spoke", timerLabel: "T3", hubLink: "wifi" });
      expect(okSpoke.filename).toBe(`slaprf-xiao-c5-T3-${LATEST_FIRMWARE_VERSION}.bin`);
    } finally {
      missingWifiStub.restore();
    }

    // 3. Wizard UI: Hub shows "Wi-Fi" (no "2.4 GHz AP"), while Spoke has zero paired-hub selector and always uses universal Spoke firmware
    const uiStub = stubFirmwareFetch({
      usb: base,
      ble: base,
      wifi: base,
      waveshareUsb: base,
      waveshareBle: base,
      waveshareWifi: base,
      wavesharePicoUsb: base,
      wavesharePicoBle: base,
      wavesharePicoWifi: null,
    });
    resetBleFirmwareImageProbe();
    const prevBound = boundSimStore();
    const store = makeStore({ simulatorRunning: false, timers: [] });
    bindSimSerialStore(store);
    const { api } = makeMockApiClient(store);
    const fetchArgs: unknown[][] = [];
    (api as unknown as { fetchFirmwareImage: (...a: unknown[]) => Promise<never> }).fetchFirmwareImage = (...a: unknown[]) => {
      fetchArgs.push(a);
      return Promise.reject(new Error("stop before download"));
    };
    const root = mountHtml(`<div id="tf-wifi"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf-wifi")!, store, api);
    try {
      await settle();
      // Step 1 -> Step 2 (Select device: C5 Board vs P4 + C5 Board) -> Step 3 (Configure Hub)
      root.querySelector<HTMLElement>("#tf-wifi [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain("C5 Board");
      expect(root.textContent || "").toContain("P4 + C5 Board");
      root.querySelector<HTMLElement>("#tf-wifi [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain("Wi-Fi");
      expect(root.textContent || "").not.toContain("Wi-Fi 2.4 GHz AP");

      const wifiBtn = root.querySelector<HTMLButtonElement>('#tf-wifi [data-hub-link="wifi"][data-hub-wifi-mode="ap"]')!;
      const wifiStaBtn = root.querySelector<HTMLButtonElement>('#tf-wifi [data-hub-link="wifi"][data-hub-wifi-mode="sta"]')!;
      expect(wifiBtn).not.toBeNull();
      expect(wifiStaBtn).not.toBeNull();
      expect(wifiBtn.textContent?.trim()).toBe("Create Hotspot");
      expect(wifiStaBtn.textContent?.trim()).toBe("Join Wi-Fi Network");
      expect(wifiBtn.disabled).toBe(false);
      expect(wifiStaBtn.disabled).toBe(false);
      wifiBtn.click();
      expect(window.localStorage.getItem(HUB_LINK_STORAGE_KEY)).toBe("wifi");
      expect(flasher.selectedImageName).toBe("slaprf-xiao-c5-wifi.bin");
      expect(root.textContent || "").not.toContain("\u2014");

      // Step 4 (Flash Hub): summary shows Wi-Fi -> App and Download .bin passes "wifi"
      root.querySelector<HTMLElement>("#tf-wifi [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain("Wi-Fi → App");
      root.querySelector<HTMLElement>("#tf-wifi [data-download-bin]")!.click();
      await settle();
      expect(fetchArgs.length).toBe(1);
      expect(fetchArgs[0][0]).toBe("hub");
      expect(fetchArgs[0][1]).toBe("H1");
      expect(fetchArgs[0][3]).toBe("wifi");

      // Switch to Spoke role -> Step 3 (Configure Spoke): NO hub/spoke link choice, universal Spoke image selected!
      root.querySelector<HTMLElement>('#tf-wifi [data-goto-step="network"]')!.click();
      root.querySelector<HTMLElement>('#tf-wifi [data-pick-role="spoke"]')!.click();
      root.querySelector<HTMLElement>('#tf-wifi [data-goto-step="identity"]')!.click();
      expect(root.querySelector("#tf-wifi [data-hub-link-choice]")).toBeNull();
      expect(root.querySelector("#tf-wifi [data-spoke-link-choice]")).toBeNull();
      expect(flasher.selectedImageName).toBe("slaprf-xiao-c5.bin");
      expect(root.textContent || "").not.toContain("\u2014");

      // Step 4 (Flash Spoke): summary shows 2.4 GHz ESP-NOW -> Hub and Download .bin passes ("spoke", "T1", ..., "usb")
      root.querySelector<HTMLElement>("#tf-wifi [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain("2.4 GHz ESP-NOW → Hub");
      root.querySelector<HTMLElement>("#tf-wifi [data-download-bin]")!.click();
      await settle();
      expect(fetchArgs.length).toBe(2);
      expect(fetchArgs[1][0]).toBe("spoke");
      expect(fetchArgs[1][1]).toBe("T1");
      expect(fetchArgs[1][3]).toBe("usb");

      // Switch back to Hub role -> Step 3: Wi-Fi is still remembered, Waveshare Zero resolves zero-wifi.bin, and Pico (null wifi) disables Wi-Fi & falls back to usb
      root.querySelector<HTMLElement>('#tf-wifi [data-goto-step="network"]')!.click();
      root.querySelector<HTMLElement>('#tf-wifi [data-pick-role="hub"]')!.click();
      root.querySelector<HTMLElement>('#tf-wifi [data-goto-step="identity"]')!.click();
      const boardSel = root.querySelector<HTMLSelectElement>("#tf-wifi [data-firmware-board]")!;
      boardSel.value = "waveshare_c5_zero";
      boardSel.dispatchEvent(new Event("change", { bubbles: true }));
      expect(root.querySelector<HTMLButtonElement>('#tf-wifi [data-hub-link="wifi"]')!.disabled).toBe(false);
      expect(flasher.selectedImageName).toBe("slaprf-waveshare-c5-zero-wifi.bin");

      const boardSelAfterZero = root.querySelector<HTMLSelectElement>("#tf-wifi [data-firmware-board]")!;
      boardSelAfterZero.value = "waveshare_c5_pico";
      boardSelAfterZero.dispatchEvent(new Event("change", { bubbles: true }));
      expect(root.querySelector<HTMLButtonElement>('#tf-wifi [data-hub-link="wifi"]')!.disabled).toBe(true);
      expect(flasher.selectedImageName).toBe("slaprf-waveshare-c5-pico-usb.bin");
    } finally {
      flasher.destroy();
      if (prevBound) bindSimSerialStore(prevBound);
      uiStub.restore();
      resetBleFirmwareImageProbe();
      if (prevLink === null) window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
      else window.localStorage.setItem(HUB_LINK_STORAGE_KEY, prevLink);
      if (prevBoard === null) window.localStorage.removeItem(BOARD_STORAGE_KEY);
      else window.localStorage.setItem(BOARD_STORAGE_KEY, prevBoard);
    }
  });

  it("Wi-Fi Hub exposes pre-filled editable Wi-Fi Network ID and optional WPA2-PSK password and stamps SLAPRF02", async () => {
    const prevLink = window.localStorage.getItem(HUB_LINK_STORAGE_KEY);
    const prevBoard = window.localStorage.getItem(BOARD_STORAGE_KEY);
    window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
    window.localStorage.removeItem(BOARD_STORAGE_KEY);
    const base = await placeholderBase();

    // 1. Binary stamping & validation
    const binStub = stubFirmwareFetch({ usb: base, wifi: base });
    try {
      const secured = await buildOrPatchFirmwareBin({
        role: "hub",
        timerLabel: "H1",
        hubLink: "wifi",
        wifiSsid: "ClubTrack-H1",
        wifiPass: "raceband58",
      });
      const parsedSec = parseSlaprfConfigBlock(secured.bytes)!;
      expect(parsedSec.role).toBe("hub");
      expect(parsedSec.wifiMode).toBe("ap");
      expect(parsedSec.wifiSsid).toBe("ClubTrack-H1");
      expect(parsedSec.wifiPass).toBe("raceband58");

      const sta = await buildOrPatchFirmwareBin({
        role: "hub",
        timerLabel: "H1",
        hubLink: "wifi",
        wifiMode: "sta",
        wifiSsid: "ClubRouter-2G",
        wifiPass: "trackpass99",
      });
      const parsedSta = parseSlaprfConfigBlock(sta.bytes)!;
      expect(parsedSta.wifiMode).toBe("sta");
      expect(parsedSta.wifiSsid).toBe("ClubRouter-2G");
      expect(parsedSta.wifiPass).toBe("trackpass99");

      await expect(
        buildOrPatchFirmwareBin({ role: "hub", timerLabel: "H1", hubLink: "wifi", wifiMode: "sta", wifiSsid: "" })
      ).rejects.toThrow(/Network ID/);

      const openAp = await buildOrPatchFirmwareBin({
        role: "hub",
        timerLabel: "H1",
        hubLink: "wifi",
        wifiSsid: "",
        wifiPass: "",
      });
      const parsedOpen = parseSlaprfConfigBlock(openAp.bytes)!;
      expect(parsedOpen.wifiSsid).toBeUndefined();
      expect(parsedOpen.wifiPass).toBeUndefined();

      await expect(
        buildOrPatchFirmwareBin({ role: "hub", timerLabel: "H1", hubLink: "wifi", wifiSsid: "x".repeat(33) })
      ).rejects.toThrow(/32/);
      await expect(
        buildOrPatchFirmwareBin({ role: "hub", timerLabel: "H1", hubLink: "wifi", wifiPass: "short" })
      ).rejects.toThrow(/8–39/);
      await expect(
        buildOrPatchFirmwareBin({ role: "hub", timerLabel: "H1", hubLink: "wifi", wifiPass: "a".repeat(40) })
      ).rejects.toThrow(/8–39/);
    } finally {
      binStub.restore();
    }

    // 2. Wizard UI: Wi-Fi Network ID (pre-filled) + Wi-Fi Network Password appear ONLY for Hub + Wi-Fi
    const uiStub = stubFirmwareFetch({ usb: base, ble: base, wifi: base });
    resetBleFirmwareImageProbe();
    const prevBound = boundSimStore();
    const store = makeStore({ simulatorRunning: false, timers: [] });
    bindSimSerialStore(store);
    const { api } = makeMockApiClient(store);
    const fetchArgs: unknown[][] = [];
    (api as unknown as { fetchFirmwareImage: (...a: unknown[]) => Promise<never> }).fetchFirmwareImage = (...a: unknown[]) => {
      fetchArgs.push(a);
      return Promise.reject(new Error("stop before download"));
    };
    const root = mountHtml(`<div id="tf-wifi-pass"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf-wifi-pass")!, store, api);
    try {
      await settle();
      // Step 1 -> Step 2 -> Step 3 (Hub, default USB)
      root.querySelector<HTMLElement>("#tf-wifi-pass [data-wizard-next]")!.click();
      root.querySelector<HTMLElement>("#tf-wifi-pass [data-wizard-next]")!.click();
      expect(root.querySelector("#tf-wifi-pass [data-wifi-pass]")).toBeNull();
      expect(root.querySelector("#tf-wifi-pass [data-wifi-ssid]")).toBeNull();

      // Switch to Wi-Fi -> pre-filled Network ID + masked password appear
      root.querySelector<HTMLButtonElement>('#tf-wifi-pass [data-hub-link="wifi"]')!.click();
      const ssidInput = root.querySelector<HTMLInputElement>("#tf-wifi-pass [data-wifi-ssid]")!;
      const passInput = root.querySelector<HTMLInputElement>("#tf-wifi-pass [data-wifi-pass]")!;
      expect(ssidInput).not.toBeNull();
      expect(ssidInput.value).toBe("SlapRF-H1");
      expect(passInput).not.toBeNull();
      expect(passInput.type).toBe("text");
      expect(passInput.classList.contains("is-masked-key")).toBe(true);

      // Reveal toggle flips masking in place without focusing the input (avoids opening mobile keyboard)
      root.querySelector<HTMLButtonElement>("#tf-wifi-pass [data-toggle-wifi-pass]")!.click();
      expect(passInput.classList.contains("is-masked-key")).toBe(false);
      expect(document.activeElement).not.toBe(passInput);

      // Too-short password blocks advancing to Step 4 with an inline error
      passInput.value = "1234567";
      passInput.dispatchEvent(new Event("input", { bubbles: true }));
      root.querySelector<HTMLElement>("#tf-wifi-pass [data-wizard-next]")!.click();
      expect(root.querySelector("#tf-wifi-pass .flasher-banner.is-err")?.textContent || "").toContain("8–39");

      // Custom Network ID + valid 8+ char password advances to Step 4 and passes both to fetchFirmwareImage
      const ssidInput2 = root.querySelector<HTMLInputElement>("#tf-wifi-pass [data-wifi-ssid]")!;
      ssidInput2.value = "RaceTrack-AP";
      ssidInput2.dispatchEvent(new Event("input", { bubbles: true }));
      const passInput2 = root.querySelector<HTMLInputElement>("#tf-wifi-pass [data-wifi-pass]")!;
      passInput2.value = "slaprf2026";
      passInput2.dispatchEvent(new Event("input", { bubbles: true }));
      root.querySelector<HTMLElement>("#tf-wifi-pass [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain("Wi-Fi → App · WPA2");

      root.querySelector<HTMLElement>("#tf-wifi-pass [data-download-bin]")!.click();
      await settle();
      expect(fetchArgs.length).toBe(1);
      expect(fetchArgs[0][3]).toBe("wifi");
      expect(fetchArgs[0][6]).toBe("slaprf2026");
      expect(fetchArgs[0][7]).toBe("RaceTrack-AP");

      // Switching to BLE hides both Wi-Fi fields
      root.querySelector<HTMLElement>('#tf-wifi-pass [data-goto-step="identity"]')!.click();
      root.querySelector<HTMLButtonElement>('#tf-wifi-pass [data-hub-link="ble"]')!.click();
      expect(root.querySelector("#tf-wifi-pass [data-wifi-ssid]")).toBeNull();
      expect(root.querySelector("#tf-wifi-pass [data-wifi-pass]")).toBeNull();
    } finally {
      flasher.destroy();
      if (prevBound) bindSimSerialStore(prevBound);
      uiStub.restore();
      resetBleFirmwareImageProbe();
      if (prevLink === null) window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
      else window.localStorage.setItem(HUB_LINK_STORAGE_KEY, prevLink);
      if (prevBoard === null) window.localStorage.removeItem(BOARD_STORAGE_KEY);
      else window.localStorage.setItem(BOARD_STORAGE_KEY, prevBoard);
    }
  });

  it("supports Ethernet / PoE Hub link and 0x420000 staged C5 SHA-256 repair for Waveshare ESP32-P4-NANO-WIFI6-DB", async () => {
    const prevLink = window.localStorage.getItem(HUB_LINK_STORAGE_KEY);
    const prevBoard = window.localStorage.getItem(BOARD_STORAGE_KEY);
    window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
    window.localStorage.removeItem(BOARD_STORAGE_KEY);

    // Build a synthetic merged P4-NANO image with P4 header at 0x20000 and staged C5 app (+ appended SHA-256) at 0x420000.
    const c5Base = new Uint8Array(await placeholderBase());
    c5Base[23] = 1; // hashAppended = 1
    const mergedP4Nano = new Uint8Array(0x420000 + c5Base.length + 32);
    mergedP4Nano.fill(0xff);
    mergedP4Nano[0x2000] = 0xe9;
    mergedP4Nano[0x20000] = 0xe9;
    mergedP4Nano.set(c5Base, 0x420000);

    const stub = stubFirmwareFetch({
      usb: c5Base,
      ble: c5Base,
      wifi: c5Base,
      p4NanoUsb: mergedP4Nano,
      p4NanoBle: mergedP4Nano,
      p4NanoWifi: mergedP4Nano,
    });
    resetBleFirmwareImageProbe();
    const prevBound = boundSimStore();
    const store = makeStore({ simulatorRunning: false, timers: [] });
    bindSimSerialStore(store);
    const { api } = makeMockApiClient(store);
    const fetchArgs: unknown[][] = [];
    (api as unknown as { fetchFirmwareImage: (...a: unknown[]) => Promise<never> }).fetchFirmwareImage = (...a: unknown[]) => {
      fetchArgs.push(a);
      return Promise.reject(new Error("stop before download"));
    };
    const root = mountHtml(`<div id="tf-p4nano" style="width:828px"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf-p4nano")!, store, api);
    try {
      await settle();

      // Verify 0x420000 staged C5 patching & appended SHA-256 recomputation.
      const patched = await buildOrPatchFirmwareBin({
        role: "hub",
        timerLabel: "H1",
        fingerprint: "A1B2C3D4",
        hubLink: "network",
        board: "waveshare_p4_nano_wifi6_db",
      });
      expect(patched.filename).toBe(`slaprf-waveshare-p4-nano-wifi6-db-network-H1-${LATEST_FIRMWARE_VERSION}.bin`);
      const parsed = parseSlaprfConfigBlock(patched.bytes);
      expect(parsed?.role).toBe("hub");
      expect(parsed?.timerLabel).toBe("H1");
      expect(parsed?.fingerprint).toBe("A1B2C3D4");
      const c5End = 0x420000 + c5Base.length;
      const expectedSha = new Uint8Array(await crypto.subtle.digest("SHA-256", patched.bytes.slice(0x420000, c5End)));
      expect(Array.from(patched.bytes.slice(c5End, c5End + 32))).toEqual(Array.from(expectedSha));

      // In Gate Timer (ESP32-C5) mode, Step 3 omits P4-NANO from C5 Board dropdown and omits Ethernet / PoE.
      root.querySelector<HTMLElement>("#tf-p4nano [data-wizard-next]")!.click();
      root.querySelector<HTMLElement>("#tf-p4nano [data-wizard-next]")!.click();
      const c5BoardSel = root.querySelector<HTMLSelectElement>("#tf-p4nano [data-firmware-board]")!;
      expect(c5BoardSel).not.toBeNull();
      expect(Array.from(c5BoardSel.options).some((o) => o.value === "waveshare_p4_nano_wifi6_db")).toBe(false);
      expect(root.querySelector('#tf-p4nano [data-hub-link="network"]')).toBeNull();

      // Return to Step 1: verify PoE Timer pictorial SVG shows P4 + nested C5 chip square, then enter PoE Timer flow.
      root.querySelector<HTMLElement>('#tf-p4nano [data-goto-step="device"]')!.click();
      const timerCard = root.querySelector<HTMLElement>('#tf-p4nano [data-pick-device="timer"]')!;
      expect(timerCard.querySelector(".flasher-pictorial-title")?.textContent).toBe("C5 Board");
      expect(timerCard.querySelectorAll("rect.flasher-pic-subchip").length).toBe(1);
      expect(timerCard.querySelectorAll("rect.flasher-pic-chip-die").length).toBe(1);
      expect(timerCard.querySelectorAll("circle.flasher-pic-chip-dot").length).toBe(1);
      expect(timerCard.querySelectorAll("line.flasher-pic-chip-pin").length).toBe(20);
      expect(timerCard.querySelectorAll(".flasher-pic-link").length).toBe(0);
      expect(timerCard.querySelector(".flasher-pic-subchip-title")?.textContent).toBe("C5");
      const poeCard = root.querySelector<HTMLElement>('#tf-p4nano [data-pick-device="poe_timer"]')!;
      expect(poeCard.querySelector(".flasher-pictorial-title")?.textContent).toBe("P4 + C5 Board");
      const subchips = poeCard.querySelectorAll("rect.flasher-pic-subchip");
      expect(subchips.length).toBe(2);
      expect(poeCard.querySelectorAll("rect.flasher-pic-chip-die").length).toBe(2);
      expect(poeCard.querySelectorAll("circle.flasher-pic-chip-dot").length).toBe(2);
      expect(poeCard.querySelectorAll("line.flasher-pic-chip-pin").length).toBe(40);
      expect(poeCard.querySelectorAll(".flasher-pic-link").length).toBe(0);
      const chipLabels = Array.from(poeCard.querySelectorAll(".flasher-pic-subchip-title")).map((el) => el.textContent);
      expect(chipLabels).toEqual(["P4", "C5"]);
      poeCard.click();
      root.querySelector<HTMLElement>("#tf-p4nano [data-wizard-next]")!.click();

      expect(root.querySelector("#tf-p4nano [data-firmware-board]")).toBeNull();
      const poeBoardSel = root.querySelector<HTMLSelectElement>("#tf-p4nano [data-poe-board]")!;
      expect(poeBoardSel).not.toBeNull();
      expect(poeBoardSel.value).toBe("auto");
      const poeOptValues = Array.from(poeBoardSel.options).map((o) => o.value);
      expect(poeOptValues).toEqual(["auto", "waveshare_p4_nano_wifi6_db"]);
      const netBtn = root.querySelector<HTMLButtonElement>('#tf-p4nano [data-hub-link="network"]')!;
      expect(netBtn).not.toBeNull();
      expect(netBtn.textContent?.trim()).toBe("Ethernet");
      expect(netBtn.disabled).toBe(false);
      expect(netBtn.classList.contains("is-active")).toBe(true);
      expect(flasher.selectedImageName).toBe("slaprf-waveshare-p4-nano-wifi6-db-usb.bin");

      // Switching across all 5 Hub connection buttons must keep the card height and segmented selector position completely constant.
      root.querySelector<HTMLButtonElement>('#tf-p4nano [data-hub-link="usb"]')!.click();
      const baseBoxRect = root.querySelector<HTMLElement>("#tf-p4nano [data-hub-link-choice]")!.getBoundingClientRect();
      const baseSegRect = root.querySelector<HTMLElement>("#tf-p4nano [data-hub-link-choice] .segmented")!.getBoundingClientRect();
      for (const sel of [
        '[data-hub-link="network"]',
        '[data-hub-link="usb"]',
        '[data-hub-link="ble"]',
        '[data-hub-link="wifi"][data-hub-wifi-mode="ap"]',
        '[data-hub-link="wifi"][data-hub-wifi-mode="sta"]',
        '[data-hub-link="network"]',
      ]) {
        root.querySelector<HTMLButtonElement>(`#tf-p4nano ${sel}`)!.click();
        const curBoxRect = root.querySelector<HTMLElement>("#tf-p4nano [data-hub-link-choice]")!.getBoundingClientRect();
        const curRect = root.querySelector<HTMLElement>("#tf-p4nano [data-hub-link-choice] .segmented")!.getBoundingClientRect();
        expect(Math.round(curBoxRect.height)).toBe(Math.round(baseBoxRect.height));
        expect(Math.round(curRect.top)).toBe(Math.round(baseSegRect.top));
        expect(Math.round(curRect.left)).toBe(Math.round(baseSegRect.left));
      }

      root.querySelector<HTMLElement>("#tf-p4nano [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain("Ethernet (:5480)");
      expect(root.textContent || "").toContain("Auto-detect");

      root.querySelector<HTMLElement>("#tf-p4nano [data-download-bin]")!.click();
      await settle();
      expect(fetchArgs.length).toBe(1);
      expect(fetchArgs[0][0]).toBe("hub");
      expect(fetchArgs[0][3]).toBe("network");
      expect(fetchArgs[0][4]).toBe("waveshare_p4_nano_wifi6_db");
    } finally {
      flasher.destroy();
      if (prevBound) bindSimSerialStore(prevBound);
      stub.restore();
      resetBleFirmwareImageProbe();
      if (prevLink === null) window.localStorage.removeItem(HUB_LINK_STORAGE_KEY);
      else window.localStorage.setItem(HUB_LINK_STORAGE_KEY, prevLink);
      if (prevBoard === null) window.localStorage.removeItem(BOARD_STORAGE_KEY);
      else window.localStorage.setItem(BOARD_STORAGE_KEY, prevBoard);
    }
  });

  it("supports PoE Board dropdown for P4-NANO and P4 Bridge while hiding S3-ETH until auto-detected", async () => {
    const base = await placeholderBase();
    const stub = stubFirmwareFetch({
      usb: base,
      p4NanoUsb: base,
      poeBridge: base,
      s3PoeBridge: base,
    });
    resetBleFirmwareImageProbe();
    resetPoeBridgeFirmwareImageProbe();
    const store = makeStore({ simulatorRunning: false, timers: [] });
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="tf-poe-sel" style="width:828px"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf-poe-sel")!, store, api);
    try {
      await settle();

      // Pure PoE probe classifier distinguishes P4-NANO, P4 Bridge, and S3-ETH, and rejects standalone C5.
      expect(
        classifyPoeBoardFromHardwareProbe({ securityChipId: 18, chipName: "ESP32-P4", flashMB: 16 }).poeBoard
      ).toBe("waveshare_p4_nano_wifi6_db");
      expect(
        classifyPoeBoardFromHardwareProbe({
          securityChipId: 18,
          chipName: "ESP32-P4",
          flashAppHeaderText: "\xe9\x04\x02\x20...slaprf_p4_poe_bridge...",
        }).poeBoard
      ).toBe("p4_poe_bridge");
      expect(
        classifyPoeBoardFromHardwareProbe({ securityChipId: 9, chipName: "ESP32-S3", flashMB: 4 }).poeBoard
      ).toBe("s3_eth_poe_bridge");
      expect(() =>
        classifyPoeBoardFromHardwareProbe({ securityChipId: 23, chipName: "ESP32-C5", flashMB: 4 })
      ).toThrow(/ESP32-C5/);

      // Step 1 (Hub) -> Step 2: by default Show Other Boards is unchecked, showing only C5 Board and P4 + C5 Board with no carousel chevrons.
      root.querySelector<HTMLElement>("#tf-poe-sel [data-wizard-next]")!.click();
      const showOtherCheckbox = root.querySelector<HTMLInputElement>("#tf-poe-sel [data-show-other-boards]")!;
      expect(showOtherCheckbox).not.toBeNull();
      expect(showOtherCheckbox.checked).toBe(false);
      expect(root.querySelector("#tf-poe-sel [data-device-carousel-dir]")).toBeNull();
      expect(root.querySelector('#tf-poe-sel [data-pick-device="s3_board"]')).toBeNull();
      expect(root.querySelector('#tf-poe-sel [data-pick-device="p4_board"]')).toBeNull();

      // Checking Show Other Boards turns Step 2 into a 2-page carousel with a right chevron.
      showOtherCheckbox.checked = true;
      showOtherCheckbox.dispatchEvent(new Event("change", { bubbles: true }));
      const nextChevron = root.querySelector<HTMLButtonElement>('#tf-poe-sel [data-device-carousel-dir="next"]')!;
      const prevChevron = root.querySelector<HTMLButtonElement>('#tf-poe-sel [data-device-carousel-dir="prev"]')!;
      expect(nextChevron).not.toBeNull();
      expect(nextChevron.hidden).toBe(false);
      expect(prevChevron.hidden).toBe(true);

      // Clicking the right chevron slides to Page 1 showing S3 Board and P4 Board (each with a separate grayed-out companion C5 board).
      nextChevron.click();
      const track = root.querySelector<HTMLElement>("#tf-poe-sel [data-device-carousel-track]")!;
      expect(track.dataset.carouselPage).toBe("1");
      expect(nextChevron.hidden).toBe(true);
      expect(prevChevron.hidden).toBe(false);

      const s3Card = root.querySelector<HTMLElement>('#tf-poe-sel [data-pick-device="s3_board"]')!;
      const p4Card = root.querySelector<HTMLElement>('#tf-poe-sel [data-pick-device="p4_board"]')!;
      expect(s3Card.querySelector(".flasher-pictorial-title")?.textContent).toBe("S3-ETH Board");
      expect(s3Card.querySelectorAll(".flasher-pic-node.is-host-node").length).toBe(1);
      expect(s3Card.querySelectorAll(".flasher-pic-companion-board").length).toBe(1);
      expect(s3Card.querySelectorAll(".flasher-pic-wire").length).toBe(4);
      expect(p4Card.querySelector(".flasher-pictorial-title")?.textContent).toBe("P4-POE-ETH Board");
      expect(p4Card.querySelectorAll(".flasher-pic-node.is-host-node").length).toBe(1);
      expect(p4Card.querySelectorAll(".flasher-pic-companion-board").length).toBe(1);
      expect(p4Card.querySelectorAll(".flasher-pic-usb-plug").length).toBe(2);
      expect(p4Card.querySelectorAll(".flasher-pic-usb-cord-jacket").length).toBe(1);

      // Selecting S3-ETH Board configures Waveshare ESP32-S3-ETH UART PoE Bridge in Step 3 & Step 4.
      s3Card.click();
      root.querySelector<HTMLElement>("#tf-poe-sel [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain("Configure S3-ETH Board");
      expect(root.textContent || "").toContain("Waveshare ESP32-S3-ETH");
      expect(flasher.selectedImageName).toBe(FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME);
      root.querySelector<HTMLElement>("#tf-poe-sel [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain(FIRMWARE_S3_POE_BRIDGE_IMAGE_NAME);
      expect(root.textContent || "").toContain("ESP32-S3 · UART Bridge");

      // Returning to Step 2 and selecting P4-POE-ETH Board configures Waveshare ESP32-P4-WIFI6-POE-ETH Serial Bridge.
      root.querySelector<HTMLElement>('#tf-poe-sel [data-goto-step="device"]')!.click();
      root.querySelector<HTMLElement>('#tf-poe-sel [data-pick-device="p4_board"]')!.click();
      root.querySelector<HTMLElement>("#tf-poe-sel [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain("Configure P4-POE-ETH Board");
      expect(root.textContent || "").toContain("Waveshare ESP32-P4-WIFI6-POE-ETH");
      expect(root.textContent || "").not.toContain(`· SlapRF ${LATEST_FIRMWARE_VERSION}`);
      const boardRow = root.querySelector<HTMLElement>("#tf-poe-sel .flasher-board-row")!;
      const boardField = boardRow.closest<HTMLElement>(".flasher-field")!;
      expect(boardRow.getBoundingClientRect().right).toBeLessThanOrEqual(boardField.getBoundingClientRect().right + 1);
      expect(flasher.selectedImageName).toBe(FIRMWARE_POE_BRIDGE_IMAGE_NAME);
      root.querySelector<HTMLElement>("#tf-poe-sel [data-wizard-next]")!.click();
      expect(root.textContent || "").toContain(FIRMWARE_POE_BRIDGE_IMAGE_NAME);
      expect(root.textContent || "").toContain("ESP32-P4 · Serial Bridge");

      // Unchecking Show Other Boards returns Step 2 to the clean 2-card default (C5 Board & P4 + C5 Board).
      root.querySelector<HTMLElement>('#tf-poe-sel [data-goto-step="device"]')!.click();
      const showOtherCheckbox2 = root.querySelector<HTMLInputElement>("#tf-poe-sel [data-show-other-boards]")!;
      showOtherCheckbox2.checked = false;
      showOtherCheckbox2.dispatchEvent(new Event("change", { bubbles: true }));
      expect(root.querySelector("#tf-poe-sel [data-device-carousel-dir]")).toBeNull();
      expect(root.querySelector('#tf-poe-sel [data-pick-device="timer"]')?.classList.contains("is-active")).toBe(true);

      // Switching Role to Spoke in Step 1 omits Show Other Boards on Step 2 (bridges are Hub-only).
      root.querySelector<HTMLElement>('#tf-poe-sel [data-goto-step="network"]')!.click();
      root.querySelector<HTMLElement>('#tf-poe-sel [data-pick-role="spoke"]')!.click();
      root.querySelector<HTMLElement>("#tf-poe-sel [data-wizard-next]")!.click();
      expect(root.querySelector("#tf-poe-sel [data-show-other-boards]")).toBeNull();
    } finally {
      flasher.destroy();
      stub.restore();
      resetBleFirmwareImageProbe();
      resetPoeBridgeFirmwareImageProbe();
    }
  });

  it("splits merged P4+C5 images across >=128 KB 0xFF partition tails while keeping otadata + factory contiguous", () => {
    const merged = new Uint8Array(0x460000);
    merged.fill(0xff);
    // Bootloader + partition table (0x2000..0x9000), 92 KB 0xFF span including otadata (0xF000..0x11000), then factory app (0x20000..0x40000)
    merged[0x2000] = 0xe9;
    merged.fill(0x5a, 0x2001, 0x9000);
    merged[0x20000] = 0xe9;
    merged.fill(0xa5, 0x20001, 0x40000);
    // 1.875 MB 0xFF gap (0x40000..0x220000), then ota_0 provisioner (0x220000..0x240000)
    merged[0x220000] = 0xe9;
    merged.fill(0x3c, 0x220001, 0x240000);
    // 1.875 MB 0xFF gap (0x240000..0x420000), then staged C5 image (0x420000..0x455000)
    merged[0x420000] = 0xe9;
    merged.fill(0xc3, 0x420001, 0x455000);

    const regions = flashRegions(merged);
    expect(regions.map((r) => ({ address: r.address, length: r.data.length }))).toEqual([
      { address: 0x002000, length: 0x03e000 },
      { address: 0x220000, length: 0x020000 },
      { address: 0x420000, length: 0x035000 },
    ]);
  });

  it("drains the 16-byte MD5 digest frame in ESPLoader.readFlash and probes UART_DATE_REG_ADDR in isResponsive", async () => {
    const payload = new Uint8Array(512).fill(0xab);
    const md5Digest = new Uint8Array(16).fill(0xcd);
    const rxQueue: Uint8Array[] = [payload, md5Digest];
    const txWrites: Uint8Array[] = [];
    const fakeTransport = {
      getInfo: () => "fake",
      read: async () => rxQueue.shift() ?? new Uint8Array(0),
      write: async (b: Uint8Array) => {
        txWrites.push(b);
      },
      flushInput: () => undefined,
    };
    const loader = new ESPLoader({
      transport: fakeTransport as never,
      baudrate: 921600,
      romBaudrate: 115200,
    }) as unknown as {
      chip: { CHIP_NAME: string; UART_DATE_REG_ADDR: number };
      checkCommand: (desc: string, op: number, data: Uint8Array) => Promise<number>;
      readReg: (addr: number, timeout?: number) => Promise<number>;
      readFlash: (addr: number, size: number) => Promise<Uint8Array>;
      isResponsive: (attempts?: number) => Promise<boolean>;
    };

    let cmdParams: Uint8Array | null = null;
    loader.checkCommand = async (_desc: string, _op: number, data: Uint8Array) => {
      cmdParams = data;
      return 0;
    };
    const readOut = await loader.readFlash(0x10000, 512);
    expect(readOut.length).toBe(512);
    expect(rxQueue.length).toBe(0); // Trailing 16-byte MD5 digest frame must be drained!
    expect(txWrites.length).toBe(1);
    const view = new DataView(cmdParams!.buffer, cmdParams!.byteOffset, cmdParams!.byteLength);
    expect(view.getUint32(0, true)).toBe(0x10000);
    expect(view.getUint32(4, true)).toBe(512);
    expect(view.getUint32(8, true)).toBe(4096);
    expect(view.getUint32(12, true)).toBe(64);

    // On ESP32-P4 (where 0x40001000 is unmapped DROM), isResponsive must probe UART_DATE_REG_ADDR (0x500CA08C).
    const probedAddrs: number[] = [];
    loader.chip = { CHIP_NAME: "ESP32-P4", UART_DATE_REG_ADDR: 0x500ca08c };
    loader.readReg = async (addr: number) => {
      probedAddrs.push(addr >>> 0);
      return 0x02112000;
    };
    expect(await loader.isResponsive(1)).toBe(true);
    expect(probedAddrs).toEqual([0x500ca08c]);
  });

  it("parseStatusSnapshot returns the latest status frame even after binary RF frames or an older pre-OTA snapshot", () => {
    const stream = new TextEncoder().encode(
      '>binaryrf@{"t":"status","fw":"v0.1.8","role":1,"fp":"00000001","label":"H1","freqs":[5658]}\n' +
        '@{"t":"bridge","c5":"online"}\n' +
        '>morebin@{"t":"status","fw":"v0.1.8","role":1,"fp":"E589C491","label":"H1","freqs":[5658,5732]}\n'
    );
    const snap = parseStatusSnapshot(stream);
    expect(snap?.fp).toBe("E589C491");
    expect(snap?.freqs).toEqual([5658, 5732]);
  });

  it("surfaces 502 on-demand download errors on real hardware while allowing offline fallback in Simulation mode", async () => {
    const originalFetch = window.fetch;
    const prevBound = boundSimStore();
    window.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: "Could not download firmware image slaprf-xiao-c5.bin. Connect to the internet once to cache it.",
        }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      )) as FetchFn;
    try {
      const realStore = makeStore({ simulatorRunning: false, timers: [] });
      bindSimSerialStore(realStore);
      await expect(
        buildOrPatchFirmwareBin({ role: "hub", timerLabel: "H1", hubLink: "usb", board: "xiao_c5" })
      ).rejects.toThrow("Could not download firmware image slaprf-xiao-c5.bin");
      await expect(fetchPoeBridgeFirmwareBin("esp32p4")).rejects.toThrow(
        "Could not download firmware image slaprf-xiao-c5.bin"
      );

      const simStore = makeStore({ simulatorRunning: true, timers: [] });
      bindSimSerialStore(simStore);
      const simBuilt = await buildOrPatchFirmwareBin({
        role: "hub",
        timerLabel: "H1",
        hubLink: "usb",
        board: "xiao_c5",
      });
      expect(parseSlaprfConfigBlock(simBuilt.bytes)?.timerLabel).toBe("H1");
    } finally {
      window.fetch = originalFetch;
      if (prevBound) bindSimSerialStore(prevBound);
    }
  });

  it("switches Hub connection cleanly via the mobile dropdown ([data-hub-link-select])", async () => {
    const base = await placeholderBase();
    const stub = stubFirmwareFetch({
      usb: base,
      ble: base,
      wifi: base,
      p4NanoUsb: base,
      p4NanoBle: base,
      p4NanoWifi: base,
    });
    resetBleFirmwareImageProbe();
    const prevBound = boundSimStore();
    const store = makeStore({ simulatorRunning: false, timers: [] });
    bindSimSerialStore(store);
    const { api } = makeMockApiClient(store);
    const root = mountHtml(`<div id="tf-mobile-link"></div>`);
    const flasher = new TimerFlasher(root.querySelector("#tf-mobile-link")!, store, api);
    try {
      await settle();
      // Step 1 -> Step 2 (PoE Timer) -> Step 3 (Configure)
      root.querySelector<HTMLButtonElement>("[data-wizard-next]")!.click();
      await settle();
      root.querySelector<HTMLButtonElement>('[data-pick-device="poe_timer"]')!.click();
      await settle();
      root.querySelector<HTMLButtonElement>("[data-wizard-next]")!.click();
      await settle();

      const sel = () => root.querySelector<HTMLSelectElement>("[data-hub-link-select]")!;
      expect(sel()).not.toBeNull();
      expect(Array.from(sel().options).map((o) => o.value)).toEqual([
        "network",
        "usb",
        "ble",
        "wifi:ap",
        "wifi:sta",
      ]);

      sel().value = "wifi:sta";
      sel().dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
      expect(sel().value).toBe("wifi:sta");
      expect(root.querySelector("[data-hub-link-help]")!.textContent).toContain("Joins an existing 2.4 GHz Wi-Fi router");

      sel().value = "ble";
      sel().dispatchEvent(new Event("change", { bubbles: true }));
      await settle();
      expect(sel().value).toBe("ble");
      expect(root.querySelector("[data-hub-link-help]")!.textContent).toContain("Bluetooth LE");
    } finally {
      flasher.destroy();
      stub.restore();
      resetBleFirmwareImageProbe();
      if (prevBound) bindSimSerialStore(prevBound);
    }
  });
});
