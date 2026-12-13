<!-- CURRENT-START -->
## 現在地（2026-12-02 本番公開）
- フェーズ: R1 MVP。土台は Cloudflare Workers＋D1（決定 2026-10-10、`spec.md` §7）。的の順番と採否の正本は `D:/dev/agents/queue/metagmo.md`。
- **12-02 に https://metagmo.com で初公開**（`docs/RELEASE.md`）。ドメインは Kira が Cloudflare で購入、Worker の独自ドメインにつなぎ workers.dev は閉じた。Worker 版 82127f87、本番 D1 `metagmo`（APAC、migration 0001〜0005）。
- 守り: Turnstile ウィジェット「metagmo」（metagmo.com・マネージド）、秘密鍵 2 つは `wrangler secret`（IP_HASH_KEY の控えは `D:\secrets\metagmo\`）。`/admin`・`/admin/*` は Access アプリ「metagmo.com」＋ポリシー「metagmo-admin」（Kira のメール 1 つ）。
- 公開後の確認: `/`・`/about`・`/new` 200、`/admin/*` は Access へ 302、Turnstile なしの書き込みは 403、`/new` の Turnstile は「成功」表示。**本物のトークンで書き込みが通ること（最初の 1 ページ）と `/admin/reports` へのログインは未確認**（Kira）。
- 12-04〜05 Q-022 票の勢いの帯（D-017、未目視）・Q-023 票の漏斗図（D-018）を本番公開。
- 12-05 D-021 漫画の区画を統合して本番公開。main 252a1ad を push、本番 D1 に 0006 と `scripts/manga-works.sql`（取得元 mgpk・10 作品）、Worker 859f7fce・Cron `0 16 * * *`。マガポケのコメントは取らない（`mgpk` は止めたまま・`FETCHERS` は空）。
- 12-06 01:00 の初回 Cron は成功: 10 作品で話のページ 11、前の話・次の話の帯も本番で出た。`page_views` は 12-06 昼で 55 人。紹介 ID は 12-06 に楽天・Amazon（`metagmo-22`）とも投入。
- 12-05 Q-024 サイト内の周回を統合・本番公開（main 3726ac6、本番 D1 に 0007）。前後の話・同じ作者・「ほかの人は…」（`page_views`・日付つき HMAC・cookie なし・90 日で消す）。
- 12-06 見た目の作り直し（Codex 1＋2 案）を `feat/design-refresh` に実装: 共通ナビ `src/site-shell.ts`（左の縦・狭い画面は上）、紙と墨・明朝、事実は墨・印象は朱（賛否の色は別）、トップと /manga に絵のヒーロー。本番公開（Worker 43a58529）。
- 12-06 その正体: 54 人は Tencent Cloud 等の偽 iPhone、1 人は作者。人の閲覧は 0。
- 12-07 偽物を外す `fix/view-filter-cloud` を main に統合・push・本番 deploy（Worker 3b5a56f5）。本番で偽 iPhone の閲覧が数えられないことを確認（page_views 151 のまま）。次: 12-14 に人の閲覧数を見る。
- 12-07〜12 見た目の作り直し（`feat/lens-ui`）・`/admin/manga` の手入力（12-10）・票の後の「X で共有」（12-12）を本番 deploy。
- **12-13 本家の感想を初めて本番へ**: main 7b96b40 を push、D1 に 0008・0009、Worker 657eca25。collector で本番 15 話のコメントを読み（`--reread --max-comments 2000` で画面のいいね順に出る分は全部、計 3,033 件。画面の総数 約 3,900 件には届かない話がある）、Claude が 13 タグに全部分けて 3,033 票（D-028、選り分けない・残りは「その他」。1,836 票を入れた後に 1,197 票を同じ取り込みへ足した）。15 話とも noindex が外れサイトマップに載った。SQL は `D:/dev/agents/reports/metagmo-comment-import/`。**同日、毎日の自動化を登録**: 16:30 に Claude の定期実行 `metagmo-comment-classify` が未分類を分けて手元の `labels` 表へ、03:23 に Windows のタスク `metagmo-comment-collector`（`nightly.mjs`）が本番へ入れて（node→wrangler。AGENTS.md の例外 12-13）から集める。手順は `collector/README.md`「分類して本番の票にする」と `D:/dev/agents/routines/metagmo-comment-classify.md`。最初の本番投入は 12-14 03:23 の予定（未確認）。
<!-- CURRENT-END -->

## 引継ぎ（2026-12-13 深夜・票の手間を最少に `feat/vote-ux`）

Kira「手間は最少にする方向で」＋本番の話のページを見ての指摘 3 つ。夜の列の `1213-captcha-near-votes`（D-027 の仮実装、今の main と page.ts で衝突）は使わず、今の main（25175a1）から作り直した。
- D-027（採用）: Turnstile を票の一覧のすぐ上へ移し `data-appearance="interaction-only"` に。ふつうは見えないまま裏で済み、操作が要る時だけそこにチェック欄が出る。トークンは callback でフォームの外の hidden（`form="tag-form"`）へ。済む前に押されたら送信を止め、済んだ時に押したボタンのまま送り直す（押し直し不要）。「押す前に確認を済ませて」の 1 行（voteHint）は消した。部品は `write-forms.ts` の `renderVoteCheck`。
- D-030（解消）: 一覧の先頭に見えない「投稿」ボタンを置き、タグの入力欄で Enter を押した時に先頭のタグへ賛成が入らないように（それまでは木の順で最初の票のボタンが既定になっていた）。
- 本家の感想の説明: 「（取得元）のコメントを抽出して丸め、タグにした票を含みます。詳細」の 1 行だけ見せ、出どころ・数え方・元のコメント欄・人の票だけで見るリンクは `<details>` に畳んだ。一画面目の注記も「（取得元）のコメントから数えた票を含みます。」に（「下に説明」をやめた）。
- 単行本の箱: 「PR」の印とリンクだけに。上の説明文と Amazon の決まった表記は消し、表記は全ページの足元（`SITE_FOOTER`）へ移した（Amazon の規約は「サイト上に」示すこと。/about にも元からある）。PR の印は景表法の広告の明示として残す。
- **12-14 本番へ**（Kira「本番まで出して」）: main 53b3151 を push、Worker cd57410c（前は e806ce37）、migration なし。`/`・`/manga`・`/about`・`/sitemap.xml`・話のページが 200。本物の鍵で、話のページのトークンが画面に何も出ないまま入ること（#vote-check の高さ 0）を Chrome で確認。本番で票は入れていないので、1 回押して票が入るところは手元（テスト鍵）でしか見ていない。


Kira「④〜⑧も実装」。点検の 8 項目のうち残り 5 つ（キャンバス https://claude.ai/artifact/Yaaaho3SpB5ExMUkfWABM3 ）。
- ④ 票の色: 票のボタンと数を 👍👎 から「賛成 N」（緑）・「反対 N」（赤）の文字に。票が本家の感想（BOT の印）だけのページは、レンズと詳しい図（輪郭・集まり方・勢い・揺れ）を `<details>` に畳む（`?nobot=1` などで来た時は開く。page.ts の `foldLenses`）。本番は人の票 1・本家の票 3,033 なので、いまはほぼ全部の話で畳まれる。
- ⑤ 視界の名前「BOT の票」→「本家の感想」（URL の値 `nobot` はそのまま）。/about・案内文・管理画面の説明も直した。
- ⑥ トップ: 話は「漫画の新しい話」のカードだけに出し（下の一覧は漫画の話を除いて「そのほかのページ」）、カードに上位の感想 2 つ（その他を除く）と票の総数。ヒーローの右は「例」のデモをやめ、いちばん票の多い話の横棒（票の話が無い時だけデモ）。/manga の新しい話も同じカード。
- ⑦「その他」は雲と票の行で最後、雲では灰色・語の大きさは 20px まで（数は D-028 のとおり残す）。
- ⑧ 論争の橙 `--orange` を #c46722 → #9a4a10（白文字で 3.95:1 → 6.25:1）。色の濃さの検査 test/design-tokens.test.ts（壊すと落ちるのを確かめた）。
- 検証: npm test 351 passed・typecheck・lint。手元の wrangler dev で PC と 375px（横はみ出しなし、ヒーローのカードが一画面目に収まる）。
- 12-13 夜 main へ統合（a24dbfd）・push・本番 deploy（Worker e806ce37、Kira 同席）。本番で `/`・`/about`・`/manga`・話のページ 2 枚が 200。トップは「いまは 15 話・3,034 票」とヒーローに いちばん票の多い話（第208話 668 票）、カード 10 枚・デモなし・「そのほかのページ」。第229話は レンズと図が畳まれ、👍 なし・「賛成 143」、行の最後が「その他」、雲の「その他」は 20px。/about に「BOT の票」なし。
- 未: D-027（確認欄を票の近くへ）は手付かず。

## 引継ぎ（2026-12-13・話のページの一画面目 `feat/episode-first-view`）

- 出どころ: 12-13 のデザイン点検（Claude Design のキャンバス https://claude.ai/artifact/Yaaaho3SpB5ExMUkfWABM3 の ①〜③）。Kira「①〜③を実装」。
- ① 題のすぐ下に「この話の感想」（票の多い順に 4 本＋「その他」は最後に灰色、反対があれば数を添える）と、票の欄へ飛ぶボタン。票が 0 なら「最初の 1 票を入れる」。一般の `/p/:id` も「このページの感想」で同じ枠（旧「事実／タグ」の数字は消した）。数えるのは視界を押していない全部の票。
- ② 漫画の話のページは、作品名を小さいリンク（作品ページ）、大見出しを話名だけ、作者・公開日を 1 行。`<title>`・og は今のまま全部の名前。
- ③ 票の欄は票のあるタグだけ行で出し、0 票のタグは「ほかのタグ（N）」のボタン群（押すと賛成 1 票、通報は下に畳む）。表記は「net 17 / total 17」→「17 票（反対があれば内訳）」。
- 部品は新しい `src/first-view.ts`、`page.ts` は差し込みだけ。migration なし。
- 検証: `npm test` 337 件・typecheck・lint 通過。「その他を最後へ」を壊すとテスト 2 本が落ちることを確認。手元（8795・見本の話を手で入れた D1）で PC と 375px を目視、横はみ出しなし、0 票のボタンは 44px。
- 12-13 夜 main へ統合（930cc88）・push・本番 deploy（Worker b57d2c85、Kira 同席）。本番で `/`・`/about`・`/manga`・話のページ 2 枚が 200、話のページの h1 が話名だけ・「この話の感想」と「ほかのタグ（N）」が出て、「net / total」が消えたことを確認。第229話（538 票）で「その他」177 票が最後に灰色で出る。
- 未: 確認欄を票のすぐ上へ移す件は D-027 のまま触っていない。④〜⑧ は手付かず。「その他」が最大の話では灰色の棒がいちばん長く出る（数は D-028 のとおり残す）。

## 引継ぎ（2026-12-12・コメントの収集と取り下げ `feat/comment-collector`）

- Kira 決定（12-12・D-025）: **技術的に読めるなら集め、取り下げの問い合わせがあれば対応する**。読み方は 12-11 の決まりのまま（Kira の PC のブラウザで人と同じように読む。裏の API は呼ばない）。
- `collector/`: マガポケ（本番の 10 作品）・サンデーうぇぶり・マンガワン・マンガPark に対応。4 サイトとも実サイトで 2〜4 話ずつ読み、表示の件数と照合済み。取り下げは `src/takedown.mjs`（実データで消す・次回読まない・一覧が壊れていたら始めないを確認）。手順は `collector/README.md`。
- Worker: `/about#contact` に宛先 hello@omotesite.com、`/admin/manga` に作品の単位の取り下げ、migration `0008`。**未公開**（手順は `docs/RELEASE.md` §9。migration が先）。
- 未:
  1. （決定 12-13）コミックDAYS・少年ジャンプ＋は対象に入れない（spec.md D-025）。
  2. main へ統合 → 本番へ（§9）→ `repos/metagmo/collector` で `npm ci` → `register-task.ps1` で毎晩 03:23 に登録。`/about` の説明が本番に出てから登録する。
  3. 集めたコメントを分類して本番の票にする経路（`ANTHROPIC_API_KEY` が無い。無人で本番 D1 に書くのは禁止なので、入れるのは人が同席する時）。

## 引継ぎ（2026-10-20・Q-011 の統合）

- 夜の列の `agent/metagmo/1020-page-diff`（差の 2 段）に D-007・D-008 を足して `agent/metagmo/1020-diff-decisions` で main へ統合（Kira の指示）。判断は `spec.md` §7。

# メタグモ タスクリスト

的（Q-xxx）の中身と順番は `D:\dev\agents\queue\metagmo.md`、判断の記録は `spec.md` §7。ここは R1 の進み具合の一覧だけを持つ。2026-10-17 以前の詳細（各 R1 の細目・2026-06-03 の作業方針）は `docs/archive/task-2026-10-17.md`。

## 作業方針
- ファクトは中立・出典必須、タグは主観ラベルという分離を崩さない。
- UI は Wiki / 掲示板 / 検索結果に近い、初見で迷わない配置にする。見た目の手本は `docs/prototype/`。
- 荒らし対策（Q-007）とモデレーションは後付けにしすぎない。

## R1 チェックリスト
1. [x] R1-1 DB スキーマ定義（`apps/worker/migrations/`）
2. [x] R1-2 API ルート実装・認証なし（Q-002。契約は `README.md`）
3. [x] R1-3 ワードクラウド表示（Q-005。`/p/:id`、単語サイズ = ネットスコア）
4. [x] R1-4 視界ボタン（直近一週間・合意・論争）— 集計・API・ページへの組込みまで済み（Q-003/Q-006）。
5. [x] R1-5 タグ検索・並び替え（Q-004。score_desc / newest）

## R1 付帯（番号外）
- [x] トップ `/` のページ一覧（Q-012、10-19 main 統合）
- [x] 「全体との差」の上下 2 段（Q-011、10-20 main 統合）
- [ ] 匿名の投稿・投票の荒らし対策: Turnstile と IP ごとの流量制限（Q-007。旧「CAPTCHA/30 秒クールダウン」）
- [ ] 通報→一時非表示、モデレーターの確認ページ（まだ的にしていない）
