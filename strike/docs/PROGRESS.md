# Fortschritt – ehrlicher Stand

Stand: 19.12.2026 · Branch `claude/festive-tesla-abmn6n`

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
| `npm test` (Vitest) | 271 bestanden, 2 übersprungen (die zwei PostgreSQL-Tests ohne `DATABASE_URL_TEST`) – Stand 21.12. nach ZE-Gruppengröße |
| `pgstore.test.ts` mit lokaler PostgreSQL 16 | 2/2 bestanden (19.12., inkl. Meldungen/Migration 002) |
| `npm run test:e2e` (Playwright, Chromium) | 10/10 bestanden (zuletzt 21.12. nach Voice-Chat, inkl. neuem Voice-Test; davor 18.12., inkl. neuem Freunde-Test mit Kanal-Nachbildung). Der Ranked-Test schlug zuvor in diesem Container auch **ohne** die neuen Änderungen fehl (3 von 3 Läufen): Zwei Software-WebGL-Seiten brauchen gleichzeitig ~20 s bis zum Spielbild (CPU-Profil: ~8 s natives Shader-Kompilieren, ~2 s Shader-Linking; Map-Aufbau < 0,3 s), die Wartezeit lag bei genau 20 s. Sie ist jetzt 60 s. Außerdem meldet der Ladebildschirm hängende Ladevorgänge jetzt mit Namen (`whenLoaded.test.ts`) |
| `npm run bench:movement` | 20/20 Prüfungen bestanden |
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
| Beschleunigung, Reibung, Counter-Strafe, Luftsteuerung | ✅ | `movement.test.ts`, Bewegungstest |
| Stand 18.12. – angelehnt an CS2: Air-Strafing (Kurven in der Luft durch Strafen + Maus, Zuwachs je Tick wie in der Source-Engine begrenzt); Bunnyhop-Grenze beim Absprung (≤ 1,1 × Laufgeschwindigkeit); Ausdauer: Sprung und Landung ermüden – nach der Landung kurz langsamer (Tiefpunkt 80 %, nach 0,31 s wieder 97 %), Dauersprünge werden niedriger (0,86 → 0,63 m), Waffen kurz nach der Landung noch ungenau; Treffer verlangsamen („Tagging“, 27 Schaden → 71 %, nach 0,58 s wieder 97 %; nicht bei Zombies); Duck-Spam macht Ducken langsamer (0,125 s → 0,47 s nach 4×). Zustand wird mit dem Server abgeglichen (Client-Vorhersage) | ✅ | `movement.test.ts` (Bhop-Grenze + niedrigere Folgesprünge, Air-Strafing ≥ 25° Kurve bei ≥ 95 % Tempo, Landung, Tagging, Duck-Spam), `weapons.test.ts` (Lande-Ungenauigkeit), `npm run bench:movement` (7 neue Messungen). Werte sind eigene Abstimmung, nicht aus CS2 kopiert; das Spielgefühl selbst ist nicht automatisiert bewertbar |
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
| Stand 19.12. – Ranked-Ablauf MR12 mit Verlängerung: bei 12:12 Verlängerung über 2 × 3 Runden (erste Mannschaft mit 16 bzw. 19 Siegen), Startgeld 12 500 für alle, keine Seitenwechsel zu Beginn, Seitenwechsel zur Hälfte jeder Verlängerung; nach höchstens 2 Verlängerungen Unentschieden (eigene Festlegung, `ROUND.overtimeMax`). Unranked/Training ohne Verlängerung. Wiederverbinden nach Seitenwechseln setzt das richtige Team (`sidesSwapped`) | ✅ | `sim.test.ts` (2 neue Tests: Verlängerung mit Geld/Seitenwechsel/Sieg; Unentschieden nach `overtimeMax` bzw. ohne Verlängerung). Ein komplettes 24-Runden-Match mit echten Spielern wurde nicht gespielt |
| Stand 19.12. – HUD: Rundennummer, „Verlängerung N“, pulsierender Matchball-Hinweis in der Teamfarbe, „Seitenwechsel/Halbzeit in N Runden“ | 🔎 / ✅ | Screenshot im Offline-Match (Matchball/Verlängerung dafür künstlich eingespeist); Matchball-Berechnung in `sim.test.ts` |
| Stand 19.12. – Signal-Ränge: 15 Ränge Rekrut → Operator → Vanguard → Spectre → Apex (je I–III), MMR-Schwellen 0/750/850 … 2350, Start 1000 = Operator I; eigene SVG-Embleme je Stufe (Silhouette, Stufenfarbe, Unterstufe als Winkel, Glanz/Leuchten animiert, Apex/Spectre mit drehendem Ring; reduzierte Bewegung wird respektiert); Rangleiter und Fortschrittsbalken zur nächsten Unterstufe (nur Prozent, kein exakter MMR-Wert) im Ranked-Menü; Embleme in Profil, Kontoleiste, Rangliste und Punktetafel; Ergebnisbildschirm mit Emblem vorher → nachher, Banner „Rangaufstieg/-abstieg/Rang freigeschaltet“ und animiertem Fortschritt | ✅ / 🔎 | `rating.test.ts` (3 neue Tests: Schwellen, Fortschritt, Zuordnung); alle 16 Embleme, Rangleiter, Fortschritt und Ergebnisbildschirm (mit künstlichem Ergebnis) per Screenshot geprüft; E2E Ranked weiterhin grün („Unplatziert“). Der Ergebnisbildschirm nach einem **echten** Ranked-Match wurde nicht im Bild geprüft |
| Ranked im Browser (Registrierung → Queue → Ready-Check → Match ohne Bots) | ✅ | E2E mit Teamgröße 1 (`RANKED_TEAM_SIZE=1`) |
| Ranked mit 10 echten Clients gleichzeitig | ✅ / 🟡 | Lasttest mit 10 (und 40) WebSocket-Clients über Warteschlange, Ready-Check und Match (siehe Deployment); mit echten Browsern über das Internet nicht getestet |
| Stand 21.12. – Saisons: Tabelle `seasons` + `season_results` (Migration 004), Saisonwechsel über die Prüf-Oberfläche (Reiter „Saison“, mit Bestätigung) bzw. `POST /api/admin/season/rollover`; archiviert den Endrang jedes registrierten Kontos mit Ranked-Matches, Soft-Reset 1000 + (Wertung − 1000) × 0,5, danach wieder Platzierungsspiele; bei laufenden Ranked-Matches nur mit `force` (sonst 409). Rangliste zeigt Saisonname und Start, Profil die vergangenen Saisons mit Emblem. Der Wechsel erfolgt **von Hand** (kein Zeitplan) | ✅ | `seasons.test.ts` (Soft-Reset, Speicher-Szenario, API inkl. 401/409), `pgstore.test.ts` (gleiches Szenario gegen PostgreSQL 16 in Docker: 4/4 bestanden), E2E „Ranked-Ergebnis nach Abbruch und Saisonwechsel“ |
| Stand 21.12. – Ergebnisbildschirm nach echtem Ranked-Match (zwei Browser, 1v1): Spieler B verlässt bewusst über das Pausenmenü → sofort Abbruch, A sieht „Sieg“, B mit Kennzeichnung „Abbruch“, „Platzierungsspiel 1/5“, „Ergebnis gespeichert.“; B sieht danach seine Sperre und „Abbrüche: 1“ | ✅ | E2E (gleicher Test). Ein regulär zu Ende gespieltes Ranked-Match (13 Runden) ist weiterhin nicht im E2E |
| Stand 21.12. – Grundkurs (Spielen → „Grundkurs (geführt)“): 11 Schritte in der Trainingsarena – Umsehen, Laufen, Springen, Ducken, Schleichen, Treffen, Stoppen vor dem Schuss (Treffer unter der Genauigkeitsgrenze der Waffe innerhalb 1,5 s nach schnellem Laufen), Kopftreffer, Nachladen, Ausrüstung kaufen, Granate werfen. Jeder Schritt wird am echten Spielzustand abgehakt (kein Weiter-Knopf); Hinweise nennen die eingestellten Tasten | ✅ / 🔎 | `tutorial.test.ts` (5 Tests: Gesamtdurchlauf, Winkelumbruch, Waffengrenze, Treffer nur im passenden Schritt); E2E „Grundkurs“ (erste 5 Schritte mit echten Tasten); alle 11 Schritte per Skript im Browser durchgespielt (Treffer, Kopftreffer, Kaufmenü, Granatwurf), 0 Seitenfehler |
| Stand 21.12. – Waffen-Skins (Loadouts → „Waffen-Skins“): 8 frei wählbare, rein kosmetische Muster (Stadt-, Wüsten-, Polartarn, Karbon, Signal mit leuchtenden Leiterbahnen, Tigerstreifen, Patina, Wabe), im Shader über die vorhandenen Waffentexturen gelegt (Objektraum, Originaldetails bleiben, fast schwarze Metallteile unverändert); drehende 3D-Vorschau; höchstens 8 Waffen. Online an den Server gesendet (`MSG.SKINS`, geprüft mit `sanitizeSkins`) und über die Spielerliste an die Figuren der Mitspieler verteilt. Kein Shop, keine Kisten, keine Währung | ✅ / 🔎 | `skins.test.ts` (2 Tests: Daten, Prüfung/Begrenzung), `server.test.ts` (Skins erscheinen bei Mitspielern, Unsinn verworfen, Zurücksetzen). Alle 9 Varianten in der Vorschau per Screenshot geprüft; im Spiel eigene Waffe (Ego-Ansicht) und eine Bot-Pistole mit gesetztem Skin im Bild geprüft. Mit zwei echten Online-Spielern nicht im Bild geprüft |
| Unranked: Join-in-Progress, Bot-Auffüllung (als BOT gekennzeichnet), Teambeschuss aus | ✅ | `server.test.ts`, `sim.test.ts`, E2E |
| Zombie Escape: Infektion, Mutterzombie, NPC-Horde (3 Typen), Etappen/Tore/Schalter, Evakuierung | ✅ | `zombie.test.ts` |
| Stand 21.12. – Zombie Escape überarbeitet: Zombie-Sprung (E), Runden-Mutationen (Sprinter-Welle, Kolosse, Nachschub, Raserei, Stromausfall mit Nebel), Letztes Gefecht, Checkpoint-Nachschub, Rundenauswertung, Mutterzombies erwachen am Zombie-Spawn, Schutzweste, Verwandlungsstarre, stärkerer Rückstoß + Verlangsamung, wachsende Horde; Client: Zombie-Sicht, Herzschlag/Warnrand, Lage-Anzeige, Sprung-/Erwachens-Anzeige, Zombie-Hände ohne Messer, Killfeed ohne Doppeleinträge | ✅ / 🔎 | `zombie.test.ts` (6 Tests: Sprung + Abklingzeit, Letztes Gefecht inkl. Vorhersage-Tempo, Mutationen, Checkpoint + Auswertung, Erwachen/Schutzweste/Verwandlung). Ein Test deckte auf, dass die Checkpoint-Heilung höhere Lebenspunkte gekappt hat (behoben). Bot-Messung (6 und 10 Bots, beide Maps, je 4 Runden): **vorher endeten alle Runden 3–6 s nach Infektionsbeginn in Etappe 0**, jetzt 20–83 s, meist Etappe 1. In reinen Bot-Runden gewinnen weiterhin immer die Zombies – Balance mit echten Spielern **nicht** getestet. HUD/Effekte per Screenshot geprüft |
| Stand 21.12. – Zombie-Escape-Balance: Bot-Überlebende folgen der Route und schießen in der Bewegung, weichen Zombies entlang der Route aus (statt in Ecken), bekämpfen Spielerzombies zuerst; Westen-Konter, Atempause nach Halte-Abschnitten, Schleusentor im Outbreak-Finale, Zombie-Respawns erst ab Abschnittsbeginn, Haltezonen/Spawns beider Maps entzerrt | ✅ / 🔎 | `zombie.test.ts` (8 Tests, neu: Atempause + Schleuse + Spawn-Reihenfolge, Ausweichen der Bots). **Gemessen, nur Bots** (Stärke 0,6; 6 und 10 Überlebende, je 6 Seeds × 4 Runden pro Map = 96 Runden): vorher 0 von 32 Runden gewonnen, Ø 45 s, Ø Etappe 0,91 → jetzt **46 von 96 (48 %)**, Ø 108 s, Ø Etappe 2,83 (Outbreak 27/48, Last Train 19/48). Mit 16 Überlebenden 8 von 24, mit 3 Überlebenden 2 von 16. Rechenzeit voller Bot-Runde: 124 → 260–330 µs/Tick (Outbreak, 10 Bots, bis zu ~40 Horden-Zombies; ≈ 2 % des 15,6-ms-Ticks). Die Werte schwanken je Seed stark; Balance mit echten Spielern weiterhin **nicht** getestet |
| Stand 21.12. – Maps: Kontaktschatten (weiche Abdunklung am Fuß jeder Wand, Kiste und Säule – Bodenstreifen, Wandstreifen, Eckstücke; Stärke je Thema) und Innendecken unter Dachplatten (Querträger, Lüftungskanal, Lichtpaneele im Raster mit schwachem Lichtfleck am Boden) auf allen 7 Maps; Verläufe im Shader berechnet, als Multiplikation im linearen Puffer mit sRGB-Ausgleich | ✅ / 🔎 | `dressing.test.ts` (17 Tests: deterministisch, Streifen flach/senkrecht und in der Map, Deckenteile über 2,55 m Kopfhöhe, ohne Details keine Decken). Vorher/Nachher-Screenshots auf DUSTFRONT, NEON, IRONWORKS (je 8 Blicke) und Decken auf IRONWORKS/FROSTLINE geprüft. **Gemessen** (SwiftShader, Spawn-Blick): IRONWORKS 199 → 207 Draw Calls, 542k → 555k Dreiecke; FROSTLINE 202 → 209, 933k → 946k. Bildrate auf echter GPU **nicht** gemessen |
| Stand 21.12. – Bots werfen Granaten: Wurfplanung mit der echten Granatenphysik (Steigung und Wurfart werden simuliert, bester Zündpunkt gewählt); Rauch tief in den Platz Richtung Verteidiger-Spawn, Blendgranate beim Betreten und beim Retake, Splitter-/Blendgranate auf zuletzt gesehene Gegner; Absprache im Team (ein Rauch je Platz, max. zwei Blitze), Ansage „Flash!“ – Bot-Mitspieler schauen weg, Rücksicht auf Menschen und Mitspieler im Gefecht, Abstand zum eigenen Splitterradius, Flucht vor scharfen Splittergranaten | ✅ / 🔎 | `bots.test.ts` (2 neue Tests: Wurfplanung trifft das Ziel ≤ 3,5 m und ist deterministisch; im Wettkampf-Match detonieren alle drei Arten, eigene Splitter treffen das eigene Team höchstens ¼ so stark wie den Gegner). **Gemessen** (4 Maps × 2 Seeds × 8 Runden, nur Bots): 50 Rauch, 36 Blend, 73 Splitter; Ø 1,0 m Abweichung vom Zielpunkt; Splitter 395 Schaden am Gegner, 0 am eigenen Team; Blendungen (Stärke > 0,3) 4 Gegner / 2 Mitspieler. Planung ≈ 1,1 ms je Wurf. **Offen:** Seitenbalance – Angreifer gewinnen mit und ohne Granaten ~85 % (54/63 bzw. 53/62), Verteidiger verlieren meist schon vor dem Legen |
| Stand 21.12. – Zombie Escape für kleine Gruppen: feste Horde-Anteile (Grundbestand, Etappenzuschlag, Welle) werden mit der Startgröße abgeschwächt (Faktor Startgröße/8, mindestens 0,4; `ZOMBIE.smallGroupFull/smallGroupMin`) | ✅ / 🔎 | `zombie.test.ts` (neu: gleiche Runde mit/ohne Abschwächung → kleinere Spitzen-Horde). **Gemessen, nur Bots** (Stärke 0,6; 2 Maps × 6 Seeds): 3–4 Überlebende vorher 13/96 (14 %) → **35/96 (36 %)**, Ø 104 s; 6/10 Überlebende 41/96 (43 %, vorher 46/96 – im Rahmen der Streuung); 16 Überlebende 15/48 (31 %). Mit echten Spielern **nicht** getestet |
| ZE-Serverbrowser: Liste, Map-Filter, Schnellbeitritt, privater Server (nicht gelistet), Beitritt per ID | ✅ / 🔎 | `server.test.ts`, E2E |
| Offline-Modi (Training, gegen Bots, ZE) im Browser | ✅ / 🔎 | E2E (Training), Screenshots |
| Mit Freunden im Claude-Artefakt (Host-Browser simuliert, Plattform-Kanal `room`/Presence, Lobby, Beitreten, Bots füllen auf, Wiederverbinden innerhalb 20 s) | ✅ / 🟡 | `friends.test.ts` (5 Tests: Beitritt, Eingaben bewegen den Spieler beim Host, Aussetzer/Wiederkehr, Paketgröße ≤ 4 KiB im vollen 5v5 – größtes 3,5 KB), E2E mit Kanal-Nachbildung (`?roommock`), Messung in zwei Browser-Tabs ohne 3D: 21 Snapshots/s, 400/400 Eingaben bestätigt, RTT 26 ms (0 ms Latenz) bzw. 155 ms (60 ms Latenz). **Nicht getestet: der echte Plattform-Kanal** (Latenz, Drosselung, Rechte von Gästen) – das geht nur im Artefakt mit zwei angemeldeten Personen |
| Zuschauen nach dem Tod | 🟡 | implementiert, nicht getestet |

