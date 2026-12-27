CREATE TABLE IF NOT EXISTS reviews (
  turn_id INTEGER PRIMARY KEY REFERENCES turns(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  overlap INTEGER NOT NULL DEFAULT 0,
  summary TEXT,
  data TEXT
);
CREATE INDEX IF NOT EXISTS review_project ON reviews(project_id,turn_id);
CREATE TRIGGER IF NOT EXISTS reviews_forget AFTER DELETE ON projects
BEGIN
  DELETE FROM reviews WHERE project_id=OLD.id;
END;
PRAGMA user_version=11;
