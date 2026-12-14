// Prozedurale Küstenstadt „Solara Bay“: Straßenraster, pastellfarbene Art-déco-Häuser am Strand,
// Glastürme in Downtown, Läden mit Neonschildern, Laternen, Palmen, Strand und Skyline.
// Alles wird in wenige große Geometrien zusammengefasst (Instancing + Merging) → wenige Draw Calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Random } from '../core/Random';
import { CollisionWorld } from './Collision';
import { GeometryBucket } from './GeometryBucket';
import * as Tex from './Textures';
import { addDetail, antiTile, photoPbr, photoPbrRepeat } from './Assets';
import { addPropInstances, propParts } from './Props';
import { FacadeDetails } from './Facades';
import { addInteriors, INTERIOR_UNIFORMS } from './WindowInteriors';
import { buildEntrance, buildGarageDoor } from './Entrances';
import { DoorIndex, hashStr, robRoom, roomName, shopRoom, type BuildingDoor, type RoomStyle, type RoomType } from './Doors';
import { TrafficSignals, type Light } from './TrafficLights';
import { DIRS, RoadGraph, type Dir } from './RoadGraph';
import { RoadMask, SOLARA_I0, SOLARA_K0, townOfPoint, WORLD, XS, ZS } from './WorldMap';
import { Towns, type ServiceKind } from './Towns';
import { StreetProps } from './StreetProps';
import { BeachProps } from './BeachProps';
import { buildFishMarket, buildJetty, buildYard, JETTY, JETTY_Y } from './WorkSites';

export const CITY = {
  blocks: 5,
  block: 44,
  road: 14,
  sidewalk: 3.5,
  curb: 0.18,
  /** x-Koordinate der Wasserlinie (Strand im Osten) */
  shore: 200,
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
  police: boolean;
  tuning: boolean;
  hospital: boolean;
  jobcenter: boolean;
}

/** Kaufbare Wohnung: Tür in der Stadt + Innenraum-Stufe */
export interface PropertyDef {
  id: string;
  name: string;
  price: number;
  /** 0 = Motel … 3 = Penthouse (bestimmt Größe/Einrichtung des Innenraums) */
  tier: number;
  /** Punkt vor der Tür auf dem Gehweg */
  door: THREE.Vector3;
  /** Blickrichtung aus der Tür heraus (zur Straße) */
  heading: number;
}

/** Wohnungen: Block, Kante (0 = Süd, 1 = Ost), Stufe */
const PROPERTY_SPOTS: { id: string; name: string; price: number; tier: number; ix: number; iz: number; edge: 0 | 1; sign: string; color: string }[] = [
  { id: 'motel', name: 'Motel Palmera, Zimmer 7', price: 3000, tier: 0, ix: 0, iz: 4, edge: 0, sign: 'MOTEL', color: '#ff3fb4' },
  { id: 'midtown', name: 'Apartment Midtown', price: 9000, tier: 1, ix: 3, iz: 3, edge: 0, sign: 'APARTMENTS', color: '#ffcf3f' },
  { id: 'loft', name: 'Strandloft Ocean Drive', price: 24000, tier: 2, ix: 4, iz: 2, edge: 1, sign: 'LOFTS', color: '#38e8ff' },
  { id: 'penthouse', name: 'Penthouse Skyline', price: 60000, tier: 3, ix: 1, iz: 2, edge: 0, sign: 'PENTHOUSE', color: '#ffc23d' },
];

export interface ParkingSpot {
  position: THREE.Vector3;
  heading: number;
}

// Solara-Bay-Palette: sonnengebleichte, aber kräftige Küstenfarben (Flamingo, Mint, Lagune, Pfirsich …)
const PASTELS = ['#ff9fb8', '#86e3c8', '#ffbf8c', '#8fd0f5', '#ffe39a', '#c7a8f2', '#ff9f8a', '#a6f0d0', '#f7efe0', '#7fd6e0', '#ffc2d6', '#b8e86e'];
/** Helle Putzfarben für Betonbauten (statt grau) */
const SANDS = ['#f3e7d3', '#efe2cf', '#e8e2d8', '#f5dcc6', '#e6ecef'];
/** Farben für Neonröhren an Dachkanten, Hotel-Schildern und Glastürmen */
const TUBES = ['#ff3fb4', '#38e8ff', '#ff9a3c', '#b56bff', '#5dffb0', '#ff5f6d', '#ffe14d'];
/** Erfundene Hotel- und Häusernamen für die senkrechten Art-déco-Schilder */
const HOTEL_NAMES = ['SOLARA', 'AZURINE', 'PALMIRA', 'CORALINE', 'MIRADOR', 'SEABREEZE', 'NOVELLA', 'ORCHID', 'LAGUNA', 'VELVET', 'BAYVIEW', 'MARINA', 'LUMINA', 'COPACOVE', 'ESMERAL', 'TROPICANA'];
const TRIM_DARK = new THREE.Color('#4a4846');
const TRIM_WHITE = new THREE.Color('#f6f2ea');

export interface CityOptions {
  textureSize: number;
  seed?: number;
  /** schwache Geräte: weniger Fassadendetails */
  lite?: boolean;
}

const SIGN_TEXTS = ['BAR', 'KIOSK', '24/7', 'DÖNER', 'CLUB', 'MOTEL', 'PIZZA', 'GARAGE', 'NAILS', 'TATTOO', 'PFANDHAUS', 'LOUNGE', 'SPÄTI', 'BILLARD', 'NOODLES', 'CASINO'];
/** Läden, die man überfallen kann (eigene Namen, Neonschild über der Tür) */
const ROB_SHOPS: { name: string; sign: string; color: string; loot: [number, number] }[] = [
  { name: 'Quickstop 24/7', sign: 'QUICKSTOP', color: '#38e8ff', loot: [280, 520] },
  { name: 'Bay Liquor', sign: 'LIQUOR', color: '#ff3fb4', loot: [350, 650] },
  { name: 'Coral Juwelier', sign: 'JUWELIER', color: '#ffcf3f', loot: [700, 1300] },
  { name: 'Sunset Markt', sign: 'MARKT 24/7', color: '#7dff6a', loot: [250, 480] },
  { name: 'Pier Pfandhaus', sign: 'PFANDHAUS', color: '#ff8a2a', loot: [450, 850] },
  { name: 'Palmen-Späti', sign: 'SPÄTI', color: '#b56bff', loot: [220, 420] },
  { name: 'Neon Elektro', sign: 'ELEKTRO', color: '#38e8ff', loot: [500, 950] },
  { name: 'Marina Tankshop', sign: 'TANKSHOP', color: '#ff5a3c', loot: [300, 560] },
];

/** Anlaufstelle: Revier, Arzt, Arbeitsamt, Waffenladen, Werkstatt – in Solara Bay und in den Kleinstädten */
export interface Service {
  kind: ServiceKind;
  town: string;
  name: string;
  /** Punkt vor der Tür (bzw. Mitte der Werkstatthalle) */
  pos: THREE.Vector3;
  /** Blickrichtung beim Hinausgehen */
  heading: number;
}

/** Platz für Stadtleben: Bank (2 Sitze), Haltestelle (Wartende), Plauder-Ecke, Straßencafé-Tisch */
export interface HangSpot {
  x: number; z: number; y: number;
  /** Blickrichtung (Sitzende/Wartende) */
  yaw: number;
  kind: 'bench' | 'wait' | 'chat' | 'cafe';
}

export interface RobSpot {
  id: string;
  name: string;
  /** Punkt vor der Ladentür (Gehweg) */
  x: number;
  z: number;
  /** Fassaden-Normale (zeigt auf die Straße) */
  nx: number;
  nz: number;
  loot: [number, number];
  /** Bank: Tresor statt Kasse – dauert länger, mehrere Spieler können helfen */
  bank?: boolean;
}

const NEON_COLORS = ['#ff3fb4', '#38e8ff', '#ffcf3f', '#7dff6a', '#ff5a3c', '#b56bff', '#ff8a2a'];

const Y_AXIS = new THREE.Vector3(0, 1, 0);
function placeYawM(x: number, y: number, z: number, yaw: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y_AXIS, yaw), new THREE.Vector3(1, 1, 1));
}

export class City {
  readonly group = new THREE.Group();
  readonly collision = new CollisionWorld();
  readonly blocks: Block[] = [];
  readonly roadCenters: number[] = [];
  readonly intersections: THREE.Vector3[] = [];
  /** Position der Laternenköpfe – die dynamischen Lichter wandern dorthin. */
  readonly lamps: THREE.Vector3[] = [];
  readonly hqRecruitPoint = new THREE.Vector3();
  /** Läden für Überfälle (bei allen Spielern gleich: feste Stadt-Saat, feste Auswahl) */
  readonly robSpots: RobSpot[] = [];
  private storeCands: { x: number; z: number; nx: number; nz: number; gf: number; len: number }[] = [];
  private reserved: { x: number; z: number }[] = [];
  readonly spawnPoint = new THREE.Vector3();
  /** Vor der Polizeiwache (hier landet man nach einer Festnahme) */
  readonly policePoint = new THREE.Vector3();
  /** Vor dem Eingang des Krankenhauses (Notaufnahme) */
  readonly hospitalPoint = new THREE.Vector3();
  /** Vor dem Eingang des Jobcenters */
  readonly jobcenterPoint = new THREE.Vector3();
  /** Waffenladen: Punkt vor der Tür (Gehweg) und Fassaden-Normale */
  readonly gunShopPoint = new THREE.Vector3();
  gunShopNormal = { x: 0, z: 1 };
  /** Ladezone vor dem Betriebshof (auf der Straße): hier starten und enden Touren */
  readonly depotPoint = new THREE.Vector3();
  readonly depotHeading = -Math.PI / 2;
  /** Haltepunkte der Bushaltestellen (auf der Fahrbahn vor dem Wartehäuschen) */
  readonly busStopSpots: { x: number; z: number; heading: number }[] = [];
  /** Plätze, an denen Leute sitzen, warten oder plaudern */
  readonly hangSpots: HangSpot[] = [];
  /** Standpunkte vor den Müllcontainern (Gehweg) */
  readonly dumpsterSpots: THREE.Vector3[] = [];
  /** Angelplätze: Ende der Stege (Blick aufs Meer = +x) */
  readonly fishSpots: THREE.Vector3[] = [];
  /** vor der Theke des Fischmarkts */
  readonly fishMarketPoint = new THREE.Vector3();
  /** begehbarer Bereich der Arrestzelle (x0, z0, x1, z1) */
  readonly jail = new THREE.Vector4();
  readonly parkingSpots: ParkingSpot[] = [];
  /** Positionen für Palmen (werden von Palms.ts instanziert) */
  readonly palmSpots: { x: number; y: number; z: number; s: number }[] = [];
  /** Gebäude als 3D-Boxen – für die Kamera-Kollision. */
  readonly buildingBoxes: THREE.Box3[] = [];
  /** Tuning-Werkstatt: Mitte der Halle (hier hält man zum Tunen) */
  readonly tuningPoint = new THREE.Vector3();
  readonly properties: PropertyDef[] = [];
  /** alle Anlaufstellen (Solara Bay zuerst) */
  readonly services: Service[] = [];
  /** Haltepunkte an Zapfsäulen */
  readonly pumps: { x: number; z: number; station: string }[] = [];
  /** Ampeln aller Kreuzungen (Phasen + Modelle) */
  signals!: TrafficSignals;
  /** Straßen im ganzen Land (Städte + Landstraßen) */
  readonly roadMask = new RoadMask();
  /** Straßennetz des ganzen Landes (großes Raster, Solara Bay ab Linie SOLARA_I0/K0) */
  readonly net = new RoadGraph(XS, 2.6, 9, ZS, this.roadMask);
  /** Palmvale, Sierra Rosa, Landstraßen, Gelände */
  towns!: Towns;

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
  /** Neonröhren (eine Geometrie, leuchtet nachts) */
  private neonBucket = new GeometryBucket();
  private neonMat: THREE.MeshBasicMaterial | null = null;
  /** eigener Zufall für Art-déco-Schmuck – ändert das Stadtlayout nicht */
  private artRng = new Random(9090);
  private groundMat!: THREE.MeshStandardMaterial;
  private sidewalkMat: THREE.MeshStandardMaterial | null = null;
  private sidewalkBucket = new GeometryBucket();
  private facadeSets = new Map<Tex.FacadeStyle, Tex.FacadeSet>();
  private storeSet: Tex.FacadeSet;

  // Instanz-Listen
  private lampMatrices: THREE.Matrix4[] = [];
  private umbrellas: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  private loungers: THREE.Matrix4[] = [];
  // Materialien, die sich mit der Tageszeit ändern
  private facadeMats: THREE.MeshStandardMaterial[] = [];
  private storeMat!: THREE.MeshStandardMaterial;
  private bulbMat!: THREE.MeshBasicMaterial;
  private poolMat!: THREE.MeshBasicMaterial;
  private coneMat!: THREE.ShaderMaterial;
  /** Glastüren und Tore mit Licht dahinter */
  private doorMats: THREE.MeshStandardMaterial[] = [];
  private night = 1;
  private dumpsters: THREE.Matrix4[] = [];
  private bags: { x: number; z: number; s: number; yaw: number }[] = [];
  /** echte Straßenmöbel (Poly Haven) */
  private furniture: Record<'bench' | 'hydrant' | 'trashcan' | 'trashcanRusty' | 'utilityBox', THREE.Matrix4[]> = { bench: [], hydrant: [], trashcan: [], trashcanRusty: [], utilityBox: [] };
  private beacons: THREE.Vector3[] = [];
  /** Fassaden- und Dachdetails (eigener Zufall, damit das Stadtlayout gleich bleibt) */
  private details: FacadeDetails;
  private detailRng = new Random(4711);
  private street = new StreetProps();
  private beach = new BeachProps();
  /** eigener Zufall für Straßendetails – ändert das Stadtlayout nicht */
  private streetRng = new Random(2024);
  private meterCands: { x: number; z: number; yaw: number }[] = [];
  private lite: boolean;
  private markingsWhite: THREE.Matrix4[] = [];
  private markingsYellow: THREE.Matrix4[] = [];

