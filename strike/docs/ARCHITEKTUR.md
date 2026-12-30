# Architektur und Entscheidungen

## Überblick

```
 Browser (apps/web)                                   Gameserver (apps/server, Node 22)
 ┌──────────────────────────────────────┐             ┌──────────────────────────────────────┐
 │ React-UI (Menüs, HUD)                │   REST      │ Express: /api/auth, /api/me, /stats, │
 │ Game: Eingabe → UserCmd (64 Hz)      │◄──────────► │ /history, /leaderboard, /servers     │
 │  ├─ Predictor (shared Bewegung/Waffe)│             │ Rate-Limits, Security-Header, CORS   │
 │  ├─ Interpolation anderer Spieler    │  WebSocket  │ Colyseus-Räume:                      │
 │  ├─ Three.js-Renderer (WebGL2)       │◄──────────► │  casual · zombie · ranked · queue    │
 │  └─ WebAudio (HRTF, 5.1, 7.1)        │  (Colyseus) │  └─ Simulation (shared, autoritativ) │
 └──────────────────────────────────────┘             └───────────────┬──────────────────────┘
          ▲ Offline-Modi: dieselbe Simulation lokal                   │ PostgreSQL (Benutzer, Sitzungen,
          └── (LocalConnection, als „Offline“ gekennzeichnet)          ▼ Matches, Statistik, Strafen)
```

`packages/shared` ist der gemeinsame, deterministische Spielkern. Server und Client führen **denselben Code** für
Bewegung, Kollision, Waffenlogik (Feuerrate, Rückstoß, Streuung) aus. Dadurch stimmt die Client-Vorhersage im Normalfall
exakt mit dem Server überein (gemessen: Vorhersagefehler 0 cm in Unit-Test und Browser-Test ohne Störungen).

## Netcode

| Element | Umsetzung |
| --- | --- |
| Tickrate | fest 64 Hz (`GAME.tickRate`), Server-Loop mit Akkumulator (max. 8 Nachhol-Ticks) |
| Eingaben | `UserCmd {seq, buttons, yaw, pitch, viewTick, sw, click?}` je Tick; jedes Paket enthält die letzten 3 Kommandos (Redundanz gegen Verlust) |
| Server-Validierung | `sanitizeCmd` (Typen, Wertebereiche, Winkel), Token-Bucket pro Spieler (`maxCmdBurst`: nach einer Stockung höchstens 250 ms nachholen, Rest verfällt) gegen Speedhacks/Flut, harte Geschwindigkeitsgrenze, Feuerrate/Munition/Nachladen/Kauf/Schaden ausschließlich serverseitig |
| Snapshots | alle 2 Ticks (32 Hz), pro Client: eigener Zustand (`SelfState`) + kompakte Arrays aller Spieler/NPCs/Granaten/Rauch; Ereignisse gefiltert (Käufe nur fürs Team, Blendung nur für Betroffene, Team-Chat nur fürs Team) |
| Leitungsformat | `packages/shared/src/wire.ts`: `SnapWriter`/`SnapReader` schreiben Positionen als Zentimeter und Winkel in 16 Bit in einen Byteblock; Rundeninfo, eigene Ausrüstung, Waffen am Boden, Türen und Ziele nur bei Änderung. Ereignisse laufen gebündelt (`packEvents`), die Spielerliste als Änderungen (`RosterWriter`). Eine Lücke in der Zählung erkennt der Client selbst und fordert per `MSG.RESYNC` einen vollständigen Stand an. „Mit Freunden“ nutzt ein eigenes Format (Pakete ≤ 4096 Bytes) |
| Vorhersage | `Predictor` simuliert eigene Kommandos sofort; Abgleich bei jedem Snapshot über `ack` (letzte verarbeitete Sequenz), unbestätigte Kommandos werden nachgerechnet; kleine Abweichungen werden optisch geglättet, große (>1,5 m) sofort übernommen |
| Respawn/Teleport | Spawn-Zähler `sp` im `SelfState` → harte Übernahme inkl. Spawn-Blickrichtung |
| Interpolation | Darstellung anderer Spieler ~2 Snapshot-Intervalle + Jitter-Puffer in der Vergangenheit (Anzeige im Netz-Overlay) |
| Lag Compensation | Ringpuffer der Spielerposen (64 Ticks); Treffer werden zum `viewTick` des Schützen zurückgespult, begrenzt auf 300 ms (`GAME.maxRewind`) |
| Schüsse zwischen den Ticks | Beim Klick merkt sich `input.ts` Blickwinkel und Bildzeitpunkt; `UserCmd.click = [back, yaw, pitch]` sagt, wie viele Ticks hinter der Position nach dem Kommando das Bild lag, `viewTick` ist dann der Tick des gesehenen Bildes. Der Server schießt aus der dazu passenden Augenposition (`trailPoint` über die letzten drei Positionen). Gegen unsichtbares Zielen („Silent Aim“) nimmt er den Klickwinkel nur an, wenn er auf dem Mausweg zwischen zwei Kommandos liegt (`clickAim`, höchstens 1,5° Umweg), sonst gilt der Winkel des Kommandos |
| Feuerrate | `stepWeapon` zählt den nächsten Schuss vom geplanten statt vom tatsächlichen Zeitpunkt weiter. Vorher rundete der Tick jede Pause auf (AK 549 statt 600 Schuss/min) |
| Reconnect | Colyseus `allowReconnection` (Ranked 120 s, sonst 30 s); Client fordert danach per `MSG.RESYNC` INFO/Roster an. Reißt die Leitung ab, bevor der (Wieder-)Beitritt bestätigt ist, lehnt Colyseus eine Wiederverbindung ab; dann hält `MatchRoom.holdSeat` den Platz bis zum Ende desselben Fensters. Der Client tritt nach verlorener Sitzung selbst per Raum-ID neu bei (`OnlineConnection.rejoin`, bis zu 6 Versuche in rund 21 s) und bekommt in `onJoin` seinen Spieler zurück. Eine Ranked-Sperre gibt es erst nach Ablauf des Fensters |
| Sendepause | Der Client bestätigt höchstens 1×/s, dass er Snapshots verarbeitet (`MSG.ALIVE`; jede andere Nachricht zählt auch). Hat der Server seitdem mehr als 64 KB gesendet (`unreadMax`), pausiert er Snapshots, Ereignisse und Spielerliste und schickt beim nächsten Lebenszeichen den vollen Stand. Grund: Chromium holt bei stillstehendem Hauptthread nur rund 128 KB vom Socket und beantwortet danach auch keine Pings mehr – der Server trennte so Spieler, deren Seite nur lud. Nach 180 s ohne Lebenszeichen (`stallMax`) gilt die Seite als getrennt |
| Uhrabgleich | Server-Tick-Schätzung aus Snapshot-Ankunft (schnell nach oben, langsam nach unten) |

## Spielregeln (Server)

- `BombMode`: Aufwärmen, Kaufphase, Runde, Bombe (2 Zonen je Map, Legen 3,2 s, Timer 40 s, Entschärfen 10 s / 5 s mit Set),
  Rundenende, Halbzeit mit Seitenwechsel (Ranked MR12 → 13 Siegrunden; Unranked 8), Wirtschaft (Siegesprämie, Verlustserie,
  Kill-Belohnung je Waffe, dazu 50 für jeden Verteidiger je ausgeschaltetem Angreifer), Matchende. Bei Abbruch eines kompletten Teams: Aufgabe (`forfeit`).
- `FragMode` (Deathmatch, Wettrüsten): keine Runden. Einstiegspunkte werden aus dem Navigationsraster über die Map verteilt
  (`points`) und nach Abstand und Sichtlinie zu Gegnern bewertet (`pickPoint`). Der Sichtbarkeitsfilter gilt auch hier.
- `nav.ts`: Navigationsraster (1 m) für Bots und Horde. `ground` markiert, was zu Fuß ab einem Einstieg erreichbar ist; Ziele immer mit
  `nearest(p, r, true)` suchen, sonst landen sie auf Tischen oder Kisten. Vergebliche Suchen wiederholt `followPath` erst nach einer Pause.
  Verteidiger-Bots halten berechnete Eckposten (`sim/holdPosts.ts`); `MapDef.botHold` wählt je Map die Entfernung, nach Messung.
- `sim/botLoot.ts`: welche Waffe am Boden ein Bot holt. Der Wert ist der Preis, gemindert bei knapper Munition; getauscht wird nur
  bei deutlichem Gewinn (`LOOT.gain`), auf kurzem Weg, ohne Gegnerkontakt und wenn kein Mitspieler sie nötiger hat (Menschen zuerst).
  Der Bot geht hin, sieht die Waffe an und drückt die Benutzen-Taste, also über denselben Weg wie ein Mensch (`aimedDrop`).
- `sim/radio.ts`: Funksprüche mit Wichtigkeit, Wiederholsperre und Mindestabstand je Team; eigener Zufallsgenerator, damit
  der Funk den Spielablauf nicht verändert. Zustellung nur ans eigene Team (`eventVisibleTo`, `visibleTo`).
- `sim/orders.ts`: Funkmenü (Taste X). Ansagen je Modus, begrenzt durch `ORDER_LIMIT`; der Server prüft Absender, Modus und
  Takt. Bots des eigenen Teams folgen, helfen, halten, ziehen sich zurück oder greifen den angesagten Platz an.
- `fire.ts`: Brandfläche aus Bodenzellen (1 m), die Wände, Kanten und Höhenunterschiede beachtet. Server (Schaden) und Client
  (Flammen) berechnen dieselben Zellen aus dem Aufschlagpunkt; übertragen werden nur Punkt und Maske. Rauch löscht das Feuer.
- Halteposten der Verteidiger-Bots (`sim/holdPosts.ts`): je Bombenplatz und Anlaufweg Stellen an einer Ecke. Von dort sieht der Bot
  den Zugang erst auf mittlere Entfernung (`HOLD_CONTACT`: 10 bis 36 m, am besten 24 m), und ein Schritt zur Seite (`STEP_ASIDE`)
  bringt ihn hinter die Ecke. Die Posten werden je Map einmal aus Navigationsraster und Sichtlinien berechnet, die Verteidiger
  verteilen sich darauf. In `bots.ts`: Nachladen hinter der Ecke (`toCover`), ruhig stehen statt seitlich pendeln (`atCorner`),
  schnellere Reaktion auf der eigenen Ecke. Hört ein Bot einen Gegner und ist weiter als 4 m von seinem Posten weg, bleibt er
  stehen und zielt, statt weiterzulaufen. Wer rennt, reagiert später; das trifft meist Angreifer und stellt die Seiten mit ein.
- Teamspiel der Bots: `sim/teamplay.ts` enthält nur Regeln (`teamBuy`, `planAttack`, `Pressure`, `shouldSave`, `UTILITY`).
  `BombMode` hält Kaufentscheidung (`buyPlan`), Angriffsplan (`plan`) und die gemeldeten Granaten am Platz (`pressure`, gefüllt
  über `GameMode.onNade`), `bots.ts` führt aus. Alles hängt an Startwert und Runde, ein Match ist also wiederholbar.
