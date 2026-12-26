-- Anmeldung über Steam: eine Steam-ID gehört zu höchstens einem Konto. NULL = Konto mit Passwort oder Gast
ALTER TABLE users ADD COLUMN IF NOT EXISTS steam_id TEXT UNIQUE;