  constructor(opts: CityOptions) {
    this.rng = new Random(opts.seed ?? 1337);
    this.lite = opts.lite ?? false;
    this.details = new FacadeDetails(CITY.half + 40, this.lite, (b) => this.collision.add(b));
    const s = opts.textureSize;
    const styles: Tex.FacadeStyle[] = ['brick', 'concrete', 'glass', 'stucco', 'deco'];
    styles.forEach((st, i) => {
      this.facadeSets.set(st, Tex.facade(st, s, 100 + i));
      this.facadeBuckets.set(st, new GeometryBucket());
    });
    this.storeSet = Tex.storefront(Math.max(256, s / 2));
    this.trimBucket.setColor(TRIM_DARK);

    this.layoutGrid();
    this.signals = new TrafficSignals({
      centers: this.roadCenters, road: CITY.road, curb: CITY.curb, lite: this.lite,
      minX: -CITY.half, maxX: CITY.half + 6, minZ: -CITY.half, maxZ: CITY.half,
      entry: (i, k, d) => this.roadMask.has(i + SOLARA_I0 - DIRS[d][0], k + SOLARA_K0 - DIRS[d][1], d),
    }, this.collision);
    this.group.add(this.signals.group);
    this.buildGround();
    for (const b of this.blocks) this.buildBlock(b);
    this.buildPropertyDoors();
    this.buildRobSpots();
    this.buildStreetExtras();
    this.buildRoadMarkings();
    this.buildBeach();
    this.buildTowns();
    this.services.unshift(
      { kind: 'police', town: 'solara', name: 'Polizeirevier Solara Bay', pos: this.policePoint, heading: 0 },
      { kind: 'hospital', town: 'solara', name: 'St. Solara Klinik', pos: this.hospitalPoint, heading: 0 },
      { kind: 'jobcenter', town: 'solara', name: 'Jobcenter Solara Bay', pos: this.jobcenterPoint, heading: 0 },
      { kind: 'gun', town: 'solara', name: 'Waffenladen Solara Bay', pos: this.gunShopPoint, heading: Math.atan2(this.gunShopNormal.x, this.gunShopNormal.z) },
      { kind: 'tuning', town: 'solara', name: 'Neon Motors Tuning', pos: this.tuningPoint, heading: 0 },
    );
    this.buildDoors();
    this.finalizeBuildings();
    this.finalizeLamps();
    this.finalizeProps();
    this.street.build(this.group, this.lite);

    this.collision.bounds = { minX: WORLD.minX, minZ: WORLD.minZ, maxX: CITY.shore + 6, maxZ: WORLD.maxZ };
    this.setNight(1);
  }

  /** alle begehbaren Gebäudetüren */
  doors!: DoorIndex;

  /** Türen sammeln: Überfall-Läden und Banken, Waffenläden, Ladentüren und Lobbys in Solara, Häuser der Kleinstädte */
  private buildDoors(): void {
    const list: BuildingDoor[] = [];
    const taken: { x: number; z: number }[] = [];
    const busy = (x: number, z: number, r: number) => taken.some((q) => Math.hypot(q.x - x, q.z - z) < r);
    const styleOf = (x: number, z: number): RoomStyle => {
      const t = townOfPoint(x, z, 60);
      return !t || t.style === 'city' ? 'city' : t.style;
    };
    const townId = (x: number, z: number) => townOfPoint(x, z, 60)?.id ?? 'solara';
    // Anlaufstellen (Revier, Arzt, Arbeitsamt, Werkstatt) und Wohnungen haben schon eigene Türen
    for (const sv of this.services) if (sv.kind !== 'gun') taken.push({ x: sv.pos.x, z: sv.pos.z });
    for (const p of this.properties) taken.push({ x: p.door.x, z: p.door.z });
    for (const r of this.robSpots) {
      const type = robRoom(r.name, r.bank);
      list.push({ id: `rob_${r.id}`, out: new THREE.Vector3(r.x, 0, r.z), heading: Math.atan2(r.nx, r.nz), type, name: r.name, style: styleOf(r.x, r.z), town: townId(r.x, r.z), rob: r.id });
      taken.push({ x: r.x, z: r.z });
    }
    for (const sv of this.services) {
      if (sv.kind !== 'gun') continue;
      list.push({ id: `gun_${sv.town}`, out: sv.pos.clone(), heading: sv.heading, type: 'gun', name: sv.name, style: styleOf(sv.pos.x, sv.pos.z), town: sv.town });
      taken.push({ x: sv.pos.x, z: sv.pos.z });
    }
    for (const d of this.details.doors) {
      const ox = d.x + d.nx * 1.0, oz = d.z + d.nz * 1.0;
      if (busy(ox, oz, 4)) continue;
      const id = `f${Math.round(d.x * 10)}_${Math.round(d.z * 10)}`;
      const h = hashStr(id);
      const type: RoomType = d.kind === 'lobby' ? 'office' : shopRoom(h);
      list.push({ id, out: new THREE.Vector3(ox, CITY.curb, oz), heading: Math.atan2(d.nx, d.nz), type, name: roomName(type, h), style: 'city', town: 'solara' });
    }
    for (const d of this.towns?.doors ?? []) {
      const ox = d.x + d.nx * 1.2, oz = d.z + d.nz * 1.2;
      if (busy(ox, oz, 3)) continue;
      const id = `${d.kind}${Math.round(d.x * 10)}_${Math.round(d.z * 10)}`;
      const type: RoomType = d.kind === 'motel' ? 'motel' : 'home';
      list.push({ id, out: new THREE.Vector3(ox, 0, oz), heading: Math.atan2(d.nx, d.nz), type, name: roomName(type, hashStr(id)), style: d.style, town: d.town, size: d.w && d.d ? { w: d.w, d: d.d, floors: d.floors ?? 1 } : undefined });
    }
    for (const d of list) d.out.y = this.groundHeight(d.out.x, d.out.z);
    this.doors = new DoorIndex(list);
    this.buildStreetLife(list);
  }

