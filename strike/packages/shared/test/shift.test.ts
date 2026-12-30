import { describe, expect, it } from 'vitest';
import {
  ARM,
  ARM_OUT,
  armCurve,
  BTN,
  CELLAR_SHUT,
  drawCards,
  emptyCmd,
  getMap,
  isBoss,
  magOf,
  mixFor,
  SEA_AT,
  SHIFT,
  ShiftMode,
  Simulation,
  STORM_IDS,
  TASK_GAIN,
  TIERS,
  UPGRADE_BY_ID,
  UPGRADES,
  waveCount,
  WEAPON_BY_ID,
  type Owned,
  type SimPlayer,
} from '../src/index';
import { mulberry32 } from '../src/math';

const game = (bots = 3, seed = 7, tier = 0) => {
  const sim = new Simulation({ mode: 'shift', mapId: 'blacktide', seed, tier });
  const me = sim.addPlayer({ name: 'Ich' });
  for (let i = 0; i < bots; i++) sim.addBot(1);
  return { sim, me, m: sim.mode as ShiftMode, c: (sim.mode as ShiftMode).crew.get(me.id)! };
};
const run = (sim: Simulation, seconds: number, buttons = 0, me?: SimPlayer) => {
  for (let i = 0; i < Math.round(seconds * 64); i++) {
    if (me) sim.queueCmd(me.id, { ...emptyCmd(me.lastSeq + 1), buttons, yaw: me.yaw });
    sim.step();
  }
};
const until = (sim: Simulation, ok: () => boolean, max = 120) => {
  const end = sim.time + max;
  while (!ok() && sim.time < end) sim.step();
  return ok();
};

