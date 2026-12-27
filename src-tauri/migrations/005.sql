ALTER TABLE sessions ADD COLUMN context_used INTEGER;
ALTER TABLE sessions ADD COLUMN context_limit INTEGER;
PRAGMA user_version=5;
