import type { Bi } from '../lang';
import type { TerrainDef } from './terrain';
import type { Vec3 } from '../math';

/** Oberflächenmaterialien: bestimmen Textur (Client), Schrittgeräusch, Einschlagseffekt und Durchschlag. */
export type MaterialId =
  | 'sandstone'
  | 'sandstone_dark'
  | 'plaster'
  | 'plaster_white'
  | 'concrete'
  | 'concrete_dark'
  | 'asphalt'
  | 'tile'
  | 'brick'
  | 'wood'
  | 'crate'
  | 'metal'
  | 'metal_dark'
  | 'metal_grate'
  | 'container_red'
  | 'container_blue'
  | 'container_green'
  | 'container_yellow'
  | 'snow'
  | 'ice'
  | 'glass'
  | 'dirt'
  | 'sand'
  | 'rubber'
  | 'pavement'
  | 'basalt' // bemooster Fels (Terrarium)
  | 'forest' // Waldboden (Terrarium)
  | 'larch' // Lärchenschalung (Terrarium)
  | 'terrazzo' // heller Terrazzoboden (Innenräume im Terrarium)
  | 'oak' // Eichenfurnier (Lamellen, Decken, Möbel)
  | 'neon_pink'
  | 'neon_cyan'
  | 'neon_amber'
  | 'hazard'
  | 'deck' // lackiertes Riffelblech (Bohrinsel)
  | 'clip';

export type SurfaceClass = 'stone' | 'metal' | 'wood' | 'snow' | 'glass' | 'dirt' | 'tile';

export interface MaterialInfo {
  surface: SurfaceClass;
  /** Wie stark Kugeln abgebremst werden (Schadensverlust pro Meter Material, 0..1). */
  penetrationLoss: number;
  /** Unsichtbare Kollision (nur für Grenzen über Augenhöhe genutzt, nie als „unsichtbare Wand“ im Spielfeld). */
  invisible?: boolean;
}

export const MATERIALS: Record<MaterialId, MaterialInfo> = {
  sandstone: { surface: 'stone', penetrationLoss: 0.85 },
  sandstone_dark: { surface: 'stone', penetrationLoss: 0.85 },
  plaster: { surface: 'stone', penetrationLoss: 0.55 },
  plaster_white: { surface: 'stone', penetrationLoss: 0.55 },
  concrete: { surface: 'stone', penetrationLoss: 0.95 },
  concrete_dark: { surface: 'stone', penetrationLoss: 0.95 },
  asphalt: { surface: 'stone', penetrationLoss: 1 },
  tile: { surface: 'tile', penetrationLoss: 0.9 },
  brick: { surface: 'stone', penetrationLoss: 0.9 },
  wood: { surface: 'wood', penetrationLoss: 0.35 },
  crate: { surface: 'wood', penetrationLoss: 0.4 },
  metal: { surface: 'metal', penetrationLoss: 0.75 },
  metal_dark: { surface: 'metal', penetrationLoss: 0.75 },
  metal_grate: { surface: 'metal', penetrationLoss: 0.2 },
  container_red: { surface: 'metal', penetrationLoss: 0.6 },
  container_blue: { surface: 'metal', penetrationLoss: 0.6 },
  container_green: { surface: 'metal', penetrationLoss: 0.6 },
  container_yellow: { surface: 'metal', penetrationLoss: 0.6 },
  snow: { surface: 'snow', penetrationLoss: 0.5 },
  ice: { surface: 'glass', penetrationLoss: 0.6 },
  glass: { surface: 'glass', penetrationLoss: 0.1 },
  dirt: { surface: 'dirt', penetrationLoss: 1 },
  sand: { surface: 'dirt', penetrationLoss: 1 },
  rubber: { surface: 'dirt', penetrationLoss: 0.5 },
  pavement: { surface: 'stone', penetrationLoss: 1 },
  basalt: { surface: 'stone', penetrationLoss: 1 },
  forest: { surface: 'dirt', penetrationLoss: 1 },
  larch: { surface: 'wood', penetrationLoss: 0.35 },
  terrazzo: { surface: 'stone', penetrationLoss: 1 },
  oak: { surface: 'wood', penetrationLoss: 0.35 },
  neon_pink: { surface: 'glass', penetrationLoss: 0.3 },
  neon_cyan: { surface: 'glass', penetrationLoss: 0.3 },
  neon_amber: { surface: 'glass', penetrationLoss: 0.3 },
  hazard: { surface: 'metal', penetrationLoss: 0.7 },
  deck: { surface: 'metal', penetrationLoss: 0.75 },
  clip: { surface: 'stone', penetrationLoss: 1, invisible: true },
};

