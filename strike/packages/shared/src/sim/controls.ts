import { dirFromAngles, q2, type Vec3 } from '../math';
import { MOVEMENT } from '../config';
import type { SimEvent } from '../protocol';
import type { CollisionWorld } from '../world/collision';
import type { DarkDef, GateDef, MapDef, SwitchDef, Zone } from '../world/types';

/**
 * Schaltbare Anlagen einer Map: Tore (Schott, Rolltor, Schleuse, Vorhang), Bewässerung (Nebel aus festen Düsen) und
 * Lichtschalter. Jeder lebende Spieler kann jeden Schalter mit der Benutzen-Taste drücken. Der Server entscheidet; im
 * Snapshot steht nur ein kleiner Zustand, aus dem der Client Kollision, Bild und Anzeige ableitet.
 * Auf Zombie-Maps bedienen nur die Überlebenden die Tore, dafür halten sie nicht ewig: Die Horde schlägt sie ein.
 */
export const CONTROLS = {
  /** Reichweite ab Auge und wie weit der Blick am Kasten vorbeigehen darf (m) */
  reach: 2.1,
  aim: 0.42,
  /** Jedes Tor fährt in so vielen Stufen zu; Dauer einer Stufe und Mindestabstand zweier Schaltvorgänge je Bauart (s) */
  steps: 6,
  slide: { stepTime: 0.2, gap: 0.6 },
  roll: { stepTime: 0.34, gap: 0.3 },
  veil: { stepTime: 0.12, gap: 0.6 },
  /** Schleuse: nach einem Wechsel so lange gesperrt (s) – Zeit, um hindurchzugehen */
  lockGap: 4,
  /** Nebel: Dauer einer Wolke, Abstand zwischen zwei Düsen, Pause bis zum nächsten Mal (s) */
  mistTime: 11,
  mistStagger: 0.3,
  mistPause: 45,
  /** Licht: Mindestabstand zweier Schaltvorgänge (s), damit niemand mit dem Schalter flackern kann */
  darkGap: 3,
  /** Einschlagbare Tore: Schadensstufen im Snapshot (die letzte = durchbrochen), so nah am Torblatt trifft ein Schlag (m) */
  hurtSteps: 7,
  strike: 1.35,
  /** Schläge sind höchstens so dicht zu hören (s) */
  strikeGap: 0.22,
} as const;

/** Kennung einer Stufe in der Kollisionswelt: von beiden Laibungen zur Mitte bzw. beim Rolltor von oben gezählt */
export const gateSliceId = (gate: string, k: number, side: 0 | 1) => `gate:${gate}:${k}:${side}`;
export const gateTiming = (g: GateDef) => CONTROLS[g.kind ?? 'slide'];

/** Körper der Stufe k: beim Rolltor ein Streifen von oben, sonst je einer auf Seite a0 und a1 */
export function gateSlices(g: GateDef, k: number): Zone[] {
  const at = (s0: number, s1: number, y0: number, y1: number): Zone =>
    g.axis === 'x' ? { min: { x: s0, y: y0, z: g.c - g.t / 2 }, max: { x: s1, y: y1, z: g.c + g.t / 2 } } : { min: { x: g.c - g.t / 2, y: y0, z: s0 }, max: { x: g.c + g.t / 2, y: y1, z: s1 } };
  if (g.kind === 'roll') {
    const h = (g.y1 - g.y0) / CONTROLS.steps;
    return [at(g.a0, g.a1, g.y1 - (k + 1) * h, g.y1 - k * h)];
  }
  const w = (g.a1 - g.a0) / 2 / CONTROLS.steps;
  return [at(g.a0 + k * w, g.a0 + (k + 1) * w, g.y0, g.y1), at(g.a1 - (k + 1) * w, g.a1 - k * w, g.y0, g.y1)];
}
/** Mitte der Öffnung auf Brusthöhe */
export const gateCenter = (g: GateDef): Vec3 => (g.axis === 'x' ? { x: (g.a0 + g.a1) / 2, y: g.y0 + 1.2, z: g.c } : { x: g.c, y: g.y0 + 1.2, z: (g.a0 + g.a1) / 2 });
/** Kommt ein stehender Spieler bei dieser Stufe hindurch? */
export const gatePassable = (g: GateDef, step: number) => step === 0 || g.kind === 'veil' || (g.kind === 'roll' && ((g.y1 - g.y0) * (CONTROLS.steps - step)) / CONTROLS.steps > MOVEMENT.standHeight + 0.05);

