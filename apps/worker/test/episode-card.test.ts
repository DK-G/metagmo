// 話の小さいカード（src/episode-card.ts）。トップ・/manga・作品のページで同じ部品を使う。2026-12-20。
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { EPISODE_CARD_CSS, renderEpisodeCard, renderMiniRows } from "../src/episode-card";
import { episodeVotes } from "../src/manga";
import { markImported } from "./listed";

const BASE = "https://example.com";
const tag = (text: string, up: number, down = 0) => ({ text, count: up + down, up, down });
const rows = (html: string) =>
  [...html.matchAll(/<li( class="is-other")? style="--w: ([\d.]+); --up: (\d+); --down: (\d+)[^>]*>.*?<span class="mini-text">([^<]+)<\/span><b>([\d,]+)<\/b>/g)].map((m) => ({
    text: m[5], width: Number(m[2]), up: Number(m[3]), down: Number(m[4]), count: m[6], other: m[1] !== undefined,
  }));

describe("小さい票の行", () => {
  it("「その他」を除く上位 3 つを、賛成と反対の数つきで出す", () => {
    const html = renderMiniRows([tag("その他", 90), tag("尊い", 30, 10), tag("不穏", 15, 5), tag("神回", 10), tag("泣ける", 1)]);
    expect(rows(html)).toEqual([
      { text: "尊い", width: 1, up: 30, down: 10, count: "40", other: false },
      { text: "不穏", width: 0.5, up: 15, down: 5, count: "20", other: false },
      { text: "神回", width: 0.25, up: 10, down: 0, count: "10", other: false },
    ]);
  });

  it("票の少ない話は帯も短い（分母の下限 20 票は、話のページと同じ）", () => {
    expect(rows(renderMiniRows([tag("笑える", 6)]))[0].width).toBe(0.3);
  });

  it("other を渡すと「その他」を最後に足し、いちばん多くても帯は枠を超えない", () => {
    const out = rows(renderMiniRows([tag("その他", 1200), tag("尊い", 40)], { other: true }));
    expect(out.map((r) => [r.text, r.width, r.count, r.other])).toEqual([["尊い", 1, "40", false], ["その他", 1, "1,200", true]]);
  });

  it("出すタグが無ければ空で、記号はエスケープする", () => {
    expect(renderMiniRows([])).toBe("");
    expect(renderMiniRows([tag("その他", 5)])).toBe("");
    // その話だけの感想は、頼んだ時だけ出す（2026-12-26）。
    expect(renderMiniRows([tag("<b>", 5)])).toBe("");
    expect(renderMiniRows([tag("<b>", 5)], { spoilers: true })).toContain("&lt;b&gt;");
  });
});

it("長いタグが列を押し広げない（列の最小幅を 0 にしておく）", () => {
  expect(EPISODE_CARD_CSS).toContain(".mini-rows { display: grid; grid-template-columns: minmax(0, 1fr);");
});

describe("話のカード", () => {
  const e = { work_id: "w", source_episode_id: "1", title: "【第1話】題", published_at: "2026-12-10T00:00:00Z" };
  it("作品名は渡した時だけ出し、票が無ければその旨", () => {
    expect(renderEpisodeCard(e, undefined, "作品")).toContain('<span class="episode-card-work">作品</span>');
    const html = renderEpisodeCard(e, undefined);
    expect(html).not.toContain("episode-card-work");
    expect(html).not.toContain("mini-rows");
    expect(html).toContain("まだ票がありません");
  });
});

describe("カードを使うページ", () => {
  it("トップ・/manga・作品のページが同じカードと、その CSS を持つ", async () => {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO manga_sources (id, name, site_url, terms_url, terms_marker, comments_enabled) VALUES ('cs', 'マガポケ', 'https://pocket.example/', 'https://pocket.example/terms', 'x', 0)"),
      env.DB.prepare("INSERT INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url) VALUES ('cw', 'cs', '1', 'カードの作品', 'https://pocket.example/t', 'https://feed.example/t.xml')"),
      env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES ('ce', 'カードの作品 第1話', '話')"),
      env.DB.prepare("INSERT INTO manga_episodes (entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at) VALUES ('ce', 'cw', '1', '【第1話】札', 'https://pocket.example/e', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z')"),
      env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES ('ct', 'ce', '笑える')"),
      ...["up", "up", "down"].map((type, i) => env.DB.prepare("INSERT INTO votes (id, tag_id, vote_type) VALUES (?, 'ct', ?)").bind(`cv${i}`, type)),
    ]);
    await markImported("ce");
    for (const path of ["/", "/manga", "/manga/cw"]) {
      const html = await (await SELF.fetch(BASE + path)).text();
      const start = html.indexOf('<article class="episode-card"><a href="/manga/cw/1">');
      expect(start, path).toBeGreaterThan(-1);
      const card = html.slice(start, html.indexOf("</article>", start));
      expect(rows(card), path).toEqual([{ text: "笑える", width: 0.15, up: 2, down: 1, count: "3", other: false }]);
      expect(card.includes("カードの作品"), path).toBe(path !== "/manga/cw");
      expect(html, path).toContain(".episode-card a {");
      expect(html, path).toContain(".mini-fill {");
    }
  });

  it("話が 100 を超えても、票を 1 度に数えられる（D1 の 1 文に渡せる値は 100 個まで）", async () => {
    const ids = ["ce", ...Array.from({ length: 250 }, (_, i) => `none-${i}`)];
    const votes = await episodeVotes(env, ids);
    expect(votes.get("ce")).toEqual({ total: 3, tags: [{ text: "笑える", count: 3, up: 2, down: 1 }] });
    expect(votes.size).toBe(1);
  });
});
