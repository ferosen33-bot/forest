# Testplan

## Automatisiert

| Ebene | Werkzeug | Ort | Inhalt |
| --- | --- | --- | --- |
| Unit | Vitest | `packages/shared/test` | Bewegung (Determinismus, Wände, Stufen, Rampen, Headroom, Anti-Bhop), Waffen (Feuerrate, Rückstoß, Streuung, Schaden), Simulation (Runden, Bombe, Wirtschaft, Kauf, Lag Compensation, Speedhack-Schutz, Bots), Zombie Escape, Maps (Spawns, Löcher, Erreichbarkeit, Geschlossenheit), Wertung |
| Unit | Vitest | `apps/server/test/matchmaking.test.ts` | Matchmaking-Fenster, Balance, Sperren, Passwort-Hash, Namen, Rate-Limiter |
| Unit | Vitest | `apps/server/test/votes.test.ts` | Abstimmungen: nötige Stimmen, Gruppe allein wirft keinen Fremden raus, Einstimmigkeit, Zeitablauf, Weggang |
| Unit | Vitest | `apps/web/test/group.test.ts` | Einladungscode und -link, Gruppenverbindung, Ranked-Suche über Bildschirmwechsel |
| Unit | Vitest | `packages/shared/test/replay.test.ts`, `apps/web/test/replay.test.ts` | Aufzeichnung: gleiche Zustände wie im Match, Springen, Zeitlupe, Anhalten, Ablehnung nach Map-Umbau, Obergrenze auf dem Gerät |
| Integration | Vitest + echter Colyseus-Server | `apps/server/test/replays.test.ts`, `pgstore.test.ts` | Aufzeichnung entsteht beim Matchende, nur Beteiligte laden sie, keine Benutzer-IDs, Obergrenze in PostgreSQL |
| Integration | Vitest + echter Colyseus-Server | `apps/server/test/group.test.ts`, `rules.test.ts` | Gruppen (Einladung, Leiter, gemeinsame Suche, gemeinsamer Raum); Untätige, Rauswurf mit Rückkehrsperre, Auszeit, Aufgeben |
| Unit | Vitest | `packages/shared/test/curfew.test.ts` | SPERRSTUNDE: Trupps und Einstiege, Behälter erreichbar, Bohren, Verriegelung, Beutel, Infektion, Lärm nur für Infizierte, Taschenlampe, sechs Plätze, Fahrt des Zugs, früherer Zug bei vier Menschen, wandernde Reihenfolge; Fundstücke und Chancen, Rucksack, Bohren mit Timing, Rohrpost; alle Ereignisse und Lagen der Nacht; Werkzeuge, Stufen und Schrei der Infizierten; ganzes Match mit Bots |
| Unit | Vitest | `packages/shared/test/night.test.ts`, `apps/web/test/nightBook.test.ts` | SPERRSTUNDE: Aufträge, Ruf-Stufen, Abrechnung, Vitrine, 100 Nächte am Stück, kaputte Speicherstände; Speichern im Browser, Kistenmarken, „Noch eine Nacht“ startet die angekündigte Lage |
| Unit | Vitest | `packages/shared/test/shift.test.ts` | LETZTE SCHICHT: Kartenwahl ohne Doppelte, Wellen und Meer, bereit melden, Klettern über die Reling, Wirkung der Verbesserungen, am Boden liegen und aufhelfen, Abstimmung zum Sturm, Flut im Kellerdeck, über Bord, Einsätze, beide Bosse, Rettung |
| Unit | Vitest | `packages/shared/test/shiftBook.test.ts`, `apps/web/test/upgradeIcon.test.ts` | LETZTE SCHICHT: Schichtbuch (Bestmarken, Stufen, Ruf, Sammlung, kaputte Speicherstände); jede Verbesserung hat ein eigenes Zeichen |
| Unit | Vitest | `apps/web/test/packs.test.ts` | Pakete im fertigen Build: Netze, Bewegungen und Bilder wie vorher; Himmelslicht und Bergketten Byte für Byte gleich |
| Unit | Vitest | `apps/web/test/predict.test.ts` | Client-Vorhersage gegen echte Simulation mit Latenz, Korrektur, Munition |
| Unit | Vitest | `apps/web/test/netsim.test.ts` | Zwei Spieler über simulierte Leitungen (Verzögerung, Schwankung, Paketverlust): Trefferquote und Korrektur der eigenen Bewegung |
| Unit | Vitest | `apps/web/test/connection.test.ts` | Lesebestätigung, automatischer Wiederbeitritt, wann nicht neu beigetreten wird |
| Integration | Vitest + echter Colyseus-Server | `apps/server/test/server.test.ts` | REST-Auth, zwei Clients mit Snapshots/BOT-Auffüllung, Team-Chat-Privatsphäre, Reconnect (auch Abbruch mitten im Wiederverbinden, zweiter Tab), Sendepause bei stillstehender Seite, ZE-Serverliste/privat, Ranked-Sperren, Queue → Ready-Check → Match → Abbruch → Strafe → gespeichertes Ergebnis, Dodge-Sperre |
| Integration | Vitest + echter Colyseus-Server mit Arbeitsprozessen | `apps/server/test/pool.test.ts`, `poolServer.test.ts`, `poolGroup.test.ts` | Verteilung der Matches, Absturz eines oder aller Prozesse, geordnetes Beenden; dazu alle Tests aus `server.test.ts` und `group.test.ts` noch einmal mit zwei Arbeitsprozessen |
| Integration | Vitest + echter Colyseus-Server (auch mit Arbeitsprozessen und PostgreSQL) | `apps/server/test/social.test.ts`, `poolSocial.test.ts`, `friendScenario.ts` | Freundesliste: anfragen, annehmen, entfernen, blockieren, Grenzen; Status nur für Freunde; Einladung in die Gruppe und in eine laufende geschlossene Runde; direkt mitspielen; Ranked und Fremde ausgeschlossen; Gäste; Passwort geändert, Konto gelöscht |
| Integration | Vitest + echter Colyseus-Server | `apps/server/test/crew.test.ts` | SPERRSTUNDE und LETZTE SCHICHT online: Plätze, Trupps, Vertretung durch Bots, gemeinsames Laden, Ergebnis und Ruf je Konto, nächste Runde zusammen, Stufenwahl |
| Unit | Vitest | `apps/web/test/social.test.ts`, `friends.test.ts` | Freundesliste im Browser (Meldungen, Einladungen, Leitung neu aufbauen, dem Leiter folgen); „Mit Freunden“ ohne Server samt beiden Trupp-Modi |
| E2E | Playwright (Chromium, je zwei Browser) | `tests/e2e/crew.spec.ts` | Letzte Schicht mit einem Freund über den Server; Freundesliste vom Anfragen bis zum gemeinsamen Match; Sperrstunde ohne Server |
| Integration | Vitest + PostgreSQL | `apps/server/test/pgstore.test.ts` | Migration und kompletter Datenfluss (nur mit `DATABASE_URL_TEST`) |
| Integration | Vitest + echter Colyseus-Server (und PostgreSQL) | `apps/server/test/account.test.ts`, `accountScenario.ts` | Wiederherstellungscode, Passwort ändern und zurücksetzen, Daten herunterladen, Konto löschen (auch aus alten Matches), Aufräumen, Betreiberangaben, Reiter „Konten“ |
| Integration | Vitest + echter Colyseus-Server (und PostgreSQL) | `apps/server/test/moderation.test.ts`, `moderationScenario.ts` | Wortfilter für Chat und Namen (auch verschleiert, ohne harmlose Wörter zu treffen), Chat aus nach drei Verstößen, Meldung mit Chatverlauf, Chatsperre, neuer Name |
| Integration | Vitest + echter Colyseus-Server (und PostgreSQL) | `apps/server/test/errors.test.ts` | Fehlermeldungen: persönliche Angaben entfernt, Stelle im Quellcode, Annahmegrenze, Abhaken; Warnung bei alten oder fehlenden Sicherungen und wenig Platz; Ausfall der Datenbank am Match-Ende, ein dauerhaft fehlerhaftes Match |
| Unit | Vitest | `apps/web/test/errors.test.ts`, `mutes.test.ts` | Was der Browser meldet und was nicht (abgeschaltet, offline, Erweiterungen); Stummschaltungen bleiben nach dem Neuladen |
| E2E | Playwright (Chromium) | `tests/e2e/strike.spec.ts` | Starthinweis und Pflichtseiten, Konto (Code, Passwort vergessen/ändern, Download, Löschen), Menü, Einstellungen, Absturz im Spiel mit Meldung an die Prüf-Oberfläche, Training (Bewegung/Schießen/Kaufen), Sperrstunde (Einstieg über die Insel, Bohren, Stromausfall, Infektion, Zug, Abrechnung), Letzte Schicht (Tor auf der Insel, Karte wählen, bereit, Welle, Abstimmung, am Boden, Ergebnis, noch eine Schicht), Unranked online, 55 s stillstehende Seite und verlorene Sitzung, privater ZE-Server, Ranked-Gastsperre, Gruppe per Einladung, Aufzeichnung ansehen, Ranked 1v1 mit zwei Browsern, Ranked-Ergebnis nach Abbruch + Saisonwechsel über die Prüf-Oberfläche |
| Unit | Vitest | `packages/shared/test/controls.test.ts` | Terrarium: Schotts schließen und öffnen, halten Blick, Kugeln und Spieler auf, klemmen niemanden ein; Bewässerungsnebel mit Pause; Neustart je Runde; Übertragung; Bots öffnen ein Schott auf ihrem Weg |
| Unit | Vitest | `packages/shared/test/zeGates.test.ts` | Rolltore im Zombie-Modus: schließen und öffnen, Horde schlägt sie ein, durchbrochen bleibt offen bis zur nächsten Runde, Bots schließen das Tor hinter der Gruppe, ganze Runden nur mit Bots |
| Unit | Vitest | `packages/shared/test/holdPosts.test.ts` | Eckposten der Verteidiger auf jeder Bombenkarte, Verteilung und Blickrichtung, Nachladen hinter der Ecke, Stehenbleiben und Zielen bei gehörtem Gegner |
| Unit | Vitest | `apps/web/test/gardenHouses.test.ts` | Terrarium: eigene Hausformen nur dort, Scheibe hinter jeder Blende, nichts steht in Körperhöhe zu weit vor, sichtbare Größe von Trögen und Felsen gleich ihrer Kollision, Angriffswege durch Palmenhaus und Wüstenhaus, Spritzer der Wasserfälle |
| Unit | Vitest | `apps/web/test/terrarium.test.ts`, `places.test.ts` | Schottflügel schließen im Bild lückenlos und zeitgleich mit den Regeln, Magnetbahn fährt frei; jeder Ort jeder Map lässt sich zeichnen, alle Schilder vorhanden |
| Unit | Vitest | `packages/shared/test/hub.test.ts` | Insel: jede Station zu Fuß erreichbar, Schnellreise setzt frei auf den Boden, niemand wird verletzt, ins Wasser gefallen heißt zurück an Land, Sprungstrecke mit Zeit |
| Unit | Vitest | `packages/shared/test/items.test.ts`, `achievements.test.ts` | Kisten: gezogene gegen angezeigte Chancen (200.000 Kisten), Garantie, Doppeltes, Splitter, Nachschub; Grenzen der 18 Erfolge |
| Integration | Vitest + echter Colyseus-Server (und PostgreSQL) | `apps/server/test/hub.test.ts`, `items.test.ts`, `steam.test.ts` | Insel mit zwei Spielern und festen Plätzen; Kisten über HTTP, andere sehen nur, was man besitzt; Anmeldung über Steam mit nachgebildeter Antwort von Valve (gleichzeitig, falscher Schein, Löschen) |
| Unit | Vitest | `apps/web/test/island.test.ts`, `desktop.test.ts` | Gemeinsame Insel im Artefakt (Folgen, Verabschieden, Begrenzung fremder Angaben); Spielstanddatei des Windows-Programms |
| Unit | node --test | `desktop/test/config.test.cjs` (`cd desktop && npm test`) | Windows-Programm: `strike.json`, Dateizugriff nur im Spielordner, Inhaltsrichtlinie, Fenster- und Spielstanddatei, Steam (Name, Ticket, Erfolge, Einladung, Beitritt) mit einem Ersatz für Steam, gleiche Version wie das Spiel |
| Programmstart | GitHub Actions, `windows-latest` | `.github/workflows/strike-windows.yml` | baut das Windows-Programm, startet die fertige `PROJECT STRIKE.exe --selbsttest=<Ordner>`, geht vom Titelbild auf die Insel und fällt durch, wenn das Bild leer ist oder eine Datei fehlt; Bilder und Programm hängen am Lauf |
| Unit | Vitest | `packages/shared/test/dossier.test.ts` | Leute und Stufen: jede Figur ist genau eine Person, jeder Auftrag erfüllbar, Erfahrung je Modus, Stufen, Waffenstufen, Belohnungen, kaputte Speicherstände |
| Integration | Vitest (Arbeitsspeicher und PostgreSQL) | `apps/server/test/bookScenario.ts` (über `items.test.ts` und `pgstore.test.ts`) | Akte auf dem Server: jede Runde zählt einmal, Lohn landet im Nachschub, gleichzeitige Änderungen gehen nicht verloren |
| Unit | Vitest | `apps/web/test/roomWalls.test.ts`, `wallArt.test.ts` | Räume: Halle und Empore gehören zusammen, Nachbarn haben verschiedene Farben; Bilder hängen an einer Wand, davor ist frei, nichts überlappt |
| Bench | tsx | `packages/shared/scripts/movement-bench.ts` | reproduzierbarer Bewegungstest mit Soll-Werten |
| Map-Prüfung | tsx | `packages/shared/scripts/map-report.ts` | Brushes, Navigationsgitter, Build-Zeit, Validierung |

