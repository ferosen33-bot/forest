import { pack, unpack } from 'msgpackr';
import { beforeEach, describe, expect, it } from 'vitest';
import { applyZeParts, CollisionWorld, getMap, partEvent, pathAt, SnapReader, SnapWriter, Simulation, ZOMBIE, ZOMBIE_MAPS, ZombieMode, type WireSnap, type ZeEvent } from '../src';
import { drive, resetSeqs } from './simhelpers';

beforeEach(() => resetSeqs());

const STAND = 1.8;
/** Runde läuft, eine Person steht fast unverwundbar an der angegebenen Stelle */
function live(mapId: string, at: [number, number, number?]) {
  const sim = new Simulation({ mode: 'zombie', mapId });
  const p = sim.addPlayer({ name: 'Solo' });
  drive(sim, ZOMBIE.infectCountdown * 64 + 2);
  const put = (x: number, z: number, y = 0) => {
    sim.spawnPlayer(p, { pos: { x, y, z }, yaw: 0 }, true);
    p.hp = 1e9;
  };
  put(at[0], at[1], at[2]);
  return { sim, p, put, mode: sim.mode as ZombieMode, ev: (id: string) => sim.map.ze!.events!.find((e) => e.id === id)! };
}
const secs = (s: number) => Math.round(s * 64);