## Inhalte

| Funktion | Status | Nachweis |
| --- | --- | --- |
| 4 Bomben-Maps (DUSTFRONT, IRONWORKS, NEON DISTRICT, FROSTLINE), je 2 Bombsites | ✅ | `maps.test.ts` (Spawns frei, keine Löcher, geschlossen, erreichbar) |
| 2 Zombie-Maps + Trainingsarena | ✅ | `maps.test.ts`, `zombie.test.ts` |
| Minimap | 🔎 | Screenshots |
| 13 Feuerwaffen + Messer + 3 Granaten (Splitter, Blend, Rauch) serverseitig | ✅ | `weapons.test.ts`, `sim.test.ts` |
| Charaktere: geriggte Körper (Quaternius Universal Base Characters, CC0, männlich/weiblich) mit Team-Kleidung und prozeduraler Ausrüstung (Weste, Helm, Stiefel …), Zombie-Varianten | 🔎 | Screenshots aller Teams/Varianten im Spiel und in einer Testszene, keine Konsolenfehler |
| Animationen (Quaternius Universal Animation Library 1+2, CC0): Idle/Gehen/Rennen/Ducken/Springen/Sterben, Ober-/Unterkörper getrennt, Beine drehen in Laufrichtung, Arme per IK an der Waffe, Blick nach oben/unten, Bombe legen, Zombie-Gang/-Angriff | 🔎 | Standbilder je Zustand; Kopfhöhe stehend/geduckt gegen die Hitbox gemessen (1,65/1,2 m vs. 1,66/1,2 m). Flüssigkeit der Bewegung nicht automatisiert bewertbar |
| Echte Texturen (Poly Haven, CC0) und HDRI-Himmel/Umgebungslicht für alle 7 Themes | 🔎 | Screenshots aller 7 Maps; Quellen in `CREDITS.md` |
| Waffenmodelle: 13 realistische texturierte Modelle (Sketchfab-Autoren, CC BY 4.0, Namensnennung in `CREDITS.md` und im Menü „Credits“), ein Atlas-Material je Waffe; Messer Quaternius (CC0) | 🔎 | Screenshot-Bogen aller 14 Waffen, Erste-Person-Bilder von 8 Waffen, keine Konsolenfehler; E2E prüft die Credits-Seite |
| Stand 18.12.: die fünf schwächsten Modelle ersetzt (Kestrel P9 → H&K USP, Mako MP → MP5, Ravager AR → AK-47 mit Holzschaft, Sentinel M7 → M4A1, Falcon Carbine → FAMAS) – vorher teils einfarbig ohne Textur; jetzt PBR-texturiert (Grundfarbe, Normalen, Rauheit/Metall), Atlas für die Ego-Ansicht mit 2048 px, 7–16k Dreiecke | 🔎 | Erste-Person-Screenshots aller fünf geprüft (Ausrichtung, Griff), keine Konsolenfehler; Credits-E2E angepasst. Auf echter GPU nicht angesehen |
| Map-Props: echte Modelle für alle Kisten (3 Varianten je nach Map-Thema), Fass-Gruppen (2 × 2 Ölfässer), Klimageräte und neu 13 Müllcontainer auf den 4 Bomben-Maps; Modelle füllen exakt die Kollisionsboxen (Fasshöhe dafür 1,2 → 0,92 m); ein Draw Call je Prop-Typ (Instancing); lädt ein Modell nicht, wird die Box gezeichnet (keine unsichtbaren Hindernisse) | 🔎 / ✅ | Kontrollbilder je Prop-Typ auf DUSTFRONT/IRONWORKS; `map-report` und `maps.test.ts` mit den neuen Kollisionen grün; `assets.test.ts` prüft die Prop-Dateien |
| Stand 18.12.: Gehwege mit Bordstein entlang der Gebäude auf DUSTFRONT, NEON, FROSTLINE und ZE Outbreak (12 cm hoch, mit Kollision, Stufe wird automatisch genommen; neue Textur „Concrete Pavement“, Poly Haven CC0); Straßenmobiliar (Hydrant, Mülltonne, Stromkasten, Pflanzkübel, Betonbarriere – Poly Haven CC0) wird automatisch an die Bordsteinkanten gestellt (36–40 je Map), jeweils mit Kollision in Modellgröße; Laternen als echtes Modell statt Kasten-Mast (Mast in der bisherigen Kollisionsbox); NEON etwas heller (Umgebungslicht 0,55 → 0,75) | 🔎 / ✅ | Nahaufnahmen auf DUSTFRONT und ZE Outbreak, Übersicht NEON; `streetFurniture.test.ts` (8 Tests): jeder Gegenstand hat genau eine Kollision in Modellgröße, berührt keine andere Kollision (30 cm Abstand), ≥ 5 m von Spawns, nicht auf Bombenplätzen; `maps.test.ts`/`facades.test.ts` grün. Auswirkung auf Bot-Wege nur über die Testläufe geprüft, auf echter GPU nicht angesehen |
| Fassaden: Gebäudeblöcke bekommen automatisch Fenster (Läden, Sprossen, Vorhänge, Gitter; nachts/abends teils beleuchtet), Türen, Rolltore, Fallrohre, Sockel, Gesimse und Holzbalken – je Map-Thema eigener Stil; nur Optik, aber nur dort, wo vor der Wand freier Raum ist; Shader-Verwitterung (großflächige Farbvariation gegen Kachelmuster, Schmutzkante unten) | 🔎 / ✅ | Kontrollbilder von 6 Maps (Training nur per Test geprüft); `facades.test.ts` (42 Tests): deterministisch, keine Überschneidung mit Kollisionen/Türen/Deko, alles innerhalb der Map, unter Kopfhöhe ≤ 20 cm Ausladung, jedes Teil an einer Wand (Dachaufbauten: auf einem freigegebenen Dach) |
| Ladenschilder: Tafeln über Ladentüren und Rolltoren mit erfundenen Namen je Map-Thema (Leuchtschrift auf NEON mit Bloom, gemalte/verwitterte Schilder auf Outbreak und Wüste, Behördenschilder auf FROSTLINE, Schablonenschrift auf Industrie); Schrift-Atlas zur Laufzeit gezeichnet, ≤ 2 Draw Calls | 🔎 / ✅ | Nahaufnahmen auf NEON, DUSTFRONT, ZE Outbreak, FROSTLINE, IRONWORKS; `facades.test.ts`: Schriftfeld liegt direkt vor einer Tafel (2 cm dahinter Tafel, 2 cm davor frei), nicht breiter als die Tafel, deterministisch |
| Dachkanten: Gesimse unter der Dachkante, Brüstungen mit Abdeckung entlang freier Dachränder (in Wandmaterial und -farbe), Dachaufbauten (Klimageräte, Wassertanks, Lüfter, Antennen, Luken, Oberlichter, Dachventilatoren) je Stil | 🔎 / ✅ | Luftbilder auf DUSTFRONT, NEON, ZE Outbreak; `facades.test.ts`: Teile nur auf Dächern, die laut Navigationsraster kein Spieler erreicht, und über der höchsten möglichen Augenhöhe (höchster erreichbarer Boden + 1,75 m + Sprunghöhe) – damit verdecken die kollisionsfreien Teile keine Sichtlinie zwischen Spielern; keine Überschneidung mit Kollisionen, alles innerhalb der Map. Kugeln/Granaten, die über die Dächer fliegen, gehen durch die Aufbauten hindurch (nur Optik) |
| Rettungshubschrauber (ZE Outbreak): echtes Modell (CC BY 4.0, blueskinrulez) statt Kästen, Hauptrotor dreht sich passend zum Rotorgeräusch; Kollision aus Kabine, Heckausleger und Leitwerk (vorher ein Kasten); neu ausgerichtet, damit Heck und Rotor zwischen die Wände des Landeplatzes passen; lädt das Modell nicht, bleibt die Ersatzform in Kollisionsmaßen | 🔎 / ✅ | Bilder aus 5 Blickwinkeln; `vehicle.test.ts`: Kollision = Modellmaße aus der Konvertierung, 3 Kollisionskörper, Rotorkreis stößt nirgends an; `maps.test.ts`/`emitters.test.ts` weiterhin grün |
| Decals: Ölflecken, Nässe, Risse, Kanaldeckel, Schmutz, Reifenspuren, Sandverwehungen/Schneereste am Wandfuß, Plakate (fiktive Veranstaltungen), Graffiti und Hausnummern; Motive zur Laufzeit gezeichnet (keine Dateien), 1 Draw Call | 🔎 / ✅ | Nahaufnahmen auf DUSTFRONT, IRONWORKS, NEON, FROSTLINE, ZE Outbreak; `decals.test.ts` (21 Tests): Bodendecals 3–12 mm über freier Fläche, Wanddecals vollflächig an einer Wand und davor frei, deterministisch |
| Stand 19.12. – Near-Future-Stil (~2040) auf den Bomben-Maps: Sandstein/Ziegel werden zu hellem Sichtbeton bzw. neutralem dunklem Beton (nur Materialien mit ähnlicher Durchschlagsfestigkeit getauscht, Putz bleibt); Fassaden mit durchgehenden Glasbändern (Vorhangfassade mit Metallprofilen), vertikalen Lamellen, Lichtbändern, LED-Linien unter der Dachkante und an Ecken (Akzentfarbe je Map); Fenster mit Metallrahmen statt Holzläden (außer Ruinen-Thema) | 🔎 / ✅ | Ansichten von Spawns und Bombenplätzen auf allen 4 Bomben-Maps; `facades.test.ts` weiterhin grün (Glasband-Rahmen in der Freiraum-Prüfung; ein Testfehler auf FROSTLINE dadurch gefunden und behoben). Auf echter GPU nicht angesehen |
| Stand 19.12. – Holo-Markierungen an den Bombenplätzen: leuchtendes Bodenemblem mit Platzbuchstabe, gestrichelte Zonenkontur (Cyan), orange Eckwinkel, schwebende Holo-Tafel mit Projektorstrahl (flackert leicht); prozedural gezeichnet, keine Dateien | 🔎 | Screenshots an beiden Plätzen aller 4 Bomben-Maps |
| Stand 21.12. – Bodendetails (`ground.ts`, nur Optik): Gras-/Unkrautbüschel an Wandfüßen und Bordsteinen (Farbe/Dichte je Thema, ≤ 0,45 m, wiegen im Wind, 1 Draw Call), unregelmäßige spiegelnde Pfützen mit nassem Rand auf freiem Boden unter freiem Himmel (NEON, Outbreak, wenige auf IRONWORKS; die festen Pfützen von NEON ebenso), Schneeverwehungen an Hauswänden auf FROSTLINE (≤ 0,42 m, nicht vor Türen). Anzahl bei voller Effektstufe: DUSTFRONT 794 Büschel, IRONWORKS 442 / 3 Pfützen, NEON 340 / 9, FROSTLINE 131 Büschel / 82 Verwehungen, Outbreak 1668 / 10, Last Train 266 / 1; weniger bei niedriger Stufe | ✅ / 🔎 | `ground.test.ts` (9 Tests: deterministisch, nichts in festen Körpern, Verwehungen nicht vor Türen, Thema bestimmt die Details, Effektstufe senkt die Anzahl); Kontrollbilder DUSTFRONT/NEON/FROSTLINE (SwiftShader). Gefunden und behoben: `envMapIntensity` wirkt bei `scene.environment` nicht – Pfützen bekommen die Umgebung jetzt als eigene envMap. Bildrate auf echter GPU nicht gemessen |
| Stand 21.12. – Innenleben: `furnishInteriors()` stellt Regale (mit Kartons), Spinde und Werkbänke an die Innenwände überdachter Räume – nur wo dahinter auf ganzer Breite Wand ist, der Raum ≥ 5 m tief ist, davor 0,9 m frei bleiben, ≥ 6 m von Spawns, nicht auf Bombenplätzen; Kollision = Darstellungsgröße. DUSTFRONT 24, IRONWORKS 30, NEON 48, FROSTLINE 67, Outbreak 30, Last Train 9 | ✅ / 🔎 | `interiors.test.ts` (12 Tests: genau eine Kollision je Gegenstand, Wand dahinter, Dach darüber, Abstand zu Spawns, nicht auf Bombenplätzen, Platz davor); `maps.test.ts` (Erreichbarkeit/Navigation) grün; Kontrollbilder DUSTFRONT B-Tunnel, IRONWORKS Halle A. Werkzeugkiste und Kabelrolle auf den Werkbänken ragen 20–25 cm über die Kollision (Kugeln gehen dort durch) |
| Stand 21.12. – Geparkte Autos als Deckung: Limousine (offene Motorhaube) und Transporter (Sketchfab, CC BY 4.0, Credits im Spiel); `parkVehicles()` stellt je Map bis zu 4 parallel an die Bordsteinkante – nur wo daneben mindestens 4 m Straße frei bleiben, ≥ 9 m von Spawns, nicht auf/an Bombenplätzen, mit Abstand zu Wänden, Türen und Rampen. DUSTFRONT, NEON, FROSTLINE je 4 (IRONWORKS hat keine Gehwege → keine Autos). Kollision: 5 Boxen je Fahrzeug entlang der Modell-Silhouette (`CAR_PARTS`); ohne Modell werden genau diese Boxen gezeichnet | ✅ / 🔎 | `vehicle.test.ts` (+5 Tests): kein Körper ragt über das Modellprofil hinaus (Höhe/Breite je 1/24 der Länge, aus den Dreiecken abgetastet), Modell überall bis auf ≤ 0,25 m abgedeckt, Autos auf der Straße ohne Überschneidung mit anderer Geometrie; `maps.test.ts` (Erreichbarkeit) grün. Der Treffer-Test in `sim.test.ts` stand genau hinter dem neuen Transporter in Mid und wurde auf die freie Fahrspur verlegt (x 3 → −2). Kontrollbilder DUSTFRONT/FROSTLINE (SwiftShader); Auswirkung auf Bot-Wege nur über die Testläufe geprüft |
| Stand 19.12. – Straßenmobiliar: Laternen jetzt prozedurale Lichtstelen mit LED-Ring (das bisherige Laternenmodell „Street Lamp 01“ entfernt, Credits angepasst); Pflanzkübel mit prozeduraler Buchsbaumhecke (ein Versuch mit einem Poly-Haven-Busch wurde verworfen: zu licht, Blätter nach Vereinfachung zerstört) | 🔎 | Nahaufnahmen auf DUSTFRONT; `streetFurniture.test.ts` grün |
| Waffendateien: Mündungspunkt vorhanden und vorne, Texturen vorhanden, keine Tangenten-Attribute (verursachten NaN-Bildfehler) | ✅ | `apps/web/test/assets.test.ts` (14 Waffen). Anlass: Version vom 16.12. hatte den Mündungspunkt verloren (Mündungsfeuer/Leuchtspur am Griff) |
| Ego-Ansicht mit echten Armen: Arme des Spielermodells (Team-Ärmel), Handschuh ab dem Handgelenk mit glatter Bündchen-Kante (Shader), Zwei-Knochen-IK an Griff und Handschutz, eigene Haltung für Pistole/Messer/Granate | 🔎 | Erste-Person-Bilder von 11 Waffen + Messer + Granate, keine Konsolenfehler. Haltung per Augenmaß eingestellt |
| Treffer-Reaktion der Figuren (Oberkörper/Kopf zucken je nach Schussrichtung und Schaden) | 🔎 | Im Browser gemessen: Kopftreffer neigt Oberkörper ~13°, Kopf ~27°, nach 1 s wieder in Ruhe. Im Match nur über E2E-Lauf ohne Fehler, nicht als Bild |
| Viewmodel: Feder-Rückstoß mit Überschwingen, Hülsenauswurf, Nachlade-Animation (Magazin raus/rein), Landen/Wechsel einfedern, Kamera-Punch (rein visuell) | 🔎 | Standbilder; das Bewegungsgefühl lässt sich automatisiert nicht bewerten |
| Räumliches Audio mit echten Aufnahmen (CC0): Schüsse je Waffe in Nah-/Fernvariante, Nachladen, Ziehen, Leerklicken, Schritte je Untergrund; Rest synthetisch | 🔎 | Im Browser geprüft: alle 41 MP3-Dateien laden (HTTP 200) und dekodieren mit exakter Sprite-Länge. **Wie es klingt, ist nicht automatisiert prüfbar** |
| Schuss-Sounddesign: Aufnahme + Tiefton-/Knall-Schichten, EQ, Slapback, Sättigung je Waffenklasse; Nachhall je Map (prozedurale Impulsantwort) | 🔎 | Spektralanalyse: vorher <1 % Energie unter 120 Hz und Stille nach 10 ms, jetzt z. B. Ravager 58 % unter 120 Hz, Ausklang 0,2–0,5 s. Klangeindruck nur per Gehör beurteilbar |
| Umgebungsatmo je Map: CC0-Aufnahmen (Wind, Außenluft, Vögel, fernen Verkehr, Stadtbrummen) als nahtlose Schleifen in Stereo, prozedurales Windpfeifen mit Böen, zufällige räumliche Einzelgeräusche (Möwen am Hafen, ferne Sirenen, Drones in der Quarantänezone); unter Dächern gedämpft (Raumerkennung per Strahlen); eigener Regler „Umgebung“ | 🔎 / ✅ | Headless-Chromium mit Analyser an der Ausgabe: Atmo hörbar auf DUSTFRONT, FROSTLINE, NEON, IRONWORKS, ZE Outbreak (Median ≈ −37 bis −41 dBFS bei 70 %), Regler auf 0 ⇒ −120 dBFS; Möwen/Sirenen/Drones werden ausgelöst. Schleifennaht nach MP3-Dekodierung ohne Sprung (mit und ohne Encoder-Verzögerung). `ambience.test.ts` (9 Tests): Presets/Dateien vollständig, Raumerkennung (Feld ≈ 0, Raum > 0,9, Gasse ohne Dach und Gitterdach draußen, überdachter ZE-Start drinnen). **Klangeindruck nur per Gehör beurteilbar** |
| Klangquellen an Map-Objekten: Klimageräte (Lüfter + Kompressor, CC0), Neonschilder (Netzbrummen + Knistern, prozedural), Radar (Motor), Rohre (Strömung + zufällige Dampfstöße am nächstgelegenen Rohrpunkt), Rettungshubschrauber (Rotor im Takt der sichtbaren Drehung + Turbine); nur die 6 nächsten in Hörweite aktiv, verdeckt = dumpf | 🔎 / ✅ | Headless mit Teleport neben die Quelle: Klimagerät (DUSTFRONT), Radar (FROSTLINE), Dampfrohre (IRONWORKS), Hubschrauber (ZE Outbreak) werden aktiv, nah +4 bis +5 dB gegenüber 60 m entfernt; Neonschild aktiv (NEON). `emitters.test.ts` (8 Tests): jede Quelle sitzt an einem Deko-Objekt, Anzahl je Map, Rohrpunkt, Auswahl/Hörweite, Klimageräte von begehbarem Boden erreichbar. **Klang nur per Gehör beurteilbar** |
| Stand 21.12. – Hall nach Raumgröße und Material (`acoustics.ts`): 20 Strahlen vom Ohr messen Wandabstände, Decke und Wandmaterial; Nachhallzeit nach Sabine (T60 ≈ 0,04·l/α, offene Richtungen absorbieren voll, Grundabsorption 0,14, begrenzt auf 0,25–1,8 s), Klangfarbe nach Material (Schnee dumpf, Metall hell), frühe Reflexionen aus den gemessenen Abständen. Der neue Innenhall wird in einem zweiten Faltungshall aufgebaut und in ~0,4 s übergeblendet; Neuaufbau nur bei hörbarem Unterschied. Verdeckung abgestuft statt an/aus: durch Wände nach Dicke × Dämmung des Materials (Beton viel, Blech/Glas wenig, Gitter kaum), um Kanten/über niedrige Hindernisse als Beugung nur leicht gedämpft | ✅ / 🔎 | `acoustics.test.ts` (8 Tests mit erzeugten Räumen: großer Raum hallt länger und mit späteren Reflexionen, Schnee kürzer/dumpfer als Beton, Metall heller, im Freien kurz, kleine Bewegungen bauen nichts neu auf, Beton dämpft stärker als Blech, Pfeiler/niedrige Mauer = Beugung, Gitter fast ungedämpft). Gemessene Werte auf den Maps: DUSTFRONT B-Tunnel 1,6 s, Connector 1,23 s, IRONWORKS Halle A 1,8 s (Grenze), Maschinenraum 1,16 s, FROSTLINE Generatorraum 1,0 s. Im Browser (Chromium, Web Audio läuft) ohne Fehler geprüft: Wand zwischen Hörer und Quelle → Tiefpass 260 Hz / Pegel 0,15, freie Linie ungedämpft, Raumwechsel blendet über. **Gehört** wurde es in dieser Umgebung nicht (kein Audioausgang) |
| Innenraumhall: kurzer, heller Hall mit dichten frühen Reflexionen, überblendet mit dem Außenhall nach der Raumerkennung | 🔎 | Am überdachten Start von ZE Outbreak gemessen: Raumerkennung 0,85 ⇒ Innenhall 0,77, Außenhall 0,29, Atmo-Tiefpass ≈ 1 kHz, Atmo −8 dB. Behoben: In der ersten Atmo-Version lief die Raumerkennung wegen einer Einheitenverwechslung (s/ms) erst nach 200 s – jetzt im E2E-Training abgesichert (Test schlägt mit dem alten Fehler nachweislich fehl) |

