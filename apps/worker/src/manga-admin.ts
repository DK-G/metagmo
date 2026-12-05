// 漫画の取得元を止める・消すページ（/admin/manga。D-021・12-05 Kira 決定「問題になったらその取得元の分を全部消す」）。
// 守りは /admin/reports と同じ（Cloudflare Access。admin.ts の handleAdmin が入口で確かめる）。
//   - 止める / 再開する: 本家の感想の取り込み（comments_enabled）を切り替える。話のページ作りは続く。
//   - 本家の票を消す: その取得元の vote_imports と、そこから来た票を全部消す。話のページは残す。
//   - 全部消す: 本家の票に加えて、その取得元の作品・話のページ（ファクト・タグ・人の票ごと）を消し、取り込みも止める。

import type { Env } from "./index";
import { escapeHtml } from "./escape";
import { PAGE_CSS } from "./page-css";
import { SITE_CSS } from "./site-pages";

export interface SourceStats {
  id: string;
  name: string;
  comments_enabled: number;
  stopped_reason: string | null;
  works: number;
  episodes: number;
  imports: number;
  votes: number;
}

export async function listSourceStats(env: Env): Promise<SourceStats[]> {
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.name, s.comments_enabled, s.stopped_reason,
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

/** その取得元の本家の票と出どころを全部消す。票は外部キーに頼らず先に消す。話の感想の取得は「済み」を戻さない（再取得しない）。 */
export async function purgeSourceVotes(env: Env, sourceId: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM votes WHERE import_id IN (SELECT id FROM vote_imports WHERE source_id = ?)").bind(sourceId),
    env.DB.prepare("DELETE FROM vote_imports WHERE source_id = ?").bind(sourceId),
  ]);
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
    env.DB.prepare("UPDATE manga_sources SET comments_enabled = 0, stopped_reason = ? WHERE id = ?").bind(
      `${new Date().toISOString()} 管理のページで全部消した`,
      sourceId,
    ),
  ]);
}

const NOTICES: Record<string, string> = {
  enabled: "本家の感想の取り込みを再開しました。",
  disabled: "本家の感想の取り込みを止めました。",
  "purge-votes": "その取得元の本家の票を消しました。",
  "purge-all": "その取得元の分を全部消しました。",
};

export function renderMangaAdmin(sources: SourceStats[], done: string | null, css: string): string {
  const notice = done && NOTICES[done] ? `<p class="admin-notice" role="status">${NOTICES[done]}</p>` : "";
  const list =
    sources.length === 0
      ? `<p class="empty-state">取得元はまだありません。</p>`
      : `<ul class="admin-list">${sources
          .map((s) => {
            const hidden = `<input type="hidden" name="source" value="${escapeHtml(s.id)}">`;
            const toggle = s.comments_enabled
              ? `<form method="post" action="/admin/manga/disable">${hidden}<button type="submit">本家の感想を止める</button></form>`
              : `<form method="post" action="/admin/manga/enable">${hidden}<button type="submit">本家の感想を再開する</button></form>`;
            return `<li class="admin-item">
<p><strong>${escapeHtml(s.name)}</strong>（${escapeHtml(s.id)}）・本家の感想: ${s.comments_enabled ? "取り込む" : "止めている"}</p>
${s.stopped_reason ? `<p class="admin-meta">止めた理由: ${escapeHtml(s.stopped_reason)}</p>` : ""}
<p class="admin-meta">作品 ${s.works} ・ 話 ${s.episodes} ・ 取り込み ${s.imports} 回 ・ 本家の票 ${s.votes}</p>
<div class="admin-actions">
${toggle}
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
<header class="topbar"><a class="brand" href="/" aria-label="メタグモ ホーム"><span class="brand-mark">M</span><span>メタグモ</span></a></header>
<section class="entity-hero"><div><h1>漫画の取得元</h1><p>配信サイトから求めがあった・規約が変わった時に、その取得元の本家の感想を止める・消すところです。「話のページごと全部消す」は元に戻せません。</p></div></section>
<section class="prose-panel"><div class="facts-panel">
${notice}
${list}
</div></section>
</main>
</body>
</html>`;
}
