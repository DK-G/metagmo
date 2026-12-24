-- 単行本のリンク（Amazon・楽天）が押された回数。日付・店・置き場所・作品ごとの合計だけで、押した人の情報は持たない。
-- testing = 1 は動作確認（URL に ?buy_test=1）の分。
CREATE TABLE buy_clicks (
  day TEXT NOT NULL,          -- 日本時間の YYYY-MM-DD
  store TEXT NOT NULL CHECK (store IN ('amazon','rakuten')),
  place TEXT NOT NULL CHECK (place IN ('work','episode')),
  work_id TEXT NOT NULL,
  testing INTEGER NOT NULL CHECK (testing IN (0,1)),
  n INTEGER NOT NULL CHECK (n > 0),
  PRIMARY KEY (day, store, place, work_id, testing)
) WITHOUT ROWID;