## UI

| Funktion | Status | Nachweis |
| --- | --- | --- |
| Hauptmenü mit allen Punkten (Spielen, Ranked, Unranked, ZE, Loadouts, Profil, Rangliste, Statistiken, Einstellungen, Serverliste, Credits, Beenden) | ✅ | E2E (jeder Bereich öffnet und schließt) |
| Stand 19.12. – Eigene Identität: Teams RAVEN (Angreifer, Signal-Orange) und AEGIS (Verteidiger, Cyan), Logo-Zeichen und Wortmarke (SVG), Schriften Chakra Petch (Anzeige) und Inter (Text) lokal eingebunden (SIL OFL 1.1, in Credits), Glas-/Fasen-Stil in Menü und HUD, kompaktes Menü bei niedriger Fensterhöhe | 🔎 / ✅ | Screenshots Menü/Spielen/HUD/Punktetafel; E2E 9/9 |
| Stand 19.12. – Bombe gut sichtbar: eigenes Bombenmodell (Display, Lauflicht, LED), getragen sichtbar auf dem Rücken des Trägers; liegend/gelegt mit Lichtsäule, Bodenring und Pulsring, Piepton lässt LED/Licht blinken; Farbe orange (liegt), rot (gelegt), cyan (wird entschärft/entschärft). Bildschirm-Marker „BOMBE“ mit Randführung: Angreifer und Zuschauer sehen die genaue Position; Verteidiger sehen eine liegende Bombe **nicht** (auch keine Lichtsäule) und bei gelegter Bombe nur „PLATZ A/B“ in der Platzmitte. HUD: gelegt-Timer mit Platzbuchstabe, Fortschrittsanzeige „Bombe wird gelegt/entschärft · NN %“ | 🔎 | Screenshots mit künstlichem Bombenzustand (Nähe/Ferne, beide Teams, getragene Bombe). Die HUD-Anzeigen beim **echten** Legen/Entschärfen wurden nicht im Bild geprüft. Hinweis: Der Server schickt die Bombenposition weiterhin an alle Clients – die Verteidiger-Einschränkung ist nur Darstellung, kein Schutz gegen manipulierte Clients |
| Beenden | 🔎 | Browser können ihren Tab nicht selbst schließen – Hinweistext statt Scheinfunktion |
| Credits (Autoren und Lizenzen der Assets, CC-BY-Namensnennung) | ✅ | E2E (13 Waffen-Einträge) |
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
| Stand 19.12. – Sichtbarkeitsfilter gegen Wallhacks (Online-Bombenmodi): Gegner werden nur übertragen, wenn sie für den Spieler oder sein Team möglicherweise sichtbar sind (Vorlauf 0,25 s, Peek ±0,65 m, Haltezeit 0,6 s) oder hörbar sind; gegnerische Schritte nur in Hörweite; Träger/Lage der nicht gelegten Bombe für Verteidiger nur bei Sichtkontakt; Client versteckt ausgeblendete Gegner statt sie zu löschen | ✅ / 🔎 | `visibility.test.ts` (7 Tests: Wand blockiert, Haltezeit, Hören/Tote, Vorlauf/Peek an Testwand, Bombe, ohne Option unverändert, Messung **0,38 ms je Snapshot** bei 5v5), `anticheat.test.ts` (Schritt-Filter); E2E Online-Unranked mit Filter grün. Ob in echten Matches nie ein Gegner sichtbar „aufploppt“, wurde nicht mit Menschen getestet |
| Stand 19.12. – Aim-Analyse (Kopfschussquote, Reaktionszeit, Snap-Kopftreffer, Treffer auf nie übertragene Ziele) → automatische Meldung zur Prüfung ab Wert 60, **keine automatische Sperre** | ✅ | `anticheat.test.ts`: menschenähnliche Testdaten bleiben unter der Schwelle, Aimbot-artige (60 ms, 95 % Kopf, Snaps) darüber, zu wenig Daten → kein Urteil, Granaten/Messer zählen nicht; Bot-Match 6 min zusammengefasst: 34 % Kopf, Reaktions-Median 656 ms (75 Messungen), Wert 0. Schwellen **nicht** an echten Spielerdaten kalibriert |
| Stand 21.12. – Prüf-Oberfläche für Meldungen (`…/#admin`, nur mit `ADMIN_TOKEN` am Server): Meldungen je Konto mit Kennzahlen, bestätigen/verwerfen/wieder öffnen mit Notiz, Ranked-Sperre 24 h/7 Tage setzen und aufheben, Reiter „Kalibrierung“ (Treffer/Fehlalarme/Übersehene je Schwelle aus geprüften Fällen) | ✅ | `admin.test.ts` (2 Tests: Zugriff nur mit Token, Prüfstatus und Filter, Sperre greift in der Ranked-Warteschlange und lässt sich aufheben, Kalibrierungstabelle), `pgstore.test.ts` gegen echtes PostgreSQL 16 (Docker) inkl. Migration 003 – 3/3, E2E „Prüf-Oberfläche“ (echte Spieler-Meldung über WebSocket, falsches Token abgewiesen, bestätigen, sperren, aufheben, Kalibrierung) |
| Stand 21.12. – Kalibrierwerkzeug `npm run aim-calibrate -w @strike/server`: Bot-Matches, in denen einzelne Bots eine simulierte Zielhilfe steuern (rage 0 ms, schnell 90 ms, „menschlich“ 170 ms mit begrenzter Drehung) | ✅ / 🟡 | **Gemessen** (4 Matches à 30 min, 28 ehrliche Bots, je 4 pro Zielhilfe-Art): ehrliche Bots max. Wert 7 (0 Fehlalarme); rage Median 35 / max 65 (1 von 4 ≥ 60), schnell max 43, „menschlich“ 0. Bei Schwelle 20: 6 von 12 erkannt, 0 Fehlalarme; bei 60: 1 von 12. Ursache: in einem Match erreicht kaum ein Spieler 15 Kills (Mindestmenge für die Kopfschussquote). **Schwelle bewusst nicht geändert** – Bots sind keine Menschen; die Entscheidung braucht geprüfte echte Fälle (Reiter „Kalibrierung“). Sinnvoller nächster Schritt: Kennzahlen je Konto über mehrere Matches sammeln |
| Stand 19.12. – Spieler melden (Ergebnisbildschirm online; Gründe Zielhilfe/Wallhack/Sabotage/Beleidigung; keine Selbst-, Bot- oder Doppelmeldung; Rückmeldung vom Server), Speicherung in `reports`, Betreiber-Abruf `GET /api/admin/reports` nur mit `ADMIN_TOKEN` | ✅ / 🔎 | `server.test.ts` (Meldung gespeichert, 4 Ablehnungen, Endpunkt ohne Token nicht vorhanden), `pgstore.test.ts` mit lokaler PostgreSQL 16 (2/2); Knöpfe per Screenshot. Eine Prüf-Oberfläche für Betreiber gibt es nicht (nur JSON-Endpunkt) |
| Stand 21.12. – Team-Sprachchat (WebRTC, Signalisierung nur innerhalb des Teams über den Gameserver, Push-to-Talk V / Sprachaktivierung / aus, Klangkette mit Rauschunterdrückung, Opus 40 kbit/s + FEC, Sprechanzeige unter der Minimap, Stummschalten im Pausenmenü, Mikrofontest in den Einstellungen, TURN mit zeitlich begrenzten Zugangsdaten optional) | ✅ / 🔎 | `voice.test.ts` (Server: ICE/TURN-HMAC, Signalprüfung, Partnerregeln; Web: Opus-SDP – fand einen echten Fehler beim Einfügen der fmtp-Zeile), `server.test.ts` (Weiterleitung nur ans Team, Gegner erhält nichts, ungültige Signale verworfen, Partnerliste nach Teamwechsel), E2E mit zwei Chromium und Test-Mikrofon (Verbindung, Senden mit V, Sprechanzeige beim Partner, Opus mit FEC, gemessen **35 kbit/s** beim Sprechen / **1,4 kbit/s** still, Stummschalten). Klangqualität mit echten Mikrofonen und Verbindungen über das Internet/NAT **nicht** getestet; ohne TURN-Server kann Voice hinter strengen Firewalls scheitern |
| Vollständiger Schutz vor Wallhacks/Aimbots | ❌ | wird ausdrücklich **nicht** behauptet – Grenzen siehe ARCHITEKTUR.md |
| Redis / horizontale Skalierung | ❌ | ein Serverprozess |

