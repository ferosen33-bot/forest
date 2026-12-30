-- Fortschritt in SPERRSTUNDE und LETZTE SCHICHT: Buch der Nächte und Schichtbuch (packages/shared/src/night.ts, shiftBook.ts).
-- last_match: zuletzt abgerechnete Runde, damit ein zweiter Versuch nichts doppelt bucht
CREATE TABLE IF NOT EXISTS user_books (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  night JSONB NOT NULL,
  shift JSONB NOT NULL,
  last_match TEXT
);
