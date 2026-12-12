// マンガワン（小学館）の読み方。話の一覧がリンクになっていないので、人と同じく「前話」「次話」のボタンでたどる。

import { clickMore, textUntilStable } from "./reader.mjs";
import { jstMidnight, normalizeDate } from "./policy.mjs";

const ITEM = "div.border-b.border-primary:has(p.whitespace-pre-wrap)";
const idOf = (url) => /\/manga\/(\d+)\/chapter\/(\d+)/.exec(url);
const nav = (page, label) => page.locator("button:not([disabled])", { hasText: label }).first();

export const mangaone = {
  id: "mangaone",
  name: "マンガワン",
  termsUrl: "https://manga-one.com/settings/rule",
  termsMarker: "2024年11月27日 更新",

  async readMeta(page) {
    await page.waitForSelector("h1", { timeout: 15000 });
    const [, seriesId, episodeId] = idOf(page.url()) ?? [];
    if (!episodeId) throw new Error(`マンガワンの話のページではない: ${page.url()}`);
    const h1 = (await page.locator("h1").first().textContent()) ?? "";
    const date = await page.locator("h1 + span").first().textContent().catch(() => null);
    const cut = h1.lastIndexOf(" | ");
    return {
      episodeId, seriesId,
      title: (cut > 0 ? h1.slice(0, cut) : h1).trim(),
      seriesTitle: cut > 0 ? h1.slice(cut + 3).trim() : null,
      url: `https://manga-one.com/manga/${seriesId}/chapter/${episodeId}`,
      publishedAt: jstMidnight(date),
      prevUrl: null,
      nextUrl: null,
    };
  },

  /** 隣の話へボタンで移る。無ければ false。 */
  async step(page, direction) {
    const btn = nav(page, direction === "next" ? "次話" : "前話");
    if (!(await btn.isVisible().catch(() => false))) return false;
    const before = idOf(page.url())?.[2];
    await btn.click({ timeout: 5000 });
    await page.waitForFunction((b) => !location.pathname.endsWith(`/${b}`), before, { timeout: 15000 });
    await page.waitForTimeout(1500);
    return true;
  },

  async readComments(page, limits) {
    const total = await textUntilStable(page, "p:text-matches('^\\\\d+コメント$')", /^\d+コメント$/);
    const r = await clickMore(page, { item: ITEM, more: page.locator("button.w-full", { hasText: "もっと見る" }), limits });
    const raw = await page.evaluate((sel) =>
      [...document.querySelectorAll(sel)].map((d) => ({
        seq: d.querySelector("span.truncate")?.textContent ?? "",
        date: d.querySelector("span.text-gray-800")?.textContent ?? "",
        likes: d.querySelector("button span")?.textContent ?? "",
        text: d.querySelector("p.whitespace-pre-wrap")?.textContent ?? "",
      })), "div.border-b.border-primary:has(p.whitespace-pre-wrap)");
    const episodeId = idOf(page.url())[2];
    return {
      ...r,
      commentTotal: total ? Number(total.replace(/\D/g, "")) : null,
      comments: raw.filter((c) => /^\d+$/.test(c.seq.trim())).map((c) => ({
        id: `${episodeId}-${c.seq.trim()}`, seq: Number(c.seq), body: c.text.trim(),
        likes: Number(c.likes.replace(/\D/g, "")) || 0, postedOn: normalizeDate(c.date),
      })),
    };
  },
};
