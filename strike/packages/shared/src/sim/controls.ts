import { dirFromAngles, q2, type Vec3 } from '../math';
import { MOVEMENT } from '../config';
import type { SimEvent } from '../protocol';
import type { CollisionWorld } from '../world/collision';
import type { GateDef, MapDef, SwitchDef, Zone } from '../world/types';

/**
 * Schaltbare Anlagen einer Map: Schotts (zwei Flügel, die eine Öffnung schließen) und Bewässerung (Nebel aus festen
 * Düsen). Jeder lebende Spieler kann jeden Schalter mit der Benutzen-Taste drücken. Der Server entscheidet; im
 * Snapshot steht nur ein kleiner Zustand, aus dem der Client Kollision, Bild und Anzeige ableitet.
 */
export const CONTROLS = {
  /** Reichweite ab Auge und wie weit der Blick am Kasten vorbeigehen darf (m) */
  reach: 2.1,
  aim: 0.42,
  /** Mindestabstand zweier Schaltvorgänge am selben Schott (s) */
  gateGap: 0.6,
  /** Ein Flügel fährt in so vielen Stufen zu, jede dauert `stepTime` Sekunden */
  steps: 6,
  stepTime: 0.2,
  /** Nebel: Dauer einer Wolke, Abstand zwischen zwei Düsen, Pause bis zum nächsten Mal (s) */
  mistTime: 11,
  mistStagger: 0.3,
  mistPause: 45,
} as const;

/** Kennung einer Stufe in der Kollisionswelt: von beiden Laibungen zur Mitte gezählt */
export const gateSliceId = (gate: string, k: number, side: 0 | 1) => `gate:${gate}:${k}:${side}`;

/** Kollisionskörper der Stufe k (0 = an der Laibung) auf Seite a0 (0) oder a1 (1) */
export function gateSlice(g: GateDef, k: number, side: 0 | 1): Zone {
  const w = (g.a1 - g.a0) / 2 / CONTROLS.steps;
  const s0 = side ? g.a1 - (k + 1) * w : g.a0 + k * w,
    s1 = s0 + w;
  return g.axis === 'x' ? { min: { x: s0, y: g.y0, z: g.c - g.t / 2 }, max: { x: s1, y: g.y1, z: g.c + g.t / 2 } } : { min: { x: g.c - g.t / 2, y: g.y0, z: s0 }, max: { x: g.c + g.t / 2, y: g.y1, z: s1 } };
}
/** Mitte der Öffnung auf Brusthöhe */
export const gateCenter = (g: GateDef): Vec3 => (g.axis === 'x' ? { x: (g.a0 + g.a1) / 2, y: g.y0 + 1.2, z: g.c } : { x: g.c, y: g.y0 + 1.2, z: (g.a0 + g.a1) / 2 });

/**
 * Zustand im Snapshot: je Schott Stufe (0 = offen … steps = zu) + 16, wenn es gerade zufährt oder zu ist;
 * danach je Bewässerung der Tick, ab dem sie wieder bereit ist (0 = bereit). Fehlt, solange alles in Grundstellung ist.
 */
export type ControlSnap = number[];
export const gateStep = (v: number | undefined) => (v ?? 0) & 15;
export const gateClosing = (v: number | undefined) => ((v ?? 0) & 16) !== 0;

/** Überträgt den Zustand der Schotts auf eine Kollisionswelt */
export function applyGates(world: CollisionWorld, map: Pick<MapDef, 'gates'>, ct: ControlSnap | undefined) {
  map.gates?.forEach((g, i) => {
    const n = gateStep(ct?.[i]);
    for (let k = 0; k < CONTROLS.steps; k++) for (const side of [0, 1] as const) world.setEnabled(gateSliceId(g.id, k, side), k < n);
  });
}

export interface SwitchHit {
  kind: 'gate' | 'mist';
  /** Nummer in map.gates bzw. map.mists und Nummer des Schalters */
  i: number;
  s: number;
  sw: SwitchDef;
}

/** Der Schalter, den der Spieler gerade ansieht und erreicht. Server und Anzeige im Client nutzen dieselbe Regel. */
export function aimedSwitch(map: Pick<MapDef, 'gates' | 'mists'>, eye: Vec3, yaw: number, pitch: number): SwitchHit | null {
  if (!map.gates && !map.mists) return null;
  const d = dirFromAngles(yaw, pitch);
  let best: SwitchHit | null = null,
    miss: number = CONTROLS.aim;
  const test = (kind: SwitchHit['kind'], i: number, s: number, sw: SwitchDef) => {
    const x = sw.pos.x - eye.x,
      y = sw.pos.y - eye.y,
      z = sw.pos.z - eye.z;
    // nur von vorn: hinter der Wand sitzt der Schalter der anderen Seite
    if (x * Math.sin(sw.yaw) + z * Math.cos(sw.yaw) >= 0) return;
    const l2 = x * x + y * y + z * z;
    if (l2 > CONTROLS.reach * CONTROLS.reach) return;
    const along = x * d.x + y * d.y + z * d.z;
    if (along <= 0) return;
    const off = Math.sqrt(Math.max(0, l2 - along * along));
    if (off < miss) {
      miss = off;
      best = { kind, i, s, sw };
    }
  };
  map.gates?.forEach((g, i) => g.switches.forEach((sw, s) => test('gate', i, s, sw)));
  map.mists?.forEach((g, i) => g.switches.forEach((sw, s) => test('mist', i, s, sw)));
  return best;
}

