# Deployment

## Schnellstart: eigener Server im Internet

1. Einen Linux-Server mieten (Ubuntu oder Debian, öffentliche IPv4-Adresse). Zum Anfangen genügen 2 Kerne und 4 GB Arbeitsspeicher;
   mehr Kerne heißt mehr gleichzeitige Matches. Im Lasttest auf der Entwicklungsmaschine trug ein Kern rund zehn 5v5-Matches
   (100 Spieler), siehe „Lasttest“. Auf einem gemieteten Server ist das noch nicht gemessen.
2. In der Firewall des Anbieters öffnen: 80/tcp, 443/tcp, 443/udp, 3478/tcp, 3478/udp, 49160–50159/udp (Sprachchat).
3. Dieses Repository auf den Server holen und im Ordner `strike` ausführen:

   ```bash
   sudo bash deploy/einrichten.sh                     # ohne eigene Domain
   sudo bash deploy/einrichten.sh spiel.example.org   # mit eigener Domain (muss schon auf den Server zeigen)
   ```

Das Skript fragt nach Name, Anschrift, E-Mail und Hoster für Impressum und Datenschutzerklärung (siehe „Pflichtangaben“; leer lassen geht,
dann zeigt das Spiel deutlich „noch nicht eingetragen“). Es erzeugt Passwörter in `deploy/.env` (nur für root lesbar), installiert bei Bedarf Docker, baut und startet alles
und prüft zum Schluss, ob das Spiel über HTTPS antwortet. Ohne Domain benutzt es eine Adresse der Form
`203-0-113-10.sslip.io`: Der freie Dienst sslip.io löst solche Namen auf die enthaltene IP-Adresse auf. Die eigene Adresse
fragt es bei `api.ipify.org` ab; wer das nicht möchte, gibt sie vor (`sudo PUBLIC_IP=1.2.3.4 bash deploy/einrichten.sh`).
Aktualisieren: `git pull`, danach das Skript erneut ausführen; Passwörter und Daten bleiben erhalten.

**Geprüft am 24.12.** in einem Linux-Container mit Docker und `localhost` als Domain: Image gebaut und alle Dienste gestartet
(erster Lauf 2 min 54 s, zweiter 3 s mit unveränderten Passwörtern), Seite und `/api/health` (PostgreSQL) über HTTPS erreichbar,
`/api/metrics` gesperrt, Spielport nur lokal offen, 8 Spieler per WebSocket über den HTTPS-Proxy (32 Zustände je Sekunde).
**Nicht geprüft:** ein echter gemieteter Server, also die Docker-Installation, ein öffentliches Zertifikat über sslip.io und die
Firewall des Anbieters – dafür stand keiner zur Verfügung.

### Wie viel Ping verträgt das Spiel?

`apps/web/test/netsim.ts` lässt zwei Spieler über simulierte Leitungen (Verzögerung, Schwankung, Paketverlust mit
TCP-Wiederholung) auf der echten Spiellogik gegeneinander antreten. Der Schütze zielt genau auf das, was sein Bildschirm
zeigt; gezählt wird, wie viele dieser Schüsse der Server als Treffer wertet (159 Schüsse je Zeile, 240 s).

| Leitung (Hin und zurück) | Treffer | vorher | größte Korrektur der eigenen Bewegung |
| --- | --- | --- | --- |
| 40 ms, 5 ms Schwankung | 100 % | 100 % | 0 cm |
| 60 ms, 20 ms Schwankung, 0,5 % Verlust | 100 % | 100 % | 0 cm |
| 120 ms, 10 ms Schwankung, 1 % Verlust | 96 % | 38 % | 0 cm |
| 150 ms, 30 ms Schwankung, 3 % Verlust | 77 % | 19 % | 9 cm |
| 250 ms, 40 ms Schwankung, 5 % Verlust | 38 % | 9 % | 69 cm |

„Vorher“: Nach jeder Stockung blieben Eingaben dauerhaft in der Warteschlange, der Spieler lief dem Server immer weiter
hinterher. Bis etwa 120 ms spielt es sich also sauber; darüber begrenzt das Zurückspulen (höchstens 300 ms) die Treffer
bewusst, damit niemand noch hinter der Deckung erschossen wird.

