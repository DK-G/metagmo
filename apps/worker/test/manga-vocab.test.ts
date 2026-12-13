import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { TAG_VOCAB } from "../src/manga";

// migration 0009（2026-12-13）: 既にある話のページに、批判の 2 つと「その他」のタグを置く。あれば置かない。

const OLD_VOCAB = TAG_VOCAB.slice(0, 10);
const ADDED = ["設定に無理がある", "ありきたり", "その他"];

/** migration 0009 の文を、もう一度当てる（テストの D1 には空の時に当たっている）。 */
async function apply0009() {
  const m = env.TEST_MIGRATIONS.find((x) => x.name.startsWith("0009_"));
  expect(m).toBeDefined();
  for (const q of m!.queries) await env.DB.prepare(q).run();
}

describe("migration 0009 批判のタグと「その他」", () => {
  it("語彙の末尾に 3 つ足してある", () => {
    expect(TAG_VOCAB.slice(10)).toEqual(ADDED);
    expect(new Set(TAG_VOCAB).size).toBe(TAG_VOCAB.length);
  });

  it("前からある話のページに 3 つ置き、二度当てても増えない。漫画でないページには置かない", async () => {
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO manga_sources (id, name, site_url, terms_url, terms_marker) VALUES ('v9', 'マガポケ', 'https://pocket.example/', 'https://pocket.example/terms', 'm')",
      ),
      env.DB.prepare(
        "INSERT INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url) VALUES ('v9-w', 'v9', '1', '作品', 'https://pocket.example/t', 'https://feed.example/v9.xml')",
      ),
      env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES ('v9-ep', '作品 第1話', '話')"),
      env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES ('v9-plain', 'ふつうのページ', '漫画でない')"),
      env.DB.prepare(
        `INSERT INTO manga_episodes (entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at)
         VALUES ('v9-ep', 'v9-w', '1', '第1話', 'https://pocket.example/e/1', '2026-12-01T00:00:00.000Z', '2026-12-08T00:00:00.000Z')`,
      ),
      ...OLD_VOCAB.map((t, i) => env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, 'v9-ep', ?)").bind(`v9-t${i}`, t)),
    ]);

    await apply0009();
    await apply0009();

    const { results } = await env.DB.prepare("SELECT id, tag_text FROM tags WHERE entity_id = 'v9-ep'").all<{ id: string; tag_text: string }>();
    expect(results.map((r) => r.tag_text).sort()).toEqual([...TAG_VOCAB].sort());
    for (const r of results.filter((r) => ADDED.includes(r.tag_text))) {
      expect(r.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    const plain = await env.DB.prepare("SELECT COUNT(*) AS n FROM tags WHERE entity_id = 'v9-plain'").first<{ n: number }>();
    expect(plain!.n).toBe(0);
  });
});
