// 話の小さいカード（トップ・/manga・作品のページ）と、その中の小さい票の行。
// 2026-12-20: 札（「笑える 5」）をやめ、話のページの票の行（tag-rows.ts、D-037）を縮めた形にそろえた。
// 帯の長さ = 票の総数 ÷ max(20, いちばん多いタグ)、帯の中の緑と赤 = 賛成と反対の割合。票の少ない話は帯も短い。

import { escapeHtml } from "./escape";
import { OTHER_TAG } from "./first-view";
import { episodePath, isSpoilerTag, jstDate, type EpisodeVotes, type MangaEpisode } from "./manga";
import { barMax } from "./tag-rows";

/** カードに出すタグの数（「その他」を除く）。 */
export const CARD_TAGS = 3;

/**
 * 小さい票の行。tags は票の多い順（episodeVotes の並び）で、「その他」を除く上位 limit 個。
 * other を渡すと「その他」を最後に足す。出す行が無ければ空文字。
 * その話だけの感想（isSpoilerTag）は出さず、spoilers を渡した時はそれだけを出す。帯の物差しはどちらも全部のタグで決める。
 */
export function renderMiniRows(tags: EpisodeVotes["tags"], options: { limit?: number; other?: boolean; spoilers?: boolean } = {}): string {
  const { limit = CARD_TAGS, other = false, spoilers = false } = options;
  const max = barMax(tags.map((t) => ({ tag_text: t.text, up: t.up, down: t.down })));
  const shown = [
    ...tags.filter((t) => t.text !== OTHER_TAG && isSpoilerTag(t.text) === spoilers).slice(0, limit),
    ...(other ? tags.filter((t) => t.text === OTHER_TAG) : []),
  ];
  if (shown.length === 0) return "";
  const rows = shown.map((t, i) => {
    const width = Math.min(1, Math.round((t.count / max) * 1000) / 1000);
    return `<li${t.text === OTHER_TAG ? ' class="is-other"' : ""} style="--w: ${width}; --up: ${t.up}; --down: ${t.down}; --i: ${i}"><span class="mini-fill" aria-hidden="true"><i class="u"></i><i class="d"></i></span><span class="mini-text">${escapeHtml(t.text)}</span><b>${t.count.toLocaleString("en-US")}</b></li>`;
  });
  return `<ol class="mini-rows" aria-label="${spoilers ? "この話だけの感想" : "多い感想"}">${rows.join("")}</ol>`;
}

/** 話のカード。work を省くと作品名を出さない（作品のページ）。 */
export function renderEpisodeCard(
  e: Pick<MangaEpisode, "work_id" | "source_episode_id" | "title" | "published_at">,
  v: EpisodeVotes | undefined,
  work?: string,
): string {
  const total = v && v.total > 0 ? `${v.total.toLocaleString("en-US")} 票` : "まだ票がありません";
  return `<article class="episode-card"><a href="${episodePath(e.work_id, e.source_episode_id)}">
${work === undefined ? "" : `<span class="episode-card-work">${escapeHtml(work)}</span>\n`}<h3 class="episode-card-title">${escapeHtml(e.title)}</h3>
${v ? renderMiniRows(v.tags) : ""}
<span class="episode-card-meta">${jstDate(e.published_at)} ・ ${total}</span>
</a></article>`;
}

export const EPISODE_CARD_CSS = `
.mini-rows { display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; min-width: 0; margin: 0; padding: 0; list-style: none; }
.mini-rows li { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 28px; padding: 0 4px 0 8px; font-size: 13px; }
.mini-rows li > :not(.mini-fill) { position: relative; }
.mini-text { min-width: 0; overflow: hidden; font-weight: 800; text-overflow: ellipsis; white-space: nowrap; }
.mini-rows b { flex: none; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.mini-fill {
  position: absolute;
  inset: 0 auto 0 0;
  display: flex;
  width: calc(var(--w) * 100%);
  min-width: 3px;
  overflow: hidden;
  border-radius: 0 3px 3px 0;
}
.mini-fill .u { flex: var(--up) 0 0; background: color-mix(in oklab, var(--green) 24%, var(--surface)); }
.mini-fill .d { flex: var(--down) 0 0; background: color-mix(in oklab, var(--red) 30%, var(--surface)); }
.mini-rows .is-other .mini-text { color: var(--muted); }
.mini-rows .is-other .u { background: color-mix(in oklab, var(--muted) 18%, var(--surface)); }
.mini-rows .is-other .d { background: color-mix(in oklab, var(--muted) 30%, var(--surface)); }

.episode-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr)); gap: 12px; }
.episode-card { min-width: 0; }
.episode-card a {
  display: flex;
  flex-direction: column;
  gap: 6px;
  height: 100%;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  color: var(--ink);
  text-decoration: none;
}
.episode-card a:hover { border-color: color-mix(in oklab, var(--shu) 45%, var(--line)); }
.episode-card-work { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.episode-card-title { margin: 0; font-family: var(--serif, serif); font-size: 17px; line-height: 1.4; overflow-wrap: anywhere; }
.episode-card .mini-rows { margin-top: 2px; }
.episode-card-meta { margin-top: auto; padding-top: 2px; color: var(--muted); font-size: 12px; }
`;
