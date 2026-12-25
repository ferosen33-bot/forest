import { describe, expect, it } from 'vitest';
import { BombMode, giveWeapon, gunValue, LOOT, Simulation, WEAPON_BY_ID, type HeldWeapon, type SimPlayer } from '../src';

const held = (id: string, mags = 3): HeldWeapon => ({ id, mag: mags ? WEAPON_BY_ID[id].magSize : 0, reserve: Math.max(0, mags - 1) * WEAPON_BY_ID[id].magSize });

/** Match mitten in der Runde; nur `bot` (und `mate`) leben, alle anderen stören nicht */
function scene(gun: string | null) {
  const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', seed: 5, botSkill: 0.55, skipWarmup: true });
  for (let i = 0; i < 10; i++) sim.addBot(i % 2 ? 1 : 2);
  const mode = sim.mode as BombMode;
  for (let i = 0; i < 64 * 40 && mode.phase !== 'live'; i++) sim.step();
  for (let i = 0; i < 64; i++) sim.step();
  const [bot, mate] = [...sim.players.values()].filter((p) => p.team === 1 && !p.hasBomb);
  for (const p of [bot, mate]) p.gun.slots[1] = gun ? held(gun) : null;
  sim.drops!.clear();
  return { sim, mode, bot, mate };
}
/** Waffe `dist` m neben den Bot legen, wo Platz ist und er sie sehen kann */
function lay(sim: Simulation, bot: SimPlayer, w: HeldWeapon, dist: number) {
  const other = [...sim.players.values()].find((p) => p.team === 2)!;
  other.gun.slots[1] = w;
  sim.drops!.dropSlot(other, 1);
  const o = sim.drops!.list.at(-1)!;
  const at = bot.move.pos;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const pos = { x: at.x + Math.sin(a) * dist, y: at.y + 0.1, z: at.z + Math.cos(a) * dist };
    if (!sim.world.lineOfSight(sim.eyePos(bot), { ...pos, y: pos.y + 0.2 }) || sim.world.hullOverlaps(pos.x, at.y + 0.3, pos.z, 0.4, 1.4)) continue;
    Object.assign(o, { pos, vel: { x: 0, y: 0, z: 0 }, resting: true });
    return o;
  }
  throw new Error('kein Platz');
}
const run = (sim: Simulation, sec: number, until: () => boolean) => {
  for (let i = 0; i < sec * 64; i++) {
    sim.step();
    if (until()) return true;
  }
  return false;
};

describe('Bots holen sich bessere Waffen', () => {
  it('Wert: Preis zählt, knappe Munition mindert ihn, ohne Munition ist die Waffe nichts wert', () => {
    expect(gunValue(null)).toBe(0);
    expect(gunValue(held('ak', 0))).toBe(0);
    expect(gunValue(held('ak'))).toBe(2700);
    expect(gunValue(held('ak', 1))).toBeLessThan(2700);
    // AK gegen M4 lohnt den Tausch nicht, Maschinenpistole gegen Sturmgewehr schon
    expect(gunValue(held('m4')) - gunValue(held('ak'))).toBeLessThan(LOOT.gain);
    expect(gunValue(held('awm')) - gunValue(held('ak'))).toBeLessThan(LOOT.gain);
    expect(gunValue(held('ak')) - gunValue(held('mako'))).toBeGreaterThan(LOOT.gain);
  });

  it('tauscht die Maschinenpistole gegen ein Sturmgewehr: hingehen, hinsehen, Taste drücken; die alte bleibt liegen', () => {
    const { sim, bot, mate } = scene('mako');
    mate.gun.slots[1] = held('ak');
    lay(sim, bot, held('m4'), 5);
    expect(run(sim, 6, () => bot.gun.slots[1]?.id === 'm4')).toBe(true);
    expect(sim.drops!.list.some((o) => o.weapon.id === 'mako' && o.by === bot.id)).toBe(true);
    // und holt sie danach nicht zurück
    run(sim, 3, () => false);
    expect(!bot.alive || bot.gun.slots[1]?.id === 'm4').toBe(true);
  });

  it('lässt Gleichwertiges liegen und nimmt es, sobald die eigene Munition fast weg ist', () => {
    const { sim, bot, mate } = scene('ak');
    lay(sim, bot, held('m4'), 4);
    expect(run(sim, 3, () => bot.gun.slots[1]?.id === 'm4' || mate.gun.slots[1]?.id === 'm4')).toBe(false);
    const b = scene('ak');
    b.mate.gun.slots[1] = held('m4');
    b.bot.gun.slots[1] = { id: 'ak', mag: 3, reserve: 0 };
    lay(b.sim, b.bot, held('m4'), 4);
    expect(run(b.sim, 6, () => b.bot.gun.slots[1]?.id === 'm4')).toBe(true);
  });

  it('überlässt sie einem Menschen, der näher dran ist', () => {
    const { sim, bot, mate } = scene('mako');
    giveWeapon(mate.gun, 'wasp');
    const o = lay(sim, bot, held('ak'), 5);
    mate.bot = false;
    mate.brain = undefined;
    mate.move.pos = { x: o.pos.x + 1.4, y: mate.move.pos.y, z: o.pos.z };
    expect(run(sim, 3, () => bot.gun.slots[1]?.id === 'ak')).toBe(false);
  });
});
