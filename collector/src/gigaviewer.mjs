// GigaViewer（はてな）のサイトの読み方。今はサンデーうぇぶりだけ。
// 読み方は人と同じ: 話のページを開き、コメント欄の「もっと見る」を押して、画面に出た文字を読む。
// 裏の API を直接呼ばない（2026-12-11 Kira 決定。直接の呼び出しは Claude Code の自動判定にも止められた）。

import { createHash } from "node:crypto";
import { clickMore } from "./reader.mjs";
import { normalizeDate, parseCount } from "./policy.mjs";

/** 画面のコメント数のリンク（「応援コメントを見る(43)」の形）の文字。数が出なければ null。 */
async function readCountText(page) {
  // コメント数のリンクは最初「(-)」で、JS が後から数を入れる。出なくても先へ進む（数は null）。
  await page
    .waitForFunction(() => [...document.querySelectorAll('a[href*="#episode-comment"]')].some((a) => /\(\d/.test(a.textContent)), null, { timeout: 8000 })
    .catch(() => {});
  return page.evaluate(() => [...document.querySelectorAll('a[href*="#episode-comment"]')].find((a) => /\(\d/.test(a.textContent))?.textContent ?? null);
}

/** 開いた話のページから、話の情報（ページに埋め込まれた #episode-json）を読む。 */
async function readEpisodeMeta(page) {
  await page.waitForSelector("#episode-json", { state: "attached", timeout: 15000 });
  const meta = await page.evaluate(() => {
    const el = document.getElementById("episode-json");
    const rp = JSON.parse(el.getAttribute("data-value")).readableProduct;
    return {
      episodeId: String(rp.id),
      title: rp.title,
      publishedAt: rp.publishedAt,
      prevUrl: rp.prevReadableProductUri || null,
      nextUrl: rp.nextReadableProductUri || null,
      seriesId: rp.series ? String(rp.series.id) : null,
      seriesTitle: rp.series ? rp.series.title : null,
      url: rp.permalink || location.href.split("#")[0],
    };
  });
  return { ...meta, commentTotal: parseCount(await readCountText(page)) };
}

const ITEM = '#episode-comment li[class*="EpisodeAppComment-module--item--"]';

/** コメント欄を最後まで開いて、出ているコメントを全部読む（いいねの多い順。0 件の物も最後まで出る）。 */
async function readAllComments(page, limits) {
  // --site（本番の話）は readMeta を通らないので、画面の件数はここで読む。
  const commentTotal = parseCount(await readCountText(page));
  if (commentTotal === 0) return { clicks: 0, buttonLeft: false, commentTotal, comments: [] };
  await page.locator("#episode-comment").scrollIntoViewIfNeeded({ timeout: 8000 }).catch(() => {});
  const episodeId = page.url().split("/").pop().split(/[?#]/)[0];
  const r = await clickMore(page, {
    item: ITEM,
    more: page.locator('#episode-comment button[class*="EpisodeAppComment-module--more_button--"]'),
    limits,
  });
  const raw = await page.evaluate((sel) => {
    const of = (li, name) => li.querySelector(`[class*="EpisodeAppComment-module--${name}--"]`)?.textContent ?? "";
    return [...document.querySelectorAll(sel)].map((li) => ({
      no: of(li, "no"), text: of(li, "body"), likes: of(li, "likes_count"), date: of(li, "created"),
    }));
  }, ITEM);
  const comments = toComments(episodeId, raw).slice(0, limits.maxComments);
  return { ...r, commentTotal, comments };
}

/**
 * 画面の文字 → コメント。2026-12 の途中から、画面にコメントの id が無い（アプリ版のコメントを出す作りに変わった）。
 * 話・投稿の時刻（秒まで）・本文から id を作る。「( 10 )」の番号は、消されたコメントがあるとずれうるので使わない。
 */
export function toComments(episodeId, raw) {
  const seen = new Set();
  const out = [];
  for (const r of raw) {
    const body = r.text.replace(/\u00a0/g, " ").trim();
    if (!body) continue;
    const id = createHash("sha256").update(`${episodeId}\n${r.date.trim()}\n${body}`).digest("hex").slice(0, 24);
    if (seen.has(id)) continue;
    seen.add(id);
    const seq = /\d+/.exec(r.no);
    out.push({ id, seq: seq ? Number(seq[0]) : null, body, likes: Number(r.likes.replace(/\D/g, "")) || 0, postedOn: normalizeDate(r.date) });
  }
  return out;
}

export const webry = {
  id: "webry",
  name: "サンデーうぇぶり",
  termsUrl: "https://blog.www.sunday-webry.com/terms_of_service",
  termsMarker: "2025年3月28日 改定",
  readMeta: readEpisodeMeta,
  /** 1 話で読む上限。暴走を防ぐ安全弁（D-042。mgpk.mjs と同じ）。 */
  maxComments: 2000,
  readComments: readAllComments,
};
