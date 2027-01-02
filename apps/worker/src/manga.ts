// 漫画の区画（D-021）の表まわり: 公式 RSS から話のページを作る・話と作品を引く・出どころを引く。
// 画面は manga-pages.ts、感想の分類は manga-comments.ts、毎日の流れは cron.ts。

import type { Env } from "./index";
import { notHidden } from "./reports";

/**
 * 話のページに最初から置くタグ。話をまたいで同じ、小さな固定の語彙（本家の感想もこの中へ分ける）。
 * 批判の 2 つと「その他」は 2026-12-13 に足した（Kira「苦情も何も全ての意見は我々が選別する必要はない」）。
 * 本家の感想は 1 コメント = 1 票で、どれにも当たらない感想も「その他」に入れて捨てない。足した分は migration 0009 で既存の話にも置く。
 */
export const TAG_VOCAB = [
  "神回",
  "熱い展開",
  "泣ける",
  "笑える",
  "尊い",
  "意外な展開",
  "不穏",
  "作画がすごい",
  "次が気になる",
  "展開が遅い",
  "設定に無理がある",
  "ありきたり",
  "その他",
] as const;
export type VocabTag = (typeof TAG_VOCAB)[number];

/**
 * 漫画の話のタグのうち、固定の語彙に無い物（その話だけのタグ・D-029 と、読者が足したタグ）。話の中身が分かることがあるので、
 * 票は同じに数えたまま、名前は折りたたみの中にだけ出す（2026-12-26）。
 */
export const isSpoilerTag = (text: string): boolean => !(TAG_VOCAB as readonly string[]).includes(text);

/** 公開から何日の間に RSS で見つけた話をページにするか。毎日回すので、取りこぼしの分だけ少し長めにする。 */
export const NEW_EPISODE_WINDOW_DAYS = 8;
/** 公開から何日後に本家の感想を読むか（Kira 決定 12-05: 一週間後）。 */
export const COMMENTS_DELAY_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface MangaSource {
  id: string;
  name: string;
  site_url: string;
  terms_url: string;
  terms_marker: string;
  comments_enabled: number;
  stopped_reason: string | null;
  /** 入っていれば、毎日の流れで話のページを作らない（/admin/manga の「話のページ作りを止める」「全部消す」）。 */
  pages_stopped_at: string | null;
}

export interface MangaWork {
  id: string;
  source_id: string;
  source_title_id: string;
  title: string;
  author: string | null;
  title_url: string;
  feed_url: string;
  /** 作品の行を作った時刻。D-034 で自動で入れた作品は、これより DISCOVER_WINDOW_DAYS 日前より古い話を作らない。 */
  created_at?: string;
}

export interface MangaEpisode {
  entity_id: string;
  work_id: string;
  source_episode_id: string;
  title: string;
  episode_url: string;
  published_at: string;
  comments_due_at: string;
  comments_done_at: string | null;
}

export interface FeedItem {
  title: string;
  link: string;
  guid: string;
  publishedAt: string;
  author: string | null;
}

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXml(s: string): string {
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(s);
  if (cdata) return cdata[1].trim();
  return s
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, k: string) => XML_ENTITIES[k])
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .trim();
}

export const field = (block: string, name: string): string | null => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(block);
  return m ? decodeXml(m[1]) : null;
};

/**
 * RSS 2.0 の item を読む（マガポケの作品ごとの feed.xml の形）。
 * 欠けている item（題・リンク・guid・日時のどれか）と、日時が読めない item は飛ばす。
 */
export function parseFeed(xml: string): FeedItem[] {
  const items: FeedItem[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const block = m[1];
    const title = field(block, "title");
    const link = field(block, "link");
    const guid = field(block, "guid");
    const pub = field(block, "pubDate");
    if (!title || !link || !guid || !pub) continue;
    const time = Date.parse(pub);
    if (Number.isNaN(time)) continue;
    items.push({ title, link, guid, publishedAt: new Date(time).toISOString(), author: field(block, "author") });
  }
  return items;
}

/** 話でない item（単行本の宣伝話・休載のお知らせ。2026-12-05 に本物の RSS で両方を見た）か。 */
export const isPromoItem = (item: FeedItem) => /宣伝|休載|お知らせ/.test(item.title);

