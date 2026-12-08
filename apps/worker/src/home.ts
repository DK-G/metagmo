// トップ `/`。ページ一覧を Worker が HTML で返す（Q-012）。
// 2026-12-08 雲を主役にする作り直し: 一言の見出しと、漫画の新しい話を話ごとの小さな雲つきのカードで並べる（Kira が選んだ形）。
// 事実と印象・視界の説明と見本は /about へ移した。
// 試作（docs/prototype/page.jsx）にトップ一覧は無いので、Q-005 のページと同じ CSS の部品（ヒーロー・パネル・ファクトのカード）で組んだ。
// 検索の入力欄と並びの切り替え（Q-017）は試作のタグ一覧の toolbar を写した。JS なしの GET フォーム（?q=・?sort=）。
// 絞り込みと並びは GET /api/entities と同じ関数（search.ts の searchEntities）を使う。

import type { Env } from "./index";
import { escapeHtml } from "./page";
import { PAGE_CSS } from "./page-css";
import { parseSearch, searchEntities, type SearchOptions } from "./search";
import { InputError } from "./validate";
import { SITE_CSS, SITE_FOOTER } from "./site-pages";
import { siteHeader } from "./site-shell";
import { listRecentEpisodes, type RecentEpisode } from "./manga";
import { CLOUD_FIRST_CSS, miniClouds, renderEpisodeCards, type MiniCloud } from "./cloud-cards";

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
const HOME_CSS = `
.home-list .facts-list {
  display: grid;
  gap: 8px;
}

.home-list .fact-item {
  padding: 12px 14px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
}

.home-list .fact-item h2 {
  margin: 0 0 2px;
  font-size: 16px;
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
  margin: 0;
  font-size: 13px;
  font-weight: 400;
  color: var(--muted);
}

.home-search {
  margin: 0 0 12px;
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
    grid-template-columns: minmax(0, 1fr) 96px auto;
    gap: 6px;
  }

  .home-search button {
    padding: 0 12px;
  }
}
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

function listHeading({ q, sort }: SearchOptions): { title: string; note: string } {
  if (q !== "") {
    return { title: `「${escapeHtml(q)}」の検索結果`, note: `タイトルかタグに含むページを${SORT_LABELS[sort]}に並べています。` };
  }
  if (sort === "score_desc") return { title: "スコアの高いページ", note: "タグの票（賛成 − 反対）の合計が多い順に並べています。" };
  return { title: "新しいページ", note: "新しく作られた順に並べています。" };
}

/**
 * トップの HTML。canonical は検索・並びの値によらず常に値なしの `/`（pageUrl に渡す）。
 * search を省くと既定（全件・新しい順）として描く。
 */
export function renderHomePage(
  entities: HomeEntityRow[],
  pageUrl: string,
  search: SearchOptions = DEFAULT_SEARCH,
  manga: RecentEpisode[] = [],
  clouds: Map<string, MiniCloud> = new Map(),
): string {
  const url = escapeHtml(pageUrl);
  const description = "読んだ人の感想を、視界で形の変わる雲にしています。";
  const heading = listHeading(search);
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
<style>${PAGE_CSS}${SITE_CSS}${CLOUD_FIRST_CSS}${HOME_CSS}</style>
</head>
<body>
<main class="app-shell">
${siteHeader("home")}
<div class="list-page" id="top">
<h1>同じタグを、<em>違う視界</em>で覗く。</h1>
<p class="list-lead">${description}</p>
${manga.length > 0 ? renderMangaSection(manga, clouds) : ""}<section class="list-section home-list">
<div class="list-section-head"><h2>${heading.title}</h2><span>${heading.note}</span></div>
${renderSearchForm(search)}
<div class="facts-list">
${renderList(entities, search)}
</div>
</section>
</div>
${SITE_FOOTER}
</main>
</body>
</html>`;
}

/** 漫画の新しい話（検索していない時だけ、一覧より上に出す）。話ごとに小さな雲を付ける。 */
function renderMangaSection(episodes: RecentEpisode[], clouds: Map<string, MiniCloud>): string {
  return `<section class="list-section">
<div class="list-section-head"><h2>漫画の新しい話</h2><a href="/manga">漫画の一覧 →</a></div>
${renderEpisodeCards(episodes, clouds)}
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
    searchEntities(env.DB, search, HOME_LIMIT),
    isDefault ? listRecentEpisodes(env, HOME_MANGA_LIMIT) : Promise.resolve([]),
  ]);
  const clouds = await miniClouds(env.DB, manga.map((e) => e.entity_id));
  const pageUrl = new URL("/", request.url).toString();
  return html(renderHomePage(entities, pageUrl, search, manga, clouds));
}
