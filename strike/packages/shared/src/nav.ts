import { MOVEMENT } from './config';
import type { Vec3 } from './math';
import type { CollisionWorld } from './world/collision';
import type { MapDef, Zone } from './world/types';

/**
 * Automatisch erzeugtes Navigationsraster (1 m) auf allen begehbaren Ebenen.
 * Grundlage für Bot-Pfade, Zombie-Flowfields und die Map-Validierung (Erreichbarkeit).
 */
export class NavGrid {
  readonly cell = 1;
  readonly ox: number;
  readonly oz: number;
  readonly nx: number;
  readonly nz: number;
  readonly xs: number[] = [];
  readonly ys: number[] = [];
  readonly zs: number[] = [];
  /** Spalte → Knoten-IDs */
  private readonly columns: number[][];
  /** Adjazenz (gerichtet) */
  readonly adj: number[][] = [];
  readonly cost: number[][] = [];
  /** Zur Laufzeit gesperrte Knoten (geschlossene Türen) */
  blocked: Uint8Array = new Uint8Array(0);
  /** 1 = zu Fuß von einem Einstieg aus erreichbar (0: Tischplatten, Kisten, Dächer) */
  readonly ground: Uint8Array;
  // Arbeitsspeicher der Wegsuche: `mark` gleich `run` = Knoten in dieser Suche schon gesehen, `done` = abgeschlossen
  private g: Float64Array;
  private came: Int32Array;
  private mark: Uint32Array;
  private done: Uint32Array;
  private open = new MinHeap();
  private run = 0;

