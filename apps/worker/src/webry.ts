// サンデーうぇぶり（GigaViewer）の新しい話の見つけ方。
// サイト全体の公式 RSS（/rss。直近 約 7 日に出た全作品の話）を 1 回読み、作品の番号は連載一覧（/series）から引く。
// RSS には作品の題しか無いため。読切は連載一覧に無いので、題が見つからない時だけ読切の一覧（/series/oneshot）も読む。
// 作品ごとの RSS を全部読むマガポケ（1 日 約 650 回）と違い、1 日 2〜3 回で済む。

import { decodeXml, field, parseFeed, type DiscoveredWork, type FeedItem } from "./manga";
import { USER_AGENT } from "./manga-comments";

const SITE = "https://www.sunday-webry.com";
export const WEBRY_FEED_URL = `${SITE}/rss`;
export const WEBRY_SERIES_URL = `${SITE}/series`;
export const WEBRY_ONESHOT_URL = `${SITE}/series/oneshot`;

/** 作品ごとにまとめた新しい話。 */
export interface SiteFeedEntry {
  work: DiscoveredWork;
  items: FeedItem[];
  /** 本編でないのでページにしない話（skipped.ts が控える）。 */
  extras: FeedItem[];
}

export interface SiteFeedResult {
  entries: SiteFeedEntry[];
  /** 一覧に見つからず、番号の分からなかった作品の題。 */
  unknown: string[];
}

/** 本編の印。これがあれば、おまけの語があっても残す（「おまけ第22話」「番外編」など。迷ったら残す）。 */
const MAIN_STORY = /第\s*[\d０-９一二三四五六七八九十百]+\s*[話章回夜戦幕]|番外編|特別編|[前中後]編/;
/** おまけ・イラスト・単行本の告知。イラストは題の終わりにある時だけ（話の題の途中に出る語と分ける）。 */
const EXTRA = /おまけ|オマケ|イラスト(?:集)?[！!]*$|お年賀|(?:巻|コミックス|単行本).*発売|単行本\s*PR/;

/** 本編でなく、ページにしない話か（D-044・2027-01-02 Kira）。読切（作品の題と話の題が同じ）は残す。 */
export const isWebryExtra = (workTitle: string, title: string): boolean =>
  title !== workTitle && EXTRA.test(title) && !MAIN_STORY.test(title);

/** サイト全体の RSS → 作品の題ごとの話。guid は「sunday_webry:episode:<番号>」なので番号だけにする（話の URL の末尾と同じ）。 */
export function parseWebryFeed(xml: string): Map<string, FeedItem[]> {
  const byTitle = new Map<string, FeedItem[]>();
  for (const [block] of xml.matchAll(/<item>[\s\S]*?<\/item>/g)) {
    const item = parseFeed(block)[0];
    const title = field(block, "description");
    const id = item && /\/episode\/(\d+)$/.exec(item.link)?.[1];
    if (!item || !title || !id) continue;
    const list = byTitle.get(title) ?? [];
    list.push({ ...item, guid: id });
    byTitle.set(title, list);
  }
  return byTitle;
}

/**
 * 連載一覧・読切の一覧 → 題ごとの作品。作品の番号は作品の絵の URL に入っている。
 * GigaViewer に作品だけのページは無いので、公式のリンクは一覧と同じ「初めから」の話（話の一覧もそのページに出る）。
 */
export function parseWebrySeries(html: string): Map<string, DiscoveredWork> {
  const works = new Map<string, DiscoveredWork>();
  for (const [li] of html.matchAll(/<li class="webry-series-item[\s\S]*?<\/li>/g)) {
    const id = /%2Fpublic%2Fseries-[a-z-]+%2F(\d+)-/.exec(li)?.[1];
    const title = /class="[^"]*\bseries-title\b[^"]*">([^<]*)</.exec(li)?.[1];
    const url = /class="webry-series-item-link" href="(https:\/\/www\.sunday-webry\.com\/episode\/\d+)"/.exec(li)?.[1];
    if (!id || !title || !url) continue;
    const name = decodeXml(title);
    if (!works.has(name)) works.set(name, { source_title_id: id, title: name, title_url: url, feed_url: `${SITE}/rss/series/${id}` });
  }
  return works;
}

export async function webrySiteFeed(fetchFn: typeof fetch): Promise<SiteFeedResult> {
  const read = async (url: string) => {
    const res = await fetchFn(url, { headers: { "User-Agent": USER_AGENT } });
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return res.text();
  };
  const episodes = parseWebryFeed(await read(WEBRY_FEED_URL));
  // 形が変わって 1 つも読めない時に「新しい話なし」と見分けがつかなくなるのを避ける（この RSS は 7 日分あり、空にならない）。
  if (episodes.size === 0) throw new Error("RSS から話を 1 つも読めない（形が変わった可能性）");
  const works = parseWebrySeries(await read(WEBRY_SERIES_URL));
  if (works.size === 0) throw new Error("連載一覧から作品を 1 つも読めない（形が変わった可能性）");
  if ([...episodes.keys()].some((t) => !works.has(t))) {
    for (const [t, w] of parseWebrySeries(await read(WEBRY_ONESHOT_URL))) if (!works.has(t)) works.set(t, w);
  }
  const result: SiteFeedResult = { entries: [], unknown: [] };
  for (const [title, items] of episodes) {
    const work = works.get(title);
    if (work) {
      const isExtra = (i: FeedItem) => isWebryExtra(title, i.title);
      result.entries.push({ work, items: items.filter((i) => !isExtra(i)), extras: items.filter(isExtra) });
    } else result.unknown.push(title);
  }
  return result;
}