interface Gate {
  step: number;
  closing: boolean;
  /** nächste Stufe frühestens */
  next: number;
  /** letzter Schaltvorgang */
  at: number;
}
interface Mist {
  readyTick: number;
  /** Düsen, die noch aufgehen: Zeit und Nummer */
  open: { at: number; n: number }[];
}

/** Was die Anlagen von der Simulation brauchen */
export interface ControlHost {
  readonly map: MapDef;
  readonly world: CollisionWorld;
  readonly time: number;
  readonly tick: number;
  readonly events: SimEvent[];
  /** Orte und Halbmesser von allem, was einem Flügel im Weg sein kann */
  obstacles(): Iterable<{ pos: Vec3; r: number }>;
  mist(at: Vec3): void;
}

export class Controls {
  readonly gates: Gate[];
  readonly mists: Mist[];

  constructor(private readonly sim: ControlHost) {
    this.gates = (sim.map.gates ?? []).map(() => ({ step: 0, closing: false, next: 0, at: -9 }));
    this.mists = (sim.map.mists ?? []).map(() => ({ readyTick: 0, open: [] }));
  }

  get any() {
    return this.gates.length + this.mists.length > 0;
  }

  /** Spieler drückt die Benutzen-Taste. true = ein Schalter hat reagiert */
  press(eye: Vec3, yaw: number, pitch: number, by: number): boolean {
    const hit = aimedSwitch(this.sim.map, eye, yaw, pitch);
    return !!hit && this.toggle(hit, by);
  }

  toggle(hit: SwitchHit, by: number): boolean {
    const { sim } = this;
    const p = hit.sw.pos;
    const click = () => sim.events.push({ e: 'snd', s: 'switch', x: q2(p.x), y: q2(p.y), z: q2(p.z), p: by });
    if (hit.kind === 'gate') {
      const g = this.gates[hit.i];
      if (sim.time - g.at < CONTROLS.gateGap) return false;
      g.at = sim.time;
      g.closing = !g.closing;
      g.next = sim.time + CONTROLS.stepTime;
      click();
      const c = gateCenter(sim.map.gates![hit.i]);
      sim.events.push({ e: 'snd', s: 'gate', x: q2(c.x), y: q2(c.y), z: q2(c.z) });
      return true;
    }
    const m = this.mists[hit.i];
    if (sim.tick < m.readyTick) return false;
    const def = sim.map.mists![hit.i];
    m.readyTick = sim.tick + Math.round(CONTROLS.mistPause * 64);
    m.open = def.nozzles.map((_, n) => ({ at: sim.time + 0.25 + n * CONTROLS.mistStagger, n }));
    click();
    return true;
  }

  step() {
    const { sim } = this;
    this.gates.forEach((g, i) => {
      const goal = g.closing ? CONTROLS.steps : 0;
      if (g.step === goal || sim.time < g.next) return;
      const def = sim.map.gates![i];
      if (g.closing) {
        // Wer im Schott steht, hält es auf
        if (this.inTheWay(def, g.step)) return;
        for (const side of [0, 1] as const) sim.world.setEnabled(gateSliceId(def.id, g.step, side), true);
        g.step++;
        if (g.step === goal) {
          const c = gateCenter(def);
          sim.events.push({ e: 'snd', s: 'gateshut', x: q2(c.x), y: q2(c.y), z: q2(c.z) });
        }
      } else {
        g.step--;
        for (const side of [0, 1] as const) sim.world.setEnabled(gateSliceId(def.id, g.step, side), false);
      }
      g.next = sim.time + CONTROLS.stepTime;
    });
    this.mists.forEach((m, i) => {
      while (m.open.length && sim.time >= m.open[0].at) {
        const at = sim.map.mists![i].nozzles[m.open.shift()!.n];
        sim.events.push({ e: 'snd', s: 'mist', x: q2(at.x), y: q2(at.y), z: q2(at.z) });
        sim.mist(at);
      }
    });
  }

  private inTheWay(def: GateDef, k: number): boolean {
    const boxes = [gateSlice(def, k, 0), gateSlice(def, k, 1)];
    for (const { pos, r } of this.sim.obstacles())
      for (const b of boxes) if (pos.x > b.min.x - r && pos.x < b.max.x + r && pos.z > b.min.z - r && pos.z < b.max.z + r && pos.y < b.max.y && pos.y + MOVEMENT.standHeight > b.min.y) return true;
    return false;
  }

  /** Neue Runde: Schotts offen, Bewässerung bereit */
  reset() {
    for (const g of this.gates) Object.assign(g, { step: 0, closing: false, next: 0, at: -9 });
    for (const m of this.mists) Object.assign(m, { readyTick: 0, open: [] });
    applyGates(this.sim.world, this.sim.map, undefined);
  }

  /** Führt `f` aus, als stünden alle Schotts offen */
  opened<T>(f: () => T): T {
    applyGates(this.sim.world, this.sim.map, undefined);
    const r = f();
    applyGates(this.sim.world, this.sim.map, this.gates.map((g) => g.step));
    return r;
  }

  code(): ControlSnap | undefined {
    const out = [...this.gates.map((g) => g.step + (g.closing ? 16 : 0)), ...this.mists.map((m) => (this.sim.tick < m.readyTick ? m.readyTick : 0))];
    return out.some((v) => v) ? out : undefined;
  }
}
