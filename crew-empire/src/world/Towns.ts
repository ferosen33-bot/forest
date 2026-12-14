// Das Land rund um Solara Bay: Gelände mit Hügeln am Horizont, Landstraßen, die Kleinstadt Palmvale
// (Einfamilienhäuser mit Ziegeldach, Rasen, Bäume) und die Wüstenstadt Sierra Rosa (Lehmbauten,
// Köcherbäume, Felsen). Dazu Tankstellen, Läden (überfallbar), Wohnungen, Parkplätze, Bushaltestellen.
// Natur-Modelle (Poly Haven, CC0) kommen aus nature.glb und werden nachgeladen.
import * as THREE from 'three';
import { COVER } from './Cover';
import { ATMOS, atmosUniforms } from './Atmosphere';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Random } from '../core/Random';
import { antiTile, photoPbr, photoPbrRepeat } from './Assets';
import type { CollisionWorld } from './Collision';
import { GeometryBucket } from './GeometryBucket';
import { canvasTexture, instanced, mergeTinted, placeYaw } from './MeshKit';
import { pricePerLiter, type FuelGrade } from '../game/Fuel';
import { Models, toFloat } from './Models';
import { lineX, lineZ, NX, NZ, PITCH, SOLARA_I0, SOLARA_K0, type RoadMask, type TownDef, TOWNS, townAt, WORLD } from './WorldMap';

const ROAD = 14;
const HALF = ROAD / 2;
/** Richtungen wie RoadGraph.DIRS: Osten, Süden, Westen, Norden */
const STEP4: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const SIDEWALK = 3.5;
const CURB = 0.18;

export interface TownHost {
  group: THREE.Group;
  collision: CollisionWorld;
  lite: boolean;
  /** gemalte Putzfassade (Fenster, nachts Licht) – Wände mit Vertex-Farbe */
  facade: { bucket: GeometryBucket; tileW: number; tileH: number };
  store: { bucket: GeometryBucket; tileW: number; tileH: number };
  roof: GeometryBucket;
  trim: GeometryBucket;
  sidewalk: GeometryBucket;
  addLamp(x: number, z: number, yaw: number): void;
  place(kind: 'bench' | 'hydrant' | 'trashcan' | 'utilityBox', x: number, z: number, yaw: number, r: number, hx?: number, hz?: number): void;
  palm(x: number, y: number, z: number, s: number): void;
  sign(text: string, color: string): THREE.Material;
  entrance(x: number, y: number, z: number, rot: number, w: number, h: number): void;
  busStop(cx: number, cz: number, ox: number, oz: number, dx: number, dz: number): void;
  robSpot(id: string, name: string, x: number, z: number, nx: number, nz: number, loot: [number, number], bank?: boolean): void;
  /** Anlaufstelle (Sheriff, Arzt, Arbeitsamt, Waffenladen, Werkstatt): Punkt vor der Tür, Blickrichtung nach draußen */
  service(kind: ServiceKind, name: string, x: number, z: number, heading: number): void;
  /** Haltepunkt neben einer Zapfsäule */
  pump(x: number, z: number, station: string): void;
  property(id: string, name: string, price: number, tier: number, x: number, z: number, heading: number): void;
  parking(x: number, z: number, heading: number): void;
  dumpster(x: number, z: number): void;
}

export type ServiceKind = 'police' | 'hospital' | 'jobcenter' | 'gun' | 'tuning';

/** Namen der Anlaufstellen je Kleinstadt: [Name, Schild, Farbe] */
const CIVIC: Record<string, Record<'police' | 'hospital' | 'tuning' | 'gun' | 'jobcenter' | 'bank', [string, string, string]>> = {
  palmvale: {
    police: ['Sheriff Palmvale', 'SHERIFF', '#4aa3ff'],
    hospital: ['Landarzt Palmvale', 'PRAXIS · NOTDIENST', '#ff5a5a'],
    tuning: ['Palmvale Garage', 'GARAGE · TUNING', '#ff3d8b'],
    gun: ['Palmvale Jagd & Sport', 'JAGD · WAFFEN', '#ff4b3a'],
    jobcenter: ['Arbeitsamt Palmvale', 'ARBEITSAMT', '#3dffa8'],
    bank: ['Palmvale Credit Union', 'CREDIT UNION', '#3dffb0'],
  },
  sierra: {
    police: ['Sheriff Sierra Rosa', 'SHERIFF', '#4aa3ff'],
    hospital: ['Clínica Sierra Rosa', 'CLÍNICA · NOTDIENST', '#ff5a5a'],
    tuning: ['Taller Rosa', 'TALLER · TUNING', '#ff3d8b'],
    gun: ['Armería del Desierto', 'ARMERÍA', '#ff4b3a'],
    jobcenter: ['Arbeitsamt Sierra Rosa', 'ARBEITSAMT', '#3dffa8'],
    bank: ['Desert Savings', 'DESERT SAVINGS', '#3dffb0'],
  },
};

/** Natur-Instanz */
interface Plant { kind: NatureKind; x: number; z: number; y: number; s: number; yaw: number }
interface NatureTile {
  x: number;
  z: number;
  meshes: THREE.Object3D[];
  far: number;
  lods: { mesh: THREE.Mesh; full: THREE.BufferGeometry; half: THREE.BufferGeometry }[];
  /** Ersatzbild-Fläche für große Entfernung */
  imp?: THREE.Object3D;
}

type NatureKind = 'tree' | 'quiver' | 'shrub' | 'shrub2' | 'rooibos' | 'boulder' | 'rock' | 'log';

const HOUSE_COLORS = ['#f4efe6', '#cfe3ee', '#f2d9c4', '#dfe8cf', '#f6e6b4', '#e7d6ef', '#fbfaf6', '#d6e6e0', '#f3d4d4'];
const ADOBE_COLORS = ['#d9a77c', '#c98b62', '#e3bf93', '#cf9d74', '#e8cfa9', '#b97a55', '#dcb48c'];

/** Geschäfte je Stadt: Block (a, b) innerhalb der Stadt, Art */
interface Lot { a: number; b: number; kind: 'gas' | 'shops' | 'motel' | 'civic' }
const COMMERCE: Record<string, Lot[]> = {
  palmvale: [{ a: 2, b: 2, kind: 'gas' }, { a: 2, b: 1, kind: 'shops' }, { a: 1, b: 1, kind: 'civic' }],
  sierra: [{ a: 3, b: 0, kind: 'gas' }, { a: 2, b: 0, kind: 'shops' }, { a: 1, b: 1, kind: 'motel' }, { a: 2, b: 1, kind: 'civic' }],
};

const SHOP_NAMES: Record<string, { gas: [string, string]; shops: [string, string, string, string][] }> = {
  palmvale: {
    gas: ['Palmvale Tankstelle', 'TANKSTELLE'],
    shops: [['Palmvale Markt', 'MARKT', '#7dff6a', 'r_pv_markt'], ["Rosie's Diner", 'DINER', '#ff3fb4', 'r_pv_diner']],
  },
  sierra: {
    gas: ['Sierra Tankstelle', 'GAS'],
    shops: [['Cantina El Sol', 'CANTINA', '#ffcf3f', 'r_sr_cantina'], ['Trading Post', 'TRADING POST', '#ff8a2a', 'r_sr_post']],
  },
};

export class Towns {
  readonly plants: Plant[] = [];
  /** Haustüren der Kleinstädte (Wohnhäuser, Lehmhäuser, Motelzimmer): Lage an der Fassade, Außen-Normale */
  readonly doors: { x: number; z: number; nx: number; nz: number; kind: 'house' | 'adobe' | 'motel'; town: string; style: 'suburb' | 'desert'; w?: number; d?: number; floors?: number }[] = [];
  private curTown: TownDef | null = null;
  /** Natur-Kacheln: weit entfernte werden ausgeblendet (liegen ohnehin im Dunst) */
  private natureTiles: NatureTile[] = [];
  /** Baumarten für Ersatzbilder: Teile und je Kachel die Platzierungen */
  private impostorSrc = new Map<NatureKind, { parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[]; tiles: { tile: NatureTile; mats: THREE.Matrix4[] }[] }>();
  private impostorsReady = false;

