// 未分類のコメントを書き出す（Claude の定期実行が読む）。本番にある話の分だけ（site-episodes.json。publish.mjs が毎晩書く）。
// 使い方: node src/pending.mjs [--out <ファイル>] [--limit 800]
// 書き出す形: 先頭行に件数、続けて「## <取得元> <話の番号> <作品> <話>」の見出しと「<コメントの id>\t<本文（改行は空白に、300 字まで）>」。
// 本文はこのファイルと手元の DB にしか置かない（公開しない。README「決まり」）。

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { dataDir, openDb } from "./db.mjs";
import { pendingComments } from "./labels.mjs";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};

const dir = dataDir();
const sitePath = join(dir, "site-episodes.json");
if (!existsSync(sitePath)) {
  console.error(`${sitePath} が無い。先に node src/publish.mjs（--dry-run でも可）で本番の話の一覧を取る`);
  process.exit(2);
}
const site = JSON.parse(readFileSync(sitePath, "utf8")).episodes;
const db = openDb(dir);
const limit = Number(arg("--limit", "800"));
const rows = pendingComments(db, site, limit);
const titles = db.prepare("SELECT series_title, title FROM episodes WHERE source = ? AND episode_id = ?");
let out = `# 未分類 ${rows.length} 件（上限 ${limit}）\n`;
let last = "";
for (const r of rows) {
  const key = `${r.source} ${r.episode_id}`;
  if (key !== last) {
    const t = titles.get(r.source, r.episode_id) ?? {};
    out += `## ${key} ${t.series_title ?? ""} ${t.title ?? ""}\n`;
    last = key;
  }
  out += `${r.comment_id}\t${r.body.replace(/\s+/g, " ").slice(0, 300)}\n`;
}
const file = arg("--out", join(dir, "pending.txt"));
writeFileSync(file, out);
console.log(`未分類 ${rows.length} 件を ${file} に書いた`);
