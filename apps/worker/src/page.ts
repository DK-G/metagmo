// R1-3 ページ表示とワードクラウド。Worker が HTML をそのまま返す（検索結果と X のカードに載せるため）。
// 構成と見た目は docs/prototype/page.jsx・globals.css を写した。視界ボタン（Q-006）は URL の値（?recent= など）で切り替える。
// 「全体との差」（Q-011）は <details> で開く追加の 1 枚。既定の表示はワードクラウドのまま。
// 雲の上にページの輪郭（D-013、outline.ts）を 1 枚、その下に票の集まり方の帯（D-014、spread.ts）と票の勢いの帯（D-017、momentum.ts）を 1 本ずつ、その下に票の漏斗図（D-018、funnel.ts）を 1 枚置く。
// タグを足すフォーム（Q-013）は write-forms.ts の部品を tag-list の下に置く。経路は form-routes.ts。
// タグごとの賛成・反対ボタン（Q-014）も write-forms.ts の部品で、タグのフォームを form 属性で送る。
// ファクトを足すフォーム（Q-015）も write-forms.ts の部品で、facts-list の下に置く。
// 通報（Q-021）で 3 件集まったタグ・ファクトは出さない（reports.ts の notHidden。タグは views.ts の集計で外れる）。

import type { Env } from "./index";
import {
  DEFAULT_VIEW,
  isDefaultView,
  diffTagShares,
  shouldStandardizeDiff,
  listTagsByView,
  parseViewState,
  type TagShareDiff,
  type ViewDiff,
  type ViewState,
  type ViewTag,
} from "./views";
import { renderLensNote, renderLensTabs, renderViewButtons, viewQuery } from "./view-buttons";
import { CLOUD_FIRST_CSS, renderWorkBanner } from "./cloud-cards";
import { PAGE_CSS } from "./page-css";
import { renderOutline } from "./outline";
import { renderSpread } from "./spread";
import { listVoteTimes, momentumFor } from "./momentum";
import { renderFunnel } from "./funnel";
import {
  FORM_CSS,
  renderFactForm,
  renderReportButton,
  renderTagForm,
  renderVoteButtons,
  REPORT_DONE_NOTE,
  voteHint,
  type FormNotice,
} from "./write-forms";
import { notHidden } from "./reports";
import { notFoundResponse, SITE_CSS, SITE_FOOTER } from "./site-pages";
import { COLOR_KEY, siteHeader, type NavKey } from "./site-shell";
import { escapeHtml } from "./escape";
import { getEpisodeByEntity, getWork, listImports, episodePath, workPath, type MangaEpisode, type MangaWork } from "./manga";
import {
  coViewed,
  episodeNeighbors,
  recordView,
  RELATED_CSS,
  renderCoViewed,
  renderEpisodeNav,
  renderRelated,
  renderSameAuthor,
  sameAuthorWorks,
} from "./related";
import { MANGA_CSS, renderEpisodeFactLine, renderEpisodeLead } from "./manga-lead";

interface EntityRow {
  id: string;
  title: string;
  summary: string;
}

interface FactRow {
  id: string;
  content: string;
  source_url: string;
  source_type: string | null;
  created_at: string;
}

export { escapeHtml };

/** ワードクラウドの語の大きさ（px）。総票数（up + down）を最大値で割って 18〜56 に写す（D-012）。 */
export function wordSize(total: number, maxTotal: number): number {
  return 18 + Math.round((total / Math.max(1, maxTotal)) * 38);
}

/**
 * 偏りの確かさ（色の濃さ、0〜1）。z = |up − down| ÷ √(up + down) を 0〜3 で 0〜1 に写し、3 を超えたら 1（D-012）。
 * 10 対 10 は 0（灰色）、18 対 2 は 1、1 対 0 は 0.33。票が無ければ 0。
 */
