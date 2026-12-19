// ページの票の欄の部品と組み（2026-12-13 デザイン点検、2026-12-14 ミニマル案）。
// ③ 票の欄は、票のあるタグだけを行で出し、0 票のタグは 1 行のボタン群にまとめる。
// 「その他」は数は残す（D-028）が、雲と行では最後に灰色で出す。
// 12-14: 題の横の「この話の感想」の横棒は、感想の欄を右の列の一番上に置いたので外した。

import { escapeHtml } from "./escape";
import type { ViewTag } from "./views";

/** 「その他」のタグ（漫画の固定の語彙。manga.ts の TAG_VOCAB）。横棒では最後に回す。 */
export const OTHER_TAG = "その他";

/** 「その他」を最後へ回す（ほかの並びは変えない）。雲と票の行に使う（2026-12-13 点検 ⑦）。 */
export function otherLast<T extends { tag_text: string }>(tags: T[]): T[] {
  return [...tags.filter((t) => t.tag_text !== OTHER_TAG), ...tags.filter((t) => t.tag_text === OTHER_TAG)];
}

/** 雲の「その他」の語の大きさの上限（px）。数は残し、目立つ場所は譲る。 */
export const OTHER_MAX_SIZE = 20;

const total = (t: Pick<ViewTag, "up" | "down">) => t.up + t.down;

/** タグの行の票数の表記（行に出すのは反対が 1 票でもある時だけ。page.ts の renderTagList）。 */
export function voteCountLabel(t: Pick<ViewTag, "up" | "down">): string {
  const n = total(t);
  return t.down > 0 ? `${n} 票（賛成 ${t.up}・反対 ${t.down}）` : `${n} 票`;
}

/** 票のあるタグ・無いタグに分ける（視界で数えた票）。 */
export function splitByVotes(tags: ViewTag[]): { voted: ViewTag[]; zero: ViewTag[] } {
  return { voted: tags.filter((t) => total(t) > 0), zero: tags.filter((t) => total(t) === 0) };
}

/**
 * 0 票のタグのボタン群。押すと賛成 1 票（タグのフォームを form 属性で送り、Turnstile を借りる。write-forms.ts の票のボタンと同じ形）。
 * 通報はボタン群の下の <details> に畳む（0 票でも、荒らしのタグを通報できるように）。
 */
export function renderZeroTags(
  entityId: string,
  tags: ViewTag[],
  query: string,
  reportButton: ((tag: ViewTag) => string) | null,
): string {
  if (tags.length === 0) return "";
  const chips = tags
    .map((t) => {
      const action = escapeHtml(`/p/${encodeURIComponent(entityId)}/tags/${encodeURIComponent(t.id)}/vote${query}`);
      const name = escapeHtml(t.tag_text);
      return `<button type="submit" form="tag-form" formaction="${action}" formnovalidate name="vote_type" value="up" aria-label="「${name}」に賛成（いま 0 票）">${name}</button>`;
    })
    .join("");
  const reports =
    reportButton === null
      ? ""
      : `<details class="zero-reports"><summary>通報</summary><ul>${tags
          .map((t) => `<li><span>${escapeHtml(t.tag_text)}</span>${reportButton(t)}</li>`)
          .join("")}</ul></details>`;
  return `<div class="zero-tags" aria-label="票のないタグ">
<div class="zero-chips">${chips}</div>
${reports}
</div>`;
}

export const FIRST_VIEW_CSS = `
.entity-hero { align-items: start; }
.entity-kicker {
  display: inline-block;
  margin: 0 0 10px;
  color: var(--muted);
  font-size: 14px;
  font-weight: 700;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.entity-kicker:hover { color: var(--ink); }
.zero-tags { padding: 16px 22px; border-bottom: 1px solid var(--line); display: grid; gap: 10px; }
.zero-tags > p { margin: 0; color: var(--muted); font-size: 13px; font-weight: 800; }
.zero-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.zero-chips button {
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid var(--line);
  border-radius: 22px;
  background: var(--surface-2);
  color: var(--ink);
  font-size: 14px;
  font-weight: 700;
}
.zero-chips button:hover { border-color: var(--green); color: var(--green); }
.zero-reports summary { color: var(--muted); font-size: 12.5px; cursor: pointer; }
.zero-reports ul { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 6px; }
.zero-reports li { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.cloud-word.is-other { color: var(--muted); }
.lens-fold, .analysis-fold { border-top: 1px solid var(--line); }
.lens-fold > summary, .analysis-fold > summary {
  display: flex;
  align-items: center;
  min-height: 48px;
  padding: 0 22px;
  font-weight: 800;
  cursor: pointer;
}
`;

