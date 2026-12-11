// GigaViewer（はてな）のサイトの読み方。今はサンデーうぇぶりだけ。
// 読み方は人と同じ: 話のページを開き、コメント欄の「もっと見る」を押して、画面に出た文字を読む。
// 裏の API を直接呼ばない（2026-12-11 Kira 決定。直接の呼び出しは Claude Code の自動判定にも止められた）。

import { normalizeDate, parseCount, splitNumbered } from "./policy.mjs";

/** 取得元。termsMarker が規約のページから消えたら（改定の可能性）、その取得元は読まない。 */
export const SOURCES = {
  webry: {
    id: "webry",
    name: "サンデーうぇぶり",
    origin: "https://www.sunday-webry.com",
    termsUrl: "https://blog.www.sunday-webry.com/terms_of_service",
    termsMarker: "2025年3月28日 改定",
  },
};

/** 開いた話のページから、話の情報（ページに埋め込まれた #episode-json）を読む。 */
export async function readEpisodeMeta(page) {
  await page.waitForSelector("#episode-json", { state: "attached", timeout: 15000 });
  // コメント数のリンクは最初「(-)」で、JS が後から数を入れる。出なくても先へ進む（数は null）。
  await page
    .waitForFunction(() => [...document.querySelectorAll('a[href*="#episode-comment"]')].some((a) => /\(\d/.test(a.textContent)), null, { timeout: 8000 })
    .catch(() => {});
  return page.evaluate(() => {
    const el = document.getElementById("episode-json");
    const rp = JSON.parse(el.getAttribute("data-value")).readableProduct;
    const countLink = [...document.querySelectorAll('a[href*="#episode-comment"]')].find((a) => /\(\d/.test(a.textContent));
    return {
      episodeId: String(rp.id),
      title: rp.title,
      publishedAt: rp.publishedAt,
      prevUrl: rp.prevReadableProductUri || null,
      nextUrl: rp.nextReadableProductUri || null,
      seriesId: rp.series ? String(rp.series.id) : null,
      seriesTitle: rp.series ? rp.series.title : null,
      url: rp.permalink || location.href.split("#")[0],
      countText: countLink ? countLink.textContent : null,
    };
  }).then((m) => ({ ...m, commentTotal: parseCount(m.countText) }));
}

/** コメント欄を最後まで開いて、出ているコメントを全部読む。 */
export async function readAllComments(page, { clickDelayMs, maxClicksPerEpisode }) {
  const more = page.locator("button.js-series-comment-read-more-button");
  const countItems = () => page.locator("li.comment-container").count();
  // 最初の数件はページを開くと読み込まれる。出てくるまで少し待つ（0 件の話もある）。
  await page.waitForSelector("li.comment-container", { timeout: 8000 }).catch(() => {});
  let clicks = 0;
  let stalled = 0;
  while (clicks < maxClicksPerEpisode) {
    if (!(await more.isVisible().catch(() => false))) break;
    const before = await countItems();
    await more.click({ timeout: 5000 }).catch(() => {});
    clicks++;
    await page.waitForTimeout(clickDelayMs);
    if ((await countItems()) === before) {
      stalled++;
      if (stalled >= 3) break;
    } else stalled = 0;
  }
  const raw = await page.evaluate(() =>
    [...document.querySelectorAll("li.comment-container")].map((li) => ({
      id: li.getAttribute("data-series-comment-id"),
      text: li.querySelector(".comment-container-text")?.textContent ?? "",
      likes: li.querySelector(".js-comment-like-counts")?.textContent ?? "",
      date: li.querySelector(".comment-container-date")?.textContent ?? "",
    })),
  );
  const comments = [];
  const seen = new Set();
  for (const r of raw) {
    if (!r.id || seen.has(r.id)) continue;
    seen.add(r.id);
    const { seq, body } = splitNumbered(r.text.replace(/ /g, " "));
    comments.push({ id: r.id, seq, body, likes: Number(r.likes.trim()) || 0, postedOn: normalizeDate(r.date) });
  }
  return { comments, clicks, buttonLeft: await more.isVisible().catch(() => false) };
}
