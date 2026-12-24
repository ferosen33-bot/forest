-- Aufzeichnungen ganzer Matches (schon gepackt, daher ohne weitere Kompression ablegen)
CREATE TABLE IF NOT EXISTS match_replays (
  match_id TEXT PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
  size INTEGER NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE match_replays ALTER COLUMN data SET STORAGE EXTERNAL;
CREATE INDEX IF NOT EXISTS match_replays_created ON match_replays(created_at);
