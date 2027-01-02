import { md5LowerHex } from "../core/elrs_uid";
import {
  DirectoryHandleLike,
  ELRS_BRIDGE_MARKER_ASCII,
  EdgeTXLuaBundle,
  ElrsTxRadioTarget,
  RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
  RADIO_BACKPACK_ESP8285_IMAGE_NAME,
  SLAPRF_SBLP_CRSF_FRAME,
  StubFlashReadLoaderLike,
  appendBackpackConfigTail,
  buildBackpackWriteFlashOptions,
  buildEdgeTXLuaZip,
  buildRadioFlashBugReportUrl,
  buildRadioFlashRecoveryPlan,
  buildUnifiedElrsTxWriteFlashOptions,
  classifyRadioFlashError,
  clearRadioFlashAttemptMemory,
  computeWeightedStepOverallPercent,
  createStage2RxCapture,
  enterEdgeTxBackpackPassthrough,
  enterEdgeTxMainTxBootloader,
  extractBackpackOtaAppImage,
  extractPreservedElrsOptions,
  filterEdgeTXLuaBundleForScreen,
  filterSupportedBackpackRadios,
  findEsp32UnifiedFirmwareEnd,
  flashRadioOneShotWithEsptool,
  formatStage2RxSample,
  formatUsbPortVidPid,
  getRadioFlashStepDefs,
  getSupportedBackpackRadio,
  hasEdgeTxCliResponse,
  inspectInstalledElrsSignature,
  installEdgeTXLuaToDirectory,
  isUserCancelRadioFlashError,
  loadRadioFlashAttemptMemory,
  parseBridgeMarkerRevision,
  parseEsp32PartitionTable,
  readFlashFastWithFallback,
  rebootEsp32FromStub,
  recordRadioFlashFailure,
  shouldSkipMainTxFlash,
  triggerInPassthroughBackpackBootloader,
  trySwitchStubBaud,
  validateDetectedElrsTargetAgainstRadio,
  wrapEdgeTxSerialPort,
} from "../services/radio_flasher";
import { RadioFlasher } from "../widgets/RadioFlasher";
import { describe, expect, it } from "./harness";

function createMockDir(name: string, initialFiles: string[] = []): DirectoryHandleLike & {
  files: Map<string, string>;
  subdirs: Map<string, ReturnType<typeof createMockDir>>;
  removed: string[];
} {
  const files = new Map<string, string>();
  const subdirs = new Map<string, ReturnType<typeof createMockDir>>();
  const removed: string[] = [];
  for (const f of initialFiles) files.set(f, "old");

  const dir: DirectoryHandleLike & {
    files: Map<string, string>;
    subdirs: Map<string, ReturnType<typeof createMockDir>>;
    removed: string[];
  } = {
    name,
    files,
    subdirs,
    removed,
    async getDirectoryHandle(subName: string, opts?: { create?: boolean }) {
      const existing = subdirs.get(subName);
      if (existing) return existing;
      if (!opts?.create) throw new Error(`Missing dir ${subName}`);
      const created = createMockDir(subName);
      subdirs.set(subName, created);
      return created;
    },
    async getFileHandle(fileName: string, opts?: { create?: boolean }) {
      if (!files.has(fileName) && !opts?.create) throw new Error(`Missing file ${fileName}`);
      return {
        async createWritable() {
          let buf = "";
          return {
            async write(data: string | Uint8Array) {
              buf += typeof data === "string" ? data : new TextDecoder().decode(data);
            },
            async close() {
              files.set(fileName, buf);
            },
          };
        },
      };
    },
    async removeEntry(entryName: string) {
      files.delete(entryName);
      subdirs.delete(entryName);
      removed.push(entryName);
    },
    async *entries() {
      for (const k of files.keys()) {
        yield [k, { kind: "file" as const, name: k }];
      }
      for (const k of subdirs.keys()) {
        yield [k, { kind: "directory" as const, name: k }];
      }
    },
  };
  return dir;
}

