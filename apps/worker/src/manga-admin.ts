// 漫画の取得元を止める・消すページ（/admin/manga。D-021・12-05 Kira 決定「問題になったらその取得元の分を全部消す」）。
// 守りは /admin/reports と同じ（Cloudflare Access。admin.ts の handleAdmin が入口で確かめる）。
//   - 止める / 再開する: 本家の感想の取り込み（comments_enabled）を切り替える。話のページ作りは続く。
//   - 話のページ作りを止める / 再開する: 毎日の新しい話のページ作り（pages_stopped_at）を切り替える。今あるページは残る。
//   - 本家の票を消す: その取得元の vote_imports と、そこから来た票を全部消す。話のページは残す。
//   - 作品 1 つの本家の票を消して止める: 作品の単位の取り下げ（12-12 Kira「問い合わせがあれば対応する」）。以後その作品には入らない。
//   - 全部消す: 本家の票に加えて、その取得元の作品・話のページ（ファクト・タグ・人の票ごと）を消し、取り込みとページ作りも止める。
//   - 画面で読んだ感想の傾向を入れる（12-06 Kira 決定「画面で読み管理画面で入れる」）: 本家のコメント欄は署名つきの
//     内部 API からしか読めず、真似て自動で取らない。運営か手元のブラウザの Claude が画面に出たコメントを読み、
//     タグごとの件数だけをここで入れる。本文はどこにも入れない。1 コメント = 最大 1 票（件数の合計は読んだ件数以下）。

import type { Env } from "./index";
import { escapeHtml } from "./escape";
import { TAG_VOCAB, commentAnchor, jstDate, type MangaEpisode, type MangaSource, type VocabTag } from "./manga";
import { importClassified } from "./manga-comments";
import { SKIPPED_LIST_LIMIT, type SkippedEpisode } from "./skipped";
import { PAGE_CSS } from "./page-css";
import { siteHeader } from "./site-shell";
import { SITE_CSS } from "./site-pages";

export interface SourceStats {
  id: string;
  name: string;
  comments_enabled: number;
  stopped_reason: string | null;
  pages_stopped_at: string | null;
  works: number;
  episodes: number;
  imports: number;
  votes: number;
}