  /** Ersatzbilder für ferne Bäume: jede Baumart einmal von der Seite rendern (Grundfarbe, ohne Licht)
   *  und weit weg als zwei gekreuzte Bildflächen zeigen. Das spart viele Dreiecke. */
  buildImpostors(renderer: THREE.WebGLRenderer): void {
    if (this.impostorsReady || !this.impostorSrc.size) return;
    const SIZE = 256;
    for (const [kind, src] of this.impostorSrc) {
      const scene = new THREE.Scene();
      const box = new THREE.Box3();
      for (const p of src.parts) {
        const m = p.mat as THREE.MeshStandardMaterial;
        const basic = new THREE.MeshBasicMaterial({ map: m.map ?? null, color: m.color.clone(), alphaTest: m.alphaTest > 0 ? 0.35 : 0, vertexColors: !!m.vertexColors && !!p.geo.attributes.color, side: THREE.DoubleSide });
        // Laub: Licht und Durchscheinen grob mit einrechnen, Stamm etwas dunkler
        if (m.alphaTest > 0) basic.color.multiplyScalar(1.15); else basic.color.multiplyScalar(0.75);
        scene.add(new THREE.Mesh(p.geo, basic));
        p.geo.computeBoundingBox();
        box.union(p.geo.boundingBox!);
      }
      const size = box.getSize(new THREE.Vector3());
      const w = Math.max(size.x, size.z), h = size.y;
      const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
      const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.1, w * 4);
      cam.position.set(cx, box.min.y + h / 2, cz + w * 2);
      cam.lookAt(cx, box.min.y + h / 2, cz);
      const rt = new THREE.WebGLRenderTarget(SIZE, Math.round(SIZE * Math.min(2, h / w)), { samples: 0 });
      rt.texture.colorSpace = THREE.SRGBColorSpace;
      const prevTarget = renderer.getRenderTarget();
      const prevClear = renderer.getClearColor(new THREE.Color());
      const prevAlpha = renderer.getClearAlpha();
      renderer.setRenderTarget(rt);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, cam);
      renderer.setRenderTarget(prevTarget);
      renderer.setClearColor(prevClear, prevAlpha);
      rt.texture.generateMipmaps = true;
      rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
      for (const o of scene.children) ((o as THREE.Mesh).material as THREE.Material).dispose();
      // zwei gekreuzte Flächen, Normale schräg nach oben (weich beleuchtet wie eine Krone)
      const a = new THREE.PlaneGeometry(w, h).translate(cx, box.min.y + h / 2, 0);
      const b = a.clone().rotateY(Math.PI / 2);
      const geo = mergeGeometries([a, b])!;
      const nrm = geo.attributes.normal as THREE.BufferAttribute;
      for (let i = 0; i < nrm.count; i++) {
        const n = new THREE.Vector3(nrm.getX(i), 0.9, nrm.getZ(i)).normalize();
        nrm.setXYZ(i, n.x, n.y, n.z);
      }
      const mat = new THREE.MeshLambertMaterial({ map: rt.texture, alphaTest: 0.4, side: THREE.DoubleSide });
      keepCardNormals(mat);
      for (const { tile, mats } of src.tiles) {
        const im = instanced(this.h.group, geo, mat, mats, false, false, 'nature-far-' + kind);
        im.visible = false;
        tile.imp = im;
      }
    }
    this.impostorsReady = true;
  }

  /** Preistafeln der Tankstellen (Name → Leinwand + Material) */
  private boards = new Map<string, { tex: THREE.CanvasTexture; mat: THREE.MeshBasicMaterial }>();
  private boardHour = -1;

  private priceBoard(station: string): THREE.MeshBasicMaterial {
    let b = this.boards.get(station);
    if (!b) {
      const tex = canvasTexture(256, 256, () => { /* gemalt in drawBoards */ });
      const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
      b = { tex, mat };
      this.boards.set(station, b);
      this.drawBoard(station, 12);
    }
    return b.mat;
  }

  private drawBoard(station: string, hour: number): void {
    const b = this.boards.get(station);
    if (!b) return;
    const c = (b.tex.image as HTMLCanvasElement).getContext('2d')!;
    c.fillStyle = '#0d0f12';
    c.fillRect(0, 0, 256, 256);
    const rows: [string, FuelGrade][] = [['SUPER E10', 'super'], ['SUPER PLUS', 'plus'], ['DIESEL', 'diesel']];
    rows.forEach(([label, g], i) => {
      const y = 18 + i * 80;
      c.fillStyle = '#f2f2f2';
      c.font = 'bold 22px system-ui, sans-serif';
      c.textAlign = 'left';
      c.textBaseline = 'top';
      c.fillText(label, 14, y);
      const p = pricePerLiter(g, station, hour).toFixed(2).replace('.', ',');
      c.fillStyle = g === 'diesel' ? '#ffcf3f' : '#ff4d3a';
      c.font = 'bold 44px ui-monospace, monospace';
      c.textAlign = 'right';
      c.fillText(p, 242, y + 24);
    });
    b.tex.needsUpdate = true;
  }

  /** Preise an allen Tafeln auf die aktuelle Spielstunde setzen */
  updatePrices(hour: number): void {
    const h = Math.floor(hour);
    if (h === this.boardHour) return;
    this.boardHour = h;
    for (const st of this.boards.keys()) this.drawBoard(st, h);
  }

  /** Laub-Materialien: tagsüber scheint die Sonne durch die Blätter (Emissive mit dem Blattbild) */
  private leafMats = new Set<THREE.MeshStandardMaterial>();
  private cullTimer = 0;
  /** Häuserblöcke der Kleinstädte (für Taxi-Fahrgäste usw.) */
  readonly blocks: { town: string; x0: number; z0: number; x1: number; z1: number }[] = [];
  /** Asphalt (Städte + Landstraßen), Bankette, Rasen, Wüstenboden */
  private asphalt = new GeometryBucket();
  private gravel = new GeometryBucket();
  private lawn = new GeometryBucket();
  private desertLot = new GeometryBucket();
  private tiles = new GeometryBucket();
  private white: THREE.Matrix4[] = [];
  private yellow: THREE.Matrix4[] = [];
  private posts: THREE.Matrix4[] = [];
  private rng = new Random(8086);
  private natureAdded = false;
  private signs: { x: number; z: number; yaw: number; lines: string[]; color: string }[] = [];

  constructor(private h: TownHost, private mask: RoadMask) {
    this.nodeH = this.nodeHeights();
    this.buildTerrain();
    this.buildHighways();
    this.highwayStation();
    for (const t of TOWNS) if (t.style !== 'city') this.buildTown(t);
    this.scatterNature();
    this.finalize();
  }

  // ------------------------------------------------------------------ Höhe

  /** Bodenhöhe außerhalb von Solara Bay: Gehwege/Grundstücke der Städte erhöht, dazwischen Hügel */
  groundHeight(x: number, z: number): number {
    const fi = (x - lineX(0)) / PITCH, fk = (z - lineZ(0)) / PITCH;
    const a = Math.floor(fi), b = Math.floor(fk);
    const ox = (fi - a) * PITCH, oz = (fk - b) * PITCH;
    const onRoadLine = ox < HALF || ox > PITCH - HALF || oz < HALF || oz > PITCH - HALF;
    const t = townAt(a, b);
    if (t && t.style !== 'city' && a < t.i1 && b < t.k1) return onRoadLine ? 0 : CURB;
    return this.terrainHeight(x, z);
  }

  /** Höhe des Gelände-Meshes an (x, z) – exakt wie dessen Dreiecke interpoliert */
  terrainHeight(x: number, z: number): number {
    const T = this.terr;
    if (!T) return 0;
    const fx = (x - T.x0) / T.step, fz = (z - T.z0) / T.step;
    const ix = Math.floor(fx), iz = Math.floor(fz);
    if (ix < 0 || iz < 0 || ix >= T.n || iz >= T.n) return 0;
    const u = fx - ix, v = fz - iz, g = T.n + 1, H = T.h;
    const ha = H[iz * g + ix], hb = H[(iz + 1) * g + ix], hc = H[(iz + 1) * g + ix + 1], hd = H[iz * g + ix + 1];
    // gleiche Diagonale wie PlaneGeometry (b–d)
    return u + v <= 1 ? ha + (hd - ha) * u + (hb - ha) * v : hc + (hb - hc) * (1 - u) + (hd - hc) * (1 - v);
  }

  private terr: { x0: number; z0: number; step: number; n: number; h: Float32Array } | null = null;
  /** Höhe jedes Rasterknotens: Landstraßen laufen darüber, Städte und Solara Bay liegen auf 0 */
  private nodeH: Float32Array;

  /** Grundhöhe der Landschaft (bilinear zwischen den Rasterknoten) – auf ihr liegen die Landstraßen */
  baseHeight(x: number, z: number): number {
    const fi = THREE.MathUtils.clamp((x - lineX(0)) / PITCH, 0, NX - 1.0001);
    const fk = THREE.MathUtils.clamp((z - lineZ(0)) / PITCH, 0, NZ - 1.0001);
    const i = Math.floor(fi), k = Math.floor(fk), u = fi - i, v = fk - k, H = this.nodeH;
    const a = H[i * NZ + k], b = H[(i + 1) * NZ + k], c = H[i * NZ + k + 1], d = H[(i + 1) * NZ + k + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  }

  /**
   * Knotenhöhen: sanftes Rauschen bis ~15 m; flach bleiben Solara Bay mit Küste, ein Ring um jede
   * Kleinstadt und Kreuzungen auf dem Land. Danach höchstens 4,5 m Unterschied je 58 m (≈ 8 % Steigung).
   */
  private nodeHeights(): Float32Array {
    const H = new Float32Array(NX * NZ);
    const flat = (i: number, k: number) => {
      if (lineX(i) > lineX(SOLARA_I0) - 200) return true;
      for (const t of TOWNS) if (i >= t.i0 - 1 && i <= t.i1 + 1 && k >= t.k0 - 1 && k <= t.k1 + 1) return true;
      let deg = 0;
      for (let d = 0; d < 4; d++) if (this.mask.has(i, k, d as 0 | 1 | 2 | 3)) deg++;
      return deg >= 3;
    };
    for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) {
      if (flat(i, k)) continue;
      const x = lineX(i), z = lineZ(k);
      const n = 0.5 + 0.3 * Math.sin(x * 0.0047 + 0.9) * Math.cos(z * 0.0051 - 0.3) + 0.22 * Math.sin(x * 0.011 - z * 0.008 + 1.7);
      H[i * NZ + k] = Math.max(0, n - 0.2) * 19;
    }
    // Steigung begrenzen: so lange absenken, bis kein Nachbar mehr als 4,5 m tiefer liegt
    for (let pass = 0; pass < 40; pass++) {
      let changed = false;
      for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) {
        let m = H[i * NZ + k];
        if (i > 0) m = Math.min(m, H[(i - 1) * NZ + k] + 4.5);
        if (i < NX - 1) m = Math.min(m, H[(i + 1) * NZ + k] + 4.5);
        if (k > 0) m = Math.min(m, H[i * NZ + k - 1] + 4.5);
        if (k < NZ - 1) m = Math.min(m, H[i * NZ + k + 1] + 4.5);
        if (m < H[i * NZ + k]) { H[i * NZ + k] = m; changed = true; }
      }
      if (!changed) break;
    }
    return H;
  }

  /** Hügel innerhalb der Karte: nur abseits von Straßen und Städten (dort bleibt es flach) */
  private hillMask(x: number, z: number, segs: [number, number, number, number][]): number {
    if (x > lineX(SOLARA_I0) - 200) return 0; // Solara Bay und Küste
    let dr = Infinity;
    for (const [ax, az, bx, bz] of segs) {
      const px = Math.min(Math.max(x, Math.min(ax, bx)), Math.max(ax, bx));
      const pz = Math.min(Math.max(z, Math.min(az, bz)), Math.max(az, bz));
      const d = Math.hypot(x - px, z - pz);
      if (d < dr) dr = d;
    }
    let dt = Infinity;
    for (const t of TOWNS) {
      const ddx = Math.max(lineX(t.i0) - HALF - x, 0, x - lineX(t.i1) - HALF);
      const ddz = Math.max(lineZ(t.k0) - HALF - z, 0, z - lineZ(t.k1) - HALF);
      dt = Math.min(dt, Math.hypot(ddx, ddz));
    }
    return THREE.MathUtils.smoothstep(dr, 48, 130) * THREE.MathUtils.smoothstep(dt, 50, 150);
  }

  // ------------------------------------------------------------------ Gelände

  private buildTerrain(): void {
    const cx = (WORLD.minX + WORLD.maxX) / 2, cz = (WORLD.minZ + WORLD.maxZ) / 2;
    const size = 4600;
    // feines Raster (≈ 24 m), damit die Hügel zwischen den Städten rund wirken; auf schwachen Geräten gröber
    const seg = this.h.lite ? 128 : 192;
    const g = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2).translate(cx, 0, cz);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const segs: [number, number, number, number][] = this.mask.segments().map(([i, k, d]) =>
      [lineX(i), lineZ(k), lineX(i + (d === 0 ? 1 : 0)), lineZ(k + (d === 1 ? 1 : 0))]);
    const heights = new Float32Array(pos.count);
    const noise = (x: number, z: number) => {
      // einfaches Wertrauschen aus Sinus-Summen (deterministisch)
      return 0.5 + 0.22 * Math.sin(x * 0.0061 + 1.3) * Math.cos(z * 0.0053 - 0.4) + 0.16 * Math.sin(x * 0.017 - z * 0.011 + 2.1)
        + 0.12 * Math.sin((x + z) * 0.031 + 0.7);
    };
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const base = this.baseHeight(x, z);
      let y = base - 0.04;
      if (x > 150) y = -Math.min(8, (x - 150) * 0.06);
      else {
        const dx = Math.max(0, WORLD.minX + 60 - x), dzN = Math.max(0, WORLD.minZ + 60 - z), dzS = Math.max(0, z - (WORLD.maxZ - 60));
        const d = Math.hypot(dx, Math.max(dzN, dzS));
        if (d > 0) y = base + THREE.MathUtils.smoothstep(d, 0, 320) * (30 + 120 * noise(x, z)) * (x > 60 ? THREE.MathUtils.clamp((150 - x) / 90, 0, 1) : 1);
        else {
          // sanfte Hügel im Inneren (bis ~16 m), Straßen und Orte bleiben eben
          const m = this.hillMask(x, z, segs);
          if (m > 0) {
            const n = 0.5 + 0.3 * Math.sin(x * 0.0123 + 0.7) * Math.sin(z * 0.0107 - 1.1) + 0.2 * Math.sin(x * 0.0071 - z * 0.0093 + 2.4);
            y += m * 16 * THREE.MathUtils.smoothstep(n, 0.42, 0.95);
          }
        }
      }
      // Fahr-/Laufhöhe: 4 cm über dem Gelände-Mesh (dort liegt der Asphalt)
      heights[i] = Math.max(0, y + 0.04);
      pos.setY(i, y);
    }
    this.terr = { x0: cx - size / 2, z0: cz - size / 2, step: size / seg, n: seg, h: heights };
    g.computeVertexNormals();
    const grass = photoPbr('grass');
    const dirt = photoPbr('dirt');
    const mat = new THREE.MeshStandardMaterial({ map: grass.map, roughness: 1, metalness: 0, color: new THREE.Color(1, 1, 1),
      polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 });
    mat.onBeforeCompile = (shader) => {
      atmosUniforms(shader);
      shader.uniforms.dirtMap = { value: dirt.map };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTWP;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvTWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vTWP;
          uniform sampler2D dirtMap;
          float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float tNoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
            return mix(mix(tHash(i), tHash(i + vec2(1, 0)), u.x), mix(tHash(i + vec2(0, 1)), tHash(i + vec2(1, 1)), u.x), u.y); }`)
        .replace('#include <map_fragment>', /* glsl */ `
          vec2 wp = vTWP.xz;
          float tn = tNoise(wp * 0.004) * 0.6 + tNoise(wp * 0.019) * 0.4;
          // Süden (z > 0) wird zur Wüste, mit unregelmäßiger Grenze
          float desert = smoothstep(-60.0, 240.0, vTWP.z + (tn - 0.5) * 300.0);
          vec4 g1 = texture2D(map, wp / 5.0);
          vec4 g2 = texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * wp / 7.3 + 0.37);
          vec4 gc = mix(g1, g2, smoothstep(0.3, 0.7, tNoise(wp * 0.05)));
          gc.rgb *= vec3(0.9, 1.12, 0.62); // Gras (Foto ist sehr trocken → etwas grüner)
          vec4 d1 = texture2D(dirtMap, wp / 4.5);
          vec4 d2 = texture2D(dirtMap, mat2(0.8, -0.6, 0.6, 0.8) * wp / 6.1);
          vec4 dc = mix(d1, d2, smoothstep(0.3, 0.7, tNoise(wp * 0.05 + 7.0)));
          dc.rgb *= vec3(1.08, 0.95, 0.82);
          vec4 tcol = mix(gc, dc, desert);
          tcol.rgb *= 0.82 + 0.36 * tn;
          // Hänge am Horizont: felsiger, heller
          tcol.rgb = mix(tcol.rgb, vec3(0.55, 0.5, 0.44) * (0.8 + 0.4 * tn), smoothstep(8.0, 70.0, vTWP.y) * 0.5);
          diffuseColor *= tcol;
        `);
    };
    mat.customProgramCacheKey = () => 'terrain-1';
    const mesh = new THREE.Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    this.h.group.add(mesh);
  }

  // ------------------------------------------------------------------ Landstraßen

  private buildHighways(): void {
    const segs = this.mask.segments();
    for (const [i, k, d] of segs) {
      const ni = i + (d === 0 ? 1 : 0), nk = k + (d === 1 ? 1 : 0);
      const ta = townAt(i, k), tb = townAt(ni, nk);
      if (ta && ta === tb) continue; // Stadtstraße
      const ax = lineX(i), az = lineZ(k);
      // Enden: in Städten bis zur Stadtkante, auf dem Land bis über die Kreuzung
      const startT = ta ? HALF : -HALF, endT = tb ? HALF : -HALF;
      const len = PITCH;
      const along = d === 0 ? [1, 0] : [0, 1];
      const s0 = startT, s1 = len - endT;
      const x0 = ax + along[0] * s0, z0 = az + along[1] * s0, x1 = ax + along[0] * s1, z1 = az + along[1] * s1;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const w = d === 0 ? x1 - x0 : ROAD, dd = d === 0 ? ROAD : z1 - z0;
      const gy = (x: number, z: number) => this.terrainHeight(x, z);
      this.asphalt.drape(cx - w / 2, cz - dd / 2, cx + w / 2, cz + dd / 2, 3.4, gy, 4);
      // Bankett (Schotter) links und rechts – nicht an der Küste (dort ist Strand)
      const coast = ax > 140;
      const sw = 2.2;
      if (!coast) {
        if (d === 0) {
          this.gravel.drape(cx - w / 2, cz - HALF - sw, cx + w / 2, cz - HALF, 3, gy, 4, -0.005);
          this.gravel.drape(cx - w / 2, cz + HALF, cx + w / 2, cz + HALF + sw, 3, gy, 4, -0.005);
        } else {
          this.gravel.drape(cx - HALF - sw, cz - dd / 2, cx - HALF, cz + dd / 2, 3, gy, 4, -0.005);
          this.gravel.drape(cx + HALF, cz - dd / 2, cx + HALF + sw, cz + dd / 2, 3, gy, 4, -0.005);
        }
      }
      // Markierungen: gelbe Mittellinie (gestrichelt), weiße Randlinien
      const mFrom = ta ? 2 : 9, mTo = tb ? len - 2 : len - 9;
      for (let t = mFrom; t + 3 <= mTo; t += 9) {
        const mx = ax + along[0] * (t + 1.5), mz = az + along[1] * (t + 1.5);
        this.yellow.push(this.mark(mx, mz, d === 0 ? 3 : 0.16, d === 0 ? 0.16 : 3));
      }
      for (const side of [-1, 1]) {
        const ox = along[1] * side * (HALF - 0.45), oz = along[0] * side * (HALF - 0.45);
        const mx = ax + along[0] * (mFrom + mTo) / 2 + ox, mz = az + along[1] * (mFrom + mTo) / 2 + oz;
        // in Stücken von ≈ 4 m, damit die Linie der Steigung folgt
        const pieces = Math.max(1, Math.round((mTo - mFrom) / 4)), pl = (mTo - mFrom) / pieces;
        for (let q = 0; q < pieces; q++) {
          const t = mFrom + (q + 0.5) * pl;
          const qx = ax + along[0] * t + ox, qz = az + along[1] * t + oz;
          this.white.push(this.mark(qx, qz, d === 0 ? pl + 0.02 : 0.14, d === 0 ? 0.14 : pl + 0.02));
        }
        void mx; void mz;
        // Leitpfosten alle 29 m
        if (!coast) for (const t of [mFrom + 4, (mFrom + mTo) / 2 + 4]) {
          if (t > mTo) continue;
          const px = ax + along[0] * t + along[1] * side * (HALF + 1.4), pz = az + along[1] * t + along[0] * side * (HALF + 1.4);
          this.posts.push(placeYaw(px, this.terrainHeight(px, pz), pz, Math.atan2(along[0], along[1]) + (side > 0 ? Math.PI : 0)));
        }
      }
    }
    // Wegweiser an Abzweigungen und Ortsschilder an den Stadteinfahrten
    const name = (t: TownDef) => t.name;
    for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) {
      const dirs = [0, 1, 2, 3].filter((d) => this.mask.has(i, k, d as 0 | 1 | 2 | 3));
      const t = townAt(i, k);
      if (t) {
        // Einfahrt: Kante von außen
        for (const d of dirs) {
          const ni = i + [1, 0, -1, 0][d], nk = k + [0, 1, 0, -1][d];
          if (townAt(ni, nk) === t) continue;
          // Schild rechts der Fahrbahn, für Ankommende lesbar (Blick nach außen)
          const ox = [1, 0, -1, 0][d], oz = [0, 1, 0, -1][d];
          const rx = -oz, rz = ox; // rechts für jemanden, der hereinfährt (Richtung -o)
          const px = lineX(i) + ox * 22 + rx * (HALF + 2.5), pz = lineZ(k) + oz * 22 + rz * (HALF + 2.5);
          this.signs.push({ x: px, z: pz, yaw: Math.atan2(ox, oz), lines: [name(t)], color: '#f4f1e6' });
        }
      } else if (dirs.length >= 3) {
        for (const d of dirs) {
          // Ziel in dieser Richtung: nächste Stadt entlang der Straße
          const dest = this.destination(i, k, d as 0 | 1 | 2 | 3);
          if (!dest) continue;
          const ox = [1, 0, -1, 0][d], oz = [0, 1, 0, -1][d];
          const px = lineX(i) - ox * 16 + oz * (HALF + 2.8), pz = lineZ(k) - oz * 16 - ox * (HALF + 2.8);
          // nur wenn dort keine Straße ist
          this.signs.push({ x: px, z: pz, yaw: Math.atan2(-ox, -oz), lines: [`${['→', '↓', '←', '↑'][d]} ${dest.t.name}`, `${(dest.m / 1000).toFixed(1).replace('.', ',')} km`], color: '#1f6b45' });
        }
      }
    }
  }

  /** Erste Stadt, die man von (i,k) in Richtung d erreicht (Straße folgen, Ecken mitnehmen) */
  private destination(i: number, k: number, d: 0 | 1 | 2 | 3): { t: TownDef; m: number } | null {
    let m = 0;
    for (let steps = 0; steps < 60; steps++) {
      if (!this.mask.has(i, k, d)) {
        const turn = ([((d + 1) % 4), ((d + 3) % 4)] as (0 | 1 | 2 | 3)[]).filter((q) => this.mask.has(i, k, q));
        if (turn.length !== 1) return null;
        d = turn[0];
      }
      i += [1, 0, -1, 0][d]; k += [0, 1, 0, -1][d];
      m += PITCH;
      const t = townAt(i, k);
      if (t) return { t, m: m + 300 };
    }
    return null;
  }

  /** Fahrbahnmarkierung, die der Neigung der Straße folgt */
  private mark(x: number, z: number, sx: number, sz: number): THREE.Matrix4 {
    const e = 1.5, y = this.terrainHeight(x, z);
    const dx = (this.terrainHeight(x + e, z) - this.terrainHeight(x - e, z)) / (2 * e);
    const dz = (this.terrainHeight(x, z + e) - this.terrainHeight(x, z - e)) / (2 * e);
    const n = new THREE.Vector3(-dx, 1, -dz).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n)
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
    return new THREE.Matrix4().compose(new THREE.Vector3(x, y + 0.012, z), q, new THREE.Vector3(sx, sz, 1));
  }

  // ------------------------------------------------------------------ Städte

  private buildTown(t: TownDef): void {
    this.curTown = t;
    const x0 = lineX(t.i0) - HALF, x1 = lineX(t.i1) + HALF, z0 = lineZ(t.k0) - HALF, z1 = lineZ(t.k1) + HALF;
    this.asphalt.top((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0, 3.4);
    const desert = t.style === 'desert';
    const commerce = COMMERCE[t.id] ?? [];
    let shopIdx = 0;
    for (let a = 0; a < t.i1 - t.i0; a++) {
      for (let b = 0; b < t.k1 - t.k0; b++) {
        const bx0 = lineX(t.i0 + a) + HALF, bx1 = lineX(t.i0 + a + 1) - HALF;
        const bz0 = lineZ(t.k0 + b) + HALF, bz1 = lineZ(t.k0 + b + 1) - HALF;
        this.blockBase(bx0, bz0, bx1, bz1, desert);
        this.blocks.push({ town: t.id, x0: bx0, z0: bz0, x1: bx1, z1: bz1 });
        const lot = commerce.find((c) => c.a === a && c.b === b);
        this.streetFurniture(bx0, bz0, bx1, bz1, desert, a, b, t, lot?.kind === 'civic');
        if (lot?.kind === 'gas') this.gasStation(t, bx0, bz0, bx1, bz1, desert);
        else if (lot?.kind === 'shops') { this.shopRow(t, bx0, bz0, bx1, bz1, desert, shopIdx); shopIdx += 2; }
        else if (lot?.kind === 'motel') this.motel(t, bx0, bx1, bz1);
        else if (lot?.kind === 'civic') this.civic(t, bx0, bz0, bx1, bz1, desert);
        else for (const [qa, qb] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
          const lx0 = bx0 + SIDEWALK + qa * (bx1 - bx0 - 2 * SIDEWALK) / 2, lz0 = bz0 + SIDEWALK + qb * (bz1 - bz0 - 2 * SIDEWALK) / 2;
          const lx1 = lx0 + (bx1 - bx0 - 2 * SIDEWALK) / 2, lz1 = lz0 + (bz1 - bz0 - 2 * SIDEWALK) / 2;
          const first = a === 0 && b === 0 && qa === 0 && qb === 0;
          if (desert) this.adobe(lx0, lz0, lx1, lz1, qb === 0 ? -1 : 1, first ? t : null);
          else this.house(lx0, lz0, lx1, lz1, qb === 0 ? -1 : 1, first ? t : null);
        }
      }
    }
  }

  /** Gehweg rundherum (Bordstein) und Grundstück (Rasen oder Wüstenboden) */
  private blockBase(x0: number, z0: number, x1: number, z1: number, desert: boolean): void {
    const sw = this.h.sidewalk;
    const w = x1 - x0, d = z1 - z0;
    sw.box((x0 + x1) / 2, 0, z0 + SIDEWALK / 2, w, CURB, SIDEWALK, 4);
    sw.box((x0 + x1) / 2, 0, z1 - SIDEWALK / 2, w, CURB, SIDEWALK, 4);
    sw.box(x0 + SIDEWALK / 2, 0, (z0 + z1) / 2, SIDEWALK, CURB, d - 2 * SIDEWALK, 4);
    sw.box(x1 - SIDEWALK / 2, 0, (z0 + z1) / 2, SIDEWALK, CURB, d - 2 * SIDEWALK, 4);
    (desert ? this.desertLot : this.lawn).top((x0 + x1) / 2, (z0 + z1) / 2, w - 2 * SIDEWALK, d - 2 * SIDEWALK, CURB, 3);
  }

  /** Laternen, Hydranten, Bänke, Parkplätze am Straßenrand */
  private streetFurniture(x0: number, z0: number, x1: number, z1: number, desert: boolean, a: number, b: number, t: TownDef, civic = false): void {
    const edges = [
      { ax: x0, az: z0, bx: x1, bz: z0, ox: 0, oz: -1 },
      { ax: x1, az: z1, bx: x0, bz: z1, ox: 0, oz: 1 },
      { ax: x0, az: z1, bx: x0, bz: z0, ox: -1, oz: 0 },
      { ax: x1, az: z0, bx: x1, bz: z1, ox: 1, oz: 0 },
    ];
    for (const [ei, e] of edges.entries()) {
      const len = Math.hypot(e.bx - e.ax, e.bz - e.az);
      const dx = (e.bx - e.ax) / len, dz = (e.bz - e.az) / len;
      const at = (u: number, inset: number) => [e.ax + dx * u - e.ox * inset, e.az + dz * u - e.oz * inset] as const;
      // Laterne in der Mitte jeder Seite
      if ((ei + a + b) % 2 === 0) {
        const [lx, lz] = at(len * 0.5, 0.8);
        this.h.addLamp(lx, lz, Math.atan2(e.ox, e.oz));
      }
      // Palmen (Wüstenstadt) oder Straßenbäume (Kleinstadt) auf dem Gehweg
      // am Dienst-Block nur an den Ecken (Einfahrt der Werkstatt und Türen frei)
      for (const u of civic ? [0.06, 0.94] : [0.2, 0.8]) {
        const [px, pz] = at(len * u, 1.6);
        if (desert) this.h.palm(px, CURB, pz, this.rng.range(0.85, 1.15));
        else if (this.rng.chance(0.6)) this.plants.push({ kind: 'tree', x: px, z: pz, y: CURB, s: this.rng.range(0.2, 0.26), yaw: this.rng.range(0, 6.28) });
      }
      if (ei === 0 && (a + b) % 2 === 1) {
        const [hx, hz] = at(len * 0.35, 0.7);
        this.h.place('hydrant', hx, hz, Math.atan2(e.ox, e.oz), 0.25);
      }
      // Parkplatz am Fahrbahnrand (Bordstein rechts vom Auto)
      if (this.rng.chance(0.4) && !(civic && ei === 0)) {
        const [px, pz] = at(len * this.rng.range(0.3, 0.7), -1.4);
        this.h.parking(px, pz, Math.atan2(-e.oz, e.ox));
      }
      // Bushaltestelle an der Hauptstraße
      if (a === 0 && b === 0 && ei === 0) {
        const [cx, cz] = at(len * 0.5 + 8, 2.68);
        this.h.busStop(cx, cz, e.ox, e.oz, dx, dz);
      }
    }
    void t;
  }

  // ------------------------------------------------------------------ Häuser

  /** Einfamilienhaus mit Satteldach, Vorgarten, Einfahrt und Baum im Garten. side: -1 = Straße im Norden, 1 = im Süden */
  private house(x0: number, z0: number, x1: number, z1: number, side: number, sale: TownDef | null): void {
    const r = this.rng;
    const f = this.h.facade, trim = this.h.trim;
    const w = r.range(9, 11.5), dpt = r.range(7.5, 9);
    const floors = r.chance(0.45) ? 2 : 1;
    const hgt = floors * 3.25;
    const setback = r.range(5.5, 7);
    const left = r.chance(0.5);
    const garageW = 3.6;
    // Haus etwas zur Seite, damit daneben Platz für Garage + Einfahrt bleibt
    const hx0 = left ? x0 + 1.5 : x1 - 1.5 - w - garageW;
    const hx1 = hx0 + w;
    const hz0 = side < 0 ? z0 + setback : z1 - setback - dpt;
    const hz1 = hz0 + dpt;
    const y0 = CURB;
    const color = new THREE.Color(r.pick(HOUSE_COLORS));
    f.bucket.setColor(color);
    f.bucket.wall(hx0, hz1, hx1, hz1, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(hx1, hz1, hx1, hz0, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(hx1, hz0, hx0, hz0, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(hx0, hz0, hx0, hz1, y0, y0 + hgt, f.tileW, f.tileH);
    this.h.collision.add({ minX: hx0, minZ: hz0, maxX: hx1, maxZ: hz1 });
    // Satteldach (First parallel zur Straße)
    this.gable(hx0, hz0, hx1, hz1, y0 + hgt, r.range(2.0, 2.8), color);
    // Garage daneben (Flachdach) mit Tor zur Straße
    const gx0 = left ? hx1 : hx0 - garageW, gx1 = gx0 + garageW;
    const gz0 = side < 0 ? hz0 : hz1 - 6.5, gz1 = gz0 + 6.5;
    trim.setColor(color.clone().multiplyScalar(0.94));
    trim.box((gx0 + gx1) / 2, y0, (gz0 + gz1) / 2, garageW, 3.0, gz1 - gz0, 4);
    trim.setColor(new THREE.Color('#6d6a66'));
    trim.box((gx0 + gx1) / 2, y0 + 3.0, (gz0 + gz1) / 2, garageW + 0.3, 0.18, gz1 - gz0 + 0.3, 4);
    this.h.collision.add({ minX: gx0, minZ: gz0, maxX: gx1, maxZ: gz1 });
    const front = side < 0 ? gz0 : gz1;
    const fo = side; // Außen-Normale der Vorderseite (z)
    trim.setColor(new THREE.Color('#f2f0ec'));
    this.panel(trim, gx0 + 0.3, gx1 - 0.3, front + fo * 0.03, y0, y0 + 2.4, fo);
    // Einfahrt (Beton) von der Garage bis zum Gehweg
    const ez0 = side < 0 ? z0 - SIDEWALK : gz1, ez1 = side < 0 ? gz0 : z1 + SIDEWALK;
    this.h.sidewalk.top((gx0 + gx1) / 2, (ez0 + ez1) / 2, garageW - 0.6, ez1 - ez0, CURB + 0.012, 4);
    // Auto in der Einfahrt (manchmal)
    if (r.chance(0.45)) this.h.parking((gx0 + gx1) / 2, side < 0 ? (z0 + gz0) / 2 : (gz1 + z1) / 2, side < 0 ? Math.PI : 0);
    // Haustür + Weg zur Straße
    const fz = side < 0 ? hz0 : hz1;
    const doorX = hx0 + Math.min(w - 1.5, 3 * Math.round(w / 6));
    trim.setColor(new THREE.Color(r.pick(['#5b3a29', '#1f3b57', '#7a2430', '#2f4a32', '#f4f1ea'])));
    this.panel(trim, doorX - 0.55, doorX + 0.55, fz + fo * 0.04, y0, y0 + 2.2, fo);
    trim.setColor(new THREE.Color('#ffffff'));
    this.panel(trim, doorX - 0.7, doorX + 0.7, fz + fo * 0.03, y0, y0 + 2.4, fo);
    const pz0 = side < 0 ? z0 - 0.01 : hz1, pz1 = side < 0 ? hz0 : z1 + 0.01;
    this.h.sidewalk.top(doorX, (pz0 + pz1) / 2, 1.3, pz1 - pz0, CURB + 0.012, 4);
    // Hecke an den Grundstücksseiten (nicht vorne)
    trim.setColor(new THREE.Color('#3d5a2c'));
    const back = side < 0 ? z1 : z0;
    trim.box((x0 + x1) / 2, y0, back - side * 0.35, x1 - x0, 1.1, 0.7, 2);
    this.h.collision.add({ minX: x0, minZ: Math.min(back, back - side * 0.7), maxX: x1, maxZ: Math.max(back, back - side * 0.7) });
    // Baum hinterm Haus, Büsche vorm Haus
    this.plants.push({ kind: 'tree', x: r.range(x0 + 4, x1 - 4), z: (hz0 + hz1) / 2 + side * -(dpt / 2 + 4), y: CURB, s: r.range(0.3, 0.42), yaw: r.range(0, 6.28) });
    for (let i = 0; i < 3; i++) {
      const sx = r.range(hx0 + 0.5, hx1 - 0.5);
      if (Math.abs(sx - doorX) < 1.3) continue;
      this.plants.push({ kind: r.chance(0.5) ? 'shrub' : 'shrub2', x: sx, z: fz + fo * 1.1, y: CURB, s: r.range(0.55, 0.85), yaw: r.range(0, 6.28) });
    }
    if (!sale && this.curTown) this.doors.push({ x: doorX, z: fz, nx: 0, nz: fo, kind: 'house', town: this.curTown.id, style: 'suburb', w, d: dpt, floors });
    if (sale) this.h.property(`house_${sale.id}`, `Landhaus ${sale.name}`, 32000, 2, doorX, fz + fo * 1.4, Math.atan2(0, fo));
  }

  /** Lehmbau mit Flachdach, Brüstung, Holzbalken (Vigas) und schattiger Veranda */
  private adobe(x0: number, z0: number, x1: number, z1: number, side: number, sale: TownDef | null): void {
    const r = this.rng;
    const f = this.h.facade, trim = this.h.trim;
    const w = r.range(9, 14), dpt = r.range(8, 11);
    const floors = r.chance(0.3) ? 2 : 1;
    const hgt = floors * 3.25 + 0.4;
    const hx0 = r.range(x0 + 1.2, x1 - 1.2 - w), hx1 = hx0 + w;
    const setback = r.range(4.5, 6.5);
    const hz0 = side < 0 ? z0 + setback : z1 - setback - dpt, hz1 = hz0 + dpt;
    const y0 = CURB;
    const color = new THREE.Color(r.pick(ADOBE_COLORS));
    f.bucket.setColor(color);
    f.bucket.wall(hx0, hz1, hx1, hz1, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(hx1, hz1, hx1, hz0, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(hx1, hz0, hx0, hz0, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(hx0, hz0, hx0, hz1, y0, y0 + hgt, f.tileW, f.tileH);
    this.h.roof.top((hx0 + hx1) / 2, (hz0 + hz1) / 2, w, dpt, y0 + hgt, 6);
    this.h.collision.add({ minX: hx0, minZ: hz0, maxX: hx1, maxZ: hz1 });
    // Brüstung (abgerundet wirkend: zwei Stufen)
    trim.setColor(color.clone().multiplyScalar(0.97));
    const ph = 0.55;
    trim.box((hx0 + hx1) / 2, y0 + hgt, hz0 + 0.15, w, ph, 0.3, 2);
    trim.box((hx0 + hx1) / 2, y0 + hgt, hz1 - 0.15, w, ph, 0.3, 2);
    trim.box(hx0 + 0.15, y0 + hgt, (hz0 + hz1) / 2, 0.3, ph, dpt - 0.6, 2);
    trim.box(hx1 - 0.15, y0 + hgt, (hz0 + hz1) / 2, 0.3, ph, dpt - 0.6, 2);
    // Vigas: Holzbalken, die vorne aus der Wand ragen
    trim.setColor(new THREE.Color('#5a3b24'));
    const fz = side < 0 ? hz0 : hz1, fo = side;
    for (let x = hx0 + 0.8; x < hx1 - 0.5; x += 1.4) trim.box(x, y0 + hgt - 0.75, fz + fo * 0.3, 0.22, 0.22, 0.6, 1);
    // Veranda (Ramada) vor der Tür
    const vw = Math.min(6, w - 2), vx = r.range(hx0 + 1 + vw / 2, hx1 - 1 - vw / 2), vd = 2.6;
    const vz = fz + fo * vd / 2;
    for (const px of [vx - vw / 2 + 0.15, vx + vw / 2 - 0.15]) {
      trim.box(px, y0, fz + fo * (vd - 0.15), 0.2, 2.7, 0.2, 1);
      this.h.collision.add({ minX: px - 0.12, minZ: fz + fo * (vd - 0.15) - 0.12, maxX: px + 0.12, maxZ: fz + fo * (vd - 0.15) + 0.12 });
    }
    trim.box(vx, y0 + 2.7, vz, vw, 0.16, vd, 1);
    for (let x = vx - vw / 2 + 0.3; x < vx + vw / 2; x += 0.6) trim.box(x, y0 + 2.86, vz, 0.1, 0.08, vd + 0.2, 1);
    // Tür
    trim.setColor(new THREE.Color(r.pick(['#3f7a8c', '#6b3a22', '#2f5d8a', '#8a2f2f'])));
    this.panel(trim, vx - 0.55, vx + 0.55, fz + fo * 0.04, y0, y0 + 2.25, fo);
    // Wüstenpflanzen und Steine auf dem Grundstück
    for (let i = 0; i < 4; i++) {
      const px = r.range(x0 + 1, x1 - 1), pz = r.range(z0 + 1, z1 - 1);
      if (px > hx0 - 1.5 && px < hx1 + 1.5 && pz > Math.min(hz0, vz - vd) - 1.5 && pz < Math.max(hz1, vz + vd) + 1.5) continue;
      const kind: NatureKind = r.pick(['quiver', 'rooibos', 'rooibos', 'boulder']);
      this.plants.push({ kind, x: px, z: pz, y: CURB, s: kind === 'quiver' ? r.range(1.3, 1.9) : kind === 'boulder' ? r.range(0.4, 0.7) : r.range(1.4, 2.2), yaw: r.range(0, 6.28) });
    }
    if (!sale && this.curTown) this.doors.push({ x: vx, z: fz, nx: 0, nz: fo, kind: 'adobe', town: this.curTown.id, style: 'desert', w, d: dpt, floors });
    if (sale) this.h.property(`adobe_${sale.id}`, `Lehmhaus ${sale.name}`, 14000, 1, vx, fz + fo * (vd + 0.6), Math.atan2(0, fo));
  }

  /** Satteldach über einem Rechteck, First entlang x */
  private gable(x0: number, z0: number, x1: number, z1: number, y: number, rise: number, color: THREE.Color): void {
    const o = 0.45;
    const zc = (z0 + z1) / 2, half = (z1 - z0) / 2 + o;
    const slope = rise / ((z1 - z0) / 2);
    const ye = y - o * slope;
    const len = Math.hypot(half, rise + o * slope);
    const T = this.tiles;
    // Südseite (+z) und Nordseite (−z)
    const ny = half / len, nz = (rise + o * slope) / len;
    T.quad([x0 - o, ye, z1 + o], [x1 + o, ye, z1 + o], [x1 + o, y + rise, zc], [x0 - o, y + rise, zc], [0, ny, nz], (x0 - o) / 2, 0, (x1 + o) / 2, len / 2);
    T.quad([x1 + o, ye, z0 - o], [x0 - o, ye, z0 - o], [x0 - o, y + rise, zc], [x1 + o, y + rise, zc], [0, ny, -nz], (x1 + o) / 2, 0, (x0 - o) / 2, len / 2);
    // Giebeldreiecke in Hausfarbe
    const tr = this.h.trim;
    tr.setColor(color);
    tr.quad([x1, y, z1], [x1, y, z0], [x1, y + rise, zc], [x1, y + rise, zc], [1, 0, 0], 0, 0, 1, 1);
    tr.quad([x0, y, z0], [x0, y, z1], [x0, y + rise, zc], [x0, y + rise, zc], [-1, 0, 0], 0, 0, 1, 1);
    // Unterseite des Dachüberstands (dunkel)
    tr.setColor(new THREE.Color('#5e554c'));
    tr.quad([x0 - o, ye - 0.02, z1 + o], [x0 - o, ye - 0.02, z0 - o], [x1 + o, ye - 0.02, z0 - o], [x1 + o, ye - 0.02, z1 + o], [0, -1, 0], 0, 0, 1, 1);
  }

  /** senkrechtes Rechteck parallel zu x bei z, Vorderseite in Richtung fo (±1) */
  private panel(b: GeometryBucket, xa: number, xb: number, z: number, ya: number, yb: number, fo: number): void {
    if (fo > 0) b.quad([xa, ya, z], [xb, ya, z], [xb, yb, z], [xa, yb, z], [0, 0, 1], 0, 0, 1, 1);
    else b.quad([xb, ya, z], [xa, ya, z], [xa, yb, z], [xb, yb, z], [0, 0, -1], 0, 0, 1, 1);
  }

  // ------------------------------------------------------------------ Geschäfte

  /** Tankstellen direkt vor Solara Bay (in der dichten Stadt selbst ist kein Platz):
   *  Raststätte an Route 1 im Westen und „Northshore“ am Nordrand an der Küstenstraße */
  static readonly SOLARA_GAS: { i: number; k: number; names: [string, string]; id: string }[] = [
    { i: SOLARA_I0 - 2, k: SOLARA_K0 + 1, names: ['Raststätte Route 1', 'RASTSTÄTTE'], id: 'r_route1_gas' },
    { i: SOLARA_I0 + 4, k: SOLARA_K0 - 1, names: ['Northshore Tankstelle', 'NORTHSHORE FUEL'], id: 'r_north_gas' },
  ];

  private highwayStation(): void {
    for (const g of Towns.SOLARA_GAS) this.oneStation(g.i, g.k, g.names, g.id);
  }

  private oneStation(i: number, k: number, names: [string, string], id: string): void {
    const x0 = lineX(i) + HALF, x1 = lineX(i + 1) - HALF, z0 = lineZ(k) + HALF, z1 = lineZ(k + 1) - HALF;
    this.gasStation(null, x0, z0, x1, z1, false, 0, { names, id });
    // Leitpfosten vor der Einfahrt weg
    for (let j = this.posts.length - 1; j >= 0; j--) {
      const e = this.posts[j].elements;
      if (e[12] > x0 && e[12] < x1 && e[14] > z0 && e[14] < z1 + 4) this.posts.splice(j, 1);
    }
  }

  private gasStation(t: TownDef | null, x0: number, z0: number, x1: number, z1: number, desert: boolean, base = CURB, own?: { names: [string, string]; id: string }): void {
    const trim = this.h.trim, st = this.h.store;
    const names = own?.names ?? (t && SHOP_NAMES[t.id]?.gas) ?? ['Tankstelle', 'TANKE'];
    const robId = own?.id ?? `r_${t?.id}_gas`;
    // Vorplatz aus Beton über das ganze Grundstück
    this.h.sidewalk.top((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0 - 2 * SIDEWALK, z1 - z0 - 2 * SIDEWALK, base + 0.012, 4);
    // Shop hinten (Norden), Front nach Süden
    const sx0 = x0 + 6, sx1 = x1 - 14, sz0 = z0 + SIDEWALK + 1, sz1 = sz0 + 9;
    const gf = 4.4, y0 = base;
    const col = new THREE.Color(desert ? '#e6c9a2' : '#f1efe9');
    this.h.facade.bucket.setColor(col);
    const f = this.h.facade;
    f.bucket.wall(sx1, sz1, sx1, sz0, y0, y0 + gf, f.tileW, f.tileH);
    f.bucket.wall(sx1, sz0, sx0, sz0, y0, y0 + gf, f.tileW, f.tileH);
    f.bucket.wall(sx0, sz0, sx0, sz1, y0, y0 + gf, f.tileW, f.tileH);
    st.bucket.wall(sx0, sz1, sx1, sz1, y0, y0 + gf, st.tileW, st.tileH);
    this.h.roof.top((sx0 + sx1) / 2, (sz0 + sz1) / 2, sx1 - sx0, sz1 - sz0, y0 + gf, 6);
    trim.setColor(new THREE.Color('#d63a2a'));
    trim.box((sx0 + sx1) / 2, y0 + gf, sz1 - 0.2, sx1 - sx0 + 0.4, 0.7, 0.4, 2);
    this.h.collision.add({ minX: sx0, minZ: sz0, maxX: sx1, maxZ: sz1 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.4), this.h.sign(names[1], '#ff5a3c'));
    sign.position.set((sx0 + sx1) / 2, y0 + gf + 0.35, sz1 + 0.02);
    this.h.group.add(sign);
    const doorX = sx0 + 3;
    this.h.entrance(doorX, y0, sz1, 0, 1.9, 2.6);
    this.h.robSpot(robId, names[0], doorX, sz1 + 1.4, 0, 1, [320, 600]);
    // Tankdach mit Zapfsäulen
    const cx = (x0 + x1) / 2 + 2, cz = (z0 + z1) / 2 + 6, cw = 16, cd = 10;
    trim.setColor(new THREE.Color('#f4f4f2'));
    trim.box(cx, y0 + 5.2, cz, cw, 0.7, cd, 2);
    COVER.add(cx - cw / 2, cz - cd / 2, cx + cw / 2, cz + cd / 2, y0 + 4.9, y0 + 5.9, true);
    trim.setColor(new THREE.Color('#d63a2a'));
    trim.box(cx, y0 + 5.0, cz, cw + 0.1, 0.25, cd + 0.1, 2);
    trim.setColor(new THREE.Color('#c9ccd0'));
    for (const px of [cx - cw / 2 + 2, cx + cw / 2 - 2]) for (const pz of [cz - cd / 2 + 2, cz + cd / 2 - 2]) {
      trim.box(px, y0, pz, 0.45, 5.0, 0.45, 2);
      this.h.collision.add({ minX: px - 0.3, minZ: pz - 0.3, maxX: px + 0.3, maxZ: pz + 0.3 });
    }
    for (const px of [cx - 3.5, cx + 3.5]) {
      trim.setColor(new THREE.Color('#9aa0a6'));
      trim.box(px, y0, cz, 1.1, 0.2, 4.2, 2);
      trim.setColor(new THREE.Color('#e9ebee'));
      trim.box(px, y0 + 0.2, cz - 1, 0.7, 1.7, 0.5, 1);
      trim.box(px, y0 + 0.2, cz + 1, 0.7, 1.7, 0.5, 1);
      trim.setColor(new THREE.Color('#d63a2a'));
      trim.box(px, y0 + 1.6, cz - 1, 0.72, 0.3, 0.52, 1);
      trim.box(px, y0 + 1.6, cz + 1, 0.72, 0.3, 0.52, 1);
      this.h.collision.add({ minX: px - 0.6, minZ: cz - 2.1, maxX: px + 0.6, maxZ: cz + 2.1 });
      this.h.pump(px - 2.4, cz, names[0]);
      this.h.pump(px + 2.4, cz, names[0]);
    }
    // Preismast an der Ecke
    const mx = x1 - SIDEWALK - 1.2, mz = z1 - SIDEWALK - 1.2;
    trim.setColor(new THREE.Color('#5d636a'));
    trim.box(mx, y0, mz, 0.35, 6.5, 0.35, 2);
    trim.setColor(new THREE.Color('#202428'));
    trim.box(mx, y0 + 5.6, mz, 2.6, 3.4, 0.4, 2);
    this.h.collision.add({ minX: mx - 0.25, minZ: mz - 0.25, maxX: mx + 0.25, maxZ: mz + 0.25 });
    const pylon = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.7), this.h.sign('GAS', '#ffcf3f'));
    pylon.position.set(mx, y0 + 8.55, mz + 0.21);
    this.h.group.add(pylon);
    const pylon2 = pylon.clone();
    pylon2.position.z = mz - 0.21;
    pylon2.rotation.y = Math.PI;
    this.h.group.add(pylon2);
    // Preistafel (LED-Ziffern, wird jede Spielstunde neu gemalt)
    const board = this.priceBoard(names[0]);
    const pb = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.3), board);
    pb.position.set(mx, y0 + 7.0, mz + 0.205);
    this.h.group.add(pb);
    const pb2 = pb.clone();
    pb2.position.z = mz - 0.205;
    pb2.rotation.y = Math.PI;
    this.h.group.add(pb2);
    this.h.dumpster(sx1 + 2.5, sz0 + 1.2);
    this.h.parking(sx0 - 3, sz1 + 2.5, 0);
  }

  /** Zwei Läden nebeneinander mit Neonschildern (beide überfallbar) */
  private shopRow(t: TownDef, x0: number, z0: number, x1: number, z1: number, desert: boolean, idx: number): void {
    const st = this.h.store, f = this.h.facade, trim = this.h.trim;
    const list = SHOP_NAMES[t.id]?.shops ?? [];
    // Läden an der Südseite, Front zur Straße; dahinter ein kleiner Parkplatz
    const lz1 = z1 - SIDEWALK, lz0 = lz1 - 12;
    const w = (x1 - x0 - 2 * SIDEWALK - 4) / 2;
    for (let s = 0; s < 2; s++) {
      const sx0 = x0 + SIDEWALK + 1 + s * (w + 2), sx1 = sx0 + w;
      const gf = 4.4, y0 = CURB;
      const hgt = s === 0 ? 6.5 : 5.2;
      const col = new THREE.Color(desert ? this.rng.pick(ADOBE_COLORS) : this.rng.pick(['#f3e7d3', '#e8e2d8', '#cfe3ee']));
      f.bucket.setColor(col);
      f.bucket.wall(sx1, lz1, sx1, lz0, y0, y0 + hgt, f.tileW, f.tileH);
      f.bucket.wall(sx1, lz0, sx0, lz0, y0, y0 + hgt, f.tileW, f.tileH);
      f.bucket.wall(sx0, lz0, sx0, lz1, y0, y0 + hgt, f.tileW, f.tileH);
      f.bucket.wall(sx0, lz1, sx1, lz1, y0 + gf, y0 + hgt, f.tileW, f.tileH);
      st.bucket.wall(sx0, lz1, sx1, lz1, y0, y0 + gf, st.tileW, st.tileH);
      this.h.roof.top((sx0 + sx1) / 2, (lz0 + lz1) / 2, w, lz1 - lz0, y0 + hgt, 6);
      // Falsche Front (Westernstil) bzw. Gesims
      trim.setColor(col.clone().multiplyScalar(0.9));
      trim.box((sx0 + sx1) / 2, y0 + hgt, lz1 - 0.15, w + 0.3, desert ? 1.2 : 0.4, 0.3, 2);
      // Vordach
      trim.setColor(new THREE.Color(desert ? '#6b4a2e' : '#2c4f6e'));
      trim.box((sx0 + sx1) / 2, y0 + gf + 0.1, lz1 + 1.0, w, 0.15, 2.0, 2);
      this.h.collision.add({ minX: sx0, minZ: lz0, maxX: sx1, maxZ: lz1 });
      const shop = list[s];
      if (!shop) continue;
      const [name, signText, color, id] = shop;
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w - 1, 7), 1.5), this.h.sign(signText, color));
      sign.position.set((sx0 + sx1) / 2, y0 + gf + 0.95, lz1 + 0.05);
      this.h.group.add(sign);
      const doorX = sx0 + 2.2;
      this.h.entrance(doorX, y0, lz1, 0, 1.9, 2.6);
      this.h.robSpot(id, name, doorX, lz1 + 1.4, 0, 1, s === 0 ? [300, 560] : [260, 480]);
      this.h.place('bench', sx1 - 2, lz1 + 1.6, 0, 0, 1.15, 0.4);
    }
    void idx;
    // Parkplatz dahinter (Asphalt auf Bordsteinhöhe)
    this.asphalt.top((x0 + x1) / 2, (z0 + SIDEWALK + lz0) / 2, x1 - x0 - 2 * SIDEWALK, lz0 - z0 - SIDEWALK, CURB + 0.012, 3.4);
    for (let x = x0 + 8; x < x1 - 6; x += 3.2) {
      this.white.push(new THREE.Matrix4().compose(new THREE.Vector3(x, CURB + 0.024, z0 + SIDEWALK + 5), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), new THREE.Vector3(0.12, 5, 1)));
      if (this.rng.chance(0.3)) this.h.parking(x + 1.6, z0 + SIDEWALK + 5, Math.PI);
    }
    this.h.dumpster(x1 - SIDEWALK - 2, lz0 - 2);
  }

  /**
   * Dienst-Block der Kleinstadt: vorne Sheriff und Arzt, hinten Werkstatt und Waffenladen,
   * an den Seiten Arbeitsamt und Bankfiliale.
   */
  private civic(t: TownDef, x0: number, z0: number, x1: number, z1: number, desert: boolean): void {
    const names = CIVIC[t.id];
    if (!names) return;
    const ix0 = x0 + SIDEWALK, ix1 = x1 - SIDEWALK, iz0 = z0 + SIDEWALK, iz1 = z1 - SIDEWALK;
    const mid = (ix0 + ix1) / 2;
    const col = (c: string) => new THREE.Color(desert ? this.rng.pick(ADOBE_COLORS) : c);
    // Vorderseite (Süden): Sheriff und Arzt
    let d = this.office(ix0 + 1, iz1 - 12, mid - 1, iz1, 's', 7, col('#e9eef3'), names.police, desert);
    this.h.service('police', names.police[0], d.x, d.z, d.h);
    d = this.office(mid + 1, iz1 - 12, ix1 - 1, iz1, 's', 6.2, col('#f6f3ee'), names.hospital, desert);
    this.h.service('hospital', names.hospital[0], d.x, d.z, d.h);
    // Rotes Kreuz über der Praxis
    const trim = this.h.trim;
    trim.setColor(new THREE.Color('#e23b3b'));
    trim.box(ix1 - 3, CURB + 6.4, iz1 + 0.12, 1.6, 0.5, 0.12, 2);
    trim.box(ix1 - 3, CURB + 5.85, iz1 + 0.12, 0.5, 1.6, 0.12, 2);
    // Rückseite (Norden): Werkstatt mit offener Halle und Waffenladen
    this.workshop(ix0 + 1, iz0, ix0 + 16, iz0 + 12, names.tuning, desert);
    d = this.office(ix0 + 18, iz0, ix1 - 1, iz0 + 11, 'n', 5.2, col('#cfc8bc'), names.gun, desert);
    this.h.service('gun', names.gun[0], d.x, d.z, d.h);
    // Seiten: Arbeitsamt (Westen) und Bank (Osten)
    const mz0 = iz0 + 13.5, mz1 = iz1 - 13.5;
    d = this.office(ix0, mz0, ix0 + 9, mz1, 'w', 5, col('#e3ece6'), names.jobcenter, desert);
    this.h.service('jobcenter', names.jobcenter[0], d.x, d.z, d.h);
    d = this.office(ix1 - 9, mz0, ix1, mz1, 'e', 5.6, col('#efe6d2'), names.bank, desert);
    this.h.robSpot(`bank_${t.id}`, names.bank[0], d.x, d.z, 1, 0, [2600, 4600], true);
    // Säulen vor der Bank
    trim.setColor(new THREE.Color('#f2efe8'));
    for (const dz of [-3.2, 3.2]) {
      trim.box(ix1 + 0.6, CURB, (mz0 + mz1) / 2 + dz, 0.45, 4.6, 0.45, 1);
      this.h.collision.add({ minX: ix1 + 0.35, minZ: (mz0 + mz1) / 2 + dz - 0.25, maxX: ix1 + 0.85, maxZ: (mz0 + mz1) / 2 + dz + 0.25 });
    }
    // Hof in der Mitte: Parkplätze für Streifenwagen und Kunden
    this.asphalt.top(mid, (mz0 + mz1) / 2, ix1 - ix0 - 22, mz1 - mz0 + 2, CURB + 0.012, 3.4);
    this.h.parking(mid - 3, (mz0 + mz1) / 2, Math.PI / 2);
    this.h.parking(mid + 3, (mz0 + mz1) / 2, -Math.PI / 2);
  }

  /**
   * Einfacher Flachbau mit Schaufensterfront, Leuchtschild und Glastür.
   * Gibt den Punkt vor der Tür (Gehweg) und die Blickrichtung nach draußen zurück.
   */
  private office(x0: number, z0: number, x1: number, z1: number, face: 's' | 'n' | 'e' | 'w', hgt: number, col: THREE.Color, sign: [string, string, string], desert: boolean): { x: number; z: number; h: number } {
    const f = this.h.facade, st = this.h.store, trim = this.h.trim;
    const y0 = CURB, gf = 4.2;
    const walls: Record<'s' | 'e' | 'n' | 'w', [number, number, number, number]> = {
      s: [x0, z1, x1, z1], e: [x1, z1, x1, z0], n: [x1, z0, x0, z0], w: [x0, z0, x0, z1],
    };
    f.bucket.setColor(col);
    for (const k of ['s', 'e', 'n', 'w'] as const) {
      const [ax, az, bx, bz] = walls[k];
      if (k === face) {
        st.bucket.wall(ax, az, bx, bz, y0, y0 + gf, st.tileW, st.tileH);
        f.bucket.wall(ax, az, bx, bz, y0 + gf, y0 + hgt, f.tileW, f.tileH);
      } else f.bucket.wall(ax, az, bx, bz, y0, y0 + hgt, f.tileW, f.tileH);
    }
    this.h.roof.top((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y0 + hgt, 6);
    this.h.collision.add({ minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
    const rot = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 }[face];
    const nx = Math.sin(rot), nz = Math.cos(rot);
    const [ax, az, bx, bz] = walls[face];
    const len = Math.hypot(bx - ax, bz - az);
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    // Gesims / Western-Front und Vordach
    trim.setColor(col.clone().multiplyScalar(0.88));
    trim.box(cx + nx * 0.15, y0 + hgt, cz + nz * 0.15, Math.abs(nz) * (len + 0.3) + Math.abs(nx) * 0.3, desert ? 1.1 : 0.4, Math.abs(nx) * (len + 0.3) + Math.abs(nz) * 0.3, 2);
    trim.setColor(new THREE.Color(desert ? '#6b4a2e' : '#2c4f6e'));
    trim.box(cx + nx * 0.9, y0 + gf + 0.1, cz + nz * 0.9, Math.abs(nz) * len + Math.abs(nx) * 1.8, 0.15, Math.abs(nx) * len + Math.abs(nz) * 1.8, 2);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(len - 1.5, 8), 1.4), this.h.sign(sign[1], sign[2]));
    plate.position.set(cx + nx * 0.06, y0 + gf + 0.95, cz + nz * 0.06);
    plate.rotation.y = rot;
    this.h.group.add(plate);
    this.h.entrance(cx + nx * 0.01, y0, cz + nz * 0.01, rot, 2.2, 2.7);
    return { x: cx + nx * 1.5, z: cz + nz * 1.5, h: rot };
  }

  /** Werkstatt: Halle nach Norden offen, man fährt hinein und hält zum Tunen/Reparieren */
  private workshop(x0: number, z0: number, x1: number, z1: number, sign: [string, string, string], desert: boolean): void {
    const f = this.h.facade, trim = this.h.trim;
    const y0 = CURB, hgt = 5.4, open = 4.6;
    f.bucket.setColor(new THREE.Color(desert ? '#c9a27a' : '#d8dde2'));
    f.bucket.wall(x0, z1, x1, z1, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(x1, z1, x1, z0, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(x0, z0, x0, z1, y0, y0 + hgt, f.tileW, f.tileH);
    // Sturz über dem Tor
    f.bucket.wall(x1, z0, x0, z0, y0 + open, y0 + hgt, f.tileW, f.tileH);
    // Innenwände (dunkler), damit man von vorne nicht durch die Halle schaut
    trim.setColor(new THREE.Color('#3a3d42'));
    trim.box((x0 + x1) / 2, y0, z1 - 0.2, x1 - x0 - 0.4, hgt - 0.1, 0.2, 1);
    trim.box(x0 + 0.2, y0, (z0 + z1) / 2, 0.2, hgt - 0.1, z1 - z0 - 0.4, 1);
    trim.box(x1 - 0.2, y0, (z0 + z1) / 2, 0.2, hgt - 0.1, z1 - z0 - 0.4, 1);
    trim.box((x0 + x1) / 2, y0 + hgt - 0.15, (z0 + z1) / 2, x1 - x0 - 0.4, 0.1, z1 - z0 - 0.4, 1);
    trim.box((x0 + x1) / 2, y0 + open, z0 + 0.15, x1 - x0, hgt - open, 0.3, 1);
    // Hallenboden und Hebebühne
    this.asphalt.top((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0 - 0.4, z1 - z0 - 0.4, CURB + 0.014, 3.4);
    trim.setColor(new THREE.Color('#f2c230'));
    trim.box(x0 + 2, y0, (z0 + z1) / 2 + 1, 0.3, 2.2, 0.3, 1);
    trim.box(x1 - 2, y0, (z0 + z1) / 2 + 1, 0.3, 2.2, 0.3, 1);
    this.h.roof.top((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, y0 + hgt, 6);
    this.h.collision.add({ minX: x0, minZ: z1 - 0.3, maxX: x1, maxZ: z1 });
    this.h.collision.add({ minX: x0, minZ: z0, maxX: x0 + 0.3, maxZ: z1 });
    this.h.collision.add({ minX: x1 - 0.3, minZ: z0, maxX: x1, maxZ: z1 });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 - 2, 1.0), this.h.sign(sign[1], sign[2]));
    plate.position.set((x0 + x1) / 2, y0 + open + 0.45, z0 - 0.06);
    plate.rotation.y = Math.PI;
    this.h.group.add(plate);
    this.h.service('tuning', sign[0], (x0 + x1) / 2, (z0 + z1) / 2 + 0.5, Math.PI);
  }

  /** Motel: langer, flacher Bau mit Zimmertüren und Leuchtschild */
  private motel(t: TownDef, x0: number, x1: number, z1: number): void {
    const f = this.h.facade, trim = this.h.trim;
    const lz1 = z1 - SIDEWALK - 9, lz0 = lz1 - 9;
    const mx0 = x0 + SIDEWALK + 2, mx1 = x1 - SIDEWALK - 2;
    const y0 = CURB, hgt = 3.6;
    const col = new THREE.Color('#eed9b6');
    f.bucket.setColor(col);
    f.bucket.wall(mx0, lz1, mx1, lz1, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(mx1, lz1, mx1, lz0, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(mx1, lz0, mx0, lz0, y0, y0 + hgt, f.tileW, f.tileH);
    f.bucket.wall(mx0, lz0, mx0, lz1, y0, y0 + hgt, f.tileW, f.tileH);
    this.h.roof.top((mx0 + mx1) / 2, (lz0 + lz1) / 2, mx1 - mx0, lz1 - lz0, y0 + hgt, 6);
    this.h.collision.add({ minX: mx0, minZ: lz0, maxX: mx1, maxZ: lz1 });
    // Laubengang mit Pfosten
    trim.setColor(new THREE.Color('#2f6f73'));
    trim.box((mx0 + mx1) / 2, y0 + hgt - 0.2, lz1 + 1.3, mx1 - mx0, 0.2, 2.6, 2);
    trim.setColor(new THREE.Color('#e9e2d4'));
    for (let x = mx0 + 0.3; x < mx1; x += 4.5) {
      trim.box(x, y0, lz1 + 2.45, 0.18, hgt - 0.2, 0.18, 1);
      this.h.collision.add({ minX: x - 0.12, minZ: lz1 + 2.33, maxX: x + 0.12, maxZ: lz1 + 2.57 });
    }
    trim.setColor(new THREE.Color('#2f6f73'));
    for (let x = mx0 + 2.6; x < mx1 - 1; x += 4.5) {
      this.panel(trim, x - 0.5, x + 0.5, lz1 + 0.04, y0, y0 + 2.2, 1);
      this.doors.push({ x, z: lz1, nx: 0, nz: 1, kind: 'motel', town: t.id, style: t.style === 'desert' ? 'desert' : 'suburb' });
    }
    // Parkplätze vor den Zimmern
    for (let x = mx0 + 2.6; x < mx1 - 1; x += 4.5) if (this.rng.chance(0.4)) this.h.parking(x, lz1 + 6.5, Math.PI);
    this.asphalt.top((x0 + x1) / 2, (lz1 + z1 - SIDEWALK) / 2, x1 - x0 - 2 * SIDEWALK, z1 - SIDEWALK - lz1, CURB + 0.012, 3.4);
    // hohes Leuchtschild
    const px = x1 - SIDEWALK - 1.5, pz = z1 - SIDEWALK - 1.5;
    trim.setColor(new THREE.Color('#5d636a'));
    trim.box(px, y0, pz, 0.3, 7, 0.3, 2);
    this.h.collision.add({ minX: px - 0.2, minZ: pz - 0.2, maxX: px + 0.2, maxZ: pz + 0.2 });
    for (const [dz, rot] of [[0.06, 0], [-0.06, Math.PI]] as const) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.1), this.h.sign('MOTEL', '#ff3fb4'));
      s.position.set(px - 1.5, y0 + 7.4, pz + dz);
      s.rotation.y = rot;
      this.h.group.add(s);
    }
    this.h.property(`motel_${t.id}`, `Motel Desierto, Zimmer 4`, 2500, 0, mx0 + 2.6 + 4.5, lz1 + 1.4, 0);
  }

  // ------------------------------------------------------------------ Natur

  private nearRoad(x: number, z: number, m: number): boolean {
    const fi = (x - lineX(0)) / PITCH, fk = (z - lineZ(0)) / PITCH;
    const i = Math.round(fi), k = Math.round(fk);
    // nahe einer x-Linie (Straße in z-Richtung)?
    if (Math.abs(x - lineX(i)) < HALF + m) {
      const kk = Math.floor(fk);
      if (this.mask.has(i, kk, 1) || this.mask.has(i, k, 1) || this.mask.has(i, k, 3)) return true;
    }
    if (Math.abs(z - lineZ(k)) < HALF + m) {
      const ii = Math.floor(fi);
      if (this.mask.has(ii, k, 0) || this.mask.has(i, k, 0) || this.mask.has(i, k, 2)) return true;
    }
    return false;
  }

  private scatterNature(): void {
    const r = new Random(31337);
    const free = (x: number, z: number) => {
      if (x > 135) return false; // Küste
      if (x > -175 && z > -175 && z < 175) return false; // Solara Bay
      for (const g of Towns.SOLARA_GAS) if (x > lineX(g.i) - 4 && x < lineX(g.i + 1) + 4 && z > lineZ(g.k) - 4 && z < lineZ(g.k + 1)) return false; // Tankstellen
      for (const t of TOWNS) if (x > lineX(t.i0) - 18 && x < lineX(t.i1) + 18 && z > lineZ(t.k0) - 18 && z < lineZ(t.k1) + 18) return false;
      return !this.nearRoad(x, z, 4.5);
    };
    const n = this.h.lite ? 0.55 : 1;
    const put = (kind: NatureKind, count: number, s: [number, number], zone: (z: number) => boolean, cluster = 0) => {
      let placed = 0;
      for (let tries = 0; placed < count * n && tries < count * 12; tries++) {
        const x = r.range(WORLD.minX + 30, 130), z = r.range(WORLD.minZ + 30, WORLD.maxZ - 30);
        if (!zone(z) || !free(x, z)) continue;
        this.plants.push({ kind, x, z, y: this.groundHeight(x, z), s: r.range(s[0], s[1]), yaw: r.range(0, 6.28) });
        placed++;
        // kleine Gruppen
        for (let c = 0; c < cluster; c++) {
          const cx = x + r.range(-12, 12), cz = z + r.range(-12, 12);
          if (free(cx, cz)) this.plants.push({ kind, x: cx, z: cz, y: this.groundHeight(cx, cz), s: r.range(s[0], s[1]), yaw: r.range(0, 6.28) });
        }
      }
    };
    const north = (z: number) => z < 60 + r.range(-80, 80);
    const south = (z: number) => z > 120 + r.range(-80, 80);
    put('tree', 150, [0.28, 0.42], north, 2);
    put('shrub', 260, [0.7, 1.5], north);
    put('shrub2', 200, [0.7, 1.5], north);
    put('boulder', 80, [0.6, 1.6], north);
    put('log', 40, [0.8, 1.2], north);
    put('quiver', 140, [1.5, 2.4], south, 1);
    put('rooibos', 380, [1.6, 2.8], south);
    put('rock', 120, [0.6, 1.8], south);
    put('boulder', 60, [0.6, 1.4], south);
    // Kollision für Stämme und große Felsen
    for (const p of this.plants) {
      const rad = p.kind === 'tree' ? 0.4 * p.s / 0.35 : p.kind === 'quiver' ? 0.18 * p.s : p.kind === 'boulder' ? 0.7 * p.s : p.kind === 'rock' ? 0.9 * p.s : 0;
      if (rad > 0.1) this.h.collision.add({ minX: p.x - rad, minZ: p.z - rad, maxX: p.x + rad, maxZ: p.z + rad });
    }
  }

  /** Natur-Modelle einsetzen, sobald nature.glb geladen ist (in Kacheln für die Sichtprüfung). true = erledigt. */
  /** Natur-Kacheln nach Entfernung zur Kamera ein-/ausblenden (Bäume ~650 m, Kleinzeug ~450 m) */
  update(dt: number, cam: THREE.Vector3, day = 1): void {
    for (const m of this.leafMats) {
      if (!m.emissiveMap) {
        m.emissiveMap = m.map;
        m.emissive.setRGB(0.9, 1.15, 0.55);
        m.envMapIntensity = 0.3;
        m.roughness = 0.9;
        m.needsUpdate = true;
      }
      m.emissiveIntensity = 0.55 * day;
    }
    this.cullTimer -= dt;
    if (this.cullTimer > 0 || !this.natureTiles.length) return;
    this.cullTimer = 0.5;
    // mit Ersatzbildern reichen echte Bäume bis ~330 m, danach übernehmen die Bildflächen bis 1,8 km
    const range = this.impostorsReady ? (this.h.lite ? 240 : 330) : this.h.lite ? 480 : 650;
    const near = this.h.lite ? 120 : 200;
    for (const t of this.natureTiles) {
      const d = Math.hypot(t.x - cam.x, t.z - cam.z);
      const vis = d < range * t.far + 184;
      if (t.meshes[0].visible !== vis) for (const m of t.meshes) m.visible = vis;
      if (t.imp) t.imp.visible = !vis && d < 1800;
      // Detailstufe: weiter weg nur jede zweite Blattkarte (Kachelmitte → +184 m bis zur Ecke)
      const g = d < near + 184 ? 'full' : 'half';
      for (const l of t.lods) if (l.mesh.geometry !== l[g]) l.mesh.geometry = l[g];
    }
  }

  addNature(): boolean {
    if (this.natureAdded) return true;
    const scene = Models.nature?.scene;
    if (!scene) return false;
    this.natureAdded = true;
    scene.updateMatrixWorld(true);
    const TILE = 260;
    const byKind = new Map<NatureKind, Plant[]>();
    for (const p of this.plants) {
      if (!byKind.has(p.kind)) byKind.set(p.kind, []);
      byKind.get(p.kind)!.push(p);
    }
    // Laub-Textur des Baums für die prozeduralen Büsche
    let leafMat: THREE.MeshStandardMaterial | null = null;
    scene.getObjectByName('N_tree')?.traverse((o: THREE.Object3D) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if ((o as THREE.Mesh).isMesh && m && m.alphaTest > 0) leafMat = m;
    });
    for (const [kind, list] of byKind) {
      const holder = scene.getObjectByName('N_' + kind);
      const parts: { geo: THREE.BufferGeometry; mat: THREE.Material; half?: THREE.BufferGeometry }[] = [];
      if (kind === 'shrub' || kind === 'shrub2') {
        if (!leafMat) continue;
        const bp = bushParts(leafMat, kind === 'shrub' ? 11 : 29);
        for (const b of bp) if ((b.mat as THREE.MeshStandardMaterial).map) this.leafMats.add(b.mat as THREE.MeshStandardMaterial);
        parts.push(...bp);
      } else if (!holder) continue;
      else holder.traverse((o: THREE.Object3D) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.envMapIntensity = 0.7;
        // Laub: das Foto ist recht dunkel → etwas heller und grüner
        const geo = toFloat(m.geometry).applyMatrix4(m.matrixWorld);
        if (mat.alphaTest > 0) {
          mat.color.setRGB(...(kind === 'rooibos' ? [1.55, 1.5, 1.3] : kind === 'quiver' ? [1.25, 1.4, 1.05] : [1.45, 1.62, 1.2]) as [number, number, number]);
          crownShade(geo, kind === 'tree' || kind === 'rooibos');
          mat.vertexColors = true;
          keepCardNormals(mat);
          this.leafMats.add(mat);
        }
        parts.push({ geo, mat, half: mat.alphaTest > 0 && kind === 'tree' ? halfCards(geo) : undefined });
      });
      if (!parts.length) continue;
      if (kind === 'tree') {
        // Baumkronen halten den Regen ab: Rechteck um den inneren Teil der Krone, Unterkante = Kronenansatz
        const bb = new THREE.Box3();
        for (const part of parts) if ((part.mat as THREE.MeshStandardMaterial).alphaTest > 0) { part.geo.computeBoundingBox(); bb.union(part.geo.boundingBox!); }
        if (!bb.isEmpty()) {
          const rad = Math.max(-bb.min.x, bb.max.x, -bb.min.z, bb.max.z) * 0.55;
          for (const p of list) {
            const r = rad * p.s;
            COVER.add(p.x - r, p.z - r, p.x + r, p.z + r, p.y + bb.min.y * p.s + (bb.max.y - bb.min.y) * p.s * 0.25, p.y + bb.max.y * p.s, true);
          }
        }
      }
      const tiles = new Map<string, THREE.Matrix4[]>();
      for (const p of list) {
        const key = `${Math.floor(p.x / TILE)},${Math.floor(p.z / TILE)}`;
        if (!tiles.has(key)) tiles.set(key, []);
        tiles.get(key)!.push(placeYaw(p.x, p.y, p.z, p.yaw, p.s, p.s, p.s));
      }
      const shadow = !this.h.lite && (kind === 'tree' || kind === 'quiver' || kind === 'boulder' || kind === 'rock');
      for (const [key, mats] of tiles) {
        const [tx, tz] = key.split(',').map(Number);
        const meshes = parts.map((part) => instanced(this.h.group, part.geo, part.mat, mats, shadow, true, 'nature-' + kind));
        const lods = parts.flatMap((part, j) => (part.half ? [{ mesh: meshes[j], full: part.geo, half: part.half }] : []));
        const tile: NatureTile = { x: (tx + 0.5) * TILE, z: (tz + 0.5) * TILE, meshes, far: kind === 'tree' || kind === 'quiver' ? 1 : 0.7, lods };
        this.natureTiles.push(tile);
        if (kind === 'tree' || kind === 'quiver') {
          if (!this.impostorSrc.has(kind)) this.impostorSrc.set(kind, { parts, tiles: [] });
          this.impostorSrc.get(kind)!.tiles.push({ tile, mats });
        }
      }
    }
    return true;
  }

  // ------------------------------------------------------------------ Meshes

  private finalize(): void {
    const g = this.h.group;
    const a = photoPbrRepeat('asphalt', 1, 1);
    const asphaltMat = new THREE.MeshStandardMaterial({ map: a.map, roughnessMap: a.roughnessMap, normalMap: a.normalMap, color: new THREE.Color(0.8, 0.8, 0.82), roughness: 1 });
    antiTile(asphaltMat, 0.45);
    this.mesh(this.asphalt, asphaltMat, 'town-asphalt');
    const gr = photoPbrRepeat('gravel', 1, 1);
    this.mesh(this.gravel, new THREE.MeshStandardMaterial({ map: gr.map, normalMap: gr.normalMap, roughness: 1, color: new THREE.Color(0.95, 1.0, 1.08), polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }), 'shoulders');
    const lw = photoPbrRepeat('lawn', 1, 1);
    const lawnMat = new THREE.MeshStandardMaterial({ map: lw.map, normalMap: lw.normalMap, roughness: 1, color: new THREE.Color(0.62, 1.1, 0.5), polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
    antiTile(lawnMat, 0.35);
    this.mesh(this.lawn, lawnMat, 'lawns');
    const re = photoPbrRepeat('redearth', 1, 1);
    const reMat = new THREE.MeshStandardMaterial({ map: re.map, normalMap: re.normalMap, roughness: 1, color: new THREE.Color(1.05, 0.95, 0.88), polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
    antiTile(reMat, 0.35);
    this.mesh(this.desertLot, reMat, 'desert-lots');
    const tl = photoPbrRepeat('tiles', 1, 1);
    this.mesh(this.tiles, new THREE.MeshStandardMaterial({ map: tl.map, normalMap: tl.normalMap, roughnessMap: tl.roughnessMap, roughness: 1, color: new THREE.Color(1.0, 0.95, 0.92) }), 'roof-tiles', true);
    // Markierungen
    const markGeo = new THREE.PlaneGeometry(1, 1);
    const markMat = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    if (this.white.length) instanced(g, markGeo, markMat('#d8d4c8'), this.white, false, true, 'rural-lines');
    if (this.yellow.length) instanced(g, markGeo, markMat('#d4a52c'), this.yellow, false, true, 'rural-center');
    // Leitpfosten (weiß mit schwarzem Band und Reflektor)
    const post = mergeTinted([
      [new THREE.BoxGeometry(0.12, 1.0, 0.1).translate(0, 0.5, 0), '#f2f2ee'],
      [new THREE.BoxGeometry(0.125, 0.25, 0.105).translate(0, 0.78, 0), '#1a1a1a'],
      [new THREE.BoxGeometry(0.05, 0.12, 0.11).translate(0, 0.8, 0), '#ff8a1f'],
    ]);
    if (this.posts.length) instanced(g, post, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), this.posts, false, false, 'road-posts');
    this.buildSigns();
    this.buildStops();
  }

  /** Stoppschilder und Haltelinien an Kreuzungen außerhalb von Solara Bay */
  private buildStops(): void {
    const signs: THREE.Matrix4[] = [], posts: THREE.Matrix4[] = [];
    const lineM: THREE.Matrix4[] = [];
    const X = new THREE.Vector3(1, 0, 0);
    for (let i = 0; i < NX; i++) for (let k = 0; k < NZ; k++) {
      for (let d = 0; d < 4; d++) {
        if (!this.mask.stop(i, k, d as 0 | 1 | 2 | 3)) continue;
        const D = STEP4[d], R = STEP4[(d + 1) % 4]; // rechts = wie RoadGraph.rightOf
        const cx = lineX(i), cz = lineZ(k);
        const yaw = Math.atan2(-D[0], -D[1]); // Schild schaut dem Verkehr entgegen
        const town = !this.mask.isRural(i, k);
        const back = HALF + 3.7, side = HALF + (town ? 1.0 : 1.6);
        const sx = cx - D[0] * back + R[0] * side, sz = cz - D[1] * back + R[1] * side;
        const y = town ? CURB : this.terrainHeight(sx, sz);
        posts.push(placeYaw(sx, y, sz, yaw));
        signs.push(placeYaw(sx, y + 2.15, sz, yaw));
        this.h.collision.add({ minX: sx - 0.08, minZ: sz - 0.08, maxX: sx + 0.08, maxZ: sz + 0.08 });
        // Haltelinie über die rechte Fahrspur
        const lx = cx - D[0] * (HALF + 3.3) + R[0] * HALF / 2, lz = cz - D[1] * (HALF + 3.3) + R[1] * HALF / 2;
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2));
        lineM.push(new THREE.Matrix4().compose(new THREE.Vector3(lx, (town ? 0 : this.terrainHeight(lx, lz)) + 0.022, lz), q, new THREE.Vector3(HALF - 0.6, 0.45, 1)));
      }
    }
    if (!posts.length) return;
    const g = this.h.group;
    instanced(g, new THREE.CylinderGeometry(0.045, 0.045, 2.2, 6).translate(0, 1.1, 0), new THREE.MeshStandardMaterial({ color: '#a7acb1', roughness: 0.5, metalness: 0.6 }), posts, false, false, 'stop-posts');
    const tex = canvasTexture(256, 256, (c) => {
      c.translate(128, 128);
      const oct = (r: number) => { c.beginPath(); for (let j = 0; j < 8; j++) { const a = Math.PI / 8 + j * Math.PI / 4; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.closePath(); };
      c.fillStyle = '#f4f4f4'; oct(126); c.fill();
      c.fillStyle = '#c8191e'; oct(114); c.fill();
      c.fillStyle = '#f8f8f8'; c.font = 'bold 74px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('STOP', 0, 4);
    });
    const face = new THREE.CircleGeometry(0.42, 8).rotateZ(Math.PI / 8).translate(0, 0, 0.03);
    // UV der Kreisfläche passt zur quadratischen Textur
    instanced(g, face, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, alphaTest: 0.5 }), signs, false, false, 'stop-signs');
    instanced(g, new THREE.CircleGeometry(0.42, 8).rotateZ(Math.PI / 8).rotateY(Math.PI).translate(0, 0, 0.02), new THREE.MeshStandardMaterial({ color: '#8a8f94', roughness: 0.6 }), signs, false, false, 'stop-backs');
    instanced(g, new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ color: '#d8d4c8', roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), lineM, false, true, 'stop-lines');
  }

  private mesh(b: GeometryBucket, m: THREE.Material, name: string, cast = false): void {
    if (b.empty) return;
    const mesh = new THREE.Mesh(b.build(), m);
    mesh.receiveShadow = true;
    mesh.castShadow = cast;
    mesh.name = name;
    this.h.group.add(mesh);
  }

  /** Ortsschilder (gelb/weiß) und grüne Wegweiser mit Pfosten */
  private buildSigns(): void {
    const postGeos: THREE.BufferGeometry[] = [];
    for (const s of this.signs) {
      const town = s.lines.length === 1;
      const w = town ? 4.2 : 3.6, hh = town ? 1.3 : 1.5;
      const tex = canvasTexture(512, Math.round(512 * hh / w), (c) => {
        const W = c.canvas.width, H = c.canvas.height;
        c.fillStyle = town ? '#f6d23b' : s.color;
        c.fillRect(0, 0, W, H);
        c.strokeStyle = town ? '#1d1d1d' : '#f4f4f4';
        c.lineWidth = 10;
        c.strokeRect(12, 12, W - 24, H - 24);
        c.fillStyle = town ? '#1d1d1d' : '#f8f8f8';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        if (town) {
          c.font = 'bold 72px sans-serif';
          c.fillText(s.lines[0], W / 2, H / 2 + 2);
        } else {
          c.font = 'bold 58px sans-serif';
          c.fillText(s.lines[0], W / 2, H * 0.36);
          c.font = '46px sans-serif';
          c.fillText(s.lines[1], W / 2, H * 0.72);
        }
      });
      const board = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 }));
      const sy = this.groundHeight(s.x, s.z);
      board.position.set(s.x, sy + 2.4 + hh / 2, s.z);
      board.rotation.y = s.yaw;
      this.h.group.add(board);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshStandardMaterial({ color: '#8a8f94', roughness: 0.6 }));
      back.position.copy(board.position);
      back.rotation.y = s.yaw + Math.PI;
      this.h.group.add(back);
      const sx = Math.cos(s.yaw), sz = -Math.sin(s.yaw);
      for (const o of [-w * 0.35, w * 0.35]) {
        postGeos.push(new THREE.CylinderGeometry(0.06, 0.06, 2.4 + hh + 0.3, 8).translate(s.x + sx * o, sy + (2.4 + hh) / 2 - 0.15, s.z + sz * o));
        this.h.collision.add({ minX: s.x + sx * o - 0.1, minZ: s.z + sz * o - 0.1, maxX: s.x + sx * o + 0.1, maxZ: s.z + sz * o + 0.1 });
      }
    }
    if (postGeos.length) {
      const m = new THREE.Mesh(mergeGeometries(postGeos)!, new THREE.MeshStandardMaterial({ color: '#9aa0a6', metalness: 0.7, roughness: 0.4 }));
      m.name = 'sign-posts';
      this.h.group.add(m);
    }
  }
}

/**
 * Prozeduraler Busch (Radius ≈ 1 m bei Maßstab 1): ein paar verbeulte Kugeln
 * als dichter Kern plus eine etwas größere, ausgestanzte Blatthülle aus der
 * Laub-Textur des Baums – wirkt aus der Nähe buschig, von weitem geschlossen.
 */
/** Blattwerk als Volumen schattieren: innen und unten in der Krone dunkler (Selbstverschattung),
 *  außen oben heller; dazu leichte Farbunterschiede je Blattbüschel (4 Ecken = ein Büschel) */
function crownShade(geo: THREE.BufferGeometry, perCard: boolean): void {
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  const rx = Math.max(0.01, (bb.max.x - bb.min.x) / 2), rz = Math.max(0.01, (bb.max.z - bb.min.z) / 2);
  const h = Math.max(0.01, bb.max.y - bb.min.y);
  const cy = bb.min.y + h * 0.55, ry = h * 0.5;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const r = new Random(77);
  let tint = [1, 1, 1];
  for (let i = 0; i < pos.count; i++) {
    if (!perCard || i % 4 === 0) {
      const v = r.range(-1, 1), w = r.range(0.88, 1.08);
      // mal gelblicher, mal bläulich-dunkler
      tint = [w * (1 + 0.1 * v), w * (1 + 0.03 * v), w * (1 - 0.12 * v)];
    }
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const d = Math.min(1.2, Math.hypot((x - cx) / rx, (y - cy) / ry, (z - cz) / rz));
    const up = (y - bb.min.y) / h;
    const ao = 0.42 + 0.62 * THREE.MathUtils.smoothstep(d, 0.15, 1.0) * (0.7 + 0.3 * up) + 0.12 * up;
    col[i * 3] = ao * tint[0];
    col[i * 3 + 1] = ao * tint[1];
    col[i * 3 + 2] = ao * tint[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** Gleiche Geometrie mit nur jeder zweiten Blattkarte (eine Karte = zusammenhängende Dreiecke) */
function halfCards(geo: THREE.BufferGeometry): THREE.BufferGeometry | undefined {
  const idx = geo.index;
  if (!idx) return undefined;
  const n = geo.attributes.position.count;
  const parent = new Int32Array(n).map((_, i) => i);
  const find = (a: number): number => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
  const arr = idx.array;
  for (let t = 0; t < arr.length; t += 3) {
    const a = find(arr[t]);
    parent[find(arr[t + 1])] = a;
    parent[find(arr[t + 2])] = a;
  }
  const keep: number[] = [];
  for (let t = 0; t < arr.length; t += 3) {
    const r = find(arr[t]);
    if (((Math.imul(r + 7, 0x9e3779b1) >>> 28) & 1) === 0) keep.push(arr[t], arr[t + 1], arr[t + 2]);
  }
  const h = new THREE.BufferGeometry();
  for (const k of Object.keys(geo.attributes)) h.setAttribute(k, geo.attributes[k]);
  h.setIndex(keep);
  h.boundingSphere = geo.boundingSphere;
  h.boundingBox = geo.boundingBox;
  return h;
}

/** Beidseitige Blattkarten: three.js dreht die Normale auf der Rückseite um – bei Kronen-Normalen
 *  (vom Kronenmittelpunkt nach außen) würde so jede zweite Karte wie von innen beleuchtet und fast schwarz.
 *  Hier bleibt die Normale auf beiden Seiten gleich. */
function keepCardNormals(mat: THREE.Material, cards = true): void {
  mat.userData.wet = 'skin'; // Laub wird nass dunkler und glänzt leicht – keine Pfützen-Spiegelung auf Blättern
  mat.onBeforeCompile = (sh) => {
    atmosUniforms(sh, mat);
    // Wind: Kronen neigen sich in Böen in Windrichtung, Blätter flattern (oben stärker als unten)
    sh.uniforms.uWind = ATMOS.wind;
    sh.uniforms.uWTime = ATMOS.time;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uWind; uniform float uWTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      {
        float hW = (mat3(instanceMatrix) * transformed).y;
        float lean = clamp(hW / 7.0, 0.0, 1.4);
        lean *= lean;
        vec3 ip = instanceMatrix[3].xyz;
        float ph = ip.x * 0.37 + ip.z * 0.21;
        float ws = uWind.z;
        float gust = 0.6 + 0.4 * sin(uWTime * 0.8 + ph) + 0.15 * sin(uWTime * 2.1 + ph * 2.0);
        vec3 dW = vec3(uWind.x, 0.0, uWind.y) * ws * gust * 0.55 * lean;
        float fl = sin(uWTime * (4.0 + ws * 6.0) + dot(transformed, vec3(3.1, 1.7, 2.3)) + ph);
        dW += vec3(fl, fl * 0.5, -fl) * (0.012 + ws * 0.05) * clamp(hW / 3.0, 0.0, 1.0);
        float sc2 = max(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), 1e-4);
        transformed += transpose(mat3(instanceMatrix)) * dW / sc2;
      }
      #endif`);
    if (cards) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
    // Alpha-Test mit Mipmaps: weiter weg mittelt sich die Blatt-Maske aus und feine Blätter verschwinden
    // → Alpha je Mip-Stufe anheben (hält die Krone aus der Entfernung dicht)
    sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', `
      #ifdef USE_MAP
        vec2 lfx = dFdx(vMapUv * 512.0), lfy = dFdy(vMapUv * 512.0);
        float lfLod = max(0.0, 0.5 * log2(max(dot(lfx, lfx), dot(lfy, lfy))));
        diffuseColor.a *= 1.0 + lfLod * 0.3;
      #endif
      ${cards ? `
      // Blattkarten, die man von der Kante sieht, ausblenden – sie verraten sonst die flachen Flächen
      vec3 lfN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
      float lfFace = abs(dot(lfN, normalize(vViewPosition)));
      diffuseColor.a *= smoothstep(0.1, 0.42, lfFace);` : ''}
      #include <alphatest_fragment>`);
  };
  mat.customProgramCacheKey = () => (cards ? 'leafcard' : 'leafshell');
}

