import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COVER_PARTS, CRANE, hash32, CollisionWorld, INTERIOR_PROPS, isCoverProp, PLACE_KINDS, STREET_PROPS, type CoverPropKind, type InteriorKind, type Brush, type Decor, type MapDef, type MaterialId, type Ramp, type StreetPropKind, type ThemeId } from '@strike/shared';
import { MAT_SPECS, matScale, paintMaterial, surfaceMaterial, textTexture, wallMaterial, WET, WET_H, WET_MIN, WET_RON, WET_SIZE } from './textures';
import { buildGround, type GroundStats } from './ground';
import { buildDressing, type DressingStats } from './dressing';
import { lightSetup, skyKey, themeFor, type ThemeDef } from './themes';
import { SKIES } from './assetManifest.gen';
import type { GiVolume } from './gi/volume';
import { ProbeMaps } from './gi/probes';
import { planProbes } from './gi/probePlan';
import { buildTrees, isTree, planTrees } from './trees';
import { drawRooms, roomAt } from './gardenRooms';
import type { HousePart } from './gardenFace';
import { drawHouses } from './gardenHouses';
import { buildSpray } from './waterSpray';
import { LINING, planLinings, type Lining } from './roomWalls';
import { drawLids, drawTrims } from './roomDetails';
import { artGeometry, artTexture, drawFrames, planArt } from './wallArt';
import { buildContainers, isContainer } from './containers';
import { PlaceKit } from './placeKit';
import { atlasTheme } from './placeTextures';
import { DarkZones } from './darkPass';
import { CurfewFx } from './curfewFx';
import { drawPlace, HANGING_PLACES } from './places';
import { ControlsFx } from './controlsFx';
import { MonoTrain } from './monoTrain';
import { canopyGeometry, canopyTexture, machineGeometry, machineScreen, machineTexture, rugTexture, stallGeometry } from './market';
import { batchMeshes } from './batch';
import { buildDepthFill } from './depthFill';
import { declash } from './declash';
import { ShadowCache } from './shadowCache';
import { InstanceCull } from './instanceCull';
import { furnish, FURNITURE_PARTS, isInterior } from './furniture';
import { dressBare, fillColors } from './surfaceDetail';
import { getProp, instanceProp, preloadProps, propsFor, PART_OF, type PropId } from './props';
import { buildZoneDecor, stationObject } from './zoneDecor';
import { Motes } from './motes';
import { heightAt, Rain } from './rain';
import { buildMountains, loadMountains, MOUNTAIN_RING } from './mountains';
import { buildLandmark, scaleUv, windowTexture } from './landmarks';
import { coverKit, HESCO_TINT, hescoDetails, hescoGeometry, hescoMaterial, kiosk, KioskLights, kioskMaterial, ledBlock, powerUnit, type BoxFn } from './covers';
import { bevelSize, chamferedBox, exposedEdges, SolidIndex } from './bevel';
import { isWall, planWall, roomTone, skinScale, WALL_SKINS, type WallFace, type WallPlan } from './walls';
import { setupDrift } from './drift';
import { snowPile } from './snow';
import { PlanarReflection, dominantFloorY } from './reflection';
import { harborWater, Sea, hazeUniforms, type HazeUniforms } from './sea';
import { buildBay, type Bay } from './bay';
import { HubScene } from './hubScene';
import { Meadow, planGrass } from './island/grass';
import { buildLand } from './island/land';
import { LowtideScene } from './island/lowtideScene';
import { islandClock } from '../islandClock';
import { planNature } from './island/nature';
import { RigScene } from './rigScene';
import { airshipLettering } from './hubInk';
import { buildGlow, planGlow } from './nightGlow';
import { buildFacades, NF_WALL, Solids, type FacadePane } from './facades';
import type { PanePlane } from './glass';
import { buildDecals } from './decals';
import { hedgeGeometry, hedgeMaterial, leafMaterial } from './hedge';
import { planFlora } from './flora';
import { AMBIENT_TIME, BIRD_LIGHT, buildBirds, buildSteam, planAmbient, type AmbientPlan } from './ambient';
import { buildHeli } from './vehicles';
import { Snowstorm } from './snowstorm';
import { ZeEventFx } from './zeEvents';
import { buildSiteHolo, holoFloorEmblem, softPulse } from './holo';

export { THEMES, themeFor, type ThemeDef } from './themes';

export interface RenderQuality {
  textures: 'low' | 'high';
  maxLights: number;
  shadows: 'off' | 'low' | 'high';
  decorDetail: number; // 0..1
  /** echte Spiegelungen nasser Böden (zweiter Szenen-Render) */
  reflections?: boolean;
}

/** Geometrie-Puffer je Material (zum Zusammenführen vieler Brushes in wenige Draw Calls). */
export class GeoBuf {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  /** Unter- und Oberkante des Bauteils je Ecke (Wand-Verwitterung im Shader: Schmutzkante unten, Regenspuren oben) */
  ext: number[] = [];
  extCur: [number, number] = [0, 0];
  /** Wandverkleidung (walls.ts): je Ecke Startwert, Schäden, Farbband, Boden; Kantenabstände; Bandfarbe */
  private lay: number[] = [];
  private edge: number[] = [];
  private band: number[] = [];
  wallCur: { plan: WallPlan; min: THREE.Vector3; max: THREE.Vector3 } | null = null;
  constructor(
    readonly scale: number,
    readonly walls = false,
  ) {}
  private face(n: THREE.Vector3): WallFace {
    return this.wallCur!.plan.faces[Math.abs(n.x) >= Math.abs(n.z) ? (n.x > 0 ? 0 : 1) : n.z > 0 ? 2 : 3];
  }
  /** Wandseiten in Räumen bekommen den Innenanstrich */
  private tone(n: THREE.Vector3, color: THREE.Color) {
    return this.wallCur && Math.abs(n.y) <= 0.75 && this.face(n).inside ? this.wallCur.plan.indoor : color;
  }
  private pushWall(p: THREE.Vector3, n: THREE.Vector3) {
    if (!this.walls) return;
    const w = this.wallCur;
    if (!w || Math.abs(n.y) > 0.75) {
      this.lay.push(0, 0, 0, 0);
      this.edge.push(100, 100, 100, 0);
      this.band.push(1, 1, 1);
      return;
    }
    const ax = Math.abs(n.x) >= Math.abs(n.z);
    const f = this.face(n);
    const lo = ax ? p.z - w.min.z : p.x - w.min.x,
      hi = ax ? w.max.z - p.z : w.max.x - p.x;
    this.lay.push(f.seed, f.damage, f.band, f.floor);
    this.edge.push(f.open[0] ? lo : 100, f.open[1] ? hi : 100, f.open[2] ? w.max.y - p.y : 100, f.tidy ? 2 : f.inside ? 1 : 0);
    this.band.push(w.plan.bandColor.r, w.plan.bandColor.g, w.plan.bandColor.b);
  }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, n: THREE.Vector3, color: THREE.Color, uvAxes: [number, number], uvOffset = 0) {
    const base = this.pos.length / 3;
    const tone = this.tone(n, color);
    for (const p of [a, b, c, d]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      const arr = [p.x, p.y, p.z];
      this.uv.push(arr[uvAxes[0]] / this.scale + uvOffset, arr[uvAxes[1]] / this.scale);
      this.col.push(tone.r, tone.g, tone.b);
      this.ext.push(this.extCur[0], this.extCur[1]);
      this.pushWall(p, n);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  /** konvexes Vieleck (Fächer-Triangulierung), Punkte gegen den Uhrzeigersinn um n */
  poly(pts: THREE.Vector3[], n: THREE.Vector3, color: THREE.Color, uvAxes: [number, number]) {
    const base = this.pos.length / 3;
    const tone = this.tone(n, color);
    for (const p of pts) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      const arr = [p.x, p.y, p.z];
      this.uv.push(arr[uvAxes[0]] / this.scale, arr[uvAxes[1]] / this.scale);
      this.col.push(tone.r, tone.g, tone.b);
      this.ext.push(this.extCur[0], this.extCur[1]);
      this.pushWall(p, n);
    }
    for (let k = 1; k + 1 < pts.length; k++) this.idx.push(base, base + k, base + k + 1);
  }
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3, color: THREE.Color, uvAxes: [number, number]) {
    const base = this.pos.length / 3;
    const tone = this.tone(n, color);
    for (const p of [a, b, c]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      const arr = [p.x, p.y, p.z];
      this.uv.push(arr[uvAxes[0]] / this.scale, arr[uvAxes[1]] / this.scale);
      this.col.push(tone.r, tone.g, tone.b);
      this.ext.push(this.extCur[0], this.extCur[1]);
      this.pushWall(p, n);
    }
    this.idx.push(base, base + 1, base + 2);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('wext', new THREE.Float32BufferAttribute(this.ext, 2));
    if (this.walls) {
      g.setAttribute('wlay', new THREE.Float32BufferAttribute(this.lay, 4));
      g.setAttribute('wedge', new THREE.Float32BufferAttribute(this.edge, 4));
      g.setAttribute('wband', new THREE.Float32BufferAttribute(this.band, 3));
    }
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const NX = V(1, 0, 0),
  NNX = V(-1, 0, 0),
  NY = V(0, 1, 0),
  NNY = V(0, -1, 0),
  NZ = V(0, 0, 1),
  NNZ = V(0, 0, -1);

function addBox(buf: GeoBuf, min: THREE.Vector3, max: THREE.Vector3, color: THREE.Color, skipBottom: boolean, flat = buf, flatColor = color) {
  const [x0, y0, z0] = [min.x, min.y, min.z];
  const [x1, y1, z1] = [max.x, max.y, max.z];
  // +Y
  flat.quad(V(x0, y1, z1), V(x1, y1, z1), V(x1, y1, z0), V(x0, y1, z0), NY, flatColor, [0, 2]);
  if (!skipBottom) flat.quad(V(x0, y0, z0), V(x1, y0, z0), V(x1, y0, z1), V(x0, y0, z1), NNY, flatColor, [0, 2]);
  // +X / -X
  buf.quad(V(x1, y0, z1), V(x1, y0, z0), V(x1, y1, z0), V(x1, y1, z1), NX, color, [2, 1]);
  buf.quad(V(x0, y0, z0), V(x0, y0, z1), V(x0, y1, z1), V(x0, y1, z0), NNX, color, [2, 1]);
  // +Z / -Z
  buf.quad(V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1), NZ, color, [0, 1]);
  buf.quad(V(x1, y0, z0), V(x0, y0, z0), V(x0, y1, z0), V(x1, y1, z0), NNZ, color, [0, 1]);
}

const STONE_COVER = new Set<MaterialId>(['sandstone', 'sandstone_dark', 'concrete', 'concrete_dark', 'plaster', 'plaster_white'] as MaterialId[]);
const METAL_COVER = new Set<MaterialId>(['metal', 'metal_dark'] as MaterialId[]);

/** Frei stehender, schlichter Deckungsblock am Boden (Platz-Deckung), der ein Detailmodell bekommt */
function coverShape(b: Brush): 'stone' | 'metal' | null {
  if (b.style && b.style !== 'plain') return null;
  const kind = STONE_COVER.has(b.mat) ? 'stone' : METAL_COVER.has(b.mat) ? 'metal' : null;
  if (!kind) return null;
  const w = b.max.x - b.min.x,
    h = b.max.y - b.min.y,
    d = b.max.z - b.min.z;
  if (h < 0.8 || h > 3.6 || Math.max(w, d) > 8.2 || Math.min(w, d) < 0.9) return null;
  return kind;
}

export function coverKind(b: Brush, all: readonly Brush[]): 'stone' | 'metal' | null {
  const kind = coverShape(b);
  if (!kind) return null;
  // steht auf dem Boden oder auf einer deutlich größeren Fläche (Plattform, Rampe oben) – nicht in der Luft/auf Dächern
  if (b.min.y > 0.05) {
    const cx = (b.min.x + b.max.x) / 2,
      cz = (b.min.z + b.max.z) / 2;
    const area = (b.max.x - b.min.x) * (b.max.z - b.min.z);
    const onPlatform = all.some(
      (o) => o !== b && Math.abs(o.max.y - b.min.y) < 0.03 && b.min.y < 5 && o.min.x <= cx && o.max.x >= cx && o.min.z <= cz && o.max.z >= cz && (o.max.x - o.min.x) * (o.max.z - o.min.z) > area * 6,
    );
    if (!onPlatform) return null;
  }
  // frei stehend – oder nur an andere Deckungsblöcke gestellt (zwei Boxen nebeneinander); an Wände gebaute Blöcke bleiben
  const touches = all.some(
    (o) =>
      o !== b &&
      o.mat !== 'clip' &&
      o.max.y > b.min.y + 0.5 &&
      o.min.y < b.max.y - 0.01 &&
      o.min.x <= b.max.x + 0.05 &&
      o.max.x >= b.min.x - 0.05 &&
      o.min.z <= b.max.z + 0.05 &&
      o.max.z >= b.min.z - 0.05 &&
      !coverShape(o),
  );
  return touches ? null : kind;
}

/**
 * Detailmodell eines Deckungsblocks aus Teilquadern (füllt die Kollisionsbox, ragt nirgends hinaus):
 * Stein → gestapelte Betonblöcke im Verband mit Fugen, Abdeckplatte und Hebeösen;
 * Metall → Stahl-Transportbox mit Rahmen, Eckpfosten, gerippten Wänden und Warnstreifen.
 */
export function addCover(kind: 'stone' | 'metal', b: Brush, buf: (m: MaterialId) => GeoBuf, mat: MaterialId, color: THREE.Color) {
  // (mat wird für Metall durch eine Lackfarbe ersetzt)
  const { min, max } = b;
  const h = max.y - min.y;
  const vary = (k: number) => 0.9 + ((hash32(Math.round(min.x * 10), Math.round(min.z * 10), k) % 1000) / 1000) * 0.16;
  const box = (m: MaterialId, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: THREE.Color, skipBottom = false) =>
    addBox(buf(m), V(x0, y0, z0), V(x1, y1, z1), c, skipBottom);
  const alongX = max.x - min.x >= max.z - min.z;
  if (kind === 'stone') {
    // dunkler Kern füllt die Fugen
    box(mat, min.x + 0.05, min.y, min.z + 0.05, max.x - 0.05, max.y - 0.08, max.z - 0.05, color.clone().multiplyScalar(0.42), true);
    const cap = 0.1;
    const rows = Math.max(1, Math.round((h - cap) / 0.72));
    const rh = (h - cap) / rows;
    const len = alongX ? max.x - min.x : max.z - min.z;
    const gap = 0.045;
    for (let r = 0; r < rows; r++) {
      const y0 = min.y + r * rh,
        y1 = y0 + rh - gap;
      // Verband: gerade Reihen in Hälften, ungerade in Viertel–Hälfte–Viertel (bei kurzen Blöcken ein Stück)
      const cuts = len < 1.8 ? [0, 1] : r % 2 === 0 ? [0, 0.5, 1] : [0, 0.25, 0.75, 1];
      const inset = r % 2 ? 0.03 : 0.012;
      for (let k = 0; k + 1 < cuts.length; k++) {
        const a = cuts[k] * len + (k ? gap / 2 : 0),
          e = cuts[k + 1] * len - (k + 2 < cuts.length ? gap / 2 : 0);
        const c = color.clone().multiplyScalar(vary(r * 7 + k) * (r === 0 ? 0.82 : 1));
        if (alongX) box(mat, min.x + a, y0, min.z + inset, min.x + e, y1, max.z - inset, c, r === 0);
        else box(mat, min.x + inset, y0, min.z + a, max.x - inset, y1, min.z + e, c, r === 0);
      }
    }
    // Abdeckplatte mit leichter Fase (zweistufig) und zwei Hebeösen
    box(mat, min.x, max.y - cap, min.z, max.x, max.y - 0.025, max.z, color.clone().multiplyScalar(1.06));
    box(mat, min.x + 0.025, max.y - 0.025, min.z + 0.025, max.x - 0.025, max.y, max.z - 0.025, color.clone().multiplyScalar(1.1));
    const dark = new THREE.Color(0x8a8a8a);
    for (const f of [0.25, 0.75]) {
      const cx = alongX ? min.x + (max.x - min.x) * f : (min.x + max.x) / 2;
      const cz = alongX ? (min.z + max.z) / 2 : min.z + (max.z - min.z) * f;
      box('metal_dark', cx - 0.07, max.y - 0.01, cz - 0.015, cx + 0.07, max.y + 0.0, cz + 0.015, dark);
    }
    return;
  }
  // Metall-Transportbox: lackierte Wände (Farbe fest je Block), dunkler Stahlrahmen
  const fr = 0.11;
  const frameMat: MaterialId = 'metal_dark';
  const fc = new THREE.Color(0x9a9a9a);
  const paints: MaterialId[] = ['container_blue', 'container_green', 'container_red', 'container_yellow'];
  mat = paints[hash32(Math.round(min.x * 10), Math.round(min.z * 10), 5) % paints.length];
  const wc = new THREE.Color(0xffffff).multiplyScalar(vary(3));
  box(mat, min.x + 0.06, min.y + fr, min.z + 0.06, max.x - 0.06, max.y - 0.02, max.z - 0.06, wc, true);
  // Eckpfosten
  for (const x of [min.x, max.x - fr]) for (const z of [min.z, max.z - fr]) box(frameMat, x, min.y, z, x + fr, max.y, z + fr, fc);
  // Rahmen unten (Sockel) und oben
  for (const [y0, y1] of [
    [min.y, min.y + fr],
    [max.y - fr * 0.8, max.y],
  ]) {
    box(frameMat, min.x + fr, y0, min.z, max.x - fr, y1, min.z + fr, fc);
    box(frameMat, min.x + fr, y0, max.z - fr, max.x - fr, y1, max.z, fc);
    box(frameMat, min.x, y0, min.z + fr, min.x + fr, y1, max.z - fr, fc);
    box(frameMat, max.x - fr, y0, min.z + fr, max.x, y1, max.z - fr, fc);
  }
  // Rippen auf allen vier Wänden (Sicken), darüber ein Warnstreifen auf den langen Seiten
  const band = h > 1.2 ? 0.16 : 0;
  const ry0 = min.y + fr + 0.04,
    ry1 = max.y - fr - 0.06 - (band ? band + 0.08 : 0);
  const rc = wc.clone().multiplyScalar(0.86);
  const ribs = (len: number, put: (t: number) => void) => {
    const n = Math.max(2, Math.floor((len - 2 * fr) / 0.32));
    for (let i = 1; i < n; i++) put(i / n);
  };
  ribs(max.x - min.x, (t) => {
    const x = min.x + fr + (max.x - min.x - 2 * fr) * t;
    box(mat, x - 0.035, ry0, min.z + 0.02, x + 0.035, ry1, min.z + 0.06, rc);
    box(mat, x - 0.035, ry0, max.z - 0.06, x + 0.035, ry1, max.z - 0.02, rc);
  });
  ribs(max.z - min.z, (t) => {
    const z = min.z + fr + (max.z - min.z - 2 * fr) * t;
    box(mat, min.x + 0.02, ry0, z - 0.035, min.x + 0.06, ry1, z + 0.035, rc);
    box(mat, max.x - 0.06, ry0, z - 0.035, max.x - 0.02, ry1, z + 0.035, rc);
  });
  if (band) {
    const by1 = max.y - fr - 0.06,
      by0 = by1 - band;
    const white = new THREE.Color(0xffffff);
    if (alongX) {
      box('hazard', min.x + fr, by0, min.z + 0.045, max.x - fr, by1, min.z + 0.06, white);
      box('hazard', min.x + fr, by0, max.z - 0.06, max.x - fr, by1, max.z - 0.045, white);
    } else {
      box('hazard', min.x + 0.045, by0, min.z + fr, min.x + 0.06, by1, max.z - fr, white);
      box('hazard', max.x - 0.06, by0, min.z + fr, max.x - 0.045, by1, max.z - fr, white);
    }
  }
}

