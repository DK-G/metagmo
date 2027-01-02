// 通報で隠れたタグ・ファクトを確かめて戻す・消すページ（Q-021 の残り・D-019）。
// 守りは Worker の外の Cloudflare Access（Zero Trust・メールのワンタイムコード）に任せ、ここは画面を置くだけ。
// コードに鍵・合言葉は持たない。多層の守りとして、Access を通った要求に付く `Cf-Access-Jwt-Assertion` ヘッダーが
// 無い要求は 403 にする（ADMIN_REQUIRE_ACCESS が "0" のときだけ外す＝手元とテスト）。
// JWT の署名は今回は検証しない（理由は README「通報で隠れたものを戻す・消す」）。

import type { Env } from "./index";
import { escapeHtml } from "./page";
import { PAGE_CSS } from "./page-css";
import { siteHeader } from "./site-shell";
import { listSkipped, restoreSkipped } from "./skipped";
import { HIDE_THRESHOLD, type ReportTarget } from "./reports";
import { SITE_CSS } from "./site-pages";
import {
  listManualTargets,
  blockWorkComments,
  listSourceStats,
  listWorkStats,
  unblockWorkComments,
  parseManualForm,
  purgeSourceAll,
  purgeSourceVotes,
  recordManualImport,
  renderMangaAdmin,
  setCommentsEnabled,
  setPagesStopped,
} from "./manga-admin";

export interface HiddenItem {
  type: ReportTarget;
  id: string;
  entity_id: string;
  entity_title: string;
  body: string;
  reports: number;
  first_reported_at: string;
}

/** 戻していない通報が HIDE_THRESHOLD 件以上ある対象（＝今 /p/:id と集計から隠れているもの）。最初の通報が古い順。 */
export async function listHidden(env: Env): Promise<HiddenItem[]> {
  const { results } = await env.DB.prepare(
    `SELECT r.target_type AS type, r.target_id AS id, e.id AS entity_id, e.title AS entity_title,
            COALESCE(t.tag_text, f.content) AS body, COUNT(*) AS reports, MIN(r.created_at) AS first_reported_at
       FROM reports r
       LEFT JOIN tags t ON r.target_type = 'tag' AND t.id = r.target_id
       LEFT JOIN facts f ON r.target_type = 'fact' AND f.id = r.target_id
       JOIN entities e ON e.id = COALESCE(t.entity_id, f.entity_id)
      WHERE r.cleared_at IS NULL
      GROUP BY r.target_type, r.target_id
     HAVING COUNT(*) >= ?
      ORDER BY first_reported_at, r.target_type, r.target_id`,
  )
    .bind(HIDE_THRESHOLD)
    .all<HiddenItem>();
  return results;
}

/** 戻す: 戻していない通報に cleared_at を入れる（README の SQL と同じ効果）。戻した後、同じ接続元はもう一度通報できない。 */
export async function clearReports(env: Env, type: ReportTarget, id: string): Promise<void> {
  await env.DB.prepare(
    "UPDATE reports SET cleared_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE target_type = ? AND target_id = ? AND cleared_at IS NULL",
  )
    .bind(type, id)
    .run();
}

/**
 * 消す: 対象の行を消す（README の SQL と同じ）。タグの票は表の ON DELETE CASCADE で一緒に消える。
 * ファクトの出典は同じ行の列なので一緒に消える。通報の行は記録として残す（対象が無いので一覧には出ない）。
 */
export async function deleteTarget(env: Env, type: ReportTarget, id: string): Promise<void> {
  const table = type === "tag" ? "tags" : "facts";
  await env.DB.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(id).run();
}

const ADMIN_CSS = `
.admin-list { display: grid; gap: 12px; padding: 0; margin: 0; list-style: none; }
.admin-item { padding: 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
.admin-item p { margin: 4px 0; overflow-wrap: anywhere; }
.admin-meta { color: var(--muted); font-size: 14px; }
.admin-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.admin-actions form { margin: 0; }
.admin-actions button { min-height: 38px; padding: 0 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-2); color: var(--ink); font-weight: 800; white-space: nowrap; cursor: pointer; }
.admin-actions .danger { border-color: var(--red); color: var(--red); background: var(--surface); }
.admin-notice { padding: 10px 12px; border-radius: 8px; background: var(--surface-2); }
`;

