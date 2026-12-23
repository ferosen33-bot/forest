# Credits & Lizenzen der externen Assets

Die meisten unten genannten Dateien stehen unter **CC0 1.0 (Public Domain)**; dort ist eine Namensnennung nicht
vorgeschrieben, wird hier aber trotzdem gemacht. **Ausnahmen: die Schusswaffen-Modelle, einige Map-Props und der
Rettungshubschrauber stehen unter CC BY 4.0** – die vorgeschriebene Namensnennung (Autor, Titel, Quelle, Lizenz,
Hinweis auf Änderungen) steht in den Abschnitten „Waffenmodelle“ und „Map-Props“ (auch im Spiel unter „Credits“). Die Dateien liegen in `apps/web/public/assets/`. Sie wurden
mit den Skripten in `tools/assets/` heruntergeladen bzw. aufbereitet: verkleinert, neu kodiert und
geschnitten. Am Inhalt wurde nichts erfunden oder hinzugefügt.

Alles, was hier nicht aufgeführt ist, wird zur Laufzeit prozedural erzeugt. Dazu gehören:

- Team-Abzeichen der Figuren (AEGIS-Schild, RAVEN-Vogel)
- das Zielfernrohr des Swift Scout
- übrige Deko-Objekte (Laternen-Stelen mit LED-Ring, Buchs-Hecken in den Pflanzkübeln, Palmen, Markisen, Antennen usw.)
- Near-Future-Elemente: LED-Lichtbänder, Glasfassaden-Bänder und Stahl-Lisenen an den Fassaden, Holo-Markierungen
  der Bombenplätze, die Bombe („Signal-Ladung“) mit Lichtsäule
- Glas-, Eis-, Neon-, Gitter- und Warnstreifen-Texturen
- Explosionen, UI- und Zombie-Geräusche

## Schriften (SIL Open Font License 1.1)

| Schrift | Autor | Quelle | Lizenz |
|---|---|---|---|
| Chakra Petch (500/600/700) – Überschriften, Logo, HUD-Zahlen | The Chakra Petch Project Authors (Cadson Demak) | Google Fonts, eingebunden über npm `@fontsource/chakra-petch` | OFL 1.1 |
| Inter (400–700) – Fließtext | The Inter Project Authors (Rasmus Andersson) | https://rsms.me/inter, eingebunden über npm `@fontsource/inter` | OFL 1.1 |

Die Schriftdateien (woff2, nur lateinischer Zeichensatz) werden beim Build unverändert mitgeliefert.
Lizenztext: https://openfontlicense.org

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
| pavement (Gehwege) | Concrete Pavement | Charlotte Baglioni |
| wall_plaster (Putzfassaden) | Painted Plaster Wall | Amal Kumar |
| wall_sheet (Blechfassaden, entfärbt) | Box Profile Metal Sheet | Amal Kumar |
| wall_brick (Ziegelfassaden) | Factory Brick | Rob Tuytel |
| wall_board (Sichtbeton) | Concrete Layers 02 | Rob Tuytel |
| under_brick_tan (Mauerwerk unter Putz) | Brick Wall 02 | Dimitrios Savva |
| under_brick_old (Mauerwerk unter Putz) | Red Brick Plaster Patch 02 | Rob Tuytel |
| under_rust (Rost unter Lack) | Rust Coarse 01 | Dimitrios Savva, Rico Cilliers |
| under_crack (rissiger Beton) | Cracked Concrete Wall | Dimitrios Savva, Rico Cilliers |

Die vier `under_`-Texturen liegen als Farbe und als gepacktes Bild (Normale x/y, Rauheit) vor.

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
| ruins | Overcast Soil (Pure Sky) | Jarod Guest, Sergej Majboroda |

## Waffenmodelle – Sketchfab-Autoren (CC BY 4.0)