/**
 * Undurchsichtige, senkrechte Wand aus „Gitter“-Material (blockiert Sicht und Kugeln): Gitteroptik würde Durchsicht
 * vortäuschen und wirkt auf großen Flächen wie Fliesen. Deshalb Blechwand; niedrige Trennwände (bis 3,6 m) zusätzlich mit
 * Stahlpfosten, Handlauf oben und Betonsockel. Alles innerhalb der Kollisionsbox.
 */
export function solidGrate(b: Brush): boolean {
  return b.mat === 'metal_grate' && !b.shootThrough && !b.noCollide && b.max.y - b.min.y >= 1.5 && (!b.style || b.style === 'plain');
}
export function addPartition(b: Brush, buf: (m: MaterialId) => GeoBuf, color: THREE.Color, night = false) {
  const { min, max } = b;
  const h = max.y - min.y;
  const box = (m: MaterialId, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: THREE.Color, skipBottom = false) =>
    addBox(buf(m), V(x0, y0, z0), V(x1, y1, z1), c, skipBottom);
  const sheet = color.clone().multiply(new THREE.Color(0xb8c0c8));
  if (h > 3.6) {
    box('metal', min.x, min.y, min.z, max.x, max.y, max.z, sheet, min.y <= 0.02);
    return;
  }
  const alongX = max.x - min.x >= max.z - min.z;
  const len = alongX ? max.x - min.x : max.z - min.z;
  const base = 0.18,
    cap = 0.08,
    ins = 0.03;
  const dark = new THREE.Color(0x8c9096);
  // Betonsockel und Handlauf über die volle Tiefe
  box('concrete_dark', min.x, min.y, min.z, max.x, min.y + base, max.z, new THREE.Color(0xb0aca4), min.y <= 0.02);
  box('metal_dark', min.x, max.y - cap, min.z, max.x, max.y, max.z, dark);
  // Blechfelder (eingerückt) zwischen den Pfosten
  if (alongX) box('metal', min.x, min.y + base, min.z + ins, max.x, max.y - cap, max.z - ins, sheet);
  else box('metal', min.x + ins, min.y + base, min.z, max.x - ins, max.y - cap, max.z, sheet);
  const n = Math.max(1, Math.round(len / 2.2));
  const pw = 0.1;
  for (let i = 0; i <= n; i++) {
    const t = Math.min(len - pw, Math.max(0, (len * i) / n - pw / 2));
    if (alongX) box('metal_dark', min.x + t, min.y + base, min.z, min.x + t + pw, max.y - cap, max.z, dark);
    else box('metal_dark', min.x, min.y + base, min.z + t, max.x, max.y - cap, min.z + t + pw, dark);
  }
  // Nacht-Stadt: Lichtleiste unter dem Handlauf auf beiden Längsseiten (bündig, in der Einrückung)
  if (night) {
    const ly0 = max.y - cap - 0.07,
      ly1 = max.y - cap - 0.03;
    const lc = new THREE.Color(0xffffff);
    if (alongX) {
      box('neon_cyan', min.x, ly0, min.z, max.x, ly1, min.z + ins, lc);
      box('neon_cyan', min.x, ly0, max.z - ins, max.x, ly1, max.z, lc);
    } else {
      box('neon_cyan', min.x, ly0, min.z, min.x + ins, ly1, max.z, lc);
      box('neon_cyan', max.x - ins, ly0, min.z, max.x, ly1, max.z, lc);
    }
  }
  // Querriegel auf halber Höhe (beidseitig, bündig mit der Kollisionskante)
  const ry = min.y + base + (h - base - cap) * 0.5;
  if (alongX) {
    box('metal_dark', min.x, ry - 0.03, min.z, max.x, ry + 0.03, min.z + ins, dark);
    box('metal_dark', min.x, ry - 0.03, max.z - ins, max.x, ry + 0.03, max.z, dark);
  } else {
    box('metal_dark', min.x, ry - 0.03, min.z, min.x + ins, ry + 0.03, max.z, dark);
    box('metal_dark', max.x - ins, ry - 0.03, min.z, max.x, ry + 0.03, max.z, dark);
  }
}

/**
 * Detailmodell einer Stütze (style 'pillar'), füllt die Kollisionsbox und ragt nirgends hinaus (Schaft 2,5 cm eingerückt):
 * Stahl (Halle) → Betonsockel, gelb-schwarzer Anfahrschutz, Stahlmanschetten, senkrechte Flanschleisten;
 * Beton (Tiefgarage/Unterführung) → dunkler Sockel, farbiger Anstrich mit weißer Linie, Kantenschutz-Winkel, Kopfplatte.
 */
export function addPillar(b: Brush, buf: (m: MaterialId) => GeoBuf, mat: MaterialId, color: THREE.Color) {
  const { min, max } = b;
  const h = max.y - min.y;
  const box = (m: MaterialId, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: THREE.Color, skipBottom = false) =>
    addBox(buf(m), V(x0, y0, z0), V(x1, y1, z1), c, skipBottom);
  const full = (m: MaterialId, y0: number, y1: number, c: THREE.Color, skipBottom = false) => box(m, min.x, y0, min.z, max.x, y1, max.z, c, skipBottom);
  const ins = 0.025;
  const shaft = (m: MaterialId, y0: number, y1: number, c: THREE.Color) => box(m, min.x + ins, y0, min.z + ins, max.x - ins, y1, max.z - ins, c);
  const steel = METAL_COVER.has(mat);
  if (steel) {
    const base = Math.min(0.45, h * 0.1);
    full('concrete_dark', min.y, min.y + base, new THREE.Color(0xb8b4ac), min.y <= 0.02);
    // Sockel-Abschlusskante (Fase)
    box('concrete_dark', min.x + 0.012, min.y + base, min.z + 0.012, max.x - 0.012, min.y + base + 0.02, max.z - 0.012, new THREE.Color(0xc8c4bc));
    const guard = Math.min(0.9, h * 0.2);
    const gy0 = min.y + base + 0.02,
      gy1 = gy0 + guard;
    full('hazard', gy0, gy1, new THREE.Color(0xffffff));
    const collar = new THREE.Color(0x8c8c8c);
    full(mat, gy1, gy1 + 0.07, collar);
    const top = max.y - Math.min(0.3, h * 0.06);
    full(mat, top, max.y, collar);
    shaft(mat, gy1 + 0.07, top, color);
    // Flanschleisten: je Seite zwei senkrechte Profile bis an die Kollisionskante (Stahlträger in Blechummantelung)
    const fc = color.clone().multiplyScalar(0.78);
    const w = max.x - min.x,
      d = max.z - min.z;
    for (const f of [0.14, 0.86]) {
      const x = min.x + w * f,
        z = min.z + d * f;
      box(mat, x - 0.03, gy1 + 0.07, min.z, x + 0.03, top, min.z + ins, fc);
      box(mat, x - 0.03, gy1 + 0.07, max.z - ins, x + 0.03, top, max.z, fc);
      box(mat, min.x, gy1 + 0.07, z - 0.03, min.x + ins, top, z + 0.03, fc);
      box(mat, max.x - ins, gy1 + 0.07, z - 0.03, max.x, top, z + 0.03, fc);
    }
    return;
  }
  // Beton
  const base = Math.min(0.22, h * 0.07);
  full(mat, min.y, min.y + base, color.clone().multiplyScalar(0.62), min.y <= 0.02);
  const paintTop = min.y + Math.min(1.15, h * 0.35);
  const paint = new THREE.Color(hash32(Math.round(min.x * 10), Math.round(min.z * 10), 9) % 2 ? 0x6fb3c0 : 0x9aa6c2);
  // Anstrich um die Winkelstärke eingerückt (Kantenschutz liegt davor, kein Z-Flackern)
  const pi = 0.012;
  box('plaster', min.x + pi, min.y + base, min.z + pi, max.x - pi, paintTop, max.z - pi, paint);
  box('plaster', min.x + pi, paintTop, min.z + pi, max.x - pi, paintTop + 0.06, max.z - pi, new THREE.Color(0xf2f2ee));
  const cap = Math.min(0.28, h * 0.08);
  shaft(mat, paintTop + 0.06, max.y - cap, color);
  full(mat, max.y - cap, max.y, color.clone().multiplyScalar(1.06));
  // Kantenschutz-Winkel (gelb-schwarz) an den vier Ecken im Anfahrbereich
  const g = 0.09,
    t = 0.012,
    gy0 = min.y + base,
    gy1 = paintTop + 0.2;
  const white = new THREE.Color(0xffffff);
  for (const [x, sx] of [
    [min.x, 1],
    [max.x, -1],
  ] as const)
    for (const [z, sz] of [
      [min.z, 1],
      [max.z, -1],
    ] as const) {
      const xa = Math.min(x, x + sx * g),
        xb = Math.max(x, x + sx * g),
        za = Math.min(z, z + sz * t),
        zb = Math.max(z, z + sz * t);
      box('hazard', xa, gy0, za, xb, gy1, zb, white);
      const xc = Math.min(x, x + sx * t),
        xd = Math.max(x, x + sx * t),
        zc = Math.min(z, z + sz * g),
        zd = Math.max(z, z + sz * g);
      box('hazard', xc, gy0, zc, xd, gy1, zd, white);
    }
}

const bannerTexCache = new Map<string, THREE.CanvasTexture>();
/** Webstoff-Banner: Grundfarbe mit Gewebe-Rauschen, goldene Bordüre, Sonnen-Emblem, Fransen-Andeutung unten */
function bannerTexture(color: number, aspect: number): THREE.CanvasTexture {
  const key = `${color}:${aspect.toFixed(2)}`;
  const hit = bannerTexCache.get(key);
  if (hit) return hit;
  const w = 256,
    h = Math.round(256 / Math.max(0.2, aspect));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d')!;
  const base = new THREE.Color(color);
  c.fillStyle = '#' + base.getHexString();
  c.fillRect(0, 0, w, h);
  // Gewebe: feine helle/dunkle Fäden
  for (let y = 0; y < h; y += 2) {
    c.fillStyle = `rgba(0,0,0,${0.05 + ((y * 7919) % 13) / 260})`;
    c.fillRect(0, y, w, 1);
  }
  for (let x = 0; x < w; x += 3) {
    c.fillStyle = `rgba(255,255,255,${((x * 104729) % 11) / 400})`;
    c.fillRect(x, 0, 1, h);
  }
  // Bordüre
  const gold = '#d9b25a';
  c.strokeStyle = gold;
  c.lineWidth = 7;
  c.strokeRect(12, 12, w - 24, h - 40);
  c.lineWidth = 2;
  c.strokeRect(24, 24, w - 48, h - 64);
  // Sonnen-Emblem
  const cx = w / 2,
    cy = (h - 28) / 2 + 6,
    r = Math.min(w, h) * 0.17;
  c.fillStyle = gold;
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = gold;
  c.lineWidth = 5;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * r * 1.3, cy + Math.sin(a) * r * 1.3);
    c.lineTo(cx + Math.cos(a) * r * (k % 2 ? 1.6 : 1.85), cy + Math.sin(a) * r * (k % 2 ? 1.6 : 1.85));
    c.stroke();
  }
  c.fillStyle = '#' + base.clone().multiplyScalar(0.7).getHexString();
  c.beginPath();
  c.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
  c.fill();
  // Fransen
  c.fillStyle = gold;
  for (let x = 6; x < w - 6; x += 8) c.fillRect(x, h - 22, 3, 22);
  // Verblassung/Schmutz
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,240,210,0.10)');
  g.addColorStop(1, 'rgba(40,25,10,0.22)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h - 22);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  bannerTexCache.set(key, t);
  return t;
}

function addRamp(buf: GeoBuf, r: Ramp, color: THREE.Color) {
  const { min, max } = r;
  const lo = min.y,
    hi = max.y;
  // Höhe an Ecke (x,z)
  const hAt = (x: number, z: number) => {
    const t = r.axis === 'x' ? (x - min.x) / (max.x - min.x) : (z - min.z) / (max.z - min.z);
    const f = r.dir === 1 ? t : 1 - t;
    return lo + (hi - lo) * f;
  };
  const c00 = V(min.x, hAt(min.x, min.z), min.z),
    c10 = V(max.x, hAt(max.x, min.z), min.z),
    c11 = V(max.x, hAt(max.x, max.z), max.z),
    c01 = V(min.x, hAt(min.x, max.z), max.z);
  const n = new THREE.Vector3().crossVectors(c01.clone().sub(c00), c10.clone().sub(c00)).normalize();
  if (n.y < 0) n.negate();
  buf.quad(c01, c11, c10, c00, n, color, [0, 2]);
  // Seiten
  const b = (x: number, z: number) => V(x, lo, z);
  const sides: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];
  // -Z Seite
  buf.quad(b(max.x, min.z), b(min.x, min.z), c00, c10, NNZ, color, [0, 1]);
  buf.quad(b(min.x, max.z), b(max.x, max.z), c11, c01, NZ, color, [0, 1]);
  buf.quad(b(min.x, min.z), b(min.x, max.z), c01, c00, NNX, color, [2, 1]);
  buf.quad(b(max.x, max.z), b(max.x, min.z), c10, c11, NX, color, [2, 1]);
  void sides;
}

function brushColor(b: Brush): THREE.Color {
  const base = new THREE.Color(b.tint ?? 0xffffff);
  // leichte Variation pro Brush gegen Kachel-Monotonie
  const h = hash32(Math.round(b.min.x * 10), Math.round(b.min.z * 10), Math.round(b.max.y * 10));
  const v = 0.9 + ((h % 1000) / 1000) * 0.16;
  return base.multiplyScalar(v);
}

export interface DoorVisual {
  id: string;
  mesh: THREE.Mesh;
  closedPos: THREE.Vector3;
  openOffset: THREE.Vector3;
  open: number; // 0..1 (animiert)
  target: number;
}

/** Lage der Einzelmodelle einer Deckung (lokal): Reifenstapel und Müllsäcke bestehen aus mehreren gleichen Modellen. */
function assembly(kind: CoverPropKind, seed: number): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  const put = (x: number, y: number, z: number, rx: number, ry: number, k = 1) =>
    out.push(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')), V(k, k, k)));
  const r = (i: number) => (hash32(seed, i) % 1000) / 1000;
  if (kind === 'tyres') {
    // liegende Reifen (Achse z → hoch), Ursprung des Modells unten mittig: um die Mitte drehen
    let i = 0;
    for (const [z, n] of [[-0.32, 5], [0.32, 3]] as const)
      for (let k = 0; k < n; k++, i++) {
        const m = new THREE.Matrix4().makeTranslation((r(i) - 0.5) * 0.05, 0.0825 + k * 0.165, z + (r(i + 20) - 0.5) * 0.04);
        m.multiply(new THREE.Matrix4().makeRotationY(r(i + 40) * 6.28)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)).multiply(new THREE.Matrix4().makeTranslation(0, -0.3, 0));
        out.push(m);
      }
  } else if (kind === 'trashbags') {
    put(-0.22, 0, -0.2, 0, r(1) * 6.28);
    put(0.24, 0, -0.14, 0, r(2) * 6.28, 0.92);
    put(-0.08, 0, 0.26, 0, r(3) * 6.28, 0.96);
    put(0.3, 0, 0.3, 0.1, r(4) * 6.28, 0.8);
  } else if (kind === 'pallets') {
    // sechs leere Paletten, leicht verschoben
    for (let k = 0; k < 6; k++) put((r(k) - 0.5) * 0.05, k * 0.145, (r(k + 10) - 0.5) * 0.05, 0, (r(k + 20) - 0.5) * 0.06 + (r(k + 30) > 0.5 ? Math.PI : 0), 0.97);
  } else out.push(new THREE.Matrix4());
  return out;
}

/** Seitenaufschrift der Lastwagen: Streifen in Firmenfarbe, Name, Zusatz, Schmutz von unten */
function truckSign(n: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 470;
  const g = c.getContext('2d')!;
  const [name, sub, col, col2] = [
    ['NORDKAI', 'SPEDITION · LAGER · ZOLL', '#1f5f86', '#e0912c'],
    ['STAHLWERK 7', 'IRONWORKS LOGISTIK', '#8f3224', '#3a4248'],
    ['HALVARD', 'EXPRESS · 24 H', '#2e6b4c', '#d8b13c'],
  ][n];
  g.fillStyle = col;
  g.beginPath();
  g.moveTo(0, 330);
  g.lineTo(1024, 250);
  g.lineTo(1024, 350);
  g.lineTo(0, 410);
  g.fill();
  g.fillStyle = col2;
  g.beginPath();
  g.moveTo(0, 418);
  g.lineTo(1024, 360);
  g.lineTo(1024, 384);
  g.lineTo(0, 436);
  g.fill();
  g.fillStyle = col;
  g.textBaseline = 'alphabetic';
  g.font = 'italic 900 150px "Arial Narrow", Arial, sans-serif';
  const w = g.measureText(name).width;
  g.save();
  g.translate(60, 180);
  g.scale(Math.min(1.3, 800 / w), 1);
  g.fillText(name, 0, 0);
  g.restore();
  g.font = '700 44px Arial, sans-serif';
  g.fillText(sub, 66, 244);
  // Kratzer und Schmutz
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 260; i++) {
    const h = hash32(i, n, 5);
    g.globalAlpha = 0.25 + ((h >> 5) % 60) / 100;
    g.fillRect(h % 1024, (h >> 10) % 470, 1 + ((h >> 3) % 22), 1 + ((h >> 7) % 2));
  }
  g.globalCompositeOperation = 'destination-over';
  g.globalAlpha = 1;
  const d = g.createLinearGradient(0, 200, 0, 470);
  d.addColorStop(0, 'rgba(70,60,48,0)');
  d.addColorStop(1, 'rgba(70,60,48,0.42)');
  g.fillStyle = d;
  g.fillRect(0, 200, 1024, 270);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Baut die komplette Darstellung einer Map (Brushes, Rampen, Türen, Deko, Licht, Himmel, Hintergrund). */
