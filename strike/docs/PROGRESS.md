# Fortschritt – ehrlicher Stand

Stand: 16.12.2026 · Branch `claude/festive-tesla-abmn6n`

## Legende

| Zeichen | Bedeutung |
| --- | --- |
| ✅ | implementiert **und automatisiert getestet** (Test genannt) |
| 🔎 | implementiert und im echten Browser (Chromium, Software-WebGL) per Skript durchgespielt bzw. per Screenshot geprüft – ohne dauerhaften automatischen Test |
| 🟡 | implementiert, **nicht** gezielt getestet |
| ❌ | nicht implementiert |

## Zuletzt ausgeführte Prüfungen (alle in dieser Sitzung tatsächlich gelaufen)

| Prüfung | Ergebnis |
| --- | --- |
| `npm run typecheck` (strict, alle 3 Pakete) | fehlerfrei |
| `npm test` (Vitest) | 87 bestanden, 1 übersprungen (PostgreSQL-Test ohne `DATABASE_URL_TEST`) – mehrfach hintereinander stabil |
| `pgstore.test.ts` mit lokaler PostgreSQL 16 | 1/1 bestanden |
| `npm run test:e2e` (Playwright, Chromium) | 7/7 bestanden |
| `npm run bench:movement` | 13/13 Prüfungen bestanden |
| `map-report` | alle 7 Maps OK (Spawns, Erreichbarkeit, Bombsites) |
| `npm run build` | erfolgreich (JS-Bundle 1,62 MB, gzip 537 kB) |

Kein Linter (ESLint) ist eingerichtet – die Prüfung erfolgt über `tsc --strict` mit `noUnusedLocals/Parameters`.

## Kern & Netcode

| Funktion | Status | Nachweis |
| --- | --- | --- |
| Feste Tickrate 64 Hz, deterministische Simulation | ✅ | `movement.test.ts` (Determinismus), Bewegungstest |
| Autoritativer Server, Eingabevalidierung (`sanitizeCmd`) | ✅ | `server.test.ts` (Garbage-Kommandos) |
| Speedhack-/Flut-Schutz (Token-Bucket) | ✅ | `sim.test.ts` |
| Client-Vorhersage + Reconciliation | ✅ | `apps/web/test/predict.test.ts` (0 Fehler bei 100 ms Latenz; Server-Korrektur wird erkannt und nachgerechnet; Munition stimmt) |
| Interpolation anderer Spieler | 🔎 | Online-Browser-Test, Netz-Overlay |
| Lag Compensation inkl. Rückspul-Limit 250 ms | ✅ | `sim.test.ts` |
| Reconnect (gleicher Spieler, INFO-Resync) | ✅ | `server.test.ts` |
| Verbindungsstatus/Getrennt-Anzeige | 🟡 | UI vorhanden, Abbruch im Browser nicht simuliert |

## Gunplay

| Funktion | Status | Nachweis |
| --- | --- | --- |
| Pointer Lock (Rohdaten wo verfügbar), Empfindlichkeit, Zoom-Empfindlichkeit | 🔎 | E2E: Pointer Lock aktiv; Empfindlichkeit gespeichert |
| Hitboxen Kopf/Brust/Bauch/Arme/Beine, Schaden/Rüstung/Distanz | ✅ | `weapons.test.ts`, `sim.test.ts` (Kopfschuss) |
| Rückstoßmuster je Waffe, Erholung, Streuung, Bewegungsungenauigkeit | ✅ | `weapons.test.ts` |
| Feuerrate, Halbautomatik, Nachladen, Waffenwechsel, Zweitfunktion/Zoom | ✅ / 🔎 | `weapons.test.ts`; E2E (Magazin sinkt, AWM gekauft), Zielfernrohr im Browser |
| Wanddurchschuss nach Material, Wand blockiert | ✅ | `sim.test.ts` |
| Tracer, Mündungsfeuer, Einschläge, Treffermarker, Schadensanzeige | 🔎 | Screenshots |
| Debug-Modus (Hitboxen, Client-/Server-Strahlen, Rückstoßmuster, Vorhersagefehler) | 🔎 | Screenshot (F2) |

