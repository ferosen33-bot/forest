import { clamp, type WeaponDef } from '@strike/shared';

/**
 * Wie sich jede Waffe anfühlt: Gewicht beim Umsehen, Druck in die Schulter im Dauerfeuer, wie weit der Lauf mit dem
 * Rückstoß steigt. Nur Darstellung: Treffer, Zeiten und Rückstoß rechnet gunplay.ts.
 */
export interface Handling {
  /** Gewicht, 1 = Sturmgewehr: schwere Waffen hinken beim Umsehen länger nach und schwingen weiter aus */
  mass: number;
  /** So weit folgt der Lauf dem Teil des Rückstoßes, den die Kamera nicht zeigt (0…1): man sieht, wohin die Kugeln gehen */
  climb: number;
  /** Dauerfeuer drückt die Waffe in die Schulter: nach hinten (m) und Mündung hoch (rad) */
  push: number;
  lift: number;
  /** Lauflänge vor dem Griff (m): so früh weicht sie einer Wand aus */
  reach: number;
  /** Rauch aus der Mündung nach so vielen Schuss in Folge */
  smoke: number;
}

const BY_CATEGORY: Record<string, Handling> = {
  pistol: { mass: 0.52, climb: 0.4, push: 0.004, lift: 0.008, reach: 0.35, smoke: 5 },
  smg: { mass: 0.74, climb: 0.5, push: 0.01, lift: 0.01, reach: 0.55, smoke: 10 },
  shotgun: { mass: 1.05, climb: 0.35, push: 0.012, lift: 0.014, reach: 0.8, smoke: 1 },
  rifle: { mass: 1, climb: 0.5, push: 0.014, lift: 0.014, reach: 0.8, smoke: 7 },
  sniper: { mass: 1.4, climb: 0.3, push: 0.01, lift: 0.01, reach: 1, smoke: 1 },
  lmg: { mass: 1.75, climb: 0.45, push: 0.022, lift: 0.008, reach: 0.95, smoke: 12 },
  knife: { mass: 0.45, climb: 0, push: 0, lift: 0, reach: 0.3, smoke: 1e9 },
  grenade: { mass: 0.45, climb: 0, push: 0, lift: 0, reach: 0.3, smoke: 1e9 },
};
const BY_ID: Record<string, Partial<Handling>> = {
  vector45: { mass: 0.68, smoke: 4 },
  harrier: { mass: 0.8, climb: 0.45, reach: 0.45, smoke: 1 },
  wasp: { mass: 0.62 },
  hornet: { mass: 0.86, push: 0.012, reach: 0.65 },
  // schwer und grob gegen leicht und straff
  ak: { mass: 1.1, push: 0.018, lift: 0.02, climb: 0.56 },
  m4: { mass: 0.92, push: 0.012, lift: 0.011 },
  scout: { mass: 1.1 },
  tempest: { push: 0.016 },
};
const cache = new Map<string, Handling>();
export const handlingOf = (def: WeaponDef): Handling => {
  let h = cache.get(def.id);
  if (!h) cache.set(def.id, (h = { ...(BY_CATEGORY[def.category] ?? BY_CATEGORY.rifle), ...BY_ID[def.id] }));
  return h;
};

/** Feder, die einem Ziel folgt; schrittweitenfest, `w` und `z` lassen sich im Lauf ändern */
class Spring {
  v = 0;
  vel = 0;
  step(dt: number, to: number, w: number, z: number) {
    for (let t = dt; t > 1e-6; ) {
      const h = Math.min(t, 1 / 240);
      this.vel += ((to - this.v) * w * w - 2 * z * w * this.vel) * h;
      this.v += this.vel * h;
      t -= h;
    }
    return this.v;
  }
}

/** Bei diesem Drehtempo (rad/s) ist etwa drei Viertel des größten Ausschlags erreicht */
const TURN = 2.1;

export interface HoldInput {
  /** Drehtempo des Blicks nach links und oben (rad/s) */
  yaw: number;
  pitch: number;
  /** Rückstoß, den die Kamera nicht zeigt (Grad): nach rechts und oben */
  hiddenYaw: number;
  hiddenPitch: number;
  /** Abstand zur Wand vor dem Auge (m) */
  wall: number;
  /** mitten in Schuss, Nachladen, Ziehen … */
  busy: boolean;
}

