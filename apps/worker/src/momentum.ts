// D-017 票の勢いの帯。集まり方の帯（D-014、spread.ts）の下に置く 1 本の積み上げ帯（SVG・JS なし・SVG の中に文字なし）。
// 集まり方の帯が「どこに集まったか」なら、これは「まだ動いているか・どちらへ向かうか」を言う。
// 漁業の資源状態図（Stock-Status Plot）を写す: タグごとに週ごとの票数を数え、2 週の移動平均の最大値に対する今の位置で段階に分け、
// 段階ごとのタグの割合を 1 本の帯で見せる。出どころは Contra 調査 2026-11-16（D:\dev\agents\reports\contra-survey\metagmo.md）。
//
// 段階（票のあるタグごと。上から順に当てる）:
// - まだ少ない: 票 5 未満（灰色）
// - 伸びている: 移動平均の最大値（初めて最大に達した週）が今週。最大値の週以前にいて、今の値は最大値の 10% 以上
// - 再燃: 最大値の後で一度 50% 未満に落ち、今は 50% 以上へ戻った
// - 盛り: 最大値の後で、ずっと 50% 以上
// - 下火: 最大値の後で、今は 50% 未満
// 基準を固定の票数でなく「そのタグの移動平均の最大値」にするのは、票の少ない・波のあるタグが段階を行き来しないため。
// 週は「今」から 7 日ごとに区切る（今週 = 直近 7 日）。系列はタグの最初の票の週から今週まで。移動平均は前の週と今の週の平均（最初の週はその週だけ）。

import type { ViewState, ViewTag } from "./views";
import { DEFAULT_VIEW, RECENT_WINDOW_MS } from "./views";
import { notHidden } from "./reports";
import { OUTLINE_MIN_LABELS } from "./outline";

/** これ未満の票のタグは「まだ少ない」。 */
export const MOMENTUM_MIN_VOTES = 5;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export type Stage = "rising" | "peak" | "revived" | "fading" | "few";

/** 帯に並べる順と、画面の名前。 */
export const STAGES: readonly { stage: Stage; label: string }[] = [
  { stage: "rising", label: "伸びている" },
  { stage: "peak", label: "盛り" },
  { stage: "revived", label: "再燃" },
  { stage: "fading", label: "下火" },
  { stage: "few", label: "まだ少ない" },
];

/** 週ごとの票数（古い週から今週まで）の 2 週移動平均。 */
export function movingAverage(weekly: number[]): number[] {
  return weekly.map((c, i) => (i === 0 ? c : (weekly[i - 1] + c) / 2));
}

/** 週ごとの票数（古い週から今週まで）から段階を決める。 */
export function stageOfWeekly(weekly: number[]): Stage {
  const total = weekly.reduce((s, c) => s + c, 0);
  if (total < MOMENTUM_MIN_VOTES) return "few";
  const ma = movingAverage(weekly);
  const max = Math.max(...ma);
  const peak = ma.indexOf(max); // 初めて最大に達した週
  const last = ma.length - 1;
  const now = ma[last];
  // 最大値の週にいる（今の値＝最大値なので 10% 以上は必ず満たす）。
  if (peak === last) return "rising";
  const after = ma.slice(peak + 1);
  const fellBelow = after.slice(0, -1).some((v) => v < 0.5 * max);
  if (now >= 0.5 * max) return fellBelow ? "revived" : "peak";
  return "fading";
}

/** 票の時刻（ISO 8601）を、今から数えた週ごとの票数（古い週から今週まで）にする。未来の時刻は今週に数える。 */
export function weeklyCounts(times: string[], now: Date): number[] {
  if (times.length === 0) return [];
  const ago = times.map((t) => Math.max(0, Math.floor((now.getTime() - Date.parse(t)) / WEEK_MS)));
  const oldest = Math.max(...ago);
  const weekly = new Array<number>(oldest + 1).fill(0);
  for (const a of ago) weekly[oldest - a] += 1;
  return weekly;
}

export interface VoteTime {
  tag_id: string;
  created_at: string;
  is_bot: number;
}

/** ページの（通報で隠れていない）タグの票の時刻と BOT の印を全部読む。 */
export async function listVoteTimes(db: D1Database, entityId: string): Promise<VoteTime[]> {
  const { results } = await db
    .prepare(
      `SELECT v.tag_id, v.created_at, v.is_bot
       FROM votes v JOIN tags t ON t.id = v.tag_id
       WHERE t.entity_id = ?1 AND ${notHidden("tag", "t.id")}`,
    )
    .bind(entityId)
    .all<VoteTime>();
  return results;
}

/** 段階ごとのタグの数。票のあるタグだけを数える。 */
export type StageCounts = Record<Stage, number>;

