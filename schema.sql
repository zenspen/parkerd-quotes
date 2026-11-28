CREATE TABLE IF NOT EXISTS quotes (id TEXT PRIMARY KEY, number TEXT, status TEXT, origin TEXT, customer TEXT, updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS quotes_updated ON quotes(updated_at);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, updated_at INTEGER NOT NULL, data TEXT NOT NULL);
