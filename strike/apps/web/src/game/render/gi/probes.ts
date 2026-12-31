import * as THREE from 'three';
import type { ProbePlan } from './probePlan';

/**
 * Spiegelungen des wirklichen Ortes: Beim Laden wird die fertige Map von mehreren Stellen aus rundum aufgenommen
 * (`probePlan.ts` wählt sie aus). Metall, Glas, Lack und die Waffe in der Hand zeigen dadurch die Häuser und Wände um
 * sie herum statt überall denselben Himmel.
 *
 * Alle Aufnahmen liegen als Achteck-Abwicklung in einer einzigen Array-Textur, mit rauer werdenden Verkleinerungsstufen.
 * Die letzte Ebene enthält Lage und Raumquader je Aufnahme. Welche Aufnahme wo gilt, steht in den freien Kanälen des
 * Lichtvolumens (`GiVolume.setProbes`). Im Spiel kostet das nur Texturzugriffe auf glatten Flächen, keinen Zeichenaufruf.
 */

/** Bis zu dieser Rauheit spiegelt eine Fläche erkennbar; darüber genügt das Lichtvolumen */
const ROUGH_MAX = 0.72;

/** Ein Texturobjekt für alle Materialien; nur der Griff auf der Grafikkarte dahinter wechselt je Map */
const shared = new THREE.Texture() as THREE.Texture & { isDataArrayTexture?: boolean };
shared.name = 'probes';
shared.generateMipmaps = false;

let installed = false;
/** Meldet die Textur bei allen Standard-Materialien an (vor dem ersten Übersetzen aufrufen) */
export function installProbes() {
  if (installed) return;
  installed = true;
  // three.js kopiert die Vorlage für jedes Material; diese hier gibt dabei immer dasselbe Texturobjekt heraus
  const template = { isTexture: true, clone: () => shared };
  (THREE.ShaderLib.physical.uniforms as Record<string, THREE.IUniform>).probeMaps = { value: template };
}

export const PROBE_PARS = /* glsl */ `
uniform highp sampler2DArray probeMaps;
vec2 octUv( vec3 d, float size ) {
  d /= abs( d.x ) + abs( d.y ) + abs( d.z );
  vec2 o = d.y >= 0.0 ? d.xz : ( 1.0 - abs( d.zx ) ) * vec2( d.x >= 0.0 ? 1.0 : - 1.0, d.z >= 0.0 ? 1.0 : - 1.0 );
  // Randpunkte liegen genau auf dem Rand: beide Seiten einer Naht zeigen dasselbe
  return ( ( o * 0.5 + 0.5 ) * ( size - 1.0 ) + 0.5 ) / size;
}
vec3 octRead( float layer, vec3 d, float lod, float size, float top ) {
  lod = clamp( lod, 0.0, top );
  float l = floor( lod ), s = size * exp2( - l );
  vec3 c = textureLod( probeMaps, vec3( octUv( d, s ), layer ), l ).rgb;
  float f = lod - l;
  return f < 0.02 ? c : mix( c, textureLod( probeMaps, vec3( octUv( d, max( s * 0.5, 1.0 ) ), layer ), l + 1.0 ).rgb, f );
}
// Licht aus Richtung r an der Stelle p laut einer Aufnahme; w = Gewicht nach Entfernung
vec4 probeRead( float n, vec3 p, vec3 r, float roughness, float size, float top, int last, out float mean ) {
  int k = int( n + 0.5 ) - 1;
  vec4 at = texelFetch( probeMaps, ivec3( k * 3, 0, last ), 0 );
  vec3 lo = texelFetch( probeMaps, ivec3( k * 3 + 1, 0, last ), 0 ).xyz, hi = texelFetch( probeMaps, ivec3( k * 3 + 2, 0, last ), 0 ).xyz;
  vec3 q = clamp( p, lo + 0.05, hi - 0.05 );
  vec3 inv = 1.0 / ( r + step( abs( r ), vec3( 1e-5 ) ) * 1e-5 );
  vec3 t = max( ( hi - q ) * inv, ( lo - q ) * inv );
  vec3 d = normalize( q + r * min( t.x, min( t.y, t.z ) ) - at.xyz );
  // je rauer, desto weniger zählt der genaue Ort
  d = normalize( mix( d, r, roughness * roughness ) );
  mean = dot( octRead( float( k ), r, top, size, top ), vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 v = p - at.xyz;
  float w = 1.0 / ( dot( v, v ) + 0.4 );
  return vec4( octRead( float( k ), d, top * roughness * ( 2.0 - roughness ), size, top ), w );
}
`;