describe('LETZTE SCHICHT', () => {
  it('Karten: nie doppelt, nie über die höchste Stufe, nach dem Boss keine gewöhnliche', () => {
    const rnd = mulberry32(3);
    const own: Owned = {};
    for (let k = 0; k < 400; k++) {
      const kind = k % 3 === 0 ? 'boss' : 'calm';
      const cards = drawCards(rnd, k < 60 ? {} : own, kind, 4);
      expect(new Set(cards).size).toBe(cards.length);
      for (const id of cards) {
        expect(UPGRADE_BY_ID[id]).toBeDefined();
        if (kind === 'boss' && k < 60) expect(UPGRADE_BY_ID[id].rarity).toBeGreaterThan(0);
        if (k >= 60) expect(own[id] ?? 0).toBeLessThan(UPGRADE_BY_ID[id].max);
      }
      if (k >= 60 && cards.length) own[cards[0]] = (own[cards[0]] ?? 0) + 1;
    }
    // Alles ausgereizt: Es gibt nichts mehr zu wählen, und nichts stürzt ab
    for (const u of UPGRADES) expect(own[u.id] ?? 0).toBe(u.max);
    expect(drawCards(rnd, own, 'calm', 3)).toEqual([]);
    for (const u of UPGRADES) for (let n = 1; n <= u.max; n++) expect(u.text(n).length).toBeGreaterThan(8);
  });

  it('Wellen werden größer und gemischter, das Meer steigt nur', () => {
    let last = 0;
    for (let w = 1; w <= SHIFT.waves; w++) {
      const n = waveCount(w, null, 0, 4);
      if (!isBoss(w)) {
        expect(n).toBeGreaterThan(last);
        last = n;
      }
      expect(mixFor(w, null).reduce((a, b) => a + b, 0)).toBe(100);
      expect(SEA_AT[w]).toBeGreaterThan(SEA_AT[w - 1]);
      for (const s of STORM_IDS) expect(mixFor(w, s).reduce((a, b) => a + b, 0)).toBe(100);
    }
    for (let i = 1; i < TIERS.length; i++) expect(TIERS[i].hp).toBeGreaterThan(TIERS[i - 1].hp);
    expect(TASK_GAIN.length).toBe(getMap('blacktide').rig!.tasks.length);
  });

  it('beginnt mit Vorbereitung, Karten und Einkauf; „bereit“ kürzt die Wartezeit ab', () => {
    const { sim, me, m, c } = game();
    expect(m.st).toBe('prep');
    expect(c.offer.length).toBe(3);
    expect(sim.mode.canBuy(me)).toBe(true);
    expect(sim.buy(me.id, 'wasp')).toBe(true);
    expect(m.setReady(me.id)).toBe(false); // erst wählen
    expect(m.choose(me.id, 5)).toBe(false);
    expect(m.choose(me.id, 0)).toBe(true);
    expect(m.choose(me.id, 1)).toBe(false);
    expect(m.setReady(me.id)).toBe(true);
    run(sim, SHIFT.hurry + 0.3);
    expect(m.st).toBe('wave');
    expect(m.wave).toBe(1);
    expect(sim.mode.canBuy(me)).toBe(false);
    // Wer steht, hat Karten; die Bots haben von selbst gewählt
    for (const o of m.crew.values()) expect(Object.values(o.up).reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('die Horde steigt über die Reling und kommt überall an', () => {
    const { sim, m } = game(3, 11);
    m.begin(1);
    let climbed = 0;
    for (let i = 0; i < 64 * 25; i++) {
      sim.step();
      for (const n of m.horde.list) if (n.climbing) climbed++;
    }
    expect(climbed).toBeGreaterThan(100);
    for (const n of m.horde.alive) if (!n.climbing) expect(n.move.pos.y).toBeGreaterThan(-5.6);
  });

  it('Verbesserungen wirken: Magazin, Nachladen, Leben, Durchschlag', () => {
    const { sim, me, c, m } = game(0);
    sim.buy(me.id, 'wasp');
    c.offer = ['mag', 'reload', 'hide'];
    c.pick = -1;
    m.choose(me.id, 0);
    expect(magOf(me.gun, WEAPON_BY_ID.wasp)).toBe(Math.round(30 * 1.35));
    c.offer = ['hide'];
    c.pick = -1;
    m.choose(me.id, 0);
    expect(me.maxHp).toBe(130);
    expect(me.hp).toBe(130);
    // Nachladen füllt das größere Magazin
    run(sim, 1.6);
    me.gun.slots[1]!.mag = 3;
    run(sim, 4, BTN.RELOAD, me);
    expect(me.gun.slots[1]!.mag).toBe(41);
    c.up.pierce = 2;
    expect(m.pierce(me)).toBe(2);
  });

  it('wer fällt, liegt am Boden und kommt durch Aufhelfen zurück; liegen alle, ist Schluss', () => {
    const { sim, me, m } = game(1);
    const bot = [...sim.players.values()].find((p) => p.bot)!;
    m.begin(1);
    // Die Welle läuft, aber es kommt gerade niemand: sonst wäre sie vorbei und alle stünden von selbst auf
    (m as unknown as { spawnAt: number }).spawnAt = Infinity;
    sim.killPlayer(bot, null, 'zombie', false, false);
    const d = m.crew.get(bot.id)!;
    expect(d.state).toBe(1);
    me.move.pos = { ...d.at, x: d.at.x + 1 };
    run(sim, SHIFT.revive.time * 0.6, BTN.USE, me);
    expect(d.state).toBe(1);
    expect(m.info(me).act?.[0]).toBe(1);
    run(sim, SHIFT.revive.time * 0.6, BTN.USE, me);
    expect(d.state).toBe(0);
    expect(bot.alive).toBe(true);
    expect(m.crew.get(me.id)!.raised).toBe(1);

    const b = game(0);
    b.m.begin(1);
    b.sim.killPlayer(b.me, null, 'zombie', false, false);
    run(b.sim, 0.2);
    expect(b.m.st).toBe('end');
    expect(b.m.result?.win).toBe(false);
    run(b.sim, SHIFT.end + 0.2);
    expect(b.m.finished).toBe(true);
  });

  it('Zweite Luft hebt genau einmal auf', () => {
    const { sim, me, m, c } = game(0);
    c.up.again = 1;
    m.begin(1);
    sim.killPlayer(me, null, 'zombie', false, false);
    run(sim, 2.2);
    expect(me.alive).toBe(true);
    expect(m.st).toBe('wave');
    sim.killPlayer(me, null, 'zombie', false, false);
    run(sim, 0.2);
    expect(m.st).toBe('end');
  });

  it('nach der Welle: Geld, volle Heilung, Karten; Sturmwarnung nur mit Mehrheit der Menschen', () => {
    const { sim, me, m, c } = game(2, 5);
    m.begin(1);
    (m as unknown as { queue: number }).queue = 0;
    run(sim, 0.5);
    me.hp = 20;
    const money = me.money;
    expect(until(sim, () => m.st === 'rest', 10)).toBe(true);
    expect(me.hp).toBe(me.maxHp);
    expect(me.money).toBeGreaterThan(money + 700);
    expect(c.offer.length).toBe(3);
    expect(m.info(me).vote).toBeDefined();
    expect(m.ballot(me.id, 1)).toBe(true);
    m.choose(me.id, 2);
    m.setReady(me.id);
    run(sim, SHIFT.hurry + 0.3);
    expect(m.wave).toBe(2);
    expect(m.storm).not.toBeNull();
    // Vor dem Boss wird nicht abgestimmt
    m.wave = 4;
    (m as unknown as { st: string }).st = 'rest';
    expect(m.ballot(me.id, 1)).toBe(false);
  });

  it('die Flut sperrt das Kellerdeck, über Bord kostet Leben und führt zurück an Deck', () => {
    const { sim, me, m } = game(1);
    m.begin(9);
    m.sea = CELLAR_SHUT - 0.05;
    run(sim, 3);
    const nav = sim.nav;
    for (let n = 0; n < nav.size; n++) if (nav.ys[n] < -4.5) expect(nav.blocked[n]).toBe(1);
    me.move.pos = { x: 60, y: -14, z: 0 };
    me.move.onGround = false;
    const hp = me.hp;
    run(sim, 0.1);
    expect(me.move.pos.y).toBeGreaterThan(-0.1);
    expect(me.hp).toBeLessThan(hp);
  });

  it('Einsatz: bringt allen Geld und eine vierte Karte', () => {
    const { sim, me, m } = game(1);
    m.begin(3);
    const t = m as unknown as { task: { i: number; until: number; t: number } | null; taskAt: number };
    t.task = { i: 4, until: sim.time + 50, t: 0 };
    me.move.pos = { ...getMap('blacktide').rig!.tasks[4].pos };
    me.protectUntil = Infinity;
    const money = me.money;
    expect(m.info(me).near).toBe(100);
    run(sim, SHIFT.task.time + 0.3, BTN.USE, me);
    expect(t.task).toBeNull();
    expect(me.money).toBeGreaterThanOrEqual(money + SHIFT.money.task);
  });

  it('Der Vorarbeiter rennt gegen Wände und ist danach verwundbar', () => {
    // Vier Bots, die sich bewegen: Ein stehender Spieler käme nie auf Anlaufweite
    const sim = new Simulation({ mode: 'shift', mapId: 'blacktide', seed: 21 });
    const m = sim.mode as ShiftMode;
    for (let i = 0; i < 4; i++) sim.addBot(1).protectUntil = Infinity;
    m.begin(5);
    let stunned = 0,
      slams = 0;
    for (let i = 0; i < 64 * 60 && m.st === 'boss'; i++) {
      sim.step();
      if (m.horde.alive.some((n) => n.type === 5 && n.stunUntil > sim.time)) stunned++;
      for (const e of sim.takeEvents()) if (e.e === 'fx' && e.k === 'slam') slams++;
    }
    expect(slams).toBeGreaterThan(1);
    expect(stunned).toBeGreaterThan(0);
  });

  it('Fangarme: Kurve ist stetig, der Schlag liegt auf dem Deck, Kugeln treffen und trennen ab', () => {
    const rig = getMap('blacktide').rig!;
    for (const foot of rig.arms)
      for (const [ph, dur] of [[ARM.rise, 1.5], [ARM.sway, 3], [ARM.wind, 1.15], [ARM.slam, 0.26], [ARM.rest, 2.5], [ARM.lift, 0.7], [ARM.sink, 1.2]] as const) {
        let prev: { x: number; y: number; z: number }[] | null = null;
        for (let k = 0; k <= 60; k++) {
          const c = armCurve(foot, { ph, age: (k / 60) * dur, yaw: foot.yaw, len: 10 }, -2, 50 + (k / 60) * dur);
          for (const p of c) for (const v of [p.x, p.y, p.z]) expect(Number.isFinite(v)).toBe(true);
          for (let i = 1; i < c.length; i++) expect(Math.hypot(c[i].x - c[i - 1].x, c[i].y - c[i - 1].y, c[i].z - c[i - 1].z)).toBeLessThan(4.5);
          if (prev) for (let i = 0; i < c.length; i++) expect(Math.hypot(c[i].x - prev[i].x, c[i].y - prev[i].y, c[i].z - prev[i].z)).toBeLessThan(ph === ARM.slam ? 3 : 1.2);
          prev = c;
        }
      }
    const foot = rig.arms[0];
    const lying = armCurve(foot, { ph: ARM.rest, age: 1, yaw: foot.yaw, len: 10 }, -2, 60);
    const tip = lying[lying.length - 1];
    expect(tip.y).toBeGreaterThan(0);
    expect(tip.y).toBeLessThan(1);
    expect(Math.hypot(tip.x - foot.pos.x, tip.z - foot.pos.z)).toBeGreaterThan(ARM_OUT + 8);

    const { sim, me, m } = game(3, 9);
    for (const p of sim.players.values()) p.protectUntil = Infinity;
    m.begin(10);
    expect(until(sim, () => m.arms.some((a) => a.ph === ARM.sway), 12)).toBe(true);
    expect(sim.npcHitTargets(me).some((t) => t.id >= 50000)).toBe(true);
    const a = m.arms[0];
    const hp = a.hp;
    sim.damageNpc(a.id, me, WEAPON_BY_ID.awm, 'head', 10, 1, { x: 0, y: 0, z: -1 });
    expect(a.hp).toBeLessThan(hp);
    for (let i = 0; i < 40 && a.ph !== ARM.cut; i++) sim.damageNpc(a.id, me, WEAPON_BY_ID.awm, 'head', 10, 1, { x: 0, y: 0, z: -1 });
    expect(a.ph).toBe(ARM.cut);
  });

  it('Rettung: Wer auf dem Hubschrauberdeck steht, wird abgeholt', () => {
    const { sim, me, m, c } = game(0);
    m.begin(10);
    const w = m as unknown as { armPool: number; callHeli(): void };
    w.armPool = 0;
    w.callHeli();
    expect(m.st).toBe('evac');
    me.protectUntil = Infinity;
    me.move.pos = { ...getMap('blacktide').rig!.pad.pos };
    run(sim, SHIFT.evac + 1);
    expect(m.result?.win).toBe(true);
    expect(c.saved).toBe(true);
    expect(m.result?.crew[0][7]).toBe(1);
  });
});