## Grafik & Performance

| Funktion | Status | Nachweis |
| --- | --- | --- |
| PBR, Schatten, SSAO, Bloom, Tonemapping, SMAA, Nebel, Himmel/Umgebung | 🔎 | Screenshot Ultra (keine Fehler in der Konsole) |
| Profile Competitive/Balanced/Ultra, Renderauflösung, dynamische Auflösung, FPS-Limit | 🔎 / 🟡 | Profile im Browser geladen; dynamische Auflösung nicht gemessen |
| WebGPU | ❌ | nur WebGL2 (Begründung in ARCHITEKTUR.md) |
| Leistungs-/Netz-Overlay (FPS, Frametime p99, Draw Calls, Dreiecke, Ping, Jitter, Vorhersagefehler) | 🔎 | Screenshots |
| Stand 21.12. – **Leistungstest** (Spielen → „Leistungstest“): feste Kamerafahrt durch DUSTFRONT, IRONWORKS, NEON oder FROSTLINE (T-Spawn → beide Bombenplätze → CT-Spawn, aus dem Bot-Navigationsraster, geglättet ohne Wanddurchgang), währenddessen läuft ein 5-gegen-5-Bot-Match; nach 3 s Aufwärmen werden 30–60 s lang alle Bildzeiten ungedrosselt protokolliert. Ergebnis: Ø FPS, 1 % low, p99/max Bildzeit, Ø Draw Calls/Dreiecke/Renderauflösung, GPU-Name, Profil; Text zum Kopieren, die letzten 10 Ergebnisse im Browser gespeichert. Der Zuschauer ist kein Spieler (Team 0), die Bots sind als BOT gekennzeichnet | ✅ / 🔎 | `benchmark.test.ts` (5 Tests: Pfad je Map > 80 m, Abschnitte < 3 m, < 2 % der Abschnitte ohne Sichtlinie, Dauer 30–60 s; Statistik). Im Browser durchgelaufen (SwiftShader): Ergebnis erscheint, „Zurück zum Menü“ funktioniert, keine Seitenfehler. **Die FPS-Werte hier sind wertlos (Software-Rendering, ~2 FPS) – echte Zahlen kann nur ein Lauf auf eigener Hardware liefern** |
| Stand 21.12. – Detailstufe für Figuren (`render/lod.ts`): bis 25 m jedes Bild animiert, bis 50 m jedes 2., darüber jedes 3., außerhalb des Sichtkegels jedes 6. Bild (übersprungene Zeit wird nachgeholt, Figuren gestaffelt; Tod und erster Schuss sofort); ab 38 m wirft eine Figur samt Waffe keinen Schatten mehr. Position und Blickrichtung laufen weiter jedes Bild | ✅ / 🔎 | `lod.test.ts` (4 Tests). **Gemessen** mit dem Leistungstest (IRONWORKS, SwiftShader, gleiche Fahrt): ohne Detailstufe Ø 177 Draw Calls / 555k Dreiecke, mit **Ø 152 / 360k** (der Rückgang stammt vor allem aus dem Schattenpass). Die Bildrate (1,8 vs. 1,9–2,0 FPS) ist in SwiftShader nicht aussagekräftig; die CPU-Ersparnis beim Animieren ist nicht separat gemessen |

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

