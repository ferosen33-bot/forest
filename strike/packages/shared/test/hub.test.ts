import { describe, expect, it } from 'vitest';
import { BTN, CAST, CollisionWorld, eyeHeight, getMap, HubMode, HUB_MAP, isMapId, MAPS, MOVEMENT, NavGrid, Simulation, TICK_DT, type SimEvent, type SimPlayer } from '../src';

const map = getMap('hub');
const hub = map.hub!;
const world = new CollisionWorld(map);
const cmd = (seq: number, buttons: number, yaw: number) => ({ seq, buttons, yaw, pitch: 0, viewTick: 0, sw: 0 });

function join(n = 1) {
  const sim = new Simulation({ mode: 'hub', mapId: 'hub', seed: 3 });
  const ps: SimPlayer[] = [];
  for (let i = 0; i < n; i++) ps.push(sim.addPlayer({ name: `P${i}`, team: 1 }));
  sim.step();
  return { sim, ps, mode: sim.mode as HubMode };
}

describe('Basis', () => {
  it('steht in keiner Kartenauswahl und lässt sich nicht als Match-Karte anfordern', () => {
    expect(MAPS.some((m) => m.id === HUB_MAP.id)).toBe(false);
    expect(isMapId('hub')).toBe(false);
  });

  it('jede Station ist vom Anleger zu Fuß erreichbar, und die Schnellreise setzt frei auf den Boden', () => {
    const nav = new NavGrid(map, world);
    const from = nav.nearest(map.spawns[1][0].pos);
    const ok = nav.reachable(from);
    for (const s of hub.stations) {
      const n = nav.nearest(s.pos);
      expect(ok[n], `${s.id} erreichbar`).toBeTruthy();
      expect(Math.hypot(nav.pos(n).x - s.pos.x, nav.pos(n).z - s.pos.z), `${s.id} ohne Wegpunkt`).toBeLessThan(1.5);
      const a = s.arrive.pos;
      const y = world.supportHeight(a.x, a.z, MOVEMENT.hullRadius, a.y - 2, a.y + 1);
      expect(Math.abs(y - a.y), `${s.id} Boden`).toBeLessThan(0.05);
      expect(world.hullOverlaps(a.x, y, a.z, MOVEMENT.hullRadius, MOVEMENT.standHeight), `${s.id} steckt fest`).toBe(false);
    }
    // obere Ebene und Strand
    for (const [x, y, z] of [[38, 4.6, -10], [50, 4.6, 40], [-42, -1, 30], [0, -1.4, 60]]) expect(ok[nav.nearest({ x, y, z })], `${x},${y},${z}`).toBeTruthy();
  });

  it('alle zwölf Leute stehen auf dem Boden neben ihrer Station, sind zu Fuß erreichbar und versperren keine', () => {
    expect(hub.folk.map((f) => f.who).sort()).toEqual(CAST.map((p) => p.id).sort());
    const nav = new NavGrid(map, world),
      ok = nav.reachable(nav.nearest(map.spawns[1][0].pos));
    for (const f of hub.folk) {
      const home = hub.stations.find((s) => s.id === CAST.find((p) => p.id === f.who)!.at)!;
      expect(Math.hypot(home.pos.x - f.pos.x, home.pos.z - f.pos.z), `${f.who} steht bei ${home.id}`).toBeLessThan(7);
      expect(Math.abs(world.supportHeight(f.pos.x + 0.6, f.pos.z, 0.2, f.pos.y - 1, f.pos.y + 0.5) - f.pos.y), `${f.who} Boden`).toBeLessThan(0.05);
      const n = nav.pos(nav.nearest({ x: f.pos.x - Math.sin(f.yaw) * 1.2, y: f.pos.y, z: f.pos.z - Math.cos(f.yaw) * 1.2 }));
      expect(ok[nav.nearest(n)], `${f.who} erreichbar`).toBeTruthy();
      expect(Math.hypot(n.x - f.pos.x, n.z - f.pos.z), `${f.who} nah genug zum Reden`).toBeLessThan(2.2);
      for (const s of hub.stations) {
        const dx = f.pos.x - s.pos.x,
          dz = f.pos.z - s.pos.z,
          c = Math.cos(s.yaw),
          q = Math.sin(s.yaw);
        expect(Math.abs(dx * c - dz * q) < s.reach[0] && Math.abs(dx * q + dz * c) < s.reach[1] && Math.abs(f.pos.y - s.pos.y) < 1.6, `${f.who} im Bereich von ${s.id}`).toBe(false);
      }
    }
  });

  it('jeder Startplatz ist frei', () => {
    for (const s of map.spawns[1]) expect(world.hullOverlaps(s.pos.x, s.pos.y, s.pos.z, MOVEMENT.hullRadius, MOVEMENT.standHeight)).toBe(false);
  });

  it('nach der Schnellreise gilt der neue Blick, auch wenn noch ein Befehl mit dem alten unterwegs ist', () => {
    const { sim, ps, mode } = join();
    const s = hub.stations.find((q) => q.id === 'neon')!;
    const self = () => sim.snapshotFor(ps[0].id, sim.sharedSnapshot()).me!;
    const before = self().sp;
    expect(mode.travel(ps[0], 'neon')).toBe(true);
    sim.queueCmd(ps[0].id, cmd(1, 0, 0));
    sim.step();
    const me = self();
    expect(me.sp).toBeGreaterThan(before!);
    expect(me.yaw).toBeCloseTo(s.arrive.yaw, 5);
    // zwei Sekunden geradeaus: mitten durch das Tor
    for (let i = 0; i < 130; i++) {
      sim.queueCmd(ps[0].id, cmd(2 + i, BTN.FORWARD, me.yaw!));
      sim.step();
    }
    expect(ps[0].move.pos.x).toBeGreaterThan(s.pos.x - 0.45);
  });

  it('wer ins Wasser fällt, steht wieder an Land', () => {
    const { sim, ps } = join();
    const p = ps[0];
    p.move.pos = { x: 40, y: -1, z: 60 };
    p.move.onGround = false;
    const seen: SimEvent[] = [];
    for (let i = 0; i < 90; i++) {
      sim.step();
      seen.push(...sim.events);
      sim.events.length = 0;
    }
    expect(seen.some((e) => e.e === 'splash' && e.p === p.id)).toBe(true);
    expect(p.alive).toBe(true);
    expect(p.move.pos.y).toBeGreaterThan(-1.6);
  });

  it('niemand trägt eine Waffe, niemand verletzt jemanden, Stürze tun nicht weh', () => {
    const { sim, ps } = join(2);
    expect(ps.every((p) => !p.gun.slots[1] && !p.gun.slots[2] && !p.gun.slots[3])).toBe(true);
    ps[0].move.pos = { x: 50, y: 22, z: 10 };
    ps[0].move.onGround = false;
    for (let i = 0; i < 200; i++) {
      for (const p of ps) p.queue.push(cmd(i, BTN.ATTACK, 0) as never);
      sim.step();
    }
    expect(ps.map((p) => p.hp)).toEqual([100, 100]);
  });

  it('Schnellreise und Gesten: nur bekannte Ziele, nicht beliebig oft', () => {
    const { sim, ps, mode } = join();
    const p = ps[0];
    expect(mode.travel(p, 'gibtsnicht')).toBe(false);
    expect(mode.travel(p, 'ranked')).toBe(true);
    expect(Math.hypot(p.move.pos.x, p.move.pos.z + 43.5)).toBeLessThan(0.1);
    expect(mode.travel(p, 'cases')).toBe(false);
    for (let i = 0; i < 60; i++) sim.step();
    sim.events.length = 0;
    expect(mode.emote(p, 'dance')).toBe(true);
    expect(mode.emote(p, 'dance')).toBe(false);
    expect(mode.emote(p, 'nackt' as never)).toBe(false);
    expect(sim.events.filter((e) => e.e === 'emote')).toHaveLength(1);
  });

  it('die Sprungstrecke ist mit normalen Sprüngen zu schaffen und wird gestoppt', () => {
    const { sim, ps } = join();
    const p = ps[0];
    // Bahn über die Pontons, die Simse an der Hafenmauer, das Dach und die Kisten zum Ausguck
    const way: [number, number, number][] = [[26.5, -1.4, 51.2], ...hub.pieces.filter((q) => q.kind === 'pontoon' && q.pos.z > 45).map((q) => [q.pos.x, q.pos.y, q.pos.z] as [number, number, number]), [44.2, 4.6, 44.2], [45.6, 4.6, 40], [48, 5.35, 40], [51.4, 6.1, 37.4], [54.8, 6.85, 34.4], [57, 7.6, 29.6]];
    p.move.pos = { x: 25, y: -1.4, z: 51.2 };
    p.move.vel = { x: 0, y: 0, z: 0 };
    p.move.onGround = true;
    const seen: SimEvent[] = [];
    let k = 0,
      seq = 1,
      t = 0;
    while (k < way.length && t < 60 / TICK_DT) {
      const [x, y, z] = way[k],
        m = p.move;
      const d = Math.hypot(x - m.pos.x, z - m.pos.z);
      const speed = Math.hypot(m.vel.x, m.vel.z);
      if (d < 0.6 && speed < 0.6 && m.onGround && Math.abs(m.pos.y - y) < 0.2) {
        k++;
        continue;
      }
      // über der Mitte anhalten, sonst Richtung Ziel; vor der Kante abspringen
      let b = BTN.FORWARD;
      const yaw = Math.atan2(-(x - m.pos.x), -(z - m.pos.z));
      if (d < 0.6) b = 0;
      const ahead = world.supportHeight(m.pos.x - Math.sin(yaw) * 0.6, m.pos.z - Math.cos(yaw) * 0.6, 0.05, m.pos.y - 0.3, m.pos.y + 0.3);
      if (m.onGround && d > 0.9 && (ahead === -Infinity || (y - m.pos.y > 0.4 && d < 2.3)) && !(p.lastButtons & BTN.JUMP)) b |= BTN.JUMP;
      p.queue.push(cmd(seq++, b, (yaw + Math.PI * 2) % (Math.PI * 2)) as never);
      sim.step();
      seen.push(...sim.events);
      sim.events.length = 0;
      t++;
    }
    expect(k, `hängt vor Punkt ${way[k]} bei ${p.move.pos.x.toFixed(1)},${p.move.pos.y.toFixed(1)},${p.move.pos.z.toFixed(1)}`).toBe(way.length);
    const marks = seen.filter((e) => e.e === 'course');
    expect(marks.map((e) => e.e === 'course' && e.k)).toEqual([1, 2, 3]);
    expect(eyeHeight(0)).toBeGreaterThan(1);
  });
});
