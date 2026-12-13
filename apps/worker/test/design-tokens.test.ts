import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "../src/page-css";

// 2026-12-13 デザイン点検 ⑧: 色の札に白文字を載せても読める濃さを保つ（WCAG AA の 4.5:1）。
// 「論争中」の札は白文字を橙の上に載せる（home.ts の .badge-controversy）。前の #c46722 は 3.95:1 だった。

function token(name: string): string {
  const m = PAGE_CSS.match(new RegExp(`--${name}: (#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`--${name} が PAGE_CSS に無い`);
  return m[1];
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe("色の濃さ", () => {
  it("計算は既知の値に合う（白と黒は 21:1）", () => {
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrast("#c46722", "#ffffff")).toBeCloseTo(3.95, 2);
  });

  for (const name of ["orange", "green", "red", "blue"]) {
    it(`白文字を --${name} の上に載せても 4.5:1 以上`, () => {
      expect(contrast(token(name), "#ffffff")).toBeGreaterThanOrEqual(4.5);
    });
  }

  for (const bg of ["bg", "surface"]) {
    it(`--muted の文字は --${bg} の上で 4.5:1 以上`, () => {
      expect(contrast(token("muted"), token(bg))).toBeGreaterThanOrEqual(4.5);
    });
  }
});
