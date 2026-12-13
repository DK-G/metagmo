import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { WRITE_HEADERS } from "./write-headers";
import { OTHER_TAG, renderVoteSummary, summaryOrder, voteCountLabel } from "../src/first-view";
import type { ViewTag } from "../src/views";

// 2026-12-13 デザイン点検の ①〜③: 一画面目の「感想」の横棒、0 票のタグのボタン群、「17 票」の表記。

const BASE = "https://example.com";

const t = (tag_text: string, up: number, down = 0): ViewTag => ({
  id: tag_text,
  entity_id: "e",
  tag_text,
  created_at: "2026-12-01T00:00:00Z",
  up,
  down,
  score: up - down,
});

describe("この話の感想（横棒）", () => {
  it("票の多い順に 4 つまで、「その他」は数にかかわらず最後、0 票は出さない", () => {
    const order = summaryOrder([t("A", 1), t(OTHER_TAG, 177), t("B", 143), t("C", 0), t("D", 60), t("E", 59), t("F", 5)]);
    expect(order.map((x) => x.tag_text)).toEqual(["B", "D", "E", "F", OTHER_TAG]);
  });

  it("横棒の幅はいちばん多いタグに対する割合で、総数を見出しに出す", () => {
    const html = renderVoteSummary([t("笑える", 17), t(OTHER_TAG, 9), t("不穏", 2)], "この話の感想", "出どころ");
    expect(html).toContain("<span>28 票</span>");
    expect(html).toMatch(/笑える<\/span><span class="summary-count">17 票[\s\S]*width: 100%/);
    expect(html).toMatch(/is-other"><span class="summary-name">その他<\/span><span class="summary-count">9 票[\s\S]*width: 53%/);
    expect(html.indexOf("不穏")).toBeLessThan(html.indexOf(OTHER_TAG));
    expect(html).toContain('<p class="summary-note">出どころ</p>');
    expect(html).toContain('href="#tag-experience"');
  });

  it("横棒は賛成と反対の合計で、反対が入っていれば数を添える", () => {
    const html = renderVoteSummary([t("割れている", 3, 5)]);
    expect(html).toContain('<span class="summary-count">8 票（反対 5）</span>');
  });

  it("票が 0 なら最初の 1 票へ案内する", () => {
    const html = renderVoteSummary([t("A", 0)]);
    expect(html).toContain("まだ票がありません。");
    expect(html).toContain("最初の 1 票を入れる ↓");
    expect(html).not.toContain("summary-bars");
  });

  it("行の表記は「N 票」、反対があれば内訳を添える", () => {
    expect(voteCountLabel(t("A", 17))).toBe("17 票");
    expect(voteCountLabel(t("A", 3, 1))).toBe("4 票（賛成 3・反対 1）");
  });
});

describe("ページの票の欄（/p/:id）", () => {
  const post = (path: string, body: unknown) =>
    SELF.fetch(`${BASE}${path}`, { method: "POST", headers: WRITE_HEADERS(), body: JSON.stringify(body) });

  async function page() {
    const res = await post("/api/entities", { title: "一画面目", summary: "票の欄を確かめる" });
    const id = ((await res.json()) as { entity: { id: string } }).entity.id;
    const tagIds: Record<string, string> = {};
    for (const [text, ups] of [["票あり", 2], ["票なし", 0]] as const) {
      const r = await post(`/api/entities/${id}/tags`, { tag_text: text });
      tagIds[text] = ((await r.json()) as { tag: { id: string } }).tag.id;
      for (let i = 0; i < ups; i++) await post(`/api/tags/${tagIds[text]}/vote`, { vote_type: "up" });
    }
    return { id, tagIds };
  }

  it("票のあるタグだけ行で出し、0 票のタグは押すと賛成 1 票のボタンになる。通報も残る", async () => {
    const { id, tagIds } = await page();
    const html = await (await SELF.fetch(`${BASE}/p/${id}`)).text();
    const rows = [...html.matchAll(/<article class="tag-row"><div><h3>([^<]+)<\/h3>\n<p>([^<]+)<\/p>/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([["票あり", "2 票"]]);
    const zero = html.slice(html.indexOf('aria-label="票のないタグ"'));
    expect(zero).toContain("ほかのタグ（1）");
    expect(zero).toContain(`formaction="/p/${id}/tags/${tagIds["票なし"]}/vote"`);
    expect(zero).toMatch(/name="vote_type" value="up" aria-label="「票なし」に賛成（いま 0 票）">票なし<\/button>/);
    expect(zero).toContain("このタグを通報する");
    // 一画面目の横棒は、レンズで中身を変えない全部の票で数える。
    expect(html).toContain("このページの感想");
    expect(html).not.toContain('class="hero-stats"');
  });

});
