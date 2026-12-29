import * as THREE from 'three';
import { Pass } from 'postprocessing';
import type { DarkSpot } from './darkPass';

/**
 * SPERRSTUNDE: Stromausfall über der ganzen Karte.
 *
 * Das Licht der Karten ist vorberechnet. Statt eines zweiten Satzes Lichtdaten nimmt dieser Durchgang dem fertigen
 * HDR-Bild das Licht wieder weg und schätzt aus dem Rest die Farbe der Oberfläche. Darauf setzt er, was im Dunkeln
 * wirklich leuchtet: Mond, Taschenlampen (Kegel samt Strahl im Dunst), Zug, Leuchten an den Behältern, Mündungsfeuer.
 * Dadurch kostet eine Taschenlampe keine neue Übersetzung der Shader und kein Schattenbild. Läuft nur im Stromausfall.
 */
export const BLACKOUT = {
  spots: 24,
  cones: 8,
  beams: 6,
  /** Rest des vorberechneten Lichts */
  base: 0.058,
  /** Taschenlampe: Reichweite (m), Kegel innen/außen (halber Winkel, Grad), Farbe */
  reach: 30,
  inner: 9,
  outer: 23,
  torch: [1.0, 0.95, 0.86] as const,
} as const;

/** Lichtkegel: Quelle, Richtung (Länge 1), Reichweite, Farbe × Stärke, Kosinus innen/außen; `halo` = blendet beim Hineinsehen */
export interface Cone {
  p: THREE.Vector3;
  d: THREE.Vector3;
  r: number;
  c: readonly [number, number, number];
  inner: number;
  outer: number;
  halo: number;
}

/** Senkrechter Lichtstrahl über Beute, Abwurf und Alarm */
export interface Beam {
  x: number;
  z: number;
  y0: number;
  y1: number;
  c: readonly [number, number, number];
}

/** Mondlicht: gewöhnlich, Blutmond */
export const MOON = { plain: [0.082, 0.102, 0.146], blood: [0.19, 0.066, 0.058] } as const;

const vert = /* glsl */ `out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 1.0, 1.0 ); }`;
const frag = (steps: number) => /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tCur;
uniform highp sampler2D tDepth;
uniform mat4 inv;
uniform vec3 eye;
uniform float level;
uniform float sight;
uniform float aspect;
uniform float seed;
uniform int nSpot;
uniform int nCone;
uniform vec4 spot[ ${BLACKOUT.spots} ];
uniform vec3 tint[ ${BLACKOUT.spots} ];
uniform vec4 cPos[ ${BLACKOUT.cones} ];
uniform vec4 cDir[ ${BLACKOUT.cones} ];
uniform vec4 cCol[ ${BLACKOUT.cones} ];
uniform vec4 halo[ ${BLACKOUT.cones} ];
uniform vec3 keepMin;
uniform vec3 keepMax;
// Fahrt durch den Tunnel: x der Mündung, Mitte (z), Vorschub der Lampen (m), 1 = man fährt mit
uniform vec4 tunnel;
uniform vec3 moonlight;
// Nebelnacht: Dichte je Meter
uniform float mist;
uniform int nBeam;
uniform vec4 beam[ ${BLACKOUT.beams} ];
uniform vec3 beamC[ ${BLACKOUT.beams} ];

float cone( int i, vec3 q, out vec3 toL ) {
  vec3 v = q - cPos[ i ].xyz;
  float l = length( v );
  toL = - v / max( l, 1e-3 );
  float c = dot( - toL, cDir[ i ].xyz );
  float edge = smoothstep( cDir[ i ].w, cCol[ i ].w, c );
  // heller Kern, weicher Rand
  float k = edge * ( 0.35 + 0.65 * smoothstep( cCol[ i ].w - 0.004, 1.0, c ) );
  return k * ( 1.0 - smoothstep( cPos[ i ].w * 0.72, cPos[ i ].w, l ) ) / ( 1.0 + l * l * 0.009 );
}

