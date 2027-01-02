// コメントごとの分類と、本番へ入れる SQL（labels.mjs）。本番の D1 の代わりに、Worker の migration を当てた SQLite へ流して確かめる。
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  COUNTED_ONLY,
  LABELS_PER_EPISODE,
  TAGS,
  addEpisodeTag,
  capped,
  keptComments,
  pendingComments,
  buildPublishSql,
  ensureLabels,
  episodeTagId,
  loadEpisodeTags,
  markPublished,
  parseLabelLines,
  requestRebuild,
  saveLabels,
  commentAnchor,
  factText,
} from "../src/labels.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const workerDir = join(here, "..", "..", "apps", "worker");

test("タグは Worker の TAG_VOCAB と同じ 13 個", () => {
  const src = readFileSync(join(workerDir, "src", "manga.ts"), "utf8");
  const block = /export const TAG_VOCAB = \[([\s\S]*?)\] as const/.exec(src)[1];
  assert.deepEqual([...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]), TAGS);
});

test("コメント欄の位置は Worker の commentAnchor と同じ", () => {
  const src = readFileSync(join(workerDir, "src", "manga.ts"), "utf8");
  const [, source, its, other] = /commentAnchor = [^\n]*sourceId === "(\w+)" \? "(#[\w-]+)" : "(#[\w-]+)"/.exec(src);
  assert.equal(commentAnchor(source), its);
  assert.equal(commentAnchor("mgpk"), other);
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
  // 読んだ件数 = 手元にある c2（件数だけ）＋手元から消えたが本番の票は残る c1（件数だけ）。c3 は取り下げで票ごと消えた。
  assert.deepEqual(imports(prod)[0], { entity_id: "mgpk-1", sample_size: 2, votes: 2, real: 2, model: "Claude（ブラウザ）" });
});

test("取り下げた作品（comments_blocked_at）には入れない。本番に無い話の分類は待たせる", () => {
  const { local, prod } = setup();
  prod.exec("UPDATE manga_works SET comments_blocked_at = 'x'");
  saveLabels(local, [{ source: "mgpk", comment_id: "d1", episode_id: "2", tag: "笑える" }]);
  prod.exec(buildPublishSql(local, site).statements.join("\n"));
  assert.equal(prod.prepare("SELECT COUNT(*) n FROM vote_imports WHERE entity_id = 'mgpk-2'").get().n, 0);
  assert.equal(buildPublishSql(local, [{ source: "mgpk", episode_id: "1" }]).statements.length, 0);
});

test("その話だけのタグ（D-029）: 決まり（20 字・1 話 2 つ・固定のタグと別の名前）と、その話でだけ使えること", () => {
  const dir = mkdtempSync(join(tmpdir(), "episode-tags-"));
  assert.equal(addEpisodeTag(dir, "mgpk", "1", "全裸で卓球"), true);
  assert.equal(addEpisodeTag(dir, "mgpk", "1", "全裸で卓球"), false);
  assert.throws(() => addEpisodeTag(dir, "mgpk", "1", "笑える"), /固定のタグ/);
  assert.throws(() => addEpisodeTag(dir, "mgpk", "1", "あ".repeat(21)), /20 字/);
  addEpisodeTag(dir, "mgpk", "1", "二つ目");
  assert.throws(() => addEpisodeTag(dir, "mgpk", "1", "三つ目"), /2 つまで/);
  const tags = loadEpisodeTags(dir);
  const known = new Map([["a", { source: "mgpk", episode_id: "1" }], ["b", { source: "mgpk", episode_id: "2" }]]);
  const { ok, errors } = parseLabelLines("a\t全裸で卓球\nb\t全裸で卓球\n", known, tags);
  assert.equal(ok.length, 1);
  assert.match(errors[0], /知らないタグ「全裸で卓球」/);
});

