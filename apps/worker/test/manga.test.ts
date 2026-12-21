import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { productionDeps, runDaily } from "../src/cron";
import { TAG_VOCAB, parseFeed, parseMgpkSeries, type MangaEpisode } from "../src/manga";
import { renderBuyLinks, roughCount } from "../src/manga-lead";
import { episodeLabel } from "../src/manga-pages";
import { markImported, markWorkImported } from "./listed";
import { SITE_FOOTER } from "../src/site-pages";
import { CLASSIFIER_MODEL, claudeClassifier, type Classifier, type CommentFetcher } from "../src/manga-comments";

// D-021: 漫画の区画。公式 RSS から話のページを作り、一週間後に本家の感想を分類して票にする（取り込みは出どころ付き）。

const BASE = "https://example.com";
const NOW = new Date("2026-12-05T16:00:00.000Z"); // 12-06 01:00 JST
const MARKER = "2025年5月25日（現規約";

let seq = 0;

/** テストごとに別の取得元と作品を作る（同じファイルの中で表を共有するため）。 */
async function setup(opts: { comments?: boolean } = {}) {
  seq++;
  const source = `src${seq}`;
  const work = `w${seq}-01524`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO manga_sources (id, name, site_url, terms_url, terms_marker, comments_enabled) VALUES (?, 'マガポケ', 'https://pocket.example/', ?, ?, ?)",
    ).bind(source, `https://pocket.example/terms/${source}`, MARKER, opts.comments ? 1 : 0),
    env.DB.prepare(
      "INSERT INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url) VALUES (?, ?, '01524', ?, 'https://pocket.example/title/01524', ?)",
    ).bind(work, source, `作品${seq}`, `https://feed.example/${work}.xml`),
  ]);
  return { source, work };
}

const item = (guid: string, title: string, pubDate: string, author = "作者さん") => `<item>
  <title>${title}</title>
  <link>https://pocket.example/title/01524/episode/${guid}</link>
  <guid isPermalink="false">${guid}</guid>
  <pubDate>${pubDate}</pubDate>
  <description>作品</description>
  <author>${author}</author>
</item>`;

const feed = (...items: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>マガポケ（作品）</title>
${items.join("\n")}
</channel></rss>`;

/** 外向きの通信の代役。URL ごとに本文を返す。呼ばれた URL を記録する。 */
function fakeFetch(routes: Record<string, string | number>) {
  const calls: string[] = [];
  const fn = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    const body = routes[url];
    if (body === undefined) return new Response("not found", { status: 404 });
    if (typeof body === "number") return new Response("err", { status: body });
    return new Response(body, { status: 200 });
  }) as typeof fetch;
  return { fn, calls };
}

const noFetchers = {};

async function episodeOf(work: string, guid: string) {
  return env.DB.prepare("SELECT * FROM manga_episodes WHERE work_id = ? AND source_episode_id = ?")
    .bind(work, guid)
    .first<MangaEpisode>();
}

describe("parseFeed", () => {
  it("item の題・リンク・guid・日時・作者を読み、文字参照を戻す", () => {
    const items = parseFeed(
      feed(item("447433", "【第208話】厳しさ&amp;優しさ", "Thu, 03 Dec 2026 00:00:00 +0900"), "<item><title>欠け</title></item>"),
    );
    expect(items).toEqual([
      {
        title: "【第208話】厳しさ&優しさ",
        link: "https://pocket.example/title/01524/episode/447433",
        guid: "447433",
        publishedAt: "2026-12-02T15:00:00.000Z",
        author: "作者さん",
      },
    ]);
  });
});

describe("毎日の流れ: 話のページを作る", () => {
  it("公開して間もない話だけ作り、古い話と宣伝・休載のお知らせは作らない。二度目は作らない", async () => {
    const { work } = await setup();
    const xml = feed(
      item("900001", "【第208話】新しい話", "Thu, 03 Dec 2026 00:00:00 +0900"),
      item("900002", "【単行本宣伝話】", "Thu, 03 Dec 2026 00:00:00 +0900"),
      item("900004", "【休載のお知らせ】", "Thu, 03 Dec 2026 00:00:00 +0900"),
      item("900003", "【第200話】古い話", "Thu, 01 Oct 2026 00:00:00 +0900"),
    );
    const { fn } = fakeFetch({ [`https://feed.example/${work}.xml`]: xml });
    const first = await runDaily(env, NOW, { fetch: fn, fetchers: noFetchers });
    expect(first.created).toBe(1);
    expect(await episodeOf(work, "900002")).toBeNull();
    expect(await episodeOf(work, "900004")).toBeNull();
    expect(await episodeOf(work, "900003")).toBeNull();

    const ep = await episodeOf(work, "900001");
    expect(ep).not.toBeNull();
    expect(ep!.published_at).toBe("2026-12-02T15:00:00.000Z");
    expect(ep!.comments_due_at).toBe("2026-12-09T15:00:00.000Z");
    expect(ep!.comments_done_at).toBeNull();

    const fact = await env.DB.prepare("SELECT content, source_url, source_type, status FROM facts WHERE entity_id = ?")
      .bind(ep!.entity_id)
      .first();
    expect(fact).toEqual({
      content: "マガポケで2026年12月3日に公開された。",
      source_url: "https://pocket.example/title/01524/episode/900001",
      source_type: "公式",
      status: "approved",
    });
    const tags = await env.DB.prepare("SELECT COUNT(*) AS n FROM tags WHERE entity_id = ?").bind(ep!.entity_id).first<{ n: number }>();
    expect(tags!.n).toBe(TAG_VOCAB.length);
    const author = await env.DB.prepare("SELECT author FROM manga_works WHERE id = ?").bind(work).first<{ author: string }>();
    expect(author!.author).toBe("作者さん");

    const again = await runDaily(env, NOW, { fetch: fn, fetchers: noFetchers });
    expect(again.created).toBe(0);
  });

  it("本番の依存（本物の fetch）で外へ出られる。テストでは外向きの通信の代役が 502 を返す", async () => {
    const { work } = await setup();
    const report = await runDaily(env, NOW, productionDeps());
    expect(report.feedErrors).toContain(`${work}: 502`);
  });

  it("RSS が読めなかった作品は記録して、ほかの作品を続ける", async () => {
    const { work } = await setup();
    const { fn } = fakeFetch({ [`https://feed.example/${work}.xml`]: 503 });
    const report = await runDaily(env, NOW, { fetch: fn, fetchers: noFetchers });
    expect(report.feedErrors).toContain(`${work}: 503`);
  });
});