/** Ersetzt den Himmel in der Spiegelung durch die Aufnahmen; erwartet giPos, giR (Welt), giHere, giPick */
export const PROBE_APPLY = /* glsl */ `
if ( giPick.x > 0.5 && material.roughness < ${ROUGH_MAX.toFixed(2)} ) {
  ivec3 pSize = textureSize( probeMaps, 0 );
  float pEdge = float( pSize.x ), pTop = texelFetch( probeMaps, ivec3( pSize.x - 1, 0, pSize.z - 1 ), 0 ).x;
  float mA, mB;
  vec4 pA = probeRead( giPick.x, giPos, giRw, material.roughness, pEdge, pTop, pSize.z - 1, mA );
  if ( giPick.y > 0.5 ) {
    vec4 pB = probeRead( giPick.y, giPos, giRw, material.roughness, pEdge, pTop, pSize.z - 1, mB );
    float k = pB.w / ( pA.w + pB.w );
    pA.rgb = mix( pA.rgb, pB.rgb, k );
    mA = mix( mA, mB, k );
  }
  // Steht die Aufnahme heller oder dunkler als diese Stelle, gleicht das Lichtvolumen aus
  pA.rgb *= clamp( dot( giHere, GI_LUM ) * RECIPROCAL_PI / max( mA, 1e-3 ), 0.35, 1.25 );
  iblRadiance = mix( iblRadiance, pA.rgb, smoothstep( ${ROUGH_MAX.toFixed(2)}, ${(ROUGH_MAX - 0.2).toFixed(2)}, material.roughness ) );
}
`;

