import * as THREE from 'three';
import { FERRIS, hash32, pathAt, sinceStart, zePart, type Brush, type Decor, type MapDef, type MaterialId, type ThemeId, type Vec3, type ZeEvent, type ZeFx } from '@strike/shared';
import type { PlayOpts } from '../audio/audio';
import type { Emitter } from '../audio/emitters';
import { buildContainers } from './containers';
import type { Effects } from './effects';
import { FireField, type FireSource } from './fire';
import type { DoorVisual } from './mapRenderer';
import type { PlaceKit } from './placeKit';
import { drawPlace } from './places';
import { GONDOLA_PAINT, beam, ferrisFrame, ferrisGondola, ferrisWheel } from './placesZombie';
import { instanceProp } from './props';
import { matScale } from './textures';
import { buildHeli } from './vehicles';
import { drop, fairLight, heliFrom, heliPose, smooth, spinAngle, squallAt, timeAt, toss } from './zeMotion';

/**
 * Darstellung der Ereignisse auf der Fluchtroute (sim/zeEvents.ts): Der Server überträgt nur Nummer und Zeitpunkt, alles
 * Weitere folgt hier als feste Funktion der Zeit. Bewegte oder verschwindende Teile der Map (Brushes mit `part`, Deko mit
 * `ev`) zeichnet nur diese Klasse; MapRenderer lässt sie aus.
 *
 * Einmalige Dinge (Klang, Staub, Erschütterung) hängen an festen Zeitpunkten (`cue`) und werden übersprungen, wenn man
 * erst später dazukommt.
 */
export interface ZeFxHost {
  effects: Effects;
  play(name: string, pos: Vec3 | null, o?: PlayOpts): void;
  /** Kamera erschüttern, mit dem Abstand abnehmend */
  shake(amount: number, pos: Vec3, reach: number): void;
  /** große Explosion: Bild und Ton */
  boom(pos: Vec3): void;
}
export interface ZeFxCtx {
  map: MapDef;
  theme: ThemeId;
  kit(): PlaceKit;
  /** einfache Blöcke mit den Oberflächen der Map */
  blocks(list: readonly Brush[]): THREE.Object3D;
  tone(b: Brush): { mat: MaterialId; color: THREE.Color };
  std(color: number, rough?: number, metal?: number): THREE.Material;
  doors: ReadonlyMap<string, DoorVisual>;
  disposed(): boolean;
  /** Effektstufe 0…1 */
  detail: number;
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (...k: number[]) => (hash32(k[0], k[1] ?? 0, k[2] ?? 0) % 10007) / 10007;
const _m = new THREE.Matrix4(),
  _q = new THREE.Quaternion(),
  _v = V(),
  _s = V(1, 1, 1),
  _e = new THREE.Euler();

/** Viele starre Bruchstücke in wenigen Netzen: Ecken werden auf der CPU nachgeführt, aber nur, solange sich etwas bewegt. */
class Pieces {
  readonly group = new THREE.Group();
  readonly at: THREE.Matrix4[];
  private sets: { geo: THREE.BufferGeometry; pos: Float32Array; nor: Float32Array; piece: Uint16Array }[] = [];

  constructor(
    readonly count: number,
    draw: (k: PlaceKit, i: number) => void,
    kit: () => PlaceKit,
    reach: THREE.Sphere,
  ) {
    this.at = Array.from({ length: count }, () => new THREE.Matrix4());
    const by = new Map<THREE.Material, { mesh: THREE.Mesh; geos: THREE.BufferGeometry[]; piece: number[] }>();
    for (let i = 0; i < count; i++) {
      const k = kit().place(0, 0, 0);
      draw(k, i);
      for (const m of (k.build()?.group.children ?? []) as THREE.Mesh[]) {
        let s = by.get(m.material as THREE.Material);
        if (!s) by.set(m.material as THREE.Material, (s = { mesh: m, geos: [], piece: [] }));
        s.geos.push(m.geometry);
        s.piece.push(i);
      }
    }
    for (const [mat, s] of by) {
      const n = s.geos.reduce((a, g) => a + g.getAttribute('position').count, 0);
      const geo = new THREE.BufferGeometry(),
        piece = new Uint16Array(n);
      for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]] as const) {
        const a = new Float32Array(n * size);
        let o = 0;
        for (const g of s.geos) {
          a.set(g.getAttribute(name).array, o);
          o += g.getAttribute(name).array.length;
        }
        geo.setAttribute(name, new THREE.BufferAttribute(a, size));
      }
      let o = 0;
      s.geos.forEach((g, j) => {
        const c = g.getAttribute('position').count;
        piece.fill(s.piece[j], o, o + c);
        o += c;
        g.dispose();
      });
      geo.boundingSphere = reach.clone();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = s.mesh.name;
      mesh.castShadow = s.mesh.castShadow;
      mesh.receiveShadow = s.mesh.receiveShadow;
      mesh.renderOrder = s.mesh.renderOrder;
      mesh.userData.dynamic = true;
      this.group.add(mesh);
      this.sets.push({ geo, piece, pos: (geo.getAttribute('position').array as Float32Array).slice(), nor: (geo.getAttribute('normal').array as Float32Array).slice() });
    }
  }

  /** Lage eines Stücks: um seinen Ursprung `o` gedreht und verschoben */
  set(i: number, o: THREE.Vector3, dx: number, dy: number, dz: number, axis: THREE.Vector3, angle: number, scale = 1) {
    this.at[i].compose(_v.set(o.x + dx, o.y + dy, o.z + dz), _q.setFromAxisAngle(axis, angle), _s.setScalar(scale)).multiply(_m.makeTranslation(-o.x, -o.y, -o.z));
  }

  commit() {
    for (const s of this.sets) {
      const p = s.geo.getAttribute('position') as THREE.BufferAttribute,
        n = s.geo.getAttribute('normal') as THREE.BufferAttribute;
      for (let v = 0; v < s.piece.length; v++) {
        const e = this.at[s.piece[v]].elements,
          x = s.pos[v * 3],
          y = s.pos[v * 3 + 1],
          z = s.pos[v * 3 + 2],
          a = s.nor[v * 3],
          b = s.nor[v * 3 + 1],
          c = s.nor[v * 3 + 2];
        p.setXYZ(v, e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
        n.setXYZ(v, e[0] * a + e[4] * b + e[8] * c, e[1] * a + e[5] * b + e[9] * c, e[2] * a + e[6] * b + e[10] * c);
      }
      p.needsUpdate = n.needsUpdate = true;
    }
  }

  dispose() {
    for (const s of this.sets) s.geo.dispose();
  }
}

/** Weicher runder Fleck (Lichtschein additiv, Ruß dunkel) flach auf dem Boden */
function spot(color: number, r: number, light: boolean): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const f = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  f.addColorStop(0, 'rgba(255,255,255,1)');
  f.addColorStop(light ? 0.35 : 0.55, light ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,0.8)');
  f.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = f;
  g.fillRect(0, 0, 128, 128);
  if (!light)
    for (let i = 0; i < 160; i++) {
      const a = rnd(i, 1) * 6.283,
        d = 40 + 24 * rnd(i, 2);
      g.globalCompositeOperation = 'destination-out';
      g.globalAlpha = 0.5 * rnd(i, 4);
      g.beginPath();
      g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 2 + 7 * rnd(i, 3), 0, 7);
      g.fill();
    }
  const m = new THREE.MeshBasicMaterial({ color, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, blending: light ? THREE.AdditiveBlending : THREE.NormalBlending });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2), m);
  mesh.userData.noShadow = mesh.userData.dynamic = true;
  mesh.renderOrder = 1;
  return mesh;
}

