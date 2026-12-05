# 🌴 Crew Empire: Solara Bay – Open-World-RP fürs Handy

Ein Open-World-Rollenspiel in einer sonnigen Küstenstadt: pastellfarbene Art-déco-Häuser, Palmen,
Strand, Sonnenuntergang und Neon bei Nacht. Erstelle deinen Charakter, fahr durch die Stadt, verdien
Geld als Taxifahrer oder Kurier, kauf dir Autos, bau eine Crew auf, erobere Gang-Reviere – und leg dich
mit der Polizei an, wenn du dich traust.

Das Spiel ist **eigenständig**: Stadt, Figuren, Namen und Optik sind selbst gemacht. Es ist von
RP-Servern und modernen Open-World-Spielen inspiriert, kopiert aber keins davon.

![Sonnenuntergang auf dem Ocean Drive](docs/screenshot-1.png)
![Mittag an der Promenade](docs/screenshot-2.png)
![Nacht in Downtown mit Handy](docs/screenshot-3.png)
![Penthouse mit Pool](docs/screenshot-4.png)
![Getunter Sportwagen mit Unterbodenneon](docs/screenshot-5.png)
![Tuning-Werkstatt Neon Motors](docs/screenshot-6.png)

Technik: **Three.js** (WebGL, PBR, HDR) + **TypeScript** + **Vite**. Das Spiel läuft im Handy-Browser
und lässt sich mit **Capacitor** als Android- oder iOS-App verpacken.

## Was drin ist

| Bereich | Inhalt |
| --- | --- |
| **Stadt** | Prozedurales „Solara Bay“: 5×5 Blöcke, Downtown mit Glastürmen, pastellfarbene Art-déco-Häuser zum Strand hin, Läden mit Neonschildern, Polizeirevier, HQ. Dazu eine Strandpromenade mit Palmen, Sonnenschirmen, Liegen und Rettungstürmen sowie ein Meer mit eigenem Wasser-Shader (Fresnel, Sonnenglitzern, Schaum) |
| **Tag & Nacht** | Eine Spielstunde pro echter Minute. Sonne geht über dem Meer auf und hinter der Skyline unter. Goldene Stunde, pinker Sonnenuntergang, Sterne, Mond und Wolken. Fenster, Laternen, Neon und Scheinwerfer schalten sich passend ein, Spiegelungen (IBL) folgen der Tageszeit |
| **Grafik** | PBR, HDR, AgX-Tone-Mapping, Schatten, Umgebungsverdeckung (N8AO), Bloom, SMAA und Farbkorrektur. Palmen wiegen im Wind. 4 Grafikstufen, die bei zu wenig FPS automatisch gesenkt werden |
| **Fahren** | 7 Fahrzeugtypen: Limousine, Sportwagen, SUV, Taxi, Streife, Van, Muscle-Car. Arcade-Fahrphysik mit Drift (Handbremse), Federung, Schäden, Hupe und Radio. Die Kamera schwenkt hinter das Auto, das Sichtfeld wird mit der Geschwindigkeit weiter |
| **Verkehr & Leben** | KI-Autos fahren auf ihrer Spur, biegen ab, halten vor Hindernissen und hupen. Passanten in Sommer-Outfits laufen um die Blöcke und über die Promenade und fliehen bei Gewalt |
| **Polizei** | 5 Fahndungssterne. Streifen verfolgen dich über das Straßennetz, Polizisten steigen aus und greifen ein. Wer außer Sicht bleibt, hängt sie ab. Bei einer Festnahme zahlst du Kaution und startest am Revier |
| **RP-Jobs** | 🚕 Taxi: Fahrgäste abholen, ans Ziel bringen, Trinkgeld für schnelle Fahrten. 📦 Kurier: Lieferungen von Telefonzellen. ⚑ Gang-Reviere: bringen Schutzgeld |
| **Wohnungen** | 4 Immobilien zum Kaufen, direkt an der Haustür (Haus-Symbol): Motelzimmer (3.000 $), Apartment Midtown (9.000 $), Strandloft mit Meerblick (24.000 $), Penthouse mit Pool (60.000 $). Begehbare Innenräume, eingerichtet je nach Stufe, mit Fensterpanorama passend zur Tageszeit. Im Bett schlafen (Zeit vorspulen, voll heilen), Kleiderschrank (Outfit ändern), Fernsehen (Bay News). Nach einem K.O. wachst du zu Hause auf |
| **Tuning** | Werkstatt „Neon Motors“: in die Halle fahren und anhalten. Lackfarbe, Finish (Glanz, Metallic, Matt, Perleffekt, Chrom), Motor (3 Stufen), Reifen und Fahrwerk, Unterbodenneon, Felgenfarbe, Scheibentönung, GT-Heckflügel, Reparatur. Vorschau live am Auto, die Werte (Leistung, Spitze, Grip) sieht man als Balken. Wird beim eigenen Auto gespeichert. Gestohlene Autos werden nur repariert und lackiert. Neu lackieren, ohne dass die Polizei zusieht, löscht die Fahndung |
| **Handy** | Karte mit GPS-Wegpunkt (antippen), Aufträge mit Navigation, Garage (eigenes Auto herbringen, GPS zur Werkstatt), Autohaus, Immobilien, Crew, Konto, Aussehen, Radio, Einstellungen |
| **Charakter-Editor** | Hautton, Frisur, Haarfarbe, Oberteil, Hose/Shorts, Schuhe, Kopfbedeckung, Sonnenbrille, Akzentfarbe, Statur, Größe und Name. Die Vorschau zeigt die 3D-Figur in Nahaufnahme |
| **Crew & Level** | XP bis Level 50, Rangtitel, mehr Leben, Schaden und Crew-Plätze. Die Crew folgt dir, kämpft mit und steigt mit dir ins Auto |
| **Sound** | Prozedural per WebAudio, ohne Audiodateien: Motor, Sirene, Meeresrauschen, Stadt, Schläge, Crash, Hupe und das Synthwave-Radio „Bay FM 88.4“ |
| **Speichern** | Automatisch im Browser (Aussehen, Geld, Level, Autos, Reviere, Uhrzeit) |