## Movement

| Funktion | Status | Nachweis |
| --- | --- | --- |
| Beschleunigung, Reibung, Counter-Strafe, Luftsteuerung, kein Bhop-Gewinn | ✅ | `movement.test.ts`, Bewegungstest |
| Springen, Ducken, Duck-Sprung, Stufen, Treppen, Rampen, Kopffreiheit | ✅ | `movement.test.ts`, Bewegungstest (0,45/0,9/1,3 m, Treppe/Rampe 2,4 m) |
| Wandkollision (auch bei hoher Geschwindigkeit) | ✅ | `movement.test.ts` |
| Trainingsarena mit Geraden, Slalom, Sprüngen, Lücken, Zielen (statisch/bewegt), Distanzmarken | ✅ / 🔎 | `maps.test.ts`; Browser |
| Anzeige Tempo/Treffer/Frametime im Training | 🔎 | Screenshot |
| Reproduzierbarer Bewegungstest | ✅ | `npm run bench:movement` |

Korrektur in dieser Sitzung: Die Sprunggeschwindigkeit wurde von 6,1 auf 6,35 m/s erhöht, weil der Bewegungstest zeigte,
dass 0,9-m-Hindernisse (in der Trainingsarena ausgewiesen) mit einem normalen Sprung nicht erreichbar waren.

## Spielmodi

| Funktion | Status | Nachweis |
| --- | --- | --- |
| Bombe: Aufwärmen, Kauf, Runde, Legen/Entschärfen/Explosion, Halbzeit, Matchende, Wirtschaft | ✅ | `sim.test.ts` |
| Ranked: Queue nur für registrierte Konten, MMR-Fenster mit Ausweitung, Teambalance | ✅ | `matchmaking.test.ts`, `server.test.ts` |
| Ranked: Ready-Check, Dodge-Sperre, Abbruch → Niederlage + Strafe, Ergebnis gespeichert, Platzierungsspiele, Rang | ✅ | `server.test.ts`, `rating.test.ts` |
| Ranked im Browser (Registrierung → Queue → Ready-Check → Match ohne Bots) | ✅ | E2E mit Teamgröße 1 (`RANKED_TEAM_SIZE=1`) |
| Ranked mit 10 echten Clients gleichzeitig | 🟡 | Algorithmus getestet (`matchmaking.test.ts`), kein Lasttest mit 10 Verbindungen |
| Saisons | 🟡 | Saison-Nummer wird gespeichert; Saisonwechsel/-reset ist **nicht** automatisiert |
| Unranked: Join-in-Progress, Bot-Auffüllung (als BOT gekennzeichnet), Teambeschuss aus | ✅ | `server.test.ts`, `sim.test.ts`, E2E |
| Zombie Escape: Infektion, Mutterzombie, NPC-Horde (3 Typen), Etappen/Tore/Schalter, Evakuierung | ✅ | `zombie.test.ts` |
| ZE-Serverbrowser: Liste, Map-Filter, Schnellbeitritt, privater Server (nicht gelistet), Beitritt per ID | ✅ / 🔎 | `server.test.ts`, E2E |
| Offline-Modi (Training, gegen Bots, ZE) im Browser | ✅ / 🔎 | E2E (Training), Screenshots |
| Zuschauen nach dem Tod | 🟡 | implementiert, nicht getestet |

## Inhalte

