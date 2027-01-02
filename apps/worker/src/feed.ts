// 新しい話のフィード（D-036・Q-030）: /manga/feed.xml（Atom 1.0）。
// 直近に作った話のページを新しい順に並べる。中身は題・リンク・作った日時と、票の数・多い感想の上位だけ。
// 絵・あらすじ・コメントの本文は載せない。検索サイトとフィードリーダーに新しい話を早く知らせるための 1 枚。

import type { Env } from "./index";
import { escapeHtml } from "./escape";
import { episodeFullTitle, episodePath, episodeVotes, isSpoilerTag, listedEpisodeSql, type EpisodeVotes } from "./manga";

/** フィードの置き場所。 */
export const FEED_PATH = "/manga/feed.xml";

/** フィードに載せる話の数。 */
export const FEED_LIMIT = 50;

/** 「その他」は多い感想に数えない（first-view.ts の OTHER_TAG と同じ語。読み合いを避けてここに置く）。 */
const OTHER = "その他";

/** 各ページの `<head>` に置く 1 行。 */
export const FEED_LINK = `<link rel="alternate" type="application/atom+xml" title="メタグモ 漫画の新しい話" href="${FEED_PATH}">`;

// XML 1.0 に入れられない制御文字を落としてから逃がす。
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const xml = (s: string) => escapeHtml(s.replace(INVALID_XML, "")).replace(/&#39;/g, "&apos;");

/** D1 の日時を Atom の日時（RFC 3339）にそろえる。読めなければ fallback。 */
function atomDate(value: string, fallback: string): string {
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? fallback : new Date(ms).toISOString();
}

/** 1 話の本文: 票の数と、多い感想の上位 3 つ（「その他」と、その話だけの感想を除く）。 */
export function feedSummary(v: EpisodeVotes | undefined): string {
  if (!v || v.total === 0) return "まだ票がありません。";
  const top = v.tags
    .filter((t) => t.text !== OTHER && !isSpoilerTag(t.text))
    .slice(0, 3)
    .map((t) => `${t.text} ${t.count}`)
    .join("・");
  return top ? `${v.total} 票。多い感想: ${top}` : `${v.total} 票。`;
}

interface FeedRow {
  entity_id: string;
  work_id: string;
  source_episode_id: string;
  title: string;
  published_at: string;
  created_at: string;
  work_title: string;
}

const methodNotAllowed = () => new Response("method not allowed", { status: 405, headers: { Allow: "GET" } });

/** `/manga/feed.xml`。 */
export async function handleFeed(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed();
  const { results } = await env.DB.prepare(
    `SELECT e.entity_id, e.work_id, e.source_episode_id, e.title, e.published_at, e.created_at, w.title AS work_title
       FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id
      WHERE ${listedEpisodeSql("e")}
      ORDER BY e.created_at DESC, e.entity_id LIMIT ?`,
  )
    .bind(FEED_LIMIT)
    .all<FeedRow>();
  const votes = await episodeVotes(
    env,
    results.map((r) => r.entity_id),
  );
  const abs = (path: string) => xml(new URL(path, request.url).toString());
  const epoch = new Date(0).toISOString();
  const updated = results.length > 0 ? atomDate(results[0].created_at, epoch) : epoch;
  const entries = results.map((r) => {
    const url = abs(episodePath(r.work_id, r.source_episode_id));
    const made = atomDate(r.created_at, epoch);
    return `<entry>
<title>${xml(episodeFullTitle(r.work_title, r.title))}</title>
<link rel="alternate" type="text/html" href="${url}"/>
<id>${url}</id>
<updated>${made}</updated>
<published>${atomDate(r.published_at, made)}</published>
<summary>${xml(feedSummary(votes.get(r.entity_id)))}</summary>
</entry>`;
  });
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="ja">
<title>メタグモ 漫画の新しい話</title>
<subtitle>話ごとのページの新着。読んだ人の感想をタグの票で見られます。</subtitle>
<link rel="self" type="application/atom+xml" href="${abs(FEED_PATH)}"/>
<link rel="alternate" type="text/html" href="${abs("/manga")}"/>
<id>${abs(FEED_PATH)}</id>
<updated>${updated}</updated>
<author><name>メタグモ</name></author>
${entries.join("\n")}
</feed>
`;
  return new Response(body, {
    headers: { "Content-Type": "application/atom+xml; charset=utf-8", "Cache-Control": "public, max-age=900" },
  });
}
