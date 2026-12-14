CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  created INTEGER NOT NULL DEFAULT (unixepoch()),
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  drawing TEXT,
  source TEXT NOT NULL,
  notification TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS notes_source_time ON notes(source,created);
CREATE INDEX IF NOT EXISTS notes_time ON notes(created);
