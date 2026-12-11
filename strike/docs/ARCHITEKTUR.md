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
 │  └─ WebAudio (HRTF)                  │  (Colyseus) │  └─ Simulation (shared, autoritativ) │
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
| Eingaben | `UserCmd {seq, buttons, yaw, pitch, viewTick, sw}` je Tick; jedes Paket enthält die letzten 3 Kommandos (Redundanz gegen Verlust) |
| Server-Validierung | `sanitizeCmd` (Typen, Wertebereiche, Winkel), Token-Bucket pro Spieler (`maxCmdBurst`) gegen Speedhacks/Flut, harte Geschwindigkeitsgrenze, Feuerrate/Munition/Nachladen/Kauf/Schaden ausschließlich serverseitig |
| Snapshots | alle 2 Ticks (32 Hz), pro Client: eigener Zustand (`SelfState`) + kompakte Arrays aller Spieler/NPCs/Granaten/Rauch; Ereignisse gefiltert (Käufe nur fürs Team, Blendung nur für Betroffene, Team-Chat nur fürs Team) |
| Vorhersage | `Predictor` simuliert eigene Kommandos sofort; Abgleich bei jedem Snapshot über `ack` (letzte verarbeitete Sequenz), unbestätigte Kommandos werden nachgerechnet; kleine Abweichungen werden optisch geglättet, große (>1,5 m) sofort übernommen |
| Respawn/Teleport | Spawn-Zähler `sp` im `SelfState` → harte Übernahme inkl. Spawn-Blickrichtung |
| Interpolation | Darstellung anderer Spieler ~2 Snapshot-Intervalle + Jitter-Puffer in der Vergangenheit (Anzeige im Netz-Overlay) |
| Lag Compensation | Ringpuffer der Spielerposen (64 Ticks); Treffer werden zum `viewTick` des Schützen zurückgespult, begrenzt auf 250 ms (`GAME.maxRewind`) |
| Reconnect | Colyseus `allowReconnection` (Ranked 120 s, sonst 30 s); Client fordert danach per `MSG.RESYNC` INFO/Roster an |
| Uhrabgleich | Server-Tick-Schätzung aus Snapshot-Ankunft (schnell nach oben, langsam nach unten) |

## Spielregeln (Server)

- `BombMode`: Aufwärmen, Kaufphase, Runde, Bombe (2 Zonen je Map, Legen 3,2 s, Timer 40 s, Entschärfen 10 s / 5 s mit Set),
  Rundenende, Halbzeit mit Seitenwechsel (Ranked MR12 → 13 Siegrunden; Unranked 8), Wirtschaft (Siegesprämie, Verlustserie,
  Kill-Belohnung je Waffe), Matchende. Bei Abbruch eines kompletten Teams: Aufgabe (`forfeit`).
- `ZombieMode`: Countdown, Mutterzombie, Infektion durch Klauen, NPC-Horde (normal/schnell/schwer) mit serverseitiger
  Navigation, Etappen mit Halte-Zonen/Schaltern/zeitgesteuerten Toren, Etappen-Checkpoints (Zombie-Respawnpunkte rücken nach,
  Tore schließen hinter den Überlebenden), Evakuierungszone; Hordengröße und Zombie-Lebenspunkte skalieren mit der Zahl der Überlebenden.
- `PracticeMode`: Trainingsarena, freie Ausrüstung, Zielscheiben (statisch/bewegt) mit Trefferanalyse.

## Ranked / Matchmaking

- Warteschlange in eigenem Raum (`ranked_queue`): nur registrierte Konten, keine laufende Sperre, kein laufendes Ranked-Match.
- Suchfenster ±100 MMR, wächst um 8/s bis ±800; beidseitig passende Fenster; nie derselbe Benutzer doppelt.
- Teams per Snake-Draft + Tausch-Optimierung nach verdecktem MMR. Sichtbar ist nur der Rang (13 Stufen) nach 5 Platzierungsspielen.
- Ready-Check (15 s). Ablehnen/Verpassen → eskalierende Matchmaking-Sperre (60 s … 1 h), Zurücksetzen nach 24 h.
- Abbruch (Reconnect-Frist verstrichen) → Wertung als Niederlage mit Zusatzabzug und eskalierende Ranked-Sperre (10 min … 7 Tage).
- Ranked-Matches enthalten **keine Bots**. Bots in anderen Modi tragen immer das Präfix „BOT“ und sind in Punktetafel/Ergebnis markiert.
- Saisons: Spalte `season` in den Match-Daten, aktuelle Saison zentral in `store.ts` (`SEASON`).

