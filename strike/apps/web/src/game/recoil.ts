import { VIEW_RECOIL, type WeaponDef } from '@strike/shared';

/** Zeit, in der das Bild dem Rückstoß folgt (s): kurz genug für einen spürbaren Ruck, lang genug gegen Stufen */
const FOLLOW = 0.024;

/**
 * Rückstoß im Bild (Grad). Die Waffe rechnet 64-mal je Sekunde; bei 144 Bildern spränge die Kamera sonst sichtbar.
 * Das Bild macht nur einen Teil des Rückstoßes mit (VIEW_RECOIL), der Rest wirkt auf die Kugeln.
 */
export class ViewRecoil {
  yaw = 0;
  pitch = 0;
  /** `yaw`, `pitch` = Rückstoß der Waffe (Grad) */
  update(dt: number, yaw: number, pitch: number) {
    const k = 1 - Math.exp(-dt / FOLLOW);
    this.yaw += (yaw * VIEW_RECOIL - this.yaw) * k;
    this.pitch += (pitch * VIEW_RECOIL - this.pitch) * k;
  }
  reset() {
    this.yaw = this.pitch = 0;
  }
}

/** Gedämpfte Schwingung um 0 (eine Achse), schrittweitenfest */
export class Shock {
  v = 0;
  vel = 0;
  /** `w` = Tempo (1/s), `z` = Dämpfung (1 = kein Überschwingen) */
  constructor(
    public w: number,
    public z: number,
  ) {}
  /** Stoß, dessen Ausschlag ungefähr `amp` erreicht; ein Teil davon steht schon im nächsten Bild */
  hit(amp: number) {
    this.v += amp * 0.45;
    this.vel += amp * 0.8 * this.w;
  }
  /** Stoß ohne Sprung: beginnt in Ruhe und erreicht ungefähr `amp` */
  push(amp: number) {
    const q = Math.sqrt(1 - this.z * this.z);
    this.vel += amp * this.w * Math.exp((this.z / q) * Math.acos(this.z));
  }
  step(dt: number) {
    for (let t = dt; t > 1e-6; ) {
      const h = Math.min(t, 1 / 480);
      this.vel += (-this.v * this.w * this.w - 2 * this.z * this.w * this.vel) * h;
      this.v += this.vel * h;
      t -= h;
    }
  }
}

export interface Kick {
  /** nach hinten und oben (m) */
  back: number;
  up: number;
  /** Mündung hoch, zur Seite, Verkanten (rad) */
  pitch: number;
  yaw: number;
  roll: number;
  /** Tempo der Bewegung (1/s): Gewehre kurz und hart, schwere Waffen träge */
  w: number;
  /** Ruck der Kamera (Grad) */
  view: number;
  /** Größe des Mündungsfeuers */
  flash: number;
}

const BY_CATEGORY: Record<string, Kick> = {
  rifle: { back: 0.034, up: 0.003, pitch: 0.024, yaw: 0.008, roll: 0.022, w: 48, view: 0.13, flash: 1 },
  smg: { back: 0.022, up: 0.002, pitch: 0.013, yaw: 0.007, roll: 0.016, w: 58, view: 0.08, flash: 0.75 },
  pistol: { back: 0.022, up: 0.006, pitch: 0.085, yaw: 0.012, roll: 0.02, w: 40, view: 0.18, flash: 0.7 },
  shotgun: { back: 0.05, up: 0.008, pitch: 0.075, yaw: 0.012, roll: 0.03, w: 22, view: 0.7, flash: 1.5 },
  lmg: { back: 0.026, up: 0.003, pitch: 0.015, yaw: 0.01, roll: 0.022, w: 46, view: 0.12, flash: 1.2 },
  sniper: { back: 0.062, up: 0.008, pitch: 0.07, yaw: 0.01, roll: 0.03, w: 18, view: 0.9, flash: 1.6 },
};
const BY_ID: Record<string, Partial<Kick>> = {
  ak: { back: 0.04, pitch: 0.03, roll: 0.028, view: 0.16, flash: 1.15 },
  harrier: { back: 0.03, up: 0.01, pitch: 0.15, roll: 0.03, w: 26, view: 0.45, flash: 1.3 },
  merlin: { back: 0.021, pitch: 0.074, w: 45, view: 0.15 },
  hornet: { back: 0.021, pitch: 0.012, w: 61, view: 0.07 },
  vector45: { pitch: 0.105, w: 34, view: 0.25 },
  marksman: { back: 0.036, pitch: 0.036, w: 34, view: 0.4, flash: 1.3 },
  tempest: { back: 0.034, pitch: 0.05, w: 30, view: 0.45 },
};

export const kickOf = (def: WeaponDef): Kick => ({ ...(BY_CATEGORY[def.category] ?? BY_CATEGORY.rifle), ...BY_ID[def.id] });
