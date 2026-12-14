// Jobcenter: echte Arbeit für ehrliches Geld. Jeder Job ist eine Tour mit Dienstfahrzeug, die am
// Betriebshof beginnt und endet – Pakete an Haustüren, Müllcontainer leeren, Bushaltestellen
// anfahren, Fracht durch die Stadt bringen. Angeln geht ohne Fahrzeug an den Stegen am Strand.
import * as THREE from 'three';
import { Character } from '../entities/Character';
import type { Vehicle, VehicleKind } from '../entities/Vehicle';
import type { GameContext } from './Context';
import { civilianOutfit } from './Factions';
import { addItem, count, takeItem } from './Items';
import type { MenuItem } from '../ui/Chat';

export type WorkId = 'parcel' | 'trash' | 'shuttle' | 'freight' | 'fishing';
export const WORK_IDS: readonly WorkId[] = ['parcel', 'trash', 'shuttle', 'freight', 'fishing'];

export interface WorkDef {
  id: WorkId;
  name: string;
  icon: string;
  /** ab diesem Level freigeschaltet */
  level: number;
  text: string;
  pay: string;
  car: { kind: VehicleKind; color: string } | null;
}

export const PAY = {
  parcel: 55, parcelPerM: 0.2, parcelBonus: 120,
  bin: 40, unload: 150,
  stop: 70, punctual: 30, shuttleBonus: 100,
  freightBase: 150, freightPerM: 1.1, freightFarPerM: 0.6,
  fish: 45, bigfish: 160, rod: 90,
} as const;

export const WORK_DEFS: Record<WorkId, WorkDef> = {
  parcel: { id: 'parcel', name: 'Paketdienst', icon: '📦', level: 1, car: { kind: 'van', color: '#2a6fdb' },
    text: 'Lieferwagen am Betriebshof, 6 Pakete. Vor dem Haus parken, aussteigen, Paket an die Tür bringen.',
    pay: `${PAY.parcel} $ pro Paket + Weg · ${PAY.parcelBonus} $ Tourbonus` },
  trash: { id: 'trash', name: 'Müllabfuhr', icon: '🗑️', level: 1, car: { kind: 'van', color: '#2f9e44' },
    text: 'Müllcontainer an den Straßen leeren. Wenn der Wagen voll ist: zurück zum Wertstoffhof und abladen.',
    pay: `${PAY.bin} $ pro Container · ${PAY.unload} $ beim Abladen` },
  shuttle: { id: 'shuttle', name: 'Shuttle-Fahrer', icon: '🚌', level: 2, car: { kind: 'van', color: '#f4f4f4' },
    text: 'Linienfahrt: 5 Haltestellen nach Fahrplan. An jeder Haltestelle anhalten, bis alle ein- und ausgestiegen sind.',
    pay: `${PAY.stop} $ pro Halt + ${PAY.punctual} $ pünktlich · ${PAY.shuttleBonus} $ Linienbonus` },
  freight: { id: 'freight', name: 'Spedition', icon: '🚚', level: 3, car: { kind: 'van', color: '#3b3f46' },
    text: 'Fracht zum Kunden – quer durch Solara Bay oder über Land nach Palmvale und Sierra Rosa. Pünktlich gibt Bonus, Unfälle beschädigen die Ware.',
    pay: `${PAY.freightBase} $ + ${PAY.freightPerM} $ pro Meter (über Land ${PAY.freightFarPerM} $) · +25 % pünktlich` },
  fishing: { id: 'fishing', name: 'Angeln', icon: '🎣', level: 1, car: null,
    text: 'Angel kaufen, an einem Steg am Strand auswerfen und beim Biss schnell ziehen. Fang am Fischmarkt verkaufen.',
    pay: `Fisch ${PAY.fish} $ · großer Fang ${PAY.bigfish} $` },
};

/** null = darf, sonst der Grund */
export function workLocked(id: WorkId, level: number): string | null {
  const need = WORK_DEFS[id].level;
  return level >= need ? null : `ab Level ${need}`;
}

