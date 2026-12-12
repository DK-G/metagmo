-- 取り下げの求めを作品 1 つの単位で受ける（2026-12-12 Kira「取り下げの問い合わせがあれば対応する」）。
-- 値がある作品には、本家の感想の票を入れない（自動でも手でも）。話のページと人の票は残る。
ALTER TABLE manga_works ADD COLUMN comments_blocked_at TEXT;
