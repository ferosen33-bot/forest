-- Die Akte: Stufe, Waffenstufen und Aufträge der Leute von SIGNAL BAY (packages/shared/src/dossier.ts), für alle Modi.
ALTER TABLE user_books ADD COLUMN IF NOT EXISTS file JSONB NOT NULL DEFAULT '{}'::jsonb;
