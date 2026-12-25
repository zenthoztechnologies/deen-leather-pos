-- One row: where reports and stock alerts go, the latest figures from the shops, and what was sent.
CREATE TABLE email (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  address     TEXT NOT NULL,
  monthly     INTEGER NOT NULL DEFAULT 1,
  stock       INTEGER NOT NULL DEFAULT 1,
  digest      TEXT,
  digest_at   INTEGER,
  month_sent  TEXT,
  stock_sent  TEXT NOT NULL DEFAULT '[]',
  sent_at     INTEGER,
  error       TEXT
);
INSERT INTO email (id, address) VALUES (1, 'houseofleather.zen@gmail.com');