## Sicherungskopien

Der Compose-Stack sichert die Datenbank beim ersten Start und danach jede Nacht (Dienst `backup`, Ordner `deploy/sicherungen`). Jede Sicherung
wird sofort ganz gelesen und geprüft; eine unvollständige ersetzt nie eine gute. Aufzeichnungen von Matches sind nicht enthalten (groß und nach
30 Tagen ohnehin weg), Konten, Ränge, Statistiken und Sperren schon. Vor jeder Aktualisierung legt `einrichten.sh` eine zusätzliche an.

```bash
sudo bash deploy/wiederherstellen.sh                    # Liste der Sicherungen
sudo bash deploy/wiederherstellen.sh DATEI              # einspielen (fragt vorher nach)
```

Beim Einspielen steht das Spiel kurz still. Der jetzige Stand wird vorher gesichert, die Datei in eine neue Datenbank geladen und erst
nach vollem Erfolg getauscht. Konten, die seit der Sicherung gelöscht wurden, entfernt der Server danach erneut.

**Wichtig:** Die Kopien liegen auf demselben Server. Geht der verloren, sind auch sie weg. Deshalb ab und zu auf den eigenen Rechner holen:
`scp -r root@<server>:<pfad>/deploy/sicherungen .` Die Dateien enthalten Kontodaten – nicht weitergeben und selbst wieder löschen.

**Geprüft am 26.12.** im Docker-Aufbau: erste Sicherung, Liste, Einspielen (10,6 s bei kleiner Datenbank), ein danach gelöschtes Konto blieb
gelöscht, Stand in der Prüf-Oberfläche; mit lokaler PostgreSQL außerdem eine abgeschnittene Datei (abgelehnt, alter Stand unverändert) und eine
nicht erreichbare Datenbank. **Nicht geprüft:** eine große Datenbank und der nächtliche Lauf über einen echten Tageswechsel (nur seine Zeitrechnung).

## Fehlermeldungen und Betrieb

Prüf-Oberfläche (`/#admin`, nur mit `ADMIN_TOKEN`) → Reiter **„Betrieb“**: Stand der Sicherungskopien und alle Abstürze der letzten 30 Tage, im
Browser der Spieler wie im Server. Gleiche Fehler stehen zusammengefasst mit Anzahl, Stelle im Quellcode, Karte, Browser und Grafikkarten-Familie.
Namen, IP-Adressen, Chat und Konto-IDs werden nicht gespeichert. Spieler können das Melden in den Einstellungen abschalten; die Offline-Fassung
meldet nie etwas. Erledigte Einträge lassen sich abhaken; tritt der Fehler wieder auf, erscheint er neu.

Der Reiter „Konten“ kann außerdem ein Konto umbenennen und eine Chatsperre setzen oder aufheben.

## Pflichtangaben und Datenschutz

- **Impressum, Datenschutzerklärung und Spielregeln** sind im Spiel eingebaut (Fußzeile, Anmeldefenster, Starthinweis). Die Angaben zum
  Betreiber kommen aus `OPERATOR_*` und stehen nie im Quellcode. Die Texte beschreiben, was dieses Programm wirklich speichert.
  **Sie sind eine Vorlage und keine Rechtsberatung** – vor einer öffentlichen Freigabe von einer fachkundigen Person prüfen lassen.
- Mit dem Hoster gehört ein Vertrag zur Auftragsverarbeitung (Art. 28 DSGVO) abgeschlossen; die Anbieter stellen ihn im Kundenkonto bereit.
- Der Starthinweis nennt „ab 16 Jahren“ als Empfehlung und sagt ausdrücklich, dass es keine amtliche Freigabe ist.
- **Passwort vergessen:** Konten haben keine E-Mail-Adresse. Bei der Registrierung wird einmal ein Wiederherstellungscode angezeigt. Wer ihn
  verliert, wendet sich an den Betreiber: Prüf-Oberfläche → Reiter „Konten“ → Name → „Neuer Code“. Vorher prüfen, ob die Person wirklich die
  Inhaberin oder der Inhaber ist.