/** Darstellungsvariante eines Brushes (Kollision bleibt immer die AABB). */
export type BrushStyle = 'plain' | 'container' | 'crate' | 'barrel_stack' | 'window' | 'pillar' | 'trim' | 'stairs' | 'proxy' | 'kiosk';
// 'proxy': Kollisionskörper eines Deko-Objekts – wird vom Deko-Renderer in identischen Maßen dargestellt.

export interface Brush {
  min: Vec3;
  max: Vec3;
  mat: MaterialId;
  style?: BrushStyle;
  /** Farbton-Multiplikator (Hex), z. B. für Variationen. */
  tint?: number;
  /** Wenn gesetzt, ist der Brush nur sichtbar und kollidiert nicht (z. B. Dachüberstände über Kopfhöhe). */
  noCollide?: boolean;
  /** Blockiert keine Kugeln (Gitter, Zäune). */
  shootThrough?: boolean;
  /** Name für dynamische Objekte (Türen, Tore). */
  id?: string;
  /** Teil eines Ereignisses der Fluchtroute (`zePart` in sim/zeEvents.ts): verschwindet, sobald es eintritt */
  part?: string;
}

/** Rampe: quaderförmige Grundfläche, Oberkante steigt entlang `axis` in Richtung `dir`. */
export interface Ramp {
  min: Vec3;
  max: Vec3;
  axis: 'x' | 'z';
  dir: 1 | -1;
  mat: MaterialId;
}

export interface Zone {
  min: Vec3;
  max: Vec3;
}

/** Kennung einer Scheibe in der Kollisionswelt */
export const paneId = (i: number) => `pane${i}`;

export interface SpawnPoint {
  pos: Vec3;
  yaw: number;
}

export type DecorKind =
  | 'lamp'
  | 'neon_sign'
  | 'awning'
  | 'cable'
  | 'pipe'
  | 'crane'
  | 'palm'
  | 'pine'
  | 'sakura'
  | 'acacia'
  | 'birch'
  | 'jacaranda' // großer blühender Schattenbaum, size.y = Höhe
  | 'islandtree' // knorriger Küstenbaum, size.y = Höhe
  | 'ac_unit'
  | 'antenna'
  | 'light_strip'
  | 'banner'
  | 'site_marker'
  | 'radar'
  | 'vehicle'
  | 'snowbank'
  | 'rock'
  | 'grass'
  | 'puddle'
  | 'lantern'
  | 'vent'
  | 'target_stand'
  | 'dumpster'
  | 'track'
  | 'marking'
  | 'water'
  | 'fire'
  | 'dome'
  | 'floodlight'
  | 'turbine'
  | 'flag'
  | 'rug'
  // hängen über Kopfhöhe bzw. liegen flach auf dem Boden (ohne Kollision)
  | 'mlantern' // Messinglaterne mit farbigem Glas; pos = Unterkante, size.y = Kettenlänge
  | 'garland'
  | 'clothline'
  | 'mosaic'
  | 'cafefront'
  | 'festoon' // Glühlampen an einem Seil, pos → to
  | 'meltchannel' // Gießrinne im Boden, pos → to
  | 'trackboard' // Gleisbild im Stellwerk (Wand)
  | 'situation' // Lagekarte (Wand)
  | 'helipad' // Landekreis auf dem Boden, size.x = Radius
  | 'stationsign' // Bahnhofsschild an der Decke, pos = Mitte
  | 'metromap' // Liniennetz (Wand)
  | 'evacboard' // Evakuierungsplan mit Zetteln (Wand)
  | 'bridgesign' // Brückenname am Querträger
  | 'depboard' // Abfahrtstafel, hängend
  | 'stationclock' // Bahnhofsuhr, hängend
  | 'meshfence' // Maschendrahtzaun, pos → to, size.y = Höhe (Kollision: MapBuilder.meshFence)
  | 'tramline' // Gleis im Pflaster und Fahrdraht, pos → to
  | 'glassdome' // Glaskuppel: pos = Mitte auf Höhe des Rings, size.x = Radius am Ring, size.y = Höhe
  | 'basalt' // Säule aus Basalt, pos = Mitte unten, size = Kollisionsquader (Kollision setzt die Map)
  | 'glassvault' // Glastonne über einem Gewächshaus, Achse x: pos = Mitte auf Traufhöhe, size = Länge × Stich × Spannweite
  | 'palmbed' // hoher Pflanztrog mit Palmen, pos = Mitte unten, size = Kollisionsquader
  | 'boulder' // Sandsteinblock mit Kakteen, pos = Mitte unten, size = Kollisionsquader
  | 'cactusbed' // Kakteen und Agaven auf einem Beet, pos = Mitte oben, size.x × size.z
  | 'trunk' // umgestürzter Urwaldstamm entlang x, pos = Mitte unten, size = Kollisionsquader
  | 'waterfall' // Wasservorhang, pos = Oberkante Mitte, size.x = Breite, size.y = Fallhöhe
  | 'pond' // flaches Wasser zum Durchwaten, pos → to
  | 'greenwall' // bepflanzte Wand, pos = Mitte unten, size.x × size.y
  | 'fernbed' // Unterholz auf einer Pflanzinsel, pos = Mitte oben, size.x × size.z
  | 'vines' // Ranken von einer Kante herab, pos = Mitte oben, size.x × size.y
  | 'monorail' // Fahrweg der Magnetbahn auf Stützen über den Dächern, pos → to (Höhe = Oberkante)
  | 'growlight' // Pflanzenleuchten unter der Hallendecke, size.x × size.z
  | 'seeddoor' // runde Tresortür des Samenarchivs (Wand)
  | 'glowcaps' // Leuchtpilze an der Felswand, Rückseite an der Wand
  | 'slatwall' // Wandverkleidung aus Eichenlamellen, pos = Mitte unten an der Wand, size.x × size.y
  | 'mosswall' // Moosbild mit Eichenrahmen (Wand), pos = Mitte unten, size.x × size.y
  | 'wallart' // Tafel, Bild oder Bildschirm (Wand), pos = Mitte, size.x × size.y, text = Feld im Schilder-Atlas (`lit:` leuchtet)
  | 'wallshelf' // Wandbord mit Gläsern und Töpfen, pos = Mitte der Unterkante, size.x = Breite
  | 'pendant' // Hängeleuchte mit Blechschirm, pos = Unterkante, size.y = Kabellänge
  | 'ringlamp' // Leuchtring an Seilen, pos = Mitte, size.x = Halbmesser, size.y = Seillänge
  | CoverPropKind
  | InteriorKind
  | StreetPropKind;