export async function listSourceStats(env: Env): Promise<SourceStats[]> {
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.name, s.comments_enabled, s.stopped_reason, s.pages_stopped_at,
            (SELECT COUNT(*) FROM manga_works w WHERE w.source_id = s.id) AS works,
            (SELECT COUNT(*) FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id WHERE w.source_id = s.id) AS episodes,
            (SELECT COUNT(*) FROM vote_imports i WHERE i.source_id = s.id) AS imports,
            (SELECT COUNT(*) FROM votes v JOIN vote_imports i ON i.id = v.import_id WHERE i.source_id = s.id) AS votes
       FROM manga_sources s ORDER BY s.id`,
  ).all<SourceStats>();
  return results;
}

export async function setCommentsEnabled(env: Env, sourceId: string, enabled: boolean): Promise<void> {
  await env.DB.prepare("UPDATE manga_sources SET comments_enabled = ?, stopped_reason = ? WHERE id = ?")
    .bind(enabled ? 1 : 0, enabled ? null : `${new Date().toISOString()} 管理のページで止めた`, sourceId)
    .run();
}

/** 毎日の話のページ作りを止める・再開する（src/cron.ts が見る）。今あるページはそのまま。 */
export async function setPagesStopped(env: Env, sourceId: string, stopped: boolean): Promise<void> {
  await env.DB.prepare("UPDATE manga_sources SET pages_stopped_at = ? WHERE id = ?")
    .bind(stopped ? new Date().toISOString() : null, sourceId)
    .run();
}

/**
 * 手元の collector（publish.mjs）が本家の票と一緒に置く物を消す文。entityIds は対象の話のページの id を返す SELECT。
 * - 収集の時刻と件数のファクト（id は "mf-"。Kira 12-13「実数以上に多く見えないように」）
 * - その話だけのタグ（id は "mt-"。D-029）のうち、人の票が残っていないもの
 */
function collectorExtras(env: Env, entityIds: string, bind: string): D1PreparedStatement[] {
  return [
    env.DB.prepare(`DELETE FROM facts WHERE id LIKE 'mf-%' AND entity_id IN (${entityIds})`).bind(bind),
    env.DB.prepare(
      `DELETE FROM tags WHERE id LIKE 'mt-%' AND entity_id IN (${entityIds}) AND NOT EXISTS (SELECT 1 FROM votes v WHERE v.tag_id = tags.id)`,
    ).bind(bind),
  ];
}

/** その取得元の本家の票と出どころを全部消す。票は外部キーに頼らず先に消す。話の感想の取得は「済み」を戻さない（再取得しない）。 */
export async function purgeSourceVotes(env: Env, sourceId: string): Promise<void> {
  const episodes = "SELECT e.entity_id FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id WHERE w.source_id = ?";
  await env.DB.batch([
    env.DB.prepare("DELETE FROM votes WHERE import_id IN (SELECT id FROM vote_imports WHERE source_id = ?)").bind(sourceId),
    env.DB.prepare("DELETE FROM vote_imports WHERE source_id = ?").bind(sourceId),
    ...collectorExtras(env, episodes, sourceId),
  ]);
}

export interface WorkStats {
  id: string;
  title: string;
  source_name: string;
  comments_blocked_at: string | null;
  votes: number;
}

export async function listWorkStats(env: Env): Promise<WorkStats[]> {
  const { results } = await env.DB.prepare(
    `SELECT w.id, w.title, s.name AS source_name, w.comments_blocked_at,
            (SELECT COUNT(*) FROM votes v JOIN vote_imports i ON i.id = v.import_id
               JOIN manga_episodes e ON e.entity_id = i.entity_id WHERE e.work_id = w.id) AS votes
       FROM manga_works w JOIN manga_sources s ON s.id = w.source_id ORDER BY s.id, w.title`,
  ).all<WorkStats>();
  return results;
}

/** 作品 1 つの本家の票と出どころを消し、以後は自動でも手でも入れない。話のページと人の票は残す。 */
export async function blockWorkComments(env: Env, workId: string, now: Date): Promise<void> {
  const imports = "SELECT i.id FROM vote_imports i JOIN manga_episodes e ON e.entity_id = i.entity_id WHERE e.work_id = ?";
  await env.DB.batch([
    env.DB.prepare("UPDATE manga_works SET comments_blocked_at = ? WHERE id = ?").bind(now.toISOString(), workId),
    env.DB.prepare(`DELETE FROM votes WHERE import_id IN (${imports})`).bind(workId),
    env.DB.prepare(`DELETE FROM vote_imports WHERE id IN (${imports})`).bind(workId),
    ...collectorExtras(env, "SELECT entity_id FROM manga_episodes WHERE work_id = ?", workId),
  ]);
}

export async function unblockWorkComments(env: Env, workId: string): Promise<void> {
  await env.DB.prepare("UPDATE manga_works SET comments_blocked_at = NULL WHERE id = ?").bind(workId).run();
}

/** その取得元の分を全部消す（本家の票・話のページ・作品）。取得元の行は止めた状態で残す（再び作らないため）。 */
export async function purgeSourceAll(env: Env, sourceId: string): Promise<void> {
  const episodes = "SELECT e.entity_id FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id WHERE w.source_id = ?";
  await purgeSourceVotes(env, sourceId);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM votes WHERE tag_id IN (SELECT id FROM tags WHERE entity_id IN (${episodes}))`).bind(sourceId),
    env.DB.prepare(`DELETE FROM tags WHERE entity_id IN (${episodes})`).bind(sourceId),
    env.DB.prepare(`DELETE FROM facts WHERE entity_id IN (${episodes})`).bind(sourceId),
    env.DB.prepare(`DELETE FROM entities WHERE id IN (${episodes})`).bind(sourceId),
    env.DB.prepare("DELETE FROM manga_episodes WHERE work_id IN (SELECT id FROM manga_works WHERE source_id = ?)").bind(sourceId),
    env.DB.prepare("DELETE FROM manga_works WHERE source_id = ?").bind(sourceId),
    env.DB.prepare("DELETE FROM manga_skipped_episodes WHERE source_id = ?").bind(sourceId),
    env.DB.prepare("UPDATE manga_sources SET comments_enabled = 0, stopped_reason = ?, pages_stopped_at = ? WHERE id = ?").bind(
      `${new Date().toISOString()} 管理のページで全部消した`,
      new Date().toISOString(),
      sourceId,
    ),
  ]);
}

