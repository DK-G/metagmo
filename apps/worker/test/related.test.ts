import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { createEpisode, getWork, listSources, type FeedItem } from "../src/manga";
import { runDaily } from "../src/cron";
import { authorNames, isBotUserAgent, isCloudNetwork, jstDay, purgeOldViews } from "../src/related";
import { markWorkImported } from "./listed";

// Q-024 サイト内の周回: (a) 前の話・次の話 (b) 同じ作者の作品 (c) ほかの人はこんなページも見ています。

const BASE = "https://example.com";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

let seq = 0;

async function setupWork(author: string | null, title = "作品") {
  seq++;
  const source = `rs${seq}`;
  const work = `rw${seq}-00001`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO manga_sources (id, name, site_url, terms_url, terms_marker) VALUES (?, 'マガポケ', 'https://pocket.example/', 'https://pocket.example/terms', 'x')",
    ).bind(source),
    env.DB.prepare(
      "INSERT INTO manga_works (id, source_id, source_title_id, title, author, title_url, feed_url) VALUES (?, ?, '00001', ?, ?, 'https://pocket.example/title/00001', 'https://feed.example/x.xml')",
    ).bind(work, source, `${title}${seq}`, author),
  ]);
  const src = (await listSources(env)).find((s) => s.id === source)!;
  const w = (await getWork(env, work))!;
  // imported: 本家の票が入った扱いにする（D-038 でサイトの中に出る）。false なら票の来ていない作りたての話。
  const add = async (guid: string, epTitle: string, publishedAt: string, { imported = true } = {}) => {
    const item: FeedItem = { title: epTitle, link: `https://pocket.example/episode/${guid}`, guid, publishedAt, author: null };
    await createEpisode(env, src, w, item);
    if (imported) await markWorkImported(work);
  };
  return { work, title: w.title, add };
}

const page = (path: string, ip?: string, ua = BROWSER) =>
  SELF.fetch(`${BASE}${path}`, { headers: { ...(ip ? { "CF-Connecting-IP": ip } : {}), "User-Agent": ua } });

describe("(b) 作者欄から名前を取り出す", () => {
  it("2026-12-05 のマガポケの RSS の形（役/名前の連名・空白なしの続き）を分ける", () => {
    expect(authorNames("作画/石沢庸介 原作/謙虚なサークル キャラクター原案/メル。")).toEqual(["石沢庸介", "謙虚なサークル", "メル。"]);
    expect(authorNames("漫画/伊藤雀 原作/御子柴奈々キャラクター原案/餃子ぬこ")).toEqual(["伊藤雀", "御子柴奈々", "餃子ぬこ"]);
    expect(authorNames("原作/海空りく 漫画/西田拓矢")).toEqual(["海空りく", "西田拓矢"]);
    expect(authorNames("三香見サカ")).toEqual(["三香見サカ"]);
    expect(authorNames(null)).toEqual([]);
  });
});

describe("(a) 作品でしばる: 前の話・次の話", () => {
  it("真ん中の話には前と次、最初の話には次だけ。ほかの新しい話も並ぶ", async () => {
    const w = await setupWork("作者A");
    await w.add("100001", "第1話", "2026-11-01T00:00:00.000Z");
    await w.add("100002", "第2話", "2026-11-08T00:00:00.000Z");
    await w.add("100003", "第3話", "2026-11-15T00:00:00.000Z");
    await w.add("100004", "第4話", "2026-11-22T00:00:00.000Z");

    const mid = await (await page(`/manga/${w.work}/100002`)).text();
    expect(mid).toContain(`← 前の話 <a href="/manga/${w.work}/100001">第1話</a>`);
    expect(mid).toContain(`次の話 <a href="/manga/${w.work}/100003">第3話</a> →`);
    expect(mid).toContain(`<li><a href="/manga/${w.work}/100004">第4話</a></li>`);
    expect(mid).toContain(`<a href="/manga/${w.work}">話の一覧へ</a>`);

    const first = await (await page(`/manga/${w.work}/100001`)).text();
    expect(first).not.toContain("← 前の話");
    expect(first).toContain(`次の話 <a href="/manga/${w.work}/100002">第2話</a> →`);
  });

  it("話が 1 つだけの作品には帯を出さない", async () => {
    const w = await setupWork("作者B");
    await w.add("200001", "第1話", "2026-11-01T00:00:00.000Z");
    const body = await (await page(`/manga/${w.work}/200001`)).text();
    expect(body).not.toContain("のほかの話");
  });
});