const NOTICES: Record<string, string> = {
  cleared: "戻しました。ページと集計に再び出ます。",
  deleted: "消しました。",
};

const TYPE_LABEL: Record<ReportTarget, string> = { tag: "タグ", fact: "ファクト" };

function renderAdmin(items: HiddenItem[], done: string | null): string {
  const notice = done && NOTICES[done] ? `<p class="admin-notice" role="status">${NOTICES[done]}</p>` : "";
  const list =
    items.length === 0
      ? `<p class="empty-state">隠れているものはありません。</p>`
      : `<ul class="admin-list">${items
          .map((it) => {
            const target = `${it.type}:${it.id}`;
            const hidden = `<input type="hidden" name="target" value="${escapeHtml(target)}">`;
            return `<li class="admin-item">
<p class="admin-meta">${TYPE_LABEL[it.type]} ・ <a href="/p/${encodeURIComponent(it.entity_id)}">${escapeHtml(it.entity_title)}</a></p>
<p>${escapeHtml(it.body)}</p>
<p class="admin-meta">通報 ${it.reports} 件 ・ 最初の通報 ${escapeHtml(it.first_reported_at)}</p>
<div class="admin-actions">
<form method="post" action="/admin/reports/clear">${hidden}<button type="submit">戻す</button></form>
<form method="post" action="/admin/reports/delete">${hidden}<button type="submit" class="danger">消す</button></form>
</div>
</li>`;
          })
          .join("\n")}</ul>`;
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>通報で隠れたもの | メタグモ</title>
<meta name="robots" content="noindex">
<style>${PAGE_CSS}${SITE_CSS}${ADMIN_CSS}</style>
</head>
<body>
<main class="app-shell">
${siteHeader(null)}
<section class="entity-hero"><div><h1>通報で隠れたもの</h1><p>別々の接続元から ${HIDE_THRESHOLD} 件以上の通報があり、ページと集計から隠れているタグ・ファクトです。確かめて、問題が無ければ「戻す」、荒らしなら「消す」。</p></div></section>
<section class="prose-panel"><div class="facts-panel">
${notice}
${list}
</div></section>
</main>
</body>
</html>`;
}

const html = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex", "Cache-Control": "no-store" },
  });

const text = (body: string, status: number, extra: Record<string, string> = {}) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex", ...extra } });

/** Access を通ったか（多層の守り）。ADMIN_REQUIRE_ACCESS が "0" のときだけ外す。値が無いときも守る側に倒す。 */
function accessOk(request: Request, env: Env): boolean {
  if (env.ADMIN_REQUIRE_ACCESS === "0") return true;
  return (request.headers.get("Cf-Access-Jwt-Assertion") ?? "") !== "";
}

/** 別のサイトから送らせる書き込み（CSRF）を断る。Origin が付いていて、自分と違えば false。 */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("Origin");
  return origin === null || origin === new URL(request.url).origin;
}

/** `/admin/*` の入口。`index.ts` から呼ぶ。 */
export async function handleAdmin(request: Request, env: Env, pathname: string): Promise<Response> {
  if (!accessOk(request, env)) return text("forbidden", 403);

  const path = pathname.replace(/\/+$/, "");
  if (path === "/admin/reports") {
    if (request.method !== "GET") return text("method not allowed", 405, { Allow: "GET" });
    const done = new URL(request.url).searchParams.get("done");
    return html(renderAdmin(await listHidden(env), done));
  }

  const action = /^\/admin\/reports\/(clear|delete)$/.exec(path);
  if (action) {
    if (request.method !== "POST") return text("method not allowed", 405, { Allow: "POST" });
    if (!sameOrigin(request)) return text("forbidden", 403);
    const form = await request.formData().catch(() => null);
    const raw = form?.get("target");
    const m = /^(tag|fact):(.+)$/.exec(typeof raw === "string" ? raw : "");
    if (!m) return text("bad request", 400);
    const type = m[1] as ReportTarget;
    if (action[1] === "clear") await clearReports(env, type, m[2]);
    else await deleteTarget(env, type, m[2]);
    const done = action[1] === "clear" ? "cleared" : "deleted";
    return new Response(null, { status: 303, headers: { Location: `/admin/reports?done=${done}` } });
  }

  if (path === "/admin/manga") {
    if (request.method !== "GET") return text("method not allowed", 405, { Allow: "GET" });
    const done = new URL(request.url).searchParams.get("done");
    return html(renderMangaAdmin(await listSourceStats(env), await listWorkStats(env), done, ADMIN_CSS, await listManualTargets(env), null, await listSkipped(env)));
  }

  if (path === "/admin/manga/manual") {
    if (request.method !== "POST") return text("method not allowed", 405, { Allow: "POST" });
    if (!sameOrigin(request)) return text("forbidden", 403);
    const form = await request.formData().catch(() => null);
    const input = form ? parseManualForm(form) : "フォームを読めませんでした";
    const fail = async (msg: string, status: number) =>
      html(renderMangaAdmin(await listSourceStats(env), await listWorkStats(env), null, ADMIN_CSS, await listManualTargets(env), msg, await listSkipped(env)), status);
    if (typeof input === "string") return fail(input, 400);
    const votes = await recordManualImport(env, input, new Date());
    if (votes === null) return fail("その話は無いか、もう感想が入っています", 400);
    return new Response(null, { status: 303, headers: { Location: "/admin/manga?done=manual" } });
  }

  if (path === "/admin/manga/restore-episode") {
    if (request.method !== "POST") return text("method not allowed", 405, { Allow: "POST" });
    if (!sameOrigin(request)) return text("forbidden", 403);
    const form = await request.formData().catch(() => null);
    const ok = await restoreSkipped(env, String(form?.get("source") ?? ""), String(form?.get("episode") ?? ""), new Date());
    if (!ok) return text("bad request", 400);
    return new Response(null, { status: 303, headers: { Location: "/admin/manga?done=restored" } });
  }

  const workOp = /^\/admin\/manga\/(block-work|unblock-work)$/.exec(path);
  if (workOp) {
    if (request.method !== "POST") return text("method not allowed", 405, { Allow: "POST" });
    if (!sameOrigin(request)) return text("forbidden", 403);
    const raw = (await request.formData().catch(() => null))?.get("work");
    const workId = typeof raw === "string" ? raw : "";
    if (!(await env.DB.prepare("SELECT 1 AS x FROM manga_works WHERE id = ?").bind(workId).first())) return text("bad request", 400);
    if (workOp[1] === "block-work") await blockWorkComments(env, workId, new Date());
    else await unblockWorkComments(env, workId);
    return new Response(null, { status: 303, headers: { Location: `/admin/manga?done=${workOp[1]}` } });
  }

  const manga = /^\/admin\/manga\/(enable|disable|stop-pages|start-pages|purge-votes|purge-all)$/.exec(path);
  if (manga) {
    if (request.method !== "POST") return text("method not allowed", 405, { Allow: "POST" });
    if (!sameOrigin(request)) return text("forbidden", 403);
    const form = await request.formData().catch(() => null);
    const raw = form?.get("source");
    const sourceId = typeof raw === "string" ? raw : "";
    const exists = await env.DB.prepare("SELECT 1 AS x FROM manga_sources WHERE id = ?").bind(sourceId).first();
    if (!exists) return text("bad request", 400);
    const op = manga[1];
    if (op === "enable" || op === "disable") await setCommentsEnabled(env, sourceId, op === "enable");
    else if (op === "stop-pages" || op === "start-pages") await setPagesStopped(env, sourceId, op === "stop-pages");
    else if (op === "purge-votes") await purgeSourceVotes(env, sourceId);
    else await purgeSourceAll(env, sourceId);
    const done = op === "enable" ? "enabled" : op === "disable" ? "disabled" : op;
    return new Response(null, { status: 303, headers: { Location: `/admin/manga?done=${done}` } });
  }

  return text("not found", 404);
}
