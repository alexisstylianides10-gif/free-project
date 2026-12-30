-- One Glicko-2 rating for each player and game. See RATINGS.md.
CREATE TABLE ratings (
  user_id TEXT NOT NULL,
  game TEXT NOT NULL,
  rating REAL NOT NULL,
  rd REAL NOT NULL,
  vol REAL NOT NULL,
  rivals INTEGER NOT NULL,        -- different opponents so far
  played INTEGER NOT NULL,
  at INTEGER NOT NULL,            -- the end of the last ranked game
  PRIMARY KEY (user_id, game)
) WITHOUT ROWID;

-- Who left a ranked game. Kept for a day, to know how long they pause.
CREATE TABLE leaves (
  user_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (user_id, at)
) WITHOUT ROWID;

-- The ranked game someone is in. There is only one at a time.
CREATE TABLE busy (
  user_id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  since INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX busy_game ON busy (game_id);

ALTER TABLE games ADD COLUMN ranked INTEGER NOT NULL DEFAULT 0;
-- The rating before and after a ranked game.
ALTER TABLE plays ADD COLUMN before REAL;
ALTER TABLE plays ADD COLUMN after REAL;
