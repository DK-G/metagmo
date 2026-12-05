// 漫画の区画の画面（D-021）: /manga（作品と新着の話）・/manga/<作品>（話の一覧と単行本のリンク）・/manga/<作品>/<話>。
// 話のページの本体は /p/:id と同じ（page.ts の pageResponse）。正の URL がこちらになる。

import type { Env } from "./index";
import { escapeHtml } from "./escape";
import { MANGA_CSS, renderBuyLinks } from "./manga-lead";
import {
  getEpisode,
  getWork,
  jstDate,
  listEpisodes,
  listRecentEpisodes,
  listWorks,
  episodePath,
  workPath,
  type MangaEpisode,
  type MangaWork,
  type RecentEpisode,
} from "./manga";
import { pageResponse } from "./page";
import { RELATED_CSS, renderRelated, renderSameAuthor, sameAuthorWorks } from "./related";
import { PAGE_CSS } from "./page-css";
import { NEW_PAGE_LINK, notFoundResponse, SITE_CSS, SITE_FOOTER } from "./site-pages";

/** /manga とトップに出す新着の話の数。 */
export const RECENT_EPISODES = 30;

function layout(opts: { title: string; heading: string; lead: string; canonical: string; body: string }): string {
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(opts.title)}</title>
<meta name="description" content="${escapeHtml(opts.lead)}">
<link rel="canonical" href="${escapeHtml(opts.canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="メタグモ">
<meta property="og:title" content="${escapeHtml(opts.title)}">
<meta property="og:description" content="${escapeHtml(opts.lead)}">
<meta property="og:url" content="${escapeHtml(opts.canonical)}">
<meta name="twitter:card" content="summary">
<style>${PAGE_CSS}${SITE_CSS}${MANGA_CSS}${RELATED_CSS}</style>
</head>
<body>
<main class="app-shell">
<header class="topbar">
<a class="brand" href="/" aria-label="メタグモ ホーム"><span class="brand-mark">M</span><span>メタグモ</span></a>
${NEW_PAGE_LINK}
</header>
<section class="entity-hero" id="top">
<div><h1>${escapeHtml(opts.heading)}</h1><p>${escapeHtml(opts.lead)}</p></div>
</section>
${opts.body}
${SITE_FOOTER}
</main>
</body>
</html>`;
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

const methodNotAllowed = () => new Response("method not allowed", { status: 405, headers: { Allow: "GET" } });

/** 新着の話の一覧（/manga とトップで使う）。 */
export function renderRecentEpisodes(episodes: RecentEpisode[]): string {
  if (episodes.length === 0) return `<div class="empty-state">話のページはまだありません。</div>`;
  return episodes
    .map(
      (e) => `<article class="fact-item"><h2><a href="${episodePath(e.work_id, e.source_episode_id)}">${escapeHtml(e.work_title)} ${escapeHtml(e.title)}</a></h2>
<p>${jstDate(e.published_at)}公開</p></article>`,
    )
    .join("\n");
}

function renderWorks(works: MangaWork[]): string {
  if (works.length === 0) return `<div class="empty-state">作品はまだありません。</div>`;
  return works
    .map(
      (w) => `<article class="fact-item"><h2><a href="${workPath(w.id)}">${escapeHtml(w.title)}</a></h2>
${w.author ? `<p>${escapeHtml(w.author)}</p>` : ""}</article>`,
    )
    .join("\n");
}

function renderEpisodeList(work: MangaWork, episodes: MangaEpisode[]): string {
  if (episodes.length === 0) return `<div class="empty-state">話のページはまだありません。新しい話が出た日に作られます。</div>`;
  return episodes
    .map(
      (e) => `<article class="fact-item"><h2><a href="${episodePath(work.id, e.source_episode_id)}">${escapeHtml(e.title)}</a></h2>
<p>${jstDate(e.published_at)}公開</p></article>`,
    )
    .join("\n");
}

const panel = (title: string, note: string, inner: string) => `<section class="prose-panel"><div class="facts-panel">
<div class="section-title"><h2>${title}</h2><p>${note}</p></div>
<div class="facts-list">
${inner}
</div>
</div></section>`;

/** `/manga`。 */
export async function handleMangaIndex(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed();
  const [recent, works] = await Promise.all([listRecentEpisodes(env, RECENT_EPISODES), listWorks(env)]);
  return html(
    layout({
      title: "漫画 | メタグモ",
      heading: "漫画",
      lead: "連載の 1 話ごとに、公開日などの事実と、読んだ人の印象（タグの票）を分けて置いています。",
      canonical: new URL("/manga", request.url).toString(),
      body: `${panel("新しい話", "公式の更新から毎日作っています。", renderRecentEpisodes(recent))}
${panel("作品", "", renderWorks(works))}`,
    }),
  );
}

/** `/manga/<作品>`。 */
export async function handleWorkPage(request: Request, env: Env, workId: string): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed();
  const work = await getWork(env, workId);
  if (!work) return notFoundResponse();
  const [episodes, authors] = await Promise.all([listEpisodes(env, work.id), sameAuthorWorks(env, work)]);
  const lead = `${work.title}${work.author ? `（${work.author}）` : ""}の話ごとのページ。読んだ人の印象をタグの票で見られます。`;
  return html(
    layout({
      title: `${work.title} | メタグモ`,
      heading: work.title,
      lead,
      canonical: new URL(workPath(work.id), request.url).toString(),
      body: `<section class="manga-lead"><p class="manga-links"><a href="${escapeHtml(work.title_url)}" rel="noopener" target="_blank">公式の作品ページ</a><a href="/manga">漫画の一覧</a></p></section>
${renderBuyLinks(work.title, env)}
${panel("話", "新しい順。", renderEpisodeList(work, episodes))}
${renderRelated([renderSameAuthor(authors)])}`,
    }),
  );
}

/** `/manga/<作品>/<話>`。本体は /p/:id と同じページ。 */
export async function handleEpisodePage(request: Request, env: Env, workId: string, episodeId: string): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed();
  const episode = await getEpisode(env, workId, episodeId);
  if (!episode) return notFoundResponse();
  return pageResponse(request, env, episode.entity_id);
}
