-- One row: the full backup being written (folder_id set) and when the last one was finished.
CREATE TABLE full_backup (
  id        INTEGER PRIMARY KEY CHECK (id = 1),
  folder_id TEXT,
  epoch     INTEGER NOT NULL DEFAULT 0,
  seq       INTEGER NOT NULL DEFAULT 0,
  done_at   INTEGER,
  error     TEXT
);
INSERT INTO full_backup (id) VALUES (1);