/** 手で入れる時の読み手（vote_imports.model に入れ、話のページの出どころに出す）。 */
export const MANUAL_READERS = ["運営", "Claude（ブラウザ）"] as const;
export const MANUAL_METHOD = "manual_read";
/** 1 回に読む件数の上限（自動の SAMPLE_SIZE より余裕を持たせる）。 */
export const MANUAL_MAX_SAMPLE = 200;

export interface ManualTarget {
  entity_id: string;
  title: string;
  work_title: string;
  source_name: string;
  published_at: string;
}

/** 本家の感想がまだ入っていない話（新しい順）。取得元の comments_enabled には関係なく出す（手の経路は自動と別）。 */
export async function listManualTargets(env: Env, limit = 50): Promise<ManualTarget[]> {
  const { results } = await env.DB.prepare(
    `SELECT e.entity_id, e.title, w.title AS work_title, s.name AS source_name, e.published_at
       FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id JOIN manga_sources s ON s.id = w.source_id
      WHERE e.comments_done_at IS NULL AND w.comments_blocked_at IS NULL
      ORDER BY e.published_at DESC LIMIT ?`,
  )
    .bind(limit)
    .all<ManualTarget>();
  return results;
}

export interface ManualInput {
  entityId: string;
  reader: string;
  sample: number;
  total: number | null;
  counts: Partial<Record<VocabTag, number>>;
}

const intOf = (v: ReturnType<FormData["get"]>): number | null => {
  if (typeof v !== "string" || v.trim() === "") return null;
  return /^\d{1,7}$/.test(v.trim()) ? Number(v.trim()) : NaN;
};

/** フォームを読む。おかしければ理由の文字列を返す。 */
export function parseManualForm(form: FormData): ManualInput | string {
  const entityId = form.get("episode");
  if (typeof entityId !== "string" || entityId === "") return "話を選んでください";
  const reader = form.get("reader");
  if (typeof reader !== "string" || !(MANUAL_READERS as readonly string[]).includes(reader)) return "読み手が不正です";
  const sample = intOf(form.get("sample"));
  if (sample === null || Number.isNaN(sample) || sample < 1 || sample > MANUAL_MAX_SAMPLE) return `読んだ件数は 1〜${MANUAL_MAX_SAMPLE}`;
  const total = intOf(form.get("total"));
  if (total !== null && (Number.isNaN(total) || total < sample)) return "総数は読んだ件数以上";
  const counts: Partial<Record<VocabTag, number>> = {};
  let sum = 0;
  for (const [i, tag] of TAG_VOCAB.entries()) {
    const n = intOf(form.get(`tag${i}`));
    if (n === null) continue;
    if (Number.isNaN(n)) return `「${tag}」の件数が不正です`;
    if (n > 0) counts[tag] = n;
    sum += n;
  }
  if (sum > sample) return "タグの件数の合計が読んだ件数を超えています（1 コメント = 最大 1 票）";
  return { entityId, reader, sample, total, counts };
}

/** 手で読んだ結果を 1 回分の取り込みとして入れる。返り値は入れた票の数。済んだ話・知らない話は null。 */
export async function recordManualImport(env: Env, input: ManualInput, now: Date): Promise<number | null> {
  const row = await env.DB.prepare(
    `SELECT e.*, s.id AS s_id, s.name AS s_name, s.site_url, s.terms_url, s.terms_marker, s.comments_enabled, s.stopped_reason, s.pages_stopped_at
       FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id JOIN manga_sources s ON s.id = w.source_id
      WHERE e.entity_id = ? AND e.comments_done_at IS NULL AND w.comments_blocked_at IS NULL`,
  )
    .bind(input.entityId)
    .first<MangaEpisode & { s_id: string; s_name: string; site_url: string; terms_url: string; terms_marker: string; comments_enabled: number; stopped_reason: string | null; pages_stopped_at: string | null }>();
  if (!row) return null;
  const source: MangaSource = {
    id: row.s_id, name: row.s_name, site_url: row.site_url, terms_url: row.terms_url,
    terms_marker: row.terms_marker, comments_enabled: row.comments_enabled, stopped_reason: row.stopped_reason,
    pages_stopped_at: row.pages_stopped_at,
  };
  // importClassified は「読んだコメントごとのタグ」を受け取る。本文は持たないので、件数どおりのタグと null を並べる。
  const labels: (VocabTag | null)[] = [];
  for (const [tag, n] of Object.entries(input.counts) as [VocabTag, number][]) for (let i = 0; i < n; i++) labels.push(tag);
  while (labels.length < input.sample) labels.push(null);
  const fetchedAt = now.toISOString();
  return importClassified(
    env, source, row,
    { texts: labels.map(() => ""), total: input.total, method: MANUAL_METHOD, sourceUrl: `${row.episode_url}${commentAnchor(row.s_id)}`, fetchedAt },
    { labels, model: input.reader },
    now,
  );
}

