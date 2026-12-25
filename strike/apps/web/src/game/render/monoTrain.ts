import * as THREE from 'three';
import type { MapDef } from '@strike/shared';
import { EMITTER_RADIUS, type Emitter } from '../audio/emitters';
import type { PlaceKit } from './placeKit';
import { MONORAIL_REACH, trainBody } from './placesGarden';

/** Halbe Länge des Wagenkastens ohne Nasen, Länge einer Nase (m) */
const HALF = 14.6,
  NOSE = 2.6;
/** Tempo (m/s) und Abstand zweier Fahrten (s) */
const SPEED = 21,
  EVERY = 44;

/**
 * Magnetbahn über den Dächern von Terrarium: fährt abwechselnd in beide Richtungen auf dem Fahrweg der Map
 * (Deko `monorail`), von Halle zu Halle. Nur Bild und Ton – der Fahrweg liegt außer Reichweite der Spieler.
 */
export class MonoTrain {
  readonly group = new THREE.Group();
  readonly emitter: Emitter;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly z0: number;
  private readonly z1: number;

  static of(map: Pick<MapDef, 'decor'>, kit: () => PlaceKit): MonoTrain | null {
    const d = map.decor.find((o) => o.kind === 'monorail');
    return d?.to ? new MonoTrain(d.pos, d.to, kit()) : null;
  }

  private constructor(a: { x: number; y: number; z: number }, b: { z: number }, k: PlaceKit) {
    k.place(0, 0, 0, Math.PI / 2);
    trainBody(k, HALF, NOSE);
    // Tragschlitten: umgreift den Fahrweg
    for (const s of [-1, 1]) for (let x = -HALF + 1.6; x < HALF; x += 4) k.box('blech', x, -0.12, s * 0.74, 2.6, 0.5, 0.16, 0x2e3a36);
    const r = k.build()!;
    this.geometries = r.geometries;
    this.group.add(r.group);
    this.group.name = 'monotrain';
    // Unterkante des Wagens (0,35) schwebt knapp über der Schiene
    this.group.position.set(a.x, a.y - 0.29, 0);
    this.group.traverse((o) => (o.userData.dynamic = true));
    this.group.visible = false;
    this.z0 = Math.min(a.z, b.z) - MONORAIL_REACH - HALF - NOSE;
    this.z1 = Math.max(a.z, b.z) + MONORAIL_REACH + HALF + NOSE;
    this.emitter = { kind: 'maglev', pos: { x: a.x, y: a.y + 1, z: 0 }, radius: EMITTER_RADIUS.maglev, gain: 0.9, seed: 0.5, ref: 9, moving: true, off: true, level: 0, pitch: 1 };
  }

  update(t: number) {
    const run = Math.floor(t / EVERY),
      at = (t - run * EVERY) * SPEED,
      len = this.z1 - this.z0,
      on = at < len;
    this.group.visible = on;
    this.emitter.off = !on;
    if (!on) return;
    const z = run % 2 ? this.z1 - at : this.z0 + at;
    this.group.position.z = z;
    this.emitter.pos.z = z;
    // Ein- und Ausfahrt der Hallen: dort leise
    this.emitter.level = Math.min(1, at / 40, (len - at) / 40);
    this.emitter.pitch = 0.94 + 0.08 * Math.min(1, at / 80);
  }

  dispose() {
    for (const g of this.geometries) g.dispose();
    this.group.removeFromParent();
  }
}
