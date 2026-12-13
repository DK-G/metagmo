// 毎晩 03:23 のタスク（register-task.ps1）が動かす入口: 前の日に分けた票を本番へ入れ（publish.mjs）、続けて集める（collect.mjs）。
// 入れるのに失敗しても集めるのは続ける（次の夜にまとめて入れ直せる）。終了コードは悪い方を返す。

import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const run = (script, args = []) => spawnSync(process.execPath, [join(here, script), ...args], { stdio: "inherit" }).status ?? 1;

const published = run("publish.mjs");
const collected = run("collect.mjs");
process.exitCode = Math.max(published, collected);