void main() {
  vec4 src = texture( tCur, vUv );
  float d = texture( tDepth, vUv ).r;
  bool sky = d >= 0.99999;
  vec4 h = inv * vec4( vec3( vUv, min( d, 0.99998 ) ) * 2.0 - 1.0, 1.0 );
  vec3 p = h.xyz / h.w;
  float lum = dot( src.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  // Farbe der Oberfläche ohne ihr altes Licht: Farbton behalten, Helligkeit stauchen
  vec3 alb = src.rgb / ( lum + 1e-4 ) * pow( lum + 1e-4, 0.33 ) * 0.37;
  // was selbst geleuchtet hat (Reklame, Fenster), ist ohne Strom mattes Glas
  float lit = smoothstep( 0.35, 1.1, max( src.r, max( src.g, src.b ) ) );
  alb = mix( alb, vec3( dot( alb, vec3( 0.3, 0.6, 0.1 ) ) ) * 0.55, lit * 0.8 );
  vec3 col;
  float inside = 0.0;
  if ( sky ) {
    col = mix( vec3( lum ), src.rgb, 0.4 ) * vec3( 0.36, 0.44, 0.62 ) + vec3( 0.0022, 0.0032, 0.0062 );
    col += alb * sight * 0.05;
  } else {
    vec3 n = normalize( cross( dFdx( p ), dFdy( p ) ) );
    if ( dot( n, eye - p ) < 0.0 ) n = - n;
    // Leuchtendes (Schilder, Lampen) geht ganz aus
    col = src.rgb * ${BLACKOUT.base} * ( 1.0 - 0.85 * lit ) / ( 1.0 + 5.0 * lum * lum );
    // Mond: von schräg oben, damit Flächen und Kanten zu unterscheiden bleiben
    float moon = 0.35 + 0.65 * max( 0.0, dot( n, normalize( vec3( 0.42, 0.8, 0.36 ) ) ) );
    col += alb * moonlight * moon;
    // Infizierte sehen im Dunkeln
    float far = 1.0 / ( 1.0 + dot( p - eye, p - eye ) * 0.0009 );
    vec3 grey = mix( vec3( dot( alb, vec3( 0.3, 0.6, 0.1 ) ) ), alb, 0.35 );
    col += grey * sight * vec3( 0.62, 0.40, 0.34 ) * ( 0.45 + 0.55 * moon ) * far;
    vec3 light = vec3( 0.0 );
    float near = 0.0;
    for ( int i = 0; i < nSpot; i ++ ) {
      vec3 q = p - spot[ i ].xyz;
      float t = dot( q, q ) / ( spot[ i ].w * spot[ i ].w );
      if ( t > 9.0 ) continue;
      float nl = 0.35 + 0.65 * max( 0.0, dot( n, - q ) / max( 1e-3, length( q ) ) );
      light += tint[ i ] * nl * ( 1.0 / ( 1.0 + 2.5 * t * t + t ) ) * ( 1.0 - smoothstep( 4.0, 9.0, t ) );
      near = max( near, 1.0 - smoothstep( 0.05, 0.12, length( q ) ) );
    }
    for ( int i = 0; i < nCone; i ++ ) {
      vec3 toL;
      float k = cone( i, p, toL );
      if ( k <= 0.0 ) continue;
      light += cCol[ i ].rgb * k * ( 0.22 + 0.78 * max( 0.0, dot( n, toL ) ) );
    }
    col += alb * light;
    // im Zug brennt Licht
    vec3 in0 = step( keepMin, p ) * step( p, keepMax );
    col = mix( col, src.rgb, near );
    inside = in0.x * in0.y * in0.z;
    // … und zwar sein eigenes, nicht das der Leuchtreklame, unter der er gerade steht
    col = mix( col, mix( vec3( lum ), src.rgb, 0.6 ) * 1.3 + alb * vec3( 0.5, 0.45, 0.36 ), inside );
  }
  if ( tunnel.w > 0.0 && inside < 0.5 && ( eye.x < tunnel.x || p.x < tunnel.x - 0.3 ) ) {
    vec3 r = normalize( p - eye );
    float tz = ( tunnel.y + ( r.z > 0.0 ? 2.4 : - 2.4 ) - eye.z ) / ( abs( r.z ) < 1e-3 ? 1e-3 : r.z );
    float ty = ( ( r.y > 0.0 ? 4.3 : 0.0 ) - eye.y ) / ( abs( r.y ) < 1e-3 ? 1e-3 : r.y );
    float t = min( min( tz, ty ), 26.0 );
    vec3 q = eye + r * t;
    float lx = mod( q.x + tunnel.z, 9.0 ) - 4.5;
    float side = step( tz, ty );
    float dim = 1.0 / ( 1.0 + t * t * 0.01 );
    // Betonringe, Kabel und alle neun Meter eine Leuchte
    float ring = 1.0 - 0.25 / ( 1.0 + t * t * 0.02 ) + 0.25 / ( 1.0 + t * t * 0.02 ) * smoothstep( 0.04, 0.09, abs( mod( q.x + tunnel.z, 1.5 ) - 0.75 ) );
    float wire = 1.0 - 0.6 * side * ( 1.0 - smoothstep( 0.03, 0.05, abs( q.y - 1.35 ) ) );
    col = ( vec3( 0.010, 0.010, 0.012 ) + vec3( 0.20, 0.155, 0.095 ) * exp( - lx * lx * 0.22 ) / ( 1.0 + 0.9 * ( q.y - 2.9 ) * ( q.y - 2.9 ) ) ) * ring * wire * dim;
    col += side * smoothstep( 0.46, 0.4, abs( lx ) ) * smoothstep( 0.07, 0.05, abs( q.y - 2.9 ) ) * vec3( 2.6, 2.0, 1.2 ) * dim;
  }
  // Nebel: verschluckt die Ferne, im Zug nicht
  if ( mist > 0.0 && inside < 0.5 && tunnel.w < 0.5 ) col = mix( vec3( 0.017, 0.021, 0.027 ) * ( 1.0 + 1.6 * sight ), col, exp( - ( sky ? 60.0 : length( p - eye ) ) * mist * ( 1.0 - 0.35 * sight ) ) );
  // Strahlen: Abstand des Sehstrahls von der Senkrechten
  vec3 view = normalize( p - eye );
  float seen = sky ? 1e4 : length( p - eye );
  float flat2 = max( 1e-4, dot( view.xz, view.xz ) );
  for ( int i = 0; i < nBeam; i ++ ) {
    vec2 o = beam[ i ].xy - eye.xz;
    float t = dot( o, view.xz ) / flat2;
    if ( t < 0.0 || t > seen + 0.25 ) continue;
    vec3 q = eye + view * t;
    float off = length( q.xz - beam[ i ].xy ), up = ( q.y - beam[ i ].z ) / ( beam[ i ].w - beam[ i ].z );
    if ( up < -0.02 || up > 1.0 ) continue;
    // aus der Ferne nie dünner als ein paar Bildpunkte
    float w = 0.09 + t * 0.0016;
    col += beamC[ i ] * ( exp( - off * off / ( w * w ) ) * 0.55 + exp( - off * off / ( w * w * 14.0 ) ) * 0.09 ) * pow( 1.0 - max( 0.0, up ), 1.4 ) / ( 1.0 + t * 0.012 );
  }
  // Dunst im Lichtkegel
  ${
    steps
      ? `vec3 ray = p - eye;
  float len = min( length( ray ), 26.0 );
  ray = normalize( ray );
  float j = fract( 52.9829189 * fract( dot( gl_FragCoord.xy + seed, vec2( 0.06711056, 0.00583715 ) ) ) );
  vec3 haze = vec3( 0.0 );
  for ( int s = 0; s < ${steps}; s ++ ) {
    float t = len * ( float( s ) + j ) / ${steps.toFixed(1)};
    vec3 q = eye + ray * t, toL;
    for ( int i = 0; i < nCone; i ++ ) haze += cCol[ i ].rgb * cone( i, q, toL );
  }
  col += haze * len * ${(0.0035 / steps).toFixed(6)} * ( 1.0 - 0.6 * sight ) * ( 1.0 + 45.0 * mist );`
      : ''
  }
  // Blendung: wer in eine Lampe schaut, sieht sie als Stern
  for ( int i = 0; i < nCone; i ++ ) {
    if ( halo[ i ].w <= 0.0 ) continue;
    vec2 q = ( vUv - halo[ i ].xy ) * vec2( aspect, 1.0 );
    float r = halo[ i ].z, l2 = dot( q, q );
    float star = r * r * 0.05 / ( abs( q.x * q.y ) * 6.0 + l2 + r * r * 0.02 );
    col += cCol[ i ].rgb * halo[ i ].w * ( r * r / ( l2 + r * r * 0.06 ) * 0.12 + star ) * ( 1.0 - smoothstep( r * 3.0, r * 9.0, sqrt( l2 ) ) );
  }
  outColor = vec4( mix( src.rgb, col, level ), src.a );
}`;

const _v = new THREE.Vector3();

/** Zustand des Stromausfalls: füllt curfewFx.ts bzw. Game je Bild */
export class Blackout {
  /** 0 = Strom da … 1 = dunkel */
  level = 0;
  /** Nachtsicht der Infizierten 0…1 */
  sight = 0;
  spots: DarkSpot[] = [];
  cones: Cone[] = [];
  /** Innenraum des Zuges (behält sein Licht) */
  readonly keep = new THREE.Box3();
  /** Tunnel hinter dem Portal: x der Mündung, Mitte (z), Vorschub der Lampen (m), 1 = man fährt mit */
  readonly tunnel = new THREE.Vector4();
  beams: Beam[] = [];
  readonly moon = new THREE.Vector3(...MOON.plain);
  /** Nebelnacht: Dichte je Meter */
  mist = 0;

  /** Licht an einer Stelle, 1 = wie am hellen Tag; für Waffe und Arme, die der Durchgang nicht erreicht */
  at(p: THREE.Vector3, torch: boolean): number {
    if (!this.level) return 1;
    let f = 0.14 + this.sight * 0.35 + (torch ? 0.2 : 0);
    for (const s of this.spots) {
      const t = ((p.x - s.p.x) ** 2 + (p.y - s.p.y) ** 2 + (p.z - s.p.z) ** 2) / (s.r * s.r);
      if (t < 9) f += (s.c[1] * (1 - THREE.MathUtils.smoothstep(t, 4, 9))) / (1 + 2.5 * t * t + t);
    }
    if (this.keep.containsPoint(p)) f = 0.9;
    return 1 + (Math.min(1, f) - 1) * this.level;
  }
}

export class BlackoutPass extends Pass {
  state: Blackout | null = null;
  private readonly m: THREE.ShaderMaterial;
  private frame = 0;

  constructor(
    depth: THREE.Texture,
    private readonly view: THREE.PerspectiveCamera,
    effects: 'low' | 'medium' | 'high',
  ) {
    super('BlackoutPass');
    this.needsSwap = true;
    const list = <T>(n: number, f: () => T) => ({ value: Array.from({ length: n }, f) });
    this.m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: vert,
      fragmentShader: frag(effects === 'high' ? 8 : effects === 'medium' ? 5 : 0),
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.NoBlending,
      uniforms: {
        tCur: { value: null },
        tDepth: { value: depth },
        inv: { value: new THREE.Matrix4() },
        eye: { value: new THREE.Vector3() },
        level: { value: 0 },
        sight: { value: 0 },
        aspect: { value: 1 },
        seed: { value: 0 },
        nSpot: { value: 0 },
        nCone: { value: 0 },
        spot: list(BLACKOUT.spots, () => new THREE.Vector4()),
        tint: list(BLACKOUT.spots, () => new THREE.Vector3()),
        cPos: list(BLACKOUT.cones, () => new THREE.Vector4()),
        cDir: list(BLACKOUT.cones, () => new THREE.Vector4()),
        cCol: list(BLACKOUT.cones, () => new THREE.Vector4()),
        halo: list(BLACKOUT.cones, () => new THREE.Vector4()),
        keepMin: { value: new THREE.Vector3() },
        keepMax: { value: new THREE.Vector3() },
        tunnel: { value: new THREE.Vector4() },
        moonlight: { value: new THREE.Vector3(...MOON.plain) },
        mist: { value: 0 },
        nBeam: { value: 0 },
        beam: list(BLACKOUT.beams, () => new THREE.Vector4()),
        beamC: list(BLACKOUT.beams, () => new THREE.Vector3()),
      },
    });
    this.fullscreenMaterial = this.m;
  }

  precompile(r: THREE.WebGLRenderer) {
    return r.compileAsync(this.scene, this.camera);
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget, outputBuffer: THREE.WebGLRenderTarget) {
    const u = this.m.uniforms,
      s = this.state;
    u.tCur.value = inputBuffer.texture;
    u.level.value = s?.level ?? 0;
    if (s) {
      const cam = this.view;
      (u.inv.value as THREE.Matrix4).multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
      u.eye.value.setFromMatrixPosition(cam.matrixWorld);
      u.sight.value = s.sight;
      u.aspect.value = cam.aspect;
      u.seed.value = (this.frame = (this.frame + 1) % 16) * 5.588238;
      const eye = u.eye.value as THREE.Vector3;
      // die nächsten zuerst: Mehr als `spots` Lichter sieht man an keiner Stelle zugleich
      const near = s.spots.length > BLACKOUT.spots ? [...s.spots].sort((a, b) => dist2(a.p, eye) - dist2(b.p, eye)) : s.spots;
      u.nSpot.value = Math.min(BLACKOUT.spots, near.length);
      for (let i = 0; i < u.nSpot.value; i++) {
        u.spot.value[i].set(near[i].p.x, near[i].p.y, near[i].p.z, near[i].r);
        u.tint.value[i].set(...near[i].c);
      }
      u.nCone.value = Math.min(BLACKOUT.cones, s.cones.length);
      for (let i = 0; i < u.nCone.value; i++) {
        const c = s.cones[i];
        u.cPos.value[i].set(c.p.x, c.p.y, c.p.z, c.r);
        u.cDir.value[i].set(c.d.x, c.d.y, c.d.z, c.outer);
        u.cCol.value[i].set(c.c[0], c.c[1], c.c[2], c.inner);
        const q = _v.copy(c.p).project(cam);
        u.halo.value[i].set(q.x * 0.5 + 0.5, q.y * 0.5 + 0.5, 0.045 / Math.max(0.6, eye.distanceTo(c.p) * 0.16), q.z < 1 ? c.halo : 0);
      }
      u.keepMin.value.copy(s.keep.min);
      u.keepMax.value.copy(s.keep.max);
      u.tunnel.value.copy(s.tunnel);
      u.moonlight.value.copy(s.moon);
      u.mist.value = s.mist;
      u.nBeam.value = Math.min(BLACKOUT.beams, s.beams.length);
      for (let i = 0; i < u.nBeam.value; i++) {
        const q = s.beams[i];
        u.beam.value[i].set(q.x, q.z, q.y0, q.y1);
        u.beamC.value[i].set(...q.c);
      }
    }
    renderer.setRenderTarget(this.renderToScreen ? null : outputBuffer);
    renderer.render(this.scene, this.camera);
  }
}

const dist2 = (a: { x: number; y: number; z: number }, b: THREE.Vector3) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;

/** Verlauf des Stromausfalls (Sekunden seit Beginn): flackert zweimal, dann aus */
export function blackoutLevel(t: number): number {
  if (t <= 0) return 0;
  if (t < 0.1) return 0.85;
  if (t < 0.24) return 0.15;
  if (t < 0.4) return 0.95;
  if (t < 0.62) return 0.3 + 0.25 * Math.sin(t * 90);
  return Math.min(1, 0.8 + (t - 0.62) * 0.5);
}
