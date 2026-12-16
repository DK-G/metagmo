// コメントの収集（Kira の PC で夜に回す。register-task.ps1）。
// 使い方: node src/collect.mjs [--site] [--targets targets.json] [--source mgpk] [--max-pages N] [--max-comments N] [--reread] [--dry-run]
// --site: targets.json の作品ではなく、本番にある話（site-episodes.json。publish.mjs が書く）を読む（D-034・2026-12-16）。
//   最初に出た日の翌日・8 日目・15 日目に、いいね順で 1 話 50 件まで読む（policy.mjs の siteReadDue）。毎晩の nightly.mjs はこれ。
// --max-comments: 1 話で読む上限を取得元の既定（マガポケは 200）より優先する。--reread: 範囲内の話を、最近読んだ話も読み直す
// （2026-12-13 Kira「全件読んで」。読む速さ・間隔の決まりは変えない）。
//
// 決まり（2026-12-11「合法かつ本家に怒られない形」・2026-12-12「技術的に読めるなら集め、取り下げの問い合わせに応じる」Kira）:
// - ブラウザで話のページを開き、人と同じように「もっと見る」を押して読む。裏の API は直接呼ばない。
// - 話を開く間隔は 6〜10 秒、1 回の実行で開く話は既定 60 まで。同じ話を何度も読まない（policy.mjs）。
// - 規約の版の目印が消えた、401/403/429/5xx が返った → その取得元はその回の残りを止めて記録する。
// - User-Agent に metagmo-collector と名乗りを足す。
// - 始める前に取り下げの一覧（takedowns.json）を照合し、載っている物は消す・読まない。一覧が読めなければ始めない。

