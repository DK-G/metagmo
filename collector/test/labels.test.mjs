// コメントごとの分類と、本番へ入れる SQL（labels.mjs）。本番の D1 の代わりに、Worker の migration を当てた SQLite へ流して確かめる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COUNTED_ONLY, TAGS, buildPublishSql, ensureLabels, markPublished, parseLabelLines, saveLabels } from "../src/labels.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const workerDir = join(here, "..", "..", "apps", "worker");

test("タグは Worker の TAG_VOCAB と同じ 13 個", () => {
  const src = readFileSync(join(workerDir, "src", "manga.ts"), "utf8");
  const block = /export const TAG_VOCAB = \[([\s\S]*?)\] as const/.exec(src)[1];
  assert.deepEqual([...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]), TAGS);
});

test("分類の行を読む: 知らないタグ・知らない id・重複・形の崩れを理由つきで返す", () => {
  const known = new Map([["a", { source: "mgpk", episode_id: "1" }], ["b", { source: "mgpk", episode_id: "1" }]]);
  const { ok, errors } = parseLabelLines("# 見出し\na\t笑える\nb\t好き\nc\t笑える\na\t神回\nb\n", known);
  assert.deepEqual(ok, [{ source: "mgpk", episode_id: "1", comment_id: "a", tag: "笑える" }]);
  assert.equal(errors.length, 4);
  assert.match(errors.join("\n"), /知らないタグ「好き」/);
  assert.match(errors.join("\n"), /書き出していない id c/);
  assert.match(errors.join("\n"), /二度ある/);
});

/** 手元の DB（collector）と本番の代わり（Worker の migration を当てた SQLite）を作る。 */
function setup() {
  const local = new DatabaseSync(":memory:");
  local.exec(`CREATE TABLE comments (source TEXT, comment_id TEXT, episode_id TEXT, seq INTEGER, posted_on TEXT, likes INTEGER, body TEXT, first_seen_at TEXT, last_seen_at TEXT, PRIMARY KEY (source, comment_id));
    CREATE TABLE episodes (source TEXT, episode_id TEXT, series_id TEXT, series_title TEXT, title TEXT, url TEXT, published_at TEXT, prev_url TEXT, next_url TEXT, comment_total INTEGER, fetched_at TEXT, PRIMARY KEY (source, episode_id));`);
  ensureLabels(local);
  const prod = new DatabaseSync(":memory:");
  const migDir = join(workerDir, "migrations");
  for (const f of readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort()) prod.exec(readFileSync(join(migDir, f), "utf8"));
  prod.exec(`INSERT INTO manga_sources (id, name, site_url, terms_url, terms_marker) VALUES ('mgpk','マガポケ','https://p','t','m');
    INSERT INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url) VALUES ('w1','mgpk','1','作品','u','f');`);
  for (const ep of ["1", "2"]) {
    prod.prepare("INSERT INTO entities (id, title, summary) VALUES (?, ?, 's')").run(`mgpk-${ep}`, ep);
    for (const t of TAGS) prod.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, ?, ?)").run(`t-${ep}-${t}`, `mgpk-${ep}`, t);
    prod
      .prepare("INSERT INTO manga_episodes (entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at) VALUES (?, 'w1', ?, 't', ?, '2026-12-01', '2026-12-08')")
      .run(`mgpk-${ep}`, ep, `https://p/episode/${ep}`);
    local.prepare("INSERT INTO episodes VALUES ('mgpk', ?, '1', '作品', 't', ?, '2026-12-01', NULL, NULL, ?, NULL)").run(ep, `https://p/episode/${ep}`, 10);
  }
  // 話 1 は、仕組みの前に件数だけで入れてある（コメント c1・c2 → 票 2）。
  prod.exec(`INSERT INTO vote_imports (id, source_id, entity_id, source_url, method, model, sample_size, total_comments, votes, fetched_at)
      VALUES ('old-imp','mgpk','mgpk-1','https://p/episode/1#comment','manual_read','Claude（ブラウザ）',2,10,2,'2026-12-13');
    INSERT INTO votes (id, tag_id, vote_type, is_bot, import_id, created_at) VALUES ('v1','t-1-笑える','up',1,'old-imp','x'), ('v2','t-1-尊い','up',1,'old-imp','x');
    UPDATE manga_episodes SET comments_done_at = '2026-12-13' WHERE entity_id = 'mgpk-1';`);
  const addComment = (id, ep) => local.prepare("INSERT INTO comments VALUES ('mgpk', ?, ?, NULL, NULL, 0, '本文', 'x', 'x')").run(id, ep);
  for (const [id, ep] of [["c1", "1"], ["c2", "1"], ["c3", "1"], ["d1", "2"], ["d2", "2"]]) addComment(id, ep);
  for (const id of ["c1", "c2"]) local.prepare("INSERT INTO labels VALUES ('mgpk', ?, '1', ?, 'x', 'x', NULL)").run(id, COUNTED_ONLY);
  return { local, prod };
}