- Wurfstellen (`sim/lineups.ts`): je Angriffsweg bis zu zwei Rauch- und eine Blendgranaten-Stelle im Umkreis von 6 m um den
  Sammelpunkt, gesucht mit der echten Wurfphysik. `stepLineups` rechnet höchstens einen Wurf je Tick; das Ergebnis liegt je
  Map im Speicher, gilt in einem Match aber erst nach derselben Zahl an Schritten, sonst wäre es nicht wiederholbar.
- Angriffswege (`sim/routes.ts`): `siteRoutes` sucht je Bombenplatz bis zu vier verschiedene Wege (kürzesten nehmen, seine Mitte
  verteuern, neu suchen). Wege über obere Ebenen gibt die Map mit `b.attackVia(platz, …punkte)` vor. Die Gruppe sammelt sich
  am Punkt `stage` (~24 m vor dem Platz), wirft Rauch und geht gemeinsam.
- Mehrere Ebenen (`maps/builder.ts`): `Area.y`/`base` für Obergeschosse, `deck()` für Brücken und Galerien (darunter begehbar),
  `facadeWall()` für Innenwände mit Fenstern und Türen, `smooth` für Wohnräume ohne Industriedecke. `MapDef.floors` listet alle
  Böden für Minimap, Fassaden und Decken. Im Navigationsraster sind Sprünge nach unten auf Bomben-Maps bis 4,3 m erlaubt (kostet
  gut 10 Leben, daher teuer), sonst bis 3,2 m.
- `ZombieMode`: Countdown, Mutterzombie, Infektion durch Klauen, NPC-Horde (normal/schnell/schwer) mit serverseitiger
  Navigation, Etappen mit Halte-Zonen/Schaltern/zeitgesteuerten Toren, Etappen-Checkpoints (Zombie-Respawnpunkte rücken nach,
  Tore schließen hinter den Überlebenden), Evakuierungszone; Hordengröße und Zombie-Lebenspunkte skalieren mit der Zahl der Überlebenden.
  Seit 21.12.: Mutterzombies erwachen am Zombie-Spawn der Etappe (4 s Starre), Überlebende tragen eine Schutzweste
  (fängt den ersten Klauentreffer ab), frisch Infizierte verwandeln sich 2,5 s lang (keine Ketteninfektion im selben
  Augenblick), Treffer stoßen Zombies stärker zurück und bremsen sie summierend, die Horde wächst über die Rundenzeit
  (Start ≈ 20 %) mit Wellen in Halte-Abschnitten. Neu: Zombie-Sprung (E, Abklingzeit 7 s / Mutterzombie 5 s), zufällige
  Runden-Mutationen ab Runde 2 (Sprinter-Welle, Kolosse, Nachschub, Raserei, Stromausfall), „Letztes Gefecht“ für den
  letzten Überlebenden (150 LP, +40 % Schaden, +10 % Tempo), Checkpoint-Nachschub (Munition, Heilung, Blendgranate) und
  eine Rundenauswertung (bester Verteidiger, meiste Infektionen). Client: Zombie-Sicht, Herzschlag und Warnrand bei nahen
  Zombies, Nebel bei Stromausfall, Lage-Anzeige (Überlebende/Zombies/Mutation).
  Balance-Runde (ebenfalls 21.12.): Westen-Konter (fängt die Weste eine Infektion ab, taumelt der Zombie 0,6 s zurück),
  Atempause von 10 s ohne neue Horde nach jedem gehaltenen Abschnitt, Schleusentore (`ZeStage.seal`: Tor schließt N s
  nach Abschnittsbeginn, z. B. Tor 3 vor dem Helikopter-Finale), Zombie-Respawns eines Abschnitts erst ab dessen Beginn,
  Rückstoß ×5, Mutterzombie-Anteil 14 %, Verwandlungsstarre 3,5 s, kleinere Horde; Haltezonen so verlegt, dass sie
  nicht neben Zombie-Spawns liegen. Bot-Überlebende nutzen zwei Hilfsfelder der Navigation: Wegkosten zum
  Abschnittsziel und Abstand zur nächsten Bedrohung (alle 0,4 s, Reichweite 10). Bei Bedrohung auf kurzem Weg suchen
  sie im Umkreis von 6 Feldern den Punkt mit dem meisten Abstand, bevorzugt in Routenrichtung und auf offener Fläche;
  sonst schießen sie in der Bewegung und folgen der Route. Infizierende Spielerzombies haben Vorrang vor der Horde.
  Drei Maps (Outbreak, Last Train, Whiteout). Einstiegspunkte eines Abschnitts gelten schon, sobald der vorige geschafft ist:
  Sie müssen hinter der Gruppe liegen, und der Ausgang eines Raums nicht hinter dem Zugang der Verfolger. `MapDef.storm`
  (nur Optik) schaltet über `themeFor()` dichten Nebel und das Schneetreiben aus `snowstorm.ts` ein; `MapDef.ze.horde` stellt die
  Hordengröße je Map ein.
- Rolltore im Zombie-Modus (`sim/modes/zeGates.ts`, zwei je Zombie-Map, `b.rollGate(…)`): Überlebende schließen sie am Schalter, die
  Horde schlägt sie ein. Lebenspunkte und Fallrichtung stehen in `GateDef.hp`/`push`, Regeln in `ZE_GATE`, Schaden und Durchbruch in
  `controls.ts` (`strike`, `gateHurt`, `blocks`). Übertragen werden nur grobe Schadensstufen im Zustand der Schalter. Ein
  durchbrochenes Tor bleibt bis zur nächsten Runde offen. Bots schließen das Tor hinter der Gruppe (`zombieSwitch`), Zombies greifen es
  an (`clawGate`). Das Blatt verbeult an festen Stellen und kippt um (`Wreck` in `controlsFx.ts`), alle sehen dasselbe.
- Ereignisse auf der Flucht: `MapDef.ze.events` (Art, Auslöser, Vorwarnzeit `lead`, Ort, Bahn, tödliche Zone, auftauchende Zombies).
  `sim/zeEvents.ts` entscheidet auf dem Server; der Snapshot trägt nur `fx` = `[Nummer, Tick der Ankündigung]`. Alles Weitere ist eine
  feste Funktion der Zeit danach, darum stimmen Nachzügler, Aufzeichnungen und neue Runden von selbst. Körper, die sich bewegen oder
  verschwinden, sind Brushes mit `part` („id“ = bei der Wirkung, „id:go“ = beim Losrollen), neu entstehende stehen in `MapDef.late`;
  `applyZeParts` schaltet sie in der Kollision auf Server und Client gleich. Im Client zeichnet `render/zeEvents.ts` (`ZeEventFx`) sie
  statt `mapRenderer` (Deko mit `ev`), die Bewegungen stehen als reine Funktionen in `render/zeMotion.ts`. Nach Änderungen an
  Brushes das Licht neu backen (`late` und `part` zählen nicht mit).
- `CurfewMode` (SPERRSTUNDE, bisher nur gegen Bots im Browser): ein Match, fünf Abschnitte (`stage` 0 Ausrüsten, 1 Einstieg,
  2 Stromausfall, 3 letzter Zug, 4 Abfahrt). Alle Zahlen stehen in `sim/curfew.ts` (`CURFEW`, `BOXES`, `SQUADS`). Die Karte entsteht aus
  Neon: `mapFor('curfew', 'neon')` legt Behälter, Gleis und Zug dazu und nimmt Bombenplätze und Deko auf dem Gleis weg; die Grundkarte
  und ihr gebackenes Licht bleiben unberührt. Trupps sind `SimPlayer.squad` (0–3) und bleiben nach der Infektion bestehen; `team` ist
  1 für Menschen und 2 für Infizierte. Wer Freund ist, entscheidet nur `sim.allied(a, b)`: unter Menschen der Trupp, sonst die Seite.
  Bohrfortschritt gehört dem Behälter, nicht dem Spieler; das Fenster für den Klick folgt aus Startwert, Behälter und Umlauf
  (`drillCheck`, `drillHit`), Server und Client rechnen es gleich aus. Lärm (`noise(ort, reichweite, wer)`) bleibt `memory` Sekunden stehen, zieht
  nach dem Stromausfall Horde und infizierte Bots an und geht nur an Infizierte über die Leitung (`roundInfo.cf.hear`), damit
  niemand fremde Bohrer auslesen kann. Beute sind 25 Fundstücke mit Wert und Seltenheit
  (`sim/loot.ts`), am Boden als Beutel (`CurfewMode.bags`). Lage der Nacht (`SimOptions.night`), Ereignisse (`plan`, `begin`) und Werkzeuge
  (`gadgets`) stehen ebenfalls im Modus; was nur den eigenen Trupp angeht (Tipp, Sonar), schickt `roundInfo` nur an ihn. Die Bots entscheiden in
  `CurfewMode` (Behälter nach Weg, Lärm und Restplatz im Rucksack; Rückzug zum Zug nach Entfernung), laufen und schießen aber mit dem
  Code aller Bots (`sim/bots.ts`).
  Im Client zeichnet `render/curfewFx.ts` Behälter, Beutel, Zug und Lampen, `render/blackoutPass.ts` macht den Stromausfall als Bildschritt
  nach dem Zeichnen: Er nimmt dem fertigen Bild das vorberechnete Licht, schätzt aus dem Rest die Farbe der Oberfläche und setzt
  Mond, bis zu acht Taschenlampen, Zug, Behälterleuchten und Mündungsfeuer neu darauf. So braucht die Dunkelheit weder ein zweites
  gebackenes Licht noch neue Material-Shader; der Preis: Taschenlampen werfen keine Schatten. Während der Fahrt ist die Karte ausgeblendet und der Tunnel hinter den Fenstern gerechnet statt gebaut.
  Abwurf, Rohrpost, Spieluhr, Sirene, Thermit und Lichtsäulen zeichnet `render/curfewActs.ts`. Sonar und Schrei zeigen die echten Figuren
  durch Wände: `render/xray.ts` zeichnet ihre Körper mit demselben Skelett nach dem fertigen Bild noch einmal, nur solange es wirkt.
- Fortschritt der SPERRSTUNDE: `packages/shared/src/night.ts` ist reine Rechnung ohne Speicher und ohne Browser (`NightBook`, `settleNight`,
  `swapJob`, `readBook` prüft fremde Daten), damit ein Server sie später unverändert nutzen kann. Bisher liegt das Buch nur im Browser
  (`apps/web/src/night.ts`, `strike.night.v1`). „Noch eine Nacht“ baut über `LocalConnection.again()` ein neues Match und tauscht nur
  die Spielansicht (`App.onAgain`), ohne Umweg über Insel oder Menü.