- **Konto löschen** geht im Profil oder über denselben Reiter. In alten Matches steht danach „Gelöscht“, Aufzeichnungen dieser Matches werden
  entfernt. Sicherungskopien enthalten das Konto noch, bis sie nach `BACKUP_DAYS`
  Tagen gelöscht werden. Beim Einspielen einer Sicherung entfernt der Server es sofort wieder (siehe „Sicherungskopien“). Kopien auf dem
  eigenen Rechner löscht niemand automatisch – dort bitte selbst aufräumen.
- Der Server räumt beim Start und alle 6 Stunden auf: abgelaufene Sitzungen, Gastkonten ohne gültige Sitzung, alte Aufzeichnungen,
  Fehlermeldungen nach 30 Tagen.
- Die Compose-Datei begrenzt die Protokolle (10 MB × 3 je Dienst); coturn protokolliert keine Adressen. Ein eigener Reverse-Proxy schreibt
  meist IP-Adressen mit – dort abschalten oder in der Datenschutzerklärung ergänzen.

## Bausteine

- **Gameserver** (`apps/server`, Node 22): liefert REST-API, WebSocket-Räume (Colyseus) **und** die statischen Client-Dateien
  (`apps/web/dist`) über einen Port aus. Mit `WORKERS=auto` (Standard im Compose-Stack) verteilt er die Matches auf alle Kerne: Der
  Hauptprozess nimmt Verbindungen an, führt Gruppen, Warteschlange und Datenbank und gibt jedes neue Match dem freiesten
  Arbeitsprozess. Stürzt einer ab, enden nur dessen Matches, und er startet neu. Alles läuft auf **einer** Maschine; mehrere Server
  zusammenzuschalten ist nicht umgesetzt (dafür wären Redis und ein Verteiler davor nötig).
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
| `CORS_ORIGINS` | – | Komma-Liste erlaubter Ursprünge, falls Client und Server auf verschiedenen Domains liegen. Leer: jede Seite darf anfragen. Das Windows-Programm (`app://strike`) ist immer erlaubt |
| `TRUST_PROXY` | – | `1` hinter einem Reverse-Proxy (korrekte Client-IP für Rate-Limits) |
| `LOG_REQUESTS` | – | `1` protokolliert REST-Aufrufe |
| `WORKERS` | `0` | Arbeitsprozesse für Matches: `auto` = Kerne minus einen (mindestens 1), eine Zahl = genau so viele, `0` = alles in einem Prozess. Jeder braucht rund 350–390 MB Arbeitsspeicher (gemessen mit 5–10 laufenden Matches). `/api/health` zeigt, wie viele laufen |
| `RANKED_TEAM_SIZE` | `5` | Teamgröße Ranked (1–5; kleinere Werte nur für Tests) |
| `REPLAYS` | an | `0` schaltet die Match-Aufzeichnung ab |
| `BACKUP_DAYS`, `BACKUP_HOUR` | `14`, `3` | Nur Compose-Stack: so viele Tage bleiben Sicherungskopien; Uhrzeit der nächtlichen Sicherung (UTC) |
| `BACKUP_STATUS` | – | Pfad zur `stand.json` des Sicherungsdienstes. Daraus zeigt die Prüf-Oberfläche den Stand und warnt, wenn die letzte Sicherung älter als 26 h ist. Der Compose-Stack setzt sie selbst |
| `REPLAY_DAYS` | `30` | So viele Tage bleiben Aufzeichnungen in der Datenbank |
| `REPLAY_MAX_MB` | `2000` | Obergrenze für alle Aufzeichnungen zusammen; darüber fallen die ältesten weg (gemessen: rund 1 kB je Sekunde im 5v5, 7 kB je Sekunde in Zombie Escape mit 24 Spielern) |
| `ADMIN_TOKEN` | – | Mind. 24 Zeichen. Aktiviert die Prüf-Oberfläche `https://<domain>/#admin` und die Endpunkte `/api/admin/*` (Meldungen prüfen, Ranked-Sperren, Kalibrierung, Saisonwechsel; Header `Authorization: Bearer <Token>`). Ohne Token existieren die Endpunkte nicht. Niemals im Frontend hinterlegen – der Admin tippt es in der Oberfläche selbst ein |
| `METRICS` | – | `1` aktiviert `GET /api/metrics` (Tick-Zeiten je Raum, CPU-Anteil, Speicher; `?reset=1` setzt die Zähler zurück). Für Lasttests und interne Überwachung; ohne die Variable existiert der Endpunkt nicht. Öffentlich nicht nötig – am Reverse-Proxy sperren, wenn aktiviert |
| `AUTH_BURST` | `10` | Anmeldeversuche je IP im Burst (danach 1 alle 6 s). Nur für Lasttests hochsetzen, bei denen alle Testkonten von einer IP kommen |
| `VISIBILITY_FILTER` | an | `0` schaltet den serverseitigen Sichtbarkeitsfilter (Anti-Wallhack) aus – nur zur Fehlersuche |
| `VOICE_STUN_URLS` | `stun:stun.l.google.com:19302` | STUN-Server für den Team-Sprachchat (kommagetrennt, leer = keiner). Über STUN erfährt der Browser seine öffentliche Adresse; der STUN-Betreiber sieht dabei die IP-Adresse der Spieler |
| `TURN_URLS` | – | TURN-Server (z. B. coturn), kommagetrennt, z. B. `turn:turn.example.org:3478,turns:turn.example.org:5349`. Nötig, damit Voice auch hinter strengen Firewalls/NAT funktioniert |
| `TURN_SECRET` | – | Gemeinsames Geheimnis mit dem TURN-Server (coturn `use-auth-secret`/`static-auth-secret`, mind. 16 Zeichen). Der Gameserver erzeugt daraus zeitlich begrenzte Zugangsdaten (6 h); das Geheimnis selbst gelangt nie zum Browser |

