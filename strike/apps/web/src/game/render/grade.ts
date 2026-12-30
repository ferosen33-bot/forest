import * as THREE from 'three';
import { Effect } from 'postprocessing';
import type { ThemeId } from '@strike/shared';

/**
 * Farbstimmung je Map (Color Grading) als ein Effekt im bestehenden Effekt-Pass – kein zusätzlicher Pass.
 * Nach dem Tone-Mapping: Sättigung, Kontrast um Mittelgrau und getrennte Tönung von Schatten und Lichtern. Helle Bereiche
 * laufen weich aus (SHOULDER), damit sonnige Wände trotz kräftigem Kontrast Zeichnung behalten.
 */
export interface Grade {
  /** Farbe, mit der dunkle Bereiche multipliziert werden */
  shadows: [number, number, number];
  /** Farbe, mit der helle Bereiche multipliziert werden */
  highlights: [number, number, number];
  saturation: number;
  contrast: number;
}

export const GRADES: Record<ThemeId, Grade> = {
  // Sturmnacht auf See: Schatten petrolblau, alles Licht aus Flamme und Natriumlampen warm
  ocean: { shadows: [0.88, 1.0, 1.1], highlights: [1.07, 1.0, 0.92], saturation: 1.12, contrast: 1.2 },
  // warm, sonnig; Schatten leicht kühl für Tiefe
  desert: { shadows: [0.95, 0.98, 1.05], highlights: [1.05, 1.0, 0.93], saturation: 1.1, contrast: 1.24 },
  // stählern kühle Schatten gegen warme Nachmittagssonne
  industrial: { shadows: [0.94, 0.99, 1.07], highlights: [1.05, 1.0, 0.92], saturation: 1.12, contrast: 1.28 },
  // Regennacht: kühle Schatten, Farbe kommt aus den Schildern, nicht aus dem Filter
  neon: { shadows: [0.99, 0.95, 1.07], highlights: [1.0, 1.01, 1.03], saturation: 1.08, contrast: 1.12 },
  // klarer Wintertag: blaue Schatten, leicht warme Lichter
  arctic: { shadows: [0.97, 0.995, 1.04], highlights: [1.03, 1.0, 0.97], saturation: 1.06, contrast: 1.24 },
  // heller Sommertag im Grünen: Schatten leicht türkis, Laub satt
  harbor: { shadows: [0.95, 0.99, 1.07], highlights: [1.06, 1.0, 0.93], saturation: 1.12, contrast: 1.2 },
  garden: { shadows: [0.95, 1.01, 1.04], highlights: [1.04, 1.01, 0.94], saturation: 1.12, contrast: 1.24 },
  training: { shadows: [1, 1, 1], highlights: [1, 1, 1], saturation: 1, contrast: 1 },
  // Abendrot: warme Lichter, violette Schatten
  outbreak: { shadows: [0.97, 0.93, 1.04], highlights: [1.08, 0.98, 0.88], saturation: 1.1, contrast: 1.2 },
  ruins: { shadows: [0.97, 0.99, 1.02], highlights: [1.03, 1.0, 0.95], saturation: 1.0, contrast: 1.16 },
};

/** Schneesturm: blaue Dämmerung, warme Lampen und farbige Module heben sich ab */
const STORM: Grade = { shadows: [0.92, 0.99, 1.12], highlights: [1.05, 1.0, 0.95], saturation: 1.12, contrast: 1.2 };

export const gradeFor = (map: { theme: ThemeId; storm?: boolean }): Grade => (map.storm ? STORM : GRADES[map.theme]);

/** ab hier (linear) werden Lichter weich zusammengezogen statt abgeschnitten */
export const SHOULDER = 0.6;

const frag = /* glsl */ `
uniform vec3 shadowTint;
uniform vec3 highTint;
uniform float saturation;
uniform float contrast;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = max(inputColor.rgb, 0.0);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, saturation);
  c *= mix(shadowTint, highTint, smoothstep(0.02, 0.5, l));
  c = pow(c / 0.18 + 1e-6, vec3(contrast)) * 0.18;
  vec3 over = max(c - ${SHOULDER.toFixed(2)}, 0.0) / ${(1 - SHOULDER).toFixed(2)};
  c = min(c, ${SHOULDER.toFixed(2)}) + ${(1 - SHOULDER).toFixed(2)} * (1.0 - exp(-over));
  outputColor = vec4(c, inputColor.a);
}`;

export class GradeEffect extends Effect {
  constructor(g: Grade) {
    super('GradeEffect', frag, {
      uniforms: new Map<string, THREE.Uniform>([
        ['shadowTint', new THREE.Uniform(new THREE.Vector3(...g.shadows))],
        ['highTint', new THREE.Uniform(new THREE.Vector3(...g.highlights))],
        ['saturation', new THREE.Uniform(g.saturation)],
        ['contrast', new THREE.Uniform(g.contrast)],
      ]),
    });
  }
  set(g: Grade) {
    (this.uniforms.get('shadowTint')!.value as THREE.Vector3).set(...g.shadows);
    (this.uniforms.get('highTint')!.value as THREE.Vector3).set(...g.highlights);
    this.uniforms.get('saturation')!.value = g.saturation;
    this.uniforms.get('contrast')!.value = g.contrast;
  }
}
