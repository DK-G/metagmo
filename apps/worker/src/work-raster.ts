import { escapeHtml } from "./escape";
import type { Env } from "./index";
import { episodePath, leadingEpisodeNumber, TAG_VOCAB, type EpisodeVotes, type MangaEpisode } from "./manga";
import { notHidden } from "./reports";

export const RASTER_CSS = `
.work-raster { margin: 24px auto; padding: 20px clamp(18px,4vw,56px); max-width: 1240px; min-width: 0; }
.work-raster h2 { font-size: 22px; margin: 0; }
.work-raster p { font-size: 14px; line-height: 1.7; color: var(--muted); }
.raster-scroll { overflow-x: auto; border-block: 1px solid var(--line); }
.work-raster table { width: 100%; border-spacing: 3px; font-size: 14px; font-variant-numeric: tabular-nums; }
.work-raster th, .work-raster td { text-align: center; padding: 8px 4px; min-width: 88px; }
.work-raster th:first-child { position: sticky; left: 0; background: var(--bg); text-align: left; min-width: 7em; }
.work-raster th a { display: block; max-width: 10em; margin: auto; overflow-wrap: anywhere; text-decoration: underline; }
.work-raster small { display: block; font-weight: 400; margin-top: 5px; }
.work-raster .cut { border-left: 2px solid var(--ink); }
.work-raster .few { background: #e7e7e7; color: #444; }
.work-raster .share { background: color-mix(in srgb,var(--tone) var(--amount),white); color: #15242a; }
.work-raster .above { --tone: #2ab59b; }
.work-raster .below { --tone: #e99d46; }
.work-raster meter { display: block; width: 100%; height: 12px; }
`;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

// 公開順で隣り合う群だけを Ward 法で併合。併合コストの大きい順に
// 折れ棒の期待割合を超えた段まで切り戻し、時系列の境目を返す。
export function boundaries(rows: number[][]): Set<number> {
  const groups = rows.map((center, start) => ({ center, start, size: 1 }));
  const merges: { start: number; cost: number }[] = [];
  while (groups.length > 1) {
    let best = Infinity;
    let at = 0;
    for (let i = 1; i < groups.length; i++) {
      const a = groups[i - 1], b = groups[i];
      const distance = a.center.reduce((sum, v, j) => sum + (v - b.center[j]) ** 2, 0);
      const cost = distance * a.size * b.size / (a.size + b.size);
      if (cost < best) { best = cost; at = i; }
    }
    const a = groups[at - 1], b = groups[at];
    const size = a.size + b.size;
    merges.push({ start: b.start, cost: best });
    groups.splice(at - 1, 2, { start: a.start, size,
      center: a.center.map((v, j) => (v * a.size + b.center[j] * b.size) / size) });
  }
  const total = merges.reduce((sum, m) => sum + m.cost, 0);
  const n = merges.length;
  let remaining = merges.reduce((sum, _, i) => sum + 1 / (i + 1), 0);
  let cuts = 0;
  for (const m of [...merges].sort((a, b) => b.cost - a.cost)) {
    if (m.cost <= total * remaining / n) break;
    cuts++;
    remaining -= 1 / cuts;
  }
  return new Set(merges.slice(n - cuts).map((m) => m.start));
}

// 接続元のハッシュは DB 内でのみ照合。取り込み票を除き、同じ話での複数投票は一度だけ数える。
async function returningVotes(env: Env, ids: string[]) {
  const { results } = await env.DB.prepare(`
    WITH readers AS (
      SELECT DISTINCT t.entity_id AS id, v.ip_address AS reader
      FROM tags t JOIN votes v ON t.id = v.tag_id
      WHERE t.entity_id IN (SELECT value FROM json_each(?1))
        AND v.is_bot = 0 AND v.import_id IS NULL AND v.ip_address IS NOT NULL AND ${notHidden("tag", "t.id")}
    )
    SELECT id, COUNT(*) AS n FROM readers WHERE reader IN (
      SELECT reader FROM readers WHERE id IN (SELECT value FROM json_each(?2))
    ) GROUP BY id`).bind(JSON.stringify(ids), JSON.stringify(ids.slice(0, 3))).all<{ id: string; n: number }>();
  return new Map(results.map((r) => [r.id, r.n]));
}

