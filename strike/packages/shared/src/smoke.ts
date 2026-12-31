import type { Vec3 } from './math';
import type { CollisionWorld } from './world/collision';

/**
 * Rauch als Volumen aus Zellen. Von der Granate aus breitet er sich durch freien Raum aus: durch Türen und um Ecken,
 * nicht durch Wände. Die Zahl der Zellen ist fest – im engen Gang zieht er deshalb weiter als auf dem Platz.
 * Splittergranaten reißen ein Loch, Schüsse schneiden kurz einen Tunnel. Server (Sicht der Bots, Blendgranaten) und
 * Client (Bild) rechnen aus Ort und Alter dieselbe Dichte aus; übertragen wird nur der Ort.
 */
export const SMOKE = {
  /** Kantenlänge einer Zelle (m) */
  cell: 0.6,
  /** So viele Zellen füllt eine Granate (≈ 160 m³) */
  cells: 740,
  /** Steigen kostet mehr als Ziehen – die Wolke wird breiter als hoch */
  upCost: 1.2,
  /** Zeit bis zur vollen Größe, Auflösen am Ende (s) */
  spread: 1.5,
  fadeOut: 2.2,
  /** Schwächung je Meter dichten Rauchs (nur Darstellung) */
  sigma: 3.6,
  /** Ab so viel Metern dichten Rauchs ist die Sicht verdeckt */
  blockDepth: 0.8,
  /** Splittergranate: Halbmesser etwa wie die ganze Wolke, sonst bliebe ringsum eine blickdichte Schale stehen */
  blast: { radius: 4.4, open: 0.12, hold: 1.1, close: 1.7 },
  /** Ab diesem Anteil des Halbmessers wird der Lochrand weich */
  holeSoft: 0.7,
  tunnel: { open: 0.03, hold: 0.22, close: 0.7 },
  /** Tunnel-Halbmesser je Waffenart (m) */
  tunnelRadius: { pistol: 0.17, smg: 0.18, rifle: 0.23, dmr: 0.3, sniper: 0.42, shotgun: 0.2, lmg: 0.25 } as Record<string, number>,
  /** Höchstens so viele Löcher gleichzeitig (die ältesten schließen sich zuerst) */
  maxHoles: 12,
} as const;

/** Halbmesser des Tunnels, den eine Kugel dieser Waffe schneidet */
export const smokeTunnel = (def: { category: string }) => SMOKE.tunnelRadius[def.category] ?? 0.18;

/** Rastergröße: x/z ±14 Zellen, y −4 … +8 */
export const SMOKE_NX = 29,
  SMOKE_NY = 13,
  SMOKE_NZ = 29;
const HX = 14,
  DY = 4,
  HZ = 14;
const SIZE = SMOKE_NX * SMOKE_NY * SMOKE_NZ;
const idx = (i: number, j: number, k: number) => i + j * SMOKE_NX + k * SMOKE_NX * SMOKE_NY;

/** Loch im Rauch: Strecke a–b mit Halbmesser r, entstanden bei `t` (Uhr des Aufrufers) */
export interface SmokeHole {
  a: Vec3;
  b: Vec3;
  r: number;
  t: number;
  blast: boolean;
}

/** Öffnung eines Lochs 0..1 */
export function holeOpen(h: Pick<SmokeHole, 't' | 'blast'>, now: number): number {
  const c = h.blast ? SMOKE.blast : SMOKE.tunnel;
  const age = now - h.t;
  if (age < 0) return 0;
  if (age < c.open) return age / c.open;
  const left = 1 - (age - c.open - c.hold) / c.close;
  return Math.max(0, Math.min(1, left));
}
const holeLife = (h: SmokeHole) => {
  const c = h.blast ? SMOKE.blast : SMOKE.tunnel;
  return c.open + c.hold + c.close;
};

const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Wie weit die Front bei Alter `age` ist (0..1): schießt heraus und wird dann langsamer */
export const smokeFront = (age: number) => {
  const t = Math.max(0, Math.min(1, age / SMOKE.spread));
  return 1 - (1 - t) * (1 - t) * (1 - t);
};
/** Dichte-Faktor am Ende der Lebensdauer (`left` = Restzeit) */
export const smokeFade = (left: number) => smooth(0, SMOKE.fadeOut, left);