- `ShiftMode` (LETZTE SCHICHT, bisher nur gegen Bots im Browser; Beschreibung in `docs/LETZTE_SCHICHT.md`): Abschnitte `st` = `prep`, `wave`, `rest`, `evac`,
  `end`. Alle Zahlen stehen in `sim/shift.ts` (`SHIFT`, `UPGRADES`, `STORMS`, `TIERS`, `SEA_AT`). Die Karte beschreibt in `MapDef.rig`, was
  der Modus braucht: Kletterstellen, Treppenschächte, Schränke, Einsätze, Fangarme, Hubschrauberdeck. Das Meer ist kein Körper: Die Simulation
  kennt nur seinen Stand (`sea`), Waten, Ertrinken und über Bord gehen folgen daraus. Verbesserungen ändern keine Waffenwerte in den Tabellen,
  sondern legen je Spieler `gun.mod` (Magazin, Nachladen, Feuerrate) und das Tempo fest; Vorhersage und Animation lesen dieselben Felder.
  Schaden aus einer Verbesserung (`wound`) löst selbst keine weiteren Treffer-Wirkungen aus; Explosionen warten kurz in `blasts`, so laufen
  Kettenreaktionen über mehrere Ticks statt in einem. Über
  die Leitung gehen `roundInfo.sf` (`ShiftInfo`, nur die eigenen Karten) und je Bild `snap.sf` (Meer, Boss, Fangarme, Blitze).
  Im Client zeichnen `render/rig*.ts` die Insel, `stormSea.ts` das Meer (dieselben vier Wellen wie `swellAt`), `stormSky.ts` Wolken und
  Blitze, `shiftFx.ts` Gegner und Wirkungen, `shiftArms.ts` die Fangarme. `shiftBook.ts` in `packages/shared` rechnet Bestmarken, Stufen und
  Ruf ohne Speicher; `apps/web/src/shift.ts` legt das Buch im Browser ab.
- `PracticeMode`: Trainingsarena, freie Ausrüstung, Zielscheiben (statisch/bewegt) mit Trefferanalyse.
- `NadePractice` (Granatenübung, `SimOptions.nades`; allein im Browser oder „Mit Freunden“): eine Bombenmap ohne Gegner und ohne
  Schaden. `keepNades` lässt geworfene Granaten in der Hand; die Vorhersage bekommt denselben Schalter. Vorschau, Simulation und
  Wurfplanung der Bots benutzen dieselben zwei Funktionen aus `projectiles.ts`: `launchGrenade` (Startpunkt und Tempo) und
  `flightPath` (Bahn, Abpraller, Ende). Die Bot-Wurfstellen kommen aus `searchLineups` (`sim/lineups.ts`), verteilt auf höchstens
  3 ms je Bild; jeder Browser sucht sie selbst (`GameConnection.nades`, beim Mitspieler eine eigene, nie laufende Simulation).
  Geworfen wird immer in der Simulation: `thrown` meldet jeden Wurf mit Abwurfpunkt und Tempo, `throwPath` rechnet daraus überall
  dieselbe Bahn, `scoreThrow` den Abstand zum Ziel. Wünsche der Spieler (`NadeWish`: hinspringen, zurück, aufräumen, teilen) prüft
  `request`, denn sie kommen auch über das Netz: Felder, Map-Grenzen, freier Platz zum Stehen, höchstens eine geteilte Stelle je
  Sekunde. Ein Sprung zählt `spawnCount` hoch, damit der Browser Ort und Blick hart übernimmt; bis dahin hält `holdFace` Eingaben
  mit altem Blick zurück. Bei Würfen aus Lauf oder Sprung merkt sich die Übung, wo der Anlauf begann.
  Im Client steuert `game/nadeTrainer.ts` die Übung, `render/nadeOverlay.ts` zeichnet Bahnen, Landestellen, Wurfstellen und
  Zielkreis. Eigene Wurfstellen liegen je Map in `nadeBook.ts` (`localStorage`, höchstens 40 je Map, beim Laden geprüft). Die
  Tasten T, H, L, K und C sind nur in der Übung belegt.

## Ranked / Matchmaking

- Warteschlange in eigenem Raum (`ranked_queue`): nur registrierte Konten, keine laufende Sperre, kein laufendes Ranked-Match.
- Suchfenster ±100 MMR, wächst um 8/s bis ±800; beidseitig passende Fenster; nie derselbe Benutzer doppelt.
- Teams per Snake-Draft + Tausch-Optimierung nach verdecktem MMR. Sichtbar ist nur der Rang (15 Stufen) nach 5 Platzierungsspielen.
- Wertung (`packages/shared/src/rating.ts`): Elo nach Teamdurchschnitt plus eigene Leistung (Schadensanteil im Team gegenüber dem Anteil, den
  die eigene Wertung erwarten lässt). Beides wiegt in der Platzierung am schwersten (K 96, Leistung ±64) und fällt bis zum 25. Match der
  Saison auf K 32 und ±8. Ein Sieg kostet nie Punkte, eine Niederlage bringt nie welche. Grundlage ist die Saison-Simulation
  `apps/server/test/fullSeason.ts` (60 erfundene Konten mit verborgener Stärke, echte Spielersuche, Wertung und Speicherung): Allein nach
  Siegen stimmte die Rangfolge nach rund 26 Matches nur zu 0,52 mit der wahren Stärke überein, jetzt zu 0,92 (zu 0,81, wenn der Schaden nur
  halb so stark an der Stärke hängt wie angenommen). Mit echten Spielern **nicht** geprüft. Grenze: Wer Schaden sammelt statt auf Sieg zu
  spielen, gewinnt bei einer Niederlage trotzdem nichts, verliert aber weniger.
- Ready-Check (15 s). Ablehnen/Verpassen → eskalierende Matchmaking-Sperre (60 s … 1 h), Zurücksetzen nach 24 h.
- Abbruch (Reconnect-Frist verstrichen) → Wertung als Niederlage mit Zusatzabzug und eskalierende Ranked-Sperre (10 min … 7 Tage).
- Ranked-Matches enthalten **keine Bots**. Bots in anderen Modi tragen immer das Präfix „BOT“ und sind in Punktetafel/Ergebnis markiert.
- Gruppen: Raum `group` (`rooms/GroupRoom.ts`), der sechsstellige Einladungscode ist die Raum-ID. Höchstens 5 Personen, der Leiter startet
  für alle. Ranked: Der Gruppenraum gibt jedem ein Los (`GroupTicket` in `matchmaking.ts`), die Warteschlange beginnt erst, wenn alle damit
  angekommen sind, und gibt die Gruppe geschlossen frei, sobald einer abbricht. `findMatches` rechnet mit Gruppen als unteilbaren Einheiten
  und sucht zuerst Paarungen mit gleichen Gruppengrößen; eine Gruppe zählt nach `groupMmr` (Mittel aus Durchschnitt und stärkstem Mitglied
  plus Aufschlag). Unranked und Zombie Escape: Der Leiter holt alle über reservierte Plätze in denselben Raum und dasselbe Team.
  Konto-IDs verlassen den Server dabei nicht.
  Stößt jemand später dazu, kann er dem laufenden Match des Leiters folgen (Nachricht `follow`), auch in eine geschlossene Runde.
- SPERRSTUNDE und LETZTE SCHICHT online: `sim/seats.ts` verteilt Plätze und Trupps, `sim/crowd.ts` führt Laden, „noch eine Runde“ und die Stufenwahl.
  Beides nutzen der Server (`MatchRoom`) und der Gastgeber im Browser (`net/friends.ts`) gemeinsam. Der Server rechnet das Ergebnis je Konto und
  Runde genau einmal ab (`Store.settle`, Tabelle aus Migration 012); im Browser rechnet jedes Gerät sein eigenes Buch ab.
- Freundesliste: Regeln in `friends.ts` (reine Funktion `relate`), je Seite eine Zeile in `user_links` (Migration 013), beide Zeilen ändern sich in
  einer Transaktion. `Social` (`social.ts`) lebt im Hauptprozess und weiß, wer online ist und was er spielt; jede Seite hält dafür eine Verbindung
  zum Raum `social`. Gesendet wird nur, wenn sich für jemanden etwas geändert hat. Status und Rang sehen nur bestätigte Freunde. Wer blockiert
  wurde, bekommt denselben Satz wie bei einer vollen Liste. Der Client kennt nur Zeilen-Kennungen, keine Konto-IDs. Gäste haben keine Liste.
  „Mitspielen“ geht über `POST /api/play {friend}` und nur in offene Runden mit freiem Platz, nie in Ranked.
- Match-Regeln: Untätigkeit zählt die Simulation je Spieler (`Player.idle`, nur lebend, verbunden und während gespielt wird); `MatchRoom`
  warnt 30 s vorher und entfernt nach 80 s (Ranked: wie Verlassen, mit Sperre). Abstimmungen stehen in `votes.ts` (ohne Netz und Zeitgeber,
  damit prüfbar): Rauswurf, Aufgeben, Auszeit. Ein Rauswurf im Ranked gilt nicht als Verlassen, sperrt aber die Rückkehr in dieses Match.
  Die Auszeit verlängert die nächste Kaufphase (`BombMode.requestTimeout`).
- Aufzeichnungen (`packages/shared/src/replay.ts`): kein Video, sondern die Zustände des Matches mit 16 Bildern pro Sekunde und alle
  Ereignisse, in Abschnitten zu 10 s einzeln gepackt. Jeder Abschnitt beginnt mit einem vollständigen Stand, deshalb kostet ein Sprung
  höchstens das Entpacken eines Abschnitts. Die Datei enthält eine Prüfsumme der Map; nach einem Umbau lehnt das Spiel alte Aufzeichnungen
  ab, statt Figuren durch Wände laufen zu lassen. Online zeichnet `MatchRoom` auf (gepackt außerhalb des Spieltakts), Tabelle
  `match_replays`, Abruf über `GET /api/replays/:id` **nur für Beteiligte und erst nach Matchende** – die Aufzeichnung zeigt alle Spieler
  ohne Sichtbarkeitsfilter. Benutzer-IDs und Team-Chat stehen nicht darin. Offline und „Mit Freunden“ (beim Gastgeber) liegen die letzten
  8 Matches in der IndexedDB des Geräts. Abgespielt wird über `ReplayConnection` durch dieselbe Darstellung wie im Spiel.
- Saisons: Tabelle `seasons` (aktuelle = höchste id ohne `ended_at`), Spalte `season` in den Match-Daten, Endränge in `season_results`. `Store.rolloverSeason()` archiviert und setzt die Wertung weich zurück (`softResetMmr` in `packages/shared/src/rating.ts`, Anteil `SEASON_RESET.keep`) – in PostgreSQL in einer Transaktion.

- Belohnungen (`packages/shared/src/rewards.ts`): 8 Skins und 6 Emblem-Rahmen, rein kosmetisch. Der Besitz wird nicht eigens
  gespeichert, sondern folgt aus der Laufbahn (`Store.career()`: Zähler aus `match_players`, höchster Rang nach der Platzierung,
  Saison-Endränge). Der Server verwirft alles, was nicht freigeschaltet ist (`ownedSkins`, `ownedFrame`), und meldet Neues im
  Ergebnis. Offline und „Mit Freunden“ zählt das Gerät im `localStorage`; das gilt nie für Online-Matches.

## Bewusste Abweichungen von der Vorgabe

