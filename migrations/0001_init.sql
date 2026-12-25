-- People who can sign in. key_hash = SHA-256(salt + the key the browser derived from the password).
CREATE TABLE users (
  username   TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  role       TEXT NOT NULL CHECK (role IN ('admin', 'cashier')),
  outlet_id  TEXT,
  salt       TEXT NOT NULL,
  key_hash   TEXT NOT NULL,
  active     INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

-- Only the hash of each session token is kept.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  username   TEXT NOT NULL REFERENCES users(username) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_username ON sessions(username);

CREATE TABLE login_attempts (
  key      TEXT PRIMARY KEY,
  count    INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

-- One row. epoch goes up when the owner sets a new starting point (0 = nothing shared yet).
CREATE TABLE sync_state (
  id           INTEGER PRIMARY KEY CHECK (id = 1),
  epoch        INTEGER NOT NULL,
  backup_epoch INTEGER NOT NULL DEFAULT 0,
  backup_seq   INTEGER NOT NULL DEFAULT 0,
  backup_at    INTEGER,
  backup_error TEXT
);
INSERT INTO sync_state (id, epoch) VALUES (1, 0);

-- The starting data of each epoch, cut into parts because a D1 row holds at most 2 MB.
CREATE TABLE snapshots (
  epoch INTEGER NOT NULL,
  part  INTEGER NOT NULL,
  data  TEXT NOT NULL,
  PRIMARY KEY (epoch, part)
) WITHOUT ROWID;

-- Every change made on any device, in the order the server received it.
CREATE TABLE events (
  seq       INTEGER PRIMARY KEY AUTOINCREMENT,
  id        TEXT NOT NULL UNIQUE,
  epoch     INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  username  TEXT NOT NULL,
  at        TEXT NOT NULL,
  action    TEXT NOT NULL
);
CREATE INDEX events_epoch_seq ON events(epoch, seq);
