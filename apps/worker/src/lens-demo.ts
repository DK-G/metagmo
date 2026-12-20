// トップのヒーローの右に出す、視界の切り替えの体験デモ（検索・並び替えの後と、票のある話が無い時）。
// 2026-12-20: 語の大きさで見せる雲の形から、今のページと同じ「票の行」の形に作り直した（D-037 に合わせる）。
// JS なし。ラジオボタンで行の位置（--p）と帯の長さ（--w）の値を切り替え、CSS の transition で行が入れ替わる。
// 票は見本だが、並び・帯の長さ・どの行が沈むかは、本物のページと同じ関数（orderByVotes・barMax・matchesView）で決める。

import { escapeHtml } from "./escape";
import { barMax, orderByVotes } from "./tag-rows";
import { matchesView } from "./views";

type Votes = { up: number; down: number };
export interface DemoTag {
  text: string;
  all: Votes;
  /** all のうち 7 日以内の票。 */
  recent: Votes;
}

export const DEMO_TAGS: readonly DemoTag[] = [
  { text: "作画すごい", all: { up: 34, down: 2 }, recent: { up: 4, down: 0 } },
  { text: "展開早すぎ", all: { up: 15, down: 13 }, recent: { up: 12, down: 10 } },
  { text: "伏線回収", all: { up: 21, down: 3 }, recent: { up: 13, down: 1 } },
  { text: "賛否両論", all: { up: 8, down: 7 }, recent: { up: 1, down: 1 } },
  { text: "説明不足", all: { up: 2, down: 9 }, recent: { up: 1, down: 7 } },
];

const LENSES = [
  { key: "all", label: "すべて" },
  { key: "recent", label: "7日以内" },
  { key: "consensus", label: "合意" },
  { key: "controversy", label: "論争" },
] as const;
export type DemoLens = (typeof LENSES)[number]["key"];

export interface DemoRow {
  text: string;
  votes: Votes;
  /** 上から何番目か（0 から）。 */
  position: number;
  /** 帯の長さ（0〜1）。沈んだ行は 0。 */
  width: number;
  sunk: boolean;
}

/** レンズを当てた時の各行。tags の順のまま返す。 */
export function demoRows(lens: DemoLens, tags: readonly DemoTag[] = DEMO_TAGS): DemoRow[] {
  const rows = tags.map((t) => {
    const votes = lens === "recent" ? t.recent : t.all;
    const view = { consensus: lens === "consensus" ? 1 : 0, controversy: lens === "controversy" ? 1 : 0 } as const;
    return { tag_text: t.text, ...votes, sunk: votes.up + votes.down === 0 || !matchesView(votes.up, votes.down, view) };
  });
  const shown = rows.filter((r) => !r.sunk);
  const order = [...orderByVotes(shown), ...orderByVotes(rows.filter((r) => r.sunk))];
  const max = barMax(shown);
  return rows.map((r) => ({
    text: r.tag_text,
    votes: { up: r.up, down: r.down },
    position: order.indexOf(r),
    width: r.sunk ? 0 : Math.round(((r.up + r.down) / max) * 1000) / 1000,
    sunk: r.sunk,
  }));
}

/** 体験デモの HTML。見た目だけの例なので、行は読み上げない（aria-hidden）。 */
export function renderLensDemo(): string {
  const byLens = LENSES.map((l) => ({ key: l.key, rows: demoRows(l.key) }));
  const rows = DEMO_TAGS.map((t, i) => {
    const vars = byLens.map(({ key, rows }) => `--p-${key}: ${rows[i].position}; --w-${key}: ${rows[i].width}`).join("; ");
    const sunk = byLens.filter(({ rows }) => rows[i].sunk).map(({ key }) => ` data-sunk-${key}`).join("");
    const count = (v: Votes) => `${v.up + v.down} 票`;
    return `<div class="hero-demo-row"${sunk} style="${vars}; --u-all: ${t.all.up}; --d-all: ${t.all.down}; --u-recent: ${t.recent.up}; --d-recent: ${t.recent.down}"><span class="hero-demo-fill"><i class="u"></i><i class="d"></i></span><span class="hero-demo-text">${escapeHtml(t.text)}</span><span class="hero-demo-votes"><b class="n-all">${count(t.all)}</b><b class="n-recent">${count(t.recent)}</b></span></div>`;
  }).join("\n");
  return `<div class="hero-demo" role="region" aria-label="視界の切り替え体験デモ">
${LENSES.map((l) => `<input type="radio" name="hero-lens" id="hl-${l.key}"${l.key === "all" ? " checked" : ""}>`).join("\n")}
<p class="hero-demo-kicker">視界を切り替えてみる（例）</p>
<div class="hero-demo-tabs" role="group" aria-label="体験用レンズ">
${LENSES.map((l) => `<label for="hl-${l.key}">${l.label}</label>`).join("\n")}
</div>
<div class="hero-demo-stage" aria-hidden="true" style="--rows: ${DEMO_TAGS.length}">
${rows}
</div>
<p class="hero-demo-caption">帯の緑は賛成、赤は反対。レンズを変えると、同じタグの並びと長さが変わります。</p>
</div>`;
}

