import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { markImported } from "./listed";

// 2026-12-13 デザイン点検の ④〜⑦: 本家の感想だけのページはレンズを畳む・票の色・「本家の感想」の名前・
// トップの一覧を 1 本にして票を載せる・「その他」は行の最後。⑧（色の濃さ）は design-tokens.test.ts。
// この file の中では D1 が test をまたいで残るので、「いちばん票の多い話」は前の test の話より多くしてある。

const BASE = "https://example.com";
let seq = 0;

/** 漫画の話を 1 つ作り、tags に [語, 票数, BOT の印] を入れる。 */
async function episode(title: string, published: string, tags: [string, number, 0 | 1][]) {
  seq++;
  const work = `dw${seq}`;
  const entity = `de${seq}`;
  const source = `ds${seq}`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO manga_sources (id, name, site_url, terms_url, terms_marker, comments_enabled) VALUES (?, 'マガポケ', 'https://pocket.example/', 'https://pocket.example/terms', 'x', 0)",
    ).bind(source),
    env.DB.prepare(
      "INSERT INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url) VALUES (?, ?, ?, ?, 'https://pocket.example/t', 'https://feed.example/t.xml')",
    ).bind(work, source, String(seq), `作品${seq}`),
    env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES (?, ?, '話')").bind(entity, `作品${seq} ${title}`),
    env.DB.prepare(
      "INSERT INTO manga_episodes (entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at) VALUES (?, ?, ?, ?, 'https://pocket.example/e', ?, ?)",
    ).bind(entity, work, String(900 + seq), title, published, published),
  ]);
  for (const [text, n, bot] of tags) {
    const tagId = `${entity}-${text}`;
    await env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, ?, ?)").bind(tagId, entity, text).run();
    for (let i = 0; i < n; i++) {
      await env.DB.prepare("INSERT INTO votes (id, tag_id, vote_type, is_bot) VALUES (?, ?, 'up', ?)").bind(crypto.randomUUID(), tagId, bot).run();
    }
  }
  if (tags.some(([, , bot]) => bot === 1)) await markImported(entity); // BOT の票 = 本家の票が入った話（D-038 でサイトの中に出る）
  return { work, entity, path: `/manga/${work}/${900 + seq}` };
}

describe("④ レンズと詳しい図は畳む（2026-12-14 ミニマル案で全部のページに広げた）", () => {
  it("レンズを押していない時は、票の種類にかかわらずレンズと詳しい図を畳み、説明の文は置かない", async () => {
    for (const [title, rows] of [
      ["【第1話】本家だけ", [["笑える", 3, 1], ["不穏", 1, 1]]],
      ["【第2話】人の票も", [["笑える", 3, 1], ["不穏", 1, 0]]],
    ] as const) {
      const ep = await episode(title, "2026-12-10T00:00:00Z", rows.map((r) => [...r]) as [string, number, 0 | 1][]);
      const html = await (await SELF.fetch(`${BASE}${ep.path}`)).text();
      expect(html, title).toContain('<details class="lens-fold"><summary>視界を変える</summary>');
      expect(html, title).toContain('<details class="analysis-fold"><summary>詳しい図</summary>');
      expect(html, title).not.toContain('class="lens-fold-note"');
      expect(html, title).not.toContain('class="lens-hint"');
    }
  });

  it("レンズを押して来た時（視界の値つき）は開いたまま", async () => {
    const ep = await episode("【第2話】開く", "2026-12-10T00:00:00Z", [["笑える", 3, 1], ["不穏", 1, 0]]);
    const lensed = await (await SELF.fetch(`${BASE}${ep.path}?nobot=1`)).text();
    expect(lensed).toContain('<details class="lens-fold" open><summary>視界を変える</summary>');
    expect(lensed).toContain('<details class="analysis-fold" open><summary>詳しい図</summary>');
    expect(lensed).toContain('data-lens-state="active"');
  });

  it("票の数は絵文字でなく「賛成 N」「反対 N」の文字で、賛成は緑・反対は赤の印を付ける", async () => {
    const ep = await episode("【第3話】色", "2026-12-10T00:00:00Z", [["笑える", 2, 0]]);
    const html = await (await SELF.fetch(`${BASE}${ep.path}`)).text();
    expect(html).not.toContain("👍");
    expect(html).not.toContain("👎");
    expect(html).toMatch(/class="vote-up">賛成 2<\/button>/);
    expect(html).toMatch(/class="vote-down is-zero">反対 0<\/button>/);
  });
});

