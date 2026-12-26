// 「この話だけの感想」の折りたたみと、読者の動作の回数（2026-12-26。spec.md §1 の仮想客を確かめるため）。
// 読む前の人は公式へのリンクを、読み終えた人は折りたたみを押す、という見立てを数で確かめる。

import { escapeHtml } from "./escape";
import type { Env } from "./index";
import { isBotUserAgent, isCloudNetwork, jstDay } from "./related";

export type EventPlace = "work" | "episode";

/** 折りたたみ。中身は検索結果の抜粋にも出さない（data-nosnippet）。JS なしで開ける。 */
export function renderSpoilerFold(count: number, inner: string, open = false): string {
  if (count === 0) return "";
  return `<div data-nosnippet><details class="spoiler-fold" data-count="spoiler"${open ? " open" : ""}><summary>この話だけの感想 ${count} 種類<small>ネタバレを含むことがあります</small></summary>
${inner}
</details></div>`;
}

export const SPOILER_FOLD_CSS = `
.spoiler-fold { margin: 12px 0; border: 1px solid var(--line); border-radius: 8px; }
.spoiler-fold > summary { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; min-height: 44px; padding: 6px 12px; font-size: 15px; font-weight: 800; cursor: pointer; list-style: none; }
.spoiler-fold > summary::-webkit-details-marker { display: none; }
.spoiler-fold > summary::after { content: "▾"; margin-left: auto; font-size: 12px; }
.spoiler-fold[open] > summary::after { content: "▴"; }
.spoiler-fold > summary small { color: var(--muted); font-size: 12.5px; font-weight: 400; }
.spoiler-fold > :not(summary) { margin-inline: 12px; }
.spoiler-fold > .mini-rows { margin-bottom: 12px; }
`;

/** 数える script。data-count の付いたリンクと折りたたみを見る。数える通信が失敗しても、ページの動きは変わらない。 */
export function readerEventScript(place: EventPlace, workId: string): string {
  const base = escapeHtml(`/${place}/${encodeURIComponent(workId)}`);
  return `<script>
(() => {
  const test = new URLSearchParams(location.search).get("count_test") === "1" ? "/test" : "";
  const send = (event) => fetch("/event-count/" + event + "${base}" + test, {
    method: "POST", credentials: "omit", keepalive: true
  }).catch(() => {});
  for (const a of document.querySelectorAll('a[data-count="read"]')) {
    a.addEventListener("click", () => send("read"));
    a.addEventListener("auxclick", (e) => { if (e.button === 1) send("read"); });
  }
  for (const d of document.querySelectorAll('details[data-count="spoiler"]:not([open])')) {
    d.addEventListener("toggle", () => send("spoiler"), { once: true });
  }
})();
</script>`;
}

/** `POST /event-count/<動作>/<置き場所>/<作品>[/test]`。同じサイトのページから、実在する作品の分だけを 1 回足す。 */
export async function readerEvent(request: Request, env: Env, now = new Date()): Promise<Response> {
  const url = new URL(request.url);
  const m = /^\/event-count\/(read|spoiler)\/(work|episode)\/([a-z0-9][a-z0-9-]*)(\/test)?$/.exec(url.pathname);
  if (!m || request.method !== "POST") return new Response(null, { status: 404 });
  if (
    request.headers.get("Origin") !== url.origin ||
    isBotUserAgent(request.headers.get("User-Agent")) ||
    isCloudNetwork(request.cf?.asn)
  ) {
    return new Response(null, { status: 403 });
  }
  const res = await env.DB.prepare(
    `INSERT INTO reader_events (day, event, place, work_id, testing, n)
     SELECT ?1, ?2, ?3, id, ?5, 1 FROM manga_works WHERE id = ?4
     ON CONFLICT (day, event, place, work_id, testing) DO UPDATE SET n = n + 1`,
  )
    .bind(jstDay(now), m[1], m[2], m[3], m[4] ? 1 : 0)
    .run();
  return new Response(null, { status: res.meta.changes ? 204 : 404, headers: { "Cache-Control": "no-store" } });
}
