-- 漫画の区画に足す 5 作品（2026-12-06。Kira 承認「作っていいです」）。ニッチトップの確定案:
-- マガポケ作品の「話ごと」の感想は、ランキング上位の作品でも検索の競合がほぼ無い（12-06 に Google で手確認）。
-- 検索のサジェストに「最新話」「ネタバレ」が出る作品を選んだ。12-06 のオリジナルランキングで 1 位・3 位・19 位・25 位・22 位。
-- 作品名は各作品の公式 RSS（feed.xml の channel の title から「マガポケ（」「）」を外したもの）。RSS は 12-06 に 5 本とも 200 を確認。
-- 取得元 mgpk は scripts/manga-works.sql で入っている前提。こちらは作品だけを足す。
-- 流し方（本番は Kira の同席で）:
--   npx wrangler d1 execute metagmo --local  --file scripts/manga-works-1206.sql
--   npx wrangler d1 execute metagmo --remote --file scripts/manga-works-1206.sql
-- 何度流しても同じ（INSERT OR IGNORE）。

INSERT OR IGNORE INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url) VALUES
  ('mgpk-02368', 'mgpk', '02368', '魔女と傭兵', 'https://pocket.shonenmagazine.com/title/02368', 'https://mgpk-cdn.magazinepocket.com/static/rss/2368/feed.xml'),
  ('mgpk-02790', 'mgpk', '02790', 'ハードワーカー中田', 'https://pocket.shonenmagazine.com/title/02790', 'https://mgpk-cdn.magazinepocket.com/static/rss/2790/feed.xml'),
  ('mgpk-02679', 'mgpk', '02679', '黄昏町プリズナーズ', 'https://pocket.shonenmagazine.com/title/02679', 'https://mgpk-cdn.magazinepocket.com/static/rss/2679/feed.xml'),
  ('mgpk-01958', 'mgpk', '01958', 'アオバノバスケ', 'https://pocket.shonenmagazine.com/title/01958', 'https://mgpk-cdn.magazinepocket.com/static/rss/1958/feed.xml'),
  ('mgpk-02309', 'mgpk', '02309', '魔術ギルド総帥～生まれ変わって今更やり直す2度目の学院生活～', 'https://pocket.shonenmagazine.com/title/02309', 'https://mgpk-cdn.magazinepocket.com/static/rss/2309/feed.xml');