/** 日本時間の日付（2026年12月3日）。 */
export function jstDate(iso: string): string {
  const d = new Date(Date.parse(iso) + 9 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
}

export const episodePath = (workId: string, episodeId: string) =>
  `/manga/${encodeURIComponent(workId)}/${encodeURIComponent(episodeId)}`;
export const workPath = (workId: string) => `/manga/${encodeURIComponent(workId)}`;

/** 作品の題＋話の題。読切は 2 つが同じなので 1 度だけ書く。 */
export const episodeFullTitle = (workTitle: string, episodeTitle: string): string =>
  workTitle === episodeTitle ? workTitle : `${workTitle} ${episodeTitle}`;

/** 【】の無い題の頭の「第N話」「第N章」（サンデーうぇぶり。「379. 第369話 …」のように通し番号が先に付く作品もある）。無ければ null。 */
export const leadingEpisodeNumber = (title: string): string | null =>
  /^(?:\d{1,4}\.\s*)?(第[\d０-９]{1,4}[話章])/.exec(title.trim())?.[1] ?? null;

/** 話のページの中の、コメント欄の位置（票の出どころのリンク）。collector/src/labels.mjs と同じ。 */
export const commentAnchor = (sourceId: string): string => (sourceId === "webry" ? "#episode-comment" : "#comment");

/** 話のページの entities.id。取得元と話の番号から決める（同じ話を二度作らない）。 */
export const episodeEntityId = (work: MangaWork, item: FeedItem) => `${work.source_id}-${item.guid}`;

/**
 * 1 話分のページを作る（entities・公式のファクト・固定の語彙のタグ・manga_episodes）。
 * 既にあれば何もしない（false）。
 */
export async function createEpisode(env: Env, source: MangaSource, work: MangaWork, item: FeedItem): Promise<boolean> {
  const entityId = episodeEntityId(work, item);
  const exists = await env.DB.prepare("SELECT 1 AS x FROM manga_episodes WHERE work_id = ? AND source_episode_id = ?")
    .bind(work.id, item.guid)
    .first();
  if (exists) return false;
  const author = work.author ?? item.author;
  const day = jstDate(item.publishedAt);
  const title = episodeFullTitle(work.title, item.title);
  const by = `${work.title}${author ? `（${author}）` : ""}`;
  const summary = `${item.title === work.title ? by : `${by}の${item.title}`}。${source.name}で${day}に公開。`;
  const due = new Date(Date.parse(item.publishedAt) + COMMENTS_DELAY_DAYS * DAY_MS).toISOString();
  const stmts = [
    env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES (?, ?, ?)").bind(entityId, title, summary),
    env.DB.prepare(
      "INSERT INTO facts (id, entity_id, content, source_url, source_type, status) VALUES (?, ?, ?, ?, '公式', 'approved')",
    ).bind(crypto.randomUUID(), entityId, `${source.name}で${day}に公開された。`, item.link),
    ...TAG_VOCAB.map((tag) =>
      env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, ?, ?)").bind(crypto.randomUUID(), entityId, tag),
    ),
    env.DB.prepare(
      `INSERT INTO manga_episodes (entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(entityId, work.id, item.guid, item.title, item.link, item.publishedAt, due),
    env.DB.prepare(
      "INSERT INTO history (id, action, target_type, target_id, details) VALUES (?, 'create', 'entity', ?, ?)",
    ).bind(crypto.randomUUID(), entityId, JSON.stringify({ by: "manga-feed", source: source.id, url: item.link })),
  ];
  if (work.author === null && item.author) {
    stmts.push(env.DB.prepare("UPDATE manga_works SET author = ? WHERE id = ?").bind(item.author, work.id));
  }
  await env.DB.batch(stmts);
  return true;
}

/** RSS の item のうち、ページにする話（窓の中・未来でない・宣伝でない）。 */
export function freshItems(items: FeedItem[], now: Date, windowDays: number): FeedItem[] {
  const since = now.getTime() - windowDays * DAY_MS;
  return items.filter((item) => {
    const t = Date.parse(item.publishedAt);
    return t >= since && t <= now.getTime() && !isPromoItem(item);
  });
}

/**
 * RSS から読んだ話（parseFeed）から、公開して間もない話のページを作る。作った数を返す。
 * 古い話は作らない（初回に過去の全話を作らないため）。宣伝の item も作らない。
 */
export async function ingestFeed(
  env: Env,
  source: MangaSource,
  work: MangaWork,
  items: FeedItem[],
  now: Date,
  windowDays = NEW_EPISODE_WINDOW_DAYS,
): Promise<number> {
  // 作品を入れた日の DISCOVER_WINDOW_DAYS 日前より古い話は作らない（D-034。入れた翌日に 8 日の窓で数日前の話をまとめて作らない）。
  const createdMs = work.created_at ? Date.parse(work.created_at) : NaN;
  const floored =
    Number.isNaN(createdMs) || createdMs > now.getTime()
      ? windowDays
      : Math.min(windowDays, (now.getTime() - createdMs) / DAY_MS + DISCOVER_WINDOW_DAYS);
  const days = floored;
  let created = 0;
  for (const item of freshItems(items, now, days)) {
    if (await createEpisode(env, source, work, item)) created++;
  }
  return created;
}

/**
 * まだ登録していない作品を見つけた時に、話を拾う窓（D-034・2026-12-16）。
 * 取得元の全作品を毎日見るので、初回に 8 日分（数百話）を一度に作らないよう短くする。1 日取りこぼしても翌日に拾える。
 */
export const DISCOVER_WINDOW_DAYS = 2;

/** 取得元の連載一覧で見つけた作品（まだ manga_works に無いかもしれない）。 */
export interface DiscoveredWork {
  source_title_id: string;
  title: string;
  title_url: string;
  feed_url: string;
}

export const MGPK_SERIES_URL = "https://pocket.shonenmagazine.com/series";

/**
 * マガポケの連載一覧（/series。月〜日の欄）から作品を拾う（D-034）。同じ作品が 2 つの曜日の欄にあれば 1 つにまとめる。
 * 作品ごとの RSS は mgpk-cdn の static/rss/<先頭の 0 を除いた番号>/feed.xml（D-021 の 10 作品と同じ形）。
 * 一覧のリンクは最新話ではなく第 1 話などを指すので、新しい話の有無は RSS で見る（2026-12-16 に確認）。
 */
export function parseMgpkSeries(html: string): DiscoveredWork[] {
  const seen = new Map<string, DiscoveredWork>();
  for (const m of html.matchAll(/<li class="c-series-items__item"[\s\S]*?<\/li>/g)) {
    const id = /href="\/title\/(\d{5})\//.exec(m[0])?.[1];
    const title = /class="c-series-item__ttl">([^<]*)</.exec(m[0])?.[1];
    if (!id || !title || seen.has(id)) continue;
    seen.set(id, {
      source_title_id: id,
      title: decodeXml(title),
      title_url: `https://pocket.shonenmagazine.com/title/${id}`,
      feed_url: `https://mgpk-cdn.magazinepocket.com/static/rss/${Number(id)}/feed.xml`,
    });
  }
  return [...seen.values()];
}

