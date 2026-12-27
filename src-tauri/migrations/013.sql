CREATE TABLE IF NOT EXISTS reply_images (
  turn_id INTEGER NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK(position >= 0),
  content BLOB NOT NULL CHECK(length(content) BETWEEN 1 AND 5242880),
  PRIMARY KEY(turn_id, position)
) WITHOUT ROWID;
PRAGMA user_version=13;
