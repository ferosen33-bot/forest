// Begehbare Läden, Bars, Banken, Büros, Wohnhäuser und Motelzimmer.
// Jede Gebäudetür der Karte (siehe Doors.ts) führt in einen Raum, der beim Betreten aus einem
// Baukasten entsteht: Hülle, Einrichtung nach Raumart und Bauweise, dazu Menschen – Personal hinter
// der Theke, Gäste auf Stühlen und Hockern, Kundschaft, die zwischen Regalen umhergeht, Bewohner.
// Wie alle Innenräume liegt der Raum weit außerhalb der Stadt (INTERIOR_ORIGIN).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Character, type Ground } from '../entities/Character';
import type { Outfit, RigPose } from '../entities/CharacterModel';
import { civilianOutfit } from '../game/Factions';
import { photoPbrRepeat } from './Assets';
import { CollisionWorld } from './Collision';
import { Crowd, type Npc } from './Crowd';
import { hashStr, type BuildingDoor, type RoomStyle, type RoomType } from './Doors';
import { INTERIOR_ORIGIN, type InteriorPoint } from './Interior';
import { propObject } from './Props';
import { labelTexture, linoTexture } from './PublicInterior';
import { neonSign } from './Textures';
import type { TimeOfDay } from './TimeOfDay';

type Floor = 'wood' | 'tiles' | 'marble' | 'concrete' | 'checker' | 'carpet' | 'terra' | 'lino';

interface RoomDef {
  w: number; d: number; h: number;
  floor: Floor; wall: string; lower: string | null; accent: string;
  /** Lichtfarbe und -stärke */
  light: string; li: number;
  /** Personal: Berufsbezeichnung */
  title: string;
  neon?: string;
}

const DEFS: Record<RoomType, RoomDef> = {
  cafe: { w: 11, d: 8, h: 3.4, floor: 'wood', wall: '#f1e6d6', lower: '#6b4a32', accent: '#3d7a5a', light: '#ffd9a8', li: 4.4, title: 'Barista', neon: '#ffb36b' },
  bar: { w: 12, d: 9, h: 3.4, floor: 'wood', wall: '#3a2a36', lower: '#21171d', accent: '#8a2be2', light: '#ff9ad8', li: 3.0, title: 'Bar', neon: '#ff3fb4' },
  diner: { w: 12, d: 9, h: 3.3, floor: 'checker', wall: '#f6efe2', lower: '#c8283c', accent: '#c8283c', light: '#fff1d6', li: 4.8, title: 'Service', neon: '#38e8ff' },
  boutique: { w: 11, d: 8, h: 3.6, floor: 'marble', wall: '#f7f3ef', lower: null, accent: '#d4a373', light: '#fff4e6', li: 4.8, title: 'Verkauf', neon: '#ffffff' },
  florist: { w: 9, d: 7, h: 3.2, floor: 'tiles', wall: '#eef3e6', lower: '#4f7d3a', accent: '#4f7d3a', light: '#fff6e0', li: 4.4, title: 'Floristik' },
  market: { w: 12, d: 10, h: 3.4, floor: 'lino', wall: '#eef1f4', lower: '#2f6fd6', accent: '#e63946', light: '#f4fbff', li: 3.6, title: 'Kasse', neon: '#7dff6a' },
  liquor: { w: 12, d: 10, h: 3.4, floor: 'concrete', wall: '#e9e2d6', lower: '#5a2a2a', accent: '#b3121f', light: '#fff0d8', li: 4.6, title: 'Verkauf', neon: '#ff5a3c' },
  barber: { w: 10, d: 8, h: 3.3, floor: 'checker', wall: '#e8e4dc', lower: '#1d3557', accent: '#b3121f', light: '#fff6ea', li: 4.6, title: 'Salon' },
  laundry: { w: 10, d: 8, h: 3.2, floor: 'lino', wall: '#e3f1f6', lower: '#38a3c7', accent: '#38a3c7', light: '#f2fbff', li: 5.0, title: 'Aufsicht', neon: '#38e8ff' },
  pharmacy: { w: 10, d: 8, h: 3.4, floor: 'tiles', wall: '#f5f8f6', lower: '#1f9d55', accent: '#1f9d55', light: '#f4fff8', li: 5.0, title: 'Apotheke', neon: '#3fff8a' },
  electronics: { w: 11, d: 8, h: 3.5, floor: 'concrete', wall: '#e6e9ee', lower: '#22262e', accent: '#2f6fd6', light: '#eef4ff', li: 4.6, title: 'Verkauf', neon: '#38e8ff' },
  jeweler: { w: 9, d: 7, h: 3.5, floor: 'carpet', wall: '#f3ece0', lower: '#3a1f24', accent: '#c9a24a', light: '#fff2dc', li: 4.8, title: 'Juwelier', neon: '#ffd36b' },
  pawn: { w: 10, d: 8, h: 3.2, floor: 'concrete', wall: '#d9cfbf', lower: '#4a3b2a', accent: '#d9a441', light: '#ffe8c2', li: 4.0, title: 'Pfandhaus', neon: '#ffcf3f' },
  bank: { w: 14, d: 10, h: 4.0, floor: 'marble', wall: '#efe9df', lower: '#2b3e63', accent: '#c9a24a', light: '#fff6e6', li: 6.0, title: 'Schalter' },
  gun: { w: 10, d: 8, h: 3.3, floor: 'concrete', wall: '#cfc6b6', lower: '#3b3f2e', accent: '#c0392b', light: '#fff0da', li: 4.6, title: 'Waffenhandel' },
  office: { w: 13, d: 10, h: 4.2, floor: 'marble', wall: '#eef0f2', lower: null, accent: '#2f6fd6', light: '#f4f8ff', li: 6.0, title: 'Empfang' },
  home: { w: 11, d: 9, h: 3.0, floor: 'wood', wall: '#f2ebe0', lower: null, accent: '#7a9e7e', light: '#ffe3bd', li: 3.8, title: 'Bewohner' },
  motel: { w: 6.5, d: 7, h: 2.8, floor: 'carpet', wall: '#d8c9a8', lower: '#6b5b3e', accent: '#b5651d', light: '#ffd9a0', li: 3.2, title: '' },
};

/** Raumarten, die manchmal einen Nebenraum haben (Leseecke, Lounge, Konferenzraum …) */
const EXT_TYPES: readonly RoomType[] = ['cafe', 'bar', 'diner', 'market', 'liquor', 'boutique', 'office', 'bank', 'electronics', 'pharmacy', 'barber', 'pawn'];
/** Wandfarben je Raumart (Stadt) – jede Tür wählt fest eine davon */
const WALLS: Partial<Record<RoomType, string[]>> = {
  cafe: ['#f1e6d6', '#e3ecdf', '#f4e0d2', '#dfe7ee', '#efe3c4'],
  bar: ['#3a2a36', '#22303a', '#3b2a22', '#2c2440'],
  diner: ['#f6efe2', '#e6f2f2', '#fbe9e4', '#eef0f6'],
  boutique: ['#f7f3ef', '#efe9f2', '#f3ede4', '#e8eef0'],
  florist: ['#eef3e6', '#f6efe6', '#e9f0ee'],
  market: ['#eef1f4', '#f4f1ea', '#eaf2ee'],
  barber: ['#e8e4dc', '#dfe6ea', '#efe4da', '#2f3a44'],
  laundry: ['#e3f1f6', '#f1f1e3', '#ece6f4'],
  pharmacy: ['#f5f8f6', '#eef4f8'],
  electronics: ['#e6e9ee', '#2a2f38', '#eef0e8'],
  jeweler: ['#f3ece0', '#efe6ea', '#2a2430'],
  pawn: ['#d9cfbf', '#c9cfc2', '#dcc8b8'],
  bank: ['#efe9df', '#e6ebee', '#f2ede2'],
  gun: ['#cfc6b6', '#bfc6b4'],
  office: ['#eef0f2', '#f1ede6', '#e6edf0', '#ece8f0'],
  home: ['#f2ebe0', '#e8eee6', '#f3e6e0', '#e6ebf2', '#f4efd9'],
};
const ACCENTS: Partial<Record<RoomType, string[]>> = {
  cafe: ['#3d7a5a', '#8a4a2a', '#2f5a7a', '#a8763e'],
  diner: ['#c8283c', '#1f7a8c', '#e07a1f'],
  boutique: ['#d4a373', '#9a7aa0', '#2a2a2a', '#c96f6f'],
  barber: ['#b3121f', '#1d3557', '#2a6f4e'],
  electronics: ['#2f6fd6', '#e63946', '#2a9d8f'],
  office: ['#2f6fd6', '#2a9d8f', '#c9a24a', '#e07a2f'],
  bank: ['#c9a24a', '#2b3e63'],
  laundry: ['#38a3c7', '#e07a9a', '#4caf50'],
};
const RURAL_WALLS = ['#efe5d2', '#e8dcc4', '#f3e9d8', '#dfe6d8', '#f0dccb'];
const FLOORS: Partial<Record<RoomType, Floor[]>> = {
  cafe: ['wood', 'tiles', 'checker', 'wood'],
  bar: ['wood', 'concrete', 'wood'],
  diner: ['checker', 'lino', 'checker'],
  boutique: ['marble', 'wood', 'concrete'],
  barber: ['checker', 'wood', 'tiles'],
  electronics: ['concrete', 'lino'],
  office: ['marble', 'concrete', 'carpet'],
  pharmacy: ['tiles', 'lino'],
};
/** Firmen in den Büroetagen */
export const COMPANIES = ['Azur Consulting', 'Pelikan Versicherung', 'Brightwave Media', 'Solara Logistik', 'Kanzlei Ortega & Partner', 'Marina Software', 'Coral Design Studio', 'Bay Immobilien', 'Nordlicht Reisen', 'Pixelhafen Games', 'Sunline Energie', 'Steuerbüro Becker'];

/** Namen der Gäste (zum Ansprechen) */
const GUESTS = ['Jamal', 'Clara', 'Rico', 'Fatma', 'Oskar', 'Leonie', 'Hiro', 'Amira', 'Sven', 'Bianca', 'Tomás', 'Greta', 'Nico', 'Zoe', 'Ibrahim', 'Marta', 'Felix', 'Selin', 'Dario', 'Ella'];
const FIRST = ['Lena', 'Marco', 'Aylin', 'Jonas', 'Sofia', 'Malik', 'Nina', 'Diego', 'Hanna', 'Tariq', 'Mia', 'Luca', 'Ines', 'Kofi', 'Elena', 'Ben', 'Yara', 'Paul', 'Rosa', 'Emil'];

/** Begrüßung des Personals je Raumart */
export const GREETING: Record<RoomType, string[]> = {
  cafe: ['Hallo! Was darf’s sein?', 'Frisch gemahlen – heute mit Hafermilch im Angebot.'],
  bar: ['Na, was trinken wir?', 'Happy Hour ist leider vorbei – aber für dich mach ich’s gut.'],
  diner: ['Setz dich, wohin du willst – Karte kommt gleich!', 'Der Burger des Tages ist mit Jalapeños.'],
  boutique: ['Willkommen! Die neue Kollektion ist da.', 'Sag Bescheid, wenn du eine andere Größe brauchst.'],
  florist: ['Für wen soll der Strauß sein?', 'Die Rosen sind heute ganz frisch.'],
  market: ['Hallo!', 'Kasse ist frei.'],
  liquor: ['Ausweis bitte … passt schon.', 'Was Kühles?'],
  barber: ['Nimm kurz Platz, gleich bist du dran.', 'Wie immer, oder was Neues?'],
  laundry: ['Trommel 3 ist frei.', 'Weichspüler gibt’s am Automaten.'],
  pharmacy: ['Wie kann ich helfen?', 'Gute Besserung schon mal!'],
  electronics: ['Das neue Handy ist gerade reingekommen.', 'Kann ich dir was zeigen?'],
  jeweler: ['Willkommen. Bitte nichts anfassen ohne mich.', 'Ein besonderer Anlass?'],
  pawn: ['Kaufen oder verkaufen?', 'Alles hier hat eine Geschichte.'],
  bank: ['Der Nächste, bitte.', 'Haben Sie eine Wartemarke?'],
  gun: ['Waffenschein dabei?', 'Schau dich um – aber nichts laden im Laden.'],
  office: ['Haben Sie einen Termin?', 'Bitte tragen Sie sich ins Besucherbuch ein.'],
  home: ['Oh, hallo! Komm rein.', 'Schön, dass du vorbeischaust!'],
  motel: [''],
};

/** Sitzplatz (lokal): Blickrichtung `yaw`, Sitzhöhe `y`; `free` = Spieler darf sich setzen */
interface Seat { x: number; z: number; y: number; yaw: number; free: boolean }
/** Stehplatz/Ziel (lokal) */
interface Spot { x: number; z: number; yaw: number }