export function certainty(up: number, down: number): number {
  const total = up + down;
  if (total === 0) return 0;
  const z = Math.abs(up - down) / Math.sqrt(total);
  return Math.round(Math.min(1, z / 3) * 100) / 100;
}

// 審査の画面が無いので、審査待ちもすぐ出す。隠すのは却下（rejected）だけ（決裁 2026-10-12）。
async function visibleFacts(env: Env, entityId: string): Promise<FactRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, content, source_url, source_type, created_at FROM facts
     WHERE entity_id = ? AND status != 'rejected' AND ${notHidden("fact", "facts.id")} ORDER BY created_at, id`,
  )
    .bind(entityId)
    .all<FactRow>();
  return results;
}

// 出典は http(s) だけを入れる（validate.ts と同じ）。表に古い値があっても javascript: などをリンクにしない。
const safeHref = (url: string) => (/^https?:\/\//i.test(url) ? escapeHtml(url) : "#");

const formatDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

/** reportButton があれば出典の横に「通報」ボタン（Q-021）を置く。 */
function renderFacts(facts: FactRow[], reportButton: ((fact: FactRow) => string) | null = null): string {
  if (facts.length === 0) return `<div class="empty-state">ファクトはまだありません。</div>`;
  return facts
    .map((f) => {
      const kind = f.source_type ? `${escapeHtml(f.source_type)} / ` : "";
      return `<article class="fact-item"><p>${escapeHtml(f.content)}</p>
<a href="${safeHref(f.source_url)}" target="_blank" rel="noreferrer nofollow">出典 / ${kind}${formatDate(f.created_at)}</a>${reportButton ? reportButton(f) : ""}</article>`;
    })
    .join("\n");
}

const safeVtId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "");

/**
 * 雲。視界が素の時（allTags が null）は語を押すと 👍・👎 が出る形（voteButtons があれば）。
 * 視界を選んだ時は、浮かんだ語に票数と 👍・👎 を付け、外れた語は背景に薄く沈めて残す（2026-12-08 の作り直し）。
 */
function renderCloud(
  tags: ViewTag[],
  allTags: ViewTag[] | null = null,
  voteButtons: ((tag: ViewTag) => string) | null = null,
): string {
  const visibleIds = new Set(tags.map((t) => t.id));
  const ghosts = allTags === null ? [] : allTags.filter((t) => !visibleIds.has(t.id));
  const maxAll = Math.max(1, ...(allTags ?? tags).map((t) => t.up + t.down));

  const ghostHtml =
    ghosts.length === 0
      ? ""
      : `\n<div class="cloud-ghosts" aria-label="この視界では背景に沈んだタグ"><span class="cloud-ghosts-label">背景に沈んだタグ（ほかの視界では浮かぶ）</span><div class="cloud-ghost-words">\n${ghosts
          .map((t) => {
            const ghostSize = Math.max(14, Math.round(wordSize(t.up + t.down, maxAll) * 0.62));
            return `<span class="cloud-word is-ghost" style="--sure: 0; view-transition-name: tag-${safeVtId(t.id)}; --size: ${ghostSize}px" title="この視界では条件外（全体: 👍${t.up} 👎${t.down}）">${escapeHtml(t.tag_text)}</span>`;
          })
          .join("\n")}\n</div></div>`;

  if (tags.length === 0) {
    return `<div class="empty-state">この視界に一致するタグはまだありません。</div>${ghostHtml}`;
  }
  const max = Math.max(1, ...tags.map((t) => t.up + t.down));
  const lensOn = allTags !== null;
  const activeHtml = tags
    .map((t) => {
      const cls = t.score < 0 ? "cloud-word negative" : "cloud-word";
      const style = `--sure: ${certainty(t.up, t.down)}; view-transition-name: tag-${safeVtId(t.id)}; --size: ${wordSize(t.up + t.down, max)}px`;
      const title = `👍${t.up} 👎${t.down} 合計${t.up + t.down}`;
      const text = escapeHtml(t.tag_text);
      if (voteButtons === null) {
        return `<span class="${cls}" style="${style}" title="${title}">${text}<small>👍${t.up} 👎${t.down}</small></span>`;
      }
      if (lensOn) {
        return `<span class="${cls} is-chip" style="${style}" title="${title}">${text}${voteButtons(t)}</span>`;
      }
      return `<details class="${cls}" style="${style}"><summary title="${title}">${text}</summary><div class="word-pop">${voteButtons(t)}</div></details>`;
    })
    .join("\n");
  return `${activeHtml}${ghostHtml}`;
}

/** voteButtons があれば票数の代わりに賛成・反対ボタン（Q-014、write-forms.ts）を置く。 */
function renderTagList(tags: ViewTag[], voteButtons: ((tag: ViewTag) => string) | null = null): string {
  return tags
    .map(
      (t) => `<article class="tag-row"><div><h3>${escapeHtml(t.tag_text)}</h3>
