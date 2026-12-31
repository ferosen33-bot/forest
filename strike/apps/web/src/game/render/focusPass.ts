import * as THREE from 'three';
import { Pass } from 'postprocessing';

/**
 * Schärfentiefe beim Ansehen der Waffe: Der Ort dahinter wird weich, Waffe und Hände bleiben scharf, weil der Durchgang
 * vor ihnen läuft. In der Bildmitte bleibt es klarer als am Rand, damit man auch dabei noch sieht, wer um die Ecke kommt.
 * Läuft nur, solange jemand seine Waffe ansieht; im Laufen und beim ersten Schuss ist das Bild sofort wieder klar.
 */
export const FOCUS = {
  /** größter Radius als Anteil der Bildhöhe */
  radius: 0.0125,
  /** so viel davon bleibt in der Bildmitte */
  center: 0.35,
  taps: 26,
} as const;

const vert = /* glsl */ `out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4( position.xy, 1.0, 1.0 ); }`;
const head = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D tCur;
uniform sampler2D tSharp;
uniform vec2 size;
uniform float amount;
float radius( vec2 uv ) {
  vec2 c = ( uv - vec2( 0.5, 0.52 ) ) * vec2( size.x / size.y, 1.0 );
  return amount * ${FOCUS.radius.toFixed(5)} * mix( ${FOCUS.center.toFixed(3)}, 1.0, smoothstep( 0.06, 0.5, length( c ) ) );
}`;
/** erst die Scheibe mit wenigen weit gestreuten Proben (halbe Auflösung) … */
const disc = /* glsl */ `${head}
void main() {
  float r = radius( vUv ), aspect = size.x / size.y;
  vec3 sum = vec3( 0.0 );
  float w = 0.0;
  for ( int i = 0; i < ${FOCUS.taps}; i ++ ) {
    float k = sqrt( ( float( i ) + 0.5 ) / ${FOCUS.taps.toFixed(1)} ), t = float( i ) * 2.3999632;
    vec3 s = min( texture( tCur, vUv + vec2( cos( t ) / aspect, sin( t ) ) * k * r ).rgb, vec3( 5.0 ) );
    // Helles bekommt etwas mehr Gewicht, so entstehen runde Lichtpunkte wie bei einem Objektiv
    float g = 1.0 + min( 1.5, dot( s, vec3( 0.3 ) ) );
    sum += s * g;
    w += g;
  }
  outColor = vec4( sum / w, 1.0 );
}`;
/** … dann die Lücken zwischen den Proben füllen und mit dem scharfen Bild überblenden, solange der Radius winzig ist */
const fill = /* glsl */ `${head}
void main() {
  float r = radius( vUv ), aspect = size.x / size.y, f = r * 0.24;
  vec3 sum = texture( tCur, vUv ).rgb;
  for ( int i = 0; i < 12; i ++ ) {
    float k = sqrt( ( float( i ) + 0.5 ) / 12.0 ), t = float( i ) * 2.3999632 + 0.7;
    sum += texture( tCur, vUv + vec2( cos( t ) / aspect, sin( t ) ) * k * f ).rgb;
  }
  outColor = vec4( mix( texture( tSharp, vUv ).rgb, sum / 13.0, smoothstep( 0.0, 2.2, r * size.y ) ), 1.0 );
}`;
const mat = (fragmentShader: string) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: vert,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.NoBlending,
    uniforms: { tCur: { value: null }, tSharp: { value: null }, size: { value: new THREE.Vector2(1, 1) }, amount: { value: 0 } },
  });

export class FocusPass extends Pass {
  /** 0 = klar, 1 = ganz weich */
  amount = 0;
  private readonly a = mat(disc);
  private readonly b = mat(fill);
  private readonly half = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });

  constructor() {
    super('FocusPass');
    this.needsSwap = true;
    this.fullscreenMaterial = this.a;
  }

  async precompile(r: THREE.WebGLRenderer) {
    for (const m of [this.a, this.b]) {
      this.fullscreenMaterial = m;
      await r.compileAsync(this.scene, this.camera);
    }
  }

  override setSize(w: number, h: number) {
    for (const m of [this.a, this.b]) m.uniforms.size.value.set(w, h);
    this.half.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
  }

  override render(renderer: THREE.WebGLRenderer, input: THREE.WebGLRenderTarget, output: THREE.WebGLRenderTarget) {
    this.a.uniforms.tCur.value = input.texture;
    this.b.uniforms.tCur.value = this.half.texture;
    this.b.uniforms.tSharp.value = input.texture;
    this.a.uniforms.amount.value = this.b.uniforms.amount.value = this.amount;
    this.fullscreenMaterial = this.a;
    renderer.setRenderTarget(this.half);
    renderer.render(this.scene, this.camera);
    this.fullscreenMaterial = this.b;
    renderer.setRenderTarget(this.renderToScreen ? null : output);
    renderer.render(this.scene, this.camera);
  }

  override dispose() {
    this.half.dispose();
    this.b.dispose();
    super.dispose();
  }
}
