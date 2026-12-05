-- 漫画の区画の最初の取得元と作品（D-021・2026-12-05）。マガポケのオリジナルランキング上位 10 作品。
-- 作品名は各作品の公式 RSS（feed.xml の channel の title）から写した。作者は最初の話のページを作る時に RSS の author から入る。
-- 本家の感想の取り込み（comments_enabled）は 0 で入れる。取り方が決まり、Kira が /admin/manga で再開するまで動かない。
-- terms_marker は規約のページ（2026-12-05 に確認）で今の版として載っている文字列。これが消えたら取り込みを止める。
-- 流し方（本番は Kira の同席で）:
--   npx wrangler d1 execute metagmo --local  --file scripts/manga-works.sql
--   npx wrangler d1 execute metagmo --remote --file scripts/manga-works.sql
-- 何度流しても同じ（INSERT OR IGNORE）。

INSERT OR IGNORE INTO manga_sources (id, name, site_url, terms_url, terms_marker, comments_enabled) VALUES
  ('mgpk', 'マガポケ', 'https://pocket.shonenmagazine.com/', 'https://pocket.shonenmagazine.com/article/terms_of_service', '2025年5月25日（現規約', 0);

INSERT OR IGNORE INTO manga_works (id, source_id, source_title_id, title, title_url, feed_url) VALUES
  ('mgpk-01153', 'mgpk', '01153', '転生したら第七王子だったので、気ままに魔術を極めます', 'https://pocket.shonenmagazine.com/title/01153', 'https://mgpk-cdn.magazinepocket.com/static/rss/1153/feed.xml'),
  ('mgpk-03248', 'mgpk', '03248', '八田未蘭と青春に上等！！', 'https://pocket.shonenmagazine.com/title/03248', 'https://mgpk-cdn.magazinepocket.com/static/rss/3248/feed.xml'),
  ('mgpk-02038', 'mgpk', '02038', 'デッドアカウント', 'https://pocket.shonenmagazine.com/title/02038', 'https://mgpk-cdn.magazinepocket.com/static/rss/2038/feed.xml'),
  ('mgpk-02798', 'mgpk', '02798', '屋根の下のアルテミス', 'https://pocket.shonenmagazine.com/title/02798', 'https://mgpk-cdn.magazinepocket.com/static/rss/2798/feed.xml'),
  ('mgpk-02674', 'mgpk', '02674', 'ハナバス　苔石花江のバスケ論', 'https://pocket.shonenmagazine.com/title/02674', 'https://mgpk-cdn.magazinepocket.com/static/rss/2674/feed.xml'),
  ('mgpk-02055', 'mgpk', '02055', 'ドラハチ', 'https://pocket.shonenmagazine.com/title/02055', 'https://mgpk-cdn.magazinepocket.com/static/rss/2055/feed.xml'),
  ('mgpk-01524', 'mgpk', '01524', '薫る花は凛と咲く', 'https://pocket.shonenmagazine.com/title/01524', 'https://mgpk-cdn.magazinepocket.com/static/rss/1524/feed.xml'),
  ('mgpk-03351', 'mgpk', '03351', '「後で追いつくから、先に行け！」と言ってダンジョンに残り五年。王都に戻るとなぜか大罪人になっていたので、隠居することにします。でも、傑物たちが集まってくるんですけど……。', 'https://pocket.shonenmagazine.com/title/03351', 'https://mgpk-cdn.magazinepocket.com/static/rss/3351/feed.xml'),
  ('mgpk-01349', 'mgpk', '01349', 'さわらないで小手指くん', 'https://pocket.shonenmagazine.com/title/01349', 'https://mgpk-cdn.magazinepocket.com/static/rss/1349/feed.xml'),
  ('mgpk-02822', 'mgpk', '02822', '限界集落を脱村した錬金術士、都会で"最強"なのがバレまくる。～老害どもにはいい加減愛想が尽きました～', 'https://pocket.shonenmagazine.com/title/02822', 'https://mgpk-cdn.magazinepocket.com/static/rss/2822/feed.xml');
