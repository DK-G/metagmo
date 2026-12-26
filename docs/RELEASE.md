# メタグモを公開する手順（Q-019）

> as_of: 2026-11-25（夜の列 Q-019 で作成。**ここに書いた操作は 1 つも実行していない**）
> 誰が: Kira が同席して、上から順に打つ。外へ出る操作（D1 の作成・鍵の投入・deploy）は取り消せないので、夜の列や無人の実行では行わない。
> **2026-12-02 に実行済み**（Kira 同席、https://metagmo.com）。手順との違い: 5 の deploy を 3 より先に打った（ホスト名を知るため）、ホスト名は workers.dev でなく独自ドメイン metagmo.com（`wrangler.jsonc` の `routes`、`workers_dev: false`）、鍵 IP_HASH_KEY は `D:\secrets\metagmo\set-ip-hash-key.ps1` で作って入れた。記録は `task.md` の CURRENT。
> 端末: PowerShell 5.1。コマンドはどれも `apps\worker` で打つ（`cd D:\dev\repos\metagmo\apps\worker`）。

## 0. 始める前に確かめる

1. 公開する commit が `main` にあり、origin へ push 済みであること（`git log -1 --oneline origin/main`）。
2. 検証 3 つが通ること（リポジトリの直下で `npm test`・`npm run typecheck`・`npm run lint`）。
3. 中身が組み上がること（何も送らない）: `npx wrangler deploy --dry-run`
   - 2026-11-25 の実測（main `1e3f293`＋Q-019）: `Total Upload: 89.62 KiB / gzip: 22.77 KiB`、binding は `env.DB (metagmo)` と `env.TURNSTILE_SITE_KEY ("1x00000000000000000000AA")` の 2 つ。秘密鍵 2 つは dry-run には出ない（`wrangler secret put` で入れるもので、`wrangler.jsonc` には書かない）。
4. Cloudflare にログインしていること: `npx wrangler whoami`（していなければ `npx wrangler login`）。

## 1. 本番の D1 を作る

```powershell
npx wrangler d1 create metagmo
```

出力の `database_id` を `apps/worker/wrangler.jsonc` の `d1_databases[0].database_id`（今は `00000000-0000-0000-0000-000000000000`）へ書き換える。この id は秘密でないので commit してよい（`chore(worker): 本番 D1 の id を入れる`）。

- 手元の開発とテスト（`--local`）は id を見ないので、書き換えた後もそのまま動く。

## 2. 表を作る（migration を当てる）

```powershell
npx wrangler d1 migrations apply metagmo --remote
```

当たるのは `migrations/0001_init.sql` 〜 `0005_reports.sql` の 5 つ。確かめる:

```powershell
npx wrangler d1 execute metagmo --remote --command "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name"
```

`entities`・`facts`・`history`・`rate_limits`・`reports`・`tags`・`votes`（と `d1_migrations` など D1 の表）が出ればよい。

- **見本データ（`npm run seed:local`）は本番に流さない。** 手元専用で、スクリプトも `--local` しか渡さない。

## 3. Turnstile のサイトキーを本番のものにする

1. Cloudflare のダッシュボード → Turnstile → ウィジェットを足す。ホスト名は公開する名前（`metagmo.<アカウント>.workers.dev`、独自ドメインを付けるならそれも）。種類は「マネージド」。
2. 出てきた**サイトキー**（秘密でない）を `wrangler.jsonc` の `vars.TURNSTILE_SITE_KEY`（今は公開のテスト用キー `1x00000000000000000000AA`）へ書き換えて commit する。
   - テストはこの値を env から読んで比べ、Turnstile の検証は代役で通るので、書き換えても `npm test` は通る（2026-12-02 に `tag-form.test.ts` の直書きを直した）。書き換えた後に一度 `npm test` を打って確かめる。
3. **秘密鍵**は次の 4 で入れる。ファイルにもリポジトリにも書かない。控えを残すなら `D:\secrets\metagmo\`（`D:\dev` の外）に置く。

## 4. 鍵を 2 つ入れる

Worker がまだ無い時は、`wrangler secret put` が Worker を作るか聞いてくる（作ってよい）。先に 5 の deploy をしてから入れても同じ（鍵が入るまで書き込みは `503` で止まり、読む側は動く）。

```powershell
npx wrangler secret put TURNSTILE_SECRET_KEY
```

聞かれたら 3 で出た Turnstile の秘密鍵を貼る。

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

出た 64 桁を `D:\secrets\metagmo\ip-hash-key.txt` に控えてから、

```powershell
npx wrangler secret put IP_HASH_KEY
```

に貼る。**Turnstile の鍵とは別の値にする**（D-010）。この鍵を後で替えると、それまでの流量の記録・票の接続元・通報の接続元と突き合わなくなる（同じ人がもう一度通報できるようになる）。だから控えを残す。

確かめる（値は出ず名前だけ）:

```powershell
npx wrangler secret list
```

## 5. deploy する

```powershell
npx wrangler deploy
```

出力の URL（`https://metagmo.<アカウント>.workers.dev`）を控える。