Stand 16.12. (gleiches Skript, Bots im Bild): Figuren sind jetzt Skinned Meshes (Körper, Augen, Brauen,
Ausrüstung = 4 Draw Calls je Figur statt ~13), Waffen ein Atlas-Material (1 Draw Call): **DUSTFRONT 150,
ZE Outbreak 109** Draw Calls (vorher 319 bzw. 245). Die übrigen Maps wurden dabei nicht neu gemessen.

Stand 17.12. (gleiches Skript, mit Prop-Modellen per Instancing): **DUSTFRONT 143, IRONWORKS 127, NEON DISTRICT 95,
FROSTLINE 126** Draw Calls (DUSTFRONT vorher 150) bei 0,29–0,38 Mio. Dreiecken.

Stand 17.12., mit Fassaden (gleiches Skript; Wert ohne Fassaden in Klammern, direkt davor gemessen):
**DUSTFRONT 150 (143), IRONWORKS 140 (127), NEON DISTRICT 109 (95), FROSTLINE 139 (126)** Draw Calls;
Dreiecke 0,60 (0,38) / 0,48 (0,38) / 0,54 (0,32) / 0,43 (0,29) Mio. (Hauptbild + Schattenpass). Die Fassaden
kosten also 7–14 Draw Calls und 0,1–0,23 Mio. Dreiecke; bei Detailstufe < 0,5 entfallen Lamellen, Sprossen und Gitter.
Mit Decals: DUSTFRONT 152, IRONWORKS 142, NEON DISTRICT 111, FROSTLINE 141 Draw Calls (+2), Dreiecke praktisch unverändert.
Mit Ladenschildern, Brüstungen und Dachaufbauten (gleiches Skript): DUSTFRONT 163, IRONWORKS 146, NEON DISTRICT 119,
FROSTLINE 145, ZE Outbreak 129 Draw Calls; Dreiecke 0,66 / 0,51 / 0,59 / 0,48 / 0,54 Mio. Die Brüstungen nutzen das
Material der Wand darunter – das kostet je Wandmaterial einen Draw Call (plus Schattenpass); die Schilder 1–2.

