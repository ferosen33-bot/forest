-- Meldungen von Spielern und automatische Meldungen der Aim-Analyse (zur manuellen Prüfung, keine automatische Sperre)
CREATE TABLE IF NOT EXISTS reports (
  id BIGSERIAL PRIMARY KEY,
  match_id TEXT NOT NULL,
  reporter_id UUID REFERENCES users(id) ON DELETE SET NULL,
  target_id UUID REFERENCES users(id) ON DELETE CASCADE,
  target_name TEXT NOT NULL,
  reason TEXT NOT NULL,
  auto BOOLEAN NOT NULL DEFAULT false,
  metrics JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reports_target ON reports(target_id);
CREATE INDEX IF NOT EXISTS reports_created ON reports(created_at DESC);
