import * as THREE from 'three';
import { fromText } from '../bytes';
import { GI_CELL_Y, type GiData, type GiFile } from './format';
import { decodeTable, TILE, TILE_FRONT, TILE_LAYER, TILE_NEAR, TILE_PITCH, TILE_TEX, tileDim, type TileTable } from './tiles';

/**
 * Feines Licht der Wände und Böden (Format und Begründung: `tiles.ts`) auf der Grafikkarte.
 *
 * Alles steckt in einer Array-Textur: vorne die Tabelle (Kachelnummer und Tiefe je Zelle und Richtung), dahinter die
 * Kacheln. Das kostet je Bildpunkt drei Zugriffe und genau eine Textureinheit – mehr ist bei 16 garantierten nicht frei.
 */

/** Ein Texturobjekt für alle Materialien; der Inhalt wechselt je Map */
const shared = new THREE.DataArrayTexture(new Uint8Array(4), 1, 1, 1);
shared.name = 'lightTiles';
shared.format = THREE.RGBAFormat;
shared.type = THREE.UnsignedByteType;
shared.minFilter = shared.magFilter = THREE.LinearFilter;
shared.generateMipmaps = false;
shared.needsUpdate = true;

let installed = false;
/** Meldet die Textur bei allen Standard-Materialien an (vor dem ersten Übersetzen aufrufen) */
export function installLightTiles() {
  if (installed) return;
  installed = true;
  const template = { isTexture: true, clone: () => shared };
  (THREE.ShaderLib.physical.uniforms as Record<string, THREE.IUniform>).lightTiles = { value: template };
}

const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));

export const TILE_PARS = /* glsl */ `
uniform highp sampler2DArray lightTiles;
// Verhältnis des wirklichen Lichts zum groben Lichtvolumen; n = Fläche ohne Oberflächenrelief
vec3 giFine( vec3 pos, vec3 n ) {
  vec3 an = abs( n );
  int axis = an.x > an.y && an.x > an.z ? 0 : an.y > an.z ? 1 : 2;
  // Auswahl über Masken: veränderliche Indizes in Vektoren übersetzen manche Windows-Treiber sehr langsam
  vec3 m = axis == 0 ? vec3( 1.0, 0.0, 0.0 ) : axis == 1 ? vec3( 0.0, 1.0, 0.0 ) : vec3( 0.0, 0.0, 1.0 );
  float straight = smoothstep( 0.9, 0.97, dot( an, m ) ), facing = dot( n, m );
  ivec4 info = ivec4( texelFetch( lightTiles, ivec3( 0 ), 0 ) * 255.0 + 0.5 );
  if ( straight <= 0.0 || info.x == 0 ) return vec3( 1.0 );
  vec3 q = ( pos - probesMin[ 0 ] ) / ${f(TILE)};
  q += m * sign( facing ) * ${f(TILE_FRONT / TILE)};
  ivec3 c = ivec3( floor( q ) );
  if ( any( lessThan( c, ivec3( 0 ) ) ) || any( greaterThanEqual( c, info.xyz ) ) ) return vec3( 1.0 );
  vec3 fr = q - vec3( c );
  float deep = dot( fr, m );
  int e = ( ( ( c.y * info.z + c.z ) * info.x + c.x ) * 6 + axis * 2 + ( facing > 0.0 ? 1 : 0 ) ) * 2 + 2;
  float best = ${f(TILE_NEAR)};
  int tile = 0;
  for ( int k = 0; k < 2; k ++ ) {
    int i = e + k;
    vec4 t = texelFetch( lightTiles, ivec3( i & ${TILE_LAYER - 1}, ( i >> 8 ) & ${TILE_LAYER - 1}, i >> 16 ), 0 );
    int id = int( t.x * 255.0 + 0.5 ) + int( t.y * 255.0 + 0.5 ) * 256;
    float d = abs( deep - ( t.z * 255.0 / 127.0 - 0.5 ) ) * ${f(TILE)};
    if ( id > 0 && d < best ) { best = d; tile = id; }
  }
  if ( tile == 0 ) return vec3( 1.0 );
  vec2 uv = axis == 0 ? fr.zy : axis == 1 ? fr.xz : fr.xy;
  tile --;
  vec2 at = vec2( float( tile & ${TILE_LAYER / TILE_PITCH - 1} ), float( ( tile >> 4 ) & ${TILE_LAYER / TILE_PITCH - 1} ) );
  uv = ( at * ${f(TILE_PITCH)} + 1.0 + uv * ${f(TILE_TEX)} ) / ${f(TILE_LAYER)};
  vec3 r = min( texture( lightTiles, vec3( uv, float( info.w + ( tile >> 8 ) ) ) ).rgb, vec3( 0.96 ) );
  return mix( vec3( 1.0 ), r / ( 1.0 - r ), straight * smoothstep( ${f(TILE_NEAR)}, ${f(TILE_NEAR / 2)}, best ) );
}
`;

/** Tabelle und Kacheln als Bilddaten der Array-Textur */
export function layoutTiles(t: TileTable, rgba: Uint8Array | Uint8ClampedArray): { data: Uint8Array; layers: number } {
  const N = TILE_LAYER * TILE_LAYER,
    front = Math.ceil((t.tile.length + 2) / N),
    layers = front + rgba.length / 4 / N;
  const data = new Uint8Array(layers * N * 4);
  data.set([t.dim[0], t.dim[1], t.dim[2], front]);
  for (let i = 0; i < t.tile.length; i++) {
    if (!t.tile[i]) continue;
    const o = (i + 2) * 4;
    data[o] = t.tile[i] & 255;
    data[o + 1] = t.tile[i] >> 8;
    data[o + 2] = Math.round((t.depth[i] + 0.5) * 127);
  }
  data.set(rgba, front * N * 4);
  return { data, layers };
}

/** Bild mit allen Kacheln (untereinander, 256 breit) entpacken; in Stücken, weil Browser sehr hohe Flächen ablehnen */
async function decodeImage(jpeg: Uint8Array): Promise<Uint8Array> {
  const bmp = await createImageBitmap(new Blob([jpeg as BlobPart], { type: 'image/jpeg' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const out = new Uint8Array(bmp.width * bmp.height * 4),
    c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = Math.min(bmp.height, 4096);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  for (let y = 0; y < bmp.height; y += c.height) {
    const h = Math.min(c.height, bmp.height - y);
    ctx.drawImage(bmp, 0, y, bmp.width, h, 0, 0, bmp.width, h);
    out.set(ctx.getImageData(0, 0, bmp.width, h).data, y * bmp.width * 4);
  }
  bmp.close();
  return out;
}

export interface LightTiles {
  data: Uint8Array;
  layers: number;
}

/** Liest die Kacheln einer Map; null, wenn keine dabei sind oder sie zu einem anderen Stand gehören */
export async function readLightTiles(file: GiFile, g: GiData): Promise<LightTiles | null> {
  if (!file.tiles || !file.light || file.lit !== g.hash) return null;
  const table = decodeTable(fromText(file.tiles), tileDim(g, GI_CELL_Y));
  return layoutTiles(table, await decodeImage(fromText(file.light)));
}

/** Macht die Kacheln einer Map für alle Materialien gültig; null = keine */
export function useLightTiles(t: LightTiles | null) {
  shared.dispose();
  shared.image = t ? { data: t.data, width: TILE_LAYER, height: TILE_LAYER, depth: t.layers } : { data: new Uint8Array(4), width: 1, height: 1, depth: 1 };
  shared.needsUpdate = true;
}
