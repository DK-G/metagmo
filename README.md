# メタグモ (metagmo) モノレポ概要

メタグモは、Wikipediaのように「事実（ファクト）」を集積するページを土台に、誰でもタグで主観を可視化できるSNSを構築するプロジェクトです。ユーザーは視界（フィルタ）を切り替え、ものの見え方の差分を体験できます。このリポジトリは、Cloudflare Workers と D1 の上に載る npm workspaces のモノレポです。Worker が API とページの両方を返します。

## リポジトリ構成
- `apps/worker/`: 本体の Cloudflare Worker（TypeScript）。`migrations/` に D1 の表、`test/` に手元の D1 で動くテスト、`scripts/` に手元専用の道具（見本データ `seed-local.sql`・BOT の票 `bot-votes.mjs`）。
- `docs/`: 公開の手順 `RELEASE.md`、画面の試作 `prototype/`、古い計画 `archive/`。仕様書 `metagmo_spec.md` は直下。
- `GEMINI.md`, `RoadMap.md`, `task.md`: 開発計画と日々のタスク管理用ドキュメント。

## 技術スタック
- **土台:** Cloudflare Workers + D1（TypeScript）。決定の経緯と見直す条件は `spec.md` §7。
- **画面:** Worker がページの HTML を返します。
- **モノレポ管理:** npm workspaces
- **テスト:** vitest + `@cloudflare/vitest-plugin`（手元の D1）
- **ログイン:** MVP にはありません。導入を決めた時に土台を見直します。

## 必須環境
- Node.js 18 以上。
- npm 10 以上（workspaces 利用。`package.json` の `packageManager` は `npm@10.8.2`）。

## 初期セットアップ
1. 依存関係を一括インストール: `npm install`
2. テスト: `npm test`（手元の D1 に `apps/worker/migrations/` を当てて実行します。鍵や環境変数は要りません）
3. 手元の D1 に見本データを入れる: `npm run seed:local`（migration を当ててから、ページ 3 つ・ファクト・タグ・票を入れる。何度流しても同じ姿に戻り、手で足したページには触らない。**本番には流さない**）
4. Worker を手元で起動: `npm --workspace apps/worker run dev`（書き込みは手元に秘密鍵を置かないので 503。読む側と視界は見本データで確かめられる）

## 開発時によく使うコマンド
- テスト: `npm test`
- 型検査: `npm run typecheck`
- リント: `npm run lint`（`apps/worker` が対象）
- 見本データ: `npm run seed:local`

## 公開

本番の D1 の作成・鍵の投入・deploy・公開後に確かめる URL は `docs/RELEASE.md`。人が同席して上から打つ（まだ公開していない）。

## 一覧APIの検索・並び替え

- `GET /api/entities?q=東京&sort=newest`: タイトルまたはタグの部分一致でページを検索（同じページは1件）。既定は新着順。
- `GET /api/entities?sort=score_desc`: ページの全タグの up − down の合計順。票のないページは0。
- `GET /api/entities/:id/tags?q=東京&sort=newest`: タグ文言の部分一致。既定は `score_desc`。`recent`・`consensus`・`controversy` と併用可能で、スコアは視界内の票から計算。
- `q` は前後の空白を除き最大200文字。空なら全件。`%`・`_` も文字として扱う。ASCIIの大文字小文字は区別しない。並びは `score_desc` / `newest` のみ、同点は作成日時の降順・id順。ページの上限100件は検索と並び替えの後で適用。

## 書き込みの荒らし対策（Q-007）

- 書き込み（`POST` のページ・ファクト・タグ・投票）は、接続元 IP（`CF-Connecting-IP`）ごとの流量制限と Cloudflare Turnstile を通ってから受けます。実装は `apps/worker/src/guard.ts`。
- 流量: 10 分の固定窓で、投稿（ページ・ファクト・タグの合計）20 件・投票 60 票まで。超えると `429`（`Retry-After` つき）。回数は D1 の `rate_limits` 表（`migrations/0003`）。検証に落ちた試行も数えます。
- Turnstile: ウィジェットのトークンを `X-Turnstile-Token` ヘッダーで送ります。無い・落ちたら `403`。秘密鍵 `TURNSTILE_SECRET_KEY` が無い時は書き込みを止めます（`503`）。
- IP は生のまま保存しません（D-010）。秘密鍵 `IP_HASH_KEY` で HMAC-SHA256 した 16 進の値を、`rate_limits.ip` と `votes.ip_address` に入れて数え・比べます。鍵が無い時は書き込みを止めます（`503`、`ip_hash_not_configured`）。鍵を替えると過去の値とは突き合わなくなります。
- 公開時: `wrangler secret put TURNSTILE_SECRET_KEY` と `wrangler secret put IP_HASH_KEY`（Turnstile とは別の乱数）で鍵を入れます（鍵はリポジトリに置かない）。開発用の鍵も `D:/secrets/metagmo/` に保管し、`D:/dev` 内へ秘密値を保存しません。通常のテストは `vitest.config.ts` の公開テスト用 binding を使用し、本番の鍵を読みません。
- テストは外へ通信しません（`vitest.config.ts` の `outboundService` が siteverify の代役をします）。