type P = { x: number; z: number };

/** Nächster-Nachbar-Reihenfolge ab start (Indizes in pts) */
export function orderRoute(start: P, pts: readonly P[]): number[] {
  const left = pts.map((_, i) => i);
  const out: number[] = [];
  let at = start;
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((i, k) => {
      const d = Math.hypot(pts[i].x - at.x, pts[i].z - at.z);
      if (d < bd) { bd = d; bi = k; }
    });
    const i = left.splice(bi, 1)[0];
    out.push(i);
    at = pts[i];
  }
  return out;
}

/** n Punkte aus pool wählen: im Umkreis maxR von start, untereinander ≥ gap Abstand (zufällige Reihenfolge per rnd) */
export function pickSpread<T extends P>(pool: readonly T[], start: P, n: number, minR: number, maxR: number, gap: number, rnd: () => number): T[] {
  const cand = pool.filter((p) => {
    const d = Math.hypot(p.x - start.x, p.z - start.z);
    return d >= minR && d <= maxR;
  });
  for (let i = cand.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [cand[i], cand[j]] = [cand[j], cand[i]];
  }
  const out: T[] = [];
  for (const c of cand) {
    if (out.length >= n) break;
    if (out.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < gap)) continue;
    out.push(c);
  }
  return out;
}

/** Fracht: Grundlohn + Strecke, pünktlich +25 %, Schaden (0..1 verlorene Fahrzeug-Gesundheit) kostet bis 60 % */
export function freightPay(dist: number, onTime: boolean, damage: number): number {
  // ab 600 m (Überland) gibt es pro Meter etwas weniger
  let pay = PAY.freightBase + Math.min(dist, 600) * PAY.freightPerM + Math.max(0, dist - 600) * PAY.freightFarPerM;
  if (onTime) pay *= 1.25;
  pay *= 1 - Math.min(0.6, Math.max(0, damage) * 2);
  return Math.round(pay);
}

/** Paket: Grundlohn + Weg seit dem letzten Halt */
export function parcelPay(legMeters: number): number {
  return Math.round(PAY.parcel + Math.min(400, Math.max(0, legMeters)) * PAY.parcelPerM);
}

export type Catch = 'fish' | 'bigfish' | 'junk';
/** Was beißt? r ∈ [0,1) */
export function rollCatch(r: number): Catch {
  if (r < 0.14) return 'bigfish';
  if (r < 0.78) return 'fish';
  return 'junk';
}

/** Verkaufswert des Fangs im Rucksack */
export function catchValue(fish: number, big: number): number {
  return fish * PAY.fish + big * PAY.bigfish;
}

/** Wartezeit bis zum Biss (Sekunden), r ∈ [0,1) */
export function biteDelay(r: number): number {
  return 3 + r * 6;
}
/** so lange hat man Zeit zu ziehen */
export const BITE_WINDOW = 1.4;

const JUNK = ['einen alten Stiefel', 'eine rostige Dose', 'ein Büschel Seetang', 'eine Sonnenbrille (kaputt)'];
const FREIGHT = ['Kühlware', 'Möbel', 'Elektronik (zerbrechlich)', 'Baustoffe', 'Getränkepaletten', 'Ersatzteile'];

interface Stop {
  p: THREE.Vector3;
  heading?: number;
  /** Zeitplan (Shuttle) */
  due?: number;
}

/** Was die Jobs vom Spiel brauchen */
export interface WorkHost extends GameContext {
  readonly car: Vehicle | null;
  readonly onDuty: boolean;
  spawnWorkCar(kind: VehicleKind, color: string, at: THREE.Vector3, heading: number): Vehicle;
  sound(kind: 'cash' | 'bad' | 'click'): void;
  menu(title: string, text: string, items: MenuItem[]): void;
  setWaypoint(p: { x: number; z: number } | null, label?: string): void;
}

