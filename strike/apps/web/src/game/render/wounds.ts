import * as THREE from 'three';
import { moving } from './blending';
import { paintWear, type WearPaint } from './paints';

/**
 * Einschüsse und Blut auf den Figuren. Jede Wunde ist ein Punkt in der Ruhehaltung des Körpers; der Shader färbt
 * die Umgebung dieses Punktes ein. Sie sitzt damit fest auf Haut und Stoff, bewegt sich mit und kostet keinen Draw Call.
 */
export const MAX_WOUNDS = 8;

export interface WoundUniforms {
  /** xyz = Mitte in der Ruhehaltung, w = Radius des Blutflecks (Meter) */
  uWound: { value: THREE.Vector4[] };
  /** Radius des Einschusslochs (0 = keins, z. B. Schnitt oder Splitter) */
  uWoundHole: { value: number[] };
  uWoundN: { value: number };
  uWoundCol: { value: THREE.Color };
}

const BLOOD = new THREE.Color(0x4a0303);
const ZOMBIE_BLOOD = new THREE.Color(0x1d2206);

const makeUniforms = (): WoundUniforms => ({
  uWound: { value: Array.from({ length: MAX_WOUNDS }, () => new THREE.Vector4()) },
  uWoundHole: { value: new Array<number>(MAX_WOUNDS).fill(0) },
  uWoundN: { value: 0 },
  uWoundCol: { value: BLOOD.clone() },
});

const GLSL = /* glsl */ `
varying vec3 vWoundP;
uniform vec4 uWound[${MAX_WOUNDS}];
uniform float uWoundHole[${MAX_WOUNDS}];
uniform int uWoundN;
uniform vec3 uWoundCol;
uniform vec2 uFigLight;
float woundWet = 0.0;
float wHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1,0,0)), f.x), mix(wHash(i + vec3(0,1,0)), wHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0,0,1)), wHash(i + vec3(1,0,1)), f.x), mix(wHash(i + vec3(0,1,1)), wHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
`;

/**
 * Aufhellung der Figuren, damit man sie überall vom Hintergrund unterscheidet: eine Untergrenze für das Umgebungslicht
 * (in dunklen Räumen spürbar, im Freien fast null) und ein weicher Lichtsaum an den Rändern. x = Untergrenze
 * (Bruchteil der Helligkeit im Freien, je Map gesetzt), y = Stärke des Saums.
 */
export const FIGURE_LIGHT = { value: new THREE.Vector2(0.3, 0.5) };

const LIGHT_GLSL = /* glsl */ `
#if defined( RE_IndirectDiffuse ) && NUM_LIGHT_PROBE_GRIDS > 0
{
  const vec3 FIG_LUM = vec3( 0.2126, 0.7152, 0.0722 );
  vec3 figE = irradiance + iblIrradiance;
  float figY = dot( figE, FIG_LUM );
  vec3 figTint = mix( vec3( 1.0 ), figE / max( figY, 1e-4 ), 0.6 );
  float figFill = uFigLight.x * uFigLight.x / ( figY + uFigLight.x );
  irradiance += figTint * figFill;
  // Lichtsaum: von oben stärker, in der Farbe der Umgebung
  vec3 figN = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
  float figRim = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 3.0 ) * ( 0.55 + 0.45 * figN.y );
  reflectedLight.indirectSpecular += figTint * ( figY + figFill ) * RECIPROCAL_PI * figRim * uFigLight.y * ( 0.12 + 0.6 * diffuseColor.rgb );
}
#endif
#include <lights_fragment_end>
`;

/**
 * Macht ein Figuren-Material verwundbar. Alle teilen sich ein Shader-Programm, die Werte gehören zum Material.
 * `userData.wear` (bleibt beim Klonen erhalten): Lacke von Handschuhen und Kleidung, Deckung je Ecke im Attribut `wear`.
 */
