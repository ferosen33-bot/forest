import { beforeEach, describe, expect, it } from 'vitest';
import {
  anglesFromDir,
  applyPanes,
  BombMode,
  CollisionWorld,
  decodePane,
  encodePanes,
  getMap,
  GLASS,
  MAPS,
  NavGrid,
  paneId,
  Simulation,
  SmokeVolume,
  stepGrenade,
  TICK_DT,
  type Brush,
  type SimEvent,
  type SimPlayer,
  type Vec3,
  type Zone,
} from '../src';
import { arm, BTN, cmd, drive, resetSeqs } from './simhelpers';

type GlassEvent = Extract<SimEvent, { e: 'glass' }>;
const glassOf = (evs: SimEvent[]) => evs.filter((e): e is GlassEvent => e.e === 'glass');
const mid = (z: Zone): Vec3 => ({ x: (z.min.x + z.max.x) / 2, y: (z.min.y + z.max.y) / 2, z: (z.min.z + z.max.z) / 2 });
/** Scheibe der Laborwand auf Frostline: davor und dahinter ebener Boden */
const LAB = getMap('frostline').panes!.findIndex((z) => z.min.y < 1 && z.min.x < 35.2 && z.max.x > 35.2 && z.max.z - z.min.z < 0.1);

beforeEach(() => resetSeqs());

/** Schütze und Ziel beiderseits der Laborscheibe */
function atWindow(weapon = 'ak', seed = 1) {
  const sim = new Simulation({ mode: 'competitive', mapId: 'frostline', skipWarmup: true, seed });
  const z = mid(sim.map.panes![LAB]);
  const a = sim.addPlayer({ name: 'A', team: 1 });
  const v = sim.addPlayer({ name: 'V', team: 2 });
  sim.spawnPlayer(a, { pos: { x: z.x, y: 0, z: z.z - 3 }, yaw: Math.PI });
  sim.spawnPlayer(v, { pos: { x: z.x, y: 0, z: z.z + 4 }, yaw: 0 });
  arm(a, weapon);
  const mode = sim.mode as BombMode;
  mode.phase = 'live';
  mode.phaseEnd = sim.time + 100;
  mode.roundStart = sim.time;
  drive(sim, 5);
  sim.takeEvents();
  return { sim, a, v, mode, z };
}
function shoot(sim: Simulation, a: SimPlayer, to: Vec3) {
  const eye = sim.eyePos(a);
  const ang = anglesFromDir({ x: to.x - eye.x, y: to.y - eye.y, z: to.z - eye.z });
  a.gun.nextFire = 0;
  sim.queueCmd(a.id, cmd(sim, a, BTN.ATTACK, ang.yaw, ang.pitch));
  sim.step();
  sim.queueCmd(a.id, cmd(sim, a, 0, ang.yaw, ang.pitch));
  sim.step();
  return sim.takeEvents();
}
const snap = (sim: Simulation, p: SimPlayer) => sim.snapshotFor(p.id, sim.sharedSnapshot());
const passable = (sim: Simulation, z: Vec3) => sim.world.raycast({ x: z.x, y: z.y, z: z.z - 1 }, { x: 0, y: 0, z: 1 }, 2) === null;

