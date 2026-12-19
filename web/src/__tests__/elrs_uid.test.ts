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

    expect(parseOrDeriveElrsUid("OFF").uid).toBe("");
    expect(parseOrDeriveElrsUid("   ").uid).toBe("");
  });
});
