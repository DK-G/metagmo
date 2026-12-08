// 話のページ（/manga/<作品>/<話>）の部品: 見出しの下の事実の 1 行と、雲の下に置く本家の感想の票の出どころ。
// 作品と単行本のリンクは書影のバナー（cloud-cards.ts の renderWorkBanner）。
// ページの本体は /p/:id と同じ renderEntityPage（page.ts）。

import { escapeHtml } from "./escape";
import { jstDate, type MangaEpisode, type VoteImport } from "./manga";

export const MANGA_CSS = `
.manga-lead {
  margin: 0 clamp(18px, 4vw, 56px) 18px;
  padding: 14px 16px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}
.manga-lead p { margin: 4px 0; overflow-wrap: anywhere; }
.manga-lead .manga-links { display: flex; flex-wrap: wrap; gap: 8px 16px; font-weight: 800; }
.manga-lead .manga-source { color: var(--muted); font-size: 14px; }
.manga-pr { display: inline-block; margin-right: 6px; padding: 0 6px; border: 1px solid var(--muted); border-radius: 4px; color: var(--muted); font-size: 12px; font-weight: 800; }
.manga-buy { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
.manga-buy a { display: inline-flex; align-items: center; min-height: 38px; padding: 0 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); color: var(--ink); font-weight: 800; text-decoration: none; }
`;

const safeHref = (url: string) => (/^https?:\/\//i.test(url) ? escapeHtml(url) : "#");

/** 取り込み 1 回分の説明。票は水増ししない（1 コメント = 最大 1 票）ことと、元のコメント欄へのリンクを必ず付ける。 */
export function describeImport(imp: VoteImport, episodeUrl: string): string {
  const total = imp.total_comments === null ? "" : `（その時点で全 ${imp.total_comments} 件）`;
  const method = imp.method === "likes_top" ? `いいねの多いコメント上位 ${imp.sample_size} 件` : `コメント ${imp.sample_size} 件`;
  return `<p class="manga-source">本家の感想: ${escapeHtml(imp.source_name)}の${method}${total}を、AI（${escapeHtml(imp.model)}）がこのページのタグに分け、${imp.votes} 票として入れました（${jstDate(imp.fetched_at)}取得）。1 コメント = 最大 1 票で、どれにも当たらないコメントは数えていません。コメントの本文は載せていません。<a href="${safeHref(episodeUrl)}#comment" rel="noopener" target="_blank">元のコメント欄</a></p>`;
}

/**
 * commentsEnabled: 取得元の本家の感想の取り込みが動いているか（manga_sources.comments_enabled）。
 * 止めている間は「一週間後に入ります」と約束しない（2026-12-05 Kira「コメント無しで出す」）。
 */
export function renderEpisodeLead(
  episode: MangaEpisode,
  imports: VoteImport[],
  sourceName: string,
  commentsEnabled: boolean,
): string {
  const due = jstDate(episode.comments_due_at);
  const provenance =
    imports.length === 0
      ? commentsEnabled
        ? `<p class="manga-source">本家の感想の票は、公開から一週間後（${due}ごろ）に入ります。今の票はこのサイトで入った分だけです。</p>`
        : `<p class="manga-source">今の票は、このサイトで入った分だけです。</p>`
      : `${imports.map((imp) => describeImport(imp, episode.episode_url)).join("\n")}
<p class="manga-source">本家の感想を除いて見るには、視界の「BOT の票」を「除く」にします（<a href="?nobot=1">人の票だけで見る</a>）。</p>`;
  return `<section class="manga-lead" aria-label="票の出どころ">
${provenance}
</section>
`;
}

/** 話のページの見出しの下の 1 行（事実）: 公開日と、公式でこの話を読むリンク。 */
export function renderEpisodeFactLine(episode: MangaEpisode, sourceName: string): string {
  return `<span class="kind-badge">事実</span><span>${jstDate(episode.published_at)}公開</span><a href="${safeHref(episode.episode_url)}" rel="noopener" target="_blank">${escapeHtml(sourceName)}でこの話を読む ↗</a>`;
}

/** Amazon アソシエイトの決まった表記（運営規約で求められる文）。タグがある時だけ出す。 */
export const AMAZON_DISCLOSURE = "Amazonのアソシエイトとして、メタグモは適格販売により収入を得ています。";
