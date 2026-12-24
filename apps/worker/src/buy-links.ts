import { escapeHtml } from "./escape";
import type { Env } from "./index";
import { isBotUserAgent, isCloudNetwork, jstDay } from "./related";

export type BuyPlace = "work" | "episode";
export type BuyEnv = Pick<Env, "AMAZON_ASSOCIATE_TAG" | "RAKUTEN_AFFILIATE_ID">;

/**
 * 単行本を探すリンク（広告）と、押された回数を数える script。紹介の ID が無い取得先は出さない（ID の無い素のリンクも置かない）。
 * リンクは店への直リンクのまま（中継の URL を挟まない）。数える通信が失敗しても、リンクはふつうに開く。
 */
export function buyAnchors(work: { id: string; title: string }, place: BuyPlace, env: BuyEnv): string {
  const links: string[] = [];
  const amazonTag = env.AMAZON_ASSOCIATE_TAG?.trim();
  const rakutenId = env.RAKUTEN_AFFILIATE_ID?.trim();
  if (amazonTag) {
    const url = `https://www.amazon.co.jp/s?k=${encodeURIComponent(work.title)}&i=stripbooks&tag=${encodeURIComponent(amazonTag)}`;
    links.push(`<a href="${escapeHtml(url)}" data-buy="amazon" rel="sponsored noopener" target="_blank">Amazon で単行本を探す</a>`);
  }
  if (rakutenId) {
    const search = `https://books.rakuten.co.jp/search?sitem=${encodeURIComponent(work.title)}`;
    const url = `https://hb.afl.rakuten.co.jp/hgc/${encodeURIComponent(rakutenId)}/?pc=${encodeURIComponent(search)}`;
    links.push(`<a href="${escapeHtml(url)}" data-buy="rakuten" rel="sponsored noopener" target="_blank">楽天ブックスで単行本を探す</a>`);
  }
  if (links.length === 0) return "";
  // auxclick は中ボタン（新しいタブで開く）。右クリックは数えない。
  return `${links.join("")}<script>
(() => {
  const test = new URLSearchParams(location.search).get("buy_test") === "1" ? "/test" : "";
  for (const a of document.querySelectorAll("a[data-buy]")) {
    const send = () => fetch("/buy-count/" + a.dataset.buy + "/${place}/${encodeURIComponent(work.id)}" + test, {
      method: "POST", credentials: "omit", keepalive: true
    }).catch(() => {});
    a.addEventListener("click", send);
    a.addEventListener("auxclick", (e) => { if (e.button === 1) send(); });
  }
})();
</script>`;
}

/** `POST /buy-count/<店>/<置き場所>/<作品>[/test]`。同じサイトのページから、実在する作品の分だけを 1 回足す。 */
export async function buyClickEvent(request: Request, env: Env, now = new Date()): Promise<Response> {
  const url = new URL(request.url);
  const m = /^\/buy-count\/(amazon|rakuten)\/(work|episode)\/([a-z0-9][a-z0-9-]*)(\/test)?$/.exec(url.pathname);
  if (!m || request.method !== "POST") return new Response(null, { status: 404 });
  if (
    request.headers.get("Origin") !== url.origin ||
    isBotUserAgent(request.headers.get("User-Agent")) ||
    isCloudNetwork(request.cf?.asn)
  ) {
    return new Response(null, { status: 403 });
  }
  const res = await env.DB.prepare(
    `INSERT INTO buy_clicks (day, store, place, work_id, testing, n)
     SELECT ?1, ?2, ?3, id, ?5, 1 FROM manga_works WHERE id = ?4
     ON CONFLICT (day, store, place, work_id, testing) DO UPDATE SET n = n + 1`,
  )
    .bind(jstDay(now), m[1], m[2], m[3], m[4] ? 1 : 0)
    .run();
  return new Response(null, { status: res.meta.changes ? 204 : 404, headers: { "Cache-Control": "no-store" } });
}
