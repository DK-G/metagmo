import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { FEED_LIMIT, feedSummary } from "../src/feed";
import { markImported, markWorkImported } from "./listed";

// D-036（Q-030）: 新しい話のフィード /manga/feed.xml（Atom 1.0）。

const BASE = "https://example.com";
const get = (path: string, init?: RequestInit) => SELF.fetch(`${BASE}${path}`, init);
const LINK = '<link rel="alternate" type="application/atom+xml" title="メタグモ 漫画の新しい話" href="/manga/feed.xml">';

let seq = 0;

async function newWork(title: string) {
  seq++;
  const source = `feedsrc${seq}`;
  const work = `feedw${seq}`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO manga_sources (id, name, site_url, terms_url, terms_marker) VALUES (?, 'マガポケ', 'https://pocket.example/', 'https://pocket.example/terms', 'x')",
    ).bind(source),
    env.DB.prepare(
      "INSERT INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url) VALUES (?, ?, ?, ?, 'https://pocket.example/t', 'https://feed.example/f.xml')",
    ).bind(work, source, `t${seq}`, title),
  ]);
  return work;
}

async function newEpisode(work: string, guid: string, title: string, createdAt: string) {
  const entity = `${work}-${guid}`;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES (?, ?, '要約')").bind(entity, title),
    env.DB.prepare(
      `INSERT INTO manga_episodes (entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at, created_at)
       VALUES (?, ?, ?, ?, 'https://pocket.example/e', '2026-12-01T15:00:00.000Z', '2026-12-08T15:00:00.000Z', ?)`,
    ).bind(entity, work, guid, title, createdAt),
  ]);
  await markImported(entity); // D-038: フィードに出るのは本家の票が入った話
  return entity;
}

async function addVotes(entity: string, tag: string, n: number) {
  const tagId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, ?, ?)").bind(tagId, entity, tag).run();
  await env.DB.batch(
    Array.from({ length: n }, (_, i) =>
      env.DB.prepare("INSERT INTO votes (id, tag_id, user_id, vote_type) VALUES (?, ?, ?, 'up')").bind(crypto.randomUUID(), tagId, `u${i}`),
    ),
  );
}

describe("/manga/feed.xml（D-036）", () => {
  it("Atom の形で、話のページを作った新しい順に並べる", async () => {
    const work = await newWork("フィードの作品 <A&B>");
    await newEpisode(work, "old", "第1話", "2030-01-01T00:00:00.000Z");
    await newEpisode(work, "new", "第2話", "2030-01-02T00:00:00.000Z");
    const res = await get("/manga/feed.xml");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/atom+xml; charset=utf-8");
    const xml = await res.text();
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="ja">');
    expect(xml).toContain(`<link rel="self" type="application/atom+xml" href="${BASE}/manga/feed.xml"/>`);
    expect(xml).toContain("<updated>2030-01-02T00:00:00.000Z</updated>");
    expect(xml).toContain("<title>フィードの作品 &lt;A&amp;B&gt; 第2話</title>");
    expect(xml).toContain(`<id>${BASE}/manga/${work}/new</id>`);
    expect(xml).toContain(`<link rel="alternate" type="text/html" href="${BASE}/manga/${work}/old"/>`);
    expect(xml.indexOf(`/manga/${work}/new</id>`)).toBeLessThan(xml.indexOf(`/manga/${work}/old</id>`));
    expect(xml).not.toContain("要約");
  });

  it("本文は票の数と多い感想の上位 3 つ（その他を除く）。票が無ければその旨", async () => {
    const work = await newWork("票の作品");
    const voted = await newEpisode(work, "voted", "第10話", "2030-02-02T00:00:00.000Z");
    await newEpisode(work, "empty", "第11話", "2030-02-01T00:00:00.000Z");
    await addVotes(voted, "その他", 5);
    await addVotes(voted, "熱い展開", 4);
    await addVotes(voted, "泣ける", 3);
    await addVotes(voted, "笑える", 2);
    await addVotes(voted, "絵がいい", 1);
    const xml = await (await get("/manga/feed.xml")).text();
    const entry = (guid: string) => xml.split("<entry>").find((e) => e.includes(`/manga/${work}/${guid}</id>`)) ?? "";
    expect(entry("voted")).toContain("<summary>15 票。多い感想: 熱い展開 4・泣ける 3・笑える 2</summary>");
    expect(entry("empty")).toContain("<summary>まだ票がありません。</summary>");
  });

  it(`載せるのは ${FEED_LIMIT} 件まで`, async () => {
    const work = await newWork("多い作品");
    const stmts = [];
    for (let i = 0; i < FEED_LIMIT + 5; i++) {
      const entity = `${work}-many${i}`;
      const at = `2031-01-01T00:${String(i).padStart(2, "0")}:00.000Z`;
      stmts.push(
        env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES (?, 't', 's')").bind(entity),
        env.DB.prepare(
          `INSERT INTO manga_episodes (entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at, created_at)
           VALUES (?, ?, ?, 't', 'https://pocket.example/e', ?, ?, ?)`,
        ).bind(entity, work, `many${i}`, at, at, at),
      );
    }
    await env.DB.batch(stmts);
    await markWorkImported(work);
    const xml = await (await get("/manga/feed.xml")).text();
    expect(xml.match(/<entry>/g)?.length).toBe(FEED_LIMIT);
    expect(xml).toContain(`/manga/${work}/many${FEED_LIMIT + 4}</id>`);
    expect(xml).not.toContain(`/manga/${work}/many0</id>`);
  });

  it("GET 以外は 405", async () => {
    expect((await get("/manga/feed.xml", { method: "POST" })).status).toBe(405);
  });

  it("話のページ・作品のページ・/manga の head からたどれる。robots.txt では止めない", async () => {
    const work = await newWork("head の作品");
    await newEpisode(work, "h1", "第1話", "2029-01-01T00:00:00.000Z");
    for (const path of ["/manga", `/manga/${work}`, `/manga/${work}/h1`]) {
      const html = await (await get(path)).text();
      expect(html.split("</head>")[0]).toContain(LINK);
    }
    const robots = await (await get("/robots.txt")).text();
    expect(robots).not.toContain("Disallow: /manga/feed.xml");
    expect(robots).toContain(`Sitemap: ${BASE}/manga/feed.xml`);
  });
});

describe("feedSummary", () => {
  it("その他だけの票は数だけ出す", () => {
    expect(feedSummary({ total: 2, tags: [{ text: "その他", count: 2, up: 2, down: 0 }] })).toBe("2 票。");
    expect(feedSummary(undefined)).toBe("まだ票がありません。");
  });
});
