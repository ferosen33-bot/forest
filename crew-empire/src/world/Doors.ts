// Alle begehbaren Gebäudetüren der Karte: Läden, Bürolobbys, Wohnhäuser, Motelzimmer, Banken und
// Waffenläden. Jede Tür bekommt eine feste Raumart und einen Namen (aus ihrer Kennung abgeleitet,
// damit alle Spieler dasselbe sehen). Der Innenraum selbst entsteht erst beim Betreten.
import * as THREE from 'three';

export type RoomType =
  | 'cafe' | 'bar' | 'diner' | 'boutique' | 'florist' | 'market' | 'liquor' | 'barber' | 'laundry'
  | 'pharmacy' | 'electronics' | 'jeweler' | 'pawn' | 'bank' | 'gun' | 'office' | 'home' | 'motel';
export type RoomStyle = 'city' | 'suburb' | 'desert';

export interface BuildingDoor {
  /** feste Kennung (Netz-Raum, Name, Einrichtung) */
  id: string;
  /** Stehpunkt vor der Tür (Gehweg) und Blickrichtung nach draußen */
  out: THREE.Vector3;
  heading: number;
  type: RoomType;
  name: string;
  style: RoomStyle;
  town: string;
  /** Laden/Bank mit Überfall (Kennung des RobSpots) */
  rob?: string;
  /** Grundfläche des Hauses (nur Wohnhäuser, in m) */
  size?: { w: number; d: number; floors: number };
}

/** Zahl aus einer Zeichenkette (FNV-1a), für feste Zufallswahl je Tür */
export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const NAMES: Partial<Record<RoomType, string[]>> = {
  cafe: ['Café Azur', 'Kaffeehaus Lido', 'Bean & Bay', 'Café Marina', 'Espresso Mio', 'Café Palmita'],
  bar: ['Bar Coral', 'Night Owl', 'Velvet Lounge', 'Tiki Shack', 'The Anchor', 'Neon Tiger'],
  diner: ['Sunny Diner', 'Bay Burger', 'Pizzeria Sole', 'Taco Loco', 'Noodle Bar Kaito', 'Grill 77'],
  boutique: ['Boutique Lumière', 'Surf & Style', 'Mode Mira', 'Vintage Corner', 'Sneaker Lab'],
  florist: ['Blumen Flora', 'Rosenhof', 'Grünzeug'],
  barber: ['Barbershop Fade', 'Salon Belle', 'Cut & Go', 'Haarwerk'],
  laundry: ['Waschsalon Blubb', 'Clean Bay', 'Schaum & Co.'],
  pharmacy: ['Bay Apotheke', 'Apotheke am Meer', 'Sonnen-Apotheke'],
  electronics: ['Pixel Point', 'Volt Elektro', 'Handy-Doktor'],
  office: ['Coral Tower', 'Bayview Offices', 'Solara Trade Center', 'Marina Plaza', 'Azur Haus'],
};
/** Ladenarten hinter den Ladentüren in Solara Bay (häufige öfter) */
const SHOP_MIX: RoomType[] = ['cafe', 'cafe', 'bar', 'bar', 'diner', 'diner', 'boutique', 'boutique', 'florist', 'barber', 'laundry', 'pharmacy', 'electronics'];
const SURNAMES = ['Meyer', 'Ortega', 'Kowalski', 'Nguyen', 'Brooks', 'Haddad', 'Silva', 'Jensen', 'Romano', 'Okafor', 'Yilmaz', 'Petrov', 'Delgado', 'Becker'];

export function roomName(type: RoomType, h: number): string {
  const list = NAMES[type];
  if (list) return list[h % list.length];
  if (type === 'home') return `Familie ${SURNAMES[h % SURNAMES.length]}`;
  if (type === 'motel') return `Motelzimmer ${1 + (h % 12)}`;
  return 'Laden';
}

/** Ladenart für eine Ladentür ohne Überfall */
export function shopRoom(h: number): RoomType {
  return SHOP_MIX[(h >>> 3) % SHOP_MIX.length];
}

/** Raumart eines Überfall-Ladens aus seinem Namen */
export function robRoom(name: string, bank?: boolean): RoomType {
  if (bank) return 'bank';
  const n = name.toLowerCase();
  if (/juwel/.test(n)) return 'jeweler';
  if (/pfand/.test(n)) return 'pawn';
  if (/elektro/.test(n)) return 'electronics';
  if (/liquor/.test(n)) return 'liquor';
  if (/diner/.test(n)) return 'diner';
  if (/cantina/.test(n)) return 'bar';
  return 'market';
}

/** Schnelle Suche der nächsten Tür (Raster aus 24-m-Zellen) */
export class DoorIndex {
  private grid = new Map<string, BuildingDoor[]>();
  private static readonly CELL = 24;

  constructor(readonly doors: BuildingDoor[]) {
    for (const d of doors) {
      const k = this.key(d.out.x, d.out.z);
      let l = this.grid.get(k);
      if (!l) this.grid.set(k, (l = []));
      l.push(d);
    }
  }

  private key(x: number, z: number): string {
    return `${Math.floor(x / DoorIndex.CELL)},${Math.floor(z / DoorIndex.CELL)}`;
  }

  near(x: number, z: number, r = 1.5): BuildingDoor | null {
    const C = DoorIndex.CELL;
    let best: BuildingDoor | null = null, bd = r * r;
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cz - 1; b <= cz + 1; b++) {
      for (const d of this.grid.get(`${a},${b}`) ?? []) {
        const dd = (d.out.x - x) ** 2 + (d.out.z - z) ** 2;
        if (dd < bd) { bd = dd; best = d; }
      }
    }
    return best;
  }

  byId(id: string): BuildingDoor | undefined {
    return this.doors.find((d) => d.id === id);
  }
}