| Vorgabe | Entscheidung | Begründung |
| --- | --- | --- |
| Rapier für Kollisionen | eigene deterministische Kollision (Achsen-Quader + Rampen, Kapsel-ähnlicher Spielerkörper, Stufen, Kopffreiheit) | Maps bestehen aus achsenparallelen Brushes; der identische Code läuft auf Server und Client ohne WASM-Initialisierung und ist bitgenau reproduzierbar (Determinismus-Test). Rapier bleibt Option für spätere komplexe Geometrie. |
| WebGPU mit WebGL2-Fallback | **nur WebGL2** | Die eingesetzte Nachbearbeitung (pmndrs `postprocessing`, N8AO-SSAO) läuft nur mit dem WebGL-Renderer. Ein WebGPU-Pfad wurde nicht implementiert. |
| GLTF/PBR-Assets | Externe Assets: Oberflächentexturen, Himmel, Skelett + Animationen der Figuren und Geräusche (CC0), Figuren und Waffenmodelle (CC BY 4.0, Namensnennung im Menü „Credits“). Prozedural bleiben Map-Geometrie, Figuren-Ausrüstung/Kleidung, Deko und Sondertexturen (Glas, Neon …). | Alle externen Dateien sind real im Repo vorhanden und in `CREDITS.md` mit Quelle, Autor und Lizenz aufgeführt. Die Aufbereitung ist reproduzierbar über `tools/assets/`. |
| Redis optional | nicht verwendet | Auf einer Maschine verteilt der Server Matches selbst auf mehrere Prozesse (Abschnitt „Mehrere Prozesse“). Redis wäre erst für mehrere Maschinen nötig; das ist nicht umgesetzt. |

## Mehrere Prozesse

JavaScript nutzt je Prozess nur einen Kern. `WORKERS` startet deshalb Arbeitsprozesse (`pool.ts`, `worker.ts`, Nachrichten in `ipc.ts`):

- **Hauptprozess:** Port, REST-API, statische Dateien, Datenbank, Raumliste, Gruppen und Warteschlange. **Arbeitsprozesse:** nur Matches.
- **Zuteilung:** Ein neues Match geht an den Prozess mit der kleinsten Last (gemessene Auslastung der Ereignisschleife und Zahl der Räume).
- **Verbindungen:** Die Adresse eines Matches enthält die Kennung seines Prozesses. Beim WebSocket-Aufbau übergibt der Hauptprozess die
  Verbindung selbst (Datei-Handle) dorthin; danach laufen die Spieldaten nicht mehr über ihn.
- **Daten:** Arbeitsprozesse haben keine eigene Datenbankverbindung. Zugriffe auf Konten, Ergebnisse und Raumliste stellen sie als Anfrage an
  den Hauptprozess, der auch weiß, wer gerade in welchem Match ist.
- **Ausfall:** Stürzt ein Arbeitsprozess ab, enden nur seine Matches; der Hauptprozess räumt sie aus und startet ihn neu. Ist gerade keiner
  bereit, laufen neue Matches im Hauptprozess. Fällt der Hauptprozess aus, beenden sich alle.
- **Kein Ruckeln beim Matchstart:** Das Wegenetz einer Map wird nur einmal je Prozess gebaut und danach geteilt (`NavGrid.share`); vorher
  stand jeder Prozess beim Start eines Matches 97–191 ms still. Dazu spielt jeder Prozess beim Start alle Maps kurz an (`warmup.ts`).

## Konten und Datenschutz

- **Kein Postfach nötig:** Konten speichern bewusst keine E-Mail-Adresse. Statt einer Rücksetz-Mail gibt es einen Wiederherstellungscode
  (20 Zeichen, 100 Bit Zufall). Der Server speichert nur seinen Hash; nach Gebrauch gibt es einen neuen Code und alle Sitzungen enden.
- **Löschen** (`Store.deleteUser`): in einer Transaktion mit Zeilensperre. Konto, Sitzungen, Wertung, Sperren, Meldungen und Saisonergebnisse
  verschwinden; in den Matches der anderen bleibt eine Zeile ohne Bezug („Gelöscht“), Aufzeichnungen dieser Matches werden entfernt. Endet ein
  Match erst danach, wird das gelöschte Konto beim Speichern ebenfalls anonym eingetragen. Während eines laufenden Ranked-Matches ist Löschen gesperrt.
- **Aufräumen** (`Store.purge`, beim Start und alle 6 h): abgelaufene Sitzungen, Gastkonten ohne gültige Sitzung (nach 24 h), alte Aufzeichnungen.
- **Betreiberangaben** kommen aus der Umgebung über `GET /api/legal`; fehlen sie, sagt die Oberfläche das offen.
- Ohne Bestätigung des Starthinweises werden weder 3D-Szene noch Serververbindung gestartet.

## Chat, Fehlermeldungen und Ausfälle

- **Wortfilter** (`wordfilter.ts`): prüft Namen (abgelehnt) und Chat (Sternchen) auf dem Server. Eine Liste erkennt nie alles; dafür gibt es
  Stummschalten (Pausenmenü, gilt für Chat und Sprache und bleibt gespeichert), Melden im Match und Chatsperren durch den Betreiber.
- **Fehlermeldungen** (`errors.ts`, Migration 009): Der Browser schickt höchstens fünf verschiedene Fehler je Besuch an `POST /api/errors`. Der
  Server streicht Adressen, Kennungen und Pfade heraus, übersetzt die Stelle über die Quelltext-Karte (eigener Thread, die Karten werden nie
  ausgeliefert) und fasst gleiche Fehler zusammen. Grenzen: Rate-Limit je IP und insgesamt, 300 Einträge, 30 Tage.
- **Absturz im Spiel:** Hängt die Bildschleife an einem Fehler oder geht die Grafikkarte verloren, erscheint ein Hinweis mit „Neu laden“ statt
  eines Standbilds.
- **Fehler in einem Match** bleiben im Match: Ein einzelner Fehler wird gemeldet und das Match läuft weiter; nach 64 fehlerhaften Ticks in Folge
  schließt der Raum ohne Wertung. Andere Matches merken davon nichts.
- **Datenbank kurz weg** (`PgStore`): Laufende Matches spielen weiter, die nächste Abfrage verbindet sich neu. Ein Match-Ergebnis versucht der
  Server viermal in rund 5 s zu speichern, danach im Hintergrund noch bis zu 9 min lang; die Match-Kennung verhindert eine doppelte Wertung.
- **Sicherungskopien** (`deploy/sicherung.sh`): `deleted_accounts` (Migration 008) merkt sich nur die Kennung gelöschter Konten für 120 Tage,
  damit eine eingespielte Sicherung sie nicht zurückholt.

## Insel, Kisten und Steam

- **Insel statt Menü** (`mode: 'hub'`, Map `hub`, nicht in `MAPS`): Nach dem Titelbild lädt `Game` dieselbe Spielwelt wie im Match, nur
  mit Schulterkamera, ohne Waffen und ohne Schaden. `HubMode` (Simulation) kennt die Stationen aus `packages/shared/src/maps/`; steht
  jemand davor, zeigt das HUD die Taste, und die Oberfläche öffnet den passenden Modus. Schnellwahl (`M`) führt ohne Weg überall hin.
  Wer kein Gehen möchte, nimmt „Einfaches Menü“ (`home: 'menu'`), es zeigt dieselben Bildschirme.
- **Andere Spieler auf der Insel**: online ein eigener Colyseus-Raum mit der normalen Simulation, im Artefakt der Live-Kanal der Plattform
  (`net/island.ts`), sonst ist man allein, und das steht auch da. Es gibt keine Bots auf der Insel.
- **Kisten** (`packages/shared/src/items.ts`): Ein Match füllt den Nachschub, ein voller Balken gibt eine Marke, eine Marke öffnet eine
  Kiste eigener Wahl. Gezogen wird auf dem Server (`apps/server`, Tabellen aus der Migration), ohne Konto auf dem Gerät. Die Chancen
  stehen in der Kiste und kommen aus derselben Tabelle wie die Ziehung. Neues kommt vor Doppeltem, spätestens die zehnte Kiste
  enthält etwas Episches oder Besseres, Doppeltes wird zu Splittern, aus denen man Fehlendes baut. Es gibt keinen Kauf mit Geld.
- **Lacke** (`tools/skins/`, `render/paints.ts`): Farbe in 2048 × 2048, dazu Relief, Rauheit, Metall und Leuchten in einem gepackten Bild. Der
  Shader legt sie dreiseitig über das Originalmodell, dessen Kratzer und Kanten sichtbar bleiben. Handschuhe und Kleidung nutzen
  dieselben Bilder; die Obergrenze von 16 Texturen je Material ist ausgeschöpft, weitere passen nicht.
- **Windows-Programm** (`desktop/`, Electron): lädt den normalen Web-Build aus dem Programmordner über `app://strike/`. Die Seite läuft
  abgeschottet (kein Node, `contextIsolation`, Inhaltsrichtlinie mit Prüfsumme für das eine Skript in `index.html`) und spricht über
  `preload.cjs` nur wenige feste Befehle. `strike.json` nennt App-Nummer und Server. `desktop/` gehört nicht zu den Workspaces, damit niemand
  sonst Electron herunterlädt.
- **Steam** (`desktop/app/steam.cjs`): Das Programm holt ein Ticket, der Server lässt es von Valve prüfen (`AuthenticateUserTicket`, Schlüssel nur auf
  dem Server) und legt beim ersten Mal ein Konto mit der Steam-ID an. Erfolge folgen allein aus der Laufbahn (`achievements.ts`);
  Einladungen laufen über eine Lobby je Gruppe, die nur den Gruppencode trägt.

## Sicherheit und Grenzen des Anti-Cheats

Umgesetzt: autoritativer Server (Bewegung, Schüsse, Schaden, Munition, Käufe, Regeln), Eingabevalidierung,
Kommandodrosselung, Rückspul-Limit, Rate-Limits für REST/Chat/Käufe/Meldungen, Passwort-Hashing (scrypt), Sitzungstoken nur gehasht
gespeichert, keine Geheimnisse im Frontend (das interne Raum-Geheimnis für Ranked-Räume existiert nur im Serverprozess),
Gegnergeld wird nicht an das andere Team übertragen, private Server erscheinen nicht in der Liste.

**Sichtbarkeitsfilter (Anti-Wallhack, `packages/shared/src/sim/visibility.ts`)** – in allen Online-Bombenmodi:
- Ein lebender Gegner wird einem Spieler nur übertragen, wenn er für ihn **oder ein lebendes Teammitglied** möglicherweise
  sichtbar ist (Tote/Zuschauer sehen damit, was ihr Team sieht). Die Prüfung ist absichtlich großzügig, damit niemand
  „aus dem Nichts“ erscheint: Augenpunkte aktuell, um 0,25 s vorausberechnet und ±0,65 m seitlich (Peek); Zielpunkte
  Kopf/Brust/Füße, ±0,45 m seitlich und vorausberechnet; unter 4 m immer; nach Sichtverlust noch 0,6 s.
- Hörbare Gegner (Schritte/Landung/Sprung/Nachladen in Hörweite, Schüsse bis 150 m) werden ebenfalls übertragen, weil der
  Client sie räumlich abspielt. Schrittgeräusche gegnerischer Spieler werden nur noch innerhalb der Hörweite zugestellt.
- Die nicht gelegte Bombe: Verteidiger erfahren Träger und Lage nur bei Sichtkontakt (Marker `h`). Die gelegte Bombe
  bleibt für alle bekannt – ihr Piepen ist ohnehin räumlich hörbar.
- Gitter/Zäune blockieren die Sicht nicht, Rauch wird nicht berücksichtigt. Kosten: gemessen 0,38 ms je Snapshot bei
  5 gegen 5 (≈ 1 100 Sichtlinien, Node, dieser Container).
- Der Client versteckt ausgeblendete Gegner, statt ihr Modell zu verwerfen, und startet die Interpolation beim
  Wiederauftauchen neu.

