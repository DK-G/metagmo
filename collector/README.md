# collector — 配信サイトのコメントを手元に貯める

Kira の PC で毎晩回す収集の道具です。Worker（本番）とは別に動き、本番の D1 には書きません。
集めたものは `D:\dev\shared\metagmo-comments\`（`METAGMO_COMMENTS_DIR` で変更可）の SQLite に入ります。

## 決まり（2026-12-11・12-12 Kira）

12-11「合法かつ本家に怒られない形」に、12-12「技術的に読めるなら集め、取り下げの問い合わせがあれば対応する」を足したもの。
「技術的に読める」は、ログインも細工もなしに、普通に開いた画面でコメントが読めること。ログインが要る・断りの応答が返る・CAPTCHA が出る取得元は入れません。

- **ブラウザで人と同じように読む**。話のページを開いてコメント欄の「もっと見る」を押し、画面に出た文字を読みます。ページの裏の API は直接呼びません。
- **ゆっくり読む**。話を開く間隔は 6〜10 秒、「もっと見る」は 1.5 秒ごと、1 回の実行で開く話は 60 まで（`src/policy.mjs`）。
- **同じ話を何度も読まない**。公開から 30 日までは 6 日ごと、120 日までは 30 日ごと、それより古い話は一度だけ読みます。
- **名乗る**。User-Agent に `metagmo-collector/0.1 (+https://metagmo.com/about)` を足します。
- **止まる**。規約のページから版の目印（取得元ごとの `termsMarker`）が消えたら、その取得元は読みません。401・403・429・5xx が返ったら、その回の残りを止めます。
- **外に出すのは集計だけ**。コメントの本文とニックネームは公開しません（著作権法 30 条の 4 の解析の範囲）。本文は分類のためだけに手元に置きます。
- **求めがあれば消して、以後も読まない**。下の「取り下げの求めが来たら」。

取得元を選んだ根拠は `D:\dev\agents\reports\metagmo-manga-sources-2026-12-11-survey.md` にあります。

## 取り下げの求めが来たら

宛先は `/about` に載せた hello@omotesite.com です。求めの範囲に合わせて 1 つ流すと、手元の分が消え、`takedowns.json` に載って次の収集から読まなくなります。

```
node src/takedown.mjs source  mgpk            # 取得元まるごと
node src/takedown.mjs work    mgpk 01524      # 作品 1 つ（targets.json の seriesId）
node src/takedown.mjs episode mgpk 447433     # 話 1 つ（話の URL の末尾の番号）
node src/takedown.mjs find    mgpk "本文の一部"  # コメントの id を探す（消さない）
node src/takedown.mjs comment mgpk <id>       # コメント 1 件
```

続けて次の 2 つをします。

1. `takedowns.json` を commit する。毎晩動くのは `D:\dev\repos\metagmo` なので、そこで流すか、main に入れる。
2. サイトに票が出ていれば https://metagmo.com/admin/manga で消す。取得元まるごとか、作品 1 つの単位で選べる。話 1 つ・コメント 1 件の求めは、票が件数でしか残っておらず分けられないので、作品の単位で消す。

`takedowns.json` に相手の名前や連絡先は書きません。一覧が読めない・形がおかしい時は、収集を始めずに止まります。

## 対応している取得元

| id | サイト | 話のたどり方 | コメント |
|---|---|---|---|
| `mgpk` | マガポケ | 公式の RSS | 画面のいいね順に出る分を全部（2,000 件まで。12-13 から。画面の総数より少ないことがある） |
| `webry` | サンデーうぇぶり | `#episode-json` の前の話・次の話 | 全部 |
| `mangaone` | マンガワン | 「前話」「次話」のボタン | 全部 |
| `mangapark` | マンガPark | 作品ページの一覧のうち、無料の話だけ | 「コメントを全部見る」を押して全部 |

表示の件数より少し少なく読めることがあります。本家で消されたコメントも件数に入っているようです（マンガPark で番号の抜けを 2026-12-12 に確認。マガポケは番号が無く未確認）。
コミックDAYS と少年ジャンプ＋は、規約に明文の禁止があるので入れていません（12-05 の決定を、12-12 の方針の後も 12-13 に Kira が「入れないまま」と決めた）。

## 使い方

```
cd collector
npm ci
node src/collect.mjs                # targets.json の作品を読む
node src/collect.mjs --source mgpk --max-pages 3  # 試しに 1 つの取得元で 3 話だけ
node src/trend.mjs                  # exports/ に episodes.csv と monthly.csv（本文なし）
npm test                            # 決まりの単体テスト
```

作品は `targets.json` に足します。`mgpk`・`mangapark` は `seriesId` だけ、`webry`・`mangaone` は `start`（その作品のどの話の URL でもよい）も要ります。新しい話 → 読み直し → `backfillDays`（既定 400 日）までのさかのぼり、の順に全部の作品を見ます。
途中で止まった取得元があると終了コードは 2 になり、理由が `collect.log` と `runs` 表に残ります。

## 毎晩回す

main へ統合したあと、`D:\dev\repos\metagmo\collector` で `npm ci` を流してから、次を実行します。

```
powershell -ExecutionPolicy Bypass -File D:\dev\repos\metagmo\collector\register-task.ps1
```

毎日 03:23 に動きます。記録は `D:\dev\shared\metagmo-comments\collect.log` と、DB の `runs` 表に残ります。

## 分類して本番の票にする（2026-12-13 Kira 決定）

毎晩の流れは 2 つに分かれています。

| いつ | 誰が | 何を |
|---|---|---|
| 夕方 | Claude の定期実行（scheduled task `metagmo-comment-classify`） | `node src/pending.mjs` で未分類のコメントを書き出し、読んで 13 タグに分け、`node src/label.mjs <ファイル>` で手元の `labels` 表に記録する |
| 03:23 | Windows のタスク（`nightly.mjs`） | `publish.mjs` で記録した分類を本番の「本家の票」に入れ、続けて `collect.mjs` で集める |

- 分け方は D-028（`spec.md` §7）: 1 コメント = 1 票。批判も選り分けずに数え、ほかに当たらない感想は「その他」。`none` は作品と関係のない宣伝と意味の取れないものだけで、票にしないが読んだ件数には入る。
- 本番に書くのは node（`publish.mjs` → `wrangler d1 execute --remote`）で、Claude は本番に触れない。書くのは漫画の話の本家の票（BOT の印つきの票・`vote_imports`・`comments_done_at`）だけ。無人で書いてよい根拠は `D:\dev\AGENTS.md`「統合（merge / push）の権限」の例外（2026-12-13）。
- 票の id はコメントから決める（`mc-<取得元>-<コメントの id>`）ので、二度流しても増えない。取り下げでコメントを消すと、次の夜にその票も本番から消える。ただし 12-13 に件数だけで入れた 15 話・3,033 件（`labels.tag` が `(集計のみ)`）はコメントごとに消せないので、作品の単位で `/admin/manga` から消す。
- 試すとき: `node src/publish.mjs --dry-run`（本番の話の一覧を読むだけで書かない。SQL は `publish-*.sql` に残る）。
- その話だけのタグ（D-029）: 同じ点を言うコメントが 10 件以上かつ読んだ件数の 1 割以上なら、`node src/episode-tag.mjs add <取得元> <話> <名前>` で名前を足してから、その名前で分ける（1 話 2 つまで・20 字以内）。名前は `episode-tags.json` に残り、本番には `publish.mjs` がタグを作る（id は `mt-`）。
- 分け直す: `node src/label.mjs --replace --rebuild <ファイル>` で付け直し、次の `publish.mjs` でその話の本家の票をいったん全部消して入れ直す。件数だけで入れた分（`(集計のみ)`）が残る話は入れ直さない（全部分け直してから）。
- ファクト: 本家の票を入れた話には、`publish.mjs` が「<取得元>のコメント欄は<日時>の時点で N 件。そのうち M 件を読み、K 件を本家の感想の票にした」を 1 行置く（id は `mf-`。入れるたびに書き換える）。
