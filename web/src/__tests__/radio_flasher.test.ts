import {
  DirectoryHandleLike,
  EdgeTXLuaBundle,
  RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
  RADIO_BACKPACK_ESP8285_IMAGE_NAME,
  appendBackpackConfigTail,
  buildBackpackWriteFlashOptions,
  buildEdgeTXLuaZip,
  extractBackpackOtaAppImage,
  filterSupportedBackpackRadios,
  getSupportedBackpackRadio,
  installEdgeTXLuaToDirectory,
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

  it("builds a valid STORE ZIP archive with EOCD signature", () => {
    const bundle: EdgeTXLuaBundle = {
      version: "1.10",
      files: [
        { path: "SCRIPTS/TOOLS/SlapRF.lua", content: "return {}" },
        { path: "SCRIPTS/TOOLS/SlapRF/ui_net.lua", content: "return 1" },
      ],
    };
    const zip = buildEdgeTXLuaZip(bundle);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint16(zip.length - 12, true)).toBe(2);
  });

  it("masks binding phrase via type='text' + is-masked-key so browsers never prompt to save password", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const widget = new RadioFlasher(host, "backpack");
      host.querySelector<HTMLElement>('[data-rf-radio="tx16s_mk2"]')!.click();

      expect(host.querySelectorAll('input[type="password"]').length).toBe(0);
      const phraseInput = host.querySelector<HTMLInputElement>('[data-rf-field="phrase"]')!;
      expect(phraseInput).not.toBeNull();
      expect(phraseInput.type).toBe("text");
      expect(phraseInput.classList.contains("is-masked-key")).toBe(true);

      host.querySelector<HTMLButtonElement>('[data-rf-action="toggle-phrase"]')!.click();
      expect(phraseInput.type).toBe("text");
      expect(phraseInput.classList.contains("is-masked-key")).toBe(false);
      widget.destroy();
    } finally {
      host.remove();
    }
  });
});
