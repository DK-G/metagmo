import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFeed } from "../src/mgpk.mjs";
import { listedCount } from "../src/mangapark.mjs";
import { jstMidnight, relativeDate } from "../src/policy.mjs";
import { SOURCES } from "../src/sources.mjs";

test("どの取得元も、規約の目印とコメントの読み方と話のたどり方を持つ", () => {
  for (const [id, s] of Object.entries(SOURCES)) {
    assert.equal(s.id, id);
    assert.ok(s.termsUrl && s.termsMarker, `${id} の規約の目印`);
    assert.equal(typeof s.readComments, "function");
    assert.ok(s.listEpisodes || s.readMeta, `${id} の話のたどり方`);
  }
});

test("targets.json の取得元は全部読める", () => {
  const { works } = JSON.parse(readFileSync(new URL("../targets.json", import.meta.url), "utf8"));
  for (const w of works) {
    assert.ok(SOURCES[w.source], w.name);
    assert.ok(w.seriesId);
    if (!SOURCES[w.source].listEpisodes) assert.ok(w.start, `${w.name} の start`);
  }
});

test("マガポケの RSS: 話だけを拾い、宣伝・休載は除く", () => {
  const item = (id, title) =>
    `<item><title>${title}</title><link>https://pocket.shonenmagazine.com/title/01524/episode/${id}</link><pubDate>Thu, 03 Dec 2026 00:00:00 +0900</pubDate></item>`;
  const eps = parseFeed(
    `<rss><channel><title>マガポケ（薫る花）</title>${item(1, "【第208話】A &amp; B")}${item(2, "【単行本宣伝話】")}${item(3, "【休載のお知らせ】")}</channel></rss>`,
    "01524",
  );
  assert.equal(eps.length, 1);
  assert.deepEqual(eps[0], {
    episodeId: "1", title: "【第208話】A & B", url: "https://pocket.shonenmagazine.com/title/01524/episode/1",
    publishedAt: "2026-12-02T15:00:00.000Z", seriesId: "01524", seriesTitle: "薫る花",
  });
});

test("relativeDate / jstMidnight は日本の日付で数える", () => {
  const now = Date.parse("2026-12-12T01:00:00Z"); // 日本の 12-12 10:00
  assert.equal(relativeDate("9日前", now), "2026-12-03");
  assert.equal(relativeDate("11時間前", now), "2026-12-11");
  assert.equal(relativeDate("たった今", now), "2026-12-12");
  assert.equal(relativeDate("むかし", now), null);
  assert.equal(jstMidnight("2026/12/11"), "2026-12-10T15:00:00.000Z");
  assert.equal(jstMidnight("未定"), null);
});

test("マンガPark の一覧からコメント数を取る", () => {
  assert.equal(listedCount("第1話 私の人生①\n\n672\n14\n2026/10/17"), 14);
  assert.equal(listedCount("1杯目\n\n134684\n1,113\n2018/4/5"), 1113);
  assert.equal(listedCount("題だけ"), null);
});
