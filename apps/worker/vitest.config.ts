import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(async () => {
  const migrations = await readD1Migrations(path.join(here, "migrations"));
  // 手元の見本データ（Q-019）。test/seed-local.test.ts が流して、トップに 3 ページ出ることを確かめる。
  const seedSql = await readFile(path.join(here, "scripts", "seed-local.sql"), "utf8");
  // 漫画の取得元と作品（D-021）。test/manga-seed.test.ts が流す。
  const mangaSql = await readFile(path.join(here, "scripts", "manga-works.sql"), "utf8");

  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: { TEST_MIGRATIONS: migrations, TEST_SEED_SQL: seedSql, TEST_MANGA_SQL: mangaSql, TURNSTILE_SECRET_KEY: "test-secret", IP_HASH_KEY: "test-ip-key", ADMIN_REQUIRE_ACCESS: "0" },
          // Worker の外向きの通信は外へ出さずにここで受ける。Turnstile は "pass" のトークンだけ通す。
          outboundService: async (request: Request) => {
            if (new URL(request.url).hostname !== "challenges.cloudflare.com") {
              return new Response("blocked in tests", { status: 502 });
            }
            const form = await request.formData();
            return Response.json({ success: form.get("secret") === "test-secret" && form.get("response") === "pass" });
          },
        },
      }),
    ],
    test: {
      setupFiles: ["./test/apply-migrations.ts"],
      // 既定の 5 秒だと、PC が混んでいる時に 60 回続けて送る流量制限のテスト 2 件が時間切れになる
      // （2026-12-19 に main でも 3 回続けて再現。単独で流すと通る）。
      testTimeout: 20_000,
    },
  };
});
