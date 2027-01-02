-- 2 つ目の取得元（サンデーうぇぶり）と、取得元ごとに話のページ作りを止める印。

-- 入っている間、毎日の流れ（src/cron.ts）はその取得元の話のページを作らない。
-- D-034 で作品を連載一覧から自動で入れるようになり、/admin/manga の「全部消す」の後も翌朝に作り直されるので、印を分けて持つ。
-- comments_enabled は使えない（mgpk は感想の自動の取り込みを 0 にしたまま、ページだけ毎日作っている）。
ALTER TABLE manga_sources ADD COLUMN pages_stopped_at TEXT;

-- 規約は 2027-01-02 に確認（2025年3月28日 改定）。本家の感想は mgpk と同じく手元の collector が入れるので comments_enabled は 0。
-- ページ作りは止めた状態で入れる。/admin/manga で「話のページ作りを再開する」を押した翌朝（01:00）から動く。
INSERT OR IGNORE INTO manga_sources (id, name, site_url, terms_url, terms_marker, comments_enabled, pages_stopped_at) VALUES
  ('webry', 'サンデーうぇぶり', 'https://www.sunday-webry.com/', 'https://blog.www.sunday-webry.com/terms_of_service', '2025年3月28日 改定', 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