interface Act {
  ev: ZeEvent;
  i: number;
  prev: number;
  pose(t: number, dt: number): void;
  cues: [at: number, run: () => void][];
}

export class ZeEventFx {
  readonly group = new THREE.Group();
  /** bewegliche oder erst später klingende Quellen; `off` und `pos` werden hier nachgeführt */
  readonly emitters: Emitter[] = [];
  /** Stärke der Sturmböe 0…1 (Nebel und Schneetreiben) */
  squall = 0;
  host: ZeFxHost | null = null;
  private acts: Act[] = [];
  private own: { dispose(): void }[] = [];
  private clock = Number.NaN;
  private time = 0;
  /** Körper mit Bewegung, für Prüfungen */
  readonly bodies = new Map<string, THREE.Object3D>();

  constructor(private readonly c: ZeFxCtx) {
    this.group.name = 'zeEvents';
    this.group.userData.moves = true;
    const make: Record<ZeEvent['kind'], (a: Act) => void> = {
      fair: (a) => this.fair(a),
      collapse: (a) => this.collapse(a),
      heli: (a) => this.heli(a),
      runaway: (a) => this.runaway(a),
      drop: (a) => this.crane(a),
      whistle: (a) => this.whistle(a),
      thaw: (a) => this.thaw(a),
      squall: (a) => this.storm(a),
    };
    c.map.ze?.events?.forEach((ev, i) => {
      const a: Act = { ev, i, prev: -1, pose: () => {}, cues: [] };
      make[ev.kind](a);
      a.pose(-1, 0);
      this.acts.push(a);
    });
  }

  /** Server-Tick zu dem Bild, das gerade gezeichnet wird; `now` = Uhr der Darstellung (s) */
  update(fx: readonly ZeFx[] | undefined, tick: number, dt: number, now: number) {
    // eigene, gleichmäßig laufende Uhr: die Schätzung des Server-Ticks springt um einige Millisekunden
    this.time = now;
    const run = this.clock + dt * 64;
    this.clock = Math.abs(tick - run) < 16 ? run + (tick - run) * Math.min(1, dt * 3) : tick;
    for (const a of this.acts) {
      const f = fx?.find((x) => x[0] === a.i);
      const t = f ? sinceStart(f[1], this.clock) : -1;
      if (t < 0 && a.prev < 0) continue;
      const was = t < a.prev - 0.5 ? -1 : a.prev;
      a.prev = t < 0 ? -1 : Math.max(0, t);
      a.pose(t, dt);
      if (this.host) for (const [at, go] of a.cues) if (was < at && t >= at && t - at < 0.7) go();
    }
  }

  dispose() {
    for (const o of this.own) o.dispose();
  }

  // ------------------------------------------------------------------------------------------------------------------

  private decor(ev: ZeEvent, kind?: string): Decor[] {
    return this.c.map.decor.filter((d) => d.ev?.split(':')[0] === ev.id && (!kind || d.kind === kind));
  }
  /** Gezeichnete Teile als eigenes, um `pivot` bewegliches Stück */
  private body(name: string, pivot: Vec3, ...parts: (THREE.Object3D | null)[]) {
    const g = new THREE.Group(),
      inner = new THREE.Group();
    g.position.set(pivot.x, pivot.y, pivot.z);
    inner.position.set(-pivot.x, -pivot.y, -pivot.z);
    for (const p of parts) if (p) inner.add(p);
    g.add(inner);
    g.name = `ze:${name}`;
    this.group.add(g);
    this.bodies.set(name, g);
    return g;
  }
  private draw(run: (k: PlaceKit) => void): THREE.Group {
    const k = this.c.kit();
    run(k);
    const b = k.build();
    if (!b) return new THREE.Group();
    this.own.push(...b.geometries);
    return b.group;
  }
  private pieces(count: number, center: Vec3, radius: number, draw: (k: PlaceKit, i: number) => void) {
    const p = new Pieces(count, draw, () => this.c.kit(), new THREE.Sphere(V(center.x, center.y, center.z), radius));
    this.own.push(p);
    this.group.add(p.group);
    return p;
  }
  private spot(color: number, r: number, light: boolean, p: Vec3) {
    const m = spot(color, r, light);
    m.position.set(p.x, p.y, p.z);
    const mat = m.material as THREE.MeshBasicMaterial;
    this.own.push(m.geometry, mat, mat.map!);
    this.group.add(m);
    return m;
  }
  private emitter(kind: Emitter['kind'], pos: Vec3, radius: number, gain: number, ref: number): Emitter {
    const e: Emitter = { kind, pos: { ...pos }, radius, gain, ref, seed: 0.5, off: true, moving: true };
    this.emitters.push(e);
    return e;
  }

  // --------------------------------------------------------------------------------------------------------- Rummelplatz