## 5-2. 管理のページ（`/admin/*`）を Cloudflare Access で守る（Q-021 の残り・D-019）

`/admin/reports`（通報で隠れたものを戻す・消す）は、Worker の中に鍵や合言葉を持たない。守りは Cloudflare Access に任せる。**Access のアプリを作る前に deploy すると、`/admin/*` は誰が開いても 403**（`wrangler.jsonc` の `ADMIN_REQUIRE_ACCESS` が `"1"` で、Access が付けるヘッダーが無いため）なので、順番が前後しても開きっぱなしにはならない。

1. Cloudflare のダッシュボード → Zero Trust（初めてならチーム名を決め、無料の枠を選ぶ）→ Access → Applications → Add an application → **Self-hosted**。
2. Application domain: 5 で出たホスト名（`metagmo.<アカウント>.workers.dev`。独自ドメインを付けたらそれも）、Path: **`admin/*`**。`/admin` そのものも守るなら Path `admin` の行をもう 1 つ足す。
3. Policy: Action「Allow」、Include「Emails」に **Kira のメール 1 つだけ**。ログインの方法は「One-time PIN」（メールのワンタイムコード）。
4. 確かめる（ブラウザ）:
   - 別のブラウザか秘密のウィンドウで `<URL>/admin/reports` → Access のログイン画面が出る（Worker の 403 でなく）。
   - 許可したメールでコードを受けて入る → 見出し「通報で隠れたもの」と一覧（空なら「隠れているものはありません。」）。
   - `curl.exe -s -o NUL -w "%{http_code}" <URL>/admin/reports` が `302` か `403`（Access が止めている）。`200` なら 2 の Path が違う。

## 6. 公開後に確かめる URL

上から開いて、書いた姿になっているかを見る。`<URL>` は 5 で出た URL。

| URL | 見えるはずの姿 |
|---|---|
| `<URL>/` | 見出しと検索欄、「ページはまだありません。」（本番は空から始まる）、右上に「＋ ページを作る」 |
| `<URL>/about` | メタグモとは・視界の読み方・IP は鍵つきハッシュだけ保存する旨 |
| `<URL>/robots.txt` | `Disallow: /api/`・`Disallow: /admin/` と sitemap の行。sitemap の URL が本番の URL になっている |
| `<URL>/sitemap.xml` | `/` と `/about`（ページを作ると `/p/:id` が増える） |
| `<URL>/new` | タイトル・要約のフォームと Turnstile のウィジェット（ウィジェットに「Testing only, always pass」と出ていないこと＝本番のサイトキーが効いている） |
| `<URL>/no-such-page` | 見出しつきの 404 の HTML |

書き込みを 1 回通す（ブラウザで）:

1. `/new` で見本のページを 1 つ作る → 新しい `/p/:id` へ移る。`503` なら 4 の鍵が入っていない。`403` なら Turnstile のホスト名（3-1）が違う。
2. そのページにファクト（出典 URL つき）とタグを 1 つずつ足し、タグに 👍 を押す → 票が 1 増える。
3. 視界ボタン（直近一週間・合意・論争・BOT の票）を押して `200` で描き直されること。
4. 確かめ用に作ったページを残さないなら消す:

```powershell
npx wrangler d1 execute metagmo --remote --command "DELETE FROM entities WHERE id = '<作ったページの id>'"
```

（ファクト・タグ・票は表の `ON DELETE CASCADE` で一緒に消える）

エラーを見るときは `npx wrangler tail`（Ctrl+C で止める）。

## 7. 戻すとき

- Worker を前の版へ: `npx wrangler rollback`（版の一覧は `npx wrangler deployments list`）。
- D1 を時刻で戻す: `npx wrangler d1 time-travel restore metagmo --timestamp <UNIX 秒か RFC3339>`（30 日まで）。
- 通報で隠れたものを戻す・消すのは `<URL>/admin/reports`（5-2 の Access を通って入る）。画面が使えない時は README「通報で隠れたものを戻す・消す」の SQL の `--local` を `--remote` に替える。

## 8. 漫画の区画を出す（D-021・2026-12-05 追加）

Kira 決定（12-05）: マガポケのコメントは取らずに出す（取得元 `mgpk` の `comments_enabled` は 0 のまま、`src/cron.ts` の `FETCHERS` は空）。apps/worker で打つ。

```powershell
npx wrangler d1 migrations apply metagmo --remote
```

0006 だけが当たる（0001〜0005 は 12-02 に当て済み）。続けて、取得元と 10 作品を入れる（`INSERT OR IGNORE` なので二度打っても同じ）:

