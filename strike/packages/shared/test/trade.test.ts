import { beforeEach, describe, expect, it } from 'vitest';
import { ECONOMY, KF, packEvents, parseEquipment, Simulation, SmokeVolume, unpackEvents, WEAPON_BY_ID, type SimEvent, type SimPlayer } from '../src';
import { drive, resetSeqs } from './simhelpers';

function setup(live = false) {
  const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', seed: 3, skipWarmup: true });
  const a = sim.addPlayer({ name: 'A', userId: 'a', team: 1 });
  const b = sim.addPlayer({ name: 'B', userId: 'b', team: 2 });
  const c = sim.addPlayer({ name: 'C', userId: 'c', team: 1 });
  drive(sim, live ? 64 * 13 : 32);
  for (const p of [a, b, c]) p.protectUntil = 0;
  for (const p of [a, b, c]) p.money = 9000;
  sim.takeEvents();
  return { sim, a, b, c };
}
const last = <T extends SimEvent['e']>(sim: Simulation, e: T) => sim.takeEvents().filter((x): x is Extract<SimEvent, { e: T }> => x.e === e);

describe('Kaufen: Rückgabe und Weitergabe', () => {
  beforeEach(resetSeqs);

  it('gibt unbenutzte Käufe dieser Runde zum vollen Preis zurück', () => {
    const { sim, a } = setup();
    expect(sim.mode.canBuy(a)).toBe(true);
    for (const i of ['ak', 'smoke', 'helmet', 'harrier']) expect(sim.buy(a.id, i)).toBe(true);
    const cost = WEAPON_BY_ID.ak.price + WEAPON_BY_ID.smoke.price + 1000 + WEAPON_BY_ID.harrier.price;
    expect(a.money).toBe(9000 - cost);
    expect(new Set(sim.refundable(a))).toEqual(new Set(['ak', 'smoke', 'helmet', 'harrier']));
    expect(sim.mode.roundInfo(a).refund?.length).toBe(4);
    for (const i of ['-ak', '-smoke', '-helmet', '-harrier']) expect(sim.buy(a.id, i)).toBe(true);
    expect(a.money).toBe(9000);
    expect(a.gun.slots[1]).toBeNull();
    expect(a.gun.slots[2]?.id).toBe('p9');
    expect(a.gun.grenades).toEqual([]);
    expect([a.armor, a.helmet]).toEqual([0, false]);
    expect(sim.mode.roundInfo(a).refund).toBeUndefined();
  });

  it('nimmt nichts Benutztes, nichts Fremdes und nichts doppelt zurück', () => {
    const { sim, a } = setup();
    sim.buy(a.id, 'ak');
    a.gun.slots[1]!.mag--;
    expect(sim.buy(a.id, '-ak')).toBe(false);
    a.gun.slots[1]!.mag++;
    expect(sim.buy(a.id, '-ak')).toBe(true);
    expect(sim.buy(a.id, '-ak')).toBe(false);
    for (const bad of ['-', '-p9', '-__proto__', '-constructor', '>constructor', '>', '>knife', '>smoke']) expect(sim.buy(a.id, bad)).toBe(false);
    // Weste erst nach dem Helm, beschädigte Rüstung gar nicht
    sim.buy(a.id, 'kevlar');
    sim.buy(a.id, 'helmet');
    expect(sim.buy(a.id, '-kevlar')).toBe(false);
    a.armor = 80;
    expect(sim.buy(a.id, '-helmet')).toBe(false);
    expect(a.money).toBe(9000 - 650 - 350);
    a.money = ECONOMY.maxMoney;
    a.armor = 100;
    sim.buy(a.id, '-helmet');
    expect(a.money).toBe(ECONOMY.maxMoney);
  });

  it('kauft eine Waffe für Mitspieler: eigene Waffe bleibt, der Mitspieler hebt sie auf', () => {
    const { sim, a, c } = setup();
    sim.buy(a.id, 'ak');
    const before = a.money;
    expect(sim.buy(a.id, '>ak')).toBe(true);
    expect(a.money).toBe(before - WEAPON_BY_ID.ak.price);
    expect(a.gun.slots[1]?.id).toBe('ak');
    drive(sim, 64);
    expect(sim.drops!.list.length).toBe(1);
    const o = sim.drops!.list[0];
    c.move.pos = { x: o.pos.x, y: o.pos.y, z: o.pos.z };
    drive(sim, 4);
    expect(c.gun.slots[1]?.id).toBe('ak');
    // Mitspieler hat sie nicht gekauft und kann sie nicht zurückgeben
    expect(sim.buy(c.id, '-ak')).toBe(false);
    a.money = 100;
    expect(sim.buy(a.id, '>ak')).toBe(false);
  });
});