  /** Straßencafé-Tische vor Cafés und Bars, Plauder-Ecken vor Läden */
  private buildStreetLife(list: BuildingDoor[]): void {
    const tables: THREE.Matrix4[] = [], chairs: THREE.Matrix4[] = [], shades: THREE.Matrix4[] = [];
    const Y = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const free = (x: number, z: number, r: number) => ![[0, 0], [r, r], [-r, r], [r, -r], [-r, -r]].some(([a, b]) => this.collision.wallAt(x + a, z + b, 0));
    const tooClose = (x: number, z: number, r: number) => this.hangSpots.some((h) => Math.abs(h.x - x) < r && Math.abs(h.z - z) < r);
    for (const d of list) {
      if (d.type === 'home' || d.type === 'motel' || d.type === 'office' || d.type === 'bank' || d.type === 'gun') continue;
      const h = hashStr(d.id);
      const nx = Math.sin(d.heading), nz = Math.cos(d.heading);
      const tx = nz, tz = -nx;
      const side = h & 1 ? 1 : -1;
      if ((d.type === 'cafe' || d.type === 'bar' || d.type === 'diner') && (h >>> 2) % 3 !== 0) {
        // Tisch seitlich vor dem Eingang, zwei Stühle links und rechts
        const x = d.out.x + tx * 2.7 * side + nx * 0.7, z = d.out.z + tz * 2.7 * side + nz * 0.7;
        if (free(x, z, 1.0) && !tooClose(x, z, 1.8)) {
          const y = this.groundHeight(x, z);
          tables.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), one));
          if ((h >>> 5) % 2) shades.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, h % 6), one));
          for (const s of [-1, 1]) {
            const cx = x + tx * 0.62 * s, cz = z + tz * 0.62 * s;
            const yaw = Math.atan2(-tx * s, -tz * s);
            chairs.push(new THREE.Matrix4().compose(new THREE.Vector3(cx, y, cz), new THREE.Quaternion().setFromAxisAngle(Y, yaw), one));
            this.hangSpots.push({ x: cx, z: cz, y, yaw, kind: 'cafe' });
          }
          this.collision.add({ minX: x - 0.4, minZ: z - 0.4, maxX: x + 0.4, maxZ: z + 0.4 });
          continue;
        }
      }
      if ((h >>> 7) % 3 === 0) {
        const x = d.out.x + tx * 2.4 * -side + nx * 0.4, z = d.out.z + tz * 2.4 * -side + nz * 0.4;
        if (free(x, z, 0.8) && !tooClose(x, z, 3)) this.hangSpots.push({ x, z, y: this.groundHeight(x, z), yaw: d.heading, kind: 'chat' });
      }
    }
    if (!tables.length) return;
    const metal = new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.4, metalness: 0.7 });
    const top = new THREE.MeshStandardMaterial({ color: '#f2efe8', roughness: 0.35 });
    const tg = mergeGeometries([
      new THREE.CylinderGeometry(0.36, 0.36, 0.035, 18).translate(0, 0.73, 0),
      new THREE.CylinderGeometry(0.03, 0.03, 0.72, 8).translate(0, 0.36, 0),
      new THREE.CylinderGeometry(0.22, 0.24, 0.025, 14).translate(0, 0.012, 0),
    ])!;
    const cg = mergeGeometries([
      new THREE.BoxGeometry(0.42, 0.04, 0.4).translate(0, 0.46, 0),
      new THREE.BoxGeometry(0.42, 0.42, 0.03).rotateX(-0.12).translate(0, 0.7, -0.2),
      ...[[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.17], [0.18, 0.17]].map(([a, b]) => new THREE.CylinderGeometry(0.014, 0.014, 0.46, 5).translate(a, 0.23, b)),
    ])!;
    const inst = (geo: THREE.BufferGeometry, m: THREE.Material, mats: THREE.Matrix4[]) => {
      const im = new THREE.InstancedMesh(geo, m, mats.length);
      mats.forEach((mx, i) => im.setMatrixAt(i, mx));
      im.castShadow = im.receiveShadow = true;
      this.group.add(im);
    };
    inst(tg, top, tables);
    inst(cg, metal, chairs);
    if (shades.length) {
      const sg = mergeGeometries([
        new THREE.CylinderGeometry(0.025, 0.025, 2.3, 6).translate(0, 1.15, 0),
        new THREE.ConeGeometry(1.25, 0.45, 8, 1, true).translate(0, 2.35, 0),
      ])!;
      const sm = new THREE.MeshStandardMaterial({ color: '#e8d5b0', roughness: 0.85, side: THREE.DoubleSide });
      inst(sg, sm, shades);
    }
  }

  /** Bodenhöhe (Gehweg ist eine Bordsteinkante höher als die Straße). */
  /** nächste Anlaufstelle einer Art (Luftlinie) */
  nearestService(kind: ServiceKind, x: number, z: number): Service {
    let best: Service | null = null, bd = Infinity;
    for (const sv of this.services) {
      if (sv.kind !== kind) continue;
      const d = Math.hypot(sv.pos.x - x, sv.pos.z - z);
      if (d < bd) { bd = d; best = sv; }
    }
    return best!;
  }

  /** Anlaufstelle in Reichweite (zu Fuß) */
  serviceAt(x: number, z: number, r = 2.6): Service | null {
    for (const sv of this.services) if (Math.hypot(sv.pos.x - x, sv.pos.z - z) < r) return sv;
    return null;
  }

  groundHeight(x: number, z: number): number {
    if (x >= CITY.half && x <= CITY.half + 6 && Math.abs(z) <= CITY.half) return CITY.curb; // Promenade
    if (x > CITY.half) {
      // Angelstege: begehbare Planken über dem Wasser
      if (x > CITY.shore + JETTY.from && x < CITY.shore + JETTY.to) {
        for (const f of this.fishSpots) if (Math.abs(z - f.z) < JETTY.half) return JETTY_Y;
      }
      return -Math.max(0, x - (CITY.shore - 4)) * 0.035; // Strand fällt ins Meer ab
    }
    const p = CITY.pitch;
    if (x < -CITY.half || z < -CITY.half || z > CITY.half) return this.towns ? this.towns.groundHeight(x, z) : 0;
    const lx = x + CITY.half - CITY.road;
    const lz = z + CITY.half - CITY.road;
    if (lx < 0 || lz < 0) return 0;
    const ix = Math.floor(lx / p);
    const iz = Math.floor(lz / p);
    if (ix >= CITY.blocks || iz >= CITY.blocks) return 0;
    return lx - ix * p < CITY.block && lz - iz * p < CITY.block ? CITY.curb : 0;
  }

  /** Ampel an einer Kreuzung des großen Netzes (außerhalb von Solara Bay gibt es keine → grün) */
  signalState(i: number, k: number, d: Dir): Light {
    const li = i - SOLARA_I0, lk = k - SOLARA_K0, n = this.roadCenters.length;
    if (li < 0 || lk < 0 || li >= n || lk >= n) return 'green';
    // Zufahrten von außerhalb haben keine eigene Ampel → wie die Gegenrichtung schalten
    return this.signals.state(li, lk, d);
  }

  /** Rotlichtblitzer an einer Kreuzung des großen Netzes? */
  signalCamera(i: number, k: number): boolean {
    const li = i - SOLARA_I0, lk = k - SOLARA_K0, n = this.roadCenters.length;
    return li >= 0 && lk >= 0 && li < n && lk < n && this.signals.hasCamera(li, lk);
  }

  /** Block, in dem ein Punkt liegt (oder null auf der Straße). */
  blockAt(x: number, z: number): Block | null {
    for (const b of this.blocks) if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return b;
    return null;
  }

  update(dt: number): void {
    this.time += dt;
    INTERIOR_UNIFORMS.imTime.value = this.time;
    this.signals.update(dt);
    const signK = 0.3 + this.night * 0.7;
    for (const f of this.flickerSigns) {
      const t = this.time * 7 + f.phase;
      const on = Math.sin(t) + Math.sin(t * 2.7) * 0.6 + Math.sin(t * 0.3) > -0.9 ? 1 : 0.15;
      f.mat.color.copy(f.base).multiplyScalar(on * signK);
    }
    const blink = (Math.sin(this.time * 2.5) > 0.6 ? 6 : 0.4) * (0.3 + this.night * 0.7);
    this.beaconMat.color.setRGB(blink, 0.05 * blink, 0.05 * blink);
  }

  /** 0 = Tag, 1 = Nacht: Fenster, Läden, Laternen und Neon passend dimmen. */
  setNight(n: number): void {
    if (Math.abs(n - this.night) < 0.005 && n !== 1 && n !== 0) return;
    this.night = n;
    this.signals?.setNight(n);
    this.details?.setNight(n);
    this.street.setNight(n);
    for (const m of this.facadeMats) m.emissiveIntensity = 0.05 + n * 1.1;
    INTERIOR_UNIFORMS.imNight.value = n;
    INTERIOR_UNIFORMS.imDay.value = 0.02 + (1 - n) * 0.3;
    if (this.storeMat) this.storeMat.emissiveIntensity = 0.35 + n * 0.95;
    if (this.bulbMat) this.bulbMat.color.setRGB(9, 5.4, 2.6).multiplyScalar(0.03 + n);
    if (this.poolMat) this.poolMat.opacity = n;
    if (this.coneMat) this.coneMat.uniforms.uStrength.value = 0.22 * n;
    const signK = 0.3 + n * 0.7;
    for (const m of this.signCache.values()) m.color.setScalar(4.2 * signK);
    for (const m of this.doorMats) m.emissiveIntensity = 0.35 + n * 1.3;
    // Neon: tagsüber farbiges Glas, nachts gleißend (Bloom)
    this.neonMat?.color.setScalar(0.55 + n * 4.2);
    // Nachts glänzt der Asphalt wie nach einem Schauer: Laternen und Neon spiegeln sich
    if (this.groundMat) {
      this.groundMat.roughness = 1 - n * 0.62;
      this.groundMat.envMapIntensity = 1.1 + n * 1.4;
      this.groundMat.color.setRGB(0.78 - n * 0.16, 0.78 - n * 0.16, 0.8 - n * 0.14);
    }
    if (this.sidewalkMat) this.sidewalkMat.roughness = 1 - n * 0.3;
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
        this.blocks.push({ ix, iz, x0, z0, x1: x0 + block, z1: z0 + block, cx: x0 + block / 2, cz: z0 + block / 2,
          hq: ix === mid && iz === mid, police: ix === 1 && iz === 3, tuning: ix === 3 && iz === 1, hospital: ix === 3 && iz === 4, jobcenter: ix === 2 && iz === 3 });
      }
    }
  }

  private buildGround(): void {
    // Asphalt nur unter Solara Bay; drumherum liegt das Gelände (Towns)
    const size = CITY.size;
    const width = CITY.size;
    // echter Asphalt (Foto, 3 × 3 m pro Kachel), Wiederholungen per Shader aufgebrochen
    const a = photoPbrRepeat('asphalt', width / 3.4, size / 3.4);
    const mat = this.groundMat = new THREE.MeshStandardMaterial({
      map: a.map,
      roughnessMap: a.roughnessMap,
      normalMap: a.normalMap,
      normalScale: new THREE.Vector2(1, 1),
      color: new THREE.Color(0.78, 0.78, 0.8),
      roughness: 1,
      metalness: 0,
      envMapIntensity: 1.1,
    });
    antiTile(mat, 0.45);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(width, size), mat);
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

    if (b.hq || b.police || b.tuning || b.hospital || b.jobcenter) {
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
        if (b.police) this.buildPolice(lot.x0, lot.z0, lot.x1, lot.z1);
        else if (b.hospital) this.buildHospital(lot.x0, lot.z0, lot.x1, lot.z1);
        else if (b.jobcenter) this.buildJobcenter(lot.x0, lot.z0, lot.x1, lot.z1);
        else if (b.tuning) this.buildTuning(lot.x0, lot.z0, lot.x1, lot.z1);
        else this.buildHQ(lot.x0, lot.z0, lot.x1, lot.z1);
        continue;
      }
      const w = lot.x1 - lot.x0;
      const d = lot.z1 - lot.z0;
      const area = w * d;
      // Westen = Downtown (Glastürme), Osten zum Strand hin = niedrige Art-déco-Hotels
      const east = b.ix / (CITY.blocks - 1);
      const tall = (1 - distC) * 60 * (1 - east * 0.75) + 14;
      let h = this.rng.range(10, tall) * (area > 900 ? 1.3 : 1);
      if (east < 0.5 && this.rng.chance(0.15)) h *= 1.9;
      if (b.ix === CITY.blocks - 1) h = this.rng.range(9, 24);
      h = Math.max(9, Math.round(h / 3.25) * 3.25 + 4.4);
      let style: Tex.FacadeStyle;
      if (h > 50) style = this.rng.pick(['glass', 'glass', 'concrete'] as const);
      else if (east > 0.6) style = this.rng.pick(['deco', 'deco', 'stucco', 'deco'] as const);
      else style = this.rng.pick(['stucco', 'deco', 'concrete', 'glass', 'deco', 'stucco', 'brick'] as const);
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
    const pastel = style === 'deco' || style === 'stucco';
    const pastelPick = this.rng.pick(PASTELS); // Zufallszahl wie bisher ziehen → Layout bleibt
    const tint = pastel ? new THREE.Color(pastelPick) : style === 'concrete' ? new THREE.Color(this.artRng.pick(SANDS)) : null;
    fb.setColor(tint);
    const streetFaces: [number, number, number, number, number, number][] = [];

    // Wände: Erdgeschoss mit Läden, darüber Fassade. Reihenfolge: +z, +x, -z, -x
    const faces: [number, number, number, number, number, number][] = [
      [x0, z1, x1, z1, 0, 1], [x1, z1, x1, z0, 1, 0], [x1, z0, x0, z0, 0, -1], [x0, z0, x0, z1, -1, 0],
    ];
    for (const [ax, az, bx, bz, nx, nz] of faces) {
      const store = style !== 'glass' || this.rng.chance(0.5);
      let storeU = -1;
      if (store) {
        storeU = this.rng.int(0, 1) * 0.5;
        this.storeBucket.wall(ax, az, bx, bz, 0, gf, this.storeSet.tileWidth, this.storeSet.tileHeight, storeU, 0);
        fb.wall(ax, az, bx, bz, gf, h, set.tileWidth, set.tileHeight, uo, vo);
      } else {
        fb.wall(ax, az, bx, bz, 0, h, set.tileWidth, set.tileHeight, uo, vo);
      }
      // Liegt die Wand an der Straße? → Schilder, Markisen
      const onStreet = (nx === 1 && Math.abs(x1 - (b.x1 - CITY.sidewalk)) < 0.1) || (nx === -1 && Math.abs(x0 - (b.x0 + CITY.sidewalk)) < 0.1) ||
        (nz === 1 && Math.abs(z1 - (b.z1 - CITY.sidewalk)) < 0.1) || (nz === -1 && Math.abs(z0 - (b.z0 + CITY.sidewalk)) < 0.1);
      if (onStreet && store) this.decorateStorefront(ax, az, bx, bz, nx, nz, gf);
      if (onStreet) streetFaces.push([ax, az, bx, bz, nx, nz]);
      this.details.wall(ax, az, bx, bz, nx, nz, store ? gf : 0, h, style, onStreet, () => this.detailRng.next(), storeU);
    }
    fb.setColor(null);
    // Gesimse und Brüstungen: an Putzbauten weiß (Art déco), an Ziegel/Glas dunkel
    this.trimBucket.setColor(style === 'brick' || style === 'glass' ? TRIM_DARK : TRIM_WHITE);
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
    this.details.roof(x0 + p, z0 + p, x1 - p, z1 - p, h, style, () => this.detailRng.next());
    this.decorate(x0, z0, x1, z1, h, gf, style, tint, streetFaces);
    this.trimBucket.setColor(TRIM_DARK);
    if (h > 30 && this.rng.chance(0.6)) {
      const mh = this.rng.range(4, 12);
      this.trimBucket.box(cx, h, cz, 0.25, mh, 0.25, 1);
      this.beacons.push(new THREE.Vector3(cx, h + mh + 0.1, cz));
    }
    if (h > 25 && this.rng.chance(0.18)) this.addBillboard(cx, cz, w, d, h);

    this.collision.add({ minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
    this.buildingBoxes.push(new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, h + 1, z1)));
  }

  /**
   * Art-déco-Identität: "Augenbrauen" (Sonnenschutz-Gesimse) über jedem Fenster, Zierbänder,
   * senkrechte Hotel-Schilder mit Leuchtschrift, Neonröhren an den Dachkanten; Glastürme
   * bekommen Lichtkronen und LED-Kanten. Eigener Zufall → Stadtlayout bleibt gleich.
   */
  private decorate(x0: number, z0: number, x1: number, z1: number, h: number, gf: number,
    style: Tex.FacadeStyle, tint: THREE.Color | null, faces: [number, number, number, number, number, number][]): void {
    const r = this.artRng;
    if (style === 'glass' || h > 50) {
      const col = r.pick(['#bff4ff', '#38e8ff', '#ffffff', '#ff3fb4', '#b56bff']);
      if (r.chance(0.75)) this.neonRing(x0, z0, x1, z1, h + 0.95, col, 0.12);
      if (r.chance(0.4)) {
        // senkrechte LED-Kanten an zwei Ecken
        const c2 = r.pick(TUBES);
        this.tube(x0 - 0.06, gf, z1 + 0.06, x0 - 0.06, h + 0.9, z1 + 0.06, c2, 0.14);
        this.tube(x1 + 0.06, gf, z0 - 0.06, x1 + 0.06, h + 0.9, z0 - 0.06, c2, 0.14);
      }
      return;
    }
    if (style !== 'deco' && style !== 'stucco') return;
    const accent = r.chance(0.55) ? TRIM_WHITE : (tint ?? TRIM_WHITE).clone().multiplyScalar(0.72);
    const fh = 3.25;
    for (const [ax, az, bx, bz, nx, nz] of faces) {
      const len = Math.hypot(bx - ax, bz - az);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const along = nx === 0; // Wand läuft entlang x
      // Augenbrauen: dünne, weit auskragende Platten über jeder Fensterreihe (werfen lange Schattenlinien)
      if (style === 'deco' || r.chance(0.35)) {
        this.trimBucket.setColor(accent);
        const out = style === 'deco' ? 0.55 : 0.35;
        for (let y = gf + fh - 0.45; y < h - 0.8; y += fh) {
          this.slab(mx + nx * out / 2, y, mz + nz * out / 2, along ? len : out, 0.1, along ? out : len);
        }
      }
      // Zierband in Akzentfarbe unter der Dachkante
      this.trimBucket.setColor(TRIM_WHITE);
      this.slab(mx + nx * 0.12, h - 0.75, mz + nz * 0.12, along ? len : 0.24, 0.32, along ? 0.24 : len);
    }
    // Neon an der Dachkante (straßenseitig)
    if (faces.length && r.chance(0.6)) {
      const col = r.pick(TUBES);
      for (const [ax, az, bx, bz, nx, nz] of faces) this.tube(ax + nx * 0.22, h + 0.95, az + nz * 0.22, bx + nx * 0.22, h + 0.95, bz + nz * 0.22, col, 0.09);
    }
    // Senkrechtes Hotel-Schild (Klinge) an der längsten Straßenseite, mit Stufen-Krone darüber
    if (faces.length && h >= 14 && r.chance(style === 'deco' ? 0.75 : 0.35)) {
      let best = faces[0], bl = 0;
      for (const f of faces) { const l = Math.hypot(f[2] - f[0], f[3] - f[1]); if (l > bl) { bl = l; best = f; } }
      if (bl < 9) return;
      const [ax, az, bx, bz, nx, nz] = best;
      const t = r.range(0.3, 0.7);
      const px = ax + (bx - ax) * t, pz = az + (bz - az) * t;
      const depth = 1.7, thick = 0.42;
      const top = h + r.range(2.5, 5.5);
      const along = nx === 0;
      // Klinge
      this.trimBucket.setColor(TRIM_WHITE);
      const bxw = along ? thick : depth, bzw = along ? depth : thick;
      this.slab(px + nx * depth / 2, gf + 0.6, pz + nz * depth / 2, bxw, top - gf - 0.6, bzw);
      // gestufte Krone hinter der Klinge
      const cw = 3.2;
      this.slab(px - nx * 0.2, h, pz - nz * 0.2, along ? cw : 1.6, top - h - 0.6, along ? 1.6 : cw);
      this.slab(px - nx * 0.2, h, pz - nz * 0.2, along ? cw * 0.6 : 1.1, top - h + 0.9, along ? 1.1 : cw * 0.6);
      // Neonröhre an der Außenkante der Klinge
      const col = r.pick(TUBES);
      this.tube(px + nx * (depth + 0.05), gf + 0.8, pz + nz * (depth + 0.05), px + nx * (depth + 0.05), top, pz + nz * (depth + 0.05), col, 0.1);
      // Leuchtschrift auf beiden Seiten der Klinge
      const name = r.pick(HOTEL_NAMES);
      const sh = Math.min(top - gf - 2, name.length * 1.35);
      const mat = this.verticalSign(name, col);
      for (const side of [1, -1]) {
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(depth * 0.78, sh), mat);
        const off = (thick / 2 + 0.02) * side;
        pl.position.set(px + nx * depth / 2 + (along ? off : 0), top - 0.8 - sh / 2, pz + nz * depth / 2 + (along ? 0 : off));
        pl.rotation.y = along ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : (side > 0 ? 0 : Math.PI);
        this.group.add(pl);
      }
    }
  }

  /** Quader mit Unterseite (auskragende Platten sieht man von unten). */
  private slab(cx: number, y0: number, cz: number, w: number, h: number, d: number): void {
    this.trimBucket.box(cx, y0, cz, w, h, d, 2);
    this.trimBucket.bottom(cx, cz, w, d, y0);
  }

  /** Neonröhre als dünner Quader von a nach b (waagerecht oder senkrecht). */
  private tube(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color: string, s: number): void {
    this.neonBucket.setColor(new THREE.Color(color));
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    const w = Math.max(s, Math.abs(bx - ax)), d = Math.max(s, Math.abs(bz - az));
    const y0 = Math.min(ay, by), hh = Math.max(s, Math.abs(by - ay));
    this.neonBucket.box(cx, y0 - (hh === s ? s / 2 : 0), cz, w, hh, d, 1);
    this.neonBucket.bottom(cx, cz, w, d, y0 - (hh === s ? s / 2 : 0));
  }

  private neonRing(x0: number, z0: number, x1: number, z1: number, y: number, color: string, s: number): void {
    this.tube(x0, y, z1, x1, y, z1, color, s);
    this.tube(x0, y, z0, x1, y, z0, color, s);
    this.tube(x0, y, z0, x0, y, z1, color, s);
    this.tube(x1, y, z0, x1, y, z1, color, s);
  }

  private verticalSign(text: string, color: string): THREE.MeshBasicMaterial {
    const key = `v|${text}|${color}`;
    let mat = this.signCache.get(key);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        map: Tex.neonVertical(text, color), color: new THREE.Color(6, 6, 6), transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true,
      });
      this.signCache.set(key, mat);
    }
    return mat;
  }

  private decorateStorefront(ax: number, az: number, bx: number, bz: number, nx: number, nz: number, gf: number): void {
    const len = Math.hypot(bx - ax, bz - az);
    // Kandidat für einen Laden zum Ausrauben (zieht keine Zufallszahlen → Stadt bleibt gleich)
    if (len > 7) this.storeCands.push({ x: (ax + bx) / 2, z: (az + bz) / 2, nx, nz, gf, len });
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
      const c = new THREE.Color(this.rng.pick(['#7a1020', '#0f4a3a', '#1c2f6b', '#6b4a10', '#222']));
      this.details.add('awning', ax + dirX * len * t + nx * 0.03, gf - 0.35, az + dirZ * len * t + nz * 0.03, rot, Math.min(len * 0.45, 5), 1, 1.6, c);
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

    // Sektionaltor mit Zarge, Wandleuchten und Prallschutz
    this.doorMats.push(buildGarageDoor(this.group, cx - 5, 0, z1, 0, 7, 4.2));
    // Glastür-Eingang mit beleuchtetem Foyer
    this.doorMats.push(buildEntrance(this.group, cx + 4, 0, z1, 0, 1.8, 2.7, 'dark'));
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
        if ((b.hq || b.tuning || b.hospital || b.jobcenter) && e.oz === 1) continue; // vor HQ, Werkstatt, Notaufnahme und Betriebshof frei lassen
        const cx = e.ax + dx * s + e.ox * 1.4;
        const cz = e.az + dz * s + e.oz * 1.4;
        // in Fahrtrichtung der rechten Spur parken
        const yaw = Math.atan2(-dx, -dz);
        this.parkingSpots.push({ position: new THREE.Vector3(cx, 0, cz), heading: yaw });
        // Parkuhr am Bordstein zwischen zwei Stellplätzen (Auswahl später, ohne das Layout zu ändern)
        if (s + 3.1 < len - 3) this.meterCands.push({ x: e.ax + dx * (s + 3.1) - e.ox * 0.45, z: e.az + dz * (s + 3.1) - e.oz * 0.45, yaw: Math.atan2(-e.ox, -e.oz) });
      }
      // Palmen am Gehweg: entlang der Strandallee dicht, sonst vereinzelt
      const beachSide = b.ix === CITY.blocks - 1 && e.ox === 1;
      const palmChance = beachSide ? 1 : 0.18;
      for (const t of [0.1, 0.47, 0.9]) {
        if (!this.rng.chance(palmChance)) continue;
        this.palmSpots.push({ x: e.ax + dx * len * t - e.ox * 1.2, y: CITY.curb, z: e.az + dz * len * t - e.oz * 1.2, s: this.rng.range(0.85, 1.15) });
      }
      // Bänke mit Mülleimer, Hydranten, Stromkästen (echte Modelle)
      const free = !b.hq && !(b.tuning && e.oz === 1);
      if (free && this.rng.chance(0.28)) {
        const t = ei % 2 === 0 ? 0.47 : 0.55;
        const bx = e.ax + dx * len * t - e.ox * 1.55, bz = e.az + dz * len * t - e.oz * 1.55;
        this.place('bench', bx, bz, rotOut, 0, 1.15, 0.4);
        this.place('trashcan', bx + dx * 1.7, bz + dz * 1.7, this.rng.range(0, 6.28), 0.3);
      }
      if (this.rng.chance(0.3)) {
        const t = ts[0] + 0.06;
        this.place('hydrant', e.ax + dx * len * t - e.ox * 0.55, e.az + dz * len * t - e.oz * 0.55, rotOut + Math.PI / 2, 0.2);
      }
      if (free && this.rng.chance(0.18)) {
        const t = this.rng.range(0.2, 0.8);
        this.place('utilityBox', e.ax + dx * len * t - e.ox * (CITY.sidewalk - 0.35), e.az + dz * len * t - e.oz * (CITY.sidewalk - 0.35), rotOut, 0.3, 0.25);
      }
      // Müllcontainer und Säcke an der Hauswand
      if (!b.hq && !((b.tuning || b.jobcenter) && e.oz === 1) && this.rng.chance(0.4)) {
        const t = this.rng.range(0.15, 0.85);
        const px = e.ax + dx * len * t - e.ox * (CITY.sidewalk - 0.8);
        const pz = e.az + dz * len * t - e.oz * (CITY.sidewalk - 0.8);
        this.dumpsters.push(new THREE.Matrix4().compose(new THREE.Vector3(px, CITY.curb, pz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotOut), new THREE.Vector3(1, 1, 1)));
        this.dumpsterSpots.push(new THREE.Vector3(px + e.ox * 1.5, CITY.curb, pz + e.oz * 1.5));
        const hx = Math.abs(e.ox) > 0 ? 0.65 : 1.0, hz = Math.abs(e.ox) > 0 ? 1.0 : 0.65;
        this.collision.add({ minX: px - hx, minZ: pz - hz, maxX: px + hx, maxZ: pz + hz });
        for (let k = 0; k < this.rng.int(2, 5); k++) {
          const off = this.rng.range(1.2, 2.6) * (this.rng.chance(0.5) ? 1 : -1);
          this.bags.push({ x: px + dx * off + this.rng.range(-0.3, 0.3), z: pz + dz * off + this.rng.range(-0.3, 0.3), s: this.rng.range(0.8, 1.15), yaw: this.rng.range(0, 6.28) });
        }
        if (this.rng.chance(0.6)) {
          const off = (this.rng.chance(0.5) ? 1 : -1) * this.rng.range(2.8, 3.6);
          this.place('trashcanRusty', px + dx * off, pz + dz * off, this.rng.range(0, 6.28), 0.3);
        }
      }
    });
  }

  /** Straßenmöbel merken (Instanz-Matrix + Kollision). hx/hz = halbe Ausdehnung quer/längs. */
  private place(kind: keyof City['furniture'], x: number, z: number, yaw: number, r: number, hx = r, hz = r): void {
    if (kind === 'bench') this.hangSpots.push({ x, z, y: CITY.curb, yaw, kind: 'bench' });
    this.furniture[kind].push(new THREE.Matrix4().compose(new THREE.Vector3(x, CITY.curb, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)));
    if (r <= 0 && hx <= 0) return;
    // Box in Weltachsen (Bänke stehen immer parallel zu einer Straße)
    const c = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw));
    const ex = hx * c + hz * sn, ez = hx * sn + hz * c;
    this.collision.add({ minX: x - ex, minZ: z - ez, maxX: x + ex, maxZ: z + ez });
  }

  /** Kanaldeckel, Gullys, Bushaltestellen und Parkuhren (eigener Zufall, Layout bleibt gleich) */
  private buildStreetExtras(): void {
    const { road, curb } = CITY;
    const r = this.streetRng;
    const rc = this.roadCenters;
    const sp = this.street;
    // Kanaldeckel: 1–2 je Straßenabschnitt in Spurmitte oder auf der Mittellinie, manche in Kreuzungen
    for (const c of rc) {
      for (let i = 0; i < rc.length - 1; i++) {
        const a = rc[i] + road / 2 + 4, b = rc[i + 1] - road / 2 - 4;
        const n = r.chance(0.5) ? 2 : 1;
        for (let m = 0; m < n; m++) {
          const along = r.range(a, b), lat = r.pick([-2.6, 0, 2.6]) + r.range(-0.3, 0.3);
          const yaw = r.range(0, 6.28);
          this.street.manholes.push(placeYawM(c + lat, 0.014, along, yaw));
          const along2 = r.range(a, b), lat2 = r.pick([-2.6, 0, 2.6]) + r.range(-0.3, 0.3);
          if (m === 0) this.street.manholes.push(placeYawM(along2, 0.014, c + lat2, yaw));
        }
      }
    }
    for (const p of this.intersections) if (r.chance(0.35)) sp.manholes.push(placeYawM(p.x + r.range(-2.5, 2.5), 0.015, p.z + r.range(-2.5, 2.5), r.range(0, 6.28)));
    // Gullys rechts vor jeder Kreuzung, mit Einlauf im Bordstein
    const n = rc.length;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < n; k++) {
        for (const [Dx, Dz, Rx, Rz] of [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]]) {
          const x = rc[i] - Dx * (road / 2 + 4.8) + Rx * (road / 2), z = rc[k] - Dz * (road / 2 + 4.8) + Rz * (road / 2);
          if (!this.blockAt(x + Rx * 0.5, z + Rz * 0.5)) continue;
          sp.drains.push(placeYawM(x, 0.012, z, Math.atan2(Rx, Rz)));
        }
      }
    }
    // Hindernisse auf dem Gehweg (für Haltestellen und Parkuhren)
    const obstacles: THREE.Vector3[] = [];
    const v = new THREE.Vector3();
    for (const list of Object.values(this.furniture)) for (const m of list) obstacles.push(v.setFromMatrixPosition(m).clone());
    for (const m of this.dumpsters) obstacles.push(v.setFromMatrixPosition(m).clone());
    for (const bag of this.bags) obstacles.push(new THREE.Vector3(bag.x, 0, bag.z));
    for (const p of this.palmSpots) obstacles.push(new THREE.Vector3(p.x, 0, p.z));
    for (const p of this.properties) obstacles.push(p.door.clone());
    for (const p of this.signals.poles) obstacles.push(p.clone());
    const lampBases = this.lampMatrices.map((m) => new THREE.Vector3().setFromMatrixPosition(m));
    // Bushaltestellen: Häuschen an der Hauswand, offene Seite zur Straße, Schild an der Bordsteinkante
    const shelters: { x: number; z: number; ax: number; az: number }[] = [];
    for (const b of this.blocks) {
      if (b.hq || b.tuning || b.police || b.hospital || b.jobcenter) continue;
      const edges = [
        { ax: b.x0, az: b.z1, bx: b.x1, bz: b.z1, ox: 0, oz: 1 },
        { ax: b.x1, az: b.z1, bx: b.x1, bz: b.z0, ox: 1, oz: 0 },
        { ax: b.x1, az: b.z0, bx: b.x0, bz: b.z0, ox: 0, oz: -1 },
        { ax: b.x0, az: b.z0, bx: b.x0, bz: b.z1, ox: -1, oz: 0 },
      ];
      for (const e of edges) {
        if (!r.chance(0.2)) continue;
        const len = Math.hypot(e.bx - e.ax, e.bz - e.az);
        const dx = (e.bx - e.ax) / len, dz = (e.bz - e.az) / len;
        for (const t of [0.5, 0.4, 0.6, 0.33, 0.67]) {
          const depth = 2.68;
          const cx = e.ax + dx * len * t - e.ox * depth, cz = e.az + dz * len * t - e.oz * depth;
          const sx = e.ax + dx * (len * t + 2.5) - e.ox * 0.45, sz = e.az + dz * (len * t + 2.5) - e.oz * 0.45;
          const near = (p: THREE.Vector3) => {
            const rx = p.x - cx, rz = p.z - cz;
            const along = Math.abs(rx * dx + rz * dz), across = Math.abs(rx * e.ox + rz * e.oz);
            return (along < 2.6 && across < 1.2) || Math.hypot(p.x - sx, p.z - sz) < 1.3;
          };
          if (obstacles.some(near) || lampBases.some(near)) continue;
          if (shelters.some((s) => Math.hypot(s.x - cx, s.z - cz) < 60)) break;
          const yaw = Math.atan2(e.ox, e.oz);
          sp.busStops.push(placeYawM(cx, curb, cz, yaw));
          sp.busSigns.push(placeYawM(sx, curb, sz, yaw));
          shelters.push({ x: cx, z: cz, ax: dx, az: dz });
          this.busStopSpots.push({ x: cx + e.ox * (depth + 2.2), z: cz + e.oz * (depth + 2.2), heading: Math.atan2(-dx, -dz) });
          this.hangSpots.push({ x: cx + e.ox * 1.35, z: cz + e.oz * 1.35, y: curb, yaw, kind: 'wait' });
          const hx = Math.abs(dx) * 1.95 + Math.abs(e.ox) * 0.82, hz = Math.abs(dz) * 1.95 + Math.abs(e.oz) * 0.82;
          this.collision.add({ minX: cx - hx, minZ: cz - hz, maxX: cx + hx, maxZ: cz + hz });
          this.collision.add({ minX: sx - 0.08, minZ: sz - 0.08, maxX: sx + 0.08, maxZ: sz + 0.08 });
          obstacles.push(new THREE.Vector3(cx, 0, cz), new THREE.Vector3(sx, 0, sz));
          break;
        }
      }
    }
    // Parkuhren: nicht neben Laternen, Hydranten, Palmen, Masten oder Haltestellen
    const curbStuff = [...lampBases, ...obstacles];
    for (const m of this.meterCands) {
      if (!r.chance(0.75)) continue;
      if (curbStuff.some((p) => Math.hypot(p.x - m.x, p.z - m.z) < 1.3)) continue;
      if (shelters.some((s) => Math.hypot(s.x - m.x, s.z - m.z) < 3.4)) continue;
      sp.meters.push(placeYawM(m.x, curb, m.z, m.yaw));
      this.collision.add({ minX: m.x - 0.1, minZ: m.z - 0.1, maxX: m.x + 0.1, maxZ: m.z + 0.1 });
    }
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
    for (const l of this.signals.stopLines) {
      this.markingsWhite.push(new THREE.Matrix4().compose(new THREE.Vector3(l.x, 0.013, l.z), flat, new THREE.Vector3(l.sx, l.sz, 1)));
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

  /** Das Land drumherum: Palmvale, Sierra Rosa, Landstraßen, Gelände */
  private buildTowns(): void {
    const stucco = this.facadeSets.get('stucco')!;
    const Y = new THREE.Vector3(0, 1, 0);
    this.towns = new Towns({
      group: this.group,
      collision: this.collision,
      lite: this.lite,
      facade: { bucket: this.facadeBuckets.get('stucco')!, tileW: stucco.tileWidth, tileH: stucco.tileHeight },
      store: { bucket: this.storeBucket, tileW: this.storeSet.tileWidth, tileH: this.storeSet.tileHeight },
      roof: this.roofBucket,
      trim: this.trimBucket,
      sidewalk: this.sidewalkBucket,
      addLamp: (x, z, yaw) => {
        this.lampMatrices.push(new THREE.Matrix4().compose(new THREE.Vector3(x, CITY.curb, z), new THREE.Quaternion().setFromAxisAngle(Y, yaw), new THREE.Vector3(1, 1, 1)));
        this.lamps.push(new THREE.Vector3(x + Math.sin(yaw) * 1.75, 7.3, z + Math.cos(yaw) * 1.75));
        this.collision.add({ minX: x - 0.2, minZ: z - 0.2, maxX: x + 0.2, maxZ: z + 0.2 });
      },
      place: (kind, x, z, yaw, r, hx, hz) => this.place(kind, x, z, yaw, r, hx, hz),
      palm: (x, y, z, sc) => { this.palmSpots.push({ x, y, z, s: sc }); this.collision.add({ minX: x - 0.3, minZ: z - 0.3, maxX: x + 0.3, maxZ: z + 0.3 }); },
      sign: (text, color) => this.signMaterial(text, color),
      entrance: (x, y, z, rot, w, hh) => { this.doorMats.push(buildEntrance(this.group, x, y, z, rot, w, hh, 'dark')); },
      busStop: (cx, cz, ox, oz, dx, dz) => {
        const yaw = Math.atan2(ox, oz);
        const sx = cx + dx * 2.5 + ox * (2.68 - 0.45), sz = cz + dz * 2.5 + oz * (2.68 - 0.45);
        this.street.busStops.push(placeYawM(cx, CITY.curb, cz, yaw));
        this.street.busSigns.push(placeYawM(sx, CITY.curb, sz, yaw));
        this.busStopSpots.push({ x: cx + ox * (2.68 + 2.2), z: cz + oz * (2.68 + 2.2), heading: Math.atan2(-dx, -dz) });
        this.hangSpots.push({ x: cx + ox * 1.35, z: cz + oz * 1.35, y: CITY.curb, yaw, kind: 'wait' });
        const hx = Math.abs(dx) * 1.95 + Math.abs(ox) * 0.82, hz = Math.abs(dz) * 1.95 + Math.abs(oz) * 0.82;
        this.collision.add({ minX: cx - hx, minZ: cz - hz, maxX: cx + hx, maxZ: cz + hz });
      },
      robSpot: (id, name, x, z, nx, nz, loot, bank) => this.robSpots.push({ id, name, x, z, nx, nz, loot, bank }),
      pump: (x, z, station) => { this.pumps.push({ x, z, station }); },
      service: (kind, name, x, z, heading) => { this.services.push({ kind, town: townOfPoint(x, z)?.id ?? 'land', name, pos: new THREE.Vector3(x, CITY.curb, z), heading }); },
      property: (id, name, price, tier, x, z, heading) => this.properties.push({ id, name, price, tier, door: new THREE.Vector3(x, CITY.curb, z), heading }),
      parking: (x, z, heading) => this.parkingSpots.push({ position: new THREE.Vector3(x, 0, z), heading }),
      dumpster: (x, z) => {
        this.dumpsters.push(placeYawM(x, CITY.curb, z, 0));
        this.dumpsterSpots.push(new THREE.Vector3(x, CITY.curb, z + 1.5));
        this.collision.add({ minX: x - 1, minZ: z - 0.65, maxX: x + 1, maxZ: z + 0.65 });
      },
    }, this.roadMask);
  }

  // ---------------------------------------------------------------- Meshes erzeugen

  private finalizeBuildings(): void {
    const stucco = photoPbr('stucco');
    for (const [style, bucket] of this.facadeBuckets) {
      if (bucket.empty) continue;
      const set = this.facadeSets.get(style)!;
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: bucket.colored,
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
      // feine Putz-Struktur (Foto) über die gemalten Wände, eine Fassadenkachel ≈ 12 m
      if (style !== 'glass') addDetail(mat, stucco, set.tileWidth / 1.8, style === 'brick' ? 0.25 : 0.5, style === 'brick' ? 0.3 : 0.7);
      // Zimmer hinter den Fenstern (Glastürme: Großraumbüros)
      const office = style === 'glass';
      addInteriors(mat, {
        kind: office ? 'office' : 'home', tileW: set.tileWidth, tileH: set.tileHeight, cols: 4, rows: 4,
        win: office ? [0.06, 0.08, 0.94, 0.92] : style === 'deco' ? [0.14, 0.28, 0.86, 0.8] : [0.22, 0.28, 0.78, 0.8],
        group: office ? 3 : 1, depth: office ? 9 : 4.2, tint: office ? '#a9bccb' : undefined, lite: this.lite,
        // Laibung: Ziegel tief, Putz mittel, Glasturm bündig
        reveal: office || this.lite ? 0 : style === 'brick' ? 0.22 : style === 'deco' ? 0.15 : 0.18,
      });
      this.facadeMats.push(mat);
      this.addMesh(bucket.build(), mat, true, true, `facade-${style}`);
    }
    const st = this.storeSet;
    this.storeMat = new THREE.MeshStandardMaterial({
      map: st.map, emissiveMap: st.emissiveMap, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1.25,
      roughnessMap: st.roughnessMap, roughness: 1, metalness: 0.1,
    });
    addInteriors(this.storeMat, {
      kind: 'shop', tileW: st.tileWidth, tileH: st.tileHeight, cols: 2, rows: 1,
      win: [0.1, 0.2, 0.65, 0.82], depth: 7, lite: this.lite, reveal: this.lite ? 0 : 0.12,
    });
    this.addMesh(this.storeBucket.build(), this.storeMat, false, true, 'storefronts');

    const r = photoPbrRepeat('roof', 2, 2);
    const roofM = new THREE.MeshStandardMaterial({ map: r.map, roughnessMap: r.roughnessMap, normalMap: r.normalMap, color: new THREE.Color(1.15, 1.12, 1.1), roughness: 1 });
    antiTile(roofM, 0.3);
    this.addMesh(this.roofBucket.build(), roofM, false, true, 'roofs');
    this.addMesh(this.trimBucket.build(), new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.8, metalness: 0.02 }), true, true, 'trim');
    if (!this.neonBucket.empty) {
      this.neonMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1, 1, 1), fog: true });
      this.addMesh(this.neonBucket.build(), this.neonMat, false, false, 'neon');
    }

    // Gehwegplatten (Foto, 1,8 m) – die Bucket-UVs laufen in 4-m-Schritten
    const pv = photoPbrRepeat('sidewalk', 4 / 1.8, 4 / 1.8);
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      map: pv.map, roughnessMap: pv.roughnessMap, normalMap: pv.normalMap, color: new THREE.Color(1.12, 1.08, 1.02), roughness: 1, envMapIntensity: 1.0,
    });
    this.addMesh(this.sidewalkBucket.build(), this.sidewalkMat, false, true, 'sidewalks');

    // Fahrbahnmarkierungen
    const markGeo = new THREE.PlaneGeometry(1, 1);
    const markMat = (c: string) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.addInstanced(markGeo, markMat('#cfcabd'), this.markingsWhite, false, true);
    this.addInstanced(markGeo, markMat('#d4a52c'), this.markingsYellow, false, true);

    // Fassaden-, Dach- und Markisen-Details
    this.details.build(this.group);
    // Blinkende Warnlichter auf den Dächern
    this.beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.1, 0.1) });
    const bm = this.beacons.map((p) => new THREE.Matrix4().makeTranslation(p.x, p.y, p.z));
    this.addInstanced(new THREE.SphereGeometry(0.35, 8, 6), this.beaconMat, bm, false, false);
  }

  private finalizeLamps(): void {
    const metal = new THREE.MeshStandardMaterial({ color: '#2b2e33', metalness: 0.8, roughness: 0.4 });
    // moderne Mastleuchte: achteckiger Sockel, konischer Mast, geschwungener Ausleger, flacher LED-Kopf
    const parts: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(0.2, 0.26, 0.62, 8).translate(0, 0.31, 0),
      new THREE.CylinderGeometry(0.32, 0.32, 0.04, 8).translate(0, 0.02, 0),
      new THREE.CylinderGeometry(0.13, 0.16, 0.1, 16).translate(0, 0.67, 0),
      new THREE.CylinderGeometry(0.068, 0.115, 6.0, 16).translate(0, 3.7, 0),
      new THREE.CylinderGeometry(0.09, 0.09, 0.08, 16).translate(0, 2.2, 0),
      new THREE.BoxGeometry(0.1, 0.36, 0.035).translate(0, 1.25, -0.1), // Wartungsklappe
      new THREE.TubeGeometry(new THREE.CubicBezierCurve3(
        new THREE.Vector3(0, 6.6, 0), new THREE.Vector3(0, 7.55, 0), new THREE.Vector3(0, 7.45, 0.95), new THREE.Vector3(0, 7.34, 1.5)), 18, 0.055, 8),
      new RoundedBoxGeometry(0.4, 0.11, 0.78, 2, 0.04).rotateX(-0.06).translate(0, 7.3, 1.78),
      new THREE.BoxGeometry(0.3, 0.03, 0.18).translate(0, 7.38, 1.62), // Kühlrippen-Deckel
    ];
    for (const q of parts) q.deleteAttribute('uv');
    const lampGeo = mergeGeometries(parts.map((q) => (q.index ? q.toNonIndexed() : q)))!;
    this.addInstanced(lampGeo, metal, this.lampMatrices, true, false);

    const bulb = new THREE.PlaneGeometry(0.3, 0.62).rotateX(Math.PI / 2).translate(0, 7.235, 1.8);
    this.bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 5.4, 2.6), side: THREE.DoubleSide });
    this.addInstanced(bulb, this.bulbMat, this.lampMatrices, false, false);

    // Lichtfleck am Boden (additiv) – sieht aus wie echtes Licht, kostet fast nichts
    const pool = new THREE.PlaneGeometry(11, 11).rotateX(-Math.PI / 2).translate(0, 0.02, 1.75);
    const poolMat = this.poolMat = new THREE.MeshBasicMaterial({
      map: Tex.radialGlow(128, 'rgba(255,170,90,1)', 'rgba(255,140,60,0)'),
      color: new THREE.Color(0.4, 0.32, 0.24),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.addInstanced(pool, poolMat, this.lampMatrices, false, false);

    // Volumetrischer Lichtkegel (Fake): weicher Kegel, der nach unten ausblendet
    const cone = new THREE.ConeGeometry(2.6, 7.1, 24, 1, true).translate(0, 7.15 - 3.55, 1.75);
    const coneMat = this.coneMat = new THREE.ShaderMaterial({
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

  private buildPolice(x0: number, z0: number, x1: number, z1: number): void {
    const h = 14.15;
    const set = this.facadeSets.get('concrete')!;
    const fb = this.facadeBuckets.get('concrete')!;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    // Arrestzelle: Nische in der Front mit Gittern zur Straße (wer einsitzt, ist für alle sichtbar)
    const JW = 5.2, JD = 4, JH = 3.3;
    let rx1 = x1 - 1.6, rx0 = rx1 - JW;
    if (rx0 < cx + 5.6) { rx0 = x0 + 1.6; rx1 = rx0 + JW; }
    fb.setColor(new THREE.Color('#dfe6ee'));
    fb.wall(x0, z1, rx0, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(rx0, z1, rx1, z1, JH, h, set.tileWidth, set.tileHeight);
    fb.wall(rx1, z1, x1, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x1, z1, x1, z0, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x1, z0, x0, z0, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x0, z0, x0, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.setColor(null);
    this.roofBucket.top(cx, cz, w, d, h, 6);
    this.trimBucket.box(cx, h, cz, w + 0.4, 0.8, d + 0.4, 2);
    // blaues Band + Vordach
    const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.7, 0.1), new THREE.MeshStandardMaterial({ color: '#1d4fa8', roughness: 0.4 }));
    band.position.set(cx, 4.6, z1 + 0.06);
    this.group.add(band);
    this.trimBucket.box(cx, 3.6, z1 + 1.2, 10, 0.25, 2.4, 2);
    this.doorMats.push(buildEntrance(this.group, cx - 1.05, 0, z1, 0, 2.0, 3.0, 'steel'));
    this.doorMats.push(buildEntrance(this.group, cx + 1.05, 0, z1, 0, 2.0, 3.0, 'steel'));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.25), this.signMaterial('POLIZEI', '#4aa3ff'));
    sign.position.set(cx, 6.4, z1 + 0.12);
    this.group.add(sign);
    this.collision.add({ minX: x0, minZ: z0, maxX: rx0, maxZ: z1 });
    this.collision.add({ minX: rx1, minZ: z0, maxX: x1, maxZ: z1 });
    this.collision.add({ minX: rx0, minZ: z0, maxX: rx1, maxZ: z1 - JD });
    this.collision.add({ minX: rx0, minZ: z1 - 0.1, maxX: rx1, maxZ: z1 + 0.12 }); // Gitter
    this.buildJail(rx0, rx1, z1 - JD, z1, JH);
    this.buildingBoxes.push(new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, h + 1, z1 - JD)));
    this.policePoint.set(cx, CITY.curb, z1 + 2);
    this.lamps.push(new THREE.Vector3(cx, 5, z1 + 2.5));
  }

  /** Krankenhaus mit Notaufnahme: weiße Fassade, rotes Kreuz, Vordach über der Zufahrt */
  private buildHospital(x0: number, z0: number, x1: number, z1: number): void {
    const h = 17.4;
    const set = this.facadeSets.get('concrete')!;
    const fb = this.facadeBuckets.get('concrete')!;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    fb.setColor(new THREE.Color('#f4f7f6'));
    fb.wall(x0, z1, x1, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x1, z1, x1, z0, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x1, z0, x0, z0, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x0, z0, x0, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.setColor(null);
    this.roofBucket.top(cx, cz, w, d, h, 6);
    this.trimBucket.box(cx, h, cz, w + 0.4, 0.8, d + 0.4, 2);
    // Hubschrauber-Landeplatz auf dem Dach
    const padM = new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.8 });
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 0.12, 32), padM);
    pad.position.set(cx, h + 0.45, cz);
    this.group.add(pad);
    const hM = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 2, 2) });
    for (const [bx, bz, bw, bd] of [[-1.1, 0, 0.5, 3.2], [1.1, 0, 0.5, 3.2], [0, 0, 1.8, 0.5]] as const) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.02, bd), hM);
      m.position.set(cx + bx, h + 0.52, cz + bz);
      this.group.add(m);
    }
    // rotes Band, Vordach der Notaufnahme mit Stützen
    const red = new THREE.MeshStandardMaterial({ color: '#d7263d', roughness: 0.45 });
    const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.55, 0.1), red);
    band.position.set(cx, 4.4, z1 + 0.06);
    this.group.add(band);
    this.trimBucket.box(cx, 3.7, z1 + 2.2, 12, 0.3, 4.4, 2);
    for (const sx of [-5.6, 5.6]) this.trimBucket.box(cx + sx, 1.85, z1 + 4.1, 0.3, 3.7, 0.3, 2);
    this.collision.add({ minX: cx - 5.75, minZ: z1 + 3.95, maxX: cx - 5.45, maxZ: z1 + 4.25 });
    this.collision.add({ minX: cx + 5.45, minZ: z1 + 3.95, maxX: cx + 5.75, maxZ: z1 + 4.25 });
    this.doorMats.push(buildEntrance(this.group, cx - 1.05, 0, z1, 0, 2.0, 3.0, 'steel'));
    this.doorMats.push(buildEntrance(this.group, cx + 1.05, 0, z1, 0, 2.0, 3.0, 'steel'));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), this.signMaterial('NOTAUFNAHME', '#ff4a5a'));
    sign.position.set(cx, 5.9, z1 + 0.12);
    this.group.add(sign);
    // leuchtendes rotes Kreuz hoch an der Fassade
    const crossM = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 0.6, 0.7), fog: true });
    for (const [cw, ch] of [[3.4, 1.1], [1.1, 3.4]] as const) {
      const c = new THREE.Mesh(new THREE.PlaneGeometry(cw, ch), crossM);
      c.position.set(cx + w / 2 - 4, h - 3.4, z1 + 0.12);
      this.group.add(c);
    }
    const name = new THREE.Mesh(new THREE.PlaneGeometry(12, 2), this.signMaterial('ST. SOLARA KLINIK', '#ffffff'));
    name.position.set(cx - 3, h - 3.4, z1 + 0.12);
    this.group.add(name);
    this.collision.add({ minX: x0, minZ: z0, maxX: x1, maxZ: z1 });
    this.buildingBoxes.push(new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(x1, h + 1, z1)));
    this.hospitalPoint.set(cx, CITY.curb, z1 + 2);
    this.lamps.push(new THREE.Vector3(cx, 3.4, z1 + 2.2));
  }

  /** Jobcenter (Büro, westlich) und Betriebshof (östlich, offen zur Straße) */
  private buildJobcenter(x0: number, z0: number, x1: number, z1: number): void {
    const split = x0 + (x1 - x0) * 0.55;
    const h = 12.6;
    const set = this.facadeSets.get('stucco')!;
    const fb = this.facadeBuckets.get('stucco')!;
    const ox1 = split, cx = (x0 + ox1) / 2, cz = (z0 + z1) / 2, w = ox1 - x0, d = z1 - z0;
    fb.setColor(new THREE.Color('#f3e4c4'));
    fb.wall(x0, z1, ox1, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(ox1, z1, ox1, z0, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(ox1, z0, x0, z0, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x0, z0, x0, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.setColor(null);
    this.roofBucket.top(cx, cz, w, d, h, 6);
    this.trimBucket.box(cx, h, cz, w + 0.4, 0.8, d + 0.4, 2);
    // türkises Band, Vordach, Doppeltür
    const teal = new THREE.MeshStandardMaterial({ color: '#14a39a', roughness: 0.4 });
    const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.6, 0.1), teal);
    band.position.set(cx, 4.5, z1 + 0.06);
    this.group.add(band);
    this.trimBucket.box(cx, 3.5, z1 + 1.3, 8, 0.25, 2.6, 2);
    this.doorMats.push(buildEntrance(this.group, cx - 1.05, 0, z1, 0, 2.0, 3.0, 'dark'));
    this.doorMats.push(buildEntrance(this.group, cx + 1.05, 0, z1, 0, 2.0, 3.0, 'dark'));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9.5, 2.3), this.signMaterial('JOBCENTER', '#3dffa8'));
    sign.position.set(cx, 6.3, z1 + 0.12);
    this.group.add(sign);
    const sub = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.1), this.signMaterial('ARBEIT FÜR ALLE', '#ffffff'));
    sub.position.set(cx, h - 2.2, z1 + 0.12);
    this.group.add(sub);
    this.collision.add({ minX: x0, minZ: z0, maxX: ox1, maxZ: z1 });
    this.buildingBoxes.push(new THREE.Box3(new THREE.Vector3(x0, 0, z0), new THREE.Vector3(ox1, h + 1, z1)));
    this.jobcenterPoint.set(cx, CITY.curb, z1 + 2);
    this.lamps.push(new THREE.Vector3(cx, 3.3, z1 + 2.4));
    // Betriebshof
    const yx0 = split + 0.6;
    buildYard(this.group, this.collision, yx0, z0, x1, z1, CITY.curb, (t, c) => this.signMaterial(t, c));
    // Ladezone auf der Straße vor dem Tor
    const lx = (yx0 + x1) / 2, lz = z1 + CITY.sidewalk + 2.3;
    this.depotPoint.set(lx, 0, lz);
    const paint = new THREE.MeshBasicMaterial({ color: '#f2c230', fog: true });
    const L = 9, W = 3.2;
    for (const [px, pz, pw, pd] of [[lx, lz - W / 2, L, 0.15], [lx, lz + W / 2, L, 0.15], [lx - L / 2, lz, 0.15, W], [lx + L / 2, lz, 0.15, W]] as const) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(pw, pd), paint);
      m.rotation.x = -Math.PI / 2;
      m.position.set(px, 0.018, pz);
      this.group.add(m);
    }
    const word = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.0), this.signMaterial('LADEZONE', '#f2c230'));
    word.rotation.x = -Math.PI / 2;
    word.position.set(lx, 0.02, lz);
    this.group.add(word);
    this.lamps.push(new THREE.Vector3(lx, 5, z1 + 1));
  }

  /** Zelle: Wände, Boden, Decke mit Licht, Pritsche, Gitterfront mit Tür und Schild */
  private buildJail(x0: number, x1: number, z0: number, z1: number, h: number): void {
    const y0 = CITY.curb;
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const wall = new THREE.MeshStandardMaterial({ color: '#b9bec6', roughness: 0.8 });
    const g = new THREE.Group();
    const plane = (pw: number, ph: number, m: THREE.Material, x: number, y: number, z: number, ry: number, rx = 0) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), m);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0, 'YXZ');
      mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };
    plane(w, h, wall, cx, y0 + h / 2, z0, 0); // Rückwand
    plane(d, h, wall, x0, y0 + h / 2, cz, Math.PI / 2); // links
    plane(d, h, wall, x1, y0 + h / 2, cz, -Math.PI / 2); // rechts
    plane(w, d, new THREE.MeshStandardMaterial({ color: '#7d8088', roughness: 0.9 }), cx, y0 + 0.012, cz, 0, -Math.PI / 2); // Boden
    plane(w, d, new THREE.MeshStandardMaterial({ color: '#9da2aa', roughness: 0.9 }), cx, y0 + h, cz, 0, Math.PI / 2); // Decke
    // Sockelstreifen + Deckenleuchte
    const dark = new THREE.MeshStandardMaterial({ color: '#3a3f48', roughness: 0.6 });
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.9, 0.03), new THREE.MeshStandardMaterial({ color: '#5b6b80', roughness: 0.7 }));
    strip.position.set(cx, y0 + 0.45, z0 + 0.016);
    g.add(strip);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.3), new THREE.MeshStandardMaterial({ color: '#fff', emissive: new THREE.Color('#fff3d6'), emissiveIntensity: 1.6 }));
    lamp.position.set(cx, y0 + h - 0.03, cz - 0.4);
    g.add(lamp);
    // Pritsche an der Rückwand
    const bench = new THREE.Mesh(new THREE.BoxGeometry(w - 1.2, 0.12, 0.7), new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.7 }));
    bench.position.set(cx - 0.3, y0 + 0.48, z0 + 0.38);
    bench.castShadow = bench.receiveShadow = true;
    g.add(bench);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.6), dark);
      leg.position.set(cx - 0.3 + sx * ((w - 1.2) / 2 - 0.2), y0 + 0.21, z0 + 0.38);
      g.add(leg);
    }
    // Gitterstäbe
    const steel = new THREE.MeshStandardMaterial({ color: '#2c3038', metalness: 0.8, roughness: 0.35 });
    const n = Math.floor(w / 0.15);
    const bars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.022, h, 8), steel, n);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      m4.makeTranslation(x0 + (i + 0.5) * (w / n), y0 + h / 2, z1 - 0.02);
      bars.setMatrixAt(i, m4);
    }
    bars.castShadow = true;
    g.add(bars);
    for (const y of [0.08, 1.05, 2.1, h - 0.08]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, 0.06), steel);
      rail.position.set(cx, y0 + y, z1 - 0.02);
      g.add(rail);
    }
    // Tür im Gitter: Rahmen und Schloss
    const dx = x1 - 1.3;
    for (const x of [dx - 0.5, dx + 0.5]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, 0.08), steel);
      post.position.set(x, y0 + h / 2, z1 - 0.02);
      g.add(post);
    }
    const lock = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.1), new THREE.MeshStandardMaterial({ color: '#b08d3a', metalness: 0.7, roughness: 0.4 }));
    lock.position.set(dx - 0.42, y0 + 1.05, z1 + 0.02);
    g.add(lock);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), this.signMaterial('ARREST', '#ff4a5a'));
    sign.position.set(cx, y0 + h + 0.55, z1 + 0.13);
    g.add(sign);
    this.group.add(g);
    this.jail.set(x0 + 0.35, z0 + 0.35, x1 - 0.35, z1 - 0.3);
    this.lamps.push(new THREE.Vector3(cx, y0 + h + 1.2, z1 + 1.5));
  }

  /** Tuning-Werkstatt mit offener Halle zum Hineinfahren (Front nach Süden). */
  private buildTuning(x0: number, z0: number, x1: number, z1: number): void {
    const h = 9.5, bayH = 4.8, bayW = 9, bayD = 10;
    const set = this.facadeSets.get('concrete')!;
    const fb = this.facadeBuckets.get('concrete')!;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    const bx0 = cx - bayW / 2, bx1 = cx + bayW / 2, bz0 = z1 - bayD;
    const y0 = CITY.curb;
    fb.setColor(new THREE.Color('#5a5f6c'));
    fb.wall(x0, z1, bx0, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(bx1, z1, x1, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(bx0, z1, bx1, z1, bayH, h, set.tileWidth, set.tileHeight);
    fb.wall(x1, z1, x1, z0, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x1, z0, x0, z0, 0, h, set.tileWidth, set.tileHeight);
    fb.wall(x0, z0, x0, z1, 0, h, set.tileWidth, set.tileHeight);
    fb.setColor(null);
    this.roofBucket.top(cx, cz, w, d, h, 6);
    this.trimBucket.box(cx, h, cz, w + 0.4, 0.8, d + 0.4, 2);

    // Halle innen: glänzender Boden, dunkle Wände, Lichtleisten, Neon
    const inner = new THREE.MeshStandardMaterial({ color: '#23262e', roughness: 0.7, metalness: 0.1 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(bayW, bayD).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#15171c', roughness: 0.18, metalness: 0.5, envMapIntensity: 1.4 }));
    floor.position.set(cx, y0 + 0.012, z1 - bayD / 2);
    floor.receiveShadow = true;
    const mkPlane = (pw: number, ph: number, x: number, y: number, z: number, ry: number, rx = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), inner);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, 0, 'YXZ');
      this.group.add(m);
    };
    mkPlane(bayD, bayH, bx0 + 0.02, y0 + bayH / 2, z1 - bayD / 2, Math.PI / 2);
    mkPlane(bayD, bayH, bx1 - 0.02, y0 + bayH / 2, z1 - bayD / 2, -Math.PI / 2);
    mkPlane(bayW, bayH, cx, y0 + bayH / 2, bz0 + 0.02, 0);
    mkPlane(bayW, bayD, cx, y0 + bayH - 0.02, z1 - bayD / 2, 0, Math.PI / 2);
    this.group.add(floor);
    const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.2, 3.4) });
    for (const x of [-2.6, 0, 2.6]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, bayD - 1.5), strip);
      l.position.set(cx + x, y0 + bayH - 0.06, z1 - bayD / 2);
      this.group.add(l);
    }
    const pink = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.5, 2.2) });
    for (const [x, z, sx, sz] of [[bx0 + 0.05, z1 - bayD / 2, 0.06, bayD], [bx1 - 0.05, z1 - bayD / 2, 0.06, bayD], [cx, bz0 + 0.05, bayW, 0.06]] as const) {
      const n = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.07, sz), pink);
      n.position.set(x, y0 + 0.9, z);
      this.group.add(n);
    }
    const inSign = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), this.signMaterial('NEON MOTORS', '#38e8ff'));
    inSign.position.set(cx, y0 + 3, bz0 + 0.08);
    this.group.add(inSign);
    // Werkzeug & Reifenstapel
    const tireM = new THREE.MeshStandardMaterial({ color: '#0d0d0f', roughness: 0.85 });
    const tireG = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 18);
    for (let i = 0; i < 4; i++) {
      const t = new THREE.Mesh(tireG, tireM);
      t.position.set(bx1 - 0.6, y0 + 0.13 + i * 0.27, bz0 + 0.7);
      t.castShadow = true;
      this.group.add(t);
    }
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1, 0.6), new THREE.MeshStandardMaterial({ color: '#c1121f', roughness: 0.4, metalness: 0.3 }));
    box.position.set(bx0 + 0.8, y0 + 0.5, bz0 + 0.6);
    box.castShadow = true;
    this.group.add(box);
    // Schild außen
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 2.5), this.signMaterial('TUNING', '#ff3fb4'));
    sign.position.set(cx, bayH + 1.9, z1 + 0.12);
    this.group.add(sign);

    for (const c of [
      { minX: x0, minZ: z0, maxX: x1, maxZ: bz0 },
      { minX: x0, minZ: bz0, maxX: bx0, maxZ: z1 },
      { minX: bx1, minZ: bz0, maxX: x1, maxZ: z1 },
    ]) {
      this.collision.add(c);
      this.buildingBoxes.push(new THREE.Box3(new THREE.Vector3(c.minX, 0, c.minZ), new THREE.Vector3(c.maxX, h + 1, c.maxZ)));
    }
    this.buildingBoxes.push(new THREE.Box3(new THREE.Vector3(bx0, bayH + y0, bz0), new THREE.Vector3(bx1, h + 1, z1)));
    this.tuningPoint.set(cx, y0, z1 - bayD / 2 + 0.5);
    this.lamps.push(new THREE.Vector3(cx, y0 + bayH - 0.3, z1 - bayD / 2));
  }

  /** Eingänge der kaufbaren Wohnungen: Vordach, warmes Licht, Neonschild. */
  /** Feste Auswahl an Läden über die Stadt verteilt (Abstand ≥ 70 m), mit eigenem Ausleger-Schild */
  private buildRobSpots(): void {
    const keep = [...this.reserved, { x: this.hqRecruitPoint.x, z: this.hqRecruitPoint.z }, { x: this.tuningPoint.x, z: this.tuningPoint.z }, { x: this.hospitalPoint.x, z: this.hospitalPoint.z }, { x: this.policePoint.x, z: this.policePoint.z }, { x: this.jobcenterPoint.x, z: this.jobcenterPoint.z }];
    const picked: typeof this.storeCands = [];
    // Bank: der Laden mit langer Front, der am nächsten an Downtown (Mitte) liegt
    let bank: (typeof this.storeCands)[number] | null = null;
    for (const c of this.storeCands) {
      if (c.len < 9 || keep.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 14)) continue;
      if (!bank || Math.hypot(c.x, c.z) < Math.hypot(bank.x, bank.z) - 1e-6) bank = c;
    }
    if (bank) {
      keep.push({ x: bank.x, z: bank.z });
      this.robSpots.push({ id: 'bank', name: 'Solara Bay Savings', x: bank.x + bank.nx * 1.6, z: bank.z + bank.nz * 1.6, nx: bank.nx, nz: bank.nz, loot: [4000, 7000], bank: true });
      this.buildBankFront(bank);
    }
    // Kandidaten der Reihe nach (Bauordnung ist bei allen gleich), gleichmäßig über die Liste verteilt
    const n = this.storeCands.length;
    for (let k = 0; k < n && picked.length < ROB_SHOPS.length; k++) {
      const c = this.storeCands[(k * 7919) % n];
      if (keep.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 14)) continue;
      if (bank && Math.hypot(bank.x - c.x, bank.z - c.z) < 60) continue;
      if (picked.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 70)) continue;
      picked.push(c);
    }
    // Waffenladen: ein weiterer Laden, nicht zu nah an Bank und Überfall-Läden, möglichst zentral
    let gun: (typeof this.storeCands)[number] | null = null;
    for (const c of this.storeCands) {
      if (keep.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 30)) continue;
      if (bank && Math.hypot(bank.x - c.x, bank.z - c.z) < 50) continue;
      if (picked.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 40)) continue;
      if (!gun || Math.hypot(c.x - 60, c.z) < Math.hypot(gun.x - 60, gun.z)) gun = c;
    }
    if (gun) {
      this.gunShopPoint.set(gun.x + gun.nx * 1.4, CITY.curb, gun.z + gun.nz * 1.4);
      this.gunShopNormal = { x: gun.nx, z: gun.nz };
      this.buildGunShopFront(gun);
      // keine Palme vor dem Schild
      for (let i = this.palmSpots.length - 1; i >= 0; i--) {
        const q = this.palmSpots[i];
        if (Math.hypot(q.x - this.gunShopPoint.x, q.z - this.gunShopPoint.z) < 5.5) this.palmSpots.splice(i, 1);
      }
    }
    picked.forEach((c, i) => {
      const shop = ROB_SHOPS[i];
      this.robSpots.push({ id: `r${i}`, name: shop.name, x: c.x + c.nx * 1.4, z: c.z + c.nz * 1.4, nx: c.nx, nz: c.nz, loot: shop.loot });
      // Ausleger-Schild quer zur Fassade über der Tür: dunkler Kasten, Leuchtschrift auf beiden Seiten
      const rot = Math.atan2(c.nx, c.nz);
      const cx = c.x + c.nx * 1.45, cz = c.z + c.nz * 1.45, y = CITY.curb + 3.1;
      const box = new THREE.Mesh(new THREE.BoxGeometry(c.nx !== 0 ? 2.75 : 0.07, 0.78, c.nz !== 0 ? 2.75 : 0.07), new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.5, metalness: 0.4 }));
      box.position.set(cx, y, cz);
      this.group.add(box);
      const mat = this.signMaterial(shop.sign, shop.color);
      for (const side of [1, -1]) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), mat);
        // Seitenrichtung (parallel zur Fassade) = (nz, −nx)
        sign.position.set(cx + c.nz * 0.045 * side, y, cz - c.nx * 0.045 * side);
        sign.rotation.y = rot + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
        this.group.add(sign);
      }
    });
  }

  /** Waffenladen: rote Leuchtschrift über der Tür, vergitterte Schaufenster, Zielscheiben-Emblem */
  private buildGunShopFront(c: { x: number; z: number; nx: number; nz: number; gf: number; len: number }): void {
    const rot = Math.atan2(c.nx, c.nz);
    const along = { x: c.nz, z: -c.nx };
    const dark = new THREE.MeshStandardMaterial({ color: '#141518', roughness: 0.4, metalness: 0.5 });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(c.nx !== 0 ? 0.42 : 5.4, 0.7, c.nz !== 0 ? 0.42 : 5.4), dark);
    beam.position.set(c.x + c.nx * 0.3, CITY.curb + 3.0, c.z + c.nz * 0.3);
    this.group.add(beam);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 0.66), this.signMaterial('WAFFEN · MUNITION', '#ff4b3a'));
    sign.position.set(c.x + c.nx * 0.53, CITY.curb + 3.0, c.z + c.nz * 0.53);
    sign.rotation.y = rot;
    this.group.add(sign);
    // Gitter vor den Schaufenstern links und rechts der Tür
    const bar = new THREE.MeshStandardMaterial({ color: '#3a3d44', roughness: 0.35, metalness: 0.85 });
    for (const side of [-1, 1]) {
      for (let k = 0; k < 7; k++) {
        const off = side * (1.3 + k * 0.22);
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.7, 6), bar);
        b.position.set(c.x + c.nx * 0.12 + along.x * off, CITY.curb + 1.35, c.z + c.nz * 0.12 + along.z * off);
        this.group.add(b);
      }
    }
    // Auslage hinter dem Gitter: dunkle Lochwand mit Waffen-Silhouetten
    const disp = document.createElement('canvas');
    disp.width = 256; disp.height = 256;
    const dx2 = disp.getContext('2d')!;
    dx2.fillStyle = '#7a7f88';
    dx2.fillRect(0, 0, 256, 256);
    dx2.fillStyle = '#5b5f68';
    for (let yy = 8; yy < 256; yy += 16) for (let xx = 8; xx < 256; xx += 16) dx2.fillRect(xx, yy, 3, 3);
    dx2.fillStyle = '#121316';
    const gunShape = (y: number, len: number, stock: boolean) => {
      dx2.fillRect(28, y, len, 9);
      dx2.fillRect(28 + len * 0.35, y + 9, 10, 18);
      if (stock) dx2.fillRect(18, y + 2, 26, 16);
      dx2.fillRect(28 + len * 0.55, y + 9, 8, 14);
    };
    gunShape(30, 190, true);
    gunShape(84, 170, true);
    gunShape(138, 120, false);
    dx2.fillStyle = '#c9a24a';
    dx2.fillRect(20, 200, 216, 4);
    dx2.fillStyle = '#ff4b3a';
    dx2.font = 'bold 26px sans-serif';
    dx2.fillText('AB LEVEL 4', 52, 238);
    const dtex = new THREE.CanvasTexture(disp);
    dtex.colorSpace = THREE.SRGBColorSpace;
    const dmat = new THREE.MeshStandardMaterial({ map: dtex, emissive: '#ffffff', emissiveMap: dtex, emissiveIntensity: 0.45, roughness: 0.7 });
    for (const side of [-1, 1]) {
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), dmat);
      pl.position.set(c.x + c.nx * 0.07 + along.x * side * 1.95, CITY.curb + 1.35, c.z + c.nz * 0.07 + along.z * side * 1.95);
      pl.rotation.y = rot;
      this.group.add(pl);
    }
    // Zielscheibe als Emblem neben der Schrift
    const cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const x = cv.getContext('2d')!;
    for (let r = 6; r >= 1; r--) {
      x.fillStyle = r % 2 ? '#ff4b3a' : '#fff4ec';
      x.beginPath();
      x.arc(64, 64, r * 10.5, 0, Math.PI * 2);
      x.fill();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.42, 28), new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.9, roughness: 0.5 }));
    disc.position.set(c.x + c.nx * 0.54 + along.x * 2.95, CITY.curb + 3.0, c.z + c.nz * 0.54 + along.z * 2.95);
    disc.rotation.y = rot;
    this.group.add(disc);
  }

  /** Bankfassade: goldene Leuchtschrift über dem Eingang, Säulen links und rechts, Stufe */
  private buildBankFront(c: { x: number; z: number; nx: number; nz: number; gf: number; len: number }): void {
    const rot = Math.atan2(c.nx, c.nz);
    const along = { x: c.nz, z: -c.nx };
    const stone = new THREE.MeshStandardMaterial({ color: '#e8e0cf', roughness: 0.55 });
    // Gebälk über den Säulen, darauf die Leuchtschrift (unter einer eventuellen Markise gut lesbar)
    const beam = new THREE.Mesh(new THREE.BoxGeometry(c.nx !== 0 ? 0.5 : 5.0, 0.62, c.nz !== 0 ? 0.5 : 5.0), new THREE.MeshStandardMaterial({ color: '#17181c', roughness: 0.35, metalness: 0.3 }));
    beam.position.set(c.x + c.nx * 0.4, CITY.curb + 2.95, c.z + c.nz * 0.4);
    beam.castShadow = true;
    this.group.add(beam);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.62), this.signMaterial('SOLARA BAY SAVINGS', '#ffd86b'));
    sign.position.set(c.x + c.nx * 0.67, CITY.curb + 2.95, c.z + c.nz * 0.67);
    sign.rotation.y = rot;
    this.group.add(sign);
    const brass = new THREE.MeshStandardMaterial({ color: '#c9a24a', roughness: 0.3, metalness: 0.9 });
    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 2.64, 16), stone);
      col.position.set(c.x + c.nx * 0.4 + along.x * side * 2.2, CITY.curb + 1.32, c.z + c.nz * 0.4 + along.z * side * 2.2);
      col.castShadow = true;
      this.group.add(col);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.03, 6, 16).rotateX(Math.PI / 2), brass);
      ring.position.set(col.position.x, CITY.curb + 0.35, col.position.z);
      this.group.add(ring);
    }
    const step = new THREE.Mesh(new THREE.BoxGeometry(c.nx !== 0 ? 1.1 : 5.2, 0.12, c.nz !== 0 ? 1.1 : 5.2), stone);
    step.position.set(c.x + c.nx * 0.55, CITY.curb + 0.06, c.z + c.nz * 0.55);
    step.receiveShadow = true;
    this.group.add(step);
  }

  private buildPropertyDoors(): void {
    const sw = CITY.sidewalk;
    for (const p of PROPERTY_SPOTS) {
      const b = this.blocks.find((x) => x.ix === p.ix && x.iz === p.iz)!;
      // Fassade liegt an der Innenkante des Gehwegs
      const south = p.edge === 0;
      const fx = south ? b.cx + 6 : b.x1 - sw;
      const fz = south ? b.z1 - sw : b.cz - 4;
      const ox = south ? 0 : 1, oz = south ? 1 : 0;
      const rot = Math.atan2(ox, oz);
      this.doorMats.push(buildEntrance(this.group, fx, CITY.curb, fz, rot, 2.2, 2.75, 'brass'));
      this.reserved.push({ x: fx, z: fz });
      const frameM = new THREE.MeshStandardMaterial({ color: '#d9c7a0', roughness: 0.4, metalness: 0.6 });
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.18, 0.2), frameM);
      frame.position.set(fx + ox * 0.1, CITY.curb + 2.9, fz + oz * 0.1);
      frame.rotation.y = rot;
      this.group.add(frame);
      // Vordach
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.16, 1.8), new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.5 }));
      canopy.position.set(fx + ox * 0.9, CITY.curb + 3.3, fz + oz * 0.9);
      canopy.rotation.y = rot;
      canopy.castShadow = true;
      canopy.name = 'entry-canopy';
      this.group.add(canopy);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1), this.signMaterial(p.sign, p.color));
      sign.position.set(fx + ox * 1.81, CITY.curb + 3.95, fz + oz * 1.81);
      sign.rotation.y = rot;
      this.group.add(sign);
      this.lamps.push(new THREE.Vector3(fx + ox * 1.2, CITY.curb + 3, fz + oz * 1.2));
      this.properties.push({
        id: p.id, name: p.name, price: p.price, tier: p.tier,
        door: new THREE.Vector3(fx + ox * 1.4, CITY.curb, fz + oz * 1.4), heading: rot,
      });
    }
  }

  /** Promenade, Sandstrand mit Gefälle ins Meer, Sonnenschirme, Liegen, Rettungstürme, Palmen. */
  private buildBeach(): void {
    const x0 = CITY.half, x1 = CITY.shore + 80, size = WORLD.maxZ - WORLD.minZ + 400;
    const s = photoPbrRepeat('sand', 4, 4);
    const segX = 60;
    const g = new THREE.PlaneGeometry(x1 - x0, size, segX, 1).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (WORLD.minZ + WORLD.maxZ) / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      pos.setY(i, -Math.max(0, x - (CITY.shore - 4)) * 0.035 + (x < x0 + 7 ? 0 : 0));
      uv.setXY(i, x / 8, pos.getZ(i) / 8);
    }
    g.computeVertexNormals();
    // Foto-Sand (Körnung echt, Farbe auf hellen Strandsand umgefärbt)
    const sandM = new THREE.MeshStandardMaterial({ map: s.map, roughnessMap: s.roughnessMap, normalMap: s.normalMap, color: new THREE.Color(1.07, 1.0, 0.88), normalScale: new THREE.Vector2(1.4, 1.4), roughness: 1 });
    antiTile(sandM, 0.4);
    const sandMesh = new THREE.Mesh(g, sandM);
    sandMesh.receiveShadow = true;
    sandMesh.name = 'beach';
    this.group.add(sandMesh);

    // Promenade (gepflasterter Streifen) mit Palmen und Laternen
    const promW = 6;
    this.sidewalkBucket.box(x0 + promW / 2, 0, 0, promW, CITY.curb, CITY.size, 4);
    for (let z = -CITY.half + 6; z < CITY.half; z += 11) {
      this.palmSpots.push({ x: x0 + promW - 1, y: CITY.curb, z: z + this.rng.range(-1.5, 1.5), s: this.rng.range(0.95, 1.25) });
    }
    for (let z = -CITY.half + 12; z < CITY.half; z += 26) {
      const px = x0 + 0.8;
      this.lampMatrices.push(new THREE.Matrix4().compose(new THREE.Vector3(px, CITY.curb, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2), new THREE.Vector3(1, 1, 1)));
      this.lamps.push(new THREE.Vector3(px - 1.75, 7.3, z));
      // Bank mit Blick aufs Meer
      if (z + 13 < CITY.half - 4) {
        this.place('bench', x0 + 3.4, z + 13, Math.PI / 2, 0, 1.15, 0.4);
        this.place('trashcan', x0 + 3.0, z + 15, 0, 0.3);
      }
    }
    // Strandmöbel
    const colors = ['#ff6f91', '#2ec4b6', '#ffbf69', '#ffffff', '#8ecae6', '#e63946'];
    for (let i = 0; i < 70; i++) {
      const z = this.rng.range(-CITY.half + 5, CITY.half - 5);
      const x = this.rng.range(x0 + promW + 6, CITY.shore - 8);
      this.umbrellas.push({
        m: new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(this.rng.range(-0.12, 0.12), 0, this.rng.range(-0.12, 0.12))), new THREE.Vector3(1, 1, 1)),
        c: new THREE.Color(this.rng.pick(colors)),
      });
      if (this.rng.chance(0.8)) {
        const yaw = this.rng.range(-0.4, 0.4) + Math.PI / 2;
        for (const off of [-0.8, 0.8]) {
          this.loungers.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 1.6, 0, z + off), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1)));
        }
      }
    }
    for (let i = 0; i < 25; i++) {
      this.palmSpots.push({ x: this.rng.range(x0 + 9, CITY.shore - 14), y: 0, z: this.rng.range(-CITY.half, CITY.half), s: this.rng.range(0.9, 1.3) });
    }
    // Rettungstürme und Volleyballfelder (Details in BeachProps)
    const towerColors = ['#ff8fab', '#7bdff2', '#fcd34d'];
    for (let i = 0; i < 4; i++) this.beach.towers.push({ x: CITY.shore - 18, z: -110 + i * 72, color: new THREE.Color(towerColors[i % 3]) });
    this.beach.courts.push({ x: x0 + promW + 14, z: 0 }, { x: x0 + promW + 14, z: 70 });
    // Angelstege und Fischmarkt (Jobcenter: Angeln)
    const sign = (t: string, c: string) => this.signMaterial(t, c);
    for (const z of [-150, -72, 6, 140]) {
      buildJetty(this.group, CITY.shore, z, sign);
      this.fishSpots.push(new THREE.Vector3(CITY.shore + JETTY.to - 0.9, JETTY_Y, z));
    }
    const mx = x0 + promW + 4.5, mz = -46;
    buildFishMarket(this.group, this.collision, mx, mz, sign);
    this.fishMarketPoint.set(mx - 1.4, 0, mz);
    for (let i = this.palmSpots.length - 1; i >= 0; i--) {
      const q = this.palmSpots[i];
      if (Math.hypot(q.x - mx, q.z - mz) < 4.5) this.palmSpots.splice(i, 1);
    }
    // keine Schirme/Liegen auf den Feldern und an den Türmen
    const free = (x: number, z: number) => !this.beach.onCourt(x, z) && !this.beach.towers.some((t) => Math.abs(x - t.x) < 4 && Math.abs(z - t.z) < 4)
      && Math.hypot(x - mx, z - mz) > 7 && !this.fishSpots.some((f) => Math.abs(z - f.z) < 3 && x > CITY.shore - 9);
    this.umbrellas = this.umbrellas.filter((u) => { const p = new THREE.Vector3().setFromMatrixPosition(u.m); return free(p.x, p.z); });
    this.loungers = this.loungers.filter((m) => { const p = new THREE.Vector3().setFromMatrixPosition(m); return free(p.x, p.z); });
  }

  private finalizeProps(): void {
    this.beach.build(this.group, this.umbrellas, this.loungers, this.lite, (bx) => this.collision.add(bx));
    if (this.dumpsters.length) {
      const g = mergeGeometries([
        new THREE.BoxGeometry(1.9, 1.15, 1.2).translate(0, 0.6, 0),
        new THREE.BoxGeometry(2.0, 0.08, 1.3).rotateX(-0.12).translate(0, 1.24, 0),
      ])!;
      this.addInstanced(g, new THREE.MeshStandardMaterial({ color: '#1e3a2a', metalness: 0.6, roughness: 0.55 }), this.dumpsters, true, true);
    }
    // Echte Straßenmöbel; ohne Modelle bleiben nur die einfachen Müllsäcke
    const bagMats = this.bags.map((b) => new THREE.Matrix4().compose(new THREE.Vector3(b.x, CITY.curb, b.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw), new THREE.Vector3(b.s, b.s, b.s)));
    this.bagMats = bagMats;
    if (!this.addPropModels() && this.bags.length) {
      // bis die Requisiten nachgeladen sind: einfache Müllsäcke
      const old = this.bags.map((b) => new THREE.Matrix4().compose(new THREE.Vector3(b.x, CITY.curb + b.s * 0.25, b.z), new THREE.Quaternion(), new THREE.Vector3(b.s * 0.45, b.s * 0.36, b.s * 0.5)));
      this.bagFallback = this.addInstanced(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshPhysicalMaterial({ color: '#0d0d0f', roughness: 0.25, clearcoat: 0.6 }), old, true, true);
    }
  }

  private bagMats: THREE.Matrix4[] = [];
  private bagFallback: THREE.InstancedMesh | null = null;
  private propsAdded = false;

  /** Echte Straßenmöbel einsetzen, sobald die Requisiten geladen sind. true = erledigt. */
  addPropModels(): boolean {
    if (this.propsAdded) return true;
    if (!propParts('bench')) return false;
    this.propsAdded = true;
    addPropInstances(this.group, 'trashbag', this.bagMats, true, true);
    if (this.bagFallback) {
      this.bagFallback.removeFromParent();
      this.bagFallback.geometry.dispose();
      (this.bagFallback.material as THREE.Material).dispose();
      this.bagFallback = null;
    }
    addPropInstances(this.group, 'bench', this.furniture.bench, true, true);
    addPropInstances(this.group, 'hydrant', this.furniture.hydrant, false, true);
    addPropInstances(this.group, 'trashcan', this.furniture.trashcan, true, true);
    addPropInstances(this.group, 'trashcanRusty', this.furniture.trashcanRusty, true, true);
    addPropInstances(this.group, 'utilityBox', this.furniture.utilityBox, true, true);
    return true;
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
