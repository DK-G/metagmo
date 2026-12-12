// 取り下げの一覧（takedowns.json）。2026-12-12 Kira「技術的に読めるなら集め、取り下げの問い合わせがあれば応じる」。
// - 一覧は git に残す。手元の DB は作り直せる物の置き場（D:\dev\shared）にあり、DB だけに書くと
//   作り直した時に取り下げを忘れてまた読んでしまうため。
// - 一覧が読めない・形がおかしい時は例外にする（収集を始めない）。「取り下げなし」とは扱わない。

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SCOPES = ["source", "work", "episode", "comment"];
export const TAKEDOWNS_PATH = join(dirname(fileURLToPath(import.meta.url)), "..", "takedowns.json");

/** 一覧の形を確かめて items を返す。 */
export function parseTakedowns(text) {
  const data = JSON.parse(text);
  if (!Array.isArray(data?.items)) throw new Error("takedowns.json に items の並びが無い");
  for (const [i, t] of data.items.entries()) {
    const at = `takedowns.json の ${i + 1} 件目`;
    if (!SCOPES.includes(t.scope)) throw new Error(`${at}: scope が不正（${t.scope}）`);
    if (typeof t.source !== "string" || !t.source) throw new Error(`${at}: source が無い`);
    if (t.scope !== "source" && (typeof t.id !== "string" || !t.id)) throw new Error(`${at}: id が無い`);
  }
  return data.items;
}

export const loadTakedowns = (path = TAKEDOWNS_PATH) => parseTakedowns(readFileSync(path, "utf8"));

/** 取り下げの対象か。分かっている id だけ渡せばよい（source は必須）。 */
export function isTakenDown(items, { source, seriesId, episodeId, commentId }) {
  return items.some(
    (t) =>
      t.source === source &&
      (t.scope === "source" ||
        (t.scope === "work" && t.id === seriesId) ||
        (t.scope === "episode" && t.id === episodeId) ||
        (t.scope === "comment" && t.id === commentId)),
  );
}

/** 一覧に載っている分を DB から消す。返り値は消した件数。何度流しても同じ。 */
export function applyTakedowns(db, items) {
  let comments = 0;
  let episodes = 0;
  const run = (sql, ...args) => Number(db.prepare(sql).run(...args).changes);
  db.exec("BEGIN");
  try {
    for (const t of items) {
      if (t.scope === "source") {
        comments += run("DELETE FROM comments WHERE source = ?", t.source);
        episodes += run("DELETE FROM episodes WHERE source = ?", t.source);
      } else if (t.scope === "work") {
        comments += run(
          "DELETE FROM comments WHERE source = ? AND episode_id IN (SELECT episode_id FROM episodes WHERE source = ? AND series_id = ?)",
          t.source, t.source, t.id,
        );
        episodes += run("DELETE FROM episodes WHERE source = ? AND series_id = ?", t.source, t.id);
      } else if (t.scope === "episode") {
        comments += run("DELETE FROM comments WHERE source = ? AND episode_id = ?", t.source, t.id);
        episodes += run("DELETE FROM episodes WHERE source = ? AND episode_id = ?", t.source, t.id);
      } else {
        comments += run("DELETE FROM comments WHERE source = ? AND comment_id = ?", t.source, t.id);
      }
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  // 消した本文をファイルの空き領域にも WAL にも残さない。
  if (comments + episodes > 0) db.exec("VACUUM; PRAGMA wal_checkpoint(TRUNCATE);");
  return { comments, episodes };
}
