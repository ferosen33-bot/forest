# Credits & Lizenzen der externen Assets

Die meisten unten genannten Dateien stehen unter **CC0 1.0 (Public Domain)**; dort ist eine Namensnennung nicht
vorgeschrieben, wird hier aber trotzdem gemacht. **Ausnahmen: die Waffenmodelle samt Bewegungen, die Ego-Arme, die Figuren, einige Map-Props und der
Rettungshubschrauber stehen unter CC BY 4.0** – die vorgeschriebene Namensnennung (Autor, Titel, Quelle, Lizenz,
Hinweis auf Änderungen) steht in den Abschnitten „Waffenmodelle“ und „Map-Props“ (auch im Spiel unter „Credits“). Die Dateien liegen in `apps/web/public/assets/`. Sie wurden
mit den Skripten in `tools/assets/` heruntergeladen bzw. aufbereitet: verkleinert, neu kodiert und
geschnitten. Am Inhalt wurde nichts erfunden oder hinzugefügt.

Alles, was hier nicht aufgeführt ist, wird zur Laufzeit prozedural erzeugt. Dazu gehören:

- Team-Abzeichen der Figuren (DEAD AIR: flache Linie, KRAWALL: wilde Welle)
- übrige Deko-Objekte (Laternen-Stelen mit LED-Ring, Buchs-Hecken in den Pflanzkübeln, Palmen, Markisen, Antennen usw.)
- Near-Future-Elemente: LED-Lichtbänder, Glasfassaden-Bänder und Stahl-Lisenen an den Fassaden, Holo-Markierungen
  der Bombenplätze, die Bombe („Signal-Ladung“) mit Lichtsäule
- Glas-, Eis-, Neon-, Gitter- und Warnstreifen-Texturen
- Explosionen, UI- und Zombie-Geräusche

Eigene Bilder aus Skripten dieses Repositorys (kein fremdes Material außer der Schrift Chakra Petch): die Lacke für Waffen,
Handschuhe und Kleidung samt Kistenklappen (`tools/skins/`), Markenzeichen, Programmsymbole, Erfolgssymbole und Shop-Bilder
(`tools/store/`; Szenen und Figuren darin sind mit der Spielgrafik gerechnet und zeigen die unten genannten Modelle).

## Schriften (SIL Open Font License 1.1)

| Schrift | Autor | Quelle | Lizenz |
|---|---|---|---|
| Chakra Petch (500/600/700) – Überschriften, Logo, HUD-Zahlen | The Chakra Petch Project Authors (Cadson Demak) | Google Fonts, eingebunden über npm `@fontsource/chakra-petch` | OFL 1.1 |
| Inter (400–700) – Fließtext | The Inter Project Authors (Rasmus Andersson) | https://rsms.me/inter, eingebunden über npm `@fontsource/inter` | OFL 1.1 |
| Londrina Solid (400) – aufgemalte Schriften auf LOWTIDE | The Londrina Solid Authors (Marcelo Magalhães) | https://github.com/marcelommp/Londrina-Typeface, eingebunden über npm `@fontsource/londrina-solid` | OFL 1.1 |
| Covered By Your Grace (400) – Handschriften auf LOWTIDE | Kimberly Geswein | https://kimberlygeswein.com, eingebunden über npm `@fontsource/covered-by-your-grace` | OFL 1.1 |

Die Schriftdateien (woff2, nur lateinischer Zeichensatz) werden beim Build unverändert mitgeliefert.
Lizenztext: https://openfontlicense.org

## Programmbibliotheken

Der Build schreibt die Lizenztexte aller eingebauten Bibliotheken (three.js, React, Colyseus, postprocessing, N8AO, fflate und deren
Abhängigkeiten) nach `assets/bibliotheken.txt`; im Spiel verlinkt unter „Credits“.

Das Windows-Programm (`desktop/`) enthält zusätzlich Electron (MIT; Lizenztexte von Electron und Chromium liegen als `LICENSE` und
`LICENSES.chromium.html` bei), steamworks.js von ceifa (MIT; `LICENSE.steamworks.js.txt`) und `steam_api64.dll` von Valve (nach den
Bedingungen des Steamworks SDK mit dem Spiel weitergebbar).

## Texturen – Poly Haven (https://polyhaven.com, CC0) und ambientCG (https://ambientcg.com, CC0)

Verwendet werden je Textur Farbe (WebP), Normale (GL) und Verschattung/Rauheit/Metall (JPEG); sie liegen in `public/assets/textures/`.
**Änderungen:** auf 2048 bzw. 1024 Bildpunkte gebracht und neu gespeichert; bei Putz und Beton (`plaster`, `plaster_white`, `concrete`,
`concrete_dark`, `wall_plaster`) und Schotter (`ballast`) Kontrast und mittlere Farbe angepasst (`RICH` in `tools/assets/fetch_assets.py`).

