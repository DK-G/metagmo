-- 読者が何をしに来たかを分けるための回数。日付・動作・置き場所・作品ごとの合計だけで、押した人の情報は持たない。
-- read = 公式へのリンクを押した。spoiler = 「この話だけの感想」の折りたたみを開いた（1 回の表示で 1 度まで）。
-- testing = 1 は動作確認（URL に ?count_test=1）の分。
CREATE TABLE reader_events (
  day TEXT NOT NULL,          -- 日本時間の YYYY-MM-DD
  event TEXT NOT NULL CHECK (event IN ('read','spoiler')),
  place TEXT NOT NULL CHECK (place IN ('work','episode')),
  work_id TEXT NOT NULL,
  testing INTEGER NOT NULL CHECK (testing IN (0,1)),
  n INTEGER NOT NULL CHECK (n > 0),
  PRIMARY KEY (day, event, place, work_id, testing)
) WITHOUT ROWID;
