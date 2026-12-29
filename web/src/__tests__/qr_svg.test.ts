import { encodeQrMatrix, renderQrSvg } from "../core/qr_svg";
import { describe, expect, it } from "./harness";

describe("qr_svg generator", () => {
  it("encodes valid ISO/IEC 18004 finder, separator, timing, and dark modules for /fly/ URLs", () => {
    const url = "http://192.168.1.50:8090/fly/";
    const qr = encodeQrMatrix(url);
    expect(qr.version).toBe(3);
    expect(qr.size).toBe(29);

    const at = (r: number, c: number) => qr.modules[r * qr.size + c];

    // Top-left 7x7 finder outer border, white ring, 3x3 core, and 8th-row/col white separator
    for (let i = 0; i < 7; i++) {
      expect(at(0, i)).toBe(1);
      expect(at(6, i)).toBe(1);
      expect(at(i, 0)).toBe(1);
      expect(at(i, 6)).toBe(1);
    }
    expect(at(1, 1)).toBe(0);
    expect(at(3, 3)).toBe(1);
    for (let i = 0; i < 8; i++) {
      expect(at(7, i)).toBe(0);
      expect(at(i, 7)).toBe(0);
    }

    // Timing pattern alternating 1,0,1,0 along row 6 and col 6
    for (let i = 8; i < qr.size - 8; i++) {
      expect(at(6, i)).toBe(i % 2 === 0 ? 1 : 0);
      expect(at(i, 6)).toBe(i % 2 === 0 ? 1 : 0);
    }

    // Dark module at (size - 8, 8)
    expect(at(qr.size - 8, 8)).toBe(1);

    const svg = renderQrSvg(url, 200);
    expect(svg).toContain('<svg class="rl-qr-svg"');
    expect(svg).toContain('viewBox="0 0 37 37"');
    expect(svg).toContain("<path d=\"M");
  });
});
