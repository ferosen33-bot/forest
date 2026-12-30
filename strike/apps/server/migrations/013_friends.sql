-- Freundesliste: je Konto eine Zeile zu einem anderen. „friend“ steht auf beiden Seiten, „out“/„in“ ist eine offene Anfrage,
-- „blocked“ steht nur bei dem, der blockiert (apps/server/src/friends.ts)
CREATE TABLE IF NOT EXISTS user_links (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('friend', 'out', 'in', 'blocked')),
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, other_id),
  CHECK (user_id <> other_id)
);
CREATE INDEX IF NOT EXISTS user_links_other ON user_links (other_id);
