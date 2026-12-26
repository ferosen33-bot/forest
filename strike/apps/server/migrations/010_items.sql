-- Kisten, Gegenstände und Nachschub (packages/shared/src/items.ts). Nichts davon ist käuflich.
CREATE TABLE IF NOT EXISTS supplies (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 2 CHECK (tokens >= 0),
  shards INTEGER NOT NULL DEFAULT 0 CHECK (shards >= 0),
  pity INTEGER NOT NULL DEFAULT 0,
  opened INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS user_items (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, item_id)
);
-- Jede geöffnete Kiste, damit sich die Chancen nachprüfen lassen
CREATE TABLE IF NOT EXISTS case_openings (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  dup BOOLEAN NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS case_openings_user ON case_openings (user_id, at DESC);
