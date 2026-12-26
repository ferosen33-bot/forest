-- Gelöschte Konten (nur die Zufalls-ID): Wird später eine ältere Sicherung eingespielt, löscht deploy/wiederherstellen.sh
-- diese Konten gleich wieder. Einträge fallen nach einiger Zeit von selbst weg (purge in store.ts).
CREATE TABLE IF NOT EXISTS deleted_accounts (
  id UUID PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
