# PROJECT STRIKE

Taktischer Competitive-Shooter (5v5 Bombe, Deathmatch, Wettrüsten, Zombie Escape, Sperrstunde, Letzte Schicht) mit autoritativem Gameserver, im Browser und als
Windows-Programm. Statt eines Menüs gibt es die begehbare Insel SIGNAL BAY; Kisten, Lackierungen und Kleidung verdient man durchs Spielen.
Eigene Identität: eigene Maps, Waffen und Namen. Texturen, Himmel und Figuren-Animationen stammen aus CC0-Quellen, Geräusche aus CC0- und CC-BY-3.0-Aufnahmen, Figuren, Waffen und einige Pflanzen von Sketchfab-Autoren unter CC BY 4.0 (Namensnennung im Menü „Credits“); die vollständige Liste steht in [CREDITS.md](CREDITS.md).

> Der Name ist ein Arbeitstitel und zentral in `packages/shared/src/config.ts` (`GAME.name`) konfigurierbar.

**Ehrlicher Stand:** siehe [`docs/PROGRESS.md`](docs/PROGRESS.md) – dort steht für jede Funktion, ob sie implementiert
und ob/wie sie getestet wurde. Architektur und Entscheidungen: [`docs/ARCHITEKTUR.md`](docs/ARCHITEKTUR.md).
Testplan: [`docs/TESTPLAN.md`](docs/TESTPLAN.md). Betrieb/Hosting: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Mit Freunden spielen

### Direkt im Claude-Artefakt (nichts installieren)

Im Artefakt gibt es im Hauptmenü **„Mit Freunden“**: Einer klickt auf „Spiel hosten“, die anderen sehen das Spiel unter
„Offene Spiele“ und klicken auf „Beitreten“. Zur Wahl stehen alle Modi, auch Sperrstunde (bis sechs Leute) und Letzte Schicht
(bis vier). Dafür teilt der Besitzer das Artefakt über „Teilen“ mit den Freunden;
sie brauchen ein Claude-Konto und müssen angemeldet sein (über einen öffentlichen Link ohne Anmeldung gibt es keinen
Live-Kanal). Technik: Der Browser des Hosts führt dieselbe Simulation aus wie der Gameserver, die Daten laufen über den
Live-Kanal der Plattform (`room`, Presence). Grenzen: Der Host kann schummeln, alle Teilnehmer sehen die Spieldaten,
nichts wird gespeichert, die Verzögerung hängt vom Plattform-Kanal ab. Lokal testbar mit zwei Tabs und `?roommock`
in der URL (Nachbildung über BroadcastChannel, optional `?roommock=80` für 80 ms Latenz).

### Auf einem eigenen Server

Oben rechts im Menü (oder an der Station „Mit Freunden“ auf der Insel) steht das Feld **„Freunde“**. Mit einem Konto fügst du
Freunde über ihren Namen hinzu, siehst, wer online ist, lädst sie mit einem Klick ein oder steigst direkt bei ihnen ein. Ohne
Konto geht es über den Gruppencode oder den Einladungslink. Der Leiter der Gruppe startet den Modus für alle.

### Windows ohne Befehle (Doppelklick)

