// トップの体験デモ（src/lens-demo.ts）と、狭い画面で列の最小幅があふれないこと。2026-12-20。
import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { EPISODE_CARD_CSS } from "../src/episode-card";
import { HOME_CSS } from "../src/home";
import { DEMO_TAGS, LENS_DEMO_CSS, demoRows, renderLensDemo, type DemoLens } from "../src/lens-demo";
import { PAGE_CSS } from "../src/page-css";

const order = (lens: DemoLens) =>
  demoRows(lens)
    .sort((a, b) => a.position - b.position)
    .map((r) => (r.sunk ? `(${r.text})` : r.text));

describe("体験デモ", () => {
  it("見本の票は、7 日以内が全期間を超えない", () => {
    for (const t of DEMO_TAGS) {
      expect(t.recent.up, t.text).toBeLessThanOrEqual(t.all.up);
      expect(t.recent.down, t.text).toBeLessThanOrEqual(t.all.down);
    }
  });

  it("並びと沈む行は本物のページと同じ規則で決まり、レンズごとに違う", () => {
    expect(order("all")).toEqual(["作画すごい", "展開早すぎ", "伏線回収", "賛否両論", "説明不足"]);
    expect(order("recent")).toEqual(["展開早すぎ", "伏線回収", "説明不足", "作画すごい", "賛否両論"]);
    expect(order("consensus")).toEqual(["作画すごい", "伏線回収", "(展開早すぎ)", "(賛否両論)", "(説明不足)"]);
    expect(order("controversy")).toEqual(["展開早すぎ", "賛否両論", "(作画すごい)", "(伏線回収)", "(説明不足)"]);
  });

  it("帯は先頭が満幅で、沈んだ行には帯が無い", () => {
    for (const lens of ["all", "recent", "consensus", "controversy"] as const) {
      const rows = demoRows(lens);
      expect(rows.find((r) => r.position === 0)!.width, lens).toBe(1);
      for (const r of rows) expect(r.width > 0, `${lens} ${r.text}`).toBe(!r.sunk);
    }
  });

  it("票の行の形で出し、雲の語は残さない。レンズの色は話のページと同じ", () => {
    const html = renderLensDemo();
    expect(html.match(/class="hero-demo-row"/g)).toHaveLength(DEMO_TAGS.length);
    expect(html).not.toContain("hero-demo-word");
    expect(LENS_DEMO_CSS).toMatch(/#hl-consensus:checked ~ \.hero-demo-tabs label\[for="hl-consensus"\] \{ background: var\(--blue\)/);
    expect(LENS_DEMO_CSS).toMatch(/#hl-controversy:checked ~ \.hero-demo-tabs label\[for="hl-controversy"\] \{ background: var\(--orange\)/);
  });

  it("検索・並び替えの後のトップに出る", async () => {
    const html = await (await SELF.fetch("https://example.com/?sort=score_desc")).text();
    expect(html).toContain('class="hero-demo"');
    expect(html).toContain(".hero-demo-row {");
  });
});

describe("狭い画面の横あふれ", () => {
  it("並べる数が変わる列の最小幅は、親の幅を超えない形（min(…px, 100%)）で書く", () => {
    const fixed = [...`${PAGE_CSS}${HOME_CSS}${EPISODE_CARD_CSS}`.matchAll(/repeat\(auto-(?:fit|fill), minmax\((\d+)px/g)].map((m) => m[0]);
    expect(fixed).toEqual([]);
  });
});
