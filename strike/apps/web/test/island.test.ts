import { describe, expect, it } from 'vitest';
import { Simulation } from '@strike/shared';
import { Island, readGuest } from '../src/net/island';
import type { PeersChange, RoomLike, RoomPeer } from '../src/net/roomLink';

/** Raum im Speicher: Presence wird erst mit `flush()` verteilt, der neueste Stand gewinnt */
class Room {
  who = new Map<string, Record<string, unknown>>();
  fns = new Map<string, (c: PeersChange) => void>();
  sends = 0;
  view = (me: string): RoomPeer[] => [...this.who].map(([peer, presence]) => ({ peer, isMe: peer === me, sameTab: peer === me, presence }));
  open(peer: string): RoomLike {
    this.who.set(peer, {});
    return {
      presence: async (patch) => {
        this.sends++;
        const next = { ...this.who.get(peer), ...patch };
        for (const k of Object.keys(next)) if (next[k] === null) delete next[k];
        this.who.set(peer, next);
      },
      peers: () => this.view(peer),
      onPeers: (fn) => (this.fns.set(peer, fn), () => void this.fns.delete(peer)),
      connected: () => true,
      join: () => Promise.reject(new Error('nicht nötig')),
    };
  }
  flush() {
    for (const [peer, fn] of this.fns) fn({ peers: this.view(peer), joined: [], left: [], updated: [] });
  }
}
const visitor = async (room: Room, peer: string, name: string) => {
  const sim = new Simulation({ mode: 'hub', mapId: 'hub', seed: 1 });
  const me = sim.addPlayer({ name, team: 1 });
  const island = new Island(sim, me.id, Promise.resolve(room.open(peer)));
  await Promise.resolve();
  return { sim, me, island };
};
const run = (room: Room, all: { sim: Simulation; island: Island }[], ticks: number) => {
  for (let i = 0; i < ticks; i++) {
    for (const v of all) {
      v.sim.step();
      v.island.step();
    }
    if (i % 2 === 0) room.flush();
  }
};

describe('Gemeinsame Insel im Artefakt', () => {
  it('zwei Seiten sehen einander, folgen einander und verabschieden sich', async () => {
    const room = new Room();
    const a = await visitor(room, 'a', 'Anna'),
      b = await visitor(room, 'b', 'Ben');
    run(room, [a, b], 40);
    const ben = () => [...a.sim.players.values()].find((p) => p.name === 'Ben');
    expect([...a.sim.players.values()].map((p) => p.name)).toEqual(['Anna', 'Ben']);
    expect([...b.sim.players.values()].map((p) => p.name)).toEqual(['Ben', 'Anna']);
    expect(ben()!.bot).toBe(false);

    // Ben läuft: Seine Figur gleitet bei Anna hinterher, ohne zu springen
    let worst = 0,
      last = { ...ben()!.move.pos };
    for (let i = 0; i < 96; i++) {
      b.me.move.pos.x += 5 / 64;
      run(room, [a, b], 1);
      const now = ben()!.move.pos;
      worst = Math.max(worst, Math.hypot(now.x - last.x, now.z - last.z));
      last = { ...now };
    }
    expect(worst).toBeLessThan(0.25);
    run(room, [a, b], 60);
    expect(ben()!.move.pos.x).toBeCloseTo(b.me.move.pos.x, 1);
    expect(ben()!.move.pos.z).toBeCloseTo(b.me.move.pos.z, 1);

    // Schnellreise, Geste und Chat kommen genau einmal an
    b.sim.spawnPlayer(b.me, { pos: { x: 45, y: 0, z: 34 }, yaw: 1 }, true);
    b.island.onEmote('dance');
    b.island.onChat('Hallo');
    a.sim.takeEvents();
    run(room, [a, b], 60);
    const ev = a.sim.takeEvents();
    expect(ev.filter((e) => e.e === 'emote')).toEqual([{ e: 'emote', p: ben()!.id, id: 'dance' }]);
    expect(ev.filter((e) => e.e === 'msg' && e.kind === 'chat')).toMatchObject([{ text: 'Hallo', from: 'Ben' }]);
    expect(Math.hypot(ben()!.move.pos.x - 45, ben()!.move.pos.z - 34)).toBeLessThan(0.3);

    b.island.leave();
    run(room, [a], 4);
    expect(ben()).toBeUndefined();
  });

  it('meldet höchstens zehnmal je Sekunde und im Stehen gar nicht', async () => {
    const room = new Room();
    const a = await visitor(room, 'a', 'Anna');
    run(room, [a], 64);
    const still = room.sends;
    run(room, [a], 640);
    expect(room.sends).toBe(still);
    for (let i = 0; i < 640; i++) {
      a.me.move.pos.x = Math.sin(i / 40) * 5;
      run(room, [a], 1);
    }
    expect(room.sends - still).toBeLessThanOrEqual(101);
    expect(room.sends - still).toBeGreaterThan(60);
  });

  it('fremde Angaben werden begrenzt; höchstens 23 andere', async () => {
    const peer = (i: unknown, s: unknown = 'strike'): RoomPeer => ({ peer: 'x', isMe: false, sameTab: false, presence: { s, i } });
    const ok = ['Eva', 2, 9, 1e9, -1e9, NaN, 'x', 5, 1, 'g_leather', 'p_koi', 'quatsch', 1, 'a\u202eb\nc', 1];
    const g = readGuest(peer(ok))!;
    expect(g).toMatchObject({ name: 'Eva', team: 2, look: 3, duck: 1, wear: { glove: 'g_leather' }, emote: null, text: 'abc' });
    for (const v of [g.pos.x, g.pos.y, g.pos.z, g.yaw]) expect(Math.abs(v)).toBeLessThan(80);
    for (const bad of [peer(undefined), peer([]), peer({ length: 15 }), peer(ok, 'anderes'), peer('…')]) expect(readGuest(bad)).toBeNull();
    const room = new Room();
    const a = await visitor(room, 'a', 'Anna');
    for (let i = 0; i < 40; i++) room.who.set(`p${i}`, { s: 'strike', i: ok });
    room.flush();
    run(room, [a], 4);
    expect(a.sim.players.size).toBe(24);
  });
});