/**
 * Zustand im Snapshot: je Tor Stufe (0 = offen … steps = zu) + 16, wenn es zufährt oder zu ist, + 32, wenn es auf halbem
 * Weg angehalten wurde, + 64 je Schadensstufe (7 = durchbrochen); danach je Bewässerung der Tick, ab dem sie wieder bereit ist (0 = bereit); danach je Licht
 * 1 = aus. Fehlt, solange alles in Grundstellung ist.
 */
export type ControlSnap = number[];
export const gateStep = (v: number | undefined) => (v ?? 0) & 15;
export const gateClosing = (v: number | undefined) => ((v ?? 0) & 16) !== 0;
export const gateHalted = (v: number | undefined) => ((v ?? 0) & 32) !== 0;
/** Schaden: 0 = heil … 1 = durchbrochen */
export const gateHurt = (v: number | undefined) => (((v ?? 0) >> 6) & 7) / CONTROLS.hurtSteps;
type Controlled = Pick<MapDef, 'gates' | 'mists' | 'darks'>;
export const mistReady = (map: Controlled, ct: ControlSnap | undefined, i: number) => ct?.[(map.gates?.length ?? 0) + i] ?? 0;
export const darkOff = (map: Controlled, ct: ControlSnap | undefined, i: number) => ct?.[(map.gates?.length ?? 0) + (map.mists?.length ?? 0) + i] === 1;

/** Überträgt den Zustand der Tore auf eine Kollisionswelt */
export function applyGates(world: CollisionWorld, map: Pick<MapDef, 'gates'>, ct: ControlSnap | undefined) {
  map.gates?.forEach((g, i) => {
    if (g.kind === 'veil') return;
    const n = gateStep(ct?.[i]);
    for (let k = 0; k < CONTROLS.steps; k++) for (const side of [0, 1] as const) world.setEnabled(gateSliceId(g.id, k, side), k < n);
  });
}

/** Nimmt ein (halb) geschlossener Vorhang die Sicht von a nach b? */
export function veilBetween(g: GateDef, step: number, a: Vec3, b: Vec3): boolean {
  if (!step || g.kind !== 'veil') return false;
  const [c0, c1] = g.axis === 'x' ? [a.z, b.z] : [a.x, b.x];
  if ((c0 - g.c) * (c1 - g.c) >= 0) return false;
  const t = (g.c - c0) / (c1 - c0),
    y = a.y + (b.y - a.y) * t,
    s = g.axis === 'x' ? a.x + (b.x - a.x) * t : a.z + (b.z - a.z) * t,
    w = (((g.a1 - g.a0) / 2) * step) / CONTROLS.steps + 0.01; // zu: die Bahnen überlappen
  return y > g.y0 && y < g.y1 && ((s > g.a0 && s < g.a0 + w) || (s < g.a1 && s > g.a1 - w));
}

export interface SwitchHit {
  kind: 'gate' | 'mist' | 'dark';
  /** Nummer in map.gates, map.mists bzw. map.darks und Nummer des Schalters */
  i: number;
  s: number;
  sw: SwitchDef;
}

/** Alle Schalter einer Map */
export function* switchesOf(map: Controlled): Generator<SwitchHit> {
  for (const [kind, list] of [['gate', map.gates], ['mist', map.mists], ['dark', map.darks]] as const)
    if (list) for (let i = 0; i < list.length; i++) for (let s = 0; s < list[i].switches.length; s++) yield { kind, i, s, sw: list[i].switches[s] };
}