Stand 19.12. nach dem Near-Future-Umbau (Leistungs-Overlay, Startposition, SwiftShader – FPS bedeutungslos):
**DUSTFRONT 227 Draw Calls / 1,22 Mio. Dreiecke** (direkt davor 221 / 1,58 Mio.), IRONWORKS 200 / 0,54 Mio.,
NEON DISTRICT 196 / 1,19 Mio., FROSTLINE 201 / 0,93 Mio. Diese Overlay-Werte sind mit den älteren Tabellen oben
nicht direkt vergleichbar (anderes Messverfahren und andere Kameraposition).

**FPS auf einer echten Grafikkarte wurden weiterhin nicht gemessen.** Hier gibt es keine GPU. Bitte auf
eigener Hardware das Leistungs-Overlay (Einstellungen → HUD) ablesen. Skinning kostet zusätzlich
Vertex-Arbeit (Figuren ~12k Dreiecke); die Waffen haben 4k–34k Dreiecke.

## Bots

| Funktion | Status | Nachweis |
| --- | --- | --- |
| Bots mit Schwierigkeitsgrad (Reaktionszeit, Zielgenauigkeit), Navigation, Kaufen, Legen/Entschärfen | ✅ | `sim.test.ts` (Bot-Match endet) |
| Immer als „BOT …“ gekennzeichnet, nie in Ranked | ✅ | `matchmaking.test.ts` (Name), `server.test.ts`, E2E |
| Bot-Zielen (Stand 18.12.): meist Oberkörper, Kopf nur gelegentlich (pro Gefecht gewürfelt), Rückstoß nie perfekt gegengezogen, Einzelschüsse auf Distanz | ✅ | `bots.test.ts` (Kopfschussanteil < 45 %); Messung (4 Maps × 3 Seeds × 5 Runden, Normal): Kopfschussanteil 54 % → 31 %, Schüsse je Kill 20/10/75/35 → 10/7/15/10 |
| Positionsspiel: Verteidiger teilen sich gleichmäßig auf beide Plätze auf (vorher standen alle am selben), halten den Anlaufweg im Blick, rotieren auf Sichtung eines Mitspielers; Angreifer teilen sich je Runde teils auf; in Unterzahl auf Distanz wird die Sichtlinie gebrochen; vorgezielte Winkel reagieren schneller | ✅ | Messung: Kills je Runde 5,5 → 6,8; Median-Gefechtsdistanz neon 52 m → 27 m; erster Kill (Median) 34–52 s → 15–20 s nach Rundenstart |
| Bomben-Fehler behoben: Bombe wird auch vergeben, wenn Angreifer erst in der Kaufphase beitreten (vorher Runde 1 ohne Bombe); Angreifer verlassen den Explosionsradius (vorher starben sie an der eigenen Bombe); Verteidiger entschärfen nur, wenn die Zeit reicht | ✅ | `bots.test.ts` (Bombe vergeben, 0 Tode durch eigene Bombe in 8 Runden) |
| Seitenbalance Bot gegen Bot | 🟡 | Angreifer gewinnen noch zu oft (Anteil der Kills durch Angreifer 52–80 % je Map, Bombe detoniert in den meisten Runden). Die Messung ist chaotisch: schon eine Änderung der Reibung um 0,01 verschiebt auf DUSTFRONT 5 Entschärfungen/15 Runden auf 0 – Einzelwerte daher nur als Tendenz lesen. Ursachen u. a. lange Sichtlinien (dustfront: Kills auf 75 m nach 10 s), wird mit der Map-Überarbeitung angegangen |
| Offline gegen Bots startet ohne 20-s-Aufwärmphase direkt in die Kaufphase | ✅ | Code (`connection.ts`), Bombenvergabe dafür in `bots.test.ts` geprüft |
| Bots werfen Granaten | ✅ | siehe Eintrag „Bots werfen Granaten“ unter Spielmodi |

