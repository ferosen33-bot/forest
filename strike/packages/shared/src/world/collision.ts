import type { Vec3 } from '../math';
import { CONTROLS, gateSlices, gateSliceId } from '../sim/controls';
import { MAX_SLOPE, Terrain, worldBounds, type TerrainHit } from './terrain';
import { MATERIALS, paneId, type Brush, type DynamicBrush, type MapDef, type MaterialId, type Ramp } from './types';

const EPS = 1e-4;

/** Flachste Neigung der Flächennormale, auf der man noch geht */
const MIN_NORMAL = 1 / Math.sqrt(1 + MAX_SLOPE * MAX_SLOPE);
const slope: Vec3 = { x: 0, y: 1, z: 0 };
const ground: TerrainHit = { t: 0, nx: 0, ny: 0, nz: 0 };

interface Solid {
  minx: number;
  miny: number;
  minz: number;
  maxx: number;
  maxy: number;
  maxz: number;
  mat: MaterialId;
  shootThrough: boolean;
  /** 0 = Quader, 1 = Rampe */
  kind: 0 | 1;
  axis: 'x' | 'z';
  dir: 1 | -1;
  enabled: boolean;
  id?: string;
  /** Nummer der Glasscheibe, -1 = keine */
  pane: number;
  /** Ebenen (nx, ny, nz, d) mit n·p <= d – für Raycasts. */
  planes: Float64Array;
}

export interface RayHit {
  t: number;
  tExit: number;
  nx: number;
  ny: number;
  nz: number;
  mat: MaterialId;
  shootThrough: boolean;
  solid: number;
  /** Nummer der Glasscheibe, -1 = keine */
  pane: number;
}

function boxPlanes(minx: number, miny: number, minz: number, maxx: number, maxy: number, maxz: number) {
  return new Float64Array([-1, 0, 0, -minx, 1, 0, 0, maxx, 0, -1, 0, -miny, 0, 1, 0, maxy, 0, 0, -1, -minz, 0, 0, 1, maxz]);
}

function rampPlanes(r: Ramp) {
  const { min, max } = r;
  const H = max.y - min.y;
  const base = [-1, 0, 0, -min.x, 1, 0, 0, max.x, 0, -1, 0, -min.y, 0, 0, -1, -min.z, 0, 0, 1, max.z];
  let nx = 0,
    nz = 0,
    d = 0;
  if (r.axis === 'x') {
    const k = H / (max.x - min.x);
    if (r.dir === 1) {
      nx = -k;
      d = min.y - k * min.x;
    } else {
      nx = k;
      d = max.y + k * min.x;
    }
  } else {
    const k = H / (max.z - min.z);
    if (r.dir === 1) {
      nz = -k;
      d = min.y - k * min.z;
    } else {
      nz = k;
      d = max.y + k * min.z;
    }
  }
  const l = Math.hypot(nx, 1, nz);
  return new Float64Array([...base, nx / l, 1 / l, nz / l, d / l]);
}

/**
 * Statische + dynamische Kollisionswelt aus achsenparallelen Quadern und Rampen.
 * Wird identisch auf Server (autoritativ) und Client (Prediction) verwendet.
 */
export class CollisionWorld {
  readonly solids: Solid[] = [];
  private readonly cellSize = 4;
  private ox = 0;
  private oz = 0;
  private nx = 1;
  private nz = 1;
  private cells: number[][] = [];
  private dynamicIdx: number[] = [];
  private stamp = 1;
  private stamps: Uint32Array = new Uint32Array(0);
  private readonly byId = new Map<string, number>();
  private readonly parts = new Map<string, { i: number; late: boolean }[]>();
  /** Natürliches Gelände (nur Insel). Die Füße stehen auf der Höhe unter der Körpermitte. */
  readonly terrain: Terrain | null;

