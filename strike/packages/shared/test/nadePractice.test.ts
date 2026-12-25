import { describe, expect, it } from 'vitest';
import { BTN, MAPS, NadePractice, Simulation, TICK_DT, type GrenadeKind, type SimEvent, type SimPlayer, type Team } from '../src';
import { cmd, resetSeqs } from './simhelpers';

const BOMB = MAPS.filter((m) => m.mode === 'bomb').map((m) => m.id);

function setup(mapId: string, team: Team = 1) {
  resetSeqs();
  const sim = new Simulation({ mode: 'practice', nades: true, mapId, seed: 5, skipWarmup: true });
  const p = sim.addPlayer({ name: 'A', team });
  const mode = sim.mode as NadePractice;
  for (let i = 0; i < 40; i++) sim.step();
  return { sim, p, mode };
}
/** Ticks bis zum Klick: so lange ist nach dem vorigen Wurf noch die Hand leer */
const WAIT = 24;
/** Linksklick (oder Rechtsklick) drücken und loslassen, dann bis `sec` nach dem Wurf warten; Ereignisse sammeln */
function toss(sim: Simulation, p: SimPlayer, lob: boolean, sec = 2.2) {
  const ev: SimEvent[] = [];
  const btn = lob ? BTN.ATTACK2 : BTN.ATTACK;
  for (let i = 0; i < WAIT + 16 + sec / TICK_DT; i++) {
    sim.queueCmd(p.id, cmd(sim, p, i > WAIT && i < WAIT + 10 ? btn : 0));
    sim.step();
    ev.push(...sim.takeEvents());
  }
  return ev;
}