**Aim-Analyse (`apps/server/src/anticheat.ts`)**: Kopfschussquote, Reaktionszeit (ab echter Sichtlinie im Blickfeld bis
zum ersten Treffer), „Snap“-Kopftreffer (große Drehung in ≤ 3 Ticks aus ruhiger Maus) und Treffer auf Gegner, die dem
Schützen gar nicht übertragen wurden. Ab einem Verdachtswert von 60/100 wird am Matchende eine **automatische Meldung zur
manuellen Prüfung** gespeichert – es gibt **keine automatische Sperre**. Die Schwellen sind Schätzwerte und nicht an
echten Spielerdaten kalibriert.

**Melden**: Im Ergebnisbildschirm von Online-Matches (Gründe: Zielhilfe, Wallhack, Sabotage, Beleidigung). Eine Meldung
je Melder und Ziel und Match, Bots können nicht gemeldet werden. Gespeichert in `reports` (Migration `002_reports.sql`),
abrufbar für Betreiber über `GET /api/admin/reports` (nur mit `ADMIN_TOKEN`).

**Prüfen**: Die Prüf-Oberfläche unter `…/#admin` (nicht im Spielermenü) zeigt Meldungen je gemeldetem Konto mit den
Kennzahlen der Aim-Analyse. Ein Admin bestätigt oder verwirft jede Meldung (mit Notiz, Migration `003_report_review.sql`)
und kann eine Ranked-Sperre setzen oder aufheben – gesperrt wird nur durch diese menschliche Entscheidung. Das Token
tippt der Admin selbst ein (nur `sessionStorage` des Tabs, nicht im Code/Build); die Admin-Endpunkte sind zusätzlich
rate-limitiert und vergleichen das Token zeitkonstant.

**Kalibrieren**: Der Reiter „Kalibrierung“ zählt aus den geprüften Aim-Meldungen je Schwelle Treffer, Fehlalarme und
Übersehene (`calibrationTable`). `npm run aim-calibrate -w @strike/server` liefert vorab eine Messung mit
simulierten Zielhilfen in Bot-Matches – sie ersetzt keine echten Fälle.

**Nicht ausgeschlossen werden können** (und das wird auch nicht behauptet):
- **Wallhacks/ESP** sind erschwert, aber nicht unmöglich: übertragene Gegner (in Sicht-Nähe, hörbar) kann ein
  manipulierter Client weiterhin hervorheben; Schussereignisse enthalten den Ursprung.
- **Aimbots/Triggerbots**: Eingaben eines manipulierten Clients sind von menschlichen nicht sicher unterscheidbar; die
  Aim-Analyse liefert nur Hinweise zur Prüfung.
- **Client-Manipulation** allgemein: Browser-Code ist vollständig einsehbar und veränderbar.
- Das Freunde-Spiel im Artefakt hat keinen Sichtbarkeitsfilter: Dort simuliert der Browser des Hosts das Spiel und kennt
  ohnehin alle Positionen.

## Team-Sprachchat

- **Aufbau:** WebRTC zwischen den Browsern der Teammitglieder (Vollvermaschung, bei 5v5 höchstens 4 Verbindungen je
  Spieler). Der Gameserver leitet nur die Signalisierung weiter (`MSG.VOICE_SIGNAL`, `apps/server/src/voice.ts`): streng
  geprüft (Format, Längen, Rate-Limit) und nur zwischen verbundenen menschlichen Spielern desselben Teams. Die Liste der
  erlaubten Partner (`MSG.VOICE_PEERS`) folgt Teamwechseln und Infektionen (Zombie Escape) innerhalb von ≤ 0,125 s; Clients
  bauen Verbindungen zu Nicht-Partnern sofort ab. Nur die kleinere Spieler-ID bietet an – keine Aushandlungskonflikte.
  Kommt 10 s keine Antwort, wiederholt sie das Angebot (danach mit doppeltem Abstand, höchstens 60 s; Stillstand der Seite
  zählt nicht mit). Unter 14 Bildern/s lässt die Bildschleife (`game/pacer.ts`), solange der Sprachchat verbindet, nach jedem
  Bild kurz Luft, sonst kommt der Browser kaum zu den WebRTC-Schritten.
- **Klang:** Echo-/Rauschunterdrückung und automatische Pegelanpassung des Browsers, danach Hochpass 95 Hz, Präsenz
  +2,5 dB bei 3,2 kHz, Tiefpass 9,5 kHz, Kompressor (3,5:1) und weiches Gate. Opus mono mit 40 kbit/s Ziel und In-Band-FEC.
  Wiedergabe über Audio-Elemente, damit die Browser-Echounterdrückung die Stimmen der Mitspieler aus dem eigenen Mikrofon
  herausrechnen kann. Gemessen im E2E-Test (zwei Chromium, Test-Mikrofon, lokales Netz): 35 kbit/s Nutzlast beim
  Sprechen, 1,4 kbit/s ohne Sprechen, Jitter 2–3 ms, kein Paketverlust.
- **Bedienung:** Push-to-Talk (Standard **V**, belegbar), Sprachaktivierung mit einstellbarer Schwelle oder aus;
  Lautstärke der Mitspieler, Mikrofonverstärkung, Mikrofonauswahl und Mikrofontest mit Pegelanzeige und Mithören.
  Sprechende Teamkameraden erscheinen unter der Minimap, im Pausenmenü lassen sie sich einzeln stummschalten.
- **Grenzen:** Ohne TURN-Server (`TURN_URLS`/`TURN_SECRET`) scheitern Verbindungen hinter symmetrischem NAT bzw. strengen
  Firewalls – das wird als „keine Verbindung“ angezeigt. Bei Peer-to-Peer sehen sich Teammitglieder gegenseitig die
  IP-Adressen (wie bei jedem P2P-Sprachchat; mit TURN-Pflicht vermeidbar, aber nicht umgesetzt). Keine Aufzeichnung, keine
  Moderation von Sprache (melden über den Grund „Beleidigung“). Im Offline- und Freunde-Spiel gibt es keinen Sprachchat.

## Grafik