function bushParts(leaf: THREE.MeshStandardMaterial, seed: number): { geo: THREE.BufferGeometry; mat: THREE.Material }[] {
  const r = new Random(seed);
  const blobs: [number, number, number, number][] = [[0, 0.62, 0, 0.78]];
  const n = 3 + r.int(0, 2);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.28 + r.range(-0.4, 0.4);
    const d = r.range(0.35, 0.55);
    blobs.push([Math.cos(a) * d, r.range(0.4, 0.6), Math.sin(a) * d, r.range(0.48, 0.66)]);
  }
  const blob = (scale: number, detail: number, rep: number, jitter = 0) =>
    mergeGeometries(blobs.map(([x, y, z, rad]) => {
      const g = new THREE.IcosahedronGeometry(rad * scale, detail);
      const pos = g.attributes.position as THREE.BufferAttribute;
      const nrm = g.attributes.normal as THREE.BufferAttribute;
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
        const l = Math.hypot(vx, vy, vz) || 1;
        // Beulen, unten abgeflacht; Normale radial → weich schattiert
        const k = 1 + 0.12 * Math.sin(vx * 7.1 + seed) * Math.sin(vz * 6.3) + 0.08 * Math.sin(vy * 9.7 + x * 5) + r.range(-jitter, jitter);
        pos.setXYZ(i, vx * k + x, Math.max(vy * k * 0.82 + y, 0.02), vz * k + z);
        nrm.setXYZ(i, vx / l, Math.max(vy / l, -0.2) + 0.25, vz / l);
        uv[i * 2] = (Math.atan2(vz, vx) / 6.283 + 0.5) * rep + x;
        uv[i * 2 + 1] = (vy / l * 0.5 + 0.5) * rep * 0.6 + z;
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      return g;
    }))!;
  const core = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.2, 0.32, 0.1), roughness: 0.95 });
  const shell = leaf.clone();
  shell.vertexColors = false;
  keepCardNormals(shell, false);
  shell.side = THREE.DoubleSide;
  shell.color.setRGB(1.45, 1.6, 1.05);
  shell.map = leaf.map!.clone();
  shell.map.wrapS = shell.map.wrapT = THREE.RepeatWrapping;
  shell.map.needsUpdate = true;
  return [{ geo: blob(0.82, 1, 1), mat: core }, { geo: blob(0.98, 2, 7, 0.08), mat: shell }, { geo: blob(1.14, 2, 9, 0.22), mat: shell }];
}
