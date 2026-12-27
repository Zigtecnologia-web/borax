-- Old Jira flags were personal checkmarks. Only a Jira category can close an issue.
UPDATE tasks SET body=json_set(body,'$.done',json('false')),version=version+1
WHERE origin<>'' AND json_extract(body,'$.done')=1 AND json_extract(body,'$.jira.completed') IS NULL;
CREATE TABLE IF NOT EXISTS task_time (
  id INTEGER PRIMARY KEY,
  task INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  minutes INTEGER NOT NULL CHECK(minutes BETWEEN 1 AND 1440),
  note TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS task_time_task ON task_time(task,day);
PRAGMA user_version=15;