  constructor(map: Pick<MapDef, 'bounds' | 'brushes' | 'ramps' | 'dynamics' | 'panes' | 'late' | 'gates' | 'terrain'>) {
    this.terrain = map.terrain ? new Terrain(map.terrain) : null;
    for (const b of map.brushes) if (!b.noCollide) this.addPart(this.addBox(b, false), b.part, false);
    for (const b of map.late ?? []) this.addPart(this.addBox(b, false), b.part, true);
    for (const r of map.ramps) this.addRamp(r);
    for (const d of map.dynamics) this.addDynamic(d);
    map.panes?.forEach((z, i) => (this.solids[this.addBox({ ...z, mat: 'glass', shootThrough: true, id: paneId(i) }, false)].pane = i));
    // Tore: Stufen der Flügel, zu Beginn offen (Vorhänge halten niemanden auf)
    for (const g of map.gates ?? [])
      if (g.kind !== 'veil')
        for (let k = 0; k < CONTROLS.steps; k++) gateSlices(g, k).forEach((z, side) => (this.solids[this.addBox({ ...z, mat: 'metal_dark', id: gateSliceId(g.id, k, side as 0 | 1) }, false)].enabled = false));
    const { min, max } = worldBounds(map);
    this.ox = min.x - 8;
    this.oz = min.z - 8;
    this.nx = Math.ceil((max.x - min.x + 16) / this.cellSize);
    this.nz = Math.ceil((max.z - min.z + 16) / this.cellSize);
    this.cells = Array.from({ length: this.nx * this.nz }, () => []);
    this.solids.forEach((s, i) => {
      if (this.dynamicIdx.includes(i)) return;
      const [x0, z0, x1, z1] = this.cellRange(s.minx, s.minz, s.maxx, s.maxz);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.cells[z * this.nx + x].push(i);
    });
    this.stamps = new Uint32Array(this.solids.length);
  }

  private addBox(b: Brush, dynamic: boolean) {
    const s: Solid = {
      minx: Math.min(b.min.x, b.max.x),
      miny: Math.min(b.min.y, b.max.y),
      minz: Math.min(b.min.z, b.max.z),
      maxx: Math.max(b.min.x, b.max.x),
      maxy: Math.max(b.min.y, b.max.y),
      maxz: Math.max(b.min.z, b.max.z),
      mat: b.mat,
      shootThrough: !!b.shootThrough,
      kind: 0,
      axis: 'x',
      dir: 1,
      enabled: true,
      id: b.id,
      pane: -1,
      planes: new Float64Array(0),
    };
    s.planes = boxPlanes(s.minx, s.miny, s.minz, s.maxx, s.maxy, s.maxz);
    const idx = this.solids.push(s) - 1;
    if (dynamic) this.dynamicIdx.push(idx);
    if (b.id) this.byId.set(b.id, idx);
    return idx;
  }

  private addPart(i: number, part: string | undefined, late: boolean) {
    if (late) this.solids[i].enabled = false;
    if (!part) return;
    const l = this.parts.get(part);
    if (l) l.push({ i, late });
    else this.parts.set(part, [{ i, late }]);
  }

  /** Ereignis eingetreten: feste Teile dieses Namens verschwinden, die späten entstehen (oder umgekehrt zurück) */
  setPart(part: string, done: boolean) {
    for (const p of this.parts.get(part) ?? []) this.solids[p.i].enabled = p.late === done;
  }

  private addRamp(r: Ramp) {
    this.solids.push({
      minx: r.min.x,
      miny: r.min.y,
      minz: r.min.z,
      maxx: r.max.x,
      maxy: r.max.y,
      maxz: r.max.z,
      mat: r.mat,
      shootThrough: false,
      kind: 1,
      axis: r.axis,
      dir: r.dir,
      enabled: true,
      pane: -1,
      planes: rampPlanes(r),
    });
  }

  private addDynamic(d: DynamicBrush) {
    const idx = this.addBox(d, true);
    this.solids[idx].enabled = !d.startOpen;
  }

  /** Türen/Tore öffnen oder schließen (Zombie Escape). */
  setEnabled(id: string, enabled: boolean) {
    const i = this.byId.get(id);
    if (i !== undefined) this.solids[i].enabled = enabled;
  }

  isEnabled(id: string) {
    const i = this.byId.get(id);
    return i !== undefined && this.solids[i].enabled;
  }

  private cellRange(minx: number, minz: number, maxx: number, maxz: number) {
    const cs = this.cellSize;
    const x0 = Math.max(0, Math.floor((minx - this.ox) / cs));
    const z0 = Math.max(0, Math.floor((minz - this.oz) / cs));
    const x1 = Math.min(this.nx - 1, Math.floor((maxx - this.ox) / cs));
    const z1 = Math.min(this.nz - 1, Math.floor((maxz - this.oz) / cs));
    return [x0, z0, x1, z1] as const;
  }

