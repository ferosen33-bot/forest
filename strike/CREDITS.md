# Credits & Lizenzen der externen Assets

Alle unten genannten Dateien stehen unter **CC0 1.0 (Public Domain)**. Eine Namensnennung ist nicht
vorgeschrieben, wird hier aber trotzdem gemacht. Die Dateien liegen in `apps/web/public/assets/`. Sie wurden
mit den Skripten in `tools/assets/` heruntergeladen bzw. aufbereitet: verkleinert, neu kodiert und
geschnitten. Am Inhalt wurde nichts erfunden oder hinzugefügt.

Alles, was hier nicht aufgeführt ist, wird zur Laufzeit prozedural erzeugt. Dazu gehören:

- Figuren, Granaten und die Zombie-Klauen
- Deko-Objekte
- Glas-, Eis-, Neon-, Gitter- und Warnstreifen-Texturen
- Explosionen, UI- und Zombie-Geräusche

## Texturen – Poly Haven (https://polyhaven.com, CC0)

Verwendet werden je Textur Albedo, Normal (GL) und ARM; sie liegen als 1k-JPGs in `public/assets/textures/`.

| Material im Spiel | Poly-Haven-Asset | Autor(en) |
|---|---|---|
| sandstone | Seaworn Sandstone Brick | Dimitrios Savva |
| sandstone_dark | Old Sandstone 02 | Dimitrios Savva |
| plaster | Beige Wall 001 | Dimitrios Savva, Rico Cilliers |
| plaster_white | White Plaster 02 | Rob Tuytel |
| concrete | Concrete Wall 008 | Dario Barresi, Charlotte Baglioni |
| concrete_dark | Concrete Floor Worn 001 | Dimitrios Savva, Rico Cilliers |
| asphalt | Asphalt 02 | Rob Tuytel |
| tile | Large Floor Tiles 02 | Rob Tuytel |
| brick | Red Brick | Rob Tuytel |
| wood | Weathered Brown Planks | Dimitrios Savva, Rico Cilliers |
| crate | Brown Planks 03 | Rob Tuytel |
| metal | Metal Plate | Rob Tuytel |
| metal_dark | Metal Plate 02 | Rob Tuytel |
| container | Corrugated Iron 02 | Jenelle van Heerden, Sergej Majboroda |
| snow | Snow 01 | Rob Tuytel |
| dirt | Brown Mud Dry | Rob Tuytel |
| sand | Sand 01 | Rob Tuytel |
| rubber | Rubber Tiles | Amal Kumar |

## Himmel / Umgebungslicht – Poly Haven HDRIs (CC0)

Jedes HDRI liegt in zwei Fassungen in `public/assets/sky/`:

- als tonegemapptes 2048×1024-JPG für den sichtbaren Himmel,
- als 256×128-RGBE-Daten (wie Radiance-HDR) in JSON für das Umgebungslicht.

| Theme | HDRI | Autor(en) |
|---|---|---|
| desert (DUSTFRONT) | Kloofendal 48d Partly Cloudy (Pure Sky) | Greg Zaal, Jarod Guest |
| industrial (IRONWORKS) | Kloppenheim 06 (Pure Sky) | Greg Zaal, Jarod Guest |
| neon (NEON DISTRICT) | Rogland Clear Night | Greg Zaal |
| arctic (FROSTLINE) | Kloofendal Overcast (Pure Sky) | Greg Zaal |
| training | Autumn Field (Pure Sky) | Jarod Guest, Sergej Majboroda |
| outbreak | Belfast Sunset (Pure Sky) | Greg Zaal, Dimitrios Savva, Jarod Guest |
| ruins | Overcast Soil (Pure Sky) | Jarod Guest, Sergej Majboroda |

## Waffenmodelle – Quaternius „Ultimate Gun Pack“ (CC0)

- Quelle: https://quaternius.com bzw. der OpenGameArt-Spiegel
  https://opengameart.org/content/ultimate-gun-pack (OBJ/MTL).
- Die Modelle wurden mit `tools/assets/convert_guns.mjs` in glTF konvertiert (JSON mit eingebettetem Puffer), ausgerichtet und auf Länge 1
  normiert.
- Die Materialien werden im Spiel durch PBR-Materialien ersetzt (`render/weaponModels.ts`).
- Die Waffennamen im Spiel sind fiktiv.

## Geräusche

| Verwendung | Quelle | Autor | Lizenz |
|---|---|---|---|
| Alle Schüsse (Nah- und Fernvariante je Waffe) | „The Free Firearm Sound Library“ (Prepared SFX Library), https://opengameart.org/content/the-free-firearm-sound-library | Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanney (hochgeladen von bart) | CC0 |
| Magazin raus / Durchladen (Gewehr) | „Gun reload sounds“, https://opengameart.org/content/gun-reload-sounds | Joaken / SpringySpringo | CC0 |
| Magazin rein, Leerklicken | „Gun Reload Sound Effects“, https://opengameart.org/content/gun-reload-sound-effects | BMacZero | CC0 |
| Pistole nachladen | „Handgun Reload Sound Effect“, https://opengameart.org/content/handgun-reload-sound-effect | zer0_sol | CC0 |
| Schrotpatronen, Pumpen | „Shotgun Reload Sound effects“, https://opengameart.org/content/shotgun-reload-sound-effects | zer0_sol | CC0 |
| Repetieren (Scharfschützengewehr) | „2 Gun Reloads“, https://opengameart.org/content/2-gun-reloads | StarNinjas | CC0 |
| Waffe ziehen | „Equipment Clicks II“, https://opengameart.org/content/equipment-clicks-ii | LFA | CC0 |
| Schritte Stein/Fliesen, Sand/Erde | „Fantozzi's Footsteps (Grass/Sand & Stone)“, https://opengameart.org/content/fantozzis-footsteps-grasssand-stone | Fantozzi (hochgeladen von qubodup) | CC0 |
| Schritte Schnee | „42 Snow and Gravel Footsteps“, https://opengameart.org/content/42-snow-and-gravel-footsteps | Corsica_S (hochgeladen von qubodup) | CC0 |
| Schritte Metall | „Metal footsteps on concrete“, https://opengameart.org/content/metal-footsteps-on-concrete | Thimras | CC0 |
| Schritte Holz | „Footsteps“, https://opengameart.org/content/footsteps-0 | GboxMikeFozzy | CC0 |

Die Geräusche wurden mit `tools/assets/prepare_sounds.py` aufbereitet: einzelne Schüsse herausgeschnitten,
normalisiert und als Mono-MP3 zu Sprites zusammengefasst. Die Zuordnung liegt in
`apps/web/src/game/audio/soundManifest.gen.ts`.
