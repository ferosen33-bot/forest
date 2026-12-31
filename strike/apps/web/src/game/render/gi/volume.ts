import * as THREE from 'three';
import type { MapDef } from '@strike/shared';
import { track } from '../assets';
import { getJson } from '../download';
import { installLightTiles, readLightTiles, TILE_PARS, useLightTiles, type LightTiles } from './lightTiles';
import { installProbes, PROBE_APPLY, PROBE_PARS } from './probes';
import type { ProbePlan } from './probePlan';
import { FLASH_U } from '../stormFlash';
import { DayParts, type DayMix } from './day';
import { decodeGi, floorAt, fromFile, GI_CELL, GI_CELL_Y, GI_SOLID_W, giEval, giFloors, type GiData, type GiFile } from './format';

/** Kennzeichen in `resolution.y`: Das Raster folgt dem Gelände; der Boden steht als −(Höhe + 8) im vierten Block */
const TALL = 0.25,
  FLOOR_OFF = 8;

/**
 * Bindet das vorberechnete Lichtvolumen (siehe `format.ts`, `tools/gi/bake.ts`) in alle beleuchteten Materialien ein.
 * three.js reicht Lichtraster (`isLightProbeGrid`) an jedes Material der Szene weiter; hier werden nur die Shader-Teile
 * ausgetauscht: eigenes, kleineres Format (4 statt 7 Zugriffe), Punkte in Wänden zählen nicht mit, und das Raster
 * ersetzt das Umgebungslicht, statt sich dazu zu addieren. Spiegelungen des Himmels werden an derselben Stelle
 * gedämpft, damit in Räumen kein Himmel auf dem Boden glänzt.
 */

const PARS = /* glsl */ `
#if NUM_LIGHT_PROBE_GRIDS > 0
uniform highp sampler3D probesSH[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesMin[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesMax[ NUM_LIGHT_PROBE_GRIDS ];
uniform vec3 probesResolution[ NUM_LIGHT_PROBE_GRIDS ];
struct GiSample { vec3 e; vec3 dx; vec3 dy; vec3 dz; float inside; float open; };
#ifdef STANDARD
uniform vec4 uFlash; // Blitz: Richtung, Stärke (stormFlash.ts)
#endif
${PROBE_PARS}
#ifdef STANDARD
${TILE_PARS}
#endif
// Raster über Gelände: Höhe ab dessen Boden (giFloors); auf Maps ohne Gelände kostet das nichts
vec3 giLocal( vec3 pos, vec3 off ) {
  vec3 p = pos + off - probesMin[ 0 ];
  if ( fract( probesResolution[ 0 ].y ) > 0.1 ) {
    vec3 res = floor( probesResolution[ 0 ] );
    vec2 c = clamp( p.xz / ( probesMax[ 0 ].xz - probesMin[ 0 ].xz ) * res.xz, vec2( 0.5 ), res.xz - 0.5 );
    p.y += texture( probesSH[ 0 ], vec3( c.x / res.x, 0.5 / res.y, ( c.y + 1.0 ) / ( 4.0 * ( res.z + 2.0 ) ) + 0.75 ) ).a + ${FLOOR_OFF.toFixed(1)};
  }
  return p;
}
// welche zwei Spiegelaufnahmen hier gelten (freie Kanäle der Richtungsblöcke, 0 = keine)
vec2 giPickAt( vec3 pos, vec3 n ) {
  ivec3 res = ivec3( probesResolution[ 0 ] );
  ivec3 c = clamp( ivec3( floor( giLocal( pos, n * 0.5 ) / ( probesMax[ 0 ] - probesMin[ 0 ] ) * vec3( res ) ) ), ivec3( 0 ), res - 1 );
  int l = res.z + 2;
  return vec2( texelFetch( probesSH[ 0 ], ivec3( c.xy, c.z + 1 + l ), 0 ).w, texelFetch( probesSH[ 0 ], ivec3( c.xy, c.z + 1 + 2 * l ), 0 ).w );
}
// Raster: x → u, Höhe → v, z → w; vier Blöcke hintereinander in w (Mittel und drei Richtungen), je mit Randschicht
GiSample giFetch( vec3 pos, vec3 n ) {
  vec3 res = floor( probesResolution[ 0 ] );
  vec3 cell = ( probesMax[ 0 ] - probesMin[ 0 ] ) / res;
  vec3 g = giLocal( pos, n * 0.65 ) / cell;
  GiSample s;
  vec2 edge = min( g.xz, res.xz - g.xz );
  s.inside = clamp( min( edge.x, edge.y ) * 0.5, 0.0, 1.0 );
  g = clamp( g, vec3( 0.5 ), res - 0.5 );
  float layers = res.z + 2.0;
  vec3 uvw = vec3( g.xy / res.xy, ( g.z + 1.0 ) / ( 4.0 * layers ) );
  vec4 a = texture( probesSH[ 0 ], uvw );
  float iw = 1.0 / max( a.w, 1e-4 );
  s.e = max( a.rgb * iw, vec3( 1e-5 ) );
  s.dx = texture( probesSH[ 0 ], uvw + vec3( 0.0, 0.0, 0.25 ) ).rgb * iw;
  s.dy = texture( probesSH[ 0 ], uvw + vec3( 0.0, 0.0, 0.5 ) ).rgb * iw;
  vec4 z = texture( probesSH[ 0 ], uvw + vec3( 0.0, 0.0, 0.75 ) );
  s.dz = z.rgb * iw;
  s.open = clamp( z.a * iw, 0.0, 1.0 ); // unter freiem Himmel (setOpen)
  return s;
}
// Einstrahlung für eine Richtung (nichtlineares L1 nach Geomerics; gleiche Formel wie giEval)
vec3 giIrradiance( GiSample s, vec3 n ) {
  vec3 len = max( sqrt( s.dx * s.dx + s.dy * s.dy + s.dz * s.dz ), vec3( 1e-6 ) );
  vec3 r = min( len / s.e, vec3( 0.999 ) );
  vec3 q = clamp( 0.5 + 0.5 * ( s.dx * n.x + s.dy * n.y + s.dz * n.z ) / len, 0.0, 1.0 );
  vec3 p = 1.0 + 2.0 * r;
  vec3 a = ( 1.0 - r ) / ( 1.0 + r );
  return s.e * ( a + ( 1.0 - a ) * ( p + 1.0 ) * pow( q, p ) );
}
#endif
`;

