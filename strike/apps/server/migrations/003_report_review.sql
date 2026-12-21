-- Prüfstatus für Meldungen (Admin-Oberfläche): offen / bestätigt / verworfen, Notiz, Zeitpunkt der Prüfung
ALTER TABLE reports ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open';
ALTER TABLE reports ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS reports_status ON reports(status, created_at DESC);
