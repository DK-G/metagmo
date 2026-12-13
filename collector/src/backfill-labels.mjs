// 一度だけ使う: 分類の仕組みを入れる前に件数だけで本番へ入れたコメント（2026-12-13 の 15 話・3,033 件）に、
// 「入れ済み・タグは集計のみ」の印を付ける。付けないと次の夜にもう一度数えてしまう。
// 使い方: node src/backfill-labels.mjs --before 2026-12-13T08:00:00.000Z <取得元> <話の番号>...
// --before より前に初めて見えたコメントだけに付ける（それ以降に見えたものは、ふつうに分類する）。

import { openDb } from "./db.mjs";
import { COUNTED_ONLY, ensureLabels } from "./labels.mjs";

const args = process.argv.slice(2);
const i = args.indexOf("--before");
if (i < 0 || args.length < i + 4) {
  console.error("使い方: node src/backfill-labels.mjs --before <ISO 時刻> <取得元> <話の番号>...");
  process.exit(2);
}
const before = args[i + 1];
const [source, ...episodes] = args.slice(i + 2);
const db = openDb();
ensureLabels(db);
const now = new Date().toISOString();
const stmt = db.prepare(
  `INSERT INTO labels (source, comment_id, episode_id, tag, labeled_at, imported_at)
   SELECT source, comment_id, episode_id, ?, ?, ? FROM comments
   WHERE source = ? AND episode_id = ? AND first_seen_at < ?
   ON CONFLICT (source, comment_id) DO NOTHING`,
);
let n = 0;
for (const ep of episodes) n += Number(stmt.run(COUNTED_ONLY, now, now, source, ep, before).changes);
console.log(`印を付けた: ${n} 件（${episodes.length} 話）`);
