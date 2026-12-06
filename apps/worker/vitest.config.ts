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
  // 12-06 に足す 5 作品。同じテストが続けて流す。
  const mangaSql1206 = await readFile(path.join(here, "scripts", "manga-works-1206.sql"), "utf8");

  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: { TEST_MIGRATIONS: migrations, TEST_SEED_SQL: seedSql, TEST_MANGA_SQL: mangaSql, TEST_MANGA_SQL_1206: mangaSql1206, TURNSTILE_SECRET_KEY: "test-secret", IP_HASH_KEY: "test-ip-key", ADMIN_REQUIRE_ACCESS: "0" },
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
    },
  };
});
