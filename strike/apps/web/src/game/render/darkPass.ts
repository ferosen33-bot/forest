import * as THREE from 'three';
import { Pass } from 'postprocessing';
import type { CollisionWorld, DarkDef } from '@strike/shared';

/**
 * Bereiche, in denen jemand das Licht ausgeschaltet hat (Lichtschalter, sim/controls.ts).
 *
 * Das Licht der Maps ist vorberechnet; statt eines zweiten Satzes Lichtdaten dunkelt ein Durchgang über das fertige
 * HDR-Bild alles ab, was laut Tiefe im Bereich liegt. Hell bleibt es dort, wo wirklich noch Licht hinkommt: an den
 * Öffnungen (Straßenlicht), um die Notleuchten und kurz um Mündungsfeuer und Explosionen. Lampen und Schilder sind
 * viel heller als alles Beleuchtete und gehen deshalb stärker aus. Läuft nur, solange irgendwo dunkel ist.
 */
export const DARK = {
  /** Resthelligkeit ohne jede Lichtquelle */
  base: 0.085,
  /** Reichweite einer Notleuchte (m) und ihre Farbe */
  lampR: 3.4,
  lamp: [1.0, 0.42, 0.16] as const,
  lampK: 0.62,
  /** Aus- und Einschalten (s) */
  off: 0.18,
  on: 0.45,
  spots: 26,
  /** so weit reicht das Dunkel in die Wände, Decken und Böden am Rand (sonst flimmert es auf ihrer Oberfläche) */
  edge: 0.15,
} as const;

/** Lichtstelle: Mitte, Reichweite, Farbe × Stärke */
export interface DarkSpot {
  p: { x: number; y: number; z: number };
  r: number;
  c: readonly [number, number, number];
}

