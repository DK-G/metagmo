import { escapeHtml } from "./escape";
import type { SearchOptions } from "./search";

export const SORT_LABELS: Record<SearchOptions["sort"], string> = {
  newest: "新しい順",
  score_desc: "スコア順",
};

export const SEARCH_CSS = `
.site-hero > div { min-width: 0; }
.site-hero h1 { text-wrap: balance; }
.site-hero h1 em { white-space: nowrap; }
@media (max-width: 920px) {
  .site-hero { grid-template-columns: minmax(0, 1fr); }
  .site-hero .hero-art { display: none; }
}
.home-search {
  margin: 20px 0 0;
}

.home-search .toolbar-controls {
  grid-template-columns: minmax(0, 1fr) 132px auto;
  min-width: 0;
}

.home-search button {
  min-height: 42px;
  padding: 0 18px;
  border-radius: 8px;
  border: 0;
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

@media (max-width: 640px), (min-width: 921px) and (max-width: 1060px) {
  .home-search .toolbar-controls {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .home-search input { grid-column: 1 / -1; min-width: 0; }
  .home-search select { min-width: 0; width: 100%; }
  .home-search button { min-height: 44px; }
}

`;

export function renderSearchForm({ q, sort }: SearchOptions = { q: "", sort: "newest" }): string {
  const options = (Object.keys(SORT_LABELS) as SearchOptions["sort"][])
    .map((value) => `<option value="${value}"${value === sort ? " selected" : ""}>${SORT_LABELS[value]}</option>`)
    .join("");
  return `<form class="home-search" method="get" action="/" role="search">
<div class="toolbar-controls">
<label for="home-q">ページを探す</label>
<input id="home-q" name="q" type="search" value="${escapeHtml(q)}" placeholder="作品名・話数・タグで探す">
<label for="home-sort">並び</label>
<select id="home-sort" name="sort">${options}</select>
<button type="submit">探す</button>
</div>
</form>`;
}