  private nextStamp() {
    this.stamp++;
    if (this.stamp === 0xffffffff) {
      this.stamps.fill(0);
      this.stamp = 1;
    }
    return this.stamp;
  }

  /** Ruft cb für jeden aktiven Solid auf, dessen Grundfläche das Rechteck schneiden könnte. */
  private query(minx: number, minz: number, maxx: number, maxz: number, cb: (s: Solid, i: number) => boolean | void) {
    const st = this.nextStamp();
    const [x0, z0, x1, z1] = this.cellRange(minx, minz, maxx, maxz);
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        const cell = this.cells[z * this.nx + x];
        for (let k = 0; k < cell.length; k++) {
          const i = cell[k];
          if (this.stamps[i] === st) continue;
          this.stamps[i] = st;
          const s = this.solids[i];
          if (!s.enabled) continue;
          if (cb(s, i) === true) return;
        }
      }
    for (const i of this.dynamicIdx) {
      const s = this.solids[i];
      if (!s.enabled) continue;
      if (cb(s, i) === true) return;
    }
  }

  /** Oberflächenhöhe einer Rampe an Position (x,z), auf die Grundfläche geklemmt. */
  static rampHeightAt(s: Solid, x: number, z: number) {
    const H = s.maxy - s.miny;
    let t: number;
    if (s.axis === 'x') t = (Math.min(Math.max(x, s.minx), s.maxx) - s.minx) / (s.maxx - s.minx);
    else t = (Math.min(Math.max(z, s.minz), s.maxz) - s.minz) / (s.maxz - s.minz);
    if (s.dir === -1) t = 1 - t;
    return s.miny + H * t;
  }

  /** Höchster Punkt einer Rampe innerhalb eines Rechtecks. */
  private static rampMaxOver(s: Solid, minx: number, minz: number, maxx: number, maxz: number) {
    if (s.axis === 'x') {
      const x = s.dir === 1 ? Math.min(maxx, s.maxx) : Math.max(minx, s.minx);
      return CollisionWorld.rampHeightAt(s, x, 0);
    }
    const z = s.dir === 1 ? Math.min(maxz, s.maxz) : Math.max(minz, s.minz);
    return CollisionWorld.rampHeightAt(s, 0, z);
  }

  private static topOver(s: Solid, minx: number, minz: number, maxx: number, maxz: number) {
    return s.kind === 0 ? s.maxy : CollisionWorld.rampMaxOver(s, minx, minz, maxx, maxz);
  }

  /** Überlappt eine Spieler-Hülle (Füße bei y) einen Solid? */
  hullOverlaps(x: number, y: number, z: number, r: number, h: number): boolean {
    if (this.terrain && this.terrain.height(x, z) > y + EPS) return true;
    const minx = x - r,
      maxx = x + r,
      minz = z - r,
      maxz = z + r,
      miny = y,
      maxy = y + h;
    let hit = false;
    this.query(minx, minz, maxx, maxz, (s) => {
      if (s.minx >= maxx - EPS || s.maxx <= minx + EPS || s.minz >= maxz - EPS || s.maxz <= minz + EPS) return;
      if (s.miny >= maxy - EPS) return;
      const top = CollisionWorld.topOver(s, minx, minz, maxx, maxz);
      if (top <= miny + EPS) return;
      hit = true;
      return true;
    });
    return hit;
  }

  /**
   * Begrenzt eine Achsenbewegung: liefert die maximal erlaubte Koordinate, wenn die Hülle
   * auf der Zielposition mit Solids überlappt (für Quader exakt bis zur Fläche).
   */
  clampAxis(x: number, y: number, z: number, r: number, h: number, axis: 'x' | 'z', delta: number): { value: number; blocked: boolean; steep?: boolean; soft?: boolean } {
    const tx = axis === 'x' ? x + delta : x;
    const tz = axis === 'z' ? z + delta : z;
    const minx = tx - r,
      maxx = tx + r,
      minz = tz - r,
      maxz = tz + r,
      miny = y,
      maxy = y + h;
    let limit = axis === 'x' ? tx : tz;
    let blocked = false;
    // Gelände: bergauf übernimmt das Steigen von Stufen, an zu steilen Hängen ist Schluss
    let steep = false,
      soft = false;
    if (this.terrain) {
      const up = this.terrain.height(tx, tz) - y;
      if (up > EPS) {
        steep = this.terrain.normal(tx, tz, slope).y < MIN_NORMAL;
        soft = !steep;
        blocked = true;
        limit = axis === 'x' ? x : z;
      }
    }
    this.query(minx, minz, maxx, maxz, (s) => {
      if (s.minx >= maxx - EPS || s.maxx <= minx + EPS || s.minz >= maxz - EPS || s.maxz <= minz + EPS) return;
      if (s.miny >= maxy - EPS) return;
      const top = CollisionWorld.topOver(s, minx, minz, maxx, maxz);
      if (top <= miny + EPS) return;
      blocked = true;
      if (axis === 'x') {
        if (delta > 0) limit = Math.min(limit, s.minx - r - EPS * 2);
        else limit = Math.max(limit, s.maxx + r + EPS * 2);
      } else {
        if (delta > 0) limit = Math.min(limit, s.minz - r - EPS * 2);
        else limit = Math.max(limit, s.maxz + r + EPS * 2);
      }
    });
    if (!blocked) return { value: limit, blocked };
    const start = axis === 'x' ? x : z;
    // Nie rückwärts schieben (z. B. bei Rampen, deren Fläche schräg ist).
    if (delta > 0) limit = Math.max(start, Math.min(limit, start + delta));
    else limit = Math.min(start, Math.max(limit, start + delta));
    return this.terrain ? { value: limit, blocked, steep, soft } : { value: limit, blocked };
  }

  /**
   * Höchste begehbare Oberfläche unter der Hüllengrundfläche im Höhenbereich [yLow, yHigh].
   * Gibt -Infinity zurück, wenn nichts gefunden wurde.
   */
  supportHeight(x: number, z: number, r: number, yLow: number, yHigh: number): number {
    const minx = x - r,
      maxx = x + r,
      minz = z - r,
      maxz = z + r;
    let best = -Infinity;
    if (this.terrain) {
      const g = this.terrain.height(x, z);
      if (g >= yLow - EPS && g <= yHigh + EPS) best = g;
    }
    this.query(minx, minz, maxx, maxz, (s) => {
      if (s.minx >= maxx - EPS || s.maxx <= minx + EPS || s.minz >= maxz - EPS || s.maxz <= minz + EPS) return;
      const top = CollisionWorld.topOver(s, minx, minz, maxx, maxz);
      if (top >= yLow - EPS && top <= yHigh + EPS && top > best) best = top;
    });
    return best;
  }

  /** Unterkante des niedrigsten Solids über der Hülle (für Decken-Kollision). */
  ceilingHeight(x: number, z: number, r: number, yLow: number, yHigh: number): number {
    const minx = x - r,
      maxx = x + r,
      minz = z - r,
      maxz = z + r;
    let best = Infinity;
    this.query(minx, minz, maxx, maxz, (s) => {
      if (s.minx >= maxx - EPS || s.maxx <= minx + EPS || s.minz >= maxz - EPS || s.maxz <= minz + EPS) return;
      if (s.miny >= yLow - EPS && s.miny <= yHigh + EPS && s.miny < best) best = s.miny;
    });
    return best;
  }

  /**
   * Schiebt eine Kugel aus allen Solids heraus (für fallende Körper). Verändert `p`; liefert die Normale der
   * letzten Berührung in `n` und ob es eine gab.
   */
  pushSphere(p: Vec3, r: number, n: Vec3): boolean {
    let hit = false;
    if (this.terrain) {
      const g = this.terrain.height(p.x, p.z);
      if (g > -Infinity) {
        this.terrain.normal(p.x, p.z, slope);
        const d = (p.y - g) * slope.y;
        if (d < r) {
          n.x = slope.x;
          n.y = slope.y;
          n.z = slope.z;
          p.x += n.x * (r - d);
          p.y += n.y * (r - d);
          p.z += n.z * (r - d);
          hit = true;
        }
      }
    }
    this.query(p.x - r, p.z - r, p.x + r, p.z + r, (s) => {
      if (p.x + r <= s.minx || p.x - r >= s.maxx || p.z + r <= s.minz || p.z - r >= s.maxz || p.y + r <= s.miny || p.y - r >= s.maxy) return;
      if (s.kind === 1) {
        // Rampe: nächste Fläche; Boden und Rückseite zählen nur, wenn die Kugel dort herausragt
        let best = -Infinity,
          k = -1;
        for (let i = 0; i < s.planes.length; i += 4) {
          const d = s.planes[i] * p.x + s.planes[i + 1] * p.y + s.planes[i + 2] * p.z - s.planes[i + 3];
          if (d > best) (best = d), (k = i);
        }
        if (best >= r) return;
        n.x = s.planes[k];
        n.y = s.planes[k + 1];
        n.z = s.planes[k + 2];
        p.x += n.x * (r - best);
        p.y += n.y * (r - best);
        p.z += n.z * (r - best);
        hit = true;
        return;
      }
      const cx = Math.min(Math.max(p.x, s.minx), s.maxx),
        cy = Math.min(Math.max(p.y, s.miny), s.maxy),
        cz = Math.min(Math.max(p.z, s.minz), s.maxz);
      const dx = p.x - cx,
        dy = p.y - cy,
        dz = p.z - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) return;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        n.x = dx / d;
        n.y = dy / d;
        n.z = dz / d;
        p.x = cx + n.x * r;
        p.y = cy + n.y * r;
        p.z = cz + n.z * r;
      } else {
        // Mittelpunkt im Quader: auf dem kürzesten Weg hinaus
        const out = [p.x - s.minx, s.maxx - p.x, p.y - s.miny, s.maxy - p.y, p.z - s.minz, s.maxz - p.z];
        const i = out.indexOf(Math.min(...out));
        n.x = i === 0 ? -1 : i === 1 ? 1 : 0;
        n.y = i === 2 ? -1 : i === 3 ? 1 : 0;
        n.z = i === 4 ? -1 : i === 5 ? 1 : 0;
        p.x += n.x * (out[i] + r);
        p.y += n.y * (out[i] + r);
        p.z += n.z * (out[i] + r);
      }
      hit = true;
    });
    return hit;
  }

  private static clip(s: Solid, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, out: RayHit, idx: number): boolean {
    let tEnter = 0,
      tExit = maxT,
      enx = 0,
      eny = 0,
      enz = 0;
    let entered = false;
    const p = s.planes;
    for (let k = 0; k < p.length; k += 4) {
      const nx = p[k],
        ny = p[k + 1],
        nz = p[k + 2],
        d = p[k + 3];
      const denom = nx * dx + ny * dy + nz * dz;
      const num = d - (nx * ox + ny * oy + nz * oz);
      if (Math.abs(denom) < 1e-12) {
        if (num < 0) return false;
        continue;
      }
      const t = num / denom;
      if (denom < 0) {
        if (t > tEnter) {
          tEnter = t;
          enx = nx;
          eny = ny;
          enz = nz;
          entered = true;
        }
      } else if (t < tExit) tExit = t;
      if (tEnter > tExit) return false;
    }
    if (!entered) {
      // Strahl startet im Solid: Treffer bei t=0 mit Normale entgegen der Richtung.
      enx = -dx;
      eny = -dy;
      enz = -dz;
    }
    out.t = tEnter;
    out.tExit = tExit;
    out.nx = enx;
    out.ny = eny;
    out.nz = enz;
    out.mat = s.mat;
    out.shootThrough = s.shootThrough;
    out.solid = idx;
    out.pane = s.pane;
    return true;
  }

  /** DDA über das Raster entlang des Strahls (dir normiert). cb gibt true zurück, um abzubrechen. */
  private traverse(o: Vec3, d: Vec3, maxT: number, cb: (s: Solid, i: number, tCellExit: number) => boolean) {
    const cs = this.cellSize;
    let cx = Math.floor((o.x - this.ox) / cs);
    let cz = Math.floor((o.z - this.oz) / cs);
    const stepX = d.x > 0 ? 1 : -1;
    const stepZ = d.z > 0 ? 1 : -1;
    const tDeltaX = Math.abs(d.x) < 1e-9 ? Infinity : cs / Math.abs(d.x);
    const tDeltaZ = Math.abs(d.z) < 1e-9 ? Infinity : cs / Math.abs(d.z);
    const bx = this.ox + (cx + (stepX > 0 ? 1 : 0)) * cs;
    const bz = this.oz + (cz + (stepZ > 0 ? 1 : 0)) * cs;
    let tMaxX = Math.abs(d.x) < 1e-9 ? Infinity : (bx - o.x) / d.x;
    let tMaxZ = Math.abs(d.z) < 1e-9 ? Infinity : (bz - o.z) / d.z;
    const st = this.nextStamp();
    // Dynamische Solids zuerst (wenige).
    for (const i of this.dynamicIdx) {
      const s = this.solids[i];
      if (s.enabled) cb(s, i, maxT);
    }
    let t = 0;
    for (let guard = 0; guard < 4096 && t <= maxT; guard++) {
      const tCellExit = Math.min(tMaxX, tMaxZ, maxT);
      if (cx >= 0 && cz >= 0 && cx < this.nx && cz < this.nz) {
        const cell = this.cells[cz * this.nx + cx];
        let stop = false;
        for (let k = 0; k < cell.length; k++) {
          const i = cell[k];
          if (this.stamps[i] === st) continue;
          this.stamps[i] = st;
          const s = this.solids[i];
          if (!s.enabled) continue;
          if (cb(s, i, tCellExit)) stop = true;
        }
        if (stop) return;
      } else if ((cx < 0 && stepX < 0) || (cz < 0 && stepZ < 0) || (cx >= this.nx && stepX > 0) || (cz >= this.nz && stepZ > 0)) {
        return;
      }
      if (tMaxX < tMaxZ) {
        t = tMaxX;
        tMaxX += tDeltaX;
        cx += stepX;
      } else {
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        cz += stepZ;
      }
    }
  }

  /** Nächster Treffer entlang eines normierten Strahls. `stopAtPanes`: heile Scheiben halten auch dann auf, wenn Gitter es nicht tun (Rauch) */
  raycast(o: Vec3, d: Vec3, maxT: number, opts?: { ignoreShootThrough?: boolean; stopAtPanes?: boolean }): RayHit | null {
    let best: RayHit | null = null;
    const tmp: RayHit = { t: 0, tExit: 0, nx: 0, ny: 0, nz: 0, mat: 'concrete', shootThrough: false, solid: -1, pane: -1 };
    this.traverse(o, d, maxT, (s, i, tCellExit) => {
      if (opts?.ignoreShootThrough && s.shootThrough && !(opts.stopAtPanes && s.pane >= 0)) return false;
      if (CollisionWorld.clip(s, o.x, o.y, o.z, d.x, d.y, d.z, best ? best.t : maxT, tmp, i)) {
        if (!best || tmp.t < best.t) best = { ...tmp };
      }
      return best !== null && best.t <= tCellExit;
    });
    const g = this.groundHit(o, d, best ? (best as RayHit).t : maxT);
    return g ?? best;
  }

  /** Treffer im Gelände; der Boden ist beliebig dick */
  private groundHit(o: Vec3, d: Vec3, maxT: number): RayHit | null {
    if (!this.terrain?.cast(o, d, maxT, ground)) return null;
    const { t, nx, ny, nz } = ground;
    return { t, tExit: t + 1e3, nx, ny, nz, mat: this.terrain.ground(o.x + d.x * t, o.z + d.z * t), shootThrough: false, solid: -1, pane: -1 };
  }

  /** Alle Treffer entlang des Strahls, nach Eintrittsdistanz sortiert (für Durchschuss). */
  raycastAll(o: Vec3, d: Vec3, maxT: number): RayHit[] {
    const hits: RayHit[] = [];
    const tmp: RayHit = { t: 0, tExit: 0, nx: 0, ny: 0, nz: 0, mat: 'concrete', shootThrough: false, solid: -1, pane: -1 };
    this.traverse(o, d, maxT, (s, i) => {
      if (CollisionWorld.clip(s, o.x, o.y, o.z, d.x, d.y, d.z, maxT, tmp, i)) hits.push({ ...tmp });
      return false;
    });
    const g = this.groundHit(o, d, maxT);
    if (g) hits.push(g);
    hits.sort((a, b) => a.t - b.t);
    return hits;
  }

  /** Freie Sichtlinie zwischen zwei Punkten (Gitter/Zäune blockieren Sicht nicht). */
  lineOfSight(a: Vec3, b: Vec3, stopAtPanes = false): boolean {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return true;
    const d = { x: dx / len, y: dy / len, z: dz / len };
    return this.raycast(a, d, len, { ignoreShootThrough: true, stopAtPanes }) === null;
  }

  static surfaceOf(mat: MaterialId) {
    return MATERIALS[mat].surface;
  }
}
