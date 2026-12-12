// 票を入れた直後の「X で共有」（Q-025・D-023）。票の経路（form-routes.ts）が `?voted=<タグ id>` を付けて戻し、
// ページ（page.ts）がそのタグを見つけた時だけ、上に 1 行出す。X の投稿画面を開くリンクだけで、JS も外部のスクリプトも使わない。

import { escapeHtml } from "./escape";

/** 票の後に戻す URL へ付ける項目の名前。 */
export const VOTED_PARAM = "voted";

/** X の投稿画面を開く URL。文面とページの URL は X 側で並べてくれる。 */
export function xIntentUrl(text: string, pageUrl: string): string {
  const params = new URLSearchParams({ text, url: pageUrl });
  return `https://x.com/intent/post?${params.toString()}`;
}

/** 共有の文面: 「『作品名 第N話』に『タグ』で 1 票」。漫画の話のページの題は「作品名 話の題」なのでそのまま使える。 */
export function shareText(entityTitle: string, tagText: string): string {
  return `『${entityTitle}』に『${tagText}』で 1 票`;
}

/** 票を入れた後の 1 行。pageUrl は正の URL（漫画なら /manga/<作品>/<話>）で、視界や voted の項目は付けない。 */
export function renderShareNote(entityTitle: string, tagText: string, pageUrl: string): string {
  const href = escapeHtml(xIntentUrl(shareText(entityTitle, tagText), pageUrl));
  return `<p class="form-done share-note" role="status">「${escapeHtml(tagText)}」に 1 票入れました。<a href="${href}" target="_blank" rel="noopener">X で共有</a></p>`;
}