const VERT = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
uniform samplerCube src;
uniform float lod, size;
uniform vec4 info[3 * 32];
uniform int count;
uniform float top;
out vec4 o;
void main() {
  if (count >= 0) { // Ebene mit Lage und Raumquader
    int x = int(gl_FragCoord.x);
    o = x < count * 3 ? info[x] : vec4(top);
    return;
  }
  vec2 e = size > 1.5 ? (gl_FragCoord.xy - 0.5) / (size - 1.0) * 2.0 - 1.0 : vec2(0.0);
  vec3 d = vec3(e.x, 1.0 - abs(e.x) - abs(e.y), e.y);
  if (d.y < 0.0) d.xz = (1.0 - abs(d.zx)) * vec2(d.x >= 0.0 ? 1.0 : -1.0, d.z >= 0.0 ? 1.0 : -1.0);
  o = vec4(min(textureLod(src, normalize(d), lod).rgb, vec3(24.0)), 1.0);
}`;

/** Aufnahmen einer Map auf der Grafikkarte */
export class ProbeMaps {
  private tex: WebGLTexture;
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private u: (n: string) => WebGLUniformLocation | null;
  private levels: number;
  readonly bytes: number;

  constructor(
    private r: THREE.WebGLRenderer,
    readonly plan: ProbePlan,
    readonly size: number,
  ) {
    const gl = (this.gl = r.getContext() as WebGL2RenderingContext);
    this.levels = Math.log2(size) - 1; // kleinste Stufe 4 × 4
    this.tex = gl.createTexture()!;
    const layers = plan.probes.length + 1;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, this.levels, gl.RGBA16F, size, size, layers);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_NEAREST);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    let px = 0;
    for (let l = 0; l < this.levels; l++) px += (size >> l) ** 2;
    this.bytes = px * 8 * layers;
    const p = (this.prog = gl.createProgram()!);
    for (const [type, src] of [
      [gl.VERTEX_SHADER, VERT],
      [gl.FRAGMENT_SHADER, FRAG],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Spiegelaufnahmen: ${gl.getProgramInfoLog(p)}`);
    this.u = (n) => gl.getUniformLocation(p, n);
    r.resetState();
  }

  /** Nimmt die Szene von Punkt `k` auf; `far` bis hinter die Kulisse */
  capture(k: number, scene: THREE.Scene, pm: THREE.PMREMGenerator, far: number) {
    this.store(k, pm.fromScene(scene, 0, 0.12, far, { size: 256, position: new THREE.Vector3(...this.plan.probes[k].p) }));
  }

  private eye: { cam: THREE.CubeCamera; rt: THREE.WebGLCubeRenderTarget; pm: THREE.PMREMGenerator } | null = null;
  /** Punkt `k` neu aufnehmen, auf sieben Bilder verteilt: Schritt 0 … 5 je eine Seite, Schritt 6 Weichzeichnen und Ablegen */
  renew(k: number, step: number, scene: THREE.Scene, far: number) {
    const r = this.r;
    if (!this.eye) {
      const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
      this.eye = { rt, cam: new THREE.CubeCamera(0.12, far, rt), pm: new THREE.PMREMGenerator(r) };
      this.eye.cam.coordinateSystem = r.coordinateSystem;
      this.eye.cam.updateCoordinateSystem();
    }
    const { cam, rt, pm } = this.eye;
    if (step > 5) return this.store(k, pm.fromCubemap(rt.texture) as THREE.WebGLCubeRenderTarget);
    cam.position.set(...this.plan.probes[k].p);
    cam.updateMatrixWorld(true);
    const keep = r.getRenderTarget();
    r.setRenderTarget(rt, step);
    r.render(scene, cam.children[step] as THREE.PerspectiveCamera);
    r.setRenderTarget(keep);
  }

  private store(k: number, cube: THREE.WebGLRenderTarget | THREE.WebGLCubeRenderTarget) {
    const src = (this.r.properties.get(cube.texture) as { __webglTexture: WebGLTexture }).__webglTexture;
    const top = Math.log2(cube.width);
    this.draw((gl) => {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, src);
      gl.uniform1i(this.u('src'), 0);
      gl.uniform1i(this.u('count'), -1);
      for (let l = 0; l < this.levels; l++) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.tex, l, k);
        const s = this.size >> l;
        gl.viewport(0, 0, s, s);
        gl.uniform1f(this.u('size'), s);
        // gleiche Rauheit je Stufe wie bei three.js (beide: Stufe = letzte · r · (2 − r))
        gl.uniform1f(this.u('lod'), (l / (this.levels - 1)) * top);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    });
    cube.dispose();
  }

  /** Nach der letzten Aufnahme: Lage der Punkte ablegen und für alle Materialien freigeben */
  finish() {
    const P = this.plan.probes;
    this.draw((gl) => {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.tex, 0, P.length);
      gl.viewport(0, 0, this.size, this.size);
      gl.uniform1i(this.u('count'), P.length);
      gl.uniform1f(this.u('top'), this.levels - 1);
      const v = new Float32Array(3 * 32 * 4);
      P.forEach((q, i) => [q.p, q.min, q.max].forEach((c, j) => v.set(c, (i * 3 + j) * 4)));
      gl.uniform4fv(this.u('info'), v);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    (this.r.properties.get(shared) as { __webglTexture?: WebGLTexture }).__webglTexture = this.tex;
  }

  private draw(f: (gl: WebGL2RenderingContext) => void) {
    const gl = this.gl,
      fb = gl.createFramebuffer(),
      vao = gl.createVertexArray();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    for (const c of [gl.BLEND, gl.DEPTH_TEST, gl.CULL_FACE, gl.SCISSOR_TEST, gl.STENCIL_TEST]) gl.disable(c);
    gl.colorMask(true, true, true, true);
    gl.useProgram(this.prog);
    gl.bindVertexArray(vao);
    f(gl);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.deleteVertexArray(vao);
    this.r.resetState();
  }

  dispose() {
    const h = this.r.properties.get(shared) as { __webglTexture?: WebGLTexture };
    if (h.__webglTexture === this.tex) h.__webglTexture = undefined;
    this.eye?.rt.dispose();
    this.eye?.pm.dispose();
    this.gl.deleteTexture(this.tex);
    this.gl.deleteProgram(this.prog);
  }
}
