// Prozedurale Stadt bei Nacht: Straßenraster, Gehwege, Hochhäuser mit leuchtenden Fenstern,
// Läden mit Neonschildern, Laternen mit Lichtkegeln, parkende Autos und eine Skyline.
// Alles wird in wenige große Geometrien zusammengefasst (Instancing + Merging) → wenige Draw Calls.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Random } from '../core/Random';
import { CollisionWorld } from './Collision';
import { GeometryBucket } from './GeometryBucket';
import * as Tex from './Textures';

export const CITY = {
  blocks: 5,
  block: 44,
  road: 14,
  sidewalk: 3.5,
  curb: 0.18,
  get pitch() { return this.block + this.road; },
  get size() { return this.blocks * this.block + (this.blocks + 1) * this.road; },
  get half() { return this.size / 2; },
};

export interface Block {
  ix: number;
  iz: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  cx: number;
  cz: number;
  hq: boolean;
}

export interface CityOptions {
  textureSize: number;
  seed?: number;
}

const SIGN_TEXTS = ['BAR', 'KIOSK', '24/7', 'DÖNER', 'CLUB', 'MOTEL', 'PIZZA', 'GARAGE', 'NAILS', 'TATTOO', 'PFANDHAUS', 'LOUNGE', 'SPÄTI', 'BILLARD', 'NOODLES', 'CASINO'];
const NEON_COLORS = ['#ff3fb4', '#38e8ff', '#ffcf3f', '#7dff6a', '#ff5a3c', '#b56bff', '#ff8a2a'];
const CAR_COLORS = ['#0c0c0e', '#e8e8ea', '#8d9095', '#6e0d14', '#0f2147', '#d9a50f', '#123524', '#3a3d42', '#5c1f6b'];

export class City {
  readonly group = new THREE.Group();
  readonly collision = new CollisionWorld();
  readonly blocks: Block[] = [];
  readonly roadCenters: number[] = [];
  readonly intersections: THREE.Vector3[] = [];
  /** Position der Laternenköpfe – die dynamischen Lichter wandern dorthin. */
  readonly lamps: THREE.Vector3[] = [];
  readonly hqRecruitPoint = new THREE.Vector3();
  readonly spawnPoint = new THREE.Vector3();
  /** Gebäude als 3D-Boxen – für die Kamera-Kollision. */
  readonly buildingBoxes: THREE.Box3[] = [];

  private rng: Random;
  private flickerSigns: { mat: THREE.MeshBasicMaterial; base: THREE.Color; phase: number }[] = [];
  private beaconMat!: THREE.MeshBasicMaterial;
  private signCache = new Map<string, THREE.MeshBasicMaterial>();
  private time = 0;

  // Sammelbehälter für zusammengefasste Geometrie
  private facadeBuckets = new Map<Tex.FacadeStyle, GeometryBucket>();
  private storeBucket = new GeometryBucket();
  private roofBucket = new GeometryBucket();
  private trimBucket = new GeometryBucket();
  private sidewalkBucket = new GeometryBucket();
  private facadeSets = new Map<Tex.FacadeStyle, Tex.FacadeSet>();
  private storeSet: Tex.FacadeSet;

  // Instanz-Listen
  private lampMatrices: THREE.Matrix4[] = [];
  private carMatrices: THREE.Matrix4[] = [];
  private carColors: THREE.Color[] = [];
  private awnings: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  private dumpsters: THREE.Matrix4[] = [];
  private bags: THREE.Matrix4[] = [];
  private beacons: THREE.Vector3[] = [];
  private markingsWhite: THREE.Matrix4[] = [];
  private markingsYellow: THREE.Matrix4[] = [];

  constructor(private opts: CityOptions) {
    this.rng = new Random(opts.seed ?? 1337);
    const s = opts.textureSize;
    const styles: Tex.FacadeStyle[] = ['brick', 'concrete', 'glass', 'stucco'];
    styles.forEach((st, i) => {
      this.facadeSets.set(st, Tex.facade(st, s, 100 + i));
      this.facadeBuckets.set(st, new GeometryBucket());
    });
    this.storeSet = Tex.storefront(Math.max(256, s / 2));

    this.layoutGrid();
    this.buildGround();
    for (const b of this.blocks) this.buildBlock(b);
    this.buildRoadMarkings();
    this.buildSkyline();
    this.finalizeBuildings();
    this.finalizeLamps();
    this.finalizeCars();
    this.finalizeProps();

    const h = CITY.half;
    this.collision.bounds = { minX: -h, minZ: -h, maxX: h, maxZ: h };
  }