<p>差 ${t.score > 0 ? "+" : ""}${t.score}・計 ${t.up + t.down} 票</p></div>
${voteButtons ? voteButtons(t) : `<div class="vote-counts"><span>👍 ${t.up}</span><span>👎 ${t.down}</span></div>`}</article>`,
    )
    .join("\n");
}


/** 差の 2 段の語の大きさ（px）。差の強さを両段の最大値で割って、ワードクラウドと同じ 18〜56 に写す。 */
export function diffSize(strength: number, maxStrength: number): number {
  return maxStrength > 0 ? 18 + Math.round((Math.abs(strength) / maxStrength) * 38) : 18;
}

const percent = (share: number) => `${Math.round(share * 100)}%`;

function renderDiffRow(entries: TagShareDiff[], maxStrength: number, negative: boolean, emptyText: string): string {
  if (entries.length === 0) return `<div class="empty-state">${emptyText}</div>`;
  const cls = negative ? "cloud-word negative" : "cloud-word";
  return entries
    .map(
      (d) =>
        `<span class="${cls}" style="--size: ${diffSize(d.strength, maxStrength)}px" title="全体 ${percent(d.allShare)} → この視界 ${percent(d.viewShare)}">${escapeHtml(d.tag_text)}<em>${percent(d.allShare)} → ${percent(d.viewShare)}</em></span>`,
    )
    .join("\n");
}

/**
 * 視界と全体とで、タグの票の比率の差を上下 2 段で出す。上段＝上がったタグ、下段＝下がったタグ。
 * 変わらないタグは出さない。語の大きさは差の大きさ（両段で同じ物差し）。
 * diff が null（視界ボタンが全部未押し）なら、ボタンを押すよう 1 行だけ出す。
 * 視界に票が 1 つも無いときは、全部を「下がった」に見せないよう、比べられない旨の 1 行だけ出す（D-007）。
 * standardized（直近一週間の視界）なら、大きさが偶然の揺れで割った差であることを書き添える（D-008）。
 */
export function renderViewDiff(diff: ViewDiff | null, standardized = false): string {
  let body: string;
  if (diff === null) {
    body = `<div class="empty-state">視界ボタンを押すと、全体と比べて比率の上がったタグと下がったタグが出ます。</div>`;
  } else if (!diff.comparable) {
    body = `<div class="empty-state">この視界には票が 1 つも無いので、全体と比べられません。</div>`;
  } else {
    const max = Math.max(0, ...[...diff.up, ...diff.down].map((d) => d.strength));
    body = `<div class="diff-row diff-up" aria-label="上がったタグ"><h4>上がった</h4>
<div class="diff-words">
${renderDiffRow(diff.up, max, false, "この視界で比率の上がったタグはありません。")}
</div></div>
<div class="diff-row diff-down" aria-label="下がったタグ"><h4>下がった</h4>
<div class="diff-words">
${renderDiffRow(diff.down, max, true, "この視界で比率の下がったタグはありません。")}
</div></div>`;
  }
  return `<details class="view-diff">
