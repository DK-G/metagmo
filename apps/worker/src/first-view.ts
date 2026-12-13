// ページの一画面目（2026-12-13 デザイン点検の ①〜③）。
// ① 題のすぐ下に「この話の感想」（票の多い順の横棒）を出し、票の欄へ飛べるようにする。
// ② 漫画の話のページは、作品名を小さいリンクにして、大見出しを話名だけにする（見出しの中身は page.ts の PageExtra.heading）。
// ③ 票の欄は、票のあるタグだけを行で出し、0 票のタグは 1 行のボタン群にまとめる。表記は「17 票」。
// 「その他」は数は残す（D-028）が、横棒では最後に灰色で出す。
// ④（12-13 の 2 本目）: 票が本家の感想だけのページでは、レンズと詳しい図を <details> に畳む（page.ts の foldLenses）。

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

/** 横棒に出すタグの数（「その他」は別に最後へ 1 本）。 */
export const SUMMARY_LIMIT = 4;

const total = (t: Pick<ViewTag, "up" | "down">) => t.up + t.down;

/** タグの行の票数の表記。反対が 1 票でもあれば内訳を添える。 */
export function voteCountLabel(t: Pick<ViewTag, "up" | "down">): string {
  const n = total(t);
  return t.down > 0 ? `${n} 票（賛成 ${t.up}・反対 ${t.down}）` : `${n} 票`;
}

/** 票の多い順。「その他」は数にかかわらず最後。同数は元の並び（作られた順）のまま。 */
export function summaryOrder(tags: ViewTag[]): ViewTag[] {
  const voted = tags.filter((t) => total(t) > 0);
  const main = voted.filter((t) => t.tag_text !== OTHER_TAG).sort((a, b) => total(b) - total(a));
  const other = voted.filter((t) => t.tag_text === OTHER_TAG);
  return [...main.slice(0, SUMMARY_LIMIT), ...other];
}

/**
 * 「この話の感想」の 1 枚。tags は視界を押していない時の全部のタグ（レンズで中身を変えない）。
 * 票が 0 なら、最初の 1 票へ案内する。note は数の出どころの 1 行（HTML 可・呼ぶ側でエスケープ済み）。
 */
export function renderVoteSummary(tags: ViewTag[], heading = "この話の感想", note = ""): string {
  const sum = tags.reduce((a, t) => a + total(t), 0);
  const cta = (label: string) => `<a class="summary-cta" href="#tag-experience">${label}</a>`;
  if (sum === 0) {
    return `<section class="vote-summary" aria-label="${escapeHtml(heading)}">
<div class="summary-head"><h2>${escapeHtml(heading)}</h2></div>
<p class="summary-empty">まだ票がありません。</p>
${cta("最初の 1 票を入れる ↓")}
</section>`;
  }
  const rows = summaryOrder(tags);
  const max = Math.max(1, ...rows.map(total));
  const bars = rows
    .map((t) => {
      const n = total(t);
      const width = Math.max(2, Math.round((n / max) * 100));
      const other = t.tag_text === OTHER_TAG ? " is-other" : "";
      return `<li class="summary-bar${other}"><span class="summary-name">${escapeHtml(t.tag_text)}</span><span class="summary-count">${n} 票${t.down > 0 ? `（反対 ${t.down}）` : ""}</span><span class="summary-track" aria-hidden="true"><span style="width: ${width}%"></span></span></li>`;
    })
    .join("\n");
  return `<section class="vote-summary" aria-label="${escapeHtml(heading)}">
<div class="summary-head"><h2>${escapeHtml(heading)}</h2><span>${sum.toLocaleString("en-US")} 票</span></div>
<ol class="summary-bars">
${bars}
</ol>
${note ? `<p class="summary-note">${note}</p>` : ""}
${cta("あなたの感想も 1 票入れる ↓")}
</section>`;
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
      : `<details class="zero-reports"><summary>このタグを通報する</summary><ul>${tags
          .map((t) => `<li><span>${escapeHtml(t.tag_text)}</span>${reportButton(t)}</li>`)
          .join("")}</ul></details>`;
  return `<div class="zero-tags" aria-label="票のないタグ">
<p>ほかのタグ（${tags.length}）— 押すと賛成 1 票</p>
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
.entity-hero p.entity-meta {
  margin: 14px 0 0;
  color: var(--muted);
  font-size: 14px;
}
.vote-summary {
  width: min(360px, 100%);
  box-sizing: border-box;
  padding: 18px 18px 16px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  display: grid;
  gap: 12px;
}
.summary-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.summary-head h2 { margin: 0; font-family: var(--serif); font-size: 19px; }
.summary-head span { color: var(--muted); font-size: 13px; font-weight: 700; }
.summary-bars { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.summary-bar { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; font-size: 15px; }
.summary-name { font-weight: 800; overflow-wrap: anywhere; }
.summary-count { color: var(--ink); font-variant-numeric: tabular-nums; }
.summary-track { grid-column: 1 / -1; height: 8px; border-radius: 4px; background: var(--surface-2); overflow: hidden; }
.summary-track span { display: block; height: 100%; border-radius: 4px; background: var(--green); }
.summary-bar.is-other .summary-name,
.summary-bar.is-other .summary-count { color: var(--muted); font-weight: 700; }
.summary-bar.is-other .summary-track span { background: color-mix(in oklab, var(--muted) 45%, var(--surface)); }
.entity-hero .vote-summary p.summary-note, .entity-hero .vote-summary p.summary-empty { margin: 0; color: var(--muted); font-size: 12.5px; line-height: 1.6; }
.entity-hero .vote-summary p.summary-empty { font-size: 14px; }
.summary-cta {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 46px;
  border-radius: 10px;
  background: var(--ink);
  color: var(--surface);
  font-weight: 800;
  text-decoration: none;
}
.summary-cta:hover { color: var(--surface); opacity: 0.9; }
.summary-cta:focus-visible { outline: 3px solid var(--shu); outline-offset: 2px; }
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
.lens-fold-note { margin: 0 22px 12px; color: var(--muted); font-size: 13px; line-height: 1.7; }
@media (max-width: 980px) {
  .vote-summary { width: 100%; }
}
`;