describe("毎日の流れ: 連載一覧の全作品を見る（D-034）", () => {
  const found = (id: string, title = `見つけた作品${id}`) => ({
    source_title_id: id,
    title,
    title_url: `https://pocket.example/title/${id}`,
    feed_url: `https://feed.example/found-${id}.xml`,
  });

  it("直近 2 日に話が出た作品だけ登録して話のページを作る。古い話だけ・宣伝だけの作品と、登録済みの作品は増やさない", async () => {
    const { source, work } = await setup();
    const lister = async () => [
      found("70001", "新しい話のある作品"),
      found("70002"),
      found("70003"),
      { ...found("01524"), feed_url: "https://feed.example/never.xml" },
    ];
    const { fn, calls } = fakeFetch({
      [`https://feed.example/${work}.xml`]: feed(item("910101", "【第1話】登録済み", "Sat, 05 Dec 2026 00:00:00 +0900")),
      "https://feed.example/found-70001.xml": feed(
        item("910201", "【第9話】昨日の話", "Sat, 05 Dec 2026 00:00:00 +0900", "見つけた作者"),
        item("910202", "【第8話】三日前の話", "Thu, 03 Dec 2026 00:00:00 +0900"),
      ),
      "https://feed.example/found-70002.xml": feed(item("910301", "【第5話】三日前の話", "Thu, 03 Dec 2026 00:00:00 +0900")),
      "https://feed.example/found-70003.xml": feed(item("910401", "【単行本宣伝話】", "Sat, 05 Dec 2026 00:00:00 +0900")),
    });
    const report = await runDaily(env, NOW, { fetch: fn, fetchers: noFetchers, listers: { [source]: lister } });
    expect(report.worksAdded).toBe(1);
    expect(report.created).toBe(2);
    expect(calls).not.toContain("https://feed.example/never.xml");

    const added = await env.DB.prepare("SELECT id, title, author, title_url, feed_url FROM manga_works WHERE source_id = ? AND source_title_id = '70001'")
      .bind(source)
      .first();
    expect(added).toEqual({
      id: `${source}-70001`,
      title: "新しい話のある作品",
      author: "見つけた作者",
      title_url: "https://pocket.example/title/70001",
      feed_url: "https://feed.example/found-70001.xml",
    });
    expect(await episodeOf(`${source}-70001`, "910201")).not.toBeNull();
    expect(await episodeOf(`${source}-70001`, "910202")).toBeNull();
    const others = await env.DB.prepare("SELECT COUNT(*) AS n FROM manga_works WHERE source_id = ? AND source_title_id IN ('70002', '70003')")
      .bind(source)
      .first<{ n: number }>();
    expect(others!.n).toBe(0);

    const again = await runDaily(env, NOW, { fetch: fn, fetchers: noFetchers, listers: { [source]: lister } });
    expect(again.worksAdded).toBe(0);
    expect(again.created).toBe(0);
  });

  it("連載一覧が読めなくても記録して、登録済みの作品は続ける", async () => {
    const { source, work } = await setup();
    const { fn } = fakeFetch({
      [`https://feed.example/${work}.xml`]: feed(item("910501", "【第2話】登録済み", "Sat, 05 Dec 2026 00:00:00 +0900")),
    });
    const lister = async () => {
      throw new Error("一覧 503");
    };
    const report = await runDaily(env, NOW, { fetch: fn, fetchers: noFetchers, listers: { [source]: lister } });
    expect(report.feedErrors).toContain(`${source} の連載一覧: 一覧 503`);
    expect(report.created).toBe(1);
  });

  it("12-18 01:00 の 1 回だけ、12-15 0 時に出た話まで拾う（作品の登録も話のページも）。前後の回は今までの窓", async () => {
    const BACKFILL_RUN = new Date("2026-12-17T16:00:00.000Z"); // 12-18 01:00 JST
    const NEXT_RUN = new Date("2026-12-18T16:00:00.000Z"); // 12-19 01:00 JST
    const { source, work } = await setup();
    // 12-17 01:00 に自動で入れた作品（下限は 12-15 01:00 で、12-15 0 時の話を外していた）。
    await env.DB.prepare("UPDATE manga_works SET created_at = '2026-12-16T16:00:56.000Z' WHERE id = ?").bind(work).run();
    const lister = async () => [found("71001"), found("71002")];
    const routes = {
      [`https://feed.example/${work}.xml`]: feed(
        item("920101", "【第3話】12-15 の話", "Tue, 15 Dec 2026 00:00:00 +0900"),
        item("920102", "【第2話】12-14 の話", "Mon, 14 Dec 2026 00:00:00 +0900"),
      ),
      // 12-15 にだけ話が出た作品（12-16・12-17 には出ていない）。
      "https://feed.example/found-71001.xml": feed(item("920201", "【第7話】12-15 の話", "Tue, 15 Dec 2026 00:00:00 +0900")),
      "https://feed.example/found-71002.xml": feed(item("920301", "【第4話】12-14 の話", "Mon, 14 Dec 2026 00:00:00 +0900")),
    };
    const { fn } = fakeFetch(routes);
    const report = await runDaily(env, BACKFILL_RUN, { fetch: fn, fetchers: noFetchers, listers: { [source]: lister } });
    expect(report.worksAdded).toBe(1);
    expect(report.created).toBe(2);
    expect(await episodeOf(work, "920101")).not.toBeNull();
    expect(await episodeOf(work, "920102")).toBeNull();
    expect(await episodeOf(`${source}-71001`, "920201")).not.toBeNull();
    expect(await episodeOf(`${source}-71002`, "920301")).toBeNull();

    // 次の回は今までの窓に戻る: 12-15 にだけ話が出た作品は、まだ登録していなければ入れない。
    const other = await setup();
    const later = fakeFetch({
      [`https://feed.example/${other.work}.xml`]: feed(),
      "https://feed.example/found-71001.xml": routes["https://feed.example/found-71001.xml"],
    });
    const next = await runDaily(env, NEXT_RUN, { fetch: later.fn, fetchers: noFetchers, listers: { [other.source]: async () => [found("71001")] } });
    expect(next.worksAdded).toBe(0);
  });
});

