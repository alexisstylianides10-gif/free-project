-- A key for one Apple Shortcut: it can ask JARVIS things and nothing else.
CREATE TABLE ask_keys (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  conversation_id TEXT,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
