import { describe, expect, it } from 'vitest';
import { anglesFromDir, BOMB_MAPS, type BombMode, Simulation, type SimPlayer } from '../src';
import { HOLD_CONTACT, holdPosts, type HoldPost } from '../src/sim/holdPosts';

const EYE = 1.6;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/** Winkel zwischen Blick und Punkt (rad) */
const off = (p: SimPlayer, q: { x: number; z: number }) =>
  Math.abs(((((p.yaw - anglesFromDir({ x: q.x - p.move.pos.x, y: 0, z: q.z - p.move.pos.z }).yaw) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI);

type Post = { posts: HoldPost[]; i: number; there: boolean };
const postOf = (p: SimPlayer) => (p.brain as unknown as { post: Post | null }).post;

/** Runde läuft, der einzige Angreifer steht still an seinem Einstieg: Verteidiger beziehen ungestört ihre Posten */
function defenders(mapId: string, seed: number, seconds: number) {
  const sim = new Simulation({ mode: 'casual', mapId, seed, botSkill: 0.55, skipWarmup: true });
  for (let i = 0; i < 5; i++) sim.addBot(2);
  sim.addPlayer({ name: 'Angreifer', team: 1 });
  const mode = sim.mode as BombMode;
  mode.startMatch();
  for (let i = 0; i < 64 * 40 && mode.phase !== 'live'; i++) sim.step();
  expect(mode.phase).toBe('live');
  // ohne Granaten: Werfen und Wegdrehen vor der eigenen Blendgranate gehen sonst vor
  for (const p of sim.players.values()) p.gun.grenades = [];
  for (let i = 0; i < 64 * seconds; i++) sim.step();
  return { sim, mode, bots: [...sim.players.values()].filter((p) => p.brain && p.team === 2) };
}

describe('Halteposten der Verteidiger-Bots', () => {
  it('gibt es auf jeder Bombenkarte für jeden Platz: der Zugang ist auf mittlere Entfernung zu sehen, meist hinter einer Ecke', () => {
    for (const id of BOMB_MAPS) {
      const sim = new Simulation({ mode: 'casual', mapId: id, seed: 1 });
      let corners = 0,
        all = 0;
      sim.map.bombsites!.forEach((site, si) => {
        const z = site.zone,
          c = { x: (z.min.x + z.max.x) / 2, y: z.min.y + 1, z: (z.min.z + z.max.z) / 2 };
        const posts = [0, 1, 2].flatMap((ri) => holdPosts(sim, si, c, ri));
        expect(posts.length, `${id} ${si}`).toBeGreaterThan(2);
        for (const p of posts) {
          all++;
          const d = dist(p.pos, p.look);
          expect(d).toBeGreaterThanOrEqual(HOLD_CONTACT.min);
          expect(d).toBeLessThanOrEqual(HOLD_CONTACT.max);
          expect(sim.world.lineOfSight({ ...p.look, y: p.look.y + EYE }, { ...p.pos, y: p.pos.y + EYE })).toBe(true);
          if (!p.cover) continue;
          corners++;
          expect(dist(p.pos, p.cover)).toBeLessThan(2.5);
          expect(sim.world.lineOfSight({ ...p.look, y: p.look.y + EYE }, { ...p.cover, y: p.cover.y + EYE })).toBe(false);
        }
      });
      expect(corners / all, id).toBeGreaterThan(0.6);
    }
  });

  it('Verteidiger stehen nach dem Anlauf auf verschiedenen Posten, sehen auf den Zugang und wechseln nicht dauernd', () => {
    const { sim, mode, bots } = defenders('dustfront', 5, 24);
    const held = bots.filter((p) => postOf(p)?.there);
    expect(held.length).toBeGreaterThanOrEqual(3);
    for (const p of held) {
      const post = postOf(p)!,
        at = post.posts[post.i];
      if (dist(p.move.pos, at.pos) < 0.6) expect(off(p, at.look)).toBeLessThan(0.35);
      for (const q of held) if (q !== p) expect(dist(p.move.pos, q.move.pos)).toBeGreaterThan(0.8);
    }
    // 20 s lang höchstens ein Wechsel je Bot
    const was = new Map(held.map((p) => [p.id, postOf(p)!.i]));
    const moves = new Map<number, number>();
    for (let t = 0; t < 64 * 20 && mode.phase === 'live'; t++) {
      sim.step();
      for (const p of held) {
        const i = postOf(p)?.i ?? -1;
        if (i !== was.get(p.id)) (was.set(p.id, i), moves.set(p.id, (moves.get(p.id) ?? 0) + 1));
      }
    }
    for (const n of moves.values()) expect(n).toBeLessThan(2);
  });

  it('zum Nachladen geht er einen Schritt hinter die Ecke und kommt danach zurück', () => {
    const { sim, bots } = defenders('dustfront', 5, 24);
    const p = bots.find((b) => {
      const post = postOf(b);
      return post?.there && post.posts[post.i].cover && dist(b.move.pos, post.posts[post.i].pos) < 0.6;
    })!;
    expect(p).toBeDefined();
    const st = postOf(p)!,
      post = st.posts[st.i],
      i = st.i;
    (st as unknown as { until: number }).until = 1e9;
    p.gun.reloadEnd = sim.time + 2.5;
    let nearest = 9;
    for (let t = 0; t < 64 * 2; t++) {
      sim.step();
      nearest = Math.min(nearest, dist(p.move.pos, post.cover!));
    }
    expect(nearest).toBeLessThan(0.6);
    p.gun.reloadEnd = 0;
    for (let t = 0; t < 64 * 2; t++) sim.step();
    expect(postOf(p)!.i).toBe(i);
    expect(dist(p.move.pos, post.pos)).toBeLessThan(0.7);
  });

  it('hört er auf dem Weg einen Gegner, bleibt er stehen und zielt dorthin, statt weiterzulaufen', () => {
    const { sim, bots } = defenders('dustfront', 5, 4);
    const p = bots.find((b) => {
      const post = postOf(b);
      return post && !post.there && dist(b.move.pos, post.posts[post.i].pos) > 12 && Math.hypot(b.move.vel.x, b.move.vel.z) > 2;
    })!;
    expect(p).toBeDefined();
    const brain = p.brain as unknown as { lastKnown: unknown; lastKnownAt: number };
    const from = { x: p.move.pos.x + 20, y: p.move.pos.y, z: p.move.pos.z };
    let walked = 0;
    for (let t = 0; t < 64 * 2; t++) {
      brain.lastKnown = from;
      brain.lastKnownAt = sim.time;
      const a = { ...p.move.pos };
      sim.step();
      if (t > 32) walked += dist(a, p.move.pos);
    }
    expect(walked).toBeLessThan(0.5);
    expect(off(p, from)).toBeLessThan(0.3);
  });
});
