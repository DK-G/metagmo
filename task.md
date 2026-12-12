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
- 12-07〜08 視界セグメントバー・光学ファインダー・ゴースト表示・トップ体験デモ＋UI点検修正＋左端アコーディオンナビ・全幅ワードクラウド化（`feat/lens-ui` 99d4a3a〜e72e75a）を main に統合・push・本番 deploy（Worker 86dbd421）。
- 12-10 画面で読んだ感想の傾向を `/admin/manga` から手で入れる口を本番 deploy（main 17a3fca、Worker cfd416aa）。
- 12-12 票の後の「X で共有」（Q-025・D-023）を本番 deploy（main 9c7c50b、Worker e656f4e3。`?voted=` つきの URL で表示を確認、実際の票では未確認）。
<!-- CURRENT-END -->

## 引継ぎ（2026-12-11・コメントの収集を PC で回す `feat/comment-collector`）

- Kira 決定（12-11）: 本家のコメントは「合法かつ本家に怒られない形」で、**Kira の PC からブラウザで人と同じように読む**。裏の API は直接呼ばない。取得元の洗い出しは `D:\dev\agents\reports\metagmo-manga-sources-2026-12-11-survey.md`（候補はサンデーうぇぶり・マンガワン・マンガPark）。
- `collector/` を新設（Worker とは別。本番の D1 には書かない）。今はサンデーうぇぶり（GigaViewer）だけ対応。データは `D:\dev\shared\metagmo-comments\comments.db`。使い方と決まりは `collector/README.md`。
- 確認済み: 単体テスト 5 件、実サイトで「ふたりバス」6 話を収集（表示の件数と一致: 101/101・75/75）、2 回目は最近読んだ話を読まない。
- 未: (1) main へ統合 → `repos/metagmo/collector` で `npm ci` → `register-task.ps1` で毎晩 03:23 に登録 (2) マンガワンの読み方（話の一覧がリンクでない） (3) 分類（`ANTHROPIC_API_KEY` が手元にも本番にも無い）と、集計を本番の票へ入れる経路（無人で本番 D1 に書くのは禁止なので、入れるのは人が同席する時）。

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