## Bewusste Abweichungen von der Vorgabe

| Vorgabe | Entscheidung | Begründung |
| --- | --- | --- |
| Rapier für Kollisionen | eigene deterministische Kollision (Achsen-Quader + Rampen, Kapsel-ähnlicher Spielerkörper, Stufen, Kopffreiheit) | Maps bestehen aus achsenparallelen Brushes; der identische Code läuft auf Server und Client ohne WASM-Initialisierung und ist bitgenau reproduzierbar (Determinismus-Test). Rapier bleibt Option für spätere komplexe Geometrie. |
| WebGPU mit WebGL2-Fallback | **nur WebGL2** | Die eingesetzte Nachbearbeitung (pmndrs `postprocessing`, N8AO-SSAO) läuft nur mit dem WebGL-Renderer. Ein WebGPU-Pfad wurde nicht implementiert. |
| GLTF/PBR-Assets | prozedurale Geometrie, Texturen (Albedo/Normal/Roughness/Metalness, Canvas-generiert) und Sounds (WebAudio-Synthese) | Es gibt keine lizenzierten Assets im Projekt; „Erfinde keine angeblich vorhandenen Assets“. Materialien sind PBR (`MeshStandardMaterial`). Ein GLTF-Import ist vorbereitet möglich, aber nicht eingebaut. |
| Redis optional | nicht verwendet | Ein Prozess hält alle Räume. Horizontale Skalierung (Colyseus Redis-Presence/Driver) ist nicht umgesetzt. |
| Spielerkollision | Spieler blockieren sich nicht gegenseitig | Vereinfachung; vermeidet Vorhersagefehler durch fremde Körper. |

## Sicherheit und Grenzen des Anti-Cheats

Umgesetzt: autoritativer Server (Bewegung, Schüsse, Schaden, Munition, Käufe, Regeln), Eingabevalidierung,
Kommandodrosselung, Rückspul-Limit, Rate-Limits für REST/Chat/Käufe, Passwort-Hashing (scrypt), Sitzungstoken nur gehasht
gespeichert, keine Geheimnisse im Frontend (das interne Raum-Geheimnis für Ranked-Räume existiert nur im Serverprozess),
Gegnergeld wird nicht an das andere Team übertragen, private Server erscheinen nicht in der Liste.

**Nicht ausgeschlossen werden können** (und das wird auch nicht behauptet):
- **Wallhacks/ESP**: Positionen aller Spieler werden an alle Clients gesendet (keine Sichtbarkeitsfilterung/PVS).
- **Aimbots/Triggerbots**: Eingaben eines manipulierten Clients sind von menschlichen nicht sicher unterscheidbar.
- **Client-Manipulation** allgemein: Browser-Code ist vollständig einsehbar und veränderbar.

## Grafik

- Three.js 0.187 (`WebGLRenderer`), PBR-Materialien, Schatten (PCF), Umgebungslicht über PMREM-Himmel, Nebel je Theme.
- Nachbearbeitung: N8AO (SSAO), Bloom, AgX-Tonemapping, Vignette, SMAA; Viewmodel in eigener Szene (kein Clipping in Wände).
- Profile: Competitive / Balanced / Ultra; dynamische Auflösung (Ziel ~60 FPS, Skala 0,5–1), FPS-Limit.
- Effekte: Mündungsfeuer mit Licht, Tracer, Einschläge je Material (Partikel + Decals), Blut, Explosionen, Blendgranate, volumetrisch wirkende Rauchwolken (Sprites).

## Audio

Prozedurale Synthese (keine Samples): Schüsse je Waffenprofil, Schritte je Untergrund, Nachladen, Treffer, Explosionen,
Zombies, UI. Räumlich per `PannerNode` (HRTF), Distanz-Tiefpass, Verdeckung per Sichtlinien-Test, Schallverzögerung.