describe("parseMgpkSeries", () => {
  it("曜日の欄から作品の番号・題・RSS の URL を拾い、2 つの欄にある作品は 1 つにする", () => {
    const li = (id: string, ep: string, title: string) =>
      `<li class="c-series-items__item" style="display:block;"><a href="/title/${id}/episode/${ep}" class="c-series-item"><div class="c-series-item__detail"><h3 class="c-series-item__ttl">${title}</h3></div></a></li>`;
    const html = `<div id="monday" class="p-series__sec"><ul>${li("02229", "377650", "ヤニねこ")}${li("01330", "1", "A&amp;B")}</ul></div>
<div id="thursday" class="p-series__sec"><ul>${li("02229", "377650", "ヤニねこ")}</ul></div>`;
    expect(parseMgpkSeries(html)).toEqual([
      {
        source_title_id: "02229",
        title: "ヤニねこ",
        title_url: "https://pocket.shonenmagazine.com/title/02229",
        feed_url: "https://mgpk-cdn.magazinepocket.com/static/rss/2229/feed.xml",
      },
      {
        source_title_id: "01330",
        title: "A&B",
        title_url: "https://pocket.shonenmagazine.com/title/01330",
        feed_url: "https://mgpk-cdn.magazinepocket.com/static/rss/1330/feed.xml",
      },
    ]);
  });
});

