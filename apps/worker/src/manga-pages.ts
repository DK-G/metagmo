import { RASTER_CSS, workRaster } from "./work-raster";
import { renderSearchForm, SEARCH_CSS } from "./reader-search";
import { credit } from "./credit";
import { readerEventScript, SPOILER_FOLD_CSS } from "./reader-events";
// 漫画の区画の画面（D-021）: /manga（作品と新着の話）・/manga/<作品>（話の一覧と単行本のリンク）・/manga/<作品>/<話>。
// 話のページの本体は /p/:id と同じ（page.ts の pageResponse）。正の URL がこちらになる。

import type { Env } from "./index";
import { escapeHtml } from "./escape";
import { FEED_LINK } from "./feed";
import { MANGA_CSS, renderBuyLinks } from "./manga-lead";
import {
  getEpisode,
  getWork,
  jstDate,
  leadingEpisodeNumber,
  listEpisodes,
  listRecentEpisodes,
  listWorks,
  episodeFullTitle,
  episodePath,
  workPath,
  type MangaEpisode,
  type MangaWork,
  type RecentEpisode,
  episodeVotes,
  type EpisodeVotes,
} from "./manga";
import { EPISODE_CARD_CSS, renderEpisodeCard } from "./episode-card";
import { pageResponse } from "./page";
import { RELATED_CSS, renderRelated, renderSameAuthor, sameAuthorWorks } from "./related";
import { PAGE_CSS } from "./page-css";
import { FAVICON_LINK, notFoundResponse, PUBLIC_HTML_CACHE, renderBreadcrumbJsonLd, SITE_CSS, SITE_FOOTER } from "./site-pages";
import { HERO_ART, KINDS_LEGEND, SITE_ASIDE, siteHeader } from "./site-shell";
import { latestVoted, renderLatestVotes, votesSentence, WORK_VOTES_CSS } from "./work-votes";

/** /manga とトップに出す新着の話の数。 */
export const RECENT_EPISODES = 30;

// /manga の作品の行（題・作者・最新の話）。長大タイトルが縦長に潰れないよう上段全幅＋下段メタの 2 段組にする。
const MANGA_INDEX_CSS = `
.work-rows { display: grid; margin: 18px 0 0; }
.work-row { display: grid; grid-template-columns: 1fr; gap: 6px; padding: 16px 4px; border-top: 1px solid var(--line); }
.work-row:last-child { border-bottom: 1px solid var(--line); }
.work-row h3 { margin: 0; font-size: 18px; line-height: 1.4; text-wrap: pretty; }
.work-row h3 a { color: var(--ink); text-decoration: underline; text-decoration-color: color-mix(in oklab, var(--ink) 28%, transparent); text-underline-offset: 0.22em; }
.work-row h3 a:hover { text-decoration-color: var(--ink); }
.work-row .work-meta { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 14px; }
.work-row .work-author { margin: 0; color: var(--muted); font-size: 13px; }
.work-row .work-latest { margin: 0; color: var(--muted); font-size: 13px; }
.work-row .work-latest a { color: var(--ink); font-weight: 700; text-decoration: none; }
.work-row .work-latest a:hover { text-decoration: underline; }
`;

