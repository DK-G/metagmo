// トップ `/`。ページ一覧を Worker が HTML で返す（Q-012）。
// 試作（docs/prototype/page.jsx）にトップ一覧は無いので、Q-005 のページと同じ CSS の部品（ヒーロー・パネル・ファクトのカード）で組んだ。
// 検索の入力欄と並びの切り替え（Q-017）は試作のタグ一覧の toolbar を写した。JS なしの GET フォーム（?q=・?sort=）。
// 絞り込みと並びは GET /api/entities と同じ関数（search.ts の searchEntities）を使う。

import type { Env } from "./index";
import { escapeHtml } from "./page";
import { PAGE_CSS } from "./page-css";
import { parseSearch, searchEntities, type SearchOptions } from "./search";
import { InputError } from "./validate";
import { SITE_CSS, SITE_FOOTER } from "./site-pages";
import { KINDS_LEGEND, SITE_ASIDE, siteHeader } from "./site-shell";
import { episodePath, episodeVotes, listRecentEpisodes, mangaTotals, type EpisodeVotes, type MangaTotals, type RecentEpisode } from "./manga";
import { renderRecentEpisodes, topTags } from "./manga-pages";
import { OTHER_TAG } from "./first-view";
import { LENS_DEMO_CSS, renderLensDemo } from "./lens-demo";

/** トップに出す漫画の新着の話の数（D-021: 当面トップは漫画を前に出す）。 */
export const HOME_MANGA_LIMIT = 10;

export interface HomeEntityRow {
  id: string;
  title: string;
  summary: string;
  created_at: string;
}

/** 一覧に出す件数の上限。ページ送りは件数が増えてから入れる。 */
export const HOME_LIMIT = 50;

/** トップの既定。何も指定しなければ新しい順の全件。 */
const DEFAULT_SEARCH: SearchOptions = { q: "", sort: "newest" };

const SORT_LABELS: Record<SearchOptions["sort"], string> = {
  newest: "新しい順",
  score_desc: "スコア順",
};

// ページの部品はそのまま使い、一覧の置き場所の余白と検索欄の並びだけ足す。
export const HOME_CSS = `
.home-list {
  padding: 0 clamp(18px, 4vw, 56px) clamp(48px, 7vw, 82px);
}

.home-list .facts-panel {
  display: block;
}

.home-list .fact-item h2 {
  margin: 0 0 6px;
  font-size: 19px;
  line-height: 1.4;
  text-wrap: pretty;
}

.home-list .fact-item h2 a {
  color: var(--ink);
  font-size: inherit;
  text-decoration: none;
}

.home-list .fact-item h2 a:hover {
  text-decoration: underline;
}

.home-list .fact-item p {
  font-weight: 400;
  color: var(--muted);
}

.home-search {
  margin: 0 0 18px;
}

.home-search .toolbar-controls {
  grid-template-columns: minmax(160px, 1fr) 132px auto;
  min-width: 0;
}

.home-search button {
  min-height: 42px;
  padding: 0 18px;
  border-radius: 8px;
  background: var(--ink);
  color: white;
  font-weight: 900;
}

.home-search label {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}

@media (max-width: 640px) {
  .home-search .toolbar-controls {
    grid-template-columns: 1fr;
  }
}

/* ⑥ ヒーローの右: いちばん票の多い話（2026-12-13） */
.hero-top {
  display: grid;
  gap: 8px;
  padding: 18px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  box-shadow: var(--shadow);
  color: var(--ink);
  text-decoration: none;
}
.hero-top:hover { border-color: color-mix(in oklab, var(--shu) 45%, var(--line)); }
.hero-top-kicker { color: var(--muted); font-size: 12px; font-weight: 900; }
.hero-top-work { color: var(--muted); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hero-top-title { font-family: var(--serif, serif); font-size: 22px; line-height: 1.35; }
.hero-top-bars { display: grid; gap: 8px; margin: 6px 0 0; padding: 0; list-style: none; }
.hero-top-bars li { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; font-size: 13px; font-weight: 800; }
.hero-top-bars li b { font-variant-numeric: tabular-nums; }
.hero-top-bars li i { grid-column: 1 / -1; display: block; height: 6px; border-radius: 3px; background: var(--green); transform-origin: left; animation: mg-bar 900ms cubic-bezier(0.22, 1, 0.36, 1) backwards; }
.hero-top-bars li:nth-child(2) i { animation-delay: 90ms; }
.hero-top-bars li:nth-child(3) i { animation-delay: 180ms; }
.hero-top-bars li:nth-child(n+4) i { animation-delay: 270ms; }
@keyframes mg-bar { from { transform: scaleX(0); } }
@media (prefers-reduced-motion: reduce) { .hero-top-bars li i { animation: none; } }
.hero-top-bars li.is-other { color: var(--muted); }
.hero-top-bars li.is-other i { background: color-mix(in oklab, var(--muted) 45%, transparent); }
.hero-top-cta { margin-top: 4px; color: var(--shu); font-size: 13px; font-weight: 900; }

/* ⑥ 話のカード */
.episode-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr)); gap: 12px; }
.episode-card a {
  display: grid;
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
.episode-card-title { font-family: var(--serif, serif); font-size: 17px; line-height: 1.4; }
.episode-card-tags { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.episode-card-tags li {
  padding: 2px 8px;
  border: 1px solid color-mix(in oklab, var(--green) 40%, var(--line));
  border-radius: 999px;
  color: var(--green);
  font-size: 12px;
  font-weight: 800;
}
.episode-card-meta { margin-top: auto; color: var(--muted); font-size: 12px; }
`;

