// Claude が書いた分類を手元に記録する。使い方: node src/label.mjs <分類のファイル>
// 分類のファイル: 1 行 = "<コメントの id>\t<タグ>"。タグは labels.mjs の TAGS（13 個）か "none"（宣伝・意味の取れないものだけ）。
// おかしな行が 1 つでもあれば何も記録せず、理由を出して終わる（直して流し直す）。

import { readFileSync } from "node:fs";
import { openDb } from "./db.mjs";
import { ensureLabels, parseLabelLines, saveLabels } from "./labels.mjs";

const file = process.argv[2];
if (!file) {
  console.error("使い方: node src/label.mjs <分類のファイル>");
  process.exit(2);
}
const db = openDb();
ensureLabels(db);
const known = new Map(
  db
    .prepare(
      `SELECT c.source, c.comment_id, c.episode_id FROM comments c
        LEFT JOIN labels l ON l.source = c.source AND l.comment_id = c.comment_id WHERE l.comment_id IS NULL`,
    )
    .all()
    .map((r) => [r.comment_id, { source: r.source, episode_id: r.episode_id }]),
);
const { ok, errors } = parseLabelLines(readFileSync(file, "utf8"), known);
if (errors.length > 0) {
  console.error(`記録しなかった（おかしな行 ${errors.length}）:\n${errors.slice(0, 30).join("\n")}`);
  process.exit(1);
}
const n = saveLabels(db, ok);
const byTag = {};
for (const r of ok) byTag[r.tag] = (byTag[r.tag] ?? 0) + 1;
console.log(`記録した: ${n} 件 ${JSON.stringify(byTag)}`);
