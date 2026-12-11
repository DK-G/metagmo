// 手元の SQLite（node:sqlite）。置き場は既定で D:\dev\shared\metagmo-comments（METAGMO_COMMENTS_DIR で変えられる）。
// コメントの本文は分類のためだけにここへ置く。Worker（本番）へは本文を送らない（manga-comments.ts と同じ決まり）。

import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

export function dataDir() {
  return process.env.METAGMO_COMMENTS_DIR || "D:\\dev\\shared\\metagmo-comments";
}

export function openDb(dir = dataDir()) {
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "comments.db"));
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS episodes (
      source TEXT NOT NULL,
      episode_id TEXT NOT NULL,
      series_id TEXT NOT NULL,
      series_title TEXT,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      published_at TEXT NOT NULL,
      prev_url TEXT,
      next_url TEXT,
      comment_total INTEGER,
      fetched_at TEXT,
      PRIMARY KEY (source, episode_id)
    );
    CREATE INDEX IF NOT EXISTS idx_episodes_series ON episodes(source, series_id, published_at);
    CREATE TABLE IF NOT EXISTS comments (
      source TEXT NOT NULL,
      comment_id TEXT NOT NULL,
      episode_id TEXT NOT NULL,
      seq INTEGER,
      posted_on TEXT,
      likes INTEGER,
      body TEXT NOT NULL,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      PRIMARY KEY (source, comment_id)
    );
    CREATE INDEX IF NOT EXISTS idx_comments_episode ON comments(source, episode_id);
    CREATE TABLE IF NOT EXISTS runs (
      started_at TEXT NOT NULL,
      finished_at TEXT,
      pages INTEGER,
      comments INTEGER,
      notes TEXT
    );
  `);
  return db;
}

export function getEpisode(db, source, episodeId) {
  return db.prepare("SELECT * FROM episodes WHERE source = ? AND episode_id = ?").get(source, episodeId);
}

export function upsertEpisode(db, e) {
  db.prepare(
    `INSERT INTO episodes (source, episode_id, series_id, series_title, title, url, published_at, prev_url, next_url, comment_total, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (source, episode_id) DO UPDATE SET
       series_title = excluded.series_title, title = excluded.title, url = excluded.url,
       published_at = excluded.published_at, prev_url = excluded.prev_url, next_url = excluded.next_url,
       comment_total = COALESCE(excluded.comment_total, episodes.comment_total),
       fetched_at = COALESCE(excluded.fetched_at, episodes.fetched_at)`,
  ).run(
    e.source, e.episodeId, e.seriesId, e.seriesTitle ?? null, e.title, e.url, e.publishedAt,
    e.prevUrl ?? null, e.nextUrl ?? null, e.commentTotal ?? null, e.fetchedAt ?? null,
  );
}

export function upsertComments(db, source, episodeId, comments, seenAt) {
  const stmt = db.prepare(
    `INSERT INTO comments (source, comment_id, episode_id, seq, posted_on, likes, body, first_seen_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (source, comment_id) DO UPDATE SET likes = excluded.likes, last_seen_at = excluded.last_seen_at`,
  );
  db.exec("BEGIN");
  try {
    for (const c of comments) stmt.run(source, c.id, episodeId, c.seq, c.postedOn, c.likes, c.body, seenAt, seenAt);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** シリーズの中で一番新しい話・一番古い話（たどる起点）。 */
export function seriesEnds(db, source, seriesId) {
  const newest = db.prepare(
    "SELECT * FROM episodes WHERE source = ? AND series_id = ? ORDER BY published_at DESC LIMIT 1",
  ).get(source, seriesId);
  const oldest = db.prepare(
    "SELECT * FROM episodes WHERE source = ? AND series_id = ? ORDER BY published_at ASC LIMIT 1",
  ).get(source, seriesId);
  return { newest, oldest };
}

export function seriesEpisodes(db, source, seriesId) {
  return db.prepare("SELECT * FROM episodes WHERE source = ? AND series_id = ? ORDER BY published_at DESC").all(source, seriesId);
}
