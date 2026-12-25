-- Wiederherstellungscode (nur als Hash): Passwort zurücksetzen ohne E-Mail-Adresse. NULL = noch kein Code (ältere Konten, Gäste)
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_hash TEXT;
-- Konto löschen: Meldungen des Kontos schnell finden
CREATE INDEX IF NOT EXISTS reports_reporter ON reports(reporter_id);