  /** Karussell und Riesenrad laufen an, die Lampen flackern auf, die Drehorgel spielt */
  private fair(a: Act) {
    const ev = a.ev,
      bulbs: THREE.MeshBasicMaterial[] = [];
    // eigene Kopie des Leuchtmaterials: Helligkeit folgt dem Ereignis
    const own = (g: THREE.Group) => {
      for (const m of g.children as THREE.Mesh[])
        if (m.name.endsWith(':glow')) {
          const mat = (m.material as THREE.MeshBasicMaterial).clone();
          m.material = mat;
          bulbs.push(mat);
          this.own.push(mat);
        }
      return g;
    };
    const turn: ((t: number) => void)[] = [];
    for (const d of this.decor(ev, 'carousel')) {
      const g = this.body('carousel', d.pos, instanceProp('carousel', [new THREE.Matrix4().makeTranslation(d.pos.x, d.pos.y, d.pos.z)]), own(this.draw((k) => drawPlace(k, d))));
      turn.push((t) => (g.rotation.y = -spinAngle(t, 0.62, 0.7, 5)));
    }
    for (const d of this.decor(ev, 'ferris')) {
      const seed = hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 61) % 100000;
      const hub = V(d.pos.x, d.pos.y + FERRIS.hub, d.pos.z);
      this.group.add(own(this.draw((k) => ferrisFrame(k.place(d.pos.x, d.pos.y, d.pos.z, d.yaw ?? 0), d, seed))));
      const g = this.body('ferris', hub, own(this.draw((k) => ferrisWheel(k.place(hub.x, hub.y, hub.z), seed))));
      // Gondeln: je Material ein Instanz-Netz, hängen in jeder Stellung senkrecht
      const sets = [false, true].flatMap((paint) =>
        (this.draw((k) => ferrisGondola(k.place(0, 0, 0), paint)).children as THREE.Mesh[]).map((m) => {
          const im = new THREE.InstancedMesh(m.geometry, m.material, FERRIS.n);
          if (paint) for (let i = 0; i < FERRIS.n; i++) im.setColorAt(i, new THREE.Color(GONDOLA_PAINT[i % GONDOLA_PAINT.length]));
          im.castShadow = im.receiveShadow = true;
          im.frustumCulled = false;
          im.name = 'ze:gondolas';
          g.add(im);
          return im;
        }),
      );
      turn.push((t) => {
        const w = spinAngle(t, 0.17, 1.4, 7);
        g.rotation.z = w;
        // leichtes Pendeln, wenn das Rad anläuft
        const swing = t > 0 ? 0.13 * Math.exp(-Math.max(0, t - 2) / 9) * Math.sin(t * 1.9) * smooth((t - 1.4) / 2) : 0;
        for (let i = 0; i < FERRIS.n; i++) {
          const q = (i / FERRIS.n) * Math.PI * 2;
          _m.compose(_v.set(Math.sin(q) * FERRIS.r, -Math.cos(q) * FERRIS.r, 0), _q.setFromEuler(_e.set(0, 0, -w + swing * (0.6 + 0.8 * rnd(i, 3)))), _s.setScalar(1));
          for (const im of sets) im.setMatrixAt(i, _m);
        }
        for (const im of sets) im.instanceMatrix.needsUpdate = true;
      });
    }
    const glow = this.spot(0xffa24a, 8.5, true, V(ev.at.x, 0.03, ev.at.z));
    const music = this.emitter('musicbox', { x: ev.at.x, y: 5, z: ev.at.z }, 85, 1.25, 7);
    a.pose = (t) => {
      const l = fairLight(ev, t);
      for (const m of bulbs) m.color.setScalar(l);
      (glow.material as THREE.MeshBasicMaterial).opacity = 0.32 * Math.max(0, l - 0.16);
      for (const f of turn) f(t);
      music.off = t < 0.9;
    };
    a.cues.push([0.02, () => this.host!.play('defuse', { x: ev.at.x, y: 2, z: ev.at.z }, { gain: 1.4, ref: 9, max: 90, rate: 0.6, prio: true })]);
  }

  // -------------------------------------------------------------------------------------------------------------- Brücke

  /** Ein Brückenfeld ächzt, reißt und bricht in den Fluss */
  private collapse(a: Act) {
    const ev = a.ev,
      part = zePart(ev);
    const solid = this.c.map.brushes.filter((b) => b.part === part && b.style !== 'proxy' && b.mat !== 'clip');
    const deck = solid.reduce((p, q) => ((q.max.x - q.min.x) * (q.max.z - q.min.z) > (p.max.x - p.min.x) * (p.max.z - p.min.z) ? q : p));
    const { min, max } = deck;
    const water = this.c.map.decor.find((d) => d.kind === 'water' && d.to && d.pos.x <= min.x && d.to.x >= max.x)?.pos.y ?? -3.2;
    const whole = this.body('deck', V((min.x + max.x) / 2, 0, (min.z + max.z) / 2), this.c.blocks(solid));

    // Bruchstücke: verzogenes Raster, benachbarte Stücke teilen sich die gezackte Kante
    const nx = 4,
      nz = 5;
    const corner = (i: number, j: number): [number, number] => {
      const w = (max.x - min.x) / nx,
        l = (max.z - min.z) / nz;
      return [min.x + w * (i + (i > 0 && i < nx ? (rnd(i, j, 1) - 0.5) * 0.55 : 0)), min.z + l * (j + (j > 0 && j < nz ? (rnd(i, j, 2) - 0.5) * 0.5 : 0))];
    };
    const edge = (i: number, j: number, along: 0 | 1): [number, number][] => {
      const p = corner(i, j),
        q = along ? corner(i, j + 1) : corner(i + 1, j);
      const rim = along ? i === 0 || i === nx : j === 0 || j === nz;
      return [0.24, 0.5, 0.77].map((u, k) => {
        const o = rim ? 0 : (rnd(i * 7 + along, j, 10 + k) - 0.5) * 0.42;
        return [p[0] + (q[0] - p[0]) * u + (along ? o : 0), p[1] + (q[1] - p[1]) * u + (along ? 0 : o)];
      });
    };
    const outline = (i: number, j: number): [number, number][] => [
      corner(i, j),
      ...edge(i, j, 0),
      corner(i + 1, j),
      ...edge(i + 1, j, 1),
      corner(i + 1, j + 1),
      ...edge(i, j + 1, 0).reverse(),
      corner(i, j + 1),
      ...edge(i, j, 1).reverse(),
    ];
    const top = this.c.tone(deck);
    const cells = Array.from({ length: nx * nz }, (_, n) => ({ i: n % nx, j: Math.floor(n / nx) }));
    const mid = cells.map(({ i, j }) => {
      const o = outline(i, j);
      return V(o.reduce((s, p) => s + p[0], 0) / o.length, (min.y + max.y) / 2, o.reduce((s, p) => s + p[1], 0) / o.length);
    });
    const kerbs = solid.filter((b) => b !== deck);
    const broken = this.pieces(cells.length, V(ev.at.x, -2, ev.at.z), 12, (k, n) => {
      const { i, j } = cells[n];
      this.slab(k, outline(i, j), min.y, max.y, top);
      // Gehweg über den äußeren Stücken
      for (const b of kerbs) {
        if ((b.min.z + b.max.z) / 2 < ev.at.z ? j !== 0 : j !== nz - 1) continue;
        const w = (max.x - min.x) / nx,
          x0 = min.x + w * i,
          c = this.c.tone(b);
        k.box(c.mat, x0 + w / 2, b.min.y, (b.min.z + b.max.z) / 2, w, b.max.y - b.min.y, b.max.z - b.min.z, [c.color.r, c.color.g, c.color.b]);
      }
    });
    const fall = cells.map(({ i, j }, n) => {
      // die Mitte bricht zuerst, die Ränder folgen
      const off = Math.hypot((i - (nx - 1) / 2) / nx, (j - (nz - 1) / 2) / nz);
      const ang = rnd(n, 5) * Math.PI * 2;
      return {
        from: ev.lead + off * 0.75 + rnd(n, 4) * 0.12,
        depth: 0.9 - water + -0.4 + (rnd(n, 6) - 0.35) * 0.7,
        axis: V(Math.cos(ang), (rnd(n, 7) - 0.5) * 0.4, Math.sin(ang)).normalize(),
        tilt: 0.3 + 0.75 * rnd(n, 8),
        dx: (rnd(n, 9) - 0.5) * 0.8,
        dz: (rnd(n, 11) - 0.5) * 0.9,
      };
    });

    // Fachwerk und Zaun je Seite kippen nach außen ins Wasser
    const sides = [-1, 1].map((s) => {
      const mine = this.decor(ev).filter((d) => Math.sign(d.pos.z - ev.at.z) === s);
      return { s, g: this.body(`truss${s}`, V(ev.at.x, 0, ev.at.z + s * 6.3), this.draw((k) => mine.forEach((d) => drawPlace(k, d)))) };
    });

    // Risse laufen über das Feld, bevor es bricht: schmale dunkle Streifen auf den späteren Bruchkanten
    const cracks: number[] = [];
    const strip = (pts: [number, number][]) => {
      for (let q = 0; q + 1 < pts.length; q++) {
        const [x0, z0] = pts[q],
          [x1, z1] = pts[q + 1];
        const L = Math.hypot(x1 - x0, z1 - z0) || 1,
          w = 0.012 + 0.03 * rnd(Math.round(x0 * 50), Math.round(z0 * 50)),
          nX = (-(z1 - z0) / L) * w,
          nZ = ((x1 - x0) / L) * w;
        cracks.push(x0 - nX, 0, z0 - nZ, x0 + nX, 0, z0 + nZ, x1 + nX, 0, z1 + nZ, x0 - nX, 0, z0 - nZ, x1 + nX, 0, z1 + nZ, x1 - nX, 0, z1 - nZ);
      }
    };
    const lines: [number, [number, number][]][] = [];
    for (const { i, j } of cells) {
      if (i > 0) lines.push([rnd(i, j, 21) * 0.6 + Math.abs(j - 2) * 0.1, [corner(i, j), ...edge(i, j, 1), corner(i, j + 1)]]);
      if (j > 0) lines.push([rnd(i, j, 22) * 0.6 + Math.abs(i - 1.5) * 0.15, [corner(i, j), ...edge(i, j, 0), corner(i + 1, j)]]);
    }
    for (const [, l] of lines.sort((p, q) => p[0] - q[0])) strip(l);
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(cracks, 3));
    const cm = new THREE.MeshBasicMaterial({ color: 0x0c0a08, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
    this.own.push(cg, cm);
    const crack = new THREE.Mesh(cg, cm);
    crack.position.y = 0.004;
    crack.userData.dynamic = crack.userData.noShadow = true;
    this.group.add(crack);
    const nv = cracks.length / 3;

    // Bruchkanten der stehen gebliebenen Felder: abgeplatzter Asphalt und Bewehrungsstahl
    const stubs = this.draw((k) => {
      for (const [x, s] of [[min.x, 1], [max.x, -1]] as const) {
        for (let j = 0; j < 9; j++) {
          const z0 = min.z + ((max.z - min.z) * j) / 9,
            z1 = min.z + ((max.z - min.z) * (j + 1)) / 9,
            w = 0.08 + 0.26 * rnd(j, s + 3, 31),
            w2 = 0.05 + 0.24 * rnd(j, s + 3, 32);
          const p: [number, number][] = [[x - s * 0.02, z0], [x + s * w, z0 + 0.1], [x + s * w2, (z0 + z1) / 2], [x + s * w * 0.8, z1 - 0.08], [x - s * 0.02, z1]];
          this.slab(k, s > 0 ? p : p.reverse(), min.y + 0.12 + 0.3 * rnd(j, s, 33), max.y - 0.03, top);
        }
        for (let j = 0; j < 26; j++) {
          const z = min.z + 0.3 + ((max.z - min.z - 0.6) * j) / 25,
            y = j % 2 ? -0.22 : -0.6,
            L = 0.35 + 0.75 * rnd(j, s + 5, 34),
            sag = 0.1 + 0.5 * rnd(j, s, 35);
          k.tube('metal', [V(x - s * 0.1, y, z), V(x + s * L * 0.5, y - sag * 0.15, z + (rnd(j, 36) - 0.5) * 0.12), V(x + s * L, y - sag * L, z + (rnd(j, 37) - 0.5) * 0.3)], 0.014, 0x7a4a30, 6, 5);
        }
      }
    });
    this.group.add(stubs);

    const settle = Math.max(...fall.map((f) => drop(0, f.from, f.depth).end)) + 2;
    let still = false;
    a.pose = (t) => {
      const down = t >= ev.lead;
      whole.visible = !down;
      broken.group.visible = stubs.visible = down;
      // Vorspiel: das Feld sackt, Risse wachsen
      const u = Math.max(0, Math.min(1, t / ev.lead));
      whole.position.y = down || t < 0 ? 0 : -0.05 * u * u - 0.012 * u * Math.max(0, Math.sin(t * 23));
      crack.visible = t > 0.4 && !down;
      crack.position.y = 0.004 + whole.position.y;
      cg.setDrawRange(0, Math.floor((nv * smooth(u * 1.1)) / 6) * 6);
      for (const { s, g } of sides) {
        const d = drop(t, ev.lead + 0.35 + (s > 0 ? 0.25 : 0), -water - 0.2);
        g.position.set(ev.at.x, whole.position.y - d.y, ev.at.z + s * (6.3 + 1.1 * d.k));
        g.rotation.set(s * (1.08 * smooth(d.k * 0.75 + Math.max(0, t - d.end) * 0.35) + (down ? 0 : 0.006 * u * Math.sin(t * 19))), 0, s * 0.05 * d.k);
      }
      if (!down) return void (still = false);
      if (still) return;
      still = t > settle;
      fall.forEach((f, n) => {
        const d = drop(t, f.from, f.depth);
        const sink = 0.12 * smooth((t - d.end) / 1.5);
        broken.set(n, mid[n], f.dx * d.k, -d.y - sink, f.dz * d.k, f.axis, f.tilt * d.k);
      });
      broken.commit();
    };

    const at = (x: number, z: number, y = 0) => ({ x: ev.at.x + x, y, z: ev.at.z + z });
    [0.05, 2.1, 3.9, 5.4, 6.7].forEach((s, n) =>
      a.cues.push([
        s,
        () => {
          const h = this.host!;
          h.play('bridge_creak', at(0, 0), { gain: 0.9 + 0.12 * n, ref: 14, max: 160, variant: n % 3, rate: 1 - 0.03 * n, prio: true, occ: 0.4 });
          h.shake(0.45 + 0.18 * n, at(0, 0), 26);
          for (let q = 0; q < 5 + 2 * n; q++) {
            h.effects.puff(at((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 12, 0.05), { color: 0x9a9084, size: 0.35, life: 1.1, alpha: 0.4, rise: 0.4, spread: 0.6 });
            h.effects.puff(at((Math.random() - 0.5) * 10, Math.random() < 0.5 ? -6.1 : 6.1, -0.9), { color: 0x8a8074, size: 0.4, life: 1.2, alpha: 0.5, rise: -1.4, spread: 0.3 });
          }
        },
      ]),
    );
    a.cues.push([
      ev.lead,
      () => {
        const h = this.host!;
        h.play('bridge_fall', at(0, 0, -1), { gain: 1.35, ref: 22, max: 320, prio: true, occ: 0.3, send: 0.2 });
        h.shake(2, at(0, 0), 60);
        for (let q = 0; q < 46; q++) h.effects.puff(at((Math.random() - 0.5) * 11, (Math.random() - 0.5) * 13, -0.2), { color: q % 3 ? 0x9c9286 : 0x6e675e, size: 1.1 + Math.random(), life: 1.6 + Math.random() * 1.4, alpha: 0.55, rise: 0.9 + Math.random() * 1.6, spread: 2.2 });
        h.effects.chips(at(0, 0, 0), { n: 60, reach: 5, up: 4, speed: 3, size: 0.09, color: 0x5a554e, life: 1.4 });
      },
    ]);
    // Aufschlag im Wasser: Fontänen
    for (const s of [0.72, 0.95, 1.25, 1.6])
      a.cues.push([
        ev.lead + s,
        () => {
          for (let q = 0; q < 7; q++) {
            const p = at((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 11, water + 0.1);
            this.host!.effects.puff(p, { color: 0xc8d4d2, size: 0.8, life: 0.9, alpha: 0.6, rise: 4.2, spread: 0.7, gravity: 6 });
            this.host!.effects.chips(p, { n: 9, reach: 0.5, up: 5.5, speed: 1.6, size: 0.05, color: 0xd6e2e0, life: 1 });
          }
        },
      ]);
  }

  /** Platte mit gezacktem Umriss (x/z), Oberseite in der Oberfläche der Map, Bruchflächen aus Beton */
  private slab(k: PlaceKit, pts: [number, number][], y0: number, y1: number, top: { mat: MaterialId; color: THREE.Color }) {
    const s = matScale(top.mat),
      c = matScale('concrete');
    const tri = THREE.ShapeUtils.triangulateShape(pts.map(([x, z]) => new THREE.Vector2(x, z)), []);
    const area = pts.reduce((a, p, i) => a + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0);
    const face = (y: number, up: boolean, scale: number) => {
      const pos: number[] = [],
        uv: number[] = [];
      for (const t of tri) {
        const [p, q, r] = t.map((i) => pts[i]);
        const cw = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0; // x/z: gegen den Uhrzeigersinn heißt nach unten
        for (const v of cw === up ? [p, r, q] : [p, q, r]) pos.push(v[0], y, v[1]), uv.push(v[0] / scale, v[1] / scale);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return g;
    };
    k.add(top.mat, face(y1, true, s), [top.color.r, top.color.g, top.color.b]);
    k.add('concrete', face(y0, false, c), 0x8a8580);
    const pos: number[] = [],
      uv: number[] = [];
    let run = 0;
    for (let i = 0; i < pts.length; i++) {
      const [p, q] = area > 0 ? [pts[i], pts[(i + 1) % pts.length]] : [pts[(i + 1) % pts.length], pts[i]];
      const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (const [v, y, u] of [[p, y0, 0], [p, y1, 0], [q, y1, L], [p, y0, 0], [q, y1, L], [q, y0, L]] as const) pos.push(v[0], y, v[1]), uv.push((run + u) / c, y / c);
      run += L;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    k.add('concrete', g, 0xa8a29a);
  }

  // -------------------------------------------------------------------------------------------------------- Hubschrauber

  /** Fliegt von außerhalb der Map ein und setzt auf; Abwind wirbelt Staub oder Schnee auf */
  private heli(a: Act) {
    const ev = a.ev,
      d = this.decor(ev, 'vehicle')[0];
    const dir = heliFrom(ev, this.c.map.bounds);
    const h = buildHeli((c, r, m) => this.c.std(c, r, m) as THREE.MeshStandardMaterial, this.c.disposed);
    const g = this.body('heli', V(0, 0, 0), h.group);
    const come = Math.atan2(dir.x, dir.z), // Nase (+z des Modells) zeigt vom Platz weg nach außen; Anflug mit der Nase zum Platz
      yaw = d?.yaw ?? 0;
    const e = this.emitter('heli', ev.at, 190, 1.5, 16);
    const snow = this.c.theme === 'arctic';
    let next = 0;
    // schnell drehender Rotor: verwischte Scheibe, sobald das Modell da ist
    let disc: THREE.Mesh | null = null;
    const blur = () => {
      const rotor = h.group.getObjectByName('rotor');
      if (!rotor) return;
      h.group.updateWorldMatrix(true, true);
      const b = new THREE.Box3().setFromObject(rotor),
        c = b.getCenter(V());
      disc = new THREE.Mesh(new THREE.RingGeometry(0.4, Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x1c1c1e, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }));
      disc.position.copy(h.group.worldToLocal(c));
      disc.userData.noShadow = disc.userData.dynamic = true;
      this.own.push(disc.geometry, disc.material as THREE.Material);
      h.group.add(disc);
    };
    a.pose = (t, dt) => {
      g.visible = t >= 0;
      e.off = t < 0;
      if (t < 0) return;
      const p = heliPose(ev, t, dir.x, dir.z);
      g.position.set(p.x, p.y, p.z);
      // im Schwebeflug in die Endrichtung drehen
      const turn = smooth((t / ev.lead - 0.5) / 0.3);
      let dy = yaw - (come + Math.PI);
      dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
      g.rotation.set(p.pitch, come + Math.PI + dy * turn, p.roll, 'YXZ');
      h.animate(0, dt * (t < ev.lead ? 9 : 5));
      if (!disc) blur();
      Object.assign(e.pos, { x: p.x, y: p.y + 2.5, z: p.z });
      if (p.wash > 0.05 && this.host && this.time > next) {
        next = this.time + 0.045;
        const q = Math.random() * Math.PI * 2,
          r = 1.5 + Math.random() * 4.5;
        for (let n = 0; n < 2; n++)
          this.host.effects.puff(
            { x: ev.at.x + Math.cos(q + n * 2.6) * r, y: ev.at.y + 0.15, z: ev.at.z + Math.sin(q + n * 2.6) * r },
            { color: snow ? 0xf2f6ff : 0xa8977e, size: 0.7 + Math.random() * 0.7, life: 1.1, alpha: 0.42 * p.wash, rise: 0.5, spread: 0.4, vx: Math.cos(q + n * 2.6) * 8 * p.wash, vz: Math.sin(q + n * 2.6) * 8 * p.wash },
          );
      }
    };
    a.cues.push([ev.lead, () => this.host!.shake(0.5, ev.at, 14)]);
  }

  // ---------------------------------------------------------------------------------------------------------------- Kran

  /** Erst reißt eine Trosse, dann der Rest: Der Container stürzt in den Hof */
  private crane(a: Act) {
    const ev = a.ev,
      { from, start, half } = ev.path!;
    const load = this.c.map.brushes.filter((b) => b.part === zePart(ev, true));
    const top = from.y + half.y * 2;
    const box = buildContainers(load, this.c.theme);
    if (box) box.frustumCulled = false;
    // Container stehen sonst auf dem Boden: hier sieht man den Unterboden mit seinen Querträgern
    const floor = this.draw((k) => {
      k.place(from.x, from.y, from.z);
      k.box('plain', 0, 0.12, 0, half.x * 2 - 0.12, 0.04, half.z * 2 - 0.12, 0x4a3a30);
      for (let i = 0; i < 13; i++) k.box('blech', 0, 0.02, -half.z + 0.35 + (i * (half.z * 2 - 0.7)) / 12, half.x * 2 - 0.16, 0.1, 0.06, 0x6e4a26);
    });
    const g = this.body('load', V(from.x, top, from.z), box, floor);
    const hook = 0.82; // Höhe des Hakens über dem Dach
    const sling = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    const ropes = sling.map(([sx, sz]) => {
      const r = this.draw((k) => beam(k.place(0, 0, 0), 'metal_dark', V(sx * (half.x - 0.1), 0, sz * (half.z - 0.12)), V(0, hook, 0), 0.035, 0.035, 0x3a3632));
      g.add(r);
      return r;
    });
    // nach dem Reißen baumeln die Enden am Haken
    const loose = this.draw((k) => {
      k.place(0, 0, 0);
      for (const [n, [sx, sz]] of sling.entries()) k.tube('metal_dark', [V(0, 0, 0), V(sx * 0.12, -0.5, sz * 0.16), V(sx * (0.05 + 0.1 * rnd(n, 4)), -1.1 - 0.7 * rnd(n, 5), sz * 0.1)], 0.02, 0x3a3632, 8, 5);
    });
    const tail = this.body('ropes', V(0, 0, 0), loose);
    tail.position.set(from.x, top + hook, from.z);
    const first = start * 0.5;
    a.pose = (t) => {
      const p = pathAt(ev, t);
      const kick = t > first ? 0.1 * (1 - Math.exp(-(t - first) * 9) * Math.cos((t - first) * 13)) : 0;
      const land = t - ev.lead;
      const air = t > start ? smooth((ev.lead - t) / (ev.lead - start)) : 1;
      const hop = land > 0 ? 0.16 * Math.exp(-land * 6) * Math.abs(Math.sin(land * 15)) : 0;
      const sway = t < start ? 0.006 * Math.sin((t < 0 ? this.time : t) * 0.9) : 0;
      g.position.set(from.x, top + (p.y - from.y) + hop - kick * 0.8 * air, from.z);
      g.rotation.set(kick * 0.9 * air + sway, 0, -kick * 0.35 * air);
      ropes.forEach((r, n) => (r.visible = t < (n === 1 ? first : start)));
      tail.visible = t >= start;
      tail.rotation.set(0.3 * Math.exp(-(t - start) * 0.5) * Math.sin((t - start) * 3.1), 0, 0.2 * Math.exp(-(t - start) * 0.4) * Math.cos((t - start) * 2.7));
    };
    const hp = { x: from.x, y: top + hook, z: from.z };
    for (const [s, v] of [[first, 0], [start, 1]] as const)
      a.cues.push([
        s,
        () => {
          this.host!.play('cable_snap', hp, { gain: 1.3, ref: 16, max: 200, variant: v, prio: true, occ: 0.4 });
          this.host!.effects.chips(hp, { n: 14, reach: 0.4, up: 1, speed: 4, size: 0.04, color: 0xffd890, life: 0.5, glow: true });
        },
      ]);
    a.cues.push([
      ev.lead,
      () => {
        const h = this.host!;
        h.play('container_fall', { ...ev.at, y: 1 }, { gain: 1.4, ref: 18, max: 260, prio: true, occ: 0.35, send: 0.2 });
        h.shake(1.7, ev.at, 34);
        for (let q = 0; q < 44; q++) {
          const w = q / 44,
            along = q % 2 ? 1 : -1;
          const x = q % 4 < 2 ? (w * 2 - 1) * half.x : along * half.x,
            z = q % 4 < 2 ? along * half.z : (w * 2 - 1) * half.z;
          h.effects.puff({ x: ev.at.x + x, y: 0.15, z: ev.at.z + z }, { color: 0x9a9288, size: 0.9 + Math.random() * 0.7, life: 1.3 + Math.random(), alpha: 0.5, rise: 0.6, spread: 0.5, vx: x * 2.2, vz: z * 1.4 });
        }
        h.effects.chips({ ...ev.at, y: 0.1 }, { n: 40, reach: 2.6, up: 3, speed: 4, size: 0.06, color: 0x6e6860, life: 1 });
      },
    ]);
  }

  // ---------------------------------------------------------------------------------------------------------- Kesselwagen

  /** Rollt los, durchschlägt das Brückentor, kippt um und brennt aus */
  private runaway(a: Act) {
    const ev = a.ev,
      { start, half, to } = ev.path!;
    const tank = instanceProp('railtank', [new THREE.Matrix4()]);
    const wagon = this.body('wagon', V(0, 0, 0), tank);
    wagon.rotation.order = 'YXZ';
    // nach der Explosion verrußt
    const paint = (k: number) => {
      for (const m of (tank?.children ?? []) as THREE.InstancedMesh[]) {
        m.setColorAt(0, new THREE.Color(k, k * 0.93, k * 0.86));
        m.instanceColor!.needsUpdate = true;
      }
    };
    paint(1);
    const stop = this.decor(ev, 'bufferstop')[0];
    const buffer = stop && this.body('buffer', stop.pos, this.draw((k) => drawPlace(k, stop)));
    const rail = this.emitter('rail', ev.path!.from, 120, 0.2, 9);
    const burn = this.emitter('fire', { x: to.x, y: 1, z: to.z }, 45, 1.6, 4);
    const fire = new FireField(11);
    this.own.push(fire);
    this.group.add(fire.mesh);
    const soot = this.spot(0x0a0908, 6.5, false, V(to.x - 0.1, 0.02, to.z));
    const span = to.z - ev.path!.from.z;
    const hit = stop ? timeAt(ev, (stop.pos.z - 0.35 - half.z - ev.path!.from.z) / span) : ev.lead;

    const gateDef = this.c.map.dynamics.find((d) => d.bursts),
      gate = gateDef && this.c.doors.get(gateDef.id);
    const door = gate && this.gate(gateDef!, gate, to.x);
    let lit = false,
      next = 0;
    a.pose = (t, dt) => {
      const p = pathAt(ev, t),
        roll = t > start && t < ev.lead;
      const v = roll ? (2 * span * (t - start)) / (ev.lead - start) ** 2 : 0;
      const tip = smooth((t - ev.lead) / 0.75);
      // Kippen über die linke Schiene, danach leicht verdreht liegen bleiben
      const bump = roll ? 0.012 * Math.min(1, v / 12) * Math.sin(t * 34) : 0;
      wagon.position.set(p.x + 1.55 * tip, p.y + bump + 1.28 * tip + 0.5 * Math.sin(Math.PI * Math.min(1, tip)) * (tip < 1 ? 1 : 0), p.z);
      wagon.rotation.set(0, 0.045 * tip, 1.45 * tip + bump * 0.3);
      if (buffer) {
        const u = Math.max(0, t - hit);
        buffer.visible = t < ev.lead;
        buffer.position.set(stop.pos.x + 0.7 * u, Math.min(1.1, u * 4) * (u > 0 ? 1 : 0), u > 0 ? Math.max(stop.pos.z, p.z + half.z + 0.35) : stop.pos.z);
        buffer.rotation.set(-Math.min(1.3, u * 5), 0, Math.min(0.5, u * 1.2));
      }
      rail.off = !roll;
      Object.assign(rail.pos, { x: p.x, y: 0.8, z: p.z });
      rail.level = Math.min(1, 0.18 + v / 13);
      rail.pitch = 0.6 + 0.5 * Math.min(1, v / 20);
      const burning = t >= ev.lead;
      burn.off = !burning;
      soot.visible = burning;
      (soot.material as THREE.MeshBasicMaterial).opacity = 0.82 * smooth((t - ev.lead) / 0.4);
      if (burning !== lit) {
        lit = burning;
        const born = this.time - Math.max(0, t - ev.lead);
        const src = (x: number, z: number, w: number, dd: number, h: number, y: number): FireSource => ({ x: to.x + x, y, z: to.z + z, w, d: dd, h, smoke: 1.6, born });
        const row = [-4.2, -2.6, -1, 0.6, 2.2, 3.8].map((z, n) => src(0.35 * (n % 2 ? 1 : -1), z, 1.7, 1.7, 2.6 + 1.9 * rnd(n, 81), 1.7));
        fire.set(burning ? [...row, src(-1.9, -2.2, 1.2, 1.8, 1.7, 0), src(-1.8, 1.4, 1.1, 1.6, 1.3, 0), src(1.9, 2.6, 1.2, 1.6, 1.9, 0), src(2, -0.8, 1, 1.4, 1.4, 0), src(0.2, 5.6, 1.3, 1, 1.5, 0)] : []);
        paint(burning ? 0.24 : 1);
      }
      if (roll && v > 7 && this.host && this.time > next) {
        next = this.time + 0.03;
        for (const s of [-0.75, 0.75]) this.host.effects.sparksAt({ x: p.x + s, y: 0.1, z: p.z + (Math.random() - 0.5) * 9 }, 2, 0, 2.5, -v * 0.35);
        this.host.shake(0.05, { x: p.x, y: 1, z: p.z }, 22);
      }
      door?.(dt, t);
    };
    a.cues.push(
      [0.25, () => this.host!.play('gate_burst', { ...ev.path!.from, y: 1 }, { gain: 0.5, ref: 12, max: 160, rate: 0.8, occ: 0.4 })],
      [start, () => this.host!.play('bridge_creak', { ...ev.path!.from, y: 1 }, { gain: 1, ref: 14, max: 200, prio: true, occ: 0.3 })],
      [hit, () => this.host!.play('container_fall', { ...to, y: 1, z: stop?.pos.z ?? to.z }, { gain: 1, ref: 16, max: 220, rate: 1.25, prio: true, occ: 0.4 })],
      [
        ev.lead,
        () => {
          const h = this.host!,
            p = { x: to.x, y: 1.6, z: to.z };
          h.boom(p);
          h.shake(2, p, 45);
          for (let q = 0; q < 60; q++) h.effects.puff({ x: p.x + (Math.random() - 0.5) * 5, y: 0.8 + Math.random() * 2, z: p.z + (Math.random() - 0.5) * 9 }, { color: q % 3 ? 0x1c1916 : 0x3a322a, size: 1.4 + Math.random() * 1.4, life: 2.2 + Math.random() * 2.2, alpha: 0.75, rise: 2.4 + Math.random() * 3, spread: 2.2 });
          for (let q = 0; q < 26; q++) h.effects.puff({ x: p.x + (Math.random() - 0.5) * 3, y: 1 + Math.random() * 1.5, z: p.z + (Math.random() - 0.5) * 7 }, { color: q % 2 ? 0xff8a2a : 0xffc050, size: 1.6 + Math.random(), life: 0.45 + Math.random() * 0.3, alpha: 0.85, rise: 5, spread: 4, glow: true });
          h.effects.chips(p, { n: 50, reach: 2, up: 7, speed: 8, size: 0.07, color: 0xffa040, life: 1.3, glow: true });
        },
      ],
    );
  }

  /** Tor, das ein Fahrzeug aus den Schienen schlägt: Stahlplatten fliegen in Fahrtrichtung (+z) und bleiben liegen */
  private gate(d: MapDef['dynamics'][number], v: DoorVisual, x: number) {
    const nx = 8,
      ny = 2,
      w = (d.max.x - d.min.x - 0.02) / nx,
      h = (d.max.y - d.min.y) / ny,
      zc = (d.min.z + d.max.z) / 2;
    const mid: THREE.Vector3[] = [];
    const parts = this.pieces(nx * ny, V((d.min.x + d.max.x) / 2, 2, zc + 5), 18, (k, n) => {
      const i = n % nx,
        j = Math.floor(n / nx);
      const px = d.min.x + 0.01 + w * (i + 0.5),
        py = d.min.y + h * j;
      mid[n] = V(px, py + h / 2, zc);
      const tone = 0.9 + 0.16 * rnd(n, 41);
      k.box('plaster_white', px, py + 0.02, zc, w - 0.03, h - 0.04, 0.05, 0x86a0b0, tone);
      for (const q of [-1, 0, 1]) k.box('plaster_white', px + q * (w / 2 - 0.08), py + 0.02, zc, 0.1, h - 0.04, 0.13, 0x3c434b);
      for (let r = 0; r < 4; r++) k.box('plaster_white', px, py + 0.35 + r * ((h - 0.5) / 4), zc, w - 0.1, 0.1, 0.1, 0x86a0b0, tone * 0.95);
      if (!j) k.box('hazard', px, py + 0.02, zc, w - 0.03, 0.42, 0.14);
    });
    const bridge = { x0: d.min.x + 1.4, x1: d.max.x - 1.4 };
    const fly = mid.map((m, n) => {
      const near = Math.exp(-(((m.x - x) / 3.2) ** 2)); // direkt vor dem Wagen fliegt es am weitesten
      const yaw = (rnd(n, 42) - 0.5) * 2.4;
      const lie = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2 + (rnd(n, 43) - 0.5) * 0.12));
      const tx = Math.max(bridge.x0, Math.min(bridge.x1, m.x + (m.x - x) * 0.25 * near + (rnd(n, 44) - 0.5) * 2)),
        tz = zc + 1.8 + rnd(n, 45) * 3 + near * 5;
      return { vy: 1.2 + 4 * near + rnd(n, 46) * 1.5, delay: (1 - near) * 0.16, tx, tz, lie, y: 0.05 + 0.055 * (n % 3), spin: V(rnd(n, 47) - 0.2, rnd(n, 48) - 0.5, rnd(n, 49) - 0.5).normalize(), turns: near * 5 * (rnd(n, 50) > 0.5 ? 1 : -1) };
    });
    v.openOffset.set(0, 0, 0); // bewegt sich nicht: verschwindet und zerlegt sich
    let age = -1;
    const p = V(),
      q = new THREE.Quaternion(),
      one = V(1, 1, 1),
      idle = new THREE.Quaternion();
    return (dt: number, t: number) => {
      const burst = v.target > 0;
      const was = age;
      age = burst ? (t > 14 ? Math.max(age, t - 10) : Math.max(0, age) + dt) : -1;
      v.mesh.visible = !burst;
      parts.group.visible = burst;
      if (!burst || was > 4) return;
      fly.forEach((f, n) => {
        const m = mid[n],
          r = toss(age - f.delay, f.vy, m.y - f.y);
        p.set(m.x + (f.tx - m.x) * r.k, m.y + r.y, m.z + (f.tz - m.z) * r.k);
        q.slerpQuaternions(idle, f.lie, smooth(r.k));
        if (r.k < 1) q.premultiply(_q.setFromAxisAngle(f.spin, f.turns * r.k * (1 - r.k)));
        parts.at[n].compose(p, q, one).multiply(_m.makeTranslation(-m.x, -m.y, -m.z));
      });
      parts.commit();
      if (was <= 0 && age < 0.4 && this.host) {
        const c = { x, y: 1.8, z: zc };
        this.host.play('gate_burst', c, { gain: 1.4, ref: 20, max: 280, prio: true, occ: 0.35, send: 0.2 });
        this.host.shake(1.4, c, 40);
        this.host.effects.chips(c, { n: 40, reach: 3, up: 3, speed: 9, size: 0.05, color: 0xffc070, life: 0.7, glow: true });
        for (let i = 0; i < 26; i++) this.host.effects.puff({ x: x + (Math.random() - 0.5) * 9, y: Math.random() * 4, z: zc + 0.5 }, { color: 0x8c8880, size: 1 + Math.random(), life: 1.2 + Math.random(), alpha: 0.5, rise: 0.4, spread: 1, vz: 4 });
      }
    };
  }

  // -------------------------------------------------------------------------------------------------------- Dampfpfeife

  private whistle(a: Act) {
    const ev = a.ev,
      long = !!ev.text;
    // hoher Dampfstrahl, solange die Pfeife bläst (Zeiten wie in der Aufnahme)
    const blow: readonly (readonly [number, number])[] = long ? [[0.03, 0.42], [0.75, 0.42], [1.5, 2.3]] : [[0.03, 2.5]];
    let next = 0;
    a.pose = (t) => {
      const u = t - ev.lead;
      if (!this.host || this.time < next || !blow.some(([s, d]) => u >= s && u < s + d)) return;
      next = this.time + 0.02;
      this.host.effects.puff({ ...ev.at }, { color: 0xf4f4f2, size: 0.35, life: 0.9 + Math.random() * 0.8, alpha: 0.7, rise: 7 + Math.random() * 3, spread: 0.35, drag: 2.2 });
    };
    a.cues.push([ev.lead, () => this.host!.play('steam_whistle', ev.at, { gain: 1.5, ref: 26, max: 420, variant: long ? 1 : 0, prio: true, occ: 0.25, send: 0.25 })]);
  }

  // ------------------------------------------------------------------------------------------------------------ Eisblock

  /** Der Block bebt, Risse knacken, dann zerspringt er */
  private thaw(a: Act) {
    const ev = a.ev,
      d = this.decor(ev, 'iceblock')[0];
    if (!d) return;
    const block = this.body(ev.id, d.pos, this.draw((k) => drawPlace(k, d)));
    const n = this.c.detail >= 0.5 ? 34 : 18;
    const seat: THREE.Vector3[] = [];
    const shards = this.pieces(n, V(d.pos.x, 1, d.pos.z), 8, (k, i) => {
      const s = V((rnd(i, a.i, 61) - 0.5) * 3.8, 0.2 + 2 * rnd(i, a.i, 62), (rnd(i, a.i, 63) - 0.5) * 2);
      seat[i] = V(d.pos.x + s.x, d.pos.y + s.y, d.pos.z + s.z);
      const size = 0.16 + 0.34 * rnd(i, a.i, 64) ** 2;
      const g = new THREE.IcosahedronGeometry(size, 0);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let v = 0; v < p.count; v++) {
        const h = Math.round(p.getX(v) * 900) + Math.round(p.getY(v) * 700) * 31;
        const f = 0.7 + 0.6 * rnd(h, Math.round(p.getZ(v) * 800), i);
        p.setXYZ(v, p.getX(v) * f * 1.35, p.getY(v) * f * 0.6, p.getZ(v) * f);
      }
      g.computeVertexNormals();
      k.add(i % 6 === 0 ? 'snow' : 'icy', g.translate(seat[i].x, seat[i].y, seat[i].z), i % 6 === 0 ? 0xffffff : 0xa8dcf0);
    });
    const fly = seat.map((s, i) => {
      const ang = Math.atan2(s.z - d.pos.z, s.x - d.pos.x) + (rnd(i, a.i, 65) - 0.5) * 0.9,
        far = 0.8 + 3.2 * rnd(i, a.i, 66);
      return { dx: Math.cos(ang) * far, dz: Math.sin(ang) * far, vy: 1.5 + 4 * rnd(i, a.i, 67), axis: V(rnd(i, 68) - 0.5, rnd(i, 69) - 0.5, rnd(i, 70) - 0.5).normalize(), turn: 3 + 7 * rnd(i, 71) };
    });
    let still = false;
    a.pose = (t) => {
      const open = t >= ev.lead;
      block.visible = !open;
      shards.group.visible = open;
      const u = t < 0 ? 0 : Math.min(1, t / ev.lead);
      block.rotation.set(0.006 * u * Math.sin(t * 51), 0, 0.008 * u * Math.sin(t * 43));
      if (!open) return void (still = false);
      if (still) return;
      still = t > ev.lead + 3;
      fly.forEach((f, i) => {
        const r = toss(t - ev.lead, f.vy, seat[i].y - d.pos.y - 0.06);
        shards.set(i, seat[i], f.dx * r.k, r.y, f.dz * r.k, f.axis, f.turn * r.k);
      });
      shards.commit();
    };
    const at = { x: d.pos.x, y: d.pos.y + 1.2, z: d.pos.z };
    [0.02, 0.6, 1.1].forEach((s, v) =>
      a.cues.push([
        s,
        () => {
          this.host!.play('ice_crack', at, { gain: 1 + 0.15 * v, ref: 7, max: 70, variant: v, prio: true });
          this.host!.effects.chips(at, { n: 12, reach: 1.8, up: 1, speed: 2.5, size: 0.03, color: 0xe8f6ff, life: 0.6 });
        },
      ]),
    );
    a.cues.push([
      ev.lead,
      () => {
        const h = this.host!;
        h.play('ice_burst', at, { gain: 1.3, ref: 10, max: 120, prio: true, occ: 0.5 });
        h.shake(0.8, at, 14);
        h.effects.chips(at, { n: 60, reach: 1.8, up: 4, speed: 5, size: 0.035, color: 0xe8f6ff, life: 1 });
        for (let q = 0; q < 26; q++) h.effects.puff({ x: at.x + (Math.random() - 0.5) * 4, y: at.y + (Math.random() - 0.5) * 2, z: at.z + (Math.random() - 0.5) * 2 }, { color: 0xf2f8ff, size: 0.8 + Math.random() * 0.8, life: 0.9 + Math.random() * 0.8, alpha: 0.5, rise: 0.5, spread: 1.8 });
      },
    ]);
  }

  // ---------------------------------------------------------------------------------------------------------- Sturmböe

  private storm(a: Act) {
    const ev = a.ev;
    a.pose = (t) => void (this.squall = squallAt(ev, t));
    const end = ev.lead + (ev.seconds ?? 10);
    for (let s = 0.1, n = 0; s < end - 3; s += 5.6, n++) a.cues.push([s, () => this.host!.play('gust', null, { gain: 0.9, rate: 0.92 + 0.07 * (n % 3), prio: true, send: 0 })]);
  }
}
