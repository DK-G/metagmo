import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { runDaily, SITE_FEEDS } from "../src/cron";
import { commentAnchor, episodeFullTitle } from "../src/manga";
import { episodeLabel } from "../src/manga-pages";
import { isWebryExtra, parseWebryFeed, parseWebrySeries, WEBRY_FEED_URL, WEBRY_ONESHOT_URL, WEBRY_SERIES_URL, webrySiteFeed } from "../src/webry";

// 2 つ目の取得元（サンデーうぇぶり）。サイト全体の RSS と連載一覧から話のページを作る。HTML と RSS の形は 2027-01-02 の本物から写した。

const NOW = new Date("2027-01-01T16:00:00.000Z"); // 1/2 01:00 JST
const TODAY = "Fri, 01 Jan 2027 15:00:00 +0000";
const OLD = "Mon, 28 Dec 2026 15:00:00 +0000";

const item = (id: string, work: string, title: string, pub = TODAY) => `<item>
            <title>${title}</title>
            <link>https://www.sunday-webry.com/episode/${id}</link>
            <guid isPermalink="false">sunday_webry:episode:${id}</guid>
            <pubDate>${pub}</pubDate>                <giga:freeTermStartDate>${pub}</giga:freeTermStartDate>            <description>${work}</description>
            <enclosure url="https://cdn-img.www.sunday-webry.com/public/episode-thumbnail/${id}-5f72?1" length="0" type="image/jpeg" />
            <author>作者A</author>
        </item>`;
const feed = (...items: string[]) =>
  `<?xml version="1.0"?>\n<rss version="2.0" xmlns:giga="https://gigaviewer.com"><channel><title>サンデーうぇぶり</title>${items.join("")}</channel></rss>`;

const li = (series: string, title: string, first: string) => `<li class="webry-series-item test-series">
      <a class="webry-series-item-link" href="https://www.sunday-webry.com/episode/${first}"><div class="thumb-wrapper">
          <img class="js-lazyload" src="https://cdn.www.sunday-webry.com/images/spacer.png?1"
            data-src="https://cdn-scissors.gigaviewer.com/image/scale/42f9/enlarge=0;width=1040/https%3A%2F%2Fcdn-img.www.sunday-webry.com%2Fpublic%2Fseries-sub-thumbnail-vertical-with-logo%2F${series}-0cb6%3F1794974725" alt="${title}">
        </div><p class="label サンデーうぇぶり">サンデーうぇぶり</p>        <h4 class="test-series-title series-title">${title}</h4>
        <p class="author">作者A</p></a></li>`;

function fakeFetch(routes: Record<string, string | number>) {
  const calls: string[] = [];
  const fn = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const body = routes[url] ?? 404;
    return typeof body === "number" ? new Response("err", { status: body }) : new Response(body);
  }) as typeof fetch;
  return { fn, calls };
}

const run = (fn: typeof fetch) => runDaily(env, NOW, { fetch: fn, fetchers: {}, siteFeeds: SITE_FEEDS });
const episodes = async () =>
  (await env.DB.prepare("SELECT entity_id, work_id, source_episode_id AS id FROM manga_episodes WHERE work_id LIKE 'webry-%' ORDER BY id").all()).results;
const post = (op: string) =>
  SELF.fetch(`https://example.com/admin/manga/${op}`, {
    method: "POST",
    redirect: "manual",
    headers: { Origin: "https://example.com" },
    body: new URLSearchParams({ source: "webry" }),
  });

const BASIC = {
  [WEBRY_FEED_URL]: feed(item("12207421984701729346", "連載A &amp; B", "第39話"), item("12207421984701729000", "連載A &amp; B", "第38話", OLD), item("12207421984701720001", "連載C", "第5話", OLD)),
  [WEBRY_SERIES_URL]: li("12207421984539560484", "連載A &amp; B", "12207421984539609620") + li("12207421984374793742", "連載C", "12207421984374812911"),
};