function rnd(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

function checkerTexture(a: string, b: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? a : b; x.fillRect(i * 64, j * 64, 64, 64); }
  x.strokeStyle = 'rgba(0,0,0,0.15)';
  x.strokeRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** helle Fliesen mit Fugen */
function tileTexture(base: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#b9b4ab';
  x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    x.fillStyle = base;
    x.fillRect(i * 64 + 1.5, j * 64 + 1.5, 61, 61);
    for (let k = 0; k < 120; k++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.05})`; x.fillRect(i * 64 + Math.random() * 60, j * 64 + Math.random() * 60, 3, 3); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function carpetTexture(base: string, pattern: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = base;
  x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1800; i++) {
    x.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},${0.04 + Math.random() * 0.06})`;
    x.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5);
  }
  if (pattern) {
    x.strokeStyle = 'rgba(255,220,150,0.18)';
    x.lineWidth = 3;
    for (let i = 0; i < 4; i++) { x.beginPath(); x.arc(64, 64, 14 + i * 14, 0, Math.PI * 2); x.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Kreidetafel / Preisliste */
function menuTexture(title: string, lines: string[], fg = '#f4f1e8', bg = '#20262a'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 320;
  const x = c.getContext('2d')!;
  x.fillStyle = bg;
  x.fillRect(0, 0, 512, 320);
  x.strokeStyle = '#8a6a4a';
  x.lineWidth = 14;
  x.strokeRect(0, 0, 512, 320);
  x.fillStyle = fg;
  x.textAlign = 'center';
  x.font = '700 44px Georgia, serif';
  x.fillText(title, 256, 64);
  x.font = '28px Georgia, serif';
  x.textAlign = 'left';
  lines.forEach((l, i) => {
    const [a, b] = l.split('|');
    x.fillText(a, 40, 120 + i * 44);
    if (b) { x.textAlign = 'right'; x.fillText(b, 472, 120 + i * 44); x.textAlign = 'left'; }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Kleidung für Personal je Raumart */
function staffOutfit(type: RoomType, seed: number, guard = false): Outfit {
  const o = civilianOutfit(seed);
  const plain = { jeans: false, shorts: false, headwear: 'none' as const };
  if (guard) return { ...o, ...plain, top: 'uniform', jacket: '#2a2f3a', pants: '#1d2027', shortSleeves: true, accent: '#c9a24a', headwear: 'cap', glasses: false };
  switch (type) {
    case 'bank': case 'office': case 'jeweler':
      return { ...o, ...plain, top: 'jacket', jacket: seed % 2 ? '#2b3448' : '#3a3a3f', shirt: '#f2f4f7', pants: '#22252c', shoes: '#1a1a1a' };
    case 'pharmacy':
      return { ...o, ...plain, top: 'uniform', jacket: '#f4f6f6', shortSleeves: false, pants: '#3a4a5c', glasses: true };
    case 'cafe': case 'diner':
      return { ...o, ...plain, top: 'tee', jacket: type === 'cafe' ? '#2f3b33' : '#c8283c', shortSleeves: true, pants: '#2a2a2e' };
    case 'bar':
      return { ...o, ...plain, top: 'tee', jacket: '#151518', shortSleeves: true, pants: '#151518', jewelry: 'chain' };
    case 'gun':
      return { ...o, ...plain, top: 'tee', jacket: '#5a5f3a', shortSleeves: true, pants: '#3e3a30', headwear: 'cap', accent: '#5a5f3a', beard: true };
    case 'barber':
      return { ...o, ...plain, top: 'tee', jacket: '#1d1d22', shortSleeves: true, pants: '#2b2b30' };
    default:
      return { ...o, top: 'tee', shortSleeves: true, jacket: DEFS[type].accent };
  }
}

export class BuildingInterior implements Ground {
  readonly group = new THREE.Group();
  readonly collision = new CollisionWorld();
  readonly boxes: THREE.Box3[] = [];
  readonly points: InteriorPoint[] = [];
  readonly spawn = new THREE.Vector3();
  spawnHeading = Math.PI;
  /** Etage (0 = Erdgeschoss) und Zahl der Etagen (Bürohaus, Wohnhaus) */
  readonly floors: number;
  /** Einrichtung (bei gespiegelten Räumen in x gespiegelt) */
  private furn = new THREE.Group();
  /** -1 = Raum ist in x gespiegelt */
  private mirror = 1;
  readonly lights: { pos: THREE.Vector3; color: THREE.Color; intensity: number; distance: number }[] = [];
  readonly type: RoomType;
  readonly style: RoomStyle;
  /** Name der Person an der Theke (für Menüs) */
  clerkName = '';
  readonly crowd: Crowd;
  /** Überfall läuft hier → alle heben die Hände */
  set panic(v: boolean) { this.crowd.panic = v; }
  get panic(): boolean { return this.crowd.panic; }
  get npcs(): readonly Npc[] { return this.crowd.npcs; }
  private disposables: { dispose(): void }[] = [];
  private screens: THREE.MeshBasicMaterial[] = [];
  private windowMats: THREE.MeshBasicMaterial[] = [];
  private spinners: THREE.Mesh[] = [];
  private time = 0;

  /**
   * @param level Etage (0 = Erdgeschoss mit Eingang)
   * @param clock gemeinsame Uhr in Sekunden (alle Spieler sehen dieselben Wege der Kundschaft)
   */
  constructor(readonly door: BuildingDoor, budget: number, hour: number, readonly level = 0, clock?: () => number) {
    this.type = door.type;
    this.style = door.style;
    const type = door.type, style = door.style;
    const D = DEFS[type];
    const O = INTERIOR_ORIGIN;
    const R = rnd(hashStr(door.id + (level ? '@' + level : '')));
    this.group.position.copy(O);
    this.group.add(this.furn);
    this.crowd = new Crowd(this.group, this, clock);
    // Jede Tür baut ihren eigenen Raum: gespiegelt oder nicht, eigene Farben, manchmal ein Nebenraum
    const V = hashStr(door.id + '#v');
    const MX = type === 'motel' ? 1 : V & 1 ? -1 : 1;
    this.furn.scale.x = MX;
    this.mirror = MX;
    this.floors = type === 'office' ? 3 + (V >>> 9) % 6 : type === 'home' ? door.size?.floors ?? 1 : 1;
    const upper = level > 0;
    let { w, d } = D;
    const h = D.h;
    // Wohnhäuser: so groß wie das Haus von außen
    if (type === 'home' && door.size) { w = THREE.MathUtils.clamp(door.size.w - 0.6, 9, 13); d = THREE.MathUtils.clamp(door.size.d - 0.6, 7.5, 10); }
    if (upper && type === 'office') { w = 16; d = 11; }
    const ex = !upper && EXT_TYPES.includes(type) && (V >>> 3) % 5 < 2 ? 3.6 + ((V >>> 6) % 4) * 0.5 : 0;
    const hw = w / 2, hd = d / 2;
    const xr = hw + ex;
    const rural = style !== 'city';
    const desert = style === 'desert';
    const pick = <T,>(list: readonly T[] | undefined, fallback: T, salt: number): T => (list && list.length ? list[(V >>> salt) % list.length] : fallback);
    const wallCol = rural ? (type === 'bar' ? D.wall : pick(RURAL_WALLS, D.wall, 12)) : pick(WALLS[type], D.wall, 12);
    const accentCol = pick(ACCENTS[type], D.accent, 15);

    // ---------------------------------------------------------------- Materialien
    const mat = (color: string, roughness = 0.6, metalness = 0) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
      this.disposables.push(m);
      return m;
    };
    const basic = (opts: THREE.MeshBasicMaterialParameters) => {
      const m = new THREE.MeshBasicMaterial(opts);
      this.disposables.push(m);
      return m;
    };
    const tex = <T extends THREE.Texture>(t: T) => { this.disposables.push(t); return t; };
    let floorKind: Floor = pick(FLOORS[type], D.floor, 18);
    const fw = w + ex;
    if (type === 'home' || type === 'motel') floorKind = desert ? 'terra' : type === 'motel' ? 'carpet' : 'wood';
    else if (desert && (floorKind === 'wood' || floorKind === 'lino' || floorKind === 'tiles')) floorKind = 'terra';
    let floorM: THREE.MeshStandardMaterial;
    if (floorKind === 'checker') {
      const t = tex(checkerTexture('#1c1c1f', '#f2efe8'));
      t.repeat.set(fw / 1.2, d / 1.2);
      floorM = new THREE.MeshStandardMaterial({ map: t, roughness: 0.3, envMapIntensity: 1.1 });
    } else if (floorKind === 'tiles' || floorKind === 'lino') {
      const t = tex(floorKind === 'lino' ? linoTexture() : tileTexture(type === 'florist' ? '#e9e4d6' : '#eef0ee'));
      t.repeat.set(fw / (floorKind === 'lino' ? 1.2 : 1.0), d / (floorKind === 'lino' ? 1.2 : 1.0));
      floorM = new THREE.MeshStandardMaterial({ map: t, roughness: 0.3, envMapIntensity: 1.1 });
    } else if (floorKind === 'carpet') {
      const t = tex(carpetTexture(type === 'jeweler' ? '#5a1e2a' : '#7a5a3a', type === 'motel'));
      t.repeat.set(fw / 2, d / 2);
      floorM = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
    } else {
      const name = floorKind === 'terra' ? 'sidewalk' : floorKind;
      const rep = floorKind === 'marble' ? 3 : floorKind === 'wood' ? 3 : 2.2;
      const p = photoPbrRepeat(name, fw / rep, d / rep);
      const color = floorKind === 'terra' ? '#f0a878' : floorKind === 'wood' ? (rural ? '#e0b48a' : type === 'bar' ? '#8a5a3c' : '#d8b48e') : floorKind === 'concrete' ? '#bfc2c6' : '#ffffff';
      floorM = new THREE.MeshStandardMaterial({ map: p.map, normalMap: p.normalMap, roughnessMap: p.roughnessMap, color, roughness: floorKind === 'marble' ? 0.25 : 0.6, envMapIntensity: 1 });
      this.disposables.push(p.map, p.normalMap, p.roughnessMap);
    }
    this.disposables.push(floorM);
    let wallM: THREE.MeshStandardMaterial;
    if (desert) {
      const st = photoPbrRepeat('stucco', 3, 1.2);
      wallM = new THREE.MeshStandardMaterial({ map: st.map, normalMap: st.normalMap, color: type === 'bar' ? '#a8705a' : '#f0d3ab', roughness: 0.95 });
      this.disposables.push(st.map, st.normalMap, st.roughnessMap, wallM);
    } else wallM = mat(wallCol, 0.9);
    const lowerM = D.lower ? mat(rural && type === 'home' ? '#8a5f3c' : D.lower, 0.7) : null;
    const ceilM = mat(type === 'bar' ? '#241a20' : '#f4f2ee', 0.95);
    const accentM = mat(accentCol, 0.45);
    const steelM = mat('#a3abb4', 0.3, 0.85);
    const darkM = mat('#1b1e24', 0.45, 0.3);
    const blackM = mat('#0d0e10', 0.35, 0.2);
    const whiteM = mat('#f7f7f5', 0.7);
    const woodM = mat(rural ? '#6e4a2c' : '#8a6a4a', 0.6);
    const lightWoodM = mat('#c9a27a', 0.55);
    const goldM = mat('#d8b25a', 0.25, 0.95);
    const glassM = new THREE.MeshPhysicalMaterial({ color: '#cfe3ee', roughness: 0.04, transparent: true, opacity: 0.28, envMapIntensity: 1.6, depthWrite: false });
    this.disposables.push(glassM);
    const fabric = (c: string) => mat(c, 0.92);

    // ---------------------------------------------------------------- Baukasten
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, cast = true): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      this.furn.add(mesh);
      this.disposables.push(geo);
      return mesh;
    };
    /** feste Hindernisse (lokal, ungespiegelt) – für Durchgänge im Nebenraum */
    const solids: { x0: number; z0: number; x1: number; z1: number }[] = [];
    const solid = (x0: number, z0: number, x1: number, z1: number) => {
      solids.push({ x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1) });
      const a = MX * x0, b = MX * x1;
      this.collision.add({ minX: O.x + Math.min(a, b), minZ: O.z + Math.min(z0, z1), maxX: O.x + Math.max(a, b), maxZ: O.z + Math.max(z0, z1) });
    };
    const rbox = (bw: number, bh: number, bd: number, m: THREE.Material, x: number, y: number, z: number, collide = false, r = 0.03) => {
      const mesh = add(new RoundedBoxGeometry(bw, bh, bd, 2, Math.min(r, bw / 2.01, bh / 2.01, bd / 2.01)), m, x, y + bh / 2, z);
      if (collide) solid(x - bw / 2, z - bd / 2, x + bw / 2, z + bd / 2);
      return mesh;
    };
    const box = (bw: number, bh: number, bd: number, m: THREE.Material, x: number, y: number, z: number, cast = false) => add(new THREE.BoxGeometry(bw, bh, bd), m, x, y + bh / 2, z, cast);
    const plane = (pw: number, ph: number, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
      const mesh = add(new THREE.PlaneGeometry(pw, ph), m, x, y, z, false);
      mesh.rotation.y = ry;
      return mesh;
    };
    const cyl = (rt: number, rb: number, ch: number, m: THREE.Material, x: number, y: number, z: number, seg = 14, cast = true) => add(new THREE.CylinderGeometry(rt, rb, ch, seg), m, x, y + ch / 2, z, cast);
    const real = (name: Parameters<typeof propObject>[0], x: number, z: number, yaw = 0, scale = 1) => {
      const o = propObject(name);
      if (!o) return null;
      o.position.set(x, 0, z);
      o.rotation.y = yaw;
      o.scale.setScalar(scale);
      this.furn.add(o);
      return o;
    };
    /** bunte Kleinteile (Waren, Flaschen, Kleidung) als je eine Instanzen-Gruppe */
    type Bit = [number, number, number, number, number, number, string];
    const boxes: Bit[] = [], bottles: Bit[] = [], balls: Bit[] = [];
    const seats: Seat[] = [];
    const staffSpots: (Spot & { guard?: boolean; sit?: number })[] = [];
    const standSpots: (Spot & { pose: RigPose })[] = [];
    const browse: Spot[] = [];
    let walkZ = hd - 1.6;
    let staffTitle = D.title;

    // Hülle
    add(new THREE.PlaneGeometry(w + ex, d).rotateX(-Math.PI / 2), floorM, ex / 2, 0, 0, false);
    const wallBox = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: THREE.Material = wallM) => {
      add(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, false);
      this.boxes.push(new THREE.Box3(new THREE.Vector3(O.x + x0, y0, O.z + z0), new THREE.Vector3(O.x + x1, y1, O.z + z1)));
    };
    const t = 0.3;
    wallBox(-hw - t, h, -hd - t, xr + t, h + 0.3, hd + t, ceilM);
    wallBox(-hw - t, 0, hd, xr + t, h, hd + t);
    wallBox(-hw - t, 0, -hd - t, xr + t, h, -hd);
    wallBox(-hw - t, 0, -hd, -hw, h, hd);
    wallBox(xr, 0, -hd, xr + t, h, hd);
    {
      const a = MX * -hw, b = MX * xr;
      this.collision.bounds = { minX: O.x + Math.min(a, b) + 0.05, minZ: O.z - hd + 0.05, maxX: O.x + Math.max(a, b) - 0.05, maxZ: O.z + hd - 0.05 };
    }
    if (lowerM) {
      const lowH = type === 'bar' || type === 'diner' ? 1.0 : 0.9;
      const band = (len: number, x: number, z: number, ry: number) => {
        plane(len, lowH, lowerM, x, lowH / 2, z, ry);
        const strip = add(new THREE.BoxGeometry(len, 0.04, 0.03), type === 'diner' ? steelM : woodM, x, lowH, z, false);
        strip.rotation.y = ry;
      };
      band(w, 0, hd - 0.005, Math.PI);
      band(w, 0, -hd + 0.005, 0);
      band(d, -hw + 0.005, 0, Math.PI / 2);
      band(d, hw - 0.005, 0, -Math.PI / 2);
    } else {
      // Sockelleiste
      for (const [len, x, z, ry] of [[w, 0, hd - 0.02, 0], [w, 0, -hd + 0.02, 0], [d, -hw + 0.02, 0, Math.PI / 2], [d, hw - 0.02, 0, Math.PI / 2]] as const) {
        box(len, 0.1, 0.02, type === 'office' || type === 'bank' ? darkM : whiteM, x, 0, z).rotation.y = ry;
      }
    }

    // Eingang mit Glastür (Läden) bzw. Holztür (Wohnungen) und Fenster links/rechts
    const homey = type === 'home' || type === 'motel';
    if (upper) { /* Obergeschoss: kein Eingang */ } else if (homey) {
      rbox(1.0, 2.15, 0.06, mat(desert ? '#6b3e26' : '#7a5236', 0.55), 0, 0, hd - 0.04, false, 0.01);
      cyl(0.03, 0.03, 0.1, goldM, -0.36, 1.0, hd - 0.1, 8, false);
    } else {
      for (const s of [-0.55, 0.55]) {
        add(new THREE.BoxGeometry(1.05, 2.3, 0.04), glassM, s, 1.15, hd - 0.03, false);
        add(new THREE.BoxGeometry(0.05, 2.3, 0.07), type === 'bar' || type === 'pawn' ? woodM : steelM, s + Math.sign(s) * 0.53, 1.15, hd - 0.05, false);
        add(new THREE.BoxGeometry(0.03, 0.5, 0.03), steelM, s - Math.sign(s) * 0.42, 1.05, hd - 0.12, false);
      }
      box(2.2, 0.08, 0.08, steelM, 0, 2.3, hd - 0.05);
    }
    if (!upper) {
      rbox(1.6, 0.012, 0.9, darkM, 0, 0, hd - 0.6, false, 0.004);
      this.spawn.set(O.x, 0, O.z + hd - 1.3);
      this.points.push({ kind: 'exit', pos: new THREE.Vector3(O.x, 0, O.z + hd - 0.6) });
    }
    // Fenster: Licht von draußen (Farbe folgt der Tageszeit)
    const winW = Math.min(2.6, hw - 1.8);
    for (const sx of upper ? (type === 'office' ? [] : [-1, 0, 1]) : [-1, 1]) {
      const wx = sx * (1.3 + winW / 2 + 0.25);
      if (type === 'motel' && sx < 0) continue;
      const wm = basic({ color: new THREE.Color(1.4, 1.5, 1.6), toneMapped: false });
      this.windowMats.push(wm);
      plane(winW, 1.5, wm, wx, 1.55, hd - 0.02, Math.PI);
      for (const dy of [0.78, -0.78]) box(winW + 0.1, 0.06, 0.08, homey ? whiteM : darkM, wx, 1.55 + dy - 0.03, hd - 0.05);
      for (const dx of [-winW / 2, 0, winW / 2]) box(0.06, 1.6, 0.08, homey ? whiteM : darkM, wx + dx, 0.75, hd - 0.05);
      if (homey || type === 'cafe' || type === 'boutique') {
        // Vorhänge
        const cm = fabric(desert ? '#c0583a' : type === 'motel' ? '#7a5a3a' : '#e6d5b8');
        cm.side = THREE.DoubleSide;
        for (const cx of [-winW / 2 - 0.15, winW / 2 + 0.15]) {
          const cg = new THREE.PlaneGeometry(0.45, 2.0, 8, 1);
          const cp = cg.attributes.position as THREE.BufferAttribute;
          for (let k = 0; k < cp.count; k++) cp.setZ(k, Math.sin(cp.getX(k) * 22) * 0.03);
          cg.computeVertexNormals();
          add(cg, cm, wx + cx, 1.45, hd - 0.12, false);
        }
      }
    }

    // Schild/Leuchtschrift an der Rückwand
    const signText = door.name.toUpperCase();
    const backSign = (x: number, y: number, wd = 4.2) => {
      if (D.neon && !rural && type !== 'bank' && type !== 'office') {
        const nt = tex(neonSign(signText, D.neon));
        plane(wd, wd / 4, basic({ map: nt, color: new THREE.Color(1.8, 1.8, 1.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), x, y, -hd + 0.03);
      } else {
        rbox(wd + 0.2, 0.62, 0.06, rural ? woodM : darkM, x, y - 0.31, -hd + 0.04, false, 0.02);
        plane(wd, 0.5, basic({ map: tex(labelTexture(signText, rural ? '#f3e2b8' : '#e8d29a', rural ? '#4a2f1b' : '#14161a', 1024, 128)) }), x, y, -hd + 0.08);
      }
    };

    // Elemente
    /** Theke entlang x; Personal steht nördlich (z kleiner), Kundschaft südlich */
    const counter = (cx: number, cz: number, len: number, m: THREE.Material = accentM, top: THREE.Material = darkM, ch = 1.02) => {
      rbox(len, ch, 0.7, m, cx, 0, cz, true, 0.03);
      rbox(len + 0.08, 0.05, 0.86, top, cx, ch, cz + 0.04, false, 0.015);
    };
    const register = (x: number, z: number, ch = 1.07) => {
      rbox(0.36, 0.12, 0.32, darkM, x, ch, z, false, 0.02);
      rbox(0.3, 0.2, 0.03, blackM, x, ch + 0.18, z - 0.05, false, 0.01);
      const sm = basic({ color: new THREE.Color(0.3, 0.6, 0.9) });
      this.screens.push(sm);
      plane(0.26, 0.15, sm, x, ch + 0.28, z - 0.03, 0);
    };
    const chair = (x: number, z: number, yaw: number, m: THREE.Material = woodM, free = true) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = yaw;
      const seat = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.05, 0.42, 2, 0.015), m);
      seat.position.y = 0.45;
      const back = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.5, 0.04, 2, 0.015), m);
      back.position.set(0, 0.72, -0.2);
      back.rotation.x = -0.08;
      g.add(seat, back);
      for (const [lx, lz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.45, 6), m === woodM || m === lightWoodM ? m : steelM);
        leg.position.set(lx, 0.225, lz);
        g.add(leg);
        this.disposables.push(leg.geometry);
      }
      for (const c of g.children) { (c as THREE.Mesh).castShadow = true; (c as THREE.Mesh).receiveShadow = true; }
      this.disposables.push(seat.geometry, back.geometry);
      this.furn.add(g);
      seats.push({ x: x + Math.sin(yaw) * 0.02, z: z + Math.cos(yaw) * 0.02, y: 0.48, yaw, free });
    };
    const stool = (x: number, z: number, yaw: number) => {
      cyl(0.03, 0.03, 0.72, steelM, x, 0, z, 8, false);
      cyl(0.2, 0.2, 0.02, steelM, x, 0.02, z, 14, false);
      cyl(0.19, 0.17, 0.07, D.accent === '#8a2be2' ? fabric('#5a1f3a') : fabric(type === 'diner' ? '#c8283c' : '#3a2a20'), x, 0.72, z);
      seats.push({ x, z, y: 0.8, yaw, free: false });
    };
    const table = (x: number, z: number, round: boolean, n: 2 | 4, m: THREE.Material = woodM, cm: THREE.Material = woodM, along: 'x' | 'z' = 'x') => {
      if (round) {
        cyl(0.42, 0.42, 0.04, m, x, 0.73, z);
        cyl(0.04, 0.05, 0.73, steelM, x, 0, z, 8, false);
        cyl(0.24, 0.26, 0.02, steelM, x, 0, z, 14, false);
      } else {
        rbox(along === 'x' ? 1.3 : 0.8, 0.05, along === 'x' ? 0.8 : 1.3, m, x, 0.72, z, false, 0.02);
        for (const [lx, lz] of [[-0.55, -0.32], [0.55, -0.32], [-0.55, 0.32], [0.55, 0.32]]) {
          const [ax, az] = along === 'x' ? [lx, lz] : [lz, lx];
          box(0.05, 0.72, 0.05, m, x + ax, 0, z + az);
        }
      }
      solid(x - 0.45, z - 0.45, x + 0.45, z + 0.45);
      // Gedeck: Tassen/Gläser
      cyl(0.04, 0.035, 0.09, whiteM, x + 0.12, 0.77, z - 0.08, 10, false);
      if (n === 2) {
        if (along === 'x') { chair(x - 0.72, z, Math.PI / 2, cm); chair(x + 0.72, z, -Math.PI / 2, cm); }
        else { chair(x, z - 0.72, 0, cm); chair(x, z + 0.72, Math.PI, cm); }
      } else {
        const o = round ? 0.3 : 0.35;
        if (along === 'x') { chair(x - o, z - 0.7, 0, cm); chair(x + o, z - 0.7, 0, cm); chair(x - o, z + 0.7, Math.PI, cm); chair(x + o, z + 0.7, Math.PI, cm); }
        else { chair(x - 0.7, z - o, Math.PI / 2, cm); chair(x - 0.7, z + o, Math.PI / 2, cm); chair(x + 0.7, z - o, -Math.PI / 2, cm); chair(x + 0.7, z + o, -Math.PI / 2, cm); }
      }
    };
    /** Sofa: Länge entlang der Querachse zur Blickrichtung `yaw` */
    const sofa = (x: number, z: number, len: number, yaw: number, c: string) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = yaw;
      const fm = fabric(c);
      const parts: [number, number, number, number, number, number][] = [
        [len, 0.42, 0.85, 0, 0.21, 0], [len, 0.5, 0.2, 0, 0.62, -0.34], [0.18, 0.62, 0.85, -len / 2 + 0.09, 0.31, 0], [0.18, 0.62, 0.85, len / 2 - 0.09, 0.31, 0],
      ];
      for (const [bw, bh, bd, px, py, pz] of parts) {
        const m = new THREE.Mesh(new RoundedBoxGeometry(bw, bh, bd, 2, 0.06), fm);
        m.position.set(px, py, pz);
        m.castShadow = m.receiveShadow = true;
        g.add(m);
        this.disposables.push(m.geometry);
      }
      const n = Math.max(1, Math.floor((len - 0.36) / 0.6));
      for (let i = 0; i < n; i++) {
        const cu = new THREE.Mesh(new RoundedBoxGeometry((len - 0.4) / n - 0.04, 0.12, 0.62, 2, 0.05), fm);
        const lx = -len / 2 + 0.2 + ((len - 0.4) / n) * (i + 0.5);
        cu.position.set(lx, 0.48, 0.06);
        cu.castShadow = true;
        g.add(cu);
        this.disposables.push(cu.geometry);
        const s = Math.sin(yaw), co = Math.cos(yaw);
        seats.push({ x: x + lx * co + 0.08 * s, z: z - lx * s + 0.08 * co, y: 0.5, yaw, free: true });
      }
      this.furn.add(g);
      const hx = Math.abs(Math.cos(yaw)) * len / 2 + Math.abs(Math.sin(yaw)) * 0.43;
      const hz = Math.abs(Math.sin(yaw)) * len / 2 + Math.abs(Math.cos(yaw)) * 0.43;
      solid(x - hx, z - hz, x + hx, z + hz);
    };
    /** Regalwand an der Nordwand (oder Ost/West mit `side`) mit Waren */
    const wallShelf = (x0: number, x1: number, z: number, levels = 5, kind: 'box' | 'bottle' = 'box', palette: string[] = ['#e63946', '#f1c453', '#2a9d8f', '#457b9d', '#f4a261', '#ffffff', '#8ecae6']) => {
      const len = x1 - x0, cx = (x0 + x1) / 2;
      const sm = type === 'liquor' || type === 'bar' || rural ? woodM : whiteM;
      // offenes Regal: Rückwand, Seiten, Böden
      box(len, 2.1, 0.04, sm, cx, 0, z - 0.2);
      for (const sx of [x0 + 0.02, x1 - 0.02]) box(0.04, 2.1, 0.45, sm, sx, 0, z);
      box(len, 0.1, 0.45, sm, cx, 0, z);
      solid(x0, z - 0.23, x1, z + 0.23);
      for (let l = 0; l < levels; l++) {
        const y = 0.2 + l * (1.8 / levels);
        box(len - 0.06, 0.025, 0.42, steelM, cx, y, z + 0.0);
        for (let px = x0 + 0.12; px < x1 - 0.1; px += kind === 'bottle' ? 0.12 : 0.2 + R() * 0.12) {
          const c = palette[Math.floor(R() * palette.length)];
          if (kind === 'bottle') bottles.push([px, y + 0.025, z + 0.05, 0.035, 0.22 + R() * 0.1, 0.035, c]);
          else { const bh = 0.12 + R() * 0.18; boxes.push([px, y + 0.025, z + 0.02, 0.15, bh, 0.2, c]); }
        }
      }
    };
    /** Regalinsel entlang z, Waren auf beiden Seiten */
    const gondola = (x: number, z0: number, z1: number, bottle = false, palette?: string[]) => {
      const len = z1 - z0, cz = (z0 + z1) / 2;
      rbox(0.9, 1.55, len, whiteM, x, 0, cz, true, 0.01);
      box(0.92, 0.12, len + 0.02, accentM, x, 1.55, cz);
      const pal = palette ?? ['#e63946', '#f1c453', '#2a9d8f', '#457b9d', '#f4a261', '#fefae0', '#8ecae6', '#6a4c93'];
      for (let l = 0; l < 4; l++) {
        const y = 0.12 + l * 0.37;
        for (const sx of [-1, 1]) {
          box(0.06, 0.02, len, steelM, x + sx * 0.47, y, cz);
          for (let pz = z0 + 0.1; pz < z1 - 0.08; pz += bottle ? 0.12 : 0.18 + R() * 0.1) {
            const c = pal[Math.floor(R() * pal.length)];
            if (bottle) bottles.push([x + sx * 0.4, y + 0.02, pz, 0.035, 0.24 + R() * 0.08, 0.035, c]);
            else boxes.push([x + sx * 0.4, y + 0.02, pz, 0.18, 0.12 + R() * 0.16, 0.14, c]);
          }
        }
      }
      browse.push({ x: x - 1.0, z: cz - len * 0.25, yaw: Math.PI / 2 }, { x: x + 1.0, z: cz + len * 0.2, yaw: -Math.PI / 2 });
    };
    const plant = (x: number, z: number, s = 1) => {
      if (real('plant', x, z, R() * 6, s)) { solid(x - 0.3, z - 0.3, x + 0.3, z + 0.3); return; }
      rbox(0.4, 0.45, 0.4, mat('#c96f4a', 0.7), x, 0, z, true, 0.05);
      add(new THREE.SphereGeometry(0.38 * s, 12, 10), mat('#3f7d3a', 0.8), x, 0.85, z);
    };
    const rug = (x: number, z: number, rw: number, rd: number, c: string) => rbox(rw, 0.012, rd, fabric(c), x, 0, z, false, 0.004);
    const art = (x: number, y: number, z: number, ry: number, c: string, aw = 0.9, ah = 0.65) => {
      const g = add(new THREE.BoxGeometry(aw + 0.08, ah + 0.08, 0.04), darkM, x, y, z, false);
      g.rotation.y = ry;
      const c2 = document.createElement('canvas');
      c2.width = 128; c2.height = 96;
      const cx = c2.getContext('2d')!;
      const gr = cx.createLinearGradient(0, 0, 128, 96);
      gr.addColorStop(0, c); gr.addColorStop(1, '#f6d6a8');
      cx.fillStyle = gr; cx.fillRect(0, 0, 128, 96);
      for (let i = 0; i < 4; i++) { cx.fillStyle = `hsla(${(R() * 360) | 0},55%,55%,0.7)`; cx.beginPath(); cx.arc(R() * 128, R() * 96, 10 + R() * 26, 0, Math.PI * 2); cx.fill(); }
      const at = tex(new THREE.CanvasTexture(c2));
      at.colorSpace = THREE.SRGBColorSpace;
      const p = plane(aw, ah, basic({ map: at }), x + Math.sin(ry) * 0.025, y, z + Math.cos(ry) * 0.025, ry);
      p.castShadow = false;
    };
    const screen = (sw: number, sh: number, x: number, y: number, z: number, ry = 0) => {
      const fr = add(new THREE.BoxGeometry(sw + 0.06, sh + 0.06, 0.05), blackM, x, y, z, false);
      fr.rotation.y = ry;
      const sm = basic({ color: new THREE.Color(0.3, 0.5, 0.9) });
      this.screens.push(sm);
      plane(sw, sh, sm, x + Math.sin(ry) * 0.03, y, z + Math.cos(ry) * 0.03, ry);
    };
    const pendant = (x: number, z: number, c = '#2b2b30') => {
      cyl(0.008, 0.008, 0.7, darkM, x, h - 0.7, z, 6, false);
      add(new THREE.ConeGeometry(0.2, 0.2, 14, 1, true), mat(c, 0.5, 0.5), x, h - 0.78, z, false);
      add(new THREE.SphereGeometry(0.06, 10, 8), basic({ color: new THREE.Color(3, 2.5, 1.8) }), x, h - 0.86, z, false);
    };
    const staff = (x: number, z: number, yaw = 0, extra: { guard?: boolean; sit?: number } = {}) => staffSpots.push({ x, z, yaw, ...extra });
    const desk = (x: number, z: number) => this.points.push({ kind: 'desk', pos: new THREE.Vector3(O.x + x, 0, O.z + z) });
    const stand = (x: number, z: number, yaw: number, pose: RigPose = 'none') => standSpots.push({ x, z, yaw, pose });

    // ---------------------------------------------------------------- Einrichtung je Raumart
    const homeyTrim = rural ? woodM : whiteM;
    /** Zwischenwand entlang x (z fest) oder z (x fest) mit Durchgang [g0, g1] */
    const partWall = (ax: number, az: number, bx: number, bz: number, g0: number, g1: number, th = 0.12, m: THREE.Material = wallM) => {
      const alongX = az === bz;
      const a = alongX ? Math.min(ax, bx) : Math.min(az, bz), b = alongX ? Math.max(ax, bx) : Math.max(az, bz);
      const seg = (s0: number, s1: number, y0: number, y1: number) => {
        if (s1 - s0 < 0.02) return;
        if (alongX) {
          add(new THREE.BoxGeometry(s1 - s0, y1 - y0, th), m, (s0 + s1) / 2, (y0 + y1) / 2, az, false);
          if (y0 === 0) solid(s0, az - th / 2, s1, az + th / 2);
        } else {
          add(new THREE.BoxGeometry(th, y1 - y0, s1 - s0), m, ax, (y0 + y1) / 2, (s0 + s1) / 2, false);
          if (y0 === 0) solid(ax - th / 2, s0, ax + th / 2, s1);
        }
      };
      seg(a, g0, 0, h); seg(g1, b, 0, h); seg(g0, g1, 2.15, h);
      // Türzarge
      const fm = homeyTrim;
      for (const g of [g0, g1]) {
        if (alongX) box(0.06, 2.15, th + 0.04, fm, g, 0, az);
        else box(th + 0.04, 2.15, 0.06, fm, ax, 0, g);
      }
      if (alongX) box(g1 - g0 + 0.12, 0.08, th + 0.04, fm, (g0 + g1) / 2, 2.12, az);
      else box(th + 0.04, 0.08, g1 - g0 + 0.12, fm, ax, 2.12, (g0 + g1) / 2);
    };
    /** Treppe von (zLow, Boden) nach (zHigh, Decke) zwischen x0 und x1 */
    const stairs = (x0: number, x1: number, zLow: number, zHigh: number) => {
      const n = 14, rise = h / n, run = (zHigh - zLow) / n;
      const stepM = mat(desert ? '#8a5a3c' : '#9a7350', 0.55);
      for (let i = 0; i < n; i++) {
        const z = zLow + run * (i + 0.5);
        box(x1 - x0, rise * (i + 1), Math.abs(run), i % 2 ? stepM : woodM, (x0 + x1) / 2, 0, z, true);
        box(x1 - x0 + 0.02, 0.025, Math.abs(run) + 0.02, lightWoodM, (x0 + x1) / 2, rise * (i + 1), z);
      }
      // Geländer an der offenen Seite
      const len = Math.hypot(zHigh - zLow, h);
      const rail = add(new THREE.CylinderGeometry(0.025, 0.025, len, 8), woodM, x0 + 0.04, h / 2 + 0.9, (zLow + zHigh) / 2, false);
      rail.rotation.x = Math.atan2(zHigh - zLow, h);
      for (let i = 1; i < n; i += 3) {
        const z = zLow + run * (i + 0.5);
        cyl(0.018, 0.018, 0.9, whiteM, x0 + 0.04, rise * (i + 1), z, 6, false);
      }
      solid(x0, Math.min(zLow, zHigh), x1, Math.max(zLow, zHigh));
      // Deckenöffnung über dem oberen Ende
      const top = add(new THREE.PlaneGeometry(x1 - x0, 1.6).rotateX(Math.PI / 2), blackM, (x0 + x1) / 2, h - 0.01, zHigh - Math.sign(zHigh - zLow) * 0.8, false);
      top.castShadow = false;
    };
    /** Bett entlang x; Kopfende bei `headX` (Wand) */
    const bed = (cx: number, cz: number, len: number, wid: number, headSide: -1 | 1, duvet: string) => {
      rbox(len, 0.32, wid, woodM, cx, 0, cz, true, 0.03);
      rbox(len - 0.06, 0.18, wid - 0.06, whiteM, cx, 0.32, cz, false, 0.06);
      rbox(len * 0.68, 0.07, wid - 0.02, fabric(duvet), cx - headSide * len * 0.15, 0.48, cz, false, 0.03);
      const px = cx + headSide * (len / 2 - 0.28);
      for (let i = 0; i < (wid > 1.2 ? 2 : 1); i++) rbox(0.34, 0.13, wid > 1.2 ? 0.6 : 0.62, whiteM, px, 0.5, cz + (wid > 1.2 ? (i - 0.5) * 0.7 : 0), false, 0.06);
      rbox(0.08, 0.95, wid + 0.04, woodM, cx + headSide * (len / 2 + 0.02), 0, cz, false, 0.02);
    };

    if (upper && type === 'office') {
      // ------------------------------------------------ Büroetage
      const co = COMPANIES[hashStr(door.id + ':' + level) % COMPANIES.length];
      staffTitle = 'Büro';
      this.spawn.set(O.x, 0, O.z - hd + 1.6);
      this.spawnHeading = 0;
      for (const x of [-1.2, 1.2]) {
        box(1.3, 2.4, 0.1, mat('#c9ced6', 0.2, 0.9), x, 0, -hd + 0.06);
        box(0.02, 2.4, 0.12, darkM, x, 0, -hd + 0.07);
        box(1.5, 0.12, 0.14, darkM, x, 2.4, -hd + 0.07);
      }
      plane(0.9, 0.3, basic({ map: tex(labelTexture(`${level}. OG`, '#ffcf6a', '#14161a', 256, 96)), toneMapped: false }), 0, 2.75, -hd + 0.03);
      this.points.push({ kind: 'elevator', pos: new THREE.Vector3(O.x, 0, O.z - hd + 0.9) });
      plane(4.2, 0.6, basic({ map: tex(labelTexture(co.toUpperCase(), '#ffffff', accentCol, 1024, 128)) }), -5.0, 2.7, -hd + 0.03);
      // Fensterband an der Südwand, Fenster an der Westseite
      for (const sx of [-6, -2, 2, 6]) {
        const wm = basic({ color: new THREE.Color(1.4, 1.5, 1.6), toneMapped: false });
        this.windowMats.push(wm);
        plane(3.6, 2.2, wm, sx, 1.75, hd - 0.02, Math.PI);
        box(0.08, 2.4, 0.1, darkM, sx + 1.85, 0.6, hd - 0.05);
      }
      box(w, 0.08, 0.12, darkM, 0, 0.62, hd - 0.06);
      box(w, 0.08, 0.12, darkM, 0, 2.86, hd - 0.06);
      {
        const wm = basic({ color: new THREE.Color(1.4, 1.5, 1.6), toneMapped: false });
        this.windowMats.push(wm);
        plane(4.0, 2.0, wm, -hw + 0.02, 1.75, 1.0, Math.PI / 2);
      }
      // Schreibtisch-Inseln: je zwei Plätze gegenüber
      const deskM = mat(pick(['#e9e6df', '#cfd6dc', '#d8c3a5'], '#e9e6df', 21), 0.45);
      const chairM = fabric(pick(['#2b3448', '#3a3d42', '#4a2b3a', '#2f4a3a'], '#2b3448', 23));
      const workDesk = (x: number, zDesk: number, dir: 1 | -1) => {
        rbox(1.4, 0.04, 0.72, deskM, x, 0.72, zDesk, false, 0.01);
        for (const lx of [-0.66, 0.66]) box(0.04, 0.72, 0.64, steelM, x + lx, 0, zDesk);
        solid(x - 0.7, zDesk - 0.36, x + 0.7, zDesk + 0.36);
        screen(0.55, 0.32, x, 1.05, zDesk + dir * 0.2, dir > 0 ? Math.PI : 0);
        box(0.06, 0.25, 0.06, darkM, x, 0.76, zDesk + dir * 0.24);
        box(0.45, 0.02, 0.15, darkM, x, 0.76, zDesk - dir * 0.08);
        if (R() < 0.6) cyl(0.04, 0.035, 0.1, mat(['#ffffff', '#e63946', '#2a9d8f'][Math.floor(R() * 3)], 0.6), x + 0.45, 0.76, zDesk - dir * 0.12, 10, false);
        chair(x, zDesk - dir * 0.66, dir > 0 ? 0 : Math.PI, chairM, false);
        staffSpots.push({ x, z: zDesk - dir * 0.66, yaw: dir > 0 ? 0 : Math.PI, sit: seats.length - 1 });
      };
      const rows = [-1.0, 2.6];
      // abwechselnd verteilen, damit bei wenig Personal nicht alle an einem Tisch sitzen
      const order: [number, number, 1 | -1][] = [];
      for (const cz of rows) for (const cx of [-5.4, -2.4, 0.6]) for (const sx of [-0.72, 0.72]) {
        order.push([cx + sx, cz - 0.38, 1], [cx + sx, cz + 0.38, -1]);
      }
      order.sort((a, b) => hashStr(`${a[0]}|${a[1]}`) - hashStr(`${b[0]}|${b[1]}`));
      for (const [x, z, dir] of order) workDesk(x, z, dir);
      for (const cz of rows) for (const cx of [-5.4, -2.4, 0.6]) box(2.8, 0.35, 0.03, fabric('#5a6a7a'), cx, 0.74, cz);
      // Besprechungsraum hinter Glas
      const gx = 3.4, gz = 0.4;
      add(new THREE.BoxGeometry(0.04, 2.7, -1.6 + hd), glassM, gx, 1.35, (-hd + -1.6) / 2, false);
      solid(gx - 0.05, -hd, gx + 0.05, -1.6);
      add(new THREE.BoxGeometry(0.04, 2.7, gz - -0.6), glassM, gx, 1.35, (-0.6 + gz) / 2, false);
      solid(gx - 0.05, -0.6, gx + 0.05, gz);
      box(0.06, 0.08, hd + gz, steelM, gx, 2.7, (-hd + gz) / 2);
      add(new THREE.BoxGeometry(hw - gx, 2.7, 0.04), glassM, (gx + hw) / 2, 1.35, gz, false);
      solid(gx, gz - 0.05, hw, gz + 0.05);
      box(hw - gx, 0.08, 0.06, steelM, (gx + hw) / 2, 2.7, gz);
      rbox(2.6, 0.05, 1.1, woodM, 5.9, 0.72, -2.6, false, 0.02);
      for (const lx of [-1.1, 1.1]) box(0.08, 0.72, 0.9, darkM, 5.9 + lx, 0, -2.6);
      solid(4.6, -3.15, 7.2, -2.05);
      for (const x of [5.0, 5.9, 6.8]) { chair(x, -3.5, 0, chairM); chair(x, -1.7, Math.PI, chairM); }
      screen(1.6, 0.9, hw - 0.06, 1.6, -2.6, -Math.PI / 2);
      plane(1.8, 1.0, whiteM, 5.9, 1.6, -hd + 0.03);
      browse.push({ x: 4.6, z: -0.9, yaw: Math.PI / 2 });
      // Teeküche
      rbox(0.65, 0.92, 2.6, whiteM, hw - 0.33, 0, 3.4, true, 0.02);
      box(0.68, 0.04, 2.64, darkM, hw - 0.33, 0.92, 3.4);
      rbox(0.4, 0.45, 0.4, steelM, hw - 0.35, 0.96, 2.6, false, 0.03);
      rbox(0.7, 1.9, 0.7, steelM, hw - 0.36, 0, 1.4, true, 0.03);
      cyl(0.4, 0.4, 0.04, whiteM, 5.4, 1.05, 3.2);
      cyl(0.04, 0.05, 1.05, steelM, 5.4, 0, 3.2, 8, false);
      solid(5.0, 2.8, 5.8, 3.6);
      stand(5.4, 3.85, Math.PI, 'talk'); stand(4.85, 3.0, Math.PI / 2, 'phone');
      browse.push({ x: hw - 1.1, z: 2.6, yaw: -Math.PI / 2 }, { x: 4.9, z: 3.5, yaw: Math.PI / 2 });
      // Drucker, Pflanzen, Licht
      rbox(0.6, 1.0, 0.5, whiteM, -hw + 0.45, 0, -hd + 0.45, true, 0.03);
      browse.push({ x: -hw + 1.2, z: -hd + 1.0, yaw: -Math.PI / 2 }, { x: -1.6, z: -hd + 1.4, yaw: Math.PI });
      plant(-hw + 0.5, hd - 0.5, 1.2); plant(2.9, hd - 0.5, 1.2); plant(-hw + 0.5, -0.6);
      for (const x of [-5.4, -2.4, 0.6]) for (const z of [-1.0, 2.6]) box(2.2, 0.03, 0.6, basic({ color: new THREE.Color(3, 3, 2.9) }), x, h - 0.04, z);
      walkZ = 0.8;
    } else if (upper) {
      // ------------------------------------------------ Obergeschoss im Wohnhaus
      staffTitle = 'Bewohner';
      const sx0 = hw - 1.1, sx1 = hw - 0.05, sz0 = 0.3, sz1 = hd - 1.1;
      this.spawn.set(O.x + (sx0 + sx1) / 2, 0, O.z + sz0 - 0.6);
      this.spawnHeading = Math.PI;
      this.points.push({ kind: 'stairs', pos: new THREE.Vector3(O.x + (sx0 + sx1) / 2, 0, O.z + sz0 - 0.45) });
      // Treppenloch mit Geländer
      add(new THREE.PlaneGeometry(sx1 - sx0, sz1 - sz0).rotateX(-Math.PI / 2), blackM, (sx0 + sx1) / 2, 0.01, (sz0 + sz1) / 2, false);
      for (let z = sz0 + 0.3; z < sz1; z += 0.45) cyl(0.02, 0.02, 0.9, whiteM, sx0, 0, z, 6, false);
      box(0.06, 0.05, sz1 - sz0, woodM, sx0, 0.9, (sz0 + sz1) / 2);
      box(sx1 - sx0, 0.05, 0.06, woodM, (sx0 + sx1) / 2, 0.9, sz1);
      solid(sx0 - 0.05, sz0 + 0.2, sx1, sz1 + 0.05);
      // Wände: Schlafzimmer (West), Bad (Nordost), Flur mit Kinderecke
      partWall(-0.6, -hd, -0.6, hd, 0.3, 1.2);
      partWall(-0.6, -1.0, hw, -1.0, 0.1, 1.0);
      // Schlafzimmer
      bed(-hw + 1.15, -0.3, 2.1, 1.7, -1, pick(['#8c2f39', '#2a4a6a', '#6a7d5a', '#d9a441'], '#8c2f39', 25));
      for (const s of [-1.1, 1.1]) {
        rbox(0.45, 0.5, 0.4, woodM, -hw + 0.3, 0, -0.3 + s, true, 0.02);
        cyl(0.05, 0.07, 0.25, goldM, -hw + 0.3, 0.5, -0.3 + s, 10, false);
        add(new THREE.ConeGeometry(0.15, 0.18, 12, 1, true), fabric('#f2e6c8'), -hw + 0.3, 0.86, -0.3 + s, false);
      }
      rbox(1.8, 2.1, 0.6, pick([woodM, whiteM], woodM, 27), -hw + 1.6, 0, -hd + 0.32, true, 0.02);
      box(0.02, 1.9, 0.02, darkM, -hw + 1.6, 0.1, -hd + 0.63);
      rug(-hw + 1.6, 1.4, 2.2, 1.4, pick(['#b8a48a', '#7a5a6a', '#5a6a8a'], '#b8a48a', 29));
      art(-hw + 0.03, 1.7, -0.3, Math.PI / 2, '#5a6a8a', 1.2, 0.7);
      rbox(1.0, 0.8, 0.45, woodM, -1.4, 0, hd - 0.25, true, 0.02);
      chair(-1.4, hd - 0.85, 0, fabric('#b8a48a'));
      // Bad
      const bt = tex(tileTexture('#e8eef0'));
      bt.repeat.set((hw + 0.6) / 0.6, (hd - 1.0) / 0.6);
      add(new THREE.PlaneGeometry(hw + 0.6, hd - 1.0).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: bt, roughness: 0.25 }), (hw - 0.6) / 2, 0.006, (-hd - 1.0) / 2, false);
      rbox(1.7, 0.55, 0.75, whiteM, 0.4, 0, -hd + 0.4, true, 0.08);
      add(new THREE.PlaneGeometry(1.5, 0.55).rotateX(-Math.PI / 2), mat('#8ecae6', 0.05), 0.4, 0.5, -hd + 0.4, false);
      rbox(0.4, 0.42, 0.55, whiteM, hw - 0.5, 0, -hd + 0.35, true, 0.08);
      rbox(0.42, 0.4, 0.18, whiteM, hw - 0.5, 0.42, -hd + 0.1, false, 0.04);
      rbox(0.6, 0.85, 0.45, whiteM, hw - 0.25, 0, -1.65, true, 0.04);
      plane(0.6, 0.8, mat('#cfe3ee', 0.02, 0.9), hw - 0.03, 1.5, -1.65, -Math.PI / 2);
      cyl(0.015, 0.015, 0.7, steelM, 1.9, 1.2, -hd + 0.05, 6, false).rotation.z = Math.PI / 2;
      add(new THREE.BoxGeometry(0.6, 0.5, 0.03), fabric('#e07a9a'), 1.9, 0.95, -hd + 0.06, false);
      {
        const wm = basic({ color: new THREE.Color(1.4, 1.5, 1.6), toneMapped: false });
        this.windowMats.push(wm);
        plane(0.9, 0.6, wm, 2.6, 1.9, -hd + 0.02);
      }
      // Kinderecke im Flur
      bed(0.7, hd - 0.55, 1.9, 0.9, -1, pick(['#8ecae6', '#f4a261', '#90be6d'], '#8ecae6', 31));
      rbox(1.1, 0.74, 0.55, lightWoodM, 2.4, 0, hd - 0.35, true, 0.02);
      chair(2.4, hd - 1.0, 0, fabric('#e63946'));
      staffSpots.push({ x: 2.4, z: hd - 1.0, yaw: 0, sit: seats.length - 1 });
      rug(1.2, 1.5, 1.8, 1.2, '#8ecae6');
      for (let i = 0; i < 6; i++) balls.push([0.5 + R() * 1.4, 0.1, 1.1 + R() * 0.8, 0.1, 0.1, 0.1, ['#e63946', '#f1c453', '#2a9d8f', '#457b9d'][i % 4]]);
      plant(-0.25, -0.6, 0.8);
    } else switch (type) {
      case 'cafe': {
        counter(2, -1.9, 5, rural ? woodM : mat('#3d5a4a', 0.5), lightWoodM);
        rbox(5, 0.9, 0.5, woodM, 2, 0, -hd + 0.25, true);
        // Siebträgermaschine, Mühle, Vitrine
        rbox(0.7, 0.42, 0.45, steelM, 3.6, 1.07, -2.1, false, 0.04);
        cyl(0.06, 0.08, 0.35, blackM, 2.9, 1.07, -2.1, 10);
        rbox(1.4, 0.36, 0.5, glassM, 0.8, 1.07, -1.8, false, 0.02);
        for (let i = 0; i < 6; i++) add(new THREE.SphereGeometry(0.06, 8, 6), mat(['#c98b4a', '#e8c27a', '#7a3e1c'][i % 3], 0.7), 0.3 + i * 0.2, 1.15, -1.8, false);
        register(-0.2, -2.0);
        plane(2.4, 1.5, basic({ map: tex(menuTexture(door.name, ['Espresso|2,50 $', 'Cappuccino|3,80 $', 'Flat White|4,20 $', 'Croissant|2,90 $'])) }), 2, 2.15, -hd + 0.03);
        for (const [x, z] of [[-3.6, -2.4], [-3.6, 0.4], [3.8, 1.6]] as const) table(x, z, true, 2, rural ? woodM : whiteM, rural ? woodM : mat('#2f3b33', 0.5));
        table(-1.4, -1.2, true, 2, whiteM, woodM);
        // Fensterbank mit Hockern
        rbox(2.6, 0.05, 0.4, lightWoodM, -3.6, 1.02, hd - 0.3, false, 0.01);
        for (const x of [-4.4, -3.6, -2.8]) stool(x, hd - 0.85, 0);
        for (const x of [-1.5, 2.2, 4.2]) pendant(x, -1.0, '#2f3b33');
        plant(-hw + 0.45, -hd + 0.45); plant(hw - 0.45, hd - 0.5, 0.9);
        art(-hw + 0.03, 1.8, -1.0, Math.PI / 2, '#3d7a5a');
        staff(2.6, -2.75); desk(2, -1.0);
        stand(0.9, -0.7, Math.PI, 'phone');
        browse.push({ x: 0.9, z: -0.8, yaw: Math.PI }, { x: -2.4, z: 2.0, yaw: Math.PI }, { x: 2.6, z: 0.2, yaw: -Math.PI / 2 });
        break;
      }
      case 'bar': {
        counter(-0.75, -2.5, 6.5, woodM, mat('#2a1a12', 0.3, 0.1), 1.08);
        // Rückbuffet mit beleuchteten Flaschen
        rbox(6.5, 0.95, 0.5, woodM, -0.75, 0, -hd + 0.25, true);
        for (let l = 0; l < 3; l++) {
          box(6.3, 0.03, 0.28, glassM, -0.75, 1.3 + l * 0.42, -hd + 0.15);
          for (let x = -3.9; x < 2.3; x += 0.13) bottles.push([x, 1.33 + l * 0.42, -hd + 0.15, 0.035, 0.24 + R() * 0.08, 0.035, ['#3a7d44', '#8a4a1c', '#d8d8e8', '#b3121f', '#e6b84a', '#2a4a8a'][Math.floor(R() * 6)]]);
        }
        box(6.4, 0.03, 0.03, basic({ color: new THREE.Color(2.4, 0.6, 2.0), toneMapped: false }), -0.75, 1.27, -hd + 0.05);
        backSign(-0.75, 2.85, 4.4);
        for (const x of [-3.6, -2.5, -1.4, -0.3, 0.8]) stool(x, -1.65, Math.PI);
        // Billardtisch
        rbox(1.4, 0.78, 2.5, woodM, 3.9, 0, 0.6, true, 0.04);
        rbox(1.2, 0.03, 2.3, mat('#1f6b3a', 0.9), 3.9, 0.78, 0.6, false, 0.01);
        for (let i = 0; i < 9; i++) balls.push([3.5 + R() * 0.8, 0.85, 0.0 + R() * 1.4, 0.028, 0.028, 0.028, ['#f6f6f2', '#e6b84a', '#2a4a8a', '#b3121f', '#6a4c93', '#e06a2a', '#1f6b3a', '#7a2a1a', '#111111'][i]]);
        add(new THREE.BoxGeometry(0.35, 0.2, 1.4).translate(0, 0, 0), mat('#2a2a2a', 0.6), 3.9, h - 0.6, 0.6, false);
        add(new THREE.BoxGeometry(0.3, 0.02, 1.3), basic({ color: new THREE.Color(2.6, 2.4, 1.8) }), 3.9, h - 0.71, 0.6, false);
        // Jukebox
        rbox(0.8, 1.5, 0.55, mat('#6a2a1a', 0.4, 0.3), hw - 0.45, 0, -hd + 0.9, true, 0.2).rotation.y = -Math.PI / 2;
        const jm = basic({ color: new THREE.Color(2.5, 1.2, 0.5) });
        this.screens.push(jm);
        plane(0.5, 0.6, jm, hw - 0.73, 1.0, -hd + 0.9, -Math.PI / 2);
        table(-4.2, 1.2, true, 2, darkM, fabric('#5a1f3a'));
        table(-1.6, 2.4, true, 2, darkM, fabric('#5a1f3a'));
        // Sitzecke an der Westwand
        sofa(-hw + 0.5, -1.0, 2.0, Math.PI / 2, '#5a1f3a');
        for (const [x, z] of [[-4, 0], [0, 0.5], [3.9, 2.6]] as const) pendant(x, z, '#5a1f3a');
        art(-hw + 0.03, 1.9, 2.4, Math.PI / 2, '#8a2be2');
        staff(-0.6, -3.25); desk(2.3, -1.6);
        stand(2.4, 2.8, -2.4, 'talk'); stand(1.8, 3.4, 0.7, 'talk'); stand(hw - 1.4, -hd + 1.0, Math.PI / 2, 'dance');
        browse.push({ x: 2.6, z: -0.4, yaw: Math.PI / 2 }, { x: 2.8, z: 1.6, yaw: Math.PI / 2 }, { x: -2.8, z: 0.2, yaw: Math.PI });
        break;
      }
      case 'diner': {
        counter(1.3, -2.3, 5.4, whiteM, mat('#c8283c', 0.3, 0.2));
        rbox(5.4, 0.9, 0.55, steelM, 1.3, 0, -hd + 0.3, true);
        // Durchreiche zur Küche, Zapfhähne, Kuchenglocke
        box(3.0, 0.7, 0.05, blackM, 1.3, 1.6, -hd + 0.02);
        box(3.2, 0.06, 0.3, steelM, 1.3, 1.6, -hd + 0.15);
        cyl(0.2, 0.22, 0.03, steelM, 3.3, 1.07, -2.3, 16, false);
        add(new THREE.SphereGeometry(0.2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), glassM, 3.3, 1.1, -2.3, false);
        register(-1.0, -2.4);
        for (const x of [-0.1, 1.0, 2.1, 3.2]) stool(x, -1.45, Math.PI);
        // Sitznischen an West- und Ostwand
        const booth = (bx: number, bz: number) => {
          rbox(0.8, 0.05, 1.2, mat('#e8e2d0', 0.3), bx, 0.72, bz, false, 0.02);
          box(0.08, 0.72, 0.08, steelM, bx, 0, bz);
          solid(bx - 0.4, bz - 0.6, bx + 0.4, bz + 0.6);
          for (const s of [-1, 1]) {
            rbox(0.55, 0.45, 1.2, fabric('#c8283c'), bx + s * 0.72, 0, bz, false, 0.05);
            rbox(0.15, 1.1, 1.2, fabric('#c8283c'), bx + s * 1.05, 0, bz, false, 0.05);
            solid(bx + s * 0.45, bz - 0.6, bx + s * 1.12, bz + 0.6);
            for (const oz of [-0.3, 0.3]) seats.push({ x: bx + s * 0.72, z: bz + oz, y: 0.5, yaw: s > 0 ? -Math.PI / 2 : Math.PI / 2, free: true });
          }
          cyl(0.04, 0.04, 0.12, mat('#e63946', 0.4), bx, 0.77, bz - 0.2, 8, false);
          cyl(0.04, 0.04, 0.12, mat('#f1c453', 0.4), bx, 0.77, bz - 0.05, 8, false);
        };
        for (const bz of [-0.6, 1.9]) { booth(-hw + 1.25, bz); booth(hw - 1.25, bz); }
        backSign(-3.6, 2.6, 3.4);
        for (const x of [-3.5, 0, 3.5]) pendant(x, 0.6, '#c8283c');
        plant(-1.6, hd - 0.5, 0.8);
        staff(1.6, -3.15); desk(-1.2, -1.5);
        staff(-0.2, 0.6, Math.PI);
        browse.push({ x: -2.2, z: -0.6, yaw: -Math.PI / 2 }, { x: -2.2, z: 1.9, yaw: -Math.PI / 2 }, { x: 2.2, z: 1.9, yaw: Math.PI / 2 }, { x: 2.2, z: -0.6, yaw: Math.PI / 2 }, { x: 0.4, z: -0.8, yaw: Math.PI });
        break;
      }
      case 'boutique': {
        counter(-3.3, -2.7, 2.4, mat('#f1ebe4', 0.3), goldM);
        register(-3.0, -2.8);
        const rail = (x: number, z: number, len: number, alongZ: boolean) => {
          const [lx, lz] = alongZ ? [0, len / 2] : [len / 2, 0];
          for (const s of [-1, 1]) cyl(0.015, 0.015, 1.55, steelM, x + s * lx, 0, z + s * lz, 8, false);
          const r = add(new THREE.CylinderGeometry(0.012, 0.012, len, 8), steelM, x, 1.5, z, false);
          r.rotation.z = alongZ ? 0 : Math.PI / 2;
          if (alongZ) r.rotation.x = Math.PI / 2;
          const pal = ['#e8d5c4', '#2b2b30', '#c2185b', '#457b9d', '#f4a261', '#ffffff', '#6a994e', '#d4a373'];
          for (let o = -len / 2 + 0.1; o < len / 2 - 0.05; o += 0.1) {
            const c = pal[Math.floor(R() * pal.length)];
            const gl = 0.55 + R() * 0.35;
            boxes.push(alongZ ? [x, 1.48 - gl, z + o, 0.45, gl, 0.03, c] : [x + o, 1.48 - gl, z, 0.03, gl, 0.45, c]);
          }
          solid(x - (alongZ ? 0.3 : len / 2), z - (alongZ ? len / 2 : 0.3), x + (alongZ ? 0.3 : len / 2), z + (alongZ ? len / 2 : 0.3));
          browse.push(alongZ ? { x: x - 0.75, z, yaw: Math.PI / 2 } : { x, z: z + 0.75, yaw: Math.PI });
        };
        rail(-2.4, 0.6, 2.2, false); rail(0.4, -1.9, 2.2, false); rail(3.9, -0.2, 2.0, true);
        // Tisch mit gefalteten Shirts
        rbox(1.2, 0.8, 0.7, lightWoodM, 1.8, 0, 1.0, true, 0.02);
        for (let i = 0; i < 6; i++) for (let k = 0; k < 3; k++) boxes.push([1.4 + (i % 3) * 0.38, 0.8 + k * 0.05, 0.82 + Math.floor(i / 3) * 0.34, 0.3, 0.045, 0.26, ['#e8d5c4', '#457b9d', '#c2185b', '#2b2b30'][(i + k) % 4]]);
        browse.push({ x: 1.8, z: 1.75, yaw: Math.PI });
        // Schaufensterpuppen
        const dummy = (x: number, z: number, c: string) => {
          const pm = mat('#f3efe8', 0.35);
          cyl(0.2, 0.22, 0.03, steelM, x, 0, z, 14, false);
          cyl(0.015, 0.015, 0.9, steelM, x, 0, z, 6, false);
          add(new THREE.CapsuleGeometry(0.16, 0.5, 4, 12), mat(c, 0.85), x, 1.2, z);
          add(new THREE.SphereGeometry(0.11, 12, 10), pm, x, 1.66, z);
          solid(x - 0.25, z - 0.25, x + 0.25, z + 0.25);
        };
        dummy(hw - 0.6, hd - 0.7, '#c2185b'); dummy(-hw + 0.6, hd - 0.7, '#457b9d');
        // Spiegel und Umkleiden
        const mirror = new THREE.MeshStandardMaterial({ color: '#dfe6ea', roughness: 0.02, metalness: 1, envMapIntensity: 2 });
        this.disposables.push(mirror);
        plane(1.0, 2.0, mirror, -hw + 0.03, 1.1, -0.6, Math.PI / 2);
        const curM = fabric('#d4a373');
        curM.side = THREE.DoubleSide;
        for (const cx of [2.6, 4.0]) {
          box(0.04, 2.3, 1.3, whiteM, cx - 0.7, 0, -hd + 0.65);
          const cg = new THREE.PlaneGeometry(1.3, 2.0, 14, 1);
          const cp = cg.attributes.position as THREE.BufferAttribute;
          for (let k = 0; k < cp.count; k++) cp.setZ(k, Math.sin(cp.getX(k) * 20) * 0.03);
          cg.computeVertexNormals();
          add(cg, curM, cx, 1.15, -hd + 1.3, false);
        }
        box(0.04, 2.3, 1.3, whiteM, 4.7, 0, -hd + 0.65);
        solid(1.9, -hd, hw, -hd + 1.3);
        backSign(-1.2, 2.7, 3.2);
        for (const [x, z] of [[-2, -0.5], [2, -0.5], [0, 2]] as const) pendant(x, z, '#d4a373');
        plant(-hw + 0.45, -hd + 0.45);
        staff(-3.3, -3.4); desk(-3.3, -1.9);
        staff(0.6, 0.2, Math.PI);
        break;
      }
      case 'florist': {
        counter(2.0, -2.2, 2.8, woodM, lightWoodM);
        register(2.8, -2.3);
        // Stufenregal mit Eimern
        const flowerCols = ['#e63946', '#ffb3c6', '#f1c453', '#ffffff', '#9d4edd', '#ff7b00', '#ff4d6d'];
        for (let tier = 0; tier < 3; tier++) {
          const tx = -hw + 0.4 + tier * 0.45, ty = 0.6 - tier * 0.25;
          box(0.45, ty, 4.6, woodM, tx, 0, -0.2);
          for (let z = -2.3; z < 2.0; z += 0.5) {
            cyl(0.14, 0.12, 0.3, steelM, tx, ty, z, 12, false);
            const c = flowerCols[Math.floor(R() * flowerCols.length)];
            for (let k = 0; k < 7; k++) balls.push([tx + (R() - 0.5) * 0.22, ty + 0.45 + R() * 0.15, z + (R() - 0.5) * 0.22, 0.06, 0.06, 0.06, k < 5 ? c : '#3f7d3a']);
          }
        }
        solid(-hw, -2.6, -hw + 1.6, 2.2);
        // Mitteltisch mit Sträußen
        rbox(1.6, 0.8, 0.9, woodM, -0.6, 0, 0.0, true, 0.02);
        for (let i = 0; i < 5; i++) {
          const x = -1.2 + i * 0.3;
          cyl(0.07, 0.06, 0.22, glassM, x, 0.8, 0.0, 10, false);
          for (let k = 0; k < 6; k++) balls.push([x + (R() - 0.5) * 0.15, 1.12 + R() * 0.12, (R() - 0.5) * 0.15, 0.05, 0.05, 0.05, flowerCols[(i + k) % flowerCols.length]]);
        }
        // Hängepflanzen
        for (const [x, z] of [[-1.5, -1.8], [0.5, -0.5], [1.5, 1.2], [-2.0, 1.8]] as const) {
          cyl(0.005, 0.005, 0.6, darkM, x, h - 0.6, z, 4, false);
          cyl(0.16, 0.12, 0.18, mat('#c96f4a', 0.7), x, h - 0.78, z, 10, false);
          for (let k = 0; k < 7; k++) add(new THREE.SphereGeometry(0.09, 8, 6), mat('#3f7d3a', 0.85), x + Math.cos(k) * 0.14, h - 0.6 - k * 0.05, z + Math.sin(k * 1.7) * 0.14);
        }
        plant(hw - 0.5, -hd + 0.5, 1.2); plant(hw - 0.5, 0.8); plant(hw - 0.5, hd - 0.6, 0.8);
        backSign(-1.0, 2.5, 2.8);
        staff(2.0, -2.9); desk(2.0, -1.35);
        browse.push({ x: -2.3, z: -1.5, yaw: -Math.PI / 2 }, { x: -2.3, z: 1.0, yaw: -Math.PI / 2 }, { x: -0.6, z: 0.85, yaw: Math.PI }, { x: hw - 1.3, z: 0.8, yaw: Math.PI / 2 });
        break;
      }
      case 'market':
      case 'liquor': {
        const liquor = type === 'liquor';
        // Kühlwand
        const fx0 = -hw + 0.2, fx1 = 2.6;
        rbox(fx1 - fx0, 2.2, 0.75, whiteM, (fx0 + fx1) / 2, 0, -hd + 0.4, true, 0.01);
        const glowM = basic({ color: new THREE.Color(1.6, 1.8, 2.0), toneMapped: false });
        for (let x = fx0 + 0.55; x < fx1; x += 1.05) {
          plane(0.95, 1.8, glowM, x, 1.1, -hd + 0.78);
          for (let l = 0; l < 4; l++) for (let k = 0; k < 6; k++) bottles.push([x - 0.38 + k * 0.15, 0.32 + l * 0.42, -hd + 0.7, 0.035, 0.2 + (k % 2) * 0.05, 0.035, ['#e63946', '#2a9d8f', '#f1c453', '#8ecae6', '#3a7d44', '#8a4a1c'][(k + l) % 6]]);
          add(new THREE.BoxGeometry(0.95, 1.85, 0.02), glassM, x, 1.1, -hd + 0.8, false);
          box(0.03, 0.4, 0.04, steelM, x + 0.4, 0.9, -hd + 0.82);
        }
        browse.push({ x: -3.6, z: -hd + 1.6, yaw: Math.PI }, { x: -1.0, z: -hd + 1.6, yaw: Math.PI }, { x: 1.6, z: -hd + 1.6, yaw: Math.PI });
        gondola(-3.4, -2.6, 1.0, liquor, liquor ? ['#3a7d44', '#8a4a1c', '#d8d8e8', '#b3121f', '#e6b84a', '#2a4a8a'] : undefined);
        gondola(-0.8, -2.6, 1.0, liquor && R() < 0.5);
        walkZ = 2.0;
        // Kasse
        counter(3.8, 1.8, 2.6, accentM, darkM);
        register(3.4, 1.75);
        for (let i = 0; i < 12; i++) boxes.push([4.2 + (i % 4) * 0.14, 1.07, 1.65 + Math.floor(i / 4) * 0.12, 0.1, 0.08, 0.1, ['#f1c453', '#e63946', '#2a9d8f'][i % 3]]);
        // Rückregal hinter der Kasse (Zigaretten/Spirituosen)
        wallShelf(2.8, 5.6, -0.2, 5, liquor ? 'bottle' : 'box');
        wallShelf(hw - 0.25 - 2.6, hw - 0.25, -hd + 0.25, 5, liquor ? 'bottle' : 'box');
        backSign(-1.2, 2.85, 4.0);
        // Werbeaufsteller, Zeitungen
        rbox(0.6, 1.0, 0.4, mat('#f1c453', 0.5), 1.6, 0, hd - 0.6, true, 0.03);
        for (let i = 0; i < 6; i++) boxes.push([1.4 + (i % 3) * 0.2, 1.0, hd - 0.7 + Math.floor(i / 3) * 0.16, 0.18, 0.02, 0.14, ['#ffffff', '#e63946', '#457b9d'][i % 3]]);
        // Deckenleuchten in Reihen
        for (const x of [-3.4, -0.8, 2.4]) for (const z of [-2, 1]) {
          box(1.2, 0.04, 0.25, basic({ color: new THREE.Color(2, 2, 1.95) }), x, h - 0.06, z);
        }
        staff(3.8, 1.0); desk(3.8, 2.75);
        break;
      }
      case 'barber': {
        for (const [i, x] of [-3.2, -0.6, 2.0].entries()) {
          // Spiegel mit Ablage, Barbierstuhl
          const mirror = new THREE.MeshStandardMaterial({ color: '#c8d4dc', roughness: 0.12, metalness: 0.7, envMapIntensity: 2.2 });
          this.disposables.push(mirror);
          box(1.2, 1.3, 0.04, blackM, x, 1.0, -hd + 0.03);
          plane(1.1, 1.2, mirror, x, 1.65, -hd + 0.06);
          rbox(1.3, 0.05, 0.35, whiteM, x, 0.95, -hd + 0.2, false, 0.01);
          for (let k = 0; k < 4; k++) bottles.push([x - 0.45 + k * 0.12, 1.0, -hd + 0.2, 0.03, 0.14, 0.03, ['#e63946', '#457b9d', '#f1c453', '#2a9d8f'][(k + i) % 4]]);
          cyl(0.3, 0.32, 0.06, steelM, x, 0, -hd + 1.3, 16, false);
          cyl(0.06, 0.06, 0.45, steelM, x, 0.06, -hd + 1.3, 8, false);
          rbox(0.6, 0.14, 0.55, mat('#1d1d22', 0.4, 0.2), x, 0.5, -hd + 1.3, false, 0.05);
          rbox(0.58, 0.7, 0.1, mat('#1d1d22', 0.4, 0.2), x, 0.62, -hd + 1.55, false, 0.05);
          for (const s of [-1, 1]) rbox(0.08, 0.08, 0.45, steelM, x + s * 0.32, 0.75, -hd + 1.3, false, 0.02);
          solid(x - 0.35, -hd + 0.95, x + 0.35, -hd + 1.65);
          seats.push({ x, z: -hd + 1.32, y: 0.62, yaw: Math.PI, free: false });
          staff(x + 0.45, -hd + 2.05, Math.PI + 0.4);
        }
        // Wartebank, Kasse, Friseurstab
        sofa(-hw + 0.5, 1.2, 2.4, Math.PI / 2, '#1d3557');
        rbox(0.6, 0.45, 0.6, lightWoodM, -hw + 1.4, 0, 1.2, true, 0.03);
        for (let i = 0; i < 3; i++) boxes.push([-hw + 1.25 + i * 0.12, 0.45, 1.1 + i * 0.05, 0.22, 0.01, 0.3, ['#e63946', '#f1c453', '#457b9d'][i]]);
        counter(3.6, 1.0, 1.6, whiteM, darkM);
        register(3.9, 0.95);
        const pole = add(new THREE.CylinderGeometry(0.09, 0.09, 0.9, 16), basic({ map: tex(labelTexture('/ / / / / /', '#b3121f', '#ffffff', 256, 128)) }), hw - 0.2, 2.0, hd - 0.3, false);
        this.spinners.push(pole);
        backSign(2.0, 2.85, 2.6);
        art(hw - 0.03, 1.8, -1.0, -Math.PI / 2, '#1d3557');
        desk(3.6, 1.9);
        browse.push({ x: 0.7, z: -1.5, yaw: Math.PI }, { x: 2.4, z: 0.4, yaw: -Math.PI / 2 }, { x: -2.6, z: 2.4, yaw: Math.PI });
        break;
      }
      case 'laundry': {
        const machine = (x: number, z: number, y: number, ry: number) => {
          const g = new THREE.Group();
          g.position.set(x, y, z);
          g.rotation.y = ry;
          const body = new THREE.Mesh(new RoundedBoxGeometry(0.68, 0.85, 0.65, 2, 0.04), whiteM);
          body.position.y = 0.425;
          body.castShadow = true;
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.035, 8, 24), steelM);
          ring.position.set(0, 0.42, 0.33);
          const drum = new THREE.Mesh(new THREE.CircleGeometry(0.19, 20), mat(['#7aa6c2', '#c2185b', '#f1c453', '#2a9d8f', '#ffffff'][Math.floor(R() * 5)], 0.8));
          drum.position.set(0, 0.42, 0.315);
          const pane = new THREE.Mesh(new THREE.CircleGeometry(0.2, 20), glassM);
          pane.position.set(0, 0.42, 0.34);
          const panel = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.02), darkM);
          panel.position.set(0, 0.76, 0.33);
          g.add(body, ring, drum, pane, panel);
          this.disposables.push(body.geometry, ring.geometry, drum.geometry, pane.geometry, panel.geometry);
          if (R() < 0.6) this.spinners.push(drum);
          this.furn.add(g);
        };
        for (let x = -hw + 0.45; x < 1.6; x += 0.72) machine(x, -hd + 0.35, 0, 0);
        solid(-hw, -hd, 1.6, -hd + 0.7);
        for (let z = -hd + 0.5; z < 0.6; z += 0.72) { machine(hw - 0.35, z, 0, -Math.PI / 2); machine(hw - 0.35, z, 0.86, -Math.PI / 2); }
        solid(hw - 0.7, -hd, hw, 0.6);
        rbox(2.4, 0.85, 0.8, lightWoodM, -1.4, 0, -0.6, true, 0.02);
        for (let i = 0; i < 5; i++) boxes.push([-2.3 + i * 0.45, 0.85, -0.6, 0.35, 0.06 + R() * 0.08, 0.3, ['#ffffff', '#8ecae6', '#ffb3c6', '#f1c453'][i % 4]]);
        // Sitzreihe in der Mitte, Rücken an Rücken
        for (const z of [1.0]) for (let i = 0; i < 3; i++) chair(-3.6 + i * 0.6, z, Math.PI, mat('#38a3c7', 0.5));
        solid(-4.0, 0.7, -2.0, 1.3);
        counter(2.8, 2.0, 1.4, accentM, darkM);
        // Waschmittelautomat
        rbox(0.7, 1.7, 0.5, mat('#e63946', 0.5), -hw + 0.45, 0, 2.6, true, 0.03).rotation.y = Math.PI / 2;
        const vm = basic({ color: new THREE.Color(1.6, 1.7, 1.8) });
        plane(0.4, 0.6, vm, -hw + 0.72, 1.2, 2.6, Math.PI / 2);
        backSign(-1.0, 2.6, 3.0);
        staff(2.8, 1.25); desk(2.8, 2.85);
        browse.push({ x: -3.0, z: -2.8, yaw: Math.PI }, { x: -0.8, z: -2.8, yaw: Math.PI }, { x: hw - 1.4, z: -1.6, yaw: Math.PI / 2 }, { x: -1.4, z: 0.15, yaw: Math.PI });
        break;
      }
      case 'pharmacy': {
        counter(0, -2.0, 4.2, whiteM, mat('#1f9d55', 0.4));
        register(1.2, -2.05);
        wallShelf(-3.0, 3.0, -hd + 0.25, 6, 'box', ['#ffffff', '#e8f5ee', '#1f9d55', '#e63946', '#8ecae6', '#f1c453']);
        gondola(3.2, -0.6, 1.6, false, ['#ffffff', '#e8f5ee', '#8ecae6', '#ffb3c6', '#f1c453']);
        // grünes Kreuz
        const cm = basic({ color: new THREE.Color(0.4, 2.2, 0.9), toneMapped: false });
        plane(0.8, 0.26, cm, -3.6, 2.5, -hd + 0.03);
        plane(0.26, 0.8, cm, -3.6, 2.5, -hd + 0.031);
        backSign(1.0, 2.7, 3.0);
        for (let i = 0; i < 3; i++) chair(-hw + 0.5, 0.4 + i * 0.6, Math.PI / 2, mat('#1f9d55', 0.5));
        solid(-hw, 0.1, -hw + 0.75, 2.0);
        plant(-hw + 0.45, hd - 0.6);
        staff(-0.4, -2.75); desk(0, -1.2);
        browse.push({ x: -1.6, z: -1.0, yaw: Math.PI }, { x: 2.0, z: 0.4, yaw: Math.PI / 2 });
        break;
      }
      case 'electronics': {
        // Bildschirmwand
        for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) screen(1.1, 0.62, -3.3 + i * 1.25, 1.35 + j * 0.78, -hd + 0.04);
        rbox(5.2, 0.55, 0.45, darkM, -1.4, 0, -hd + 0.25, true, 0.02);
        const showTable = (x: number, z: number) => {
          rbox(1.8, 0.9, 0.9, whiteM, x, 0, z, true, 0.03);
          for (let k = 0; k < 4; k++) {
            const px = x - 0.6 + k * 0.4;
            rbox(0.09, 0.012, 0.18, blackM, px, 0.9, z - 0.15, false, 0.005);
            const sm = basic({ color: new THREE.Color(0.4, 0.6, 1.0) });
            this.screens.push(sm);
            plane(0.08, 0.16, sm, px, 0.915, z - 0.15).rotation.x = -Math.PI / 2;
          }
          // Laptop
          rbox(0.36, 0.015, 0.25, steelM, x + 0.3, 0.9, z + 0.18, false, 0.005);
          const lm = add(new THREE.BoxGeometry(0.36, 0.24, 0.01), blackM, x + 0.3, 1.03, z + 0.06, false);
          lm.rotation.x = -0.25;
          browse.push({ x, z: z + 0.95, yaw: Math.PI });
        };
        showTable(-3.0, -0.6); showTable(0.0, -1.0); showTable(-1.8, 1.6);
        counter(3.9, 1.8, 2.0, darkM, mat('#2f6fd6', 0.4));
        register(3.6, 1.75);
        wallShelf(2.9, 5.2, -hd + 0.25, 5, 'box', ['#22262e', '#f2f4f7', '#2f6fd6', '#9aa3ad']);
        backSign(3.9, 3.0, 2.6);
        staff(3.9, 1.05); desk(3.9, 2.7);
        staff(-1.2, 0.3, Math.PI);
        break;
      }
      case 'jeweler': {
        const vitrine = (x: number, z: number, len: number, alongZ: boolean) => {
          const [bw, bd] = alongZ ? [0.7, len] : [len, 0.7];
          rbox(bw, 0.85, bd, mat('#3a1f24', 0.4), x, 0, z, true, 0.02);
          add(new THREE.BoxGeometry(bw - 0.04, 0.3, bd - 0.04), glassM, x, 1.0, z, false);
          box(bw - 0.06, 0.01, bd - 0.06, fabric('#1a1a2a'), x, 0.85, z);
          for (let o = -len / 2 + 0.15; o < len / 2 - 0.1; o += 0.18) {
            const [px, pz] = alongZ ? [x + (R() - 0.5) * 0.3, z + o] : [x + o, z + (R() - 0.5) * 0.3];
            balls.push([px, 0.875, pz, 0.025, 0.025, 0.025, R() < 0.6 ? '#ffd36b' : '#e8f1ff']);
          }
        };
        vitrine(0, -1.8, 4.4, false); vitrine(-3.2, 0.2, 2.6, true); vitrine(3.2, 0.2, 2.6, true);
        rbox(4.4, 1.0, 0.4, mat('#3a1f24', 0.4), 0, 1.0, -hd + 0.2, false, 0.02);
        backSign(0, 2.75, 3.2);
        // Kronleuchter
        cyl(0.01, 0.01, 0.5, goldM, 0, h - 0.5, 0.4, 6, false);
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          add(new THREE.SphereGeometry(0.05, 8, 6), basic({ color: new THREE.Color(3, 2.7, 2.2) }), Math.cos(a) * 0.4, h - 0.65, 0.4 + Math.sin(a) * 0.4, false);
        }
        add(new THREE.TorusGeometry(0.4, 0.015, 6, 24).rotateX(Math.PI / 2), goldM, 0, h - 0.62, 0.4, false);
        plant(-hw + 0.45, -hd + 0.45); plant(hw - 0.45, -hd + 0.45);
        art(-hw + 0.03, 1.9, -1.8, Math.PI / 2, '#c9a24a');
        staff(0, -2.55); desk(0, -1.0);
        staff(hw - 0.8, hd - 1.0, -Math.PI / 2 - 0.5, { guard: true });
        browse.push({ x: -2.2, z: 0.6, yaw: -Math.PI / 2 }, { x: 2.2, z: -0.2, yaw: Math.PI / 2 }, { x: -1.0, z: -1.0, yaw: Math.PI });
        break;
      }
      case 'pawn': {
        counter(-0.6, -2.0, 5.0, woodM, darkM);
        // Gitter über der Theke
        for (let x = -3.0; x <= 1.9; x += 0.16) cyl(0.01, 0.01, 1.1, darkM, x, 1.1, -1.8, 4, false);
        box(5.0, 0.04, 0.04, darkM, -0.6, 2.2, -1.8);
        register(0.6, -2.1);
        wallShelf(-hw + 0.25, 1.5, -hd + 0.25, 4, 'box', ['#5a4a3a', '#8a7a6a', '#c9a24a', '#2b2b30', '#7a2a1a', '#457b9d']);
        // Gitarren an der Ostwand
        for (let i = 0; i < 4; i++) {
          const z = -2.6 + i * 0.9, c = ['#b5651d', '#1d1d22', '#c2185b', '#e6b84a'][i];
          const body = add(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 16).rotateZ(Math.PI / 2), mat(c, 0.35), hw - 0.1, 1.2, z, false);
          body.rotation.y = 0;
          box(0.04, 0.6, 0.05, woodM, hw - 0.1, 1.38, z);
        }
        // gestapelte Fernseher und Kisten
        for (let i = 0; i < 3; i++) rbox(0.6, 0.45, 0.45, darkM, -hw + 0.45, i * 0.45, 1.8, false, 0.04);
        solid(-hw, 1.5, -hw + 0.8, 2.1);
        screen(0.48, 0.34, -hw + 0.68, 1.15, 1.8, Math.PI / 2);
        for (let i = 0; i < 4; i++) rbox(0.5, 0.4, 0.5, mat('#a0805a', 0.85), 2.0 + (i % 2) * 0.55, Math.floor(i / 2) * 0.4, 2.6, i < 2, 0.01);
        rbox(1.4, 0.8, 0.7, woodM, 1.5, 0, 0.3, true, 0.02);
        for (let i = 0; i < 6; i++) boxes.push([1.0 + (i % 3) * 0.4, 0.8, 0.15 + Math.floor(i / 3) * 0.3, 0.2, 0.1 + R() * 0.15, 0.2, ['#c9a24a', '#2b2b30', '#8a7a6a'][i % 3]]);
        backSign(-0.6, 2.7, 3.0);
        staff(-0.6, -2.75); desk(-0.6, -1.15);
        browse.push({ x: 1.5, z: 1.05, yaw: Math.PI }, { x: hw - 1.0, z: -1.2, yaw: Math.PI / 2 }, { x: -2.8, z: -0.8, yaw: Math.PI });
        break;
      }
      case 'bank': {
        counter(-1.5, -2.0, 8.0, mat(rural ? '#6e4a2c' : '#2b3e63', 0.5), mat('#e8e2d0', 0.25), 1.1);
        // Glas mit Schalteröffnungen
        add(new THREE.BoxGeometry(8.0, 1.0, 0.03), glassM, -1.5, 1.7, -1.85, false);
        for (const x of [-5.5, -3.0, -0.5, 2.5]) box(0.06, 1.05, 0.08, goldM, x, 1.15, -1.85);
        for (const [i, x] of [-4.25, -1.75, 0.75].entries()) {
          staff(x, -2.75, 0);
          register(x + 0.4, -2.15, 1.15);
          plane(0.9, 0.22, basic({ map: tex(labelTexture('SCHALTER ' + (i + 1), '#ffffff', '#2b3e63', 256, 64)), toneMapped: false }), x, 2.45, -1.84);
        }
        desk(-1.75, -1.1);
        // Tresortür
        const vx = 5.0;
        add(new THREE.CylinderGeometry(1.1, 1.1, 0.25, 32).rotateX(Math.PI / 2), steelM, vx, 1.4, -hd + 0.15, false);
        add(new THREE.TorusGeometry(1.1, 0.08, 8, 32), darkM, vx, 1.4, -hd + 0.28, false);
        const wheel = add(new THREE.TorusGeometry(0.35, 0.04, 8, 20), goldM, vx, 1.4, -hd + 0.35, false);
        this.spinners.push(wheel);
        for (let k = 0; k < 3; k++) { const sp = add(new THREE.BoxGeometry(0.7, 0.04, 0.04), goldM, vx, 1.4, -hd + 0.35, false); sp.rotation.z = (k * Math.PI) / 3; wheel.attach(sp); }
        this.points.push({ kind: 'board', pos: new THREE.Vector3(O.x + vx, 0, O.z - hd + 1.2), tag: 'vault' });
        // Absperrbänder
        for (let i = 0; i < 4; i++) cyl(0.03, 0.03, 0.95, goldM, -4.0 + i * 1.6, 0, 0.6, 8, false);
        for (let i = 0; i < 3; i++) { const r = add(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 6), fabric('#b3121f'), -3.2 + i * 1.6, 0.85, 0.6, false); r.rotation.z = Math.PI / 2; }
        // Wartestühle und Beraterplatz
        for (let i = 0; i < 4; i++) chair(-hw + 0.5, 0.6 + i * 0.6, Math.PI / 2, mat('#2b3e63', 0.5));
        solid(-hw, 0.3, -hw + 0.75, 3.0);
        rbox(1.6, 0.76, 0.8, woodM, 4.6, 0, 2.0, true, 0.02);
        screen(0.5, 0.3, 4.6, 1.05, 1.8, 0);
        chair(4.6, 1.25, 0, mat('#1d1d22', 0.5), false);
        staffSpots.push({ x: 4.6, z: 1.25, yaw: 0, sit: seats.length - 1 });
        chair(4.6, 2.75, Math.PI, mat('#2b3e63', 0.5));
        // Geldautomaten
        for (const z of [-0.4, 0.6]) {
          rbox(0.5, 1.6, 0.6, steelM, hw - 0.3, 0, z, true, 0.03);
          const am = basic({ color: new THREE.Color(0.3, 0.7, 1.1) });
          this.screens.push(am);
          plane(0.3, 0.22, am, hw - 0.61, 1.25, z, -Math.PI / 2);
        }
        this.points.push({ kind: 'board', pos: new THREE.Vector3(O.x + hw - 1.0, 0, O.z + 0.1) });
        for (const [x, z] of [[-4, -0.5], [0, -0.5], [4, -0.5], [-3, 3], [3, 3]] as const) pendant(x, z, '#c9a24a');
        backSign(-1.5, 3.2, 4.4);
        plant(-hw + 0.45, hd - 0.5); plant(hw - 0.45, hd - 0.5);
        staff(-hw + 1.2, hd - 1.2, Math.PI / 2 + 0.5, { guard: true });
        stand(-1.0, 0.0, Math.PI, 'phone'); stand(-2.6, 0.0, Math.PI);
        browse.push({ x: hw - 1.0, z: 0.1, yaw: Math.PI / 2 }, { x: -1.75, z: -1.0, yaw: Math.PI }, { x: 2.0, z: 2.4, yaw: Math.PI / 2 });
        break;
      }
      case 'gun': {
        counter(0, -1.8, 6.0, mat('#3b3f2e', 0.6), glassM);
        for (let i = 0; i < 8; i++) boxes.push([-2.5 + i * 0.7, 0.92, -1.75, 0.22, 0.04, 0.12, i % 2 ? '#2b2b2b' : '#4a4a4a']);
        // Gewehrwand
        rbox(7.0, 2.2, 0.15, woodM, 0, 0.3, -hd + 0.08, false, 0.01);
        for (let i = 0; i < 12; i++) {
          const x = -3.2 + i * 0.58;
          boxes.push([x, 0.9 + (i % 2) * 0.2, -hd + 0.2, 0.07, 1.05, 0.06, i % 3 === 0 ? '#5a3b22' : '#22252a']);
          boxes.push([x, 1.3 + (i % 2) * 0.2, -hd + 0.2, 0.09, 0.25, 0.09, '#5a3b22']);
        }
        // Zielscheiben, Flagge, Munitionsregal
        for (const z of [-1.0, 1.0]) {
          plane(0.8, 0.8, basic({ map: tex(labelTexture('◎', '#b3121f', '#f3ead8', 128, 128)) }), hw - 0.03, 1.7, z, -Math.PI / 2);
        }
        rbox(0.5, 1.8, 2.4, woodM, -hw + 0.3, 0, 0.6, true, 0.01);
        for (let i = 0; i < 18; i++) boxes.push([-hw + 0.52, 0.3 + Math.floor(i / 6) * 0.5, -0.4 + (i % 6) * 0.36, 0.05, 0.16, 0.26, ['#c0392b', '#5a5f3a', '#d9a441'][i % 3]]);
        backSign(0, 2.95, 3.2);
        staff(0, -2.55); desk(0, -0.9);
        browse.push({ x: -hw + 1.2, z: 0.6, yaw: -Math.PI / 2 }, { x: 2.4, z: -0.9, yaw: Math.PI });
        break;
      }
      case 'office': {
        // Empfangstresen
        rbox(3.6, 1.1, 0.8, mat('#e8eaee', 0.3), 0, 0, -1.4, true, 0.04);
        box(3.7, 0.05, 0.9, darkM, 0, 1.1, -1.38);
        screen(0.5, 0.3, -0.6, 1.4, -1.6, 0);
        // Aufzüge
        for (const x of [-3.2, 3.2]) {
          box(1.4, 2.4, 0.1, mat('#c9ced6', 0.2, 0.9), x, 0, -hd + 0.06);
          box(0.02, 2.4, 0.12, darkM, x, 0, -hd + 0.07);
          box(1.6, 0.12, 0.14, darkM, x, 2.4, -hd + 0.07);
          const lm = basic({ color: new THREE.Color(2, 0.9, 0.3) });
          this.screens.push(lm);
          plane(0.3, 0.1, lm, x, 2.6, -hd + 0.03);
        }
        this.points.push({ kind: 'elevator', pos: new THREE.Vector3(O.x - 3.2, 0, O.z - hd + 0.9) });
        backSign(0, 3.2, 4.0);
        // Sitzgruppen
        sofa(-hw + 0.6, 1.2, 2.4, Math.PI / 2, '#2b3448');
        sofa(hw - 0.6, 1.2, 2.4, -Math.PI / 2, '#2b3448');
        rbox(0.8, 0.4, 1.4, glassM, -hw + 1.8, 0, 1.2, true, 0.02);
        rbox(0.8, 0.4, 1.4, glassM, hw - 1.8, 0, 1.2, true, 0.02);
        for (const x of [-hw + 1.8, hw - 1.8]) for (let i = 0; i < 3; i++) boxes.push([x, 0.4, 0.8 + i * 0.3, 0.22, 0.015, 0.3, ['#ffffff', '#2f6fd6', '#e63946'][i]]);
        plant(-hw + 0.5, -hd + 0.5, 1.3); plant(hw - 0.5, -hd + 0.5, 1.3); plant(-hw + 0.5, hd - 0.5); plant(hw - 0.5, hd - 0.5);
        rug(0, 1.6, 4, 2.6, '#3a4a5c');
        art(-hw + 0.03, 2.2, -1.6, Math.PI / 2, '#2f6fd6', 1.4, 0.9); art(hw - 0.03, 2.2, -1.6, -Math.PI / 2, '#e07a2f', 1.4, 0.9);
        for (const [x, z] of [[-3, -1], [3, -1], [-3, 2.5], [3, 2.5], [0, 0.5]] as const) box(1.6, 0.03, 0.5, basic({ color: new THREE.Color(3, 3, 2.9) }), x, h - 0.04, z);
        staff(0.4, -2.2); desk(0, -0.55);
        staff(2.2, hd - 1.0, Math.PI + 0.6, { guard: true });
        stand(-2.0, -2.6, 0.6, 'phone'); stand(2.6, -2.3, -0.4, 'talk'); stand(2.0, -2.9, 0.6, 'talk');
        browse.push({ x: -3.2, z: -hd + 1.0, yaw: Math.PI }, { x: 3.2, z: -hd + 1.0, yaw: Math.PI }, { x: -2.0, z: 3.4, yaw: 0 }, { x: 2.0, z: 3.4, yaw: 0 });
        walkZ = 0.0;
        break;
      }
      case 'home': {
        const sofaC = desert ? '#c0583a' : rural ? '#6a7d5a' : '#5a6a8a';
        rug(-3.2, -0.4, 2.8, 2.4, desert ? '#d9a441' : '#b8a48a');
        sofa(-2.2, -0.4, 2.2, -Math.PI / 2, sofaC);
        rbox(0.6, 0.4, 1.1, lightWoodM, -3.6, 0, -0.4, true, 0.03);
        cyl(0.05, 0.04, 0.1, whiteM, -3.6, 0.4, -0.6, 10, false);
        // Fernseher an der Westwand
        rbox(0.45, 0.55, 1.8, woodM, -hw + 0.25, 0, -0.4, true, 0.02);
        screen(1.3, 0.75, -hw + 0.1, 1.1, -0.4, Math.PI / 2);
        this.points.push({ kind: 'tv', pos: new THREE.Vector3(O.x - 3.0, 0, O.z + 0.9) });
        chair(-3.6, 1.9, -Math.PI / 2 - 0.5, fabric(sofaC));
        // Küche an der Nordwand
        const kx0 = 0.6, kx1 = hw - 0.9;
        rbox(kx1 - kx0, 0.9, 0.62, mat(desert ? '#d9b48a' : '#f2efe8', 0.5), (kx0 + kx1) / 2, 0, -hd + 0.31, true, 0.02);
        box(kx1 - kx0 + 0.04, 0.04, 0.65, mat(desert ? '#7a4a2a' : '#3a3d42', 0.25), (kx0 + kx1) / 2, 0.9, -hd + 0.32);
        rbox(kx1 - kx0, 0.7, 0.35, mat(desert ? '#d9b48a' : '#f2efe8', 0.5), (kx0 + kx1) / 2, 1.55, -hd + 0.18, false, 0.02);
        for (const [i, kx] of [kx0 + 0.6, kx0 + 1.2].entries()) cyl(0.1, 0.1, 0.02, blackM, kx, 0.94, -hd + 0.35 + i * 0.1, 16, false);
        rbox(0.5, 0.05, 0.35, steelM, kx1 - 0.6, 0.9, -hd + 0.3, false, 0.01);
        cyl(0.012, 0.012, 0.3, steelM, kx1 - 0.6, 0.94, -hd + 0.12, 6, false);
        rbox(0.75, 1.9, 0.65, steelM, hw - 0.45, 0, -hd + 0.35, true, 0.04);
        cyl(0.11, 0.1, 0.12, mat('#c0392b', 0.4), kx0 + 0.6, 0.96, -hd + 0.35, 14, false);
        // Esstisch
        table(2.8, -0.6, false, 4, lightWoodM, woodM);
        pendant(2.8, -0.6, desert ? '#b8623c' : '#3a3d42');
        // Regal, Bilder, Pflanzen, Fenster an der Nordwand links
        rbox(1.2, 1.9, 0.35, woodM, -hw + 0.75, 0, -hd + 0.2, true, 0.02);
        for (let s = 0; s < 4; s++) for (let b = 0; b < 7; b++) boxes.push([-hw + 0.3 + b * 0.13, 0.15 + s * 0.45, -hd + 0.33, 0.08, 0.22 + R() * 0.08, 0.18, ['#8c2f39', '#1d3557', '#2a6f4e', '#d9a441', '#5b3a6b'][(b + s) % 5]]);
        const nw = basic({ color: new THREE.Color(1.4, 1.5, 1.6), toneMapped: false });
        this.windowMats.push(nw);
        plane(1.6, 1.2, nw, -1.6, 1.6, -hd + 0.02);
        box(1.7, 0.06, 0.1, whiteM, -1.6, 0.97, -hd + 0.05);
        const twoFloors = this.floors > 1;
        if (twoFloors) {
          // Treppe ins Obergeschoss an der Ostwand (unten vorn, oben hinten)
          stairs(hw - 1.1, hw - 0.05, hd - 1.1, 0.3);
          this.points.push({ kind: 'stairs', pos: new THREE.Vector3(O.x + hw - 0.58, 0, O.z + hd - 0.55) });
        } else {
          art(hw - 0.03, 1.7, 1.6, -Math.PI / 2, desert ? '#c0583a' : '#7a9e7e', 1.1, 0.75);
          plant(hw - 0.5, hd - 0.6);
        }
        art(-hw + 0.03, 1.9, 2.4, Math.PI / 2, '#5a6a8a');
        plant(-hw + 0.5, hd - 0.6, 0.8);
        if (desert) {
          const potM = mat('#b8623c', 0.8);
          rbox(0.4, 0.35, 0.4, potM, 0.8, 0, hd - 0.6, true, 0.05);
          add(new THREE.CapsuleGeometry(0.1, 0.7, 4, 10), mat('#4f7d3a', 0.7), 0.8, 0.8, hd - 0.6);
        }
        // Garderobe
        cyl(0.025, 0.025, 1.8, woodM, 1.4, 0, hd - 0.35, 8, false);
        for (let i = 0; i < 3; i++) add(new THREE.CapsuleGeometry(0.12, 0.4, 4, 8), fabric(['#2b3448', '#b3121f', '#d9a441'][i]), 1.35 + i * 0.05, 1.35, hd - 0.4 + (i - 1) * 0.12);
        staff(1.8, -hd + 1.1, Math.PI); desk(1.8, -hd + 1.9);
        browse.push({ x: 0.2, z: 1.8, yaw: 0 }, { x: hw - (this.floors > 1 ? 1.7 : 1.3), z: 1.4, yaw: Math.PI / 2 }, { x: 2.8, z: 0.7, yaw: Math.PI });
        walkZ = 1.8;
        break;
      }
      case 'motel': {
        // Doppelbett mit Nachttischen
        rbox(1.7, 0.4, 2.1, woodM, 0.4, 0, -hd + 1.05, true, 0.03);
        rbox(1.65, 0.2, 2.0, whiteM, 0.4, 0.4, -hd + 1.05, false, 0.08);
        rbox(1.68, 0.06, 1.3, fabric('#8a5a3a'), 0.4, 0.6, -hd + 1.4, false, 0.03);
        for (const s of [-0.4, 0.4]) rbox(0.6, 0.14, 0.32, whiteM, 0.4 + s, 0.6, -hd + 0.3, false, 0.06);
        rbox(1.8, 1.1, 0.08, woodM, 0.4, 0, -hd + 0.04, false, 0.02);
        for (const s of [-1.3, 1.3]) {
          rbox(0.45, 0.55, 0.4, woodM, 0.4 + s, 0, -hd + 0.25, true, 0.02);
          cyl(0.06, 0.08, 0.3, goldM, 0.4 + s, 0.55, -hd + 0.25, 10, false);
          add(new THREE.ConeGeometry(0.16, 0.2, 12, 1, true), fabric('#f2e6c8'), 0.4 + s, 0.95, -hd + 0.25, false);
        }
        this.points.push({ kind: 'bed', pos: new THREE.Vector3(O.x + 0.4 + 1.2, 0, O.z - hd + 1.6) });
        // Kommode mit Fernseher, Tisch mit Stühlen, Badtür
        rbox(0.5, 0.75, 1.4, woodM, -hw + 0.3, 0, -0.2, true, 0.02);
        screen(0.7, 0.42, -hw + 0.3, 1.05, -0.2, Math.PI / 2);
        this.points.push({ kind: 'tv', pos: new THREE.Vector3(O.x - 1.0, 0, O.z - 0.2) });
        table(1.6, 1.8, true, 2, woodM, woodM);
        rbox(0.9, 2.1, 0.06, mat('#efe6d2', 0.6), hw - 0.04, 0, 0.2, false, 0.01).rotation.y = Math.PI / 2;
        cyl(0.025, 0.025, 0.08, goldM, hw - 0.1, 1.0, 0.55, 8, false);
        art(-hw + 0.03, 1.7, 1.8, Math.PI / 2, '#b5651d', 0.8, 0.55);
        // Klimagerät unter dem Fenster
        rbox(0.8, 0.4, 0.25, whiteM, 1.9, 0.6, hd - 0.15, false, 0.02);
        break;
      }
    }


    // ---------------------------------------------------------------- Nebenraum (manche Läden, Bars, Büros, Banken)
    if (ex > 0) {
      const cx = (hw + xr) / 2, ew = ex;
      // Durchgang in der Trennwand auf Höhe des Quergangs, frei von Möbeln
      let oz0 = THREE.MathUtils.clamp(walkZ - 1.0, -hd + 0.4, hd - 2.4), oz1 = oz0 + 2.0;
      for (const sl of solids) {
        if (sl.x1 < hw - 0.8 || sl.x0 > hw + 0.05 || sl.z1 <= oz0 || sl.z0 >= oz1) continue;
        if ((sl.z0 + sl.z1) / 2 < walkZ) oz0 = Math.max(oz0, sl.z1 + 0.05);
        else oz1 = Math.min(oz1, sl.z0 - 0.05);
      }
      if (oz1 - oz0 < 1.0) { oz0 = walkZ - 0.55; oz1 = walkZ + 0.55; }
      const pm = wallM;
      const seg = (z0: number, z1: number, y0: number) => {
        if (z1 - z0 < 0.02) return;
        add(new THREE.BoxGeometry(0.2, h - y0, z1 - z0), pm, hw + 0.1, (y0 + h) / 2, (z0 + z1) / 2, false);
        if (y0 === 0) {
          solid(hw, z0, hw + 0.2, z1);
          this.boxes.push(new THREE.Box3(new THREE.Vector3(O.x + hw, 0, O.z + z0), new THREE.Vector3(O.x + hw + 0.2, h, O.z + z1)));
        }
      };
      seg(-hd, oz0, 0); seg(oz1, hd, 0); seg(oz0, oz1, 2.4);
      for (const z of [oz0, oz1]) box(0.26, 2.4, 0.06, rural ? woodM : darkM, hw + 0.1, 0, z);
      box(0.26, 0.08, oz1 - oz0 + 0.12, rural ? woodM : darkM, hw + 0.1, 2.36, (oz0 + oz1) / 2);
      // Sockelleiste, Fenster zur Straße, Deckenlicht
      for (const [len, x, z, ry] of [[ew, cx, hd - 0.02, 0], [ew, cx, -hd + 0.02, 0], [d, xr - 0.02, 0, Math.PI / 2]] as const) box(len, 0.1, 0.02, whiteM, x, 0, z).rotation.y = ry;
      if (ew > 2.6) {
        const wm = basic({ color: new THREE.Color(1.4, 1.5, 1.6), toneMapped: false });
        this.windowMats.push(wm);
        plane(Math.min(2.4, ew - 1.0), 1.5, wm, cx, 1.55, hd - 0.02, Math.PI);
        box(Math.min(2.4, ew - 1.0) + 0.1, 0.06, 0.08, darkM, cx, 0.77, hd - 0.05);
      }
      for (const z of [-hd / 2, hd / 2]) box(1.2, 0.03, 0.5, basic({ color: new THREE.Color(3, 2.9, 2.7) }), cx, h - 0.04, z);
      const inX0 = hw + 0.5;
      switch (type) {
        case 'cafe': case 'diner': {
          sofa(xr - 0.5, 0, Math.min(d - 2.0, 3.2), -Math.PI / 2, pick(['#6a3a2a', '#2f4a3a', '#5a6a8a'], '#6a3a2a', 3));
          for (const z of [-1.2, 1.2]) {
            cyl(0.32, 0.32, 0.04, woodM, xr - 1.45, 0.5, z);
            cyl(0.04, 0.05, 0.5, steelM, xr - 1.45, 0, z, 8, false);
            solid(xr - 1.8, z - 0.35, xr - 1.1, z + 0.35);
          }
          if (ew >= 4) table(inX0 + 0.9, -hd + 1.7, type === 'cafe', 4, woodM, woodM);
          wallShelf(inX0, Math.min(xr - 0.3, inX0 + 2.2), -hd + 0.28, 5, 'box', ['#8c2f39', '#1d3557', '#2a6f4e', '#d9a441', '#5b3a6b', '#f1faee']);
          art(xr - 0.03, 1.9, 0, -Math.PI / 2, accentCol, 1.2, 0.8);
          plant(xr - 0.45, hd - 0.5);
          browse.push({ x: cx - 0.4, z: -hd + 1.1, yaw: Math.PI });
          break;
        }
        case 'bar': {
          sofa(xr - 0.5, -0.6, Math.min(d - 2.6, 3.0), -Math.PI / 2, '#5a1f3a');
          rbox(0.7, 0.4, 1.3, darkM, xr - 1.5, 0, -0.6, true, 0.03);
          sofa(cx, -hd + 0.55, Math.min(ew - 0.6, 2.6), 0, '#5a1f3a');
          // Dartscheibe
          cyl(0.25, 0.25, 0.04, fabric('#1d1d1d'), cx, 1.55, hd - 0.04, 24, false).rotation.x = Math.PI / 2;
          add(new THREE.CircleGeometry(0.22, 24), basic({ map: tex(labelTexture('◎', '#b3121f', '#f3ead8', 128, 128)) }), cx, 1.75, hd - 0.07, false).rotation.y = Math.PI;
          stand(cx, hd - 2.3, 0, 'talk');
          pendant(cx, -0.6, '#5a1f3a');
          browse.push({ x: cx, z: hd - 2.0, yaw: 0 });
          break;
        }
        case 'market': case 'liquor': case 'pharmacy': case 'electronics': case 'pawn': {
          wallShelf(inX0 - 0.2, xr - 0.1, -hd + 0.28, 5, type === 'liquor' ? 'bottle' : 'box');
          if (ew >= 4) gondola(cx, -hd + 1.6, hd - 1.8, type === 'liquor');
          // Kühlregal an der Außenwand
          rbox(0.7, 2.0, Math.min(d - 3, 4.2), steelM, xr - 0.36, 0, 0.6, true, 0.02);
          const fm = basic({ color: new THREE.Color(0.9, 1.3, 1.6), toneMapped: false });
          plane(Math.min(d - 3, 4.2) - 0.2, 1.6, fm, xr - 0.72, 1.1, 0.6, -Math.PI / 2);
          for (let i = 0; i < 24; i++) bottles.push([xr - 0.5, 0.3 + Math.floor(i / 8) * 0.55, 0.6 - 1.6 + (i % 8) * 0.42, 0.04, 0.25, 0.04, ['#e63946', '#2a9d8f', '#f1c453', '#ffffff'][i % 4]]);
          browse.push({ x: xr - 1.3, z: 0.6, yaw: -Math.PI / 2 }, { x: inX0 + 0.3, z: -hd + 1.0, yaw: Math.PI });
          break;
        }
        case 'boutique': case 'barber': {
          // Umkleiden bzw. Wartelounge
          if (type === 'boutique') {
            for (const [i, z] of [-hd + 1.0, -hd + 2.4].entries()) {
              box(1.1, 2.2, 0.06, woodM, xr - 0.6, 0, z + 0.6);
              const cm = fabric(['#b3121f', '#2a4a6a'][i]);
              cm.side = THREE.DoubleSide;
              plane(1.0, 2.0, cm, xr - 1.15, 1.1, z, Math.PI / 2);
              solid(xr - 1.15, z - 0.6, xr, z + 0.6);
            }
            for (const z of [0.8, 2.0]) {
              cyl(0.015, 0.015, 1.5, steelM, cx - 0.6, 0, z, 6, false);
              const bar = cyl(0.015, 0.015, 1.4, steelM, cx - 0.6, 1.45, z, 6, false);
              bar.rotation.x = Math.PI / 2;
              for (let k = 0; k < 6; k++) boxes.push([cx - 0.6, 0.65, z - 0.6 + k * 0.24, 0.42, 0.75, 0.04, ['#e63946', '#f1faee', '#457b9d', '#1d3557', '#d4a373', '#2a2a2a'][k]]);
              solid(cx - 0.9, z - 0.7, cx - 0.3, z + 0.7);
            }
          } else {
            sofa(xr - 0.5, 0.4, Math.min(d - 2.6, 2.6), -Math.PI / 2, '#3a3d42');
            rbox(0.6, 0.4, 1.0, woodM, xr - 1.4, 0, 0.4, true, 0.03);
            for (let i = 0; i < 4; i++) boxes.push([xr - 1.4, 0.4, 0.05 + i * 0.22, 0.22, 0.015, 0.3, ['#e63946', '#ffffff', '#f1c453', '#2a9d8f'][i]]);
          }
          plane(0.8, 1.6, mat('#cfe3ee', 0.02, 0.9), inX0 - 0.35, 1.2, -hd + 0.03);
          plant(inX0 - 0.1, hd - 0.5);
          browse.push({ x: cx - 0.2, z: -0.4, yaw: Math.PI / 2 });
          break;
        }
        case 'office': case 'bank': {
          // Besprechungs- bzw. Beratungsraum
          const tl = Math.min(d - 3.4, 3.0);
          rbox(1.1, 0.05, tl, woodM, cx, 0.72, -0.2, false, 0.02);
          for (const lz of [-tl / 2 + 0.2, tl / 2 - 0.2]) box(0.9, 0.72, 0.06, darkM, cx, 0, -0.2 + lz);
          solid(cx - 0.55, -0.2 - tl / 2, cx + 0.55, -0.2 + tl / 2);
          const cm = fabric('#2b3448');
          for (let k = 0; k < Math.floor(tl / 0.9); k++) {
            const z = -0.2 - tl / 2 + 0.45 + k * 0.9;
            chair(cx - 0.85, z, Math.PI / 2, cm); chair(cx + 0.85, z, -Math.PI / 2, cm);
          }
          if (type === 'bank') { staffSpots.push({ x: cx + 0.85, z: -0.2 - tl / 2 + 0.45, yaw: -Math.PI / 2, sit: seats.length - 1 }); }
          screen(1.4, 0.8, cx, 1.6, -hd + 0.06, 0);
          plant(xr - 0.45, hd - 0.5, 1.2); plant(xr - 0.45, -hd + 0.5, 1.2);
          browse.push({ x: cx, z: hd - 1.2, yaw: Math.PI });
          break;
        }
      }
      if (walkZ < oz0 + 0.3 || walkZ > oz1 - 0.3) walkZ = (oz0 + oz1) / 2;
    }

    // ---------------------------------------------------------------- Kleinteile instanziert
    const inst = (list: Bit[], geo: THREE.BufferGeometry, m: THREE.MeshStandardMaterial, lift: boolean) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, m, list.length);
      const mx = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
      list.forEach(([x, y, z, sx, sy, sz, c], i) => {
        p.set(x, lift ? y + sy / 2 : y, z);
        s.set(sx, sy, sz);
        im.setMatrixAt(i, mx.compose(p, q, s));
        im.setColorAt(i, col.set(c));
      });
      im.castShadow = false;
      im.receiveShadow = true;
      this.furn.add(im);
      this.disposables.push(geo, m);
    };
    inst(boxes, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.65 }), true);
    inst(bottles, new THREE.CylinderGeometry(1, 1, 1, 8), new THREE.MeshStandardMaterial({ roughness: 0.15, metalness: 0.1, envMapIntensity: 1.4 }), true);
    inst(balls, new THREE.SphereGeometry(1, 10, 8), new THREE.MeshStandardMaterial({ roughness: type === 'jeweler' ? 0.15 : 0.5, metalness: type === 'jeweler' ? 0.9 : 0 }), false);

    // ---------------------------------------------------------------- Licht
    const tint = new THREE.Color(D.light);
    const li = rural && type !== 'bar' ? D.li * 1.1 : D.li;
    const lx = Math.min(3.2 + ex * 0.3, (w + ex) * 0.25), lz = Math.min(2.4, hd * 0.5), xc = ex / 2;
    this.lights.push(
      { pos: new THREE.Vector3(O.x + xc - lx, h - 0.4, O.z - lz), color: tint, intensity: li, distance: 13 },
      { pos: new THREE.Vector3(O.x + xc + lx, h - 0.4, O.z - lz), color: tint, intensity: li, distance: 13 },
      { pos: new THREE.Vector3(O.x + xc - lx, h - 0.4, O.z + lz), color: tint, intensity: li * 0.9, distance: 12 },
      { pos: new THREE.Vector3(O.x + xc + lx, h - 0.4, O.z + lz), color: tint, intensity: li * 0.9, distance: 12 },
    );
    if (type === 'bar') this.lights[3].color = new THREE.Color('#ffb36b');
    if (type !== 'market' && type !== 'liquor' && type !== 'office' && type !== 'home' && type !== 'motel' && type !== 'bar' && type !== 'cafe' && type !== 'diner') {
      // Deckenspots
      for (const [x, z] of [[xc - lx, -lz], [xc + lx, -lz], [xc - lx, lz], [xc + lx, lz]] as const) {
        cyl(0.12, 0.12, 0.04, steelM, x, h - 0.04, z, 14, false);
        cyl(0.09, 0.09, 0.01, basic({ color: new THREE.Color(3, 2.9, 2.6) }), x, h - 0.05, z, 14, false);
      }
    } else if (type === 'home' || type === 'motel') {
      add(new THREE.SphereGeometry(0.22, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI), basic({ color: new THREE.Color(2.6, 2.3, 1.8) }), -2.4, h - 0.02, 0, false);
    }

    // ---------------------------------------------------------------- Menschen
    // Alle Spieler sehen dieselben Leute: Der Plan hängt nur von Tür, Etage und Spielstunde ab.
    // Schwächere Geräte zeigen davon nur die ersten (Personal zuerst).
    const hrs = ((hour % 24) + 24) % 24;
    const busy = type === 'bar' ? (hrs >= 18 || hrs < 3 ? 1 : 0.4)
      : type === 'cafe' ? (hrs >= 7 && hrs < 19 ? 1 : 0.35)
        : type === 'home' || type === 'motel' ? 1
          : upper && type === 'office' ? (hrs >= 8 && hrs < 19 ? 1 : 0.15)
            : hrs >= 8 && hrs < 21 ? 1 : 0.5;
    const seed = hashStr(door.id + ':' + level + ':' + Math.floor(hrs));
    const PR = rnd(seed);
    const outfitSeed = () => 1000 + Math.floor(PR() * 100000);
    const FULL = 8;
    const cap = budget <= 2 ? 3 : budget <= 4 ? 6 : budget <= 6 ? 9 : 13;
    let shown = 0;
    const room = () => shown++ < cap;
    const nStaff = upper && type === 'office' ? Math.max(1, Math.round(8 * busy)) : staffSpots.length;
    const nGuests = type === 'motel' ? 0 : type === 'home' ? (upper ? 0 : 2) : upper && type === 'office' ? Math.round(3 * busy) : Math.max(1, Math.round(FULL * busy));
    // Personal (Wohnung: Bewohner in der Küche, oben ein Kind am Schreibtisch)
    for (let i = 0; i < Math.min(nStaff, staffSpots.length); i++) {
      const s = staffSpots[i];
      const first = FIRST[(seed + i * 7) % FIRST.length];
      const sd = (seed >>> 4) + i * 13;
      const outfit = type === 'home' ? civilianOutfit(sd) : staffOutfit(type, sd, s.guard);
      const name = type === 'home' ? `${first} ${door.name.replace('Familie ', '')}` : s.guard ? `${first} · Sicherheit` : `${first} · ${staffTitle}`;
      if (i === 0) this.clerkName = name;
      if (s.sit !== undefined) seats[s.sit].free = false;
      if (!room()) continue;
      if (s.sit !== undefined) {
        const seat = seats[s.sit];
        this.addNpc(new Character('civilian', outfit, 100, null, name), 'staff', 'sit', seat.x, seat.z, seat.yaw, 'sit', seat.y);
      } else this.addNpc(new Character('civilian', outfit, 100, null, name), 'staff', 'stand', s.x, s.z, s.yaw, s.guard ? 'fold' : 'none');
    }
    if (!this.clerkName) this.clerkName = type === 'motel' ? 'Rezeption' : staffTitle || 'Personal';
    // Gäste: erst Sitzplätze, dann Stehplätze, dann Kundschaft, die herumläuft
    const freeSeats = seats.filter((s) => s.free || s.y > 0.55).sort(() => PR() - 0.5);
    let left = nGuests;
    const walkers = browse.length >= 2 ? Math.min(left, Math.max(type === 'market' || type === 'liquor' || type === 'boutique' || type === 'electronics' || type === 'pawn' || type === 'florist' ? Math.ceil(left * 0.6) : Math.floor(left * 0.3), left > 0 && (type === 'office' || type === 'bank') ? 1 : 0)) : 0;
    const sitters = Math.min(freeSeats.length, left - walkers);
    let gi = 0;
    const guest = () => new Character('civilian', civilianOutfit(outfitSeed()), 60, null, GUESTS[(seed + 3 + gi++ * 11) % GUESTS.length]);
    for (let i = 0; i < sitters; i++) {
      const s = freeSeats[i];
      s.free = false;
      const ch = guest();
      if (room()) this.addNpc(ch, 'guest', 'sit', s.x, s.z, s.yaw, 'sit', s.y);
      else ch.dispose();
    }
    left -= sitters;
    for (let i = 0; i < standSpots.length && left > walkers; i++, left--) {
      const s = standSpots[i];
      const ch = guest();
      if (room()) this.addNpc(ch, 'guest', 'stand', s.x, s.z, s.yaw, s.pose);
      else ch.dispose();
    }
    for (let i = 0; i < left; i++) {
      const b = browse[Math.floor(PR() * browse.length)];
      const ch = guest();
      const sd = Math.floor(PR() * 1e9);
      if (!room()) { ch.dispose(); continue; }
      const n = this.addNpc(ch, 'guest', 'walk', b.x, b.z, b.yaw, 'none');
      n.seed = sd;
      n.wait = 1 + (sd % 4);
    }
    this.crowd.browse = browse.map((b) => ({ x: O.x + MX * b.x, z: O.z + b.z, yaw: MX * b.yaw }));
    this.crowd.walkZ = O.z + walkZ;
    this.crowd.exit = upper ? { x: this.spawn.x, z: this.spawn.z } : { x: O.x, z: O.z + hd - 0.6 };
    // freie Sitzplätze für den Spieler (niedrige Stühle und Sofas)
    for (const s of seats) {
      if (!s.free || s.y > 0.55) continue;
      this.points.push({ kind: 'seat', pos: new THREE.Vector3(O.x + s.x, 0, O.z + s.z), yaw: s.yaw });
    }

    // ---------------------------------------------------------------- Spiegelung
    // Möbel stecken in `furn` (gespiegelt); Punkte, Lichter, Kamera-Hindernisse und Eintrittspunkt hier nachziehen
    if (MX < 0) {
      const flip = (v: THREE.Vector3) => { v.x = 2 * O.x - v.x; };
      for (const q of this.points) { flip(q.pos); if (q.yaw !== undefined) q.yaw = -q.yaw; }
      for (const l of this.lights) flip(l.pos);
      flip(this.spawn);
      this.spawnHeading = -this.spawnHeading;
      if (upper) { this.crowd.exit.x = this.spawn.x; }
      for (const bx of this.boxes) { const a0 = 2 * O.x - bx.max.x, a1 = 2 * O.x - bx.min.x; bx.min.x = a0; bx.max.x = a1; }
      // Schrift (Schilder, Karten) wieder lesbar machen
      this.furn.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !(m.geometry instanceof THREE.PlaneGeometry)) return;
        const mm = m.material as THREE.MeshBasicMaterial;
        if (!Array.isArray(mm) && mm.map instanceof THREE.CanvasTexture) m.scale.x *= -1;
      });
    }
  }

  private addNpc(ch: Character, role: Npc['role'], mode: Npc['mode'], lx: number, lz: number, yaw: number, pose: RigPose, y = 0): Npc {
    return this.crowd.add(ch, role, mode, INTERIOR_ORIGIN.x + this.mirror * lx, INTERIOR_ORIGIN.z + lz, this.mirror * yaw, pose, y);
  }

  /** Sitzplatz für den Spieler (Weltlage + Blickrichtung) */
  seatAt(p: THREE.Vector3): { x: number; z: number; yaw: number } | null {
    const q = this.pointNear(p);
    return q && q.kind === 'seat' ? { x: q.pos.x, z: q.pos.z, yaw: q.yaw ?? 0 } : null;
  }

  groundHeight(): number {
    return INTERIOR_ORIGIN.y;
  }

  pointNear(p: THREE.Vector3, range = 1.3): InteriorPoint | null {
    let best: InteriorPoint | null = null;
    let bd = range * range;
    for (const q of this.points) {
      // Sitzplätze nur aus der Nähe, damit Theke & Tür Vorrang haben
      const r = q.kind === 'seat' ? 0.6 : 1;
      const d = ((q.pos.x - p.x) ** 2 + (q.pos.z - p.z) ** 2) / (r * r);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }

  update(dt: number, tod: TimeOfDay, viewer?: THREE.Vector3): void {
    this.time += dt;
    // Fensterlicht folgt dem Tag
    const night = tod.night;
    for (const m of this.windowMats) m.color.setRGB(1.5 - 1.38 * night, 1.6 - 1.42 * night, 1.75 - 1.4 * night);
    for (let i = 0; i < this.screens.length; i++) {
      const k = 0.75 + Math.sin(this.time * (0.9 + (i % 5) * 0.37) + i * 1.7) * 0.25;
      const hue = (i * 0.17 + this.time * 0.02) % 1;
      this.screens[i].color.setHSL(hue, 0.55, 0.45 * k).multiplyScalar(1.6);
    }
    for (const s of this.spinners) {
      if (s.geometry instanceof THREE.CircleGeometry) s.rotation.z += dt * 6;
      else if (s.geometry instanceof THREE.TorusGeometry) s.rotation.z = Math.sin(this.time * 0.3) * 0.4;
      else s.rotation.y += dt * 1.5;
    }
    this.crowd.update(dt, viewer);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.crowd.dispose();
    for (const d of this.disposables) d.dispose();
  }
}

/** Firma in Etage `level` eines Bürohauses (gleich für alle Spieler) */
export function companyName(doorId: string, level: number): string {
  return COMPANIES[hashStr(doorId + ':' + level) % COMPANIES.length];
}
