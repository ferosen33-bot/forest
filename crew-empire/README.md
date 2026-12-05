# 👑 Crew Empire – 3D-Handyspiel (Basis)

Du bist der Boss einer kleinen Crew in einer Neon-Großstadt bei Nacht. Rekrutiere Mitglieder,
schalte die Wachen rivalisierender Gangs aus, erobere ihre Reviere, erledige Aufträge – und steig
Level für Level bis zum **Paten** auf.

![Crew Empire](docs/screenshot-1.png)

Technik: **Three.js** (WebGL, PBR, HDR) + **TypeScript** + **Vite**. Läuft im Handy-Browser und lässt sich
mit **Capacitor** als echte Android-/iOS-App verpacken.

## Was schon drin ist

| Bereich | Inhalt |
| --- | --- |
| **Grafik** | PBR-Materialien, HDR-Rendering, AgX-Tone-Mapping, weiche Schatten, Umgebungsverdeckung (N8AO), Bloom für Neon & Lichter, SMAA, Farbkorrektur/Vignette/Filmkorn, Regen, nasser Asphalt mit spiegelnden Pfützen, Umgebungs-Map (IBL) für Lack- und Glasreflexe, volumetrische Lichtkegel, Nachthimmel mit Sternen & Mond, Nebel |
| **Grafikstufen** | Niedrig / Mittel / Hoch / Ultra – automatische Erkennung beim Start, senkt sich selbst bei zu wenig FPS, im Menü umschaltbar |
| **Stadt** | Prozedural: 5×5 Blöcke, Hochhäuser (4 Fassadenstile mit leuchtenden Fenstern), Läden mit Neonschildern und Markisen, Laternen, parkende Autos, Müllcontainer, Fahrbahnmarkierungen, Skyline am Horizont. Alles zu wenigen Draw Calls zusammengefasst (handytauglich) |
| **Figuren** | Prozedurale Figuren mit Gelenken und Animationen (Gehen, Rennen, Schlagen, Treffer, K.O.), zufällige Outfits je Gang |
| **Level-System** | XP-Kurve bis Level 50, Rangtitel, mehr Leben/Schaden pro Level, mehr Crew-Plätze |
| **Crew** | Im HQ rekrutieren (wird teurer), Mitglieder folgen in Formation, kämpfen mit, stehen nach K.O. wieder auf |
| **Reviere** | 16 Kreuzungen, bewacht von 3 Rivalen-Gangs (Stärke steigt mit Entfernung). Wache ausschalten → im Ring stehen → erobert → Schutzgeld alle 45 s |
| **Aufträge** | Telefonzellen: Lieferung in Zeitlimit, Belohnung nach Entfernung und Level |
| **Steuerung** | Handy: Joystick links, Kamera wischen rechts, Pinch-Zoom, Buttons. PC: WASD, Shift, Leertaste/F, E, Maus |
| **HUD** | Level, XP, Geld, Crew-Liste mit Lebensbalken, drehende Minikarte, Ziele, Eroberungsbalken, Meldungen |
| **Speichern** | Automatisch im Browser (localStorage) |

## Starten

```bash
cd crew-empire
npm install
npm run dev        # http://localhost:5174
npm test           # Unit-Tests
npm run build      # Produktions-Build nach dist/
```

**Auf dem Handy testen:** PC und Handy ins gleiche WLAN, `npm run dev` starten und auf dem Handy die
Adresse öffnen, die Vite unter „Network“ anzeigt (z. B. `http://192.168.0.23:5174`). Querformat halten.
Über „Zum Startbildschirm hinzufügen“ läuft es im Vollbild wie eine App.

## Als Android-/iOS-App bauen (Capacitor)

```bash
npm install @capacitor/android      # einmalig
npx cap add android                 # einmalig, erzeugt den Ordner android/
npm run android                     # baut, kopiert nach android/ und öffnet Android Studio
```

In Android Studio dann auf ▶ drücken (Handy per USB) oder eine APK/AAB erstellen.
Für iOS genauso mit `@capacitor/ios`, `npx cap add ios` und `npm run ios` (braucht einen Mac mit Xcode).

## Projektaufbau

```
src/
  main.ts               Startbildschirm, Menü
  config.ts             Grafikstufen + Spielbalance (Schaden, Leben, Belohnungen …)
  core/
    Game.ts             Hauptschleife, verbindet alle Systeme
    Graphics.ts         Renderer + Post-Processing (AO, Bloom, SMAA, Grading)
    CameraRig.ts        Third-Person-Kamera mit Gebäude-Kollision
    Input.ts            Touch-Joystick, Buttons, Tastatur, Maus
    EventBus.ts         Ereignisse zwischen Spiellogik und HUD
  world/
    City.ts             Stadtgenerator
    Textures.ts         Prozedurale PBR-Texturen (Asphalt, Fassaden, Neon …)
    Sky.ts              Nachthimmel + Umgebungs-Map
    LightPool.ts        Dynamische Laternenlichter
    Rain.ts, Collision.ts, GeometryBucket.ts
  entities/
    Character.ts        Bewegung, Leben, Nahkampf
    CharacterModel.ts   Figur + Animationen
  game/
    Progression.ts      Level/XP/Crew-Größe/Preise (getestet)
    Crew.ts             Rekrutieren + Crew-KI
    Turf.ts             Reviere + Rivalen-KI
    Jobs.ts             Aufträge
    Factions.ts         Gangs, Namen, Outfits
    State.ts            Spielstand
  ui/HUD.ts             Oberfläche + Minikarte
```

## Ideen zum Erweitern (Stück für Stück)

- **Echte 3D-Modelle:** Figuren als GLB (z. B. aus Blender/Mixamo) mit `GLTFLoader` laden und in
  `CharacterModel` die prozedurale Figur ersetzen – Schnittstelle (`update`, `punch`, `hit`, `setKnockedOut`) bleibt gleich.
- **Online-Mehrspieler:** Server (z. B. Colyseus oder Nakama) für Gang-gegen-Gang, Chat, Bestenliste.
  Gute Stelle zum Andocken: `GameContext` und `EventBus`.
- **Fahrzeuge:** Die parkenden Autos sind schon da – einsteigen und fahren als nächstes System.
- **Upgrades & Shop:** Ausrüstung, Waffen, Crew-Spezialisierungen (Kämpfer, Fahrer, Hacker).
- **Rivalen schlagen zurück:** Gangs greifen deine Reviere an, du musst sie verteidigen.
- **Mehr Auftragsarten:** Vorlage in `Jobs.ts` (Eskorte, Rennen, Überfall …).
- **Story & Missionen**, Tag/Nacht-Wechsel, Sound & Musik.
- **Balance anpassen:** alles zentral in `config.ts` und `game/Progression.ts`.

Tipp: In der Browser-Konsole ist das laufende Spiel als `window.game` erreichbar, z. B.
`game.state.cash = 99999` zum Testen.
