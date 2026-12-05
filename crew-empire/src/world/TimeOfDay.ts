// Tag-Nacht-Wechsel: Sonnenstand, Himmels- und Lichtfarben über den Tag.
// Goldene Stunde und Sonnenuntergang (pink/orange/violett) sind der Look der Stadt.
import * as THREE from 'three';

interface Key {
  e: number; // Sonnenhöhe (sin)
  zenith: string;
  horizon: string;
  light: string;
  lightI: number;
  hemiI: number;
  fog: string;
  exposure: number;
}

const KEYS: Key[] = [
  { e: -0.35, zenith: '#02030a', horizon: '#100d22', light: '#8fa6ff', lightI: 0.4, hemiI: 0.28, fog: '#0d0b1a', exposure: 1.2 },
  { e: -0.1, zenith: '#0b1030', horizon: '#3a2254', light: '#8fa6ff', lightI: 0.3, hemiI: 0.32, fog: '#22183a', exposure: 1.15 },
  { e: -0.035, zenith: '#1d2a66', horizon: '#c0507a', light: '#ff8a6a', lightI: 0.1, hemiI: 0.4, fog: '#6a3a68', exposure: 1.1 },
  { e: 0.02, zenith: '#30509a', horizon: '#ff7a4a', light: '#ff7a40', lightI: 1.1, hemiI: 0.5, fog: '#c06a6a', exposure: 1.0 },
  { e: 0.1, zenith: '#3b6cbc', horizon: '#ffa868', light: '#ffa060', lightI: 2.1, hemiI: 0.65, fog: '#e2a488', exposure: 0.95 },
  { e: 0.28, zenith: '#3a80d8', horizon: '#ffd6a6', light: '#ffd8aa', lightI: 2.7, hemiI: 0.8, fog: '#dcc6b4', exposure: 0.9 },
  { e: 0.65, zenith: '#2474e0', horizon: '#a6d0ff', light: '#fff4e4', lightI: 3.1, hemiI: 0.9, fog: '#b6cfe6', exposure: 0.88 },
];

export class TimeOfDay {
  /** Uhrzeit 0..24 */
  hours: number;
  /** Spielstunden pro echter Sekunde (1/60 → eine Stunde pro Minute) */
  speed = 1 / 60;

  readonly sunDir = new THREE.Vector3();
  readonly moonDir = new THREE.Vector3();
  /** Richtung des Hauptlichts (Sonne oder Mond) */
  readonly lightDir = new THREE.Vector3();
  readonly zenith = new THREE.Color();
  readonly horizon = new THREE.Color();
  readonly lightColor = new THREE.Color();
  readonly fog = new THREE.Color();
  lightIntensity = 1;
  hemiIntensity = 0.5;
  exposure = 1;
  /** 0 = Tag, 1 = tiefe Nacht – steuert Laternen, Fenster, Neon */
  night = 0;
  elevation = 0;

  private ca = new THREE.Color();
  private cb = new THREE.Color();

  constructor(hours = 18.2) {
    this.hours = hours;
    this.compute();
  }

  update(dt: number): void {
    this.hours = (this.hours + dt * this.speed) % 24;
    this.compute();
  }

  get clock(): string {
    const total = Math.floor(this.hours * 60 + 1e-4);
    const h = Math.floor(total / 60) % 24;
    const m = total % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  compute(): void {
    // 6 Uhr Aufgang im Osten (über dem Meer), 18 Uhr Untergang im Westen (hinter der Skyline)
    const theta = ((this.hours - 6) / 12) * Math.PI;
    this.sunDir.set(Math.cos(theta), Math.sin(theta) * 0.92, 0.38).normalize();
    this.moonDir.copy(this.sunDir).negate();
    this.moonDir.y = Math.abs(this.moonDir.y) * 0.8 + 0.25;
    this.moonDir.normalize();
    const e = this.sunDir.y;
    this.elevation = e;

    let i = 0;
    while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
    const a = KEYS[i];
    const b = KEYS[i + 1];
    const t = THREE.MathUtils.clamp((e - a.e) / (b.e - a.e), 0, 1);
    const mix = (out: THREE.Color, x: string, y: string) => out.copy(this.ca.set(x)).lerp(this.cb.set(y), t);
    mix(this.zenith, a.zenith, b.zenith);
    mix(this.horizon, a.horizon, b.horizon);
    mix(this.lightColor, a.light, b.light);
    mix(this.fog, a.fog, b.fog);
    this.lightIntensity = THREE.MathUtils.lerp(a.lightI, b.lightI, t);
    this.hemiIntensity = THREE.MathUtils.lerp(a.hemiI, b.hemiI, t);
    this.exposure = THREE.MathUtils.lerp(a.exposure, b.exposure, t);
    this.night = THREE.MathUtils.smoothstep(-e, -0.06, 0.12);
    this.lightDir.copy(e > -0.04 ? this.sunDir : this.moonDir);
  }
}
