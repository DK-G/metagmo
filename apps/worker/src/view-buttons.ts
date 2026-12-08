// R1-4 視界ボタンの画面側。最初の 3 つのラベルと 3 状態の名前は metagmo_spec.md 2.1 の表どおり。
// 4 つ目の「BOT の票」（Q-020・D-015）は含める・除くの 2 状態だけ。
// 2026-12-07: 全選択肢が最初から見えて 1 クリックで切り替えられるセグメント型へ進化。
// すべての選択肢は JS を使わないリンクで、押すとその状態を URL の値（?recent= など）に入れたページへ移る（D-005）。

import { type ViewMode, type ViewState } from "./views";

export interface ViewButtonDef {
  id: keyof ViewState;
  label: string;
  /** 未押し・1 回目（・2 回目）の表示名。数が状態の数。 */
  states: readonly string[];
  /** アクティブ時の短い補助記号（色だけに頼らない識別用）。 */
  icon: string;
}

export const VIEW_BUTTONS: readonly ViewButtonDef[] = [
  { id: "recent", label: "直近一週間", states: ["全期間", "7日以内", "7日より前"], icon: "◷" },
  { id: "consensus", label: "合意", states: ["すべて", "合意", "拒否"], icon: "◎" },
  { id: "controversy", label: "論争", states: ["すべて", "論争", "決着済み"], icon: "⚡" },
  { id: "nobot", label: "BOT の票", states: ["含める", "除く"], icon: "◇" },
];

/** 未押し → 1 回目 → 2 回目 → 未押し（metagmo_spec.md 2.1）。状態が 2 つのボタンは 未押し → 1 回目 → 未押し。 */
export const nextMode = (mode: ViewMode, stateCount = 3): ViewMode =>
  mode + 1 >= stateCount ? 0 : ((mode + 1) as ViewMode);

