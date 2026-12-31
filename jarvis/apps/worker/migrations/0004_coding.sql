-- Work handed to Claude Code. kind 'local' runs in a project on a paired computer; 'cloud' is one of the user's own sessions on claude.ai.
CREATE TABLE code_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  computer_id TEXT NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('local','cloud')),
  project TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running','waiting','done','failed','stopped')),
  -- Claude Code's own name for the conversation, with which it goes on.
  session TEXT,
  cost REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_code_jobs_user ON code_jobs(user_id, updated_at);

-- n comes from the computer and grows, so an event that is sent twice is stored once.
CREATE TABLE code_events (
  job_id TEXT NOT NULL REFERENCES code_jobs(id) ON DELETE CASCADE,
  n INTEGER NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  approval_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (job_id, n)
);
