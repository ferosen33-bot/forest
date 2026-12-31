import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MaterialId } from '@strike/shared';
import { AMBIENT_TIME } from './ambient';
import { GARDEN_MATS, gardenMaterial, isGardenMat, type GardenMat } from './gardenMaterials';
import { hedgeMaterial } from './hedge';
import { slatMaterial } from './slatMaterial';
import { grainOf, surfaceDetail } from './surfaceDetail';
import type { LowMat } from './island/lowtideMats';
import { matScale, paintMaterial, surfaceMaterial } from './textures';
import { atlasCell, atlasTexture, ceilingTexture, clothTexture, fabricTexture, hallTexture, kachelTexture, meshTexture, zelligeTexture, type AtlasTheme } from './placeTextures';

/**
 * Sammelt die Teile der unverwechselbaren Orte (places.ts) map-weit je Material und fasst sie zu je einem Mesh zusammen:
 * Egal wie viele Läden, Stände und Lampions eine Map hat, es bleiben höchstens so viele Draw Calls wie Materialien.
 */

/** Oberfläche der Map (Textur) oder eines der eigenen Materialien */
export type PlaceMat =
  | MaterialId
  | 'blech' // lackiertes Blech
  | 'plain' // matt, Farbe je Ecke
  | 'gloss' // glatt: Lack, Flüssigkeit, Keramik
  | 'chrome'
  | 'cloth' // Stoff, hängt still
  | 'wind' // Stoff, weht (uv.y = 1 oben fest … 0 unten)
  | 'glow' // selbst leuchtend, Farbe je Ecke
  | 'innen' // Blick in eine Halle hinter einem Fenster (davor 'glass')
  | 'lit' // Leuchttafel aus dem Schilder-Atlas
  | 'print' // gedruckte Tafel aus dem Schilder-Atlas
  | 'zellige' // Mosaikfliesen
  | 'kachel' // glasierte Wandfliesen im Verband
  | 'mesh' // Maschendraht
  | 'icy' // klares Eis, in dem etwas eingefroren ist
  | 'hedge' // dichtes Laub
  | 'stoff' // Möbelstoff, Webmuster
  | 'akustik' // Akustikdecke im 60-cm-Raster
  | 'leaf' // Blatt einer Topfpflanze, beidseitig
  | 'slats' // Holzleisten vor Filz, siehe slatMaterial.ts
  | GardenMat // Wasser, Algen, Kuppelglas
  | LowMat // Bauten auf LOWTIDE, das Material bringt der Ort mit (`own`)
  | 'glass';

const OWN = new Set<string>(['blech', 'plain', 'gloss', 'chrome', 'cloth', 'wind', 'glow', 'innen', 'lit', 'print', 'zellige', 'kachel', 'mesh', 'icy', 'glass', 'hedge', 'stoff', 'akustik', 'slats', 'leaf', ...GARDEN_MATS]);
/** Ohne eigenes Bild: bekommen die Oberfläche aus surfaceDetail.ts */
const BARE = new Set<PlaceMat>(['plain', 'gloss', 'chrome', 'cloth']);
export type Col = number | readonly [number, number, number];
const rgb = (c: Col, k = 1): [number, number, number] => {
  if (typeof c !== 'number') return [c[0] * k, c[1] * k, c[2] * k];
  const q = new THREE.Color(c);
  return [q.r * k, q.g * k, q.b * k];
};