## Deployment

| Funktion | Status |
| --- | --- |
| Produktions-Build, Server liefert Client aus, Umgebungsvariablen, Migrationen | ✅ (lokal ausgeführt) |
| Hosting-Anleitung inkl. HTTPS/WSS hinter Reverse-Proxy | 🟡 dokumentiert in `DEPLOYMENT.md`, nicht auf echtem Host ausgeführt |
| Stand 21.12. – Docker: `Dockerfile` (Build-Stufe mit Typprüfung und Client-Build), `deploy/docker-compose.yml` (PostgreSQL, Migration, Server, coturn mit zeitlich begrenzten Zugangsdaten, Caddy für HTTPS), `deploy/.env.example` ohne echte Werte | ✅ lokal ausgeführt: Image gebaut, Stack gestartet, Health `postgres`, Registrierung in der DB, TURN-Allokation mit vom Server erzeugten Zugangsdaten erfolgreich, falsches Passwort abgewiesen. Dabei behoben: fehlendes git für die GitHub-Abhängigkeit im Lockfile, TURN-Quote zu klein für 5v5. Auf echtem Host mit Domain **nicht** ausgeführt |
| `npm run host` (Client bauen + Server ohne DB + LAN-Adressen, `--open` öffnet Browser) | ✅ unter Linux ausgeführt (Build, HTTP 200, Adressen); Windows nicht getestet |
| `Spiel-starten.bat` (Doppelklick-Start für Windows: Node-Prüfung, Erstinstallation, Start) | 🟡 geschrieben, nicht auf Windows ausgeführt |
| Stand 21.12. – Lasttest-Skript (`npm run loadtest -w @strike/server`): echte WebSocket-Clients für Ranked (Warteschlange + Ready-Check) und Zombie Escape, Server-Tick-Zeiten über `/api/metrics` (nur mit `METRICS=1`) | ✅ ausgeführt, lokal: 10 Ranked + 24 ZE → Tick Ø 0,74 / 1,03 ms, p99 2,5 / 5,4 ms, kein Tick über 15,6 ms; ↓ 257 / 615 kbit/s je Client; Server 18 % eines Kerns. 4 Ranked-Matches + ZE: 32 %. Werte in `DEPLOYMENT.md`. Über echtes Internet **nicht** gemessen; `metrics.test.ts` (2 Tests) |

