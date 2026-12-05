import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

// scripts/manga-works.sql（D-021 の最初の取得元と 10 作品）が今の表に入り、二度流しても増えないこと。
// SQL は vitest.config.ts が TEST_MANGA_SQL として渡す。1 文は「;」で行が終わる形なので、そこで切る。

function statements(sql: string): string[] {
  return sql
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n")
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const run = () => env.DB.batch(statements(env.TEST_MANGA_SQL).map((s) => env.DB.prepare(s)));

describe("漫画の種データ（scripts/manga-works.sql）", () => {
  it("マガポケを止めた状態で入れ、10 作品を入れる。二度流しても同じ", async () => {
    await run();
    await run();
    const source = await env.DB.prepare("SELECT name, comments_enabled, terms_marker FROM manga_sources WHERE id = 'mgpk'").first();
    expect(source).toEqual({ name: "マガポケ", comments_enabled: 0, terms_marker: "2025年5月25日（現規約" });
    const { results } = await env.DB.prepare(
      "SELECT id, source_title_id, feed_url FROM manga_works WHERE source_id = 'mgpk' ORDER BY id",
    ).all<{ id: string; source_title_id: string; feed_url: string }>();
    expect(results).toHaveLength(10);
    for (const w of results) {
      expect(w.id).toBe(`mgpk-${w.source_title_id}`);
      expect(w.feed_url).toBe(`https://mgpk-cdn.magazinepocket.com/static/rss/${Number(w.source_title_id)}/feed.xml`);
    }
  });
});
