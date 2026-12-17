import { describe, expect, it } from "./harness";
import {
  BLE_HUB_SEGMENTS,
  ETH_HUB_SEGMENTS,
  RadioScheduleChart,
  TDMA_SPOKE_SEGMENTS,
  TdmaSlotChart,
  USB_HUB_SEGMENTS,
  WIFI_HUB_SEGMENTS,
} from "../widgets/RadioScheduleChart";
import {
  SWEEP_PILOTS,
  SWEEP_VISITS,
  SweepPingPongChart,
  evaluateSweepState,
} from "../widgets/SweepPingPongChart";

describe("RadioScheduleChart", () => {
  it("allocates identical 3.0 ms Spoke windows (7.0 to 10.0 ms) across USB, Ethernet, Wi-Fi, and Bluetooth", () => {
    const usbSpokes = USB_HUB_SEGMENTS.find((s) => s.kind === "spokes");
    const ethSpokes = ETH_HUB_SEGMENTS.find((s) => s.kind === "spokes");
    const wifiSpokes = WIFI_HUB_SEGMENTS.find((s) => s.kind === "spokes");
    const bleSpokes = BLE_HUB_SEGMENTS.find((s) => s.kind === "spokes");
    expect(Boolean(usbSpokes)).toBe(true);
    expect(Boolean(ethSpokes)).toBe(true);
    expect(Boolean(wifiSpokes)).toBe(true);
    expect(Boolean(bleSpokes)).toBe(true);
    expect(usbSpokes!.startMs).toBe(7.0);
    expect(usbSpokes!.endMs).toBe(10.0);
    expect(ethSpokes!.startMs).toBe(7.0);
    expect(ethSpokes!.endMs).toBe(10.0);
    expect(wifiSpokes!.startMs).toBe(7.0);
    expect(wifiSpokes!.endMs).toBe(10.0);
    expect(bleSpokes!.startMs).toBe(7.0);
    expect(bleSpokes!.endMs).toBe(10.0);
    expect(USB_HUB_SEGMENTS.some((s) => s.kind === "app")).toBe(false);
    expect(ETH_HUB_SEGMENTS.some((s) => s.kind === "app")).toBe(false);
  });

  it("toggles between All, USB, Ethernet, Wi-Fi, and Bluetooth and updates compact playhead readout on hover", () => {
    const host = document.createElement("div");
    host.style.width = "760px";
    document.body.appendChild(host);
    try {
      new RadioScheduleChart(host);

      const modeNames = Array.from(host.querySelectorAll(".doc-radio-mode-name")).map((el) =>
        (el.textContent || "").trim(),
      );
      expect(modeNames.join(",")).toBe("USB,Ethernet,Wi-Fi,Bluetooth");

      const statLabels = Array.from(host.querySelectorAll(".doc-dsp-stat-label")).map((el) =>
        (el.textContent || "").trim(),
      );
      expect(statLabels.join(",")).toBe("USB (100 Hz),Ethernet (100 Hz),Wi-Fi (100 Hz),Bluetooth (50 Hz)");

      const allBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="all"]')!;
      const usbBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="usb"]')!;
      const ethBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="eth"]')!;
      const wifiBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="wifi"]')!;
      const bleBtn = host.querySelector<HTMLButtonElement>('[data-radio-mode="ble"]')!;
      const usbLane = host.querySelector<HTMLElement>('[data-radio-lane="usb"]')!;
      const ethLane = host.querySelector<HTMLElement>('[data-radio-lane="eth"]')!;
      const wifiLane = host.querySelector<HTMLElement>('[data-radio-lane="wifi"]')!;
      const bleLane = host.querySelector<HTMLElement>('[data-radio-lane="ble"]')!;
      const usbStat = host.querySelector<HTMLElement>('[data-radio-stat="usb"]')!;
      const ethStat = host.querySelector<HTMLElement>('[data-radio-stat="eth"]')!;
      const wifiStat = host.querySelector<HTMLElement>('[data-radio-stat="wifi"]')!;
      const bleStat = host.querySelector<HTMLElement>('[data-radio-stat="ble"]')!;

      usbBtn.click();
      expect(usbLane.hidden).toBe(false);
      expect(ethLane.hidden).toBe(true);
      expect(wifiLane.hidden).toBe(true);
      expect(bleLane.hidden).toBe(true);
      expect(usbStat.hidden).toBe(false);
      expect(ethStat.hidden).toBe(true);
      expect(wifiStat.hidden).toBe(true);
      expect(bleStat.hidden).toBe(true);

      ethBtn.click();
      expect(usbLane.hidden).toBe(true);
      expect(ethLane.hidden).toBe(false);
      expect(wifiLane.hidden).toBe(true);
      expect(bleLane.hidden).toBe(true);
      expect(ethStat.hidden).toBe(false);

      wifiBtn.click();
      expect(usbLane.hidden).toBe(true);
      expect(ethLane.hidden).toBe(true);
      expect(wifiLane.hidden).toBe(false);
      expect(bleLane.hidden).toBe(true);

      bleBtn.click();
      expect(usbLane.hidden).toBe(true);
      expect(ethLane.hidden).toBe(true);
      expect(wifiLane.hidden).toBe(true);
      expect(bleLane.hidden).toBe(false);

      allBtn.click();
      expect(usbLane.hidden).toBe(false);
      expect(ethLane.hidden).toBe(false);
      expect(wifiLane.hidden).toBe(false);
      expect(bleLane.hidden).toBe(false);

      const tracks = host.querySelector<HTMLElement>("[data-radio-tracks]")!;
      const rect = tracks.getBoundingClientRect();
      tracks.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: rect.left + rect.width * 0.425, // 8.5 ms -> Spokes on all 4
          bubbles: true,
        }),
      );

      const readout = host.querySelector<HTMLElement>("[data-radio-readout]")!;
      expect(readout.textContent).toBe("8.5 ms / 20.0 ms");
      expect(host.querySelectorAll(".doc-radio-seg.is-hovered").length).toBe(4);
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
      expect(host.querySelectorAll(".doc-radio-heads").length).toBe(0);
      expect(host.querySelectorAll(".doc-dsp-stat-label").length).toBe(0);
      expect(host.querySelector<HTMLElement>(".doc-radio-axis-bottom")!.textContent).toBe(
        "2.4 GHz",
      );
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

  it("renders a full-width single-lane chart without left mode column or stat mode title when fixedMode is set", () => {
    const host = document.createElement("div");
    host.style.width = "760px";
    document.body.appendChild(host);
    try {
      new RadioScheduleChart(host, { fixedMode: "wifi", title: "Wi-Fi Mode: 20 ms Radio Cycle" });
      expect(host.querySelectorAll("[data-radio-mode]").length).toBe(0);
      expect(host.querySelectorAll(".doc-radio-heads").length).toBe(0);
      expect(host.querySelectorAll(".doc-dsp-stat-label").length).toBe(0);
      expect(host.querySelector<HTMLElement>('[data-radio-lane="wifi"]')!.hidden).toBe(false);
      expect(host.querySelector<HTMLElement>('[data-radio-lane="usb"]')!.hidden).toBe(true);
      expect(host.querySelector<HTMLElement>('[data-radio-lane="ble"]')!.hidden).toBe(true);
    } finally {
      host.remove();
    }
  });

  it("animates and steps through 5 ping-pong passes across 4 pilots in SweepPingPongChart", () => {
    expect(SWEEP_PILOTS.length).toBe(4);
    expect(SWEEP_VISITS.length).toBe(20);
    // Pass 1 forward: R1 -> R3 -> R6 -> R8; Pass 2 reverse: R8 -> R6 -> R3 -> R1 (with 0 us turnaround on R8)
    expect(SWEEP_VISITS.slice(0, 4).map((v) => v.pilotIndex).join(",")).toBe("0,1,2,3");
    expect(SWEEP_VISITS.slice(4, 8).map((v) => v.pilotIndex).join(",")).toBe("3,2,1,0");
    expect(SWEEP_VISITS[4].isTurnaround).toBe(true);
    expect(SWEEP_VISITS[4].hopStartMs).toBe(SWEEP_VISITS[4].sampleStartMs);

    const trimState = evaluateSweepState(6.2);
    expect(trimState.phase).toBe("trim");

    const host = document.createElement("div");
    host.style.width = "760px";
    document.body.appendChild(host);
    try {
      const r1SampleMid = (SWEEP_VISITS[0].sampleStartMs + SWEEP_VISITS[0].endMs) * 0.5;
      const chart = new SweepPingPongChart(host, { initialMs: r1SampleMid }); // Pass 1, R1 sampling
      expect(host.querySelectorAll("[data-sweep-pilot]").length).toBe(4);
      expect(host.querySelector<HTMLElement>("[data-sweep-badge]")!.textContent).toContain("R1");

      const nextBtn = host.querySelector<HTMLButtonElement>("[data-sweep-next]")!;
      // First click steps into the yellow PLL Tune hop (R1 -> R3)
      nextBtn.click();
      expect(host.querySelector<HTMLElement>("[data-sweep-badge]")!.textContent).toContain(
        "PLL Tune -> R3",
      );
      // Second click steps into the green 512-sample capture on R3
      nextBtn.click();
      expect(host.querySelector<HTMLElement>("[data-sweep-badge]")!.textContent).toContain(
        "R3 (5732 MHz)",
      );

      const playBtn = host.querySelector<HTMLButtonElement>("[data-sweep-play]")!;
      playBtn.click();
      expect(playBtn.getAttribute("aria-pressed")).toBe("true");
      playBtn.click();
      expect(playBtn.getAttribute("aria-pressed")).toBe("false");

      chart.setTimeMs(6.35);
      expect(host.querySelectorAll(".doc-sweep-vchip.is-trimmed").length).toBe(8); // min + max per 4 pilots
      expect(host.querySelector<HTMLElement>('[data-sweep-pilot-count="0"]')!.textContent).toContain(
        "-54.5 dBm",
      );
    } finally {
      host.remove();
    }
  });
});