/** 視界を URL の値にする。未押しの項目は書かない。全部未押しなら空文字。 */
export function viewQuery(view: ViewState): string {
  const params = new URLSearchParams();
  for (const { id } of VIEW_BUTTONS) {
    if (view[id] !== 0) params.set(id, String(view[id]));
  }
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

export interface ViewButtonLink {
  id: keyof ViewState;
  label: string;
  state: ViewMode;
  stateLabel: string;
  /** 押した後の URL（このボタンだけ次の状態へ進め、他のボタンはそのまま）。 */
  href: string;
}

export function viewButtonLinks(view: ViewState, path: string): ViewButtonLink[] {
  return VIEW_BUTTONS.map((button) => ({
    id: button.id,
    label: button.label,
    state: view[button.id],
    stateLabel: button.states[view[button.id]],
    href: path + viewQuery({ ...view, [button.id]: nextMode(view[button.id], button.states.length) }),
  }));
}

export interface ViewSegmentOption {
  state: ViewMode;
  label: string;
  active: boolean;
  /** この選択肢を選んだ時の URL（他の視界の状態は保ち、この軸だけを切り替える）。 */
  href: string;
}

export interface ViewSegmentGroup {
  id: keyof ViewState;
  label: string;
  icon: string;
  currentState: ViewMode;
  currentLabel: string;
  options: ViewSegmentOption[];
}

/** 各視界軸のセグメント選択肢一覧。全状態を並べて 1 クリックで直接移動できるようにする。 */
export function viewSegmentGroups(view: ViewState, path: string): ViewSegmentGroup[] {
  return VIEW_BUTTONS.map((button) => {
    const current = view[button.id];
    const options: ViewSegmentOption[] = button.states.map((label, idx) => {
      const state = idx as ViewMode;
      return {
        state,
        label,
        active: current === state,
        href: path + viewQuery({ ...view, [button.id]: state }),
      };
    });
    return {
      id: button.id,
      label: button.label,
      icon: button.icon,
      currentState: current,
      currentLabel: button.states[current],
      options,
    };
  });
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** 視界切替時にページ先頭へ戻らずタグの雲の位置を保つためのアンカー。 */
export const VIEW_ANCHOR = "#tag-experience";

/**
 * 視界ボタン 4 軸のセグメントバー HTML。
 * 各軸は全選択肢を横に並べ、現在選ばれている視界と他の視界が一目で分かる。
 */
export function renderViewButtons(view: ViewState, path: string): string {
  const groups = viewSegmentGroups(view, path)
    .map((group) => {
      const activeCls = group.currentState === 0 ? "state-0" : `state-${group.currentState} is-engaged`;
      const options = group.options
        .map((opt) => {
          const cls = opt.active ? `view-seg is-active state-${opt.state}` : `view-seg state-${opt.state}`;
          const currentAttr = opt.active ? ` aria-current="true"` : "";
          return `<a class="${cls}" href="${escapeAttr(opt.href)}${VIEW_ANCHOR}" data-view="${group.id}" data-option="${opt.state}"${currentAttr}>${opt.label}</a>`;
        })
        .join("");
      return `<div class="view-group ${activeCls}" data-view="${group.id}" data-state="${group.currentState}">
<div class="view-group-head"><span class="view-group-label"><i class="view-icon" aria-hidden="true">${group.icon}</i>${group.label}</span><strong class="view-group-current">${group.currentLabel}</strong></div>
<div class="view-segments" role="group" aria-label="${group.label}">${options}</div>
</div>`;
    })
    .join("\n");
  return `<nav class="view-controls" aria-label="視界ボタン">\n${groups}\n</nav>`;
}

// ---- 2026-12-08 雲を主役にする作り直し: 雲のすぐ上に置く 1 行のタブ ----
// 4 軸 × 3 択の操作盤（renderViewButtons）は「詳しく見る」の中へ移し、ふだんはよく使う 4 つだけをタブで出す。
// タブは「BOT の票」（nobot）の状態を保ったまま、ほかの 3 軸をそのタブの形に置き換える。

const DEFAULT_LENS = { recent: 0, consensus: 0, controversy: 0 } as const;

export interface LensTab {
  key: "all" | "recent" | "consensus" | "controversy";
  label: string;
  /** タブを選んだ時に雲の上へ出す 1 行。 */
  note: string;
  view: Omit<ViewState, "nobot">;
}

export const LENS_TABS: readonly LensTab[] = [
  { key: "all", label: "すべて", note: "", view: { recent: 0, consensus: 0, controversy: 0 } },
  { key: "recent", label: "7日以内", note: "この一週間に入った票だけで数えています", view: { recent: 1, consensus: 0, controversy: 0 } },
  { key: "consensus", label: "合意", note: "賛成が 7 割以上のタグだけが浮かんでいます", view: { recent: 0, consensus: 1, controversy: 0 } },
  { key: "controversy", label: "論争", note: "賛成が 3〜7 割で、意見が割れているタグだけが浮かんでいます", view: { recent: 0, consensus: 0, controversy: 1 } },
];

/** 今の視界に当たるタブ。どのタブとも違う組み合わせ（「7日より前」や 2 軸の掛け合わせ）なら null。 */
export function currentLensTab(view: ViewState): LensTab | null {
  return (
    LENS_TABS.find(
      (t) => t.view.recent === view.recent && t.view.consensus === view.consensus && t.view.controversy === view.controversy,
    ) ?? null
  );
}

/** 雲の上の 1 行のタブ。押すとその視界のページへ移る（JS なしのリンク）。 */
export function renderLensTabs(view: ViewState, path: string): string {
  const current = currentLensTab(view);
  const tabs = LENS_TABS.map((t) => {
    const href = path + viewQuery({ ...t.view, nobot: view.nobot });
    const active = current?.key === t.key;
    return `<a class="lens-tab${active ? " is-active" : ""}" href="${escapeAttr(href)}${VIEW_ANCHOR}" data-tab="${t.key}"${active ? ` aria-current="true"` : ""}>${t.label}</a>`;
  }).join("");
  return `<nav class="lens-tabs" aria-label="視界">${tabs}</nav>`;
}

/**
 * タブの下の 1 行。選んだ視界の意味と、浮かんだタグの数、BOT の票の切り替え。
 * 素の視界では「語を押すと 👍・👎 できます」を出す（voteNote）。
 */
export function renderLensNote(view: ViewState, path: string, visibleCount: number, totalCount: number, voteNote: string): string {
  const current = currentLensTab(view);
  const botHref = path + viewQuery({ ...view, nobot: view.nobot === 1 ? 0 : 1 });
  const bot = `<a class="lens-bot" href="${escapeAttr(botHref)}${VIEW_ANCHOR}">${view.nobot === 1 ? "BOT の票も数える" : "人の票だけで見る"}</a>`;
  const botNow = view.nobot === 1 ? "人の票だけ・" : "";
  if (current?.key === "all") {
    return `<p class="lens-note">${botNow}${voteNote}${bot}</p>`;
  }
  const what = current ? `${current.label}：${current.note}` : "細かい条件で数えています";
  return `<p class="lens-note is-active">${botNow}${what}（${visibleCount} / ${totalCount}）・<a href="${escapeAttr(path + viewQuery({ ...DEFAULT_LENS, nobot: view.nobot }))}${VIEW_ANCHOR}">すべてに戻す</a>${bot}</p>`;
}