describe('Glasscheiben: Kugeln', () => {
  it('Gewehr: erster Treffer reißt, zweiter bricht; danach ist die Öffnung frei', () => {
    const { sim, a, z } = atWindow();
    sim.players.get(2)!.move.pos.x += 6;
    expect(passable(sim, z)).toBe(false);
    const one = shoot(sim, a, z);
    expect(glassOf(one).map((e) => [e.i, e.s])).toEqual([[LAB, 1]]);
    // Glas meldet keinen gewöhnlichen Einschlag an der Scheibe
    expect(one.some((e) => e.e === 'impact' && Math.abs(e.z - z.z) < 0.1)).toBe(false);
    expect(decodePane(snap(sim, a).gl, LAB)).toBe(1);
    expect(passable(sim, z)).toBe(false);
    drive(sim, 30);
    const two = shoot(sim, a, z);
    expect(glassOf(two).map((e) => [e.i, e.s])).toEqual([[LAB, 2]]);
    expect(passable(sim, z)).toBe(true);
    // Eine zerbrochene Scheibe meldet sich nicht noch einmal
    drive(sim, 30);
    expect(glassOf(shoot(sim, a, z))).toEqual([]);
  });

  it('Scharfschützengewehr und Schrot brechen sie mit einem Schuss, die Pistole braucht mehr', () => {
    const states = (w: string) => {
      resetSeqs();
      const { sim, a, z } = atWindow(w);
      sim.players.get(2)!.move.pos.x += 6;
      shoot(sim, a, z);
      return sim.glass.state[LAB];
    };
    expect(states('awm')).toBe(2);
    expect(states('breacher')).toBe(2);
    expect(states('p9')).toBe(1);
  });

  it('die Kugel trifft den Gegner dahinter fast ungebremst und zählt nicht als Wanddurchschuss', () => {
    let bang: boolean | null = null;
    const { sim, a, v } = atWindow();
    sim.onPlayerHit = (_a, _v, _r, _k, _w, wallbang) => (bang = wallbang);
    const target = { x: v.move.pos.x, y: v.move.pos.y + 1.2, z: v.move.pos.z };
    shoot(sim, a, target);
    const through = 100 - v.hp;
    expect(through).toBeGreaterThan(0);
    expect(bang).toBe(false);
    resetSeqs();
    const open = atWindow();
    open.sim.glass.hit(LAB, 999, target, { x: 0, y: 0, z: 1 }, 0);
    shoot(open.sim, open.a, target);
    const free = 100 - open.v.hp;
    expect(through).toBeLessThanOrEqual(free);
    expect(through).toBeGreaterThan(free * 0.88);
  });

  it('das Messer bricht sie sofort', () => {
    const { sim, a, z } = atWindow('knife');
    sim.spawnPlayer(a, { pos: { x: z.x, y: 0, z: z.z - 0.8 }, yaw: Math.PI });
    a.gun.active = 3;
    a.gun.drawEnd = 0;
    drive(sim, 2);
    shoot(sim, a, { ...z, y: 1.6 });
    drive(sim, 20);
    expect(sim.glass.state[LAB]).toBe(2);
  });
});

describe('Glasscheiben: Granaten, Bombe, Runden', () => {
  const flat: Brush[] = [{ min: { x: -30, y: -1, z: -30 }, max: { x: 30, y: 0, z: 30 }, mat: 'concrete' }];
  const pane: Zone = { min: { x: -2, y: 0, z: -0.012 }, max: { x: 2, y: 3, z: 0.012 } };
  const world = () => new CollisionWorld({ bounds: { min: { x: -30, y: -2, z: -30 }, max: { x: 30, y: 10, z: 30 } }, brushes: flat, ramps: [], dynamics: [], panes: [pane] });
  const nade = () => ({ pos: { x: 0, y: 1.5, z: -3 }, vel: { x: 0, y: 2, z: 14 }, fuse: 3, resting: false, bounces: 0 });

  it('eine Granate durchschlägt die Scheibe und wird langsamer; ohne Glasregel prallt sie ab', () => {
    const w = world(),
      g = nade();
    const hits: number[] = [];
    for (let i = 0; i < 40; i++)
      stepGrenade(g, w, TICK_DT, (k) => {
        hits.push(k);
        w.setEnabled(paneId(k), false);
      });
    expect(hits).toEqual([0]);
    expect(g.pos.z).toBeGreaterThan(1);
    expect(g.vel.z).toBeCloseTo(14 * GLASS.nadeSpeed, 0);
    const w2 = world(),
      g2 = nade();
    for (let i = 0; i < 40; i++) stepGrenade(g2, w2, TICK_DT);
    expect(g2.pos.z).toBeLessThan(0);
  });

  it('Rauch bleibt hinter heilem Glas und zieht durch zerbrochenes', () => {
    const box = (x0: number, x1: number): Brush => ({ min: { x: x0, y: 0, z: -0.2 }, max: { x: x1, y: 6, z: 0.2 }, mat: 'concrete' });
    const room = (broken: boolean) => {
      const w = new CollisionWorld({ bounds: { min: { x: -30, y: -2, z: -30 }, max: { x: 30, y: 10, z: 30 } }, brushes: [...flat, box(-20, -2), box(2, 20), { min: { x: -2, y: 3, z: -0.2 }, max: { x: 2, y: 6, z: 0.2 }, mat: 'concrete' }], ramps: [], dynamics: [], panes: [pane] });
      if (broken) applyPanes(w, 1, '2');
      return new SmokeVolume(w, { x: 0.13, y: 0.07, z: -1.5 }).body(0, 1, 1.5, 1);
    };
    expect(room(false)).toBeLessThan(0.05);
    expect(room(true)).toBeGreaterThan(0.9);
  });

  it('Druckwelle: nah bricht, hinter einer Mauer bleibt heil, die Bombe nimmt auf Mauern keine Rücksicht', () => {
    const { sim, z } = atWindow();
    const panes = sim.map.panes!;
    sim.glass.blast({ x: z.x, y: 1, z: z.z - 2 }, GLASS.blastRange, GLASS.blastDamage, true, sim.time);
    expect(sim.glass.state[LAB]).toBe(2);
    const far = panes.findIndex((p) => Math.hypot(mid(p).x - z.x, mid(p).z - z.z) > 20);
    expect(sim.glass.state[far]).toBe(0);
    const c = mid(panes[far]);
    sim.glass.reset();
    sim.glass.blast({ x: c.x, y: -5, z: c.z }, 30, 600, true, sim.time);
    expect(sim.glass.state[far]).toBe(0);
    sim.glass.blast({ x: c.x, y: -5, z: c.z }, 30, 600, false, sim.time);
    expect(sim.glass.state[far]).toBe(2);
  });

  it('eine neue Runde setzt alle Scheiben wieder ein', () => {
    const { sim, a, mode, z } = atWindow();
    sim.glass.hit(LAB, 999, z, { x: 0, y: 0, z: 1 }, sim.time);
    expect(snap(sim, a).gl).toBeDefined();
    mode.startMatch();
    expect(snap(sim, a).gl).toBeUndefined();
    expect(passable(sim, z)).toBe(false);
  });

  it('ohne Runden wächst eine Scheibe nach, aber nie in einen Spieler hinein', () => {
    const { sim, z } = atWindow();
    const g = sim.glass;
    g.hit(LAB, 999, z, { x: 0, y: 0, z: 1 }, 10);
    g.regrow(10 + GLASS.regrow - 1, []);
    expect(g.state[LAB]).toBe(2);
    g.regrow(10 + GLASS.regrow + 1, [{ x: z.x, y: 0, z: z.z + 1 }]);
    expect(g.state[LAB]).toBe(2);
    g.regrow(10 + GLASS.regrow + 1, [{ x: z.x, y: 0, z: z.z + 9 }]);
    expect(g.state[LAB]).toBe(0);
  });
});