/** Stärke des Boden-Streulichts relativ zur Sonne (heller Sand reflektiert mehr als dunkler Beton) */
/** Anteil der Lampen, der neben dem Lichtvolumen als echte Lichtquelle bleibt */
const LAMP_REST = 0.3;
const BOUNCE: Record<ThemeId, number> = { desert: 0.2, ruins: 0.17, industrial: 0.12, neon: 0, arctic: 0.22, outbreak: 0.12, training: 0.14, garden: 0.16, harbor: 0.16, ocean: 0 };

const SMALL_PARTS = new Set<PropId>(['carton', 'tote', 'toolbox', 'vice']);

/** Halbe Kantenlänge (m) des mitwandernden Schattenausschnitts auf der Insel */
const SHADOW_REACH = 75;

export class MapRenderer {
  readonly group = new THREE.Group();
  readonly theme: ThemeDef;
  readonly doors = new Map<string, DoorVisual>();
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  /** indirektes Licht vom Boden (nur Tag-Maps) */
  bounce: THREE.DirectionalLight | null = null;
  readonly animated: ((t: number, dt: number) => void)[] = [];
  readonly pointLights: THREE.PointLight[] = [];
  /** tatsächlich verwendete Sonnenrichtung (aus dem HDRI, falls vorhanden) */
  sunDirection = new THREE.Vector3(0, 1, 0);
  private disposables: { dispose(): void }[] = [];
  /** Partikel (Schnee/Staub), folgen der Kamera */
  private motes: Motes | null = null;
  storm: Snowstorm | null = null;
  rain: Rain | null = null;
  /** echte Spiegelung nasser Böden (nur hohe Effektstufe, Regen-Maps) */
  reflection: PlanarReflection | null = null;

  /** Basis: Meer, Bucht und Bauten (nur dort) */
  sea: Sea | null = null;
  hub: HubScene | null = null;
  /** Bohrinsel im Sturm (nur dort) */
  rig: RigScene | null = null;
  private hazeU: HazeUniforms | null = null;

  /** Himmelsfoto, sobald es geladen ist: Spiegelung im Meer und Dunst über der Küste */
  setSky(t: THREE.Texture) {
    if (!this.hazeU) return;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.wrapS = THREE.RepeatWrapping;
    t.needsUpdate = true;
    this.hazeU.tSky.value = t;
    this.hazeU.uSkyOn.value = 1;
  }

  /** Gerechneter Himmel (stormSky.ts, islandSky.ts): Rundumbild für die Spiegelung in der See */
  setPanorama(t: THREE.Texture) {
    if (!this.hazeU) return;
    this.hazeU.tSky.value = t;
    this.hazeU.uSkyOn.value = 1;
  }

  /** Gehört zur Map und wird mit ihr freigegeben */
  keep(d: { dispose(): void }) {
    this.disposables.push(d);
  }

  /** Licht wandert über den Tag (nur Insel): Sonne oder Mond steht neu, die Schatten der festen Teile entstehen neu */
  turnSun(d: readonly number[]) {
    this.sunDirection.set(d[0], d[1], d[2]);
    this.placeSun();
  }

  private placeSun() {
    const { position, target } = this.sun;
    position.copy(target.position).addScaledVector(this.sunDirection, 120);
    target.updateMatrixWorld();
    this.shadowCache?.refresh();
  }

  /** Große Karten: Ausschnitt der Schattenkarte vor die Kamera legen, in Schritten, damit er selten neu entsteht */
  private shadowFocus(cam: THREE.PerspectiveCamera) {
    if (!this.map.terrain || !this.sun.castShadow) return;
    const f = cam.getWorldDirection(this.look),
      l = Math.hypot(f.x, f.z) || 1,
      x = cam.position.x + (f.x / l) * SHADOW_REACH * 0.15,
      z = cam.position.z + (f.z / l) * SHADOW_REACH * 0.15,
      t = this.sun.target.position;
    if (Math.hypot(x - t.x, z - t.z) < SHADOW_REACH * 0.13) return;
    t.set(Math.round(x), 0, Math.round(z));
    this.placeSun();
  }
  private readonly look = new THREE.Vector3();

  private bay: Bay | null = null;
  private lampK = 1;
  /** Leuchtendes, das tagsüber aus ist: Material, volle Stärke, Rest am Tag */
  private lampMats: { m: THREE.Material; full: THREE.Color | number; day: number }[] | null = null;

  /** Einstrahlung von Sonne oder Mond (`sun`) und Himmel (`amb`), Lampen 0 … 1, `glint` wohin Sonne oder Mond wirklich stehen */
  setDaylight(o: { sun: THREE.Color; amb: THREE.Color; lamps: number; glint: readonly number[]; light: readonly number[]; hour: number }) {
    this.sea?.setDaylight(o.glint, o.sun, o.amb, Math.max(0.1, o.light[1]), o.lamps);
    this.lowtide?.setDaylight(o.sun, o.amb, Math.max(0.1, o.light[1]));
    // nach Mitternacht gehen in der Stadt die Lichter aus, am Abend sind die meisten zu Hause
    const h = o.hour < 12 ? o.hour + 24 : o.hour,
      late = o.lamps * (1 - 0.75 * THREE.MathUtils.smoothstep(h, 23.5, 27));
    this.bay?.setDaylight(o.light, o.sun, o.amb, 0.12 + 0.4 * o.lamps, late);
    const lit = 0.3 * Math.max(0.1, o.light[1]);
    BIRD_LIGHT.value.set(Math.min(1, 0.04 + 0.5 * o.amb.r + lit * o.sun.r), Math.min(1, 0.04 + 0.5 * o.amb.g + lit * o.sun.g), Math.min(1, 0.05 + 0.5 * o.amb.b + lit * o.sun.b), 1 - o.lamps);
    if (Math.abs(o.lamps - this.lampK) < 0.002 && this.lampMats) return;
    this.lampK = o.lamps;
    this.dimLamps();
  }