- Three.js 0.187 (`WebGLRenderer`), PBR-Materialien, Schatten (PCF), Nebel je Theme.
- Oberflächen: Poly-Haven-Fototexturen (Albedo, Normal, ARM; 1k) mit realen Kachelgrößen in Metern (`render/textures.ts`, `assetManifest.gen.ts`). Ein Shader-Zusatz (`weathering`) variiert die Helligkeit großflächig in Weltkoordinaten und dunkelt senkrechte Flächen am Boden ab.
- Map-Props: Kisten, Fässer, Klimageräte und Müllcontainer sind instanzierte Modelle (`render/props.ts`), skaliert auf die Kollisionsboxen.
- Fassaden: `render/facades.ts` plant aus den Map-Daten Fenster, Türen, Rolltore, Fallrohre, Sockel usw. (rein, deterministisch, getestet in `test/facades.test.ts`) und fasst sie zu einem Mesh je Material zusammen. Sie kollidieren nicht, werden aber nur dort gesetzt, wo vor der Wand freier Raum ist.
- Ladenschilder, Gesimse, Dächer: `facades.ts` plant auch Schildtafeln über Ladentüren/Rolltoren (Schrift aus einem zur Laufzeit gezeichneten Atlas, `render/signs.ts`, Leuchtschrift auf NEON), Dachgesimse und – über `render/roofs.ts` – Brüstungen und Dachaufbauten. `roofReach` nutzt das Bot-Navigationsraster: bestückt werden nur Dächer, die kein Spieler erreicht und die über jeder möglichen Augenhöhe liegen, damit Teile ohne Kollision keine Sichtlinie verdecken.
- Fahrzeug: `render/vehicles.ts` lädt den Rettungshubschrauber (CC BY 4.0, `tools/assets/convert_vehicle.mjs`), der Rotor dreht sich; die Kollision (`HELI_PARTS` in `packages/shared`) folgt Kabine, Heckausleger und Leitwerk.
- Kontaktschatten und Decken: `render/dressing.ts` plant (rein, deterministisch, getestet in `test/dressing.test.ts`) weiche Abdunklungsstreifen am Fuß jeder freistehenden Wand-/Blockseite und Eckstücke, außerdem Innendecken unter Dachplatten (Träger, Lüftungskanal, Lichtpaneele nur über freier Fläche und über Kopfhöhe). Alle Streifen bilden ein Mesh mit multiplikativem Blending (Verlauf im Shader, Stärke als Vertex-Attribut); die Deckenteile sind je Material zusammengefasst (zusammen 7–8 Draw Calls je Map). Bei niedriger Detailstufe entfallen die Decken.
- HD-Texturen: Boden- und Wandflächen liegen in 2048² vor (`tools/assets/fetch_assets.py`: überall mindestens rund 500, meist 700 und mehr Bildpunkte je Meter). `render/texPack.ts` packt fertig geladene Texturen beim Laden auf der Grafikkarte in BC7 (Farbe, Rauheit/Metall) bzw. BC5 (Normalen, nur x/y; `installPackedNormals` lässt three.js z ausrechnen): ein statt vier Byte je Bildpunkt. Die Dateien bleiben gewöhnliche JPEG-Bilder, three.js behält dasselbe Texturobjekt, nur der Griff dahinter wird getauscht. Ohne die beiden Formate, in Software-WebGL und im Profil „Wettkampf“ gilt halbe Auflösung (`setTextureDetail`). Zum Messen: `?pack` erzwingt das Packen, `?hd` lädt die volle Auflösung ungepackt.
- Decals: `render/decals.ts` setzt Flecken, Risse, Kanaldeckel, Plakate, Graffiti usw. auf freie Böden und die freien Wandstücke aus der Fassadenplanung; die Motive werden zur Laufzeit in eine 1024²-Textur gezeichnet (1 Draw Call).
- Himmel: HDRI je Theme. Das JPG ist der sichtbare Hintergrund, das kleine HDR-Bild (RGBE in JSON, `<theme>_env.json`) wird per PMREM zum Umgebungslicht. Die Sonnenrichtung wird aus dem HDRI ermittelt (`render/sky.ts`). Die Nebelfarbe wird am Horizont abgegriffen. Der prozedurale Himmel dient als Rückfall.
- Indirektes Licht: `tools/gi/bake.ts` verfolgt von jedem Messpunkt (Raster 1 × 1,1 × 1 m bis 11 m Höhe) 320 Strahlen gegen die Map-Quader und rechnet Himmel, besonnte Flächen, Map-Lampen, Deckenleuchten, Leuchtstreifen und Neonschilder mit drei Rückwürfen zusammen. Ergebnis je Map: `public/assets/gi/<map>.json` (Format `render/gi/format.ts`: mittlere Einstrahlung und Richtung je Farbe, ein Byte je Wert, gepackt). `render/gi/volume.ts` hängt das Raster als 3D-Textur in alle beleuchteten Materialien ein; es ersetzt dort Umgebungs- und Hemisphärenlicht und dämpft Himmelsspiegelungen in Räumen. Punkte in Wänden zählen fast nicht mit, damit kein Licht durch Wände dringt. Dieselben Daten beleuchten Waffe und Arme und steuern die Helligkeitsanpassung (`Game.updateEyeLight`). Eine Untergrenze (20 % der Helligkeit im Freien) hält Gegner in dunklen Ecken erkennbar. **Nach jeder Änderung an Quadern, Rampen, Lampen oder Leuchtdeko einer Map: `npx tsx tools/gi/bake.ts <map>`** (rechnet das feine Licht der Flächen gleich mit; 1 bis 3 min je Map auf 4 Kernen); `gi.test.ts` schlägt fehl, solange die Datei veraltet ist. Fehlt sie, gilt das einfache Umgebungslicht.
- Feines Licht auf Wänden und Böden: Das 1-m-Raster kennt keine Kanten. `tools/gi/tiles.ts` (läuft am Ende von `bake.ts`) misst deshalb jede achsparallele Fläche alle 14 cm mit 64 Strahlen und speichert das Verhältnis zum Raster an derselben Stelle, in Kacheln von 2 × 2 m. Alle Kacheln einer Map liegen als ein JPEG in derselben Datei `gi/<map>.json` (Format `render/gi/tiles.ts`). Der Shader (`render/gi/lightTiles.ts`) findet die Kachel über Ort und Richtung der Fläche in einer Tabelle, die Netze der Map brauchen dafür keine zweiten Bildkoordinaten; auch Leisten und Aufkleber bis 30 cm vor einer Wand bekommen deren Licht. Tabelle und Kacheln teilen sich eine Array-Textur. Fehlt eine Kachel, gilt das Raster unverändert. Schrägen, Tore und Glas haben keine.
- Berge hinter Frostline und Terrarium: `npx tsx tools/backdrop/mountains.ts [frostline|terrarium]` schreibt `public/assets/backdrop/<map>.json` (Höhengitter) und `<map>.jpg` (fertig beleuchtetes Bild), beide in Polarkoordinaten (rund 24 s; `VORSCHAU=1` rechnet klein in 10 s). Neu rechnen, wenn sich Map-Grenzen, Wahrzeichen oder Sonne der Map ändern; `mountains.test.ts` prüft die ersten beiden. Bis die Datei geladen ist, steht die einfache Fassung `buildMountains`.
- Spiegelungen des Ortes: Hinter dem Ladebildschirm nimmt `MapRenderer.captureProbes` die fertige Map rundum auf (Ultra 24 Stellen mit 256², Ausgewogen 16 mit 128², Wettkampf und Software-WebGL keine; `?probes=N` erzwingt eine Zahl). `render/gi/probePlan.ts` wählt die Stellen nach Abdeckung und merkt je Rasterpunkt die zwei nächsten, von dort sichtbaren. `render/gi/probes.ts` legt sie als Achteck-Abwicklung mit Rauheitsstufen in eine Array-Textur; der Shader rechnet die Spiegelrichtung auf den Raumquader um. Gilt bis Rauheit 0,72, darüber genügt das Lichtvolumen.
- Licht der Waffe: Die Waffenszene benutzt Lichtvolumen, Spiegelaufnahmen, Himmel und Sonnenrichtung der Map (`Viewmodel.setPlace`/`follow`), dazu ein schwaches Kantenlicht an der Kamera und eine eigene kleine Schattenkarte. Im Schatten der Häuser ist die Sonne aus und die Schattenkarte ruht. Zahl und Art der Lampen bleiben immer gleich, sonst übersetzt three.js die Shader neu.
- Textureinheiten: WebGL2 garantiert 16 je Shader, und genau 16 nutzt das aufwendigste Wandmaterial. **Eine weitere Textur passt nicht mehr hinein**, neue Daten müssen in eine vorhandene Array-Textur.
- Laden: `render/assets.ts` zählt alle Ladevorgänge. Der Ladebildschirm verschwindet erst danach, mit Zeitlimit; Fehler landen als Warnung in der Konsole. Die Spielauswahl lädt die gewählte Map schon im Menü (`game/prefetch.ts`), Umgebungsgeräusche kommen erst mit der Map, die sie braucht.
- Pakete: Der letzte Schritt jedes Builds (`apps/web/build/pack.ts`) fasst die 141 Modelle zu 46 Dateien `assets/packs/*` zusammen und trägt das Verzeichnis in `index.html` ein. Zusammen liegt, was auf denselben Maps gebraucht wird; Bilder über 128 KB bleiben eigene Dateien, weil Base64 sie um ein Drittel aufbläht. Pakete unter 100 KB liegen gemeinsam in `kleinzeug.json`. Die Zahlen sind verlustfrei nach Bytes sortiert und gepackt (`render/packCodec.ts`), ebenso Himmelslicht und Bergketten (`readBytes`). `tools/assets/optimize_jpegs.py` schreibt JPEGs ohne Verlust kleiner. **Modelle immer über `loadModel` (`render/packs.ts`) laden**, nie über einen festen Pfad: Im Entwicklungsserver kommen sie aus `public/`, im Build aus dem Paket. `PACKS_ALL=1 npx vitest run packs` vergleicht jedes Modell vor und nach dem Packen.
- Waffen: glTF-Modelle (`public/assets/weapons/*.gltf.json`). Der Puffer ist eingebettet und wird im Speicher zu GLB zusammengesetzt, ohne `data:`-URL. Der Grund für JSON: Manche Hosts, etwa die Artefakt-Vorschau, liefern `.glb` und `.hdr` nicht aus. Länge 1, Lauf nach −Z, Ursprung am Griff, ein Atlas-Material je Waffe. Das Viewmodel nutzt eine neutrale Studio-Umgebung (RoomEnvironment), damit Metall nicht den blauen Himmel spiegelt.
- Bewegungen der Ego-Ansicht: `tools/assets/convert_fp.py` (Zuordnung in `fp_config.py`) schreibt je Waffe alle Bewegungen als 16-Bit-Bilder (30/s) in dieselbe glTF-Datei (`asset.extras.fp`): Drehung aller Armgelenke, Lage der Waffe und ihrer Teile, dazu Handgelenk und Fingerbeugung für die Figuren. `render/fpanim.ts` spielt sie ab: `reloadPlan` nennt die Zeitpunkte von Magazin und Verschluss (auch für Ton und Figuren), `reloadFrame`/`shotFrame` verteilen die Bilder auf die Spielwerte der Waffe. Vier Bausteine halten die Bewegung flüssig: (1) `soften` rundet beim Laden harte Starts und Stopps der Aufnahmen (nicht bei Schüssen, Schlägen, zuschnappenden Teilen), (2) `samplePose` legt runde Kurven zwischen die 30 Bilder je Sekunde, lose Teile (`LOOSE`) wechseln verdeckt den Platz, (3) `SoftClock` läuft mit den Bildern statt mit den 64 Ticks (die Logik gibt nur die Richtung vor, `ahead` = Zeit seit dem letzten Tick), (4) `FpPlayer` startet eine neue Bewegung sofort und lässt Abstand und Schwung der alten gedämpft ausklingen; eine weit entfernte Hand bekommt dafür mehr Zeit. Einzelbilder mit echter Waffenlogik: `dev/viewmodel.html?ids=ak&play=switch|reload|empty|shot&from=0&to=1&n=12`; Messstand ohne Grafikkarte: `test/vmRig.ts`. `render/fphands.ts` ist das Armmodell, `PLACE` in `viewmodel.ts` die Lage im Bild. Die Aufnahmen bewegen nur Hände und Teile; Gewicht bekommt die Waffe von der Regie in `render/acting.ts`: `reloadKeys`/`reloadHits` kippen und stoßen sie passend zu den Zeiten aus `reloadPlan`, `drawView` lässt sie beim Ziehen hochschwingen, `lookOf` baut das Ansehen (F) aus Abschnitten der Nachlade- und Repetier-Aufnahmen plus Ansicht, Wurf oder Wirbel, `Heft` rechnet Trägheit, Sprung, Landung, Atmen und eine kleine Kamerabewegung. `turnHands` dreht Hände und Waffe, die Schultern bleiben; je Arm und Bild nur einmal aufrufen, sonst stimmt die gestreckte Armlänge nicht. An den Zeiten der Spiellogik ändert die Regie nichts. Neue Waffe: Eintrag in `fp_config.py`, Skript aufrufen, `visual.length` in `weapons.ts` auf die ausgegebene Länge setzen, `weapon_icons.py` aufrufen.
- Waffen der Figuren: `render/charGun.ts` liest dieselben Bilder und liefert Griffe für die IK in `rig.ts`; Zombie-Klauen (`render/zombieArms.ts`) werden weiter per IK bewegt.
- Skins: Das Muster richtet sich nach `asset.extras.tone` (nach Fläche gewichtete Grundhelligkeit, vom Umwandler berechnet); Linsen (`lens`, `clear`) bleiben frei.
- Draw Calls: Statische Deko und Hintergrund werden nach dem Aufbau je Material zu einem Mesh zusammengefasst (`MapRenderer.batchStatic`). Figuren sind Skinned Meshes (`render/rig.ts`: je Figur ein Netz mit einem Atlas-Material, von `tools/assets/prepare_figures.py` auf das gemeinsame Skelett umgerechnet, dazu eine Fernstufe mit denselben Ecken); Animationen laufen über einen `AnimationMixer` mit getrennten Ober-/Unterkörper-Clips, Waffe und Hände werden per Zwei-Knochen-IK gehalten. Waffenmodelle haben je ein Atlas-Material (1 Draw Call).
- Nachbearbeitung: N8AO (SSAO), zeitliche Kantenglättung, Bloom, AgX-Tonemapping, Vignette, SMAA; Viewmodel in eigener Szene (kein Clipping in Wände).
- Zeitliche Kantenglättung: `render/taa.ts` (Einstellung „Kantenglättung“, bei Ausgewogen und Ultra an, im Wettkampf-Profil nur SMAA). Das Bild wird je Bild um einen Bruchteil eines Bildpunkts versetzt und mit den vorigen verrechnet. Es gibt keine Bewegungsvektoren: Was sich selbst bewegt (Figuren, Leuchtspuren, Funken, Regen, Scherben), muss sich über den Alphakanal melden. **Neue bewegte Materialien brauchen deshalb `moving(material)` oder eine Mischung aus `render/blending.ts`**, nach `clone()`/`copy()` erneut, sonst ziehen sie Schlieren.
- Schaltbare Anlagen (alle Bomben-Maps): `MapDef.gates` (Tore; `kind` fehlt = Schott, `roll` = Rolltor von oben, `veil` = Vorhang ohne Kollision für Spieler und Kugeln; `lock` = Gegentür einer Schleuse), `MapDef.mists` (Bewässerung) und `MapDef.darks` (Licht einer Zone), Regeln in `packages/shared/src/sim/controls.ts`. Jeder lebende Spieler drückt Schalter mit der Benutzen-Taste; `aimedSwitch` ist die gemeinsame Regel für „angesehener Schalter“ (Server, Bots, Hinweis im HUD). Ein Schott schließt in sechs Stufen zu je 0,2 s, jede Stufe ist ein Paar Kollisionskörper mit eigener Kennung (`gateSliceId`); wer im Weg steht, hält es auf. Der Nebel ist gewöhnlicher Rauch mit Kennzeichen (`SmokeSnap`, letztes Feld), damit Sicht, Bots und Volumenrauch ohne Sonderfälle stimmen. Im Snapshot steht nur `ct` (fehlt in Grundstellung); `applyGates` überträgt ihn auf jede Kollisionswelt, auch auf die der Vorhersage. Das Navigationsraster entsteht mit offenen Schotts (`Controls.opened`), Bots öffnen ein geschlossenes, das auf ihrem Weg liegt; wann sie von sich aus schalten, steht in `sim/tactics.ts`. Vorhänge und Dunkelheit gehen auch in den Sichtbarkeitsfilter bzw. die Wahrnehmung der Bots ein. Bild: `render/controlsFx.ts`, `veil.ts` (Stoff), `darkPass.ts` (dunkle Zone im Nachbearbeitungsschritt), Minimap: `ui/Minimap.tsx`.
- Terrarium-Bauteile: `render/placesGarden.ts` (Kuppel, Basalt, Wasserfall, Algenreaktoren, Pflanzregale …), `render/gardenMaterials.ts` (Wasser, Algen, Kuppelglas als eigene Shader), `render/flora.ts` (Pflanzen aus einer Datei, gezeichnet über `trees.ts`), `render/monoTrain.ts` (Magnetbahn, nur Bild und Ton), `render/placesGlasshouse.ts` (Glastonnen, Tröge, Felsen, Kakteen, Baumstamm), `render/waterSpray.ts` (Tropfen und Gischt). Häuser: `facades.ts` ruft für das Thema `garden` `gardenFace.ts` auf; das legt Scheiben und Rahmen als Quader an und trägt Bögen, Bullaugen, Pflanzwände, runde Ecken und Dachtonnen in `plan.houses` ein, `gardenHouses.ts` zeichnet sie, `flora.ts` bepflanzt sie. Neue Tröge oder Felsen brauchen eine Kollision in der Karte (`style: 'proxy'`) in der Größe von `size`. Ein Schild, das im Atlas fehlt, bricht den Bau **aller** Orte einer Map ab; `places.test.ts` zeichnet deshalb jeden Ort jeder Map.
- Klang nur für eine Map: Liegen Aufnahmen in einer eigenen Datei (`fx_garden.mp3`), nimmt `audio.ts` sie vom allgemeinen Laden aus (`GARDEN_PACK`) und holt sie erst mit den Klangquellen der Map (`wantOwn`).
- Glas mit Spielregeln: `MapDef.panes` (Scheiben aus `facadeWall` und `MapBuilder.panes`), Zustand in `packages/shared/src/sim/glass.ts` (0 heil, 1 gesprungen, 2 offen), übertragen als `Snapshot.gl` (eine Ziffer je Scheibe, fehlt, solange alles heil ist) und als Ereignis `glass` mit Trefferstelle. Der Server entscheidet, der Client sagt Glas nicht voraus. Scheiben halten Spieler, abgelegte Waffen und Rauch auf, aber weder Kugeln noch Granaten noch Sicht. Das Wegenetz entsteht immer mit heilen Scheiben, sonst liefen Bots durch Fenster.
- Glas im Client: `render/glass.ts` (`MapGlass`) zeichnet Scheiben, Risse und Scherben. Die Fenster der Hauswände und Kioske (`FacadePane`) sind reine Darstellung: `wallHit` ordnet einen Einschlag dem Fenster zu, sie können je Spieler verschieden aussehen. Die Flugbahn der Scherben rechnet der Vertex-Shader, eine Scheibe kostet nur beim Zerbrechen Rechenzeit. Der Vorrat ist fest (18 Scheiben, bei niedrigen Effekten 6), die ältesten Scherben verschwinden zuerst. Alle Materialien stehen ab dem Laden in der Szene, damit der erste Bruch keine Shader übersetzt.
- Profile: Competitive / Balanced / Ultra, FPS-Limit. Dynamische Auflösung (`render/resolutionPilot.ts`): Ziel ist der Bildschirmtakt (`game/refreshRate.ts`), solange dafür nur die Schärfe über der Bildschirmauflösung sinken muss; darunter geht es erst, wenn 60 FPS nicht zu halten sind. Grundlage ist die Zeit der Grafikkarte (`render/gpuTimer.ts`), ohne sie die Bildzeit.
- Schattenkarte: `render/shadowCache.ts` ersetzt `renderer.shadowMap.render` für die Spielszene. Feste Teile der Map haben danach `castShadow = false` und stehen nur noch im Speicher. Wer ein festes Teil bewegt oder ausblendet, muss nichts tun: Es wird erkannt und ab da jedes Bild gezeichnet. Wer **Geometrie oder Material** eines festen Teils ändert, muss den Speicher selbst erneuern.
- Mauertiefe: `render/depthFill.ts` fasst alle deckenden Netze `brushes:*` und `static:*` in ein unsichtbares Tiefen-Netz zusammen, das zuerst gezeichnet wird. Ein solches Netz darf deshalb nie ausgeblendet werden oder Löcher per `discard` bekommen (sonst `userData.dynamic` setzen), sonst fehlt dahinter das Bild.
- Lampen: `render/lightRange.ts` überspringt im Shader Punktlichter außer Reichweite oder mit Farbe 0. Lampen brauchen eine endliche `distance`.
- Wurf- und Messerbewegungen: `render/actions.ts` macht aus den Snapshot-Flags (`actionOf`) kurze Abläufe für Waffenhalter, freie Hand und Oberkörper; `rig.ts` dreht um die Achse durch den Kopf, damit Bild und Trefferzone übereinstimmen. Vor jedem Mixer-Schritt setzt `RigCharacter.animate` die nachträglich gedrehten Knochen zurück, weil der Mixer unveränderte Werte nicht neu schreibt.
- Stürze: `render/ragdoll.ts` (Verlet, 17 Punkte, feste 90 Hz, nur Client). `Game` merkt sich den letzten Treffer je Spieler, `CharacterModel` übergibt ihn beim Wechsel lebend → tot. `conserve()` lässt die Gesamtenergie nur sinken, damit Gelenkgrenzen den Körper nicht hochschleudern; ruhende Leichen rechnen nicht mehr. Kollision über `CollisionWorld.pushSphere`.
- Wunden und Blut: `render/wounds.ts` erweitert die Figuren-Materialien um bis zu 8 Wunden je Figur (Position im Ruhezustand des Netzes, erste Wunde klont das Material). `render/bloodDecals.ts` hält Spritzer und Lachen in einem Instanz-Netz. Beides ist reine Darstellung; der Server liefert nur den Trefferpunkt im `hit`-Event.
- Bester Spieler der Runde: Auswahl in `BombMode.pickMvp` (Server, Teil des `round`-Events). `render/mvpStage.ts` zeichnet die Figur in ein eigenes Ziel und legt sie nach dem Post-Processing in das Bildfeld `#mvp-slot` der HTML-Einblendung. Neue Zusatzbilder über dem Spiel gehören ebenfalls in den `post`-Durchgang von `RenderSystem.render`.
- Bäume und Fenster: `render/trees.ts` (echte Modelle, Wind im Vertex-Shader); Räume hinter Scheiben berechnet der Fenster-Shader in `facades.ts` (Interior Mapping), es gibt dahinter keine Geometrie.
- Kopf und Trefferzone: `RigCharacter.fitHead` führt die Figur so nach, dass der Kopf auf der Kopfkugel aus `hitbox.ts` liegt; die Füße bleiben per Bein-IK auf ihrer Höhe. Wer die Trefferzone ändert, muss `fitHead` mitziehen (`ragdoll.test.ts` prüft es).
- Arme: `addArmHelpers` hängt je Arm 7 Hilfsknochen an das Vorlage-Skelett, `spreadArmWeights` verteilt die Hautgewichte einmal beim Laden. Animation, IK und Fallphysik kennen nur die echten Knochen; `ArmHelpers.update` leitet die Hilfsknochen am Ende jedes Bildes ab (0,03 ms je Figur, Prozessor der Testmaschine).
- Rückstoß: Server und Vorhersage rechnen mit `gun.recoilPitch/recoilYaw` (volle Abweichung der Kugel). `game/recoil.ts` macht daraus nur Darstellung: `ViewRecoil` führt die Kamera weich um `VIEW_RECOIL` (45 %) mit, `Shock` ist der kurze Rückschlag der Waffe. Wer Muster ändert, muss die Seitenbalance der Bots neu messen (`comp` in `sim/bots.ts`).
- Mündungsfeuer: `render/flash.ts` zeichnet einmal einen Bildsatz mit mehreren Formen; Viewmodel und Mitspieler nutzen denselben.
- Deckungsgleiche Flächen: `render/declash.ts` rückt Flächen auseinander, die auf derselben Ebene liegen (nur Darstellung, 4 mm). Neue Bauteile an Wänden brauchen mindestens diesen Abstand; `declash.test.ts` prüft alle Maps.
- Unverwechselbare Orte (Markttor, Metro, Tankstelle, Tempel …): Ein Ort ist ein Dekor-Eintrag in der Map-Datei. `maps/coverProps.ts` legt seine Kollision fest (gilt für Server, Bots und Schüsse), `render/places.ts` (Neon, Dustfront), `placesIndustrial.ts` (Ironworks), `placesArctic.ts` (Frostline), `placesGarden.ts` (Terrarium), `placesZombie.ts` (Outbreak) und `placesZombieNorth.ts` (Last Train, Whiteout) zeichnen ihn oder ergänzen das geladene Modell. `render/placeKit.ts` sammelt alle gezeichneten Teile einer Map in einem Netz je Material, ein weiterer Ort kostet deshalb kaum Zeichenaufrufe. Schilder kommen aus einem Bogen je Map-Thema (`placeTextures.ts`, `placeSigns.ts`, `placeSignsZombie.ts`). Die Kollision der Zombie-Orte steht in `maps/coverZombie.ts`. Leuchtende Teile stehen zusätzlich in `render/placeLamps.ts`; sie gehen in das vorberechnete Licht ein, nach Änderungen daran `npx tsx tools/gi/bake.ts <map>` ausführen (`gi.test.ts` meldet veraltete Dateien). Neue Arten gehören in `furniture.test.ts`.
- Flüsse und Brücken: `Area.pit` (Tiefe in m) hebt in `builder.layout()` ein Becken mit Kaimauern und Wasser aus. Nicht begehbare Fläche: Ufer und Brücken brauchen einen Zaun (`b.meshFence`, durchschießbar, 4,4 m hoch). Spätere Flächen, die über das Becken laufen, werden zur Brückenplatte mit Wasser darunter; die Reihenfolge in der Liste entscheidet. Die weite Bodenebene der Kulisse (`mapRenderer.buildBackdrop`) hat deshalb ein Loch über dem Spielfeld.
- Im Wind bewegter Stoff braucht `material.userData.sways = true`. Sonst zeichnet `depthFill.ts` ihn unbewegt in die Tiefe und reißt Löcher in das Bild dahinter.
- Schwebender Staub und Pulverschnee: `render/motes.ts`. Teilchen werden nie schmaler als 2,5 Bildpunkte gezeichnet (dafür blasser), damit sie beim Umsehen nicht verschwinden und wiederkommen. Die Bewegung rechnet der Shader.
- Kein Flackern als Stilmittel: Lampen und Hologramme pulsieren weich (`softPulse()` in `render/holo.ts`), hartes An/Aus wirkt im Spiel wie ein Darstellungsfehler. Berechnete Muster in Shadern (`textures.ts`) blenden Details aus, die feiner als ein Bildpunkt sind (`wPix`).
- Laufen: `render/gait.ts` mischt echte Bewegungsaufnahmen (`characters/motion.gltf.json`, 27 Ausschnitte, erzeugt von `tools/assets/prepare_motion.py`) nach Richtung und Tempo und führt jeden Fuß einzeln: Steht er, bleibt er an seiner Stelle in der Welt (`feet[k].at`), sonst folgt er der Aufnahme. Jeder Fuß hat eine eigene Phase (`own`), damit ein Tempowechsel ihn nicht springen lässt; ein zu weit entfernter Fuß hebt kurz ab und setzt neu auf, statt zu rutschen. `legs()` in `render/rig.ts` setzt die Beine per IK darauf. Zombies nutzen dieselbe Beinarbeit mit eigenen Gangarten (`shamble`).
- Licht auf Figuren: `woundable()` in `render/wounds.ts` ergänzt Untergrenze und Lichtsaum; `FIGURE_LIGHT` wird je Map aus der Helligkeit des Lichtvolumens gesetzt.
- Waffen am Boden: `packages/shared/src/sim/drops.ts` (nur Bombenmodi). `aimedDrop` ist die gemeinsame Regel für „angesehene Waffe“ – der Server entscheidet damit, der Client zeigt damit den Hinweis. Snapshot-Feld `dw` (Zentimeter, ganze Zahlen), je Team gefiltert über `seen`. `render/groundWeapons.ts` zeigt sie mit derselben Verzögerung wie die Figuren. Das Aufheben wird im Client nicht vorhergesagt, sondern kommt mit dem nächsten Snapshot.
- Rechenzeit der Figuren: `rotateBoneAxis` und `turn` rechnen die Matrizen darunter nicht mehr selbst neu; `fitHead` tut es am Ende einmal. Wer dazwischen `matrixWorld` direkt liest, muss vorher aktualisieren (`getWorldPosition` und `localToWorld` tun das selbst).
- Haltung beim Laufen: `steady` dreht die Brust auf die Schießhaltung aus dem ruhigen Stand (`stance`), plus Vorlage nach Lauftempo und das gedämpfte Schwingen der Brust aus der Aufnahme (`gait.pose.sway`); der Kopf wird zurückgedreht, damit er in der Trefferkugel des Servers bleibt. `hips` verteilt seitliches Laufen auf Becken und Beine.
- Aussehen der Figuren: `packages/shared/src/looks.ts` (`TEAM_LOOKS`, `lookOf`), je Seite vier: 1 RAVEN, 2 AEGIS, 3 Überlebende in Zombie Escape (`SURVIVORS`). `Simulation.joinTeam`/`swapTeam`/`setLooks` vergeben die Nummer, das Roster überträgt sie als `lk`, der Wunsch kommt über `MSG.LOOKS` (Einstellung `looks`). Eine neue Figur braucht: Eintrag in `SOURCES`/`FIGS` von `tools/assets/prepare_figures.py`, Datei `characters/fig_<figur>.gltf.json` mit eingebetteten Texturen (Farbe/Normalen/ORM), Eintrag in `FIGURES` (`render/rig.ts`), Griffe (`gripFit.ts`, eigene Datei oder Verweis auf eine Figur mit gleichen Händen) und Credits. `fitDetail` halbiert die Texturen im Profil Wettkampf und auf Grafikkarten ohne Kompression.
- Finger der Figuren: Die Griffe kommen aus den Ego-Bewegungen, passen aber nicht auf die dickeren Handschuhe. `apps/web/test/gripfit.test.ts` rechnet deshalb je Figur und Waffe Handversatz und Fingerbeugung aus und schreibt `render/gripFit.<figur>.json`. Nach Änderungen an Waffenmodellen, Figuren oder Ego-Bewegungen neu rechnen (rund 30 s): `for k in aegis raven survivor; do BAKE=$k npx vitest run apps/web/test/gripfit.test.ts & done; wait`. `CharGun.fitted` blendet die Anpassung aus, sobald die Hand den Griff verlässt (Nachladen).
- Laufen in der Ich-Ansicht: `render/stride.ts` liefert Drehung und Verschiebung um den Griff; der Takt rastet auf den Weg seit dem letzten Schrittgeräusch ein. `turnHands` bewegt damit Hände und Waffe, die Schultern bleiben stehen.
- Detailstufe der Figuren: `render/lod.ts` legt aus Kameraabstand und Sichtkegel fest, wie oft der `AnimationMixer` samt IK läuft (1/2/3/6 Bilder) ab wann das einfachere Netz gezeigt wird (20 m, durchs Zielfernrohr zählt die scheinbare Entfernung) und ab wann Figur und Waffe keinen Schatten mehr werfen; `Game.lodFor` setzt das je Figur vor `CharacterModel.update`.
- Leistungstest: `game/benchmark.ts` baut aus dem Bot-Navigationsraster eine feste Kamerafahrt (geglättet, mit Sichtlinienprüfung gegen die Kollision) und wertet die ungedrosselten Bildzeiten aus; die Verbindung ist eine `LocalConnection` mit `benchmark: true` (Zuschauer in Team 0, 5 gegen 5 Bots).
- Effekte: Mündungsfeuer mit Licht, Tracer, Einschläge je Material (Partikel + Decals), Blut, Explosionen, Blendgranate, Rauch als Volumen (siehe unten).
- Rauch: `packages/shared/src/smoke.ts` füllt von der Granate aus 740 Zellen (0,6 m) durch freien Raum – durch Türen und um Ecken, nicht durch Wände. Splittergranaten reißen ein Loch (4,4 m), Schüsse schneiden für Sekundenbruchteile einen Tunnel. Server (Sicht der Bots, Blendgranaten) und Client rechnen aus Ort und Alter dieselbe Dichte; übertragen wird nur der Ort. `render/smoke.ts` tastet das Volumen halb aufgelöst mit Strahlen ab und legt es tiefenrichtig über das Bild. Dichte und Löcher sind auf jeder Grafikstufe gleich, damit niemand über die Einstellungen hindurchsieht.
- Waffensymbole: `tools/assets/weapon_icons.py` rendert die eigenen Waffenmodelle zu weißen Umrissbildern (`src/assets/icons`); Kill-Feed, Waffenleiste, Teamleiste und Kaufmenü nutzen dieselben Bilder.
- Aufstellung und MVP: `render/mvpStage.ts` zeichnet eine bis fünf Figuren in ein eigenes Ziel und legt es an die Stelle eines HTML-Platzhalters. Das Hauptmenü hat mit `ui/MenuStage.tsx` eine eigene kleine Szene (Figur mit Waffe und Skin aus dem Loadout, drehbar; ohne Grafikkarte nur ein Standbild).

