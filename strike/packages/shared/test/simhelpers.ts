import { BTN, giveWeapon, selectBest, Simulation, type SimPlayer, type UserCmd } from '../src';

let seqs = new Map<number, number>();
export function cmd(sim: Simulation, p: SimPlayer, buttons = 0, yaw = p.yaw, pitch = p.pitch, viewTick = sim.tick - 1): UserCmd {
  const seq = (seqs.get(p.id) ?? 0) + 1;
  seqs.set(p.id, seq);
  return { seq, buttons, yaw, pitch, viewTick, sw: 0 };
}
export function resetSeqs() {
  seqs = new Map();
}
/** Führt n Ticks aus; der Spieler p sendet in jedem Tick das Kommando f(i). */
export function drive(sim: Simulation, n: number, inputs: [SimPlayer, (i: number) => number][] = []) {
  for (let i = 0; i < n; i++) {
    for (const [p, f] of inputs) sim.queueCmd(p.id, cmd(sim, p, f(i)));
    sim.step();
  }
}
export function arm(p: SimPlayer, id = 'ak') {
  giveWeapon(p.gun, id);
  selectBest(p.gun);
  p.gun.drawEnd = 0;
  p.gun.nextFire = 0;
}
export { BTN };
