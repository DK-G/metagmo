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
import { lensTone, renderActiveLensBar, renderViewButtons, viewQuery } from "./view-buttons";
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
  renderVoteCheck,
  type FormNotice,
} from "./write-forms";
import { notHidden } from "./reports";
import { notFoundResponse, SITE_CSS, SITE_FOOTER } from "./site-pages";
import { siteHeader, type NavKey } from "./site-shell";
import { escapeHtml } from "./escape";
import { FEED_LINK } from "./feed";
import { renderShareNote, VOTED_PARAM } from "./share";
import { getEpisodeByEntity, getWork, listImports, episodePath, jstDate, workPath, type MangaEpisode, type MangaWork } from "./manga";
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
import { renderBuySide, renderImportNote } from "./manga-lead";
import { FIRST_VIEW_CSS, LAYOUT_CSS, OTHER_MAX_SIZE, OTHER_TAG, otherLast, renderZeroTags, splitByVotes, voteCountLabel } from "./first-view";

interface EntityRow {
  id: string;
  title: string;
  summary: string;
}

export interface FactRow {
  id: string;
  content: string;
  source_url: string;
  source_type: string | null;
  created_at: string;
  /** 畳んだ時に見える項目名。無ければ本文の頭から作る（factLabel）。 */
  label?: string;
  /** 表に無い、ページの情報から作ったファクト（漫画の話の題・作者など）。通報も日付も付けない。 */
  derived?: boolean;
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

const FACT_LABEL_MAX = 20;

/** 項目名の無いファクト（利用者が足した分）の項目名: 本文の最初の文を、長ければ 20 字で切る。 */
export function factLabel(content: string): string {
  const first = content.trim().split("。")[0] || content.trim();
  const chars = Array.from(first);
  return chars.length > FACT_LABEL_MAX ? `${chars.slice(0, FACT_LABEL_MAX).join("")}…` : first;
}

/**
 * ファクトは項目名だけを並べ、押すと中身と出典が開く（2026-12-14 Kira「最初は項目だけ、クリックで詳細」）。
 * JS を使わない <details>。reportButton があれば出典の横に「通報」ボタン（Q-021）を置く（derived には付けない）。
 */
/** 収集した時刻と件数のファクト（id は "mf-"。collector/src/labels.mjs）は、本文の頭で切ると日付の途中で切れるので名前を決める。 */
const knownLabel = (f: FactRow) => (f.id.startsWith("mf-") ? "本家のコメントの件数" : undefined);

function renderFacts(facts: FactRow[], reportButton: ((fact: FactRow) => string) | null = null): string {
  if (facts.length === 0) return `<div class="empty-state">ファクトはまだありません。</div>`;
  return facts
    .map((f) => {
      const kind = f.source_type ? `${escapeHtml(f.source_type)}` : "";
      const date = f.derived ? "" : formatDate(f.created_at);
      const source = ["出典", kind, date].filter(Boolean).join(" / ");
      const report = reportButton && !f.derived ? reportButton(f) : "";
      return `<details class="fact-item"><summary><span class="fact-label">${escapeHtml(f.label ?? knownLabel(f) ?? factLabel(f.content))}</span></summary>
<div class="fact-body"><p>${escapeHtml(f.content)}</p>
<p class="fact-source"><a href="${safeHref(f.source_url)}" target="_blank" rel="noreferrer nofollow">${source}</a>${report}</p></div></details>`;
    })
    .join("\n");
}

const safeVtId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "");

/**
 * 同じページの中の移動（レンズの切り替え・票の後の戻り）では、語の出だしの動きを止めて、語の変形だけを見せる。
 * pagereveal は最初の描画の前に来るので、<head> に置く。対応していないブラウザでは何も起きない（出だしの動きが毎回出る）。
 */
const SAME_PAGE_SCRIPT = `<script>addEventListener("pagereveal",function(e){try{var a=window.navigation&&navigation.activation,f=a&&a.from;if(e.viewTransition&&f&&new URL(f.url).pathname===location.pathname)document.documentElement.classList.add("mg-same")}catch(_){}});</script>`;

