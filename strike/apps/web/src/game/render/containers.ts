import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash32, type Brush, type ThemeId } from '@strike/shared';
import { loadTexture } from './assets';

/**
 * Seecontainer (20 Fuß) als echte Form: Sicken in den Wänden, Rahmen mit Eckbeschlägen, Doppeltür mit Verriegelungsstangen,
 * Scharnieren und Griffen, Staplertaschen, Dachsicken, Beschriftung. Alles liegt innerhalb der Kollisionsbox aus
 * MapBuilder.container (6,1 × 2,44 × 2,6 m); der Rahmen schließt bündig mit ihr ab, die Wände liegen höchstens 5 cm dahinter.
 *
 * Alle Container einer Map sind ein InstancedMesh mit einem Material (ein Draw Call): Lackfarbe je Exemplar, Rost aus dem
 * vorhandenen Foto-Scan (under_rust), Beschriftung aus einer beim Laden gezeichneten Maske.
 */
export const CONTAINER_SIZE = { l: 6.1, w: 2.44, h: 2.6 } as const;

/** Bauteil-Art je Punkt (Attribut cpart): steuert Farbe, Glanz und Rostneigung im Shader */
const PANEL = 0,
  FRAME = 1,
  STEEL = 2,
  RUBBER = 3,
  HOLE = 4;

const PAINTS: Record<string, number[]> = {
  container_red: [0x8f2a1e, 0x7c2f24, 0x9c3a22],
  container_blue: [0x1f4f7d, 0x2b6285, 0x1c3f66],
  container_green: [0x2f6a45, 0x3f6b52, 0x27573f],
  container_yellow: [0xc08a1e, 0xb5762a, 0xc79a34],
};

/** Beschriftungsmaske: vier Reedereien (Zeilen); links Seitenwand 6,1 × 2,6 m, rechts Türen 2,44 × 2,6 m */
const MARK_W = 1024,
  MARK_H = 1024,
  ROWS = 4,
  SIDE_U = 6.1 / (6.1 + 2.44);
const LINES = [
  { name: 'NORDKAI', sub: 'CONTAINER LINE', code: 'NKLU' },
  { name: 'ORBIS', sub: 'FREIGHT SYSTEMS', code: 'ORFU' },
  { name: 'HALVARD', sub: 'SEA · RAIL · ROAD', code: 'HVDU' },
  { name: 'TERRA+', sub: 'GLOBAL CARGO', code: 'TRPU' },
];

function marksTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = MARK_W;
  c.height = MARK_H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, MARK_W, MARK_H);
  g.fillStyle = '#fff';
  const rh = MARK_H / ROWS;
  LINES.forEach((l, r) => {
    g.save();
    g.translate(0, r * rh);
    // Bildpunkte je Meter, waagerecht und senkrecht verschieden (die Maske ist gestaucht)
    const sx = (MARK_W * SIDE_U) / 6.1,
      sy = rh / 2.6;
    const text = (t: string, x: number, y: number, h: number, w: number, weight = 800, align: CanvasTextAlign = 'left') => {
      g.save();
      g.translate(x * sx, y * sy);
      g.font = `${weight} 100px "Arial Narrow", Arial, sans-serif`;
      g.textAlign = align;
      g.textBaseline = 'alphabetic';
      const m = g.measureText(t).width || 1;
      g.scale((w * sx) / m, (h * sy) / 72);
      g.fillText(t, 0, 0);
      g.restore();
    };
    const id = `${l.code} ${String((hash32(r, 91, 3) % 900000) + 100000)}`;
    // Seitenwand
    text(l.name, 0.55, 1.5, 0.78, l.name.length > 6 ? 3.5 : 2.7, 900);
    text(l.sub, 0.57, 1.86, 0.17, 2.2, 700);
    text(id, 4.35, 0.52, 0.15, 1.3, 700);
    text('22G1', 5.2, 0.76, 0.13, 0.45, 700);
    // Türen (rechts neben der Seitenwand)
    const o = 6.1;
    text(id, o + 1.38, 0.42, 0.12, 0.86, 700);
    text('22G1', o + 1.9, 0.62, 0.11, 0.34, 700);
    const rows = ['MAX.GR. 30.480 KG', 'TARE     2.230 KG', 'NET     28.250 KG', 'CU.CAP.  33,2 CBM'];
    rows.forEach((t, i) => text(t, o + 1.38, 0.98 + i * 0.135, 0.075, 0.86, 600));
    text(l.name, o + 0.26, 0.6, 0.26, 0.82, 900);
    // Zulassungsschild
    g.fillRect((o + 0.32) * sx, 1.42 * sy, 0.34 * sx, 0.2 * sy);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}

/** Sammelt Vierecke mit Bauteil-Art und Beschriftungs-UV */
class Quads {
  pos: number[] = [];
  nrm: number[] = [];
  part: number[] = [];
  mark: number[] = [];
  quad(p: [number, number, number][], part: number, mark?: (x: number, y: number, z: number) => [number, number]) {
    const a = new THREE.Vector3(...p[0]),
      b = new THREE.Vector3(...p[1]),
      c = new THREE.Vector3(...p[2]);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.pos.push(...p[i]);
      this.nrm.push(n.x, n.y, n.z);
      this.part.push(part);
      this.mark.push(...(mark ? mark(...p[i]) : ([-1, -1] as [number, number])));
    }
  }
  /** Quader; `skip` lässt unsichtbare Seiten weg (Zeichen aus x X y Y z Z) */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, part: number, skip = '', mark?: (x: number, y: number, z: number) => [number, number]) {
    const s = (k: string) => skip.includes(k);
    if (!s('X')) this.quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], part, mark);
    if (!s('x')) this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], part, mark);
    if (!s('Y')) this.quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], part);
    if (!s('y')) this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], part);
    if (!s('Z')) this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], part, mark);
    if (!s('z')) this.quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], part, mark);
  }
}