/** Einrichtung in Innenräumen (prozedural gezeichnet). Maße Breite (an der Wand) × Höhe × Tiefe = Kollisionsbox. */
/** Große Deko-Modelle, die als Deckung dienen (Kollision: COVER_PARTS in maps/coverProps.ts, folgt der Silhouette). */
export type CoverPropKind =
  | 'car_sedan'
  | 'van'
  | 'covered_car'
  | 'ambulance'
  | 'snowmobile'
  | 'railtank'
  | 'wagon'
  | 'coach'
  | 'tent'
  | 'tank'
  | 'tankpair'
  | 'generator'
  | 'boxtruck'
  | 'forklift'
  | 'palletjack'
  | 'pallet_load'
  | 'pallets'
  | 'tyres'
  | 'trashbags'
  // Einrichtung (Möbel, Marktstand)
  | 'table_round'
  | 'stool'
  | 'bench'
  | 'daybed'
  | 'cabinet'
  | 'pot'
  | 'basket'
  | 'winebarrel'
  | 'desk'
  | 'armchair'
  | 'sofa'
  | 'toolchest'
  | 'milcrate'
  | 'coffeetable'
  | 'stall'
  | 'arcade'
  | 'vending'
  // Unverwechselbare Orte: fertige Modelle
  | 'torii'
  | 'marketgate'
  | 'toro'
  | 'shrine'
  | 'komainu'
  | 'maneki'
  | 'claw'
  | 'turnstile'
  | 'scooter'
  | 'tuktuk'
  | 'barcounter'
  | 'backbar'
  | 'fountain'
  | 'fuelpump'
  | 'ruins'
  | 'pharaoh'
  | 'jars'
  | 'foodcart'
  | 'cafeset'
  | 'chalkboard'
  | 'hookah'
  | 'fisher'
  | 'press'
  | 'lathe'
  | 'anchor'
  | 'cranehook'
  | 'bunk'
  | 'mammoth'
  | 'submarine'
  | 'oldgen'
  | 'microscope'
  | 'sideboard'
  | 'roundtable'
  | 'loungechair'
  | ZombieModelKind
  | PlaceKind;

/** Zombie-Karten: fertige Modelle … */
export type ZombieModelKind = 'tram' | 'metrocar' | 'carousel' | 'steamloco' | 'watertower' | 'wreck' | 'wreckwing';
/** … und prozedural gezeichnete Orte (placesZombie.ts); Kollision beider in maps/coverZombie.ts */
export type ZombiePlaceKind =
  | 'ferris'
  | 'fairgate'
  | 'fairbooth' // text: 'shoot' | 'candy' | 'lots'
  | 'ticketbooth'
  | 'decon'
  | 'cinema'
  | 'clinic'
  | 'trampole'
  | 'truss'
  // Last Train
  | 'canopy'
  | 'stationfront'
  | 'signalbridge'
  // Whiteout
  | 'genset'
  | 'iceblock'
  | 'snowcat'
  | 'polemarker'
  | 'switchgear';

