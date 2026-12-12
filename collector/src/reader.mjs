// 画面を人と同じように操作する共通の部品（「もっと見る」を押す・文字が出るまで待つ）。

/** 「もっと見る」を押していく。件数が増えなくなるか、上限に届いたら止まる。 */
export async function clickMore(page, { item, more, limits }) {
  await page.waitForSelector(item, { timeout: 8000 }).catch(() => {});
  const count = () => page.locator(item).count();
  const visible = () => more.first().isVisible().catch(() => false);
  let clicks = 0;
  let stalled = 0;
  while (clicks < limits.maxClicksPerEpisode && (await count()) < limits.maxComments && (await visible())) {
    const before = await count();
    await more.first().click({ timeout: 5000 }).catch(() => {});
    clicks++;
    await page.waitForTimeout(limits.clickDelayMs);
    if ((await count()) === before) {
      if (++stalled >= 3) break;
    } else stalled = 0;
  }
  return { clicks, buttonLeft: await visible() };
}

/** selector の文字が pattern に合うまで待って返す。出なければその時点の文字（無ければ null）。 */
export async function textUntilStable(page, selector, pattern, timeout = 8000) {
  const loc = page.locator(selector).first();
  const until = Date.now() + timeout;
  for (;;) {
    const t = await loc.textContent({ timeout: 1000 }).catch(() => null);
    if ((t && pattern.test(t)) || Date.now() > until) return t;
    await page.waitForTimeout(300);
  }
}