/** Punkte eines Trapezblechs von `from` bis `to`: [Strecke, Tiefe] */
export function corrugation(from: number, to: number, pitch: number, depth: number): [number, number][] {
  const n = Math.max(1, Math.round((to - from) / pitch));
  const p = (to - from) / n;
  const out: [number, number][] = [[from, 0]];
  for (let i = 0; i < n; i++) {
    const s = from + i * p;
    out.push([s + p * 0.26, 0], [s + p * 0.5, depth], [s + p * 0.76, depth], [s + p, 0]);
  }
  return out;
}

let geo: THREE.BufferGeometry | null = null;
/** Ein Container: Länge auf X, Türen auf +X, Ursprung unten mittig */
export function containerGeometry(): THREE.BufferGeometry {
  if (geo) return geo;
  const q = new Quads();
  const L = CONTAINER_SIZE.l / 2,
    W = CONTAINER_SIZE.w / 2,
    H = CONTAINER_SIZE.h;
  const post = 0.13,
    rail = 0.13,
    sill = 0.16,
    inset = 0.012,
    depth = 0.036;
  // Beschriftung: Seitenwände (von außen gesehen lesbar) und Türen; Zeile 0, der Shader verschiebt je Exemplar
  const sideMark = (sgn: number) => (x: number, y: number): [number, number] => [((sgn > 0 ? x + L : L - x) / 6.1) * SIDE_U, 1 - (H - y) / 2.6];
  const doorMark = (_x: number, y: number, z: number): [number, number] => [SIDE_U + ((W - z) / 2.44) * (1 - SIDE_U), 1 - (H - y) / 2.6];
  // Seitenwände
  for (const s of [1, -1]) {
    const prof = corrugation(-L + post, L - post, 0.278, depth);
    for (let i = 1; i < prof.length; i++) {
      const [x0, d0] = prof[i - 1],
        [x1, d1] = prof[i];
      const z0 = s * (W - inset - d0),
        z1 = s * (W - inset - d1);
      const p: [number, number, number][] = [[x0, sill, z0], [x1, sill, z1], [x1, H - rail, z1], [x0, H - rail, z0]];
      q.quad(s > 0 ? p : [p[1], p[0], p[3], p[2]], PANEL, sideMark(s));
    }
    // obere und untere Schiene, Abschluss der Sicken nach unten/oben
    q.box(-L + post, H - rail, s > 0 ? W - 0.06 : -W, L - post, H, s > 0 ? W : -W + 0.06, FRAME, s > 0 ? 'xXz' : 'xXZ');
    q.box(-L + post, 0.03, s > 0 ? W - 0.06 : -W, L - post, sill, s > 0 ? W : -W + 0.06, FRAME, s > 0 ? 'xXz' : 'xXZ');
    // Staplertaschen: dunkle Öffnungen in der unteren Schiene
    for (const x of [-1.03, 1.03]) {
      const z = s * (W + 0.0015);
      const a: [number, number, number][] = [[x - 0.18, 0.045, z], [x + 0.18, 0.045, z], [x + 0.18, 0.145, z], [x - 0.18, 0.145, z]];
      q.quad(s > 0 ? a : [a[1], a[0], a[3], a[2]], HOLE);
    }
  }
  // Stirnwand (−X): stehende Sicken
  {
    const prof = corrugation(-W + post, W - post, 0.25, 0.045);
    for (let i = 1; i < prof.length; i++) {
      const [z0, d0] = prof[i - 1],
        [z1, d1] = prof[i];
      const x0 = -L + inset + d0,
        x1 = -L + inset + d1;
      q.quad([[x0, sill, z0], [x1, sill, z1], [x1, H - rail, z1], [x0, H - rail, z0]], PANEL);
    }
    q.box(-L, H - rail, -W + post, -L + 0.08, H, W - post, FRAME, 'zZX');
    q.box(-L, 0.03, -W + post, -L + 0.08, sill, W - post, FRAME, 'zZX');
  }
  // Dach: flache Quersicken
  {
    const prof = corrugation(-L + 0.08, L - 0.1, 0.42, 0.018);
    for (let i = 1; i < prof.length; i++) {
      const [x0, d0] = prof[i - 1],
        [x1, d1] = prof[i];
      q.quad([[x0, H - 0.012 - d0, W - 0.06], [x1, H - 0.012 - d1, W - 0.06], [x1, H - 0.012 - d1, -W + 0.06], [x0, H - 0.012 - d0, -W + 0.06]], PANEL);
    }
  }
  // Eckpfosten und Eckbeschläge mit Langlöchern
  const corner = 0.178,
    cw = 0.162,
    ch = 0.118;
  for (const sx of [1, -1])
    for (const sz of [1, -1]) {
      const x0 = sx > 0 ? L - post : -L,
        z0 = sz > 0 ? W - post : -W;
      q.box(x0 + 0.004, ch, z0 + 0.004, x0 + post - 0.004, H - ch, z0 + post - 0.004, FRAME, 'yY');
      for (const y0 of [0, H - ch]) {
        const cx0 = sx > 0 ? L - corner : -L,
          cz0 = sz > 0 ? W - cw : -W;
        q.box(cx0, y0, cz0, cx0 + corner, y0 + ch, cz0 + cw, FRAME);
        // Loch in Seite, Stirn und (oben) Deckfläche
        const ym = y0 + ch / 2,
          xm = cx0 + corner / 2,
          zm = cz0 + cw / 2,
          e = 0.0015;
        const fx = sx * (L + e),
          fz = sz * (W + e);
        const a: [number, number, number][] = [[xm - 0.04, ym - 0.032, fz], [xm + 0.04, ym - 0.032, fz], [xm + 0.04, ym + 0.032, fz], [xm - 0.04, ym + 0.032, fz]];
        q.quad(sz > 0 ? a : [a[1], a[0], a[3], a[2]], HOLE);
        const b: [number, number, number][] = [[fx, ym - 0.032, zm + 0.032], [fx, ym - 0.032, zm - 0.032], [fx, ym + 0.032, zm - 0.032], [fx, ym + 0.032, zm + 0.032]];
        q.quad(sx > 0 ? b : [b[1], b[0], b[3], b[2]], HOLE);
        if (y0 > 0) q.quad([[xm - 0.055, H + e, zm + 0.03], [xm + 0.055, H + e, zm + 0.03], [xm + 0.055, H + e, zm - 0.03], [xm - 0.055, H + e, zm - 0.03]], HOLE);
      }
    }
  // Türseite (+X): Rahmen, zwei Flügel mit waagerechten Sicken, Dichtungen, Stangen, Griffe, Scharniere
  {
    const face = L - 0.062;
    q.box(L - 0.1, H - rail, -W + post, L, H, W - post, FRAME, 'zZx');
    q.box(L - 0.1, 0.03, -W + post, L, sill - 0.02, W - post, FRAME, 'zZx');
    // Dichtung: dunkler Rand hinter den Flügeln
    q.quad([[face - 0.03, sill - 0.02, W - post], [face - 0.03, sill - 0.02, -W + post], [face - 0.03, H - rail, -W + post], [face - 0.03, H - rail, W - post]], RUBBER);
    for (const s of [1, -1]) {
      const zi = s * 0.012,
        zo = s * (W - post - 0.016);
      const a = Math.min(zi, zo),
        b = Math.max(zi, zo);
      const y0 = sill + 0.012,
        y1 = H - rail - 0.012;
      const wall = (x0: number, yA: number, x1: number, yB: number, part: number) => q.quad([[x0, yA, b], [x0, yA, a], [x1, yB, a], [x1, yB, b]], part, doorMark);
      // fünf Felder mit eingeprägten Sicken
      const n = 5,
        fh = (y1 - y0) / n;
      for (let i = 0; i < n; i++) {
        const yb = y0 + i * fh;
        wall(face, yb, face, yb + fh * 0.62, PANEL);
        wall(face, yb + fh * 0.62, face - 0.022, yb + fh * 0.7, PANEL);
        wall(face - 0.022, yb + fh * 0.7, face - 0.022, yb + fh * 0.9, PANEL);
        wall(face - 0.022, yb + fh * 0.9, face, yb + fh, PANEL);
      }
      // Randprofil des Flügels
      for (const z of [a, b - 0.05]) q.box(face - 0.02, y0, z, face + 0.012, y1, z + 0.05, PANEL, 'x');
      for (const y of [y0, y1 - 0.05]) q.box(face - 0.02, y, a + 0.05, face + 0.012, y + 0.05, b - 0.05, PANEL, 'xzZ');
      // zwei Verriegelungsstangen mit Führungen, Nocken und Griff
      for (const [k, t] of [0.27, 0.8].entries()) {
        const z = s * (0.012 + (W - post - 0.028) * t);
        const r = 0.017,
          cx = face + 0.034;
        for (let i = 0; i < 6; i++) {
          const w0 = (i / 6) * Math.PI * 2,
            w1 = ((i + 1) / 6) * Math.PI * 2;
          q.quad([[cx + Math.cos(w0) * r, 0.06, z - Math.sin(w0) * r], [cx + Math.cos(w1) * r, 0.06, z - Math.sin(w1) * r], [cx + Math.cos(w1) * r, H - 0.05, z - Math.sin(w1) * r], [cx + Math.cos(w0) * r, H - 0.05, z - Math.sin(w0) * r]], STEEL);
        }
        for (const y of [0.34, 0.92, 1.55, 2.2]) q.box(face + 0.01, y, z - 0.045, face + 0.056, y + 0.055, z + 0.045, STEEL, 'x');
        for (const y of [0.05, H - 0.115]) q.box(face + 0.008, y, z - 0.055, L - 0.001, y + 0.065, z + 0.055, STEEL, 'x');
        // Griff: flacher Hebel mit Halterung, Höhe wie beim Vorbild versetzt
        const hy = k === 0 ? 1.18 : 1.3,
          dir = k === 0 ? s : -s,
          len = 0.42;
        const z0 = Math.min(z, z + dir * len),
          z1 = Math.max(z, z + dir * len);
        q.box(face + 0.036, hy, z0, face + 0.05, hy + 0.034, z1, STEEL);
        q.box(face + 0.01, hy - 0.03, z + dir * (len - 0.09) - 0.035, face + 0.058, hy + 0.065, z + dir * (len - 0.09) + 0.035, STEEL, 'x');
      }
      // Scharniere am Eckpfosten
      for (const y of [0.32, 0.92, 1.56, 2.18]) {
        const z = s * (W - post - 0.005);
        q.box(L - 0.055, y, Math.min(z - s * 0.1, z + s * 0.03), L - 0.012, y + 0.13, Math.max(z - s * 0.1, z + s * 0.03), FRAME, 'x');
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(q.nrm, 3));
  g.setAttribute('cpart', new THREE.Float32BufferAttribute(q.part, 1));
  g.setAttribute('cmark', new THREE.Float32BufferAttribute(q.mark, 2));
  // Kachel-UV des Rostbilds: Meter auf der Fläche, Achsen nach der Normalen
  const uv = new Float32Array((q.pos.length / 3) * 2);
  for (let i = 0; i < uv.length / 2; i++) {
    const [x, y, z] = q.pos.slice(i * 3, i * 3 + 3),
      nx = Math.abs(q.nrm[i * 3]),
      ny = Math.abs(q.nrm[i * 3 + 1]);
    const [u, v] = ny > 0.7 ? [x, z] : nx > 0.7 ? [z, y] : [x, y];
    uv[i * 2] = u / 2.2;
    uv[i * 2 + 1] = v / 2.2;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const merged = mergeGeometries([g])!;
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return (geo = merged);
}

let mat: THREE.MeshStandardMaterial | null = null;
function containerMaterial(theme: ThemeId): THREE.MeshStandardMaterial {
  const snow = theme === 'arctic' ? 1 : 0;
  if (mat && mat.userData.snow === snow) return mat;
  mat?.dispose();
  const an = 8;
  const m = (mat = new THREE.MeshStandardMaterial({ map: loadTexture('textures/under_rust_col.webp', true, an), roughness: 0.55, metalness: 0 }));
  m.userData.snow = snow;
  const uMarks = { value: marksTexture() };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMarks = uMarks;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float cpart;\nattribute vec2 cmark;\nvarying float vPart;\nvarying vec2 vMark;\nvarying vec3 vLoc;\nvarying vec3 vLn;\nvarying float vSeed;\nvarying float vUp;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vPart = cpart;
vLoc = position;
vLn = normal;
vUp = normal.y;
#ifdef USE_INSTANCING
vec3 cOrg = instanceMatrix[3].xyz;
#else
vec3 cOrg = vec3(0.0);
#endif
vSeed = fract(sin(dot(floor(cOrg * 10.0 + 0.5), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
vMark = cmark.x < 0.0 ? vec2(-1.0) : vec2(cmark.x, (cmark.y + floor(vSeed * ${ROWS}.0)) / ${ROWS}.0);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D uMarks;
varying float vPart;
varying vec2 vMark;
varying vec3 vLoc;
varying vec3 vLn;
varying float vSeed;
varying float vUp;
float cRough = 0.5;
float cMetal = 0.0;
float cHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float cNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cHash(i), cHash(i + vec3(1,0,0)), f.x), mix(cHash(i + vec3(0,1,0)), cHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(cHash(i + vec3(0,0,1)), cHash(i + vec3(1,0,1)), f.x), mix(cHash(i + vec3(0,1,1)), cHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}`,
      )
      .replace(
        '#include <map_fragment>',
        `vec3 cRust = texture2D(map, vMapUv + vSeed * vec2(3.1, 7.7)).rgb;`,
      )
      .replace(
        '#include <color_fragment>',
        `{
  vec3 p = vLoc + vSeed * vec3(41.0, 0.0, 23.0);
  float px = max(length(dFdx(vLoc)), length(dFdy(vLoc)));
  float k1 = 1.0 - smoothstep(0.02, 0.07, px), k2 = 1.0 - smoothstep(0.006, 0.02, px);
  float big = cNoise(p * 0.7), mid = cNoise(p * 2.6);
  float fine = mix(0.5, cNoise(p * 11.0), k1), grit = mix(0.5, cNoise(p * 38.0), k2);
  float side = 1.0 - smoothstep(0.5, 0.8, abs(vUp));
  float along = vLoc.x * abs(vLn.z) + vLoc.z * abs(vLn.x);
  // Regenspuren: schmale senkrechte Bahnen, nach unten breiter
  float run = cNoise(vec3(along * 9.0 + vSeed * 50.0, vLoc.y * 0.35, 3.0)) * cNoise(vec3(along * 2.3 + vSeed * 20.0, vLoc.y * 0.12, 8.0));
  vec3 paint = vColor.rgb;
  // Ausgeblichen: große Flächen, Dach und obere Hälfte am stärksten
  float fade = clamp(0.18 + 0.4 * (big - 0.4) + 0.22 * max(vUp, 0.0) + 0.1 * vLoc.y / 2.6, 0.0, 0.6);
  paint = mix(paint, vec3(dot(paint, vec3(0.3, 0.55, 0.15))) * 0.7 + paint * 0.62 + 0.035, fade);
  paint *= 0.86 + 0.2 * mid + 0.12 * (fine - 0.5);
  if (vPart > 0.5 && vPart < 1.5) paint *= 0.8;
  // Beschriftung, an vielen Stellen abgerieben
  if (vMark.x >= 0.0) {
    float mk = texture2D(uMarks, vMark).r * (1.0 - smoothstep(0.56, 0.7, mid * 0.5 + fine * 0.35 + grit * 0.15) * 0.7);
    paint = mix(paint, vec3(0.62, 0.62, 0.58) * (0.85 + 0.2 * mid), mk * 0.9);
  }
  // Rost: unten, an den Rahmenkanten und als Flecken mit Laufspuren
  float low = exp(-max(vLoc.y - 0.12, 0.0) * 3.2);
  float ends = exp(-(3.05 - abs(vLoc.x)) * 5.0) * 0.6;
  float n = big * 0.34 + mid * 0.34 + fine * 0.22 + grit * 0.1;
  float th = mix(0.735, 0.66, vSeed) - 0.13 * low - 0.05 * ends - (vPart > 0.5 && vPart < 1.5 ? 0.05 : 0.0) - side * 0.12 * smoothstep(0.32, 0.62, run) + (vPart > 1.5 ? 0.06 : 0.0);
  float rust = smoothstep(th - 0.006, th + 0.03, n);
  float halo = smoothstep(th - 0.09, th, n) * (1.0 - rust);
  vec3 rc = cRust * (1.15 + 0.5 * grit);
  vec3 c = mix(paint, paint * 0.62 + vec3(0.05, 0.022, 0.008), halo * 0.75);
  cRough = mix(0.42, 0.6, fade + 0.3 * mid);
  if (vPart > 1.5 && vPart < 2.5) { c = vec3(0.27, 0.275, 0.28) * (0.7 + 0.5 * mid); cRough = 0.45; cMetal = 0.75; }
  c = mix(c, rc, rust);
  cRough = mix(cRough, 0.92, rust);
  cMetal *= 1.0 - rust;
  // Schmutz: Spritzwasser unten, dunkle Regenbahnen
  c *= 1.0 - 0.42 * exp(-vLoc.y * 4.5) * (0.5 + 0.6 * mid);
  c *= 1.0 - 0.32 * side * smoothstep(0.3, 0.62, run);
  // Verschattung in den Sicken: tiefer liegende Flächen etwas dunkler
  float dIn = min(min(1.22 - abs(vLoc.z), 3.05 - abs(vLoc.x)), 2.6 - vLoc.y);
  c *= 1.0 - 0.3 * smoothstep(0.012, 0.05, dIn) * (vPart < 0.5 ? 1.0 : 0.0);
  if (vPart > 2.5) { c = vPart > 3.5 ? vec3(0.006) : vec3(0.02); cRough = 0.9; cMetal = 0.0; }
${snow ? '  float sn = smoothstep(0.55, 0.85, vUp) * smoothstep(0.25, 0.45, mid * 0.6 + big * 0.5);\n  c = mix(c, vec3(0.78, 0.81, 0.85), sn);\n  cRough = mix(cRough, 0.95, sn);\n  cMetal *= 1.0 - sn;\n' : ''}  diffuseColor.rgb = c;
}`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = cRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = cMetal;');
  };
  m.customProgramCacheKey = () => `container${snow}`;
  return m;
}

/** Passt der Block genau zum Containermodell? */
export function isContainer(b: Brush): boolean {
  if (b.style !== 'container') return false;
  const w = b.max.x - b.min.x,
    d = b.max.z - b.min.z,
    h = b.max.y - b.min.y;
  const { l, w: cw, h: ch } = CONTAINER_SIZE;
  return Math.abs(h - ch) < 0.02 && Math.abs(Math.max(w, d) - l) < 0.02 && Math.abs(Math.min(w, d) - cw) < 0.02;
}

/** Lage eines Containers: Türen zeigen je nach Standort an das eine oder andere Ende */
export function containerMatrix(b: Brush): THREE.Matrix4 {
  const alongX = b.max.x - b.min.x > b.max.z - b.min.z;
  const cx = (b.min.x + b.max.x) / 2,
    cz = (b.min.z + b.max.z) / 2;
  const flip = hash32(Math.round(cx * 10), Math.round(cz * 10), Math.round(b.min.y * 10)) & 1;
  const yaw = (alongX ? 0 : Math.PI / 2) + (flip ? Math.PI : 0);
  return new THREE.Matrix4().makeRotationY(yaw).setPosition(cx, b.min.y, cz);
}

export function buildContainers(list: readonly Brush[], theme: ThemeId): THREE.InstancedMesh | null {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(containerGeometry(), containerMaterial(theme), list.length);
  const c = new THREE.Color();
  list.forEach((b, i) => {
    im.setMatrixAt(i, containerMatrix(b));
    const pal = PAINTS[b.mat] ?? PAINTS.container_blue;
    c.setHex(pal[hash32(Math.round(b.min.x * 10), Math.round(b.min.z * 10), 77) % pal.length]);
    im.setColorAt(i, c);
  });
  im.instanceMatrix.needsUpdate = true;
  im.computeBoundingSphere();
  im.castShadow = im.receiveShadow = true;
  im.name = 'containers';
  return im;
}