  /** Bodenhöhe (Gehweg ist eine Bordsteinkante höher als die Straße). */
  groundHeight(x: number, z: number): number {
    const p = CITY.pitch;
    const lx = x + CITY.half - CITY.road;
    const lz = z + CITY.half - CITY.road;
    if (lx < 0 || lz < 0) return 0;
    const ix = Math.floor(lx / p);
    const iz = Math.floor(lz / p);
    if (ix >= CITY.blocks || iz >= CITY.blocks) return 0;
    return lx - ix * p < CITY.block && lz - iz * p < CITY.block ? CITY.curb : 0;
  }

  /** Block, in dem ein Punkt liegt (oder null auf der Straße). */
  blockAt(x: number, z: number): Block | null {
    for (const b of this.blocks) if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return b;
    return null;
  }

  update(dt: number): void {
    this.time += dt;
    for (const f of this.flickerSigns) {
      const t = this.time * 7 + f.phase;
      const on = Math.sin(t) + Math.sin(t * 2.7) * 0.6 + Math.sin(t * 0.3) > -0.9 ? 1 : 0.15;
      f.mat.color.copy(f.base).multiplyScalar(on);
    }
    const blink = Math.sin(this.time * 2.5) > 0.6 ? 6 : 0.4;
    this.beaconMat.color.setRGB(blink, 0.05 * blink, 0.05 * blink);
  }

  // ---------------------------------------------------------------- Layout

  private layoutGrid(): void {
    const { blocks, block, road, half } = CITY;
    for (let i = 0; i <= blocks; i++) this.roadCenters.push(-half + road / 2 + i * CITY.pitch);
    for (const x of this.roadCenters) for (const z of this.roadCenters) this.intersections.push(new THREE.Vector3(x, 0, z));
    const mid = Math.floor(blocks / 2);
    for (let ix = 0; ix < blocks; ix++) {
      for (let iz = 0; iz < blocks; iz++) {
        const x0 = this.roadCenters[ix] + road / 2;
        const z0 = this.roadCenters[iz] + road / 2;
        this.blocks.push({ ix, iz, x0, z0, x1: x0 + block, z1: z0 + block, cx: x0 + block / 2, cz: z0 + block / 2, hq: ix === mid && iz === mid });
      }
    }
  }