describe('Ereignisse auf der Fluchtroute', () => {
  it('Karten: jedes Teil gehört zu einem Ereignis, Zombies tauchen auf begehbarem Boden auf, neue Körper versperren keinen Weg', () => {
    for (const id of ZOMBIE_MAPS) {
      const sim = new Simulation({ mode: 'zombie', mapId: id });
      const { map, nav, world } = sim;
      const evs = map.ze!.events!;
      expect(evs.length, id).toBeGreaterThanOrEqual(3);
      expect(new Set(evs.map((e) => e.id)).size).toBe(evs.length);
      const stages = new Set(map.ze!.stages.map((s) => s.id));
      for (const e of evs) for (const o of e.on) if ('stage' in o) expect(stages.has(o.stage), `${id} ${e.id}`).toBe(true);
      for (const b of [...map.brushes, ...(map.late ?? [])]) if (b.part) expect(partEvent(map, b.part), `${id} ${b.part}`).toBeTruthy();
      for (const d of map.decor) if (d.ev) expect(partEvent(map, d.ev), `${id} ${d.ev}`).toBeTruthy();
      expect(map.late!.every((b) => b.part)).toBe(true);
      // alles eingetreten: Auftauchpunkte frei, Evakuierung von der letzten Etappe aus erreichbar
      const all = evs.map((_, i) => [i, 0] as [number, number]);
      applyZeParts(world, map, all, 64 * 60);
      for (const e of evs)
        for (const s of e.burst ?? []) {
          expect(world.hullOverlaps(s.pos.x, s.pos.y + 0.02, s.pos.z, 0.32, STAND), `${id} ${e.id} ${s.pos.x}/${s.pos.z}`).toBe(false);
          expect(nav.nearest(s.pos, 1), `${id} ${e.id} ${s.pos.x}/${s.pos.z}`).toBeGreaterThanOrEqual(0);
        }
      const last = map.ze!.stages.at(-1)!;
      const mode = sim.mode as unknown as { applyEvent(part: string): void };
      for (const e of evs) (mode.applyEvent(`${e.id}:go`), mode.applyEvent(e.id));
      for (const d of map.dynamics) for (const n of nav.nodesOverlapping(d.min, d.max)) nav.blocked[n] = 0;
      const field = nav.distanceField(nav.nodesInZone((last.action as { zone: typeof last.trigger }).zone), 400);
      for (const s of map.ze!.stages.slice(id === 'ze_outbreak' ? -1 : 0)) {
        const nodes = nav.nodesInZone(s.trigger).filter((n) => !nav.blocked[n] && nav.ground[n]);
        const ok = nodes.filter((n) => Number.isFinite(field[n])).length;
        expect(ok / nodes.length, `${id} ${s.id}`).toBeGreaterThan(0.97);
      }
    }
  });

  it('Bahn: startet bei `from`, ist zur Wirkung am Ziel und wird dabei schneller', () => {
    const e = getMap('ze_lasttrain').ze!.events!.find((x) => x.id === 'runaway')!;
    expect(pathAt(e, 0).z).toBe(e.path!.from.z);
    expect(pathAt(e, e.lead + 1).z).toBeCloseTo(e.path!.to.z);
    const v = (t: number) => pathAt(e, t + 0.1).z - pathAt(e, t).z;
    expect(v(8)).toBeGreaterThan(v(4));
    // die Pufferbohle ist am Brückentor, wenn der Schalter es öffnet
    const st = getMap('ze_lasttrain').ze!.stages.find((s) => s.id === 'l2')!.action as { delay: number };
    const gate = getMap('ze_lasttrain').dynamics.find((d) => d.id === 'bridge_gate')!;
    expect(Math.abs(pathAt(e, st.delay).z + e.path!.half.z - gate.min.z)).toBeLessThan(0.6);
  });

  it('Rummel: startet beim Betreten des Platzes, danach sind Pferde und Gondeln aus dem Weg und Zombies da', () => {
    const { sim, put, mode, ev } = live('ze_outbreak', [-60, 60]);
    const horse = sim.map.brushes.find((b) => b.part === 'fair')!;
    const c = { x: (horse.min.x + horse.max.x) / 2, y: horse.min.y + 0.1, z: (horse.min.z + horse.max.z) / 2 };
    const solid = () => sim.world.hullOverlaps(c.x, c.y, c.z, 0.05, 0.2);
    expect(mode.events.snapshot()).toBeUndefined();
    expect(solid()).toBe(true);
    put(56, -40);
    drive(sim, 10);
    expect(mode.events.snapshot()?.[0][0]).toBe(0);
    expect(solid()).toBe(true);
    const before = mode.npcs.length;
    drive(sim, secs(ev('fair').lead) + 2);
    expect(solid()).toBe(false);
    expect(mode.npcs.filter((n) => n.extra).length).toBeGreaterThan(0);
    expect(mode.npcs.length).toBeGreaterThan(before);
  });

  it('Brücke: bricht nach der Vorwarnung weg, reißt mit, was darauf steht, und ist in der nächsten Runde wieder da', () => {
    const { sim, p, put, mode, ev } = live('ze_outbreak', [-60, 60]);
    mode.stage = 3;
    put(-50, -58);
    const late = sim.addPlayer({ name: 'Nachzügler' });
    late.team = 1;
    sim.spawnPlayer(late, { pos: { x: -29, y: 0, z: -58 }, yaw: 0 }, true);
    const floor = () => sim.world.raycast({ x: -29, y: 1, z: -58 }, { x: 0, y: -1, z: 0 }, 2);
    drive(sim, secs(ev('bridge').lead) - 8);
    expect(floor()?.t).toBeCloseTo(1, 1);
    expect(late.alive && late.team === 1).toBe(true);
    drive(sim, 80, [[late, () => 0]]);
    expect(floor()).toBeNull();
    expect(late.alive && late.team === 1).toBe(false);
    expect(p.alive).toBe(true);
    // Verfolger kommen nicht mehr hinüber
    const nav = sim.nav;
    const f = nav.distanceField([nav.nearest({ x: -50, y: 0, z: -58 }, 2)], 400);
    expect(Number.isFinite(f[nav.nearest({ x: -18, y: 0, z: -58 }, 2)])).toBe(false);
    mode.startRound();
    expect(floor()?.t).toBeCloseTo(1, 1);
    expect(mode.events.snapshot()).toBeUndefined();
    expect(Number.isFinite(nav.distanceField([nav.nearest({ x: -50, y: 0, z: -58 }, 2)], 400)[nav.nearest({ x: -18, y: 0, z: -58 }, 2)])).toBe(true);
  });

  it('Hubschrauber: ist erst nach der Landung ein Hindernis und klemmt niemanden ein', () => {
    for (const [id, x, y, z] of [['ze_outbreak', -72, 0, -45.5], ['ze_whiteout', 65, 2, 28]] as const) {
      const { sim, p, put, mode, ev } = live(id, id === 'ze_outbreak' ? [-60, 60] : [70, -66]);
      mode.stage = 3;
      const t = sim.map.ze!.stages[3].trigger;
      put((t.min.x + t.max.x) / 2, (t.min.z + t.max.z) / 2, y);
      drive(sim, 4);
      put(x, z, y);
      drive(sim, secs(ev('heli').lead) - 20);
      expect(sim.world.hullOverlaps(x, y + 0.1, z, 0.3, STAND), id).toBe(false);
      expect(Math.hypot(p.move.pos.x - x, p.move.pos.z - z)).toBeLessThan(0.5);
      drive(sim, 30);
      expect(sim.world.hullOverlaps(x, y + 0.1, z, 0.3, STAND), id).toBe(true);
      expect(p.alive).toBe(true);
      expect(sim.world.hullOverlaps(p.move.pos.x, p.move.pos.y + 0.02, p.move.pos.z, 0.3, STAND), id).toBe(false);
    }
  });

  it('Kesselwagen: der Schalter löst ihn, er überfährt alles auf dem Gleis, das Wrack bleibt neben dem Weg liegen', () => {
    const { sim, p, put, mode, ev } = live('ze_lasttrain', [-60, -60]);
    mode.stage = 1;
    put(20, -20);
    const idle = sim.addPlayer({ name: 'Gleisläufer' });
    idle.team = 1;
    sim.spawnPlayer(idle, { pos: { x: 24, y: 0, z: 10 }, yaw: 0 }, true);
    idle.hp = 1e9;
    drive(sim, 4);
    expect(mode.stageStarted).toBe(true);
    put(36, -14.6);
    mode.onUse(p, true);
    expect(mode.switched).toBe(true);
    const e = ev('runaway');
    const wreck = () => sim.world.hullOverlaps(e.path!.to.x, 0.1, e.path!.to.z, 0.3, STAND);
    drive(sim, secs(5));
    expect(idle.alive && idle.team === 1).toBe(true);
    drive(sim, secs(4));
    expect(idle.alive && idle.team === 1).toBe(false);
    expect(sim.world.isEnabled('bridge_gate')).toBe(true);
    expect(wreck()).toBe(false);
    drive(sim, secs(2));
    expect(sim.world.isEnabled('bridge_gate')).toBe(false);
    expect(wreck()).toBe(true);
    expect(p.alive && p.team === 1).toBe(true);
  });

  it('Container am Kran: warnt, fällt, erschlägt, wer darunter steht, und bleibt als Deckung liegen', () => {
    const { sim, p, put, ev } = live('ze_lasttrain', [-60, -60]);
    const e = ev('crane');
    put(0, -58);
    drive(sim, 10);
    put(e.at.x, e.at.z);
    drive(sim, secs(e.wait! + e.path!.start) - 10);
    expect(p.alive && p.team === 1).toBe(true);
    drive(sim, secs(e.lead - e.path!.start) + 4);
    expect(p.alive && p.team === 1).toBe(false);
    expect(sim.world.hullOverlaps(e.at.x, 0.1, e.at.z, 0.3, STAND)).toBe(true);
  });

  it('Eisblock: platzt beim Vorbeigehen auf und gibt Zombies frei', () => {
    const { sim, put, mode, ev } = live('ze_whiteout', [70, -66]);
    const e = ev('ice1');
    const block = () => sim.world.hullOverlaps(e.at.x, 0.1, e.at.z, 0.3, STAND);
    expect(block()).toBe(true);
    put(-33, e.at.z - 5);
    drive(sim, 10);
    expect(mode.events.snapshot()?.length).toBe(1);
    drive(sim, secs(e.lead) + 2);
    expect(block()).toBe(false);
    expect(mode.npcs.some((n) => n.extra && Math.hypot(n.move.pos.x - e.at.x, n.move.pos.z - e.at.z) < 4)).toBe(true);
  });

  it('Bots gehen aus der Bahn, sobald etwas angekündigt ist', () => {
    const { sim, mode, put, p } = live('ze_lasttrain', [-60, -60]);
    mode.stage = 1;
    put(20, -20);
    drive(sim, 4);
    put(36, -14.6);
    mode.onUse(p, true);
    drive(sim, 3);
    const at = (x: number, z = 0) => ({ x, y: 0, z });
    const away = mode.events.steer(at(24.4), at(20), () => true)!;
    expect(away.out).toBe(true);
    expect(Math.abs(away.pos.x - 24)).toBeGreaterThan(1.35 + 0.5);
    // auf der eigenen Seite des Gleises bleiben, statt es noch schnell zu überqueren
    expect(mode.events.steer(at(28), at(19), () => true)).toEqual({ pos: at(28), out: false });
    expect(mode.events.steer(at(19), at(17, 20), () => true)).toBeNull();
  });

  it('Übertragung: Beginn und Stand kommen im Snapshot an, die Vorhersage im Client hat dieselbe Kollision', () => {
    const { sim, p, put, ev } = live('ze_lasttrain', [-60, -60]);
    put(0, -58);
    drive(sim, secs(ev('crane').wait!) + 10);
    const snap = sim.snapshotFor(p.id, sim.sharedSnapshot());
    expect(snap.fx).toHaveLength(1);
    const got = new SnapReader().read(unpack(pack(new SnapWriter().write(snap))) as WireSnap)!;
    expect(got.fx).toEqual(snap.fx);
    const world = new CollisionWorld(sim.map);
    const e: ZeEvent = ev('crane');
    const at = () => world.hullOverlaps(e.at.x, 0.1, e.at.z, 0.3, STAND);
    const start = got.fx![0][1];
    applyZeParts(world, sim.map, got.fx, start + secs(e.lead) - 3);
    expect(at()).toBe(false);
    applyZeParts(world, sim.map, got.fx, start + secs(e.lead) + 1);
    expect(at()).toBe(true);
    applyZeParts(world, sim.map, undefined, start + 9999);
    expect(at()).toBe(false);
  });
});