/** 雲の語が占める広さの目安（px²）。PC の感想の列（幅 730px 前後）で 3〜4 行に収まる量。 */
const CLOUD_AREA = 84000;

/**
 * 雲の全体の倍率（0.85〜1.7）。語どうしの大きさの比（＝票数の比、D-012）は変えず、全部に同じ倍率を掛ける。
 * 1 語が突出して残りが小さいページは大きく、票が拮抗して長いタグが並ぶページは今までの大きさに収まる。
 * 広さは「字数 × 大きさ²」の合計で見積もる。
 */
export function cloudScale(words: { chars: number; size: number }[]): number {
  const area = words.reduce((sum, w) => sum + w.chars * w.size * w.size, 0);
  if (area === 0) return 1;
  return Math.round(Math.min(1.7, Math.max(0.85, Math.sqrt(CLOUD_AREA / area))) * 100) / 100;
}

/**
 * 雲がページの主役（2026-12-19）。語は自分の票の行（#row-<id>）へのリンクで、--i は出てくる順番、
 * data-voted は票を入れた直後の語（?voted=）。動きは first-view.ts の LAYOUT_CSS。
 */
function renderCloud(tags: ViewTag[], allTags: ViewTag[] | null = null, votedId: string | null = null): string {
  const voted = tags.filter((t) => t.up + t.down > 0);
  const visibleIds = new Set(voted.map((t) => t.id));
  const ghosts = allTags === null ? [] : allTags.filter((t) => t.up + t.down > 0 && !visibleIds.has(t.id));
  const maxAll = Math.max(1, ...(allTags ?? voted).map((t) => t.up + t.down));

  const ghostHtml =
    ghosts.length === 0
      ? ""
      : `\n<div class="cloud-ghosts" aria-label="この視界では背景に沈んだタグ"><span class="cloud-ghosts-label">背景に沈んだタグ（他の視界に存在）</span><div class="cloud-ghost-words">\n${ghosts
          .map((t) => {
            const ghostSize = Math.max(14, Math.round(wordSize(t.up + t.down, maxAll) * 0.62));
            return `<span class="cloud-word is-ghost" style="--sure: 0; view-transition-name: tag-${safeVtId(t.id)}; --size: ${ghostSize}px" title="この視界では条件外（全体: 賛成 ${t.up}・反対 ${t.down}）">${escapeHtml(t.tag_text)}</span>`;
          })
          .join("\n")}\n</div></div>`;

  if (voted.length === 0) {
    const emptyText =
      allTags === null && tags.length > 0 ? "まだ票が入っていません。" : "この視界に一致するタグはまだありません。";
    return `<div class="empty-state">${emptyText}</div>${ghostHtml}`;
  }
  // ⑦「その他」は最後に灰色で、大きさは OTHER_MAX_SIZE まで。ほかの語の大きさは「その他」を除いた最大で決める。
  const others = voted.filter((t) => t.tag_text !== OTHER_TAG);
  const max = Math.max(1, ...(others.length > 0 ? others : voted).map((t) => t.up + t.down));
  const sizeOf = (t: ViewTag) =>
    t.tag_text === OTHER_TAG ? Math.min(OTHER_MAX_SIZE, wordSize(t.up + t.down, max)) : wordSize(t.up + t.down, max);
  const k = cloudScale(voted.map((t) => ({ chars: Array.from(t.tag_text).length, size: sizeOf(t) })));
  const activeHtml = otherLast(voted)
    .map((t, i) => {
      const isOther = t.tag_text === OTHER_TAG;
      const cls = isOther ? "cloud-word is-other" : t.score < 0 ? "cloud-word negative" : "cloud-word";
      const size = sizeOf(t);
      return `<a class="${cls}" style="--sure: ${certainty(t.up, t.down)}; view-transition-name: tag-${safeVtId(t.id)}; --i: ${i}; --k: ${k}; --size: ${size}px" href="#row-${safeVtId(t.id)}"${t.id === votedId ? " data-voted" : ""} title="賛成 ${t.up}・反対 ${t.down}・合計 ${t.up + t.down}">${escapeHtml(t.tag_text)}<small>${t.up + t.down} 票${t.down > 0 ? `（反対 ${t.down}）` : ""}</small></a>`;
    })
    .join("\n");
  return `${activeHtml}${ghostHtml}`;
}

