// 感想の票の行を、そのまま図にする（2026-12-20 Kira が samples-v2 から選択。ワードクラウドの置き換え）。
// 文字の大きさは票数で変えない（長いタグが 1 位でも折り返すだけで崩れない）。軽重は行の地の帯で見せる:
//   帯の長さ = 票の総数 ÷ max(20, いちばん多いタグ)、帯の中の緑と赤 = 賛成と反対の割合。
// 並びは今のレンズで多い順で、「その他」は最後。先頭の行だけ少し強く、突出した時だけ大きくして「全体の何 %」を出す。

import { escapeHtml } from "./escape";
import { OTHER_TAG, otherLast } from "./first-view";
import type { ViewTag } from "./views";

type Votes = Pick<ViewTag, "up" | "down">;
type NamedVotes = Votes & { tag_text: string };

const total = (t: Votes) => t.up + t.down;
const isOther = (t: { tag_text: string }) => t.tag_text === OTHER_TAG;
const sumVotes = (tags: Votes[]) => tags.reduce((sum, t) => sum + total(t), 0);

/** 帯の分母の下限（票）。票の少ないレンズ（「本家を除く」の 3 票など）で帯が満幅にならないように。 */
export const BAR_FLOOR = 20;

/** 票の総数の多い順。同数は元の順のまま、「その他」は最後。 */
export function orderByVotes<T extends NamedVotes>(tags: T[]): T[] {
  return otherLast([...tags].sort((a, b) => total(b) - total(a)));
}

/** 帯の分母。「その他」を除いた最大の票数で、下限は BAR_FLOOR。 */
export function barMax(tags: NamedVotes[]): number {
  return Math.max(BAR_FLOOR, ...tags.filter((t) => !isOther(t)).map(total));
}

/**
 * 先頭のタグを主役として大きく出すか（演出を出すかどうかの線で、統計の主張ではない）。全部を満たす時だけ:
 * 20 票以上・全体の 40% 以上・賛成が多い向きに確か（(賛成 − 反対) ÷ √票数 が 3 以上）・2 位の 1.5 倍以上。
 * 反対が圧倒的なタグや割れたタグが、ページの代表の感想に見えないようにする。
 */
export function isDominant(tags: NamedVotes[]): boolean {
  const [top, second] = orderByVotes(tags).filter((t) => !isOther(t));
  if (!top) return false;
  const n = total(top);
  return (
    n >= 20 &&
    n >= 0.4 * sumVotes(tags) &&
    (top.up - top.down) / Math.sqrt(n) >= 3 &&
    n >= 1.5 * (second ? total(second) : 0)
  );
}

/** 主役の文字の大きさ（px）。票数でなく字数で決め、長いタグは小さく折り返す。 */
export function heroFontSize(text: string): number {
  const chars = Array.from(text).length;
  return chars <= 4 ? 72 : chars <= 8 ? 56 : chars <= 14 ? 40 : 30;
}

const safeId = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, "");

export interface TagRowOptions {
  /** 行の右に置く賛成・反対・通報のボタン。無ければ票の数だけを出す。 */
  actions?: ((tag: ViewTag) => string) | null;
  /** 票を入れた直後のタグの id（?voted=）。その行を 1 度光らせる。 */
  votedId?: string | null;
  /** 全体では票があるのに、今のレンズでは数えないタグ。票は全体の数。行の最後に薄く残す。 */
  sunk?: ViewTag[];
  /**
   * 沈んだタグが、レンズの中では 0 票と言えるか（期間・本家のレンズ）。言えるなら 0 票の投票ボタンを置く。
   * 合意・論争のレンズは票があっても外れるので、0 とは書かずに全体の票数だけを出す。
   */
  sunkIsZero?: boolean;
  /** 帯の長さ・割合・主役を決める全部のタグ（省くと tags）。一部だけを並べる時に、残りを数え落とさないため。 */
  scale?: ViewTag[];
  /** 先頭の行を強くしない（折りたたみの中）。 */
  plain?: boolean;
}