## Steuerung

| | Handy | PC |
| --- | --- | --- |
| Laufen / Fahren | Joystick links (im Auto: hoch = Gas, runter = Bremse/Rückwärts, seitlich = lenken) | WASD, Shift = rennen |
| Kamera | rechts wischen, Pinch = Zoom | Maus ziehen, Mausrad |
| Schlagen | Faust-Button | Leertaste / F |
| Einsteigen / Aktion | gelber Button | E |
| Aussteigen | „Aussteigen“ | E |
| Drift / Handbremse | „Drift“ | Leertaste |
| Hupe / Radio | Buttons im Auto | H / R |
| Handy | Handy-Button oben rechts | P |

## Starten

```bash
cd crew-empire
npm install
npm run dev        # http://localhost:5174
npm test           # Unit-Tests
npm run build      # Produktions-Build nach dist/
```

**Auf dem Handy testen:**

1. PC und Handy ins gleiche WLAN bringen.
2. `npm run dev` starten.
3. Auf dem Handy die Adresse öffnen, die Vite unter „Network“ anzeigt (z. B. `http://192.168.0.23:5174`).
4. Querformat halten. Mit „Zum Startbildschirm hinzufügen“ läuft das Spiel im Vollbild wie eine App.

## Als Android-/iOS-App bauen (Capacitor)

```bash
npm install @capacitor/android      # einmalig
npx cap add android                 # einmalig, erzeugt den Ordner android/
npm run android                     # baut, kopiert nach android/ und öffnet Android Studio
```