| `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL` | – | Betreiber für Impressum und Datenschutzerklärung (Anschrift: Zeilen mit `;` trennen). Erst wenn alle drei gesetzt sind, zeigt das Spiel ein Impressum; vorher steht dort „noch nicht eingetragen“ und der Server warnt beim Start in Produktion |
| `OPERATOR_PHONE`, `OPERATOR_HOSTING` | – | Optional: Telefonnummer; Name und Ort des Hosters für die Datenschutzerklärung |
| `STEAM_APP_ID`, `STEAM_WEB_KEY` | – | Anmeldung über Steam: App-Nummer und „Publisher Web API Key“ aus dem Steam-Partnerbereich. Nur mit beiden Werten ist sie eingeschaltet. Der Schlüssel bleibt auf dem Server und steht in keinem Protokoll. Weg dorthin: [`STEAM.md`](STEAM.md) |

Client (Build-Zeit): `VITE_SERVER_URL` – nur nötig, wenn der Client **nicht** vom Gameserver selbst ausgeliefert wird
(z. B. CDN). Enthält keine Geheimnisse. Es gibt keine Secrets im Frontend.

Die Offline-Fassung hat keinen Server und bekommt den Betreiber beim Bauen: `VITE_OPERATOR_NAME`, `VITE_OPERATOR_ADDRESS`,
`VITE_OPERATOR_EMAIL`, `VITE_OPERATOR_PHONE` (`npm run build:offline -w @strike/web`).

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
Für einen Dienst z. B. eine systemd-Unit oder den Container aus dem nächsten Abschnitt.

## Docker Compose (Server + PostgreSQL + TURN + optional HTTPS)

Voraussetzung: ein Linux-Server mit Docker, eine Domain, die auf ihn zeigt, und offene Ports
TCP 80/443 (Caddy), TCP/UDP 3478 und UDP 49160–50159 (TURN). Ohne Caddy zusätzlich TCP 2567.

```bash
cp deploy/.env.example deploy/.env      # DOMAIN, PUBLIC_IP, POSTGRES_PASSWORD, TURN_SECRET eintragen
docker compose -f deploy/docker-compose.yml --env-file deploy/.env --profile proxy up -d --build
docker compose -f deploy/docker-compose.yml --env-file deploy/.env logs -f server
```

- `db`: PostgreSQL 16 mit Volume `pgdata`; `migrate` läuft einmalig (idempotent) vor dem Server.
- `server`: Image aus dem `Dockerfile` (Typprüfung + Client-Build in der Build-Stufe), läuft als Benutzer `node`,
  Health-Check über `/api/health`.
