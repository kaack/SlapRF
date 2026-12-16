import { describe, expect, it } from "./harness";
import {
  BLE_HUB_SEGMENTS,
  RadioScheduleChart,
  TDMA_SPOKE_SEGMENTS,
  TdmaSlotChart,
  USB_HUB_SEGMENTS,
  WIFI_HUB_SEGMENTS,
} from "../widgets/RadioScheduleChart";

describe("RadioScheduleChart", () => {
  it("allocates identical 3.0 ms Spoke windows (7.0 to 10.0 ms) across USB, Wi-Fi, and Bluetooth", () => {
    const usbSpokes = USB_HUB_SEGMENTS.find((s) => s.kind === "spokes");
    const wifiSpokes = WIFI_HUB_SEGMENTS.find((s) => s.kind === "spokes");
    const bleSpokes = BLE_HUB_SEGMENTS.find((s) => s.kind === "spokes");
    expect(Boolean(usbSpokes)).toBe(true);
    expect(Boolean(wifiSpokes)).toBe(true);
    expect(Boolean(bleSpokes)).toBe(true);
    expect(usbSpokes!.startMs).toBe(7.0);
    expect(usbSpokes!.endMs).toBe(10.0);
    expect(wifiSpokes!.startMs).toBe(7.0);
    expect(wifiSpokes!.endMs).toBe(10.0);
    expect(bleSpokes!.startMs).toBe(7.0);
    expect(bleSpokes!.endMs).toBe(10.0);
    expect(USB_HUB_SEGMENTS.some((s) => s.kind === "app")).toBe(false);
  });

  it("toggles between All, USB, Wi-Fi, and Bluetooth and updates compact playhead readout on hover", () => {
    const host = document.createElement("div");
    host.style.width = "760px";
    document.body.appendChild(host);
    try {
      new RadioScheduleChart(host);

      const modeNames = Array.from(host.querySelectorAll(".doc-radio-mode-name")).map((el) =>
        (el.textContent || "").trim(),
      );
      expect(modeNames.join(",")).toBe("USB,Wi-Fi,Bluetooth");

      const statLabels = Array.from(host.querySelectorAll(".doc-dsp-stat-label")).map((el) =>
        (el.textContent || "").trim(),
      );
      expect(statLabels.join(",")).toBe("USB (100 Hz),Wi-Fi (100 Hz),Bluetooth (50 Hz)");

      const allBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="all"]')!;
      const usbBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="usb"]')!;
      const wifiBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="wifi"]')!;
      const bleBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="ble"]')!;
      const usbLane = host.querySelector<HTMLElement>('[data-radio-lane="usb"]')!;
      const wifiLane = host.querySelector<HTMLElement>('[data-radio-lane="wifi"]')!;
      const bleLane = host.querySelector<HTMLElement>('[data-radio-lane="ble"]')!;
      const usbStat = host.querySelector<HTMLElement>('[data-radio-stat="usb"]')!;
      const wifiStat = host.querySelector<HTMLElement>('[data-radio-stat="wifi"]')!;
      const bleStat = host.querySelector<HTMLElement>('[data-radio-stat="ble"]')!;

      usbBtn.click();
      expect(usbLane.hidden).toBe(false);
      expect(wifiLane.hidden).toBe(true);
      expect(bleLane.hidden).toBe(true);
      expect(usbStat.hidden).toBe(false);
      expect(wifiStat.hidden).toBe(true);
      expect(bleStat.hidden).toBe(true);

      wifiBtn.click();
      expect(usbLane.hidden).toBe(true);
      expect(wifiLane.hidden).toBe(false);
      expect(bleLane.hidden).toBe(true);

      bleBtn.click();
      expect(usbLane.hidden).toBe(true);
      expect(wifiLane.hidden).toBe(true);
      expect(bleLane.hidden).toBe(false);

      allBtn.click();
      expect(usbLane.hidden).toBe(false);
      expect(wifiLane.hidden).toBe(false);
      expect(bleLane.hidden).toBe(false);

      const tracks = host.querySelector<HTMLElement>("[data-radio-tracks]")!;
      const rect = tracks.getBoundingClientRect();
      tracks.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: rect.left + rect.width * 0.425, // 8.5 ms -> Spokes on all 3
          bubbles: true,
        }),
      );

      const readout = host.querySelector<HTMLElement>("[data-radio-readout]")!;
      expect(readout.textContent).toBe("8.5 ms / 20.0 ms");
      expect(host.querySelectorAll(".doc-radio-seg.is-hovered").length).toBe(3);
    } finally {
      host.remove();
    }
  });

  it("renders TdmaSlotChart across 7.0 to 10.0 ms with H1 beacon and six 400 us Spoke slots", () => {
    expect(TDMA_SPOKE_SEGMENTS.length).toBe(8);
    expect(TDMA_SPOKE_SEGMENTS[0].kind).toBe("beacon");
    expect(TDMA_SPOKE_SEGMENTS.filter((s) => s.kind === "spokes").length).toBe(6);

    const host = document.createElement("div");
    host.style.width = "760px";
    document.body.appendChild(host);
    try {
      new TdmaSlotChart(host);
      const tracks = host.querySelector<HTMLElement>("[data-tdma-tracks]")!;
      const rect = tracks.getBoundingClientRect();
      tracks.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: rect.left + rect.width * 0.1667, // 7.50 ms -> Spoke T1
          bubbles: true,
        }),
      );
      expect(host.querySelector<HTMLElement>("[data-tdma-readout]")!.textContent).toBe(
        "7.50 ms / 10.00 ms",
      );
      expect(host.querySelector<HTMLElement>("[data-tdma-badge]")!.textContent).toContain(
        "Spoke T1 Slot",
      );
    } finally {
      host.remove();
    }
  });

  it("renders a clean single-lane chart without internal mode tabs when fixedMode is set", () => {
    const host = document.createElement("div");
    host.style.width = "760px";
    document.body.appendChild(host);
    try {
      new RadioScheduleChart(host, { fixedMode: "wifi", title: "Wi-Fi Mode: 20 ms Radio Cycle" });
      expect(host.querySelectorAll("[data-radio-mode]").length).toBe(0);
      expect(host.querySelector<HTMLElement>('[data-radio-lane="wifi"]')!.hidden).toBe(false);
      expect(host.querySelector<HTMLElement>('[data-radio-lane="usb"]')!.hidden).toBe(true);
      expect(host.querySelector<HTMLElement>('[data-radio-lane="ble"]')!.hidden).toBe(true);
    } finally {
      host.remove();
    }
  });
});
