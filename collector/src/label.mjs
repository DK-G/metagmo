// Claude が書いた分類を手元に記録する。
// 使い方: node src/label.mjs [--replace] [--rebuild] <分類のファイル>
// 分類のファイル: 1 行 = "<コメントの id>\t<タグ>"。タグは labels.mjs の TAGS（13 個）か "none"（宣伝・意味の取れないものだけ）か、
//   その話だけのタグ（episode-tags.json に先に足したもの。D-029）。
// --replace: 分類済みのコメントも付け直す（付け直した分は本番へ入れ直す印に戻る）。
// --rebuild: ファイルに出てきた話の本家の票を、次の publish でいったん全部消して手元の分類から入れ直す（件数だけで入れた分を分け直した時など）。
// おかしな行が 1 つでもあれば何も記録せず、理由を出して終わる（直して流し直す）。

import { readFileSync } from "node:fs";
import { dataDir, openDb } from "./db.mjs";
import { ensureLabels, loadEpisodeTags, parseLabelLines, requestRebuild, saveLabels } from "./labels.mjs";

const args = process.argv.slice(2);
const replace = args.includes("--replace");
const rebuild = args.includes("--rebuild");
const file = args.find((a) => !a.startsWith("--"));
if (!file) {
  console.error("使い方: node src/label.mjs [--replace] [--rebuild] <分類のファイル>");
  process.exit(2);
}
const db = openDb();
ensureLabels(db);
const known = new Map(
  db
    .prepare(
      `SELECT c.source, c.comment_id, c.episode_id FROM comments c
        LEFT JOIN labels l ON l.source = c.source AND l.comment_id = c.comment_id
        WHERE ${replace ? "1 = 1" : "l.comment_id IS NULL"}`,
    )
    .all()
    .map((r) => [r.comment_id, { source: r.source, episode_id: r.episode_id }]),
);
const { ok, errors } = parseLabelLines(readFileSync(file, "utf8"), known, loadEpisodeTags(dataDir()));
if (errors.length > 0) {
  console.error(`記録しなかった（おかしな行 ${errors.length}）:\n${errors.slice(0, 30).join("\n")}`);
  process.exit(1);
}
const n = saveLabels(db, ok, undefined, { replace });
const byTag = {};
for (const r of ok) byTag[r.tag] = (byTag[r.tag] ?? 0) + 1;
console.log(`記録した: ${n} 件 ${JSON.stringify(byTag)}`);
if (rebuild) {
  const eps = [...new Set(ok.map((r) => `${r.source}\t${r.episode_id}`))];
  for (const key of eps) requestRebuild(db, ...key.split("\t"));
  console.log(`入れ直しの印: ${eps.map((k) => k.replace("\t", " ")).join("・")}`);
}