## 通報で隠れたものを戻す・消す（Q-021・D-016）

- タグとファクトには「通報」ボタンがあり、`POST /p/:id/report` へ送ります（タグ・ファクトのフォームと同じ Turnstile と流量制限。投稿の枠に数えます）。
- 通報は `reports` 表（`migrations/0005`）に、対象の種別・id・接続元 IP の鍵つきハッシュ・日時で入ります。同じ接続元の同じ対象への通報は 1 件に数えます。
- 戻していない通報が 3 件集まると、その対象は `/p/:id`・視界の集計（輪郭・帯・全体との差を含む）・検索から隠れます。**行は消えません。**
- 確かめて戻す・消すのは、**画面か SQL で**行います。
  - 画面: `/admin/reports` に隠れているタグ・ファクト（ページ名・本文・通報数・最初の通報日時）が並び、各行の「戻す」「消す」で下の SQL と同じことをします（JS なし・noindex・`robots.txt` で外す。部品は `src/admin.ts`）。手元では `npm --workspace apps/worker run dev` で開けます。
  - 守り: 本番では Cloudflare Access（メールのワンタイムコード）が `/admin/*` の前に立ちます（手順は `docs/RELEASE.md` 5-2）。Worker は鍵・合言葉を持たず、多層の守りとして Access が付ける `Cf-Access-Jwt-Assertion` ヘッダーが無い要求を 403 にします（`wrangler.jsonc` の `ADMIN_REQUIRE_ACCESS`。`"0"` のときだけ外し、値が無い時も守る側に倒す。手元の `npm run dev` とテストは `"0"`）。
  - JWT の署名は今は検証しません。workers.dev の名前に Access を掛ければ、Access を通らない要求はそもそも Worker に届かず、ヘッダーの有無で設定漏れ（Access のアプリが無いまま deploy した等）を拾えれば足りるため。独自ドメインと workers.dev の両方を開ける形にする時に、チームの公開鍵で署名を検証するかを見直します。
  - 別のサイトから送らせる書き込みを避けるため、「戻す」「消す」は `Origin` が自分と違えば 403 にします。
- SQL で行う時は手元から打ちます。本番では `--local` を `--remote` に替えます（本番の操作は人が同席して行う）。

隠れているものの一覧:

```
npx wrangler d1 execute metagmo --local --command "SELECT target_type, target_id, COUNT(*) AS n FROM reports WHERE cleared_at IS NULL GROUP BY target_type, target_id HAVING n >= 3"
```

戻す（通報を「確かめ済み」にする。戻した後、同じ接続元はもう一度通報できません）:

```
npx wrangler d1 execute metagmo --local --command "UPDATE reports SET cleared_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE target_type = 'tag' AND target_id = '<id>'"
```

消す（タグなら票も一緒に消えます）:

```
npx wrangler d1 execute metagmo --local --command "DELETE FROM tags WHERE id = '<id>'"
```

## 進め方
- プロジェクトの全体像と目的は `GEMINI.md` を参照してください。
- 長期計画は `RoadMap.md`、日々の作業は `task.md` にて管理します。
- `task.md` には、RoadMap ID（例: `R1-1`）を見出しとして記録し、細分化したチェックボックスで管理します。

## コミットと PR 方針
- Conventional Commits (`type(scope?): summary`) を採用。
- 1 コミット 1 トピックを心がけ、関連タスク番号をメッセージや PR 説明に記載。
- コード変更時は `npm run lint` と必要なテストを実行し、結果を控えておく。

## 参考ドキュメント
- `metagmo_spec.md`: メタグモの全体仕様書。
- `GEMINI.md`: Gemini CLIとの対話のためのプロジェクト概要と開発方針。
- `RoadMap.md`: バージョン別タスク一覧。
- `task.md`: 進行中の詳細タスクとログ。
- `docs/` 配下の仕様書: 各機能の詳細仕様など。

## ライセンス
- 利用ライブラリのライセンスおよびクレジットは `docs/` に追記予定です。