function renderSearchForm({ q, sort }: SearchOptions): string {
  const options = (Object.keys(SORT_LABELS) as SearchOptions["sort"][])
    .map((value) => `<option value="${value}"${value === sort ? " selected" : ""}>${SORT_LABELS[value]}</option>`)
    .join("");
  return `<form class="home-search" method="get" action="/" role="search">
<div class="toolbar-controls">
<label for="home-q">ページを探す</label>
<input id="home-q" name="q" type="search" value="${escapeHtml(q)}" placeholder="タイトルかタグで探す">
<label for="home-sort">並び</label>
<select id="home-sort" name="sort">${options}</select>
<button type="submit">探す</button>
</div>
</form>`;
}

function renderList(entities: HomeEntityRow[], { q }: SearchOptions): string {
  if (entities.length === 0) {
    const message = q === "" ? "ページはまだありません。" : `「${escapeHtml(q)}」に当たるページはありません。`;
    return `<div class="empty-state">${message}<br><a href="/new">新しいページを作る</a></div>`;
  }
  return entities
    .map((e) => {
      const href = `/p/${encodeURIComponent(e.id)}`;
      return `<article class="fact-item"><h2><a href="${escapeHtml(href)}">${escapeHtml(e.title)}</a></h2>
<p>${escapeHtml(e.summary)}</p></article>`;
    })
    .join("\n");
}

function listHeading({ q, sort }: SearchOptions, hasManga = false): { title: string; note: string } {
  if (q !== "") {
    return { title: `「${escapeHtml(q)}」の検索結果`, note: `タイトルかタグに含むページを${SORT_LABELS[sort]}に並べています。` };
  }
  if (sort === "score_desc") return { title: "スコアの高いページ", note: "タグの票（賛成 − 反対）の合計が多い順に並べています。" };
  if (hasManga) return { title: "そのほかのページ", note: "漫画の話のほかに作られたページを、新しい順に並べています。" };
  return { title: "新しいページ", note: "新しく作られた順に並べています。" };
}

/**
 * トップの HTML。canonical は検索・並びの値によらず常に値なしの `/`（pageUrl に渡す）。
 * search を省くと既定（全件・新しい順）として描く。
 */
export interface HomeManga {
  recent: RecentEpisode[];
  votes: Map<string, EpisodeVotes>;
  totals: MangaTotals;
}

