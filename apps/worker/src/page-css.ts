// ページの見た目。docs/prototype/globals.css をそのまま写し、票数の表示だけ足した。

export const PAGE_CSS = `
@view-transition {
  navigation: auto;
}

::view-transition-group(*) {
  animation-duration: 280ms;
  animation-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
}

@media (prefers-reduced-motion: reduce) {
  ::view-transition-group(*),
  ::view-transition-old(*),
  ::view-transition-new(*) {
    animation-duration: 1ms !important;
  }
}

:root {
  color-scheme: light;
  /* 紙と墨（2026-12-06）。事実は墨 --ink、印象は朱 --shu。賛成・反対の票は --green・--red のまま。 */
  --bg: #f5f2ea;
  --ink: #1d1b17;
  --muted: #6b665b;
  --line: #ddd6c7;
  --surface: #fffdf8;
  --surface-2: #f0ebdf;
  --shu: #c9472b;
  --shu-soft: #f8e6de;
  --green: #0d6b57;
  --blue: #255fd4;
  --orange: #9a4a10; /* 論争。白文字を載せても 6.25:1（2026-12-13 点検 ⑧。前の #c46722 は 3.95:1） */
  --red: #a8323f;
  --shadow: 0 1px 2px rgba(29, 27, 23, 0.06), 0 8px 28px rgba(29, 27, 23, 0.06);
  --serif: "Hiragino Mincho ProN", "Yu Mincho", YuMincho, "Noto Serif JP", "Noto Serif CJK JP", "BIZ UDPMincho", serif;
  --nav-w: 232px;
}

* {
  box-sizing: border-box;
}

html {
  scroll-behavior: smooth;
}

body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic UI", "Yu Gothic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  line-height: 1.7;
}

h1,
h2,
h3 {
  font-family: var(--serif);
  font-weight: 700;
  letter-spacing: 0.02em;
}

a {
  text-underline-offset: 0.2em;
}

button,
input,
select,
textarea {
  font: inherit;
}

button {
  cursor: pointer;
}

a {
  color: inherit;
}

:where(a:any-link, button, input, select, textarea, summary):focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}

.app-shell {
  min-height: 100vh;
}

/* ---- サイトの枠（site-shell.ts の siteHeader）。左端アコーディオン形式（JS なし <details>） ---- */
.site-nav {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 30;
}

.nav-drawer {
  position: relative;
}

.nav-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 6px 10px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: rgba(255, 253, 248, 0.94);
  box-shadow: 0 2px 10px rgba(29, 27, 23, 0.1);
  backdrop-filter: blur(10px);
  color: var(--ink);
  cursor: pointer;
  list-style: none;
  user-select: none;
  transition: background-color 150ms ease, border-color 150ms ease;
}

.nav-toggle::-webkit-details-marker {
  display: none;
}

.nav-toggle:hover {
  background: var(--surface);
  border-color: var(--ink);
}

.nav-toggle-bars {
  position: relative;
  display: block;
  width: 16px;
  height: 12px;
  flex: none;
}

.nav-toggle-bars::before,
.nav-toggle-bars::after {
  content: "";
  position: absolute;
  left: 0;
  width: 16px;
  height: 2px;
  border-radius: 2px;
  background: var(--ink);
  transition: transform 180ms ease, top 180ms ease, box-shadow 180ms ease;
}

.nav-toggle-bars::before {
  top: 1px;
  box-shadow: 0 4px 0 var(--ink);
}

.nav-toggle-bars::after {
  top: 9px;
}

.nav-toggle-text {
  display: none;
  font-size: 13px;
  font-weight: 800;
}

.nav-drawer[open] {
  position: fixed;
  inset: 0 auto 0 0;
  width: min(252px, 82vw);
  height: 100dvh;
  display: flex;
  flex-direction: column;
  padding: 16px;
  background: var(--bg);
  border-right: 1px solid var(--line);
  box-shadow: 8px 0 32px rgba(29, 27, 23, 0.16);
  overflow-y: auto;
}

.nav-drawer[open] .nav-toggle {
  align-self: flex-start;
  min-height: 36px;
  padding: 6px 10px;
  background: var(--surface);
  box-shadow: none;
}

.nav-drawer[open] .nav-toggle .brand-mark {
  display: none;
}

.nav-drawer[open] .nav-toggle-text {
  display: inline;
}

.nav-drawer[open] .nav-toggle-bars::before {
  top: 5px;
  box-shadow: none;
  transform: rotate(45deg);
}

.nav-drawer[open] .nav-toggle-bars::after {
  top: 5px;
  transform: rotate(-45deg);
}

.nav-panel {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 20px;
  margin-top: 18px;
}

.brand {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 10px;
  color: var(--ink);
  font-family: var(--serif);
  font-size: 19px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-decoration: none;
}

.brand-mark {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  background: var(--ink);
  border-radius: 4px;
  color: var(--bg);
  font-family: var(--serif);
  font-size: 16px;
  letter-spacing: 0;
}

.nav-links {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}

.nav-links a {
  padding: 9px 12px;
  border-radius: 6px;
  color: var(--muted);
  font-size: 14px;
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
}

.nav-links a:hover {
  color: var(--ink);
  background: var(--surface-2);
}

.nav-links a[aria-current="page"] {
  color: var(--ink);
  background: var(--surface-2);
  box-shadow: inset 3px 0 0 var(--ink);
}

.nav-links .new-page-link {
  margin-top: 14px;
}

.nav-legend {
  display: grid;
  gap: 6px;
  margin: auto 0 0;
  padding: 14px 12px 0;
  border-top: 1px solid var(--line);
  color: var(--muted);
}

.kind-dot {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 700;
}

.kind-dot::before {
  content: "";
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--kind, var(--ink));
}

.kind-impression {
  --kind: var(--shu);
}

@media (min-width: 900px) {
  .app-shell {
    padding-left: 52px;
  }

  .site-nav {
    position: fixed;
    inset: 0 auto 0 0;
    width: 52px;
    background: var(--bg);
    border-right: 1px solid var(--line);
  }

  .nav-drawer:not([open]) .nav-toggle {
    flex-direction: column;
    justify-content: center;
    gap: 10px;
    width: 52px;
    padding: 16px 0;
    border: 0;
    border-radius: 0;
    background: transparent;
    box-shadow: none;
    backdrop-filter: none;
  }

  .nav-drawer:not([open]) .nav-toggle:hover {
    background: var(--surface-2);
  }
}

/* ---- ヒーロー（トップ・/manga）と右の列 ---- */
.site-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(260px, 400px);
  gap: clamp(20px, 4vw, 48px);
  align-items: center;
  max-width: 1160px;
  margin-inline: auto;
  padding: clamp(32px, 5vw, 56px) clamp(18px, 4vw, 40px) clamp(20px, 3vw, 28px);
}

.site-hero .eyebrow {
  margin: 0 0 10px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.12em;
}

.site-hero h1 {
  margin: 0;
  font-size: clamp(32px, 4.6vw, 52px);
  line-height: 1.25;
}

.site-hero h1 em {
  color: var(--shu);
  font-style: normal;
}

.site-hero p.hero-lead {
  max-width: 620px;
  margin: 16px 0 0;
  color: var(--muted);
  font-size: clamp(15px, 1.6vw, 17px);
}

.hero-art {
  width: 100%;
  height: auto;
}

.art-sun { fill: var(--shu); }
.art-mist { fill: none; stroke: var(--bg); stroke-width: 5; stroke-linecap: round; }
.art-far { fill: var(--ink); fill-opacity: 0.16; }
.art-mid { fill: var(--ink); fill-opacity: 0.42; }
.art-near { fill: var(--ink); fill-opacity: 0.88; }

.kinds {
  display: grid;
  gap: 10px;
  margin: 0;
}

.kind {
  padding: 12px 14px;
  border-left: 3px solid var(--kind, var(--ink));
  background: var(--surface);
  border-radius: 0 6px 6px 0;
}

.kind dt {
  color: var(--kind, var(--ink));
  font-family: var(--serif);
  font-size: 17px;
  font-weight: 700;
}

.kind dd {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 14px;
}

.hero-kinds {
  max-width: 1160px;
  margin-inline: auto;
  padding: 0 clamp(18px, 4vw, 40px) clamp(20px, 3vw, 28px);
}

.hero-kinds .kinds {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  max-width: 760px;
}

.page-columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 24px;
  max-width: 1160px;
  margin-inline: auto;
  padding-right: clamp(18px, 4vw, 40px);
}

.page-columns > .page-main > section {
  padding-right: 0;
}

.page-aside {
  display: grid;
  align-content: start;
  gap: 16px;
}

.aside-block {
  padding: 18px;
  background: var(--surface-2);
  border-radius: 8px;
}

.aside-block h2 {
  margin: 0 0 10px;
  font-size: 18px;
}

.aside-block p {
  margin: 0 0 8px;
  color: var(--muted);
  font-size: 14px;
}

.aside-block .kind {
  background: var(--surface);
}

@media (min-width: 1181px) {
  .page-aside {
    position: sticky;
    top: 24px;
    align-self: start;
  }
}

@media (max-width: 1180px) {
  .page-columns {
    grid-template-columns: 1fr;
    padding-right: 0;
  }

  .page-columns > .page-main > section {
    padding-right: clamp(18px, 4vw, 56px);
  }

  .page-aside {
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    padding: 0 clamp(18px, 4vw, 56px) 32px;
  }
}

@media (max-width: 720px) {
  .site-hero,
  .hero-kinds .kinds {
    grid-template-columns: 1fr;
  }

  .hero-art {
    order: -1;
    max-width: 200px;
  }
}

/* ---- 事実（墨）と印象（朱）の見出しの印 ---- */
.kind-title {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.kind-badge {
  flex: none;
  padding: 1px 8px;
  border: 1px solid var(--kind, var(--ink));
  border-radius: 3px;
  color: var(--kind, var(--ink));
  font-family: var(--serif);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.1em;
}

.facts-panel.kind-fact {
  border-top: 3px solid var(--ink);
}

.tag-experience.kind-impression {
  border-top: 3px solid var(--shu);
}

.vote-key {
  font-weight: 700;
}

.vote-key-up {
  color: var(--green);
}

.vote-key-down {
  color: var(--red);
}

.entity-switcher {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}

.entity-switcher button,
.view-button,
.vote-buttons button,
.tag-form button,
.fact-form button {
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink);
}

.entity-switcher button {
  min-height: 38px;
  padding: 0 12px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 800;
}

.entity-switcher .selected {
  background: var(--ink);
  border-color: var(--ink);
  color: white;
}

.entity-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: clamp(24px, 4vw, 56px);
  align-items: end;
  max-width: 1160px;
  margin-inline: auto;
  padding: clamp(32px, 5vw, 56px) clamp(18px, 4vw, 40px) 24px;
}

/* 狭い画面では、左上に浮くメニュー（.site-nav）の下に題を置く。上の .site-hero・.entity-hero の padding より後ろに書かないと打ち消される。 */
@media (max-width: 899px) {
  .site-hero,
  .entity-hero {
    padding-top: 68px;
  }
}

.entity-type {
  margin: 0 0 10px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 900;
}

.entity-hero h1 {
  margin: 0;
  max-width: 860px;
  font-size: clamp(30px, 4.4vw, 50px);
  line-height: 1.25;
  letter-spacing: 0;
}

.entity-hero p:not(.entity-type) {
  max-width: 720px;
  margin: 22px 0 0;
  color: var(--muted);
  font-size: clamp(16px, 2vw, 20px);
}

.content-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 20px;
  max-width: 1160px;
  margin-inline: auto;
  padding: 0 clamp(18px, 4vw, 40px) clamp(48px, 7vw, 82px);
}

.facts-panel,
.tag-experience {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: var(--shadow);
}

.facts-panel {
  align-self: start;
  padding: 18px 22px;
}

.section-title h2,
.toolbar h2 {
  margin: 0;
  font-size: 24px;
  line-height: 1.15;
}

.section-title p,
.toolbar p {
  margin: 6px 0 0;
  color: var(--muted);
}

.facts-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 12px;
  margin: 14px 0 0;
}

.fact-form-wrap {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.fact-form-wrap > summary {
  display: inline-flex;
  align-items: center;
  padding: 6px 12px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface-2);
  color: var(--ink);
  font-size: 13px;
  font-weight: 800;
  cursor: pointer;
  list-style: none;
}

.fact-form-wrap > summary::-webkit-details-marker {
  display: none;
}

.fact-form-wrap > summary:hover {
  background: var(--ink);
  border-color: var(--ink);
  color: var(--bg);
}

.fact-form-wrap[open] > summary {
  margin-bottom: 12px;
}

.fact-item {
  padding: 16px;
  background: var(--surface-2);
  border-radius: 8px;
}

.fact-item p {
  margin: 0 0 10px;
  font-weight: 700;
}

.fact-item a {
  color: var(--ink);
  font-size: 13px;
  font-weight: 900;
  text-decoration: underline;
}

/* ファクトは項目名だけを並べ、押すと中身が開く（2026-12-14）。一覧は 1 列に積む。 */
.facts-list.is-fold {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

details.fact-item {
  padding: 0;
  border: 1px solid transparent;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

details.fact-item > summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  cursor: pointer;
  list-style: none;
  border-radius: 8px;
}

details.fact-item > summary::-webkit-details-marker {
  display: none;
}

details.fact-item > summary::after {
  content: "＋";
  flex: none;
  color: var(--muted);
  font-weight: 900;
  transition: transform 0.15s ease;
}

details.fact-item > summary:hover {
  background: var(--line);
}

details.fact-item > summary:focus-visible {
  outline: 2px solid var(--ink);
  outline-offset: 2px;
}

details.fact-item[open] {
  border-color: var(--line);
  background: var(--surface);
}

details.fact-item[open] > summary::after {
  content: "−";
}

.fact-label {
  font-weight: 800;
  overflow-wrap: anywhere;
}

.fact-body {
  padding: 0 16px 14px;
}

.fact-body > p:first-child {
  margin: 0 0 8px;
  font-size: 17px;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.fact-body .fact-source {
  margin: 0;
}

.fact-form,
.tag-form {
  display: grid;
  gap: 10px;
  padding-top: 18px;
  border-top: 1px solid var(--line);
}

.fact-form label,
.tag-form label {
  font-size: 13px;
  font-weight: 900;
}

.fact-form textarea,
.fact-form input,
.tag-form input,
.toolbar-controls input,
.toolbar-controls select {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink);
}

.fact-form textarea,
.fact-form input {
  padding: 11px 12px;
}

.fact-form button,
.tag-form button {
  min-height: 42px;
  background: var(--ink);
  color: white;
  font-weight: 900;
}

.tag-experience {
  overflow: clip;
  scroll-margin-top: 24px;
}

.toolbar {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 20px;
  padding: 22px;
  border-bottom: 1px solid var(--line);
}

.toolbar-controls {
  display: grid;
  grid-template-columns: minmax(160px, 1fr) 132px;
  gap: 10px;
  min-width: min(420px, 100%);
}

.toolbar-controls input,
.toolbar-controls select {
  min-height: 42px;
  padding: 0 12px;
}

.view-controls {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  padding: 16px 22px;
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
}

@media (max-width: 1020px) {
  .view-controls {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.view-group {
  display: grid;
  gap: 8px;
  padding: 11px 12px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
  transition: border-color 180ms ease, background-color 180ms ease, box-shadow 180ms ease;
}

.view-group.state-1 {
  border-color: color-mix(in oklab, var(--blue) 45%, var(--line));
  background: color-mix(in oklab, var(--blue) 4%, var(--surface));
  box-shadow: inset 3px 0 0 var(--blue);
}

.view-group.state-2 {
  border-color: color-mix(in oklab, var(--orange) 50%, var(--line));
  background: color-mix(in oklab, var(--orange) 5%, var(--surface));
  box-shadow: inset 3px 0 0 var(--orange);
}

.view-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.view-group-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.03em;
}

.view-icon {
  font-style: normal;
  font-size: 13px;
  line-height: 1;
}

.view-group.state-1 .view-group-label,
.view-group.state-1 .view-group-current {
  color: var(--blue);
}

.view-group.state-2 .view-group-label,
.view-group.state-2 .view-group-current {
  color: var(--orange);
}

.view-group-current {
  font-size: 12px;
  font-weight: 900;
  color: var(--ink);
}

.view-segments {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  gap: 4px;
  padding: 3px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 8px;
}

.view-seg {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 34px;
  padding: 5px 6px;
  border-radius: 6px;
  color: var(--muted);
  font-size: 12.5px;
  font-weight: 800;
  line-height: 1.2;
  white-space: nowrap;
  text-align: center;
  text-decoration: none;
  transition: background-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
}

.view-seg:hover {
  color: var(--ink);
  background: rgba(29, 27, 23, 0.05);
}

.view-seg.is-active.state-0 {
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 1px 2px rgba(29, 27, 23, 0.12);
}

.view-seg.is-active.state-1 {
  background: var(--blue);
  color: #fff;
  box-shadow: 0 1px 4px rgba(37, 95, 212, 0.3);
}

.view-seg.is-active.state-2 {
  background: var(--orange);
  color: #fff;
  box-shadow: 0 1px 4px rgba(196, 103, 34, 0.3);
}

/* ---- 光学ファインダー（視界の現在地バー＋雲キャンバス） ---- */
.lens-stage {
  --lens-accent: var(--ink);
  --lens-tint: transparent;
  position: relative;
  border-bottom: 1px solid var(--line);
  transition: background-color 220ms ease;
}

.lens-stage.tone-1 {
  --lens-accent: var(--blue);
  --lens-tint: rgba(37, 95, 212, 0.045);
}

.lens-stage.tone-2 {
  --lens-accent: var(--orange);
  --lens-tint: rgba(154, 74, 16, 0.05);
}

.lens-stage[data-lens="active"] {
  box-shadow: inset 0 3px 0 var(--lens-accent);
}

.lens-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 14px;
  padding: 12px 22px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
  font-size: 13px;
}

.lens-bar.is-active {
  background: color-mix(in oklab, var(--lens-accent) 7%, var(--surface));
  border-bottom-color: color-mix(in oklab, var(--lens-accent) 24%, var(--line));
}

.lens-bar-main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.lens-kicker {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 4px;
  background: var(--surface-2);
  color: var(--muted);
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.05em;
}

.lens-bar.is-active .lens-kicker {
  background: var(--lens-accent);
  color: #fff;
}

.lens-status {
  color: var(--ink);
  font-weight: 900;
}

.lens-hint {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
}

.lens-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.lens-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
  transition: transform 140ms ease, background-color 140ms ease;
}

.lens-chip.state-1 {
  border-color: color-mix(in oklab, var(--blue) 45%, var(--line));
  color: var(--blue);
}

.lens-chip.state-2 {
  border-color: color-mix(in oklab, var(--orange) 50%, var(--line));
  color: var(--orange);
}

.lens-chip:hover {
  transform: translateY(-1px);
  background: var(--surface-2);
}

.lens-chip-x {
  margin-left: 2px;
  font-weight: 900;
  opacity: 0.7;
}

.lens-bar-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.lens-count {
  color: var(--muted);
  font-size: 12px;
  font-weight: 700;
}

.lens-count strong {
  color: var(--ink);
}

.lens-reset {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
  color: var(--ink);
  font-size: 12px;
  font-weight: 800;
  text-decoration: none;
}

.lens-reset:hover {
  background: var(--ink);
  border-color: var(--ink);
  color: var(--bg);
}

.cloud {
  position: relative;
  display: flex;
  min-height: 380px;
  align-items: center;
  justify-content: center;
  align-content: center;
  gap: 18px 28px;
  flex-wrap: wrap;
  padding: clamp(36px, 6vw, 68px) clamp(24px, 5vw, 56px);
  background:
    radial-gradient(circle at 20% 20%, rgba(29, 27, 23, 0.03), transparent 34%),
    radial-gradient(circle at 80% 70%, rgba(201, 71, 43, 0.04), transparent 34%),
    var(--surface);
}

.lens-stage[data-lens="active"] .cloud {
  background:
    linear-gradient(var(--lens-accent), var(--lens-accent)) 14px 14px / 14px 2px no-repeat,
    linear-gradient(var(--lens-accent), var(--lens-accent)) 14px 14px / 2px 14px no-repeat,
    linear-gradient(var(--lens-accent), var(--lens-accent)) calc(100% - 14px) 14px / 14px 2px no-repeat,
    linear-gradient(var(--lens-accent), var(--lens-accent)) calc(100% - 14px) 14px / 2px 14px no-repeat,
    linear-gradient(var(--lens-accent), var(--lens-accent)) 14px calc(100% - 14px) / 14px 2px no-repeat,
    linear-gradient(var(--lens-accent), var(--lens-accent)) 14px calc(100% - 14px) / 2px 14px no-repeat,
    linear-gradient(var(--lens-accent), var(--lens-accent)) calc(100% - 14px) calc(100% - 14px) / 14px 2px no-repeat,
    linear-gradient(var(--lens-accent), var(--lens-accent)) calc(100% - 14px) calc(100% - 14px) / 2px 14px no-repeat,
    linear-gradient(180deg, var(--lens-tint), var(--lens-tint)),
    var(--surface);
}

.cloud-word {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  border: 0;
  background: transparent;
  color: var(--green);
  /* 濃さ --sure（0〜1）で灰色から向きの色へ寄せる（D-012）。--sure の無い差の 2 段は 1＝今の色のまま。 */
  color: color-mix(in oklab, var(--green) calc(var(--sure, 1) * 100%), var(--muted));
  font-size: clamp(20px, calc(var(--size) * 1.28), 72px);
  font-weight: 900;
  letter-spacing: 0;
  line-height: 1.08;
  transition: transform 180ms ease, opacity 220ms ease, filter 220ms ease;
}

.cloud-word.negative {
  color: var(--red);
  color: color-mix(in oklab, var(--red) calc(var(--sure, 1) * 100%), var(--muted));
}

.cloud-word small {
  color: var(--muted);
  font-size: max(11px, calc(var(--size) * 0.25));
  font-weight: 700;
}

.cloud-word:hover {
  transform: translateY(-2px);
}

/* Focus + Context: 現在の視界から外れたタグは消さずに背景へ沈めて残す */
.cloud-ghosts {
  width: 100%;
  margin-top: 22px;
  padding-top: 14px;
  border-top: 1px dashed var(--line);
  text-align: center;
}

.cloud-ghosts-label {
  display: inline-block;
  margin-bottom: 10px;
  color: var(--muted);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.04em;
  opacity: 0.78;
}

.cloud-ghost-words {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: baseline;
  gap: 8px 16px;
}

.cloud-word.is-ghost {
  color: var(--muted);
  opacity: 0.28;
  filter: grayscale(1);
  font-weight: 700;
}

.cloud-word.is-ghost:hover {
  opacity: 0.72;
  transform: none;
}

/* 雲の下へまとめた分析データ帯（輪郭・広がり・勢い・漏斗図） */
.analysis-deck {
  border-top: 1px solid var(--line);
  background: var(--surface);
}

.analysis-deck-head {
  padding: 16px 22px 10px;
  border-bottom: 1px solid var(--line);
  background: var(--surface-2);
}

.analysis-deck-head h2 {
  margin: 0;
  font-size: 16px;
}

.analysis-deck-head p {
  margin: 4px 0 0;
  color: var(--muted);
  font-size: 12px;
}

.analysis-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.analysis-grid > figure {
  border-right: 1px solid var(--line);
}

.analysis-grid > figure:nth-child(2n) {
  border-right: 0;
}

@media (max-width: 780px) {
  .view-controls,
  .analysis-grid {
    grid-template-columns: 1fr;
  }

  .analysis-grid > figure {
    border-right: 0;
  }
}

@media (pointer: coarse) {
  .view-seg {
    min-height: 44px;
  }

  .lens-chip,
  .lens-reset {
    min-height: 36px;
  }
}

@media (prefers-contrast: more) {
  .cloud-word.is-ghost {
    opacity: 0.45;
  }
}

@media (forced-colors: active) {
  .lens-stage[data-lens="active"] {
    border: 2px solid Highlight;
  }

  .view-seg.is-active {
    border: 2px solid Highlight;
  }
}

.empty-state {
  width: 100%;
  padding: 26px;
  background: var(--surface-2);
  border: 1px dashed var(--line);
  border-radius: 8px;
  color: var(--muted);
  text-align: center;
  font-weight: 800;
}

.tag-list {
  display: grid;
  border-top: 1px solid var(--line);
}

.tag-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 18px;
  align-items: center;
  padding: 16px 22px;
  border-bottom: 1px solid var(--line);
}

.tag-row h3 {
  margin: 0;
  font-size: 18px;
}

.tag-row p {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 13px;
  font-weight: 800;
}

.vote-buttons {
  display: flex;
  gap: 8px;
}

.vote-buttons button {
  min-height: 44px;
  padding: 0 14px;
  font-weight: 900;
}

/* 票の色は凡例どおり、賛成は緑・反対は赤（2026-12-13 点検 ④。前は黄色の絵文字だった） */
.vote-buttons button.vote-up,
.vote-counts .vote-up {
  border-color: color-mix(in oklab, var(--green) 55%, var(--line));
  color: var(--green);
}

.vote-buttons button.vote-down,
.vote-counts .vote-down {
  border-color: color-mix(in oklab, var(--red) 55%, var(--line));
  color: var(--red);
}

.vote-buttons button.vote-up:hover { background: color-mix(in oklab, var(--green) 8%, var(--surface)); }
.vote-buttons button.vote-down:hover { background: color-mix(in oklab, var(--red) 8%, var(--surface)); }

.tag-form {
  padding: 18px 22px 22px;
}

.tag-form div {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 92px;
  gap: 10px;
}

.tag-form input {
  min-height: 44px;
  padding: 0 12px;
}

@media (max-width: 980px) {
  .toolbar {
    align-items: stretch;
    flex-direction: column;
  }

  .entity-hero,
  .content-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .view-controls,
  .toolbar-controls,
  .tag-row,
  .tag-form div {
    grid-template-columns: 1fr;
  }

  .cloud {
    min-height: 300px;
    justify-content: flex-start;
  }

  .cloud-word {
    width: 100%;
    justify-content: space-between;
    text-align: left;
  }

  .vote-buttons {
    width: 100%;
  }

  .vote-buttons button {
    flex: 1;
  }
}

/* 票数の表示（投票ボタンは投稿・投票の画面の的で入れる） */
.vote-counts {
  display: flex;
  gap: 8px;
}

.vote-counts span {
  min-height: 38px;
  padding: 6px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  font-weight: 900;
}

/* 全体との差（Q-011）。<details> で開く追加の 1 枚 */
.view-diff {
  border-top: 1px solid var(--line);
  padding: 18px clamp(16px, 3vw, 28px);
}

.view-diff summary {
  cursor: pointer;
  font-weight: 900;
}

.diff-note {
  color: var(--muted);
  font-size: 13px;
}

.diff-row h4 {
  margin: 14px 0 8px;
  font-size: 14px;
}

.diff-words {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px 18px;
}

.diff-words .cloud-word em {
  color: var(--muted);
  font-size: max(11px, calc(var(--size) * 0.28));
  font-style: normal;
  font-weight: 800;
}

/* ページの輪郭（D-013）。左が賛成・右が反対。視界を押した時は全体の輪郭を薄い線で重ねる。 */
.page-outline {
  margin: 0;
  padding: 14px 16px 10px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}

.page-outline svg {
  display: block;
  width: 100%;
  max-width: 320px;
  height: auto;
  margin: 0 auto;
}

.outline-up {
  fill: var(--green);
  fill-opacity: 0.75;
}

.outline-down {
  fill: var(--red);
  fill-opacity: 0.75;
}

.outline-all {
  fill: none;
  stroke: var(--muted);
  stroke-width: 1.2;
  stroke-dasharray: 3 2;
  opacity: 0.7;
}

.outline-axis {
  stroke: var(--line);
  stroke-width: 1;
}

.page-outline figcaption {
  margin-top: 8px;
  color: var(--muted);
  font-size: 12px;
  text-align: center;
}

/* 票の集まり方の帯（D-014）。全幅＝票のあるタグの数、濃い部分＝実質のタグ数、点線の端＝まだ固まっていない。 */
.vote-spread {
  margin: 0;
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}

.vote-spread svg {
  display: block;
  width: 100%;
  max-width: 320px;
  height: auto;
  margin: 0 auto;
  overflow: visible;
}

.spread-labels {
  fill: var(--blue);
  fill-opacity: 0.18;
}

.spread-effective {
  fill: var(--blue);
  fill-opacity: 0.7;
}

.spread-end {
  stroke: var(--blue);
  stroke-width: 1.5;
}

.spread-open {
  stroke-dasharray: 2 2;
}

.spread-all {
  fill: none;
  stroke: var(--muted);
  stroke-width: 1;
  stroke-dasharray: 3 2;
  opacity: 0.7;
}

.spread-all-effective {
  stroke: var(--muted);
  stroke-width: 1.2;
  opacity: 0.7;
}

.vote-spread figcaption {
  margin-top: 6px;
  color: var(--muted);
  font-size: 12px;
  text-align: center;
}

/* 票の勢いの帯（D-017）。段階ごとのタグの割合を 1 本に積む。視界を押した時は全体の区切りを薄い枠で重ねる。 */
.vote-momentum {
  margin: 0;
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}

.vote-momentum svg {
  display: block;
  width: 100%;
  max-width: 320px;
  height: auto;
  margin: 0 auto;
  overflow: visible;
}

.momentum-rising { fill: var(--green); }
.momentum-peak { fill: var(--blue); }
.momentum-revived { fill: var(--orange); }
.momentum-fading { fill: var(--red); fill-opacity: 0.55; }
.momentum-few { fill: var(--muted); fill-opacity: 0.3; }

.momentum-all {
  fill: none;
  stroke: var(--muted);
  stroke-width: 1;
  stroke-dasharray: 3 2;
  opacity: 0.7;
}

.vote-momentum figcaption {
  margin-top: 6px;
  color: var(--muted);
  font-size: 12px;
  text-align: center;
}

.momentum-keys {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 2px 10px;
  margin-bottom: 4px;
}

.momentum-key::before {
  content: "";
  display: inline-block;
  width: 9px;
  height: 9px;
  margin-right: 4px;
  border-radius: 2px;
  background: var(--key, var(--muted));
}

.momentum-key-rising { --key: var(--green); }
.momentum-key-peak { --key: var(--blue); }
.momentum-key-revived { --key: var(--orange); }
.momentum-key-fading { --key: color-mix(in oklab, var(--red) 55%, var(--surface)); }
.momentum-key-few { --key: color-mix(in oklab, var(--muted) 30%, var(--surface)); }

/* 票の漏斗図（D-018）。票数（対数）と賛成の割合の散布図に、全体の割合と偶然の揺れの幅の線を引く。 */
.vote-funnel {
  margin: 0;
  padding: 10px 16px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}

.vote-funnel svg {
  display: block;
  width: 100%;
  max-width: 320px;
  height: auto;
  margin: 0 auto;
  overflow: visible;
}

.funnel-frame { fill: none; stroke: var(--line); stroke-width: 1; }
.funnel-center { stroke: var(--muted); stroke-width: 1; }
.funnel-limit { fill: none; stroke: var(--muted); stroke-width: 1; opacity: 0.7; }
.funnel-limit-outer { stroke-dasharray: 3 2; opacity: 0.5; }
.funnel-in { fill: var(--muted); fill-opacity: 0.45; }
.funnel-up { fill: var(--green); }
.funnel-down { fill: var(--red); }
circle.funnel-strong { stroke: var(--text, currentColor); stroke-width: 1; }

.vote-funnel figcaption {
  margin-top: 6px;
  color: var(--muted);
  font-size: 12px;
  text-align: center;
}

.funnel-names {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 2px 10px;
  margin-bottom: 4px;
}

.funnel-heading { font-weight: 600; }

.funnel-name::before {
  content: "";
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 4px;
  border-radius: 50%;
  background: var(--key, var(--muted));
}

.funnel-name-up { --key: var(--green); }
.funnel-name-down { --key: var(--red); }
`;