const NOTICES: Record<string, string> = {
  manual: "読んだ感想の傾向を票として入れました。",
  enabled: "本家の感想の取り込みを再開しました。",
  disabled: "本家の感想の取り込みを止めました。",
  "stop-pages": "話のページ作りを止めました。",
  "start-pages": "話のページ作りを再開しました。次の 01:00 から作ります。",
  restored: "話のページを作りました。本家の感想は次の収集から読みます。",
  "purge-votes": "その取得元の本家の票を消しました。",
  "purge-all": "その取得元の分を全部消しました。",
  "block-work": "その作品の本家の票を消し、以後は入れないようにしました。",
  "unblock-work": "その作品に本家の票を入れられるようにしました。",
};

function renderManualForm(targets: ManualTarget[]): string {
  if (targets.length === 0) return `<p class="empty-state">感想を入れる話はありません。</p>`;
  const options = targets
    .map((t) => `<option value="${escapeHtml(t.entity_id)}">${escapeHtml(t.work_title)} ${escapeHtml(t.title)}（${escapeHtml(t.source_name)}・${jstDate(t.published_at)}）</option>`)
    .join("");
  const readers = MANUAL_READERS.map((r) => `<option>${escapeHtml(r)}</option>`).join("");
  const tags = TAG_VOCAB.map(
    (tag, i) => `<label>${escapeHtml(tag)} <input type="number" name="tag${i}" min="0" max="${MANUAL_MAX_SAMPLE}" inputmode="numeric"></label>`,
  ).join("\n");
  return `<form method="post" action="/admin/manga/manual" class="manual-form">
<p><label>話 <select name="episode" required>${options}</select></label></p>
<p><label>読み手 <select name="reader">${readers}</select></label>
<label>読んだ件数 <input type="number" name="sample" min="1" max="${MANUAL_MAX_SAMPLE}" required inputmode="numeric"></label>
<label>その時点の総数（任意） <input type="number" name="total" min="1" inputmode="numeric"></label></p>
<p class="admin-meta">タグごとに、そう読めたコメントの件数を荒く入れます（空欄は 0）。批判も選り分けずに入れ、ほかに当たらない感想は「その他」に入れます（入れないのは作品と関係のない宣伝と、意味の取れないものだけ）。合計は読んだ件数以下。本文はどこにも残しません。</p>
<div class="admin-actions">${tags}</div>
<p><button type="submit">票として入れる</button></p>
</form>`;
}

function renderWorks(works: WorkStats[]): string {
  if (works.length === 0) return `<p class="empty-state">作品はまだありません。</p>`;
  return `<ul class="admin-list">${works
    .map((w) => {
      const op = w.comments_blocked_at ? "unblock-work" : "block-work";
      const label = w.comments_blocked_at ? "入れられるように戻す" : "本家の票を消して止める";
      return `<li class="admin-item">
<p><strong>${escapeHtml(w.title)}</strong>（${escapeHtml(w.source_name)}・${escapeHtml(w.id)}）・本家の票 ${w.votes}${w.comments_blocked_at ? `・取り下げ ${jstDate(w.comments_blocked_at)}` : ""}</p>
<form method="post" action="/admin/manga/${op}"><input type="hidden" name="work" value="${escapeHtml(w.id)}"><button type="submit"${w.comments_blocked_at ? "" : ' class="danger"'}>${label}</button></form>
</li>`;
    })
    .join("\n")}</ul>`;
}

function renderSkipped(skipped: SkippedEpisode[]): string {
  if (skipped.length === 0) return `<p class="empty-state">ありません。</p>`;
  return `<ul class="admin-list">${skipped
    .map(
      (s) => `<li class="admin-item">
<p><strong>${escapeHtml(s.work_title)}</strong> ${escapeHtml(s.title)}（${escapeHtml(s.source_id)}・${jstDate(s.published_at)}）</p>
<div class="admin-actions"><form method="post" action="/admin/manga/restore-episode"><input type="hidden" name="source" value="${escapeHtml(s.source_id)}"><input type="hidden" name="episode" value="${escapeHtml(s.source_episode_id)}"><button type="submit">ページにする</button></form></div>
</li>`,
    )
    .join("\n")}</ul>`;
}

