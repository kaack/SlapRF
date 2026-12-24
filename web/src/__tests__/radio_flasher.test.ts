import assert from "node:assert/strict";
import test from "node:test";
import {
  DirectoryHandleLike,
  EdgeTXLuaBundle,
  RADIO_BACKPACK_ESP32C3_IMAGE_NAME,
  RADIO_BACKPACK_ESP8285_IMAGE_NAME,
  appendBackpackConfigTail,
  buildEdgeTXLuaZip,
  extractBackpackOtaAppImage,
  filterSupportedBackpackRadios,
  getSupportedBackpackRadio,
  installEdgeTXLuaToDirectory,
} from "../services/radio_flasher";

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

test("appendBackpackConfigTail leaves raw image unchanged when no options are set", () => {
  const base = new Uint8Array([0xe9, 1, 2, 3, 4]);
  const out = appendBackpackConfigTail(base, {});
  assert.strictEqual(out, base);
});

test("appendBackpackConfigTail appends 4-byte-aligned 512-byte UnifiedConfiguration JSON tail with UID", () => {
  const base = new Uint8Array([0xe9, 0x01, 0x02, 0x03, 0x04]); // 5 bytes -> aligned to 8
  const out = appendBackpackConfigTail(base, { bindingPhrase: "oneeyefpv" }, 123456);
  assert.equal(out.length, 8 + 512);
  assert.equal(out[5], 0xff);
  assert.equal(out[6], 0xff);
  assert.equal(out[7], 0xff);

  const tail = out.subarray(8);
  const zeroIdx = tail.indexOf(0);
  const json = JSON.parse(new TextDecoder().decode(tail.subarray(0, zeroIdx)));
  assert.equal(json["flash-discriminator"], 123456);
  assert.equal("wifi-ssid" in json, false, "flasher should not ask for or embed Wi-Fi credentials");
  assert.deepEqual(json.uid, [0x44, 0xf3, 0x81, 0xe2, 0x9b, 0x0d]);
});

test("getSupportedBackpackRadio maps radios to ESP8285 vs ESP32-C3 firmware", () => {
  assert.equal(getSupportedBackpackRadio("tx16s_mk2").imageName, RADIO_BACKPACK_ESP8285_IMAGE_NAME);
  assert.equal(getSupportedBackpackRadio("tx16s_mk3").imageName, RADIO_BACKPACK_ESP32C3_IMAGE_NAME);
  assert.equal(getSupportedBackpackRadio("boxer").chip, "esp8285");
  assert.equal(getSupportedBackpackRadio("tx12_mk2").chip, "esp8285");
  assert.equal(getSupportedBackpackRadio("jumper_t15").chip, "esp8285");
  assert.equal(getSupportedBackpackRadio("jumper_t15_duo").chip, "esp32c3");
  assert.equal(getSupportedBackpackRadio("helloradio_v16").chip, "esp8285");
  assert.equal(getSupportedBackpackRadio("helloradio_v15").chip, "esp32c3");
  assert.equal(getSupportedBackpackRadio("tx15").imageName, RADIO_BACKPACK_ESP32C3_IMAGE_NAME);
  assert.equal(getSupportedBackpackRadio("gx12").chip, "esp32c3");

  const jumperMatches = filterSupportedBackpackRadios("jumper duo");
  assert.equal(jumperMatches.length, 3);
  assert.equal(jumperMatches.every((r) => r.vendor === "Jumper" && r.chip === "esp32c3"), true);

  const mk3Matches = filterSupportedBackpackRadios("tx16s mkiii");
  assert.equal(mk3Matches.length, 1);
  assert.equal(mk3Matches[0].id, "tx16s_mk3");

  const fakeMergedC3 = new Uint8Array(0x10010);
  fakeMergedC3[0x10000] = 0xe9;
  assert.equal(extractBackpackOtaAppImage(fakeMergedC3, "esp32c3").length, 0x10);
});

test("installEdgeTXLuaToDirectory writes Lua files and cleans stale .luac and macOS ._* files", async () => {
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
  assert.equal(res.filesWritten, 2);
  assert.equal(res.staleRemoved, 2);
  assert.equal(res.targetPath, "NO NAME/SCRIPTS/TOOLS");
  assert.equal(tools.files.get("SlapRF.lua"), "-- entry");
  assert.equal(tools.files.has("SlapRF.luac"), false);
  assert.equal(tools.files.has("._SlapRF.lua"), false);
  assert.equal(tools.files.has("elrsV3.luac"), true, "must not touch unrelated radio scripts");
  const modDir = tools.subdirs.get("SlapRF")!;
  assert.equal(modDir.files.get("boot_color.lua"), "-- color");
});

test("buildEdgeTXLuaZip produces a valid STORE ZIP archive with EOCD signature", () => {
  const bundle: EdgeTXLuaBundle = {
    version: "1.10",
    files: [
      { path: "SCRIPTS/TOOLS/SlapRF.lua", content: "return {}" },
      { path: "SCRIPTS/TOOLS/SlapRF/ui_net.lua", content: "return 1" },
    ],
  };
  const zip = buildEdgeTXLuaZip(bundle);
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  assert.equal(view.getUint32(0, true), 0x04034b50, "starts with local file header signature");
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50, "ends with EOCD signature");
  assert.equal(view.getUint16(zip.length - 12, true), 2, "entry count = 2");
});