<summary>全体との差を見る</summary>
<p class="diff-note">比率はタグの票数 ÷ ページの票数。全体での比率と、この視界での比率の差です。${
    standardized ? "直近一週間のボタンを押した視界では、票が少ないと比率が偶然に大きく動くので、語の大きさと並びは、その票数なら偶然に出る揺れで差を割った値です。" : ""
  }</p>
${body}
</details>`;
}

/** 漫画の話のページ（D-021）など、/p/:id の形に足す物。 */
export interface PageExtra {
  /** 検索に載せない（本家の感想の票が入るまでの話のページ）。 */
  noindex?: boolean;
  /** 雲の下の「票の出どころ」など、畳まずに置く HTML（漫画の本家の感想の票の説明）。 */
  lead?: string;
  /** 見出しの下の 1 行（漫画の話は公開日と公式で読むリンク）。無ければページの要約。 */
  factLine?: string;
  /** 書影のバナー（cloud-cards.ts の renderWorkBanner）。狭い画面は見出しの下、広い画面は右の列の一番上。 */
  banner?: string;
  css?: string;
  /** ファクトとタグの下に置く、ほかのページへのおすすめ（Q-024。src/related.ts）。 */
  related?: string;
  /** ナビで今の場所として示す項目（漫画の話のページは "manga"）。 */
  nav?: NavKey;
}

/**
 * pageUrl は canonical に使う（視界の値を付けない）。path は視界ボタンのリンク先。
 * allTags は視界ボタンが押されている時の全体のタグ（輪郭を薄く重ねる用）。未押しなら null で、tags が全体。
 */
export function renderEntityPage(
  entity: EntityRow,
  facts: FactRow[],
  tags: ViewTag[],
  pageUrl: string,
  view: ViewState = DEFAULT_VIEW,
  path = `/p/${encodeURIComponent(entity.id)}`,
  diff: ViewDiff | null = null,
  allTags: ViewTag[] | null = null,
  tagForm = "",
  voteButtons: ((tag: ViewTag) => string) | null = null,
  voteNote = "",
  factForm = "",
  factReportButton: ((fact: FactRow) => string) | null = null,
  statusNote = "",
  momentum = "",
  extra: PageExtra = {},
): string {
  const title = escapeHtml(entity.title);
  const summary = escapeHtml(entity.summary);
  const url = escapeHtml(pageUrl);
  const isDefault = isDefaultView(view);
  const totalTagCount = allTags === null ? tags.length : allTags.length;
  const analysisBlocks = [
    allTags === null ? renderOutline(tags, null) : renderOutline(allTags, tags),
    allTags === null ? renderSpread(tags, null) : renderSpread(allTags, tags),
    momentum,
    allTags === null ? renderFunnel(tags, null) : renderFunnel(allTags, tags),
  ].filter(Boolean);
  const analysisDeck =
    analysisBlocks.length === 0
      ? ""
      : `<section class="analysis-deck" aria-label="この視界のデータ内訳">