/**
 * ページ（/p/:id と漫画の話）の組み（2026-12-14 ミニマル案、Kira「言い訳的な説明は省き、変なすき間を空けない」）。
 * 箱・影をやめ、見出しの下の線（ファクトは墨、感想は朱）と行の間の細い線で区切る。
 * PC（981px〜）は左に題・ファクト・PR、右に感想。スマホは .entity-side を解いて 題 → 感想 → ファクト → PR の順に並べる。
 * page-css.ts の後に読み込み、.entity-layout の中だけを上書きする（トップや作品のページの箱はそのまま）。
 */
export const LAYOUT_CSS = `
.entity-notes { max-width: 1240px; margin: 0 auto; padding: 16px clamp(18px, 4vw, 64px) 0; }
.entity-layout {
  display: flex;
  flex-direction: column;
  gap: 32px;
  max-width: 1240px;
  margin: 0 auto;
  padding: 68px clamp(18px, 4vw, 64px) 56px;
}
.entity-side { display: contents; }
.entity-head { order: 1; display: grid; gap: 8px; }
.entity-layout .tag-experience { order: 2; }
.entity-layout .facts-panel { order: 3; }
.entity-layout .buy-side { order: 4; }
.entity-head .entity-kicker { margin: 0; }
.entity-head h1 { margin: 0; font-family: var(--serif); font-size: clamp(28px, 3.4vw, 40px); line-height: 1.25; letter-spacing: 0; overflow-wrap: anywhere; text-wrap: balance; }
.entity-head .entity-summary { margin: 4px 0 0; color: var(--muted); font-size: 16px; line-height: 1.7; }
.entity-links { display: flex; flex-wrap: wrap; gap: 4px 20px; margin: 4px 0 0; font-size: 14px; font-weight: 800; }
.entity-links a { display: inline-flex; align-items: center; min-height: 36px; }
.entity-links a + a { color: var(--muted); }

.entity-layout .facts-panel,
.entity-layout .tag-experience {
  position: relative;
  padding: 0;
  overflow: visible;
  background: none;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}
.entity-layout .facts-panel { align-self: stretch; }
.panel-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; padding: 0 84px 10px 0; border-bottom: 2px solid var(--ink); }
.tag-experience .panel-head { border-bottom-color: var(--shu); }
.panel-head h2 { margin: 0; font-family: var(--serif); font-size: 22px; line-height: 1.3; }
.panel-count { flex: 1 1 200px; color: var(--muted); font-size: 13px; font-weight: 700; }
.count-about { display: inline; }
.count-about > summary { display: inline; cursor: pointer; text-decoration: underline dotted; text-underline-offset: 3px; }
.count-about[open] > summary { color: var(--ink); }
.count-about .manga-source { margin: 8px 0 0; padding-left: 10px; border-left: 2px solid var(--line); font-size: 12.5px; font-weight: 400; line-height: 1.7; overflow-wrap: anywhere; }

.entity-layout .facts-list.is-fold { gap: 0; margin: 0; }
.entity-layout details.fact-item { border: 0; border-bottom: 1px solid var(--line); border-radius: 0; background: none; }
.entity-layout details.fact-item > summary { min-height: 44px; padding: 0; border-radius: 0; }
.entity-layout details.fact-item > summary:hover { background: none; color: var(--shu); }
.entity-layout details.fact-item[open] { background: none; border-color: var(--line); }
.entity-layout .fact-label { font-size: 15px; font-weight: 700; }
.entity-layout .fact-body { padding: 0 0 12px; }
.entity-layout .fact-body > p:first-child { margin: 0 0 4px; font-size: 15px; line-height: 1.7; }
.entity-layout .fact-body a { color: var(--muted); font-size: 12.5px; font-weight: 700; }
.entity-layout .fact-form-wrap { margin-top: 10px; padding-top: 0; border-top: 0; }

.entity-layout .fact-form-wrap > summary,
.tag-form-wrap > summary {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 0 12px;
  border: 1px dashed var(--line);
  border-radius: 18px;
  background: none;
  color: var(--muted);
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  list-style: none;
}
.tag-form-wrap > summary::-webkit-details-marker { display: none; }
.entity-layout .fact-form-wrap > summary:hover,
.tag-form-wrap > summary:hover { background: none; border-color: var(--ink); color: var(--ink); }
.tag-form-wrap { margin-top: 12px; }
.entity-layout .tag-form { padding: 12px 0 0; border-top: 0; }

/* レンズの開閉は感想の見出しの右端に置く（見出しの padding-right がその場所） */
.entity-layout .lens-fold { border-top: 0; }
.entity-layout .lens-fold > summary {
  position: absolute;
  top: 0;
  right: 0;
  gap: 5px;
  min-height: 30px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 700;
  list-style: none;
}
.entity-layout .lens-fold > summary::-webkit-details-marker { display: none; }
.entity-layout .lens-fold > summary::after { content: "▾"; font-size: 11px; line-height: 1; }
.entity-layout .lens-fold[open] > summary::after { content: "▴"; }
.entity-layout .lens-fold > summary:hover,
.entity-layout .lens-fold[open] > summary { border-color: var(--ink); color: var(--ink); }
.entity-layout .view-controls {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  padding: 0;
  background: none;
  border: 0;
}
.entity-layout .lens-fold[open] > .view-controls { margin-top: 12px; }
.entity-layout .lens-stage { border-bottom: 0; }
.entity-layout .lens-stage[data-lens="active"] { margin-top: 12px; }
.entity-layout .cloud {
  min-height: 0;
  justify-content: flex-start;
  align-items: baseline;
  gap: 8px 24px;
  padding: 28px 0 24px;
}
.entity-layout .cloud-word { font-size: clamp(18px, calc(var(--size) * 0.95), 52px); }
.entity-layout .lens-stage[data-lens="default"] .cloud { background: none; }
.entity-layout .lens-stage[data-lens="active"] .cloud { padding: 32px 20px 24px; }
.entity-layout .tag-list { border-top: 1px solid var(--line); }
.entity-layout .tag-row { gap: 10px; min-height: 52px; padding: 6px 0; }
.entity-layout .tag-row h3 { font-family: inherit; font-size: 16px; font-weight: 700; }
.entity-layout .vote-buttons button { min-height: 38px; padding: 0 12px; }
.entity-layout .vote-buttons button.is-zero { border-color: var(--line); color: var(--muted); }
.entity-layout .zero-tags { padding: 12px 0; }

/*
 * 雲が主役（2026-12-19 Kira「構成はミニマルなまま演出でメインを印象付けたい」）。
 * 箱や飾りは足さず、(1) 突出した語は見出しより大きく（倍率 --k は page.ts の cloudScale） (2) 開いた時に票の多い順に立ち上がる
 * (3) レンズと票で語が変形する (4) 票の行は下線の長さで同じ数を静かに繰り返す、の 4 つだけ。
 */
.entity-layout .cloud { gap: 10px 26px; padding: 30px 0 28px; }
.entity-layout .cloud > .cloud-word {
  font-size: clamp(18px, calc(var(--size) * var(--k, 0.95)), 96px);
  letter-spacing: -0.01em;
  text-decoration: none;
  view-transition-class: tagword;
}
.entity-layout a.cloud-word:focus-visible { outline: 2px solid var(--ink); outline-offset: 4px; border-radius: 4px; }
::view-transition-group(.tagword) { animation-duration: 560ms; }

@keyframes mg-rise {
  from { opacity: 0; transform: translateY(16px) scale(0.94); filter: blur(5px); }
  to { opacity: 1; transform: none; filter: none; }
}
@keyframes mg-pop {
  0% { transform: scale(1); }
  35% { transform: scale(1.16); }
  100% { transform: scale(1); }
}
@keyframes mg-grow { from { transform: scaleX(0); } }
@keyframes mg-flash { from { background-color: color-mix(in oklab, var(--green) 16%, transparent); } }

.entity-layout .cloud > a.cloud-word {
  transform-origin: left bottom;
  animation: mg-rise 640ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
  animation-delay: calc(var(--i, 0) * 60ms + 60ms);
}
html.mg-same .entity-layout .cloud > a.cloud-word { animation: none; }
.entity-layout .cloud > a.cloud-word[data-voted],
html.mg-same .entity-layout .cloud > a.cloud-word[data-voted] {
  animation: mg-pop 900ms cubic-bezier(0.22, 1, 0.36, 1) 420ms backwards;
}

.entity-layout .tag-row { position: relative; scroll-margin-block: 35vh; }
.entity-layout .tag-row::after {
  content: "";
  position: absolute;
  left: 0;
  bottom: -1px;
  width: calc(var(--share, 0) * 100%);
  min-width: 3px;
  height: 2px;
  background: var(--green);
  transform-origin: left;
  animation: mg-grow 900ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
  animation-delay: calc(var(--i, 0) * 50ms + 320ms);
}
.entity-layout .tag-row[data-tone="neg"]::after { background: var(--red); }
.entity-layout .tag-row[data-tone="other"]::after { background: color-mix(in oklab, var(--muted) 55%, transparent); }
html.mg-same .entity-layout .tag-row::after { animation: none; }
.entity-layout .tag-row[data-voted],
.entity-layout .tag-row:target { animation: mg-flash 1800ms ease-out; }

@media (prefers-reduced-motion: reduce) {
  .entity-layout .cloud > a.cloud-word,
  .entity-layout .tag-row,
  .entity-layout .tag-row::after { animation: none !important; }
}
.entity-layout .zero-chips button { min-height: 36px; padding: 0 12px; background: none; font-size: 13.5px; }
.entity-layout .analysis-fold { margin-top: 12px; border-top: 1px solid var(--line); }
.cloud-legend { margin: 0 0 12px; color: var(--muted); font-size: 13px; line-height: 1.7; }
.entity-layout .analysis-fold > summary {
  gap: 6px;
  min-height: 44px;
  padding: 0;
  color: var(--muted);
  font-size: 13px;
  font-weight: 700;
  list-style: none;
}
.entity-layout .analysis-fold > summary::-webkit-details-marker { display: none; }
.entity-layout .analysis-fold > summary::after { content: "▾"; font-size: 11px; line-height: 1; }
.entity-layout .analysis-fold[open] > summary::after { content: "▴"; }
.entity-layout .analysis-fold > summary:hover,
.entity-layout .analysis-fold[open] > summary { color: var(--ink); }
.entity-layout .analysis-deck { background: none; }

.entity-layout ~ .related {
  max-width: 1240px;
  padding: 0 clamp(18px, 4vw, 64px);
}
.entity-layout ~ .related .related-block {
  padding: 16px 0 0;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  background: none;
}
.entity-layout ~ .site-footer {
  max-width: 1240px;
  padding-inline: clamp(18px, 4vw, 64px);
}

.buy-side { display: grid; justify-items: start; gap: 6px; }
.buy-side .manga-pr { margin: 0 0 2px; padding: 0 6px; border: 1px solid var(--muted); border-radius: 4px; color: var(--muted); font-size: 11px; font-weight: 800; }
.buy-side a { display: inline-flex; align-items: center; min-height: 32px; font-size: 14px; font-weight: 800; }

@media (min-width: 900px) {
  .entity-layout { padding-top: 44px; }
}
@media (min-width: 981px) {
  .entity-layout {
    display: grid;
    grid-template-columns: 340px minmax(0, 1fr);
    gap: 0 56px;
    align-items: start;
  }
  .entity-side { position: sticky; top: 24px; display: flex; flex-direction: column; gap: 32px; grid-column: 1; grid-row: 1; }
  .entity-layout .tag-experience { grid-column: 2; grid-row: 1; }
}
@media (max-width: 640px) {
  .entity-layout .panel-count { flex-basis: 100%; }
  .entity-layout .view-controls { grid-template-columns: 1fr; }
  .entity-layout .tag-row { grid-template-columns: minmax(0, 1fr) auto; }
  .entity-layout .cloud { gap: 8px 18px; }
  .entity-layout .cloud-word { width: auto; }
  .entity-layout .cloud > .cloud-word { font-size: clamp(18px, calc(var(--size) * var(--k, 0.95) * 0.76), 68px); }
  .entity-layout .vote-buttons { width: auto; }
  .entity-layout .vote-buttons button { flex: none; }
}
@media (pointer: coarse), (max-width: 640px) {
  .entity-layout .entity-links a,
  .entity-layout .lens-fold > summary,
  .entity-layout .vote-buttons button,
  .entity-layout .zero-chips button,
  .entity-layout .fact-form-wrap > summary,
  .entity-layout .tag-form-wrap > summary { min-height: 44px; }
}
`;
