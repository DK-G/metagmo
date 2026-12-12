// マンガPark（白泉社）の読み方。話の一覧は作品のページから取り、コメントは話を最後まで読むと出る欄から読む。

import { jstMidnight, normalizeDate } from "./policy.mjs";

const ITEM = ".comment-list > li:has([data-comment-id])";

/** 一覧の 1 話の文字（題・いいね・コメント・日付の順）からコメント数を取る。 */
export function listedCount(text) {
  const m = /([\d,]+)\s+([\d,]+)\s+20\d\d\/\d/.exec(text ?? "");
  return m ? Number(m[2].replace(/,/g, "")) : null;
}

export const mangapark = {
  id: "mangapark",
  name: "マンガPark",
  termsUrl: "https://manga-park.com/terms",
  termsMarker: "2018年3月6日　改定",

  /** 無料の話だけ返す（有料の話は開いても読めない）。日付が無い話は publishedAt が null。 */
  async listEpisodes(page, work) {
    await page.goto(`https://manga-park.com/title/${work.seriesId}`, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForSelector("li[data-chapter-id]", { timeout: 15000 });
    const raw = await page.evaluate(() =>
      [...document.querySelectorAll("li[data-chapter-id]")].map((li) => ({
        id: li.dataset.chapterId,
        free: Boolean(li.querySelector('.free-badge img[src*="badge_free"]')),
        title: li.querySelector(".chapterTitle")?.textContent?.trim() ?? "",
        text: li.innerText,
      })));
    const seen = new Set();
    return raw
      .filter((c) => c.free && c.id && !seen.has(c.id) && seen.add(c.id))
      .map((c) => ({
        episodeId: c.id, title: c.title, url: `https://manga-park.com/title/${work.seriesId}/${c.id}`,
        publishedAt: jstMidnight(c.text), commentTotal: listedCount(c.text), seriesId: work.seriesId, seriesTitle: work.name,
      }));
  },

  async readComments(page, limits) {
    const episodeId = page.url().split("/").pop().split(/[?#]/)[0];
    await page.waitForTimeout(4000);
    // ページには最初から見本の 4 件（「コメントが入ります」）が入っている。本物にだけ data-comment-id が付く。
    const shown = () => page.evaluate((sel) => {
      const empty = document.querySelector(".viewer-end-row .comment-empty");
      return Boolean(document.querySelector(sel) || (empty && empty.getBoundingClientRect().height > 0));
    }, ITEM);
    let presses = 0;
    for (; presses < 150 && !(await shown()); presses++) {
      await page.keyboard.press("ArrowLeft");
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(1500);
    // 最初は 10 件まで。「コメントを全部見る」を人と同じように押す。
    const all = page.locator(".comment-all").first();
    if (await all.isVisible().catch(() => false)) {
      await all.click({ timeout: 5000 }).catch(() => {});
      presses++;
      await page.waitForTimeout(limits.clickDelayMs * 2);
    }
    const raw = await page.evaluate((sel) =>
      [...document.querySelectorAll(sel)].map((li) => ({
        no: li.querySelector(".comment-id")?.textContent ?? "",
        date: li.querySelector(".comment-date")?.textContent ?? "",
        text: li.querySelector(".comment-body")?.textContent ?? "",
        likes: li.querySelector(".comment-like span")?.textContent ?? "",
      })), ITEM);
    return {
      clicks: presses, buttonLeft: false, commentTotal: null, // 件数は一覧の表示を使う
      comments: raw.filter((c) => /\d/.test(c.no)).map((c) => {
        const no = c.no.replace(/\D/g, "");
        return { id: `${episodeId}-${no}`, seq: Number(no), body: c.text.trim(), likes: Number(c.likes.replace(/\D/g, "")) || 0, postedOn: normalizeDate(c.date) };
      }),
    };
  },
};
