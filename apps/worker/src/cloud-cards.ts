// 2026-12-08 雲を主役にする作り直しの部品（Kira「情報量過多で何がメインか分かりづらい」→ 雲を主役に）。
// - 書影のバナー（Kira「アフィリエイトはバナーのあるものにしたい。そうすれば最低作品の種類は伝わる」）
// - 話ごとの小さな雲（トップと /manga の一覧。Kira がトップの形として「話ごとの小さな雲の並び」を選んだ）
// - 雲を主役にした画面の CSS（CLOUD_FIRST_CSS）。page-css.ts の後に読ませて上書きする。

import type { Env } from "./index";
import { escapeHtml } from "./escape";
import { notHidden } from "./reports";
import { episodePath, jstDate, type MangaWork, type RecentEpisode } from "./manga";
import { AMAZON_DISCLOSURE } from "./manga-lead";

/** 小さな雲に出す語の数。 */
export const MINI_CLOUD_WORDS = 4;

/** 書影の URL は https だけを使う（表に古い値があっても javascript: などを画像にしない）。 */
const safeCover = (url: string | null | undefined) => (url && /^https:\/\//i.test(url) ? url : null);

/** 書影。URL が無ければ作品名の頭の 2 字を置いた仮の札（何の作品かを最低限伝える）。 */
export function renderCover(url: string | null | undefined, title: string, size: "s" | "m" | "l" = "m"): string {
  const src = safeCover(url);
  if (src) {
    return `<img class="cover cover-${size}" src="${escapeHtml(src)}" alt="${escapeHtml(title)} の書影" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  }
  return `<span class="cover cover-${size} cover-blank" aria-hidden="true">${escapeHtml([...title.trim()].slice(0, 2).join(""))}</span>`;
}

export interface BuyLink {
  label: string;
  url: string;
}

/** 単行本を探すリンク（広告）。紹介の ID が無い取得先は出さない（ID の無い素のリンクも置かない）。 */
export function buyLinks(title: string, env: Pick<Env, "AMAZON_ASSOCIATE_TAG" | "RAKUTEN_AFFILIATE_ID">): BuyLink[] {
  const links: BuyLink[] = [];
  const rakutenId = env.RAKUTEN_AFFILIATE_ID?.trim();
  const amazonTag = env.AMAZON_ASSOCIATE_TAG?.trim();
  if (rakutenId) {
    const search = `https://books.rakuten.co.jp/search?sitem=${encodeURIComponent(title)}`;
    links.push({ label: "楽天ブックス", url: `https://hb.afl.rakuten.co.jp/hgc/${encodeURIComponent(rakutenId)}/?pc=${encodeURIComponent(search)}` });
  }
  if (amazonTag) {
    links.push({
      label: "Amazon",
      url: `https://www.amazon.co.jp/s?k=${encodeURIComponent(title)}&i=stripbooks&tag=${encodeURIComponent(amazonTag)}`,
    });
  }
  return links;
}

/**
 * 話のページの書影のバナー。狭い画面では題のすぐ下、広い画面では右の列の一番上に出る（CSS で並べ替える）。
 * 紹介の ID が 1 つも無い時は PR の印と買うボタンを出さず、書影と作品へのリンクだけにする。
 */
export function renderWorkBanner(
  work: MangaWork,
  workHref: string,
  env: Pick<Env, "AMAZON_ASSOCIATE_TAG" | "RAKUTEN_AFFILIATE_ID">,
): string {
  const links = buyLinks(work.title, env);
  const author = work.author ? `<span class="banner-author">${escapeHtml(work.author)}</span>` : "";
  const buy =
    links.length === 0
      ? ""
      : `<div class="banner-buy"><span class="manga-pr">PR</span>${links
          .map((l) => `<a href="${escapeHtml(l.url)}" rel="sponsored noopener" target="_blank">${l.label}</a>`)
          .join("")}</div>${env.AMAZON_ASSOCIATE_TAG?.trim() ? `<p class="banner-note">${AMAZON_DISCLOSURE}</p>` : ""}`;
  return `<section class="work-banner" aria-label="作品">
<a class="banner-cover" href="${escapeHtml(workHref)}">${renderCover(work.cover_url, work.title, "l")}</a>
<div class="banner-body"><a class="banner-title" href="${escapeHtml(workHref)}">${escapeHtml(work.title)}</a>${author}${buy}</div>
</section>`;
}

export interface MiniTag {
  tag_text: string;
  up: number;
  down: number;
}

export interface MiniCloud {
  tags: MiniTag[];
  /** ページの票の総数（BOT の票も含む。素の視界と同じ数え方）。 */
  votes: number;
}

/** ページごとの票の多いタグ（素の視界）。一覧の小さな雲に使う。 */
export async function miniClouds(db: D1Database, entityIds: string[], limit = MINI_CLOUD_WORDS): Promise<Map<string, MiniCloud>> {
  const out = new Map<string, MiniCloud>();
  if (entityIds.length === 0) return out;
  const marks = entityIds.map(() => "?").join(", ");
  const { results } = await db
    .prepare(
      `SELECT t.entity_id, t.tag_text,
              COALESCE(SUM(v.vote_type = 'up'), 0) AS up,
              COALESCE(SUM(v.vote_type = 'down'), 0) AS down
         FROM tags t LEFT JOIN votes v ON v.tag_id = t.id
        WHERE t.entity_id IN (${marks}) AND ${notHidden("tag", "t.id")}
        GROUP BY t.id`,
    )
    .bind(...entityIds)
    .all<MiniTag & { entity_id: string }>();
  for (const id of entityIds) out.set(id, { tags: [], votes: 0 });
  for (const row of results) {
    const cloud = out.get(row.entity_id)!;
    cloud.votes += row.up + row.down;
    if (row.up + row.down > 0) cloud.tags.push({ tag_text: row.tag_text, up: row.up, down: row.down });
  }
  for (const cloud of out.values()) {
    cloud.tags.sort((a, b) => b.up + b.down - (a.up + a.down) || a.tag_text.localeCompare(b.tag_text));
    cloud.tags = cloud.tags.slice(0, limit);
  }
  return out;
}

/** 偏りの確かさ（page.ts の certainty と同じ式。循環を避けて写した）。 */
const sure = (up: number, down: number) => {
  const total = up + down;
  return total === 0 ? 0 : Math.round(Math.min(1, Math.abs(up - down) / Math.sqrt(total) / 3) * 100) / 100;
};

/** 一覧の小さな雲。票が無ければ一言だけ。 */
export function renderMiniCloud(cloud: MiniCloud | undefined): string {
  if (!cloud || cloud.tags.length === 0) return `<p class="mini-cloud is-empty">まだ票が少ない話です</p>`;
  const max = Math.max(1, ...cloud.tags.map((t) => t.up + t.down));
  const words = cloud.tags
    .map((t) => {
      const size = 13 + Math.round(((t.up + t.down) / max) * 13);
      const cls = t.up - t.down < 0 ? "mini-word negative" : "mini-word";
      return `<span class="${cls}" style="--sure: ${sure(t.up, t.down)}; --size: ${size}px">${escapeHtml(t.tag_text)}</span>`;
    })
    .join("");
  return `<p class="mini-cloud" aria-label="票の多いタグ">${words}</p>`;
}

/** 話のカード（トップと /manga）。書影・題・公開日と票数・小さな雲。 */
export function renderEpisodeCards(episodes: RecentEpisode[], clouds: Map<string, MiniCloud>): string {
  if (episodes.length === 0) return `<div class="empty-state">話のページはまだありません。</div>`;
  return `<div class="episode-cards">
${episodes
  .map((e) => {
    const cloud = clouds.get(e.entity_id);
    const votes = cloud?.votes ?? 0;
    const quiet = votes === 0 ? " is-quiet" : "";
    const href = episodePath(e.work_id, e.source_episode_id);
    return `<article class="episode-card${quiet}"><a class="card-cover" href="${href}" tabindex="-1" aria-hidden="true">${renderCover(e.work_cover_url, e.work_title, "s")}</a>
<div class="card-body"><h3><a href="${href}">${escapeHtml(e.work_title)} ${escapeHtml(e.title)}</a></h3>
<p class="card-meta">${jstDate(e.published_at)}公開・票 ${votes}</p>
${renderMiniCloud(cloud)}</div></article>`;
  })
  .join("\n")}
</div>`;
}

export const CLOUD_FIRST_CSS = `
/* ---- 書影 ---- */
.cover { display: block; flex: none; object-fit: cover; border-radius: 3px; background: var(--surface-2); box-shadow: 0 1px 3px rgba(29, 27, 23, 0.18); }
.cover-s { width: 48px; height: 68px; }
.cover-m { width: 64px; height: 90px; }
.cover-l { width: 72px; height: 102px; }
.cover-blank { display: grid; place-items: center; background: linear-gradient(160deg, #d9cbb4, #8f7d63); color: #fffdf8; font-family: var(--serif); font-weight: 700; font-size: 15px; letter-spacing: 0.04em; }
.cover-s.cover-blank { font-size: 12px; }

/* ---- 書影のバナー ---- */
.work-banner a, .episode-card a.card-cover, .work-row a { text-decoration: none; }
.work-banner { display: flex; gap: 12px; align-items: center; padding: 10px 12px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
.banner-body { display: grid; gap: 2px; min-width: 0; }
.banner-title { color: var(--ink); font-family: var(--serif); font-size: 15px; font-weight: 700; line-height: 1.4; text-decoration: none; overflow-wrap: anywhere; }
.banner-title:hover { text-decoration: underline; }
.banner-author { color: var(--muted); font-size: 12px; overflow-wrap: anywhere; }
.banner-buy { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 6px; }
.banner-buy a { display: inline-flex; align-items: center; min-height: 32px; padding: 0 12px; border: 1px solid var(--ink); border-radius: 999px; color: var(--ink); font-size: 12px; font-weight: 800; text-decoration: none; }
.banner-buy a:hover { background: var(--ink); color: var(--bg); }
.banner-buy .manga-pr { margin: 0; }
.banner-note { margin: 4px 0 0; color: var(--muted); font-size: 11px; line-height: 1.5; }

/* ---- 話のカードと小さな雲 ---- */
.episode-cards { display: grid; gap: 10px; }
.episode-card { display: flex; gap: 12px; align-items: flex-start; padding: 12px 14px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
.episode-card.is-quiet { opacity: 0.72; }
.card-body { min-width: 0; }
.episode-card h3 { margin: 0; font-size: 16px; line-height: 1.4; overflow-wrap: anywhere; }
.episode-card h3 a { color: var(--ink); text-decoration: none; }
.episode-card h3 a:hover { text-decoration: underline; }
.card-meta { margin: 2px 0 0; color: var(--muted); font-size: 12px; }
.mini-cloud { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 12px; margin: 6px 0 0; line-height: 1.2; }
.mini-cloud.is-empty { color: var(--muted); font-size: 13px; }
.mini-word { color: color-mix(in oklab, var(--green) calc(var(--sure, 1) * 100%), var(--muted)); font-size: var(--size); font-weight: 900; }
.mini-word.negative { color: color-mix(in oklab, var(--red) calc(var(--sure, 1) * 100%), var(--muted)); }

/* ---- 一覧の画面（トップ・/manga）の枠 ---- */
.list-page { max-width: 760px; margin: 0 auto; padding: clamp(18px, 4vw, 36px) clamp(16px, 4vw, 32px) 48px; }
.list-page > h1 { margin: 0; font-size: clamp(24px, 4vw, 34px); line-height: 1.3; }
.list-page > h1 em { color: var(--shu); font-style: normal; }
.list-page > .list-lead { margin: 4px 0 18px; color: var(--muted); font-size: 14px; }
.list-section { margin: 0 0 28px; }
.list-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 0 0 10px; }
.list-section-head h2 { margin: 0; font-size: 17px; }
.list-section-head a, .list-section-head span { color: var(--muted); font-size: 13px; }

/* ---- 視界のタブ（雲の上の 1 行） ---- */
.lens-tabs { display: flex; gap: 2px; max-width: 560px; margin: 0 auto; padding: 3px; background: var(--surface-2); border-radius: 999px; }
.lens-tab { flex: 1; padding: 7px 0; border-radius: 999px; color: var(--muted); font-size: 14px; font-weight: 800; text-align: center; text-decoration: none; white-space: nowrap; }
.lens-tab:hover { color: var(--ink); }
.lens-tab.is-active { background: var(--ink); color: var(--bg); }
.lens-note { margin: 8px 0 0; color: var(--muted); font-size: 12.5px; text-align: center; }
.lens-note a { color: var(--muted); }
.lens-bot { margin-left: 10px; }

/* ---- 話のページ・一般のページ: 雲が主役 ---- */
.ent-layout { display: flex; flex-direction: column; gap: 14px; max-width: 1180px; margin: 0 auto; padding: clamp(14px, 3vw, 28px) clamp(16px, 3vw, 32px) 40px; }
.ent-side { display: contents; }
.ent-head { order: 1; }
.ent-side > .work-banner a, .episode-card a.card-cover, .work-row a { text-decoration: none; }
.work-banner { order: 2; }
.ent-stage { order: 3; }
.ent-more { order: 4; }
.ent-side > :not(.work-banner) { order: 5; }
.ent-head h1 { margin: 0; font-size: clamp(21px, 3vw, 30px); line-height: 1.35; overflow-wrap: anywhere; }
.ent-fact { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 6px 0 0; color: var(--muted); font-size: 13px; }
.ent-fact .kind-badge { font-size: 11px; }
.ent-fact a { color: var(--muted); }
.ent-stage { padding: 16px clamp(12px, 3vw, 24px) 4px; background: var(--surface); border: 1px solid var(--line); border-radius: 14px; scroll-margin-top: 72px; }
.ent-stage .cloud { min-height: 0; justify-content: center; padding: clamp(18px, 4vw, 34px) 4px; background: transparent; gap: 6px 16px; }
.ent-stage .tag-form { padding: 12px 0 14px; border-top: 1px solid var(--line); }
.ent-stage .tag-form label { font-size: 13px; color: var(--muted); font-weight: 700; }
.ent-stage .tag-form > div { display: flex; gap: 8px; }
.ent-stage .tag-form input { flex: 1; min-width: 0; }

/* 素の視界: 語を押すと 👍・👎（JS なしの <details>） */
details.cloud-word { position: relative; display: inline-block; flex: 0 0 auto; }
details.cloud-word > summary { display: inline-block; list-style: none; cursor: pointer; border-radius: 6px; }
details.cloud-word > summary::-webkit-details-marker { display: none; }
details.cloud-word > summary:hover { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 0.16em; }
details.cloud-word[open] { z-index: 10; }
details.cloud-word[open] > summary { background: var(--surface-2); }
.word-pop { position: absolute; z-index: 5; top: calc(100% + 6px); left: 50%; display: none; gap: 6px; align-items: center; padding: 8px; transform: translateX(-50%); background: var(--surface); border: 1px solid var(--line); border-radius: 10px; box-shadow: var(--shadow); font-size: 14px; white-space: nowrap; }
details[open] > .word-pop { display: flex; }
.word-pop .vote-buttons { display: flex; gap: 6px; }

/* 視界を選んだ時: 浮かんだ語に票数と 👍・👎 */
.cloud-word.is-chip { align-items: center; gap: 8px; padding: 4px 6px 4px 14px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); }
.cloud-word.is-chip .vote-buttons, .word-pop .vote-buttons { display: inline-flex; width: auto; gap: 4px; }
.cloud-word.is-chip .vote-buttons button, .word-pop .vote-buttons button { flex: none; }
.cloud-word.is-chip .report-button { display: none; }
.cloud-word .tag-actions { flex-wrap: nowrap; gap: 4px; }
.cloud-word.is-chip .vote-buttons button, .word-pop .vote-buttons button { white-space: nowrap; min-height: 32px; padding: 0 10px; border: 0; border-radius: 999px; background: #e7f0ec; color: var(--green); font-size: 13px; font-weight: 800; }
.cloud-word.is-chip .vote-buttons button[value="down"], .word-pop .vote-buttons button[value="down"] { background: #f6e4e6; color: var(--red); }
.ent-stage .cloud-ghosts { margin-top: 10px; }

/* 雲の下に畳む物 */
.ent-more { display: grid; gap: 10px; }
.more-block { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
.more-block > summary { padding: 12px 16px; color: var(--ink); font-size: 14px; font-weight: 800; cursor: pointer; }
.more-block[open] > summary { border-bottom: 1px solid var(--line); }
.more-block .tag-list, .more-block .analysis-deck, .more-block .view-controls { border: 0; }
.more-block .view-diff { margin: 0; border: 0; border-top: 1px solid var(--line); border-radius: 0; }
.more-block .more-note { margin: 0; padding: 10px 16px; color: var(--muted); font-size: 13px; }
.facts-block { padding: 12px 16px; }
.facts-block h2 { margin: 0 0 8px; font-size: 15px; display: flex; gap: 8px; align-items: baseline; }
.facts-block .facts-list { display: grid; gap: 8px; }
.facts-block .fact-form { margin-top: 0; padding: 12px 0 0; }
.facts-block details > summary { margin-top: 8px; color: var(--muted); font-size: 13px; font-weight: 700; cursor: pointer; }
.ent-more .manga-lead { margin: 0; }
.ent-more .manga-source { font-size: 12.5px; }

/* 右の列（広い画面）。狭い画面では本文の下に並ぶ */
.ent-side .related { margin: 0; }
.side-block { padding: 12px 14px; color: var(--muted); font-size: 13px; border-top: 1px solid var(--line); }
.side-block h2 { margin: 0 0 4px; color: var(--ink); font-size: 14px; }
.side-block p { margin: 0; }
.vote-key-mixed { color: var(--muted); font-weight: 800; }

@media (min-width: 960px) {
  .ent-layout { display: grid; grid-template-columns: minmax(0, 1fr) 300px; grid-template-rows: auto auto 1fr; column-gap: 28px; row-gap: 14px; align-items: start; }
  .ent-head { grid-column: 1; grid-row: 1; }
  .ent-stage { grid-column: 1; grid-row: 2; }
  .ent-more { grid-column: 1; grid-row: 3; }
  .ent-side { display: flex; flex-direction: column; gap: 14px; grid-column: 2; grid-row: 1 / span 3; position: sticky; top: 72px; }
  .ent-side > .work-banner a, .episode-card a.card-cover, .work-row a { text-decoration: none; }
.work-banner { flex-direction: column; align-items: flex-start; }
  .ent-side .cover-l { width: 110px; height: 156px; }
}

@media (max-width: 640px) {
  .ent-stage .cloud-word { font-size: min(var(--size), calc(var(--size) * 0.55 + 10px)); }
  .ent-stage .cloud-word small { display: none; }
  .ent-stage .cloud-word.is-chip { font-size: min(var(--size), calc(var(--size) * 0.38 + 8px)); padding-left: 12px; }
  .lens-tab { font-size: 13px; }
  .lens-bot { display: block; margin: 4px 0 0; }
}
`;
