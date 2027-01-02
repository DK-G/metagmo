// 毎日の流れ（Cron Triggers。wrangler.jsonc の triggers）。Kira 決定 12-05:
//   1. その日に更新された話のページを作る（作品ごとの公式 RSS を 1 回ずつ読む）。
//      D-034（2026-12-16）から、作品は人が選ばず、取得元の連載一覧（SERIES_LISTERS）の全作品を見る。
//      まだ登録していない作品は、直近 DISCOVER_WINDOW_DAYS 日に話が出ていた時だけ manga_works に入れる。
//   2. 公開から一週間たった話の、本家の感想を読んで分類し、票にする。
// 2 は取得元の comments_enabled が 1 で、取り方（FETCHERS）があり、ANTHROPIC_API_KEY がある時だけ動く。
// どれかが欠けていれば何もせず、話は次の日にもう一度対象になる。

import type { Env } from "./index";
import { purgeOldViews } from "./related";
import {
  DISCOVER_WINDOW_DAYS,
  freshItems,
  ingestFeed,
  listSources,
  listWorks,
  NEW_EPISODE_WINDOW_DAYS,
  parseFeed,
  MGPK_SERIES_URL,
  parseMgpkSeries,
  registerWork,
  type DiscoveredWork,
  type FeedItem,
  type MangaEpisode,
  type MangaSource,
  type MangaWork,
} from "./manga";
import {
  claudeClassifier,
  importClassified,
  termsStillCurrent,
  USER_AGENT,
  type Classifier,
  type CommentFetcher,
} from "./manga-comments";
import { recordSkipped } from "./skipped";
import { webrySiteFeed, type SiteFeedResult } from "./webry";

/**
 * 取得元ごとのコメントの取り方。マガポケは空（2026-12-05）: コメントは画面の JS が要求ごとにハッシュを計算して付ける
 * 内部 API から読み込まれ、素の要求は断られる。その仕組みを真似て読むかは Kira の判断待ち（task.md）。
 */
export const FETCHERS: Record<string, CommentFetcher | undefined> = {};

/** 1 回の実行で感想を読む話の上限（取得元への負荷と API の費用を抑える）。 */
export const COMMENTS_PER_RUN = 10;

/** 取得元の連載一覧を読んで、作品の一覧を返す（D-034）。 */
export type SeriesLister = (fetchFn: typeof fetch) => Promise<DiscoveredWork[]>;

/** 取得元ごとの連載一覧の読み方。載っていない取得元は、登録済みの作品だけを見る。 */
export const SERIES_LISTERS: Record<string, SeriesLister | undefined> = {
  mgpk: async (fetchFn) => {
    const res = await fetchFn(MGPK_SERIES_URL, { headers: { "User-Agent": USER_AGENT } });
    if (!res.ok) throw new Error(`一覧 ${res.status}`);
    return parseMgpkSeries(await res.text());
  },
};

/** サイト全体の新しい話を一度に返す取得元（作品ごとの RSS は読まない）。 */
export type SiteFeed = (fetchFn: typeof fetch) => Promise<SiteFeedResult>;
export const SITE_FEEDS: Record<string, SiteFeed | undefined> = { webry: webrySiteFeed };

/** RSS を同時に読む数（取得元の CDN への負荷を抑える。1 日 約 650 件を 3 本ずつ）。 */
export const FEED_CONCURRENCY = 3;

export interface DailyDeps {
  fetch: typeof fetch;
  fetchers: Record<string, CommentFetcher | undefined>;
  /** 無ければ ANTHROPIC_API_KEY から作る。鍵も無ければ感想の取り込みは飛ばす。 */
  classifier?: Classifier;
  /** 無ければ連載一覧は読まず、登録済みの作品だけを見る（テストの既定）。 */
  listers?: Record<string, SeriesLister | undefined>;
  /** サイト全体の RSS で見る取得元。載っている取得元の作品は、作品ごとの RSS を読まない。 */
  siteFeeds?: Record<string, SiteFeed | undefined>;
}