  private buildGround(): void {
    const s = this.opts.textureSize;
    const a = Tex.asphalt(s);
    const size = 900;
    const rep = size / 9;
    for (const t of [a.map, a.roughnessMap, a.normalMap]) t.repeat.set(rep, rep);
    const mat = new THREE.MeshStandardMaterial({
      map: a.map,
      roughnessMap: a.roughnessMap,
      normalMap: a.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 1,
      metalness: 0,
      envMapIntensity: 1.2,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.name = 'ground';
    this.group.add(ground);
  }

  // ---------------------------------------------------------------- Blöcke

  private buildBlock(b: Block): void {
    const sw = CITY.sidewalk;
    this.sidewalkBucket.box(b.cx, 0, b.cz, CITY.block, CITY.curb, CITY.block, 4);

    const ix0 = b.x0 + sw, iz0 = b.z0 + sw, ix1 = b.x1 - sw, iz1 = b.z1 - sw;
    const iw = ix1 - ix0, id = iz1 - iz0;
    type Lot = { x0: number; z0: number; x1: number; z1: number; hq?: boolean };
    const lots: Lot[] = [];

    if (b.hq) {
      const split = iz0 + id * 0.45;
      lots.push({ x0: ix0, z0: iz0, x1: ix1, z1: split });
      lots.push({ x0: ix0, z0: split, x1: ix1, z1: iz1, hq: true });
    } else {
      const r = this.rng.next();
      if (r < 0.35) {
        const sx = ix0 + iw * this.rng.range(0.4, 0.6);
        const sz = iz0 + id * this.rng.range(0.4, 0.6);
        lots.push({ x0: ix0, z0: iz0, x1: sx, z1: sz }, { x0: sx, z0: iz0, x1: ix1, z1: sz },
          { x0: ix0, z0: sz, x1: sx, z1: iz1 }, { x0: sx, z0: sz, x1: ix1, z1: iz1 });
      } else if (r < 0.6) {
        const sx = ix0 + iw * this.rng.range(0.35, 0.65);
        lots.push({ x0: ix0, z0: iz0, x1: sx, z1: iz1 }, { x0: sx, z0: iz0, x1: ix1, z1: iz1 });
      } else if (r < 0.85) {
        const sz = iz0 + id * this.rng.range(0.4, 0.6);
        const sx = ix0 + iw * this.rng.range(0.4, 0.6);
        lots.push({ x0: ix0, z0: iz0, x1: ix1, z1: sz }, { x0: ix0, z0: sz, x1: sx, z1: iz1 }, { x0: sx, z0: sz, x1: ix1, z1: iz1 });
      } else {
        lots.push({ x0: ix0, z0: iz0, x1: ix1, z1: iz1 });
      }
    }

    // Abstand zum Zentrum → Innenstadt höher
    const distC = Math.hypot(b.cx, b.cz) / CITY.half;
    for (const lot of lots) {
      if (lot.hq) {
        this.buildHQ(lot.x0, lot.z0, lot.x1, lot.z1);
        continue;
      }
      const w = lot.x1 - lot.x0;
      const d = lot.z1 - lot.z0;
      const area = w * d;
      const tall = (1 - distC) * 70 + 14;
      let h = this.rng.range(10, tall) * (area > 900 ? 1.3 : 1);
      if (this.rng.chance(0.12)) h *= 1.8;
      h = Math.max(9, Math.round(h / 3.25) * 3.25 + 4.4);
      const style: Tex.FacadeStyle = h > 55 ? this.rng.pick(['glass', 'glass', 'concrete'] as const) : this.rng.pick(['brick', 'brick', 'concrete', 'stucco', 'glass'] as const);
      this.buildBuilding(lot.x0, lot.z0, lot.x1, lot.z1, h, style, b);
    }

    this.buildStreetFurniture(b);
  }

  private buildBuilding(x0: number, z0: number, x1: number, z1: number, h: number, style: Tex.FacadeStyle, b: Block): void {
    const set = this.facadeSets.get(style)!;
    const fb = this.facadeBuckets.get(style)!;
    const gf = 4.4; // Erdgeschoss-Höhe
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    const uo = this.rng.int(0, 3) * 0.25;
    const vo = 0;

    // Wände: Erdgeschoss mit Läden, darüber Fassade. Reihenfolge: +z, +x, -z, -x
    const faces: [number, number, number, number, number, number][] = [
      [x0, z1, x1, z1, 0, 1], [x1, z1, x1, z0, 1, 0], [x1, z0, x0, z0, 0, -1], [x0, z0, x0, z1, -1, 0],
    ];
    for (const [ax, az, bx, bz, nx, nz] of faces) {
      const store = style !== 'glass' || this.rng.chance(0.5);
      if (store) {
        this.storeBucket.wall(ax, az, bx, bz, 0, gf, this.storeSet.tileWidth, this.storeSet.tileHeight, this.rng.int(0, 1) * 0.5, 0);
        fb.wall(ax, az, bx, bz, gf, h, set.tileWidth, set.tileHeight, uo, vo);
      } else {
        fb.wall(ax, az, bx, bz, 0, h, set.tileWidth, set.tileHeight, uo, vo);
      }
      // Liegt die Wand an der Straße? → Schilder, Markisen
      const onStreet = (nx === 1 && Math.abs(x1 - (b.x1 - CITY.sidewalk)) < 0.1) || (nx === -1 && Math.abs(x0 - (b.x0 + CITY.sidewalk)) < 0.1) ||
        (nz === 1 && Math.abs(z1 - (b.z1 - CITY.sidewalk)) < 0.1) || (nz === -1 && Math.abs(z0 - (b.z0 + CITY.sidewalk)) < 0.1);
      if (onStreet && store) this.decorateStorefront(ax, az, bx, bz, nx, nz, gf);
    }
    // Gesims über dem Erdgeschoss
    this.trimBucket.box(cx, gf - 0.1, cz, w + 0.4, 0.35, d + 0.4, 2);
    // Dach + Brüstung
    this.roofBucket.top(cx, cz, w, d, h, 6);
    const p = 0.35, ph = 0.9;
    this.trimBucket.box(cx, h, z1 - p / 2, w, ph, p, 2);
    this.trimBucket.box(cx, h, z0 + p / 2, w, ph, p, 2);
    this.trimBucket.box(x1 - p / 2, h, cz, p, ph, d - 2 * p, 2);
    this.trimBucket.box(x0 + p / 2, h, cz, p, ph, d - 2 * p, 2);
    // Dachaufbauten
    const n = this.rng.int(1, 4);
    for (let i = 0; i < n; i++) {
      const aw = this.rng.range(1.2, 3), ad = this.rng.range(1.2, 3), ah = this.rng.range(0.8, 2.2);
      const ax = this.rng.range(x0 + aw, x1 - aw), az = this.rng.range(z0 + ad, z1 - ad);
      this.trimBucket.box(ax, h, az, aw, ah, ad, 2);
    }
    if (h > 30 && this.rng.chance(0.6)) {
      const mh = this.rng.range(4, 12);
      this.trimBucket.box(cx, h, cz, 0.25, mh, 0.25, 1);
      this.beacons.push(new THREE.Vector3(cx, h + mh + 0.1, cz));
    }
    if (h > 25 && this.rng.chance(0.18)) this.addBillboard(cx, cz, w, d, h);

    this.collision.add({ minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
    this.buildingBoxes.push(new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, h + 1, z1)));
  }

  private decorateStorefront(ax: number, az: number, bx: number, bz: number, nx: number, nz: number, gf: number): void {
    const len = Math.hypot(bx - ax, bz - az);
    const dirX = (bx - ax) / len, dirZ = (bz - az) / len;
    const rot = Math.atan2(nx, nz);
    // Neonschild flach über dem Laden
    if (this.rng.chance(0.7)) {
      const t = this.rng.range(0.25, 0.75);
      const sw = Math.min(len * 0.6, this.rng.range(3, 5.5));
      const text = this.rng.pick(SIGN_TEXTS);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw / 4), this.signMaterial(text, this.rng.pick(NEON_COLORS)));
      sign.position.set(ax + dirX * len * t + nx * 0.08, gf + 0.9, az + dirZ * len * t + nz * 0.08);
      sign.rotation.y = rot;
      this.group.add(sign);
    }
    // Senkrechtes Ausleger-Schild
    if (this.rng.chance(0.35)) {
      const t = this.rng.range(0.15, 0.85);
      const text = this.rng.pick(SIGN_TEXTS);
      const mat = this.signMaterial(text, this.rng.pick(NEON_COLORS), this.rng.chance(0.4));
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4, 1), mat);
      sign.position.set(ax + dirX * len * t + nx * 0.75, gf + 3.6, az + dirZ * len * t + nz * 0.75);
      sign.rotation.set(0, rot + Math.PI / 2, Math.PI / 2);
      this.group.add(sign);
      // dunkler Kasten dahinter
      this.trimBucket.box(sign.position.x - nx * 0.05, gf + 1.5, sign.position.z - nz * 0.05, nx !== 0 ? 1.3 : 0.12, 4.2, nz !== 0 ? 1.3 : 0.12, 1);
    }
    // Markise
    if (this.rng.chance(0.35)) {
      const t = this.rng.range(0.3, 0.7);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(ax + dirX * len * t + nx * 0.7, gf - 0.9, az + dirZ * len * t + nz * 0.7),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, rot, 0, 'YXZ')),
        new THREE.Vector3(Math.min(len * 0.45, 5), 0.06, 1.6),
      );
      this.awnings.push({ m, c: new THREE.Color(this.rng.pick(['#7a1020', '#0f4a3a', '#1c2f6b', '#6b4a10', '#222'])) });
    }
  }

  private signMaterial(text: string, color: string, flicker = false): THREE.MeshBasicMaterial {
    const key = `${text}|${color}`;
    let mat = this.signCache.get(key);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        map: Tex.neonSign(text, color),
        color: new THREE.Color(6, 6, 6),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: true,
      });
      this.signCache.set(key, mat);
    }
    if (flicker) {
      const m = mat.clone();
      this.flickerSigns.push({ mat: m, base: m.color.clone(), phase: this.rng.range(0, 100) });
      return m;
    }
    return mat;
  }

  private addBillboard(cx: number, cz: number, w: number, d: number, h: number): void {
    const bw = Math.min(w, 14), bh = bw * 0.35;
    const alongX = w >= d;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(alongX ? bw + 0.4 : 0.3, bh + 0.4, alongX ? 0.3 : bw + 0.4),
      new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.6, metalness: 0.5 }));
    frame.position.set(cx, h + 3 + bh / 2, cz);
    this.group.add(frame);
    const text = this.rng.pick(['CREW EMPIRE', 'NEON NIGHTS', 'GOLD RUSH', 'KINGS', 'NIGHT CITY FM']);
    const mat = this.signMaterial(text, this.rng.pick(NEON_COLORS));
    for (const side of [1, -1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), mat);
      p.position.copy(frame.position);
      if (alongX) {
        p.position.z += side * 0.17;
        p.rotation.y = side > 0 ? 0 : Math.PI;
      } else {
        p.position.x += side * 0.17;
        p.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      }
      this.group.add(p);
    }
    this.trimBucket.box(cx, h, cz, 0.3, 3, 0.3, 1);
  }

  private buildHQ(x0: number, z0: number, x1: number, z1: number): void {
    const h = 10.9;
    const set = this.facadeSets.get('brick')!;
    const fb = this.facadeBuckets.get('brick')!;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    fb.wall(x0, z1, x1, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x1, z1, x1, z0, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x1, z0, x0, z0, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x0, z0, x0, z1, 0, h, set.tileWidth, set.tileHeight);
    this.roofBucket.top(cx, cz, w, d, h, 6);
    this.trimBucket.box(cx, h, cz, w + 0.4, 0.8, d + 0.4, 2);
    this.collision.add({ minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
    this.buildingBoxes.push(new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, h + 1, z1)));

    // Garagentor mit Riffelblech-Optik
    const doorMat = new THREE.MeshStandardMaterial({ color: '#2a2c30', metalness: 0.85, roughness: 0.35 });
    const door = new THREE.Mesh(new THREE.BoxGeometry(7, 4.2, 0.2), doorMat);
    door.position.set(cx - 5, 2.1, z1 + 0.05);
    door.castShadow = true;
    this.group.add(door);
    for (let i = 0; i < 14; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(7, 0.05, 0.08), doorMat);
      rib.position.set(cx - 5, 0.2 + i * 0.29, z1 + 0.17);
      this.group.add(rib);
    }
    // Eingangstür mit warmem Licht
    const entry = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.5, 0.7) }));
    entry.position.set(cx + 4, 1.3, z1 + 0.02);
    this.group.add(entry);
    // Großes Neonschild
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.25), this.signMaterial('CREW HQ', '#ffc23d'));
    sign.position.set(cx, 6.2, z1 + 0.1);
    this.group.add(sign);
    this.lamps.push(new THREE.Vector3(cx, 5.5, z1 + 2.5));

    this.hqRecruitPoint.set(cx + 4, CITY.curb, z1 + 1.8);
    this.spawnPoint.set(cx, 0, z1 + CITY.sidewalk + 3);
  }

  // ---------------------------------------------------------------- Straßenmöbel

  private buildStreetFurniture(b: Block): void {
    // 4 Kanten, jeweils mit Richtung nach außen (zur Straße)
    const edges: { ax: number; az: number; bx: number; bz: number; ox: number; oz: number }[] = [
      { ax: b.x0, az: b.z1, bx: b.x1, bz: b.z1, ox: 0, oz: 1 },
      { ax: b.x1, az: b.z1, bx: b.x1, bz: b.z0, ox: 1, oz: 0 },
      { ax: b.x1, az: b.z0, bx: b.x0, bz: b.z0, ox: 0, oz: -1 },
      { ax: b.x0, az: b.z0, bx: b.x0, bz: b.z1, ox: -1, oz: 0 },
    ];
    edges.forEach((e, ei) => {
      const len = Math.hypot(e.bx - e.ax, e.bz - e.az);
      const dx = (e.bx - e.ax) / len, dz = (e.bz - e.az) / len;
      const rotOut = Math.atan2(e.ox, e.oz);
      // Laternen
      const ts = ei % 2 === 0 ? [0.22, 0.72] : [0.3, 0.8];
      for (const t of ts) {
        const px = e.ax + dx * len * t - e.ox * 0.6;
        const pz = e.az + dz * len * t - e.oz * 0.6;
        this.lampMatrices.push(new THREE.Matrix4().compose(new THREE.Vector3(px, CITY.curb, pz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotOut), new THREE.Vector3(1, 1, 1)));
        this.lamps.push(new THREE.Vector3(px + e.ox * 1.75, 7.3, pz + e.oz * 1.75));
        this.collision.add({ minX: px - 0.18, minZ: pz - 0.18, maxX: px + 0.18, maxZ: pz + 0.18 });
      }
      // Parkende Autos auf der Straße
      for (let s = 6; s < len - 6; s += 6.2) {
        if (!this.rng.chance(0.38)) continue;
        if (b.hq && e.oz === 1) continue; // vor dem HQ frei lassen
        const cx = e.ax + dx * s + e.ox * 1.4;
        const cz = e.az + dz * s + e.oz * 1.4;
        const yaw = Math.atan2(dx, dz) + (this.rng.chance(0.5) ? Math.PI : 0);
        this.carMatrices.push(new THREE.Matrix4().compose(new THREE.Vector3(cx, 0, cz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)));
        this.carColors.push(new THREE.Color(this.rng.pick(CAR_COLORS)));
        const hx = Math.abs(dx) > 0.5 ? 2.3 : 1.0, hz = Math.abs(dx) > 0.5 ? 1.0 : 2.3;
        this.collision.add({ minX: cx - hx, minZ: cz - hz, maxX: cx + hx, maxZ: cz + hz });
      }
      // Müllcontainer und Säcke an der Hauswand
      if (!b.hq && this.rng.chance(0.4)) {
        const t = this.rng.range(0.15, 0.85);
        const px = e.ax + dx * len * t - e.ox * (CITY.sidewalk - 0.8);
        const pz = e.az + dz * len * t - e.oz * (CITY.sidewalk - 0.8);
        this.dumpsters.push(new THREE.Matrix4().compose(new THREE.Vector3(px, CITY.curb, pz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotOut), new THREE.Vector3(1, 1, 1)));
        const hx = Math.abs(e.ox) > 0 ? 0.65 : 1.0, hz = Math.abs(e.ox) > 0 ? 1.0 : 0.65;
        this.collision.add({ minX: px - hx, minZ: pz - hz, maxX: px + hx, maxZ: pz + hz });
        for (let k = 0; k < this.rng.int(2, 5); k++) {
          const off = this.rng.range(1.2, 2.6) * (this.rng.chance(0.5) ? 1 : -1);
          const s = this.rng.range(0.35, 0.55);
          this.bags.push(new THREE.Matrix4().compose(
            new THREE.Vector3(px + dx * off + this.rng.range(-0.3, 0.3), CITY.curb + s * 0.6, pz + dz * off + this.rng.range(-0.3, 0.3)),
            new THREE.Quaternion().setFromEuler(new THREE.Euler(this.rng.range(-0.3, 0.3), this.rng.range(0, 6), 0)),
            new THREE.Vector3(s, s * 0.8, s * 1.1),
          ));
        }
      }
    });
  }

  private buildRoadMarkings(): void {
    const { road, half } = CITY;
    const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    const rc = this.roadCenters;
    // Mittellinien (gestrichelt) und Zebrastreifen
    for (const c of rc) {
      for (let i = 0; i < rc.length - 1; i++) {
        const a = rc[i] + road / 2 + 5, b = rc[i + 1] - road / 2 - 5;
        for (let s = a; s < b; s += 6) {
          const len = Math.min(3, b - s);
          this.markingsYellow.push(new THREE.Matrix4().compose(new THREE.Vector3(c, 0.012, s + len / 2), flat, new THREE.Vector3(0.18, len, 1)));
          this.markingsYellow.push(new THREE.Matrix4().compose(new THREE.Vector3(s + len / 2, 0.012, c), flat, new THREE.Vector3(len, 0.18, 1)));
        }
      }
      // Randlinien
      for (const side of [-1, 1]) {
        const off = c + side * (road / 2 - 0.5);
        for (let i = 0; i < rc.length - 1; i++) {
          const a = rc[i] + road / 2 + 3.5, b = rc[i + 1] - road / 2 - 3.5;
          const len = b - a;
          this.markingsWhite.push(new THREE.Matrix4().compose(new THREE.Vector3(off, 0.011, a + len / 2), flat, new THREE.Vector3(0.12, len, 1)));
          this.markingsWhite.push(new THREE.Matrix4().compose(new THREE.Vector3(a + len / 2, 0.011, off), flat, new THREE.Vector3(len, 0.12, 1)));
        }
      }
    }
    for (const p of this.intersections) {
      for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const cxp = p.x + ox * (road / 2 + 1.8), czp = p.z + oz * (road / 2 + 1.8);
        if (Math.abs(cxp) > half || Math.abs(czp) > half) continue;
        for (let k = -road / 2 + 1; k <= road / 2 - 1; k += 1.1) {
          const x = ox !== 0 ? cxp : p.x + k;
          const z = oz !== 0 ? czp : p.z + k;
          const sx = ox !== 0 ? 2.6 : 0.55;
          const sy = ox !== 0 ? 0.55 : 2.6;
          this.markingsWhite.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.013, z), flat, new THREE.Vector3(sx, sy, 1)));
        }
      }
    }
  }

  /** Ferne Hochhäuser rund um die spielbare Stadt (Tiefe & Lichtermeer). */
  private buildSkyline(): void {
    const minR = CITY.half + 35;
    for (let i = 0; i < 140; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(minR, minR + 220);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const w = this.rng.range(14, 34), d = this.rng.range(14, 34);
      const h = this.rng.range(25, 140) * (r < minR + 60 ? 0.7 : 1);
      const style = this.rng.pick(['glass', 'concrete', 'brick', 'glass'] as const);
      const set = this.facadeSets.get(style)!;
      const fb = this.facadeBuckets.get(style)!;
      const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
      fb.wall(x0, z1, x1, z1, 0, h, set.tileWidth, set.tileHeight);
      fb.wall(x1, z1, x1, z0, 0, h, set.tileWidth, set.tileHeight);
      fb.wall(x1, z0, x0, z0, 0, h, set.tileWidth, set.tileHeight);
      fb.wall(x0, z0, x0, z1, 0, h, set.tileWidth, set.tileHeight);
      this.roofBucket.top(x, z, w, d, h, 6);
      if (h > 80 && this.rng.chance(0.5)) this.beacons.push(new THREE.Vector3(x, h + 0.5, z));
    }
  }

  // ---------------------------------------------------------------- Meshes erzeugen

  private finalizeBuildings(): void {
    for (const [style, bucket] of this.facadeBuckets) {
      if (bucket.empty) continue;
      const set = this.facadeSets.get(style)!;
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(1, 1, 1),
        emissiveIntensity: 1.15,
        roughnessMap: set.roughnessMap,
        normalMap: set.normalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: 1,
        metalness: style === 'glass' ? 0.4 : 0,
        envMapIntensity: style === 'glass' ? 1.6 : 0.6,
      });
      this.addMesh(bucket.build(), mat, true, true, `facade-${style}`);
    }
    const st = this.storeSet;
    this.addMesh(this.storeBucket.build(), new THREE.MeshStandardMaterial({
      map: st.map, emissiveMap: st.emissiveMap, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1.25,
      roughnessMap: st.roughnessMap, roughness: 1, metalness: 0.1,
    }), false, true, 'storefronts');

    const r = Tex.roof(Math.max(256, this.opts.textureSize / 2));
    this.addMesh(this.roofBucket.build(), new THREE.MeshStandardMaterial({ map: r.map, roughnessMap: r.roughnessMap, normalMap: r.normalMap, roughness: 1 }), false, true, 'roofs');
    this.addMesh(this.trimBucket.build(), new THREE.MeshStandardMaterial({ color: '#4a4846', roughness: 0.85, metalness: 0.05 }), true, true, 'trim');

    const pv = Tex.pavement(Math.max(256, this.opts.textureSize / 2));
    this.addMesh(this.sidewalkBucket.build(), new THREE.MeshStandardMaterial({
      map: pv.map, roughnessMap: pv.roughnessMap, normalMap: pv.normalMap, roughness: 1, envMapIntensity: 1.2,
    }), false, true, 'sidewalks');

    // Fahrbahnmarkierungen
    const markGeo = new THREE.PlaneGeometry(1, 1);
    const markMat = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.addInstanced(markGeo, markMat('#cfcabd'), this.markingsWhite, false, true);
    this.addInstanced(markGeo, markMat('#d4a52c'), this.markingsYellow, false, true);

    // Markisen
    if (this.awnings.length) {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.9 }), this.awnings.length);
      this.awnings.forEach((a, i) => { im.setMatrixAt(i, a.m); im.setColorAt(i, a.c); });
      im.castShadow = true;
      im.receiveShadow = true;
      this.group.add(im);
    }
    // Blinkende Warnlichter auf den Dächern
    this.beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.1, 0.1) });
    const bm = this.beacons.map((p) => new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
    this.addInstanced(new THREE.SphereGeometry(0.35, 8, 6), this.beaconMat, bm, false, false);
  }

  private finalizeLamps(): void {
    const metal = new THREE.MeshStandardMaterial({ color: '#2b2e33', metalness: 0.8, roughness: 0.4 });
    const pole = new THREE.CylinderGeometry(0.08, 0.13, 7.4, 12).translate(0, 3.7, 0);
    const arm = new THREE.BoxGeometry(0.09, 0.09, 1.9).translate(0, 7.3, 0.9);
    const head = new THREE.BoxGeometry(0.38, 0.16, 0.7).translate(0, 7.28, 1.75);
    const base = new THREE.CylinderGeometry(0.2, 0.24, 0.5, 12).translate(0, 0.25, 0);
    const lampGeo = mergeGeometries([pole, arm, head, base])!;
    this.addInstanced(lampGeo, metal, this.lampMatrices, true, false);

    const bulb = new THREE.PlaneGeometry(0.3, 0.6).rotateX(Math.PI / 2).translate(0, 7.19, 1.75);
    this.addInstanced(bulb, new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 5.4, 2.6), side: THREE.DoubleSide }), this.lampMatrices, false, false);

    // Lichtfleck am Boden (additiv) – sieht aus wie echtes Licht, kostet fast nichts
    const pool = new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2).translate(0, 0.02, 1.75);
    const poolMat = new THREE.MeshBasicMaterial({
      map: Tex.radialGlow(128, 'rgba(255,170,90,1)', 'rgba(255,140,60,0)'),
      color: new THREE.Color(0.55, 0.45, 0.36),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.addInstanced(pool, poolMat, this.lampMatrices, false, false);

    // Volumetrischer Lichtkegel (Fake): weicher Kegel, der nach unten ausblendet
    const cone = new THREE.ConeGeometry(2.6, 7.1, 24, 1, true).translate(0, 7.15 - 3.55, 1.75);
    const coneMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(1.0, 0.62, 0.32) }, uStrength: { value: 0.22 } },
      vertexShader: /* glsl */ `
        varying float vH; varying vec3 vN; varying vec3 vV;
        void main() {
          vec4 p = vec4(position, 1.0);
          vec3 n = normal;
          #ifdef USE_INSTANCING
            p = instanceMatrix * p;
            n = mat3(instanceMatrix) * n;
          #endif
          vH = uv.y;
          vec4 mv = modelViewMatrix * p;
          vN = normalize(normalMatrix * n);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uStrength;
        varying float vH; varying vec3 vN; varying vec3 vV;
        void main() {
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.5);
          float a = edge * pow(vH, 1.6) * uStrength;
          gl_FragColor = vec4(uColor * a, a);
        }`,
    });
    this.addInstanced(cone, coneMat, this.lampMatrices, false, false);
  }

  private finalizeCars(): void {
    if (!this.carMatrices.length) return;
    const paint = new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: 0.6, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.5 });
    const glass = new THREE.MeshPhysicalMaterial({ color: '#0a0d12', metalness: 0.2, roughness: 0.05, envMapIntensity: 2 });
    const rubber = new THREE.MeshStandardMaterial({ color: '#0b0b0b', roughness: 0.85 });
    const chrome = new THREE.MeshStandardMaterial({ color: '#c8c8cc', metalness: 1, roughness: 0.18 });
    const head = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.6, 1.4) });
    const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.05, 0.05) });

    const body = new RoundedBoxGeometry(1.9, 0.62, 4.5, 4, 0.2).translate(0, 0.66, 0);
    const cabin = new RoundedBoxGeometry(1.66, 0.6, 2.4, 4, 0.22).translate(0, 1.18, -0.25);
    const wheels: THREE.BufferGeometry[] = [];
    const rims: THREE.BufferGeometry[] = [];
    for (const sx of [-0.88, 0.88]) {
      for (const sz of [-1.42, 1.42]) {
        wheels.push(new THREE.CylinderGeometry(0.36, 0.36, 0.26, 24).rotateZ(Math.PI / 2).translate(sx, 0.36, sz));
        rims.push(new THREE.CylinderGeometry(0.2, 0.2, 0.28, 16).rotateZ(Math.PI / 2).translate(sx, 0.36, sz));
      }
    }
    const lightsF = mergeGeometries([
      new THREE.BoxGeometry(0.42, 0.12, 0.06).translate(-0.6, 0.78, 2.25),
      new THREE.BoxGeometry(0.42, 0.12, 0.06).translate(0.6, 0.78, 2.25),
    ])!;
    const lightsR = mergeGeometries([
      new THREE.BoxGeometry(0.46, 0.1, 0.06).translate(-0.6, 0.82, -2.25),
      new THREE.BoxGeometry(0.46, 0.1, 0.06).translate(0.6, 0.82, -2.25),
    ])!;

    const bodyMesh = this.addInstanced(body, paint, this.carMatrices, true, true);
    this.carColors.forEach((c, i) => bodyMesh.setColorAt(i, c));
    this.addInstanced(cabin, glass, this.carMatrices, true, false);
    this.addInstanced(mergeGeometries(wheels)!, rubber, this.carMatrices, true, false);
    this.addInstanced(mergeGeometries(rims)!, chrome, this.carMatrices, false, false);
    this.addInstanced(lightsF, head, this.carMatrices, false, false);
    this.addInstanced(lightsR, tail, this.carMatrices, false, false);
  }

  private finalizeProps(): void {
    if (this.dumpsters.length) {
      const g = mergeGeometries([
        new THREE.BoxGeometry(1.9, 1.15, 1.2).translate(0, 0.6, 0),
        new THREE.BoxGeometry(2.0, 0.08, 1.3).rotateX(-0.12).translate(0, 1.24, 0),
      ])!;
      this.addInstanced(g, new THREE.MeshStandardMaterial({ color: '#1e3a2a', metalness: 0.6, roughness: 0.55 }), this.dumpsters, true, true);
    }
    if (this.bags.length) {
      this.addInstanced(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshPhysicalMaterial({ color: '#0d0d0f', roughness: 0.25, clearcoat: 0.6 }), this.bags, true, true);
    }
  }

  private addMesh(g: THREE.BufferGeometry, m: THREE.Material, cast: boolean, receive: boolean, name: string): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.name = name;
    this.group.add(mesh);
    return mesh;
  }

  private addInstanced(g: THREE.BufferGeometry, m: THREE.Material, mats: THREE.Matrix4[], cast: boolean, receive: boolean): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(g, m, Math.max(1, mats.length));
    im.count = mats.length;
    mats.forEach((mt, i) => im.setMatrixAt(i, mt));
    im.castShadow = cast;
    im.receiveShadow = receive;
    im.computeBoundingSphere();
    this.group.add(im);
    return im;
  }
}