/**
 * 段階ごとのタグの数を数える。tags に残ったタグだけを、view の票の絞り方（直近一週間・BOT の票）で数える
 * （listTagsByView の up + down と同じ票）。票の無いタグは数えない。
 */
export function stageCounts(votes: VoteTime[], tags: ViewTag[], view: ViewState, now: Date): StageCounts {
  const cutoff = now.getTime() - RECENT_WINDOW_MS;
  const keep = (v: VoteTime) => {
    if (view.nobot === 1 && v.is_bot === 1) return false;
    const t = Date.parse(v.created_at);
    if (view.recent === 1) return t >= cutoff;
    if (view.recent === 2) return t < cutoff;
    return true;
  };
  const byTag = new Map<string, string[]>(tags.map((t) => [t.id, []]));
  for (const v of votes) {
    if (keep(v)) byTag.get(v.tag_id)?.push(v.created_at);
  }
  const counts: StageCounts = { rising: 0, peak: 0, revived: 0, fading: 0, few: 0 };
  for (const times of byTag.values()) {
    if (times.length === 0) continue;
    counts[stageOfWeekly(weeklyCounts(times, now))] += 1;
  }
  return counts;
}

const W = 240;
const H = 14;
const PAD = 4;
const fmt = (n: number) => String(Math.round(n * 10) / 10);
const sum = (c: StageCounts) => STAGES.reduce((s, { stage }) => s + c[stage], 0);

function segments(c: StageCounts, cls: (stage: Stage) => string, y: number, h: number): string[] {
  const total = sum(c);
  const parts: string[] = [];
  let x = PAD;
  for (const { stage } of STAGES) {
    if (c[stage] === 0) continue;
    const w = (c[stage] / total) * W;
    parts.push(`<rect class="${cls(stage)}" x="${fmt(x)}" y="${y}" width="${fmt(w)}" height="${h}"/>`);
    x += w;
  }
  return parts;
}

const legend = (c: StageCounts) =>
  STAGES.filter(({ stage }) => c[stage] > 0)
    .map(({ stage, label }) => `<span class="momentum-key momentum-key-${stage}">${label} ${c[stage]}</span>`)
    .join("");

/**
 * 勢いの帯の HTML。viewCounts が null（視界ボタンが全部未押し）なら全体の帯だけを塗る。
 * 視界が押されていれば視界の帯を塗り、全体の帯の区切りを薄い枠で重ねる（D-014 と同じ作法）。
 * 輪郭・集まり方の帯と同じく、全体で票のあるタグが 3 つ未満なら空文字。
 */
export function renderMomentum(allCounts: StageCounts, viewCounts: StageCounts | null): string {
  if (sum(allCounts) < OUTLINE_MIN_LABELS) return "";
  const filled = viewCounts === null ? allCounts : viewCounts;
  const parts: string[] = [];
  if (sum(filled) > 0) parts.push(...segments(filled, (s) => `momentum-${s}`, PAD, H));
  if (viewCounts !== null) parts.push(...segments(allCounts, () => "momentum-all", PAD - 2, H + 4));

  const who = viewCounts === null ? "" : "この視界: ";
  const body =
    sum(filled) > 0
      ? `${who}票のあるタグ ${sum(filled)} 個の勢い。各タグの週ごとの票数（2 週の移動平均）を、そのタグの最大の週と比べて分けています。`
      : "この視界には票がありません。";
  const tail = viewCounts === null ? "" : "薄い枠は全体です。";
  const label =
    sum(filled) > 0
      ? `票の勢い。${STAGES.filter(({ stage }) => filled[stage] > 0)
          .map(({ stage, label }) => `${label} ${filled[stage]}`)
          .join("、")}`
      : "票の勢い。この視界には票がありません";
  return `<figure class="vote-momentum">
<svg viewBox="0 0 ${W + PAD * 2} ${H + PAD * 2}" role="img" aria-label="${label}">
${parts.join("\n")}
</svg>
<figcaption>${sum(filled) > 0 ? `<span class="momentum-keys">${legend(filled)}</span>` : ""}${body}${tail}</figcaption>
</figure>`;
}

/** ページに出す勢いの帯。allTags が null なら視界は未押しで、tags が全体。 */
export function momentumFor(
  votes: VoteTime[],
  tags: ViewTag[],
  allTags: ViewTag[] | null,
  view: ViewState,
  now: Date,
): string {
  if (allTags === null) return renderMomentum(stageCounts(votes, tags, DEFAULT_VIEW, now), null);
  return renderMomentum(stageCounts(votes, allTags, DEFAULT_VIEW, now), stageCounts(votes, tags, view, now));
}
