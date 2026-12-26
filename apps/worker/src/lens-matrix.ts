// レンズを開いた所に出す、タグ × 条件の行列（ヒートマップ。2026-12-20 Kira が samples-v2 の ③ を選択）。
// 期間と「本家を除く」のボタンの置き換えで、列の見出しがそのままレンズの切り替えになる（JS なしのリンク）。
// 行の順番は全期間の多い順で固定（見比べる役。下の票の行は今のレンズの順に並び替わる）。
// 濃さ = その列の中でいちばん多いタグとの比。票の合計が 20 に満たない列は数字だけ。
// 票が 0 の列と、全期間と同じ数の列は出さず、差が出たら出る（2026-12-20 Kira）。今見ているレンズの列だけは残す。
// 比べる列が無くなったら（全期間だけになったら）表ごと出さない。
// 合意・論争は票の数え方でなくタグの絞り込みで、列にできないので、行列の下に今までのボタンで残す（view-buttons.ts）。

import { escapeHtml } from "./escape";
import { OTHER_TAG } from "./first-view";
import { BAR_FLOOR, orderByVotes } from "./tag-rows";
import { VIEW_ANCHOR, viewQuery } from "./view-buttons";
import type { LensCounts, LensKey, ViewState } from "./views";

const COLUMNS: readonly { key: LensKey; label: string; view: Pick<ViewState, "recent" | "nobot"> }[] = [
  { key: "all", label: "全期間", view: { recent: 0, nobot: 0 } },
  { key: "recent", label: "7日以内", view: { recent: 1, nobot: 0 } },
  { key: "older", label: "7日<wbr>より前", view: { recent: 2, nobot: 0 } },
  { key: "site", label: "本家を<wbr>除く", view: { recent: 0, nobot: 1 } },
];

/** 濃い地に白い字へ替える線（墨の字と白い字のコントラストが入れ替わる所）。 */
const DARK_FROM = 0.76;
const MAX_HEAT = 0.88;

/** 今のレンズに当たる列。期間と「本家を除く」を両方かけた時（URL の値でだけ作れる）は、当たる列が無い。 */
export function currentColumn(view: ViewState): LensKey | null {
  return COLUMNS.find((c) => c.view.recent === view.recent && c.view.nobot === view.nobot)?.key ?? null;
}

/** 合意・論争は保ったまま、期間と本家だけを切り替えるリンクの行列。票が 1 つも無いページと、比べる列が無いページでは空。 */
export function renderLensMatrix(
  counts: LensCounts[],
  view: ViewState,
  path: string,
  /** 名前を出さないタグ。列の合計と濃さには数えたまま、行だけ省く。 */
  hide: (tagText: string) => boolean = () => false,
): string {
  const votes = (t: LensCounts, key: LensKey) => t.counts[key].up + t.counts[key].down;
  const rows = orderByVotes(
    counts.filter((t) => votes(t, "all") > 0).map((t) => ({ ...t, up: t.counts.all.up, down: t.counts.all.down })),
  );
  if (rows.length === 0) return "";
  const now = currentColumn(view);
  const columns = COLUMNS.map((c) => {
    const sum = rows.reduce((n, t) => n + votes(t, c.key), 0);
    const max = Math.max(1, ...rows.filter((t) => t.tag_text !== OTHER_TAG).map((t) => votes(t, c.key)));
    return { ...c, sum, max, thin: sum < BAR_FLOOR, isNow: c.key === now };
  }).filter((c, _, [all]) => c.key === "all" || c.isNow || (c.sum > 0 && c.sum < all.sum));
  // 当たる列の無い URL（期間と本家を両方）で開いた時は、戻る先として全期間の列を残す。
  if (columns.length === 1 && columns[0].isNow) return "";
  const head = columns
    .map((c) => {
      const href = escapeHtml(path + viewQuery({ ...view, ...c.view }));
      return `<th scope="col"><a class="lens-col${c.isNow ? " is-now" : ""}" href="${href}${VIEW_ANCHOR}" data-lens-col="${c.key}"${c.isNow ? ' aria-current="true"' : ""}><span>${c.label}</span><small>${c.sum.toLocaleString("en-US")} 票</small></a></th>`;
    })
    .join("");
  const body = rows
    .filter((t) => !hide(t.tag_text))
    .map((t) => {
      const cells = columns
        .map((c) => {
          const n = votes(t, c.key);
          const { up, down } = t.counts[c.key];
          const other = t.tag_text === OTHER_TAG;
          const heat = n === 0 || c.thin ? 0 : other ? 0.1 : Math.round((n / c.max) * MAX_HEAT * 100) / 100;
          const cls = [
            n === 0 ? "is-zero" : "",
            heat > DARK_FROM ? "is-dark" : "",
            other ? "is-other" : down > up ? "is-neg" : "",
            c.isNow ? "is-now" : "",
          ].filter(Boolean);
          return `<td${cls.length ? ` class="${cls.join(" ")}"` : ""}${heat > 0 ? ` style="--h: ${heat}"` : ""}>${n}</td>`;
        })
        .join("");
      return `<tr><th scope="row"><span>${escapeHtml(t.tag_text)}</span></th>${cells}</tr>`;
    })
    .join("\n");
  return `<table class="lens-matrix" aria-label="視界ごとの票の数">
<thead><tr><td>見出しを押すと切り替え</td>${head}</tr></thead>
<tbody>
${body}
</tbody>
</table>
`;
}

export const LENS_MATRIX_CSS = `
.lens-matrix { width: 100%; margin-top: 12px; border-collapse: separate; border-spacing: 4px; table-layout: fixed; font-variant-numeric: tabular-nums; }
.lens-matrix thead td { padding: 0; color: var(--muted); font-size: 11px; font-weight: 700; vertical-align: middle; }
.lens-matrix thead th { width: 66px; padding: 0; }
.lens-col {
  display: grid;
  place-content: center;
  min-height: 44px;
  padding: 2px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink);
  font-size: 11.5px;
  font-weight: 800;
  line-height: 1.25;
  text-align: center;
  text-decoration: none;
  word-break: keep-all;
}
.lens-col small { display: block; color: var(--muted); font-size: 10px; font-weight: 700; }
.lens-col:hover { border-color: var(--blue); color: var(--blue); }
.lens-col.is-now { border-color: var(--blue); background: var(--blue); color: #fff; }
.lens-col.is-now small { color: inherit; }
.lens-matrix tbody th { padding: 0 4px 0 0; font-size: 13.5px; font-weight: 700; line-height: 1.35; text-align: left; }
.lens-matrix tbody th span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden; overflow-wrap: anywhere; }
.lens-matrix tbody td {
  height: 30px;
  padding: 0;
  border-radius: 5px;
  background: color-mix(in oklab, var(--tone, var(--green)) calc(var(--h, 0) * 100%), var(--bg));
  color: var(--ink);
  font-size: 11.5px;
  font-weight: 800;
  text-align: center;
}
.lens-matrix tbody td.is-neg { --tone: var(--red); }
.lens-matrix tbody td.is-other { --tone: var(--muted); }
.lens-matrix tbody td.is-dark { color: #fff; }
.lens-matrix tbody td.is-zero { color: var(--muted); font-weight: 400; }
.lens-matrix tbody td.is-now { outline: 2px solid var(--blue); outline-offset: -1px; }
@media (max-width: 640px) {
  .lens-matrix { border-spacing: 3px; }
  .lens-matrix thead th { width: 50px; }
  .lens-col { font-size: 10.5px; }
}
`;
