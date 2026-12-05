// D-018 票の漏斗図。票の勢いの帯（D-017、momentum.ts）の下に置く 1 枚の散布図（SVG・JS なし・SVG の中に文字なし）。
// 病院の成績比較で使う漏斗図（funnel plot）を写す: タグごとに 横＝票数（賛成＋反対・対数）、縦＝賛成の割合 を打ち、
// 真ん中にページ全体の賛成の割合、そのまわりに票数とともに狭まる「偶然の揺れの幅」を 2 組（95%・99.8%）引く。
// 線の外に出たタグだけ名前と色（全体より賛成寄り・反対寄り）を付け、内側は灰色の点。票 3 未満は打たず数だけ書く。
// 出どころは Contra 調査 2026-11-23（D:\dev\agents\reports\contra-survey\metagmo.md）。
//
// 線は二項分布の確率から引く（Wald の式は使わない）。票数 n ごとに、全体の割合 p0 の二項分布で
// 「その票数以上になる確率」「その票数以下になる確率」が (1 − 水準) / 2 を下回る賛成票の数を境にし、
// 線は境の内側の最後の票数と外側の最初の票数の間（±0.5 票）に引く。点の内外の判定と同じ確率を使うので、
// 線の外に描かれた点と、名前の付く点が必ず一致する。
// 合意・論争の判定（views.ts の 3 票以上・70%）は変えない。外に出たことは「合意」ではなく「全体より賛成寄り／反対寄り」と書く。

import type { ViewTag } from "./views";
import { OUTLINE_MIN_LABELS } from "./outline";

/** これ未満の票のタグは点を打たず、数だけ書く。 */
export const FUNNEL_MIN_VOTES = 3;
/** 線の 2 組の水準（内側・外側）。 */
export const FUNNEL_LEVELS = [0.95, 0.998] as const;

export type Side = "in" | "up" | "down";

export interface FunnelPoint {
  tag: ViewTag;
  n: number;
  rate: number;
  /** 95% の線の外か。外なら賛成寄り（up）か反対寄り（down）。 */
  side: Side;
  /** 99.8% の線の外でもあるか。 */
  strong: boolean;
}

export interface Funnel {
  /** 表示中のタグ全体の賛成の割合（票 3 未満のタグの票も含める）。 */
  p0: number;
  points: FunnelPoint[];
  /** 票はあるが 3 票未満で打たなかったタグの数。 */
  few: number;
}

/**
 * 二項分布 Bin(n, p) の確率を 0..n で返す。大きな n でも桁あふれしないよう、対数で漸化してから最大値で割る。
 */
function binomialPmf(n: number, p: number): number[] {
  if (p <= 0) return Array.from({ length: n + 1 }, (_, k) => (k === 0 ? 1 : 0));
  if (p >= 1) return Array.from({ length: n + 1 }, (_, k) => (k === n ? 1 : 0));
  const logs = new Array<number>(n + 1);
  logs[0] = n * Math.log1p(-p);
  const odds = Math.log(p) - Math.log1p(-p);
  for (let k = 0; k < n; k++) logs[k + 1] = logs[k] + Math.log((n - k) / (k + 1)) + odds;
  const top = Math.max(...logs);
  const raw = logs.map((l) => Math.exp(l - top));
  const total = raw.reduce((s, x) => s + x, 0);
  return raw.map((x) => x / total);
}

export interface Bounds {
  /** これ以下の賛成票は反対寄り（下の裾の確率が (1 − 水準) / 2 未満）。無ければ −1。 */
  lowMax: number;
  /** これ以上の賛成票は賛成寄り（上の裾の確率が (1 − 水準) / 2 未満）。無ければ n + 1。 */
  highMin: number;
}

/** 票数 n・全体の割合 p0 で、水準 level の境の賛成票の数。 */
export function funnelBounds(n: number, p0: number, level: number): Bounds {
  const tail = (1 - level) / 2;
  const pmf = binomialPmf(n, p0);
  let lowMax = -1;
  let below = 0;
  for (let k = 0; k <= n; k++) {
    below += pmf[k];
    if (below < tail) lowMax = k;
    else break;
  }
  let highMin = n + 1;
  let above = 0;
  for (let k = n; k >= 0; k--) {
    above += pmf[k];
    if (above < tail) highMin = k;
    else break;
  }
  return { lowMax, highMin };
}