/** Unverwechselbare Orte, prozedural gezeichnet (apps/web/src/game/render/places.ts), Vorderseite +Z */
export type PlaceKind =
  | 'gasroof'
  | 'pricesign'
  | 'dyeworks'
  | 'kiln'
  | 'citygate'
  | 'parasol'
  | 'metrohall'
  | 'yatai'
  | 'ramenbar'
  | 'shop_laundry'
  | 'shop_flowers'
  | 'shop_records'
  | 'shop_pharmacy'
  | 'shop_fuel'
  // Ironworks
  | 'furnace'
  | 'ladle'
  | 'foundrycrane'
  | 'freighter'
  | 'shunter'
  | 'bufferstop'
  | 'workgate'
  | 'gatebooth'
  | 'containerbar'
  | 'leverframe'
  | 'controldesk'
  // Frostline
  | 'growrack'
  | 'growbed'
  | 'icecores'
  | 'labbench'
  | 'derrick'
  | 'igloo'
  | 'snowman'
  | 'snowfort'
  | 'signpost'
  | 'bunkerdoor'
  | 'polarbar'
  | 'radarconsole'
  | GardenPlaceKind
  | ZombiePlaceKind;

/** Terrarium: Orte der Forschungskuppel (placesGarden.ts); Kollision in maps/coverGarden.ts */
export type GardenPlaceKind =
  | 'algaetower' // Röhrenreaktor mit leuchtenden Algen
  | 'algaerow' // Reihe schlanker Glasröhren auf einem Sockel
  | 'hydrorack' // Pflanzregal, mannshoch, von beiden Seiten bestückt
  | 'hydrobed' // Pflanzrinnen auf Hüfthöhe
  | 'harvester' // Erntearm auf einer Schiene
  | 'planterbig' // runder Pflanzkübel mit Sitzrand
  | 'seedshelf' // Samenarchiv: Schubladenwand
  | 'infodesk' // Empfangstresen der Kuppel
  | 'monotrain' // Magnetbahn am Bahnsteig
  | 'jungletree' // Urwaldbaum mit Brettwurzeln
  | 'loungesofa' // Polstersofa
  | 'slatbench' // Bank aus Eichenlatten auf Stahlfüßen
  | 'cafebar' // Theke des Cafés mit Hockern (Gäste stehen auf der Seite +Z)
  | 'cafeback' // Rückwand hinter der Theke
  | 'workdesk' // Schreibtisch mit Bildschirm
  | 'officechair'
  | 'labcabinet' // Laborschrank mit Glastüren
  | 'vitrine' // Schaukasten
  | 'saguaro' // Säulenkaktus im Wüstenhaus
  | 'planttub'; // Pflanzkübel für Raumecken

export type InteriorKind = 'shelf' | 'locker' | 'workbench';
export const INTERIOR_PROPS: Record<InteriorKind, readonly [number, number, number]> = {
  shelf: [1.8, 2.0, 0.5],
  locker: [0.9, 1.9, 0.5],
  workbench: [1.6, 0.95, 0.7],
};

/** Straßenmobiliar (Modelle von Poly Haven). Maße x × y × z in Metern = Modellmaße = Kollisionsbox. */
export type StreetPropKind = 'hydrant' | 'trashcan' | 'utility_box' | 'planter' | 'barrier';
export const STREET_PROPS: Record<StreetPropKind, readonly [number, number, number]> = {
  hydrant: [0.28, 0.8, 0.32],
  trashcan: [0.65, 0.91, 0.55],
  utility_box: [0.52, 1.12, 0.43],
  planter: [0.91, 0.43, 0.41],
  barrier: [1.55, 0.83, 0.64],
};

export interface Decor {
  kind: DecorKind;
  pos: Vec3;
  yaw?: number;
  size?: Vec3;
  color?: number;
  text?: string;
  /** Endpunkt für Kabel/Rohre. */
  to?: Vec3;
  /** Gehört zu einem Ereignis der Fluchtroute (Name wie `Brush.part`): eigene Darstellung in render/zeEvents.ts */
  ev?: string;
}

export interface LightDef {
  pos: Vec3;
  color: number;
  intensity: number;
  distance: number;
  /** Nur auf Ultra/Balanced als echte Punktlichtquelle, sonst nur Emissive-Glow. */
  important?: boolean;
}

export type ThemeId = 'desert' | 'industrial' | 'neon' | 'arctic' | 'training' | 'outbreak' | 'ruins' | 'garden' | 'harbor' | 'ocean';

export interface BombsiteDef {
  name: 'A' | 'B';
  zone: Zone;
}

