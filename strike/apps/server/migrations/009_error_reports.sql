-- Abstürze und Fehler von Spiel und Server, gleiche zusammengefasst (errors.ts). Kein Konto, keine IP-Adresse.
CREATE TABLE IF NOT EXISTS error_reports (
  fp TEXT PRIMARY KEY,
  side TEXT NOT NULL,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT NOT NULL,
  place TEXT NOT NULL,
  version TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  -- Wie oft unter welchem Browser: {"Chrome 143 · Windows": 3}
  browsers JSONB NOT NULL DEFAULT '{}',
  first_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS error_reports_last ON error_reports (last_at DESC);
