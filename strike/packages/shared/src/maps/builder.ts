import { hash32, type Vec3 } from '../math';
import type {
  Brush,
  BrushStyle,
  Decor,
  DecorKind,
  DynamicBrush,
  LightDef,
  MapDef,
  MaterialId,
  RoomStyle,
  SpawnPoint,
  StreetPropKind,
  ThemeId,
  Zone,
} from '../world/types';
import { INTERIOR_PROPS, STREET_PROPS, type InteriorKind } from '../world/types';
import { CAR_PARTS, COVER_MAT, COVER_PARTS, isCoverProp, type VehiclePart } from './coverProps';

const V = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const zone = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Zone => ({
  min: V(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)),
  max: V(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)),
});

const floorOf = (x0: number, z0: number, x1: number, z1: number, y: number, roof?: number) => ({
  x0: Math.min(x0, x1),
  z0: Math.min(z0, z1),
  x1: Math.max(x0, x1),
  z1: Math.max(z0, z1),
  y,
  ...(roof ? { roof } : {}),
});

export interface Opening {
  from: number;
  to: number;
  bottom?: number;
  top: number;
  /** Fensteröffnungen (mit `bottom`) bekommen eine zerbrechliche Scheibe; false = bleibt offen */
  glass?: boolean;
}

/** Begehbarer Bereich für den Layout-Generator. */
export interface Area {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Bodenhöhe (Oberkante) */
  y?: number;
  /** Deckenhöhe über dem Boden (überdachter Bereich / Tunnel) */
  roof?: number;
  /** keine Gehwege in diesem Bereich (z. B. Sandflächen, Plätze) */
  noSidewalk?: boolean;
  mat?: MaterialId;
  roofMat?: MaterialId;
  /**
   * Obergeschoss: Material des Baukörpers unter dem Boden und über dem Dach. Von der Straße aus wirkt der Bereich
   * damit wie ein Stück Haus (Bodenbelag `mat` nur innen, 0,1 m dick).
   */
  base?: MaterialId;
  /** Mit `base`: Höhe des Aufbaus über der Dachplatte (Standard 1,2 m) */
  cap?: number;
  /** Wohnraum: glatte Decke ohne Träger und Lüftungskanal */
  smooth?: boolean;
  /** Ausbau des Innenraums (MapFloor.room), immer mit glatter Decke */
  room?: RoomStyle;
  /** Mindesthöhe der Nachbarhäuser über Boden/Dach dieses Bereichs (Standard 4,5 m) */
  rise?: number;
  /**
   * Fluss- oder Hafenbecken, so viele Meter unter der Grundplatte: Kaimauern, Grund und Wasserfläche. Nur Kulisse; die
   * Map muss den Rand so sichern, dass niemand hineinkommt.
   */
  pit?: number;
  /** Brückenplatte (Bereich über einem Becken), die bei einem Ereignis der Fluchtroute wegbricht: Name wie `Brush.part` */
  part?: string;
}

export interface FillStyle {
  mats: MaterialId[];
  hMin: number;
  hMax: number;
  /** Fassadendetails (Fenster etc.) */
  windows?: boolean;
  trim?: MaterialId;
  /**
   * Gehwege entlang der Gebäude: begehbare Bodenzellen (Bodenhöhe 0, ohne Dach) direkt an Gebäuden werden
   * 12 cm angehoben (mit Kollision – Stufe wird automatisch genommen), dazu ein Bordstein zur Straße.
   * Nur in Bereichen, die mindestens `minWidth` Meter breit sind (enge Gassen bleiben eben).
   */
  sidewalk?: { mat: MaterialId; curb: MaterialId; minWidth?: number };
}

/**
 * Hilfsklasse zum Aufbau von Maps. Alle Kollisionen entstehen aus denselben Brushes, die auch gerendert werden.
 */
/** Turmdrehkran: Höhe des Ballastblocks und Dicke der Eckstiele (Kollision und Darstellung) */
export const CRANE = { base: 2.4, post: 0.18 } as const;

/**
 * Kollision des Rettungshubschraubers (Deko 'vehicle'): Kabine, Heckausleger, Leitwerk in lokalen Achsen
 * (Bug nach −Z, Ursprung Kabinenmitte am Boden). Werte = asset.extras von apps/web/public/assets/props/heli.gltf.json
 * (tools/assets/convert_vehicle.mjs); apps/web/test/vehicle.test.ts prüft die Übereinstimmung.
 */
export const HELI_PARTS = [
  { hx: 1.15, y0: 0, y1: 3.105, z0: -3.138, z1: 3.138 },
  { hx: 0.837, y0: 1.595, y1: 3.099, z0: 3.145, z1: 5.845 },
  { hx: 1.272, y0: 2.475, y1: 3.803, z0: 5.845, z1: 7.266 },
] as const;

export class MapBuilder {
  readonly def: MapDef;

  constructor(meta: { id: string; name: string; subtitle: string; mode: MapDef['mode']; theme: ThemeId; half: number; height?: number }) {
    const h = meta.half;
    this.def = {
      id: meta.id,
      name: meta.name,
      subtitle: meta.subtitle,
      mode: meta.mode,
      theme: meta.theme,
      bounds: zone(-h, -2, -h, h, meta.height ?? 40, h),
      brushes: [],
      ramps: [],
      dynamics: [],
      decor: [],
      lights: [],
      spawns: { 1: [], 2: [] },
      bombsites: [],
      buyzones: { 1: [], 2: [] },
      callouts: [],
      floors: [],
    };
  }