| Funktion | Status | Nachweis |
| --- | --- | --- |
| 4 Bomben-Maps (DUSTFRONT, IRONWORKS, NEON DISTRICT, FROSTLINE), je 2 Bombsites | ✅ | `maps.test.ts` (Spawns frei, keine Löcher, geschlossen, erreichbar) |
| 2 Zombie-Maps + Trainingsarena | ✅ | `maps.test.ts`, `zombie.test.ts` |
| Minimap | 🔎 | Screenshots |
| 13 Feuerwaffen + Messer + 3 Granaten (Splitter, Blend, Rauch) serverseitig | ✅ | `weapons.test.ts`, `sim.test.ts` |
| Charaktere (2 Teams + Zombie-Typen), prozedurale Animationen | 🔎 | Screenshot; einfache Box-Modelle, keine Skelett-Assets. Teile je Knochen zusammengefasst (weniger Draw Calls) |
| Echte Texturen (Poly Haven, CC0) und HDRI-Himmel/Umgebungslicht für alle 7 Themes | 🔎 | Screenshots aller 7 Maps; Quellen in `CREDITS.md` |
| Waffenmodelle (Quaternius Ultimate Gun Pack, CC0) als GLB, 1. und 3. Person, Farben je Waffe | 🔎 | Screenshot-Bogen aller 14 Waffen (1. Person); 3. Person nur auf Bot-Screenshots gesehen |
| Viewmodel: Feder-Rückstoß mit Überschwingen, Hülsenauswurf, Nachlade-Animation (Magazin raus/rein), Landen/Wechsel einfedern, Kamera-Punch (rein visuell) | 🔎 | Standbilder; das Bewegungsgefühl lässt sich automatisiert nicht bewerten |
| Räumliches Audio mit echten Aufnahmen (CC0): Schüsse je Waffe in Nah-/Fernvariante, Nachladen, Ziehen, Leerklicken, Schritte je Untergrund; Rest synthetisch | 🔎 | Im Browser geprüft: alle 41 MP3-Dateien laden (HTTP 200) und dekodieren mit exakter Sprite-Länge. **Wie es klingt, ist nicht automatisiert prüfbar** |

## UI

| Funktion | Status | Nachweis |
| --- | --- | --- |
| Hauptmenü mit allen Punkten (Spielen, Ranked, Unranked, ZE, Loadouts, Profil, Rangliste, Statistiken, Einstellungen, Serverliste, Beenden) | ✅ | E2E (jeder Bereich öffnet und schließt) |
| Beenden | 🔎 | Browser können ihren Tab nicht selbst schließen – Hinweistext statt Scheinfunktion |
| HUD (Leben, Rüstung, Geld, Munition, Waffen, Runde/Zeit, Killfeed, Chat, Zentrumsmeldungen) | ✅ / 🔎 | E2E (Vitals sichtbar), Screenshots |
| Kaufmenü + Schnellkauf aus Loadout | ✅ / 🔎 | E2E (Kauf), Loadout nicht E2E |
| Punktetafel, Ergebnisbildschirm, Ranked-Ergebnis (Rang vorher/nachher) | 🔎 / 🟡 | Punktetafel per Screenshot; Ergebnisbildschirm nicht im Browser erreicht |
| Einstellungen (Maus, Tasten, Grafik, Audio, Fadenkreuz, HUD/Debug), lokal gespeichert | ✅ | E2E (Empfindlichkeit + Tastenbelegung überleben Reload) |
| Rangliste/Statistiken/Verlauf ohne erfundene Daten | ✅ | E2E (leere Rangliste zeigt Hinweis), `pgstore.test.ts` |

## Backend, Sicherheit

| Funktion | Status | Nachweis |
| --- | --- | --- |
| Konten (Gast/Registrierung/Login/Logout), scrypt, gehashte Sitzungstoken | ✅ | `server.test.ts`, `matchmaking.test.ts` |
| PostgreSQL: Benutzer, Sitzungen, Matches, Spielerstatistik, Strafen, Migrationen | ✅ | `pgstore.test.ts` |
| Rate-Limits REST/Auth/Chat/Kauf | ✅ / 🟡 | Limiter getestet; Chat/Kauf-Limits nicht einzeln |
| Gegnergeld/Käufe nicht an das andere Team, Team-Chat privat | ✅ / 🔎 | `server.test.ts` (Team-Chat), E2E (Geld = −1 für Gegner) |
| Schutz vor Wallhacks/Aimbots | ❌ | siehe ARCHITEKTUR.md – wird ausdrücklich **nicht** behauptet |
| Redis / horizontale Skalierung | ❌ | ein Serverprozess |

## Grafik & Performance

