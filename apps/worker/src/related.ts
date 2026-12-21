// Q-024 サイト内の周回（2026-12-05 Kira）: 各ページの下に、ほかのページへのおすすめを出す。
//   (a) 作品でしばる: 話のページに前の話・次の話と、同じ作品のほかの新しい話。
//   (b) 作者でしばる: 同じ作者のほかの作品（話のページと作品のページ）。
//   (c) 「ほかの人はこんなページも見ています」: 同じ日に同じ人が見たページの組を数える（page_views、migration 0007）。
// (c) の人の見分け方（Kira 決定 12-05）: cookie は使わない。接続元 IP を、日付つきで秘密鍵 IP_HASH_KEY の HMAC に
// 置き換えた値だけを残す。日が変わると値も変わるので、日をまたいで同じ人を追えない。クローラーは記録しない。

import type { Env } from "./index";
import { escapeHtml } from "./escape";
import { hashIp } from "./guard";
import { episodePath, listedEpisodeSql, workPath, type MangaEpisode, type MangaWork } from "./manga";

/** 「ほかの人は」に出すのは、別の人（日ごとに別に数える）が何人以上いっしょに見た組か。 */
export const CO_VIEW_MIN = 3;
/** 「ほかの人は」で数える期間（日）。 */
export const CO_VIEW_DAYS = 30;
/** 閲覧の記録を残す日数。毎日の Cron で、これより古い行を消す。 */
export const VIEW_RETENTION_DAYS = 90;
/** 帯ごとに出す数の上限。 */
const RELATED_LIMIT = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export const RELATED_CSS = `
.related { max-width: 1160px; margin: 0 auto 24px; padding: 0 clamp(18px, 4vw, 40px); display: grid; gap: 14px; }
.related-block { padding: 14px 16px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface); }
.related-block h2 { margin: 0 0 8px; font-size: 16px; }
.related-block ul { margin: 0; padding-left: 1.2em; }
.related-block li { margin: 6px 0; overflow-wrap: anywhere; }
.related-block li a { text-decoration: none; }
.related-block li a:hover { text-decoration: underline; }
.related-block .note { margin: 6px 0 0; color: var(--muted); font-size: 13px; }
.episode-nav { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px 16px; font-weight: 800; }
.episode-nav a { overflow-wrap: anywhere; }
`;