```powershell
npx wrangler d1 execute metagmo --remote --file scripts/manga-works.sql
```

単行本のボタンを出すなら紹介 ID を鍵として入れる（Amazon のストア ID は持ち主の名前を含むのでリポジトリに書かない。入れない間はボタンが出ないだけ）:

```powershell
npx wrangler secret put AMAZON_ASSOCIATE_TAG
```

```powershell
npx wrangler secret put RAKUTEN_AFFILIATE_ID
```

`ANTHROPIC_API_KEY` は、コメントを取らない間は要らない。あとは 5 の `npx wrangler deploy`。出力の `schedule: 0 16 * * *` で Cron が付いたことを見る。

公開後に見る:

| URL | 見えるはずの姿 |
|---|---|
| `/manga` | 見出し「漫画」、「新しい話」と「作品」（10 作品）。話は最初の 01:00（日本時間）の実行の後に出る（それまでは空） |
| `/manga/mgpk-01524` | 作品の見出しと話の一覧、マガポケの作品ページへのリンク |
| `/manga/<作品>/<話>` | 公開日のファクト、固定の 10 個のタグ、「今の票は、このサイトで入った分だけです。」、`noindex` |
| `/admin/manga` | Access を通って、マガポケ（mgpk）が「本家の感想: 止めている」 |
| `/sitemap.xml` | `/manga` と作品のページ（話のページは本家の票が入るまで載らない） |

最初の 01:00 の後、`npx wrangler tail` を開いておくか、翌朝に Cloudflare のダッシュボードの Worker の「Cron イベント」で成功を見る。手元での同じ確認は `npx wrangler dev --test-scheduled` と `/__scheduled?cron=0+16+*+*+*`。

戻すとき: 区画ごと消すなら `/admin/manga` の「話のページごと全部消す」（取得元の行は止めた印として残る）。Worker は 7 の rollback（0006 の表は残っても前の版は読まない）。

## 9. 取り下げの受け皿を出す（D-025・2026-12-12 追加）

**先に migration、次に deploy**（新しい Worker の `/admin/manga` と Cron は 0008 の列を読むので、逆にすると落ちる）。apps/worker で打つ。

```powershell
npx wrangler d1 migrations apply metagmo --remote
```

```powershell
npx wrangler deploy
```

公開後に見る: `/about#contact` に宛先が出る、どのページのフッターにも「連絡先・取り下げ」がある、`/admin/manga` に「作品ごとの取り下げ」が並ぶ。hello@omotesite.com へ試しに 1 通送り、届くことも確かめる。

## 10. 単行本のリンクのクリックを数え始める（2026-12-24 追加）

**先に migration（0011）、次に deploy**（逆にすると、表ができるまでのクリックが数えられない。ページとリンクは動く）。apps/worker で打つ。

```powershell
npx wrangler d1 migrations apply metagmo --remote
npx wrangler deploy
```

公開後に見る: 話のページと作品のページを `?buy_test=1` を付けて開き、Amazon と楽天を 1 回ずつ押す。`testing = 1` の行だけが増えればよい。

クリックの読み方（`testing = 0` が本物。自分で押す時は必ず `?buy_test=1` を付ける）:

```powershell
npx wrangler d1 execute metagmo --remote --command "SELECT day, store, place, work_id, n FROM buy_clicks WHERE testing = 0 ORDER BY day DESC, n DESC LIMIT 50"
```

## 11. 読者の動きを数え始める（D-040・2026-12-26 追加）

**先に migration（0012）、次に deploy**（逆にすると、表ができるまでの分が数えられない。ページは動く）。apps/worker で打つ。

```powershell
npx wrangler d1 migrations apply metagmo --remote
npx wrangler deploy
```

公開後に見る: 話のページと作品のページを `?count_test=1` を付けて開き、「この話だけの感想」と公式へのリンクを 1 回ずつ押す。`testing = 1` の行だけが増えればよい。自動操作のブラウザ（HeadlessChrome）は bot として 403 になり、数えない。

読み方（`testing = 0` が本物。`spoiler` = 折りたたみを開いた、`read` = 公式へのリンクを押した）:

```powershell
npx wrangler d1 execute metagmo --remote --command "SELECT day, event, place, work_id, n FROM reader_events WHERE testing = 0 ORDER BY day DESC, n DESC LIMIT 50"
```

## 公開の前に決めること（この手順の外）

- 投票と流量の記録は IP をそのまま持たず鍵つきハッシュにした（D-010）。それでも公開時にはプライバシーの説明（`/about` にある 1 段落で足りるか）を決める。
- 通報で隠れたものを確かめるページ（Q-021 の残り）は `/admin/reports`。開けるのは 5-2 の Access で許可したメール 1 つだけ（D-019）。