import { chromium } from "playwright-core";
import { readFileSync, appendFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir, getEpisode, openDb, seriesEnds, seriesEpisodes, upsertComments, upsertEpisode } from "./db.mjs";
import { SOURCES } from "./sources.mjs";
import { applyTakedowns, isTakenDown, loadTakedowns } from "./takedowns.mjs";
import { DEFAULT_LIMITS, needsFetch, shouldStopOnStatus, siteReadDue, withinBackfill } from "./policy.mjs";
import { CAP_FROM, LABELS_PER_EPISODE } from "./labels.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.METAGMO_CHROME || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const UA_SUFFIX = " metagmo-collector/0.1 (+https://metagmo.com/about)";
/** この日数までの未読の話を「新しい話」として先に読む。 */
const FRESH_DAYS = 30;
/** --site の 1 回の実行で開く話の上限の既定（1 日 約 25 話×読む日 3 回。多い日は 60 話を超える）。 */
const SITE_MAX_PAGES = 150;

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class StopSource extends Error {}

async function main() {
  const takedowns = loadTakedowns();
  const siteMode = process.argv.includes("--site");
  const targets = JSON.parse(readFileSync(arg("--targets", join(here, "..", "targets.json")), "utf8"));
  const limits = { ...DEFAULT_LIMITS, ...(targets.limits ?? {}) };
  if (siteMode) limits.maxPagesPerRun = SITE_MAX_PAGES;
  if (arg("--max-pages")) limits.maxPagesPerRun = Number(arg("--max-pages"));
  const onlySource = arg("--source");
  const dryRun = process.argv.includes("--dry-run");
  const reread = process.argv.includes("--reread");
  const maxCommentsArg = arg("--max-comments") ? Number(arg("--max-comments")) : null;
  const backfillDays = targets.backfillDays ?? 400;
  const dir = dataDir();
  const db = openDb(dir);
  const startedAt = new Date().toISOString();
  const log = (msg) => {
    const line = `${new Date().toISOString()} ${msg}`;
    console.log(line);
    appendFileSync(join(dir, "collect.log"), line + "\n");
  };
  const removed = applyTakedowns(db, takedowns);
  if (removed.comments + removed.episodes > 0) log(`取り下げの一覧に載っている分を消した: コメント ${removed.comments}・話 ${removed.episodes}`);

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const probe = await browser.newPage();
  const userAgent = (await probe.evaluate(() => navigator.userAgent)) + UA_SUFFIX;
  await probe.close();
  const context = await browser.newContext({ locale: "ja-JP", userAgent, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();

  let pages = 0;
  let commentCount = 0;
  const notes = [];
  const budgetLeft = () => pages < limits.maxPagesPerRun;

  /**
   * 話を 1 つ開く。読む必要があればコメントも読む。開いた話の情報を返す（上限に届いた・隣が無い時は null）。
   * open は URL か、隣の話へ移る操作（動いたら true を返す関数）。listed は一覧から分かっている話の情報。
   */
  async function visit(source, work, open, listed = null, force = false) {
    if (!budgetLeft()) return null;
    if (pages > 0) await sleep(limits.pageDelayMs + Math.floor(Math.random() * limits.jitterMs));
    pages++;
    let status = 200;
    const watch = (res) => {
      if (res.request().isNavigationRequest() && res.frame() === page.mainFrame()) status = res.status();
    };
    page.on("response", watch);
    try {
      if (typeof open === "string") await page.goto(open, { waitUntil: "domcontentloaded", timeout: 45000 });
      else if (!(await open())) {
        pages--; // 隣が無かった。ページは開いていない。
        return null;
      }
    } finally {
      page.off("response", watch);
    }
    if (shouldStopOnStatus(status)) throw new StopSource(`${page.url()} が ${status} を返した`);
    const meta = listed ?? (await source.readMeta(page));
    const now = Date.now();
    // 先読み（公開前）の話と、取り下げの対象は読まず、記録もしない。隣へ進むためだけに通る。
    if (Date.parse(meta.publishedAt) > now || isTakenDown(takedowns, { source: source.id, seriesId: meta.seriesId, episodeId: meta.episodeId })) {
      log(`${source.id} ${meta.episodeId}: 読まない（公開前か、取り下げの対象）`);
      return meta;
    }
    const known = getEpisode(db, source.id, meta.episodeId);
    const read = force || reread || needsFetch(meta.publishedAt, known?.fetched_at, now);
    let fetchedAt = null;
    let commentTotal = meta.commentTotal ?? null;
    if (read && !dryRun) {
      // --site は いいね順で 1 話 50 件まで（D-034。票にするのは いいねの上位 50 件なので、それより先は読まない）。
      const readLimits = siteMode
        ? { ...limits, maxComments: maxCommentsArg ?? LABELS_PER_EPISODE, order: "likes" }
        : { ...limits, maxComments: maxCommentsArg ?? source.maxComments ?? limits.maxComments };
      const r = await source.readComments(page, readLimits);
      commentTotal = r.commentTotal ?? commentTotal;
      // 件数の表示はあるのに 1 件も読めないのは、画面の作りが変わった合図。「読んだ」と記録しない。
      if (r.comments.length === 0 && commentTotal > 0) {
        throw new StopSource(`${meta.title}: 表示は ${commentTotal} 件なのに 0 件しか読めない（画面の作りが変わった可能性）`);
      }
      const comments = r.comments.filter((c) => !isTakenDown(takedowns, { source: source.id, commentId: c.id }));
      fetchedAt = new Date().toISOString();
      upsertComments(db, source.id, meta.episodeId, comments, fetchedAt);
      commentCount += comments.length;
      log(`${source.id} ${meta.title}: コメント ${comments.length}/${commentTotal ?? "?"}（操作 ${r.clicks} 回${r.buttonLeft ? "・上限で打ち切り" : ""}）`);
    } else log(`${source.id} ${meta.title}: ${read ? "dry-run" : "読まない（最近読んだ）"}`);
    upsertEpisode(db, {
      source: source.id, ...meta, seriesId: meta.seriesId ?? work.seriesId, seriesTitle: meta.seriesTitle ?? work.name, commentTotal, fetchedAt,
    });
    return meta;
  }

  /** 取得元の規約が確かめた時の版のままか。違えば理由を返す。 */
  async function termsProblem(source) {
    const res = await page.goto(source.termsUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
    if (!res || !res.ok()) return `規約のページが ${res ? res.status() : "応答なし"}`;
    const found = await page
      .waitForFunction((m) => document.body.innerText.includes(m), source.termsMarker, { timeout: 10000 })
      .then(() => true, () => false);
    return found ? null : `規約のページに「${source.termsMarker}」が無い（改定の可能性）`;
  }

  /** 一覧が取れる取得元。phase に当たる話だけを新しい順に開く。 */
  async function runListed(source, work, phase, cache) {
    if (!cache.has(work)) {
      const now = Date.now();
      const list = (await source.listEpisodes(page, work, userAgent))
        .filter((e) => e.publishedAt && Date.parse(e.publishedAt) <= now && withinBackfill(e.publishedAt, now, backfillDays))
        .filter((e) => !isTakenDown(takedowns, { source: source.id, seriesId: work.seriesId, episodeId: e.episodeId }))
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
      cache.set(work, list);
      log(`${source.id} ${work.name}: 範囲内の話 ${list.length}`);
    }
    for (const e of cache.get(work)) {
      if (!budgetLeft()) return;
      const now = Date.now();
      const known = getEpisode(db, source.id, e.episodeId)?.fetched_at;
      if (!reread && !needsFetch(e.publishedAt, known, now)) continue;
      const kind = known ? "reread" : withinBackfill(e.publishedAt, now, FRESH_DAYS) ? "new" : "backfill";
      if (kind === phase) await visit(source, work, e.url, e);
    }
  }

  /** 隣の話をたどる取得元。 */
  async function runWalked(source, work, phase) {
    const go = (meta, direction) => {
      if (source.step) return () => source.step(page, direction);
      return direction === "next" ? meta.nextUrl : meta.prevUrl;
    };
    const { newest, oldest } = seriesEnds(db, source.id, work.seriesId);
    const now = Date.now();
    if (phase === "new") {
      let meta = await visit(source, work, newest?.url ?? work.start);
      while (meta && Date.parse(meta.publishedAt) <= now && go(meta, "next")) meta = await visit(source, work, go(meta, "next"));
    } else if (phase === "reread") {
      for (const e of seriesEpisodes(db, source.id, work.seriesId)) {
        if (!budgetLeft()) return;
        if (e.fetched_at && (reread || needsFetch(e.published_at, e.fetched_at, now))) await visit(source, work, e.url);
      }
    } else if (oldest && withinBackfill(oldest.published_at, now, backfillDays)) {
      // 一番古い話から前の話へ。ボタンでたどる取得元は、まずその話を開く。
      let meta = source.step ? await visit(source, work, oldest.url) : { prevUrl: oldest.prev_url };
      while (meta && go(meta, "prev")) {
        meta = await visit(source, work, go(meta, "prev"));
        if (meta && !withinBackfill(meta.publishedAt, now, backfillDays)) {
          log(`${source.id} ${work.name}: ${meta.title}（${meta.publishedAt}）でさかのぼりを止めた`);
          break;
        }
      }
    }
  }

  const stopped = new Set();
  const checked = new Set();
  const cache = new Map();
  const stopSource = (id, msg) => {
    stopped.add(id);
    notes.push(`${id}: 止めた — ${msg}`);
    log(`${id}: 止めた — ${msg}`);
  };

  if (siteMode) {
    // 本番にある話のうち、今晩が読む日に当たる話（D-034）。12-16 より前に出た話（全部分けた 15 話）は読まない。
    const sitePath = join(dir, "site-episodes.json");
    if (!existsSync(sitePath)) {
      stopSource("site", `${sitePath} が無い（先に publish.mjs で本番の話の一覧を取る）`);
    } else {
      const now = Date.now();
      const due = JSON.parse(readFileSync(sitePath, "utf8"))
        .episodes.filter((e) => typeof e.published_at === "string" && e.published_at >= CAP_FROM && e.episode_url)
        .filter((e) => !onlySource || e.source === onlySource)
        .filter((e) => !isTakenDown(takedowns, { source: e.source, seriesId: e.series_id, episodeId: e.episode_id }))
        .filter((e) => reread || siteReadDue(e.published_at, getEpisode(db, e.source, e.episode_id)?.fetched_at, now))
        .sort((a, b) => b.published_at.localeCompare(a.published_at));
      log(`本番の話: 今晩読む ${due.length}（上限 ${limits.maxPagesPerRun}）`);
      for (const e of due) {
        if (!budgetLeft() || stopped.has(e.source)) continue;
        const source = SOURCES[e.source];
        if (!source) {
          stopSource(e.source, "読み方が無い");
          continue;
        }
        try {
          if (!checked.has(source.id)) {
            checked.add(source.id);
            const bad = await termsProblem(source);
            if (bad) {
              stopSource(source.id, bad);
              continue;
            }
          }
          const work = { source: e.source, seriesId: e.series_id, name: e.work_title };
          const listed = {
            episodeId: e.episode_id,
            seriesId: e.series_id,
            seriesTitle: e.work_title,
            title: e.title,
            url: e.episode_url,
            publishedAt: e.published_at,
          };
          await visit(source, work, e.episode_url, listed, true);
        } catch (err) {
          stopSource(e.source, err instanceof StopSource ? err.message : `${e.title}: ${String(err.message).split(/\r?\n/)[0]}`);
        }
      }
    }
  }

  // 新しい話 → 読み直し → さかのぼり の順に、全部の作品をひと回りずつ見る
  // （さかのぼりで上限を使い切って、ほかの作品の新しい話を落とさないため）。--site の時は回さない。
  for (const phase of siteMode ? [] : ["new", "reread", "backfill"]) {
    for (const work of targets.works) {
      if (!budgetLeft() || stopped.has(work.source) || (onlySource && work.source !== onlySource)) continue;
      if (isTakenDown(takedowns, { source: work.source, seriesId: work.seriesId })) continue;
      const stop = (msg) => {
        stopped.add(work.source);
        notes.push(`${work.source}: 止めた — ${msg}`);
        log(`${work.source}: 止めた — ${msg}`);
      };
      const source = SOURCES[work.source];
      if (!source) {
        stop("読み方が無い");
        continue;
      }
      try {
        if (!checked.has(source.id)) {
          checked.add(source.id);
          const bad = await termsProblem(source);
          if (bad) {
            stop(bad);
            continue;
          }
        }
        if (source.listEpisodes) await runListed(source, work, phase, cache);
        else await runWalked(source, work, phase);
      } catch (e) {
        // 1 つの取得元の失敗で、ほかの取得元まで止めない。
        stop(e instanceof StopSource ? e.message : `${work.name}: ${e.message.split("\n")[0]}`);
      }
    }
  }

  await browser.close();
  db.prepare("INSERT INTO runs (started_at, finished_at, pages, comments, notes) VALUES (?, ?, ?, ?, ?)").run(
    startedAt, new Date().toISOString(), pages, commentCount, notes.join(" / "),
  );
  log(`終わり: 開いた話 ${pages}・読んだコメント ${commentCount}${notes.length ? "・" + notes.join(" / ") : ""}`);
  if (stopped.size > 0) process.exitCode = 2;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
