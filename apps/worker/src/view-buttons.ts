// R1-4 視界ボタンの画面側。最初の 3 つのラベルと 3 状態の名前は metagmo_spec.md 2.1 の表どおり。
// 4 つ目の「本家の感想」（Q-020・D-015。URL の値は nobot のまま。2026-12-13 に「BOT の票」から名前を変えた）は含める・除くの 2 状態だけ。
// 2026-12-07: 全選択肢が最初から見えて 1 クリックで切り替えられるセグメント型へ進化。
// すべての選択肢は JS を使わないリンクで、押すとその状態を URL の値（?recent= など）に入れたページへ移る（D-005）。

import { isDefaultView, type ViewMode, type ViewState } from "./views";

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
  { id: "nobot", label: "本家の感想", states: ["含める", "除く"], icon: "◇" },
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

export interface ActiveLensChip {
  id: keyof ViewState;
  label: string;
  state: ViewMode;
  stateLabel: string;
  icon: string;
  /** この視界だけを外した URL（他の視界は保つ）。 */
  removeHref: string;
}

/** 現在 ON になっている視界の一覧（解除用リンク付き）。 */
export function activeLensChips(view: ViewState, path: string): ActiveLensChip[] {
  const chips: ActiveLensChip[] = [];
  for (const button of VIEW_BUTTONS) {
    const state = view[button.id];
    if (state === 0) continue;
    chips.push({
      id: button.id,
      label: button.label,
      state,
      stateLabel: button.states[state],
      icon: button.icon,
      removeHref: path + viewQuery({ ...view, [button.id]: 0 }),
    });
  }
  return chips;
}

/** ファインダー枠の見た目切替用。主となる視界トーンを返す（複数が ON の時は最初の非 0 軸のトーン）。tone-1 は青・tone-2 は橙。論争は 1 回目が橙（page-css.ts の --state-1 と同じ）。 */
export function lensTone(view: ViewState): "default" | "tone-1" | "tone-2" {
  for (const { id } of VIEW_BUTTONS) {
    if (view[id] !== 0) return (view[id] === 1) === (id !== "controversy") ? "tone-1" : "tone-2";
  }
  return "default";
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeAttr = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** 視界切替時にページ先頭へ戻らず感想の欄の位置を保つためのアンカー。 */
export const VIEW_ANCHOR = "#tag-experience";

/**
 * 視界ボタンのセグメントバー HTML（既定は 4 軸）。
 * 各軸は全選択肢を横に並べ、現在選ばれている視界と他の視界が一目で分かる。
 * ids を渡すとその軸だけ出す（ページでは期間と本家を行列 lens-matrix.ts が受け持ち、ここは合意と論争だけ）。
 */
export function renderViewButtons(
  view: ViewState,
  path: string,
  ids: readonly (keyof ViewState)[] | null = null,
): string {
  const groups = viewSegmentGroups(view, path)
    .filter((group) => ids === null || ids.includes(group.id))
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

/**
 * 票の行の直上に置く「現在の視界」ステータスバー。
 * 素の視界では控えめに案内し、1 つでも視界が ON の時は適用中のレンズをチップと件数・リセットリンクで明示する。
 */
export function renderActiveLensBar(
  view: ViewState,
  path: string,
  visibleCount: number,
  totalCount: number,
): string {
  if (isDefaultView(view)) {
    return `<div class="lens-bar is-default" data-lens-state="default">
<div class="lens-bar-main"><span class="lens-kicker">現在の視界</span><strong class="lens-status">素の視界（すべて）</strong><span class="lens-count">全 ${totalCount} タグを表示中</span></div>
<p class="lens-hint">上のレンズを選ぶと、当てはまるタグが浮き上がり、他が背景に沈みます。</p>
</div>`;
  }
  const chips = activeLensChips(view, path)
    .map(
      (c) =>
        `<a class="lens-chip state-${c.state}" href="${escapeAttr(c.removeHref)}${VIEW_ANCHOR}" data-remove-view="${c.id}" title="${escapeAttr(c.label)}の視界を外す"><span class="lens-chip-icon" aria-hidden="true">${c.icon}</span><span>${c.label}: <strong>${c.stateLabel}</strong></span><span class="lens-chip-x" aria-hidden="true">×</span></a>`,
    )
    .join("");
  const hiddenCount = Math.max(0, totalCount - visibleCount);
  const countText =
    hiddenCount > 0
      ? `全 ${totalCount} タグ中 <strong>${visibleCount}</strong> 件が浮上（${hiddenCount} 件が背景に沈み）`
      : `全 ${totalCount} タグ中 <strong>${visibleCount}</strong> 件が浮上`;
  return `<div class="lens-bar is-active ${lensTone(view)}" data-lens-state="active">
<div class="lens-bar-main"><span class="lens-kicker">現在の視界</span><div class="lens-chips">${chips}</div></div>
<div class="lens-bar-meta"><span class="lens-count">${countText}</span><a class="lens-reset" href="${escapeAttr(path)}${VIEW_ANCHOR}">素の視界に戻す</a></div>
</div>`;
}
