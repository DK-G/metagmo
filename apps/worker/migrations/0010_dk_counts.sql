CREATE TABLE dk_counts (
  day TEXT NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('work_01153','work_other','about')),
  event TEXT NOT NULL CHECK (event IN ('view','click','arrival')),
  testing INTEGER NOT NULL CHECK (testing IN (0,1)),
  n INTEGER NOT NULL CHECK (n>0),
  PRIMARY KEY(day,slot,event,testing)
) WITHOUT ROWID;
