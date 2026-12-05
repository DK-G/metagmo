-- 漫画の区画（D-021）。作品・話・取得元と、本家の感想を分類した票の出どころ。
-- 話のページは entities の 1 行（運営が作る）で、manga_episodes がそれを作品と取得元へつなぐ。
-- 本家の感想の票は votes.is_bot = 1 で入れ、import_id で vote_imports の 1 行（いつ・どこから・何件）を指す。
-- 取得元 1 つ分の票と出典は、vote_imports を消せばまとめて消える（src/manga-admin.ts）。

-- 取得元（配信サイト）。comments_enabled が 0 の間は感想の票を作らない（既定は止めておく）。
-- terms_marker は規約のページに今の版として載っている文字列。取得の前に見て、無ければ止める。
CREATE TABLE manga_sources (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    site_url TEXT NOT NULL,
    terms_url TEXT NOT NULL,
    terms_marker TEXT NOT NULL,
    comments_enabled INTEGER NOT NULL DEFAULT 0 CHECK (comments_enabled IN (0, 1)),
    stopped_reason TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 作品。id は URL の /manga/<id> に使う（英数字とハイフン）。
CREATE TABLE manga_works (
    id TEXT PRIMARY KEY CHECK (id GLOB '[a-z0-9]*' AND id NOT GLOB '*[^a-z0-9-]*'),
    source_id TEXT NOT NULL REFERENCES manga_sources(id),
    source_title_id TEXT NOT NULL,
    title TEXT NOT NULL,
    author TEXT,
    title_url TEXT NOT NULL,
    feed_url TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (source_id, source_title_id)
);

-- 話。1 話 = 1 ページ（entities の 1 行）。URL は /manga/<work_id>/<source_episode_id>。
-- comments_due_at を過ぎて comments_done_at が空の話が、感想の取得の対象。
CREATE TABLE manga_episodes (
    entity_id TEXT PRIMARY KEY REFERENCES entities(id) ON DELETE CASCADE,
    work_id TEXT NOT NULL REFERENCES manga_works(id) ON DELETE CASCADE,
    source_episode_id TEXT NOT NULL,
    title TEXT NOT NULL,
    episode_url TEXT NOT NULL,
    published_at TEXT NOT NULL,
    comments_due_at TEXT NOT NULL,
    comments_done_at TEXT,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (work_id, source_episode_id)
);
CREATE INDEX idx_manga_episodes_work ON manga_episodes(work_id, published_at);
CREATE INDEX idx_manga_episodes_due ON manga_episodes(comments_done_at, comments_due_at);

-- 本家の感想を分類して票にした 1 回分の出どころ。票は水増ししない（1 コメント = 最大 1 票）。
-- sample_size は読んだ件数（いいねの多い順の上位）、total_comments はその時点のコメントの総数（分かれば）。
-- votes は感想を分けられたコメントの数（sample_size 以下）。コメントの本文は持たない。
CREATE TABLE vote_imports (
    id TEXT PRIMARY KEY,
    source_id TEXT NOT NULL REFERENCES manga_sources(id),
    entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
    source_url TEXT NOT NULL,
    method TEXT NOT NULL,
    model TEXT NOT NULL,
    sample_size INTEGER NOT NULL,
    total_comments INTEGER,
    votes INTEGER NOT NULL,
    fetched_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_vote_imports_entity ON vote_imports(entity_id);
CREATE INDEX idx_vote_imports_source ON vote_imports(source_id);

-- 票がどの取り込みから来たか。人の票と呼び水の BOT の票は NULL。
ALTER TABLE votes ADD COLUMN import_id TEXT REFERENCES vote_imports(id) ON DELETE CASCADE;
CREATE INDEX idx_votes_import ON votes(import_id);
