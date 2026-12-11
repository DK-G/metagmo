// 集めたコメントの推移を CSV に書き出す（グラフ・動画の素材）。本文は出さない。
// 使い方: node src/trend.mjs  → <データの置き場>/exports/ に 2 つの CSV
//   episodes.csv: 話ごとの公開日・コメント数
//   monthly.csv : 作品ごと・月ごとのコメント数（投稿日で数える）

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, openDb } from "./db.mjs";

const csv = (rows) => rows.map((r) => r.map((v) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : (v ?? ""))).join(",")).join("\n") + "\n";

const dir = dataDir();
const db = openDb(dir);
const out = join(dir, "exports");
mkdirSync(out, { recursive: true });

const episodes = db.prepare(
  `SELECT e.source, e.series_title, e.title, substr(e.published_at, 1, 10) AS published, e.comment_total,
          (SELECT COUNT(*) FROM comments c WHERE c.source = e.source AND c.episode_id = e.episode_id) AS comments_read,
          e.fetched_at
     FROM episodes e ORDER BY e.source, e.series_id, e.published_at`,
).all();
writeFileSync(join(out, "episodes.csv"), "﻿" + csv([
  ["source", "series", "episode", "published", "comment_total", "comments_read", "fetched_at"],
  ...episodes.map((e) => [e.source, e.series_title, e.title, e.published, e.comment_total, e.comments_read, e.fetched_at]),
]));

const monthly = db.prepare(
  `SELECT e.source, e.series_title, substr(c.posted_on, 1, 7) AS month, COUNT(*) AS n
     FROM comments c JOIN episodes e ON e.source = c.source AND e.episode_id = c.episode_id
    WHERE c.posted_on IS NOT NULL
    GROUP BY e.source, e.series_id, month ORDER BY e.source, e.series_id, month`,
).all();
writeFileSync(join(out, "monthly.csv"), "﻿" + csv([
  ["source", "series", "month", "comments"],
  ...monthly.map((m) => [m.source, m.series_title, m.month, m.n]),
]));

console.log(`書き出した: ${join(out, "episodes.csv")}（${episodes.length} 話）・${join(out, "monthly.csv")}（${monthly.length} 行）`);