## Nächste Schritte (Priorität)

1. Leistungstest auf echter GPU ausführen (Spielen → Leistungstest) und die Werte hier eintragen – Kamerafahrt und Figuren-Detailstufe sind fertig, gemessen ist nur Software-Rendering.
2. Die vereinbarte Reihe (Look, Signal-Ränge/5v5, Anti-Cheat, Voice-Chat, Zombie Escape) ist umgesetzt. Zombie Escape danach: Balance mit echten Spielern prüfen (Bot-Messung: 43 % Siege der Überlebenden bei 6/10, 36 % bei 3–4). Voice danach: TURN ist im Docker-Stack vorbereitet (lokal geprüft) – Test mit echten Mikrofonen über das Internet auf einem echten Host. Anti-Cheat danach: Prüf-Oberfläche und Kalibrierwerkzeug sind da – Schwelle an geprüften echten Fällen festlegen, Kennzahlen je Konto über mehrere Matches sammeln (in einem Match reichen die Daten selten).
3. Bandbreite Zombie Escape senken (gemessen ~615 kbit/s je Client): Positionen quantisieren, Rundeninfo nur bei Änderung senden. Lasttest über echtes Internet wiederholen.
4. Bots: Seitenbalance – Angreifer-Bots gewinnen ~85 % der Runden (gemessen, mit und ohne Granaten); Verteidigung und Retake verbessern.
5. Saisons: Wechsel ist manuell (Prüf-Oberfläche) – optional Zeitplan; Saison-Belohnungen (z. B. Emblem-Rahmen) gibt es nicht.
6. Maps: begehbare Dächer mit echter Kollision; Bäume/Hecken in größerer Zahl; Autos auch auf IRONWORKS (dort fehlen Gehwege für die automatische Platzierung).
7. Audio: Hall und Verdeckung mit Kopfhörern anhören und die Pegel nach Gehör nachstellen (hier nur gemessen, nicht gehört).
8. Optional: WebGPU-Pfad, Redis für mehrere Serverprozesse.