In Android Studio dann auf ▶ drücken (Handy per USB) oder eine APK/AAB erstellen. Für iOS geht es
genauso mit `@capacitor/ios`, `npx cap add ios` und `npm run ios`. Dafür brauchst du einen Mac mit Xcode.

## Projektaufbau

```
src/
  main.ts               Startbildschirm
  config.ts             Grafikstufen + Spielbalance
  core/
    Game.ts             Hauptschleife, verbindet alle Systeme (zu Fuß, Fahren, Unfälle, Festnahme)
    Graphics.ts         Renderer + Post-Processing
    CameraRig.ts        Kamera: zu Fuß, im Auto, Editor-Nahaufnahme
    Input.ts            Touch-Joystick, Buttons, Tastatur, Maus
    Audio.ts            Prozeduraler Sound + Radio
  world/
    City.ts             Stadtgenerator inkl. Strand, Promenade, Polizeirevier
    TimeOfDay.ts        Sonnenstand + Farben über den Tag (getestet)
    Sky.ts              Himmel (Sonne, Mond, Sterne, Wolken) + Umgebungs-Map
    Water.ts, Palms.ts  Meer-Shader, Palmen mit Wind
    Interior.ts         Innenräume der Wohnungen (4 Stufen, Panorama-Fenster)
    RoadGraph.ts        Straßennetz für Verkehr und Polizei (getestet)
    Textures.ts, LightPool.ts, Collision.ts, GeometryBucket.ts
  entities/
    Character.ts        Bewegung, Leben, Nahkampf
    CharacterModel.ts   Figur als SkinnedMesh (1 Draw Call) + Animationen
    Vehicle.ts          Autos, Fahrphysik, Lichter, Sirene
  game/
    Traffic.ts          KI-Verkehr + geparkte Autos
    Pedestrians.ts      Passanten
    Wanted.ts           Fahndungssterne + Polizei-KI (getestet)
    Taxi.ts             Taxi-Job
    Properties.ts       Wohnungen: Kauf, Besitz, Markierungen
    Crew.ts, Turf.ts, Jobs.ts, Factions.ts, Progression.ts, State.ts
  ui/
    HUD.ts              Oberfläche, Tacho, Sterne, Minikarte
    Phone.ts            Handy mit Apps
    CharacterCreator.ts Charakter-Editor
    TuningShop.ts       Tuning-Menü mit Preisen
```

## Nächste Ausbaustufen

- **Echter Online-Mehrspieler (RP-Server):** Spieler sehen sich in derselben Stadt, Chat, Jobs wie
  Polizei/Sanitäter von echten Spielern. Dafür braucht es einen Server, z. B. Colyseus oder Nakama mit
  Node.js. Andocken kannst du an `GameContext` und `EventBus`: Position, Fahrzeug und Animation pro Spieler synchronisieren.
- **Echte 3D-Modelle:** Figuren und Autos als GLB aus Blender oder Mixamo laden. Die Schnittstellen von
  `CharacterModel` und `Vehicle` bleiben gleich.
- **Mehr Immobilien:** Garagen mit Stellplätzen, Geschäfte, die Geld abwerfen. Dazu Kleidungsläden und Tankstellen.
- **Mehr Jobs:** Sanitäter, Mechaniker, Lieferdienst, Rennen, Raubüberfälle.
- **Wetter:** Regenschauer (`Rain.ts` gibt es schon) und Gewitter.
- **Story-Missionen** und Gangs, die deine Reviere zurückerobern wollen.
- **Balance anpassen:** alles zentral in `config.ts`, `game/Progression.ts` und `ui/Phone.ts` (Autopreise), `ui/TuningShop.ts` (Tuningpreise) und `world/City.ts` (Wohnungspreise).

Tipp: In der Browser-Konsole ist das laufende Spiel als `window.game` erreichbar. Zum Testen z. B.
`game.state.cash = 99999` oder `game.tod.hours = 18` (Sonnenuntergang).