test("その話だけのタグは本番に無ければ作り、票はそこへ入る。収集の時刻と件数のファクトを書き、二度目は書き換える", () => {
  const { local, prod } = setup();
  saveLabels(local, [
    { source: "mgpk", comment_id: "d1", episode_id: "2", tag: "全裸で卓球" },
    { source: "mgpk", comment_id: "d2", episode_id: "2", tag: "笑える" },
  ]);
  local.prepare("UPDATE episodes SET fetched_at = '2026-12-13T07:44:50.000Z', comment_total = 954 WHERE episode_id = '2'").run();
  let plan = buildPublishSql(local, site, "2026-12-14T00:00:00.000Z");
  prod.exec(plan.statements.join("\n"));
  const tag = prod.prepare("SELECT id, (SELECT COUNT(*) FROM votes v WHERE v.tag_id = tags.id) AS n FROM tags WHERE entity_id = 'mgpk-2' AND tag_text = '全裸で卓球'").get();
  assert.deepEqual({ ...tag }, { id: episodeTagId("mgpk", "2", "全裸で卓球"), n: 1 });
  const fact = () => prod.prepare("SELECT content, source_url, status FROM facts WHERE id = 'mf-mgpk-2'").get();
  assert.equal(fact().content, "マガポケのコメント欄は2026年12月13日 16時ごろの時点で954 件。そのうち 2 件を読み、2 件を本家の感想の票にした（1 コメント = 1 票。宣伝と意味の取れないものは数えない）。");
  assert.equal(fact().source_url, "https://p/episode/2#comment");
  markPublished(local, plan.marks);

  local.prepare("INSERT INTO comments VALUES ('mgpk', 'd3', '2', NULL, NULL, 0, '本文', 'x', 'x')").run();
  saveLabels(local, [{ source: "mgpk", comment_id: "d3", episode_id: "2", tag: "none" }]);
  plan = buildPublishSql(local, site);
  prod.exec(plan.statements.join("\n"));
  assert.match(fact().content, /そのうち 3 件を読み、2 件を本家の感想の票にした/);
  assert.equal(prod.prepare("SELECT COUNT(*) n FROM facts WHERE entity_id = 'mgpk-2'").get().n, 1);
});

test("入れ直し: 件数だけで入れた分が残る話は入れ直さず、分け直した後は古い票を消して全部入れ直す", () => {
  const { local, prod } = setup();
  requestRebuild(local, "mgpk", "1");
  let plan = buildPublishSql(local, site);
  assert.match(plan.warnings.join(""), /件数だけで入れた分が 2 件残っている/);
  assert.equal(plan.statements.length, 0);

  // c1・c2 を分け直し、c3 も分ける → 古い票 v1・v2 は消え、3 票が入る。
  saveLabels(
    local,
    [
      { source: "mgpk", comment_id: "c1", episode_id: "1", tag: "全裸で卓球" },
      { source: "mgpk", comment_id: "c2", episode_id: "1", tag: "笑える" },
      { source: "mgpk", comment_id: "c3", episode_id: "1", tag: "全裸で卓球" },
    ],
    undefined,
    { replace: true },
  );
  plan = buildPublishSql(local, site);
  assert.equal(plan.rebuilt, 1);
  prod.exec(plan.statements.join("\n"));
  const votes = prod.prepare("SELECT v.id, t.tag_text FROM votes v JOIN tags t ON t.id = v.tag_id WHERE t.entity_id = 'mgpk-1' ORDER BY v.id").all().map((r) => `${r.id}:${r.tag_text}`);
  assert.deepEqual(votes, ["mc-mgpk-c1:全裸で卓球", "mc-mgpk-c2:笑える", "mc-mgpk-c3:全裸で卓球"]);
  assert.deepEqual(imports(prod)[0], { entity_id: "mgpk-1", sample_size: 3, votes: 3, real: 3, model: "Claude（ブラウザ）" });
  markPublished(local, plan.marks);
  assert.equal(buildPublishSql(local, site).statements.length, 0);
});

test("50 件を超える話も全部を書き出して票にする。50 件の上限のころに外した票は、分け直さずに戻る（D-042）", () => {
  const { local, prod } = setup();
  const epSite = [{ source: "mgpk", episode_id: "2", published_at: "2026-12-16T15:00:00.000Z" }];
  const add = local.prepare("INSERT INTO comments VALUES ('mgpk', ?, '2', NULL, NULL, 0, '本文', 'x', 'x')");
  for (let i = 1; i <= 300; i++) add.run(`f${i}`);
  // f1 は、上限があったころに票にしてから外したコメント。
  local.prepare("INSERT INTO labels VALUES ('mgpk', 'f1', '2', '神回', 'x', 'x', 'x')").run();
  const rows = pendingComments(local, epSite);
  assert.equal(rows.length, 301); // f2〜f300 と d1・d2
  saveLabels(local, rows.map((r) => ({ source: "mgpk", comment_id: r.comment_id, episode_id: "2", tag: "笑える" })));
  const plan = buildPublishSql(local, epSite);
  prod.exec(plan.statements.join("\n"));
  markPublished(local, plan.marks);
  assert.deepEqual(imports(prod)[1], { entity_id: "mgpk-2", sample_size: 302, votes: 302, real: 302, model: "Claude（定期実行）" });
  assert.equal(buildPublishSql(local, epSite).statements.length, 0);
});

