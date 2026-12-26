-- Chatsperre durch den Betreiber (Text- und Sprachchat). NULL oder vergangen = keine
ALTER TABLE users ADD COLUMN IF NOT EXISTS chat_until TIMESTAMPTZ;
-- Hat der Betreiber einen anstößigen Namen geändert, kommt der Spieler auch mit dem alten Namen noch in sein Konto
ALTER TABLE users ADD COLUMN IF NOT EXISTS former_name_lower TEXT;
CREATE INDEX IF NOT EXISTS users_former_name ON users(former_name_lower) WHERE former_name_lower IS NOT NULL;