describe("話のページ・作品のページ・/manga", () => {
  async function oneEpisode() {
    const ids = await setup();
    const { fn } = fakeFetch({
      [`https://feed.example/${ids.work}.xml`]: feed(item("910001", "【第1話】はじまり", "Thu, 03 Dec 2026 00:00:00 +0900")),
    });
    await runDaily(env, NOW, { fetch: fn, fetchers: noFetchers });
    const ep = (await episodeOf(ids.work, "910001"))!;
    return { ...ids, ep };
  }

  it("/manga/<作品>/<話> は本体を出し、canonical はこの URL、感想の票が入るまで noindex", async () => {
    const { work } = await oneEpisode();
    const res = await SELF.fetch(`${BASE}/manga/${work}/910001`);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain(`<link rel="canonical" href="${BASE}/manga/${work}/910001">`);
    expect(body).toContain('<meta name="robots" content="noindex">');
    // 2026-12-14 ミニマル案: 票の出どころの説明は、本家の感想の票が入るまで出さない（一週間後の約束も出さない）。
    expect(body).not.toContain("一週間後");
    expect(body).not.toContain("このサイトで入った分");
    expect(body).toMatch(new RegExp(`<p class="entity-links"><a href="https://[^"]+" rel="noopener" target="_blank">マガポケで読む ↗</a><a href="/manga/${work}">話の一覧</a></p>`));
    expect(body).toContain("神回");
    // 2026-12-13 点検 ②: 大見出しは話名だけ、作品名は上の小さいリンク。<title> は全部の名前のまま。
    expect(body).toContain("<h1>【第1話】はじまり</h1>");
    expect(body).toMatch(new RegExp(`<a class="entity-kicker" href="/manga/${work}">作品\\d+</a>`));
    expect(body).toMatch(/<title>作品\d+ 【第1話】はじまり 感想 \| メタグモ<\/title>/);
    expect(body).toMatch(/<meta name="description" content="[^"]*読んだ人の感想をタグの票で見られます。">/);
    // 2026-12-14: 話の題・作者・公開媒体・公開日はファクトへ。見出しの下の 1 行は無くし、取り込みの公式のファクトは重なるので出さない。
    expect(body).not.toContain("作者さん ・ マガポケ");
    const labels = [...body.matchAll(/<span class="fact-label">([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(labels).toEqual(["話の題", "作者", "公開媒体", "公開日"]);
    expect(body).toMatch(/<p>作品\d+ 【第1話】はじまり<\/p>/);
    expect(body).toContain("<p>作者さん</p>");
    expect(body).toContain("<p>マガポケ</p>");
    expect(body).toContain("<p>2026年12月3日</p>");
    expect(body).not.toContain("に公開された。");
  });

  it("収集した件数のファクト（mf-）は「本家のコメントの件数」の項目名で畳む", async () => {
    const { work } = await oneEpisode();
    const ep = await env.DB.prepare("SELECT entity_id FROM manga_episodes WHERE work_id = ?").bind(work).first<{ entity_id: string }>();
    await env.DB.prepare("INSERT INTO facts (id, entity_id, content, source_url, source_type, status) VALUES (?, ?, ?, 'https://p', '一次', 'approved')")
      .bind("mf-test-1", ep!.entity_id, "マガポケのコメント欄は2026年12月13日 16時ごろの時点で712 件。")
      .run();
    const body = await (await SELF.fetch(`${BASE}/manga/${work}/910001`)).text();
    expect(body).toContain('<span class="fact-label">本家のコメントの件数</span>');
    // 票が 0 の話は感想の見出しの横にそう出し、③ 0 票のタグは行でなくボタン群に入る。
    expect(body).toContain('<div class="panel-count">まだ票がありません</div>');
    expect(body).not.toContain('<article class="tag-row"');
    expect(body).toContain('aria-label="票のないタグ"');
  });

  it("感想の取り込みが動いている取得元でも、一週間後の約束は出さない（2026-12-14 ミニマル案）", async () => {
    const ids = await setup({ comments: true });
    const { fn } = fakeFetch({
      [`https://feed.example/${ids.work}.xml`]: feed(item("910002", "【第2話】つづき", "Thu, 03 Dec 2026 00:00:00 +0900")),
    });
    await runDaily(env, NOW, { fetch: fn, fetchers: noFetchers });
    const body = await (await SELF.fetch(`${BASE}/manga/${ids.work}/910002`)).text();
    expect(body).not.toContain("一週間後");
    expect(body).toContain('<div class="panel-count">まだ票がありません</div>');
  });

  it("/p/:id は /manga/<作品>/<話> へ 301 で移り、視界の値を持っていく", async () => {
    const { work, ep } = await oneEpisode();
    const res = await SELF.fetch(`${BASE}/p/${encodeURIComponent(ep.entity_id)}?nobot=1`, { redirect: "manual" });
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe(`/manga/${work}/910001?nobot=1`);
  });

  it("作品のページは話の一覧を出す。紹介 ID が空なら単行本のボタンを出さない", async () => {
    const { work } = await oneEpisode();
    await markWorkImported(work);
    const res = await SELF.fetch(`${BASE}/manga/${work}`);
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain(`href="/manga/${work}/910001"`);
    expect(body).toContain("【第1話】はじまり");
    expect(body).not.toContain('<span class="manga-pr">');
    // 票の入った話が無い作品では、感想の節を出さない。
    expect(body).not.toContain('<section class="prose-panel work-votes">');
    // M3（2026-12-19）: 検索語は「作品名＋話数」で、着くのは作品のページ。題と説明に一番新しい話を入れる。
    expect(body).toMatch(/<title>作品\d+ 第1話までの感想 \| メタグモ<\/title>/);
    expect(body).toMatch(/<meta name="description" content="[^"]*一番新しい話は【第1話】はじまり。[^"]*">/);
  });

  it("話数の呼び名は【】の中から取り、(2) などの枝番は外す。【】が無ければ付けない", () => {
    expect(episodeLabel("【第229話】ゲラ")).toBe("第229話");
    expect(episodeLabel("【第82話(2)】続き")).toBe("第82話");
    expect(episodeLabel("【＃12】題")).toBe("＃12");
    expect(episodeLabel("番外編")).toBeNull();
  });

  it("D-038: 本家の票が入るまで、話はサイトの中のどこにもリンクしない（URL を開けば noindex で見られる）", async () => {
    const { work, ep } = await oneEpisode();
    const path = `/manga/${work}/910001`;
    const linked = async () => {
      const pages = await Promise.all(["/", "/manga", `/manga/${work}`, "/manga/feed.xml", "/?q=はじまり"].map(async (p) => [p, await (await SELF.fetch(`${BASE}${p}`)).text()] as const));
      // 検索の結果は /p/<id> でリンクする（開くと /manga/... へ移る）ので、両方の形を見る。
      return pages.filter(([, body]) => body.includes(path) || body.includes(`/p/${ep.entity_id}`)).map(([p]) => p);
    };
    expect(await linked()).toEqual([]);
    const direct = await SELF.fetch(`${BASE}${path}`);
    expect(direct.status).toBe(200);
    expect(await direct.text()).toContain('<meta name="robots" content="noindex">');
    // 票が入った話の作品のページの題と説明は、出している話のうちの一番新しい話から作る。
    expect(await (await SELF.fetch(`${BASE}/manga/${work}`)).text()).toMatch(/<title>作品\d+ 感想 \| メタグモ<\/title>/);

    await markImported(ep.entity_id);
    const after = await linked();
    expect(after).toEqual(expect.arrayContaining(["/manga", `/manga/${work}`, "/manga/feed.xml", "/?q=はじまり"]));
    expect(after).not.toContain("/"); // トップは票そのものが入った話だけ（2026-12-17）
  });

  it("D-038: 作って 3 日たっても票が来ない話は、noindex のままサイトの中に出す", async () => {
    const { work, ep } = await oneEpisode();
    const path = `/manga/${work}/910001`;
    const back = (days: number) =>
      env.DB.prepare(`UPDATE manga_episodes SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${days} days') WHERE entity_id = ?`).bind(ep.entity_id).run();
    const workLoc = `<loc>${BASE}/manga/${work}</loc>`;
    await back(2.9);
    expect(await (await SELF.fetch(`${BASE}/manga/${work}`)).text()).not.toContain(path);
    // 作品のページはまだ変わっていないので、sitemap の lastmod も付けない（作った日を書くと、変わっていないのに変わったと言うことになる）。
    expect(await (await SELF.fetch(`${BASE}/sitemap.xml`)).text()).toContain(`${workLoc}</url>`);
    await back(3.1);
    expect(await (await SELF.fetch(`${BASE}/manga/${work}`)).text()).toContain(path);
    // 出した日（作った日時＋3 日 = 0.1 日前）を lastmod に書く。
    const shownDay = new Date(Date.now() - 0.1 * 86_400_000).toISOString().slice(0, 10);
    expect(await (await SELF.fetch(`${BASE}/sitemap.xml`)).text()).toContain(`${workLoc}<lastmod>${shownDay}</lastmod></url>`);
    expect(await (await SELF.fetch(`${BASE}/manga`)).text()).toContain(path);
    expect(await (await SELF.fetch(`${BASE}${path}`)).text()).toContain('<meta name="robots" content="noindex">');
  });

  it("無い作品・話は 404", async () => {
    expect((await SELF.fetch(`${BASE}/manga/nope`)).status).toBe(404);
    expect((await SELF.fetch(`${BASE}/manga/nope/1`)).status).toBe(404);
  });
});

describe("単行本のリンク", () => {
  it("ID があれば PR の印と紹介 ID 付きのリンクだけを出す（Amazon の決まった表記は全ページの足元）", () => {
    const html = renderBuyLinks("薫る花は凛と咲く", { AMAZON_ASSOCIATE_TAG: "abc-22", RAKUTEN_AFFILIATE_ID: "1.2.3.4" });
    expect(html).toContain('<span class="manga-pr">PR</span>');
    expect(html).toContain("tag=abc-22");
    expect(html).toContain('rel="sponsored noopener"');
    expect(html).toContain("https://hb.afl.rakuten.co.jp/hgc/1.2.3.4/?pc=");
    expect(html).not.toContain("紹介料");
    expect(html).not.toContain("アソシエイト");
    expect(SITE_FOOTER).toContain("Amazonのアソシエイトとして、メタグモは適格販売により収入を得ています。");
  });

  it("どちらも空なら何も出さない", () => {
    expect(renderBuyLinks("作品", { AMAZON_ASSOCIATE_TAG: "", RAKUTEN_AFFILIATE_ID: undefined })).toBe("");
  });
});

describe("毎日の流れ: 一週間後に本家の感想を票にする", () => {
  const LATER = new Date("2026-12-10T16:00:00.000Z");

  async function dueEpisode(opts: { comments: boolean }) {
    const ids = await setup(opts);
    const routes: Record<string, string | number> = {
      [`https://feed.example/${ids.work}.xml`]: feed(item("920001", "【第5話】話", "Thu, 03 Dec 2026 00:00:00 +0900")),
      [`https://pocket.example/terms/${ids.source}`]: `<p>${MARKER}）</p>`,
    };
    const net = fakeFetch(routes);
    await runDaily(env, NOW, { fetch: net.fn, fetchers: noFetchers });
    return { ...ids, routes, net, ep: (await episodeOf(ids.work, "920001"))! };
  }

  const sampleFetcher: CommentFetcher = async (ep) => ({
    texts: ["最高だった", "泣いた", "作者さんお疲れさま", "笑った", "泣ける"],
    total: 889,
    method: "likes_top",
    sourceUrl: `${ep.episode_url}#comment`,
    fetchedAt: "2026-12-10T16:00:00.000Z",
  });
  const fakeClassifier: Classifier = async (_title, texts) => ({
    labels: texts.map((t) => (t.includes("泣") ? "泣ける" : t.includes("笑") ? "笑える" : t.includes("最高") ? "神回" : null)),
    model: "fake-model",
  });

  it("1 コメント = 最大 1 票で、出どころ付きの BOT の票として入れる。ページは検索に載り、出どころを書く", async () => {
    const { source, work, net, ep } = await dueEpisode({ comments: true });
    const report = await runDaily(env, LATER, { fetch: net.fn, fetchers: { [source]: sampleFetcher }, classifier: fakeClassifier });
    expect(report.imported).toBe(4);

    const imp = await env.DB.prepare("SELECT * FROM vote_imports WHERE entity_id = ?").bind(ep.entity_id).first<Record<string, unknown>>();
    expect(imp).toMatchObject({ source_id: source, method: "likes_top", model: "fake-model", sample_size: 5, total_comments: 889, votes: 4 });
    const { results: votes } = await env.DB.prepare(
      "SELECT t.tag_text, v.is_bot, v.import_id FROM votes v JOIN tags t ON t.id = v.tag_id WHERE t.entity_id = ? ORDER BY t.tag_text",
    )
      .bind(ep.entity_id)
      .all<{ tag_text: string; is_bot: number; import_id: string }>();
    expect(votes.map((v) => v.tag_text)).toEqual(["泣ける", "泣ける", "神回", "笑える"].sort());
    expect(votes.every((v) => v.is_bot === 1 && v.import_id === imp!.id)).toBe(true);
    expect((await episodeOf(work, "920001"))!.comments_done_at).not.toBeNull();

    const body = await (await SELF.fetch(`${BASE}/manga/${work}/920001`)).text();
    expect(body).not.toContain('<meta name="robots" content="noindex">');
    expect(body).toContain("いいねの多いコメント上位 5 件（その時点で 約 890 件）");
    expect(body).toContain("4 票として入れました");
    expect(body).toContain("元のコメント欄");
    // 2026-12-14 ミニマル案: 感想の見出しの横に「N 票・<取得元>のコメントを含む」。取り込みの中身はそこに畳む。
    expect(body).toContain('<div class="panel-count">4 票・<details class="count-about"><summary>マガポケのコメントを含む</summary>');
    expect(body).toContain('placeholder="例: 伏線回収、作画が神"');
    expect(body.indexOf("元のコメント欄")).toBeGreaterThan(body.indexOf('<details class="count-about">'));
    expect(body).not.toContain("本家の感想を除いて見るには");
    const sitemap = await (await SELF.fetch(`${BASE}/sitemap.xml`)).text();
    expect(sitemap).toContain(`<loc>${BASE}/manga/${work}/920001</loc>`);
    // 2026-12-19: 作品のページにも、票の入った一番新しい話の感想と、説明文の 1 文を出す。
    const workBody = await (await SELF.fetch(`${BASE}/manga/${work}`)).text();
    const latest = workBody.slice(workBody.indexOf('<section class="prose-panel work-votes">'));
    expect(latest).toContain(`<h2>${ep.title} の感想</h2>`);
    expect(latest.slice(0, latest.indexOf("</section>"))).toContain('<span class="mini-text">泣ける</span><b>2</b>');
    expect(latest).toContain(`<a href="/manga/${work}/920001">この話のページで票を入れる・内訳を見る</a>`);
    expect(workBody).toMatch(/<meta name="description" content="[^"]*は「泣ける」2 票・「[^」]+」1 票など 4 票。[^"]*">/);
    expect(workBody).not.toContain("まだ集まっていません");
    // 2026-12-19: 作品のページと /manga にも lastmod を書く。話を作った日でなく、票が入った日（今日）になる。
    const today = new Date().toISOString().slice(0, 10);
    await env.DB.prepare("UPDATE entities SET created_at = '2026-01-02T00:00:00.000Z' WHERE id = ?").bind(ep.entity_id).run();
    await env.DB.prepare("UPDATE manga_episodes SET created_at = '2026-01-02T00:00:00.000Z' WHERE work_id = ?").bind(work).run();
    const dated = await (await SELF.fetch(`${BASE}/sitemap.xml`)).text();
    expect(dated).toContain(`<loc>${BASE}/manga/${work}</loc><lastmod>${today}</lastmod>`);
    expect(dated).toContain(`<loc>${BASE}/manga/${work}/920001</loc><lastmod>${today}</lastmod>`);
    expect(dated).toMatch(new RegExp(`<loc>${BASE}/manga</loc><lastmod>[0-9]{4}-[0-9]{2}-[0-9]{2}</lastmod>`));

    // 済んだ話は二度読まない
    const again = await runDaily(env, LATER, { fetch: net.fn, fetchers: { [source]: sampleFetcher }, classifier: fakeClassifier });
    expect(again.imported).toBe(0);
  });

  it("取得元を止めている間は読まない", async () => {
    const { source, net } = await dueEpisode({ comments: false });
    let called = false;
    const fetcher: CommentFetcher = async (ep, f) => ((called = true), sampleFetcher(ep, f));
    const report = await runDaily(env, LATER, { fetch: net.fn, fetchers: { [source]: fetcher }, classifier: fakeClassifier });
    expect(called).toBe(false);
    expect(report.imported).toBe(0);
  });

  it("規約のページから今の版の印が消えたら、取得元を止めて理由を残す", async () => {
    const { source, routes, net, ep } = await dueEpisode({ comments: true });
    routes[`https://pocket.example/terms/${source}`] = "<p>2026年1月1日（現規約）</p>";
    const report = await runDaily(env, LATER, { fetch: net.fn, fetchers: { [source]: sampleFetcher }, classifier: fakeClassifier });
    expect(report.imported).toBe(0);
    const row = await env.DB.prepare("SELECT comments_enabled, stopped_reason FROM manga_sources WHERE id = ?")
      .bind(source)
      .first<{ comments_enabled: number; stopped_reason: string }>();
    expect(row!.comments_enabled).toBe(0);
    expect(row!.stopped_reason).toContain("改定の可能性");
    expect((await episodeOf(`w${seq}-01524`, "920001"))!.comments_done_at).toBeNull();
    expect(ep.comments_done_at).toBeNull();
  });

  it("取り方が無い取得元・分類の鍵が無い時は飛ばして、次の日にもう一度対象にする", async () => {
    const { source, work, net } = await dueEpisode({ comments: true });
    const noWay = await runDaily(env, LATER, { fetch: net.fn, fetchers: noFetchers, classifier: fakeClassifier });
    expect(noWay.skipped.some((s) => s.includes(`取得元 ${source} の取り方が無い`))).toBe(true);
    const noKey = await runDaily({ ...env, ANTHROPIC_API_KEY: undefined }, LATER, { fetch: net.fn, fetchers: { [source]: sampleFetcher } });
    expect(noKey.skipped).toContain("ANTHROPIC_API_KEY が無いので感想の取り込みを飛ばした");
    expect((await episodeOf(work, "920001"))!.comments_done_at).toBeNull();
  });

  it("/admin/manga: 作品 1 つの取り下げは、その作品の本家の票だけ消し、以後も入れない", async () => {
    const a = await dueEpisode({ comments: true });
    await runDaily(env, LATER, { fetch: a.net.fn, fetchers: { [a.source]: sampleFetcher }, classifier: fakeClassifier });
    const b = await dueEpisode({ comments: true });
    await runDaily(env, LATER, { fetch: b.net.fn, fetchers: { [b.source]: sampleFetcher }, classifier: fakeClassifier });
    const tag = await env.DB.prepare("SELECT id FROM tags WHERE entity_id = ? LIMIT 1").bind(a.ep.entity_id).first<{ id: string }>();
    await env.DB.prepare("INSERT INTO votes (id, tag_id, vote_type, is_bot) VALUES (?, ?, 'up', 0)").bind(crypto.randomUUID(), tag!.id).run();

    const votes = async (entity: string) =>
      env.DB.prepare(
        "SELECT SUM(v.import_id IS NOT NULL) AS bot, SUM(v.import_id IS NULL) AS human FROM votes v JOIN tags t ON t.id = v.tag_id WHERE t.entity_id = ?",
      )
        .bind(entity)
        .first<{ bot: number; human: number }>();
    const post = (op: string, work: string) =>
      SELF.fetch(`${BASE}/admin/manga/${op}`, { method: "POST", body: new URLSearchParams({ work }), redirect: "manual" });

    expect(await votes(a.ep.entity_id)).toEqual({ bot: 4, human: 1 });
    expect((await post("block-work", a.work)).status).toBe(303);
    expect(await votes(a.ep.entity_id)).toEqual({ bot: 0, human: 1 });
    expect((await votes(b.ep.entity_id))!.bot).toBe(4);
    expect(await episodeOf(a.work, "920001")).not.toBeNull();

    // まだ読んでいない話が残っていても、取り下げた作品は自動の対象にならない
    await env.DB.prepare("UPDATE manga_episodes SET comments_done_at = NULL WHERE entity_id = ?").bind(a.ep.entity_id).run();
    const run = () => runDaily(env, LATER, { fetch: a.net.fn, fetchers: { [a.source]: sampleFetcher }, classifier: fakeClassifier });
    expect((await run()).imported).toBe(0);
    const option = `<option value="${a.ep.entity_id}">`;
    expect(await (await SELF.fetch(`${BASE}/admin/manga`)).text()).not.toContain(option);

    expect((await post("unblock-work", a.work)).status).toBe(303);
    expect(await (await SELF.fetch(`${BASE}/admin/manga`)).text()).toContain(option);
    expect((await run()).imported).toBe(4);
    expect((await post("block-work", "nope")).status).toBe(400);
  });

  it("/admin/manga: 本家の票を消す・全部消す・止める", async () => {
    const { source, work, net, ep } = await dueEpisode({ comments: true });
    await runDaily(env, LATER, { fetch: net.fn, fetchers: { [source]: sampleFetcher }, classifier: fakeClassifier });

    const page = await (await SELF.fetch(`${BASE}/admin/manga`)).text();
    expect(page).toContain(`value="${source}"`);
    expect(page).toContain("本家の票 4");

    const post = (op: string) =>
      SELF.fetch(`${BASE}/admin/manga/${op}`, { method: "POST", body: new URLSearchParams({ source }), redirect: "manual" });

    expect((await post("disable")).status).toBe(303);
    let src = await env.DB.prepare("SELECT comments_enabled FROM manga_sources WHERE id = ?").bind(source).first<{ comments_enabled: number }>();
    expect(src!.comments_enabled).toBe(0);
    expect((await post("enable")).status).toBe(303);
    src = await env.DB.prepare("SELECT comments_enabled FROM manga_sources WHERE id = ?").bind(source).first<{ comments_enabled: number }>();
    expect(src!.comments_enabled).toBe(1);

    // collector が置く物（収集のファクト mf-・その話だけのタグ mt-）。人の票が付いたタグは残す。
    await env.DB.batch([
      env.DB.prepare("INSERT INTO facts (id, entity_id, content, source_url, source_type, status) VALUES (?, ?, '件数', 'https://p', '一次', 'approved')").bind(`mf-${source}-x`, ep.entity_id),
      env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, ?, '話だけ')").bind(`mt-${source}-x-1`, ep.entity_id),
      env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, ?, '話だけ人')").bind(`mt-${source}-x-2`, ep.entity_id),
      env.DB.prepare("INSERT INTO votes (id, tag_id, vote_type, is_bot) VALUES (?, ?, 'up', 0)").bind(crypto.randomUUID(), `mt-${source}-x-2`),
    ]);
    expect((await post("purge-votes")).status).toBe(303);
    const extras = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM facts WHERE id LIKE 'mf-%' AND entity_id = ?1) AS facts, (SELECT group_concat(tag_text) FROM tags WHERE id LIKE 'mt-%' AND entity_id = ?1) AS tags",
    )
      .bind(ep.entity_id)
      .first<{ facts: number; tags: string }>();
    expect(extras).toEqual({ facts: 0, tags: "話だけ人" });
    await env.DB.prepare("DELETE FROM votes WHERE tag_id = ?").bind(`mt-${source}-x-2`).run();
    const left = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM vote_imports WHERE source_id = ?) AS imports, (SELECT COUNT(*) FROM votes v JOIN tags t ON t.id = v.tag_id WHERE t.entity_id = ?) AS votes",
    )
      .bind(source, ep.entity_id)
      .first<{ imports: number; votes: number }>();
    expect(left).toEqual({ imports: 0, votes: 0 });
    expect(await episodeOf(work, "920001")).not.toBeNull();

    expect((await post("purge-all")).status).toBe(303);
    expect(await episodeOf(work, "920001")).toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM entities WHERE id = ?").bind(ep.entity_id).first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM manga_works WHERE id = ?").bind(work).first()).toBeNull();
    src = await env.DB.prepare("SELECT comments_enabled FROM manga_sources WHERE id = ?").bind(source).first<{ comments_enabled: number }>();
    expect(src!.comments_enabled).toBe(0);

    expect((await SELF.fetch(`${BASE}/admin/manga/purge-all`, { method: "POST", body: new URLSearchParams({ source: "nope" }) })).status).toBe(400);
  });
});

