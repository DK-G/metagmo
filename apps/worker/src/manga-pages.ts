// 漫画の区画の画面（D-021）: /manga（新しい話・作品のタブ）・/manga/<作品>（書影のバナーと話の一覧）・/manga/<作品>/<話>。
// 2026-12-08 雲を主役にする作り直し: 話は書影と小さな雲つきのカードで並べる（cloud-cards.ts）。
// 話のページの本体は /p/:id と同じ（page.ts の pageResponse）。正の URL がこちらになる。

import type { Env } from "./index";
import { escapeHtml } from "./escape";
import { MANGA_CSS } from "./manga-lead";
import { CLOUD_FIRST_CSS, miniClouds, renderCover, renderEpisodeCards, renderWorkBanner } from "./cloud-cards";
import {
  getEpisode,
  getWork,
  jstDate,
  listEpisodes,
  listRecentEpisodes,
  listWorks,
  episodePath,
  workPath,
  type MangaWork,
  type RecentEpisode,
} from "./manga";
import { pageResponse } from "./page";
import { RELATED_CSS, renderRelated, renderSameAuthor, sameAuthorWorks } from "./related";
import { PAGE_CSS } from "./page-css";
import { notFoundResponse, SITE_CSS, SITE_FOOTER } from "./site-pages";
import { siteHeader } from "./site-shell";

/** /manga とトップに出す新着の話の数。 */
export const RECENT_EPISODES = 30;

// /manga の作品の行（書影・題・作者・最新の話）。
const MANGA_INDEX_CSS = `
.work-rows { display: grid; gap: 8px; }
.work-row { display: flex; gap: 12px; align-items: center; padding: 10px 14px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
.work-row > div { min-width: 0; }
.work-row h3 { margin: 0; font-size: 16px; line-height: 1.4; overflow-wrap: anywhere; }
.work-row h3 a { color: var(--ink); text-decoration: none; }
.work-row h3 a:hover { text-decoration: underline; }
.work-row p { margin: 2px 0 0; color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
.work-row p a { color: var(--ink); font-weight: 700; text-decoration: none; }
.list-page .lens-tabs { margin: 0 0 14px; max-width: none; }
.list-page .work-banner { margin: 0 0 18px; }
`;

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
<style>${PAGE_CSS}${SITE_CSS}${MANGA_CSS}${RELATED_CSS}${CLOUD_FIRST_CSS}${MANGA_INDEX_CSS}</style>
</head>
<body>
<main class="app-shell">
${siteHeader("manga")}
<div class="list-page" id="top">
<h1>${escapeHtml(opts.heading)}</h1>
<p class="list-lead">${escapeHtml(opts.lead)}</p>
${opts.body}
</div>
${SITE_FOOTER}
</main>
</body>
</html>`;
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

const methodNotAllowed = () => new Response("method not allowed", { status: 405, headers: { Allow: "GET" } });

/** 作品の行。最新の話は新着の話（recent）から引く（新着に無い作品は最新を出さない）。 */
function renderWorks(works: MangaWork[], recent: RecentEpisode[]): string {
  if (works.length === 0) return `<div class="empty-state">作品はまだありません。</div>`;
  const latest = new Map<string, RecentEpisode>();
  for (const e of recent) if (!latest.has(e.work_id)) latest.set(e.work_id, e);
  const rows = works.map((w) => {
    const e = latest.get(w.id);
    const last = e ? `最新 <a href="${episodePath(w.id, e.source_episode_id)}">${escapeHtml(e.title)}</a> ${jstDate(e.published_at)}` : "";
    const meta = [w.author ? escapeHtml(w.author) : "", last].filter(Boolean).join("・");
    return `<article class="work-row"><a href="${workPath(w.id)}" tabindex="-1" aria-hidden="true">${renderCover(w.cover_url, w.title, "s")}</a><div><h3><a href="${workPath(w.id)}">${escapeHtml(w.title)}</a></h3>${meta ? `<p>${meta}</p>` : ""}</div></article>`;
  });
  return `<div class="work-rows">${rows.join("")}</div>`;
}

/** /manga のタブ（新しい話・作品）。?tab=works で作品。ほかの値は新しい話として扱う。 */
function renderIndexTabs(tab: "episodes" | "works"): string {
  const one = (key: "episodes" | "works", href: string, label: string) =>
    `<a class="lens-tab${tab === key ? " is-active" : ""}" href="${href}"${tab === key ? ` aria-current="true"` : ""}>${label}</a>`;
  return `<nav class="lens-tabs" aria-label="一覧の切り替え">${one("episodes", "/manga", "新しい話")}${one("works", "/manga?tab=works", "作品")}</nav>`;
}

/** `/manga`。 */
export async function handleMangaIndex(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed();
  const tab = new URL(request.url).searchParams.get("tab") === "works" ? "works" : "episodes";
  const [recent, works] = await Promise.all([listRecentEpisodes(env, RECENT_EPISODES), listWorks(env)]);
  const clouds = tab === "episodes" ? await miniClouds(env.DB, recent.map((e) => e.entity_id)) : new Map();
  return html(
    layout({
      title: "漫画 | メタグモ",
      heading: "漫画",
      lead: "連載の 1 話ごとに、読んだ人の感想を雲で見られます。",
      canonical: new URL("/manga", request.url).toString(),
      body: `${renderIndexTabs(tab)}
${tab === "works" ? renderWorks(works, recent) : renderEpisodeCards(recent, clouds)}`,
    }),
  );
}

/** `/manga/<作品>`。 */
export async function handleWorkPage(request: Request, env: Env, workId: string): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed();
  const work = await getWork(env, workId);
  if (!work) return notFoundResponse();
  const [episodes, authors] = await Promise.all([listEpisodes(env, work.id), sameAuthorWorks(env, work)]);
  const clouds = await miniClouds(env.DB, episodes.map((e) => e.entity_id));
  const cards: RecentEpisode[] = episodes.map((e) => ({ ...e, work_title: work.title, work_cover_url: work.cover_url ?? null }));
  const lead = `${work.title}${work.author ? `（${work.author}）` : ""}の話ごとの感想。`;
  return html(
    layout({
      title: `${work.title} | メタグモ`,
      heading: work.title,
      lead,
      canonical: new URL(workPath(work.id), request.url).toString(),
      body: `${renderWorkBanner(work, work.title_url, env)}
<section class="list-section">
<div class="list-section-head"><h2>話</h2><a href="${escapeHtml(work.title_url)}" rel="noopener" target="_blank">公式の作品ページ ↗</a></div>
${cards.length === 0 ? `<div class="empty-state">話のページはまだありません。新しい話が出た日に作られます。</div>` : renderEpisodeCards(cards, clouds)}
</section>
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
