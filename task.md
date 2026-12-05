<!-- CURRENT-START -->
## 現在地（2026-12-02 本番公開）
- フェーズ: R1 MVP。土台は Cloudflare Workers＋D1（決定 2026-10-10、`spec.md` §7）。的の順番と採否の正本は `D:/dev/agents/queue/metagmo.md`。
- **12-02 に https://metagmo.com で初公開**（Kira 同席、`docs/RELEASE.md` を上から）。ドメインは Kira が Cloudflare で購入、Worker の独自ドメインにつなぎ workers.dev は閉じた。Worker 版 82127f87、本番 D1 `metagmo`（APAC、migration 0001〜0005）。
- 守り: Turnstile ウィジェット「metagmo」（metagmo.com・マネージド）、秘密鍵 2 つは `wrangler secret`（IP_HASH_KEY の控えは `D:\secrets\metagmo\`）。`/admin`・`/admin/*` は Access アプリ「metagmo.com」＋ポリシー「metagmo-admin」（Kira のメール 1 つ）。
- 公開後の確認: `/`・`/about`・`/new` 200、`/admin/*` は Access へ 302、Turnstile なしの書き込みは 403、`/new` の Turnstile は「成功」表示。**本物のトークンで書き込みが通ること（最初の 1 ページ）と `/admin/reports` へのログインは未確認**（Kira）。
- main: 12-04 に Q-022 票の勢いの帯（D-017、`src/momentum.ts`）を統合（Kira「採用して統合」）。同日本番公開（Worker 77723cfe。本番にページが無く帯は未目視、`/about` の新文言で版を確認）。
- 12-05 D-021 漫画の区画を統合して本番公開（Kira「コメント無しで出す」「Push and deploy」）。main 252a1ad を push、本番 D1 に 0006 と `scripts/manga-works.sql`（取得元 mgpk・10 作品）、Worker 859f7fce・Cron `0 16 * * *`。マガポケのコメントは取らない（`mgpk` は止めたまま・`FETCHERS` は空）。
- 公開後: `/manga`・作品ページ・`/about`・sitemap 200、`/admin/manga` は Access へ 302。**話のページは最初の 01:00（12-06）の実行で出る＝未確認**。紹介 ID の鍵（`wrangler secret put AMAZON_ASSOCIATE_TAG` / `RAKUTEN_AFFILIATE_ID`）は未投入で、単行本のボタンは出ていない（Kira）。
- 枝 `feat/site-loop`（未 merge・12-05）: Q-024 サイト内の周回。話のページに前の話・次の話と同じ作品のほかの話、同じ作者の作品（作品のページにも）、「ほかの人はこんなページも見ています」（migration 0007 `page_views`。IP を日付つきで HMAC した値だけ・cookie なし・クローラー除外・延べ 3 人以上・90 日で Cron が消す）、`/about#views`。本番には 0007 の migration が要る。
- 次: 12-06 朝に Cron の成功と話のページを確かめる（`docs/RELEASE.md` §8）→ Q-024 の統合と公開。Q-023 票の漏斗図はその後。
<!-- CURRENT-END -->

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