Ausführen:

```bash
npm test
DATABASE_URL_TEST=postgres://user:pass@localhost:5432/strike_test npx vitest run apps/server/test/pgstore.test.ts
npm run test:e2e          # baut den Client, startet den Server auf Port 2610 mit RANKED_TEAM_SIZE=1
npm run bench:movement
```

Hinweis zu E2E in Containern ohne GPU: Chromium rendert per SwiftShader (Software). Ist eine abweichende Playwright-Version
installiert, kann mit `STRIKE_CHROMIUM=/pfad/zu/chrome` ein vorhandenes Chromium genutzt werden.

## Manuell (vor einem Release auf echter Hardware)

1. **Leistung**: Leistungs-Overlay aktivieren (Einstellungen → HUD & Debug). Für jedes Profil auf jeder Map 60 s spielen und
   FPS, p99-Frametime, Draw Calls notieren. Ziel: Competitive ≥ 144 FPS auf Mittelklasse-GPU, Balanced ≥ 60 FPS.
2. **Netz**: Zwei Rechner, künstliche Latenz (z. B. `tc netem delay 80ms 20ms loss 2%`). Netz-Overlay beobachten:
   Vorhersagefehler, Korrekturen, Jitter. Treffer auf bewegte Ziele mit Debug-Overlay prüfen (grün = Client, rot = Server).
3. **Ranked 5v5** mit 10 echten Konten: Ready-Check, Halbzeit-Seitenwechsel, Reconnect innerhalb 2 min, Abbruch nach Frist,
   Rangänderung im Ergebnis, Eintrag in Verlauf/Statistik/Rangliste.
4. **Zombie Escape** mit ≥ 8 Spielern: alle Etappen aller drei Maps durchspielen, Tore/Schalter, Evakuierung, Kartenrotation.
5. **Audio** mit Kopfhörern: Richtung von Schritten/Schüssen, Verdeckung durch Wände, Lautstärkeregler.
6. **Steuerung**: Tastenbelegung inkl. Maustasten/Mausrad, Empfindlichkeit, Zoom-Empfindlichkeit, Vollbild.
7. **Browser**: aktuelle Chrome, Edge, Firefox, Safari (WebGL2, Pointer Lock, `unadjustedMovement` nur Chromium).