export class WorkJobs {
  active: WorkId | null = null;
  phase: 'run' | 'return' = 'run';
  private stops: Stop[] = [];
  idx = 0;
  van: Vehicle | null = null;
  private load = 0;
  private dwell = 0;
  private clock = 0;
  private deadline = 0;
  private startHealth = 1;
  private legFrom = new THREE.Vector3();
  private freightName = '';
  private freightDist = 0;
  private marker: THREE.Mesh;
  private carry: THREE.Mesh;
  /** folgt der Spielfigur (nicht angehängt: das Modell wird beim Umziehen ausgetauscht) */
  private hold = new THREE.Group();
  // Angeln
  fishPhase: 'none' | 'cast' | 'bite' = 'none';
  private fishT = 0;
  private fishSpot: THREE.Vector3 | null = null;
  private rod: THREE.Group;
  private line: THREE.Line;
  private bobber: THREE.Mesh;
  private vendor: Character;
  private rnd = Math.random;

  constructor(private h: WorkHost) {
    this.marker = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 2.5, 32, 1, true).translate(0, 1.25, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 3, 1.6), transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    this.marker.visible = false;
    h.scene.add(this.marker);
    // Paket in den Händen
    this.carry = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.34), new THREE.MeshStandardMaterial({ color: '#d2a56c', roughness: 0.85 }));
    this.carry.position.set(0, 1.08, 0.4);
    this.carry.visible = false;
    this.hold.add(this.carry);
    h.scene.add(this.hold);
    // Angel, Schnur, Pose
    this.rod = new THREE.Group();
    const rodMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.025, 2.6, 6).translate(0, 1.3, 0), new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.4 }));
    rodMesh.rotation.x = 0.95;
    rodMesh.position.set(0.22, 1.0, 0.25);
    this.rod.add(rodMesh);
    const reel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#c9ccd1', metalness: 0.8, roughness: 0.3 }));
    reel.position.set(0.22, 1.1, 0.4);
    this.rod.add(reel);
    this.rod.visible = false;
    this.hold.add(this.rod);
    this.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: '#e8e8e8', transparent: true, opacity: 0.7 }));
    this.line.frustumCulled = false;
    this.line.visible = false;
    h.scene.add(this.line);
    this.bobber = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshStandardMaterial({ color: '#ff3b3b', emissive: new THREE.Color('#ff2020'), emissiveIntensity: 0.4 }));
    this.bobber.visible = false;
    h.scene.add(this.bobber);
    // Fischhändlerin hinter der Theke
    this.vendor = new Character('civilian', { ...civilianOutfit(424242), body: 'f', jacket: '#e9eef2', shortSleeves: true, pants: '#1f3b57', shorts: false, headwear: 'cap', accent: '#1f7fa8' }, 100, null, 'Fischhändlerin Mara');
    const m = h.city.fishMarketPoint;
    this.vendor.object.position.set(m.x + 2.0, 0, m.z);
    this.vendor.heading = -Math.PI / 2;
    this.vendor.object.rotation.y = this.vendor.heading;
    h.scene.add(this.vendor.object);
  }

  get def(): WorkDef | null {
    return this.active ? WORK_DEFS[this.active] : null;
  }

  /** GPS-Ziel */
  get waypoint(): THREE.Vector3 | null {
    if (!this.active) return null;
    if (this.phase === 'return') return this.h.city.depotPoint;
    return this.stops[this.idx]?.p ?? null;
  }

  /** Text fürs HUD */
  get objective(): string | null {
    const a = this.active;
    if (!a) return this.fishPhase === 'bite' ? '🎣 Biss! Jetzt ziehen!' : this.fishPhase === 'cast' ? '🎣 Warten auf einen Biss …' : null;
    const d = WORK_DEFS[a];
    if (this.phase === 'return') return `${d.icon} ${a === 'trash' ? `Wagen voll (${this.load}) – zum Wertstoffhof, abladen` : 'Tour fertig – zurück zum Betriebshof'}`;
    const n = this.stops.length;
    const dw = this.dwell > 0 ? ` · ${Math.round(Math.min(1, this.dwell / this.dwellNeed()) * 100)} %` : '';
    if (a === 'parcel') return `📦 Paket ${this.idx + 1}/${n}: parken, aussteigen, an die Tür bringen`;
    if (a === 'trash') return `🗑️ Container ${this.idx + 1}/${n} leeren (Ladung ${this.load})`;
    if (a === 'shuttle') {
      const left = Math.round((this.stops[this.idx]?.due ?? 0) - this.clock);
      return `🚌 Haltestelle ${this.idx + 1}/${n} · ${left >= 0 ? `${left} s` : `${-left} s Verspätung`}${dw}`;
    }
    const left = Math.round(this.deadline - this.clock);
    return `🚚 ${this.freightName} → Kunde · ${left >= 0 ? `${left} s` : 'zu spät'} · Ware ${Math.round(this.cargoState() * 100)} %${dw}`;
  }

  private dwellNeed(): number {
    return this.active === 'freight' ? 3 : 2.5;
  }

  private cargoState(): number {
    if (!this.van) return 1;
    return Math.max(0, 1 - Math.max(0, this.startHealth - this.van.health) * 2);
  }

  /** Job am Jobcenter annehmen. null = ok, sonst Grund */
  start(id: WorkId): string | null {
    const h = this.h;
    const lock = workLocked(id, h.state.level);
    if (lock) return `${WORK_DEFS[id].name}: ${lock}`;
    if (h.onDuty) return 'Du bist im Dienst – melde dich erst ab (Handy → Dienst).';
    if (this.active) return `Du arbeitest schon: ${WORK_DEFS[this.active].name}. Erst beenden.`;
    if (id === 'fishing') {
      const s = h.city.fishSpots;
      return s.length ? null : 'Keine Angelplätze.';
    }
    const depot = h.city.depotPoint;
    const stops = this.plan(id);
    if (!stops.length) return 'Gerade keine Aufträge – versuch es gleich nochmal.';
    const def = WORK_DEFS[id];
    this.van = h.spawnWorkCar(def.car!.kind, def.car!.color, depot, h.city.depotHeading);
    this.startHealth = this.van.health;
    this.active = id;
    this.phase = 'run';
    this.stops = stops;
    this.idx = 0;
    this.load = 0;
    this.dwell = 0;
    this.clock = 0;
    this.legFrom.copy(depot);
    if (id === 'freight') {
      const dist = depot.distanceTo(stops[0].p);
      this.freightDist = dist;
      this.freightName = FREIGHT[Math.floor(this.rnd() * FREIGHT.length)];
      this.deadline = Math.round(dist / 8.5 + 40);
    }
    if (id === 'shuttle') {
      let t = 0, at = depot.clone();
      for (const s of stops) { t += at.distanceTo(s.p) / 8 + 18; s.due = Math.round(t); at = s.p; }
    }
    this.showMarker();
    h.bus.emit('toast', { text: `${def.icon} ${def.name}: Wagen steht in der Ladezone – los geht's!`, kind: 'good' });
    return null;
  }

  private plan(id: WorkId): Stop[] {
    const c = this.h.city;
    const depot = c.depotPoint;
    if (id === 'parcel') {
      const pool: P[] = [];
      for (const b of c.blocks) {
        if (b.hq || b.police || b.hospital || b.tuning || b.jobcenter) continue;
        for (const u of [0.3, 0.7]) {
          pool.push({ x: b.x0 + (b.x1 - b.x0) * u, z: b.z1 - 2.7 }, { x: b.x0 + (b.x1 - b.x0) * u, z: b.z0 + 2.7 });
          pool.push({ x: b.x1 - 2.7, z: b.z0 + (b.z1 - b.z0) * u }, { x: b.x0 + 2.7, z: b.z0 + (b.z1 - b.z0) * u });
        }
      }
      for (const p of c.properties) pool.push({ x: p.door.x, z: p.door.z });
      return this.route(pickSpread(pool, depot, 6, 40, 260, 45, this.rnd), (p) => new THREE.Vector3(p.x, c.groundHeight(p.x, p.z), p.z));
    }
    if (id === 'trash') {
      return this.route(pickSpread(c.dumpsterSpots, depot, 6, 30, 240, 35, this.rnd), (p) => new THREE.Vector3(p.x, c.groundHeight(p.x, p.z), p.z));
    }
    if (id === 'shuttle') {
      const all = c.busStopSpots;
      if (all.length < 3) return [];
      const n = Math.min(5, all.length);
      const out: Stop[] = [];
      const used = new Set<number>();
      let at: P = depot;
      for (let k = 0; k < n; k++) {
        let bi = -1, bd = Infinity;
        all.forEach((s, i) => {
          if (used.has(i)) return;
          const d = Math.hypot(s.x - at.x, s.z - at.z);
          if (d >= 50 && d < bd) { bd = d; bi = i; }
        });
        if (bi < 0) break;
        used.add(bi);
        const s = all[bi];
        out.push({ p: new THREE.Vector3(s.x, 0, s.z), heading: s.heading });
        at = s;
      }
      return out;
    }
    if (id === 'freight') {
      const pool: P[] = [];
      for (const b of c.blocks) for (const [x, z] of [[b.x0 + 2, b.z0 - 3], [b.x1 + 3, b.z1 - 2], [b.cx, b.z1 + 3], [b.x0 - 3, b.cz]]) pool.push({ x, z });
      // jede zweite Fuhre geht über Land zu einem Laden in Palmvale oder Sierra Rosa
      const land = c.robSpots.filter((r) => Math.hypot(r.x - depot.x, r.z - depot.z) > 700);
      if (land.length && this.rnd() < 0.5) {
        const r = land[Math.floor(this.rnd() * land.length)];
        return [{ p: new THREE.Vector3(r.x + r.nx * 6, 0, r.z + r.nz * 6) }];
      }
      const far = pickSpread(pool, depot, 1, 200, 600, 0, this.rnd);
      return far.map((p) => ({ p: new THREE.Vector3(p.x, 0, p.z) }));
    }
    return [];
  }

  private route(pts: P[], toV: (p: P) => THREE.Vector3): Stop[] {
    const order = orderRoute(this.h.city.depotPoint, pts);
    return order.map((i) => ({ p: toV(pts[i]) }));
  }

  private showMarker(): void {
    const w = this.waypoint;
    this.marker.visible = !!w;
    if (!w) return;
    this.marker.position.copy(w);
    const big = this.phase === 'return' || this.active === 'shuttle' || this.active === 'freight';
    // flacher Ring am Boden (die GPS-Säule zeigt das Ziel von Weitem)
    this.marker.scale.set(big ? 3.4 : 1.0, 0.16, big ? 3.4 : 1.0);
  }

  /** Aktion für den Knopf (zu Fuß) – Paket abgeben, Container leeren, Angeln, Fisch verkaufen */
  action(p: THREE.Vector3): { label: string; run: () => void } | null {
    const h = this.h;
    // Angeln
    const spot = h.city.fishSpots.find((s) => Math.hypot(s.x - p.x, s.z - p.z) < 1.8);
    if (this.fishPhase === 'bite') return { label: '🎣 Ziehen!', run: () => this.reel() };
    if (this.fishPhase === 'cast') return { label: 'Einholen', run: () => this.stopFishing('Schnur eingeholt') };
    if (spot) {
      return count(h.state.items, 'rod')
        ? { label: '🎣 Auswerfen', run: () => this.cast(spot) }
        : { label: 'Angel fehlt', run: () => h.bus.emit('toast', { text: `Eine Angel gibt es am Fischmarkt oder im Jobcenter (${PAY.rod} $)`, kind: 'info' }) };
    }
    if (p.distanceTo(h.city.fishMarketPoint) < 2.4) return { label: 'Fischmarkt', run: () => this.market() };
    // Tour-Halte zu Fuß
    if (!this.active || this.phase !== 'run') return null;
    const s = this.stops[this.idx];
    if (!s || (this.active !== 'parcel' && this.active !== 'trash')) return null;
    if (Math.hypot(s.p.x - p.x, s.p.z - p.z) > 2.2) return null;
    const near = !!this.van && this.van.position.distanceTo(p) < 45;
    if (this.active === 'parcel') return { label: near ? 'Paket abgeben' : 'Paket ist im Wagen', run: () => near ? this.deliver() : h.bus.emit('toast', { text: 'Park den Lieferwagen näher – das Paket liegt drin', kind: 'bad' }) };
    return { label: near ? 'Container leeren' : 'Wagen zu weit weg', run: () => near ? this.empty() : h.bus.emit('toast', { text: 'Fahr den Müllwagen näher heran', kind: 'bad' }) };
  }

  private deliver(): void {
    const h = this.h;
    const s = this.stops[this.idx];
    const pay = parcelPay(this.legFrom.distanceTo(s.p));
    this.legFrom.copy(s.p);
    h.reward(6, pay, s.p);
    h.sound('cash');
    h.bus.emit('toast', { text: `📦 Zugestellt – ${pay} $`, kind: 'good' });
    this.next();
  }

  private empty(): void {
    const h = this.h;
    const s = this.stops[this.idx];
    this.load++;
    h.reward(5, PAY.bin, s.p);
    h.sound('click');
    h.bus.emit('toast', { text: `🗑️ Container geleert (+${PAY.bin} $) – Ladung ${this.load}`, kind: 'good' });
    this.next();
  }

  private next(): void {
    this.idx++;
    this.dwell = 0;
    if (this.idx >= this.stops.length) {
      this.phase = 'return';
      this.h.bus.emit('toast', { text: this.active === 'trash' ? 'Wagen voll – ab zum Wertstoffhof!' : 'Alle Halte geschafft – zurück zum Betriebshof', kind: 'info' });
    }
    this.showMarker();
  }

  /** Tour beenden (Knopf im Menü / Handy) */
  quit(reason = 'Job beendet'): void {
    if (!this.active) return;
    this.h.bus.emit('toast', { text: reason, kind: 'info' });
    this.reset();
  }

  private reset(): void {
    this.active = null;
    this.stops = [];
    this.idx = 0;
    this.dwell = 0;
    this.marker.visible = false;
    this.carry.visible = false;
  }

  private finish(): void {
    const h = this.h;
    const a = this.active!;
    let pay = 0, xp = 20;
    if (a === 'parcel') pay = PAY.parcelBonus;
    else if (a === 'trash') { pay = PAY.unload; xp = 10 + this.load * 3; }
    else if (a === 'shuttle') pay = PAY.shuttleBonus;
    h.state.workShifts = (h.state.workShifts ?? 0) + 1;
    h.reward(xp, pay, h.city.depotPoint);
    h.sound('cash');
    h.bus.emit('toast', { text: `${WORK_DEFS[a].icon} Schicht beendet: +${pay} $ – nächste Tour im Jobcenter`, kind: 'level' });
    this.reset();
    h.save();
  }

  update(dt: number): void {
    const h = this.h;
    this.marker.rotation.y += dt;
    const po = h.player.object;
    this.hold.position.copy(po.position);
    this.hold.rotation.y = po.rotation.y;
    this.hold.visible = po.visible && !h.car;
    this.updateFishing(dt);
    this.updateVendor(dt);
    const a = this.active;
    if (!a) return;
    this.clock += dt;
    const van = this.van;
    if (!van || !van.object.parent) { this.quit('Dienstwagen ist weg – Tour abgebrochen'); return; }
    const car = h.car;
    const inVan = car === van;
    const p = h.player.position;
    // Paket in der Hand: zu Fuß zwischen Wagen und Haustür
    const s = this.stops[this.idx];
    this.carry.visible = a === 'parcel' && this.phase === 'run' && !car && !!s && van.position.distanceTo(p) < 45 && s.p.distanceTo(p) < 45;
    if (this.phase === 'return') {
      if (inVan && van.position.distanceTo(h.city.depotPoint) < 7 && Math.abs(van.speed) < 2) this.finish();
      return;
    }
    if (!s || !inVan) { this.dwell = 0; return; }
    if (a === 'shuttle' || a === 'freight') {
      const ok = van.position.distanceTo(s.p) < (a === 'freight' ? 9 : 7) && Math.abs(van.speed) < 1.2;
      this.dwell = ok ? this.dwell + dt : 0;
      if (this.dwell < this.dwellNeed()) return;
      if (a === 'shuttle') {
        const late = this.clock > (s.due ?? 0);
        const pay = PAY.stop + (late ? 0 : PAY.punctual);
        h.reward(7, pay, s.p);
        h.sound('cash');
        h.bus.emit('toast', { text: late ? `🚌 Halt erledigt – ${pay} $ (verspätet)` : `🚌 Pünktlich! ${pay} $`, kind: 'good' });
        this.next();
        return;
      }
      const onTime = this.clock <= this.deadline;
      const dmg = Math.max(0, this.startHealth - van.health);
      const pay = freightPay(this.freightDist, onTime, dmg);
      h.state.workShifts = (h.state.workShifts ?? 0) + 1;
      h.reward(Math.round(25 + this.freightDist * 0.05), pay, s.p);
      h.sound('cash');
      h.bus.emit('toast', { text: `🚚 ${this.freightName} geliefert: ${pay} $${onTime ? ' (pünktlich +25 %)' : ' (zu spät)'}${dmg > 0.02 ? ` · Ware ${Math.round(this.cargoState() * 100)} %` : ''}`, kind: 'level' });
      this.reset();
      h.save();
    }
  }

  // ---------------------------------------------------------------- Angeln

  private cast(spot: THREE.Vector3): void {
    if (this.h.car) return;
    this.fishSpot = spot;
    this.fishPhase = 'cast';
    this.fishT = biteDelay(this.rnd());
    const pl = this.h.player;
    pl.heading = Math.PI / 2; // Blick aufs Meer (+x)
    this.rod.visible = this.line.visible = this.bobber.visible = true;
    this.bobber.position.set(spot.x + 6 + this.rnd() * 3, -0.1, spot.z + (this.rnd() - 0.5) * 3);
    this.h.sound('click');
  }

  private reel(): void {
    const h = this.h;
    const c = rollCatch(this.rnd());
    this.stopFishing();
    if (c === 'junk') {
      h.bus.emit('toast', { text: `🎣 Du ziehst ${JUNK[Math.floor(this.rnd() * JUNK.length)]} heraus …`, kind: 'info' });
      h.reward(2, 0);
      return;
    }
    if (!addItem(h.state.items, c)) {
      h.bus.emit('toast', { text: '🧊 Kühlbox voll – erst am Fischmarkt verkaufen', kind: 'bad' });
      return;
    }
    h.reward(c === 'bigfish' ? 12 : 5, 0, this.bobber.position);
    h.sound('cash');
    h.bus.emit('toast', { text: c === 'bigfish' ? '🐟 Riesenfang! Ein großer Barsch' : '🐟 Fisch gefangen', kind: 'good' });
    h.save();
  }

  stopFishing(msg?: string): void {
    if (this.fishPhase === 'none') return;
    this.fishPhase = 'none';
    this.fishSpot = null;
    this.rod.visible = this.line.visible = this.bobber.visible = false;
    if (msg) this.h.bus.emit('toast', { text: msg, kind: 'info' });
  }

  private updateFishing(dt: number): void {
    if (this.fishPhase === 'none') return;
    const pl = this.h.player;
    if (this.h.car || !pl.alive || !this.fishSpot || pl.position.distanceTo(this.fishSpot) > 2.6) { this.stopFishing('Angel eingepackt'); return; }
    this.fishT -= dt;
    const t = performance.now() / 1000;
    const b = this.bobber.position;
    if (this.fishPhase === 'cast') {
      b.y = -0.08 + Math.sin(t * 2.2) * 0.03;
      if (this.fishT <= 0) {
        this.fishPhase = 'bite';
        this.fishT = BITE_WINDOW;
        this.h.sound('click');
      }
    } else {
      b.y = -0.2 + Math.sin(t * 28) * 0.06;
      if (this.fishT <= 0) {
        this.stopFishing();
        this.h.bus.emit('toast', { text: '🐟 Zu langsam – der Fisch ist weg', kind: 'bad' });
        return;
      }
    }
    // Schnur von der Rutenspitze zur Pose
    const tip = new THREE.Vector3(0.22, 1.0 + Math.cos(0.95) * 2.6, 0.25 + Math.sin(0.95) * 2.6);
    this.hold.updateMatrixWorld();
    this.hold.localToWorld(tip);
    const pos = this.line.geometry.attributes.position as THREE.BufferAttribute;
    pos.setXYZ(0, tip.x, tip.y, tip.z);
    pos.setXYZ(1, b.x, b.y, b.z);
    pos.needsUpdate = true;
  }

  private updateVendor(dt: number): void {
    const v = this.vendor;
    const p = this.h.player.position;
    const m = this.h.city.fishMarketPoint;
    if (Math.abs(p.x - m.x) + Math.abs(p.z - m.z) > 90) return;
    const dx = p.x - v.object.position.x, dz = p.z - v.object.position.z;
    const want = Math.hypot(dx, dz) < 8 ? Math.atan2(dx, dz) : -Math.PI / 2;
    let d = want - v.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    v.heading += d * Math.min(1, dt * 3);
    v.object.rotation.y = v.heading;
    v.model.update(dt, 0);
  }

  /** Fischmarkt: Fang verkaufen, Angel kaufen */
  private market(): void {
    const h = this.h;
    const f = count(h.state.items, 'fish'), b = count(h.state.items, 'bigfish');
    const items: MenuItem[] = [];
    if (f + b) items.push({ label: `🐟 Fang verkaufen (${f} Fisch${b ? `, ${b} groß` : ''}) · ${catchValue(f, b)} $`, run: () => this.sellCatch() });
    else items.push({ label: '🐟 Nichts zu verkaufen – erst angeln', disabled: true, run: () => undefined });
    if (!count(h.state.items, 'rod')) items.push({ label: `🎣 Angel kaufen · ${PAY.rod} $`, disabled: h.state.cash < PAY.rod, run: () => this.buyRod() });
    items.push({ label: '📍 Nächster Angelplatz (GPS)', run: () => this.gpsFishing() });
    h.menu('🐟 Fischmarkt', `Mara kauft frischen Fang: Fisch ${PAY.fish} $, großer Fang ${PAY.bigfish} $.`, items);
  }

  sellCatch(): void {
    const h = this.h;
    let f = 0, b = 0;
    while (takeItem(h.state.items, 'fish')) f++;
    while (takeItem(h.state.items, 'bigfish')) b++;
    const cash = catchValue(f, b);
    if (!cash) return;
    h.reward(f * 2 + b * 5, cash, h.city.fishMarketPoint);
    h.sound('cash');
    h.bus.emit('toast', { text: `🐟 Fang verkauft: ${cash} $`, kind: 'good' });
    h.save();
  }

  buyRod(): string | null {
    const h = this.h;
    if (count(h.state.items, 'rod')) return 'Du hast schon eine Angel.';
    if (h.state.cash < PAY.rod) return 'Zu wenig Geld.';
    if (!addItem(h.state.items, 'rod')) return 'Rucksack voll.';
    h.state.cash -= PAY.rod;
    h.sound('cash');
    h.bus.emit('toast', { text: '🎣 Angel gekauft – ab zum Steg!', kind: 'good' });
    h.save();
    return null;
  }

  /** nächster Angelplatz */
  nearestFishSpot(): THREE.Vector3 | null {
    const p = this.h.player.position;
    let best: THREE.Vector3 | null = null;
    for (const s of this.h.city.fishSpots) if (!best || s.distanceTo(p) < best.distanceTo(p)) best = s;
    return best;
  }

  private gpsFishing(): void {
    const s = this.nearestFishSpot();
    if (s) this.h.setWaypoint({ x: s.x, z: s.z }, 'Angelplatz');
  }
}
