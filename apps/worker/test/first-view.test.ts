import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { WRITE_HEADERS } from "./write-headers";
import { voteCountLabel } from "../src/first-view";
import type { ViewTag } from "../src/views";

// 2026-12-13 デザイン点検の ③: 0 票のタグのボタン群と「17 票」の表記。12-14 のミニマル案で、行の票数は反対がある時だけ出す。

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

describe("票数の表記", () => {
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
    // 反対の無い行は票数の 1 行を出さない（数は賛成・反対のボタンにある）。
    const rows = [...html.matchAll(/<article class="tag-row"><div><h3>([^<]+)<\/h3><\/div>/g)].map((m) => m[1]);
    expect(rows).toEqual(["票あり"]);
    expect(html).toMatch(/class="vote-up">賛成 2<\/button>/);
    expect(html).toMatch(/class="vote-down is-zero">反対 0<\/button>/);
    const zero = html.slice(html.indexOf('aria-label="票のないタグ"'));
    expect(zero).not.toContain("ほかのタグ");
    expect(zero).toContain(`formaction="/p/${id}/tags/${tagIds["票なし"]}/vote"`);
    expect(zero).toMatch(/name="vote_type" value="up" aria-label="「票なし」に賛成（いま 0 票）">票なし<\/button>/);
    expect(zero).toContain("<summary>通報</summary>");
    // 感想の見出しの横に、レンズで中身を変えない全部の票の数。
    expect(html).toContain('<h2>感想</h2><div class="panel-count">2 票</div>');
    expect(html).not.toContain('class="vote-summary"');
  });

  it("反対のあるタグは、行に内訳を出す", async () => {
    const { id, tagIds } = await page();
    await post(`/api/tags/${tagIds["票あり"]}/vote`, { vote_type: "down" });
    const html = await (await SELF.fetch(`${BASE}/p/${id}`)).text();
    expect(html).toContain("<h3>票あり</h3><p>3 票（賛成 2・反対 1）</p></div>");
  });

  it("票が 0 なら見出しの横にそう出す", async () => {
    const res = await post("/api/entities", { title: "票なし", summary: "まだ" });
    const id = ((await res.json()) as { entity: { id: string } }).entity.id;
    const html = await (await SELF.fetch(`${BASE}/p/${id}`)).text();
    expect(html).toContain('<div class="panel-count">まだ票がありません</div>');
  });
});
