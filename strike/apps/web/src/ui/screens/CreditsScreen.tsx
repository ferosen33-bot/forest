import { PIECES, type PieceId } from '../../game/audio/musicManifest.gen';
import { PROGRAMS } from '../../game/audio/music';
import { useState } from 'react';
import { desktop } from '../../desktop';
import { Panel } from '../common';
import type { Nav } from '../App';

/** Waffenmodelle unter CC BY 4.0 – Namensnennung ist Pflicht (siehe CREDITS.md im Repository). */
const WEAPONS: [game: string, title: string, author: string, url: string][] = [
  ['Kestrel P9', 'fps pistol Animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/fps-pistol-animated-a8cdd6c2e936484aaf67e1786c8320d9'],
  ['Merlin M3', 'animated pistol', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/animated-pistol-bd896167e7ca44f19597d3afe6a8d83f'],
  ['Vector .45', 'heavy pistol animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/heavy-pistol-animated-b7c78c533ced40cd986c44594b778ed6'],
  ['Harrier .44', 'pistol animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/pistol-animated-cbe1e14b09094a09b8b59deca84e2922'],
  ['Wasp SMG', 'fps smg9 animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/fps-smg9-animated-e77e2cd81dc048b998fd4652da644eb0'],
  ['Mako MP', 'fps animated smg', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/fps-animated-smg-ea3dad7478624495a5a46f40127b0579'],
  ['Hornet 50', 'smg animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/smg-animated-d5309f6b1e364ff7a7dd2e266756e722'],
  ['Breacher 12', 'shotgun animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/shotgun-animated-c3d3cf425869463a84d650c15e3af0d2'],
  ['Tempest Auto-12', 'shotgun animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/shotgun-animated-226237e0f49c4f69a9fc5a78df6a236c'],
  ['Bastion LMG', 'lmg animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/lmg-animated-c02dc6663f344008a502148e751c9974'],
  ['Ravager AR', 'fps AK animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/fps-ak-animated-b0b1bae40337449189483f6187cf7af7'],
  ['Sentinel M7', 'fps animated carbine', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/fps-animated-carbine-62977bb4c53047a185b9f3a0cdf56b87'],
  ['Falcon Carbine', 'heavyrifle Animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/heavyrifle-animated-0f0f27acdcb94ba5bd94a04a927ae850'],
  ['Longbow .338', 'sniper animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/sniper-animated-eae1ba5b43ae4bc89b0647fb5d8a2d27'],
  ['Swift Scout', 'sniper animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/sniper-animated-b48999a250b2433da59f705c371a49b2'],
  ['Kampfmesser', 'knife Animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/knife-animated-f3140db917cc43389c14b5b2536c1dc8'],
  ['Splittergranate', 'M67 Fragmentation Grenade', 'FJH', 'https://sketchfab.com/3d-models/m67-fragmentation-grenade-26eda181849f4d188f69105302fd7b65'],
  ['Blendgranate', 'M84 Stun Grenade "Flashbang"', 'vanillatography', 'https://sketchfab.com/3d-models/m84-stun-grenade-flashbang-3dbda8fe68ff4efdbf59f7d414c5619c'],
  ['Rauchgranate', 'M18 Smoke Grenade', 'vanillatography', 'https://sketchfab.com/3d-models/m18-smoke-grenade-46343925ad0e47cf927e66da7953c372'],
  ['Brandgranate', 'Incendiary Grenade', 'R.Linden', 'https://sketchfab.com/3d-models/incendiary-grenade-74a5e9a18c1947118d1895dca900afb5'],
];

/** Figuren unter CC BY 4.0 */
const FIGURES: [game: string, title: string, author: string, url: string][] = [
  ['DEAD AIR (Figur 1)', 'S.W.A.T. Operator- 4k Followers Special Remaster (mit CC-BY-Teilen von bobeer, VassKacsoHunor, Simon Coenen, Bzovius, Albin, Shedmon)', 'Mateusz Woliński', 'https://sketchfab.com/3d-models/swat-operator-4k-followers-special-remaster-f6923917c8014578b1c1cb2b4c249268'],
  ['KRAWALL (Figur 1), DEAD AIR (Figur 4: Kopf)', 'Polish soldier', 'buh', 'https://sketchfab.com/3d-models/polish-soldier-fb96a663fc4a4246a57ca85de3228c00'],
  ['DEAD AIR (Figur 3)', 'Modern Soldier', 'Blue Spirit', 'https://sketchfab.com/3d-models/modern-soldier-358b4fb07f0146cb9b9063342db5897a'],
  ['DEAD AIR (Figur 4: Rüstung)', 'demo set of tactical light armor', 'DEYMAR', 'https://sketchfab.com/3d-models/demo-set-of-tactical-light-armor-5999a2d0e5c14de5b74fa139329d36f3'],
  ['DEAD AIR (Figur 4: Helm)', 'Spetsnaz Ballistic Helmet // Concept', 'KPrenders', 'https://sketchfab.com/3d-models/spetsnaz-ballistic-helmet-concept-469cb9a13815463ea03fd93eb90f6c4f'],
  ['KRAWALL (Figur 3)', 'Sand soldier (outdated)', 'buh', 'https://sketchfab.com/3d-models/sand-soldier-outdated-98e1431914c1408f958d9c694352cc92'],
  ['KRAWALL (Figur 4: Anzug)', 'Game Ready low poly character tactical', 'DanlyVostok', 'https://sketchfab.com/3d-models/game-ready-low-poly-character-tactical-342501b0c84843a3a418319c31ea26fa'],
  ['KRAWALL (Figur 4: Farben)', 'Jumpsuit Low Poly Game Ready (Striker14)', 'DanlyVostok', 'https://sketchfab.com/3d-models/jumpsuit-low-poly-game-ready-striker14-da288adbddf949aa85962968732f0999'],
  ['Überlebende (Figur 1: Kleidung, Handschuhe von Figur 2 bis 4), DEAD AIR (Figur 2, Handschuhe von Figur 3 und 4)', 'Soldier Full Tactical Gear (LowPolyGameReady)', 'DanlyVostok', 'https://sketchfab.com/3d-models/soldier-full-tactical-gear-850593a8c7114c188395ba1849a66eb9'],
  ['Überlebende (Figur 1: Kappe), KRAWALL (Figur 2, Handschuhe von Figur 4)', 'Military tactical suit (LowPolyGameReady)', 'DanlyVostok', 'https://sketchfab.com/3d-models/military-tactical-suit-lowpolygameready-ef698ce36b1545a78ce592dd3db4c7ed'],
  ['Überlebende (Figur 2: Feuerwehrmann)', 'Firefighter (free download)', 'Jakob Scheidt', 'https://sketchfab.com/3d-models/firefighter-free-download-042691a0afb8497798bc50174f633e68'],
  ['Überlebende (Figur 3: Polarforscher)', 'Arctic Explorer Male Character', 'chloerobyn', 'https://sketchfab.com/3d-models/arctic-explorer-male-character-edea9d0701044ba3965dfb8cbdd20141'],
  ['Überlebende (Figur 4: Jägerin)', 'Winter Girl (free download)', 'jakobscheidt', 'https://sketchfab.com/3d-models/winter-girl-free-download-f9fc06b8d4044a50a09e75ec3736ac5e'],
  ['Zombie im Schutzanzug', 'Zombie Hazmat', 'LxNazarov', 'https://sketchfab.com/3d-models/zombie-hazmat-49b3b4307f6a4d2386fdb02354158d04'],
  ['Zombie (Mann)', 'Zombie (Male 1)', 'LokitoBlu', 'https://sketchfab.com/3d-models/zombie-male-1-f40dda49b8b94f2faedf58679f676763'],
  ['Zombie (Frau)', 'Zombie (Female 1)', 'LokitoBlu', 'https://sketchfab.com/3d-models/zombie-female-1-ce037bf3c08e40eea92df46e4ec32b16'],
  ['Mutterzombie', 'Zombie Mutant', 'L. (A2555)', 'https://sketchfab.com/3d-models/zombie-mutant-795f6432ebcb4c39a2aa5039752be92a'],
];

/** Arme der Ego-Ansicht unter CC BY 4.0 */
const ARMS: [game: string, title: string, author: string, url: string][] = [
  ['Arme, Handschuhe und Ärmel (Ego-Ansicht)', 'knife Animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/knife-animated-f3140db917cc43389c14b5b2536c1dc8'],
  ['Bloße Hände der Überlebenden (Ego-Ansicht)', 'heavy pistol animated', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/heavy-pistol-animated-b7c78c533ced40cd986c44594b778ed6'],
  ['Wurfbewegung (Ego-Ansicht)', 'Arms throwing', 'DJMaesen (bumstrum)', 'https://sketchfab.com/3d-models/arms-throwing-1f9a5c717aae4d0f9b77232b7da4b875'],
  ['Zombie-Arme (Ego-Ansicht)', 'ZOMBIE HAND', 'Colin.Greenall', 'https://sketchfab.com/3d-models/zombie-hand-66ca5bfb6aeb421a8cbccd6db0ae1458'],
];

/** Map-Props unter CC BY 4.0 */
const WHERE: Partial<Record<PieceId, string>> = { neon: 'Titelbild', simulacra: 'Einmarsch der Teams', victorlux: 'Match gewonnen', undertow: 'Match verloren', juggernaut: 'Bosskampf (Last Shift)' };
const MUSIC = (Object.keys(PIECES) as PieceId[]).map((id): [string, string, string, string] => [
  WHERE[id] ?? (PROGRAMS.day.includes(id) ? 'Inselradio am Tag' : PROGRAMS.night.includes(id) ? 'Inselradio in der Nacht' : 'Musikbox der Harbor Bar'),
  PIECES[id].title,
  PIECES[id].artist,
  PIECES[id].url,
]);
const PROPS: [game: string, title: string, author: string, url: string][] = [
  ['Holzkiste', 'Crate_Low_new', 'zubairafzaltanoli', 'https://sketchfab.com/3d-models/crate-low-new-21b3bf90e25d4f07af3bea232fbc239e'],
  ['Kiste mit Metallkanten', 'Old Crate', 'Mr NISHKE', 'https://sketchfab.com/3d-models/old-crate-22d789c645db4f0b908b66e31240638e'],
  ['Helle Holzkiste', '木箱Wooden box', 'luwenjun1016', 'https://sketchfab.com/3d-models/wooden-box-a995a9edbbeb4adeb697417c0f330c5f'],
  ['Metallspind', 'Metal Cabinet (Low Poly)', 'Berk Gedik', 'https://sketchfab.com/3d-models/metal-cabinet-low-poly-1053729ad9d24d71a578622251f76deb'],
  ['Müllcontainer', 'Dumpster', 'jmarcos28', 'https://sketchfab.com/3d-models/dumpster-f80a2a0af6924562be10be7354b7a72f'],
  ['Geparkte Limousine', 'Abandoned Generic Sedan 2 - Game Ready', 'Rashad Ibrahimli', 'https://sketchfab.com/3d-models/abandoned-generic-sedan-2-game-ready-db2df46c49f9441286c84c66208ef7ac'],
  ['Geparkter Transporter', 'Graffiti Van Template', 'Renafox', 'https://sketchfab.com/3d-models/graffiti-van-template-4173eae412ce49d68edaa543dd92b0c2'],
  ['Dattelpalmen', 'Date Palm', 'evolveduk', 'https://sketchfab.com/3d-models/date-palm-11acf710e6c149daa8d6fb8cdc5d087f'],
  ['Lastwagen', "LCT 3000 '95 - Low poly model", 'Daniel Zhabotinsky', 'https://sketchfab.com/3d-models/lct-3000-95-low-poly-model-663a0953c038434a918cb85725c88ffa'],
  ['Gabelstapler', 'Forklift Truck', 'louis-muir', 'https://sketchfab.com/3d-models/forklift-truck-060f3f8bc7de4e6ca2f348d414702e9d'],
  ['Hubwagen', 'pallet truck', 'Kwon_Hyuk', 'https://sketchfab.com/3d-models/pallet-truck-0419ee072fa4427aaadc2afbcae2894d'],
  ['Paletten', 'Game Ready Asset - Wood Pallet', 'poala', 'https://sketchfab.com/3d-models/game-ready-asset-wood-pallet-c3fd982e932b4ac6951c58200d08f913'],
  ['Kirschbäume', 'Sakura Tree 01 - Low Poly Model', 'Jogoss (thejogoss9)', 'https://sketchfab.com/3d-models/sakura-tree-01-low-poly-model-147ae7d0d332456a99ec6195e9b0cd4f'],
  ['Akazien', 'Acacia tree', 'evolveduk', 'https://sketchfab.com/3d-models/acacia-tree-bb14c2bb679b4d0bb1c578a27e2ddabf'],
  ['Birken', 'Birch tree', 'evolveduk', 'https://sketchfab.com/3d-models/birch-tree-aa842dffd9654d33b8b91170ce83c172'],
  ['Verschneite Tannen', 'Snow Pine Tree and Bush Pack LOWPOLY', 'sixonetwo', 'https://sketchfab.com/3d-models/snow-pine-tree-and-bush-pack-lowpoly-7afc4ca23dd84adea90dc0ba8506c500'],
  ['Rettungshubschrauber (ZE Outbreak, Frostline)', 'Rescue Helicopter free low poly model', 'blueskinrulez', 'https://sketchfab.com/models/0c4d0167c739469a992b5dab8fde510f'],
  ['Kesselwagen (ZE Last Train)', 'Graffiti Railway Tank', 'Yaroslav Dubovikov', 'https://sketchfab.com/models/dda4e35b3d0444ce837f6db3819bd2a0'],
  ['Güterwagen (ZE Last Train)', 'Freight train car', 'Вячеслав', 'https://sketchfab.com/models/ca2084ce43a64a809be5ba0a0ec6cfa8'],
  ['Personenwagen (ZE Last Train, ZE Outbreak)', 'Passenger Car(Rail)', 'Lyskilde', 'https://sketchfab.com/models/1ec9ef29c1604487a2f498df7e744c88'],
  ['Sanitätswagen (Zombie-Maps)', 'M725 Military Ambulance', 'Renafox', 'https://sketchfab.com/models/fbeafdb305114e4eb331d1b69d5fe094'],
  ['Sanitätszelt (ZE Outbreak)', 'Tent_Military', 'Mehdi Shahsavan', 'https://sketchfab.com/models/e06d68ead08a4c44bfd5f826ecca4987'],
  ['Öltank (ZE Whiteout)', 'Rusted Tank storage', 'Mkc', 'https://sketchfab.com/models/57be2eaf4d6b4d2980bcee4ccb35f780'],
  ['Chemietanks (ZE Last Train, ZE Whiteout)', 'Chemical tank', 'Mkc', 'https://sketchfab.com/models/63c001e74ff5402fbcf1338479c9c0c5'],
  ['Schneemobil (ZE Whiteout)', 'Ski Patrol Snowmobile MEDPOLY', 'sixonetwo', 'https://sketchfab.com/models/96eca5d1835441f39eae83cb67f80529'],
  ['Torii am Schrein (Neon)', 'Japanese Torii gate Game Asset', 'Bazylonator', 'https://sketchfab.com/3d-models/japanese-torii-gate-game-asset-e12d2fa1b2b94928b8b87cb7787e2462'],
  ['Tor zum Nachtmarkt (Neon)', 'Cyberpunk Torii Gate', 'Julio Cesar (juliolxn)', 'https://sketchfab.com/3d-models/cyberpunk-torii-gate-e566e56d4bf0450eba2e20d6a2a9fd3b'],
  ['Steinlaternen (Neon)', 'Japanese Stone Lantern', 'Sahir Virmani', 'https://sketchfab.com/3d-models/japanese-stone-lantern-e0417d1e05984727a50f9ab1451d162d'],
  ['Schrein (Neon)', 'Asian Small Shrine ( Wukong Inspired )', 'ReeTesh_7338', 'https://sketchfab.com/3d-models/asian-small-shrine-wukong-inspired-8a0983b785fc482f934d3e0191e10f6c'],
  ['Wächterhunde (Neon)', 'Shinto Guard Dog (Komainu)', 'mechaghost', 'https://sketchfab.com/3d-models/shinto-guard-dog-komainu-99c77426329d4e2c89027d14767cf76e'],
  ['Winkekatze (Neon)', 'Lucky cat maneki neko', 'Rice & Soy Sauce', 'https://sketchfab.com/3d-models/lucky-cat-maneki-neko-50b5d360717c442c971b3db0576606c4'],
  ['Greifautomaten (Neon)', 'Claw Machine', 'Victoria Reinhold', 'https://sketchfab.com/3d-models/claw-machine-1bb221027d914639907eb6ea7f1551af'],
  ['Metro-Drehsperren (Neon)', 'Metro Station Environment', 'Vitalii Sushko (Zhick)', 'https://sketchfab.com/3d-models/metro-station-environment-0973dbf7a3ac42a59b41d4aa8a73fdae'],
  ['Motorroller (Neon)', 'Old Scooter', 'Nadia Ribitis', 'https://sketchfab.com/3d-models/old-scooter-5e9b5072b2224ba982366490ad5f31d9'],
  ['Rikscha (Neon, Dustfront)', 'Autorikshaw - Indian Tuk Tuk', 'bhagathartworks', 'https://sketchfab.com/3d-models/autorikshaw-indian-tuk-tuk-5775d012693741008acff9dad410e92d'],
  ['Tresen der Dachbar (Neon)', 'Pub counter', 'chris_models', 'https://sketchfab.com/3d-models/pub-counter-e3fe5390541649a0bb4dee299e3b07e7'],
  ['Barregal (Neon)', 'Wooden Back Bar Cabinet - 4096px²', 'Mark Peters', 'https://sketchfab.com/3d-models/wooden-back-bar-cabinet-4096px2-a1961b9e5a7043fb9a70b855e947e27f'],
  ['Zapfsäulen (Dustfront)', 'Vintage Gas Station', 'Nick Samarin', 'https://sketchfab.com/3d-models/vintage-gas-station-10812390a8ca490881c2ea0d2249de57'],
  ['Tempelruine (Dustfront)', 'Egyptian Ruins', 'local.yany', 'https://sketchfab.com/3d-models/egyptian-ruins-19337b2afcc94f689203b2c9bf6c9f85'],
  ['Pharaonenstatue (Dustfront)', 'MET Pharaoh', 'alban', 'https://sketchfab.com/3d-models/met-pharaoh-6f4f80696eea45fb88062d1a0130a89d'],
  ['Vorratskrüge (Dustfront)', 'Assorted Old Pots', 'Kigha', 'https://sketchfab.com/3d-models/assorted-old-pots-7795c6a5fa144bfcb1c33041c71eab00'],
  ['Wasserpfeife (Dustfront)', 'Hookah', 'Irina.Tuchna', 'https://sketchfab.com/3d-models/hookah-e14b842465864eada037488b7e4281f2'],
  ['Garwagen (Dustfront)', 'Street Food Vendor Challenge - Kokorec', 'Berk Gedik', 'https://sketchfab.com/3d-models/street-food-vendor-challenge-kokorec-141db37d07fc4ccba84ab5f38a8181b5'],
  ['Fischkutter (Ironworks)', 'Fisher boat', 'Batuhan13', 'https://sketchfab.com/3d-models/fisher-boat-385b039e95754dca8d8c045ed0c515cf'],
  ['Hydraulische Presse (Ironworks)', 'hydraulicpressStation', 'Bharath', 'https://sketchfab.com/3d-models/hydraulicpressstation-60fa8fdc21844122abe535b0d21a4a95'],
  ['Drehbank (Ironworks)', 'Desk Lathe', 'Sergey Shavin', 'https://sketchfab.com/3d-models/desk-lathe-7b7ef0cdefdf4a0d9e483a026af98fd2'],
  ['Schiffsanker (Ironworks)', 'Hall anchor', 'day9', 'https://sketchfab.com/3d-models/hall-anchor-2d365a25c01d47c099860274d149cd85'],
  ['Kranhaken (Ironworks)', 'Crane Hook', 'Robert Voy', 'https://sketchfab.com/3d-models/crane-hook-c23de791ddab490e86c0a27cc2ef79a9'],
  ['Etagenbetten (Frostline)', 'Bunk Bed', 'neverfollow81', 'https://sketchfab.com/3d-models/bunk-bed-3ddab7a93381496eba3c36677e777912'],
  ['Tauchboot (Frostline)', 'Atlantic Explorer Submarine(glb)', 'JosephWPugsley', 'https://sketchfab.com/3d-models/atlantic-explorer-submarineglb-f1645a6ec3b54e81aed7b2c105cdd6e2'],
  ['Alter Generator (Frostline)', 'Old diesel generator', 'Оrрндп ЯТG', 'https://sketchfab.com/3d-models/old-diesel-generator-aac2770d7c524c50a237d105111e4e5f'],
  ['Mikroskope (Frostline, Terrarium)', 'FMB_Microscope_01', 'FreeMeshBase', 'https://sketchfab.com/3d-models/fmb-microscope-01-b9645ae0f9f64dc6bd0ab19d8ad24085'],
  ['Straßenbahn (Outbreak)', '[Free] Soviet tram x-series', 'Net Med (net_3d)', 'https://sketchfab.com/3d-models/dd4aeab12b4b4c3891156d7662b79cc2'],
  ['U-Bahn-Wagen (Outbreak)', 'Subway Car', 'Dreadler', 'https://sketchfab.com/3d-models/fbcfe59ea734400a9b98b796d7135da1'],
  ['Karussell (Outbreak)', 'Merry Go Round', 'w4dek', 'https://sketchfab.com/3d-models/f8ec714902244654be4bd05c032e7ceb'],
  ['Dampflok (Last Train)', 'BR52 Steam Locomotive Animation', 'Ryan.Qin', 'https://sketchfab.com/3d-models/852f498c26ee457d933f7fbeeb50c8ab'],
  ['Wasserturm (Last Train)', 'Old Water Tower Environment', 'mapleaber', 'https://sketchfab.com/3d-models/3791b41608f842a3ab766b1763ebc3bd'],
  ['Flugzeugwrack (Whiteout, Modell verändert)', 'Ilyushin Il-14N', '42manako', 'https://sketchfab.com/3d-models/8fae02999b384793b368e240161b4e99'],
  ['Urwaldbäume (Terrarium)', 'Tree GN', 'TechArtBGN', 'https://sketchfab.com/3d-models/tree-gn-40da979cb23f492583ec89c4196cff4e'],
  ['Palmen, Bananenstauden, Monstera und Farne (Terrarium)', 'Tropical Plants Pack M02P', 'MozzarellaARC', 'https://sketchfab.com/3d-models/tropical-plants-pack-m02p-2f093afb792742438f0f7ba7eaab90f0'],
  ['Efeu (Terrarium)', 'Ivy', 'Daniel Gryningstjerna', 'https://sketchfab.com/3d-models/ivy-d8991bd2a8c84e96b15a721a833bd4c3'],
  ['Taro (Terrarium)', 'Taro', 'The_Structure_World', 'https://sketchfab.com/3d-models/taro-3c9390ddb8c04387afa22241ada26a7b'],
  ['Elefantenohr (Terrarium)', 'Elephant Ear Plant', 'BANDANNA', 'https://sketchfab.com/3d-models/elephant-ear-plant-9cd6cf1553844d4999530f8916991cef'],
  ['Bromelien (Terrarium)', 'BROMELIADS PLANTS', 'wasis007', 'https://sketchfab.com/3d-models/bromeliads-plants-0930b42ec567469b8cdeaa93d37c9f06'],
  ['Salat (Terrarium)', 'Lettuce', 'SirWyrm', 'https://sketchfab.com/3d-models/lettuce-1dfd949d61ae4d378d7c65571746f693'],
];

/** Geräusche unter CC BY 3.0 (Freesound, bezogen aus dem Datensatz FSD50K) */
const SOUNDS: [game: string, title: string, author: string, url: string][] = [
  ['Verschluss, Magazin und Ladehebel der Gewehre', 'Airsoft GBB-r M4', 'IlDucci', 'https://freesound.org/s/198952/'],
  ['Hülsen auf hartem Boden', 'Shell_9mm_luger_03.wav (+9)', 'CGEffex', 'https://freesound.org/s/159008/'],
  ['Querschläger', 'Ricochet metal2.wav (+2)', 'CGEffex', 'https://freesound.org/s/96630/'],
  ['Schritte auf Fliesen und Erde', 'Footstep_Tile.wav (+1)', 'FallujahQc', 'https://freesound.org/s/403167/'],
  ['Einschlag in Glas', 'Breaking Glass 14.mp3 (+1)', 'FunWithSound', 'https://freesound.org/s/390706/'],
  ['Einschlag in Glas, zerspringende Flasche', 'Glass Smash 12 (+1)', 'MysteryPancake', 'https://freesound.org/s/434437/'],
  ['Einschlag in Erde und Schnee', 'Guns & Explosions Album - Bullet Impact 21.wav', 'OGsoundFX', 'https://freesound.org/s/423106/'],
  ['Einschlag in Stein, Trümmer, Brandgranate', 'Chipping Large Ice Block 2.wav (+2)', 'kev_durr', 'https://freesound.org/s/426204/'],
  ['Einschlag in Holz', 'Snapping, Wooden Fence, D.wav (+2)', 'InspectorJ', 'https://freesound.org/s/352178/'],
  ['Einschlag in Holz (Knacken)', 'Breaking Stick 2', 'theshaggyfreak', 'https://freesound.org/s/278875/'],
  ['Explosionen', 'M224 Mortar Firing Close 03', 'Nanashi', 'https://freesound.org/s/426161/'],
  ['Explosionen (Druckwelle)', 'explosion_high_to_low_2.wav (+1)', 'eardeer', 'https://freesound.org/s/402005/'],
  ['Brandgranate', 'Designed Fire - Impacts - Complex', 'GregorQuendel', 'https://freesound.org/s/421881/'],
  ['Rauchgranate, Feuer löschen, Bewässerungsnebel (Terrarium)', 'Hissing.m4a', 'TheScarlettWitch89', 'https://freesound.org/s/415287/'],
  ['Treffer am Körper', 'Impacts_Splatter_Pineapple_001.wav', 'duckduckpony', 'https://freesound.org/s/204026/'],
  ['Messertreffer, Zombie-Hieb', 'Flesh Bite.wav', 'jgriffie919', 'https://freesound.org/s/400174/'],
  ['Kopfschuss', '23) Sword impact', 'GET_Accel', 'https://freesound.org/s/427257/'],
  ['Kopfschuss (Knirschen)', 'Bone Break 1b', 'XRTdumper', 'https://freesound.org/s/362967/'],
  ['Vorbeifliegende Geschosse, Zombie-Hieb', 'Swinging staff whoosh (strong) 01.wav (+1)', 'Nightflame', 'https://freesound.org/s/422506/'],
  ['Leerklicken, Entschärfen', 'Gear Clink', 'nebyoolae', 'https://freesound.org/s/318067/'],
  ['Zombie-Knurren', 'BEARGrowl_02.wav (+2)', 'tberger2168', 'https://freesound.org/s/416860/'],
  ['Schwerer Zombie', 'SRSFX_LargeBeast_LongGrunts.wav', 'StephenSaldanha', 'https://freesound.org/s/186673/'],
  ['Zombie-Knurren (hoch)', 'Creature2.mp3', 't000lish', 'https://freesound.org/s/126731/'],
  ['Zombie stirbt', 'Dying Breath', 'qubodup', 'https://freesound.org/s/169747/'],
  ['Schott fährt (Terrarium), Kistendeckel', 'Estlack_liftB_4.aif', 'estlacksensory', 'https://freesound.org/s/118718/'],
  ['Rolltor (Ironworks)', 'Opening Garage Doors.wav', 'earthsounds', 'https://freesound.org/s/101480/'],
  ['Schott schlägt zu (Terrarium), Kiste setzt auf', 'big-gate-close.wav', 'newagesoup', 'https://freesound.org/s/339369/'],
  ['Bewässerung (Terrarium)', 'porto_morning_lawn_sprinklers_09.wav', 'mhusinsky', 'https://freesound.org/s/75972/'],
  ['Insekten im Regenwald (Terrarium)', 'Insecte-amb nuit(st).aif', 'roubignolle', 'https://freesound.org/s/34647/'],
  ['Regenwald (Terrarium)', 'friofrioamazonas.mp3', 'reinsamba', 'https://freesound.org/s/13738/'],
  ['Peitschenvogel (Terrarium)', 'Eastern Whipbird - Psophodes Olivaceus.wav', 'digifishmusic', 'https://freesound.org/s/38573/'],
  ['Stirnvögel und Papageien (Terrarium)', 'saz_green_oropendola.wav (+1)', 'soundbytez', 'https://freesound.org/s/100039/'],
];

const SKY: typeof WEAPONS = [
  ['Milchstraße', 'Deep Star Maps 2020', 'NASA/Goddard Space Flight Center Scientific Visualization Studio, Ernie Wright; Gaia DR2: Gaia team/ESA', 'https://science.nasa.gov/svs/deep-star-maps-2020/'],
  ['Mond', 'CGI Moon Kit', 'NASA/Goddard Space Flight Center Scientific Visualization Studio, Ernie Wright; Lunar Reconnaissance Orbiter', 'https://science.nasa.gov/svs/cgi-moon-kit/'],
  ['Sterne', 'Bright Star Catalogue, 5. Ausgabe', 'Dorrit Hoffleit, Wayne H. Warren Jr. (Yale University Observatory)', 'http://tdc-www.harvard.edu/catalogs/bsc5.html'],
];

const MOTIONS: typeof WEAPONS = [
  ['Laufen, Seitschritt, Stand, Hüpfer, Zombie-Gänge (CC BY 4.0)', '100STYLE Dataset', 'Ian Mason, Sebastian Starke, Taku Komura', 'https://zenodo.org/record/8127870'],
  ['Laufsprung, Zombie-Schläge (CC BY 3.0)', 'Open Motion Project', 'ACCAD / The Ohio State University', 'https://accad.osu.edu/research/motion-lab/mocap-system-and-data'],
];

function CreditTable({ rows }: { rows: typeof WEAPONS }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Im Spiel</th>
          <th>Original</th>
          <th>Autor</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([game, title, author, url]) => (
          <tr key={game}>
            <td>{game}</td>
            <td>
              <a href={url} target="_blank" rel="noopener noreferrer">
                „{title}“
              </a>
            </td>
            <td>{author}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Lizenztexte der gebündelten Bibliotheken; die Datei entsteht beim Bauen (vite.config.ts) und wird erst beim Aufklappen geladen */
function LibraryLicenses() {
  const [text, setText] = useState('');
  const load = () => {
    if (text) return;
    fetch(`${import.meta.env.BASE_URL}assets/bibliotheken.txt`)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then(setText)
      .catch(() => setText('Die Datei assets/bibliotheken.txt ließ sich nicht laden.'));
  };
  return (
    <details onToggle={load} data-testid="lib-licenses">
      <summary>Alle Lizenztexte</summary>
      <pre style={{ whiteSpace: 'pre-wrap', maxHeight: 360, overflow: 'auto' }}>{text || 'Wird geladen …'}</pre>
    </details>
  );
}

export function CreditsScreen({ nav }: { nav: Nav }) {
  return (
    <Panel title="Credits & Lizenzen" wide onBack={() => nav.go('menu')}>
      <div className="credits" data-testid="credits">
        <h3>Waffenmodelle und ihre Bewegungen – CC BY 4.0</h3>
        <p className="hint">
          Lizenz: <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">Creative Commons Attribution 4.0</a>. Geändert:
          ausgerichtet, skaliert, Texturen verkleinert, teils eingefärbt, einzelne Anbauteile weggelassen; Bewegungen neu geschnitten und auf ein gemeinsames
          Armskelett übertragen. Die Waffennamen im Spiel sind fiktiv; die Autoren stehen in keiner Verbindung zu diesem Projekt.
        </p>
        <CreditTable rows={WEAPONS} />
        <h3>Spielfiguren – CC BY 4.0</h3>
        <p className="hint">
          Lizenz: <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">Creative Commons Attribution 4.0</a>. Geändert:
          auf ein gemeinsames Skelett umgerechnet, vereinfacht, Texturen zusammengefasst und umgefärbt, Aufschriften und Hoheitszeichen entfernt, eigene
          Team-Abzeichen ergänzt, Teile neu kombiniert. Die Autoren stehen in keiner Verbindung zu diesem Projekt.
        </p>
        <CreditTable rows={FIGURES} />
        <h3>Bewegungsaufnahmen – CC BY 4.0 und CC BY 3.0</h3>
        <p className="hint">
          Lizenzen: <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">Creative Commons Attribution 4.0</a> und{' '}
          <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener noreferrer">3.0 Unported</a>. „Open Motion Project by ACCAD/The Ohio
          State University is licensed under a Creative Commons Attribution 3.0 Unported License.“ Geändert: geschnitten, auf das Skelett der Figuren umgerechnet,
          zu nahtlosen Zyklen gemittelt.
        </p>
        <CreditTable rows={MOTIONS} />
        <h3>Ego-Arme – CC BY 4.0</h3>
        <p className="hint">
          Lizenz: <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">Creative Commons Attribution 4.0</a>. Geändert:
          Texturen verkleinert und je Team umgefärbt, Wurfbewegung auf das gemeinsame Skelett übertragen; Zombie-Arme mit neuem Skelett, gespiegelt.
        </p>
        <CreditTable rows={ARMS} />
        <h3>Map-Props – CC BY 4.0</h3>
        <p className="hint">Geändert: skaliert, neu ausgerichtet, Texturen verkleinert; beim Hubschrauber Rotor abgetrennt, Materialien umgestellt.</p>
        <CreditTable rows={PROPS} />
        <h3>Geräusche – CC BY 3.0</h3>
        <p className="hint">
          Lizenz: <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noopener noreferrer">Creative Commons Attribution 3.0</a>. Aufnahmen
          von freesound.org aus dem Datensatz FSD50K (Fonseca, Favory, Pons, Font, Serra; CC BY 4.0). (+n) = n weitere Aufnahmen derselben Person, einzeln in
          CREDITS.md. Geändert: geschnitten, gefiltert, Tonhöhe und Lautheit angepasst, mit anderen Aufnahmen gemischt.
        </p>
        <CreditTable rows={SOUNDS} />
        <h3>Musik – CC BY 4.0 und CC0</h3>
        <p className="hint">
          Stücke von Scott Buckley: „released under CC-BY 4.0. www.scottbuckley.com.au“, Lizenz:{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">Creative Commons Attribution 4.0</a>. HoliznaCC0, Shaloza und
          Loyalty Freak Music haben ihre Musik der Allgemeinheit geschenkt (CC0 1.0). Geändert: gekürzt, ein- und ausgeblendet, Lautheit angeglichen.
        </p>
        <CreditTable rows={MUSIC} />
        <h3>Nachthimmel der Insel – NASA und Yale</h3>
        <p className="hint">Geändert: verkleinert, Helligkeit angepasst, Mond auf seine Vorderseite umgerechnet. Die NASA steht in keiner Verbindung zu diesem Projekt.</p>
        <CreditTable rows={SKY} />
        <h3>Schriften – SIL Open Font License 1.1</h3>
        <ul>
          <li>„Chakra Petch“ – The Chakra Petch Project Authors (Cadson Demak), eingebunden über das npm-Paket @fontsource/chakra-petch</li>
          <li>„Inter“ – The Inter Project Authors (Rasmus Andersson), eingebunden über das npm-Paket @fontsource/inter</li>
          <li>„Londrina Solid“ – The Londrina Solid Authors (Marcelo Magalhães), eingebunden über das npm-Paket @fontsource/londrina-solid</li>
          <li>„Covered By Your Grace“ – Kimberly Geswein, eingebunden über das npm-Paket @fontsource/covered-by-your-grace</li>
        </ul>
        <p className="hint">
          Lizenz: <a href="https://openfontlicense.org" target="_blank" rel="noopener noreferrer">SIL Open Font License 1.1</a>. Unverändert, nur der lateinische Zeichensatz.
        </p>
        <h3>Programmbibliotheken</h3>
        <p className="hint">
          three.js, React, Colyseus, postprocessing, N8AO, fflate und weitere freie Bibliotheken (MIT, ISC, Zlib, Schriften OFL).
        </p>
        {import.meta.env.PROD && <LibraryLicenses />}
        {desktop && <p className="hint">Windows-Programm: Electron und steamworks.js (MIT), Chromium, Steamworks SDK (Valve). Die Lizenztexte liegen im Programmordner.</p>}
        <h3>CC0 (Public Domain)</h3>
        <ul>
          <li>Skelett und Animationen der Figuren: Quaternius – „Universal Base Characters“, „Universal Animation Library“ 1 und 2</li>
          <li>Texturen und HDRI-Himmel: Poly Haven (polyhaven.com)</li>
          <li>Fässer und Klimagerät: Poly Haven – Serhii Khromov („Barrel 03“), Jorge Camacho („Barrel_01“), Monsta3D („Exterior Aircon Unit“)</li>
          <li>
            Straßenmobiliar: Poly Haven – Amal Kumar („Concrete Road Barrier“), Gonçalo Felício („Fire Hydrant“), GurJas Studios
            („Metal Trash Can“), James Ray Cock („Planter Box 01“, „Utility Box 01“)
          </li>
          <li>
            Möbel: Poly Haven – Ulan Cabanilla („Round Wooden Table 02“, „Metal Office Desk“), Fran Calvente („Wooden Table 02“), Kirill Sannikov („Painted
            Wooden Sofa“, „Painted Wooden Cabinet“, „Sofa 02“), Aron Łyczek („Vintage Day Bed“), Amal Kumar („Planter Pot Clay“), Kuutti Siitonen („Wicker
            Basket 02“), James Ray Cock („Wine Barrel 01“), Vibrant Nordic („Modern Arm Chair 01“), John Hutcheson und Yann Kervran („Metal Tool Chest“), Jack
            Mavar („Old Military Crate“), Amin („Modern Coffee Table 01“)
          </li>
          <li>
            Regale und Werkbänke: Poly Haven – Luca B („Worn Metal Rack“), Gabriel Radić („Wooden Table 03“), Rahul Chaudhary („Cardboard Box 01“), Galo
            Benivegna („Industrial Plastic Container“), Mateusz Sadek („Metal Toolbox“), Yann Kervran und Antanas Kep („Bench Vice 01“)
          </li>
          <li>
            LOWTIDE: Poly Haven – Rico Cilliers, Rob Tuytel, Jenelle van Heerden, Dario Barresi, Greg Zaal, James Ray Cock (Felsen, Bäume, Gras, Farn, Blumen,
            Treibholz, Handlampen), Sebastian Platen („Stone Fire Pit“), Joseph Burgan („Ukulele 01“), Kuutti Siitonen („Lateral Sea Marker“), Mateusz
            Sadek („Vintage Radio Transceiver“), Charlotte Baglioni und Dimitrios Savva (Sand, Erde, Holz, Wellblech)
          </li>
          <li>
            Geräusche: „The Free Firearm Sound Library“ (Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanney) sowie Nachlade- und Schrittgeräusche
            von Joaken/SpringySpringo, BMacZero, zer0_sol, StarNinjas, Fantozzi, Corsica_S, Thimras; Umgebungsatmo (Wind, Verkehr,
            Stadt, Vögel, Möwen, Sirenen, Drones, Lüfter, Motoren, Dampf) von Kresiek The Furry, isaiah658, TinyWorlds, IgnasD, Bashar3A, aquinn, Rango Mango,
            Ogrebane, YCbCr, bart, Feuer von StarNinjas (alle OpenGameArt)
          </li>
          <li>
            Einschläge, Schritte, Explosionen, Ausrüstung, Menüklicks (freesound.org aus FSD50K): Anthousai, Bini_trns, coolguy244e, derjuli, eardeer, Ephisus, giddster, GiocoSound, hintringer, ihitokage, KieranKeegan, kyles, ldezem, lensflare8642, meggiepie, monte32, morganpurkis, newagesoup, nicktermer, Ownederd, qubodup, s-cheremisinov, SpeedY, sturmankin, Timmeh515, waxsocks, XiiiSamples
          </li>
          <li>Klang der Tore, Vorhänge und Schalter (freesound.org aus FSD50K): bokal, CarloVan19, hintringer, metrostock99, totalcult</li>
          <li>Klang von Terrarium (freesound.org aus FSD50K): Adam_N, AGC66, celadon_noise, iut_Paris8, mas123456, Maxyspb, mickyman5000, simgo, Yoyodaman234</li>
          <li>Musik am Rundenende: „Dark Sci-Fi Audio Pack“ – SRG774 (OpenGameArt), gekürzt</li>
          <li>
            Funksprüche: künstlich erzeugte Stimme (Sprachsynthese Piper mit den Stimmen „Thorsten-Voice“ von Thorsten Müller), mit Funkfilter bearbeitet –
            keine echten Aufnahmen
          </li>
        </ul>
        <p className="hint">Alles Übrige (Map-Geometrie, übrige Deko, Ausrüstung der Figuren, Effekte, UI) wird im Spiel prozedural erzeugt. Vollständige Liste: CREDITS.md im Quellcode.</p>
      </div>
    </Panel>
  );
}
