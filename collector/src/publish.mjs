// 記録した分類を本番の「本家の票」に入れる（毎晩 03:23 と朝、nightly.mjs から。D:\dev\AGENTS.md の例外 2026-12-13）。
// 使い方: node src/publish.mjs [--dry-run] [--local]
//   --local: 本番でなく手元の D1（wrangler dev と同じ置き場所）で試す。本番に入れた印と混ざらないよう、METAGMO_COMMENTS_DIR で別の置き場所を指すのが必須。
//   1. 本番にある話の一覧を読む（wrangler で SELECT）→ site-episodes.json（pending.mjs が使う）
//   2. 入れる SQL を作る（labels.mjs の buildPublishSql）。無ければ終わる
//   3. --dry-run でなければ本番 D1 に流し、手元に「入れた」印を付け、取り込みの票の数が数え直した値と合うか確かめる
// 書くのは漫画の話の本家の票（votes の BOT の印つき・vote_imports・manga_episodes.comments_done_at）だけ。
// コードの deploy・merge・push はしない。失敗したら印を付けず、理由を collect.log に残して終わる（次の夜にやり直す）。

import { execSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir, openDb } from "./db.mjs";
import { buildPublishSql, markPublished } from "./labels.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const WORKER_DIR = process.env.METAGMO_WORKER_DIR || join(here, "..", "..", "apps", "worker");
const DB_NAME = "metagmo";
const dryRun = process.argv.includes("--dry-run");
const local = process.argv.includes("--local");
if (local && !process.env.METAGMO_COMMENTS_DIR) {
  console.error("--local は METAGMO_COMMENTS_DIR で試し用の置き場所を指してから使う（本番用の DB に「入れた」印を付けないため）");
  process.exit(2);
}
const dir = dataDir();
const log = (msg) => {
  const line = `${new Date().toISOString()} publish: ${msg}`;
  console.log(line);
  appendFileSync(join(dir, "collect.log"), line + "\n");
};

/** wrangler d1 execute を本番に向けて流し、JSON の結果を返す。 */
function d1(args) {
  const npx = join(dirname(process.execPath), process.platform === "win32" ? "npx.cmd" : "npx");
  const out = execSync(`"${npx}" --no-install wrangler d1 execute ${DB_NAME} ${local ? "--local" : "--remote"} --json ${args}`, {
    cwd: WORKER_DIR,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(out.slice(out.indexOf("[")));
}

async function main() {
  const db = openDb(dir);
  // published_at は 1 話の上限を当てるかの判断（labels.mjs の capped）、URL と題は収集（collect.mjs --site）が使う。
  const site = d1(
    `--command "SELECT w.source_id AS source, e.source_episode_id AS episode_id, e.published_at, e.episode_url, e.title, w.title AS work_title, w.source_title_id AS series_id FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id WHERE w.comments_blocked_at IS NULL ORDER BY e.published_at DESC"`,
  )[0].results;
  writeFileSync(join(dir, "site-episodes.json"), JSON.stringify({ fetched_at: new Date().toISOString(), episodes: site }, null, 1));
  const plan = buildPublishSql(db, site);
  if (plan.statements.length === 0) {
    for (const w of plan.warnings ?? []) log(`⚠ ${w}`);
    log(`入れる物なし（本番の話 ${site.length}）`);
    return;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = join(dir, `publish-${stamp}.sql`);
  writeFileSync(file, plan.statements.join("\n") + "\n");
  for (const w of plan.warnings ?? []) log(`⚠ ${w}`);
  const what = `話 ${plan.episodes}・票 ${plan.votes}・消す票 ${plan.removed - plan.unremovable}${plan.unremovable ? `（件数だけで入れた分で消せない ${plan.unremovable}）` : ""}${plan.rebuilt ? `・入れ直した話 ${plan.rebuilt}` : ""}`;
  if (dryRun) {
    log(`dry-run: ${what}。SQL は ${file}`);
    return;
  }
  d1(`--file "${file}"`);
  markPublished(db, plan.marks);
  const check = d1(
    `--command "SELECT COUNT(*) AS n FROM vote_imports i WHERE i.votes <> (SELECT COUNT(*) FROM votes v WHERE v.import_id = i.id)"`,
  )[0].results[0].n;
  log(`入れた: ${what}${check ? `。⚠ 票の数が合わない取り込み ${check}` : ""}`);
  if (check) process.exitCode = 3;
}

main().catch((e) => {
  log(`失敗（印は付けていない。次の夜にやり直す）: ${String(e.stderr || e.message).split("\n").filter(Boolean).slice(-3).join(" / ")}`);
  process.exitCode = 1;
});
