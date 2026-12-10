// Fahrer für KI-Autos und Streifenwagen: in den nächsten Autos um die Kamera sitzt eine echte,
// animierte Figur am Steuer (statt der dunklen Silhouette). Die Figuren kommen aus einem kleinen
// Vorrat und wandern von Auto zu Auto – so kostet das nur wenige zusätzliche Figuren.
import * as THREE from 'three';
import { Character } from '../entities/Character';
import type { Vehicle } from '../entities/Vehicle';
import { civilianOutfit, policeOutfit } from './Factions';

const RANGE = 34;
const EVERY = 0.35;

interface PoolDriver {
  ch: Character;
  police: boolean;
  car: Vehicle | null;
  /** Aussehen (Saat), damit ein herausgezerrter Fahrer genauso aussieht */
  seed: number;
}

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

export class NpcDrivers {
  private pool: PoolDriver[] = [];
  private t = 0;
  private seed = 4100;

  /** @param max wie viele Autos gleichzeitig einen echten Fahrer bekommen (nach Grafikstufe) */
  constructor(public max: number) {}

  update(dt: number, viewer: THREE.Vector3, civil: readonly Vehicle[], police: readonly Vehicle[]): void {
    this.t -= dt;
    // Fahrer, die ihr Auto verloren haben (Auto weg, Spieler hat es übernommen) → zurück in den Vorrat
    for (const d of this.pool) {
      if (d.car && d.car.seatOf(d.ch) !== 0) {
        d.ch.seatedIn?.unseat(d.ch);
        d.ch.object.removeFromParent();
        d.car = null;
      }
    }
    if (this.t > 0) return;
    this.t = EVERY;
    const want: { v: Vehicle; police: boolean; d: number }[] = [];
    const add = (v: Vehicle, isPolice: boolean) => {
      if (!v.seatCount || v.playerDriven) return;
      const d = v.position.distanceToSquared(viewer);
      if (d < RANGE * RANGE) want.push({ v, police: isPolice, d });
    };
    for (const v of civil) if (v.occupied) add(v, false);
    for (const v of police) add(v, true);
    want.sort((a, b) => a.d - b.d);
    const chosen = new Set(want.slice(0, this.max).map((w) => w.v));
    // nicht mehr gewählte Autos freigeben
    for (const d of this.pool) {
      if (d.car && !chosen.has(d.car)) {
        d.car.unseat(d.ch);
        d.ch.object.removeFromParent();
        d.car = null;
      }
    }
    // neue Autos besetzen (höchstens eine neue Figur pro Durchgang – das Erzeugen kostet etwas)
    let created = false;
    for (const w of want.slice(0, this.max)) {
      if (this.pool.some((d) => d.car === w.v)) continue;
      if (w.v.freeSeat(0) !== 0) continue; // dort sitzt schon jemand Echtes
      let d = this.pool.find((q) => !q.car && q.police === w.police);
      if (!d) {
        if (created || this.pool.filter((q) => q.police === w.police).length >= this.max) continue;
        created = true;
        const seed = this.seed++;
        const outfit = w.police ? policeOutfit(seed) : civilianOutfit(seed);
        d = { ch: new Character(w.police ? 'police' : 'civilian', outfit, 100, null), police: w.police, car: null, seed };
        d.ch.inVehicle = true;
        this.pool.push(d);
      }
      if (w.v.seat(0, d.ch)) d.car = w.v;
    }
  }

  /**
   * Auto wird geklaut: der sichtbare Fahrer verlässt den Sitz. Gibt zurück, wo er saß und wie er
   * aussah – daraus macht das Spiel einen flüchtenden Passanten, der vom Sitz herausrutscht.
   */
  takeOut(v: Vehicle): { seed: number; from: THREE.Vector3; yaw: number } | null {
    const d = this.pool.find((q) => q.car === v && !q.police);
    if (!d) return null;
    const root = d.ch.object;
    root.updateMatrixWorld(true);
    const from = root.getWorldPosition(new THREE.Vector3());
    const yaw = _e.setFromQuaternion(root.getWorldQuaternion(_q), 'YXZ').y;
    v.unseat(d.ch);
    root.removeFromParent();
    d.car = null;
    return { seed: d.seed, from, yaw };
  }

  /** alle Fahrer weg (Stufe geändert, Spiel neu) */
  clear(): void {
    for (const d of this.pool) {
      d.ch.seatedIn?.unseat(d.ch);
      d.ch.dispose();
    }
    this.pool.length = 0;
  }
}