/** Der Schalter, den der Spieler gerade ansieht und erreicht. Server und Anzeige im Client nutzen dieselbe Regel. */
export function aimedSwitch(map: Controlled, eye: Vec3, yaw: number, pitch: number): SwitchHit | null {
  if (!map.gates && !map.mists && !map.darks) return null;
  const d = dirFromAngles(yaw, pitch);
  let best: SwitchHit | null = null,
    miss: number = CONTROLS.aim;
  for (const hit of switchesOf(map)) {
    const { sw } = hit;
    const x = sw.pos.x - eye.x,
      y = sw.pos.y - eye.y,
      z = sw.pos.z - eye.z;
    // nur von vorn: hinter der Wand sitzt der Schalter der anderen Seite
    if (x * Math.sin(sw.yaw) + z * Math.cos(sw.yaw) >= 0) continue;
    const l2 = x * x + y * y + z * z;
    if (l2 > CONTROLS.reach * CONTROLS.reach) continue;
    const along = x * d.x + y * d.y + z * d.z;
    if (along <= 0) continue;
    const off = Math.sqrt(Math.max(0, l2 - along * along));
    if (off < miss) {
      miss = off;
      best = hit;
    }
  }
  return best;
}

interface Gate {
  step: number;
  closing: boolean;
  /** Rolltor auf halbem Weg angehalten */
  halt: boolean;
  /** nächste Stufe frühestens */
  next: number;
  /** letzter Schaltvorgang und wie oft in dieser Runde geschaltet wurde */
  at: number;
  uses: number;
  /** eingesteckter Schaden, bis die Lebenspunkte des Tors aufgebraucht sind */
  dmg: number;
  broken: boolean;
  /** letzter hörbarer Schlag */
  heard: number;
}
interface Mist {
  readyTick: number;
  /** Düsen, die noch aufgehen: Zeit und Nummer */
  open: { at: number; n: number }[];
}
interface Dark {
  off: boolean;
  at: number;
}
const FRESH: Gate = { step: 0, closing: false, halt: false, next: 0, at: -9, uses: 0, dmg: 0, broken: false, heard: -9 };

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
  readonly darks: Dark[];
  /** Nummer der anderen Tür einer Schleuse, sonst −1 */
  private readonly partner: number[];
  private readonly veils: number[];

  constructor(private readonly sim: ControlHost) {
    const { gates = [], mists = [], darks = [] } = sim.map;
    this.gates = gates.map(() => ({ ...FRESH }));
    this.mists = mists.map(() => ({ readyTick: 0, open: [] }));
    this.darks = darks.map(() => ({ off: false, at: -9 }));
    this.partner = gates.map((g) => (g.lock ? gates.findIndex((o) => o.id === g.lock) : -1));
    this.veils = gates.flatMap((g, i) => (g.kind === 'veil' ? [i] : []));
  }

  get any() {
    return this.gates.length + this.mists.length + this.darks.length > 0;
  }

  /** Spieler drückt die Benutzen-Taste. true = ein Schalter hat reagiert */
  press(eye: Vec3, yaw: number, pitch: number, by: number): boolean {
    const hit = aimedSwitch(this.sim.map, eye, yaw, pitch);
    return !!hit && this.toggle(hit, by);
  }

  private sound(s: Extract<SimEvent, { e: 'snd' }>['s'], at: Vec3, by?: number) {
    this.sim.events.push({ e: 'snd', s, x: q2(at.x), y: q2(at.y), z: q2(at.z), ...(by === undefined ? {} : { p: by }) });
  }

  toggle(hit: SwitchHit, by: number): boolean {
    const { sim } = this;
    if (hit.kind === 'gate') {
      if (!this.drive(hit.i)) return false;
    } else if (hit.kind === 'mist') {
      const m = this.mists[hit.i];
      if (sim.tick < m.readyTick) return false;
      m.readyTick = sim.tick + Math.round(CONTROLS.mistPause * 64);
      m.open = sim.map.mists![hit.i].nozzles.map((_, n) => ({ at: sim.time + 0.25 + n * CONTROLS.mistStagger, n }));
    } else {
      const d = this.darks[hit.i];
      if (sim.time - d.at < CONTROLS.darkGap) return false;
      d.at = sim.time;
      d.off = !d.off;
      this.sound('breaker', hit.sw.pos);
    }
    this.sound('switch', hit.sw.pos, by);
    return true;
  }

  private drive(i: number): boolean {
    const { sim } = this,
      g = this.gates[i],
      def = sim.map.gates![i],
      t = gateTiming(def),
      pair = this.gates[this.partner[i]];
    if (g.broken) return false;
    if (sim.time - g.at < (pair && g.uses ? CONTROLS.lockGap : t.gap)) return false;
    const goal = g.closing ? CONTROLS.steps : 0;
    if (def.kind === 'roll' && !g.halt && g.step !== goal) {
      g.halt = true;
      Object.assign(g, { at: sim.time, uses: g.uses + 1 });
      this.sound('rollshut', gateCenter(def));
      return true;
    }
    const start = (o: Gate, n: number, closing: boolean) => {
      Object.assign(o, { at: sim.time, uses: o.uses + 1, halt: false });
      if (o.closing === closing) return;
      Object.assign(o, { closing, next: sim.time + t.stepTime });
      this.sound(def.kind === 'roll' ? 'roll' : def.kind === 'veil' ? 'veil' : 'gate', gateCenter(sim.map.gates![n]));
    };
    start(g, i, !g.closing);
    if (pair) {
      start(pair, this.partner[i], !g.closing);
      this.sound('airlock', gateCenter(def));
    }
    return true;
  }

  /** Versperrt Tor i gerade einem stehenden Körper den Weg? */
  blocks(i: number): boolean {
    return !gatePassable(this.sim.map.gates![i], this.gates[i].step);
  }

  /** Einschlagbares, versperrtes Tor, vor dem dieser Punkt höchstens `reach` m entfernt liegt; sonst −1 */
  gateNear(p: Vec3, reach: number = CONTROLS.strike): number {
    return this.gates.findIndex((g, i) => {
      const def = this.sim.map.gates![i];
      if (!def.hp || g.broken || !this.blocks(i)) return false;
      const [a, c] = def.axis === 'x' ? [p.x, p.z] : [p.z, p.x];
      return Math.abs(c - def.c) < reach && a > def.a0 - 0.45 && a < def.a1 + 0.45 && p.y > def.y0 - 1 && p.y < def.y1;
    });
  }

  /** Schlag gegen ein Tor. true = es ist soeben durchbrochen */
  strike(i: number, dmg: number): boolean {
    const g = this.gates[i],
      def = this.sim.map.gates![i];
    if (!def.hp || g.broken) return false;
    g.dmg += dmg;
    const done = g.dmg >= def.hp;
    if (done || this.sim.time - g.heard >= CONTROLS.strikeGap) {
      g.heard = this.sim.time;
      this.sound(done ? 'gatebreak' : 'gatehit', gateCenter(def));
    }
    if (!done) return false;
    for (let k = 0; k < CONTROLS.steps; k++) this.enable(def, k, false);
    Object.assign(g, { step: 0, closing: false, halt: false, broken: true });
    return true;
  }

  private hurt(g: Gate, i: number): number {
    if (g.broken) return CONTROLS.hurtSteps;
    const hp = this.sim.map.gates![i].hp;
    return hp ? Math.min(CONTROLS.hurtSteps - 1, Math.ceil((g.dmg / hp) * (CONTROLS.hurtSteps - 1))) : 0;
  }

  step() {
    const { sim } = this;
    this.gates.forEach((g, i) => {
      const goal = g.closing ? CONTROLS.steps : 0;
      if (g.step === goal || g.halt || sim.time < g.next) return;
      const def = sim.map.gates![i];
      if (g.closing) {
        // Wer im Tor steht, hält es auf (ein Vorhang fällt einfach um ihn herum)
        if (def.kind !== 'veil' && this.inTheWay(def, g.step)) return;
        this.enable(def, g.step, true);
        g.step++;
        if (g.step === goal && def.kind !== 'veil') this.sound(def.kind === 'roll' ? 'rollshut' : 'gateshut', gateCenter(def));
      } else {
        // Schleuse: erst wenn die andere Tür zu ist, geht diese auf
        const pair = this.gates[this.partner[i]];
        if (pair?.closing && pair.step < CONTROLS.steps) return;
        g.step--;
        this.enable(def, g.step, false);
      }
      g.next = sim.time + gateTiming(def).stepTime;
    });
    this.mists.forEach((m, i) => {
      while (m.open.length && sim.time >= m.open[0].at) {
        const at = sim.map.mists![i].nozzles[m.open.shift()!.n];
        this.sound('mist', at);
        sim.mist(at);
      }
    });
  }

  private enable(def: GateDef, k: number, on: boolean) {
    for (const side of [0, 1] as const) this.sim.world.setEnabled(gateSliceId(def.id, k, side), on);
  }

  private inTheWay(def: GateDef, k: number): boolean {
    const boxes = gateSlices(def, k);
    for (const { pos, r } of this.sim.obstacles())
      for (const b of boxes) if (pos.x > b.min.x - r && pos.x < b.max.x + r && pos.z > b.min.z - r && pos.z < b.max.z + r && pos.y < b.max.y && pos.y + MOVEMENT.standHeight > b.min.y) return true;
    return false;
  }

  /** Nimmt ein zugezogener Vorhang die Sicht zwischen zwei Punkten? */
  veiled(a: Vec3, b: Vec3): boolean {
    for (const i of this.veils) if (veilBetween(this.sim.map.gates![i], this.gates[i].step, a, b)) return true;
    return false;
  }

  /** Steigt seit weniger als `s` Sekunden nach dem letzten Knopfdruck irgendwo Nebel auf? */
  mistRising(s: number): boolean {
    return this.mists.some((m) => m.readyTick > this.sim.tick && this.sim.tick - m.readyTick + CONTROLS.mistPause * 64 < s * 64);
  }

  /** Bereich ohne Licht, in dem dieser Punkt liegt */
  darkAt(p: Vec3): DarkDef | null {
    for (let i = 0; i < this.darks.length; i++) {
      if (!this.darks[i].off) continue;
      const d = this.sim.map.darks![i],
        { min, max } = d.zone;
      if (p.x > min.x && p.x < max.x && p.z > min.z && p.z < max.z && p.y > min.y - 0.5 && p.y < max.y) return d;
    }
    return null;
  }

  /** Neue Runde: Tore offen, Bewässerung bereit, Licht an */
  reset() {
    for (const g of this.gates) Object.assign(g, FRESH);
    for (const m of this.mists) Object.assign(m, { readyTick: 0, open: [] });
    for (const d of this.darks) Object.assign(d, { off: false, at: -9 });
    applyGates(this.sim.world, this.sim.map, undefined);
  }

  /** Führt `f` aus, als stünden alle Tore offen */
  opened<T>(f: () => T): T {
    applyGates(this.sim.world, this.sim.map, undefined);
    const r = f();
    applyGates(this.sim.world, this.sim.map, this.gates.map((g) => g.step));
    return r;
  }

  code(): ControlSnap | undefined {
    const out = [
      ...this.gates.map((g, i) => g.step + (g.closing ? 16 : 0) + (g.halt ? 32 : 0) + this.hurt(g, i) * 64),
      ...this.mists.map((m) => (this.sim.tick < m.readyTick ? m.readyTick : 0)),
      ...this.darks.map((d) => +d.off),
    ];
    return out.some((v) => v) ? out : undefined;
  }
}
