import { hash32, type Vec3 } from '../math';
import type { GateDef } from '../world/types';
import { gateCenter, gatePassable, gateStep, switchesOf, type SwitchHit } from './controls';
import type { BombMode } from './modes/BombMode';
import type { Simulation } from './Simulation';
import type { SimPlayer } from './types';

/**
 * Wann Bots die Schalter einer Map (sim/controls.ts) nutzen. Alles nur aus dem, was ihr Team weiß: gesehene und gehörte
 * Gegner, eigene Mitspieler, die gelegte Bombe.
 *  - Verteidiger machen ab und zu früh ein Tor vor ihrem Platz zu, und immer dann, wenn dahinter Gegner anrücken;
 *    sie schalten das Licht wieder ein und ziehen Vorhänge auf.
 *  - Angreifer nehmen vor dem Vorstoß Nebel, Dunkelheit oder den Vorhang als Deckung; liegt die Bombe, versperren sie
 *    die Tore, durch die die Verteidiger zurückkommen müssen.
 */
export const TACTICS = {
  /** In so vielen Prozent der Runden: Tor früh schließen · Deckung für den Angriff · Tor nach dem Legen versperren */
  close: 35,
  cover: 60,
  lock: 60,
  /** höchster Umweg zum Schalter: früh zu Rundenbeginn, vor dem Vorstoß und wenn es schnell gehen muss (m) */
  detour: 26,
  stage: 15,
  react: 11,
  /** So nah hinter dem Tor muss ein bekannter Gegner sein (m) */
  threat: 22,
  /** So lange lassen Bots einen geschalteten Zustand mindestens stehen (s), und so oft schalten sie ein Tor je Runde */
  settle: 6,
  uses: 5,
} as const;

/** Schalter und gewünschter Zustand: Tor zu, Licht aus bzw. Nebel an */
export interface Wish {
  hit: SwitchHit;
  want: boolean;
}
export interface TacticView {
  sim: Simulation;
  mode: BombMode;
  p: SimPlayer;
  /** bekannter Gegner (selbst oder vom Team gemeldet, wenige Sekunden alt) */
  enemy: Vec3 | null;
  /** Die Gruppe sammelt sich gerade für den Vorstoß */
  staging: boolean;
  /** Wegpunkte, die vor diesem Angreifer liegen */
  ahead: readonly Vec3[];
}

export const crossOf = (g: GateDef, v: Vec3) => (g.axis === 'x' ? v.z : v.x) - g.c;
/** Ist der gewünschte Zustand erreicht (oder gerade unterwegs dorthin)? */
export function wishDone(sim: Simulation, w: Wish): boolean {
  const c = sim.controls,
    { kind, i } = w.hit;
  if (kind === 'mist') return c.mists[i].readyTick > sim.tick;
  if (kind === 'dark') return c.darks[i].off === w.want;
  return c.gates[i].closing === w.want && !c.gates[i].halt;
}
/** Versperrt dieses Tor gerade den Weg? 'opening' = es geht gleich auf */
export function gateState(sim: Simulation, i: number): 'free' | 'shut' | 'opening' {
  const st = sim.controls.gates[i],
    g = sim.map.gates![i];
  if (g.kind === 'veil' || (!st.closing && !st.step)) return 'free';
  if (st.halt || (g.kind === 'roll' && !st.closing)) {
    if (gatePassable(g, gateStep(st.step))) return 'free';
    if (st.halt) return 'shut';
  }
  return st.closing ? 'shut' : 'opening';
}

const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z) + (Math.abs(a.y - b.y) > 2.5 ? 99 : 0);

