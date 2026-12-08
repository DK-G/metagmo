// 全ページ共通の枠。
// 2026-12-08 雲を主役にする作り直し（Kira「情報量過多で何がメインか分かりづらい」）:
// - ナビはどの幅でも上の 1 段。狭い画面は ☰ の中に畳む（JS なしの <details>）。左の縦のナビと凡例はやめた。
// - 事実と印象・票の色・視界の説明は /about だけに置く（KINDS_LEGEND・COLOR_KEY・HERO_LENS_DEMO）。各ページでは繰り返さない。
// 色の決まり: 事実は墨（--ink）、印象は朱（--shu）。賛成・反対の票の色（--green・--red）はこれと別に保つ。
// ほかのモジュールを読み込まない（site-pages.ts と page.ts の循環を増やさない）。

/** ナビのどれを今のページとして示すか。管理の画面など、どれにも当たらない時は null。 */
export type NavKey = "home" | "manga" | "about" | "new" | null;

const NAV: { key: Exclude<NavKey, null | "home">; href: string; label: string }[] = [
  { key: "manga", href: "/manga", label: "漫画" },
  { key: "about", href: "/about", label: "メタグモについて" },
  { key: "new", href: "/new", label: "＋ ページを作る" },
];

/** 「ページを作る」へのリンク（Q-016）。ナビの中に置く。 */
export const NEW_PAGE_LINK = `<a class="new-page-link" href="/new">＋ ページを作る</a>`;

function navLinks(active: NavKey): string {
  return NAV.map((n) => {
    const cls = n.key === "new" ? ` class="new-page-link"` : "";
    return `<a${cls} href="${n.href}"${n.key === active ? ` aria-current="page"` : ""}>${n.label}</a>`;
  }).join("");
}

/** 全ページの先頭に置くナビ。ロゴがホームへのリンクを兼ねる。 */
export function siteHeader(active: NavKey): string {
  const links = navLinks(active);
  return `<header class="site-nav">
<a class="brand" href="/" aria-label="メタグモ ホーム"${active === "home" ? ` aria-current="page"` : ""}><span class="brand-mark" aria-hidden="true">メ</span><span class="brand-name">メタグモ</span></a>
<nav class="nav-links" aria-label="サイト内">${links}</nav>
<details class="nav-menu"><summary aria-label="メニュー">☰</summary><nav aria-label="サイト内（メニュー）">${links}</nav></details>
</header>`;
}

/** 事実と印象の分け方の説明（/about に置く）。 */
export const KINDS_LEGEND = `<dl class="kinds">
<div class="kind kind-fact"><dt>事実</dt><dd>出典のリンクで確かめられること。公開日・作者など。</dd></div>
<div class="kind kind-impression"><dt>印象</dt><dd>読んだ人がタグに入れる賛成・反対の票。人によって違ってよいもの。</dd></div>
</dl>`;

/** 雲の色の見方（ページの右の列と /about）。 */
export const COLOR_KEY = `<p class="color-key"><span><span class="vote-key vote-key-up">緑</span>＝賛成寄り</span> <span><span class="vote-key vote-key-down">赤</span>＝反対寄り</span> <span><span class="vote-key vote-key-mixed">灰</span>＝割れている</span></p>`;

/** 視界の切り替えを 1 クリックで試せる見本（JS なし・ラジオボタン）。/about に置く。CSS は page-css.ts の「視界の見本」。 */
export const HERO_LENS_DEMO = `<div class="hero-demo" role="region" aria-label="視界の切り替えの見本">
<input type="radio" name="hero-lens" id="hl-all" checked>
<input type="radio" name="hero-lens" id="hl-recent">
<input type="radio" name="hero-lens" id="hl-consensus">
<input type="radio" name="hero-lens" id="hl-controversy">
<div class="hero-demo-tabs" role="group" aria-label="見本の視界">
<label for="hl-all">すべて</label>
<label for="hl-recent">7日以内</label>
<label for="hl-consensus">合意</label>
<label for="hl-controversy">論争</label>
</div>
<div class="hero-demo-stage" aria-hidden="true">
<span class="hero-demo-word pos sz-lg" data-consensus>作画すごい</span>
<span class="hero-demo-word mix sz-lg" data-recent data-controversy>展開早すぎ</span>
<span class="hero-demo-word pos sz-md" data-consensus data-recent>伏線回収</span>
<span class="hero-demo-word mix sz-md" data-controversy>賛否両論</span>
<span class="hero-demo-word pos sz-sm" data-consensus>神回</span>
<span class="hero-demo-word neg sz-sm" data-recent data-controversy>説明不足</span>
</div>
<p class="hero-demo-caption">同じタグでも、視界を変えると浮かび上がる語が変わります。</p>
</div>`;

/** 視界の見本の CSS（/about）。選んだタブは墨（雲の上のタブと同じ）。合わない語は背景に沈む。 */
export const HERO_LENS_DEMO_CSS = `
.hero-demo { position: relative; display: grid; gap: 10px; max-width: 560px; margin: 0 0 18px; padding: 14px; background: var(--surface); border: 1px solid var(--line); border-radius: 12px; }
.hero-demo input[type="radio"] { position: absolute; opacity: 0; pointer-events: none; }
.hero-demo-tabs { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 2px; padding: 3px; background: var(--surface-2); border-radius: 999px; }
.hero-demo-tabs label { padding: 6px 0; border-radius: 999px; color: var(--muted); font-size: 13px; font-weight: 800; text-align: center; cursor: pointer; user-select: none; }
#hl-all:checked ~ .hero-demo-tabs label[for="hl-all"],
#hl-recent:checked ~ .hero-demo-tabs label[for="hl-recent"],
#hl-consensus:checked ~ .hero-demo-tabs label[for="hl-consensus"],
#hl-controversy:checked ~ .hero-demo-tabs label[for="hl-controversy"] { background: var(--ink); color: var(--bg); }
#hl-all:focus-visible ~ .hero-demo-tabs label[for="hl-all"],
#hl-recent:focus-visible ~ .hero-demo-tabs label[for="hl-recent"],
#hl-consensus:focus-visible ~ .hero-demo-tabs label[for="hl-consensus"],
#hl-controversy:focus-visible ~ .hero-demo-tabs label[for="hl-controversy"] { outline: 2px solid var(--ink); outline-offset: 2px; }
.hero-demo-stage { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: center; gap: 8px 14px; padding: 18px 12px; }
.hero-demo-word { font-weight: 900; line-height: 1.15; transition: opacity 240ms ease, transform 240ms ease; }
.hero-demo-word.pos { color: var(--green); }
.hero-demo-word.mix { color: var(--muted); }
.hero-demo-word.neg { color: var(--red); }
.hero-demo-word.sz-lg { font-size: 26px; }
.hero-demo-word.sz-md { font-size: 19px; }
.hero-demo-word.sz-sm { font-size: 15px; }
#hl-recent:checked ~ .hero-demo-stage .hero-demo-word:not([data-recent]),
#hl-consensus:checked ~ .hero-demo-stage .hero-demo-word:not([data-consensus]),
#hl-controversy:checked ~ .hero-demo-stage .hero-demo-word:not([data-controversy]) { opacity: 0.18; transform: scale(0.86); }
.hero-demo-caption { margin: 0; color: var(--muted); font-size: 12px; }
`;
