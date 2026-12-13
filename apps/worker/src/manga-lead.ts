// 話のページ（/manga/<作品>/<話>）の上に置く帯: 作品と公式の話へのリンク、本家の感想の票の出どころ。
// ページの本体は /p/:id と同じ renderEntityPage（page.ts）。

import type { Env } from "./index";
import { escapeHtml } from "./escape";
import { jstDate, workPath, type MangaEpisode, type MangaWork, type VoteImport } from "./manga";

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
.manga-about { margin-top: 6px; color: var(--muted); font-size: 14px; }
.manga-about summary { cursor: pointer; }
.manga-about summary span { margin-left: 4px; text-decoration: underline; }
.manga-about[open] summary { margin-bottom: 4px; }
.manga-pr { display: inline-block; align-self: center; margin-right: 6px; padding: 0 6px; border: 1px solid var(--muted); border-radius: 4px; color: var(--muted); font-size: 12px; font-weight: 800; }
.manga-buy { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
.manga-buy a { display: inline-flex; align-items: center; min-height: 38px; padding: 0 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); color: var(--ink); font-weight: 800; text-decoration: none; }
`;

const safeHref = (url: string) => (/^https?:\/\//i.test(url) ? escapeHtml(url) : "#");

/**
 * 数を荒く丸める（上 2 桁。12-06 Kira「荒く丸めて表示」）。10 未満はそのまま。例: 889 → 「約 890」、4539 → 「約 4,500」。
 */
export function roughCount(n: number): string {
  if (n < 10) return String(n);
  const step = 10 ** (Math.floor(Math.log10(n)) - 1);
  return `約 ${(Math.round(n / step) * step).toLocaleString("en-US")}`;
}

/** 取り込み 1 回分の説明。票は水増ししない（1 コメント = 最大 1 票）ことと、元のコメント欄へのリンクを必ず付ける。 */
export function describeImport(imp: VoteImport, episodeUrl: string): string {
  const total = imp.total_comments === null ? "" : `（その時点で ${roughCount(imp.total_comments)} 件）`;
  const manual = imp.method === "manual_read";
  const method = imp.method === "likes_top" ? `いいねの多いコメント上位 ${imp.sample_size} 件` : `コメント ${imp.sample_size} 件`;
  const how = manual
    ? `${escapeHtml(imp.source_name)}の画面に出ていた${method}${total}を${escapeHtml(imp.model)}が読み、このページのタグに荒く分け`
    : `${escapeHtml(imp.source_name)}の${method}${total}を、AI（${escapeHtml(imp.model)}）がこのページのタグに分け`;
  return `<p class="manga-source">${how}、${imp.votes} 票として入れました（${jstDate(imp.fetched_at)}${manual ? "に読んだ分" : "取得"}）。1 コメント = 最大 1 票で、批判も選り分けずに数え、ほかに当たらない感想は「その他」に入れています。コメントの本文は載せていません。<a href="${safeHref(episodeUrl)}#comment" rel="noopener" target="_blank">元のコメント欄</a></p>`;
}

/**
 * commentsEnabled: 取得元の本家の感想の取り込みが動いているか（manga_sources.comments_enabled）。
 * 止めている間は「一週間後に入ります」と約束しない（2026-12-05 Kira「コメント無しで出す」）。
 */
export function renderEpisodeLead(
  work: MangaWork,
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
      : // 2026-12-13 Kira: 長い説明は前提知識なしでは読めない。1 行の要約だけ見せ、詳細は畳む。
        `<details class="manga-about"><summary>${escapeHtml(sourceName)}のコメントを抽出して丸め、タグにした票を含みます。<span>詳細</span></summary>
${imports.map((imp) => describeImport(imp, episode.episode_url)).join("\n")}
<p class="manga-source">このサイトで入った票だけを見るには<a href="?nobot=1">こちら</a>。</p>
</details>`;
  return `<section class="manga-lead" aria-label="作品と出どころ">
<p class="manga-links"><a href="${workPath(work.id)}">${escapeHtml(work.title)} の話の一覧</a><a href="${safeHref(episode.episode_url)}" rel="noopener" target="_blank">${escapeHtml(sourceName)}でこの話を読む</a></p>
${provenance}
</section>
`;
}

/**
 * Amazon アソシエイトの決まった表記（運営規約で「サイト上に」示すよう求められる文）。
 * 2026-12-13 から単行本の箱では出さず、全ページの足元（SITE_FOOTER）と /about に置く。
 */
export const AMAZON_DISCLOSURE = "Amazonのアソシエイトとして、メタグモは適格販売により収入を得ています。";

/** 単行本を探すリンク（広告）。紹介の ID が無い取得先のボタンは出さない（ID の無い素のリンクも置かない）。 */
export function renderBuyLinks(title: string, env: Pick<Env, "AMAZON_ASSOCIATE_TAG" | "RAKUTEN_AFFILIATE_ID">): string {
  const links: string[] = [];
  const amazonTag = env.AMAZON_ASSOCIATE_TAG?.trim();
  const rakutenId = env.RAKUTEN_AFFILIATE_ID?.trim();
  if (amazonTag) {
    const url = `https://www.amazon.co.jp/s?k=${encodeURIComponent(title)}&i=stripbooks&tag=${encodeURIComponent(amazonTag)}`;
    links.push(`<a href="${escapeHtml(url)}" rel="sponsored noopener" target="_blank">Amazon で単行本を探す</a>`);
  }
  if (rakutenId) {
    const search = `https://books.rakuten.co.jp/search?sitem=${encodeURIComponent(title)}`;
    const url = `https://hb.afl.rakuten.co.jp/hgc/${encodeURIComponent(rakutenId)}/?pc=${encodeURIComponent(search)}`;
    links.push(`<a href="${escapeHtml(url)}" rel="sponsored noopener" target="_blank">楽天ブックスで単行本を探す</a>`);
  }
  if (links.length === 0) return "";
  return `<div class="manga-lead" aria-label="単行本">
<div class="manga-buy"><span class="manga-pr">PR</span>${links.join("")}</div>
</div>`;
}