Die Schusswaffen-Modelle stammen von Sketchfab. Kestrel P9, Mako MP, Ravager AR, Sentinel M7 und Falcon Carbine
wurden im Dezember 2026 direkt über die Sketchfab-Download-API bezogen, die übrigen über den Objaverse-Datensatz
(https://huggingface.co/datasets/allenai/objaverse). Lizenz jeweils
**Creative Commons Attribution 4.0** (https://creativecommons.org/licenses/by/4.0/).

| Im Spiel (fiktiver Name) | Original-Titel | Autor | Quelle |
|---|---|---|---|
| Kestrel P9 | „Heckler & Koch USP Pistol“ | Urpo | https://sketchfab.com/3d-models/heckler-koch-usp-pistol-972e3643000246e8959a6df509557bcc |
| Vector .45 | „Hand Gun-M1911A1“ | vijoyanto | https://sketchfab.com/3d-models/hand-gun-m1911a1-6ec90b8d2093490e98cc03d302e039b8 |
| Basilisk .50 | „GameReady: Colt Python Revolver“ | HYQQM | https://sketchfab.com/3d-models/gameready-colt-python-revolver-3def6e3980e64dfa832f298004ce1b94 |
| Wasp SMG | „MAC 10“ | millermeln | https://sketchfab.com/3d-models/mac-10-59f5621c258e4b3f95120ee5dbf5bc7f |
| Mako MP | „HK MP5 (9mm submachine gun)“ | quick_loop (so_O) | https://sketchfab.com/3d-models/hk-mp5-9mm-submachine-gun-c503d96157614fb78b5953d49e643b78 |
| Breacher 12 | „ShotGun“ | N-Div Normals | https://sketchfab.com/3d-models/shotgun-53dbac8a61d04cb9bfd49de672efe5b7 |
| Tempest Auto-12 | „M4 Super 90 (JW2) Brand-Friendly version“ | haoliu95 | https://sketchfab.com/3d-models/m4-super-90-jw2-brand-friendly-version-7e472e24152246708cac8b6f1613c7a8 |
| Ravager AR | „AK-47 - Game Ready Assault Rifle Weapon“ | Billy Jackman (billyjackman3d) | https://sketchfab.com/3d-models/ak-47-game-ready-assault-rifle-weapon-dc58144409534abbb60970638d171f9f |
| Sentinel M7 | „M4A1“ | TORI106 | https://sketchfab.com/3d-models/m4a1-33107f38b23c45cc8103768c0e961cdf |
| Falcon Carbine | „FAMAS“ | Frostoise | https://sketchfab.com/3d-models/famas-7d35e14ad8874d148ce9cc46e5765a6b |
| Lancer DMR | „scar-h“ | jj7123249 | https://sketchfab.com/3d-models/scar-h-9197ac88c5d14758952b9321a6ec420a |
| Longbow .338 | „Bolt Action Sniper Rifle“ | CMArts | https://sketchfab.com/3d-models/bolt-action-sniper-rifle-d038036fecf34c5cb75c96ff51e0c04e |
| Swift Scout | „free_Kar98k“ | kumeli1 | https://sketchfab.com/3d-models/free-kar98k-3a9b06df08664f2eafe1ba02b5eda843 |
| Splittergranate | „M67 Fragmentation Grenade“ | FJH | https://sketchfab.com/3d-models/m67-fragmentation-grenade-26eda181849f4d188f69105302fd7b65 |
| Blendgranate | „M84 Stun Grenade "Flashbang"“ | vanillatography | https://sketchfab.com/3d-models/m84-stun-grenade-flashbang-3dbda8fe68ff4efdbf59f7d414c5619c |
| Rauchgranate | „M18 Smoke Grenade“ | vanillatography | https://sketchfab.com/3d-models/m18-smoke-grenade-46343925ad0e47cf927e66da7953c372 |
| Brandgranate | „Incendiary Grenade“ | R.Linden | https://sketchfab.com/3d-models/incendiary-grenade-74a5e9a18c1947118d1895dca900afb5 |

**Änderungen** (mit `tools/assets/convert_guns_textured.mjs`): Ausrichtung (Lauf nach −Z), Normierung auf Länge 1,
Ursprung am Griff, Geometrie vereinfacht (Wasp, Breacher, Swift Scout, Falcon Carbine), Materialien zu einem Textur-Atlas
zusammengefasst, Magazin/Verschluss/Schlitten/Pumpgriff als eigene Teile abgetrennt (`tools/assets/split_parts.py`), Texturen verkleinert/neu kodiert, Grundfarbe teils abgedunkelt (Wasp), Schriftzüge/Wappen aus den Texturen entfernt (Tempest, Basilisk, Rauchgranate),
oranger Vordergriff der Lancer DMR dunkelgrau eingefärbt.
Bei Kestrel P9 und Mako MP wurden alle Materialien auf undurchsichtig gestellt. Beim Swift Scout wird
im Spiel ein prozedurales Zielfernrohr ergänzt; Swift Scout und Vector .45 bekommen ein prozedurales Magazin (im Original keines vorhanden). Die Waffennamen im Spiel sind fiktiv; die Autoren stehen in keiner
Verbindung zu diesem Projekt.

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
| Metallspind (`locker`) | „Metal Cabinet (Low Poly)“ | Berk Gedik (https://sketchfab.com/berkgedik) | CC BY 4.0 | https://sketchfab.com/3d-models/metal-cabinet-low-poly-1053729ad9d24d71a578622251f76deb |
| Rettungshubschrauber (`heli`, ZE Outbreak) | „Rescue Helicopter free low poly model“ | blueskinrulez | CC BY 4.0 | https://sketchfab.com/models/0c4d0167c739469a992b5dab8fde510f (glTF-Spiegel auf OpenGameArt, hochgeladen von brylie: https://opengameart.org/node/82169) |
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

Die Wagen, Tanks, Zelte und Fahrzeuge der Zombie-Maps wurden mit `tools/assets/convert_props.mjs` auf Spielmaß skaliert,
vereinfacht und auf JPEG-Texturen umgestellt. Ihre Kollision folgt den vermessenen Umrissen (`packages/shared/src/maps/coverProps.ts`).

**Änderungen am Hubschrauber** (mit `tools/assets/convert_vehicle.mjs`): auf 90 % skaliert, Ursprung in die
Kabinenmitte verlegt, Hauptrotor als eigener Knoten (dreht sich im Spiel), Materialien von Spec/Gloss auf
Metal/Rough umgestellt, Geometrie quantisiert. Die Kollision im Spiel folgt den Maßen von Kabine, Heckausleger und
Leitwerk.

## Kampfmesser – Quaternius „Ultimate Gun Pack“ (CC0)

- Quelle: https://quaternius.com bzw. der OpenGameArt-Spiegel
  https://opengameart.org/content/ultimate-gun-pack (OBJ/MTL).
- Konvertiert mit `tools/assets/convert_guns.mjs`; die Materialien werden im Spiel durch PBR-Materialien ersetzt.
  Die Schusswaffen dieses Pakets wurden durch die oben genannten CC-BY-Modelle ersetzt.

## Ego-Arme (Handschuhe und Ärmel) – bobeer (CC BY 4.0)

This work is based on "Gloves for fps game" (https://sketchfab.com/3d-models/gloves-for-fps-game-3b321da343714e9597e3e86af8a0a7a6)
by bobeer (https://sketchfab.com/bobeer) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).

**Änderungen** (mit `tools/assets/prepare_fparms.py`): linker Arm gespiegelt als rechter Arm, Skelett umbenannt und
Handgelenk verlegt, Netz einmal unterteilt, Texturen verkleinert, Stoff und Handschuhe je Team umgefärbt (Raven, Aegis;
Survivor nutzt die Originalfarben). Griffhaltungen je Waffe sind eigene Arbeit (`apps/web/dev/grips.ts`).
Der Autor steht in keiner Verbindung zu diesem Projekt.

## Ego-Arme der Zombies – Colin.Greenall (CC BY 4.0)

This work is based on "ZOMBIE HAND" (https://sketchfab.com/3d-models/zombie-hand-66ca5bfb6aeb421a8cbccd6db0ae1458)
by Colin.Greenall (https://sketchfab.com/Colin.Greenall) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/).

Änderungen (`tools/assets/prepare_zombie_arms.py`): Skelett und Hautgewichte ergänzt (das Original ist starr), Arm gestreckt und
verlängert, rechter Arm gespiegelt, Texturen verkleinert, Haut fahler eingefärbt, Blut ergänzt.

## Spielfiguren – Sketchfab (CC BY 4.0)

Lizenz: http://creativecommons.org/licenses/by/4.0/

| Verwendung | Werk | Autor |
|---|---|---|
| AEGIS | „S.W.A.T. Operator- 4k Followers Special Remaster“, https://sketchfab.com/3d-models/swat-operator-4k-followers-special-remaster-f6923917c8014578b1c1cb2b4c249268 – laut Autor mit CC-BY-Teilen von bobeer (Handschuhe, https://skfb.ly/6TICP), VassKacsoHunor (Nachtsichtgerät, https://skfb.ly/6XssB), Simon Coenen (Helm, https://skfb.ly/JEny), Bzovius (Uniform, https://skfb.ly/6VM8q), Albin (Stiefel, https://blendswap.com/blend/18191) und Shedmon (Sturmhaube, https://skfb.ly/6R8CW) | Mateusz Woliński (https://sketchfab.com/jeandiz) |
| RAVEN | „Polish soldier“, https://sketchfab.com/3d-models/polish-soldier-fb96a663fc4a4246a57ca85de3228c00 | buh (https://sketchfab.com/inobi_ll) |
| Überlebende (Kleidung) | „Soldier Full Tactical Gear (LowPolyGameReady)“, https://sketchfab.com/3d-models/soldier-full-tactical-gear-850593a8c7114c188395ba1849a66eb9 | DanlyVostok (https://sketchfab.com/1799danly) |
| Überlebende (Kappe) | „Military tactical suit (LowPolyGameReady)“, https://sketchfab.com/3d-models/military-tactical-suit-lowpolygameready-ef698ce36b1545a78ce592dd3db4c7ed | DanlyVostok (https://sketchfab.com/1799danly) |
| Zombie im Schutzanzug | „Zombie Hazmat“, https://sketchfab.com/3d-models/zombie-hazmat-49b3b4307f6a4d2386fdb02354158d04 | LxNazarov (https://sketchfab.com/LxNazarov) |
| Zombie (Mann) | „Zombie (Male 1)“, https://sketchfab.com/3d-models/zombie-male-1-f40dda49b8b94f2faedf58679f676763 | LokitoBlu (https://sketchfab.com/martinezequielgorno) |
| Zombie (Frau) | „Zombie (Female 1)“, https://sketchfab.com/3d-models/zombie-female-1-ce037bf3c08e40eea92df46e4ec32b16 | LokitoBlu (https://sketchfab.com/martinezequielgorno) |
| Mutterzombie | „Zombie Mutant“, https://sketchfab.com/3d-models/zombie-mutant-795f6432ebcb4c39a2aa5039752be92a | L. (A2555) (https://sketchfab.com/A2555) |

Änderungen (`tools/assets/prepare_figures.py`): in die Ruhehaltung und auf die Knochen unseres Skeletts umgerechnet (Modelle ohne
Skelett: Gelenke und Hautgewichte ergänzt), Netze vereinfacht und um eine Fernstufe ergänzt, Texturen in einen Atlas je Figur
zusammengefasst, je Team umgefärbt, Aufschriften und Hoheitszeichen entfernt, eigene Team-Abzeichen ergänzt. Der Mutterzombie trägt
die Hose von „Zombie (Male 1)“, die Überlebenden kombinieren Teile beider Soldatenmodelle. Die Autoren stehen in keiner Verbindung zu
diesem Projekt.

## Skelett und Animationen der Figuren – Quaternius (CC0)

| Verwendung | Quelle | Autor | Lizenz |
|---|---|---|---|
| Skelett und Hautgewichte des Grundkörpers (männlich) | „Universal Base Characters“, https://quaternius.itch.io/universal-base-characters | Quaternius | CC0 |
| Animationen (Idle, Gehen, Rennen, Ducken, Springen, Sterben, Zielen, Nachladen, Bombe legen, Werfen, Zombie-Bewegungen …) | „Universal Animation Library“ und „Universal Animation Library 2“, https://quaternius.itch.io/universal-animation-library | Quaternius | CC0 |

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
| Musik: Menü, Runde gewonnen/verloren | „Dark Sci-Fi Audio Pack“, https://opengameart.org/content/dark-sci-fi-audio-pack | SRG774 | CC0 |
| Funksprüche (synthetische Stimme) | Stimmen „Thorsten-Voice“, https://github.com/thorstenMueller/Thorsten-Voice, gesprochen von Piper, https://github.com/OHF-Voice/piper1-gpl | Thorsten Müller | CC0 (Datensatz) |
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
| Rauchgranate, Feuer löschen | „Hissing.m4a“ (415287) | TheScarlettWitch89 | CC BY 3.0 |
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
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „splitting an old tree trunk, close up, one single crack, H6.wav“ (354104) | Bini_trns | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Bullet Hit Metal“ (267893) | coolguy244e | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „zombie breath“ (426229) | derjuli | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „metallic thumps.wav“ (400866) | eardeer | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Running with leather bag filled with rocks“ (391882) | Ephisus | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Metal sound 9 (knife unsheathed)“ (387957) | giddster | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „SFX_Steps_Gravel_Run.wav“ (401346); „Footstep_Metal_1.wav“ (421134); „Jump_Metal_1.wav“ (421141); „Footstep_Metal_Crouch_1.wav“ (421147) | GiocoSound | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „pressing a light toggle switch“ (249931) | hintringer | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Bone break/crack 4“ (395423) | ihitokage | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „Footsteps_Stone_2.wav“ (422756); „Footsteps_Stone_4.wav“ (422762) | KieranKeegan | CC0 |
| Einschläge, Schritte, Mechanik, Explosionen, Bedienklänge | „metal clips and climbing gear handling ext rattling strap dummy victim to gurney for air lift rescue.flac“ (405043) | kyles | CC0 |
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

Aufbereitet mit `tools/assets/prepare_sounds.py` (48 kHz): Nahaufnahme, tiefer gestimmter Körper, die Mitteldistanz-Aufnahme
derselben Waffe mit ihrem echten Nachhall und ein Verschlussgeräusch werden zu Stereo-Schüssen gemischt, dazu Fernvarianten;
Nachladen, Einschläge, Explosionen, Schritte und Zombies sind Mischungen aus mehreren der genannten Aufnahmen. Rein errechnet
sind das Piepsen der Bombe, Menü- und Treffertöne, Sirene, Tor-Motor, Überschallknall und die Hallräume. Der Nachhall je Map
entsteht zur Laufzeit (Impulsantwort in `audio.ts`). Zuordnung: `apps/web/src/game/audio/soundManifest.gen.ts`.

Die Umgebungsatmo wurde mit `tools/assets/prepare_ambience.py` aufbereitet: Ausschnitte gefiltert, auf gleiche
Lautheit gebracht und durch Überblendung zu nahtlosen Schleifen gemacht; Einzelgeräusche als Sprites
(`ambienceManifest.gen.ts`). Das Windpfeifen (Frostline, Outbreak, Industrie, Wüste) ist prozedural
(gefiltertes Rauschen) und stammt aus keiner Aufnahme. Ebenfalls prozedural: Summen und Knistern der
Neonschilder sowie das Rotor-Wummern des Hubschraubers (gepulstes, gefiltertes Rauschen).

Die Funksprüche sind **keine Aufnahmen eines Sprechers**, sondern mit `tools/assets/prepare_radio.py` künstlich erzeugt
(Sprachsynthese „Piper“ mit den Stimmen „Thorsten-Voice“) und durch einen Funkfilter geschickt; je Spruch wird aus
mehreren Versuchen der verständlichste genommen (geprüft mit Spracherkennung). Dasselbe Skript kürzt die Musik und
macht aus dem Menüstück eine nahtlose Schleife. Das Syntheseprogramm selbst wird nicht mit ausgeliefert.
