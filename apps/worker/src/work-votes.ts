// 作品のページ（/manga/<作品>）に出す、票の入った一番新しい話の感想（2026-12-19）。
// 検索で「作品名＋話数」から着くのは作品のページで、話のページは Google にまだ見つけてもらえていない
// （Search Console の実測。task.md の 12-19 の引継ぎ）。着いたページで一番新しい話の感想が読めるようにする。
// 2026-12-20: 帯は話のカードと同じ小さい票の行（episode-card.ts、D-037）で描く。話の一覧はカードが上位の感想を出す。

import { escapeHtml } from "./escape";
import { renderMiniRows } from "./episode-card";
import { OTHER_TAG } from "./first-view";
import { renderSpoilerFold } from "./reader-events";
import { episodePath, isSpoilerTag, jstDate, type EpisodeVotes, type MangaEpisode, type MangaWork } from "./manga";

/** 一番新しい話の感想に並べるタグの数（「その他」を除く）。 */
export const LATEST_TAGS = 8;

export const WORK_VOTES_CSS = `
.work-votes .mini-rows li { min-height: 32px; font-size: 14px; }
.work-votes .section-title + * { margin-top: 14px; }
.work-votes-note { margin: 0 0 12px; color: var(--muted); font-size: 14px; }
.work-votes .mini-rows + .work-votes-note { margin: 12px 0 0; }
.work-votes-more { margin: 14px 0 0; font-weight: 800; }
`;

const hasVotes = (v: EpisodeVotes | undefined): v is EpisodeVotes => v !== undefined && v.total > 0;

/** 票の入った話のうち一番新しいもの（episodes は新しい順）。無ければ null。 */
export function latestVoted(
  episodes: MangaEpisode[],
  votes: Map<string, EpisodeVotes>,
): { episode: MangaEpisode; votes: EpisodeVotes } | null {
  for (const episode of episodes) {
    const v = votes.get(episode.entity_id);
    if (hasVotes(v)) return { episode, votes: v };
  }
  return null;
}

/**
 * 説明文（meta description）に足す 1 文。「【第229話】ゲラの感想は「神回」12 票・「作画が神」8 票など 40 票。」
 * 直前の文が「一番新しい話は〜。」なので、その話（newest）の感想なら題を繰り返さず「感想は〜」で始める。
 * 名前を出したタグで票が全部なら「など N 票」は付けない（「1 票など 1 票」になるため）。
 */
export function votesSentence(shown: { episode: MangaEpisode; votes: EpisodeVotes } | null, newest?: MangaEpisode): string {
  if (!shown) return "";
  const subject = shown.episode.entity_id === newest?.entity_id ? "感想" : `${shown.episode.title}の感想`;
  const n = (count: number) => `${count.toLocaleString("en-US")} 票`;
  const top = shown.votes.tags.filter((t) => t.text !== OTHER_TAG && !isSpoilerTag(t.text)).slice(0, 2);
  if (top.length === 0) return `${subject}は ${n(shown.votes.total)}。`;
  const all = top.reduce((sum, t) => sum + t.count, 0) === shown.votes.total;
  return `${subject}は${top.map((t) => `「${t.text}」${n(t.count)}`).join("・")}${all ? "" : `など ${n(shown.votes.total)}`}。`;
}

/**
 * 「一番新しい話の感想」の中身。票の入った話が無ければ空文字。
 * 一番新しい話にまだ票が無い時は、その旨を 1 行書いて、票の入った一番新しい話を出す。
 */
export function renderLatestVotes(work: MangaWork, episodes: MangaEpisode[], votes: Map<string, EpisodeVotes>): string {
  const shown = latestVoted(episodes, votes);
  if (!shown) return "";
  const { episode, votes: v } = shown;
  const newest = episodes[0];
  const waiting =
    newest.entity_id !== episode.entity_id
      ? `<p class="work-votes-note">${escapeHtml(newest.title)}（${jstDate(newest.published_at)}公開）の感想は、まだ集まっていません。下は、票の入っている一番新しい話です。</p>`
      : "";
  const rest = v.tags.filter((t) => t.text !== OTHER_TAG && !isSpoilerTag(t.text)).length - LATEST_TAGS;
  const spoilers = v.tags.filter((t) => isSpoilerTag(t.text)).length;
  const href = episodePath(work.id, episode.source_episode_id);
  return `<section class="prose-panel work-votes"><div class="facts-panel">
<div class="section-title"><h2>${escapeHtml(episode.title)} の感想</h2><p>${jstDate(episode.published_at)}公開・${v.total.toLocaleString("en-US")} 票。帯は票の数で、緑が賛成・赤が反対です。</p></div>
${waiting}${renderMiniRows(v.tags, { limit: LATEST_TAGS, other: true })}
${rest > 0 ? `<p class="work-votes-note">ほかに ${rest} 種類の感想があります。</p>` : ""}
${renderSpoilerFold(spoilers, renderMiniRows(v.tags, { limit: spoilers, spoilers: true }))}
<p class="work-votes-more"><a href="${href}">この話のページで票を入れる・内訳を見る</a></p>
</div></section>`;
}