<div class="analysis-grid">
${analysisBlocks.join("\n")}
</div>
</section>`;
  const cloudHint = tags.length > 0 && voteButtons ? `語を押すと 👍・👎 できます。` : "";
  const factLine = extra.factLine ?? summary;
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | メタグモ</title>
<meta name="description" content="${summary}">
<link rel="canonical" href="${url}">
${extra.noindex ? `<meta name="robots" content="noindex">` : ""}
<meta property="og:type" content="article">
<meta property="og:site_name" content="メタグモ">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${summary}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary">
<style>${PAGE_CSS}${FORM_CSS}${SITE_CSS}${RELATED_CSS}${CLOUD_FIRST_CSS}${extra.css ?? ""}</style>
</head>
<body>
<main class="app-shell">
${siteHeader(extra.nav ?? null)}
<div class="ent-layout">
<header class="ent-head" id="top"><h1>${title}</h1>
<p class="ent-fact">${factLine}</p></header>
${statusNote}<section id="tag-experience" class="ent-stage tag-experience kind-impression" aria-label="感想の雲">
${renderLensTabs(view, path)}
${renderLensNote(view, path, tags.length, totalTagCount, cloudHint)}
<div class="lens-stage" data-lens="${isDefault ? "default" : "active"}">
<div class="cloud" aria-label="タグワードクラウド">
${renderCloud(tags, allTags, voteButtons)}
</div>
</div>
${tags.length > 0 ? voteNote : ""}${tagForm}
</section>
<div class="ent-more">
${extra.lead ?? ""}<details class="more-block" id="all-tags">
<summary>すべてのタグと票数（${tags.length}）</summary>
<div class="tag-list">
${renderTagList(tags, voteButtons)}
</div>
</details>
<details class="more-block" id="details">
<summary>詳しく見る（条件の細かい指定・内訳・全体との差）</summary>
<p class="more-note">語の大きさは票の総数（賛成 + 反対）、色は賛成寄りか反対寄りか、色の濃さは偏りの確かさです。票が割れているタグは大きく灰色に出ます。</p>
${renderViewButtons(view, path)}
${analysisDeck}
${renderViewDiff(diff, shouldStandardizeDiff(view))}
</details>
<section class="more-block facts-block kind-fact" aria-label="事実">
<h2 class="kind-title"><span class="kind-badge">事実</span>出典のある事実（${facts.length}）</h2>
<div class="facts-list">
${renderFacts(facts, factReportButton)}
</div>
${factForm ? `<details${factForm.includes("form-error") ? " open" : ""}><summary>事実を足す</summary>${factForm}</details>` : ""}
</section>
</div>
<aside class="ent-side" aria-label="作品とほかのページ">
${extra.banner ?? ""}${extra.related ?? ""}<section class="side-block"><h2>色の見方</h2>${COLOR_KEY}<p><a href="/about">メタグモの読み方</a></p></section>
</aside>
</div>
${SITE_FOOTER}
</main>
</body>
</html>`;
}

const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/html; charset=utf-8" } });

const badViewPage = () =>
  html(
    `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>視界の指定が不正です | メタグモ</title></head><body><p>視界の指定が正しくありません（0・1・2 のどれかを指定します）。</p></body></html>`,
    400,
  );

/** `/p/:id` を受ける。視界は ?recent= / ?consensus= / ?controversy= の 0・1・2 と ?nobot= の 0・1。それ以外の値は 400。 */
export async function handlePage(request: Request, env: Env, id: string): Promise<Response> {
  if (request.method !== "GET") {
    return new Response("method not allowed", { status: 405, headers: { Allow: "GET" } });
  }
  // 漫画の話のページは /manga/<作品>/<話> が正の URL。フォームの送信後の 303 もここを通って移る。
  const episode = await getEpisodeByEntity(env, id);
  if (episode) {
    const search = new URL(request.url).search;
    return new Response(null, {
      status: 301,
      headers: { Location: `${episodePath(episode.work_id, episode.source_episode_id)}${search}` },
    });
  }
  return pageResponse(request, env, id);
}

/**
 * ページの HTML の応答。フォームの送信に失敗した時は、notice（理由の 1 行と入力値）と status を付けて同じページを返す。
 * 視界は request の URL の値から読む。
 */
