// コメントの収集（Kira の PC で夜に回す。register-task.ps1）。
// 使い方: node src/collect.mjs [--targets targets.json] [--max-pages N] [--dry-run]
//
// 決まり（2026-12-11 Kira「合法かつ本家に怒られない形」）:
// - ブラウザで話のページを開き、人と同じように「もっと見る」を押して読む。裏の API は直接呼ばない。
// - 話を開く間隔は 6〜10 秒、1 回の実行で開く話は既定 60 まで。同じ話を何度も読まない（policy.mjs）。
// - 規約の版の目印が消えた、401/403/429/5xx が返った → その取得元はその回の残りを止めて記録する。
// - User-Agent に metagmo-collector と名乗りを足す。
// - 取得元から連絡があれば purge.mjs でその取得元の分を全部消す。

import { chromium } from "playwright-core";
import { readFileSync, appendFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir, getEpisode, openDb, seriesEnds, seriesEpisodes, upsertComments, upsertEpisode } from "./db.mjs";
import { SOURCES, readAllComments, readEpisodeMeta } from "./gigaviewer.mjs";
import { DEFAULT_LIMITS, needsFetch, shouldStopOnStatus, withinBackfill } from "./policy.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.METAGMO_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const UA_SUFFIX = " metagmo-collector/0.1 (+https://metagmo.com/about)";

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class StopSource extends Error {}

async function main() {
  const targets = JSON.parse(readFileSync(arg("--targets", join(here, "..", "targets.json")), "utf8"));
  const limits = { ...DEFAULT_LIMITS, ...(targets.limits ?? {}) };
  if (arg("--max-pages")) limits.maxPagesPerRun = Number(arg("--max-pages"));
  const dryRun = process.argv.includes("--dry-run");
  const backfillDays = targets.backfillDays ?? 400;
  const dir = dataDir();
  const db = openDb(dir);
  const startedAt = new Date().toISOString();
  const log = (msg) => {
    const line = `${new Date().toISOString()} ${msg}`;
    console.log(line);
    appendFileSync(join(dir, "collect.log"), line + "\n");
  };

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const probe = await browser.newPage();
  const baseUa = await probe.evaluate(() => navigator.userAgent);
  await probe.close();
  const context = await browser.newContext({ locale: "ja-JP", userAgent: baseUa + UA_SUFFIX, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  let pages = 0;
  let commentCount = 0;
  const notes = [];

  /** 話を 1 つ開く。読む必要があればコメントも読む。開いた話の情報を返す。 */
  async function visit(source, url, { forceRead = false } = {}) {
    if (pages >= limits.maxPagesPerRun) return null;
    if (pages > 0) await sleep(limits.pageDelayMs + Math.floor(Math.random() * limits.jitterMs));
    pages++;
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
    const status = res ? res.status() : 0;
    if (shouldStopOnStatus(status)) throw new StopSource(`${url} が ${status} を返した`);
    const meta = await readEpisodeMeta(page);
    const now = Date.now();
    const known = getEpisode(db, source.id, meta.episodeId);
    const read = forceRead || needsFetch(meta.publishedAt, known?.fetched_at, now);
    let fetchedAt = null;
    if (read && !dryRun) {
      const { comments, clicks, buttonLeft } = await readAllComments(page, limits);
      fetchedAt = new Date().toISOString();
      upsertComments(db, source.id, meta.episodeId, comments, fetchedAt);
      commentCount += comments.length;
      log(`${source.id} ${meta.title}: コメント ${comments.length}/${meta.commentTotal ?? "?"}（押した ${clicks} 回${buttonLeft ? "・上限で打ち切り" : ""}）`);
    } else log(`${source.id} ${meta.title}: ${read ? "dry-run" : "読まない（最近読んだ）"}`);
    upsertEpisode(db, { source: source.id, ...meta, fetchedAt: dryRun ? null : fetchedAt });
    return meta;
  }

  /** 取得元の規約が確かめた時の版のままか。 */
  async function termsOk(source) {
    const res = await page.goto(source.termsUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!res || !res.ok()) return `規約のページが ${res ? res.status() : "応答なし"}`;
    const text = await page.evaluate(() => document.body.innerText);
    return text.includes(source.termsMarker) ? null : `規約のページに「${source.termsMarker}」が無い（改定の可能性）`;
  }

  const bySource = new Map();
  for (const w of targets.works) bySource.set(w.source, [...(bySource.get(w.source) ?? []), w]);

  for (const [sourceId, works] of bySource) {
    const source = SOURCES[sourceId];
    if (!source) {
      notes.push(`${sourceId}: 読み方が無い`);
      continue;
    }
    const bad = await termsOk(source);
    if (bad) {
      notes.push(`${sourceId}: 止めた — ${bad}`);
      log(`${sourceId}: 止めた — ${bad}`);
      continue;
    }
    try {
      for (const work of works) {
        const now = Date.now();
        // 1. 新しい話: 知っている一番新しい話（無ければ start）から次の話をたどる。
        const { newest } = seriesEnds(db, source.id, work.seriesId);
        let meta = await visit(source, newest?.url ?? work.start);
        while (meta?.nextUrl) meta = await visit(source, meta.nextUrl);
        // 2. 読み直す話: まだコメントが付いている時期の話。
        for (const e of seriesEpisodes(db, source.id, work.seriesId)) {
          if (pages >= limits.maxPagesPerRun) break;
          if (needsFetch(e.published_at, e.fetched_at, now)) await visit(source, e.url);
        }
        // 3. さかのぼり: 一番古い話の前の話を、backfillDays の範囲までたどる。
        const { oldest } = seriesEnds(db, source.id, work.seriesId);
        let prevUrl = oldest && withinBackfill(oldest.published_at, now, backfillDays) ? oldest.prev_url : null;
        while (prevUrl && pages < limits.maxPagesPerRun) {
          const m = await visit(source, prevUrl);
          if (!m) break;
          if (!withinBackfill(m.publishedAt, now, backfillDays)) {
            log(`${source.id} ${work.name}: ${m.title}（${m.publishedAt}）でさかのぼりを止めた`);
            break;
          }
          prevUrl = m.prevUrl;
        }
      }
    } catch (e) {
      if (!(e instanceof StopSource)) throw e;
      notes.push(`${sourceId}: 途中で止めた — ${e.message}`);
      log(`${sourceId}: 途中で止めた — ${e.message}`);
    }
  }

  await browser.close();
  db.prepare("INSERT INTO runs (started_at, finished_at, pages, comments, notes) VALUES (?, ?, ?, ?, ?)").run(
    startedAt, new Date().toISOString(), pages, commentCount, notes.join(" / "),
  );
  log(`終わり: 開いた話 ${pages}・読んだコメント ${commentCount}${notes.length ? "・" + notes.join(" / ") : ""}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