export async function workRaster(env: Env, episodes: MangaEpisode[], votes: Map<string, EpisodeVotes>): Promise<string> {
  const columns = [...episodes].reverse().map((ep) => {
    const data = votes.get(ep.entity_id);
    const total = data?.total ?? 0;
    const counts = new Map(data?.tags.map((t) => [t.text, t.count]));
    return { ep, total, counts, shares: TAG_VOCAB.map((tag) => (counts.get(tag) ?? 0) / (total || 1)) };
  });
  const valid = columns.filter((c) => c.total >= 5);
  if (valid.length < 4) return "";
  const cuts = new Set([...boundaries(valid.map((c) => c.shares))].map((i) => valid[i]));
  const rows = TAG_VOCAB.map((tag, i) => ({
    tag, i, sum: columns.reduce((n, c) => n + (c.counts.get(tag) ?? 0), 0),
    baseline: median(valid.map((c) => c.shares[i])),
  })).filter((r) => r.sum > 0).sort((a, b) => b.sum - a.sum).slice(0, 12);
  if (!rows.length) return "";
  const header = columns.map((c) => {
    const { ep } = c;
    const label = /^【([^】]+)】/.exec(ep.title)?.[1] ?? leadingEpisodeNumber(ep.title) ?? ep.title;
    return `<th scope="col" class="${cuts.has(c) ? "cut" : ""}"><a href="${episodePath(ep.work_id, ep.source_episode_id)}" title="${escapeHtml(ep.title)}">${escapeHtml(label)}</a><small>${c.total} 票</small></th>`;
  }).join("");
  const body = rows.map(({ tag, i, baseline }) => {
    const cells = columns.map((c) => {
      if (c.total < 5) return '<td class="few">—</td>';
      const diff = c.shares[i] - baseline;
      const change = diff > 0 ? "↑" : diff < 0 ? "↓" : "";
      return `<td class="share ${diff >= 0 ? "above" : "below"}${cuts.has(c) ? " cut" : ""}" style="--amount:${Math.min(60, Math.round(Math.abs(diff) * 180))}%" title="${c.counts.get(tag) ?? 0} / ${c.total} 票">${change}${Math.round(c.shares[i] * 100)}%</td>`;
    }).join("");
    return `<tr><th scope="row">${tag}<small>中央値 ${Math.round(baseline * 100)}%</small></th>${cells}</tr>`;
  }).join("");
  const returning = await returningVotes(env, columns.map((c) => c.ep.entity_id));
  const counts = columns.map(({ ep }) => returning.get(ep.entity_id) ?? 0);
  const peak = Math.max(...counts);
  const half = Math.floor(counts.length / 2);
  const decline = median(counts.slice(-half)) < median(counts.slice(0, half)) / 2;
  const bars = counts.map((n) => `<td>${n}<meter min="0" max="${peak}" value="${n}"></meter></td>`).join("");
  return `<section class="work-raster" aria-labelledby="raster-title">
<h2 id="raster-title">話ごとの感想の変化</h2>
<p>各話の全票に占める共通タグの割合です。左から公開順に、中央値より多いと緑 ↑、少ないとオレンジ ↓。5 票未満は灰色で、比較から外しています。${cuts.size ? "縦線は感想の傾向が変わる目安です。" : ""}</p>
<div class="raster-scroll" tabindex="0" role="region" aria-label="話ごとの感想の比較">
<table aria-labelledby="raster-title"><thead><tr><th scope="col">感想</th>${header}</tr></thead>
<tbody>${body}</tbody>${peak ? `<tfoot><tr><th scope="row">継続投票</th>${bars}</tr></tfoot>` : ""}</table></div>
<p>票の多い共通タグを最大 12 種類表示します。賛成と反対を合わせた票数で、本家コメントの集計分も含みます。話によって収集件数や選び方が異なります。</p>
${peak ? `<p>継続投票は、最初の 3 話のいずれかと各話に投票した接続元の数です。サイト内の投票だけを数え、人数とは一致しません。${decline ? "後半は継続投票が前半の半分未満です。読者の入れ替わりにもご注意ください。" : ""}</p>` : ""}
</section>`;
}
