# Deployment

## Bausteine

- **Gameserver** (`apps/server`): ein Node-22-Prozess. Liefert REST-API, WebSocket-Räume (Colyseus) **und** die statischen
  Client-Dateien (`apps/web/dist`) aus. Ein Prozess genügt für viele Räume; horizontale Skalierung über mehrere Prozesse ist
  nicht implementiert (dafür wären Colyseus Redis-Presence und -Driver nötig).
- **PostgreSQL** ≥ 13 (getestet mit 16): Konten, Sitzungen, Matches, Statistiken, Strafen.
- **Reverse-Proxy** mit TLS (Caddy, nginx, Traefik …): HTTPS und WSS terminieren und an den Gameserver weiterleiten.

## Umgebungsvariablen (Server)

| Variable | Standard | Bedeutung |
| --- | --- | --- |
| `PORT` | `2567` | HTTP/WebSocket-Port |
| `HOST` | `0.0.0.0` | Bind-Adresse |
| `DATABASE_URL` | – | PostgreSQL-Verbindung, z. B. `postgres://strike:***@db:5432/strike`. **In Produktion Pflicht.** |
| `ALLOW_MEMORY_STORE` | – | `1` erlaubt Produktion ohne DB (nur für Tests/Demos, Daten flüchtig) |
| `NODE_ENV` | – | `production` aktiviert die DB-Pflicht (`npm start` setzt es) |
| `WEB_DIST` | `apps/web/dist` | Pfad des gebauten Clients |
| `CORS_ORIGINS` | – | Komma-Liste erlaubter Ursprünge, falls Client und Server auf verschiedenen Domains liegen |
| `TRUST_PROXY` | – | `1` hinter einem Reverse-Proxy (korrekte Client-IP für Rate-Limits) |
| `LOG_REQUESTS` | – | `1` protokolliert REST-Aufrufe |
| `RANKED_TEAM_SIZE` | `5` | Teamgröße Ranked (1–5; kleinere Werte nur für Tests) |
| `ADMIN_TOKEN` | – | Mind. 24 Zeichen. Aktiviert `GET /api/admin/reports` (Header `Authorization: Bearer <Token>`) zum Prüfen von Spieler- und Automatik-Meldungen. Ohne Token existiert der Endpunkt nicht. Niemals im Frontend hinterlegen |
| `VISIBILITY_FILTER` | an | `0` schaltet den serverseitigen Sichtbarkeitsfilter (Anti-Wallhack) aus – nur zur Fehlersuche |
| `VOICE_STUN_URLS` | `stun:stun.l.google.com:19302` | STUN-Server für den Team-Sprachchat (kommagetrennt, leer = keiner). Über STUN erfährt der Browser seine öffentliche Adresse; der STUN-Betreiber sieht dabei die IP-Adresse der Spieler |
| `TURN_URLS` | – | TURN-Server (z. B. coturn), kommagetrennt, z. B. `turn:turn.example.org:3478,turns:turn.example.org:5349`. Nötig, damit Voice auch hinter strengen Firewalls/NAT funktioniert |
| `TURN_SECRET` | – | Gemeinsames Geheimnis mit dem TURN-Server (coturn `use-auth-secret`/`static-auth-secret`, mind. 16 Zeichen). Der Gameserver erzeugt daraus zeitlich begrenzte Zugangsdaten (6 h); das Geheimnis selbst gelangt nie zum Browser |

Client (Build-Zeit): `VITE_SERVER_URL` – nur nötig, wenn der Client **nicht** vom Gameserver selbst ausgeliefert wird
(z. B. CDN). Enthält keine Geheimnisse. Es gibt keine Secrets im Frontend.

Siehe `apps/server/.env.example` (wird nicht automatisch geladen – Variablen über Dienst-/Containerkonfiguration setzen).

## Schritte

```bash
# 1. Abhängigkeiten und Build
cd strike
npm ci --include=dev     # tsx (Laufzeit) und Build-Werkzeuge sind devDependencies
npm run build                 # Typecheck + Client-Build nach apps/web/dist

# 2. Datenbank
createdb strike
DATABASE_URL=postgres://… npm run db:migrate

# 3. Start
DATABASE_URL=postgres://… TRUST_PROXY=1 npm start     # NODE_ENV=production, Port 2567
```

Der Server nutzt `tsx` zur Laufzeit (TypeScript ohne separaten Kompilierschritt); `npm ci` installiert es mit.
Für einen Dienst z. B. systemd-Unit oder Container mit `WORKDIR /app/strike` und `CMD ["npm","start"]`.

## HTTPS/WSS hinter Caddy (Beispiel)

```
spiel.example.org {
    reverse_proxy 127.0.0.1:2567
}
```

Caddy besorgt das Zertifikat automatisch und leitet WebSocket-Upgrades weiter. Der Client verbindet sich mit
`https://`/`wss://` auf derselben Domain (keine weitere Konfiguration nötig).

## nginx (Beispiel)

```
server {
    listen 443 ssl http2;
    server_name spiel.example.org;
    ssl_certificate     /etc/letsencrypt/live/spiel.example.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/spiel.example.org/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:2567;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 3600s;
    }
}
```

## Betrieb

- `GET /api/health` → `{ ok, store, version }` für Health-Checks.
- Herunterfahren mit SIGTERM: Colyseus schließt Räume geordnet.
- Backups: reguläre PostgreSQL-Sicherung (`pg_dump`).
- Migrationen sind idempotent (`schema_migrations`), neue Dateien in `apps/server/migrations/NNN_*.sql`.
- Latenz: Den Server möglichst nah an den Spielern hosten; Snapshots mit 32 Hz an 10 Spieler benötigen grob einige
  hundert kbit/s pro Client (nicht gemessen – vor dem Betrieb mit echten Spielern messen).