let patched = false;

/** Tauscht die Shader-Bausteine einmalig aus. Szenen ohne Lichtvolumen verhalten sich wie vorher. */
export function installGiShaders() {
  if (patched) return;
  patched = true;
  installProbes();
  installLightTiles();
  (THREE.ShaderLib.physical.uniforms as Record<string, THREE.IUniform>).uFlash = FLASH_U;
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  const swap = (chunk: string, from: string | RegExp, to: string) => {
    const next = C[chunk].replace(from, to);
    // three.js hat den Baustein umgebaut: lieber laut scheitern als still falsch beleuchten
    if (next === C[chunk]) throw new Error(`Lichtvolumen: Shader-Baustein ${chunk} passt nicht mehr`);
    C[chunk] = next;
  };
  C.lightprobes_pars_fragment = PARS;
  // Zugriff einmal je Bildpunkt, vor allen Verbrauchern
  swap(
    'lights_fragment_begin',
    /#if NUM_LIGHT_PROBE_GRIDS > 0[\s\S]*?#endif\s*(?=#endif\s*#if defined\( RE_IndirectSpecular \))/,
    /* glsl */ `#if NUM_LIGHT_PROBE_GRIDS > 0
    vec3 giNormal = transformNormalByInverseViewMatrix( geometryNormal, viewMatrix );
    vec3 giPos = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
    GiSample gi = giFetch( giPos, giNormal );
    vec3 giE = giIrradiance( gi, giNormal );
    #ifdef STANDARD
      vec3 giFineK = giFine( giPos, transformNormalByInverseViewMatrix( nonPerturbedNormal, viewMatrix ) );
      giE *= giFineK;
      if ( uFlash.w > 0.0 ) giE += vec3( 0.66, 0.78, 1.0 ) * uFlash.w * gi.open * ( 0.7 + 2.3 * max( dot( giNormal, uFlash.xyz ), 0.0 ) );
    #endif
    #ifndef USE_ENVMAP
      irradiance += giE * gi.inside;
    #endif
  #endif
`,
  );
  swap(
    'lights_fragment_maps',
    'iblIrradiance += getIBLIrradiance( geometryNormal );',
    /* glsl */ `#if NUM_LIGHT_PROBE_GRIDS > 0
      iblIrradiance += mix( getIBLIrradiance( geometryNormal ), giE, gi.inside );
    #else
      iblIrradiance += getIBLIrradiance( geometryNormal );
    #endif`,
  );
  // Spiegelung: so weit abdunkeln, wie aus der Spiegelrichtung weniger Licht kommt als vom freien Himmel
  swap(
    'lights_fragment_maps',
    'radiance += iblRadiance;',
    /* glsl */ `#if NUM_LIGHT_PROBE_GRIDS > 0 && defined( RE_IndirectDiffuse ) && defined( ENVMAP_TYPE_PMREM )
      vec3 giR = reflect( - geometryViewDir, geometryNormal );
      vec3 giSky = getIBLIrradiance( giR );
      vec3 giRw = transformDirectionByInverseViewMatrix( giR, viewMatrix );
      vec3 giHere = giIrradiance( gi, giRw );
      const vec3 GI_LUM = vec3( 0.2126, 0.7152, 0.0722 );
      #ifdef STANDARD
        // in Ecken und unter Möbeln glänzt es auch weniger
        giHere *= mix( 1.0, min( dot( giFineK, GI_LUM ), 1.0 ), 0.6 );
      #endif
      float giOcc = min( dot( giHere, GI_LUM ) / max( dot( giSky, GI_LUM ), 1e-3 ), 1.0 );
      // was der Himmel nicht liefert, kommt aus der Umgebung – unscharf, in deren Farbe
      iblRadiance = mix( iblRadiance, iblRadiance * giOcc + giHere * RECIPROCAL_PI * ( 1.0 - giOcc ) * 0.6, gi.inside );
      #ifdef STANDARD
      vec2 giPick = giPickAt( giPos, giNormal );
      ${PROBE_APPLY}
      #endif
      #ifdef STANDARD
      iblRadiance += vec3( 0.66, 0.78, 1.0 ) * uFlash.w * gi.open * 0.5 * smoothstep( -0.1, 0.5, giRw.y );
      #endif
    #endif
    radiance += iblRadiance;`,
  );
}