const on = (lens: DemoLens, selector: string) => `#hl-${lens}:checked ~ ${selector}`;
const ACCENTS = { recent: "var(--blue)", consensus: "var(--blue)", controversy: "var(--orange)" } as const;

/** レンズの色は話のページの視界ボタンと同じ（7日以内・合意は青、論争は橙。page-css.ts の --state-1）。 */
export const LENS_DEMO_CSS = `
.hero-demo {
  --demo-row: 34px;
  position: relative;
  display: grid;
  gap: 10px;
  min-width: 0;
  padding: 14px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;
  box-shadow: var(--shadow);
}
.hero-demo input[type="radio"] { position: absolute; opacity: 0; pointer-events: none; }
.hero-demo-kicker { margin: 0; color: var(--muted); font-size: 12px; font-weight: 900; }
.hero-demo-tabs {
  display: grid;
  grid-template-columns: repeat(${LENSES.length}, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 8px;
}
.hero-demo-tabs label {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  border-radius: 6px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  transition: background-color 150ms ease, color 150ms ease;
}
.hero-demo-tabs label:hover { color: var(--ink); }
.hero-demo-stage { position: relative; height: calc(var(--rows) * var(--demo-row)); }
.hero-demo-row {
  --p: var(--p-all);
  --w: var(--w-all);
  --u: var(--u-all);
  --d: var(--d-all);
  position: absolute;
  inset: 0 0 auto 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: var(--demo-row);
  padding: 0 2px 0 8px;
  transform: translateY(calc(var(--p) * var(--demo-row)));
  transition: transform 560ms cubic-bezier(0.22, 1, 0.36, 1);
}
.hero-demo-fill {
  position: absolute;
  inset: 3px auto 3px 0;
  display: flex;
  width: calc(var(--w) * 100%);
  overflow: hidden;
  border-radius: 0 3px 3px 0;
  transition: width 560ms cubic-bezier(0.22, 1, 0.36, 1);
}
.hero-demo-fill .u { flex: var(--u) 0 0; background: color-mix(in oklab, var(--green) 24%, var(--surface)); }
.hero-demo-fill .d { flex: var(--d) 0 0; background: color-mix(in oklab, var(--red) 30%, var(--surface)); }
.hero-demo-text,
.hero-demo-votes { position: relative; white-space: nowrap; transition: opacity 240ms ease; }
.hero-demo-text { font-size: 14px; font-weight: 800; }
.hero-demo-votes { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.hero-demo-votes b { font-weight: 700; }
.hero-demo-votes .n-recent { display: none; }
.hero-demo-caption { margin: 0; color: var(--muted); font-size: 11px; text-wrap: balance; }

${on("all", '.hero-demo-tabs label[for="hl-all"]')} { background: var(--surface); color: var(--ink); box-shadow: 0 1px 2px rgba(29, 27, 23, 0.12); }
${(Object.keys(ACCENTS) as (keyof typeof ACCENTS)[])
  .map(
    (lens) => `${on(lens, `.hero-demo-tabs label[for="hl-${lens}"]`)} { background: ${ACCENTS[lens]}; color: #fff; }
${on(lens, ".hero-demo-stage .hero-demo-row")} { --p: var(--p-${lens}); --w: var(--w-${lens}); }
${on(lens, `.hero-demo-stage [data-sunk-${lens}] > :not(.hero-demo-fill)`)} { opacity: 0.45; }`,
  )
  .join("\n")}
${on("recent", ".hero-demo-stage .hero-demo-row")} { --u: var(--u-recent); --d: var(--d-recent); }
${on("recent", ".hero-demo-stage .n-all")} { display: none; }
${on("recent", ".hero-demo-stage .n-recent")} { display: inline; }
${LENSES.map((l) => `#hl-${l.key}:focus-visible ~ .hero-demo-tabs label[for="hl-${l.key}"]`).join(",\n")} { outline: 2px solid var(--ink); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  .hero-demo-row,
  .hero-demo-fill,
  .hero-demo-text,
  .hero-demo-votes { transition: none; }
}
`;