/**
 * 本番の依存。fetch は包んで渡す: Workers の fetch は this が違うと「Illegal invocation」で落ちる
 * （deps.fetch(...) の形で呼ぶと this が deps になる。2026-12-05 に手元の wrangler dev で実際に起きた）。
 */
export const productionDeps = (): DailyDeps => ({
  fetch: (input, init) => fetch(input, init),
  fetchers: FETCHERS,
  listers: SERIES_LISTERS,
  siteFeeds: SITE_FEEDS,
});

export interface DailyReport {
  created: number;
  /** この回に新しく manga_works に入れた作品の数（D-034）。 */
  worksAdded: number;
  feedErrors: string[];
  imported: number;
  skipped: string[];
  /** 消した古い閲覧の記録の行数（Q-024。90 日より前）。 */
  viewsPurged: number;
}

type FeedJob = { source: MangaSource; work: MangaWork; found?: undefined } | { source: MangaSource; work?: undefined; found: DiscoveredWork };

/** items を n 本ずつ並べて処理する。 */
async function inPool<T>(items: T[], n: number, run: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lane = async () => {
    while (next < items.length) await run(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, lane));
}

export async function runDaily(env: Env, now: Date, deps: DailyDeps): Promise<DailyReport> {
  const report: DailyReport = { created: 0, worksAdded: 0, feedErrors: [], imported: 0, skipped: [], viewsPurged: 0 };
  try {
    report.viewsPurged = await purgeOldViews(env, now);
  } catch (e) {
    report.skipped.push(`閲覧の記録の掃除: ${e instanceof Error ? e.message : String(e)}`);
  }
  const sources = new Map((await listSources(env)).map((s) => [s.id, s]));

  const jobs: FeedJob[] = [];
  const known = new Set<string>();
  for (const work of await listWorks(env)) {
    const source = sources.get(work.source_id);
    if (!source || source.pages_stopped_at || deps.siteFeeds?.[source.id]) continue;
    known.add(`${work.source_id}:${work.source_title_id}`);
    jobs.push({ source, work });
  }
  for (const source of sources.values()) {
    const lister = deps.listers?.[source.id];
    if (!lister || source.pages_stopped_at) continue;
    try {
      for (const found of await lister(deps.fetch)) {
        if (known.has(`${source.id}:${found.source_title_id}`)) continue;
        known.add(`${source.id}:${found.source_title_id}`);
        jobs.push({ source, found });
      }
    } catch (e) {
      // 一覧が読めなくても、登録済みの作品は続ける。
      report.feedErrors.push(`${source.id} の連載一覧: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  await inPool(jobs, FEED_CONCURRENCY, async (job) => {
    const label = job.work ? job.work.id : `${job.source.id}-${job.found.source_title_id}`;
    try {
      const res = await deps.fetch(job.work ? job.work.feed_url : job.found.feed_url, { headers: { "User-Agent": USER_AGENT } });
      if (!res.ok) {
        report.feedErrors.push(`${label}: ${res.status}`);
        return;
      }
      const items = parseFeed(await res.text());
      if (job.work) {
        report.created += await ingestFeed(env, job.source, job.work, items, now);
        return;
      }
      await ingestNewWork(env, job.source, job.found, items, now, report);
    } catch (e) {
      report.feedErrors.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
    }
  });

  for (const source of sources.values()) {
    const siteFeed = deps.siteFeeds?.[source.id];
    if (siteFeed && !source.pages_stopped_at) await ingestSiteFeed(env, source, siteFeed, now, deps, report);
  }

  await importDueComments(env, now, deps, sources, report);
  return report;
}

/** まだ登録していない作品は、直近に話が出ていた時だけ入れる（話の無い作品を一覧に並べない）。 */
async function ingestNewWork(
  env: Env,
  source: MangaSource,
  found: DiscoveredWork,
  items: FeedItem[],
  now: Date,
  report: DailyReport,
): Promise<void> {
  if (freshItems(items, now, DISCOVER_WINDOW_DAYS).length === 0) return;
  const work = await registerWork(env, source, found, now);
  report.worksAdded++;
  report.created += await ingestFeed(env, source, work, items, now, DISCOVER_WINDOW_DAYS);
}

/** サイト全体の RSS で見る取得元の 1 日分。登録済みの作品か新しい作品かで窓が違うのは、作品ごとの RSS の時と同じ。 */
async function ingestSiteFeed(env: Env, source: MangaSource, siteFeed: SiteFeed, now: Date, deps: DailyDeps, report: DailyReport): Promise<void> {
  let result: SiteFeedResult;
  try {
    result = await siteFeed(deps.fetch);
  } catch (e) {
    report.feedErrors.push(`${source.id} の新しい話: ${e instanceof Error ? e.message : String(e)}`);
    return;
  }
  for (const title of result.unknown) report.feedErrors.push(`${source.id}: 「${title}」の作品の番号が一覧に無い`);
  const works = new Map((await listWorks(env)).filter((w) => w.source_id === source.id).map((w) => [w.source_title_id, w]));
  for (const { work: found, items, extras } of result.entries) {
    try {
      await recordSkipped(env, source.id, found, freshItems(extras, now, NEW_EPISODE_WINDOW_DAYS), now);
      const work = works.get(found.source_title_id);
      if (work) report.created += await ingestFeed(env, source, work, items, now);
      else await ingestNewWork(env, source, found, items, now, report);
    } catch (e) {
      report.feedErrors.push(`${source.id}-${found.source_title_id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

async function importDueComments(
  env: Env,
  now: Date,
  deps: DailyDeps,
  sources: Map<string, MangaSource>,
  report: DailyReport,
): Promise<void> {
  const { results: due } = await env.DB.prepare(
    `SELECT e.entity_id, e.work_id, e.source_episode_id, e.title, e.episode_url, e.published_at, e.comments_due_at,
            e.comments_done_at, w.source_id, w.title AS work_title
       FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id JOIN manga_sources s ON s.id = w.source_id
      WHERE e.comments_done_at IS NULL AND e.comments_due_at <= ? AND s.comments_enabled = 1 AND w.comments_blocked_at IS NULL
      ORDER BY e.comments_due_at LIMIT ?`,
  )
    .bind(now.toISOString(), COMMENTS_PER_RUN)
    .all<MangaEpisode & { source_id: string; work_title: string }>();
  if (due.length === 0) return;

  const classifier = deps.classifier ?? (env.ANTHROPIC_API_KEY ? claudeClassifier(env.ANTHROPIC_API_KEY) : null);
  if (!classifier) {
    report.skipped.push("ANTHROPIC_API_KEY が無いので感想の取り込みを飛ばした");
    return;
  }

  const termsChecked = new Map<string, boolean>();
  for (const ep of due) {
    const source = sources.get(ep.source_id);
    const fetcher = deps.fetchers[ep.source_id];
    if (!source || !fetcher) {
      report.skipped.push(`${ep.entity_id}: 取得元 ${ep.source_id} の取り方が無い`);
      continue;
    }
    if (!termsChecked.has(source.id)) termsChecked.set(source.id, await termsStillCurrent(env, source, deps.fetch));
    if (!termsChecked.get(source.id)) {
      report.skipped.push(`${ep.entity_id}: 取得元 ${source.id} の規約が変わった可能性があり止めた`);
      continue;
    }
    try {
      const sample = await fetcher(ep, deps.fetch);
      if (!sample) {
        report.skipped.push(`${ep.entity_id}: コメントを取れなかった`);
        continue;
      }
      const result = sample.texts.length === 0 ? { labels: [], model: "none" } : await classifier(`${ep.work_title} ${ep.title}`, sample.texts);
      report.imported += await importClassified(env, source, ep, sample, result, now);
    } catch (e) {
      report.skipped.push(`${ep.entity_id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
