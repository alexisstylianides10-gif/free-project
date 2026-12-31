ALTER TABLE projects ADD COLUMN due_at INTEGER;

-- path: where tapping it leads. held: 1 while quiet hours keep it from being pushed.
ALTER TABLE notifications ADD COLUMN path TEXT NOT NULL DEFAULT '/';
ALTER TABLE notifications ADD COLUMN held INTEGER NOT NULL DEFAULT 0;

-- Work JARVIS does by itself on a schedule. days holds 0 (Sunday) to 6; next_at NULL means not yet scheduled.
CREATE TABLE routines (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('briefing','watch','custom')),
  prompt TEXT NOT NULL,
  time TEXT NOT NULL,
  days TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  next_at INTEGER,
  last_run_at INTEGER,
  last_result TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_routines_user ON routines(user_id, enabled, next_at);

-- Alerts already given, so each email, event or deadline is mentioned once.
CREATE TABLE alerts_sent (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);

CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_push_user ON push_subscriptions(user_id);

-- Keys the server makes for itself, encrypted with CREDENTIALS_KEY.
CREATE TABLE server_keys (name TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE computer_pairings (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
-- abilities: what the computer's own settings allow, as it last reported them. The computer enforces them, not this copy.
CREATE TABLE computers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  abilities TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER
);
CREATE INDEX idx_computers_user ON computers(user_id);

-- Accounts that already exist get the morning briefing new accounts start with.
INSERT INTO routines (id, user_id, name, kind, prompt, time, days, created_at)
SELECT lower(hex(randomblob(16))), id, 'Morning briefing', 'briefing',
  'Give me my morning briefing: today''s events and any clashes, tasks due today or overdue, and important unread email. Mention what matters most first.',
  '07:30', '[0,1,2,3,4,5,6]', created_at FROM users;