describe("(a) D-038: 本家の票の来ていない話は前後にも出さない", () => {
  it("票の来ていない次の話は飛ばし、ほかの新しい話にも並べない。同じ作者の作品の「新しい話」も票の入った話", async () => {
    const w = await setupWork("作者D");
    const other = await setupWork("作者D", "同じ作者");
    await w.add("500001", "第1話", "2026-11-01T00:00:00.000Z");
    await w.add("500002", "第2話", "2026-11-08T00:00:00.000Z", { imported: false });
    await other.add("500101", "第5話", "2026-11-01T00:00:00.000Z");
    await other.add("500102", "第6話", "2026-11-08T00:00:00.000Z", { imported: false });
    const first = await (await page(`/manga/${w.work}/500001`)).text();
    expect(first).not.toContain("500002");
    expect(first).not.toContain("次の話");
    expect(first).toContain(`新しい話: <a href="/manga/${other.work}/500101">第5話</a>`);
    expect(first).not.toContain("500102");
  });
});

describe("(b) 作者でしばる: 同じ作者の作品", () => {
  it("名前が 1 つでも重なる作品を、話のページと作品のページに出す。重ならない作品は出さない", async () => {
    const a = await setupWork("原作/海空りく 漫画/西田拓矢", "錬金術士");
    const b = await setupWork("海空りく", "別の作品");
    const c = await setupWork("ほかの人", "関係ない作品");
    await a.add("300001", "第1話", "2026-11-01T00:00:00.000Z");
    await b.add("300101", "第9話", "2026-11-20T00:00:00.000Z");

    const ep = await (await page(`/manga/${a.work}/300001`)).text();
    expect(ep).toContain("同じ作者の作品");
    expect(ep).toContain(`<a href="/manga/${b.work}">${b.title}</a>（海空りく）`);
    expect(ep).toContain(`新しい話: <a href="/manga/${b.work}/300101">第9話</a>`);
    expect(ep).not.toContain(c.title);

    const workPage = await (await page(`/manga/${b.work}`)).text();
    expect(workPage).toContain(`<a href="/manga/${a.work}">${a.title}</a>（海空りく）`);
  });

  it("作者欄が空の作品には出さない", async () => {
    const a = await setupWork(null);
    const body = await (await page(`/manga/${a.work}`)).text();
    expect(body).not.toContain("同じ作者の作品");
  });
});

