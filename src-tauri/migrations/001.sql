CREATE TABLE preferences (
    id INTEGER PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    value TEXT NOT NULL
);
PRAGMA user_version = 1;