describe('Kill-Feed-Umstände, Schadensbericht, Teamausrüstung', () => {
  beforeEach(resetSeqs);
  const place = (p: SimPlayer, at: SimPlayer, dz: number) => {
    p.move.pos = { x: at.move.pos.x, y: at.move.pos.y, z: at.move.pos.z + dz };
    p.protectUntil = 0;
  };

  it('meldet Rauch, Blendung, ohne Zielfernrohr, Sprung und Vorlage durch Blendgranate', () => {
    const { sim, a, b, c } = setup(true);
    a.gun.slots[1] = { id: 'awm', mag: 5, reserve: 10 };
    place(b, a, -4);
    b.protectUntil = 0;
    a.gun.zoom = -1;
    a.move.onGround = false;
    a.flashUntil = sim.time + 2;
    b.flashUntil = sim.time + 2;
    b.flashBy = c.id;
    const mid = { x: a.move.pos.x, y: a.move.pos.y + 0.07, z: a.move.pos.z - 2 };
    sim.smokes.push({ id: 77, pos: mid, until: sim.time + 14, vol: new SmokeVolume(sim.world, mid) });
    sim.applyDamage(b, 200, 0, a, 'awm', 'head', false);
    const evs = sim.takeEvents();
    const k = evs.find((e) => e.e === 'kill') as Extract<SimEvent, { e: 'kill' }>;
    expect(k.f).toBe(KF.SMOKE | KF.BLIND | KF.NOSCOPE | KF.AIR | KF.FLASH_ASSIST);
    expect(k.as).toBe(c.id);
    expect(c.stats.assists).toBe(1);
    expect(unpackEvents(JSON.parse(JSON.stringify(packEvents([k]))))[0]).toEqual(k);
    // gewöhnlicher Abschuss: keine Umstände
    const { sim: s2, a: a2, b: b2 } = setup(true);
    a2.move.onGround = true;
    s2.applyDamage(b2, 200, 0, a2, 'ak', 'chest', false);
    expect(last(s2, 'kill')[0].f).toBeUndefined();
  });

  it('schickt dem Opfer beim Tod, wer wen wie oft getroffen hat – nur ihm', () => {
    const { sim, a, b, c } = setup(true);
    sim.applyDamage(b, 30, 0, a, 'ak', 'chest', false);
    sim.applyDamage(b, 20, 0, a, 'ak', 'legs', false);
    sim.applyDamage(a, 45, 0, b, 'm4', 'chest', false);
    sim.applyDamage(b, 90, 0, c, 'ak', 'head', false);
    const r = last(sim, 'report').filter((e) => e.p === b.id);
    expect(r.length).toBe(1);
    expect(r[0].g).toEqual([[a.id, 45, 1]]);
    expect(r[0].t).toEqual([
      [a.id, 50, 2],
      [c.id, 50, 1],
    ]);
  });

  it('Ausrüstung in der Punktetafel sieht nur das eigene Team', () => {
    const { sim, a, b } = setup();
    for (const i of ['ak', 'helmet', 'smoke', 'flash']) sim.buy(a.id, i);
    const own = sim.roster(1).find((r) => r.id === a.id)!;
    expect(parseEquipment(own.eq)).toEqual({ armor: 2, primary: 'ak', pistol: 'p9', nades: ['smoke', 'flash'], defuser: false });
    expect(sim.roster(2).find((r) => r.id === a.id)!.eq).toBeUndefined();
    expect(sim.roster(1).find((r) => r.id === b.id)!.eq).toBeUndefined();
    expect(parseEquipment(undefined)).toBeNull();
  });
});