describe('Granatenübung', () => {
  it.each(BOMB)('%s: Wurfstellen an beiden Plätzen; von jeder kommt die Granate dort an, wo die Übung es ankündigt', (map) => {
    const { sim, p, mode } = setup(map);
    while (!mode.search(50));
    const spots = mode.spots!;
    expect(new Set(spots.map((o) => o.site)).size).toBe(sim.map.bombsites.length);
    expect(new Set(spots.map((o) => o.id)).size).toBe(spots.length);
    expect(spots.some((o) => o.kind === 'smoke') && spots.some((o) => o.kind === 'flash')).toBe(true);
    for (const o of spots) {
      expect(o.fromName && o.toName, o.id).toBeTruthy();
      expect(mode.goTo(p, o.id)).toBe(true);
      const nade = toss(sim, p, o.lob, 1.8).find((e) => e.e === 'nade') as Extract<SimEvent, { e: 'nade' }>;
      expect(nade?.k, o.id).toBe(o.kind);
      const l = mode.last!;
      // angekündigter Zündpunkt = echter Zündpunkt, und beide am Ziel der Wurfstelle
      expect(Math.hypot(nade.x - l.path.end.x, nade.y - l.path.end.y, nade.z - l.path.end.z), o.id).toBeLessThan(0.02);
      expect(l.spot).toBe(o.id);
      expect(l.miss, o.id).toBeLessThan(0.75);
      mode.clear();
    }
  }, 30000);

  it('jede Granate kommt nach, die Vorschau stimmt, nichts verletzt', () => {
    const { sim, p, mode } = setup('dustfront');
    expect(p.gun.active).toBe(4);
    expect(p.gun.grenades).toEqual(['smoke', 'flash', 'frag', 'fire']);
    for (const kind of ['smoke', 'flash', 'frag', 'fire'] as GrenadeKind[]) {
      p.gun.grenadeSel = p.gun.grenades.indexOf(kind);
      p.pitch = -1.2; // vor die eigenen Füße
      const want = mode.preview(sim.eyePos(p), p.move.vel, kind, p.yaw, p.pitch, false);
      const e = toss(sim, p, false).find((x) => x.e === 'nade') as Extract<SimEvent, { e: 'nade' }>;
      expect(e.k).toBe(kind);
      expect(Math.hypot(e.x - want.end.x, e.y - want.end.y, e.z - want.end.z)).toBeLessThan(0.02);
      expect(p.gun.grenades).toHaveLength(4);
      expect(p.gun.active).toBe(4);
      expect(p.gun.grenades[p.gun.grenadeSel]).toBe(kind);
    }
    expect(p.hp).toBe(100);
    expect(p.alive).toBe(true);
    expect(sim.smokes.length + sim.fires.length).toBeGreaterThan(0);
    mode.clear();
    expect(sim.smokes.length + sim.fires.length + sim.grenades.length).toBe(0);
    expect(mode.last).toBe(null);
  });

  it('Vorschau rechnet Laufen und Sprung mit ein', () => {
    const { sim, p, mode } = setup('frostline');
    let far = 0;
    for (const btn of [BTN.FORWARD, BTN.FORWARD | BTN.JUMP]) {
      mode.clear();
      let want = mode.preview(sim.eyePos(p), p.move.vel, 'smoke', p.yaw, 0.3, false);
      for (let i = 0; i < 90 && !mode.last; i++) {
        sim.queueCmd(p.id, cmd(sim, p, btn | (i > 60 && i < 70 ? BTN.ATTACK : 0), p.yaw, 0.3));
        sim.step();
        want = mode.preview(sim.eyePos(p), p.move.vel, 'smoke', p.yaw, 0.3, false);
      }
      expect(mode.last!.path.end).toEqual(want.end);
      const still = mode.preview(sim.eyePos(p), { x: 0, y: 0, z: 0 }, 'smoke', p.yaw, 0.3, false);
      far = Math.max(far, Math.hypot(still.end.x - want.end.x, still.end.z - want.end.z));
    }
    expect(far).toBeGreaterThan(1.5); // im Lauf geworfen fliegt sie deutlich weiter
  });

  it('zurück zum letzten Wurf: gleiche Stelle, gleicher Blick, gleiche Granate; Sprung gilt für den Browser als Einstieg', () => {
    const { sim, p, mode } = setup('neon', 2);
    expect(mode.back(p)).toBe(false);
    p.yaw = 1.1;
    p.pitch = 0.4;
    toss(sim, p, true);
    const at = { ...mode.last!.pos },
      n = p.spawnCount!;
    p.move.pos.x += 3;
    p.yaw = 0;
    p.gun.grenadeSel = 2;
    expect(mode.back(p)).toBe(true);
    expect(p.move.pos).toEqual(at);
    expect([p.yaw, p.pitch]).toEqual([1.1, 0.4]);
    expect(p.gun.grenades[p.gun.grenadeSel]).toBe('smoke');
    expect(p.spawnCount).toBe(n + 1);
    expect(mode.goTo(p, 'gibt es nicht')).toBe(false);
  });

  it('Sprung in den eigenen Rauch räumt nur diesen weg', () => {
    const { sim, p, mode } = setup('ironworks');
    while (!mode.search(50));
    const o = mode.spots!.find((x) => x.kind === 'smoke')!;
    expect(mode.goTo(p, o.id)).toBe(true);
    toss(sim, p, o.lob); // liegt am Ziel, weit weg
    p.pitch = -1.4;
    toss(sim, p, true); // liegt vor den eigenen Füßen
    expect(sim.smokes.length).toBe(2);
    expect(mode.goTo(p, o.id)).toBe(true);
    expect(sim.smokes.length).toBe(1);
    expect(Math.hypot(sim.smokes[0].pos.x - o.land.x, sim.smokes[0].pos.z - o.land.z)).toBeLessThan(1);
  });

  it('ohne die Option bleibt das Bombenspiel unverändert: geworfene Granaten sind weg', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', seed: 5, skipWarmup: true });
    expect(sim.mode).not.toBeInstanceOf(NadePractice);
    expect(sim.mode.keepNades).toBeUndefined();
  });
});
