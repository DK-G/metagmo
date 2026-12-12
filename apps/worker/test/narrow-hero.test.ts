import { describe, expect, it } from "vitest";
import { PAGE_CSS } from "../src/page-css";

// 12-08〜12-12 に、狭い画面で左上のメニューが題の先頭に重なっていた。
// 下げる指定（68px）が、後ろにある .site-hero・.entity-hero の padding に打ち消されていたため。
describe("狭い画面の題の位置", () => {
  it("題を下げる指定は、打ち消す側の指定より後ろにある", () => {
    const narrow = PAGE_CSS.indexOf("padding-top: 68px");
    expect(narrow).toBeGreaterThan(-1);
    for (const name of ["site-hero", "entity-hero"]) {
      const bases = [...PAGE_CSS.matchAll(new RegExp(`^\\.${name} \\{[^}]*\\bpadding:`, "gm"))];
      expect(bases.length, name).toBeGreaterThan(0);
      for (const m of bases) expect(m.index, name).toBeLessThan(narrow);
    }
  });
});