## Audio

Aufnahmen (CC0 und CC BY 3.0, siehe `CREDITS.md`; `public/assets/sounds/`, gebaut mit `tools/assets/prepare_sounds.py`, Verzeichnis `soundManifest.gen.ts`):

- Schüsse je Waffe als Nah- (Stereo, 256 kbit/s) und Fernaufnahme mit Überblendung nach Entfernung und mehreren Varianten.
- Nachladen in Phasen; die Zeitpunkte (Sekunden) kommen aus `reloadPlan` und `cycleTime`, passen also immer zur Bewegung. `stopReload` lässt geplante Geräusche verstummen, wenn das Laden abbricht (Schuss, Wechsel, Tod).
- Dauer des Nachladens: immer `reloadSeconds(def, leer, Patronen)` aus `gunplay.ts` (kürzer mit Patrone im Lauf, bei Schrotflinten je Patrone), Fortschritt `reloadProgress(gun)`. `reloadTime` nie direkt verwenden.
- Schritte und Einschläge je Material, Landen, Hülsen, Explosionen, Zombies.

Errechnet sind nur Bombenpiepen, Menü- und Treffertöne, Sirene, Tor-Motor, Überschallknall, Hall sowie einfache Ersatztöne, solange Aufnahmen noch laden. Räumlich per `Place` (siehe Raumklang), Distanz-Tiefpass, Verdeckung per Sichtlinien-Test, Schallverzögerung. Wichtige Klänge (Bombe) haben mit `prio` Vorrang und mit `BOMB_BEEP` eigene Werte für Reichweite und Verdeckung.