export interface TrainingTarget {
  id: string;
  pos: Vec3;
  yaw: number;
  /** Bewegte Ziele pendeln zwischen pos und pos+move. */
  move?: Vec3;
  speed?: number;
  /** Abstand zur Schusslinie für die Anzeige. */
  label?: string;
}

/** Zombie-Escape-Missionsablauf: eine Kette von Abschnitten mit Türen/Schaltern/Timern. */
export interface ZeStage {
  id: string;
  label: string;
  /** Wenn ein Mensch die Zone erreicht, beginnt der Abschnitt (Checkpoint). */
  trigger: Zone;
  /** Aktion beim Auslösen. */
  action:
    | { kind: 'hold'; seconds: number; opens: string[] }
    | { kind: 'switch'; switchPos: Vec3; opens: string[]; delay: number }
    | { kind: 'evac'; seconds: number; zone: Zone };
  /** Nach dem Abschnitt gesperrte Türen (verhindert Rückweg der Zombies). */
  closes?: string[];
  /** Respawnpunkte für Zombies, sobald dieser Abschnitt aktiv ist. */
  zombieSpawns?: SpawnPoint[];
  /** Hinweis beim ersten Erreichen im Match, z. B. auf ein Tor, das sich schließen lässt */
  tip?: string;
  /** Schleuse: diese Tür schließt `after` Sekunden nach Beginn des Abschnitts (wer zurückbleibt, ist ausgesperrt). */
  seal?: { door: string; after: number };
}

export type ZeEventKind = 'fair' | 'collapse' | 'heli' | 'runaway' | 'drop' | 'whistle' | 'thaw' | 'squall';

/** Auslöser: ein Überlebender betritt eine Zone, oder ein Abschnitt beginnt, sein Schalter wird gezogen, er ist geschafft */
export type ZeTrigger = { zone: Zone } | { stage: string; at: 'start' | 'switch' | 'done' };

/**
 * Ereignis auf der Fluchtroute, je Runde höchstens einmal. Der Server löst es aus (sim/zeEvents.ts) und überträgt nur
 * Nummer und Tick der Ankündigung; Bild und Ton leitet jeder Client daraus ab (render/zeEvents.ts).
 */
export interface ZeEvent {
  id: string;
  kind: ZeEventKind;
  /** Einer genügt */
  on: ZeTrigger[];
  /** Sekunden vom Auslöser bis zur Ankündigung */
  wait?: number;
  /** Sekunden von der Ankündigung bis zur Wirkung (Vorwarnung in Bild und Ton) */
  lead: number;
  text?: string;
  /** Ort für Ton, Erschütterung und Druckwelle */
  at: Vec3;
  /** Körper (Halbmaße `half`), der gleichmäßig beschleunigt von `from` nach `to` kommt; er überfährt alles auf dem Weg. `start`: Sekunden nach der Ankündigung */
  path?: { from: Vec3; to: Vec3; start: number; half: Vec3 };
  /** Radius der Druckwelle bei der Wirkung */
  blast?: number;
  /** Ab der Wirkung tödlich (Abgrund) */
  deadly?: Zone;
  /** Zusätzliche Zombies bei der Wirkung */
  burst?: SpawnPoint[];
  /** Dauer nach der Wirkung (Sturmböe) */
  seconds?: number;
}

export interface DynamicBrush extends Brush {
  id: string;
  /** Öffnungsrichtung/-weg für die Animation (Tor fährt hoch/zur Seite). */
  openOffset: Vec3;
  startOpen?: boolean;
  /** Das Tor wird beim Öffnen gesprengt statt hochzufahren (nur Optik) */
  bursts?: boolean;
}

/** Schalter an der Wand: Ort (Mitte des Kastens) und Blickrichtung wie bei Deko (0 = +z) */
export interface SwitchDef {
  pos: Vec3;
  yaw: number;
}

/**
 * Schaltbarer Abschluss einer Öffnung (sim/controls.ts). Zu Rundenbeginn offen; jeder Spieler kann ihn an einem der
 * Schalter schließen und öffnen.
 *  - 'slide' (Standard): Schott, zwei Flügel fahren aus den Laibungen zusammen
 *  - 'roll': Rolltor von oben; ein Druck während der Fahrt hält es an, halb offen kann man darunter durch
 *  - 'veil': Vorhang aus zwei Bahnen, nimmt nur die Sicht; Spieler, Kugeln und Granaten gehen hindurch
 * Mit `hp` (Zombie-Maps) schlagen Infizierte und Horde das geschlossene Tor nach und nach ein.
 */
