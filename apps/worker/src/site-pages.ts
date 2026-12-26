import { credit } from "./credit";
// 公開に要る脇のページ（Q-018）: 見出しつきの 404、/robots.txt、/sitemap.xml、/about、全ページ共通のフッター。
// 見た目は page-css.ts の部品（トップバー・ヒーロー・パネル）をそのまま使い、足すのはフッターと本文の余白だけ。

import type { Env } from "./index";
import { FEED_PATH } from "./feed";
import { escapeHtml } from "./page";
import { PAGE_CSS } from "./page-css";
import { episodePath, unvotedListCutoffSql, UNVOTED_LIST_AFTER_DAYS, workPath } from "./manga";
import { siteHeader, type NavKey } from "./site-shell";
import { AMAZON_DISCLOSURE } from "./manga-lead";
import { VIEW_KEYS } from "./views";

/** sitemap 1 枚に入れられる URL の上限（sitemaps.org の規約）。 */
export const SITEMAP_LIMIT = 50000;

/** 公開 HTML の短いキャッシュ（クローラー集中時の D1 負荷吸収）。 */
export const PUBLIC_HTML_CACHE = "public, max-age=60, stale-while-revalidate=300";

/** 全ページの `<head>` に置くファビコンのリンク。 */
export const FAVICON_LINK = `<link rel="icon" type="image/svg+xml" href="/favicon.svg">`;

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#181715"/><rect x="6" y="8" width="20" height="4" rx="2" fill="#2e7d52"/><rect x="6" y="14" width="14" height="4" rx="2" fill="#c83e2b"/><rect x="6" y="20" width="17" height="4" rx="2" fill="#f7f4ee"/></svg>`;

/** BreadcrumbList の JSON-LD（`</script>` 混入を防ぐため `<` をエスケープ）。 */
export function renderBreadcrumbJsonLd(items: { name: string; url: string }[]): string {
  const data = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}

/** 脇のページとフッターの CSS。`page.ts`・`home.ts` は `<style>` にこれを足す。 */
export const SITE_CSS = `
.site-footer {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  max-width: 1160px;
  margin-inline: auto;
  padding: 22px clamp(18px, 4vw, 40px) 32px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  font-size: 14px;
}

.new-page-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 38px;
  padding: 0 14px;
  border-radius: 8px;
  background: var(--ink);
  color: white;
  font-size: 14px;
  font-weight: 900;
  text-decoration: none;
}

.site-footer a {
  color: var(--muted);
}

.site-disclosure {
  flex-basis: 100%;
  font-size: 12px;
}

.nav-links .new-page-link {
  justify-content: center;
  background: var(--ink);
  color: var(--bg);
}

.nav-links .new-page-link:hover,
.nav-links .new-page-link[aria-current="page"] {
  background: #000;
  color: var(--bg);
  box-shadow: none;
}

.prose-panel {
  padding: 0 clamp(18px, 4vw, 56px) clamp(32px, 5vw, 56px);
}

.prose-panel .facts-panel {
  display: block;
  max-width: 760px;
}

.prose-panel h2 {
  margin: 22px 0 8px;
  font-size: 20px;
  line-height: 1.35;
}

.prose-panel h2:first-child {
  margin-top: 0;
}

.prose-panel p,
.prose-panel li {
  line-height: 1.75;
  overflow-wrap: anywhere;
}
`;

/** 「ページを作る」へのリンク（Q-016）。正本は site-shell.ts（ナビの中に置く）。 */
export { NEW_PAGE_LINK } from "./site-shell";

/** 全ページの末尾に置くフッター。 */
export const SITE_FOOTER = `<footer class="site-footer"><a href="/">ホーム</a><a href="/manga">漫画</a><a href="/about">メタグモについて</a><a href="/about#contact">連絡先・取り下げ</a><small class="site-disclosure">${AMAZON_DISCLOSURE}</small></footer>`;