const vert = /* glsl */ `out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 1.0, 1.0 ); }`;
const frag = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tCur;
uniform highp sampler2D tDepth;
uniform mat4 inv;
uniform vec3 zMin;
uniform vec3 zMax;
uniform float level;
uniform int count;
uniform vec4 spot[ ${DARK.spots} ];
uniform vec3 tint[ ${DARK.spots} ];
void main() {
  vec4 src = texture( tCur, vUv );
  float d = texture( tDepth, vUv ).r;
  outColor = src;
  if ( d >= 0.99999 ) return;
  vec4 h = inv * vec4( vec3( vUv, d ) * 2.0 - 1.0, 1.0 );
  vec3 p = h.xyz / h.w;
  if ( any( lessThan( p, zMin ) ) || any( greaterThan( p, zMax ) ) ) return;
  vec3 f = vec3( ${DARK.base} );
  float near = 0.0;
  for ( int i = 0; i < count; i ++ ) {
    vec3 q = p - spot[ i ].xyz;
    float t = dot( q, q ) / ( spot[ i ].w * spot[ i ].w );
    f += tint[ i ] * ( 1.0 / ( 1.0 + 2.5 * t * t + t ) - 0.03 * min( t, 1.0 ) ) * step( t, 9.0 ) * ( 1.0 - smoothstep( 4.0, 9.0, t ) );
    near = max( near, 1.0 - smoothstep( 0.06, 0.16, length( q ) ) * 1.0 );
  }
  f = min( f, vec3( 1.0 ) );
  // Lichtkegel der ausgeschalteten Lampen einebnen: was hell beleuchtet war, verliert mehr
  // Leuchtendes (Röhren, Schilder) geht ganz aus, nur die Notleuchten selbst nicht
  float lum = dot( src.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  f *= mix( 1.0 / ( 1.0 + 3.5 * lum ), 1.0, smoothstep( 0.1, 0.6, f.r ) );
  f *= mix( 1.0, 0.12, smoothstep( 0.55, 1.5, lum ) * ( 1.0 - min( 1.0, f.g ) ) );
  f = mix( f, vec3( 1.0 ), near );
  outColor.rgb = src.rgb * mix( vec3( 1.0 ), f, level );
}`;

export class DarkPass extends Pass {
  zones: DarkZones | null = null;
  private readonly m: THREE.ShaderMaterial;

  constructor(
    depth: THREE.Texture,
    private readonly view: THREE.PerspectiveCamera,
  ) {
    super('DarkPass');
    this.needsSwap = true;
    this.m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: vert,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.NoBlending,
      uniforms: {
        tCur: { value: null },
        tDepth: { value: depth },
        inv: { value: new THREE.Matrix4() },
        zMin: { value: new THREE.Vector3() },
        zMax: { value: new THREE.Vector3() },
        level: { value: 0 },
        count: { value: 0 },
        spot: { value: Array.from({ length: DARK.spots }, () => new THREE.Vector4()) },
        tint: { value: Array.from({ length: DARK.spots }, () => new THREE.Vector3()) },
      },
    });
    this.fullscreenMaterial = this.m;
  }

  precompile(r: THREE.WebGLRenderer) {
    return r.compileAsync(this.scene, this.camera);
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget, outputBuffer: THREE.WebGLRenderTarget) {
    const u = this.m.uniforms,
      z = this.zones?.current();
    u.level.value = z?.level ?? 0;
    u.tCur.value = inputBuffer.texture;
    if (z) {
      u.zMin.value.copy(z.def.zone.min).subScalar(DARK.edge);
      u.zMax.value.copy(z.def.zone.max).addScalar(DARK.edge);
      (u.inv.value as THREE.Matrix4).multiplyMatrices(this.view.projectionMatrix, this.view.matrixWorldInverse).invert();
      const list = [...this.zones!.flashes, ...z.spots].slice(0, DARK.spots);
      u.count.value = list.length;
      list.forEach((s, i) => {
        u.spot.value[i].set(s.p.x, s.p.y, s.p.z, s.r);
        u.tint.value[i].set(...s.c);
      });
    }
    renderer.setRenderTarget(this.renderToScreen ? null : outputBuffer);
    renderer.render(this.scene, this.camera);
  }
}

interface Zone {
  def: DarkDef;
  off: boolean;
  /** 0 hell … 1 dunkel */
  level: number;
  spots: DarkSpot[];
}

/** Schaltzustand und feste Lichtstellen aller Bereiche einer Map */
export class DarkZones {
  readonly zones: Zone[];
  /** Mündungsfeuer und Explosionen dieses Bildes */
  flashes: DarkSpot[] = [];

  constructor(darks: readonly DarkDef[], world: CollisionWorld) {
    this.zones = darks.map((def) => ({
      def,
      off: false,
      level: 0,
      spots: [...def.lamps.map((l): DarkSpot => ({ p: l.pos, r: DARK.lampR, c: [DARK.lamp[0] * DARK.lampK, DARK.lamp[1] * DARK.lampK, DARK.lamp[2] * DARK.lampK] })), ...openings(def, world)],
    }));
  }

  get active() {
    return this.zones.some((z) => z.level > 0);
  }
  /** Der dunkelste Bereich (es gibt je Map höchstens einen, der zählt) */
  current(): Zone | null {
    return this.zones.reduce<Zone | null>((a, z) => (z.level > (a?.level ?? 0) ? z : a), null);
  }
  update(dt: number) {
    for (const z of this.zones) z.level = z.off ? Math.min(1, z.level + dt / DARK.off) : Math.max(0, z.level - dt / DARK.on);
  }
  /** Wie dunkel ist es an dieser Stelle? 1 = Licht an … DARK.base */
  at(p: { x: number; y: number; z: number }): number {
    let k = 1;
    for (const { def, level, spots } of this.zones) {
      const { min, max } = def.zone;
      if (!level || p.x < min.x || p.x > max.x || p.y < min.y || p.y > max.y || p.z < min.z || p.z > max.z) continue;
      let f: number = DARK.base;
      for (const s of spots) {
        const t = ((p.x - s.p.x) ** 2 + (p.y - s.p.y) ** 2 + (p.z - s.p.z) ** 2) / (s.r * s.r);
        if (t < 9) f += (s.c[1] * (1 - THREE.MathUtils.smoothstep(t, 4, 9))) / (1 + 2.5 * t * t + t);
      }
      k = Math.min(k, 1 + (Math.min(1, f) - 1) * level);
    }
    return k;
  }
}

/** Wo Straßenlicht hereinfällt: durchgehende Lücken im Rand des Bereichs, je Lücke eine Lichtstelle */
export function openings(def: DarkDef, world: CollisionWorld): DarkSpot[] {
  const { min, max } = def.zone,
    out: DarkSpot[] = [];
  const free = (x: number, y: number, z: number, nx: number, nz: number) => world.lineOfSight({ x: x - nx, y, z: z - nz }, { x: x + nx * 0.9, y, z: z + nz * 0.9 });
  for (const y of [1.5, 5.6])
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a0 = nx ? min.z : min.x,
        a1 = nx ? max.z : max.x,
        c = nx ? (nx > 0 ? max.x : min.x) : nz > 0 ? max.z : min.z;
      let from: number | null = null;
      for (let a = a0 + 0.5; a <= a1 + 0.5; a += 0.5) {
        const open = a < a1 && (nx ? free(c, y, a, nx, 0) : free(a, y, c, 0, nz));
        if (open) from ??= a;
        else if (from !== null) {
          const w = a - from,
            n = Math.max(1, Math.round(w / 6));
          if (w >= 1)
            for (let k = 0; k < n; k++) {
              const s = from + ((k + 0.5) * w) / n;
              out.push({ p: nx ? { x: c, y, z: s } : { x: s, y, z: c }, r: Math.min(4.2, 1.6 + w / n / 2), c: [0.5, 0.55, 0.66] });
            }
          from = null;
        }
      }
    }
  return out;
}
