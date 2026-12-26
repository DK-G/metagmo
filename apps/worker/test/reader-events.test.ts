// 「この話だけの感想」（固定の語彙に無いタグ）を折りたたみの外に出さないことと、読者の動作の回数（2026-12-26）。
import { env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { isSpoilerTag, TAG_VOCAB } from "../src/manga";
import { readerEvent } from "../src/reader-events";
import { markImported } from "./listed";

const BASE = "https://metagmo.com";
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1";
const req = (path: string, headers: Record<string, string> = {}, method = "POST") =>
  new Request(BASE + path, { method, headers: { Origin: BASE, "User-Agent": PHONE, ...headers } });
const rows = async () =>
  (await env.DB.prepare("SELECT day, event, place, work_id, testing, n FROM reader_events ORDER BY event, place, testing").all()).results;
const page = async (path: string) => (await SELF.fetch(req(path, {}, "GET"))).text();

const SPOILER = "ロイドが動く";
const ADDED = "黒幕は兄";
/** 折りたたみの中身と、断り書きつきの「詳しい図」を除いた、開かなくても見える部分。 */
const visible = (html: string) =>
  html
    .replace(/<div data-nosnippet><details class="spoiler-fold"[\s\S]*?<\/details><\/div>/g, "")
    .replace(/<details class="analysis-fold"><summary>詳しい図（ネタバレを含むことがあります）[\s\S]*?<\/section>/g, "");

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO manga_sources (id, name, site_url, terms_url, terms_marker) VALUES ('ev-s', 'テスト元', 'https://pocket.example/', 'https://pocket.example/terms', 'x')"),
    env.DB.prepare("INSERT INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url) VALUES ('ev-w', 'ev-s', '1', '折る作品', 'https://pocket.example/t', 'https://feed.example/t.xml')"),
    env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES ('ev-e', '折る作品 【第1話】題', '要約')"),
    env.DB.prepare(
      "INSERT INTO manga_episodes (entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at) VALUES ('ev-e', 'ev-w', '1', '【第1話】題', 'https://pocket.example/e', '2026-12-20T15:00:00.000Z', '2026-12-27T15:00:00.000Z')",
    ),
    env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES ('mt-ev-1', 'ev-e', ?), ('ev-user', 'ev-e', ?), ('ev-hot', 'ev-e', '熱い展開')").bind(SPOILER, ADDED),
  ]);
  const vote = (tag: string, n: number) =>
    Array.from({ length: n }, (_, i) => env.DB.prepare("INSERT INTO votes (id, tag_id, user_id, vote_type) VALUES (?, ?, ?, 'up')").bind(crypto.randomUUID(), tag, `u${i}`));
  await env.DB.batch([...vote("mt-ev-1", 30), ...vote("ev-hot", 10)]);
  await markImported("ev-e");
});

describe("この話だけの感想の折りたたみ", () => {
  it("固定の語彙だけをそのまま出す", () => {
    expect(TAG_VOCAB.some(isSpoilerTag)).toBe(false);
    expect(isSpoilerTag(SPOILER)).toBe(true);
  });

  it.each(["/manga/ev-w/1", "/manga/ev-w/1?recent=1", "/manga/ev-w/1?nobot=1&consensus=1", "/manga/ev-w", "/manga", "/", "/manga/feed.xml", `/?q=${encodeURIComponent("折る作品")}`])(
    "%s を開いただけでは、その話だけの感想の名前が見えない",
    async (path) => {
      const html = await page(path);
      expect(html).toContain("折る作品"); // 話が出ているページで確かめている
      expect(visible(html)).not.toContain(SPOILER);
      expect(visible(html)).not.toContain(ADDED);
    },
  );

  it("話のページと作品のページは、折りたたみの中に票つきで残す。帯の長さは全部の票で決める", async () => {
    const episode = await page("/manga/ev-w/1");
    expect(episode).toContain("この話だけの感想 2 種類");
    expect(episode).toMatch(new RegExp(`<h3>${SPOILER}</h3>`));
    expect(episode).toContain("40 票");
    expect(episode).toMatch(/id="row-ev-hot" style="[^"]*--w: 0\.333;/); // 10 ÷ 30
    expect(episode).not.toContain('class="tag-row is-lead is-hero" id="row-ev-hot"');
    const work = await page("/manga/ev-w");
    expect(work).toContain("この話だけの感想 1 種類");
    expect(work).toContain(`<span class="mini-text">${SPOILER}</span><b>30</b>`);
  });

  it("票を入れた直後は、そのタグの入った折りたたみを開いて返す", async () => {
    expect(await page("/manga/ev-w/1?voted=mt-ev-1")).toContain('data-count="spoiler" open>');
    expect(await page("/manga/ev-w/1?voted=ev-hot")).not.toContain('data-count="spoiler" open>');
  });
});

describe("読者の動作の回数", () => {
  it("動作・置き場所・作品ごとに日本時間の日付で足し、動作確認の分は分ける", async () => {
    const night = new Date("2026-12-26T15:30:00Z"); // 日本時間 12-27 00:30
    for (const path of ["read/episode/ev-w", "read/episode/ev-w", "spoiler/work/ev-w", "read/episode/ev-w/test"]) {
      expect((await readerEvent(req(`/event-count/${path}`), env, night)).status).toBe(204);
    }
    expect(await rows()).toEqual([
      { day: "2026-12-27", event: "read", place: "episode", work_id: "ev-w", testing: 0, n: 2 },
      { day: "2026-12-27", event: "read", place: "episode", work_id: "ev-w", testing: 1, n: 1 },
      { day: "2026-12-27", event: "spoiler", place: "work", work_id: "ev-w", testing: 0, n: 1 },
    ]);
  });

  it("無い作品・知らない動作・よそのサイト・自動の取得・クラウドからは数えない", async () => {
    const before = await rows();
    const status = async (r: Request) => (await SELF.fetch(r)).status;
    expect(await status(req("/event-count/read/work/nope"))).toBe(404);
    expect(await status(req("/event-count/other/work/ev-w"))).toBe(404);
    expect(await status(req("/event-count/read/work/ev-w", {}, "GET"))).toBe(404);
    expect(await status(req("/event-count/read/work/ev-w", { Origin: "https://example.org" }))).toBe(403);
    expect(await status(req("/event-count/read/work/ev-w", { "User-Agent": "Googlebot/2.1" }))).toBe(403);
    const cloud = new Request(req("/event-count/read/work/ev-w"), { cf: { asn: 16509 } } as RequestInit);
    expect((await readerEvent(cloud, env)).status).toBe(403);
    expect(await rows()).toEqual(before);
  });
});