const site = [{ source: "mgpk", episode_id: "1" }, { source: "mgpk", episode_id: "2" }];
const imports = (prod) =>
  prod
    .prepare(
      "SELECT i.entity_id, i.sample_size, i.votes, (SELECT COUNT(*) FROM votes v WHERE v.import_id = i.id) AS real, i.model FROM vote_imports i ORDER BY i.entity_id",
    )
    .all()
    .map((r) => ({ ...r }));

test("新しい分類を入れる: 既にある取り込みへ足し、新しい話は取り込みを作る。none は票にしないが読んだ件数に入る", () => {
  const { local, prod } = setup();
  saveLabels(local, [
    { source: "mgpk", comment_id: "c3", episode_id: "1", tag: "設定に無理がある" },
    { source: "mgpk", comment_id: "d1", episode_id: "2", tag: "その他" },
    { source: "mgpk", comment_id: "d2", episode_id: "2", tag: "none" },
  ]);
  const plan = buildPublishSql(local, site, "2026-12-14T00:00:00.000Z");
  assert.equal(plan.votes, 2);
  prod.exec(plan.statements.join("\n"));
  assert.deepEqual(imports(prod), [
    { entity_id: "mgpk-1", sample_size: 3, votes: 3, real: 3, model: "Claude（ブラウザ）" },
    { entity_id: "mgpk-2", sample_size: 2, votes: 1, real: 1, model: "Claude（定期実行）" },
  ]);
  assert.equal(prod.prepare("SELECT COUNT(*) n FROM manga_episodes WHERE comments_done_at IS NOT NULL").get().n, 2);

  // 同じ SQL をもう一度流しても増えない。印を付けた後は入れる物が無い。
  prod.exec(plan.statements.join("\n"));
  assert.deepEqual(imports(prod).map((r) => r.real), [3, 1]);
  markPublished(local, plan.marks);
  assert.equal(buildPublishSql(local, site).statements.length, 0);
});

test("取り下げで手元から消えたコメントは、その票だけ消して数え直す。件数だけで入れた分は消せないと数で返す", () => {
  const { local, prod } = setup();
  saveLabels(local, [{ source: "mgpk", comment_id: "c3", episode_id: "1", tag: "神回" }]);
  let plan = buildPublishSql(local, site);
  prod.exec(plan.statements.join("\n"));
  markPublished(local, plan.marks);
  local.exec("DELETE FROM comments WHERE comment_id IN ('c3', 'c1')");
  plan = buildPublishSql(local, site);
  assert.equal(plan.removed, 2);
  assert.equal(plan.unremovable, 1);
  prod.exec(plan.statements.join("\n"));
  assert.deepEqual(imports(prod)[0], { entity_id: "mgpk-1", sample_size: 1, votes: 2, real: 2, model: "Claude（ブラウザ）" });
});

test("取り下げた作品（comments_blocked_at）には入れない。本番に無い話の分類は待たせる", () => {
  const { local, prod } = setup();
  prod.exec("UPDATE manga_works SET comments_blocked_at = 'x'");
  saveLabels(local, [{ source: "mgpk", comment_id: "d1", episode_id: "2", tag: "笑える" }]);
  prod.exec(buildPublishSql(local, site).statements.join("\n"));
  assert.equal(prod.prepare("SELECT COUNT(*) n FROM vote_imports WHERE entity_id = 'mgpk-2'").get().n, 0);
  assert.equal(buildPublishSql(local, [{ source: "mgpk", episode_id: "1" }]).statements.length, 0);
});
