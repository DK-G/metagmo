// 取り下げの求めに応じる。一覧（takedowns.json）に足し、手元の分をすぐ消す。以後の収集でも読まない。
// 使い方:
//   node src/takedown.mjs source  mgpk                 取得元まるごと
//   node src/takedown.mjs work    mgpk 01524           作品 1 つ（targets.json の seriesId）
//   node src/takedown.mjs episode mgpk 447433          話 1 つ
//   node src/takedown.mjs comment mgpk <コメントの id>   コメント 1 件（書いた人からの求め）
//   node src/takedown.mjs find    mgpk "本文の一部"      コメントの id を探す（何も消さない）

import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, openDb } from "./db.mjs";
import { SOURCES } from "./sources.mjs";
import { applyTakedowns, isTakenDown, parseTakedowns, SCOPES, TAKEDOWNS_PATH } from "./takedowns.mjs";

const [scope, source, id] = process.argv.slice(2);
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};
if (scope !== "find" && !SCOPES.includes(scope)) fail(`1 つ目は ${[...SCOPES, "find"].join(" / ")} のどれか`);
if (!SOURCES[source]) fail(`取得元は ${Object.keys(SOURCES).join(" / ")} のどれか`);
if (scope !== "source" && !id) fail("3 つ目（id か、探す本文の一部）を渡してください");

const dir = dataDir();
const db = openDb(dir);

if (scope === "find") {
  const rows = db
    .prepare(
      `SELECT c.comment_id, c.posted_on, c.body, e.series_title, e.title FROM comments c
         LEFT JOIN episodes e ON e.source = c.source AND e.episode_id = c.episode_id
        WHERE c.source = ? AND instr(c.body, ?) > 0 LIMIT 50`,
    )
    .all(source, id);
  for (const r of rows) console.log(`${r.comment_id}\t${r.posted_on ?? "?"}\t${r.series_title ?? ""} ${r.title ?? ""}\t${r.body.replace(/\s+/g, " ").slice(0, 80)}`);
  console.log(`${rows.length} 件（上限 50）`);
} else {
  const data = JSON.parse(readFileSync(TAKEDOWNS_PATH, "utf8"));
  const items = parseTakedowns(JSON.stringify(data));
  const entry = { scope, source, ...(scope === "source" ? {} : { id }), on: new Date().toISOString().slice(0, 10) };
  const already = items.some((t) => t.scope === scope && t.source === source && (scope === "source" || t.id === id));
  if (!already) {
    data.items.push(entry);
    writeFileSync(TAKEDOWNS_PATH, JSON.stringify(data, null, 2) + "\n");
  }
  const { comments, episodes } = applyTakedowns(db, [entry]);
  // 書き出した CSV にも話の名前と件数が残るので消す（要る時は npm run trend で作り直す）。
  rmSync(join(dir, "exports"), { recursive: true, force: true });
  const line = `${new Date().toISOString()} 取り下げ ${scope} ${source}${id ? " " + id : ""}: コメント ${comments} 件・話 ${episodes} 件を消した${already ? "（一覧には前からある）" : ""}`;
  appendFileSync(join(dir, "collect.log"), line + "\n");
  console.log(line);
  if (!isTakenDown(parseTakedowns(readFileSync(TAKEDOWNS_PATH, "utf8")), { source, seriesId: id, episodeId: id, commentId: id })) fail("一覧に入っていない。takedowns.json を確かめてください");
  console.log("残りの手順: (1) takedowns.json を commit する (2) サイトに票が出ているなら https://metagmo.com/admin/manga で同じ範囲の本家の票を消す");
}
