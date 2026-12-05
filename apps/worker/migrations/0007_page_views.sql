-- Q-024 (c) 閲覧の記録（2026-12-05 Kira「(c)は仮の案でいい」）。「ほかの人はこんなページも見ています」を数えるためだけに使う。
-- visitor は接続元 IP を日付つきで秘密鍵 IP_HASH_KEY の HMAC に置き換えた値（src/related.ts の dailyVisitor）。
-- 日が変わると同じ人でも値が変わる。IP も cookie も残さない。90 日より古い行は毎日の Cron で消す。
CREATE TABLE page_views (
  day TEXT NOT NULL,          -- 日本時間の YYYY-MM-DD
  visitor TEXT NOT NULL,
  entity_id TEXT NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  PRIMARY KEY (day, visitor, entity_id)
) WITHOUT ROWID;

CREATE INDEX idx_page_views_entity ON page_views (entity_id, day);
