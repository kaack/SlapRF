import {
  deriveElrsUidHex,
  formatElrsUidColon,
  parseElrsUidHex,
  parseOrDeriveElrsUid,
} from "../core/elrs_uid";
import { describe, expect, it } from "./harness";

describe("ExpressLRS Backpack UID derivation & formatting", () => {
  it("derives exact 6-byte unicast UID from binding phrase matching ELRS v1.5.9", () => {
    expect(deriveElrsUidHex("slaprf-test")).toBe("002F6E73011E");
    const parsed = parseOrDeriveElrsUid("slaprf-test");
    expect(parsed.mode).toBe("phrase");
    expect(parsed.uid).toBe("002F6E73011E");
    expect(formatElrsUidColon(parsed.uid)).toBe("00:2F:6E:73:01:1E");
  });

  it("parses colon-separated and bare 12-hex Bind UIDs and clears multicast bit 0", () => {
    expect(parseElrsUidHex("01:2f:6e:73:01:1e")).toBe("002F6E73011E");
    const colon = parseOrDeriveElrsUid("00:2F:6E:73:01:1E");
    expect(colon.mode).toBe("uid");
    expect(colon.uid).toBe("002F6E73011E");

    const bare = parseOrDeriveElrsUid("123456789ABC");
    expect(bare.mode).toBe("uid");
    expect(bare.uid).toBe("123456789ABC");

    // HDZero Goggles comma-separated decimal Bind UID, plus colon/space decimal & hex variants
    for (const raw of [
      "0,47,110,115,1,30",
      "0, 47, 110, 115, 1, 30",
      "1,47,110,115,1,30",
      "0:47:110:115:1:30",
      "0 47 110 115 1 30",
      "00,2F,6E,73,01,1E",
      "00 2F 6E 73 01 1E",
      "0x00,0x2f,0x6e,0x73,0x01,0x1e",
      "uid:0,47,110,115,1,30",
    ]) {
      const r = parseOrDeriveElrsUid(raw);
      expect(r.mode).toBe("uid");
      expect(r.uid).toBe("002F6E73011E");
    }

    // Comma-separated 6 decimal bytes < 100 vs colon-separated 6 two-digit hex bytes
    expect(parseOrDeriveElrsUid("12,34,56,78,90,12")).toEqual({ uid: "0C22384E5A0C", mode: "uid" });
    expect(parseOrDeriveElrsUid("12:34:56:78:90:12")).toEqual({ uid: "123456789012", mode: "uid" });

    expect(parseOrDeriveElrsUid("OFF").uid).toBe("");
    expect(parseOrDeriveElrsUid("   ").uid).toBe("");
  });
});