describe("サンデーうぇぶりの一覧を読む", () => {
  it("RSS は作品の題ごとにまとめ、guid は話の番号だけにする（20 桁なので文字のまま）", () => {
    const map = parseWebryFeed(BASIC[WEBRY_FEED_URL]);
    expect([...map.keys()]).toEqual(["連載A & B", "連載C"]);
    expect(map.get("連載A & B")![0]).toEqual({
      title: "第39話",
      link: "https://www.sunday-webry.com/episode/12207421984701729346",
      guid: "12207421984701729346",
      publishedAt: "2027-01-01T15:00:00.000Z",
      author: "作者A",
    });
  });

  it("連載一覧から作品の番号・題・公式のリンクを拾う", () => {
    expect(parseWebrySeries(BASIC[WEBRY_SERIES_URL]).get("連載A & B")).toEqual({
      source_title_id: "12207421984539560484",
      title: "連載A & B",
      title_url: "https://www.sunday-webry.com/episode/12207421984539609620",
      feed_url: "https://www.sunday-webry.com/rss/series/12207421984539560484",
    });
  });

  it("読切の一覧は、連載一覧に無い作品がある時だけ読む。どちらにも無い作品は題を返す", async () => {
    const plain = fakeFetch(BASIC);
    expect((await webrySiteFeed(plain.fn)).unknown).toEqual([]);
    expect(plain.calls).toEqual([WEBRY_FEED_URL, WEBRY_SERIES_URL]);

    const oneshot = fakeFetch({
      ...BASIC,
      [WEBRY_FEED_URL]: feed(item("12207421984672645393", "読切D", "読切D"), item("1", "謎の作品", "第1話")),
      [WEBRY_ONESHOT_URL]: li("12207421984672635949", "読切D", "12207421984672645393"),
    });
    const r = await webrySiteFeed(oneshot.fn);
    expect(r.entries.map((e) => e.work.source_title_id)).toEqual(["12207421984672635949"]);
    expect(r.unknown).toEqual(["謎の作品"]);
  });

  it("形が変わって 1 つも読めない時は、新しい話なしとせずに失敗にする", async () => {
    await expect(webrySiteFeed(fakeFetch({ ...BASIC, [WEBRY_FEED_URL]: "<rss/>" }).fn)).rejects.toThrow("話を 1 つも読めない");
    await expect(webrySiteFeed(fakeFetch({ ...BASIC, [WEBRY_SERIES_URL]: "<html/>" }).fn)).rejects.toThrow("作品を 1 つも読めない");
  });
});

describe("毎日の流れ: サンデーうぇぶり", () => {
  beforeEach(async () => {
    await post("purge-all");
    await post("start-pages");
  });

  it("migration は、ページ作りを止めた状態で取得元を入れる（止めている間は 1 度も読まない）", async () => {
    await post("stop-pages");
    const { fn, calls } = fakeFetch(BASIC);
    const report = await run(fn);
    expect(report.created).toBe(0);
    expect(calls.filter((u) => u.includes("sunday-webry"))).toEqual([]);
  });

  it("新しい作品は直近 2 日の話だけで登録し、二度目は作らない。作品ごとの RSS は読まない", async () => {
    const { fn, calls } = fakeFetch(BASIC);
    const first = await run(fn);
    expect(first.worksAdded).toBe(1);
    expect(await episodes()).toEqual([
      { entity_id: "webry-12207421984701729346", work_id: "webry-12207421984539560484", id: "12207421984701729346" },
    ]);
    const again = await run(fn);
    expect(again.created).toBe(0);
    expect(calls.some((u) => u.includes("/rss/series/"))).toBe(false);

    const page = await SELF.fetch("https://example.com/manga/webry-12207421984539560484/12207421984701729346");
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).toContain("サンデーうぇぶりで読む");
    expect(html).not.toContain("マガポケ");
  });

  it("読めなかった日は記録して、次の日に拾う", async () => {
    expect((await run(fakeFetch({ [WEBRY_FEED_URL]: 503 }).fn)).feedErrors.join()).toContain("webry の新しい話");
    expect((await run(fakeFetch(BASIC).fn)).created).toBe(1);
  });

  it("「全部消す」の後は、再開するまで翌朝にページを作り直さない", async () => {
    await run(fakeFetch(BASIC).fn);
    expect((await post("purge-all")).status).toBe(303);
    expect((await run(fakeFetch(BASIC).fn)).created).toBe(0);
    expect(await episodes()).toEqual([]);
    await post("start-pages");
    expect((await run(fakeFetch(BASIC).fn)).created).toBe(1);
  });

  it("読切は題を 2 度書かない", async () => {
    await run(
      fakeFetch({
        ...BASIC,
        [WEBRY_FEED_URL]: feed(item("12207421984672645393", "読切D", "読切D")),
        [WEBRY_ONESHOT_URL]: li("12207421984672635949", "読切D", "12207421984672645393"),
      }).fn,
    );
    const e = await env.DB.prepare("SELECT title, summary FROM entities WHERE id = 'webry-12207421984672645393'").first();
    expect(e).toEqual({ title: "読切D", summary: "読切D（作者A）。サンデーうぇぶりで2027年1月2日に公開。" });
  });
});

