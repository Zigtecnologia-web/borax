CREATE TABLE sessions (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 project_id INTEGER NOT NULL,
 working_directory TEXT NOT NULL,
 agent TEXT NOT NULL CHECK (agent IN ('claude','codex')),
 external_id TEXT,
 title TEXT NOT NULL,
 archived INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX project_sessions ON sessions(project_id,updated_at);
CREATE TABLE turns (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 session_id INTEGER NOT NULL REFERENCES sessions(id),
 prompt TEXT NOT NULL,
 blocks TEXT NOT NULL DEFAULT '[]',
 model TEXT,
 status TEXT NOT NULL DEFAULT 'running',
 permission TEXT,
 error TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX session_turns ON turns(session_id,id);
CREATE UNIQUE INDEX session_active ON turns(session_id) WHERE status IN ('running','permission');
PRAGMA user_version=3;