| Funktion | Status | Nachweis |
| --- | --- | --- |
| PBR, Schatten, SSAO, Bloom, Tonemapping, SMAA, Nebel, Himmel/Umgebung | 🔎 | Screenshot Ultra (keine Fehler in der Konsole) |
| Profile Competitive/Balanced/Ultra, Renderauflösung, dynamische Auflösung, FPS-Limit | 🔎 / 🟡 | Profile im Browser geladen; dynamische Auflösung nicht gemessen |
| WebGPU | ❌ | nur WebGL2 (Begründung in ARCHITEKTUR.md) |
| Leistungs-/Netz-Overlay (FPS, Frametime p99, Draw Calls, Dreiecke, Ping, Jitter, Vorhersagefehler) | 🔎 | Screenshots |

**Gemessene Werte (nur Container ohne GPU, Software-Rendering SwiftShader – nicht repräsentativ für echte Hardware):**

| Szene | Auflösung | FPS | Draw Calls | Dreiecke |
| --- | --- | --- | --- | --- |
| Training, Balanced (Stand 11.12.) | 1280×720 | 4 | ~650 | 21k |
| Training, Competitive, Renderskala 50 % (Stand 11.12.) | 960×540 | 8–12 | 14–620 | 3–21k |
| Bewegungsschritt (`stepMove`, Node) | – | ~1 µs/Tick | – | – |

Draw Calls je Frame (Ultra, 1280×720, gleiche Startposition, Bots im Bild), gemessen über `renderer.info`
ohne Auto-Reset über einen Frame. Vergleich mit gleichem Skript, Build ohne die neue Zusammenfassung:

| Map | vorher | nach statischer Zusammenfassung | + Charakterteile je Knochen |
| --- | --- | --- | --- |
| DUSTFRONT | 487 | 391 | 319 |
| IRONWORKS | 464 | 373 | 301 |
| NEON DISTRICT | 367 | 344 | 272 |
| FROSTLINE | 395 | 371 | 299 |
| ZE Outbreak | – | 294 | 245 |
| ZE Last Train | – | 289 | 240 |
| Training | – | 334 | 262 |

**FPS auf einer echten Grafikkarte wurden weiterhin nicht gemessen.** Hier gibt es keine GPU. Bitte auf
eigener Hardware das Leistungs-Overlay (Einstellungen → HUD) ablesen. Der größte verbleibende Posten
sind die Figuren: etwa 13 Teile je Figur, jeweils im Haupt- und im Schatten-Pass.

## Bots

| Funktion | Status | Nachweis |
| --- | --- | --- |
| Bots mit Schwierigkeitsgrad (Reaktionszeit, Zielgenauigkeit), Navigation, Kaufen, Legen/Entschärfen | ✅ | `sim.test.ts` (Bot-Match endet) |
| Immer als „BOT …“ gekennzeichnet, nie in Ranked | ✅ | `matchmaking.test.ts` (Name), `server.test.ts`, E2E |
| Bots werfen Granaten | ❌ | |

## Deployment

| Funktion | Status |
| --- | --- |
| Produktions-Build, Server liefert Client aus, Umgebungsvariablen, Migrationen | ✅ (lokal ausgeführt) |
| Hosting-Anleitung inkl. HTTPS/WSS hinter Reverse-Proxy | 🟡 dokumentiert in `DEPLOYMENT.md`, nicht auf echtem Host ausgeführt |

## Nächste Schritte (Priorität)

1. Leistungsmessung auf echter GPU (Overlay-Werte über feste Kamerafahrt protokollieren); Figuren als Skinned Mesh (1 Draw Call je Figur); echte Figurenmodelle (CC0) statt Box-Figuren.
2. Sichtbarkeitsfilter (serverseitige Sichtlinie/PVS) für Snapshots, um Wallhacks zu erschweren.
3. Lasttest: 10 gleichzeitige Clients in Ranked und 24 in Zombie Escape (Tickzeit, Bandbreite).
4. Bots: Granaten, bessere Positionierung.
5. Saisonwechsel (Reset/Soft-Reset der Wertung) und Ergebnisbildschirm-E2E.
6. Optional: WebGPU-Pfad, weitere Deko-Modelle (z. B. Poly Haven Modelle), Redis für mehrere Serverprozesse.