export interface GateDef {
  id: string;
  name: string;
  kind?: 'slide' | 'roll' | 'veil';
  /** Schleuse: Kennung der anderen Tür. Ist die Schleuse einmal in Betrieb, ist immer genau eine der beiden zu */
  lock?: string;
  /** Richtung der Öffnung (Breite von a0 bis a1), Lage quer dazu und Dicke */
  axis: 'x' | 'z';
  a0: number;
  a1: number;
  c: number;
  t: number;
  y0: number;
  y1: number;
  /** Lebenspunkte; ohne Angabe ist das Tor unzerstörbar */
  hp?: number;
  /** Einschlagbar: Seite, auf die es sich beult und fällt (Vorzeichen quer zur Öffnung) */
  push?: 1 | -1;
  switches: SwitchDef[];
}

/** Bewässerung: ein Schalter lässt aus den Düsen für kurze Zeit dichten Nebel steigen (sichtdicht wie Rauch) */
export interface MistDef {
  id: string;
  name: string;
  nozzles: Vec3[];
  switches: SwitchDef[];
}

/** Lichtschalter eines Bereichs: aus = fast dunkel, nur Notbeleuchtung */
export interface DarkDef {
  id: string;
  name: string;
  zone: Zone;
  switches: SwitchDef[];
  /** Notleuchten, die weiter brennen: Mitte der Leuchte und Drehung der Wandfläche */
  lamps: SwitchDef[];
}

export interface MapFloor {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y: number;
  roof?: number;
  /** Wohnraum: glatte Decke ohne Träger und Lüftungskanal */
  smooth?: boolean;
  /** Ausgebauter Innenraum: eigene Decke, Sockel und Wandverkleidung (apps/web/src/game/render/gardenRooms.ts) */
  room?: RoomStyle;
}
/** Labor und Technik · Empfang · Café · Ausstellung */
export type RoomStyle = 'lab' | 'foyer' | 'cafe' | 'expo';

/** Was eine Station auf der Basis öffnet (apps/web/src/ui/hub) */
export type HubPanelId = 'ranked' | 'unranked' | 'zombie' | 'shift' | 'training' | 'tutorial' | 'nades' | 'weapons' | 'cases' | 'outfit' | 'leaderboard' | 'profile' | 'stats' | 'replays' | 'friends' | 'info';

/** Ort auf der Basis, an dem man etwas öffnet: hingehen und E drücken, bei Toren (`gate`) genügt Durchgehen */
export interface HubStation {
  id: string;
  panel: HubPanelId;
  name: string;
  /** Was dort geschieht (Zeile unter dem Namen) */
  hint: string;
  /** Mitte am Boden und Blickrichtung der Vorderseite (0 = +z) */
  pos: Vec3;
  yaw: number;
  /** Halbe Breite und Tiefe des Bereichs, in dem E wirkt */
  reach: [number, number];
  color: number;
  gate?: boolean;
  /** Vorausgewählte Karte */
  map?: string;
  /** Ziel der Schnellreise (Karte der Basis) */
  arrive: SpawnPoint;
}

/** Bauteile der Basis, die nur der Client zeichnet (render/hub…); die Kollision setzt die Map selbst */
export type HubPieceKind =
  | 'rail' // Glasgeländer, size.x = Länge entlang der lokalen x-Achse
  | 'halo' // schwebender Lichtring über dem Becken
  | 'arena'
  | 'gate' // Torrahmen mit Energiefeld, text = Station
  | 'terminal'
  | 'quarantine'
  | 'range'
  | 'rigGate' // Bohrturm-Rahmen um das Tor zur Bohrinsel
  | 'fame'
  | 'arsenal'
  | 'bar'
  | 'ferry'
  | 'bench'
  | 'bed' // Pflanzbeet, size = Maße
  | 'path' // Lichtlinie im Boden, pos → to
  | 'pontoon'
  | 'sunbed'
  | 'parasol'
  | 'board' // Leuchttafel, text = Inhalt
  | 'post' // Wegweiser
  | 'planks' // Holzdeck auf Pfählen, size = Maße
  // LOWTIDE (maps/lowtide.ts)
  | 'rope' // Seilgeländer, size.x = Länge entlang der lokalen x-Achse
  | 'arch' // Bogen aus Treibholz mit dem Namen der Insel, size = lichte Breite und Höhe
  | 'waymark' // Wegweiser aus Brettern, text = „Name@x,z|…“
  | 'lantern' // Laterne am Pfahl, size.y = Höhe
  | 'firepit'
  | 'log' // Baumstamm als Sitz, size.x = Länge
  | 'uke'
  | 'hut' // Funkstation 88,8, size = Maße
  | 'lattice' // Gittermast mit Drehlicht, size.y = Höhe
  | 'telescope'
  | 'hammock' // zwischen zwei Pfosten, size.x = Abstand
  | 'dinghy' // Ruderboot auf dem Sand
  | 'rock' // Fels, text = Modell, size.x = Maßstab
  | 'buoy'
  // LUNA PIER (maps/lunaPier.ts)
  | 'pier' // Bohlenplatz auf hohen Pfählen, size = Maße
  | 'pierrail' // Eisengeländer, size.x = Länge entlang der lokalen x-Achse
  | 'pierlamp'
  | 'lightline' // Lichterkette, pos → to
  | 'lunagate'
  | 'wheel' // Böcke und Einstieg des Riesenrads; was sich dreht, zeichnet lunaScene.ts
  | 'wheelhouse'
  | 'dancefloor'
  | 'bassboat'
  | 'speakers'
  | 'truss'
  | 'fishstand'
  | 'photobooth'
  | 'pierbench'
  | 'anglers'
  | 'mast';