const mats = new Map<string, THREE.Material>();
function placeMaterial(id: PlaceMat, quality: 'low' | 'high', theme: AtlasTheme): THREE.Material {
  if (!OWN.has(id)) return surfaceMaterial(id as MaterialId, quality);
  if (id === 'blech') return paintMaterial(quality);
  const key = `${id}:${theme}`;
  const hit = mats.get(key);
  if (hit) return hit;
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  let m: THREE.Material;
  switch (id) {
    case 'gloss':
      m = std({ roughness: 0.12, metalness: 0 });
      break;
    case 'chrome':
      m = std({ roughness: 0.28, metalness: 0.95 });
      break;
    case 'cloth':
      m = std({ roughness: 0.95, side: THREE.DoubleSide });
      if (quality === 'high') surfaceDetail(m as THREE.MeshStandardMaterial, 'stoff');
      break;
    case 'wind':
      m = std({ roughness: 0.95, side: THREE.DoubleSide, map: clothTexture() });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uWindT = AMBIENT_TIME;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindT;').replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{
  float hang = 1.0 - uv.y, ph = position.x * 0.9 + position.z * 0.9;
  float gust = 0.55 + 0.45 * sin(uWindT * 0.41 + ph * 0.13);
  transformed += normal * (sin(ph * 2.4 - uWindT * 2.6) + 0.5 * sin(ph * 5.1 - uWindT * 4.1 + position.y * 2.0)) * 0.075 * gust * hang * hang;
}`,
        );
      };
      m.customProgramCacheKey = () => 'placeWind';
      m.userData.sways = true;
      break;
    case 'glow':
      m = new THREE.MeshBasicMaterial({ vertexColors: true });
      break;
    case 'innen':
      m = new THREE.MeshBasicMaterial({ vertexColors: true, map: hallTexture() });
      break;
    case 'lit':
      m = new THREE.MeshBasicMaterial({ vertexColors: true, map: atlasTexture(theme) });
      break;
    case 'print':
      m = std({ roughness: 0.55, map: atlasTexture(theme) });
      break;
    case 'zellige':
      m = std({ roughness: 0.22, map: zelligeTexture() });
      break;
    case 'kachel':
      m = std({ roughness: 0.18, map: kachelTexture() });
      break;
    case 'stoff':
      m = std({ roughness: 0.97, map: fabricTexture() });
      break;
    case 'akustik':
      m = std({ roughness: 0.95, map: ceilingTexture() });
      break;
    case 'slats':
      m = slatMaterial();
      break;
    case 'leaf':
      m = std({ roughness: 0.55, side: THREE.DoubleSide });
      m.userData.smooth = true;
      break;
    case 'hedge':
      m = hedgeMaterial().clone();
      (m as THREE.MeshStandardMaterial).vertexColors = true;
      break;
    case 'icy':
      m = std({ roughness: 0.16, metalness: 0, transparent: true, opacity: 0.56, envMapIntensity: 1.3, flatShading: true });
      break;
    case 'mesh':
      // weich gemischt statt ausgestanzt: aus der Entfernung wird der Draht zu einem Schleier, ohne zu flimmern
      m = std({ roughness: 0.5, metalness: 0.6, map: meshTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide });
      break;
    case 'glass':
      m = std({ roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false, envMapIntensity: 1.6 });
      break;
    default:
      m = isGardenMat(id) ? gardenMaterial(id) : std({ roughness: 0.62, metalness: 0.02 });
  }
  m.name = `place:${id}`;
  mats.set(key, m);
  return m;
}

interface Solid {
  look: string;
  min: number[];
  max: number[];
}

export class PlaceKit {
  private lists = new Map<PlaceMat, THREE.BufferGeometry[]>();
  private at = new THREE.Matrix4();
  /** Materialien, die nur dieser Bausatz hat */
  own = new Map<string, THREE.Material>();
  constructor(
    readonly theme: AtlasTheme,
    readonly quality: 'low' | 'high',
    /** Stufe der Effekte 0…1: weniger Kleinteile auf niedrigen Profilen */
    readonly detail: number,
  ) {}

  /** Quader des gerade gebauten Orts (Ortskoordinaten), siehe `settle` */
  protected solids: Solid[] = [];

  /** Ort (Ursprung unten mittig, Vorderseite +Z), auf den sich alle folgenden Teile beziehen */
  place(x: number, y: number, z: number, yaw = 0) {
    this.solids = [];
    this.at.makeRotationY(yaw).setPosition(x, y, z);
    return this;
  }

  /** Ursprung innerhalb des Orts verschieben */
  shift(x: number, y: number, z: number) {
    this.at.multiply(new THREE.Matrix4().makeTranslation(x, y, z));
    const by = [x, y, z];
    for (const s of this.solids) for (let a = 0; a < 3; a++) (s.min[a] -= by[a]), (s.max[a] -= by[a]);
    return this;
  }

  /**
   * Liegt eine Seite des neuen Quaders in derselben Ebene wie eine schon gebaute mit anderer Oberfläche, tritt sie ein
   * wenig hervor. Sonst entscheidet die Grafikkarte je Bild neu, welche vorn liegt, und die Fläche flackert.
   */
  private settle(look: string, min: number[], max: number[]) {
    for (let a = 0; a < 3; a++) {
      const u = (a + 1) % 3,
        v = (a + 2) % 3;
      for (const end of [min, max]) {
        const out = end === max ? 1 : -1;
        for (let again = 0; again < 4; again++) {
          const hit = this.solids.some(
            (s) =>
              s.look !== look &&
              Math.abs((out > 0 ? s.max : s.min)[a] - end[a]) < 0.0015 &&
              Math.min(s.max[u], max[u]) - Math.max(s.min[u], min[u]) > 0.004 &&
              Math.min(s.max[v], max[v]) - Math.max(s.min[v], min[v]) > 0.004,
          );
          if (!hit) break;
          end[a] += out * 0.0025;
        }
      }
    }
    this.solids.push({ look, min, max });
  }

  /** Beliebige Geometrie aufnehmen; ohne eigene Farben einfarbig */
  add(mat: PlaceMat, geo: THREE.BufferGeometry, color: Col = 0xffffff, k = 1) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    const n = g.getAttribute('position').count;
    if (!g.getAttribute('color')) {
      const c = rgb(color, k),
        a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set(c, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
    g.applyMatrix4(this.at);
    if (BARE.has(mat)) grainOf(g);
    let l = this.lists.get(mat);
    if (!l) this.lists.set(mat, (l = []));
    l.push(g);
  }

  private scale(mat: PlaceMat) {
    return mat === 'zellige' || mat === 'kachel' ? 1.6 : mat === 'akustik' ? 2.4 : mat === 'innen' ? 4 : OWN.has(mat) || this.own.has(mat) ? 2 : matScale(mat as MaterialId);
  }

  /** Quader: Mitte x/z, Unterkante y; UVs in Metern der jeweiligen Oberfläche. `rot` dreht um die eigene Mitte. */
  box(mat: PlaceMat, x: number, y: number, z: number, w: number, h: number, d: number, color: Col = 0xffffff, k = 1, rot?: [number, number, number]) {
    if (!rot && mat !== 'glass' && mat !== 'mesh') {
      const min = [x - w / 2, y, z - d / 2],
        max = [x + w / 2, y + h, z + d / 2];
      this.settle(`${mat} ${String(color)} ${k.toFixed(2)}`, min, max);
      [w, h, d] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
      [x, y, z] = [min[0] + w / 2, min[1], min[2] + d / 2];
    }
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    const s = this.scale(mat);
    const p = g.getAttribute('position') as THREE.BufferAttribute,
      nr = g.getAttribute('normal') as THREE.BufferAttribute,
      uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(nr.getX(i)) > 0.5,
        ay = Math.abs(nr.getY(i)) > 0.5;
      uv.setXY(i, ((ax ? p.getZ(i) : p.getX(i)) + x * 0.73 + z * 0.31) / s, ((ay ? p.getZ(i) : p.getY(i)) + y + h / 2) / s);
    }
    if (rot) g.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]);
    this.add(mat, g.translate(x, y + h / 2, z), color, k);
  }

  /** Stehender Zylinder/Kegelstumpf: Mitte x/z, Unterkante y */
  cyl(mat: PlaceMat, x: number, y: number, z: number, r0: number, r1: number, h: number, color: Col = 0xffffff, k = 1, seg = 16, axis: 'x' | 'y' | 'z' = 'y') {
    const g = new THREE.CylinderGeometry(r1, r0, h, seg);
    const s = this.scale(mat),
      uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * Math.PI * (r0 + r1)) / s, (uv.getY(i) * h) / s);
    if (axis === 'y') g.translate(0, h / 2, 0);
    else if (axis === 'x') g.rotateZ(Math.PI / 2);
    else g.rotateX(Math.PI / 2);
    this.add(mat, g.translate(x, y, z), color, k);
  }

  sphere(mat: PlaceMat, x: number, y: number, z: number, r: number, color: Col, k = 1, detail = 1, sy = 1) {
    this.add(mat, new THREE.IcosahedronGeometry(r, detail).scale(1, sy, 1).translate(x, y, z), color, k);
  }

  /** Drehkörper aus [Radius, Höhe]-Punkten von unten nach oben */
  lathe(mat: PlaceMat, x: number, y: number, z: number, pts: readonly (readonly [number, number])[], color: Col, k = 1, seg = 18) {
    const g = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute,
      s = this.scale(mat),
      R = Math.max(...pts.map((q) => q[0])),
      H = Math.max(...pts.map((q) => q[1]));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * Math.PI * 2 * R) / s, (uv.getY(i) * (H + R)) / s);
    this.add(mat, g.translate(x, y, z), color, k);
  }

  /** Umriss (x/y) mit Löchern, nach +Z um `depth` ausgezogen */
  slab(mat: PlaceMat, shape: THREE.Shape, x: number, y: number, z: number, depth: number, color: Col = 0xffffff, k = 1, seg = 20, rotX = 0) {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: seg });
    const s = this.scale(mat),
      uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / s, uv.getY(i) / s);
    if (rotX) g.rotateX(rotX);
    this.add(mat, g.translate(x, y, z), color, k);
  }

  /** Feld aus dem Schilder-Atlas: Mitte x/y, zeigt nach +Z (bzw. um `yaw` gedreht) */
  sign(mat: 'lit' | 'print', cell: string, x: number, y: number, z: number, w: number, h: number, k = 1, yaw = 0, tilt = 0) {
    const g = new THREE.PlaneGeometry(w, h);
    const [u0, v0, u1, v1] = atlasCell(this.theme, cell);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
    if (tilt) g.rotateX(tilt);
    if (yaw) g.rotateY(yaw);
    this.add(mat, g.translate(x, y, z), [k, k, k]);
  }

  /** Rohr/Seil durch Punkte */
  tube(mat: PlaceMat, pts: THREE.Vector3[], r: number, color: Col, seg = 12, radial = 5) {
    const cv = new THREE.CatmullRomCurve3(pts),
      g = new THREE.TubeGeometry(cv, seg, r, radial);
    if (this.own.has(mat)) {
      const uv = g.getAttribute('uv') as THREE.BufferAttribute,
        s = this.scale(mat),
        L = cv.getLength();
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getY(i) * Math.PI * 2 * r) / s + pts[0].x * 0.31, (uv.getX(i) * L) / s + pts[0].z * 0.17);
    }
    this.add(mat, g, color);
  }

  /** Papierlampion: gerippter, leuchtender Körper (innen heller), dunkle Ringe oben und unten; y = Mitte */
  chochin(x: number, y: number, z: number, r: number, color: Col, k = 1.6, tall = 1.25) {
    const H = r * tall,
      pts: THREE.Vector2[] = [],
      n = this.detail >= 0.5 ? 14 : 7;
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        a = -1 + 2 * t;
      const rib = 1 - (i % 2 ? 0.035 : 0);
      pts.push(new THREE.Vector2(r * Math.max(0.42, Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(a), 2.6)))) * rib, a * H));
    }
    const g = new THREE.LatheGeometry(pts, this.detail >= 0.5 ? 16 : 10).toNonIndexed();
    const p = g.getAttribute('position'),
      c = rgb(color),
      col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const f = 1 - Math.abs(p.getY(i)) / H; // Mitte hell, Enden dunkler
      const w = k * (0.35 + 0.85 * f);
      const white = 0.16 * f;
      col.set([(c[0] + white) * w, (c[1] + white * 0.8) * w, (c[2] + white * 0.55) * w], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.add('glow', g.translate(x, y, z));
    for (const s of [-1, 1]) this.cyl('plain', x, y + s * H - (s > 0 ? 0 : 0.05 * r * 5), z, r * 0.45, r * 0.45, r * 0.25, 0x15100c, 1, 12);
  }

  /** Alles zusammenfassen; Netze heißen `brushes:…`, damit batchStatic sie in Ruhe lässt */
  build(): { group: THREE.Group; geometries: THREE.BufferGeometry[] } | null {
    if (!this.lists.size) return null;
    const group = new THREE.Group(),
      geometries: THREE.BufferGeometry[] = [];
    group.name = 'places';
    for (const [id, list] of this.lists) {
      const g = mergeGeometries(list)!;
      for (const x of list) x.dispose();
      const m = new THREE.Mesh(g, this.own.get(id) ?? placeMaterial(id, this.quality, this.theme));
      m.name = `brushes:place:${id}`;
      const bright = id === 'glow' || id === 'innen' || id === 'lit' || id === 'glass' || id === 'mesh' || id === 'icy' || isGardenMat(id);
      m.castShadow = !bright && id !== 'print';
      m.receiveShadow = !bright;
      if (id === 'dome') m.renderOrder = 1; // hinter allem anderen Durchsichtigen: die Kuppel umschließt es
      else if (isGardenMat(id)) m.renderOrder = 2;
      group.add(m);
      geometries.push(g);
    }
    this.lists.clear();
    return { group, geometries };
  }
}
