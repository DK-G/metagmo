import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker, { isOverloadedError } from "../src/index";
import { renderBreadcrumbJsonLd } from "../src/site-pages";
import { WRITE_HEADERS } from "./write-headers";

const BASE = "https://example.com";

const get = (path: string, init?: RequestInit) => SELF.fetch(`${BASE}${path}`, init);

async function newEntity(title: string) {
  const res = await SELF.fetch(`${BASE}/api/entities`, {
    method: "POST",
    headers: WRITE_HEADERS(),
    body: JSON.stringify({ title, summary: `${title}の要約。` }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { entity: { id: string } }).entity.id;
}

const HTML = "text/html; charset=utf-8";

describe("404 の HTML（Q-018 ①）", () => {
  it("どの経路にも当たらない URL は見出しつきの 404 の HTML", async () => {
    const res = await get("/no/such/path");
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type")).toBe(HTML);
    const html = await res.text();
    expect(html).toContain("<h1>ページが見つかりません</h1>");
    expect(html).toContain('<a href="/">トップへ戻る</a>');
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('href="/about"');
  });

  it("存在しない /p/:id と壊れた id も同じ 404 の HTML", async () => {
    for (const path of ["/p/no-such-page", "/p/%E0%A4%A"]) {
      const res = await get(path);
      expect(res.status).toBe(404);
      expect(res.headers.get("Content-Type")).toBe(HTML);
      expect(await res.text()).toContain("<h1>ページが見つかりません</h1>");
    }
  });

  it("API の 404 は JSON のまま", async () => {
    const res = await get("/api/no-such");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});

describe("/robots.txt（Q-018 ②）", () => {
  it("全体を許し、API を外し、sitemap の場所を書く", async () => {
    const res = await get("/robots.txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    const body = await res.text();
    expect(body).toContain("User-agent: *");
    expect(body).toContain("Disallow: /api/");
    expect(body).toContain(`Sitemap: ${BASE}/sitemap.xml`);
    expect(body).toContain(`Sitemap: ${BASE}/manga/feed.xml`);
    expect(res.headers.get("Cache-Control")).toContain("max-age=");
  });

  it("視界の切り替えの付いた URL は読ませず、素のページ・検索・外から付く値は止めない", async () => {
    const body = await (await get("/robots.txt")).text();
    const rules = [...body.matchAll(/^Disallow: (.+)$/gm)].map(
      (m) => new RegExp("^" + m[1].replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")),
    );
    const blocked = (path: string) => rules.some((r) => r.test(path));
    for (const q of ["?nobot=1", "?recent=2&consensus=2&controversy=2", "?consensus=1&nobot=1", "?utm_source=x&controversy=1"]) {
      expect(blocked(`/manga/mgpk-01153/447453${q}`), q).toBe(true);
    }
    for (const path of ["/", "/about", "/manga", "/manga/mgpk-01153", "/manga/mgpk-01153/447453", "/manga/mgpk-01153/447453?utm_source=x", "/manga/feed.xml", "/sitemap.xml"]) {
      expect(blocked(path), path).toBe(false);
    }
  });

  it("GET 以外は 405", async () => {
    expect((await get("/robots.txt", { method: "POST" })).status).toBe(405);
  });
});

describe("/sitemap.xml（Q-018 ②）", () => {
  it("トップ・/about と全ページの /p/:id を載せる", async () => {
    const a = await newEntity("サイトマップのページA");
    const b = await newEntity("サイトマップのページB");
    const res = await get("/sitemap.xml");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/xml; charset=utf-8");
    const xml = await res.text();
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain(`<loc>${BASE}/</loc><lastmod>`);
    expect(xml).toContain(`<loc>${BASE}/about</loc>`);
    expect(xml).toContain(`<loc>${BASE}/p/${a}</loc><lastmod>`);
    expect(xml).toContain(`<loc>${BASE}/p/${b}</loc><lastmod>`);
    expect(xml).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    expect(res.headers.get("Cache-Control")).toContain("max-age=");
  });

  it("GET 以外は 405", async () => {
    expect((await get("/sitemap.xml", { method: "POST" })).status).toBe(405);
  });
});

describe("/about（Q-018 ③）", () => {
  it("メタグモとは・ファクトとタグの違い・視界の読み方・接続元の記録を書く", async () => {
    const res = await get("/about");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe(HTML);
    const html = await res.text();
    expect(html).toContain("<h1>メタグモについて</h1>");
    expect(html).toContain("<h2>メタグモとは</h2>");
    expect(html).toContain("<h2>ファクトとタグの違い</h2>");
    expect(html).toContain("<h2>視界の読み方</h2>");
    expect(html).toContain("直近一週間");
    expect(html).toContain("合意");
    expect(html).toContain("論争");
    // D-010: 鍵つきのハッシュだけを保存し、生の IP は持たない
    expect(html).toContain("<h2>接続元の記録について</h2>");
    expect(html).toContain("鍵つきのハッシュ");
    expect(html).toContain("IP アドレスそのものは保存しません");
    // 2026-12-12: 取り下げの依頼の宛先と、本文を手元に置くこと
    expect(html).toContain('<h2 id="contact">連絡先と取り下げの依頼</h2>');
    expect(html).toContain('href="mailto:hello@omotesite.com"');
    expect(html).toContain("本文は、分けて数えるためだけに運営の手元に置きます");
    expect(html).not.toContain("コメントの本文は保存も表示もしません");
    expect(html).toContain(`<link rel="canonical" href="${BASE}/about">`);
  });

  it("GET 以外は 405", async () => {
    expect((await get("/about", { method: "POST" })).status).toBe(405);
  });
});

describe("フッターから /about へ（Q-018）", () => {
  it("トップと /p/:id のフッターに /about へのリンクがある", async () => {
    const id = await newEntity("フッターのページ");
    for (const path of ["/", `/p/${id}`]) {
      const html = await (await get(path)).text();
      expect(html).toMatch(/<footer class="site-footer">.*<a href="\/about">メタグモについて<\/a>.*<\/footer>/);
    }
  });
});

describe("/favicon.svg・/favicon.ico", () => {
  it("404 を返さず長期キャッシュ付きで応答し、HTML に link rel=icon が入る", async () => {
    const svg = await get("/favicon.svg");
    expect(svg.status).toBe(200);
    expect(svg.headers.get("Content-Type")).toContain("image/svg+xml");
    expect(svg.headers.get("Cache-Control")).toContain("max-age=604800");
    expect(await svg.text()).toContain("<svg ");

    const ico = await get("/favicon.ico");
    expect(ico.status).toBe(204);
    expect(ico.headers.get("Cache-Control")).toContain("max-age=604800");

    expect((await get("/favicon.ico", { method: "POST" })).status).toBe(405);

    const homeHtml = await (await get("/")).text();
    expect(homeHtml).toContain('<link rel="icon" type="image/svg+xml" href="/favicon.svg">');
  });
});

describe("BreadcrumbList JSON-LD と公開 HTML キャッシュ", () => {
  it("renderBreadcrumbJsonLd は </script> を安全にエスケープする", () => {
    const out = renderBreadcrumbJsonLd([{ name: "A</script><B>", url: `${BASE}/manga` }]);
    expect(out).not.toContain("</script><B>");
    expect(out).toContain("\\u003c/script>");
  });

  it("/manga・作品ページ・話ページに BreadcrumbList と公開キャッシュが付く", async () => {
    const now = "2026-12-20T00:00:00.000Z";
    const workId = `w-bc-${crypto.randomUUID().slice(0, 8)}`;
    const entityId = crypto.randomUUID();
    await env.DB.prepare("INSERT OR IGNORE INTO manga_sources (id, name, site_url, terms_url, terms_marker, comments_enabled) VALUES ('mgpk', 'マガポケ', 'https://pocket.shonenmagazine.com', 'https://pocket.shonenmagazine.com/terms', 'v1', 0)").run();
    await env.DB.prepare("INSERT INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url, created_at) VALUES (?, 'mgpk', ?, 'パンくず作品', 'https://example.com/w', 'https://example.com/f.xml', ?)").bind(workId, workId, now).run();
    await env.DB.prepare("INSERT INTO entities (id, title, summary, created_at) VALUES (?, 'パンくず作品 第1話', '要約', ?)").bind(entityId, now).run();
    await env.DB.prepare("INSERT INTO manga_episodes (entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at, created_at) VALUES (?, ?, 'ep1', '第1話', 'https://example.com/e1', ?, ?, ?)").bind(entityId, workId, now, now, now).run();

    for (const [path, expected] of [
      ["/manga", ["メタグモ", "漫画"]],
      [`/manga/${workId}`, ["メタグモ", "漫画", "パンくず作品"]],
      [`/manga/${workId}/ep1`, ["メタグモ", "漫画", "パンくず作品", "第1話"]],
    ] as const) {
      const res = await get(path);
      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toContain("max-age=60");
      const html = await res.text();
      const match = /<script type="application\/ld\+json">([^<]+)<\/script>/.exec(html);
      expect(match).not.toBeNull();
      const json = JSON.parse(match![1]) as { "@type": string; itemListElement: { name: string }[] };
      expect(json["@type"]).toBe("BreadcrumbList");
      expect(json.itemListElement.map((x) => x.name)).toEqual(expected);
    }

    const reported = await get(`/manga/${workId}/ep1?reported=1`);
    expect(reported.headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("D1 過負荷時の 503 応答", () => {
  it("isOverloadedError は過負荷系エラーだけを判定する", () => {
    expect(isOverloadedError(new Error("D1 DB is overloaded"))).toBe(true);
    expect(isOverloadedError(new Error("SQLITE_BUSY: database is locked"))).toBe(true);
    expect(isOverloadedError(new Error("syntax error"))).toBe(false);
  });

  it("D1 が過負荷例外を投げた時、HTML と API それぞれに 503 と Retry-After を返す", async () => {
    const fakeDb = {
      prepare: () => {
        throw new Error("D1 DB is overloaded");
      },
    } as unknown as D1Database;
    const overloadedEnv = { ...env, DB: fakeDb };

    const htmlRes = await worker.fetch(new Request(`${BASE}/`), overloadedEnv);
    expect(htmlRes.status).toBe(503);
    expect(htmlRes.headers.get("Retry-After")).toBe("5");
    expect(htmlRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await htmlRes.text()).toContain("アクセスが集中しています");

    const apiRes = await worker.fetch(new Request(`${BASE}/api/entities`), overloadedEnv);
    expect(apiRes.status).toBe(503);
    expect(apiRes.headers.get("Retry-After")).toBe("5");
    expect(await apiRes.json()).toEqual({ error: "service_unavailable" });
  });
});