describe("本編でない話を除く（D-044）", () => {
  // 題は 2027-01-02 の本物の RSS から。
  it("おまけ・イラスト・単行本の告知だけを除き、本編の印がある物と迷う物は残す", () => {
    const out = ["おまけ", "おまけ67", "おまけ漫画「シャーム調査員」", "おまけ（お年賀）", "年末おまけイラスト", "単行本第1巻発売記念イラスト", "最新７巻発売記念イラスト！", "コミックス1巻発売！", "単行本PR"];
    const keep = ["第39話", "第125話 戦慄銭湯", "FILE41：ゲームチェンジャー", "番外編〜とある日のとと〜", "特別編 ショークラブオブザデッド", "掲示板回その12", "イサギ君からのおねがい", "おまけ第22話", "番外編 おまけ", "第92話 ロボティクスオブザデッド②（前編）", "第3話 イラスト", "イラストレーターの朝", "最終話「Time waits for no one.」"];
    expect(out.filter((t) => !isWebryExtra("作品", t))).toEqual([]);
    expect(keep.filter((t) => isWebryExtra("作品", t))).toEqual([]);
    expect(isWebryExtra("おまけ", "おまけ")).toBe(false); // 読切
  });

  it("除いた話はページも作品も作らずに控え、/admin/manga から 1 話ずつページに戻せる", async () => {
    await post("purge-all");
    await post("start-pages");
    const routes = { ...BASIC, [WEBRY_FEED_URL]: feed(item("12207421984702739795", "連載C", "おまけ漫画")) };
    const first = await run(fakeFetch(routes).fn);
    expect([first.created, first.worksAdded]).toEqual([0, 0]);
    await run(fakeFetch(routes).fn);
    const admin = () => SELF.fetch("https://example.com/admin/manga").then((r) => r.text());
    expect((await admin()).split("おまけ漫画").length - 1).toBe(1);

    const restore = () =>
      SELF.fetch("https://example.com/admin/manga/restore-episode", {
        method: "POST",
        redirect: "manual",
        headers: { Origin: "https://example.com" },
        body: new URLSearchParams({ source: "webry", episode: "12207421984702739795" }),
      });
    expect((await restore()).status).toBe(303);
    expect((await episodes()).map((e) => e.id)).toEqual(["12207421984702739795"]);
    expect((await restore()).status).toBe(400);
    await run(fakeFetch(routes).fn);
    expect(await episodes()).toHaveLength(1);
    expect(await admin()).not.toContain('value="12207421984702739795"');
  });
});

describe("題とリンクの形", () => {
  it("【】の無い題は頭の「第N話」「第N章」を話数の呼び名にする", () => {
    expect(episodeLabel("第125話 戦慄銭湯")).toBe("第125話");
    expect(episodeLabel("379. 第369話 「恋の残響」")).toBe("第369話");
    expect(episodeLabel("第１９話 研究室は取り扱い注意！")).toBe("第１９話");
    expect(episodeLabel("第13章 切れないモノ (1)")).toBe("第13章");
    expect(episodeLabel("おまけ漫画")).toBeNull();
  });
  it("コメント欄の位置は取得元ごと", () => {
    expect([commentAnchor("mgpk"), commentAnchor("webry")]).toEqual(["#comment", "#episode-comment"]);
    expect(episodeFullTitle("作品", "第1話")).toBe("作品 第1話");
  });
});
