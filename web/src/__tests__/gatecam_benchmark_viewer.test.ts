import { describe, expect, it } from "./harness";
import {
  computeHistogramBins,
  extractGateCamBundle,
  GateCamBenchmarkViewer,
} from "../widgets/GateCamBenchmarkViewer";

function buildStoreZip(entries: Array<{ name: string; data: Uint8Array }>): ArrayBuffer {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const local = new Uint8Array(30 + nameBytes.length + entry.data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true); // Store
    lv.setUint32(18, entry.data.length, true);
    lv.setUint32(22, entry.data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(entry.data, 30 + nameBytes.length);
    localParts.push(local);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true); // Store
    cv.setUint32(20, entry.data.length, true);
    cv.setUint32(24, entry.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    cdParts.push(cd);

    offset += local.length;
  }

  const cdSize = cdParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + cdSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of cdParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out.buffer;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

describe("GateCamBenchmarkViewer", () => {
  it("verifies SHA256SUMS and detects post-capture tampering", async () => {
    const encoder = new TextEncoder();
    const fakeJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const reportJson = encoder.encode(
      JSON.stringify({
        schemaVersion: 1,
        gate: { p1x: 0.5, p1y: 0.14, p2x: 0.5, p2y: 0.86, dirSign: 1, bandHalfWidthNorm: 0.18 },
        camera: { targetFps: 120, shutterUs: 500, rollingShutterComp: true, lookbackHalfMs: 450, motionModel: "mog2" },
        camInfo: { simulated: true, frameWidth: 640, frameHeight: 360, actualFps: 120, opencvVersion: "4.12.0 (sim)" },
        sync: { connected: true, clockLocked: true, minRttUs: 500, syncErrorBoundMs: 0.25 },
        provenance: { releaseTag: "v0.1.4", timingHardwareMode: "slaprf", enterThresholdDbm: -68, exitThresholdDbm: -74 },
        stats: {
          totalPasses: 2,
          validPasses: 2,
          manualPasses: 0,
          needsManualCount: 0,
          excludedCount: 0,
          meanBiasMs: 3.1,
          stdBiasMs: 0.4,
          p95AbsBiasMs: 3.4,
          maxAbsBiasMs: 3.4,
          meanBiasCm: 7.2,
          lapCount: 1,
          meanLapDeltaMs: -0.6,
          stdLapDeltaMs: 0,
          p95AbsLapDeltaMs: 0.6,
          maxAbsLapDeltaMs: 0.6,
          histogram: computeHistogramBins([3.4, 2.8]),
          lapHistogram: computeHistogramBins([-0.6]),
          speedBuckets: [{ label: "Medium (130-250 ms)", count: 2, meanBiasMs: 3.1, stdBiasMs: 0.4 }],
        },
        evidencePasses: [
          {
            passId: 1,
            createdAt: "18:00:10.000",
            gateId: 1,
            gateName: "Start / Finish",
            slotIndex: 1,
            callsign: "FAERRY",
            frequencyMhz: 5658,
            peakRssiDbm: -44.2,
            holdMs: 180,
            estimatedSpeedMph: 48.0,
            status: "AUTO",
            confidence: 0.98,
            rfTimestampUs: 10000000,
            camTimestampUs: 9996600,
            crossingFrameIdx: 10,
            rfNearestFrameIdx: 10,
            frameCount: 20,
            gateBiasMs: 3.4,
            rssiTrace: [
              { timestampUs: 9800000, relMs: -200, rssiDbm: -92 },
              { timestampUs: 10000000, relMs: 0, rssiDbm: -44.2 },
              { timestampUs: 10200000, relMs: 200, rssiDbm: -91 },
            ],
            frames: [
              {
                index: 10,
                sensorTimestampNs: 0,
                exposureTimeNs: 500000,
                rollingShutterSkewNs: 7500000,
                frameWidth: 640,
                frameHeight: 360,
                hasBlob: true,
                onTrack: true,
                blobCx: 0.5,
                blobCy: 0.5,
                blobBoxX: 0.48,
                blobBoxY: 0.48,
                blobBoxW: 0.04,
                blobBoxH: 0.04,
                blobAreaPx: 420,
                flowVx: 18,
                flowVy: 0,
                signedDistPx: 0.2,
                frameTimestampUs: 9996600,
                relToRfMs: -3.4,
                frameFile: "passes/pass_001_frame_010.jpg",
              },
            ],
          },
          {
            passId: 2,
            createdAt: "18:00:18.500",
            gateId: 1,
            gateName: "Start / Finish",
            slotIndex: 1,
            callsign: "FAERRY",
            frequencyMhz: 5658,
            peakRssiDbm: -43.5,
            holdMs: 165,
            estimatedSpeedMph: 54.0,
            status: "AUTO",
            confidence: 0.98,
            rfTimestampUs: 18500000,
            camTimestampUs: 18497200,
            crossingFrameIdx: 10,
            rfNearestFrameIdx: 10,
            frameCount: 20,
            gateBiasMs: 2.8,
            lapNumber: 1,
            lapRfSec: 8.5,
            lapCamSec: 8.5006,
            lapDeltaMs: -0.6,
            frames: [
              {
                index: 10,
                sensorTimestampNs: 0,
                exposureTimeNs: 500000,
                rollingShutterSkewNs: 7500000,
                frameWidth: 640,
                frameHeight: 360,
                hasBlob: true,
                onTrack: true,
                blobCx: 0.5,
                blobCy: 0.5,
                blobBoxX: 0.48,
                blobBoxY: 0.48,
                blobBoxW: 0.04,
                blobBoxH: 0.04,
                blobAreaPx: 420,
                flowVx: 20,
                flowVy: 0,
                signedDistPx: -0.3,
                frameTimestampUs: 18497200,
                relToRfMs: -2.8,
                frameFile: "passes/pass_002_frame_010.jpg",
              },
            ],
          },
        ],
      }),
    );

    const hRep = await sha256Hex(reportJson);
    const hJpg = await sha256Hex(fakeJpg);
    const sums = encoder.encode(
      `${hRep}  gatecam-report.json\n${hJpg}  passes/pass_001_frame_010.jpg\n${hJpg}  passes/pass_002_frame_010.jpg\n`,
    );

    const zipBuf = buildStoreZip([
      { name: "gatecam-report.json", data: reportJson },
      { name: "passes/pass_001_frame_010.jpg", data: fakeJpg },
      { name: "passes/pass_002_frame_010.jpg", data: fakeJpg },
      { name: "SHA256SUMS", data: sums },
    ]);

    const parsed = await extractGateCamBundle(zipBuf);
    expect(parsed.integrity.status).toBe("verified");
    expect(parsed.integrity.checkedFiles).toBe(3);
    expect(parsed.passes.length).toBe(2);

    // Render into a host via loadLocalFile and verify SIMULATED WALKTHROUGH + SHA-256 badges + jump buttons
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const viewer = new GateCamBenchmarkViewer(host, {
        title: "Test Verification",
        bundleUrl: "",
      });
      // Initial empty-url state shows centered "Loading dataset" box
      expect(host.textContent || "").toContain("Loading dataset");

      const file = new File([zipBuf], "test-gatecam.zip", { type: "application/zip" });
      await viewer.loadLocalFile(file);
      expect(host.textContent || "").toContain("SIMULATED WALKTHROUGH");
      expect(host.textContent || "").toContain("SHA-256 verified (3 files)");
      expect(host.textContent || "").toContain("-0.60 ms");

      // Verify DVR player controls ([ < ] [ Play/Pause ] [ > ], speed dropdown, cue buttons)
      const navBtns = Array.from(host.querySelectorAll<HTMLButtonElement>(".doc-gc-nav-btn"));
      expect(navBtns.length).toBe(2);
      expect(navBtns[0].disabled).toBe(false); // Can step back from Pass #2 (Lap 1) to Pass #1 (Start)
      expect(navBtns[1].disabled).toBe(true); // Pass #2 is the last pass
      navBtns[0].click();
      expect(host.querySelector(".doc-gc-hud-top")?.textContent || "").toContain("Pass #1");

      // Verify RSSI chart y-axis dBm label, in-graph RF crossing label, clean 0 ms x-axis tick, and gradient fill
      expect(host.querySelector(".doc-gc-svg-axis-unit")?.textContent).toBe("dBm");
      expect(host.querySelector(".doc-gc-svg-rf-lbl")?.textContent).toBe("RF");
      const axisTicks = Array.from(host.querySelectorAll(".doc-gc-svg-axis")).map((n) => n.textContent || "");
      expect(axisTicks.includes("0 ms")).toBe(true);
      expect(axisTicks.some((t) => t.includes("0 ms (RF)"))).toBe(false);
      expect(host.querySelector(".doc-gc-svg-rssi-stop-top") !== null).toBe(true);
      // Gate crossing line uses a triangular polygon arrowhead (not a circle dot) for flight direction
      expect(host.querySelectorAll(".doc-gc-overlay-svg polygon").length).toBe(2);
      // Playhead bottom <-> drag handle renders and pointerdown prevents text selection
      const handleEl = host.querySelector<SVGGElement>("g[data-rssi-playhead-handle]");
      expect(handleEl !== null).toBe(true);
      const rssiSvg = host.querySelector<SVGSVGElement>(".doc-gc-rssi-interactive svg")!;
      const downEv = new PointerEvent("pointerdown", { bubbles: true, cancelable: true, clientX: 120 });
      rssiSvg.dispatchEvent(downEv);
      expect(downEv.defaultPrevented).toBe(true);

      const playBtn = host.querySelector<HTMLButtonElement>(".doc-gc-play-btn");
      expect(playBtn !== null).toBe(true);
      expect(playBtn!.textContent || "").toContain("Play");
      const speedTrigger = host.querySelector<HTMLButtonElement>(".doc-gc-speed-trigger");
      expect(speedTrigger !== null).toBe(true);
      expect(speedTrigger!.textContent || "").toContain("0.1x");
      speedTrigger!.click();
      const speedOpts = Array.from(host.querySelectorAll<HTMLButtonElement>(".doc-gc-speed-option"));
      expect(speedOpts.map((b) => b.dataset.rate)).toEqual(["0.05", "0.1", "0.25", "0.5", "1"]);
      speedOpts[4].click(); // Select 1x
      expect(speedOpts[4].classList.contains("is-active")).toBe(true);
      expect(speedTrigger!.textContent || "").toContain("1x");
    } finally {
      host.remove();
    }

    // Tamper with a JPEG byte and confirm SHA-256 verification fails
    const tamperedJpg = new Uint8Array([0xff, 0xd8, 0x00, 0xd9]);
    const badZip = buildStoreZip([
      { name: "gatecam-report.json", data: reportJson },
      { name: "passes/pass_001_frame_010.jpg", data: tamperedJpg },
      { name: "passes/pass_002_frame_010.jpg", data: fakeJpg },
      { name: "SHA256SUMS", data: sums },
    ]);
    const badParsed = await extractGateCamBundle(badZip);
    expect(badParsed.integrity.status).toBe("failed");
  });
});
