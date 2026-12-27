-- Pages an agent shows with show_page (ADR 091). shown=0 while the window checks a page.
CREATE TABLE IF NOT EXISTS turn_pages (
  id INTEGER PRIMARY KEY,
  turn_id INTEGER NOT NULL REFERENCES turns(id) ON DELETE CASCADE,
  grp TEXT NOT NULL CHECK(length(grp) BETWEEN 1 AND 400),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 400),
  html TEXT NOT NULL CHECK(length(html) BETWEEN 1 AND 200000),
  shown INTEGER NOT NULL DEFAULT 0 CHECK(shown IN (0, 1)),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS turn_pages_turn ON turn_pages(turn_id, shown);
PRAGMA user_version=16;
