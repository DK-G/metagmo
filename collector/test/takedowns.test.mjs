import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, upsertComments, upsertEpisode } from "../src/db.mjs";
import { applyTakedowns, isTakenDown, loadTakedowns, parseTakedowns } from "../src/takedowns.mjs";

const ep = (source, seriesId, episodeId) => ({
  source, seriesId, episodeId, title: episodeId, url: "u", publishedAt: "2026-12-01T00:00:00Z", fetchedAt: "2026-12-02T00:00:00Z",
});
const c = (id, body = "本文") => ({ id, seq: null, body, likes: 0, postedOn: "2026-12-01" });

function seeded(t) {
  const dir = mkdtempSync(join(tmpdir(), "metagmo-"));
  const db = openDb(dir);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  for (const [s, w, e] of [["a", "w1", "e1"], ["a", "w1", "e2"], ["a", "w2", "e3"], ["b", "w1", "e1"]]) {
    upsertEpisode(db, ep(s, w, e));
    upsertComments(db, s, e, [c(`${e}-1`, `秘密の文${s}${e}`), c(`${e}-2`)], "2026-12-02T00:00:00Z");
  }
  return { db, dir, left: (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n };
}

test("取得元・作品・話・コメントの単位で、その範囲だけ消える", (t) => {
  const { db, left } = seeded(t);
  assert.deepEqual(applyTakedowns(db, [{ scope: "comment", source: "a", id: "e1-1" }]), { comments: 1, episodes: 0 });
  assert.deepEqual(applyTakedowns(db, [{ scope: "episode", source: "a", id: "e2" }]), { comments: 2, episodes: 1 });
  assert.deepEqual(applyTakedowns(db, [{ scope: "work", source: "a", id: "w1" }]), { comments: 1, episodes: 1 });
  assert.equal(left("comments"), 4); // a/e3 と b/e1（同じ id でも別の取得元は残る）
  assert.deepEqual(applyTakedowns(db, [{ scope: "source", source: "a" }]), { comments: 2, episodes: 1 });
  assert.equal(left("comments"), 2);
  assert.deepEqual(applyTakedowns(db, [{ scope: "source", source: "a" }]), { comments: 0, episodes: 0 });
});

test("消した本文は DB のファイルにも残らない", (t) => {
  const { db, dir } = seeded(t);
  applyTakedowns(db, [{ scope: "source", source: "a" }]);
  const read = (f) => {
    try {
      return readFileSync(join(dir, f));
    } catch {
      return Buffer.alloc(0);
    }
  };
  const bytes = Buffer.concat([read("comments.db"), read("comments.db-wal")]);
  assert.equal(bytes.includes(Buffer.from("秘密の文ae1")), false);
  assert.equal(bytes.includes(Buffer.from("秘密の文be1")), true);
});

test("isTakenDown は範囲に入る物だけ当たる", () => {
  const items = [{ scope: "work", source: "a", id: "w1" }, { scope: "episode", source: "b", id: "e9" }];
  assert.equal(isTakenDown(items, { source: "a", seriesId: "w1", episodeId: "x" }), true);
  assert.equal(isTakenDown(items, { source: "b", seriesId: "w1" }), false);
  assert.equal(isTakenDown(items, { source: "b", episodeId: "e9" }), true);
  assert.equal(isTakenDown(items, { source: "a" }), false);
});

test("一覧がおかしい時は例外にする（取り下げなしとして進めない）", () => {
  for (const bad of ["", "{}", '{"items":[{"scope":"all","source":"a"}]}', '{"items":[{"scope":"work","source":"a"}]}', '{"items":[{"scope":"source"}]}']) {
    assert.throws(() => parseTakedowns(bad));
  }
  assert.ok(Array.isArray(loadTakedowns()));
});
