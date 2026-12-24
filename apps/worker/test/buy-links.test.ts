import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import worker from "../src/index";
import { buyAnchors, buyClickEvent } from "../src/buy-links";

const BASE = "https://metagmo.com";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1";
const IDS = { AMAZON_ASSOCIATE_TAG: "abc-22", RAKUTEN_AFFILIATE_ID: "1.2.3.4" };

const req = (path: string, headers: Record<string, string> = {}, method = "POST") =>
  new Request(BASE + path, { method, headers: { Origin: BASE, "User-Agent": PHONE, ...headers } });
const rows = async () =>
  (await env.DB.prepare("SELECT day, store, place, work_id, testing, n FROM buy_clicks ORDER BY day, store, place, testing").all()).results;

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO manga_sources (id, name, site_url, terms_url, terms_marker) VALUES ('buy-s', 'テスト元', 'https://pocket.example/', 'https://pocket.example/terms', 'x')"),
    env.DB.prepare(
      "INSERT INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url) VALUES ('buy-w', 'buy-s', '1', '買う作品', 'https://pocket.example/t', 'https://feed.example/t.xml')",
    ),
  ]);
});

describe("単行本のリンクのクリック", () => {
  it("店・置き場所・作品ごとに日本時間の日付で足し、動作確認の分は分ける", async () => {
    const night = new Date("2026-12-24T15:30:00Z"); // 日本時間 12-25 00:30
    for (const path of ["amazon/episode/buy-w", "amazon/episode/buy-w", "rakuten/work/buy-w", "amazon/episode/buy-w/test"]) {
      expect((await buyClickEvent(req(`/buy-count/${path}`), env, night)).status).toBe(204);
    }
    expect(await rows()).toEqual([
      { day: "2026-12-25", store: "amazon", place: "episode", work_id: "buy-w", testing: 0, n: 2 },
      { day: "2026-12-25", store: "amazon", place: "episode", work_id: "buy-w", testing: 1, n: 1 },
      { day: "2026-12-25", store: "rakuten", place: "work", work_id: "buy-w", testing: 0, n: 1 },
    ]);
  });

  it("無い作品・知らない店・よそのサイト・自動の取得・クラウドからは数えない", async () => {
    const before = await rows();
    const status = async (r: Request) => (await SELF.fetch(r)).status;
    expect(await status(req("/buy-count/amazon/work/nope"))).toBe(404);
    expect(await status(req("/buy-count/other/work/buy-w"))).toBe(404);
    expect(await status(req("/buy-count/amazon/work/buy-w", {}, "GET"))).toBe(404);
    expect(await status(req("/buy-count/amazon/work/buy-w", { Origin: "https://example.org" }))).toBe(403);
    expect(await status(req("/buy-count/amazon/work/buy-w", { "User-Agent": "Googlebot/2.1" }))).toBe(403);
    const cloud = new Request(req("/buy-count/amazon/work/buy-w"), { cf: { asn: 16509 } } as RequestInit);
    expect((await buyClickEvent(cloud, env)).status).toBe(403);
    expect(await rows()).toEqual(before);
    expect(await status(req("/buy-count/amazon/work/buy-w"))).toBe(204);
  });

  it("リンクは店への直リンクのままで、作品のページから数える先を呼ぶ", async () => {
    const html = await (await worker.fetch(req("/manga/buy-w", {}, "GET"), { ...env, ...IDS })).text();
    expect(html).toContain('<a href="https://www.amazon.co.jp/s?k=');
    expect(html).toContain('data-buy="amazon"');
    expect(html).toContain('<a href="https://hb.afl.rakuten.co.jp/hgc/1.2.3.4/?pc=');
    expect(html).toContain('"/work/buy-w"');
    expect(buyAnchors({ id: "buy-w", title: "買う作品" }, "episode", IDS)).toContain('"/episode/buy-w"');
  });

  it("出す店が無ければ script も出さない", () => {
    expect(buyAnchors({ id: "buy-w", title: "買う作品" }, "work", {})).toBe("");
  });
});