describe("services/radio_flasher — SlapRF Link TX Backpack & EdgeTX Lua Flasher", () => {
  it("leaves raw image unchanged when no binding phrase is set", () => {
    const base = new Uint8Array([0xe9, 1, 2, 3, 4]);
    const out = appendBackpackConfigTail(base, {});
    expect(out).toBe(base);
  });

  it("appends 4-byte-aligned 512-byte UnifiedConfiguration JSON tail with UID", () => {
    const base = new Uint8Array([0xe9, 0x01, 0x02, 0x03, 0x04]); // 5 bytes -> aligned to 8
    const out = appendBackpackConfigTail(base, { bindingPhrase: "oneeyefpv" }, 123456);
    expect(out.length).toBe(8 + 512);
    expect(out[5]).toBe(0xff);
    expect(out[6]).toBe(0xff);
    expect(out[7]).toBe(0xff);

    const tail = out.subarray(8);
    const zeroIdx = tail.indexOf(0);
    const json = JSON.parse(new TextDecoder().decode(tail.subarray(0, zeroIdx)));
    expect(json["flash-discriminator"]).toBe(123456);
    expect("wifi-ssid" in json).toBe(false);
    expect(json.uid).toEqual([0x44, 0xf3, 0x81, 0xe2, 0x9b, 0x0d]);
  });

  it("passes Uint8Array data directly to esptool-js 0.7+ writeFlash options", () => {
    const img = new Uint8Array([0xe9, 0x03, 0x02, 0x20]);
    const esp8285Opts = buildBackpackWriteFlashOptions(img, "esp8285");
    expect(esp8285Opts.fileArray.length).toBe(1);
    expect(esp8285Opts.fileArray[0].data instanceof Uint8Array).toBe(true);
    expect(esp8285Opts.fileArray[0].data).toBe(img);
    expect(esp8285Opts.fileArray[0].address).toBe(0x0);
    expect(esp8285Opts.flashMode).toBe("dout");

    const c3Opts = buildBackpackWriteFlashOptions(img, "esp32c3");
    expect(c3Opts.fileArray[0].data instanceof Uint8Array).toBe(true);
    expect(c3Opts.flashMode).toBe("dio");
  });

  it("maps supported EdgeTX radios to ESP8285 vs ESP32-C3 firmware and filters live", () => {
    expect(getSupportedBackpackRadio("tx16s_mk2").imageName).toBe(RADIO_BACKPACK_ESP8285_IMAGE_NAME);
    expect(getSupportedBackpackRadio("tx16s_mk3").imageName).toBe(RADIO_BACKPACK_ESP32C3_IMAGE_NAME);
    expect(getSupportedBackpackRadio("boxer").chip).toBe("esp8285");
    expect(getSupportedBackpackRadio("tx12_mk2").chip).toBe("esp8285");
    expect(getSupportedBackpackRadio("jumper_t15").chip).toBe("esp8285");
    expect(getSupportedBackpackRadio("jumper_t15_duo").chip).toBe("esp32c3");
    expect(getSupportedBackpackRadio("helloradio_v16").chip).toBe("esp8285");
    expect(getSupportedBackpackRadio("helloradio_v15").chip).toBe("esp32c3");

    const jumperMatches = filterSupportedBackpackRadios("jumper duo");
    expect(jumperMatches.length).toBe(3);
    expect(jumperMatches.every((r) => r.vendor === "Jumper" && r.chip === "esp32c3")).toBe(true);

    const mk3Matches = filterSupportedBackpackRadios("tx16s mkiii");
    expect(mk3Matches.length).toBe(1);
    expect(mk3Matches[0].id).toBe("tx16s_mk3");

    expect(filterSupportedBackpackRadios("hdzero").length).toBe(0);

    const fakeMergedC3 = new Uint8Array(0x10010);
    fakeMergedC3[0x10000] = 0xe9;
    expect(extractBackpackOtaAppImage(fakeMergedC3, "esp32c3").length).toBe(0x10);
  });

  it("writes Lua files to SD card and cleans stale .luac and macOS ._* files", async () => {
    const sdRoot = createMockDir("NO NAME");
    const scripts = await sdRoot.getDirectoryHandle("SCRIPTS", { create: true });
    const tools = (await scripts.getDirectoryHandle("TOOLS", { create: true })) as ReturnType<typeof createMockDir>;
    tools.files.set("SlapRF.luac", "stale");
    tools.files.set("._SlapRF.lua", "appledouble");
    tools.files.set("elrsV3.luac", "keep-me");

    const bundle: EdgeTXLuaBundle = {
      version: "1.10",
      files: [
        { path: "SCRIPTS/TOOLS/SlapRF.lua", content: "-- entry" },
        { path: "SCRIPTS/TOOLS/SlapRF/boot_color.lua", content: "-- color" },
      ],
    };

    const res = await installEdgeTXLuaToDirectory(sdRoot, bundle);
    expect(res.filesWritten).toBe(2);
    expect(res.staleRemoved).toBe(2);
    expect(res.targetPath).toBe("NO NAME/SCRIPTS/TOOLS");
    expect(tools.files.get("SlapRF.lua")).toBe("-- entry");
    expect(tools.files.has("SlapRF.luac")).toBe(false);
    expect(tools.files.has("._SlapRF.lua")).toBe(false);
    expect(tools.files.has("elrsV3.luac")).toBe(true);
    const modDir = tools.subdirs.get("SlapRF")!;
    expect(modDir.files.get("boot_color.lua")).toBe("-- color");
    expect(sdRoot.files.has(".metadata_never_index")).toBe(true);
  });

  it("rejects non-EdgeTX folders (such as Downloads) and internal firmware flash volumes (RM TX16S) without writing files", async () => {
    const bundle: EdgeTXLuaBundle = {
      version: "1.10",
      files: [{ path: "SCRIPTS/TOOLS/SlapRF.lua", content: "-- entry" }],
    };

    const downloads = createMockDir("Downloads", ["invoice.pdf", "photo.jpg"]);
    let downloadsErr = "";
    try {
      await installEdgeTXLuaToDirectory(downloads, bundle);
    } catch (err) {
      downloadsErr = err instanceof Error ? err.message : String(err);
    }
    expect(downloadsErr.includes("does not look like an EdgeTX radio SD card")).toBe(true);
    expect(downloads.subdirs.size).toBe(0);
    expect(downloads.files.size).toBe(2);

    const internalFlash = createMockDir("RM TX16S", ["FIRMWARE.BIN"]);
    let flashErr = "";
    try {
      await installEdgeTXLuaToDirectory(internalFlash, bundle);
    } catch (err) {
      flashErr = err instanceof Error ? err.message : String(err);
    }
    expect(flashErr.includes("internal firmware drive, not the SD card")).toBe(true);
    expect(internalFlash.subdirs.size).toBe(0);

    // Freshly formatted EdgeTX SD card with only RADIO/ and MODELS/ (before SCRIPTS exists) is accepted
    const freshSd = createMockDir("EDGETX");
    await freshSd.getDirectoryHandle("RADIO", { create: true });
    await freshSd.getDirectoryHandle("MODELS", { create: true });
    const freshRes = await installEdgeTXLuaToDirectory(freshSd, bundle);
    expect(freshRes.filesWritten).toBe(1);
    expect(freshRes.targetPath).toBe("EDGETX/SCRIPTS/TOOLS");
  });

  it("builds a valid STORE ZIP archive with EOCD signature and non-zero DOS timestamps", () => {
    const bundle: EdgeTXLuaBundle = {
      version: "0.1.1",
      files: [
        { path: "SCRIPTS/TOOLS/SlapRF.lua", content: "return {}" },
        { path: "SCRIPTS/TOOLS/SlapRF/ui_net.lua", content: "return 1" },
      ],
    };
    const zip = buildEdgeTXLuaZip(bundle, new Date(2027, 0, 1, 15, 30, 0));
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(10, true)).not.toBe(0);
    expect(view.getUint16(12, true)).not.toBe(0);
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(zip.length - 12, true)).toBe(2);
  });

  it("separates Color and Monochrome EdgeTX deployments (omitting PNG sprites on Monochrome and removing stale img/)", async () => {
    const fullBundle: EdgeTXLuaBundle = {
      version: "1.19",
      files: [
        { path: "SCRIPTS/TOOLS/SlapRF.lua", content: "-- entry" },
        { path: "SCRIPTS/TOOLS/SlapRF/ldr_color.lua", content: "-- color ldr" },
        { path: "SCRIPTS/TOOLS/SlapRF/boot_color.lua", content: "-- color boot" },
        { path: "SCRIPTS/TOOLS/SlapRF/ui_prim.lua", content: "-- color prim" },
        { path: "SCRIPTS/TOOLS/SlapRF/qr.lua", content: "-- shared qr" },
        { path: "SCRIPTS/TOOLS/SlapRF/mb_boot.lua", content: "-- mono boot" },
        { path: "SCRIPTS/TOOLS/SlapRF/m_sig.lua", content: "-- mono sig" },
        { path: "SCRIPTS/TOOLS/SlapRF/m_spec.lua", content: "-- mono spec" },
        { path: "SCRIPTS/TOOLS/SlapRF/mrd_trk.lua", content: "-- mono track" },
        { path: "SCRIPTS/TOOLS/SlapRF/img/logo.png", content: "iVBORw0KGgo=", encoding: "base64" },
        { path: "SCRIPTS/TOOLS/SlapRF/snd/last_lap.wav", content: "UklGRg==", encoding: "base64" },
      ],
    };

    const monoBundle = filterEdgeTXLuaBundleForScreen(fullBundle, "mono");
    const monoPaths = monoBundle.files.map((f) => f.path);
    expect(monoPaths).toEqual([
      "SCRIPTS/TOOLS/SlapRF.lua",
      "SCRIPTS/TOOLS/SlapRF/qr.lua",
      "SCRIPTS/TOOLS/SlapRF/mb_boot.lua",
      "SCRIPTS/TOOLS/SlapRF/m_sig.lua",
      "SCRIPTS/TOOLS/SlapRF/m_spec.lua",
      "SCRIPTS/TOOLS/SlapRF/mrd_trk.lua",
      "SCRIPTS/TOOLS/SlapRF/snd/last_lap.wav",
    ]);

    const colorBundle = filterEdgeTXLuaBundleForScreen(fullBundle, "color");
    const colorPaths = colorBundle.files.map((f) => f.path);
    expect(colorPaths).toEqual([
      "SCRIPTS/TOOLS/SlapRF.lua",
      "SCRIPTS/TOOLS/SlapRF/ldr_color.lua",
      "SCRIPTS/TOOLS/SlapRF/boot_color.lua",
      "SCRIPTS/TOOLS/SlapRF/ui_prim.lua",
      "SCRIPTS/TOOLS/SlapRF/qr.lua",
      "SCRIPTS/TOOLS/SlapRF/img/logo.png",
      "SCRIPTS/TOOLS/SlapRF/snd/last_lap.wav",
    ]);

    // Installing with screen="mono" onto an SD card that previously had SlapRF/img/ removes img/ & Color scripts
    const sdRoot = createMockDir("NO NAME");
    const scripts = await sdRoot.getDirectoryHandle("SCRIPTS", { create: true });
    const tools = (await scripts.getDirectoryHandle("TOOLS", { create: true })) as ReturnType<typeof createMockDir>;
    const slaprfDir = (await tools.getDirectoryHandle("SlapRF", { create: true })) as ReturnType<typeof createMockDir>;
    slaprfDir.files.set("boot_color.lua", "old-color");
    await slaprfDir.getDirectoryHandle("img", { create: true });

    const res = await installEdgeTXLuaToDirectory(sdRoot, fullBundle, undefined, "mono");
    expect(res.filesWritten).toBe(7);
    expect(slaprfDir.subdirs.has("img")).toBe(false);
    expect(slaprfDir.files.has("boot_color.lua")).toBe(false);
    expect(slaprfDir.files.has("mb_boot.lua")).toBe(true);
    expect(slaprfDir.files.has("m_sig.lua")).toBe(true);
    expect(slaprfDir.files.has("m_spec.lua")).toBe(true);
    expect(getSupportedBackpackRadio("boxer").screen).toBe("mono");
    expect(getSupportedBackpackRadio("tx16s_mk2").screen).toBe("color");
  });

  it("skips rewriting byte-identical files (delta sync), overwrites changed files, and never deletes active target .lua modules", async () => {
    let writeCalls = 0;
    function createDeltaDir(name: string): DirectoryHandleLike & {
      files: Map<string, Uint8Array>;
      subdirs: Map<string, ReturnType<typeof createDeltaDir>>;
      removed: string[];
    } {
      const files = new Map<string, Uint8Array>();
      const subdirs = new Map<string, ReturnType<typeof createDeltaDir>>();
      const removed: string[] = [];
      const enc = new TextEncoder();

      const makeHandle = (fileName: string) => ({
        kind: "file" as const,
        name: fileName,
        async getFile() {
          const cur = files.get(fileName);
          if (!cur) throw new Error(`Missing ${fileName}`);
          return {
            size: cur.byteLength,
            async arrayBuffer() {
              return cur.buffer.slice(cur.byteOffset, cur.byteOffset + cur.byteLength) as ArrayBuffer;
            },
          };
        },
        async createWritable() {
          writeCalls++;
          const chunks: Uint8Array[] = [];
          return {
            async write(data: string | Uint8Array) {
              chunks.push(typeof data === "string" ? enc.encode(data) : new Uint8Array(data));
            },
            async close() {
              const total = chunks.reduce((s, c) => s + c.byteLength, 0);
              const merged = new Uint8Array(total);
              let off = 0;
              for (const c of chunks) {
                merged.set(c, off);
                off += c.byteLength;
              }
              files.set(fileName, merged);
            },
          };
        },
      });

      return {
        name,
        files,
        subdirs,
        removed,
        async getDirectoryHandle(subName: string, opts?: { create?: boolean }) {
          const ex = subdirs.get(subName);
          if (ex) return ex;
          if (!opts?.create) throw new Error(`Missing dir ${subName}`);
          const cr = createDeltaDir(subName);
          subdirs.set(subName, cr);
          return cr;
        },
        async getFileHandle(fileName: string, opts?: { create?: boolean }) {
          if (!files.has(fileName) && !opts?.create) throw new Error(`Missing file ${fileName}`);
          return makeHandle(fileName);
        },
        async removeEntry(entryName: string) {
          files.delete(entryName);
          subdirs.delete(entryName);
          removed.push(entryName);
        },
        async *entries() {
          for (const k of files.keys()) {
            yield [k, makeHandle(k) as unknown as { kind: "file"; name: string }];
          }
          for (const k of subdirs.keys()) {
            yield [k, { kind: "directory" as const, name: k }];
          }
        },
      };
    }

    const sdRoot = createDeltaDir("NO NAME");
    await sdRoot.getDirectoryHandle("RADIO", { create: true });
    await sdRoot.getDirectoryHandle("MODELS", { create: true });

    const bundleV1: EdgeTXLuaBundle = {
      version: "1.19",
      files: [
        { path: "SCRIPTS/TOOLS/SlapRF.lua", content: "-- v1 entry" },
        { path: "SCRIPTS/TOOLS/SlapRF/mrd_rssi.lua", content: "-- v1 rssi" },
        { path: "SCRIPTS/TOOLS/SlapRF/mrd_sch.lua", content: "-- v1 sch" },
        { path: "SCRIPTS/TOOLS/SlapRF/snd/last_lap.wav", content: "UklGRg==", encoding: "base64" },
      ],
    };

    // 1. Fresh install writes 4 target files + .metadata_never_index (5 total writes)
    const first = await installEdgeTXLuaToDirectory(sdRoot, bundleV1, undefined, "mono");
    expect(first.filesWritten).toBe(4);
    expect(first.filesUpdated).toBe(4);
    expect(first.filesUnchanged).toBe(0);
    expect(writeCalls).toBe(5);

    // Simulate EdgeTX creating a .luac cache file on the radio
    const tools = sdRoot.subdirs.get("SCRIPTS")!.subdirs.get("TOOLS")!;
    const slaprf = tools.subdirs.get("SlapRF")!;
    slaprf.files.set("mrd_rssi.luac", new Uint8Array([0x1b, 0x4c, 0x75, 0x61]));

    // 2. Second install where only mrd_rssi.lua changed:
    //    - clears mrd_rssi.luac (1 removal; active .lua files are NOT removed!)
    //    - skips .metadata_never_index + 3 unchanged files (0 writes for them!)
    //    - writes ONLY mrd_rssi.lua (1 write call!)
    writeCalls = 0;
    const bundleV2: EdgeTXLuaBundle = {
      version: "1.19",
      files: [
        { path: "SCRIPTS/TOOLS/SlapRF.lua", content: "-- v1 entry" },
        { path: "SCRIPTS/TOOLS/SlapRF/mrd_rssi.lua", content: "-- v2 rssi updated!" },
        { path: "SCRIPTS/TOOLS/SlapRF/mrd_sch.lua", content: "-- v1 sch" },
        { path: "SCRIPTS/TOOLS/SlapRF/snd/last_lap.wav", content: "UklGRg==", encoding: "base64" },
      ],
    };
    const second = await installEdgeTXLuaToDirectory(sdRoot, bundleV2, undefined, "mono");
    expect(second.filesWritten).toBe(4);
    expect(second.filesUpdated).toBe(1);
    expect(second.filesUnchanged).toBe(3);
    expect(second.staleRemoved).toBe(1);
    expect(writeCalls).toBe(1);
    expect(slaprf.removed).toEqual(["mrd_rssi.luac"]);
    expect(new TextDecoder().decode(slaprf.files.get("mrd_rssi.lua")!)).toBe("-- v2 rssi updated!");
  });

  it("omits manual binding phrase entry in the USB wizard and exposes optional Main TX backup", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const widget = new RadioFlasher(host, "backpack");
      host.querySelector<HTMLElement>('[data-rf-radio="boxer"]')!.click();

      // Zero password or manual binding phrase inputs — binding phrase is preserved automatically
      expect(host.querySelectorAll('input[type="password"]').length).toBe(0);
      expect(host.querySelector('[data-rf-field="phrase"]')).toBeNull();

      const optionInputs = Array.from(host.querySelectorAll<HTMLInputElement>(".rf-flash-options input[type='checkbox']"));
      expect(optionInputs.map((el) => el.dataset.rfField)).toEqual(["save-backup", "force-main-tx"]);

      const backupCb = host.querySelector<HTMLInputElement>('[data-rf-field="save-backup"]')!;
      expect(backupCb).not.toBeNull();
      expect(backupCb.checked).toBe(false);
      backupCb.click();
      expect(backupCb.checked).toBe(true);

      const forceStep3Cb = host.querySelector<HTMLInputElement>('[data-rf-field="force-main-tx"]')!;
      expect(forceStep3Cb).not.toBeNull();
      expect(forceStep3Cb.checked).toBe(false);

      host.querySelector<HTMLButtonElement>('[data-rf-action="next"]')!.click();
      expect(host.textContent).toContain("RadioMaster Boxer");
      expect(host.textContent).toContain("Preserved automatically");
      expect(host.textContent).toContain("Auto-detect 3.x / 4.x");

      host.querySelector<HTMLButtonElement>('[data-rf-action="back"]')!.click();
      host.querySelector<HTMLInputElement>('[data-rf-field="force-main-tx"]')!.click();
      host.querySelector<HTMLButtonElement>('[data-rf-action="next"]')!.click();
      expect(host.textContent).toContain("Force re-flash (3.x / 4.x)");

      expect(shouldSkipMainTxFlash({ hasBridgeMarker: true })).toBe(true);
      expect(shouldSkipMainTxFlash({ hasBridgeMarker: true }, { forceFlashMainTx: false })).toBe(true);
      expect(shouldSkipMainTxFlash({ hasBridgeMarker: true }, { forceFlashMainTx: true })).toBe(false);
      expect(shouldSkipMainTxFlash({ hasBridgeMarker: false }, { forceFlashMainTx: false })).toBe(false);

      // Automatic upgrade when SlapRF bumps Main TX bridge sub-version (V1 -> V2 -> V10) even without forceFlashMainTx
      expect(parseBridgeMarkerRevision("SLAPRF_CRSF_0XCE_V1")).toBe(1);
      expect(parseBridgeMarkerRevision("SLAPRF_CRSF_0XCE_V10")).toBe(10);
      expect(
        shouldSkipMainTxFlash(
          {
            hasBridgeMarker: true,
            bridgeMarker: "SLAPRF_CRSF_0XCE_V1",
            bridgeRevision: 1,
            major: "4",
            version: "4.1.0",
          },
          { forceFlashMainTx: false },
          { marker: "SLAPRF_CRSF_0XCE_V1", releases: { "3": "3.6.4", "4": "4.1.0" } }
        )
      ).toBe(true);
      expect(
        shouldSkipMainTxFlash(
          {
            hasBridgeMarker: true,
            bridgeMarker: "SLAPRF_CRSF_0XCE_V1",
            bridgeRevision: 1,
            major: "4",
            version: "4.1.0",
          },
          { forceFlashMainTx: false },
          { marker: "SLAPRF_CRSF_0XCE_V2", releases: { "3": "3.6.4", "4": "4.1.0" } }
        )
      ).toBe(false);
      // Automatic upgrade when upstream ExpressLRS release advances within the same major track (4.1.0 -> 4.1.1)
      expect(
        shouldSkipMainTxFlash(
          {
            hasBridgeMarker: true,
            bridgeMarker: "SLAPRF_CRSF_0XCE_V1",
            bridgeRevision: 1,
            major: "4",
            version: "4.1.0",
          },
          { forceFlashMainTx: false },
          { marker: "SLAPRF_CRSF_0XCE_V1", releases: { "3": "3.6.4", "4": "4.1.1" } }
        )
      ).toBe(false);
      // Automatic upgrade when existing V1 Main TX flash still has legacy 460800 passthrough_baud instead of 115200
      expect(
        shouldSkipMainTxFlash(
          {
            hasBridgeMarker: true,
            bridgeMarker: "SLAPRF_CRSF_0XCE_V1",
            bridgeRevision: 1,
            major: "3",
            version: "3.6.4",
          },
          { forceFlashMainTx: false },
          { marker: "SLAPRF_CRSF_0XCE_V1", releases: { "3": "3.6.4", "4": "4.1.0" } },
          { installedPassthroughBaud: 460800, expectedPassthroughBaud: 115200 }
        )
      ).toBe(false);
      expect(
        shouldSkipMainTxFlash(
          {
            hasBridgeMarker: true,
            bridgeMarker: "SLAPRF_CRSF_0XCE_V1",
            bridgeRevision: 1,
            major: "3",
            version: "3.6.4",
          },
          { forceFlashMainTx: false },
          { marker: "SLAPRF_CRSF_0XCE_V1", releases: { "3": "3.6.4", "4": "4.1.0" } },
          { installedPassthroughBaud: 115200, expectedPassthroughBaud: 115200 }
        )
      ).toBe(true);
      widget.destroy();
    } finally {
      host.remove();
    }
  });

  it("drives EdgeTX CLI passthrough with DTR/break recovery, proper command order, and CLI error detection", async () => {
    const createMockPort = (cliReplies: string[]) => {
      const writes: string[] = [];
      const signals: Array<{ dataTerminalReady?: boolean; requestToSend?: boolean; break?: boolean }> = [];
      let closed = false;
      let replyIdx = 0;
      const enc = new TextEncoder();
      const dec = new TextDecoder();
      const readable = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (replyIdx < cliReplies.length) {
            controller.enqueue(enc.encode(cliReplies[replyIdx++]));
          } else {
            controller.close();
          }
        },
      });
      const writable = new WritableStream<Uint8Array>({
        write(chunk) {
          writes.push(dec.decode(chunk));
        },
      });
      const port = {
        getInfo: () => ({ usbVendorId: 0x0483, usbProductId: 0x5740 }),
        async open() {},
        async close() {
          closed = true;
        },
        async setSignals(sig: { dataTerminalReady?: boolean; requestToSend?: boolean; break?: boolean }) {
          signals.push(sig);
        },
        readable,
        writable,
      };
      return { port, writes, signals, isClosed: () => closed };
    };

    const okMock = createMockPort([
      "> set: pulses 0\r\n> set: rfmod 0 power off\r\n> set: rfmod 0 power on\r\n> set: bootcmd set\r\n> set: bootcmd reset\r\n> ",
    ]);
    const okRes = await enterEdgeTxBackpackPassthrough(okMock.port, undefined, async () => {});
    expect(okRes.cliResponded).toBe(true);
    expect(okMock.isClosed()).toBe(true);
    expect(okMock.signals[0]).toEqual({ dataTerminalReady: true, requestToSend: false });
    expect(okMock.signals[1]).toEqual({ break: true });
    expect(okMock.signals[2]).toEqual({ break: false });
    expect(okMock.writes).toEqual([
      "\n",
      "set pulses 0\n",
      "set rfmod 0 power off\n",
      "set rfmod 0 power on\n",
      "set rfmod 0 bootpin 1\n",
      "set rfmod 0 bootpin 0\n",
      "serialpassthrough rfmod 0 115200\n",
    ]);

    const silentMock = createMockPort([]);
    const silentRes = await enterEdgeTxBackpackPassthrough(silentMock.port, 115200, async () => {}, true);
    expect(silentRes.cliResponded).toBe(false);
    // When stopIfSilent=true (EdgeTX 2.8–2.10 still in passthrough), must halt after initial "\n" probe without blasting CLI ASCII into ESP32 UART
    expect(silentMock.writes).toEqual(["\n"]);

    const noBootMock = createMockPort(["set: invalid module or has no bootcmd pin\r\n> "]);
    let bootErr = "";
    try {
      await enterEdgeTxBackpackPassthrough(noBootMock.port, 460800, async () => {});
    } catch (e) {
      bootErr = e instanceof Error ? e.message : String(e);
    }
    expect(bootErr).toContain("does not expose a bootpin");

    // Main TX bootloader defaults to 115200 (ESP_ROM_BAUD) and holds bootpin 1 BEFORE powering on rfmod 0
    const mainMock = createMockPort(["> set: bootcmd set\r\n> set: rfmod 0 power on\r\n> "]);
    const mainRes = await enterEdgeTxMainTxBootloader(mainMock.port, undefined, async () => {});
    expect(mainRes.cliResponded).toBe(true);
    expect(mainMock.writes).toEqual([
      "\n",
      "set pulses 0\n",
      "set rfmod 0 power off\n",
      "set rfmod 0 bootpin 1\n",
      "set rfmod 0 power on\n",
      "set rfmod 0 bootpin 0\n",
      "serialpassthrough rfmod 0 115200\n",
    ]);

    // wrapEdgeTxSerialPort enforces 16KB bufferSize and DTR=true on every open() AND preserves WebIDL `this === rawPort` brand checks
    const openedOpts: Array<Record<string, unknown>> = [];
    const wrapSignals: Array<Record<string, unknown>> = [];
    const rawBrandPort = {
      get readable() {
        if (this !== rawBrandPort) throw new TypeError("Illegal invocation");
        return null;
      },
      get writable() {
        if (this !== rawBrandPort) throw new TypeError("Illegal invocation");
        return null;
      },
      getInfo() {
        if (this !== rawBrandPort) throw new TypeError("Illegal invocation");
        return { usbVendorId: 0x0483, usbProductId: 0x5740 };
      },
      async open(opts: { baudRate: number }) {
        if (this !== rawBrandPort) throw new TypeError("Illegal invocation");
        openedOpts.push(opts as Record<string, unknown>);
      },
      async close() {
        if (this !== rawBrandPort) throw new TypeError("Illegal invocation");
      },
      async setSignals(sig: Record<string, unknown>) {
        if (this !== rawBrandPort) throw new TypeError("Illegal invocation");
        wrapSignals.push(sig);
      },
    };
    const wrapped = wrapEdgeTxSerialPort(rawBrandPort) as typeof rawBrandPort;
    await wrapped.open({ baudRate: 115200 });
    expect(wrapped.readable).toBeNull();
    expect(wrapped.writable).toBeNull();
    expect(wrapped.getInfo()).toEqual({ usbVendorId: 0x0483, usbProductId: 0x5740 });
    await wrapped.setSignals({ break: true });
    await wrapped.close();
    expect(openedOpts[0]).toEqual({ baudRate: 115200, bufferSize: 16384 });
    expect(wrapSignals[0]).toEqual({ dataTerminalReady: true, requestToSend: false });
    expect(wrapSignals[1]).toEqual({ break: true });

    // rebootEsp32FromStub programs RTC WDT stage 0 = RESET_RTC (4) so GPIO0 strapping is re-sampled on both ESP32 & ESP32-S3
    const regWrites: Array<[number, number]> = [];
    await rebootEsp32FromStub(
      {
        async writeReg(addr, val) {
          regWrites.push([addr, val]);
        },
      },
      false,
      async () => {}
    );
    await rebootEsp32FromStub(
      {
        async writeReg(addr, val) {
          regWrites.push([addr, val]);
        },
      },
      true,
      async () => {}
    );
    expect(regWrites).toEqual([
      [0x3ff480a4, 0x50d83aa1],
      [0x3ff48090, 2000],
      [0x3ff4808c, 0xc001fb00],
      [0x600080b0, 0x50d83aa1],
      [0x6000809c, 2000],
      [0x60008098, 0xc007ed14],
    ]);

    // Default triggerInPassthroughBackpackBootloader stays at 115200 baud continuously (zero baud changes):
    // waits >=1.2s, sends 64x 0x55 autobaud preamble, waits 310ms, sends SBLP, and drains on the same 115200 port.
    const sblpBauds: number[] = [];
    const sblpChunks: Uint8Array[] = [];
    await triggerInPassthroughBackpackBootloader(
      {
        async open(opts) {
          sblpBauds.push(opts.baudRate);
        },
        async close() {},
        async setSignals() {},
        readable: null,
        writable: new WritableStream<Uint8Array>({
          write(chunk) {
            sblpChunks.push(new Uint8Array(chunk));
          },
        }),
      },
      async () => {}
    );
    expect(sblpBauds).toEqual([115200]);
    expect(sblpChunks.length).toBe(2);
    expect(sblpChunks[0].length).toBe(64);
    expect(sblpChunks[0][0]).toBe(0x55);
    expect(Array.from(sblpChunks[1])).toEqual(Array.from(SLAPRF_SBLP_CRSF_FRAME));
    expect(SLAPRF_SBLP_CRSF_FRAME[9]).toBe(0xad);

    // Regression (TX16S MkII EdgeTX 2.8–2.10): ESP32 115200-baud ROM boot banner forwarded through
    // still-active serialpassthrough must NOT masquerade as an EdgeTX CLI prompt, must abort after "\n",
    // and must return cliResponded=false so Stage 2 executes triggerInPassthroughBackpackBootloader.
    expect(hasEdgeTxCliResponse("\xf8\x00ets Jul 29 2019 12:21:46\r\nrst:0x10 (RTCWDT_RTC_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\r\n")).toBe(
      false
    );
    expect(hasEdgeTxCliResponse("\r\n> ")).toBe(true);
    expect(hasEdgeTxCliResponse("set: rfmod 0 power on\r\n")).toBe(true);

    const romBannerWrites: string[] = [];
    const romBannerBytes = new TextEncoder().encode(
      "\xf8ets Jul 29 2019 12:21:46\r\nrst:0x10 (RTCWDT_RTC_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)\r\nconfigsip: 0, SPIWP:0xee\r\n"
    );
    let romBannerDelivered = false;
    const romBannerPort = {
      async open() {},
      async close() {},
      async setSignals() {},
      readable: new ReadableStream<Uint8Array>({
        pull(controller) {
          if (!romBannerDelivered) {
            romBannerDelivered = true;
            controller.enqueue(romBannerBytes);
          }
        },
      }),
      writable: new WritableStream<Uint8Array>({
        write(chunk) {
          romBannerWrites.push(new TextDecoder().decode(chunk));
        },
      }),
    };
    const stage2Probe = await enterEdgeTxBackpackPassthrough(romBannerPort, 115200, async () => {}, true);
    expect(stage2Probe.cliResponded).toBe(false);
    expect(romBannerWrites).toEqual(["\n"]);

    // 115200 autobaud waits >=1100ms (4+ CRSFHandset::UARTwdt() ticks), trains ESP32 UART_AUTOBAUD_REG(0)
    // with >=64 bytes of 0x55 (>300 edges), waits 310ms, sends SBLP, drains on the same 115200 port,
    // and captures sanitized Stage 2 RX sample bytes for diagnostics.
    const autoBauds: number[] = [];
    const autoChunks: Uint8Array[] = [];
    const autoWaits: number[] = [];
    const rxCap = createStage2RxCapture();
    let rxDelivered = false;
    await triggerInPassthroughBackpackBootloader(
      {
        async open(opts) {
          autoBauds.push(opts.baudRate);
        },
        async close() {},
        async setSignals() {},
        readable: new ReadableStream<Uint8Array>({
          pull(controller) {
            if (!rxDelivered) {
              rxDelivered = true;
              controller.enqueue(new Uint8Array([0x00, 0x72, 0x6c, 0x00]));
            }
          },
        }),
        writable: new WritableStream<Uint8Array>({
          write(chunk) {
            autoChunks.push(new Uint8Array(chunk));
          },
        }),
      },
      async (ms) => {
        autoWaits.push(ms);
      },
      true,
      rxCap
    );
    expect(autoBauds).toEqual([115200]);
    expect(autoChunks.length).toBe(2);
    expect(autoChunks[0].length).toBe(64);
    expect(autoChunks[0][0]).toBe(0x55);
    expect(Array.from(autoChunks[1])).toEqual(Array.from(SLAPRF_SBLP_CRSF_FRAME));
    expect(autoWaits[0]).toBeGreaterThanOrEqual(1000);
    expect(autoWaits.some((ms) => ms >= 300)).toBe(true);
    expect(formatStage2RxSample(rxCap)).toBe('4 B [00 72 6c 00] ".rl."');
  });

  it("auto-detects ELRS 3.x vs 4.x, bridge marker, active OTA slot, and wrong-radio hardware mismatches", () => {
    // 1. Partition table with ota_0 (0x10000), ota_1 (0x150000), spiffs (0x290000), and otadata selecting ota_1 (seq=2)
    const part = new Uint8Array(96);
    const writeEntry = (idx: number, type: number, sub: number, off: number, sz: number) => {
      const p = idx * 32;
      part[p] = 0xaa;
      part[p + 1] = 0x50;
      part[p + 2] = type;
      part[p + 3] = sub;
      new DataView(part.buffer).setUint32(p + 4, off, true);
      new DataView(part.buffer).setUint32(p + 8, sz, true);
    };
    writeEntry(0, 0x00, 0x10, 0x10000, 0x140000);
    writeEntry(1, 0x00, 0x11, 0x150000, 0x140000);
    writeEntry(2, 0x01, 0x82, 0x290000, 0x170000);
    const otadata = new Uint8Array(0x2000).fill(0xff);
    new DataView(otadata.buffer).setUint32(0, 1, true);
    new DataView(otadata.buffer).setUint32(24, 2, true);
    new DataView(otadata.buffer).setUint32(0x1000, 2, true);
    new DataView(otadata.buffer).setUint32(0x1000 + 24, 2, true);

    const layout = parseEsp32PartitionTable(part, otadata);
    expect(layout.activeAppAddr).toBe(0x150000);
    expect(layout.spiffsAddr).toBe(0x290000);

    // 2. Signature detection for stock 3.3.2 vs bridged 4.1.0
    const enc = new TextEncoder();
    const makeFakeApp = (ver: string, target: string, withBridge: boolean | string) => {
      const buf = new Uint8Array(512);
      buf[0] = 0xe9;
      buf[1] = 1;
      new DataView(buf.buffer).setUint32(28, 384, true); // 1 segment of 384 B -> pos=416 -> fwEnd = ((416+16)&~15)+32 = 464
      let c = 128;
      buf.set(enc.encode(`${ver}\0abc123\0`), c);
      c += ver.length + 8;
      buf.set([0xbe, 0xef, 0xca, 0xfe], c);
      c += 4;
      buf.set(enc.encode(`${target}\0`), c);
      c += target.length + 1;
      if (withBridge) {
        const markerStr = typeof withBridge === "string" ? withBridge : ELRS_BRIDGE_MARKER_ASCII;
        buf.set([0xbe, 0xef, 0x53, 0x52], c);
        buf.set(enc.encode(`${markerStr}\0`), c + 4);
      }
      return buf;
    };

    const stock3 = makeFakeApp("3.3.2", "UNIFIED_ESP32_2400_TX", false);
    expect(findEsp32UnifiedFirmwareEnd(stock3)).toBe(464);
    const sig3 = inspectInstalledElrsSignature(stock3);
    expect(sig3.major).toBe("3");
    expect(sig3.version).toBe("3.3.2");
    expect(sig3.targetName).toBe("UNIFIED_ESP32_2400_TX");
    expect(sig3.hasBridgeMarker).toBe(false);
    expect(sig3.bridgeMarker).toBeNull();
    expect(sig3.bridgeRevision).toBeNull();

    const bridged4 = makeFakeApp("4.1.0", "UNIFIED_ESP32_LR1121_TX", true);
    const sig4 = inspectInstalledElrsSignature(bridged4);
    expect(sig4.major).toBe("4");
    expect(sig4.version).toBe("4.1.0");
    expect(sig4.targetName).toBe("UNIFIED_ESP32_LR1121_TX");
    expect(sig4.hasBridgeMarker).toBe(true);
    expect(sig4.bridgeMarker).toBe("SLAPRF_CRSF_0XCE_V1");
    expect(sig4.bridgeRevision).toBe(1);

    // Ensure multi-digit sub-versions (e.g. V10) parse cleanly and are not truncated to V1
    const bridgedV10 = makeFakeApp("4.1.0", "UNIFIED_ESP32_LR1121_TX", "SLAPRF_CRSF_0XCE_V10");
    const sigV10 = inspectInstalledElrsSignature(bridgedV10);
    expect(sigV10.bridgeMarker).toBe("SLAPRF_CRSF_0XCE_V10");
    expect(sigV10.bridgeRevision).toBe(10);

    const boxerTarget: ElrsTxRadioTarget = {
      firmware: "Unified_ESP32_2400_TX",
      slug: "esp32-2400",
      platform: "esp32",
      productName: "RadioMaster Boxer Internal 2.4GHz TX",
      luaName: "RM Boxer",
      minVersion: "3.2.0",
      layout: { serial_rx: 3, serial_tx: 1, use_backpack: true },
      priorTargetName: "RADIOMASTER_BOXER_2400_TX",
    };
    validateDetectedElrsTargetAgainstRadio("UNIFIED_ESP32_2400_TX", "RadioMaster Boxer", boxerTarget);

    let mismatchErr = "";
    try {
      validateDetectedElrsTargetAgainstRadio("UNIFIED_ESP32_LR1121_TX", "RadioMaster Boxer", boxerTarget);
    } catch (e) {
      mismatchErr = e instanceof Error ? e.message : String(e);
    }
    expect(mismatchErr).toContain("Dual-Band LR1121");
  });

  it("preserves binding phrase / UID across SPIFFS Web-UI overrides, Unified tails, legacy 3.0 structs, and eFuse MAC, and skips 0x9000 NVS when writing", () => {
    const enc = new TextEncoder();

    // Case A + B: Unified tail + matching SPIFFS /options.json Web-UI override
    const tail = new Uint8Array(2704);
    tail.set(enc.encode(JSON.stringify({ uid: [10, 20, 30, 40, 50, 60], domain: 0, "flash-discriminator": 777 })), 144);
    const spiffs = enc.encode(
      '\xff\xff{"uid":[0x44,243,129,226,155,13],"domain":1,"customised":true,"flash-discriminator":777}\x00'.replace(
        "0x44",
        "68"
      )
    );
    const presSpiffs = extractPreservedElrsOptions({ unifiedTailBytes: tail, spiffsHeadBytes: spiffs });
    expect(presSpiffs.source).toBe("spiffs");
    expect(presSpiffs.hasExplicitUid).toBe(true);
    expect(presSpiffs.uidHex).toBe("44F381E29B0D");
    expect(presSpiffs.definesObj.domain).toBe(1);
    expect(presSpiffs.definesObj["flash-discriminator"]).toBe(777);

    // Case C: Legacy 3.0 flashedOptions struct
    const legacy = new Uint8Array(64);
    legacy.set([0xbe, 0xef, 0xba, 0xbe, 0xca, 0xfe, 0xf0, 0x0d], 8);
    legacy[18] = 2; // domain
    legacy[19] = 1; // hasUID
    legacy.set([0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc], 20);
    const presLegacy = extractPreservedElrsOptions({ appHeadBytes: legacy });
    expect(presLegacy.source).toBe("legacy_struct");
    expect(presLegacy.uidHex).toBe("123456789ABC");
    expect(presLegacy.definesObj.domain).toBe(2);

    // Case D: No binding phrase (traditional bind button -> ESP32 eFuse MAC seeds backpack while Main TX keeps uid omitted)
    const presMac = extractPreservedElrsOptions({ efuseMacBytes: [0x24, 0x6f, 0x28, 0xaa, 0xbb, 0xcc] });
    expect(presMac.hasExplicitUid).toBe(false);
    expect("uid" in presMac.definesObj).toBe(false);
    expect(presMac.uidHex).toBe("246F28AABBCC");

    const bpWithMac = appendBackpackConfigTail(new Uint8Array([0xe9, 1, 2, 3]), {
      uidBytes: presMac.effectiveUidBytes!,
    });
    expect(bpWithMac.length).toBe(4 + 512);

    // Sparse Unified TX flash segments must NEVER touch 0x9000..0xDFFF (NVS)
    const bundle = new Uint8Array(0x10000 + 512).fill(0xff);
    bundle.fill(0xaa, 0x1000, 0x3400); // bootloader
    bundle.fill(0xbb, 0x8000, 0x8c00); // partitions (< 0x9000!)
    bundle.fill(0xcc, 0xe000, 0x10000); // boot_app0
    bundle[0x10000] = 0xe9;
    bundle[0x10001] = 1;
    new DataView(bundle.buffer).setUint32(0x10000 + 28, 384, true);

    const boxerTarget: ElrsTxRadioTarget = {
      firmware: "Unified_ESP32_2400_TX",
      slug: "esp32-2400",
      platform: "esp32",
      productName: "RadioMaster Boxer Internal 2.4GHz TX",
      luaName: "RM Boxer",
      minVersion: "3.2.0",
      layout: { serial_rx: 3, serial_tx: 1, use_backpack: true },
      priorTargetName: "RADIOMASTER_BOXER_2400_TX",
    };
    const flashOpts = buildUnifiedElrsTxWriteFlashOptions(bundle, boxerTarget, presSpiffs.definesObj);
    expect(flashOpts.eraseAll).toBe(false);
    expect(flashOpts.fileArray.length).toBe(4);
      for (const seg of flashOpts.fileArray) {
      const segStart = seg.address;
      const segEnd = seg.address + (seg.data as Uint8Array).length;
      const overlapsNvs = segStart < 0xe000 && segEnd > 0x9000;
      expect(overlapsNvs).toBe(false);
    }
  });

  it("remembers flash attempts across retries/reloads and escalates smart recovery steps (replug, reboot, Wi-Fi OTA, wrong radio)", () => {
    const storeData = new Map<string, string>();
    const memStore = {
      getItem: (k: string) => storeData.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeData.set(k, v);
      },
      removeItem: (k: string) => {
        storeData.delete(k);
      },
    };
    const tx16 = getSupportedBackpackRadio("tx16s_mk2");

    // Port-picker cancel is never counted as a failure
    const abortErr = new Error("Failed to execute 'requestPort' on 'Serial': No port selected by the user.");
    abortErr.name = "NotFoundError";
    expect(isUserCancelRadioFlashError(abortErr)).toBe(true);

    // Attempt 1 on backpack_sync: advises unplug + radio reboot, reassures Main TX is already updated
    const cls1 = classifyRadioFlashError(
      new Error("EdgeTX passthrough started, but the ESP8285 TX Backpack bootloader did not sync cleanly at 460800 baud (Failed to connect)."),
      { mainTxReady: true }
    );
    expect(cls1.phase).toBe("backpack_sync");
    const mem1 = recordRadioFlashFailure("tx16s_mk2", cls1.phase, true, memStore, 1000);
    expect(mem1.consecutiveFailures).toBe(1);
    expect(mem1.mainTxReady).toBe(true);
    const plan1 = buildRadioFlashRecoveryPlan({
      radio: tx16,
      memory: mem1,
      phase: cls1.phase,
      rawMessage: cls1.rawMessage,
    });
    expect(plan1.attemptNumber).toBe(1);
    expect(plan1.mainTxReadyBadge).toBe(true);
    expect(plan1.needsUsbReplug).toBe(true);
    expect(plan1.needsRadioReboot).toBe(true);
    expect(plan1.recommendWifiOta).toBe(false);
    expect(plan1.recommendBugReport).toBe(false);
    expect(plan1.steps.join(" ")).toContain("top USB-C data port");

    // Attempt 2 WITHOUT unplugging USB: immediately flags that USB stayed plugged in
    const mem2 = recordRadioFlashFailure("tx16s_mk2", "cli_no_response", false, memStore, 5000);
    expect(mem2.consecutiveFailures).toBe(2);
    // Persisted mainTxReady from Attempt 1 survives even when Attempt 2 fails at CLI!
    expect(mem2.mainTxReady).toBe(true);
    const noReplugPlan = buildRadioFlashRecoveryPlan({
      radio: tx16,
      memory: mem2,
      phase: "cli_no_response",
      rawMessage: "EdgeTX CLI did not respond on this USB serial port.",
      retriedWithoutUsbReplug: true,
    });
    expect(noReplugPlan.headline).toContain("still plugged in");
    expect(noReplugPlan.recommendWifiOta).toBe(true);

    // Attempt 3 on backpack_sync (even after page reload reading from sessionStorage): tells user to stop retrying USB and finish via Wi-Fi OTA
    const reloaded = loadRadioFlashAttemptMemory("tx16s_mk2", memStore, 8000);
    expect(reloaded.consecutiveFailures).toBe(2);
    const mem3 = recordRadioFlashFailure("tx16s_mk2", "backpack_sync", true, memStore, 9000);
    const plan3 = buildRadioFlashRecoveryPlan({
      radio: tx16,
      memory: mem3,
      phase: "backpack_sync",
      rawMessage: cls1.rawMessage,
    });
    expect(plan3.attemptNumber).toBe(3);
    expect(plan3.tone).toBe("err");
    expect(plan3.recommendWifiOta).toBe(true);
    expect(plan3.recommendBugReport).toBe(true);
    expect(plan3.headline).toContain("3 USB attempts");
    expect(plan3.steps[0]).toContain("Stop retrying over USB");

    // Pre-populated GitHub Report Bug URL captures options, VID:PID, detected chip/ELRS/partitions/Stage 2 path, and zero secrets
    expect(
      formatUsbPortVidPid({
        getInfo: () => ({ usbVendorId: 0x0483, usbProductId: 0x5740 }),
        async open() {},
        async close() {},
        readable: null,
        writable: null,
      })
    ).toBe("0x0483:0x5740");

    const bugUrlStr = buildRadioFlashBugReportUrl({
      radio: tx16,
      diagnostics: {
        target: "backpack",
        radioId: "tx16s_mk2",
        saveMainTxBackup: true,
        forceFlashMainTx: true,
        fallbackElrsMajor: "auto",
        expectedElrsSlug: "esp32-2400",
        expectedElrsPlatform: "esp32",
        expectedElrsProduct: "RadioMaster TX16S MK2 Internal 2.4GHz TX",
        usbVidPid: "0x0483:0x5740",
        stage1CliResponded: true,
        stage1CliSummary: "set: pulses 0 | set: rfmod 0 power on | serialpassthrough rfmod 0 115200",
        detectedMainChip: "ESP32-D0WD-V3 (revision v3.0)",
        activeAppAddrHex: "0x10000",
        spiffsAddrHex: "0x290000",
        firmwareEndHex: "0x124830",
        detectedElrsVersion: "3.3.2",
        detectedElrsMajor: "3",
        detectedElrsTarget: "UNIFIED_ESP32_2400_TX",
        hadBridgeMarkerBefore: false,
        preservedOptionsSource: "spiffs",
        hasExplicitUid: true,
        mainTxAction: "flashed",
        flashedElrsRelease: "3.6.4",
        stage2CliRespondedAfterBreak: false,
        stage2TransitionMethod: "crsf_sblp_115200_fallback",
        lastProgressPercent: 70,
        lastProgressDetail: "Retrying ESP8285 TX Backpack bootloader entry via 115200 CRSF autobaud…",
        retriedWithoutUsbReplug: false,
        usbDisconnectedSinceFailure: true,
        platform: "MacIntel",
        userAgent: "Mozilla/5.0 Chrome/131.0.0.0",
        pageUrl: "https://slaprf.app/docs/slaprf-link/flashing-and-installation/",
      },
      memory: mem3,
      phase: "backpack_sync",
      rawError: cls1.rawMessage,
    });
    expect(bugUrlStr.startsWith("https://github.com/kaack/SlapRF/issues/new?")).toBe(true);
    expect(bugUrlStr.length).toBeLessThan(6500);
    const parsedBugUrl = new URL(bugUrlStr);
    const bugTitle = parsedBugUrl.searchParams.get("title") ?? "";
    const bugBody = parsedBugUrl.searchParams.get("body") ?? "";
    expect(bugTitle).toContain("[Radio Flasher] RadioMaster TX16S MKII: backpack_sync");
    expect(bugBody).toContain("selected_radio: RadioMaster TX16S MKII (tx16s_mk2)");
    expect(bugBody).toContain("save_main_tx_backup: yes");
    expect(bugBody).toContain("always_flash_both_chips: yes");
    expect(bugBody).toContain("usb_vid_pid: 0x0483:0x5740");
    expect(bugBody).toContain("elrs_version: 3.3.2 (major=3)");
    expect(bugBody).toContain("elrs_target_marker: UNIFIED_ESP32_2400_TX");
    expect(bugBody).toContain("transition_method: crsf_sblp_115200_fallback");
    expect(bugBody).toContain("preserved_options_source: spiffs (has_custom_uid=yes)");
    expect(bugBody).toContain("EdgeTX version");

    // Wrong radio hardware mismatch recommends changing radio model rather than USB retries
    const wrongCls = classifyRadioFlashError(
      new Error("Detected a Dual-Band LR1121 internal ELRS module (UNIFIED_ESP32_LR1121_TX), but RadioMaster Boxer uses 2.4 GHz SX1280. Go back and select your exact Dual-Band radio model.")
    );
    expect(wrongCls.phase).toBe("wrong_radio");
    const wrongPlan = buildRadioFlashRecoveryPlan({
      radio: getSupportedBackpackRadio("boxer"),
      memory: recordRadioFlashFailure("boxer", wrongCls.phase, false, memStore, 10000),
      phase: wrongCls.phase,
      rawMessage: wrongCls.rawMessage,
    });
    expect(wrongPlan.recommendChangeRadio).toBe(true);

    // Success clears attempt history for that radio while leaving other radios isolated
    clearRadioFlashAttemptMemory("tx16s_mk2", memStore);
    expect(loadRadioFlashAttemptMemory("tx16s_mk2", memStore, 11000).consecutiveFailures).toBe(0);
    expect(loadRadioFlashAttemptMemory("boxer", memStore, 11000).consecutiveFailures).toBe(1);

    // Widget keeps retry attempts in-memory per session and resets back to 0 when re-opened or when a radio is selected
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const widget = new RadioFlasher(host, "backpack") as unknown as {
        attemptMemory: { consecutiveFailures: number };
        setTarget: (t?: "backpack" | "lua") => void;
        destroy: () => void;
      };
      widget.attemptMemory.consecutiveFailures = 3;
      host.querySelector<HTMLElement>('[data-rf-radio="boxer"]')!.click();
      expect(widget.attemptMemory.consecutiveFailures).toBe(0);

      widget.attemptMemory.consecutiveFailures = 2;
      widget.setTarget("backpack");
      expect(widget.attemptMemory.consecutiveFailures).toBe(0);
      widget.destroy();
    } finally {
      host.remove();
    }
  });

  it("reads flash backups at 460800 with max_in_flight=1 + MD5 verification and falls back to 115200 mid-stream on error", async () => {
    const hexToDigestBytes = (hex: string): Uint8Array => {
      const b = new Uint8Array(16);
      for (let i = 0; i < 16; i++) b[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      return b;
    };

    const flashRom = new Uint8Array(12288);
    for (let i = 0; i < flashRom.length; i++) flashRom[i] = (i * 37 + 13) & 0xff;

    const makeMockStubLoader = (opts: {
      reject460800Sync?: boolean;
      reject230400Sync?: boolean;
      corruptSecondWindowAt460800Count?: number;
      corruptSecondWindowAt230400Count?: number;
    }) => {
      let hostBaud = 115200;
      let stubBaud = 115200;
      const readQueue: Uint8Array[] = [];
      const acks: number[] = [];
      const readCmds: Array<{ addr: number; len: number; pktSize: number; maxInFlight: number; baud: number }> = [];
      let corrupt460Count = 0;
      let corrupt230Count = 0;

      const loader: StubFlashReadLoaderLike = {
        baudrate: 115200,
        transport: {
          async read() {
            const next = readQueue.shift();
            if (!next) throw new Error("Simulated read timeout");
            return next;
          },
          async write(data: Uint8Array) {
            if (data.length === 4) {
              acks.push(new DataView(data.buffer, data.byteOffset, 4).getUint32(0, true));
            }
          },
          async changeBaudrate(baud: number) {
            hostBaud = baud;
            return true;
          },
          async drainInput() {
            readQueue.length = 0;
          },
          flushInput() {},
        },
        async command(op, data) {
          if (op === 0x0f && data && data.length === 8) {
            const dv = new DataView(data.buffer, data.byteOffset, 8);
            const target = dv.getUint32(0, true);
            const old = dv.getUint32(4, true);
            if (stubBaud !== old) {
              throw new Error(`Baud mismatch on 0x0f: stub at ${stubBaud}, command assumed ${old}`);
            }
            stubBaud = target;
          }
          return 0;
        },
        async checkCommand(_desc, op, data) {
          if (stubBaud !== hostBaud) {
            throw new Error(`UART baud mismatch: stub=${stubBaud} !== host=${hostBaud}`);
          }
          if (op === 0xd2 && data && data.length === 16) {
            const dv = new DataView(data.buffer, data.byteOffset, 16);
            const addr = dv.getUint32(0, true);
            const len = dv.getUint32(4, true);
            const pktSize = dv.getUint32(8, true);
            const maxInFlight = dv.getUint32(12, true);
            readCmds.push({ addr, len, pktSize, maxInFlight, baud: hostBaud });
            readQueue.length = 0;

            const relStart = addr - 0x10000;
            const slice = flashRom.subarray(relStart, relStart + len);
            let shouldCorrupt = false;
            if (relStart >= 4096 && hostBaud === 460800 && corrupt460Count < (opts.corruptSecondWindowAt460800Count ?? 0)) {
              shouldCorrupt = true;
              corrupt460Count++;
            } else if (
              relStart >= 4096 &&
              hostBaud === 230400 &&
              corrupt230Count < (opts.corruptSecondWindowAt230400Count ?? 0)
            ) {
              shouldCorrupt = true;
              corrupt230Count++;
            }
            for (let off = 0; off < len; off += pktSize) {
              const chunk = new Uint8Array(slice.subarray(off, Math.min(len, off + pktSize)));
              if (shouldCorrupt && off === 0) {
                chunk[0] ^= 0xff; // Flip byte so MD5 verification catches corruption!
              }
              readQueue.push(chunk);
            }
            readQueue.push(hexToDigestBytes(md5LowerHex(slice)));
            return 0;
          }
          return 0;
        },
        async isResponsive() {
          if (stubBaud !== hostBaud) return false;
          if (opts.reject460800Sync && hostBaud === 460800) return false;
          if (opts.reject230400Sync && hostBaud === 230400) return false;
          return true;
        },
        async sync() {
          // Simulates real ESP32 RAM stub behavior: ESPLoader.sync() expects 8 ROM packets and ALWAYS times out on a running stub!
          throw new Error("ESPLoader.sync() must never be called on a running ESP32 RAM stub!");
        },
      };
      return { loader, readCmds, acks, getHostBaud: () => hostBaud, getStubBaud: () => stubBaud };
    };

    // 1. Happy path at 460800: uses default 512 B packets + max_in_flight=1, never calls loader.sync(), matches flashRom byte-for-byte
    const fastSim = makeMockStubLoader({});
    const fastRes = await readFlashFastWithFallback(fastSim.loader, 0x10000, flashRom.length, {
      windowSize: 4096,
      wait: async () => {},
    });
    expect(fastRes.activeBaud).toBe(460800);
    expect(fastRes.fellBack).toBe(false);
    expect(fastRes.baudSwitchRejected).toBe(false);
    expect(Array.from(fastRes.bytes)).toEqual(Array.from(flashRom));
    expect(fastSim.readCmds.every((c) => c.baud === 460800 && c.maxInFlight === 1 && c.pktSize === 512)).toBe(true);

    // 2. Single transient glitch on Window 2 at 460800 -> retries Window 2 once at 460800 and stays at 460800!
    const singleGlitchSim = makeMockStubLoader({ corruptSecondWindowAt460800Count: 1 });
    const singleGlitchRes = await readFlashFastWithFallback(singleGlitchSim.loader, 0x10000, flashRom.length, {
      windowSize: 4096,
      wait: async () => {},
    });
    expect(singleGlitchRes.activeBaud).toBe(460800);
    expect(singleGlitchRes.fellBack).toBe(false);
    expect(Array.from(singleGlitchRes.bytes)).toEqual(Array.from(flashRom));

    // 3. Persistent MD5 corruption at 460800 -> steps down to 230400 (and to 115200 if 230400 also corrupts) keeping stub+host bauds matched!
    const midFallbackSim = makeMockStubLoader({
      corruptSecondWindowAt460800Count: 5,
      corruptSecondWindowAt230400Count: 5,
    });
    const midRes = await readFlashFastWithFallback(midFallbackSim.loader, 0x10000, flashRom.length, {
      windowSize: 4096,
      fastPacketSize: 512,
      midPacketSize: 2048,
      fallbackPacketSize: 2048,
      wait: async () => {},
    });
    expect(midRes.activeBaud).toBe(115200);
    expect(midRes.fellBack).toBe(true);
    expect(midRes.baudSwitchRejected).toBe(false);
    expect(Array.from(midRes.bytes)).toEqual(Array.from(flashRom));

    // 4. Initial 460800 + 230400 probe rejected -> trySwitchStubBaud commands BOTH stub and host back to 115200 without resetting MCU
    const rejectSim = makeMockStubLoader({ reject460800Sync: true, reject230400Sync: true });
    expect(await trySwitchStubBaud(rejectSim.loader, 460800, 115200, async () => {})).toBe(false);
    expect(rejectSim.getHostBaud()).toBe(115200);
    expect(rejectSim.getStubBaud()).toBe(115200);
    expect(rejectSim.loader.baudrate).toBe(115200);
    const rejRes = await readFlashFastWithFallback(rejectSim.loader, 0x10000, flashRom.length, {
      windowSize: 4096,
      wait: async () => {},
    });
    expect(rejRes.activeBaud).toBe(115200);
    expect(rejRes.fellBack).toBe(true);
    expect(rejRes.baudSwitchRejected).toBe(true);
    expect(Array.from(rejRes.bytes)).toEqual(Array.from(flashRom));
  });

  it("renders dedicated per-step progress bars for firmware (3 or 4 steps) and Lua SD install (3 steps) with live DOM updates", () => {
    const defaultSteps = getRadioFlashStepDefs("backpack", { saveMainTxBackup: false });
    expect(defaultSteps.map((s) => s.id)).toEqual(["inspect", "main_tx", "backpack"]);
    const backupSteps = getRadioFlashStepDefs("backpack", { saveMainTxBackup: true });
    expect(backupSteps.map((s) => s.id)).toEqual(["inspect", "backup", "main_tx", "backpack"]);
    const luaSteps = getRadioFlashStepDefs("lua");
    expect(luaSteps.map((s) => s.id)).toEqual(["verify_sd", "clean_luac", "copy_lua"]);

    // Monotonic weighted overall %
    expect(Math.round(computeWeightedStepOverallPercent(backupSteps, "inspect", 50))).toBe(6);
    expect(Math.round(computeWeightedStepOverallPercent(backupSteps, "backup", 50))).toBe(30);
    expect(Math.round(computeWeightedStepOverallPercent(backupSteps, "main_tx", 100))).toBe(74);
    expect(Math.round(computeWeightedStepOverallPercent(backupSteps, "backpack", 100))).toBe(100);

    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const widget = new RadioFlasher(host, "backpack") as unknown as {
        busy: boolean;
        progress: Record<string, unknown> | null;
        syncStepStatesFromProgress: (p: Record<string, unknown>) => void;
        updateProgressDom: () => void;
        markActiveStepsPausedOnFailure: () => void;
        render: () => void;
        destroy: () => void;
      };

      // Pick Boxer -> Step 3 (prepare), enable Save Backup checkbox -> Step 4 (execute) renders 4 step bars
      host.querySelector<HTMLElement>('[data-rf-radio="boxer"]')!.click();
      const saveBackupInput = host.querySelector<HTMLInputElement>('[data-rf-field="save-backup"]')!;
      saveBackupInput.checked = true;
      saveBackupInput.dispatchEvent(new Event("change", { bubbles: true }));
      host.querySelector<HTMLElement>('[data-rf-action="next"]')!.click();

      const rows = Array.from(host.querySelectorAll<HTMLElement>("[data-rf-step-row]"));
      expect(rows.map((r) => r.dataset.rfStepRow)).toEqual(["inspect", "backup", "main_tx", "backpack"]);
      expect(rows.every((r) => r.dataset.rfStepStatus === "upcoming")).toBe(true);

      // Simulate active Backup at 34%, then skipped Main TX ("Up to date"), then paused Backpack at 40%
      widget.busy = true;
      widget.render();
      const pBackup = {
        stage: "reading",
        percent: computeWeightedStepOverallPercent(backupSteps, "backup", 34),
        detail: "Backing up current ExpressLRS TX firmware (528 / 1537 KB)…",
        stepId: "backup",
        stepPercent: 34,
      };
      widget.progress = pBackup;
      widget.syncStepStatesFromProgress(pBackup);
      widget.updateProgressDom();

      expect(host.querySelector<HTMLElement>('[data-rf-step-row="inspect"]')?.dataset.rfStepStatus).toBe("done");
      expect(host.querySelector<HTMLElement>('[data-rf-step-val="inspect"]')?.textContent).toBe("100%");
      expect(host.querySelector<HTMLElement>('[data-rf-step-row="backup"]')?.dataset.rfStepStatus).toBe("active");
      expect(host.querySelector<HTMLElement>('[data-rf-step-val="backup"]')?.textContent).toBe("34%");
      expect(host.querySelector<HTMLElement>("[data-rf-flash-btn-label]")?.textContent).toBe("Flashing… (24%)");

      const pSkipMain = {
        stage: "connecting",
        percent: computeWeightedStepOverallPercent(backupSteps, "main_tx", 100),
        detail: "ExpressLRS 3.6.4 (+SlapRF CRSF bridge) already installed, skipping Main TX…",
        stepId: "main_tx",
        stepPercent: 100,
        stepBadge: "Up to date",
      };
      widget.progress = pSkipMain;
      widget.syncStepStatesFromProgress(pSkipMain);
      widget.updateProgressDom();
      expect(host.querySelector<HTMLElement>('[data-rf-step-val="main_tx"]')?.textContent).toBe("Up to date");

      const pBp = {
        stage: "erasing",
        percent: computeWeightedStepOverallPercent(backupSteps, "backpack", 40),
        detail: "Connected to ESP8266EX. Erasing & writing SlapRF Link TX Backpack…",
        stepId: "backpack",
        stepPercent: 40,
      };
      widget.progress = pBp;
      widget.syncStepStatesFromProgress(pBp);
      widget.markActiveStepsPausedOnFailure();
      widget.busy = false;
      widget.render();

      expect(host.querySelector<HTMLElement>('[data-rf-step-row="inspect"]')?.dataset.rfStepStatus).toBe("done");
      expect(host.querySelector<HTMLElement>('[data-rf-step-row="backup"]')?.dataset.rfStepStatus).toBe("done");
      expect(host.querySelector<HTMLElement>('[data-rf-step-row="main_tx"]')?.dataset.rfStepStatus).toBe("done");
      expect(host.querySelector<HTMLElement>('[data-rf-step-val="main_tx"]')?.textContent).toBe("Up to date");
      expect(host.querySelector<HTMLElement>('[data-rf-step-row="backpack"]')?.dataset.rfStepStatus).toBe("paused");
      expect(host.querySelector<HTMLElement>('[data-rf-step-val="backpack"]')?.textContent).toBe("40%");

      widget.destroy();
    } finally {
      host.remove();
    }
  });

  it("skips Stage 1 115200 passthrough on retry when Main TX is already ready (EdgeTX 2.10 Jumper T15 #10 regression) while preserving UID", async () => {
    const hadOwnSerial = Object.prototype.hasOwnProperty.call(navigator, "serial");
    const ownSerialDesc = Object.getOwnPropertyDescriptor(navigator, "serial");
    const origFetch = window.fetch;
    const enc = new TextEncoder();
    const dec = new TextDecoder();

    const openedBauds: number[] = [];
    const cliCommands: string[] = [];
    let openCount = 0;
    let currentReadable: ReadableStream<Uint8Array> | null = null;
    let currentWritable: WritableStream<Uint8Array> | null = null;

    const mockPort = {
      getInfo: () => ({ usbVendorId: 0x0483, usbProductId: 0x5740 }),
      async open(opts: { baudRate: number }) {
        openCount++;
        openedBauds.push(opts.baudRate);
        const isFirstOpen = openCount === 1;
        let sent = false;
        currentReadable = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (isFirstOpen && !sent) {
              sent = true;
              controller.enqueue(
                enc.encode(
                  "> set: pulses 0\r\n> set: rfmod 0 power off\r\n> set: rfmod 0 power on\r\n> set: bootcmd set\r\n> set: bootcmd reset\r\n> "
                )
              );
            } else {
              controller.close();
            }
          },
        });
        currentWritable = new WritableStream<Uint8Array>({
          write(chunk) {
            // Only record ASCII EdgeTX CLI lines before SLIP 0xC0 sync packets start
            if (chunk.length > 0 && chunk[0] !== 0xc0) {
              cliCommands.push(dec.decode(chunk));
            }
          },
        });
      },
      async close() {
        currentReadable = null;
        currentWritable = null;
      },
      async setSignals() {},
      get readable() {
        return currentReadable;
      },
      get writable() {
        return currentWritable;
      },
    };

    Object.defineProperty(navigator, "serial", {
      configurable: true,
      value: {
        async requestPort() {
          return mockPort;
        },
      },
    });
    window.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("slaprf-elrs-tx-targets.json")) {
        return new Response(
          JSON.stringify({
            schemaVersion: 1,
            marker: "SLAPRF_CRSF_0XCE_V1",
            releases: { "3": "3.6.4", "4": "4.1.0" },
            radios: {
              jumper_t15: {
                firmware: "Unified_ESP32_2400_TX",
                slug: "esp32-2400",
                platform: "esp32",
                productName: "Jumper AION T-15 2.4GHz TX",
                luaName: "T-15 2G4 TX",
                minVersion: "3.3.0",
                layout: { serial_rx: 3, serial_tx: 1, passthrough_baud: 115200, use_backpack: true },
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      const fakeBp = new Uint8Array(4096);
      fakeBp[0] = 0xe9;
      return new Response(fakeBp, { status: 200 });
    }) as typeof window.fetch;

    const origSetTimeout = window.setTimeout;
    const origDateNow = Date.now.bind(Date);
    let dateOffsetMs = 0;
    Date.now = () => origDateNow() + dateOffsetMs;
    // Fast-forward timers & Date.now() during test so ESPLoader sync retries complete immediately
    window.setTimeout = ((fn: TimerHandler, timeout?: number) => {
      dateOffsetMs += Math.max(25, typeof timeout === "number" ? timeout : 0);
      if (typeof fn === "function") {
        Promise.resolve().then(() => (fn as () => void)());
      }
      return 1;
    }) as typeof window.setTimeout;

    try {
      const diag: Record<string, unknown> = {};
      let readyCallbackUid: readonly number[] | null | undefined;
      let syncErr = "";
      try {
        await flashRadioOneShotWithEsptool(
          {
            radioId: "jumper_t15",
            skipMainTxStage: true,
            preservedUidBytes: [0x44, 0xf3, 0x81, 0xe2, 0x9b, 0x0d],
            diagnostics: diag,
            onMainTxReady: (_action, uid) => {
              readyCallbackUid = uid;
            },
          },
          () => {}
        );
      } catch (e) {
        syncErr = e instanceof Error ? e.message : String(e);
      }

      // Stage 1 (Main TX ROM bootloader) was completely skipped: EdgeTX CLI received ONLY the direct
      // Stage 2 bootpin passthrough sequence (`power off -> power on -> bootpin 1 -> bootpin 0`) at 115200 baud!
      expect(openedBauds.every((b) => b === 115200)).toBe(true);
      expect(cliCommands).toEqual([
        "\n",
        "set pulses 0\n",
        "set rfmod 0 power off\n",
        "set rfmod 0 power on\n",
        "set rfmod 0 bootpin 1\n",
        "set rfmod 0 bootpin 0\n",
        "serialpassthrough rfmod 0 115200\n",
      ]);
      expect(diag.stage1SkippedBecauseReady).toBe(true);
      expect(diag.stage2TransitionMethod).toBe("edgetx_cli_direct");
      expect(diag.stage2CliRespondedAfterBreak).toBe(true);
      expect(readyCallbackUid).toEqual([0x44, 0xf3, 0x81, 0xe2, 0x9b, 0x0d]);
      expect(syncErr).toContain("TX Backpack bootloader did not sync cleanly at 115200 baud");

      const bugUrl = buildRadioFlashBugReportUrl({
        radio: getSupportedBackpackRadio("jumper_t15"),
        diagnostics: { ...(diag as Record<string, never>), stage2RxSample: '4 B [00 72 6c 00] ".rl."' },
        memory: { consecutiveFailures: 2, samePhaseFailures: 2, mainTxReady: true },
        phase: "backpack_sync",
        rawError: syncErr,
      });
      const bugBody = new URL(bugUrl).searchParams.get("body") ?? "";
      expect(bugBody).toContain("stage1_skipped_main_ready: yes");
      expect(bugBody).toContain("transition_method: edgetx_cli_direct");
      expect(bugBody).toContain("rx_sample:");
    } finally {
      Date.now = origDateNow;
      window.setTimeout = origSetTimeout;
      window.fetch = origFetch;
      if (hadOwnSerial && ownSerialDesc) {
        Object.defineProperty(navigator, "serial", ownSerialDesc);
      } else {
        delete (navigator as unknown as { serial?: unknown }).serial;
      }
    }
  });
});
