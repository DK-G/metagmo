import { creditEvent } from "./credit";
import { handleAdmin } from "./admin";
import { buyClickEvent } from "./buy-links";
import { readerEvent } from "./reader-events";
import { productionDeps, runDaily } from "./cron";
import { handleEpisodePage, handleMangaIndex, handleWorkPage } from "./manga-pages";
import { handleApi } from "./api";
import { FEED_PATH, handleFeed } from "./feed";
import { handleHome } from "./home";
import { handleFactForm, handleReportForm, handleTagForm, handleVoteForm } from "./form-routes";
import { handleNewPage } from "./new-page";
import { handlePage } from "./page";
import { handleAbout, handleFavicon, handleRobots, handleSitemap, notFoundResponse } from "./site-pages";

export interface Env {
  DB: D1Database;
  /** Turnstile の秘密鍵（`wrangler secret put TURNSTILE_SECRET_KEY`）。無いと書き込みは 503。 */
  TURNSTILE_SECRET_KEY?: string;
  /** 接続元 IP を HMAC する秘密鍵（`wrangler secret put IP_HASH_KEY`。Turnstile とは別の値）。無いと書き込みは 503。 */
  IP_HASH_KEY?: string;
  /** Turnstile のサイトキー（秘密でない。`wrangler.jsonc` の vars）。無いとフォームにウィジェットを置かない。 */
  TURNSTILE_SITE_KEY?: string;
  /** `/admin/*` で Cloudflare Access のヘッダーを要るか（Q-021 の残り）。"0" のときだけ外す（手元とテスト）。本番は "1"。 */
  ADMIN_REQUIRE_ACCESS?: string;
  /** 本家の感想を分類する Claude API の鍵（`wrangler secret put ANTHROPIC_API_KEY`）。無いと感想の取り込みは飛ばす。 */
  ANTHROPIC_API_KEY?: string;
  /** Amazon アソシエイトのトラッキング ID（`wrangler secret put AMAZON_ASSOCIATE_TAG`。持ち主の名前を含むのでリポジトリに書かない）。無ければ Amazon のボタンを出さない。 */
  AMAZON_ASSOCIATE_TAG?: string;
  /** 楽天アフィリエイトの ID（`wrangler secret put RAKUTEN_AFFILIATE_ID`）。無ければ楽天のボタンを出さない。 */
  RAKUTEN_AFFILIATE_ID?: string;
}

const safeDecode = (s: string): string | null => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};

/** D1 の一時的な過負荷例外か（Error 1101 の代わりに 503 を返す対象）。 */
export function isOverloadedError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /overloaded|SQLITE_BUSY/i.test(msg);
}

function serviceUnavailableResponse(pathname: string): Response {
  const headers = { "Retry-After": "5", "Cache-Control": "no-store" };
  if (pathname.startsWith("/api/")) {
    return Response.json({ error: "service_unavailable" }, { status: 503, headers });
  }
  return new Response(
    `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>混み合っています | メタグモ</title></head><body><h1>アクセスが集中しています</h1><p>数秒おいてから再読み込みしてください。</p><p><a href="/">トップへ戻る</a></p></body></html>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", ...headers } },
  );
}

async function route(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname.startsWith("/dk-count/")) return creditEvent(request, env);
  if (url.pathname.startsWith("/buy-count/")) return buyClickEvent(request, env);
  if (url.pathname.startsWith("/event-count/")) return readerEvent(request, env);

  if (request.method === "GET" && url.pathname === "/health") {
    const row = await env.DB.prepare("SELECT 1 AS ok").first<{ ok: number }>();
    return Response.json({ ok: row?.ok === 1 });
  }

  if (url.pathname === "/favicon.svg") return handleFavicon(request, "svg");
  if (url.pathname === "/favicon.ico") return handleFavicon(request, "ico");

  if (url.pathname.startsWith("/api/")) {
    return handleApi(request, env, url.pathname.slice("/api".length));
  }

  if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
    return handleAdmin(request, env, url.pathname);
  }

  if (url.pathname === "/") {
    return handleHome(request, env);
  }
  if (url.pathname === "/robots.txt") return handleRobots(request);
  if (url.pathname === "/sitemap.xml") return handleSitemap(request, env);
  if (url.pathname === "/about") return handleAbout(request);
  if (url.pathname === "/new") return handleNewPage(request, env);
  if (url.pathname === "/manga" || url.pathname === "/manga/") return handleMangaIndex(request, env);

  if (url.pathname === FEED_PATH) return handleFeed(request, env);

  const manga = /^\/manga\/([^/]+)(?:\/([^/]+))?\/?$/.exec(url.pathname);
  if (manga) {
    const workId = safeDecode(manga[1]);
    const episodeId = manga[2] === undefined ? undefined : safeDecode(manga[2]);
    if (workId === null || episodeId === null) return notFoundResponse();
    return episodeId === undefined ? handleWorkPage(request, env, workId) : handleEpisodePage(request, env, workId, episodeId);
  }

  const page = /^\/p\/([^/]+)\/?$/.exec(url.pathname);
  if (page) {
    let id: string;
    try {
      id = decodeURIComponent(page[1]);
    } catch {
      return notFoundResponse();
    }
    return handlePage(request, env, id);
  }

  const tagForm = /^\/p\/([^/]+)\/tags\/?$/.exec(url.pathname);
  if (tagForm) {
    const id = safeDecode(tagForm[1]);
    return id === null ? notFoundResponse() : handleTagForm(request, env, id);
  }

  const voteForm = /^\/p\/([^/]+)\/tags\/([^/]+)\/vote\/?$/.exec(url.pathname);
  if (voteForm) {
    const id = safeDecode(voteForm[1]);
    const tagId = safeDecode(voteForm[2]);
    return id === null || tagId === null ? notFoundResponse() : handleVoteForm(request, env, id, tagId);
  }

  const factForm = /^\/p\/([^/]+)\/facts\/?$/.exec(url.pathname);
  if (factForm) {
    const id = safeDecode(factForm[1]);
    return id === null ? notFoundResponse() : handleFactForm(request, env, id);
  }

  const reportForm = /^\/p\/([^/]+)\/report\/?$/.exec(url.pathname);
  if (reportForm) {
    const id = safeDecode(reportForm[1]);
    return id === null ? notFoundResponse() : handleReportForm(request, env, id);
  }

  return notFoundResponse();
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      return await route(request, env, url);
    } catch (e) {
      if (isOverloadedError(e)) return serviceUnavailableResponse(url.pathname);
      throw e;
    }
  },

  // 毎日の流れ（漫画の話のページを作る・一週間後に本家の感想を票にする）。cron.ts。
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runDaily(env, new Date(controller.scheduledTime), productionDeps()).then((report) =>
        console.log(JSON.stringify({ cron: controller.cron, ...report })),
      ),
    );
  },
} satisfies ExportedHandler<Env>;