/** 見つけた作品を manga_works に入れて返す（既にあればそれを返す）。id は「取得元-作品の番号」。 */
export async function registerWork(env: Env, source: MangaSource, d: DiscoveredWork, now: Date): Promise<MangaWork> {
  const id = `${source.id}-${d.source_title_id}`;
  await env.DB.prepare(
    "INSERT OR IGNORE INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, source.id, d.source_title_id, d.title, d.title_url, d.feed_url, now.toISOString())
    .run();
  const work = await env.DB.prepare(
    "SELECT id, source_id, source_title_id, title, author, title_url, feed_url, created_at FROM manga_works WHERE source_id = ? AND source_title_id = ?",
  )
    .bind(source.id, d.source_title_id)
    .first<MangaWork>();
  if (!work) throw new Error(`作品 ${id} を入れられなかった`);
  return work;
}

export async function listSources(env: Env): Promise<MangaSource[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, name, site_url, terms_url, terms_marker, comments_enabled, stopped_reason, pages_stopped_at FROM manga_sources ORDER BY id",
  ).all<MangaSource>();
  return results;
}

export async function listWorks(env: Env): Promise<MangaWork[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, source_id, source_title_id, title, author, title_url, feed_url, created_at FROM manga_works ORDER BY created_at, id",
  ).all<MangaWork>();
  return results;
}