test("1 話の上限（安全弁）: いいねの上位だけ書き出して票にし、読み直しで上位から落ちた票は外し、戻れば分け直さずに入れ直す", () => {
  const N = LABELS_PER_EPISODE;
  const { local, prod } = setup();
  const capSite = [{ source: "mgpk", episode_id: "1" }, { source: "mgpk", episode_id: "2", published_at: "2026-12-16T15:00:00.000Z" }];
  const add = local.prepare("INSERT INTO comments VALUES ('mgpk', ?, '2', NULL, NULL, ?, '本文', 'x', 'x')");
  for (let i = 1; i <= N + 5; i++) add.run(`e${i}`, N + 50 - i); // e1 がいちばん多い。d1・d2 は 0 件
  const likes = local.prepare("UPDATE comments SET likes = ? WHERE comment_id = ?");
  const votesOn2 = () =>
    prod
      .prepare("SELECT v.id FROM votes v JOIN tags t ON t.id = v.tag_id WHERE t.entity_id = 'mgpk-2' ORDER BY v.id")
      .all()
      .map((r) => r.id);
  const publish = () => {
    const plan = buildPublishSql(local, capSite);
    prod.exec(plan.statements.join("\n"));
    markPublished(local, plan.marks);
    return plan;
  };

  const first = pendingComments(local, capSite).filter((r) => r.episode_id === "2");
  assert.equal(first.length, N);
  assert.deepEqual(first.slice(0, 2).map((r) => r.comment_id), ["e1", "e2"]);
  assert.ok(!first.some((r) => [`e${N + 1}`, "d1"].includes(r.comment_id)));
  saveLabels(local, first.map((r) => ({ source: "mgpk", comment_id: r.comment_id, episode_id: "2", tag: r.comment_id === "e2" ? "none" : "笑える" })));
  publish();
  assert.equal(votesOn2().length, N - 1);
  assert.deepEqual(imports(prod)[1], { entity_id: "mgpk-2", sample_size: N, votes: N - 1, real: N - 1, model: "Claude（定期実行）" });

  // 読み直しで N+1 番目が上位に入り、N 番目が落ちる。書き出すのは N+1 番目だけ。
  likes.run(N + 1000, `e${N + 1}`);
  const pendingOn2 = () => pendingComments(local, capSite).filter((r) => r.episode_id === "2").map((r) => r.comment_id);
  assert.deepEqual(pendingOn2(), [`e${N + 1}`]);
  saveLabels(local, [{ source: "mgpk", comment_id: `e${N + 1}`, episode_id: "2", tag: "神回" }]);
  publish();
  assert.ok(votesOn2().includes(`mc-mgpk-e${N + 1}`));
  assert.ok(!votesOn2().includes(`mc-mgpk-e${N}`));
  assert.equal(imports(prod)[1].sample_size, N);
  assert.equal(imports(prod)[1].real, N - 1);

  // N 番目が上位に戻り、N-1 番目が落ちる。分け直さずに N 番目の票が戻る。
  likes.run(N + 2000, `e${N}`);
  assert.deepEqual(pendingOn2(), []);
  publish();
  assert.ok(votesOn2().includes(`mc-mgpk-e${N}`));
  assert.ok(!votesOn2().includes(`mc-mgpk-e${N - 1}`));
  assert.equal(imports(prod)[1].real, N - 1);
  assert.equal(buildPublishSql(local, capSite).statements.length, 0);

  // 上限を当てない話（published_at が無い・12-15 より前）は今までどおり全部。12-15 0 時に出た話からは当てる。
  assert.equal(capped({ source: "mgpk", episode_id: "1" }), false);
  assert.equal(capped({ source: "mgpk", episode_id: "1", published_at: "2026-12-14T14:59:59.000Z" }), false);
  assert.equal(capped({ source: "mgpk", episode_id: "1", published_at: "2026-12-14T15:00:00.000Z" }), true);
  assert.equal(keptComments(local, capSite[0]), null);
});

test("ファクトの文: 画面に出る上限のある取得元は、上限を超えた話にだけそう書く", () => {
  const at = "2027-01-02T03:14:00Z";
  assert.match(factText({ source: "webry", total: 294, read: 100, votes: 100, fetchedAt: at }), /294 件。ブラウザ版に出るのは、いいねの多い順に 100 件まで。そのうち 100 件を読み/);
  assert.doesNotMatch(factText({ source: "webry", total: 43, read: 41, votes: 39, fetchedAt: at }), /まで。/);
  assert.doesNotMatch(factText({ source: "mgpk", total: 294, read: 294, votes: 294, fetchedAt: at }), /まで。/);
});
