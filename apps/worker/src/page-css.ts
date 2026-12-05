// ページの見た目。docs/prototype/globals.css をそのまま写し、票数の表示だけ足した。

export const PAGE_CSS = `
:root {
  --bg: #f4f6f1;
  --ink: #17231f;
  --muted: #66746d;
  --line: #d9e0d8;
  --surface: #ffffff;
  --surface-2: #ebf1ec;
  --green: #0d6b57;
  --blue: #255fd4;
  --orange: #c46722;
  --red: #b23b3b;
  --shadow: 0 20px 70px rgba(23, 35, 31, 0.12);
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
  font-family: Inter, "Noto Sans JP", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  line-height: 1.6;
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

.app-shell {
  min-height: 100vh;
}

.topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 18px clamp(18px, 4vw, 56px);
  background: rgba(244, 246, 241, 0.88);
  border-bottom: 1px solid rgba(217, 224, 216, 0.86);
  backdrop-filter: blur(16px);
}

.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--ink);
  font-weight: 900;
  text-decoration: none;
}

.brand-mark {
  display: grid;
  width: 34px;
  height: 34px;
  place-items: center;
  background: var(--ink);
  border-radius: 8px;
  color: white;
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
  background: var(--green);
  border-color: var(--green);
  color: white;
}

.entity-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: clamp(28px, 5vw, 72px);
  align-items: end;
  padding: clamp(44px, 7vw, 84px) clamp(18px, 4vw, 56px) 34px;
}

.entity-type {
  margin: 0 0 10px;
  color: var(--green);
  font-size: 13px;
  font-weight: 900;
}

.entity-hero h1 {
  margin: 0;
  max-width: 860px;
  font-size: clamp(42px, 8vw, 88px);
  line-height: 0.96;
  letter-spacing: 0;
}

.entity-hero p:not(.entity-type) {
  max-width: 720px;
  margin: 22px 0 0;
  color: var(--muted);
  font-size: clamp(16px, 2vw, 20px);
}

.hero-stats {
  display: grid;
  grid-template-columns: repeat(3, 92px);
  gap: 10px;
}

.hero-stats div {
  padding: 16px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 8px;
  text-align: center;
  box-shadow: 0 12px 40px rgba(23, 35, 31, 0.07);
}

.hero-stats strong {
  display: block;
  font-size: 30px;
  line-height: 1;
}

.hero-stats span {
  color: var(--muted);
  font-size: 12px;
  font-weight: 900;
}

.content-grid {
  display: grid;
  grid-template-columns: minmax(300px, 0.42fr) minmax(0, 1fr);
  gap: 22px;
  padding: 0 clamp(18px, 4vw, 56px) clamp(48px, 7vw, 82px);
}

.facts-panel,
.tag-experience {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 8px;
  box-shadow: var(--shadow);
}

.facts-panel {
  align-self: start;
  padding: 22px;
}

.section-title h2,
.toolbar h2 {
  margin: 0;
  font-size: 26px;
  line-height: 1.1;
}

.section-title p,
.toolbar p {
  margin: 8px 0 0;
  color: var(--muted);
}

.facts-list {
  display: grid;
  gap: 12px;
  margin: 22px 0;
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
  color: var(--green);
  font-size: 13px;
  font-weight: 900;
  text-decoration: none;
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
  background: #fbfcfa;
  color: var(--ink);
  outline: none;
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
  overflow: hidden;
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
  gap: 12px;
  padding: 18px 22px;
  background: #f8faf6;
  border-bottom: 1px solid var(--line);
}

.view-button {
  display: grid;
  gap: 5px;
  min-height: 70px;
  padding: 12px;
  color: var(--ink);
  text-align: left;
  text-decoration: none;
}

.view-button span {
  color: var(--muted);
  font-size: 13px;
  font-weight: 900;
}

.view-button strong {
  font-size: 18px;
  line-height: 1.15;
}

.view-button.state-1 {
  background: #eaf1ff;
  border-color: #acc4ff;
  color: var(--blue);
}

.view-button.state-2 {
  background: #fff0e4;
  border-color: #f0bc8a;
  color: var(--orange);
}

.cloud {
  display: flex;
  min-height: 340px;
  align-items: center;
  justify-content: center;
  align-content: center;
  gap: 14px 20px;
  flex-wrap: wrap;
  padding: clamp(26px, 5vw, 52px);
  background:
    radial-gradient(circle at 20% 20%, rgba(13, 107, 87, 0.08), transparent 30%),
    radial-gradient(circle at 80% 70%, rgba(37, 95, 212, 0.07), transparent 32%),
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
  color: color-mix(in srgb, var(--green) calc(var(--sure, 1) * 100%), var(--muted));
  font-size: var(--size);
  font-weight: 900;
  letter-spacing: 0;
  line-height: 1;
}

.cloud-word.negative {
  color: var(--red);
  color: color-mix(in srgb, var(--red) calc(var(--sure, 1) * 100%), var(--muted));
}

.cloud-word small {
  color: var(--muted);
  font-size: max(11px, calc(var(--size) * 0.28));
  font-weight: 800;
}

.cloud-word:hover {
  transform: translateY(-2px);
}

.empty-state {
  width: 100%;
  padding: 26px;
  background: #f8faf6;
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
  min-height: 38px;
  padding: 0 12px;
  font-weight: 900;
}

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
  .topbar,
  .toolbar {
    align-items: stretch;
    flex-direction: column;
  }

  .entity-hero,
  .content-grid {
    grid-template-columns: 1fr;
  }

  .hero-stats {
    grid-template-columns: repeat(3, minmax(0, 1fr));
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
.momentum-key-fading { --key: color-mix(in srgb, var(--red) 55%, var(--surface)); }
.momentum-key-few { --key: color-mix(in srgb, var(--muted) 30%, var(--surface)); }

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