export async function getWork(env: Env, id: string): Promise<MangaWork | null> {
  return env.DB.prepare(
    "SELECT id, source_id, source_title_id, title, author, title_url, feed_url FROM manga_works WHERE id = ?",
  )
    .bind(id)
    .first<MangaWork>();
}

const EPISODE_COLS =
  "entity_id, work_id, source_episode_id, title, episode_url, published_at, comments_due_at, comments_done_at";

/** 本家の票が来ないまま、話をサイトの中に出すまでの日数（D-038）。 */
export const UNVOTED_LIST_AFTER_DAYS = 3;

/**
 * 話をサイトの中（一覧・前後の話・フィード・検索）に出してよいかの SQL の条件。a は manga_episodes の別名（D-038、2026-12-21）。
 * 出すのは、本家の票が入った話（= 検索に載る話）か、作ってから UNVOTED_LIST_AFTER_DAYS 日たっても票が来ない話だけ。
 * それまでの話も URL を開けば見られる（noindex のまま）が、サイトの中からはリンクしない。
 * 理由: 話のページは票が入るまで noindex で、Google が最初に来た時にそれを見ると除外したまま来直さない
 * （12-05 に作った第229話などは 12-06 に除外されて、票が入った後も 15 日来ていない）。リンクが無ければ、最初に見られるのは票の入った後になる。
 */
export function listedEpisodeSql(a: string): string {
  return `(EXISTS (SELECT 1 FROM vote_imports li WHERE li.entity_id = ${a}.entity_id)
    OR ${a}.created_at <= ${unvotedListCutoffSql})`;
}

/** この日時より前に作った話は、票が無くても出す。 */
export const unvotedListCutoffSql = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${UNVOTED_LIST_AFTER_DAYS} days')`;

export async function getEpisodeByEntity(env: Env, entityId: string): Promise<MangaEpisode | null> {
  return env.DB.prepare(`SELECT ${EPISODE_COLS} FROM manga_episodes WHERE entity_id = ?`)
    .bind(entityId)
    .first<MangaEpisode>();
}

export async function getEpisode(env: Env, workId: string, episodeId: string): Promise<MangaEpisode | null> {
  return env.DB.prepare(`SELECT ${EPISODE_COLS} FROM manga_episodes WHERE work_id = ? AND source_episode_id = ?`)
    .bind(workId, episodeId)
    .first<MangaEpisode>();
}