const _down = new THREE.Color();

/** Lichtraster als Szenenobjekt: three.js erkennt es an `isLightProbeGrid` */
export class GiVolume extends THREE.Object3D {
  readonly isLight = true;
  readonly isLightProbeGrid = true;
  readonly priority = 0;
  readonly color = new THREE.Color(0xffffff);
  readonly intensity = 1;
  readonly boundingBox = new THREE.Box3();
  readonly resolution = new THREE.Vector3();
  readonly texture: THREE.Data3DTexture;
  /** übliche Helligkeit im Freien (oberes Fünftel der Punkte in Augenhöhe) */
  open: number;

  constructor(
    readonly data: GiData,
    /** feines Licht auf Wänden und Böden, falls die Datei es enthält */
    readonly tiles: LightTiles | null = null,
    /** Insel: Anteile, aus denen sich das Licht der Uhrzeit mischt (day.ts) */
    readonly day: DayParts | null = null,
  ) {
    super();
    this.name = 'gi';
    const { nx, ny, nz, min, valid, e, d } = data;
    this.resolution.set(nx, data.floor ? ny + TALL : ny, nz);
    this.boundingBox.min.set(...min);
    this.boundingBox.max.set(min[0] + nx * GI_CELL, min[1] + ny * GI_CELL_Y, min[2] + nz * GI_CELL);
    const layers = nz + 2;
    const px = new Uint16Array(nx * ny * layers * 4 * 4);
    const half = THREE.DataUtils.toHalfFloat;
    for (let l = 0; l < layers; l++) {
      const z = Math.min(nz - 1, Math.max(0, l - 1));
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const i = (y * nz + z) * nx + x;
          const w = valid[i] ? 1 : GI_SOLID_W;
          const o = ((l * ny + y) * nx + x) * 4;
          const step = layers * ny * nx * 4;
          for (let c = 0; c < 3; c++) {
            const v = e[c][i] * w;
            px[o + c] = half(v);
            px[o + step + c] = half(d[0][c][i] * v);
            px[o + 2 * step + c] = half(d[1][c][i] * v);
            px[o + 3 * step + c] = half(d[2][c][i] * v);
          }
          px[o + 3] = half(w);
          if (data.floor) px[o + 3 * step + 3] = half(-data.floor[z * nx + x] - FLOOR_OFF);
        }
    }
    const t = new THREE.Data3DTexture(px, nx, ny, layers * 4);
    t.format = THREE.RGBAFormat;
    t.type = THREE.HalfFloatType;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.unpackAlignment = 2;
    t.needsUpdate = true;
    this.texture = t;
    const lum: number[] = [];
    for (let i = nx * nz; i < 2 * nx * nz; i++) if (valid[i]) lum.push(e[0][i] * 0.2126 + e[1][i] * 0.7152 + e[2][i] * 0.0722);
    lum.sort((a, b) => a - b);
    this.open = lum[Math.floor(lum.length * 0.8)] || 1;
  }

  /** Trägt ein, welche Spiegelaufnahmen wo gelten (freie Kanäle der Richtungsblöcke) */
  setProbes(plan: ProbePlan | null) {
    const { nx, ny, nz } = this.data,
      layers = nz + 2,
      px = this.texture.image.data as Uint16Array,
      half = THREE.DataUtils.toHalfFloat,
      step = layers * ny * nx * 4;
    for (let l = 0; l < layers; l++) {
      const z = Math.min(nz - 1, Math.max(0, l - 1));
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const i = (y * nz + z) * nx + x,
            o = ((l * ny + y) * nx + x) * 4 + 3;
          px[o + step] = half(plan?.a[i] ?? 0);
          px[o + 2 * step] = half(plan?.b[i] ?? 0);
        }
    }
    this.texture.needsUpdate = true;
  }

  /** Trägt ein, wo freier Himmel ist (freier Kanal des dritten Richtungsblocks): dort erhellt ein Blitz die Karte */
  setOpen(roof: (x: number, z: number) => number) {
    if (this.data.floor) throw new Error('freier Himmel und Gelände teilen sich einen Kanal');
    const { nx, ny, nz, min, valid } = this.data,
      layers = nz + 2,
      px = this.texture.image.data as Uint16Array,
      step = layers * ny * nx * 4;
    for (let z = 0; z < nz; z++)
      for (let x = 0; x < nx; x++) {
        // weicher Übergang an Türen: Anteil freier Stellen ringsum
        const h: number[] = [];
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) h.push(roof(min[0] + (x + 0.5 + i * 0.7) * GI_CELL, min[2] + (z + 0.5 + j * 0.7) * GI_CELL));
        for (let y = 0; y < ny; y++) {
          const top = min[1] + (y + 0.5) * GI_CELL_Y + 0.25;
          const v = h.filter((q) => q < top).length / h.length,
            w = valid[(y * nz + z) * nx + x] ? 1 : GI_SOLID_W;
          for (const l of z === 0 ? [0, 1] : z === nz - 1 ? [nz, nz + 1] : [z + 1]) px[((l * ny + y) * nx + x) * 4 + 3 + 3 * step] = THREE.DataUtils.toHalfFloat(v * w);
        }
      }
    this.texture.needsUpdate = true;
  }

  private at0 = 0;
  /**
   * Licht der Uhrzeit nachführen: `share` = Anteil des Rasters in diesem Bild, 1 = alles auf einmal (Laden, Zeitsprung).
   * Geändert werden nur die neu gemischten Scheiben, auch auf der Grafikkarte.
   */
  setDay(m: DayMix, share: number, r: THREE.WebGLRenderer) {
    const day = this.day;
    if (!day) return;
    const { nx, ny, nz } = this.data,
      px = this.texture.image.data as Uint16Array,
      half = THREE.DataUtils.toHalfFloat;
    this.open = Math.max(1e-3, day.open(m));
    const tex = (r.properties.get(this.texture) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (share >= 1 || !tex) {
      day.mix(m, 0, nz, px, half);
      this.texture.needsUpdate = true;
      return;
    }
    const z0 = this.at0,
      z1 = Math.min(nz, z0 + Math.max(1, Math.ceil(nz * share)));
    this.at0 = z1 >= nz ? 0 : z1;
    day.mix(m, z0, z1, px, half);
    const gl = r.getContext() as WebGL2RenderingContext,
      layers = nz + 2,
      l0 = z0 === 0 ? 0 : z0 + 1,
      l1 = z1 === nz ? nz + 2 : z1 + 1,
      one = nx * ny * 4;
    r.state.activeTexture(gl.TEXTURE0);
    r.state.bindTexture(gl.TEXTURE_3D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
    for (let k = 0; k < 4; k++) gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, k * layers + l0, nx, ny, l1 - l0, gl.RGBA, gl.HALF_FLOAT, px.subarray((k * layers + l0) * one, (k * layers + l1) * one));
    r.state.unbindTexture();
  }

  /** Dasselbe Licht für eine zweite Szene (Waffe in der Hand) */
  share(): THREE.Object3D {
    const o = new THREE.Object3D();
    return Object.assign(o, { isLight: true, isLightProbeGrid: true, priority: 0, color: this.color, intensity: 1, boundingBox: this.boundingBox, resolution: this.resolution, texture: this.texture });
  }

  /** Einstrahlung an einer Stelle für eine Richtung (für die Waffe in der Hand und die Anpassung der Helligkeit) */
  at(p: { x: number; y: number; z: number }, n: [number, number, number], out: THREE.Color): THREE.Color {
    const g = this.data,
      b = this.boundingBox;
    const cx = GI_CELL,
      cy = GI_CELL_Y;
    const gx = (p.x - b.min.x) / cx - 0.5,
      gz = (p.z - b.min.z) / cx - 0.5,
      gy = Math.min(g.ny - 1, Math.max(0, (p.y - b.min.y - floorAt(g, gx, gz)) / cy - 0.5));
    const x0 = Math.floor(gx),
      y0 = Math.floor(gy),
      z0 = Math.floor(gz);
    const rgb = [0, 0, 0];
    let W = 0;
    for (let k = 0; k < 8; k++) {
      const x = Math.min(g.nx - 1, Math.max(0, x0 + (k & 1))),
        y = Math.min(g.ny - 1, y0 + ((k >> 1) & 1)),
        z = Math.min(g.nz - 1, Math.max(0, z0 + (k >> 2)));
      const i = (y * g.nz + z) * g.nx + x;
      const w = Math.abs(k & 1 ? gx - x0 : 1 - gx + x0) * Math.abs((k >> 1) & 1 ? gy - y0 : 1 - gy + y0) * Math.abs(k >> 2 ? gz - z0 : 1 - gz + z0) * (g.valid[i] ? 1 : GI_SOLID_W);
      if (w <= 0) continue;
      W += w;
      for (let c = 0; c < 3; c++) rgb[c] += w * giEval(g.e[c][i], [g.d[0][c][i], g.d[1][c][i], g.d[2][c][i]], n);
    }
    return W > 0 ? out.setRGB(rgb[0] / W, rgb[1] / W, rgb[2] / W) : out.setRGB(0, 0, 0);
  }

  /** Helligkeit an einer Stelle im Verhältnis zum Freien; `tint` = Farbton des Lichts dort (Helligkeit 1) */
  level(p: { x: number; y: number; z: number }, tint: THREE.Color): number {
    this.at(p, [0, 1, 0], tint).add(this.at(p, [0, -1, 0], _down));
    const y = tint.r * 0.2126 + tint.g * 0.7152 + tint.b * 0.0722;
    tint.multiplyScalar(1 / Math.max(1e-4, y));
    return y / 2 / this.open;
  }

  /** Schaltet das feine Licht dieser Map ein (gilt für alle Materialien) */
  useTiles() {
    useLightTiles(this.tiles);
  }

  override dispose() {
    this.texture.dispose();
  }
}

const giPath = (map: MapDef) => `gi/${map.id}.json`;
const giFile = (path: string) => getJson<GiFile>(path);
let early: { path: string; file: Promise<GiFile> } | null = null;
/** Holt die Lichtdatei schon im Menü; `loadGi` übernimmt sie */
export function prefetchGi(map: MapDef) {
  const path = giPath(map);
  if (early?.path === path) return;
  early = { path, file: giFile(path) };
  early.file.catch(() => early?.path === path && (early = null)); // beim Start neu versuchen
}

/** Lädt das Lichtvolumen einer Map */
export function loadGi(map: MapDef): Promise<GiVolume> {
  const path = giPath(map), file = early?.path === path ? early.file : giFile(path);
  early = null;
  return track(
    file
      .then(async (f) => {
        const day = f.parts ? new DayParts(f, map.bounds) : null,
          g = day?.data ?? decodeGi(fromFile(f));
        g.floor = giFloors(map);
        // fehlt das feine Licht oder ist es beschädigt, bleibt das Volumen allein
        return new GiVolume(g, await readLightTiles(f, g).catch(() => null), day);
      }),
    path,
  );
}