export function renderMangaAdmin(
  sources: SourceStats[],
  works: WorkStats[],
  done: string | null,
  css: string,
  targets: ManualTarget[] = [],
  error: string | null = null,
  skipped: SkippedEpisode[] = [],
): string {
  const notice =
    (done && NOTICES[done] ? `<p class="admin-notice" role="status">${NOTICES[done]}</p>` : "") +
    (error ? `<p class="admin-notice" role="alert">入れられませんでした: ${escapeHtml(error)}</p>` : "");
  const list =
    sources.length === 0
      ? `<p class="empty-state">取得元はまだありません。</p>`
      : `<ul class="admin-list">${sources
          .map((s) => {
            const hidden = `<input type="hidden" name="source" value="${escapeHtml(s.id)}">`;
            const toggle = s.comments_enabled
              ? `<form method="post" action="/admin/manga/disable">${hidden}<button type="submit">本家の感想を止める</button></form>`
              : `<form method="post" action="/admin/manga/enable">${hidden}<button type="submit">本家の感想を再開する</button></form>`;
            const pages = s.pages_stopped_at
              ? `<form method="post" action="/admin/manga/start-pages">${hidden}<button type="submit">話のページ作りを再開する</button></form>`
              : `<form method="post" action="/admin/manga/stop-pages">${hidden}<button type="submit">話のページ作りを止める</button></form>`;
            return `<li class="admin-item">
<p><strong>${escapeHtml(s.name)}</strong>（${escapeHtml(s.id)}）・本家の感想: ${s.comments_enabled ? "取り込む" : "止めている"}・話のページ: ${s.pages_stopped_at ? `止めている（${jstDate(s.pages_stopped_at)}から）` : "毎日作る"}</p>
${s.stopped_reason ? `<p class="admin-meta">止めた理由: ${escapeHtml(s.stopped_reason)}</p>` : ""}
<p class="admin-meta">作品 ${s.works} ・ 話 ${s.episodes} ・ 取り込み ${s.imports} 回 ・ 本家の票 ${s.votes}</p>
<div class="admin-actions">
${toggle}
${pages}
<form method="post" action="/admin/manga/purge-votes">${hidden}<button type="submit" class="danger">本家の票を消す</button></form>
<form method="post" action="/admin/manga/purge-all">${hidden}<button type="submit" class="danger">話のページごと全部消す</button></form>
</div>
</li>`;
          })
          .join("\n")}</ul>`;
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>漫画の取得元 | メタグモ</title>
<meta name="robots" content="noindex">
<style>${PAGE_CSS}${SITE_CSS}${css}</style>
</head>
<body>
<main class="app-shell">
${siteHeader(null)}
<section class="entity-hero"><div><h1>漫画の取得元</h1><p>配信サイトから求めがあった・規約が変わった時に、その取得元の本家の感想を止める・消すところです。「話のページごと全部消す」は元に戻せません。</p></div></section>
<section class="prose-panel"><div class="facts-panel">
${notice}
${list}
</div></section>
<section class="prose-panel"><div class="facts-panel">
<h2>作品ごとの取り下げ</h2>
<p class="admin-meta">取り下げの求めが来たら、ここで本家の票を消して止め、手元の分は collector の <code>node src/takedown.mjs work 取得元 作品の番号</code> で消します（手順は collector/README.md）。</p>
${renderWorks(works)}
</div></section>
<section class="prose-panel"><div class="facts-panel">
<h2>ページにしなかった話</h2>
<p class="admin-meta">おまけ・イラスト・単行本の告知と見て除いた話です（新しい順に ${SKIPPED_LIST_LIMIT} 件まで）。本編が混ざっていたら、ここでページにします。</p>
${renderSkipped(skipped)}
</div></section>
<section class="prose-panel"><div class="facts-panel">
<h2>画面で読んだ感想の傾向を入れる</h2>
<p class="admin-meta">このサーバーは本家のコメント欄を読みません。運営の PC の収集の道具（collector）か人が画面で読み、タグごとの件数だけをここで入れます。入れた票は本家の感想の票（BOT の印つき）として出どころ付きで載り、上の「本家の票を消す」で取得元ごと消せます。</p>
${renderManualForm(targets)}
</div></section>
</main>
</body>
</html>`;
}