function layout(opts: {
  title: string;
  heading: string;
  lead: string;
  canonical: string;
  body: string;
  jsonLd?: string;
  /** /manga だけ: 絵つきのヒーローと右の列にする。 */
  index?: boolean;
}): string {
  const hero = opts.index
    ? `<section class="site-hero" id="top">
<div><p class="eyebrow">メタグモ</p><h1>${escapeHtml(opts.heading)}</h1><p class="hero-lead">${escapeHtml(opts.lead)}</p>${renderSearchForm()}</div>
${HERO_ART}
</section>
<div class="hero-kinds">${KINDS_LEGEND}</div>`
    : `<section class="entity-hero" id="top">
<div><h1>${escapeHtml(opts.heading)}</h1><p>${escapeHtml(opts.lead)}</p></div>
</section>`;
  const body = opts.index
    ? `<div class="page-columns"><div class="page-main">
${opts.body}
</div>
${SITE_ASIDE}</div>`
    : opts.body;
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${FAVICON_LINK}
<title>${escapeHtml(opts.title)}</title>
<meta name="description" content="${escapeHtml(opts.lead)}">
<link rel="canonical" href="${escapeHtml(opts.canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="メタグモ">
<meta property="og:title" content="${escapeHtml(opts.title)}">
<meta property="og:description" content="${escapeHtml(opts.lead)}">
<meta property="og:url" content="${escapeHtml(opts.canonical)}">
<meta name="twitter:card" content="summary">
${FEED_LINK}
${opts.jsonLd ?? ""}
<style>${PAGE_CSS}${SITE_CSS}${MANGA_CSS}${RELATED_CSS}${EPISODE_CARD_CSS}${opts.index ? MANGA_INDEX_CSS + SEARCH_CSS : WORK_VOTES_CSS + RASTER_CSS + SPOILER_FOLD_CSS}</style>
</head>
<body>
<main class="app-shell">
${siteHeader("manga")}
${hero}
${body}
${SITE_FOOTER}
</main>
</body>
</html>`;
}

const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": status === 200 ? PUBLIC_HTML_CACHE : "no-store",
    },
  });

const methodNotAllowed = () => new Response("method not allowed", { status: 405, headers: { Allow: "GET" } });

/** 新着の話の一覧（/manga とトップで使う）。 */
export function renderRecentEpisodes(episodes: RecentEpisode[], votes?: Map<string, EpisodeVotes>): string {
  if (episodes.length === 0) return `<div class="empty-state">話のページはまだありません。</div>`;
  if (votes) return `<div class="episode-cards">${episodes.map((e) => renderEpisodeCard(e, votes.get(e.entity_id), e.work_title)).join("\n")}</div>`;
  return episodes
    .map(
      (e) => `<article class="fact-item"><h2><a href="${episodePath(e.work_id, e.source_episode_id)}">${escapeHtml(episodeFullTitle(e.work_title, e.title))}</a></h2>
<p>${jstDate(e.published_at)}公開</p></article>`,
    )
    .join("\n");
}

/** 作品の行。最新の話は新着の話（recent）から引く（新着に無い作品は最新を出さない）。 */
function renderWorks(works: MangaWork[], recent: RecentEpisode[]): string {
  if (works.length === 0) return `<div class="empty-state">作品はまだありません。</div>`;
  const latest = new Map<string, RecentEpisode>();
  for (const e of recent) if (!latest.has(e.work_id)) latest.set(e.work_id, e);
  const rows = works.map((w) => {
    const e = latest.get(w.id);
    const last = e
      ? `<p class="work-latest">最新 <a href="${episodePath(w.id, e.source_episode_id)}">${escapeHtml(e.title)}</a> ${jstDate(e.published_at)}</p>`
      : "";
    const author = w.author ? `<p class="work-author">${escapeHtml(w.author)}</p>` : "";
    const meta = author || last ? `<div class="work-meta">${author}${last}</div>` : "";
    return `<article class="work-row"><h3><a href="${workPath(w.id)}">${escapeHtml(w.title)}</a></h3>${meta}</article>`;
  });
  return `<div class="work-rows">${rows.join("")}</div>`;
}

function renderEpisodeList(episodes: MangaEpisode[], votes: Map<string, EpisodeVotes>): string {
  if (episodes.length === 0) return `<div class="empty-state">話のページはまだありません。新しい話が出た日に作られます。</div>`;
  return `<div class="episode-cards">${episodes.map((e) => renderEpisodeCard(e, votes.get(e.entity_id))).join("\n")}</div>`;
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
  const votes = await episodeVotes(env, recent.map((e) => e.entity_id));
  const canonical = new URL("/manga", request.url).toString();
  return html(
    layout({
      title: "漫画 | メタグモ",
      heading: "漫画",
      lead: "連載の 1 話ごとに、公開日などの事実と、読んだ人の感想（タグの票）を分けて置いています。",
      canonical,
      jsonLd: renderBreadcrumbJsonLd([
        { name: "メタグモ", url: new URL("/", request.url).toString() },
        { name: "漫画", url: canonical },
      ]),
      index: true,
      body: `<section class="prose-panel"><div class="facts-panel">
<div class="section-title"><h2>作品</h2><p>${works.length} 作品。題を押すと話の一覧へ。</p></div>
${renderWorks(works, recent)}
</div></section>
${panel("新しい話", "公式の更新から毎日作っています。帯は票の数で、緑が賛成・赤が反対です。", renderRecentEpisodes(recent, votes))}`,
    }),
  );
}

/**
 * 話の題から話数の呼び名を取る（「【第229話】ゲラ」→「第229話」、「【＃12】…」→「＃12」）。
 * 【】が無ければ頭の「第N話」「第N章」。どちらも無ければ null。
 */
export function episodeLabel(title: string): string | null {
  const m = /^【([^】]{1,20})】/.exec(title.trim());
  if (!m) return leadingEpisodeNumber(title);
  return m[1].replace(/[(（][^)）]*[)）]$/, "").trim() || null;
}

/** `/manga/<作品>`。 */
export async function handleWorkPage(request: Request, env: Env, workId: string): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed();
  const work = await getWork(env, workId);
  if (!work) return notFoundResponse();
  const [episodes, authors] = await Promise.all([listEpisodes(env, work.id), sameAuthorWorks(env, work)]);
  // 着いたページで感想が読めるように、票の入った一番新しい話の感想もこのページに出す（2026-12-19）。
  const votes = await episodeVotes(env, episodes.map((e) => e.entity_id));
  // 検索で当たるのは「作品名＋話数」で、着くのはこのページ（M3、2026-12-19）。題と説明に一番新しい話を入れる。
  const latest = episodes[0];
  const label = latest ? episodeLabel(latest.title) : null;
  const lead = `${work.title}${work.author ? `（${work.author}）` : ""}の話ごとの感想のページ。${latest ? `一番新しい話は${latest.title}。` : ""}${votesSentence(latestVoted(episodes, votes), latest)}読んだ人の感想をタグの票で見られます。`;
  const canonical = new URL(workPath(work.id), request.url).toString();
  return html(
    layout({
      title: `${work.title}${label ? ` ${label}までの感想` : " 感想"} | メタグモ`,
      heading: work.title,
      lead,
      canonical,
      jsonLd: renderBreadcrumbJsonLd([
        { name: "メタグモ", url: new URL("/", request.url).toString() },
        { name: "漫画", url: new URL("/manga", request.url).toString() },
        { name: work.title, url: canonical },
      ]),
      body: `<section class="manga-lead"><p class="manga-links"><a href="${escapeHtml(work.title_url)}" data-count="read" rel="noopener" target="_blank">公式の作品ページ</a><a href="/manga">漫画の一覧</a></p></section>
${renderLatestVotes(work, episodes, votes)}
${await workRaster(env, episodes, votes)}
${renderBuyLinks(work, env)}
${panel("話", "新しい順。", renderEpisodeList(episodes, votes))}
${renderRelated([renderSameAuthor(authors)])}
${credit(work.id === "mgpk-01153" ? "work_01153" : "work_other")}
${readerEventScript("work", work.id)}`,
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
