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
  /** Wie stark die Sonne den Dunst zum Leuchten bringt (Gegenlicht) */
  glow: number;
  /** Dunstdichte relativ (abends dicker, mittags klar) */
  haze: number;
}

// Farbdramaturgie: tiefblaue Nacht mit violettem Stadtschein, pink-violette blaue Stunde,
// glühend orangefarbener Sonnenuntergang, goldener Nachmittag, klarer Karibik-Mittag.
const KEYS: Key[] = [
  { e: -0.35, zenith: '#03040e', horizon: '#1c1236', light: '#9fb4ff', lightI: 0.45, hemiI: 0.26, fog: '#150f28', exposure: 1.25, glow: 0, haze: 1.0 },
  { e: -0.1, zenith: '#0a0f34', horizon: '#46205e', light: '#9aaeff', lightI: 0.35, hemiI: 0.3, fog: '#2a1a46', exposure: 1.2, glow: 0, haze: 1.05 },
  { e: -0.035, zenith: '#1c2870', horizon: '#e05a86', light: '#ff7a6a', lightI: 0.12, hemiI: 0.42, fog: '#7c3c74', exposure: 1.12, glow: 0.35, haze: 1.2 },
  { e: 0.02, zenith: '#2f4aa0', horizon: '#ff6a3c', light: '#ff6630', lightI: 1.5, hemiI: 0.48, fog: '#d0687a', exposure: 1.02, glow: 1.15, haze: 1.4 },
  { e: 0.1, zenith: '#3768c0', horizon: '#ff9c5a', light: '#ff9448', lightI: 2.6, hemiI: 0.56, fog: '#eda07c', exposure: 0.95, glow: 1.0, haze: 1.3 },
  { e: 0.28, zenith: '#2f7ae0', horizon: '#ffd09a', light: '#ffd29a', lightI: 3.1, hemiI: 0.68, fog: '#dec4ae', exposure: 0.88, glow: 0.5, haze: 1.0 },
  { e: 0.65, zenith: '#1d6fe8', horizon: '#9ccaff', light: '#fff2dc', lightI: 3.5, hemiI: 0.74, fog: '#b4cee8', exposure: 0.84, glow: 0.2, haze: 0.85 },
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
  /** Leuchtkraft der Sonne im Dunst (0 = keine) */
  glow = 0;
  /** relative Dunstdichte */
  haze = 1;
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
    this.glow = THREE.MathUtils.lerp(a.glow, b.glow, t);
    this.haze = THREE.MathUtils.lerp(a.haze, b.haze, t);
    this.night = THREE.MathUtils.smoothstep(-e, -0.06, 0.12);
    this.lightDir.copy(e > -0.04 ? this.sunDir : this.moonDir);
  }
}