- `turn`: coturn im Host-Netz mit `use-auth-secret`. Der Gameserver gibt jedem Client eigene, 6 h gültige
  Zugangsdaten (HMAC aus `TURN_SECRET`); Weiterleitung in private Netze ist gesperrt, je Zugang höchstens 12 Allokationen.
  Ohne TLS-Zertifikat für TURN läuft TURN über UDP/TCP 3478 – die Sprachdaten selbst sind trotzdem per DTLS-SRTP
  Ende-zu-Ende verschlüsselt.
- `caddy` (Profil `proxy`): HTTPS/WSS mit automatischem Zertifikat; sperrt `/api/metrics` nach außen.
- Hinweis zum coturn-Image: Dessen Startskript wertet Argumente mit `eval` aus – im `TURN_SECRET` daher keine
  `$`-Zeichen oder Anführungszeichen verwenden (`openssl rand -hex 32` erzeugt ein passendes Geheimnis).

Lokal ausgeführt am 21.12. (Container ohne öffentliche Domain, `DOMAIN=localhost`): Image gebaut, `db` → `migrate` →
`server` gestartet, `/api/health` meldet `store: postgres`, Registrierung landet in PostgreSQL, Web-Client wird
ausgeliefert, `/api/metrics` ist ohne `METRICS=1` nicht vorhanden. Ein WebSocket-Client erhielt TURN-Zugangsdaten
(kein Geheimnis im Client); mit genau diesen Zugangsdaten vergab coturn 4 Allokationen, ein falsches Passwort wurde
abgewiesen. **Nicht getestet:** Betrieb auf einem echten Host mit Domain/Zertifikat (Caddy-Profil nur per
`docker compose config` geprüft) und Sprachverbindung zweier Browser über das Internet via TURN.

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
- Sicherungskopien: im Compose-Stack automatisch (siehe „Sicherungskopien“); bei eigener PostgreSQL selbst einrichten (`pg_dump`).
- Migrationen sind idempotent (`schema_migrations`), neue Dateien in `apps/server/migrations/NNN_*.sql`.
- Latenz: Den Server möglichst nah an den Spielern hosten.

## Lasttest

```bash
npm run loadtest -w @strike/server -- --ranked 10 --zombie 24 --hub 40 --seconds 60
# gegen einen laufenden Server (mit METRICS=1 und AUTH_BURST=100 gestartet):
npm run loadtest -w @strike/server -- --url https://spiel.example.org --ranked 10 --zombie 24 --hub 40 --json ergebnis.json
```

Das Skript (`apps/server/scripts/loadtest.ts`) startet ohne `--url` selbst einen Server in einem eigenen Prozess
(In-Memory-Speicher). Jeder Client ist ein echter WebSocket-Client: Ranked über Registrierung, Warteschlange und
Ready-Check, Zombie Escape als Gast im selben Raum. Er sendet Eingaben mit 64 Hz (laufen, springen, ducken, schießen
zufällig) und misst die Bytes auf der WebSocket-Leitung, Snapshots/s und RTT; der Server liefert die Tick-Zeiten.
Die Clients sind Lastgeneratoren, keine Spieler im Sinne von Ranglisten – das Skript nicht gegen einen
Produktionsserver mit echter Datenbank laufen lassen (es legt Konten an).

Mit `--workers 2` (oder `auto`) startet das Skript den Server mit Arbeitsprozessen; ohne Angabe misst es einen Prozess.

**Verteilung auf mehrere Kerne**, gemessen am 25.12. (lokal, 4 Kerne, Server und alle Clients auf derselben Maschine, 12–15 s):

| Last | Prozesse | Last je Prozess | RTT p50 / p99 | Tick Ø, schlechtester Raum p99 / max | Speicher gesamt |
| --- | --- | --- | --- | --- | --- |
| 100 Ranked (10 Matches) | einer | 98 % eines Kerns | 4,2 / 44,3 ms | 1,23 ms, 5,0 / 8,4 ms | 451 MB |
| 100 Ranked (10 Matches) | Haupt + 2 | 1 % + 49 % + 49 % | 0,5 / 4,5 ms | 1,10 ms, 3,6 / 10,3 ms | 874 MB |
| 200 Ranked (20 Matches) | Haupt + 2 | 2 % + 84 % + 88 % | 2,7 / 20,1 ms | 1,09 ms, 5,3 / 13,6 ms | rund 940 MB |
| 150 Ranked + 24 ZE (16 Räume) | Haupt + 3 | 1 % + 63 % + 56 % + 59 % | 1 / 14 ms | 1,32 ms, 6,4 / 10,3 ms | 1215 MB |

