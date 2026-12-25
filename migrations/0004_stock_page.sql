-- One row: the stock page anyone with the link can open, and the secret part of that link.
CREATE TABLE stock_page (
  id      INTEGER PRIMARY KEY CHECK (id = 1),
  key     TEXT NOT NULL,
  epoch   INTEGER NOT NULL DEFAULT 0,
  cursor  INTEGER NOT NULL DEFAULT 0,
  data    TEXT,
  at      INTEGER
);
INSERT INTO stock_page (id, key) VALUES (1, lower(hex(randomblob(16))));