/** Kleiner Binärheap (Kosten, Zelle) */
class Heap {
  private c: number[] = [];
  private v: number[] = [];
  get size() {
    return this.c.length;
  }
  push(cost: number, val: number) {
    let i = this.c.length;
    this.c.push(cost);
    this.v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.c[p] <= this.c[i]) break;
      this.swap(i, p);
      i = p;
    }
  }
  pop(): [number, number] {
    const out: [number, number] = [this.c[0], this.v[0]];
    const c = this.c.pop()!,
      v = this.v.pop()!;
    if (this.c.length) {
      this.c[0] = c;
      this.v[0] = v;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        if (l < this.c.length && this.c[l] < this.c[m]) m = l;
        if (r < this.c.length && this.c[r] < this.c[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return out;
  }
  private swap(a: number, b: number) {
    const c = this.c[a];
    this.c[a] = this.c[b];
    this.c[b] = c;
    const v = this.v[a];
    this.v[a] = this.v[b];
    this.v[b] = v;
  }
}

const STEPS: [number, number, number, number][] = [];
for (let dx = -1; dx <= 1; dx++)
  for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) if (dx || dy || dz) STEPS.push([dx, dy, dz, Math.hypot(dx, dy * SMOKE.upCost, dz) * SMOKE.cell]);

export class SmokeVolume {
  /**
   * Füllung je Zelle: 0 = nie gefüllt, sonst 255 (zuerst erreicht) … 128 (zuletzt erreicht). Zwischen den Zellmitten
   * wird linear gemischt – genau wie die Grafikkarte die 3D-Textur liest.
   */
  readonly grid = new Uint8Array(SIZE);
  /** Mitte der Zelle (0, 0, 0) */
  readonly origin: Vec3;
  /** Grenzen des gefüllten Bereichs (Welt) */
  readonly min: Vec3;
  readonly max: Vec3;
  /** Zahl gefüllter Zellen */
  readonly count: number;
  readonly holes: SmokeHole[] = [];

  constructor(world: CollisionWorld, pos: Vec3) {
    const C = SMOKE.cell;
    // knapp über dem Boden beginnen; unter niedriger Decke entsprechend tiefer
    const up = world.raycast(pos, { x: 0, y: 1, z: 0 }, 0.5, { ignoreShootThrough: true, stopAtPanes: true });
    const sy = pos.y + Math.min(0.25, up ? up.t * 0.5 : 0.25);
    this.origin = { x: pos.x - HX * C, y: sy - DY * C, z: pos.z - HZ * C };
    const o = this.origin;
    const at = (i: number, j: number, k: number) => ({ x: o.x + i * C, y: o.y + j * C, z: o.z + k * C });
    // Durchgang zwischen Nachbarzellen: je Zelle 3 Richtungen (+x, +y, +z), 0 = unbekannt, 1 = zu, 2 = offen
    const face = new Uint8Array(SIZE * 3);
    const open = (i: number, j: number, k: number, axis: 0 | 1 | 2, dir: number): boolean => {
      if (dir < 0) {
        if (axis === 0) i--;
        else if (axis === 1) j--;
        else k--;
      }
      const ni = i + (axis === 0 ? 1 : 0),
        nj = j + (axis === 1 ? 1 : 0),
        nk = k + (axis === 2 ? 1 : 0);
      if (i < 0 || j < 0 || k < 0 || ni >= SMOKE_NX || nj >= SMOKE_NY || nk >= SMOKE_NZ) return false;
      const f = idx(i, j, k) * 3 + axis;
      if (!face[f]) face[f] = world.lineOfSight(at(i, j, k), at(ni, nj, nk), true) ? 2 : 1;
      return face[f] === 2;
    };
    const diag = (i: number, j: number, k: number, a: 0 | 2, da: number, b: 1 | 2, db: number): boolean => {
      const ia = i + (a === 0 ? da : 0),
        ka = k + (a === 2 ? da : 0);
      const jb = j + (b === 1 ? db : 0),
        kb = k + (b === 2 ? db : 0);
      return (open(i, j, k, a, da) && open(ia, j, ka, b, db)) || (open(i, j, k, b, db) && open(i, jb, kb, a, da));
    };
    const pass = (i: number, j: number, k: number, dx: number, dy: number, dz: number): boolean => {
      const n = (dx ? 1 : 0) + (dy ? 1 : 0) + (dz ? 1 : 0);
      if (n === 1) return dx ? open(i, j, k, 0, dx) : dy ? open(i, j, k, 1, dy) : open(i, j, k, 2, dz);
      if (n === 2) return !dz ? diag(i, j, k, 0, dx, 1, dy) : !dx ? diag(i, j, k, 2, dz, 1, dy) : diag(i, j, k, 0, dx, 2, dz);
      return (diag(i, j, k, 0, dx, 2, dz) && open(i + dx, j, k + dz, 1, dy)) || (open(i, j, k, 1, dy) && diag(i, j + dy, k, 0, dx, 2, dz));
    };
    // Wegstrecke (geo) und Kosten: Mischung aus Weg und Luftlinie, damit die Wolke im Freien rund bleibt
    const geo = new Float32Array(SIZE).fill(1e9);
    const cost = new Float32Array(SIZE).fill(1e9);
    const done = new Uint8Array(SIZE);
    const heap = new Heap();
    const s0 = idx(HX, DY, HZ);
    geo[s0] = cost[s0] = 0;
    heap.push(0, s0);
    const order: number[] = [];
    while (heap.size && order.length < SMOKE.cells) {
      const [c, n] = heap.pop();
      if (done[n]) continue;
      done[n] = 1;
      order.push(n);
      const i = n % SMOKE_NX,
        j = Math.floor(n / SMOKE_NX) % SMOKE_NY,
        k = Math.floor(n / (SMOKE_NX * SMOKE_NY));
      for (const [dx, dy, dz, len] of STEPS) {
        const ni = i + dx,
          nj = j + dy,
          nk = k + dz;
        if (ni < 0 || nj < 0 || nk < 0 || ni >= SMOKE_NX || nj >= SMOKE_NY || nk >= SMOKE_NZ) continue;
        const m = idx(ni, nj, nk);
        if (done[m] || geo[n] + len >= geo[m]) continue;
        if (!pass(i, j, k, dx, dy, dz)) continue;
        geo[m] = geo[n] + len;
        const air = Math.hypot(ni - HX, (nj - DY) * SMOKE.upCost, nk - HZ) * C;
        const cm = Math.max(c, 0.6 * geo[m] + 0.4 * air);
        if (cm < cost[m]) {
          cost[m] = cm;
          heap.push(cm, m);
        }
      }
    }
    const far = Math.max(1e-3, cost[order[order.length - 1]]);
    const lo = [SMOKE_NX, SMOKE_NY, SMOKE_NZ],
      hi = [0, 0, 0];
    for (const n of order) {
      this.grid[n] = 255 - Math.round((cost[n] / far) * 127);
      const p = [n % SMOKE_NX, Math.floor(n / SMOKE_NX) % SMOKE_NY, Math.floor(n / (SMOKE_NX * SMOKE_NY))];
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a], p[a]);
        hi[a] = Math.max(hi[a], p[a]);
      }
    }
    this.count = order.length;
    // Zellen, deren Mitte in der Wand steckt, übernehmen den Rauch des Nachbarn – sonst bliebe vor jeder Wand ein Spalt
    const fill: [number, number][] = [];
    for (const n of order) {
      const i = n % SMOKE_NX,
        j = Math.floor(n / SMOKE_NX) % SMOKE_NY,
        k = Math.floor(n / (SMOKE_NX * SMOKE_NY));
      for (let a = 0 as 0 | 1 | 2; a < 3; a++)
        for (const d of [-1, 1]) {
          const ni = i + (a === 0 ? d : 0),
            nj = j + (a === 1 ? d : 0),
            nk = k + (a === 2 ? d : 0);
          if (ni < 0 || nj < 0 || nk < 0 || ni >= SMOKE_NX || nj >= SMOKE_NY || nk >= SMOKE_NZ) continue;
          const m = idx(ni, nj, nk);
          if (this.grid[m] || open(i, j, k, a, d)) continue;
          const back = world.raycast(at(ni, nj, nk), { x: a === 0 ? -d : 0, y: a === 1 ? -d : 0, z: a === 2 ? -d : 0 }, C, { ignoreShootThrough: true, stopAtPanes: true });
          if (back && back.t < 0.01) fill.push([m, this.grid[n]]);
        }
    }
    for (const [m, v] of fill) this.grid[m] = Math.max(this.grid[m], v);
    this.min = { x: o.x + (lo[0] - 1) * C, y: o.y + (lo[1] - 1) * C, z: o.z + (lo[2] - 1) * C };
    this.max = { x: o.x + (hi[0] + 1) * C, y: o.y + (hi[1] + 1) * C, z: o.z + (hi[2] + 1) * C };
  }

  /** Füllwert 0..1 an einem Punkt (linear zwischen den Zellmitten) */
  private value(x: number, y: number, z: number): number {
    const C = SMOKE.cell;
    const fx = (x - this.origin.x) / C,
      fy = (y - this.origin.y) / C,
      fz = (z - this.origin.z) / C;
    const i = Math.floor(fx),
      j = Math.floor(fy),
      k = Math.floor(fz);
    if (i < 0 || j < 0 || k < 0 || i >= SMOKE_NX - 1 || j >= SMOKE_NY - 1 || k >= SMOKE_NZ - 1) return 0;
    const u = fx - i,
      v = fy - j,
      w = fz - k;
    const g = this.grid,
      n = idx(i, j, k),
      Y = SMOKE_NX,
      Z = SMOKE_NX * SMOKE_NY;
    const a = (g[n] * (1 - u) + g[n + 1] * u) * (1 - v) + (g[n + Y] * (1 - u) + g[n + Y + 1] * u) * v;
    const b = (g[n + Z] * (1 - u) + g[n + Z + 1] * u) * (1 - v) + (g[n + Z + Y] * (1 - u) + g[n + Z + Y + 1] * u) * v;
    return (a * (1 - w) + b * w) / 255;
  }

  /** Dichte 0..1 ohne Löcher: `front` siehe smokeFront */
  body(x: number, y: number, z: number, front: number): number {
    const edge = 1 - 0.5 * front;
    return smooth(edge - 0.32, edge + 0.02, this.value(x, y, z));
  }

  /** Anteil Rauch, den die Löcher übrig lassen (0..1) */
  private holed(x: number, y: number, z: number, now: number): number {
    let keep = 1;
    for (const h of this.holes) {
      const open = holeOpen(h, now);
      if (open <= 0) continue;
      const dx = h.b.x - h.a.x,
        dy = h.b.y - h.a.y,
        dz = h.b.z - h.a.z;
      const l2 = dx * dx + dy * dy + dz * dz;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - h.a.x) * dx + (y - h.a.y) * dy + (z - h.a.z) * dz) / l2)) : 0;
      const d = Math.hypot(h.a.x + dx * t - x, h.a.y + dy * t - y, h.a.z + dz * t - z);
      keep = Math.min(keep, 1 - open * (1 - smooth(h.r * SMOKE.holeSoft, h.r, d)));
    }
    return keep;
  }

  /** Meter dichten Rauchs auf der Strecke a–b (bricht ab, sobald `enough` erreicht ist) */
  depth(a: Vec3, b: Vec3, now: number, age: number, left: number, enough = Infinity): number {
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (len < 1e-4) return 0;
    const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len, z: (b.z - a.z) / len };
    let t0 = 0,
      t1 = len;
    for (const ax of ['x', 'y', 'z'] as const) {
      if (Math.abs(d[ax]) < 1e-7) {
        if (a[ax] < this.min[ax] || a[ax] > this.max[ax]) return 0;
        continue;
      }
      const u = (this.min[ax] - a[ax]) / d[ax],
        v = (this.max[ax] - a[ax]) / d[ax];
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    if (t1 <= t0) return 0;
    const front = smokeFront(age),
      fade = smokeFade(left);
    if (fade <= 0) return 0;
    const n = Math.max(1, Math.ceil((t1 - t0) / 0.2)),
      step = (t1 - t0) / n;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const t = t0 + (i + 0.5) * step;
      const x = a.x + d.x * t,
        y = a.y + d.y * t,
        z = a.z + d.z * t;
      const v = this.body(x, y, z, front);
      if (v <= 0) continue;
      sum += v * fade * (this.holes.length ? this.holed(x, y, z, now) : 1) * step;
      if (sum >= enough) return sum;
    }
    return sum;
  }

  /** Splittergranate bei `c`: Loch, wenn sie nah genug am Rauch explodiert */
  blast(c: Vec3, now: number): boolean {
    const r = SMOKE.blast.radius;
    if (this.boxDist(c) > r) return false;
    this.add({ a: { ...c }, b: { ...c }, r, t: now, blast: true }, now);
    return true;
  }

  /** Schuss von a nach b: Tunnel, wenn er den Rauch durchquert */
  shot(a: Vec3, b: Vec3, r: number, now: number): boolean {
    if (this.depth(a, b, now, SMOKE.spread, SMOKE.fadeOut, 0.15) < 0.15) return false;
    this.add({ a: { ...a }, b: { ...b }, r, t: now, blast: false }, now);
    return true;
  }

  private add(h: SmokeHole, now: number) {
    this.prune(now);
    if (this.holes.length >= SMOKE.maxHoles) {
      // zuerst den ältesten Tunnel opfern, große Löcher bleiben
      const i = this.holes.findIndex((x) => !x.blast);
      this.holes.splice(i < 0 ? 0 : i, 1);
    }
    this.holes.push(h);
  }

  /** Geschlossene Löcher entfernen */
  prune(now: number) {
    for (let i = this.holes.length - 1; i >= 0; i--) if (now - this.holes[i].t > holeLife(this.holes[i])) this.holes.splice(i, 1);
  }

  private boxDist(p: Vec3) {
    const f = (v: number, a: number, b: number) => Math.max(a - v, 0, v - b);
    return Math.hypot(f(p.x, this.min.x, this.max.x), f(p.y, this.min.y, this.max.y), f(p.z, this.min.z, this.max.z));
  }
}
