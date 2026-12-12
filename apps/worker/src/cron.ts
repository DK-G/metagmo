// 毎日の流れ（Cron Triggers。wrangler.jsonc の triggers）。Kira 決定 12-05:
//   1. その日に更新された話のページを作る（作品ごとの公式 RSS を 1 回ずつ読む）。
//   2. 公開から一週間たった話の、本家の感想を読んで分類し、票にする。
// 2 は取得元の comments_enabled が 1 で、取り方（FETCHERS）があり、ANTHROPIC_API_KEY がある時だけ動く。
// どれかが欠けていれば何もせず、話は次の日にもう一度対象になる。

import type { Env } from "./index";
import { purgeOldViews } from "./related";
import { ingestFeed, listSources, listWorks, type MangaEpisode, type MangaSource } from "./manga";
import {
  claudeClassifier,
  importClassified,
  termsStillCurrent,
  USER_AGENT,
  type Classifier,
  type CommentFetcher,
} from "./manga-comments";

/**
 * 取得元ごとのコメントの取り方。マガポケは空（2026-12-05）: コメントは画面の JS が要求ごとにハッシュを計算して付ける
 * 内部 API から読み込まれ、素の要求は断られる。その仕組みを真似て読むかは Kira の判断待ち（task.md）。
 */
export const FETCHERS: Record<string, CommentFetcher | undefined> = {};

/** 1 回の実行で感想を読む話の上限（取得元への負荷と API の費用を抑える）。 */
export const COMMENTS_PER_RUN = 10;

export interface DailyDeps {
  fetch: typeof fetch;
  fetchers: Record<string, CommentFetcher | undefined>;
  /** 無ければ ANTHROPIC_API_KEY から作る。鍵も無ければ感想の取り込みは飛ばす。 */
  classifier?: Classifier;
}

/**
 * 本番の依存。fetch は包んで渡す: Workers の fetch は this が違うと「Illegal invocation」で落ちる
 * （deps.fetch(...) の形で呼ぶと this が deps になる。2026-12-05 に手元の wrangler dev で実際に起きた）。
 */
export const productionDeps = (): DailyDeps => ({
  fetch: (input, init) => fetch(input, init),
  fetchers: FETCHERS,
});

export interface DailyReport {
  created: number;
  feedErrors: string[];
  imported: number;
  skipped: string[];
  /** 消した古い閲覧の記録の行数（Q-024。90 日より前）。 */
  viewsPurged: number;
}

export async function runDaily(env: Env, now: Date, deps: DailyDeps): Promise<DailyReport> {
  const report: DailyReport = { created: 0, feedErrors: [], imported: 0, skipped: [], viewsPurged: 0 };
  try {
    report.viewsPurged = await purgeOldViews(env, now);
  } catch (e) {
    report.skipped.push(`閲覧の記録の掃除: ${e instanceof Error ? e.message : String(e)}`);
  }
  const sources = new Map((await listSources(env)).map((s) => [s.id, s]));

  for (const work of await listWorks(env)) {
    const source = sources.get(work.source_id);
    if (!source) continue;
    try {
      const res = await deps.fetch(work.feed_url, { headers: { "User-Agent": USER_AGENT } });
      if (!res.ok) {
        report.feedErrors.push(`${work.id}: ${res.status}`);
        continue;
      }
      report.created += await ingestFeed(env, source, work, await res.text(), now);
    } catch (e) {
      report.feedErrors.push(`${work.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  await importDueComments(env, now, deps, sources, report);
  return report;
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
