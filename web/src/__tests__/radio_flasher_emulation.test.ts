import {
  ElrsTxRadioTarget,
  RadioFlashDiagnostics,
  SupportedRadioId,
  flashRadioOneShotWithEsptool,
  inspectInstalledElrsSignature,
} from "../services/radio_flasher";
import { RadioFlasher } from "../widgets/RadioFlasher";
import {
  EmulatedEdgeTxRadio,
  readFlashedBackpackTailJson,
  withEmulatedRadioEnvironment,
} from "./edgetx_radio_usb_emulator";
import { describe, expect, it } from "./harness";

const EMULATED_TARGETS_CATALOG: Record<SupportedRadioId, ElrsTxRadioTarget> = {
  boxer: {
    firmware: "Unified_ESP32_2400_TX",
    slug: "esp32-2400",
    platform: "esp32",
    productName: "RadioMaster Boxer Internal 2.4GHz TX",
    luaName: "RM Boxer",
    minVersion: "3.2.0",
    layout: { serial_rx: 3, serial_tx: 1, backpack_boot: 15, backpack_en: 25, passthrough_baud: 115200, use_backpack: true },
    priorTargetName: "RADIOMASTER_BOXER_2400_TX",
  },
  tx16s_mk2: {
    firmware: "Unified_ESP32_2400_TX",
    slug: "esp32-2400",
    platform: "esp32",
    productName: "RadioMaster TX16S MK2 Internal 2.4GHz TX",
    luaName: "RM TX16S",
    minVersion: "3.0.0",
    layout: { serial_rx: 3, serial_tx: 1, backpack_boot: 15, backpack_en: 25, passthrough_baud: 115200, use_backpack: true },
    priorTargetName: "RADIOMASTER_TX16S_2400_TX",
  },
  tx16s_mk3: {
    firmware: "Unified_ESP32_LR1121_TX",
    slug: "esp32-lr1121",
    platform: "esp32",
    productName: "RadioMaster TX16S MK3 Internal TX",
    luaName: "RM TX16S MK3",
    minVersion: "3.6.0",
    layout: { serial_rx: 3, serial_tx: 1, backpack_boot: 23, backpack_en: 19, passthrough_baud: 115200, use_backpack: true },
  },
  tx15: {
    firmware: "Unified_ESP32_LR1121_TX",
    slug: "esp32-lr1121",
    platform: "esp32",
    productName: "RadioMaster TX15 2.4/900 TX",
    luaName: "RM TX15 DB",
    minVersion: "3.5.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  gx12: {
    firmware: "Unified_ESP32_LR1121_TX",
    slug: "esp32-lr1121",
    platform: "esp32",
    productName: "RadioMaster GX12 2.4/900 TX",
    luaName: "RM GX12 X-Band",
    minVersion: "3.6.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  gx15: {
    firmware: "Unified_ESP32_2400_TX",
    slug: "esp32-2400",
    platform: "esp32",
    productName: "RadioMaster GX15 Internal TX",
    luaName: "RM GX15",
    minVersion: "3.5.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  zorro: {
    firmware: "Unified_ESP32_2400_TX",
    slug: "esp32-2400",
    platform: "esp32",
    productName: "RadioMaster Zorro Internal 2.4GHz TX",
    luaName: "RM Zorro",
    minVersion: "3.0.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  pocket: {
    firmware: "Unified_ESP32_2400_TX",
    slug: "esp32-2400",
    platform: "esp32",
    productName: "RadioMaster Pocket Internal 2.4GHz TX",
    luaName: "RM Pocket",
    minVersion: "3.3.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  tx12_mk2: {
    firmware: "Unified_ESP32_2400_TX",
    slug: "esp32-2400",
    platform: "esp32",
    productName: "RadioMaster TX12 MK2 Internal 2.4GHz TX",
    luaName: "RM TX12",
    minVersion: "3.0.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  jumper_t15: {
    firmware: "Unified_ESP32_2400_TX",
    slug: "esp32-2400",
    platform: "esp32",
    productName: "Jumper AION T-15 2.4GHz TX",
    luaName: "T-15 2G4 TX",
    minVersion: "3.3.0",
    layout: { serial_rx: 3, serial_tx: 1, backpack_boot: 2, backpack_en: 15, debug_backpack_rx: 13, debug_backpack_tx: 12, passthrough_baud: 115200, use_backpack: true },
  },
  jumper_t15_duo: {
    firmware: "Unified_ESP32_LR1121_TX",
    slug: "esp32-lr1121",
    platform: "esp32",
    productName: "Jumper AION T15 DUO TX",
    luaName: "T15 DUO TX",
    minVersion: "3.6.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  jumper_t14: {
    firmware: "Unified_ESP32_2400_TX",
    slug: "esp32-2400",
    platform: "esp32",
    productName: "Jumper AION T-14 2.4GHz TX",
    luaName: "T-14 2G4 TX",
    minVersion: "3.3.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  jumper_t12_max: {
    firmware: "Unified_ESP32S3_2400_TX",
    slug: "esp32s3-2400",
    platform: "esp32-s3",
    productName: "Jumper AION T-12 MAX 2.4GHz TX",
    luaName: "T12 MAX TX",
    minVersion: "3.4.0",
    layout: { serial_rx: 44, serial_tx: 43, passthrough_baud: 115200, use_backpack: true },
  },
  jumper_t18_duo: {
    firmware: "Unified_ESP32_LR1121_TX",
    slug: "esp32-lr1121",
    platform: "esp32",
    productName: "Jumper AION T18 DUO TX",
    luaName: "T18 DUO TX",
    minVersion: "3.6.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  jumper_t22_duo: {
    firmware: "Unified_ESP32_LR1121_TX",
    slug: "esp32-lr1121",
    platform: "esp32",
    productName: "Jumper AION T22 DUO TX",
    luaName: "T22 DUO TX",
    minVersion: "3.6.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  helloradio_v16: {
    firmware: "Unified_ESP32_2400_TX",
    slug: "esp32-2400",
    platform: "esp32",
    productName: "HelloRadioSky V16 Internal 2.4GHz TX",
    luaName: "HR V16",
    minVersion: "3.4.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  helloradio_v14: {
    firmware: "Unified_ESP32_2400_TX",
    slug: "esp32-2400",
    platform: "esp32",
    productName: "HelloRadioSky V14 Internal 2.4GHz TX",
    luaName: "HR V14",
    minVersion: "3.4.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
  helloradio_v15: {
    firmware: "Unified_ESP32_LR1121_TX",
    slug: "esp32-lr1121",
    platform: "esp32",
    productName: "HelloRadioSky V15 Internal TX",
    luaName: "HR V15",
    minVersion: "3.6.0",
    layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
  },
};

describe("EdgeTX USB Serial Hardware Emulation — Multi-Radio & Multi-EdgeTX Flasher Matrix", () => {
  it("RadioMaster Boxer on EdgeTX 2.11+: upgrades stock ELRS 3.3.2 -> 3.6.4, exits passthrough via USB Break (edgetx_cli_bootpin), preserves SPIFFS UID & NVS, and skips Main TX on re-run", async () => {
    const customUid = [0x44, 0xf3, 0x81, 0xe2, 0x9b, 0x0d];
    const radio = new EmulatedEdgeTxRadio({
      radioId: "boxer",
      edgeTxVersion: "2.11",
      mainMcu: "esp32_d0wd_v3",
      backpackMcu: "esp8285",
      initialElrsVersion: "3.3.2",
      initialElrsTargetMarker: "UNIFIED_ESP32_2400_TX",
      initialHasSlaprfBridge: false,
      unifiedDefines: { uid: [1, 2, 3, 4, 5, 6], domain: 0, "flash-discriminator": 9001 },
      spiffsOptions: { uid: customUid, domain: 2, customised: true, "flash-discriminator": 9001 },
    });

    await withEmulatedRadioEnvironment(radio, EMULATED_TARGETS_CATALOG, async ({ baseBackpackBins }) => {
      const diag1: RadioFlashDiagnostics = {};
      const res1 = await flashRadioOneShotWithEsptool({ radioId: "boxer", diagnostics: diag1 }, () => {});

      expect(res1.mainTxAction).toBe("flashed");
      expect(res1.detectedElrsVersion).toBe("3.3.2");
      expect(res1.flashedElrsVersion).toBe("3.6.4");
      expect(res1.preservedUidHex).toBe("44F381E29B0D");
      expect(diag1.stage2CliRespondedAfterBreak).toBe(true);
      expect(diag1.stage2TransitionMethod).toBe("edgetx_cli_bootpin");
      expect(radio.bootpinBackpackTriggerCount).toBe(1);
      expect(radio.sblpTriggerCount).toBe(0);
      expect(radio.droppedOversizedPassthroughBursts).toBe(0);
      // Verify 100% 115200 baud end-to-end across Stage 1 and Stage 2 (zero high-baud transitions)
      expect(radio.openedBaudHistory.every((b) => b === 115200)).toBe(true);

      // Verify 2 KB (0x0800) EdgeTX passthrough chunk cap was respected on both MCUs
      expect(radio.mainBootMcu.maxObservedRamBlock).toBeLessThanOrEqual(0x0800);
      expect(radio.mainBootMcu.maxObservedFlashBlock).toBeLessThanOrEqual(0x0800);
      expect(radio.backpackBootMcu.maxObservedRamBlock).toBeLessThanOrEqual(0x0800);
      expect(radio.backpackBootMcu.maxObservedFlashBlock).toBeLessThanOrEqual(0x0800);

      // Verify NVS (0x9000..0xDFFF) was untouched byte-for-byte
      expect(Array.from(radio.mainBootMcu.flash.subarray(0x9000, 0xe000))).toEqual(
        Array.from(radio.initialNvsSnapshot)
      );

      // Verify Main TX flash @ 0x10000 now carries ELRS 3.6.4 + SlapRF bridge marker
      const newSig = inspectInstalledElrsSignature(radio.mainBootMcu.flash.subarray(0x10000, 0x14000));
      expect(newSig.version).toBe("3.6.4");
      expect(newSig.hasBridgeMarker).toBe(true);

      // Verify ESP8285 backpack flash carries the exact preserved SPIFFS UID tail and executed soft_reset
      const bpTail = readFlashedBackpackTailJson(radio.backpackBootMcu.flash, baseBackpackBins.esp8285.length);
      expect(bpTail?.uid).toEqual(customUid);
      expect(radio.backpackBootMcu.softResetCount).toBe(1);

      // Second run after reboot on the same already-bridged Boxer skips writing Main TX flash (0 new writes!)
      radio.unplugAndRebootRadio();
      const writesBeforeSecond = radio.mainBootMcu.writeHistory.length;
      const diag2: RadioFlashDiagnostics = {};
      const res2 = await flashRadioOneShotWithEsptool({ radioId: "boxer", diagnostics: diag2 }, () => {});
      expect(res2.mainTxAction).toBe("skipped");
      expect(radio.mainBootMcu.writeHistory.length).toBe(writesBeforeSecond);
      expect(diag2.installedPassthroughBaud).toBe(115200);
      expect(diag2.stage2TransitionMethod).toBe("edgetx_cli_bootpin");
      expect(radio.backpackBootMcu.softResetCount).toBe(2);
      expect(radio.openedBaudHistory.every((b) => b === 115200)).toBe(true);
    });
  });

  it("RadioMaster TX16S MKII on EdgeTX 2.10: completes in one USB session via RTC_WDT stub reboot + 400k SBLP when USB Break is ignored, and seeds eFuse MAC UID when no binding phrase is configured", async () => {
    const efuseMac: [number, number, number, number, number, number] = [0x24, 0x6f, 0x28, 0xaa, 0xbb, 0xcc];
    const radio = new EmulatedEdgeTxRadio({
      radioId: "tx16s_mk2",
      edgeTxVersion: "2.10",
      mainMcu: "esp32_d0wd_v3",
      backpackMcu: "esp8285",
      initialElrsVersion: "3.3.2",
      initialElrsTargetMarker: "UNIFIED_ESP32_2400_TX",
      initialHasSlaprfBridge: false,
      unifiedDefines: { domain: 1, "flash-discriminator": 4242 }, // no binding phrase -> traditional bind mode
      efuseMac,
    });

    await withEmulatedRadioEnvironment(radio, EMULATED_TARGETS_CATALOG, async ({ baseBackpackBins }) => {
      const diag: RadioFlashDiagnostics = {};
      const res = await flashRadioOneShotWithEsptool({ radioId: "tx16s_mk2", diagnostics: diag }, () => {});

      expect(res.mainTxAction).toBe("flashed");
      expect(res.flashedElrsVersion).toBe("3.6.4");
      expect(res.preservedUidHex).toBe("246F28AABBCC");
      expect(diag.stage2CliRespondedAfterBreak).toBe(false);
      expect(diag.stage2TransitionMethod).toBe("crsf_sblp_115200");
      expect(diag.stage2RxSample).toContain("72 6c");
      expect(radio.sblpTriggerCount).toBe(1);
      expect(radio.bootpinBackpackTriggerCount).toBe(0);
      expect(radio.droppedOversizedPassthroughBursts).toBe(0);
      expect(radio.openedBaudHistory.every((b) => b === 115200)).toBe(true);

      // Backpack tail received eFuse MAC UID (with multicast bit 0 cleared)
      const bpTail = readFlashedBackpackTailJson(radio.backpackBootMcu.flash, baseBackpackBins.esp8285.length);
      expect(bpTail?.uid).toEqual([0x24, 0x6f, 0x28, 0xaa, 0xbb, 0xcc]);
    });
  });

  it("RadioMaster Pocket on EdgeTX 2.10 with legacy V1 460800 layout in flash: auto-upgrades Main TX layout to passthrough_baud=115200 at 115200 baud, flashes backpack cleanly, and skips Main TX thereafter", async () => {
    const uid = [0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc];
    const radio = new EmulatedEdgeTxRadio({
      radioId: "pocket",
      edgeTxVersion: "2.10",
      mainMcu: "esp32_pico_d4",
      backpackMcu: "esp8285",
      initialElrsVersion: "3.6.4",
      initialElrsTargetMarker: "UNIFIED_ESP32_2400_TX",
      initialHasSlaprfBridge: true, // Already V1 bridged, WITHOUT passthrough_baud (460800 in flash)
      unifiedDefines: { uid, domain: 0, "flash-discriminator": 555 },
      ignore400kPassthroughBaud: true,
    });

    await withEmulatedRadioEnvironment(radio, EMULATED_TARGETS_CATALOG, async ({ baseBackpackBins }) => {
      expect(radio.readInstalledMainTxPassthroughBaud()).toBe(460800);
      const diag: RadioFlashDiagnostics = { target: "backpack", radioId: "pocket" };
      const res = await flashRadioOneShotWithEsptool({ radioId: "pocket", diagnostics: diag }, () => {});

      // Must NOT skip Main TX on first migration run: updates UnifiedConfiguration layout to 115200 first!
      expect(diag.installedPassthroughBaud).toBe(460800);
      expect(diag.targetPassthroughBaud).toBe(115200);
      expect(res.mainTxAction).toBe("flashed");
      expect(radio.readInstalledMainTxPassthroughBaud()).toBe(115200);
      expect(diag.stage2CliRespondedAfterBreak).toBe(false);
      expect(diag.stage2TransitionMethod).toBe("crsf_sblp_115200");
      expect(radio.sblpTriggerCount).toBe(1);
      expect(radio.openedBaudHistory.every((b) => b === 115200)).toBe(true);
      const bpTail = readFlashedBackpackTailJson(radio.backpackBootMcu.flash, baseBackpackBins.esp8285.length);
      expect(bpTail?.uid).toEqual(uid);

      // Next run after reboot sees passthrough_baud=115200 in flash and skips Main TX!
      radio.unplugAndRebootRadio();
      const diag2: RadioFlashDiagnostics = { target: "backpack", radioId: "pocket" };
      const res2 = await flashRadioOneShotWithEsptool({ radioId: "pocket", diagnostics: diag2 }, () => {});
      expect(diag2.installedPassthroughBaud).toBe(115200);
      expect(res2.mainTxAction).toBe("skipped");
      expect(diag2.stage2TransitionMethod).toBe("crsf_sblp_115200");
      expect(radio.openedBaudHistory.every((b) => b === 115200)).toBe(true);
    });
  });

  it("RadioMaster TX16S MK3 (Dual-Band LR1121 on ota_1 + ESP32-C3 Backpack) & Jumper T12 MAX (ESP32-S3 Main TX): supports 460k backup, ELRS 4.x -> 4.1.0, ESP32-C3 hard_reset, and ESP32-S3 RTC_WDT reboot", async () => {
    const mk3Uid = [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x11];
    const mk3 = new EmulatedEdgeTxRadio({
      radioId: "tx16s_mk3",
      edgeTxVersion: "2.11",
      mainMcu: "esp32_d0wd_v3",
      backpackMcu: "esp32c3",
      initialElrsVersion: "4.0.0",
      initialElrsTargetMarker: "UNIFIED_ESP32_LR1121_TX",
      activeOtaSlot: "ota_1",
      spiffsAddr: 0x3d0000,
      unifiedDefines: { uid: mk3Uid, domain: 0, "flash-discriminator": 888 },
    });

    await withEmulatedRadioEnvironment(mk3, EMULATED_TARGETS_CATALOG, async ({ baseBackpackBins }) => {
      let backupName = "";
      let backupBytes: Uint8Array | null = null;
      const diag: RadioFlashDiagnostics = {};
      const res = await flashRadioOneShotWithEsptool(
        {
          radioId: "tx16s_mk3",
          downloadMainTxBackup: true,
          diagnostics: diag,
          onBackupReady: (name, bytes) => {
            backupName = name;
            backupBytes = bytes;
          },
        },
        () => {}
      );

      expect(backupName).toBe("tx16s_mk3-elrs-tx-4.0.0-backup.bin");
      expect(backupBytes).not.toBeNull();
      expect(backupBytes![0]).toBe(0xe9);
      expect(diag.activeAppAddrHex).toBe("0x150000");
      expect(res.mainTxAction).toBe("flashed");
      expect(res.flashedElrsVersion).toBe("4.1.0");
      expect(res.chipName.toUpperCase()).toContain("ESP32-C3");
      // ESP32-C3 must use hard_reset, NEVER ESP8266 stub soft_reset
      expect(mk3.backpackBootMcu.softResetCount).toBe(0);
      expect(mk3.openedBaudHistory.every((b) => b === 115200)).toBe(true);
      const bpTail = readFlashedBackpackTailJson(mk3.backpackBootMcu.flash, baseBackpackBins.esp32c3.length);
      expect(bpTail?.uid).toEqual(mk3Uid);
    });

    // Jumper T12 MAX: ESP32-S3 Main TX (`0x0000` bootloader + `0x60008098` S3 RTC_WDT reset) + EdgeTX 2.10 SBLP -> ESP8285
    const t12Max = new EmulatedEdgeTxRadio({
      radioId: "jumper_t12_max",
      edgeTxVersion: "2.10",
      mainMcu: "esp32s3",
      backpackMcu: "esp8285",
      initialElrsVersion: "3.4.3",
      initialElrsTargetMarker: "UNIFIED_ESP32S3_2400_TX",
      unifiedDefines: { uid: [0x10, 0x20, 0x30, 0x40, 0x50, 0x60], domain: 0 },
    });

    await withEmulatedRadioEnvironment(t12Max, EMULATED_TARGETS_CATALOG, async () => {
      const diag: RadioFlashDiagnostics = {};
      const res = await flashRadioOneShotWithEsptool({ radioId: "jumper_t12_max", diagnostics: diag }, () => {});
      expect(diag.detectedMainChip?.toUpperCase()).toContain("ESP32-S3");
      expect(res.mainTxAction).toBe("flashed");
      expect(res.flashedElrsVersion).toBe("3.6.4");
      expect(diag.stage2TransitionMethod).toBe("crsf_sblp_115200");
      expect(t12Max.mainBootMcu.writeHistory[0].address).toBe(0x0000);
      expect(t12Max.backpackBootMcu.softResetCount).toBe(1);
      expect(t12Max.openedBaudHistory.every((b) => b === 115200)).toBe(true);
    });
  });

  it("Jumper T15 Issue #10 end-to-end RadioFlasher UI: recovers from locked-115200 EdgeTX 2.10 Stage 2 failure by auto-skipping Stage 1 on Retry Flash after USB replug while preserving UID", async () => {
    const t15Uid = [0x68, 0x9a, 0xbc, 0xde, 0xf0, 0x12];
    const t15 = new EmulatedEdgeTxRadio({
      radioId: "jumper_t15",
      edgeTxVersion: "2.10",
      mainMcu: "esp32_pico_d4",
      backpackMcu: "esp8285",
      initialElrsVersion: "3.5.3",
      initialElrsTargetMarker: "UNIFIED_ESP32_2400_TX",
      spiffsAddr: 0x3d0000,
      unifiedDefines: { uid: t15Uid, domain: 0, "flash-discriminator": 7715 },
      // EdgeTX 2.10 Jumper T15 #10 scenario: Stage 2 in-passthrough SBLP cannot trigger backpack bootloader,
      // requiring Stage 2 native EdgeTX CLI `bootpin` passthrough on retry!
      disableInPassthroughSblp: true,
    });

    await withEmulatedRadioEnvironment(t15, EMULATED_TARGETS_CATALOG, async ({ baseBackpackBins }) => {
      const host = document.createElement("div");
      document.body.appendChild(host);
      try {
        const widget = new RadioFlasher(host, "backpack") as unknown as {
          busy: boolean;
          lastSuccessMsg: string | null;
          lastDiagnostics: RadioFlashDiagnostics | null;
          recoveryPlan: { phase: string; mainTxReadyBadge: boolean } | null;
          runFlashBackpack: () => Promise<void>;
          destroy: () => void;
        };

        // Select Jumper T15 on Step 2 (located on carousel page 2) -> advances to Step 3 -> click Next to Step 4
        host.querySelector<HTMLElement>('[data-rf-radio="jumper_t15"]')!.click();
        host.querySelector<HTMLElement>('[data-rf-action="next"]')!.click();

        // Attempt 1: Stage 1 degrades stub write cleanly back to 115200, flashes Main TX 3.6.4 (+SlapRF bridge),
        // then Stage 2 fails in `backpack_sync` because passthrough is locked at 115200 baud!
        await widget.runFlashBackpack();

        expect(t15.mainTxFlashHasSlaprfBridge()).toBe(true);
        expect(widget.recoveryPlan?.phase).toBe("backpack_sync");
        expect(widget.recoveryPlan?.mainTxReadyBadge).toBe(true);
        expect(host.querySelector("[data-rf-main-tx-ready]")?.textContent).toContain("Main TX updated");
        expect(host.querySelector("[data-rf-tx-summary]")?.textContent).toBe("Ready (auto-skip)");

        // User follows recovery card: unplugs USB, reboots T15, reconnects in USB Serial (VCP), clicks Retry Flash
        t15.unplugAndRebootRadio();
        (navigator as unknown as { serial: { dispatchDisconnect: () => void } }).serial.dispatchDisconnect();
        const baudsBeforeRetry = t15.openedBaudHistory.length;
        const mainWritesBeforeRetry = t15.mainBootMcu.writeHistory.length;

        await widget.runFlashBackpack();

        // Attempt 2 skipped Stage 1 completely, opened fresh EdgeTX CLI directly at 115200,
        // pulsed bootpin 1 -> 0 (`serialpassthrough rfmod 0 115200`), and flashed ESP8285 backpack with preserved UID!
        const retryBauds = t15.openedBaudHistory.slice(baudsBeforeRetry);
        expect(retryBauds).toEqual([115200, 115200]);
        expect(t15.mainBootMcu.writeHistory.length).toBe(mainWritesBeforeRetry);
        expect(widget.recoveryPlan).toBeNull();
        expect(widget.lastSuccessMsg).toContain("flashed");
        expect(t15.bootpinBackpackTriggerCount).toBe(1);
        expect(t15.backpackBootMcu.softResetCount).toBe(1);

        const bpTail = readFlashedBackpackTailJson(t15.backpackBootMcu.flash, baseBackpackBins.esp8285.length);
        expect(bpTail?.uid).toEqual(t15Uid);

        widget.destroy();
      } finally {
        host.remove();
      }
    });
  });

  it("blocks wrong-radio RF mismatches (Jumper T15 selected on Dual-Band T15 DUO hardware) and legacy no-bootpin EdgeTX builds before touching flash", async () => {
    const t15DuoMistakenAsT15 = new EmulatedEdgeTxRadio({
      radioId: "jumper_t15",
      edgeTxVersion: "2.11",
      mainMcu: "esp32_pico_d4",
      backpackMcu: "esp32c3",
      initialElrsVersion: "3.6.0",
      initialElrsTargetMarker: "UNIFIED_ESP32_LR1121_TX",
    });

    await withEmulatedRadioEnvironment(t15DuoMistakenAsT15, EMULATED_TARGETS_CATALOG, async () => {
      let errMsg = "";
      try {
        await flashRadioOneShotWithEsptool({ radioId: "jumper_t15" }, () => {});
      } catch (e) {
        errMsg = e instanceof Error ? e.message : String(e);
      }
      expect(errMsg).toContain("Dual-Band LR1121");
      expect(t15DuoMistakenAsT15.mainBootMcu.writeHistory.length).toBe(0);
      expect(t15DuoMistakenAsT15.backpackBootMcu.writeHistory.length).toBe(0);
    });

    const noBootpinRadio = new EmulatedEdgeTxRadio({
      radioId: "boxer",
      edgeTxVersion: "no_bootpin",
      mainMcu: "esp32_d0wd_v3",
      backpackMcu: "esp8285",
      initialElrsVersion: "3.3.2",
      initialElrsTargetMarker: "UNIFIED_ESP32_2400_TX",
    });

    await withEmulatedRadioEnvironment(noBootpinRadio, EMULATED_TARGETS_CATALOG, async () => {
      let errMsg = "";
      try {
        await flashRadioOneShotWithEsptool({ radioId: "boxer" }, () => {});
      } catch (e) {
        errMsg = e instanceof Error ? e.message : String(e);
      }
      expect(errMsg).toContain("does not expose a bootpin");
      expect(noBootpinRadio.mainBootMcu.writeHistory.length).toBe(0);
    });
  });
});