describe("(c) ほかの人はこんなページも見ています", () => {
  async function entities(...ids: string[]) {
    await env.DB.batch(
      ids.map((id) => env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES (?, ?, '要約')").bind(id, `ページ${id}`)),
    );
  }
  const viewsOf = async (id: string) =>
    (await env.DB.prepare("SELECT COUNT(*) AS n FROM page_views WHERE entity_id = ?").bind(id).first<{ n: number }>())!.n;

  it("同じ人が同じ日に何度開いても 1 行。IP も cookie も残さない", async () => {
    await entities("cv-one");
    const res = await page("/p/cv-one", "203.0.113.1");
    expect(res.headers.get("Set-Cookie")).toBeNull();
    await page("/p/cv-one", "203.0.113.1");
    expect(await viewsOf("cv-one")).toBe(1);
    const row = (await env.DB.prepare("SELECT day, visitor FROM page_views WHERE entity_id = 'cv-one'").first<{ day: string; visitor: string }>())!;
    expect(row.visitor).toMatch(/^[0-9a-f]{32}$/);
    expect(row.visitor).not.toContain("203.0.113.1");
    expect(row.day).toBe(jstDay(new Date()));
  });

  it("クローラーと、接続元の分からない要求は記録しない", async () => {
    await entities("cv-bot");
    await page("/p/cv-bot", "203.0.113.2", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)");
    await page("/p/cv-bot", "203.0.113.3", "");
    await page("/p/cv-bot");
    expect(await viewsOf("cv-bot")).toBe(0);
    expect(isBotUserAgent("Twitterbot/1.0")).toBe(true);
    expect(isBotUserAgent(BROWSER)).toBe(false);
  });

  it("ブラウザを装う取得（2019 年の iPhone）とクラウドからの接続は記録しない（2026-12-06 本番の 55 人中 54 人）", async () => {
    await entities("cv-fake");
    const fakeIphone =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 13_2_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.0.3 Mobile/15E148 Safari/604.1";
    await page("/p/cv-fake", "203.0.113.4", fakeIphone);
    await SELF.fetch(`${BASE}/p/cv-fake`, {
      headers: { "CF-Connecting-IP": "203.0.113.5", "User-Agent": BROWSER },
      cf: { asn: 132203 },
    });
    expect(await viewsOf("cv-fake")).toBe(0);

    // 家の回線（AS 番号がクラウドでない）からの同じブラウザは記録する
    await SELF.fetch(`${BASE}/p/cv-fake`, {
      headers: { "CF-Connecting-IP": "203.0.113.6", "User-Agent": BROWSER },
      cf: { asn: 2516 },
    });
    expect(await viewsOf("cv-fake")).toBe(1);
    expect(isCloudNetwork(16509)).toBe(true);
    expect(isCloudNetwork(undefined)).toBe(false);
  });

  it("3 人以上がいっしょに見たページだけ出す（2 人では出さない）", async () => {
    await entities("cv-a", "cv-b", "cv-c");
    for (const ip of ["198.51.100.1", "198.51.100.2", "198.51.100.3"]) {
      await page("/p/cv-a", ip);
      await page("/p/cv-b", ip);
    }
    for (const ip of ["198.51.100.1", "198.51.100.2"]) await page("/p/cv-c", ip);

    const body = await (await page("/p/cv-a")).text();
    expect(body).toContain("ほかの人はこんなページも見ています");
    expect(body).toContain('<a href="/p/cv-b">ページcv-b</a>');
    expect(body).not.toContain('href="/p/cv-c"');
    expect(body).toContain('<a href="/about#views">数え方</a>');

    // 2 人しか見ていない組だけのページには、帯そのものを出さない。
    expect(await (await page("/p/cv-c")).text()).not.toContain("ほかの人はこんなページも見ています");
  });

  it("漫画の話は /manga/<作品>/<話> の形でリンクする（題は作品名を含む）", async () => {
    const w = await setupWork("作者C");
    await w.add("400001", "第1話", "2026-11-01T00:00:00.000Z");
    await entities("cv-m");
    for (const ip of ["192.0.2.1", "192.0.2.2", "192.0.2.3"]) {
      await page("/p/cv-m", ip);
      await page(`/manga/${w.work}/400001`, ip);
    }
    const body = await (await page("/p/cv-m")).text();
    expect(body).toContain(`<a href="/manga/${w.work}/400001">${w.title} 第1話</a>`);
  });

  it("90 日より古い記録は毎日の Cron で消す", async () => {
    await entities("cv-old");
    const now = new Date("2026-12-05T16:00:00.000Z");
    await env.DB.batch([
      env.DB.prepare("INSERT INTO page_views (day, visitor, entity_id) VALUES ('2026-08-01', 'old', 'cv-old')"),
      env.DB.prepare("INSERT INTO page_views (day, visitor, entity_id) VALUES ('2026-12-01', 'new', 'cv-old')"),
    ]);
    const report = await runDaily(env, now, { fetch: (async () => new Response("", { status: 404 })) as typeof fetch, fetchers: {} });
    expect(report.viewsPurged).toBeGreaterThanOrEqual(1);
    expect(await viewsOf("cv-old")).toBe(1);
    expect(await purgeOldViews(env, now)).toBe(0);
  });

  it("/about に閲覧の記録の説明がある", async () => {
    const body = await (await SELF.fetch(`${BASE}/about`)).text();
    expect(body).toContain('<h2 id="views">');
    expect(body).toContain("cookie は使いません");
  });
});