  private dimLamps() {
    const k = this.lampK;
    for (const p of this.pointLights) p.intensity = p.userData.now = (p.userData.full as number) * (this.gi ? LAMP_REST : 1) * k;
    this.lowtide?.setLamps(k);
    for (const o of this.powered) o.visible = k > 0.01;
    if (!this.lampMats) {
      const DAY: Record<string, number> = { facadeLit: 0.4, nightGlow: 0, 'place:glow': 0.5, 'place:innen': 0.6, 'place:lit': 0.5 };
      const seen = new Set<THREE.Material>();
      this.group.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (!m || Array.isArray(m) || seen.has(m)) return;
        seen.add(m);
        if (m.name in DAY && m instanceof THREE.MeshBasicMaterial) (this.lampMats ??= []).push({ m, full: m.color.clone(), day: DAY[m.name] });
        else if (o.name === 'lampLeds') (this.lampMats ??= []).push({ m, full: (m as THREE.MeshStandardMaterial).emissiveIntensity, day: 0.02 });
      });
      this.lampMats ??= [];
    }
    for (const { m, full, day } of this.lampMats) {
      const f = day + (1 - day) * k;
      if (typeof full === 'number') (m as THREE.MeshStandardMaterial).emissiveIntensity = full * f;
      else (m as THREE.MeshBasicMaterial).color.copy(full).multiplyScalar(f);
    }
  }

  /** Bewegliches auf der Fluchtroute (Zombie Escape); null auf Maps ohne Ereignisse */
  events: ZeEventFx | null = null;
  /** Schotts und Bewässerung, Magnetbahn (nur auf Maps, die sie haben) */
  controls: ControlsFx | null = null;
  /** Bereiche mit Lichtschalter */
  darks: DarkZones | null = null;
  /** CURFEW: Behälter, Beutel, Zug und Stromausfall */
  curfew: CurfewFx | null = null;
  /** Lichthöfe und Lichtpfützen: weg, sobald der Strom ausfällt */
  private readonly powered: THREE.Object3D[] = [];
  private buried: THREE.Object3D[] | null = null;
  train: MonoTrain | null = null;
  /** die Map ohne Teile, die sich bewegen oder verschwinden: die zeichnet `events` */
  readonly map: MapDef;

  constructor(
    private readonly full: MapDef,
    readonly quality: RenderQuality,
  ) {
    const map = (this.map = full.ze?.events?.length ? { ...full, brushes: full.brushes.filter((b) => !b.part), decor: full.decor.filter((d) => !d.ev) } : full);
    this.theme = themeFor(map);
    this.group.name = `map:${map.id}`;
    this.buildGeometry();
    this.buildFacadeDetail();
    this.buildDressingDetail();
    this.buildGroundDetail();
    this.buildDoors();
    this.buildDecor();
    this.buildSiteHolos();
    this.buildBackdrop();
    this.batchStatic();
    this.buildMoving();
    // Licht
    const T = this.theme;
    const L = lightSetup(map);
    this.hemi = new THREE.HemisphereLight(T.hemiSky, T.hemiGround, L.hemiIntensity);
    this.group.add(this.hemi);
    this.sun = new THREE.DirectionalLight(T.sunColor, L.sunIntensity);
    const d = new THREE.Vector3(...L.sunDir);
    this.sunDirection = d.clone();
    // Die Insel ist zu groß für eine einzige Schattenkarte: Dort wandert ein Ausschnitt mit der Kamera (shadowFocus)
    const half = map.terrain ? SHADOW_REACH : Math.max(map.bounds.max.x - map.bounds.min.x, map.bounds.max.z - map.bounds.min.z) / 2;
    const cx = (map.bounds.max.x + map.bounds.min.x) / 2,
      cz = (map.bounds.max.z + map.bounds.min.z) / 2;
    this.sun.position.set(cx + d.x * 120, d.y * 120, cz + d.z * 120);
    this.sun.target.position.set(cx, 0, cz);
    this.group.add(this.sun.target);
    if (quality.shadows !== 'off') {
      this.sun.castShadow = true;
      const s = quality.shadows === 'high' ? 4096 : 2048;
      this.sun.shadow.mapSize.set(s, s);
      const cam = this.sun.shadow.camera;
      cam.left = -half * 1.1;
      cam.right = half * 1.1;
      cam.top = half * 1.1;
      cam.bottom = -half * 1.1;
      cam.near = 10;
      cam.far = 300;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.04;
      this.sun.shadow.radius = 2;
    }
    this.group.add(this.sun);
    // Indirektes Licht vom sonnigen Boden: von schräg unten aus der sonnenabgewandten Richtung, in Bodenfarbe.
    // Hellt Schattenseiten von Wänden und Unterseiten (Vordächer, Balkone, Decken an Öffnungen) warm auf,
    // den Boden selbst nicht (Licht kommt von unten). Ohne Schatten, nur bei Tag.
    if (!T.night) {
      const gc = new THREE.Color(T.ground).lerp(new THREE.Color(0xffffff), 0.25).multiply(new THREE.Color(T.sunColor));
      this.bounce = new THREE.DirectionalLight(gc, this.sun.intensity * BOUNCE[map.theme]);
      const bd = new THREE.Vector3(-d.x, -0.45, -d.z).normalize();
      this.bounce.position.set(cx + bd.x * 100, bd.y * 100, cz + bd.z * 100);
      this.bounce.target = this.sun.target;
      this.group.add(this.bounce);
    }
    this.buildLights();
    this.buildWeather();
    this.dressBare();
    this.ready = Promise.all([this.attachProps(), this.plantTrees()]).then(() => {
      this.dressBare();
      // nachgeladene Laternen gehören jetzt auch zu den Lampen
      if (this.disposed || !this.lampMats) return;
      const k = this.lampK;
      this.lampK = 1;
      this.dimLamps();
      this.lampMats = null;
      this.lampK = k;
      this.dimLamps();
    });
  }

  /** Teile ohne eigenes Bild bekommen eine echte Oberfläche (surfaceDetail.ts), fehlende Eckfarben werden weiß statt schwarz */
  private dressBare() {
    if (this.disposed) return;
    fillColors(this.group);
    if (this.quality.textures === 'high') dressBare(this.group);
  }

  private propBrushes = { crates: [] as Brush[], barrels: [] as Brush[], ac: [] as Decor[], dumpsters: [] as Decor[], vehicles: [] as Decor[], street: [] as Decor[], lamps: [] as Decor[], interior: [] as Decor[] };
  private disposed = false;

  /** erfüllt, sobald nachgeladene Gegenstände und Bäume in der Szene stehen */
  readonly ready: Promise<unknown>;

  /** Schatten der festen Teile (null ohne Schatten oder bevor die Map fertig steht) */
  shadowCache: ShadowCache | null = null;

  /** Die Map steht vollständig: Tiefe der Mauern und Schatten der festen Teile vorbereiten */
  settle(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    if (this.disposed || this.shadowCache) return;
    const fill = buildDepthFill(this.group);
    if (fill) {
      this.group.add(fill);
      this.disposables.push(fill.material as THREE.Material);
    }
    if (this.quality.shadows === 'off') return;
    this.shadowCache = new ShadowCache(renderer, scene, this.group, this.sun);
    this.disposables.push(this.shadowCache);
  }

  /** Festlegen, was die Spiegelung auf nassem Boden auslässt (alles muss schon in der Szene sein) */
  prepareReflection(scene: THREE.Scene) {
    const h = this.rain?.height;
    if (h) this.reflection?.prepare(scene, (x, z) => heightAt(h, x, z));
    else if (this.sea) this.reflection?.prepare(scene, () => -Infinity);
  }

  /** Spiegelaufnahmen der Map (gi/probes.ts); null ohne echte Grafikkarte und im Profil „Wettkampf“ */
  probes: ProbeMaps | null = null;

  /**
   * Nimmt die fertige Map für Spiegelungen auf. Läuft hinter dem Ladebildschirm und gibt nach jeder Aufnahme Zeit ab.
   * Nur die Map selbst zählt: Spieler, Waffen und Effekte bleiben draußen (`leave`).
   */
  async captureProbes(renderer: THREE.WebGLRenderer, scene: THREE.Scene, world: CollisionWorld, q: { count: number; size: number }, alive: () => boolean) {
    const gi = this.gi;
    if (!gi || !q.count || this.probes) return;
    const maps = new ProbeMaps(renderer, planProbes(world, gi.data, q.count), q.size);
    const pm = new THREE.PMREMGenerator(renderer);
    try {
      for (let k = 0; k < maps.plan.probes.length; k++) {
        // Schatten der Sonne stimmen für alle sechs Seiten: nur einmal je Aufnahme
        this.mapOnly(renderer, scene, k === 0, () => maps.capture(k, scene, pm, 400));
        await new Promise((r) => setTimeout(r));
        if (!alive() || this.disposed) return maps.dispose();
      }
      maps.finish();
      gi.setProbes(maps.plan);
      this.probes = maps;
      this.disposables.push(maps);
    } finally {
      pm.dispose();
    }
  }

  private renewAt = 0;
  private renewed = 0;
  /**
   * Insel: Das Licht ändert sich, also werden die Spiegelungen reihum erneuert, je Schritt eine Würfelseite.
   * 0,4 s je Schritt: Eine Runde dauert etwa eine Minute, das ist eine halbe Inselstunde.
   */
  renewProbes(renderer: THREE.WebGLRenderer, scene: THREE.Scene, dt: number) {
    const maps = this.probes;
    if (!maps || (this.renewAt += dt) < 0.4) return;
    this.renewAt = 0;
    const n = maps.plan.probes.length * 7;
    this.mapOnly(renderer, scene, false, () => maps.renew(Math.floor(this.renewed / 7) % maps.plan.probes.length, this.renewed % 7, scene, 400));
    this.renewed = (this.renewed + 1) % n;
  }

  /** Nur die Map zeichnen, ohne Spieler, Waffen und Effekte */
  private mapOnly(renderer: THREE.WebGLRenderer, scene: THREE.Scene, shadows: boolean, draw: () => void) {
    const sm = renderer.shadowMap,
      auto = sm.autoUpdate,
      hidden: THREE.Object3D[] = [];
    for (const c of scene.children) {
      if (c === this.group || c.name === 'sky') continue;
      c.traverseVisible((o) => ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite || (o as THREE.Line).isLine) && hidden.push(o));
    }
    // Lichter bleiben an, sonst übersetzt three.js alle Shader neu
    const layers = hidden.map((o) => o.layers.mask);
    for (const o of hidden) o.layers.mask = 0;
    for (const c of this.culled) c.showAll();
    const wet = WET_RON.value;
    WET_RON.value = 0;
    sm.autoUpdate = false;
    sm.needsUpdate = shadows;
    try {
      draw();
    } finally {
      hidden.forEach((o, i) => (o.layers.mask = layers[i]));
      sm.autoUpdate = auto;
      WET_RON.value = wet;
    }
  }

  /** vorberechnetes indirektes Licht; null, solange es lädt oder wenn die Datei fehlt */
  gi: GiVolume | null = null;

  /** Ersetzt Hemisphären- und Gegenlicht durch das Lichtvolumen; Lampen bleiben schwach für Glanz und Oberflächenrelief */
  setGi(v: GiVolume) {
    this.gi = v;
    this.disposables.push(v);
    this.group.add(v);
    v.useTiles();
    if (this.map.rig && this.rain) v.setOpen((x, z) => heightAt(this.rain!.height, x, z));
    // Das feine Licht enthält die weichen Schatten am Wandfuß schon; der aufgemalte Verlauf bleibt nur als Ansatz
    if (v.tiles) this.group.traverse((o) => o.name === 'contactShadows' && (((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uK.value = 0.35));
    this.group.remove(this.hemi);
    if (this.bounce) this.group.remove(this.bounce);
    for (const p of this.pointLights) p.intensity = p.userData.now = (p.userData.full as number) * LAMP_REST * this.lampK;
  }

  /** Kisten-Variante je Theme, deterministisch aus der Position */
  private crateVariant(b: Brush): PropId {
    const pal: Record<ThemeId, PropId[]> = {
      desert: ['crate_wood', 'crate_wood', 'crate_plain'],
      industrial: ['crate_metal', 'crate_wood'],
      neon: ['crate_metal', 'crate_plain'],
      arctic: ['crate_wood', 'crate_metal'],
      training: ['crate_wood', 'crate_plain'],
      outbreak: ['crate_metal', 'crate_wood', 'crate_plain'],
      ruins: ['crate_wood', 'crate_plain'],
      garden: ['crate_plain', 'crate_metal'],
      harbor: ['crate_plain', 'crate_metal'],
      ocean: ['crate_metal', 'crate_plain'],
    };
    const l = pal[this.map.theme];
    return l[hash32(Math.round(b.min.x * 100), Math.round(b.min.z * 100), Math.round(b.min.y * 100)) % l.length];
  }

  /** Palmen und Tannen (trees.ts). Lädt ein Modell nicht, steht dort der Stamm in Größe der Kollisionsbox. */
  private treeFocus: ((cam: THREE.Vector3) => void) | null = null;
  private meadow: Meadow | null = null;
  private lowtide: LowtideScene | null = null;

  private plantTrees(): Promise<void> | undefined {
    const spots = [...planTrees(this.map, this.quality.decorDetail, this.landmarkSpot), ...planFlora(this.map, this.quality.decorDetail, this.houses), ...(this.sea ? planNature(this.map, this.sea.y, this.quality.decorDetail) : [])];
    if (!spots.length) return;
    return buildTrees(spots).then(
      (t) => {
        if (this.disposed) return t.dispose();
        this.group.add(t.group);
        this.disposables.push(t);
        this.animated.push(t.animate);
        this.treeFocus = t.focus;
      },
      (e: unknown) => {
        console.warn('Bäume und Pflanzen nicht geladen', e);
        if (this.disposed) return;
        for (const d of this.map.decor) {
          if (!isTree(d.kind)) continue;
          const h = d.kind === 'palm' ? 3.2 : 2.2;
          const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.5, h, 0.5), this.std(0x7a5a3a, 0.9));
          trunk.position.y = h / 2;
          const g = new THREE.Group();
          g.add(trunk);
          this.placeDecor(g, d);
        }
      },
    );
  }

  /**
   * Setzt die Prop-Modelle ein, sobald sie geladen sind (der Ladebildschirm wartet darauf). Kisten füllen ihre
   * Kollisionsbox exakt, Fässer stehen im Raster darin, Klimageräte hängen über Kopfhöhe an der Wand.
   * Fehlt ein Modell, wird die bisherige Darstellung (Box/Zylinder/Grundkörper) verwendet.
   */
  private landmarkSpot: { x: number; z: number; r: number } | null = null;
  private attachProps(): Promise<void> {
    return preloadProps(propsFor(this.full)).then(() => {
      if (this.disposed) return;
      const before = new Set(this.group.children);
      const mats = new Map<PropId, THREE.Matrix4[]>();
      const add = (id: PropId, m: THREE.Matrix4) => {
        let l = mats.get(id);
        if (!l) mats.set(id, (l = []));
        l.push(m);
      };
      const q = new THREE.Quaternion();
      const UP = new THREE.Vector3(0, 1, 0);
      const fallback = new GeoBuf(matScale('crate'));
      for (const b of this.propBrushes.crates) {
        const id = this.crateVariant(b);
        const w = b.max.x - b.min.x,
          h = b.max.y - b.min.y,
          d = b.max.z - b.min.z;
        if (!getProp(id)) {
          addBox(fallback, V(b.min.x, b.min.y, b.min.z), V(b.max.x, b.max.y, b.max.z), brushColor(b), b.min.y <= 0.02);
          continue;
        }
        // Drehung in 90°-Schritten (quadratische Grundfläche) bzw. 180° – die Box bleibt exakt ausgefüllt
        const r = hash32(Math.round(b.min.z * 100), Math.round(b.min.x * 100), 7) % 4;
        const quarter = Math.abs(w - d) < 0.01 ? r : (r & 1) * 2;
        q.setFromAxisAngle(UP, (quarter * Math.PI) / 2);
        const sx = quarter % 2 ? d : w,
          sz = quarter % 2 ? w : d;
        add(id, new THREE.Matrix4().compose(V((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2), q, V(sx, h, sz)));
      }
      for (const b of this.propBrushes.barrels) {
        const w = b.max.x - b.min.x,
          h = b.max.y - b.min.y,
          d = b.max.z - b.min.z;
        const nx = Math.max(1, Math.round(w / 0.6)),
          nz = Math.max(1, Math.round(d / 0.6));
        const ok = getProp('barrel_blue') && getProp('barrel_red');
        if (!ok) {
          this.group.add(this.barrels(b));
          continue;
        }
        for (let i = 0; i < nx; i++)
          for (let j = 0; j < nz; j++) {
            const hs = hash32(Math.round(b.min.x * 100), Math.round(b.min.z * 100), i, j);
            const red = this.map.theme === 'industrial' ? hs % 3 !== 0 : hs % 4 === 0;
            const id: PropId = red ? 'barrel_red' : 'barrel_blue';
            const sz = getProp(id)!.size;
            const cw = w / nx,
              cd = d / nz;
            q.setFromAxisAngle(UP, ((hs >> 4) % 628) / 100);
            add(id, new THREE.Matrix4().compose(V(b.min.x + cw * (i + 0.5), b.min.y, b.min.z + cd * (j + 0.5)), q, V((cw * 0.97) / sz.x, h / sz.y, (cd * 0.97) / sz.z)));
          }
      }
      const ac = getProp('aircon');
      for (const d of this.propBrushes.ac) {
        if (!ac) {
          const o = this.decorObject(d)!;
          this.placeDecor(o, d);
          continue;
        }
        // Rückseite an der Wand (lokal z = 0), vertikal um die Deko-Position zentriert
        const s = 1.15;
        const m = new THREE.Matrix4()
          .makeTranslation(d.pos.x, d.pos.y, d.pos.z)
          .multiply(new THREE.Matrix4().makeRotationY(d.yaw ?? 0))
          .multiply(new THREE.Matrix4().makeTranslation(0, (-ac.size.y * s) / 2, (ac.size.z * s) / 2))
          .multiply(new THREE.Matrix4().makeScale(s, s, s));
        add('aircon', m);
      }
      const dump = getProp('dumpster');
      for (const d of this.propBrushes.dumpsters) {
        // Kollision: 2,0 × 1,4 × 1,08 m (builder.ts), Drehung in 90°-Schritten
        const yaw = Math.round((d.yaw ?? 0) / (Math.PI / 2)) * (Math.PI / 2);
        if (!dump) {
          const box = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.4, 1.08), this.std(0x2f5a3a, 0.7, 0.4));
          box.position.y = 0.7;
          const g = new THREE.Group();
          g.add(box);
          this.placeDecor(g, { ...d, yaw });
          continue;
        }
        q.setFromAxisAngle(UP, yaw);
        add('dumpster', new THREE.Matrix4().compose(V(d.pos.x, d.pos.y, d.pos.z), q, V(2.0 / dump.size.x, 1.4 / dump.size.y, 1.08 / dump.size.z)));
      }
      // Große Deckungen (Autos, Wagen, Zelte, Tanks …): Modell in Originalmaßen (Kollision COVER_PARTS folgt seiner
      // Silhouette), Drehung in 90°-Schritten. Ohne Modell werden die Kollisionskörper selbst gezeichnet.
      let canopy: THREE.BufferGeometry | null = null;
      const places = new PlaceKit(atlasTheme(this.map.theme), this.quality.textures, this.quality.decorDetail);
      if (this.map.floors.some((f) => f.room)) drawRooms(places, this.map, this.linings);
      drawHouses(places, this.houses);
      for (const d of this.propBrushes.vehicles) {
        drawPlace(places, d); // Läden, Garküchen, Tankstelle … (places.ts), bei Modellen nur Ergänzungen
        if (!isCoverProp(d.kind) || (PLACE_KINDS as readonly string[]).includes(d.kind)) continue;
        const kind = d.kind as CoverPropKind;
        const yaw = Math.round((d.yaw ?? 0) / (Math.PI / 2)) * (Math.PI / 2);
        if (kind === 'stall') {
          const seed = hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 23);
          const goods = new THREE.Mesh(stallGeometry(seed), this.shared('stall', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })));
          const cloth = new THREE.Mesh((canopy ??= canopyGeometry()), this.shared(`canopy:${d.color ?? 0xa8422e}`, () => new THREE.MeshStandardMaterial({ map: canopyTexture(d.color ?? 0xa8422e), roughness: 0.95, side: THREE.DoubleSide })));
          goods.castShadow = goods.receiveShadow = cloth.castShadow = cloth.receiveShadow = true;
          const g = new THREE.Group();
          g.add(goods, cloth);
          this.disposables.push(goods.geometry);
          this.placeDecor(g, { ...d, yaw });
          continue;
        }
        if (kind === 'arcade' || kind === 'vending') {
          // Automaten: Gehäuse mit Eckfarben, Front leuchtet selbst (kein Licht auf der Umgebung)
          const seed = hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 29);
          const body = new THREE.Mesh(machineGeometry(kind, d.color ?? [0x7a1f5c, 0x1f4a7a, 0x7a4a14, 0x2a2f3a][seed % 4]), this.shared('machine', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));
          const tex = machineTexture(kind, seed);
          const screen = new THREE.Mesh(machineScreen(kind), this.shared(`screen:${tex.uuid}`, () => new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: kind === 'arcade' ? 1.5 : 1.15, roughness: 0.25 })));
          body.castShadow = body.receiveShadow = true;
          const g = new THREE.Group();
          g.add(body, screen);
          this.disposables.push(body.geometry, screen.geometry);
          this.placeDecor(g, { ...d, yaw });
          continue;
        }
        const id = PART_OF[kind] ?? (kind as PropId);
        if (!getProp(id)) {
          const g = new THREE.Group();
          const mat = this.std(kind === 'van' ? 0xc9c6bd : kind === 'tent' ? 0x5d6248 : kind === 'wagon' ? 0x6b4a34 : 0x4a6a8a, 0.55, 0.3);
          for (const p of COVER_PARTS[kind]) {
            const box = new THREE.Mesh(new THREE.BoxGeometry(p.hx * 2, p.y1 - p.y0, p.z1 - p.z0), mat);
            box.position.set(p.x ?? 0, (p.y0 + p.y1) / 2, (p.z0 + p.z1) / 2);
            g.add(box);
          }
          this.placeDecor(g, { ...d, yaw });
          continue;
        }
        q.setFromAxisAngle(UP, yaw);
        const base = new THREE.Matrix4().compose(V(d.pos.x, d.pos.y, d.pos.z), q, V(1, 1, 1));
        if (kind === 'pallet_load') {
          // drei Lagen Kartons (3 × 2) auf der Palette, einzelne fehlen in der obersten Lage nie: Die Kollision ist ein voller Block
          const c = getProp('carton');
          const seed = hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 41);
          if (c) {
            const nx = 3,
              nz = 2,
              ny = 3,
              w = 1.2 / nx,
              dz = 1.12 / nz,
              h = (1.16 - 0.146) / ny;
            for (let iy = 0; iy < ny; iy++)
              for (let ix = 0; ix < nx; ix++)
                for (let iz = 0; iz < nz; iz++) {
                  const n = hash32(seed, ix + iz * 3 + iy * 7);
                  const l = new THREE.Matrix4().compose(V(-0.6 + (ix + 0.5) * w, 0.146 + iy * h, -0.56 + (iz + 0.5) * dz), new THREE.Quaternion().setFromAxisAngle(UP, (n & 1 ? Math.PI : 0) + (((n >> 3) % 9) - 4) * 0.006), V((w * 0.985) / c.size.x, h / c.size.y, (dz * 0.985) / c.size.z));
                  add('carton', base.clone().multiply(l));
                }
          }
        }
        if (kind === 'boxtruck') {
          // Firmenaufschrift auf beiden Seiten des Koffers
          const n = hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 43) % 3;
          const g = new THREE.Group();
          for (const s of [1, -1]) {
            const m = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 1.7), this.shared(`lkw:${n}`, () => new THREE.MeshStandardMaterial({ map: truckSign(n), transparent: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 })));
            m.position.set(s * 1.066, 1.82, -0.95);
            m.rotation.y = (s * Math.PI) / 2;
            m.receiveShadow = true;
            m.userData.noShadow = true;
            g.add(m);
            this.disposables.push(m.geometry);
          }
          this.placeDecor(g, { ...d, yaw });
        }
        for (const l of assembly(kind, hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 17))) add(id, base.clone().multiply(l));
      }
      // Regale, Spinde, Werkbänke an den Innenwänden; fehlt ein Modell, zeichnet interiorObject eine einfache Fassung
      for (const d of this.propBrushes.interior) {
        const kind = d.kind as InteriorKind;
        if (!FURNITURE_PARTS[kind].every((id) => getProp(id))) {
          this.placeDecor(this.interiorObject(d), d);
          continue;
        }
        const base = new THREE.Matrix4().compose(V(d.pos.x, d.pos.y, d.pos.z), q.setFromAxisAngle(UP, d.yaw ?? 0), V(1, 1, 1));
        for (const part of furnish(d)) add(part.id, base.clone().multiply(part.m));
        if (kind === 'shelf') {
          // Rückwand aus Blech: das Regal hält Kugeln auf, also sieht man nicht hindurch
          const [w, h, dd] = INTERIOR_PROPS.shelf;
          const g = new THREE.Group();
          const back = new THREE.Mesh(new THREE.BoxGeometry((d.size?.x ?? w) - 0.03, (d.size?.y ?? h) - 0.04, 0.015), this.std(0x4a5148, 0.7, 0.35));
          back.position.set(0, (d.size?.y ?? h) / 2 - 0.01, -(d.size?.z ?? dd) / 2 + 0.01);
          g.add(back);
          this.placeDecor(g, d);
        }
      }
      // Straßenmobiliar: Modell füllt genau die Kollisionsbox (Maße STREET_PROPS), Drehung in 90°-Schritten
      const hedges: THREE.Matrix4[] = [];
      for (const d of this.propBrushes.street) {
        const kind = d.kind as StreetPropKind;
        const [sx, sy, sz] = STREET_PROPS[kind];
        const yaw = Math.round((d.yaw ?? 0) / (Math.PI / 2)) * (Math.PI / 2);
        const a = getProp(kind);
        if (!a) {
          const box = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), this.std(kind === 'barrier' ? 0x9a9690 : 0x5a6068, 0.7, kind === 'barrier' ? 0 : 0.5));
          box.position.y = sy / 2;
          const g = new THREE.Group();
          g.add(box);
          this.placeDecor(g, { ...d, yaw });
          continue;
        }
        q.setFromAxisAngle(UP, yaw);
        add(kind, new THREE.Matrix4().compose(V(d.pos.x, d.pos.y, d.pos.z), q, V(sx / a.size.x, sy / a.size.y, sz / a.size.z)));
        // Pflanzkübel bepflanzen: geschnittene Buchs-Hecke (prozedural, rein optisch, 0,3 m über dem Kübelrand,
        // damit Laub keine Spieler verdeckt, die man nicht treffen kann)
        if (kind === 'planter') hedges.push(new THREE.Matrix4().compose(V(d.pos.x, d.pos.y + sy - 0.04, d.pos.z), q, V(1, 1, 1)));
      }
      if (hedges.length) {
        const [sx, , sz] = STREET_PROPS.planter;
        const { core, leaves } = hedgeGeometry(sx - 0.1, 0.34, sz - 0.08);
        for (const [g, m, name] of [[core, hedgeMaterial(), 'hedges'], [leaves, leafMaterial(), 'hedges:leaf']] as const) {
          const im = new THREE.InstancedMesh(g, m, hedges.length);
          hedges.forEach((x, i) => im.setMatrixAt(i, x));
          im.instanceMatrix.needsUpdate = true;
          im.computeBoundingSphere();
          im.castShadow = im.receiveShadow = true;
          im.name = name;
          this.group.add(im);
          this.disposables.push(g);
        }
      }
      // Laternen: Mast steht in der Kollisionsbox (0,24 × 4,2 m).
      // Near-Future: schlanke Stele mit LED-Halo-Ring (prozedural, alle Laternen in wenigen Meshes)
      {
        const poles: THREE.BufferGeometry[] = [];
        const rings = new Map<number, THREE.BufferGeometry[]>();
        for (const d of this.propBrushes.lamps) {
          const m = new THREE.Matrix4().compose(V(d.pos.x, d.pos.y, d.pos.z), q.setFromAxisAngle(UP, d.yaw ?? 0), V(1, 1, 1));
          const pole = new THREE.CylinderGeometry(0.045, 0.075, 4.05, 10).translate(0, 2.025, 0);
          const foot = new THREE.CylinderGeometry(0.13, 0.15, 0.12, 12).translate(0, 0.06, 0);
          const cap = new THREE.CylinderGeometry(0.2, 0.2, 0.05, 20).translate(0, 4.17, 0);
          const stem = new THREE.CylinderGeometry(0.035, 0.035, 0.18, 8).translate(0, 4.07, 0);
          for (const g of [pole, foot, cap, stem]) poles.push((g.index ? g.toNonIndexed() : g).applyMatrix4(m));
          const col = d.color ?? 0xffe2b0;
          const ring = new THREE.TorusGeometry(0.19, 0.022, 6, 28).rotateX(Math.PI / 2).translate(0, 4.11, 0);
          const strip = new THREE.BoxGeometry(0.018, 1.6, 0.018).translate(0, 2.4, 0.06);
          let list = rings.get(col);
          if (!list) rings.set(col, (list = []));
          for (const g of [ring, strip]) list.push((g.index ? g.toNonIndexed() : g).applyMatrix4(m));
        }
        if (poles.length) {
          const pm = new THREE.Mesh(mergeGeometries(poles)!, this.std(0x2c3138, 0.35, 0.85));
          pm.castShadow = pm.receiveShadow = true;
          pm.name = 'lamps';
          this.group.add(pm);
          this.disposables.push(pm.geometry);
          for (const [col, list] of rings) {
            const rm = new THREE.Mesh(mergeGeometries(list)!, this.glow(col, 5));
            rm.name = 'lampLeds';
            rm.userData.noShadow = true;
            this.group.add(rm);
            this.disposables.push(rm.geometry);
          }
        }
      }
      for (const [id, list] of mats) {
        const o = instanceProp(id, list);
        if (!o) continue;
        this.group.add(o);
        for (const im of o.children as THREE.InstancedMesh[]) {
          // Kleinteile in Regalen und auf Werkbänken: das Regal wirft den Schatten
          if (SMALL_PARTS.has(id)) im.castShadow = false;
          if (list.length > 3) this.culled.push(new InstanceCull(im));
        }
      }
      const placed = places.build();
      if (placed) {
        this.group.add(placed.group);
        this.disposables.push(...placed.geometries);
      }
      if (fallback.pos.length) {
        const mesh = new THREE.Mesh(fallback.build(), surfaceMaterial('crate', this.quality.textures));
        mesh.castShadow = mesh.receiveShadow = true;
        this.group.add(mesh);
        this.disposables.push(mesh.geometry);
      }
      // Marktstände, Automaten und Ersatzkörper ebenfalls zusammenfassen
      this.batchStatic(this.group.children.filter((c) => !before.has(c)));
      this.buildEvents();
    });
  }

  /** Neuer Bausatz mit den Materialien dieser Karte */
  readonly kit = () => new PlaceKit(atlasTheme(this.map.theme), this.quality.textures, this.quality.decorDetail);

  /** nach dem Zusammenfassen: bewegliche Teile bleiben eigene Netze (Tore, Vorhänge, Bewässerung, Magnetbahn) */
  private buildMoving() {
    const kit = this.kit;
    if (this.map.gates || this.map.mists || this.map.darks) {
      this.controls = new ControlsFx(this.map, kit);
      if (this.map.darks) this.darks = new DarkZones(this.map.darks, new CollisionWorld(this.map));
      this.group.add(this.controls.group);
      this.disposables.push(this.controls);
    }
    // Im Freien sind die Platten stumpf (innen poliert), sonst gleißt die tiefe Sonne darauf
    surfaceMaterial('terrazzo', this.quality.textures).roughness = this.map.hub ? 1.9 : 1;
    if (this.map.hub) {
      this.hub = new HubScene(this.map, kit(), !!this.quality.reflections);
      this.group.add(this.hub.group);
      this.disposables.push(this.hub);
      this.animated.push(this.hub.animate);
    }
    if (this.map.hub && this.map.terrain && this.sea) {
      const low = (this.lowtide = new LowtideScene(this.map, kit(), this.sea.y, islandClock.now));
      this.group.add(low.group);
      this.disposables.push(low);
      this.animated.push(low.animate);
      const pit = this.map.hub.pieces.find((p) => p.kind === 'firepit');
      if (pit) low.hearth = this.pointLights.find((l) => Math.hypot(l.position.x - pit.pos.x, l.position.z - pit.pos.z) < 0.5) ?? null;
    }
    if (this.map.rig) {
      const T = this.theme;
      this.hazeU = hazeUniforms(new THREE.Color(T.skyTop), new THREE.Color(T.skyHorizon), T.fogDensity * 0.55);
      this.rig = new RigScene(this.map, { kit, haze: this.hazeU, sun: () => this.sun, detail: this.quality.decorDetail });
      this.group.add(this.rig.group);
      this.disposables.push(this.rig);
      this.animated.push(this.rig.animate);
    }
    this.train = MonoTrain.of(this.map, kit);
    if (this.map.curfew) {
      this.curfew = new CurfewFx(this.map.curfew, kit);
      this.group.add(this.curfew.group);
      this.disposables.push(this.curfew);
    }
    if (this.train) {
      this.group.add(this.train.group);
      this.disposables.push(this.train);
    }
  }

  private buildEvents() {
    if (!this.full.ze?.events?.length) return;
    const tone = (b: Brush) => {
      const nf = NF_WALL[this.map.theme]?.[b.mat],
        color = brushColor(b);
      if (nf) color.multiply(new THREE.Color(nf.tint));
      return { mat: nf ? nf.mat : b.mat, color };
    };
    const ev = new ZeEventFx({
      map: this.full,
      theme: this.map.theme,
      kit: () => new PlaceKit(atlasTheme(this.map.theme), this.quality.textures, this.quality.decorDetail),
      blocks: (list) => {
        const g = new THREE.Group(),
          bufs = new Map<MaterialId, GeoBuf>();
        for (const b of list) {
          const t = tone(b);
          let buf = bufs.get(t.mat);
          if (!buf) bufs.set(t.mat, (buf = new GeoBuf(matScale(t.mat))));
          buf.extCur = [b.min.y, b.max.y];
          addBox(buf, V(b.min.x, b.min.y, b.min.z), V(b.max.x, b.max.y, b.max.z), t.color, false);
        }
        for (const [m, buf] of bufs) {
          const mesh = new THREE.Mesh(buf.build(), surfaceMaterial(m, this.quality.textures));
          mesh.castShadow = mesh.receiveShadow = true;
          g.add(mesh);
        }
        return g;
      },
      tone,
      std: (c, r, m) => this.std(c, r, m),
      doors: this.doors,
      disposed: () => this.disposed,
      detail: this.quality.decorDetail,
    });
    this.events = ev;
    this.group.add(ev.group);
    this.disposables.push(ev);
  }

  /** Innenputz-Flächen, daran richten sich Sockel und Verkleidung aus (gardenRooms.ts) */
  private linings: Lining[] = [];
  private buildGeometry() {
    const bufs = new Map<MaterialId, GeoBuf>();
    let curExt: [number, number] = [0, 0];
    const buf = (m: MaterialId) => {
      let b = bufs.get(m);
      if (!b) bufs.set(m, (b = new GeoBuf(matScale(m))));
      b.extCur = curExt;
      return b;
    };
    // Wandverkleidungen (walls.ts): eigene Puffer, nur senkrechte Seiten
    const skins = WALL_SKINS[this.map.theme] ?? {};
    const wallBufs = new Map<MaterialId, GeoBuf>();
    const wallIndex = new SolidIndex(this.map.brushes.filter((o) => o.style !== 'proxy' && !o.noCollide));
    const extras: THREE.Object3D[] = [];
    const containers: Brush[] = [];
    const hescos: THREE.BufferGeometry[] = [];
    const kioskLights = new KioskLights();
    let kiosks = 0;
    let paint: GeoBuf | null = null;
    // abgefaste Außenkanten ab mittlerer Effektstufe (bevel.ts)
    const solid = this.quality.decorDetail >= 0.5 ? new SolidIndex(this.map.brushes.filter((o) => o.style !== 'proxy')) : null;
    // deckungsgleiche Außenflächen verschiedener Blöcke auseinanderrücken, sonst flackern sie (declash.ts)
    // Roste der Bohrinsel zeichnet rigScene.ts: dort sieht man hindurch
    const shown = this.map.brushes.filter((b) => b.mat !== 'clip' && b.style !== 'proxy' && !(this.map.rig && b.mat === 'metal_grate'));
    const looks = (b: Brush) => (skins[b.mat] && isWall(b) ? undefined : `${b.mat}:${b.style ?? ''}:${brushColor(b).getHexString()}`);
    const sides = declash(shown.map((b) => ({ min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z], look: looks(b) })), 0.004);
    for (const [i, b] of shown.entries()) {
      const min = V(...sides[i].min),
        max = V(...sides[i].max);
      if (max.x - min.x < 1e-3 || max.y - min.y < 1e-3 || max.z - min.z < 1e-3) continue;
      const color = brushColor(b);
      // Kisten und Fass-Gruppen bekommen Modelle (attachProps), Rückfall auf Boxen/Zylinder, falls sie nicht laden
      if (b.style === 'barrel_stack') {
        this.propBrushes.barrels.push(b);
        continue;
      }
      if (isContainer(b)) {
        containers.push(b);
        continue;
      }
      if (b.style === 'crate' && b.mat === 'crate') {
        this.propBrushes.crates.push(b);
        continue;
      }
      const nf = NF_WALL[this.map.theme]?.[b.mat];
      if (nf) color.multiply(new THREE.Color(nf.tint));
      // Polarstation: lackierte Blechmodule kräftiger als die verwitterten Container
      if (this.map.look === 'station' && !b.style) {
        if (b.mat === 'container_red') color.setRGB(color.r * 1.9, color.g * 1.75, color.b * 1.7);
        else if (b.mat === 'container_blue') color.multiplyScalar(1.7);
      }
      curExt = [min.y, max.y];
      const put: BoxFn = (m, x0, y0, z0, x1, y1, z1, c, skipBottom = false) => addBox(m === 'paint' ? ((paint ??= new GeoBuf(2)), (paint.extCur = curExt), paint) : buf(m), V(x0, y0, z0), V(x1, y1, z1), c, skipBottom);
      if (b.style === 'kiosk') {
        kiosk(b, put, kioskLights, kiosks++);
        this.coverCount++;
        continue;
      }
      const cover = coverKind(b, this.map.brushes);
      if (cover) {
        const kit = coverKit(cover, this.map.theme);
        if (kit === 'hesco') {
          hescos.push(hescoGeometry(b, new THREE.Color(HESCO_TINT[this.map.theme] ?? 0xffffff)));
          hescoDetails(b, buf, put, this.map.theme === 'arctic' ? 'snow' : this.map.theme === 'desert' ? 'sand' : 'dirt');
        } else if (kit === 'ledBlock') ledBlock(b, put, this.map.theme);
        else if (kit === 'powerUnit') powerUnit(b, put);
        else addCover(cover, b, buf, nf ? nf.mat : b.mat, color);
        this.coverCount++;
        continue;
      }
      if (solidGrate(b)) {
        addPartition(b, buf, color, !!this.theme.night);
        this.partitionCount++;
        continue;
      }
      if (b.style === 'pillar') {
        addPillar(b, buf, nf ? nf.mat : b.mat, color);
        this.pillarCount++;
        continue;
      }
      const r = solid ? bevelSize(b) : 0;
      const flags = r > 0 ? exposedEdges(b, solid!) : null;
      const flat = buf(nf ? nf.mat : b.mat);
      const skin = skins[b.mat];
      let side = flat,
        sideColor = color;
      if (skin && isWall(b)) {
        side = wallBufs.get(b.mat) ?? new GeoBuf(skinScale(skin), true);
        wallBufs.set(b.mat, side);
        side.extCur = curExt;
        const plan = planWall(b, skin, wallIndex, this.map.theme);
        side.wallCur = { plan, min, max };
        sideColor = plan.color;
        if (b.tint !== undefined) for (const c of [sideColor, plan.indoor]) c.multiply(new THREE.Color(b.tint));
        this.wallCount++;
      }
      // Ober- und Unterseiten (Böden, Dächer) behalten das Material der Map
      if (flags && flags.some((f) => f)) {
        for (const p of chamferedBox(min, max, flags, r, min.y <= 0.02)) {
          const up = Math.abs(p.n.y) > 0.75;
          (up ? flat : side).poly(p.pts, p.n, up ? color : sideColor, p.uvAxes);
        }
        this.bevelCount++;
      } else addBox(side, min, max, sideColor, min.y <= 0.02, flat, color);
    }
    // Innenputz der Räume (roomWalls.ts)
    const lining = LINING[this.map.theme];
    if (lining && skins[lining]) {
      const side = wallBufs.get(lining) ?? new GeoBuf(skinScale(skins[lining]!), true);
      wallBufs.set(lining, side);
      this.linings = planLinings(this.map.brushes, wallIndex, this.map.theme, (x, y, z) => !!roomAt(this.map, x, y, z));
      for (const l of this.linings) {
        side.extCur = [l.floor, l.top];
        side.wallCur = { plan: l.plan, min: V(-1e3, l.floor, -1e3), max: V(1e3, l.top, 1e3) };
        side.quad(...l.quad, l.n, l.plan.color, Math.abs(l.n.x) > 0.5 ? [2, 1] : [0, 1]);
        this.liningCount++;
      }
      drawLids(side, this.map.theme, this.linings, (c) => roomTone(c));
    }
    // Ballast der Kräne: gestapelte Betonplatten in der Kollisionsbox
    for (const d of this.map.decor) {
      if (d.kind !== 'crane') continue;
      const n = 5,
        e = CRANE.base / n;
      curExt = [d.pos.y, d.pos.y + CRANE.base];
      const all = new Array(12).fill(true);
      for (let i = 0; i < n; i++) {
        const y0 = d.pos.y + i * e;
        for (const p of chamferedBox(V(d.pos.x - 1.2, y0 + (i ? 0.012 : 0), d.pos.z - 1.2), V(d.pos.x + 1.2, y0 + e - 0.012, d.pos.z + 1.2), all, 0.035, i === 0)) buf('concrete').poly(p.pts, p.n, new THREE.Color(0xffffff).multiplyScalar(0.86 + 0.06 * (hash32(Math.round(d.pos.x), Math.round(d.pos.z), i) % 4)), p.uvAxes);
        addBox(buf('concrete_dark'), V(d.pos.x - 1.15, y0 - 0.02, d.pos.z - 1.15), V(d.pos.x + 1.15, y0 + 0.03, d.pos.z + 1.15), new THREE.Color(0x555555), true);
      }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) addBox(buf('metal_dark'), V(d.pos.x + sx * 1.0 - 0.2, d.pos.y + CRANE.base - 0.02, d.pos.z + sz * 1.0 - 0.2), V(d.pos.x + sx * 1.0 + 0.2, d.pos.y + CRANE.base + 0.03, d.pos.z + sz * 1.0 + 0.2), new THREE.Color(0xffffff), true);
    }
    const boxes = buildContainers(containers, this.map.theme);
    if (boxes) this.group.add(boxes);
    curExt = [0, 0];
    for (const r of this.map.ramps) addRamp(buf(r.mat), r, new THREE.Color(0xffffff));
    if (hescos.length) {
      const mesh = new THREE.Mesh(mergeGeometries(hescos), hescoMaterial());
      mesh.name = 'brushes:hesco';
      mesh.castShadow = mesh.receiveShadow = true;
      extras.push(mesh);
      this.disposables.push(mesh.geometry);
    }
    if (paint) {
      const mesh = new THREE.Mesh((paint as GeoBuf).build(), paintMaterial(this.quality.textures));
      mesh.name = 'brushes:paint';
      mesh.castShadow = mesh.receiveShadow = true;
      extras.push(mesh);
      this.disposables.push(mesh.geometry);
    }
    this.glassFronts = kioskLights.panes;
    const lit = kioskLights.build();
    if (lit) {
      const mesh = new THREE.Mesh(lit, kioskMaterial());
      mesh.name = 'brushes:kiosk';
      extras.push(mesh);
      this.disposables.push(lit);
    }
    for (const [m, b, wall] of [...[...bufs].map(([m, b]) => [m, b, false] as const), ...[...wallBufs].map(([m, b]) => [m, b, true] as const)]) {
      if (!b.pos.length) continue;
      const mat = wall ? wallMaterial(this.map.theme, m, skins[m]!, this.quality.textures) : surfaceMaterial(m, this.quality.textures);
      const mesh = new THREE.Mesh(b.build(), mat);
      mesh.name = wall ? `brushes:wall:${m}` : `brushes:${m}`;
      mesh.receiveShadow = true;
      mesh.castShadow = !MAT_SPECS[m].transparent && !MAT_SPECS[m].emissive;
      mesh.matrixAutoUpdate = false;
      if (MAT_SPECS[m].transparent) mesh.renderOrder = 2;
      this.group.add(mesh);
      this.disposables.push(mesh.geometry);
    }
    for (const e of extras) this.group.add(e);
  }

  /** Deckungsblöcke mit Detailmodell (Diagnose) */
  coverCount = 0;
  /** Stützen mit Detailmodell (Diagnose) */
  pillarCount = 0;
  /** Blech-Trennwände statt undurchsichtiger Gitterwände (Diagnose) */
  partitionCount = 0;
  /** Innenputz-Flächen (Diagnose) */
  liningCount = 0;
  /** Blöcke mit Wandverkleidung (Diagnose) */
  wallCount = 0;
  /** Blöcke mit abgefasten Kanten (Diagnose) */
  bevelCount = 0;
  /** Anzahl Fassaden-Bauteile und Decals (Diagnose) */
  facadeBoxes = 0;
  decalCount = 0;
  /** Lichtflecken bei Nacht (Diagnose) */
  glowCount = 0;
  /** Fensterscheiben der Hauswände (zerbrechen nur optisch, siehe glass.ts) */
  facadePanes: FacadePane[] = [];
  /** runde Teile der Häuser auf Terrarium, zeichnet drawHouses() */
  private houses: HousePart[] = [];
  /** weitere zerbrechliche Scheiben ohne Spielregeln (Kiosk) */
  glassFronts: PanePlane[] = [];
  /** Fenster, Türen, Rolltore, Fallrohre usw. auf den Gebäudeblöcken (nur Optik, siehe facades.ts) */
  private buildFacadeDetail() {
    const f = buildFacades(this.map, this.quality.textures, this.quality.decorDetail);
    this.facadeBoxes = f.boxes;
    this.facadePanes = f.panes;
    this.houses = f.plan.houses;
    this.group.add(f.group);
    this.disposables.push(...f.geometries);
    // Nacht: Lichtpfützen und Lichthöfe (1 Draw Call, siehe nightGlow.ts)
    // Tag-Maps: nur die Lichthöfe der Innenwand-Leuchten
    {
      const glow = buildGlow(planGlow(this.map, f.plan, !!this.theme.night || !!this.theme.storm || !!this.map.hub));
      if (glow) {
        this.glowCount = (glow.geometry.index?.count ?? 0) / 6;
        this.group.add(glow);
        this.powered.push(glow);
        const gm = glow.material as THREE.MeshBasicMaterial;
        this.disposables.push(glow.geometry, gm);
        if (gm.map) this.disposables.push(gm.map);
      }
    }
    // Flecken, Risse, Kanaldeckel, Plakate, Graffiti … (1 Draw Call)
    const d = buildDecals(this.map, f.spots, f.plan.boxes);
    this.decalCount = d.count;
    if (d.mesh) {
      this.group.add(d.mesh);
      this.disposables.push(d.mesh.geometry, d.mesh.material as THREE.Material);
    }
    this.buildRoomDetail(f.spots, f.plan.boxes, d.decals);
    // Bewegung: Dampf aus Kanaldeckeln/Dachlüftern, Vogelschwärme (siehe ambient.ts)
    const manholes = d.decals.filter((x) => x.cell === 'manhole').map((x) => x.c);
    this.ambient = planAmbient(this.map, manholes, f.plan.vents, this.quality.decorDetail);
    for (const m of [buildSteam(this.ambient, this.map.theme), buildBirds(this.ambient), buildSpray(this.map, this.quality.decorDetail)]) {
      if (!m) continue;
      this.group.add(m);
      const mat = m.material as THREE.ShaderMaterial;
      this.disposables.push(m.geometry, mat);
      if (mat.uniforms.uMap?.value) this.disposables.push(mat.uniforms.uMap.value as THREE.Texture);
    }
  }

  /** Bilder an den Wänden (Diagnose) */
  artCount = 0;
  /** Leisten und Bilder der Innenräume (nur Optik, siehe roomDetails.ts und wallArt.ts) */
  private buildRoomDetail(spots: Parameters<typeof planArt>[2], boxes: Parameters<typeof planArt>[4], decals: Parameters<typeof planArt>[5]) {
    const k = this.kit();
    drawTrims(k, this.linings);
    if (this.quality.decorDetail > 0.2) {
      const W = new Solids(this.map, this.map.brushes.filter((b) => !b.noCollide));
      const roof = (x: number, y: number, z: number) => {
        for (let v = y + 0.4; v < y + 14; v += 0.25) if (W.solid(x, v, z)) return true;
        return false;
      };
      const arts = planArt(this.map, this.linings, spots, { solid: (x, y, z) => W.solid(x, y, z), roof }, boxes, decals);
      this.artCount = arts.length;
      if (arts.length) {
        drawFrames(k, arts, this.map.theme === 'desert' || this.map.theme === 'outbreak');
        const map = artTexture(this.map.id, this.quality.textures === 'low');
        const mesh = new THREE.Mesh(artGeometry(arts), new THREE.MeshStandardMaterial({ name: 'wallart', map, roughness: 0.62, metalness: 0 }));
        mesh.name = 'brushes:art';
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        this.disposables.push(mesh.geometry, mesh.material as THREE.Material, map);
      }
    }
    const built = k.build();
    if (!built) return;
    this.group.add(built.group);
    this.disposables.push(...built.geometries);
  }

  /** Dampfquellen und Vogelschwärme (Diagnose) */
  ambient: AmbientPlan = { steam: [], flocks: [] };

  /** Kontaktschatten und Deckeneinbauten (Diagnose) */
  dressingStats: DressingStats = { aoQuads: 0, ceilings: 0, panels: 0 };
  /** Kontaktschatten am Wandfuß, Deckenträger/Lüftung/Lichtpaneele in Innenräumen (nur Optik, siehe dressing.ts) */
  private buildDressingDetail() {
    const d = buildDressing(this.map, this.quality.textures, this.quality.decorDetail);
    this.dressingStats = d.stats;
    this.group.add(d.group);
    this.disposables.push(...d.disposables);
  }

  /** Bewuchs, Pfützen, Schneeverwehungen (Diagnose) */
  groundStats: GroundStats = { grass: 0, puddles: 0, drifts: 0, litter: 0 };
  /** Bodendetails (nur Optik, siehe ground.ts) */
  private buildGroundDetail() {
    const g = buildGround(this.map, this.quality.decorDetail);
    this.groundStats = g.stats;
    this.group.add(g.group);
    this.disposables.push(...g.disposables);
    for (const a of g.animate) this.animated.push(a);
  }

  /** Anzahl Meshes vor/nach dem Zusammenfassen (Diagnose, Perf-Overlay/Tests) */
  batchStats = { before: 0, after: 0 };

  /** Fasst Deko-Teile zusammen (batch.ts); einmal beim Aufbau und noch einmal über die nachträglich geladenen Props (`roots`) */
  private batchStatic(roots: THREE.Object3D[] = [...this.group.children]) {
    const r = batchMeshes(this.group, roots, new Set([...this.doors.values()].map((d) => d.mesh)), (rough, metal) =>
      this.shared(`plain:${rough}:${metal}`, () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal })),
    );
    this.disposables.push(...r.geometries);
    this.batchStats.before += r.before;
    this.batchStats.after += r.after;
  }

  private barrels(b: Brush): THREE.Object3D {
    const g = new THREE.Group();
    const w = b.max.x - b.min.x,
      d = b.max.z - b.min.z,
      h = b.max.y - b.min.y;
    const n = Math.max(1, Math.round(Math.max(w, d) / 0.62));
    const alongX = w >= d;
    const r = Math.min(alongX ? w / n : w, alongX ? d : d / n) / 2;
    const geo = new THREE.CylinderGeometry(r * 0.98, r * 0.98, h, 18);
    const mat = new THREE.MeshStandardMaterial({ color: b.tint ?? 0x2f5d8a, roughness: 0.55, metalness: 0.6, map: surfaceMaterial('metal', this.quality.textures).map });
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, mat);
      const t = (i + 0.5) / n;
      m.position.set(alongX ? b.min.x + w * t : (b.min.x + b.max.x) / 2, b.min.y + h / 2, alongX ? (b.min.z + b.max.z) / 2 : b.min.z + d * t);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }

  private buildDoors() {
    for (const d of this.map.dynamics) {
      const w = d.max.x - d.min.x,
        h = d.max.y - d.min.y,
        dd = d.max.z - d.min.z;
      if (d.mat === 'hazard' && Math.max(w, dd) > 4) {
        this.buildGate(d, w, h, dd);
        continue;
      }
      const buf = new GeoBuf(matScale(d.mat));
      addBox(buf, V(-w / 2, -h / 2, -dd / 2), V(w / 2, h / 2, dd / 2), new THREE.Color(0xffffff), false);
      const mesh = new THREE.Mesh(buf.build(), surfaceMaterial(d.mat, this.quality.textures));
      const closed = V((d.min.x + d.max.x) / 2, (d.min.y + d.max.y) / 2, (d.min.z + d.max.z) / 2);
      mesh.position.copy(closed);
      mesh.castShadow = mesh.receiveShadow = true;
      // Warnstreifen
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.25, dd + 0.02), surfaceMaterial('hazard', this.quality.textures));
      stripe.position.y = -h / 2 + 0.3;
      mesh.add(stripe);
      this.group.add(mesh);
      const open = d.startOpen ? 1 : 0;
      const v: DoorVisual = { id: d.id, mesh, closedPos: closed, openOffset: V(d.openOffset.x, d.openOffset.y, d.openOffset.z), open, target: open };
      mesh.position.addScaledVector(v.openOffset, open);
      this.doors.set(d.id, v);
    }
  }

  /**
   * Großes Hubtor: Stahlplatten mit Rippen und Rahmen, Warnstreifen nur unten und als Griffleiste, seitliche
   * Führungsschienen bis zur Endlage, oben ein Querträger mit Signalleuchten (rot = zu, grün = offen).
   * Die Torfläche füllt genau die Kollisionsbox.
   */
  private buildGate(d: MapDef['dynamics'][number], w: number, h: number, dd: number) {
    const alongX = w >= dd;
    // 4 mm Luft an den Enden: sonst lägen die Stirnseiten auf der Wand daneben (Flackern)
    const L = (alongX ? w : dd) - 0.008,
      T = alongX ? dd : w;
    const panel = new GeoBuf(matScale('plaster_white')),
      dark = new GeoBuf(matScale('plaster_white')),
      stripe = new GeoBuf(matScale('hazard')),
      fixed = new GeoBuf(matScale('plaster_white'));
    // lackierter Stahl: matte Fläche statt Metall – blankes Metall wäre im Schatten schwarz
    // lokale Achsen: u entlang des Tors, t quer dazu
    const box = (buf: GeoBuf, u0: number, u1: number, y0: number, y1: number, t0: number, t1: number, c: THREE.Color) =>
      alongX ? addBox(buf, V(u0, y0, t0), V(u1, y1, t1), c, false) : addBox(buf, V(t0, y0, u0), V(t1, y1, u1), c, false);
    const paint = new THREE.Color(this.map.look === 'station' ? 0xd9622a : this.map.theme === 'industrial' ? 0x86a0b0 : 0x7d8878);
    const edge = new THREE.Color(0x3c434b),
      white = new THREE.Color(0xffffff);
    const hy = h / 2,
      hl = L / 2,
      ht = T / 2;
    const n = Math.max(2, Math.round(L / 2.6));
    const g = 0.045;
    // Plattenfelder zwischen Pfosten und Riegeln (zurückgesetzt), in drei Reihen
    const rows = [-hy + 0.55, -hy + 0.55 + (h - 0.8) / 3, -hy + 0.55 + ((h - 0.8) * 2) / 3, hy - 0.25];
    for (let i = 0; i < n; i++)
      for (let r = 0; r < 3; r++) {
        const v = 0.9 + ((hash32(i, r, Math.round(d.min.x + d.min.z)) % 100) / 100) * 0.16;
        box(panel, -hl + (L * i) / n, -hl + (L * (i + 1)) / n, rows[r], rows[r + 1], -ht + 0.09, ht - 0.09, paint.clone().multiplyScalar(v));
      }
    for (let i = 0; i <= n; i++) {
      const u = Math.min(hl - 0.09, Math.max(-hl + 0.09, -hl + (L * i) / n));
      box(dark, u - 0.09, u + 0.09, -hy + 0.45, hy, -ht, ht, edge);
    }
    for (const y of [rows[1], rows[2], hy - 0.12]) box(dark, -hl, hl, y - 0.07, y + 0.07, -ht + 0.02, ht - 0.02, edge);
    // Sicken in den Feldern
    for (let y = -hy + 0.85; y < hy - 0.35; y += 0.42) box(panel, -hl, hl, y, y + 0.1, -ht + 0.09 - g, ht - 0.09 + g, paint);
    // Warnstreifen unten und Griffleiste
    box(stripe, -hl, hl, -hy, -hy + 0.45, -ht, ht, white);
    box(stripe, -hl, hl, rows[1] - 0.05, rows[1] + 0.05, -ht - 0.004, ht + 0.004, white);
    const closed = V((d.min.x + d.max.x) / 2, (d.min.y + d.max.y) / 2, (d.min.z + d.max.z) / 2);
    const mesh = new THREE.Mesh(panel.build(), surfaceMaterial('plaster_white', this.quality.textures));
    for (const [buf, id] of [[dark, 'plaster_white'], [stripe, 'hazard']] as const) {
      const m = new THREE.Mesh(buf.build(), surfaceMaterial(id, this.quality.textures));
      m.castShadow = m.receiveShadow = true;
      mesh.add(m);
    }
    mesh.castShadow = mesh.receiveShadow = true;
    // Führungsschienen und Querträger (fest, 14 cm breit an der Wand)
    const top = hy + Math.abs(d.openOffset.y) + 0.35;
    for (const s of [-1, 1]) box(fixed, s < 0 ? -hl - 0.02 : hl - 0.14, s < 0 ? -hl + 0.14 : hl + 0.02, hy, top, -ht - 0.12, ht + 0.12, edge);
    box(fixed, -hl, hl, top - 0.4, top, -ht - 0.1, ht + 0.1, edge);
    // breite Tore: Fachwerkträger mit Winden statt eines dünnen Rahmens vor dem Himmel
    const portal = L > 6;
    if (portal) {
      const low = top - 1.25,
        amber = new THREE.Color(0xc58f2c);
      for (const t of [-ht - 0.1, ht - 0.04]) box(fixed, -hl, hl, low, low + 0.16, t, t + 0.14, amber);
      const bays = Math.max(3, Math.round(L / 1.6));
      for (let i = 0; i <= bays; i++) {
        const u = -hl + 0.06 + ((L - 0.12) * i) / bays;
        box(fixed, u - 0.05, u + 0.05, low, top - 0.4, -ht - 0.06, ht + 0.06, amber);
        // Streben als kurze Stufen, abwechselnd steigend und fallend
        if (i < bays)
          for (let q = 0; q < 6; q++) {
            const f = (q + 0.5) / 6,
              x = u + f * ((L - 0.12) / bays),
              y = low + 0.16 + (i % 2 ? 1 - f : f) * (top - 0.4 - low - 0.16);
            box(fixed, x - (L / bays) * 0.1, x + (L / bays) * 0.1, y - 0.08, y + 0.08, -0.05, 0.05, amber);
          }
      }
      for (const u of [-hl * 0.55, hl * 0.55]) box(fixed, u - 0.5, u + 0.5, top, top + 0.55, -ht - 0.18, ht + 0.18, edge);
    }
    const frame = new THREE.Mesh(fixed.build(), surfaceMaterial('plaster_white', this.quality.textures));
    frame.position.copy(closed);
    frame.castShadow = frame.receiveShadow = true;
    // Signalleuchten beidseitig auf Augenhöhe neben dem Tor
    const lamp = this.glow(0xff2a1a, 6).clone(); // eigene Kopie: Farbe und Helligkeit wechseln mit dem Tor
    this.disposables.push(lamp);
    for (const u of [-hl + 0.07, hl - 0.07])
      for (const t of [-ht - 0.03, ht + 0.03]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(alongX ? 0.12 : 0.06, 0.34, alongX ? 0.06 : 0.12), lamp);
        b.position.set(alongX ? u : t, hy + 0.35, alongX ? t : u);
        b.userData.dynamic = b.userData.noShadow = true;
        frame.add(b);
      }
    if (portal)
      for (const u of [-hl * 0.55, 0, hl * 0.55]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(alongX ? 0.5 : 0.3, 0.12, alongX ? 0.3 : 0.5), lamp);
        b.position.set(alongX ? u : 0, top - 1.31, alongX ? 0 : u);
        b.userData.dynamic = b.userData.noShadow = true;
        frame.add(b);
      }
    this.group.add(mesh, frame);
    const open = d.startOpen ? 1 : 0;
    const v: DoorVisual = { id: d.id, mesh, closedPos: closed, openOffset: V(d.openOffset.x, d.openOffset.y, d.openOffset.z), open, target: open };
    mesh.position.copy(closed).addScaledVector(v.openOffset, open);
    this.doors.set(d.id, v);
    const red = new THREE.Color(0xff2a1a),
      green = new THREE.Color(0x35ff6a);
    this.animated.push((t) => {
      const moving = v.open !== v.target;
      lamp.emissive.copy(moving ? red : v.open > 0.5 ? green : red);
      lamp.emissiveIntensity = moving ? 1.5 + 6 * softPulse(t * 7) : 5;
    });
  }

  setDoorOpen(id: string, open: boolean) {
    const d = this.doors.get(id);
    if (d) d.target = open ? 1 : 0;
  }

  private culled: InstanceCull[] = [];
  private frustum = new THREE.Frustum();
  private viewProj = new THREE.Matrix4();

  /** Wer gerade durch die Wiese läuft (Füße), eigener Spieler zuerst */
  feet: readonly { x: number; y: number; z: number }[] = [];

  update(t: number, dt: number, cam: THREE.PerspectiveCamera) {
    const camPos = cam.position;
    if (this.curfew) {
      for (const o of this.powered) o.visible = this.curfew.blackout.level < 0.5;
      // Im Tunnel ragten sonst Häuser der Kulisse in den Zug
      if (this.curfew.under !== !!this.buried) {
        if (this.buried) for (const o of this.buried) o.visible = true;
        this.buried = this.curfew.under ? this.group.children.filter((o) => o.visible && o !== this.curfew!.group) : null;
        if (this.buried) for (const o of this.buried) o.visible = false;
      }
    }
    if (this.culled.length) {
      cam.updateMatrixWorld();
      this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      for (const c of this.culled) c.update(this.frustum);
    }
    for (const d of this.doors.values()) {
      if (d.open !== d.target) {
        d.open += Math.sign(d.target - d.open) * Math.min(Math.abs(d.target - d.open), dt / 1.2);
        d.mesh.position.copy(d.closedPos).addScaledVector(d.openOffset, d.open);
      }
    }
    AMBIENT_TIME.value = t;
    this.shadowFocus(cam);
    for (const a of this.animated) a(t, dt);
    this.hub?.focus(camPos);
    this.treeFocus?.(camPos);
    this.meadow?.update(camPos, this.feet);
    this.train?.update(t);
    this.rain?.update(t, camPos);
    this.storm?.update(t, dt, camPos, this.events?.squall ?? 0);
    this.motes?.update(t, camPos);
  }

  // ------------------------------------------------------------------ Deko

  /** Gleiche Materialien gibt es je Map nur einmal, damit `batchStatic` die Teile zusammenfassen kann (nicht nachträglich ändern!) */
  private readonly matCache = new Map<string, THREE.Material>();
  private shared<T extends THREE.Material>(key: string, make: () => T): T {
    let m = this.matCache.get(key) as T | undefined;
    if (!m) {
      this.matCache.set(key, (m = make()));
      this.disposables.push(m);
    }
    return m;
  }
  private std(color: number, rough = 0.7, metal = 0, extra?: 'flat' | 'double'): THREE.MeshStandardMaterial {
    return this.shared(`std:${color}:${rough}:${metal}:${extra ?? ''}`, () => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, flatShading: extra === 'flat', side: extra === 'double' ? THREE.DoubleSide : THREE.FrontSide });
      // einfarbig: beim Zusammenfassen wandert die Farbe in die Eckpunkte, ein Material reicht dann für alle Farben
      if (!extra) m.userData.plain = `${rough}:${metal}`;
      return m;
    });
  }
  private glow(color: number, intensity = 3): THREE.MeshStandardMaterial {
    return this.shared(`glow:${color}:${intensity}`, () => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: intensity, roughness: 0.4 }));
  }

  /** Umrandung und schwebende Schilder der Bombenplätze */
  private buildSiteHolos() {
    for (const site of this.map.bombsites) {
      const mk = this.map.decor.find((d) => d.kind === 'site_marker' && d.text === site.name);
      const cx = mk ? mk.pos.x : (site.zone.min.x + site.zone.max.x) / 2;
      const cz = mk ? mk.pos.z : (site.zone.min.z + site.zone.max.z) / 2;
      const gy = mk ? mk.pos.y - 0.02 : site.zone.min.y + 1;
      const h = buildSiteHolo(site, gy, { x: cx, z: cz });
      this.group.add(h.group);
      this.animated.push(h.animate);
    }
  }

  private buildDecor() {
    for (const d of this.map.decor) {
      if (d.kind === 'ac_unit') {
        this.propBrushes.ac.push(d);
        continue;
      }
      if (d.kind === 'dumpster') {
        this.propBrushes.dumpsters.push(d);
        continue;
      }
      if (isCoverProp(d.kind) || HANGING_PLACES.has(d.kind)) {
        this.propBrushes.vehicles.push(d);
        continue;
      }
      if (d.kind in STREET_PROPS) {
        this.propBrushes.street.push(d);
        continue;
      }
      if (isInterior(d.kind)) {
        this.propBrushes.interior.push(d);
        continue;
      }
      if (d.kind === 'lamp') {
        this.propBrushes.lamps.push(d);
        continue;
      }
      if (isTree(d.kind)) continue; // plantTrees
      const o = this.decorObject(d);
      if (!o) continue;
      this.placeDecor(o, d);
    }
    const zone = buildZoneDecor(this.map, (id) => surfaceMaterial(id, this.quality.textures), this.quality.decorDetail);
    if (zone) {
      this.group.add(zone.group);
      this.disposables.push(zone);
    }
  }

  private placeDecor(o: THREE.Object3D, d: Decor) {
    o.position.set(d.pos.x, d.pos.y, d.pos.z);
    o.rotation.y = d.yaw ?? 0;
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = !c.userData.noShadow;
        c.receiveShadow = true;
      }
    });
    this.group.add(o);
  }

  private decorObject(d: Decor): THREE.Object3D | null {
    const g = new THREE.Group();
    const size = d.size ?? { x: 1, y: 1, z: 1 };
    switch (d.kind) {
      case 'lamp': {
        // Pfosten exakt wie Kollisionsbox (0.24 × 4.2)
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4.2, 0.24), this.std(0x30343a, 0.5, 0.7));
        pole.position.y = 2.1;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 1.4), this.std(0x30343a, 0.5, 0.7));
        arm.position.set(0, 4.15, -0.6);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.7), this.glow(d.color ?? 0xffe2b0, 4));
        head.position.set(0, 4.05, -1.2);
        head.userData.noShadow = true;
        g.add(pole, arm, head);
        break;
      }
      case 'crane': {
        // Turmdrehkran als Fachwerk: Ballastblock (buildGeometry, 2,4 × 2,4 × 2,4 m), darauf der offene Mast aus Eckstielen,
        // Riegeln und Diagonalen mit Leiter; Ausleger als Dreigurt. Der Mast steht wie seine Kollision achsparallel.
        const h = size.y;
        const col = d.color ?? 0xd9a21c;
        const yellow: THREE.BufferGeometry[] = [];
        const dark: THREE.BufferGeometry[] = [];
        const beam = (list: THREE.BufferGeometry[], a: THREE.Vector3, b: THREE.Vector3, t: number) => {
          const len = a.distanceTo(b);
          const geo = new THREE.BoxGeometry(t, t, len);
          const m = new THREE.Matrix4().lookAt(b, a, Math.abs(b.y - a.y) > len * 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0));
          m.setPosition(a.clone().add(b).multiplyScalar(0.5));
          list.push(geo.applyMatrix4(m));
        };
        const hw = 1.2 - CRANE.post / 2;
        const corners = [
          [-hw, -hw],
          [hw, -hw],
          [hw, hw],
          [-hw, hw],
        ];
        for (const [x, z] of corners) beam(yellow, V(x, CRANE.base, z), V(x, h, z), CRANE.post);
        const seg = 2.4;
        for (let y = CRANE.base; y + 0.01 < h; y += seg) {
          const y1 = Math.min(h, y + seg);
          for (let k = 0; k < 4; k++) {
            const [x0, z0] = corners[k],
              [x1, z1] = corners[(k + 1) % 4];
            beam(yellow, V(x0, y1, z0), V(x1, y1, z1), 0.1);
            const up = (Math.floor(y / seg) + k) % 2 === 0;
            beam(yellow, V(x0, up ? y : y1, z0), V(x1, up ? y1 : y, z1), 0.08);
          }
          // Podest mit Leiterdurchstieg in jedem zweiten Schuss
          if (Math.round((y - CRANE.base) / seg) % 2) dark.push(new THREE.BoxGeometry(1.3, 0.05, 2.0).translate(-0.35, y, 0));
        }
        // Steigleiter im Mast
        for (const z of [-0.24, 0.24]) beam(dark, V(0.72, CRANE.base, z), V(0.72, h, z), 0.05);
        for (let y = CRANE.base + 0.3; y < h; y += 0.3) dark.push(new THREE.BoxGeometry(0.03, 0.03, 0.46).translate(0.72, y, 0));
        const back = new THREE.Matrix4().makeRotationY(-(d.yaw ?? 0));
        for (const q of [...yellow, ...dark]) q.applyMatrix4(back);
        // Ausleger (−z) und Gegenausleger (+z): zwei Untergurte, ein Obergurt, Diagonalen
        const truss = (z0: number, z1: number, y0: number) => {
          const top = y0 + 1.5;
          for (const x of [-0.65, 0.65]) beam(yellow, V(x, y0, z0), V(x, y0, z1), 0.12);
          beam(yellow, V(0, top, z0), V(0, top, z1 * 0.97), 0.12);
          const n = Math.max(2, Math.round(Math.abs(z1 - z0) / 1.6));
          for (let i = 0; i <= n; i++) {
            const z = z0 + ((z1 - z0) * i) / n;
            beam(yellow, V(-0.65, y0, z), V(0.65, y0, z), 0.07);
            if (i < n) {
              const zn = z0 + ((z1 - z0) * (i + 1)) / n;
              for (const x of [-0.65, 0.65]) beam(yellow, V(x, y0, i % 2 ? z : zn), V(0, top, i % 2 ? zn : z), 0.07);
            }
          }
        };
        truss(-1.2, -27, h + 0.2);
        truss(1.2, 10, h + 0.2);
        // Turmspitze mit Abspannseilen
        const apex = V(0, h + 6.5, 0);
        for (const [x, z] of corners) beam(yellow, V(x * 0.6, h + 0.2, z * 0.6), apex, 0.12);
        beam(dark, apex, V(0, h + 1.7, -26.5), 0.04);
        beam(dark, apex, V(0, h + 1.7, 9.5), 0.04);
        // Betongewichte am Gegenausleger, Kabine, Laufkatze mit Seil und Haken
        for (let i = 0; i < 3; i++) dark.push(new THREE.BoxGeometry(2.2, 1.6, 0.9).translate(0, h - 0.7, 6.5 + i * 1.0));
        const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 2.4), this.std(0x2b2f36, 0.4, 0.6));
        cab.position.set(1.6, h - 1.1, -1.6);
        const glass = new THREE.Mesh(new THREE.BoxGeometry(2.24, 1.0, 0.04), this.std(0x9fc3d6, 0.08, 0.6));
        glass.position.set(1.6, h - 0.6, -2.82);
        const cableLen = h * 0.55;
        beam(dark, V(0, h + 0.1, -20), V(0, h + 0.1 - cableLen, -20), 0.04);
        yellow.push(new THREE.BoxGeometry(0.7, 0.9, 0.5).translate(0, h + 0.1 - cableLen - 0.45, -20));
        dark.push(new THREE.BoxGeometry(1.4, 0.35, 1.4).translate(0, h + 0.05, -20));
        const ym = new THREE.Mesh(mergeGeometries(yellow.map((q) => (q.index ? q.toNonIndexed() : q)))!, this.std(col, 0.5, 0.55));
        const dm = new THREE.Mesh(mergeGeometries(dark.map((q) => (q.index ? q.toNonIndexed() : q)))!, this.std(0x3a3f46, 0.7, 0.4));
        for (const m of [ym, dm]) this.disposables.push(m.geometry);
        const warn = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), this.glow(0xff2a1a, 6));
        warn.position.set(0, h + 1.8, -27);
        warn.userData.noShadow = true;
        const warn2 = warn.clone();
        warn2.position.set(0, h + 6.8, 0);
        g.add(ym, dm, cab, glass, warn, warn2);
        warn.userData.dynamic = warn2.userData.dynamic = true;
        this.animated.push((t) => {
          warn.scale.setScalar(softPulse(t * 3));
          warn2.scale.copy(warn.scale);
        });
        break;
      }
      case 'vehicle': {
        // Rettungshubschrauber (Modell, siehe vehicles.ts); Kollision = HELI_PARTS
        const h = buildHeli((c, r, m) => this.std(c, r, m), () => this.disposed);
        g.add(h.group);
        if (d.text !== 'parked') this.animated.push(h.animate); // abgestellt: Rotor steht
        break;
      }
      case 'snowbank': {
        const m = new THREE.Mesh(snowPile(size, hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 31), new THREE.Vector3(d.pos.x, 0, d.pos.z)), surfaceMaterial('snow', this.quality.textures));
        g.add(m);
        break;
      }
      case 'target_stand': {
        const pole = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.9, 0.2), this.std(0x30343a, 0.6, 0.6));
        pole.position.y = 0.45;
        g.add(pole);
        if (d.text) {
          const label = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshBasicMaterial({ map: textTexture(d.text, { bg: '#111', color: '#ffd166', w: 256, h: 64 }) }));
          label.position.set(0, 0.6, 0.11);
          label.userData.noShadow = true;
          g.add(label);
        }
        break;
      }
      case 'neon_sign': {
        const col = d.color ?? 0xff3ea8;
        const w = size.x || 3,
          h = size.y || 1;
        const tex = textTexture(d.text ?? 'OPEN', { color: '#' + col.toString(16).padStart(6, '0'), glow: true, w: 512, h: Math.round((512 * h) / w), bg: 'rgba(8,8,14,0.92)' });
        const signMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 2.2, roughness: 0.4 });
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h), signMat);
        sign.userData.noShadow = true;
        g.add(sign);
        break;
      }
      case 'banner': {
        // Stoffbanner: Webstoff mit Bordüre und Emblem, leicht im Wind gewellt, an einer Stange,
        // die mit Seilen an den nächsten Hauswänden links und rechts hängt (sonst schwebt es)
        const tex = d.text
          ? textTexture(d.text, { bg: '#' + (d.color ?? 0x20262e).toString(16).padStart(6, '0'), color: '#f2f2f2', w: 256, h: Math.max(64, Math.round((256 * size.y) / Math.max(0.1, size.x))) })
          : bannerTexture(d.color ?? 0x8a3a1c, size.x / Math.max(0.1, size.y));
        const geo = new THREE.PlaneGeometry(size.x, size.y, 12, 8);
        const pa = geo.attributes.position as THREE.BufferAttribute;
        for (let k = 0; k < pa.count; k++) {
          const x = pa.getX(k),
            y = pa.getY(k);
          const hang = (size.y / 2 - y) / size.y; // 0 oben … 1 unten
          pa.setZ(k, Math.sin((x / size.x) * Math.PI * 2.2 + 0.6) * 0.09 * (0.3 + hang) + hang * hang * 0.12);
        }
        geo.computeVertexNormals();
        const clothMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, side: THREE.DoubleSide });
        // Wind: Wellen laufen über den Stoff, unten stärker als an der Stange (Normalen grob mitgeführt)
        const ph = (hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 5) % 628) / 100;
        clothMat.onBeforeCompile = (sh) => {
          sh.uniforms.uWindT = AMBIENT_TIME;
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nuniform float uWindT;')
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
              float hangW = clamp((${(size.y / 2).toFixed(3)} - position.y) / ${Math.max(0.1, size.y).toFixed(3)}, 0.0, 1.0);
              float gust = 0.6 + 0.4 * sin(uWindT * 0.37 + ${ph.toFixed(2)});
              float wv = sin(position.x * 2.6 - uWindT * 3.1 + ${ph.toFixed(2)}) + 0.45 * sin(position.x * 5.3 - uWindT * 4.7 + position.y * 2.0);
              transformed.z += wv * 0.075 * gust * (0.25 + hangW);`,
            )
            .replace(
              '#include <beginnormal_vertex>',
              `#include <beginnormal_vertex>
              objectNormal.x -= cos(position.x * 2.6 - uWindT * 3.1 + ${ph.toFixed(2)}) * 0.2;`,
            );
          // beidseitig bedruckt: von hinten stünde die Schrift sonst spiegelverkehrt
          if (d.text) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'diffuseColor *= texture2D(map, gl_FrontFacing ? vMapUv : vec2(1.0 - vMapUv.x, vMapUv.y));');
        };
        clothMat.customProgramCacheKey = () => `bannerWind${ph.toFixed(2)}:${size.y}:${d.text ? 1 : 0}`;
        const cloth = new THREE.Mesh(geo, clothMat);
        cloth.userData.dynamic = true;
        g.add(cloth);
        const top = size.y / 2 + 0.05;
        const metal = this.std(0x3a3d42, 0.45, 0.8);
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, size.x + 0.3, 8).rotateZ(Math.PI / 2), metal);
        rod.position.y = top;
        g.add(rod);
        for (const sx of [-1, 1]) {
          const cap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), metal);
          cap.position.set((sx * (size.x + 0.3)) / 2, top, 0);
          g.add(cap);
        }
        // Wände entlang der Bannerachse suchen (Weltkoordinaten), Seile dorthin spannen
        const yaw = d.yaw ?? 0;
        const ax = Math.cos(yaw),
          az = -Math.sin(yaw);
        const wy = d.pos.y + top + 0.6;
        const solid = (x: number, z: number) => this.map.brushes.some((b) => b.mat !== 'clip' && x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z && wy >= b.min.y && wy <= b.max.y);
        const rope = this.std(0x2a2a2a, 0.9);
        for (const sx of [-1, 1]) {
          let t = size.x / 2 + 0.5;
          while (t < 22 && !solid(d.pos.x + ax * t * sx, d.pos.z + az * t * sx)) t += 0.25;
          if (t >= 22) t = size.x / 2 + 2.5; // keine Wand: kurzes Seil nach oben zu einem Mast-Ende
          const a = V((sx * (size.x + 0.3)) / 2, top, 0),
            b = V(sx * (t - 0.05), top + 0.6, 0);
          const len = a.distanceTo(b);
          const c = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 4), rope);
          c.position.copy(a).add(b).multiplyScalar(0.5);
          c.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
          c.userData.noShadow = true;
          const hook = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.12), metal);
          hook.position.copy(b);
          g.add(c, hook);
        }
        break;
      }
      case 'awning': {
        const m = new THREE.Mesh(new THREE.BoxGeometry(size.x, 0.06, size.z), this.std(d.color ?? 0xa8422e, 0.9));
        m.rotation.x = 0.25;
        m.position.z = size.z / 2;
        g.add(m);
        break;
      }
      case 'ac_unit': {
        const box = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 0.6), this.std(0xcfd2d4, 0.6, 0.3));
        box.position.z = 0.3;
        const fan = new THREE.Mesh(new THREE.CircleGeometry(0.26, 16), this.std(0x222222, 0.7));
        fan.position.set(0.15, 0, 0.61);
        g.add(box, fan);
        break;
      }
      case 'antenna': {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 4, 6), this.std(0x777777, 0.5, 0.8));
        pole.position.y = 2;
        const dish = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 6, 0, Math.PI * 2, 0, Math.PI / 3), this.std(0xdddddd, 0.5, 0.3));
        dish.position.y = 1.2;
        dish.rotation.x = -1;
        const blink = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 4), this.glow(0xff3020, 5));
        blink.position.y = 4.05;
        blink.userData.noShadow = true;
        g.add(pole, dish, blink);
        blink.userData.dynamic = true;
        this.animated.push((t) => blink.scale.setScalar(softPulse(t * 2 + d.pos.x)));
        break;
      }
      case 'radar':
        g.add(this.searchRadar(size.x));
        break;
      case 'pipe':
      case 'cable': {
        if (!d.to) return null;
        const a = V(d.pos.x, d.pos.y, d.pos.z),
          b = V(d.to.x, d.to.y, d.to.z);
        const len = a.distanceTo(b);
        if (d.kind === 'pipe') {
          const m = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, len, 12), this.std(d.color ?? 0x6f7880, 0.45, 0.8));
          const mid = a.clone().add(b).multiplyScalar(0.5).sub(a);
          m.position.copy(mid);
          m.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
          g.add(m);
        } else {
          const pts: THREE.Vector3[] = [];
          for (let i = 0; i <= 12; i++) {
            const t = i / 12;
            const p = a.clone().lerp(b, t).sub(a);
            p.y -= Math.sin(t * Math.PI) * Math.min(1.5, len * 0.06);
            pts.push(p);
          }
          const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.025, 4), this.std(0x111111, 0.8));
          tube.userData.noShadow = true;
          g.add(tube);
        }
        return g;
      }
      case 'light_strip': {
        const m = new THREE.Mesh(new THREE.BoxGeometry(size.x || 2, size.y || 0.08, size.z || 0.08), this.glow(d.color ?? 0x31e6ff, 3.5));
        m.userData.noShadow = true;
        g.add(m);
        break;
      }
      case 'lantern': {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), this.glow(d.color ?? 0xff4a3a, 2.5));
        m.scale.y = 1.3;
        m.userData.noShadow = true;
        g.add(m);
        m.userData.dynamic = true;
        this.animated.push((t) => (m.rotation.z = Math.sin(t * 1.3 + d.pos.z) * 0.08));
        break;
      }
      case 'site_marker': {
        // Holo-Emblem am Boden (Rahmen + Buchstabe, leuchtend)
        const s = Math.max(1.5, size.x || 3);
        g.add(holoFloorEmblem(d.text ?? '?', s * 1.15));
        break;
      }
      case 'rug': {
        // Teppich: liegt 1,2 cm auf bzw. hängt an der Wand (size.y > 0,5), ohne Kollision
        const tex = rugTexture(d.color ?? 0x7a2a22, hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10)));
        const rug = this.shared(`rug:${tex.uuid}`, () => new THREE.MeshStandardMaterial({ map: tex, roughness: 1 }));
        const m = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), rug);
        // liegend etwas anheben: sonst auf gleicher Höhe wie der Belag darunter (Flackern)
        m.position.y = size.y / 2 + (size.y < 0.5 ? 0.008 : 0);
        m.receiveShadow = true;
        g.add(m);
        break;
      }
      case 'dome':
      case 'floodlight':
      case 'turbine':
      case 'flag':
        return stationObject(d, { std: (c, r, m, x) => this.std(c, r, m, x), glow: (c, i) => this.glow(c, i), animate: (f) => this.animated.push(f) });
      // 'track', 'marking', 'fire': zusammengefasst in zoneDecor.ts
      // 'puddle': gezeichnet in ground.ts (unregelmäßige, spiegelnde Pfützen)
      case 'vent': {
        const m = new THREE.Mesh(new THREE.BoxGeometry(size.x || 1, size.y || 0.6, size.z || 1), this.std(0x8a9096, 0.5, 0.7));
        g.add(m);
        break;
      }
      default:
        return null;
    }
    return g;
  }

  /** Drehendes Suchradar: Sockel mit Drehkranz, Motorgehäuse, gewölbter Reflektor mit Rippen, Speisearm. `w` = Breite des Reflektors */
  private searchRadar(w: number): THREE.Object3D {
    const g = new THREE.Group(),
      head = new THREE.Group();
    const pale = this.std(0xd9dee2, 0.5, 0.25),
      steel = this.std(0x6d757c, 0.45, 0.7),
      dark = this.std(0x2b3036, 0.6, 0.5),
      warn = this.std(0xb0502a, 0.6, 0.3);
    const put = (to: THREE.Group, geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      to.add(o);
      return o;
    };
    put(g, new THREE.CylinderGeometry(0.95, 1.05, 0.18, 20), dark, 0, 0.09);
    put(g, new THREE.CylinderGeometry(0.42, 0.62, 1, 16), steel, 0, 0.68);
    put(g, new THREE.CylinderGeometry(0.6, 0.6, 0.12, 20), warn, 0, 1.22);
    // Drehkopf
    head.position.y = 1.28;
    put(head, new THREE.CylinderGeometry(0.5, 0.5, 0.14, 20), dark, 0, 0.07);
    put(head, new THREE.BoxGeometry(0.8, 0.6, 0.95), pale, 0, 0.44, -0.2);
    put(head, new THREE.BoxGeometry(0.5, 0.36, 0.3), dark, 0, 0.4, -0.8);
    const h = w * 0.42,
      cy = 0.75 + h / 2;
    const depth = (x: number, y: number) => 0.3 * (x / (w / 2)) ** 2 * (w / 4) + 0.22 * (y / (h / 2)) ** 2;
    const bent = (off: number, flip: boolean) => {
      const q = new THREE.PlaneGeometry(w, h, 20, 6),
        a = q.getAttribute('position');
      // Ecken abgerundet: außen wird die Fläche niedriger
      for (let i = 0; i < a.count; i++) {
        const x = a.getX(i),
          y = a.getY(i) * (1 - 0.38 * Math.abs(x / (w / 2)) ** 3);
        a.setXYZ(i, x, y, depth(x, y) + off);
      }
      if (flip) q.setIndex([...q.getIndex()!.array].reverse());
      q.computeVertexNormals();
      return q;
    };
    const tilt = new THREE.Group();
    tilt.position.y = cy;
    tilt.rotation.x = -0.12;
    put(tilt, bent(0, false), pale);
    put(tilt, bent(-0.05, true), steel);
    // Rippen und Längsträger auf der Rückseite
    const curve = (pts: [number, number][], r: number, off: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y]) => V(x, y, depth(x, y) + off))), 12, r, 5);
    const bars: THREE.BufferGeometry[] = [];
    for (let i = -4; i <= 4; i++) {
      const x = (i / 4.4) * (w / 2),
        e = (h / 2) * (1 - 0.38 * Math.abs(i / 4.4) ** 3);
      bars.push(curve([-1, -0.5, 0, 0.5, 1].map((f) => [x, f * e] as [number, number]), 0.028, -0.09));
    }
    for (const f of [-0.45, 0.45]) bars.push(curve([-1, -0.5, 0, 0.5, 1].map((u) => [(u * w) / 2.1, (f * h) / 2] as [number, number]), 0.045, -0.13));
    put(tilt, mergeGeometries(bars)!, dark);
    // Speisearm mit Horn vor dem Reflektor
    const reach = w * 0.36;
    const arm = put(tilt, new THREE.CylinderGeometry(0.035, 0.05, Math.hypot(reach, h / 2), 6), steel, 0, -h / 4, reach / 2);
    arm.quaternion.setFromUnitVectors(V(0, 1, 0), V(0, h / 2, reach).normalize());
    put(tilt, new THREE.BoxGeometry(0.34, 0.2, 0.3), dark, 0, 0, reach);
    head.add(tilt);
    // Tragarme vom Gehäuse zum Reflektor
    for (const x of [-0.42, 0.42]) {
      const o = put(head, new THREE.BoxGeometry(0.08, h * 0.95, 0.1), steel, x, cy - h * 0.12, -0.18);
      o.rotation.x = -0.12;
    }
    const lamp = put(head, new THREE.SphereGeometry(0.08, 8, 6), this.glow(0xff2a1a, 6), 0, cy + h / 2 + 0.12, 0);
    lamp.userData.noShadow = true;
    g.add(head);
    head.userData.dynamic = true;
    this.animated.push((_t, dt) => (head.rotation.y += dt * 0.5));
    return g;
  }

  /**
   * Einrichtung in Innenräumen (Regal, Spind, Werkbank), lokal: Breite x, Tiefe z, Vorderseite +z, Ursprung unten
   * mittig. Füllt die Kollisionsbox aus builder.furnishInteriors (Regale mit Rückwand und vollen Böden, damit die
   * Kollision nicht wie Luft aussieht).
   */
  private interiorObject(d: Decor): THREE.Object3D {
    const [w0, h0, d0] = INTERIOR_PROPS[d.kind as InteriorKind];
    const W = d.size?.x ?? w0,
      H = d.size?.y ?? h0,
      D = d.size?.z ?? d0;
    const g = new THREE.Group();
    const seed = hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 31);
    const box = (w: number, h: number, dd: number, x: number, y: number, z: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), mat);
      m.position.set(x, y + h / 2, z);
      g.add(m);
      return m;
    };
    const steel = this.std(0x5c6670, 0.45, 0.75);
    const dark = this.std(0x22262b, 0.6, 0.5);
    if (d.kind === 'shelf') {
      const card = [this.std(0x9b7a50, 0.85), this.std(0x8a6a44, 0.85), this.std(0xb39268, 0.85), this.std(0x4f6a7f, 0.6, 0.2)];
      box(W, H, 0.03, 0, 0, -D / 2 + 0.015, dark);
      for (const sx of [-1, 1]) box(0.05, H, D, sx * (W / 2 - 0.025), 0, 0, steel);
      const levels = Math.max(3, Math.round(H / 0.5));
      for (let i = 0; i <= levels; i++) {
        const y = (i / levels) * (H - 0.03);
        box(W - 0.1, 0.03, D - 0.04, 0, y, 0.01, steel);
        if (i === levels) break;
        // Kartons/Kisten auf dem Boden des Fachs
        const gap = H / levels - 0.06;
        let x = -W / 2 + 0.08;
        let k = 0;
        while (x < W / 2 - 0.2) {
          const r = hash32(seed, i, k++);
          const bw = 0.22 + (r % 30) / 100,
            bh = Math.min(gap, 0.18 + ((r >>> 5) % 25) / 100),
            bd = D - 0.08 - ((r >>> 10) % 10) / 100;
          if (x + bw > W / 2 - 0.08) break;
          if ((r >>> 15) % 5 !== 0) box(bw, bh, bd, x + bw / 2, y + 0.03, 0.0, card[(r >>> 18) % card.length]);
          x += bw + 0.03 + ((r >>> 20) % 6) / 100;
        }
      }
    } else if (d.kind === 'locker') {
      const tint = [0x50657a, 0x6d7a5a, 0x7a5a50, 0x5a5f66][seed % 4];
      box(W, H, D, 0, 0, 0, this.std(tint, 0.5, 0.6));
      const doors = Math.max(1, Math.round(W / 0.45));
      for (let i = 1; i < doors; i++) box(0.012, H - 0.1, 0.01, -W / 2 + (i * W) / doors, 0.05, D / 2 + 0.004, dark);
      for (let i = 0; i < doors; i++) {
        const cx = -W / 2 + ((i + 0.5) * W) / doors;
        box(0.02, 0.12, 0.02, cx + W / doors / 2 - 0.06, H * 0.52, D / 2 + 0.01, steel);
        for (let v = 0; v < 3; v++) box(W / doors - 0.14, 0.012, 0.008, cx, H - 0.18 - v * 0.04, D / 2 + 0.004, dark);
      }
    } else {
      const top = this.std(0x8a6a48, 0.7);
      box(W, H - 0.05, D - 0.06, 0, 0, -0.03, this.std(0x3e464f, 0.55, 0.6));
      box(W + 0.04, 0.05, D, 0, H - 0.05, 0, top);
      for (let i = 0; i < 3; i++) box(W * 0.4, 0.012, 0.008, -W * 0.25, 0.25 + i * 0.22, D / 2 - 0.056, dark);
      // Werkzeugkiste und Kabelrolle auf der Platte (über der Kollisionsbox → nur kleine Teile, höchstens 25 cm)
      box(0.42, 0.2, 0.22, W * 0.28, H, -D * 0.15, this.std(0xa8322a, 0.5, 0.3));
      const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 14), this.std(0xd9a21b, 0.6));
      reel.rotation.x = Math.PI / 2;
      reel.position.set(-W * 0.3, H + 0.12, -D * 0.1);
      g.add(reel);
    }
    return g;
  }

  // ------------------------------------------------------------------ Licht

  private buildLights() {
    const lights = [...this.map.lights].sort((a, b) => Number(!!b.important) - Number(!!a.important) || b.intensity - a.intensity);
    let n = 0;
    for (const l of lights) {
      // Glühender Punkt immer sichtbar (günstig), echte Lichtquelle nur bis zum Profil-Limit
      if (n < this.quality.maxLights) {
        const p = new THREE.PointLight(l.color, l.intensity * 2.2, l.distance, 1.6);
        p.position.set(l.pos.x, l.pos.y, l.pos.z);
        p.userData.full = p.intensity;
        this.group.add(p);
        this.pointLights.push(p);
        n++;
      }
    }
    // Lampen-Deko erhält in jedem Fall ein schwaches Lichtfeld über die Emissive-Köpfe (Bloom)
  }

  private buildWeather() {
    const T = this.theme;
    const drift = setupDrift(this.map, this.quality.textures === 'high');
    if (drift) this.disposables.push(drift);
    // nasse Oberflächen (geteilte Uniform der Foto-Materialien) nur bei Regen
    WET.value = T.rain ? 1 : 0;
    WET_H.value = null;
    if (T.rain) {
      this.rain = new Rain(this.map, this.quality.decorDetail);
      if (this.quality.reflections) {
        this.reflection = new PlanarReflection(dominantFloorY((this.rain.heightTex.image as { data: Float32Array }).data.filter((y) => !this.map.rig || y !== this.rain!.height.base)));
        this.disposables.push(this.reflection);
      }
      WET_H.value = this.rain.heightTex;
      WET_MIN.value.copy(this.rain.heightMin);
      WET_SIZE.value.copy(this.rain.heightSize);
      this.group.add(this.rain.group);
      this.disposables.push(this.rain);
    }
    if (T.storm) {
      this.storm = new Snowstorm(this.map, this.quality.decorDetail);
      this.group.add(this.storm.group);
      this.disposables.push(this.storm);
      return;
    }
    if (!T.snow && !T.dust) return;
    // klarer Wintertag: nur vereinzelt glitzernder Pulverschnee
    this.motes = new Motes(this.map, !!T.snow, Math.round((T.snow ? 700 : 900) * (0.4 + this.quality.decorDetail * 0.6)));
    this.group.add(this.motes.points);
    this.disposables.push(this.motes);
  }

  // ------------------------------------------------------------------ Hintergrund

  private buildBackdrop() {
    const T = this.theme;
    const b = this.map.bounds;
    const cx = (b.min.x + b.max.x) / 2,
      cz = (b.min.z + b.max.z) / 2;
    const half = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
    if (this.map.hub) return this.buildBay(this.map.hub.sea);
    if (this.map.rig) return; // offene See (rigScene.ts)
    // Boden außerhalb der Spielfläche; innen ausgespart, damit Fluss- und Hafenbecken offen bleiben
    const shape = new THREE.Shape([new THREE.Vector2(-450, -450), new THREE.Vector2(450, -450), new THREE.Vector2(450, 450), new THREE.Vector2(-450, 450)]);
    const q = half - 0.4;
    shape.holes.push(new THREE.Path([new THREE.Vector2(-q, -q), new THREE.Vector2(-q, q), new THREE.Vector2(q, q), new THREE.Vector2(q, -q)]));
    const og = new THREE.ShapeGeometry(shape);
    {
      const rep = 1 / matScale(T.outerMat);
      const uv = og.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rep, uv.getY(i) * rep);
      const c = new THREE.Color(0xffffff).multiplyScalar(0.82);
      og.setAttribute('color', new THREE.Float32BufferAttribute(new Array(uv.count).fill(0).flatMap(() => [c.r, c.g, c.b]), 3));
    }
    const outer = new THREE.Mesh(og, surfaceMaterial(T.outerMat, this.quality.textures));
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(cx, -0.25, cz);
    outer.receiveShadow = true;
    this.group.add(outer);
    const rnd = (i: number) => (hash32(i, this.map.id.length * 77) % 10000) / 10000;
    // Wahrzeichen weit hinter der Begrenzung (reine Kulisse); dort keine Kulissenhäuser
    const lm = T.storm ? null : buildLandmark(this.map.theme, cx, cz, T.fogDensity, T.sunDir, this.quality.decorDetail);
    if (lm) {
      this.landmarkSpot = lm;
      this.group.add(lm.group);
      this.disposables.push(lm);
      this.animated.push(lm.animate);
    }
    const ring = (count: number, rMin: number, rMax: number, mk: (i: number, x: number, z: number) => THREE.Object3D | null) => {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rnd(i) * 0.2;
        const r = rMin + rnd(i + 999) * (rMax - rMin);
        const px = cx + Math.cos(a) * r,
          pz = cz + Math.sin(a) * r;
        if (lm && Math.hypot(px - lm.x, pz - lm.z) < lm.r + 25) continue;
        const o = mk(i, px, pz);
        if (o) this.group.add(o);
      }
    };
    const silhouetteMat = this.std(T.night ? 0x0d0e16 : new THREE.Color(T.fog).multiplyScalar(0.72).getHex(), 1);
    switch (T.backdrop) {
      case 'city':
      case 'neon_city': {
        let winMat: THREE.Material | null = null;
        if (T.night) {
          // Fensterraster statt durchgehend leuchtender Fassade
          const wt = windowTexture();
          this.disposables.push(wt);
          winMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 1, emissive: 0xffffff, emissiveMap: wt, emissiveIntensity: 1.1 });
          this.disposables.push(winMat);
        }
        ring(64, half + 25, half + 70, (i, x, z) => {
          const w = 8 + rnd(i * 3) * 14,
            h = (T.backdrop === 'neon_city' ? 20 : 8) + rnd(i * 5) * (T.backdrop === 'neon_city' ? 60 : 18);
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * (0.7 + rnd(i) * 0.6)), silhouetteMat);
          m.position.set(x, h / 2 - 0.3, z);
          m.lookAt(cx, h / 2, cz);
          m.castShadow = false;
          if (winMat && rnd(i * 7) > 0.3) {
            const wg = new THREE.PlaneGeometry(w * 0.8, h * 0.8);
            scaleUv(wg, (w * 0.8) / 48, (h * 0.8) / 140);
            const uv = wg.getAttribute('uv') as THREE.BufferAttribute;
            for (let k = 0; k < uv.count; k++) uv.setX(k, uv.getX(k) + rnd(i * 13));
            const wins = new THREE.Mesh(wg, winMat);
            wins.position.z = (w * (0.7 + rnd(i) * 0.6)) / 2 + 0.05;
            m.add(wins);
          }
          return m;
        });
        break;
      }
      case 'harbor': {
        const water = harborWater();
        this.disposables.push(water.material);
        this.animated.push(water.animate);
        const sea = new THREE.Mesh(new THREE.PlaneGeometry(900, 400), water.material);
        sea.rotation.x = -Math.PI / 2;
        sea.position.set(cx + half + 210, -0.6, cz);
        this.group.add(sea);
        ring(40, half + 30, half + 80, (i, x, z) => {
          if (x > cx + half) return null; // Meerseite frei
          const h = 6 + rnd(i) * 14;
          const m = new THREE.Mesh(new THREE.BoxGeometry(14, h, 10 + rnd(i * 2) * 10), silhouetteMat);
          m.position.set(x, h / 2, z);
          return m;
        });
        // ferne Schiffe
        for (let i = 0; i < 3; i++) {
          const ship = new THREE.Mesh(new THREE.BoxGeometry(60, 8, 12), this.std(0x2a3036, 0.8));
          ship.position.set(cx + half + 120 + i * 60, 3, cz - 80 + i * 70);
          this.group.add(ship);
        }
        break;
      }
      case 'mountains': {
        // Bergkette als Höhenfeld-Ring; zum Wahrzeichen hin niedrig, damit der Blick darauf frei bleibt
        const mt = buildMountains({
          cx,
          cz,
          r0: half + MOUNTAIN_RING.inner,
          r1: half + 520,
          height: 300,
          fogDensity: T.fogDensity,
          seed: hash32(this.map.id.length, 4242),
          openAt: lm ? Math.atan2(lm.z - cz, lm.x - cx) : undefined,
          openWidth: 0.6,
          segments: this.quality.decorDetail >= 0.5 ? 320 : 160,
          rings: this.quality.decorDetail >= 0.5 ? 56 : 28,
        });
        this.group.add(mt.mesh);
        this.disposables.push(mt);
        // Die vorab berechneten Berge ersetzen sie, sobald die Datei da ist (noch hinter dem Ladebildschirm)
        void loadMountains(this.map.id, { cx, cz, fogDensity: T.fogDensity, skip: this.quality.decorDetail >= 0.5 ? 1 : 2 })
          .then((fine) => {
            if (!fine) return;
            if (this.disposed) return fine.dispose();
            this.group.remove(mt.mesh);
            this.group.add(fine.group);
            this.disposables.push(fine);
          })
          .catch(() => undefined);
        break;
      }
      case 'flat':
        break;
    }
  }

  /** Basis: offenes Meer statt Boden, gegenüber die Stadt */
  private buildBay(level: number) {
    const T = this.theme,
      L = lightSetup(this.map);
    const lin = (c: number, k = 1) => new THREE.Color(c).multiplyScalar(k);
    this.hazeU = hazeUniforms(lin(T.skyTop), lin(T.skyHorizon), T.fogDensity * 0.85);
    // Der Glanz auf dem Wasser zeigt zur Sonne im Himmelsbild, das Licht selbst kommt etwas steiler
    const [phi, th] = SKIES[skyKey(this.map)].sun;
    const sun = new THREE.Vector3(Math.cos(th) * Math.cos(phi), Math.sin(th), Math.cos(th) * Math.sin(phi));
    this.sea = new Sea(this.map, level, { sun, sunCol: lin(T.sunColor, L.sunIntensity), haze: this.hazeU });
    this.group.add(this.sea.mesh);
    this.disposables.push(this.sea);
    if (this.map.terrain) {
      const land = buildLand(this.map.terrain, level, this.map.decor.filter((d) => d.kind === 'jacaranda').map((d) => ({ x: d.pos.x, z: d.pos.z, r: (d.size?.y ?? 10) * 0.62 })));
      this.group.add(land);
      this.disposables.push(land.material as THREE.Material);
      const thick = this.quality.decorDetail >= 0.75 ? 1 : this.quality.decorDetail >= 0.4 ? 0.7 : 0.4;
      this.meadow = new Meadow(planGrass(this.map, this.map.terrain, land.geometry.getAttribute('lay').array, level, thick), this.quality.decorDetail);
      this.group.add(this.meadow.group);
      this.disposables.push(this.meadow);
    }
    const name = airshipLettering();
    this.disposables.push(name);
    const bay = this.bay = buildBay({ sea: level, sun: new THREE.Vector3(...L.sunDir), sunCol: lin(T.sunColor, L.sunIntensity), amb: lin(T.hemiSky, 0.42), haze: this.hazeU, detail: this.quality.decorDetail, screen: name });
    this.group.add(bay.group);
    this.disposables.push(bay);
    this.animated.push(bay.animate);
    if (this.quality.reflections) {
      this.reflection = new PlanarReflection(level);
      this.reflection.self = this.sea.mesh;
      this.disposables.push(this.reflection);
      this.sea.setReflection(this.reflection.rt.texture);
    }
  }

  dispose() {
    this.disposed = true;
    // geteilte Materialien wieder auf volle Stärke
    this.lampK = 1;
    if (this.lampMats) this.dimLamps();
    BIRD_LIGHT.value.set(1, 1, 1, 1);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      // Prop-Geometrien sind geteilt (props.ts) – nur die Instanzpuffer freigeben
      if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.InstancedMesh).dispose();
      // geteilte Modell-Geometrien (vehicles.ts) bleiben im Zwischenspeicher
      else if (m.isMesh && !m.userData.sharedGeo) m.geometry.dispose();
    });
    for (const d of this.disposables) d.dispose();
  }
}