In keiner dieser Messungen überschritt ein Tick das Budget von 15,6 ms. Daraus folgt als Faustregel: rund zehn 5v5-Matches je
Arbeitsprozess, also grob (Kerne − 1) × 100 Spieler. Mehr als 200 Spieler gleichzeitig sind nicht gemessen (die Maschine muss auch die
Testspieler antreiben), ebenso wenig fremde Hardware oder echte Internetverbindungen. Matches mit Bots kosten
ähnlich viel wie solche mit Menschen (zwölf Unranked-Räume voller Bots: 97 % eines Kerns).

Frühere Messung vom 21.12. (ein Prozess, lokal, Container mit 4 Kernen, Server und Clients auf derselben Maschine, daher RTT ohne Netz):

| Last | Tick Ø / p99 / max | ↓ je Client | ↑ je Client | Server-Ausgang | Server-CPU |
| --- | --- | --- | --- | --- | --- |
| 10 Ranked (ein Match, IRONWORKS) + 24 ZE (ein Raum, Outbreak), 60 s | Ranked 0,74 / 2,5 / 7,0 ms · ZE 1,03 / 5,4 / 8,9 ms | Ranked 257 kbit/s · ZE 615 kbit/s | 25 kbit/s | 17,3 Mbit/s | 18 % eines Kerns |
| 40 Ranked (vier Matches) + 24 ZE, 30 s | Ranked 0,60–0,74 / 1,9–2,4 ms · ZE 0,85 / 2,9 ms | Ranked 294 kbit/s · ZE 670 kbit/s | 25 kbit/s | 27,8 Mbit/s | 32 % eines Kerns |

Kein Tick überschritt das Budget von 15,6 ms; alle Clients erhielten 32 Snapshots/s. Der Speicher lag bei rund 300 MB RSS.
Diese Messung stammt aus der Zeit vor dem kompakten Netzformat. Seit dem 22.12. überträgt der Server Snapshots,
Ereignisse und Punktetafel kompakt (`packages/shared/src/wire.ts`: Positionen als Zentimeter-Ganzzahlen, Rundeninfo,
Ausrüstung und Punktetafel nur bei Änderung):

| Last (gleiches Skript, 20 s) | ↓ je Client | davon Snapshots / Ereignisse / Punktetafel | Server-Ausgang | Server-CPU |
| --- | --- | --- | --- | --- |
| 10 Ranked (DUSTFRONT) | 79 kbit/s (vorher 257) | 70,5 / 6,5 / 0,6 | 0,8 Mbit/s | zusammen 24 % eines Kerns |
| 24 ZE (Whiteout) | 206 kbit/s (vorher 615) | 154 / 49 / 0,9 | 5,0 Mbit/s | (nebenher liefen andere Messungen) |

Die Maps wählt die Warteschlange, daher sind die Werte nicht auf denselben Maps gemessen; in der Simulation mit gleichem
Startwert (`packages/shared/test/wire.test.ts`, `WIRE_LOG=1`) schrumpft ein Snapshot von 1053 auf 273 Bytes (Ranked) bzw.
von 2569 auf 789 Bytes (Zombie Escape, 24 Spieler). Der Modus „Mit Freunden“ nutzt weiter sein eigenes Paketformat.
Nicht gemessen: echte Internetverbindungen (Paketverlust, Jitter) und echte Browser als Clients.

## Saisonwechsel

Von Hand, entweder in der Prüf-Oberfläche (`/#admin` → Reiter „Saison“) oder per API:

```bash
curl -X POST https://<domain>/api/admin/season/rollover \
  -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Saison 2"}'
```

Antwort `409`, solange Ranked-Matches laufen (deren Ergebnis würde sonst schon in die neue Saison gebucht); mit `"force": true` trotzdem. Der Wechsel archiviert die Endränge und setzt die Wertung halb zur Mitte zurück; er lässt sich nicht rückgängig machen – vorher ein Datenbank-Backup ziehen.
