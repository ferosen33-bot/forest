-- Saisons: aktuelle Saison (ohne Ende), Endstände der vergangenen Saisons
CREATE TABLE IF NOT EXISTS seasons (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ
);
INSERT INTO seasons (id, name, started_at)
  SELECT 1, 'Saison 1', COALESCE((SELECT min(created_at) FROM users), now())
  WHERE NOT EXISTS (SELECT 1 FROM seasons);

CREATE TABLE IF NOT EXISTS season_results (
  season INTEGER NOT NULL REFERENCES seasons(id),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mmr INTEGER NOT NULL,
  ranked_matches INTEGER NOT NULL,
  rank TEXT NOT NULL,
  PRIMARY KEY (season, user_id)
);
CREATE INDEX IF NOT EXISTS season_results_user ON season_results(user_id);