/** Bewegung der Waffe in den Händen durch Umsehen, Dauerfeuer, Rückstoß und Wände */
export class Hold {
  /** Drehung (rad) um x, y, z und Verschiebung (m) rechts, hoch, zurück */
  readonly out = [0, 0, 0, 0, 0, 0];
  /** Schuss in Folge; klingt nach dem letzten schnell ab */
  heat = 0;
  /** seit dem letzten Schuss (s) */
  private since = 9;
  private lagX = new Spring();
  private lagY = new Spring();
  private press = new Spring();
  private climbX = 0;
  private climbY = 0;
  private near = 0;

  shot(def: WeaponDef) {
    // halbautomatische Waffen drücken nur, wenn man schnell nachdrückt
    this.heat = Math.min(1, this.heat + (def.auto ? 0.22 : 0.3));
    this.since = 0;
  }

  step(dt: number, def: WeaponDef, i: HoldInput): number[] {
    const H = handlingOf(def),
      heavy = Math.sqrt(H.mass),
      soft = (rate: number) => 1 - Math.exp(-dt * rate);
    // Umsehen: Die Mündung bleibt zurück, holt auf und schwingt beim Anhalten einmal über
    const w = 14.5 / heavy,
      z = clamp(0.74 - 0.14 * H.mass, 0.46, 0.7),
      amp = 0.075 * (0.7 + 0.3 * H.mass);
    // nach rechts weniger: dabei wandert die Mündung zur Bildmitte und würde das Fadenkreuz verdecken
    const x = this.lagX.step(dt, Math.tanh(i.yaw / TURN) * amp * (i.yaw < 0 ? 0.6 : 1), w, z),
      y = this.lagY.step(dt, Math.tanh(i.pitch / TURN) * amp * 0.8, w, z);
    // Dauerfeuer: in die Schulter; beim Loslassen kommt die Waffe ein Stück über ihre Ruhelage nach vorn
    this.since += dt;
    const firing = this.since < Math.max(0.13, def.fireInterval * 1.3);
    if (!firing) this.heat *= Math.exp(-dt * 12);
    const p = this.press.step(dt, firing ? this.heat : 0, 21 / heavy, 0.5);
    // Lauf steigt mit den Kugeln
    const k = soft(30);
    this.climbX += (i.hiddenPitch * H.climb - this.climbX) * k;
    this.climbY += (i.hiddenYaw * H.climb - this.climbY) * k;
    const up = clamp((this.climbX * Math.PI) / 180, -0.05, 0.05),
      side = clamp((this.climbY * Math.PI) / 180, -0.035, 0.035);
    // Wand direkt davor: heranziehen und Mündung heben; wer schießt, hält gerade
    const n = clamp((H.reach + 0.35 - i.wall) / 0.55, 0, 1);
    this.near += ((i.busy ? n * 0.3 : n) - this.near) * soft(i.busy ? 16 : 9);
    const N = this.near * this.near * (3 - 2 * this.near) * Math.min(1, H.reach / 0.7),
      o = this.out;
    o[0] = p * H.lift + up + y * -0.55 + N * 0.17;
    o[1] = -x * 0.62 - side - N * 0.03;
    o[2] = -x * 0.95 + N * 0.05;
    o[3] = x * 0.3;
    o[4] = -y * 0.36 - p * H.lift * 0.22 - N * 0.012;
    o[5] = p * H.push + N * 0.062;
    return o;
  }

  clear() {
    this.heat = this.climbX = this.climbY = 0;
    this.since = 9;
    this.press.v = this.press.vel = 0;
  }
}

/**
 * Seitlicher Ruck der Waffe je Schuss (−1 rechts … 1 links): vor allem dorthin, wohin das Muster als Nächstes wandert, dazu
 * etwas Zufall. So liest man das Sprühmuster an der Waffe ab.
 */
export function kickSide(def: WeaponDef, shot: number, rnd = Math.random()): number {
  const p = def.pattern[clamp(shot, 0, def.pattern.length - 1)]?.[0] ?? 0,
    r = rnd * 2 - 1;
  return clamp((-p / 0.7) * 0.85 + r * (def.auto ? 0.3 : 0.7), -1, 1);
}