describe("/admin/manga/manual: 画面で読んだ感想の傾向を手で入れる", () => {
  async function pendingEpisode() {
    const ids = await setup({ comments: false });
    const net = fakeFetch({ [`https://feed.example/${ids.work}.xml`]: feed(item("930001", "【第6話】話", "Thu, 03 Dec 2026 00:00:00 +0900")) });
    await runDaily(env, NOW, { fetch: net.fn, fetchers: noFetchers });
    return { ...ids, ep: (await episodeOf(ids.work, "930001"))! };
  }
  const post = (fields: Record<string, string>) =>
    SELF.fetch(`${BASE}/admin/manga/manual`, { method: "POST", body: new URLSearchParams(fields), redirect: "manual" });

  it("件数どおりの BOT の票を出どころ付きで入れ、話のページに丸めた総数を出す。二度は入れない", async () => {
    const { work, ep } = await pendingEpisode();
    const page = await (await SELF.fetch(`${BASE}/admin/manga`)).text();
    expect(page).toContain(`value="${ep.entity_id}"`);

    const res = await post({ episode: ep.entity_id, reader: "運営", sample: "30", total: "4539", tag0: "5", tag2: "3", tag8: "" });
    expect(res.status).toBe(303);
    const imp = await env.DB.prepare("SELECT * FROM vote_imports WHERE entity_id = ?").bind(ep.entity_id).first<Record<string, unknown>>();
    expect(imp).toMatchObject({ method: "manual_read", model: "運営", sample_size: 30, total_comments: 4539, votes: 8 });
    const { results } = await env.DB.prepare(
      "SELECT t.tag_text, COUNT(*) AS n, MIN(v.is_bot) AS bot FROM votes v JOIN tags t ON t.id = v.tag_id WHERE t.entity_id = ? GROUP BY t.tag_text ORDER BY t.tag_text",
    )
      .bind(ep.entity_id)
      .all<{ tag_text: string; n: number; bot: number }>();
    expect(results).toEqual([{ tag_text: "泣ける", n: 3, bot: 1 }, { tag_text: "神回", n: 5, bot: 1 }].sort((a, b) => (a.tag_text < b.tag_text ? -1 : 1)));

    const body = await (await SELF.fetch(`${BASE}/manga/${work}/930001`)).text();
    expect(body).toContain("画面に出ていたコメント 30 件（その時点で 約 4,500 件）を運営が読み");
    expect(body).toContain("8 票");

    expect((await post({ episode: ep.entity_id, reader: "運営", sample: "10", tag0: "1" })).status).toBe(400);
  });

  it("合計が読んだ件数を超える・読み手が不正・知らない話は断る", async () => {
    const { ep } = await pendingEpisode();
    expect((await post({ episode: ep.entity_id, reader: "運営", sample: "3", tag0: "2", tag1: "2" })).status).toBe(400);
    expect((await post({ episode: ep.entity_id, reader: "だれか", sample: "3", tag0: "1" })).status).toBe(400);
    expect((await post({ episode: "nope", reader: "運営", sample: "3", tag0: "1" })).status).toBe(400);
    expect((await post({ episode: ep.entity_id, reader: "運営", sample: "3", total: "2" })).status).toBe(400);
    expect(await env.DB.prepare("SELECT 1 FROM vote_imports WHERE entity_id = ?").bind(ep.entity_id).first()).toBeNull();
  });
});

describe("roughCount", () => {
  it("上 2 桁に丸める", () => {
    expect([5, 12, 889, 4539, 12345].map(roughCount)).toEqual(["5", "約 12", "約 890", "約 4,500", "約 12,000"]);
  });
});

describe("claudeClassifier", () => {
  it("Haiku に構造化出力で頼み、番号ごとのタグを読む（none と範囲外は捨てる）", async () => {
    let sent: Record<string, unknown> | null = null;
    const fake = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      sent = JSON.parse(String(init?.body));
      const text = JSON.stringify({
        labels: [
          { index: 0, tag: "神回" },
          { index: 1, tag: "none" },
          { index: 2, tag: "泣ける" },
          { index: 9, tag: "笑える" },
        ],
      });
      return Response.json({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: CLASSIFIER_MODEL,
        content: [{ type: "text", text }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 10 },
      });
    }) as typeof fetch;
    const result = await claudeClassifier("test-key", fake)("作品 第1話", ["最高", "こんにちは", "泣いた"]);
    expect(result).toEqual({ labels: ["神回", null, "泣ける"], model: CLASSIFIER_MODEL });
    expect(sent).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low", format: { type: "json_schema" } } });
  });
});