describe('Glasscheiben: Übertragung und Maps', () => {
  it('Text und zurück; heile Scheiben kosten nichts', () => {
    expect(encodePanes([0, 0, 0])).toBeUndefined();
    const c = encodePanes([0, 1, 2]);
    expect([0, 1, 2, 3].map((i) => decodePane(c, i))).toEqual([0, 1, 2, 0]);
    expect(decodePane('9x', 0)).toBe(0);
  });

  it.each(MAPS.map((m) => m.id))('%s: jede Scheibe sitzt in einer freien Öffnung mit Rahmen', (id) => {
    const map = getMap(id);
    const bare = new CollisionWorld({ ...map, panes: undefined });
    for (const z of map.panes ?? []) {
      const c = mid(z);
      const alongX = z.max.x - z.min.x > z.max.z - z.min.z;
      const n = alongX ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
      // frei: 20 cm vor bis 20 cm hinter der Scheibe steht nichts im Weg
      expect(bare.raycast({ x: c.x - n.x * 0.2, y: c.y, z: c.z - n.z * 0.2 }, n, 0.4), `${id} ${JSON.stringify(c)}`).toBeNull();
      // gehalten: unter der Scheibe ist Mauer oder Schwelle
      const below = bare.raycast(c, { x: 0, y: -1, z: 0 }, 5);
      expect(Math.abs(c.y - below!.t - z.min.y), `${id} ${JSON.stringify(c)}`).toBeLessThan(0.06);
      expect(z.max.x - z.min.x + (z.max.z - z.min.z)).toBeLessThan(2.6);
    }
  });

  it('das Wegenetz ist mit zerbrochenen Scheiben dasselbe wie mit heilen', () => {
    const { sim, z } = atWindow();
    sim.glass.hit(LAB, 999, z, { x: 0, y: 0, z: 1 }, sim.time);
    const fresh = new NavGrid(sim.map, new CollisionWorld(sim.map));
    const way = (n: NavGrid) => n.path(n.nearest({ x: z.x, y: 0, z: z.z - 2 }), n.nearest({ x: z.x, y: 0, z: z.z + 2 }))!.map((k) => n.pos(k));
    expect(way(sim.nav)).toEqual(way(fresh));
    expect(way(fresh).length).toBeGreaterThan(8);
    expect(sim.glass.state[LAB]).toBe(2);
    expect(passable(sim, z)).toBe(true);
  });
});