  constructor(map: MapDef, world: CollisionWorld) {
    const r = MOVEMENT.hullRadius;
    this.ox = map.bounds.min.x;
    this.oz = map.bounds.min.z;
    this.nx = Math.round(map.bounds.max.x - map.bounds.min.x);
    this.nz = Math.round(map.bounds.max.z - map.bounds.min.z);
    this.columns = Array.from({ length: this.nx * this.nz }, () => []);
    const topY = map.bounds.max.y;
    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < this.nx; i++) {
        const x = this.ox + i + 0.5,
          z = this.oz + j + 0.5;
        let yHigh = topY;
        for (let guard = 0; guard < 8; guard++) {
          const y = world.supportHeight(x, z, r, map.bounds.min.y, yHigh);
          if (y === -Infinity) break;
          if (!world.hullOverlaps(x, y + 0.01, z, r, MOVEMENT.standHeight)) {
            const id = this.xs.length;
            this.xs.push(x);
            this.ys.push(y);
            this.zs.push(z);
            this.columns[j * this.nx + i].push(id);
            this.adj.push([]);
            this.cost.push([]);
          }
          yHigh = y - 1.0;
        }
      }
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ];
    // Bis 3,2 m springt man ohne Schaden; von den Balkonen der Bomben-Maps (gut 4 m) kostet es rund 10 Leben – erlaubt, aber teuer
    const maxDrop = map.mode === 'bomb' ? 4.3 : 3.2;
    for (let j = 0; j < this.nz; j++)
      for (let i = 0; i < this.nx; i++) {
        for (const a of this.columns[j * this.nx + i]) {
          for (const [di, dj] of dirs) {
            const ni = i + di,
              nj = j + dj;
            if (ni < 0 || nj < 0 || ni >= this.nx || nj >= this.nz) continue;
            for (const b of this.columns[nj * this.nx + ni]) {
              const dy = this.ys[b] - this.ys[a];
              let walk = Math.abs(dy) <= MOVEMENT.stepHeight;
              if (!walk && Math.abs(dy) <= MOVEMENT.stepHeight * 2) {
                // Treppen: Zwischenstufe in der Mitte prüfen
                // Treppen: Höhenprofil entlang der Kante abtasten, jede Teilstufe muss steigbar sein
                let prev = this.ys[a];
                walk = true;
                for (let k = 1; k <= 4 && walk; k++) {
                  const f = k / 5;
                  const h = world.supportHeight(this.xs[a] + (this.xs[b] - this.xs[a]) * f, this.zs[a] + (this.zs[b] - this.zs[a]) * f, 0.05, Math.min(this.ys[a], this.ys[b]) - 0.05, Math.max(this.ys[a], this.ys[b]) + 0.05);
                  if (h === -Infinity || Math.abs(h - prev) > MOVEMENT.stepHeight) walk = false;
                  else prev = h;
                }
                if (walk && Math.abs(this.ys[b] - prev) > MOVEMENT.stepHeight) walk = false;
              }
              const drop = dy < 0 && dy >= -maxDrop;
              if (!walk && !drop) continue;
              // Hinunterspringen nur, wo über dem Landepunkt kein Boden liegt (nicht durch Balkone und Brücken hindurch)
              if (!walk && world.hullOverlaps(this.xs[b], this.ys[b] + 0.05, this.zs[b], 0.1, this.ys[a] - this.ys[b] + MOVEMENT.standHeight - 0.05)) continue;
              if (di !== 0 && dj !== 0) {
                // keine Ecken schneiden: beide Orthogonalnachbarn müssen passierbar sein
                if (!this.hasNear(i + di, j, this.ys[a]) || !this.hasNear(i, j + dj, this.ys[a])) continue;
              }
              const mx = (this.xs[a] + this.xs[b]) / 2,
                mz = (this.zs[a] + this.zs[b]) / 2;
              const my = Math.max(this.ys[a], this.ys[b]) + 0.02;
              if (world.hullOverlaps(mx, my, mz, r, MOVEMENT.standHeight)) continue;
              this.adj[a].push(b);
              this.cost[a].push(Math.hypot(di, dj) + Math.abs(dy) * 0.5 + (walk ? 0 : dy < -3.2 ? 8 : 1.5));
            }
          }
        }
      }
    const size = this.xs.length;
    this.blocked = new Uint8Array(size);
    this.g = new Float64Array(size);
    this.came = new Int32Array(size);
    this.mark = new Uint32Array(size);
    this.done = new Uint32Array(size);
    this.ground = new Uint8Array(size);
    const starts = [...map.spawns[1], ...map.spawns[2]].map((s) => this.nearest(s.pos)).filter((n) => n >= 0);
    for (const s of starts) if (!this.ground[s]) this.reachable(s, this.ground);
    if (!starts.length) this.ground.fill(1);
  }

  /**
   * Dasselbe Netz für ein weiteres Match: Punkte und Wege werden geteilt (sie ändern sich nie), eigene Sperren und eigener Arbeitsspeicher.
   * Ein Netz zu bauen dauert rund 100 ms; so lange stünden sonst bei jedem Matchstart alle anderen Matches auf dem Server still.
   */
  share(): NavGrid {
    if (!this.rev) this.buildReverse();
    const size = this.size;
    return Object.assign(Object.create(NavGrid.prototype) as NavGrid, this, {
      blocked: new Uint8Array(size),
      g: new Float64Array(size),
      came: new Int32Array(size),
      mark: new Uint32Array(size),
      done: new Uint32Array(size),
      open: new MinHeap(),
      run: 0,
    });
  }

  /** Knoten, deren Spielerhülle einen Quader schneidet (für Türen). */
  nodesOverlapping(min: Vec3, max: Vec3): number[] {
    const r = MOVEMENT.hullRadius;
    const out: number[] = [];
    for (let n = 0; n < this.xs.length; n++) {
      if (this.xs[n] + r <= min.x || this.xs[n] - r >= max.x || this.zs[n] + r <= min.z || this.zs[n] - r >= max.z) continue;
      if (this.ys[n] + MOVEMENT.standHeight <= min.y || this.ys[n] >= max.y) continue;
      out.push(n);
    }
    return out;
  }

  private hasNear(i: number, j: number, y: number) {
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return false;
    return this.columns[j * this.nx + i].some((n) => Math.abs(this.ys[n] - y) <= MOVEMENT.stepHeight + 0.01);
  }

  get size() {
    return this.xs.length;
  }

  pos(n: number): Vec3 {
    return { x: this.xs[n], y: this.ys[n], z: this.zs[n] };
  }

  /** Nächster Knoten zu einer Position (gleiche Ebene bevorzugt, Suche im Umkreis). `ground`: nur Punkte, die man zu Fuß erreicht – für Ziele. */
  nearest(p: Vec3, radius = 3, ground = false): number {
    const ci = Math.floor(p.x - this.ox),
      cj = Math.floor(p.z - this.oz);
    let best = -1,
      bestD = Infinity;
    for (let rr = 0; rr <= radius; rr++) {
      for (let dj = -rr; dj <= rr; dj++)
        for (let di = -rr; di <= rr; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== rr) continue;
          const i = ci + di,
            j = cj + dj;
          if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
          for (const n of this.columns[j * this.nx + i]) {
            if (ground && !this.ground[n]) continue;
            const dy = this.ys[n] - p.y;
            if (dy > 1.0) continue;
            const d = Math.hypot(this.xs[n] - p.x, this.zs[n] - p.z) + Math.abs(dy) * 2;
            if (d < bestD) {
              bestD = d;
              best = n;
            }
          }
        }
      // Treffer auf einer anderen Ebene (Brücke, Balkonkante): weiter außen kann die richtige liegen
      if (best >= 0 && bestD < rr + 2) return best;
    }
    return best;
  }

  /** Knoten im Umkreis von `r` Zellen auf derselben Ebene (±1,5 m) */
  around(n: number, r: number): number[] {
    const ci = Math.floor(this.xs[n] - this.ox),
      cj = Math.floor(this.zs[n] - this.oz);
    const out: number[] = [];
    for (let j = Math.max(0, cj - r); j <= Math.min(this.nz - 1, cj + r); j++)
      for (let i = Math.max(0, ci - r); i <= Math.min(this.nx - 1, ci + r); i++) for (const m of this.columns[j * this.nx + i]) if (Math.abs(this.ys[m] - this.ys[n]) < 1.5) out.push(m);
    return out;
  }

  /** A* von Knoten s nach t. Liefert Knotenliste oder null. `extra`: Aufschlag je Knoten (1 = doppelte Kosten). */
  path(s: number, t: number, maxExpand = 40000, extra?: Float32Array): number[] | null {
    if (s < 0 || t < 0) return null;
    if (s === t) return [s];
    if (this.ground[s] && !this.ground[t]) return null; // vom Boden kommt man zu Fuß nur an Boden-Punkte
    const { g, came, mark, done, open: heap } = this;
    const run = ++this.run;
    const tx = this.xs[t],
      tz = this.zs[t];
    const h = (n: number) => Math.hypot(this.xs[n] - tx, this.zs[n] - tz);
    g[s] = 0;
    came[s] = -1;
    mark[s] = run;
    heap.clear();
    heap.push(s, h(s));
    let expanded = 0;
    while (heap.size > 0 && expanded++ < maxExpand) {
      const cur = heap.pop();
      if (cur === t) {
        const out: number[] = [];
        for (let c = t; c >= 0; c = came[c]) out.push(c);
        return out.reverse();
      }
      if (done[cur] === run) continue;
      done[cur] = run;
      const gc = g[cur];
      const adj = this.adj[cur],
        cost = this.cost[cur];
      for (let k = 0; k < adj.length; k++) {
        const nb = adj[k];
        if (this.blocked[nb]) continue;
        const ng = gc + (extra ? cost[k] * (1 + extra[nb]) : cost[k]);
        if (mark[nb] !== run || ng < g[nb]) {
          mark[nb] = run;
          g[nb] = ng;
          came[nb] = cur;
          heap.push(nb, ng + h(nb));
        }
      }
    }
    return null;
  }

  /** Erreichbare Knoten ab s (gerichtete Kanten), auf Wunsch in ein vorhandenes Feld ergänzt. */
  reachable(s: number, seen: Uint8Array = new Uint8Array(this.size)): Uint8Array {
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      for (const nb of this.adj[c])
        if (!seen[nb]) {
          seen[nb] = 1;
          stack.push(nb);
        }
    }
    return seen;
  }

  nodesInZone(z: Zone): number[] {
    const out: number[] = [];
    for (let n = 0; n < this.size; n++)
      if (this.xs[n] >= z.min.x && this.xs[n] <= z.max.x && this.zs[n] >= z.min.z && this.zs[n] <= z.max.z && this.ys[n] >= z.min.y && this.ys[n] <= z.max.y) out.push(n);
    return out;
  }

  /**
   * Distanzfeld (Dijkstra rückwärts) von mehreren Zielen: dist[n] = Wegkosten von n zum nächsten Ziel.
   * Für Zombie-Horden: jeder Zombie folgt dem Gefälle. `start`: Anfangskosten je Ziel (leises Geräusch = weit weg).
   */
  distanceField(targets: number[], maxCost = 200, start?: number[]): Float32Array {
    if (!this.rev) this.buildReverse();
    const dist = new Float32Array(this.size).fill(Infinity);
    const heap = new MinHeap();
    targets.forEach((t, i) => {
      const d = start?.[i] ?? 0;
      if (t < 0 || dist[t] <= d) return;
      dist[t] = d;
      heap.push(t, d);
    });
    while (heap.size) {
      const c = heap.pop();
      const dc = dist[c];
      if (dc > maxCost) break;
      const radj = this.rev![c],
        rcost = this.revCost![c];
      for (let k = 0; k < radj.length; k++) {
        const nb = radj[k];
        if (this.blocked[nb]) continue;
        const nd = dc + rcost[k];
        if (nd < dist[nb]) {
          dist[nb] = nd;
          heap.push(nb, nd);
        }
      }
    }
    return dist;
  }

  /** Bester Nachbar entlang des Distanzfelds. */
  downhill(n: number, field: Float32Array): number {
    let best = n,
      bd = field[n];
    for (const nb of this.adj[n])
      if (field[nb] < bd) {
        bd = field[nb];
        best = nb;
      }
    return best;
  }

  private rev: number[][] | null = null;
  private revCost: number[][] | null = null;
  private buildReverse() {
    this.rev = Array.from({ length: this.size }, () => []);
    this.revCost = Array.from({ length: this.size }, () => []);
    for (let a = 0; a < this.size; a++)
      for (let k = 0; k < this.adj[a].length; k++) {
        this.rev[this.adj[a][k]].push(a);
        this.revCost[this.adj[a][k]].push(this.cost[a][k]);
      }
  }
}

class MinHeap {
  private ids: number[] = [];
  private pri: number[] = [];
  get size() {
    return this.ids.length;
  }
  clear() {
    this.ids.length = this.pri.length = 0;
  }
  push(id: number, p: number) {
    this.ids.push(id);
    this.pri.push(p);
    let i = this.ids.length - 1;
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (this.pri[par] <= this.pri[i]) break;
      this.swap(i, par);
      i = par;
    }
  }
  pop(): number {
    const top = this.ids[0];
    const lastId = this.ids.pop()!,
      lastP = this.pri.pop()!;
    if (this.ids.length > 0) {
      this.ids[0] = lastId;
      this.pri[0] = lastP;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1,
          r = l + 1;
        let m = i;
        if (l < this.ids.length && this.pri[l] < this.pri[m]) m = l;
        if (r < this.ids.length && this.pri[r] < this.pri[m]) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    const id = this.ids[a],
      p = this.pri[a];
    this.ids[a] = this.ids[b];
    this.pri[a] = this.pri[b];
    this.ids[b] = id;
    this.pri[b] = p;
  }
}
