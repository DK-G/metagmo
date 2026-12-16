import { test } from "node:test";
import assert from "node:assert/strict";
import { needsFetch, normalizeDate, parseCount, shouldStopOnStatus, siteReadDue, splitNumbered, withinBackfill } from "../src/policy.mjs";

const DAY = 86400000;
const now = Date.parse("2026-12-11T00:00:00Z");
const iso = (msAgo) => new Date(now - msAgo).toISOString();

test("needsFetch: 読んだことが無い話は読む", () => {
  assert.equal(needsFetch(iso(500 * DAY), null, now), true);
});

test("needsFetch: 新しい話は 6 日ごと、120 日までは 30 日ごと、それより古い話は読み直さない", () => {
  assert.equal(needsFetch(iso(10 * DAY), iso(5 * DAY), now), false);
  assert.equal(needsFetch(iso(10 * DAY), iso(6 * DAY), now), true);
  assert.equal(needsFetch(iso(60 * DAY), iso(29 * DAY), now), false);
  assert.equal(needsFetch(iso(60 * DAY), iso(31 * DAY), now), true);
  assert.equal(needsFetch(iso(200 * DAY), iso(300 * DAY), now), false);
});

test("siteReadDue: 翌日・8 日目・15 日目に 1 回ずつ読み、晩を飛ばしても次の晩に読む（D-034）", () => {
  const pub = Date.parse("2026-12-15T15:00:00Z"); // 12-16 0 時（日本時間）
  const at = (h) => pub + h * 3600e3;
  const P = new Date(pub).toISOString();
  const read = (h) => new Date(at(h)).toISOString();
  assert.equal(siteReadDue(P, null, at(3.4)), false); // 公開の 3 時間後（その日の 03:23）はまだ
  assert.equal(siteReadDue(P, null, at(27.4)), true); // 翌日の 03:23
  assert.equal(siteReadDue(P, read(3.4), at(27.4)), true); // 公開直後に読んでいても翌日に読む
  assert.equal(siteReadDue(P, read(27.4), at(51.4)), false);
  assert.equal(siteReadDue(P, read(27.4), at(8 * 24 + 3.4)), true);
  assert.equal(siteReadDue(P, read(8 * 24 + 3.4), at(9 * 24 + 3.4)), false);
  assert.equal(siteReadDue(P, read(27.4), at(10 * 24)), true); // 8 日目の晩を飛ばした
  assert.equal(siteReadDue(P, read(8 * 24 + 3.4), at(15 * 24 + 3.4)), true);
  assert.equal(siteReadDue(P, read(15 * 24 + 3.4), at(40 * 24)), false);
});

test("withinBackfill", () => {
  assert.equal(withinBackfill(iso(399 * DAY), now, 400), true);
  assert.equal(withinBackfill(iso(401 * DAY), now, 400), false);
});

test("parseCount / normalizeDate / splitNumbered", () => {
  assert.equal(parseCount("コメントを書く(102)"), 102);
  assert.equal(parseCount("コメントを書く(1,234)"), 1234);
  assert.equal(parseCount("コメントを書く"), null);
  assert.equal(normalizeDate("2026/12/07"), "2026-12-07");
  assert.equal(normalizeDate("2026.1.5"), "2026-01-05");
  assert.equal(normalizeDate("きのう"), null);
  assert.deepEqual(splitNumbered("( 103 )あんちゃんは"), { seq: 103, body: "あんちゃんは" });
  assert.deepEqual(splitNumbered("番号なし"), { seq: null, body: "番号なし" });
});

test("shouldStopOnStatus: 断りの合図では止める", () => {
  for (const s of [401, 403, 429, 500, 503]) assert.equal(shouldStopOnStatus(s), true);
  for (const s of [200, 304, 404]) assert.equal(shouldStopOnStatus(s), false);
});
