-- Times are milliseconds since 1970. Keys and tokens are stored as SHA-256 hashes.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  key TEXT NOT NULL UNIQUE,       -- the username in small letters
  name TEXT NOT NULL,
  face TEXT NOT NULL,             -- JSON, see packages/core/src/faces.ts
  language TEXT NOT NULL,
  since TEXT NOT NULL,            -- the month of joining, like 2027-01
  seen INTEGER NOT NULL,          -- the last visit, correct to a day
  recovery TEXT                   -- hash of the recovery code
) WITHOUT ROWID;
CREATE UNIQUE INDEX users_recovery ON users (recovery) WHERE recovery IS NOT NULL;
CREATE INDEX users_seen ON users (seen);

CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,              -- public key, SPKI in base64url
  alg INTEGER NOT NULL,
  added INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX passkeys_user ON passkeys (user_id);

CREATE TABLE google (
  sub TEXT PRIMARY KEY,           -- Google's number for the person
  user_id TEXT NOT NULL UNIQUE
) WITHOUT ROWID;

CREATE TABLE sessions (
  hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  seen INTEGER NOT NULL,
  proved INTEGER NOT NULL         -- when they last signed in
) WITHOUT ROWID;
CREATE INDEX sessions_user ON sessions (user_id);

-- Things that may be used once, soon.
CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  data TEXT NOT NULL,
  expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX tickets_expires ON tickets (expires);

-- Two rows for each friendship, one from either side.
CREATE TABLE friends (
  user_id TEXT NOT NULL,
  friend_id TEXT NOT NULL,
  PRIMARY KEY (user_id, friend_id)
) WITHOUT ROWID;

CREATE TABLE requests (
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  declined INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (from_id, to_id)
) WITHOUT ROWID;
CREATE INDEX requests_to ON requests (to_id);

CREATE TABLE invitations (
  to_id TEXT NOT NULL,
  from_id TEXT NOT NULL,
  code TEXT NOT NULL,
  game TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (to_id, from_id)
) WITHOUT ROWID;

-- Finished games. Names stay out of here, so that deleting an account removes them everywhere.
CREATE TABLE games (
  id TEXT PRIMARY KEY,            -- table code and round, so a result counts once
  game TEXT NOT NULL,
  at INTEGER NOT NULL,
  level TEXT NOT NULL,
  seats TEXT NOT NULL,            -- JSON by seat: "account", "guest" or "bot"
  teams TEXT NOT NULL,
  places TEXT NOT NULL,
  scores TEXT NOT NULL
) WITHOUT ROWID;
CREATE INDEX games_at ON games (at);

CREATE TABLE plays (
  user_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  game_id TEXT NOT NULL,
  seat INTEGER NOT NULL,
  PRIMARY KEY (user_id, at, game_id)
) WITHOUT ROWID;
CREATE INDEX plays_game ON plays (game_id);

CREATE TABLE stats (
  user_id TEXT NOT NULL,
  game TEXT NOT NULL,
  versus TEXT NOT NULL,           -- "people" or "bots"
  played INTEGER NOT NULL,
  won INTEGER NOT NULL,
  streak INTEGER NOT NULL,
  best INTEGER NOT NULL,
  PRIMARY KEY (user_id, game, versus)
) WITHOUT ROWID;
