// ページにしなかった話の控えと、ページに戻す操作（D-044）。見分け方は取得元ごと（webry.ts の isWebryExtra）。

import type { Env } from "./index";
import { createEpisode, listSources, registerWork, type DiscoveredWork, type FeedItem } from "./manga";

/** 管理のページに並べる数（新しい順）。控えは消さないので、これより古い話も表には残る。 */
export const SKIPPED_LIST_LIMIT = 50;

export interface SkippedEpisode {
  source_id: string;
  source_episode_id: string;
  source_title_id: string;
  work_title: string;
  title_url: string;
  feed_url: string;
  title: string;
  episode_url: string;
  author: string | null;
  published_at: string;
}

/** 控える。同じ話は 1 度だけ（戻した印も消さない）。 */
export async function recordSkipped(env: Env, sourceId: string, work: DiscoveredWork, items: FeedItem[], now: Date): Promise<void> {
  if (items.length === 0) return;
  await env.DB.batch(
    items.map((i) =>
      env.DB.prepare(
        `INSERT OR IGNORE INTO manga_skipped_episodes
           (source_id, source_episode_id, source_title_id, work_title, title_url, feed_url, title, episode_url, author, published_at, skipped_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(sourceId, i.guid, work.source_title_id, work.title, work.title_url, work.feed_url, i.title, i.link, i.author, i.publishedAt, now.toISOString()),
    ),
  );
}

export async function listSkipped(env: Env): Promise<SkippedEpisode[]> {
  const { results } = await env.DB.prepare(
    "SELECT * FROM manga_skipped_episodes WHERE restored_at IS NULL ORDER BY published_at DESC, source_episode_id LIMIT ?",
  )
    .bind(SKIPPED_LIST_LIMIT)
    .all<SkippedEpisode>();
  return results;
}

/** 控えから話のページを作る。控えに無い・もう戻した話は false。 */
export async function restoreSkipped(env: Env, sourceId: string, episodeId: string, now: Date): Promise<boolean> {
  const s = await env.DB.prepare(
    "SELECT * FROM manga_skipped_episodes WHERE source_id = ? AND source_episode_id = ? AND restored_at IS NULL",
  )
    .bind(sourceId, episodeId)
    .first<SkippedEpisode>();
  const source = (await listSources(env)).find((x) => x.id === sourceId);
  if (!s || !source) return false;
  const work = await registerWork(env, source, { source_title_id: s.source_title_id, title: s.work_title, title_url: s.title_url, feed_url: s.feed_url }, now);
  await createEpisode(env, source, work, { title: s.title, link: s.episode_url, guid: s.source_episode_id, publishedAt: s.published_at, author: s.author });
  await env.DB.prepare("UPDATE manga_skipped_episodes SET restored_at = ? WHERE source_id = ? AND source_episode_id = ?")
    .bind(now.toISOString(), sourceId, episodeId)
    .run();
  return true;
}