export interface HubPiece {
  kind: HubPieceKind;
  pos: Vec3;
  yaw: number;
  size?: Vec3;
  to?: Vec3;
  color?: number;
  text?: string;
}

/** Begehbare Basis statt eines Menüs */
export interface HubFolk {
  who: string;
  pos: Vec3;
  yaw: number;
}

/** Ort zum Verweilen: Schnellreise und Name auf der Karte, ohne Bildschirm dahinter */
export interface HubSpot {
  id: string;
  name: string;
  hint: Bi;
  arrive: SpawnPoint;
}

export interface HubDef {
  /** Höhe des Meeresspiegels; wer tiefer als `sea - 1.1` steht, wird an Land gesetzt */
  sea: number;
  /** Uferlinien x0, z0, x1, z1 (Klang des Meeres) */
  shore: [number, number, number, number][];
  stations: HubStation[];
  spots: HubSpot[];
  pieces: HubPiece[];
  /** Die Leute von SIGNAL BAY (cast.ts) und ihre festen Plätze; yaw = Blickrichtung wie bei Spielern */
  folk: HubFolk[];
  /** Sprungstrecke: Start, Zwischenziele und Ziel der Reihe nach */
  course: { name: string; gates: Zone[] };
}

/** CURFEW auf einer vorhandenen Karte (Pläne: sim/curfew.ts) */
export interface CurfewDef {
  /** Einstiege der vier Trupps */
  entries: { name: string; at: SpawnPoint[] }[];
  /** Behälter: Mitte am Boden, Front in Richtung `yaw` (0 = +z) */
  boxes: { kind: 0 | 1 | 2; pos: Vec3; yaw: number }[];
  /** Stellen, an denen ein Abwurf landen kann, und Rohrpost an Wänden (Mitte der Wandseite, Front in Richtung `yaw`) */
  drops: Vec3[];
  tubes: { pos: Vec3; yaw: number }[];
  /** Zug auf einem Gleis entlang der x-Achse: kommt aus dem Portal, hält, fährt dorthin zurück */
  train: {
    /** Mitte des Zuges beim Start (hinter dem Portal) und am Bahnsteig */
    from: number;
    stop: number;
    z: number;
    /** halbe Breite, Länge, Höhe des Körpers; Fußboden innen */
    half: number;
    length: number;
    height: number;
    floor: number;
    /** Seite des Bahnsteigs (+1 = +z) */
    side: 1 | -1;
    /** Türen und Plätze relativ zur Mitte (x bzw. x, z) */
    doors: number[];
    seats: [number, number][];
    /** Wand, aus der das Gleis kommt (x) */
    portal: number;
  };
}

/** Bauteile der Bohrinsel, die nur der Client zeichnet (render/rig…); die Kollision setzt die Map in denselben Maßen */
export type RigPieceKind =
  | 'rail' // Geländer aus Rohr, size.x = Länge entlang der lokalen x-Achse
  | 'stair' // Gitterroststufen, size = Breite × Höhe × Lauf; steigt in Richtung −z
  | 'legs' // Tragsäule bis ins Meer, size.x = Durchmesser
  | 'underdeck' // Träger unter einer Platte, size = Maße
  | 'derrick'
  | 'drawworks'
  | 'doghouse'
  | 'substructure'
  | 'quarters'
  | 'helideck'
  | 'mudhall'
  | 'mudtank'
  | 'pump'
  | 'workshop'
  | 'crane'
  | 'flare'
  | 'piperack'
  | 'lifeboat'
  | 'riser'
  | 'winch'
  | 'manifold'
  | 'locker' // Vorratsschrank, text = 'ammo' | 'med'
  | 'task' // Stelle für einen Einsatz, text = Art
  | 'mess' // Einrichtung der Kantine
  | 'control' // Leitstand
  | 'bunks'
  | 'lampmast' // Flutlicht, size.y = Höhe
  | 'beacon'
  | 'hose'
  | 'post';