export async function listEpisodes(env: Env, workId: string): Promise<MangaEpisode[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${EPISODE_COLS} FROM manga_episodes e WHERE work_id = ? AND ${listedEpisodeSql("e")}
      ORDER BY published_at DESC, source_episode_id DESC`,
  )
    .bind(workId)
    .all<MangaEpisode>();
  return results;
}

export interface RecentEpisode extends MangaEpisode {
  work_title: string;
}

/**
 * 新着の話（公開の新しい順）。votedOnly は票が 1 つ以上ある話だけ（トップの「漫画の新しい話」。
 * 2026-12-17 Kira「トップの表示はコメントが入ったものにしたい」。D-034 で感想の入る前の話のページが毎日並ぶため）。
 */
export async function listRecentEpisodes(env: Env, limit: number, opts: { votedOnly?: boolean } = {}): Promise<RecentEpisode[]> {
  const voted = opts.votedOnly
    ? "AND EXISTS (SELECT 1 FROM tags t JOIN votes v ON v.tag_id = t.id WHERE t.entity_id = e.entity_id)"
    : "";
  const { results } = await env.DB.prepare(
    `SELECT ${EPISODE_COLS.split(", ").map((c) => `e.${c}`).join(", ")}, w.title AS work_title
       FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id
      WHERE ${listedEpisodeSql("e")} ${voted}
      ORDER BY e.published_at DESC, e.entity_id LIMIT ?`,
  )
    .bind(limit)
    .all<RecentEpisode>();
  return results;
}

/** 話ごとの票の総数と、タグごとの票（多い順）。トップのカードと「いちばん票の多い話」に使う（2026-12-13 点検 ⑥）。 */
export interface EpisodeVotes {
  total: number;
  /** count = up + down。 */
  tags: { text: string; count: number; up: number; down: number }[];
}

/** 指定した話のページの票を、通報で隠れていないタグだけ数える。 */
export async function episodeVotes(env: Env, entityIds: string[]): Promise<Map<string, EpisodeVotes>> {
  const map = new Map<string, EpisodeVotes>();
  if (entityIds.length === 0) return map;
  const { results } = await env.DB.prepare(
    `SELECT t.entity_id, t.tag_text, COUNT(*) AS n, SUM(v.vote_type = 'up') AS up
       FROM tags t JOIN votes v ON v.tag_id = t.id
      WHERE t.entity_id IN (SELECT value FROM json_each(?)) AND ${notHidden("tag", "t.id")}
      GROUP BY t.id ORDER BY n DESC, t.tag_text`,
  )
    .bind(JSON.stringify(entityIds)) // 1 文に渡せる値は 100 個までなので、配列を 1 つの値で渡す
    .all<{ entity_id: string; tag_text: string; n: number; up: number }>();
  for (const r of results) {
    const e = map.get(r.entity_id) ?? { total: 0, tags: [] };
    e.total += r.n;
    e.tags.push({ text: r.tag_text, count: r.n, up: r.up, down: r.n - r.up });
    map.set(r.entity_id, e);
  }
  return map;
}

export interface MangaTotals {
  works: number;
  episodes: number;
  votes: number;
  /** 票のいちばん多い話（票が 1 つも無ければ null）。 */
  top: (RecentEpisode & EpisodeVotes) | null;
}

/** 話の数・話のページの票の総数・いちばん票の多い話。 */
export async function mangaTotals(env: Env): Promise<MangaTotals> {
  const counts = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM manga_works) AS works, (SELECT COUNT(*) FROM manga_episodes) AS episodes,
            (SELECT COUNT(*) FROM votes v JOIN tags t ON t.id = v.tag_id JOIN manga_episodes m ON m.entity_id = t.entity_id
              WHERE ${notHidden("tag", "t.id")}) AS votes`,
  ).first<{ works: number; episodes: number; votes: number }>();
  const topRow = await env.DB.prepare(
    `SELECT t.entity_id FROM tags t JOIN votes v ON v.tag_id = t.id JOIN manga_episodes m ON m.entity_id = t.entity_id
      WHERE ${notHidden("tag", "t.id")}
      GROUP BY t.entity_id ORDER BY COUNT(*) DESC, MAX(m.published_at) DESC LIMIT 1`,
  ).first<{ entity_id: string }>();
  let top: MangaTotals["top"] = null;
  if (topRow) {
    const episode = await env.DB.prepare(
      `SELECT ${EPISODE_COLS.split(", ").map((c) => `e.${c}`).join(", ")}, w.title AS work_title
         FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id WHERE e.entity_id = ?`,
    )
      .bind(topRow.entity_id)
      .first<RecentEpisode>();
    const votes = (await episodeVotes(env, [topRow.entity_id])).get(topRow.entity_id);
    if (episode && votes) top = { ...episode, ...votes };
  }
  return { works: counts?.works ?? 0, episodes: counts?.episodes ?? 0, votes: counts?.votes ?? 0, top };
}

export interface VoteImport {
  id: string;
  source_id: string;
  source_name: string;
  source_url: string;
  method: string;
  model: string;
  sample_size: number;
  total_comments: number | null;
  votes: number;
  fetched_at: string;
}

export async function listImports(env: Env, entityId: string): Promise<VoteImport[]> {
  const { results } = await env.DB.prepare(
    `SELECT i.id, i.source_id, s.name AS source_name, i.source_url, i.method, i.model, i.sample_size,
            i.total_comments, i.votes, i.fetched_at
       FROM vote_imports i JOIN manga_sources s ON s.id = i.source_id
      WHERE i.entity_id = ? ORDER BY i.fetched_at`,
  )
    .bind(entityId)
    .all<VoteImport>();
  return results;
}