/** 票の行。tags は今のレンズで数えた票（0 票を含んでよい）。 */
export function renderTagRows(tags: ViewTag[], options: TagRowOptions = {}): string {
  const { actions = null, votedId = null, sunk = [], sunkIsZero = false, scale = tags, plain = false } = options;
  const rows = orderByVotes(tags);
  const max = barMax(scale);
  const all = sumVotes(scale);
  const hero = isDominant(scale) && orderByVotes(scale)[0]?.id === rows[0]?.id;
  const right = (t: ViewTag) =>
    actions
      ? actions(t)
      : `<div class="vote-counts"><span class="vote-up">賛成 ${t.up}</span><span class="vote-down">反対 ${t.down}</span></div>`;

  const row = (t: ViewTag, i: number, cls: string[], style: string, inner: string) => {
    const id = safeId(t.id);
    return `<article class="${["tag-row", ...cls].join(" ")}" id="row-${id}" style="view-transition-name: tag-${id}; --i: ${i}${style}"${t.id === votedId ? " data-voted" : ""}>${inner}</article>`;
  };

  const shown = rows.map((t, i) => {
    const n = total(t);
    const lead = !plain && i === 0 && n > 0 && !isOther(t);
    const isHero = lead && hero;
    const cls = [
      isOther(t) ? "is-other" : t.down > t.up ? "is-neg" : "",
      lead ? "is-lead" : "",
      isHero ? "is-hero" : "",
    ].filter(Boolean);
    const width = Math.min(1, Math.round((n / max) * 1000) / 1000);
    const fill =
      n === 0
        ? ""
        : `<span class="row-fill" aria-hidden="true" style="view-transition-name: bar-${safeId(t.id)}"><i class="u"></i><i class="d"></i></span>`;
    const share = isHero
      ? `<p class="row-share"><b>${Math.round((n / all) * 100)}%</b>全 ${all.toLocaleString("en-US")} 票のうち ${n.toLocaleString("en-US")} 票</p>`
      : "";
    return row(
      t,
      i,
      cls,
      `; --w: ${width}; --up: ${t.up}; --down: ${t.down}${isHero ? `; --fs: ${heroFontSize(t.tag_text)}px` : ""}`,
      `${fill}<h3>${escapeHtml(t.tag_text)}</h3>${share}${right(t)}`,
    );
  });

  const faded = orderByVotes(sunk).map((t, i) =>
    row(
      t,
      rows.length + i,
      ["is-sunk"],
      "",
      `<h3>${escapeHtml(t.tag_text)}</h3>${
        sunkIsZero
          ? right({ ...t, up: 0, down: 0, score: 0 })
          : `<p class="row-sunk">この視界では外れる・全体 ${total(t).toLocaleString("en-US")} 票</p>`
      }`,
    ),
  );
  return [...shown, ...faded].join("\n");
}