  /** Name für alle Körper, die gerade entstehen (Deko mit `ev`) */
  private part?: string;

  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MaterialId, opts: Partial<Brush> = {}): Brush {
    const b: Brush = { min: V(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), max: V(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)), mat, ...(this.part ? { part: this.part } : null), ...opts };
    this.def.brushes.push(b);
    return b;
  }

  /** Körper, die erst mit dem Ereignis `part` entstehen (sim/zeEvents.ts) */
  late(part: string, build: () => void) {
    const keep = this.def.brushes;
    this.def.brushes = [];
    build();
    (this.def.late ??= []).push(...this.def.brushes.map((b) => ({ ...b, part })));
    this.def.brushes = keep;
  }

  /** Massiver Block von y0 bis y0+h. */
  block(x0: number, z0: number, x1: number, z1: number, h: number, mat: MaterialId, y0 = 0, opts: Partial<Brush> = {}) {
    return this.box(x0, y0, z0, x1, y0 + h, z1, mat, opts);
  }

  style(b: Brush, style: BrushStyle) {
    b.style = style;
    return b;
  }

  /** Wand entlang X (bei z), mit Öffnungen. */
  wallX(x0: number, x1: number, z: number, h: number, t: number, mat: MaterialId, openings: Opening[] = [], y0 = 0) {
    this.wallGeneric('x', Math.min(x0, x1), Math.max(x0, x1), z, h, t, mat, openings, y0);
  }

  /** Wand entlang Z (bei x), mit Öffnungen. */
  wallZ(z0: number, z1: number, x: number, h: number, t: number, mat: MaterialId, openings: Opening[] = [], y0 = 0) {
    this.wallGeneric('z', Math.min(z0, z1), Math.max(z0, z1), x, h, t, mat, openings, y0);
  }

  private wallGeneric(axis: 'x' | 'z', a0: number, a1: number, c: number, h: number, t: number, mat: MaterialId, openings: Opening[], y0: number) {
    const ops = [...openings].sort((p, q) => p.from - q.from);
    const seg = (s0: number, s1: number, yb: number, yt: number) => {
      if (s1 - s0 < 1e-3 || yt - yb < 1e-3) return;
      if (axis === 'x') this.box(s0, y0 + yb, c - t / 2, s1, y0 + yt, c + t / 2, mat);
      else this.box(c - t / 2, y0 + yb, s0, c + t / 2, y0 + yt, s1, mat);
    };
    let cur = a0;
    for (const o of ops) {
      seg(cur, o.from, 0, h);
      seg(o.from, o.to, o.top, h);
      if (o.bottom) seg(o.from, o.to, 0, o.bottom);
      cur = o.to;
    }
    seg(cur, a1, 0, h);
  }

  /** Treppe von (y0) nach (y1) entlang axis in Richtung dir; Stufen als massive Blöcke. */
  stairs(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, axis: 'x' | 'z', dir: 1 | -1, mat: MaterialId, steps?: number) {
    const rise = y1 - y0;
    const n = steps ?? Math.max(2, Math.ceil(rise / 0.3));
    const len = axis === 'x' ? x1 - x0 : z1 - z0;
    for (let i = 0; i < n; i++) {
      const top = y0 + (rise * (i + 1)) / n;
      const a = dir === 1 ? i / n : 1 - (i + 1) / n;
      const b = dir === 1 ? 1 : 1 - i / n;
      if (axis === 'x') this.box(x0 + len * a, y0 - 0.01, z0, x0 + len * b, top, z1, mat, { style: 'stairs' });
      else this.box(x0, y0 - 0.01, z0 + len * a, x1, top, z0 + len * b, mat, { style: 'stairs' });
    }
  }

  ramp(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, axis: 'x' | 'z', dir: 1 | -1, mat: MaterialId) {
    this.def.ramps.push({ min: V(Math.min(x0, x1), y0, Math.min(z0, z1)), max: V(Math.max(x0, x1), y1, Math.max(z0, z1)), axis, dir, mat });
  }

  crate(x: number, z: number, s = 1.2, y = 0, mat: MaterialId = 'crate') {
    return this.box(x - s / 2, y, z - s / 2, x + s / 2, y + s, z + s / 2, mat, { style: 'crate' });
  }

  /** Stapel aus Kisten (versetzt), höchstens 2 Ebenen. */
  crateStack(x: number, z: number, s = 1.2, levels = 2, y = 0, mat: MaterialId = 'crate') {
    this.crate(x, z, s, y, mat);
    if (levels > 1) this.crate(x + s * 0.05, z - s * 0.04, s * 0.9, y + s, mat);
  }

  /** Schiffscontainer 6.1 × 2.6 × 2.44 m. */
  container(x: number, z: number, along: 'x' | 'z', mat: MaterialId = 'container_red', y = 0) {
    const L = 6.1 / 2,
      W = 2.44 / 2,
      H = 2.6;
    if (along === 'x') return this.box(x - L, y, z - W, x + L, y + H, z + W, mat, { style: 'container' });
    return this.box(x - W, y, z - L, x + W, y + H, z + L, mat, { style: 'container' });
  }

  /** 2 × 2 Ölfässer (Höhe wie ein echtes 200-l-Fass, damit Modell und Kollision übereinstimmen). */
  barrels(x: number, z: number, y = 0) {
    return this.box(x - 0.6, y, z - 0.6, x + 0.6, y + 0.92, z + 0.6, 'metal_dark', { style: 'barrel_stack' });
  }

  spawn(team: 1 | 2, x: number, z: number, yaw: number, y = 0) {
    this.def.spawns[team].push({ pos: V(x, y, z), yaw } as SpawnPoint);
  }

  /** Angriffsweg der Bots über obere Ebenen: Zwischenpunkte [x, y, z] in Laufrichtung (Bombenplatz 0 = A, 1 = B) */
  attackVia(site: 0 | 1, ...via: [number, number, number][]) {
    (this.def.attackVia ??= []).push({ site, via: via.map(([x, y, z]) => V(x, y, z)) });
  }

  /** Mehrere Spawns in einem Raster ab (x,z) in Blickrichtung yaw. */
  spawnGrid(team: 1 | 2, x: number, z: number, yaw: number, cols = 5, rows = 2, gap = 1.6, y = 0) {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) this.spawn(team, x + (c - (cols - 1) / 2) * gap, z + r * gap * Math.sign(Math.cos(yaw) || 1), yaw, y);
  }

  /** `h`: bis zu dieser Höhe über dem Platz lässt sich die Bombe legen (auf Kisten ja, im Stockwerk darüber nicht) */
  site(name: 'A' | 'B', x0: number, z0: number, x1: number, z1: number, y = 0, h = 3.2) {
    this.def.bombsites.push({ name, zone: zone(x0, y - 1, z0, x1, y + h, z1) });
    this.callout(`Bombenplatz ${name}`, x0, z0, x1, z1, y);
    this.decor('site_marker', (x0 + x1) / 2, y + 0.02, (z0 + z1) / 2, { text: name, size: V(Math.min(4, (x1 - x0) * 0.3), 0, 0) });
  }

  buyzone(team: 1 | 2, x0: number, z0: number, x1: number, z1: number, y = 0) {
    this.def.buyzones[team].push(zone(x0, y - 2, z0, x1, y + 6, z1));
  }

  /** `h`: Höhe des Bereichs. Übereinander liegende Orte bekommen eine kleine Höhe, der obere steht zuerst. */
  callout(name: string, x0: number, z0: number, x1: number, z1: number, y = 0, h = 8) {
    this.def.callouts.push({ name, zone: zone(x0, y - (h < 8 ? 0.6 : 2), z0, x1, y + h, z1) });
  }

  /**
   * Begehbare Platte über einem anderen Weg (Brücke, Balkon, Galerie). `y` = Oberkante. Höhe darunter: y − t.
   */
  deck(x0: number, z0: number, x1: number, z1: number, y: number, mat: MaterialId, t = 0.35, under?: MaterialId) {
    if (under) {
      this.box(x0, y - t, z0, x1, y - 0.06, z1, under);
      this.box(x0, y - 0.06, z0, x1, y, z1, mat);
    } else this.box(x0, y - t, z0, x1, y, z1, mat);
    this.def.floors.push(floorOf(x0, z0, x1, z1, y));
  }

  /** Brüstung mit Handlauf entlang einer Achse, 1 m hoch: davor stehend sieht man darüber, geduckt nicht. */
  parapet(axis: 'x' | 'z', a0: number, a1: number, c: number, y: number, mat: MaterialId, rail: MaterialId = 'sandstone_dark', h = 1, t = 0.18) {
    const p0 = Math.min(a0, a1),
      p1 = Math.max(a0, a1);
    if (axis === 'x') {
      this.box(p0, y, c - t / 2, p1, y + h - 0.08, c + t / 2, mat);
      this.box(p0, y + h - 0.08, c - t / 2 - 0.04, p1, y + h, c + t / 2 + 0.04, rail);
    } else {
      this.box(c - t / 2, y, p0, c + t / 2, y + h - 0.08, p1, mat);
      this.box(c - t / 2 - 0.04, y + h - 0.08, p0, c + t / 2 + 0.04, y + h, p1, rail);
    }
  }

  /**
   * Wand mit gerahmten Öffnungen (Fenster/Türen): wie wallX/wallZ, dazu Laibung und Fensterbank, die 5 cm vorstehen.
   * Der Rahmen kollidiert, damit Optik und Schusslinie übereinstimmen. Fenster sind verglast (zerbrechlich).
   */
  facadeWall(axis: 'x' | 'z', a0: number, a1: number, c: number, h: number, t: number, mat: MaterialId, openings: Opening[], y0 = 0, frame: MaterialId = 'sandstone_dark') {
    if (axis === 'x') this.wallX(a0, a1, c, h, t, mat, openings, y0);
    else this.wallZ(a0, a1, c, h, t, mat, openings, y0);
    const w = 0.12,
      d = t / 2 + 0.05;
    const put = (s0: number, s1: number, yb: number, yt: number) => {
      if (axis === 'x') this.box(s0, y0 + yb, c - d, s1, y0 + yt, c + d, frame);
      else this.box(c - d, y0 + yb, s0, c + d, y0 + yt, s1, frame);
    };
    for (const o of openings) {
      const bot = o.bottom ?? 0;
      put(o.from - w, o.from, bot, o.top + w);
      put(o.to, o.to + w, bot, o.top + w);
      put(o.from, o.to, o.top, o.top + w);
      if (o.bottom) {
        put(o.from - w, o.to + w, bot - w, bot);
        if (o.glass !== false) this.panes(axis, o.from, o.to, c, y0 + bot, y0 + o.top);
      }
    }
  }

  /**
   * Wand mit Rolltor quer über einen Weg (sim/controls.ts): Öffnung g0…g1, `top` hoch, je ein Schalter pro Seite neben
   * dem Tor (`sw` = Ende, an dem er sitzt). `hp`: So viel hält es aus,
   * bis die Horde durchbricht; `push`: in diese Richtung beult es sich und fällt.
   */
  rollGate(id: string, name: string, axis: 'x' | 'z', a0: number, a1: number, c: number, h: number, mat: MaterialId, g0: number, g1: number, top: number, hp: number, push: 1 | -1, sw: 0 | 1 = 1) {
    const t = 0.5,
      s = sw ? g1 + 1.05 : g0 - 1.05;
    this.facadeWall(axis, a0, a1, c, h, t, mat, [{ from: g0, to: g1, top }], 0, 'container_yellow');
    const at = (side: 1 | -1) => (axis === 'x' ? { pos: V(s, 1.25, c + side * (t / 2 + 0.05)), yaw: side > 0 ? 0 : Math.PI } : { pos: V(c + side * (t / 2 + 0.05), 1.25, s), yaw: (side * Math.PI) / 2 });
    (this.def.gates ??= []).push({ id, name, kind: 'roll', axis, a0: g0, a1: g1, c, t: 0.16, y0: 0, y1: top, hp, push, switches: [at(1), at(-1)] });
  }

  /** Dicke der Scheiben und größte Breite am Stück: breitere Öffnungen bekommen mehrere, Kante an Kante */
  static readonly PANE = { t: 0.024, width: 2, gap: 0.012 };

  /** Zerbrechliche Scheiben in einer Öffnung (sim/glass.ts) */
  panes(axis: 'x' | 'z', a0: number, a1: number, c: number, y0: number, y1: number) {
    const P = MapBuilder.PANE;
    const n = Math.max(1, Math.ceil((a1 - a0) / P.width - 1e-6)),
      w = (a1 - a0 - P.gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      const s = a0 + i * (w + P.gap),
        e = s + w;
      (this.def.panes ??= []).push(axis === 'x' ? zone(s, y0, c - P.t / 2, e, y1, c + P.t / 2) : zone(c - P.t / 2, y0, s, c + P.t / 2, y1, e));
    }
  }

  /** Überdachte Bereiche (aus layout), für furnishInteriors() */
  private interiors: Area[] = [];

  /**
   * Richtet überdachte Räume ein: Regale, Spinde und Werkbänke an den Innenwänden (mit Kollision in Darstellungsgröße).
   * Ein Gegenstand wird nur gesetzt, wo hinter ihm auf ganzer Breite Wand ist (keine Durchgänge zustellen), der Raum
   * quer dazu mindestens 5 m misst, davor 0,9 m frei bleiben, kein Spawn näher als 6 m und kein Bombenplatz berührt
   * wird. Aufruf am Ende des Map-Aufbaus. Deterministisch.
   */
  furnishInteriors(opts: { kinds?: InteriorKind[]; chance?: number; seed?: number; rooms?: (a: Area) => boolean } = {}) {
    const kinds = opts.kinds ?? ['shelf', 'locker', 'workbench'],
      chance = opts.chance ?? 0.35,
      seed = opts.seed ?? 3;
    const spawns = [...this.def.spawns[1], ...this.def.spawns[2]];
    const solids = this.def.brushes.filter((b) => !b.noCollide && b.style !== 'proxy');
    const wallAt = (x: number, y: number, z: number) => solids.some((b) => x > b.min.x && x < b.max.x && y > b.min.y && y < b.max.y && z > b.min.z && z < b.max.z);
    const busy = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
      this.def.brushes.some((b) => !b.noCollide && b.max.y > y0 + 0.05 && b.min.y < y1 && b.min.x < x1 && b.max.x > x0 && b.min.z < z1 && b.max.z > z0) ||
      this.def.ramps.some((r) => r.min.x < x1 + 0.5 && r.max.x > x0 - 0.5 && r.min.z < z1 + 0.5 && r.max.z > z0 - 0.5) ||
      this.def.dynamics.some((d) => d.min.x < x1 + 1.5 && d.max.x > x0 - 1.5 && d.min.z < z1 + 1.5 && d.max.z > z0 - 1.5);
    // Wandteppiche, Netzpläne und Lagebretter nicht zustellen
    const rugs = this.def.decor.filter((d) => (d.kind === 'rug' && d.size && d.size.y > 0.5) || d.kind === 'metromap' || d.kind === 'evacboard');
    let n = 0;
    for (const a of this.interiors) {
      if (opts.rooms && !opts.rooms(a)) continue;
      const y = a.y ?? 0;
      const x0 = Math.min(a.x0, a.x1),
        x1 = Math.max(a.x0, a.x1),
        z0 = Math.min(a.z0, a.z1),
        z1 = Math.max(a.z0, a.z1);
      // Seiten: Wandlinie, Richtung entlang, Normale in den Raum, Raumtiefe quer
      const sides = [
        { o: [x0, z0], u: [1, 0], nrm: [0, 1], len: x1 - x0, depth: z1 - z0 },
        { o: [x1, z1], u: [-1, 0], nrm: [0, -1], len: x1 - x0, depth: z1 - z0 },
        { o: [x0, z1], u: [0, -1], nrm: [1, 0], len: z1 - z0, depth: x1 - x0 },
        { o: [x1, z0], u: [0, 1], nrm: [-1, 0], len: z1 - z0, depth: x1 - x0 },
      ];
      for (const sd of sides) {
        if (sd.depth < 5) continue;
        let t = 0.6;
        while (t < sd.len - 0.8) {
          const h = hash32(Math.round(sd.o[0] * 10) + 9000, Math.round(sd.o[1] * 10) + 9000, Math.round(t * 10), seed);
          const kind = kinds[(h >>> 6) % kinds.length];
          const [w, hgt0, d] = INTERIOR_PROPS[kind];
          const hgt = Math.min(hgt0, (a.roof ?? 4) - 0.6);
          if ((h % 1000) / 1000 >= chance || t + w > sd.len - 0.4) {
            t += 1;
            continue;
          }
          // Eckpunkte der Grundfläche
          const p0 = [sd.o[0] + sd.u[0] * t, sd.o[1] + sd.u[1] * t],
            p1 = [p0[0] + sd.u[0] * w + sd.nrm[0] * d, p0[1] + sd.u[1] * w + sd.nrm[1] * d];
          const fx0 = Math.min(p0[0], p1[0]),
            fx1 = Math.max(p0[0], p1[0]),
            fz0 = Math.min(p0[1], p1[1]),
            fz1 = Math.max(p0[1], p1[1]);
          const cx = (fx0 + fx1) / 2,
            cz = (fz0 + fz1) / 2;
          let ok = true;
          // Wand hinter dem Gegenstand auf ganzer Breite (+0,3 m), 15 cm außerhalb des Raums
          for (let s = -0.3; s <= w + 0.3 && ok; s += 0.3) {
            const wx = sd.o[0] + sd.u[0] * (t + s) - sd.nrm[0] * 0.15,
              wz = sd.o[1] + sd.u[1] * (t + s) - sd.nrm[1] * 0.15;
            ok = wallAt(wx, y + 1, wz) && wallAt(wx, y + Math.min(2.2, hgt), wz);
          }
          // Fläche frei, davor 0,9 m frei
          const fx = [fx0 - Math.abs(sd.u[0]) * 0.25 - (sd.nrm[0] < 0 ? 0.9 : 0), fx1 + Math.abs(sd.u[0]) * 0.25 + (sd.nrm[0] > 0 ? 0.9 : 0)];
          const fz = [fz0 - Math.abs(sd.u[1]) * 0.25 - (sd.nrm[1] < 0 ? 0.9 : 0), fz1 + Math.abs(sd.u[1]) * 0.25 + (sd.nrm[1] > 0 ? 0.9 : 0)];
          if (ok && busy(fx[0], y, fz[0], fx[1], y + hgt, fz[1])) ok = false;
          if (ok && rugs.some((r) => Math.abs(r.pos.y - y) < 3 && r.pos.x > fx0 - 0.9 && r.pos.x < fx1 + 0.9 && r.pos.z > fz0 - 0.9 && r.pos.z < fz1 + 0.9)) ok = false;
          if (ok && spawns.some((sp) => Math.hypot(sp.pos.x - cx, sp.pos.z - cz) < 6)) ok = false;
          if (ok && this.def.bombsites.some((bs) => cx > bs.zone.min.x - 1 && cx < bs.zone.max.x + 1 && cz > bs.zone.min.z - 1 && cz < bs.zone.max.z + 1)) ok = false;
          if (!ok) {
            t += 0.5;
            continue;
          }
          this.decor(kind, cx, y, cz, { yaw: Math.atan2(sd.nrm[0], sd.nrm[1]), size: V(w, hgt, d) });
          n++;
          t += w + 0.4 + ((h >>> 12) % 30) / 10;
        }
      }
    }
    return n;
  }

  /** Bordsteinkanten der Gehwege (aus layout), für streetFurniture() */
  private curbs: { x: number; z: number; dx: number; dz: number; cell: number }[] = [];

  /**
   * Stellt Straßenmobiliar (Hydranten, Mülltonnen, Stromkästen …) an die Bordsteinkante der Gehwege. Aufruf am
   * Ende des Map-Aufbaus: Gegenstände werden nur gesetzt, wo sie mit Abstand nichts anderes berühren (Wände,
   * Kisten, Türen, Rampen), nicht nahe Spawns oder auf Bombenplätzen, und mindestens `spacing` Meter auseinander.
   * Jeder Gegenstand hat eine Kollision in Modellgröße (decor()). Deterministisch (gleiche Map auf Server/Client).
   */
  streetFurniture(kinds: StreetPropKind[], opts: { every?: number; spacing?: number; seed?: number } = {}) {
    const every = opts.every ?? 4,
      spacing = opts.spacing ?? 9,
      seed = opts.seed ?? 1;
    const placed: { x: number; z: number }[] = [];
    const spawns = [...this.def.spawns[1], ...this.def.spawns[2]];
    const hits = (x0: number, z0: number, x1: number, z1: number) =>
      this.def.brushes.some((b) => {
        if (b.noCollide || b.max.y <= 0.2 || b.min.y > 2.2) return false;
        const m = b.id ? 1.6 : 0.5; // Türen: Platz zum Öffnen
        return b.min.x < x1 + m && b.max.x > x0 - m && b.min.z < z1 + m && b.max.z > z0 - m;
      }) ||
      this.def.ramps.some((r) => r.min.x < x1 + 0.8 && r.max.x > x0 - 0.8 && r.min.z < z1 + 0.8 && r.max.z > z0 - 0.8);
    for (const c of this.curbs) {
      const h = hash32(Math.round(c.x * 10) + 5000, Math.round(c.z * 10) + 5000, c.dx * 3 + c.dz + 7, seed);
      if (h % every !== 0) continue;
      const kind = kinds[(h >>> 8) % kinds.length];
      const [sx, sy, sz] = STREET_PROPS[kind];
      // Vorderseite (lokal +z) zur Straße; Achsen bei Drehung um 90° tauschen
      const yaw = Math.atan2(c.dx, c.dz);
      const off = c.cell / 2 - 0.3 - sz / 2;
      const x = c.x + c.dx * off,
        z = c.z + c.dz * off;
      const hx = (c.dx ? sz : sx) / 2,
        hz = (c.dx ? sx : sz) / 2;
      if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < spacing)) continue;
      if (spawns.some((s) => Math.hypot(s.pos.x - x, s.pos.z - z) < 5)) continue;
      if (this.def.bombsites.some((s) => x > s.zone.min.x - 1 && x < s.zone.max.x + 1 && z > s.zone.min.z - 1 && z < s.zone.max.z + 1)) continue;
      if (hits(x - hx, z - hz, x + hx, z + hz)) continue;
      void sy;
      this.decor(kind, x, 0.12, z, { yaw });
      placed.push({ x, z });
    }
    return placed.length;
  }

  /** Maschendrahtzaun zwischen zwei Punkten entlang einer Achse: nicht begehbar, Kugeln gehen durch */
  meshFence(x0: number, z0: number, x1: number, z1: number, h = 4.4, y = 0, part?: string) {
    const t = 0.04;
    this.box(Math.min(x0, x1) - t, y, Math.min(z0, z1) - t, Math.max(x0, x1) + t, y + h, Math.max(z0, z1) + t, 'metal_grate', { style: 'proxy', shootThrough: true, ...(part ? { part } : null) });
    this.decor('meshfence', x0, y, z0, { to: V(x1, y, z1), size: V(0, h, 0), ...(part ? { ev: part } : null) });
  }

  decor(kind: DecorKind, x: number, y: number, z: number, extra: Partial<Decor> = {}) {
    this.def.decor.push({ kind, pos: V(x, y, z), ...extra });
    // Karussell und Riesenrad: Nur die bewegten Teile gehören zum Ereignis, der Hubschrauber entsteht erst mit der Landung
    if (extra.ev && kind === 'vehicle') return this.late(extra.ev, () => this.decorBody(kind, x, y, z, extra));
    this.part = extra.ev && !(isCoverProp(kind) && COVER_PARTS[kind].some((p) => p.spin)) ? extra.ev : undefined;
    this.decorBody(kind, x, y, z, extra);
    this.part = undefined;
  }

  private decorBody(kind: DecorKind, x: number, y: number, z: number, extra: Partial<Decor>) {
    // Deko auf Spielerhöhe bekommt eine passende Kollision (keine „Geisterobjekte“). Die Darstellung im Client
    // verwendet exakt diese Maße, damit Kollision und Optik übereinstimmen.
    const solid = (hx: number, h: number, hz: number, mat: MaterialId) => this.box(x - hx, y, z - hz, x + hx, y + h, z + hz, mat, { style: 'proxy' });
    switch (kind) {
      case 'lamp':
        solid(0.12, 4.2, 0.12, 'metal_dark');
        break;
      case 'palm':
        solid(0.25, 3.2, 0.25, 'wood');
        break;
      case 'sakura':
      case 'acacia':
      case 'birch':
        // Stammhöhe bis zum Laubansatz
        solid(0.25, 2.2, 0.25, 'wood');
        break;
      case 'jacaranda': {
        // Stamm bis zur ersten Gabel, im Maß des Modells (19,5 m hoch)
        const k = (extra.size?.y ?? 14) / 19.5;
        solid(0.95 * k, 3.4 * k, 0.95 * k, 'wood');
        break;
      }
      case 'islandtree': {
        const k = (extra.size?.y ?? 4) / 3.4;
        solid(0.3 * k, 1.2 * k, 0.3 * k, 'wood');
        break;
      }
      case 'pine':
        solid(0.25, 2.4, 0.25, 'wood');
        break;
      case 'crane':
        // Ballastblock (über Kopfhöhe), darüber ein offener Gittermast: Kugeln gehen zwischen den vier Stielen hindurch,
        // Spieler nicht. Der Mast steht achsparallel, nur der Ausleger ist gedreht.
        {
          const h = extra.size?.y ?? 28,
            R = 1.2,
            t = CRANE.post,
            b = CRANE.base;
          solid(R, b, R, 'concrete');
          for (const sx of [-1, 1])
            for (const sz of [-1, 1]) {
              const px = x + sx * (R - t / 2),
                pz = z + sz * (R - t / 2);
              this.box(px - t / 2, y + b, pz - t / 2, px + t / 2, y + h, pz + t / 2, 'metal', { style: 'proxy' });
            }
          this.box(x - R, y + b, z - R, x + R, y + h, z + R, 'metal_grate', { style: 'proxy', shootThrough: true });
        }
        break;
      case 'vehicle':
        // Rettungshubschrauber: Kabine, Heckausleger und Leitwerk als eigene Kollisionskörper (Maße des Modells)
        this.vehicleParts(HELI_PARTS, x, y, z, extra.yaw ?? 0, 'metal_dark');
        break;
      case 'dome': {
        // Radarkuppel: gestufte Körper im Innern der Kugel (Radius size.x, Mittelpunkt 0,55 r über dem Sockel)
        const r = extra.size?.x ?? 2.6;
        for (const [k, a, b] of [
          [0.72, 0, 1.2],
          [0.55, 1.2, 1.42],
        ])
          this.box(x - r * k, y + r * a, z - r * k, x + r * k, y + r * b, z + r * k, 'metal', { style: 'proxy' });
        break;
      }
      case 'floodlight':
        solid(0.16, 5.2, 0.16, 'metal_dark');
        break;
      case 'snowbank': {
        const sz = extra.size ?? V(2, 0.8, 1.2);
        solid(sz.x / 2, sz.y, sz.z / 2, 'snow');
        break;
      }
      case 'target_stand':
        solid(0.1, 0.9, 0.1, 'metal_dark');
        break;
      case 'dumpster': {
        // Müllcontainer 2,0 × 1,4 × 1,08 m (Maße des Modells), nur in 90°-Schritten drehbar
        const q = Math.abs(Math.sin(extra.yaw ?? 0)) > 0.5;
        solid(q ? 0.54 : 1.0, 1.4, q ? 1.0 : 0.54, 'metal');
        break;
      }
      case 'shelf':
      case 'locker':
      case 'workbench': {
        // Breite an der Wand × Höhe × Tiefe (size), Drehung in 90°-Schritten
        const [w, h0, dd] = INTERIOR_PROPS[kind];
        const sz = extra.size ?? V(w, h0, dd);
        const q = Math.abs(Math.sin(extra.yaw ?? 0)) > 0.5;
        solid((q ? sz.z : sz.x) / 2, sz.y, (q ? sz.x : sz.z) / 2, kind === 'workbench' ? 'wood' : 'metal_dark');
        break;
      }
      default:
        // Fahrzeuge, Wagen, Zelte, Tanks …: Kollision folgt der Silhouette des Modells
        if (isCoverProp(kind)) this.vehicleParts(COVER_PARTS[kind], x, y, z, extra.yaw ?? 0, COVER_MAT[kind], extra.ev);
        break;
      case 'hydrant':
      case 'trashcan':
      case 'utility_box':
      case 'planter':
      case 'barrier': {
        // Modellmaße, Drehung in 90°-Schritten
        const [sx, sy, sz] = STREET_PROPS[kind];
        const q = Math.abs(Math.sin(extra.yaw ?? 0)) > 0.5;
        solid((q ? sz : sx) / 2, sy, (q ? sx : sz) / 2, kind === 'planter' ? 'wood' : kind === 'barrier' ? 'concrete' : 'metal');
        break;
      }
    }
  }

  /** Kollisionskörper eines Fahrzeugs, Drehung nur in 90°-Schritten (achsparallele Boxen). */
  private vehicleParts(parts: readonly VehiclePart[], x: number, y: number, z: number, yaw: number, mat: MaterialId, ev?: string) {
    const c = Math.round(Math.cos(yaw)),
      s = Math.round(Math.sin(yaw));
    for (const p of parts) {
      const xs = [(p.x ?? 0) - p.hx, (p.x ?? 0) + p.hx],
        zs = [p.z0, p.z1];
      const wx = xs.flatMap((lx) => zs.map((lz) => x + lx * c + lz * s));
      const wz = xs.flatMap((lx) => zs.map((lz) => z - lx * s + lz * c));
      this.box(Math.min(...wx), y + p.y0, Math.min(...wz), Math.max(...wx), y + p.y1, Math.max(...wz), mat, { style: 'proxy', ...(p.spin && ev ? { part: ev } : null) });
    }
  }

  /**
   * Parkt Autos als Deckung am Straßenrand (parallel zur Bordsteinkante, 0,4 m Abstand). Ein Platz wird nur genommen,
   * wenn die Fahrzeugfläche mit Rand frei ist, daneben noch mindestens `lane` Meter Straße frei bleiben (kein
   * zugestellter Durchgang), kein Spawn näher als 9 m liegt und kein Bombenplatz berührt wird. Aufruf nach dem
   * Layout und vor streetFurniture(). Deterministisch (gleiche Map auf Server und Client).
   */
  parkVehicles(opts: { max?: number; spacing?: number; lane?: number; seed?: number; kinds?: ('car_sedan' | 'van')[] } = {}) {
    const max = opts.max ?? 4,
      spacing = opts.spacing ?? 22,
      lane = opts.lane ?? 4,
      seed = opts.seed ?? 1,
      kinds = opts.kinds ?? ['car_sedan', 'van'];
    const placed: { x: number; z: number }[] = [];
    const spawns = [...this.def.spawns[1], ...this.def.spawns[2]];
    const blocked = (x0: number, z0: number, x1: number, z1: number, m: number) =>
      this.def.brushes.some((b) => {
        if (b.noCollide || b.max.y <= 0.05 || b.min.y >= 2.5) return false;
        // Gehwege (flach) dürfen nur nicht überlappt werden, alles Höhere braucht Abstand
        const mm = b.max.y <= 0.3 ? 0 : m;
        return b.min.x < x1 + mm && b.max.x > x0 - mm && b.min.z < z1 + mm && b.max.z > z0 - mm;
      }) ||
      this.def.ramps.some((r) => r.min.x < x1 + m && r.max.x > x0 - m && r.min.z < z1 + m && r.max.z > z0 - m) ||
      this.def.dynamics.some((d) => d.min.x < x1 + 2 && d.max.x > x0 - 2 && d.min.z < z1 + 2 && d.max.z > z0 - 2);
    const order = this.curbs
      .map((c) => ({ c, h: hash32(Math.round(c.x * 10) + 7000, Math.round(c.z * 10) + 7000, c.dx * 3 + c.dz + 11, seed) }))
      .sort((a, b) => a.h - b.h);
    for (const { c, h } of order) {
      if (placed.length >= max) break;
      const kind = kinds[(h >>> 8) % kinds.length];
      const parts = CAR_PARTS[kind];
      const hw = Math.max(...parts.map((p) => p.hx)),
        hl = Math.max(...parts.map((p) => Math.max(-p.z0, p.z1)));
      // Bordsteinkante liegt cell/2 vor der Gehweg-Zellmitte; das Auto steht 0,4 m davor in der Straße
      const off = c.cell / 2 + 0.4 + hw;
      const x = c.x + c.dx * off,
        z = c.z + c.dz * off;
      const along = c.dx !== 0 ? 'z' : 'x';
      const ex = along === 'z' ? hw : hl,
        ez = along === 'z' ? hl : hw;
      if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < spacing)) continue;
      if (spawns.some((s) => Math.hypot(s.pos.x - x, s.pos.z - z) < 9)) continue;
      if (this.def.bombsites.some((s) => x + ex > s.zone.min.x - 2 && x - ex < s.zone.max.x + 2 && z + ez > s.zone.min.z - 2 && z - ez < s.zone.max.z + 2)) continue;
      if (blocked(x - ex, z - ez, x + ex, z + ez, 0.5)) continue;
      // Freie Fahrspur neben dem Auto (auf der Straßenseite) über die ganze Länge
      const fx0 = c.dx > 0 ? x + ex : c.dx < 0 ? x - ex - lane : x - ex,
        fx1 = c.dx > 0 ? x + ex + lane : c.dx < 0 ? x - ex : x + ex,
        fz0 = c.dz > 0 ? z + ez : c.dz < 0 ? z - ez - lane : z - ez,
        fz1 = c.dz > 0 ? z + ez + lane : c.dz < 0 ? z - ez : z + ez;
      if (blocked(fx0, fz0, fx1, fz1, 0)) continue;
      // Liegt die Fläche vollständig in der Map?
      const B = this.def.bounds;
      if (fx0 < B.min.x + 1 || fx1 > B.max.x - 1 || fz0 < B.min.z + 1 || fz1 > B.max.z - 1) continue;
      // Längsachse parallel zur Bordsteinkante; Front zufällig in eine der beiden Richtungen
      const yaw = (along === 'z' ? 0 : Math.PI / 2) + ((h >>> 4) & 1 ? Math.PI : 0);
      this.decor(kind, x, 0, z, { yaw });
      placed.push({ x, z });
    }
    return placed.length;
  }

  light(x: number, y: number, z: number, color: number, intensity = 8, distance = 14, important = false) {
    this.def.lights.push({ pos: V(x, y, z), color, intensity, distance, important } as LightDef);
  }

  door(id: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MaterialId, openOffset: Vec3, startOpen = false) {
    const d: DynamicBrush = { id, min: V(x0, y0, z0), max: V(x1, y1, z1), mat, openOffset, startOpen };
    this.def.dynamics.push(d);
    return d;
  }

  /** Bebauung (layout) im Bereich auf eine feste Höhe kürzen, z. B. hinter einem Schiff; ihre Dachkanten entfallen. */
  lowerRoofs(x0: number, z0: number, x1: number, z1: number, h: number) {
    const inside = (b: Brush) => b.min.x >= x0 - 0.2 && b.max.x <= x1 + 0.2 && b.min.z >= z0 - 0.2 && b.max.z <= z1 + 0.2;
    this.def.brushes = this.def.brushes.filter((b) => !(b.style === 'trim' && inside(b)));
    for (const b of this.def.brushes) if (inside(b) && b.max.y > h) b.max.y = h;
  }

  /**
   * Layout-Generator: Alles, was nicht begehbar ist, wird zu Gebäudeblöcken (Greedy-Meshing auf einem Raster).
   * So entstehen geschlossene Maps ohne Löcher und ohne unsichtbare Wände.
   */
  layout(areas: Area[], fill: FillStyle, groundMat: MaterialId, cell = 2) {
    this.interiors.push(...areas.filter((a) => a.roof));
    // Laufflächen für die Minimap; spätere Bereiche überdecken frühere
    for (const a of areas) if (!a.pit) this.def.floors.push({ ...floorOf(a.x0, a.z0, a.x1, a.z1, a.y ?? 0, a.roof), ...(a.smooth || a.room ? { smooth: true } : {}), ...(a.room ? { room: a.room } : {}) });
    const half = this.def.bounds.max.x;
    const n = Math.round((half * 2) / cell);
    const idx = (i: number, j: number) => j * n + i;
    const walk = new Int16Array(n * n).fill(-1);
    areas.forEach((a, ai) => {
      const i0 = Math.max(0, Math.round((Math.min(a.x0, a.x1) + half) / cell));
      const i1 = Math.min(n, Math.round((Math.max(a.x0, a.x1) + half) / cell));
      const j0 = Math.max(0, Math.round((Math.min(a.z0, a.z1) + half) / cell));
      const j1 = Math.min(n, Math.round((Math.max(a.z0, a.z1) + half) / cell));
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) walk[idx(i, j)] = ai;
    });
    // Grundplatte, um die Becken herum in Streifen zerlegt
    let slab = [{ x0: -half, z0: -half, x1: half, z1: half }];
    for (const p of areas) {
      if (!p.pit) continue;
      slab = slab.flatMap((r) => {
        const x0 = Math.max(r.x0, p.x0),
          x1 = Math.min(r.x1, p.x1),
          z0 = Math.max(r.z0, p.z0),
          z1 = Math.min(r.z1, p.z1);
        if (x0 >= x1 || z0 >= z1) return [r];
        return [
          { ...r, z1: z0 },
          { ...r, z0: z1 },
          { x0: r.x0, x1: x0, z0, z1 },
          { x0: x1, x1: r.x1, z0, z1 },
        ].filter((q) => q.x1 > q.x0 && q.z1 > q.z0);
      });
      const y = -p.pit,
        wall = p.mat ?? 'concrete_dark';
      this.box(p.x0, y - 1.1, p.z0, p.x1, y - 0.1, p.z1, wall);
      // Kaimauern unter der Grundplatte
      this.box(p.x0 - 0.5, y - 1, p.z0 - 0.5, p.x0, -1, p.z1 + 0.5, wall);
      this.box(p.x1, y - 1, p.z0 - 0.5, p.x1 + 0.5, -1, p.z1 + 0.5, wall);
      this.box(p.x0, y - 1, p.z0 - 0.5, p.x1, -1, p.z0, wall);
      this.box(p.x0, y - 1, p.z1, p.x1, -1, p.z1 + 0.5, wall);
      this.decor('water', p.x0, y, p.z0, { to: V(p.x1, y, p.z1) });
    }
    for (const r of slab) this.box(r.x0, -1, r.z0, r.x1, 0, r.z1, groundMat);
    // Brücken: später genannte Bereiche liegen als Platte über dem Becken, das Wasser läuft darunter durch
    areas.forEach((p, i) => {
      if (!p.pit) return;
      for (const a of areas.slice(i + 1)) {
        if (a.pit) continue;
        const x0 = Math.max(a.x0, p.x0),
          x1 = Math.min(a.x1, p.x1),
          z0 = Math.max(a.z0, p.z0),
          z1 = Math.min(a.z1, p.z1);
        if (x0 < x1 && z0 < z1) this.box(x0, -0.8, z0, x1, 0, z1, groundMat, a.part ? { part: a.part } : {});
      }
    });

    // Greedy-Meshing generischer Zellmengen
    const greedy = (pred: (i: number, j: number) => boolean, emit: (i0: number, j0: number, i1: number, j1: number) => void) => {
      const used = new Uint8Array(n * n);
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          if (used[idx(i, j)] || !pred(i, j)) continue;
          let w = 1;
          while (i + w < n && !used[idx(i + w, j)] && pred(i + w, j)) w++;
          let h = 1;
          outer: while (j + h < n) {
            for (let k = 0; k < w; k++) if (used[idx(i + k, j + h)] || !pred(i + k, j + h)) break outer;
            h++;
          }
          for (let jj = j; jj < j + h; jj++) for (let ii = i; ii < i + w; ii++) used[idx(ii, jj)] = 1;
          emit(i, j, i + w, j + h);
        }
    };
    const X = (i: number) => -half + i * cell;

    // Gebäude-Füllung: Blöcke begrenzter Größe für Höhenvariation
    const maxBlock = 6;
    greedy(
      (i, j) => walk[idx(i, j)] < 0,
      (i0, j0, i1, j1) => {
        for (let bj = j0; bj < j1; bj += maxBlock)
          for (let bi = i0; bi < i1; bi += maxBlock) {
            const ei = Math.min(i1, bi + maxBlock),
              ej = Math.min(j1, bj + maxBlock);
            const hsh = hash32(bi, bj, 77);
            const h = fill.hMin + ((hsh % 1000) / 1000) * (fill.hMax - fill.hMin);
            // Höhe muss benachbarte erhöhte Flächen deutlich überragen
            let nearY = 4.5;
            for (let j = Math.max(0, bj - 1); j < Math.min(n, ej + 1); j++)
              for (let i = Math.max(0, bi - 1); i < Math.min(n, ei + 1); i++) {
                const a = walk[idx(i, j)];
                if (a >= 0) nearY = Math.max(nearY, (areas[a].y ?? 0) + (areas[a].roof ?? 0) + (areas[a].rise ?? 4.5));
              }
            const mat = fill.mats[(hsh >>> 10) % fill.mats.length];
            const top = Math.max(h, nearY);
            const b = this.box(X(bi), 0, X(bj), X(ei), Math.round(top * 2) / 2, X(ej), mat);
            if (fill.trim) this.box(X(bi) - 0.12, b.max.y, X(bj) - 0.12, X(ei) + 0.12, b.max.y + 0.35, X(ej) + 0.12, fill.trim, { style: 'trim', noCollide: true });
          }
      },
    );

    // Erhöhte Plattformen & Dächer
    const levelKey = (a: Area) => [a.y ?? 0, a.roof ?? 0, a.mat ?? '', a.roofMat ?? '', a.base ?? '', a.cap ?? '', a.smooth ? 's' : ''].join('|');
    const levels = new Map<string, Area>();
    areas.forEach((a) => {
      if ((a.y ?? 0) > 0 || a.roof) levels.set(levelKey(a), a);
    });
    for (const [key, proto] of levels) {
      greedy(
        (i, j) => {
          const a = walk[idx(i, j)];
          if (a < 0) return false;
          return levelKey(areas[a]) === key;
        },
        (i0, j0, i1, j1) => {
          const y = proto.y ?? 0;
          const base = proto.base;
          if (y > 0 && base) {
            this.box(X(i0), 0, X(j0), X(i1), y - 0.1, X(j1), base);
            this.box(X(i0), y - 0.1, X(j0), X(i1), y, X(j1), proto.mat ?? base);
          } else if (y > 0) this.box(X(i0), 0, X(j0), X(i1), y, X(j1), proto.mat ?? fill.mats[0]);
          if (proto.roof) {
            const top = y + proto.roof;
            this.box(X(i0), top, X(j0), X(i1), top + 0.6, X(j1), proto.roofMat ?? 'concrete_dark');
            if (base) {
              const cap = top + 0.6 + (proto.cap ?? 1.2);
              this.box(X(i0), top + 0.6, X(j0), X(i1), cap, X(j1), base);
              if (fill.trim) this.box(X(i0) - 0.12, cap, X(j0) - 0.12, X(i1) + 0.12, cap + 0.35, X(j1) + 0.12, fill.trim, { style: 'trim', noCollide: true });
            }
          }
        },
      );
    }
    // Gehwege + Bordsteine
    if (fill.sidewalk) {
      const sw = fill.sidewalk;
      const H = 0.12;
      const isB = (i: number, j: number) => i >= 0 && j >= 0 && i < n && j < n && walk[idx(i, j)] < 0;
      const ok = (i: number, j: number) => {
        if (i < 0 || j < 0 || i >= n || j >= n) return false;
        const a = walk[idx(i, j)];
        if (a < 0) return false;
        const ar = areas[a];
        if ((ar.y ?? 0) > 0 || ar.roof || ar.noSidewalk || ar.pit) return false;
        return Math.min(Math.abs(ar.x1 - ar.x0), Math.abs(ar.z1 - ar.z0)) >= (sw.minWidth ?? 10);
      };
      const side = new Uint8Array(n * n);
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          if (!ok(i, j)) continue;
          let near = false;
          for (let dj = -1; dj <= 1 && !near; dj++) for (let di = -1; di <= 1 && !near; di++) if ((di || dj) && isB(i + di, j + dj)) near = true;
          if (near) side[idx(i, j)] = 1;
        }
      const isS = (i: number, j: number) => i >= 0 && j >= 0 && i < n && j < n && side[idx(i, j)] === 1;
      greedy(
        (i, j) => isS(i, j),
        (i0, j0, i1, j1) => {
          this.box(X(i0), 0, X(j0), X(i1), H, X(j1), sw.mat);
        },
      );
      // Bordstein (nur Optik, 1 cm über dem Gehweg gegen Z-Fighting): an Kanten zur Straße, zu Kanten-Läufen zusammengefasst
      const street = (i: number, j: number) => i >= 0 && j >= 0 && i < n && j < n && walk[idx(i, j)] >= 0 && !isS(i, j) && (areas[walk[idx(i, j)]].y ?? 0) === 0 && !areas[walk[idx(i, j)]].pit;
      const W = 0.18;
      const runs = (dir: 0 | 1 | 2 | 3) => {
        const [di, dj] = [[-1, 0], [1, 0], [0, -1], [0, 1]][dir];
        const alongI = dir >= 2; // Kante parallel zu x
        for (let a = 0; a < n; a++) {
          let start = -1;
          for (let b = 0; b <= n; b++) {
            const i = alongI ? b : a,
              j = alongI ? a : b;
            const edge = b < n && isS(i, j) && street(i + di, j + dj);
            if (edge && start < 0) start = b;
            if (!edge && start >= 0) {
              const c0 = X(start),
                c1 = X(b);
              if (alongI) {
                const zE = dj < 0 ? X(a) : X(a + 1);
                this.box(c0, 0, dj < 0 ? zE : zE - W, c1, H + 0.01, dj < 0 ? zE + W : zE, sw.curb, { noCollide: true });
              } else {
                const xE = di < 0 ? X(a) : X(a + 1);
                this.box(di < 0 ? xE : xE - W, 0, c0, di < 0 ? xE + W : xE, H + 0.01, c1, sw.curb, { noCollide: true });
              }
              start = -1;
            }
          }
        }
      };
      for (const d of [0, 1, 2, 3] as const) runs(d);
      // Bordsteinkanten für streetFurniture(): Zellmitte + Richtung zur Straße
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          if (!isS(i, j)) continue;
          for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const)
            if (street(i + di, j + dj)) this.curbs.push({ x: X(i) + cell / 2, z: X(j) + cell / 2, dx: di, dz: dj, cell });
        }
    }
    // Bodenbeläge (nur Optik: dünne Auflage auf y=0 für abweichende Materialien)
    for (const a of areas) {
      if ((a.y ?? 0) === 0 && a.mat && a.mat !== groundMat && !a.pit) {
        this.box(a.x0, -0.2, a.z0, a.x1, 0.012, a.z1, a.mat, { noCollide: true });
      }
    }
    return { walk, n, cell, half };
  }
}
