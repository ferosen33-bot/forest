import * as THREE from 'three';
import { islandDay, islandHour } from '@strike/shared';
import { MOON_SHIFT, type DayMix } from '../gi/day';
import type { Grade } from '../grade';
import type { MapRenderer } from '../mapRenderer';
import { dayState, type DayState } from './dayCycle';
import { IslandSky, skyBloom } from './islandSky';

/**
 * Tag und Nacht auf der Insel: Stellt aus der Uhrzeit alles ein, was mit Licht zu tun hat – Himmel, Sonne oder Mond samt
 * Schatten, indirektes Licht, Dunst, Meer, Stadt gegenüber, Lampen, Farbstimmung und Bildhelligkeit.
 */

/** So oft wandert der Schatten weiter (s); die Sonne rückt dabei um etwa ein Sechzehntel Grad */
const SHADOW_STEP = 0.5;
/** In dieser Zeit (s) ist das Lichtraster einmal rundum neu gemischt */
const GI_ROUND = 3;
/** Lampenlicht im Lichtraster: warme Lichtkreise sollen die Nacht tragen */
const LAMP_GAIN = 2.4;

const G = (shadows: Grade['shadows'], highlights: Grade['highlights'], saturation: number, contrast: number): Grade => ({ shadows, highlights, saturation, contrast });
const GRADES = {
  day: G([0.96, 0.99, 1.05], [1.03, 1.0, 0.96], 1.1, 1.18),
  gold: G([0.95, 0.98, 1.08], [1.07, 1.0, 0.91], 1.14, 1.2),
  // Nacht: Schatten blau und offen, alles Lampenlicht warm
  night: G([0.9, 0.97, 1.14], [1.07, 1.0, 0.9], 1.12, 1.1),
};
const ramp = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lum = (c: THREE.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;

export interface DayHost {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  setGrade(g: Grade): void;
  setBloom(threshold: number, smoothing: number): void;
}

export class IslandDay {
  state: DayState = dayState(12, 0);
  /** Vorgabe für die Bildhelligkeit im Freien (Augen an die Tageszeit gewöhnt) */
  exposure = 1;
  private shadowAt = -1e9;
  private due = 0;
  private lit = false;
  private last = NaN;
  private readonly sunCol = new THREE.Color();

  constructor(
    readonly sky: IslandSky,
    private readonly map: MapRenderer,
    private readonly host: DayHost,
  ) {
    host.scene.add(sky.group);
  }

  /** Mischung des indirekten Lichts für den Augenblick */
  private mix(s: DayState): DayMix {
    const a = this.sky.ambient,
      { color: c, power: p } = s.light,
      l = s.lamps * LAMP_GAIN;
    return { sky: [a.r, a.g, a.b], lamps: [l, l, l], sun: [c[0] * p, c[1] * p, c[2] * p], at: s.light.moon ? (s.h + MOON_SHIFT) % 24 : s.h };
  }

  /** `ms` Weltzeit */
  update(ms: number, dt: number) {
    const h = islandHour(ms),
      s = (this.state = dayState(h, islandDay(ms))),
      m = this.map,
      { scene, renderer } = this.host,
      jump = !(Math.abs(ms - this.last) < 5000);
    this.last = ms;
    this.sky.update(s, ms / 1000, dt);
    const [r, g, b] = s.light.color,
      amb = this.sky.ambient,
      sun = this.sunCol.setRGB(r, g, b).multiplyScalar(s.light.power);
    m.sun.color.setRGB(r, g, b);
    m.sun.intensity = s.light.power;
    this.shadowAt += dt;
    if (jump || this.shadowAt >= SHADOW_STEP) {
      this.shadowAt = 0;
      m.turnSun(s.light.dir);
      const night = ramp(0, -8, s.sunEl),
        gold = ramp(24, 6, s.sunEl) * (1 - night),
        mixed = (k: 'shadows' | 'highlights') => [0, 1, 2].map((i) => GRADES.day[k][i] * (1 - gold - night) + GRADES.gold[k][i] * gold + GRADES.night[k][i] * night) as Grade['shadows'],
        one = (k: 'saturation' | 'contrast') => GRADES.day[k] * (1 - gold - night) + GRADES.gold[k] * gold + GRADES.night[k] * night;
      this.host.setGrade({ shadows: mixed('shadows'), highlights: mixed('highlights'), saturation: one('saturation'), contrast: one('contrast') });
      const bl = skyBloom(s);
      this.host.setBloom(bl.threshold, bl.smoothing);
    }
    // Umgebungslicht
    const e = s.sky.sun + s.sky.moon;
    scene.environment = this.sky.env;
    scene.environmentIntensity = e / Math.max(1e-4, this.sky.envE);
    (scene.fog as THREE.FogExp2 | null)?.color.copy(this.sky.horizon);
    m.setPanorama(this.sky.panorama.texture);
    m.setDaylight({ sun, amb, lamps: s.lamps, glint: s.light.moon ? s.moon : s.sun, hour: h, light: s.light.dir });
    const gi = m.gi;
    if (gi?.day) {
      if (jump || !this.lit) {
        gi.setDay(this.mix(s), 1, renderer);
        this.lit = true;
        this.due = 0;
      } else {
        this.due += dt / GI_ROUND;
        if (this.due * gi.data.nz >= 1) {
          gi.setDay(this.mix(s), Math.min(0.5, this.due), renderer);
          this.due = 0;
        }
      }
    }
    // Augen: nachts deutlich offener, mittags etwas zu
    const bright = lum(amb) + lum(sun) * Math.max(0.2, s.light.dir[1]) + 0.12 * s.lamps;
    this.exposure = Math.min(3.2, Math.max(0.8, Math.pow(bright / 2.6, -0.42)));
  }

  dispose() {
    this.sky.dispose();
  }
}
