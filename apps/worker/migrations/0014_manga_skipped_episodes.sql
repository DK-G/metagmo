-- 本編でない（おまけ・イラスト・単行本の告知）と見てページにしなかった話の控え（D-044。今はサンデーうぇぶりだけ）。
-- RSS には約 7 日分しか残らないので、後から /admin/manga でページに戻せるよう、作る時に要る物を全部持つ。
CREATE TABLE manga_skipped_episodes (
    source_id TEXT NOT NULL REFERENCES manga_sources(id),
    source_episode_id TEXT NOT NULL,
    source_title_id TEXT NOT NULL,
    work_title TEXT NOT NULL,
    title_url TEXT NOT NULL,
    feed_url TEXT NOT NULL,
    title TEXT NOT NULL,
    episode_url TEXT NOT NULL,
    author TEXT,
    published_at TEXT NOT NULL,
    skipped_at TEXT NOT NULL,
    restored_at TEXT,
    PRIMARY KEY (source_id, source_episode_id)
);
CREATE INDEX idx_manga_skipped_published ON manga_skipped_episodes(published_at);
