// Windows のタスクが動かす入口（register-task.ps1）。
//   夜 03:23（metagmo-comment-collector）: 分けてある票を本番へ入れ（publish.mjs）、続けて本番の話を集める（collect.mjs --site）。
//   朝（metagmo-comment-publish、--publish-only）: 夜に集めて朝に Claude が分けた票を本番へ入れる（D-034・2026-12-16 Kira
//   「翌日の朝のうちに票まで入れる」）。
// 入れるのに失敗しても集めるのは続ける（次の回にまとめて入れ直せる）。終了コードは悪い方を返す。

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const run = (script, args = []) => spawnSync(process.execPath, [join(here, script), ...args], { stdio: "inherit" }).status ?? 1;

const published = run("publish.mjs");
const collected = process.argv.includes("--publish-only") ? 0 : run("collect.mjs", ["--site"]);
process.exitCode = Math.max(published, collected);