export function tactic(v: TacticView): Wish | null {
  const { sim, mode, p, enemy } = v,
    { map, time: now, controls } = sim,
    at = p.move.pos,
    planted = mode.phase === 'planted',
    since = now - mode.roundStart;
  if (mode.phase !== 'live' && !planted) return null;
  const roll = (salt: number) => (hash32(sim.seed, mode.round, salt) >>> 9) % 100;
  const mates = [...sim.players.values()].filter((o) => o !== p && o.team === p.team && o.alive);
  /** Weg zum Schalter höchstens `max`, und kein anderer Bot des Teams steht näher */
  const mine = (h: SwitchHit, max: number) => {
    const d = flat(h.sw.pos, at);
    return d <= max && !mates.some((o) => o.bot && flat(h.sw.pos, o.move.pos) < d) && walk(sim, at, h.sw) <= max * 1.4;
  };
  const beyond = (g: GateDef, side: number) => mates.some((o) => Math.sign(crossOf(g, o.move.pos)) !== side && flat(o.move.pos, gateCenter(g)) < 14);
  for (const hit of switchesOf(map)) {
    const { kind, i, sw } = hit;
    if (flat(sw.pos, at) > TACTICS.detour) continue;
    if (kind === 'gate') {
      const g = map.gates![i],
        st = controls.gates[i],
        c = gateCenter(g);
      if (st.uses >= TACTICS.uses || (st.uses && now - st.at < TACTICS.settle)) continue;
      if (g.kind === 'veil') {
        const want = p.team === 1;
        if (st.closing === want || planted) continue;
        if (want ? covers(v, c, 9) && roll(613 + i) < TACTICS.cover && mine(hit, v.staging ? TACTICS.stage : 7) : !enemy && mine(hit, TACTICS.react)) return { hit, want };
        continue;
      }
      // eine Schleuse ist nach dem ersten Mal immer halb zu: danach bringt Schalten nichts mehr
      if (st.closing || (g.lock && st.uses)) continue;
      const side = Math.sign(crossOf(g, sw.pos));
      if (planted) {
        // die Angreifer sperren den Rückweg der Verteidiger: von der Seite der Bombe aus
        const bp = mode.bomb.pos;
        if (p.team === 1 && Math.sign(crossOf(g, bp)) === side && flat(bp, c) < 32 && st.at < mode.plantedAt && roll(727 + i) < TACTICS.lock && !beyond(g, side) && mine(hit, TACTICS.stage)) return { hit, want: true };
        continue;
      }
      if (p.team !== 2 || Math.sign(crossOf(g, at)) !== side || beyond(g, side)) continue;
      if (enemy) {
        if (Math.sign(crossOf(g, enemy)) !== side && flat(enemy, c) < TACTICS.threat && mine(hit, TACTICS.react)) return { hit, want: true };
      } else if (since > 3 && since < 40 && !st.uses && roll(881 + i) < TACTICS.close && sideOfSite(sim, g, c) === side && mine(hit, TACTICS.detour)) return { hit, want: true };
    } else if (kind === 'dark') {
      const d = controls.darks[i],
        z = map.darks![i].zone,
        mid = { x: (z.min.x + z.max.x) / 2, y: at.y, z: (z.min.z + z.max.z) / 2 };
      if (now - d.at < TACTICS.settle) continue;
      if (p.team === 1 ? !d.off && covers(v, mid, 16) && roll(541 + i) < TACTICS.cover && mine(hit, v.staging ? TACTICS.stage : 7) : d.off && !enemy && mine(hit, TACTICS.stage)) return { hit, want: p.team === 1 };
    } else {
      if (sim.tick < controls.mists[i].readyTick || roll(997 + i + (planted ? 50 : 0)) >= TACTICS.cover) continue;
      const over = map.mists![i].nozzles;
      const need = planted ? p.team === 2 && over.some((n) => flat({ ...n, y: mode.bomb.pos.y }, mode.bomb.pos) < 12) : p.team === 1 && over.some((n) => covers(v, { ...n, y: at.y }, 8));
      if (need && mine(hit, v.staging || planted ? TACTICS.stage : 7)) return { hit, want: true };
    }
  }
  return null;
}

/** Führt der Weg dieses Angreifers dort vorbei? */
const covers = (v: TacticView, c: Vec3, r: number) => v.ahead.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < r);

/** Auf welcher Seite des Tors der nächste Bombenplatz liegt */
function sideOfSite(sim: Simulation, g: GateDef, c: Vec3): number {
  let best = 1e9,
    side = 0;
  for (const { zone } of sim.map.bombsites) {
    const mid = { x: (zone.min.x + zone.max.x) / 2, y: zone.min.y, z: (zone.min.z + zone.max.z) / 2 },
      d = Math.hypot(mid.x - c.x, mid.z - c.z);
    if (d < best) (best = d), (side = Math.sign(crossOf(g, mid)));
  }
  return side;
}

/** Fußweg bis vor den Schalter (m), Infinity, wenn er weit ist */
function walk(sim: Simulation, from: Vec3, sw: { pos: Vec3; yaw: number }): number {
  const { nav } = sim;
  const s = nav.nearest(from),
    t = nav.nearest({ x: sw.pos.x + Math.sin(sw.yaw) * 0.8, y: sw.pos.y - 1.2, z: sw.pos.z + Math.cos(sw.yaw) * 0.8 });
  const path = s < 0 || t < 0 ? null : nav.path(s, t, 1800);
  if (!path) return Infinity;
  let d = 0;
  for (let k = 1; k < path.length; k++) {
    const a = nav.pos(path[k - 1]),
      b = nav.pos(path[k]);
    d += Math.hypot(a.x - b.x, a.z - b.z);
  }
  return d;
}