export async function pageResponse(
  request: Request,
  env: Env,
  id: string,
  notice: FormNotice | null = null,
  status = 200,
): Promise<Response> {
  const entity = await env.DB.prepare("SELECT id, title, summary FROM entities WHERE id = ?")
    .bind(id)
    .first<EntityRow>();
  if (!entity) return notFoundResponse();
  const parsed = parseViewState(new URL(request.url).searchParams);
  if (!parsed.ok) return badViewPage();
  const now = new Date();
  const isDefault = isDefaultView(parsed.view);
  // 全体のタグは視界が未押しなら同じものなので、引き直さない。
  const [facts, tags, allTags, voteTimes] = await Promise.all([
    visibleFacts(env, id),
    listTagsByView(env.DB, id, parsed.view, now),
    isDefault ? Promise.resolve(null) : listTagsByView(env.DB, id, DEFAULT_VIEW, now),
    listVoteTimes(env.DB, id),
  ]);
  const diff = allTags === null ? null : diffTagShares(allTags, tags, { standardize: shouldStandardizeDiff(parsed.view) });
  const manga = await mangaExtra(env, id);
  const path = manga?.path ?? `/p/${encodeURIComponent(id)}`;
  const pageUrl = new URL(path, request.url).toString();
  const isFact = notice?.form === "fact";
  const tagForm = renderTagForm(id, env.TURNSTILE_SITE_KEY, isFact ? null : notice);
  const factForm = renderFactForm(id, env.TURNSTILE_SITE_KEY, isFact ? notice : null);
  const query = viewQuery(parsed.view);
  const voteButtons = (tag: ViewTag) =>
    `<div class="tag-actions">${renderVoteButtons(id, tag, query)}${renderReportButton(id, "tag", tag.id, tag.tag_text)}</div>`;
  const factReportButton = (fact: FactRow) => renderReportButton(id, "fact", fact.id, fact.content.slice(0, 40));
  const reported = new URL(request.url).searchParams.get("reported") === "1" && notice === null ? REPORT_DONE_NOTE : "";
  // Q-024: ほかのページへのおすすめ。閲覧の記録は、ふつうに開いた時（フォームの失敗の返しでない時）だけ残す。
  const [neighbors, authors, coViews] = await Promise.all([
    manga ? episodeNeighbors(env, manga.episode) : Promise.resolve(null),
    manga ? sameAuthorWorks(env, manga.work) : Promise.resolve([]),
    coViewed(env, id, now),
    notice === null && status === 200 ? recordView(request, env, id, now) : Promise.resolve(),
  ]);
  const related = renderRelated([
    manga && neighbors ? renderEpisodeNav(manga.work, neighbors) : "",
    renderSameAuthor(authors),
    renderCoViewed(coViews),
  ]);
  return html(
    renderEntityPage(
      entity, facts, tags, pageUrl, parsed.view, path, diff, allTags, tagForm,
      voteButtons, voteHint(env.TURNSTILE_SITE_KEY), factForm, factReportButton, reported,
      momentumFor(voteTimes, tags, allTags, parsed.view, now), { ...manga?.extra, related },
    ),
    status,
  );
}

/** 漫画の話のページなら、正の URL と上の帯。本家の感想の票が入るまでは検索に載せない。 */
async function mangaExtra(
  env: Env,
  entityId: string,
): Promise<{ path: string; extra: PageExtra; episode: MangaEpisode; work: MangaWork } | null> {
  const episode = await getEpisodeByEntity(env, entityId);
  if (!episode) return null;
  const work = await getWork(env, episode.work_id);
  if (!work) return null;
  const [imports, source] = await Promise.all([
    listImports(env, entityId),
    env.DB.prepare("SELECT name, comments_enabled FROM manga_sources WHERE id = ?")
      .bind(work.source_id)
      .first<{ name: string; comments_enabled: number }>(),
  ]);
  const sourceName = source?.name ?? work.source_id;
  return {
    episode,
    work,
    path: episodePath(work.id, episode.source_episode_id),
    extra: {
      noindex: imports.length === 0,
      lead: renderEpisodeLead(episode, imports, sourceName, source?.comments_enabled === 1),
      factLine: renderEpisodeFactLine(episode, sourceName),
      banner: renderWorkBanner(work, workPath(work.id), env),
      css: MANGA_CSS,
      nav: "manga",
    },
  };
}
