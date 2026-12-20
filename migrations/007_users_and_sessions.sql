CREATE TABLE users (
  id             TEXT PRIMARY KEY,                 -- UUID
  username       TEXT NOT NULL UNIQUE,             -- stored lowercase
  password_hash  TEXT NOT NULL,                    -- scrypt, self-describing format (below)
  disabled_at    TEXT,                             -- NULL = active
  created_at     TEXT NOT NULL
);

CREATE TABLE sessions (
  id            TEXT PRIMARY KEY,                  -- SHA-256 (hex) of the cookie token; the token itself is never stored
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT NOT NULL,
  expires_at    TEXT NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