export function woundable(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial & { wounds: WoundUniforms } {
  const u = makeUniforms();
  const w = Object.assign(moving(m), { wounds: u });
  const wear = m.userData.wear as WearPaint | undefined;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uFigLight: FIGURE_LIGHT });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWoundP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWoundP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
if (uWoundN > 0) {
  float hole = 0.0;
  float n = wNoise(vWoundP * 70.0) * 0.6 + wNoise(vWoundP * 190.0) * 0.4;
  for (int i = 0; i < ${MAX_WOUNDS}; i++) {
    if (i >= uWoundN) break;
    vec3 d = vWoundP - uWound[i].xyz;
    float r = max(uWound[i].w, 1e-4), l = length(d);
    if (d.y < 0.0) d.y *= 0.55; // Blut läuft nach unten
    float q = length(d) / r + (n - 0.5) * 0.95;
    woundWet = max(woundWet, 1.0 - smoothstep(0.62, 0.95, q));
    // einzelne Spritzer rund um den Fleck
    woundWet = max(woundWet, step(0.78, n) * (1.0 - smoothstep(1.2, 2.1, length(d) / r)));
    if (uWoundHole[i] > 0.0) hole = max(hole, 1.0 - smoothstep(uWoundHole[i] * 0.7, uWoundHole[i] * 1.25, l + (n - 0.5) * 0.004));
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, uWoundCol * (0.55 + 0.7 * n), woundWet * 0.93);
  diffuseColor.rgb = mix(diffuseColor.rgb, uWoundCol * 0.08, hole);
  woundWet *= 1.0 - hole;
}`,
      )
      .replace('#include <lights_fragment_end>', LIGHT_GLSL)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.32, woundWet);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - woundWet;');
    if (!wear) return;
    sh.vertexShader = sh.vertexShader.replace('varying vec3 vWoundP;', 'varying vec3 vWoundP;\nattribute vec4 wear;\nvarying vec2 vWear;').replace('vWoundP = position;', 'vWoundP = position;\nvWear = wear.xy;');
    sh.fragmentShader = sh.fragmentShader.replace('varying vec3 vWoundP;', 'varying vec3 vWoundP;\nvarying vec2 vWear;');
    paintWear(sh, wear, 'vWoundP', 'smoothstep(0.42, 0.58, vWear)', 1, [0.06, 0.09]);
  };
  m.customProgramCacheKey = () => (wear ? 'figWounds2|wear' : 'figWounds2');
  return w;
}

const mainBones = new WeakMap<THREE.BufferGeometry, Uint16Array>();
/** Knochen mit dem größten Gewicht je Ecke */
function mainBone(g: THREE.BufferGeometry): Uint16Array {
  let out = mainBones.get(g);
  if (out) return out;
  const si = g.getAttribute('skinIndex'),
    sw = g.getAttribute('skinWeight');
  out = new Uint16Array(si.count);
  for (let i = 0; i < si.count; i++) {
    let b = 0,
      w = -1;
    for (let k = 0; k < 4; k++) {
      const x = sw.getComponent(i, k);
      if (x > w) (w = x), (b = si.getComponent(i, k));
    }
    out[i] = b;
  }
  mainBones.set(g, out);
  return out;
}

const _p = new THREE.Vector3(),
  _n = new THREE.Vector3(),
  _m = new THREE.Matrix4();

/**
 * Sucht die Stelle der Oberfläche, die ein Schuss durch `point` in Richtung `dir` trifft (Weltkoordinaten).
 * `exit` = Austrittsseite. Ergebnis: Punkt in der Ruhehaltung, null wenn nichts in der Nähe liegt.
 */
export function woundSpot(mesh: THREE.SkinnedMesh, point: THREE.Vector3, dir: THREE.Vector3, exit = false, maxOff = 0.35): { bind: THREE.Vector3; world: THREE.Vector3 } | null {
  const g = mesh.geometry,
    sk = mesh.skeleton,
    pos = g.getAttribute('position'),
    nor = g.getAttribute('normal'),
    main = mainBone(g);
  const mats: (THREE.Matrix4 | undefined)[] = [];
  let best = exit ? 1 : maxOff * maxOff,
    at = -1;
  const world = new THREE.Vector3();
  // jede zweite Ecke reicht (Abstand der Ecken 1–3 cm), bei feinen Netzen entsprechend weniger
  const every = Math.max(2, Math.round(pos.count / 9000));
  for (let i = 0; i < pos.count; i += every) {
    const b = main[i];
    const M = (mats[b] ??= new THREE.Matrix4().multiplyMatrices(sk.bones[b].matrixWorld, _m.multiplyMatrices(sk.boneInverses[b], mesh.bindMatrix)));
    _p.fromBufferAttribute(pos, i).applyMatrix4(M);
    const x = _p.x - point.x,
      y = _p.y - point.y,
      z = _p.z - point.z;
    const along = x * dir.x + y * dir.y + z * dir.z;
    // Eintritt: die nächste Stelle; Austritt: am Strahl entlang die hinterste (Taschen und Westen haben auch Innenseiten)
    const off = x * x + y * y + z * z - along * along;
    // (am Rücken liegen die Ecken weit auseinander: bis 10 cm neben dem Strahl, die nächste gewinnt)
    if (exit && (off > 0.01 || along < 0.08)) continue;
    const c = exit ? 0.1 - along * 0.1 + off * 5 : off + along * along * 0.2;
    if (c >= best) continue;
    const facing = _n.fromBufferAttribute(nor, i).transformDirection(M).dot(dir);
    if (exit ? facing < 0.15 : facing > -0.15) continue;
    best = c;
    at = i;
    world.copy(_p);
  }
  return at < 0 ? null : { bind: new THREE.Vector3().fromBufferAttribute(pos, at), world };
}

export type WoundKind = 'bullet' | 'pellet' | 'cut' | 'blast';

/** Wunden einer Figur; das eigene Material entsteht erst beim ersten Treffer. */
export class Wounds {
  private list: { u: number; r: number; max: number; rate: number }[] = [];
  private mat: (THREE.MeshStandardMaterial & { wounds: WoundUniforms }) | null = null;
  private base: THREE.Material | null = null;
  private next = 0;
  constructor(
    private mesh: THREE.SkinnedMesh,
    private zombie: boolean,
  ) {}

  get count() {
    return this.list.length;
  }

  add(bind: THREE.Vector3, kind: WoundKind, strength = 1) {
    if (!this.mat) {
      this.base = this.mesh.material as THREE.Material;
      this.mat = woundable((this.base as THREE.MeshStandardMaterial).clone());
      this.mat.wounds.uWoundCol.value.copy(this.zombie ? ZOMBIE_BLOOD : BLOOD);
      this.mesh.material = this.mat;
    }
    const u = this.next++ % MAX_WOUNDS;
    const max = (kind === 'bullet' ? 0.075 : kind === 'pellet' ? 0.045 : kind === 'cut' ? 0.085 : 0.1) * (0.75 + Math.min(1.2, strength) * 0.45);
    const w = { u, r: max * 0.38, max, rate: 0.5 };
    const old = this.list.findIndex((x) => x.u === u);
    if (old >= 0) this.list[old] = w;
    else this.list.push(w);
    const U = this.mat.wounds;
    U.uWound.value[u].set(bind.x, bind.y, bind.z, w.r);
    U.uWoundHole.value[u] = kind === 'bullet' ? 0.0085 : kind === 'pellet' ? 0.005 : 0;
    U.uWoundN.value = this.list.length;
  }

  /** Flecken breiten sich aus */
  update(dt: number) {
    if (!this.mat) return;
    for (const w of this.list) {
      if (w.max - w.r < 1e-4) continue;
      w.r += (w.max - w.r) * Math.min(1, dt * w.rate);
      this.mat.wounds.uWound.value[w.u].w = w.r;
    }
  }

  clear() {
    if (!this.mat) return;
    this.mesh.material = this.base!;
    this.mat.dispose();
    this.mat = null;
    this.list = [];
    this.next = 0;
  }
}