export interface RigPiece {
  kind: RigPieceKind;
  pos: Vec3;
  yaw: number;
  size?: Vec3;
  to?: Vec3;
  color?: number;
  text?: string;
}
/** Stelle an der Bordkante: innen am Boden, `yaw` zeigt an Deck, `drop` = so tief liegt darunter offenes Meer (Deckhöhe − Fuß) */
export interface ClimbPoint {
  pos: Vec3;
  yaw: number;
  /** 0 Kellerdeck, 1 Hauptdeck */
  deck: 0 | 1;
}
/** LAST SHIFT auf der Bohrinsel (Regeln: sim/shift.ts, sim/modes/ShiftMode.ts) */
export interface RigDef {
  /** Meeresspiegel zu Beginn */
  sea: number;
  climbs: ClimbPoint[];
  /** Treppenschächte: Hier kommt die Horde herauf, sobald das Kellerdeck unter Wasser steht */
  wells: SpawnPoint[];
  lockers: { kind: 'ammo' | 'med'; pos: Vec3; yaw: number }[];
  /** Einsätze während einer Welle */
  tasks: { name: string; done: string; pos: Vec3; yaw: number }[];
  /** Mitte des Hubschrauberdecks und Halbmesser der Fläche, auf der man abgeholt wird */
  pad: { pos: Vec3; r: number };
  /** Stellen an der Bordkante, an denen ein Fangarm auftaucht: Fuß im Wasser außerhalb, `yaw` zur Insel */
  arms: SpawnPoint[];
  /** Haltepunkte der Bots */
  stands: Vec3[];
  pieces: RigPiece[];
}

export interface MapDef {
  id: string;
  name: string;
  subtitle: string;
  mode: 'bomb' | 'zombie' | 'training' | 'hub' | 'shift';
  hub?: HubDef;
  rig?: RigDef;
  theme: ThemeId;
  /** Schneesturm: dichter Nebel und vom Wind getriebener Schnee (nur Optik) */
  storm?: boolean;
  /** Eigene Fassaden-Bauweise statt der des Themes, z. B. Blechmodule einer Polarstation (nur Optik) */
  look?: 'station';
  bounds: Zone;
  /** Natürliches Gelände neben der gebauten Fläche (terrain.ts); liegt auch außerhalb von `bounds` */
  terrain?: TerrainDef;
  brushes: Brush[];
  ramps: Ramp[];
  dynamics: DynamicBrush[];
  /** Körper, die erst durch ein Ereignis der Fluchtroute entstehen (`part` gesetzt), z. B. der gelandete Helikopter */
  late?: Brush[];
  /** Zerbrechliche Glasscheiben (sim/glass.ts). Eigene Liste, damit Wandschmuck, Schatten und Licht sie nicht als Wand behandeln */
  panes?: Zone[];
  decor: Decor[];
  lights: LightDef[];
  /** Spawns: team 1 (Angreifer / Menschen), team 2 (Verteidiger / Zombies). */
  spawns: { 1: SpawnPoint[]; 2: SpawnPoint[] };
  bombsites: BombsiteDef[];
  /** Schaltbare Tore, Bewässerung und Lichter (sim/controls.ts) */
  gates?: GateDef[];
  mists?: MistDef[];
  darks?: DarkDef[];
  /** Um diesen Punkt suchen sich Verteidiger-Bots ihre Ecken (`sim/holdPosts.ts`): Platzmitte (0) bis Anlaufpunkt 16 m davor (1; darüber noch weiter vorn), je Map gemessen. Standard 0,5 */
  botHold?: number;
  /**
   * Angriffswege über bestimmte Zwischenpunkte (obere Ebenen), die die Wegsuche von allein selten wählt, weil der Weg
   * am Boden kürzer ist. Je Eintrag: Index des Bombenplatzes und die Punkte in Laufrichtung.
   */
  attackVia?: { site: number; via: Vec3[] }[];
  buyzones: { 1: Zone[]; 2: Zone[] };
  /** Grobe Bereichsnamen für Callouts (Minimap/HUD). */
  callouts: { name: string; zone: Zone }[];
  /** Laufflächen (Boden in Höhe y, optional überdacht) für die Minimap; spätere Einträge liegen über früheren */
  floors: MapFloor[];
  targets?: TrainingTarget[];
  /**
   * `horde`: Größe der Horde relativ zum Standard (Ausgleich zwischen den Maps, gemessen mit test/zebalance).
   * Als Paar: Wert für kleine und für große Gruppen, dazwischen gleitend (`hordeFactor`).
   */
  curfew?: CurfewDef;
  ze?: { stages: ZeStage[]; npcSpawns: SpawnPoint[]; horde?: number | [small: number, large: number]; events?: ZeEvent[] };
}