1. [Node.js](https://nodejs.org) in der LTS-Version installieren (Standardeinstellungen reichen).
2. [ZIP-Datei dieses Stands](https://github.com/ferosen33-bot/forest/archive/refs/heads/claude/festive-tesla-abmn6n.zip)
   herunterladen und entpacken (Rechtsklick → „Alle extrahieren…“), z. B. in „Dokumente“.
3. Im entpackten Ordner `strike` die Datei **`Spiel-starten.bat`** doppelklicken. Meldet Windows „Der Computer wurde
   durch Windows geschützt“: „Weitere Informationen“ → „Trotzdem ausführen“.
4. Beim ersten Start werden die Pakete installiert (einige Minuten). Fragt die Firewall nach Node.js, „Private
   Netzwerke“ erlauben. Danach öffnet sich das Spiel im Browser; das schwarze Fenster zeigt die Adresse für Freunde.

### Mit Befehl (Windows/macOS/Linux)

Voraussetzungen: [Node.js](https://nodejs.org) ab Version 22 und [Git](https://git-scm.com). Die Befehle gehören in ein
normales Terminal (Windows: PowerShell oder Eingabeaufforderung) – **nicht** in das Node-Fenster mit `>`-Eingabe.

```bash
git clone https://github.com/ferosen33-bot/forest.git
cd forest/strike
git checkout claude/festive-tesla-abmn6n
npm ci --include=dev
npm run host
```

`npm run host` (oder `Spiel-starten.bat`) baut beim ersten Mal den Client, startet den Gameserver ohne Datenbank und zeigt die Adressen an,
die Mitspieler im Browser öffnen (z. B. `http://192.168.1.20:2567` im selben Netzwerk). Über das Internet braucht es
eine Port-Weiterleitung oder einen Tunnel. Konten und Statistiken gehen beim Beenden verloren.

## Schnellstart (Entwicklung)

Voraussetzungen: Node.js ≥ 22, npm ≥ 10. PostgreSQL ist optional (ohne `DATABASE_URL` nutzt der Server im
Entwicklungsmodus einen In-Memory-Speicher; Daten gehen beim Neustart verloren).

```bash
cd strike
npm install
npm run dev          # Gameserver (http://localhost:2567) + Vite-Client (http://localhost:5173)
```

Dann `http://localhost:5173` öffnen. Ohne laufenden Server funktionieren die **Offline-Modi** (Training, Granatenübung, Offline gegen
Bots, Sperrstunde, Letzte Schicht, Deathmatch, Wettrüsten, Offline Zombie Escape) – die identische Simulation läuft dann im Browser und ist im UI als „Offline“ gekennzeichnet.

Mit PostgreSQL:

```bash
createdb strike
export DATABASE_URL=postgres://user:pass@localhost:5432/strike
npm run db:migrate
npm run dev
```

Produktionsähnlich lokal (Server liefert den gebauten Client selbst aus):

```bash
npm run build                      # Typecheck aller Pakete + Vite-Build nach apps/web/dist
ALLOW_MEMORY_STORE=1 npm start     # ohne DB; mit DATABASE_URL entfällt ALLOW_MEMORY_STORE
# → http://localhost:2567
```

### Offline-Testversion (ohne Gameserver)

`npm run build:offline -w @strike/web` erzeugt `apps/web/dist-offline/`: eine rein statische Version mit Trainingsarena,
Granatenübung, Offline-Bots, Sperrstunde, Letzte Schicht und Offline-Zombie-Escape. Sie läuft unter beliebigem Pfad (relative Asset-Pfade) und braucht keinen Server.
Online-Modi, Konten und Ranglisten sind dort ausgeblendet (nicht nur deaktiviert).

### Windows-Programm und Steam

```bash
npm ci && npm run build -w @strike/web
cd desktop && npm ci && node build.mjs     # → desktop/dist/PROJECT STRIKE-win32-x64/PROJECT STRIKE.exe
```

Ohne eigenen Bau: GitHub → *Actions → PROJECT STRIKE (Windows)* → neuester Lauf → **PROJECT-STRIKE-Windows**. Der Weg bis zur
Veröffentlichung auf Steam steht Schritt für Schritt in [`docs/STEAM.md`](docs/STEAM.md).

## Skripte

| Befehl | Zweck |
| --- | --- |
| `npm run dev` | Server + Client mit Hot Reload |
| `npm run host` | Spiel für Freunde hosten: baut bei Bedarf, startet ohne Datenbank, zeigt die Adressen (auch unter Windows) |
| `npm run build` | Typecheck (strict) + Produktions-Build des Clients |
| `npm test` | Unit- und Integrationstests (Vitest; Server-Tests starten einen echten Gameserver) |
| `npm run test:e2e` | Playwright-E2E im echten Chromium (baut Client, startet Server) |
| `npm run bench:movement` | Reproduzierbarer Bewegungstest (Beschleunigung, Stoppen, Sprung, Stufen, Treppen, Determinismus) |
| `npm run db:migrate` | SQL-Migrationen auf `DATABASE_URL` anwenden |
| `npx tsx packages/shared/scripts/map-report.ts` | Map-Prüfung (Spawns, Erreichbarkeit, Bombsites) |

PostgreSQL-Integrationstest: `DATABASE_URL_TEST=postgres://… npx vitest run apps/server/test/pgstore.test.ts`.

## Steuerung (Standard, frei belegbar)

| Aktion | Taste | Aktion | Taste |
| --- | --- | --- | --- |
| Bewegen | W A S D | Schießen / Zweitfunktion | Linke / rechte Maustaste |
| Springen / Ducken / Gehen | Leertaste / Strg / Umschalt | Nachladen | R |
| Benutzen (Bombe legen/entschärfen, Waffe aufheben, Schalter) | E | Waffe ansehen / abwerfen | F / G |
| Waffen 1–4, letzte Waffe | 1–4, Q, Mausrad | Kaufmenü / Schnellkauf | B / F3 |
| Punktetafel | Tab | Chat alle / Team | Y / U |
| Funkmenü (Ansagen ans Team, Auswahl mit 1–9, 0) | X | Debug-Overlay / Menü | F2 / Esc |

## Projektstruktur

```
strike/
  packages/shared   Gemeinsamer, deterministischer Spielkern: Physik/Kollision, Bewegung, Waffen, Hitboxen,
                    Maps, Simulation (Bombe/Zombie/Training), Bots, Netzwerkprotokoll, Wertung
  apps/server       Colyseus-Gameserver + REST-API (Auth, Statistiken, Rangliste, Serverliste), PostgreSQL
  apps/web          Client: Three.js-Renderer, Vorhersage/Interpolation, WebAudio, React-UI
  desktop           Windows-Programm (Electron) mit Steam-Anbindung, eigene package.json; steam/ enthält alles für die Partnerseite
  tools             Skripte für Modelle, Licht, Klänge, Lackierungen, Shop-Bilder
  tests/e2e         Playwright-Tests
  docs/             Fortschritt, Architektur, Testplan, Deployment, Steam, Spielidee
```