describe("⑤ 視界の名前", () => {
  it("4 つ目の視界は「本家の感想」で、レンズの見出しは「本家を除く」。「BOT の票」とは書かない", async () => {
    const ep = await episode("【第4話】名前", "2026-12-10T00:00:00Z", [["笑える", 1, 1], ["不穏", 1, 0]]);
    const html = await (await SELF.fetch(`${BASE}${ep.path}`)).text();
    expect(html).not.toContain("BOT の票");
    expect(html).toContain('data-lens-col="site"><span>本家を<wbr>除く</span>');
    const on = await (await SELF.fetch(`${BASE}${ep.path}?nobot=1`)).text();
    expect(on).toContain("本家の感想: <strong>除く</strong>");
    expect(on).not.toContain("BOT の票");
  });
});

describe("⑦「その他」は最後", () => {
  it("票の行では「その他」を、票がいちばん多くても最後に灰色で出す", async () => {
    const ep = await episode("【第5話】その他", "2026-12-10T00:00:00Z", [["その他", 9, 1], ["笑える", 4, 1], ["不穏", 2, 1]]);
    const html = await (await SELF.fetch(`${BASE}${ep.path}`)).text();
    const rows = [...html.matchAll(/<article class="([^"]+)"(?:(?!<h3>)[\s\S])*<h3>([^<]+)<\/h3>/g)].map((m) => [m[2], m[1]]);
    expect(rows).toEqual([["笑える", "tag-row is-lead"], ["不穏", "tag-row"], ["その他", "tag-row is-other"]]);
  });
});

describe("⑥ トップ", () => {
  it("話は「漫画の新しい話」にだけ出し、カードに上位の感想 3 つ（その他を除く）と票の総数を載せる", async () => {
    const ep = await episode("【第6話】カード", "2026-12-11T00:00:00Z", [["その他", 9, 1], ["笑える", 5, 1], ["不穏", 3, 1], ["熱い展開", 1, 1]]);
    await SELF.fetch(`${BASE}/api/entities`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9" },
      body: JSON.stringify({ title: "漫画でないページ", summary: "一覧に残る" }),
    });
    const html = await (await SELF.fetch(`${BASE}/`)).text();
    expect(html.split(ep.path).length - 1).toBe(2); // ヒーローといちばん上のカードの 2 か所だけ（下の一覧には出さない）
    const card = html.slice(html.indexOf('<article class="episode-card">'));
    expect([...card.slice(0, card.indexOf("</article>")).matchAll(/"mini-text">([^<]+)<\/span><b>(\d+)</g)].map((m) => `${m[1]} ${m[2]}`)).toEqual(["笑える 5", "不穏 3", "熱い展開 1"]);
    expect(card.slice(0, card.indexOf("</article>"))).not.toContain("その他");
    expect(card).toContain("・ 18 票");
    expect(html).toContain("そのほかのページ");
  });

  it("「漫画の新しい話」は票が入った話だけ。もっと新しくても票の無い話は出さない（D-038 から /manga にも出ない）", async () => {
    const voted = await episode("【第9話】票あり", "2026-12-13T00:00:00Z", [["笑える", 1, 1]]);
    const fresh = await episode("【第10話】票なし", "2026-12-20T00:00:00Z", []);
    const html = await (await SELF.fetch(`${BASE}/`)).text();
    expect(html).toContain("漫画の新しい話");
    expect(html.indexOf("漫画の新しい話")).toBeLessThan(html.indexOf("そのほかのページ"));
    expect(html).toContain(`href="${voted.path}"`);
    expect(html).not.toContain(`href="${fresh.path}"`);
    const index = await (await SELF.fetch(`${BASE}/manga`)).text();
    expect(index).toContain(`href="${voted.path}"`);
    expect(index).not.toContain(`href="${fresh.path}"`);
  });

  it("ヒーローの右は、いちばん票の多い話の実際の数（例のデモでなく）", async () => {
    await episode("【第7話】少ない", "2026-12-12T00:00:00Z", [["笑える", 2, 1]]);
    const big = await episode("【第8話】多い", "2026-12-01T00:00:00Z", [["その他", 10, 1], ["不穏", 15, 1]]);
    const html = await (await SELF.fetch(`${BASE}/`)).text();
    const hero = html.slice(html.indexOf('class="hero-top"'), html.indexOf("</a>", html.indexOf('class="hero-top"')));
    expect(hero).toContain(`href="${big.path}"`);
    expect(hero).toContain("いちばん票の多い話 ・ 25 票");
    expect(hero.indexOf("不穏")).toBeLessThan(hero.indexOf("その他"));
    expect(html).not.toContain('class="hero-demo"');
    expect(html).toMatch(/いまは \d+ 話・\d+ 票。/);
  });
});