/** 賛成票 up・票数 n のタグが、水準 level の線の外か。 */
function sideOf(up: number, n: number, p0: number, level: number): Side {
  const { lowMax, highMin } = funnelBounds(n, p0, level);
  if (up >= highMin) return "up";
  if (up <= lowMax) return "down";
  return "in";
}

/** タグ（視界の票で数え直した up / down）から漏斗図の点を作る。票の無いタグは数えない。 */
export function funnelPoints(tags: ViewTag[]): Funnel {
  const voted = tags.filter((t) => t.up + t.down > 0);
  const ups = voted.reduce((s, t) => s + t.up, 0);
  const total = voted.reduce((s, t) => s + t.up + t.down, 0);
  const p0 = total === 0 ? 0 : ups / total;
  const points: FunnelPoint[] = [];
  let few = 0;
  for (const tag of voted) {
    const n = tag.up + tag.down;
    if (n < FUNNEL_MIN_VOTES) {
      few += 1;
      continue;
    }
    const side = sideOf(tag.up, n, p0, FUNNEL_LEVELS[0]);
    const strong = side !== "in" && sideOf(tag.up, n, p0, FUNNEL_LEVELS[1]) === side;
    points.push({ tag, n, rate: tag.up / n, side, strong });
  }
  return { p0, points, few };
}

const W = 240;
const H = 120;
const PAD = 6;
/** 横軸の右端の最小の票数（打つ点が少ない票数ばかりでも、線の狭まり方が見えるように）。 */
const MIN_X_MAX = 10;
/** 線を引く票数の数の上限（これを超えたら対数で間引く）。 */
const LINE_SAMPLES = 60;

const fmt = (n: number) => String(Math.round(n * 10) / 10);
const pct = (p: number) => `${Math.round(p * 100)}%`;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** 線を引く票数（3 から nMax まで。多ければ対数で間引いた整数）。 */
function lineNs(nMax: number): number[] {
  const lo = FUNNEL_MIN_VOTES;
  if (nMax - lo + 1 <= LINE_SAMPLES) return Array.from({ length: nMax - lo + 1 }, (_, i) => lo + i);
  const out = new Set<number>();
  for (let i = 0; i < LINE_SAMPLES; i++) {
    out.add(Math.round(Math.exp(Math.log(lo) + ((Math.log(nMax) - Math.log(lo)) * i) / (LINE_SAMPLES - 1))));
  }
  return [...out].sort((a, b) => a - b);
}

/** 漏斗図の HTML の本体。点が 1 つも無ければ線も引かない。 */
function renderSvg(f: Funnel): string {
  const nMax = Math.max(MIN_X_MAX, ...f.points.map((p) => p.n));
  const x = (n: number) => PAD + (W * (Math.log(n) - Math.log(FUNNEL_MIN_VOTES))) / (Math.log(nMax) - Math.log(FUNNEL_MIN_VOTES));
  const y = (rate: number) => PAD + H * (1 - Math.min(1, Math.max(0, rate)));
  const parts: string[] = [];
  parts.push(`<rect class="funnel-frame" x="${PAD}" y="${PAD}" width="${W}" height="${H}"/>`);
  const ns = lineNs(nMax);
  FUNNEL_LEVELS.forEach((level, i) => {
    const bounds = ns.map((n) => ({ n, ...funnelBounds(n, f.p0, level) }));
    const cls = i === 0 ? "funnel-limit" : "funnel-limit funnel-limit-outer";
    const hi = bounds.map((b) => `${fmt(x(b.n))},${fmt(y((b.highMin - 0.5) / b.n))}`).join(" ");
    const lo = bounds.map((b) => `${fmt(x(b.n))},${fmt(y((b.lowMax + 0.5) / b.n))}`).join(" ");
    parts.push(`<polyline class="${cls}" points="${hi}"/>`, `<polyline class="${cls}" points="${lo}"/>`);
  });
  parts.push(`<line class="funnel-center" x1="${PAD}" y1="${fmt(y(f.p0))}" x2="${PAD + W}" y2="${fmt(y(f.p0))}"/>`);
  // 灰色の点を先に描き、名前の付く点を上に重ねる。
  const ordered = [...f.points.filter((p) => p.side === "in"), ...f.points.filter((p) => p.side !== "in")];
  for (const p of ordered) {
    const cls = p.side === "in" ? "funnel-in" : `funnel-${p.side}${p.strong ? " funnel-strong" : ""}`;
    parts.push(`<circle class="${cls}" cx="${fmt(x(p.n))}" cy="${fmt(y(p.rate))}" r="${p.side === "in" ? 2.5 : 3.5}"/>`);
  }
  return `<svg viewBox="0 0 ${W + PAD * 2} ${H + PAD * 2}" role="img" aria-label="${esc(ariaLabel(f))}">
${parts.join("\n")}
</svg>`;
}

