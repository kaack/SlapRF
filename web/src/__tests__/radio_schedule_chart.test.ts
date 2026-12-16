import { describe, expect, it } from "./harness";
import {
  BLE_HUB_SEGMENTS,
  RadioScheduleChart,
  WIFI_HUB_SEGMENTS,
} from "../widgets/RadioScheduleChart";

describe("RadioScheduleChart", () => {
  it("allocates identical 3.0 ms Spoke windows (7.0 to 10.0 ms) for both Wi-Fi and Bluetooth", () => {
    const wifiSpokes = WIFI_HUB_SEGMENTS.find((s) => s.kind === "spokes");
    const bleSpokes = BLE_HUB_SEGMENTS.find((s) => s.kind === "spokes");
    expect(Boolean(wifiSpokes)).toBe(true);
    expect(Boolean(bleSpokes)).toBe(true);
    expect(wifiSpokes!.startMs).toBe(7.0);
    expect(wifiSpokes!.endMs).toBe(10.0);
    expect(bleSpokes!.startMs).toBe(7.0);
    expect(bleSpokes!.endMs).toBe(10.0);
  });

  it("toggles between Both, Wi-Fi, and Bluetooth and updates compact playhead readout on hover", () => {
    const host = document.createElement("div");
    host.style.width = "760px";
    document.body.appendChild(host);
    try {
      new RadioScheduleChart(host);

      const modeNames = Array.from(host.querySelectorAll(".doc-radio-mode-name")).map((el) =>
        (el.textContent || "").trim(),
      );
      expect(modeNames.join(",")).toBe("Wi-Fi,Bluetooth");

      const statLabels = Array.from(host.querySelectorAll(".doc-dsp-stat-label")).map((el) =>
        (el.textContent || "").trim(),
      );
      expect(statLabels.join(",")).toBe("Wi-Fi (100 Hz),Bluetooth (50 Hz)");
      host.querySelectorAll(".doc-dsp-stat-label").forEach((el) => {
        expect(el.classList.contains("is-zp")).toBe(false);
        expect(el.classList.contains("is-slap")).toBe(false);
      });

      const wifiBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="wifi"]')!;
      const bleBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="ble"]')!;
      const bothBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="both"]')!;
      const wifiLane = host.querySelector<HTMLElement>('[data-radio-lane="wifi"]')!;
      const bleLane = host.querySelector<HTMLElement>('[data-radio-lane="ble"]')!;
      const wifiStat = host.querySelector<HTMLElement>('[data-radio-stat="wifi"]')!;
      const bleStat = host.querySelector<HTMLElement>('[data-radio-stat="ble"]')!;

      wifiBtn.click();
      expect(wifiLane.hidden).toBe(false);
      expect(bleLane.hidden).toBe(true);
      expect(wifiStat.hidden).toBe(false);
      expect(bleStat.hidden).toBe(true);

      bleBtn.click();
      expect(wifiLane.hidden).toBe(true);
      expect(bleLane.hidden).toBe(false);
      expect(wifiStat.hidden).toBe(true);
      expect(bleStat.hidden).toBe(false);

      bothBtn.click();
      expect(wifiLane.hidden).toBe(false);
      expect(bleLane.hidden).toBe(false);

      const tracks = host.querySelector<HTMLElement>("[data-radio-tracks]")!;
      const rect = tracks.getBoundingClientRect();
      tracks.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: rect.left + rect.width * 0.425, // 8.5 ms -> Spokes on both
          bubbles: true,
        }),
      );

      const readout = host.querySelector<HTMLElement>("[data-radio-readout]")!;
      expect(readout.textContent).toBe("8.5 ms / 20.0 ms");
      expect(host.querySelectorAll(".doc-radio-seg.is-hovered").length).toBe(2);
    } finally {
      host.remove();
    }
  });
});