function shell(opts: { title: string; heading: string; lead: string; body: string; canonical?: string; noindex?: boolean; nav?: NavKey }): string {
  const head = [
    `<title>${escapeHtml(opts.title)}</title>`,
    `<meta name="description" content="${escapeHtml(opts.lead)}">`,
    opts.canonical ? `<link rel="canonical" href="${escapeHtml(opts.canonical)}">` : "",
    opts.noindex ? `<meta name="robots" content="noindex">` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${FAVICON_LINK}
${head}
<style>${PAGE_CSS}${SITE_CSS}</style>
</head>
<body>
<main class="app-shell">
${siteHeader(opts.nav ?? null)}
<section class="entity-hero" id="top">
<div><h1>${escapeHtml(opts.heading)}</h1><p>${escapeHtml(opts.lead)}</p></div>
</section>
<section class="prose-panel">
<div class="facts-panel">
${opts.body}
</div>
</section>
${SITE_FOOTER}
</main>
</body>
</html>`;
}

const htmlResponse = (body: string, status = 200, cacheControl = "no-store") =>
  new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": cacheControl },
  });

/** 見出しつきの 404 の HTML。どの経路にも当たらない URL と、存在しない `/p/:id` に返す。 */
export function notFoundResponse(): Response {
  return htmlResponse(
    shell({
      title: "ページが見つかりません | メタグモ",
      heading: "ページが見つかりません",
      lead: "URL が間違っているか、ページが無くなっています。",
      body: `<p>トップの一覧から探せます。</p>
<p><a href="/">トップへ戻る</a></p>`,
      noindex: true,
    }),
    404,
  );
}

const methodNotAllowed = () => new Response("method not allowed", { status: 405, headers: { Allow: "GET" } });

/** `/favicon.svg` と `/favicon.ico`。404 を出さずに長期キャッシュを返す。 */
export function handleFavicon(request: Request, kind: "svg" | "ico"): Response {
  if (request.method !== "GET") return methodNotAllowed();
  if (kind === "ico") {
    return new Response(null, { status: 204, headers: { "Cache-Control": "public, max-age=604800" } });
  }
  return new Response(FAVICON_SVG, {
    headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=604800" },
  });
}

/**
 * 視界の切り替え（views.ts の VIEW_KEYS）の付いた URL。1 ページに 54 通りあり、Google がこれを総当たりした
 * （2026-12-24 の Search Console で、noindex の除外 535 件のうち 512 件）。素の URL と同じページの見方違いなので読ませない。
 */
const VIEW_DISALLOW = VIEW_KEYS.map((key) => `Disallow: /*?*${key}=\n`).join("");

/** `/robots.txt`。全体をクロールしてよく、API・管理のページ（/admin/）・視界の切り替えの URL を外す。sitemap と feed の場所を書く。 */
export function handleRobots(request: Request): Response {
  if (request.method !== "GET") return methodNotAllowed();
  const sitemap = new URL("/sitemap.xml", request.url).toString();
  const feed = new URL(FEED_PATH, request.url).toString();
  const body = `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin/\n${VIEW_DISALLOW}\nSitemap: ${sitemap}\nSitemap: ${feed}\n`;
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}

const xmlEscape = (s: string) => escapeHtml(s).replace(/&#39;/g, "&apos;");

/** sitemap の lastmod（UTC の YYYY-MM-DD）。渡した時刻のうち一番新しい日を書く。どれも無ければ空。 */
function lastmodTag(...times: (string | null | undefined)[]): string {
  const days = times.map((t) => /^\d{4}-\d{2}-\d{2}/.exec(t ?? "")?.[0]).filter((d): d is string => d !== undefined);
  return days.length > 0 ? `<lastmod>${days.sort().at(-1)}</lastmod>` : "";
}

/**
 * `/sitemap.xml`。トップ・/about と、全ページの `/p/:id`（新しい順、全体で上限 5 万件）。
 * lastmod は「そのページの中身が最後に変わった日」を書く（2026-12-19。検索エンジンが更新に気づく手がかり）:
 *   - 作品のページと /manga: 新しい話が足された日か、本家の票が入った日の新しい方
 *     （作品のページは題に一番新しい話が入るので、話が足されるたびに変わる）。話が足されるのは、
 *     本家の票が入った時か、票が来ないまま 3 日たった時（D-038。作っただけの話は作品のページに出ない）。
 *   - 話のページ: 本家の票が最後に入った日（無ければ作った日）。
 */
export async function handleSitemap(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return methodNotAllowed();
  const loc = (path: string) => xmlEscape(new URL(path, request.url).toString());
  // 漫画の話のページは /manga/<作品>/<話> の形で、本家の感想の票が入った話だけ載せる（それまでは noindex）。
  // /manga と作品のページも載せる。作品のページに話が足されるのは、票が入った時か、票が来ないまま
  // UNVOTED_LIST_AFTER_DAYS 日たった時（D-038）。前者は voted_at、後者は episode_at（作った日時＋その日数）で表す。
  const { results: works } = await env.DB.prepare(
    `SELECT w.id,
            (SELECT MAX(strftime('%Y-%m-%dT%H:%M:%fZ', m.created_at, '+${UNVOTED_LIST_AFTER_DAYS} days')) FROM manga_episodes m
              WHERE m.work_id = w.id AND m.created_at <= ${unvotedListCutoffSql}
                AND NOT EXISTS (SELECT 1 FROM vote_imports i WHERE i.entity_id = m.entity_id)) AS episode_at,
            (SELECT MAX(i.created_at) FROM vote_imports i JOIN manga_episodes m ON m.entity_id = i.entity_id
              WHERE m.work_id = w.id) AS voted_at
       FROM manga_works w ORDER BY w.id`,
  ).all<{ id: string; episode_at: string | null; voted_at: string | null }>();
  const mangaTimes = works.flatMap((w) => [w.episode_at, w.voted_at]);
  const mangaFixed: string[] =
    works.length > 0
      ? [
          `<url><loc>${loc("/manga")}</loc>${lastmodTag(...mangaTimes)}</url>`,
          ...works.map((w) => `<url><loc>${loc(workPath(w.id))}</loc>${lastmodTag(w.episode_at, w.voted_at)}</url>`),
        ]
      : [];
  const fixedCount = 2 + mangaFixed.length;
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.created_at, m.work_id, m.source_episode_id,
            (SELECT MAX(i.created_at) FROM vote_imports i WHERE i.entity_id = e.id) AS voted_at
       FROM entities e LEFT JOIN manga_episodes m ON m.entity_id = e.id
      WHERE m.entity_id IS NULL OR EXISTS (SELECT 1 FROM vote_imports i WHERE i.entity_id = e.id)
      ORDER BY e.created_at DESC, e.id LIMIT ?`,
  )
    .bind(SITEMAP_LIMIT - fixedCount)
    .all<{ id: string; created_at: string; work_id: string | null; source_episode_id: string | null; voted_at: string | null }>();
  const homeLastmod = lastmodTag(...mangaTimes, ...results.flatMap((r) => [r.created_at, r.voted_at]));
  const fixed: string[] = [
    `<url><loc>${loc("/")}</loc>${homeLastmod}</url>`,
    `<url><loc>${loc("/about")}</loc></url>`,
    ...mangaFixed,
  ];
  const urls = [
    ...fixed,
    ...results.map((r) => {
      const path =
        r.work_id !== null && r.source_episode_id !== null
          ? episodePath(r.work_id, r.source_episode_id)
          : `/p/${encodeURIComponent(r.id)}`;
      return `<url><loc>${loc(path)}</loc>${lastmodTag(r.created_at, r.voted_at)}</url>`;
    }),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
  return new Response(body, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" },
  });
}

const ABOUT_BODY = `<h2>メタグモとは</h2>
<p>ひとつの話題について、確かめられる事実と、人それぞれの感想を分けて置くページです。感想はタグへの賛成・反対の票として集まり、その集まり方を帯の形で見られます。</p>

<h2>事実と感想の違い</h2>
<p><strong>事実</strong>には、内容を確かめられる出典のリンクが必要です。良い・悪いといった価値判断は書きません。</p>
<p><strong>感想</strong>は、その話題について感じたことをタグで表します。誰でもタグを足せて、誰でも賛成か反対の票を入れられます。</p>

<h2>視界の読み方</h2>
<p>ページの「視界」のボタンを押すと、同じタグが別の条件で数え直されます。</p>
<ul>
<li><strong>直近一週間</strong>（7日以内・7日より前）: 7 日以内の票だけ、または 7 日より前の票だけで数えます。</li>
<li><strong>合意</strong>: 賛成が 7 割以上のタグだけ、または反対が 7 割以上のタグだけを残します。</li>
<li><strong>論争</strong>: 賛成が 3〜7 割で割れているタグだけ、またはそうでない（決着がついた）タグだけを残します。</li>
<li><strong>本家の感想</strong>（本家を除く）: 運営が入れた票（配信サイトのコメントを分けた票と、呼び水の票）を除いて、このサイトで人が入れた票だけで数えます。</li>
</ul>
<p>合意と論争は、票が 3 票以上あるタグだけを数えます。</p>
<p>メタグモには、配信サイトのコメントを分けた票（下の「漫画のページと本家の感想の票」）や、話題が空のうちの呼び水として、運営が票を入れることがあります。運営が入れた票は隠さずに数え、人の票も入っているページでは「視界を変える」の「本家を除く」で除けます。ただし、除いても、その票を見て入った人の票は残ります。</p>
<p>タグの行の帯の長さは票の総数、帯の緑は賛成・赤は反対の割合です。行は票の多い順に並び、視界を押すと並びと帯の長さが変わります。「視界を変える」の表は同じタグの票を条件ごとに並べたもので、色が濃いほど、その条件の中で票の多いタグです。票がまだ無い条件と、全期間と同じ数になる条件は出しません。比べる条件が無いページでは、表ごと出ません。「詳しい図」では、全体の形が薄い枠で重なり、全体との差が見られます。</p>

<h2>接続元の記録について</h2>
<p>投票の重複と、短い時間に大量の書き込みが来るのを防ぐため、書き込みのたびに接続元の IP アドレスを使います。保存するのは、秘密の鍵を使って IP アドレスから作った置き換えの値（鍵つきのハッシュ）だけで、IP アドレスそのものは保存しません。置き換えの値から元の IP アドレスを読み戻すことはできず、同じ接続元かどうかを見分けるためだけに使います。</p>
<p>あわせて、機械による書き込みを防ぐために Cloudflare Turnstile の確認を使います。</p>

<h2>漫画のページと本家の感想の票</h2>
<p>漫画の話のページは、配信サイトの公式の更新情報（RSS）から運営が毎日作ります。公開日などの事実には公式のリンクを付け、タグは話をまたいで同じ語を使います。</p>
<p>話によっては、配信サイトの公開のコメント欄に寄せられたコメントを読み、このタグに分けて、<strong>本家の感想の票</strong>として入れることがあります。コメントは、ログインなしで誰でも開ける話のページから、間隔を空けて読みます。1 コメントは最大 1 票で、票の数を増やすことはしません。批判や苦情も選り分けずに数え、ほかのタグに当たらない感想は「その他」に入れます。数えないのは、作品と関係のない宣伝と、意味の取れないものだけです。コメントの本文と投稿者の名前はこのサイトに載せません。本文は、分けて数えるためだけに運営の手元に置きます。どこから・いつ・何件読んだかは各ページに載せ、元のコメント欄へリンクします。視界の「本家の感想」を「除く」にすると、このサイトで人が入れた票だけで見られます。</p>
<h2 id="contact">連絡先と取り下げの依頼</h2>
<p>配信サイト・出版社・作者の方、コメントを書いた方から取り下げの依頼があれば、対応します。<a href="mailto:hello@omotesite.com">hello@omotesite.com</a> へ、対象（サイト・作品・話のページの URL のどれか。コメントの場合はその本文の一部）を書いて送ってください。理由は書かなくてかまいません。</p>
<p>依頼を確認したら、このサイトに出している票と、運営の手元にあるコメントの両方から対象の分を消し、以後も読まないようにします。サイト全体・作品 1 つ・話 1 つ・コメント 1 件のどの単位でも受け付けます。そのほかのお問い合わせも同じ宛先です。</p>
<h2 id="views">閲覧の記録と「ほかの人はこんなページも見ています」</h2>
<p>ページの下の「ほかの人はこんなページも見ています」を出すため、ページが開かれるたびに、日付・ページ・その日だけ使う置き換えの値を記録します。置き換えの値は、接続元の IP アドレスと日付から秘密の鍵で作ったもので、IP アドレスそのものは保存しません。日が変わると同じ接続元でも別の値になるので、日をまたいで同じ人を追うことはできません。cookie は使いません。検索サイトなどの自動の訪問は記録しません。</p>
<p>同じ日に同じ置き換えの値で開かれたページどうしを組にして数え、30 日の間に 3 人以上（日が違えば別に数えます）が見た組だけを出します。記録は 90 日で消します。</p>
<p>開発者の紹介リンクがあるページの表示、リンクのクリック、紹介ページへの到着を、日付と掲載箇所ごとに数えます。この集計には Cookie や個人を識別する情報を保存しません。</p>
<p>単行本のリンクが押された回数を、日付・店・作品・ページの種類ごとに数えます。押した人を見分ける情報は保存しません。</p>
<p>公式の漫画のページへのリンクが押された回数と、「この話だけの感想」が開かれた回数を、日付・作品・ページの種類ごとに数えます。押した人を見分ける情報は保存しません。</p>
<p>単行本のリンクには広告（PR）があり、そこから買われると紹介料が入ることがあります。Amazonのアソシエイトとして、メタグモは適格販売により収入を得ています。</p>`;

/** `/about`。メタグモとは何か、ファクトとタグの違い、視界の読み方、接続元の記録（D-010）。 */
export function handleAbout(request: Request): Response {
  if (request.method !== "GET") return methodNotAllowed();
  return htmlResponse(
    shell({
      title: "メタグモについて | メタグモ",
      heading: "メタグモについて",
      lead: "事実と感想を分けて、タグの賛否で見え方を比べる仕組みの説明。",
      body: ABOUT_BODY + credit("about"),
      canonical: new URL("/about", request.url).toString(),
      nav: "about",
    }),
    200,
    "public, max-age=3600",
  );
}