const outside = (f: Funnel, side: Side) => f.points.filter((p) => p.side === side).sort((a, b) => b.n - a.n);

function ariaLabel(f: Funnel): string {
  const up = outside(f, "up").map((p) => p.tag.tag_text);
  const down = outside(f, "down").map((p) => p.tag.tag_text);
  const said = [
    up.length > 0 ? `全体より賛成寄り ${up.join("、")}` : "",
    down.length > 0 ? `全体より反対寄り ${down.join("、")}` : "",
  ].filter(Boolean);
  return `票の漏斗図。点 ${f.points.length} 個、全体の賛成 ${pct(f.p0)}。${said.length > 0 ? said.join("。") : "線の外のタグはありません"}`;
}

function nameList(f: Funnel, side: "up" | "down", heading: string): string {
  const list = outside(f, side);
  if (list.length === 0) return "";
  const items = list
    .map((p) => `<span class="funnel-name funnel-name-${side}${p.strong ? " funnel-strong" : ""}">${esc(p.tag.tag_text)}（${p.tag.up}/${p.n}）</span>`)
    .join("");
  return `<span class="funnel-names"><span class="funnel-heading">${heading}</span>${items}</span>`;
}

/**
 * 漏斗図の HTML。viewTags が null（視界ボタンが全部未押し）なら allTags を打つ。視界が押されていれば
 * 視界のタグ（視界の票で数え直したもの）を打ち、真ん中の線もその票から引き直す。
 * 輪郭・帯と同じく、全体で票のあるタグが 3 つ未満なら空文字。
 */
export function renderFunnel(allTags: ViewTag[], viewTags: ViewTag[] | null): string {
  if (allTags.filter((t) => t.up + t.down > 0).length < OUTLINE_MIN_LABELS) return "";
  const f = funnelPoints(viewTags ?? allTags);
  const who = viewTags === null ? "" : "この視界: ";
  const fewNote = f.few > 0 ? `票が少ないタグ ${f.few} 件（${FUNNEL_MIN_VOTES} 票未満）は打っていません。` : "";
  if (f.points.length === 0) {
    return `<figure class="vote-funnel">
<figcaption>${who}票の漏斗図に打てるタグがありません。${fewNote}</figcaption>
</figure>`;
  }
  const names = `${nameList(f, "up", "全体より賛成寄り")}${nameList(f, "down", "全体より反対寄り")}`;
  const verdict =
    names === ""
      ? "どのタグも線の内側で、全体との差は偶然の揺れの範囲です。"
      : "線の外のタグだけ名前を出しています。外に出ても「合意」という意味ではなく、票が多いと小さな傾きでも外に出ます。";
  return `<figure class="vote-funnel">
${renderSvg(f)}
<figcaption>${names}${who}横は票数（対数）、縦は賛成の割合。真ん中の線は${viewTags === null ? "このページ" : "この視界"}の賛成 ${pct(f.p0)}、内側の線は 95%・外側の点線は 99.8% の偶然の揺れの幅です。${verdict}${fewNote}</figcaption>
</figure>`;
}
