import { CollisionWorld, MapBuilder, newMoveState, stepMove, TICK_DT, type MoveInput, type MoveState } from '../src';

/** Testwelt: Boden, Wand, Treppe, Rampe, niedrige Decke. */
export function testWorld() {
  const b = new MapBuilder({ id: 't', name: 't', subtitle: '', mode: 'training', theme: 'training', half: 60 });
  b.box(-60, -1, -60, 60, 0, 60, 'concrete');
  b.box(10, 0, -5, 11, 4, 5, 'concrete'); // Wand bei x=10
  b.stairs(-10, 20, -4, 26, 0, 1.2, 'z', 1, 'concrete', 4); // steigt Richtung +z
  b.box(-10, 0, 26, -4, 1.2, 32, 'concrete'); // Podest
  b.ramp(20, 20, 26, 30, 0, 1.5, 'z', 1, 'concrete');
  b.box(20, 0, 30, 26, 1.5, 34, 'concrete');
  b.box(-30, 1.5, -10, -20, 2, 0, 'concrete'); // niedrige Decke (1.5 m)
  return new CollisionWorld(b.def);
}

export const input = (o: Partial<MoveInput> = {}): MoveInput => ({ forward: 0, side: 0, jump: false, crouch: false, walk: false, yaw: 0, speedScale: 1, ...o });

export function run(world: CollisionWorld, s: MoveState, inp: MoveInput | ((i: number) => MoveInput), ticks: number) {
  const evs = [];
  for (let i = 0; i < ticks; i++) evs.push(stepMove(s, typeof inp === 'function' ? inp(i) : inp, world, TICK_DT));
  return evs;
}

export const grounded = (world: CollisionWorld, x: number, z: number, y = 0) => {
  const s = newMoveState({ x, y, z });
  s.onGround = true;
  run(world, s, input(), 2);
  return s;
};
