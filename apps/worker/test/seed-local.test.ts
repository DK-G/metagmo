import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

// 手元の見本データ scripts/seed-local.sql（Q-019）を、npm run seed:local と同じ順で流して確かめる。
// SQL は vitest.config.ts が TEST_SEED_SQL として渡す。1 文は「;」で行が終わる形なので、そこで切る。
const BASE = "https://example.com";
const SEED_PREFIX = "5eed0000-";

function seedStatements(sql: string): string[] {
  const body = sql
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
  return body
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

async function runSeed() {
  const statements = seedStatements(env.TEST_SEED_SQL);
  await env.DB.batch(statements.map((s) => env.DB.prepare(s)));
}

const count = async (sql: string) =>
  ((await env.DB.prepare(sql).first<{ n: number }>()) ?? { n: -1 }).n;

describe("手元の見本データ（scripts/seed-local.sql）", () => {
  it("流すとトップ / に見本の 3 ページが出る", async () => {
    await runSeed();
    const res = await SELF.fetch(`${BASE}/`);
    expect(res.status).toBe(200);
    const html = await res.text();
    const links = [...html.matchAll(/href="\/p\/(5eed0000-[0-9a-f-]{27})"/g)].map((m) => m[1]);
    expect(new Set(links).size).toBe(3);
    for (const title of ["生成AIと学習", "地方観光とSNS", "在宅勤務"]) expect(html).toContain(title);
  });

  it("2 度流しても行が増えず、手で足したページは消さない", async () => {
    await env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES ('hand-made', '手で足したページ', '要約')").run();
    await runSeed();
    const before = await count("SELECT COUNT(*) AS n FROM votes");
    await runSeed();
    expect(await count("SELECT COUNT(*) AS n FROM votes")).toBe(before);
    expect(await count(`SELECT COUNT(*) AS n FROM entities WHERE id LIKE '${SEED_PREFIX}%'`)).toBe(3);
    expect(await count("SELECT COUNT(*) AS n FROM entities WHERE id = 'hand-made'")).toBe(1);
  });

  it("票は書いた数どおりに入り、直近一週間の票もある（人の票・印なし）", async () => {
    await runSeed();
    // 1 行目のタグ 201「調べる入口として便利」: 賛成 18・反対 4。
    const row = await env.DB.prepare(
      "SELECT SUM(vote_type = 'up') AS up, SUM(vote_type = 'down') AS down FROM votes WHERE tag_id = ?",
    )
      .bind("5eed0000-0000-4000-8000-000000000201")
      .first<{ up: number; down: number }>();
    expect(row).toEqual({ up: 18, down: 4 });
    expect(await count("SELECT COUNT(*) AS n FROM votes WHERE tag_id LIKE '5eed0000-%'")).toBe(295);
    expect(
      await count(
        "SELECT COUNT(*) AS n FROM votes WHERE tag_id LIKE '5eed0000-%' AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')",
      ),
    ).toBeGreaterThan(0);
    expect(await count("SELECT COUNT(*) AS n FROM votes WHERE tag_id LIKE '5eed0000-%' AND is_bot != 0")).toBe(0);
  });

  it("見本のページは視界つきで 200 を返す（輪郭・帯の出る 3 タグ以上）", async () => {
    await runSeed();
    for (const query of ["", "?recent=1", "?consensus=1", "?controversy=1", "?nobot=1"]) {
      const res = await SELF.fetch(`${BASE}/p/5eed0000-0000-4000-8000-000000000001${query}`);
      expect(res.status, query).toBe(200);
      expect(await res.text()).toContain("生成AIと学習");
    }
  });
});