/** voteButtons があれば票数の代わりに賛成・反対ボタン（Q-014、write-forms.ts）を置く。 */
function renderTagList(
  tags: ViewTag[],
  voteButtons: ((tag: ViewTag) => string) | null = null,
  votedId: string | null = null,
): string {
  // 行の下の細い線の長さ --share は、雲の語の大きさと同じく「その他」を除いた最大の票数との比。
  const others = tags.filter((t) => t.tag_text !== OTHER_TAG);
  const max = Math.max(1, ...(others.length > 0 ? others : tags).map((t) => t.up + t.down));
  return tags
    .map(
      (t, i) => `<article class="tag-row" id="row-${safeVtId(t.id)}" style="--share: ${Math.min(1, Math.round(((t.up + t.down) / max) * 1000) / 1000)}; --i: ${i}"${t.tag_text === OTHER_TAG ? ' data-tone="other"' : t.score < 0 ? ' data-tone="neg"' : ""}${t.id === votedId ? " data-voted" : ""}><div><h3>${escapeHtml(t.tag_text)}</h3>${t.down > 0 ? `<p>${voteCountLabel(t)}</p>` : ""}</div>
${voteButtons ? voteButtons(t) : `<div class="vote-counts"><span class="vote-up">賛成 ${t.up}</span><span class="vote-down">反対 ${t.down}</span></div>`}</article>`,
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
  /** <title> の名前の後ろに足す語（漫画の話のページは「 感想」。検索語が「作品名＋話数」なので。M3）。 */
  titleSuffix?: string;
  /** 説明文の後ろに足す文（同上）。 */
  summarySuffix?: string;
  css?: string;
  /** 票を入れた直後のタグの id（?voted=）。雲の語と票の行を 1 度だけ光らせる。 */
  votedId?: string;
  /** ファクトの下に置く物（漫画の話のページは単行本の PR の帯）。PC では左の列。 */
  side?: string;
  /** 感想とファクトの下に置く、ほかのページへのおすすめ（Q-024。src/related.ts）。 */
  related?: string;
  /** ナビで今の場所として示す項目（漫画の話のページは "manga"）。 */
  nav?: NavKey;
  /** 大見出しを分ける（漫画の話のページ）。kicker は作品名のリンク、title は話名、links は話名の下のリンク。 */
  heading?: { kicker: string; kickerHref: string; title: string; links?: { href: string; label: string; external?: boolean }[] };
  /** 表のファクトの前に置く、ページの情報から作ったファクト（漫画の話の題・作者・公開媒体・公開日）。 */
  facts?: FactRow[];
  /** 表のファクトのうち、facts と中身が重なるので出さない物。 */
  hideFact?: (fact: FactRow) => boolean;
  /** 「感想」の見出しの横、票の数に添える一言（HTML・呼ぶ側でエスケープ済み。漫画の話は manga-lead.ts の renderImportNote）。 */
  countNote?: string;
  /** 0 票のタグのボタン群（first-view.ts）。無ければ 0 票のタグも行で出す。 */
  zeroTags?: (tags: ViewTag[]) => string;
}

/**
 * pageUrl は canonical に使う（視界の値を付けない）。path は視界ボタンのリンク先。
 * allTags は視界ボタンが押されている時の全体のタグ（輪郭を薄く重ねる用）。未押しなら null で、tags が全体。
 * 組み（2026-12-14 ミニマル案）: PC は左に題・ファクト・PR、右に感想。スマホは 題 → 感想 → ファクト → PR の 1 列。
 * 説明文は置かず、箱でなく見出しの下の線で区切る。レンズと詳しい図は、レンズを押していない時は畳む。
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
  const stageTone = lensTone(view);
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
  // ② 漫画の話のページは作品名を小さいリンクに、大見出しを話名だけに（2026-12-13 点検）。<title> と og は今のまま全部の名前。
  const links = (extra.heading?.links ?? [])
    .map((l) => `<a href="${escapeHtml(l.href)}"${l.external ? ' rel="noopener" target="_blank"' : ""}>${escapeHtml(l.label)}</a>`)
    .join("");
  const heading = extra.heading
    ? `<a class="entity-kicker" href="${escapeHtml(extra.heading.kickerHref)}">${escapeHtml(extra.heading.kicker)}</a><h1>${escapeHtml(extra.heading.title)}</h1>${links ? `<p class="entity-links">${links}</p>` : ""}`
    : `<h1>${title}</h1><p class="entity-summary">${summary}</p>`;
  // レンズと詳しい図は、レンズを押していない時は畳む。押して来た時（視界の値つき）は開いたまま。
  const openAttr = isDefault ? "" : " open";
  const lensControls = `<details class="lens-fold"${openAttr}><summary>レンズ</summary>
${renderViewButtons(view, path)}
</details>`;
  const analysisBlock = `<details class="analysis-fold"${openAttr}><summary>詳しい図</summary>
<p class="cloud-legend">雲の語の大きさは票の総数（賛成 + 反対）、色は賛成寄りか反対寄りか、色の濃さは偏りの確かさです。票が割れているタグは大きく灰色に出ます。</p>
${analysisDeck}
${renderViewDiff(diff, shouldStandardizeDiff(view))}
</details>`;
  const totalVotes = (allTags ?? tags).reduce((sum, t) => sum + t.up + t.down, 0);
  const countLine =
    totalVotes === 0
      ? "まだ票がありません"
      : `${totalVotes.toLocaleString("en-US")} 票${extra.countNote ? `・${extra.countNote}` : ""}`;
  // ③ 票のあるタグだけ行で出し、0 票のタグはボタン群にまとめる（視界で数えた票で分ける）。
  const { voted, zero } = splitByVotes(otherLast(tags));
  const votedId = extra.votedId ?? null;
  const tagRows = extra.zeroTags
    ? `${renderTagList(voted, voteButtons, votedId)}${extra.zeroTags(zero)}`
    : renderTagList(tags, voteButtons, votedId);
  const shownFacts = [...(extra.facts ?? []), ...(extra.hideFact ? facts.filter((f) => !extra.hideFact!(f)) : facts)];
  const wrappedFactForm =
    factForm === ""
      ? ""
      : `<details class="fact-form-wrap"${factForm.includes('class="form-error"') ? " open" : ""}>
<summary>＋ ファクトを追加</summary>
${factForm}
</details>`;
  const wrappedTagForm =
    tagForm === ""
      ? ""
      : `<details class="tag-form-wrap"${tagForm.includes('class="form-error"') ? " open" : ""}>
<summary>＋ タグを足す</summary>
${tagForm}
</details>`;
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}${extra.titleSuffix ?? ""} | メタグモ</title>
<meta name="description" content="${summary}${extra.summarySuffix ?? ""}">
<link rel="canonical" href="${url}">
${extra.noindex ? `<meta name="robots" content="noindex">` : ""}
<meta property="og:type" content="article">
<meta property="og:site_name" content="メタグモ">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${summary}">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary">
${FEED_LINK}
<style>${PAGE_CSS}${FORM_CSS}${SITE_CSS}${RELATED_CSS}${FIRST_VIEW_CSS}${extra.css ?? ""}${LAYOUT_CSS}</style>
${SAME_PAGE_SCRIPT}
</head>
<body>
<main class="app-shell">
${siteHeader(extra.nav ?? null)}
${statusNote ? `<div class="entity-notes">${statusNote}</div>` : ""}<div class="entity-layout" id="top">
<div class="entity-side">
<header class="entity-head">
${heading}
</header>
<section class="facts-panel kind-fact" aria-label="ファクト">
<div class="panel-head"><h2>ファクト</h2></div>
<div class="facts-list is-fold">
${renderFacts(shownFacts, factReportButton)}
</div>
${wrappedFactForm}
</section>
${extra.side ?? ""}
</div>
<section id="tag-experience" class="tag-experience kind-impression" aria-label="感想">
<div class="panel-head"><h2>感想</h2><div class="panel-count">${countLine}</div></div>
${lensControls}
<div class="lens-stage ${stageTone}" data-lens="${isDefault ? "default" : "active"}">
${isDefault ? "" : renderActiveLensBar(view, path, tags.length, totalTagCount)}
<div class="cloud" aria-label="タグワードクラウド">
${renderCloud(tags, allTags, votedId)}
</div>
</div>
<div class="tag-list">
${voteNote}${tagRows}
</div>
${wrappedTagForm}
${analysisBlock}
</section>
</div>
${extra.related ?? ""}${SITE_FOOTER}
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
  const tagForm = renderTagForm(
    id,
    env.TURNSTILE_SITE_KEY,
    isFact ? null : notice,
    manga ? "例: 伏線回収、作画が神" : undefined,
  );
  const factForm = renderFactForm(id, env.TURNSTILE_SITE_KEY, isFact ? notice : null);
  const query = viewQuery(parsed.view);
  const voteButtons = (tag: ViewTag) =>
    `<div class="tag-actions">${renderVoteButtons(id, tag, query)}${renderReportButton(id, "tag", tag.id, tag.tag_text)}</div>`;
  const factReportButton = (fact: FactRow) => renderReportButton(id, "fact", fact.id, fact.content.slice(0, 40));
  const reported = new URL(request.url).searchParams.get("reported") === "1" && notice === null ? REPORT_DONE_NOTE : "";
  // Q-025: 票の直後（?voted=<タグ id>）は「X で共有」を 1 行出す。隠れたタグ・別ページのタグなら出さない。
  const votedId = new URL(request.url).searchParams.get(VOTED_PARAM);
  const votedTag = votedId !== null && notice === null ? (allTags ?? tags).find((t) => t.id === votedId) : undefined;
  const shareNote = votedTag ? renderShareNote(entity.title, votedTag.tag_text, pageUrl) : "";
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
      voteButtons, renderVoteCheck(env.TURNSTILE_SITE_KEY), factForm, factReportButton, reported + shareNote,
      momentumFor(voteTimes, tags, allTags, parsed.view, now),
      { ...manga?.extra, related, votedId: votedTag?.id, zeroTags: (zero) => renderZeroTags(id, zero, query, (tag) => renderReportButton(id, "tag", tag.id, tag.tag_text)) },
    ),
    status,
  );
}

/** 漫画の話のページなら、正の URL と見出し・ファクト・PR。本家の感想の票が入るまでは検索に載せない。 */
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
      titleSuffix: " 感想",
      summarySuffix: "読んだ人の感想をタグの票で見られます。",
      side: renderBuySide(work.title, env),
      nav: "manga",
      heading: {
        kicker: work.title,
        kickerHref: workPath(work.id),
        title: episode.title,
        links: [
          { href: episode.episode_url, label: `${sourceName}で読む ↗`, external: true },
          { href: workPath(work.id), label: "話の一覧" },
        ],
      },
      facts: episodeFacts(work, episode, sourceName),
      // 取り込みの時に入れた公式のファクト（「<媒体>で<日>に公開された。」）は、公開媒体・公開日と重なる。
      hideFact: (f) => f.source_type === "公式" && f.source_url === episode.episode_url && f.content.endsWith("に公開された。"),
      countNote: renderImportNote(episode, imports, sourceName),
    },
  };
}

/** 漫画の話のファクト: 話の題・作者・公開媒体・公開日（2026-12-14 Kira「ファクトにまとめたい」）。出典は公式の話のページ。 */
export function episodeFacts(work: MangaWork, episode: MangaEpisode, sourceName: string): FactRow[] {
  const fact = (key: string, label: string, content: string): FactRow => ({
    id: `derived-${key}`,
    label,
    content,
    source_url: episode.episode_url,
    source_type: sourceName,
    created_at: episode.published_at,
    derived: true,
  });
  return [
    fact("title", "話の題", `${work.title} ${episode.title}`),
    ...(work.author ? [fact("author", "作者", work.author)] : []),
    fact("source", "公開媒体", sourceName),
    fact("date", "公開日", jstDate(episode.published_at)),
  ];
}
