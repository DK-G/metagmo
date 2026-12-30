// マガポケ（講談社）の読み方。話の一覧は公式の RSS から取り、コメントは話のページの画面から読む。
// コメントはページの JS が署名つきの要求で読み込む。その署名は真似ない（12-05 の決定のまま）。
// 普通にページを開けば画面に出るので、画面に出た文字だけを読む（2026-12-12 に確認。ログイン不要）。
// コメント欄のタブは「いいね順」（既定）と「投稿順」。いいね順には、いいねが 0 件のコメントが出ない
// （2026-12-13 に確認: 薫る花 第208話は投稿順 952 件 = いいね 1 以上 668 件＋0 件 284 件、いいね順は 668 件で止まる）。
// なので投稿順のタブに切り替えてから読む。

import { createHash } from "node:crypto";
import { clickMore, textUntilStable } from "./reader.mjs";
import { parseCount, relativeDate } from "./policy.mjs";

const ITEM = "#comment .p-episode-comment-tab-content.is-selected li.p-episode-comment-tab-content__item";
const TAB = "#comment .p-episode-comment-tab__link";

const unescapeXml = (s) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").trim();

/** RSS の本文 → 話の一覧（宣伝・休載のお知らせは除く。Worker の isPromoItem と同じ）。 */
export function parseFeed(xml, seriesId) {
  const channel = /<channel>[\s\S]*?<title>([\s\S]*?)<\/title>/.exec(xml)?.[1] ?? "";
  const seriesTitle = unescapeXml(channel).replace(/^マガポケ（([\s\S]*)）$/, "$1");
  const pick = (item, tag) => unescapeXml(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(item)?.[1] ?? "");
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
    .map(([, item]) => ({ title: pick(item, "title"), url: pick(item, "link"), published: Date.parse(pick(item, "pubDate")) }))
    .filter((e) => /\/episode\/\d+$/.test(e.url) && Number.isFinite(e.published) && !/宣伝|休載|お知らせ/.test(e.title))
    .map((e) => ({ episodeId: e.url.split("/").pop(), title: e.title, url: e.url, publishedAt: new Date(e.published).toISOString(), seriesId, seriesTitle }));
}

export const mgpk = {
  id: "mgpk",
  name: "マガポケ",
  termsUrl: "https://pocket.shonenmagazine.com/article/terms_of_service",
  termsMarker: "2025年5月25日（現規約）",
  /** 投稿順で全部読む（2026-12-13 Kira「全件読んで」。それまではいいね順の上位 200 件）。--site も同じ（D-042。2,000 件は暴走を防ぐ安全弁）。 */
  maxComments: 2000,

  async listEpisodes(_page, work, userAgent) {
    const feed = `https://mgpk-cdn.magazinepocket.com/static/rss/${Number(work.seriesId)}/feed.xml`;
    const res = await fetch(feed, { headers: { "User-Agent": userAgent } });
    if (!res.ok) throw new Error(`RSS が ${res.status}: ${feed}`);
    return parseFeed(await res.text(), work.seriesId);
  },

  /** 開いている話のコメントを、投稿順で limits.maxComments 件まで読む。 */
  async readComments(page, limits) {
    const countText = await textUntilStable(page, ".p-episode__header-comment", /\(\d/);
    const commentTotal = parseCount(countText);
    // 0 件の話は「投稿順」のタブに触らない（タブが無いと下で止まり、その晩の残りの話まで読めなくなる）。
    if (commentTotal === 0) return { clicks: 0, buttonLeft: false, commentTotal, comments: [] };
    await page.locator("#comment").scrollIntoViewIfNeeded({ timeout: 8000 }).catch(() => {});
    const episodeId = page.url().split("/").pop().split(/[?#]/)[0];
    const now = Date.now();
    const byPost = page.locator(TAB, { hasText: "投稿順" }).first();
    if (!(await byPost.isVisible({ timeout: 8000 }).catch(() => false))) {
      throw new Error("コメント欄に「投稿順」のタブが無い（画面の作りが変わった可能性。いいね順だけでは いいね 0 件のコメントを読めない）");
    }
    await byPost.click({ timeout: 5000 });
    await page.waitForTimeout(limits.clickDelayMs);
    const r = await clickMore(page, {
      item: ITEM,
      more: page.locator("#comment .p-episode-comment-tab-content.is-selected .p-episode-comment-tab-content__more a"),
      limits,
    });
    const raw = await page.evaluate((sel) =>
      [...document.querySelectorAll(sel)].map((li) => ({
        uid: li.querySelector(".p-episode-comment-user__id-txt")?.textContent ?? "",
        text: li.querySelector(".p-episode-comment-tab-content__item-txt")?.textContent ?? "",
        likes: li.querySelector(".p-episode-comment-tab-content__item-like")?.textContent ?? "",
        date: li.querySelector(".p-episode-comment-tab-content__item-date")?.textContent ?? "",
      })), ITEM);
    const comments = raw.filter((c) => c.text.trim()).slice(0, limits.maxComments).map((c) => ({
      // 画面にコメントの番号が無いので、話・投稿者の ID・本文から作る（投稿者の ID そのものは残さない）。
      id: createHash("sha256").update(`${episodeId}\n${c.uid}\n${c.text}`).digest("hex").slice(0, 24),
      seq: null,
      body: c.text.trim(),
      likes: Number(c.likes.replace(/\D/g, "")) || 0,
      postedOn: relativeDate(c.date, now),
    }));
    return { ...r, commentTotal, comments };
  },
};