Raumklang (`game/audio/spatial.ts`, `echoes.ts`, `reverb.ts`):

- `outputMode(Einstellung, Kanäle des Geräts)` wählt Kopfhörer, zwei Boxen, 5.1 oder 7.1. `wireOutput()` baut das Ende der Klangkette zur Laufzeit um (Einstellung geändert, Gerät gewechselt).
- `Place` ersetzt `PannerNode`: bei Kopfhörern HRTF, sonst eigene Pegel je Lautsprecher (`speakerGains`, Summe der Leistungen immer 1). Neue räumliche Klänge immer über `Place`, nie direkt über einen `PannerNode`, sonst bleiben sie bei Surround vorn.
- Kanäle 5.1: 4/5 hinten. 7.1: 4/5 hinten, 6/7 Seite (Reihenfolge von Chromium unter Linux nachgemessen; `audioSwapRear` tauscht sie). Der Bass (Kanal 3) bekommt nur Druckwellen über `toSub`, nie eine Richtung.
- `findEchoes` sucht etwa 2,5×/s Wände, `EchoField` hält vier dauerhafte Verzögerungsleitungen; Klänge mit `echo` laufen hinein.
- `AudioContext`-Kanalzahl und `channelCountMode: explicit` an allen breiten Bussen sind nötig, sonst mischt der Browser auf Stereo herunter.

Umgebungsatmo (`game/audio/ambience.ts` + `AudioEngine.setAmbience/updateAmbience`, Dateien aus `tools/assets/prepare_ambience.py`):

- Je Map-Thema ein Preset aus Flächen (CC0-Schleifen, je vier versetzte Abspielköpfe an festen Himmelsrichtungen), prozeduralem Windpfeifen (Rauschen durch zwei wandernde Bandpässe) und zufälligen Einzelgeräuschen in 18–200 m Entfernung (HRTF).
- Schleifen liegen mit 0,5 s periodischem Vor-/Nachlauf in der Datei; gespielt wird nur `loopStart..loopEnd`, damit die Naht auch bei nicht entfernter MP3-Encoder-Verzögerung sauber bleibt.
- `enclosure()` prüft ~5×/s per Strahlen (Decke nach oben, Wände seitlich), wie „drinnen“ der Hörer ist; die Atmo wird dann per Tiefpass und Pegel gedämpft. Gitter (shootThrough) zählen nicht.
- Eigener Pfad am Kompressor vorbei direkt in den Master, Lautstärke über `settings.ambienceVolume`; Blendgranaten-Pfeifen dämpft auch die Atmo.
- Klangquellen an Objekten (`game/audio/emitters.ts`): aus den Deko-Objekten der Map abgeleitet (ac_unit, neon_sign, radar, pipe, Hubschrauber). Pro Frame werden die höchstens 6 nächsten innerhalb ihrer Hörweite erzeugt bzw. ausgeblendet; je Quelle ein `Place`, Verdeckungs-Tiefpass (Sichtlinie, 2×/s), eigener Bus an der Außen-Dämpfung vorbei.
- Hall: zwei Faltungshallgeräte (Außenhall je Map, Innenraumhall fest), Mischung nach `enclosure()`.