/** 日本時間の日付（YYYY-MM-DD）。閲覧の記録の日の区切りに使う。 */
export function jstDay(now: Date): string {
  return new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

// ---- (a) 作品でしばる ----

export interface EpisodeNeighbors {
  prev: MangaEpisode | null;
  next: MangaEpisode | null;
  others: MangaEpisode[];
}

const EP_COLS = "entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at, comments_done_at";

/** 同じ作品の前の話・次の話（公開日の順。同じ日時なら話の番号の順）と、そのほかの新しい話。 */
export async function episodeNeighbors(env: Env, episode: MangaEpisode): Promise<EpisodeNeighbors> {
  const [prev, next, recent] = await Promise.all([
    env.DB.prepare(
      `SELECT ${EP_COLS} FROM manga_episodes e
        WHERE work_id = ?1 AND ${listedEpisodeSql("e")} AND (published_at < ?2 OR (published_at = ?2 AND source_episode_id < ?3))
        ORDER BY published_at DESC, source_episode_id DESC LIMIT 1`,
    )
      .bind(episode.work_id, episode.published_at, episode.source_episode_id)
      .first<MangaEpisode>(),
    env.DB.prepare(
      `SELECT ${EP_COLS} FROM manga_episodes e
        WHERE work_id = ?1 AND ${listedEpisodeSql("e")} AND (published_at > ?2 OR (published_at = ?2 AND source_episode_id > ?3))
        ORDER BY published_at, source_episode_id LIMIT 1`,
    )
      .bind(episode.work_id, episode.published_at, episode.source_episode_id)
      .first<MangaEpisode>(),
    env.DB.prepare(
      `SELECT ${EP_COLS} FROM manga_episodes e WHERE work_id = ? AND entity_id <> ? AND ${listedEpisodeSql("e")}
        ORDER BY published_at DESC, source_episode_id DESC LIMIT ?`,
    )
      .bind(episode.work_id, episode.entity_id, RELATED_LIMIT + 2)
      .all<MangaEpisode>(),
  ]);
  const shown = new Set([prev?.entity_id, next?.entity_id]);
  const others = recent.results.filter((e) => !shown.has(e.entity_id)).slice(0, RELATED_LIMIT);
  return { prev, next, others };
}

export function renderEpisodeNav(work: MangaWork, n: EpisodeNeighbors): string {
  if (!n.prev && !n.next && n.others.length === 0) return "";
  const link = (e: MangaEpisode) => `<a href="${episodePath(e.work_id, e.source_episode_id)}">${escapeHtml(e.title)}</a>`;
  const nav =
    n.prev || n.next
      ? `<p class="episode-nav"><span>${n.prev ? `← 前の話 ${link(n.prev)}` : ""}</span><span>${n.next ? `次の話 ${link(n.next)} →` : ""}</span></p>`
      : "";
  const others =
    n.others.length > 0
      ? `<ul>${n.others.map((e) => `<li>${link(e)}</li>`).join("")}</ul>`
      : "";
  return `<section class="related-block" aria-label="この作品の話">
<h2>${escapeHtml(work.title)} のほかの話</h2>
${nav}${others}
<p class="note"><a href="${workPath(work.id)}">話の一覧へ</a></p>
</section>`;
}

// ---- (b) 作者でしばる ----

// 作者欄は「作画/石沢庸介 原作/謙虚なサークル キャラクター原案/メル。」のように役と名前の連名のことがある
// （2026-12-05 のマガポケの RSS）。役の語を区切りに替えてから、空白・斜線・読点で分ける。長い語を先に当てる。
const ROLE_RE =
  /(?:キャラクター原案|キャラクターデザイン|ストーリー|シナリオ|ネーム|構成|脚本|原作|原案|作画|漫画|まんが|マンガ|イラスト|著者|作者|作|絵|著)\s*[/／:：]/g;

/** 作者欄から名前だけを取り出す（役の語は捨てる）。 */
export function authorNames(author: string | null): string[] {
  if (!author) return [];
  const names = author
    .replace(ROLE_RE, "\n")
    .split(/[\n\s/／、,，×&＆]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return [...new Set(names)];
}

export interface AuthorWork {
  work: MangaWork;
  /** 重なった名前。 */
  shared: string[];
  latest: MangaEpisode | null;
}

/** 名前が 1 つでも重なるほかの作品（作品の表は小さいので全部読んで突き合わせる）。 */
export async function sameAuthorWorks(env: Env, work: MangaWork): Promise<AuthorWork[]> {
  const mine = new Set(authorNames(work.author));
  if (mine.size === 0) return [];
  const { results } = await env.DB.prepare(
    "SELECT id, source_id, source_title_id, title, author, title_url, feed_url FROM manga_works WHERE id <> ? AND author IS NOT NULL",
  )
    .bind(work.id)
    .all<MangaWork>();
  const matched = results
    .map((w) => ({ work: w, shared: authorNames(w.author).filter((n) => mine.has(n)) }))
    .filter((m) => m.shared.length > 0)
    .slice(0, RELATED_LIMIT);
  return Promise.all(
    matched.map(async (m) => ({
      ...m,
      latest: await env.DB.prepare(
        `SELECT ${EP_COLS} FROM manga_episodes e WHERE work_id = ? AND ${listedEpisodeSql("e")}
          ORDER BY published_at DESC, source_episode_id DESC LIMIT 1`,
      )
        .bind(m.work.id)
        .first<MangaEpisode>(),
    })),
  );
}

export function renderSameAuthor(works: AuthorWork[]): string {
  if (works.length === 0) return "";
  const items = works
    .map(
      (w) =>
        `<li><a href="${workPath(w.work.id)}">${escapeHtml(w.work.title)}</a>（${escapeHtml(w.shared.join("・"))}）${
          w.latest
            ? ` — 新しい話: <a href="${episodePath(w.latest.work_id, w.latest.source_episode_id)}">${escapeHtml(w.latest.title)}</a>`
            : ""
        }</li>`,
    )
    .join("");
  return `<section class="related-block" aria-label="同じ作者の作品">
<h2>同じ作者の作品</h2>
<ul>${items}</ul>
</section>`;
}

// ---- (c) ほかの人はこんなページも見ています ----

// 記録しない User-Agent（検索サイト・SNS のカード取得・監視・自動の取得）。空の User-Agent も記録しない。
const BOT_UA = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|fetch|curl|wget|python|httpclient|headless|lighthouse|monitor|scan/i;

// 名乗らずに普通のブラウザを装う取得。2026-12-06 に本番の page_views 55 人中 54 人がこれだった:
// 2019 年の iPhone（iOS 13.2.3）の User-Agent を、Tencent Cloud などの IP から 1 ページずつ。
const FAKE_BROWSER_UA = /iPhone OS 13_2_3 like Mac OS X/;

export function isBotUserAgent(ua: string | null): boolean {
  return !ua || BOT_UA.test(ua) || FAKE_BROWSER_UA.test(ua);
}

// 人が直接つなぐことのまず無い、貸しサーバー・クラウドの AS 番号（Cloudflare が request.cf.asn に入れる）。
// ここからの閲覧は自動の取得とみなして記録しない。iCloud プライベートリレー（Akamai・Cloudflare・Fastly）は含めない。
const CLOUD_ASNS = new Set([
  45090, 132203, 132591, 133478, 137876, // Tencent Cloud
  45102, 37963, 24429, // Alibaba Cloud
  136907, 55990, // Huawei Cloud
  16509, 14618, // Amazon AWS
  396982, // Google Cloud
  8075, // Microsoft Azure
  31898, // Oracle Cloud
  14061, // DigitalOcean
  63949, // Akamai Connected Cloud（Linode）
  20473, // Vultr
  16276, // OVH
  24940, // Hetzner
  51167, // Contabo
  12876, // Scaleway
]);

export function isCloudNetwork(asn: unknown): boolean {
  return typeof asn === "number" && CLOUD_ASNS.has(asn);
}

/** その日だけ使う閲覧者の値。IP と日付を秘密鍵で HMAC し、先頭 32 桁だけ残す（票の値とは別の前置きで混ぜない）。 */
export async function dailyVisitor(key: string, ip: string, day: string): Promise<string> {
  return (await hashIp(key, `view:${day}:${ip}`)).slice(0, 32);
}

/**
 * ページを 1 回見たことを残す。同じ日・同じ人・同じページは 1 行（何度開いても同じ）。
 * 鍵・接続元が無い時と、クローラー・ブラウザを装う取得・クラウドからの接続は何もしない。記録に失敗してもページは返す。
 */
export async function recordView(request: Request, env: Env, entityId: string, now: Date): Promise<void> {
  if (request.method !== "GET") return;
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip || !env.IP_HASH_KEY || isBotUserAgent(request.headers.get("User-Agent"))) return;
  if (isCloudNetwork(request.cf?.asn)) return;
  const day = jstDay(now);
  try {
    const visitor = await dailyVisitor(env.IP_HASH_KEY, ip, day);
    await env.DB.prepare("INSERT OR IGNORE INTO page_views (day, visitor, entity_id) VALUES (?, ?, ?)")
      .bind(day, visitor, entityId)
      .run();
  } catch (e) {
    console.error("recordView failed", e instanceof Error ? e.message : String(e));
  }
}

export interface CoViewed {
  entity_id: string;
  title: string;
  viewers: number;
  work_id: string | null;
  source_episode_id: string | null;
}

/** このページを見た人が、同じ日に見たほかのページ（別の人が CO_VIEW_MIN 人以上のものだけ、多い順）。 */
export async function coViewed(env: Env, entityId: string, now: Date): Promise<CoViewed[]> {
  const since = jstDay(new Date(now.getTime() - CO_VIEW_DAYS * DAY_MS));
  const { results } = await env.DB.prepare(
    `SELECT b.entity_id, en.title, COUNT(*) AS viewers, me.work_id, me.source_episode_id
       FROM page_views a
       JOIN page_views b ON b.day = a.day AND b.visitor = a.visitor AND b.entity_id <> a.entity_id
       JOIN entities en ON en.id = b.entity_id
       LEFT JOIN manga_episodes me ON me.entity_id = b.entity_id
      WHERE a.entity_id = ?1 AND a.day >= ?2 AND (me.entity_id IS NULL OR ${listedEpisodeSql("me")})
      GROUP BY b.entity_id
     HAVING COUNT(*) >= ?3
      ORDER BY viewers DESC, b.entity_id
      LIMIT ?4`,
  )
    .bind(entityId, since, CO_VIEW_MIN, RELATED_LIMIT)
    .all<CoViewed>();
  return results;
}

export function renderCoViewed(items: CoViewed[]): string {
  if (items.length === 0) return "";
  const li = items
    .map((c) => {
      const href =
        c.work_id && c.source_episode_id ? episodePath(c.work_id, c.source_episode_id) : `/p/${encodeURIComponent(c.entity_id)}`;
      // 漫画の話のページの題は、作品名を含んでいる（createEpisode）。
      return `<li><a href="${href}">${escapeHtml(c.title)}</a></li>`;
    })
    .join("");
  return `<section class="related-block" aria-label="ほかの人が見たページ">
<h2>ほかの人はこんなページも見ています</h2>
<ul>${li}</ul>
<p class="note">このページを見た人が、同じ日に見たページです（${CO_VIEW_DAYS} 日の間に ${CO_VIEW_MIN} 人以上。<a href="/about#views">数え方</a>）。</p>
</section>`;
}

/** 古い閲覧の記録を消す（毎日の Cron）。消した行数を返す。 */
export async function purgeOldViews(env: Env, now: Date): Promise<number> {
  const before = jstDay(new Date(now.getTime() - VIEW_RETENTION_DAYS * DAY_MS));
  const res = await env.DB.prepare("DELETE FROM page_views WHERE day < ?").bind(before).run();
  return res.meta.changes ?? 0;
}

/** 帯をまとめる。どれも空なら何も出さない。 */
export function renderRelated(blocks: string[]): string {
  const body = blocks.filter((b) => b.length > 0).join("\n");
  return body ? `<div class="related">\n${body}\n</div>\n` : "";
}
