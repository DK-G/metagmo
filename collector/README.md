# collector — 配信サイトのコメントを手元に貯める

Kira の PC で毎晩回す収集の道具です。Worker（本番）とは別に動き、本番の D1 には書きません。
集めたものは `D:\dev\shared\metagmo-comments\`（`METAGMO_COMMENTS_DIR` で変更可）の SQLite に入ります。

## 決まり（2026-12-11 Kira「合法かつ本家に怒られない形」）

- **ブラウザで人と同じように読む**。話のページを開いてコメント欄の「もっと見る」を押し、画面に出た文字を読みます。ページの裏の API は直接呼びません。
- **ゆっくり読む**。話を開く間隔は 6〜10 秒、「もっと見る」は 1.5 秒ごと、1 回の実行で開く話は 60 まで（`src/policy.mjs`）。
- **同じ話を何度も読まない**。公開から 30 日までは 6 日ごと、120 日までは 30 日ごと、それより古い話は一度だけ読みます。
- **名乗る**。User-Agent に `metagmo-collector/0.1 (+https://metagmo.com/about)` を足します。
- **止まる**。規約のページから版の目印（`src/gigaviewer.mjs` の `termsMarker`）が消えたら、その取得元は読みません。401・403・429・5xx が返ったら、その回の残りを止めます。
- **外に出すのは集計だけ**。コメントの本文とニックネームは公開しません（著作権法 30 条の 4 の解析の範囲）。本文は分類のためだけに手元に置きます。
- **言われたら全部消す**。`node src/purge.mjs <取得元>` で、その取得元の分を消します。

取得元を選んだ根拠は `D:\dev\agents\reports\metagmo-manga-sources-2026-12-11-survey.md` にあります。

## 対応している取得元

| id | サイト | 読み方 |
|---|---|---|
| `webry` | サンデーうぇぶり | GigaViewer。ページに埋め込まれた `#episode-json` で前の話・次の話をたどる |

マンガワンとマンガParkは未対応です。マンガワンは話の一覧がリンクになっておらず、たどり方がまだ決まっていません。

## 使い方

```
cd collector
npm ci
node src/collect.mjs                # targets.json の作品を読む
node src/collect.mjs --max-pages 3  # 試しに 3 話だけ
node src/trend.mjs                  # exports/ に episodes.csv と monthly.csv（本文なし）
node src/purge.mjs webry            # 取得元 1 つ分を全部消す
npm test                            # 決まりの単体テスト
```

作品は `targets.json` に足します。`start` はその作品のどの話の URL でもかまいません。次の話を最新まで、前の話を `backfillDays`（既定 400 日）までたどります。

## 毎晩回す

main へ統合したあと、`D:\dev\repos\metagmo\collector` で `npm ci` を流してから、次を実行します。

```
powershell -ExecutionPolicy Bypass -File D:\dev\repos\metagmo\collector\register-task.ps1
```

毎日 03:23 に動きます。記録は `D:\dev\shared\metagmo-comments\collect.log` と、DB の `runs` 表に残ります。
