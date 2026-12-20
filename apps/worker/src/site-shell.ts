// 全ページ共通の枠（2026-12-08 左端アコーディオン形式）。
// 普段は左端のスリムなトグル（幅 52px / 狭い画面は左上のコンパクトボタン）だけに畳み、開くと縦メニューが展開される。
// 色の決まり: 事実は墨（--ink）、印象は朱（--shu）。賛成・反対の票の色（--green・--red）はこれと別に保つ。
// ほかのモジュールを読み込まない（site-pages.ts と page.ts の循環を増やさない）。

/** ナビのどれを今のページとして示すか。管理の画面など、どれにも当たらない時は null。 */
export type NavKey = "home" | "manga" | "about" | "new" | null;

const NAV: { key: Exclude<NavKey, null | "new">; href: string; label: string }[] = [
  { key: "home", href: "/", label: "ホーム" },
  { key: "manga", href: "/manga", label: "漫画" },
  { key: "about", href: "/about", label: "メタグモについて" },
];

/** トップバーの右に置く「ページを作る」へのリンク（Q-016）。ナビの中に置く。 */
export const NEW_PAGE_LINK = `<a class="new-page-link" href="/new">＋ ページを作る</a>`;

/** 全ページの左端に置くアコーディオン式ナビ（JS なしの <details>）。 */
export function siteHeader(active: NavKey): string {
  const links = NAV.map(
    (n) => `<a href="${n.href}"${n.key === active ? ` aria-current="page"` : ""}>${n.label}</a>`,
  ).join("");
  const newLink = active === "new" ? NEW_PAGE_LINK.replace(`href="/new"`, `href="/new" aria-current="page"`) : NEW_PAGE_LINK;
  return `<header class="site-nav">
<details class="nav-drawer">
<summary class="nav-toggle" aria-label="メニューを開く"><span class="nav-toggle-bars" aria-hidden="true"></span><span class="brand-mark" aria-hidden="true">メ</span><span class="nav-toggle-text">閉じる</span></summary>
<div class="nav-panel">
<a class="brand" href="/" aria-label="メタグモ ホーム"><span class="brand-mark" aria-hidden="true">メ</span><span class="brand-name">メタグモ</span></a>
<nav class="nav-links" aria-label="サイト内">${links}${newLink}</nav>
<p class="nav-legend" aria-hidden="true"><span class="kind-dot kind-fact">事実</span><span class="kind-dot kind-impression">印象</span></p>
</div>
</details>
</header>`;
}

/** 事実と印象の分け方の説明（トップ・/manga の右の列と、ヒーローの下で使う）。 */
export const KINDS_LEGEND = `<dl class="kinds">
<div class="kind kind-fact"><dt>事実</dt><dd>出典のリンクで確かめられること。公開日・作者など。</dd></div>
<div class="kind kind-impression"><dt>印象</dt><dd>読んだ人がタグに入れる賛成・反対の票。人によって違ってよいもの。</dd></div>
</dl>`;

/** トップ・/manga の右の列（狭い画面では本文の下）。事実と印象の説明はヒーローの下に置くので、ここは視界と票の読み方。 */
export const SITE_ASIDE = `<aside class="page-aside" aria-label="メタグモの読み方">
<section class="aside-block">
<h2>票の色</h2>
<p>帯の長さが票の数で、<span class="vote-key vote-key-up">賛成</span>は緑、<span class="vote-key vote-key-down">反対</span>は赤。割れているタグは緑と赤が並びます。「その他」は灰色です。</p>
</section>
<section class="aside-block">
<h2>視界</h2>
<p>同じタグを「直近一週間」「合意」「論争」「本家の感想」の条件で数え直し、見え方の差を比べられます。</p>
<p><a href="/about">読み方をくわしく</a></p>
</section>
</aside>`;

/** ヒーローの絵（墨の山並みと朱の円）。画像ファイルを使わず、色は CSS の変数から取る。 */
export const HERO_ART = `<svg class="hero-art" viewBox="0 0 320 200" role="img" aria-label="墨の山並みと朱の円">
<circle class="art-sun" cx="226" cy="74" r="38"/>
<path class="art-mist" d="M150 66h70M184 84h96M120 102h64"/>
<path class="art-far" d="M0 150 40 118l30 14 40-40 40 32 40-24 40 28 40-32 50 34v70H0z"/>
<path class="art-mid" d="M0 170 50 140l40 16 50-36 45 30 40-16 40 24 55-20v62H0z"/>
<path class="art-near" d="M0 188 60 166l50 12 60-28 50 26 60-16 40 12v28H0z"/>
</svg>`;