| Material im Spiel | Poly-Haven-Asset | Autor(en) |
|---|---|---|
| sandstone | Seaworn Sandstone Brick | Dimitrios Savva |
| sandstone_dark | Old Sandstone 02 | Dimitrios Savva |
| plaster | Plastered Wall 03 | Rob Tuytel |
| plaster_white | White Stucco 02 | Dimitrios Savva |
| concrete | Concrete 044 D von **ambientCG** (https://ambientcg.com/a/Concrete044D, CC0) | ambientCG |
| concrete_dark | Concrete Floor Worn 02 | Dimitrios Savva |
| asphalt | Asphalt 02 | Rob Tuytel |
| tile | Large Floor Tiles 02 | Rob Tuytel |
| brick | Red Brick | Rob Tuytel |
| wood | Weathered Brown Planks | Dimitrios Savva, Rico Cilliers |
| crate | Brown Planks 03 | Rob Tuytel |
| metal (helles Trittblech) | Diamond Plate 002 von **ambientCG** (https://ambientcg.com/a/DiamondPlate002, CC0) | ambientCG |
| metal_dark (dunkles Trittblech) | Diamond Plate 008 C von **ambientCG** (https://ambientcg.com/a/DiamondPlate008C, CC0) | ambientCG |
| container | Corrugated Iron 02 | Jenelle van Heerden, Sergej Majboroda |
| snow | Snow 01 | Rob Tuytel |
| dirt | Brown Mud Dry | Rob Tuytel |
| sand | Sand 01 | Rob Tuytel |
| rubber | Rubber Tiles | Amal Kumar |
| pavement (Gehwege) | Concrete Pavement | Charlotte Baglioni |
| wall_plaster (Putzfassaden) | Painted Plaster Wall | Amal Kumar |
| wall_sheet (Blechfassaden, entfärbt) | Box Profile Metal Sheet | Amal Kumar |
| wall_brick (Ziegelfassaden) | Factory Brick | Rob Tuytel |
| wall_board (Sichtbeton) | Concrete Layers 02 | Rob Tuytel |
| ballast (Gleisschotter) | Gravel 022 von **ambientCG** (https://ambientcg.com/a/Gravel022, CC0) | ambientCG |
| basalt (Fels im Terrarium) | Mossy Rock | Rob Tuytel |
| forest (Waldboden im Terrarium) | Forest Ground 01 | Rob Tuytel |
| larch (Lärchenschalung im Terrarium) | Wooden Planks | Dario Barresi, Charlotte Baglioni |
| terrazzo (Innenräume im Terrarium, aufgehellt) | Terrazzo Tiles | Amal Kumar |
| oak (Eiche im Terrarium) | Oak Veneer 01 | Jenelle van Heerden |
| under_brick_tan (Mauerwerk unter Putz) | Brick Wall 02 | Dimitrios Savva |
| under_brick_old (Mauerwerk unter Putz) | Red Brick Plaster Patch 02 | Rob Tuytel |
| under_rust (Rost unter Lack) | Rust Coarse 01 | Dimitrios Savva, Rico Cilliers |
| under_crack (rissiger Beton) | Cracked Concrete Wall | Dimitrios Savva, Rico Cilliers |

Die vier `under_`-Texturen liegen als Farbe und als gepacktes Bild (Normale x/y, Rauheit) vor. **Änderungen:** auf 2048 bzw. 1024 Bildpunkte
gebracht, neu als JPEG gespeichert; Normalen enthalten nur x und y (z rechnet der Shader aus).

### Feine Oberflächen für Kästen, Rohre, Geländer, Stände und Lampen (`assets/detail/a.webp`, `b.webp`)

Ein selbst zusammengestelltes Blatt mit sechs Oberflächen aus freien Fotos, alle **CC0**:

| Oberfläche | Quelle | Autor |
|---|---|---|
| Lack | PaintedMetal004, Plastic010, Metal038 | ambientCG (https://ambientcg.com) |
| Putz | Painted Plaster Wall, Concrete Wall 008 (Poly Haven) | Amal Kumar; Dario Barresi, Charlotte Baglioni |
| Holz | Oak Wood Planks (Poly Haven) | Dimitrios Savva |
| Stoff | Hessian 230 (Poly Haven) | colormass, Rico Cilliers |
| Metall | Metal009, Metal012 | ambientCG |
| Kunststoff | Plastic013A, Metal029, Metal038 | ambientCG |

**Änderungen:** auf 512 Bildpunkte gebracht, nur die Abweichung von der mittleren Helligkeit und Rauheit behalten (die Farbe kommt vom Bauteil),
große Flecken herausgerechnet, Normalen als x/y; `a.webp` = Helligkeit/Rauheit, `b.webp` = Normalen.

## Himmel / Umgebungslicht – Poly Haven HDRIs (CC0)

Jedes HDRI liegt in zwei Fassungen in `public/assets/sky/`:

- als tonegemapptes 2048×1024-JPG für den sichtbaren Himmel,
- als 256×128-RGBE-Daten (wie Radiance-HDR) in JSON für das Umgebungslicht.

| Theme | HDRI | Autor(en) |
|---|---|---|
| desert (DUSTFRONT) | Kloofendal 48d Partly Cloudy (Pure Sky) | Greg Zaal, Jarod Guest |
| industrial (IRONWORKS) | Kloofendal 38d Partly Cloudy (Pure Sky), gedreht | Greg Zaal, Jarod Guest |
| neon (NEON DISTRICT) | Rogland Clear Night | Greg Zaal |
| arctic (FROSTLINE) | Rustig Koppie (Pure Sky), gedreht | Greg Zaal, Jarod Guest |
| storm (WHITEOUT) | Kloofendal Overcast (Pure Sky) | Greg Zaal |
| training | Autumn Field (Pure Sky) | Jarod Guest, Sergej Majboroda |
| outbreak | Belfast Sunset (Pure Sky) | Greg Zaal, Dimitrios Savva, Jarod Guest |
| garden (TERRARIUM) | Sunflowers (Pure Sky) | Jarod Guest, Sergej Majboroda |
| ruins | Overcast Soil (Pure Sky) | Jarod Guest, Sergej Majboroda |

## Nachthimmel der Insel – NASA und Yale

Der Himmel über SIGNAL BAY ist gerechnet (Tag, Dämmerung, Wolken: `render/island/`). Sterne, Milchstraße und Mond stammen aus
Aufnahmen und Messungen, aufbereitet mit `tools/assets/prepare_island_sky.py`:

| Teil | Quelle | Urheber |
|---|---|---|
| Milchstraße (`milkyway.jpg`) | Deep Star Maps 2020, https://science.nasa.gov/svs/deep-star-maps-2020/ | NASA/Goddard Space Flight Center Scientific Visualization Studio, Ernie Wright (USRA); Gaia DR2: Gaia team/ESA |
| Mond (`moon.jpg`) | CGI Moon Kit, https://science.nasa.gov/svs/cgi-moon-kit/ | NASA/Goddard Space Flight Center Scientific Visualization Studio, Ernie Wright (USRA); Daten der Kamera- und Höhenmesser-Teams des Lunar Reconnaissance Orbiter |
| Sterne (`stars.json`) | Bright Star Catalogue, 5. Ausgabe, http://tdc-www.harvard.edu/catalogs/bsc5.html | Dorrit Hoffleit, Wayne H. Warren Jr. (Yale University Observatory) |

Geändert: verkleinert, Helligkeit angepasst, der Mond auf seine Vorderseite umgerechnet. Die NASA steht in keiner Verbindung zu diesem Projekt.

## Waffenmodelle – Sketchfab-Autoren (CC BY 4.0)

Schusswaffen, Kampfmesser und ihre Bewegungen in der Ego-Ansicht (Ziehen, Schuss, Repetieren, Nachladen, Schläge) stammen
von **DJMaesen** (https://sketchfab.com/bumstrum), bezogen im Dezember 2026 über die Sketchfab-Download-API. Die Granaten
kommen aus dem Objaverse-Datensatz (https://huggingface.co/datasets/allenai/objaverse). Lizenz jeweils
**Creative Commons Attribution 4.0** (https://creativecommons.org/licenses/by/4.0/).

| Im Spiel (fiktiver Name) | Original-Titel | Autor | Quelle |
|---|---|---|---|
| Kestrel P9 | „fps pistol Animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/fps-pistol-animated-a8cdd6c2e936484aaf67e1786c8320d9 |
| Merlin M3 | „animated pistol“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/animated-pistol-bd896167e7ca44f19597d3afe6a8d83f |
| Vector .45 | „heavy pistol animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/heavy-pistol-animated-b7c78c533ced40cd986c44594b778ed6 |
| Harrier .44 | „pistol animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/pistol-animated-cbe1e14b09094a09b8b59deca84e2922 |
| Wasp SMG | „fps smg9 animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/fps-smg9-animated-e77e2cd81dc048b998fd4652da644eb0 |
| Mako MP | „fps animated smg“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/fps-animated-smg-ea3dad7478624495a5a46f40127b0579 |
| Hornet 50 | „smg animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/smg-animated-d5309f6b1e364ff7a7dd2e266756e722 |
| Breacher 12 | „shotgun animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/shotgun-animated-c3d3cf425869463a84d650c15e3af0d2 |
| Tempest Auto-12 | „shotgun animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/shotgun-animated-226237e0f49c4f69a9fc5a78df6a236c |
| Bastion LMG | „lmg animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/lmg-animated-c02dc6663f344008a502148e751c9974 |
| Ravager AR | „fps AK animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/fps-ak-animated-b0b1bae40337449189483f6187cf7af7 |
| Sentinel M7 | „fps animated carbine“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/fps-animated-carbine-62977bb4c53047a185b9f3a0cdf56b87 |
| Falcon Carbine | „heavyrifle Animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/heavyrifle-animated-0f0f27acdcb94ba5bd94a04a927ae850 |
| Longbow .338 | „sniper animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/sniper-animated-eae1ba5b43ae4bc89b0647fb5d8a2d27 |
| Swift Scout | „sniper animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/sniper-animated-b48999a250b2433da59f705c371a49b2 |
| Kampfmesser | „knife Animated“ | DJMaesen (bumstrum) | https://sketchfab.com/3d-models/knife-animated-f3140db917cc43389c14b5b2536c1dc8 |
| Splittergranate | „M67 Fragmentation Grenade“ | FJH | https://sketchfab.com/3d-models/m67-fragmentation-grenade-26eda181849f4d188f69105302fd7b65 |
| Blendgranate | „M84 Stun Grenade "Flashbang"“ | vanillatography | https://sketchfab.com/3d-models/m84-stun-grenade-flashbang-3dbda8fe68ff4efdbf59f7d414c5619c |
| Rauchgranate | „M18 Smoke Grenade“ | vanillatography | https://sketchfab.com/3d-models/m18-smoke-grenade-46343925ad0e47cf927e66da7953c372 |
| Brandgranate | „Incendiary Grenade“ | R.Linden | https://sketchfab.com/3d-models/incendiary-grenade-74a5e9a18c1947118d1895dca900afb5 |

**Änderungen an Schusswaffen und Messer** (mit `tools/assets/convert_fp.py`): Ausrichtung (Lauf nach −Z), Normierung auf
Länge 1, Ursprung am Griff, Texturen neu kodiert und zum Teil verkleinert; Bewegungen in Abschnitte geschnitten, von drei verschiedenen
Armskeletten auf ein gemeinsames übertragen und als 30 Bilder/s gespeichert. Weggelassen: Mündungsaufsatz (Kestrel P9),
Schalldämpfer (Swift Scout), Absehen-Fläche (Longbow), Leuchtpunktvisiere (Wasp SMG, Sentinel M7).
Eigene Ergänzungen: Klappvisiere auf Wasp SMG und Sentinel M7
(`tools/assets/iron_sights.py`), geschlossener Verschluss beim Nachladen mit Patrone im Lauf (Merlin, Harrier), Gurt der Bastion
bleibt beim Wechsel am Kasten; Linsen des Swift Scout als eigenes Glas, Stahl der Vector .45 mattiert, zweite Hand
an Kestrel P9 und Harrier (Griff der Vector .45).

**Änderungen an den Granaten** (mit `tools/assets/convert_guns_textured.mjs`): Ausrichtung, Normierung, Materialien zu einem
Textur-Atlas zusammengefasst, Schriftzüge auf der Rauchgranate entfernt.

Die Waffennamen im Spiel sind fiktiv; die Autoren stehen in keiner Verbindung zu diesem Projekt.

## Lacke nach Gemälden, Drucken und Stoffen – gemeinfreie Werke (CC0)

Zwölf Lacke der Galeriekiste (`assets/paint/`) sind aus Fotos gemeinfreier Kunstwerke gemacht. Beide Museen geben diese Fotos unter **CC0** frei
(Met Open Access, Cleveland Museum of Art Open Access):

| Im Spiel | Werk | Künstler, Zeit | Museum und Seite |
|---|---|---|---|
| Die große Welle, Gischt | Under the Wave off Kanagawa (Kanagawa oki nami ura), also known as The Great Wave, from the series Thirty-six Views of Mount Fuji (Fugaku sanjūrokkei) | Katsushika Hokusai, ca. 1830–32 | The Metropolitan Museum of Art: https://www.metmuseum.org/art/collection/search/45434 |
| Roter Fuji | South Wind, Clear Sky, from Thirty-Six Views of Mount Fuji | Katsushika Hokusai (Japanese, 1760–1849), early 1830s | Cleveland Museum of Art: https://clevelandart.org/art/1930.189 |
| Zypressen | Wheat Field with Cypresses | Vincent van Gogh, 1889 | The Metropolitan Museum of Art: https://www.metmuseum.org/art/collection/search/436535 |
| Ritter, Tod und Teufel | Knight, Death, and the Devil | Albrecht Dürer, 1513 | The Metropolitan Museum of Art: https://www.metmuseum.org/art/collection/search/336223 |
| Vanitas | Still Life with a Skull and a Writing Quill | Pieter Claesz, 1628 | The Metropolitan Museum of Art: https://www.metmuseum.org/art/collection/search/435904 |
| Einhornwald | The Unicorn Rests in a Garden (from the Unicorn Tapestries) | unbekannt, 1495–1505 | The Metropolitan Museum of Art: https://www.metmuseum.org/art/collection/search/467642 |
| Goldene Iris, Irisgriff | Irises | Watanabe Shikō (Japanese, 1683–1755), early-mid 1700s | Cleveland Museum of Art: https://clevelandart.org/art/1954.603 |
| Tuschedrache | Dragon and Tiger | Sesson Shūkei (Japanese, c. 1492–c. 1577), c. 1546–56 | Cleveland Museum of Art: https://clevelandart.org/art/1959.136.1 |
| Löwentanz, Löwenpranke | Lions and Tigers in Peony and Bamboo | Yamaguchi Sekkei (Japanese, 1644–1732), 1668 | Cleveland Museum of Art: https://clevelandart.org/art/1972.10.1 |
| Seerosen | Water Lilies (Agapanthus) | Claude Monet (French, 1840–1926), c. 1915–26 | Cleveland Museum of Art: https://clevelandart.org/art/1960.81 |
| Erdbeerdieb, Singdrossel | Strawberry Thief | William Morris (British, 1834–1896), c 1936 | Cleveland Museum of Art: https://clevelandart.org/art/1937.696 |
| Geißblatt | Honeysuckle | William Morris (British, 1834–1896), Early 20th century | Cleveland Museum of Art: https://clevelandart.org/art/1937.697 |

**Änderungen** (`tools/skins/art.py`): Ausschnitt gewählt, zu einer nahtlosen Kachel gemacht, Farben verstärkt; Relief, Glanz und Metall (Blattgold, Email,
Kupfer, Stahlstich, Leinen, Lack) sind errechnet. Alle anderen Lacke sind selbst gezeichnet (`tools/skins/paint.py`, `storm.py`).

## Map-Props – Poly Haven (CC0) und Sketchfab-Autoren (CC BY 4.0)

Konvertiert mit `tools/assets/convert_props.mjs` (Ursprung unten mittig, ein Material, JPEG-Texturen,
Klimagerät auf ~35 %, Laterne auf ~50 %, Barriere auf ~8 % und Hydrant auf ~15 % der Dreiecke vereinfacht;
bei Hydrant und Mülltonne wird nur je eine der zwei Varianten im Original verwendet). Kisten werden auf ihre Kollisionsbox skaliert.

| Im Spiel | Original-Titel | Autor | Lizenz | Quelle |
|---|---|---|---|---|
| Holzkiste (`crate_wood`) | „Crate_Low_new“ | zubairafzaltanoli | CC BY 4.0 | https://sketchfab.com/3d-models/crate-low-new-21b3bf90e25d4f07af3bea232fbc239e |
| Kiste mit Metallkanten (`crate_metal`) | „Old Crate“ | Mr NISHKE | CC BY 4.0 | https://sketchfab.com/3d-models/old-crate-22d789c645db4f0b908b66e31240638e |
| Helle Holzkiste (`crate_plain`) | „木箱Wooden box“ | luwenjun1016 | CC BY 4.0 | https://sketchfab.com/3d-models/wooden-box-a995a9edbbeb4adeb697417c0f330c5f |
| Müllcontainer (`dumpster`) | „Dumpster“ | jmarcos28 | CC BY 4.0 | https://sketchfab.com/3d-models/dumpster-f80a2a0af6924562be10be7354b7a72f |
| Geparkte Limousine (`car_sedan`, verkleinert auf 4,9 m, vereinfacht auf 40 % der Dreiecke) | „Abandoned Generic Sedan 2 - Game Ready“ | Rashad Ibrahimli (rashad-brahimli) | CC BY 4.0 | https://sketchfab.com/3d-models/abandoned-generic-sedan-2-game-ready-db2df46c49f9441286c84c66208ef7ac |
| Geparkter Transporter (`van`, skaliert auf 5,3 m) | „Graffiti Van Template“ | Renafox (kryik1023) | CC BY 4.0 | https://sketchfab.com/3d-models/graffiti-van-template-4173eae412ce49d68edaa543dd92b0c2 |
| Dattelpalme (`palm`, Stamm verdickt; `tools/assets/convert_trees.mjs`) | „Date Palm“ | evolveduk | CC BY 4.0 | https://sketchfab.com/3d-models/date-palm-11acf710e6c149daa8d6fb8cdc5d087f |
| Lastwagen (`boxtruck`, ohne Innenraum, Kennzeichen und Schriftzüge, Lack abgetönt, eigene Aufschrift) | „LCT 3000 '95 - Low poly model“ | Daniel Zhabotinsky | CC BY 4.0 | https://sketchfab.com/3d-models/lct-3000-95-low-poly-model-663a0953c038434a918cb85725c88ffa |
| Gabelstapler (`forklift`, vereinfacht) | „Forklift Truck“ | louis-muir | CC BY 4.0 | https://sketchfab.com/3d-models/forklift-truck-060f3f8bc7de4e6ca2f348d414702e9d |
| Hubwagen (`palletjack`, vereinfacht) | „pallet truck“ | Kwon_Hyuk | CC BY 4.0 | https://sketchfab.com/3d-models/pallet-truck-0419ee072fa4427aaadc2afbcae2894d |
| Paletten (`pallet`) | „Game Ready Asset - Wood Pallet“ | poala | CC BY 4.0 | https://sketchfab.com/3d-models/game-ready-asset-wood-pallet-c3fd982e932b4ac6951c58200d08f913 |
| Kirschbäume (`sakura`, Stamm verlängert) | „Sakura Tree 01 - Low Poly Model“ | Jogoss (thejogoss9) | CC BY 4.0 | https://sketchfab.com/3d-models/sakura-tree-01-low-poly-model-147ae7d0d332456a99ec6195e9b0cd4f |
| Akazien (`acacia`, Stamm verdickt, Laub abgetönt) | „Acacia tree“ | evolveduk | CC BY 4.0 | https://sketchfab.com/3d-models/acacia-tree-bb14c2bb679b4d0bb1c578a27e2ddabf |
| Birken (`birch`, Stamm verlängert und verdickt) | „Birch tree“ | evolveduk | CC BY 4.0 | https://sketchfab.com/3d-models/birch-tree-aa842dffd9654d33b8b91170ce83c172 |
| Verschneite Tannen (`pine_a`, `pine_b`, Stamm verlängert und verdickt, ohne Boden und Büsche) | „Snow Pine Tree and Bush Pack LOWPOLY“ | sixonetwo (evan4129) | CC BY 4.0 | https://sketchfab.com/3d-models/snow-pine-tree-and-bush-pack-lowpoly-7afc4ca23dd84adea90dc0ba8506c500 |
| Blaues Fass (`barrel_blue`) | „Barrel 03“ | Serhii Khromov | CC0 | https://polyhaven.com/a/barrel_03 |
| Rotes Fass (`barrel_red`) | „Barrel_01“ | Jorge Camacho | CC0 | https://polyhaven.com/a/Barrel_01 |
| Klimagerät (`aircon`) | „Exterior Aircon Unit“ | Monsta3D | CC0 | https://polyhaven.com/a/exterior_aircon_unit |
| Betonbarriere (`barrier`) | „Concrete Road Barrier“ | Amal Kumar | CC0 | https://polyhaven.com/a/concrete_road_barrier |
| Hydrant (`hydrant`, gealterte Variante) | „Fire Hydrant“ | Gonçalo Felício | CC0 | https://polyhaven.com/a/fire_hydrant |
| Mülltonne (`trashcan`, rostige Variante) | „Metal Trash Can“ | GurJas Studios | CC0 | https://polyhaven.com/a/metal_trash_can |
| Pflanzkübel (`planter`) | „Planter Box 01“ | James Ray Cock | CC0 | https://polyhaven.com/a/planter_box_01 |
| Stromkasten (`utility_box`) | „Utility Box 01“ | James Ray Cock | CC0 | https://polyhaven.com/a/utility_box_01 |
| Runder Holztisch (`table_round`) | „Round Wooden Table 02“ | Ulan Cabanilla | CC0 | https://polyhaven.com/a/round_wooden_table_02 |
| Hocker (`stool`) | „Wooden Table 02“ | Fran Calvente | CC0 | https://polyhaven.com/a/WoodenTable_02 |
| Sitzbank (`bench`) | „Painted Wooden Sofa“ | Kirill Sannikov | CC0 | https://polyhaven.com/a/painted_wooden_sofa |
| Tagesbett (`daybed`) | „Vintage Day Bed“ | Aron Łyczek | CC0 | https://polyhaven.com/a/vintage_day_bed |
| Anrichte (`cabinet`) | „Painted Wooden Cabinet“ | Kirill Sannikov | CC0 | https://polyhaven.com/a/painted_wooden_cabinet |
| Tontopf (`pot`) | „Planter Pot Clay“ | Amal Kumar | CC0 | https://polyhaven.com/a/planter_pot_clay |
| Korb (`basket`) | „Wicker Basket 02“ | Kuutti Siitonen | CC0 | https://polyhaven.com/a/wicker_basket_02 |
| Weinfass (`winebarrel`) | „Wine Barrel 01“ | James Ray Cock | CC0 | https://polyhaven.com/a/wine_barrel_01 |
| Schreibtisch (`desk`) | „Metal Office Desk“ | Ulan Cabanilla | CC0 | https://polyhaven.com/a/metal_office_desk |
| Sessel (`armchair`) | „Modern Arm Chair 01“ | Vibrant Nordic | CC0 | https://polyhaven.com/a/modern_arm_chair_01 |
| Sofa (`sofa`) | „Sofa 02“ | Kirill Sannikov | CC0 | https://polyhaven.com/a/sofa_02 |
| Werkzeugkasten (`toolchest`) | „Metal Tool Chest“ | John Hutcheson, Yann Kervran | CC0 | https://polyhaven.com/a/metal_tool_chest |
| Munitionskiste (`milcrate`) | „Old Military Crate“ | Jack Mavar | CC0 | https://polyhaven.com/a/old_military_crate |
| Couchtisch (`coffeetable`) | „Modern Coffee Table 01“ | Amin | CC0 | https://polyhaven.com/a/modern_coffee_table_01 |
| Regal (`rack`) | „Worn Metal Rack“ | Luca B | CC0 | https://polyhaven.com/a/worn_metal_rack |
| Werkbank (`worktable`) | „Wooden Table 03“ | Gabriel Radić | CC0 | https://polyhaven.com/a/WoodenTable_03 |
| Karton (`carton`) | „Cardboard Box 01“ | Rahul Chaudhary | CC0 | https://polyhaven.com/a/cardboard_box_01 |
| Lagerbox (`tote`) | „Industrial Plastic Container“ | Galo Benivegna | CC0 | https://polyhaven.com/a/industrial_pastic_container |
| Werkzeugkiste (`toolbox`) | „Metal Toolbox“ | Mateusz Sadek | CC0 | https://polyhaven.com/a/metal_toolbox |
| Schraubstock (`vice`) | „Bench Vice 01“ | Yann Kervran, Antanas Kep | CC0 | https://polyhaven.com/a/bench_vice_01 |
| Torii am Schrein (`torii`, Neon) | „Japanese Torii gate Game Asset“ | Bazylonator (https://sketchfab.com/Bazylonator) | CC BY 4.0 | https://sketchfab.com/3d-models/japanese-torii-gate-game-asset-e12d2fa1b2b94928b8b87cb7787e2462 |
| Tor zum Nachtmarkt (`marketgate`, Neon) | „Cyberpunk Torii Gate“ | Julio Cesar (juliolxn) (https://sketchfab.com/juliolxn) | CC BY 4.0 | https://sketchfab.com/3d-models/cyberpunk-torii-gate-e566e56d4bf0450eba2e20d6a2a9fd3b |
| Steinlaternen (`toro`, Neon) | „Japanese Stone Lantern“ | Sahir Virmani (https://sketchfab.com/sahirvirmani) | CC BY 4.0 | https://sketchfab.com/3d-models/japanese-stone-lantern-e0417d1e05984727a50f9ab1451d162d |
| Schrein (`shrine`, Neon) | „Asian Small Shrine ( Wukong Inspired )“ | ReeTesh_7338 (https://sketchfab.com/ReeTesh_7338) | CC BY 4.0 | https://sketchfab.com/3d-models/asian-small-shrine-wukong-inspired-8a0983b785fc482f934d3e0191e10f6c |
| Wächterhunde (`komainu`, Neon) | „Shinto Guard Dog (Komainu)“ | mechaghost (https://sketchfab.com/mechaghost) | CC BY 4.0 | https://sketchfab.com/3d-models/shinto-guard-dog-komainu-99c77426329d4e2c89027d14767cf76e |
| Winkekatze (`maneki`, Neon) | „Lucky cat maneki neko“ | Rice & Soy Sauce (https://sketchfab.com/rice_soysauce) | CC BY 4.0 | https://sketchfab.com/3d-models/lucky-cat-maneki-neko-50b5d360717c442c971b3db0576606c4 |
| Greifautomaten (`claw`, Neon) | „Claw Machine“ | Victoria Reinhold (https://sketchfab.com/reinhold) | CC BY 4.0 | https://sketchfab.com/3d-models/claw-machine-1bb221027d914639907eb6ea7f1551af |
| Metro-Drehsperren (`turnstile`, Neon) | „Metro Station Environment“ | Vitalii Sushko (Zhick) (https://sketchfab.com/aspiresilence) | CC BY 4.0 | https://sketchfab.com/3d-models/metro-station-environment-0973dbf7a3ac42a59b41d4aa8a73fdae |
| Motorroller (`scooter`, Neon) | „Old Scooter“ | Nadia Ribitis (https://sketchfab.com/ribitis) | CC BY 4.0 | https://sketchfab.com/3d-models/old-scooter-5e9b5072b2224ba982366490ad5f31d9 |
| Rikscha (`tuktuk`, Neon, Dustfront) | „Autorikshaw - Indian Tuk Tuk“ | bhagathartworks (https://sketchfab.com/bhagathartworks) | CC BY 4.0 | https://sketchfab.com/3d-models/autorikshaw-indian-tuk-tuk-5775d012693741008acff9dad410e92d |
| Tresen der Dachbar (`barcounter`, Neon) | „Pub counter“ | chris_models (https://sketchfab.com/chris_models) | CC BY 4.0 | https://sketchfab.com/3d-models/pub-counter-e3fe5390541649a0bb4dee299e3b07e7 |
| Barregal (`backbar`, Neon) | „Wooden Back Bar Cabinet - 4096px²“ | Mark Peters (https://sketchfab.com/mark-peters) | CC BY 4.0 | https://sketchfab.com/3d-models/wooden-back-bar-cabinet-4096px2-a1961b9e5a7043fb9a70b855e947e27f |
| Zapfsäulen (`fuelpump`, Dustfront) | „Vintage Gas Station“ | Nick Samarin (https://sketchfab.com/NickSamarin) | CC BY 4.0 | https://sketchfab.com/3d-models/vintage-gas-station-10812390a8ca490881c2ea0d2249de57 |
| Tempelruine (`ruins`, Dustfront) | „Egyptian Ruins“ | local.yany (https://sketchfab.com/local.yany) | CC BY 4.0 | https://sketchfab.com/3d-models/egyptian-ruins-19337b2afcc94f689203b2c9bf6c9f85 |
| Pharaonenstatue (`pharaoh`, Dustfront) | „MET Pharaoh“ | alban (https://sketchfab.com/alban) | CC BY 4.0 | https://sketchfab.com/3d-models/met-pharaoh-6f4f80696eea45fb88062d1a0130a89d |
| Vorratskrüge (`jars`, Dustfront) | „Assorted Old Pots“ | Kigha (https://sketchfab.com/Kigha) | CC BY 4.0 | https://sketchfab.com/3d-models/assorted-old-pots-7795c6a5fa144bfcb1c33041c71eab00 |
| Wasserpfeife (`hookah`, Dustfront) | „Hookah“ | Irina.Tuchna (https://sketchfab.com/Irina.Tuchna) | CC BY 4.0 | https://sketchfab.com/3d-models/hookah-e14b842465864eada037488b7e4281f2 |
| Garwagen (`foodcart`, Dustfront) | „Street Food Vendor Challenge - Kokorec“ | Berk Gedik (https://sketchfab.com/berkgedik) | CC BY 4.0 | https://sketchfab.com/3d-models/street-food-vendor-challenge-kokorec-141db37d07fc4ccba84ab5f38a8181b5 |
| Brunnen (`fountain`, Dustfront) | „Mediterranean Village Fountain“ | Stuffin3D.com (https://sketchfab.com/noobozkurt) | CC0 | https://sketchfab.com/3d-models/mediterranean-village-fountain-90a20b2a64ad45c78e4a36f6b5e7a50d |
| Cafétisch mit Stühlen (`cafeset`, Dustfront) | „Outdoor Table Chair Set 01“ | James Ray Cock | CC0 | https://polyhaven.com/a/outdoor_table_chair_set_01 |
| Anrichte (`sideboard`, Terrarium) | „Modern Wooden Cabinet“ | Patrik Pangerl | CC0 | https://polyhaven.com/a/modern_wooden_cabinet |
| Runder Tisch (`roundtable`, Terrarium) | „Coffee Table Round 01“ | Ulan Cabanilla | CC0 | https://polyhaven.com/a/coffee_table_round_01 |
| Sessel (`loungechair`, Terrarium) | „Mid Century Lounge Chair“ | Kuutti Siitonen | CC0 | https://polyhaven.com/a/mid_century_lounge_chair |
| Aufsteller (`chalkboard`, Dustfront; Tafeltext selbst gezeichnet) | „Standing Chalkboard 01“ | ParzivalCG | CC0 | https://polyhaven.com/a/standing_chalkboard_01 |
| Fischkutter (`fisher`, Ironworks) | „Fisher boat“ | Batuhan13 (https://sketchfab.com/Batuhan13) | CC BY 4.0 | https://sketchfab.com/3d-models/fisher-boat-385b039e95754dca8d8c045ed0c515cf |
| Hydraulische Presse (`press`, Ironworks) | „hydraulicpressStation“ | Bharath (https://sketchfab.com/sneeky) | CC BY 4.0 | https://sketchfab.com/3d-models/hydraulicpressstation-60fa8fdc21844122abe535b0d21a4a95 |
| Drehbank (`lathe`, Ironworks) | „Desk Lathe“ | Sergey Shavin (https://sketchfab.com/ssh-72) | CC BY 4.0 | https://sketchfab.com/3d-models/desk-lathe-7b7ef0cdefdf4a0d9e483a026af98fd2 |
| Schiffsanker (`anchor`, Ironworks) | „Hall anchor“ | day9 (https://sketchfab.com/day9) | CC BY 4.0 | https://sketchfab.com/3d-models/hall-anchor-2d365a25c01d47c099860274d149cd85 |
| Kranhaken (`cranehook`, Ironworks) | „Crane Hook“ | Robert Voy (https://sketchfab.com/robertvoy) | CC BY 4.0 | https://sketchfab.com/3d-models/crane-hook-c23de791ddab490e86c0a27cc2ef79a9 |
| Etagenbetten (`bunk`, Frostline) | „Bunk Bed“ | neverfollow81 (https://sketchfab.com/neverfollow81) | CC BY 4.0 | https://sketchfab.com/3d-models/bunk-bed-3ddab7a93381496eba3c36677e777912 |
| Mammutskelett (`mammoth`, Frostline) | „Mammuthus primigenius (Blumbach)“ | The Smithsonian Institution (https://sketchfab.com/Smithsonian) | CC0 | https://sketchfab.com/3d-models/mammuthus-primigenius-blumbach-229976b3db4646b39c44e57a7e3d8744 |
| Tauchboot (`submarine`, Frostline) | „Atlantic Explorer Submarine(glb)“ | JosephWPugsley (https://sketchfab.com/JosephWPugsley) | CC BY 4.0 | https://sketchfab.com/3d-models/atlantic-explorer-submarineglb-f1645a6ec3b54e81aed7b2c105cdd6e2 |
| Alter Generator (`oldgen`, Frostline) | „Old diesel generator“ | Оrрндп ЯТG (https://sketchfab.com/orphanrtg) | CC BY 4.0 | https://sketchfab.com/3d-models/old-diesel-generator-aac2770d7c524c50a237d105111e4e5f |
| Mikroskope (`microscope`, Frostline, Terrarium) | „FMB_Microscope_01“ | FreeMeshBase (https://sketchfab.com/FreeMeshBase) | CC BY 4.0 | https://sketchfab.com/3d-models/fmb-microscope-01-b9645ae0f9f64dc6bd0ab19d8ad24085 |
| Alte Straßenbahn (`tram`, Outbreak) | „[Free] Soviet tram x-series“ | Net Med (net_3d) | CC BY 4.0 | https://sketchfab.com/3d-models/dd4aeab12b4b4c3891156d7662b79cc2 |
| U-Bahn-Wagen (`metrocar`, Outbreak) | „Subway Car“ | Dreadler | CC BY 4.0 | https://sketchfab.com/3d-models/fbcfe59ea734400a9b98b796d7135da1 |
| Karussell (`carousel`, Outbreak) | „Merry Go Round“ | w4dek | CC BY 4.0 | https://sketchfab.com/3d-models/f8ec714902244654be4bd05c032e7ceb |
| Dampflok (`steamloco`, Last Train) | „BR52 Steam Locomotive Animation“ | Ryan.Qin | CC BY 4.0 | https://sketchfab.com/3d-models/852f498c26ee457d933f7fbeeb50c8ab |
| Wasserturm (`watertower`, Last Train) | „Old Water Tower Environment“ | mapleaber | CC BY 4.0 | https://sketchfab.com/3d-models/3791b41608f842a3ab766b1763ebc3bd |
| Flugzeugwrack mit abgerissener Tragfläche (`wreck`, `wreckwing`, Whiteout; das heile Modell ist zerlegt und verbogen) | „Ilyushin Il-14N“ | 42manako | CC BY 4.0 | https://sketchfab.com/3d-models/8fae02999b384793b368e240161b4e99 |
| Urwaldbäume (Terrarium; `jungletree`, auf 12,6 m skaliert, vereinfacht, Lianen auf Kopfhöhe entfernt; `tools/assets/convert_garden.mjs`) | „Tree GN“ | TechArtBGN | CC BY 4.0 | https://sketchfab.com/3d-models/tree-gn-40da979cb23f492583ec89c4196cff4e |
| Palmen, Bananenstauden, Monstera und Farne (Terrarium; `flora`: Pflanzen einzeln herausgelöst; `tools/assets/convert_garden.mjs`) | „Tropical Plants Pack M02P“ | MozzarellaARC | CC BY 4.0 | https://sketchfab.com/3d-models/tropical-plants-pack-m02p-2f093afb792742438f0f7ba7eaab90f0 |
| Efeu (Terrarium; `flora`: `ivy`, als hängende Pflanze ausgerichtet; `tools/assets/convert_garden.mjs`) | „Ivy“ | Daniel Gryningstjerna | CC BY 4.0 | https://sketchfab.com/3d-models/ivy-d8991bd2a8c84e96b15a721a833bd4c3 |
| Taro (Terrarium; `flora`: `taro`; `tools/assets/convert_garden.mjs`) | „Taro“ | The_Structure_World | CC BY 4.0 | https://sketchfab.com/3d-models/taro-3c9390ddb8c04387afa22241ada26a7b |
| Elefantenohr (Terrarium; `flora`: `alocasia`; `tools/assets/convert_garden.mjs`) | „Elephant Ear Plant“ | BANDANNA (https://sketchfab.com/BAND_ANNA) | CC BY 4.0 | https://sketchfab.com/3d-models/elephant-ear-plant-9cd6cf1553844d4999530f8916991cef |
| Bromelien (Terrarium; `flora`: `bromeliad`, vereinfacht; `tools/assets/convert_garden.mjs`) | „BROMELIADS PLANTS“ | wasis007 | CC BY 4.0 | https://sketchfab.com/3d-models/bromeliads-plants-0930b42ec567469b8cdeaa93d37c9f06 |
| Salat (Terrarium; `flora`: `lettuce`, im Spiel eingefärbt; `tools/assets/convert_garden.mjs`) | „Lettuce“ | SirWyrm (https://sketchfab.com/SirWyrm) | CC BY 4.0 | https://sketchfab.com/3d-models/lettuce-1dfd949d61ae4d378d7c65571746f693 |
| Metallspind (`locker`) | „Metal Cabinet (Low Poly)“ | Berk Gedik (https://sketchfab.com/berkgedik) | CC BY 4.0 | https://sketchfab.com/3d-models/metal-cabinet-low-poly-1053729ad9d24d71a578622251f76deb |
| Rettungshubschrauber (`heli`, ZE Outbreak, Frostline) | „Rescue Helicopter free low poly model“ | blueskinrulez | CC BY 4.0 | https://sketchfab.com/models/0c4d0167c739469a992b5dab8fde510f (glTF-Spiegel auf OpenGameArt, hochgeladen von brylie: https://opengameart.org/node/82169) |
| Kesselwagen (`railtank`, ZE Last Train) | „Graffiti Railway Tank“ | Yaroslav Dubovikov | CC BY 4.0 | https://sketchfab.com/models/dda4e35b3d0444ce837f6db3819bd2a0 |
| Güterwagen (`wagon`, ZE Last Train; Türöffnungen mit Brettern geschlossen) | „Freight train car“ | Вячеслав | CC BY 4.0 | https://sketchfab.com/models/ca2084ce43a64a809be5ba0a0ec6cfa8 |
| Personenwagen (`coach`, ZE Last Train und ZE Outbreak; Fensterflächen dunkel und undurchsichtig) | „Passenger Car(Rail)“ | Lyskilde | CC BY 4.0 | https://sketchfab.com/models/1ec9ef29c1604487a2f498df7e744c88 |
| Sanitätswagen (`ambulance`) | „M725 Military Ambulance“ | Renafox | CC BY 4.0 | https://sketchfab.com/models/fbeafdb305114e4eb331d1b69d5fe094 |
| Sanitätszelt (`tent`) | „Tent_Military“ | Mehdi Shahsavan | CC BY 4.0 | https://sketchfab.com/models/e06d68ead08a4c44bfd5f826ecca4987 |
| Öltank (`tank`) | „Rusted Tank storage“ | Mkc | CC BY 4.0 | https://sketchfab.com/models/57be2eaf4d6b4d2980bcee4ccb35f780 |
| Chemietanks (`tankpair`) | „Chemical tank“ | Mkc | CC BY 4.0 | https://sketchfab.com/models/63c001e74ff5402fbcf1338479c9c0c5 |
| Schneemobil (`snowmobile`) | „Ski Patrol Snowmobile MEDPOLY“ | sixonetwo | CC BY 4.0 | https://sketchfab.com/models/96eca5d1835441f39eae83cb67f80529 |
| Stromaggregat (`generator`) | Poly-Haven-Modell `portable_generator` | siehe Quelle | CC0 | https://polyhaven.com/a/portable_generator |
| Abgedecktes Auto (`covered_car`) | Poly-Haven-Modell `covered_car` | siehe Quelle | CC0 | https://polyhaven.com/a/covered_car |
| Altreifen (`tyre`, zu Stapeln gesetzt) | Poly-Haven-Modell `old_tyre` | siehe Quelle | CC0 | https://polyhaven.com/a/old_tyre |
| Müllsack (`trashbag`, zu Haufen gesetzt) | Poly-Haven-Modell `trashbag` | siehe Quelle | CC0 | https://polyhaven.com/a/trashbag |

Die Modelle der Orte (Torii bis Aufsteller) sind skaliert, auf etwa 1.000 bis 31.000 Dreiecke vereinfacht und meist auf einen gemeinsamen Texturbogen je Modell umgerechnet; die Drehsperre ist ein Ausschnitt aus der größeren Metro-Station, das Brunnenwasser zeichnet das Spiel selbst.

Die Wagen, Tanks, Zelte und Fahrzeuge der Zombie-Maps wurden mit `tools/assets/convert_props.mjs` auf Spielmaß skaliert,
vereinfacht und auf JPEG-Texturen umgestellt. Ihre Kollision folgt den vermessenen Umrissen (`packages/shared/src/maps/coverProps.ts`).

**Änderungen am Hubschrauber** (mit `tools/assets/convert_vehicle.mjs`): auf 90 % skaliert, Ursprung in die
Kabinenmitte verlegt, Hauptrotor als eigener Knoten (dreht sich im Spiel), Materialien von Spec/Gloss auf
Metal/Rough umgestellt, Geometrie quantisiert. Die Kollision im Spiel folgt den Maßen von Kabine, Heckausleger und
Leitwerk.

## LOWTIDE (Natur und Material der Insel) – Poly Haven (CC0)

**Änderungen** (`tools/assets/convert_land.py`, `convert_ground.py`, `convert_meadow.py`, `convert_lowtide.py`): Netze vereinfacht, Laub zu
größeren Karten zusammengefasst, Texturen neu gespeichert (Farbe WebP, übrige JPEG, bis 4096 Bildpunkte) und farblich angeglichen;
die Jacaranda blüht, das Glas der Handlampe ist entfernt. Einzeln liegen sie unter `assets/props/` und `assets/land/`.

| Im Spiel | Original | Autor |
|---|---|---|
| Felswände | Namaqualand Cliff 01, Cliff 02 | Jenelle van Heerden, Dario Barresi, Rico Cilliers |
| Felsblöcke | Namaqualand Boulder 02–06 | Greg Zaal, Jenelle van Heerden, Dario Barresi, Rico Cilliers |
| Bäume | Jacaranda Tree, Island Tree 02 | Rico Cilliers, Rob Tuytel |
| Farn, Sträucher, Blumen | Fern 02, Shrub 02, Flower Gazania | Rob Tuytel, Rico Cilliers, James Ray Cock, Jenelle van Heerden |
| Gras | Grass Medium 01, Grass Medium 02 | Rob Tuytel, Rico Cilliers |
| Baumstumpf, Treibholz | Tree Stump 01, Dry Branches Medium 01 | Rob Tuytel, Rico Cilliers |
| Feuerstelle | Stone Fire Pit | Sebastian Platen |
| Ukulele am Lagerfeuer | Ukulele 01 | Joseph Burgan |
| Handlampen | Wooden Lantern 01 | James Ray Cock |
| Seezeichen | Lateral Sea Marker | Kuutti Siitonen, James Ray Cock |
| Funkgerät der Station 88,8 | Vintage Radio Transceiver | Mateusz Sadek |
| Boden (Sand, nasser Sand, Wiese, Weg, Fels, Blüten) | Sand 03, Damp Beach Sand, Forest Ground 01, Grass Path 3, Rock Face 03, Flower Scattered Dirt | Charlotte Baglioni, Dimitrios Savva, Rob Tuytel, Dario Barresi, Rico Cilliers |
| Holz und Blech der Bauten | Rough Wood, Blue Painted Planks, Worn Planks, Worn Corrugated Iron | Rob Tuytel, Dimitrios Savva, Jenelle van Heerden |

## Fundstücke der CURFEW – Poly Haven (CC0)

Bilder in `assets/paint/loot.webp`, gerendert mit `tools/assets/loot_icons.cjs` aus den Original-Modellen; die Modelle selbst
liegen dem Spiel nicht bei. Das „Nachtauge“ ist eigens dafür erzeugt.

| Im Spiel | Original | Autor | Quelle |
|---|---|---|---|
| Quietscheente | Rubber Duck Toy | Plat251 | https://polyhaven.com/a/rubber_duck_toy |
| Wecker | Alarm Clock 01 | Yann Kervran, James Ray Cock | https://polyhaven.com/a/alarm_clock_01 |
| Runde Brille | Round Spectacles | Sean Buckley | https://polyhaven.com/a/round_spectacles |
| Kassettenspieler | Cassette Player | Oday Abuzaeed | https://polyhaven.com/a/cassette_player |
| Gamepad | Gamepad | Josh Dean | https://polyhaven.com/a/gamepad |
| Sturmfeuerzeug | Vintage Lighter | Slinc | https://polyhaven.com/a/vintage_lighter |
| Digitaluhr | Digital Wrist Watch | Adrian C | https://polyhaven.com/a/digital_wrist_watch |
| Teeservice | Tea Set 01 | James Ray Cock, Rico Cilliers, Jurita Burger | https://polyhaven.com/a/tea_set_01 |
| Ukulele | Ukulele 01 | Joseph Burgan | https://polyhaven.com/a/Ukulele_01 |
| Messingleuchter | Brass Candleholders | Tina | https://polyhaven.com/a/brass_candleholders |
| Funkgerät | Vintage Radio Transceiver | Mateusz Sadek | https://polyhaven.com/a/vintage_radio_transceiver |
| Fotoapparat | Camera 01 | Rajil Jose Macatangay | https://polyhaven.com/a/Camera_01 |
| Schaltplatine | Circuit Board | Benny Weimer | https://polyhaven.com/a/circuit_board |
| Alter Laptop | Classic Laptop | Arrangemonk | https://polyhaven.com/a/classic_laptop |
| Schachspiel | Chess Set | Riley Queen | https://polyhaven.com/a/chess_set |
| Geschnitzter Elefant | Carved Wooden Elephant | Greg Zaal | https://polyhaven.com/a/carved_wooden_elephant |
| Taschenuhr | Vintage Pocket Watch | Tal Swicegood | https://polyhaven.com/a/vintage_pocket_watch |
| Kaminuhr | Mantel Clock 01 | Yann Kervran, Rico Cilliers | https://polyhaven.com/a/mantel_clock_01 |
| Alte Vase | Antique Ceramic Vase 01 | James Ray Cock | https://polyhaven.com/a/antique_ceramic_vase_01 |
| Schiffsmodell | Dutch Ship Medium | James Ray Cock, Rico Cilliers, Nicolò Zubbini | https://polyhaven.com/a/dutch_ship_medium |
| Marmorbüste | Marble Bust 01 | Rico Cilliers | https://polyhaven.com/a/marble_bust_01 |
| Porzellanpferd | Horse Statue 01 | Rico Cilliers | https://polyhaven.com/a/horse_statue_01 |
| Schwert des Meisters | Antique Katana 01 | Tal Swicegood | https://polyhaven.com/a/antique_katana_01 |
| Schatztruhe | Treasure Chest | Rico Cilliers | https://polyhaven.com/a/treasure_chest |

## Ego-Arme (Handschuhe, Ärmel, Hände) und Wurfbewegung – DJMaesen (CC BY 4.0)

This work is based on "knife Animated" (https://sketchfab.com/3d-models/knife-animated-f3140db917cc43389c14b5b2536c1dc8),
"heavy pistol animated" (https://sketchfab.com/3d-models/heavy-pistol-animated-b7c78c533ced40cd986c44594b778ed6) and
"Arms throwing" (https://sketchfab.com/3d-models/arms-throwing-1f9a5c717aae4d0f9b77232b7da4b875)
by DJMaesen (https://sketchfab.com/bumstrum) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).

**Änderungen** (mit `tools/assets/convert_fp.py`): Texturen verkleinert, Ärmel und Handschuhe je Team umgefärbt (Raven, Aegis;
Survivor mit bloßen Händen), Wurfbewegung auf das gemeinsame Skelett übertragen; Halten, Stiftziehen und Ausholen mit
Granaten sind daraus und aus dem Pistolengriff zusammengesetzt. Der Autor steht in keiner Verbindung zu diesem Projekt.

## Ego-Arme der Zombies – Colin.Greenall (CC BY 4.0)

This work is based on "ZOMBIE HAND" (https://sketchfab.com/3d-models/zombie-hand-66ca5bfb6aeb421a8cbccd6db0ae1458)
by Colin.Greenall (https://sketchfab.com/Colin.Greenall) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).

Änderungen (`tools/assets/prepare_zombie_arms.py`): Skelett und Hautgewichte ergänzt (das Original ist starr), Arm gestreckt und
verlängert, rechter Arm gespiegelt, Texturen verkleinert, Haut fahler eingefärbt, Blut ergänzt.

## Spielfiguren – Sketchfab (CC BY 4.0)

Lizenz: http://creativecommons.org/licenses/by/4.0/

| Verwendung | Werk | Autor |
|---|---|---|
| DEAD AIR (Figur 1) | „S.W.A.T. Operator- 4k Followers Special Remaster“, https://sketchfab.com/3d-models/swat-operator-4k-followers-special-remaster-f6923917c8014578b1c1cb2b4c249268 – laut Autor mit CC-BY-Teilen von bobeer (Handschuhe, https://skfb.ly/6TICP), VassKacsoHunor (Nachtsichtgerät, https://skfb.ly/6XssB), Simon Coenen (Helm, https://skfb.ly/JEny), Bzovius (Uniform, https://skfb.ly/6VM8q), Albin (Stiefel, https://blendswap.com/blend/18191) und Shedmon (Sturmhaube, https://skfb.ly/6R8CW) | Mateusz Woliński (https://sketchfab.com/jeandiz) |
| KRAWALL (Figur 1), DEAD AIR (Figur 4: Kopf) | „Polish soldier“, https://sketchfab.com/3d-models/polish-soldier-fb96a663fc4a4246a57ca85de3228c00 | buh (https://sketchfab.com/inobi_ll) |
| DEAD AIR (Figur 3) | „Modern Soldier“, https://sketchfab.com/3d-models/modern-soldier-358b4fb07f0146cb9b9063342db5897a | Blue Spirit (https://sketchfab.com/Blue-Spirit) |
| DEAD AIR (Figur 4: Rüstung) | „demo set of tactical light armor“, https://sketchfab.com/3d-models/demo-set-of-tactical-light-armor-5999a2d0e5c14de5b74fa139329d36f3 | DEYMAR (https://sketchfab.com/deymar) |
| DEAD AIR (Figur 4: Helm) | „Spetsnaz Ballistic Helmet // Concept“, https://sketchfab.com/3d-models/spetsnaz-ballistic-helmet-concept-469cb9a13815463ea03fd93eb90f6c4f | KPrenders (https://sketchfab.com/kp_renders) |
| KRAWALL (Figur 3) | „Sand soldier (outdated)“, https://sketchfab.com/3d-models/sand-soldier-outdated-98e1431914c1408f958d9c694352cc92 – laut Autor überwiegend aus CC0-Bausätzen von britdawgmasterfunk | buh (https://sketchfab.com/buh-late) |
| KRAWALL (Figur 4: Anzug) | „Game Ready low poly character tactical“, https://sketchfab.com/3d-models/game-ready-low-poly-character-tactical-342501b0c84843a3a418319c31ea26fa | DanlyVostok (https://sketchfab.com/1799danly) |
| KRAWALL (Figur 4: Farben) | „Jumpsuit Low Poly Game Ready (Striker14)“, https://sketchfab.com/3d-models/jumpsuit-low-poly-game-ready-striker14-da288adbddf949aa85962968732f0999 | DanlyVostok (https://sketchfab.com/1799danly) |
| Überlebende (Figur 1: Kleidung, Handschuhe von Figur 2 bis 4), DEAD AIR (Figur 2, Handschuhe von Figur 3 und 4) | „Soldier Full Tactical Gear (LowPolyGameReady)“, https://sketchfab.com/3d-models/soldier-full-tactical-gear-850593a8c7114c188395ba1849a66eb9 | DanlyVostok (https://sketchfab.com/1799danly) |
| Überlebende (Figur 1: Kappe), KRAWALL (Figur 2, Handschuhe von Figur 4) | „Military tactical suit (LowPolyGameReady)“, https://sketchfab.com/3d-models/military-tactical-suit-lowpolygameready-ef698ce36b1545a78ce592dd3db4c7ed | DanlyVostok (https://sketchfab.com/1799danly) |
| Überlebende (Figur 2: Feuerwehrmann) | „Firefighter (free download)“, https://sketchfab.com/3d-models/firefighter-free-download-042691a0afb8497798bc50174f633e68 | Jakob Scheidt (https://sketchfab.com/JaJuS-CG) |
| Überlebende (Figur 3: Polarforscher) | „Arctic Explorer Male Character“, https://sketchfab.com/3d-models/arctic-explorer-male-character-edea9d0701044ba3965dfb8cbdd20141 | chloerobyn (https://sketchfab.com/chloerobyn) |
| Überlebende (Figur 4: Jägerin) | „Winter Girl (free download)“, https://sketchfab.com/3d-models/winter-girl-free-download-f9fc06b8d4044a50a09e75ec3736ac5e | jakobscheidt (https://sketchfab.com/jakobscheidt) |
| Zombie im Schutzanzug | „Zombie Hazmat“, https://sketchfab.com/3d-models/zombie-hazmat-49b3b4307f6a4d2386fdb02354158d04 | LxNazarov (https://sketchfab.com/LxNazarov) |
| Zombie (Mann) | „Zombie (Male 1)“, https://sketchfab.com/3d-models/zombie-male-1-f40dda49b8b94f2faedf58679f676763 | LokitoBlu (https://sketchfab.com/martinezequielgorno) |
| Zombie (Frau) | „Zombie (Female 1)“, https://sketchfab.com/3d-models/zombie-female-1-ce037bf3c08e40eea92df46e4ec32b16 | LokitoBlu (https://sketchfab.com/martinezequielgorno) |
| Mutterzombie | „Zombie Mutant“, https://sketchfab.com/3d-models/zombie-mutant-795f6432ebcb4c39a2aa5039752be92a | L. (A2555) (https://sketchfab.com/A2555) |

Geprüft am 25.12.2026 über die Schnittstelle von Sketchfab: Alle 95 im Projekt verwendeten Sketchfab-Modelle stehen dort auf CC BY (93) oder CC0 (2).
Teile von DEAD AIR (Figur 1): Handschuhe („Gloves for fps game“), Nachtsichtgerät („Quad Night Vision Goggle“), Helm („PBR Tactical Helmet“), Uniform
(„Russian Soldier“) und Stiefel („Army boots“, BlendSwap) stehen heute auf CC BY. Die Sturmhaube („Balaclava“ von Shedmon) lässt sich heute nicht mehr
herunterladen und zeigt keine Lizenz; der Stand im Internet Archive vom 12.12.2023
(https://web.archive.org/web/20231212212547/https://sketchfab.com/3d-models/balaclava-01ba582bfa254779af71baac65bb1a72) weist CC BY 4.0 aus. Diese Lizenz kann
nicht zurückgenommen werden; das zusammengesetzte Modell stammt vom 7.12.2022.

Änderungen (`tools/assets/prepare_figures.py`): in die Ruhehaltung und auf die Knochen unseres Skeletts umgerechnet (Modelle ohne
Skelett: Gelenke und Hautgewichte ergänzt), Netze vereinfacht und um eine Fernstufe ergänzt, Texturen in einen Atlas je Figur
zusammengefasst, je Team umgefärbt, Aufschriften und Hoheitszeichen entfernt, eigene Team-Abzeichen ergänzt. Der Mutterzombie trägt
die Hose von „Zombie (Male 1)“, die Überlebenden und mehrere Team-Figuren kombinieren Teile verschiedener Soldatenmodelle. Die Autoren stehen in keiner Verbindung zu
diesem Projekt.

## Bewegungsaufnahmen der Figuren (CC BY 4.0 und CC BY 3.0)

| Verwendung | Original | Autoren | Lizenz | Quelle |
|---|---|---|---|---|
| Gehen und Laufen in alle Richtungen, Kampfhaltung, Sprung aus dem Stand, Gänge und Läufe der Zombies | „100STYLE Dataset“ | Ian Mason, Sebastian Starke, Taku Komura | CC BY 4.0 | https://zenodo.org/record/8127870, https://ianxmason.github.io/100style |
| Sprung im Lauf, Schläge der Zombies | „Open Motion Project“ | ACCAD / The Ohio State University | CC BY 3.0 | https://accad.osu.edu/research/motion-lab/mocap-system-and-data |

„Open Motion Project by ACCAD/The Ohio State University is licensed under a Creative Commons Attribution 3.0 Unported
License.“ Aufbereitet mit `tools/assets/prepare_motion.py`: geschnitten, auf das Skelett der Figuren umgerechnet, zu
nahtlosen Zyklen gemittelt, Vortrieb herausgerechnet (`apps/web/public/assets/characters/motion.gltf.json`).

## Skelett und Animationen der Figuren – Quaternius (CC0)

| Verwendung | Quelle | Autor | Lizenz |
|---|---|---|---|
| Skelett und Hautgewichte des Grundkörpers (männlich) | „Universal Base Characters“, https://quaternius.itch.io/universal-base-characters | Quaternius | CC0 |
| Animationen (ruhiger Stand, Hocke, Bombe legen, Gesten auf der Basis) | „Universal Animation Library“ und „Universal Animation Library 2“, https://quaternius.itch.io/universal-animation-library | Quaternius | CC0 |

Aufbereitet mit `tools/assets/prepare_characters.py`: Animationen auf die benötigten Clips gekürzt, Körper ohne
Haare/Kleidung exportiert (sichtbar sind die Figuren aus dem Abschnitt darüber).

## Geräusche

| Verwendung | Quelle | Autor | Lizenz |
|---|---|---|---|
| Alle Schüsse (Nah- und Fernvariante je Waffe) | „The Free Firearm Sound Library“ (Prepared SFX Library), https://opengameart.org/content/the-free-firearm-sound-library | Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanney (hochgeladen von bart) | CC0 |
| Magazin raus / Durchladen (Gewehr) | „Gun reload sounds“, https://opengameart.org/content/gun-reload-sounds | Joaken / SpringySpringo | CC0 |
| Magazin rein, Leerklicken | „Gun Reload Sound Effects“, https://opengameart.org/content/gun-reload-sound-effects | BMacZero | CC0 |
| Pistole nachladen | „Handgun Reload Sound Effect“, https://opengameart.org/content/handgun-reload-sound-effect | zer0_sol | CC0 |
| Schrotpatronen, Pumpen | „Shotgun Reload Sound effects“, https://opengameart.org/content/shotgun-reload-sound-effects | zer0_sol | CC0 |
| Repetieren (Scharfschützengewehr) | „2 Gun Reloads“, https://opengameart.org/content/2-gun-reloads | StarNinjas | CC0 |
| Schritte Stein | „Fantozzi's Footsteps (Grass/Sand & Stone)“, https://opengameart.org/content/fantozzis-footsteps-grasssand-stone | Fantozzi (hochgeladen von qubodup) | CC0 |
| Schritte Schnee | „42 Snow and Gravel Footsteps“, https://opengameart.org/content/42-snow-and-gravel-footsteps | Corsica_S (hochgeladen von qubodup) | CC0 |
| Schritte Metall | „Metal footsteps on concrete“, https://opengameart.org/content/metal-footsteps-on-concrete | Thimras | CC0 |
| Atmo: Außenluft (Wüste, Neon, Training) | „AMB Outside 1“, https://opengameart.org/content/amb-outside-1 | Kresiek The Furry | CC0 |
| Atmo: Vögel (Wüste, Training) | „Ambient Bird Sounds“, https://opengameart.org/content/ambient-bird-sounds | isaiah658 | CC0 |
| Atmo: elektrisches Stadtbrummen | „Scifi City - Ambient Loop“, https://opengameart.org/content/scifi-city-ambient-loop | TinyWorlds | CC0 |
| Atmo: Straßenverkehr (fern, gefiltert) | „High traffic road sounds“, https://opengameart.org/content/high-traffic-road-sounds | IgnasD | CC0 |
| Atmo: Wind | „Mild Wind Background Noise“ (Datei „wind background noise 2.wav“), https://opengameart.org/content/mild-wind-background-noise | Bashar3A | CC0 |
| Atmo: ferne Sirenen (Neon, Outbreak) | „Sirens and Alarm Noise“, https://opengameart.org/content/sirens-and-alarm-noise | aquinn | CC0 |
| Atmo: Möwen (Industrie/Hafen) | „Solo Seagull Sound Effects“, https://opengameart.org/content/solo-seagull-sound-effects | Rango Mango | CC0 |
| Atmo: dunkle Drones (Outbreak) | „Dark Ambiences“, https://opengameart.org/content/dark-ambiences | Ogrebane | CC0 |
| Klimageräte (Lüfter) | „Sound Effect - Large Fan Loop“, https://opengameart.org/content/sound-effect-large-fan-loop | Kresiek The Furry | CC0 |
| Motoren: Klimakompressor, Radar, Hubschrauber-Turbine, Rohrströmung | „Generator Loop“, https://opengameart.org/content/generator-loop | YCbCr | CC0 |
| Musik: Runde gewonnen/verloren | „Dark Sci-Fi Audio Pack“, https://opengameart.org/content/dark-sci-fi-audio-pack | SRG774 | CC0 |
| Funksprüche (synthetische Stimme) | Stimmen „Thorsten-Voice“, https://github.com/thorstenMueller/Thorsten-Voice, gesprochen von Piper, https://github.com/OHF-Voice/piper1-gpl | Thorsten Müller | CC0 (Datensatz) |
| Stimmen der zwölf Leute von SIGNAL BAY und der Radiostimme STATIC (synthetisch) | Stimmen „Thorsten-Voice“ (neutral und emotional), https://github.com/thorstenMueller/Thorsten-Voice, und „Kerstin“, https://github.com/rhasspy/dataset-voice-kerstin, gesprochen von Piper, https://github.com/OHF-Voice/piper1-gpl | Thorsten Müller; Datensatz „Kerstin“ (rhasspy) | CC0 (Datensätze) |
| Dampfstöße aus Rohren | „Steam Release Sounds“, https://opengameart.org/content/steam-release-sounds | bart | CC0 |
| Feuer (Brandgranate, brennende Fässer) | „Fireplace Sound loop“, https://opengameart.org/content/fireplace-sound-loop | StarNinjas | CC0 |

### Einzelaufnahmen aus FSD50K (freesound.org)

Bezogen aus dem Datensatz „FSD50K“ (Eduardo Fonseca, Xavier Favory, Jordi Pons, Frederic Font, Xavier Serra; CC BY 4.0),
https://huggingface.co/datasets/Fhrozen/FSD50k. Jede Aufnahme hat ihre eigene Lizenz; Fundstelle: `https://freesound.org/s/<Nummer>/`.

| Verwendung | Aufnahmen (Nummer) | Autor | Lizenz |
|---|---|---|---|
| Verschluss, Magazin und Ladehebel der Gewehre | „Airsoft GBB-r M4“ (198952) | IlDucci | CC BY 3.0 |
| Hülsen auf hartem Boden | „Shell_9mm_luger_03.wav“ (159008); „Shell_9mm_luger_02.wav“ (159003); „Shell_9mm_luger_06.wav“ (159002); „Shell_9mm_luger_04.wav“ (159005); „Shell_9mm_luger_07.wav“ (159004); „Shell_9mm_luger_09.wav“ (159007); „Shell_.30-06_Winchester_01.wav“ (158993); „Shell_.30-06_Winchester_03.wav“ (158997); „Shell_.22_Remington_02.wav“ (158991); „Shell_.22_Remington_05.wav“ (158995) | CGEffex | CC BY 3.0 |
| Querschläger | „Ricochet metal2.wav“ (96630); „Ricochet wood2.wav“ (96635); „Ricochet wood3.wav“ (96636) | CGEffex | CC BY 3.0 |
| Schritte auf Fliesen und Erde | „Footstep_Tile.wav“ (403167); „Footstep_Dirt.wav“ (403164) | FallujahQc | CC BY 3.0 |
| Einschlag in Glas | „Breaking Glass 14.mp3“ (390706); „Breaking Glass 2.mp3“ (390721) | FunWithSound | CC BY 3.0 |
| Einschlag in Glas, zerspringende Flasche | „Glass Smash 12“ (434437); „Glass Smash 3“ (434446) | MysteryPancake | CC BY 3.0 |
| Einschlag in Erde und Schnee | „Guns & Explosions Album - Bullet Impact 21.wav“ (423106) | OGsoundFX | CC BY 3.0 |
| Einschlag in Stein, Trümmer, Brandgranate | „Chipping Large Ice Block 2.wav“ (426204); „Chipping large Ice Block 1.wav“ (426205); „Torch_Swinging_ medium speed 1.wav“ (426207) | kev_durr | CC BY 3.0 |
| Einschlag in Holz | „Snapping, Wooden Fence, D.wav“ (352178); „Snapping, Wooden Fence, H.wav“ (352182); „Snapping, Wooden Fence, V.wav“ (352191) | InspectorJ | CC BY 3.0 |
| Einschlag in Holz (Knacken) | „Breaking Stick 2“ (278875) | theshaggyfreak | CC BY 3.0 |
| Explosionen | „M224 Mortar Firing Close 03“ (426161) | Nanashi | CC BY 3.0 |
| Explosionen (Druckwelle) | „explosion_high_to_low_2.wav“ (402005); „explosion_mid_fuse_1.wav“ (402011) | eardeer | CC BY 3.0 |
| Brandgranate | „Designed Fire - Impacts - Complex“ (421881) | GregorQuendel | CC BY 3.0 |
| Rauchgranate, Feuer löschen, Bewässerungsnebel (Terrarium) | „Hissing.m4a“ (415287) | TheScarlettWitch89 | CC BY 3.0 |
| Terrarium: Schott fährt; Kiste öffnen: Deckel | „Estlack_liftB_4.aif“ (118718) | estlacksensory | CC BY 3.0 |
| Ironworks: Rolltor klappert durch die Schiene | „Opening Garage Doors.wav“ (101480) | earthsounds | CC BY 3.0 |
| Terrarium: Schott schlägt zu; Kiste öffnen: aufsetzen | „big-gate-close.wav“ (339369) | newagesoup | CC BY 3.0 |
| Terrarium: Bewässerungsnebel | „porto_morning_lawn_sprinklers_09.wav“ (75972) | mhusinsky | CC BY 3.0 |
| Terrarium: Insekten im Regenwald | „Insecte-amb nuit(st).aif“ (34647) | roubignolle | CC BY 3.0 |
| Terrarium: Regenwald | „friofrioamazonas.mp3“ (13738) | reinsamba | CC BY 3.0 |
| Terrarium: Ruf des Peitschenvogels | „Eastern Whipbird - Psophodes Olivaceus.wav“ (38573) | digifishmusic | CC BY 3.0 |
| Terrarium: Stirnvögel und Papageien | „saz_green_oropendola.wav“ (100039); „saz_parrots.wav“ (100248) | soundbytez | CC BY 3.0 |
| Treffer am Körper | „Impacts_Splatter_Pineapple_001.wav“ (204026) | duckduckpony | CC BY 3.0 |
| Messertreffer, Zombie-Hieb | „Flesh Bite.wav“ (400174) | jgriffie919 | CC BY 3.0 |
| Kopfschuss | „23) Sword impact“ (427257) | GET_Accel | CC BY 3.0 |
| Kopfschuss (Knirschen) | „Bone Break 1b“ (362967) | XRTdumper | CC BY 3.0 |
| Vorbeifliegende Geschosse, Zombie-Hieb | „Swinging staff whoosh (strong) 01.wav“ (422506); „Swinging staff whoosh (strong) 06.wav“ (422511) | Nightflame | CC BY 3.0 |
| Leerklicken, Entschärfen | „Gear Clink“ (318067) | nebyoolae | CC BY 3.0 |
| Zombie-Knurren | „BEARGrowl_02.wav“ (416860); „BEARGrowl_01.wav“ (416861); „BEARGrowl_05.wav“ (416862) | tberger2168 | CC BY 3.0 |
| Schwerer Zombie | „SRSFX_LargeBeast_LongGrunts.wav“ (186673) | StephenSaldanha | CC BY 3.0 |
| Zombie-Knurren (hoch) | „Creature2.mp3“ (126731) | t000lish | CC BY 3.0 |
| Zombie stirbt | „Dying Breath“ (169747) | qubodup | CC BY 3.0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „hit - wooden 04.wav“ (406270); „hit - wooden 03.wav“ (406271); „hit - wooden 02.wav“ (406272); „hit - wooden 07.wav“ (406275); „hit - wooden 06.wav“ (406276); „hit - wooden 05.wav“ (406277); „hit - wooden 09.wav“ (406278) | Anthousai | CC0 |
| Zerbrechende Fensterscheiben | „030.wav“ (173622); „028.wav“ (173621); „016.wav“ (173614); „012.wav“ (173604); „019.wav“ (173591) | gevaroy | CC0 |
| Curfew: Bohrer | „Pneumatic drill - Atlas Copco unknown - Through“ (386266); „Pneumatic drill - Atlas Copco npk nrd14r - Run aggressive“ (386264) | ldezem | CC0 |
| Curfew: Horn der Bahn | „Locomotive Horn (whistle)“ (278176) | kangaroovindaloo | CC0 |
| Curfew: Bahn fährt ein und ab, Türen, Druckluft | „train arrive slow 1“ (341203); „train door open 1a“ (341198); „Tilt Train Door Close 3A“ (349136) | Yoyodaman234 | CC0 |
| Curfew: Taschenlampe | „Flashlight clicking.wav“ (366897) | Marissrar | CC0 |
| Curfew: Zündschnur und Brennen des Thermits | „fuse_burning_48khz.wav“ (45650) | elonen | CC0 |
| Curfew: Treffer beim Bohren (Amboss) | „Anvil – Lokomo 125 kg – Hammer on 3mm steel 1 time short“ (386113) | ldezem | CC0 |
| Curfew: Spieluhr, Fundstücke | „Celesta_C#4.wav“ (413761) | pjcohen | CC0 |
| Curfew: Fundstücke | „Glockenspiel_32_c4_01“ (348911) | cabled_mess | CC0 |
| Curfew: Kopfgeld, Münzen | „Natural Metal Coin Sound 3.wav“ (400113) | shnur_ | CC0 |
| Curfew: Schrei der Infizierten | „MONTECOT_Mélissa_2015_2016_monsters_voices.wav“ (345034) | iut_Paris8 | CC0 |
| Curfew: Sirene am Alarm-Tresor | „Warning Siren / War Siren – Trondheim Norway.mp3“ (262278) | Ubehag | CC0 |
| Scheibe springt | „breaking_small_window.wav“ (163364) | MikaF | CC0 |
| Terrarium: Tür der Magnetbahn, Schott | „train door open 2a (no beeping)“ (341328) | Yoyodaman234 | CC0 |
| Ironworks: Motor des Rolltors | „Opening Garage.mp3“ (414820) | bokal | CC0 |
| Dustfront: Vorhangringe auf der Stange | „SHOWER CURTAIN SLIDING.wav“ (345102) | metrostock99 | CC0 |
| Dustfront: Stoff des Vorhangs | „160170_wind blowing curtain_OWI.WAV“ (367328) | CarloVan19 | CC0 |
| Frostline: Druckluft der Schleuse | „Train Air Brake 01.wav“ (388568); „Train Air Brake 02.wav“ (388565) | totalcult | CC0 |
| Neon: Hauptschalter im Parkhaus | „pressing a light toggle switch“ (249931) | hintringer | CC0 |
| Terrarium: Sprühnebel | „Spray 3.wav“ (164685) | Adam_N | CC0 |
| Terrarium: Magnetbahn | „S-Bahn Train 1“ (380679) | simgo | CC0 |
| Terrarium: Wasserfall | „torrential1.wav“ (395105) | AGC66 | CC0 |
| Terrarium: Wasserfall | „Waterfall.wav“ (250943) | mas123456 | CC0 |
| Terrarium: Vogelstimmen | „Forest Birds singing“ (427085) | Maxyspb | CC0 |
| Terrarium: Vogelstimmen | „SOKOLOFF_Anastasia_2018_Birds.wav“ (426953) | iut_Paris8 | CC0 |
| Last Train: Dampfpfeife der Lok | „Steam Whistle.mp3“ (71778) | Bidone | CC0 |
| Kiste öffnen; Last Train und Outbreak: Tor bricht auf, Container schlägt auf, Seil reißt; Terrarium: Schott schlägt zu | „Steel_Disk_Bang_Multiple.wav“ (340583); „Steel_On_Steel_Impacts_Many.wav“ (340493); „Steel_Disk_Scrape_3.wav“ (340606) | mickyman5000 | CC0 |
| Outbreak: ächzende Brücke | „Moaning Chair.aif“ (175410) | Housed1J | CC0 |
| Outbreak: ächzende Brücke; Terrarium: Schott | „cemeterygate16.aif“ (399449) | celadon_noise | CC0 |
| Outbreak: ächzende Brücke | „rusty creak 1.wav“ (274085) | sforsman | CC0 |
| Outbreak: Brückenteile fallen in den Fluss | „Big Splash.wav“ (316744) | Bird_man | CC0 |
| Outbreak: Brückenteile fallen in den Fluss | „SPLASH.wav“ (9508) | petenice | CC0 |
| Outbreak: Brückenteile fallen in den Fluss | „Water splash“ (404829) | nilbul | CC0 |
| Outbreak: Brückenteile fallen in den Fluss; Basis: Sturz ins Wasser | „rock splash.wav“ (378262) | 13GPanska_Kubinova_Karolina | CC0 |
| Basis: Sturz ins Wasser | „SPLASH (by blaukreuz)“ (212143) | qubodup | CC0 |
| Basis: Meer am Ufer | „Harbor Ambience 2“ (254130) | cliftonmcarlson | CC0 |
| Basis: Meer am Ufer | „sea 03.wav“ (425072); „sea 02.wav“ (425073) | hmilleo | CC0 |
| Last Train: rollender Kesselwagen | „screeching train.wav“ (95067) | cognito perceptu | CC0 |
| Schritte auf Scherben | „breaking glass with feet.wav“ (404923) | squidge316 | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „splitting an old tree trunk, close up, one single crack, H6.wav“ (354104) | Bini_trns | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Bullet Hit Metal“ (267893) | coolguy244e | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „zombie breath“ (426229) | derjuli | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „metallic thumps.wav“ (400866) | eardeer | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Running with leather bag filled with rocks“ (391882) | Ephisus | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Metal sound 9 (knife unsheathed)“ (387957) | giddster | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „SFX_Steps_Gravel_Run.wav“ (401346); „Footstep_Metal_1.wav“ (421134); „Jump_Metal_1.wav“ (421141); „Footstep_Metal_Crouch_1.wav“ (421147) | GiocoSound | CC0 |
| Kiste öffnen: Ringe rasten; Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „pressing a light toggle switch“ (249931) | hintringer | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Bone break/crack 4“ (395423) | ihitokage | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Footsteps_Stone_2.wav“ (422756); „Footsteps_Stone_4.wav“ (422762) | KieranKeegan | CC0 |
| Kiste öffnen: Riegel; Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „metal clips and climbing gear handling ext rattling strap dummy victim to gurney for air lift rescue.flac“ (405043) | kyles | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Anvil - Lokomo A 100 kg - Hammer on back 1 time short“ (386100); „Anvil - Lokomo A 100 kg - Hammer on back 1 time short and bright“ (386106); „Anvil - Lokomo 125 kg - Hammer on 16mm steel 1 times short“ (386109); „Anvil - Lokomo 125 kg - Hammer on 3mm steel 1 time“ (386111); „Anvil - Lokomo 125 kg - Hammer on 3mm steel 1 time short v2“ (386114); „Anvil - Lokomo 125 kg - Hammer on 6mm steel 1 time“ (386129); „Anvil - Lokomo 125 kg - Hammer on 6mm steel 1 time short“ (386130) | ldezem | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „shotgun sounds“ (145209) | lensflare8642 | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Tiny Hammer on Stone.wav“ (389692) | meggiepie | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „WoodType_1_Footstep_LeatherBoot.wav“ (405112) | monte32 | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Explosion.wav“ (388329) | morganpurkis | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „VSH-04-fist-thump-concrete wall-short.wav“ (369073); „VSH-14-fist-slam-concrete wall-short.wav“ (369109); „VSH-38-pop-concrete wall-med.wav“ (369138) | newagesoup | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „small metal object fall“ (259553) | nicktermer | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „jacket zipping and rustling“ (208689) | Ownederd | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „swosh-03.flac“ (59990); „Swosh Sword Swing“ (59992); „Swipe Whoosh“ (60007); „Clean Whoosh Sound“ (60013) | qubodup | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Live Swoosh_28.wav“ (402262) | s-cheremisinov | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Dist_Chr_G_rock_pm.wav“ (12000) | SpeedY | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „wood_10c_startassneakers_run.wav“ (273407) | sturmankin | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Fist Hitting Hand“ (413292) | Timmeh515 | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Roar.wav“ (410343) | waxsocks | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Footsteps in snow.wav“ (382275) | XiiiSamples | CC0 |
| Bohrinsel: Sturmsee unter den Decks | „Wind-sea 03-091007.wav“ (82270) | ra_gun | CC0 |
| Bohrinsel: Sturmsee unter den Decks | „Crashing Waves into Rocks 1“ (376799) | amholma | CC0 |
| Bohrinsel: Hubschrauber | „helicopter1.wav“ (181071) | dwareing | CC0 |
| Bohrinsel: Donner und Blitzeinschlag | „peal of thunder close“ (243778) | bastipictures | CC0 |
| Bohrinsel: Donner und Blitzeinschlag | „Thunder 1“ (253953) | Yoyodaman234 | CC0 |
| Bohrinsel: Donner und Blitzeinschlag | „big_lightning_with_dc_spike_reverse.wav“ (22033) | Ionizing | CC0 |
| Bohrinsel: Donner und Blitzeinschlag | „June Thunder 180601_1418 (2).wav“ (432163) | toiletrolltube | CC0 |
| Bohrinsel: Fangarme und Vorarbeiter (Brüllen) | „Beast Roar from raw to finish.wav“ (326743) | cylon8472 | CC0 |
| Bohrinsel: Fangarme und Vorarbeiter (Brüllen) | „Dino Hiss Dragon Roar“ (320345) | syrvive | CC0 |
| Bohrinsel: Fangarme und Vorarbeiter (Brüllen) | „härg9.0.wav“ (202072) | harleto | CC0 |
| Bohrinsel: Fangarme und Vorarbeiter (Brüllen) | „Deep Roar Burp.wav“ (345731) | noahpardo | CC0 |
| Bohrinsel: Säure, Fangarme, Klettern (nasse Geräusche) | „splat2.ogg“ (361030) | gprosser | CC0 |
| Bohrinsel: Säure, Fangarme, Klettern (nasse Geräusche) | „Squelch_4.wav“ (148972) | Adam_N | CC0 |
| Bohrinsel: Säure, Fangarme, Klettern (nasse Geräusche) | „Eating Juicy Meat.wav“ (234237) | ProductionNow | CC0 |
| Bohrinsel: Fangarm schlägt auf Stahl; Ankündigung des Bosses | „cemeterygate3.aif“ (399453) | celadon_noise | CC0 |
| Bohrinsel: Strom (Kettenblitz) | „Electricity 1“ (341609) | PureAudioNinja | CC0 |

Aufbereitet mit `tools/assets/prepare_sounds.py` (48 kHz): Nahaufnahme, tiefer gestimmter Körper, die Mitteldistanz-Aufnahme
derselben Waffe mit ihrem echten Nachhall und ein Verschlussgeräusch werden zu Stereo-Schüssen gemischt, dazu Fernvarianten;
Nachladen, Einschläge, Explosionen, Schritte und Zombies sind Mischungen aus mehreren der genannten Aufnahmen. Rein errechnet
sind das Piepsen der Bombe, Menü- und Treffertöne, Sirene, Tor-Motor, Überschallknall, die Drehorgel des Karussells
(eigene Melodie), die Sturmböe und die Hallräume. Der Nachhall je Map
entsteht zur Laufzeit (Impulsantwort in `audio.ts`). Zuordnung: `apps/web/src/game/audio/soundManifest.gen.ts`.

Die Umgebungsatmo wurde mit `tools/assets/prepare_ambience.py` aufbereitet: Ausschnitte gefiltert, auf gleiche
Lautheit gebracht und durch Überblendung zu nahtlosen Schleifen gemacht; Einzelgeräusche als Sprites
(`ambienceManifest.gen.ts`). Das Windpfeifen (Frostline, Outbreak, Industrie, Wüste) ist prozedural
(gefiltertes Rauschen) und stammt aus keiner Aufnahme. Ebenfalls prozedural: Summen und Knistern der
Neonschilder sowie das Rotor-Wummern des Hubschraubers (gepulstes, gefiltertes Rauschen).

## Musik

Zugeschnitten und auf gleiche Lautheit gebracht mit `tools/assets/prepare_music.py`. Auf den Seiten des Free Music Archive sind alle
Stücke als „AI generated? No“ angegeben. Stücke von Scott Buckley: released under CC-BY 4.0, www.scottbuckley.com.au.

| Stück | Künstler | Lizenz | Quelle |
| --- | --- | --- | --- |
| Neon | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/neon/ |
| Back To The Sea | Shaloza | CC0 1.0 | https://freemusicarchive.org/music/shaloza/tropical-house/back-to-the-sea-1/ |
| Blue Skies | HoliznaCC0 | CC0 1.0 | https://freemusicarchive.org/music/holiznacc0/lazy-summer-lofi-1/blue-skiesmp3/ |
| Maalhos | Shaloza | CC0 1.0 | https://freemusicarchive.org/music/shaloza/tropical-house/maalhos/ |
| Roof Tops | HoliznaCC0 | CC0 1.0 | https://freemusicarchive.org/music/holiznacc0/summer-air-lo-fi/roof-tops/ |
| City Lights | HoliznaCC0 | CC0 1.0 | https://freemusicarchive.org/music/holiznacc0/be-happy-with-who-you-are/city-lights-1/ |
| Ocean Memory | HoliznaCC0 | CC0 1.0 | https://freemusicarchive.org/music/holiznacc0/ocean-memory-lo-fi-chill/ocean-memory/ |
| The Last Long Day | HoliznaCC0 | CC0 1.0 | https://freemusicarchive.org/music/holiznacc0/summer-air-lo-fi/the-last-long-day/ |
| Lost In The City | HoliznaCC0 | CC0 1.0 | https://freemusicarchive.org/music/holiznacc0/lost/lost-in-the-city/ |
| Busted Jazz | HoliznaCC0 | CC0 1.0 | https://freemusicarchive.org/music/holiznacc0/lo-fi-and-chill/busted-jazz/ |
| 3 (Jazz) | HoliznaCC0 | CC0 1.0 | https://freemusicarchive.org/music/holiznacc0/busted-guitar-jazz/3-jazz/ |
| Ghost Surf Rock | Loyalty Freak Music | CC0 1.0 | https://freemusicarchive.org/music/Loyalty_Freak_Music/WITCHY_BATTY_SPOOKY_HALLOWEEN_IN_SEPTEMBER_/Ghost_Surf_Rock/ |
| Make Funk | HoliznaCC0 | CC0 1.0 | https://freemusicarchive.org/music/holiznacc0/bassic/make-funk/ |
| Electric Dreams | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/electric-dreams/ |
| Unwind | HoliznaCC0 | CC0 1.0 | https://freemusicarchive.org/music/holiznacc0/kick-it-laid-back-hiphop/unwind/ |
| Simulacra | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/simulacra/ |
| Victor Lux | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/victor-lux/ |
| Undertow | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/undertow/ |
| Juggernaut | Scott Buckley | CC BY 4.0 | https://www.scottbuckley.com.au/library/juggernaut/ |

Die Funksprüche sind **keine Aufnahmen eines Sprechers**, sondern mit `tools/assets/prepare_radio.py` künstlich erzeugt
(Sprachsynthese „Piper“ mit den Stimmen „Thorsten-Voice“) und durch einen Funkfilter geschickt; je Spruch wird aus
mehreren Versuchen der verständlichste genommen (geprüft mit Spracherkennung). Dasselbe Skript kürzt die Musik
zum Rundenende. Das Syntheseprogramm selbst wird nicht mit ausgeliefert.

Auch die Leute von SIGNAL BAY und die Radiostimme STATIC sind **künstliche Stimmen** (`tools/cast/voices.py`): Tonhöhe,
Tempo und Klang (Maske, Helm, Funk) sind je Person eigens eingestellt, die Texte stehen in `packages/shared/src/cast.ts`.
Die Porträts (`assets/cast/people.webp`) und die Bilder der Orte (`assets/art/`) sind im Spiel selbst aufgenommen.