export function renderHomePage(
  entities: HomeEntityRow[],
  pageUrl: string,
  search: SearchOptions = DEFAULT_SEARCH,
  manga: HomeManga | null = null,
): string {
  const url = escapeHtml(pageUrl);
  const description = "事実と印象を分けて、タグの賛否で見え方を比べるページの一覧。";
  const hasManga = manga !== null && manga.recent.length > 0;
  const heading = listHeading(search, hasManga);
  const top = manga?.totals.top ?? null;
  // ⑥ 票のある話があれば、ヒーローの右は「例」のデモでなく、いちばん票の多い話の実際の数。
  const lead =
    hasManga && manga.totals.votes > 0
      ? `連載漫画の 1 話ごとに、読んだ人の感想を票で数えます。いまは ${manga.totals.episodes.toLocaleString("ja-JP")} 話・${manga.totals.votes.toLocaleString("ja-JP")} 票。`
      : description;
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>メタグモ</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="メタグモ">
<meta property="og:title" content="メタグモ">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary">
<style>${PAGE_CSS}${SITE_CSS}${HOME_CSS}${top ? "" : LENS_DEMO_CSS}</style>
</head>
<body>
<main class="app-shell">
${siteHeader("home")}
<section class="site-hero" id="top">
<div><p class="eyebrow">メタグモ</p><h1>同じタグを、<br><span class="keep"><em>違う視界</em>で覗く。</span></h1><p class="hero-lead">${lead}</p></div>
${top ? renderTopEpisode(top) : renderLensDemo()}
</section>
<div class="hero-kinds">${KINDS_LEGEND}</div>
<div class="page-columns">
<div class="page-main">
${hasManga ? renderMangaSection(manga.recent, manga.votes) : ""}<section class="home-list">
${renderSearchForm(search)}
<div class="facts-panel">
<div class="section-title"><h2>${heading.title}</h2><p>${heading.note}</p></div>
<div class="facts-list">
${renderList(entities, search)}
</div>
</div>
</section>
</div>
${SITE_ASIDE}
</div>
${SITE_FOOTER}
</main>
</body>
</html>`;
}

/** ヒーローの右: いちばん票の多い話。上位 3 つの感想と「その他」を横棒で（first-view の横棒と同じ考え）。 */
function renderTopEpisode(top: NonNullable<MangaTotals["top"]>): string {
  const rows = topTags(top, 3);
  const other = top.tags.find((t) => t.text === OTHER_TAG);
  const shown = other ? [...rows, other] : rows;
  const max = Math.max(1, ...shown.map((t) => t.count));
  const bars = shown
    .map(
      (t) => `<li class="${t.text === OTHER_TAG ? "is-other" : ""}"><span>${escapeHtml(t.text)}</span><b>${t.count}</b><i style="width: ${Math.round((t.count / max) * 100)}%"></i></li>`,
    )
    .join("");
  return `<a class="hero-top" href="${episodePath(top.work_id, top.source_episode_id)}">
<span class="hero-top-kicker">いちばん票の多い話 ・ ${top.total.toLocaleString("ja-JP")} 票</span>
<span class="hero-top-work">${escapeHtml(top.work_title)}</span>
<strong class="hero-top-title">${escapeHtml(top.title)}</strong>
<ol class="hero-top-bars">${bars}</ol>
<span class="hero-top-cta">この話の感想を見る →</span>
</a>`;
}

/** 漫画の新着の話（検索していない時だけ、一覧より上に出す）。 */
function renderMangaSection(episodes: RecentEpisode[], votes: Map<string, EpisodeVotes>): string {
  return `<section class="home-list">
<div class="facts-panel">
<div class="section-title"><h2>漫画の新しい話</h2><p>感想の票が入った話を、公開の新しい順に。カードの数は票の総数です。<a href="/manga">作品の一覧</a></p></div>
<div class="facts-list">
${renderRecentEpisodes(episodes, votes)}
</div>
</div>
</section>
`;
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

const badSearchPage = (field: string) => {
  const message =
    field === "sort"
      ? "並びの指定が正しくありません（newest か score_desc のどちらかを指定します）。"
      : "検索の語が長すぎます。";
  return html(
    `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>検索の指定が不正です | メタグモ</title></head><body><p>${message}</p><p><a href="/">トップへ戻る</a></p></body></html>`,
    400,
  );
};

/** `/` を受ける。?q= はタイトルかタグの部分一致、?sort= は newest（既定）か score_desc。それ以外の sort は 400。 */
export async function handleHome(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") {
    return new Response("method not allowed", { status: 405, headers: { Allow: "GET" } });
  }
  let search: SearchOptions;
  try {
    search = parseSearch(new URL(request.url).searchParams, DEFAULT_SEARCH.sort);
  } catch (e) {
    if (e instanceof InputError) return badSearchPage(e.field);
    throw e;
  }
  const isDefault = search.q === "" && search.sort === DEFAULT_SEARCH.sort;
  const [entities, manga] = await Promise.all([
    searchEntities(env.DB, search, HOME_LIMIT, { excludeManga: isDefault }),
    isDefault ? loadHomeManga(env) : Promise.resolve(null),
  ]);
  const pageUrl = new URL("/", request.url).toString();
  return html(renderHomePage(entities, pageUrl, search, manga));
}

async function loadHomeManga(env: Env): Promise<HomeManga> {
  const [recent, totals] = await Promise.all([listRecentEpisodes(env, HOME_MANGA_LIMIT, { votedOnly: true }), mangaTotals(env)]);
  const votes = await episodeVotes(env, recent.map((e) => e.entity_id));
  return { recent, votes, totals };
}
