ALTER TABLE sessions ADD COLUMN subdir TEXT NOT NULL DEFAULT '';
PRAGMA user_version=4;