/** page-css.ts と first-view.ts の後に読む。 */
export const TAG_ROWS_CSS = `
.entity-layout .tag-list { border-top: 0; }
.entity-layout .tag-row {
  --row-green: color-mix(in oklab, var(--green) 24%, var(--bg));
  --row-red: color-mix(in oklab, var(--red) 30%, var(--bg));
  --row-edge: color-mix(in oklab, var(--green) 50%, var(--bg));
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  min-height: 52px;
  padding: 8px 0 8px 10px;
  scroll-margin-block: 35vh;
  view-transition-class: tagrow;
}
.entity-layout .tag-row.is-neg { --row-edge: color-mix(in oklab, var(--red) 50%, var(--bg)); }
.entity-layout .tag-row.is-other {
  --row-green: color-mix(in oklab, var(--muted) 18%, var(--bg));
  --row-red: color-mix(in oklab, var(--muted) 30%, var(--bg));
  --row-edge: color-mix(in oklab, var(--muted) 60%, var(--bg));
}
.row-fill {
  position: absolute;
  inset: 4px auto 4px 0;
  display: flex;
  width: calc(var(--w) * 100%);
  min-width: 3px;
  overflow: hidden;
  border-right: 3px solid var(--row-edge);
  border-radius: 0 3px 3px 0;
  view-transition-class: tagbar;
}
.row-fill i { height: 100%; }
.row-fill .u { flex: var(--up) 0 0; background: var(--row-green); }
.row-fill .d { flex: var(--down) 0 0; background: var(--row-red); }
.entity-layout .tag-row > :not(.row-fill) { position: relative; }
/* 短いタグは 1 行、長いタグは自分の幅で折り返してボタンを次の行へ送る */
.entity-layout .tag-row h3 { flex: 1 1 auto; min-width: 0; max-width: 100%; font-family: inherit; font-size: 16px; font-weight: 800; line-height: 1.45; overflow-wrap: anywhere; }
.entity-layout .tag-row > .tag-actions,
.entity-layout .tag-row > .vote-counts { flex: none; flex-wrap: nowrap; margin-left: auto; }
.entity-layout .tag-row.is-other h3 { color: var(--muted); }

.entity-layout .tag-row.is-lead { min-height: 68px; padding-block: 14px; }
.entity-layout .tag-row.is-lead h3 { font-size: 23px; font-weight: 900; line-height: 1.3; letter-spacing: -0.005em; }
.entity-layout .tag-row.is-hero { --row-green: color-mix(in oklab, var(--green) 16%, var(--bg)); padding-block: 18px 16px; }
.entity-layout .tag-row.is-hero h3 { flex-basis: 100%; color: var(--green); font-size: var(--fs); line-height: 1.16; letter-spacing: -0.01em; text-wrap: balance; }
.entity-layout .tag-row .row-share { flex: 1 1 auto; margin: 0; color: var(--muted); font-size: 12.5px; font-weight: 400; }
.row-share b { margin-right: 8px; color: var(--ink); font-family: var(--serif); font-size: 26px; line-height: 1; font-variant-numeric: tabular-nums; }

.entity-layout .tag-row.is-sunk h3 { color: var(--muted); font-weight: 700; opacity: 0.6; }
.entity-layout .tag-row.is-sunk .tag-actions { opacity: 0.6; }
.entity-layout .tag-row.is-sunk .tag-actions:is(:hover, :focus-within) { opacity: 1; }
.entity-layout .tag-row .row-sunk { margin: 0 0 0 auto; color: var(--muted); font-size: 12.5px; font-weight: 400; }
.entity-layout .tag-list > .empty-state { margin: 12px 0; }

/*
 * 動き: 開いた時に帯が左から伸びる。同じページの中の移動（レンズ・票の後。html.mg-same は page.ts の SAME_PAGE_SCRIPT）では
 * 伸ばし直さず、view transition で行が入れ替わり、帯が伸び縮みする。票を入れた行は 1 度光る。
 */
@keyframes mg-grow { from { width: 0; } }
@keyframes mg-flash { from { background-color: color-mix(in oklab, var(--green) 20%, transparent); } }
.row-fill { animation: mg-grow 900ms cubic-bezier(0.22, 1, 0.36, 1) backwards; animation-delay: calc(var(--i, 0) * 55ms + 120ms); }
html.mg-same .row-fill { animation: none; }
.entity-layout .tag-row[data-voted],
.entity-layout .tag-row:target { animation: mg-flash 1800ms ease-out; }
::view-transition-group(.tagrow) { animation-duration: 560ms; z-index: 1; }
::view-transition-group(.tagbar) { animation-duration: 560ms; }
::view-transition-old(.tagbar),
::view-transition-new(.tagbar) { height: 100%; }
@media (prefers-reduced-motion: reduce) {
  .row-fill,
  .entity-layout .tag-row { animation: none !important; }
}
@media (max-width: 640px) {
  .entity-layout .tag-row.is-lead h3 { font-size: 20px; }
  .entity-layout .tag-row.is-hero h3 { font-size: calc(var(--fs) * 0.74); }
}
@media (forced-colors: active) {
  .row-fill { border-right-color: Highlight; }
}
`;
